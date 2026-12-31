<p align="center">
  <img src="docs/images/banner.svg" alt="dsh-skills-mcp — one page for your agent's skills and MCP servers" width="100%">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-skills-mcp"><img alt="npm" src="https://img.shields.io/npm/v/dsh-skills-mcp?color=4f7cff&label=npm"></a>
  <img alt="DSH" src="https://img.shields.io/badge/DSH-%3E%3D0.4.0--rc.1%20%3C0.5.0-7c5cff">
  <img alt="Node" src="https://img.shields.io/badge/node-%3E%3D20-34d399">
  <img alt="Zero build" src="https://img.shields.io/badge/build-zero-f5b544">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-8b93a7"></a>
</p>

<p align="center">
  <b>English</b> · <a href="README.zh.md">中文</a>
</p>

**dsh-skills-mcp** adds a **Skills & MCP** page to DeepSeek Harness (DSH) Web. Browse, preview, create, install and delete local skills, manage MCP servers, and pull both in from Claude Code, Codex, Cursor and the other agents already on your machine — without leaving DSH.

## ✨ Highlights

| | |
| --- | --- |
| 🗂️ **One catalog** | Every skill source (project, user, shared, custom) in one tree, with `SKILL.md` rendered as a document and shadowed / unloadable skills flagged. |
| ✍️ **Create & install** | Write a new skill in a form, or install one from a local folder or a GitHub URL — pinned to one commit, no Git, no install scripts. |
| 🔁 **Import from agents** | Read-only scan of Claude Code, Codex, Cursor, Gemini CLI, OpenCode, Windsurf, GitHub Copilot, VS Code and Claude Desktop. Copy or link skills; import MCP servers in one batch. |
| 🔌 **MCP servers** | Add, edit, enable, disable and delete stdio / Streamable HTTP servers with live status and registered tools; changes apply live through HMR. |
| 🔒 **Safe by default** | Loopback-only routes, same-origin writes, no overwrites, secrets kept as `!!js process.env.…` expressions, other agents' files never modified. |
| 🎨 **Native look** | DSH theme tokens only (light, dark, skins), `⌘/Ctrl + K` search, `↑/↓` navigation, staged `Esc`, narrow-screen layout. |

<p align="center">
  <img src="docs/images/overview.svg" alt="The Skills & MCP page: sources, skill list and a rendered SKILL.md" width="100%">
  <br><sub>The Skills &amp; MCP page — illustration with sample data.</sub>
</p>

## 🚀 Quick start

```sh
dsh plugin --profile web add dsh-skills-mcp
```

Requires DSH 0.4 (`>=0.4.0-rc.1 <0.5.0`) and Node 20+. Refresh DSH Web afterwards (restart `dsh web` if it asks), then pick **Skills & MCP** in the sidebar's panel list.

## 🧭 The page at a glance

- **Action bar** beside the title, always visible, in two labelled groups: **Skills** — Create skill, Install skill, Import skills from agents; **MCP** — Add MCP server, Import MCP servers from agents; plus **Refresh** (reloads both). Narrow pages shorten the labels instead of wrapping; forms and import pages hide the bar.
- **Source column** with two sections: **Skills** (click to see every skill; sources nest under it, grouped as category → directory) and **MCP servers** (with server and running counts).
- **List and detail** share the panel. Lists tag only exceptions (shadowed, not loadable…); `SKILL.md` renders as a document with a source view beside it.

<details>
<summary><b>Entry and page details</b></summary>

- The entry is registered in `sidebar.panellist`, next to panels such as Context Insights and Scheduled Tasks, right after Context Insights (order 25). The sidebar owns its selected state, collapsed tooltip and pin/unpin in the **More** menu.
- Selecting it shows a page registered in the root-scoped `main` keyed slot (key `dsh-skills-mcp`). It replaces the conversation area without Chat/Trajectory tabs; choose a conversation or another panel in the sidebar to go back.
- The page has no Session binding of its own: it reads the currently selected session to resolve project skill roots, and shows/writes user skills only when there is none. Switching conversations reloads the page state.
- Disposing or disabling the plugin releases both the entry and the page, and returns to the conversation only when this page is the selected panel.
- Sources are collapsible, with full paths on hover. Styling uses DSH theme tokens only, so light, dark and skins apply. Narrow-screen back navigation is supported, as are `⌘/Ctrl + K` search, `↑/↓` list movement and staged `Esc` while focus is inside the page.

</details>

## ✍️ Create and install skills

Use **Create skill** or **Install skill** in the action bar. Forms keep inputs on failure; success refreshes the catalog and opens the new skill.

| Mode | What you give it |
| --- | --- |
| **Create** | A kebab-case name (≤ 64 chars), a description and Markdown instructions — a valid `SKILL.md` is generated. |
| **Local** | An absolute or `~/` path on the DSH host to a folder with `SKILL.md`, or a standalone Markdown skill. |
| **GitHub** | A public repo, `tree/<ref>/<skill-dir>` or `blob/<ref>/<skill-dir>/SKILL.md` URL; optional branch / tag / commit override. |

Project skills go to `<project-root>/.dsh/skills/<name>/`, user skills to `$DSH_HOME/skills/<name>/` (default `~/.dsh/skills/`).

<details>
<summary><b>Rules and limits</b></summary>

- Folder imports preserve executable permissions, references and binary resources, excluding `.git`, `node_modules`, `.DS_Store` and `__pycache__`.
- GitHub: a sole nested skill is located automatically; multiple skills require a directory. Downloads are pinned to one commit, require no Git executable and run no install scripts.
- Project writes require a session workspace.
- No existing name, file or directory is overwritten. Markdown must be UTF-8 with a name, description and nonempty instructions. Limits: 256 files, 16 MB total, 4 MB per resource and 1 MB for `SKILL.md`. Symlinks, submodules and special files are rejected.
- Failed writes remove their new directory. `SKILL.md` is published only after resources are complete, then the host is notified to refresh discovery.

</details>

### Delete DSH-only skills

Open a DSH skill, select **Delete skill**, and confirm its name and full path. Project and user directories are supported; user skills can be deleted without a conversation.

<details>
<summary><b>Deletion details</b></summary>

- Bundle deletion permanently removes the directory and its resources; flat skills remove only their Markdown file. For symlink entries, only the link is removed.
- Shared and custom sources have no delete action. The API also rejects those sources, root aliases into them and stale file confirmations.
- Instructions already loaded into conversations remain there.

</details>

## 🔁 Import skills from other agents

**Import skills from agents** opens a two-pane import page: found agents on the left, the selected agent's skills grouped by location on the right. Tick, choose a destination and a method, and import in one batch — the page stays open and refreshes.

<p align="center">
  <img src="docs/images/import-skills.svg" alt="Import page: agents on the left, skills grouped by location on the right, copy or link" width="100%">
  <br><sub>Importing skills from other agents — illustration with sample data.</sub>
</p>

- **Copy** creates an independent copy with scripts and resources (symlink-installed skills are copied from their real directory).
- **Link** creates a symlink in a DSH skill folder that follows source updates — and breaks if the source is removed.
- Other agents' files are **never modified**.

<details>
<summary><b>What is scanned and how items are matched</b></summary>

- Skill folders of Claude Code (`~/.claude/skills` and each installed plugin's `skills/`), Codex (`~/.codex/skills`), Cursor (`~/.cursor/skills` and its built-in `skills-cursor`), Gemini CLI, OpenCode, Windsurf and GitHub Copilot; with a session also the project's `.claude/skills`, `.codex/skills`, `.cursor/skills`, `.gemini/skills` and `.github/skills`. Folders that point at a DSH root (such as `~/.agents/skills`) are not scanned twice, and hidden folders are skipped.
- Found agents are listed once each with item and importable counts; agents not found are listed at the bottom. Sections per location: user folder, each plugin, built-in, this project. A skill shared by several agents appears under each with an “Also in …” note and one shared selection; “Select all” applies to the current agent only.
- Identical skills found in several places are merged into one item; same-name skills with different content are listed separately as “N versions”, and only one of them can be picked.
- Status: importable, “In DSH” (same content or same directory), “DSH has a different skill with this name”, or not loadable. Only importable skills are shown by default; search covers names, descriptions and sources.
- Destination: current project (needs a session) or user-wide. Name conflicts, unloadable skills and bundles with internal symlinks fail per item without affecting the rest. Imports refresh the catalog and host discovery.

</details>

## 🔌 MCP servers

Select **MCP servers** in the source column to list every `@deepseek-ai/dsh-mcp-client` entry in the current composition, with its state (running / starting / failed with the startup error / disabled), connection settings and the tools it registered (`mcp__<name>__<tool>`).

<p align="center">
  <img src="docs/images/mcp.svg" alt="MCP servers: live status, connection settings and registered tools" width="100%">
  <br><sub>Managing MCP servers — illustration with sample data.</sub>
</p>

> [!NOTE]
> DSH 0.2.2+ ships its own MCP manager (`@deepseek-ai/dsh-mcp-manager`). Its servers are listed here with live status and can be reconnected, but their configuration is read-only and only the names of environment variables and headers are returned. Servers added on this page are separate `dsh-mcp-client` entries; names must be unique across both.

- **Add / edit** — stdio (command, arguments, `KEY=VALUE` env, working directory) or Streamable HTTP (URL, `Name: Value` headers), plus an optional per-call timeout. Write secrets as expressions, e.g. `GITHUB_TOKEN=!!js process.env.GITHUB_TOKEN`, so tokens stay out of the file.
- **Import MCP servers from agents** — reads (never writes) Claude Code, Claude Desktop, Cursor, Codex, Gemini CLI, VS Code and Windsurf configs; values never reach the browser.
- **Enable / disable / delete** — disabling writes `disabled: true`; deletion asks for confirmation, removes the entry and closes the connection.

<details>
<summary><b>Form, import and write details</b></summary>

- **Form:** server names are 1–32 letters, digits, `_` or `-`, unique. Values starting with `!!js ` are saved as expressions; edits keep expressions as written rather than resolving them. Fields the form does not cover (such as `reconnect` or `maxInstructionBytes`) survive edits; switching transport drops the other transport's fields.
- **Import sources:** Claude Code (user and current-project-private entries in `~/.claude.json`, the project `.mcp.json`), Claude Desktop, Cursor (user and project `.cursor/mcp.json`), Codex (`~/.codex/config.toml`), Gemini CLI, VS Code (user and project `.vscode/mcp.json`) and Windsurf.
- **Import matching:** a server listed by several agents (same command and arguments, or same URL) appears once with all its sources; servers already in DSH are marked imported and SSE servers unsupported. Listings carry names, commands/URLs and only the **names** of environment variables and headers.
- **Import conversion:** tick servers, optionally rename them, and import in one batch. The host re-reads the source files; `${VAR}` / `${VAR:-default}` references and Codex `env_vars`, `bearer_token_env_var` and `env_http_headers` become `!!js process.env.…` expressions, while other values are copied verbatim (flagged “Literal values”). Servers disabled at the source stay disabled. Source files are never modified.
- **How it writes:** new entries are written as `- insert:` blocks in the active profile's `cordis.patch.yml` (id `mcp-<name>`; a top-level `- id:` row only overrides an existing entry and the Loader ignores unknown ids), and only blocks this plugin wrote are changed; other rows and comments stay, and the file keeps mode 600. The saved profile is then applied through HMR's `reconcileProfile`, the same path Plugin Manager uses; a failed apply, or one after which the Loader does not list the new entry, restores the previous file and reports an error.
- **Repair:** MCP rows that 0.7.x wrote as top-level rows never loaded; the list shows a banner with one-click **Repair and load** (rewritten as `insert:` blocks, same-name duplicates removed). Without HMR the change is saved and applies after a restart, and the page says so.
- Entries provided by bundles or other layers are read-only here; use Plugins to enable or disable them. Comments inside an edited entry's block are not kept.

</details>

## 🏗️ How it works

<p align="center">
  <img src="docs/images/architecture.svg" alt="Architecture: browser client, DSH host routes, skill folders, MCP config and other agents" width="100%">
</p>

Zero build and no new runtime dependencies:

| File | Role |
| --- | --- |
| `lib/client.js` | Uses the host's React to register the sidebar entry and the main-area page |
| `lib/index.js` | Serves the `/api/skills-mcp/*` routes |
| `lib/catalog.js` | Discovers skills across all roots |
| `lib/skill-discover.js` · `lib/skill-import.js` | Find other agents' skills and import them |
| `lib/mcp.js` · `lib/mcp-discover.js` | Read/write MCP entries and find other agents' MCP servers |

<details>
<summary><b>HTTP API</b></summary>

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/skills-mcp/list` | GET | Catalog; optional `sessionId` supplies a host-resolved workspace |
| `/api/skills-mcp/detail` | GET | Preview by `source/name`; optional `sessionId` |
| `/api/skills-mcp/create` | POST | `scope/name/description/instructions`; project scope requires `sessionId` |
| `/api/skills-mcp/install` | POST | `scope/kind/source`, optional GitHub `directory/ref`; project scope requires `sessionId` |
| `/api/skills-mcp/delete` | POST | Delete one skill in a DSH-only root, identified by the exact file identity the catalog reported |
| `/api/skills-mcp/discover` | GET | Scan other agents' skills and compare them with the DSH catalog; optional `sessionId` adds project folders |
| `/api/skills-mcp/import` | POST | `keys`, `scope`, `mode` (`copy` / `link`); project scope requires `sessionId`; per-item results |
| `/api/skills-mcp/mcp/list` | GET | MCP entries with live state, startup errors and tools |
| `/api/skills-mcp/mcp/mutate` | POST | `action`: `create` / `update` (with `config`), `enable` / `disable` / `delete` (with `id`), `restart` (built-in manager servers), `import` (with `items: [{ key, serverName? }]`, optional `sessionId`) |
| `/api/skills-mcp/mcp/discover` | GET | Scan other agents' MCP configs (names and keys only); optional `sessionId` adds project-scoped files |
| `/api/skills-mcp/health` | GET | Health and route map |

Routes enforce a loopback socket, loopback Host and the HTTP method; writes require same-origin JSON. Skill write bodies are capped at 2 MB. The written workspace is resolved by the host, never taken from a browser-supplied cwd. Create/install answer 201, name conflicts 409; errors are `{ ok: false, error }`.

</details>

## 🛠️ Development

```sh
dsh plugin --profile web add link:$(pwd)
npm run check
npm test
# Optional: real React/jsdom checks of the page forms and deletion flow
DSH_SOURCE_ROOT=/absolute/path/to/deepseek-harness npm run test:client-host
```

Changes to `lib/client.js` load on a page refresh; host routes (`lib/index.js` and friends) need a `dsh web` restart.

### Releasing

Releases are published by GitHub Actions, never from a local machine. Pushes and pull requests run the checks on Node 20, 22 and 24 ([ci.yml](.github/workflows/ci.yml)). A `v*` tag runs them again and publishes to npm with provenance ([release.yml](.github/workflows/release.yml)); the tag must match `package.json`.

```sh
npm version patch            # or minor / major: bumps, commits and tags vX.Y.Z
git push origin main --follow-tags
```

The workflow needs an npm automation token in the repository secret `NPM_TOKEN`.

## ⬆️ Upgrading from 0.5

0.6 removes skill groups: the **Skill groups** tab, the composer group selector and per-session filtering of skill loading are gone, so every session is back to DSH's default skill discovery. The old `$DSH_HOME/skill-manager/groups.json` and `sessions/` directory are neither read nor deleted; remove them by hand once you no longer need them. Each file's own `disable-model-invocation` / `user-invocable` settings are unaffected.

## 📄 License

[MIT](LICENSE)

<sub>Images in this README are illustrations rendered from sample data; names, paths and servers shown are fictional.</sub>
