import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getSettingsTemplate } from "../../src/templates/trae/index.js";
import { collectTraeTemplates } from "../../src/configurators/trae.js";
import {
  resolveAllAsSkills,
  resolveSkills,
  resolveBundledSkills,
} from "../../src/configurators/shared.js";
import { AI_TOOLS } from "../../src/types/ai-tools.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../../..");

describe("trae shared skills (from common source)", () => {
  it("resolves all common templates for trae context", () => {
    const skills = resolveAllAsSkills(AI_TOOLS.trae.templateContext);
    expect(skills.length).toBeGreaterThan(0);
    for (const skill of skills) {
      expect(skill.content).toContain("description:");
      expect(skill.content).toContain(`name: ${skill.name}`);
    }
  });

  it("does not include platform-specific syntax in resolved output", () => {
    const skills = resolveAllAsSkills(AI_TOOLS.trae.templateContext);
    for (const skill of skills) {
      expect(skill.content).not.toContain("/trellis:");
      expect(skill.content).not.toContain(".claude/");
      expect(skill.content).not.toContain(".cursor/");
    }
  });

  it("resolves bundled and auto-triggered skills for trae context", () => {
    expect(resolveBundledSkills(AI_TOOLS.trae.templateContext).length).toBeGreaterThan(0);
    expect(resolveSkills(AI_TOOLS.trae.templateContext).length).toBeGreaterThan(0);
  });
});

describe("trae lightweight hooks & template set", () => {
  it("hooks.json registers only SessionStart with version 1 and no matcher", () => {
    const settings = getSettingsTemplate();
    expect(settings.targetPath).toBe("hooks.json");

    const parsed = JSON.parse(settings.content) as {
      version?: number;
      hooks?: Record<
        string,
        { matcher?: string; hooks: { type: string; command: string; timeout: number }[] }[]
      >;
    };

    expect(parsed.version).toBe(1);
    expect(Object.keys(parsed.hooks ?? {})).toEqual(["SessionStart"]);
    const groups = parsed.hooks?.SessionStart ?? [];
    expect(groups).toHaveLength(1);
    expect(groups[0]).not.toHaveProperty("matcher");
    expect(groups[0]?.hooks[0]?.command).toContain(
      ".trae/hooks/session-start.py",
    );
    expect(groups[0]?.hooks[0]?.timeout).toBeGreaterThanOrEqual(30);
  });

  it("collectTraeTemplates emits remember command + 4 skills + session-start.py + hooks.json without agents", () => {
    const files = collectTraeTemplates();
    const keys = [...files.keys()];

    expect(files.has(".trae/hooks.json")).toBe(true);
    expect(files.has(".trae/hooks/session-start.py")).toBe(true);
    expect(files.has(".trae/commands/trellis-remember.md")).toBe(true);

    for (const skill of [
      "trellis-update-spec",
      "trellis-plan",
      "trellis-task",
      "trellis-session-insight",
    ]) {
      expect(
        files.has(`.trae/skills/${skill}/SKILL.md`),
        `missing ${skill}`,
      ).toBe(true);
    }

    expect(keys.some((k) => k.startsWith(".trae/agents/"))).toBe(false);
    expect(files.has(".trae/hooks/inject-workflow-state.py")).toBe(false);
    expect(files.has(".trae/hooks/inject-shell-session-context.py")).toBe(
      false,
    );
  });

  it("shared session-start.py detects .trae directory and TRAE_PROJECT_DIR env", () => {
    const hookPath = path.join(
      repoRoot,
      "packages/cli/src/templates/shared-hooks/session-start.py",
    );
    const content = fs.readFileSync(hookPath, "utf-8");
    expect(content).toContain('".trae"');
    expect(content).toContain("TRAE_PROJECT_DIR");
  });
});
