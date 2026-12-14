/* global process */
/**
 * Trellis OpenCode V1 Session Start Plugin
 * 使用 `experimental.chat.messages.transform` 向模型视图注入瘦身上下文，不污染持久化对话历史。
 */

import { TrellisContext, debugLog, isTrellisSubagent } from "../lib/trellis-context.js"
import {
  MESSAGES_TRANSFORM_HOOK,
  platformInputFromMessages,
  prependEphemeralText,
} from "../lib/context-visibility.js"
import { buildSessionContext } from "../lib/session-utils.js"
import { writeRuntimeStatus } from "../lib/runtime-status.js"

export default async ({ directory }) => {
  const ctx = new TrellisContext(directory)
  debugLog("session", "Plugin loaded, directory:", directory)

  return {
    [MESSAGES_TRANSFORM_HOOK]: async (_input, output) => {
      try {
        const messages = output?.messages
        const platformInput = platformInputFromMessages(messages)

        if (isTrellisSubagent(platformInput)) return
        if (process.env.TRELLIS_HOOKS === "0" || process.env.TRELLIS_DISABLE_HOOKS === "1") return
        if (!ctx.isTrellisProject()) return

        const context = buildSessionContext(ctx, platformInput)
        if (prependEphemeralText(messages, context)) {
          writeRuntimeStatus(directory, "ok", context.length)
        } else {
          writeRuntimeStatus(directory, "skipped", 0, "no-user-message")
        }
      } catch (error) {
        const category = error instanceof Error ? error.name : "UnknownError"
        debugLog("session", "Error in messages.transform:", category)
        writeRuntimeStatus(directory, "error", 0, category)
      }
    },
  }
}
