---
title: GitHub Workflow for AI Agents
created: 2026-01-18
updated: 2026-11-29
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

1. **Get explicit approval** — draft content, present to user first
2. **Check duplicates** — `gh issue list --search "keyword"`
3. **One issue per coherent unit of work**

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

| Area           | Type       | Status          |
| -------------- | ---------- | --------------- |
| `frontend`     | `feature`  | `needs-details` |
| `backend`      | `bug`      | `ready`         |
| `infra`        | `chore`    |                 |
| `docs`         | `refactor` |                 |
| `architecture` |            |                 |

Project labels: `trpc-devtools` (for npm package), none for Nexus core.
Every issue MUST have exactly one status label (`needs-details` or `ready`).

### Prerequisites Checklist

Before creating: check what modules/tables/patterns are needed. If prerequisites don't exist, create foundational issues first with `architecture` label.

## Issue Relationships

### GraphQL Helper Pattern

```bash
# Get node IDs for any two issues
gh api graphql -f query='
query {
  repository(owner: "OWNER", name: "REPO") {
    a: issue(number: NUM_A) { id }
    b: issue(number: NUM_B) { id }
  }
}'
```

### Sub-Issues (Parent/Child)

Use when B is _part of_ A.

```bash
gh api graphql -f query='
mutation { addSubIssue(input: { issueId: "PARENT_ID", subIssueId: "CHILD_ID" }) { issue { number } } }'

# Remove:
mutation { removeSubIssue(input: { issueId: "PARENT_ID", subIssueId: "CHILD_ID" }) { issue { number } } }
```

### Blocking (Dependencies)

Use when B must complete _before_ A can start.

```bash
gh api graphql -f query='
mutation { addBlockedBy(input: { issueId: "BLOCKED_ID", blockingIssueId: "BLOCKING_ID" }) { issue { number } } }'

# Remove:
mutation { removeBlockedBy(input: { issueId: "BLOCKED_ID", blockingIssueId: "BLOCKING_ID" }) { issue { number } } }
```

### Check Relationships

```bash
gh api graphql -f query='
query {
  repository(owner: "OWNER", name: "REPO") {
    issue(number: NUM) {
      title
      parent { number title }
      subIssues(first: 10) { nodes { number title state } }
    }
  }
}'
```

## Updating Issues

**Rewrite the body; don't comment.** Grooming notes, verification findings, scope changes, corrections, and status updates go into the body — a comment leaves the stale body in place for the next reader (or `/work` agent) to act on, and its content gets missed. GitHub keeps body edit history, so nothing is lost and the body needs no changelog of its own. Put the change where it belongs (Description, Out of Scope) and delete any comment the rewrite folds in. Comments are for conversation with another person; the rare exception is noted at the time.

```bash
gh issue edit 42 --body-file <scratchpad file>   # the whole body, rewritten
gh issue edit 42 --add-label "ready"
gh issue edit 42 --remove-label "blocked"
gh issue close 42 --comment "Completed in PR #45"
```

## Merging PRs

`main` is guarded by one ruleset, `main: PR + green checks`: a PR is required, no force-pushes, and the required checks (`Checks`, `Check issue reference`, `Check destructive migrations`, `Integration tests`) must be green **on a branch that is up to date with `main`**. A PR behind `main` shows `mergeStateStatus: BEHIND` and can't merge until it is updated and rechecked, and every merge puts the other open PRs behind.

```bash
pnpm merge-train 42            # one PR
pnpm merge-train 42 43 44      # several, merged in this order
```

`merge-train` (`scripts/merge-train.mjs`, #585) does the loop for each PR in turn: updates the branch if it is behind, waits for the required checks on the new head, squash-merges, and holds the next merge until the previous one's post-merge run has finished, so runs don't pile up in one concurrency group (#576). It stops, saying why and which PRs are left, at a PR that is closed, a draft, conflicting or red on a required check, and at a post-merge run that didn't pass. Run the same command again to resume: PRs already merged are skipped. Expect a few minutes per PR (one CI run, or one post-merge run, whichever is longer), unattended.

It is a stand-in for a GitHub merge queue, which needs an organization-owned repository.

By hand, the same steps:

```bash
gh pr view 42 --json mergeStateStatus   # BEHIND: update it first
gh pr update-branch 42                  # merges main into the PR branch
gh pr checks 42 --watch                 # wait for the new run
gh pr merge 42 --squash
```

Admin bypass (`gh pr merge --admin`) still skips the rule, and with it the spacing between merges.

## Referencing Issues

| Context      | Format                       |
| ------------ | ---------------------------- |
| Commit       | `feat: add login form (#42)` |
| PR (closing) | `Closes #42`                 |
| PR (related) | `Related to #42`             |

## Token Efficiency

- Fetch only needed fields: `--json title,body,state`
- Don't re-fetch issues already read
- Use `--limit` when listing

## Related

- [[conventions|Code Conventions]] - Commit message format
- [[_index|Back to AI Docs]]
