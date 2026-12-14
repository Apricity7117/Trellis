import { mkdirSync, renameSync, writeFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { randomUUID } from "node:crypto"

/** 写入脱敏钩子诊断元信息（不落盘提示词正文、会话 ID 或敏感信息） */
export function writeRuntimeStatus(directory, status, outputChars = 0, errorCategory) {
  const target = join(directory, ".trellis", ".runtime", "hooks", "opencode.json")
  const temporary = `${target}.${randomUUID()}.tmp`
  try {
    mkdirSync(join(directory, ".trellis", ".runtime", "hooks"), { recursive: true })
    writeFileSync(
      temporary,
      JSON.stringify({
        schema: 1,
        platform: "opencode",
        last_hook_at: new Date().toISOString(),
        last_status: status,
        last_output_chars: outputChars,
        ...(errorCategory ? { last_error_category: errorCategory } : {}),
      }) + "\n",
    )
    renameSync(temporary, target)
  } catch {
    try {
      rmSync(temporary, { force: true })
    } catch {
      /* 诊断失败不得阻断会话 */
    }
  }
}
