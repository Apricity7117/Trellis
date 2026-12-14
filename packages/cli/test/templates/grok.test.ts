import { describe, expect, it } from "vitest";
import { collectGrokTemplates } from "../../src/configurators/grok.js";

describe("grok collectGrokTemplates", () => {
  it("writes flat trellis-remember command and 4 lightweight skills under .grok/", () => {
    const files = collectGrokTemplates();

    expect(files.has(".grok/commands/trellis-remember.md")).toBe(true);
    expect(files.has(".grok/commands/trellis/remember.md")).toBe(false);

    for (const skill of [
      "trellis-plan",
      "trellis-task",
      "trellis-update-spec",
      "trellis-session-insight",
    ]) {
      expect(files.has(`.grok/skills/${skill}/SKILL.md`)).toBe(true);
    }
  });

  it("emits no agents, hooks, or shared .agents/skills/ dual-writes", () => {
    const files = collectGrokTemplates();
    for (const key of files.keys()) {
      expect(key.startsWith(".grok/agents/")).toBe(false);
      expect(key.startsWith(".grok/hooks/")).toBe(false);
      expect(key.startsWith(".agents/skills/")).toBe(false);
    }
  });
});
