/** Pure group models shared by session configurations; reads the legacy template once per session. */
import { readFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/** Id of the built-in group that always covers the whole catalog. */
export const DEFAULT_GROUP_ID = 'default'

/** On-disk shape version of the store file. */
export const STORE_VERSION = 1

/** Bounds every store field is clamped to before it is persisted. */
export const LIMITS = {
  groups: 64,
  name: 60,
  description: 240,
  members: 4000,
  ref: 240,
}

/** A skill reference is "<source id>::<skill name>" — never a filesystem path. */
const REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*::[A-Za-z0-9][A-Za-z0-9._-]*$/

/* ------------------------------------------------------------------ *
 * References
 * ------------------------------------------------------------------ */

/**
 * Build the reference for one source id plus skill name.
 * @param {string} source - source (root) id.
 * @param {string} name - skill name.
 * @returns {string} the reference.
 */
export function makeRef(source, name) {
  return String(source) + '::' + String(name)
}

/**
 * The reference of one catalog skill row.
 * @param {{ source: string, name: string }} skill - catalog skill row.
 * @returns {string} the reference.
 */
export function skillRef(skill) {
  return makeRef(skill?.source, skill?.name)
}

/**
 * Split a reference back into its source id and skill name.
 * @param {unknown} ref - the reference.
 * @returns {{ source: string, name: string } | null} the parts, or null when malformed.
 */
export function parseRef(ref) {
  if (typeof ref !== 'string' || ref.length > LIMITS.ref || !REF_PATTERN.test(ref)) return null
  const cut = ref.indexOf('::')
  return { source: ref.slice(0, cut), name: ref.slice(cut + 2) }
}

/**
 * Keep only well-formed, unique references, in first-seen order.
 * @param {unknown} list - candidate references.
 * @returns {string[]} the accepted references.
 */
export function sanitizeRefs(list) {
  const out = []
  const seen = new Set()
  for (const item of Array.isArray(list) ? list : []) {
    if (parseRef(item) === null || seen.has(item)) continue
    seen.add(item)
    out.push(item)
    if (out.length >= LIMITS.members) break
  }
  return out
}

/* ------------------------------------------------------------------ *
 * Store file
 * ------------------------------------------------------------------ */

/**
 * Directory holding this plugin's state.
 * @param {{ env?: object, home?: string }} options - lookup inputs.
 * @returns {string} the directory.
 */
export function storeDirectory({ env = process.env, home = homedir() } = {}) {
  const configured = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? resolve(env.DSH_HOME.trim())
    : join(home, '.dsh')
  return join(configured, 'skill-manager')
}

/**
 * Path of the store file.
 * @param {{ env?: object, home?: string }} [options] - lookup inputs.
 * @returns {string} the file path.
 */
export function storeFile(options) {
  return join(storeDirectory(options), 'groups.json')
}

/**
 * Trim one short text field.
 * @param {unknown} value - raw value.
 * @param {number} max - maximum length.
 * @returns {string} the clamped text.
 */
function text(value, max) {
  return typeof value === 'string' ? value.replace(/[\r\n\t]/g, ' ').trim().slice(0, max) : ''
}

/**
 * The built-in group row.
 * @param {number} now - epoch milliseconds.
 * @param {object} [existing] - a stored copy to preserve switches from.
 * @returns {object} the group.
 */
function builtinGroup(now, existing) {
  return {
    id: DEFAULT_GROUP_ID,
    name: DEFAULT_GROUP_ID,
    description: text(existing?.description, LIMITS.description),
    builtin: true,
    // null means "every skill in the catalog", resolved at read time so a newly
    // installed skill is a member the moment it exists.
    members: null,
    disabled: sanitizeRefs(existing?.disabled),
    createdAt: Number.isFinite(existing?.createdAt) ? existing.createdAt : now,
    updatedAt: Number.isFinite(existing?.updatedAt) ? existing.updatedAt : now,
  }
}

/**
 * A fresh store: the built-in group alone, active.
 * @param {number} [now] - epoch milliseconds.
 * @returns {object} the store.
 */
export function emptyStore(now = Date.now()) {
  return { version: STORE_VERSION, activeGroupId: DEFAULT_GROUP_ID, groups: [builtinGroup(now)] }
}

/**
 * Coerce anything read from disk (or sent by the browser) into a valid store.
 * Unusable rows are dropped rather than trusted; the built-in group is always
 * present and always first.
 * @param {unknown} raw - the parsed file.
 * @param {number} [now] - epoch milliseconds.
 * @returns {object} the normalized store.
 */
export function normalizeStore(raw, now = Date.now()) {
  const source = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const rows = Array.isArray(source.groups) ? source.groups : []
  const seen = new Set([DEFAULT_GROUP_ID])
  const groups = [builtinGroup(now, rows.find((row) => row?.id === DEFAULT_GROUP_ID))]
  for (const row of rows) {
    if (groups.length >= LIMITS.groups) break
    if (row === null || typeof row !== 'object') continue
    const id = text(row.id, 40)
    if (id === '' || seen.has(id) || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) continue
    seen.add(id)
    const name = text(row.name, LIMITS.name)
    groups.push({
      id,
      name: name === '' ? id : name,
      description: text(row.description, LIMITS.description),
      builtin: false,
      members: sanitizeRefs(row.members),
      disabled: sanitizeRefs(row.disabled),
      createdAt: Number.isFinite(row.createdAt) ? row.createdAt : now,
      updatedAt: Number.isFinite(row.updatedAt) ? row.updatedAt : now,
    })
  }
  const activeGroupId = groups.some((group) => group.id === source.activeGroupId)
    ? source.activeGroupId
    : DEFAULT_GROUP_ID
  return { version: STORE_VERSION, activeGroupId, groups }
}

/**
 * Read the store, or a fresh one when no readable file exists yet.
 * @param {{ env?: object, home?: string }} [options] - lookup inputs.
 * @returns {Promise<{ store: object, fresh: boolean, file: string }>} the store.
 */
export async function readStore(options = {}) {
  const file = storeFile(options)
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'))
    return { store: normalizeStore(parsed), fresh: false, file }
  } catch {
    // A missing, unreadable or corrupt file is not worth failing the panel over:
    // the built-in group alone is a valid, non-destructive starting point.
    return { store: emptyStore(), fresh: true, file }
  }
}

/* ------------------------------------------------------------------ *
 * Catalog projection
 * ------------------------------------------------------------------ */

/**
 * Every skill row of a catalog payload, in one flat list.
 * @param {object} catalog - collectCatalog() payload.
 * @returns {object[]} the skills.
 */
export function catalogSkills(catalog) {
  return (catalog?.groups ?? []).flatMap((group) => group.skills ?? [])
}

/**
 * The references the built-in group covers: the whole catalog, name-ordered.
 * @param {object} catalog - collectCatalog() payload.
 * @returns {string[]} the references.
 */
export function allRefs(catalog) {
  return catalogSkills(catalog)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source))
    .map(skillRef)
}

/**
 * Resolve one group against a catalog: member rows, switch state and counts.
 * A member whose file disappeared is kept and flagged as missing instead of
 * being silently dropped, so an unmounted directory never edits a group.
 * @param {object} group - stored group.
 * @param {object} catalog - collectCatalog() payload.
 * @returns {object} the view row.
 */
export function resolveGroup(group, catalog) {
  const byRef = new Map(catalogSkills(catalog).map((skill) => [skillRef(skill), skill]))
  const disabled = new Set(group.disabled)
  const refs = group.members === null ? allRefs(catalog) : group.members
  const members = refs.map((ref) => {
    const parts = parseRef(ref)
    const skill = byRef.get(ref) ?? null
    return {
      ref,
      source: parts?.source ?? '',
      name: parts?.name ?? '',
      enabled: !disabled.has(ref),
      missing: skill === null,
      valid: skill === null ? null : skill.valid === true,
      onDisk: skill === null ? null : skill.modelInvocable !== false,
    }
  })
  members.sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source))
  return {
    id: group.id,
    name: group.name,
    description: group.description,
    builtin: group.builtin === true,
    coversAll: group.members === null,
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
    members,
    counts: {
      total: members.length,
      enabled: members.filter((row) => row.enabled).length,
      disabled: members.filter((row) => !row.enabled).length,
      missing: members.filter((row) => row.missing).length,
    },
  }
}

/**
 * The whole groups payload for the browser.
 * @param {object} store - the store.
 * @param {object} catalog - collectCatalog() payload.
 * @param {string} [file] - the store path, shown in the panel footer.
 * @returns {object} the payload.
 */
export function groupsPayload(store, catalog, file) {
  return {
    activeGroupId: store.activeGroupId,
    defaultGroupId: DEFAULT_GROUP_ID,
    store: file ?? null,
    groups: store.groups.map((group) => resolveGroup(group, catalog)),
  }
}

/* ------------------------------------------------------------------ *
 * Mutations
 * ------------------------------------------------------------------ */

/**
 * Find one group by id.
 * @param {object} store - the store.
 * @param {unknown} id - group id.
 * @returns {object | undefined} the group.
 */
export function findGroup(store, id) {
  return store.groups.find((group) => group.id === id)
}

/**
 * A collision-resistant, readable group id.
 * @param {object} store - the store.
 * @returns {string} the new id.
 */
function newGroupId(store) {
  for (;;) {
    const id = 'g-' + randomBytes(5).toString('hex')
    if (findGroup(store, id) === undefined) return id
  }
}

/**
 * Apply one browser request to the store. Pure: the caller persists the result.
 *
 * Every action refuses to touch the built-in group's identity or membership —
 * "default holds every skill" is an invariant of this plugin, not a preference.
 * @param {object} store - the current store.
 * @param {object} request - action plus its arguments.
 * @returns {{ ok: boolean, error?: string, store?: object, groupId?: string, applies?: boolean }} the outcome.
 */
export function mutateStore(store, request) {
  const now = Date.now()
  const next = normalizeStore(JSON.parse(JSON.stringify(store)), now)
  const action = typeof request?.action === 'string' ? request.action : ''

  if (action === 'create') {
    if (next.groups.length >= LIMITS.groups) return { ok: false, error: 'too-many-groups' }
    const name = text(request.name, LIMITS.name)
    if (name === '') return { ok: false, error: 'invalid-name' }
    if (next.groups.some((group) => group.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: 'duplicate-name' }
    const group = {
      id: newGroupId(next),
      name,
      description: text(request.description, LIMITS.description),
      builtin: false,
      members: sanitizeRefs(request.refs),
      disabled: [],
      createdAt: now,
      updatedAt: now,
    }
    next.groups.push(group)
    return { ok: true, store: next, groupId: group.id, applies: false }
  }

  const target = findGroup(next, request?.id)
  if (target === undefined) return { ok: false, error: 'unknown-group' }
  const active = () => next.activeGroupId === target.id

  if (action === 'update') {
    if (target.builtin) {
      // The built-in group keeps its identity; only its note is editable.
      if (request.name !== undefined && text(request.name, LIMITS.name) !== target.name) return { ok: false, error: 'builtin-group-locked' }
    } else if (request.name !== undefined) {
      const name = text(request.name, LIMITS.name)
      if (name === '') return { ok: false, error: 'invalid-name' }
      if (next.groups.some((group) => group.id !== target.id && group.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: 'duplicate-name' }
      target.name = name
    }
    if (request.description !== undefined) target.description = text(request.description, LIMITS.description)
    target.updatedAt = now
    return { ok: true, store: next, groupId: target.id, applies: active() }
  }

  if (action === 'delete') {
    if (target.builtin) return { ok: false, error: 'builtin-group-locked' }
    const wasActive = active()
    next.groups = next.groups.filter((group) => group.id !== target.id)
    if (wasActive) next.activeGroupId = DEFAULT_GROUP_ID
    return { ok: true, store: next, groupId: next.activeGroupId, applies: wasActive }
  }

  if (action === 'add-members' || action === 'remove-members') {
    if (target.members === null) return { ok: false, error: 'builtin-group-covers-all' }
    const refs = sanitizeRefs(request.refs)
    if (refs.length === 0) return { ok: false, error: 'no-refs' }
    if (action === 'add-members') {
      const present = new Set(target.members)
      for (const ref of refs) {
        if (present.has(ref)) continue
        if (target.members.length >= LIMITS.members) return { ok: false, error: 'too-many-members' }
        present.add(ref)
        target.members.push(ref)
      }
    } else {
      const removing = new Set(refs)
      target.members = target.members.filter((ref) => !removing.has(ref))
      target.disabled = target.disabled.filter((ref) => !removing.has(ref))
    }
    target.updatedAt = now
    return { ok: true, store: next, groupId: target.id, applies: active() }
  }

  if (action === 'toggle') {
    const ref = typeof request.ref === 'string' ? request.ref : ''
    if (parseRef(ref) === null) return { ok: false, error: 'invalid-ref' }
    if (typeof request.enabled !== 'boolean') return { ok: false, error: 'invalid-enabled' }
    if (target.members !== null && !target.members.includes(ref)) return { ok: false, error: 'not-a-member' }
    const disabled = new Set(target.disabled)
    if (request.enabled) disabled.delete(ref)
    else disabled.add(ref)
    target.disabled = [...disabled]
    target.updatedAt = now
    // Only the active group refreshes this session’s allowlist.
    return { ok: true, store: next, groupId: target.id, applies: active() }
  }

  if (action === 'activate') {
    next.activeGroupId = target.id
    return { ok: true, store: next, groupId: target.id, applies: true }
  }

  if (action === 'reapply') {
    return { ok: true, store: next, groupId: next.activeGroupId, applies: true }
  }

  return { ok: false, error: 'unknown-action' }
}

/**
 * Seed the built-in group's switches from what the files already say, so the
 * first time the panel opens nothing on disk changes meaning.
 * @param {object} store - a fresh store.
 * @param {object} catalog - collectCatalog() payload.
 * @returns {object} the seeded store.
 */
export function seedFromDisk(store, catalog) {
  const seeded = normalizeStore(JSON.parse(JSON.stringify(store)))
  const group = findGroup(seeded, DEFAULT_GROUP_ID)
  group.disabled = catalogSkills(catalog)
    .filter((skill) => skill.valid && skill.modelInvocable === false)
    .map(skillRef)
  return seeded
}
