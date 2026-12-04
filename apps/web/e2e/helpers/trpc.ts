import type { Page, Request } from '@playwright/test';

/**
 * True when a tRPC request URL targets the given procedure.
 *
 * The client uses httpBatchLink, which can merge same-tick calls into
 * `/api/trpc/<procA>,<procB>?batch=1` — so the procedure must be matched as
 * a full comma-separated path segment. A substring check would let
 * `admin.jobs` match `admin.jobs.counts`; an end-anchored regex would miss a
 * batched procedure in first position.
 */
export function isTrpcRequest(url: string, procedure: string): boolean {
    return getTrpcProcedures(url).includes(procedure);
}

/** The procedures a tRPC request URL carries, in batch order. */
function getTrpcProcedures(url: string): string[] {
    const path = /\/api\/trpc\/([^?]+)/.exec(url);
    return path === null ? [] : path[1].split(',');
}

/**
 * Intercepts a tRPC procedure, records each call's input, and aborts the
 * request so it never reaches the server (no DB rows, no S3/Stripe calls).
 * Returns the array the recorded inputs land in — assert with
 * `expect.poll(() => calls.length)`.
 *
 * A mutation carries its input in the POST body and a query carries it in the
 * URL, so this records the body when there is one and the full URL otherwise —
 * either way the recorded string contains the input the assertion is looking
 * for.
 *
 * Aborting a batched request would abort every procedure in the batch; fine
 * for the calls tested this way, which fire alone in their tick.
 */
export async function interceptTrpcCalls(
    page: Page,
    procedure: string
): Promise<string[]> {
    const calls: string[] = [];
    await page.route(
        (url) => isTrpcRequest(url.href, procedure),
        (route) => {
            const request = route.request();
            calls.push(request.postData() ?? request.url());
            return route.abort();
        }
    );
    return calls;
}

/**
 * Fails one tRPC procedure with a server error and lets the rest of its batch
 * answer for real: the request goes to the server, and only that procedure's
 * entry in the response is replaced. For the failure `interceptTrpcCalls`
 * can't stage, where one query of a page is down and its neighbours are fine.
 *
 * Returns the array each failed call's URL lands in, pushed once the response
 * has been handed back — assert with `expect.poll(() => failures.length)`.
 * React Query retries a failed query, so one failed load is several calls.
 */
export async function failTrpcProcedure(
    page: Page,
    procedure: string
): Promise<string[]> {
    const failures: string[] = [];
    await page.route(
        (url) => isTrpcRequest(url.href, procedure),
        async (route) => {
            const url = route.request().url();
            const response = await route.fetch();
            const results: unknown = await response.json();
            const procedures = getTrpcProcedures(url);
            // httpBatchLink reads the body as one result per procedure, in
            // URL order.
            const patched = Array.isArray(results)
                ? results.map((result: unknown, index) =>
                      procedures[index] === procedure ? FORCED_FAILURE : result
                  )
                : FORCED_FAILURE;
            await route.fulfill({ response, json: patched });
            failures.push(url);
        }
    );
    return failures;
}

// A tRPC error result as the app's superjson transformer serializes it. The
// client rejects an error whose `code` is not a number as unparseable.
const FORCED_FAILURE = {
    error: {
        json: {
            message: 'Forced by failTrpcProcedure',
            code: -32603,
            data: { code: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
        },
    },
};

/**
 * Resolves with the next request to the given tRPC procedure. Start the wait
 * BEFORE the interaction that should trigger it:
 *
 *     const refetch = waitForTrpcRequest(page, 'admin.jobs.list');
 *     await page.getByRole('button', { name: 'Refresh' }).click();
 *     await refetch;
 */
export function waitForTrpcRequest(
    page: Page,
    procedure: string
): Promise<Request> {
    return page.waitForRequest((req) => isTrpcRequest(req.url(), procedure));
}
