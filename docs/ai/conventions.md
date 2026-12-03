---
title: Code Conventions
created: 2025-12-29
updated: 2026-12-03
status: active
tags:
    - ai
    - conventions
    - standards
aliases:
    - Naming Conventions
    - Style Guide
ai_summary: 'Naming, structure, and style rules for consistent code'
---

# Code Conventions

Terse reference for AI agents. Detailed examples with code: [[../conventions/naming|Naming]], [[../conventions/typescript|TypeScript]], [[../conventions/components|Components]], [[../conventions/error-handling|Error Handling]], [[../conventions/testing|Testing]].

## File Naming

- Components: `PascalCase.tsx` (`FileUploader.tsx`)
- Utilities: `camelCase.ts` (`formatBytes.ts`)
- Hooks: `useCamelCase.ts` (`useFileUpload.ts`)
- Tests: `*.test.ts` / `*.spec.ts` (`formatBytes.test.ts`)

## Library (`apps/web/lib/`) Organization

- **Domain folders**: `lib/auth/*`, `lib/env/*`, `lib/trpc/*`, `lib/storage/*`
- **Concept modules**: one cohesive concept per file, not one function per file
- **Client/server**: split into `client.ts` and `server.ts` when needed (`lib/auth/`)
- **Promotion**: keep helpers local until reused, then move them to `lib/<domain>/`
- **Namespace exports**: multi-operation modules export one namespace object (canonical: `lib/storage/`)

## Naming Rules

- **Components**: PascalCase, descriptive (`FileUploader` not `FU`)
- **Functions**: camelCase, verb prefix (`uploadFile`, `getStorageTier`)
- **Variables**: `is` prefix for booleans, no abbreviations, no generic names
- **Props**: named interface above component (`interface FileCardProps`)
- **Comments**: explain WHY, not WHAT

## Component Structure

- Use `function` declarations (not `const` arrows) for components
- Main export first, helper components below
- Split large components into section files when needed

## TypeScript

- Interfaces for objects, types for unions/primitives
- Explicit return types on public/exported functions
- Never use `any` — use `unknown` instead
- Import order: React → External → Internal (`@/`) → Relative → Types

## Error Handling

- tRPC errors: global error link → Sonner toast
- Route errors: `error.tsx` / `global-error.tsx`
- Form validation: TanStack Form + Zod, inline
- Form submission: custom `onError` → toast
- Domain errors set user-facing messages. The error link replaces codes mapped in `domainErrorMessages`, `INTERNAL_SERVER_ERROR` and non-prose messages with fixed or generic copy
- Configure a mutation's toast only with `toastContext(...)` from `@/lib/trpc/error-link`: `{ errorMessage }` replaces the generic fallback, `{ skipToast: true }` suppresses the toast. Never build the context literal by hand

## Testing

- Before writing or reviewing a test, read [[../conventions/testing#Writing a test|Writing a test]]. Tiers and commands: [[../conventions/testing|Testing]], `apps/web/CLAUDE.md`
- Every new page gets a smoke test: public pages in `e2e/smoke/` with `setupConsoleErrorTracking`, authenticated pages in `e2e/smoke/authenticated/` with the `authenticated` fixture (`userRole`)
- Repository/query code: a real-DB `*.integration.test.ts` next to the code, never a mocked DB

## Layout / Responsive Safety

For wide content: filenames, tables, charts, user text (#311).

- Put `min-w-0` on every flex/grid child that holds wide content. Without it
  the child cannot shrink, and no `overflow-x-auto` wrapper below it engages.
- Render user-supplied filenames through `MiddleTruncateName`
  (`components/dashboard/MiddleTruncateName.tsx`), never `truncate`.
- `truncate` needs a width-constrained ancestor: in a table, `w-full max-w-0`
  on the cell or `table-fixed`; in flex/grid, `min-w-0` up the chain.
- Scroll the wide element (`overflow-x-auto`). No shell-level
  `overflow-hidden`: it hides overflow as clipping.
- Verify against `seedAdversarialLibrary` at a ≤390px viewport, never an
  empty account (exemplar: `e2e/smoke/authenticated/mobile-overflow.spec.ts`).

## Server Architecture

- **Repository** (`packages/db/src/repositories/`): pure data access via factory pattern
- **Service** (`server/services/`): business logic, domain errors
- **tRPC** (`server/trpc/routers/`): input validation, thin delegation

Full pattern: [[../guides/server-architecture|Server Architecture Guide]].

## Auth Enforcement

- `apps/web/proxy.ts` guards `/dashboard/*` with an optimistic cookie-presence check (no DB hit). It redirects signed-out users to `/sign-in?redirect=<path>` and signed-in users away from the auth pages. It is UX only: a forged cookie gets past it
- Real enforcement is tRPC's `protectedProcedure`
- A dashboard page that fetches data in a server component must run its own `auth.api.getSession` check (precedent: `app/(dashboard)/dashboard/admin/layout.tsx`)

## DB Migrations (Expand/Contract)

`post-merge.yml` migrates dev and prod within ~1 minute of merge, before the
web and worker deploys.

- Every migration must be compatible with the bundle deployed both before and
  after its merge.
- A schema change and the code that reads it ship in one PR: prod code never
  goes live before its migration (#556, `apps/web/README.md` → Deployment).
- Destructive DDL (`DROP TABLE`/`DROP COLUMN`, `RENAME`, `SET DATA TYPE`)
  ships alone: merge the code that stops referencing the object, wait until
  it is deployed on every plane (web + worker), then merge the migration in
  its own PR, labelled `migration:destructive`. `pr-check.yml` fails
  without the label.
- Infra rails (webhook route, queue, schedule) follow the same order:
  provision the new path first, remove the old one in a follow-up merge.
- Migrate with `pnpm -F db db:migrate`, never `drizzle-kit migrate`, which
  has no lock timeout (#555). Failed or stuck prod migration:
  [[../infra/prod-db-locks|Prod DB Locks]].

## Issue-Driven Development

All non-trivial work requires a GitHub Issue with scope, acceptance criteria, and out-of-scope.

## Related

- [[patterns|Code Patterns]] - Implementation examples
- [[context|Project Context]] - Background and architecture
- [[_index|Back to AI Docs]]
