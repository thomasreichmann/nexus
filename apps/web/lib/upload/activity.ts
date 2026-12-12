import { MULTIPART_THRESHOLD } from './limits';

/**
 * Where each file in flight sits in the "Uploading now" rows (#607). A file
 * keeps its row for as long as it uploads and the next one takes the row a
 * finished file left, so four small files turning over every second read as
 * four steady rows rather than a list that reshuffles.
 *
 * Returns `previous` itself when nothing moved, so the caller can hold the
 * result in state without looping.
 */
export function assignSlots(
    previous: readonly (string | null)[],
    activeIds: readonly string[],
    slotCount: number
): readonly (string | null)[] {
    const active = new Set(activeIds);
    const seated = new Set<string>();
    const next: (string | null)[] = previous.map((id) => {
        if (id === null || !active.has(id)) return null;
        seated.add(id);
        return id;
    });
    while (next.length < slotCount) next.push(null);

    for (const id of activeIds) {
        if (seated.has(id)) continue;
        const free = next.indexOf(null);
        // More in flight than there are rows: grow rather than hide one.
        if (free === -1) next.push(id);
        else next[free] = id;
    }
    // Give back the rows an overflow added, once they empty.
    while (next.length > slotCount && next[next.length - 1] === null) {
        next.pop();
    }

    const isUnchanged =
        next.length === previous.length &&
        next.every((id, index) => id === previous[index]);
    return isUnchanged ? previous : next;
}

/**
 * Whether a file in flight offers its own Cancel (#607). Only one sent in
 * parts does: a photo goes up in a single request and is done before the
 * click and its confirmation can land, so its X was a button nobody could
 * use. Stopping those is what cancelling the whole upload is for.
 */
export function canCancelInFlight(file: { size: number }): boolean {
    return file.size >= MULTIPART_THRESHOLD;
}
