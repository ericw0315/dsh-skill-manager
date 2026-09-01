# dsh-skill-manager

English | [中文](README.zh.md)

Skill management for the DSH web GUI. It adds one entry to the left tree —
**between New Session and the Workspace browser** — that opens a panel with two
tabs over the same local skills:

- **All skills** — every skill this agent can reach, grouped by source, with the
  verbatim `SKILL.md` and the groups each skill belongs to.
- **Groups** — named selections over that catalog, each with its **own** switch
  per skill. One group is *active*, and only the active group is projected onto
  the skill files.

| Bucket | Roots | Meaning |
| --- | --- | --- |
| Machine-wide shared skills | `<project>/.agents/skills`, `$DSH_AGENTS_HOME` (`~/.agents/skills`) | The shared agent convention: other local agents read the same files |
| DSH-only skills | `<project>/.dsh/skills`, `$DSH_HOME/skills` (`~/.dsh/skills`) | Read by DSH alone |
| Custom roots | `$DSH_BUNDLED_SKILL_DIR` and configured custom dirs | Extra roots this deployment scans |

The plugin never moves, creates or deletes a skill, and never touches a
`SKILL.md` body.

## Dimension one — the catalog

- Source column: origin buckets over the real roots, each with its absolute
  path, its skill count, and a note when the directory is missing or unreadable.
- List column: search over name and description, plus per-skill badges —
  `Active`, `Shadowed by <source>` (a nearer root won the name),
  `Disabled` (what the file says right now), `Model only`, `Single file`,
  `Symlink`, and `Not loadable` with the concrete reason (missing `name`,
  non-kebab-case name, missing `description`, camelCase invocation key,
  non-boolean invocation value, oversized file).
- Preview column: the file's current state, the **group chips** (one click moves
  the skill into or out of a group), description, when-to-use, source, file path
  (with copy), size and mtime, then the verbatim `SKILL.md` body.

The catalog tab has no switch on purpose: a switch belongs to **one group**.

## Dimension two — groups

- Create, rename, describe and delete groups; move any catalogued skill in or
  out (from the group's picker, or from the group chips in the catalog preview).
- Every group holds its own on/off state per member. Switching a skill off in
  one group leaves the same skill untouched in every other group, because the
  state lives in the group, not in the file.
- **default** is built in: it always contains every skill in the catalog and
  cannot be renamed, deleted, or have members added or removed. Only its
  switches are editable. On first run its switches are seeded from what the
  files already say, so installing this plugin changes nothing.
- Exactly one group is **active**. Making a group active projects it onto the
  files: members switched on stay loadable, everything else is disabled. The
  confirmation says how many files that will enable and disable before anything
  is written.

Groups live in `$DSH_HOME/skill-manager/groups.json` (atomic write). The file
holds names and `<source id>::<skill name>` references only — never paths.

## What actually reaches a skill file

The projection writes the official frontmatter field
`disable-model-invocation` — the field `dsh-tool-skill` filters its
model-facing catalog on — so it decides directly whether the agent may load that
skill.

- **Off** writes `disable-model-invocation: true` into that skill's own
  frontmatter.
- **On** *removes* the line rather than writing `false`. Absent means invocable,
  so a skill that was never switched off keeps a byte-identical file —
  `.agents/skills` is shared with other local agents, and a smaller diff is a
  better neighbour.

Writes are a **surgical** line edit plus an atomic replace (temp file in the same
directory, then `rename`, preserving the file mode, the dominant line ending and
a BOM): comments, quoting, block scalars and every other field survive verbatim.
Symlinks are resolved with `realpath` first, so a link is never replaced by a
regular file. A skill with no frontmatter, or one this plugin cannot parse, is
refused instead of guessed at.

The projection covers the **model** surface only; `user-invocable` (manual human
invocation) is out of scope for writes. The official provider watches its roots
by default, so a flip takes effect **without restarting `dsh`** — measured at
about 0.4s.

Discovery mirrors [`@deepseek-ai/dsh-skill-filesystem`](https://www.npmjs.com/package/@deepseek-ai/dsh-skill-filesystem):
one level deep (`<root>/<name>/SKILL.md` and `<root>/<name>.md`), the project
root is the nearest `.git` ancestor, and duplicate names resolve by the same
rank order (project `.dsh` 100, project `.agents` 200, runtime 250, custom 300,
user `.dsh` 400, user `.agents` 500) — so the panel can say which copy actually
wins. When a `skills` service is mounted beside this plugin, its catalog is used
to cross-check that each row is really loaded. Runtime-only names with no local
file are not given a bucket of their own: there is no file behind them to open,
preview or switch.

## Routes

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/skill-manager/list` | GET | Grouped catalog for the workspace (`?cwd=` optional, absolute) |
| `/api/skill-manager/detail` | GET | One `SKILL.md` body (`?source=` + `?name=`) |
| `/api/skill-manager/toggle` | POST | Switch one file directly (`{source, name, enabled, cwd?}`) |
| `/api/skill-manager/groups` | GET | Groups, their members, switches and the active one |
| `/api/skill-manager/groups/mutate` | POST | `create`, `update`, `delete`, `add-members`, `remove-members`, `toggle`, `activate`, `reapply` |
| `/api/skill-manager/health` | GET | Liveness and route map |

Security model: every route accepts exactly one method (anything else is 405) and
only loopback callers (loopback socket **and** loopback `Host` header), because
skill files are local user content and the writes rewrite them. The browser
never sends a path — it names a source id plus a skill name (or a
`source::name` reference), and the host re-scans that one root and matches the
name, so a stale or crafted claim cannot read anything outside the configured
skill roots. Bodies are capped at 256 KB for preview and rendered as text;
`toggle` request bodies are capped at 8 KB and group requests at 256 KB.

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

No build step and no runtime dependencies: `lib/index.js` is the host half,
`lib/groups.js` is the group store, and `lib/client.js` is the pre-bundled
browser half.

## Known limitations

- Switches and the group projection are the only writes; creating, editing,
  moving and deleting skills are out of scope.
- A switch acts on a skill *file*. When a nearer root shadows the same name,
  switching off the shadowed copy does not change which copy actually loads —
  the preview column says so explicitly.
- Only the active group reaches the files, and it disables everything it does
  not include. Groups are profiles, not overlays.
- A member whose file disappeared is kept and flagged rather than dropped, so an
  unmounted directory never silently edits a group.
- Frontmatter parsing is a small zero-dependency subset (scalars, quotes, block
  scalars); exotic YAML is left to the official provider, and a skill this
  parser cannot read is listed as `Not loadable` rather than hidden.
- Project skills follow the workspace the host process runs in unless the
  request passes `?cwd=`; the panel does not switch workspaces on its own.
- The catalog is fetched when the panel opens, on Refresh, and after every write
  that reached a file; it does not subscribe to `skills/change`.
