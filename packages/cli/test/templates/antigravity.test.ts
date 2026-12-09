import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { getHooksConfig } from "../../src/templates/antigravity/index.js";
import { collectAntigravityTemplates } from "../../src/configurators/antigravity.js";
import { configurePlatform } from "../../src/configurators/index.js";
import { copyTrellisDir } from "../../src/templates/extract.js";
import { workflowMdTemplate } from "../../src/templates/trellis/index.js";
import { AI_TOOLS } from "../../src/types/ai-tools.js";
import {
  resetResolvedPythonCommand,
  resolvePlaceholders,
} from "../../src/configurators/shared.js";

const PYTHON = process.platform === "win32" ? "python" : "python3";

function hasPython(): boolean {
  const res = spawnSync(PYTHON, ["--version"], { encoding: "utf-8" });
  return res.status === 0;
}

describe("antigravity templates & runtime hooks", () => {
  afterEach(() => {
    resetResolvedPythonCommand();
  });

  describe("hooks.json template contract", () => {
    it("declares named hook 'trellis' with flat SessionStart handler and >=30s timeout", () => {
      const raw = getHooksConfig();
      const parsed = JSON.parse(resolvePlaceholders(raw)) as Record<
        string,
        unknown
      >;

      expect(parsed).not.toHaveProperty("hooks");
      expect(parsed).toHaveProperty("trellis");

      const trellis = parsed.trellis as {
        SessionStart?: {
          type: string;
          command: string;
          timeout: number;
        }[];
      };
      expect(Array.isArray(trellis.SessionStart)).toBe(true);
      expect(trellis.SessionStart).toHaveLength(1);

      const handler = trellis.SessionStart?.[0];
      expect(handler?.type).toBe("command");
      expect(handler?.command).toMatch(/\.\/hooks\/session-start\.py$/);
      expect(handler?.timeout).toBeGreaterThanOrEqual(30);
    });
  });

  describe("collectAntigravityTemplates", () => {
    it("emits pure skills + hooks under .agent/ without .agent/workflows or trellis-start", () => {
      const files = collectAntigravityTemplates();
      const keys = [...files.keys()];

      expect(files.has(".agent/hooks.json")).toBe(true);
      expect(files.has(".agent/hooks/session-start.py")).toBe(true);

      for (const skill of [
        "trellis-continue",
        "trellis-finish-work",
        "trellis-before-dev",
        "trellis-brainstorm",
        "trellis-break-loop",
        "trellis-check",
        "trellis-update-spec",
      ]) {
        expect(
          files.has(`.agent/skills/${skill}/SKILL.md`),
          `missing ${skill}`,
        ).toBe(true);
      }

      // Bundled multi-file skill coverage (platform-integration.md rule)
      expect(files.has(".agent/skills/trellis-meta/SKILL.md")).toBe(true);
      expect(
        files.has(
          ".agent/skills/trellis-meta/references/local-architecture/overview.md",
        ),
      ).toBe(true);

      // No legacy workflows and no trellis-start (SessionStart replaces it)
      expect(keys.some((k) => k.startsWith(".agent/workflows/"))).toBe(false);
      expect(files.has(".agent/skills/trellis-start/SKILL.md")).toBe(false);

      // Command-as-skill files carry YAML frontmatter and /trellis- refs
      const finishWork = files.get(
        ".agent/skills/trellis-finish-work/SKILL.md",
      );
      expect(finishWork).toBeDefined();
      expect(finishWork).toMatch(/^---\nname: trellis-finish-work\n/);
      expect(finishWork).toContain(AI_TOOLS.antigravity.templateContext.cmdRefPrefix);
    });
  });

  describe.skipIf(!hasPython())("runtime SessionStart & session binding", () => {
    let tmpDir: string;

    beforeEach(async () => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-antigravity-"));
      await copyTrellisDir("scripts", path.join(tmpDir, ".trellis", "scripts"));
      fs.writeFileSync(
        path.join(tmpDir, ".trellis", "workflow.md"),
        workflowMdTemplate,
      );
      await configurePlatform("antigravity", tmpDir);
      fs.writeFileSync(
        path.join(tmpDir, ".trellis", ".developer"),
        "name=tester\n",
      );
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    function runSessionStart(
      payload: Record<string, unknown>,
      extraEnv: Record<string, string | undefined> = {},
      cwd: string = path.join(tmpDir, ".agent"),
    ) {
      const env: NodeJS.ProcessEnv = { ...process.env };
      delete env.TRELLIS_CONTEXT_ID;
      delete env.CLAUDE_PROJECT_DIR;
      delete env.ANTIGRAVITY_AGENT;
      delete env.ANTIGRAVITY_CONVERSATION_ID;
      delete env.ANTIGRAVITY_NON_INTERACTIVE;
      delete env.TRELLIS_HOOKS;
      for (const [k, v] of Object.entries(extraEnv)) {
        if (v === undefined) {
          Reflect.deleteProperty(env, k);
        } else {
          env[k] = v;
        }
      }

      return spawnSync(PYTHON, ["./hooks/session-start.py"], {
        cwd,
        input: JSON.stringify(payload),
        encoding: "utf-8",
        env,
      });
    }

    it("emits strict protojson injectSteps for normal cwd from .agent/ working dir", () => {
      const res = runSessionStart({
        cwd: tmpDir,
        conversationId: "ag-conv-normal",
      });
      expect(res.status, res.stderr).toBe(0);

      const parsed = JSON.parse(res.stdout) as Record<string, unknown>;
      expect(Object.keys(parsed)).toEqual(["injectSteps"]);
      expect(parsed).not.toHaveProperty("hookSpecificOutput");
      expect(parsed).not.toHaveProperty("additional_context");

      const steps = parsed.injectSteps as {
        systemMessage?: { systemMessage?: string };
      }[];
      expect(steps).toHaveLength(1);
      const text = steps[0]?.systemMessage?.systemMessage ?? "";
      expect(text).toContain("<session-context>");
      expect(text).toContain("<trellis-workflow>");
      expect(text).toContain("<task-status>");
    });

    it("resolves repo root when cwd is a nested subdirectory", () => {
      const nested = path.join(tmpDir, "packages", "sub");
      fs.mkdirSync(nested, { recursive: true });

      const res = runSessionStart({
        cwd: nested,
        conversationId: "ag-conv-nested",
      });
      expect(res.status, res.stderr).toBe(0);

      const parsed = JSON.parse(res.stdout) as {
        injectSteps: { systemMessage: { systemMessage: string } }[];
      };
      const text = parsed.injectSteps[0].systemMessage.systemMessage;
      expect(text).toContain("Development Workflow - Session Summary");
      expect(text).not.toContain("No workflow.md found");
    });

    it("resolves repo root from workspacePaths when cwd is empty", () => {
      const externalCwd = fs.mkdtempSync(
        path.join(os.tmpdir(), "trellis-ag-empty-cwd-"),
      );
      try {
        const res = spawnSync(
          PYTHON,
          [path.join(tmpDir, ".agent", "hooks", "session-start.py")],
          {
            cwd: externalCwd,
            input: JSON.stringify({
              cwd: "",
              workspacePaths: [tmpDir],
              conversationId: "ag-conv-ws",
            }),
            encoding: "utf-8",
            env: { ...process.env, CLAUDE_PROJECT_DIR: undefined },
          },
        );
        expect(res.status, res.stderr).toBe(0);

        const parsed = JSON.parse(res.stdout) as {
          injectSteps: { systemMessage: { systemMessage: string } }[];
        };
        expect(Object.keys(parsed)).toEqual(["injectSteps"]);
        expect(parsed.injectSteps[0].systemMessage.systemMessage).toContain(
          "Development Workflow - Session Summary",
        );
      } finally {
        fs.rmSync(externalCwd, { recursive: true, force: true });
      }
    });

    it("stays on antigravity output even when CLAUDE_PROJECT_DIR is present in outer env", () => {
      const res = runSessionStart(
        { cwd: tmpDir, conversationId: "ag-conv-nested-claude" },
        { CLAUDE_PROJECT_DIR: tmpDir },
      );
      expect(res.status, res.stderr).toBe(0);
      const parsed = JSON.parse(res.stdout) as Record<string, unknown>;
      expect(Object.keys(parsed)).toEqual(["injectSteps"]);
    });

    it("skips injection silently when ANTIGRAVITY_NON_INTERACTIVE=1 or TRELLIS_HOOKS=0", () => {
      const nonInteractive = runSessionStart(
        { cwd: tmpDir, conversationId: "ag-conv-skip-1" },
        { ANTIGRAVITY_NON_INTERACTIVE: "1" },
      );
      expect(nonInteractive.status).toBe(0);
      expect(nonInteractive.stdout).toBe("");

      const disabled = runSessionStart(
        { cwd: tmpDir, conversationId: "ag-conv-skip-2" },
        { TRELLIS_HOOKS: "0" },
      );
      expect(disabled.status).toBe(0);
      expect(disabled.stdout).toBe("");
    });

    it("aligns ANTIGRAVITY_CONVERSATION_ID in task.py with SessionStart conversationId", () => {
      const convId = "11111111-2222-3333-4444-555555555555";
      const taskDir = path.join(tmpDir, ".trellis", "tasks", "12-09-ag-demo");
      fs.mkdirSync(taskDir, { recursive: true });
      fs.writeFileSync(
        path.join(taskDir, "task.json"),
        JSON.stringify({
          id: "ag-demo",
          name: "ag-demo",
          title: "Antigravity demo task",
          status: "planning",
        }),
      );
      fs.writeFileSync(path.join(taskDir, "prd.md"), "# Demo PRD\n");

      const env: NodeJS.ProcessEnv = {
        ...process.env,
        ANTIGRAVITY_AGENT: "1",
        ANTIGRAVITY_CONVERSATION_ID: convId,
      };
      delete env.TRELLIS_CONTEXT_ID;

      const taskScript = path.join(tmpDir, ".trellis", "scripts", "task.py");

      const startRes = spawnSync(
        PYTHON,
        [taskScript, "start", ".trellis/tasks/12-09-ag-demo"],
        { cwd: tmpDir, encoding: "utf-8", env },
      );
      expect(startRes.status, startRes.stderr).toBe(0);

      const sessionFile = path.join(
        tmpDir,
        ".trellis",
        ".runtime",
        "sessions",
        `antigravity_${convId}.json`,
      );
      expect(fs.existsSync(sessionFile)).toBe(true);

      const currentRes = spawnSync(
        PYTHON,
        [taskScript, "current", "--source"],
        { cwd: tmpDir, encoding: "utf-8", env },
      );
      expect(currentRes.status, currentRes.stderr).toBe(0);
      expect(currentRes.stdout).toContain(`session:antigravity_${convId}`);

      // Start a second concurrent Antigravity session to prove SessionStart
      // matches by exact context key rather than single-session fallback.
      const otherConvId = "66666666-7777-8888-9999-aaaaaaaaaaaa";
      const otherTaskDir = path.join(tmpDir, ".trellis", "tasks", "12-09-ag-other");
      fs.mkdirSync(otherTaskDir, { recursive: true });
      fs.writeFileSync(
        path.join(otherTaskDir, "task.json"),
        JSON.stringify({
          id: "ag-other",
          name: "ag-other",
          title: "Other Antigravity task",
          status: "planning",
        }),
      );
      fs.writeFileSync(path.join(otherTaskDir, "prd.md"), "# Other PRD\n");
      const otherStart = spawnSync(
        PYTHON,
        [taskScript, "start", ".trellis/tasks/12-09-ag-other"],
        {
          cwd: tmpDir,
          encoding: "utf-8",
          env: { ...env, ANTIGRAVITY_CONVERSATION_ID: otherConvId },
        },
      );
      expect(otherStart.status, otherStart.stderr).toBe(0);

      // SessionStart with convId sees the exact matching active task
      const hookRes = runSessionStart({
        cwd: tmpDir,
        conversationId: convId,
      });
      expect(hookRes.status, hookRes.stderr).toBe(0);
      const parsed = JSON.parse(hookRes.stdout) as {
        injectSteps: { systemMessage: { systemMessage: string } }[];
      };
      const text = parsed.injectSteps[0].systemMessage.systemMessage;
      expect(text).toContain("12-09-ag-demo");
      expect(text).toContain("Status: IN_PROGRESS");
      expect(text).toContain("Task: Antigravity demo task");
      expect(text).not.toContain("Other Antigravity task");

      const finishRes = spawnSync(PYTHON, [taskScript, "finish"], {
        cwd: tmpDir,
        encoding: "utf-8",
        env,
      });
      expect(finishRes.status, finishRes.stderr).toBe(0);
      expect(fs.existsSync(sessionFile)).toBe(false);
    });

    it("cli_adapter.py maps antigravity commands to .agent/skills/ and detects .agent/", () => {
      const pyCode = [
        "import json, sys",
        "from pathlib import Path",
        "sys.path.insert(0, str(Path('.trellis/scripts')))",
        "from common.cli_adapter import CLIAdapter, detect_platform",
        "root = Path.cwd()",
        "adapter = CLIAdapter('antigravity')",
        "print(json.dumps({",
        "  'trellis_cmd': adapter.get_trellis_command_path('finish-work'),",
        "  'cmd_path': adapter.get_commands_path(root, 'trellis', 'continue.md').relative_to(root).as_posix(),",
        "  'detected': detect_platform(root),",
        "}))",
      ].join("\n");

      const res = spawnSync(PYTHON, ["-c", pyCode], {
        cwd: tmpDir,
        encoding: "utf-8",
      });
      expect(res.status, res.stderr).toBe(0);
      expect(JSON.parse(res.stdout)).toEqual({
        trellis_cmd: ".agent/skills/trellis-finish-work/SKILL.md",
        cmd_path: ".agent/skills/trellis-continue/SKILL.md",
        detected: "antigravity",
      });
    });
  });
});
