import { describe, expect, it } from "vitest";
import { getHooksConfig } from "../../src/templates/cursor/index.js";
import { collectCursorTemplates } from "../../src/configurators/cursor.js";

describe("cursor getHooksConfig", () => {
  it("registers only sessionStart invoking session-start.py with -X utf8", () => {
    const parsed = JSON.parse(getHooksConfig()) as {
      version: number;
      hooks: Record<string, { command: string; timeout: number }[]>;
    };

    expect(parsed.version).toBe(1);
    expect(Object.keys(parsed.hooks)).toEqual(["sessionStart"]);
    expect(parsed.hooks.sessionStart).toHaveLength(1);
    expect(parsed.hooks.sessionStart[0].command).toBe(
      "{{PYTHON_CMD}} -X utf8 .cursor/hooks/session-start.py",
    );
    expect(parsed.hooks.sessionStart[0].timeout).toBe(30);
  });
});

describe("collectCursorTemplates", () => {
  it("emits lightweight sessionStart hook, remember command, and skills without agents", () => {
    const files = collectCursorTemplates();

    expect(files.has(".cursor/hooks.json")).toBe(true);
    expect(files.has(".cursor/hooks/session-start.py")).toBe(true);
    expect(files.has(".cursor/commands/trellis-remember.md")).toBe(true);

    for (const skill of [
      "trellis-plan",
      "trellis-task",
      "trellis-update-spec",
      "trellis-session-insight",
    ]) {
      expect(files.has(`.cursor/skills/${skill}/SKILL.md`)).toBe(true);
    }

    for (const key of files.keys()) {
      expect(key.startsWith(".cursor/agents/")).toBe(false);
      expect(key).not.toContain("inject-workflow-state.py");
      expect(key).not.toContain("inject-subagent-context.py");
    }
  });
});
