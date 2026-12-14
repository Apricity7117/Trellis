import { describe, expect, it } from "vitest";
import {
  COPILOT_INSTRUCTIONS_PATH,
  getCopilotInstructions,
  getHooksConfig,
} from "../../src/templates/copilot/index.js";
import { collectCopilotTemplates } from "../../src/configurators/copilot.js";

describe("copilot lightweight templates", () => {
  it("hooks.json registers only SessionStart with >=30s timeout", () => {
    const raw = getHooksConfig();
    const parsed = JSON.parse(raw) as {
      hooks?: Record<
        string,
        { type?: string; command?: string; timeout?: number }[]
      >;
    };

    expect(Object.keys(parsed.hooks ?? {})).toEqual(["SessionStart"]);
    expect(parsed.hooks?.SessionStart).toHaveLength(1);
    const handler = parsed.hooks?.SessionStart?.[0];
    expect(handler?.type).toBe("command");
    expect(handler?.command).toContain(
      "{{PYTHON_CMD}} .github/copilot/hooks/session-start.py",
    );
    expect(handler?.timeout).toBeGreaterThanOrEqual(30);
  });

  it("ships shared session-start.py, dual hook configs, remember prompt, 4 skills, and copilot instructions", () => {
    const files = collectCopilotTemplates();
    const keys = [...files.keys()];

    expect(files.has(".github/copilot/hooks/session-start.py")).toBe(true);
    expect(files.has(".github/copilot/hooks.json")).toBe(true);
    expect(files.has(".github/hooks/trellis.json")).toBe(true);
    expect(files.get(COPILOT_INSTRUCTIONS_PATH)).toBe(getCopilotInstructions());
    expect(files.has(".github/prompts/remember.prompt.md")).toBe(true);

    for (const skill of [
      "trellis-update-spec",
      "trellis-plan",
      "trellis-task",
      "trellis-session-insight",
    ]) {
      expect(
        files.has(`.github/skills/${skill}/SKILL.md`),
        `missing ${skill}`,
      ).toBe(true);
    }

    expect(keys.some((k) => k.startsWith(".github/agents/"))).toBe(false);
    expect(files.has(".github/prompts/start.prompt.md")).toBe(false);
    expect(files.has(".github/prompts/finish-work.prompt.md")).toBe(false);
    expect(
      files.has(".github/copilot/hooks/inject-workflow-state.py"),
    ).toBe(false);
  });
});
