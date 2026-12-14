import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readOpenCodePackageIssue } from "../../src/utils/opencode-package.js";
import {
  DEFAULT_OPENCODE_VERSION,
  OPENCODE_ENTRIES,
  parseOpenCodeVersion,
  resolveOpenCodeSwitchRemovals,
  resolveOpenCodeVersion,
} from "../../src/utils/opencode-version.js";
import { updateHashes } from "../../src/utils/template-hash.js";

describe("opencode protocol helpers", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-oc-ver-"));
    fs.mkdirSync(path.join(tmpDir, ".trellis"), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("defaults new projects to V2 and preserves existing V1 installations", () => {
    expect(parseOpenCodeVersion(undefined)).toBeUndefined();
    expect(parseOpenCodeVersion("1")).toBe("1");
    expect(parseOpenCodeVersion("2")).toBe("2");
    expect(() => parseOpenCodeVersion("3")).toThrow("--opencode-version must be 1 or 2");
    expect(resolveOpenCodeVersion(tmpDir)).toBe(DEFAULT_OPENCODE_VERSION);

    const v1 = path.join(tmpDir, OPENCODE_ENTRIES["1"]);
    fs.mkdirSync(path.dirname(v1), { recursive: true });
    fs.writeFileSync(v1, "export default async () => ({})\n");
    expect(resolveOpenCodeVersion(tmpDir)).toBe("1");
    expect(resolveOpenCodeVersion(tmpDir, "2")).toBe("2");
  });

  it("rejects commonjs package.json for V2 and guards modified entries on switch", () => {
    const pkg = path.join(tmpDir, ".opencode", "package.json");
    fs.mkdirSync(path.dirname(pkg), { recursive: true });
    fs.writeFileSync(pkg, JSON.stringify({ type: "commonjs" }));
    expect(readOpenCodePackageIssue(pkg, "2")).toContain("requires module type");
    expect(readOpenCodePackageIssue(pkg, "1")).toBeNull();

    fs.writeFileSync(pkg, JSON.stringify({ type: "module" }));
    const v1 = path.join(tmpDir, OPENCODE_ENTRIES["1"]);
    fs.mkdirSync(path.dirname(v1), { recursive: true });
    const body = "export default async () => ({})\n";
    fs.writeFileSync(v1, body);

    expect(() => resolveOpenCodeSwitchRemovals(tmpDir, "2")).toThrow("modified or unowned");
    updateHashes(tmpDir, new Map([[OPENCODE_ENTRIES["1"], body]]));
    expect(resolveOpenCodeSwitchRemovals(tmpDir, "2")).toEqual([OPENCODE_ENTRIES["1"]]);
  });
});
