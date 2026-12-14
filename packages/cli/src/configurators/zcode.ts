import { AI_TOOLS } from "../types/ai-tools.js";
import { getHooksConfig } from "../templates/zcode/index.js";
import { getSharedHookScriptsForPlatform } from "../templates/shared-hooks/index.js";
import {
  collectSkillTemplates,
  resolveBundledSkills,
  resolveCommands,
  resolvePlaceholders,
  resolveSkills,
  writeTemplateMap,
} from "./shared.js";

const ZCODE_HOOKS_DIR = ".zcode/hooks";

/**
 * 收集 ZCode 受管文件集合（仅保留瘦身 SessionStart 钩子与轻量命令/技能）。
 */
export function collectZcodeTemplates(): Map<string, string> {
  const ctx = AI_TOOLS.zcode.templateContext;
  const files = new Map<string, string>();

  for (const [filePath, content] of collectSkillTemplates(
    ".zcode/skills",
    resolveSkills(ctx),
    resolveBundledSkills(ctx),
  )) {
    files.set(filePath, content);
  }

  for (const cmd of resolveCommands(ctx)) {
    files.set(`.zcode/commands/trellis/${cmd.name}.md`, cmd.content);
  }

  for (const hook of getSharedHookScriptsForPlatform("zcode")) {
    files.set(`${ZCODE_HOOKS_DIR}/${hook.name}`, hook.content);
  }

  files.set(
    ".zcode/config.json",
    resolvePlaceholders(getHooksConfig().content),
  );

  return files;
}

/** 提示 ZCode 项目钩子被禁用时的手动补丁安装方式。 */
export function printZcodeSetupHint(): void {
  if (process.env.VITEST || process.env.TRELLIS_QUIET) return;

  const plugin = AI_TOOLS.zcode.globalHookPlugin;
  if (!plugin) return;

  process.stderr.write(
    `ℹ️  ZCode: if project Hooks are disabled, install ${plugin.name}, then start a new session.\n` +
      `   ZCode：若项目 Hooks 被禁用，请安装 ${plugin.name}，然后新建会话。\n` +
      `   请手动在 ZCode 插件市场中添加 ${plugin.marketplaceUrl}，并手动安装 ZCode 补丁插件 ${plugin.name}\n`,
  );
}

/**
 * 写入 ZCode 受管文件并输出配置提示。
 */
export async function configureZcode(cwd: string): Promise<void> {
  await writeTemplateMap(cwd, collectZcodeTemplates());
  printZcodeSetupHint();
}
