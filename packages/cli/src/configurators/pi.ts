import { AI_TOOLS } from "../types/ai-tools.js";
import {
  collectSkillTemplates,
  resolveCommands,
  resolveBundledSkillsNeutral,
  resolvePlaceholders,
  resolveSkillsNeutral,
} from "./shared.js";
import {
  getExtensionTemplate,
  getSettingsTemplate,
} from "../templates/pi/index.js";

/**
 * 收集 Pi Agent 受管文件集合（瘦身扩展 + 轻量命令与共享技能，不再下发子代理）。
 */
export function collectPiTemplates(): Map<string, string> {
  const files = new Map<string, string>();
  const ctx = AI_TOOLS.pi.templateContext;

  for (const command of resolveCommands(ctx)) {
    files.set(
      `.pi/prompts/trellis-${command.name}.md`,
      `${command.content.trimEnd()}\n\n$ARGUMENTS\n`,
    );
  }

  for (const [filePath, content] of collectSkillTemplates(
    ".agents/skills",
    resolveSkillsNeutral(ctx),
    resolveBundledSkillsNeutral(ctx),
  )) {
    files.set(filePath, content);
  }

  files.set(".pi/extensions/trellis/index.ts", getExtensionTemplate());

  const settings = getSettingsTemplate();
  files.set(
    `.pi/${settings.targetPath}`,
    resolvePlaceholders(settings.content),
  );

  return files;
}
