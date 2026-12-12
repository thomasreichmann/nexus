import { describe, expect, it } from 'vitest';
import { assignSlots, canCancelInFlight } from './activity';
import { MULTIPART_THRESHOLD } from './limits';

describe('assignSlots', () => {
    it('seats the files in flight in order, leaving the rest of the rows empty', () => {
        expect(assignSlots([], ['a', 'b'], 4)).toEqual(['a', 'b', null, null]);
    });

    it('keeps a file in its row when the one above it finishes', () => {
        const slots = assignSlots([], ['a', 'b', 'c'], 4);

        expect(assignSlots(slots, ['b', 'c'], 4)).toEqual([
            null,
            'b',
            'c',
            null,
        ]);
    });

    it('gives the next file the row a finished one left', () => {
        const slots = assignSlots([], ['a', 'b', 'c', 'd'], 4);

        expect(assignSlots(slots, ['a', 'c', 'd', 'e'], 4)).toEqual([
            'a',
            'e',
            'c',
            'd',
        ]);
    });

    it('adds a row rather than hiding a file when more are in flight than rows', () => {
        const slots = assignSlots([], ['a', 'b', 'c'], 2);

        expect(slots).toEqual(['a', 'b', 'c']);
        // The extra row goes once it empties.
        expect(assignSlots(slots, ['a'], 2)).toEqual(['a', null]);
    });

    it('returns the same array when nothing moved', () => {
        const slots = assignSlots([], ['a', 'b'], 4);

        expect(assignSlots(slots, ['a', 'b'], 4)).toBe(slots);
    });
});

describe('canCancelInFlight', () => {
    it('offers Cancel on a file sent in parts, and not on one that goes up in a single request', () => {
        expect(canCancelInFlight({ size: MULTIPART_THRESHOLD })).toBe(true);
        expect(canCancelInFlight({ size: MULTIPART_THRESHOLD - 1 })).toBe(
            false
        );
    });
});
