#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Snow CLI 瘦身会话启动钩子：输出受预算约束的 Trellis 知识目录与状态摘要。"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True

if sys.platform.startswith("win"):
    import io as _io

    for _stream_name in ("stdin", "stdout", "stderr"):
        _stream = getattr(sys, _stream_name, None)
        if _stream is None:
            continue
        if hasattr(_stream, "reconfigure"):
            try:
                _stream.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[union-attr]
            except Exception:
                pass
        elif hasattr(_stream, "detach"):
            try:
                setattr(
                    sys,
                    _stream_name,
                    _io.TextIOWrapper(_stream.detach(), encoding="utf-8", errors="replace"),
                )
            except Exception:
                pass

MAX_CHARS = 4000


def _find_repo_root(start: Path) -> Path:
    cur = start.resolve()
    for candidate in (cur, *cur.parents):
        if (candidate / ".trellis").is_dir():
            return candidate
    return cur


def _run_git(repo: Path, args: list[str]) -> str:
    try:
        completed = subprocess.run(
            ["git", *args],
            cwd=str(repo),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=3,
            check=False,
        )
        return (completed.stdout or "").strip() if completed.returncode == 0 else ""
    except Exception:
        return ""


def _collect_spec_indexes(trellis_dir: Path) -> list[str]:
    spec_dir = trellis_dir / "spec"
    paths: list[str] = []
    if not spec_dir.is_dir():
        return paths
    if (spec_dir / "guides" / "index.md").is_file():
        paths.append(".trellis/spec/guides/index.md")
    for sub in sorted(spec_dir.iterdir()):
        if not sub.is_dir() or sub.name.startswith(".") or sub.name == "guides":
            continue
        if (sub / "index.md").is_file():
            paths.append(f".trellis/spec/{sub.name}/index.md")
        else:
            for nested in sorted(sub.iterdir()):
                if nested.is_dir() and (nested / "index.md").is_file():
                    paths.append(f".trellis/spec/{sub.name}/{nested.name}/index.md")
    return paths


def build_context(repo: Path) -> str:
    trellis_dir = repo / ".trellis"
    scripts_dir = trellis_dir / "scripts"
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))

    developer = "(not initialized)"
    journal_line = ""
    try:
        from common.paths import count_lines, get_active_journal_file, get_developer  # type: ignore[import-not-found]

        developer = get_developer(repo) or developer
        journal = get_active_journal_file(repo)
        if journal:
            journal_line = f"Journal: {journal.relative_to(repo).as_posix()}, {count_lines(journal)} / 2000 lines."
    except Exception:
        pass

    branch = _run_git(repo, ["branch", "--show-current"]) or "(detached)"
    dirty = [line for line in _run_git(repo, ["status", "--porcelain"]).splitlines() if line.strip()]
    git_line = f"Git: branch {branch}; {'clean' if not dirty else f'dirty {len(dirty)} paths'}."

    spec_indexes = _collect_spec_indexes(trellis_dir)
    try:
        from common.knowledge_catalog import knowledge_catalog  # type: ignore[import-not-found]

        catalog = knowledge_catalog(repo, spec_indexes)
    except Exception:
        catalog = "Open .trellis/index.md if present, or the relevant .trellis/spec/ index."

    state_lines = [f"Developer: {developer}", git_line]
    if journal_line:
        state_lines.append(journal_line)
    if catalog:
        state_lines.append(catalog)

    text = (
        "<session-context>\n"
        "Trellis SessionStart context. Orient from .trellis/index.md, spec, research, and active tasks.\n"
        "</session-context>\n\n"
        "<current-state>\n"
        + "\n".join(state_lines)
        + "\n</current-state>\n\n"
        "<guidelines>\n"
        "Before proposing a design or changing behavior, open the relevant entry above (or `.trellis/index.md` / `.trellis/spec/`). "
        "Use `trellis-plan` / `trellis-task` for tasks under `.trellis/tasks/`. "
        "When the user confirms or corrects a project rule, or implementation changes documented behavior, update the owning document in place "
        "(use `/trellis-remember` or `trellis-update-spec`), unless asked not to save. Journal entries are optional.\n"
        "</guidelines>\n\n"
        "<ready>\nContext loaded.\n</ready>\n"
    )
    if len(text) > MAX_CHARS:
        return text[: MAX_CHARS - 64].rstrip() + "\n[Trellis context truncated]\n</ready>\n"
    return text


def main() -> int:
    try:
        if os.environ.get("TRELLIS_HOOKS") == "0" or os.environ.get("TRELLIS_DISABLE_HOOKS") == "1":
            sys.stdout.write("{}\n")
            return 0
        cwd = Path(os.environ.get("SNOW_CWD") or os.getcwd())
        repo = _find_repo_root(cwd)
        if not (repo / ".trellis").is_dir():
            sys.stdout.write("{}\n")
            return 0
        context = build_context(repo)
        log_dir = repo / ".snow" / "log"
        try:
            log_dir.mkdir(parents=True, exist_ok=True)
            (log_dir / "trellis-context.txt").write_text(context, encoding="utf-8")
        except Exception:
            pass
        payload = {
            "additionalContext": context,
            "display": "Trellis session context injected (.snow/log/trellis-context.txt)",
        }
        sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
        return 0
    except Exception:
        sys.stdout.write(json.dumps({"additionalContext": "", "display": "Trellis hook skipped"}) + "\n")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
