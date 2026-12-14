/* global process */
import { TrellisContext, debugLog } from "../../lib/trellis-context.js"
import { buildSessionContext } from "../../lib/session-utils.js"
import { writeRuntimeStatus } from "../../lib/runtime-status.js"

const MARKER = "<session-context>\nTrellis SessionStart context."

// OpenCode V2 插件：纯 ESM 对象，零外部 SDK 依赖
export default {
  id: "trellis",
  async setup(ctx) {
    await ctx.session.hook("context", async event => {
      let directory
      try {
        if (process.env.TRELLIS_HOOKS === "0" || process.env.TRELLIS_DISABLE_HOOKS === "1") return
        const session = await ctx.session.get({ sessionID: event.sessionID })
        directory = session.location?.directory
        if (typeof directory !== "string") throw new Error("Session location is unavailable")
        const trellisCtx = new TrellisContext(directory)
        if (!trellisCtx.isTrellisProject()) return
        const text = buildSessionContext(trellisCtx, { sessionID: event.sessionID })
        event.system = event.system.filter(
          part => !(part?.type === "text" && part.text?.startsWith(MARKER)),
        )
        event.system.push({ type: "text", text })
        writeRuntimeStatus(directory, "ok", text.length)
      } catch (error) {
        const category = error instanceof Error ? error.name : "UnknownError"
        debugLog("session", "V2 context hook failed:", category)
        if (directory) writeRuntimeStatus(directory, "error", 0, category)
      }
    })
  },
}
