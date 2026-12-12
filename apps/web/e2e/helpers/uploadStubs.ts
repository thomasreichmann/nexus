/**
 * Route stubs for the browser→S3 leg of an upload.
 *
 * Presigned PUTs are the one part of the flow that leaves the machine, so
 * answering them locally is what lets the non-destructive tiers drive a whole
 * upload — queue, progress, confirm, batch rows — without writing an object or
 * touching a bucket. The stub also counts overlap as the network sees it; for
 * PUTs with large bodies, `observeS3PutXhrs` counts it where the client's
 * connection budget actually acts.
 */
import type { Page, Request } from '@playwright/test';

/** What the stub observed. Read after the assertions on the UI settle. */
export interface S3PutObserver {
    /** PUTs answered so far. */
    total: number;
    /** PUTs open right now. */
    inFlight: number;
    /** Highest `inFlight` seen — the client's real upload concurrency. */
    peak: number;
}

export interface StubS3PutsOptions {
    /**
     * Keep each PUT open this long before answering, so overlapping uploads
     * are actually concurrent rather than serialised by how fast the stub
     * replies. Omit for an instant answer.
     */
    holdMs?: number;
    /**
     * Keep every PUT open until this settles, so the test decides when the
     * wave can finish: after it has navigated around mid-wave, say.
     */
    holdUntil?: Promise<unknown>;
    /** Answer 500 for the one file whose URL contains this string. */
    failFor?: string;
    /**
     * Never answer at all. Leaves the upload in flight for as long as the test
     * needs (to click Cancel, or go offline) and writes nothing to S3.
     */
    stall?: boolean;
    /**
     * With `stall`: still answer the one file whose URL contains this
     * string, so a wave can be held with part of it uploaded.
     */
    stallExcept?: string;
}

const CORS_HEADERS = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'PUT,OPTIONS',
    'access-control-allow-headers': '*',
    'access-control-expose-headers': 'ETag',
};

export async function stubS3Puts(
    page: Page,
    options: StubS3PutsOptions = {}
): Promise<S3PutObserver> {
    const seen: S3PutObserver = { total: 0, inFlight: 0, peak: 0 };

    // Each counted PUT is settled exactly once, whichever side closes it
    // first. The browser aborting (a pause, a cancel, going offline) must
    // count out immediately via `requestfailed` — waiting for the handler's
    // `holdMs` sleep to notice leaves a window where dead connections still
    // occupy the counter, and a resumed wave opening inside it reads as
    // double the client's real concurrency (#392).
    const counted = new Set<Request>();
    const settle = (request: Request) => {
        if (!counted.delete(request)) return;
        seen.inFlight--;
    };
    page.on('requestfailed', settle);

    await page.route(/amazonaws\.com/, async (route) => {
        if (route.request().method() === 'OPTIONS') {
            await route.fulfill({ status: 204, headers: CORS_HEADERS });
            return;
        }
        seen.total++;
        seen.inFlight++;
        seen.peak = Math.max(seen.peak, seen.inFlight);
        counted.add(route.request());

        // Never answered: the connection stays open for as long as the test
        // needs it, and only a browser-side abort settles it.
        const isExempt =
            options.stallExcept !== undefined &&
            route.request().url().includes(options.stallExcept);
        if (options.stall && !isExempt) return;

        try {
            if (options.holdMs) {
                await new Promise((resolve) =>
                    setTimeout(resolve, options.holdMs)
                );
            }
            await options.holdUntil;
            const isDoomed =
                options.failFor !== undefined &&
                route.request().url().includes(options.failFor);
            await route.fulfill({
                status: isDoomed ? 500 : 200,
                headers: { ...CORS_HEADERS, ETag: '"e2e-stub"' },
            });
        } catch {
            // The browser hung up first — `requestfailed` already settled this
            // PUT the moment it aborted; the settle below is a no-op.
        } finally {
            // Settled once the response is delivered rather than before, so
            // `peak` covers the whole window the connection was open.
            settle(route.request());
        }
    });

    return seen;
}

/** Reads back what `observeS3PutXhrs` counted in the page. */
export interface S3PutXhrObserver {
    /** Highest number of S3 PUT XHRs the page held open at once. */
    readPeak: () => Promise<number>;
}

/**
 * Counts S3 PUTs from inside the page: open from `xhr.send()` until the request
 * settles, which is exactly the span the upload engine holds a connection
 * permit for. Call before `page.goto`; read the peak before navigating away.
 *
 * `stubS3Puts` can't measure this for multipart parts. Chromium hands an
 * intercepted request to Playwright only after shipping its body across CDP,
 * and for a 10MB part that takes seconds, varying with the machine. Every
 * part spends that transit already holding its permit but invisible to the
 * route handler, so whether all of the budget's PUTs ever overlap inside the
 * stub depends on the host rather than on the client.
 */
export async function observeS3PutXhrs(page: Page): Promise<S3PutXhrObserver> {
    await page.addInitScript(() => {
        const state = { inFlight: 0, peak: 0 };
        (window as unknown as { __s3PutXhrs: typeof state }).__s3PutXhrs =
            state;
        const tracked = new WeakSet<XMLHttpRequest>();
        const sent = new WeakSet<XMLHttpRequest>();
        const settle = (xhr: XMLHttpRequest) => {
            if (sent.delete(xhr)) state.inFlight--;
        };

        const originalOpen = XMLHttpRequest.prototype.open;
        XMLHttpRequest.prototype.open = function (
            this: XMLHttpRequest,
            ...args: [string, string | URL, ...unknown[]]
        ) {
            if (args[0] === 'PUT' && /amazonaws\.com/.test(String(args[1]))) {
                tracked.add(this);
                // Registered at open, before the engine assigns its own
                // `onload`: the engine releases its permit (and the next part
                // sends) in that handler's microtasks, so settling after it
                // would count every hand-off as one PUT too many.
                for (const type of ['load', 'error', 'abort', 'timeout']) {
                    this.addEventListener(type, () => settle(this));
                }
            }
            // Every argument through, not just the two this reads: other XHRs
            // on the page may use the async/credentials overload.
            return Reflect.apply(originalOpen, this, args);
        };

        const originalSend = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.send = function (
            this: XMLHttpRequest,
            body?: Document | XMLHttpRequestBodyInit | null
        ) {
            if (tracked.has(this)) {
                sent.add(this);
                state.inFlight++;
                state.peak = Math.max(state.peak, state.inFlight);
            }
            return originalSend.call(this, body);
        };
    });

    return {
        readPeak: () =>
            page.evaluate(
                () =>
                    (window as unknown as { __s3PutXhrs: { peak: number } })
                        .__s3PutXhrs.peak
            ),
    };
}

/**
 * A real decodable image (1x1 transparent PNG), for tests that need the
 * preview/thumbnail pipeline to run rather than fall through to an icon tile.
 */
export function makePngFile(name: string): {
    name: string;
    mimeType: string;
    buffer: Buffer;
} {
    return {
        name,
        mimeType: 'image/png',
        buffer: Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
            'base64'
        ),
    };
}

/** Distinct text files, for driving a multi-file upload. */
export function makeTextFiles(
    count: number,
    prefix: string
): { name: string; mimeType: string; buffer: Buffer }[] {
    return Array.from({ length: count }, (_, i) => ({
        name: `${prefix}-${i}.txt`,
        mimeType: 'text/plain',
        // Lengths differ so a mixed-up name→row mapping can't pass by symmetry.
        buffer: Buffer.from(`${prefix} file ${i}${'!'.repeat(i)}\n`),
    }));
}

/**
 * Files big enough to take the multipart engine, written to disk and handed to
 * `setInputFiles` by path.
 *
 * By path, not by buffer, on purpose: a buffer is base64'd across the CDP
 * connection, so several hundred MB of fixtures would be copied twice before
 * the browser ever sees them. Returns a cleanup to call from `afterAll`.
 */
export async function writeLargeFiles(options: {
    count: number;
    prefix: string;
    bytes: number;
}): Promise<{ paths: string[]; cleanup: () => Promise<void> }> {
    const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');

    const dir = await mkdtemp(join(tmpdir(), 'nexus-e2e-large-'));
    const paths: string[] = [];
    for (let i = 0; i < options.count; i++) {
        const path = join(dir, `${options.prefix}-${i}.bin`);
        // Zero-filled: the stub never inspects the bytes, and allocating is
        // faster than generating content no assertion reads.
        await writeFile(path, Buffer.alloc(options.bytes));
        paths.push(path);
    }
    return { paths, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

/**
 * A real on-disk directory tree for driving the folder input
 * (`setInputFiles` accepts a directory path for `webkitdirectory` inputs and
 * enumerates it recursively, setting each file's `webkitRelativePath`).
 * Keys are paths relative to the root, values the file contents. Returns the
 * root directory path and a cleanup to call once the test is done.
 */
export async function writeFolderTree(options: {
    name: string;
    files: Record<string, string>;
}): Promise<{ dir: string; cleanup: () => Promise<void> }> {
    const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join, dirname } = await import('node:path');

    const parent = await mkdtemp(join(tmpdir(), 'nexus-e2e-folder-'));
    const dir = join(parent, options.name);
    for (const [relativePath, content] of Object.entries(options.files)) {
        const path = join(dir, relativePath);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, content);
    }
    return {
        dir,
        cleanup: () => rm(parent, { recursive: true, force: true }),
    };
}
