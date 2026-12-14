import path from "node:path";
import { AI_TOOLS } from "../types/ai-tools.js";
import { getConfigTemplate, getHooksConfig } from "../templates/codex/index.js";
import { ensureDir } from "../utils/file-writer.js";
import {
  resolvePlaceholders,
  resolveAllAsSkillsNeutral,
  resolveBundledSkillsNeutral,
  collectSkillTemplates,
  collectSharedHooks,
  writeTemplateMap,
} from "./shared.js";

/**
 * 收集 Codex 受管文件集合（仅保留瘦身 SessionStart 钩子、精简 config.toml 与共享轻量技能）。
 */
export function collectCodexTemplates(): Map<string, string> {
  const files = new Map<string, string>();
  const ctx = AI_TOOLS.codex.templateContext;

  for (const [filePath, content] of collectSkillTemplates(
    ".agents/skills",
    resolveAllAsSkillsNeutral(ctx),
    resolveBundledSkillsNeutral(ctx),
  )) {
    files.set(filePath, content);
  }
  for (const [k, v] of collectSharedHooks(".codex/hooks", "codex")) {
    files.set(k, v);
  }
  files.set(".codex/hooks.json", resolvePlaceholders(getHooksConfig()));
  const config = getConfigTemplate();
  files.set(`.codex/${config.targetPath}`, config.content);

  return files;
}

/**
 * 配置 Codex 项目资产并保留 `.codex/skills/` 自定义目录。
 */
export async function configureCodex(cwd: string): Promise<void> {
  await writeTemplateMap(cwd, collectCodexTemplates());
  ensureDir(path.join(cwd, ".codex", "skills"));

  if (!process.env.VITEST && !process.env.TRELLIS_QUIET) {
    process.stderr.write(
      "⚠️  Codex hooks require `features.hooks = true` in your " +
        "~/.codex/config.toml (Codex 0.129+; older versions: `codex_hooks = true`), " +
        "and a one-time `/hooks` approval on Codex 0.129+.\n",
    );
  }
}
