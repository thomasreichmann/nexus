import { AlertCircle } from 'lucide-react';
import { cn } from '@/lib/cn';

interface LoadErrorNoteProps {
    /**
     * Shows a retry beside the note. For a surface no page-level retry
     * reaches: the sidebar is on every dashboard route, `LoadErrorBanner`
     * only on the overview.
     */
    onRetry?: () => void;
    className?: string;
}

/**
 * Stands in for the content of a dashboard surface whose query failed
 * (#379). Without it the surface falls through to its loading placeholder
 * or, worse on an archive, to the empty state: "0 files".
 *
 * Deliberately quiet, and not a `role="alert"`: one lost request fails every
 * card on the page at once, so the page's `LoadErrorBanner` does the
 * announcing and carries the retry.
 */
export function LoadErrorNote({ onRetry, className }: LoadErrorNoteProps) {
    return (
        <div
            className={cn(
                'flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground',
                className
            )}
        >
            {/* Sized in em so it follows the text size the caller sets. */}
            <AlertCircle
                aria-hidden="true"
                className="size-[1.15em] shrink-0"
            />
            <span>Couldn&rsquo;t load</span>
            {onRetry && (
                <button
                    type="button"
                    onClick={onRetry}
                    className="rounded-sm font-medium text-foreground underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                    Try again
                </button>
            )}
        </div>
    );
}
