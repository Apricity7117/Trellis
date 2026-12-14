import { AI_TOOLS } from "../types/ai-tools.js";
import {
  collectSkillTemplates,
  resolveBundledSkills,
  resolveCommands,
  resolveSkills,
} from "./shared.js";

/**
 * 收集 Grok Build 受管文件集合（轻量命令与五技能，不再下发子代理）。
 */
export function collectGrokTemplates(): Map<string, string> {
  const ctx = AI_TOOLS.grok.templateContext;
  const files = new Map<string, string>();

  for (const [filePath, content] of collectSkillTemplates(
    ".grok/skills",
    resolveSkills(ctx),
    resolveBundledSkills(ctx),
  )) {
    files.set(filePath, content);
  }

  for (const cmd of resolveCommands(ctx)) {
    files.set(`.grok/commands/trellis-${cmd.name}.md`, cmd.content);
  }

  return files;
}
