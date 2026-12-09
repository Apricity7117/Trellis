<p align="center">
<picture>
<source srcset="assets/trellis.png" media="(prefers-color-scheme: dark)">
<source srcset="assets/trellis.png" media="(prefers-color-scheme: light)">
<img src="assets/trellis.png" alt="Trellis Logo" width="500" style="image-rendering: -webkit-optimize-contrast; image-rendering: crisp-edges;">
</picture>
</p>

<p align="center">
<strong>开箱即用的 AI 编码工程化框架</strong><br/>
<sub>AI 写代码很快，但它每次会话都从零开始理解项目，记不住你的规范，也记不住团队级别的需求。Trellis 会把规范、任务、记忆沉淀进仓库，让任意 Coding Agent 都按你的工程标准来实践。</sub>
</p>

<p align="center">
<a href="./README.md">English</a> •
<a href="#快速开始">快速开始</a> •
<a href="#开发与发布">开发与发布</a> •
<a href="https://docs.trytrellis.app/zh">上游文档参考</a> •
<a href="https://github.com/Apricity7117/Trellis/issues">Issues</a>
</p>

<p align="center">
<a href="https://www.npmjs.com/package/@voeid/trellis"><img src="https://img.shields.io/npm/v/@voeid/trellis.svg?style=flat-square&color=2563eb" alt="npm version" /></a>
<a href="https://www.npmjs.com/package/@voeid/trellis"><img src="https://img.shields.io/npm/dw/@voeid/trellis?style=flat-square&color=cb3837&label=downloads" alt="npm downloads" /></a>
<a href="https://github.com/Apricity7117/Trellis/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-16a34a.svg?style=flat-square" alt="license" /></a>
<a href="https://github.com/Apricity7117/Trellis/stargazers"><img src="https://img.shields.io/github/stars/Apricity7117/Trellis?style=flat-square&color=eab308" alt="stars" /></a>
<a href="https://github.com/Apricity7117/Trellis/issues"><img src="https://img.shields.io/github/issues/Apricity7117/Trellis?style=flat-square&color=e67e22" alt="open issues" /></a>
<a href="https://github.com/Apricity7117/Trellis/pulls"><img src="https://img.shields.io/github/issues-pr/Apricity7117/Trellis?style=flat-square&color=9b59b6" alt="open PRs" /></a>
</p>

> **独立维护说明**：本仓库（[Apricity7117/Trellis](https://github.com/Apricity7117/Trellis)）基于 [mindfold-ai/Trellis](https://github.com/mindfold-ai/Trellis) 派生并遵循 AGPL-3.0 协议持续自行维护。npm 包独立发布在 [`@voeid/trellis`](https://www.npmjs.com/package/@voeid/trellis) 与 [`@voeid/trellis-core`](https://www.npmjs.com/package/@voeid/trellis-core)，全局 CLI 命令保持 `trellis` 与 `tl` 不变。

<p align="center">
<img src="assets/trellis-demo-zh.gif" alt="Trellis 工作流演示" width="100%">
</p>

## 为什么用 Trellis？

| 能力 | 带来的改变 |
| --- | --- |
| **自动注入规范** | 将规范沉淀到 `.trellis/spec/` 之后，Trellis 会在每次会话中按当前任务自动按需注入相关上下文，无需反复说明。 |
| **任务驱动工作流** | PRD、实现上下文、审查上下文与任务状态统一存放于 `.trellis/tasks/`，AI 开发过程保持结构化、可追溯。 |
| **项目记忆** | `.trellis/workspace/` 中的工作日志（journal）会保留上一次会话的脉络，因此每次新会话都能基于真实上下文开始。 |
| **团队共享标准** | Spec 随仓库一同版本化，个人总结出的规则与流程可以直接成为整个团队的基础设施。 |
| **多平台复用** | 同一套 Trellis 结构覆盖 22 个 AI coding 平台，无需为每个工具单独搭建工作流。 |

## 前置要求

- **Node.js** >= 18
- **Python** >= 3.9

## 快速开始

```bash
# 1. 安装 Trellis（若之前装过原版，请先卸载避免命令冲突）
npm uninstall -g @mindfoldhq/trellis
npm install -g @voeid/trellis@latest

# 2. 在仓库中初始化
trellis init -u your-name

# 3. 或仅初始化你实际使用的平台
trellis init --cursor --opencode --codex -u your-name

# 4. 后续升级全局 CLI
trellis upgrade
```

查看 [快速开始](https://docs.trytrellis.app/zh/start/install-and-first-task) 与 [支持平台](https://docs.trytrellis.app/zh/advanced/multi-platform) 指南以了解详细配置步骤。

## 如何使用

使用流程非常简单：

1. **用自然语言描述你的需求。**
2. **与 AI 一起头脑风暴**，一次只回答一个问题，直到 PRD 足够清晰，然后开始实现。
3. **交由 AI 自主推进** —— AI 会调用 `trellis-implement` 编写代码，并自动依据 Spec、lint、type-check 与测试进行校验。
4. **当工作完成或会话上下文接近上限时，输入 `/trellis:finish-work`**。Trellis 会归档任务并更新工作日志。

## 工作原理

Trellis 内部运行一个 4 阶段循环，skill 与子代理均由系统自动调用：

1. **Plan（规划）** —— `trellis-brainstorm` 逐题梳理需求并写入 `prd.md`；涉及资料调研的部分派发给 `trellis-research` 子代理处理。阶段产出为一组精选的 Spec 与研究文件，由 `implement.jsonl` / `check.jsonl` 编排。
2. **Implement（实现）** —— `trellis-implement` 子代理依据 PRD 编写代码，所需上下文已按 `implement.jsonl` 自动注入，不会执行 git commit。
3. **Verify（验证）** —— `trellis-check` 子代理基于 diff 对照 Spec 逐项核查，并运行 lint、type-check 与测试，在能力范围内自动修复。
4. **Finish（收尾）** —— 执行最终检查后，`trellis-update-spec` 将本轮新增的认知沉淀回 `.trellis/spec/`，为下一次会话积累上下文。

## 资源

| 需求 | 链接 |
| --- | --- |
| 在仓库中安装 Trellis | [快速开始](https://docs.trytrellis.app/zh/start/install-and-first-task) |
| 了解各平台之间的差异 | [支持平台](https://docs.trytrellis.app/zh/advanced/multi-platform) |
| 查看实际使用场景 | [真实场景](https://docs.trytrellis.app/zh/start/real-world-scenarios) |
| 从 Spec 模板起步 | [Spec 模板](https://docs.trytrellis.app/zh/templates/specs-index) |
| 跟进版本更新 | [更新日志](https://docs.trytrellis.app/zh/changelog) |

## 常见问题

<details>
<summary><strong>Trellis 与 <code>CLAUDE.md</code>、<code>AGENTS.md</code>、<code>.cursorrules</code> 有何区别？</strong></summary>

这些文件本身是有用的入口，但容易在长期使用中变得冗长臃肿。Trellis 在此之上补充了：作用域明确的 Spec、按任务划分的 PRD、工作流关卡、工作区记忆，以及按平台自动生成的适配文件。

</details>

<details>
<summary><strong>Trellis 是否仅支持 Claude Code？</strong></summary>

并非如此。Trellis 是项目层基础设施，可在多种 coding agent 与 IDE 中使用。

</details>

<details>
<summary><strong>Trellis 适合个人开发者还是团队？</strong></summary>

两者皆可。个人开发者主要受益于记忆机制与可复用的工作流；团队使用收益更大——标准统一、任务边界清晰、上下文可审查，且具备跨平台可移植性。

</details>

<details>
<summary><strong>是否需要手动编写每一个 Spec 文件？</strong></summary>

并不需要。多数团队的做法是先由 AI 基于现有代码生成初稿，再人工收紧关键规则。Trellis 的效果取决于是否将高价值规则显式化并纳入版本管理。

</details>

<details>
<summary><strong>团队协作时是否会频繁产生冲突？</strong></summary>

不会。个人工作区的 journal 按开发者独立维护，共享的 Spec 与任务则进入仓库，可以像其他项目产物一样进行评审与改进。

</details>

<details>
<summary><strong>可以临时对比启用与关闭 Trellis 的项目表现吗？</strong></summary>

可以。`trellis ablate` 会先在项目外创建并验证恢复事务，然后临时移除
Trellis 管理的全部项目级表面。请新开一个 agent 会话进行对比；完成后运行
`trellis restore`，即可精确恢复到消融前的状态。两个命令都支持
`--dry-run` 预览。
私有恢复事务会包含 `.trellis` 中 task、spec 和 workspace 的精确字节，
其中可能有用户编写的敏感文本；事务会保留到恢复完成验证为止。

它不同于永久删除的 `trellis uninstall`，也不同于只关闭 hooks 的
`TRELLIS_HOOKS=0`。消融不会启动 agent、管理 worktree、隐藏 Git 变更，
也不会删除全局 CLI、channel 日志或宿主会话记录。如果消融期间某个受管理
路径被修改，恢复会拒绝全部写入，直到冲突被处理。

</details>

## 开发与发布

本仓库以双包同步版本的方式发布到 npm：`@voeid/trellis-core`（核心 SDK）与 `@voeid/trellis`（CLI）。

```bash
# 安装依赖、类型检查、构建与测试
pnpm install
pnpm typecheck
pnpm build
pnpm test

# 方式一：GitHub Actions 自动发布（需在仓库 Secrets 中配置 NPM_TOKEN）
# 自动同步升级双包版本、提交并推送 vX.Y.Z 标签，触发 .github/workflows/publish.yml
pnpm release        # patch
pnpm release:minor  # minor
pnpm release:major  # major

# 方式二：本机直接发布（需先以 voeid 账号执行 npm login）
pnpm publish:local
```

## Star 历史

[![Star History Chart](https://star-history.dera.page/svg?repos=Apricity7117/Trellis&type=Date)](https://star-history.dera.page/#Apricity7117/Trellis&Date)

## 相关链接

- [项目仓库](https://github.com/Apricity7117/Trellis)
- [GitHub Issues](https://github.com/Apricity7117/Trellis/issues)
- [npm CLI 包（@voeid/trellis）](https://www.npmjs.com/package/@voeid/trellis)
- [npm 核心包（@voeid/trellis-core）](https://www.npmjs.com/package/@voeid/trellis-core)
- [上游原版文档参考](https://docs.trytrellis.app/zh)

<p align="center">
<a href="https://github.com/Apricity7117/Trellis">项目仓库</a> •
<a href="https://github.com/Apricity7117/Trellis/blob/main/LICENSE">AGPL-3.0 License</a> •
由 <a href="https://github.com/Apricity7117">Apricity7117</a> 持续维护（派生自 <a href="https://github.com/mindfold-ai/Trellis">mindfold-ai/Trellis</a>）
</p>
