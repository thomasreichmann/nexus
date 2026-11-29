/**
 * Fails when production serves an older build than the newest ready one
 * (#574).
 *
 * A `main` build is created STAGED and promoted once its
 * `Apply DB migrations (prod)` check passes (#556, apps/web/README.md →
 * Deployment). When that never happens (a replaced migration job in a burst
 * of merges, a gate that matches nothing), the domain keeps serving an older
 * build and nothing else notices: 2026-11-24 → 2026-11-28 went four days.
 * Vercel holds both sides, so this compares the newest READY production
 * deployment with the one aliased to the production domain, whatever the
 * cause. A newer build gets an hour to promote before it counts as drift.
 * An intentional rollback also reads as drift until production is rolled
 * forward: prod is behind main then too.
 *
 * Plain JavaScript with no imports outside node: so the scheduled Uptime
 * workflow runs it with the runner's own node after a one-file checkout,
 * without pnpm install (see the comment on its Notify Discord step for why).
 * Read-only against Vercel: three GETs.
 *
 * Requires VERCEL_TOKEN (the one env-parity.yml uses). The project and team
 * ids are nexus-web's, the values check-vercel-env-parity.ts defaults to.
 *
 * Usage:
 *   VERCEL_TOKEN=... node apps/web/scripts/check-prod-promotion.mjs
 */

import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PRODUCTION_DOMAIN = 'nexus.thomasar.dev';
const PROMOTION_GRACE_MS = 60 * 60 * 1000;

const PROJECT_ID = 'prj_RuKjFko6iKwbyyIy55HYL5S5AabG';
const TEAM_ID = 'team_piLBQY2ugwaz6UvqaNNCJebb';

// Same budget as the health ping: a Vercel API blip retries instead of
// paging. Auth and not-found errors won't heal, so they fail at once.
const ATTEMPTS = 3;
const RETRY_DELAY_MS = 10_000;

/**
 * @typedef {object} ProdDeployment
 * @property {string} id
 * @property {string} sha short commit SHA, or '?' when Vercel has none
 * @property {number} readyAt epoch ms the build became READY
 * @property {string} substate Vercel's readySubstate: STAGED or PROMOTED
 */

/**
 * @typedef {object} PromotionAssessment
 * @property {'in-sync' | 'awaiting-promotion' | 'behind'} status
 * @property {string} summary one line, fit for the Discord alert
 */

/**
 * @param {{ newest: ProdDeployment, live: ProdDeployment, now: number }} input
 * @returns {PromotionAssessment}
 */
export function assessPromotion({ newest, live, now }) {
    if (newest.id === live.id) {
        return {
            status: 'in-sync',
            summary: `in sync: ${PRODUCTION_DOMAIN} serves the newest ready production build, ${describe(live)}`,
        };
    }
    const waitedMs = now - newest.readyAt;
    const waited = formatDuration(waitedMs);
    if (waitedMs <= PROMOTION_GRACE_MS) {
        return {
            status: 'awaiting-promotion',
            summary: `awaiting promotion: newest build ${describe(newest)} has been ready for ${waited}; ${PRODUCTION_DOMAIN} still serves ${describe(live)}`,
        };
    }
    return {
        status: 'behind',
        summary: `${PRODUCTION_DOMAIN} serves ${describe(live)}, but the newest ready production build ${describe(newest)} has been ready for ${waited} without going live`,
    };
}

/** @param {ProdDeployment} deployment */
function describe(deployment) {
    return `${deployment.sha} (${deployment.id}, ${deployment.substate})`;
}

/** @param {number} ms */
function formatDuration(ms) {
    const minutes = Math.max(0, Math.floor(ms / 60_000));
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 48) return `${hours}h ${minutes % 60}m`;
    return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/**
 * The fields read from Vercel's deployment payloads. The list endpoint names
 * the id `uid`, the single-deployment one `id`.
 *
 * @typedef {object} VercelDeployment
 * @property {string} [uid]
 * @property {string} [id]
 * @property {number} ready
 * @property {string} [readySubstate]
 * @property {{ githubCommitSha?: string }} [meta]
 */

/**
 * @param {string} path
 * @returns {Promise<unknown>}
 */
async function vercelGet(path) {
    const token = process.env.VERCEL_TOKEN;
    if (!token) {
        throw new Error(
            'VERCEL_TOKEN is not set — create a team-scoped token (with an expiry) at vercel.com/account/tokens'
        );
    }
    const separator = path.includes('?') ? '&' : '?';
    const url = `https://api.vercel.com${path}${separator}teamId=${TEAM_ID}`;
    for (let attempt = 1; ; attempt++) {
        const result = await tryGet(url, token, path);
        if (result.ok) return result.body;
        if (!result.isTransient || attempt >= ATTEMPTS) throw result.error;
        console.log(
            `attempt ${attempt}/${ATTEMPTS}: ${result.error.message}, retrying in ${RETRY_DELAY_MS / 1000}s`
        );
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
}

/**
 * @param {string} url
 * @param {string} token
 * @param {string} path
 * @returns {Promise<{ ok: true, body: unknown } | { ok: false, isTransient: boolean, error: Error }>}
 */
async function tryGet(url, token, path) {
    let response;
    try {
        response = await fetch(url, {
            headers: { Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(30_000),
        });
    } catch (err) {
        // Network error or the 30 s timeout.
        return {
            ok: false,
            isTransient: true,
            error: new Error(
                `Vercel API GET ${path} failed: ${err instanceof Error ? err.message : String(err)}`
            ),
        };
    }
    if (response.ok) return { ok: true, body: await response.json() };
    const body = await response.text().catch(() => '');
    return {
        ok: false,
        isTransient: response.status === 429 || response.status >= 500,
        error: new Error(
            `Vercel API GET ${path} responded ${response.status}: ${body.slice(0, 300)}`
        ),
    };
}

/**
 * @param {VercelDeployment} raw
 * @returns {ProdDeployment}
 */
function toProdDeployment(raw) {
    const id = raw.uid ?? raw.id;
    // A payload missing these would compare as a false drift (NaN age, or two
    // undefined ids), so it aborts the run instead.
    if (!id || typeof raw.ready !== 'number') {
        throw new Error(
            `Vercel deployment payload lacks an id or ready time: ${JSON.stringify(raw).slice(0, 300)}`
        );
    }
    return {
        id,
        sha: raw.meta?.githubCommitSha?.slice(0, 7) ?? '?',
        readyAt: raw.ready,
        substate: raw.readySubstate ?? 'unknown',
    };
}

async function fetchNewestReadyProduction() {
    // Newest first; an older build left STAGED behind a live newer one
    // (common after a burst of merges) is never the one compared.
    const { deployments } =
        /** @type {{ deployments?: VercelDeployment[] }} */ (
            await vercelGet(
                `/v6/deployments?projectId=${PROJECT_ID}&target=production&state=READY&limit=1`
            )
        );
    if (!deployments?.length) {
        throw new Error('Vercel lists no READY production deployment');
    }
    return toProdDeployment(deployments[0]);
}

async function fetchLiveProduction() {
    const alias = /** @type {{ deploymentId?: string }} */ (
        await vercelGet(`/v4/aliases/${PRODUCTION_DOMAIN}`)
    );
    if (!alias.deploymentId) {
        throw new Error(`${PRODUCTION_DOMAIN} is not aliased to a deployment`);
    }
    return toProdDeployment(
        /** @type {VercelDeployment} */ (
            await vercelGet(`/v13/deployments/${alias.deploymentId}`)
        )
    );
}

/**
 * @param {'GITHUB_OUTPUT' | 'GITHUB_STEP_SUMMARY'} variable
 * @param {string} line
 */
function writeGithubFile(variable, line) {
    const path = process.env[variable];
    if (path) appendFileSync(path, `${line}\n`);
}

async function main() {
    const [newest, live] = await Promise.all([
        fetchNewestReadyProduction(),
        fetchLiveProduction(),
    ]);
    const { status, summary } = assessPromotion({
        newest,
        live,
        now: Date.now(),
    });
    console.log(summary);
    if (status !== 'behind') return;

    // Outputs consumed by uptime.yml's Notify Discord step and run page.
    writeGithubFile('GITHUB_OUTPUT', `reason=${summary}`);
    writeGithubFile(
        'GITHUB_STEP_SUMMARY',
        `### ❌ prod: production is behind main\n\n${summary}\n\nRecovery: re-run the stuck commit's \`Apply DB migrations (prod)\` job, or promote the build (apps/web/README.md → "Production waits for the prod migration").`
    );
    console.log(`::error title=Production is behind main::${summary}`);
    process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    main().catch((err) => {
        console.error('Prod promotion check aborted:', err);
        writeGithubFile(
            'GITHUB_OUTPUT',
            `reason=check aborted: ${String(err?.message ?? err).split('\n')[0]}`
        );
        process.exitCode = 1;
    });
}
