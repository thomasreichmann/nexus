import type { ReactNode } from 'react';
import Link from 'next/link';
import { FolderUp, RotateCw, Snowflake, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import type { LucideIcon } from 'lucide-react';

/**
 * The overview of an account with nothing in it yet (#606): one action, and
 * a faded outline of the dashboard it leads to.
 *
 * The outline is what keeps this a dashboard. Without it the page is an
 * upload prompt and nothing else, and reads as the upload page.
 *
 * From lg up the prompt floats over the outline. Below that the two are
 * stacked, prompt first: floating only works while the card is small against
 * the page. On a phone, or a tablet with the sidebar open, it is nearly as
 * wide, so it covered the outline it sat on and the two read as one cluttered
 * card.
 */
export function DashboardFirstRun() {
    return (
        // Below lg this fills what is left of the screen (the page makes
        // itself a full-height column for it), and the outline takes
        // whatever the prompt leaves.
        <div className="relative max-lg:flex max-lg:min-h-0 max-lg:flex-1 max-lg:flex-col max-lg:gap-4 md:max-lg:gap-6">
            <DashboardOutline />
            <Card className="gap-0 overflow-hidden py-0 max-lg:order-first max-lg:shrink-0 lg:absolute lg:top-1/2 lg:left-1/2 lg:w-[min(32.5rem,calc(100%-2rem))] lg:-translate-1/2 lg:shadow-2xl lg:ring-1 lg:ring-foreground/5">
                <div className="relative isolate flex flex-col items-center overflow-hidden px-6 pt-8 pb-6 text-center md:pt-10 md:pb-7">
                    <div
                        aria-hidden="true"
                        className="absolute inset-0 -z-10 bg-[radial-gradient(55%_85%_at_50%_0%,color-mix(in_oklab,var(--primary)_24%,transparent),transparent_72%)]"
                    />
                    <span className="flex size-14 items-center justify-center rounded-2xl border border-primary/40 bg-primary/15 text-primary dark:text-blue-400">
                        <FolderUp className="size-6.5" strokeWidth={1.75} />
                    </span>
                    <h2 className="mt-4 text-xl font-semibold tracking-tight">
                        Your vault is empty
                    </h2>
                    <Button
                        nativeButton={false}
                        render={<Link href="/dashboard/upload" />}
                        className="mt-5 h-11 w-full md:h-9 md:w-auto"
                    >
                        <Upload />
                        Upload files
                    </Button>
                </div>
                {/* The three steps stay one joined row at every width, so
                    they read as a sequence. Below lg that takes a column
                    each, the label under its icon; from lg, one line. */}
                <ol className="grid grid-cols-3 border-t px-3 py-4 text-[13px] text-muted-foreground max-md:text-xs md:px-5 lg:flex lg:items-center lg:justify-center lg:py-3.5">
                    {STEPS.map(({ label, Icon }, index) => (
                        <li
                            key={label}
                            className="relative flex flex-col items-center gap-1.5 text-center max-lg:text-balance lg:flex-row lg:gap-2"
                        >
                            {index > 0 && (
                                <>
                                    <span
                                        aria-hidden="true"
                                        className="mr-2 ml-4 hidden h-px w-7 bg-foreground/20 lg:block"
                                    />
                                    {/* From the icon before to this one,
                                        clear of both. */}
                                    <span
                                        aria-hidden="true"
                                        className="absolute top-2 right-[calc(50%+1rem)] left-[calc(-50%+1rem)] h-px bg-foreground/20 lg:hidden"
                                    />
                                </>
                            )}
                            <Icon className="size-4 lg:size-3.5" />
                            {label}
                        </li>
                    ))}
                </ol>
            </Card>
        </div>
    );
}

/** What happens to a file here, in order. Labels, not sentences. */
const STEPS: { label: string; Icon: LucideIcon }[] = [
    { label: 'Upload', Icon: Upload },
    { label: 'Deep storage', Icon: Snowflake },
    { label: 'Restore within 48 hours', Icon: RotateCw },
];

/**
 * The overview's cards as blank shapes: where the storage figure, the
 * batches and the retrievals will be.
 *
 * Deliberately not `Skeleton`: that one pulses, which says "loading", and
 * nothing here is on its way.
 */
function DashboardOutline() {
    return (
        <div
            aria-hidden="true"
            // Below lg it is cut to the screen and fades out to nothing, so
            // an empty account never scrolls through blank shapes. The floor
            // keeps some of it on a phone held sideways, where it scrolls.
            className="pointer-events-none flex flex-col gap-4 opacity-70 mask-[linear-gradient(#000_55%,rgb(0_0_0/0.2))] select-none max-lg:min-h-40 max-lg:flex-1 max-lg:overflow-hidden max-lg:mask-[linear-gradient(#000_15%,transparent)] md:gap-6"
        >
            <OutlineCard className="p-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                        <Bar className="w-14" />
                        <Bar className="mt-3 h-7 w-44 rounded-lg" />
                    </div>
                    <Bar className="w-36" />
                </div>
                <Bar className="mt-5 h-2" />
                <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2.5 sm:flex">
                    <Bar className="w-24" />
                    <Bar className="w-20" />
                    <Bar className="w-28" />
                    <Bar className="w-16" />
                </div>
            </OutlineCard>
            <div className="flex gap-6">
                <OutlineCard className="min-w-0 flex-1 px-6 py-5">
                    <div className="flex items-center justify-between">
                        <Bar className="h-3.5 w-32" />
                        <Bar className="h-8 w-18 rounded-md" />
                    </div>
                    <div className="mt-3 divide-y">
                        {Array.from({ length: OUTLINE_ROWS }).map((_, i) => (
                            <div
                                key={i}
                                className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 py-3.5 lg:grid-cols-[auto_minmax(0,1fr)_8rem_6rem]"
                            >
                                <Bar className="size-10 rounded-md" />
                                <div>
                                    <Bar className="w-40 max-w-full" />
                                    <Bar className="mt-2.5 w-28" />
                                </div>
                                <Bar className="hidden w-18 lg:block" />
                                <Bar className="hidden w-20 justify-self-end lg:block" />
                            </div>
                        ))}
                    </div>
                </OutlineCard>
                <OutlineCard className="hidden w-80 shrink-0 px-6 py-5 lg:block">
                    <Bar className="h-3.5 w-28" />
                </OutlineCard>
            </div>
        </div>
    );
}

const OUTLINE_ROWS = 4;

interface OutlineProps {
    className?: string;
    children?: ReactNode;
}

function OutlineCard({ className, children }: OutlineProps) {
    return (
        <div className={cn('rounded-xl border bg-card', className)}>
            {children}
        </div>
    );
}

function Bar({ className }: OutlineProps) {
    return <div className={cn('h-2.5 rounded-full bg-muted', className)} />;
}
