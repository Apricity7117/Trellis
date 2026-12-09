<p align="center">
<picture>
<source srcset="assets/trellis.png" media="(prefers-color-scheme: dark)">
<source srcset="assets/trellis.png" media="(prefers-color-scheme: light)">
<img src="assets/trellis.png" alt="Trellis Logo" width="500" style="image-rendering: -webkit-optimize-contrast; image-rendering: crisp-edges;">
</picture>
</p>

<p align="center">
<strong>An out-of-the-box engineering framework for AI coding.</strong><br/>
<sub>AI writes code fast, but every session it starts from scratch — no memory of your project, your conventions, or your team's requirements. Trellis persists specs, tasks, and memory into your repo, so any coding agent works to your engineering standards.</sub>
</p>

<p align="center">
<a href="./README_CN.md">简体中文</a> •
<a href="#quick-start">Quick Start</a> •
<a href="#development--publishing">Publishing</a> •
<a href="https://docs.trytrellis.app/">Upstream Docs</a> •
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

> **Maintained Fork**: This repository ([Apricity7117/Trellis](https://github.com/Apricity7117/Trellis)) is an independently maintained continuation of [mindfold-ai/Trellis](https://github.com/mindfold-ai/Trellis) under the AGPL-3.0 license. Packages are published on npm under [`@voeid/trellis`](https://www.npmjs.com/package/@voeid/trellis) and [`@voeid/trellis-core`](https://www.npmjs.com/package/@voeid/trellis-core), while keeping the `trellis` and `tl` CLI commands unchanged.

<p align="center">
<img src="assets/trellis-demo.gif" alt="Trellis workflow demo" width="100%">
</p>

## Why Trellis?

| Capability | What it changes |
| --- | --- |
| **Auto-injected specs** | Write conventions once in `.trellis/spec/`, then let Trellis inject the relevant context into each session instead of repeating yourself. |
| **Task-centered workflow** | Keep PRDs, implementation context, review context, and task status in `.trellis/tasks/` so AI work stays structured. |
| **Project memory** | Journals in `.trellis/workspace/` preserve what happened last time, so each new session starts with real context. |
| **Team-shared standards** | Specs live in the repo, so one person's hard-won workflow or rule can benefit the whole team. |
| **Multi-platform setup** | Bring the same Trellis structure to 22 AI coding platforms instead of rebuilding your workflow per tool. |

## Prerequisites:

- **Node.js** >= 18
- **Python** >= 3.9

## Quick Start

```bash
# 1. Install Trellis (if upgrading from the upstream package, uninstall it first)
npm uninstall -g @mindfoldhq/trellis
npm install -g @voeid/trellis@latest

# 2. Initialize in your repo
trellis init -u your-name

# 3. Or initialize with the platforms you actually use
trellis init --cursor --opencode --codex -u your-name

# 4. Upgrade CLI later
trellis upgrade
```

See the [Quick Start](https://docs.trytrellis.app/start/install-and-first-task) and [Supported Platforms](https://docs.trytrellis.app/advanced/multi-platform) guides for setup details.

## How to Use

The workflow is simple:

1. **Describe what you want** in natural language.
2. **Brainstorm** with the AI one question at a time until the PRD is clear, then implementation begins.
3. **Let it run** — the AI calls Trellis Implement and auto-checks the result against specs, lint, type-check, and tests.
4. **Type `/trellis:finish-work`** when the work is done or the session context fills up. Trellis archives the task and updates journals.

## How It Works

Trellis runs a 4-phase loop with auto-invoked skills and sub-agents:

1. **Plan** — `trellis-brainstorm` walks through requirements one question at a time and writes `prd.md`. Research-heavy items go to a `trellis-research` sub-agent. The result is curated specs + research files referenced from `implement.jsonl` / `check.jsonl`.
2. **Implement** — a `trellis-implement` sub-agent writes code from the PRD with the curated context auto-injected, no git commit.
3. **Verify** — a `trellis-check` sub-agent reviews the diff against specs and runs lint, type-check, and tests, self-fixing where it can.
4. **Finish** — a final check runs, then `trellis-update-spec` promotes new learnings back into `.trellis/spec/` so the next session starts smarter.

## Resources

| Need                            | Link                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------ |
| Install Trellis in a repo       | [Quick Start](https://docs.trytrellis.app/start/install-and-first-task)        |
| Understand platform differences | [Supported Platforms](https://docs.trytrellis.app/advanced/multi-platform)     |
| See the workflow in practice    | [Real-World Scenarios](https://docs.trytrellis.app/start/real-world-scenarios) |
| Start from spec templates       | [Spec Templates](https://docs.trytrellis.app/templates/specs-index)            |
| Track releases                  | [Changelog](https://docs.trytrellis.app/changelog)                             |

## FAQ

<details>
<summary><strong>How is Trellis different from <code>CLAUDE.md</code>, <code>AGENTS.md</code>, or <code>.cursorrules</code>?</strong></summary>

Those files are useful entry points, but they tend to become monolithic. Trellis adds scoped specs, task PRDs, workflow gates, workspace memory, and platform-aware generated files around them.

</details>

<details>
<summary><strong>Is Trellis only for Claude Code?</strong></summary>

No. Trellis is a project layer that works across multiple coding agents and IDEs.

</details>

<details>
<summary><strong>Is Trellis for solo developers or teams?</strong></summary>

Both. Solo developers use it for memory and repeatable workflow. Teams get the larger benefit: shared standards, task boundaries, reviewable context, and platform portability.

</details>

<details>
<summary><strong>Do I have to write every spec file manually?</strong></summary>

No. Many teams start by letting AI draft specs from existing code and then tighten the important parts by hand. Trellis works best when you keep the high-signal rules explicit and versioned.

</details>

<details>
<summary><strong>Can teams use this without constant conflicts?</strong></summary>

Yes. Personal workspace journals stay separate per developer, while shared specs and tasks stay in the repo where they can be reviewed and improved like any other project artifact.

</details>

<details>
<summary><strong>Can I temporarily compare a project with and without Trellis?</strong></summary>

Yes. `trellis ablate` temporarily removes all supported project-owned Trellis
surfaces after creating a verified recovery transaction outside the project.
Start a fresh agent session for the comparison, then run `trellis restore` to
recover the exact prior state. Use `--dry-run` to preview either operation.
The private recovery transaction includes exact `.trellis` task, spec, and
workspace bytes, which may contain user-authored sensitive text, and is kept
until restore verifies successfully.

This is different from `trellis uninstall` (permanent removal) and
`TRELLIS_HOOKS=0` (hooks only). Ablation does not launch agents, manage
worktrees, hide Git changes, or remove the global CLI, channel logs, or host
transcripts. If a managed path changes while ablated, restore refuses all
writes until the conflict is resolved.

</details>

## Development & Publishing

This monorepo ships two synchronized npm packages: `@voeid/trellis-core` (SDK) and `@voeid/trellis` (CLI).

```bash
# Install dependencies, build, and run tests
pnpm install
pnpm typecheck
pnpm build
pnpm test

# Option 1: Automated release via GitHub Actions (requires NPM_TOKEN secret in repo settings)
# Bumps both packages, commits, creates a vX.Y.Z tag, and pushes to trigger .github/workflows/publish.yml
pnpm release        # patch
pnpm release:minor  # minor
pnpm release:major  # major

# Option 2: Direct local publish (requires `npm login` as `voeid`)
pnpm publish:local
```

## Star History

[![Star History Chart](https://star-history.dera.page/svg?repos=Apricity7117/Trellis&type=Date)](https://star-history.dera.page/#Apricity7117/Trellis&Date)

## Resources & Links

- [Repository](https://github.com/Apricity7117/Trellis)
- [GitHub Issues](https://github.com/Apricity7117/Trellis/issues)
- [npm Package (@voeid/trellis)](https://www.npmjs.com/package/@voeid/trellis)
- [npm Core SDK (@voeid/trellis-core)](https://www.npmjs.com/package/@voeid/trellis-core)
- [Upstream Reference Docs](https://docs.trytrellis.app/)

<p align="center">
<a href="https://github.com/Apricity7117/Trellis">Repository</a> •
<a href="https://github.com/Apricity7117/Trellis/blob/main/LICENSE">AGPL-3.0 License</a> •
Maintained by <a href="https://github.com/Apricity7117">Apricity7117</a> (forked from <a href="https://github.com/mindfold-ai/Trellis">mindfold-ai/Trellis</a>)
</p>
