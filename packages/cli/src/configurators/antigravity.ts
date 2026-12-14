import { AI_TOOLS } from "../types/ai-tools.js";
import {
  ANTIGRAVITY_HOOK_DIR,
  ANTIGRAVITY_HOOKS_PATH,
  buildAntigravityHooksJson,
} from "../utils/antigravity-hooks.js";
import {
  collectSharedHooks,
  collectSkillTemplates,
  getPythonCommandForPlatform,
  resolveAllAsSkillsNeutral,
  resolveBundledSkillsNeutral,
} from "./shared.js";

/**
 * 收集 Antigravity 受管文件集合（官方主路径 `.agents/`）：
 * - `.agents/skills/`：中性渲染的轻量五技能（与 Codex/Gemini/Pi 等共享）
 * - `.agents/hooks/trellis/session-start.py`：瘦身版启动与压缩检查点交接脚本
 * - `.agents/hooks.json`：同时注册 SessionStart 与 PreInvocation 双事件
 */
export function collectAntigravityTemplates(): Map<string, string> {
  const ctx = AI_TOOLS.antigravity.templateContext;
  const files = collectSkillTemplates(
    ".agents/skills",
    resolveAllAsSkillsNeutral(ctx),
    resolveBundledSkillsNeutral(ctx),
  );
  for (const [k, v] of collectSharedHooks(
    ANTIGRAVITY_HOOK_DIR,
    "antigravity",
  )) {
    files.set(k, v);
  }
  files.set(
    ANTIGRAVITY_HOOKS_PATH,
    buildAntigravityHooksJson(getPythonCommandForPlatform()),
  );
  return files;
}
