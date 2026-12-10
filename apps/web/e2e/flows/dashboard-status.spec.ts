/**
 * The dashboard's Recent batches list and Retrievals card speak the file
 * browser's derived status vocabulary, not the raw DB column (#358, #413).
 *
 * DB `files.status = 'available'` means "archived, not downloadable", so a
 * surface that prints the column shows "Available" for a batch the file
 * browser calls Archived. Every seeded file here is DB `available` or
 * `restoring`; what each batch must read is decided by its file's active
 * retrieval.
 *
 * Its own dedicated user, like the other flows, so the exact counts on the
 * Retrievals card can't race a spec sharing the regular user.
 */
import {
    type UploadBatch,
    deleteUserData,
    insertFile,
    insertRetrieval,
    insertUploadBatch,
} from '@nexus/db/test-db';
import { test as base, expect } from '../fixtures';
import { type TestUser } from '../helpers/auth';
import type { Locator, Page } from '@playwright/test';

const DASHBOARD_USER: TestUser = {
    email: 'dashboard-status-e2e@test.local',
    password: 'dashboard-status-e2e-password-123',
    name: 'Dashboard Status E2E',
};
const STATE_PATH = 'e2e/.auth/dashboard-status.json';
const PAGE_URL = '/dashboard';

interface SeededBatches {
    /** One DB `available` file, no retrieval: the case #358 rendered as "Available". */
    untouched: UploadBatch;
    /** One DB `available` file with a `ready` retrieval: downloadable right now. */
    thawed: UploadBatch;
    /** One DB `restoring` file with an `in_progress` retrieval. */
    thawing: UploadBatch;
}

const test = base.extend<
    NonNullable<unknown>,
    { seededBatches: SeededBatches }
>({
    seededBatches: [
        async ({ db, dedicatedUser }, use) => {
            const userId = dedicatedUser!.userId;

            const untouched = await insertUploadBatch(db, {
                userId,
                name: 'Dash untouched',
            });
            await insertFile(db, {
                userId,
                batchId: untouched.id,
                name: 'dash-untouched.txt',
                size: 500,
                status: 'available',
            });

            const thawed = await insertUploadBatch(db, {
                userId,
                name: 'Dash thawed',
            });
            const thawedFile = await insertFile(db, {
                userId,
                batchId: thawed.id,
                name: 'dash-thawed.pdf',
                size: 3000,
                status: 'available',
            });
            await insertRetrieval(db, {
                userId,
                fileId: thawedFile.id,
                status: 'ready',
            });

            const thawing = await insertUploadBatch(db, {
                userId,
                name: 'Dash thawing',
            });
            const thawingFile = await insertFile(db, {
                userId,
                batchId: thawing.id,
                name: 'dash-thawing.mov',
                size: 4000,
                status: 'restoring',
            });
            await insertRetrieval(db, {
                userId,
                fileId: thawingFile.id,
                status: 'in_progress',
            });

            await use({ untouched, thawed, thawing });

            await deleteUserData(db, userId);
        },
        { scope: 'worker' },
    ],
});

test.describe.configure({ mode: 'serial' });
test.use({
    dedicatedUserConfig: { user: DASHBOARD_USER, statePath: STATE_PATH },
});

test(
    'Recent batches shows derived status, not the DB column',
    { tag: ['@page:/dashboard', '@uc:dashboard-recent-batches-status'] },
    async ({ page, seededBatches }) => {
        await page.goto(PAGE_URL);

        await expectDerivedStatuses(page, seededBatches);
        await expect(page.getByText('Available', { exact: true })).toHaveCount(
            0
        );
    }
);

test(
    'Recent batches shows the same derived status on a phone',
    { tag: ['@page:/dashboard', '@uc:dashboard-recent-batches-status'] },
    async ({ page, seededBatches }) => {
        // Below lg the status moves to a line of its own under the counts;
        // it must still be on screen, not dropped with the date column.
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(PAGE_URL);

        await expectDerivedStatuses(page, seededBatches);
    }
);

test(
    'Retrievals card counts a ready retrieval apart from in-progress ones',
    { tag: ['@page:/dashboard', '@uc:dashboard-retrievals-count'] },
    async ({ page, seededBatches }) => {
        // At lg the card is a fixed w-80 column and Badge is nowrap: the
        // header badge must stay inside the card with both counts showing.
        await page.setViewportSize({ width: 1024, height: 900 });
        await page.goto(PAGE_URL);
        await expect(batchRow(page, seededBatches.untouched)).toBeVisible();

        // One thawing, one thawed: the thawed one is waiting on the user, so
        // it must not inflate the in-progress count.
        const badge = page.getByText('1 retrieving · 1 ready', { exact: true });
        await expect(badge).toBeVisible();
        const card = page.locator('[data-slot="card"]', { has: badge });
        const badgeBox = (await badge.boundingBox())!;
        const cardBox = (await card.boundingBox())!;
        expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(
            cardBox.x + cardBox.width
        );
    }
);

async function expectDerivedStatuses(
    page: Page,
    batches: SeededBatches
): Promise<void> {
    await expect(
        batchRow(page, batches.untouched).getByText('Archived', { exact: true })
    ).toBeVisible();
    await expect(
        batchRow(page, batches.thawed).getByText('Ready to download', {
            exact: true,
        })
    ).toBeVisible();
    await expect(
        batchRow(page, batches.thawing).getByText('Retrieving', { exact: true })
    ).toBeVisible();
}

/** A batch's row in the Recent batches card: a link into the library. */
function batchRow(page: Page, batch: UploadBatch): Locator {
    return page
        .locator('[data-slot="card"]', { hasText: 'Recent batches' })
        .getByRole('link')
        .filter({ hasText: batch.name });
}
