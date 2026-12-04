'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
    notifyManager,
    useQueryClient,
    type QueryFilters,
} from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Queries on screen that failed with nothing to show for it. A failed
 * background refetch is not one: its surface still shows the last answer.
 */
const FAILED_LOADS: QueryFilters = {
    type: 'active',
    predicate: (query) =>
        query.state.status === 'error' && query.state.data === undefined,
};

/**
 * The overview's one explanation, and one retry, for queries that failed
 * (#379). They travel as a single batched request, so they fail together: a
 * retry on every card would be seven buttons for one lost request. Each card
 * marks itself with `LoadErrorNote` and this carries the button. The sidebar
 * keeps a retry of its own, because it is also on routes this is not.
 *
 * Reads the query cache rather than a list of the page's queries, so a card
 * added later is covered without registering here. That includes
 * `ReadyDownloads`, which has no place of its own to report a failure in.
 */
export function LoadErrorBanner() {
    const queryClient = useQueryClient();
    const hasFailedLoad = useHasFailedLoad();

    if (!hasFailedLoad) return null;

    return (
        <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-4 text-sm"
        >
            <div className="flex min-w-0 items-start gap-3">
                <AlertTriangle
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-destructive"
                />
                <div className="space-y-0.5">
                    <p className="font-medium">
                        Part of your dashboard couldn&rsquo;t be loaded
                    </p>
                    <p className="text-muted-foreground">
                        Your stored files aren&rsquo;t affected.
                    </p>
                </div>
            </div>
            {/* A query with no data goes back to pending when it refetches,
                so the cards return to their skeletons and this unmounts
                until the retry settles. */}
            <Button
                variant="outline"
                size="sm"
                onClick={() => void queryClient.refetchQueries(FAILED_LOADS)}
            >
                Try again
            </Button>
        </div>
    );
}

// The shape of react-query's own `useIsFetching`, which has no counterpart
// for "is anything in error".
function useHasFailedLoad(): boolean {
    const queryCache = useQueryClient().getQueryCache();
    const subscribe = useCallback(
        (onStoreChange: () => void) =>
            queryCache.subscribe(notifyManager.batchCalls(onStoreChange)),
        [queryCache]
    );
    return useSyncExternalStore(
        subscribe,
        () => queryCache.findAll(FAILED_LOADS).length > 0,
        () => false
    );
}
