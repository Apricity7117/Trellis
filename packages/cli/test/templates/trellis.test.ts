import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  scriptsInit,
  commonInit,
  commonPaths,
  commonDeveloper,
  commonGitContext,
  commonActiveTask,
  commonKnowledgeCatalog,
  commonRecordingLock,
  getDeveloperScript,
  initDeveloperScript,
  taskScript,
  getContextScript,
  addSessionScript,
  workflowMdTemplate,
  gitignoreTemplate,
  getAllScripts,
  getAllAgents,
  implementAgentTemplate,
  checkAgentTemplate,
  configYamlTemplate,
} from "../../src/templates/trellis/index.js";

describe("trellis lightweight template constants", () => {
  const allTemplates = {
    scriptsInit,
    commonInit,
    commonPaths,
    commonDeveloper,
    commonGitContext,
    commonActiveTask,
    commonKnowledgeCatalog,
    commonRecordingLock,
    getDeveloperScript,
    initDeveloperScript,
    taskScript,
    getContextScript,
    addSessionScript,
    workflowMdTemplate,
    gitignoreTemplate,
    configYamlTemplate,
  };

  it("all templates are non-empty strings", () => {
    for (const [name, content] of Object.entries(allTemplates)) {
      expect(content.length, `${name} should be non-empty`).toBeGreaterThan(0);
    }
  });

  it("Python scripts contain valid Python syntax indicators", () => {
    const pyScripts = [
      commonInit,
      commonPaths,
      commonActiveTask,
      commonKnowledgeCatalog,
      commonRecordingLock,
      getDeveloperScript,
      taskScript,
    ];
    for (const script of pyScripts) {
      expect(
        script.includes("import") ||
          script.includes("def ") ||
          script.includes("class ") ||
          script.includes("#"),
      ).toBe(true);
    }
  });

  it("scriptsInit is a Python docstring module", () => {
    expect(scriptsInit).toContain('"""');
  });

  it("workflowMdTemplate is markdown and matches marketplace native mirror", () => {
    expect(workflowMdTemplate).toContain("#");
    const repoRoot = fs.existsSync(path.join(process.cwd(), "marketplace"))
      ? process.cwd()
      : path.resolve(process.cwd(), "../..");
    const marketplaceNative = fs.readFileSync(
      path.join(repoRoot, "marketplace/workflows/native/workflow.md"),
      "utf-8",
    );
    expect(marketplaceNative).toBe(workflowMdTemplate);
  });

  it("gitignoreTemplate contains ignore patterns", () => {
    expect(gitignoreTemplate).toContain(".developer");
    expect(gitignoreTemplate).toContain("__pycache__");
  });
});

describe("getAllScripts", () => {
  it("returns expected lightweight script entries without removed task-store/queue modules", () => {
    const scripts = getAllScripts();
    expect(scripts).toBeInstanceOf(Map);

    for (const required of [
      "__init__.py",
      "common/__init__.py",
      "common/paths.py",
      "common/active_task.py",
      "common/knowledge_catalog.py",
      "common/recording_lock.py",
      "task.py",
      "get_developer.py",
      "init_developer.py",
      "get_context.py",
      "add_session.py",
    ]) {
      expect(scripts.has(required), `missing ${required}`).toBe(true);
    }

    for (const removed of [
      "common/task_context.py",
      "common/task_store.py",
      "common/task_queue.py",
      "common/task_utils.py",
      "common/cli_adapter.py",
      "hooks/linear_sync.py",
    ]) {
      expect(scripts.has(removed), `should not ship ${removed}`).toBe(false);
    }

    for (const [key, value] of scripts) {
      expect(value.length, `${key} should be non-empty`).toBeGreaterThan(0);
      expect(key).not.toContain("multi_agent");
    }
  });

  it("values match exported constants", () => {
    const scripts = getAllScripts();
    expect(scripts.get("__init__.py")).toBe(scriptsInit);
    expect(scripts.get("common/__init__.py")).toBe(commonInit);
    expect(scripts.get("common/knowledge_catalog.py")).toBe(
      commonKnowledgeCatalog,
    );
    expect(scripts.get("common/recording_lock.py")).toBe(commonRecordingLock);
    expect(scripts.get("task.py")).toBe(taskScript);
  });
});

describe("getAllAgents (optional channel runtime agents)", () => {
  it("retains implement and check agents for optional `trellis channel`", () => {
    const agents = getAllAgents();
    expect(agents.get("implement.md")).toBe(implementAgentTemplate);
    expect(agents.get("check.md")).toBe(checkAgentTemplate);
    for (const [file, content] of agents) {
      expect(content.startsWith("---\n"), `${file} frontmatter`).toBe(true);
      const expectedName = file.replace(/\.md$/, "");
      expect(content).toContain(`name: ${expectedName}`);
    }
  });
});

describe("configYamlTemplate (slim defaults)", () => {
  it("defaults session_auto_commit to false and omits removed heavy sections", () => {
    expect(configYamlTemplate).toContain("session_auto_commit: false");
    expect(configYamlTemplate).toContain("max_journal_lines: 2000");
    expect(configYamlTemplate).not.toContain("context_injection:");
    expect(configYamlTemplate).not.toContain("codex:");
  });
});
