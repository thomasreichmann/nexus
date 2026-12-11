'use client';

import { Info } from 'lucide-react';
import {
    Popover,
    PopoverContent,
    PopoverDescription,
    PopoverTitle,
    PopoverTrigger,
} from '@/components/ui/popover';

/**
 * The one fact about archival storage worth knowing before an upload, kept
 * off the page until asked for (#607). Opens on click as well as hover: a
 * hover-only tooltip never opens on touch.
 */
export function ArchivalStorageHint() {
    return (
        <Popover>
            <PopoverTrigger
                openOnHover
                delay={150}
                aria-label="About archival storage"
                className="inline-flex size-6 items-center justify-center rounded-full align-middle text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 data-popup-open:text-foreground"
            >
                <Info className="size-4" />
            </PopoverTrigger>
            <PopoverContent align="start" className="space-y-1">
                <PopoverTitle>Archival storage</PopoverTitle>
                <PopoverDescription>
                    Files are archived to deep storage. Getting them back takes
                    up to 48 hours.
                </PopoverDescription>
            </PopoverContent>
        </Popover>
    );
}
