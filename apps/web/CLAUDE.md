# CLAUDE.md - web

App-specific instructions for working on `apps/web/`.

## Required Reading

Before working on storage/S3: `docs/guides/storage.md` - S3 module API.

## E2E Tests

These run against a production build (`next build` + `next start`) on an
ephemeral port, so they build before running and coexist with `pnpm dev`.

Pick the smallest tier that covers your change:

| Command                            | Covers                             | Run when you changed                              | In CI                     |
| ---------------------------------- | ---------------------------------- | ------------------------------------------------- | ------------------------- |
| `pnpm -F web test:e2e:smoke`       | page renders + light flows         | any page/component (REQUIRED)                     | post-merge, 1 worker      |
| `pnpm -F web test:e2e:flows`       | file browser + upload interactions | files/upload UI or their routers                  | post-merge, 2 workers     |
| `pnpm -F web test:e2e:admin`       | admin jobs/files/dev-tools         | admin features                                    | post-merge, chained specs |
| `pnpm -F web test:e2e`             | all of the above                   | cross-cutting changes (auth, tRPC client, layout) | —                         |
| `pnpm -F web e2e:coverage --check` | coverage gate (no browsers)        | added a page, use-case, or test                   | pre-merge, in `Checks`    |

**Only `Checks` and `Integration tests` gate a PR.** Smoke, admin and flows
run after merge (`.github/workflows/post-merge-e2e.yml`). A red run posts to
Discord, and you fix forward. Why they stay post-merge: #499, #500.

**One run per tier.** If the full tier is required anyway, don't run a single
spec first "to check": that doubles the build+boot cost. Single-spec runs are
for iterating on a spec you're writing.

**Overlapping runs don't share users.** Each `playwright test` run signs up
its own users and deletes them at the end. Global tables (jobs) are shared.

**Known red: `test:e2e` in one go fails `admin/jobs.spec.ts` (#419).** Each
tier is green on its own, so prefer the per-tier commands. The `flows` upload
specs leave `generate-thumbnail` jobs that crowd the admin tier's seeded rows.
Clear the leftover jobs and admin passes.

Do NOT run `test:e2e:validate` unless explicitly asked: it's destructive
(real S3 objects, mutates the dev user's quota).

`test:e2e:repro` is the bug-repro tier (`e2e/repro/`, gated by `E2E_REPRO`).
It never runs in `test:e2e` or CI. See "Bug Repro" in the root CLAUDE.md.

**Specs must import cleanly with no env.** `e2e:coverage --check` lists every
spec, `validate/` and `repro/` included, with no `.env.local` and no
credentials. Read env and build clients (`createTestS3()`, a db connection)
in a fixture or a `beforeAll`, never at module scope.

**Test data is back-door, typed.** Import `{ test, expect }` from
`e2e/fixtures` and seed preconditions through `@nexus/db/test-db` (factories,
insert/query/scenario helpers, `seedAdversarialLibrary`) or the precondition
fixtures, never hand-written SQL or a raw `postgres` driver. Only the
behavior under test goes through the UI. The layers are in
`docs/conventions/testing.md` § "Authenticated E2E Tests".

**Output is compact:** one summary line on success; on failure, the trimmed
error plus a `context:` path. Read that file first: it's a page snapshot at
the moment of failure. Flaky tests are named even on green runs. Treat them
as bugs.

Full per-test output: `--reporter=list`. Traces: `npx playwright show-report`.
A single test: `npx playwright test <file> -g "<title>"`.

**Never pass `--` before extra args to a pnpm test script.** pnpm forwards
the `--` literally, and Playwright then runs the full suite. Append args
directly (`pnpm -F web test:e2e:smoke subscription.spec.ts`) or run
`pnpm -F web exec playwright test <file>`.
