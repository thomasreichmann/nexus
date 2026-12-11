import type { StorageByCategory } from '@nexus/db/repo/files';

const OTHER = 'Other';

/**
 * The categories `sumStorageByMimeCategory` reports, in the order the bar
 * draws them, each with its colour. Fixed, not by size: a category keeps its
 * place and its colour as the library grows, so the bar never repaints
 * because a second shoot made Videos overtake Images.
 */
const CATEGORY_COLORS: Record<string, string> = {
    Images: 'bg-series-1',
    Videos: 'bg-series-2',
    Documents: 'bg-series-3',
    Archives: 'bg-series-4',
    [OTHER]: 'bg-muted-foreground/50',
};

const CATEGORY_ORDER = Object.keys(CATEGORY_COLORS);

export interface StorageSegment {
    category: string;
    totalBytes: number;
    fileCount: number;
    /** Its share of the whole bar, 0 to 100. */
    widthPercent: number;
    colorClass: string;
}

/**
 * The storage bar's parts: each category's bytes as a share of the quota, so
 * what is left of the bar is the room left on the plan.
 */
export function buildStorageSegments(
    byCategory: StorageByCategory[],
    quotaBytes: number
): StorageSegment[] {
    const totals = new Map<string, { totalBytes: number; fileCount: number }>();
    for (const { category, totalBytes, fileCount } of byCategory) {
        // A category this file has no colour for joins Other, so a new CASE
        // branch on the server shows up as bytes, not as a gap in the bar.
        const key = category in CATEGORY_COLORS ? category : OTHER;
        const sum = totals.get(key) ?? { totalBytes: 0, fileCount: 0 };
        totals.set(key, {
            totalBytes: sum.totalBytes + totalBytes,
            fileCount: sum.fileCount + fileCount,
        });
    }

    const usedBytes = [...totals.values()].reduce(
        (acc, { totalBytes }) => acc + totalBytes,
        0
    );
    // Over quota, the parts share the bar between them and nothing is left.
    const wholeBytes = Math.max(quotaBytes, usedBytes);

    return CATEGORY_ORDER.flatMap((category) => {
        const sum = totals.get(category);
        if (!sum || sum.totalBytes <= 0) return [];
        return [
            {
                category,
                ...sum,
                widthPercent: (sum.totalBytes / wholeBytes) * 100,
                colorClass: CATEGORY_COLORS[category],
            },
        ];
    });
}
