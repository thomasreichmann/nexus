import { UploadHttpError, type xhrPut } from '@/lib/http/xhr';
import { vaultKey, type VaultIdentity } from './duplicates';
import type { PickedFile } from './fileSystemAccess';
import type { UploadApi, UploadStoreApi } from './queue';

/**
 * A stand-in for everything the upload queue talks to outside the tab, for
 * working on the upload page without uploading anything (#607): server calls
 * answer from memory, transfers are timers that report progress at a chosen
 * speed and fail at a chosen rate, and the files are sizes with no bytes
 * behind them. The queue itself is the real one, so the page shows what a
 * real upload of that shape would.
 *
 * Local development only, and a whole session at a time: a tab is either
 * simulated or real from its first upload call to its last, so no real row
 * can ever be "uploaded" by a timer.
 */

/**
 * Raw `process.env` so the bundler inlines it in browser code. The Vercel
 * check keeps a deployment out even if it were built in development mode.
 */
export const IS_UPLOAD_SIMULATION_AVAILABLE =
    process.env.NODE_ENV === 'development' &&
    !process.env.NEXT_PUBLIC_VERCEL_ENV;

// Per tab, and gone when the tab closes: a forgotten toggle can't follow the
// developer into their next session.
const SIMULATION_FLAG_KEY = 'nexus:upload-simulation';

/** Whether this tab's upload session is the simulated one. */
export function isUploadSimulationOn(): boolean {
    if (!IS_UPLOAD_SIMULATION_AVAILABLE || typeof window === 'undefined') {
        return false;
    }
    return window.sessionStorage.getItem(SIMULATION_FLAG_KEY) === '1';
}

/**
 * Switches the tab between the real and the simulated session. Reloads,
 * because the session is built once per tab and holds its rows.
 */
export function setUploadSimulationOn(isOn: boolean): void {
    if (!IS_UPLOAD_SIMULATION_AVAILABLE) return;
    if (isOn) window.sessionStorage.setItem(SIMULATION_FLAG_KEY, '1');
    else window.sessionStorage.removeItem(SIMULATION_FLAG_KEY);
    window.location.reload();
}

export interface SimulationSettings {
    /** Throughput of the whole wave, shared by the transfers in flight. */
    bytesPerSecond: number;
    /** Chance that any one transfer fails partway, 0 to 1. */
    failureRate: number;
}

const MB = 1024 * 1024;
const GB = 1024 * MB;

// Read at every tick, so a change takes effect on transfers already running.
const settings: SimulationSettings = {
    bytesPerSecond: 100 * MB,
    failureRate: 0,
};

export function getSimulationSettings(): SimulationSettings {
    return { ...settings };
}

export function setSimulationSettings(
    changes: Partial<SimulationSettings>
): void {
    Object.assign(settings, changes);
}

const SIMULATED_CHUNK_SIZE = 25 * MB;
// A server round trip. Short, so a thousand small files aren't paced by it.
const API_LATENCY_MS = 30;
const TICK_MS = 100;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The server procedures, answered from memory after a short delay. */
export function createSimulatedUploadApi(): UploadApi {
    const partUrl = (uploadId: string, partNumber: number) =>
        `simulated:${uploadId}:${partNumber}`;
    // The vault as this tab knows it: what the simulation has finished
    // uploading since the reload. Prefilling the same preset twice is how
    // the "already in your vault" path gets exercised.
    const started = new Map<string, VaultIdentity>();
    const vault = new Set<string>();
    const start = ({
        name,
        sizeBytes,
    }: {
        name: string;
        sizeBytes: number;
    }) => {
        const fileId = crypto.randomUUID();
        started.set(fileId, { name, size: sizeBytes });
        return fileId;
    };
    const uploaded = new Map<string, string>();
    const finish = (fileId: string) => {
        const identity = started.get(fileId);
        if (!identity) return;
        started.delete(fileId);
        uploaded.set(fileId, vaultKey(identity));
        vault.add(vaultKey(identity));
    };

    return {
        async upload(input) {
            await wait(API_LATENCY_MS);
            const fileId = start(input);
            return { fileId, uploadUrl: `simulated:${fileId}` };
        },
        async confirmUpload({ fileId }) {
            await wait(API_LATENCY_MS);
            finish(fileId);
        },
        abandonUpload() {},
        async multipartInit(input) {
            await wait(API_LATENCY_MS);
            const uploadId = crypto.randomUUID();
            const partCount = Math.ceil(input.sizeBytes / SIMULATED_CHUNK_SIZE);
            return {
                fileId: start(input),
                uploadId,
                chunkSize: SIMULATED_CHUNK_SIZE,
                partUrls: Array.from({ length: partCount }, (_, index) =>
                    partUrl(uploadId, index + 1)
                ),
            };
        },
        // The queue merges this into the parts the row already records, so
        // a resumed file carries on from there with nothing listed here.
        async multipartListParts() {
            await wait(API_LATENCY_MS);
            return { parts: [] };
        },
        async multipartSignParts({ uploadId, partNumbers }) {
            await wait(API_LATENCY_MS);
            return {
                parts: partNumbers.map((partNumber) => ({
                    partNumber,
                    url: partUrl(uploadId, partNumber),
                })),
            };
        },
        async multipartComplete({ fileId }) {
            await wait(API_LATENCY_MS);
            finish(fileId);
        },
        multipartAbort() {},
        async createBatch() {
            await wait(API_LATENCY_MS);
            return { batchId: crypto.randomUUID() };
        },
        async extendBatch() {
            await wait(API_LATENCY_MS);
        },
        shrinkBatch() {},
        async deleteFiles({ ids }) {
            await wait(API_LATENCY_MS);
            for (const fileId of ids) {
                const key = uploaded.get(fileId);
                if (key) vault.delete(key);
                uploaded.delete(fileId);
            }
        },
        async findDuplicates({ files }) {
            await wait(API_LATENCY_MS);
            return files.filter((file) => vault.has(vaultKey(file)));
        },
    };
}

/** Resume records that live nowhere: a reload starts the simulation clean. */
export function createSimulatedUploadStore(): UploadStoreApi {
    return {
        async putUpload() {},
        async addCompletedPart() {},
        async deleteUpload() {},
        async listUploads() {
            return [];
        },
    };
}

/**
 * The browser→S3 PUT as a timer. Every transfer in flight gets an equal share
 * of the configured throughput, like connections sharing one uplink.
 */
export function createSimulatedPut(): typeof xhrPut {
    let inFlight = 0;

    return (_url, body, options) =>
        new Promise((resolve, reject) => {
            const total = body.size;
            // Decided up front: where in the file a doomed transfer dies.
            const failAt =
                Math.random() < settings.failureRate
                    ? Math.random() * total
                    : null;
            let loaded = 0;
            inFlight++;

            const stop = () => {
                clearInterval(timer);
                inFlight--;
            };
            const timer = setInterval(() => {
                const share = settings.bytesPerSecond / Math.max(inFlight, 1);
                loaded = Math.min(loaded + (share * TICK_MS) / 1000, total);
                if (failAt !== null && loaded >= failAt) {
                    stop();
                    reject(new UploadHttpError(500));
                    return;
                }
                options.onProgress?.(loaded, total);
                if (loaded >= total) {
                    stop();
                    resolve({ etag: `"simulated-${crypto.randomUUID()}"` });
                }
            }, TICK_MS);

            options.signal?.addEventListener(
                'abort',
                () => {
                    stop();
                    reject(new DOMException('Upload aborted', 'AbortError'));
                },
                { once: true }
            );
        });
}

/**
 * A File of any size with no bytes behind it. The queue only reads a file's
 * identity and slices it, and the simulated PUT only reads sizes, so this is
 * all either can tell apart from a real one. The type is left empty so the
 * preview tile never tries to decode it.
 */
export function createSimulatedFile(name: string, size: number): File {
    const file = new File([], name, { lastModified: 1 });
    const sliceOf = (start = 0, end = size) =>
        Object.defineProperty(new Blob([]), 'size', {
            value: Math.max(Math.min(end, size) - start, 0),
        });
    Object.defineProperty(file, 'size', { value: size });
    Object.defineProperty(file, 'slice', { value: sliceOf });
    return file;
}

/** A selection to prefill the queue with: a shoot folder and its subfolders. */
export interface SimulationPreset {
    id: string;
    label: string;
    rootFolder: string;
    folders: SimulatedFolder[];
}

interface SimulatedFolder {
    /** Path under the root folder; empty for files at the root itself. */
    path: string;
    fileCount: number;
    /** Each file's size is drawn evenly between the two. */
    minBytes: number;
    maxBytes: number;
    extension: string;
}

const photos = (path: string, fileCount: number): SimulatedFolder => ({
    path,
    fileCount,
    minBytes: 18 * MB,
    maxBytes: 46 * MB,
    extension: 'CR3',
});

export const SIMULATION_PRESETS: SimulationPreset[] = [
    {
        id: 'small',
        label: '12 files',
        rootFolder: 'Portraits',
        folders: [photos('', 12)],
    },
    {
        id: 'medium',
        label: '160 files, 3 folders',
        rootFolder: 'Costa Wedding',
        folders: [
            photos('104CANON', 90),
            photos('105CANON', 58),
            photos('Selects/RAW', 12),
        ],
    },
    {
        id: 'large',
        label: '1,200 files, 8 folders',
        rootFolder: 'Silva Wedding',
        folders: [
            photos('', 6),
            photos('100CANON', 310),
            photos('101CANON', 280),
            photos('102CANON', 240),
            photos('103CANON', 190),
            photos('Second shooter/100NIKON', 120),
            photos('Second shooter/101NIKON', 44),
            photos('Selects', 10),
        ],
    },
    {
        id: 'video',
        label: '20 files, large videos',
        rootFolder: 'Drone',
        folders: [
            photos('Stills', 14),
            {
                path: 'Footage',
                fileCount: 6,
                minBytes: 1.5 * GB,
                maxBytes: 6 * GB,
                extension: 'MOV',
            },
        ],
    },
];

/**
 * The files of a preset, as a folder pick would hand them to the queue. Each
 * call numbers its files on from `startAt`, so prefilling twice adds new
 * files rather than ones the queue already holds.
 */
export function buildSimulatedSelection(
    preset: SimulationPreset,
    startAt: number
): { picked: PickedFile[]; folderName: string } {
    const picked: PickedFile[] = [];
    let frame = startAt;
    for (const folder of preset.folders) {
        const folderPath = folder.path
            ? `${preset.rootFolder}/${folder.path}`
            : preset.rootFolder;
        for (let index = 0; index < folder.fileCount; index++) {
            frame++;
            const size = Math.round(
                folder.minBytes +
                    Math.random() * (folder.maxBytes - folder.minBytes)
            );
            const name = `IMG_${String(frame).padStart(5, '0')}.${folder.extension}`;
            picked.push({ file: createSimulatedFile(name, size), folderPath });
        }
    }
    return { picked, folderName: preset.rootFolder };
}
