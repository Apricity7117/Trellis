/**
 * Trellis workflow templates（轻量主线版，保留静默可选的 workflow.md 与 channel agents 导出）。
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function readTemplate(relativePath: string): string {
  return readFileSync(join(__dirname, relativePath), "utf-8");
}

// Python scripts - package init
export const scriptsInit = readTemplate("scripts/__init__.py");

// Python scripts - common
export const commonInit = readTemplate("scripts/common/__init__.py");
export const commonPaths = readTemplate("scripts/common/paths.py");
export const commonDeveloper = readTemplate("scripts/common/developer.py");
export const commonGitContext = readTemplate("scripts/common/git_context.py");
export const commonActiveTask = readTemplate("scripts/common/active_task.py");
export const commonConfig = readTemplate("scripts/common/config.py");
export const commonIo = readTemplate("scripts/common/io.py");
export const commonLog = readTemplate("scripts/common/log.py");
export const commonGit = readTemplate("scripts/common/git.py");
export const commonTypes = readTemplate("scripts/common/types.py");
export const commonTasks = readTemplate("scripts/common/tasks.py");
export const commonSessionContext = readTemplate(
  "scripts/common/session_context.py",
);
export const commonPackagesContext = readTemplate(
  "scripts/common/packages_context.py",
);
export const commonWorkflowPhase = readTemplate(
  "scripts/common/workflow_phase.py",
);
export const commonTrellisConfig = readTemplate(
  "scripts/common/trellis_config.py",
);
export const commonSafeCommit = readTemplate("scripts/common/safe_commit.py");
export const commonKnowledgeCatalog = readTemplate(
  "scripts/common/knowledge_catalog.py",
);
export const commonRecordingLock = readTemplate(
  "scripts/common/recording_lock.py",
);

// Python scripts - main
export const getDeveloperScript = readTemplate("scripts/get_developer.py");
export const initDeveloperScript = readTemplate("scripts/init_developer.py");
export const taskScript = readTemplate("scripts/task.py");
export const getContextScript = readTemplate("scripts/get_context.py");
export const addSessionScript = readTemplate("scripts/add_session.py");

// Configuration files（workflow.md 留给静默可选的 `trellis workflow` 使用）
export const workflowMdTemplate = readTemplate("workflow.md");
export const configYamlTemplate = readTemplate("config.yaml");
export const gitignoreTemplate = readTemplate("gitignore.txt");
export const gitattributesTemplate = readTemplate("gitattributes.txt");

// Channel runtime agent definitions（留给静默可选的 `trellis channel` 使用）
export const implementAgentTemplate = readTemplate("agents/implement.md");
export const checkAgentTemplate = readTemplate("agents/check.md");

/**
 * 获取全部内置脚本模板映射（init 与 update 单一事实源）。
 */
export function getAllScripts(): Map<string, string> {
  const scripts = new Map<string, string>();

  scripts.set("__init__.py", scriptsInit);
  scripts.set("common/__init__.py", commonInit);
  scripts.set("common/paths.py", commonPaths);
  scripts.set("common/developer.py", commonDeveloper);
  scripts.set("common/git_context.py", commonGitContext);
  scripts.set("common/active_task.py", commonActiveTask);
  scripts.set("common/config.py", commonConfig);
  scripts.set("common/io.py", commonIo);
  scripts.set("common/log.py", commonLog);
  scripts.set("common/git.py", commonGit);
  scripts.set("common/types.py", commonTypes);
  scripts.set("common/tasks.py", commonTasks);
  scripts.set("common/session_context.py", commonSessionContext);
  scripts.set("common/packages_context.py", commonPackagesContext);
  scripts.set("common/workflow_phase.py", commonWorkflowPhase);
  scripts.set("common/trellis_config.py", commonTrellisConfig);
  scripts.set("common/safe_commit.py", commonSafeCommit);
  scripts.set("common/knowledge_catalog.py", commonKnowledgeCatalog);
  scripts.set("common/recording_lock.py", commonRecordingLock);

  scripts.set("get_developer.py", getDeveloperScript);
  scripts.set("init_developer.py", initDeveloperScript);
  scripts.set("task.py", taskScript);
  scripts.set("get_context.py", getContextScript);
  scripts.set("add_session.py", addSessionScript);

  return scripts;
}

/**
 * 获取静默可选的 channel runtime agent 定义。
 */
export function getAllAgents(): Map<string, string> {
  const agents = new Map<string, string>();
  agents.set("implement.md", implementAgentTemplate);
  agents.set("check.md", checkAgentTemplate);
  return agents;
}
