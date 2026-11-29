import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { findUncitedClaims, scanRepo } from './tested-claims.mjs';

// Built at runtime so this file's own source holds no bare claim for
// `pnpm check` to flag.
const DATE = '2026-11-24';
const CLAIM = `tested ${DATE}`;

describe('findUncitedClaims', () => {
    it('flags a claim that cites nothing, with its line', () => {
        const text = `Intro line.\nVercel promotes it (${CLAIM}).\n`;
        assert.deepEqual(findUncitedClaims(text), [{ line: 2, claim: CLAIM }]);
    });

    it('flags a claim at the start of a line, in its own case', () => {
        const text = `# Intro.\n# Tested ${DATE} by hand.`;
        assert.deepEqual(findUncitedClaims(text), [
            { line: 2, claim: `Tested ${DATE}` },
        ]);
    });

    it('flags the "tested on <date>" wording', () => {
        assert.deepEqual(findUncitedClaims(`It works, tested on ${DATE}.`), [
            { line: 1, claim: `tested on ${DATE}` },
        ]);
    });

    it('flags a bare claim after a cited one', () => {
        const text = `It works (${CLAIM} on #572).\n\nIt works, ${CLAIM}.`;
        assert.deepEqual(findUncitedClaims(text), [{ line: 3, claim: CLAIM }]);
    });

    for (const [name, text] of [
        ['a #<number> in the parenthetical', `It works (${CLAIM} on #572).`],
        [
            'a URL in the parenthetical',
            `It works (${CLAIM}, https://x.io/r/1).`,
        ],
        [
            'a reference elsewhere in the sentence',
            `Per #12 it works (${CLAIM}).`,
        ],
        [
            'a reference in the parenthetical past a full stop',
            `It works (${CLAIM}. See #572.) Then more.`,
        ],
        [
            'a reference before a dot that ends no sentence',
            `Per #12 the v1.2 bundle works, ${CLAIM}.`,
        ],
        [
            'a reference before a nested parenthetical',
            `It works (on #572 (dev). Later, ${CLAIM}).`,
        ],
        [
            'a reference after a nested parenthetical',
            `It works (${CLAIM} (dev). See #572.)`,
        ],
    ]) {
        it(`accepts ${name}`, () => {
            assert.deepEqual(findUncitedClaims(text), []);
        });
    }

    for (const [name, text] of [
        ['in the next sentence', `It works (${CLAIM}). Fixed in #12.`],
        ['in the previous sentence', `Fixed in #12. It works, ${CLAIM}.`],
        ['ended by a question mark', `Fixed in #12? It works, ${CLAIM}.`],
        ['past a blank line', `It works, ${CLAIM}\n\n#12 is unrelated.`],
        ['before a blank line', `#12 is unrelated\n\nIt works, ${CLAIM}`],
        [
            'in a parenthetical past a blank line',
            `(See #12\n\nIt works, ${CLAIM}).`,
        ],
        [
            'in the next list item',
            `- Promotion works (${CLAIM})\n- Rollback: see #550`,
        ],
        [
            'in the code after a comment',
            `// It works, ${CLAIM}\nconst issue = '#12';`,
        ],
        ['that is a # with no number', `See the #intro heading, ${CLAIM}.`],
    ]) {
        it(`ignores a reference ${name}`, () => {
            const claimLine = text
                .split('\n')
                .findIndex((l) => l.includes(DATE));
            assert.deepEqual(findUncitedClaims(text), [
                { line: claimLine + 1, claim: CLAIM },
            ]);
        });
    }

    // Worded like the two claims that existed when the check landed (#575).
    it('accepts a YAML comment claim whose reference is on the same line', () => {
        const text = [
            "    # (#550's outage). Once a re-run lands the migration, Vercel promotes the",
            `    # staged deployment on its own (${CLAIM} on #572: live about a`,
            "    # minute after the re-run's job passed). A failed dev migration fails",
        ].join('\n');
        assert.deepEqual(findUncitedClaims(text), []);
    });

    it('accepts a Markdown claim whose date and reference wrap to the next line', () => {
        const text = [
            '3. Confirm the waiting web deployment went live. Vercel promotes a `STAGED`',
            '   deployment on its own once its check passes on the re-run (tested',
            `   ${DATE} on #572: live about a minute after the job passed). Find it`,
        ].join('\n');
        assert.deepEqual(findUncitedClaims(text), []);
    });

    for (const [marker, first, next] of [
        ['#', '    # ', '    # '],
        ['//', '// ', '// '],
        ['/** … *', '/** ', ' * '],
        ['*', ' * ', ' * '],
        ['--', '-- ', '-- '],
        [';', '; ', '; '],
        ['>', '> ', '> '],
    ]) {
        it(`flags a bare claim whose date wraps onto the next ${marker} line`, () => {
            const text = `${first}It works, tested\n${next}${DATE} by hand.`;
            assert.deepEqual(findUncitedClaims(text), [
                { line: 1, claim: CLAIM },
            ]);
        });

        it(`reads a reference wrapped onto the next ${marker} line`, () => {
            const text = `${first}It works (${CLAIM} on\n${next}#572).`;
            assert.deepEqual(findUncitedClaims(text), []);
        });
    }

    it('reads a reference that starts a wrapped Markdown line', () => {
        const text = `It works (${CLAIM} on\n#572).`;
        assert.deepEqual(findUncitedClaims(text), []);
    });

    it('reads a reference on the previous comment line of the sentence', () => {
        const text = ` * Since #572 Vercel promotes the\n * deployment, ${CLAIM}.`;
        assert.deepEqual(findUncitedClaims(text), []);
    });
});

describe('scanRepo', () => {
    it('reports bare claims in text files by path, skipping binaries and missing files', () => {
        const base = mkdtempSync(join(tmpdir(), 'tested-claims-'));
        try {
            writeFileSync(
                join(base, 'notes.md'),
                `Intro.\nIt works, ${CLAIM}.\n`
            );
            writeFileSync(join(base, 'image.png'), `\0PNG ${CLAIM}`);
            const found = scanRepo(['notes.md', 'image.png', 'gone.md'], base);
            assert.deepEqual(found, [
                { file: 'notes.md', line: 2, claim: CLAIM },
            ]);
        } finally {
            rmSync(base, { recursive: true, force: true });
        }
    });
});
