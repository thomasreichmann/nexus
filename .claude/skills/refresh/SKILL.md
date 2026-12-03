---
name: refresh
description: Verify whether a groomed issue is still accurate
argument-hint: '[issue-number] (optional)'
allowed-tools: Bash, Read, Grep, Glob
disable-model-invocation: true
agent: refresh-agent
---

# Refresh Issue Command

Verify that a `ready` issue still matches the codebase, and update it if not. This is verification, not re-grooming: suggest `/groom` for major rework.

## Dynamic Context

**Current ready issues:**
!`gh issue list --label ready --json number,title,updatedAt --limit 10 2>/dev/null || echo "Could not fetch issues"`

## Arguments

**Issue number:** $ARGUMENTS

## Instructions

Never change an issue without user approval. When in doubt whether an issue is still fresh, flag it for review.

### Step 1: Select Issue

If an issue number was provided above, check that it has the `ready` label, then go to Step 2. If it lacks the label, reply:

```
This command is for refreshing `ready` issues.

Issue #X has label: [current labels]

Would you like to:
1. Run /groom to groom this issue first
2. Choose a different issue
```

If no issue number was provided:

1. Fetch the `ready` issues, oldest first:

    ```bash
    gh issue list --label ready --json number,title,labels,updatedAt --limit 20 | \
      jq 'sort_by(.updatedAt)'
    ```

2. If there are none, reply with this and exit:

    ```
    No issues with the `ready` label found.

    You can:
    - Run /groom to prepare draft issues
    - Check if issues exist with: gh issue list --limit 20
    ```

3. Ask the user to select one. List oldest first, show each issue's last updated date, and mark the oldest "(oldest)".

### Step 2: Research Phase (REQUIRED)

Complete this phase before presenting any findings.

1. Fetch the issue and its comments:

    ```bash
    gh issue view <number> --json number,title,body,labels,createdAt,updatedAt
    gh issue view <number> --comments
    ```

2. Parse the Description, Acceptance Criteria and Out of Scope.

3. List what the issue references: file paths, API endpoints or routes, component names, function/method names, database tables or columns, environment variables, external dependencies or packages.

4. Find "blocked by #X" or "depends on #X" references in the body or comments. Check whether each blocker is closed:

    ```bash
    gh issue view <blocker-number> --json state,title
    ```

5. With Glob, Grep and Read, verify that:
    - Referenced files still exist at the expected paths
    - APIs/patterns mentioned in the issue still apply
    - Prerequisites mentioned have been implemented
    - No newer pattern or convention needs to be considered

### Step 3: Analysis Phase

Sort what is stale into these categories:

1. **Completed Prerequisites:** blockers now closed; infrastructure or features that now exist.
2. **Outdated References:** file paths changed or gone; API endpoints modified; components renamed or refactored; patterns superseded.
3. **Changed Context:** new patterns or conventions to follow; related features added; dependencies updated.
4. **Acceptance Criteria Changes:** criteria now automatically satisfied, needing adjustment, or no longer relevant.

### Step 4: Present Findings

Present findings to the user by category:

```markdown
## Issue Freshness Analysis: #<number> - <title>

### Summary

[Overall assessment: Fresh / Minor Updates Needed / Significant Updates Needed]

### Completed Prerequisites

- [x] Blocker #X is now closed: [title]
- [x] [Feature/infrastructure] now exists

### Outdated References

- File `old/path.ts` has moved to `new/path.ts`
- API endpoint `/old` is now `/new`
- Pattern X has been replaced with pattern Y

### Changed Context

- New convention: [description]
- Related feature added: [description]

### Acceptance Criteria Review

- [ ] Criterion 1: Still valid
- [ ] Criterion 2: Needs update - [reason]
- [x] Criterion 3: Already satisfied by [implementation]

### Recommended Updates

[List specific changes to make to the issue]
```

If a referenced blocker is still open, put that prominently in the findings, note that some criteria may not be verifiable until it closes, and suggest waiting or working on the blocker first.

If no staleness detected:

```markdown
## Issue Freshness Analysis: #<number> - <title>

### Summary

This issue is still fresh and accurate.

- All file references are valid
- No completed blockers found
- Acceptance criteria are still appropriate
- Context matches current codebase state

No updates needed.
```

### Step 5: User Decision

Ask the user to choose:

- **Apply updates**: Edit the issue with proposed changes (only if updates recommended)
- **Mark for re-grooming**: Send back to `needs-details` for more significant rework
- **Skip**: No changes needed

### Step 6: Apply Updates (if approved)

**If "Apply updates":** update only the stale sections of the body and preserve the rest:

```bash
gh issue edit <number> --body "<updated body>"
```

**If "Mark for re-grooming":**

1. Update labels:

    ```bash
    gh issue edit <number> --remove-label ready --add-label needs-details
    ```

2. Record why in the body, not a comment (see "Updating Issues" in `docs/ai/github-workflow.md`). Correct or remove the stale claims the analysis found and turn what's unresolved into open questions:

    ```bash
    gh issue edit <number> --body-file <scratchpad file>
    ```

### Step 7: Summary

Report:

- Issue number and title
- Freshness assessment (Fresh / Updated / Sent for re-grooming)
- Key changes made (if any)
- Link to the issue
