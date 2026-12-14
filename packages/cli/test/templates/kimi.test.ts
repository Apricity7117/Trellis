import { describe, expect, it } from "vitest";
import { collectKimiTemplates } from "../../src/configurators/kimi.js";
import { collectPiTemplates } from "../../src/configurators/pi.js";

describe("kimi collectKimiTemplates", () => {
  it("writes trellis-remember under .kimi-code/skills/ and shared skills under .agents/skills/", () => {
    const files = collectKimiTemplates();

    const remember = files.get(".kimi-code/skills/trellis-remember/SKILL.md");
    expect(remember).toBeDefined();
    expect(remember).toContain("name: trellis-remember");
    expect(files.has(".agents/skills/trellis-remember/SKILL.md")).toBe(false);

    for (const skill of [
      "trellis-plan",
      "trellis-task",
      "trellis-update-spec",
      "trellis-session-insight",
    ]) {
      expect(files.has(`.agents/skills/${skill}/SKILL.md`)).toBe(true);
    }
  });

  it("renders .agents/skills/ files byte-identically to Pi's shared writes", () => {
    const kimiFiles = collectKimiTemplates();
    const piFiles = collectPiTemplates();
    for (const [key, content] of kimiFiles) {
      if (!key.startsWith(".agents/skills/")) continue;
      expect(
        piFiles.get(key),
        `${key} must be byte-identical to Pi's shared-skill write`,
      ).toBe(content);
    }
  });

  it("emits no agents, hooks, or settings files", () => {
    const files = collectKimiTemplates();
    for (const key of files.keys()) {
      expect(key.startsWith(".kimi-code/agents/")).toBe(false);
      expect(key.startsWith(".kimi-code/hooks")).toBe(false);
      expect(key).not.toBe(".kimi-code/settings.json");
      expect(key).not.toBe(".kimi-code/config.toml");
      expect(key).not.toContain("trellis-implement");
      expect(key).not.toContain("trellis-check");
      expect(key).not.toContain("trellis-research");
    }
  });
});
