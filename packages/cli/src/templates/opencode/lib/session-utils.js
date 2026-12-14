/* global process */
import { existsSync, readFileSync, readdirSync, statSync } from "fs"
import { join } from "path"
import { execFileSync } from "child_process"
import { platform } from "os"
import { debugLog } from "./trellis-context.js"

const PYTHON_CMD = platform() === "win32" ? "python" : "python3"
const MAX_CONTEXT_CHARS = 4000

function loadTrellisConfig(directory, contextKey = null) {
  const scriptPath = join(directory, ".trellis", "scripts", "get_context.py")
  if (!existsSync(scriptPath)) {
    return { isMonorepo: false, packages: {}, specScope: null, activeTaskPackage: null, defaultPackage: null }
  }
  try {
    const output = execFileSync(PYTHON_CMD, [scriptPath, "--mode", "packages", "--json"], {
      cwd: directory,
      timeout: 5000,
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        ...(contextKey ? { TRELLIS_CONTEXT_ID: contextKey } : {}),
      },
    })
    const data = JSON.parse(output)
    if (data.mode !== "monorepo") {
      return { isMonorepo: false, packages: {}, specScope: null, activeTaskPackage: null, defaultPackage: null }
    }
    const pkgDict = {}
    for (const pkg of (data.packages || [])) {
      pkgDict[pkg.name] = pkg
    }
    return {
      isMonorepo: true,
      packages: pkgDict,
      specScope: data.specScope || null,
      activeTaskPackage: data.activeTaskPackage || null,
      defaultPackage: data.defaultPackage || null,
    }
  } catch (e) {
    debugLog("session", "loadTrellisConfig error:", e.message)
    return { isMonorepo: false, packages: {}, specScope: null, activeTaskPackage: null, defaultPackage: null }
  }
}

function checkLegacySpec(directory, config) {
  if (!config.isMonorepo || Object.keys(config.packages).length === 0) return null
  const specDir = join(directory, ".trellis", "spec")
  if (!existsSync(specDir)) return null
  const hasLegacy = ["backend", "frontend"].some(name => existsSync(join(specDir, name, "index.md")))
  if (!hasLegacy) return null
  const pkgNames = Object.keys(config.packages).sort()
  const missing = pkgNames.filter(name => !existsSync(join(specDir, name)))
  if (missing.length === 0) return null
  if (missing.length === pkgNames.length) {
    return (
      `[!] Legacy spec structure detected: found \`spec/backend/\` or \`spec/frontend/\` ` +
      `but no package-scoped \`spec/<package>/\` directories.\n` +
      `Monorepo packages: ${pkgNames.join(", ")}`
    )
  }
  return `[!] Partial spec migration detected: packages ${missing.join(", ")} missing \`spec/<pkg>/\`.`
}

function resolveSpecScope(config) {
  if (!config.isMonorepo || Object.keys(config.packages).length === 0) return null
  const { specScope, activeTaskPackage, defaultPackage, packages } = config
  if (specScope == null) return null
  if (specScope === "active_task") {
    if (activeTaskPackage && activeTaskPackage in packages) return new Set([activeTaskPackage])
    if (defaultPackage && defaultPackage in packages) return new Set([defaultPackage])
    return null
  }
  if (Array.isArray(specScope)) {
    const valid = new Set(specScope.filter(entry => entry in packages))
    if (valid.size > 0) return valid
    if (defaultPackage && defaultPackage in packages) return new Set([defaultPackage])
  }
  return null
}

function collectSpecIndexPaths(directory, allowedPkgs) {
  const specDir = join(directory, ".trellis", "spec")
  const paths = []
  if (existsSync(join(specDir, "guides", "index.md"))) {
    paths.push(".trellis/spec/guides/index.md")
  }
  if (!existsSync(specDir)) return paths
  try {
    const subs = readdirSync(specDir)
      .filter(name => !name.startsWith(".") && name !== "guides" && statSync(join(specDir, name)).isDirectory())
      .sort()
    for (const sub of subs) {
      if (existsSync(join(specDir, sub, "index.md"))) {
        paths.push(`.trellis/spec/${sub}/index.md`)
      } else if (allowedPkgs === null || allowedPkgs.has(sub)) {
        const nested = readdirSync(join(specDir, sub))
          .filter(name => statSync(join(specDir, sub, name)).isDirectory())
          .sort()
        for (const layer of nested) {
          if (existsSync(join(specDir, sub, layer, "index.md"))) {
            paths.push(`.trellis/spec/${sub}/${layer}/index.md`)
          }
        }
      }
    }
  } catch {
    // ignore
  }
  return paths
}

function readDeveloper(directory) {
  try {
    const content = readFileSync(join(directory, ".trellis", ".developer"), "utf-8")
    for (const line of content.split(/\r?\n/)) {
      if (line.startsWith("name=")) return line.slice("name=".length).trim()
    }
  } catch {
    // ignore
  }
  return "(not initialized)"
}

function runGit(directory, args) {
  try {
    return execFileSync("git", args, {
      cwd: directory,
      timeout: 3000,
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "pipe"],
    }).trim()
  } catch {
    return ""
  }
}

function buildCompactCurrentState(ctx, specIndexPaths) {
  const directory = ctx.directory
  const developer = readDeveloper(directory)
  const lines = [`Developer: ${developer}`]

  const branch = runGit(directory, ["branch", "--show-current"]) || "(detached)"
  const dirtyCount = runGit(directory, ["status", "--porcelain"])
    .split(/\r?\n/)
    .filter(line => line.trim()).length
  lines.push(`Git: branch ${branch}; ${dirtyCount === 0 ? "clean" : `dirty ${dirtyCount} paths`}.`)

  const workspaceDir = join(directory, ".trellis", "workspace", developer)
  if (developer !== "(not initialized)" && existsSync(workspaceDir)) {
    try {
      const journals = readdirSync(workspaceDir)
        .filter(name => /^journal-\d+\.md$/.test(name))
        .sort((a, b) => Number(a.match(/\d+/)?.[0] || 0) - Number(b.match(/\d+/)?.[0] || 0))
      const journal = journals[journals.length - 1]
      if (journal) {
        const lineCount = readFileSync(join(workspaceDir, journal), "utf-8").split(/\r?\n/).length
        lines.push(`Journal: .trellis/workspace/${developer}/${journal}, ${lineCount} / 2000 lines.`)
      }
    } catch {
      // ignore
    }
  }

  try {
    const script = join(directory, ".trellis", "scripts", "common", "knowledge_catalog.py")
    lines.push(
      execFileSync(PYTHON_CMD, ["-I", "-X", "utf8", script], {
        cwd: directory,
        input: specIndexPaths.join("\n"),
        encoding: "utf8",
        timeout: 3000,
      }).trimEnd(),
    )
  } catch {
    lines.push("Open .trellis/index.md if present, or the relevant .trellis/spec/ index.")
  }

  return lines.join("\n")
}

export function buildSessionContext(ctx, platformInput = null) {
  const directory = ctx.directory
  const contextKey = typeof ctx.getContextKey === "function" ? ctx.getContextKey(platformInput) : null
  const config = loadTrellisConfig(directory, contextKey)
  const allowedPkgs = resolveSpecScope(config)
  const paths = collectSpecIndexPaths(directory, allowedPkgs)

  const parts = [
    `<session-context>\nTrellis SessionStart context. Orient from .trellis/index.md, spec, research, and active tasks.\n</session-context>`,
  ]

  const legacyWarning = checkLegacySpec(directory, config)
  if (legacyWarning) {
    parts.push(`<migration-warning>\n${legacyWarning}\n</migration-warning>`)
  }

  parts.push("<current-state>", buildCompactCurrentState(ctx, paths), "</current-state>")

  parts.push(
    "<guidelines>",
    "Before proposing a design or changing behavior, open the relevant entry above (or `.trellis/index.md` / `.trellis/spec/`) when project knowledge matters. " +
      "For earlier discussion history, use `trellis mem search` / `trellis mem context`. " +
      "When the user confirms or corrects a project rule, or implementation changes documented behavior, update the owning document in place (use `/trellis:remember` or `trellis-update-spec`), unless asked not to save. Journal entries are optional.",
    "</guidelines>",
  )

  parts.push(
    `<ready>\nContext loaded. Use project knowledge when relevant, follow the active plan under .trellis/tasks/, and keep docs in sync with confirmed rule or behavior changes.\n</ready>`,
  )

  const context = parts.join("\n\n")
  if (context.length <= MAX_CONTEXT_CHARS) return context
  const tail = context.slice(context.lastIndexOf("<ready>"))
  const marker = "\n[Trellis context truncated; open .trellis/index.md or .trellis/spec/]\n"
  const head = context.slice(0, MAX_CONTEXT_CHARS - tail.length - marker.length)
  return head.slice(0, head.lastIndexOf("\n") + 1).trimEnd() + marker + tail
}
