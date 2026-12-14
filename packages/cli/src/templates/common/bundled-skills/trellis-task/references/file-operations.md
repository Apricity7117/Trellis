# Finding, selecting and archiving a task plan

{{FIND_PLANS}}

Listing works without a session identity and automatically skips `.trellis/tasks/archive/`. Check `issues` even on the last page. To inspect archived tasks, run `python3 .trellis/scripts/task.py list-archive [YYYY-MM]`.

## Session selection

Select a project-relative Markdown plan when the user chooses to track it. Run the installed helper from the project root. The host supplies the session identity. The association belongs to this checkout and contains only the original path.

```sh
python3 .trellis/scripts/task.py select --host codex --source .trellis/tasks/12-14-example/task_plan.md
python3 .trellis/scripts/task.py selected --host codex
python3 .trellis/scripts/task.py unselect --host codex --source .trellis/tasks/12-14-example/task_plan.md
```

Use `--host claude` in Claude Code. `selected` checks the current original and returns its path. A short preview includes complete, explicit current sections when they fit. `excerpt_omitted` means the preview is partial or unavailable, including for large or ambiguous plans. Open the original with native tools for full scope and conditions. On `unbound` use the current request to identify the target. On `unavailable` use an explicit path. On `missing`, `invalid_source` or `read_failed`, report the selected path if available and resolve the original before continuing. Read-only status checks never create a selection.

## Archiving a completed task

When the user asks to archive a finished or cancelled task (or when project workflow calls for archiving after acceptance):

```sh
python3 .trellis/scripts/task.py archive .trellis/tasks/12-14-example
```

`archive` moves the task into `.trellis/tasks/archive/YYYY-MM/<name>` and clears matching session selections automatically. It does not auto-commit Git unless `session_auto_commit: true` is explicitly configured (use `--no-commit` to guarantee no commit).
