import * as React from 'react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';

import { cn } from '@/lib/cn';
import { buttonVariants } from '@/components/ui/button';

/*
 * Shared with `alert-dialog.tsx`, so the two kinds of modal look the same.
 *
 * The backdrop runs for the popup's 200ms and both hold their last frame:
 * the modal unmounts when the popup's exit ends, and an exit that finishes
 * sooner, or lets go of its end state, snaps back to fully visible until
 * then. At the animation default (150ms, no fill) the backdrop dimmed the
 * page again for the last 50ms of every close (#607).
 */
const dialogBackdropClassName =
    'data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:fill-mode-forwards fixed inset-0 z-50 bg-black/50 duration-200';

const dialogPopupClassName =
    'bg-background data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-closed:fill-mode-forwards fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border p-6 shadow-lg duration-200 sm:max-w-lg';

/**
 * A modal the user opened to pick or type something: Escape and a click
 * outside both close it. For a question that must be answered (delete,
 * cancel an upload), use `AlertDialog`, which a click outside can't dismiss.
 */
function Dialog({ ...props }: DialogPrimitive.Root.Props) {
    return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogPopup({
    className,
    children,
    ...props
}: DialogPrimitive.Popup.Props) {
    return (
        <DialogPrimitive.Portal>
            <DialogPrimitive.Backdrop
                data-slot="dialog-backdrop"
                className={dialogBackdropClassName}
            />
            <DialogPrimitive.Popup
                data-slot="dialog-popup"
                className={cn(dialogPopupClassName, className)}
                {...props}
            >
                {children}
            </DialogPrimitive.Popup>
        </DialogPrimitive.Portal>
    );
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
    return (
        <DialogPrimitive.Title
            data-slot="dialog-title"
            className={cn('text-lg font-semibold', className)}
            {...props}
        />
    );
}

function DialogDescription({
    className,
    ...props
}: DialogPrimitive.Description.Props) {
    return (
        <DialogPrimitive.Description
            data-slot="dialog-description"
            className={cn('text-muted-foreground text-sm', className)}
            {...props}
        />
    );
}

function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
    return (
        <div
            data-slot="dialog-footer"
            className={cn('flex justify-end gap-2', className)}
            {...props}
        />
    );
}

function DialogCancel({ className, ...props }: DialogPrimitive.Close.Props) {
    return (
        <DialogPrimitive.Close
            data-slot="dialog-cancel"
            className={cn(buttonVariants({ variant: 'outline' }), className)}
            {...props}
        />
    );
}

export {
    Dialog,
    DialogPopup,
    DialogTitle,
    DialogDescription,
    DialogFooter,
    DialogCancel,
    dialogBackdropClassName,
    dialogPopupClassName,
};
