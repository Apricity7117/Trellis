import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { collectAntigravityTemplates } from "../../src/configurators/antigravity.js";
import { collectClaudeTemplates } from "../../src/configurators/claude.js";
import { writeTemplateMap } from "../../src/configurators/shared.js";
import { createWorkflowStructure } from "../../src/configurators/workflow.js";

const PYTHON = process.platform === "win32" ? "python" : "python3";

describe("slim session-start.py hook", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-hook-slim-"));
    await createWorkflowStructure(tmpDir, {
      projectType: "backend",
      skipSpecTemplates: true,
    });
    fs.mkdirSync(path.join(tmpDir, ".trellis", "spec", "core"), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, ".trellis", "spec", "core", "retry.md"),
      "# Retry Rule\nMax 2 attempts.\n",
    );
    fs.writeFileSync(
      path.join(tmpDir, ".trellis", "index.md"),
      "- .trellis/spec/core/retry.md — Retry contract for webhooks\n",
    );
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("injects bounded catalog + selected plan without first-reply-notice on Claude Code", async () => {
    await writeTemplateMap(tmpDir, collectClaudeTemplates());

    const taskScript = path.join(tmpDir, ".trellis", "scripts", "task.py");
    execFileSync(PYTHON, [taskScript, "create", "Webhook Retry", "--slug", "webhook-retry"], {
      cwd: tmpDir,
      env: { ...process.env, CLAUDE_CODE_SESSION_ID: "claude-sess-1" },
    });

    const hookScript = path.join(tmpDir, ".claude", "hooks", "session-start.py");
    const stdout = execFileSync(PYTHON, [hookScript], {
      cwd: tmpDir,
      encoding: "utf-8",
      input: JSON.stringify({
        session_id: "claude-sess-1",
        cwd: tmpDir,
        source: "startup",
      }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
    });

    const parsed = JSON.parse(stdout) as {
      hookSpecificOutput: { additionalContext: string };
    };
    const ctx = parsed.hookSpecificOutput.additionalContext;
    expect(ctx.length).toBeLessThanOrEqual(4000);
    expect(ctx).not.toContain("<first-reply-notice>");
    expect(ctx).not.toContain("<trellis-workflow>");
    expect(ctx).toContain(".trellis/spec/core/retry.md");
    expect(ctx).toContain("Selected plan: .trellis/tasks/");
    expect(ctx).toContain("Webhook Retry");
  });

  it("handles Antigravity SessionStart startup dedupe and PreInvocation compact checkpoint once", async () => {
    await writeTemplateMap(tmpDir, collectAntigravityTemplates());
    const hookScript = path.join(
      tmpDir,
      ".agents",
      "hooks",
      "trellis",
      "session-start.py",
    );
    const transcript = path.join(tmpDir, "transcript.jsonl");
    fs.writeFileSync(
      transcript,
      JSON.stringify({ type: "PLANNER_RESPONSE", step_index: 1 }) + "\n",
    );

    // 首次 SessionStart 注入
    const out1 = execFileSync(PYTHON, [hookScript], {
      cwd: tmpDir,
      encoding: "utf-8",
      input: JSON.stringify({
        hookEventName: "SessionStart",
        conversationId: "conv-agy-1",
        workspacePaths: [tmpDir],
        cwd: tmpDir,
        transcriptPath: transcript,
      }),
    });
    const p1 = JSON.parse(out1) as { injectSteps?: { systemMessage: { systemMessage: string } }[] };
    expect(p1.injectSteps?.[0]?.systemMessage.systemMessage).toContain(".trellis/spec/core/retry.md");

    // 重复 SessionStart 去重返回 {}
    const outDup = execFileSync(PYTHON, [hookScript], {
      cwd: tmpDir,
      encoding: "utf-8",
      input: JSON.stringify({
        hookEventName: "SessionStart",
        conversationId: "conv-agy-1",
        workspacePaths: [tmpDir],
        cwd: tmpDir,
        transcriptPath: transcript,
      }),
    });
    expect(JSON.parse(outDup)).toEqual({});

    // 普通 PreInvocation（尾部为 PLANNER_RESPONSE）零注入返回 {}
    const outNormal = execFileSync(PYTHON, [hookScript], {
      cwd: tmpDir,
      encoding: "utf-8",
      input: JSON.stringify({
        hookEventName: "PreInvocation",
        conversationId: "conv-agy-1",
        workspacePaths: [tmpDir],
        cwd: tmpDir,
        transcriptPath: transcript,
      }),
    });
    expect(JSON.parse(outNormal)).toEqual({});

    // 出现新的 CHECKPOINT（上下文压缩）后，PreInvocation 注入一次交接提示
    fs.appendFileSync(
      transcript,
      JSON.stringify({ type: "CHECKPOINT", step_index: 2 }) + "\n",
    );
    const outCompact = execFileSync(PYTHON, [hookScript], {
      cwd: tmpDir,
      encoding: "utf-8",
      input: JSON.stringify({
        hookEventName: "PreInvocation",
        conversationId: "conv-agy-1",
        workspacePaths: [tmpDir],
        cwd: tmpDir,
        transcriptPath: transcript,
      }),
    });
    const pCompact = JSON.parse(outCompact) as { injectSteps?: { systemMessage: { systemMessage: string } }[] };
    expect(pCompact.injectSteps?.[0]?.systemMessage.systemMessage).toContain("follows compact");

    // 同一 CHECKPOINT 再次 PreInvocation 不重复注入
    const outCompactRepeat = execFileSync(PYTHON, [hookScript], {
      cwd: tmpDir,
      encoding: "utf-8",
      input: JSON.stringify({
        hookEventName: "PreInvocation",
        conversationId: "conv-agy-1",
        workspacePaths: [tmpDir],
        cwd: tmpDir,
        transcriptPath: transcript,
      }),
    });
    expect(JSON.parse(outCompactRepeat)).toEqual({});
  });
});
