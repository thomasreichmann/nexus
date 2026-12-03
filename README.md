# Nexus

Nexus is long-term storage for photo and video archives. You upload a shoot, it lands in Amazon S3, and a day or two later it moves to Glacier Deep Archive, the cheapest storage class S3 has. The trade-off is access: getting an archived file back takes up to 48 hours.

I built it for photographers, whose finished shoots have to be kept and are almost never opened again. It is a solo project, live at [nexus.thomasar.dev](https://nexus.thomasar.dev) and in an invite-only alpha.

![Walkthrough of the app: the dashboard, the library of upload batches, one batch open with a restore in progress, several photos selected, the photo viewer, and the upload page](.github/assets/demo.webp)

## Why I built this

My mother is a photographer. Her archive was years of shoots on external drives in a closet, until one of those drives started corrupting files and she nearly lost work to it.

Deep Archive costs about $1 per terabyte a month, but using it directly takes an AWS account and a working knowledge of lifecycle rules and restore requests. Nexus puts an upload-and-browse interface in front of it and tells you about the wait up front.

## What it does

- **Upload a shoot.** Drop files or a whole folder, and each upload becomes a named batch. Files go straight from the browser to S3, and anything over 100 MB resumes after a dropped connection or a reload.
- **Browse it later.** Thumbnails are made right after upload and kept in regular storage, so a batch stays browsable while the originals are archived. RAW files and video get them too.
- **Get files back.** Select files or a whole batch and request them. They are ready within 48 hours, you get one email, and two or more files arrive as zips.
- **Send a link.** Separately from the archive, [/share](https://nexus.thomasar.dev/share) takes up to 5 GB without an account and gives you a link that works for 24 hours.

![An open batch of eight RAW photos shown as thumbnails, with the list of other batches beside it](.github/assets/files.png)

## How it works

```mermaid
flowchart LR
    U[Browser] -->|presigned PUT| F[(S3 files bucket · Standard, then Deep Archive)]
    U --> A[Next.js and tRPC on Vercel]
    A --> D[(Postgres)]
    A -->|jobs| Q[SQS]
    Q --> W[Lambda worker]
    T[Scheduler · every 15 min] --> W
    W --> D
    W -->|HeadObject · RestoreObject| F
    W -->|thumbnails| TH[(S3 derived bucket)]
    W -->|zips| Z[(S3 artifacts bucket)]
    F --> C[CloudFront · signed URLs]
    Z --> C
    C --> X[Browser download]
```

Uploads never pass through the app server: the API signs URLs and the browser sends the bytes to S3. A lifecycle rule then moves every object over 128 KB to Deep Archive, in practice 24 to 48 hours after upload.

A restore is the slow path. The API records the request and queues a job, and the worker asks S3 to restore each cold object. Every 15 minutes a scheduled run checks what has thawed, builds zips for multi-file requests, and sends one email when the request is complete.

## Design decisions

Each has a longer write-up in its issue.

- **The database does not track storage class** ([#416](https://github.com/thomasreichmann/nexus/issues/416)). It used to, fed by S3 lifecycle events, until a sweep of about 1,100 events in the dev environment exhausted the connection pooler and left 861 rows wrong. Now the app asks S3 with a `HeadObject` when someone downloads or restores.
- **A multi-file restore is one request, delivered as zips** ([#406](https://github.com/thomasreichmann/nexus/issues/406)). The zips are streamed from S3 to S3 with constant memory, stored uncompressed, and capped at 4 GB each, which avoids zip64.
- **Thumbnails are made before the original goes cold** ([#350](https://github.com/thomasreichmann/nexus/issues/350)). Once a file is in Deep Archive, reading it takes a restore, so the job runs right after upload. For RAW files the worker reads only the first 8 MB and extracts the preview the camera embedded.
- **Uploads are built for moving a whole archive in** ([#399](https://github.com/thomasreichmann/nexus/issues/399)). The queue lives outside React, so uploads keep running while you use the rest of the app, and multipart progress is saved in the browser, so they survive a reload. One drop can queue up to 50,000 files.
- **Production waits for its migration** ([#556](https://github.com/thomasreichmann/nexus/issues/556)). A `main` build only gets the production domain once the prod migration has passed on the same commit. Before that, a failed migration left a live build selecting a column that did not exist yet.

## Testing and CI

Repository and query code is only tested against a real Postgres. A mutation-testing audit showed why: tests on a mocked database killed 4 of 11 mutants, and three of the survivors dropped a user-ownership filter ([#489](https://github.com/thomasreichmann/nexus/issues/489)).

| Tier                             | Runs against                                                  | When                       |
| -------------------------------- | ------------------------------------------------------------- | -------------------------- |
| Unit (Vitest)                    | Nothing outside the process                                   | Every PR                   |
| Integration (Vitest)             | Postgres 17 with every migration applied                      | Every PR                   |
| Smoke, flows, admin (Playwright) | A production build of the app, pointed at the dev environment | After each merge to `main` |
| Validate (Playwright)            | The dev environment, with real S3 objects and the dev worker  | By hand                    |

The first two tiers gate a pull request. The Playwright tiers run after merge and alert on failure. The rules are in [`docs/conventions/testing.md`](docs/conventions/testing.md).

## Stack

| Layer                | What                                                                          |
| -------------------- | ----------------------------------------------------------------------------- |
| App                  | Next.js 16 (App Router), React 19, TypeScript, tRPC 11, Tailwind 4, shadcn/ui |
| Data                 | Postgres 17 on Supabase, Drizzle ORM                                          |
| Auth, billing, email | BetterAuth, Stripe, Resend                                                    |
| Storage and async    | S3, CloudFront, SQS, Lambda on Node.js 22, EventBridge Scheduler              |
| Infrastructure       | Terraform for AWS, Vercel for the web app                                     |
| Tooling              | pnpm workspaces, Turborepo, Vitest, Playwright, Stryker                       |
| Observability        | Sentry, PostHog, CloudWatch alarms posted to Discord                          |

## Run it locally

The web app runs on your machine against real services, so you need:

- Node.js 24 (see `.nvmrc`) and pnpm 10
- a Postgres database
- an AWS account with an S3 bucket and an SQS queue
- a Stripe secret key in test mode and a Resend API key

```bash
git clone https://github.com/thomasreichmann/nexus.git
cd nexus
pnpm install
cp apps/web/.env.example apps/web/.env.local   # then fill in real values
pnpm -F db db:migrate                          # apply migrations to DATABASE_URL
pnpm dev                                       # http://localhost:3000
```

[`apps/web/.env.example`](apps/web/.env.example) documents the variables. The worker only runs as a Lambda, so thumbnails, restores and zip builds need the AWS side deployed: [`infra/terraform`](infra/terraform/README.md) defines a whole environment.

```bash
pnpm check                         # prettier, lint, build and unit tests; run before committing
pnpm test                          # unit tests (Vitest)
pnpm test:integration:fresh        # integration tests on a throwaway local Postgres
pnpm -F web test:e2e:smoke         # Playwright smoke tier, against a production build
pnpm -F db db:generate             # write a migration from schema changes
```

## Repository layout

| Path                                               | What is in it                                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [`apps/web`](apps/web)                             | The Next.js app: pages, tRPC routers and services, the Playwright suites                   |
| [`apps/worker`](apps/worker/README.md)             | The Lambda bundle: job handlers and the scheduled retrieval poll                           |
| [`packages/db`](packages/db)                       | Drizzle schema, migrations, repositories and test fixtures                                 |
| [`packages/email`](packages/email)                 | The Resend client and email templates, shared by the app and the worker                    |
| [`packages/analytics`](packages/analytics)         | PostHog event names and server-side capture                                                |
| [`packages/async`](packages/async)                 | The semaphore that caps concurrent S3 calls                                                |
| [`packages/trpc-devtools`](packages/trpc-devtools) | A devtools panel for tRPC, [published to npm](https://www.npmjs.com/package/trpc-devtools) |
| [`infra/terraform`](infra/terraform/README.md)     | The AWS side of both environments                                                          |
| [`docs`](docs), [`scripts`](scripts)               | Guides, conventions and runbooks; repo automation such as `pnpm check`                     |

## Status

Nexus is in an invite-only alpha with a handful of testers. Uploads, thumbnails, restores, zip delivery and share links are deployed to production. Public sign-up works too and starts a 30-day trial with 1 TB.

Not done yet:

- **Billing.** Checkout and subscription webhooks are built, but they run against Stripe's test mode, so nobody can be charged ([#213](https://github.com/thomasreichmann/nexus/issues/213)).
- **Account settings.** Only the subscription section works. Profile editing, password change and account deletion are placeholders.
- **Google sign-in.** The button is there, but OAuth is not configured.

## License

[ISC](LICENSE). `packages/trpc-devtools` is published separately under [MIT](packages/trpc-devtools/LICENSE).
