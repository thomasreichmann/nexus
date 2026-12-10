import { describe, expect, it } from 'vitest';
import { buildStorageSegments } from './storageSegments';

const GB = 1024 ** 3;

describe('buildStorageSegments', () => {
    it('sizes each category as its share of the quota', () => {
        const segments = buildStorageSegments(
            [
                { category: 'Images', totalBytes: 20 * GB, fileCount: 400 },
                { category: 'Videos', totalBytes: 5 * GB, fileCount: 3 },
            ],
            100 * GB
        );

        expect(
            segments.map(({ category, widthPercent }) => [
                category,
                widthPercent,
            ])
        ).toEqual([
            ['Images', 20],
            ['Videos', 5],
        ]);
    });

    it('keeps categories in a fixed order however the server sorts them', () => {
        // The server orders by size, so a growing category would otherwise
        // swap places, and colours, with its neighbour.
        const segments = buildStorageSegments(
            [
                { category: 'Other', totalBytes: 9 * GB, fileCount: 1 },
                { category: 'Videos', totalBytes: 8 * GB, fileCount: 1 },
                { category: 'Images', totalBytes: 1 * GB, fileCount: 1 },
            ],
            100 * GB
        );

        expect(segments.map((s) => s.category)).toEqual([
            'Images',
            'Videos',
            'Other',
        ]);
    });

    it('gives a category the same colour whichever others are present', () => {
        const alone = buildStorageSegments(
            [{ category: 'Videos', totalBytes: GB, fileCount: 1 }],
            100 * GB
        );
        const withImages = buildStorageSegments(
            [
                { category: 'Images', totalBytes: GB, fileCount: 1 },
                { category: 'Videos', totalBytes: GB, fileCount: 1 },
            ],
            100 * GB
        );

        expect(alone[0].colorClass).toBe(withImages[1].colorClass);
    });

    it('leaves out a category with no bytes', () => {
        const segments = buildStorageSegments(
            [
                { category: 'Images', totalBytes: GB, fileCount: 1 },
                { category: 'Documents', totalBytes: 0, fileCount: 0 },
            ],
            100 * GB
        );

        expect(segments.map((s) => s.category)).toEqual(['Images']);
    });

    it('counts a category it has no colour for as Other', () => {
        const segments = buildStorageSegments(
            [
                { category: 'Audio', totalBytes: 2 * GB, fileCount: 4 },
                { category: 'Other', totalBytes: 1 * GB, fileCount: 1 },
            ],
            100 * GB
        );

        expect(segments).toEqual([
            expect.objectContaining({
                category: 'Other',
                totalBytes: 3 * GB,
                fileCount: 5,
                widthPercent: 3,
            }),
        ]);
    });

    it('fills the whole bar, and no more, when the files exceed the quota', () => {
        const segments = buildStorageSegments(
            [
                { category: 'Images', totalBytes: 150 * GB, fileCount: 1 },
                { category: 'Videos', totalBytes: 50 * GB, fileCount: 1 },
            ],
            100 * GB
        );

        expect(segments.map((s) => s.widthPercent)).toEqual([75, 25]);
    });

    it('draws nothing for an account with no files', () => {
        expect(buildStorageSegments([], 100 * GB)).toEqual([]);
    });
});
