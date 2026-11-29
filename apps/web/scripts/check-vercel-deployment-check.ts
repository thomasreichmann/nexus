/**
 * Asserts the Vercel Deployment Check that gates nexus-web's production
 * promotion still matches the prod migration job's name (#577).
 *
 * Vercel matches the GitHub check run by name (`source.externalCheckName`),
 * and that setting lives only in Vercel (apps/web/README.md → Deployment).
 * When no check matches the job, every main build sits STAGED and prod
 * silently stays on an old deployment, as it did from 2026-11-24 to
 * 2026-11-28 (#556). The expected name is read from the `migrate-prod` job in
 * post-merge.yml, so renaming the job there without updating Vercel fails
 * this check.
 *
 * Read-only against Vercel: one GET of the project's checks. Requires
 * VERCEL_TOKEN; VERCEL_PROJECT_ID / VERCEL_TEAM_ID default to nexus-web, as
 * in check-vercel-env-parity.ts.
 *
 * Usage:
 *   VERCEL_TOKEN=... pnpm -F web check:vercel-deployment-check
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { alerts, getWorkflowRunUrl } from '@/lib/alerts';
import { findCheckForJob, readJobName } from './deploymentCheckGate';
import type { VercelDeploymentCheck } from './deploymentCheckGate';

const WORKFLOW_PATH = join(
    __dirname,
    '..',
    '..',
    '..',
    '.github',
    'workflows',
    'post-merge.yml'
);
const GATING_JOB_ID = 'migrate-prod';

// Same defaults as check-vercel-env-parity.ts: they identify, they don't
// authenticate.
const DEFAULT_PROJECT_ID = 'prj_RuKjFko6iKwbyyIy55HYL5S5AabG';
const DEFAULT_TEAM_ID = 'team_piLBQY2ugwaz6UvqaNNCJebb';

async function fetchDeploymentChecks(): Promise<VercelDeploymentCheck[]> {
    const token = process.env.VERCEL_TOKEN;
    if (!token) {
        throw new Error(
            'VERCEL_TOKEN is not set — create a team-scoped token (with an expiry) at vercel.com/account/tokens'
        );
    }
    const projectId = process.env.VERCEL_PROJECT_ID ?? DEFAULT_PROJECT_ID;
    const teamId = process.env.VERCEL_TEAM_ID ?? DEFAULT_TEAM_ID;

    const response = await fetch(
        `https://api.vercel.com/v2/projects/${projectId}/checks?teamId=${teamId}`,
        { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(
            `Vercel API responded ${response.status}: ${body.slice(0, 300)}`
        );
    }
    const { checks } = (await response.json()) as {
        checks: VercelDeploymentCheck[];
    };
    return checks;
}

async function main(): Promise<void> {
    const jobName = readJobName(
        readFileSync(WORKFLOW_PATH, 'utf8'),
        GATING_JOB_ID
    );
    const checks = await fetchDeploymentChecks();

    console.log(
        `Expecting a Deployment Check on GitHub job '${jobName}' (post-merge.yml → ${GATING_JOB_ID})\n`
    );
    for (const check of checks) {
        console.log(
            `  - '${check.name}' matches '${check.source?.externalCheckName ?? '(no external check name)'}'`
        );
    }

    const match = findCheckForJob(checks, jobName);
    if (match) {
        console.log(`\nAll checks passed: '${match.name}' gates on it.`);
        return;
    }

    const configured =
        checks
            .map(
                (check) => `'${check.source?.externalCheckName ?? check.name}'`
            )
            .join(', ') || 'none';
    const failure = `No Vercel Deployment Check on nexus-web matches the job name '${jobName}' (configured: ${configured}). Production promotion is blocked: every main build stays STAGED.`;
    const fix = `Fix: make the names agree. Either point the check at '${jobName}' (nexus-web → Settings → Build and Deployment → Deployment Checks; a check's source can't be edited, so add the replacement, then delete the old one), or revert the rename of \`${GATING_JOB_ID}\` in .github/workflows/post-merge.yml. Then force-promote the latest main deployment.`;

    console.log(`\n  ✗ ${failure}\n\nCheck failed. ${fix}`);
    process.exitCode = 1;

    // Same split as the env-parity check: the exit-1 (and its
    // workflow-failure email) is the dead-man backup; Discord is where it
    // gets seen.
    const runUrl = getWorkflowRunUrl();
    await alerts.send({
        severity: 'error',
        title: 'Vercel Deployment Check no longer matches the prod migration job',
        message: `${failure}\n${fix}`,
        context: {
            source: 'check-vercel-deployment-check',
            ...(runUrl && { workflowRun: runUrl }),
        },
    });
}

main().catch((err) => {
    console.error('Vercel deployment check aborted:', err);
    process.exitCode = 1;
});
