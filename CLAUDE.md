# CLAUDE.md

## Project Overview

Nexus is a deep storage solution using AWS S3 tiers (Standard → Glacier) for cost-effective file archival. "Dropbox for archival."

## Commands

**REQUIRED before committing:** `pnpm check` (runs prettier check + lint + build + test).
**REQUIRED after modifying pages/components:** `pnpm -F web test:e2e:smoke`.
**REQUIRED after adding a page, use-case, or e2e test:** `pnpm -F web e2e:coverage --check`.
Run these bare — never pipe through `tail`/`grep`/`head`. Output is already
condensed for agents (one line on green, actionable-only on red); truncating
it hides the error the wrapper surfaced. Noisy output is a wrapper bug to fix,
not something to pipe around. More detail: `pnpm check --verbose`.
`pnpm check` failing on a missing env var (`RESEND_API_KEY`, `RESEND_FROM_EMAIL`, …)
in a clean checkout or fresh worktree means `apps/web/.env.local` is missing or
stale: copy it from the main checkout, or run `pnpm env:pull` (needs Vercel access).
Full E2E tier table and test-selection gotchas: `apps/web/CLAUDE.md`.

## Database (Drizzle)

Schema in `packages/db/` (`@nexus/db`). Env vars: `import { env } from '@/lib/env'`.

```bash
pnpm -F db db:generate         # Generate migration from schema changes
pnpm -F db db:migrate          # Apply pending migrations (3s lock wait + retries; stuck → docs/infra/prod-db-locks.md)
pnpm -F db db:studio           # Open Drizzle Studio
pnpm -F db db:custom <name>    # Empty migration for RLS/functions
pnpm -F db db:query "<sql>"    # Read-only raw SQL against the current env's DB (forensics)
```

## Stripe

Stripe CLI is installed and authenticated to the sandbox (test-mode only; live mode pending).

## Bug Repro

Reproduce bugs as specs in `apps/web/e2e/repro/`, never scratch scripts. The
tier (`pnpm -F web test:e2e:repro`, env-gated) doesn't run in CI, so red specs
are safe to commit. Copy the exemplar (a graduated repro spec,
`e2e/smoke/authenticated/mobile-overflow.spec.ts`) — its header and the
`e2e/helpers` docblocks document the rest.

If a scratch script is unavoidable: run it from inside a workspace package,
import `@playwright/test` (not `playwright`), wrap in `main().catch(...)` (no
top-level await), arrows only in `page.evaluate`, target `$PORT` not `:3000`.

## "Tested" Claims

Write "tested" only for behaviour you watched happen, and cite what you
observed in the same sentence or parenthetical: `(tested YYYY-MM-DD on #572)`
or a run URL. Behaviour nobody observed is "inferred". `pnpm check` fails on a
dated "tested" claim in any tracked file that cites no `#<number>` or URL
(#575).

## Required Reading

- **Before writing code:** `docs/ai/conventions.md` — naming, structure, style
- **When unfamiliar with project:** `docs/ai/context.md` — data model, architecture
- **When writing or reviewing tests:** `docs/conventions/testing.md` § "Writing a test" — workflow (`pnpm cov:touched` → decide → write → break it), which level, no fake DB, four pillars, quadrants, smells
- **When writing UI features:** `docs/guides/e2e-testing-guidelines.md` — E2E decisions
- **Before creating GitHub issues:** `docs/ai/github-workflow.md` — issue format & labels
- **To refresh the README demo GIF/MP4:** `docs/ai/recording-captures.md` — `pnpm capture` (the `tooling/capture` scene recorder)

## Git & Workflow

- Conventional commit messages: `feat: add login form (#42)`
- All non-trivial work should have a GitHub Issue before starting
- PRs reference issues: `Closes #42` or `No-Issue: <reason>` for trivial changes
- Merge with `pnpm merge-train <pr> [<pr>…]`: a PR behind `main` can't merge, so it updates each branch, waits for checks and merges, one PR at a time (`docs/ai/github-workflow.md` § "Merging PRs")
