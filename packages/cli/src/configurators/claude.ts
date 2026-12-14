import { AI_TOOLS } from "../types/ai-tools.js";
import {
  getRulesTemplate,
  getSettingsTemplate,
} from "../templates/claude/index.js";
import {
  resolvePlaceholders,
  resolveCommands,
  resolveSkills,
  resolveBundledSkills,
  collectSkillTemplates,
  collectSharedHooks,
  writeTemplateMap,
} from "./shared.js";

/**
 * 收集 Claude Code 受管文件集合（init 与 update 共用单一事实源）：
 * - `.claude/settings.json`：仅注册 SessionStart（startup/resume/clear/compact）
 * - `.claude/rules/trellis.md`：导入根目录 `AGENTS.md` 托管指令
 * - `.claude/hooks/session-start.py`：瘦身版共享会话启动脚本
 * - `.claude/commands/trellis/remember.md`：斜杠记忆保存命令
 * - `.claude/skills/`：轻量技能集合
 */
export function collectClaudeTemplates(): Map<string, string> {
  const ctx = AI_TOOLS["claude-code"].templateContext;
  const files = new Map<string, string>();

  const settings = getSettingsTemplate();
  files.set(
    `.claude/${settings.targetPath}`,
    resolvePlaceholders(settings.content),
  );
  const rules = getRulesTemplate();
  files.set(`.claude/${rules.targetPath}`, rules.content);

  for (const cmd of resolveCommands(ctx)) {
    files.set(`.claude/commands/trellis/${cmd.name}.md`, cmd.content);
  }
  for (const [filePath, content] of collectSkillTemplates(
    ".claude/skills",
    resolveSkills(ctx),
    resolveBundledSkills(ctx),
  )) {
    files.set(filePath, content);
  }
  for (const [k, v] of collectSharedHooks(".claude/hooks", "claude")) {
    files.set(k, v);
  }

  return files;
}

/**
 * 将 Claude Code 受管文件写入目标项目。
 */
export async function configureClaude(cwd: string): Promise<void> {
  await writeTemplateMap(cwd, collectClaudeTemplates());
}
