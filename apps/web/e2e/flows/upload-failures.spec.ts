/**
 * A file that fails to upload: its error state and retry, and the wave around
 * it carrying on. The isolation test's siblings confirm for real rows (PUT
 * answered locally by `stubS3Puts`); the retry test aborts `files.upload`, so
 * it creates nothing.
 */
import { resetUserData } from '@nexus/db/test-db';
import { MAX_CONCURRENT_FILES } from '@/lib/upload/limits';
import { test, expect } from '../fixtures';
import { interceptTrpcCalls } from '../helpers/trpc';
import {
    failedRows,
    FILE_A,
    UPLOAD_PAGE_URL,
    uploadOutcome,
    uploadSpecUser,
} from '../helpers/uploadPage';
import { makeTextFiles, stubS3Puts } from '../helpers/uploadStubs';

// One worker for the file, so it signs up one user rather than one per worker
// its tests spread to. Not `serial`: no test hands state to the next.
test.describe.configure({ mode: 'default' });
test.use({ dedicatedUserConfig: uploadSpecUser('failures') });

// In a hook rather than at the end of each test, so a failed test can't leave
// rows behind for the next one's exact counts.
test.afterEach(async ({ db, seedUserId }) => {
    await resetUserData(db, seedUserId);
});

test(
    'failed upload shows the error state and retry re-attempts it',
    { tag: ['@page:/dashboard/upload', '@uc:upload-failure-retry'] },
    async ({ page }) => {
        const uploadCalls = await interceptTrpcCalls(page, 'files.upload');

        await page.goto(UPLOAD_PAGE_URL);

        await page.setInputFiles('[data-testid="file-input"]', [FILE_A]);
        await page.getByRole('button', { name: 'Upload 1 file' }).click();

        // First attempt fails → the file is listed as needing attention,
        // with its retry.
        const retry = failedRows(page).getByRole('button', { name: 'Retry' });
        await expect(retry).toBeVisible({ timeout: 15_000 });
        await expect(uploadOutcome(page)).toHaveAttribute(
            'data-tone',
            'failed'
        );

        await retry.click();

        // Retry re-fires the same mutation (still intercepted → errors again).
        await expect
            .poll(() => uploadCalls.length, { timeout: 10_000 })
            .toBe(2);
        await expect(retry).toBeVisible({ timeout: 15_000 });
    }
);

// The chunk pool inside a single file is deliberately fail-fast — its siblings
// are parts of one object. A *file* pool has to be the opposite.
test(
    'one file failing mid-wave leaves its siblings running',
    { tag: ['@page:/dashboard/upload', '@uc:upload-failure-isolation'] },
    async ({ page }) => {
        const files = makeTextFiles(MAX_CONCURRENT_FILES + 1, 'queue-isolate');
        const doomed = files[1].name;
        await stubS3Puts(page, { holdMs: 200, failFor: doomed });

        await page.goto(UPLOAD_PAGE_URL);
        await page.setInputFiles('[data-testid="file-input"]', files);
        await page
            .getByRole('button', { name: `Upload ${files.length} files` })
            .click();

        // The failed file keeps its own error state and Retry affordance...
        await expect(failedRows(page)).toHaveCount(1, { timeout: 30_000 });
        await expect(
            failedRows(page).getByRole('button', { name: 'Retry' })
        ).toBeVisible();
        // ...and every other file in the wave still finishes: the result
        // owns the failure instead of claiming success.
        const outcome = uploadOutcome(page);
        await expect(outcome).toHaveAttribute('data-tone', 'partial', {
            timeout: 30_000,
        });
        await expect(outcome).toContainText(
            `${files.length - 1} of ${files.length} files`
        );

        // The failed row explains itself in words, not an HTTP status.
        await expect(
            failedRows(page).getByText('Upload failed — try again')
        ).toBeVisible();
    }
);
