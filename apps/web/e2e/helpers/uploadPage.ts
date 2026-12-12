/**
 * Shared by the upload flow specs (`e2e/flows/upload-*.spec.ts`). They are
 * split by what they exercise, each as its own dedicated user, so the groups
 * run on parallel workers instead of as one serial chain (#499).
 */
import { expect, type Locator, type Page } from '@playwright/test';
import type { TestUser } from './auth';

export const UPLOAD_PAGE_URL = '/dashboard/upload';

export const FILE_A = {
    name: 'queue-a.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('queue file a\n'),
};
export const FILE_B = {
    name: 'queue-b.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('queue file b — slightly longer\n'),
};

/**
 * The `dedicatedUserConfig` for one upload spec: base names, which the fixture
 * scopes to the run and worker (#484). One slug per spec file, so no two files
 * ever share a user's data.
 */
export function uploadSpecUser(slug: string): {
    user: TestUser;
    statePath: string;
} {
    return {
        user: {
            email: `upload-${slug}-e2e@test.local`,
            password: `upload-${slug}-e2e-password-123`,
            name: `Upload ${slug} E2E`,
        },
        statePath: `e2e/.auth/upload-${slug}.json`,
    };
}

/** The result a settled upload shows at the head of its card (#607). */
export function uploadOutcome(page: Page): Locator {
    return page.getByTestId('upload-outcome');
}

/**
 * Waits for the upload to settle with all `fileCount` files uploaded. The
 * result is what says so: the per-file rows fold away once a queue is
 * submitted, so there is no "Uploaded" per row to count.
 */
export async function expectAllUploaded(
    page: Page,
    fileCount: number,
    timeout = 30_000
): Promise<void> {
    const outcome = uploadOutcome(page);
    await expect(outcome).toHaveAttribute('data-tone', 'success', { timeout });
    await expect(outcome).toContainText(
        `${fileCount} ${fileCount === 1 ? 'file' : 'files'} ·`
    );
}

/** A file that failed, in the "Needs attention" list above the queue. */
export function failedRows(page: Page): Locator {
    return page.getByTestId('upload-failed-row');
}

/** A file in flight, in the "Uploading now" rows above the queue. */
export function uploadingNowRows(page: Page): Locator {
    return page.getByTestId('upload-activity-row');
}
