import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  isTrellisSubagent,
  TrellisContext,
} from "../../src/templates/opencode/lib/trellis-context.js";
import {
  MESSAGES_TRANSFORM_HOOK,
} from "../../src/templates/opencode/lib/context-visibility.js";
import { buildSessionContext } from "../../src/templates/opencode/lib/session-utils.js";
import sessionStartV1Plugin from "../../src/templates/opencode/plugins/session-start.js";
import sessionStartV2Plugin from "../../src/templates/opencode/plugins/trellis/index.js";
import { collectOpenCodeTemplates } from "../../src/configurators/opencode.js";

interface ChatMessagePart {
  id?: string;
  sessionID?: string;
  messageID?: string;
  type: string;
  text?: string;
  synthetic?: boolean;
  metadata?: Record<string, unknown>;
}

interface TransformMessage {
  info: { role: string; sessionID?: string; agent?: string };
  parts: ChatMessagePart[];
}

interface TransformHooks {
  "experimental.chat.messages.transform": (
    input: object,
    output: { messages: TransformMessage[] },
  ) => Promise<void>;
}

function createTempTrellisProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "trellis-opencode-slim-"));
  mkdirSync(join(dir, ".trellis", "spec", "core"), { recursive: true });
  writeFileSync(
    join(dir, ".trellis", "spec", "core", "index.md"),
    "# Core Spec\n",
  );
  writeFileSync(join(dir, ".trellis", ".developer"), "name=tester\n");
  return dir;
}

describe("opencode template collection (V1 & V2)", () => {
  it("defaults to V2 plugin entry with zero-dependency module package.json and lightweight skills", () => {
    const files = collectOpenCodeTemplates();
    const keys = [...files.keys()];

    expect(files.has(".opencode/plugins/trellis/index.js")).toBe(true);
    expect(files.has(".opencode/plugins/session-start.js")).toBe(false);
    expect(JSON.parse(files.get(".opencode/package.json") ?? "")).toEqual({
      type: "module",
    });

    expect(files.has(".opencode/commands/trellis/remember.md")).toBe(true);
    for (const skill of [
      "trellis-update-spec",
      "trellis-plan",
      "trellis-task",
      "trellis-session-insight",
    ]) {
      expect(
        files.has(`.opencode/skills/${skill}/SKILL.md`),
        `missing ${skill}`,
      ).toBe(true);
    }

    expect(keys.some((k) => k.startsWith(".opencode/agents/"))).toBe(false);
    expect(files.has(".opencode/plugins/inject-workflow-state.js")).toBe(false);
    expect(files.has(".opencode/plugins/inject-subagent-context.js")).toBe(
      false,
    );
  });

  it("supports V1 protocol entry when version '1' is requested", () => {
    const files = collectOpenCodeTemplates("1");

    expect(files.has(".opencode/plugins/session-start.js")).toBe(true);
    expect(files.has(".opencode/plugins/trellis/index.js")).toBe(false);
    expect(files.has(".opencode/package.json")).toBe(true);
  });
});

describe("opencode slim session-start context", () => {
  let dir: string;

  beforeEach(() => {
    dir = createTempTrellisProject();
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("builds slim startup context within 4000 chars without first-reply-notice", () => {
    const ctx = new TrellisContext(dir);
    const context = buildSessionContext(ctx);

    expect(context.startsWith("<session-context>")).toBe(true);
    expect(context).toContain("<current-state>");
    expect(context).toContain("Developer: tester");
    expect(context).toContain("<guidelines>");
    expect(context).toContain("<ready>");
    expect(context).not.toContain("<first-reply-notice>");
    expect(context).not.toContain("Trellis SessionStart ✓");
    expect(context.length).toBeLessThanOrEqual(4000);
  });

  it("V2 plugin registers session context hook and idempotently replaces prior marker", async () => {
    let contextHandler:
      | ((event: {
          sessionID: string;
          system: { type: string; text?: string }[];
        }) => Promise<void>)
      | undefined;

    await sessionStartV2Plugin.setup({
      session: {
        hook: async (name: string, fn: typeof contextHandler) => {
          if (name === "context") contextHandler = fn;
        },
        get: async () => ({ location: { directory: dir } }),
      },
    });

    expect(contextHandler).toBeDefined();
    const event = {
      sessionID: "oc-v2-session",
      system: [{ type: "text", text: "BASE SYSTEM" }],
    };

    await contextHandler?.(event);
    expect(event.system).toHaveLength(2);
    expect(event.system[1]?.text).toContain("<session-context>");
    expect(event.system[1]?.text).toContain("Developer: tester");

    // Re-running replaces the injected part without duplicating it
    await contextHandler?.(event);
    expect(event.system).toHaveLength(2);
  });

  it("V1 plugin prepends ephemeral text onto latest user message without mutating stored parts", async () => {
    const hooks = (await sessionStartV1Plugin({
      directory: dir,
    })) as TransformHooks;

    const firstUser: TransformMessage = {
      info: { role: "user", sessionID: "oc-v1-a", agent: "build" },
      parts: [
        {
          id: "prt_000000000010abcdefghijklmn",
          sessionID: "oc-v1-a",
          messageID: "msg-1",
          type: "text",
          text: "First request",
        },
      ],
    };
    const originalParts = firstUser.parts;
    const messages = [firstUser];

    await hooks[MESSAGES_TRANSFORM_HOOK]({}, { messages });

    expect(originalParts).toHaveLength(1);
    expect(messages[0]).not.toBe(firstUser);
    expect(messages[0].parts[0]).toMatchObject({
      type: "text",
      synthetic: true,
    });
    expect(messages[0].parts[0].text).toMatch(/^<session-context>/);
    expect(messages[0].parts[0].text).not.toContain("<first-reply-notice>");
    expect(messages[0].parts[1]).toEqual(originalParts[0]);
  });

  it("isTrellisSubagent matches trellis subagent names and rejects unrelated ones", () => {
    expect(isTrellisSubagent({ agent: "trellis-implement" })).toBe(true);
    expect(isTrellisSubagent({ agent: "trellis-check" })).toBe(true);
    expect(isTrellisSubagent({ agent: "trellis-research" })).toBe(true);
    expect(isTrellisSubagent({ agent: "build" })).toBe(false);
    expect(isTrellisSubagent(null)).toBe(false);
  });
});
