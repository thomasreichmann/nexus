'use client';

import type React from 'react';
import { useState, useSyncExternalStore } from 'react';
import { FlaskConical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import type { PickedFile } from '@/lib/upload/fileSystemAccess';
import {
    buildSimulatedSelection,
    getSimulationSettings,
    isUploadSimulationOn,
    setSimulationSettings,
    setUploadSimulationOn,
    SIMULATION_PRESETS,
    type SimulationSettings,
} from '@/lib/upload/simulation';

const MB = 1024 * 1024;

const SPEEDS = [
    { label: '10 MB/s', bytesPerSecond: 10 * MB },
    { label: '100 MB/s', bytesPerSecond: 100 * MB },
    { label: '1 GB/s', bytesPerSecond: 1024 * MB },
];

const FAILURE_RATES = [
    { label: 'None', failureRate: 0 },
    { label: '5%', failureRate: 0.05 },
    { label: '25%', failureRate: 0.25 },
];

// The flag only changes through a reload, so there is nothing to listen to.
const subscribeToNothing = () => () => {};

interface UploadSimulationPanelProps {
    /** Files already in the queue, so a second prefill numbers on from them. */
    fileCount: number;
    isUploading: boolean;
    addFiles: (picked: PickedFile[], folderName?: string) => Promise<void>;
}

/**
 * The switch and controls for simulated uploads (`lib/upload/simulation.ts`).
 * Rendered in local development only; the caller gates on
 * `IS_UPLOAD_SIMULATION_AVAILABLE`.
 */
export function UploadSimulationPanel({
    fileCount,
    isUploading,
    addFiles,
}: UploadSimulationPanelProps) {
    // False on the server and the first client render: the flag lives in
    // sessionStorage, which the server can't see.
    const isOn = useSyncExternalStore(
        subscribeToNothing,
        isUploadSimulationOn,
        () => false
    );
    const [settings, setSettings] = useState<SimulationSettings>(
        getSimulationSettings
    );
    const changeSettings = (changes: Partial<SimulationSettings>) => {
        setSimulationSettings(changes);
        setSettings(getSimulationSettings());
    };

    return (
        <div
            className={cn(
                'rounded-lg border border-dashed px-4 py-3 text-sm',
                isOn
                    ? 'border-amber-500/50 bg-amber-500/5'
                    : 'border-border text-muted-foreground'
            )}
        >
            <div className="flex items-center gap-2">
                <FlaskConical
                    className={cn('size-4 shrink-0', isOn && 'text-amber-500')}
                />
                <p className="min-w-0 flex-1">
                    {isOn ? (
                        <>
                            <span className="font-medium">Simulation on.</span>{' '}
                            Nothing is uploaded.
                        </>
                    ) : (
                        'Simulate uploads (local development only)'
                    )}
                </p>
                <Button
                    variant="outline"
                    size="sm"
                    // The switch reloads the tab, which would drop a wave.
                    disabled={isUploading}
                    onClick={() => setUploadSimulationOn(!isOn)}
                >
                    {isOn ? 'Turn off' : 'Turn on'}
                </Button>
            </div>
            {isOn && (
                <div className="mt-3 grid gap-2 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-x-4">
                    <span className="text-muted-foreground">Prefill</span>
                    <div className="flex flex-wrap gap-1.5">
                        {SIMULATION_PRESETS.map((preset) => (
                            <Button
                                key={preset.id}
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                    const { picked, folderName } =
                                        buildSimulatedSelection(
                                            preset,
                                            fileCount
                                        );
                                    void addFiles(picked, folderName);
                                }}
                            >
                                {preset.label}
                            </Button>
                        ))}
                    </div>
                    <span className="text-muted-foreground">Speed</span>
                    <div className="flex flex-wrap gap-1.5">
                        {SPEEDS.map((speed) => (
                            <ChoiceButton
                                key={speed.label}
                                isChosen={
                                    settings.bytesPerSecond ===
                                    speed.bytesPerSecond
                                }
                                onChoose={() =>
                                    changeSettings({
                                        bytesPerSecond: speed.bytesPerSecond,
                                    })
                                }
                            >
                                {speed.label}
                            </ChoiceButton>
                        ))}
                    </div>
                    <span className="text-muted-foreground">Failures</span>
                    <div className="flex flex-wrap gap-1.5">
                        {FAILURE_RATES.map((rate) => (
                            <ChoiceButton
                                key={rate.label}
                                isChosen={
                                    settings.failureRate === rate.failureRate
                                }
                                onChoose={() =>
                                    changeSettings({
                                        failureRate: rate.failureRate,
                                    })
                                }
                            >
                                {rate.label}
                            </ChoiceButton>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

interface ChoiceButtonProps {
    isChosen: boolean;
    onChoose: () => void;
    children: React.ReactNode;
}

/** One option of a pick-one row. */
function ChoiceButton({ isChosen, onChoose, children }: ChoiceButtonProps) {
    return (
        <Button
            variant={isChosen ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={isChosen}
            onClick={onChoose}
        >
            {children}
        </Button>
    );
}
