import { AI_TOOLS } from "../types/ai-tools.js";
import {
  collectSkillTemplates,
  resolveAllAsSkills,
  resolveBundledSkillsNeutral,
  resolveSkillsNeutral,
} from "./shared.js";

const KIMI_COMMAND_SKILL_NAMES = new Set(["trellis-remember"]);

function resolveKimiCommandSkills(): ReturnType<typeof resolveAllAsSkills> {
  const ctx = AI_TOOLS.kimi.templateContext;
  return resolveAllAsSkills(ctx).filter((skill) =>
    KIMI_COMMAND_SKILL_NAMES.has(skill.name),
  );
}

/**
 * 收集 Kimi Code 受管文件集合（共享 `.agents/skills/` + 私有 `.kimi-code/skills/trellis-remember/`，不再下发子代理）。
 */
export function collectKimiTemplates(): Map<string, string> {
  const ctx = AI_TOOLS.kimi.templateContext;
  const files = new Map<string, string>();

  for (const [filePath, content] of collectSkillTemplates(
    ".agents/skills",
    resolveSkillsNeutral(ctx),
    resolveBundledSkillsNeutral(ctx),
  )) {
    files.set(filePath, content);
  }

  for (const [filePath, content] of collectSkillTemplates(
    ".kimi-code/skills",
    resolveKimiCommandSkills(),
  )) {
    files.set(filePath, content);
  }

  return files;
}
