import { createTemplateReader, type HookTemplate } from "../template-utils.js";

const { readTemplate, listFiles } = createTemplateReader(import.meta.url);

/** Snow 会话启动钩子与脚本（仅保留 onSessionStart.json 与 write-trellis-context.py） */
export function getAllHooks(): HookTemplate[] {
  return listFiles("hooks").map((name) => ({
    targetPath: name,
    content: readTemplate(`hooks/${name}`),
  }));
}

/** Snow 操作指南（写入 `.snow/SNOW.md`） */
export function getSnowGuide(): string {
  return readTemplate("SNOW.md");
}
