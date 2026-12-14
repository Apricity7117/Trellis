import { describe, expect, it } from "vitest";
import { getDshGuide } from "../../src/templates/dsh/index.js";
import { collectDshTemplates } from "../../src/configurators/dsh.js";
import { collectPiTemplates } from "../../src/configurators/pi.js";

describe("dsh getDshGuide", () => {
  it("documents lightweight skills and remember skill location", () => {
    const guide = getDshGuide();
    expect(guide.length).toBeGreaterThan(0);
    expect(guide).toContain("trellis-plan");
    expect(guide).toContain("trellis-task");
    expect(guide).toContain("trellis-update-spec");
    expect(guide).toContain("trellis-session-insight");
    expect(guide).toContain(".dsh/skills/trellis-remember/SKILL.md");
  });
});

describe("dsh collectDshTemplates", () => {
  it("writes trellis-remember under .dsh/skills/ and shared skills under .agents/skills/", () => {
    const files = collectDshTemplates();

    const remember = files.get(".dsh/skills/trellis-remember/SKILL.md");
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
    const dshFiles = collectDshTemplates();
    const piFiles = collectPiTemplates();
    for (const [key, content] of dshFiles) {
      if (!key.startsWith(".agents/skills/")) continue;
      expect(
        piFiles.get(key),
        `${key} must be byte-identical to Pi's shared-skill write`,
      ).toBe(content);
    }
  });

  it("ships DSH.md guide and emits no agents, hooks, or settings files", () => {
    const files = collectDshTemplates();
    expect(files.get(".dsh/DSH.md")).toBe(getDshGuide());
    for (const key of files.keys()) {
      expect(key.startsWith(".dsh/agents")).toBe(false);
      expect(key.startsWith(".dsh/hooks")).toBe(false);
      expect(key).not.toBe(".dsh/settings.json");
      expect(key).not.toBe(".dsh/config.toml");
    }
  });
});
