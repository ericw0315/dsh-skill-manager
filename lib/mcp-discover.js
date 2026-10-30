/**
 * Discover MCP servers configured for other local agents and convert them to
 * DSH `@deepseek-ai/dsh-mcp-client` configs.
 *
 * Sources are read-only: Claude Code (user and project scopes), Claude
 * Desktop, Cursor, Codex, Gemini CLI, VS Code and Windsurf. Discovery returns
 * only names, commands/URLs and the NAMES of environment variables and
 * headers; values never leave the host. Import re-reads the source file.
 */
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { SERVER_NAME_PATTERN } from './mcp.js'

/* ------------------------------------------------------------------ *
 * Minimal TOML (the subset Codex writes)
 * ------------------------------------------------------------------ */

/**
 * Parse TOML tables, dotted/quoted keys, strings (basic, literal and
 * multi-line), numbers, booleans, arrays and inline tables. Array-of-tables
 * sections are skipped. Throws on syntax it does not understand.
 * @param {string} text - the TOML source.
 * @returns {object} the parsed document.
 */
export function parseToml(text) {
  const src = String(text ?? '')
  let i = 0
  const root = {}
  let table = root
  const error = message => { throw new Error('toml: ' + message + ' at ' + i) }
  const skipInline = () => {
    for (;;) {
      while (src[i] === ' ' || src[i] === '\t') i++
      if (src[i] === '#') { while (i < src.length && src[i] !== '\n') i++ }
      return
    }
  }
  const skipAll = () => {
    for (;;) {
      skipInline()
      if (src[i] === '\n' || src[i] === '\r') { i++; continue }
      return
    }
  }
  const basicEscape = () => {
    const c = src[i++]
    const map = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' }
    if (c in map) return map[c]
    if (c === 'u' || c === 'U') {
      const length = c === 'u' ? 4 : 8
      const code = parseInt(src.slice(i, i + length), 16)
      if (Number.isNaN(code)) error('bad unicode escape')
      i += length
      return String.fromCodePoint(code)
    }
    if (c === '\n' || c === ' ' || c === '\t' || c === '\r') {
      // Line-ending backslash in multi-line strings trims the following whitespace.
      i--
      while (/[\s]/.test(src[i] ?? '')) i++
      return ''
    }
    error('bad escape')
  }
  const string = () => {
    if (src.startsWith('"""', i)) {
      i += 3
      if (src[i] === '\n') i++
      else if (src.startsWith('\r\n', i)) i += 2
      let out = ''
      while (!src.startsWith('"""', i) || src.startsWith('""""', i)) {
        if (i >= src.length) error('unterminated string')
        if (src[i] === '\\') { i++; out += basicEscape() } else out += src[i++]
      }
      i += 3
      return out
    }
    if (src.startsWith("'''", i)) {
      i += 3
      if (src[i] === '\n') i++
      const end = src.indexOf("'''", i)
      if (end === -1) error('unterminated string')
      const out = src.slice(i, end)
      i = end + 3
      return out
    }
    if (src[i] === '"') {
      i++
      let out = ''
      while (src[i] !== '"') {
        if (i >= src.length || src[i] === '\n') error('unterminated string')
        if (src[i] === '\\') { i++; out += basicEscape() } else out += src[i++]
      }
      i++
      return out
    }
    if (src[i] === "'") {
      const end = src.indexOf("'", i + 1)
      if (end === -1 || src.slice(i, end).includes('\n')) error('unterminated string')
      const out = src.slice(i + 1, end)
      i = end + 1
      return out
    }
    return null
  }
  const key = () => {
    const parts = []
    for (;;) {
      skipInline()
      const quoted = src[i] === '"' || src[i] === "'" ? string() : null
      if (quoted !== null) parts.push(quoted)
      else {
        const match = /^[A-Za-z0-9_-]+/.exec(src.slice(i))
        if (match === null) error('bad key')
        parts.push(match[0])
        i += match[0].length
      }
      skipInline()
      if (src[i] !== '.') return parts
      i++
    }
  }
  const value = () => {
    skipInline()
    const text = string()
    if (text !== null) return text
    if (src[i] === '[') {
      i++
      const out = []
      for (;;) {
        skipAll()
        if (src[i] === ']') { i++; return out }
        out.push(value())
        skipAll()
        if (src[i] === ',') { i++; continue }
        if (src[i] === ']') { i++; return out }
        error('bad array')
      }
    }
    if (src[i] === '{') {
      i++
      const out = {}
      skipInline()
      if (src[i] === '}') { i++; return out }
      for (;;) {
        const path = key()
        if (src[i] !== '=') error('expected =')
        i++
        assign(out, path, value())
        skipInline()
        if (src[i] === ',') { i++; continue }
        if (src[i] === '}') { i++; return out }
        error('bad inline table')
      }
    }
    const match = /^[^\s,\]}#]+/.exec(src.slice(i))
    if (match === null) error('bad value')
    i += match[0].length
    const raw = match[0]
    if (raw === 'true') return true
    if (raw === 'false') return false
    const number = Number(raw.replace(/_/g, ''))
    return Number.isFinite(number) && /^[+-]?(\d|0x|0o|0b|inf|nan)/i.test(raw) ? number : raw
  }
  const assign = (target, path, item) => {
    let cursor = target
    for (const part of path.slice(0, -1)) {
      if (cursor[part] === undefined) cursor[part] = {}
      if (typeof cursor[part] !== 'object' || Array.isArray(cursor[part])) error('key conflict')
      cursor = cursor[part]
    }
    cursor[path[path.length - 1]] = item
  }
  for (;;) {
    skipAll()
    if (i >= src.length) return root
    if (src[i] === '[') {
      if (src[i + 1] === '[') {
        // Array of tables: not used by MCP sections; skip its body.
        i = src.indexOf(']]', i)
        if (i === -1) error('bad array table')
        i += 2
        table = null
        continue
      }
      i++
      const path = key()
      if (src[i] !== ']') error('expected ]')
      i++
      table = root
      for (const part of path) {
        if (table[part] === undefined) table[part] = {}
        table = table[part]
        if (typeof table !== 'object' || Array.isArray(table)) error('table conflict')
      }
      continue
    }
    const path = key()
    if (src[i] !== '=') error('expected =')
    i++
    const item = value()
    if (table !== null) assign(table, path, item)
    skipInline()
    if (i < src.length && src[i] !== '\n' && src[i] !== '\r') error('trailing characters')
  }
}

/* ------------------------------------------------------------------ *
 * Conversion
 * ------------------------------------------------------------------ */

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

/**
 * Turn `${VAR}` / `${VAR:-default}` references (Claude Code and Cursor
 * syntax) into a DSH `!!js` expression built only from quoted literals and
 * `process.env` lookups. Plain values stay literal.
 * @param {string} value - the source value.
 * @returns {string | { __jsExpr: string }} the DSH value.
 */
export function envReference(value) {
  const text = String(value)
  const pattern = /\$\{(?:env:)?([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g
  if (!pattern.test(text)) return text
  pattern.lastIndex = 0
  const parts = []
  let last = 0
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parts.push(JSON.stringify(text.slice(last, match.index)))
    parts.push('(process.env.' + match[1] + ' ?? ' + JSON.stringify(match[2] ?? '') + ')')
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push(JSON.stringify(text.slice(last)))
  return { __jsExpr: parts.join(' + ') }
}

/** Whether a value is a literal (possibly secret) rather than a reference. */
function isLiteral(value) {
  return typeof value === 'string'
}

/** String dictionaries only; other shapes are dropped. */
function stringMap(value) {
  const out = {}
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') out[key] = String(item)
  }
  return out
}

/**
 * Normalize one server definition from any supported source.
 * @param {object} raw - the source entry.
 * @param {'json' | 'codex'} dialect - source dialect.
 * @returns {{ transport: string | null, config: object, disabled: boolean, reason?: string }} the conversion.
 */
export function convertServer(raw, dialect) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { transport: null, config: {}, disabled: false, reason: 'invalid' }
  const type = String(raw.type ?? raw.transport ?? '').toLowerCase()
  const disabled = raw.disabled === true || raw.enabled === false
  const url = typeof raw.url === 'string' ? raw.url : typeof raw.httpUrl === 'string' ? raw.httpUrl : typeof raw.serverUrl === 'string' ? raw.serverUrl : null
  const timeout = Number(dialect === 'codex' ? raw.tool_timeout_sec : raw.timeout) * (dialect === 'codex' ? 1000 : 1)
  const extra = Number.isInteger(timeout) && timeout >= 1000 && timeout <= 3_600_000 ? { toolCallTimeoutMs: timeout } : {}
  if (type === 'sse' || (url !== null && /\/sse\/?$/.test(url) && type !== 'http' && type !== 'streamable-http' && typeof raw.httpUrl !== 'string')) {
    return { transport: 'sse', config: { url }, disabled, reason: 'sse-unsupported' }
  }
  if (typeof raw.command === 'string' && raw.command.trim() !== '' && type !== 'http' && type !== 'streamable-http') {
    const env = {}
    for (const [key, item] of Object.entries(stringMap(raw.env))) if (ENV_NAME.test(key)) env[key] = envReference(item)
    // Codex forwards named variables from its own environment.
    if (dialect === 'codex' && Array.isArray(raw.env_vars)) {
      for (const name of raw.env_vars) if (typeof name === 'string' && ENV_NAME.test(name) && env[name] === undefined) env[name] = { __jsExpr: 'process.env.' + name + ' ?? ""' }
    }
    const args = Array.isArray(raw.args) ? raw.args.filter(arg => typeof arg === 'string' || typeof arg === 'number').map(String) : []
    return {
      transport: 'stdio', disabled,
      config: { transport: 'stdio', command: raw.command.trim(), args, env, ...typeof raw.cwd === 'string' && raw.cwd.trim() !== '' ? { cwd: raw.cwd.trim() } : {}, ...extra },
    }
  }
  if (url !== null) {
    const headers = {}
    for (const [key, item] of Object.entries(stringMap(dialect === 'codex' ? raw.http_headers : raw.headers))) headers[key] = envReference(item)
    if (dialect === 'codex') {
      for (const [key, name] of Object.entries(stringMap(raw.env_http_headers))) if (ENV_NAME.test(name)) headers[key] = { __jsExpr: 'process.env.' + name + ' ?? ""' }
      if (typeof raw.bearer_token_env_var === 'string' && ENV_NAME.test(raw.bearer_token_env_var)) {
        headers.Authorization = { __jsExpr: '"Bearer " + (process.env.' + raw.bearer_token_env_var + ' ?? "")' }
      }
    }
    return { transport: 'streamable-http', disabled, config: { transport: 'streamable-http', url, headers, ...extra } }
  }
  return { transport: null, config: {}, disabled, reason: 'invalid' }
}

/** A DSH-valid server name derived from the source name. */
export function suggestServerName(name) {
  const cleaned = String(name ?? '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32)
  return SERVER_NAME_PATTERN.test(cleaned) ? cleaned : 'mcp-server'
}

/** Identity used to merge the same server listed by several agents. */
export function fingerprint(config) {
  if (config.transport === 'stdio') return 'stdio\0' + config.command + '\0' + JSON.stringify(config.args ?? [])
  return String(config.transport) + '\0' + String(config.url ?? '').replace(/\/+$/, '')
}

/* ------------------------------------------------------------------ *
 * Sources
 * ------------------------------------------------------------------ */

/** OS application-data directory (Claude Desktop, VS Code). */
function appData(home, platform, env) {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support')
  if (platform === 'win32') return env.APPDATA ?? join(home, 'AppData', 'Roaming')
  return env.XDG_CONFIG_HOME ?? join(home, '.config')
}

/**
 * Every source file this discovery reads, in priority order.
 * @param {{ home?: string, cwd?: string | null, platform?: string, env?: object }} options - environment.
 * @returns {{ id: string, label: string, path: string, dialect: string, select: Function }[]} the sources.
 */
export function discoverySources({ home = homedir(), cwd = null, platform = process.platform, env = process.env } = {}) {
  const data = appData(home, platform, env)
  const servers = key => document => document?.[key]
  const sources = [
    { id: 'claude-code', label: 'Claude Code', path: join(home, '.claude.json'), dialect: 'json', select: servers('mcpServers') },
  ]
  if (cwd) {
    sources.push(
      { id: 'claude-code-local', label: 'Claude Code', path: join(home, '.claude.json'), dialect: 'json', scope: 'local', select: document => document?.projects?.[cwd]?.mcpServers },
      { id: 'claude-code-project', label: 'Claude Code', path: join(cwd, '.mcp.json'), dialect: 'json', scope: 'project', select: servers('mcpServers') },
    )
  }
  sources.push(
    { id: 'claude-desktop', label: 'Claude Desktop', path: join(data, 'Claude', 'claude_desktop_config.json'), dialect: 'json', select: servers('mcpServers') },
    { id: 'cursor', label: 'Cursor', path: join(home, '.cursor', 'mcp.json'), dialect: 'json', select: servers('mcpServers') },
  )
  if (cwd) sources.push({ id: 'cursor-project', label: 'Cursor', path: join(cwd, '.cursor', 'mcp.json'), dialect: 'json', scope: 'project', select: servers('mcpServers') })
  sources.push(
    { id: 'codex', label: 'Codex', path: join(env.CODEX_HOME ?? join(home, '.codex'), 'config.toml'), dialect: 'codex', select: document => document?.mcp_servers },
    { id: 'gemini', label: 'Gemini CLI', path: join(home, '.gemini', 'settings.json'), dialect: 'json', select: servers('mcpServers') },
    { id: 'vscode', label: 'VS Code', path: join(data, 'Code', 'User', 'mcp.json'), dialect: 'json', select: servers('servers') },
  )
  if (cwd) sources.push({ id: 'vscode-project', label: 'VS Code', path: join(cwd, '.vscode', 'mcp.json'), dialect: 'json', scope: 'project', select: servers('servers') })
  sources.push({ id: 'windsurf', label: 'Windsurf', path: join(home, '.codeium', 'windsurf', 'mcp_config.json'), dialect: 'json', select: servers('mcpServers') })
  return sources
}

/** JSON with comments and trailing commas (VS Code style files). */
function parseJsonc(text) {
  try { return JSON.parse(text) } catch { /* fall back to a JSONC pass */ }
  let out = ''
  for (let index = 0; index < text.length; index++) {
    const c = text[index]
    if (c === '"') {
      const start = index
      for (index++; index < text.length && text[index] !== '"'; index++) if (text[index] === '\\') index++
      out += text.slice(start, index + 1)
    } else if (c === '/' && text[index + 1] === '/') { while (index < text.length && text[index] !== '\n') index++; out += '\n' }
    else if (c === '/' && text[index + 1] === '*') { index = text.indexOf('*/', index + 2); if (index === -1) break; index++ }
    else out += c
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'))
}

/**
 * Read every source and return converted candidates, merged by identity.
 * Values of env/headers stay on the host unless `withConfig` is set.
 * @param {{ home?: string, cwd?: string | null, platform?: string, env?: object, existing?: object[], withConfig?: boolean, read?: Function }} options - environment and current DSH servers.
 * @returns {Promise<{ sources: object[], candidates: object[] }>} the discovery.
 */
export async function discoverMcp(options = {}) {
  const read = options.read ?? (path => readFile(path, 'utf8'))
  const existing = (options.existing ?? []).filter(server => server?.config)
  const takenNames = new Set(existing.map(server => server.serverName).filter(Boolean))
  const existingPrints = new Map(existing.map(server => [fingerprint(server.config), server.serverName]))
  const cache = new Map()
  const sources = []
  const merged = new Map()
  for (const source of discoverySources(options)) {
    let document
    const report = { id: source.id, agent: source.label, label: source.label, path: source.path, scope: source.scope ?? 'user', found: false, count: 0 }
    try {
      if (!cache.has(source.path)) cache.set(source.path, read(source.path).then(text => source.dialect === 'codex' ? parseToml(text) : parseJsonc(text)))
      document = await cache.get(source.path)
      report.found = true
    } catch (error) {
      if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') { report.found = true; report.error = String(error?.message ?? error).slice(0, 200) }
      sources.push(report)
      continue
    }
    const servers = source.select(document)
    if (servers !== null && typeof servers === 'object' && !Array.isArray(servers)) {
      for (const [name, raw] of Object.entries(servers)) {
        const converted = convertServer(raw, source.dialect)
        report.count += 1
        const key = converted.transport === null || converted.transport === 'sse' ? source.id + '\0' + name : fingerprint(converted.config)
        const origin = { source: source.id, agent: source.label, label: source.label, scope: source.scope ?? 'user', path: source.path, name }
        const known = merged.get(key)
        if (known !== undefined) { known.origins.push(origin); continue }
        const env = converted.config.env ?? {}
        const headers = converted.config.headers ?? {}
        merged.set(key, {
          key: source.id + ':' + name,
          name,
          transport: converted.transport,
          supported: converted.transport === 'stdio' || converted.transport === 'streamable-http',
          ...converted.reason ? { reason: converted.reason } : {},
          disabled: converted.disabled,
          summary: converted.transport === 'stdio' ? [converted.config.command, ...converted.config.args].join(' ') : String(converted.config.url ?? ''),
          envKeys: Object.keys(env),
          headerKeys: Object.keys(headers),
          literalSecrets: [...Object.values(env), ...Object.values(headers)].some(isLiteral),
          imported: existingPrints.get(key) ?? null,
          origins: [origin],
          ...options.withConfig ? { config: converted.config } : {},
        })
      }
    }
    sources.push(report)
  }
  // Suggest unique DSH names, never colliding with existing servers or each other.
  const used = new Set(takenNames)
  const candidates = [...merged.values()].map(candidate => {
    let suggested = suggestServerName(candidate.name)
    if (candidate.imported === null && candidate.supported) {
      const base = suggested
      for (let index = 2; used.has(suggested); index++) suggested = (base.slice(0, 32 - String(index).length - 1) + '-' + index)
      used.add(suggested)
    }
    return { ...candidate, serverName: candidate.imported ?? suggested }
  })
  candidates.sort((a, b) => Number(a.imported !== null) - Number(b.imported !== null) || Number(!a.supported) - Number(!b.supported) || a.name.localeCompare(b.name))
  return { sources, candidates }
}
