import type { UploadFile } from './rows';

type OutcomeFile = Pick<
    UploadFile,
    'status' | 'size' | 'batchId' | 'batchName'
>;

/** A batch a finished upload put files in. */
export interface OutcomeBatch {
    batchId: string;
    /** Unknown for files resumed after a reload: only the id survives one. */
    name?: string;
}

/**
 * What a settled upload came to (#607), for the page to say so in one place:
 * how much went up, how much didn't, and which batch it is now.
 */
export interface UploadOutcome {
    /** `failed` when nothing uploaded at all, `partial` when some did. */
    tone: 'success' | 'partial' | 'failed';
    uploadedCount: number;
    failedCount: number;
    uploadedBytes: number;
    /** The batches the uploaded files went to, each once, first seen first. */
    batches: OutcomeBatch[];
}

/**
 * Describes the upload the queue's rows record. The caller decides when it
 * has settled; this only reads the rows that were sent, so a file waiting to
 * be resumed or skipped by the vault check has no part in it.
 */
export function summarizeOutcome(files: OutcomeFile[]): UploadOutcome {
    const batches = new Map<string, OutcomeBatch>();
    let uploadedCount = 0;
    let uploadedBytes = 0;
    let failedCount = 0;
    for (const file of files) {
        if (file.status === 'error') failedCount++;
        if (file.status !== 'complete') continue;
        uploadedCount++;
        uploadedBytes += file.size;
        if (file.batchId && !batches.has(file.batchId)) {
            batches.set(file.batchId, {
                batchId: file.batchId,
                name: file.batchName,
            });
        }
    }
    return {
        tone:
            failedCount === 0
                ? 'success'
                : uploadedCount === 0
                  ? 'failed'
                  : 'partial',
        uploadedCount,
        failedCount,
        uploadedBytes,
        batches: [...batches.values()],
    };
}
