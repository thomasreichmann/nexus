'use client';

import { useState } from 'react';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogDescription,
    AlertDialogPopup,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { formatCount } from '@/lib/format';

interface CancelWaveDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Submitted files that have not uploaded: what the cancel gives up on. */
    remainingCount: number;
    /** Files of this upload already in the vault. */
    uploadedCount: number;
    /** `keepUploaded`: leave those files in the vault rather than delete them. */
    onConfirm: (keepUploaded: boolean) => void;
}

/**
 * Confirmation for cancelling the whole upload (#607). Cancelling undoes it:
 * the files that already uploaded are deleted too, unless the user ticks to
 * keep them, and the dialog says which of the two the click will do.
 *
 * The upload keeps running underneath, so both counts are live. Each sits in
 * a column of its own, apart from the words: inside a sentence, a count
 * gaining or losing a digit reflowed the whole dialog.
 */
export function CancelWaveDialog({
    open,
    onOpenChange,
    remainingCount,
    uploadedCount,
    onConfirm,
}: CancelWaveDialogProps) {
    // Held at their last open values while the dialog fades out: confirming
    // empties the wave, and the counts would otherwise drop to 0 on the way.
    const [shown, setShown] = useState({ remainingCount, uploadedCount });
    if (
        open &&
        (shown.remainingCount !== remainingCount ||
            shown.uploadedCount !== uploadedCount)
    ) {
        setShown({ remainingCount, uploadedCount });
    }

    // Asked afresh each time: a tick left over from a dialog the user backed
    // out of must not decide the next cancel.
    const [keepUploaded, setKeepUploaded] = useState(false);
    const [wasOpen, setWasOpen] = useState(open);
    if (open !== wasOpen) {
        setWasOpen(open);
        if (open) setKeepUploaded(false);
    }

    return (
        <AlertDialog open={open} onOpenChange={onOpenChange}>
            <AlertDialogPopup>
                <AlertDialogTitle>Cancel the upload?</AlertDialogTitle>
                <AlertDialogDescription
                    render={<dl />}
                    className="divide-y divide-border rounded-lg border border-border bg-muted/50 px-3"
                >
                    <CountRow
                        label="Will not be uploaded"
                        count={shown.remainingCount}
                    />
                    <CountRow
                        label={
                            keepUploaded
                                ? 'Already uploaded, stay in your vault'
                                : 'Already uploaded, removed from your vault'
                        }
                        count={shown.uploadedCount}
                    />
                </AlertDialogDescription>
                <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
                    <Checkbox
                        aria-label="Keep the files already uploaded"
                        checked={keepUploaded}
                        onCheckedChange={setKeepUploaded}
                    />
                    Keep the files already uploaded
                </label>
                <div className="flex justify-end gap-2">
                    <AlertDialogCancel>Keep uploading</AlertDialogCancel>
                    <AlertDialogAction onClick={() => onConfirm(keepUploaded)}>
                        Cancel upload
                    </AlertDialogAction>
                </div>
            </AlertDialogPopup>
        </AlertDialog>
    );
}

interface CountRowProps {
    label: string;
    count: number;
}

function CountRow({ label, count }: CountRowProps) {
    return (
        <div className="flex items-center justify-between gap-4 py-2.5">
            <dt>{label}</dt>
            {/* Wide enough for the drop cap's five digits and its comma, so
                the label never moves as the count does. */}
            <dd className="w-16 shrink-0 text-right font-medium text-foreground tabular-nums">
                {formatCount(count)}
            </dd>
        </div>
    );
}
