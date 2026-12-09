# Implementation Plan: Antigravity SessionStart Hook and Workflow Cleanup

## 1. Pre-Start Checklist

在执行 `task.py start` 与编码前确认：
- [x] `prd.md` 已通过收敛检查，所有用户决策已落定
- [x] `design.md` 已完成并明确契约与边界
- [x] `implement.jsonl` 与 `check.jsonl` 已填充真实 spec 条目
- [ ] 用户已明确批准本规划汇总
- [ ] 修改已有符号前，按 `AGENTS.md` 规范对关键变更符号执行 GitNexus 影响面分析（尤其是 `filterCommands`、`collectAntigravityTemplates`、`buildStructuredFileSpecs`、`resolve_context_key`）

---

## 2. Ordered Implementation Checklist

### Step 1: 平台注册表、Antigravity 模板与配置器

1. **新增 Antigravity hook 模板**
   - 创建 `packages/cli/src/templates/antigravity/hooks.json`（命名 hook `"trellis"` → `SessionStart` 扁平 handler，`command: "{{PYTHON_CMD}} ./hooks/session-start.py"`，`timeout: 30`）。
   - 创建 `packages/cli/src/templates/antigravity/index.ts`（通过 `createTemplateReader(import.meta.url)` 导出 `getHooksConfig`）。
2. **更新共享钩子能力表**
   - 修改 `packages/cli/src/templates/shared-hooks/index.ts`：在 `SharedHookPlatform` 与 `SHARED_HOOKS_BY_PLATFORM` 中注册 `antigravity: ["session-start.py"]`。
3. **更新平台元数据与共享命令过滤**
   - 修改 `packages/cli/src/types/ai-tools.ts`：`AI_TOOLS.antigravity` 改为 `configDir: ".agent"`、移除 `extraManagedPaths`、`hasPythonHooks: true`、`templateContext: { cmdRefPrefix: "/trellis-", executorAI: "Bash scripts or file reads", userActionLabel: "Skills", agentCapable: false, hasHooks: true, cliFlag: "antigravity" }`。
   - 修改 `packages/cli/src/configurators/shared.ts`：`filterCommands()` 将 `if (ctx.agentCapable && ctx.hasHooks)` 改为 `if (ctx.hasHooks)` 并更新注释。
   - 修改 `packages/cli/src/cli/index.ts`：将 `--antigravity` 选项说明从 "Include Antigravity workflows" 更新为贴合技能与钩子的描述（同步确认无测试断言旧文案）。
4. **重构 Antigravity 配置器**
   - 修改 `packages/cli/src/configurators/antigravity.ts`：改用 `collectSkillTemplates(".agent/skills", resolveAllAsSkills(ctx), resolveBundledSkills(ctx))` + `collectSharedHooks(".agent/hooks", "antigravity")` + `.agent/hooks.json`。

### Step 2: 共享 `session-start.py` 与双树 Python 脚本

5. **适配共享启动钩子脚本**（`packages/cli/src/templates/shared-hooks/session-start.py`）
   - `should_skip_injection()` 追加 `"ANTIGRAVITY_NON_INTERACTIVE"`。
   - `_detect_platform()` 优先识别脚本路径 `.agent` 及 `ANTIGRAVITY_CONVERSATION_ID` / `ANTIGRAVITY_AGENT`（位于 `CLAUDE_PROJECT_DIR` 之前）。
   - 新增 `_resolve_project_dir()`，支持 `*_PROJECT_DIR`、非空 `cwd`、`workspacePaths[0]`、进程 cwd，并向上查找 `.trellis/`。
   - 输出阶段新增 `platform == "antigravity"` 分支，仅输出 `{"injectSteps": [{"systemMessage": {"systemMessage": context_text}}]}`。
6. **同步双树会话与适配器脚本**（`active_task.py` 与 `cli_adapter.py`）
   - 同时修改 `packages/cli/src/templates/trellis/scripts/common/active_task.py` 与 `.trellis/scripts/common/active_task.py`：
     - `_KNOWN_PLATFORMS` 添加 `"antigravity"`；
     - `_ENV_CONVERSATION_KEYS` 添加 `("antigravity", ("ANTIGRAVITY_CONVERSATION_ID",))` 及实测注释。
   - 同时修改 `packages/cli/src/templates/trellis/scripts/common/cli_adapter.py` 与 `.trellis/scripts/common/cli_adapter.py`：
     - `get_command_path()` 与 `get_trellis_command_path()` 将 `antigravity` 切换至 `.agent/skills/trellis-<name>/SKILL.md`；
     - `detect_platform()` 检测 `.agent/skills` / `.agent/hooks.json`（保留 `.agent/workflows` 过渡兼容）。
   - 验证两棵脚本树 `diff -ru` 字节完全一致。

### Step 3: 卸载/消融清理器与升级迁移清单

7. **新增 Antigravity 钩子配置清理器**（`.agent/hooks.json`）
   - 修改 `packages/cli/src/utils/uninstall-scrubbers.ts`：实现并导出 `scrubAntigravityHooksJson(content, deletedPaths, configBaseDir = ".agent")`，覆盖相对路径归一化、扁平/分组事件清理、仅删除清空后的受影响命名 hook、保留用户自定义命名 hook。
   - 修改 `packages/cli/src/utils/managed-removal.ts`：在 `buildStructuredFileSpecs()` 注册 `.agent/hooks.json`。
8. **新增旧 workflow 删除迁移清单**
   - 创建 `packages/cli/src/migrations/manifests/0.6.18.json`，包含删除 `.agent/workflows/start.md`、`.agent/workflows/continue.md`、`.agent/workflows/finish-work.md` 三条 `delete` 迁移。

### Step 4: 测试、文档与实测验证

9. **更新既有测试并补充新测试**
   - 新增 `packages/cli/test/templates/antigravity.test.ts`：校验 `hooks.json` 结构、真实执行 `session-start.py`（正常 `cwd`、子目录 `cwd`、空 `cwd` + `workspacePaths`、从 `.agent/` 工作目录执行、非交互跳过）、真实校验 `ANTIGRAVITY_CONVERSATION_ID` 与 `SessionStart` 会话键一致。
   - 更新 `packages/cli/test/templates/shared-hooks.test.ts` 与 `packages/cli/test/templates/hook-timeouts.test.ts`（新增 `"named"` schema 支持并覆盖 `antigravity`）。
   - 更新 `packages/cli/test/configurators/platforms.test.ts`、`index.test.ts`、`shared.test.ts`（覆盖 `hasHooks: true, agentCapable: false` 的 `filterCommands`）。
   - 更新 `packages/cli/test/utils/uninstall-scrubbers.test.ts`（纯 Trellis 清空、与用户命名 hook 共存、相对路径/绝对路径匹配、非法 JSON）。
   - 更新 `packages/cli/test/commands/init.integration.test.ts`、`update.integration.test.ts`（含旧版 `.agent/workflows/` 升级与 `0.6.18` 迁移测试）、`uninstall.integration.test.ts`、`ablate.integration.test.ts`、`regression.test.ts`。
10. **同步文档与内置 skill 参考**
    - 更新 `packages/cli/src/templates/common/bundled-skills/trellis-meta/references/platform-files/{platform-map.md,hooks-and-settings.md,skills-and-commands.md}`（并同步更新 `.agents/skills/trellis-meta/...` 或待 `trellis update` 对齐，保持仓库内一致）。
    - 更新 `.trellis/spec/cli/backend/{platform-integration.md,configurator-shared.md,workflow-state-contract.md,uninstall-scrubbers.md}` 中对 Antigravity 的描述（或在 Phase 3.3 统一复核）。
11. **实测验证钩子加载**（验证 `.agent/hooks.json` 在 Antigravity 加载）
    - 在隔离临时目录运行编译后的 CLI 生成 `.agent/hooks.json` 与 `.agent/hooks/session-start.py`，验证在 Antigravity 环境下是否被正常发现和执行（记录实测结果）。

---

## 3. Validation Commands

在 `packages/cli` 或仓库根目录执行完整验证：

```bash
# 1. 构建（含 copy-templates）
pnpm --filter @mindfoldhq/trellis build

# 2. TypeScript 静态检查与 Lint
pnpm --filter @mindfoldhq/trellis typecheck
pnpm --filter @mindfoldhq/trellis lint

# 3. Python 类型检查与语法校验
pnpm --filter @mindfoldhq/trellis lint:py
python3 -m py_compile packages/cli/src/templates/shared-hooks/session-start.py packages/cli/src/templates/trellis/scripts/common/active_task.py packages/cli/src/templates/trellis/scripts/common/cli_adapter.py

# 4. 双树字节一致性校验
diff -u packages/cli/src/templates/trellis/scripts/common/active_task.py .trellis/scripts/common/active_task.py
diff -u packages/cli/src/templates/trellis/scripts/common/cli_adapter.py .trellis/scripts/common/cli_adapter.py

# 5. 全量测试
pnpm --filter @mindfoldhq/trellis test
```

---

## 4. Risky Files & Rollback Points

| 风险文件 | 风险点 | 防护措施 |
|---|---|---|
| `packages/cli/src/configurators/shared.ts` | `filterCommands()` 被所有平台共享 | 变更前核对全部 22 个平台的 `(agentCapable, hasHooks)` 组合；运行全量 `platforms.test.ts` 与 `init.integration.test.ts` |
| `packages/cli/src/templates/shared-hooks/session-start.py` | 被 12 个 hook 平台共享 | Antigravity 输出格式与根路径兼容需严格隔离，确保 Claude/Cursor/Gemini/Kiro/ZCode 等现有输出字节不变 |
| `packages/cli/src/templates/trellis/scripts/common/active_task.py` | 跨平台会话身份核心模块 + 双树同步 | 仅追加 `antigravity` 条目，不改变现有顺序（保持 `dsh` 首位）；执行 `diff -u` 校验双树一致 |
| `packages/cli/src/utils/managed-removal.ts` & `uninstall-scrubbers.ts` | 涉及 `uninstall` 与 `ablate` 破坏性/可逆文件操作 | 仅新增 `.agent/hooks.json` 专用清理器，不改现有 `scrubHooksJson` 行为；增加完整混合用户配置单元测试与 `ablate`/`restore` 集成测试 |
| `packages/cli/src/types/ai-tools.ts` | 改变 `configDir` 可能影响老项目 `getConfiguredPlatforms()` | 在 `update.integration.test.ts` 显式构造 v0.6.17 哈希清单场景测试升级检测 |
