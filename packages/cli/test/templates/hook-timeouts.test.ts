/**
 * Regression guard for default SessionStart hook timeouts (GitHub issue #267).
 *
 * Windows Python cold start + session-start.py routinely exceed 10s, so all
 * hook-based platforms pin SessionStart timeout >= 30s (30000ms on Gemini)
 * and no longer register per-turn UserPromptSubmit/BeforeAgent hooks.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildAntigravityHooksJson } from "../../src/utils/antigravity-hooks.js";

const __filename = fileURLToPath(import.meta.url);
const TEMPLATES_ROOT = join(
  dirname(__filename),
  "..",
  "..",
  "src",
  "templates",
);

const PLATFORM_HOOK_CONFIGS = [
  {
    platform: "claude",
    source: () => readFileSync(join(TEMPLATES_ROOT, "claude/settings.json"), "utf-8"),
    schema: "nested",
    event: "SessionStart",
    unit: "s",
  },
  {
    platform: "codebuddy",
    source: () => readFileSync(join(TEMPLATES_ROOT, "codebuddy/settings.json"), "utf-8"),
    schema: "nested",
    event: "SessionStart",
    unit: "s",
  },
  {
    platform: "droid",
    source: () => readFileSync(join(TEMPLATES_ROOT, "droid/settings.json"), "utf-8"),
    schema: "nested",
    event: "SessionStart",
    unit: "s",
  },
  {
    platform: "qoder",
    source: () => readFileSync(join(TEMPLATES_ROOT, "qoder/settings.json"), "utf-8"),
    schema: "nested",
    event: "SessionStart",
    unit: "s",
  },
  {
    platform: "gemini",
    source: () => readFileSync(join(TEMPLATES_ROOT, "gemini/settings.json"), "utf-8"),
    schema: "nested",
    event: "SessionStart",
    unit: "ms",
  },
  {
    platform: "copilot",
    source: () => readFileSync(join(TEMPLATES_ROOT, "copilot/hooks.json"), "utf-8"),
    schema: "flat",
    event: "SessionStart",
    unit: "s",
  },
  {
    platform: "cursor",
    source: () => readFileSync(join(TEMPLATES_ROOT, "cursor/hooks.json"), "utf-8"),
    schema: "flat",
    event: "sessionStart",
    unit: "s",
  },
  {
    platform: "codex",
    source: () => readFileSync(join(TEMPLATES_ROOT, "codex/hooks.json"), "utf-8"),
    schema: "nested",
    event: "SessionStart",
    unit: "s",
  },
  {
    platform: "trae",
    source: () => readFileSync(join(TEMPLATES_ROOT, "trae/hooks.json"), "utf-8"),
    schema: "nested",
    event: "SessionStart",
    unit: "s",
  },
  {
    platform: "zcode",
    source: () => readFileSync(join(TEMPLATES_ROOT, "zcode/config.json"), "utf-8"),
    schema: "zcode",
    event: "SessionStart",
    unit: "s",
  },
  {
    platform: "antigravity",
    source: () => buildAntigravityHooksJson("python3"),
    schema: "named",
    namedHook: "trellis",
    event: "SessionStart",
    unit: "s",
  },
] as const;

function extractHookEntries(
  events: unknown,
  schema: "nested" | "flat" | "named" | "zcode",
): Record<string, unknown>[] {
  if (!Array.isArray(events)) return [];
  const out: Record<string, unknown>[] = [];
  for (const entry of events) {
    if (!entry || typeof entry !== "object") continue;
    if (schema === "nested" || schema === "zcode") {
      const inner = (entry as { hooks?: unknown }).hooks;
      if (Array.isArray(inner)) {
        for (const hook of inner) {
          if (hook && typeof hook === "object") {
            out.push(hook as Record<string, unknown>);
          }
        }
      }
    } else {
      out.push(entry as Record<string, unknown>);
    }
  }
  return out;
}

describe("hook-timeouts: SessionStart timeouts survive Windows Python cold start (issue #267)", () => {
  const MIN_SESSION_START_S = 30;

  for (const cfg of PLATFORM_HOOK_CONFIGS) {
    describe(cfg.platform, () => {
      const parsed = JSON.parse(cfg.source()) as Record<string, unknown>;
      let hookContainer: Record<string, unknown> | undefined;
      if (cfg.schema === "named") {
        hookContainer = parsed[cfg.namedHook] as Record<string, unknown> | undefined;
      } else if (cfg.schema === "zcode") {
        const hooksObj = parsed.hooks as { events?: Record<string, unknown> } | undefined;
        hookContainer = hooksObj?.events;
      } else {
        hookContainer = parsed.hooks as Record<string, unknown> | undefined;
      }

      it(`SessionStart timeout >= ${MIN_SESSION_START_S}${cfg.unit}`, () => {
        const min =
          cfg.unit === "ms" ? MIN_SESSION_START_S * 1000 : MIN_SESSION_START_S;
        const events = hookContainer?.[cfg.event];
        const hooks = extractHookEntries(events, cfg.schema);
        expect(hooks.length).toBeGreaterThan(0);
        for (const hook of hooks) {
          const value = hook.timeout;
          expect(typeof value).toBe("number");
          expect(value as number).toBeGreaterThanOrEqual(min);
        }
      });

      it("does not wire removed per-turn or subagent hook events", () => {
        for (const forbidden of [
          "UserPromptSubmit",
          "BeforeAgent",
          "userPromptSubmitted",
          "beforeSubmitPrompt",
          "SubagentStart",
          "PreToolUse",
        ]) {
          expect(hookContainer?.[forbidden]).toBeUndefined();
        }
      });
    });
  }
});
