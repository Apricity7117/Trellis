#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
瘦身会话启动钩子：注入受预算约束的知识目录、当前会话计划绑定与压缩后交接指引。
"""
from __future__ import annotations

import warnings
warnings.filterwarnings("ignore")

import hashlib
import json
import os
import re
import shlex
import subprocess
import sys

# 防止钩子导入脚本时在项目目录生成 __pycache__
sys.dont_write_bytecode = True

from datetime import datetime, timezone
from html import escape
from io import StringIO
from pathlib import Path
import tempfile
from typing import BinaryIO, Iterator


def _normalize_windows_shell_path(path_str: str) -> str:
    """将 Windows 下 MSYS/Cygwin/WSL 风格路径转为标准驱动器路径。"""
    if not isinstance(path_str, str) or not path_str:
        return path_str
    if not sys.platform.startswith("win"):
        return path_str

    p = path_str.strip()
    if re.match(r"^[A-Za-z]:[\\/]", p):
        return p
    m = re.match(r"^/([A-Za-z])/(.*)", p)
    if m:
        rest = m.group(2).replace("/", "\\")
        return f"{m.group(1).upper()}:\\{rest}"
    m = re.match(r"^/cygdrive/([A-Za-z])/(.*)", p)
    if m:
        rest = m.group(2).replace("/", "\\")
        return f"{m.group(1).upper()}:\\{rest}"
    m = re.match(r"^/mnt/([A-Za-z])/(.*)", p)
    if m:
        rest = m.group(2).replace("/", "\\")
        return f"{m.group(1).upper()}:\\{rest}"
    return path_str


MAX_CONTEXT_CHARS = 4000
_LAST_PROJECT_DIR: Path | None = None


def _resolve_project_dir(start: Path) -> Path:
    """向上定位最近的项目根目录（`.trellis` 或 `.git` 边界）。"""
    current = start.resolve()
    while True:
        trellis = current / ".trellis"
        if trellis.is_dir() and not trellis.is_symlink():
            return current
        marker = current / ".git"
        if marker.exists():
            return current if marker.is_file() or (marker / "HEAD").is_file() else start.resolve()
        if current == current.parent:
            return start.resolve()
        current = current.parent


def _antigravity_install_dir() -> Path | None:
    """检查当前脚本是否从 Antigravity `.agents/hooks/trellis/session-start.py` 执行。"""
    script = Path(__file__).absolute()
    if script.parts[-4:] == (".agents", "hooks", "trellis", "session-start.py"):
        return script.parents[3]
    if script.parts[-3:] == (".agent", "hooks", "session-start.py"):
        return script.parents[2]
    return None


def _workspace_dir(value: object) -> Path | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        path = Path(_normalize_windows_shell_path(value))
        if path.is_absolute() and path.is_dir():
            return path.resolve()
    except (OSError, RuntimeError, ValueError):
        pass
    return None


def _antigravity_project_dir(install_dir: Path, hook_input: dict) -> Path | None:
    """校验 Antigravity 钩子事件归属当前安装根目录，防止跨工作区误触发。"""
    owner = install_dir.resolve()
    if not Path(__file__).resolve().is_relative_to(owner):
        return None
    paths = hook_input.get("workspacePaths")
    if not isinstance(paths, list) or not paths:
        # 兼容仅传 cwd 的调用
        cwd_only = _workspace_dir(hook_input.get("cwd"))
        if cwd_only and _resolve_project_dir(cwd_only) == owner:
            return owner
        return None
    workspaces: list[Path] = []
    for value in paths:
        workspace = _workspace_dir(value)
        if workspace is None:
            return None
        workspaces.append(workspace)

    cwd = hook_input.get("cwd")
    if cwd is not None and cwd != "":
        current = _workspace_dir(cwd)
        if (
            current is None
            or not any(current.is_relative_to(workspace) for workspace in workspaces)
            or _resolve_project_dir(current) != owner
        ):
            return None
    elif {_resolve_project_dir(workspace) for workspace in workspaces} != {owner}:
        return None
    return owner


# Windows 强制 UTF-8 标准流，避免中文路径与摘要报错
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
                setattr(sys, _stream_name, _io.TextIOWrapper(_stream.detach(), encoding="utf-8", errors="replace"))
            except Exception:
                pass


def should_skip_injection() -> bool:
    """检测显式禁用开关或非交互模式环境变量。"""
    if os.environ.get("TRELLIS_HOOKS") == "0":
        return True
    if os.environ.get("TRELLIS_DISABLE_HOOKS") == "1":
        return True
    non_interactive_vars = (
        "ANTIGRAVITY_NON_INTERACTIVE",
        "CLAUDE_NON_INTERACTIVE",
        "QODER_NON_INTERACTIVE",
        "FACTORY_NON_INTERACTIVE",
        "CURSOR_NON_INTERACTIVE",
        "GEMINI_NON_INTERACTIVE",
        "KIRO_NON_INTERACTIVE",
        "COPILOT_NON_INTERACTIVE",
        "TRAE_NON_INTERACTIVE",
        "ZCODE_NON_INTERACTIVE",
    )
    return any(os.environ.get(var) == "1" for var in non_interactive_vars)


def _repo_relative(repo_root: Path, path: Path) -> str:
    try:
        return path.relative_to(repo_root).as_posix()
    except ValueError:
        return str(path)


def _run_git(repo_root: Path, args: list[str]) -> str:
    try:
        result = subprocess.run(
            ["git", *args],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=3,
            cwd=str(repo_root),
        )
    except (subprocess.TimeoutExpired, FileNotFoundError, PermissionError):
        return ""
    if result.returncode != 0:
        return ""
    return result.stdout.strip()


def _format_git_state(repo_root: Path) -> str:
    branch = _run_git(repo_root, ["branch", "--show-current"]) or "(detached)"
    dirty_lines = [
        line for line in _run_git(repo_root, ["status", "--porcelain"]).splitlines()
        if line.strip()
    ]
    dirty_text = "clean" if not dirty_lines else f"dirty {len(dirty_lines)} paths"
    return f"Git: branch {branch}; {dirty_text}."


# 优先识别各宿主专属环境变量，CLAUDE_PROJECT_DIR 放最后以避免兼容别名误判
PROJECT_DIR_ENV = {
    "ZCODE_PROJECT_DIR": "zcode",
    "CURSOR_PROJECT_DIR": "cursor",
    "CODEX_PROJECT_DIR": "codex",
    "CODEBUDDY_PROJECT_DIR": "codebuddy",
    "FACTORY_PROJECT_DIR": "droid",
    "GEMINI_PROJECT_DIR": "gemini",
    "QODER_PROJECT_DIR": "qoder",
    "KIRO_PROJECT_DIR": "kiro",
    "COPILOT_PROJECT_DIR": "copilot",
    "TRAE_PROJECT_DIR": "trae",
    "CLAUDE_PROJECT_DIR": "claude",
}


def _detect_platform(input_data: dict) -> str | None:
    if _antigravity_install_dir() is not None:
        return "antigravity"
    if isinstance(input_data.get("cursor_version"), str):
        return "cursor"
    script_parts = set(Path(sys.argv[0]).parts)
    if ".trae" in script_parts or (
        os.environ.get("TRAE_ENV_FILE") and os.environ.get("TRAE_PROJECT_DIR")
    ):
        return "trae"
    for env_name, platform in PROJECT_DIR_ENV.items():
        if os.environ.get(env_name):
            return platform
    for dir_name, platform in (
        (".claude", "claude"),
        (".cursor", "cursor"),
        (".codex", "codex"),
        (".gemini", "gemini"),
        (".qoder", "qoder"),
        (".codebuddy", "codebuddy"),
        (".factory", "droid"),
        (".kiro", "kiro"),
        (".trae", "trae"),
        (".zcode", "zcode"),
        (".github", "copilot"),
    ):
        if dir_name in script_parts:
            return platform
    return None


def _resolve_context_key(trellis_dir: Path, input_data: dict, platform: str | None) -> str | None:
    scripts_dir = trellis_dir / "scripts"
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))
    from common.active_task import resolve_context_key  # type: ignore[import-not-found]

    return resolve_context_key(
        input_data,
        platform=platform,
        allow_environment_context=platform not in {"antigravity", "trae"},
    )


def _last_context_key_export(env_file: str) -> str | None:
    last_export = None
    try:
        with open(env_file, "r", encoding="utf-8", errors="replace") as handle:
            for raw_line in handle:
                stripped = raw_line.strip()
                if stripped.startswith("export TRELLIS_CONTEXT_ID="):
                    last_export = stripped
    except FileNotFoundError:
        return None
    return last_export


def _persist_context_key_for_bash(context_key: str | None, env_name: str = "CLAUDE_ENV_FILE") -> None:
    """将当前会话标识写入宿主原生环境文件，供后续终端命令复用。"""
    if not context_key:
        return
    env_file = os.environ.get(env_name)
    if not env_file:
        return
    export_line = f"export TRELLIS_CONTEXT_ID={shlex.quote(context_key)}"
    try:
        if _last_context_key_export(env_file) == export_line:
            return
        with open(env_file, "a", encoding="utf-8") as handle:
            handle.write(f"{export_line}\n")
    except OSError:
        pass


def _load_trellis_config(trellis_dir: Path) -> tuple:
    """加载多包配置以过滤规范索引目录。"""
    scripts_dir = trellis_dir / "scripts"
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))
    try:
        from common.config import get_default_package, get_packages, get_spec_scope, is_monorepo  # type: ignore[import-not-found]

        repo_root = trellis_dir.parent
        return (
            is_monorepo(repo_root),
            get_packages(repo_root) or {},
            get_spec_scope(repo_root),
            get_default_package(repo_root),
        )
    except Exception:
        return False, {}, None, None


def _check_legacy_spec(trellis_dir: Path, is_mono: bool, packages: dict) -> str | None:
    if not is_mono or not packages:
        return None
    spec_dir = trellis_dir / "spec"
    if not spec_dir.is_dir():
        return None
    has_legacy = any(
        (spec_dir / name).is_dir() and (spec_dir / name / "index.md").is_file()
        for name in ("backend", "frontend")
    )
    if not has_legacy:
        return None
    missing = [name for name in sorted(packages.keys()) if not (spec_dir / name).is_dir()]
    if not missing:
        return None
    if len(missing) == len(packages):
        return (
            f"[!] Legacy spec structure detected: found `spec/backend/` or `spec/frontend/` "
            f"but no package-scoped `spec/<package>/` directories.\n"
            f"Monorepo packages: {', '.join(sorted(packages.keys()))}"
        )
    return f"[!] Partial spec migration detected: packages {', '.join(missing)} missing `spec/<pkg>/`."


def _resolve_spec_scope(is_mono: bool, packages: dict, scope: object, default_pkg: str | None) -> set | None:
    if not is_mono or not packages or scope is None:
        return None
    if isinstance(scope, str) and scope == "active_task":
        return {default_pkg} if default_pkg and default_pkg in packages else None
    if isinstance(scope, list):
        valid = {entry for entry in scope if entry in packages}
        if valid:
            return valid
        return {default_pkg} if default_pkg and default_pkg in packages else None
    return None


def _collect_spec_index_paths(trellis_dir: Path, allowed_pkgs: set | None) -> list[str]:
    paths: list[str] = []
    guides_index = trellis_dir / "spec" / "guides" / "index.md"
    if guides_index.is_file():
        paths.append(".trellis/spec/guides/index.md")

    spec_dir = trellis_dir / "spec"
    if not spec_dir.is_dir():
        return paths

    for sub in sorted(spec_dir.iterdir()):
        if not sub.is_dir() or sub.name.startswith(".") or sub.name == "guides":
            continue
        if (sub / "index.md").is_file():
            paths.append(f".trellis/spec/{sub.name}/index.md")
            continue
        if allowed_pkgs is not None and sub.name not in allowed_pkgs:
            continue
        for nested in sorted(sub.iterdir()):
            if nested.is_dir() and (nested / "index.md").is_file():
                paths.append(f".trellis/spec/{sub.name}/{nested.name}/index.md")
    return paths


def _session_id_from_hook(
    hook_input: dict,
    keys: tuple[str, ...] = ("session_id", "sessionId", "sessionID", "conversationId", "conversation_id"),
) -> str | None:
    for key in keys:
        value = hook_input.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


def _selected_plan_context(root: Path, platform: str | None, payload: dict) -> str:
    """按可信会话身份恢复选定计划的路径与安全摘录预览。"""
    if platform not in ("claude", "codex", "antigravity") or payload.get("source") == "clear":
        return ""
    session_id = _session_id_from_hook(payload)
    if not session_id or not (root / ".trellis/scripts/task.py").is_file():
        return ""
    cwd = payload.get("cwd")
    if isinstance(cwd, str) and _resolve_project_dir(Path(_normalize_windows_shell_path(cwd)).resolve()) != root:
        return ""
    scripts_dir = root / ".trellis" / "scripts"
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))
    try:
        from task import RecordError, restore_plan  # type: ignore[import-not-found]
    except ImportError:
        return ""
    try:
        selected = restore_plan(root, platform, session_id)
    except RecordError as exc:
        if exc.source:
            return (
                f"\nPreviously selected plan is unreadable: {escape(exc.source)}. "
                "Check the original path and UTF-8 text before continuing."
            )
        return ""
    except OSError:
        return ""
    if selected["status"] == "missing":
        return f"\nPreviously selected plan is missing: {escape(selected['source'])}. Confirm its location."
    if selected["status"] != "selected":
        return ""
    context = (
        f"\nSelected plan: {escape(selected['source'])}"
        "\nOpen the original for scope and conditions before acting."
    )
    if selected.get("excerpt"):
        context += f"\nPlan excerpt (context only; follow the current request): {escape(selected['excerpt'])}"
    if selected.get("excerpt_omitted"):
        context += "\nPlan preview omitted in part or in full."
    return context


def _build_compact_current_state(trellis_dir: Path, spec_index_paths: list[str]) -> str:
    repo_root = trellis_dir.parent
    lines: list[str] = []
    scripts_dir = trellis_dir / "scripts"
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))

    try:
        from common.paths import count_lines, get_active_journal_file, get_developer  # type: ignore[import-not-found]
    except Exception:
        get_active_journal_file = None  # type: ignore[assignment]
        get_developer = None  # type: ignore[assignment]
        count_lines = None  # type: ignore[assignment]

    developer = get_developer(repo_root) if get_developer else None
    lines.append(f"Developer: {developer or '(not initialized)'}")
    lines.append(_format_git_state(repo_root))

    if get_active_journal_file and count_lines:
        journal = get_active_journal_file(repo_root)
        if journal:
            lines.append(
                f"Journal: {_repo_relative(repo_root, journal)}, {count_lines(journal)} / 2000 lines."
            )

    try:
        from common.knowledge_catalog import knowledge_catalog  # type: ignore[import-not-found]
    except ModuleNotFoundError:
        lines.append("Open .trellis/index.md if present, or the relevant .trellis/spec/ index.")
    else:
        entry = knowledge_catalog(repo_root, spec_index_paths)
        if entry:
            lines.append(entry)

    return "\n".join(lines)


def _write_runtime_status(
    trellis_dir: Path,
    platform: str | None,
    status: str,
    output_chars: int = 0,
    error_category: str | None = None,
    content_hash: str | None = None,
    source: str | None = None,
) -> None:
    """写入脱敏钩子运行诊断元信息（永不落盘注入正文）。"""
    try:
        host = {"claude": "claude-code"}.get(platform or "", platform or "unknown")
        target = trellis_dir / ".runtime" / "hooks" / f"{host}.json"
        if not target.resolve().is_relative_to(trellis_dir.parent.resolve()):
            raise OSError("hook diagnostics escape the project")
        target.parent.mkdir(parents=True, exist_ok=True)
        payload: dict[str, object] = {
            "schema": 1,
            "platform": host,
            "last_hook_at": datetime.now(timezone.utc).isoformat(),
            "last_status": status,
            "last_output_chars": max(0, int(output_chars)),
        }
        if error_category:
            payload["last_error_category"] = error_category
        if content_hash:
            payload["last_content_hash"] = content_hash
        if source:
            payload["last_source"] = source
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", dir=target.parent, prefix=".hook-", delete=False
        ) as handle:
            temp = Path(handle.name)
            handle.write(json.dumps(payload, sort_keys=True) + "\n")
        try:
            os.replace(temp, target)
        finally:
            temp.unlink(missing_ok=True)
    except (OSError, TypeError, ValueError):
        print("trellis: hook diagnostic write failed (state-write)", file=sys.stderr)


def _read_context_state(status_path: Path | None) -> dict:
    from common.io import read_json  # type: ignore[import-not-found]

    previous = read_json(status_path) if status_path else None
    return previous if isinstance(previous, dict) else {}


def _save_context_state(path: Path | None, state: dict) -> None:
    if path is None:
        return
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        from common.io import write_json  # type: ignore[import-not-found]

        write_json(path, state)
    except OSError:
        pass


def _reverse_complete_lines(handle: BinaryIO) -> Iterator[bytes]:
    """按 64KB 分块逆序流式读取完整换行结尾的 JSONL 记录。"""
    end = handle.seek(0, os.SEEK_END)
    fragments: list[bytes] = []
    terminated = False
    while end:
        size = min(end, 64 * 1024)
        end -= size
        handle.seek(end)
        block = handle.read(size)
        if len(block) != size:
            return
        parts = block.split(b"\n")
        for part in reversed(parts[1:]):
            if terminated:
                fragments.append(part)
                yield b"".join(reversed(fragments))
                fragments.clear()
            terminated = True
        if terminated:
            fragments.append(parts[0])
    if terminated:
        yield b"".join(reversed(fragments))


def _pending_antigravity_checkpoint(raw_path: object, previous: dict) -> dict | None:
    """检查 Antigravity 对话记录尾部是否存在尚未交接的新上下文压缩检查点。"""
    if not isinstance(raw_path, str):
        return None
    path = Path(raw_path)
    try:
        if not path.is_absolute() or not path.is_file():
            return None
        with path.open("rb") as handle:
            for line in _reverse_complete_lines(handle):
                try:
                    step = json.loads(line)
                except (ValueError, RecursionError):
                    continue
                if not isinstance(step, dict):
                    continue
                if step.get("type") == "PLANNER_RESPONSE":
                    return None
                if step.get("type") == "CHECKPOINT":
                    index = step.get("step_index")
                    index = index if type(index) is int else None
                    saved_step = previous.get("last_checkpoint_step")
                    if isinstance(index, int) and isinstance(saved_step, int) and index < saved_step:
                        return None
                    digest = hashlib.sha256(line.rstrip(b"\r\n")).hexdigest()[:16]
                    if index == saved_step and digest == previous.get("last_checkpoint_hash"):
                        return None
                    return {"last_checkpoint_step": index, "last_checkpoint_hash": digest}
    except (OSError, ValueError):
        pass
    return None


def _deliver_context(
    trellis_dir: Path,
    hook_input: dict,
    platform: str | None,
    context_key: str | None,
    status_path: Path | None,
) -> None:
    previous = _read_context_state(status_path)
    source = hook_input.get("source") if isinstance(hook_input.get("source"), str) else ""
    metadata = previous
    if platform == "antigravity":
        event = hook_input.get("hookEventName", "SessionStart")
        if event == "PreInvocation":
            checkpoint = _pending_antigravity_checkpoint(hook_input.get("transcriptPath"), previous)
            if checkpoint is None:
                print("{}", flush=True)
                return
            metadata = checkpoint
            source = "compact"
        elif event == "SessionStart":
            metadata = {
                key: previous[key]
                for key in ("last_checkpoint_step", "last_checkpoint_hash")
                if key in previous
            }
            source = "startup"
        else:
            print("{}", flush=True)
            return

    is_mono, packages, scope_config, default_pkg = _load_trellis_config(trellis_dir)
    allowed_pkgs = _resolve_spec_scope(is_mono, packages, scope_config, default_pkg)
    spec_index_paths = _collect_spec_index_paths(trellis_dir, allowed_pkgs)

    if platform in {"codex", "zcode"}:
        remember_command = "$trellis-remember"
    elif platform in {"kiro", "antigravity", "droid", "trae", "copilot"}:
        remember_command = "/trellis-remember"
    elif platform in {"cursor", "codebuddy", "qoder", "gemini"}:
        remember_command = "trellis-remember"
    else:
        remember_command = "/trellis:remember"

    output = StringIO()
    output.write(
        "<session-context>\n"
        "Trellis SessionStart context. Orient from .trellis/index.md, spec, research, and active tasks.\n"
        "</session-context>\n"
    )

    selected_context = _selected_plan_context(trellis_dir.parent, platform, hook_input)
    if selected_context:
        output.write(selected_context)
        output.write("\n")
    output.write("\n")

    legacy_warning = _check_legacy_spec(trellis_dir, is_mono, packages)
    if legacy_warning:
        output.write(f"<migration-warning>\n{legacy_warning}\n</migration-warning>\n\n")

    output.write("<current-state>\n")
    output.write(_build_compact_current_state(trellis_dir, spec_index_paths))
    output.write("\n</current-state>\n\n")

    output.write("<guidelines>\n")
    output.write(
        "Before proposing a design or changing behavior, open the relevant entry above (or `.trellis/index.md` / `.trellis/spec/`) "
        "when project knowledge matters. For earlier discussion history on supported platforms, use `trellis mem search` / `trellis mem context`.\n"
        f"When the user confirms or corrects a project rule, or implementation changes documented behavior, update the owning document in place "
        f"(use `{remember_command}` or `trellis-update-spec`), unless asked not to save. Journal entries are optional.\n"
    )

    mem_supported = {"claude", "codex", "opencode", "pi", "devin", "grok", "zcode"}
    if source == "compact":
        hook_label = (
            "invocation"
            if platform == "antigravity" and hook_input.get("hookEventName") == "PreInvocation"
            else "SessionStart"
        )
        if platform in mem_supported:
            session_id = _session_id_from_hook(hook_input)
            if session_id:
                output.write(
                    f"This {hook_label} follows compact. Recover missing details from session `{session_id}` via "
                    f"`trellis mem context {session_id} --platform {platform}` or `trellis mem search <query>`. "
                    f"Save unsaved durable decisions with `{remember_command}`.\n"
                )
            else:
                output.write(
                    f"This {hook_label} follows compact. Recover missing discussion via `trellis mem search <query>` "
                    f"and check `.trellis/tasks/` for the active plan. Save unsaved durable decisions with `{remember_command}`.\n"
                )
        else:
            output.write(
                f"This {hook_label} follows compact. Re-open the active plan under `.trellis/tasks/` and relevant `.trellis/index.md` / `.trellis/spec/` notes. "
                f"Save unsaved durable decisions with `{remember_command}`.\n"
            )
    output.write("</guidelines>\n\n")

    output.write(
        "<ready>\n"
        "Context loaded. Use project knowledge when relevant, follow the active plan when working on a task, and keep docs in sync with confirmed rule or behavior changes.\n"
        "</ready>"
    )

    context_text = output.getvalue()
    if len(context_text) > MAX_CONTEXT_CHARS:
        tail = context_text[context_text.rindex("<ready>"):]
        marker = "\n[Trellis context truncated; open .trellis/index.md or .trellis/spec/]\n"
        budget = MAX_CONTEXT_CHARS - len(marker) - len(tail)
        if selected_context and context_text.index(selected_context) + len(selected_context) > budget:
            locator = (
                f"\nA plan is selected for this session. Recover its original path with "
                f"`python3 .trellis/scripts/task.py selected --host {platform}`.\n"
            )
            context_text = context_text.replace(selected_context, locator, 1)
        head = context_text[:budget]
        context_text = head.rpartition("\n")[0].rstrip() + marker + tail

    content_hash = hashlib.sha256(context_text.encode("utf-8")).hexdigest()[:24]

    if platform == "kiro":
        print(context_text, flush=True)
        _write_runtime_status(
            trellis_dir, platform, "ok", len(context_text), content_hash=content_hash, source=source
        )
        return

    state = {**metadata, "source": source, "content_hash": content_hash}
    if (
        source == "startup"
        and context_key
        and previous.get("source") == source
        and previous.get("content_hash") == content_hash
    ):
        if state != previous:
            _save_context_state(status_path, state)
        _write_runtime_status(
            trellis_dir, platform, "deduped", output_chars=0, content_hash=content_hash, source=source
        )
        print("{}", flush=True)
        return

    result: dict[str, object]
    if platform == "antigravity":
        result = {"injectSteps": [{"systemMessage": {"systemMessage": context_text}}]}
    else:
        result = {
            "hookSpecificOutput": {
                "hookEventName": "SessionStart",
                "additionalContext": context_text,
            },
        }
        if platform not in {"codex", "zcode", "codebuddy", "droid", "trae"}:
            result["additional_context"] = context_text
        if platform == "droid":
            result["suppressOutput"] = True

    print(json.dumps(result, ensure_ascii=False), flush=True)
    _write_runtime_status(
        trellis_dir, platform, "ok", len(context_text), content_hash=content_hash, source=source
    )
    _save_context_state(status_path, state)


def _main_impl() -> None:
    antigravity_dir = _antigravity_install_dir()
    if should_skip_injection():
        if antigravity_dir is not None:
            print("{}", flush=True)
        return

    try:
        hook_input = json.loads(sys.stdin.read())
        if not isinstance(hook_input, dict):
            hook_input = {}
    except (json.JSONDecodeError, ValueError):
        hook_input = {}

    platform = _detect_platform(hook_input)
    if antigravity_dir is not None:
        project_dir = _antigravity_project_dir(antigravity_dir, hook_input)
        if project_dir is None:
            print("{}", flush=True)
            return
    else:
        project_dir = None
        for var, env_platform in PROJECT_DIR_ENV.items():
            if platform in {"cursor", "trae"} and env_platform != platform:
                continue
            val = os.environ.get(var)
            if val:
                project_dir = Path(_normalize_windows_shell_path(val)).resolve()
                break
        if project_dir is None:
            project_dir = Path(_normalize_windows_shell_path(hook_input.get("cwd", "."))).resolve()
        project_dir = _resolve_project_dir(project_dir)

    trellis_dir = project_dir / ".trellis"
    if not trellis_dir.is_dir() or trellis_dir.is_symlink():
        if antigravity_dir is not None:
            print("{}", flush=True)
        return

    global _LAST_PROJECT_DIR
    _LAST_PROJECT_DIR = project_dir
    if platform == "antigravity":
        native_id = _session_id_from_hook(hook_input, ("conversationId", "conversation_id"))
        hook_input = {
            "conversationId": native_id or os.environ.get("ANTIGRAVITY_CONVERSATION_ID", "").strip(),
            "transcriptPath": hook_input.get("transcriptPath"),
            "hookEventName": hook_input.get("hookEventName", "SessionStart"),
        }

    context_key = _resolve_context_key(trellis_dir, hook_input, platform)
    context_dir = trellis_dir / ".runtime" / "context" / (platform or "unknown")
    status_path = None
    if context_key:
        context_hash = hashlib.sha256(context_key.encode("utf-8")).hexdigest()[:24]
        status_path = context_dir / f"{context_hash}.json"
    if status_path and not status_path.resolve().is_relative_to(trellis_dir):
        status_path = None

    if platform in {"antigravity", "trae"}:
        if hook_input.get("hookEventName") == "PreInvocation":
            if (
                status_path is None
                or _pending_antigravity_checkpoint(
                    hook_input.get("transcriptPath"), _read_context_state(status_path)
                )
                is None
            ):
                print("{}", flush=True)
                return

        from common.recording_lock import recording_lock  # type: ignore[import-not-found]

        with recording_lock(project_dir, timeout=5.0, lock_name=f"{platform}-hook.lock"):
            if platform == "trae":
                _persist_context_key_for_bash(context_key, "TRAE_ENV_FILE")
            _deliver_context(trellis_dir, hook_input, platform, context_key, status_path)
    else:
        _persist_context_key_for_bash(context_key)
        _deliver_context(trellis_dir, hook_input, platform, context_key, status_path)


if __name__ == "__main__":
    try:
        _main_impl()
    except Exception as exc:
        platform = _detect_platform({})
        project_path = _LAST_PROJECT_DIR
        if platform != "antigravity":
            project = os.environ.get("CLAUDE_PROJECT_DIR") or os.environ.get("CODEX_PROJECT_DIR")
            if project:
                project_path = Path(_normalize_windows_shell_path(project)).resolve()
        if project_path:
            _write_runtime_status(
                project_path / ".trellis",
                platform,
                "error",
                error_category=type(exc).__name__,
            )
        print(f"Trellis SessionStart failed: {type(exc).__name__}", file=sys.stderr)
        raise
