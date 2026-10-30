/**
 * Discover skills installed for other local agents (Claude Code and its
 * plugins, Codex, Cursor, Gemini CLI, OpenCode, Windsurf, GitHub Copilot)
 * and compare them with the DSH catalog. Read-only: import goes through the
 * ordinary install path (copy) or a symlink created by index.js.
 */
import { createHash } from 'node:crypto'
import { readFile, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { scanRoot } from './catalog.js'

/** Resolve a directory override from the environment. */
function envDir(env, key, fallback) {
  return typeof env[key] === 'string' && env[key].trim() !== '' ? env[key].trim() : fallback
}

/**
 * Skill roots of other agents, user scope first, then the session project.
 * @param {{ home?: string, cwd?: string | null, env?: object }} options - environment.
 * @returns {{ id: string, label: string, agent: string, scope: string, root: string }[]} the roots.
 */
export function skillSources({ home = homedir(), cwd = null, env = process.env } = {}) {
  const claude = envDir(env, 'CLAUDE_CONFIG_DIR', join(home, '.claude'))
  const codex = envDir(env, 'CODEX_HOME', join(home, '.codex'))
  const xdg = envDir(env, 'XDG_CONFIG_HOME', join(home, '.config'))
  const rows = [
    { id: 'claude-code', agent: 'Claude Code', scope: 'user', root: join(claude, 'skills') },
    { id: 'codex', agent: 'Codex', scope: 'user', root: join(codex, 'skills') },
    { id: 'cursor', agent: 'Cursor', scope: 'user', root: join(home, '.cursor', 'skills') },
    { id: 'cursor-builtin', agent: 'Cursor', scope: 'builtin', root: join(home, '.cursor', 'skills-cursor') },
    { id: 'gemini', agent: 'Gemini CLI', scope: 'user', root: join(home, '.gemini', 'skills') },
    { id: 'opencode', agent: 'OpenCode', scope: 'user', root: join(xdg, 'opencode', 'skill') },
    { id: 'opencode-skills', agent: 'OpenCode', scope: 'user', root: join(xdg, 'opencode', 'skills') },
    { id: 'windsurf', agent: 'Windsurf', scope: 'user', root: join(home, '.codeium', 'windsurf', 'skills') },
    { id: 'copilot', agent: 'GitHub Copilot', scope: 'user', root: join(home, '.copilot', 'skills') },
  ]
  if (cwd) {
    rows.push(
      { id: 'claude-code-project', agent: 'Claude Code', scope: 'project', root: join(cwd, '.claude', 'skills') },
      { id: 'codex-project', agent: 'Codex', scope: 'project', root: join(cwd, '.codex', 'skills') },
      { id: 'cursor-project', agent: 'Cursor', scope: 'project', root: join(cwd, '.cursor', 'skills') },
      { id: 'gemini-project', agent: 'Gemini CLI', scope: 'project', root: join(cwd, '.gemini', 'skills') },
      { id: 'copilot-project', agent: 'GitHub Copilot', scope: 'project', root: join(cwd, '.github', 'skills') },
    )
  }
  return rows.map(row => ({ ...row, label: row.agent }))
}

/**
 * Skill roots contributed by installed Claude Code plugins.
 * @param {{ home?: string, env?: object, read?: Function }} options - environment.
 * @returns {Promise<object[]>} plugin roots, labelled with the plugin name.
 */
export async function claudePluginSources({ home = homedir(), env = process.env, read = path => readFile(path, 'utf8') } = {}) {
  const claude = envDir(env, 'CLAUDE_CONFIG_DIR', join(home, '.claude'))
  let document
  try { document = JSON.parse(await read(join(claude, 'plugins', 'installed_plugins.json'))) } catch { return [] }
  const plugins = document?.plugins ?? document
  if (plugins === null || typeof plugins !== 'object' || Array.isArray(plugins)) return []
  const rows = []
  for (const [id, installs] of Object.entries(plugins)) {
    for (const install of Array.isArray(installs) ? installs : [installs]) {
      if (typeof install?.installPath !== 'string') continue
      const plugin = id.split('@')[0]
      rows.push({ id: 'claude-plugin:' + id, agent: 'Claude Code', label: 'Claude Code · ' + plugin, plugin, scope: install.scope === 'project' ? 'project' : 'plugin', root: join(install.installPath, 'skills') })
    }
  }
  return rows
}

async function realOrNull(path) {
  try { return await realpath(path) } catch { return null }
}

async function digest(path) {
  try { return createHash('sha256').update(await readFile(path)).digest('hex') } catch { return null }
}

/**
 * Scan other agents' skills and classify each against the DSH catalog.
 * @param {{ home?: string, cwd?: string | null, env?: object, catalog: object, read?: Function }} options - environment and the DSH catalog.
 * @returns {Promise<{ sources: object[], candidates: object[] }>} the discovery.
 */
export async function discoverSkills(options) {
  const catalogSkills = (options.catalog?.groups ?? []).flatMap(group => group.skills ?? [])
  const dshRoots = new Set()
  for (const group of options.catalog?.groups ?? []) {
    const real = await realOrNull(group.root)
    if (real !== null) dshRoots.add(real)
  }
  // DSH skills by name, with content digests and real directories for comparison.
  const dsh = new Map()
  for (const skill of catalogSkills) {
    const entry = { source: skill.source, digest: await digest(skill.path), real: await realOrNull(skill.format === 'bundle' ? dirname(skill.path) : skill.path) }
    dsh.set(skill.name, [...dsh.get(skill.name) ?? [], entry])
  }
  const roots = [...skillSources(options), ...await claudePluginSources(options)]
  const sources = []
  const merged = new Map()
  const seenRoots = new Set()
  for (const source of roots) {
    const report = { id: source.id, agent: source.agent, label: source.label, plugin: source.plugin ?? null, scope: source.scope, path: source.root, found: false, count: 0 }
    const real = await realOrNull(source.root)
    if (real !== null && dshRoots.has(real)) { sources.push({ ...report, found: true, shared: true }); continue }
    if (real !== null && seenRoots.has(real)) { sources.push({ ...report, found: true, alias: true }); continue }
    if (real !== null) seenRoots.add(real)
    const scan = await scanRoot({ id: source.id, origin: 'external', scope: source.scope, rank: 0, root: source.root })
    report.found = scan.exists
    if (!scan.readable) report.error = scan.error
    report.count = scan.skills.length
    sources.push(report)
    for (const skill of scan.skills) {
      const location = await realOrNull(skill.format === 'bundle' ? dirname(skill.path) : skill.path)
      const contentDigest = await digest(skill.path)
      const key = skill.name + '\0' + (contentDigest ?? skill.path)
      const origin = { source: source.id, agent: source.agent, label: source.label, plugin: source.plugin ?? null, scope: source.scope, path: skill.format === 'bundle' ? dirname(skill.path) : skill.path, symlink: skill.symlink }
      const known = merged.get(key)
      if (known !== undefined) { known.origins.push(origin); continue }
      const matches = dsh.get(skill.name) ?? []
      const same = matches.find(entry => (contentDigest !== null && entry.digest === contentDigest) || (location !== null && entry.real === location))
      merged.set(key, {
        key: source.id + ':' + skill.format + ':' + skill.slug,
        name: skill.name,
        description: skill.description,
        valid: skill.valid,
        reason: skill.reason,
        format: skill.format,
        bytes: skill.bytes,
        status: same !== undefined ? 'present' : matches.length > 0 ? 'conflict' : 'new',
        presentIn: same?.source ?? matches[0]?.source ?? null,
        origins: [origin],
        location,
        digest: contentDigest,
      })
    }
  }
  const candidates = [...merged.values()]
  const variants = new Map()
  for (const candidate of candidates) variants.set(candidate.name, (variants.get(candidate.name) ?? 0) + 1)
  for (const candidate of candidates) candidate.variants = variants.get(candidate.name)
  const order = { new: 0, conflict: 1, present: 2 }
  candidates.sort((a, b) => Number(!a.valid) - Number(!b.valid) || order[a.status] - order[b.status] || a.name.localeCompare(b.name))
  return { sources, candidates: candidates.map(({ location, digest: _digest, ...rest }) => ({ ...rest, importable: rest.valid && rest.status === 'new' })), internal: candidates }
}

/** File name used for a flat skill link. */
export function flatLinkName(name) {
  return basename(name) + '.md'
}
