---
name: trellis-session-insight
description: "Inspect project knowledge and reach into past AI conversation history through the `trellis mem` CLI. Use whenever the user asks 'how did we solve X last time', 'have we discussed this before', 'what was the decision on X', 'remind me what we did in this task', '上次怎么解的', '之前讨论过吗', '想起一段对话', or when planning work that overlaps prior decisions, debugging a familiar bug, auditing project notes for conflicts/stale links, or organizing selected past discussions into project docs."
---

# Trellis Session Insight

This skill helps an AI **locate project knowledge and recall past conversations through `trellis mem`** without introducing heavy workflow overhead.

It is a **capability skill, not a fixed stage**. Decide in the moment whether to answer inline, update an active plan under `.trellis/tasks/`, or save a durable rule via `trellis-remember` / `trellis-update-spec`.

## Lookup order

1. **Project documents first**: check `.trellis/index.md`, `.trellis/spec/`, `.trellis/research/`, active/archived tasks under `.trellis/tasks/`, and project `README` / `docs/` using native file search and read tools.
2. **Local conversation history via `trellis mem`**: reach into raw local session logs when a decision, wording, or rejected option was never written into project Markdown.

## What `trellis mem` reads

A local, offline CLI indexing past conversation logs for **Claude Code, Codex, Devin CLI, Grok, OpenCode, Pi Agent, and ZCode**. Nothing is uploaded; all reads are local and read-only.

## When to reach for `trellis mem`

- **Overlapping planning**: checking whether a design choice or constraint was already decided before re-asking the user.
- **Familiar-bug debugging**: recovering how a similar failure was diagnosed previously.
- **Cross-session continuation**: locating context when a session was compacted or resumed after a gap.
- **Decision retrieval**: quoting original reasoning or rejected alternatives not yet captured in `.trellis/spec/` or `.trellis/research/`.
- **Organizing selected history**: when the user asks to distill a specific past conversation or exported transcript into existing project docs (save with `trellis-remember` / `trellis-update-spec` and use `--no-commit` if recording a dated journal).

## When NOT to reach for it

- The answer is already in open files, `.trellis/index.md`, `.trellis/spec/`, the active plan, or `git log`.
- The user is asking about current code behavior (read the source directly).
- The user explicitly asked not to search history.

## How to call it

Full CLI reference is in `references/cli-quick-reference.md`. Common calls:

```bash
# Search sessions mentioning keywords (project-scoped by default; add --global for all projects)
trellis mem search "<keyword>"

# Inspect top-N hit turns with surrounding context
trellis mem context <session-id> --turns 3 --around 2

# Extract dialogue from one session, optionally filtered by keyword or phase
trellis mem extract <session-id> --grep "<keyword>"

# List local sessions or discovered projects
trellis mem list --cwd <project-path>
trellis mem projects
```

## Read-only knowledge audit

When asked to check existing project knowledge for contradictions, duplicates, or broken links, inspect `.trellis/index.md`, `.trellis/spec/`, `.trellis/research/`, and linked docs read-only and report concrete paths and conflicts before editing anything.

## Triggering patterns

See `references/triggering-patterns.md` for English and Chinese phrasing cues.

## Out of scope

- `mem` is read-only and never edits files or syncs remotely.
- Use `trellis-remember` or `trellis-update-spec` when writing confirmed findings back to project documents.
