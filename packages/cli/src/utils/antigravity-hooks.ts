/**
 * Antigravity 复数官方目录（.agents/）的钩子路径与配置模板定义。
 */

export const ANTIGRAVITY_DIR = ".agents";
export const ANTIGRAVITY_LEGACY_DIR = ".agent";
export const ANTIGRAVITY_HOOK_DIR = ".agents/hooks/trellis";
export const ANTIGRAVITY_SESSION_HOOK =
  ".agents/hooks/trellis/session-start.py";
export const ANTIGRAVITY_HOOKS_PATH = ".agents/hooks.json";
export const ANTIGRAVITY_LEGACY_HOOKS_PATH = ".agent/hooks.json";
export const ANTIGRAVITY_HOOK_GROUP = "trellis";

/**
 * 生成 Antigravity `.agents/hooks.json` 配置文本。
 * 同时注册 `SessionStart` 与 `PreInvocation`，复用同一脚本完成会话启动与压缩后交接。
 *
 * Args:
 *   pythonCmd: 已探测到的 Python 启动命令（如 python3 或 python）。
 *
 * Returns:
 *   格式化后的 hooks.json 字符串（末尾带换行）。
 */
export function buildAntigravityHooksJson(pythonCmd: string): string {
  const command = `${pythonCmd} -X utf8 ./hooks/trellis/session-start.py`;
  const handlers = [
    {
      type: "command",
      command,
      timeout: 30,
    },
  ];
  return (
    JSON.stringify(
      {
        [ANTIGRAVITY_HOOK_GROUP]: {
          SessionStart: handlers,
          PreInvocation: handlers,
        },
      },
      null,
      2,
    ) + "\n"
  );
}
