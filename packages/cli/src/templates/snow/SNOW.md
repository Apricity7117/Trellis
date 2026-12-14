# Trellis on Snow CLI

This repository uses lightweight Trellis integration for Snow CLI:

- `.snow/hooks/onSessionStart.json` + `.snow/hooks/write-trellis-context.py`: injects a compact SessionStart summary (knowledge catalog + developer/git/journal state) and mirrors it to `.snow/log/trellis-context.txt`.
- `.snow/commands/trellis-remember.json`: save confirmed project decisions, findings, or descriptions into their owning docs.
- `.snow/skills/`: lightweight skills (`trellis-plan`, `trellis-task`, `trellis-remember`, `trellis-update-spec`, `trellis-session-insight`).

Tasks live under `.trellis/tasks/<MM-DD-slug>/task_plan.md` and archive into `.trellis/tasks/archive/YYYY-MM/`.
