import { AI_TOOLS } from "../types/ai-tools.js";
import {
  COPILOT_INSTRUCTIONS_PATH,
  getCopilotInstructions,
  getHooksConfig,
} from "../templates/copilot/index.js";
import {
  resolvePlaceholders,
  resolveCommands,
  resolveSkills,
  resolveBundledSkills,
  collectSkillTemplates,
  collectSharedHooks,
} from "./shared.js";

/**
 * 收集 GitHub Copilot 受管文件集合（仅保留瘦身 SessionStart 钩子、轻量 prompt/技能与审查说明）。
 */
export function collectCopilotTemplates(): Map<string, string> {
  const ctx = AI_TOOLS.copilot.templateContext;
  const files = new Map<string, string>();
  for (const cmd of resolveCommands(ctx)) {
    files.set(`.github/prompts/${cmd.name}.prompt.md`, cmd.content);
  }
  for (const [filePath, content] of collectSkillTemplates(
    ".github/skills",
    resolveSkills(ctx),
    resolveBundledSkills(ctx),
  )) {
    files.set(filePath, content);
  }
  for (const [k, v] of collectSharedHooks(".github/copilot/hooks", "copilot")) {
    files.set(k, v);
  }
  files.set(COPILOT_INSTRUCTIONS_PATH, getCopilotInstructions());
  const hooksConfig = resolvePlaceholders(getHooksConfig());
  files.set(".github/copilot/hooks.json", hooksConfig);
  files.set(".github/hooks/trellis.json", hooksConfig);
  return files;
}
