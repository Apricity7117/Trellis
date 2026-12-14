import fs from "node:fs";
import path from "node:path";

import { assertSafeManagedPath } from "./managed-removal.js";
import { readOpenCodePackageIssue } from "./opencode-package.js";
import { computeHash, loadHashes } from "./template-hash.js";

export type OpenCodeVersion = "1" | "2";

export const DEFAULT_OPENCODE_VERSION: OpenCodeVersion = "2";

export const OPENCODE_ENTRIES: Record<OpenCodeVersion, string> = {
  "1": ".opencode/plugins/session-start.js",
  "2": ".opencode/plugins/trellis/index.js",
};

/**
 * 解析命令行传入的 `--opencode-version` 参数值。
 *
 * Args:
 *   value: 原始参数值。
 *
 * Returns:
 *   规范化后的版本（"1" 或 "2"），未传时返回 undefined。
 *
 * Raises:
 *   Error: 传入除 "1"/"2" 外的非法值时抛出。
 */
export function parseOpenCodeVersion(
  value: unknown,
): OpenCodeVersion | undefined {
  if (value === undefined) return undefined;
  if (value === "1" || value === "2") return value;
  throw new Error("--opencode-version must be 1 or 2");
}

/**
 * 检查当前项目磁盘上已安装的 OpenCode 插件协议版本列表。
 *
 * Args:
 *   cwd: 项目根目录路径。
 *
 * Returns:
 *   当前存在的协议版本数组。
 */
export function installedOpenCodeVersions(cwd: string): OpenCodeVersion[] {
  return (["1", "2"] as const).filter((version) =>
    fs.existsSync(path.join(cwd, OPENCODE_ENTRIES[version])),
  );
}

/**
 * 决策当前项目应使用的 OpenCode 协议版本。
 * 优先级：显式参数 > 磁盘已有入口 > 默认 V2（避免静默跨协议升级）。
 *
 * Args:
 *   cwd: 项目根目录路径。
 *   explicit: 用户显式指定的版本。
 *
 * Returns:
 *   最终生效的 OpenCode 协议版本。
 *
 * Raises:
 *   Error: 磁盘同时存在 V1 和 V2 入口时抛出。
 */
export function resolveOpenCodeVersion(
  cwd: string,
  explicit?: OpenCodeVersion,
): OpenCodeVersion {
  const installed = installedOpenCodeVersions(cwd);
  if (installed.length > 1) {
    throw new Error(
      "Both OpenCode V1 and V2 entries are present; resolve the duplicate plugin before updating",
    );
  }
  return explicit ?? installed[0] ?? DEFAULT_OPENCODE_VERSION;
}

/**
 * 计算显式跨协议切换时允许安全移除的旧入口文件。
 * 仅当旧入口未发生本地修改且目标 `package.json` 兼容时返回待清理列表。
 *
 * Args:
 *   cwd: 项目根目录路径。
 *   target: 目标协议版本。
 *   force: 是否强制覆盖未跟踪或已修改的旧入口。
 *
 * Returns:
 *   需要删除的旧入口相对路径数组。
 *
 * Raises:
 *   Error: 存在双入口冲突、package.json 不兼容或旧入口存在本地未授权修改时抛出。
 */
export function resolveOpenCodeSwitchRemovals(
  cwd: string,
  target: OpenCodeVersion,
  force = false,
): string[] {
  const packagePath = path.join(cwd, ".opencode/package.json");
  assertSafeManagedPath(cwd, ".opencode/package.json");
  if (fs.existsSync(packagePath)) {
    const issue = readOpenCodePackageIssue(packagePath, target);
    if (issue) {
      throw new Error(`.opencode/package.json: ${issue}`);
    }
  }

  const installed = installedOpenCodeVersions(cwd);
  if (installed.length > 1) {
    throw new Error(
      "Both OpenCode V1 and V2 entries are present; resolve the duplicate plugin before updating",
    );
  }
  if (installed.length === 0 || installed[0] === target) {
    return [];
  }

  const previous = OPENCODE_ENTRIES[installed[0]];
  assertSafeManagedPath(cwd, previous);
  if (!force) {
    const hashes = loadHashes(cwd);
    const prevAbs = path.join(cwd, previous);
    const actualHash = computeHash(fs.readFileSync(prevAbs, "utf8"));
    if (hashes[previous] !== actualHash) {
      throw new Error(
        `${previous}: modified or unowned entry; pass --force to switch OpenCode protocol`,
      );
    }
  }
  return [previous];
}

/**
 * 删除 V2 插件文件后清理空插件目录（避免 OpenCode 将空目录识别为损坏插件）。
 *
 * Args:
 *   cwd: 项目根目录路径。
 *   relative: 已删除的插件相对路径。
 */
export function cleanupOpenCodeEntryDirectory(
  cwd: string,
  relative: string,
): void {
  if (relative !== OPENCODE_ENTRIES["2"]) return;
  const directory = path.dirname(path.join(cwd, relative));
  if (fs.existsSync(directory) && fs.readdirSync(directory).length === 0) {
    fs.rmdirSync(directory);
  }
}
