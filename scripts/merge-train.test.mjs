import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    nextStep,
    parsePrNumbers,
    postMergeStep,
    runTrain,
} from './merge-train.mjs';

const MINUTE = 60_000;

/**
 * A scripted GitHub behind the `gh` calls the train makes, on a clock that
 * only `sleep` advances. It enforces what the real one does: a merge is
 * refused unless the PR is up to date, its required checks are green and the
 * head matches; every merge puts the other open PRs behind and starts a
 * post-merge run.
 *
 * Per PR: `state`, `isDraft`, `hasConflicts`, `checks` (the result on its
 * current head) and `checksAfterUpdate` (the result once it is updated).
 */
function scriptedGitHub(
    prs,
    {
        checksTakeMs = 2 * MINUTE,
        postMergeTakesMs = 3 * MINUTE,
        postMergeConclusion = 'success',
        // The window after `update-branch` returns in which the PR still
        // shows its old head, then a head with no check runs yet.
        headMovesAfterMs = 15_000,
        checksAppearAfterMs = 15_000,
    } = {}
) {
    let clock = 0;
    const events = [];
    const runs = new Map();
    const state = new Map(
        Object.entries(prs).map(([number, pr]) => [
            Number(number),
            {
                state: 'OPEN',
                isDraft: false,
                hasConflicts: false,
                isBehind: false,
                head: `head-${number}`,
                mergeCommit: null,
                checks: 'pass',
                checksAfterUpdate: 'pass',
                checksAppearAt: 0,
                checksDoneAt: 0,
                pendingUpdateAt: null,
                ...pr,
            },
        ])
    );

    // A PR merged before the train started has a finished post-merge run.
    for (const [number, pr] of state) {
        if (pr.state !== 'MERGED') continue;
        runs.set(pr.mergeCommit.oid, {
            startsAt: 0,
            doneAt: 0,
            conclusion: 'success',
            url: `https://github.test/runs/${number}`,
        });
    }

    function settle(pr) {
        if (pr.pendingUpdateAt !== null && clock >= pr.pendingUpdateAt) {
            pr.head = `${pr.head}+main`;
            pr.isBehind = false;
            pr.checks = pr.checksAfterUpdate;
            pr.checksAppearAt = pr.pendingUpdateAt + checksAppearAfterMs;
            pr.checksDoneAt = pr.checksAppearAt + checksTakeMs;
            pr.pendingUpdateAt = null;
        }
        return pr;
    }
    const checkBucket = (pr) =>
        clock >= pr.checksDoneAt ? pr.checks : 'pending';
    const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
    const refuse = (stderr) => ({ code: 1, stdout: '', stderr });

    async function gh(args) {
        const [noun, verb] = args;
        if (noun === 'run') {
            const run = runs.get(args[args.indexOf('--commit') + 1]);
            if (!run || clock < run.startsAt) return ok('[]');
            const isDone = clock >= run.doneAt;
            return ok(
                JSON.stringify([
                    {
                        status: isDone ? 'completed' : 'in_progress',
                        conclusion: isDone ? run.conclusion : null,
                        url: run.url,
                    },
                ])
            );
        }

        const number = Number(args[2]);
        const pr = settle(state.get(number));
        if (verb === 'view') {
            let mergeStateStatus = 'CLEAN';
            if (pr.hasConflicts) mergeStateStatus = 'DIRTY';
            else if (pr.isBehind) mergeStateStatus = 'BEHIND';
            else if (checkBucket(pr) !== 'pass') mergeStateStatus = 'BLOCKED';
            return ok(
                JSON.stringify({
                    state: pr.state,
                    isDraft: pr.isDraft,
                    mergeStateStatus,
                    headRefOid: pr.head,
                    mergeCommit: pr.mergeCommit,
                })
            );
        }
        if (verb === 'checks') {
            if (clock < pr.checksAppearAt) {
                return refuse(
                    "no required checks reported on the 'feature' branch"
                );
            }
            const bucket = checkBucket(pr);
            const code = { pass: 0, pending: 8 }[bucket] ?? 1;
            const stdout = JSON.stringify([{ name: 'Checks', bucket }]);
            return { code, stdout, stderr: '' };
        }
        if (verb === 'update-branch') {
            events.push({ at: clock, what: `update #${number}` });
            pr.pendingUpdateAt = clock + headMovesAfterMs;
            return ok();
        }
        if (verb === 'merge') {
            const head = args[args.indexOf('--match-head-commit') + 1];
            const isMergeable =
                pr.state === 'OPEN' &&
                !pr.isBehind &&
                head === pr.head &&
                checkBucket(pr) === 'pass';
            if (!isMergeable) return refuse('Pull request is not mergeable');
            pr.state = 'MERGED';
            pr.mergeCommit = { oid: `merge-${number}` };
            for (const other of state.values()) {
                if (other.state === 'OPEN') other.isBehind = true;
            }
            runs.set(`merge-${number}`, {
                startsAt: clock + 5_000,
                doneAt: clock + postMergeTakesMs,
                conclusion: postMergeConclusion,
                url: `https://github.test/runs/${number}`,
            });
            events.push({ at: clock, what: `merge #${number}` });
            return ok();
        }
        throw new Error(`unscripted gh call: ${args.join(' ')}`);
    }

    return {
        io: {
            gh,
            sleep: async (ms) => {
                clock += ms;
            },
            log: () => {},
            now: () => clock,
        },
        did: () => events.map((event) => event.what),
        timeOf: (what) => events.find((event) => event.what === what)?.at,
        postMergeDoneAt: (number) => runs.get(`merge-${number}`).doneAt,
        now: () => clock,
    };
}

describe('runTrain', () => {
    it('merges a green, up-to-date PR and returns once its post-merge run has passed', async () => {
        const github = scriptedGitHub({ 7: {} });

        const result = await runTrain([7], github.io);

        assert.deepEqual(result, { ok: true, merged: [7], notMerged: [] });
        assert.deepEqual(github.did(), ['merge #7']);
        assert.ok(github.now() >= github.postMergeDoneAt(7));
    });

    it('updates a PR the previous merge put behind, once, and merges its new head', async () => {
        const github = scriptedGitHub({ 7: {}, 8: {} });

        const result = await runTrain([7, 8], github.io);

        assert.deepEqual(result, { ok: true, merged: [7, 8], notMerged: [] });
        // The scripted merge refuses a stale head or pending checks, so the
        // second merge landing at all means it waited for the new head's run.
        assert.deepEqual(github.did(), ['merge #7', 'update #8', 'merge #8']);
    });

    it('holds a merge until the previous post-merge run has finished', async () => {
        const github = scriptedGitHub(
            { 7: {}, 8: {} },
            { checksTakeMs: MINUTE, postMergeTakesMs: 10 * MINUTE }
        );

        await runTrain([7, 8], github.io);

        assert.ok(github.timeOf('merge #8') >= github.postMergeDoneAt(7));
    });

    it('stops when a post-merge run fails, before the next merge', async () => {
        const github = scriptedGitHub(
            { 7: {}, 8: {} },
            { postMergeConclusion: 'failure' }
        );

        const result = await runTrain([7, 8], github.io);

        assert.equal(result.ok, false);
        assert.deepEqual(result.merged, [7]);
        assert.deepEqual(result.notMerged, [8]);
        assert.match(
            result.reason,
            /#7 \(merge-7\): its post-merge run ended failure: https:\/\/github\.test\/runs\/7/
        );
        assert.ok(!github.did().includes('merge #8'));
    });

    it('stops at a failed required check and leaves the PRs after it alone', async () => {
        const github = scriptedGitHub({
            7: {},
            8: { checksAfterUpdate: 'fail' },
            9: {},
        });

        const result = await runTrain([7, 8, 9], github.io);

        assert.deepEqual(result, {
            ok: false,
            merged: [7],
            notMerged: [8, 9],
            reason: '#8: required check failed: Checks',
        });
        assert.deepEqual(github.did(), ['merge #7', 'update #8']);
    });

    for (const [name, pr, reason] of [
        ['closed', { state: 'CLOSED' }, '#7: it is closed'],
        ['a draft', { isDraft: true }, '#7: it is a draft'],
        ['conflicting', { hasConflicts: true }, '#7: it conflicts with main'],
    ]) {
        it(`stops at a PR that is ${name}`, async () => {
            const github = scriptedGitHub({ 7: pr });

            const result = await runTrain([7], github.io);

            assert.equal(result.reason, reason);
            assert.deepEqual(github.did(), []);
        });
    }

    it('skips a PR that is already merged, so a stopped train can be rerun', async () => {
        const github = scriptedGitHub({
            7: { state: 'MERGED', mergeCommit: { oid: 'merge-7' } },
            8: {},
        });

        const result = await runTrain([7, 8], github.io);

        assert.deepEqual(result, { ok: true, merged: [7, 8], notMerged: [] });
        assert.deepEqual(github.did(), ['merge #8']);
    });

    it('gives up on checks that never finish', async () => {
        const github = scriptedGitHub(
            { 7: { checksDoneAt: Infinity } },
            { checksTakeMs: Infinity }
        );

        const result = await runTrain([7], github.io);

        assert.equal(
            result.reason,
            '#7: gave up after 20m 0s waiting for required checks'
        );
        assert.deepEqual(github.did(), []);
    });

    it('stops with the reason when gh itself fails', async () => {
        const github = scriptedGitHub({ 7: {} });

        const result = await runTrain([7], {
            ...github.io,
            gh: async () => ({
                code: 1,
                stdout: '',
                stderr: 'HTTP 401: Bad credentials\nmore',
            }),
        });

        assert.equal(
            result.reason,
            '`gh pr view 7` failed: HTTP 401: Bad credentials'
        );
    });
});

describe('nextStep', () => {
    const open = {
        state: 'OPEN',
        isDraft: false,
        mergeStateStatus: 'CLEAN',
        headRefOid: 'abc',
    };
    const passed = [{ name: 'Checks', bucket: 'pass' }];

    it('does not read the checks of a head an update is about to replace', () => {
        const step = nextStep({
            pr: { ...open, mergeStateStatus: 'BEHIND' },
            checks: passed,
            updatedFrom: 'abc',
        });
        assert.deepEqual(step, { action: 'wait', reason: 'the branch update' });
    });

    it('updates a behind PR before judging its stale failed check', () => {
        const step = nextStep({
            pr: { ...open, mergeStateStatus: 'BEHIND' },
            checks: [{ name: 'Checks', bucket: 'fail' }],
            updatedFrom: null,
        });
        assert.deepEqual(step, { action: 'update' });
    });

    it('merges past a non-required check that is still running or red', () => {
        const step = nextStep({
            pr: { ...open, mergeStateStatus: 'UNSTABLE' },
            checks: passed,
            updatedFrom: null,
        });
        assert.deepEqual(step, { action: 'merge' });
    });

    it('counts a skipped required check as passed', () => {
        const step = nextStep({
            pr: open,
            checks: [...passed, { name: 'Migrations', bucket: 'skipping' }],
            updatedFrom: null,
        });
        assert.deepEqual(step, { action: 'merge' });
    });

    it('stops at a cancelled required check', () => {
        const step = nextStep({
            pr: { ...open, mergeStateStatus: 'BLOCKED' },
            checks: [{ name: 'Integration tests', bucket: 'cancel' }],
            updatedFrom: null,
        });
        assert.deepEqual(step, {
            action: 'stop',
            reason: 'required check failed: Integration tests',
        });
    });

    for (const mergeStateStatus of ['BLOCKED', 'UNKNOWN']) {
        it(`waits while GitHub says ${mergeStateStatus} despite green checks`, () => {
            const step = nextStep({
                pr: { ...open, mergeStateStatus },
                checks: passed,
                updatedFrom: null,
            });
            assert.equal(step.action, 'wait');
        });
    }
});

describe('postMergeStep', () => {
    const done = { status: 'completed', conclusion: 'success', url: 'u' };

    it('waits for a run that has not started', () => {
        assert.equal(postMergeStep([]).action, 'wait');
    });

    it('waits while any run of the commit is still going', () => {
        const step = postMergeStep([
            done,
            { status: 'queued', conclusion: null, url: 'u' },
        ]);
        assert.equal(step.action, 'wait');
    });

    it('stops at a cancelled run', () => {
        const step = postMergeStep([{ ...done, conclusion: 'cancelled' }]);
        assert.deepEqual(step, {
            action: 'stop',
            reason: 'its post-merge run ended cancelled: u',
        });
    });
});

describe('parsePrNumbers', () => {
    it('reads numbers with or without a #', () => {
        assert.deepEqual(parsePrNumbers(['578', '#579']), [578, 579]);
    });

    for (const [name, args, message] of [
        ['nothing', [], /no pull request given/],
        ['a branch name', ['main'], /"main" is not a pull request number/],
        ['a flag', ['--admin'], /"--admin" is not a pull request number/],
        ['a repeat', ['578', '578'], /#578 is listed twice/],
    ]) {
        it(`rejects ${name}`, () => {
            assert.throws(() => parsePrNumbers(args), message);
        });
    }
});
