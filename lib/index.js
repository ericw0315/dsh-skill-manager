/** DSH skill catalog, skill file management and MCP server management. */
import { lstat, mkdir, writeFile, link, unlink, rm, realpath, readFile, symlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, join, isAbsolute, dirname, relative } from 'node:path'
import { readSkillImport } from './skill-import.js'
import { listMcp, mutateMcp, mcpEntryViews } from './mcp.js'
import { discoverMcp } from './mcp-discover.js'
import { discoverSkills } from './skill-discover.js'
import { collectCatalog, findProjectRoot, loadSkillDetail, parseFrontmatter, readInvocation, resolveRoots, scanRoot, MAX_SKILL_BYTES, NAME_PATTERN } from './catalog.js'
export * from './catalog.js'
export * from './mcp.js'
export * from './mcp-discover.js'
export * from './skill-discover.js'

/** Cordis entry id/name used by the bundle patch. */
export const name = 'skill-manager'

/** Host services this plugin waits for. ctx.skills is read opportunistically. */
export const inject = ['webServer']

/** Route family owned by this plugin (mirrored by lib/client.js). */
export const ROUTES = {
  list: '/api/skill-manager/list',
  detail: '/api/skill-manager/detail',
  health: '/api/skill-manager/health',
  create: '/api/skill-manager/create',
  install: '/api/skill-manager/install',
  delete: '/api/skill-manager/delete',
  mcpList: '/api/skill-manager/mcp/list',
  mcpMutate: '/api/skill-manager/mcp/mutate',
  mcpDiscover: '/api/skill-manager/mcp/discover',
  discover: '/api/skill-manager/discover',
  import: '/api/skill-manager/import',
}

const MAX_BODY_BYTES = 8 * 1024
/** Validate an opaque Session id before resolving its workspace. */
export function validSessionId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 256 && !/[\x00-\x20]/.test(id)
}

/* ------------------------------------------------------------------ *
 * Skill creation and installation (additive)
 * ------------------------------------------------------------------ */

const skillWrites = new Map()

/** File mutations sharing a physical root must not interleave. */
async function withSkillWrite(root, work) {
  const previous = skillWrites.get(root) ?? Promise.resolve()
  const pending = previous.catch(() => {}).then(work)
  skillWrites.set(root, pending)
  try { return await pending } finally { if (skillWrites.get(root) === pending) skillWrites.delete(root) }
}

/** Validate imported and generated Markdown against the catalog's rules. */
function validateSkillContent(content) {
  if (content.length > MAX_SKILL_BYTES) throw new Error('skill-too-large')
  const text = new TextDecoder('utf-8', { fatal: true }).decode(content)
  const { data, body, hasFrontmatter } = parseFrontmatter(text)
  if (!hasFrontmatter) throw new Error('missing-frontmatter')
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  if (!NAME_PATTERN.test(name) || name.length > 64) throw new Error('invalid-skill-name')
  if (typeof data.description !== 'string' || !data.description.trim()) throw new Error('missing-description')
  if (!body.trim()) throw new Error('missing-instructions')
  const invocation = readInvocation(data)
  if (!invocation.valid) throw new Error(invocation.reason)
  return name
}

/** Create missing directories, rejecting symlinks in the writable target itself. */
async function skillTargetDirectory(path) {
  try {
    const info = await lstat(path)
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('unsafe-target-directory')
    return await realpath(path)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    const parent = await skillTargetDirectory(dirname(path))
    const target = join(parent, basename(path))
    try { await mkdir(target) } catch (error) { if (error?.code !== 'EEXIST') throw error }
    return skillTargetDirectory(target)
  }
}

/** Add a complete skill; an exclusive directory reservation prevents overwrites. */
export async function addSkill(action, request, options = {}) {
  let files
  try {
    if (!request || !['project', 'user'].includes(request.scope)) throw new Error('invalid-skill-scope')
    if (action === 'create') {
      const { name, description, instructions } = request
      if (typeof name !== 'string' || !NAME_PATTERN.test(name) || name.length > 64) throw new Error('invalid-skill-name')
      if (typeof description !== 'string' || !description.trim() || description.length > 4096) throw new Error('missing-description')
      if (typeof instructions !== 'string' || !instructions.trim()) throw new Error('missing-instructions')
      // A YAML block scalar keeps punctuation and multiline descriptions literal.
      const content = Buffer.from(`---\nname: ${name}\ndescription: |-\n${description.trim().replace(/\r\n?/g, '\n').split('\n').map(line => '  ' + line).join('\n')}\n---\n\n${instructions.trim()}\n`)
      files = [{ path: 'SKILL.md', content, mode: 0o644 }]
    } else if (action === 'install') files = await readSkillImport(request, options)
    else throw new Error('invalid-skill-action')
    const markdown = files.find(file => file.path === 'SKILL.md')
    if (!markdown) throw new Error('skill-directory-required')
    const name = validateSkillContent(markdown.content)
    const projectRoot = await findProjectRoot(options.cwd ?? process.cwd())
    const source = request.scope === 'project' ? 'project-dsh' : 'user-dsh'
    const row = resolveRoots({ ...options, projectRoot }).find(row => row.id === source)
    // Refuse .dsh/skills links, including a linked .dsh parent. Ancestors of a
    // configured DSH_HOME can be normal OS aliases (e.g. /tmp on macOS).
    await skillTargetDirectory(dirname(row.root))
    const root = await skillTargetDirectory(row.root)
    return await withSkillWrite(root, async () => {
      const catalog = await collectCatalog(options)
      if (catalog.groups.some(group => group.skills.some(skill => skill.name === name))) throw new Error('skill-already-exists')
      const target = join(root, name)
      try { await mkdir(target) } catch (error) {
        if (error?.code === 'EEXIST') throw new Error('skill-already-exists')
        throw error
      }
      try {
        // SKILL.md becomes visible only after all supporting files are present.
        for (const file of files.filter(file => file.path !== 'SKILL.md')) {
          const destination = join(target, file.path)
          await mkdir(dirname(destination), { recursive: true })
          await writeFile(destination, file.content, { flag: 'wx', mode: file.mode })
        }
        const temporary = join(target, '.dsm-skill-' + randomUUID())
        await writeFile(temporary, markdown.content, { flag: 'wx', mode: markdown.mode })
        await link(temporary, join(target, 'SKILL.md'))
        await unlink(temporary)
      } catch (error) {
        await rm(target, { recursive: true, force: true })
        throw error
      }
      const scan = await scanRoot(row)
      return { ok: true, skill: scan.skills.find(skill => skill.slug === name), files: files.length }
    })
  } catch (error) {
    return { ok: false, error: String(error?.code ?? error?.message ?? error) }
  }
}

/**
 * Link an existing skill (bundle directory or Markdown file) into a DSH root,
 * so it keeps following its source. Same validation and conflict rules as a copy.
 * @param {{ location: string, format: 'bundle' | 'flat' }} source - real source path.
 * @param {'project' | 'user'} scope - destination scope.
 * @param {object} options - workspace options.
 * @returns {Promise<{ ok: boolean, skill?: object, error?: string }>} the outcome.
 */
export async function linkSkill(source, scope, options = {}) {
  try {
    if (!['project', 'user'].includes(scope)) throw new Error('invalid-skill-scope')
    if (typeof source?.location !== 'string' || !isAbsolute(source.location) || !['bundle', 'flat'].includes(source.format)) throw new Error('invalid-skill-target')
    const markdown = source.format === 'bundle' ? join(source.location, 'SKILL.md') : source.location
    const info = await lstat(markdown)
    if (!info.isFile() || info.size > MAX_SKILL_BYTES) throw new Error(info.isFile() ? 'skill-too-large' : 'skill-directory-required')
    const name = validateSkillContent(await readFile(markdown))
    const projectRoot = await findProjectRoot(options.cwd ?? process.cwd())
    const row = resolveRoots({ ...options, projectRoot }).find(row => row.id === (scope === 'project' ? 'project-dsh' : 'user-dsh'))
    await skillTargetDirectory(dirname(row.root))
    const root = await skillTargetDirectory(row.root)
    return await withSkillWrite(root, async () => {
      const catalog = await collectCatalog(options)
      if (catalog.groups.some(group => group.skills.some(skill => skill.name === name))) throw new Error('skill-already-exists')
      try { await symlink(source.location, join(root, source.format === 'bundle' ? name : name + '.md'), source.format === 'bundle' ? 'dir' : 'file') }
      catch (error) { if (error?.code === 'EEXIST') throw new Error('skill-already-exists'); throw error }
      const scan = await scanRoot(row)
      return { ok: true, skill: scan.skills.find(skill => skill.slug === name && skill.format === source.format) }
    })
  } catch (error) {
    return { ok: false, error: String(error?.code ?? error?.message ?? error) }
  }
}

/**
 * Import skills discovered from other agents, by copy or by link. Sources are
 * re-resolved on the host from the discovery keys; the browser never names paths.
 * @param {{ keys: string[], scope: string, mode?: 'copy' | 'link' }} request - the import.
 * @param {object} options - workspace options (`cwd`, `includeProject`, env, home).
 * @returns {Promise<{ ok: boolean, results?: object[], error?: string }>} per-skill outcomes.
 */
export async function importSkills(request, options = {}) {
  const keys = Array.isArray(request?.keys) ? request.keys.filter(key => typeof key === 'string') : []
  if (keys.length === 0 || keys.length > 200) return { ok: false, error: 'nothing-to-import' }
  if (!['project', 'user'].includes(request.scope)) return { ok: false, error: 'invalid-skill-scope' }
  const mode = request.mode === 'link' ? 'link' : 'copy'
  const discovery = await discoverSkills({ ...options, cwd: options.includeProject === false ? null : options.cwd, catalog: await collectCatalog(options) })
  const results = []
  const names = new Set()
  for (const key of keys) {
    const candidate = discovery.internal.find(row => row.key === key)
    if (candidate === undefined) { results.push({ key, ok: false, error: 'unknown-skill-candidate' }); continue }
    const base = { key, name: candidate.name }
    if (!candidate.valid) { results.push({ ...base, ok: false, error: 'invalid-skill' }); continue }
    if (candidate.status !== 'new' || names.has(candidate.name)) { results.push({ ...base, ok: false, error: 'skill-already-exists' }); continue }
    if (candidate.location === null) { results.push({ ...base, ok: false, error: 'skill-not-found' }); continue }
    names.add(candidate.name)
    const outcome = mode === 'link'
      ? await linkSkill({ location: candidate.location, format: candidate.format }, request.scope, options)
      : await addSkill('install', { kind: 'local', source: candidate.location, scope: request.scope }, options)
    results.push({ ...base, ...outcome })
  }
  return { ok: true, mode, results }
}

/** Delete exactly one catalog entry, never accepting an arbitrary browser path. */
export async function deleteSkill(request, options = {}) {
  try {
    if (!['project-dsh', 'user-dsh'].includes(request?.source)) throw new Error('delete-source-forbidden')
    if (request.source === 'project-dsh' && options.includeProject === false) throw new Error('session-required')
    if (typeof request.slug !== 'string' || !request.slug || request.slug.startsWith('.') || /[/\\\0]/.test(request.slug)
      || !['bundle', 'flat'].includes(request.format)) throw new Error('invalid-skill-target')
    const projectRoot = await findProjectRoot(options.cwd ?? process.cwd())
    const roots = resolveRoots({ ...options, projectRoot })
    const row = roots.find(row => row.id === request.source)
    // The configured root and its .dsh parent may not redirect into shared skills.
    for (const path of [dirname(row.root), row.root]) {
      const info = await lstat(path)
      if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('unsafe-target-directory')
    }
    const root = await realpath(row.root)
    for (const other of roots.filter(row => row.origin !== 'dsh')) {
      const protectedRoot = await realpath(other.root).catch(error => {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null
        throw error
      })
      if (!protectedRoot) continue
      const contains = (parent, child) => {
        const path = relative(parent, child)
        return path === '' || (!isAbsolute(path) && path !== '..' && !path.startsWith('../') && !path.startsWith('..\\'))
      }
      if (contains(root, protectedRoot) || contains(protectedRoot, root)) throw new Error('delete-source-forbidden')
    }
    return await withSkillWrite(root, async () => {
      const scan = await scanRoot(row)
      if (!scan.readable) throw new Error(scan.error)
      const skill = scan.skills.find(skill => skill.slug === request.slug && skill.format === request.format)
      if (!skill) throw new Error('skill-not-found')
      // The confirmation describes this precise file, including its last observed version.
      if (request.path !== skill.path || request.bytes !== skill.bytes || request.updatedAt !== skill.updatedAt
        || request.symlink !== skill.symlink) throw new Error('skill-changed')
      const target = join(root, basename(skill.format === 'bundle' ? dirname(skill.path) : skill.path))
      const info = await lstat(target)
      if (info.isSymbolicLink() !== skill.symlink) throw new Error('skill-changed')
      if (info.isSymbolicLink()) await unlink(target)
      else await rm(target, { recursive: skill.format === 'bundle' })
      return { ok: true, skill }
    })
  } catch (error) {
    return { ok: false, error: error?.code === 'ENOENT' ? 'skill-not-found' : String(error?.code ?? error?.message ?? error) }
  }
}

/** Resolve cwd from a real Session; browser-supplied cwd is not authority. */
async function sessionOptions(ctx, sessionId) {
  if (!validSessionId(sessionId)) throw new Error('session-required')
  const live = ctx.get('agents')?.get(sessionId)
  if (live) return { sessionId, cwd: live.session.header.cwd }
  const query = ctx.get('sessionQuery')
  if (!query) throw new Error('session-service-unavailable')
  const observation = await query.observeSession(sessionId)
  try { return { sessionId, cwd: observation.header.cwd } }
  finally { observation[Symbol.dispose]() }
}

/** A session is optional for library management; sessionless views show user skills. */
async function managerOptions(ctx, sessionId) {
  return sessionId === null || sessionId === undefined
    ? { cwd: process.cwd(), includeProject: false }
    : sessionOptions(ctx, sessionId)
}

/* ------------------------------------------------------------------ *
 * HTTP
 * ------------------------------------------------------------------ */

function errorStatus(error) {
  if (error?.message === 'session-required') return 400
  if (error?.message === 'session-service-unavailable') return 503
  if (error?.code === 'SESSION_QUERY_SESSION_NOT_FOUND') return 404
  return 500
}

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
 * accepts. Skill files are local user content, so a LAN client must not reach
 * them through this port.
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

/** Skill file writes require same-origin JSON. */
function rejectJsonWrite(req, res) {
  if (rejectForeignCaller(req, res, 'POST')) return true
  const origin = req.headers?.origin
  if (origin && origin !== 'http://' + req.headers.host && origin !== 'https://' + req.headers.host) {
    json(res, 403, { ok: false, error: 'forbidden:origin' }); return true
  }
  if (req.headers?.['sec-fetch-site'] === 'cross-site' || !/^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type'] ?? '')) {
    json(res, 403, { ok: false, error: 'forbidden:json-required' }); return true
  }
  return false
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
      if (settled) return
      bytes += chunk.length
      if (bytes > limit) {
        finish({ ok: false, error: 'body-too-large' })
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
 * Mount the catalog and skill file routes.
 * @param {object} ctx - cordis context with ctx.webServer.
 * @returns {void}
 */
export function apply(ctx) {
  for (const action of ['create', 'install']) {
    ctx.webServer.register({
      path: ROUTES[action],
      handler: async (req, res) => {
        if (rejectJsonWrite(req, res)) return
        const body = await readJsonBody(req, 2 * MAX_SKILL_BYTES)
        if (!body.ok) { json(res, 400, body); return }
        try {
          const options = body.value.scope === 'user'
            ? await managerOptions(ctx, body.value.sessionId) : await sessionOptions(ctx, body.value.sessionId)
          const result = await addSkill(action, body.value, options)
          if (result.ok && typeof ctx.emit === 'function') {
            // Notify the host's documented file-observation event, also used
            // by its write tool, so discovery refreshes with watchers disabled.
            try {
              ctx.emit('fs/observed', { targetKey: result.skill.path, displayPath: result.skill.path },
                { kind: 'present', version: 'skill-manager-' + randomUUID() }, { name: 'write' })
            } catch { /* The committed skill must not be reported as a failed write. */ }
          }
          json(res, result.ok ? 201 : result.error === 'skill-already-exists' ? 409 : 400, result)
        } catch (error) {
          json(res, errorStatus(error), { ok: false, error: String(error?.message ?? error) })
        }
      },
    })
  }
  ctx.webServer.register({
    path: ROUTES.delete,
    handler: async (req, res) => {
      if (rejectJsonWrite(req, res)) return
      const body = await readJsonBody(req)
      if (!body.ok) { json(res, 400, body); return }
      try {
        const options = body.value.source === 'user-dsh'
          ? await managerOptions(ctx, body.value.sessionId) : await sessionOptions(ctx, body.value.sessionId)
        const result = await deleteSkill(body.value, options)
        if (result.ok && typeof ctx.emit === 'function') {
          try {
            // The host recognizes write/edit actors for cache invalidation,
            // including an absent observation after deleting a file.
            ctx.emit('fs/observed', { targetKey: result.skill.path, displayPath: result.skill.path }, { kind: 'absent' }, { name: 'write' })
          } catch { /* A completed deletion must not be reported as a failure. */ }
        }
        json(res, result.ok ? 200 : result.error === 'skill-not-found' ? 404 : result.error === 'skill-changed' ? 409 : 400, result)
      } catch (error) {
        json(res, errorStatus(error), { ok: false, error: String(error?.message ?? error) })
      }
    },
  })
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
      try {
        const context = url.searchParams.has('sessionId')
          ? await sessionOptions(ctx, url.searchParams.get('sessionId')) : { cwd: requestedCwd(url), includeProject: url.searchParams.has('cwd') }
        const { cwd } = context
        const registry = await readRegistry(ctx, cwd)
        json(res, 200, { ok: true, ...await collectCatalog({ ...context, registry }) })
      } catch (error) {
        json(res, errorStatus(error), { ok: false, error: String(error?.message ?? error) })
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
          cwd: url.searchParams.has('sessionId')
            ? (await sessionOptions(ctx, url.searchParams.get('sessionId'))).cwd : requestedCwd(url),
        })
        json(res, detail.ok ? 200 : 404, detail)
      } catch (error) {
        json(res, errorStatus(error), { ok: false, error: String(error?.message ?? error) })
      }
    },
  })

  ctx.webServer.register({
    path: ROUTES.mcpList,
    handler: async (req, res) => {
      if (rejectForeignCaller(req, res)) return
      try {
        json(res, 200, await listMcp(ctx))
      } catch (error) {
        json(res, 500, { ok: false, error: String(error?.message ?? error) })
      }
    },
  })

  // MCP entries live in the profile patch; writes reconcile the live profile.
  ctx.webServer.register({
    path: ROUTES.mcpMutate,
    handler: async (req, res) => {
      if (rejectJsonWrite(req, res)) return
      const body = await readJsonBody(req, 64 * 1024)
      if (!body.ok) { json(res, 400, body); return }
      let cwd = null
      try { if (body.value.sessionId) cwd = (await sessionOptions(ctx, body.value.sessionId)).cwd } catch (error) { json(res, errorStatus(error), { ok: false, error: String(error?.message ?? error) }); return }
      const result = await mutateMcp(ctx, body.value, { cwd })
      json(res, result.ok ? 200 : ['unknown-mcp-server', 'unknown-mcp-candidate'].includes(result.error) ? 404 : ['duplicate-server-name', 'mcp-already-imported'].includes(result.error) ? 409 : 400, result)
    },
  })

  // Read-only scan of other agents' MCP configs; values never leave the host.
  ctx.webServer.register({
    path: ROUTES.mcpDiscover,
    handler: async (req, res) => {
      if (rejectForeignCaller(req, res)) return
      const url = new URL(req.url, 'http://localhost')
      try {
        const cwd = url.searchParams.has('sessionId') ? (await sessionOptions(ctx, url.searchParams.get('sessionId'))).cwd : null
        json(res, 200, { ok: true, cwd, ...await discoverMcp({ cwd, existing: mcpEntryViews(ctx) }) })
      } catch (error) {
        json(res, errorStatus(error), { ok: false, error: String(error?.message ?? error) })
      }
    },
  })

  // Read-only scan of other agents' skill folders, compared with this catalog.
  ctx.webServer.register({
    path: ROUTES.discover,
    handler: async (req, res) => {
      if (rejectForeignCaller(req, res)) return
      const url = new URL(req.url, 'http://localhost')
      try {
        const options = await managerOptions(ctx, url.searchParams.get('sessionId'))
        const { sources, candidates } = await discoverSkills({ ...options, cwd: options.includeProject === false ? null : options.cwd, catalog: await collectCatalog(options) })
        json(res, 200, { ok: true, sources, candidates })
      } catch (error) {
        json(res, errorStatus(error), { ok: false, error: String(error?.message ?? error) })
      }
    },
  })

  ctx.webServer.register({
    path: ROUTES.import,
    handler: async (req, res) => {
      if (rejectJsonWrite(req, res)) return
      const body = await readJsonBody(req)
      if (!body.ok) { json(res, 400, body); return }
      try {
        const options = body.value.scope === 'user'
          ? await managerOptions(ctx, body.value.sessionId) : await sessionOptions(ctx, body.value.sessionId)
        const result = await importSkills(body.value, options)
        for (const row of result.results ?? []) {
          if (!row.ok || !row.skill || typeof ctx.emit !== 'function') continue
          try {
            ctx.emit('fs/observed', { targetKey: row.skill.path, displayPath: row.skill.path },
              { kind: 'present', version: 'skill-manager-' + randomUUID() }, { name: 'write' })
          } catch { /* A committed import must not be reported as a failure. */ }
        }
        json(res, result.ok ? 200 : 400, result)
      } catch (error) {
        json(res, errorStatus(error), { ok: false, error: String(error?.message ?? error) })
      }
    },
  })
}
