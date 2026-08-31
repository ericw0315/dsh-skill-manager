# dsh-skill-manager

English | [中文](README.zh.md)

Skill management for the DSH web GUI. It adds one entry to the left tree —
**between New Session and the Workspace browser** — that opens a panel where
every local skill is browsable and previewable **by source**:

| Bucket | Roots | Meaning |
| --- | --- | --- |
| Machine-wide shared skills | `<project>/.agents/skills`, `$DSH_AGENTS_HOME` (`~/.agents/skills`) | The shared agent convention: other local agents read the same files |
| DSH-only skills | `<project>/.dsh/skills`, `$DSH_HOME/skills` (`~/.dsh/skills`) | Read by DSH alone |
| Custom roots | `$DSH_BUNDLED_SKILL_DIR` and configured custom dirs | Extra roots this deployment scans |
| Built-in & runtime | — | Names `ctx.skills` reports without a local file |

The plugin is **read-only**: it never writes, moves, enables or deletes a skill.

## What the panel shows

- Source column: origin buckets over the real roots, each with its absolute
  path, its skill count, and a note when the directory is missing or unreadable.
- List column: search over name and description, plus per-skill badges —
  `Active`, `Shadowed by <source>` (a nearer root won the name),
  `Model-invocation off`, `Model only`, `Single file`, `Symlink`, `Runtime`,
  and `Not loadable` with the concrete reason (missing `name`, non-kebab-case
  name, missing `description`, camelCase invocation key, non-boolean invocation
  value, oversized file).
- Preview column: description, when-to-use, source, file path (with copy),
  size and mtime, then the verbatim `SKILL.md` body.

Discovery mirrors [`@deepseek-ai/dsh-skill-filesystem`](https://www.npmjs.com/package/@deepseek-ai/dsh-skill-filesystem):
one level deep (`<root>/<name>/SKILL.md` and `<root>/<name>.md`), the project
root is the nearest `.git` ancestor, and duplicate names resolve by the same
rank order (project `.dsh` 100, project `.agents` 200, runtime 250, custom 300,
user `.dsh` 400, user `.agents` 500) — so the panel can say which copy actually
wins. When a `skills` service is mounted beside this plugin, its catalog is
merged in to mark rows as really loaded and to list runtime-only names.

## Routes

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/skill-manager/list` | GET | Grouped catalog for the workspace (`?cwd=` optional, absolute) |
| `/api/skill-manager/detail` | GET | One `SKILL.md` body (`?source=` + `?name=`) |
| `/api/skill-manager/health` | GET | Liveness and route map |

Security model: every route is GET-only and loopback-only (loopback socket **and**
loopback `Host` header), because skill files are local user content. The browser
never sends a path — it names a source id plus a skill name, and the host
re-scans that one root and matches the name, so a stale or crafted claim cannot
read anything outside the configured skill roots. Bodies are capped at 256 KB
for preview and rendered as text.

## Sidebar placement

dsh's sidebar shell declares no slot between New Session and the workspace
browser (only `sidebar.brand.*`, `sidebar.workspaces`, `sidebar.settings`,
`sidebar.footer.action`), so the row is a self-healing DOM insertion anchored on
the shell's own boxes: before the browser region, else before the foot, else
after the New Session control. A `MutationObserver` re-places the row after the
shell re-renders, the marker attribute keeps it idempotent, and the collapsed
rail is handled by `[data-sidebar-collapsed]` styling.

## Install

```sh
# from a local checkout
dsh plugin --profile web add link:$(pwd)/dsh-skill-manager
# or from npm, once published
dsh plugin --profile web add dsh-skill-manager@latest
```

Restart `dsh web` afterwards; the entry appears in the left tree right below
New Session.

## Develop

```sh
npm run check   # syntax check both halves and the scripts
npm test        # host tests (fixtures + real loopback socket) and client smoke test
```

No build step and no runtime dependencies: `lib/index.js` is the host half and
`lib/client.js` is the pre-bundled browser half.

## Known limitations

- Read-only by design — enabling, creating, editing and deleting skills are out
  of scope.
- Frontmatter parsing is a small zero-dependency subset (scalars, quotes, block
  scalars); exotic YAML is left to the official provider, and a skill this
  parser cannot read is listed as `Not loadable` rather than hidden.
- Project skills follow the workspace the host process runs in unless the
  request passes `?cwd=`; the panel does not switch workspaces on its own.
- The catalog is fetched when the panel opens and on Refresh; it does not
  subscribe to `skills/change`.
