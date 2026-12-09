# Antigravity SessionStart hook and workflow cleanup

## Goal & User Value

升级 Trellis 对 Antigravity 平台的集成形态：

1. 新增 Antigravity `SessionStart` hook（`.agent/hooks.json` + `.agent/hooks/session-start.py`），在会话启动时自动注入 Trellis 紧凑上下文，无需再手动触发启动命令。
2. 暂不新增 `PreToolUse` hook，改由 Antigravity 终端子进程直接透传的会话 ID 环境变量完成会话任务绑定，避免每次终端命令执行带来的同步进程开销。
3. 彻底移除旧版 `.agent/workflows/` 目录，Antigravity 转为 `.agent/` 下的纯技能模式（复用既有公共命令模板与技能描述，通过纯技能装配输出 `trellis-continue` 与 `trellis-finish-work` 等技能，`start` 因已有 `SessionStart` 自动过滤省略，用户可直接通过 `/trellis-continue`、`/trellis-finish-work` 调用）。

## Background & Constraints

### 1. 仓库现状锚点

- `packages/cli/src/types/ai-tools.ts:303-319`：当前注册为 `configDir: ".agent/workflows"`、`extraManagedPaths: [".agent/skills"]`、`hasPythonHooks: false`、`agentCapable: false`、`hasHooks: false`、`cmdRefPrefix: "/"`、`userActionLabel: "Workflows"`。
- `packages/cli/src/configurators/antigravity.ts:9-15`：当前调用 `collectBothTemplates()`，将 `common/commands/`（`start.md`、`continue.md`、`finish-work.md`）写入 `.agent/workflows/`，仅将 `common/skills/`（5 个工作流技能）与 `bundled-skills/` 写入 `.agent/skills/`。注：本仓库根目录 `.agents/skills/` 中的 `trellis-continue` / `trellis-finish-work` 由 Codex 配置器写入，独立执行 `trellis init --antigravity` 目前尚未将其写入 `.agent/skills/`。
- `packages/cli/src/configurators/shared.ts:391-399`：`filterCommands()` 当前仅在 `ctx.agentCapable && ctx.hasHooks` 同时为真时过滤 `start`。现有 21 个平台中所有 `hasHooks: true` 平台均具备 `SessionStart`。
- `packages/cli/src/configurators/index.ts:138-154`：`getConfiguredPlatforms()` 通过核对哈希清单中是否存在归属 `AI_TOOLS[id].configDir` 的路径来识别平台；`packages/cli/src/templates/trellis/scripts/common/cli_adapter.py:236-243,298-299,865-870` 当前仍将 Antigravity 映射并检测为 `.agent/workflows/`。
- `packages/cli/src/templates/shared-hooks/index.ts:33-149` 与 `session-start.py:161-173,218-266,834-855,920-946`：尚未支持 `antigravity` 平台注册、检测、空 `cwd` 兜底及 Antigravity 输出格式。
- `packages/cli/src/templates/trellis/scripts/common/active_task.py`（及 `.trellis/scripts/common/active_task.py`）：`_CONVERSATION_KEYS` 已支持 camelCase `conversationId`，但 `_KNOWN_PLATFORMS` 与 `_ENV_CONVERSATION_KEYS` 尚未包含 `antigravity`。
- `packages/cli/src/utils/uninstall-scrubbers.ts:100-203` 与 `packages/cli/src/utils/managed-removal.ts:164-231`：`scrubHooksJson()` 仅处理顶层为 `hooks` 包装键的 JSON 且按完整相对路径匹配命令；尚未支持 Antigravity 命名 hook 结构及相对 `hooks.json` 目录的脚本路径。

### 2. Antigravity 官方契约与实测结论

- **目录发现**：官方文档（`https://antigravity.google/docs/customization-discovery.md`、`hooks.md`、`skills.md`）及 CLI 1.5.27 内置文档（`agy-customizations/SKILL.md:42`、`docs/hooks.md:8-9`）均确认 Antigravity 将 `.agent/` 识别为 `.agents/` 的等价工作区自定义根目录。
- **Hook 配置格式**：`hooks.json` 顶层键为命名 hook（如 `"trellis"`），无 `"hooks"` 包装层；`SessionStart` 为扁平 handler 数组（无 `matcher` 嵌套）。hook 进程工作目录是 `hooks.json` 所在目录（`.agent/`），而 stdin 的 `cwd` 是 agent 的工作目录（无工作区时可能为空字符串），`workspacePaths` 提供工作区路径列表。
- **严格 protojson 输出**：`SessionStart` stdout 必须仅包含 `{"injectSteps": [{"systemMessage": {"systemMessage": "<text>"}}]}`，附带未知顶层键会导致反序列化失败并 fail-open 丢弃注入内容。
- **环境变量实测（2026-12-09，Antigravity CLI cli-1.5.27）**：`run_command` 子进程中实测存在 `ANTIGRAVITY_AGENT=1`、`ANTIGRAVITY_CONVERSATION_ID=<uuid>`、`ANTIGRAVITY_TRAJECTORY_ID=<uuid>`，其中 `ANTIGRAVITY_CONVERSATION_ID` 与 hook stdin 的 `conversationId` 完全一致（属未文档化变量，目前仅在 CLI 端实测）。

## Key Decisions

1. **目录归属**：全部统一置于 `.agent/`（`.agent/hooks.json`、`.agent/hooks/session-start.py`、`.agent/skills/`），`configDir` 收敛为 `".agent"`。不拆分入 `.agents/`，避免与 Codex/Gemini/Pi/Kimi/DSH 共享的 `.agents/skills/` 产生平台检测误报或命令技能覆盖冲突，且兼容既有 Antigravity 安装。
2. **PreToolUse 取舍**：暂不新增 `PreToolUse`（无子代理调用方，且避免每次执行命令都同步拉起 Python 进程与严格 protojson 响应开销）；通过 `active_task.py` 读取 `ANTIGRAVITY_CONVERSATION_ID` 完成会话绑定。若后续 IDE/桌面端/沙箱端出现不透传该变量的情况，可通过 `TRELLIS_CONTEXT_ID` 绕过或立独立任务补票据桥接。
3. **workflows 目录清理与技能复用**：彻底删除 `.agent/workflows/` 的生成，并通过迁移清单清理老项目残留文件；不手写新模板，直接调用既有 `resolveAllAsSkills()` 复用 `common/commands/{continue,finish-work}.md` 与 `SKILL_DESCRIPTIONS` 输出到 `.agent/skills/`，同时过滤 `start`，确保独立运行 `trellis init --antigravity` 时同样可用 `/trellis-continue` 和 `/trellis-finish-work`。

## Requirements

- **R1**：Antigravity `SessionStart` 模板与共享 hook 分发
  - 新增 `packages/cli/src/templates/antigravity/hooks.json` 与 `packages/cli/src/templates/antigravity/index.ts`，在 `"trellis"."SessionStart"` 下配置 `type: "command"`、`command: "{{PYTHON_CMD}} ./hooks/session-start.py"`、`timeout: 30`。
  - 在 `packages/cli/src/templates/shared-hooks/index.ts` 注册 `antigravity: ["session-start.py"]`，通过 `collectSharedHooks(".agent/hooks", "antigravity")` 分发脚本。
- **R2**：`session-start.py` 适配 Antigravity
  - 在 `should_skip_injection()` 增加 `ANTIGRAVITY_NON_INTERACTIVE`。
  - 在 `_detect_platform()` 优先通过脚本路径中的 `.agent` 或 `ANTIGRAVITY_AGENT` / `ANTIGRAVITY_CONVERSATION_ID` 识别 `"antigravity"`（优先级高于兼容性别名 `CLAUDE_PROJECT_DIR`）。
  - 增强项目根解析：依次尝试有效 `cwd`、`workspacePaths[0]`、进程 cwd，并向上查找含 `.trellis/` 的仓库根，兼容空 `cwd` 及从 `.agent/` 启动的场景。
  - 当检测为 `"antigravity"` 时，stdout 仅输出严格合法的 `{"injectSteps": [{"systemMessage": {"systemMessage": context_text}}]}`，不得包含 `hookSpecificOutput` 或 `additional_context`。
- **R3（会话身份环境变量对接，双树同步）**：
  - 在 `packages/cli/src/templates/trellis/scripts/common/active_task.py` 与 `.trellis/scripts/common/active_task.py` 同步添加 `"antigravity"` 到 `_KNOWN_PLATFORMS`，添加 `("antigravity", ("ANTIGRAVITY_CONVERSATION_ID",))` 到 `_ENV_CONVERSATION_KEYS`（附 2026-12-09 CLI `cli-1.5.27` 实测注释）。
  - 同步更新两份 `cli_adapter.py`：Antigravity 命令路径指向 `.agent/skills/trellis-<name>/SKILL.md`，平台自动检测识别 `.agent/skills` / `.agent/hooks.json`（保留 `.agent/workflows` 作为过渡兼容）。
- **R4**：移除 `.agent/workflows/` 并切换纯技能模式
  - 调整 `packages/cli/src/configurators/shared.ts:391-399` 中的 `filterCommands()`：改为当 `ctx.hasHooks` 为真时过滤 `start`（不再要求 `ctx.agentCapable` 同时为真）。
  - 更新 `packages/cli/src/types/ai-tools.ts:303-319`：`configDir: ".agent"`、移除冗余 `extraManagedPaths`、`hasPythonHooks: true`、`templateContext.hasHooks: true`、`cmdRefPrefix: "/trellis-"`、`userActionLabel: "Skills"`。
  - 重构 `packages/cli/src/configurators/antigravity.ts`：改用 `collectSkillTemplates(".agent/skills", resolveAllAsSkills(ctx), resolveBundledSkills(ctx))` + `collectSharedHooks(".agent/hooks", "antigravity")` + `.agent/hooks.json`，彻底不再写入 `.agent/workflows/`。
  - 同步更新 `packages/cli/src/cli/index.ts:81` 等对 `--antigravity` 过时的 workflows 描述。
- **R5（卸载与可逆消融支持）**：
  - 在 `packages/cli/src/utils/uninstall-scrubbers.ts` 新增 `scrubAntigravityHooksJson(content, deletedPaths)`：解析顶层命名 hook 映射，将相对命令路径按 `.agent/` 解析后与 `deletedPaths` 比对，移除 Trellis 托管条目与空事件/空 hook 容器，完整保留用户自定义命名 hook 与其余事件，全部清空时返回 `fullyEmpty: true`。
  - 在 `packages/cli/src/utils/managed-removal.ts` 注册 `.agent/hooks.json`，使 `trellis uninstall` 与 `trellis ablate` / `restore` 均走该清理器。
- **R6（既有项目升级迁移）**：
  - 新增 `packages/cli/src/migrations/manifests/0.6.18.json`（声明 3 条 `delete` 迁移：`.agent/workflows/start.md`、`.agent/workflows/continue.md`、`.agent/workflows/finish-work.md`），使老项目在升级执行迁移时自动删除未修改的旧文件并清理空的 `.agent/workflows/` 目录，同时保留 `pruneOrphanManifestKeys` 对历史哈希的保护。
- **R7（测试与文档同步）**：
  - 更新并补充单元测试与集成测试：`shared-hooks.test.ts`、`hook-timeouts.test.ts`、`platforms.test.ts`、`index.test.ts`、`shared.test.ts`、`uninstall-scrubbers.test.ts`、`init.integration.test.ts`、`update.integration.test.ts`、`uninstall.integration.test.ts`、`ablate.integration.test.ts`、`regression.test.ts`，以及 Antigravity `session-start.py` / `active_task.py` 端到端测试。
  - 同步更新 `packages/cli/src/templates/common/bundled-skills/trellis-meta/references/platform-files/` 及 `.trellis/spec/cli/backend/` 中过时的 Antigravity 描述。

## Acceptance Criteria

- [ ] **AC1（映射 R1, R4）**：`trellis init --antigravity` 生成 `.agent/hooks.json`、`.agent/hooks/session-start.py` 及 `.agent/skills/trellis-{continue,finish-work,before-dev,brainstorm,break-loop,check,update-spec}/SKILL.md` 与内置技能；不生成 `.agent/workflows/`，不生成 `trellis-start`。
- [ ] **AC2（映射 R1, R2）**：以 Antigravity 官方 `SessionStart` stdin payload（覆盖正常 `cwd`、子目录 `cwd`、以及空 `cwd` 仅传 `workspacePaths` 三种情况）从 `.agent/` 工作目录执行 `.agent/hooks/session-start.py`，stdout 输出严格合法的 `{"injectSteps": [{"systemMessage": {"systemMessage": "..."}}]}`，无未知顶层字段；设置 `ANTIGRAVITY_NON_INTERACTIVE=1` 或 `TRELLIS_HOOKS=0` 时静默退出且无输出。
- [ ] **AC3（映射 R2, R3）**：在带 `ANTIGRAVITY_CONVERSATION_ID=<uuid>` 的子进程中运行 `task.py start/current/finish`，生成的会话文件名 `antigravity_<uuid>.json` 与 `SessionStart` 传入 `conversationId: <uuid>` 解析出的会话键完全一致。
- [ ] **AC4（映射 R4, R6）**：在模拟旧版（含 `.agent/workflows/{start,continue,finish-work}.md` 与 `.agent/skills/`）的 Antigravity 项目上，`getConfiguredPlatforms()` 正确识别 `antigravity`；`trellis update` 补齐 `.agent/hooks.json`、`.agent/hooks/session-start.py` 与 `trellis-continue` / `trellis-finish-work` 技能；迁移清单正确删除未修改的旧 `.agent/workflows/*.md` 并清理空目录。
- [ ] **AC5（映射 R5）**：`trellis uninstall` 与 `trellis ablate` / `restore` 对纯 Trellis `.agent/hooks.json` 删除或精确还原；当 `.agent/hooks.json` 同时包含用户自定义命名 hook 时，仅移除 `"trellis"` 项并完整保留用户配置。
- [ ] **AC6（映射 R1, R4, R7）**：`packages/cli/src/templates/trellis/scripts/` 与 `.trellis/scripts/` 保持字节一致；`pnpm build`、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm lint:py` 全部通过。
- [ ] **AC7（实测验证项）**：在本地 Antigravity 环境中验证 `.agent/hooks.json` 的 `SessionStart` 实际加载和上下文注入生效（验收时如发现 Antigravity 某端不加载 `.agent/hooks.json`，需记录结论再决策，不得静默忽略）。

## Out of Scope

- 新增 Antigravity `PreToolUse` hook（含 `inject-shell-session-context.py` 与 `inject-subagent-context.py`）。
- 将 Antigravity 升级为 `agentCapable: true`（新增 `.agent/agents/` 子代理定义、变更 `workflow.md` 内联分组或 `task_store.py` JSONL 生成）。
- 新增 Antigravity `PreInvocation`（逐轮 `workflow-state` 面包屑）hook。
- 将 Antigravity 技能或钩子迁移至 `.agents/` 共享目录。
