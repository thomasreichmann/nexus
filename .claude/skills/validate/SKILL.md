---
name: validate
description: End-to-end validate a merged PR or feature against the dev environment — UI + DB assertions with screenshots
argument-hint: '[PR number, commit, or free-form description] (optional)'
allowed-tools: Bash, Read, Grep, Glob, Edit, Write, Task
---

# Validate

Drive a merged change through the real UI + DB on dev (real S3, Supabase, auth, browser) to confirm it works end-to-end. Post-merge only; not a substitute for unit/integration tests.

## Dynamic Context

**Most recent merge on main:**
!`git log -1 --pretty=format:'%h %s%n%b' origin/main 2>/dev/null | head -20 || git log -1 --pretty=format:'%h %s' 2>/dev/null`

**Files changed in last merge:**
!`git diff --name-only HEAD~1..HEAD 2>/dev/null | head -40 || echo "(no diff)"`

## Arguments

**Scope hint:** $ARGUMENTS

## When NOT to use this

- **Pure backend changes with no user-visible surface.** Static analysis + unit tests are enough.
- **Trivial changes** (a typo fix).
- **Pre-merge.** Use the regular test suite during development.

If unsure, ask the user before writing tests.

## Step 1: Determine Scope

Resolve `$ARGUMENTS` to a concrete set of changes:

- **PR number** (e.g. `224`): `gh pr view 224 --json title,body,files`, then `git show <merge-commit>` or `git diff <base>..<head>`.
- **Commit SHA**: `git show <sha> --stat` and `git log -1 --pretty=full <sha>`.
- **Free-form description** ("the new upload-batches flow"): grep the codebase for keywords; ask the user if ambiguous.
- **Empty**: the last merge on main shown above.

Read the whole PR body / commit message: the "why" tells you what to validate.

## Step 2: Propose Test Items

Identify what's at risk and group it into validation items. Consider:

1. **UI golden paths that silently switched implementations.** Same clicks, different backend (new schema, S3 key shape, helper). Highest value.
2. **Old data still works** after a schema or format change. Check statically first: if the new code treats the changed field as opaque, drop the test.
3. **Dashboard / aggregate read paths.** If counters or aggregates changed source of truth, verify the dashboard reflects the new source.
4. **Boundary cases the change introduced.** New quota thresholds, soft caps, warning bands.
5. **DB sanity.** Schema present, migrations applied, no drift between source of truth and aggregates.

Drop items aggressively: three high-leverage tests beat seven low-leverage ones. State the chosen items and each drop with its reason ("opaque field, no parsing, skipped"), then proceed.

Create one `TaskCreate` entry per validation item plus one for cleanup. Mark each `in_progress` as you start it.

## Step 3: DB Sanity (do this first)

Write a temp script at `apps/web/scripts/temp-validate-<slug>.ts`:

```ts
import postgres from 'postgres';
import { config } from 'dotenv';
import { PLAN_LIMITS } from '@nexus/db/plans';

config({ path: '.env.local' });
const sql = postgres(process.env.DATABASE_URL!);

async function main() {
    // 1. Schema: new columns/tables exist
    const cols = await sql`
        SELECT column_name, data_type, is_nullable
        FROM information_schema.columns
        WHERE table_name = '<new-or-changed-table>'
        ORDER BY ordinal_position
    `;
    console.log(cols);

    // 2. Migration applied
    const mig = await sql`
        SELECT hash, created_at
        FROM drizzle.__drizzle_migrations
        ORDER BY created_at DESC LIMIT 5
    `;
    console.log(mig);

    // 3. Drift: a new source-of-truth column matches the legacy aggregate
    //    for all users.
    const drift = await sql`<aggregation comparing new vs legacy source>`;
    console.log(drift.length === 0 ? 'OK no drift' : drift);

    await sql.end();
}
main().catch((e) => {
    console.error(e);
    process.exit(1);
});
```

Run it from the web package, where `tsx` and `.env.local` live: `pnpm -F web exec tsx scripts/temp-validate-<slug>.ts`

If it fails, stop and find out why before any UI work.

## Step 4: UI Validation Spec

Write `apps/web/e2e/smoke/_temp-validate-<slug>.spec.ts` on this skeleton (worked example: `apps/web/e2e/validate/upload-batches-and-quota.spec.ts`):

```ts
import { findUserByEmail, resetUserData } from '@nexus/db/test-db';
import { PLAN_LIMITS } from '@nexus/db/plans';
import { test, expect } from '../fixtures';
import { REGULAR_USER } from '../helpers/auth';
import type { Connection } from '@nexus/db/test-db';

// One shared user and storage_usage row: run serially.
test.describe.configure({ mode: 'serial' });
test.use({ userRole: 'user' });

const SCREENSHOTS = 'test-results/temp-validate-<slug>';

// Hooks see only worker fixtures, so resolve the user from the connection.
async function getUserId(db: Connection): Promise<string> {
    const u = await findUserByEmail(db, REGULAR_USER.email);
    if (!u) throw new Error(`regular user missing: ${REGULAR_USER.email}`);
    return u.id;
}

test.describe('<feature> validation', () => {
    // Deterministic baseline: deletes the user's files, batches and
    // retrievals, zeroes storage_usage.
    test.beforeAll(async ({ db }) => {
        await resetUserData(db, await getUserId(db));
    });
    test.afterAll(async ({ db }) => {
        await resetUserData(db, await getUserId(db));
    });

    test('<item 1>', async ({ page, db, seedUserId: userId }) => {
        // ...
        await page.screenshot({
            path: `${SCREENSHOTS}/01-foo.png`,
            fullPage: true,
        });
    });
});
```

### Patterns that work

- **Hidden file inputs**: `await page.setInputFiles('input[type="file"]', { name, mimeType, buffer })`, not the visible "Browse" proxy button.
- **DB assertions after each UI action**: query through the `db` fixture (`db.query.<table>.findMany(...)`); assert on `s3_key` shape, FK columns, `storage_usage` deltas.
- **Filter DB queries by test-unique names** (timestamps in filenames). Never count all of a user's rows: rows from earlier tests are still there.
- **Screenshot every milestone**: post-selection, post-action, the success state, the failure state under test.
- **Quota / error states**: drive through the UI, assert the error UI appears (e.g. `page.getByRole('button', { name: 'Retry upload' })`), and assert in the DB that no row was created.

### Patterns that fail

- **Parallel tests on shared state.** Always use `mode: 'serial'` plus `--workers=1`; the config's `fullyParallel: true` silently breaks them.
- **Hand-built tRPC URLs** (`?batch=1&input=...`, superjson-wrapped). Drive the UI, or use the page's own fetch via `page.evaluate`.
- **`afterEach`-style cleanup alone.** Put cleanup in `beforeAll` and run serially.

## Step 5: Run and Iterate

```bash
pnpm -F web exec playwright test e2e/smoke/_temp-validate-<slug>.spec.ts \
  --project=smoke --reporter=list --workers=1
```

When a test fails:

1. Read the failure screenshot in `test-results/<test-name>/`.
2. Read `error-context.md` there: its accessibility-tree snapshot shows the real text/role to assert against.
3. Rule out state pollution from an earlier test before blaming the code.
4. Correct wrong assertions, but never loosen a test and never fix the code under test. If the behaviour is wrong, surface it.

## Step 6: Honest Pushback

- Everything passed: say so plainly.
- The code is wrong: surface it directly, not buried in a checklist.
- You dropped an item: name the reason.
- A test couldn't be written (e.g. the UI doesn't expose the behaviour yet): say "not validated".

## Step 7: Cleanup

```bash
rm apps/web/scripts/temp-validate-<slug>.ts
rm apps/web/e2e/smoke/_temp-validate-<slug>.spec.ts
# Screenshots are gitignored under test-results/, leave them.
git status  # confirm clean
```

If the validation surfaced a real bug, do NOT delete: keep the spec as a reproducer until the fix lands.

## Output

A short summary table, one row per validation item, columns: **What / How / Result**. Link screenshots inline where helpful. End with a one-sentence verdict ("ready to ship" / "blocker: <X>").
