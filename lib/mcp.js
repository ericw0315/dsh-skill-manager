/**
 * MCP server management over the active profile.
 *
 * DSH configures one `@deepseek-ai/dsh-mcp-client` Loader entry per server.
 * Listing reads the live Loader (options, fiber phase, startup diagnostic) and
 * the tool registry; writes edit only the profile patch rows that define
 * those entries, then apply the saved profile through HMR's documented
 * reconciliation, the same path Plugin Manager uses. Without HMR the file is
 * saved and applies on the next start.
 */
import { randomBytes } from 'node:crypto'
import { readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { discoverMcp } from './mcp-discover.js'

/** Module specifier of DSH's MCP client plugin. */
export const MCP_MODULE = '@deepseek-ai/dsh-mcp-client'

/** DSH's built-in manager (0.2.2+) and its one-server-per-row entry. */
export const MCP_MANAGER_MODULE = '@deepseek-ai/dsh-mcp-manager'
export const MCP_MANAGER_ROW_MODULE = MCP_MANAGER_MODULE + '/server'

/** Id prefix of servers owned by the built-in manager; never a Loader id. */
const MANAGED_PREFIX = 'managed:'

/** Mirrors the client's `serverName` rule (public tool-name budget). */
export const SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

/** Loader entry ids accepted for rows this plugin writes. */
const ENTRY_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

/** Fields owned by each transport; switching transport drops the other's. */
const TRANSPORT_FIELDS = {
  stdio: ['command', 'args', 'env', 'cwd'],
  'streamable-http': ['url', 'headers'],
}

/** Cordis FiberState values, mirrored as names. */
const FIBER_PHASE = ['pending', 'loading', 'active', 'failed', 'disposed', 'unloading']

/* ------------------------------------------------------------------ *
 * Validation
 * ------------------------------------------------------------------ */

/** A `!!js` expression as Loader keeps it in raw config. */
function isJsExpr(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === 1 && typeof value.__jsExpr === 'string'
}

function fail(code) {
  throw new Error(code)
}

/** A dictionary of strings or `!!js` expressions, with bounded keys. */
function stringDict(value, code, keyPattern) {
  if (value === undefined || value === null) return {}
  if (typeof value !== 'object' || Array.isArray(value)) fail(code)
  const out = {}
  for (const [key, item] of Object.entries(value)) {
    if (!keyPattern.test(key)) fail(code)
    if (typeof item === 'string') out[key] = item
    else if (isJsExpr(item) && item.__jsExpr.trim() !== '') out[key] = { __jsExpr: item.__jsExpr }
    else fail(code)
  }
  return out
}

/**
 * Normalize the editable part of one server configuration.
 * @param {object} input - browser-supplied fields.
 * @returns {object} the config fields this plugin owns.
 */
export function validateMcpConfig(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) fail('invalid-mcp-config')
  const serverName = typeof input.serverName === 'string' ? input.serverName.trim() : ''
  if (!SERVER_NAME_PATTERN.test(serverName)) fail('invalid-server-name')
  const config = { serverName, transport: input.transport }
  if (input.transport === 'stdio') {
    const command = typeof input.command === 'string' ? input.command.trim() : ''
    if (command === '' || command.length > 4096) fail('mcp-command-required')
    config.command = command
    const args = input.args ?? []
    if (!Array.isArray(args) || args.length > 256 || args.some(arg => typeof arg !== 'string' || arg.length > 8192)) fail('invalid-mcp-args')
    config.args = [...args]
    config.env = stringDict(input.env, 'invalid-mcp-env', /^[A-Za-z_][A-Za-z0-9_]{0,127}$/)
    const cwd = typeof input.cwd === 'string' ? input.cwd.trim() : ''
    if (cwd.length > 4096) fail('invalid-mcp-cwd')
    if (cwd !== '') config.cwd = cwd
  } else if (input.transport === 'streamable-http') {
    const url = typeof input.url === 'string' ? input.url.trim() : ''
    let parsed
    try { parsed = new URL(url) } catch { fail('invalid-mcp-url') }
    if (!['http:', 'https:'].includes(parsed.protocol)) fail('invalid-mcp-url')
    config.url = url
    config.headers = stringDict(input.headers, 'invalid-mcp-headers', /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$/)
  } else fail('invalid-mcp-transport')
  if (input.toolCallTimeoutMs !== undefined && input.toolCallTimeoutMs !== null && input.toolCallTimeoutMs !== '') {
    const timeout = Number(input.toolCallTimeoutMs)
    if (!Number.isInteger(timeout) || timeout < 1000 || timeout > 3_600_000) fail('invalid-mcp-timeout')
    config.toolCallTimeoutMs = timeout
  }
  return config
}

/**
 * Merge edited fields over the current raw config: keys this form does not
 * edit (reconnect, instruction limits, failOnStartupError) survive, and a
 * transport switch drops the previous transport's fields.
 * @param {object} current - current raw config.
 * @param {object} edited - validated fields.
 * @returns {object} the next raw config.
 */
export function mergeMcpConfig(current, edited) {
  const next = { ...(current ?? {}) }
  for (const fields of Object.values(TRANSPORT_FIELDS)) for (const field of fields) delete next[field]
  delete next.toolCallTimeoutMs
  return { ...next, ...edited }
}

/* ------------------------------------------------------------------ *
 * Profile patch text
 * ------------------------------------------------------------------ */

/** Strip a plain or quoted YAML scalar. */
function scalar(raw) {
  let value = String(raw ?? '').trim()
  if (value.startsWith("'")) return value.slice(1, value.lastIndexOf("'") > 0 ? value.lastIndexOf("'") : undefined).replace(/''/g, "'")
  if (value.startsWith('"')) {
    try { return JSON.parse(value.slice(0, value.lastIndexOf('"') + 1)) } catch { return value.slice(1, -1) }
  }
  const comment = value.search(/\s#/)
  if (comment !== -1) value = value.slice(0, comment).trim()
  return value
}

/**
 * Split a profile patch into its top-level block-sequence rows.
 * @param {string} text - the patch file.
 * @returns {{ lines: string[], rows: { start: number, end: number, id: string | null, name: string | null, insert: boolean }[] }} the rows.
 */
export function parsePatchRows(text) {
  const source = String(text ?? '')
  const lines = source.split('\n')
  const body = lines.filter(line => line.trim() !== '' && !line.trimStart().startsWith('#'))
  if (body.length === 1 && body[0].trim() === '[]') return { lines: lines.filter(line => line.trim() !== '[]'), rows: [] }
  if (body.length > 0 && !/^-( |$)/.test(body[0])) fail('unsupported-patch-format')
  const starts = []
  lines.forEach((line, index) => { if (/^-( |$)/.test(line)) starts.push(index) })
  const rows = starts.map((start, index) => {
    let end = (starts[index + 1] ?? lines.length) - 1
    // Trailing blank or comment lines stay with whatever follows.
    while (end > start && (lines[end].trim() === '' || lines[end].startsWith('#'))) end -= 1
    const row = { start, end, id: null, name: null, insert: false, inserted: [] }
    for (let cursor = start; cursor <= end; cursor++) {
      const match = /^(?:- |  )(id|name|insert):(?:\s+(.*))?$/.exec(lines[cursor])
      if (match !== null) {
        if (match[1] === 'insert') row.insert = true
        else if (row[match[1]] === null) row[match[1]] = scalar(match[2])
        continue
      }
      // Entries of a top-level `insert:` list: `    - key:` opens one, `      key:` continues it.
      const item = /^    (- |  )(id|name):(?:\s+(.*))?$/.exec(lines[cursor])
      if (item === null || !row.insert) continue
      if (item[1] === '- ' || row.inserted.length === 0) row.inserted.push({ id: null, name: null })
      const current = row.inserted[row.inserted.length - 1]
      if (current[item[2]] === null) current[item[2]] = scalar(item[3])
    }
    return row
  })
  return { lines, rows }
}

/** An `insert:` block this plugin owns: exactly one MCP client entry. */
function ownInsert(row, id) {
  return row.insert && row.inserted.length === 1 && row.inserted[0].name === MCP_MODULE && (id === undefined || row.inserted[0].id === id)
}

/** Top-level MCP rows written without `insert:` by 0.7.x; Loader ignores them. */
function legacyRow(row) {
  return !row.insert && row.name === MCP_MODULE
}

/**
 * Remove one id's rows: overrides naming it, and the insert block this plugin
 * wrote for it. Insert blocks holding other entries are never touched.
 */
export function removePatchRows(text, id) {
  const { lines, rows } = parsePatchRows(text)
  const drop = new Set()
  for (const row of rows) if ((!row.insert && row.id === id) || ownInsert(row, id)) for (let line = row.start; line <= row.end; line++) drop.add(line)
  return lines.filter((_, index) => !drop.has(index)).join('\n')
}

/** `serverName` values declared by MCP rows of this patch (own inserts and legacy rows). */
export function patchServerNames(text, exceptId) {
  const { lines, rows } = parsePatchRows(text)
  const names = []
  for (const row of rows) {
    const id = row.insert ? row.inserted[0]?.id : row.id
    if (!(ownInsert(row) || legacyRow(row)) || id === exceptId) continue
    for (let line = row.start; line <= row.end; line++) {
      const match = /^\s+serverName:\s*(.+)$/.exec(lines[line])
      if (match) { names.push(scalar(match[1])); break }
    }
  }
  return names
}

/**
 * Turn legacy top-level MCP rows into `insert:` blocks, keeping the first row
 * per server name and dropping later duplicates (which could never load).
 * @param {string} text - the patch.
 * @param {string[]} liveIds - ids the Loader already runs.
 * @param {string[]} liveNames - server names the Loader already runs.
 * @returns {{ text: string, converted: string[], dropped: string[] }} the repaired patch.
 */
export function repairLegacyRows(text, liveIds = [], liveNames = []) {
  const { lines, rows } = parsePatchRows(text)
  const seen = new Set(liveNames)
  for (const row of rows) {
    if (!ownInsert(row)) continue
    for (let line = row.start; line <= row.end; line++) {
      const match = /^\s+serverName:\s*(.+)$/.exec(lines[line])
      if (match) { seen.add(scalar(match[1])); break }
    }
  }
  const converted = []
  const dropped = []
  const replace = new Map()
  for (const row of rows) {
    if (!legacyRow(row) || liveIds.includes(row.id)) continue
    let name = null
    for (let line = row.start; line <= row.end; line++) {
      const match = /^\s+serverName:\s*(.+)$/.exec(lines[line])
      if (match) { name = scalar(match[1]); break }
    }
    if (name !== null && seen.has(name)) { dropped.push(row.id); replace.set(row.start, { end: row.end, lines: [] }); continue }
    if (name !== null) seen.add(name)
    converted.push(row.id)
    const block = lines.slice(row.start, row.end + 1).map((line, index) => index === 0 ? '    ' + line : line === '' ? line : '    ' + line)
    replace.set(row.start, { end: row.end, lines: ['- insert:', ...block] })
  }
  const out = []
  for (let index = 0; index < lines.length; index++) {
    const change = replace.get(index)
    if (change === undefined) { out.push(lines[index]); continue }
    out.push(...change.lines)
    index = change.end
  }
  return { text: out.join('\n'), converted, dropped }
}

/** Legacy rows still waiting for a repair, with how many are duplicates. */
export function legacySummary(text, liveIds = [], liveNames = []) {
  try {
    const { converted, dropped } = repairLegacyRows(text, liveIds, liveNames)
    return { count: converted.length + dropped.length, duplicates: dropped.length }
  } catch { return { count: 0, duplicates: 0 } }
}

/** Append one emitted row, keeping a single trailing newline. */
export function appendPatchRow(text, block) {
  const { lines } = parsePatchRows(text)
  const kept = lines.join('\n').replace(/\s+$/, '')
  return (kept === '' ? '' : kept + '\n') + block.replace(/\s+$/, '') + '\n'
}

/** The row defining one MCP entry in this patch, when the profile owns it. */
export function definingRow(text, id) {
  return parsePatchRows(text).rows.find(row => ownInsert(row, id)) ?? null
}

const PLAIN_KEY = /^[A-Za-z_][A-Za-z0-9_-]*$/

function yamlScalar(value) {
  if (isJsExpr(value)) return '!!js ' + JSON.stringify(value.__jsExpr)
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value === null || value === undefined) return 'null'
  return null
}

function yamlNode(value, indent) {
  const pad = ' '.repeat(indent)
  const flat = yamlScalar(value)
  if (flat !== null) return ' ' + flat
  if (Array.isArray(value)) {
    if (value.length === 0) return ' []'
    return '\n' + value.map(item => pad + '-' + yamlNode(item, indent + 2)).join('\n')
  }
  const keys = Object.keys(value)
  if (keys.length === 0) return ' {}'
  return '\n' + keys.map(key => pad + (PLAIN_KEY.test(key) ? key : JSON.stringify(key)) + ':' + yamlNode(value[key], indent + 2)).join('\n')
}

/**
 * Emit one profile row as block YAML. Strings are double-quoted JSON (valid
 * YAML), and `!!js` expressions keep their tag.
 * @param {{ id: string, disabled?: boolean, config: object }} row - the row.
 * @returns {string} the YAML text.
 */
export function emitMcpRow({ id, disabled, config }) {
  // A new Loader entry must be inserted: a top-level row naming an unknown id
  // is only an override, which the Loader skips with a warning.
  return '- insert:\n'
    + '    - id: ' + id + '\n'
    + "      name: '" + MCP_MODULE + "'\n"
    + (disabled ? '      disabled: true\n' : '')
    + '      config:' + yamlNode(config, 8) + '\n'
}

/* ------------------------------------------------------------------ *
 * Runtime view
 * ------------------------------------------------------------------ */

/** Optional service lookup that never trips the inject fence. */
function service(ctx, name) {
  try { return typeof ctx?.get === 'function' ? ctx.get(name) : undefined } catch { return undefined }
}

/**
 * Tools the unscoped view offers. DSH 0.4's `ctx.tools` lists them with
 * `getAll()`; `definitions()` is the pre-0.2 name. A missing root registry
 * throws, which reads as no tools.
 */
function registeredTools(ctx) {
  const tools = service(ctx, 'tools')
  try {
    const list = typeof tools?.getAll === 'function' ? tools.getAll() : tools?.definitions?.()
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

/** Every Loader entry running the MCP client. */
function mcpEntries(ctx) {
  const loader = service(ctx, 'loader')
  if (typeof loader?.entries !== 'function') return []
  return [...loader.entries()].filter(entry => !entry.options?.group && entry.options?.name === MCP_MODULE)
}

/** Loader entries of one module. */
function moduleEntries(ctx, name) {
  const loader = service(ctx, 'loader')
  if (typeof loader?.entries !== 'function') return []
  return [...loader.entries()].filter(entry => !entry.options?.group && entry.options?.name === name)
}

/** Built-in manager status mapped to this page's states. */
function managedState(status) {
  const lastError = status?.lastError ?? status?.result?.error ?? undefined
  const diagnostic = lastError === undefined ? {} : { diagnostic: String(lastError?.message ?? lastError) }
  switch (status?.state) {
    case 'connected': return { state: 'active' }
    case 'disabled': return { state: 'disabled' }
    case 'connecting': return { state: 'loading' }
    case 'reconnecting': return { state: 'loading', ...diagnostic }
    case 'waiting-credentials':
    case 'waiting-authorization': return { state: 'waiting', ...diagnostic }
    case 'closed': return { state: 'stopped', ...diagnostic }
    default: return { state: 'failed', ...diagnostic }
  }
}

/** Names only: the page never edits these servers, so values stay on the host. */
function maskValues(dict) {
  return dict !== null && typeof dict === 'object' ? Object.fromEntries(Object.keys(dict).map(key => [key, ''])) : undefined
}

/**
 * Servers of DSH's built-in MCP manager: its `servers` map, its server rows
 * and servers other plugins register. Shown read-only with their live status.
 * @param {object} ctx - host context.
 * @returns {object[]} rows without tools.
 */
function managedServers(ctx) {
  let views
  try { views = service(ctx, 'mcpManager')?.list?.() ?? [] } catch { return [] }
  if (!Array.isArray(views)) return []
  const configs = new Map()
  for (const entry of moduleEntries(ctx, MCP_MANAGER_MODULE)) {
    for (const [name, config] of Object.entries(entry.options.config?.servers ?? {})) configs.set(name, config)
  }
  for (const entry of moduleEntries(ctx, MCP_MANAGER_ROW_MODULE)) {
    const config = entry.options.config
    if (typeof config?.serverName === 'string') configs.set(config.serverName, config)
  }
  return views.filter(view => typeof view?.name === 'string').map(view => {
    const config = configs.get(view.name) ?? {}
    const state = managedState(view.status)
    return {
      id: MANAGED_PREFIX + view.name,
      serverName: view.name,
      transport: config.transport ?? null,
      config: viewValue({ ...config, serverName: view.name, ...config.env ? { env: maskValues(config.env) } : {}, ...config.headers ? { headers: maskValues(config.headers) } : {}, oauth: undefined }),
      disabled: state.state === 'disabled',
      ...state,
      managed: true,
      editable: false,
    }
  })
}

/** Browser view of a raw config: expressions become `{ js }` markers. */
function viewValue(value) {
  if (isJsExpr(value)) return { js: value.__jsExpr }
  if (Array.isArray(value)) return value.map(viewValue)
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, viewValue(item)]))
  return value
}

async function readPatch(path) {
  try { return await readFile(path, 'utf8') } catch (error) { if (error?.code === 'ENOENT') return '[]\n'; throw error }
}

/**
 * List configured MCP servers with their live state and tools.
 * @param {object} ctx - host context.
 * @returns {Promise<object>} the list payload.
 */
export async function listMcp(ctx) {
  const profile = service(ctx, 'profileContext')
  const patch = typeof profile?.patchPath === 'string' ? await readPatch(profile.patchPath).catch(() => null) : null
  let rows = null
  try { rows = patch === null ? null : parsePatchRows(patch).rows } catch { rows = null }
  const definitions = registeredTools(ctx)
  const toolsOf = serverName => {
    if (serverName === null) return []
    const prefix = 'mcp__' + serverName + '__'
    return definitions
      .filter(definition => typeof definition?.name === 'string' && definition.name.startsWith(prefix))
      .map(definition => ({ name: definition.name.slice(prefix.length), description: typeof definition.description === 'string' ? definition.description : '' }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }
  const servers = managedServers(ctx).map(server => ({ ...server, tools: toolsOf(server.serverName) }))
  for (const entry of mcpEntries(ctx)) {
    const id = entry.options.id
    const raw = entry.options.config ?? {}
    const fiber = entry.fiber
    let state = entry.disabled ? 'disabled' : fiber === undefined ? 'stopped' : FIBER_PHASE[fiber.state] ?? 'stopped'
    if (state === 'disposed' || state === 'unloading') state = 'stopped'
    let diagnostic
    if (state === 'failed') {
      try { await fiber.await() } catch (error) { diagnostic = String(error?.message ?? error) }
    }
    const serverName = typeof raw.serverName === 'string' ? raw.serverName : null
    servers.push({
      id,
      serverName,
      transport: raw.transport ?? null,
      config: viewValue(raw),
      disabled: entry.disabled === true,
      state,
      ...diagnostic === undefined ? {} : { diagnostic },
      tools: toolsOf(serverName),
      ...raw.toolLoading === 'on-demand' ? { onDemand: true } : {},
      editable: rows !== null && rows.some(row => ownInsert(row, id)),
    })
  }
  servers.sort((a, b) => String(a.serverName ?? a.id).localeCompare(String(b.serverName ?? b.id)))
  return {
    ok: true,
    available: patch !== null && rows !== null,
    live: service(ctx, 'hmr') !== undefined,
    patchPath: profile?.patchPath ?? null,
    legacy: patch === null ? { count: 0, duplicates: 0 } : legacySummary(patch, servers.map(server => server.id), servers.map(server => server.serverName).filter(Boolean)),
    servers,
  }
}

/** Live MCP entries as plain rows: id, raw config, disabled flag, server name. */
export function mcpEntryViews(ctx) {
  // Built-in manager servers take part so names never clash and discovery
  // reports them as already in DSH; writes to them are refused.
  const managed = managedServers(ctx).map(({ id, config, disabled, serverName }) => ({ id, config, disabled, serverName, managed: true }))
  return [...managed, ...mcpEntries(ctx).map(entry => ({
    id: entry.options.id,
    config: entry.options.config ?? {},
    disabled: entry.disabled === true,
    serverName: typeof entry.options.config?.serverName === 'string' ? entry.options.config.serverName : null,
  }))]
}

/** Restart one built-in manager server (its reconnect budget resets). */
async function restartManaged(ctx, id) {
  const manager = service(ctx, 'mcpManager')
  const name = String(id ?? '').startsWith(MANAGED_PREFIX) ? String(id).slice(MANAGED_PREFIX.length) : null
  if (name === null || typeof manager?.restart !== 'function' || !manager.list().some(view => view.name === name)) fail('unknown-mcp-server')
  await manager.restart(name)
  return { id }
}

/* ------------------------------------------------------------------ *
 * Writes
 * ------------------------------------------------------------------ */

let writeQueue = Promise.resolve()

async function writeAtomic(path, text) {
  let mode = 0o600
  try { mode = (await stat(path)).mode & 0o777 } catch { /* new file */ }
  const temporary = path + '.' + randomBytes(6).toString('hex') + '.tmp'
  try {
    await writeFile(temporary, text, { mode })
    await rename(temporary, path)
  } finally {
    await unlink(temporary).catch(() => {})
  }
}

/** A fresh entry id derived from the server name. */
function freshId(text, serverName, taken) {
  const used = new Set([...taken, ...parsePatchRows(text).rows.flatMap(row => [row.id, ...row.inserted.map(item => item.id)]).filter(Boolean)])
  const base = ('mcp-' + serverName).slice(0, 60)
  if (!used.has(base)) return base
  for (let index = 2; ; index++) if (!used.has(base + '-' + index)) return base + '-' + index
}

/**
 * Compute the next patch text for one request. Pure apart from its inputs.
 * @param {string} text - current patch.
 * @param {object} request - the mutation.
 * @param {{ id: string, config: object, disabled: boolean, serverName: string | null }[]} entries - live MCP entries.
 * @returns {{ text: string, id: string }} the next patch and the affected id.
 */
export function planMcpChange(text, request, entries) {
  const action = request?.action
  if (action === 'create') {
    const config = validateMcpConfig(request.config)
    // Rows saved but not (yet) running count too, so a retry never duplicates them.
    if (entries.some(entry => entry.serverName === config.serverName) || patchServerNames(text).includes(config.serverName)) fail('duplicate-server-name')
    const id = freshId(text, config.serverName, entries.map(entry => entry.id))
    return { id, text: appendPatchRow(text, emitMcpRow({ id, config })) }
  }
  if (action === 'import') {
    // Each item is created like a manual entry, against the growing list.
    let next = text
    const known = [...entries]
    const ids = []
    for (const item of request.items ?? []) {
      const plan = planMcpChange(next, { action: 'create', config: item.config }, known)
      next = item.disabled ? appendPatchRow(removePatchRows(plan.text, plan.id), emitMcpRow({ id: plan.id, disabled: true, config: validateMcpConfig(item.config) })) : plan.text
      known.push({ id: plan.id, serverName: item.config.serverName, config: item.config, disabled: !!item.disabled })
      ids.push(plan.id)
    }
    if (ids.length === 0) fail('nothing-to-import')
    return { id: ids[0], ids, text: next }
  }
  if (action === 'repair') {
    const repaired = repairLegacyRows(text, entries.map(entry => entry.id), entries.map(entry => entry.serverName).filter(Boolean))
    if (repaired.converted.length + repaired.dropped.length === 0) fail('nothing-to-repair')
    return { id: repaired.converted[0] ?? null, ids: repaired.converted, dropped: repaired.dropped, text: repaired.text }
  }
  const id = request?.id
  if (typeof id === 'string' && id.startsWith(MANAGED_PREFIX) && entries.some(row => row.id === id)) fail('mcp-server-read-only')
  if (typeof id !== 'string' || !ENTRY_ID_PATTERN.test(id)) fail('unknown-mcp-server')
  const entry = entries.find(row => row.id === id)
  if (entry === undefined) fail('unknown-mcp-server')
  if (definingRow(text, id) === null) fail('mcp-server-read-only')
  const without = removePatchRows(text, id)
  if (action === 'delete') return { id, text: without }
  if (action === 'enable' || action === 'disable') {
    return { id, text: appendPatchRow(without, emitMcpRow({ id, disabled: action === 'disable', config: entry.config })) }
  }
  if (action === 'update') {
    const edited = validateMcpConfig(request.config)
    if (entries.some(row => row.id !== id && row.serverName === edited.serverName) || patchServerNames(text, id).includes(edited.serverName)) fail('duplicate-server-name')
    return { id, text: appendPatchRow(without, emitMcpRow({ id, disabled: entry.disabled, config: mergeMcpConfig(entry.config, edited) })) }
  }
  fail('invalid-mcp-action')
}

/**
 * Resolve an import request against a fresh discovery: the browser names
 * candidates by key and may rename them, but configs (and their secrets) are
 * re-read from the source files on the host.
 * @param {object} request - `{ items: [{ key, serverName? }] }`.
 * @param {object[]} entries - live MCP entries.
 * @param {{ cwd?: string | null }} options - workspace for project-scoped sources.
 * @returns {Promise<object>} an `import` plan request.
 */
async function importRequest(request, entries, options) {
  const items = Array.isArray(request.items) ? request.items : []
  if (items.length === 0 || items.length > 100) fail('nothing-to-import')
  const { candidates } = await discoverMcp({ ...options, existing: entries, withConfig: true })
  return {
    action: 'import',
    items: items.map(item => {
      const candidate = candidates.find(row => row.key === item?.key)
      if (candidate === undefined) fail('unknown-mcp-candidate')
      if (!candidate.supported) fail('mcp-transport-unsupported')
      if (candidate.imported !== null) fail('mcp-already-imported')
      const serverName = typeof item.serverName === 'string' && item.serverName.trim() !== '' ? item.serverName.trim() : candidate.serverName
      return { config: { ...candidate.config, serverName }, disabled: candidate.disabled }
    }),
  }
}

/**
 * Apply one mutation: save the patch, then reconcile the live profile.
 * @param {object} ctx - host context.
 * @param {object} request - `{ action, id?, config? }`.
 * @returns {Promise<object>} the outcome with the refreshed list.
 */
export function mutateMcp(ctx, request, options = {}) {
  const run = async () => {
    if (request?.action === 'restart') {
      const outcome = await restartManaged(ctx, request.id)
      return { ok: true, ...outcome, applied: 'live', warnings: [], ...await listMcp(ctx) }
    }
    const profile = service(ctx, 'profileContext')
    if (typeof profile?.patchPath !== 'string') fail('profile-unavailable')
    const path = profile.patchPath
    const hmr = service(ctx, 'hmr')
    const apply = async () => {
      const before = await readPatch(path)
      const entries = mcpEntryViews(ctx)
      const plan = planMcpChange(before, request?.action === 'import' ? await importRequest(request, entries, options) : request, entries)
      await writeAtomic(path, plan.text)
      if (typeof hmr?.reconcileProfile !== 'function') return { id: plan.id, ...plan.ids ? { ids: plan.ids } : {}, applied: 'restart', warnings: [] }
      try {
        const outcome = await hmr.reconcileProfile([])
        const restart = outcome?.restartReason ?? outcome?.pending?.[0]?.reason
        // Verify instead of trusting the write: every entry this change adds
        // must now exist in the Loader, or the change did not take effect.
        const added = ['create', 'import', 'repair'].includes(request?.action) ? (plan.ids ?? [plan.id]).filter(Boolean) : []
        const live = new Set(mcpEntries(ctx).map(entry => entry.options.id))
        if (restart === undefined && added.some(id => !live.has(id))) throw new Error('mcp-not-applied')
        return { id: plan.id, ...plan.ids ? { ids: plan.ids } : {}, applied: restart === undefined ? 'live' : 'restart', warnings: outcome?.warnings ?? [], ...restart === undefined ? {} : { restartReason: String(restart) } }
      } catch (error) {
        // An unappliable profile must not stay on disk.
        await writeAtomic(path, before)
        try { await hmr.reconcileProfile([]) } catch { /* the previous profile was already running */ }
        throw error
      }
    }
    const outcome = typeof hmr?.runExclusive === 'function' ? await hmr.runExclusive(apply) : await apply()
    return { ok: true, ...outcome, ...await listMcp(ctx) }
  }
  const pending = writeQueue.catch(() => {}).then(run)
  writeQueue = pending
  return pending.catch(error => ({ ok: false, error: String(error?.message ?? error) }))
}
