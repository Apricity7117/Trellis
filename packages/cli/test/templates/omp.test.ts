import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { collectOmpTemplates } from "../../src/configurators/omp.js";
import { getExtensionTemplate } from "../../src/templates/pi/index.js";

type OmpEventHandler = (event: unknown, ctx?: unknown) => unknown;
type OmpExtension = (pi: {
  on?: (event: string, handler: OmpEventHandler) => void;
}) => void;

function loadOmpExtension(
  cwd = process.cwd(),
  env: NodeJS.ProcessEnv = {},
): OmpExtension {
  const compiled = ts.transpileModule(getExtensionTemplate(), {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const require = createRequire(import.meta.url);
  const moduleObject: { exports: { default?: OmpExtension } } = { exports: {} };
  const sandboxProcess = Object.create(process) as NodeJS.Process;
  const sandboxEnv = { ...process.env, ...env };
  delete sandboxEnv.TRELLIS_HOOKS;
  delete sandboxEnv.TRELLIS_DISABLE_HOOKS;
  delete sandboxEnv.TRELLIS_SUBAGENT_CHILD;
  Object.defineProperty(sandboxProcess, "cwd", { value: () => cwd });
  Object.defineProperty(sandboxProcess, "env", { value: sandboxEnv });
  const sandbox = vm.createContext({
    Buffer,
    console,
    exports: moduleObject.exports,
    module: moduleObject,
    process: sandboxProcess,
    require,
  });
  vm.runInContext(compiled, sandbox);
  const extension = moduleObject.exports.default;
  if (!extension) {
    throw new Error("OMP extension template has no default export");
  }
  return extension;
}

describe("omp lightweight templates", () => {
  it("reuses slim extension and ships remember command + 4 skills without agents", () => {
    const templates = collectOmpTemplates();
    const keys = [...templates.keys()];

    expect(templates.has(".omp/extensions/trellis/index.ts")).toBe(true);
    expect(templates.has(".omp/commands/trellis-remember.md")).toBe(true);

    for (const skill of [
      "trellis-update-spec",
      "trellis-plan",
      "trellis-task",
      "trellis-session-insight",
    ]) {
      expect(
        templates.has(`.omp/skills/${skill}/SKILL.md`),
        `missing ${skill}`,
      ).toBe(true);
    }

    expect(keys.some((k) => k.startsWith(".omp/agents/"))).toBe(false);
    expect(templates.has(".omp/commands/trellis-start.md")).toBe(false);
    expect(templates.has(".omp/commands/trellis-continue.md")).toBe(false);
    expect(templates.has(".omp/commands/trellis-finish-work.md")).toBe(false);
  });

  it("wraps commands with YAML frontmatter and strips source H1 heading", () => {
    const templates = collectOmpTemplates();
    const rememberCmd = templates.get(".omp/commands/trellis-remember.md");

    expect(rememberCmd).toBeDefined();
    expect(rememberCmd).toMatch(/^---\ndescription: .+\n---\n\n/);
    expect(rememberCmd).not.toMatch(/^---[\s\S]*?---\n\n# /);
  });

  it("injects slim session-context idempotently via before_agent_start", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-omp-slim-"));
    try {
      fs.mkdirSync(path.join(root, ".trellis", "spec", "core"), {
        recursive: true,
      });
      fs.writeFileSync(
        path.join(root, ".trellis", "spec", "core", "index.md"),
        "# Core Spec\n",
      );

      const handlers = new Map<string, OmpEventHandler>();
      loadOmpExtension(root)({
        on: (event, handler) => handlers.set(event, handler),
      });

      const beforeStart = handlers.get("before_agent_start");
      expect(beforeStart).toBeDefined();

      const first = beforeStart?.({ systemPrompt: "BASE" }) as {
        systemPrompt: string;
      };
      expect(first.systemPrompt).toContain("BASE");
      expect(first.systemPrompt).toContain("<session-context>");
      expect(first.systemPrompt).not.toContain("<first-reply-notice>");
      expect(first.systemPrompt).not.toContain("<workflow-state>");

      // Idempotent replacement on subsequent turns
      const second = beforeStart?.({ systemPrompt: first.systemPrompt }) as {
        systemPrompt: string;
      };
      expect(
        second.systemPrompt.match(/<session-context>/g)?.length,
      ).toBe(1);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
