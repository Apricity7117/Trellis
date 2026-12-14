# Planning materials

For a new task, place it under `.trellis/tasks/<MM-DD-goal-slug>/task_plan.md`, prefixed with the month and day of creation in the user's local date (for example `12-14-notice-verification`). Keep the same directory path on later days, including a legacy directory that still uses `prd.md`. When more than one active plan plausibly matches, show its goal with its path and wait for selection before writing or running business commands. A repeated request for the same task reuses its directory. For an explicitly separate task, choose an unused path.

Use native file tools (or `python3 .trellis/scripts/task.py create "<title>" --slug <slug>`) at the selected project root. Reserve a new directory without replacing an existing one. Verify the actual files before reporting initialization or binding the plan. Preserve the established language and original work.

## Keep acceptance distinct from activities

Keep the current verdict, any pause or approval condition and the next action together in a short section, for example `## Current state and next action`. Preserve each key requirement beside its check in enough detail to resume without the original chat. Put detailed commands and acceptance checks in the adjacent work section. Fold resolved questions into the relevant decisions, preserving constraints and sources. Distinguish these decisions from the implementation route, which the agent may adjust within the agreed scope. Each required outcome needs a check or source of evidence and an honest current state. Keep `findings.md` for reasons/evidence and `progress.md` for execution history only when complex work warrants them, rather than duplicating current state.

## Example: task_plan.md

```markdown
# Resume an interrupted import

## Agreed outcome and boundaries

Operators resume an interrupted input with the usual import command. Already accepted rows are applied once. A different input starts independently.

## Outcome and acceptance

| Required result | Evidence/check | Current state |
| --- | --- | --- |
| Resuming the same input does not apply accepted rows again | Interrupt a two-row import after its first receipt, resume through the normal entry and inspect the applied rows | Unverified |
| Another input is handled independently | Run the same rows under another input ID and verify both are applied | Unverified |

## Current state and next action

Both checks are pending. Wait for the operator's sample before testing. Once received, verify same-input resume through the import command below.

## Recommended route and work

Run `python -m importer fixtures/two-rows.csv --input-id sample-1`, interrupt after the first receipt, rerun, and inspect applied rows for duplicates.
```

For explicit session tracking in Codex or Claude Code, run `python3 .trellis/scripts/task.py select --host codex --source PATH` from the project root (use `--host claude` in Claude Code). Give the user the original path if the host has no reliable session identity.
