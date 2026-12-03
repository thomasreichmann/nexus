# CLAUDE.md - db

Schema, repositories and migrations (`@nexus/db`). Commands are in the root
CLAUDE.md under "Database (Drizzle)".

## Migrations (expand/contract)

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
  `docs/infra/prod-db-locks.md`.
