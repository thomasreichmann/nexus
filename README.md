# Nexus

Nexus is long-term storage for photo and video archives. You upload a shoot, it lands in Amazon S3, and a day or two later it moves to Glacier Deep Archive, the cheapest storage class S3 has. What you give up is instant access: getting an archived file back takes up to 48 hours.

I built it for photographers, whose finished shoots have to be kept and are almost never opened again. It is a solo project, live at [nexus.thomasar.dev](https://nexus.thomasar.dev) and in an invite-only alpha.

![Walkthrough of the app: the dashboard, the library of upload batches, one batch open with a restore in progress, several photos selected, the photo viewer, and the upload page](.github/assets/demo.webp)

_The dashboard, the library grouped by upload batch, a multi-file selection, the photo viewer and the upload page. The same recording is available as an [MP4](.github/assets/demo.mp4)._

## Why I built this

My mother is a photographer. Her archive was years of shoots on external drives in a closet, until one of those drives started corrupting files and she nearly lost work to it.

Cold cloud storage is the right place for an archive like hers. AWS lists Deep Archive at about $1 per terabyte a month, and in return retrieval is slow and metered. Using it directly takes an AWS account and a working knowledge of lifecycle rules and restore requests. The consumer products are easy to use, but they price every file for instant access. Nexus puts an upload-and-browse interface in front of archival storage and tells you about the wait up front.

## What it does

**Upload a shoot.** Drop files or a whole folder. Each upload becomes a batch, because the shoot is the unit a photographer thinks in, and a dropped folder gives the batch its name. Files go from the browser straight to S3. Anything over 100 MB uploads in parts and can resume after a dropped connection or a page reload.

**Browse it later.** Thumbnails are made right after upload and kept in regular storage, so a batch stays browsable as pictures while the originals are in Deep Archive. RAW files and video get them too.

![An open batch of eight RAW photos shown as thumbnails, with the list of other batches beside it](.github/assets/files.png)

_An open batch. One file is being restored and one is ready to download._

**Get files back.** Select files, or a whole batch, and request them. They are ready within 48 hours and you get one email when they are. A single file downloads as itself; two or more are packed into zips. Downloads stay available for 7 days. A file uploaded in the last day or two has not gone cold yet and is ready in minutes.

**See what you are storing.** The dashboard shows storage used against your plan, what the archive holds by file type, and restores in progress.

![The dashboard, with cards for files stored, retrievals, storage usage, storage by type and upload history](.github/assets/dashboard.png)

**Send a link.** Separately from the archive, [nexus.thomasar.dev/share](https://nexus.thomasar.dev/share) takes up to 5 GB without an account and gives you a link that works for 24 hours.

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

Uploads never pass through the app server. The API signs URLs and the browser sends the bytes to S3 itself. A lifecycle rule on the bucket then moves every object over 128 KB to Deep Archive, in practice 24 to 48 hours after upload. Smaller objects stay in Standard, because the per-object overhead Deep Archive adds would make them cost more cold than warm.

Getting files back is the slow path, and most of the backend exists for it:

1. The API writes a retrieval row for each requested file and a request row that groups them, then queues one job.
2. The worker asks S3 about each object with `HeadObject`. Objects that are still warm are marked ready. Cold ones get a `RestoreObject` call.
3. Every 15 minutes a scheduled run of the worker checks the retrievals that have been pending long enough to plausibly be done (24 hours at the default tier) and marks ready the ones S3 will now serve.
4. When the last file of a multi-file request is ready, that run splits the request into chunks and queues a zip build for each. The builds run on a second Lambda function, deployed from the same bundle with a 15-minute timeout.
5. Whichever job completes the request sends the email.

Restores run at S3's Bulk tier, which costs an eighth of what Standard does per gigabyte and which AWS says typically completes within 48 hours for Deep Archive. That is where the product's 48-hour promise comes from.

Downloads are signed URLs through CloudFront. Nothing is cached there; it is a pricing choice. S3 bills about $0.09 per GB sent to the internet, while S3 to CloudFront is free and so is the first terabyte a month out of CloudFront.

## Design decisions

Each of these has a longer write-up in the linked issue.

### The database does not track storage class

The database used to keep each file's storage class in a column, updated by S3 lifecycle events that arrived through SNS and a webhook. In August 2026 a lifecycle sweep in the dev environment delivered about 1,100 events at once, enough to exhaust the database's connection pooler. 862 messages ended up in a dead-letter queue and 861 rows were left wrong.

I removed the column and the event pipeline instead of adding batching ([#416](https://github.com/thomasreichmann/nexus/issues/416)). The column was a cache of S3's state presented as fact, and the outage was that cache's invalidation failing. Now the app asks S3 with a `HeadObject` when someone downloads or restores, and restore completion is polled. The poll only asks about retrievals the app is waiting on, so its load is bounded by the app's own pending rows and not by S3's event rate. The UI still says whether a file is probably in Deep Archive, computed from its age and size, and labels that as an estimate.

### A multi-file restore is one request, delivered as zips

A multi-file restore used to be a set of per-file rows with nothing grouping them: no notification when they finished, and one browser download per file. Now every restore is a request ([#406](https://github.com/thomasreichmann/nexus/issues/406)), and a request for two or more files is built into zips once its last file has thawed.

The build streams `GetObject` into a zip writer into a multipart upload, so memory use is constant and nothing is written to disk. Entries are stored without compression, since photos and video are already compressed. Each zip is capped at 4 GB, which avoids zip64, a format extension that macOS's Archive Utility has a history of mishandling in streamed archives. A single file larger than the cap gets a zip to itself. Files fill the zips in upload order instead of being bin-packed by size, so a shoot stays together.

The zips live in their own bucket, because the files bucket's lifecycle rule would archive them and S3 lifecycle filters cannot exclude a prefix. And since the zip is what people download, the thawed originals behind it are kept for two days, not seven. S3 bills for a restored copy for as long as it exists.

### Thumbnails are made before the original goes cold

A batch of 3,000 files with names like `DSC_4821.NEF` tells you nothing about what is in it, so the library needs thumbnails ([#350](https://github.com/thomasreichmann/nexus/issues/350)). The constraint is timing: once an original is in Deep Archive, reading it takes a restore. So the thumbnail job is queued as soon as an upload is confirmed, while the object is still in Standard.

For RAW files the worker downloads only the first 8 MB and extracts the JPEG preview the camera embedded, using exiftool. That was enough for all eight sample files I tried, across NEF, CR2, CR3, ARW and RAF. The JavaScript library I tried first could not read Canon's CR3 at all. Video gets a poster frame from ffmpeg. The output is a 512 px WebP in a bucket with no lifecycle transition.

If an original does go cold first, its thumbnail is marked `failed_cold` and regenerated the next time that file is restored for any reason. ffmpeg and exiftool ship as Lambda layers that this repo's CI builds from pinned sources, which keeps the function a plain zip deploy.

### Uploads are built for moving a whole archive in

Moving an existing archive in means thousands of files and hours of uploading, so the upload path is designed around that case.

- The queue lives in a store outside React ([#399](https://github.com/thomasreichmann/nexus/issues/399)), so uploads keep running while you use the rest of the app. Before that, leaving the upload page killed every upload in flight.
- All PUTs share a budget of six connections, the browser's per-host limit, with four files in flight at once. Requests beyond the limit would wait in the browser's socket pool, where the app cannot see or order them.
- Multipart progress is saved to IndexedDB as metadata only: the upload ID and the parts S3 has acknowledged, never the file's bytes. After a reload the file is matched by name, size and modification time and continues from the parts S3 already holds.
- One drop can queue up to 50,000 files.

### Production waits for its migration

By default Vercel puts every push to `main` live as soon as its build finishes, while the database migration runs separately in GitHub Actions. Nothing ordered the two. On 2026-10-20 a production migration failed on a lock while the new build was already live and selecting a column that did not exist yet. File pages and uploads were down for about ten minutes, until I rolled back.

The prod migration job is now a required Vercel Deployment Check ([#556](https://github.com/thomasreichmann/nexus/issues/556)). A `main` build is staged, and it only gets the production domain once the prod migration has passed on the same commit. The prod migration itself only runs after the same SQL has applied cleanly to dev. The worker bundle deploys from the same workflow, after each environment's migration. A migration that drops or reshapes something has to ship in its own PR, behind a label, after every deployed consumer has stopped using it.

## Testing and CI

Repository and query code is only tested against a real Postgres. In September 2026 I audited the suite with mutation testing: the repository tests that ran against a mocked Drizzle chain killed 4 of 11 mutants, and every survivor changed which rows a query touched. Three of them dropped a user-ownership filter ([#489](https://github.com/thomasreichmann/nexus/issues/489)). A mock returns whatever the test told it to, whatever the `WHERE` clause says. SQL correctness now belongs to the integration tier, and a lint rule rejects a mocked database in the `db` package. The reasoning and the rules are in [`docs/conventions/testing.md`](docs/conventions/testing.md).

| Tier                             | Runs against                                                  | When                       |
| -------------------------------- | ------------------------------------------------------------- | -------------------------- |
| Unit (Vitest)                    | Nothing outside the process                                   | Every PR                   |
| Integration (Vitest)             | Postgres 17 with every migration applied                      | Every PR                   |
| Smoke, flows, admin (Playwright) | A production build of the app, pointed at the dev environment | After each merge to `main` |
| Validate (Playwright)            | The dev environment, with real S3 objects and the dev worker  | By hand                    |

Two jobs gate a pull request: `Checks` (lint, typecheck, build, unit tests and the E2E coverage check) and `Integration tests`. The Playwright tiers run after merge and alert on failure instead of blocking. They depend on shared dev services, so they can fail for reasons unrelated to the change, and fork PRs cannot get the secrets they need. Each PR also gets a mutation-testing report on the files it changed, as information and not as a gate.

The E2E coverage check is static. Every page and user-facing use case is listed in a manifest, the pages are cross-checked against the `app/` directory, and a PR fails if an entry has no tagged Playwright test.

Scheduled workflows ping both environments' health endpoint every 15 minutes and, nightly, check each database for migration drift, compare environment variables across Vercel tiers, and look for stuck retrievals and failed webhooks.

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

The web app runs on your machine against real services. S3, SQS and Stripe are not emulated, so you need:

- Node.js 24 (see `.nvmrc`) and pnpm 10
- a Postgres database
- an AWS account with an S3 bucket and an SQS queue
- a Stripe secret key in test mode, because sign-up creates a Stripe customer
- a Resend API key

```bash
git clone https://github.com/thomasreichmann/nexus.git
cd nexus
pnpm install
cp apps/web/.env.example apps/web/.env.local   # then fill in real values
pnpm -F db db:migrate                          # apply migrations to DATABASE_URL
pnpm dev                                       # http://localhost:3000
```

[`apps/web/.env.example`](apps/web/.env.example) documents the variables, and [`apps/web/lib/env/schema.ts`](apps/web/lib/env/schema.ts) is the schema that validates them. Leaving an optional bucket or CloudFront variable unset turns that feature off without breaking the app; without the derived bucket, for example, thumbnails fall back to icons. The files bucket needs a CORS rule that allows `PUT` from your origin and exposes `ETag`. The one I use is in [`infra/terraform/s3.tf`](infra/terraform/s3.tf).

The worker has no local runner. It only executes as a Lambda, so thumbnails, restores and zip builds need the AWS side deployed. [`infra/terraform`](infra/terraform/README.md) defines a whole environment (buckets, queues, both functions, the schedule, CloudFront, alarms) and is what my dev and prod environments are built from. Its state backend points at my account, so change that before you apply it.

### Commands

```bash
pnpm dev                           # web app on localhost:3000
pnpm check                         # prettier, lint, build and unit tests; run before committing
pnpm typecheck                     # TypeScript, no emit
pnpm test                          # unit tests (Vitest)
pnpm test:integration:fresh        # integration tests on a throwaway local Postgres
pnpm -F web test:e2e:smoke         # Playwright smoke tier, against a production build
pnpm -F web e2e:coverage --check   # every page and use case has a tagged E2E test

pnpm -F db db:generate             # write a migration from schema changes
pnpm -F db db:migrate              # apply pending migrations
pnpm -F db db:studio               # open Drizzle Studio
```

## Repository layout

| Path                                               | What is in it                                                                                                           |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| [`apps/web`](apps/web)                             | The Next.js app: pages, tRPC routers and services, the S3 and Stripe code, the Playwright suites                        |
| [`apps/worker`](apps/worker/README.md)             | The Lambda bundle: SQS job handlers and the scheduled retrieval poll                                                    |
| [`packages/db`](packages/db)                       | `@nexus/db`: Drizzle schema, migrations, repositories and test fixtures                                                 |
| [`packages/email`](packages/email)                 | `@nexus/email`: the Resend client and React Email templates, shared by the app and the worker                           |
| [`packages/analytics`](packages/analytics)         | `@nexus/analytics`: PostHog event names and server-side capture                                                         |
| [`packages/async`](packages/async)                 | `@nexus/async`: the semaphore that caps concurrent S3 calls in the browser and in the worker                            |
| [`packages/trpc-devtools`](packages/trpc-devtools) | A devtools panel for tRPC, used here in development and [published to npm](https://www.npmjs.com/package/trpc-devtools) |
| [`infra/terraform`](infra/terraform/README.md)     | The AWS side of both environments                                                                                       |
| [`tooling`](tooling)                               | Dev tooling, including the scripted screen recorder behind the walkthrough above and the Lambda layer build scripts     |
| [`docs`](docs)                                     | Guides, conventions and runbooks                                                                                        |
| [`scripts`](scripts)                               | Repo automation: `pnpm check`, coverage reports, the merge train                                                        |

## Status

Nexus is in an invite-only alpha with a handful of testers. Uploads, thumbnails, restores, zip delivery and share links are deployed to production. Public sign-up works too and starts a 30-day trial with 1 TB. Bugs and questions go in the [issue tracker](https://github.com/thomasreichmann/nexus/issues).

Not done yet:

- **Billing.** Plans are 1, 5 and 10 TB, listed from $3 a month, and checkout and subscription webhooks are built. They run against Stripe's test mode, so nobody can be charged ([#213](https://github.com/thomasreichmann/nexus/issues/213)).
- **Account settings.** Only the subscription section works. Profile editing, password change and account deletion are placeholders. Password reset by email works.
- **Google sign-in.** The button is there, but OAuth is not configured.

## License

[ISC](LICENSE). `packages/trpc-devtools` is published separately under [MIT](packages/trpc-devtools/LICENSE).
