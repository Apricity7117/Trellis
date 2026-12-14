import path from "node:path";
import { AI_TOOLS } from "../types/ai-tools.js";
import {
  resolvePlaceholders,
  wrapWithCommandFrontmatter,
  collectBothTemplates,
  collectSharedHooks,
} from "./shared.js";
import { getSettingsTemplate } from "../templates/trae/index.js";

/**
 * 收集 Trae IDE 受管文件集合（仅保留瘦身 SessionStart 钩子与轻量命令/技能）。
 */
export function collectTraeTemplates(): Map<string, string> {
  const files = collectBothTemplates(
    AI_TOOLS.trae.templateContext,
    (n) => `.trae/commands/trellis-${n}.md`,
    ".trae/skills",
    (filePath, content) => {
      const name = path.basename(filePath, ".md");
      return wrapWithCommandFrontmatter(name, content);
    },
  );
  for (const [k, v] of collectSharedHooks(".trae/hooks", "trae")) {
    files.set(k, v);
  }
  const settings = getSettingsTemplate();
  files.set(
    `.trae/${settings.targetPath}`,
    resolvePlaceholders(settings.content),
  );
  return files;
}
