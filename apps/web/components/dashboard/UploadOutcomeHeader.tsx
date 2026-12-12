'use client';

import Link from 'next/link';
import { AlertCircle, CheckCircle, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { countLabel, formatBytes, formatCount } from '@/lib/format';
import type { UploadOutcome } from '@/lib/upload/outcome';
import { MiddleTruncateName } from './MiddleTruncateName';

const TONES = {
    success: {
        label: 'Uploaded',
        Icon: CheckCircle,
        badge: 'bg-green-500/10 text-green-500',
        text: 'text-green-500',
    },
    partial: {
        label: 'Partly uploaded',
        Icon: AlertCircle,
        badge: 'bg-amber-500/10 text-amber-500',
        text: 'text-amber-600',
    },
    failed: {
        label: 'Not uploaded',
        Icon: XCircle,
        badge: 'bg-destructive/10 text-destructive',
        text: 'text-destructive',
    },
} as const;

interface UploadOutcomeHeaderProps {
    outcome: UploadOutcome;
    /** Folders the upload was listed under; shown from two up. */
    folderCount: number;
    /** Puts the finished upload away, failed files included. */
    onDismiss: () => void;
}

/**
 * What a finished upload came to, at the head of its card (#607): the batch
 * it is now, how much of it went up, and the way to it. It takes the place of
 * the selection's title and batch form once nothing is left to send, so the
 * page stops reading as a selection still waiting to be uploaded.
 */
export function UploadOutcomeHeader({
    outcome,
    folderCount,
    onDismiss,
}: UploadOutcomeHeaderProps) {
    const { tone, uploadedCount, failedCount, uploadedBytes, batches } =
        outcome;
    const { label, Icon, badge, text } = TONES[tone];
    const [onlyBatch] = batches.length === 1 ? batches : [];
    const hasFailures = failedCount > 0;

    return (
        <div
            data-testid="upload-outcome"
            data-tone={tone}
            className="mb-4 flex animate-in flex-col gap-4 duration-300 fade-in-0 slide-in-from-bottom-1 sm:flex-row sm:items-center"
        >
            <div
                className={cn(
                    'flex size-12 shrink-0 items-center justify-center rounded-full',
                    badge
                )}
            >
                <Icon className="size-6" />
            </div>
            <div className="min-w-0 flex-1">
                <OutcomeTitle
                    label={label}
                    labelClassName={text}
                    batchName={onlyBatch?.name}
                    batchCount={batches.length}
                />
                <p className="text-sm text-muted-foreground tabular-nums">
                    {hasFailures
                        ? `${formatCount(uploadedCount)} of ${countLabel(uploadedCount + failedCount, 'file')}`
                        : countLabel(uploadedCount, 'file')}
                    {uploadedCount > 0 && ` · ${formatBytes(uploadedBytes)}`}
                    {folderCount >= 2 &&
                        ` · ${countLabel(folderCount, 'folder')}`}
                </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
                {uploadedCount > 0 && (
                    <Button
                        // With failures the next step is the retry below,
                        // not the library.
                        variant={hasFailures ? 'outline' : 'default'}
                        render={
                            <Link
                                href={
                                    onlyBatch
                                        ? `/dashboard/files?batch=${encodeURIComponent(onlyBatch.batchId)}`
                                        : '/dashboard/files'
                                }
                            />
                        }
                    >
                        {onlyBatch ? 'View batch' : 'View files'}
                    </Button>
                )}
                <Button
                    variant={hasFailures ? 'ghost' : 'outline'}
                    onClick={onDismiss}
                >
                    {hasFailures ? 'Dismiss' : 'Upload more'}
                </Button>
            </div>
        </div>
    );
}

interface OutcomeTitleProps {
    label: string;
    labelClassName: string;
    batchName: string | undefined;
    batchCount: number;
}

// The batch is the title when there is one to name, with the verdict above
// it; otherwise the verdict is all there is to say.
function OutcomeTitle({
    label,
    labelClassName,
    batchName,
    batchCount,
}: OutcomeTitleProps) {
    const title =
        batchCount > 1 ? countLabel(batchCount, 'batch', 'batches') : batchName;
    if (!title) {
        return <h3 className="text-lg font-semibold">{label}</h3>;
    }
    return (
        <>
            <p className={cn('text-sm font-medium', labelClassName)}>{label}</p>
            <h3 className="text-lg font-semibold">
                {batchCount > 1 ? title : <MiddleTruncateName name={title} />}
            </h3>
        </>
    );
}

/** The outcome as one sentence, for the page's live region to announce. */
export function describeOutcome(outcome: UploadOutcome): string {
    const { uploadedCount, failedCount } = outcome;
    return failedCount === 0
        ? `Upload finished. ${countLabel(uploadedCount, 'file')} uploaded.`
        : `Upload finished. ${formatCount(uploadedCount)} of ${countLabel(uploadedCount + failedCount, 'file')} uploaded, ${formatCount(failedCount)} failed.`;
}
