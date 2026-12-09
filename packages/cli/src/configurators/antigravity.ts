import { AI_TOOLS } from "../types/ai-tools.js";
import { getHooksConfig } from "../templates/antigravity/index.js";
import {
  collectSharedHooks,
  collectSkillTemplates,
  resolveAllAsSkills,
  resolveBundledSkills,
  resolvePlaceholders,
} from "./shared.js";

/**
 * The Antigravity file set — written at init and diffed by `trellis update`.
 * - skills/trellis-{name}/SKILL.md — commands (continue, finish-work) + workflow skills + bundled skills
 * - hooks/session-start.py — shared SessionStart hook emitting Antigravity injectSteps JSON
 * - hooks.json — named hook "trellis" registering SessionStart
 */
export function collectAntigravityTemplates(): Map<string, string> {
  const ctx = AI_TOOLS.antigravity.templateContext;
  const files = collectSkillTemplates(
    ".agent/skills",
    resolveAllAsSkills(ctx),
    resolveBundledSkills(ctx),
  );
  for (const [k, v] of collectSharedHooks(".agent/hooks", "antigravity")) {
    files.set(k, v);
  }
  files.set(".agent/hooks.json", resolvePlaceholders(getHooksConfig()));
  return files;
}
