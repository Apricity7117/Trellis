import { describe, expect, it } from "vitest";
import {
  getConfigTemplate,
  getHooksConfig,
} from "../../src/templates/codex/index.js";
import { collectCodexTemplates } from "../../src/configurators/codex.js";
import { resolveAllAsSkills } from "../../src/configurators/shared.js";
import { AI_TOOLS } from "../../src/types/ai-tools.js";

describe("codex shared skills (from common source)", () => {
  it("resolves all common templates for codex context", () => {
    const skills = resolveAllAsSkills(AI_TOOLS.codex.templateContext);
    expect(skills.length).toBeGreaterThan(0);
    for (const skill of skills) {
      expect(skill.content).toContain("description:");
      expect(skill.content).toContain(`name: ${skill.name}`);
    }
  });

  it("does not include platform-specific syntax in resolved output", () => {
    const skills = resolveAllAsSkills(AI_TOOLS.codex.templateContext);
    for (const skill of skills) {
      expect(skill.content).not.toContain("/trellis:");
      expect(skill.content).not.toContain(".claude/");
      expect(skill.content).not.toContain(".cursor/");
    }
  });
});

describe("codex lightweight hooks & config", () => {
  it("hooks.json registers only SessionStart pointing at .codex/hooks/session-start.py", () => {
    const config = JSON.parse(getHooksConfig()) as {
      hooks: Record<
        string,
        { matcher?: string; hooks: { command: string; timeout?: number }[] }[]
      >;
    };

    expect(Object.keys(config.hooks)).toEqual(["SessionStart"]);
    expect(config.hooks.SessionStart).toHaveLength(1);
    const handler = config.hooks.SessionStart[0]?.hooks[0];
    expect(handler?.command).toContain(".codex/hooks/session-start.py");
    expect(handler?.timeout).toBeGreaterThanOrEqual(30);
  });

  it("config.toml keeps AGENTS.md fallback and omits legacy agent/multi_agent blocks", () => {
    const config = getConfigTemplate();
    expect(config.targetPath).toBe("config.toml");
    expect(config.content).toContain("project_doc_fallback_filenames");
    expect(config.content).toContain("AGENTS.md");
    expect(config.content).not.toMatch(/^\[features\.multi_agent_v2\]/m);
    expect(config.content).not.toMatch(/^\[agents\]/m);
  });

  it("collectCodexTemplates ships 5 skills under .agents/skills/, session-start hook, and no subagents", () => {
    const files = collectCodexTemplates();
    const keys = [...files.keys()];

    expect(files.has(".codex/config.toml")).toBe(true);
    expect(files.has(".codex/hooks.json")).toBe(true);
    expect(files.has(".codex/hooks/session-start.py")).toBe(true);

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

    expect(keys.some((k) => k.startsWith(".codex/agents/"))).toBe(false);
    expect(files.has(".codex/hooks/inject-workflow-state.py")).toBe(false);
    expect(files.has(".codex/hooks/inject-subagent-context.py")).toBe(false);
  });
});
