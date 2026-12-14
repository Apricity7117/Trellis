import { describe, expect, it } from "vitest";
import { collectKiroTemplates } from "../../src/configurators/kiro.js";

describe("kiro lightweight templates", () => {
  it("ships SessionStart-only v1 hook config and shared session-start.py", () => {
    const files = collectKiroTemplates();
    expect(files.has(".kiro/hooks/session-start.py")).toBe(true);
    expect(files.has(".kiro/hooks/trellis.json")).toBe(true);

    const parsed = JSON.parse(files.get(".kiro/hooks/trellis.json") ?? "") as {
      version: string;
      hooks: {
        name: string;
        trigger: string;
        action: { type: string; command: string };
      }[];
    };

    expect(parsed.version).toBe("v1");
    expect(parsed.hooks).toHaveLength(1);
    expect(parsed.hooks[0]?.name).toBe("trellis-session-start");
    expect(parsed.hooks[0]?.trigger).toBe("SessionStart");
    expect(parsed.hooks[0]?.action.type).toBe("command");
    expect(parsed.hooks[0]?.action.command).toContain(
      ".kiro/hooks/session-start.py",
    );
  });

  it("ships the 5 core lightweight skills under .kiro/skills/ and no agents or legacy hooks", () => {
    const files = collectKiroTemplates();
    const keys = [...files.keys()];

    for (const skill of [
      "trellis-remember",
      "trellis-update-spec",
      "trellis-plan",
      "trellis-task",
      "trellis-session-insight",
    ]) {
      expect(
        files.has(`.kiro/skills/${skill}/SKILL.md`),
        `missing ${skill}`,
      ).toBe(true);
    }

    expect(keys.some((k) => k.startsWith(".kiro/agents/"))).toBe(false);
    expect(keys.some((k) => k.endsWith(".kiro.hook"))).toBe(false);
    expect(files.has(".kiro/hooks/inject-workflow-state.py")).toBe(false);
    expect(files.has(".kiro/hooks/inject-subagent-context.py")).toBe(false);
  });
});
