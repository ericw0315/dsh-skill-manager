# dsh-skills-mcp

English | [中文](README.zh.md)

Skills & MCP management for DSH Web. A **Skills & MCP** entry in the left sidebar's panel list opens a standalone main-area tab where you browse, preview, create, install and delete local skills, manage MCP servers, and import both from other agents.

A fixed action bar beside the title holds every action in two labelled groups, whatever is selected; narrow pages shorten the labels instead of wrapping, and forms and import pages hide the bar: **Skills** — Create skill, Install skill, Import skills from agents; **MCP** — Add MCP server, Import MCP servers from agents; plus **Refresh** (reloads both). The source column has two section headers: **Skills** (click to see every skill; sources nest under it) and **MCP servers** (with server and running counts).

## Install

```sh
dsh plugin --profile web add dsh-skills-mcp
```

Requires DSH 0.4 (`>=0.4.0-rc.1 <0.5.0`). Refresh DSH Web afterwards, and restart `dsh web` if it asks for one.

## Entry and page

- The entry is registered in `sidebar.panellist`, next to panels such as Context Insights and Scheduled Tasks, right after Context Insights (order 25). The sidebar owns its selected state, collapsed tooltip and pin/unpin in the **More** menu.
- Selecting it shows a page registered in the root-scoped `main` keyed slot (key `dsh-skills-mcp`). It replaces the conversation area without Chat/Trajectory tabs; choose a conversation or another panel in the sidebar to go back.
- The page has no Session binding of its own: it reads the currently selected session to resolve project skill roots, and shows/writes user skills only when there is none. Switching conversations reloads the page state.
- Disposing or disabling the plugin releases both the entry and the page, and returns to the conversation only when this page is the selected panel.

Sources, list and detail share one panel. Sources are grouped as category → directory, collapsible, with full paths on hover. Lists tag only exceptions (shadowed, not loadable and so on). `SKILL.md` renders as a document with a source view beside it. Styling uses DSH theme tokens only, so light, dark and skins apply. Narrow-screen back navigation is supported, as are `⌘/Ctrl + K` search, `↑/↓` list movement and staged `Esc` while focus is inside the page.

## Create and install skills

Use **Create skill** or **Install skill** in the page header. Forms keep inputs on failure; success refreshes the catalog and opens the new skill.

- **Create:** enter a kebab-case name (up to 64 characters), description and Markdown instructions to generate valid `SKILL.md`.
- **Local:** use an absolute or `~/` path on the DSH host to a folder containing `SKILL.md` or a standalone Markdown skill. Folder imports preserve executable permissions, references and binary resources, excluding `.git`, `node_modules`, `.DS_Store` and `__pycache__`.
- **GitHub:** use a public repository, `tree/<ref>/<skill-directory>` or `blob/<ref>/<skill-directory>/SKILL.md` URL. A sole nested skill is located automatically; multiple skills require a directory. Override the branch, tag or commit as needed. Downloads are pinned to one commit, require no Git executable and run no install scripts.
- **Destination:** project skills go to `<project-root>/.dsh/skills/<name>/SKILL.md`; user skills to `$DSH_HOME/skills/<name>/SKILL.md`, default `~/.dsh/skills/`. Project writes require a session workspace.
- No existing name, file or directory is overwritten. Markdown must be UTF-8 with a name, description and nonempty instructions. Limits: 256 files, 16 MB total, 4 MB per resource and 1 MB for `SKILL.md`. Symlinks, submodules and special files are rejected.
- Failed writes remove their new directory. `SKILL.md` is published only after resources are complete, then the host is notified to refresh discovery.

## Delete DSH-only skills

Open a DSH skill, select **Delete skill**, and confirm its name and full path. Project and user directories are supported; user skills can be deleted without a conversation. Bundle deletion permanently removes the directory and its resources; flat skills remove only their Markdown file. For symlink entries, only the link is removed.

Shared and custom sources have no delete action. The API also rejects those sources, root aliases into them and stale file confirmations. Instructions already loaded into conversations remain there.

## Discover other agents' skills

**Import skills from agents** opens the skill import page: agents on the left, the agent's skills grouped by location on the right; tick and import in one batch, and the page stays open and refreshes afterwards. It reads (never writes) the skill folders of Claude Code (`~/.claude/skills` and each installed plugin's `skills/`), Codex (`~/.codex/skills`), Cursor (`~/.cursor/skills` and its built-in `skills-cursor`), Gemini CLI, OpenCode, Windsurf and GitHub Copilot; with a session it also reads the project's `.claude/skills`, `.codex/skills`, `.cursor/skills`, `.gemini/skills` and `.github/skills`. Folders that point at a DSH root (such as `~/.agents/skills`) are not scanned twice, and hidden folders are skipped.

- The page is grouped by agent: found agents on the left (each once, with item and importable counts; agents not found are listed at the bottom), the selected agent's items on the right in sections per location (user folder, each plugin, built-in, this project). A skill shared by several agents appears under each with an “Also in …” note and one shared selection; “Select all” applies to the current agent only.
- Identical skills found in several places are merged into one item; same-name skills with different content are listed separately as “N versions”, and only one of them can be picked.
- Status: importable, “In DSH” (same content or same directory), “DSH has a different skill with this name”, or not loadable. Only importable skills are shown by default; search covers names, descriptions and sources.
- Choose the destination (current project, which needs a session, or user-wide) and the method: **Copy** reuses local installation to create an independent copy with scripts and resources, copying symlink-installed skills from their real directory; **Link** creates a symlink to the real source directory in a DSH skill folder, which follows source updates and breaks if the source is removed. Name conflicts, unloadable skills and bundles with internal symlinks fail per item without affecting the rest. Imports refresh the catalog and host discovery; other agents' files are never modified.

## MCP servers

> DSH 0.2.2+ ships its own MCP manager (`@deepseek-ai/dsh-mcp-manager`). Its servers are listed here with live status and can be reconnected, but their configuration is read-only and only the names of environment variables and headers are returned. Servers added on this page are separate `dsh-mcp-client` entries; names must be unique across both.

Skills and MCP share one page: the source column lists skill sources and, below them, an **MCP servers** entry with server and running counts. Selecting it lists every `@deepseek-ai/dsh-mcp-client` entry in the current composition; the detail shows its state (running / starting / failed with the startup error / disabled), connection settings and the tools it registered (`mcp__<name>__<tool>`).

- **Add / edit:** enter a server name (1–32 letters, digits, `_` or `-`, unique), then either a local command (stdio: command, one argument per line, `KEY=VALUE` environment, working directory) or a remote service (Streamable HTTP: URL, `Name: Value` headers), plus an optional per-call timeout. Values starting with `!!js ` are saved as expressions, e.g. `GITHUB_TOKEN=!!js process.env.GITHUB_TOKEN`, so tokens stay out of the file; edits keep expressions as written rather than resolving them. Fields the form does not cover (such as `reconnect` or `maxInstructionBytes`) survive edits; switching transport drops the other transport's fields.
- **Import MCP servers from agents:** a separate MCP import page with the same layout reads (never writes) the configs of Claude Code (user and current-project-private entries in `~/.claude.json`, the project `.mcp.json`), Claude Desktop, Cursor (user and project `.cursor/mcp.json`), Codex (`~/.codex/config.toml`), Gemini CLI, VS Code (user and project `.vscode/mcp.json`) and Windsurf. A server listed by several agents (same command and arguments, or same URL) appears once with all its sources; servers already in DSH are marked imported and SSE servers unsupported. Listings carry names, commands/URLs and only the **names** of environment variables and headers; values never reach the browser. Tick servers, optionally rename them, and import in one batch: the host re-reads the source files; `${VAR}` / `${VAR:-default}` references and Codex `env_vars`, `bearer_token_env_var` and `env_http_headers` become `!!js process.env.…` expressions, while other values are copied verbatim (flagged “Literal values”). Servers disabled at the source stay disabled. Source files are never modified.
- **Enable / disable / delete:** disabling writes `disabled: true`; deletion asks for confirmation, removes the entry and closes the connection.
- **How it writes:** new entries are written as `- insert:` blocks in the active profile's `cordis.patch.yml` (id `mcp-<name>`; a top-level `- id:` row only overrides an existing entry and the Loader ignores unknown ids), and only blocks this plugin wrote are changed; other rows and comments stay, and the file keeps mode 600. The saved profile is then applied through HMR's `reconcileProfile`, the same path Plugin Manager uses; a failed apply, or one after which the Loader does not list the new entry, restores the previous file and reports an error. MCP rows that 0.7.x wrote as top-level rows never loaded; the list shows a banner with one-click **Repair and load** (rewritten as `insert:` blocks, same-name duplicates removed). Without HMR the change is saved and applies after a restart, and the page says so.
- Entries provided by bundles or other layers are read-only here; use Plugins to enable or disable them. Comments inside an edited entry's block are not kept.

## Upgrading from 0.5

0.6 removes skill groups: the **Skill groups** tab, the composer group selector and per-session filtering of skill loading are gone, so every session is back to DSH's default skill discovery. The old `$DSH_HOME/skill-manager/groups.json` and `sessions/` directory are neither read nor deleted; remove them by hand once you no longer need them. Each file's own `disable-model-invocation` / `user-invocable` settings are unaffected.

## API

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

## Development and verification

```sh
dsh plugin --profile web add link:$(pwd)
npm run check
npm test
# Optional: real React/jsdom checks of the page forms and deletion flow
DSH_SOURCE_ROOT=/absolute/path/to/deepseek-harness npm run test:client-host
```

Changes to `lib/client.js` load on a page refresh; host routes (`lib/index.js` and friends) need a `dsh web` restart.

Zero build and no new runtime dependencies. `catalog.js` discovers skills, `mcp.js` reads and writes MCP entries, `mcp-discover.js` finds other agents' MCP servers, `skill-import.js` imports them, `skill-discover.js` finds other agents' skills, `index.js` serves the routes, and `client.js` uses the host's React to register the sidebar entry and the main-area page.
