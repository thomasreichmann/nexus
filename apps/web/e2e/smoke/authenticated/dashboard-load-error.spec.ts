/**
 * #379 regression: a dashboard query that failed left its surface on the
 * loading placeholder (the sidebar's "Loading...", the Storage skeleton) or
 * on a confident empty state (a zero file count, an empty list), and nothing
 * on screen offered a way out short of a reload.
 *
 * The first, second and last test graduated from e2e/repro/: born red on
 * the live bug, flipped green by the #379 fix with no change to their
 * assertions. The other two pin decisions the fix made.
 *
 * Those three abort every tRPC request, not one procedure: the dashboard's
 * queries travel as one batch, so losing that request is the failure the
 * issue describes, and it takes every card down at once. The other two fail
 * one procedure inside a batch that otherwise answers.
 *
 * React Query retries a failed query 3x (~7s) before it settles into an
 * error, hence the 15s timeouts. No `consoleErrors` assertion: an aborted
 * request logs a network error by design.
 *
 * Its own user with one batch seeded (#606): an account whose library
 * answers "no batches" gets the first-run view, which has none of these
 * cards, and the shared smoke user's library is emptied by other specs.
 */
import {
    deleteUserData,
    insertFile,
    insertUploadBatch,
} from '@nexus/db/test-db';
import { test as base, expect } from '../../fixtures';
import { type TestUser } from '../../helpers/auth';
import { failTrpcProcedure } from '../../helpers/trpc';
import type { Locator, Page } from '@playwright/test';

const SPEC_USER: TestUser = {
    email: 'dashboard-load-error-e2e@test.local',
    password: 'dashboard-load-error-e2e-password-123',
    name: 'Dashboard Load Error E2E',
};

const TRPC_ROUTE = '**/api/trpc/**';
const LOAD_ERROR = /couldn.t load/i;
const SETTLE_TIMEOUT = 15_000;
// React Query's default: the first try and three retries.
const ATTEMPTS_PER_FAILED_LOAD = 4;

const test = base.extend<NonNullable<unknown>, { seededLibrary: void }>({
    seededLibrary: [
        async ({ db, dedicatedUser }, use) => {
            const userId = dedicatedUser!.userId;
            const batch = await insertUploadBatch(db, { userId });
            await insertFile(db, { userId, batchId: batch.id });
            await use();
            await deleteUserData(db, userId);
        },
        { scope: 'worker', auto: true },
    ],
});

// One worker for the file: smoke runs fullyParallel, and each worker would
// provision the same dedicated user.
test.describe.configure({ mode: 'default' });
test.use({
    dedicatedUserConfig: {
        user: SPEC_USER,
        statePath: 'e2e/.auth/dashboard-load-error.json',
    },
});

test(
    'a failed dashboard load shows an error on every card, not a placeholder or an empty state',
    { tag: ['@page:/dashboard', '@uc:dashboard-load-error'] },
    async ({ page }) => {
        // Room for every soft assertion below to time out in one run. A
        // green run never waits on them.
        test.setTimeout(120_000);
        await page.route(TRPC_ROUTE, (route) => route.abort());
        await page.goto('/dashboard');

        await expect(loadErrorBanner(page)).toBeVisible({
            timeout: SETTLE_TIMEOUT,
        });

        // Soft, so one run names every surface that is still wrong.
        // One note a card, even where it reads two queries.
        for (const title of ['Storage', 'Recent batches', 'Retrievals']) {
            await expect
                .soft(card(page, title).getByText(LOAD_ERROR), title)
                .toHaveCount(1);
        }
        await expect
            .soft(
                page.getByRole('complementary').getByText(LOAD_ERROR),
                'sidebar storage widget'
            )
            .toBeVisible();

        // Nor any of the answers a loading or an empty account would get.
        await expect
            .soft(page.locator('[data-slot="skeleton"]'), 'skeletons')
            .toHaveCount(0);
        await expect
            .soft(page.getByText(/^Loading/), 'loading copy')
            .toHaveCount(0);
        await expect
            .soft(page.getByText('Your vault is empty'), 'first-run view')
            .toHaveCount(0);
        await expect
            .soft(
                page.getByText('Nothing is being retrieved'),
                'empty retrievals copy'
            )
            .toHaveCount(0);
        await expect
            .soft(page.getByText(/\d+ retrieving/), 'retrievals badge count')
            .toHaveCount(0);
        await expect
            .soft(page.getByText(/\d+ files? in \d+ batch/), 'file count')
            .toHaveCount(0);
    }
);

test(
    'Try again reloads the failed dashboard queries without reloading the page',
    { tag: ['@page:/dashboard', '@uc:dashboard-load-error-retry'] },
    async ({ page }) => {
        await page.route(TRPC_ROUTE, (route) => route.abort());
        await page.goto('/dashboard');
        const banner = loadErrorBanner(page);
        await expect(banner).toBeVisible({ timeout: SETTLE_TIMEOUT });

        let documentLoads = 0;
        page.on('load', () => documentLoads++);
        await page.unroute(TRPC_ROUTE);
        await banner.getByRole('button', { name: 'Try again' }).click();

        await expect(usageFigure(page)).toBeVisible({
            timeout: SETTLE_TIMEOUT,
        });
        await expect(banner).toHaveCount(0);
        await expect(page.getByText(LOAD_ERROR)).toHaveCount(0);
        expect(documentLoads).toBe(0);
    }
);

test(
    'a query that fails alone marks the cards that read it and no others',
    { tag: ['@page:/dashboard', '@uc:dashboard-load-error'] },
    async ({ page }) => {
        await failTrpcProcedure(page, 'retrievals.listActive');
        await page.goto('/dashboard');

        await expect(loadErrorBanner(page)).toBeVisible({
            timeout: SETTLE_TIMEOUT,
        });
        await expect(
            card(page, 'Retrievals').getByText(LOAD_ERROR)
        ).toBeVisible();

        // That one and nothing else: the queries that answered are on
        // screen. Recent batches gets each batch's status counted by the
        // server, so it doesn't need the retrievals to answer.
        await expect(page.getByText(LOAD_ERROR)).toHaveCount(1);
        await expect(usageFigure(page)).toBeVisible();
        await expect(
            card(page, 'Recent batches').getByRole('listitem')
        ).toHaveCount(1);
    }
);

test(
    'a refetch that fails keeps the last answer on screen',
    { tag: ['@page:/dashboard', '@uc:dashboard-load-error'] },
    async ({ page }) => {
        await page.goto('/dashboard');
        await expect(usageFigure(page)).toBeVisible({
            timeout: SETTLE_TIMEOUT,
        });
        await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);

        const failures = await failTrpcProcedure(page, 'retrievals.listActive');
        // The retrievals query is always stale, so coming back to the tab
        // refetches it: the path a dropped poll takes during a restore.
        await page.evaluate(() =>
            window.dispatchEvent(new Event('visibilitychange'))
        );
        await expect
            .poll(() => failures.length, { timeout: SETTLE_TIMEOUT })
            .toBe(ATTEMPTS_PER_FAILED_LOAD);
        // Nothing on screen changes when this goes right, so there is no
        // element to wait on. Give a wrong render time to land.
        await page.waitForTimeout(500);

        await expect(page.getByText(LOAD_ERROR)).toHaveCount(0);
        await expect(loadErrorBanner(page)).toHaveCount(0);
    }
);

// Away from the overview, where the sidebar is the only surface reading
// storage usage and its own retry is the only one on screen.
test(
    'the sidebar storage widget reports a failed load and retries in place',
    { tag: ['@uc:sidebar-storage-load-error'] },
    async ({ page }) => {
        await page.route(TRPC_ROUTE, (route) => route.abort());
        await page.goto('/dashboard/settings');
        const sidebar = page.getByRole('complementary');

        await expect(sidebar.getByText(LOAD_ERROR)).toBeVisible({
            timeout: SETTLE_TIMEOUT,
        });
        await expect(sidebar.getByText('Loading...')).toHaveCount(0);

        let documentLoads = 0;
        page.on('load', () => documentLoads++);
        await page.unroute(TRPC_ROUTE);
        await sidebar.getByRole('button', { name: 'Try again' }).click();

        await expect(sidebar.getByText(/ of /)).toBeVisible({
            timeout: SETTLE_TIMEOUT,
        });
        await expect(sidebar.getByText(LOAD_ERROR)).toHaveCount(0);
        expect(documentLoads).toBe(0);
    }
);

function loadErrorBanner(page: Page): Locator {
    return page
        .getByRole('alert')
        .filter({ hasText: /dashboard couldn.t be loaded/i });
}

/** "of 1 TB": the Storage card's quota, there once usage has loaded. */
function usageFigure(page: Page): Locator {
    return card(page, 'Storage').getByText(/^of /);
}

function card(page: Page, title: string): Locator {
    return page.locator('[data-slot="card"]').filter({
        has: page.locator('[data-slot="card-title"]', { hasText: title }),
    });
}
