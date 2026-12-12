'use client';

import { useEffect, useMemo, useState } from 'react';
import {
    AlertCircle,
    CheckCircle,
    CopyCheck,
    FileIcon,
    History,
    Loader2,
    PauseCircle,
} from 'lucide-react';
import { getImagePreviewUrl } from '@/lib/upload/thumbnails';
import type { UploadStatus } from './useUpload';

// Formats the browser can decode natively — RAW files (NEF/CR3/ARW/…) carry
// an empty or opaque mime type and fall through to the plain icon tile; their
// real thumbnails arrive server-side after upload. TIFF is image/* but most
// browsers can't render it.
const DECODABLE_IMAGE_TYPE = /^image\/(?!tiff)/;

/**
 * The row's 10x10 leading tile. Browser-decodable files get a local blob
 * preview in the same fixed box (no reflow, no server round-trip); the
 * status icon keeps rendering on top of a scrim so state stays legible.
 * Rows restored after a reload have no bytes (blob null) and keep the
 * plain icon tile.
 */
export function UploadPreviewTile({
    blob,
    status,
}: {
    blob?: File | null;
    status: UploadStatus;
}) {
    const kind = !blob
        ? null
        : DECODABLE_IMAGE_TYPE.test(blob.type)
          ? ('image' as const)
          : blob.type.startsWith('video/')
            ? ('video' as const)
            : null;

    // Images render a tile-sized thumbnail (decoded once, cached per File in
    // lib/upload/thumbnails) — never the raw file, whose full-size decode is
    // what buried the page under a 50-photo selection (#390).
    const imageUrl = useImagePreviewUrl(blob && kind === 'image' ? blob : null);
    // Videos keep a per-mount object URL: metadata preload paints the first
    // frame without a retained decode, and virtualization bounds how many
    // <video> elements exist at once.
    const videoUrl = useMemo(
        () => (blob && kind === 'video' ? URL.createObjectURL(blob) : null),
        [blob, kind]
    );
    useEffect(() => {
        if (!videoUrl) return;
        return () => URL.revokeObjectURL(videoUrl);
    }, [videoUrl]);
    const previewUrl = imageUrl ?? videoUrl;

    // Pending, checking and queued rows keep a clean preview — the scrim +
    // icon only takes over once the row has a state worth signalling.
    const showStatusIcon =
        (status !== 'pending' &&
            status !== 'checking' &&
            status !== 'queued') ||
        !previewUrl;

    return (
        <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
            {previewUrl && kind === 'image' && (
                // Local blob URL — next/image has nothing to optimize here.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={previewUrl}
                    alt=""
                    draggable={false}
                    className="absolute inset-0 size-full object-cover"
                />
            )}
            {previewUrl && kind === 'video' && (
                // First frame as a still: metadata preload paints it, nothing
                // ever plays.
                <video
                    src={previewUrl}
                    muted
                    playsInline
                    preload="metadata"
                    className="absolute inset-0 size-full object-cover"
                />
            )}
            {showStatusIcon && (
                <>
                    {previewUrl && (
                        <div className="absolute inset-0 bg-black/45" />
                    )}
                    <span className="relative">
                        {status === 'complete' ? (
                            <CheckCircle className="h-5 w-5 text-green-500" />
                        ) : status === 'error' ? (
                            <AlertCircle className="h-5 w-5 text-destructive" />
                        ) : status === 'paused' ? (
                            <PauseCircle className="h-5 w-5 text-amber-500" />
                        ) : status === 'resumable' ? (
                            <History className="h-5 w-5 text-amber-500" />
                        ) : status === 'uploading' ? (
                            <Loader2 className="h-5 w-5 animate-spin text-primary" />
                        ) : status === 'duplicate' ? (
                            <CopyCheck className="h-5 w-5 text-muted-foreground" />
                        ) : (
                            <FileIcon className="h-5 w-5 text-muted-foreground" />
                        )}
                    </span>
                </>
            )}
        </div>
    );
}

/* Resolves a file's cached tile thumbnail. Starts null (the tile shows its
   icon) and stays null for files that can't be decoded. The resolved URL is
   stored with the blob it belongs to and matched on read, so a row whose blob
   changes can't flash the previous file's thumbnail. */
function useImagePreviewUrl(blob: File | null): string | null {
    const [preview, setPreview] = useState<{
        blob: File;
        url: string | null;
    } | null>(null);
    useEffect(() => {
        if (!blob) return;
        let isActive = true;
        void getImagePreviewUrl(blob).then((url) => {
            if (isActive) setPreview({ blob, url });
        });
        return () => {
            isActive = false;
        };
    }, [blob]);
    return blob && preview?.blob === blob ? preview.url : null;
}
