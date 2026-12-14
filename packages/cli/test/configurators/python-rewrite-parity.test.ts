import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Verify python3 → python rewrite parity across guide/instruction write sites
 * (`.snow/SNOW.md` and `.github/copilot-instructions.md`).
 */
const { PYTHON3_LINE } = vi.hoisted(() => ({
  PYTHON3_LINE:
    "\n\nRun `python3 ./.trellis/scripts/task.py list` before starting.\n",
}));

vi.mock("../../src/templates/snow/index.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../src/templates/snow/index.js")>();
  return {
    ...actual,
    getSnowGuide: () => `${actual.getSnowGuide()}${PYTHON3_LINE}`,
  };
});

vi.mock("../../src/templates/copilot/index.js", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../src/templates/copilot/index.js")
    >();
  return {
    ...actual,
    getCopilotInstructions: () =>
      `${actual.getCopilotInstructions()}${PYTHON3_LINE}`,
  };
});

const {
  collectPlatformTemplates,
  configurePlatform,
} = await import("../../src/configurators/index.js");
const { setWriteMode } = await import("../../src/utils/file-writer.js");
const { resetResolvedPythonCommand, setResolvedPythonCommand } = await import(
  "../../src/configurators/shared.js"
);

const RAW_WRITE_SITES = [
  ["snow", ".snow/SNOW.md"],
  ["copilot", ".github/copilot-instructions.md"],
] as const;

async function configureInto(
  id: (typeof RAW_WRITE_SITES)[number][0],
  relPath: string,
): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `trellis-pyrewrite-${id}-`));
  try {
    await configurePlatform(id, dir);
    return fs.readFileSync(path.join(dir, ...relPath.split("/")), "utf-8");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe("python3 rewrite reaches guide/instruction write sites", () => {
  beforeEach(() => {
    setWriteMode("force");
  });

  afterEach(() => {
    resetResolvedPythonCommand();
    setWriteMode("ask");
  });

  it("leaves the literal alone under the default (POSIX) rendering", async () => {
    for (const [id, relPath] of RAW_WRITE_SITES) {
      const written = await configureInto(id, relPath);
      expect(written, `${id}: ${relPath}`).toContain(
        "python3 ./.trellis/scripts/task.py",
      );
    }
  });

  it("rewrites the literal under Windows rendering, matching collectTemplates", async () => {
    setResolvedPythonCommand("python");
    for (const [id, relPath] of RAW_WRITE_SITES) {
      const written = await configureInto(id, relPath);
      expect(written, `${id}: ${relPath}`).toContain(
        "python ./.trellis/scripts/task.py",
      );
      expect(written, `${id}: ${relPath}`).not.toContain("python3");
      expect(written, `${id}: ${relPath} must match the collected bytes`).toBe(
        collectPlatformTemplates(id)?.get(relPath),
      );
    }
  });
});
