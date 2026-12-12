import { describe, expect, it } from 'vitest';
import { summarizeOutcome } from './outcome';

const file = (
    status: 'complete' | 'error' | 'duplicate' | 'resumable',
    size: number,
    batch?: { batchId: string; batchName?: string }
) => ({ status, size, ...batch });

const SHOOT = { batchId: 'b1', batchName: 'Costa Wedding' };

describe('summarizeOutcome', () => {
    it('counts what uploaded, by files and bytes, and names the one batch it went to', () => {
        expect(
            summarizeOutcome([
                file('complete', 100, SHOOT),
                file('complete', 24, SHOOT),
            ])
        ).toEqual({
            tone: 'success',
            uploadedCount: 2,
            failedCount: 0,
            uploadedBytes: 124,
            batches: [{ batchId: 'b1', name: 'Costa Wedding' }],
        });
    });

    it('is partial when some files failed, and counts only the uploaded bytes', () => {
        expect(
            summarizeOutcome([
                file('complete', 100, SHOOT),
                file('error', 24, SHOOT),
            ])
        ).toMatchObject({
            tone: 'partial',
            uploadedCount: 1,
            failedCount: 1,
            uploadedBytes: 100,
        });
    });

    it('is failed, with no batch to show, when nothing uploaded', () => {
        expect(summarizeOutcome([file('error', 24, SHOOT)])).toMatchObject({
            tone: 'failed',
            uploadedCount: 0,
            batches: [],
        });
    });

    it('lists each batch once, in the order its files first appear', () => {
        const outcome = summarizeOutcome([
            file('complete', 1, { batchId: 'a', batchName: '104CANON' }),
            file('complete', 1, { batchId: 'b', batchName: '105CANON' }),
            file('complete', 1, { batchId: 'a', batchName: '104CANON' }),
        ]);

        expect(outcome.batches.map((batch) => batch.name)).toEqual([
            '104CANON',
            '105CANON',
        ]);
    });

    it('leaves out files that were never sent', () => {
        expect(
            summarizeOutcome([
                file('complete', 100, SHOOT),
                file('duplicate', 50, SHOOT),
                file('resumable', 50, { batchId: 'older' }),
            ])
        ).toMatchObject({
            tone: 'success',
            uploadedCount: 1,
            uploadedBytes: 100,
            batches: [{ batchId: 'b1' }],
        });
    });
});
