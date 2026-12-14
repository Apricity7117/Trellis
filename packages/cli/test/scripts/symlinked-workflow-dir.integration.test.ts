import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TEMPLATE_SCRIPTS = path.resolve(
  __dirname,
  "../../src/templates/trellis/scripts",
);

function hasPython(): boolean {
  try {
    execFileSync("python3", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!hasPython() || process.platform === "win32")(
  "task.py path-safety & symlink guards",
  () => {
    let base: string;
    let repo: string;

    beforeEach(() => {
      base = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-symlink-guard-"));
      repo = path.join(base, "repo");
      fs.mkdirSync(path.join(repo, ".trellis", "tasks"), { recursive: true });
      fs.cpSync(TEMPLATE_SCRIPTS, path.join(repo, ".trellis", "scripts"), {
        recursive: true,
      });
      spawnSync("git", ["init", "-q", repo], { encoding: "utf-8" });
    });

    afterEach(() => {
      fs.rmSync(base, { recursive: true, force: true });
    });

    it("refuses `..` traversal in select and archive", () => {
      const r1 = spawnSync(
        "python3",
        [".trellis/scripts/task.py", "select", "--host", "claude", "--source", "../escape.md"],
        {
          cwd: repo,
          encoding: "utf-8",
          env: { ...process.env, CLAUDE_CODE_SESSION_ID: "sess-1" },
        },
      );
      expect(r1.status).not.toBe(0);
      expect(JSON.parse(r1.stdout).status).toBe("invalid_source");

      const r2 = spawnSync(
        "python3",
        [".trellis/scripts/task.py", "archive", "../escape"],
        { cwd: repo, encoding: "utf-8" },
      );
      expect(r2.status).not.toBe(0);
      expect(JSON.parse(r2.stdout).status).toBe("invalid_source");
    });

    it("refuses symlinked task directories escaping .trellis/tasks/", () => {
      const outside = path.join(base, "outside");
      fs.mkdirSync(outside, { recursive: true });
      fs.writeFileSync(path.join(outside, "task_plan.md"), "# Secret\n");
      fs.symlinkSync(outside, path.join(repo, ".trellis", "tasks", "evil"), "dir");

      const listed = spawnSync(
        "python3",
        [".trellis/scripts/task.py", "list"],
        { cwd: repo, encoding: "utf-8" },
      );
      expect(listed.status).toBe(0);
      const parsed = JSON.parse(listed.stdout) as {
        candidates: { source: string }[];
        issues: { source: string; status: string }[];
      };
      expect(parsed.candidates).toEqual([]);
      expect(parsed.issues).toEqual([
        expect.objectContaining({
          source: ".trellis/tasks/evil",
          status: "invalid_source",
        }),
      ]);

      const sel = spawnSync(
        "python3",
        [".trellis/scripts/task.py", "select", "--host", "claude", "--source", ".trellis/tasks/evil/task_plan.md"],
        {
          cwd: repo,
          encoding: "utf-8",
          env: { ...process.env, CLAUDE_CODE_SESSION_ID: "sess-1" },
        },
      );
      expect(sel.status).not.toBe(0);
      expect(JSON.parse(sel.stdout).status).toBe("invalid_source");
    });

    it("refuses symlinked .trellis directory as uninitialized/unsafe", () => {
      const external = path.join(base, "external-trellis");
      fs.mkdirSync(path.join(external, "tasks"), { recursive: true });
      fs.cpSync(TEMPLATE_SCRIPTS, path.join(external, "scripts"), { recursive: true });
      const linkedRepo = path.join(base, "linked-repo");
      fs.mkdirSync(linkedRepo, { recursive: true });
      spawnSync("git", ["init", "-q", linkedRepo], { encoding: "utf-8" });
      fs.symlinkSync(external, path.join(linkedRepo, ".trellis"), "dir");

      const listed = spawnSync(
        "python3",
        [".trellis/scripts/task.py", "list"],
        { cwd: linkedRepo, encoding: "utf-8" },
      );
      expect(listed.status).not.toBe(0);
      expect(JSON.parse(listed.stdout).status).toBe("invalid_source");
    });
  },
);
