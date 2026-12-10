'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Download, PackageCheck } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { countLabel, formatBytes, formatDate } from '@/lib/format';
import { useTRPC } from '@/lib/trpc/client';
import { getLivePollOptions } from '@/lib/trpc/polling';
import { STATUS_LABELS } from './file-browser/status';

interface ReadyDownloadsProps {
    /**
     * Whether the user has a restore under way. While they do, this list
     * follows the poll clock so the request that completes in the background
     * appears without a reload — the whole point of #426's live-refresh
     * criterion. The caller owns the answer because it is the one already
     * reading the in-flight rows.
     */
    isRestoreInFlight: boolean;
}

/**
 * Completed restores that can still be downloaded (#426).
 *
 * A sibling of the Retrievals card rather than a section of it: that one reads
 * the retrieval rows, which for a zip-delivered request lapse two days after
 * completion while the zip lives for seven. A restore that has finished stops
 * being "in flight" and starts being a download, and the two windows are
 * different lengths, so they are two lists.
 *
 * Renders nothing when there is nothing to download — an empty state here would
 * be a permanent fixture reporting the absence of a rare event. Nothing while
 * loading either, for the same reason: "no ready downloads" is the normal
 * answer, so a card-sized skeleton would flash on every dashboard visit to
 * announce a card that isn't coming. And nothing when the query fails, where
 * an error card would announce a feature most accounts have never used: the
 * page's `LoadErrorBanner` reports the failure and retries it (#379).
 */
export function ReadyDownloads({ isRestoreInFlight }: ReadyDownloadsProps) {
    const trpc = useTRPC();
    const { data: requests } = useQuery(
        trpc.retrievals.listReady.queryOptions(
            undefined,
            getLivePollOptions(isRestoreInFlight)
        )
    );

    if (!requests || requests.length === 0) return null;

    return (
        // No heading of its own: every row says "Ready to download", and a
        // title above one row was half the card's height (#606).
        <section aria-label="Ready downloads" className="space-y-3">
            {requests.map((request) => (
                <Link
                    key={request.requestId}
                    href={`/dashboard/files?request=${request.requestId}`}
                    className="flex flex-wrap items-center gap-x-3.5 gap-y-3 rounded-xl border border-emerald-500/30 bg-card bg-linear-to-r from-emerald-500/10 to-transparent to-55% px-4 py-3.5 shadow-sm outline-none transition-colors hover:border-emerald-500/60 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                        <PackageCheck className="size-4.5" />
                    </span>
                    <span className="min-w-0 flex-1 basis-48">
                        {/* Named after the batch its files came from, when
                            there's one: with two restores ready, the counts
                            alone don't say which is which (#542). */}
                        {request.batchName && (
                            <span className="block truncate text-sm font-semibold">
                                {request.batchName}
                            </span>
                        )}
                        {/* "archives", the same word the panel this links
                            to uses — two spellings of one request's shape
                            across two surfaces of one feature reads as two
                            different things. */}
                        <span className="block text-sm text-muted-foreground">
                            <span className="font-medium text-emerald-600 dark:text-emerald-400">
                                {STATUS_LABELS.available}
                            </span>{' '}
                            <span className="whitespace-nowrap">
                                until {formatDate(request.expiresAt)}
                            </span>
                            {/* A line of their own on a phone: wrapped
                                mid-run, the separator was left hanging at
                                the end of the line above. */}
                            <span className="max-sm:block">
                                <span className="max-sm:hidden"> · </span>
                                {countLabel(request.fileCount, 'file')} ·{' '}
                                {formatBytes(request.totalBytes)}
                                {request.partCount > 1 &&
                                    ` · ${request.partCount} archives`}
                            </span>
                        </span>
                    </span>
                    {/* Looks like the button, is part of the link: the parts
                        are downloaded from the panel this opens, one click
                        per archive. */}
                    <span
                        className={cn(
                            buttonVariants({ variant: 'outline', size: 'sm' }),
                            'w-full sm:w-auto'
                        )}
                    >
                        <Download />
                        Download
                    </span>
                </Link>
            ))}
        </section>
    );
}
