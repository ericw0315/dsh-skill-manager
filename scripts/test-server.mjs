/**
 * Host-half tests: frontmatter parsing, root resolution, scanning, shadow
 * resolution, detail loading and the route guard. No dependencies.
 */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { chmod, lstat, mkdtemp, mkdir, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  ROUTES, apply, collectCatalog, findProjectRoot, isLoopbackAddress,
  loadSkillDetail, parseFrontmatter, readFlag, readGroupView, readInvocation,
  readRegistry, readSkillsService, resolveRoots, runGroupAction,
  setFrontmatterFlag, setModelInvocation,
} from '../lib/index.js'
import {
  DEFAULT_GROUP_ID, mutateStore, normalizeStore, parseRef, planApply,
  resolveGroup, sanitizeRefs, storeFile,
} from '../lib/groups.js'

/**
 * A context double that enforces Cordis's inject fence: reading any service
 * this plugin did not declare throws exactly like the real context proxy, while
 * the core `get` mixin resolves an optional service without throwing.
 *
 * Regression guard for "cannot get property \"skills\" without inject": a plain
 * object test double silently returns undefined and hides the bug.
 * @param {{ declared?: object, services?: object }} options - fence inputs.
 * @returns {object} the proxied context.
 */
function fencedContext({ declared = {}, services = {} } = {}) {
  const target = {
    ...declared,
    // Core reflect mixin: available without inject, undefined when absent.
    get: (serviceName) => services[serviceName],
    effect: (fn) => fn(),
  }
  return new Proxy(target, {
    get: (object, property) => {
      if (property in object) return object[property]
      throw new Error('cannot get property "' + String(property) + '" without inject')
    },
    has: (object, property) => property in object,
  })
}

/**
 * Write one bundle skill.
 * @param {string} root - skill root.
 * @param {string} dirName - bundle directory name.
 * @param {string} body - file contents.
 * @returns {Promise<string>} the file path.
 */
async function writeBundle(root, dirName, body) {
  await mkdir(join(root, dirName), { recursive: true })
  const file = join(root, dirName, 'SKILL.md')
  await writeFile(file, body, 'utf8')
  return file
}

/**
 * Frontmatter block for a valid skill.
 * @param {object} fields - frontmatter fields.
 * @returns {string} the file contents.
 */
function skillFile(fields) {
  const lines = ['---']
  for (const [key, value] of Object.entries(fields)) lines.push(key + ': ' + value)
  lines.push('---', '', '# body', 'instructions here', '')
  return lines.join('\n')
}

function testFrontmatter() {
  const parsed = parseFrontmatter([
    '---',
    'name: demo-skill',
    'description: "A quoted, description"  ',
    'whenToUse: >',
    '  first line',
    '  second line',
    'longer: |',
    '  line one',
    '  line two',
    'metadata:',
    '  nested: 1',
    'flag: yes # trailing comment',
    '---',
    '',
    'body text',
    '',
  ].join('\n'))
  assert.equal(parsed.hasFrontmatter, true)
  assert.equal(parsed.data.name, 'demo-skill')
  assert.equal(parsed.data.description, 'A quoted, description')
  assert.equal(parsed.data.whenToUse, 'first line second line')
  assert.equal(parsed.data.longer, 'line one\nline two')
  assert.equal(parsed.data.metadata, null)
  assert.equal(parsed.data.flag, 'yes')
  assert.equal(parsed.body, 'body text\n')

  const bare = parseFrontmatter('# no frontmatter\n')
  assert.equal(bare.hasFrontmatter, false)
  assert.deepEqual(bare.data, {})

  assert.equal(readFlag('ON'), true)
  assert.equal(readFlag('0'), false)
  assert.equal(readFlag('maybe'), undefined)

  assert.deepEqual(readInvocation({}), { valid: true, modelInvocable: true, userInvocable: true })
  assert.deepEqual(readInvocation({ 'disable-model-invocation': 'true' }), { valid: true, modelInvocable: false, userInvocable: true })
  assert.deepEqual(readInvocation({ 'user-invocable': 'no' }), { valid: true, modelInvocable: true, userInvocable: false })
  assert.equal(readInvocation({ userInvocable: 'true' }).valid, false)
  assert.equal(readInvocation({ 'user-invocable': 'perhaps' }).valid, false)
  console.log('ok  frontmatter + invocation policy')
}

function testRoots() {
  const rows = resolveRoots({
    projectRoot: '/proj',
    env: { DSH_HOME: '/home/.dsh', DSH_AGENTS_HOME: '/home/.agents' },
    home: '/home',
    customDirs: ['/extra/skills'],
  })
  assert.deepEqual(rows.map((row) => row.id), ['project-dsh', 'project-agents', 'custom-0', 'user-dsh', 'user-agents'])
  assert.deepEqual(rows.map((row) => row.origin), ['dsh', 'shared', 'custom', 'dsh', 'shared'])
  assert.deepEqual(rows.map((row) => row.rank), [100, 200, 300, 400, 500])
  assert.equal(rows[0].root, '/proj/.dsh/skills')
  assert.equal(rows[1].root, '/proj/.agents/skills')
  assert.equal(rows[3].root, '/home/.dsh/skills')
  assert.equal(rows[4].root, '/home/.agents/skills')
  console.log('ok  root resolution keeps provider rank order')
}

async function withFixture(run) {
  const base = await mkdtemp(join(tmpdir(), 'dsh-skill-manager-'))
  try {
    const home = join(base, 'home')
    const project = join(base, 'project')
    await mkdir(join(project, '.git'), { recursive: true })
    const userDsh = join(home, '.dsh', 'skills')
    const userAgents = join(home, '.agents', 'skills')
    const projectDsh = join(project, '.dsh', 'skills')
    const projectAgents = join(project, '.agents', 'skills')
    for (const root of [userDsh, userAgents, projectDsh, projectAgents]) await mkdir(root, { recursive: true })

    await writeBundle(userDsh, 'shared-name', skillFile({ name: 'shared-name', description: 'dsh-only copy' }))
    await writeBundle(userAgents, 'shared-name', skillFile({ name: 'shared-name', description: 'machine-wide copy' }))
    await writeBundle(userAgents, 'public-only', skillFile({ name: 'public-only', description: 'shared with other agents' }))
    await writeFile(join(userAgents, 'flat-one.md'), skillFile({ name: 'flat-one', description: 'a flat markdown skill' }), 'utf8')
    await writeBundle(projectDsh, 'project-tool', skillFile({ name: 'project-tool', description: 'project scoped', 'disable-model-invocation': 'true' }))
    await writeBundle(projectAgents, 'no-desc', skillFile({ name: 'no-desc' }))
    await writeBundle(projectAgents, 'camel', skillFile({ name: 'camel', description: 'x', userInvocable: 'true' }))
    await mkdir(join(base, 'linked', 'linked-skill'), { recursive: true })
    await writeFile(join(base, 'linked', 'linked-skill', 'SKILL.md'), skillFile({ name: 'linked-skill', description: 'through a symlink' }), 'utf8')
    await symlink(join(base, 'linked', 'linked-skill'), join(userDsh, 'linked-skill'), 'dir')

    await run({
      base,
      home,
      project,
      env: { DSH_HOME: join(home, '.dsh'), DSH_AGENTS_HOME: join(home, '.agents') },
    })
  } finally {
    await rm(base, { recursive: true, force: true })
  }
}

async function testCatalog({ home, project, env }) {
  assert.equal(await findProjectRoot(join(project, '.dsh', 'skills')), project)

  const catalog = await collectCatalog({ cwd: project, env, home })
  const byId = new Map(catalog.groups.map((group) => [group.id, group]))
  assert.deepEqual([...byId.keys()], ['project-dsh', 'project-agents', 'user-dsh', 'user-agents'], 'only file-backed roots are groups')
  assert.equal(byId.get('project-dsh').origin, 'dsh')
  assert.equal(byId.get('user-agents').origin, 'shared')
  assert.equal(byId.get('user-agents').counts.total, 3)
  assert.equal(byId.get('user-dsh').counts.total, 2)
  assert.equal(byId.get('project-agents').counts.invalid, 2, 'both malformed project skills stay listed')

  const flat = byId.get('user-agents').skills.find((skill) => skill.name === 'flat-one')
  assert.equal(flat.format, 'flat')
  assert.equal(flat.valid, true)

  const linked = byId.get('user-dsh').skills.find((skill) => skill.name === 'linked-skill')
  assert.equal(linked.symlink, true)
  assert.equal(linked.valid, true)

  const winner = byId.get('user-dsh').skills.find((skill) => skill.name === 'shared-name')
  const loser = byId.get('user-agents').skills.find((skill) => skill.name === 'shared-name')
  assert.equal(winner.effective, true, 'the dsh root outranks the shared root')
  assert.equal(loser.effective, false)
  assert.equal(loser.shadowedBy, 'user-dsh')

  const projectTool = byId.get('project-dsh').skills[0]
  assert.equal(projectTool.modelInvocable, false)
  assert.equal(projectTool.userInvocable, true)

  const camel = byId.get('project-agents').skills.find((skill) => skill.slug === 'camel')
  assert.equal(camel.valid, false)
  assert.equal(camel.reason, 'camel-case-invocation-key')

  assert.equal(catalog.totals.skills, 8)
  assert.equal(catalog.totals.shadowed, 1)
  assert.equal(catalog.totals.invalid, 2)
  assert.equal(catalog.registry.available, false)
  console.log('ok  catalog groups, symlinks, flat files, shadowing, invalid rows')
}

async function testRegistryMerge({ home, project, env }) {
  const catalog = await collectCatalog({
    cwd: project,
    env,
    home,
    registry: {
      complete: true,
      skills: [
        { name: 'shared-name', description: 'from the registry' },
        { name: 'bundled-thing', description: 'no local file', provider: 'bundled' },
      ],
    },
  })
  // A registry-only name has no file to open, preview or switch, so it must not
  // become a row or a category of its own.
  assert.equal(catalog.groups.some((group) => group.id === 'registry'), false, 'no registry category')
  assert.equal(catalog.groups.flatMap((group) => group.skills).some((skill) => skill.name === 'bundled-thing'), false, 'registry-only names are not listed')
  assert.equal(catalog.registry.available, true, 'the registry is still consulted')
  assert.equal(catalog.registry.complete, true)

  const winner = catalog.groups.find((group) => group.id === 'user-dsh').skills.find((skill) => skill.name === 'shared-name')
  assert.equal(winner.loaded, true, 'the effective copy is reported as loaded')
  const loser = catalog.groups.find((group) => group.id === 'user-agents').skills.find((skill) => skill.name === 'shared-name')
  assert.equal(loser.loaded, false)
  console.log('ok  registry is used for the loaded cross-check, never as a category')
}

async function testDetail({ home, project, env }) {
  const detail = await loadSkillDetail({ source: 'user-agents', name: 'public-only', cwd: project, env, home })
  assert.equal(detail.ok, true)
  assert.match(detail.content, /shared with other agents/)
  assert.equal(detail.truncated, false)
  assert.equal(detail.skill.origin, 'shared')

  assert.deepEqual(await loadSkillDetail({ source: 'user-agents', name: '../../etc/passwd', cwd: project, env, home }), { ok: false, error: 'invalid-name' })
  assert.deepEqual(await loadSkillDetail({ source: 'user-agents', name: 'a/b', cwd: project, env, home }), { ok: false, error: 'invalid-name' })
  assert.deepEqual(await loadSkillDetail({ source: 'nowhere', name: 'public-only', cwd: project, env, home }), { ok: false, error: 'unknown-source' })
  assert.deepEqual(await loadSkillDetail({ source: 'project-dsh', name: 'public-only', cwd: project, env, home }), { ok: false, error: 'skill-not-found' })
  console.log('ok  detail loading refuses paths, unknown sources and cross-source names')
}

function fakeResponse() {
  const state = { status: 0, headers: null, body: '' }
  return {
    state,
    writeHead: (status, headers) => { state.status = status; state.headers = headers },
    end: (body) => { state.body = body ?? '' },
  }
}

async function testRoutes() {
  const routes = new Map()
  apply({ webServer: { register: ({ path, handler }) => routes.set(path, handler) } })
  assert.deepEqual([...routes.keys()].sort(), [ROUTES.detail, ROUTES.health, ROUTES.list, ROUTES.toggle, ROUTES.groups, ROUTES.groupsMutate].sort())

  assert.equal(isLoopbackAddress('127.0.0.1'), true)
  assert.equal(isLoopbackAddress('::1'), true)
  assert.equal(isLoopbackAddress('::ffff:127.0.0.1'), true)
  assert.equal(isLoopbackAddress('10.0.0.4'), false)

  const local = { method: 'GET', url: ROUTES.health, socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:3080' } }
  const okRes = fakeResponse()
  await routes.get(ROUTES.health)(local, okRes)
  assert.equal(okRes.state.status, 200)
  assert.equal(JSON.parse(okRes.state.body).ok, true)

  const remoteRes = fakeResponse()
  await routes.get(ROUTES.health)({ ...local, socket: { remoteAddress: '192.168.1.20' }, headers: { host: '192.168.1.20:3080' } }, remoteRes)
  assert.equal(remoteRes.state.status, 403)

  const postRes = fakeResponse()
  await routes.get(ROUTES.list)({ ...local, method: 'POST' }, postRes)
  assert.equal(postRes.state.status, 405)

  const listRes = fakeResponse()
  await routes.get(ROUTES.list)({ ...local, url: ROUTES.list }, listRes)
  const payload = JSON.parse(listRes.state.body)
  assert.equal(payload.ok, true)
  assert.equal(Array.isArray(payload.groups), true)
  assert.equal(payload.groups.every((group) => typeof group.root === 'string'), true, 'every group is a real root')

  const badDetail = fakeResponse()
  await routes.get(ROUTES.detail)({ ...local, url: ROUTES.detail + '?source=user-agents&name=' }, badDetail)
  assert.equal(badDetail.state.status, 404)
  console.log('ok  routes: loopback fence, method fence, list and detail shapes')
}

/**
 * Serve the routes on a real loopback socket and read them back with fetch —
 * the shape a browser actually sees, including the socket-level fence.
 * @returns {Promise<void>} resolves once the server is closed.
 */
async function testOverRealSocket() {
  const routes = new Map()
  apply({ webServer: { register: ({ path, handler }) => routes.set(path, handler) } })
  const server = createServer((req, res) => {
    const handler = routes.get(new URL(req.url, 'http://localhost').pathname)
    if (handler === undefined) { res.writeHead(404).end(); return }
    handler(req, res)
  })
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  const base = 'http://127.0.0.1:' + server.address().port
  try {
    const health = await (await fetch(base + ROUTES.health)).json()
    assert.equal(health.ok, true)
    assert.deepEqual(health.routes, ROUTES)

    const listResponse = await fetch(base + ROUTES.list)
    assert.equal(listResponse.status, 200)
    assert.equal(listResponse.headers.get('content-type'), 'application/json; charset=utf-8')
    const list = await listResponse.json()
    assert.equal(list.ok, true)
    assert.equal(typeof list.cwd, 'string')
    assert.equal(list.groups.every((group) => typeof group.origin === 'string' && Array.isArray(group.skills)), true)

    const rejected = await fetch(base + ROUTES.list, { method: 'POST' })
    assert.equal(rejected.status, 405)

    const firstSkill = list.groups.flatMap((group) => group.skills).find((skill) => skill.valid && typeof skill.path === 'string')
    if (firstSkill !== undefined) {
      const detail = await (await fetch(base + ROUTES.detail + '?source=' + encodeURIComponent(firstSkill.source) + '&name=' + encodeURIComponent(firstSkill.name))).json()
      assert.equal(detail.ok, true)
      assert.equal(typeof detail.content, 'string')
      assert.equal(detail.skill.name, firstSkill.name)
    }
    console.log('ok  routes answer over a real loopback socket' + (firstSkill === undefined ? ' (no local skill to preview)' : ''))
  } finally {
    await new Promise((resolve) => { server.close(resolve) })
  }
}

const FLAG = 'disable-model-invocation'

/**
 * The frontmatter rewriter: exactly one key changes, everything else survives.
 * @returns {void}
 */
function testFrontmatterRewrite() {
  // Inserted before the closing delimiter, leaving every other line untouched.
  const original = [
    '---',
    '# a comment',
    'name: demo-skill',
    "description: 'quoted: value'",
    'whenToUse: >',
    '  wrapped line one',
    '  wrapped line two',
    'metadata:',
    '  nested: keep me',
    '---',
    '',
    '# body',
    '',
  ].join('\n')
  const disabled = setFrontmatterFlag(original, FLAG, true)
  assert.equal(disabled.ok, true)
  assert.equal(disabled.changed, true)
  assert.equal(disabled.text, original.replace('---\n\n# body', FLAG + ': true\n---\n\n# body'))
  assert.equal(parseFrontmatter(disabled.text).data[FLAG], 'true')
  assert.equal(parseFrontmatter(disabled.text).data.whenToUse, 'wrapped line one wrapped line two', 'block scalar survives')
  assert.equal(parseFrontmatter(disabled.text).body, '# body\n')

  // Enabling removes the key, restoring the original bytes exactly.
  const enabled = setFrontmatterFlag(disabled.text, FLAG, null)
  assert.equal(enabled.changed, true)
  assert.equal(enabled.text, original, 'a round trip is byte-identical')

  // Both directions are idempotent.
  assert.deepEqual(setFrontmatterFlag(original, FLAG, null), { ok: true, text: original, changed: false })
  assert.deepEqual(setFrontmatterFlag(disabled.text, FLAG, true), { ok: true, text: disabled.text, changed: false })

  // An existing value is replaced in place, not appended.
  const explicitFalse = ['---', 'name: demo', FLAG + ': false', '---', 'body', ''].join('\n')
  const flipped = setFrontmatterFlag(explicitFalse, FLAG, true)
  assert.equal(flipped.text, ['---', 'name: demo', FLAG + ': true', '---', 'body', ''].join('\n'))
  assert.equal(flipped.text.split(FLAG).length - 1, 1, 'the key appears once')

  // A key-like line inside a block scalar is content, not a key.
  const trap = ['---', 'name: demo', 'description: |', '  ' + FLAG + ': true', '---', 'body', ''].join('\n')
  const trapped = setFrontmatterFlag(trap, FLAG, true)
  assert.equal(trapped.text, ['---', 'name: demo', 'description: |', '  ' + FLAG + ': true', FLAG + ': true', '---', 'body', ''].join('\n'))
  assert.equal(setFrontmatterFlag(trap, FLAG, null).changed, false, 'block-scalar content is never removed')

  // Line endings and a BOM are preserved.
  const crlf = ['---', 'name: demo', '---', 'body', ''].join('\r\n')
  const crlfOut = setFrontmatterFlag(crlf, FLAG, true)
  assert.equal(crlfOut.text.includes('\r\n' + FLAG + ': true\r\n'), true)
  assert.equal(crlfOut.text.includes('\n\n'), false, 'no stray LF-only line')
  assert.equal(setFrontmatterFlag('\uFEFF' + crlf, FLAG, true).text.startsWith('\uFEFF---'), true)

  // Malformed inputs are refused rather than guessed at.
  assert.deepEqual(setFrontmatterFlag('# no frontmatter\n', FLAG, true), { ok: false, error: 'no-frontmatter' })
  assert.deepEqual(setFrontmatterFlag('---\nname: demo\n', FLAG, true), { ok: false, error: 'unterminated-frontmatter' })
  assert.deepEqual(setFrontmatterFlag(null, FLAG, true), { ok: false, error: 'unreadable' })
  console.log('ok  frontmatter rewrite: one key changes, comments/scalars/CRLF survive')
}

/**
 * The switch end to end: real files, symlinks, modes and refusals.
 * @param {{ home: string, project: string, env: object }} fixture - the fixture.
 * @returns {Promise<void>} resolves when the checks pass.
 */
async function testSwitch({ home, project, env }) {
  const where = { cwd: project, env, home }
  const path = join(home, '.agents', 'skills', 'public-only', 'SKILL.md')
  const before = await readFile(path, 'utf8')
  await chmod(path, 0o600)

  const off = await setModelInvocation({ source: 'user-agents', name: 'public-only', enabled: false, ...where })
  assert.equal(off.ok, true)
  assert.equal(off.changed, true)
  assert.equal(off.skill.modelInvocable, false, 'the answer reflects the file on disk')
  assert.equal(off.skill.valid, true)
  assert.match(await readFile(path, 'utf8'), new RegExp('^' + FLAG + ': true$', 'm'))
  assert.equal((await stat(path)).mode & 0o777, 0o600, 'the file mode survives the atomic replace')

  const again = await setModelInvocation({ source: 'user-agents', name: 'public-only', enabled: false, ...where })
  assert.equal(again.changed, false, 'switching off twice rewrites nothing')

  const on = await setModelInvocation({ source: 'user-agents', name: 'public-only', enabled: true, ...where })
  assert.equal(on.changed, true)
  assert.equal(on.skill.modelInvocable, true)
  assert.equal(await readFile(path, 'utf8'), before, 'a round trip restores the original bytes')

  // A skill reached through a symlinked DIRECTORY: the link must survive and
  // the file behind it must carry the flag.
  const linkedDir = join(home, '.dsh', 'skills', 'linked-skill')
  assert.equal((await lstat(linkedDir)).isSymbolicLink(), true, 'fixture sanity: the bundle dir is a symlink')
  const realTarget = await realpath(join(linkedDir, 'SKILL.md'))
  const linked = await setModelInvocation({ source: 'user-dsh', name: 'linked-skill', enabled: false, ...where })
  assert.equal(linked.ok, true)
  assert.equal((await lstat(linkedDir)).isSymbolicLink(), true, 'the directory symlink survives')
  assert.match(await readFile(realTarget, 'utf8'), new RegExp('^' + FLAG + ': true$', 'm'), 'the target carries the flag')
  await setModelInvocation({ source: 'user-dsh', name: 'linked-skill', enabled: true, ...where })

  // A skill that IS a symlinked FILE: writing must follow the link instead of
  // replacing it with a regular file (this is what realpath() buys).
  const customRoot = await mkdtemp(join(tmpdir(), 'dsm-custom-'))
  try {
    const realFile = join(customRoot, 'real-target.md')
    const aliasFile = join(customRoot, 'flat-alias.md')
    await writeFile(realFile, skillFile({ name: 'flat-alias', description: 'reached through a file symlink' }), 'utf8')
    await symlink(realFile, aliasFile, 'file')
    const custom = { cwd: project, env, home, customDirs: [customRoot] }
    const aliased = await setModelInvocation({ source: 'custom-0', name: 'flat-alias', enabled: false, ...custom })
    assert.equal(aliased.ok, true, 'the aliased skill is switchable: ' + String(aliased.error))
    assert.equal((await lstat(aliasFile)).isSymbolicLink(), true, 'the file symlink is followed, not replaced')
    assert.match(await readFile(realFile, 'utf8'), new RegExp('^' + FLAG + ': true$', 'm'), 'the link target was rewritten')
  } finally {
    await rm(customRoot, { recursive: true, force: true })
  }

  // Refusals: never rewrite what could not be parsed, named or bounded.
  assert.match((await setModelInvocation({ source: 'project-agents', name: 'camel', enabled: false, ...where })).error, /^invalid-skill:/)
  assert.equal((await setModelInvocation({ source: 'user-agents', name: '../escape', enabled: false, ...where })).error, 'invalid-name')
  assert.equal((await setModelInvocation({ source: 'nope', name: 'public-only', enabled: false, ...where })).error, 'unknown-source')
  assert.equal((await setModelInvocation({ source: 'user-agents', name: 'missing', enabled: false, ...where })).error, 'skill-not-found')
  assert.equal((await setModelInvocation({ source: 'user-agents', name: 'public-only', enabled: 'yes', ...where })).error, 'invalid-enabled')
  console.log('ok  switch writes the flag atomically, keeps symlinks and modes, refuses the rest')
}

/**
 * The switch route: POST-only, loopback-only, bounded body.
 * @param {{ home: string, project: string, env: object }} fixture - the fixture.
 * @returns {Promise<void>} resolves when the checks pass.
 */
async function testSwitchRoute({ project, env }) {
  // The route resolves roots from the ambient environment, so point that at the
  // fixture for the duration. A test must never rewrite the developer's own
  // skills.
  const saved = { DSH_HOME: process.env.DSH_HOME, DSH_AGENTS_HOME: process.env.DSH_AGENTS_HOME }
  process.env.DSH_HOME = env.DSH_HOME
  process.env.DSH_AGENTS_HOME = env.DSH_AGENTS_HOME
  try {
    await runSwitchRouteChecks(project)
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

/**
 * The switch route checks, with the environment already pointed at the fixture.
 * @param {string} project - fixture project directory.
 * @returns {Promise<void>} resolves when the checks pass.
 */
async function runSwitchRouteChecks(project) {
  const routes = new Map()
  apply({ webServer: { register: ({ path, handler }) => routes.set(path, handler) } })
  const handler = routes.get(ROUTES.toggle)

  /**
   * Drive the route with one JSON body.
   * @param {object} options - request shape.
   * @returns {Promise<object>} status and parsed payload.
   */
  const call = async ({ method = 'POST', body = {}, peer = '127.0.0.1', host = '127.0.0.1:3080', raw = null } = {}) => {
    const res = fakeResponse()
    const text = raw ?? JSON.stringify(body)
    const req = Readable.from([Buffer.from(text, 'utf8')])
    req.method = method
    req.url = ROUTES.toggle
    req.socket = { remoteAddress: peer }
    req.headers = { host }
    await handler(req, res)
    return { status: res.state.status, payload: res.state.body === undefined ? null : JSON.parse(res.state.body) }
  }

  assert.equal((await call({ method: 'GET' })).status, 405, 'the switch is POST-only')
  assert.equal((await call({ peer: '192.168.1.20', host: '192.168.1.20:3080' })).status, 403, 'LAN callers cannot write')
  assert.equal((await call({ raw: 'not json' })).payload.error, 'invalid-body')
  assert.equal((await call({ raw: '[1,2]' })).payload.error, 'invalid-body')
  assert.equal((await call({ raw: '{"pad":"' + 'x'.repeat(9000) + '"}' })).payload.error, 'body-too-large')
  assert.equal((await call({ body: { source: 'user-agents', name: 'public-only', cwd: project } })).payload.error, 'invalid-enabled')

  const denied = await call({ body: { source: 'user-agents', name: '../escape', enabled: false, cwd: project } })
  assert.equal(denied.status, 400)
  assert.equal(denied.payload.error, 'invalid-name')

  const ok = await call({ body: { source: 'user-agents', name: 'public-only', enabled: false, cwd: project } })
  assert.equal(ok.status, 200)
  assert.equal(ok.payload.ok, true)
  assert.equal(ok.payload.skill.modelInvocable, false)
  await call({ body: { source: 'user-agents', name: 'public-only', enabled: true, cwd: project } })
  console.log('ok  switch route: POST-only, loopback-only, bounded body, real effect')
}

/**
 * The inject fence: the plugin must never read an undeclared service directly.
 * @returns {Promise<void>} resolves when the checks pass.
 */
async function testInjectFence() {
  const bare = fencedContext({ declared: { webServer: { register: () => {} } } })
  assert.throws(() => bare.skills, /cannot get property "skills" without inject/, 'the double must reproduce the real fence')
  assert.equal(readSkillsService(bare), undefined, 'the probe must not throw when no skills service exists')
  assert.equal(await readRegistry(bare, process.cwd()), null)

  // The list route used to answer 500 with the fence message; it must be 200.
  const routes = new Map()
  apply(fencedContext({
    declared: { webServer: { register: ({ path, handler }) => routes.set(path, handler) } },
  }))
  const res = fakeResponse()
  await routes.get(ROUTES.list)(
    { method: 'GET', url: ROUTES.list, socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:3080' } },
    res,
  )
  assert.equal(res.state.status, 200, 'list must not 500 under the inject fence')
  const payload = JSON.parse(res.state.body)
  assert.equal(payload.ok, true)
  assert.ok(!JSON.stringify(payload).includes('without inject'), 'no fence error may reach the browser')
  assert.equal(payload.registry.available, false, 'no skills service means an unavailable registry')

  // With an active skills service reachable through ctx.get, the merge happens.
  const withService = fencedContext({
    declared: { webServer: { register: () => {} } },
    services: {
      skills: {
        snapshot: async () => ({
          complete: true,
          skills: [{ name: 'runtime-only-skill', description: 'from the registry', provider: 'runtime', invocation: { modelInvocable: true, userInvocable: false } }],
        }),
      },
    },
  })
  assert.equal(typeof readSkillsService(withService)?.snapshot, 'function')
  const view = await readRegistry(withService, process.cwd())
  assert.deepEqual(view, { skills: [{ name: 'runtime-only-skill', description: 'from the registry', whenToUse: undefined, provider: 'runtime', modelInvocable: true, userInvocable: false }], complete: true })

  // A service that rejects must degrade to "no registry", not to a 500.
  const broken = fencedContext({
    declared: { webServer: { register: () => {} } },
    services: { skills: { snapshot: async () => { throw new Error('boom') } } },
  })
  assert.equal(await readRegistry(broken, process.cwd()), null)
  console.log('ok  inject fence: optional skills service is probed, never read directly')
}


/* ------------------------------------------------------------------ *
 * Groups
 * ------------------------------------------------------------------ */

/**
 * The store normalizer: anything unusable is dropped, the built-in group is an
 * invariant rather than a row that happens to be there.
 * @returns {void}
 */
function testStoreNormalization() {
  const fresh = normalizeStore(null)
  assert.equal(fresh.groups.length, 1)
  assert.equal(fresh.groups[0].id, DEFAULT_GROUP_ID)
  assert.equal(fresh.groups[0].builtin, true)
  assert.equal(fresh.groups[0].members, null, 'the built-in group is resolved against the catalog, not stored')
  assert.equal(fresh.activeGroupId, DEFAULT_GROUP_ID)

  const messy = normalizeStore({
    activeGroupId: 'ghost',
    groups: [
      { id: 'g-1', name: '  Frontend  ', members: ['user-agents::a', 'user-agents::a', 'bad ref', 42, '../../etc::x'], disabled: ['user-agents::a'] },
      { id: 'g-1', name: 'duplicate id' },
      { id: 'bad id', name: 'x' },
      null,
      { id: DEFAULT_GROUP_ID, name: 'renamed', disabled: ['user-dsh::keep'] },
    ],
  })
  assert.deepEqual(messy.groups.map((group) => group.id), [DEFAULT_GROUP_ID, 'g-1'])
  assert.equal(messy.groups[0].name, DEFAULT_GROUP_ID, 'the built-in group cannot be renamed through the file either')
  assert.deepEqual(messy.groups[0].disabled, ['user-dsh::keep'], 'its switches do survive a reload')
  assert.equal(messy.groups[1].name, 'Frontend')
  assert.deepEqual(messy.groups[1].members, ['user-agents::a'], 'malformed references never enter a group')
  assert.equal(messy.activeGroupId, DEFAULT_GROUP_ID, 'an active id with no group falls back')

  assert.deepEqual(parseRef('user-agents::flat-one'), { source: 'user-agents', name: 'flat-one' })
  assert.equal(parseRef('user-agents::../escape'), null)
  assert.equal(parseRef('user-agents:flat-one'), null)
  assert.equal(parseRef(42), null)
  assert.deepEqual(sanitizeRefs(['a::b', 'a::b', '/etc/passwd']), ['a::b'])
  console.log('ok  group store normalizes, de-duplicates and refuses path-like references')
}

/**
 * The pure mutation surface, including everything it must refuse.
 * @returns {void}
 */
function testMutations() {
  const base = normalizeStore(null)
  const created = mutateStore(base, { action: 'create', name: 'Frontend', description: 'ui work', refs: ['user-dsh::alpha'] })
  assert.equal(created.ok, true)
  assert.equal(created.applies, false, 'a new group is not active, so nothing is written')
  const id = created.groupId
  const store = created.store
  assert.equal(store.groups.length, 2)

  assert.equal(mutateStore(store, { action: 'create', name: 'frontend' }).error, 'duplicate-name')
  assert.equal(mutateStore(store, { action: 'create', name: '   ' }).error, 'invalid-name')
  assert.equal(mutateStore(store, { action: 'delete', id: DEFAULT_GROUP_ID }).error, 'builtin-group-locked')
  assert.equal(mutateStore(store, { action: 'update', id: DEFAULT_GROUP_ID, name: 'renamed' }).error, 'builtin-group-locked')
  assert.equal(mutateStore(store, { action: 'add-members', id: DEFAULT_GROUP_ID, refs: ['user-dsh::alpha'] }).error, 'builtin-group-covers-all')
  assert.equal(mutateStore(store, { action: 'toggle', id: 'nope', ref: 'user-dsh::alpha', enabled: false }).error, 'unknown-group')
  assert.equal(mutateStore(store, { action: 'toggle', id, ref: 'user-dsh::../x', enabled: false }).error, 'invalid-ref')
  assert.equal(mutateStore(store, { action: 'toggle', id, ref: 'user-dsh::alpha', enabled: 'yes' }).error, 'invalid-enabled')
  assert.equal(mutateStore(store, { action: 'toggle', id, ref: 'user-dsh::stranger', enabled: false }).error, 'not-a-member')
  assert.equal(mutateStore(store, { action: 'whatever', id }).error, 'unknown-action')

  const off = mutateStore(store, { action: 'toggle', id, ref: 'user-dsh::alpha', enabled: false })
  assert.equal(off.ok, true)
  assert.equal(off.applies, false, 'switching inside an inactive group never touches a file')
  assert.deepEqual(off.store.groups[1].disabled, ['user-dsh::alpha'])
  // The same skill in the built-in group is untouched: groups are independent.
  assert.deepEqual(off.store.groups[0].disabled, [])

  const added = mutateStore(off.store, { action: 'add-members', id, refs: ['user-dsh::beta', 'user-dsh::alpha'] })
  assert.deepEqual(added.store.groups[1].members, ['user-dsh::alpha', 'user-dsh::beta'], 'adding is idempotent and ordered')
  const removed = mutateStore(added.store, { action: 'remove-members', id, refs: ['user-dsh::alpha'] })
  assert.deepEqual(removed.store.groups[1].members, ['user-dsh::beta'])
  assert.deepEqual(removed.store.groups[1].disabled, [], 'a removed member takes its switch with it')

  const activated = mutateStore(removed.store, { action: 'activate', id })
  assert.equal(activated.store.activeGroupId, id)
  assert.equal(activated.applies, true)
  const deleted = mutateStore(activated.store, { action: 'delete', id })
  assert.equal(deleted.store.activeGroupId, DEFAULT_GROUP_ID, 'deleting the active group falls back to default')
  assert.equal(deleted.applies, true)
  console.log('ok  group mutations: create, rename, membership, switches, activation, refusals')
}

/**
 * Groups end to end against real skill files: the store persists, only the
 * ACTIVE group reaches disk, and default restores what it found.
 * @param {{ home: string, project: string, env: object }} fixture - the fixture.
 * @returns {Promise<void>} resolves when the checks pass.
 */
async function testGroupsOverFiles({ home, project, env }) {
  const where = { cwd: project, env, home }
  const publicOnly = join(home, '.agents', 'skills', 'public-only', 'SKILL.md')
  const projectTool = join(project, '.dsh', 'skills', 'project-tool', 'SKILL.md')
  const beforePublic = await readFile(publicOnly, 'utf8')

  const first = await readGroupView(where)
  assert.equal(first.activeGroupId, DEFAULT_GROUP_ID)
  assert.equal(first.groups.length, 1)
  const builtin = first.groups[0]
  assert.equal(builtin.coversAll, true)
  assert.equal(builtin.counts.total, 8, 'the default group holds every catalogued skill')
  assert.deepEqual(builtin.members.filter((row) => !row.enabled).map((row) => row.ref), ['project-dsh::project-tool'],
    'first run seeds the default switches from the files, changing nothing')
  assert.deepEqual(first.pending, { enable: [], disable: [] }, 'a seeded default is already what the files say')
  assert.equal(JSON.parse(await readFile(storeFile({ env, home }), 'utf8')).version, 1, 'the store is persisted')

  // A second group with two members, created while default stays active.
  const created = await runGroupAction({
    action: 'create',
    name: 'Docs only',
    description: 'a narrow profile',
    refs: ['user-agents::public-only', 'user-agents::flat-one'],
  }, where)
  assert.equal(created.ok, true)
  const narrow = created.groups.find((group) => group.id === created.groupId)
  assert.equal(narrow.counts.total, 2)
  assert.equal(created.activeGroupId, DEFAULT_GROUP_ID)
  assert.equal(await readFile(publicOnly, 'utf8'), beforePublic, 'creating a group writes no skill file')

  // Switching a skill off inside the INACTIVE group is remembered only.
  const switched = await runGroupAction({ action: 'toggle', id: created.groupId, ref: 'user-agents::flat-one', enabled: false }, where)
  assert.equal(switched.ok, true)
  assert.equal(switched.applied, null, 'an inactive group never projects')
  assert.equal(switched.groups.find((group) => group.id === created.groupId).counts.disabled, 1)
  assert.equal(switched.groups.find((group) => group.id === DEFAULT_GROUP_ID).members
    .find((row) => row.ref === 'user-agents::flat-one').enabled, true, 'the same skill stays on in the other group')
  assert.match(await readFile(join(home, '.agents', 'skills', 'flat-one.md'), 'utf8'), /^name: flat-one$/m)
  assert.doesNotMatch(await readFile(join(home, '.agents', 'skills', 'flat-one.md'), 'utf8'), new RegExp('^' + FLAG, 'm'))

  // Activating it projects: its enabled member stays on, everything else off.
  const activated = await runGroupAction({ action: 'activate', id: created.groupId }, where)
  assert.equal(activated.ok, true)
  assert.equal(activated.activeGroupId, created.groupId)
  assert.equal(activated.applied.ok, true)
  assert.deepEqual(activated.pending, { enable: [], disable: [] }, 'after a projection nothing is left to write')
  assert.doesNotMatch(await readFile(publicOnly, 'utf8'), new RegExp('^' + FLAG, 'm'), 'an enabled member keeps model invocation')
  assert.match(await readFile(join(home, '.agents', 'skills', 'flat-one.md'), 'utf8'), new RegExp('^' + FLAG + ': true$', 'm'), 'a member switched off is disabled')
  assert.match(await readFile(join(home, '.dsh', 'skills', 'shared-name', 'SKILL.md'), 'utf8'), new RegExp('^' + FLAG + ': true$', 'm'), 'a non-member is disabled')

  // Back to default: the file states it was seeded with come back.
  const restored = await runGroupAction({ action: 'activate', id: DEFAULT_GROUP_ID }, where)
  assert.equal(restored.ok, true)
  assert.equal(await readFile(publicOnly, 'utf8'), beforePublic, 'a round trip restores the original bytes')
  assert.doesNotMatch(await readFile(join(home, '.agents', 'skills', 'flat-one.md'), 'utf8'), new RegExp('^' + FLAG, 'm'))
  assert.match(await readFile(projectTool, 'utf8'), new RegExp('^' + FLAG + ': true$', 'm'), 'a skill disabled before the plugin ran stays disabled')

  // A member whose file disappeared is reported, never silently dropped.
  const ghost = await runGroupAction({ action: 'add-members', id: created.groupId, refs: ['user-dsh::not-installed'] }, where)
  const ghostRow = ghost.groups.find((group) => group.id === created.groupId).members.find((row) => row.ref === 'user-dsh::not-installed')
  assert.equal(ghostRow.missing, true)
  assert.equal(ghostRow.onDisk, null)

  const gone = await runGroupAction({ action: 'delete', id: created.groupId }, where)
  assert.equal(gone.groups.length, 1)
  assert.equal(gone.activeGroupId, DEFAULT_GROUP_ID)
  console.log('ok  groups persist, stay independent, and only the active one reaches the files')
}

/**
 * The group routes: read is GET-only, writes are POST-only, both loopback-only.
 * @param {{ home: string, project: string, env: object }} fixture - the fixture.
 * @returns {Promise<void>} resolves when the checks pass.
 */
async function testGroupRoutes({ project, env }) {
  const saved = { DSH_HOME: process.env.DSH_HOME, DSH_AGENTS_HOME: process.env.DSH_AGENTS_HOME }
  process.env.DSH_HOME = env.DSH_HOME
  process.env.DSH_AGENTS_HOME = env.DSH_AGENTS_HOME
  try {
    const routes = new Map()
    apply({ webServer: { register: ({ path, handler }) => routes.set(path, handler) } })
    const local = { socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:3080' } }

    const readRes = fakeResponse()
    await routes.get(ROUTES.groups)({ ...local, method: 'GET', url: ROUTES.groups + '?cwd=' + encodeURIComponent(project) }, readRes)
    assert.equal(readRes.state.status, 200)
    const view = JSON.parse(readRes.state.body)
    assert.equal(view.ok, true)
    assert.equal(view.groups[0].id, DEFAULT_GROUP_ID)

    const wrongMethod = fakeResponse()
    await routes.get(ROUTES.groups)({ ...local, method: 'POST', url: ROUTES.groups }, wrongMethod)
    assert.equal(wrongMethod.state.status, 405)

    const remote = fakeResponse()
    await routes.get(ROUTES.groupsMutate)({
      ...local, method: 'POST', url: ROUTES.groupsMutate, socket: { remoteAddress: '192.168.1.20' }, headers: { host: '192.168.1.20:3080' },
    }, remote)
    assert.equal(remote.state.status, 403, 'LAN callers cannot edit groups')

    const call = async (body) => {
      const res = fakeResponse()
      const req = Readable.from([Buffer.from(JSON.stringify(body), 'utf8')])
      req.method = 'POST'
      req.url = ROUTES.groupsMutate
      req.socket = local.socket
      req.headers = local.headers
      await routes.get(ROUTES.groupsMutate)(req, res)
      return { status: res.state.status, payload: JSON.parse(res.state.body) }
    }
    const bad = await call({ action: 'delete', id: DEFAULT_GROUP_ID, cwd: project })
    assert.equal(bad.status, 400)
    assert.equal(bad.payload.error, 'builtin-group-locked')

    const made = await call({ action: 'create', name: 'Route group', cwd: project })
    assert.equal(made.status, 200)
    assert.equal(made.payload.groups.length, 2)
    const removed = await call({ action: 'delete', id: made.payload.groupId, cwd: project })
    assert.equal(removed.payload.groups.length, 1)
    console.log('ok  group routes: read fence, write fence, real store round trip')
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

testFrontmatter()
testFrontmatterRewrite()
testRoots()
testStoreNormalization()
testMutations()
await withFixture(async (fixture) => {
  await testCatalog(fixture)
  await testRegistryMerge(fixture)
  await testDetail(fixture)
  await testSwitch(fixture)
  await testSwitchRoute(fixture)
  await testGroupsOverFiles(fixture)
  await testGroupRoutes(fixture)
})
await testRoutes()
await testInjectFence()
await testOverRealSocket()
console.log('\nhost half: all checks passed')
