import { describe, expect, it } from "vitest";
import { collectReasonixTemplates } from "../../src/configurators/reasonix.js";

const EXPECTED_SKILLS = [
  "trellis-plan",
  "trellis-remember",
  "trellis-session-insight",
  "trellis-task",
  "trellis-update-spec",
];

describe("collectReasonixTemplates", () => {
  it("writes only the 5 lightweight skills under .reasonix/skills/", () => {
    const files = collectReasonixTemplates();

    const skillNames = [...files.keys()]
      .filter((key) => key.endsWith("/SKILL.md"))
      .map((key) => key.replace(/^\.reasonix\/skills\//, "").replace(/\/SKILL\.md$/, ""))
      .sort();

    expect(skillNames).toEqual(EXPECTED_SKILLS);

    for (const name of EXPECTED_SKILLS) {
      const content = files.get(`.reasonix/skills/${name}/SKILL.md`) ?? "";
      expect(content).toMatch(/^---\r?\n/);
      expect(content).toContain(`name: ${name}`);
      expect(content).toContain("description:");
      expect(content).not.toMatch(/^runAs:\s*subagent\s*$/m);
    }
  });

  it("emits no agents or subagent skills", () => {
    const files = collectReasonixTemplates();
    for (const key of files.keys()) {
      expect(key.startsWith(".reasonix/agents/")).toBe(false);
      expect(key).not.toContain("trellis-implement");
      expect(key).not.toContain("trellis-check");
      expect(key).not.toContain("trellis-research");
    }
  });
});
