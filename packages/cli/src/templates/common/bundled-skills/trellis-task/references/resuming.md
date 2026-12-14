# Resuming work

The current request sets the permitted action. A progress request is read-only. When the user asks only for discussion, discuss the open choice. An explicit instruction to avoid running a command applies even to validation. When scope or acceptance needs redesign, use `trellis-plan` to investigate and clarify the affected decision.

Read the selected plan for the goal, scope and deferred work. Read the relevant original rule for the applicable version and the actual files or receipts for implementation and verification. A valid saved artifact can be reused when the earlier chat is unavailable. Leave verification pending when a command cannot run. A hand-written receipt cannot establish that the operation ran.

| Evidence found | Next action |
| --- | --- |
| An interrupted operation already produced a valid result for this input | Reuse it and do the remaining authorized work. |
| A plan says done but its result is missing | Check the actual operation or output. Report what is still unknown. |
| The input, rule or implementation changed | Preserve the scope of the older result. Recheck the affected part against the current source. |
| Implementation exists and validation is pending | Run the relevant check if authorized. Report the observed result and scope. |

At handoff or completion, check whether future work needs a changed project rule or finding. If so, update its owning document once (using `trellis-remember` or `trellis-update-spec`) and link it where it affects this plan. Otherwise the plan and its receipts suffice.

## Review, pause, completion and archiving

Compare the original requirements with the real deliverables and applicable receipts at the normal entry. Only write, clear a selection, or archive when authorized to act.

| Evidence | Status and follow-up |
| --- | --- |
| The full requested outcome has evidence | Accepted within that scope. |
| Part A passed and Part B failed, or only a condition changed | Work remains. Keep A where it still applies; adjust and recheck B. |
| Paused, missing input or awaiting required user acceptance | Waiting. Keep remaining work and state what permits resumption. |
| The user cancelled the entire goal or explicitly replaced it in full | Terminated. Preserve the reason and replacement link when applicable. Do not resume it. |
| Only a checklist item was ticked, artifact is missing or scope is unclear | Unclear. Report what is unconfirmed and verify original evidence. |

For an accepted or terminated goal, save the final outcome and evidence in the original plan and verify the edit. Then clear this session's matching selection with `unselect --host … --source …`. Archive into `.trellis/tasks/archive/YYYY-MM/` with `python3 .trellis/scripts/task.py archive <task-dir>` when requested or once delivery is confirmed; commit or write a journal only when requested or clearly valuable by date.
