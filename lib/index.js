/**
 * dsh-skill-manager — host half.
 *
 * A skill catalog for the web GUI. It scans exactly the local roots the official
 * provider (@deepseek-ai/dsh-skill-filesystem) discovers, keeps that provider's
 * rank order, and labels every root with its ORIGIN so the browser half can
 * preview skills by source:
 *
 *   shared  — machine-wide skills shared with other agents (.agents/skills)
 *   dsh     — DSH-only skills ($DSH_HOME/skills, <project>/.dsh/skills)
 *   custom  — extra roots the deployment configured
 *
 * Reads never accept a filesystem path from the browser: a request names a
 * source id plus a skill name, and the answer comes from a fresh scan of that
 * one root.
 *
 * The one write is the model-invocation switch, which sets or clears the
 * documented `disable-model-invocation` frontmatter key. That key is what
 * dsh-tool-skill filters the model-facing catalog on, so the switch decides
 * whether the agent may load the skill at all. Nothing else in a SKILL.md is
 * rewritten: the key line is edited in place and the file is replaced
 * atomically, so a shared .agents/skills file keeps a minimal diff.
 *
 * The second dimension — named GROUPS over that catalog, each with its own
 * per-skill switches — lives in ./groups.js. This file owns the routes: it
 * hands the group store the catalog it needs, and is the only place where a
 * group's projection becomes a file write.
 */
import { readdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, join, isAbsolute, resolve, dirname } from 'node:path'
import {
  DEFAULT_GROUP_ID, applyGroup, findGroup, groupsPayload, mutateStore,
  planApply, readStore, seedFromDisk, storeFile, writeStore,
} from './groups.js'

/** Cordis entry id/name used by the bundle patch. */
export const name = 'skill-manager'

/** Host services this plugin waits for. ctx.skills is read opportunistically. */
export const inject = ['webServer']

/** Route family owned by this plugin (mirrored by lib/client.js). */
export const ROUTES = {
  toggle: '/api/skill-manager/toggle',
  list: '/api/skill-manager/list',
  detail: '/api/skill-manager/detail',
  health: '/api/skill-manager/health',
  groups: '/api/skill-manager/groups',
  groupsMutate: '/api/skill-manager/groups/mutate',
}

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
const MAX_SKILL_BYTES = 1024 * 1024

/** Largest body returned to the preview pane; the rest is truncated. */
const MAX_PREVIEW_BYTES = 256 * 1024

/** Largest switch request body accepted. */
const MAX_BODY_BYTES = 8 * 1024

/** Largest group request body accepted: a membership edit carries a list. */
const MAX_GROUP_BODY_BYTES = 256 * 1024

/** Skill names are kebab-case, same as the official provider. */
const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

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
} = {}) {
  const projectRoot = await findProjectRoot(cwd)
  const rows = resolveRoots({ projectRoot, env, home, customDirs })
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

/* ------------------------------------------------------------------ *
 * Model-invocation switch
 * ------------------------------------------------------------------ */

/**
 * Set or clear one top-level frontmatter flag, touching nothing else.
 *
 * The edit is line-based on purpose: re-serializing parsed YAML would reformat
 * comments, quoting and block scalars in a file the user may share with other
 * agents. Only a top-level key is considered a match — keys nested under a
 * mapping or inside a block scalar are indented, and this scan tracks block
 * scalars so their contents can never be mistaken for a key.
 * @param {string} text - the whole SKILL.md.
 * @param {string} key - the frontmatter key.
 * @param {boolean | null} value - the boolean to write, or null to remove the key.
 * @returns {{ ok: boolean, error?: string, text?: string, changed?: boolean }} the rewrite.
 */
export function setFrontmatterFlag(text, key, value) {
  if (typeof text !== 'string') return { ok: false, error: 'unreadable' }
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const body = bom === '' ? text : text.slice(1)
  const newline = body.includes('\r\n') ? '\r\n' : '\n'
  const lines = body.split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return { ok: false, error: 'no-frontmatter' }
  let end = -1
  for (let index = 1; index < lines.length; index += 1) {
    const trimmed = lines[index].trim()
    if (trimmed === '---' || trimmed === '...') { end = index; break }
  }
  if (end === -1) return { ok: false, error: 'unterminated-frontmatter' }

  let keyLine = -1
  let blockScalarIndent = -1
  for (let index = 1; index < end; index += 1) {
    const line = lines[index]
    if (blockScalarIndent >= 0) {
      const indent = line.length - line.trimStart().length
      if (line.trim() !== '' && indent <= blockScalarIndent) blockScalarIndent = -1
      else continue
    }
    const match = /^([A-Za-z0-9_.-]+)[ \t]*:(.*)$/.exec(line)
    if (match === null) continue
    if (match[1] === key) { keyLine = index; break }
    if (/^[ \t]*[|>][-+]?[ \t]*$/.test(match[2])) blockScalarIndent = 0
  }

  if (value === null) {
    if (keyLine === -1) return { ok: true, text, changed: false }
    lines.splice(keyLine, 1)
    return { ok: true, text: bom + lines.join(newline), changed: true }
  }
  const replacement = key + ': ' + String(value)
  if (keyLine === -1) lines.splice(end, 0, replacement)
  else if (lines[keyLine] === replacement) return { ok: true, text, changed: false }
  else lines[keyLine] = replacement
  return { ok: true, text: bom + lines.join(newline), changed: true }
}

/**
 * Turn the agent's access to one skill on or off.
 *
 * `disable-model-invocation` is the documented key dsh-tool-skill filters its
 * model-facing catalog on, so clearing or setting it is what actually decides
 * whether the agent may load the skill. Enabling removes the key rather than
 * writing `false`, because absent means invocable: a skill that was never
 * disabled keeps a byte-identical file.
 * @param {{ source: string, name: string, enabled: boolean, cwd?: string, env?: object, home?: string, customDirs?: string[] }} options - the request.
 * @returns {Promise<{ ok: boolean, error?: string, changed?: boolean, skill?: object }>} the result.
 */
export async function setModelInvocation({ source, name: skillName, enabled, cwd = process.cwd(), env = process.env, home = homedir(), customDirs = [] }) {
  if (typeof enabled !== 'boolean') return { ok: false, error: 'invalid-enabled' }
  const claim = await resolveSkillClaim({ source, name: skillName, cwd, env, home, customDirs })
  if (!claim.ok) return claim
  const { skill } = claim
  // A file this plugin could not parse is not a file it should rewrite.
  if (!skill.valid) return { ok: false, error: 'invalid-skill:' + String(skill.reason ?? 'unknown') }

  // Always write through to the real file: a bundle or file skill reached by
  // symlink must keep its link, not be replaced by a regular file.
  let target
  try {
    target = await realpath(skill.path)
  } catch (error) {
    return { ok: false, error: 'unreadable:' + String(error?.code ?? 'error') }
  }
  let text
  let info
  try {
    info = await stat(target)
    if (info.size > MAX_SKILL_BYTES) return { ok: false, error: 'too-large' }
    text = await readFile(target, 'utf8')
  } catch (error) {
    return { ok: false, error: 'unreadable:' + String(error?.code ?? 'error') }
  }

  const rewrite = setFrontmatterFlag(text, 'disable-model-invocation', enabled ? null : true)
  if (!rewrite.ok) return rewrite
  if (rewrite.changed) {
    const temporary = join(dirname(target), '.' + basename(target) + '.' + randomBytes(6).toString('hex') + '.tmp')
    try {
      await writeFile(temporary, rewrite.text, { encoding: 'utf8', mode: info.mode & 0o777 })
      await rename(temporary, target)
    } catch (error) {
      try {
        await unlink(temporary)
      } catch {
        // The temp file never existed, or is already gone.
      }
      return { ok: false, error: 'write-failed:' + String(error?.code ?? 'error') }
    }
  }

  // Re-scan so the browser renders the state on disk, never an assumption.
  const after = await resolveSkillClaim({ source, name: skillName, cwd, env, home, customDirs })
  return { ok: true, changed: rewrite.changed, skill: after.ok ? after.skill : skill }
}

/* ------------------------------------------------------------------ *
 * Groups
 * ------------------------------------------------------------------ */

/**
 * Read the catalog and the group store together, seeding a first-run store from
 * what the files already say so opening the panel changes nothing on disk.
 * @param {{ cwd?: string, env?: object, home?: string, customDirs?: string[] }} [options] - lookup inputs.
 * @returns {Promise<{ catalog: object, store: object, file: string }>} both halves.
 */
export async function loadGroupState({ cwd = process.cwd(), env = process.env, home = homedir(), customDirs = [] } = {}) {
  const catalog = await collectCatalog({ cwd, env, home, customDirs })
  const { store, fresh, file } = await readStore({ env, home })
  if (!fresh) return { catalog, store, file }
  const seeded = seedFromDisk(store, catalog)
  await writeStore(seeded, { env, home })
  return { catalog, store: seeded, file }
}

/**
 * The groups payload the browser reads, plus what the ACTIVE group would still
 * change on disk (drift, e.g. after a skill was edited by hand).
 * @param {{ cwd?: string, env?: object, home?: string, customDirs?: string[] }} [options] - lookup inputs.
 * @returns {Promise<object>} the payload.
 */
export async function readGroupView(options = {}) {
  const { catalog, store, file } = await loadGroupState(options)
  const active = findGroup(store, store.activeGroupId) ?? findGroup(store, DEFAULT_GROUP_ID)
  return { ...groupsPayload(store, catalog, file), pending: planApply(active, catalog) }
}

/**
 * Run one group mutation: update the store, persist it, and — only when the
 * ACTIVE group changed meaning — project it onto the skill files.
 *
 * Projection is the single point where a group becomes reality: a member that
 * is switched on keeps (or regains) its model invocation, and everything the
 * active group does not enable is disabled. A switch inside any other group is
 * remembered and nothing else, which is what keeps the groups independent.
 * @param {object} request - the browser request.
 * @param {{ cwd?: string, env?: object, home?: string, customDirs?: string[] }} [options] - lookup inputs.
 * @returns {Promise<object>} the outcome plus the refreshed payload.
 */
export async function runGroupAction(request, { cwd = process.cwd(), env = process.env, home = homedir(), customDirs = [] } = {}) {
  const where = { cwd, env, home, customDirs }
  const { catalog, store } = await loadGroupState(where)
  const result = mutateStore(store, request)
  if (!result.ok) return result
  const written = await writeStore(result.store, { env, home })
  if (!written.ok) return { ok: false, error: written.error }

  let applied = null
  if (result.applies) {
    const active = findGroup(result.store, result.store.activeGroupId) ?? findGroup(result.store, DEFAULT_GROUP_ID)
    applied = await applyGroup({ group: active, catalog, setInvocation: setModelInvocation, where })
  }
  // Re-scan: the payload must describe the files as they are now, not as the
  // projection hoped they would be.
  const after = await collectCatalog(where)
  const active = findGroup(result.store, result.store.activeGroupId) ?? findGroup(result.store, DEFAULT_GROUP_ID)
  return {
    ok: true,
    groupId: result.groupId,
    applied,
    ...groupsPayload(result.store, after, storeFile({ env, home })),
    pending: planApply(active, after),
  }
}

/* ------------------------------------------------------------------ *
 * HTTP
 * ------------------------------------------------------------------ */

/**
 * Write one JSON response.
 * @param {object} res - node response.
 * @param {number} status - status code.
 * @param {unknown} value - JSON body.
 * @returns {void}
 */
function json(res, status, value) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(value))
}

/**
 * Whether an address is loopback.
 * @param {unknown} address - socket address or host name.
 * @returns {boolean} true when loopback.
 */
export function isLoopbackAddress(address) {
  if (typeof address !== 'string') return false
  const value = address.toLowerCase()
  if (value === '::1' || value === 'localhost') return true
  const ipv4 = value.startsWith('::ffff:') ? value.slice(7) : value
  const parts = ipv4.split('.')
  return parts.length === 4 && parts[0] === '127'
    && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

/**
 * Host header without its port or brackets.
 * @param {unknown} value - the Host header.
 * @returns {string | null} the host name.
 */
function hostNameOf(value) {
  if (typeof value !== 'string') return null
  const host = value.trim().toLowerCase()
  if (host.startsWith('[')) {
    const close = host.indexOf(']')
    return close <= 1 ? null : host.slice(1, close)
  }
  const first = host.indexOf(':')
  const last = host.lastIndexOf(':')
  if (first !== last) return host
  return last === -1 ? host : host.slice(0, last)
}

/**
 * Reject anything but a same-machine request using the method this route
 * accepts. Skill files are local user content, and the switch route rewrites
 * them, so a LAN client must not reach either through this port.
 * @param {object} req - node request.
 * @param {object} res - node response.
 * @param {string} method - the one method this route allows.
 * @returns {boolean} true when the request was already answered.
 */
export function rejectForeignCaller(req, res, method = 'GET') {
  if (req.method !== method) {
    json(res, 405, { ok: false, error: 'method-not-allowed' })
    return true
  }
  const peer = req.socket?.remoteAddress
  const host = hostNameOf(req.headers?.host)
  if (isLoopbackAddress(peer) && isLoopbackAddress(host)) return false
  json(res, 403, { ok: false, error: 'forbidden:loopback-only' })
  return true
}

/**
 * Look up the optional skills service without tripping Cordis's inject fence.
 *
 * Cordis's context proxy throws `cannot get property "skills" without inject`
 * for any service the plugin did not declare, and `skills` is deliberately NOT
 * declared: every entry of `inject` is required in this Cordis, so declaring it
 * would keep the whole plugin — routes included — unloaded wherever no skill
 * registry is mounted. `ctx.get(name)` is a core reflect mixin that needs no
 * inject and answers `undefined` instead of throwing (and only for an ACTIVE
 * provider), which is exactly the optional-dependency probe this plugin wants.
 * @param {object} ctx - cordis context, or a plain test double.
 * @returns {object | undefined} the skills service, when one is active.
 */
export function readSkillsService(ctx) {
  if (ctx === null || ctx === undefined) return undefined
  if (typeof ctx.get === 'function') {
    try {
      return ctx.get('skills')
    } catch {
      return undefined
    }
  }
  try {
    return ctx.skills
  } catch {
    return undefined
  }
}

/**
 * Read the registry view, when a skills service is mounted beside this plugin.
 * @param {object} ctx - cordis context.
 * @param {string} cwd - workspace directory.
 * @returns {Promise<{ skills: object[], complete: boolean | null } | null>} the registry view.
 */
export async function readRegistry(ctx, cwd) {
  const skills = readSkillsService(ctx)
  if (typeof skills?.snapshot !== 'function' && typeof skills?.list !== 'function') return null
  try {
    const observation = typeof skills.snapshot === 'function'
      ? await skills.snapshot({ cwd })
      : { skills: await skills.list({ cwd }), complete: null }
    const rows = (observation?.skills ?? []).map((summary) => ({
      name: summary?.name,
      description: summary?.description,
      whenToUse: summary?.whenToUse,
      provider: summary?.provider,
      modelInvocable: summary?.invocation?.modelInvocable !== false,
      userInvocable: summary?.invocation?.userInvocable !== false,
    }))
    return { skills: rows, complete: observation?.complete ?? null }
  } catch {
    return null
  }
}

/**
 * The workspace a request asks about: an explicit absolute cwd, else the host's.
 * @param {URL} url - parsed request url.
 * @returns {string} the directory.
 */
function requestedCwd(url) {
  const value = url.searchParams.get('cwd')
  return typeof value === 'string' && value !== '' && isAbsolute(value) ? value : process.cwd()
}

/**
 * Read a small JSON request body.
 * @param {object} req - node request.
 * @param {number} [limit] - largest accepted body in bytes.
 * @returns {Promise<{ ok: boolean, error?: string, value?: object }>} the parsed body.
 */
function readJsonBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve) => {
    const chunks = []
    let bytes = 0
    let settled = false
    /**
     * Answer once.
     * @param {object} result - the outcome.
     * @returns {void}
     */
    const finish = (result) => {
      if (settled) return
      settled = true
      resolve(result)
    }
    req.on('data', (chunk) => {
      bytes += chunk.length
      if (bytes > limit) {
        finish({ ok: false, error: 'body-too-large' })
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
          finish({ ok: false, error: 'invalid-body' })
          return
        }
        finish({ ok: true, value })
      } catch {
        finish({ ok: false, error: 'invalid-body' })
      }
    })
    req.on('error', () => { finish({ ok: false, error: 'invalid-body' }) })
  })
}

/**
 * Mount the catalog routes and the model-invocation switch.
 * @param {object} ctx - cordis context with ctx.webServer.
 * @returns {void}
 */
export function apply(ctx) {
  ctx.webServer.register({
    path: ROUTES.health,
    handler: (req, res) => {
      if (rejectForeignCaller(req, res)) return
      json(res, 200, { ok: true, plugin: 'dsh-skill-manager', routes: ROUTES })
    },
  })

  ctx.webServer.register({
    path: ROUTES.list,
    handler: async (req, res) => {
      if (rejectForeignCaller(req, res)) return
      const url = new URL(req.url, 'http://localhost')
      const cwd = requestedCwd(url)
      try {
        const registry = await readRegistry(ctx, cwd)
        json(res, 200, { ok: true, ...await collectCatalog({ cwd, registry }) })
      } catch (error) {
        json(res, 500, { ok: false, error: String(error?.message ?? error) })
      }
    },
  })

  ctx.webServer.register({
    path: ROUTES.detail,
    handler: async (req, res) => {
      if (rejectForeignCaller(req, res)) return
      const url = new URL(req.url, 'http://localhost')
      try {
        const detail = await loadSkillDetail({
          source: url.searchParams.get('source') ?? '',
          name: url.searchParams.get('name') ?? '',
          cwd: requestedCwd(url),
        })
        json(res, detail.ok ? 200 : 404, detail)
      } catch (error) {
        json(res, 500, { ok: false, error: String(error?.message ?? error) })
      }
    },
  })

  // The one write: flip whether the agent may load this skill.
  ctx.webServer.register({
    path: ROUTES.toggle,
    handler: async (req, res) => {
      if (rejectForeignCaller(req, res, 'POST')) return
      const body = await readJsonBody(req)
      if (!body.ok) {
        json(res, 400, body)
        return
      }
      try {
        const url = new URL(req.url, 'http://localhost')
        const result = await setModelInvocation({
          source: typeof body.value.source === 'string' ? body.value.source : '',
          name: typeof body.value.name === 'string' ? body.value.name : '',
          enabled: body.value.enabled,
          cwd: typeof body.value.cwd === 'string' && isAbsolute(body.value.cwd) ? body.value.cwd : requestedCwd(url),
        })
        json(res, result.ok ? 200 : 400, result)
      } catch (error) {
        json(res, 500, { ok: false, error: String(error?.message ?? error) })
      }
    },
  })

  // Dimension two: named groups over the catalog.
  ctx.webServer.register({
    path: ROUTES.groups,
    handler: async (req, res) => {
      if (rejectForeignCaller(req, res)) return
      const url = new URL(req.url, 'http://localhost')
      try {
        json(res, 200, { ok: true, ...await readGroupView({ cwd: requestedCwd(url) }) })
      } catch (error) {
        json(res, 500, { ok: false, error: String(error?.message ?? error) })
      }
    },
  })

  // The group write: create/rename/delete a group, move skills in or out, flip
  // one skill inside one group, or make a group the active one.
  ctx.webServer.register({
    path: ROUTES.groupsMutate,
    handler: async (req, res) => {
      if (rejectForeignCaller(req, res, 'POST')) return
      const body = await readJsonBody(req, MAX_GROUP_BODY_BYTES)
      if (!body.ok) {
        json(res, 400, body)
        return
      }
      try {
        const url = new URL(req.url, 'http://localhost')
        const result = await runGroupAction(body.value, {
          cwd: typeof body.value.cwd === 'string' && isAbsolute(body.value.cwd) ? body.value.cwd : requestedCwd(url),
        })
        json(res, result.ok ? 200 : 400, result)
      } catch (error) {
        json(res, 500, { ok: false, error: String(error?.message ?? error) })
      }
    },
  })
}
