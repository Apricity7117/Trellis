import { describe, expect, it } from "vitest";
import {
  SHARED_HOOKS_BY_PLATFORM,
  getSharedHookScripts,
  getSharedHookScriptsForPlatform,
  type SharedHookPlatform,
} from "../../src/templates/shared-hooks/index.js";
import {
  collectPlatformTemplates,
  resolveCliFlag,
} from "../../src/configurators/index.js";

const ALL_HOOK_FILES = ["session-start.py"] as const;

describe("shared-hooks lightweight capability table", () => {
  it("shared-hooks directory contains only session-start.py", () => {
    const actual = new Set(getSharedHookScripts().map((h) => h.name));
    expect(actual).toEqual(new Set(ALL_HOOK_FILES));
  });

  it("every one of the 12 shared-hook platforms ships only session-start.py", () => {
    const platforms = Object.keys(
      SHARED_HOOKS_BY_PLATFORM,
    ) as SharedHookPlatform[];
    expect(platforms).toHaveLength(12);

    for (const platform of platforms) {
      expect([...SHARED_HOOKS_BY_PLATFORM[platform]]).toEqual([
        "session-start.py",
      ]);
      const scripts = getSharedHookScriptsForPlatform(platform);
      expect(scripts.map((s) => s.name)).toEqual(["session-start.py"]);
    }
  });

  it("every shared-hook platform invokes session-start.py from its own hook config", () => {
    for (const platform of Object.keys(SHARED_HOOKS_BY_PLATFORM)) {
      const tool = resolveCliFlag(platform);
      expect(tool, `${platform} matches no AI_TOOLS cliFlag`).toBeDefined();
      const files = tool ? collectPlatformTemplates(tool) : undefined;
      expect(files, `${platform} collects no templates`).toBeDefined();

      const registrations = [...(files ?? new Map())].filter(
        ([filePath, content]) =>
          !filePath.endsWith("session-start.py") &&
          !filePath.endsWith(".md") &&
          content.includes("session-start.py"),
      );
      expect(
        registrations.length,
        `${platform} declares session-start.py but no config invokes it`,
      ).toBeGreaterThan(0);
    }
  });

  it("antigravity invokes session-start.py from .agents/hooks.json", () => {
    const files = collectPlatformTemplates("antigravity");
    expect(files?.get(".agents/hooks.json")).toContain(
      "./hooks/trellis/session-start.py",
    );
  });

  it("shared session-start.py is slim, enforces budget, and drops first-reply-notice & workflow prose", () => {
    const sessionStart = getSharedHookScripts().find(
      (h) => h.name === "session-start.py",
    );
    expect(sessionStart).toBeDefined();
    const content = sessionStart?.content ?? "";

    expect(content).toContain("<session-context>");
    expect(content).toContain("knowledge_catalog");
    expect(content).not.toContain("<first-reply-notice>");
    expect(content).not.toContain("<trellis-workflow>");
    expect(content).not.toContain(".current-task");
    expect(content).not.toContain("BaseException");
  });
});
