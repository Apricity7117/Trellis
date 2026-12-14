#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
轻量任务与会话计划管理脚本（保留 .trellis/tasks/ 与 .trellis/tasks/archive/YYYY-MM/ 目录结构）。

子命令:
    python3 task.py create "<title>" [--slug <slug>] [--host claude|codex] [--no-select]
    python3 task.py list [--offset N]
    python3 task.py list-archive [YYYY-MM]
    python3 task.py select --host claude|codex --source <path>
    python3 task.py selected --host claude|codex
    python3 task.py unselect --host claude|codex [--source <path>]
    python3 task.py archive <task-dir-or-plan-path> [--no-commit]
"""

from __future__ import annotations

import argparse
import codecs
import hashlib
import json
import os
import re
import shutil
import stat
import sys
import tempfile
from datetime import datetime
from pathlib import Path, PureWindowsPath
from typing import Any

# 防止钩子导入脚本时在项目内生成 __pycache__
sys.dont_write_bytecode = True

from common.config import get_session_auto_commit
from common.git import run_git
from common.paths import DIR_ARCHIVE, DIR_TASKS, DIR_WORKFLOW, get_repo_root
from common.recording_lock import recording_lock
from common.safe_commit import safe_git_add

MAX_BYTES = 1_000_000
MAX_EXCERPT_CHARS = 320
DISCOVERY_ENTRIES = 100
DISCOVERY_PREFIX_BYTES = 4_096

TASKS = Path(DIR_WORKFLOW) / DIR_TASKS
ARCHIVE = TASKS / DIR_ARCHIVE
MATERIALS = ("task_plan.md", "findings.md", "progress.md")
LEGACY_PLAN_FALLBACK = "prd.md"
HOST_IDS = {
    "claude": "CLAUDE_CODE_SESSION_ID",
    "codex": "CODEX_THREAD_ID",
    "antigravity": "ANTIGRAVITY_CONVERSATION_ID",
}


class RecordError(Exception):
    """任务与计划记录操作的可预期结构化错误。"""

    def __init__(self, status: str, detail: str, source: str | None = None):
        super().__init__(detail)
        self.status = status
        self.source = source


def checked_location(root: Path, target: Path, *, directory: bool = False) -> Path:
    """逐级校验目标路径未跨越符号链接或嵌套项目根目录。"""
    path = root
    for part in target.relative_to(root).parts:
        path = path / part
        if path.is_symlink() or path.resolve() != path:
            raise RecordError("invalid_source", "Source crosses a symbolic link.")
        if (directory or path != target) and ((path / ".git").exists() or (path / ".trellis").is_dir()):
            raise RecordError("invalid_source", "Source belongs to a nested project.")
    return path


def checked_path(root: Path, source: str) -> Path:
    """校验项目内相对 Markdown 路径格式与安全性。"""
    parts = source.split("/")
    if (
        not source
        or "\\" in source
        or Path(source).suffix.lower() != ".md"
        or any(
            p in ("", ".", "..")
            or p.casefold() == ".git"
            or ":" in p
            or "\0" in p
            or PureWindowsPath(p).is_reserved()
            for p in parts
        )
    ):
        raise RecordError("invalid_source", "Use a project-relative Markdown path.")
    return checked_location(root, root / source)


def read_bytes(path: Path, *, prefix_bytes: int | None = None) -> tuple[bytes, bool]:
    """基于同一普通文件描述符受限读取字节内容，返回 (数据, 是否截断/超限)。"""
    if not stat.S_ISREG(path.lstat().st_mode):
        raise RecordError("invalid_source", "Source must be a regular file.")
    flags = (
        os.O_RDONLY
        | getattr(os, "O_NOFOLLOW", 0)
        | getattr(os, "O_NONBLOCK", 0)
        | getattr(os, "O_BINARY", 0)
    )
    with os.fdopen(os.open(path, flags), "rb") as handle:
        info = os.fstat(handle.fileno())
        if not stat.S_ISREG(info.st_mode):
            raise RecordError("invalid_source", "Source must be a regular file.")
        if prefix_bytes is None and info.st_size > MAX_BYTES:
            return b"", True
        limit = MAX_BYTES if prefix_bytes is None else prefix_bytes
        data = handle.read(limit + 1)
    return data[:limit], len(data) > limit


def decode(data: bytes, *, complete: bool = True) -> str:
    """增量解码 UTF-8 字节流。"""
    try:
        return codecs.getincrementaldecoder("utf-8")().decode(data, final=complete)
    except UnicodeDecodeError as exc:
        raise RecordError("invalid_source", "Source must be UTF-8.") from exc


def _slugify(text: str) -> str:
    """将标题规范化为小写 kebab-case 任务目录标识。"""
    cleaned = re.sub(r"[^a-zA-Z0-9\u4e00-\u9fff]+", "-", text.strip().lower()).strip("-")
    cleaned = re.sub(r"-{2,}", "-", cleaned)
    return cleaned[:48].rstrip("-") or "task"


def _resolve_plan_source(root: Path, raw_source: str) -> str:
    """将传入的计划路径或任务目录解析为标准项目相对 Markdown 路径。"""
    normalized = raw_source.strip().replace("\\", "/").rstrip("/")
    if not normalized:
        raise RecordError("invalid_source", "Source path is required.")
    if not normalized.lower().endswith(".md"):
        candidate_dir = root / normalized
        if not candidate_dir.is_dir():
            # 允许直接传任务目录短名（如 12-14-my-task）
            alt_dir = root / TASKS / normalized
            if alt_dir.is_dir():
                normalized = (TASKS / normalized).as_posix()
                candidate_dir = alt_dir
        if candidate_dir.is_dir():
            if (candidate_dir / MATERIALS[0]).is_file():
                return f"{normalized}/{MATERIALS[0]}"
            if (candidate_dir / LEGACY_PLAN_FALLBACK).is_file():
                return f"{normalized}/{LEGACY_PLAN_FALLBACK}"
            raise RecordError(
                "invalid_source",
                f"No {MATERIALS[0]} or {LEGACY_PLAN_FALLBACK} found in {normalized}.",
            )
    return normalized


def list_plans(root: Path, offset: int = 0) -> dict[str, Any]:
    """分页只读扫描 `.trellis/tasks/` 下的活跃任务（自动跳过 `archive/`）。

    Args:
        root: 项目根目录路径。
        offset: 目录扫描偏移量，用于续扫超出一批上限的条目。

    Returns:
        包含候选任务列表、问题条目及分页元数据的字典。
    """
    if offset < 0:
        raise RecordError("invalid_offset", "Use a non-negative directory entry offset.")
    tasks_abs = root / TASKS
    if not tasks_abs.exists():
        return {
            "status": "listed",
            "offset": offset,
            "scanned_entries": 0,
            "truncated": False,
            "candidates": [],
            "issues": [],
        }
    tasks_dir = checked_location(root, tasks_abs, directory=True)
    candidates: list[dict[str, str]] = []
    issues: list[dict[str, str]] = []
    scanned = 0
    truncated = False
    with os.scandir(tasks_dir) as entries:
        for index, entry in enumerate(entries):
            if index < offset:
                continue
            if scanned == DISCOVERY_ENTRIES:
                truncated = True
                break
            scanned += 1
            if entry.name == DIR_ARCHIVE or entry.name.startswith("."):
                continue
            path = TASKS / entry.name
            try:
                if entry.is_symlink():
                    raise RecordError("invalid_source", "Source crosses a symbolic link.")
                if entry.is_dir(follow_symlinks=False):
                    primary = path / MATERIALS[0]
                    legacy = path / LEGACY_PLAN_FALLBACK
                    if (root / primary).exists() or (root / primary).is_symlink():
                        path = primary
                    elif (root / legacy).exists() or (root / legacy).is_symlink():
                        path = legacy
                    else:
                        path = primary
                elif path.suffix.lower() != ".md":
                    continue
                data, partial = read_bytes(
                    checked_path(root, path.as_posix()),
                    prefix_bytes=DISCOVERY_PREFIX_BYTES,
                )
                prefix = decode(data, complete=not partial)
                first_line = next((line.strip() for line in prefix.splitlines() if line.strip()), "")
                candidates.append({"source": path.as_posix(), "first_line": first_line[:MAX_EXCERPT_CHARS]})
            except FileNotFoundError:
                issues.append({"source": path.as_posix(), "status": "missing"})
            except (RecordError, OSError) as exc:
                status = exc.status if isinstance(exc, RecordError) else "read_failed"
                issues.append({"source": path.as_posix(), "status": status, "detail": str(exc)})
    return {
        "status": "listed",
        "offset": offset,
        "scanned_entries": scanned,
        "truncated": truncated,
        **({"next_offset": offset + scanned} if truncated else {}),
        "candidates": sorted(candidates, key=lambda c: c["source"]),
        "issues": sorted(issues, key=lambda i: i["source"]),
    }


def list_archived_plans(root: Path, month: str | None = None) -> dict[str, Any]:
    """只读列出 `.trellis/tasks/archive/` 下按月归档的任务计划。"""
    archive_abs = root / ARCHIVE
    if not archive_abs.is_dir():
        return {"status": "listed", "archived": []}
    checked_location(root, archive_abs, directory=True)

    archived: list[dict[str, str]] = []
    months = [archive_abs / month] if month else sorted(archive_abs.iterdir(), reverse=True)
    for month_dir in months:
        if not month_dir.is_dir() or month_dir.is_symlink() or month_dir.name.startswith("."):
            continue
        for entry in sorted(month_dir.iterdir()):
            if entry.is_symlink() or entry.name.startswith("."):
                continue
            rel_base = ARCHIVE / month_dir.name / entry.name
            plan_rel: Path | None = None
            if entry.is_dir():
                if (entry / MATERIALS[0]).is_file():
                    plan_rel = rel_base / MATERIALS[0]
                elif (entry / LEGACY_PLAN_FALLBACK).is_file():
                    plan_rel = rel_base / LEGACY_PLAN_FALLBACK
            elif entry.suffix.lower() == ".md":
                plan_rel = rel_base
            first_line = ""
            if plan_rel is not None:
                try:
                    data, partial = read_bytes(
                        checked_path(root, plan_rel.as_posix()),
                        prefix_bytes=DISCOVERY_PREFIX_BYTES,
                    )
                    prefix = decode(data, complete=not partial)
                    first_line = next(
                        (line.strip() for line in prefix.splitlines() if line.strip()),
                        "",
                    )[:MAX_EXCERPT_CHARS]
                except (RecordError, OSError):
                    first_line = ""
            archived.append(
                {
                    "month": month_dir.name,
                    "task": rel_base.as_posix(),
                    "source": plan_rel.as_posix() if plan_rel else rel_base.as_posix(),
                    "first_line": first_line,
                }
            )
    return {"status": "listed", "archived": archived}


def selection_path(root: Path, host: str, session_id: str | None) -> Path:
    """计算宿主当前会话计划绑定文件路径（隔离不同检出目录与会话）。"""
    if host not in HOST_IDS or not session_id or not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", session_id):
        raise RecordError("unavailable", "No verified host session identity. Use the explicit plan path.")
    key = hashlib.sha256((str(root) + "\0" + session_id).encode()).hexdigest()
    return checked_location(root, root / ".trellis" / ".runtime" / "plan-sessions" / host / (key + ".json"))


def selected_source(binding: Path) -> str | None:
    """读取会话绑定文件中保存的计划相对路径。"""
    try:
        data, oversized = read_bytes(binding)
    except FileNotFoundError:
        return None
    if oversized:
        raise RecordError("invalid_source", "Session selection exceeds its read budget.")
    try:
        value = json.loads(decode(data))
    except ValueError as exc:
        raise RecordError("invalid_source", "Unreadable session selection.") from exc
    if not isinstance(value, dict) or not isinstance(value.get("source"), str):
        raise RecordError("invalid_source", "Unreadable session selection.")
    return value["source"]


def plan_excerpt(text: str) -> tuple[str, bool]:
    """提取无歧义的计划标题与当前状态/下一步段落；遇复杂或歧义结构时省略并要求读原文。"""
    if "<!--" in text:
        return "", True
    title = ""
    sections: list[list[str]] = []
    active: list[str] | None = None
    fence = ""
    details_depth = 0
    historical_document = False
    labels: set[str] = set()
    ambiguous = False
    outside_sections = False
    current_heading = re.compile(
        r"current (?:state|status)(?: and next (?:action|step))?|"
        r"next (?:action|steps?)|当前(?:状态|进度|工作|结论)(?:[与和及、]下一步)?|"
        r"现状|下一步(?:行动|动作)?",
        re.I,
    )
    for raw in text.splitlines():
        stripped = raw.strip()
        if active is None and stripped and not stripped.startswith("#"):
            outside_sections = True
        marker = re.match(r"^(`{3,}|~{3,})", stripped)
        if marker:
            token = marker[1]
            if not fence:
                fence = token
            elif token[0] == fence[0] and len(token) >= len(fence):
                fence = ""
            if active is not None:
                active.append(raw)
            continue
        if fence:
            if active is not None:
                active.append(raw)
            continue
        folds = re.findall(r"<(/?)details(?=[\s>]|$)", raw, re.I)
        if details_depth or folds:
            if active is not None:
                ambiguous = True
            for closing in folds:
                if closing and not details_depth:
                    ambiguous = True
                else:
                    details_depth += -1 if closing else 1
            continue
        heading = re.match(r"^(#{1,6})\s+(.+?)(?:\s+#+)?\s*$", raw)
        if heading and len(heading[1]) <= 2:
            follows_section = active is not None
            active = None
            label = heading[2]
            if len(heading[1]) == 1:
                historical_document = bool(re.search(r"history|historical|archive|历史|归档", label, re.I))
            if not historical_document and current_heading.fullmatch(label):
                keys = {"next"} if re.match(r"next|下一步", label, re.I) else {"current"}
                if re.search(r" and next |[与和及、]下一步", label, re.I):
                    keys.add("next")
                if sections and not follows_section:
                    ambiguous = True
                ambiguous = ambiguous or bool(keys & labels)
                labels.update(keys)
                active = [raw]
                sections.append(active)
            elif not title and not sections and len(heading[1]) == 1:
                title = label
            else:
                outside_sections = True
        elif active is not None and not re.fullmatch(r"<a\b[^>]*>\s*</a\s*>", stripped, re.I):
            active.append(raw)
    excerpt = title if len(title) <= MAX_EXCERPT_CHARS else ""
    if (
        len(title) > MAX_EXCERPT_CHARS
        or not sections
        or ambiguous
        or details_depth
        or fence
        or ("current" not in labels and outside_sections)
        or any(not any(line.strip() for line in section[1:]) for section in sections)
    ):
        return excerpt, True
    blocks = ["\n".join(section).strip() for section in sections]
    preview = "\n\n".join(filter(None, [excerpt, *blocks]))
    if len(preview) > MAX_EXCERPT_CHARS:
        return excerpt, True
    return preview, False


def restore_plan(root: Path, host: str, session_id: str | None) -> dict[str, Any]:
    """恢复当前会话绑定的计划路径及安全摘录（供会话启动钩子与 CLI 共用）。"""
    binding = selection_path(root, host, session_id)
    source = selected_source(binding)
    if source is None:
        return {"status": "unbound"}
    try:
        data, oversized = read_bytes(checked_path(root, source))
        text = "" if oversized else decode(data)
    except FileNotFoundError:
        return {"status": "missing", "source": source}
    except RecordError as exc:
        raise RecordError(exc.status, str(exc), source) from exc
    except OSError as exc:
        raise RecordError("read_failed", str(exc), source) from exc
    excerpt, omitted = plan_excerpt(text)
    return {
        "status": "selected",
        "source": source,
        "excerpt": excerpt,
        "excerpt_omitted": oversized or omitted,
    }


def change_selection(
    root: Path,
    host: str,
    source: str | None,
    operation: str,
    receipt: dict[str, Any],
) -> None:
    """在进程锁保护下原子更新或解除当前会话的计划绑定。"""
    binding = selection_path(root, host, os.environ.get(HOST_IDS[host]))
    with recording_lock(root):
        current = selected_source(binding)
        if operation == "unselect":
            if current is None or (source is not None and current != source):
                receipt.update(status="unchanged", publication="not_committed")
                return
            binding.unlink()
            receipt.update(source=current, status="unselected", publication="committed")
            return
        if source is None:
            raise RecordError("invalid_source", "Use --source to specify the plan Markdown path.")
        resolved_source = _resolve_plan_source(root, source)
        receipt["source"] = resolved_source
        path = checked_path(root, resolved_source)
        if (
            path.parent.parent == root / TASKS
            and path.name in MATERIALS[1:]
            and (path.parent / MATERIALS[0]).is_file()
        ):
            raise RecordError("invalid_source", "Select this task's task_plan.md.")
        data, oversized = read_bytes(path)
        if not oversized:
            decode(data)
        if current == resolved_source:
            receipt.update(status="selected", publication="not_committed")
            return
        binding.parent.mkdir(parents=True, exist_ok=True)
        fd, name = tempfile.mkstemp(dir=binding.parent)
        temp = Path(name)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                json.dump({"source": resolved_source}, handle, ensure_ascii=False)
                handle.flush()
                os.fsync(handle.fileno())
            checked_location(root, binding)
            receipt["publication"] = "unknown"
            os.replace(temp, binding)
            receipt.update(status="selected", publication="committed")
        finally:
            temp.unlink(missing_ok=True)


def create_task(
    root: Path,
    title: str,
    slug: str | None,
    host: str | None,
    no_select: bool,
    receipt: dict[str, Any],
) -> None:
    """在 `.trellis/tasks/<MM-DD-slug>/task_plan.md` 创建轻量计划骨架。"""
    raw_slug = slug.strip() if slug else _slugify(title)
    if not raw_slug or "/" in raw_slug or "\\" in raw_slug or raw_slug in (".", "..", DIR_ARCHIVE):
        raise RecordError("invalid_source", "Invalid task slug.")
    if re.match(r"^\d{2}-\d{2}-", raw_slug):
        dir_name = raw_slug
    else:
        dir_name = f"{datetime.now().strftime('%m-%d')}-{raw_slug}"
    task_rel = TASKS / dir_name
    plan_rel = task_rel / MATERIALS[0]
    task_abs = root / task_rel
    if task_abs.exists():
        raise RecordError("already_exists", f"Task already exists: {task_rel.as_posix()}", plan_rel.as_posix())
    # 检查归档目录是否存在同名任务目录，避免重名混淆
    archive_abs = root / ARCHIVE
    if archive_abs.is_dir():
        for month_dir in archive_abs.iterdir():
            if month_dir.is_dir() and (month_dir / dir_name).exists():
                raise RecordError(
                    "already_exists",
                    f"Task name already exists in archive: {(ARCHIVE / month_dir.name / dir_name).as_posix()}",
                    plan_rel.as_posix(),
                )
    (root / TASKS).mkdir(parents=True, exist_ok=True)
    checked_location(root, root / TASKS, directory=True)
    task_abs.mkdir(parents=True, exist_ok=False)
    skeleton = (
        f"# {title.strip()}\n\n"
        "## Current state and next action\n\n"
        "Planning. Clarify scope, governing sources, and acceptance before implementation.\n\n"
        "## Scope and decisions\n\n"
        "- Goal:\n"
        "- Out of scope:\n\n"
        "## Acceptance criteria\n\n"
        "- [ ] Define observable verification and evidence.\n"
    )
    plan_abs = root / plan_rel
    plan_abs.write_text(skeleton, encoding="utf-8")
    receipt.update(status="created", task=task_rel.as_posix(), source=plan_rel.as_posix())

    # 若当前环境存在可信宿主会话且未显式禁用，自动绑定该计划
    effective_host = host
    if not effective_host and not no_select:
        for candidate_host, env_var in HOST_IDS.items():
            if os.environ.get(env_var):
                effective_host = candidate_host
                break
    if effective_host and not no_select and os.environ.get(HOST_IDS[effective_host]):
        bind_receipt: dict[str, Any] = {}
        change_selection(root, effective_host, plan_rel.as_posix(), "select", bind_receipt)
        receipt["selection"] = bind_receipt.get("status", "selected")


def _clear_bindings_for_task(root: Path, task_prefix: str) -> int:
    """归档任务后清理所有指向该任务的会话绑定文件。"""
    cleared = 0
    sessions_root = root / ".trellis" / ".runtime" / "plan-sessions"
    if sessions_root.is_dir():
        for binding in sessions_root.rglob("*.json"):
            if binding.is_symlink() or not binding.is_file():
                continue
            try:
                source = selected_source(binding)
            except (RecordError, OSError):
                continue
            if source and (source == task_prefix or source.startswith(f"{task_prefix}/")):
                binding.unlink(missing_ok=True)
                cleared += 1
    return cleared


def archive_task(root: Path, target: str, no_commit: bool, receipt: dict[str, Any]) -> None:
    """将活跃任务目录移入 `.trellis/tasks/archive/YYYY-MM/<name>` 并清理对应会话绑定。"""
    normalized = target.strip().replace("\\", "/").rstrip("/")
    if not normalized:
        raise RecordError("invalid_source", "Task path or name is required.")

    # 支持传入 task_plan.md/prd.md 路径、完整相对目录或短目录名
    if normalized.lower().endswith(".md"):
        candidate_rel = Path(normalized)
        if candidate_rel.parent == TASKS:
            task_rel = candidate_rel
        elif candidate_rel.parent.parent == TASKS:
            task_rel = candidate_rel.parent
        else:
            raise RecordError("invalid_source", "Target must be under .trellis/tasks/.")
    else:
        candidate_rel = Path(normalized)
        if candidate_rel.parent == TASKS:
            task_rel = candidate_rel
        elif len(candidate_rel.parts) == 1:
            task_rel = TASKS / candidate_rel.name
        else:
            raise RecordError("invalid_source", "Target must be under .trellis/tasks/.")

    if task_rel.name in ("", ".", "..", DIR_ARCHIVE) or task_rel.name.startswith("."):
        raise RecordError("invalid_source", "Cannot archive this path.")

    src_abs = checked_location(root, root / task_rel, directory=(root / task_rel).is_dir())
    if not src_abs.exists():
        raise RecordError("not_found", f"Task not found: {task_rel.as_posix()}", task_rel.as_posix())

    month = datetime.now().strftime("%Y-%m")
    dest_month_rel = ARCHIVE / month
    dest_rel = dest_month_rel / task_rel.name
    dest_month_abs = root / dest_month_rel
    dest_abs = root / dest_rel
    if dest_abs.exists():
        raise RecordError("already_exists", f"Archive destination already exists: {dest_rel.as_posix()}", dest_rel.as_posix())

    with recording_lock(root):
        dest_month_abs.mkdir(parents=True, exist_ok=True)
        checked_location(root, dest_month_abs, directory=True)
        shutil.move(str(src_abs), str(dest_abs))
        cleared = _clear_bindings_for_task(root, task_rel.as_posix())

    committed = False
    if not no_commit and get_session_auto_commit(root):
        safe_git_add([dest_rel.as_posix()], repo_root=root)
        run_git(["add", "-u", "--", task_rel.as_posix()], cwd=root)
        ret, _, _ = run_git(["commit", "-m", f"chore(task): archive {task_rel.name}"], cwd=root)
        committed = ret == 0

    receipt.update(
        status="archived",
        source=task_rel.as_posix(),
        destination=dest_rel.as_posix(),
        cleared_bindings=cleared,
        committed=committed,
    )


def main() -> int:
    """命令行主入口，始终输出结构化 JSON 回执。"""
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="operation", required=True)

    p_create = commands.add_parser("create", help="Create a lightweight task plan under .trellis/tasks/.")
    p_create.add_argument("title", help="Task title")
    p_create.add_argument("--slug", help="Optional directory slug (defaults to slugified title)")
    p_create.add_argument("--host", choices=HOST_IDS, help="Optional host identity to auto-select")
    p_create.add_argument("--no-select", action="store_true", help="Do not bind the created plan to this session")

    p_list = commands.add_parser("list", help="List candidate plans under .trellis/tasks/ (skips archive/).")
    p_list.add_argument("--offset", type=int, default=0, help="Continue at next_offset from a previous list.")

    p_list_archive = commands.add_parser("list-archive", help="List archived tasks under .trellis/tasks/archive/.")
    p_list_archive.add_argument("month", nargs="?", help="Optional YYYY-MM filter")

    for name in ("select", "start", "selected", "current", "unselect", "finish"):
        p_sel = commands.add_parser(name)
        p_sel.add_argument("--host", choices=HOST_IDS, required=True)
        if name in ("select", "start"):
            p_sel.add_argument("--source", dest="source_opt", help="Project-relative plan path")
            p_sel.add_argument("source_pos", nargs="?", help="Optional positional plan path")
        elif name in ("unselect", "finish"):
            p_sel.add_argument("--source", dest="source_opt", help="Optional plan path guard")

    p_archive = commands.add_parser("archive", help="Archive a completed task to .trellis/tasks/archive/YYYY-MM/.")
    p_archive.add_argument("target", help="Task directory or plan path under .trellis/tasks/")
    p_archive.add_argument("--no-commit", action="store_true", help="Do not auto-commit archive move")

    args = parser.parse_args()
    root = get_repo_root()
    op = args.operation
    normalized_op = {"start": "select", "current": "selected", "finish": "unselect"}.get(op, op)
    receipt: dict[str, Any] = {"root": str(root)}
    writing = normalized_op in ("create", "select", "unselect", "archive")
    if normalized_op == "list":
        receipt.update(
            scope=[".trellis/tasks/*.md", ".trellis/tasks/*/task_plan.md", ".trellis/tasks/*/prd.md"],
            entry_limit=DISCOVERY_ENTRIES,
        )
    if normalized_op in ("select", "unselect"):
        raw_src = getattr(args, "source_opt", None) or getattr(args, "source_pos", None)
        if raw_src:
            receipt["source"] = raw_src
        receipt["publication"] = "not_committed"

    ok = False
    try:
        if not (root / ".trellis").is_dir() or (root / ".trellis").is_symlink():
            raise RecordError("invalid_source", "Current checkout is not initialized.")
        if normalized_op == "create":
            create_task(root, args.title, args.slug, args.host, args.no_select, receipt)
        elif normalized_op == "list":
            receipt.update(list_plans(root, args.offset))
        elif normalized_op == "list-archive":
            receipt.update(list_archived_plans(root, args.month))
        elif normalized_op in ("select", "unselect"):
            raw_src = getattr(args, "source_opt", None) or getattr(args, "source_pos", None)
            change_selection(root, args.host, raw_src, normalized_op, receipt)
        elif normalized_op == "selected":
            receipt.update(restore_plan(root, args.host, os.environ.get(HOST_IDS[args.host])))
        elif normalized_op == "archive":
            archive_task(root, args.target, args.no_commit, receipt)
        ok = True
    except RecordError as exc:
        receipt.update(status=exc.status, detail=str(exc))
        if exc.source:
            receipt["source"] = exc.source
    except TimeoutError as exc:
        receipt.update(status="lock_timeout", detail=str(exc))
    except FileNotFoundError as exc:
        receipt.update(status="not_found", detail=str(exc))
    except RecursionError:
        receipt.update(status="invalid_source", detail="Unreadable session selection.")
    except OSError as exc:
        receipt.update(status="write_failed" if writing else "read_failed", detail=str(exc))

    reply = json.dumps(receipt, ensure_ascii=False) + "\n"
    sys.stdout.buffer.write(reply.encode("utf-8", errors="backslashreplace"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
