import { describe, expect, it } from "vitest";
import {
  getRulesTemplate,
  getSettingsTemplate,
} from "../../src/templates/claude/index.js";
import { collectClaudeTemplates } from "../../src/configurators/claude.js";

describe("claude getSettingsTemplate", () => {
  it("returns valid JSON targeting settings.json", () => {
    const result = getSettingsTemplate();
    expect(result.targetPath).toBe("settings.json");
    expect(result.content.length).toBeGreaterThan(0);
    expect(() => JSON.parse(result.content)).not.toThrow();
  });

  it("pins CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR=1 in env", () => {
    const settings = JSON.parse(getSettingsTemplate().content) as {
      env?: Record<string, string>;
    };
    expect(settings.env?.CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR).toBe("1");
  });

  it("registers only SessionStart hooks invoking session-start.py", () => {
    const settings = JSON.parse(getSettingsTemplate().content) as {
      hooks: Record<
        string,
        {
          matcher: string;
          hooks: { type: string; command: string; timeout: number }[];
        }[]
      >;
      statusLine?: unknown;
    };

    expect(Object.keys(settings.hooks)).toEqual(["SessionStart"]);
    expect(settings.statusLine).toBeUndefined();

    const entries = settings.hooks.SessionStart;
    expect(entries.map((e) => e.matcher)).toEqual([
      "startup",
      "resume",
      "clear",
      "compact",
    ]);
    for (const entry of entries) {
      expect(entry.hooks).toHaveLength(1);
      expect(entry.hooks[0].command).toBe(
        "{{PYTHON_CMD}} .claude/hooks/session-start.py",
      );
      expect(entry.hooks[0].timeout).toBe(30);
    }
  });
});

describe("claude getRulesTemplate", () => {
  it("targets rules/trellis.md and imports root AGENTS.md", () => {
    const rules = getRulesTemplate();
    expect(rules.targetPath).toBe("rules/trellis.md");
    expect(rules.content.trim()).toBe("@../../AGENTS.md");
  });
});

describe("collectClaudeTemplates", () => {
  it("emits lightweight hooks, rules, remember command, and 4 skills without agents or heavy hooks", () => {
    const files = collectClaudeTemplates();

    expect(files.has(".claude/settings.json")).toBe(true);
    expect(files.has(".claude/rules/trellis.md")).toBe(true);
    expect(files.has(".claude/hooks/session-start.py")).toBe(true);
    expect(files.has(".claude/commands/trellis/remember.md")).toBe(true);

    for (const skill of [
      "trellis-plan",
      "trellis-task",
      "trellis-update-spec",
      "trellis-session-insight",
    ]) {
      expect(files.has(`.claude/skills/${skill}/SKILL.md`)).toBe(true);
    }

    for (const key of files.keys()) {
      expect(key.startsWith(".claude/agents/")).toBe(false);
      expect(key).not.toContain("statusline.py");
      expect(key).not.toContain("inject-workflow-state.py");
      expect(key).not.toContain("inject-subagent-context.py");
      expect(key).not.toContain("inject-shell-session-context.py");
    }
  });
});
