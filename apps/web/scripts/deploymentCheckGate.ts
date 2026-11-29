/**
 * Pure logic behind check-vercel-deployment-check.ts (#577): which GitHub job
 * name the prod promotion gate must match, and whether any Vercel Deployment
 * Check matches it.
 */

/** The slice of a `/v2/projects/<id>/checks` entry this check reads. */
export interface VercelDeploymentCheck {
    name: string;
    source?: { externalCheckName?: string };
}

/**
 * The `name:` of one job in a GitHub Actions workflow file.
 *
 * No YAML parser is a dependency of @nexus/web, so this reads the block
 * structure directly: the job key at the indent of the first key under
 * `jobs:`, then `name:` at the indent of that job's first key. It throws
 * rather than guess when the shape doesn't match, so a reformat of the
 * workflow fails this check loudly instead of comparing against nothing.
 */
export function readJobName(workflowYaml: string, jobId: string): string {
    const lines = workflowYaml.split('\n');
    const jobsLine = lines.findIndex((line) => /^jobs:\s*(#.*)?$/.test(line));
    if (jobsLine === -1) {
        throw new Error('workflow has no top-level `jobs:` key');
    }

    const jobIndent = firstChildIndent(lines, jobsLine);
    const jobLine = lines.findIndex(
        (line, index) =>
            index > jobsLine &&
            indentOf(line) === jobIndent &&
            new RegExp(`^\\s*${escapeRegExp(jobId)}:\\s*(#.*)?$`).test(line)
    );
    if (jobLine === -1) {
        throw new Error(`workflow has no job with id \`${jobId}\``);
    }

    const keyIndent = firstChildIndent(lines, jobLine);
    for (let index = jobLine + 1; index < lines.length; index++) {
        const line = lines[index];
        if (isBlankOrComment(line)) continue;
        if (indentOf(line) <= jobIndent) break;
        if (indentOf(line) !== keyIndent) continue;
        const match = /^\s*name:\s*(.*)$/.exec(line);
        if (match) return unquote(match[1]);
    }
    throw new Error(`job \`${jobId}\` has no \`name:\``);
}

/** The Deployment Check whose GitHub source is the job named `jobName`. */
export function findCheckForJob(
    checks: readonly VercelDeploymentCheck[],
    jobName: string
): VercelDeploymentCheck | undefined {
    return checks.find((check) => check.source?.externalCheckName === jobName);
}

function firstChildIndent(
    lines: readonly string[],
    parentLine: number
): number {
    const parentIndent = indentOf(lines[parentLine]);
    for (let index = parentLine + 1; index < lines.length; index++) {
        if (isBlankOrComment(lines[index])) continue;
        const indent = indentOf(lines[index]);
        if (indent > parentIndent) return indent;
        break;
    }
    throw new Error(`\`${lines[parentLine].trim()}\` has no nested keys`);
}

function unquote(rawValue: string): string {
    const value = rawValue.trim();
    const singleQuoted = /^'(.*)'(\s+#.*)?$/.exec(value);
    if (singleQuoted) return singleQuoted[1].replaceAll("''", "'");
    const doubleQuoted = /^"(.*)"(\s+#.*)?$/.exec(value);
    if (doubleQuoted) return doubleQuoted[1];
    return value.replace(/\s+#.*$/, '');
}

function isBlankOrComment(line: string): boolean {
    const trimmed = line.trim();
    return trimmed === '' || trimmed.startsWith('#');
}

function indentOf(line: string): number {
    return line.length - line.trimStart().length;
}

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
