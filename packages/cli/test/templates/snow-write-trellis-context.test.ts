/**
 * Execute Snow's slim write-trellis-context.py SessionStart hook.
 */
import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { copyTrellisDir } from "../../src/templates/extract.js";

const __filename = fileURLToPath(import.meta.url);
const HOOK_SCRIPT = path.join(
  path.dirname(__filename),
  "..",
  "..",
  "src",
  "templates",
  "snow",
  "hooks",
  "write-trellis-context.py",
);

function resolvePython(): string | null {
  for (const candidate of ["python3", "python", process.env.PYTHON ?? ""]) {
    if (!candidate) continue;
    const probe = spawnSync(candidate, ["--version"], {
      encoding: "utf-8",
      windowsHide: true,
    });
    if (probe.status === 0) return candidate;
  }
  return null;
}

const PYTHON = resolvePython();

interface HookResult {
  status: number | null;
  stdout: string;
  stderr: string;
  payload: { additionalContext?: string; display?: string } | null;
}

async function writeFixtureRepo(root: string): Promise<void> {
  await copyTrellisDir("scripts", path.join(root, ".trellis", "scripts"));
  fs.writeFileSync(
    path.join(root, ".trellis", ".developer"),
    "name=snow-dev\n",
    "utf-8",
  );
  fs.mkdirSync(path.join(root, ".trellis", "spec", "guides"), {
    recursive: true,
  });
  fs.writeFileSync(
    path.join(root, ".trellis", "spec", "guides", "index.md"),
    "# Guides\n",
    "utf-8",
  );
  fs.writeFileSync(
    path.join(root, ".trellis", "index.md"),
    "- [Guide Index](.trellis/spec/guides/index.md)\n",
    "utf-8",
  );
}

function runHook(
  repo: string,
  opts: {
    stdin?: string;
    env?: Record<string, string | undefined>;
  } = {},
): HookResult {
  if (!PYTHON) {
    throw new Error("Python is required for snow hook execution tests");
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    SNOW_CWD: repo,
    TRELLIS_CONTEXT_ID: "",
    ...opts.env,
  };
  delete env.TRELLIS_HOOKS;
  delete env.TRELLIS_DISABLE_HOOKS;
  if (opts.env?.TRELLIS_HOOKS !== undefined) {
    env.TRELLIS_HOOKS = opts.env.TRELLIS_HOOKS;
  }

  const result = spawnSync(PYTHON, ["-X", "utf8", HOOK_SCRIPT], {
    cwd: repo,
    env,
    encoding: "utf-8",
    input: opts.stdin ?? "",
    windowsHide: true,
    timeout: 15_000,
  });

  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  let payload: HookResult["payload"] = null;
  const line = stdout
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .at(-1);
  if (line) {
    try {
      payload = JSON.parse(line) as HookResult["payload"];
    } catch {
      payload = null;
    }
  }

  return {
    status: result.status,
    stdout,
    stderr,
    payload,
  };
}

describe("snow slim write-trellis-context.py execution", () => {
  const tmpRoots: string[] = [];

  afterEach(() => {
    for (const root of tmpRoots.splice(0)) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  async function makeRepo(): Promise<string> {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-snow-hook-"));
    tmpRoots.push(root);
    await writeFixtureRepo(root);
    return root;
  }

  it.skipIf(!PYTHON)(
    "emits slim SessionStart JSON within 4000 chars and writes log snapshot",
    async () => {
      const repo = await makeRepo();
      const res = runHook(repo, {
        stdin: JSON.stringify({ sessionId: "sess-1", cwd: repo }),
      });

      expect(res.status, res.stderr).toBe(0);
      expect(res.payload).not.toBeNull();
      const ctx = res.payload?.additionalContext ?? "";
      expect(ctx).toContain("<session-context>");
      expect(ctx).toContain("Developer: snow-dev");
      expect(ctx).toContain(".trellis/spec/guides/index.md — Guide Index");
      expect(ctx).not.toContain("<first-reply-notice>");
      expect(ctx.length).toBeLessThanOrEqual(4000);
      expect(res.payload?.display).toContain("Trellis session context injected");

      const logPath = path.join(repo, ".snow", "log", "trellis-context.txt");
      expect(fs.existsSync(logPath)).toBe(true);
      expect(fs.readFileSync(logPath, "utf-8")).toBe(ctx);
    },
  );

  it.skipIf(!PYTHON)(
    "returns empty object silently when TRELLIS_HOOKS=0 or non-trellis dir",
    async () => {
      const repo = await makeRepo();
      const disabled = runHook(repo, { env: { TRELLIS_HOOKS: "0" } });
      expect(disabled.status).toBe(0);
      expect(disabled.payload).toEqual({});

      const bare = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-snow-bare-"));
      tmpRoots.push(bare);
      const nonTrellis = runHook(bare);
      expect(nonTrellis.status).toBe(0);
      expect(nonTrellis.payload).toEqual({});
    },
  );
});
