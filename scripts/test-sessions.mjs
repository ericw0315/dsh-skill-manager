/** Two-session isolation, persistence, concurrent edits, exact file identity and HTTP regressions. */
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { apply, readGroupView, runGroupAction, ROUTES } from '../lib/index.js'
import { readSession, sessionFile, sessionSkillView, installSessionFilter } from '../lib/sessions.js'

const home = await mkdtemp(join(tmpdir(), 'dsm-sessions-'))
const cwd = join(home, 'project')
const env = { DSH_HOME: join(home, '.dsh'), DSH_AGENTS_HOME: join(home, '.agents') }
const options = { home, env, cwd }
const paths = new Map()
const originals = new Map()
async function addSkill(name) {
  const path = join(env.DSH_AGENTS_HOME, 'skills', name, 'SKILL.md')
  const content = `---\nname: ${name}\ndescription: ${name} instructions\n---\n# ${name}\n`
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
  paths.set(name, path)
  originals.set(path, content)
}
const definition = name => paths.has(name) ? {
  name, description: name, path: paths.get(name), content: name,
  source: 'user-agents', provider: 'fixture', invocation: { modelInvocable: true, userInvocable: true },
} : undefined
const registry = {
  snapshot: async () => ({ complete: true, skills: [...paths.keys()].map(definition) }),
  get: async name => definition(name),
}
const lookup = id => ({ cwd, scope: { id } })
const action = (sessionId, request) => runGroupAction(request, { ...options, sessionId })
const groups = sessionId => readGroupView({ ...options, sessionId })
async function activate(sessionId, name) {
  const result = await action(sessionId, { action: 'create', name: 'Only ' + name, refs: ['user-agents::' + name] })
  await action(sessionId, { action: 'activate', id: result.groupId })
  return result.groupId
}

try {
  await mkdir(cwd, { recursive: true })
  await addSkill('alpha')
  await addSkill('beta')
  const filtered = sessionSkillView(registry, options)
  assert.equal((await filtered.list(lookup('new'))).length, 2, 'unmanaged sessions keep the host catalog')
  assert.equal(await readSession('new', options), null, 'model reads do not create configuration')
  assert.equal((await groups('a')).configured, false)
  const aGroup = await activate('a', 'alpha')
  await activate('b', 'beta')
  assert.deepEqual((await filtered.list(lookup('a'))).map(x => x.name), ['alpha'])
  assert.deepEqual((await filtered.list(lookup('b'))).map(x => x.name), ['beta'])
  assert.equal(await filtered.get('beta', lookup('a')), undefined, 'direct loading cannot bypass the catalog')
  assert.equal((await registry.get('beta')).name, 'beta', 'shared registry remains unchanged')
  assert.equal((await filtered.list()).length, 2, 'global consumers have no session policy')
  await action('a', { action: 'reset' })
  assert.equal((await groups('a')).configured, false)
  assert.equal((await filtered.list(lookup('a'))).length, 2, 'reset restores the host catalog')
  assert.deepEqual((await filtered.list(lookup('b'))).map(x => x.name), ['beta'], 'reset affects only its addressed session')
  await action('a', { action: 'activate', id: aGroup })
  const restored = sessionSkillView(registry, options)
  assert.deepEqual((await restored.list(lookup('a'))).map(x => x.name), ['alpha'], 'new adapter restores persisted selection')

  await Promise.all(Array.from({ length: 8 }, (_, i) => action('a', { action: 'create', name: 'Concurrent ' + i })))
  assert.equal((await groups('a')).groups.length, 10, 'parallel mutations do not lose groups')
  assert.equal((await groups('b')).groups.length, 2)
  await action('a', { action: 'toggle', id: aGroup, ref: 'user-agents::alpha', enabled: false })
  assert.deepEqual((await filtered.list(lookup('a'))), [], 'an empty active selection is restrictive')
  assert.deepEqual((await filtered.list(lookup('b'))).map(x => x.name), ['beta'])
  await action('a', { action: 'toggle', id: aGroup, ref: 'user-agents::alpha', enabled: true })
  await addSkill('gamma')
  assert.equal(await filtered.get('gamma', lookup('a')), undefined, 'new files are not implicitly granted')

  const replacement = join(home, 'replacement.md')
  await writeFile(replacement, originals.get(paths.get('alpha')))
  const oldAlpha = paths.get('alpha')
  paths.set('alpha', replacement)
  assert.equal(await filtered.get('alpha', lookup('a')), undefined, 'same-name replacement from a different source is denied')
  paths.set('alpha', oldAlpha)
  // A link that still resolves to the selected identity is accepted.
  const link = join(home, 'alias.md')
  await symlink(oldAlpha, link)
  paths.set('alpha', link)
  assert.equal((await filtered.get('alpha', lookup('a'))).name, 'alpha')
  await unlink(link)
  await symlink(replacement, link)
  assert.equal(await filtered.get('alpha', lookup('a')), undefined, 'retargeting a symlink cannot grant another file')
  paths.set('alpha', oldAlpha)

  let release
  let started
  const began = new Promise(resolve => { started = resolve })
  const gate = new Promise(resolve => { release = resolve })
  const delayed = sessionSkillView({ ...registry, get: async name => { started(); await gate; return definition(name) } }, options)
  const inFlight = delayed.get('alpha', lookup('a'))
  await began
  await action('a', { action: 'toggle', id: aGroup, ref: 'user-agents::alpha', enabled: false })
  release()
  assert.equal(await inFlight, undefined, 'restriction is checked again after an asynchronous load')
  const file = sessionFile('a', options)
  const saved = await readFile(file, 'utf8')
  await writeFile(file, '{broken')
  await assert.rejects(() => filtered.list(lookup('a')), SyntaxError, 'corrupt policy never exposes the full catalog')
  await writeFile(file, saved)
  // Copy old global groups once; neither the old active selection nor later edits leak across sessions.
  const legacy = JSON.stringify({ version: 1, activeGroupId: 'legacy', groups: [
    { id: 'default', name: 'default', members: null, disabled: [] },
    { id: 'legacy', name: 'Legacy', members: ['user-agents::alpha'], disabled: [] },
  ] })
  const legacyPath = join(env.DSH_HOME, 'skill-manager', 'groups.json')
  await writeFile(legacyPath, legacy)
  assert.equal((await groups('c')).activeGroupId, null, 'legacy active group is not silently applied')
  assert.equal((await groups('d')).groups[1].name, 'Legacy')
  await action('c', { action: 'update', id: 'legacy', name: 'Only C' })
  assert.equal((await groups('d')).groups[1].name, 'Legacy', 'session group copies stay independent')
  assert.equal(await readFile(legacyPath, 'utf8'), legacy, 'legacy template is read-only')
  for (const [path, content] of originals) assert.equal(await readFile(path, 'utf8'), content, 'SKILL.md stays byte-identical')
  console.log('ok  independent sessions, restart, concurrent edits, empty policy, source identity, races and unchanged skill files')

  // Verify the real route boundary derives cwd from the addressed session.
  const prior = { DSH_HOME: process.env.DSH_HOME, DSH_AGENTS_HOME: process.env.DSH_AGENTS_HOME }
  Object.assign(process.env, env)
  try {
    const routes = new Map()
    const ctx = {
      on: () => {},
      get: name => name === 'agents' ? { get: id => id === 'http-session' ? { id, session: { header: { cwd } } } : undefined } : undefined,
      webServer: { register: ({ path, handler }) => routes.set(path, handler) },
    }
    apply(ctx)
    async function call(path, body, query = '') {
      const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : [])
      Object.assign(req, { method: body ? 'POST' : 'GET', url: path + query, socket: { remoteAddress: '127.0.0.1' }, headers: { host: 'localhost' } })
      let status, result
      await routes.get(path)(req, { writeHead: code => { status = code }, end: text => { result = JSON.parse(text) } })
      return { status, result }
    }
    assert.equal((await call(ROUTES.toggle, { enabled: false })).status, 410)
    assert.equal((await call(ROUTES.groups)).result.error, 'session-required')
    assert.equal((await call(ROUTES.groups, undefined, '?sessionId=unknown')).result.error, 'session-service-unavailable')
    const response = await call(ROUTES.list, undefined, '?sessionId=http-session&cwd=/wrong')
    assert.equal(response.result.cwd, cwd)
    const made = await call(ROUTES.groupsMutate, { sessionId: 'http-session', action: 'create', name: 'HTTP', cwd: '/wrong' })
    assert.equal(made.status, 200)
    assert.equal(made.result.sessionId, 'http-session')
    for (const [path, content] of originals) assert.equal(await readFile(path, 'utf8'), content)
    console.log('ok  session-addressed HTTP, server-owned cwd, missing session and retired global toggle')
  } finally {
    for (const [key, value] of Object.entries(prior)) { if (value === undefined) delete process.env[key]; else process.env[key] = value }
  }

  // Optional integration with a local built DSH: runs the actual Cordis and tool-skill code.
  if (process.env.DSH_SOURCE_ROOT) {
    const root = process.env.DSH_SOURCE_ROOT
    const { Context, Service } = await import(join(root, 'vendor/cordis/lib/index.js'))
    const toolPlugin = await import(join(root, 'packages/skill/tool-skill/lib/index.js'))
    const { default: SkillRegistry } = await import(join(root, 'packages/skill/skill/lib/index.js'))
    const ctx = new Context()
    ctx.plugin(SkillRegistry)
    const registered = new Map()
    class Tools extends Service { constructor(ctx) { super(ctx, 'tools') } register(tool) { registered.set(tool.name, tool) } get(name) { return registered.get(name) } }
    class Agents extends Service { constructor(ctx) { super(ctx, 'agents') } }
    ctx.plugin(Tools)
    ctx.plugin(Agents)
    ctx.plugin({ apply: child => installSessionFilter(child, options) })
    let ready
    const loaded = new Promise(resolve => { ready = resolve })
    ctx.plugin({ inject: ['skills', 'tools', 'agents'], apply(child) {
      for (const name of paths.keys()) child.skills.register(definition(name))
      toolPlugin.apply(child)
      ready()
    } })
    await loaded
    const agent = id => ({ id, session: { header: { cwd }, seq: 0, surface: { nodes: [] } } })
    const signal = new AbortController().signal
    const skillTool = registered.get('skill')
    await assert.rejects(() => skillTool.execute({ name: 'alpha' }, { agent: agent('b'), signal }), /unknown|not available/)
    assert.equal((await skillTool.execute({ name: 'beta' }, { agent: agent('b'), signal })).name, 'beta')
    const messages = [{ id: 'm', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '/alpha /beta' }] }]
    const decision = await ctx.waterfall('agent/pre-step', { agent: agent('b'), signal, messages }, () => ({ kind: 'accept', messages }))
    const catalog = decision.messages.find(message => message.source.kind === 'skill-catalog')
    assert.deepEqual(catalog.source.entries.map(entry => entry.name), ['beta'])
    assert.deepEqual(decision.messages.filter(message => message.source.kind === 'skill-invocation').map(message => message.source.name), ['beta'])
    await ctx.fiber.dispose()
    console.log('ok  real Cordis + official tool-skill: catalog, direct model call and /skill invocation are all isolated')
  }
} finally {
  await rm(home, { recursive: true, force: true })
}
