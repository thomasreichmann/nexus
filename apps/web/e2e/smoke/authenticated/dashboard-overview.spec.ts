/**
 * The dashboard overview's two views (#606): an account with nothing in it
 * gets one prompt to upload, and one with files gets the storage card, its
 * newest batches and its retrievals.
 *
 * Its own user: which view renders is decided by whether the library is
 * empty, and other specs empty and fill the shared smoke user's.
 */
import {
    type UploadBatch,
    insertFile,
    insertStorageUsage,
    insertUploadBatch,
    resetUserData,
} from '@nexus/db/test-db';
import { test as base, expect } from '../../fixtures';
import { type TestUser } from '../../helpers/auth';
import { expectBatchOpen } from '../../helpers/fileBrowser';
import type { Locator, Page } from '@playwright/test';

const SPEC_USER: TestUser = {
    email: 'dashboard-overview-e2e@test.local',
    password: 'dashboard-overview-e2e-password-123',
    name: 'Dashboard Overview E2E',
};
const BATCH_NAME = 'Overview Batch';

const test = base.extend<{ populatedLibrary: UploadBatch }>({
    // Test-scoped with teardown, so the first-run test finds the account
    // empty whichever order the two run in.
    populatedLibrary: async ({ db, seedUserId }, use) => {
        const batch = await insertUploadBatch(db, {
            userId: seedUserId,
            name: BATCH_NAME,
        });
        await insertFile(db, {
            userId: seedUserId,
            batchId: batch.id,
            name: 'overview-a.jpg',
            mimeType: 'image/jpeg',
            size: 2048,
        });
        await insertFile(db, {
            userId: seedUserId,
            batchId: batch.id,
            name: 'overview-b.pdf',
            mimeType: 'application/pdf',
            size: 1024,
        });
        // The back door skips the upload path that keeps this row current.
        await insertStorageUsage(db, {
            userId: seedUserId,
            usedBytes: 3072,
            fileCount: 2,
        });

        await use(batch);

        await resetUserData(db, seedUserId);
    },
});

// One worker for the file: smoke runs fullyParallel, and each worker would
// provision the same dedicated user.
test.describe.configure({ mode: 'default' });
test.use({
    dedicatedUserConfig: {
        user: SPEC_USER,
        statePath: 'e2e/.auth/dashboard-overview.json',
    },
});

test(
    'an empty account gets one prompt to upload, not empty cards',
    { tag: ['@page:/dashboard', '@uc:dashboard-first-run'] },
    async ({ page, consoleErrors }) => {
        await page.goto('/dashboard');

        await expect(
            page.getByRole('heading', { name: 'Your vault is empty' })
        ).toBeVisible();
        await expect(page.getByText('Deep storage')).toBeVisible();
        await expect(page.getByText('Restore within 48 hours')).toBeVisible();
        // The outline behind the prompt is shapes only: no card, and so no
        // zero or empty list, renders for an account with nothing to count.
        await expect(page.locator('[data-slot="card-title"]')).toHaveCount(0);

        // A link, though Base UI's Button gives it the button role.
        await page.getByRole('button', { name: 'Upload files' }).click();
        await expect(page).toHaveURL(/\/dashboard\/upload$/);

        expect(consoleErrors).toEqual([]);
    }
);

test(
    'an account with files gets its storage, newest batches and retrievals',
    { tag: ['@page:/dashboard', '@uc:dashboard-widgets-render'] },
    async ({ page, consoleErrors, populatedLibrary }) => {
        await page.goto('/dashboard');

        await expect(page.getByText('2 files in 1 batch')).toBeVisible();
        await expect(
            page.getByRole('heading', { name: 'Your vault is empty' })
        ).toHaveCount(0);

        const storage = card(page, 'Storage');
        await expect(storage.getByText('3 KB', { exact: true })).toBeVisible();
        // The bar's parts are named in text too, for anyone not reading
        // colour.
        await expect(
            storage.getByRole('img', {
                name: 'Storage by type: Images 2 KB, 1 file, Documents 1 KB, 1 file',
            })
        ).toBeVisible();
        await expect(storage.getByRole('listitem')).toHaveText([
            /^Images\s*2 KB$/,
            /^Documents\s*1 KB$/,
        ]);

        await expect(
            card(page, 'Retrievals').getByText('Nothing is being retrieved')
        ).toBeVisible();

        const row = card(page, 'Recent batches')
            .getByRole('link')
            .filter({ hasText: BATCH_NAME });
        await expect(row.getByText('2 files · 3 KB')).toBeVisible();
        await expect(row.getByText('Archived', { exact: true })).toBeVisible();

        await row.click();
        await expect(page).toHaveURL(
            new RegExp(`batch=${populatedLibrary.id}`)
        );
        await expectBatchOpen(page, BATCH_NAME);

        expect(consoleErrors).toEqual([]);
    }
);

function card(page: Page, title: string): Locator {
    return page.locator('[data-slot="card"]').filter({
        has: page.locator('[data-slot="card-title"]', { hasText: title }),
    });
}
