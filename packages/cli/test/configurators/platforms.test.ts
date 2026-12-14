import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  getConfiguredPlatforms,
  configurePlatform,
  collectPlatformTemplates,
  PLATFORM_IDS,
} from "../../src/configurators/index.js";
import { AI_TOOLS } from "../../src/types/ai-tools.js";
import {
  setWriteMode,
  startRecordingWrites,
  stopRecordingWrites,
} from "../../src/utils/file-writer.js";
import { initializeHashes } from "../../src/utils/template-hash.js";
import {
  getConfigTemplate as getCodexConfigTemplate,
  getHooksConfig as getCodexHooksConfig,
} from "../../src/templates/codex/index.js";
import { getHooksConfig as getCopilotHooksConfig } from "../../src/templates/copilot/index.js";
import { getHooksConfig as getCursorHooksConfig } from "../../src/templates/cursor/index.js";
import {
  getExtensionTemplate as getPiExtensionTemplate,
  getSettingsTemplate as getPiSettings,
} from "../../src/templates/pi/index.js";
import { getSettingsTemplate as getClaudeSettings } from "../../src/templates/claude/index.js";
import {
  resolvePlaceholders,
  resolveAllAsSkills,
  resolveAllAsSkillsNeutral,
  resolveBundledSkills,
  resolveCommands,
  resolveSkills,
  wrapWithCommandFrontmatter,
  replacePythonCommandLiterals,
  setResolvedPythonCommand,
  resetResolvedPythonCommand,
} from "../../src/configurators/shared.js";

const BUNDLED_SKILL_NAMES = [
  "trellis-plan",
  "trellis-session-insight",
  "trellis-task",
];
const PLAN_REFERENCE = path.join("trellis-plan", "references", "grilling.md");
const TASK_REFERENCE = path.join("trellis-task", "references", "resuming.md");

function readConfiguredFile(root: string, relativePath: string): string {
  return fs.readFileSync(path.join(root, ...relativePath.split("/")), "utf-8");
}

const CONFIGURE_ONLY_EMPTY_DIRS: Partial<
  Record<(typeof PLATFORM_IDS)[number], string[]>
> = {
  codex: [".codex/skills"],
};

function walkFiles(root: string, rel = ""): string[] {
  const found: string[] = [];
  const absDir = rel ? path.join(root, ...rel.split("/")) : root;
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const relEntry = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      found.push(...walkFiles(root, relEntry));
    } else {
      found.push(relEntry);
    }
  }
  return found;
}

function walkEmptyDirs(root: string, rel = ""): string[] {
  const found: string[] = [];
  const absDir = rel ? path.join(root, ...rel.split("/")) : root;
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const relEntry = rel ? `${rel}/${entry.name}` : entry.name;
    if (walkFiles(root, relEntry).length === 0) {
      found.push(relEntry);
    } else {
      found.push(...walkEmptyDirs(root, relEntry));
    }
  }
  return found;
}

function snapshotDir(root: string): Map<string, string> {
  const snapshot = new Map<string, string>();
  for (const relPath of walkFiles(root)) {
    snapshot.set(relPath, readConfiguredFile(root, relPath));
  }
  return snapshot;
}

describe("getConfiguredPlatforms", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-platforms-"));
    setWriteMode("force");
  });

  afterEach(() => {
    stopRecordingWrites();
    setWriteMode("ask");
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("returns empty set when no platform dirs exist", () => {
    expect(getConfiguredPlatforms(tmpDir).size).toBe(0);
  });

  it("does not treat native platform directories as Trellis installations", () => {
    for (const id of PLATFORM_IDS) {
      fs.mkdirSync(path.join(tmpDir, AI_TOOLS[id].configDir), {
        recursive: true,
      });
    }
    expect([...getConfiguredPlatforms(tmpDir)]).toEqual([]);
  });

  it("detects Trellis-namespaced legacy Windsurf workflows as devin", () => {
    const workflowsDir = path.join(tmpDir, ".windsurf", "workflows");
    fs.mkdirSync(workflowsDir, { recursive: true });
    expect(getConfiguredPlatforms(tmpDir).has("devin")).toBe(false);

    fs.writeFileSync(
      path.join(workflowsDir, "trellis-remember.md"),
      "# Trellis",
    );
    expect(getConfiguredPlatforms(tmpDir).has("devin")).toBe(true);
  });

  it("detects legacy tracked .agent/hooks.json as antigravity", () => {
    fs.mkdirSync(path.join(tmpDir, ".agent"), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, ".trellis"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, ".agent", "hooks.json"), '{"trellis":{}}');
    initializeHashes(tmpDir, { trackedPaths: [".agent/hooks.json"] });
    expect(getConfiguredPlatforms(tmpDir).has("antigravity")).toBe(true);
  });

  it("detects every platform from the files Trellis tracked for it", async () => {
    for (const id of PLATFORM_IDS) {
      const platformRoot = path.join(tmpDir, id);
      fs.mkdirSync(platformRoot, { recursive: true });
      const written = startRecordingWrites(platformRoot);
      try {
        await configurePlatform(id, platformRoot);
      } finally {
        stopRecordingWrites();
      }
      fs.mkdirSync(path.join(platformRoot, ".trellis"), { recursive: true });
      initializeHashes(platformRoot, { trackedPaths: written });

      expect([...getConfiguredPlatforms(platformRoot)]).toEqual([id]);
    }
  });

  it("ignores unrelated directories", () => {
    fs.mkdirSync(path.join(tmpDir, ".vscode"));
    fs.mkdirSync(path.join(tmpDir, ".git"));
    expect(getConfiguredPlatforms(tmpDir).size).toBe(0);
  });
});

describe("configurePlatform", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-configure-"));
    setWriteMode("force");
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    setWriteMode("ask");
  });

  it("configurePlatform writes collected templates byte-for-byte for every platform", async () => {
    for (const id of PLATFORM_IDS) {
      const platformDir = fs.mkdtempSync(
        path.join(os.tmpdir(), `trellis-parity-${id}-`),
      );
      try {
        await configurePlatform(id, platformDir);
        const templates = collectPlatformTemplates(id);
        expect(templates, `${id} should expose template tracking`).toBeInstanceOf(
          Map,
        );
        if (!templates) throw new Error(`${id} did not expose template tracking`);

        for (const [relativePath, expectedContent] of templates) {
          const targetPath = path.join(platformDir, ...relativePath.split("/"));
          expect(
            fs.existsSync(targetPath),
            `${id} should write ${relativePath}`,
          ).toBe(true);
          expect(readConfiguredFile(platformDir, relativePath)).toBe(
            expectedContent,
          );
        }
      } finally {
        fs.rmSync(platformDir, { recursive: true, force: true });
      }
    }
  });

  it("configurePlatform writes no undescribed file and is idempotent for every platform", async () => {
    for (const id of PLATFORM_IDS) {
      const platformDir = fs.mkdtempSync(
        path.join(os.tmpdir(), `trellis-reverse-${id}-`),
      );
      try {
        await configurePlatform(id, platformDir);
        const templates = collectPlatformTemplates(id);
        if (!templates) throw new Error(`${id} did not expose template tracking`);

        const undescribed = walkFiles(platformDir).filter(
          (relPath) => !templates.has(relPath),
        );
        expect(
          undescribed,
          `${id} wrote files that collectTemplates does not describe`,
        ).toEqual([]);

        expect(
          walkEmptyDirs(platformDir),
          `${id} created unexpected empty directories`,
        ).toEqual(CONFIGURE_ONLY_EMPTY_DIRS[id] ?? []);

        const first = snapshotDir(platformDir);
        await configurePlatform(id, platformDir);
        expect(snapshotDir(platformDir), `${id} is not idempotent`).toEqual(
          first,
        );
      } finally {
        fs.rmSync(platformDir, { recursive: true, force: true });
      }
    }
  });

  it("configurePlatform and collectTemplates agree under Windows python rendering", async () => {
    setResolvedPythonCommand("python");
    try {
      for (const id of PLATFORM_IDS) {
        const platformDir = fs.mkdtempSync(
          path.join(os.tmpdir(), `trellis-win-${id}-`),
        );
        try {
          await configurePlatform(id, platformDir);
          const templates = collectPlatformTemplates(id);
          if (!templates) {
            throw new Error(`${id} did not expose template tracking`);
          }

          const onDisk = walkFiles(platformDir);
          expect(
            onDisk.filter((relPath) => !templates.has(relPath)),
            `${id} wrote undescribed files under Windows rendering`,
          ).toEqual([]);

          for (const [relativePath, expectedContent] of templates) {
            expect(
              onDisk.includes(relativePath),
              `${id} should write ${relativePath}`,
            ).toBe(true);
            expect(
              readConfiguredFile(platformDir, relativePath),
              `${id}: ${relativePath} differs under Windows rendering`,
            ).toBe(expectedContent);
          }
        } finally {
          fs.rmSync(platformDir, { recursive: true, force: true });
        }
      }
    } finally {
      resetResolvedPythonCommand();
    }
  });

  it("configurePlatform('codex') writes 5 shared lightweight skills, config.toml, and SessionStart hook", async () => {
    await configurePlatform("codex", tmpDir);

    const expected = resolveAllAsSkillsNeutral(AI_TOOLS.codex.templateContext);
    const skillsRoot = path.join(tmpDir, ".agents", "skills");
    const actualNames = fs
      .readdirSync(skillsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    expect(actualNames).toEqual(
      [...expected.map((s) => s.name), ...BUNDLED_SKILL_NAMES].sort(),
    );
    expect(fs.existsSync(path.join(skillsRoot, PLAN_REFERENCE))).toBe(true);
    expect(fs.existsSync(path.join(skillsRoot, TASK_REFERENCE))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".codex", "agents"))).toBe(false);

    const config = getCodexConfigTemplate();
    expect(
      fs.readFileSync(path.join(tmpDir, ".codex", config.targetPath), "utf-8"),
    ).toBe(replacePythonCommandLiterals(config.content));

    const hooksContent = fs.readFileSync(
      path.join(tmpDir, ".codex", "hooks.json"),
      "utf-8",
    );
    const expectedPythonCmd =
      process.platform === "win32" ? "python" : "python3";
    expect(hooksContent).toContain(
      `"command": "${expectedPythonCmd} -X utf8 .codex/hooks/session-start.py"`,
    );
    expect(hooksContent).not.toContain("{{PYTHON_CMD}}");
  });

  it("configurePlatform('kiro') writes 5 lightweight skills and SessionStart-only v1 hook", async () => {
    await configurePlatform("kiro", tmpDir);

    const expected = resolveAllAsSkills(AI_TOOLS.kiro.templateContext);
    const skillsRoot = path.join(tmpDir, ".kiro", "skills");
    const actualNames = fs
      .readdirSync(skillsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    expect(actualNames).toEqual(
      [...expected.map((s) => s.name), ...BUNDLED_SKILL_NAMES].sort(),
    );
    expect(fs.existsSync(path.join(tmpDir, ".kiro", "agents"))).toBe(false);
    expect(
      fs.existsSync(path.join(tmpDir, ".kiro", "hooks", "session-start.py")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(tmpDir, ".kiro", "hooks", "trellis.json")),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".kiro", "hooks", "inject-workflow-state.py"),
      ),
    ).toBe(false);
  });

  it("configurePlatform('gemini') writes TOML remember command + shared .agents/skills/", async () => {
    await configurePlatform("gemini", tmpDir);

    const commandsDir = path.join(tmpDir, ".gemini", "commands", "trellis");
    const tomlFiles = fs
      .readdirSync(commandsDir)
      .filter((f) => f.endsWith(".toml"));
    expect(tomlFiles).toEqual(["remember.toml"]);

    expect(fs.existsSync(path.join(tmpDir, ".gemini", "skills"))).toBe(false);
    const skillsDir = path.join(tmpDir, ".agents", "skills");
    const skillDirs = fs
      .readdirSync(skillsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory());
    expect(skillDirs.length).toBe(
      resolveSkills(AI_TOOLS.gemini.templateContext).length +
        resolveBundledSkills(AI_TOOLS.gemini.templateContext).filter((file) =>
          file.relativePath.endsWith("/SKILL.md"),
        ).length,
    );
  });

  it("configurePlatform('antigravity') writes official .agents/ hooks and 5 neutral skills", async () => {
    await configurePlatform("antigravity", tmpDir);

    expect(fs.existsSync(path.join(tmpDir, ".agents", "hooks.json"))).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".agents", "hooks", "trellis", "session-start.py"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".agent"))).toBe(false);

    const skillsRoot = path.join(tmpDir, ".agents", "skills");
    for (const skill of [
      "trellis-remember",
      "trellis-update-spec",
      "trellis-plan",
      "trellis-task",
      "trellis-session-insight",
    ]) {
      expect(fs.existsSync(path.join(skillsRoot, skill, "SKILL.md"))).toBe(true);
    }
  });

  it("configurePlatform('devin') writes remember workflow + 4 lightweight skills", async () => {
    await configurePlatform("devin", tmpDir);

    const workflowsRoot = path.join(tmpDir, ".devin", "workflows");
    expect(fs.readdirSync(workflowsRoot)).toEqual(["trellis-remember.md"]);

    const skillsDir = path.join(tmpDir, ".devin", "skills");
    const skillDirs = fs
      .readdirSync(skillsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory());
    expect(skillDirs.length).toBe(4);
  });

  it("configurePlatform('qoder') writes remember command + 4 lightweight skills without agents", async () => {
    await configurePlatform("qoder", tmpDir);

    const ctx = AI_TOOLS.qoder.templateContext;
    const expectedCommands = resolveCommands(ctx);
    const expectedSkills = resolveSkills(ctx);

    const commandsDir = path.join(tmpDir, ".qoder", "commands");
    expect(fs.readdirSync(commandsDir)).toEqual(["trellis-remember.md"]);
    for (const cmd of expectedCommands) {
      const name = `trellis-${cmd.name}`;
      const actual = fs.readFileSync(
        path.join(commandsDir, `${name}.md`),
        "utf-8",
      );
      expect(actual).toBe(wrapWithCommandFrontmatter(name, cmd.content));
    }

    const skillsDir = path.join(tmpDir, ".qoder", "skills");
    const actualSkillDirs = fs
      .readdirSync(skillsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    expect(actualSkillDirs).toEqual(
      [...expectedSkills.map((s) => s.name), ...BUNDLED_SKILL_NAMES].sort(),
    );
    expect(fs.existsSync(path.join(tmpDir, ".qoder", "agents"))).toBe(false);
  });

  it("configurePlatform('grok') writes flat remember command and .grok lightweight skills without agents", async () => {
    await configurePlatform("grok", tmpDir);

    expect(
      fs.existsSync(
        path.join(tmpDir, ".grok", "commands", "trellis-remember.md"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".agents", "skills"))).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".grok", "skills", "trellis-plan", "SKILL.md"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".grok", "agents"))).toBe(false);
  });

  it("configurePlatform('snow') writes SessionStart-only hook, guide, remember command, and 4 skills", async () => {
    await configurePlatform("snow", tmpDir);

    expect(
      fs.existsSync(path.join(tmpDir, ".snow", "hooks", "onSessionStart.json")),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".snow", "hooks", "write-trellis-context.py"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(tmpDir, ".snow", "hooks", "onUserMessage.json")),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".snow", "hooks", "beforeSubAgentStart.json"),
      ),
    ).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".snow", "agents"))).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".snow", "commands", "trellis-remember.json"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".snow", "skills", "trellis-plan", "SKILL.md"),
      ),
    ).toBe(true);
    expect(
      fs.readFileSync(path.join(tmpDir, ".snow", "SNOW.md"), "utf-8"),
    ).toContain("onSessionStart.json");
  });

  it("configurePlatform('dsh') writes shared .agents/skills/, .dsh remember skill, and DSH.md", async () => {
    await configurePlatform("dsh", tmpDir);

    expect(
      fs.existsSync(
        path.join(tmpDir, ".dsh", "skills", "trellis-remember", "SKILL.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".agents", "skills", "trellis-plan", "SKILL.md"),
      ),
    ).toBe(true);
    expect(
      fs.readFileSync(path.join(tmpDir, ".dsh", "DSH.md"), "utf-8"),
    ).toContain("DeepSeek Harness");
    expect(fs.existsSync(path.join(tmpDir, ".dsh", "hooks"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".dsh", "agents"))).toBe(false);
  });

  it("configurePlatform('zcode') writes SessionStart-only config.json and .zcode-owned skills without agents", async () => {
    await configurePlatform("zcode", tmpDir);

    expect(fs.existsSync(path.join(tmpDir, ".agents", "skills"))).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".zcode", "commands", "trellis", "remember.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".zcode", "skills", "trellis-plan", "SKILL.md"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".zcode", "agents"))).toBe(false);

    const generatedConfig = readConfiguredFile(tmpDir, ".zcode/config.json");
    expect(generatedConfig).toContain(
      "${ZCODE_PROJECT_DIR}/.zcode/hooks/session-start.py",
    );
    expect(generatedConfig).not.toContain("inject-workflow-state.py");
    expect(generatedConfig).not.toContain("inject-subagent-context.py");
  });

  it("configurePlatform('copilot') writes shared session-start.py, dual hook configs, remember prompt, and 4 skills", async () => {
    await configurePlatform("copilot", tmpDir);

    expect(
      fs.existsSync(
        path.join(tmpDir, ".github", "copilot", "hooks", "session-start.py"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".github", "prompts", "remember.prompt.md"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".github", "agents"))).toBe(false);

    const expected = resolvePlaceholders(getCopilotHooksConfig());
    expect(readConfiguredFile(tmpDir, ".github/copilot/hooks.json")).toBe(
      expected,
    );
    expect(readConfiguredFile(tmpDir, ".github/hooks/trellis.json")).toBe(
      expected,
    );
  });

  it("configurePlatform('claude-code') writes SessionStart-only settings.json without statusLine", async () => {
    await configurePlatform("claude-code", tmpDir);
    const content = readConfiguredFile(tmpDir, ".claude/settings.json");
    expect(content).toBe(resolvePlaceholders(getClaudeSettings().content));
    expect(content).not.toContain("statusLine");
    expect(
      fs.existsSync(path.join(tmpDir, ".claude", "hooks", "statusline.py")),
    ).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".claude", "agents"))).toBe(false);
  });

  it("configurePlatform('droid') writes remember command + 4 lightweight skills without agents", async () => {
    await configurePlatform("droid", tmpDir);

    expect(
      fs.existsSync(
        path.join(tmpDir, ".factory", "commands", "trellis", "remember.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".factory", "skills", "trellis-plan", "SKILL.md"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".factory", "droids"))).toBe(false);
  });

  it("configurePlatform('pi') writes slim extension, settings, remember prompt, and shared skills without agents", async () => {
    await configurePlatform("pi", tmpDir);

    expect(
      readConfiguredFile(tmpDir, ".pi/settings.json"),
    ).toBe(resolvePlaceholders(getPiSettings().content));
    expect(
      readConfiguredFile(tmpDir, ".pi/extensions/trellis/index.ts"),
    ).toBe(replacePythonCommandLiterals(getPiExtensionTemplate()));
    expect(
      fs.existsSync(
        path.join(tmpDir, ".pi", "prompts", "trellis-remember.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".agents", "skills", "trellis-plan", "SKILL.md"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".pi", "agents"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".pi", "hooks"))).toBe(false);
  });

  it("cursor hooks.json registers only sessionStart", () => {
    const hooksConfig = JSON.parse(getCursorHooksConfig()) as {
      hooks: Record<string, unknown>;
    };
    expect(Object.keys(hooksConfig.hooks)).toEqual(["sessionStart"]);
  });

  it("codex & copilot hooks.json templates keep {{PYTHON_CMD}} placeholder", () => {
    expect(getCodexHooksConfig()).toContain(
      "{{PYTHON_CMD}} -X utf8 .codex/hooks/session-start.py",
    );
    expect(getCopilotHooksConfig()).toContain(
      "{{PYTHON_CMD}} .github/copilot/hooks/session-start.py",
    );
  });
});
