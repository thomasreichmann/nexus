---
title: GitHub Workflow for AI Agents
created: 2026-01-18
updated: 2026-12-03
status: active
tags:
    - ai
    - github
    - workflow
aliases:
    - Issue Management
    - GitHub CLI
ai_summary: 'How AI agents should create, link, and manage GitHub issues'
---

# GitHub Workflow for AI Agents

## Creating Issues

1. Draft the issue and get the user's explicit approval before creating it.
2. Check for duplicates: `gh issue list --search "keyword" --limit 10`.
3. One issue per coherent unit of work. If it needs a module, table or pattern that doesn't exist yet, create that first as its own `architecture` issue.

```bash
gh issue create --title "Brief title" --label "area,type,status" --body "$(cat <<'EOF'
## Description
What and why.

## Acceptance Criteria
- [ ] Criterion

## Out of Scope
- Not covered
EOF
)"
```

### Labels

- **Area:** `frontend` (UI, React, Next.js), `backend` (API, tRPC, DB), `infra` (Terraform, AWS, deployment), `docs`, `architecture` (foundational work other issues depend on).
- **Type:** `feature`, `bug`, `chore` (maintenance), `refactor` (no behaviour change).
- **Status, exactly one per issue:** `needs-details` (incomplete, groom before working on it) or `ready` (fully specified).
- **Project:** `trpc-devtools` for the npm package; none for Nexus core.

## Issue Relationships

The mutations take node IDs, not issue numbers. `removeSubIssue` and `removeBlockedBy` take the same input as their `add` forms.

```bash
# Node IDs for two issues
gh api graphql -f query='
query { repository(owner: "OWNER", name: "REPO") {
  a: issue(number: NUM_A) { id }
  b: issue(number: NUM_B) { id }
} }'

# Sub-issue: CHILD is part of PARENT
gh api graphql -f query='
mutation { addSubIssue(input: { issueId: "PARENT_ID", subIssueId: "CHILD_ID" }) { issue { number } } }'

# Blocked-by: BLOCKING must finish before BLOCKED can start
gh api graphql -f query='
mutation { addBlockedBy(input: { issueId: "BLOCKED_ID", blockingIssueId: "BLOCKING_ID" }) { issue { number } } }'

# Check an issue's parent and children
gh api graphql -f query='
query { repository(owner: "OWNER", name: "REPO") { issue(number: NUM) {
  title
  parent { number title }
  subIssues(first: 10) { nodes { number title state } }
} } }'
```

## Updating Issues

**Rewrite the body; don't comment.** Grooming notes, verification findings, scope changes, corrections and status updates go into the body, in the section they belong to. A comment leaves the stale body in place for the next reader to act on. Delete any comment the rewrite folds in, and add no changelog: GitHub keeps the body's edit history. Comments are for conversation with another person.

```bash
gh issue edit 42 --body-file <scratchpad file>   # the whole body, rewritten
gh issue edit 42 --add-label "ready"
gh issue edit 42 --remove-label "blocked"
gh issue close 42 --comment "Completed in PR #45"
```

When reading, fetch only the fields you need: `gh issue view 42 --json title,body,state`.

## Merging PRs

`main` takes a PR only when the required checks (`Checks`, `Check issue reference`, `Check destructive migrations`, `Integration tests`) are green on a branch that is up to date with `main`. Every merge puts the other open PRs behind, so merge with the train:

```bash
pnpm merge-train 42            # one PR
pnpm merge-train 42 43 44      # several, merged in this order
```

For each PR in turn it updates the branch, waits for the required checks, squash-merges, then waits for that merge's post-merge run before starting the next. Expect a few minutes per PR, unattended. It stops, naming the reason and the PRs left, at a PR that is closed, a draft, conflicting or red on a required check, and at a post-merge run that didn't pass. Fix the cause and run the same command again: merged PRs are skipped.

To do one by hand: `gh pr update-branch 42`, `gh pr checks 42 --watch`, `gh pr merge 42 --squash`. Never pass `--admin`: it bypasses the ruleset.

`Check issue reference` needs `Closes #42` (or `Fixes`, `Resolves`) or `No-Issue: <reason>` in the PR body. `Related to #42` links an issue without closing it and doesn't satisfy the check.

## Related

- [[conventions|Code Conventions]] - Commit message format
- [[_index|Back to AI Docs]]
