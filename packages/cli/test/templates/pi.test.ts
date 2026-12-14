import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { collectPiTemplates } from "../../src/configurators/pi.js";
import {
  getExtensionTemplate,
  getSettingsTemplate,
} from "../../src/templates/pi/index.js";

type PiEventHandler = (event: unknown, ctx?: unknown) => unknown;
type PiExtensionFn = (pi: {
  on?: (event: string, handler: PiEventHandler) => void;
}) => void;

function loadPiExtension(
  cwd = process.cwd(),
  env: NodeJS.ProcessEnv = {},
): PiExtensionFn {
  const compiled = ts.transpileModule(getExtensionTemplate(), {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const require = createRequire(import.meta.url);
  const moduleObject: { exports: { default?: PiExtensionFn } } = {
    exports: {},
  };
  const sandboxProcess = Object.create(process) as NodeJS.Process;
  const sandboxEnv = { ...process.env };
  delete sandboxEnv.TRELLIS_HOOKS;
  delete sandboxEnv.TRELLIS_DISABLE_HOOKS;
  delete sandboxEnv.TRELLIS_SUBAGENT_CHILD;
  Object.assign(sandboxEnv, env);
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
    throw new Error("Pi extension template has no default export");
  }
  return extension;
}

describe("pi lightweight templates", () => {
  it("settings enable skill commands + slim extension + prompts without subagent packages", () => {
    const settings = JSON.parse(getSettingsTemplate().content) as {
      enableSkillCommands?: boolean;
      extensions?: string[];
      skills?: string[];
      prompts?: string[];
      packages?: unknown[];
    };

    expect(settings.enableSkillCommands).toBe(true);
    expect(settings.extensions).toEqual(["./extensions/trellis/index.ts"]);
    expect(settings.skills).toBeUndefined();
    expect(settings.prompts).toEqual(["./prompts"]);
    expect(settings.packages).toBeUndefined();
  });

  it("writes shared lightweight skills to .agents/skills/ and remember prompt to .pi/prompts/", () => {
    const templates = collectPiTemplates();
    const keys = [...templates.keys()];

    expect(templates.has(".pi/settings.json")).toBe(true);
    expect(templates.has(".pi/extensions/trellis/index.ts")).toBe(true);
    expect(templates.has(".pi/prompts/trellis-remember.md")).toBe(true);

    for (const skill of [
      "trellis-update-spec",
      "trellis-plan",
      "trellis-task",
      "trellis-session-insight",
    ]) {
      expect(
        templates.has(`.agents/skills/${skill}/SKILL.md`),
        `missing ${skill}`,
      ).toBe(true);
    }

    expect(keys.some((k) => k.startsWith(".pi/skills/"))).toBe(false);
    expect(keys.some((k) => k.startsWith(".pi/agents/"))).toBe(false);
    expect(templates.has(".pi/prompts/trellis-start.md")).toBe(false);
    expect(templates.has(".pi/prompts/trellis-continue.md")).toBe(false);
    expect(templates.has(".pi/prompts/trellis-finish-work.md")).toBe(false);
  });

  it("extension injects slim session-context via before_agent_start without subagent tools or first-reply-notice", () => {
    const root = mkdtempSync(join(tmpdir(), "trellis-pi-slim-"));
    try {
      mkdirSync(join(root, ".trellis", "spec", "core"), { recursive: true });
      writeFileSync(
        join(root, ".trellis", "spec", "core", "index.md"),
        "# Core Spec\n",
      );

      const handlers = new Map<string, PiEventHandler>();
      loadPiExtension(root)({
        on: (event, handler) => handlers.set(event, handler),
      });

      expect(handlers.has("before_agent_start")).toBe(true);
      expect(handlers.has("context")).toBe(true);
      expect(handlers.has("input")).toBe(false);

      const beforeStart = handlers.get("before_agent_start");
      const first = beforeStart?.({ systemPrompt: "BASE" }) as {
        systemPrompt: string;
      };
      expect(first.systemPrompt).toContain("BASE");
      expect(first.systemPrompt).toContain("<session-context>");
      expect(first.systemPrompt).not.toContain("<first-reply-notice>");
      expect(first.systemPrompt).not.toContain("trellis_subagent");

      // Idempotent replacement on subsequent turns
      const second = beforeStart?.({ systemPrompt: first.systemPrompt }) as {
        systemPrompt: string;
      };
      expect(second.systemPrompt.match(/<session-context>/g)?.length).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("skips registration when TRELLIS_HOOKS=0 or TRELLIS_SUBAGENT_CHILD=1", () => {
    for (const env of [
      { TRELLIS_HOOKS: "0" },
      { TRELLIS_SUBAGENT_CHILD: "1" },
    ]) {
      const handlers = new Map<string, PiEventHandler>();
      loadPiExtension(process.cwd(), env)({
        on: (event, handler) => handlers.set(event, handler),
      });
      expect(handlers.size).toBe(0);
    }
  });
});
