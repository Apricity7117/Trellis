import { AI_TOOLS } from "../types/ai-tools.js";
import {
  resolvePlaceholders,
  collectBothTemplates,
  collectSharedHooks,
} from "./shared.js";
import { getSettingsTemplate } from "../templates/droid/index.js";

/**
 * 收集 Factory Droid 受管文件集合（仅保留瘦身 SessionStart 钩子与轻量命令/技能）。
 */
export function collectDroidTemplates(): Map<string, string> {
  const files = collectBothTemplates(
    AI_TOOLS.droid.templateContext,
    (n) => `.factory/commands/trellis/${n}.md`,
    ".factory/skills",
  );
  for (const [k, v] of collectSharedHooks(".factory/hooks", "droid")) {
    files.set(k, v);
  }
  const settings = getSettingsTemplate();
  files.set(
    `.factory/${settings.targetPath}`,
    resolvePlaceholders(settings.content),
  );
  return files;
}
