# Nexus Web App

The Next.js application behind [Nexus](../../README.md) — archival file storage on AWS S3 Glacier. This workspace holds the entire user-facing product: the App Router UI, the tRPC API, the S3/Glacier storage layer, and the Stripe billing integration.

For monorepo setup, prerequisites, and environment variables, see the [root README](../../README.md). Detailed architecture docs live in [`docs/`](../../docs/index.md).

## Routes

Production pages:

| Route                                     | What it is                                                      |
| ----------------------------------------- | --------------------------------------------------------------- |
| `/`                                       | Landing page                                                    |
| `/sign-in`, `/sign-up`, `/invite/[token]` | Auth (BetterAuth) and invite redemption                         |
| `/dashboard`                              | Storage overview: usage, file-type breakdown, active retrievals |
| `/dashboard/files`                        | File browser grouped by upload batch, with restore + download   |
| `/dashboard/upload`                       | Presigned single/multipart uploads straight to S3               |
| `/dashboard/settings`                     | Account, subscription, and billing management                   |
| `/dashboard/admin/*`                      | Admin tooling: jobs, invites, dev-tools                         |

Dev-only tooling (APIs behind these are gated to `NODE_ENV=development`):

| Route           | What it is                                                                     |
| --------------- | ------------------------------------------------------------------------------ |
| `/design`       | Component showcase for the UI kit (Tailwind + shadcn/ui)                       |
| `/dev/studio`   | tRPC devtools panel ([`packages/trpc-devtools`](../../packages/trpc-devtools)) |
| `/dev/coverage` | Live E2E coverage dashboard                                                    |
| `/dev/report`   | E2E coverage report viewer                                                     |

## Directory structure

```
apps/web/
├── app/          # App Router routes, layouts, API routes (tRPC handler, webhooks)
├── server/       # tRPC routers + services (restore state machine, billing, jobs)
├── lib/          # Client/server utilities: storage (S3/Glacier), auth, stripe, env, trpc
├── components/   # React components (shadcn/ui primitives under components/ui/)
├── e2e/          # Playwright suites (smoke/flows/admin/validate/repro) + fixtures
├── scripts/      # Workspace scripts (e2e coverage gate, ops checks, backfills)
└── types/        # Shared TypeScript types
```

The database schema and migrations are not here — they live in [`packages/db`](../../packages/db) (`@nexus/db`), which this app consumes for queries, repositories, and typed test seeding.

## Stack

Next.js 16 (App Router, React 19) · tRPC v11 for the API · Drizzle ORM against Postgres via `@nexus/db` · BetterAuth for sessions · AWS S3 for storage (every file goes to Glacier), with restore status observed by the worker's scheduled poll · Stripe for subscriptions.

## Development workflow

From the repo root (see the root README for first-time setup):

```bash
pnpm dev                       # start the app on http://localhost:3000
```

After changing the database schema (in `packages/db`):

```bash
pnpm -F db db:generate         # generate a migration
pnpm -F db db:migrate          # apply it
pnpm -F db db:studio           # inspect data in Drizzle Studio
```

Testing this workspace:

```bash
pnpm -F web test               # unit (Vitest)
pnpm -F web test:integration   # real-DB tier; required pre-merge check in CI
pnpm -F web test:e2e:smoke     # fastest E2E tier — run after any UI change
pnpm -F web test:e2e           # full Playwright suite
pnpm -F web e2e:coverage --check  # coverage gate — run after adding a page or test
```

E2E tests run against a production build on an ephemeral port, so they coexist with `pnpm dev`. Tier selection: [`CLAUDE.md`](CLAUDE.md). Test levels and test-data conventions: [`docs/conventions/testing.md`](../../docs/conventions/testing.md).

## Deployment

Vercel deploys this workspace with `apps/web` as the project root, so
`vercel.json` here is the project config. It sets an
[Ignored Build Step](https://vercel.com/docs/deployments/configure-a-build#ignored-build-step)
of `npx --yes turbo-ignore`, which asks Turborepo whether `@nexus/web` or
anything it depends on changed since the last deployment on this branch, and
cancels the build when nothing did. Commits confined to `docs/`, `infra/`,
`.github/`, `.claude/`, `apps/worker/`, or `tooling/` are skipped — twice over,
since `main` and the `dev` mirror both deploy every commit
(`.github/workflows/post-merge.yml`).

turbo-ignore builds whenever it cannot prove the change is irrelevant: a branch
with no previous deployment, a root-level change (`package.json`, `turbo.json`,
`pnpm-lock.yaml`), or any failure resolving the previous SHA. Failing open is
the point — a wrongly skipped build leaves the alias serving stale code, which
is far worse than a build nobody needed.

### Production waits for the prod migration

A `main` build is built but kept off the production domains until the
`Apply DB migrations (prod)` job in `post-merge.yml` succeeds on its commit
(#556), so prod never serves code whose migration failed or hasn't run yet
(#550's outage). The job fails, rather than being skipped, when the dev
migration didn't succeed, because a skipped check counts as passing.

If the migration fails, prod stays on the previous deployment and the new one
sits `STAGED`. Re-run the failed job: when it passes, Vercel promotes the
staged deployment on its own (tested 2026-11-28 on #572, live about a minute
after the re-run's job passed). If it is still `STAGED` a few minutes later,
promote it yourself (`vercel promote <url>`, or Promote on its deployment
page). Steps in the
[prod DB locks runbook](../../docs/infra/prod-db-locks.md). The next `main`
merge whose migration succeeds goes live on its own as usual. For a hotfix
that can't wait, **Force Promote** on the deployment page bypasses the check.
It is also the fix for one rare case: three pushes inside a minute can cancel
the middle one's queued `migrate-prod` (see the concurrency comment in
`post-merge.yml`), and if the newest commit was skipped by turbo-ignore, the
middle deployment waits on a check that will never pass.

The gate is a Vercel Deployment Check, which neither the repo nor Terraform
can see: nexus-web → Settings → Build and Deployment → Deployment Checks,
with the GitHub check `Apply DB migrations (prod)` required. Automatic
production aliasing must stay on for the check to promote anything. Vercel
matches the job name, so renaming the job in `post-merge.yml` silently breaks
the gate: change both together. The nightly `env-parity.yml` job
`vercel-deployment-check` (`pnpm -F web check:vercel-deployment-check`) fails
and alerts when no Deployment Check matches the job's current name (#577).

A check that matches nothing doesn't fail open, it blocks: every `main` build
sits `STAGED` and prod quietly stays on an old deployment. That was the state
from 2026-11-24 to 2026-11-28, while the check still named a commit status
that #568 had stopped posting. To see what Vercel is waiting on:

```bash
# The configured check, and the GitHub name it matches (source.externalCheckName)
vercel api /v2/projects/nexus-web/checks
# One deployment's run of it: running, or completed with a conclusion
vercel api /v2/deployments/<dpl_id>/check-runs
# The deployment: its id, and readySubstate STAGED or PROMOTED
vercel api /v13/deployments/<deployment-url>
```

A check's source can't be edited. To point it at another name, `POST` the
replacement to the first endpoint, then `DELETE` the old one.
