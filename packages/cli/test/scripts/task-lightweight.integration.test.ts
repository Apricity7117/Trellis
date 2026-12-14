import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createWorkflowStructure } from "../../src/configurators/workflow.js";

const PYTHON = process.platform === "win32" ? "python" : "python3";

function runTask(
  cwd: string,
  args: string[],
  env: Record<string, string> = {},
): { ok: boolean; data: Record<string, unknown> } {
  const script = path.join(cwd, ".trellis", "scripts", "task.py");
  try {
    const out = execFileSync(PYTHON, [script, ...args], {
      cwd,
      encoding: "utf-8",
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, data: JSON.parse(out) as Record<string, unknown> };
  } catch (err) {
    const stdout = (err as { stdout?: string }).stdout ?? "{}";
    return { ok: false, data: JSON.parse(stdout) as Record<string, unknown> };
  }
}

describe("lightweight task.py (.trellis/tasks/ + archive/)", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-task-lw-"));
    await createWorkflowStructure(tmpDir, {
      projectType: "backend",
      skipSpecTemplates: true,
    });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("creates a task_plan.md without task.json or jsonl manifests", () => {
    const res = runTask(tmpDir, ["create", "Payment Retry", "--slug", "payment-retry", "--no-select"]);
    expect(res.ok).toBe(true);
    expect(res.data.status).toBe("created");
    const taskRel = res.data.task as string;
    const planRel = res.data.source as string;
    expect(taskRel).toMatch(/^\.trellis\/tasks\/\d{2}-\d{2}-payment-retry$/);
    expect(planRel).toBe(`${taskRel}/task_plan.md`);
    expect(fs.existsSync(path.join(tmpDir, planRel))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, taskRel, "task.json"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, taskRel, "implement.jsonl"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, taskRel, "check.jsonl"))).toBe(false);
  });

  it("lists active tasks, skips archive/, and stays compatible with legacy prd.md tasks", () => {
    const created = runTask(tmpDir, ["create", "New Plan", "--slug", "new-plan", "--no-select"]);
    expect(created.ok).toBe(true);

    // 遗留任务目录仅含 prd.md
    const legacyDir = path.join(tmpDir, ".trellis", "tasks", "12-01-legacy-task");
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.writeFileSync(path.join(legacyDir, "prd.md"), "# Legacy PRD Title\n\nDetails\n");

    // 归档目录内的任务不应出现在活跃列表
    const archDir = path.join(tmpDir, ".trellis", "tasks", "archive", "2026-12", "12-01-done");
    fs.mkdirSync(archDir, { recursive: true });
    fs.writeFileSync(path.join(archDir, "task_plan.md"), "# Done Task\n");

    const listed = runTask(tmpDir, ["list"]);
    expect(listed.ok).toBe(true);
    const candidates = listed.data.candidates as { source: string; first_line: string }[];
    const sources = candidates.map((c) => c.source);
    expect(sources).toContain(created.data.source);
    expect(sources).toContain(".trellis/tasks/12-01-legacy-task/prd.md");
    expect(sources.some((s) => s.includes("/archive/"))).toBe(false);

    const archived = runTask(tmpDir, ["list-archive"]);
    expect(archived.ok).toBe(true);
    const archList = archived.data.archived as { source: string }[];
    expect(archList.map((a) => a.source)).toContain(
      ".trellis/tasks/archive/2026-12/12-01-done/task_plan.md",
    );
  });

  it("selects, restores bounded excerpt, omits unsafe HTML comments, and archives with binding cleanup", () => {
    const env = { CLAUDE_CODE_SESSION_ID: "session-abc-123" };
    const created = runTask(tmpDir, ["create", "Cache Cleanup", "--slug", "cache-cleanup"], env);
    expect(created.ok).toBe(true);
    expect(created.data.selection).toBe("selected");
    const planRel = created.data.source as string;
    const taskRel = created.data.task as string;

    const restored = runTask(tmpDir, ["selected", "--host", "claude"], env);
    expect(restored.ok).toBe(true);
    expect(restored.data.status).toBe("selected");
    expect(restored.data.source).toBe(planRel);
    expect(restored.data.excerpt_omitted).toBe(false);
    expect(restored.data.excerpt).toContain("Cache Cleanup");

    // 含 HTML 注释时必须省略摘录要求读取原件
    fs.appendFileSync(path.join(tmpDir, planRel), "\n<!-- hidden condition -->\n");
    const omitted = runTask(tmpDir, ["selected", "--host", "claude"], env);
    expect(omitted.data.excerpt_omitted).toBe(true);

    // 归档至 .trellis/tasks/archive/YYYY-MM/ 并自动清除会话绑定
    const arch = runTask(tmpDir, ["archive", taskRel], env);
    expect(arch.ok).toBe(true);
    expect(arch.data.status).toBe("archived");
    expect(arch.data.cleared_bindings).toBe(1);
    expect(arch.data.committed).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, taskRel))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, arch.data.destination as string, "task_plan.md"))).toBe(true);

    const afterArchive = runTask(tmpDir, ["selected", "--host", "claude"], env);
    expect(afterArchive.data.status).toBe("unbound");
  });
});
