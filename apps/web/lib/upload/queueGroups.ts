import type { UploadFile } from './rows';

/** The group of files that came with no folder (picked or dropped singly). */
export const LOOSE_GROUP_KEY = '';

/**
 * Past this many files the folder groups start folded: a shoot of a thousand
 * frames reads as its handful of folders, where a dozen files are worth
 * showing outright.
 */
export const COLLAPSE_GROUPS_ABOVE = 50;

/** One folder of the selection, as its header row in the queue describes it. */
export interface QueueGroup {
    /** The folder's path as dropped, or `LOOSE_GROUP_KEY`. */
    key: string;
    fileCount: number;
    totalBytes: number;
    /** Bytes sent so far, files in flight included: the header's progress. */
    sentBytes: number;
    completedCount: number;
    /** Shown on the header so a folded group can't hide a failure. */
    errorCount: number;
}

export type QueueItem<T> =
    | { kind: 'group'; group: QueueGroup; isCollapsed: boolean }
    | { kind: 'file'; file: T };

type GroupableFile = Pick<
    UploadFile,
    'folderPath' | 'size' | 'status' | 'progress'
>;

/**
 * The queue as the list renders it (#607): each folder's header followed by
 * its files, or the header alone when folded. Folders sort naturally, so a
 * folder sits just above its subfolders; files with no folder come last and
 * keep their order. A selection with no folder in it stays a plain list.
 *
 * `collapseChoices` holds only the groups the user toggled; the rest follow
 * the size rule, so a group added later starts the way the others did.
 *
 * `isFoldedByDefault` is for a queue that has been submitted: what is
 * uploading and what failed are shown above the list then, so every group
 * starts folded whatever the size, and a selection with no folder in it
 * becomes one group, a single line of progress instead of a list to scroll.
 */
export function buildQueueItems<T extends GroupableFile>(
    files: T[],
    collapseChoices: ReadonlyMap<string, boolean>,
    { isFoldedByDefault = false }: { isFoldedByDefault?: boolean } = {}
): QueueItem<T>[] {
    if (!isFoldedByDefault && files.every((file) => !file.folderPath)) {
        return files.map((file) => ({ kind: 'file', file }));
    }

    const byKey = new Map<string, T[]>();
    for (const file of files) {
        const key = file.folderPath ?? LOOSE_GROUP_KEY;
        const group = byKey.get(key);
        if (group) group.push(file);
        else byKey.set(key, [file]);
    }
    const keys = [...byKey.keys()].sort(compareGroupKeys);
    const isCollapsedByDefault =
        isFoldedByDefault || files.length > COLLAPSE_GROUPS_ABOVE;

    return keys.flatMap((key) => {
        const groupFiles = byKey.get(key) ?? [];
        const isCollapsed = collapseChoices.get(key) ?? isCollapsedByDefault;
        const header: QueueItem<T> = {
            kind: 'group',
            group: summarizeGroup(key, groupFiles),
            isCollapsed,
        };
        if (isCollapsed) return [header];
        return [
            header,
            ...groupFiles.map((file): QueueItem<T> => ({ kind: 'file', file })),
        ];
    });
}

function compareGroupKeys(a: string, b: string): number {
    if (a === LOOSE_GROUP_KEY) return 1;
    if (b === LOOSE_GROUP_KEY) return -1;
    return a.localeCompare(b, undefined, { numeric: true });
}

function summarizeGroup(key: string, files: GroupableFile[]): QueueGroup {
    return {
        key,
        fileCount: files.length,
        totalBytes: files.reduce((sum, file) => sum + file.size, 0),
        sentBytes: files.reduce(
            (sum, file) => sum + (file.size * file.progress) / 100,
            0
        ),
        completedCount: files.filter((file) => file.status === 'complete')
            .length,
        errorCount: files.filter((file) => file.status === 'error').length,
    };
}
