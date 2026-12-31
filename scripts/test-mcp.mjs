/** MCP management: config validation, patch-row editing and the live apply path. */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import {
  MCP_MODULE, appendPatchRow, definingRow, emitMcpRow, listMcp, mergeMcpConfig, mutateMcp,
  parsePatchRows, planMcpChange, removePatchRows, validateMcpConfig, repairLegacyRows, patchServerNames, mcpEntryViews,
} from '../lib/mcp.js'
import { apply, ROUTES } from '../lib/index.js'
import { convertServer, discoverMcp, envReference, parseToml, suggestServerName } from '../lib/mcp-discover.js'

/** Optional real YAML parser from a DSH checkout, to prove emitted rows load. */
function yamlParser() {
  // The plugin's own devDependency first (CI), then a DSH checkout or profile.
  for (const base of [process.cwd(), process.env.DSH_SOURCE_ROOT, join(process.env.HOME ?? '', '.dsh/profiles/web')].filter(Boolean)) {
    try {
      const yaml = createRequire(join(base, 'package.json'))('js-yaml')
      const js = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: data => ({ __jsExpr: data }) })
      return text => yaml.load(text, { schema: yaml.JSON_SCHEMA.extend([js]) })
    } catch { /* try the next location */ }
  }
  return null
}
const parseYaml = yamlParser()

/**
 * The Loader's patch semantics: DSH's own `applyEntryPatches` when a checkout
 * is available, else a faithful copy. Only `insert:` rows create entries; a
 * top-level row naming an unknown id is skipped with a warning.
 */
async function entryPatcher() {
  if (process.env.DSH_SOURCE_ROOT) {
    try {
      const apply = (await import(join(process.env.DSH_SOURCE_ROOT, 'vendor/include/lib/index.js'))).applyEntryPatches
      // DSH 0.4 returns `{ data, ... }`; earlier releases returned the list.
      return (...args) => { const composed = apply(...args); return Array.isArray(composed) ? composed : composed.data }
    } catch { /* use the copy */ }
  }
  return (data, patches, warn) => {
    const out = structuredClone(data)
    const map = new Map()
    const index = rows => { for (const row of rows) if (row.id) map.set(row.id, row) }
    index(out)
    for (const { id, insert, name, ...overrides } of patches ?? []) {
      if (insert) { out.push(...insert); index(insert); continue }
      const target = map.get(id)
      if (!target) { warn('patch: entry %C not found', id); continue }
      if (name && name !== target.name) continue
      Object.assign(target, overrides)
    }
    return out
  }
}
const applyEntryPatches = await entryPatcher()

const PATCH = `# Temporarily disabled: something unrelated.
- id: ui-theme
  name: "@deepseek-ai/dsh-client-ui-theme"
  config:
    preference: system
- insert:
    - id: mcp-docs
      name: '${MCP_MODULE}'
      config:
        serverName: docs
        transport: stdio
        command: npx
        args: ['-y', 'docs-server']
        env:
          TOKEN: !!js process.env.DOCS_TOKEN
        reconnect:
          enabled: false
# keep this comment
- id: modlens
  disabled: true
- insert:
    - id: nested
      name: other
`

function testValidation() {
  assert.deepEqual(validateMcpConfig({ serverName: ' gh ', transport: 'stdio', command: ' npx ', args: ['-y', 'x'], env: { GITHUB_TOKEN: { __jsExpr: 'process.env.T' } }, cwd: '' }),
    { serverName: 'gh', transport: 'stdio', command: 'npx', args: ['-y', 'x'], env: { GITHUB_TOKEN: { __jsExpr: 'process.env.T' } } })
  assert.deepEqual(validateMcpConfig({ serverName: 'web', transport: 'streamable-http', url: 'http://localhost:3000/mcp', headers: { Authorization: 'Bearer x' }, toolCallTimeoutMs: '30000' }),
    { serverName: 'web', transport: 'streamable-http', url: 'http://localhost:3000/mcp', headers: { Authorization: 'Bearer x' }, toolCallTimeoutMs: 30000 })
  const bad = [
    [{ serverName: 'has space', transport: 'stdio', command: 'x' }, 'invalid-server-name'],
    [{ serverName: 'a'.repeat(33), transport: 'stdio', command: 'x' }, 'invalid-server-name'],
    [{ serverName: 'ok', transport: 'sse', command: 'x' }, 'invalid-mcp-transport'],
    [{ serverName: 'ok', transport: 'stdio', command: '  ' }, 'mcp-command-required'],
    [{ serverName: 'ok', transport: 'stdio', command: 'x', args: [1] }, 'invalid-mcp-args'],
    [{ serverName: 'ok', transport: 'stdio', command: 'x', env: { '1BAD': 'v' } }, 'invalid-mcp-env'],
    [{ serverName: 'ok', transport: 'stdio', command: 'x', env: { OK: 5 } }, 'invalid-mcp-env'],
    [{ serverName: 'ok', transport: 'streamable-http', url: 'file:///etc/passwd' }, 'invalid-mcp-url'],
    [{ serverName: 'ok', transport: 'streamable-http', url: 'not a url' }, 'invalid-mcp-url'],
    [{ serverName: 'ok', transport: 'streamable-http', url: 'https://x', headers: { 'bad header': 'v' } }, 'invalid-mcp-headers'],
    [{ serverName: 'ok', transport: 'stdio', command: 'x', toolCallTimeoutMs: 5 }, 'invalid-mcp-timeout'],
  ]
  for (const [input, code] of bad) assert.throws(() => validateMcpConfig(input), new RegExp(code), JSON.stringify(input))
  // Untouched keys survive; switching transport drops the other transport's fields.
  assert.deepEqual(mergeMcpConfig({ serverName: 'a', transport: 'stdio', command: 'x', args: [], env: {}, reconnect: { enabled: false }, toolCallTimeoutMs: 9000 },
    { serverName: 'a', transport: 'streamable-http', url: 'https://x', headers: {} }),
  { serverName: 'a', transport: 'streamable-http', url: 'https://x', headers: {}, reconnect: { enabled: false } })
  console.log('ok  mcp config: validation, refusals and merge')
}

function testPatchText() {
  const { rows } = parsePatchRows(PATCH)
  assert.deepEqual(rows.map(row => [row.id, row.name, row.insert, row.inserted]), [
    ['ui-theme', '@deepseek-ai/dsh-client-ui-theme', false, []],
    [null, null, true, [{ id: 'mcp-docs', name: MCP_MODULE }]],
    ['modlens', null, false, []],
    [null, null, true, [{ id: 'nested', name: 'other' }]],
  ])
  assert.ok(definingRow(PATCH, 'mcp-docs'))
  assert.equal(definingRow(PATCH, 'ui-theme'), null, 'only MCP client rows are managed')
  const removed = removePatchRows(PATCH, 'mcp-docs')
  assert.ok(!removed.includes('docs-server'))
  for (const kept of ['# Temporarily disabled', 'preference: system', '# keep this comment', '- id: modlens', '- insert:', 'name: other']) assert.ok(removed.includes(kept), kept)
  assert.equal(removePatchRows(PATCH, 'nested'), PATCH, 'insert blocks this plugin did not write are never removed')
  const shared = PATCH + `- insert:\n    - id: mcp-a\n      name: '${MCP_MODULE}'\n    - id: mcp-b\n      name: '${MCP_MODULE}'\n`
  assert.equal(definingRow(shared, 'mcp-a'), null, 'a hand-written block with several entries stays read-only')
  assert.equal(removePatchRows(shared, 'mcp-a'), shared)
  assert.deepEqual(parsePatchRows('[]\n').rows, [])
  assert.equal(appendPatchRow('[]\n', '- id: x\n  name: y\n'), '- id: x\n  name: y\n', 'an empty flow list becomes a block list')
  assert.equal(appendPatchRow('# only a comment\n[]\n', '- id: x\n'), '# only a comment\n- id: x\n')
  assert.throws(() => parsePatchRows('[{id: a}]'), /unsupported-patch-format/)

  const row = emitMcpRow({ id: 'mcp-web', disabled: true, config: {
    serverName: 'web', transport: 'streamable-http', url: 'https://example.com/mcp?a=1#x',
    headers: { Authorization: { __jsExpr: '`Bearer ${process.env.T}`' }, 'X-Quote': 'it\'s "q": #1' },
    args: [], reconnect: { enabled: false, maxAttempts: 3 },
  } })
  assert.match(row, /^- insert:\n    - id: mcp-web\n      name: '@deepseek-ai\/dsh-mcp-client'\n      disabled: true\n      config:\n/, 'new entries are inserted, never written as overrides')
  if (parseYaml !== null) {
    const parsed = parseYaml(appendPatchRow(PATCH, row))
    const warnings = []
    const composed = applyEntryPatches([{ id: 'ui-theme', name: '@deepseek-ai/dsh-client-ui-theme' }, { id: 'modlens', name: 'modlens' }], parsed, (...args) => warnings.push(args))
    assert.deepEqual(warnings, [], 'the patch composes without skipped rows')
    const written = composed.find(item => item?.id === 'mcp-web')
    assert.deepEqual(written, { id: 'mcp-web', name: MCP_MODULE, disabled: true, config: {
      serverName: 'web', transport: 'streamable-http', url: 'https://example.com/mcp?a=1#x',
      headers: { Authorization: { __jsExpr: '`Bearer ${process.env.T}`' }, 'X-Quote': 'it\'s "q": #1' },
      args: [], reconnect: { enabled: false, maxAttempts: 3 },
    } }, 'emitted rows round-trip through a real YAML parser, including !!js')
    assert.equal(composed.find(item => item?.id === 'ui-theme').config.preference, 'system')
    assert.ok(composed.some(item => item.id === 'mcp-docs'), 'the inserted MCP entry is part of the composition')
  }
  console.log('ok  patch rows: parse, remove, append and emit' + (parseYaml === null ? ' (no YAML parser for round-trip)' : ' with YAML round-trip'))
}

function testPlan() {
  const entries = [{ id: 'mcp-docs', serverName: 'docs', disabled: false, config: { serverName: 'docs', transport: 'stdio', command: 'npx', args: ['-y', 'docs-server'], env: { TOKEN: { __jsExpr: 'process.env.DOCS_TOKEN' } }, reconnect: { enabled: false } } },
    { id: 'bundle-mcp', serverName: 'bundled', disabled: false, config: { serverName: 'bundled', transport: 'stdio', command: 'x' } }]
  const created = planMcpChange(PATCH, { action: 'create', config: { serverName: 'gh', transport: 'stdio', command: 'npx' } }, entries)
  assert.equal(created.id, 'mcp-gh')
  assert.ok(created.text.endsWith("- insert:\n    - id: mcp-gh\n      name: '@deepseek-ai/dsh-mcp-client'\n      config:\n        serverName: \"gh\"\n        transport: \"stdio\"\n        command: \"npx\"\n        args: []\n        env: {}\n"))
  assert.throws(() => planMcpChange(created.text, { action: 'create', config: { serverName: 'gh', transport: 'stdio', command: 'npx' } }, entries), /duplicate-server-name/,
    'a saved server that is not running yet still blocks a duplicate')
  assert.equal(planMcpChange(PATCH + '- id: mcp-gh\n  disabled: true\n', { action: 'create', config: { serverName: 'gh', transport: 'stdio', command: 'x' } }, entries).id, 'mcp-gh-2', 'ids never collide with other rows')
  assert.throws(() => planMcpChange(PATCH, { action: 'create', config: { serverName: 'docs', transport: 'stdio', command: 'x' } }, entries), /duplicate-server-name/)
  assert.throws(() => planMcpChange(PATCH, { action: 'delete', id: 'bundle-mcp' }, entries), /mcp-server-read-only/)
  assert.throws(() => planMcpChange(PATCH, { action: 'delete', id: 'ghost' }, entries), /unknown-mcp-server/)
  assert.throws(() => planMcpChange(PATCH, { action: 'delete', id: '../x' }, entries), /unknown-mcp-server/)
  assert.throws(() => planMcpChange(PATCH, { action: 'explode', id: 'mcp-docs' }, entries), /invalid-mcp-action/)
  assert.throws(() => planMcpChange(PATCH, { action: 'update', id: 'mcp-docs', config: { serverName: 'bundled', transport: 'stdio', command: 'x' } }, entries), /duplicate-server-name/)

  const disabled = planMcpChange(PATCH, { action: 'disable', id: 'mcp-docs' }, entries).text
  assert.ok(disabled.includes('      disabled: true\n'))
  assert.ok(disabled.includes('!!js "process.env.DOCS_TOKEN"'), 'expressions are preserved, never resolved into secrets')
  assert.ok(disabled.includes('# keep this comment'))
  const updated = planMcpChange(PATCH, { action: 'update', id: 'mcp-docs', config: { serverName: 'docs', transport: 'stdio', command: 'uvx', args: ['docs'], env: { TOKEN: { __jsExpr: 'process.env.DOCS_TOKEN' } } } }, entries).text
  assert.ok(updated.includes('command: "uvx"') && updated.includes('enabled: false'), 'edits keep untouched keys such as reconnect')
  assert.ok(!planMcpChange(PATCH, { action: 'delete', id: 'mcp-docs' }, entries).text.includes('mcp-docs'))
  if (parseYaml !== null) for (const text of [created.text, disabled, updated]) assert.ok(Array.isArray(parseYaml(text)))

  // Rows written by 0.7.x without `insert:` never loaded; repair converts them once per server.
  const legacy = `- id: ui-theme\n  name: x\n- id: mcp-dw-platform\n  name: '${MCP_MODULE}'\n  config:\n    serverName: "dw-platform"\n    transport: "stdio"\n    command: "skynet-mcp"\n    args:\n      - "proxy"\n    env: {}\n`
    + `- id: mcp-dw-platform-2\n  name: '${MCP_MODULE}'\n  config:\n    serverName: "dw-platform"\n    transport: "stdio"\n    command: "skynet-mcp"\n    env: {}\n`
    + `- id: mcp-pmp\n  name: '${MCP_MODULE}'\n  config:\n    serverName: "pmp"\n    transport: "stdio"\n    command: "pmp"\n`
  assert.deepEqual(patchServerNames(legacy), ['dw-platform', 'dw-platform', 'pmp'])
  const repaired = repairLegacyRows(legacy)
  assert.deepEqual(repaired.converted, ['mcp-dw-platform', 'mcp-pmp'])
  assert.deepEqual(repaired.dropped, ['mcp-dw-platform-2'], 'later duplicates could never load and are dropped')
  assert.ok(repaired.text.startsWith('- id: ui-theme\n  name: x\n- insert:\n    - id: mcp-dw-platform\n      name:'))
  assert.equal(repairLegacyRows(legacy, [], ['pmp']).dropped.includes('mcp-pmp'), true, 'a server already running is not added twice')
  const repairPlan = planMcpChange(legacy, { action: 'repair' }, [])
  assert.deepEqual(repairPlan.ids, ['mcp-dw-platform', 'mcp-pmp'])
  assert.throws(() => planMcpChange(repairPlan.text, { action: 'repair' }, []), /nothing-to-repair/)
  if (parseYaml !== null) {
    const composedRepair = applyEntryPatches([{ id: 'ui-theme', name: 'x' }], parseYaml(repairPlan.text), () => {})
    assert.deepEqual(composedRepair.filter(row => row.name === MCP_MODULE).map(row => [row.id, row.config.serverName]), [['mcp-dw-platform', 'dw-platform'], ['mcp-pmp', 'pmp']])
    assert.deepEqual(applyEntryPatches([{ id: 'ui-theme', name: 'x' }], parseYaml(legacy), () => {}).filter(row => row.name === MCP_MODULE), [], 'legacy rows indeed created nothing')
  }
  console.log('ok  mcp plans: insert rows, create ids, duplicates incl. saved rows, read-only rows, enable/disable, update, delete and legacy repair')
}

/** Host double: Loader entries rebuilt from the patch on each reconcile. */
function hostDouble(path, { hmr = true, failReconcile = false } = {}) {
  let entries = []
  const reconciles = []
  const rebuild = async () => {
    const text = await readFile(path, 'utf8')
    const parsed = parseYaml === null ? [] : parseYaml(text) ?? []
    const composed = applyEntryPatches([{ id: 'ui-theme', name: '@deepseek-ai/dsh-client-ui-theme' }, { id: 'modlens', name: 'modlens' }], parsed, () => {})
    entries = composed.filter(row => row?.name === MCP_MODULE).map(row => ({
      options: { id: row.id, name: row.name, config: row.config },
      disabled: row.disabled === true,
      fiber: row.disabled ? undefined : { state: row.config.command === 'broken' ? 3 : 2, await: async () => { if (row.config.command === 'broken') throw new Error('spawn broken ENOENT') } },
    }))
  }
  const services = {
    profileContext: { patchPath: path },
    loader: { entries: () => entries.values() },
    tools: { getAll: () => [{ name: 'mcp__docs__search', description: 'Search docs' }, { name: 'mcp__docs__read', description: '' }, { name: 'read', description: 'native' }] },
    ...hmr ? { hmr: {
      runExclusive: async work => work(),
      reconcileProfile: async (ids) => { reconciles.push(ids); if (failReconcile && reconciles.length === 1) throw new Error('reconcile failed'); await rebuild(); return { warnings: [], pending: [] } },
    } } : {},
  }
  return { ctx: { get: name => services[name] }, rebuild, reconciles }
}

async function testApply() {
  const dir = await mkdtemp(join(tmpdir(), 'dsm-mcp-'))
  try {
    const path = join(dir, 'cordis.patch.yml')
    await writeFile(path, PATCH, { mode: 0o600 })
    const host = hostDouble(path)
    await host.rebuild()
    const listed = await listMcp(host.ctx)
    assert.equal(listed.live, true)
    if (parseYaml !== null) {
      assert.equal(listed.servers.length, 1)
      assert.deepEqual(listed.servers[0].tools, [{ name: 'read', description: '' }, { name: 'search', description: 'Search docs' }])
      assert.deepEqual(listed.servers[0].config.env, { TOKEN: { js: 'process.env.DOCS_TOKEN' } }, 'expressions are shown, not evaluated')
      assert.equal(listed.servers[0].editable, true)
      assert.equal(listed.servers[0].state, 'active')
    }
    const created = await mutateMcp(host.ctx, { action: 'create', config: { serverName: 'broken', transport: 'stdio', command: 'broken' } })
    assert.equal(created.ok, true, JSON.stringify(created))
    assert.equal(created.applied, 'live')
    assert.equal(created.id, 'mcp-broken')
    assert.equal((await stat(path)).mode & 0o777, 0o600, 'the patch keeps its private mode')
    if (parseYaml !== null) {
      const broken = created.servers.find(server => server.id === 'mcp-broken')
      assert.equal(broken.state, 'failed')
      assert.match(broken.diagnostic, /ENOENT/)
    }
    const toggled = await mutateMcp(host.ctx, { action: 'disable', id: 'mcp-broken' })
    assert.equal(toggled.ok, true)
    if (parseYaml !== null) assert.equal(toggled.servers.find(server => server.id === 'mcp-broken').state, 'disabled')
    const removed = await mutateMcp(host.ctx, { action: 'delete', id: 'mcp-broken' })
    assert.equal(removed.ok, true)
    assert.ok(!(await readFile(path, 'utf8')).includes('mcp-broken'))
    assert.equal((await mutateMcp(host.ctx, { action: 'delete', id: 'ghost' })).error, 'unknown-mcp-server')

    // A reconciliation that does not load the new entry is a failure, not a success.
    const unchanged = await readFile(path, 'utf8')
    const deaf = { get: name => name === 'hmr' ? { runExclusive: work => work(), reconcileProfile: async () => ({ warnings: [], pending: [] }) } : host.ctx.get(name) }
    const ignored = await mutateMcp(deaf, { action: 'create', config: { serverName: 'ghost', transport: 'stdio', command: 'x' } })
    assert.equal(ignored.error, 'mcp-not-applied')
    assert.equal(await readFile(path, 'utf8'), unchanged, 'an entry the Loader did not pick up is rolled back')
    // A failed reconciliation restores the previous file.
    const before = await readFile(path, 'utf8')
    const failing = hostDouble(path, { failReconcile: true })
    await failing.rebuild()
    const failed = await mutateMcp(failing.ctx, { action: 'create', config: { serverName: 'later', transport: 'stdio', command: 'x' } })
    assert.equal(failed.ok, false)
    assert.equal(failed.error, 'reconcile failed')
    assert.equal(await readFile(path, 'utf8'), before, 'an unappliable profile never stays on disk')

    // Without HMR the change is saved for the next start.
    const cold = hostDouble(path, { hmr: false })
    const saved = await mutateMcp(cold.ctx, { action: 'create', config: { serverName: 'cold', transport: 'streamable-http', url: 'https://x/mcp' } })
    assert.equal(saved.ok, true)
    assert.equal(saved.applied, 'restart')
    assert.equal(saved.live, false)
    assert.ok((await readFile(path, 'utf8')).includes('mcp-cold'))
    assert.equal((await mutateMcp({ get: () => undefined }, { action: 'create' })).error, 'profile-unavailable')
    console.log('ok  mcp apply: live reconcile, diagnostics, toggle/delete, rollback, restart-only profiles')

    // HTTP fences.
    const routes = new Map()
    apply({ on: () => {}, get: name => host.ctx.get(name), webServer: { register: ({ path: route, handler }) => routes.set(route, handler) } })
    const call = async (route, { method = 'POST', body = {}, headers = {} } = {}) => {
      const state = {}
      const req = Readable.from([Buffer.from(JSON.stringify(body))])
      Object.assign(req, { method, url: route, socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:3080', 'content-type': 'application/json', ...headers } })
      await routes.get(route)(req, { writeHead: (status) => { state.status = status }, end: (text) => { state.body = JSON.parse(text) } })
      return state
    }
    assert.equal((await call(ROUTES.mcpList, { method: 'GET' })).status, 200)
    assert.equal((await call(ROUTES.mcpMutate, { method: 'GET' })).status, 405)
    assert.equal((await call(ROUTES.mcpMutate, { headers: { origin: 'http://evil.test' } })).status, 403)
    assert.equal((await call(ROUTES.mcpMutate, { headers: { 'content-type': 'text/plain' } })).status, 403)
    assert.equal((await call(ROUTES.mcpMutate, { body: { action: 'delete', id: 'ghost' } })).status, 404)
    assert.equal((await call(ROUTES.mcpMutate, { body: { action: 'create', config: { serverName: 'x y', transport: 'stdio', command: 'x' } } })).body.error, 'invalid-server-name')
    console.log('ok  mcp routes: loopback/method/origin/JSON fences and status codes')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}


function testToml() {
  const doc = parseToml(`# codex
model = "gpt-5" # trailing comment
[mcp_servers.docs]
command = 'npx'
args = [
  "-y", # comment inside array
  "@acme/docs",
]
enabled = false
tool_timeout_sec = 30
[mcp_servers.docs.env]
TOKEN = "a\\"b\\u0041"
[mcp_servers."quoted name"]
url = "https://x/mcp"
http_headers = { "X-Key" = "v", Other = 'lit\\eral' }
[mcp_servers.multi]
command = """
line"""
[[skills]]
path = "ignored"
[profile]
answer = 42
`)
  assert.equal(doc.model, 'gpt-5')
  assert.deepEqual(doc.mcp_servers.docs, { command: 'npx', args: ['-y', '@acme/docs'], enabled: false, tool_timeout_sec: 30, env: { TOKEN: 'a"bA' } })
  assert.deepEqual(doc.mcp_servers['quoted name'], { url: 'https://x/mcp', http_headers: { 'X-Key': 'v', Other: 'lit\\eral' } })
  assert.equal(doc.mcp_servers.multi.command, 'line')
  assert.equal(doc.profile.answer, 42)
  assert.equal(doc.skills, undefined, 'array tables are skipped')
  assert.throws(() => parseToml('a = "unterminated'), /toml/)
  assert.throws(() => parseToml('a = 1 b'), /toml/)
  console.log('ok  toml subset: tables, quoted keys, strings, arrays, inline tables, comments')
}

function testConvert() {
  assert.equal(envReference('plain'), 'plain')
  assert.deepEqual(envReference('${TOKEN}'), { __jsExpr: '(process.env.TOKEN ?? "")' })
  assert.deepEqual(envReference('Bearer ${env:T:-x"y}'), { __jsExpr: '"Bearer " + (process.env.T ?? "x\\"y")' })
  assert.deepEqual(envReference('${A}-${B}'), { __jsExpr: '(process.env.A ?? "") + "-" + (process.env.B ?? "")' })
  assert.equal(envReference('${bad name}'), '${bad name}', 'only identifier references become expressions')

  assert.deepEqual(convertServer({ command: ' npx ', args: ['-y', 2], env: { K: 'v', 'bad-key': 'x', R: '${R}' } }, 'json'),
    { transport: 'stdio', disabled: false, config: { transport: 'stdio', command: 'npx', args: ['-y', '2'], env: { K: 'v', R: { __jsExpr: '(process.env.R ?? "")' } } } })
  assert.deepEqual(convertServer({ type: 'http', url: 'https://x/mcp', headers: { Authorization: 'Bearer ${T}' } }, 'json').config,
    { transport: 'streamable-http', url: 'https://x/mcp', headers: { Authorization: { __jsExpr: '"Bearer " + (process.env.T ?? "")' } } })
  assert.equal(convertServer({ type: 'sse', url: 'https://x/sse' }, 'json').reason, 'sse-unsupported')
  assert.equal(convertServer({ url: 'https://x/sse' }, 'json').reason, 'sse-unsupported', 'Claude-style untyped /sse URLs are SSE')
  assert.equal(convertServer({ httpUrl: 'https://x/mcp' }, 'json').transport, 'streamable-http', 'Gemini httpUrl')
  assert.equal(convertServer({ serverUrl: 'https://x/mcp' }, 'json').transport, 'streamable-http', 'Windsurf serverUrl')
  assert.equal(convertServer({ args: [] }, 'json').reason, 'invalid')
  const codex = convertServer({ command: 'node', env_vars: ['HOME_TOKEN'], enabled: false, tool_timeout_sec: 20 }, 'codex')
  assert.deepEqual(codex, { transport: 'stdio', disabled: true, config: { transport: 'stdio', command: 'node', args: [], env: { HOME_TOKEN: { __jsExpr: 'process.env.HOME_TOKEN ?? ""' } }, toolCallTimeoutMs: 20000 } })
  assert.deepEqual(convertServer({ url: 'https://x/mcp', bearer_token_env_var: 'GH', env_http_headers: { 'X-Org': 'ORG' }, http_headers: { A: 'b' } }, 'codex').config.headers,
    { A: 'b', 'X-Org': { __jsExpr: 'process.env.ORG ?? ""' }, Authorization: { __jsExpr: '"Bearer " + (process.env.GH ?? "")' } })
  assert.equal(suggestServerName('My Server.v2!'), 'My-Server-v2')
  assert.equal(suggestServerName('!!!'), 'mcp-server')
  assert.equal(suggestServerName('x'.repeat(40)).length, 32)
  console.log('ok  conversion: ${VAR} references, transports per agent, Codex env/bearer, names')
}

/** File-system double keyed by absolute path. */
function fakeFiles(files) {
  return async path => {
    if (!(path in files)) { const error = new Error('missing'); error.code = 'ENOENT'; throw error }
    return files[path]
  }
}

async function testDiscovery() {
  const home = '/home/u'
  const cwd = '/work/app'
  const files = {
    [home + '/.claude.json']: JSON.stringify({
      mcpServers: { pmp: { command: 'npx', args: ['-y', 'pmp-mcp'], env: { PMP_TOKEN: 'secret-literal' } }, legacy: { type: 'sse', url: 'https://old/sse' } },
      projects: { [cwd]: { mcpServers: { local: { command: 'uvx', args: ['local-mcp'] } } } },
    }),
    [cwd + '/.mcp.json']: JSON.stringify({ mcpServers: { shared: { type: 'http', url: 'https://team/mcp', headers: { Authorization: 'Bearer ${TEAM_TOKEN}' } } } }),
    [home + '/.cursor/mcp.json']: '{ "mcpServers": { "pmp": { "command": "npx", "args": ["-y", "pmp-mcp"] }, "docs": { "command": "docs-mcp" } } }',
    [home + '/.codex/config.toml']: '[mcp_servers.docs]\ncommand = "other-docs"\n[mcp_servers.off]\ncommand = "x"\nenabled = false\n',
    [home + '/.gemini/settings.json']: '{ broken json',
    [home + '/.config/Code/User/mcp.json']: '// comment\n{ "servers": { "vs": { "type": "stdio", "command": "vs-mcp", }, }, }',
  }
  const existing = [{ id: 'mcp-docs', serverName: 'docs', config: { transport: 'stdio', command: 'docs-mcp', args: [] } }]
  const result = await discoverMcp({ home, cwd, platform: 'linux', env: {}, read: fakeFiles(files), existing })
  const byName = name => result.candidates.filter(candidate => candidate.name === name)
  assert.equal(byName('pmp').length, 1, 'the same server from Claude Code and Cursor is merged')
  assert.deepEqual(byName('pmp')[0].origins.map(origin => origin.source), ['claude-code', 'cursor'])
  assert.deepEqual(byName('pmp')[0].envKeys, ['PMP_TOKEN'])
  assert.equal(byName('pmp')[0].literalSecrets, true)
  assert.equal(JSON.stringify(result).includes('secret-literal'), false, 'discovery never returns values')
  assert.equal(byName('pmp')[0].config, undefined)
  assert.equal(byName('local')[0].origins[0].scope, 'local')
  assert.equal(byName('shared')[0].origins[0].scope, 'project')
  assert.equal(byName('shared')[0].literalSecrets, false, '${VAR} references are not literal secrets')
  assert.equal(byName('legacy')[0].supported, false)
  assert.equal(byName('docs').find(row => row.summary === 'docs-mcp').imported, 'docs', 'servers already in DSH are recognized by command')
  const otherDocs = byName('docs').find(row => row.summary === 'other-docs')
  assert.equal(otherDocs.imported, null)
  assert.equal(otherDocs.serverName, 'docs-2', 'suggested names avoid existing DSH servers')
  assert.equal(byName('off')[0].disabled, true)
  assert.equal(byName('vs')[0].transport, 'stdio', 'VS Code JSONC with comments and trailing commas')
  const gemini = result.sources.find(source => source.id === 'gemini')
  assert.equal(gemini.found, true)
  assert.ok(gemini.error, 'unreadable sources are reported, not fatal')
  assert.equal(result.sources.find(source => source.id === 'windsurf').found, false)
  assert.equal(result.candidates.at(-1).imported !== null || !result.candidates.at(-1).supported, true, 'importable candidates sort first')
  const withConfig = await discoverMcp({ home, cwd, platform: 'linux', env: {}, read: fakeFiles(files), existing, withConfig: true })
  assert.deepEqual(withConfig.candidates.find(row => row.name === 'shared').config.headers, { Authorization: { __jsExpr: '"Bearer " + (process.env.TEAM_TOKEN ?? "")' } })
  console.log('ok  discovery: seven agents, scopes, merging, existing detection, name suggestions, no values in listings')
  return { home, cwd, files }
}

async function testImport(fixture) {
  const dir = await mkdtemp(join(tmpdir(), 'dsm-mcp-import-'))
  try {
    const path = join(dir, 'cordis.patch.yml')
    await writeFile(path, PATCH, { mode: 0o600 })
    const host = hostDouble(path)
    await host.rebuild()
    const options = { home: fixture.home, cwd: fixture.cwd, platform: 'linux', env: {}, read: fakeFiles(fixture.files) }
    const { candidates } = await discoverMcp({ ...options, existing: [] })
    const key = name => candidates.find(candidate => candidate.name === name && candidate.supported).key
    const imported = await mutateMcp(host.ctx, { action: 'import', items: [{ key: key('pmp') }, { key: key('shared'), serverName: 'team' }, { key: key('off') }] }, options)
    assert.equal(imported.ok, true, JSON.stringify(imported))
    assert.deepEqual(imported.ids, ['mcp-pmp', 'mcp-team', 'mcp-off'])
    const text = await readFile(path, 'utf8')
    assert.ok(text.includes('"secret-literal"'), 'literal values are copied on the host at import time')
    assert.ok(text.includes('!!js "\\"Bearer \\" + (process.env.TEAM_TOKEN ?? \\"\\")"'), 'references stay references')
    if (parseYaml !== null) {
      const rows = applyEntryPatches([], parseYaml(text), () => {})
      assert.equal(rows.find(row => row.id === 'mcp-off').disabled, true, 'disabled at source stays disabled')
      assert.equal(rows.find(row => row.id === 'mcp-team').config.serverName, 'team')
    }
    const again = await mutateMcp(host.ctx, { action: 'import', items: [{ key: key('pmp') }] }, options)
    if (parseYaml !== null) assert.equal(again.error, 'mcp-already-imported')
    assert.equal((await mutateMcp(host.ctx, { action: 'import', items: [{ key: 'claude-code:legacy' }] }, options)).error, 'mcp-transport-unsupported')
    assert.equal((await mutateMcp(host.ctx, { action: 'import', items: [{ key: 'nope:x' }] }, options)).error, 'unknown-mcp-candidate')
    assert.equal((await mutateMcp(host.ctx, { action: 'import', items: [] }, options)).error, 'nothing-to-import')
    assert.equal((await mutateMcp(host.ctx, { action: 'import', items: [{ key: key('vs'), serverName: 'bad name' }] }, options)).error, 'invalid-server-name')
    console.log('ok  import: host-side re-read, renames, disabled state, duplicates and refusals')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** DSH's built-in manager: listed with live status, never written to. */
async function testManaged() {
  const restarted = []
  const entry = (id, name, config) => ({ options: { id, name, config }, disabled: false, fiber: { state: 2, await: async () => {} } })
  const entries = [
    entry('mcp-manager', '@deepseek-ai/dsh-mcp-manager', { servers: { github: { transport: 'stdio', command: 'npx', args: ['gh'], env: { TOKEN: 'literal-secret' } } } }),
    entry('row', '@deepseek-ai/dsh-mcp-manager/server', { serverName: 'internal', transport: 'streamable-http', url: 'https://x/mcp', headers: { Authorization: 'Bearer hidden' } }),
  ]
  const services = {
    loader: { entries: () => entries.values() },
    tools: { getAll: () => [{ name: 'mcp__github__issue', description: 'Issue' }] },
    mcpManager: {
      list: () => [
        { name: 'github', configured: true, status: { state: 'connected', toolCount: 1, connectedAt: 1 } },
        { name: 'internal', configured: true, status: { state: 'waiting-credentials', lastError: 'missing MCP_TOKEN' } },
        { name: 'plugin-owned', configured: true, status: { state: 'failed', reason: 'load', lastError: 'boom' } },
      ],
      restart: async name => { restarted.push(name) },
    },
  }
  const dir = await mkdtemp(join(tmpdir(), 'dsm-mcp-managed-'))
  try {
    const path = join(dir, 'cordis.patch.yml')
    await writeFile(path, '[]\n')
    services.profileContext = { patchPath: path }
    const ctx = { get: name => services[name] }
    const listed = await listMcp(ctx)
    assert.deepEqual(listed.servers.map(row => [row.id, row.state, row.managed, row.editable, row.tools.length]), [
      ['managed:github', 'active', true, false, 1], ['managed:internal', 'waiting', true, false, 0], ['managed:plugin-owned', 'failed', true, false, 0]])
    assert.equal(listed.servers[1].diagnostic, 'missing MCP_TOKEN')
    assert.equal(/literal-secret|hidden/.test(JSON.stringify(listed)), false, 'values of servers the page cannot edit stay on the host')
    assert.deepEqual(Object.keys(listed.servers[0].config.env), ['TOKEN'])
    assert.equal((await mutateMcp(ctx, { action: 'create', config: { serverName: 'github', transport: 'stdio', command: 'x' } })).error, 'duplicate-server-name')
    for (const action of ['delete', 'disable', 'update']) assert.equal((await mutateMcp(ctx, { action, id: 'managed:github', config: {} })).error, 'mcp-server-read-only')
    assert.equal(await readFile(path, 'utf8'), '[]\n')
    assert.equal((await mutateMcp(ctx, { action: 'restart', id: 'managed:github' })).ok, true)
    assert.deepEqual(restarted, ['github'])
    assert.equal((await mutateMcp(ctx, { action: 'restart', id: 'managed:ghost' })).error, 'unknown-mcp-server')
    const { candidates } = await discoverMcp({ home: '/h', cwd: null, platform: 'linux', env: {}, existing: mcpEntryViews(ctx), read: fakeFiles({ '/h/.claude.json': JSON.stringify({ mcpServers: { gh: { command: 'npx', args: ['gh'] } } }) }) })
    assert.equal(candidates[0].imported, 'github', 'discovery recognizes servers of the built-in manager')
    console.log('ok  built-in MCP manager: live status, read-only, masked values, name clashes and reconnect')
  } finally { await rm(dir, { recursive: true, force: true }) }
}

/**
 * Tool lookup: DSH 0.4's `ctx.tools` lists tools with `getAll()` and has no
 * `definitions()`; reading the old name alone showed every server as tool-less.
 */
async function testToolLookup() {
  const entry = (id, config) => ({ options: { id, name: MCP_MODULE, config }, disabled: false, fiber: { state: 2, await: async () => {} } })
  const entries = [entry('mcp-docs', { serverName: 'docs', transport: 'stdio', command: 'x' }), entry('mcp-lazy', { serverName: 'lazy', transport: 'stdio', command: 'x', toolLoading: 'on-demand' })]
  const dir = await mkdtemp(join(tmpdir(), 'dsm-mcp-tools-'))
  try {
    const path = join(dir, 'cordis.patch.yml')
    await writeFile(path, '[]\n')
    const listWith = tools => listMcp({ get: name => ({ profileContext: { patchPath: path }, loader: { entries: () => entries.values() }, tools })[name] })
    const byName = payload => Object.fromEntries(payload.servers.map(server => [server.serverName, server]))
    let real = null
    if (process.env.DSH_SOURCE_ROOT) {
      // The real service: register through ctx.tools and read it back.
      const root = process.env.DSH_SOURCE_ROOT
      const { Context } = await import(join(root, 'vendor/cordis/lib/index.js'))
      const toolsModule = await import(join(root, 'packages/core/tools/lib/index.js'))
      const native = await import(join(root, 'packages/core/tool-registry-native/lib/index.js'))
      const ctx = new Context()
      ctx.provide('systemPrompt')
      ctx.set('systemPrompt', new Proxy({}, { get: (_, key) => key === 'then' ? undefined : () => () => {} }))
      ctx.plugin(toolsModule.default)
      ctx.plugin(native)
      await new Promise(resolve => setTimeout(resolve, 100))
      real = ctx.get('tools')
      assert.equal(typeof real.definitions, 'undefined', 'DSH 0.4 has no definitions(); getAll() is the listing')
      const tool = name => toolsModule.defineTool({ name, description: 'd ' + name, parameters: { q: { type: 'string' } }, output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] }, execute: async () => '' })
      for (const name of ['mcp__docs__search', 'mcp__docs__read', 'mcp__lazy__load_tools', 'read']) real.register(tool(name))
    }
    const tools = real ?? { getAll: () => ['mcp__docs__search', 'mcp__docs__read', 'mcp__lazy__load_tools', 'read'].map(name => ({ name, description: 'd ' + name })) }
    const listed = byName(await listWith(tools))
    assert.deepEqual(listed.docs.tools.map(tool => tool.name), ['read', 'search'])
    assert.equal(listed.docs.tools[1].description, 'd mcp__docs__search')
    assert.equal(listed.lazy.onDemand, true, 'on-demand servers are flagged, so their lone loader is not "no tools"')
    assert.equal(listed.docs.onDemand, undefined)
    // Older hosts: definitions() still works; a missing root reads as no tools.
    assert.deepEqual(byName(await listWith({ definitions: () => [{ name: 'mcp__docs__x', description: '' }] })).docs.tools.map(tool => tool.name), ['x'])
    assert.deepEqual(byName(await listWith({ getAll: () => { throw new Error('ToolRegistryUnavailableError') } })).docs.tools, [])
    console.log('ok  tool lookup: ' + (real ? 'real DSH tools service' : 'getAll double') + ', definitions() fallback, missing root, on-demand flag')
  } finally { await rm(dir, { recursive: true, force: true }) }
}

testValidation()
testToml()
testConvert()
testPatchText()
testPlan()
await testApply()
await testManaged()
await testToolLookup()
await testImport(await testDiscovery())
console.log('\nmcp: all checks passed')
