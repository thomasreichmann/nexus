'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { countLabel, formatBytes, formatRelativeTime } from '@/lib/format';
import { StatusDot } from './file-browser/StatusDot';
import { BatchMosaic } from './files-library/BatchMosaic';
import { toBatchView, type BatchView } from './files-library/batchSummary';
import { useOrderedThumbnailUrls } from './files-library/useOrderedThumbnailUrls';
import { LoadErrorNote } from './LoadErrorNote';
import type { DerivedStatus } from './file-browser/status';
import type { LibraryBatchSummary } from '@nexus/db/repo/library';

/** How many batches the overview lists before "View all". */
export const RECENT_BATCH_LIMIT = 4;

interface RecentBatchesProps {
    /** The newest batches; undefined until they load. */
    batches: LibraryBatchSummary[] | undefined;
    isLoading: boolean;
    isError: boolean;
}

/**
 * The newest batches, each linking into the library (#606).
 *
 * Batches, where this card used to list the five newest files: one upload is
 * a folder of hundreds, so its last five filenames said nothing about what
 * was in the vault.
 */
export function RecentBatches({
    batches,
    isLoading,
    isError,
}: RecentBatchesProps) {
    const views = useMemo(() => (batches ?? []).map(toBatchView), [batches]);
    const coverFiles = useMemo(
        () => views.flatMap((batch) => batch.coverFiles),
        [views]
    );
    const thumbnailUrls = useOrderedThumbnailUrls(coverFiles);

    return (
        <Card className="min-w-0 flex-1 gap-3">
            <CardHeader className="flex items-center justify-between gap-4">
                <CardTitle className="text-base">Recent batches</CardTitle>
                <Button
                    variant="outline"
                    size="sm"
                    nativeButton={false}
                    render={<Link href="/dashboard/files" />}
                >
                    View all
                </Button>
            </CardHeader>
            <CardContent className="px-3">
                {isError ? (
                    <LoadErrorNote className="justify-center py-8" />
                ) : isLoading || !batches ? (
                    <div className="space-y-4 px-3 py-2">
                        {Array.from({ length: 3 }).map((_, i) => (
                            <div key={i} className="flex items-center gap-3">
                                <Skeleton className="size-10" />
                                <div className="flex-1 space-y-1.5">
                                    <Skeleton className="h-4 w-40" />
                                    <Skeleton className="h-3 w-24" />
                                </div>
                            </div>
                        ))}
                    </div>
                ) : (
                    <ul className="divide-y">
                        {views.map((batch) => (
                            <li key={batch.key} className="py-1">
                                <BatchRow
                                    batch={batch}
                                    thumbnailUrls={thumbnailUrls}
                                />
                            </li>
                        ))}
                    </ul>
                )}
            </CardContent>
        </Card>
    );
}

interface BatchRowProps {
    batch: BatchView;
    thumbnailUrls: Record<string, string>;
}

function BatchRow({ batch, thumbnailUrls }: BatchRowProps) {
    return (
        <Link
            href={`/dashboard/files?batch=${encodeURIComponent(batch.key)}`}
            // Two lines at every width, so the row reads the same on a phone
            // as on a desktop. Below lg the status ends the counts line:
            // beside the name, "Ready to download" would truncate the name
            // to fit itself, and on a line of its own it made each row three
            // lines tall.
            className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg px-3 py-2 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 lg:grid-cols-[auto_minmax(0,1fr)_8rem_10rem]"
        >
            <span className="row-span-2">
                <BatchMosaic
                    batch={batch}
                    thumbnailUrls={thumbnailUrls}
                    variant="thumb"
                />
            </span>
            <span className="col-span-2 self-end truncate text-sm font-medium lg:col-span-1">
                {batch.name}
            </span>
            <span className="col-start-2 self-start truncate text-xs text-muted-foreground tabular-nums">
                {countLabel(batch.fileCount, 'file')} ·{' '}
                {formatBytes(batch.totalBytes)}
            </span>
            <span className="hidden text-sm whitespace-nowrap text-muted-foreground lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:block">
                {batch.createdAt && formatRelativeTime(batch.createdAt)}
            </span>
            {/* A flex box below lg, so the label sits on the counts' line:
                as inline content it rode a taller line box and hung lower. */}
            <span className="col-start-3 row-start-2 flex self-start justify-self-end lg:col-start-4 lg:row-span-2 lg:row-start-1 lg:block lg:self-center">
                <StatusDot
                    status={BATCH_STATUS[batch.status]}
                    isCold={isBatchCold(batch)}
                />
            </span>
        </Link>
    );
}

/** A batch's state in the one status vocabulary every surface shares. */
const BATCH_STATUS: Record<BatchView['status'], DerivedStatus> = {
    archived: 'archived',
    restoring: 'retrieving',
    ready: 'available',
};

/**
 * Whether asking for the batch back means the long wait: every file a
 * restore would ask for has probably gone cold. A batch with one warm file
 * left stays unmarked, like a warm file does.
 */
function isBatchCold(batch: BatchView): boolean {
    return (
        batch.status === 'archived' &&
        batch.archivedCount > 0 &&
        batch.archivedProbablyColdCount === batch.archivedCount
    );
}
