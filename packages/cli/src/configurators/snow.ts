import { AI_TOOLS } from "../types/ai-tools.js";
import { getAllHooks, getSnowGuide } from "../templates/snow/index.js";
import {
  collectSkillTemplates,
  resolveAllAsSkills,
  resolveBundledSkills,
  resolveCommands,
  replacePythonCommandLiterals,
} from "./shared.js";

function buildSnowCommandJson(name: string, content: string): string {
  const description =
    name === "remember"
      ? "Save a confirmed project decision, finding, or description into its owning document."
      : `Trellis: ${name}`;

  return (
    JSON.stringify(
      {
        type: "prompt",
        description,
        command: content,
        location: "project",
      },
      null,
      2,
    ) + "\n"
  );
}

/**
 * 收集 Snow CLI 受管文件集合（仅保留瘦身会话启动钩子、轻量命令与五技能）。
 */
export function collectSnowTemplates(): Map<string, string> {
  const ctx = AI_TOOLS.snow.templateContext;
  const files = new Map<string, string>();

  for (const [filePath, content] of collectSkillTemplates(
    ".snow/skills",
    resolveAllAsSkills(ctx),
    resolveBundledSkills(ctx),
  )) {
    files.set(filePath, content);
  }

  for (const cmd of resolveCommands(ctx)) {
    const body = replacePythonCommandLiterals(cmd.content);
    files.set(
      `.snow/commands/trellis-${cmd.name}.json`,
      buildSnowCommandJson(cmd.name, body),
    );
  }

  for (const hook of getAllHooks()) {
    files.set(`.snow/hooks/${hook.targetPath}`, hook.content);
  }
  files.set(".snow/SNOW.md", getSnowGuide());

  return files;
}
