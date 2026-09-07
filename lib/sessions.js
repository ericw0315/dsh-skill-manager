/** Session-local groups and a read-time skill allowlist. Skill files are never written. */
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { allRefs, DEFAULT_GROUP_ID, findGroup, groupsPayload, mutateStore, normalizeStore, readStore, seedFromDisk, storeDirectory } from './groups.js'

const queues = new Map()

/** Validate an opaque Session id before using it as a storage identity. */
export function validSessionId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 256 && !/[\x00-\x20]/.test(id)
}

/** Hash the identity so no part of a user-supplied id becomes a path segment. */
export function sessionFile(sessionId, options = {}) {
  if (!validSessionId(sessionId)) throw new Error('session-required')
  return join(storeDirectory(options), 'sessions', createHash('sha256').update(sessionId).digest('hex') + '.json')
}

/** Missing means unmanaged; unreadable, corrupt and future formats fail closed. */
export async function readSession(sessionId, options = {}) {
  let text
  try { text = await readFile(sessionFile(sessionId, options), 'utf8') }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
  const data = JSON.parse(text)
  if (data.version !== 1 || data.sessionId !== sessionId || typeof data.configured !== 'boolean'
    || typeof data.cwd !== 'string' || !Array.isArray(data.allowed)
    || data.allowed.some(row => typeof row?.name !== 'string' || typeof row?.path !== 'string')
    || !data.store || !Array.isArray(data.store.groups)) throw new Error('invalid-session-policy')
  return data
}

async function writeSession(data, options) {
  const file = sessionFile(data.sessionId, options)
  await mkdir(dirname(file), { recursive: true })
  const temp = file + '.' + randomBytes(6).toString('hex') + '.tmp'
  try {
    await writeFile(temp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 })
    await rename(temp, file)
  } finally {
    await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error })
  }
}

/** Serialize initialization and mutations of one session without blocking other sessions. */
export async function withSessionLock(sessionId, options, work) {
  const key = sessionFile(sessionId, options)
  const previous = queues.get(key) ?? Promise.resolve()
  const pending = previous.catch(() => {}).then(work)
  queues.set(key, pending)
  try { return await pending }
  finally { if (queues.get(key) === pending) queues.delete(key) }
}

async function initialSession(sessionId, catalog, options) {
  const template = await readStore(options)
  const store = template.fresh ? seedFromDisk(template.store, catalog) : normalizeStore(template.store)
  // The former global active group is never silently applied to a new session.
  store.activeGroupId = DEFAULT_GROUP_ID
  return { version: 1, sessionId, cwd: catalog.cwd, configured: false, store, allowed: [] }
}

/** Resolve exact local file identities on the host, never browser-supplied paths. */
async function selection(store, catalog) {
  const group = findGroup(store, store.activeGroupId)
  const members = new Set(group.members ?? allRefs(catalog))
  const disabled = new Set(group.disabled)
  const allowed = []
  for (const root of catalog.groups) {
    for (const skill of root.skills) {
      const ref = root.id + '::' + skill.name
      if (!skill.valid || !members.has(ref) || disabled.has(ref)) continue
      // Keep unavailable references in the group, but never grant a replacement file by name.
      try { allowed.push({ name: skill.name, path: await realpath(skill.path) }) }
      catch (error) { if (error.code !== 'ENOENT') throw error }
    }
  }
  return allowed
}

function view(data, catalog, options) {
  return {
    ...groupsPayload(data.store, catalog, sessionFile(data.sessionId, options)),
    sessionId: data.sessionId,
    configured: data.configured,
    activeGroupId: data.configured ? data.store.activeGroupId : null,
    pending: { enable: [], disable: [] },
  }
}

/** Load or mutate this session's own group collection. Templates are copied once. */
export async function sessionGroups({ sessionId, catalog, request, ...options }) {
  return withSessionLock(sessionId, options, async () => {
    let data = await readSession(sessionId, options)
    const fresh = data === null
    data ??= await initialSession(sessionId, catalog, options)
    if (data.cwd !== catalog.cwd) throw new Error('session-workspace-changed')
    let result = null
    if (request?.action === 'reset') {
      data.configured = false
      data.allowed = []
      data.store.activeGroupId = DEFAULT_GROUP_ID
      result = { groupId: DEFAULT_GROUP_ID, applies: false }
    } else if (request) {
      result = mutateStore(data.store, request)
      if (!result.ok) return result
      data.store = result.store
      if (result.applies) {
        data.allowed = await selection(data.store, catalog)
        data.configured = true
      }
    }
    if (fresh || request) await writeSession(data, options)
    return { ok: true, ...view(data, catalog, options), groupId: result?.groupId, applied: result?.applies ? { ok: true, changed: 0, failures: [] } : null }
  })
}

async function allows(definition, data) {
  if (!data?.configured) return true
  if (!definition?.path) return false
  const entries = data.allowed.filter(row => row.name === definition.name)
  if (entries.length === 0) return false
  let path
  try { path = await realpath(definition.path) }
  catch (error) { if (error.code === 'ENOENT') return false; throw error }
  return entries.some(row => row.path === path)
}

/** Decorate only reads; leave host caches, registrations and shared invocation flags intact. */
export function sessionSkillView(registry, options = {}) {
  const policy = async lookup => {
    const id = lookup?.scope?.id
    return validSessionId(id) ? readSession(id, options) : null
  }
  const get = async (name, lookup) => {
    const before = await policy(lookup)
    if (before?.configured && !before.allowed.some(row => row.name === name)) return undefined
    const definition = await registry.get(name, lookup)
    // Recheck after loading: an in-flight read cannot bypass a newly saved restriction.
    return definition && await allows(definition, await policy(lookup)) ? definition : undefined
  }
  const snapshot = async lookup => {
    const observation = await registry.snapshot(lookup)
    const data = await policy(lookup)
    if (!data?.configured) return observation
    const skills = []
    for (const summary of observation.skills) {
      if (!data.allowed.some(row => row.name === summary.name)) continue
      const definition = await registry.get(summary.name, lookup)
      if (definition && await allows(definition, data)) skills.push(summary)
    }
    // If a selection changes mid-read, never publish the older, broader catalog.
    const latest = await policy(lookup)
    if (JSON.stringify(latest?.allowed) !== JSON.stringify(data.allowed)) return { skills: [], complete: false }
    return { ...observation, skills }
  }
  return new Proxy(registry, {
    get(target, key) {
      if (key === 'get') return get
      if (key === 'snapshot') return snapshot
      if (key === 'list') return async lookup => (await snapshot(lookup)).skills
      return Reflect.get(target, key)
    },
  })
}

/** Cordis proxy-read waterfall used by DSH's catalog, model loader and slash invocation. */
export function installSessionFilter(ctx, options = {}) {
  ctx.on('internal/get', (_caller, name, _error, next) => {
    const service = next()
    return name === 'skills' && service ? sessionSkillView(service, options) : service
  })
}
