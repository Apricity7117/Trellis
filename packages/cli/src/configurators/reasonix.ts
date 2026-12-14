import { AI_TOOLS } from "../types/ai-tools.js";
import {
  collectSkillTemplates,
  resolveAllAsSkills,
  resolveBundledSkills,
} from "./shared.js";

/**
 * 收集 Reasonix 受管文件集合（纯轻量五技能，不再下发子代理技能）。
 */
export function collectReasonixTemplates(): Map<string, string> {
  const ctx = AI_TOOLS.reasonix.templateContext;
  return collectSkillTemplates(
    ".reasonix/skills",
    resolveAllAsSkills(ctx),
    resolveBundledSkills(ctx),
  );
}
