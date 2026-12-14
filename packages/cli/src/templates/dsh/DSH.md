# Trellis on DeepSeek Harness (dsh)

This repository uses lightweight Trellis integration for DeepSeek Harness:

- `AGENTS.md`: top-level Trellis rules (knowledge lookup, task planning/execution, in-place spec updates).
- `.agents/skills/`: shared skills (`trellis-plan`, `trellis-task`, `trellis-update-spec`, `trellis-session-insight`).
- `.dsh/skills/trellis-remember/SKILL.md`: save confirmed project decisions, findings, or descriptions.

Tasks live under `.trellis/tasks/<MM-DD-slug>/task_plan.md` and archive into `.trellis/tasks/archive/YYYY-MM/`.
