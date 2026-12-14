/**
 * Common templates — single source of truth for all platforms.
 *
 * 目录结构：
 *   common/
 *   ├── write-topic.md     # 共享片段：原位更新归属文档与 .trellis/index.md
 *   ├── find-plans.md      # 共享片段：分页只读发现 .trellis/tasks/ 活跃计划
 *   ├── commands/          # 斜杠命令模板（remember）
 *   ├── skills/            # 单文件技能模板（update-spec）
 *   └── bundled-skills/    # 多文件内置技能（trellis-plan / trellis-task / trellis-session-insight）
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let cachedWriteTopic: string | undefined;
let cachedFindPlans: string | undefined;

function getWriteTopicSnippet(): string {
  cachedWriteTopic ??= readFileSync(
    join(__dirname, "write-topic.md"),
    "utf-8",
  ).trim();
  return cachedWriteTopic;
}

function getFindPlansSnippet(): string {
  cachedFindPlans ??= readFileSync(
    join(__dirname, "find-plans.md"),
    "utf-8",
  ).trim();
  return cachedFindPlans;
}

function expandSharedSnippets(raw: string): string {
  return raw
    .replaceAll("{{WRITE_TOPIC}}", getWriteTopicSnippet())
    .replaceAll("{{FIND_PLANS}}", getFindPlansSnippet());
}

function readTemplate(relativePath: string): string {
  return expandSharedSnippets(
    readFileSync(join(__dirname, relativePath), "utf-8"),
  );
}

function listMarkdownFiles(dir: string): string[] {
  try {
    return readdirSync(join(__dirname, dir))
      .filter((f) => f.endsWith(".md"))
      .sort();
  } catch {
    return [];
  }
}

export interface CommonTemplate {
  /** 模板名称（不含扩展名，如 "remember"、"update-spec"） */
  name: string;
  /** 已展开共享片段、保留平台占位符的内容 */
  content: string;
}

export interface CommonBundledSkillFile {
  /** 相对技能根目录的 POSIX 路径，如 "references/grilling.md" */
  relativePath: string;
  /** 已展开共享片段、保留平台占位符的内容 */
  content: string;
}

export interface CommonBundledSkill {
  /** 技能目录名，如 "trellis-plan" */
  name: string;
  /** 技能目录下全部文件 */
  files: CommonBundledSkillFile[];
}

let cachedCommands: CommonTemplate[] | undefined;
let cachedSkills: CommonTemplate[] | undefined;
let cachedBundledSkills: CommonBundledSkill[] | undefined;

/**
 * 获取全部公共命令模板（缓存结果）。
 */
export function getCommandTemplates(): CommonTemplate[] {
  cachedCommands ??= listMarkdownFiles("commands").map((file) => ({
    name: file.replace(/\.md$/, ""),
    content: readTemplate(`commands/${file}`),
  }));
  return cachedCommands;
}

/**
 * 获取全部公共单文件技能模板（缓存结果）。
 */
export function getSkillTemplates(): CommonTemplate[] {
  cachedSkills ??= listMarkdownFiles("skills").map((file) => ({
    name: file.replace(/\.md$/, ""),
    content: readTemplate(`skills/${file}`),
  }));
  return cachedSkills;
}

function listDirectories(dir: string): string[] {
  try {
    return readdirSync(join(__dirname, dir))
      .filter((entry) => statSync(join(__dirname, dir, entry)).isDirectory())
      .sort();
  } catch {
    return [];
  }
}

function toPosixRelativePath(root: string, filePath: string): string {
  return relative(root, filePath).split(sep).join("/");
}

function listBundledSkillFiles(skillDir: string): CommonBundledSkillFile[] {
  const root = join(__dirname, "bundled-skills", skillDir);
  const files: CommonBundledSkillFile[] = [];

  function walk(dir: string): void {
    for (const entry of readdirSync(dir)) {
      const fullPath = join(dir, entry);
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        walk(fullPath);
      } else {
        files.push({
          relativePath: toPosixRelativePath(root, fullPath),
          content: expandSharedSnippets(readFileSync(fullPath, "utf-8")),
        });
      }
    }
  }

  walk(root);
  return files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}

/**
 * 获取全部多文件内置技能模板（缓存结果）。
 */
export function getBundledSkillTemplates(): CommonBundledSkill[] {
  cachedBundledSkills ??= listDirectories("bundled-skills").map((name) => ({
    name,
    files: listBundledSkillFiles(name),
  }));
  return cachedBundledSkills;
}
