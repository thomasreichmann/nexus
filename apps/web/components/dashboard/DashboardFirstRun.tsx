import type { ReactNode } from 'react';
import Link from 'next/link';
import { FolderUp, RotateCw, Snowflake, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import type { LucideIcon } from 'lucide-react';

/**
 * The overview of an account with nothing in it yet (#606): one action, over
 * a faded outline of the dashboard it leads to.
 *
 * The outline is what keeps this a dashboard. Without it the page is an
 * upload prompt and nothing else, and reads as the upload page.
 */
export function DashboardFirstRun() {
    return (
        <div className="relative">
            <DashboardOutline />
            {/* On a phone the card is nearly as wide as the page, so it sits
                over the list and leaves the storage outline clear above it
                and a few rows showing below: centred, it covered both. A
                short phone has no room for the rows, and it sits at the
                bottom. */}
            <Card className="absolute inset-x-3 bottom-3 gap-0 max-md:[@media(min-height:800px)]:bottom-24 overflow-hidden py-0 shadow-2xl ring-1 ring-foreground/5 md:inset-x-auto md:top-1/2 md:bottom-auto md:left-1/2 md:w-[min(32.5rem,calc(100%-2rem))] md:-translate-1/2">
                <div className="relative isolate flex flex-col items-center overflow-hidden px-6 pt-10 pb-7 text-center">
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
                <ol className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t px-5 py-4 text-[13px] text-muted-foreground md:flex-nowrap md:gap-0 md:py-3.5">
                    {STEPS.map(({ label, Icon }, index) => (
                        <li key={label} className="flex items-center gap-2">
                            {index > 0 && (
                                <span
                                    aria-hidden="true"
                                    className="mr-2 ml-4 hidden h-px w-7 bg-foreground/20 md:block"
                                />
                            )}
                            <Icon className="size-3.5" />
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
            // Below md it is cut to what is left of the screen (10rem is the
            // app header, the greeting and the page's padding), so an empty
            // account never scrolls through blank shapes. The floor keeps
            // room for the prompt on a phone held sideways.
            className="pointer-events-none flex flex-col gap-4 opacity-70 mask-[linear-gradient(#000_55%,rgb(0_0_0/0.2))] select-none max-md:max-h-[max(26rem,calc(100dvh-10rem))] max-md:overflow-hidden md:gap-6"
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
                    <div className="mt-3">
                        {Array.from({ length: OUTLINE_ROWS }).map((_, i) => (
                            <div
                                key={i}
                                // More rows on a phone, enough to run off
                                // the bottom of the screen under the prompt.
                                // Each row carries the rule above it, so a
                                // hidden row takes its rule with it: divide-y
                                // would leave one under the last row showing.
                                className={cn(
                                    'grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 py-3.5 lg:grid-cols-[auto_minmax(0,1fr)_8rem_6rem]',
                                    i > 0 && 'border-t',
                                    i >= OUTLINE_ROWS_FROM_MD && 'md:hidden'
                                )}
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

const OUTLINE_ROWS = 6;
const OUTLINE_ROWS_FROM_MD = 4;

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
