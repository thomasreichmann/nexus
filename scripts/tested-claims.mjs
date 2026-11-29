/**
 * A dated "tested" claim has to say what was observed (#575). "(tested
 * <date>)" with no reference sat in five places for four days and was wrong:
 * the test behind it could not have failed, and nothing pointed at it, so
 * nobody could check. This doesn't judge the test. It only makes the claim
 * cite something inspectable: a `#<number>` reference or a URL in the same
 * sentence or parenthetical.
 *
 * Claims wrap across comment and Markdown lines, so each file is read as
 * prose: comment markers are stripped and lines rejoined before matching.
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { repoFiles } from './coverage/files.mjs';
import { root } from './coverage/shared.mjs';

const CLAIM = /\btested(?:\s+on)?[\s:]+\d{4}-\d{2}-\d{2}\b/gi;
const EVIDENCE = /#\d+\b|https?:\/\/\S/;
// Leading indentation plus a comment or quote marker: `#` (only before
// whitespace, so a wrapped `#572` survives), `//`, `/*`, `*`, `--`, `;`, `>`.
const LINE_PREFIX = /^\s*(?:(#+|\/\/+|\/\*+|\*+|--|;+|>+)(?=\s|$)\s*)?/;
// A Markdown list item or table row starts its own paragraph even with no
// blank line before it, so one bullet can't borrow the next one's reference.
const BLOCK_START = /^(?:[-+]\s|\d+[.)]\s|\|)/;

/**
 * Every claim in `text` that cites no evidence, as `{ line, claim }` with a
 * 1-based line number.
 */
export function findUncitedClaims(text) {
    const lines = text.split('\n').map((raw) => {
        const prefix = raw.match(LINE_PREFIX);
        return {
            style: commentStyle(prefix[1]),
            body: raw.slice(prefix[0].length),
        };
    });

    // Rejoin into prose. A blank line, a new list item, or a switch between
    // comment and code (or between comment styles) ends a paragraph: `\0`
    // marks it.
    let prose = '';
    const lineStarts = [];
    lines.forEach(({ style, body }, i) => {
        const isBreak =
            i > 0 &&
            (body.trim() === '' ||
                BLOCK_START.test(body) ||
                style !== lines[i - 1].style);
        if (i > 0) prose += isBreak ? '\0' : ' ';
        lineStarts.push(prose.length);
        prose += body;
    });

    const uncited = [];
    for (const match of prose.matchAll(CLAIM)) {
        const scopes = [sentenceAround(prose, match.index)];
        const paren = parentheticalAround(prose, match.index);
        if (paren) scopes.push(paren);
        if (scopes.some((scope) => EVIDENCE.test(scope))) continue;
        uncited.push({
            line: lineStarts.findLastIndex((s) => s <= match.index) + 1,
            claim: match[0].replace(/\s+/g, ' '),
        });
    }
    return uncited;
}

/** `/**` opens the block its ` * ` lines continue, so both are one style. */
function commentStyle(marker = '') {
    return marker.startsWith('/*') ? '*' : marker.slice(0, 1);
}

function sentenceAround(prose, index) {
    let start = index;
    while (start > 0 && !endsSentence(prose, start - 1)) start--;
    let end = index;
    while (end < prose.length && !endsSentence(prose, end)) end++;
    return prose.slice(start, end + 1);
}

function endsSentence(prose, i) {
    if (prose[i] === '\0') return true;
    return /[.!?]/.test(prose[i]) && /[\s\0]/.test(prose[i + 1] ?? ' ');
}

/** The innermost `( … )` holding `index`, within its paragraph. */
function parentheticalAround(prose, index) {
    let open = -1;
    for (let i = index - 1, depth = 0; i >= 0 && prose[i] !== '\0'; i--) {
        if (prose[i] === ')') depth++;
        else if (prose[i] === '(' && depth-- === 0) {
            open = i;
            break;
        }
    }
    if (open === -1) return null;
    for (let i = index, depth = 0; i < prose.length && prose[i] !== '\0'; i++) {
        if (prose[i] === '(') depth++;
        else if (prose[i] === ')' && depth-- === 0)
            return prose.slice(open, i + 1);
    }
    return null;
}

/**
 * Scan `files` (default: every tracked, and untracked but not ignored, file)
 * under `base`. Returns `{ file, line, claim }` for each uncited claim.
 */
export function scanRepo(files = repoFiles(), base = root) {
    const found = [];
    for (const file of files) {
        const path = join(base, file);
        if (!statSync(path, { throwIfNoEntry: false })?.isFile()) continue;
        const text = readFileSync(path, 'utf8');
        if (text.includes('\0') || !/tested/i.test(text)) continue;
        for (const claim of findUncitedClaims(text))
            found.push({ file, ...claim });
    }
    return found;
}

/** The `pnpm check` failure block for `scanRepo()`'s findings. */
export function formatUncitedClaims(found) {
    return [
        'tested-claims FAILED — cite what you observed (a #<issue/PR> or a URL) in the same sentence or parenthetical, or write "inferred" if nobody watched it happen:',
        ...found.map((f) => `  ${f.file}:${f.line}  "${f.claim}"`),
        '',
        '',
    ].join('\n');
}

// `node scripts/tested-claims.mjs`: the scan on its own, for CI's `Checks`
// job, which runs turbo tasks directly instead of `pnpm check`.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const found = scanRepo();
    if (found.length > 0) {
        process.stdout.write(formatUncitedClaims(found));
        process.exitCode = 1;
    } else {
        console.log('tested-claims: every dated "tested" claim cites evidence');
    }
}
