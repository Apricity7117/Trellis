# Remember

Save confirmed decisions and findings that will inform a future project decision. A project correction or confirmation authorizes saving it unless the user opts out. For explicit contract maintenance use `trellis-update-spec` once. A rejected approach can also be worth preserving with the reason it was rejected. A question, ordinary edit or session ending alone requires no note.

For ordinary work status, update the existing plan or report and finish. For a journal-only request, go directly to the dated entry below. For selected sessions or supplied text exports, reuse the sources and corrections identified through `trellis-session-insight`.

{{WRITE_TOPIC}}

## Research and project descriptions

Start a research topic under `.trellis/research/` only when you can name the reader's future decision, cite the evidence and find no existing home. The first useful finding can qualify. Compare the subject and conditions with nearby topics. Put current conclusions first, then reasons, source links and open questions. Include the project's Chinese terms and English identifiers together when both are used. Keep one-off runs in the task materials under `.trellis/tasks/`. Keep the rationale here when a rule moves into spec.

For a request to update the project description, cover the project's purpose, implemented capabilities, main modules and constraints in the existing description. If a requested check finds nothing new, leave the topic and journal as they are.

## Dated entries

A verified topic completes a normal remember request. Record a journal only on explicit request or for an event or handoff worth finding by date. For the same occurrence and outcome, link to the original entry as written. Record a distinct occurrence, a changed outcome worth dating or an explicitly requested separate entry, even under the same title. Edit an old entry only when asked to correct it.

Use the installed recorder with a verified `--topic` path. It accepts project-root README*.md, spec or research .md, and .md or .mdx under root docs/ or doc/. For a standalone handoff omit `--topic`. Package READMEs and task plans are outside this set; if a text reference is enough, put its actual path in `--summary` instead.

```bash
python3 ./.trellis/scripts/add_session.py \
  --title "Short title" \
  --commit - \
  --summary "What happened, what was decided, what to reuse" \
  --topic .trellis/research/example.md
```

`--commit` defaults to `-` (no Git evidence). Use `--no-commit` if commits are forbidden and whenever organizing selected history, including with legacy auto-commit enabled. After recording, check the entry, any topic link and its index row.
