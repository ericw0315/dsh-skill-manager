# dsh-skill-manager

English | [中文](README.zh.md)

Local skill management for DSH Web, with a sidebar entry between New Session and the workspace browser.

## Session isolation

Version 0.4.0 manages each session independently and never modifies `SKILL.md`.

Open a session and then Skill Manager. The panel follows the host's selected session. The catalog offers source buckets, search, duplicate-name precedence, metadata and plain-text previews. Each session owns its own groups, membership and switches. Applying a group allows only its selected local skills in that session through the official skill-loading flow. Editing another session cannot change that selection.

The built-in `default` group includes all currently discovered local skills. Its membership and name are fixed, but switches are editable. Opening the panel alone does not restrict skills. Applying a group or editing the active default group's switches establishes an allowlist. Clear session restrictions restores the host's discovery behavior while preserving the groups. Resuming the same session ID restores its saved configuration.

Selection never overrides a file's existing `disable-model-invocation` or `user-invocable` policy.

Add skills in batches, keeping selections across searches or selecting all current results. A shared status bar reports saving, success and errors. `⌘/Ctrl + K` focuses search; `Esc` clears an active search before returning from preview, leaving the picker or closing the panel. Group forms support Enter to save.

Wide screens show groups/sources, skills and preview side by side. Narrow screens use a detail view with a back button. File metadata expands on demand.

## Implementation

The browser reads the current ID from `sessions.list`. Group requests carry that ID; the host resolves cwd from the live Agent or `sessionQuery`, ignoring a browser-supplied cwd.

Each session is stored at `$DSH_HOME/skill-manager/sessions/<SHA-256 of session ID>.json`, defaulting to `~/.dsh/skill-manager/sessions/`. Writes use a sibling temporary file and atomic rename. Initialization and mutations are serialized per session within one host process. Selected entries include host-resolved names and real file paths so a different same-name file or retargeted symlink is not implicitly authorized.

A Cordis `internal/get` waterfall wraps context-property reads of the `skills` service. Its `list`, `snapshot` and `get` methods filter using `options.scope.id`. The official `dsh-tool-skill` catalog, model tool and `/skill` invocation all use these entries. Shared registry state, caches and definitions stay unchanged. Policy is checked again after asynchronous loading; corrupt or unreadable session configuration fails the read rather than exposing the full catalog.

This uses an existing low-level extension event without changing DSH. It is not a universal host permission service: third-party consumers that obtain the raw service through `ctx.get('skills')`, calls without an Agent scope, and the built-in cold-session suggestion query bypass the wrapper. Built-in completion may therefore suggest excluded names, although actual official `/skill` loading is restricted. Run the real-host integration check after upgrading DSH.

## Boundaries

- Restrictions govern subsequent official skill discovery/loading, not instructions already retained in conversation history.
- This is not a filesystem sandbox. File and shell tools can still read local files.
- Applying a group captures currently resolvable files. Newly installed skills require reapplying a group. Missing members are retained, without granting a different source sharing their name.
- Runtime and remote skills without local files are outside this catalog and excluded while a session allowlist is enabled. Clearing restrictions restores host behavior.
- New sessions, forks and child Agents have separate IDs and do not automatically inherit a parent's allowlist.
- There is no cross-process write lock for the same session. One host should own a session.
- The panel refreshes on opening, Refresh and group actions; it does not subscribe to file changes.

## Upgrading from 0.3.x

The old `$DSH_HOME/skill-manager/groups.json` is read only as a template when initializing a session. Its old active group is not automatically applied. Each session then owns a separate copy, and the old file is not rewritten.

Disabled flags already written by earlier versions remain untouched: the plugin cannot distinguish them from intentional changes made by users or other tools. Review and restore old flags manually where appropriate.

The former `POST /api/skill-manager/toggle` endpoint returns 410, preventing older clients from changing shared files. Uninstalling the plugin retains stored configuration, but restrictions are not enforced while the plugin is absent.

## API

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/skill-manager/list` | GET | Local catalog; `sessionId` selects the host-resolved session cwd |
| `/api/skill-manager/detail` | GET | Preview identified by `source` and `name`; supports `sessionId` |
| `/api/skill-manager/groups` | GET | Session groups; requires `sessionId` |
| `/api/skill-manager/groups/mutate` | POST | Requires `sessionId`; supports `create`, `update`, `delete`, `add-members`, `remove-members`, `toggle`, `activate`, `reapply`, `reset` |
| `/api/skill-manager/toggle` | POST | Retired; returns 410 |
| `/api/skill-manager/health` | GET | Health and route map |

Routes require both loopback socket and Host, and enforce HTTP methods. Group bodies and plain-text previews are capped at 256 KB. Discovery is one level deep, supporting `<root>/<name>/SKILL.md` and `<root>/<name>.md`.

## Installation and verification

From this repository:

```sh
dsh plugin --profile web add link:$(pwd)
```

Restart `dsh web`, open a session and select Skill Manager. Existing linked installations also need a restart to load the new filter and browser code.

```sh
npm run check
npm test
# Additional integration with a built local DSH checkout:
DSH_SOURCE_ROOT=/absolute/path/to/deepseek-harness node scripts/test-sessions.mjs
```

Tests cover the catalog, independent sessions, persistence, concurrent edits, exact file identity, loading races, HTTP and client smoke behavior. The optional integration runs real Cordis, SkillRegistry and official tool-skill modules for model catalogs, direct model loading and `/skill` loading, without model requests. Client smoke tests use React/DOM doubles, not a live DSH browser.

No build step or additional runtime dependencies. `lib/index.js` owns discovery and HTTP, `lib/groups.js` the group model, `lib/sessions.js` persistence and filtering, and `lib/client.js` the host-React UI.
