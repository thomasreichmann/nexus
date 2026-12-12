import { describe, expect, it } from 'vitest';
import {
    buildQueueItems,
    COLLAPSE_GROUPS_ABOVE,
    LOOSE_GROUP_KEY,
    type QueueItem,
} from './queueGroups';
import type { UploadStatus } from './rows';

interface TestFile {
    name: string;
    folderPath?: string;
    size: number;
    status: UploadStatus;
    progress: number;
}

function file(
    name: string,
    folderPath?: string,
    overrides: Partial<TestFile> = {}
): TestFile {
    return {
        name,
        folderPath,
        size: 10,
        status: 'pending',
        progress: 0,
        ...overrides,
    };
}

// Headers as `[key]`, files by name: the list's shape at a glance.
function outline(items: QueueItem<TestFile>[]): string[] {
    return items.map((item) =>
        item.kind === 'group' ? `[${item.group.key}]` : item.file.name
    );
}

const NO_CHOICES = new Map<string, boolean>();

describe('buildQueueItems', () => {
    it('leaves a selection with no folders as a plain list', () => {
        const items = buildQueueItems(
            [file('a.jpg'), file('b.jpg')],
            NO_CHOICES
        );

        expect(outline(items)).toEqual(['a.jpg', 'b.jpg']);
    });

    it('gathers each folder under its header, a folder above its subfolders', () => {
        const items = buildQueueItems(
            [
                file('raw-1.dng', 'shoot/card-1/raw'),
                file('top.txt', 'shoot'),
                file('1.jpg', 'shoot/card-1'),
                file('raw-2.dng', 'shoot/card-1/raw'),
            ],
            NO_CHOICES
        );

        expect(outline(items)).toEqual([
            '[shoot]',
            'top.txt',
            '[shoot/card-1]',
            '1.jpg',
            '[shoot/card-1/raw]',
            'raw-1.dng',
            'raw-2.dng',
        ]);
    });

    it('orders numbered folders by number, not by character', () => {
        const items = buildQueueItems(
            [file('b.jpg', 'card-10'), file('a.jpg', 'card-2')],
            NO_CHOICES
        );

        expect(outline(items)).toEqual([
            '[card-2]',
            'a.jpg',
            '[card-10]',
            'b.jpg',
        ]);
    });

    it('puts files with no folder in a last group of their own', () => {
        const items = buildQueueItems(
            [file('loose.jpg'), file('1.jpg', 'shoot')],
            NO_CHOICES
        );

        expect(outline(items)).toEqual([
            '[shoot]',
            '1.jpg',
            `[${LOOSE_GROUP_KEY}]`,
            'loose.jpg',
        ]);
    });

    it("counts a group's files, bytes, uploads and failures on its header", () => {
        const [header] = buildQueueItems(
            [
                file('1.jpg', 'shoot', {
                    size: 100,
                    status: 'complete',
                    progress: 100,
                }),
                file('2.jpg', 'shoot', { size: 20, status: 'error' }),
                file('3.jpg', 'shoot', {
                    size: 4,
                    status: 'uploading',
                    progress: 50,
                }),
            ],
            NO_CHOICES
        );

        expect(header).toEqual({
            kind: 'group',
            isCollapsed: false,
            group: {
                key: 'shoot',
                fileCount: 3,
                totalBytes: 124,
                sentBytes: 102,
                completedCount: 1,
                errorCount: 1,
            },
        });
    });

    it('shows every file at the size limit and folds the groups one file past it', () => {
        const filesAtLimit = Array.from(
            { length: COLLAPSE_GROUPS_ABOVE },
            (_, i) => file(`${i}.jpg`, 'shoot')
        );

        const atLimit = buildQueueItems(filesAtLimit, NO_CHOICES);
        const pastLimit = buildQueueItems(
            [...filesAtLimit, file('one-more.jpg', 'shoot')],
            NO_CHOICES
        );

        expect(atLimit).toHaveLength(COLLAPSE_GROUPS_ABOVE + 1);
        expect(outline(pastLimit)).toEqual(['[shoot]']);
    });

    it("follows the user's toggle for a group over the size rule, either way", () => {
        const small = [file('1.jpg', 'a'), file('2.jpg', 'b')];
        const large = Array.from(
            { length: COLLAPSE_GROUPS_ABOVE + 1 },
            (_, i) => file(`${i}.jpg`, i === 0 ? 'a' : 'b')
        );

        const folded = buildQueueItems(small, new Map([['a', true]]));
        const opened = buildQueueItems(large, new Map([['a', false]]));

        expect(outline(folded)).toEqual(['[a]', '[b]', '2.jpg']);
        expect(outline(opened)).toEqual(['[a]', '0.jpg', '[b]']);
    });

    it('folds every group of a submitted queue, however small, and groups one with no folders', () => {
        const withFolders = buildQueueItems(
            [file('1.jpg', 'a'), file('2.jpg', 'b')],
            NO_CHOICES,
            { isFoldedByDefault: true }
        );
        const withoutFolders = buildQueueItems(
            [file('a.jpg'), file('b.jpg')],
            NO_CHOICES,
            { isFoldedByDefault: true }
        );
        const opened = buildQueueItems(
            [file('1.jpg', 'a'), file('2.jpg', 'b')],
            new Map([['a', false]]),
            { isFoldedByDefault: true }
        );

        expect(outline(withFolders)).toEqual(['[a]', '[b]']);
        expect(outline(withoutFolders)).toEqual([`[${LOOSE_GROUP_KEY}]`]);
        expect(outline(opened)).toEqual(['[a]', '1.jpg', '[b]']);
    });
});
