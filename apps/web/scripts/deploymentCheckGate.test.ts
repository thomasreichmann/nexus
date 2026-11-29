import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findCheckForJob, readJobName } from './deploymentCheckGate';

const WORKFLOW = `name: Post-Merge

on:
    push:
        branches: [main]

jobs:
    # A comment between jobs
    migrate:
        name: Apply DB migrations (dev)
        services:
            migrate-prod:
                image: postgres
        runs-on: ubuntu-latest

    migrate-prod:
                # Comments don't set the indent of the job's keys
        needs: migrate
# and don't end the job, whatever their column
        environment:
            name: production
        steps:
            - name: Require the dev migration
              run: exit 0
        name: Apply DB migrations (prod)

    report:
        needs: [migrate, migrate-prod]
        name: Report
`;

describe('readJobName', () => {
    it("reads the job's own name, not a sibling's, a service's or a nested one", () => {
        expect(readJobName(WORKFLOW, 'migrate-prod')).toBe(
            'Apply DB migrations (prod)'
        );
    });

    it('reads the real post-merge.yml', () => {
        const workflow = readFileSync(
            join(
                __dirname,
                '..',
                '..',
                '..',
                '.github',
                'workflows',
                'post-merge.yml'
            ),
            'utf8'
        );

        expect(readJobName(workflow, 'migrate-prod')).not.toBe('');
    });

    it.each([
        ['single-quoted', "name: 'Apply (prod)'", 'Apply (prod)'],
        ['double-quoted', 'name: "Apply (prod)"', 'Apply (prod)'],
        ['commented', 'name: Apply (prod) # the gate', 'Apply (prod)'],
        ['escaped quote', "name: 'Thomas''s job'", "Thomas's job"],
    ])('unwraps a %s name', (_, nameLine, expected) => {
        const workflow = `jobs:\n    migrate-prod:\n        ${nameLine}\n`;

        expect(readJobName(workflow, 'migrate-prod')).toBe(expected);
    });

    it('throws when the job has no name of its own', () => {
        const workflow = `jobs:
    migrate-prod:
        steps:
            - name: A step
    next:
        name: Next job
`;

        expect(() => readJobName(workflow, 'migrate-prod')).toThrow(
            'has no `name:`'
        );
    });

    it('throws when the job id is missing', () => {
        expect(() => readJobName(WORKFLOW, 'deploy-prod')).toThrow(
            'no job with id `deploy-prod`'
        );
    });
});

describe('findCheckForJob', () => {
    const gate = {
        name: 'Prod gate',
        source: { externalCheckName: 'Apply DB migrations (prod)' },
    };

    it('matches on the GitHub check name, not the Vercel check name', () => {
        const checks = [
            { name: 'Apply DB migrations (prod)', source: {} },
            gate,
        ];

        expect(findCheckForJob(checks, 'Apply DB migrations (prod)')).toBe(
            gate
        );
    });

    it('finds nothing when the job was renamed', () => {
        expect(
            findCheckForJob([gate], 'Apply DB migrations (production)')
        ).toBeUndefined();
    });
});
