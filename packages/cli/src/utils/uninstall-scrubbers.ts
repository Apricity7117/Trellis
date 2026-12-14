/**
 * Scrubbers for structured config files during `trellis uninstall`.
 *
 * Each scrubber takes the file content (and any context it needs) and returns
 * `{ content, fullyEmpty }`:
 * - `content` is the post-scrub text to write back if the file should remain.
 * - `fullyEmpty` is true when, after stripping every trellis-managed value,
 *   nothing meaningful is left. The caller deletes the file in that case.
 *
 * Manifest path matching (for hooks.json scrubbers) uses substring containment
 * on the resolved `command` string. The leading `python3 ` / `python ` prefix
 * does not matter — we just look for the manifest-relative file path.
 */

import path from "node:path";
import { getConfigTemplate as getCodexConfigTemplate } from "../templates/codex/index.js";

export interface ScrubResult {
  content: string;
  fullyEmpty: boolean;
}

/**
 * 将单条非复合 shell 命令切分为参数列表（支持单双引号），检测到复合操作符时返回 null。
 */
function tokenizeSimpleCommand(command: string): string[] | null {
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let tokenStarted = false;

  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i] ?? "";
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else if (ch === "\\" && quote === '"' && i + 1 < command.length) {
        const next = command[i + 1] ?? "";
        if (next === '"' || next === "\\" || next === "$" || next === "`") {
          current += next;
          i += 1;
        } else {
          current += ch;
        }
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      tokenStarted = true;
      continue;
    }

    // 复合 shell 操作符属于用户自定义组合命令，不直接当作单脚本钩子删除
    if (ch === ";" || ch === "|" || ch === "&" || ch === "`" || ch === "\n") {
      return null;
    }

    if (/\s/.test(ch)) {
      if (tokenStarted) {
        tokens.push(current);
        current = "";
        tokenStarted = false;
      }
      continue;
    }

    current += ch;
    tokenStarted = true;
  }

  if (quote) return null;
  if (tokenStarted) tokens.push(current);
  return tokens;
}

const PYTHON_BASENAMES = new Set([
  "python",
  "python3",
  "python.exe",
  "python3.exe",
  "py",
  "py.exe",
  "uv",
]);

const PYTHON_VALUE_FLAGS = new Set(["-X", "-W", "-Q", "-c", "-m", "-p"]);

/**
 * 从单条钩子命令中提取实际被执行的脚本路径。
 * 兼容 `python3 -X utf8 <script> [args...]`、直接执行 `<script>` 及 `${ZCODE_PROJECT_DIR}/...` 等形式。
 */
function extractInvokedScriptPath(command: string): string | null {
  const trimmed = command.trim();
  if (trimmed.length === 0) return null;

  const tokens = tokenizeSimpleCommand(trimmed);
  if (!tokens || tokens.length === 0) return null;

  const firstRaw = tokens[0] ?? "";
  const firstBase = path.posix
    .basename(firstRaw.replace(/\\/g, "/"))
    .toLowerCase();

  let scriptToken: string | undefined;
  if (
    PYTHON_BASENAMES.has(firstBase) ||
    /^python3\.\d+(?:\.exe)?$/.test(firstBase)
  ) {
    let idx = 1;
    // 跳过 uv run / py -3 等前导子命令与解释器参数
    if (firstBase === "uv" && tokens[idx] === "run") {
      idx += 1;
    }
    while (idx < tokens.length) {
      const tok = tokens[idx] ?? "";
      if (tok === "--") {
        idx += 1;
        break;
      }
      if (tok === "-c" || tok === "-m") {
        return null;
      }
      if (PYTHON_VALUE_FLAGS.has(tok)) {
        idx += 2;
        continue;
      }
      if (tok.startsWith("-")) {
        idx += 1;
        continue;
      }
      break;
    }
    scriptToken = tokens[idx];
  } else {
    scriptToken = firstRaw;
  }

  if (!scriptToken) return null;
  return scriptToken
    .replace(/\\/g, "/")
    .replace(/^\$\{[A-Z0-9_]+\}\//, "")
    .replace(/^\$[A-Z0-9_]+\//, "");
}

/**
 * 判断一条钩子命令是否执行了 `deletedPaths` 中的某个受管脚本。
 */
function commandMatchesDeletedPath(
  command: string,
  deletedPaths: readonly string[],
  configBaseDir?: string,
): boolean {
  const scriptPath = extractInvokedScriptPath(command);
  if (!scriptPath) return false;

  const normalized = path.posix.normalize(scriptPath);
  const candidates = [normalized];
  if (
    configBaseDir &&
    !path.posix.isAbsolute(normalized) &&
    !/^[A-Za-z]:\//.test(normalized) &&
    normalized !== configBaseDir &&
    !normalized.startsWith(`${configBaseDir}/`)
  ) {
    candidates.push(
      path.posix.normalize(path.posix.join(configBaseDir, normalized)),
    );
  }

  for (const candidate of candidates) {
    for (const p of deletedPaths) {
      const normP = path.posix.normalize(p);
      if (candidate === normP || candidate.endsWith("/" + normP)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Read the `command` (or fallback `bash` / `powershell`) string out of an
 * arbitrary hook entry. Copilot's flat schema uses `bash` + `powershell`
 * instead of `command` for some events.
 */
function getEntryCommand(entry: unknown): string | null {
  if (entry === null || typeof entry !== "object") {
    return null;
  }
  const obj = entry as Record<string, unknown>;
  if (typeof obj.command === "string") return obj.command;
  if (typeof obj.bash === "string") return obj.bash;
  if (typeof obj.powershell === "string") return obj.powershell;
  return null;
}

const CLAUDE_TRELLIS_STATUSLINE = ".claude/hooks/statusline.py";

function isTrellisClaudeStatusLine(
  value: unknown,
  deletedPaths: readonly string[],
): boolean {
  if (!deletedPaths.includes(CLAUDE_TRELLIS_STATUSLINE)) return false;
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const command = getEntryCommand(value);
  return (
    command !== null &&
    commandMatchesDeletedPath(command, [CLAUDE_TRELLIS_STATUSLINE])
  );
}

/**
 * Scrub a hooks-shaped settings JSON file.
 *
 * `mode = "nested"` → `hooks.{Event}.[ {matcher?, hooks: [ {command,...} ]} ]`
 * `mode = "flat"`   → `hooks.{Event}.[ {command,...} ]`
 *
 * Strips every entry whose command references a path in `deletedPaths`,
 * then bottom-up cleans empty containers (matcher block, event array, hooks
 * object). The exact opt-in Trellis Claude statusLine command is also removed;
 * other keys outside `hooks` (e.g. `env`, `model`, `permissions`, `version`)
 * are preserved.
 */
export function scrubHooksJson(
  content: string,
  deletedPaths: readonly string[],
  mode: "nested" | "flat",
): ScrubResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    // Malformed JSON — leave it untouched, caller will skip.
    return { content, fullyEmpty: false };
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { content, fullyEmpty: false };
  }

  const root = parsed as Record<string, unknown>;
  if (isTrellisClaudeStatusLine(root.statusLine, deletedPaths)) {
    delete root.statusLine;
  }
  const hooks = root.hooks;

  if (hooks === undefined) {
    // No hooks block — nothing to scrub. Treat as fully empty only if the
    // entire file has no other keys.
    const fullyEmpty = Object.keys(root).length === 0;
    return { content: JSON.stringify(root, null, 2) + "\n", fullyEmpty };
  }

  if (hooks === null || typeof hooks !== "object" || Array.isArray(hooks)) {
    // hooks is some unexpected shape — leave it alone.
    return { content, fullyEmpty: false };
  }

  const hooksObj = hooks as Record<string, unknown>;

  for (const eventName of Object.keys(hooksObj)) {
    const eventArr = hooksObj[eventName];
    if (!Array.isArray(eventArr)) continue;

    const filteredEvent: unknown[] = [];

    for (const entry of eventArr) {
      if (mode === "flat") {
        const cmd = getEntryCommand(entry);
        if (cmd !== null && commandMatchesDeletedPath(cmd, deletedPaths)) {
          continue; // drop trellis entry
        }
        filteredEvent.push(entry);
      } else {
        // nested: entry is { matcher?, hooks: [...] }
        if (entry === null || typeof entry !== "object") {
          filteredEvent.push(entry);
          continue;
        }
        const matcherBlock = entry as Record<string, unknown>;
        const inner = matcherBlock.hooks;
        if (!Array.isArray(inner)) {
          filteredEvent.push(entry);
          continue;
        }

        const filteredInner = inner.filter((sub) => {
          const cmd = getEntryCommand(sub);
          return !(
            cmd !== null && commandMatchesDeletedPath(cmd, deletedPaths)
          );
        });

        if (filteredInner.length === 0) {
          // Whole matcher block is now empty → drop the block.
          continue;
        }

        // Reconstruct the block with the filtered inner list.
        const rebuilt: Record<string, unknown> = { ...matcherBlock };
        rebuilt.hooks = filteredInner;
        filteredEvent.push(rebuilt);
      }
    }

    if (filteredEvent.length === 0) {
      // Drop the whole event array.
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete hooksObj[eventName];
    } else {
      hooksObj[eventName] = filteredEvent;
    }
  }

  // If hooks is empty → drop the key.
  if (Object.keys(hooksObj).length === 0) {
    delete root.hooks;
  } else {
    root.hooks = hooksObj;
  }

  const fullyEmpty = Object.keys(root).length === 0;
  return {
    content: JSON.stringify(root, null, 2) + "\n",
    fullyEmpty,
  };
}

const ANTIGRAVITY_GROUPED_EVENTS = new Set(["PreToolUse", "PostToolUse"]);

/**
 * Scrub Antigravity's named-hook `.agent/hooks.json`.
 *
 * Antigravity uses a top-level map of named hooks (no outer `hooks` wrapper):
 *   `{ "<hookName>": { "SessionStart": [{ type, command, timeout }], "PreToolUse": [{ matcher, hooks: [...] }] } }`
 * Commands run with `hooks.json`'s directory (`.agent/`) as cwd, so relative
 * script paths like `./hooks/session-start.py` are resolved against
 * `configBaseDir` before matching against `deletedPaths`.
 *
 * Only named hooks from which at least one Trellis handler was removed are
 * dropped when they have no remaining event arrays; untouched user-owned
 * named hooks and sibling events are preserved intact.
 */
export function scrubAntigravityHooksJson(
  content: string,
  deletedPaths: readonly string[],
  configBaseDir = ".agent",
): ScrubResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return { content, fullyEmpty: false };
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { content, fullyEmpty: false };
  }

  const root = parsed as Record<string, unknown>;

  for (const hookName of Object.keys(root)) {
    const hookConfig = root[hookName];
    if (
      hookConfig === null ||
      typeof hookConfig !== "object" ||
      Array.isArray(hookConfig)
    ) {
      continue;
    }

    const hookObj = hookConfig as Record<string, unknown>;
    let removedAnyFromHook = false;

    for (const eventName of Object.keys(hookObj)) {
      const eventArr = hookObj[eventName];
      if (!Array.isArray(eventArr)) continue;

      let removedFromEvent = false;
      const filteredEvent: unknown[] = [];
      const isGrouped = ANTIGRAVITY_GROUPED_EVENTS.has(eventName);

      for (const entry of eventArr) {
        if (
          isGrouped &&
          entry !== null &&
          typeof entry === "object" &&
          Array.isArray((entry as Record<string, unknown>).hooks)
        ) {
          const matcherBlock = entry as Record<string, unknown>;
          const inner = matcherBlock.hooks as unknown[];
          const filteredInner = inner.filter((sub) => {
            const cmd = getEntryCommand(sub);
            return !(
              cmd !== null &&
              commandMatchesDeletedPath(cmd, deletedPaths, configBaseDir)
            );
          });
          if (filteredInner.length < inner.length) {
            removedFromEvent = true;
            removedAnyFromHook = true;
          }
          if (filteredInner.length === 0) {
            continue;
          }
          filteredEvent.push({ ...matcherBlock, hooks: filteredInner });
        } else {
          const cmd = getEntryCommand(entry);
          if (
            cmd !== null &&
            commandMatchesDeletedPath(cmd, deletedPaths, configBaseDir)
          ) {
            removedFromEvent = true;
            removedAnyFromHook = true;
            continue;
          }
          filteredEvent.push(entry);
        }
      }

      if (removedFromEvent && filteredEvent.length === 0) {
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        delete hookObj[eventName];
      } else if (removedFromEvent) {
        hookObj[eventName] = filteredEvent;
      }
    }

    if (removedAnyFromHook) {
      const hasRemainingEvents = Object.values(hookObj).some((v) =>
        Array.isArray(v),
      );
      if (!hasRemainingEvents) {
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        delete root[hookName];
      }
    }
  }

  const fullyEmpty = Object.keys(root).length === 0;
  return {
    content: JSON.stringify(root, null, 2) + "\n",
    fullyEmpty,
  };
}

/**
 * 清洗 `.zcode/config.json` 中 `hooks.events` 下指向受管脚本的钩子条目。
 * 当 `hooks.events` 清空时一并清理 `hooks.enabled` 与空的 `hooks` 容器，保留用户其他字段。
 *
 * Args:
 *   content: `.zcode/config.json` 原始文本。
 *   deletedPaths: 待移除的受管路径集合。
 *
 * Returns:
 *   清洗后的文本及文件是否已完全变空。
 */
export function scrubZCodeConfig(
  content: string,
  deletedPaths: readonly string[],
): ScrubResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return { content, fullyEmpty: false };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { content, fullyEmpty: false };
  }

  const root = parsed as Record<string, unknown>;
  const hooks = root.hooks;
  if (hooks === undefined) {
    const fullyEmpty = Object.keys(root).length === 0;
    return { content: JSON.stringify(root, null, 2) + "\n", fullyEmpty };
  }
  if (hooks === null || typeof hooks !== "object" || Array.isArray(hooks)) {
    return { content, fullyEmpty: false };
  }

  const hooksObj = hooks as Record<string, unknown>;
  const events = hooksObj.events;
  if (events !== null && typeof events === "object" && !Array.isArray(events)) {
    const eventsObj = events as Record<string, unknown>;
    let removedAny = false;

    for (const eventName of Object.keys(eventsObj)) {
      const eventArr = eventsObj[eventName];
      if (!Array.isArray(eventArr)) continue;

      const filteredEvent: unknown[] = [];
      for (const entry of eventArr) {
        if (entry === null || typeof entry !== "object") {
          filteredEvent.push(entry);
          continue;
        }
        const matcherBlock = entry as Record<string, unknown>;
        const inner = matcherBlock.hooks;
        if (!Array.isArray(inner)) {
          filteredEvent.push(entry);
          continue;
        }
        const filteredInner = inner.filter((sub) => {
          const cmd = getEntryCommand(sub);
          const matched =
            cmd !== null && commandMatchesDeletedPath(cmd, deletedPaths);
          if (matched) removedAny = true;
          return !matched;
        });
        if (filteredInner.length === 0) continue;
        filteredEvent.push({ ...matcherBlock, hooks: filteredInner });
      }

      if (filteredEvent.length === 0) {
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        delete eventsObj[eventName];
      } else {
        eventsObj[eventName] = filteredEvent;
      }
    }

    if (Object.keys(eventsObj).length === 0) {
      delete hooksObj.events;
      if (removedAny && hooksObj.enabled === true) {
        delete hooksObj.enabled;
      }
    } else {
      hooksObj.events = eventsObj;
    }
  }

  if (Object.keys(hooksObj).length === 0) {
    delete root.hooks;
  } else {
    root.hooks = hooksObj;
  }

  const fullyEmpty = Object.keys(root).length === 0;
  return {
    content: JSON.stringify(root, null, 2) + "\n",
    fullyEmpty,
  };
}

/**
 * Scrub `.opencode/package.json`:
 * - remove `dependencies["@opencode-ai/plugin"]`
 * - if `dependencies` ends up empty → drop the field
 * - if only V2 minimal `{"type":"module"}` remains → drop `type` so V2 package cleanly unlinks
 * - fully empty when nothing is left in the object
 */
export function scrubOpencodePackageJson(content: string): ScrubResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return { content, fullyEmpty: false };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { content, fullyEmpty: false };
  }

  const root = parsed as Record<string, unknown>;
  const deps = root.dependencies;

  if (deps !== null && typeof deps === "object" && !Array.isArray(deps)) {
    const depsObj = deps as Record<string, unknown>;
    if ("@opencode-ai/plugin" in depsObj) {
      delete depsObj["@opencode-ai/plugin"];
    }
    if (Object.keys(depsObj).length === 0) {
      delete root.dependencies;
    } else {
      root.dependencies = depsObj;
    }
  }

  const keys = Object.keys(root);
  if (keys.length === 1 && keys[0] === "type" && root.type === "module") {
    delete root.type;
  }

  const fullyEmpty = Object.keys(root).length === 0;
  return {
    content: JSON.stringify(root, null, 2) + "\n",
    fullyEmpty,
  };
}

/**
 * Trellis-specific values written by the Pi configurator.
 *
 * The `extensions`/`skills`/`prompts` arrays are paths relative to `.pi/`. We
 * remove the exact entries that the Pi configurator emits.
 */
const PI_TRELLIS_EXTENSION = "./extensions/trellis/index.ts";
const PI_TRELLIS_SKILLS = "./skills";
const PI_TRELLIS_PROMPTS = "./prompts";
const PI_SUBAGENTS_PACKAGE = "npm:pi-subagents";

function isTrellisPiEntry(value: unknown, target: string): boolean {
  return typeof value === "string" && value === target;
}

/**
 * Scrub `.pi/settings.json`:
 * - drop `enableSkillCommands` (trellis-flagged)
 * - remove trellis entries from `extensions`/`skills`/`prompts` arrays
 * - remove trellis-managed `packages["npm:pi-subagents"]` isolation override
 * - drop arrays that become empty
 */
export function scrubPiSettings(content: string): ScrubResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return { content, fullyEmpty: false };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { content, fullyEmpty: false };
  }

  const root = parsed as Record<string, unknown>;

  if ("enableSkillCommands" in root) {
    delete root.enableSkillCommands;
  }

  const arrayCleanups: [string, string][] = [
    ["extensions", PI_TRELLIS_EXTENSION],
    ["skills", PI_TRELLIS_SKILLS],
    ["prompts", PI_TRELLIS_PROMPTS],
  ];
  for (const [key, target] of arrayCleanups) {
    const arr = root[key];
    if (!Array.isArray(arr)) continue;
    const filtered = arr.filter((v) => !isTrellisPiEntry(v, target));
    if (filtered.length === 0) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete root[key];
    } else {
      root[key] = filtered;
    }
  }

  const packagesValue = root.packages;
  if (Array.isArray(packagesValue)) {
    const filtered = packagesValue.filter((entry) => {
      if (
        entry !== null &&
        typeof entry === "object" &&
        !Array.isArray(entry)
      ) {
        const obj = entry as Record<string, unknown>;
        return obj.source !== PI_SUBAGENTS_PACKAGE;
      }
      // String entries — keep unless they exactly match the package name
      return entry !== PI_SUBAGENTS_PACKAGE;
    });
    if (filtered.length === 0) {
      delete root.packages;
    } else {
      root.packages = filtered;
    }
  }

  const fullyEmpty = Object.keys(root).length === 0;
  return {
    content: JSON.stringify(root, null, 2) + "\n",
    fullyEmpty,
  };
}

/**
 * Scrub `.codex/config.toml`.
 *
 * The current Trellis-emitted file has three owned chunks:
 * 1. The line `project_doc_fallback_filenames = ["AGENTS.md"]`.
 * 2. Comment lines derived from the current shipped Codex config template,
 *    plus an allowlist of legacy template comments.
 * 3. The exact `[agents].max_depth = 1` setting.
 *
 * Strategy: line-based removal. We strip:
 *  - the `project_doc_fallback_filenames = ...` line
 *  - any line that is *only* a known Trellis template comment
 *  - Trellis's exact `max_depth = 1`, retaining `[agents]` when user keys remain
 *  - blank lines that surrounded those removals
 *
 * If the user added their own non-trellis lines, they are preserved as-is.
 * "Fully empty" = post-scrub content has no non-whitespace characters.
 */
export function scrubCodexConfigToml(content: string): ScrubResult {
  const legacyCommentMarkers = [
    "Project-scoped Codex defaults for Trellis workflows.",
    "Codex loads this after ~/.codex/config.toml when you work in this project.",
    "Keep AGENTS.md as the primary project instruction file.",
    "NOTE: Trellis's SessionStart + UserPromptSubmit hooks require opt-in.",
    "Add the following to your USER-level config at ~/.codex/config.toml",
    "(not this project file — features.* must be enabled globally):",
    "[features]",
    "hooks = true",
    "codex_hooks = true",
    "Without this flag, hooks.json is ignored and Trellis context won't",
    "be injected into Codex sessions.",
  ];

  const currentTemplateCommentMarkers = getCodexConfigTemplate()
    .content.split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("#"))
    .map((line) => line.replace(/^#+\s?/, "").trim())
    .filter((line) => line.length > 0);
  const trellisCommentMarkers = new Set([
    ...legacyCommentMarkers,
    ...currentTemplateCommentMarkers,
  ]);

  // A comment line is "trellis-known" if its content (after `#` and spaces)
  // matches one of the known marker strings exactly OR is an empty `#` line.
  function isTrellisCommentLine(line: string): boolean {
    const trimmed = line.trim();
    if (!trimmed.startsWith("#")) return false;
    const inner = trimmed.replace(/^#+\s?/, "").trim();
    if (inner.length === 0) return true; // bare `#` line inside trellis block
    return trellisCommentMarkers.has(inner);
  }

  function isTrellisAssignment(line: string): boolean {
    return /^\s*project_doc_fallback_filenames\s*=/.test(line);
  }

  const filteredLines = content
    .split(/\r?\n/)
    .filter(
      (line) => !isTrellisAssignment(line) && !isTrellisCommentLine(line),
    );

  // Trellis currently owns `[agents].max_depth = 1`. Remove the assignment,
  // but retain the table header if user-owned keys remain in that table.
  const withoutAgentDepth: string[] = [];
  for (let index = 0; index < filteredLines.length; index += 1) {
    const line = filteredLines[index] ?? "";
    if (!/^\s*\[agents\]\s*$/.test(line)) {
      withoutAgentDepth.push(line);
      continue;
    }

    const tableLines: string[] = [];
    let cursor = index + 1;
    const tableHeader = /^\s*\[\[?[^\]]+\]\]?\s*$/;
    while (
      cursor < filteredLines.length &&
      !tableHeader.test(filteredLines[cursor] ?? "")
    ) {
      const candidate = filteredLines[cursor] ?? "";
      if (!/^\s*max_depth\s*=\s*1\s*(?:#.*)?$/.test(candidate)) {
        tableLines.push(candidate);
      }
      cursor += 1;
    }
    const hasUserTableContent = tableLines.some((candidate) => {
      const trimmed = candidate.trim();
      return trimmed.length > 0 && !trimmed.startsWith("#");
    });
    if (hasUserTableContent) {
      withoutAgentDepth.push(line, ...tableLines);
    } else {
      withoutAgentDepth.push(
        ...tableLines.filter((candidate) => candidate.trim().length > 0),
      );
    }
    index = cursor - 1;
  }

  const out: string[] = [];
  let prevWasBlank = true; // start-of-file counts as blank for collapsing

  for (const rawLine of withoutAgentDepth) {
    const isBlank = rawLine.trim().length === 0;
    if (isBlank && prevWasBlank) {
      continue; // collapse runs of blanks created by removals
    }
    out.push(rawLine);
    prevWasBlank = isBlank;
  }

  // Trim trailing blank lines.
  while (out.length > 0 && out[out.length - 1].trim().length === 0) {
    out.pop();
  }

  const result = out.length > 0 ? out.join("\n") + "\n" : "";
  const fullyEmpty = result.trim().length === 0;
  return { content: result, fullyEmpty };
}

export function scrubManagedMarkdownBlock(
  content: string,
  startMarker: string,
  endMarker: string,
): ScrubResult {
  const start = content.indexOf(startMarker);
  if (start === -1) {
    return { content, fullyEmpty: false };
  }

  const end = content.indexOf(endMarker, start);
  if (end === -1) {
    return { content, fullyEmpty: false };
  }

  const blockEnd = end + endMarker.length;
  const result = (content.slice(0, start) + content.slice(blockEnd))
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
  const normalized = result.length > 0 ? `${result}\n` : "";

  return {
    content: normalized,
    fullyEmpty: normalized.trim().length === 0,
  };
}
