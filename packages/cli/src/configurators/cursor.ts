import { AI_TOOLS } from "../types/ai-tools.js";
import {
  resolvePlaceholders,
  collectBothTemplates,
  collectSharedHooks,
} from "./shared.js";
import { getHooksConfig } from "../templates/cursor/index.js";

/**
 * 收集 Cursor 受管文件集合（仅保留瘦身 sessionStart 钩子与轻量命令/技能）。
 */
export function collectCursorTemplates(): Map<string, string> {
  const files = collectBothTemplates(
    AI_TOOLS.cursor.templateContext,
    (n) => `.cursor/commands/trellis-${n}.md`,
    ".cursor/skills",
  );
  for (const [k, v] of collectSharedHooks(".cursor/hooks", "cursor")) {
    files.set(k, v);
  }
  files.set(".cursor/hooks.json", resolvePlaceholders(getHooksConfig()));
  return files;
}
