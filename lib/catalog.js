/** Local skill discovery and metadata; no configuration writes. */
import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve, dirname } from 'node:path'

/** Provider rank order this catalog reproduces (lower wins a duplicate name). */
export const RANKS = {
  'project-dsh': 100,
  'project-agents': 200,
  // Runtime-registered skills sit here. No root maps to it — it is kept so the
  // gap between 200 and 300 stays readable against dsh-skill's own order.
  registry: 250,
  custom: 300,
  'user-dsh': 400,
  'user-agents': 500,
}

/** Largest SKILL.md this plugin parses; anything bigger is listed as invalid. */
export const MAX_SKILL_BYTES = 1024 * 1024

/** Largest body returned to the preview pane; the rest is truncated. */
const MAX_PREVIEW_BYTES = 256 * 1024

/** Skill names are kebab-case, same as the official provider. */
export const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const TRUE_WORDS = new Set(['true', 'yes', 'on', '1'])
const FALSE_WORDS = new Set(['false', 'no', 'off', '0'])

/* ------------------------------------------------------------------ *
 * Frontmatter
 * ------------------------------------------------------------------ */

/**
 * Split a skill file into its frontmatter mapping and body.
 * Scalars, single/double quotes and block scalars are supported; a nested
 * mapping (metadata:, input:) is recorded as null because no field this plugin
 * interprets is nested.
 * @param {string} text - raw file contents.
 * @returns {{ data: Record<string, unknown>, body: string, hasFrontmatter: boolean }}
 */
export function parseFrontmatter(text) {
  const normalized = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')
  if (lines[0]?.trim() !== '---') return { data: {}, body: normalized, hasFrontmatter: false }
  let end = -1
  for (let index = 1; index < lines.length; index += 1) {
    const trimmed = lines[index].trim()
    if (trimmed === '---' || trimmed === '...') { end = index; break }
  }
  if (end === -1) return { data: {}, body: normalized, hasFrontmatter: false }
  return {
    data: parseMappingLines(lines.slice(1, end)),
    body: lines.slice(end + 1).join('\n').replace(/^\n+/, ''),
    hasFrontmatter: true,
  }
}

/**
 * Parse top-level "key: value" rows of a frontmatter block.
 * @param {string[]} lines - frontmatter lines without the fences.
 * @returns {Record<string, unknown>} the mapping.
 */
function parseMappingLines(lines) {
  const data = {}
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue
    if (/^\s/.test(line)) continue
    const match = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line)
    if (match === null) continue
    const key = match[1]
    const raw = match[2].trim()
    const block = raw === '' || /^[|>][-+]?\d*$/.test(raw)
    if (!block) { data[key] = unquote(raw); continue }
    const collected = []
    let cursor = index + 1
    for (; cursor < lines.length; cursor += 1) {
      const next = lines[cursor]
      if (next.trim() === '') { collected.push(''); continue }
      if (!/^\s/.test(next)) break
      collected.push(next.replace(/^\s+/, ''))
    }
    while (collected.length > 0 && collected[collected.length - 1] === '') collected.pop()
    index = cursor - 1
    if (raw === '') data[key] = collected.length === 0 ? '' : null
    else data[key] = raw.startsWith('>') ? collected.join(' ').trim() : collected.join('\n')
  }
  return data
}

/**
 * Strip one layer of YAML quoting (and a trailing comment on bare scalars).
 * @param {string} raw - the scalar as written.
 * @returns {string} the value.
 */
function unquote(raw) {
  if (raw.length >= 2 && ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'")))) {
    const inner = raw.slice(1, -1)
    return raw.startsWith('"') ? inner.replace(/\\"/g, '"').replace(/\\\\/g, '\\') : inner.replace(/''/g, "'")
  }
  const comment = raw.indexOf(' #')
  return (comment === -1 ? raw : raw.slice(0, comment)).trim()
}

/**
 * Read one YAML-ish boolean.
 * @param {unknown} value - frontmatter value.
 * @returns {boolean | undefined} the boolean, or undefined when not a boolean.
 */
export function readFlag(value) {
  if (value === true || value === false) return value
  if (typeof value === 'string') {
    const word = value.trim().toLowerCase()
    if (TRUE_WORDS.has(word)) return true
    if (FALSE_WORDS.has(word)) return false
  }
  return undefined
}

/**
 * Resolve the invocation policy the way the official provider does: both
 * surfaces default to permitted, camel-case spellings and non-booleans fail
 * closed and drop the skill.
 * @param {Record<string, unknown>} data - frontmatter mapping.
 * @returns {{ valid: boolean, reason?: string, modelInvocable?: boolean, userInvocable?: boolean }}
 */
export function readInvocation(data) {
  if ('disableModelInvocation' in data || 'userInvocable' in data) {
    return { valid: false, reason: 'camel-case-invocation-key' }
  }
  let modelInvocable = true
  let userInvocable = true
  if ('disable-model-invocation' in data) {
    const flag = readFlag(data['disable-model-invocation'])
    if (flag === undefined) return { valid: false, reason: 'invalid-disable-model-invocation' }
    modelInvocable = !flag
  }
  if ('user-invocable' in data) {
    const flag = readFlag(data['user-invocable'])
    if (flag === undefined) return { valid: false, reason: 'invalid-user-invocable' }
    userInvocable = flag
  }
  return { valid: true, modelInvocable, userInvocable }
}

/* ------------------------------------------------------------------ *
 * Roots
 * ------------------------------------------------------------------ */

/**
 * Nearest ancestor of cwd containing .git, or cwd itself.
 * @param {string} cwd - starting directory.
 * @returns {Promise<string>} the project root.
 */
export async function findProjectRoot(cwd) {
  let current = resolve(cwd)
  for (;;) {
    try {
      await stat(join(current, '.git'))
      return current
    } catch { /* keep walking */ }
    const parent = dirname(current)
    if (parent === current) return resolve(cwd)
    current = parent
  }
}

/**
 * The skill roots this catalog scans, in provider rank order.
 * @param {{ projectRoot: string, env?: Record<string, string | undefined>, home?: string, customDirs?: string[] }} options - lookup inputs.
 * @returns {{ id: string, kind: string, origin: string, scope: string, rank: number, root: string }[]} the rows.
 */
export function resolveRoots({ projectRoot, env = process.env, home = homedir(), customDirs = [] }) {
  const dshHome = pickDir(env.DSH_HOME, join(home, '.dsh'))
  const agentsHome = pickDir(env.DSH_AGENTS_HOME, join(home, '.agents'))
  const rows = [
    { id: 'project-dsh', kind: 'project-dsh', origin: 'dsh', scope: 'project', rank: RANKS['project-dsh'], root: join(projectRoot, '.dsh', 'skills') },
    { id: 'project-agents', kind: 'project-agents', origin: 'shared', scope: 'project', rank: RANKS['project-agents'], root: join(projectRoot, '.agents', 'skills') },
  ]
  const bundled = pickDir(env.DSH_BUNDLED_SKILL_DIR, undefined)
  const custom = [...(bundled === undefined ? [] : [bundled]), ...customDirs]
  custom.forEach((dir, index) => {
    rows.push({ id: 'custom-' + index, kind: 'custom', origin: 'custom', scope: 'custom', rank: RANKS.custom, root: resolve(dir) })
  })
  rows.push({ id: 'user-dsh', kind: 'user-dsh', origin: 'dsh', scope: 'user', rank: RANKS['user-dsh'], root: join(dshHome, 'skills') })
  rows.push({ id: 'user-agents', kind: 'user-agents', origin: 'shared', scope: 'user', rank: RANKS['user-agents'], root: join(agentsHome, 'skills') })
  return rows
}

/**
 * Prefer a non-empty configured directory over the fallback.
 * @param {string | undefined} value - configured value.
 * @param {string | undefined} fallback - default value.
 * @returns {string | undefined} the resolved directory.
 */
function pickDir(value, fallback) {
  return typeof value === 'string' && value.trim() !== '' ? resolve(value.trim()) : fallback
}

/* ------------------------------------------------------------------ *
 * Scanning
 * ------------------------------------------------------------------ */

/**
 * Scan one root, one level deep: <root>/<name>/SKILL.md and <root>/<name>.md.
 * @param {{ id: string, origin: string, scope: string, rank: number, root: string }} row - the root row.
 * @returns {Promise<{ exists: boolean, readable: boolean, error?: string, skills: object[] }>} the scan.
 */
export async function scanRoot(row) {
  let entries
  try {
    entries = await readdir(row.root, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return { exists: false, readable: true, skills: [] }
    return { exists: true, readable: false, error: String(error?.code ?? error), skills: [] }
  }
  const skills = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const entryPath = join(row.root, entry.name)
    const symlink = entry.isSymbolicLink()
    let isDir = entry.isDirectory()
    let isFile = entry.isFile()
    if (symlink) {
      try {
        const target = await stat(entryPath)
        isDir = target.isDirectory()
        isFile = target.isFile()
      } catch { continue }
    }
    let file
    let format
    let slug
    if (isDir) { file = join(entryPath, 'SKILL.md'); format = 'bundle'; slug = entry.name }
    else if (isFile && entry.name.toLowerCase().endsWith('.md')) { file = entryPath; format = 'flat'; slug = entry.name.slice(0, -3) }
    else continue
    let info
    try {
      info = await stat(file)
      if (!info.isFile()) continue
    } catch { continue }
    const record = { row, slug, file, format, symlink, info }
    skills.push(info.size > MAX_SKILL_BYTES
      ? invalidSkill(record, 'too-large')
      : await readSkill(record))
  }
  skills.sort((a, b) => a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug))
  return { exists: true, readable: true, skills }
}

/**
 * Read and validate one skill file into a catalog record.
 * @param {{ row: object, slug: string, file: string, format: string, symlink: boolean, info: object }} record - scan record.
 * @returns {Promise<object>} the skill row.
 */
async function readSkill(record) {
  let text
  try {
    text = await readFile(record.file, 'utf8')
  } catch (error) {
    return invalidSkill(record, 'unreadable:' + String(error?.code ?? 'error'))
  }
  const { data } = parseFrontmatter(text)
  const declared = typeof data.name === 'string' ? data.name.trim() : ''
  const description = typeof data.description === 'string' ? data.description.trim() : ''
  const whenToUse = typeof data.whenToUse === 'string' ? data.whenToUse.trim() : ''
  if (declared === '') return invalidSkill(record, 'missing-name')
  if (!NAME_PATTERN.test(declared)) return invalidSkill(record, 'name-not-kebab-case')
  if (description === '') return invalidSkill(record, 'missing-description', declared)
  const invocation = readInvocation(data)
  if (!invocation.valid) return invalidSkill(record, invocation.reason, declared)
  return {
    ...baseSkill(record, declared),
    description,
    whenToUse,
    modelInvocable: invocation.modelInvocable,
    userInvocable: invocation.userInvocable,
    valid: true,
    reason: null,
  }
}

/**
 * A listed-but-unloadable skill: the GUI shows why instead of hiding it.
 * @param {object} record - scan record.
 * @param {string} reason - machine-readable reason code.
 * @param {string} [declared] - frontmatter name when it was already read.
 * @returns {object} the skill row.
 */
function invalidSkill(record, reason, declared) {
  return {
    ...baseSkill(record, declared ?? record.slug),
    description: '',
    whenToUse: '',
    modelInvocable: false,
    userInvocable: false,
    valid: false,
    reason,
  }
}

/**
 * Fields every skill row carries regardless of validity.
 * @param {object} record - scan record.
 * @param {string} skillName - resolved skill name.
 * @returns {object} the shared fields.
 */
function baseSkill(record, skillName) {
  return {
    id: record.row.id + ':' + record.slug,
    name: skillName,
    slug: record.slug,
    source: record.row.id,
    origin: record.row.origin,
    scope: record.row.scope,
    rank: record.row.rank,
    root: record.row.root,
    path: record.file,
    format: record.format,
    symlink: record.symlink,
    bytes: record.info.size,
    updatedAt: Math.round(record.info.mtimeMs),
    provider: null,
    effective: false,
    shadowedBy: null,
    loaded: null,
  }
}

/* ------------------------------------------------------------------ *
 * Catalog
 * ------------------------------------------------------------------ */

/**
 * Build the grouped catalog for one workspace.
 * @param {{ cwd?: string, env?: object, home?: string, customDirs?: string[], registry?: { skills: object[], complete?: boolean } | null }} options - lookup inputs.
 * @returns {Promise<object>} the catalog payload served by the list route.
 */
export async function collectCatalog({
  cwd = process.cwd(),
  env = process.env,
  home = homedir(),
  customDirs = [],
  registry = null,
  includeProject = true,
} = {}) {
  const projectRoot = await findProjectRoot(cwd)
  const rows = resolveRoots({ projectRoot, env, home, customDirs }).filter(row => includeProject || row.scope !== 'project')
  const groups = []
  for (const row of rows) {
    const scan = await scanRoot(row)
    groups.push({
      id: row.id,
      kind: row.kind,
      origin: row.origin,
      scope: row.scope,
      rank: row.rank,
      root: row.root,
      label: basename(dirname(row.root)) + '/' + basename(row.root),
      exists: scan.exists,
      readable: scan.readable,
      error: scan.error ?? null,
      skills: scan.skills,
    })
  }

  // The registry is consulted only to cross-check what the host really loaded.
  // Registry-only names are deliberately NOT surfaced as their own category:
  // they have no file to open, preview or toggle, so a row for them would be a
  // dead end. `loaded` below carries the useful part of that signal.
  const registryNames = new Set()
  for (const item of registry?.skills ?? []) {
    if (typeof item?.name === 'string' && item.name !== '') registryNames.add(item.name)
  }

  // Duplicate names resolve by rank, then by root order — the same order the
  // provider uses — so the GUI can mark who actually wins the name.
  const ordered = groups
    .flatMap((group, index) => group.skills.map((skill) => ({ skill, index })))
    .filter((entry) => entry.skill.valid)
    .sort((a, b) => a.skill.rank - b.skill.rank || a.index - b.index || a.skill.name.localeCompare(b.skill.name))
  const winners = new Map()
  for (const entry of ordered) {
    const current = winners.get(entry.skill.name)
    if (current === undefined) {
      winners.set(entry.skill.name, entry.skill)
      entry.skill.effective = true
    } else {
      entry.skill.shadowedBy = current.source
    }
  }
  if (registry !== null) {
    for (const group of groups) {
      for (const skill of group.skills) {
        skill.loaded = skill.valid && skill.effective && registryNames.has(skill.name)
      }
    }
  }

  for (const group of groups) {
    group.counts = {
      total: group.skills.length,
      effective: group.skills.filter((skill) => skill.effective).length,
      shadowed: group.skills.filter((skill) => skill.shadowedBy !== null).length,
      invalid: group.skills.filter((skill) => !skill.valid).length,
    }
  }

  const all = groups.flatMap((group) => group.skills)
  return {
    cwd: resolve(cwd),
    projectRoot,
    groups,
    totals: {
      skills: all.length,
      effective: all.filter((skill) => skill.effective).length,
      shadowed: all.filter((skill) => skill.shadowedBy !== null).length,
      invalid: all.filter((skill) => !skill.valid).length,
      sources: groups.filter((group) => group.counts.total > 0).length,
    },
    registry: { available: registry !== null, complete: registry?.complete ?? null },
  }
}

/**
 * Resolve a browser identity claim (source id + skill name) to one scanned
 * skill. The browser never supplies a path: the named root is re-scanned and
 * the name is matched inside it, so a stale or crafted claim cannot escape the
 * configured skill roots.
 * @param {{ source: string, name: string, cwd?: string, env?: object, home?: string, customDirs?: string[] }} options - the identity claim.
 * @returns {Promise<{ ok: boolean, error?: string, skill?: object, row?: object }>} the resolved skill.
 */
export async function resolveSkillClaim({ source, name: skillName, cwd = process.cwd(), env = process.env, home = homedir(), customDirs = [] }) {
  if (typeof source !== 'string' || source === '') return { ok: false, error: 'missing-source' }
  if (typeof skillName !== 'string' || skillName === '' || /[/\\]/.test(skillName) || skillName.includes('..')) {
    return { ok: false, error: 'invalid-name' }
  }
  const projectRoot = await findProjectRoot(cwd)
  const row = resolveRoots({ projectRoot, env, home, customDirs }).find((candidate) => candidate.id === source)
  if (row === undefined) return { ok: false, error: 'unknown-source' }
  const scan = await scanRoot(row)
  const skill = scan.skills.find((candidate) => candidate.name === skillName || candidate.slug === skillName)
  if (skill === undefined) return { ok: false, error: 'skill-not-found' }
  return { ok: true, skill, row }
}

/**
 * Load one skill body for the preview pane.
 * @param {{ source: string, name: string, cwd?: string, env?: object, home?: string, customDirs?: string[] }} options - the identity claim from the browser.
 * @returns {Promise<{ ok: boolean, error?: string, skill?: object, content?: string, truncated?: boolean }>} the detail payload.
 */
export async function loadSkillDetail(options) {
  const claim = await resolveSkillClaim(options)
  if (!claim.ok) return claim
  const { skill } = claim
  let text
  try {
    text = await readFile(skill.path, 'utf8')
  } catch (error) {
    return { ok: false, error: 'unreadable:' + String(error?.code ?? 'error') }
  }
  const truncated = Buffer.byteLength(text, 'utf8') > MAX_PREVIEW_BYTES
  return {
    ok: true,
    skill,
    content: truncated ? Buffer.from(text, 'utf8').subarray(0, MAX_PREVIEW_BYTES).toString('utf8') : text,
    truncated,
  }
}
