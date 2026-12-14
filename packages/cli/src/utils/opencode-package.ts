import fs from "node:fs";
import type { OpenCodeVersion } from "./opencode-version.js";

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * 校验已存在的 `.opencode/package.json` 是否与目标 OpenCode 协议兼容。
 *
 * Args:
 *   filePath: `.opencode/package.json` 的绝对路径。
 *   version: 目标 OpenCode 协议版本（"1" 或 "2"）。
 *
 * Returns:
 *   存在冲突或格式错误时返回原因说明；兼容则返回 null。
 */
export function readOpenCodePackageIssue(
  filePath: string,
  version: OpenCodeVersion,
): string | null {
  let value: unknown;
  try {
    value = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
  } catch {
    return "OpenCode package.json could not be read as JSON";
  }
  if (!isObject(value)) return "OpenCode package.json must be a JSON object";
  if (
    value.type !== undefined &&
    value.type !== "module" &&
    value.type !== "commonjs"
  ) {
    return "OpenCode package type must be module or commonjs";
  }
  if (version === "2" && value.type === "commonjs") {
    return "OpenCode V2 requires module type; existing commonjs configuration is kept";
  }
  for (const field of [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "optionalDependencies",
  ]) {
    const dependencies = value[field];
    if (dependencies === undefined) continue;
    if (
      !isObject(dependencies) ||
      Object.values(dependencies).some(
        (dependency) => typeof dependency !== "string" || !dependency.trim(),
      )
    ) {
      return `OpenCode package ${field} must be an object of dependency strings`;
    }
  }
  return null;
}
