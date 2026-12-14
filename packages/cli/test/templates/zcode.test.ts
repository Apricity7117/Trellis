import { describe, expect, it } from "vitest";
import { getHooksConfig } from "../../src/templates/zcode/index.js";
import { collectZcodeTemplates } from "../../src/configurators/zcode.js";

describe("zcode getHooksConfig", () => {
  it("targets .zcode/config.json with hooks.enabled=true and only SessionStart", () => {
    const cfg = getHooksConfig();
    expect(cfg.targetPath).toBe("config.json");

    const parsed = JSON.parse(cfg.content) as {
      hooks: {
        enabled: boolean;
        events: Record<
          string,
          { matcher: string; hooks: { type: string; command: string; timeout: number }[] }[]
        >;
      };
    };

    expect(parsed.hooks.enabled).toBe(true);
    expect(Object.keys(parsed.hooks.events)).toEqual(["SessionStart"]);
    expect(parsed.hooks.events.SessionStart).toHaveLength(1);
    expect(parsed.hooks.events.SessionStart[0].matcher).toBe(
      "startup|clear|compact",
    );
    expect(parsed.hooks.events.SessionStart[0].hooks).toEqual([
      {
        type: "command",
        command: '{{PYTHON_CMD}} "${ZCODE_PROJECT_DIR}/.zcode/hooks/session-start.py"',
        timeout: 30,
      },
    ]);
  });

  it("anchors hook command to ${ZCODE_PROJECT_DIR} rather than relative .zcode/hooks/", () => {
    const cfg = getHooksConfig();
    expect(cfg.content).toContain("${ZCODE_PROJECT_DIR}/.zcode/hooks/session-start.py");
    expect(cfg.content).not.toMatch(/{{PYTHON_CMD}}\s+\.zcode\/hooks\//);
  });
});

describe("collectZcodeTemplates", () => {
  it("emits lightweight SessionStart hook, remember command, and skills without agents or heavy hooks", () => {
    const files = collectZcodeTemplates();

    expect(files.has(".zcode/config.json")).toBe(true);
    expect(files.has(".zcode/hooks/session-start.py")).toBe(true);
    expect(files.has(".zcode/commands/trellis/remember.md")).toBe(true);

    for (const skill of [
      "trellis-plan",
      "trellis-task",
      "trellis-update-spec",
      "trellis-session-insight",
    ]) {
      expect(files.has(`.zcode/skills/${skill}/SKILL.md`)).toBe(true);
    }

    for (const key of files.keys()) {
      expect(key.startsWith(".zcode/agents/")).toBe(false);
      expect(key).not.toContain("inject-workflow-state.py");
      expect(key).not.toContain("inject-subagent-context.py");
    }
  });
});
