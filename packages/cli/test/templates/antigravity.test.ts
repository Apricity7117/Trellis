import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  ANTIGRAVITY_HOOKS_PATH,
  ANTIGRAVITY_SESSION_HOOK,
  buildAntigravityHooksJson,
} from "../../src/utils/antigravity-hooks.js";
import { collectAntigravityTemplates } from "../../src/configurators/antigravity.js";
import { configurePlatform } from "../../src/configurators/index.js";
import { copyTrellisDir } from "../../src/templates/extract.js";
import { resetResolvedPythonCommand } from "../../src/configurators/shared.js";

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
    it("declares named hook 'trellis' with SessionStart + PreInvocation handlers and >=30s timeout", () => {
      const raw = buildAntigravityHooksJson("python3");
      const parsed = JSON.parse(raw) as Record<string, unknown>;

      expect(parsed).not.toHaveProperty("hooks");
      expect(parsed).toHaveProperty("trellis");

      const trellis = parsed.trellis as {
        SessionStart?: { type: string; command: string; timeout: number }[];
        PreInvocation?: { type: string; command: string; timeout: number }[];
      };

      for (const eventName of ["SessionStart", "PreInvocation"] as const) {
        const list = trellis[eventName];
        expect(Array.isArray(list), `${eventName} should be an array`).toBe(
          true,
        );
        expect(list).toHaveLength(1);
        const handler = list?.[0];
        expect(handler?.type).toBe("command");
        expect(handler?.command).toMatch(/\.\/hooks\/trellis\/session-start\.py$/);
        expect(handler?.timeout).toBeGreaterThanOrEqual(30);
      }
    });
  });

  describe("collectAntigravityTemplates", () => {
    it("emits lightweight 5 skills + slim hook under official .agents/ directory", () => {
      const files = collectAntigravityTemplates();
      const keys = [...files.keys()];

      expect(files.has(ANTIGRAVITY_HOOKS_PATH)).toBe(true);
      expect(files.has(ANTIGRAVITY_SESSION_HOOK)).toBe(true);

      for (const skill of [
        "trellis-remember",
        "trellis-update-spec",
        "trellis-plan",
        "trellis-task",
        "trellis-session-insight",
      ]) {
        expect(
          files.has(`.agents/skills/${skill}/SKILL.md`),
          `missing ${skill}`,
        ).toBe(true);
      }

      // Bundled references for trellis-plan and trellis-task
      expect(
        files.has(".agents/skills/trellis-plan/references/grilling.md"),
      ).toBe(true);
      expect(
        files.has(".agents/skills/trellis-task/references/resuming.md"),
      ).toBe(true);

      // No legacy .agent/ paths, removed bundled skills, or legacy commands
      expect(keys.some((k) => k.startsWith(".agent/"))).toBe(false);
      expect(files.has(".agents/skills/trellis-start/SKILL.md")).toBe(false);
      expect(files.has(".agents/skills/trellis-meta/SKILL.md")).toBe(false);
      expect(files.has(".agents/skills/trellis-channel/SKILL.md")).toBe(false);
      expect(files.has(".agents/skills/trellis-spec-bootstrap/SKILL.md")).toBe(
        false,
      );

      // Neutral rendering under shared .agents/skills/
      const remember = files.get(".agents/skills/trellis-remember/SKILL.md");
      expect(remember).toBeDefined();
      expect(remember).toMatch(/^---\nname: trellis-remember\n/);
    });
  });

  describe.skipIf(!hasPython())(
    "runtime SessionStart & PreInvocation checkpoint handoff",
    () => {
      let tmpDir: string;

      beforeEach(async () => {
        tmpDir = fs.mkdtempSync(
          path.join(os.tmpdir(), "trellis-antigravity-"),
        );
        await copyTrellisDir("scripts", path.join(tmpDir, ".trellis", "scripts"));
        fs.mkdirSync(path.join(tmpDir, ".trellis", "spec", "core"), {
          recursive: true,
        });
        fs.writeFileSync(
          path.join(tmpDir, ".trellis", "spec", "core", "index.md"),
          "# Core Spec\n",
        );
        fs.writeFileSync(
          path.join(tmpDir, ".trellis", "index.md"),
          "- [Core Guidelines](.trellis/spec/core/index.md)\n",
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
        cwd: string = path.join(tmpDir, ".agents"),
      ) {
        const env: NodeJS.ProcessEnv = { ...process.env };
        delete env.TRELLIS_CONTEXT_ID;
        delete env.CLAUDE_PROJECT_DIR;
        delete env.ANTIGRAVITY_AGENT;
        delete env.ANTIGRAVITY_CONVERSATION_ID;
        delete env.ANTIGRAVITY_NON_INTERACTIVE;
        delete env.TRELLIS_HOOKS;
        delete env.TRELLIS_DISABLE_HOOKS;
        for (const [k, v] of Object.entries(extraEnv)) {
          if (v === undefined) {
            Reflect.deleteProperty(env, k);
          } else {
            env[k] = v;
          }
        }

        return spawnSync(PYTHON, ["./hooks/trellis/session-start.py"], {
          cwd,
          input: JSON.stringify(payload),
          encoding: "utf-8",
          env,
        });
      }

      it("emits strict protojson injectSteps for normal cwd from .agents/ working dir", () => {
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
        expect(text).toContain("<current-state>");
        expect(text).toContain(".trellis/spec/core/index.md — Core Guidelines");
        expect(text).not.toContain("<first-reply-notice>");
        expect(text).not.toContain("<trellis-workflow>");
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
        expect(text).toContain(".trellis/spec/core/index.md — Core Guidelines");
      });

      it("resolves repo root from workspacePaths when cwd is empty", () => {
        const externalCwd = fs.mkdtempSync(
          path.join(os.tmpdir(), "trellis-ag-empty-cwd-"),
        );
        try {
          const res = spawnSync(
            PYTHON,
            [path.join(tmpDir, ".agents", "hooks", "trellis", "session-start.py")],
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
            ".trellis/spec/core/index.md — Core Guidelines",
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
        expect(JSON.parse(nonInteractive.stdout)).toEqual({});

        const disabled = runSessionStart(
          { cwd: tmpDir, conversationId: "ag-conv-skip-2" },
          { TRELLIS_HOOKS: "0" },
        );
        expect(disabled.status).toBe(0);
        expect(JSON.parse(disabled.stdout)).toEqual({});
      });

      it("aligns ANTIGRAVITY_CONVERSATION_ID in task.py with SessionStart conversationId", () => {
        const convId = "11111111-2222-3333-4444-555555555555";
        const taskDir = path.join(tmpDir, ".trellis", "tasks", "12-09-ag-demo");
        fs.mkdirSync(taskDir, { recursive: true });
        fs.writeFileSync(
          path.join(taskDir, "task_plan.md"),
          "# Antigravity demo task\n\n- [ ] Verify hook isolation\n",
        );

        const env: NodeJS.ProcessEnv = {
          ...process.env,
          ANTIGRAVITY_AGENT: "1",
          ANTIGRAVITY_CONVERSATION_ID: convId,
        };
        delete env.TRELLIS_CONTEXT_ID;

        const taskScript = path.join(tmpDir, ".trellis", "scripts", "task.py");

        const startRes = spawnSync(
          PYTHON,
          [
            taskScript,
            "select",
            "--host",
            "antigravity",
            ".trellis/tasks/12-09-ag-demo/task_plan.md",
          ],
          { cwd: tmpDir, encoding: "utf-8", env },
        );
        expect(startRes.status, startRes.stderr).toBe(0);

        // Concurrent Antigravity session should remain isolated
        const otherConvId = "66666666-7777-8888-9999-aaaaaaaaaaaa";
        const otherTaskDir = path.join(
          tmpDir,
          ".trellis",
          "tasks",
          "12-09-ag-other",
        );
        fs.mkdirSync(otherTaskDir, { recursive: true });
        fs.writeFileSync(
          path.join(otherTaskDir, "task_plan.md"),
          "# Other Antigravity task\n",
        );
        const otherStart = spawnSync(
          PYTHON,
          [
            taskScript,
            "select",
            "--host",
            "antigravity",
            ".trellis/tasks/12-09-ag-other/task_plan.md",
          ],
          {
            cwd: tmpDir,
            encoding: "utf-8",
            env: { ...env, ANTIGRAVITY_CONVERSATION_ID: otherConvId },
          },
        );
        expect(otherStart.status, otherStart.stderr).toBe(0);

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
        expect(text).toContain("Antigravity demo task");
        expect(text).not.toContain("Other Antigravity task");

        const finishRes = spawnSync(
          PYTHON,
          [taskScript, "unselect", "--host", "antigravity"],
          {
            cwd: tmpDir,
            encoding: "utf-8",
            env,
          },
        );
        expect(finishRes.status, finishRes.stderr).toBe(0);
      });
    },
  );
});
