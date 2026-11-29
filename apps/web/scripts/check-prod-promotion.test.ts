import { describe, expect, it } from 'vitest';
import {
    assessPromotion,
    decideAlert,
    parseAlertLog,
} from './check-prod-promotion.mjs';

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

// #584: a failure that lasts days alerts when it starts and once a day after.
describe('decideAlert', () => {
    const DAY = 24 * HOUR;
    const incident = 'behind:dpl_newer';

    it('alerts on an incident that has not alerted yet', () => {
        const decision = decideAlert({ alerted: {}, incident, now: NOW });

        expect(decision).toEqual({ shouldAlert: true });
    });

    it('stays quiet until 24 hours after the alert, and says when that alert was', () => {
        const lastAlertedAt = NOW - (DAY - 1);

        const decision = decideAlert({
            alerted: { [incident]: lastAlertedAt },
            incident,
            now: NOW,
        });

        expect(decision).toEqual({ shouldAlert: false, lastAlertedAt });
    });

    it('reminds once the alert is exactly 24 hours old', () => {
        const decision = decideAlert({
            alerted: { [incident]: NOW - DAY },
            incident,
            now: NOW,
        });

        expect(decision).toEqual({ shouldAlert: true });
    });

    it('alerts on a different incident while the first one is quiet', () => {
        const decision = decideAlert({
            alerted: { aborted: NOW - HOUR },
            incident,
            now: NOW,
        });

        expect(decision).toEqual({ shouldAlert: true });
    });

    it('stays quiet on the log a run saved an hour ago', () => {
        const saved = JSON.stringify({ [incident]: NOW - HOUR });

        const decision = decideAlert({
            alerted: parseAlertLog(saved),
            incident,
            now: NOW,
        });

        expect(decision).toEqual({
            shouldAlert: false,
            lastAlertedAt: NOW - HOUR,
        });
    });

    it.each([
        ['an empty file', ''],
        ['text that is not JSON', 'not json'],
        ['a JSON null', 'null'],
        ['a time saved as a string', `{"${incident}":"${NOW - HOUR}"}`],
    ])('alerts when the saved log is %s', (_name, saved) => {
        const decision = decideAlert({
            alerted: parseAlertLog(saved),
            incident,
            now: NOW,
        });

        expect(decision).toEqual({ shouldAlert: true });
    });
});
