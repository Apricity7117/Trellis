<!-- TRELLIS:START -->
# Trellis

Use relevant project knowledge before proposing a design, changing behavior or explaining how the project works. When current context leaves a gap, open the relevant entry in `.trellis/index.md` or `.trellis/spec/`, or use `trellis-session-insight` to look up earlier decisions. Check each source's conditions against the current task. Handle ordinary requests directly.

When the user confirms or corrects a project rule, save it once in the document that owns it unless asked not to save. Use `trellis-remember` (`/trellis:remember` where slash commands are installed) for ordinary knowledge and project descriptions. Use `trellis-update-spec` for durable contracts and their indexes. Keep conditions, source and implementation status together. Update affected descriptions in the same turn when behavior changes. Keep task-only decisions and progress in the original plan under `.trellis/tasks/`. A journal entry is optional — record one on request or for a milestone or handoff worth finding by date. Ordinary edits with no new project knowledge need no spec, research or journal entry.

Use `trellis-plan` to create a task under `.trellis/tasks/` or design/revise a plan. Use `trellis-task` to find active tasks, check progress, carry out authorized work, or archive completed tasks into `.trellis/tasks/archive/`. A request to find or check a task is read-only.

When the user confirms a choice or changes an existing plan's scope, update the affected passage in that plan with the decision and its authorization limits. If implementation is also requested, save the decision before or with the first implementation edit and continue within the agreed scope.

Managed by Trellis. Edits outside this block are preserved.
<!-- TRELLIS:END -->
