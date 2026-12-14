import path from "node:path";
import { AI_TOOLS } from "../types/ai-tools.js";
import {
  resolvePlaceholders,
  wrapWithCommandFrontmatter,
  collectBothTemplates,
  collectSharedHooks,
} from "./shared.js";
import { getSettingsTemplate } from "../templates/qoder/index.js";

/**
 * 收集 Qoder 受管文件集合（仅保留瘦身 SessionStart 钩子与轻量命令/技能）。
 */
export function collectQoderTemplates(): Map<string, string> {
  const files = collectBothTemplates(
    AI_TOOLS.qoder.templateContext,
    (n) => `.qoder/commands/trellis-${n}.md`,
    ".qoder/skills",
    (filePath, content) => {
      const name = path.basename(filePath, ".md");
      return wrapWithCommandFrontmatter(name, content);
    },
  );
  for (const [k, v] of collectSharedHooks(".qoder/hooks", "qoder")) {
    files.set(k, v);
  }
  const settings = getSettingsTemplate();
  files.set(
    `.qoder/${settings.targetPath}`,
    resolvePlaceholders(settings.content),
  );
  return files;
}
