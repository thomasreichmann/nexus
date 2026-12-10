import { RotateCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import {
    formatBytes,
    formatDownloadWindow,
    formatRelativeTime,
} from '@/lib/format';
import { STATUS_LABELS } from './file-browser/status';
import { LoadErrorNote } from './LoadErrorNote';
import { MiddleTruncateName } from './MiddleTruncateName';
import type {
    ActiveRetrievalWithFile,
    Retrieval,
} from '@nexus/db/repo/retrievals';

interface ActiveRetrievalsProps {
    /** Every row in flight or ready; undefined until they load. */
    retrievals: ActiveRetrievalWithFile[] | undefined;
    isLoading: boolean;
    isError: boolean;
}

/**
 * The restores under way, and the ones waiting to be downloaded.
 *
 * A `ready` row is waiting on the user, not on S3, so the two are counted
 * apart (#413), in the words the file browser uses for the same states.
 */
export function ActiveRetrievals({
    retrievals,
    isLoading,
    isError,
}: ActiveRetrievalsProps) {
    const rows = retrievals ?? [];
    const retrievingCount = rows.filter(isStillRetrieving).length;
    const readyCount = rows.length - retrievingCount;
    const isQuiet = !isLoading && !isError && rows.length === 0;

    return (
        <Card
            className={cn(
                'gap-3 lg:w-80 lg:shrink-0',
                // Stacked under the batches, a card that only says nothing
                // is happening is one more screen to scroll past.
                isQuiet && 'hidden lg:flex'
            )}
        >
            <CardHeader>
                {/* flex-wrap is the backstop for a long count: the badge
                    drops under the title before it overflows the card. */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <RotateCw className="size-4 text-primary" />
                        <CardTitle className="text-base">Retrievals</CardTitle>
                    </div>
                    {rows.length > 0 && (
                        <Badge variant="secondary" className="text-xs">
                            {retrievingCount}{' '}
                            {STATUS_LABELS.retrieving.toLowerCase()}
                            {readyCount > 0 && ` · ${readyCount} ready`}
                        </Badge>
                    )}
                </div>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-3">
                {isLoading ? (
                    Array.from({ length: 2 }).map((_, i) => (
                        <Skeleton key={i} className="h-16 w-full rounded-lg" />
                    ))
                ) : isError ? (
                    <LoadErrorNote className="justify-center py-8" />
                ) : rows.length > 0 ? (
                    <>
                        {rows.map((retrieval) => (
                            <RetrievalRow
                                key={retrieval.id}
                                retrieval={retrieval}
                            />
                        ))}
                        {retrievingCount > 0 && (
                            <p className="text-xs text-muted-foreground">
                                We&rsquo;ll email you when it&rsquo;s ready.
                            </p>
                        )}
                    </>
                ) : (
                    <p className="flex flex-1 items-center justify-center py-8 text-sm text-muted-foreground">
                        Nothing is being retrieved
                    </p>
                )}
            </CardContent>
        </Card>
    );
}

function RetrievalRow({ retrieval }: { retrieval: ActiveRetrievalWithFile }) {
    return (
        // `relative` contains the name's sr-only copy. It is absolutely
        // positioned, and with no positioned ancestor inside the page's
        // scroll area it escapes the clip and makes the document itself
        // scroll, into blank space below the app.
        <div className="relative rounded-lg border border-border bg-muted/50 p-3">
            <div className="flex items-center justify-between gap-2">
                <MiddleTruncateName
                    name={retrieval.fileName}
                    className="flex-1 text-sm font-medium"
                />
                <Badge
                    variant="outline"
                    className="shrink-0 text-xs text-primary"
                >
                    {getRetrievalBadge(retrieval.status, retrieval.tier)}
                </Badge>
            </div>
            <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                <span>{formatBytes(retrieval.fileSize)}</span>
                <span>
                    {formatDownloadWindow(
                        retrieval.status,
                        retrieval.expiresAt
                    ) ?? formatRelativeTime(retrieval.createdAt)}
                </span>
            </div>
        </div>
    );
}

/**
 * Whether a row is still waiting on S3. `ready` rows stay in the list for
 * their download window, so "the list is non-empty" is a different question.
 */
export function isStillRetrieving(retrieval: ActiveRetrievalWithFile): boolean {
    return retrieval.status !== 'ready';
}

function getRetrievalBadge(
    status: Retrieval['status'],
    tier: Retrieval['tier']
): string {
    if (status === 'ready') return STATUS_LABELS.available;
    return tier.charAt(0).toUpperCase() + tier.slice(1);
}
