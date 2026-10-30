/** Filesystem and HTTP contracts for skill creation, installation and deletion. */
import assert from 'node:assert/strict'
import { lstat, mkdtemp, mkdir, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { addSkill, deleteSkill, apply, collectCatalog, ROUTES, parseFrontmatter } from '../lib/index.js'
import { githubSource } from '../lib/skill-import.js'

const base = await mkdtemp(join(tmpdir(), 'dsm-authoring-'))
const options = { cwd: join(base, 'project'), home: join(base, 'home'), env: { DSH_HOME: join(base, 'home/.dsh'), DSH_AGENTS_HOME: join(base, 'home/.agents') } }
const create = overrides => ({ scope: 'project', name: 'new-skill', description: '用途: "引用"\n第二行 # literal', instructions: '# Steps\n\nDo the work.', ...overrides })
const markdown = name => Buffer.from(`---\nname: ${name}\ndescription: Imported instructions\n---\n\n# Instructions\n\nUse this skill.\n`)
const projectSkills = join(options.cwd, '.dsh/skills')
const deleteRequest = ({ source, slug, format, path, bytes, updatedAt, symlink }) => ({ source, slug, format, path, bytes, updatedAt, symlink })
const listed = async (source, slug, format = 'bundle') => (await collectCatalog(options)).groups.find(group => group.id === source).skills.find(skill => skill.slug === slug && skill.format === format)
const envBefore = { DSH_HOME: process.env.DSH_HOME, DSH_AGENTS_HOME: process.env.DSH_AGENTS_HOME }
try {
  await mkdir(join(options.cwd, '.git'), { recursive: true })
  const created = await addSkill('create', create(), options)
  assert.equal(created.ok, true)
  assert.equal(created.skill.source, 'project-dsh')
  const content = await readFile(created.skill.path, 'utf8')
  assert.equal(parseFrontmatter(content).data.description, create().description)
  assert.equal(created.skill.valid, true)
  assert.equal(created.skill.path, join(projectSkills, 'new-skill/SKILL.md'))
  assert.equal((await addSkill('create', create(), options)).error, 'skill-already-exists')
  assert.equal(await readFile(created.skill.path, 'utf8'), content)
  for (const name of ['../escape', 'Bad_Name', '-bad', 'x'.repeat(65)]) assert.equal((await addSkill('create', create({ name }), options)).error, 'invalid-skill-name')
  assert.equal((await addSkill('create', create({ scope: '/tmp' }), options)).error, 'invalid-skill-scope')
  assert.equal((await addSkill('create', create({ instructions: ' ' }), options)).error, 'missing-instructions')
  assert.equal((await addSkill('create', create({ instructions: 'x'.repeat(1024 * 1024) }), options)).error, 'skill-too-large')
  const parallel = await Promise.all([1, 2].map(() => addSkill('create', create({ name: 'one-winner' }), options)))
  assert.equal(parallel.filter(result => result.ok).length, 1)
  await writeFile(join(projectSkills, 'flat.md'), markdown('flat'))
  assert.equal((await addSkill('create', create({ name: 'flat' }), options)).error, 'skill-already-exists')
  await mkdir(join(projectSkills, 'occupied'))
  assert.equal((await addSkill('create', create({ name: 'occupied' }), options)).error, 'skill-already-exists')
  const other = join(base, 'other-project')
  await mkdir(other)
  await symlink(join(options.cwd, '.dsh'), join(other, '.dsh'))
  assert.equal((await addSkill('create', create({ name: 'unsafe-target' }), { ...options, cwd: other })).error, 'unsafe-target-directory')
  console.log('ok  create: valid Markdown, scopes, bounded fields, conflicts, concurrency and target symlinks')

  const source = join(base, 'source')
  await mkdir(join(source, 'scripts'), { recursive: true })
  await mkdir(join(source, 'assets'))
  await mkdir(join(source, '.git'))
  await writeFile(join(source, '.git/config'), 'ignored')
  await writeFile(join(source, 'SKILL.md'), markdown('imported-skill'))
  await writeFile(join(source, 'scripts/run.sh'), '#!/bin/sh\necho untouched\n', { mode: 0o755 })
  await writeFile(join(source, 'assets/pixel.bin'), Buffer.from([0, 1, 254, 255]))
  const installed = await addSkill('install', { kind: 'local', source, scope: 'user' }, options)
  assert.equal(installed.ok, true)
  assert.equal(installed.files, 3)
  assert.equal(installed.skill.source, 'user-dsh')
  const target = join(options.env.DSH_HOME, 'skills/imported-skill')
  assert.deepEqual(await readFile(join(target, 'assets/pixel.bin')), Buffer.from([0, 1, 254, 255]))
  assert.ok((await stat(join(target, 'scripts/run.sh'))).mode & 0o111)
  assert.equal((await readdir(target)).includes('.git'), false)
  assert.ok((await collectCatalog(options)).groups.flatMap(row => row.skills).some(row => row.name === 'imported-skill'))
  assert.equal(await readFile(join(source, 'SKILL.md'), 'utf8'), markdown('imported-skill').toString())
  await writeFile(join(base, 'standalone.md'), markdown('standalone'))
  assert.equal((await addSkill('install', { kind: 'local', source: join(base, 'standalone.md'), scope: 'project' }, options)).ok, true)
  await writeFile(join(base, 'invalid.md'), '# No metadata')
  assert.equal((await addSkill('install', { kind: 'local', source: join(base, 'invalid.md'), scope: 'project' }, options)).error, 'missing-frontmatter')
  await symlink(join(base, 'standalone.md'), join(source, 'linked.md'))
  assert.equal((await addSkill('install', { kind: 'local', source, scope: 'project' }, options)).error, 'source-symlink')
  assert.equal((await addSkill('install', { kind: 'local', source: '../source', scope: 'project' }, options)).error, 'absolute-source-required')
  console.log('ok  local install: bundles, executable and binary assets, standalone Markdown, validation and no source changes')

  assert.deepEqual(githubSource('https://github.com/acme/skills/tree/main/skills/demo'), { owner: 'acme', repo: 'skills', directory: 'skills/demo', ref: 'main' })
  assert.equal(githubSource('https://github.com/acme/skills/blob/main/skills/demo/SKILL.md').directory, 'skills/demo')
  assert.equal(githubSource('https://github.com/acme/skills', { ref: 'feature/slash' }).ref, 'feature/slash')
  for (const url of ['http://github.com/a/b', 'https://localhost/a/b', 'https://user@github.com/a/b', 'https://github.com/a/b?token=x']) assert.throws(() => githubSource(url))
  assert.throws(() => githubSource('https://github.com/a/b', { directory: '../escape' }))
  const sha = 'a'.repeat(40)
  let tree = [
    { path: 'skills/remote/SKILL.md', type: 'blob', mode: '100644', size: 100 },
    { path: 'skills/remote/scripts/run.sh', type: 'blob', mode: '100755', size: 20 },
  ]
  const fetched = []
  const fetcher = async (url, init) => {
    fetched.push(url)
    assert.equal(init.redirect, 'error')
    if (url.includes('/commits/')) return Response.json({ sha })
    if (url.includes('/git/trees/')) return Response.json({ tree, truncated: false })
    assert.ok(url.startsWith('https://raw.githubusercontent.com/acme/skills/' + sha + '/'), 'all assets are pinned to the resolved commit')
    return new Response(url.endsWith('SKILL.md') ? markdown('remote-skill') : '#!/bin/sh\necho remote\n')
  }
  const remoteRequest = { scope: 'project', kind: 'github', source: 'https://github.com/acme/skills' }
  const remote = await addSkill('install', remoteRequest, { ...options, fetcher })
  assert.equal(remote.ok, true, JSON.stringify(remote))
  assert.equal(remote.files, 2)
  assert.equal(fetched.length, 4, 'a single nested skill can be resolved from a repository URL')
  tree.push({ path: 'other/SKILL.md', type: 'blob', mode: '100644', size: 10 })
  assert.equal((await addSkill('install', remoteRequest, { ...options, fetcher })).error, 'skill-directory-required')
  tree = [{ path: 'SKILL.md', type: 'blob', mode: '120000' }]
  assert.equal((await addSkill('install', remoteRequest, { ...options, fetcher })).error, 'source-symlink')
  tree = [{ path: 'SKILL.md', type: 'blob', mode: '100644', size: 17 * 1024 * 1024 }]
  assert.equal((await addSkill('install', remoteRequest, { ...options, fetcher })).error, 'bundle-too-large')
  assert.equal((await addSkill('install', remoteRequest, { ...options, fetcher: async () => new Response('', { status: 429 }) })).error, 'github-rate-limit')
  // A conflicting resource prevents publication and rolls the reserved folder back.
  tree = [{ path: 'SKILL.md', type: 'blob', mode: '100644' }, { path: 'SKILL.md/child', type: 'blob', mode: '100644' }]
  const collisionFetch = async (url, init) => url.endsWith('/SKILL.md') ? new Response(markdown('rollback')) : fetcher(url, init)
  assert.equal((await addSkill('install', remoteRequest, { ...options, fetcher: collisionFetch })).ok, false)
  await assert.rejects(stat(join(projectSkills, 'rollback')), { code: 'ENOENT' })
  console.log('ok  GitHub install: URL parsing, pinned resources, complete bundles, limits, errors and failure cleanup')

  const removable = (await addSkill('create', create({ name: 'remove-me' }), options)).skill
  const removal = deleteRequest(removable)
  const removalDir = join(projectSkills, 'remove-me')
  await mkdir(join(removalDir, 'assets'))
  await writeFile(join(removalDir, 'assets/keep-until-deleted.bin'), Buffer.from([0, 255]))
  await symlink(source, join(removalDir, 'external-assets'))
  const sharedDir = join(options.env.DSH_AGENTS_HOME, 'skills/remove-me')
  await mkdir(sharedDir, { recursive: true })
  await writeFile(join(sharedDir, 'SKILL.md'), markdown('remove-me'))
  const sharedRemoval = deleteRequest(await listed('user-agents', 'remove-me'))
  for (const request of [sharedRemoval, { ...removal, source: 'custom-0' }]) assert.equal((await deleteSkill(request, options)).error, 'delete-source-forbidden')
  for (const slug of ['../remove-me', '..', '.hidden', 'a/b', 'a\\b', 'a\0b']) assert.equal((await deleteSkill({ ...removal, slug }, options)).error, 'invalid-skill-target')
  assert.equal((await deleteSkill({ ...removal, path: sharedRemoval.path }, options)).error, 'skill-changed')
  assert.equal((await deleteSkill({ ...removal, updatedAt: 0 }, options)).error, 'skill-changed')
  assert.equal((await deleteSkill({ ...removal, symlink: true }, options)).error, 'skill-changed')
  assert.equal((await deleteSkill(removal, { ...options, includeProject: false })).error, 'session-required')
  assert.equal((await deleteSkill(removal, { ...options, cwd: other })).error, 'unsafe-target-directory')
  assert.equal((await deleteSkill({ ...sharedRemoval, source: 'user-dsh' }, { ...options, env: { ...options.env, DSH_HOME: options.env.DSH_AGENTS_HOME } })).error, 'delete-source-forbidden')
  const deletions = await Promise.all([deleteSkill(removal, options), deleteSkill(removal, options)])
  assert.equal(deletions.filter(result => result.ok).length, 1, 'concurrent deletion removes one precise target only once')
  assert.equal(deletions.find(result => !result.ok).error, 'skill-not-found')
  await assert.rejects(lstat(removalDir), { code: 'ENOENT' })
  assert.ok(await readFile(join(source, 'SKILL.md')), 'resource links never delete their targets')
  assert.ok(await readFile(sharedRemoval.path), 'shared skill of the same name survives')

  await mkdir(join(projectSkills, 'flat'))
  await writeFile(join(projectSkills, 'flat/SKILL.md'), '# Invalid skill, still removable')
  assert.equal((await deleteSkill(deleteRequest(await listed('project-dsh', 'flat', 'flat')), options)).ok, true)
  assert.ok(await readFile(join(projectSkills, 'flat/SKILL.md')), 'flat and bundle entries with the same slug stay distinct')
  assert.equal((await deleteSkill(deleteRequest(await listed('project-dsh', 'flat')), options)).ok, true, 'invalid skills remain removable')
  const userSkills = join(options.env.DSH_HOME, 'skills')
  await symlink(source, join(userSkills, 'linked'))
  assert.equal((await deleteSkill(deleteRequest(await listed('user-dsh', 'linked')), options)).ok, true)
  await assert.rejects(lstat(join(userSkills, 'linked')), { code: 'ENOENT' })
  assert.ok(await readFile(join(source, 'SKILL.md')))
  await writeFile(installed.skill.path, markdown('changed-after-confirmation'))
  assert.equal((await deleteSkill(deleteRequest(installed.skill), options)).error, 'skill-changed')
  assert.ok(await readFile(installed.skill.path), 'stale confirmation never deletes a changed skill')
  console.log('ok  delete: complete bundles, flat/invalid entries, links, exact identities, stale confirmations and protected roots')

  Object.assign(process.env, options.env)
  const routes = new Map()
  const events = []
  let hostEmit
  apply({ on() {}, emit: (...args) => { events.push(args); hostEmit?.(...args) }, get: name => name === 'agents' ? new Map([['write-chat', { session: { header: { cwd: options.cwd } } }]]) : undefined,
    webServer: { register: ({ path, handler }) => routes.set(path, handler) } })
  async function call(route, body, overrides = {}) {
    const req = Readable.from([Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))])
    Object.assign(req, { method: 'POST', socket: { remoteAddress: '127.0.0.1' }, headers: { host: 'localhost:3080', 'content-type': 'application/json' }, ...overrides })
    let status, payload
    await routes.get(route)(req, { writeHead(code) { status = code }, end(text) { payload = JSON.parse(text) } })
    return { status, payload }
  }
  for (const route of [ROUTES.create, ROUTES.install, ROUTES.delete]) {
    assert.equal((await call(route, {}, { method: 'GET' })).status, 405)
    assert.equal((await call(route, {}, { socket: { remoteAddress: '192.168.1.1' } })).status, 403)
    assert.equal((await call(route, {}, { headers: { host: 'localhost:3080', origin: 'https://evil.example', 'content-type': 'application/json' } })).status, 403)
    assert.equal((await call(route, {}, { headers: { host: 'localhost:3080', 'content-type': 'text/plain' } })).status, 403)
    assert.equal((await call(route, {}, { headers: { host: 'localhost:3080', 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' } })).status, 403)
    assert.equal((await call(route, 'not json')).payload.error, 'invalid-body')
    assert.equal((await call(route, {})).payload.error, 'session-required')
    assert.equal((await call(route, 'x'.repeat(2 * 1024 * 1024 + 1))).payload.error, 'body-too-large')
  }
  const httpRequest = { ...create({ name: 'http-created' }), sessionId: 'write-chat', cwd: '/untrusted-browser-path' }
  const httpCreated = await call(ROUTES.create, httpRequest)
  assert.equal(httpCreated.status, 201)
  assert.equal(httpCreated.payload.skill.path, join(projectSkills, 'http-created/SKILL.md'))
  assert.equal((await call(ROUTES.create, httpRequest)).status, 409)
  assert.equal(events[0][0], 'fs/observed')
  assert.equal(events[0][1].displayPath, httpCreated.payload.skill.path)
  assert.equal(events[0][3].name, 'write')
  await writeFile(join(base, 'http.md'), markdown('http-installed'))
  assert.equal((await call(ROUTES.install, { kind: 'local', source: join(base, 'http.md'), scope: 'user', sessionId: 'write-chat' })).status, 201)
  assert.equal((await call(ROUTES.delete, { ...deleteRequest(httpCreated.payload.skill), cwd: '/untrusted-browser-path' })).payload.error, 'session-required')
  assert.equal((await call(ROUTES.delete, { ...deleteRequest(httpCreated.payload.skill), updatedAt: 0, sessionId: 'write-chat' })).status, 409)
  assert.equal((await call(ROUTES.delete, { ...deleteRequest(httpCreated.payload.skill), sessionId: 'write-chat', cwd: '/untrusted-browser-path' })).status, 200)
  assert.equal(events.at(-1)[2].kind, 'absent')
  assert.equal((await call(ROUTES.delete, { ...deleteRequest(httpCreated.payload.skill), sessionId: 'write-chat' })).status, 404)
  assert.equal((await call(ROUTES.delete, deleteRequest(await listed('user-dsh', 'http-installed')))).status, 200, 'user deletion works without a session')
  console.log('ok  authoring HTTP: JSON/origin/method/loopback/body fences, session-derived workspace, install and discovery notification')

  if (process.env.DSH_SOURCE_ROOT) {
    const root = process.env.DSH_SOURCE_ROOT
    const { Context } = await import(join(root, 'vendor/cordis/lib/index.js'))
    const { default: SkillRegistry } = await import(join(root, 'packages/skill/skill/lib/index.js'))
    const filesystem = await import(join(root, 'packages/skill/skill-filesystem/lib/index.js'))
    const ctx = new Context()
    ctx.plugin(SkillRegistry)
    try {
      let skills
      await new Promise(resolve => ctx.plugin({ inject: ['skills'], apply(child) {
        filesystem.apply(child, { dshHome: options.env.DSH_HOME, agentsHome: options.env.DSH_AGENTS_HOME, watch: false })
        skills = child.skills
        resolve()
      } }))
      assert.equal((await skills.list({ cwd: options.cwd })).some(skill => skill.name === 'host-discovered'), false)
      hostEmit = (...args) => ctx.emit(...args)
      assert.equal((await call(ROUTES.create, { ...create({ name: 'host-discovered' }), sessionId: 'write-chat' })).status, 201)
      const definition = await skills.get('host-discovered', { cwd: options.cwd })
      assert.ok(definition, 'file observation invalidates the actual registry cache with filesystem watchers disabled')
      assert.equal(definition.description, create().description)
      assert.ok(definition.content.includes('Do the work.'))
      assert.equal((await call(ROUTES.delete, { ...deleteRequest(await listed('project-dsh', 'host-discovered')), sessionId: 'write-chat' })).status, 200)
      assert.equal(await skills.get('host-discovered', { cwd: options.cwd }), undefined, 'deletion also invalidates the host registry without watchers')
      assert.equal((await skills.list({ cwd: options.cwd })).some(skill => skill.name === 'host-discovered'), false)
      console.log('ok  real host: generated YAML loads and installed files invalidate discovery immediately without watchers')
    } finally { await ctx.fiber.dispose() }
  }
} finally {
  for (const [key, value] of Object.entries(envBefore)) { if (value === undefined) delete process.env[key]; else process.env[key] = value }
  await rm(base, { recursive: true, force: true })
}
