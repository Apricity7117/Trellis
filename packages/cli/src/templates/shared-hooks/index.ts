/**
 * 共享钩子模板 —— 仅保留瘦身后的平台无关会话启动脚本（session-start.py）。
 * 每轮用户输入注入、子代理全量注入与终端前注入钩子均已移除。
 */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function readTemplate(relativePath: string): string {
  return readFileSync(join(__dirname, relativePath), "utf-8");
}

export interface HookScript {
  /** 脚本文件名（如 "session-start.py"） */
  name: string;
  /** 可直接写入磁盘的脚本内容（不含占位符） */
  content: string;
}

export type SharedHookName = "session-start.py";

export type SharedHookPlatform =
  | "claude"
  | "cursor"
  | "codex"
  | "gemini"
  | "antigravity"
  | "qoder"
  | "copilot"
  | "codebuddy"
  | "droid"
  | "kiro"
  | "trae"
  | "zcode";

/**
 * 各共享钩子平台的分发清单（单一事实源，init 与 update 共同消费）。
 * 全部 12 个钩子平台统一仅下发瘦身版 `session-start.py`。
 */
export const SHARED_HOOKS_BY_PLATFORM: Record<
  SharedHookPlatform,
  readonly SharedHookName[]
> = {
  claude: ["session-start.py"],
  cursor: ["session-start.py"],
  codex: ["session-start.py"],
  gemini: ["session-start.py"],
  antigravity: ["session-start.py"],
  qoder: ["session-start.py"],
  copilot: ["session-start.py"],
  codebuddy: ["session-start.py"],
  droid: ["session-start.py"],
  kiro: ["session-start.py"],
  trae: ["session-start.py"],
  zcode: ["session-start.py"],
};

/**
 * 读取全部共享钩子脚本。
 *
 * Returns:
 *   按文件名排序的共享钩子脚本数组。
 */
export function getSharedHookScripts(): HookScript[] {
  const scripts: HookScript[] = [];
  const files = readdirSync(__dirname)
    .filter((f) => f.endsWith(".py"))
    .sort();

  for (const file of files) {
    scripts.push({ name: file, content: readTemplate(file) });
  }

  return scripts;
}

/**
 * 获取指定平台启用的共享钩子脚本列表。
 *
 * Args:
 *   platform: 目标共享钩子平台标识。
 *
 * Returns:
 *   该平台实际下发的共享钩子脚本数组。
 */
export function getSharedHookScriptsForPlatform(
  platform: SharedHookPlatform,
): HookScript[] {
  const allowed = new Set<string>(SHARED_HOOKS_BY_PLATFORM[platform]);
  return getSharedHookScripts().filter((h) => allowed.has(h.name));
}
