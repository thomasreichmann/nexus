import { describe, expect, it } from 'vitest';
import { assessPromotion } from './check-prod-promotion.mjs';

const NOW = Date.parse('2026-11-29T12:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const live = {
    id: 'dpl_live',
    sha: 'a12ea78',
    readyAt: NOW - 3 * 24 * 60 * MINUTE,
    substate: 'PROMOTED',
};

function stagedBuild(readyMsAgo: number) {
    return {
        id: 'dpl_newer',
        sha: 'b41e556',
        readyAt: NOW - readyMsAgo,
        substate: 'STAGED',
    };
}

describe('assessPromotion', () => {
    it('is in sync when the domain serves the newest ready build, however long ago it went ready', () => {
        const assessment = assessPromotion({
            newest: { ...live },
            live,
            now: NOW,
        });

        expect(assessment.status).toBe('in-sync');
    });

    it('stays quiet while a newer staged build is within the hour, up to exactly 60 minutes', () => {
        const assessment = assessPromotion({
            newest: stagedBuild(HOUR),
            live,
            now: NOW,
        });

        expect(assessment.status).toBe('awaiting-promotion');
    });

    it('reports production behind once a newer staged build has been ready for over an hour', () => {
        const assessment = assessPromotion({
            newest: stagedBuild(HOUR + 1),
            live,
            now: NOW,
        });

        expect(assessment).toMatchObject({
            status: 'behind',
            summary: expect.stringContaining('b41e556'),
        });
        expect(assessment.summary).toContain('a12ea78');
    });
});
