'use client';

import { memo, useState } from 'react';
import { AlertCircle, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { countLabel, formatBytes, formatCount } from '@/lib/format';
import { assignSlots, canCancelInFlight } from '@/lib/upload/activity';
import { MiddleTruncateName } from './MiddleTruncateName';
import { UploadPreviewTile } from './UploadPreviewTile';
import type { UploadFile } from './useUpload';

/**
 * Failed rows listed outright. Past this the rest are a count: "Retry all"
 * is the tool for that many, not fifty more rows to scroll.
 */
const FAILED_ROWS_SHOWN = 50;

const SECTION_HEADING = 'text-sm font-medium text-muted-foreground';

interface UploadActivityProps {
    files: UploadFile[];
    /** A wave is running: the rows in flight are held open for it. */
    isActive: boolean;
    /** Rows held for the files in flight: as many as upload at once. */
    slotCount: number;
    onCancel: (id: string) => void;
    onRetry: (id: string) => void;
}

/**
 * What a submitted queue is doing, in two places that never need scrolling
 * (#607): the files in flight, and the ones that failed. The full list sits
 * folded underneath, so following a thousand-file upload no longer means
 * chasing rows down it.
 */
export function UploadActivity({
    files,
    isActive,
    slotCount,
    onCancel,
    onRetry,
}: UploadActivityProps) {
    const uploading = files.filter((file) => file.status === 'uploading');
    const failed = files.filter((file) => file.status === 'error');

    // Adjusted while rendering, the way React asks for state that follows
    // props: `assignSlots` hands back the same array when nothing moved, so
    // this settles in one extra pass.
    const [slots, setSlots] = useState<readonly (string | null)[]>([]);
    const nextSlots = assignSlots(
        slots,
        uploading.map((file) => file.id),
        slotCount
    );
    if (nextSlots !== slots) setSlots(nextSlots);
    const uploadingById = new Map(uploading.map((file) => [file.id, file]));

    const retryAll = () => {
        for (const file of failed) onRetry(file.id);
    };

    if (!isActive && failed.length === 0) return null;

    return (
        <div className="mb-4 space-y-4">
            {isActive && (
                <section aria-labelledby="uploading-now-heading">
                    <h4 id="uploading-now-heading" className={SECTION_HEADING}>
                        Uploading now
                    </h4>
                    <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
                        {nextSlots.map((id, index) => {
                            const file = id ? uploadingById.get(id) : undefined;
                            return (
                                // Keyed by row, not by file: the row stays
                                // put and the file in it changes.
                                <li key={index} className="h-14">
                                    {file && (
                                        <UploadingNowRow
                                            file={file}
                                            onCancel={onCancel}
                                        />
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                </section>
            )}
            {failed.length > 0 && (
                <section aria-labelledby="needs-attention-heading">
                    <div className="flex min-h-8 items-center justify-between gap-3">
                        <h4
                            id="needs-attention-heading"
                            className={SECTION_HEADING}
                        >
                            Needs attention
                            <span className="text-destructive">
                                {' '}
                                · {formatCount(failed.length)} failed
                            </span>
                        </h4>
                        {failed.length > 1 && (
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={retryAll}
                            >
                                <RotateCcw />
                                Retry all
                            </Button>
                        )}
                    </div>
                    <ul className="mt-2 max-h-56 divide-y divide-border overflow-y-auto overscroll-contain rounded-lg border border-destructive/30">
                        {failed.slice(0, FAILED_ROWS_SHOWN).map((file) => (
                            <FailedRow
                                key={file.id}
                                file={file}
                                onRetry={onRetry}
                            />
                        ))}
                        {failed.length > FAILED_ROWS_SHOWN && (
                            <li className="px-3 py-2.5 text-sm text-muted-foreground">
                                and{' '}
                                {countLabel(
                                    failed.length - FAILED_ROWS_SHOWN,
                                    'more file'
                                )}
                            </li>
                        )}
                    </ul>
                </section>
            )}
        </div>
    );
}

interface UploadingNowRowProps {
    file: UploadFile;
    onCancel: (id: string) => void;
}

/**
 * One file in flight. Memoized like the list's rows, and for the same
 * reason: a progress tick re-renders the one row it moved.
 */
const UploadingNowRow = memo(function UploadingNowRow({
    file,
    onCancel,
}: UploadingNowRowProps) {
    return (
        <div
            data-testid="upload-activity-row"
            className="flex h-full animate-in items-center gap-3 px-3 duration-200 fade-in-0"
        >
            <UploadPreviewTile blob={file.previewFile} status={file.status} />
            <div className="min-w-0 flex-1">
                <MiddleTruncateName
                    name={file.name}
                    className="text-sm font-medium"
                />
                <Progress value={file.progress} className="mt-1.5 h-1" />
            </div>
            <span className="w-24 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                {formatBytes(file.size)} · {file.progress}%
            </span>
            {/* Guarded by the caller's confirm dialog: this aborts the
                transfer and throws its progress away (#389). */}
            {canCancelInFlight(file) && (
                <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => onCancel(file.id)}
                >
                    <X className="size-4" />
                    <span className="sr-only">Cancel upload</span>
                </Button>
            )}
        </div>
    );
});

interface FailedRowProps {
    file: UploadFile;
    onRetry: (id: string) => void;
}

const FailedRow = memo(function FailedRow({ file, onRetry }: FailedRowProps) {
    return (
        <li
            data-testid="upload-failed-row"
            className="flex min-h-14 items-center gap-3 px-3 py-2"
        >
            <AlertCircle className="size-5 shrink-0 text-destructive" />
            <div className="min-w-0 flex-1">
                <MiddleTruncateName
                    name={file.name}
                    className="text-sm font-medium"
                />
                {file.error && (
                    <p className="text-xs text-destructive">{file.error}</p>
                )}
            </div>
            <Button variant="ghost" size="sm" onClick={() => onRetry(file.id)}>
                <RotateCcw />
                Retry
            </Button>
        </li>
    );
});
