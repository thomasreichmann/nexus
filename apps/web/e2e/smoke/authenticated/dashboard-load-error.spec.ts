/**
 * #379 regression: a dashboard query that failed left its surface on the
 * loading placeholder (the sidebar's "Loading...", the Storage Usage
 * skeleton) or on a confident empty state ("0" files, "No files uploaded
 * yet"), and nothing on screen offered a way out short of a reload.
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
 */
import { test, expect } from '../../fixtures/authenticated';
import { failTrpcProcedure } from '../../helpers/trpc';
import type { Locator, Page } from '@playwright/test';

const TRPC_ROUTE = '**/api/trpc/**';
const LOAD_ERROR = /couldn.t load/i;
const SETTLE_TIMEOUT = 15_000;
// React Query's default: the first try and three retries.
const ATTEMPTS_PER_FAILED_LOAD = 4;

test.use({ userRole: 'user' });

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
        await expect
            .soft(
                card(page, 'Files Stored').getByText(LOAD_ERROR),
                'Files Stored'
            )
            .toBeVisible();
        await expect
            .soft(
                card(page, 'Storage Usage').getByText(LOAD_ERROR),
                'Storage Usage'
            )
            .toBeVisible();
        await expect
            .soft(
                card(page, 'Storage by Type').getByText(LOAD_ERROR),
                'Storage by Type'
            )
            .toBeVisible();
        await expect
            .soft(
                card(page, 'Upload History').getByText(LOAD_ERROR),
                'Upload History'
            )
            .toBeVisible();
        await expect
            .soft(
                card(page, 'Recent Uploads').getByText(LOAD_ERROR),
                'Recent Uploads'
            )
            .toBeVisible();
        // Two cards carry this title: the count and the list.
        await expect
            .soft(
                card(page, 'Retrievals').getByText(LOAD_ERROR),
                'both Retrievals cards'
            )
            .toHaveCount(2);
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
            .soft(page.getByText('No files uploaded yet'), 'empty files copy')
            .toHaveCount(0);
        await expect
            .soft(
                page.getByText('No uploads in the last 30 days'),
                'empty history copy'
            )
            .toHaveCount(0);
        await expect
            .soft(
                page.getByText('No active retrievals'),
                'empty retrievals copy'
            )
            .toHaveCount(0);
        await expect
            .soft(page.getByText(/\d+ restoring/), 'retrievals badge count')
            .toHaveCount(0);
        await expect
            .soft(
                card(page, 'Files Stored').getByText('0', { exact: true }),
                'zero file count'
            )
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

        const usage = card(page, 'Storage Usage').getByText(/ of /);
        await expect(usage).toBeVisible({ timeout: SETTLE_TIMEOUT });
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
        ).toHaveCount(2);
        // Recent Uploads reads these retrievals to derive each file's
        // status, so it can't answer without them either.
        await expect(
            card(page, 'Recent Uploads').getByText(LOAD_ERROR)
        ).toBeVisible();

        // Those three and nothing else: the queries that answered are on
        // screen.
        await expect(page.getByText(LOAD_ERROR)).toHaveCount(3);
        await expect(
            card(page, 'Storage Usage').getByText(/ of /)
        ).toBeVisible();
    }
);

test(
    'a refetch that fails keeps the last answer on screen',
    { tag: ['@page:/dashboard', '@uc:dashboard-load-error'] },
    async ({ page }) => {
        await page.goto('/dashboard');
        const usage = card(page, 'Storage Usage').getByText(/ of /);
        await expect(usage).toBeVisible({ timeout: SETTLE_TIMEOUT });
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

function card(page: Page, title: string): Locator {
    return page.locator('[data-slot="card"]').filter({
        has: page.locator('[data-slot="card-title"]', { hasText: title }),
    });
}
