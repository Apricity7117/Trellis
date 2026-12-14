import { AI_TOOLS } from "../types/ai-tools.js";
import {
  collectSkillTemplates,
  replacePythonCommandLiterals,
  resolveCommands,
  resolveBundledSkills,
  resolveSkills,
  wrapWithOmpFrontmatter,
} from "./shared.js";
import { getExtensionTemplate } from "../templates/pi/index.js";

/**
 * 收集 Oh My Pi 受管文件集合（复用瘦身扩展 + 轻量命令与技能，不再下发子代理）。
 */
export function collectOmpTemplates(): Map<string, string> {
  const ctx = AI_TOOLS.omp.templateContext;
  const files = new Map<string, string>();

  for (const command of resolveCommands(ctx)) {
    files.set(
      `.omp/commands/trellis-${command.name}.md`,
      wrapWithOmpFrontmatter(command.name, command.content),
    );
  }

  for (const [filePath, content] of collectSkillTemplates(
    ".omp/skills",
    resolveSkills(ctx),
    resolveBundledSkills(ctx),
  )) {
    files.set(filePath, content);
  }

  files.set(
    ".omp/extensions/trellis/index.ts",
    replacePythonCommandLiterals(getExtensionTemplate()),
  );

  return files;
}
