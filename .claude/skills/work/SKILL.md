---
name: work
description: Work on a GitHub issue (implement, test, commit, PR)
argument-hint: <issue-number>
disable-model-invocation: true
---

# Work on Issue

Implement a GitHub issue: research, implement, review, commit, PR.

**Git state:**
!`git status --short; git branch --show-current`

**Issue number:** $ARGUMENTS

**Issue (pre-fetched):**
!`gh issue view $(printf '%s' "$ARGUMENTS" | sed 's/^#//') --json number,title,labels,body --template '#{{.number}} — {{.title}}{{"\n"}}labels: {{range .labels}}{{.name}}, {{end}}{{"\n\n"}}{{.body}}'`

## Workflow

1. **Spawn & summarize.** Use the pre-fetched issue; don't re-fetch it. If the pre-fetch shows an error instead, first run `gh issue view <n> --json number,title,body,labels`. In one block: spawn the `explore-issue` agent in the background with the issue body plus the report format from step 3, run `ToolSearch select:SendMessage` (for step 3's follow-ups), and run `git fetch origin main`. For a large issue (many acceptance criteria spanning db/backend/frontend/infra), spawn 2–3 explorers in that block instead, each given the full issue body plus its layer or criteria cluster. Then briefly summarize description, acceptance criteria, and out-of-scope.

2. **Fill the research window** while the explorer runs:
    - `git checkout -b <type>/<n>-<slug> --no-track origin/main` (type from the labels: feat/fix/refactor/docs/chore). If the branch already exists, ask: resume it, rebase onto `origin/main`, or use a different name. Keep `--no-track`: without it the branch's upstream is `origin/main` and a bare `git push` errors or, under some `push.default` settings, pushes to `main`.
    - Right after branching, start `pnpm check` as a background task to prove the baseline green. Don't edit any file until it finishes, even if the explorer's report arrives first: a mid-run edit poisons the check.
    - Read `docs/ai/conventions.md`.
    - Read only the files the issue body explicitly cites; the explorer covers the rest.
    - Fetch the parent/linked issues the body references: `gh issue view <m> --json title,body`.

3. **Judge the research.** The explorer's report must be an **evidence pack**:
    - **Evidence per acceptance criterion** — the files involved, plus VERBATIM quoted snippets (with file paths) from files that will **not** be edited: patterns to mimic, type signatures verified, test helpers and their defaults. Quote only the load-bearing lines (a signature plus the lines relied on), not whole functions. For change-map files, path + line range + one line on what's there is enough.
    - **Change map** — files that need modification, why, in suggested order.
    - **Declared skips** — what it deliberately didn't look at and why that's safe.
    - **Open questions** — ambiguities in the issue or contradictions in the code.

    Before implementing, check: every criterion has evidence attached; the change map covers every criterion; no declared skip is load-bearing for a criterion; open questions are answerable from the issue text. With multiple explorers, judge the union of their packs and check the interfaces between slices. If a check fails, send the owning explorer a targeted follow-up via SendMessage; never respawn (it loses its context). Resolve open questions the issue can't answer with the user NOW, never mid-implementation.

4. **Implement.** Read only the change-map files; for large files, read only the region the pack's line ranges point at. Implement from the pack's quotes without re-reading their source files, and flag anything you read that contradicts the pack. Stay within acceptance criteria. Note out-of-scope discoveries as follow-up issues; ask before growing scope. Write tests per "Writing a test" in `docs/conventions/testing.md`: run `pnpm cov:touched` on the finished code, decide quadrant and level, write the test, then break each behaviour it names and watch it go red. Record each break for the PR's Test Plan. Repeat until green: `pnpm check`. UI changes also require `pnpm -F web test:e2e:smoke`; new pages need a smoke test in `apps/web/e2e/smoke/` following `home.spec.ts`. DB schema changes: see CLAUDE.md for `db:generate`/`db:migrate`/`db:custom`. If checks, tests, or migrations fail, show the output and ask: fix now / continue (note in PR) / abort with changes uncommitted.

5. **Verify criteria.** Walk each acceptance criterion and confirm it's met, citing step 4's run results. Run something new only for criteria that `pnpm check` and the smoke suite don't cover (e.g. a manual flow or a migration). If one isn't met, ask: address now or note for follow-up.

6. **Self-review (never skip).** Invoke the `/self-review` skill with the issue number. Note skipped findings in the PR.

7. **Commit & push.** Stage only related files. Commit as `<type>: <description> (#<n>)`. Push with `git push -u origin <branch>`; always name the branch.

8. **PR.** `gh pr create` with body:

    ```
    ## Summary
    <what was done and why>

    Closes #<n>

    ## Changes
    - <change>

    ## Test Plan
    - [x] <verification you performed>
    - [ ] <step you tried to verify but couldn't — note what you tried>
    ```

    The Test Plan records verification you performed, not to-dos for the reader. If an item hasn't run yet, run it now (a UI flow via Playwright spec, DB state via `db:query`, an endpoint via `curl`), then check it. Leave a box unchecked only after an automation attempt failed or none exists (visual judgment, prod-only access), and say which in its note.
