import { AI_TOOLS } from "../types/ai-tools.js";
import { getDshGuide } from "../templates/dsh/index.js";
import {
  collectSkillTemplates,
  resolveAllAsSkills,
  resolveBundledSkillsNeutral,
  resolveSkillsNeutral,
} from "./shared.js";

const DSH_COMMAND_SKILL_NAMES = new Set(["trellis-remember"]);

function resolveDshCommandSkills(): ReturnType<typeof resolveAllAsSkills> {
  const ctx = AI_TOOLS.dsh.templateContext;
  return resolveAllAsSkills(ctx).filter((skill) =>
    DSH_COMMAND_SKILL_NAMES.has(skill.name),
  );
}

/**
 * 收集 DeepSeek Harness 受管文件集合（共享 `.agents/skills/` + 私有 `.dsh/skills/trellis-remember/` + 指南）。
 */
export function collectDshTemplates(): Map<string, string> {
  const ctx = AI_TOOLS.dsh.templateContext;
  const files = new Map<string, string>();

  for (const [filePath, content] of collectSkillTemplates(
    ".agents/skills",
    resolveSkillsNeutral(ctx),
    resolveBundledSkillsNeutral(ctx),
  )) {
    files.set(filePath, content);
  }

  for (const [filePath, content] of collectSkillTemplates(
    ".dsh/skills",
    resolveDshCommandSkills(),
  )) {
    files.set(filePath, content);
  }

  files.set(".dsh/DSH.md", getDshGuide());

  return files;
}
