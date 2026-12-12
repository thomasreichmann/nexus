'use client';

import type React from 'react';
import { memo, useState, useCallback, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import {
    Upload,
    X,
    Files,
    Folder,
    FolderOpen,
    ChevronRight,
    CheckCircle,
    RotateCcw,
    PauseCircle,
    History,
    Play,
    CopyCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/cn';
import { countLabel, formatBytes, formatCount } from '@/lib/format';
import { captureEvent } from '@/lib/posthog/client';
import { PostHogEvent } from '@/lib/posthog/events';
import { useTRPC } from '@/lib/trpc/client';
import { canCancelInFlight } from '@/lib/upload/activity';
import { summarizeCappedSelection } from '@/lib/upload/cappedSelection';
import {
    isDirectoryPickerSupported,
    isFileSystemAccessSupported,
    pickFilesWithHandles,
    pickFolderWithHandles,
    pickedFilesFromDataTransfer,
    pickedFilesFromDirectoryInput,
    type PickedFileBatch,
} from '@/lib/upload/fileSystemAccess';
import { MAX_CONCURRENT_FILES, MAX_FILES_PER_DROP } from '@/lib/upload/limits';
import { summarizeOutcome } from '@/lib/upload/outcome';
import { summarizeWave } from '@/lib/upload/parts';
import { preflightQuota } from '@/lib/upload/preflight';
import {
    buildQueueItems,
    LOOSE_GROUP_KEY,
    type QueueGroup,
} from '@/lib/upload/queueGroups';
import { describeTimeLeft } from '@/lib/upload/rate';
import { IS_UPLOAD_SIMULATION_AVAILABLE } from '@/lib/upload/simulation';
import { CancelUploadDialog } from './CancelUploadDialog';
import { CancelWaveDialog } from './CancelWaveDialog';
import { CappedSelectionDialog } from './CappedSelectionDialog';
import { useHasTargetBatch } from './files-library/BatchPicker';
import { MiddleTruncateName } from './MiddleTruncateName';
import { UploadActivity } from './UploadActivity';
import { UploadBatchSummary } from './UploadBatchSummary';
import { describeOutcome, UploadOutcomeHeader } from './UploadOutcomeHeader';
import { UploadPreviewTile } from './UploadPreviewTile';
import { UploadSimulationPanel } from './UploadSimulationPanel';
import { useUpload, useWaveEstimate, type UploadFile } from './useUpload';

/**
 * Which gesture produced a batch. Carried on `drop_capped` so a folder picked
 * by misclick and one dragged in stay tellable apart when reading the event.
 * `file-picker` can't actually trip the cap (a multi-file pick has no walk);
 * it's here so every gesture goes through the one seam with one signature.
 */
type IngestSource = 'drop' | 'file-picker' | 'folder-picker' | 'folder-input';

interface CappedBatch {
    batch: PickedFileBatch;
    source: IngestSource;
}

export function UploadZone() {
    const {
        files,
        isUploading,
        addFiles,
        removeFile,
        clearFiles,
        startUpload,
        cancelFile,
        cancelUpload,
        clearFinished,
        retryFile,
        resumeWithHandle,
        resumeAllWithHandles,
        uploadAnyway,
        uploadAllAnyway,
    } = useUpload();

    const [isDragOver, setIsDragOver] = useState(false);
    // Row awaiting cancel confirmation — the destructive X (in-flight or
    // resumable rows) opens the dialog instead of dropping the row outright.
    const [cancelCandidateId, setCancelCandidateId] = useState<string | null>(
        null
    );
    const [isConfirmingCancel, setIsConfirmingCancel] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const folderInputRef = useRef<HTMLInputElement>(null);
    // A gesture that hit the walk cap waits here for the user's call (#402).
    const [cappedBatch, setCappedBatch] = useState<CappedBatch | null>(null);

    // The one queueing seam for every ingest gesture. Feedback lives here so
    // no path can regress into the silent ignore #388 was about: a capped walk
    // stops and asks, an empty folder says it had nothing.
    const addPickedBatch = useCallback(
        (batch: PickedFileBatch, source: IngestSource) => {
            const {
                files: picked,
                truncated,
                emptySelection,
                folderName,
            } = batch;
            if (truncated) {
                // Held, not queued: the cut lands mid-shoot and nothing says
                // which files fell past it, so a prefix is only worth having
                // if the user says so. First gesture wins the slot — a second
                // capped walk resolving before the dialog is answered must
                // not silently replace the one already waiting.
                setCappedBatch((pending) => pending ?? { batch, source });
                return;
            }
            if (picked.length === 0) {
                if (emptySelection)
                    toast.info('No files found in that folder.');
                return;
            }
            void addFiles(picked, folderName);
        },
        [addFiles]
    );

    const resolveCappedBatch = useCallback(
        (choice: 'add' | 'dismiss') => {
            if (!cappedBatch) return;
            const { batch, source } = cappedBatch;
            setCappedBatch(null);
            captureEvent(PostHogEvent.DropCapped, {
                source,
                choice,
                cap: MAX_FILES_PER_DROP,
                ...summarizeCappedSelection(batch.files),
            });
            if (choice === 'add') void addFiles(batch.files, batch.folderName);
        },
        [cappedBatch, addFiles]
    );

    const handleDrop = useCallback(
        (e: React.DragEvent) => {
            e.preventDefault();
            setIsDragOver(false);
            // The DataTransfer is read synchronously inside — its items are
            // only live during the event.
            void pickedFilesFromDataTransfer(e.dataTransfer).then((batch) =>
                addPickedBatch(batch, 'drop')
            );
        },
        [addPickedBatch]
    );

    // On Chromium the picker captures persistable handles for zero-touch resume;
    // elsewhere it falls through to the plain file input (the re-add path). Decided
    // at click time so there's no SSR/client mismatch and no render-time state.
    const handleBrowse = useCallback(() => {
        if (isFileSystemAccessSupported()) {
            void pickFilesWithHandles().then((batch) =>
                addPickedBatch(batch, 'file-picker')
            );
        } else {
            inputRef.current?.click();
        }
    }, [addPickedBatch]);

    // Folder flavor of the same split: native directory picker on Chromium,
    // hidden `webkitdirectory` input everywhere else.
    const handleBrowseFolder = useCallback(() => {
        if (isDirectoryPickerSupported()) {
            void pickFolderWithHandles().then((batch) =>
                addPickedBatch(batch, 'folder-picker')
            );
        } else {
            folderInputRef.current?.click();
        }
    }, [addPickedBatch]);

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOver(true);
    };

    const handleDragLeave = () => {
        setIsDragOver(false);
    };

    const trpc = useTRPC();
    // Cached by the sidebar's identical query most of the time; feeds the
    // quota pre-flight below.
    const { data: usage } = useQuery(trpc.storage.getUsage.queryOptions());

    // Asked at page load, not when the summary mounts, so the answer is
    // usually in before files are picked and the toggle doesn't pop in late.
    const hasTargetBatch = useHasTargetBatch();

    const pendingFiles = files.filter((f) => f.status === 'pending');
    const pausedCount = files.filter((f) => f.status === 'paused').length;
    // Both vault-check states (#401) sit outside `pendingFiles`, so the Upload
    // button, the quota pre-flight and the wave ignore them: `checking` until
    // the server answers, `duplicate` until the user says "upload anyway".
    const checkingCount = files.filter((f) => f.status === 'checking').length;
    const duplicateCount = files.filter((f) => f.status === 'duplicate').length;
    // The aggregate header's view of the wave — at 50+ rows the per-row bars
    // scroll out of sight, so the wave needs one bar that means something.
    // The header's pill reads the same summary (#399).
    const wave = summarizeWave(files, isUploading);
    const hasActiveWave = wave.isActive;
    // Rate and time left (#407), hidden until the wave has enough history.
    const estimate = useWaveEstimate(hasActiveWave);
    const { completedCount, errorCount } = wave;
    const attemptedCount = completedCount + errorCount;
    // The outcome line waits for a settled queue: nothing moving, nothing the
    // user still has to submit, nothing parked waiting for a reconnect.
    const showOutcome =
        !hasActiveWave &&
        pendingFiles.length === 0 &&
        checkingCount === 0 &&
        pausedCount === 0 &&
        attemptedCount > 0;
    // A settled upload is summed up at the head of its card, and the list
    // that got it there folds away behind a toggle (#607).
    const outcome = showOutcome ? summarizeOutcome(files) : null;
    const hasResumable = files.some((f) => f.status === 'resumable');
    const [listChoice, setListChoice] = useState<boolean | null>(null);
    // Each result starts folded again, whatever the last one was left at.
    if (!showOutcome && listChoice !== null) setListChoice(null);
    // An interrupted upload waiting in the list is not the result's to
    // hide: its row is where it gets resumed or cancelled.
    const isListShown = !outcome || (listChoice ?? hasResumable);
    // Paused counts: a wave parked by a connection drop can still be given
    // up on, and has no other way out.
    const canCancelWave = hasActiveWave || pausedCount > 0;
    // The upload finished under the open dialog: it has nothing left to ask,
    // and must not be waiting there when the next one starts.
    if (isConfirmingCancel && !canCancelWave) setIsConfirmingCancel(false);
    const quickResumable = files.filter(
        (f) => f.status === 'resumable' && f.isQuickResumable
    );
    // Only while the row is still in a guarded state: if it finishes (or
    // errors out) with the dialog open, the dialog auto-closes rather than
    // dropping a settled row under "progress will be thrown away" copy.
    const cancelCandidate =
        files.find(
            (f) =>
                f.id === cancelCandidateId &&
                (f.status === 'uploading' ||
                    f.status === 'paused' ||
                    f.status === 'resumable')
        ) ?? null;

    // Pre-flight quota: judge only the bytes the Upload button would submit.
    // Resumable rows are excluded — their landed parts are already counted in
    // `usedBytes`, so summing their full size would double-count.
    const pendingBytes = pendingFiles.reduce((acc, f) => acc + f.size, 0);
    const availableBytes = usage
        ? Math.max(usage.quotaBytes - usage.usedBytes, 0)
        : null;
    const preflight =
        usage && pendingFiles.length > 0
            ? preflightQuota({
                  pendingBytes,
                  usedBytes: usage.usedBytes,
                  quotaBytes: usage.quotaBytes,
              })
            : 'ok';

    // The queue list is contained and virtualized: page scroll must not grow
    // with the selection (#390), and neither may the DOM — reconciling 500
    // mounted rows is what melted this page. Overscan is generous so small
    // selections (a dozen rows) render fully.
    // Rows are the folder headers and, under the open ones, their files
    // (#607). Only the groups the user toggled are remembered; the rest
    // follow the size rule in `buildQueueItems`.
    const [collapseChoices, setCollapseChoices] = useState<
        ReadonlyMap<string, boolean>
    >(new Map());
    // Once anything is submitted the activity sections above the list say
    // what is uploading and what failed, so the list itself folds down to a
    // line of progress per folder.
    const hasWave = wave.fileCount > 0;
    const queueItems = buildQueueItems(files, collapseChoices, {
        isFoldedByDefault: hasWave,
    });
    const setGroupCollapsed = useCallback(
        (key: string, isCollapsed: boolean) =>
            setCollapseChoices((prev) => new Map(prev).set(key, isCollapsed)),
        []
    );
    // The header of the folder at the top of the window stays pinned there
    // while its files scroll, so a long folder never loses its name or its
    // fold control. It is the last header at or above the first visible row.
    const findPinnedHeaderIndex = (firstVisibleIndex: number) => {
        for (let index = firstVisibleIndex; index >= 0; index--) {
            if (queueItems[index]?.kind === 'group') return index;
        }
        return undefined;
    };
    const listScrollRef = useRef<HTMLDivElement>(null);
    const rowVirtualizer = useVirtualizer({
        count: queueItems.length,
        getScrollElement: () => listScrollRef.current,
        estimateSize: (index) => (queueItems[index].kind === 'group' ? 56 : 78),
        overscan: 12,
        // The pinned header has usually scrolled out of the rendered window,
        // so it is added back: nothing can pin a row that isn't mounted.
        rangeExtractor: (range) => {
            const indexes = defaultRangeExtractor(range);
            const pinned = findPinnedHeaderIndex(range.startIndex);
            return pinned === undefined || indexes.includes(pinned)
                ? indexes
                : [pinned, ...indexes];
        },
        getItemKey: (index) => {
            const item = queueItems[index];
            return item.kind === 'group'
                ? `group:${item.group.key}`
                : item.file.id;
        },
    });

    const pinnedHeaderIndex = findPinnedHeaderIndex(
        rowVirtualizer.range?.startIndex ?? 0
    );

    // With a selection on the page the drop card steps aside: it shrinks to
    // one row so the queue and its Upload button rise into view, and the
    // change itself says the pick landed (#607).
    const isCompact = files.length > 0;
    // The pinned bar exists for what it holds: a storage warning, Cancel,
    // Upload. A settled upload has none of them, and an empty bar would sit
    // under its result as a stray rule.
    const hasBar =
        preflight !== 'ok' || canCancelWave || pendingFiles.length > 0;

    return (
        <div className="space-y-6">
            {IS_UPLOAD_SIMULATION_AVAILABLE && (
                <UploadSimulationPanel
                    fileCount={files.length}
                    isUploading={isUploading}
                    addFiles={addFiles}
                />
            )}
            <Card
                className={cn(
                    'border-2 border-dashed transition-colors',
                    isDragOver
                        ? 'border-primary bg-primary/5'
                        : 'border-border',
                    isCompact && 'py-0'
                )}
            >
                <CardContent className="p-0">
                    <div
                        onDrop={handleDrop}
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        className={cn(
                            'flex',
                            isCompact
                                ? 'flex-wrap items-center gap-3 px-4 py-3'
                                : 'flex-col items-center justify-center px-6 py-16'
                        )}
                    >
                        <div
                            className={cn(
                                'flex shrink-0 items-center justify-center rounded-full bg-primary/10',
                                isCompact ? 'size-9' : 'mb-4 size-16'
                            )}
                        >
                            <Upload
                                className={cn(
                                    'text-primary',
                                    isCompact ? 'size-4' : 'size-8'
                                )}
                            />
                        </div>
                        <h3
                            className={
                                isCompact
                                    ? 'min-w-0 flex-1 text-sm font-medium'
                                    : 'mb-5 text-lg font-semibold'
                            }
                        >
                            {isCompact
                                ? 'Drop more files or folders'
                                : 'Drop files or folders here to upload'}
                        </h3>
                        {/* Always rendered (hidden) as the non-Chromium fallback
                            and the programmatic seam for tests; the picker path
                            below is what captures resumable handles. */}
                        <input
                            ref={inputRef}
                            type="file"
                            multiple
                            className="hidden"
                            data-testid="file-input"
                            onChange={(e) => {
                                const picked = Array.from(
                                    e.target.files ?? []
                                ).map((file) => ({ file }));
                                void addFiles(picked);
                                // Allow re-selecting the same file (e.g. to re-add
                                // an interrupted upload) to fire onChange again.
                                e.target.value = '';
                            }}
                        />
                        {/* The folder twin of the input above. `webkitdirectory`
                            isn't in React's prop types, hence the spread. */}
                        <input
                            ref={folderInputRef}
                            type="file"
                            className="hidden"
                            data-testid="folder-input"
                            {...{ webkitdirectory: '' }}
                            onChange={(e) => {
                                if (e.target.files) {
                                    addPickedBatch(
                                        pickedFilesFromDirectoryInput(
                                            e.target.files
                                        ),
                                        'folder-input'
                                    );
                                }
                                e.target.value = '';
                            }}
                        />
                        {/* Deliberately enabled mid-wave (drag-drop always
                            was): added files queue as pending and the Upload
                            button lets them join the running wave.
                            Two controls because no browser picker takes both
                            files and folders; the folder one leads since it
                            names the batch and can split by subfolder (#607).
                            Compact, both are demoted: Upload is the page's
                            primary action by then. */}
                        {isCompact ? (
                            <div className="flex items-center gap-2">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={handleBrowseFolder}
                                >
                                    <FolderOpen />
                                    Add folder
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={handleBrowse}
                                >
                                    Add files
                                </Button>
                            </div>
                        ) : (
                            <div className="flex flex-col items-center gap-1">
                                <Button onClick={handleBrowseFolder}>
                                    <FolderOpen />
                                    Choose folder
                                </Button>
                                <Button
                                    variant="link"
                                    size="sm"
                                    className="font-normal text-muted-foreground hover:text-foreground"
                                    onClick={handleBrowse}
                                >
                                    or choose individual files
                                </Button>
                            </div>
                        )}
                    </div>
                </CardContent>
            </Card>

            {files.length > 0 && (
                <Card
                    className={cn(
                        'animate-in duration-300 fade-in-0 slide-in-from-top-2',
                        // The card pads its content twice over down the
                        // sides that matter here: around a result that is a
                        // few lines tall, that left twice the space above
                        // and below as beside it.
                        outcome && 'py-0'
                    )}
                >
                    <CardContent className="p-6">
                        {/* Persistent, so the outcome is announced when it
                            arrives and not just painted. */}
                        <p aria-live="polite" className="sr-only">
                            {outcome && describeOutcome(outcome)}
                        </p>
                        {outcome ? (
                            <UploadOutcomeHeader
                                outcome={outcome}
                                folderCount={
                                    queueItems.filter(
                                        (item) =>
                                            item.kind === 'group' &&
                                            item.group.key !== LOOSE_GROUP_KEY
                                    ).length
                                }
                                onDismiss={clearFinished}
                            />
                        ) : (
                            <div className="mb-4 flex items-center justify-between">
                                <h3 className="font-semibold">
                                    Selected Files ({files.length})
                                </h3>
                                {!isUploading && (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={clearFiles}
                                    >
                                        Clear all
                                    </Button>
                                )}
                            </div>
                        )}
                        <UploadBatchSummary hasTargetBatch={hasTargetBatch} />
                        {hasActiveWave && (
                            <div className="mb-4 space-y-2 rounded-lg border border-border bg-muted/30 px-4 py-3">
                                <div className="flex items-center justify-between gap-3 text-sm">
                                    <p>
                                        <span className="text-muted-foreground">
                                            Uploading —{' '}
                                        </span>
                                        <span className="font-medium">
                                            {completedCount} of {wave.fileCount}{' '}
                                            files
                                        </span>
                                        {errorCount > 0 && (
                                            <span className="text-destructive">
                                                {' '}
                                                · {errorCount} failed
                                            </span>
                                        )}
                                    </p>
                                    <span className="font-medium tabular-nums">
                                        {wave.percent}%
                                    </span>
                                </div>
                                <Progress
                                    value={wave.percent}
                                    className="h-1.5"
                                />
                                {estimate && (
                                    <p className="text-xs text-muted-foreground tabular-nums">
                                        {formatBytes(estimate.bytesPerSecond)}
                                        /s ·{' '}
                                        {describeTimeLeft(estimate.secondsLeft)}
                                    </p>
                                )}
                            </div>
                        )}
                        {quickResumable.length > 0 && (
                            <QueueNoticeBar
                                tone="warning"
                                icon={
                                    <History className="h-4 w-4 shrink-0 text-amber-500" />
                                }
                                action={
                                    <Button
                                        size="sm"
                                        onClick={resumeAllWithHandles}
                                        disabled={isUploading}
                                    >
                                        <Play className="mr-2 h-4 w-4" />
                                        Resume all
                                    </Button>
                                }
                            >
                                <span className="font-medium">
                                    {quickResumable.length}
                                </span>{' '}
                                interrupted{' '}
                                {quickResumable.length === 1
                                    ? 'upload'
                                    : 'uploads'}{' '}
                                ready to resume — no re-selecting
                            </QueueNoticeBar>
                        )}
                        {duplicateCount > 0 && (
                            <QueueNoticeBar
                                tone="neutral"
                                icon={
                                    <CopyCheck className="h-4 w-4 shrink-0 text-muted-foreground" />
                                }
                                action={
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={uploadAllAnyway}
                                    >
                                        Upload all anyway
                                    </Button>
                                }
                            >
                                <span className="font-medium">
                                    {duplicateCount}
                                </span>{' '}
                                {duplicateCount === 1 ? 'file is' : 'files are'}{' '}
                                already in your vault — skipped
                            </QueueNoticeBar>
                        )}
                        {pausedCount > 0 && (
                            <QueueNoticeBar
                                tone="warning"
                                icon={
                                    <PauseCircle className="size-4 shrink-0 text-amber-500" />
                                }
                                action={null}
                            >
                                Connection lost.{' '}
                                <span className="font-medium">
                                    {formatCount(pausedCount)}
                                </span>{' '}
                                {pausedCount === 1
                                    ? 'upload is paused and resumes'
                                    : 'uploads are paused and resume'}{' '}
                                once you are back online
                            </QueueNoticeBar>
                        )}
                        <UploadActivity
                            files={files}
                            isActive={hasActiveWave}
                            slotCount={Math.min(
                                MAX_CONCURRENT_FILES,
                                wave.fileCount
                            )}
                            onCancel={setCancelCandidateId}
                            onRetry={retryFile}
                        />
                        {outcome ? (
                            <button
                                type="button"
                                aria-expanded={isListShown}
                                onClick={() => setListChoice(!isListShown)}
                                className={cn(
                                    '-mx-1 flex cursor-pointer items-center gap-1 rounded-md px-1 py-0.5 text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
                                    isListShown && 'mb-2'
                                )}
                            >
                                <ChevronRight
                                    className={cn(
                                        'size-4 transition-transform',
                                        isListShown && 'rotate-90'
                                    )}
                                />
                                {isListShown ? 'Hide files' : 'Show files'}
                            </button>
                        ) : (
                            hasWave && (
                                <h4 className="mb-2 text-sm font-medium text-muted-foreground">
                                    All files
                                </h4>
                            )
                        )}
                        {/* Contained scroll: the page must not grow with the
                            selection. Rows are absolutely positioned by the
                            virtualizer and measured (heights vary by status),
                            with pb-3 standing in for the old space-y-3. */}
                        {isListShown && (
                            <div
                                ref={listScrollRef}
                                data-testid="upload-queue"
                                className="max-h-[min(24rem,55dvh)] overflow-y-auto overscroll-contain"
                            >
                                <div
                                    className="relative"
                                    style={{
                                        height: rowVirtualizer.getTotalSize(),
                                    }}
                                >
                                    {rowVirtualizer
                                        .getVirtualItems()
                                        .map((virtualRow) => {
                                            const item =
                                                queueItems[virtualRow.index];
                                            if (item.kind === 'group') {
                                                const isPinned =
                                                    virtualRow.index ===
                                                    pinnedHeaderIndex;
                                                return (
                                                    <div
                                                        key={virtualRow.key}
                                                        ref={
                                                            rowVirtualizer.measureElement
                                                        }
                                                        data-index={
                                                            virtualRow.index
                                                        }
                                                        data-testid="upload-queue-group"
                                                        // Pinned, it leaves the
                                                        // virtualizer's absolute
                                                        // layout and sticks to
                                                        // the top instead. The
                                                        // card surface keeps the
                                                        // rows passing beneath
                                                        // from showing through.
                                                        className={cn(
                                                            'bg-card pb-3',
                                                            isPinned
                                                                ? 'sticky top-0 z-10'
                                                                : 'absolute inset-x-0 top-0'
                                                        )}
                                                        style={
                                                            isPinned
                                                                ? undefined
                                                                : {
                                                                      transform: `translateY(${virtualRow.start}px)`,
                                                                  }
                                                        }
                                                    >
                                                        <UploadQueueGroupHeader
                                                            group={item.group}
                                                            isCollapsed={
                                                                item.isCollapsed
                                                            }
                                                            hasProgress={
                                                                hasWave
                                                            }
                                                            onToggle={
                                                                setGroupCollapsed
                                                            }
                                                        />
                                                    </div>
                                                );
                                            }
                                            const file = item.file;
                                            return (
                                                <div
                                                    key={file.id}
                                                    ref={
                                                        rowVirtualizer.measureElement
                                                    }
                                                    data-index={
                                                        virtualRow.index
                                                    }
                                                    data-testid="upload-queue-row"
                                                    className="absolute inset-x-0 top-0 pb-3"
                                                    style={{
                                                        transform: `translateY(${virtualRow.start}px)`,
                                                    }}
                                                >
                                                    {/* Cancel is guarded, unlike
                                                        Remove: that X aborts the
                                                        S3 session and deletes the
                                                        resume record, so the row
                                                        opens the confirm dialog
                                                        instead (#389). */}
                                                    <UploadQueueRow
                                                        file={file}
                                                        isUploading={
                                                            isUploading
                                                        }
                                                        onRemove={removeFile}
                                                        onCancel={
                                                            setCancelCandidateId
                                                        }
                                                        onRetry={retryFile}
                                                        onResume={
                                                            resumeWithHandle
                                                        }
                                                        onUploadAnyway={
                                                            uploadAnyway
                                                        }
                                                    />
                                                </div>
                                            );
                                        })}
                                </div>
                            </div>
                        )}
                        {/* Pinned to the bottom of the scroll area while the
                            card runs past it: the summary and list above are
                            taller than a laptop window, and Upload must not
                            need a scroll to reach (#607). The negative
                            margins carry the card surface to its edges so
                            rows don't show through beside the bar, and the
                            negative `bottom` cancels the scroll area's p-6
                            (dashboard layout `main`), which sticky insets
                            are measured inside: at 0 the bar floats 24px up
                            and rows show beneath it. */}
                        {hasBar && (
                            <div className="sticky -bottom-6 z-10 -mx-6 mt-6 -mb-6 flex flex-col gap-4 border-t border-border bg-card px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
                                {preflight !== 'ok' && (
                                    <div>
                                        {preflight === 'blocked' && (
                                            <p className="text-sm text-destructive">
                                                Not enough storage — these files
                                                need {formatBytes(pendingBytes)}
                                                , but only{' '}
                                                {formatBytes(
                                                    availableBytes ?? 0
                                                )}{' '}
                                                is available.
                                            </p>
                                        )}
                                        {preflight === 'over-limit' && (
                                            <p className="text-sm text-amber-600">
                                                This upload will put you over
                                                your storage limit.
                                            </p>
                                        )}
                                        {preflight === 'near-limit' && (
                                            <p className="text-sm text-amber-600">
                                                This upload will use most of
                                                your remaining storage.
                                            </p>
                                        )}
                                    </div>
                                )}
                                <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
                                    {/* The one way to stop a wave: its files go
                                        by too fast to cancel one at a time
                                        (#607). */}
                                    {canCancelWave && (
                                        <Button
                                            variant="outline"
                                            onClick={() =>
                                                setIsConfirmingCancel(true)
                                            }
                                        >
                                            Cancel upload
                                        </Button>
                                    )}
                                    {pendingFiles.length > 0 ? (
                                        <Button
                                            onClick={startUpload}
                                            // Only past the soft cap, where the
                                            // server would reject the wave anyway;
                                            // over-limit selections inside the 5%
                                            // grace band still upload.
                                            disabled={preflight === 'blocked'}
                                        >
                                            <Upload className="mr-2 h-4 w-4" />
                                            Upload {pendingFiles.length}{' '}
                                            {pendingFiles.length === 1
                                                ? 'file'
                                                : 'files'}
                                        </Button>
                                    ) : null}
                                </div>
                            </div>
                        )}
                    </CardContent>
                </Card>
            )}
            <CancelUploadDialog
                open={cancelCandidate !== null}
                onOpenChange={(open) => {
                    if (!open) setCancelCandidateId(null);
                }}
                fileName={cancelCandidate?.name ?? null}
                onConfirm={() => {
                    if (cancelCandidate) cancelFile(cancelCandidate.id);
                    setCancelCandidateId(null);
                }}
            />
            <CancelWaveDialog
                open={isConfirmingCancel && canCancelWave}
                onOpenChange={setIsConfirmingCancel}
                remainingCount={wave.fileCount - completedCount}
                uploadedCount={completedCount}
                onConfirm={(keepUploaded) => {
                    cancelUpload({ keepUploaded });
                    setIsConfirmingCancel(false);
                }}
            />
            <CappedSelectionDialog
                open={cappedBatch !== null}
                onOpenChange={(open) => {
                    if (!open) resolveCappedBatch('dismiss');
                }}
                onConfirm={() => resolveCappedBatch('add')}
            />
        </div>
    );
}

interface UploadQueueRowProps {
    file: UploadFile;
    isUploading: boolean;
    onRemove: (id: string) => void;
    onCancel: (id: string) => void;
    onRetry: (id: string) => void;
    onResume: (id: string) => void;
    onUploadAnyway: (id: string) => void;
}

/**
 * One queue row, memoized: a progress tick re-renders only the row it moved.
 * That only holds because `useUpload` hands out identity-stable row objects
 * (unchanged rows project to the same reference) and stable callbacks — the
 * memo is the last link in that chain, not a local optimization.
 */
const UploadQueueRow = memo(function UploadQueueRow({
    file,
    isUploading,
    onRemove,
    onCancel,
    onRetry,
    onResume,
    onUploadAnyway,
}: UploadQueueRowProps) {
    return (
        <div className="flex items-center gap-3 rounded-lg border border-border p-3">
            <UploadPreviewTile blob={file.previewFile} status={file.status} />
            <div className="flex-1 min-w-0">
                <MiddleTruncateName name={file.name} className="font-medium" />
                <p className="text-sm text-muted-foreground">
                    {formatBytes(file.size)}
                </p>
                {(file.status === 'uploading' ||
                    file.status === 'paused' ||
                    file.status === 'resumable') && (
                    <Progress value={file.progress} className="mt-2 h-1" />
                )}
                {file.status === 'queued' && (
                    <p className="mt-1 text-xs text-muted-foreground">
                        Waiting to upload
                    </p>
                )}
                {file.status === 'paused' && (
                    <p className="mt-1 text-xs text-amber-600">
                        Paused — waiting for your connection
                    </p>
                )}
                {file.status === 'resumable' && (
                    <p className="mt-1 text-xs text-amber-600">
                        {file.isQuickResumable
                            ? 'Interrupted — resume in one click'
                            : 'Interrupted — re-add this file to resume'}
                    </p>
                )}
                {file.status === 'error' && file.error && (
                    <p className="mt-1 text-xs text-destructive">
                        {file.error}
                    </p>
                )}
                {file.status === 'checking' && (
                    <p className="mt-1 text-xs text-muted-foreground">
                        Checking your vault…
                    </p>
                )}
                {file.status === 'duplicate' && (
                    <p className="mt-1 text-xs text-muted-foreground">
                        Already in your vault — skipped
                    </p>
                )}
                {file.status === 'pending' && file.isDuplicate && (
                    <p className="mt-1 text-xs text-muted-foreground">
                        Already in your vault — uploading anyway
                    </p>
                )}
            </div>
            {file.status === 'duplicate' && (
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onUploadAnyway(file.id)}
                >
                    Upload anyway
                </Button>
            )}
            {/* Removable while queued too: the pool re-reads the row at start
                time, so a removed row is simply skipped. */}
            {(file.status === 'pending' ||
                file.status === 'queued' ||
                file.status === 'checking' ||
                file.status === 'duplicate') && (
                <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => onRemove(file.id)}
                >
                    <X className="h-4 w-4" />
                    <span className="sr-only">Remove</span>
                </Button>
            )}
            {file.status === 'resumable' && file.isQuickResumable && (
                <Button
                    size="sm"
                    onClick={() => onResume(file.id)}
                    disabled={isUploading}
                >
                    <Play className="mr-2 h-4 w-4" />
                    Resume
                </Button>
            )}
            {((file.status === 'uploading' && canCancelInFlight(file)) ||
                file.status === 'paused' ||
                file.status === 'resumable') && (
                <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => onCancel(file.id)}
                >
                    <X className="h-4 w-4" />
                    <span className="sr-only">Cancel upload</span>
                </Button>
            )}
            {file.status === 'error' && (
                <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => onRetry(file.id)}
                >
                    <RotateCcw className="h-4 w-4" />
                    <span className="sr-only">Retry upload</span>
                </Button>
            )}
            {file.status === 'complete' && (
                <span className="text-xs font-medium text-green-500">
                    Uploaded
                </span>
            )}
        </div>
    );
});

interface UploadQueueGroupHeaderProps {
    group: QueueGroup;
    isCollapsed: boolean;
    /** The queue has been submitted: the header doubles as a progress bar. */
    hasProgress: boolean;
    onToggle: (key: string, isCollapsed: boolean) => void;
}

/**
 * A folder of the selection: its path as dropped, how much it holds, and a
 * click to fold its files away. Carries the group's upload and failure
 * counts, so a folded folder still says how it is doing.
 */
function UploadQueueGroupHeader({
    group,
    isCollapsed,
    hasProgress,
    onToggle,
}: UploadQueueGroupHeaderProps) {
    const isLoose = group.key === LOOSE_GROUP_KEY;
    const isDone = group.completedCount === group.fileCount;
    const GroupIcon = isDone ? CheckCircle : isLoose ? Files : Folder;
    const sentPercent =
        group.totalBytes > 0 ? (group.sentBytes / group.totalBytes) * 100 : 0;
    return (
        <button
            type="button"
            aria-expanded={!isCollapsed}
            onClick={() => onToggle(group.key, !isCollapsed)}
            className="relative flex w-full cursor-pointer items-center gap-2 overflow-hidden rounded-lg bg-muted/50 px-3 py-2.5 text-left text-sm transition-colors outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
            <ChevronRight
                className={cn(
                    'size-4 shrink-0 text-muted-foreground transition-transform',
                    !isCollapsed && 'rotate-90'
                )}
            />
            <GroupIcon
                className={cn(
                    'size-4 shrink-0',
                    isDone ? 'text-green-500' : 'text-muted-foreground'
                )}
            />
            <span className="min-w-0 flex-1">
                {isLoose ? (
                    <span className="font-medium">Individual files</span>
                ) : (
                    <MiddleTruncateName
                        name={group.key}
                        className="font-medium"
                    />
                )}
            </span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
                {group.completedCount > 0
                    ? `${formatCount(group.completedCount)} of ${countLabel(group.fileCount, 'file')} uploaded`
                    : `${countLabel(group.fileCount, 'file')} · ${formatBytes(group.totalBytes)}`}
                {group.errorCount > 0 && (
                    <span className="text-destructive">
                        {' '}
                        · {formatCount(group.errorCount)} failed
                    </span>
                )}
            </span>
            {/* The header's bottom edge fills as the folder uploads, by
                bytes, so a folder of three long videos still moves. The
                count beside it is what says so in words. */}
            {hasProgress && !isDone && (
                <span
                    aria-hidden
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-primary/15"
                >
                    <span
                        className="block h-full bg-primary transition-[width] duration-300"
                        style={{ width: `${sentPercent}%` }}
                    />
                </span>
            )}
        </button>
    );
}

interface QueueNoticeBarProps {
    icon: React.ReactNode;
    // Amber for something the user should act on (interrupted work), the
    // neutral surface for something the queue handled on their behalf.
    tone: 'warning' | 'neutral';
    action: React.ReactNode;
    children: React.ReactNode;
}

/** One notice above the queue: icon, a count sentence, a bulk action. */
function QueueNoticeBar({ icon, tone, action, children }: QueueNoticeBarProps) {
    return (
        <div
            className={cn(
                'mb-4 flex items-center justify-between gap-3 rounded-lg border px-4 py-3',
                tone === 'warning'
                    ? 'border-amber-500/30 bg-amber-500/5'
                    : 'border-border bg-muted/30'
            )}
        >
            <div className="flex items-center gap-2 text-sm">
                {icon}
                <span>{children}</span>
            </div>
            {action}
        </div>
    );
}
