import { AI_TOOLS } from "../types/ai-tools.js";
import {
  resolveAllAsSkills,
  resolveBundledSkills,
  collectSkillTemplates,
  collectSharedHooks,
  getPythonCommandForPlatform,
} from "./shared.js";

/**
 * 收集 Kiro 受管文件集合（独立 SessionStart 钩子 + 纯轻量技能，不再下发自定义子代理 JSON）。
 */
export function collectKiroTemplates(): Map<string, string> {
  const ctx = AI_TOOLS.kiro.templateContext;
  const files = collectSkillTemplates(
    ".kiro/skills",
    resolveAllAsSkills(ctx),
    resolveBundledSkills(ctx),
  );
  for (const [k, v] of collectSharedHooks(".kiro/hooks", "kiro")) {
    files.set(k, v);
  }
  files.set(
    ".kiro/hooks/trellis.json",
    JSON.stringify(
      {
        version: "v1",
        hooks: [
          {
            name: "trellis-session-start",
            trigger: "SessionStart",
            action: {
              type: "command",
              command: `${getPythonCommandForPlatform()} .kiro/hooks/session-start.py`,
            },
          },
        ],
      },
      null,
      2,
    ) + "\n",
  );
  return files;
}
