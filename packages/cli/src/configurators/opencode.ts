import fs, { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { AI_TOOLS } from "../types/ai-tools.js";
import { getOpenCodeTemplatePath } from "../templates/extract.js";
import { toPosix } from "../utils/posix.js";
import {
  cleanupOpenCodeEntryDirectory,
  DEFAULT_OPENCODE_VERSION,
  OPENCODE_ENTRIES,
  resolveOpenCodeSwitchRemovals,
  resolveOpenCodeVersion,
  type OpenCodeVersion,
} from "../utils/opencode-version.js";
import { removeHash } from "../utils/template-hash.js";
import {
  collectSkillTemplates,
  replacePythonCommandLiterals,
  resolveBundledSkills,
  resolveCommands,
  resolveSkills,
  writeTemplateMap,
  type PlatformConfigureOptions,
} from "./shared.js";

const EXCLUDE_PATTERNS = [
  ".d.ts",
  ".d.ts.map",
  ".js.map",
  "__pycache__",
  "node_modules",
  "bun.lock",
  ".gitignore",
];

function shouldExclude(filename: string): boolean {
  for (const pattern of EXCLUDE_PATTERNS) {
    if (filename.endsWith(pattern) || filename === pattern) {
      return true;
    }
  }
  return false;
}

const OPENCODE_V2_PACKAGE_JSON = `${JSON.stringify({ type: "module" }, null, 2)}\n`;

function walkOpenCodeTemplateDir(
  version: OpenCodeVersion,
): Map<string, string> {
  const files = new Map<string, string>();
  const sourcePath = getOpenCodeTemplatePath();
  const inactiveEntry = OPENCODE_ENTRIES[version === "2" ? "1" : "2"];

  function walk(relDir: string): void {
    const absDir = path.join(sourcePath, relDir);
    for (const entry of readdirSync(absDir)) {
      if (shouldExclude(entry)) continue;
      const absEntry = path.join(absDir, entry);
      const relEntry = relDir ? path.join(relDir, entry) : entry;
      const stat = statSync(absEntry);
      if (stat.isDirectory()) {
        if (relEntry === "commands" || relEntry === "agents") continue;
        walk(relEntry);
      } else {
        const targetPosix = toPosix(path.join(".opencode", relEntry));
        if (targetPosix === inactiveEntry) continue;
        if (targetPosix === ".opencode/package.json" && version === "2") {
          files.set(targetPosix, OPENCODE_V2_PACKAGE_JSON);
          continue;
        }
        const content = readFileSync(absEntry, "utf-8");
        files.set(targetPosix, replacePythonCommandLiterals(content));
      }
    }
  }

  walk("");
  return files;
}

/**
 * 收集 OpenCode 受管文件集合（支持 V1/V2 双协议，新项目默认 V2）。
 *
 * Args:
 *   version: 协议版本（"1" 或 "2"），默认 V2。
 */
export function collectOpenCodeTemplates(
  version: OpenCodeVersion = DEFAULT_OPENCODE_VERSION,
): Map<string, string> {
  const files = walkOpenCodeTemplateDir(version);
  const ctx = AI_TOOLS.opencode.templateContext;
  for (const cmd of resolveCommands(ctx)) {
    files.set(`.opencode/commands/trellis/${cmd.name}.md`, cmd.content);
  }
  for (const [filePath, content] of collectSkillTemplates(
    ".opencode/skills",
    resolveSkills(ctx),
    resolveBundledSkills(ctx),
  )) {
    files.set(filePath, content);
  }
  return files;
}

/**
 * 按协议决议配置 OpenCode 资产，并在显式跨协议切换时清理旧入口文件。
 */
export async function configureOpenCode(
  cwd: string,
  options?: PlatformConfigureOptions,
): Promise<void> {
  const version = resolveOpenCodeVersion(cwd, options?.opencodeVersion);
  const removals = resolveOpenCodeSwitchRemovals(cwd, version);
  for (const rel of removals) {
    const abs = path.join(cwd, rel);
    if (fs.existsSync(abs)) {
      fs.unlinkSync(abs);
      cleanupOpenCodeEntryDirectory(cwd, rel);
      removeHash(cwd, rel);
    }
  }
  await writeTemplateMap(cwd, collectOpenCodeTemplates(version));
}
