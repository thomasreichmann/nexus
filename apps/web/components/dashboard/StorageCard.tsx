'use client';

import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { countLabel, formatBytes } from '@/lib/format';
import { useTRPC } from '@/lib/trpc/client';
import { LoadErrorNote } from './LoadErrorNote';
import { buildStorageSegments, type StorageSegment } from './storageSegments';

/**
 * How full the plan is and what fills it, in one bar (#606): the usage
 * figure, the breakdown by type and the file count used to be three cards.
 *
 * The figure comes from `storage.getUsage`, the number the quota check reads.
 * The parts come from `storage.getByType`, a sum over the files, so the two
 * can differ by an upload still in flight. The bar draws the parts and the
 * figure states the total; neither is derived from the other.
 */
export function StorageCard() {
    const trpc = useTRPC();
    const {
        data: usage,
        isLoading: isLoadingUsage,
        isLoadingError: isUsageError,
    } = useQuery(trpc.storage.getUsage.queryOptions());
    const { data: byType, isLoadingError: isByTypeError } = useQuery(
        trpc.storage.getByType.queryOptions()
    );

    const level = usage ? getUsageLevel(usage.percentage) : null;
    const segments =
        usage && byType ? buildStorageSegments(byType, usage.quotaBytes) : null;

    return (
        <Card className="gap-4">
            {/* On a phone the percentage shares the title's line, where it
                used to be a third line under the figure. From sm up it sits
                at the far end, level with the figure. */}
            <CardHeader className="grid-cols-[minmax(0,1fr)_auto] grid-rows-none items-baseline gap-x-4 gap-y-0 sm:items-end">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                    Storage
                </CardTitle>
                <div className="col-span-2 row-start-2 sm:col-span-1">
                    {isUsageError ? (
                        // The card's one note: a failed usage query leaves
                        // nothing to draw the bar against either.
                        <LoadErrorNote className="mt-2 h-8" />
                    ) : isLoadingUsage || !usage ? (
                        <Skeleton className="mt-2 h-8 w-44" />
                    ) : (
                        <p className="mt-1.5 flex items-baseline gap-2">
                            <span className="text-3xl font-semibold tracking-tight">
                                {formatBytes(usage.usedBytes)}
                            </span>
                            <span className="text-sm text-muted-foreground">
                                of {formatBytes(usage.quotaBytes)}
                            </span>
                        </p>
                    )}
                </div>
                {usage && level && (
                    <p className="col-start-2 row-start-1 text-sm text-muted-foreground sm:row-span-2 sm:self-end">
                        <span
                            className={cn(
                                'font-medium',
                                level.className ?? 'text-foreground'
                            )}
                        >
                            {usage.percentage.toFixed(1)}% used
                            {level.label && ` · ${level.label}`}
                        </span>{' '}
                        · <span className="capitalize">{usage.planTier}</span>{' '}
                        plan
                    </p>
                )}
            </CardHeader>
            {!isUsageError && (
                <CardContent className="space-y-3.5">
                    {!usage ? (
                        <Skeleton className="h-2 w-full rounded-full" />
                    ) : segments ? (
                        <SegmentedBar segments={segments} />
                    ) : (
                        // The parts are still loading, or failed: the total
                        // alone, as one fill.
                        <div className="h-2 overflow-hidden rounded-full bg-muted">
                            <div
                                className="h-full rounded-full bg-primary"
                                style={{ width: `${usage.percentage}%` }}
                            />
                        </div>
                    )}
                    {isByTypeError ? (
                        <LoadErrorNote />
                    ) : segments ? (
                        <Legend segments={segments} />
                    ) : (
                        <Skeleton className="h-4.5 w-72 max-w-full" />
                    )}
                </CardContent>
            )}
        </Card>
    );
}

interface SegmentsProps {
    segments: StorageSegment[];
}

function SegmentedBar({ segments }: SegmentsProps) {
    return (
        <div
            role="img"
            aria-label={
                segments.length > 0
                    ? `Storage by type: ${segments.map(describeSegment).join(', ')}`
                    : 'No storage used'
            }
            // The gap is the separator: touching fills one step apart read as
            // distinct because of it, with no stroke drawn around them.
            className="flex h-2 gap-0.5 overflow-hidden rounded-full"
        >
            {segments.map((segment) => (
                <div
                    key={segment.category}
                    title={describeSegment(segment)}
                    // A floor, so a few megabytes of documents on a terabyte
                    // plan still show as a sliver.
                    className={cn(
                        'min-w-[3px] rounded-[2px]',
                        segment.colorClass
                    )}
                    style={{ width: `${segment.widthPercent}%` }}
                />
            ))}
            <div className="min-w-0 flex-1 rounded-[2px] bg-muted" />
        </div>
    );
}

function Legend({ segments }: SegmentsProps) {
    if (segments.length === 0) return null;
    return (
        // Wraps between entries, never inside one: in fixed columns a phone
        // broke "400 MB" across two lines.
        <ul className="flex flex-wrap gap-x-6 gap-y-1.5 text-[13px]">
            {segments.map((segment) => (
                <li
                    key={segment.category}
                    className="flex items-center gap-2 whitespace-nowrap"
                >
                    <span
                        aria-hidden="true"
                        className={cn(
                            'size-2.5 shrink-0 rounded-[3px]',
                            segment.colorClass
                        )}
                    />
                    {segment.category}
                    <span className="text-muted-foreground tabular-nums">
                        {formatBytes(segment.totalBytes)}
                    </span>
                </li>
            ))}
        </ul>
    );
}

function describeSegment(segment: StorageSegment): string {
    return `${segment.category} ${formatBytes(segment.totalBytes)}, ${countLabel(segment.fileCount, 'file')}`;
}

interface UsageLevel {
    /** Named only when it is worth a word: a normal level says nothing. */
    label: string | null;
    className: string | null;
}

function getUsageLevel(percentage: number): UsageLevel {
    if (percentage >= 90)
        return { label: 'Critical', className: 'text-destructive' };
    if (percentage >= 70) return { label: 'High', className: 'text-amber-500' };
    return { label: null, className: null };
}
