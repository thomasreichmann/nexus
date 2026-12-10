'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/lib/auth/client';
import { cn } from '@/lib/cn';
import { countLabel } from '@/lib/format';
import { useTRPC } from '@/lib/trpc/client';
import {
    getLivePollOptions,
    getLivePollOptionsWhile,
} from '@/lib/trpc/polling';
import {
    ActiveRetrievals,
    isStillRetrieving,
} from '@/components/dashboard/ActiveRetrievals';
import { DashboardFirstRun } from '@/components/dashboard/DashboardFirstRun';
import { getDashboardGreeting } from '@/components/dashboard/greeting';
import { LoadErrorBanner } from '@/components/dashboard/LoadErrorBanner';
import { ReadyDownloads } from '@/components/dashboard/ReadyDownloads';
import {
    RECENT_BATCH_LIMIT,
    RecentBatches,
} from '@/components/dashboard/RecentBatches';
import { StorageCard } from '@/components/dashboard/StorageCard';
import type { ActiveRetrievalWithFile } from '@nexus/db/repo/retrievals';

export default function DashboardPage() {
    const trpc = useTRPC();
    const { data: session } = useSession();

    const { data: storageUsage, isLoadingError: isUsageError } = useQuery(
        trpc.storage.getUsage.queryOptions()
    );
    const {
        data: activeRetrievals,
        isLoading: isLoadingRetrievals,
        isLoadingError: isRetrievalsError,
    } = useQuery(
        trpc.retrievals.listActive.queryOptions(
            undefined,
            // Self-referential, so the card stops polling the moment its own
            // last row thaws rather than needing an outside signal (#426).
            getLivePollOptionsWhile(hasUnfinishedRetrieval)
        )
    );

    // Deliberately "any rows at all", not "any row still thawing": the zip
    // build only *starts* once every retrieval is `ready`, so a
    // still-thawing gate would switch this off at exactly the moment the
    // artifact the card is waiting for begins to exist. A `ready` row stays in
    // this list for its download window, which spans the build.
    const isRestoreInFlight = (activeRetrievals?.length ?? 0) > 0;

    const {
        data: library,
        isLoading: isLoadingBatches,
        isLoadingError: isBatchesError,
    } = useQuery(
        trpc.files.listBatches.queryOptions(
            { limit: RECENT_BATCH_LIMIT },
            // A batch's status is counted on the server, so it follows a
            // restore the same way the retrieval rows beside it do.
            getLivePollOptions(isRestoreInFlight)
        )
    );

    // Only a library that answered "no batches" is empty. One still loading,
    // or one that failed, falls through to the cards, which say which: an
    // archive that reads as empty because a request was lost is the worst
    // thing this page can show (#379).
    const isFirstRun = library?.total === 0;
    const summary =
        !isFirstRun && storageUsage && typeof library?.total === 'number'
            ? `${countLabel(storageUsage.fileCount, 'file')} in ${countLabel(library.total, 'batch', 'batches')}`
            : null;

    return (
        <div
            className={cn(
                'mx-auto max-w-7xl space-y-4 md:space-y-6',
                // Below lg the new-account view fills the screen exactly:
                // a full-height column, its last child taking the rest.
                isFirstRun && 'max-lg:flex max-lg:h-full max-lg:flex-col'
            )}
        >
            {/* On a phone the greeting takes the first line and the count
                shares the second with Upload: side by side with the button,
                a long name would wrap under it. */}
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1">
                <h1 className="col-span-2 text-2xl font-bold md:col-span-1">
                    {getDashboardGreeting(session?.user)}
                </h1>
                {!isFirstRun && (
                    <>
                        <div className="col-start-1 flex h-6 items-center text-muted-foreground">
                            {summary ??
                                // A failed load is the banner's to report;
                                // this line just stays out of it.
                                (!isUsageError && !isBatchesError && (
                                    <Skeleton className="h-4 w-44" />
                                ))}
                        </div>
                        <Button
                            nativeButton={false}
                            render={<Link href="/dashboard/upload" />}
                            className="col-start-2 row-start-2 md:row-span-2 md:row-start-1 md:self-end"
                        >
                            <Upload />
                            Upload
                        </Button>
                    </>
                )}
            </div>

            {/* Above the fold, and above everything else: a finished restore
                is the one thing on this page that is waiting on the user.
                Renders nothing when there is nothing to download. */}
            <ReadyDownloads isRestoreInFlight={isRestoreInFlight} />

            <LoadErrorBanner />

            {isFirstRun ? (
                <DashboardFirstRun />
            ) : (
                <>
                    <StorageCard />
                    <div className="flex flex-col gap-4 md:gap-6 lg:flex-row">
                        <RecentBatches
                            batches={library?.batches}
                            isLoading={isLoadingBatches}
                            isError={isBatchesError}
                        />
                        <ActiveRetrievals
                            retrievals={activeRetrievals}
                            isLoading={isLoadingRetrievals}
                            isError={isRetrievalsError}
                        />
                    </div>
                </>
            )}
        </div>
    );
}

function hasUnfinishedRetrieval(
    retrievals: ActiveRetrievalWithFile[] | undefined
): boolean {
    return (retrievals ?? []).some(isStillRetrieving);
}
