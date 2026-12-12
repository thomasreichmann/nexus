import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UploadHttpError } from '@/lib/http/xhr';
import {
    buildSimulatedSelection,
    createSimulatedFile,
    createSimulatedPut,
    createSimulatedUploadApi,
    setSimulationSettings,
    SIMULATION_PRESETS,
} from './simulation';

const MB = 1024 * 1024;

beforeEach(() => {
    vi.useFakeTimers();
    setSimulationSettings({ bytesPerSecond: 10 * MB, failureRate: 0 });
});

afterEach(() => {
    vi.useRealTimers();
});

describe('createSimulatedFile', () => {
    it('reports the size asked for, and slices of it, with no bytes behind them', () => {
        const file = createSimulatedFile('IMG_0001.CR3', 60 * MB);

        expect(file.name).toBe('IMG_0001.CR3');
        expect(file.size).toBe(60 * MB);
        expect(file.slice(0, 25 * MB).size).toBe(25 * MB);
        // The last part is whatever is left, as with a real file.
        expect(file.slice(50 * MB, 75 * MB).size).toBe(10 * MB);
    });
});

describe('createSimulatedPut', () => {
    it('sends a file at the configured speed and resolves once it is all sent', async () => {
        const put = createSimulatedPut();
        const onProgress = vi.fn();
        const sent = put('simulated:1', createSimulatedFile('a', 20 * MB), {
            onProgress,
        });

        await vi.advanceTimersByTimeAsync(1_000);
        expect(onProgress).toHaveBeenLastCalledWith(10 * MB, 20 * MB);

        await vi.advanceTimersByTimeAsync(1_000);
        await expect(sent).resolves.toEqual({
            etag: expect.stringContaining('simulated'),
        });
    });

    it('splits the speed between the transfers in flight', async () => {
        const put = createSimulatedPut();
        const onProgress = vi.fn();
        void put('simulated:1', createSimulatedFile('a', 20 * MB), {
            onProgress,
        });
        void put('simulated:2', createSimulatedFile('b', 20 * MB), {});

        await vi.advanceTimersByTimeAsync(1_000);

        expect(onProgress).toHaveBeenLastCalledWith(5 * MB, 20 * MB);
    });

    it('fails every transfer at a failure rate of 1', async () => {
        setSimulationSettings({ failureRate: 1 });
        const put = createSimulatedPut();
        const sent = put('simulated:1', createSimulatedFile('a', 20 * MB), {});
        const failure = expect(sent).rejects.toBeInstanceOf(UploadHttpError);

        await vi.advanceTimersByTimeAsync(2_000);

        await failure;
    });

    it('stops with an abort error when the transfer is cancelled', async () => {
        const put = createSimulatedPut();
        const controller = new AbortController();
        const sent = put('simulated:1', createSimulatedFile('a', 20 * MB), {
            signal: controller.signal,
        });

        controller.abort();

        await expect(sent).rejects.toMatchObject({ name: 'AbortError' });
    });
});

describe('createSimulatedUploadApi', () => {
    it('finds a file in the vault once its upload is confirmed, and not before', async () => {
        const api = createSimulatedUploadApi();
        const identity = { name: 'IMG_00001.CR3', size: 30 * MB };
        const lookup = async () => {
            const found = api.findDuplicates({ files: [identity] });
            await vi.runAllTimersAsync();
            return found;
        };
        const starting = api.upload({
            name: identity.name,
            sizeBytes: identity.size,
        });
        await vi.runAllTimersAsync();
        const { fileId } = await starting;
        expect(await lookup()).toEqual([]);

        const confirming = api.confirmUpload({ fileId });
        await vi.runAllTimersAsync();
        await confirming;

        expect(await lookup()).toEqual([identity]);
    });
});

describe('buildSimulatedSelection', () => {
    it('lays a preset out as files in its folders, numbered on from where the queue ends', () => {
        const preset = SIMULATION_PRESETS.find((p) => p.id === 'medium')!;

        const { picked, folderName } = buildSimulatedSelection(preset, 40);

        expect(folderName).toBe('Costa Wedding');
        expect(picked).toHaveLength(160);
        expect(picked[0].file.name).toBe('IMG_00041.CR3');
        expect(new Set(picked.map((file) => file.folderPath))).toEqual(
            new Set([
                'Costa Wedding/104CANON',
                'Costa Wedding/105CANON',
                'Costa Wedding/Selects/RAW',
            ])
        );
    });
});
