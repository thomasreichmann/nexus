# CLAUDE.md - web

Before working on storage/S3, read `docs/guides/storage.md` (S3 module API).

## E2E Tests

They run against a production build on an ephemeral port, so each run builds
first and coexists with `pnpm dev`. Pick the smallest tier that covers the
change and run it once: a single spec "to check" before the full tier doubles
the build cost.

- `pnpm -F web test:e2e:smoke`: page renders and light flows. REQUIRED after
  changing any page or component.
- `pnpm -F web test:e2e:flows`: file browser and upload interactions. Run
  after changing the files/upload UI or their routers.
- `pnpm -F web test:e2e:admin`: admin jobs, files and dev tools.
- `pnpm -F web test:e2e`: all three, for cross-cutting changes (auth, tRPC
  client, layout). Known red (#419): in one go, `admin/jobs.spec.ts` fails on
  the `generate-thumbnail` jobs the flows tier leaves behind. Prefer the
  per-tier commands, or clear the leftover jobs.
- `pnpm -F web e2e:coverage --check`: the coverage gate, no browsers. Run
  after adding a page, use-case or test.
- `test:e2e:validate`: do NOT run unless explicitly asked. It is destructive
  (real S3 objects, mutates the dev user's quota).
- `test:e2e:repro`: the bug-repro tier (`e2e/repro/`, gated by `E2E_REPRO`),
  never in CI. See "Bug Repro" in the root CLAUDE.md.

Only `Checks` (which runs the coverage gate) and `Integration tests` gate a
PR. Smoke, flows and admin run after merge
(`.github/workflows/post-merge-e2e.yml`). A red run posts to Discord, and you
fix forward.

### Running

- **Never pass `--` before extra args to a pnpm test script.** pnpm forwards
  it literally and Playwright runs the full suite. Append args directly
  (`pnpm -F web test:e2e:smoke subscription.spec.ts`) or run
  `pnpm -F web exec playwright test <file> -g "<title>"`.
- Output is one summary line on success. On failure it is the trimmed error
  plus a `context:` path: read that file first, it is a page snapshot at the
  moment of failure. Full output: `--reporter=list`. Traces:
  `npx playwright show-report`.
- Flaky tests are named even on green runs. Treat them as bugs.
- Overlapping runs don't share users: each run signs up its own and deletes
  them at the end. Global tables (jobs) are shared.

### Writing specs

- Import `{ test, expect }` from `e2e/fixtures`. Seed preconditions through
  `@nexus/db/test-db` (factories, insert/query/scenario helpers,
  `seedAdversarialLibrary`) or the precondition fixtures, never hand-written
  SQL or a raw `postgres` driver. Only the behaviour under test goes through
  the UI. The layers are in `docs/conventions/testing.md` § "Authenticated
  E2E Tests".
- Specs must import cleanly with no env. `e2e:coverage --check` lists every
  spec, `validate/` and `repro/` included, with no `.env.local` and no
  credentials. Read env and build clients (`createTestS3()`, a db connection)
  in a fixture or a `beforeAll`, never at module scope.
