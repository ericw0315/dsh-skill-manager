/** Discovery and import of skills installed for other local agents. */
import assert from 'node:assert/strict'
import { lstat, mkdtemp, mkdir, readFile, readlink, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { apply, collectCatalog, discoverSkills, importSkills, ROUTES } from '../lib/index.js'

const base = await mkdtemp(join(tmpdir(), 'dsm-skill-discover-'))
const home = join(base, 'home')
const cwd = join(base, 'project')
const options = { cwd, home, env: { DSH_HOME: join(home, '.dsh'), DSH_AGENTS_HOME: join(home, '.agents') } }
const skill = (name, description = 'Use for ' + name, body = 'Do it.') => `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`
async function bundle(root, dir, text, extra = {}) {
  await mkdir(join(root, dir), { recursive: true })
  await writeFile(join(root, dir, 'SKILL.md'), text)
  for (const [file, content] of Object.entries(extra)) {
    await mkdir(join(root, dir, file, '..'), { recursive: true })
    await writeFile(join(root, dir, file), content)
  }
}
const discover = async (cwdOption = cwd) => discoverSkills({ ...options, cwd: cwdOption, catalog: await collectCatalog({ ...options, includeProject: cwdOption !== null }) })

try {
  await mkdir(join(cwd, '.git'), { recursive: true })
  const claude = join(home, '.claude/skills')
  const codex = join(home, '.codex/skills')
  const cursor = join(home, '.cursor/skills')
  // Same content in Claude Code and Codex, plus a helper script.
  await bundle(claude, 'review', skill('review'), { 'scripts/run.sh': 'echo hi\n' })
  await bundle(codex, 'review', skill('review'), { 'scripts/run.sh': 'echo hi\n' })
  // Same name, different content in Cursor.
  await bundle(cursor, 'review', skill('review', 'A different review'))
  // Already in DSH's shared root with identical content, and a conflicting name.
  await bundle(join(home, '.agents/skills'), 'shared-one', skill('shared-one'))
  await bundle(codex, 'shared-one', skill('shared-one'))
  await bundle(join(home, '.agents/skills'), 'taken', skill('taken', 'DSH copy'))
  await bundle(claude, 'taken', skill('taken', 'Claude copy'))
  // A symlinked bundle (as CLI tools install them), an invalid one, a flat file and a hidden folder.
  const external = join(base, 'tool/_skills')
  await bundle(external, 'linked-tool', skill('linked-tool'))
  await symlink(join(external, 'linked-tool'), join(claude, 'linked-tool'))
  await bundle(claude, 'broken', '# no metadata')
  await writeFile(join(codex, 'flat-one.md'), skill('flat-one'))
  await bundle(join(codex, '.system'), 'hidden', skill('hidden'))
  // Cursor's built-ins, a Claude Code plugin, a project-scoped Claude skill.
  await bundle(join(home, '.cursor/skills-cursor'), 'create-rule', skill('create-rule'))
  const pluginPath = join(home, '.claude/plugins/cache/market/superpowers/1.0.0')
  await bundle(join(pluginPath, 'skills'), 'brainstorming', skill('brainstorming'))
  await writeFile(join(home, '.claude/plugins/installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'superpowers@market': [{ scope: 'user', installPath: pluginPath }] } }))
  await bundle(join(cwd, '.claude/skills'), 'project-only', skill('project-only'))
  // Gemini's folder points at DSH's shared root: it must not be listed twice.
  await mkdir(join(home, '.gemini'), { recursive: true })
  await symlink(join(home, '.agents/skills'), join(home, '.gemini/skills'))

  const result = await discover()
  const named = name => result.candidates.filter(row => row.name === name)
  assert.equal(named('review').length, 2, 'identical copies merge; a different version stays separate')
  const sameReview = named('review').find(row => row.origins.length === 2)
  assert.deepEqual(sameReview.origins.map(origin => origin.source), ['claude-code', 'codex'])
  assert.equal(sameReview.variants, 2)
  assert.equal(sameReview.importable, true)
  assert.equal(named('shared-one')[0].status, 'present')
  assert.equal(named('shared-one')[0].importable, false)
  assert.equal(named('taken')[0].status, 'conflict')
  assert.equal(named('linked-tool')[0].origins[0].symlink, true)
  assert.equal(named('broken')[0].valid, false)
  assert.equal(named('broken')[0].importable, false)
  assert.equal(named('flat-one')[0].format, 'flat')
  assert.equal(named('hidden').length, 0, 'hidden folders are skipped')
  assert.equal(named('create-rule')[0].origins[0].scope, 'builtin')
  assert.equal(named('brainstorming')[0].origins[0].label, 'Claude Code · superpowers')
  assert.equal(named('project-only')[0].origins[0].scope, 'project')
  assert.equal((await discover(null)).candidates.some(row => row.name === 'project-only'), false, 'project folders need a session')
  assert.equal(result.sources.find(source => source.id === 'gemini').shared, true, 'folders shared with DSH are not rescanned')
  assert.equal(result.sources.find(source => source.id === 'windsurf').found, false)
  assert.equal(JSON.stringify(result.candidates).includes('"location"'), false, 'real paths of the internal view stay on the host')
  assert.equal(result.candidates[0].importable, true, 'importable skills sort first')
  console.log('ok  skill discovery: agents, plugins, project folders, merging, versions, present/conflict, shared roots')

  const key = name => named(name).find(row => row.importable)?.key ?? named(name)[0].key
  const copied = await importSkills({ scope: 'user', keys: [sameReview.key, key('linked-tool'), key('flat-one'), key('taken'), key('broken'), 'nope:bundle:x'] }, { ...options, includeProject: false })
  assert.equal(copied.ok, true)
  const outcome = name => copied.results.find(row => row.name === name)
  assert.equal(outcome('review').ok, true, JSON.stringify(outcome('review')))
  assert.equal(await readFile(join(home, '.dsh/skills/review/scripts/run.sh'), 'utf8'), 'echo hi\n', 'copies keep resources')
  assert.equal(outcome('linked-tool').ok, true, 'symlinked sources are copied from their real directory')
  assert.equal((await lstat(join(home, '.dsh/skills/linked-tool'))).isSymbolicLink(), false)
  assert.equal(outcome('flat-one').ok, true)
  assert.equal(outcome('taken').error, 'skill-already-exists')
  assert.equal(outcome('broken').error, 'invalid-skill')
  assert.equal(copied.results.find(row => row.key === 'nope:bundle:x').error, 'unknown-skill-candidate')
  const again = await importSkills({ scope: 'user', keys: [key('brainstorming'), key('brainstorming')] }, { ...options, includeProject: false })
  assert.deepEqual(again.results.map(row => row.ok ? 'ok' : row.error), ['ok', 'skill-already-exists'], 'one import per name')
  assert.equal(await readFile(join(claude, 'review/SKILL.md'), 'utf8'), skill('review'), 'sources are untouched')

  const linked = await importSkills({ scope: 'project', mode: 'link', keys: [key('project-only'), key('create-rule')] }, { ...options })
  assert.equal(linked.mode, 'link')
  assert.ok(linked.results.every(row => row.ok), JSON.stringify(linked.results))
  const link = join(cwd, '.dsh/skills/project-only')
  assert.equal((await lstat(link)).isSymbolicLink(), true)
  assert.equal(await readlink(link), await realpath(join(cwd, '.claude/skills/project-only')), 'links point at the real source directory')
  await writeFile(join(cwd, '.claude/skills/project-only/SKILL.md'), skill('project-only', 'Updated at the source'))
  const catalog = await collectCatalog(options)
  const followed = catalog.groups.find(group => group.id === 'project-dsh').skills.find(row => row.name === 'project-only')
  assert.equal(followed.description, 'Updated at the source', 'links follow the source')
  assert.equal((await discover()).candidates.find(row => row.name === 'project-only').status, 'present', 'a linked skill is recognized as present')
  assert.equal((await importSkills({ scope: 'project', keys: [] }, options)).error, 'nothing-to-import')
  assert.equal((await importSkills({ scope: '/tmp', keys: ['x'] }, options)).error, 'invalid-skill-scope')
  console.log('ok  skill import: copy with resources, symlink sources, link mode follows updates, conflicts and refusals')

  // HTTP: discovery is GET-only and loopback; import requires JSON, and project scope a session.
  const routes = new Map()
  apply({ on() {}, emit() {}, get: name => name === 'agents' ? new Map([['chat', { session: { header: { cwd } } }]]) : undefined,
    webServer: { register: ({ path, handler }) => routes.set(path, handler) } })
  const call = async (route, { method = 'POST', body = {}, query = '' } = {}) => {
    const state = {}
    const req = Readable.from([Buffer.from(JSON.stringify(body))])
    Object.assign(req, { method, url: route + query, socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:3080', 'content-type': 'application/json' } })
    await routes.get(route)(req, { writeHead: status => { state.status = status }, end: text => { state.body = JSON.parse(text) } })
    return state
  }
  Object.assign(process.env, options.env)
  const listedRoute = await call(ROUTES.discover, { method: 'GET', query: '?sessionId=chat' })
  assert.equal(listedRoute.status, 200)
  assert.ok(Array.isArray(listedRoute.body.candidates))
  assert.equal((await call(ROUTES.discover)).status, 405)
  assert.equal((await call(ROUTES.import, { body: { scope: 'project', keys: ['x'] } })).body.error, 'session-required')
  assert.equal((await call(ROUTES.import, { body: { scope: 'user', keys: [] } })).status, 400)
  console.log('ok  skill discovery routes: method fences, session-derived project scope')
} finally {
  await rm(base, { recursive: true, force: true })
}
console.log('\nskill discovery: all checks passed')
