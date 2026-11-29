#!/usr/bin/env node
/**
 * Merges pull requests one at a time, in the order given (#585).
 *
 * `main` only takes a PR that is up to date with it (#576), so every merge
 * puts the next PR behind: update its branch, wait for the required checks on
 * the new head, merge, repeat. This runs that loop unattended. It also holds
 * each merge until the previous one's post-merge run has finished:
 * post-merge.yml keeps one queued job per concurrency group, so a third merge
 * landing inside one run replaces the second's migration job. A red
 * post-merge run stops the train instead of stacking merges on a failed
 * migration.
 *
 * A stopped train is safe to run again with the same arguments: a PR already
 * merged is skipped.
 *
 * A stand-in for a GitHub merge queue, which needs an organization-owned
 * repository. Requires the `gh` CLI, authenticated.
 *
 * Usage:
 *   pnpm merge-train 578 579 580
 */
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const POLL_MS = 10_000;
const CHECKS_TIMEOUT_MS = 20 * 60_000;
const POST_MERGE_TIMEOUT_MS = 20 * 60_000;
// How long GitHub gets to move a PR's head after `gh pr update-branch`
// returns, before the update counts as not having happened.
const UPDATE_SETTLE_MS = 60_000;
const POST_MERGE_WORKFLOW = 'post-merge.yml';

// GitHub's own verdict that the ruleset is satisfied. UNSTABLE is a
// non-required check (the mutation report, a preview build) still running
// or red, which doesn't gate a merge.
const MERGEABLE_STATES = new Set(['CLEAN', 'UNSTABLE', 'HAS_HOOKS']);

/** Ends the train; the message is the reason shown to whoever ran it. */
class TrainStop extends Error {}

/**
 * @typedef {object} PullRequest
 * @property {'OPEN' | 'CLOSED' | 'MERGED'} state
 * @property {boolean} isDraft
 * @property {string} mergeStateStatus
 * @property {string} headRefOid
 * @property {{ oid: string } | null} [mergeCommit]
 */

/**
 * @typedef {object} RequiredCheck
 * @property {string} name
 * @property {'pass' | 'fail' | 'pending' | 'skipping' | 'cancel'} bucket
 */

/**
 * @typedef {{ action: 'merged' | 'update' | 'merge' }
 *   | { action: 'wait' | 'stop', reason: string }} Step
 */

/**
 * What to do next with one pull request.
 *
 * `updatedFrom` is the head a branch update was just requested from. Until
 * GitHub moves the head, the checks listed are still that commit's, green
 * against an old `main`, so they are not read.
 *
 * @param {{ pr: PullRequest, checks: RequiredCheck[], updatedFrom: string | null }} input
 * @returns {Step}
 */
export function nextStep({ pr, checks, updatedFrom }) {
    if (pr.state === 'MERGED') return { action: 'merged' };
    if (pr.state !== 'OPEN') return { action: 'stop', reason: 'it is closed' };
    if (pr.isDraft) return { action: 'stop', reason: 'it is a draft' };
    if (pr.mergeStateStatus === 'DIRTY') {
        return { action: 'stop', reason: 'it conflicts with main' };
    }
    if (updatedFrom !== null && pr.headRefOid === updatedFrom) {
        return { action: 'wait', reason: 'the branch update' };
    }
    if (pr.mergeStateStatus === 'BEHIND') return { action: 'update' };

    const failed = checks.filter(
        (check) => check.bucket === 'fail' || check.bucket === 'cancel'
    );
    if (failed.length > 0) {
        const names = failed.map((check) => check.name).join(', ');
        return { action: 'stop', reason: `required check failed: ${names}` };
    }
    const isPending =
        checks.length === 0 ||
        checks.some((check) => check.bucket === 'pending');
    if (isPending) return { action: 'wait', reason: 'required checks' };

    if (MERGEABLE_STATES.has(pr.mergeStateStatus)) return { action: 'merge' };
    return {
        action: 'wait',
        reason: `GitHub to call it mergeable (now ${pr.mergeStateStatus})`,
    };
}

/**
 * @typedef {object} WorkflowRun
 * @property {string} status
 * @property {string | null} conclusion
 * @property {string} url
 */

/**
 * Whether the post-merge runs of one merge commit let the train go on.
 *
 * @param {WorkflowRun[]} runs
 * @returns {{ action: 'continue' } | { action: 'wait' | 'stop', reason: string }}
 */
export function postMergeStep(runs) {
    if (runs.length === 0) {
        return { action: 'wait', reason: 'its post-merge run to start' };
    }
    if (runs.some((run) => run.status !== 'completed')) {
        return { action: 'wait', reason: 'its post-merge run' };
    }
    const failed = runs.find((run) => run.conclusion !== 'success');
    if (failed) {
        return {
            action: 'stop',
            reason: `its post-merge run ended ${failed.conclusion}: ${failed.url}`,
        };
    }
    return { action: 'continue' };
}

/**
 * @param {string[]} args
 * @returns {number[]}
 */
export function parsePrNumbers(args) {
    if (args.length === 0) throw new Error('no pull request given');
    const numbers = args.map((arg) => {
        if (!/^#?[1-9]\d*$/.test(arg)) {
            throw new Error(`"${arg}" is not a pull request number`);
        }
        return Number(arg.replace('#', ''));
    });
    const repeated = numbers.find((n, i) => numbers.indexOf(n) !== i);
    if (repeated !== undefined) throw new Error(`#${repeated} is listed twice`);
    return numbers;
}

/**
 * @typedef {object} GhResult
 * @property {number} code
 * @property {string} stdout
 * @property {string} stderr
 */

/**
 * The outside world, passed in so the train's ordering can be tested against
 * a scripted GitHub.
 *
 * @typedef {object} TrainIo
 * @property {(args: string[]) => Promise<GhResult>} gh
 * @property {(ms: number) => Promise<void>} sleep
 * @property {(line: string) => void} log
 * @property {() => number} now
 */

/**
 * @typedef {object} TrainResult
 * @property {boolean} ok
 * @property {number[]} merged
 * @property {number[]} notMerged
 * @property {string} [reason]
 */

/**
 * @param {number[]} numbers
 * @param {TrainIo} io
 * @returns {Promise<TrainResult>}
 */
export async function runTrain(numbers, io) {
    /** @type {number[]} */
    const merged = [];
    /** @type {{ number: number, sha: string } | null} */
    let previous = null;
    try {
        for (const number of numbers) {
            const sha = await mergeOne(number, previous, io);
            // mergeOne waited out the merge before this one, so only the
            // newest is ever left to wait for.
            previous = { number, sha };
            merged.push(number);
        }
        if (previous) await untilPostMergeDone(previous, io);
    } catch (err) {
        if (!(err instanceof TrainStop)) throw err;
        return {
            ok: false,
            merged,
            notMerged: numbers.filter((n) => !merged.includes(n)),
            reason: err.message,
        };
    }
    return { ok: true, merged, notMerged: [] };
}

/**
 * @param {number} number
 * @param {{ number: number, sha: string } | null} previous the merge before
 *   this one, whose post-merge run has to finish first
 * @param {TrainIo} io
 * @returns {Promise<string>} the merge commit
 */
async function mergeOne(number, previous, io) {
    let deadline = io.now() + CHECKS_TIMEOUT_MS;
    /** @type {{ from: string, at: number } | null} */
    let update = null;
    let hasPreviousSettled = previous === null;
    let waitingFor = '';
    let lastHead = '';

    for (;;) {
        const pr = await viewPr(number, io);
        const checks = await requiredChecks(number, io);
        // A new head starts a new CI run, and with it a new wait. Keyed on
        // the head moving, not on asking for an update: an update that never
        // lands must run out the clock instead of being asked for forever.
        if (pr.headRefOid !== lastHead) {
            lastHead = pr.headRefOid;
            deadline = io.now() + CHECKS_TIMEOUT_MS;
        }
        if (update && io.now() - update.at > UPDATE_SETTLE_MS) update = null;
        const step = nextStep({
            pr,
            checks,
            updatedFrom: update?.from ?? null,
        });

        if (step.action === 'merged') {
            io.log(`#${number} is already merged`);
            if (!hasPreviousSettled && previous) {
                await untilPostMergeDone(previous, io);
            }
            return mergeCommitOf(pr, number);
        }
        if (step.action === 'stop') {
            throw new TrainStop(`#${number}: ${step.reason}`);
        }
        if (step.action === 'update') {
            io.log(`#${number} is behind main, updating its branch`);
            await ghOrStop(['pr', 'update-branch', String(number)], io);
            update = { from: pr.headRefOid, at: io.now() };
        }
        if (step.action === 'merge') {
            if (!hasPreviousSettled && previous) {
                await untilPostMergeDone(previous, io);
                hasPreviousSettled = true;
                // main may have moved during the wait: look again, with the
                // time that wait took given back.
                deadline = io.now() + CHECKS_TIMEOUT_MS;
                continue;
            }
            // Refused by GitHub if the head moved since the checks were read.
            await ghOrStop(
                [
                    'pr',
                    'merge',
                    String(number),
                    '--squash',
                    '--match-head-commit',
                    pr.headRefOid,
                ],
                io
            );
            const sha = await untilMergeCommit(number, io);
            io.log(`#${number} merged as ${sha.slice(0, 7)}`);
            return sha;
        }
        if (step.action === 'wait' && step.reason !== waitingFor) {
            waitingFor = step.reason;
            io.log(`#${number} waiting for ${waitingFor}`);
        }

        if (io.now() >= deadline) {
            throw new TrainStop(
                `#${number}: gave up after ${formatDuration(CHECKS_TIMEOUT_MS)} waiting for ${waitingFor || 'GitHub'}`
            );
        }
        await io.sleep(POLL_MS);
    }
}

/**
 * @param {{ number: number, sha: string }} merge
 * @param {TrainIo} io
 */
async function untilPostMergeDone(merge, io) {
    const deadline = io.now() + POST_MERGE_TIMEOUT_MS;
    const label = `#${merge.number} (${merge.sha.slice(0, 7)})`;
    let waitingFor = '';
    for (;;) {
        const result = await ghOrStop(
            [
                'run',
                'list',
                '--workflow',
                POST_MERGE_WORKFLOW,
                '--commit',
                merge.sha,
                '--json',
                'status,conclusion,url',
            ],
            io
        );
        const step = postMergeStep(JSON.parse(result.stdout));
        if (step.action === 'continue') {
            io.log(`${label} post-merge run passed`);
            return;
        }
        if (step.action === 'stop') {
            throw new TrainStop(`${label}: ${step.reason}`);
        }
        if (step.reason !== waitingFor) {
            waitingFor = step.reason;
            io.log(`${label} waiting for ${waitingFor}`);
        }
        if (io.now() >= deadline) {
            throw new TrainStop(
                `${label}: gave up after ${formatDuration(POST_MERGE_TIMEOUT_MS)} waiting for ${waitingFor}`
            );
        }
        await io.sleep(POLL_MS);
    }
}

/**
 * @param {number} number
 * @param {TrainIo} io
 * @returns {Promise<PullRequest>}
 */
async function viewPr(number, io) {
    const result = await ghOrStop(
        [
            'pr',
            'view',
            String(number),
            '--json',
            'state,isDraft,mergeStateStatus,headRefOid,mergeCommit',
        ],
        io
    );
    return JSON.parse(result.stdout);
}

/**
 * @param {number} number
 * @param {TrainIo} io
 * @returns {Promise<RequiredCheck[]>}
 */
async function requiredChecks(number, io) {
    const args = [
        'pr',
        'checks',
        String(number),
        '--required',
        '--json',
        'name,bucket',
    ];
    // `gh pr checks` exits non-zero while a check is pending or failed, with
    // the list still on stdout.
    const result = await io.gh(args);
    if (result.stdout.trim().startsWith('[')) return JSON.parse(result.stdout);
    // A head pushed seconds ago has no check runs yet.
    if (/no (required )?checks reported/.test(result.stderr)) return [];
    throw new TrainStop(describeGhFailure(args, result));
}

/**
 * GitHub fills in the merge commit a moment after the merge call returns.
 *
 * @param {number} number
 * @param {TrainIo} io
 */
async function untilMergeCommit(number, io) {
    for (let attempt = 1; attempt <= 6; attempt++) {
        const pr = await viewPr(number, io);
        if (pr.state === 'MERGED' && pr.mergeCommit?.oid) {
            return pr.mergeCommit.oid;
        }
        await io.sleep(POLL_MS);
    }
    throw new TrainStop(
        `#${number}: merged, but GitHub reports no merge commit`
    );
}

/**
 * @param {PullRequest} pr
 * @param {number} number
 */
function mergeCommitOf(pr, number) {
    if (!pr.mergeCommit?.oid) {
        throw new TrainStop(
            `#${number}: merged, but GitHub reports no merge commit`
        );
    }
    return pr.mergeCommit.oid;
}

/**
 * @param {string[]} args
 * @param {TrainIo} io
 */
async function ghOrStop(args, io) {
    const result = await io.gh(args);
    if (result.code !== 0) throw new TrainStop(describeGhFailure(args, result));
    return result;
}

/**
 * @param {string[]} args
 * @param {GhResult} result
 */
function describeGhFailure(args, result) {
    const detail = (result.stderr || result.stdout).trim().split('\n')[0];
    return `\`gh ${args.slice(0, 3).join(' ')}\` failed: ${detail || `exit ${result.code}`}`;
}

/** @param {number} ms */
function formatDuration(ms) {
    const seconds = Math.round(ms / 1000);
    if (seconds < 60) return `${seconds}s`;
    return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** @param {number[]} numbers */
function listPrs(numbers) {
    return numbers.map((n) => `#${n}`).join(', ');
}

/**
 * @param {string[]} args
 * @returns {Promise<GhResult>}
 */
function gh(args) {
    return new Promise((resolve, reject) => {
        execFile(
            'gh',
            args,
            { maxBuffer: 16 * 1024 * 1024 },
            (err, stdout, stderr) => {
                // A missing binary has a string code (ENOENT); a non-zero
                // exit has a number.
                if (err && typeof err.code !== 'number') return reject(err);
                resolve({ code: err ? Number(err.code) : 0, stdout, stderr });
            }
        );
    });
}

async function main() {
    let numbers;
    try {
        numbers = parsePrNumbers(process.argv.slice(2));
    } catch (err) {
        console.error(
            `${err instanceof Error ? err.message : err}\nUsage: pnpm merge-train <pr> [<pr>…]`
        );
        process.exit(2);
    }

    const startedAt = Date.now();
    const result = await runTrain(numbers, {
        gh,
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        log: (line) => console.log(line),
        now: Date.now,
    });
    const took = formatDuration(Date.now() - startedAt);

    if (result.ok) {
        console.log(`✓ merged ${listPrs(result.merged)} in ${took}`);
        return;
    }
    console.log(`✗ train stopped after ${took} at ${result.reason}`);
    if (result.merged.length > 0) {
        console.log(`  merged: ${listPrs(result.merged)}`);
    }
    console.log(`  not merged: ${listPrs(result.notMerged)}`);
    process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    main().catch((err) => {
        console.error('merge-train aborted:', err);
        process.exit(1);
    });
}
