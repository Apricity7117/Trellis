# 为 trellis update 新增 -y / --yes 非交互安全默认参数

## Goal & User Value

解决多项目批量更新（如运行 `/Users/a/Projects/manager/scripts/update_trellis_projects.sh`）时 `trellis update --migrate` 频繁停下来等待人工确认的痛点：为 `trellis update` 新增 `-y, --yes` 参数，自动跳过全部交互提示并采用各环节内置的安全默认值，同时接入批量更新脚本，实现安全且无阻塞的批量快速更新。

## Background & Confirmed Facts

- `packages/cli/src/cli/index.ts:156-185`：当前 `trellis update` 支持 `--dry-run`、`-f, --force`、`-s, --skip-all`、`-n, --create-new`、`--allow-downgrade`、`--migrate`，尚未提供 `-y, --yes`；同仓库 `init`、`uninstall`、`ablate`、`restore` 均已统一使用 `-y, --yes`。
- `packages/cli/src/commands/update.ts` 全文件仅有 3 处交互提示（`inquirer.prompt`），且内置默认值恰好对应批量安全更新所需行为：
  1. 主确认（`packages/cli/src/commands/update.ts:2541-2555`）：`Proceed?`，默认值 `true`（Yes）。
  2. 已修改文件的迁移确认（`packages/cli/src/commands/update.ts:1746-1810, 1958-2022`）：针对用户修改过的待重命名或待删除文件，默认值 `backup-rename`（先同级生成 `.backup` 副本，再执行重命名或删除）。现有 `-f` 不留同级 `.backup`，`-s` 直接跳过导致旧文件残留，`-n` 未覆盖此提示。
  3. 已修改模板文件的冲突处理（`packages/cli/src/commands/update.ts:1171-1230, 2660-2688`）：默认值 `skip`（保留当前本地版本，不刷新该文件哈希）。
- `packages/cli/src/commands/update.ts:1560-1660, 1842-2028`：归类为 `conflict` 的迁移项（新旧路径同时存在且目标文件含用户修改）本身不触发交互，仅打印提示并跳过。
- `/Users/a/Projects/manager/scripts/update_trellis_projects.sh:24-27`：位于本仓库之外；当前 `--dry-run` 传入 `update --migrate --dry-run`，`--apply` 仅传入 `update --migrate`。本机全局 `trellis` 当前指向 `@voeid/trellis@0.6.18`。

## Key Decisions

1. **参数命名与组合优先级**：新增 `-y, --yes`（描述为跳过提示并使用安全默认值）。当 `-y, --yes` 与显式策略参数（`-f` / `-s` / `-n`）同时传入时，显式策略优先，`-y` 仅作为未被显式策略覆盖环节的默认回退。
2. **仓库外脚本纳入本次任务**：同步修改 `/Users/a/Projects/manager/scripts/update_trellis_projects.sh`，仅在 `--apply` 模式下默认追加 `-y`；`--dry-run` 保持只读预览；该文件位于仓库外，不进入 Trellis 仓库的 Git 提交。

## Requirements

- **R1 — CLI 选项与类型定义**：
  - 在 `packages/cli/src/cli/index.ts:156-185` 为 `update` 命令注册 `.option("-y, --yes", "Skip prompts and use safe defaults")` 并透传至 `update()`。
  - 在 `packages/cli/src/commands/update.ts:88-95` 的 `UpdateOptions` 中新增 `yes?: boolean`。
- **R2 — 全流程零交互安全默认行为**：
  - 主确认（`packages/cli/src/commands/update.ts:2541`）：当 `options.yes` 为真时跳过 `Proceed?` 确认（等同自动选 Yes）。
  - 迁移确认（`packages/cli/src/commands/update.ts:1842-1847, 1958-1970, 2567-2576`）：扩展 `executeMigrations` 的选项参数支持 `yes?: boolean`；在 `classified.confirm` 循环中，优先级为 `force` → `rename`，`skipAll` → `skip`，`yes` → `backup-rename`，其余走交互提示。
  - 模板冲突处理（`packages/cli/src/commands/update.ts:1171-1191`）：在 `promptConflictResolution` 中，优先级为 `force` → `overwrite`，`skipAll` → `skip`，`createNew` → `create-new`，`yes` → `skip`，其余走交互提示。
- **R3 — 集成测试覆盖**：
  - 在 `packages/cli/test/commands/update.integration.test.ts` 新增测试用例，覆盖：
    1. `update({ yes: true, migrate: true })` 在同时存在待更新模板、用户修改冲突文件、以及用户修改过的待重命名与待删除迁移项时，全程零 `inquirer.prompt` 调用；模板冲突保留原内容且不刷哈希，待重命名文件留下 `<new-path>.backup` 并完成重命名，待删除文件留下 `<path>.backup` 并完成删除，`.trellis/.version` 推进。
    2. 与显式策略组合（如 `update({ yes: true, createNew: true, migrate: true })` 和 `update({ yes: true, force: true, migrate: true })`）时，显式策略优先且无遗留交互提示。
- **R4 — 规范文档同步**：
  - 更新 `.trellis/spec/cli/backend/commands-update.md`，补充 `-y, --yes` 的命令入口说明、`UpdateOptions` 字段、策略行为及与 `-f` / `-s` / `-n` 的优先级规则。
- **R5 — 批量更新脚本接入**：
  - 修改 `/Users/a/Projects/manager/scripts/update_trellis_projects.sh:24-27`，在 `--apply` 模式下向 `update_args` 追加 `-y`，保持 `--dry-run` 行为不变。

## Out of Scope

- 不修改 `--force`、`--skip-all`、`--create-new`、`--dry-run`、`--migrate` 单独使用时的既有行为。
- 不自动处理 `classified.conflict`（新旧路径共存且目标含用户修改）的自动合并或覆盖，仍维持打印提示并跳过的安全行为。
- 不自动发布新版本到 npm 或修改 `package.json` 版本号（本地验证构建及是否刷新全局安装按实际执行与发版流程单独决定）。
- 不为批量脚本新增额外的 `--interactive` 等多余开关。

## Acceptance Criteria

- [ ] **AC1（对应 R1, R2）**：`trellis update --help` 显示 `-y, --yes` 选项；调用 `update({ yes: true, migrate: true })` 时，即使存在未修改模板更新、本地修改模板冲突、被修改过的待重命名与待删除迁移项，也不触发任何 `inquirer.prompt` 调用。
- [ ] **AC2（对应 R2）**：在 `-y` 模式下，已修改模板文件保持本地内容不变且哈希不被刷新；未修改模板与新增文件正常写入；已修改待重命名文件生成 `<new-path>.backup` 后完成重命名；已修改待删除文件生成 `<path>.backup` 后完成删除；`.trellis/.backup-<timestamp>/` 全量快照与 `.trellis/.version` 正常生成与更新。
- [ ] **AC3（对应 R1, R2）**：`-y` 与 `-f` / `-s` / `-n` 同时传入时，显式策略优先生效，且不会触发任何残留交互（如 `--migrate -n -y` 时冲突写出 `.new` 副本、迁移执行 `backup-rename`）。
- [ ] **AC4（对应 R3, R4）**：新增集成测试与规范文档更新完成，`pnpm lint`、`pnpm typecheck`、`pnpm test` 全部通过。
- [ ] **AC5（对应 R5）**：`/Users/a/Projects/manager/scripts/update_trellis_projects.sh` 在 `--apply` 模式下执行 `trellis update --migrate -y`，在 `--dry-run` 模式下仍执行 `trellis update --migrate --dry-run`，且通过 `bash -n` 语法检查。
