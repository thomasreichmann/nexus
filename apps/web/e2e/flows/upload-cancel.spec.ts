/**
 * Ending an upload in flight, by cancelling it or by signing out, must release
 * the `uploading` row `files.upload` minted (#330), and a cancel undoes the
 * part of the upload that had already landed unless the user keeps it (#607).
 * The PUT is stalled locally (`stubS3Puts`) so the upload stays in flight and
 * nothing reaches S3.
 */
import {
    deleteUserByEmail,
    findUserByEmail,
    resetUserData,
    type DB,
} from '@nexus/db/test-db';
import { test, expect } from '../fixtures';
import { signUpViaUi, uniqueTestEmail } from '../helpers/auth';
import { FILE_A, UPLOAD_PAGE_URL, uploadSpecUser } from '../helpers/uploadPage';
import { makeTextFiles, stubS3Puts } from '../helpers/uploadStubs';
import type { Page } from '@playwright/test';

// One worker for the file, so it signs up one user rather than one per worker
// its tests spread to. Not `serial`: no test hands state to the next.
test.describe.configure({ mode: 'default' });
test.use({ dedicatedUserConfig: uploadSpecUser('cancel') });

// In a hook rather than at the end of the tests: both assert on an exact
// status array, so a failure that skipped cleanup would leave rows behind and
// fail a rerun for the wrong reason.
test.afterEach(async ({ db, seedUserId }) => {
    await resetUserData(db, seedUserId);
});

async function readStatuses(db: DB, userId: string) {
    const files = await db.query.files.findMany({
        where: (f, { eq }) => eq(f.userId, userId),
    });
    return files.map((f) => f.status).sort();
}

// The whole-upload Cancel in the page's bottom bar, through its confirmation.
async function cancelUpload(
    page: Page,
    { keepUploaded = false } = {}
): Promise<void> {
    await page.getByRole('button', { name: 'Cancel upload' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByText('Cancel the upload?')).toBeVisible();
    if (keepUploaded) {
        await dialog
            .getByRole('checkbox', { name: 'Keep the files already uploaded' })
            .click();
    }
    await dialog.getByRole('button', { name: 'Cancel upload' }).click();
}

test(
    'cancelling an in-flight upload strands no uploading row',
    { tag: ['@page:/dashboard/upload', '@uc:upload-cancel-cleanup'] },
    async ({ page, db, seedUserId }) => {
        // Stall the presigned PUT rather than failing it: the upload stays in
        // flight (so Cancel is the live affordance) and no object is ever
        // written.
        await stubS3Puts(page, { stall: true });
        const statuses = () => readStatuses(db, seedUserId);

        await page.goto(UPLOAD_PAGE_URL);
        await page.setInputFiles('[data-testid="file-input"]', [FILE_A]);
        await page.getByRole('button', { name: 'Upload 1 file' }).click();

        // Cancel only cleans up what `files.upload` already minted, so wait for
        // the row before clicking — otherwise the test passes on a no-op.
        await expect.poll(statuses, { timeout: 15_000 }).toEqual(['uploading']);

        // A file this small has no Cancel of its own (it is done before
        // one could be clicked); the upload's Cancel is the way out, and
        // cleanup only fires once it is confirmed.
        await cancelUpload(page);

        // The whole point of #330: no row left hidden in `uploading`, where no
        // list would ever show it and its S3 bytes would stay billed.
        await expect.poll(statuses, { timeout: 15_000 }).toEqual(['deleted']);
    }
);

// Cancel is an undo (#607): a batch named after a shoot and holding a third
// of it reads, later, as the shoot being archived. So what had uploaded goes
// too, unless the user asks to keep it, and then the batch still expects the
// rest so the library says it is unfinished.
test.describe('cancelling an upload partway', () => {
    const files = makeTextFiles(3, 'cancel-wave');

    // One file lands, the other two stay in flight for as long as it takes.
    async function uploadPartway(
        page: Page,
        statuses: () => Promise<string[]>
    ) {
        await stubS3Puts(page, { stall: true, stallExcept: files[0].name });
        await page.goto(UPLOAD_PAGE_URL);
        await page.setInputFiles('[data-testid="file-input"]', files);
        await page.getByRole('button', { name: 'Upload 3 files' }).click();
        await expect(page.getByText(/Uploading — 1 of 3 files/)).toBeVisible({
            timeout: 15_000,
        });
        await expect
            .poll(statuses, { timeout: 15_000 })
            .toEqual(['available', 'uploading', 'uploading']);
    }

    test(
        'deletes the files it had already uploaded and returns to an empty page',
        { tag: ['@page:/dashboard/upload', '@uc:upload-cancel-wave'] },
        async ({ page, db, seedUserId }) => {
            const statuses = () => readStatuses(db, seedUserId);
            await uploadPartway(page, statuses);

            await cancelUpload(page);

            await expect
                .poll(statuses, { timeout: 15_000 })
                .toEqual(['deleted', 'deleted', 'deleted']);
            await expect(page.locator('[data-sonner-toast]')).toContainText(
                '1 file already uploaded was removed from your vault'
            );
            await expect(
                page.getByText('Drop files or folders here to upload')
            ).toBeVisible();
        }
    );

    test(
        'keeps the uploaded files when asked to, in a batch still expecting the rest',
        { tag: ['@page:/dashboard/upload', '@uc:upload-cancel-wave'] },
        async ({ page, db, seedUserId }) => {
            const statuses = () => readStatuses(db, seedUserId);
            await uploadPartway(page, statuses);

            await cancelUpload(page, { keepUploaded: true });

            await expect
                .poll(statuses, { timeout: 15_000 })
                .toEqual(['available', 'deleted', 'deleted']);
            await expect(page.locator('[data-sonner-toast]')).toContainText(
                '1 file already uploaded stays in your vault'
            );
            const batches = await db.query.uploadBatches.findMany({
                where: (b, { eq }) => eq(b.userId, seedUserId),
            });
            expect(batches.map((b) => b.expectedFileCount)).toEqual([3]);
        }
    );
});

// A wave outlives the upload page now (#399), so sign-out is what ends it: the
// next account to sign in on this tab must not inherit it, and its server rows
// must be released while the session can still authorize that.
test.describe('signing out', () => {
    // A user and session of its own: signing out revokes the session, which
    // must not be the one the dedicated user's state file holds.
    const SIGN_OUT_USER = {
        email: uniqueTestEmail('upload-sign-out'),
        password: 'upload-sign-out-e2e-password-123',
        name: 'Upload Sign Out E2E',
    };
    test.use({ storageState: { cookies: [], origins: [] } });
    test.afterAll(async ({ db }) => {
        await deleteUserByEmail(db, SIGN_OUT_USER.email);
    });

    test(
        'signing out mid-wave ends it and strands no uploading row',
        { tag: ['@page:/dashboard/upload', '@uc:upload-sign-out-clears'] },
        async ({ page, db }) => {
            await stubS3Puts(page, { stall: true });
            await signUpViaUi(page, SIGN_OUT_USER);
            const user = await findUserByEmail(db, SIGN_OUT_USER.email);

            await page.goto(UPLOAD_PAGE_URL);
            await page.setInputFiles('[data-testid="file-input"]', [FILE_A]);
            await page.getByRole('button', { name: 'Upload 1 file' }).click();
            await expect
                .poll(() => readStatuses(db, user!.id), { timeout: 15_000 })
                .toEqual(['uploading']);

            await page.getByRole('button', { name: 'User menu' }).click();
            await page.getByRole('menuitem', { name: 'Sign out' }).click();
            await expect(page).toHaveURL(/\/$/, { timeout: 10_000 });

            // Released before the session ended, not eventually: once the
            // landing page shows, the row is already out of `uploading`.
            expect(await readStatuses(db, user!.id)).toEqual(['deleted']);
        }
    );
});
