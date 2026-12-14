import { AI_TOOLS } from "../types/ai-tools.js";
import {
  resolvePlaceholders,
  collectBothTemplates,
  collectSharedHooks,
} from "./shared.js";
import { getSettingsTemplate } from "../templates/codebuddy/index.js";

/**
 * 收集 CodeBuddy 受管文件集合（仅保留瘦身 SessionStart 钩子与轻量命令/技能）。
 */
export function collectCodebuddyTemplates(): Map<string, string> {
  const files = collectBothTemplates(
    AI_TOOLS.codebuddy.templateContext,
    (n) => `.codebuddy/commands/trellis/${n}.md`,
    ".codebuddy/skills",
  );
  for (const [k, v] of collectSharedHooks(".codebuddy/hooks", "codebuddy")) {
    files.set(k, v);
  }
  const settings = getSettingsTemplate();
  files.set(
    `.codebuddy/${settings.targetPath}`,
    resolvePlaceholders(settings.content),
  );
  return files;
}
