# Technical Design: Antigravity SessionStart Hook and Workflow Cleanup

## 1. Architecture & Boundaries

本次改动将 Antigravity 从「无钩子 + workflows/skills 混合」升级为「SessionStart 钩子驱动 + `.agent/` 纯技能模式」，保持 `agentCapable: false`（内联执行），不引入 `PreToolUse` 或 `PreInvocation`。

### 最终目标文件树（`trellis init --antigravity`）

```text
.agent/
├── hooks.json                          # 命名 hook "trellis" 注册 SessionStart
├── hooks/
│   └── session-start.py                # 来自 shared-hooks，自动输出 Antigravity injectSteps JSON
└── skills/
    ├── trellis-continue/SKILL.md       # 来自 common/commands/continue.md（复用 resolveAllAsSkills）
    ├── trellis-finish-work/SKILL.md    # 来自 common/commands/finish-work.md（复用 resolveAllAsSkills）
    ├── trellis-before-dev/SKILL.md     # 来自 common/skills/
    ├── trellis-brainstorm/SKILL.md
    ├── trellis-break-loop/SKILL.md
    ├── trellis-check/SKILL.md
    ├── trellis-update-spec/SKILL.md
    └── trellis-{channel,meta,session-insight,spec-bootstrap}/...
```

> `trellis-start` 由 `filterCommands()` 在 `hasHooks: true` 时自动省略；`.agent/workflows/` 不再生成。

### 模块边界

| 层 | 负责文件 | 职责 |
|---|---|---|
| 平台注册表 | `packages/cli/src/types/ai-tools.ts` | 将 `antigravity` 更新为 `configDir: ".agent"`、`hasPythonHooks: true`、`hasHooks: true`、`cmdRefPrefix: "/trellis-"`、`userActionLabel: "Skills"` |
| 模板与配置器 | `packages/cli/src/templates/antigravity/{hooks.json,index.ts}`, `packages/cli/src/configurators/{antigravity.ts,shared.ts}` | 提供 `hooks.json` 模板、放宽 `filterCommands()` 仅依赖 `hasHooks`、单一事实源 `collectAntigravityTemplates()` |
| 共享钩子分发与运行时 | `packages/cli/src/templates/shared-hooks/{index.ts,session-start.py}` | 声明 `antigravity: ["session-start.py"]`，并在 `session-start.py` 中增加 Antigravity 平台检测、根路径解析与严格 protojson 输出 |
| 会话身份与平台检测脚本 | `packages/cli/src/templates/trellis/scripts/common/{active_task.py,cli_adapter.py}` 及 `.trellis/scripts/common/` 双树同步 | 注册 `antigravity` 与 `ANTIGRAVITY_CONVERSATION_ID`；将 `cli_adapter.py` 从 `.agent/workflows/` 切至 `.agent/skills/` |
| 卸载与可逆消融 | `packages/cli/src/utils/{uninstall-scrubbers.ts,managed-removal.ts}` | 新增 `scrubAntigravityHooksJson()` 处理命名 hook 结构与相对路径解析，并注册 `.agent/hooks.json` |
| 升级迁移 | `packages/cli/src/migrations/manifests/0.6.18.json` | 声明删除 `.agent/workflows/{start,continue,finish-work}.md` |

---

## 2. Data Flow & Contracts

### 2.1 `.agent/hooks.json` 模板契约

文件：`packages/cli/src/templates/antigravity/hooks.json`

```json
{
  "trellis": {
    "SessionStart": [
      {
        "type": "command",
        "command": "{{PYTHON_CMD}} ./hooks/session-start.py",
        "timeout": 30
      }
    ]
  }
}
```

设计要点：
- 顶层键 `"trellis"` 为 Antigravity 命名 hook 标识，与用户可能定义的其他命名 hook（如 `"lint-checker"`）完全正交。
- `SessionStart` 按 Antigravity 官方契约为扁平 handler 数组（无 `matcher` 与内层 `hooks` 包装）。
- `command` 使用 `./hooks/session-start.py`：因为 Antigravity 以 `hooks.json` 所在目录（`.agent/`）作为 hook 进程工作目录。同时该字符串包含 `hooks/session-start.py`，满足 `shared-hooks.test.ts` 的注册路径检测约定。
- `timeout: 30`（单位：秒）满足 Windows Python 冷启动 30s 下限要求（issue #267）。
- `packages/cli/src/templates/antigravity/index.ts` 使用 `createTemplateReader(import.meta.url)` 导出 `getHooksConfig = (): string => getConfig("hooks.json")`，与 `cursor/index.ts` 一致；`scripts/copy-templates.js` 自动复制 `src/templates/antigravity/hooks.json` 到 `dist/templates/antigravity/hooks.json`。

### 2.2 `session-start.py` Antigravity 分支设计

1. **跳过开关**（`should_skip_injection`）：
   在 `non_interactive_vars` 中追加 `"ANTIGRAVITY_NON_INTERACTIVE"`。
2. **平台检测**（`_detect_platform`）：
   - 将 Antigravity 判定置于 `CLAUDE_PROJECT_DIR` 之前，避免外层 shell 遗留的 Claude 兼容环境变量劫持识别：
     - 若 `".agent"` in `Path(sys.argv[0]).parts` → 返回 `"antigravity"`；
     - 在 `env_map` 中（`CLAUDE_PROJECT_DIR` 之前）检查 `"ANTIGRAVITY_CONVERSATION_ID"` / `"ANTIGRAVITY_AGENT"` → 返回 `"antigravity"`。
   - 注意：`script_parts` 检查 `".agent"` 放最前（或紧随 `cursor_version` 之后）能确保由 `.agent/hooks/session-start.py` 启动时即使在嵌套终端（如 Claude 内启动 Antigravity）中也始终准确识别为 `"antigravity"`，不影响其他平台。
3. **项目根解析**（`_resolve_project_dir`）：
   抽取辅助函数替代原先 `Path(hook_input.get("cwd", ".")).resolve()` 的直读逻辑：
   - 优先检查现有 `project_dir_env_vars`（各平台 `*_PROJECT_DIR`）；
   - 否则依次构造候选起点：
     1. 非空 `hook_input.get("cwd")`（做 `_normalize_windows_shell_path`）；
     2. `hook_input.get("workspacePaths")` 中的首个非空字符串（做 `_normalize_windows_shell_path`）；
     3. 当前进程目录 `Path.cwd()`。
   - 对每个候选目录向上遍历父目录寻找包含 `.trellis/` 的目录；找到即返回该目录。若所有候选均无 `.trellis/`，回退到首个候选目录的 `.resolve()`（保持既有非 Trellis 项目的容错行为）。
   - 该逻辑同时解决两类 Antigravity 边界：
     - `cwd` 为子目录时正确回到仓库根；
     - `cwd` 为空字符串（无默认工作区）或进程从 `.agent/` 启动时，通过 `workspacePaths[0]` 或向上查找一层即准确命中仓库根。
4. **严格 protojson 输出**：
   ```python
   if platform == "antigravity":
       print(
           json.dumps(
               {
                   "injectSteps": [
                       {
                           "systemMessage": {
                               "systemMessage": context_text,
                           }
                       }
                   ]
               },
               ensure_ascii=False,
           ),
           flush=True,
       )
       return
   ```
   不输出 `hookSpecificOutput` 或 `additional_context`，严格符合 `SessionStart` protojson schema。

### 2.3 会话身份一致性（`SessionStart` ↔ `task.py`）

- **SessionStart 侧**：
  - stdin 携带 `{"conversationId": "<uuid>", ...}`；
  - `_detect_platform()` 返回 `"antigravity"`；
  - `active_task.resolve_context_key(hook_input, platform="antigravity")` 命中 `_CONVERSATION_KEYS` 中的 `"conversationId"` → 输出 `antigravity_<uuid>`。
- **task.py 侧**（在 `run_command` 子进程中执行）：
  - 子进程继承 `ANTIGRAVITY_CONVERSATION_ID=<uuid>`；
  - `active_task._ENV_CONVERSATION_KEYS` 新增 `("antigravity", ("ANTIGRAVITY_CONVERSATION_ID",))`（与 `("cursor", ...)` 同表，放在合理位置，附 2026-12-09 CLI `cli-1.5.27` 实测注释）；
  - `active_task._KNOWN_PLATFORMS` 新增 `"antigravity"`；
  - `resolve_context_key()` 命中环境变量 → 输出相同的 `antigravity_<uuid>`。
- **双树同步契约**：`packages/cli/src/templates/trellis/scripts/common/active_task.py` 与 `.trellis/scripts/common/active_task.py`、`cli_adapter.py` 与 `.trellis/scripts/common/cli_adapter.py` 必须保持字节完全一致（受 `test/templates/trellis.test.ts` 与 `filesystem-safety.md` dogfood 规则保护）。

### 2.4 `filterCommands()` 与 `collectAntigravityTemplates()`

- `packages/cli/src/configurators/shared.ts:391-399`：
  ```ts
  function filterCommands(
    templates: CommonTemplate[],
    ctx: TemplateContext,
  ): CommonTemplate[] {
    if (ctx.hasHooks) {
      return templates.filter((t) => t.name !== "start");
    }
    return templates;
  }
  ```
  验证现有 21 个平台：此前所有 `hasHooks: true` 的平台（Claude、Cursor、Kiro、Gemini、Qoder、CodeBuddy、Copilot、Droid、Pi、ZCode、Trae、OMP、Snow）均满足 `agentCapable: true`，因此改为 `if (ctx.hasHooks)` 对其他 21 个平台零行为变化，并自然覆盖 `hasHooks: true, agentCapable: false` 的 Antigravity。
- `packages/cli/src/configurators/antigravity.ts`：
  ```ts
  export function collectAntigravityTemplates(): Map<string, string> {
    const ctx = AI_TOOLS.antigravity.templateContext;
    const files = collectSkillTemplates(
      ".agent/skills",
      resolveAllAsSkills(ctx),
      resolveBundledSkills(ctx),
    );
    for (const [k, v] of collectSharedHooks(".agent/hooks", "antigravity")) {
      files.set(k, v);
    }
    files.set(".agent/hooks.json", resolvePlaceholders(getHooksConfig()));
    return files;
  }
  ```
  由 `fromTemplates(collectAntigravityTemplates)` 派生 `configure`，确保 `init` 与 `update` 文件集严格一致。

### 2.5 Antigravity `hooks.json` 卸载与消融清理器

在 `packages/cli/src/utils/uninstall-scrubbers.ts` 中新增 `scrubAntigravityHooksJson(content: string, deletedPaths: readonly string[], configBaseDir = ".agent"): ScrubResult`：

1. 解析 JSON；非法 JSON 或非 plain object 时原样返回 `{ content, fullyEmpty: false }`。
2. 命令路径匹配 helper：对 `command` 末尾 token 去引号后，若为相对路径（如 `./hooks/session-start.py` 或 `hooks/session-start.py`），先通过 `path.posix.normalize(path.posix.join(configBaseDir, lastToken))` 归一化为 `.agent/hooks/session-start.py`，再与 `deletedPaths` 做精确或 `endsWith("/" + p)` 匹配（同时兼容用户手动改成绝对路径或仓库根相对路径的写法）。
3. 遍历顶层每个命名 hook（`root[hookName]`）：
   - 非对象跳过保留；
   - 遍历对象内每个事件键：
     - 对扁平事件（`SessionStart`、`PreInvocation`、`PostInvocation`、`Stop`）：过滤数组内匹配 `deletedPaths` 的 handler 对象；
     - 对分组事件（`PreToolUse`、`PostToolUse`）：过滤每个 `{ matcher, hooks: [...] }` 内层 `hooks` 数组，内层清空则移除该 matcher 块；
     - 若事件数组清空则删除该事件键；
   - 若该命名 hook 移除后不再包含任何事件键（即使残留 `enabled` 元字段，说明该 hook 已无任何可执行 handler —— 仅当本次确实从此命名 hook 中删过条目且不再有其他事件键时删除整个命名 hook 键；未触碰过的用户空 hook 不误删！）。
4. 若 `root` 无任何剩余键，返回 `fullyEmpty: true`（由调用方删除 `.agent/hooks.json`）；否则格式化写回保留用户配置。
5. 在 `packages/cli/src/utils/managed-removal.ts:buildStructuredFileSpecs()` 注册：
   ```ts
   {
     posixPath: ".agent/hooks.json",
     reason: "Strip trellis hooks; preserve user named hooks",
     scrub: (content, deletedPaths) =>
       scrubAntigravityHooksJson(content, deletedPaths, ".agent"),
   }
   ```
   这样 `trellis uninstall` 与 `trellis ablate` / `restore` 自动复用同一份清理计划，且满足 `ablate` 的 `strictPaths` 断言（内容变化或 `fullyEmpty: true`）。

---

## 3. Compatibility & Migration Notes

### 3.1 既有 Antigravity 项目升级路径

旧版（≤ 0.6.17）项目 `.trellis/.template-hashes.json` 中记录了：
- `.agent/workflows/start.md`
- `.agent/workflows/continue.md`
- `.agent/workflows/finish-work.md`
- `.agent/skills/trellis-*/SKILL.md` 及内置技能

升级后：
1. **平台识别兼容**：`AI_TOOLS.antigravity.configDir` 由 `".agent/workflows"` 改为 `".agent"`。`getConfiguredPlatforms()` 检查 `collectAntigravityTemplates()` 中是否至少有一个属于 `.agent/` 的路径存在于 `hashes` 中 —— 老项目的 `.agent/skills/trellis-brainstorm/SKILL.md` 等均在 `.agent/` 下，因此可 100% 识别。
2. **新增文件补齐**：`trellis update` 自动写入 `.agent/hooks.json`、`.agent/hooks/session-start.py`、`.agent/skills/trellis-continue/SKILL.md`、`.agent/skills/trellis-finish-work/SKILL.md`。
3. **旧文件清理**：`packages/cli/src/migrations/manifests/0.6.18.json` 声明 3 条 `type: "delete"` 迁移（`.agent/workflows/start.md`、`continue.md`、`finish-work.md`）：
   - `pruneOrphanManifestKeys` 会保留出现在任意迁移 manifest `from` 字段中的路径，因此升级前不会丢失旧文件的基线哈希；
   - 运行 `trellis update --migrate` 时，未修改文件自动删除并移除空目录 `.agent/workflows/`，已修改文件走交互确认（或 `-f` / `-s`）。
4. **历史回归测试兼容**：`test/regression.test.ts:9587` 测试的是 `0.5.0-beta.0` 历史迁移清单（`.agent/workflows/{n}.md` → `.agent/skills/trellis-{n}/SKILL.md`），属于历史版本契约，保持不变；仅更新断言当前 `configDir` 的用例（如 `regression.test.ts:8914`）。

### 3.2 `hook-timeouts.test.ts` 扩展

`packages/cli/test/templates/hook-timeouts.test.ts` 当前仅支持 `schema: "nested" | "flat"`（均读取 `parsed.hooks?.[event]`）。需扩展 `schema: "named"`（读取顶层命名 hook，如 `parsed.trellis?.[event]` 下的扁平 handler 数组）并加入 `antigravity` 条目，确保未来不会回归 30s 超时下限。

---

## 4. Trade-offs & Rollback Considerations

| 权衡项 | 选定方案 | 风险与缓解 |
|---|---|---|
| 会话身份不走 `PreToolUse` | 使用 `ANTIGRAVITY_CONVERSATION_ID` 环境变量 | IDE / 桌面端 / 沙箱若未透传会退化为无会话绑定；用户可用 `TRELLIS_CONTEXT_ID` 临时覆盖，或后续独立补加 `PreToolUse` |
| 全量留在 `.agent/` | `configDir: ".agent"`，所有 Antigravity 托管文件归入 `.agent/` | 多平台项目可能同时存在 `.agents/skills/` 与 `.agent/skills/`；但完全避免与 Codex 技能覆盖及误识别。实施阶段需端到端实测 `.agent/hooks.json` 生效 |
| 迁移清单版本号 `0.6.18.json` | 沿用 `#447` 惯例写入下一 patch 版本 manifest | 在发版升级 `package.json` 到 `0.6.18` 前，`trellis update` 不会自动触发该版本段迁移，但单元/集成测试可直接以 `fromVersion="0.6.17", toVersion="0.6.18"` 验证完整迁移路径 |

**回滚点**：所有改动均集中在独立 commit 单元（模板与配置器 / 共享钩子与双树脚本 / 清理器与迁移 / 测试与文档），无不可逆数据格式变更；如发现 `.agent/hooks.json` 在 Antigravity 实测不被加载，可在不破坏其余提交的前提下单独评估是否调整 `hooks.json` 位置。
