/** Optional real React/DOM test, using dependencies from a built DSH checkout. */
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { collectCatalog, loadSkillDetail, addSkill, deleteSkill, listMcp, mutateMcp, mcpEntryViews, discoverMcp, MCP_MODULE, discoverSkills, importSkills } from '../lib/index.js'

assert.ok(process.env.DSH_SOURCE_ROOT, 'Set DSH_SOURCE_ROOT to a built DSH checkout')
const host = resolve(process.env.DSH_SOURCE_ROOT)
const hostRequire = createRequire(join(host, 'package.json'))
const reactRequire = createRequire(join(host, 'packages/client/ui-conversation/package.json'))
const domRequire = createRequire(join(host, 'packages/client/ui-renderer/package.json'))
const { JSDOM } = hostRequire('jsdom')
const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="test"></div></body></html>', { pretendToBeVisual: true })
globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.Element = dom.window.Element
globalThis.Node = dom.window.Node
globalThis.HTMLIFrameElement = dom.window.HTMLIFrameElement
globalThis.MutationObserver = dom.window.MutationObserver
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window)
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window)
globalThis.IS_REACT_ACT_ENVIRONMENT = true
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
const React = reactRequire('react')
const ReactDOM = domRequire('react-dom/client')
const act = React.act ?? domRequire('react-dom/test-utils').act
let entry
window.__ModuleLoader__ = { load: value => { entry = value } }
new Function(await readFile(new URL('../lib/client.js', import.meta.url), 'utf8'))()
// A recording stand-in for the host renderer; one document makes it throw.
const MarkdownText = ({ text }) => { if (text.includes('CRASH')) throw new Error('render'); return React.createElement('article', { 'data-md': true }, text) }
const client = entry.factory(name => name === 'react' ? React : name === '@deepseek-ai/dsh-client-ui-primitives' ? { MarkdownText } : null)
const container = document.getElementById('test')
const root = ReactDOM.createRoot(container)
const home = await mkdtemp(join(tmpdir(), 'dsm-client-host-'))
const options = { home, env: { DSH_HOME: join(home, '.dsh'), DSH_AGENTS_HOME: join(home, '.agents') }, cwd: join(home, 'project') }
const originalFetch = globalThis.fetch
// A live-profile double: Loader entries are recomposed from the real patch file
// with the host's own YAML dialect, so the UI drives the real MCP write path.
const jsYaml = hostRequire('js-yaml')
const yamlSchema = jsYaml.JSON_SCHEMA.extend([new jsYaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: data => ({ __jsExpr: data }) })])
const patchPath = join(home, 'cordis.patch.yml')
let mcpEntries = []
const recompose = async () => {
  const { applyEntryPatches } = await import(join(host, 'vendor/include/lib/index.js'))
  const composed = applyEntryPatches([{ id: 'ui-theme', name: 'x' }], jsYaml.load(await readFile(patchPath, 'utf8'), { schema: yamlSchema }) ?? [], () => {})
  const rows = Array.isArray(composed) ? composed : composed.data
  mcpEntries = rows.filter(row => row?.name === MCP_MODULE).map(row => ({
    options: { id: row.id, name: row.name, config: row.config }, disabled: row.disabled === true,
    fiber: row.disabled ? undefined : { state: 2, await: async () => {} },
  }))
}
const mcpServices = {
  profileContext: { patchPath },
  loader: { entries: () => mcpEntries.values() },
  tools: { definitions: () => mcpEntries.filter(entry => !entry.disabled).map(entry => ({ name: 'mcp__' + entry.options.config.serverName + '__ping', description: 'Ping ' + entry.options.config.serverName })) },
  hmr: { runExclusive: work => work(), reconcileProfile: async () => { await recompose(); return { warnings: [], pending: [] } } },
}
const mcpHost = { get: name => mcpServices[name] }
// Other agents' configs live under a fake home; values must not reach the browser.
const agentHome = join(home, 'agent-home')
const discoverOptions = { home: agentHome, cwd: null, platform: 'linux', env: {} }
let gate
let release
let rejectNext = false
const requests = []
globalThis.fetch = async (url, init = {}) => {
  const request = init.body ? JSON.parse(init.body) : null
  const sessionId = request?.sessionId ?? new URL(url, 'http://localhost').searchParams.get('sessionId')
  requests.push({ url, request, sessionId })
  if (request && gate) await gate
  const parsed = new URL(url, 'http://localhost')
  let payload
  if (parsed.pathname === '/api/skills-mcp/discover') {
    const scoped = { ...options, includeProject: !!sessionId }
    payload = await discoverSkills({ ...scoped, cwd: sessionId ? options.cwd : null, catalog: await collectCatalog(scoped) })
    payload = { ok: true, sources: payload.sources, candidates: payload.candidates }
  } else if (parsed.pathname === '/api/skills-mcp/import') payload = await importSkills(request, { ...options, includeProject: !!sessionId })
  else if (parsed.pathname.endsWith('/mcp/discover')) payload = { ok: true, ...await discoverMcp({ ...discoverOptions, existing: mcpEntryViews(mcpHost) }) }
  else if (parsed.pathname.includes('/mcp/')) payload = parsed.pathname.endsWith('/mcp/list') ? await listMcp(mcpHost) : await mutateMcp(mcpHost, request, discoverOptions)
  else if (request && rejectNext) { rejectNext = false; payload = { ok: false, error: 'write-failed:EACCES' } }
  else if (parsed.pathname.endsWith('/create') || parsed.pathname.endsWith('/install')) payload = await addSkill(parsed.pathname.endsWith('/create') ? 'create' : 'install', request, {
    ...options,
    fetcher: async url => url.includes('/commits/') ? Response.json({ sha: 'a'.repeat(40) })
      : url.includes('/git/trees/') ? Response.json({ tree: [{ path: 'SKILL.md', type: 'blob', mode: '100644', size: 90 }], truncated: false })
      : new Response('---\nname: github-ui\ndescription: GitHub UI test\n---\n\nInstructions.\n'),
  })
  else if (parsed.pathname.endsWith('/delete')) payload = await deleteSkill(request, { ...options, includeProject: !!sessionId })
  else if (parsed.pathname.endsWith('/list')) payload = { ok: true, ...await collectCatalog({ ...options, includeProject: !!sessionId }) }
  else if (parsed.pathname.endsWith('/detail')) payload = await loadSkillDetail({ ...options, source: parsed.searchParams.get('source'), name: parsed.searchParams.get('name') })
  else payload = { ok: false, error: 'unknown-route' }
  return { ok: payload.ok, status: payload.ok ? 200 : 400, json: async () => payload }
}
const waitFor = async predicate => {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (predicate()) return
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  }
  assert.fail('Timed out waiting for page: ' + container.textContent)
}
try {
  await mkdir(options.cwd, { recursive: true })
  for (const name of ['alpha', 'beta']) {
    const directory = join(options.env.DSH_AGENTS_HOME, 'skills', name)
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, 'SKILL.md'), `---\nname: ${name}\ndescription: ${name} instructions\n---\n${name}\n`)
  }
  await act(async () => root.render(React.createElement(client.SkillManagerPage, { sessionId: 'new-chat' })))
  const button = label => [...container.querySelectorAll('button')].find(node => node.textContent === label)
  const form = () => container.querySelector('.dsm_addForm')
  const fill = async (name, value) => {
    const input = form().querySelector('[name="' + name + '"]')
    assert.ok(input, name + ' field exists')
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value)
      input.dispatchEvent(new dom.window.Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
    })
  }
  const submit = async () => { await act(async () => form().dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))) }
  await waitFor(() => button('Create skill') && !button('Create skill').disabled)
  await act(async () => button('Create skill').click())
  assert.equal(document.activeElement.name, 'name')
  await fill('name', 'created-ui')
  await fill('description', 'UI-created skill')
  await fill('instructions', '# Steps\n\nUse these instructions.')
  await fill('scope', 'user')
  gate = new Promise(resolve => { release = resolve })
  await submit()
  assert.equal(form().getAttribute('aria-busy'), 'true')
  await act(async () => form().dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  assert.ok(form(), 'Escape cannot close a pending write')
  await act(async () => { gate = null; release() })
  await waitFor(() => !form() && container.querySelector('.dsm_previewTitle')?.textContent.includes('created-ui') && container.querySelector('.dsm_previewBody .dsm_content'))
  assert.ok(container.textContent.includes('Created created-ui'))
  assert.equal(await readFile(join(options.env.DSH_HOME, 'skills/created-ui/SKILL.md'), 'utf8'), '---\nname: created-ui\ndescription: |-\n  UI-created skill\n---\n\n# Steps\n\nUse these instructions.\n')

  // Rendered by default without frontmatter, with a source view beside it.
  assert.equal(container.querySelector('[data-md]').textContent, '# Steps\n\nUse these instructions.')
  await act(async () => button('Source').click())
  assert.ok(container.querySelector('.dsm_source').textContent.startsWith('---\nname: created-ui'))
  // Refresh keeps the selection and re-reads the file.
  await writeFile(join(options.env.DSH_HOME, 'skills/created-ui/SKILL.md'), '---\nname: created-ui\ndescription: UI-created skill\n---\n\nCRASH edited\n')
  await act(async () => container.querySelector('.dsm_actionRefresh').click())
  await waitFor(() => container.querySelector('.dsm_source')?.textContent.includes('CRASH edited'))
  assert.ok(container.querySelector('.dsm_previewTitle').textContent.includes('created-ui'), 'refresh keeps the selected skill')
  const reportError = console.error
  console.error = () => {}
  await act(async () => button('Preview').click())
  console.error = reportError
  assert.ok(container.querySelector('.dsm_source').textContent.includes('CRASH edited'), 'a document the renderer rejects falls back to source')

  await act(async () => button('Create skill').click())
  await fill('name', 'created-ui')
  await fill('description', 'Keep my draft')
  await fill('instructions', 'Draft instructions')
  await submit()
  await waitFor(() => form()?.querySelector('[role=alert]'))
  assert.ok(form().textContent.includes('already exists'))
  assert.equal(form().querySelector('[name=description]').value, 'Keep my draft')
  await act(async () => button('Back to list').click())
  await waitFor(() => document.activeElement?.dataset.skillAction === 'create')

  const localFile = join(home, 'ui-local.md')
  await writeFile(localFile, '---\nname: local-ui\ndescription: Local install\n---\n\nLocal instructions.\n')
  await act(async () => button('Install skill').click())
  await fill('localSource', localFile)
  await act(async () => button('GitHub').click())
  await fill('githubSource', 'https://github.com/acme/skills')
  await act(async () => button('Local folder / file').click())
  assert.equal(form().querySelector('[name=localSource]').value, localFile, 'source drafts survive tab changes')
  await submit()
  await waitFor(() => !form() && container.querySelector('.dsm_previewTitle')?.textContent.includes('local-ui'))
  await act(async () => button('Install skill').click())
  await act(async () => button('GitHub').click())
  await fill('githubSource', 'https://github.com/acme/skills')
  await fill('ref', 'feature/slash')
  await fill('scope', 'project')
  await submit()
  await waitFor(() => !form() && container.querySelector('.dsm_previewTitle')?.textContent.includes('github-ui'))
  assert.ok(requests.some(row => row.request?.kind === 'github' && row.request?.ref === 'feature/slash' && row.sessionId === 'new-chat'))
  console.log('ok  real manager forms: create, local/GitHub install, loading lock, draft recovery, focus, refreshed preview')

  // Shared files never offer deletion; a DSH file can be deleted after an
  // explicit confirmation of its exact identity.
  await act(async () => container.querySelector('[data-nav=skills]').click())
  const pickSkill = async name => {
    const pick = [...container.querySelectorAll('.dsm_skillPick')].find(node => node.textContent.startsWith(name))
    assert.ok(pick, name + ' is listed')
    await act(async () => pick.click())
    await waitFor(() => container.querySelector('.dsm_previewTitle')?.textContent.startsWith(name) && container.querySelector('.dsm_previewBody .dsm_content'))
  }
  await pickSkill('alpha')
  assert.equal(button('Delete skill'), undefined)
  await pickSkill('github-ui')
  const deletionRequests = () => requests.filter(row => row.url.endsWith('/delete'))
  await act(async () => button('Delete skill').click())
  assert.ok(form().textContent.includes(join(options.cwd, '.dsh/skills/github-ui')))
  assert.equal(document.activeElement.textContent, 'Cancel')
  await act(async () => form().dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  await waitFor(() => !form() && document.activeElement?.dataset.skillAction === 'delete')
  assert.equal(deletionRequests().length, 0, 'cancel never sends a delete request')

  await act(async () => button('Delete skill').click())
  rejectNext = true
  await submit()
  await waitFor(() => form()?.querySelector('[role=alert]'))
  assert.ok(form().textContent.includes('EACCES'))
  assert.ok(await readFile(join(options.cwd, '.dsh/skills/github-ui/SKILL.md')))
  assert.equal(button('Confirm skill deletion').disabled, false)
  gate = new Promise(resolve => { release = resolve })
  await submit()
  await submit()
  assert.equal(deletionRequests().length, 2, 'a pending confirmation cannot be submitted twice')
  assert.equal(button('Cancel').disabled, true)
  await act(async () => form().dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  assert.ok(form(), 'pending deletion remains visible')
  await act(async () => { gate = null; release() })
  await waitFor(() => !form() && container.textContent.includes('Deleted github-ui'))
  assert.equal(container.querySelector('.dsm_previewTitle'), null)
  assert.equal([...container.querySelectorAll('.dsm_skillPick')].some(node => node.textContent.startsWith('github-ui')), false)
  await assert.rejects(readFile(join(options.cwd, '.dsh/skills/github-ui/SKILL.md')), { code: 'ENOENT' })

  console.log('ok  real deletion UI: source restrictions, target confirmation, cancellation/focus, failure retry, pending lock and refreshed catalog')

  // Without a conversation the page manages user skills only.
  await act(async () => root.render(React.createElement(client.SkillManagerPage, { key: 'library', sessionId: null })))
  await waitFor(() => button('Create skill') && !button('Create skill').disabled)
  assert.equal(container.querySelector('[role=dialog]'), null, 'the page is not a modal dialog')
  await act(async () => button('Create skill').click())
  assert.equal(form().querySelector('[name=scope]').value, 'user')
  assert.equal(form().querySelector('option[value=project]').disabled, true)
  await fill('name', 'without-session')
  await fill('description', 'Created before chatting')
  await fill('instructions', 'Reusable instructions')
  await submit()
  await waitFor(() => !form() && container.querySelector('.dsm_previewTitle')?.textContent.includes('without-session') && container.querySelector('.dsm_previewBody .dsm_content'))
  assert.ok(await readFile(join(options.env.DSH_HOME, 'skills/without-session/SKILL.md'), 'utf8'))
  await act(async () => button('Delete skill').click())
  await submit()
  await waitFor(() => !form() && container.textContent.includes('Deleted without-session'))
  await assert.rejects(readFile(join(options.env.DSH_HOME, 'skills/without-session/SKILL.md')), { code: 'ENOENT' })
  assert.equal(deletionRequests().at(-1).sessionId, null, 'user skills can be deleted before creating a conversation')
  console.log('ok  sessionless page: user skill creation and deletion before chatting')


  // Skill discovery: import from Claude Code and Codex by copy and by link.
  const claudeSkills = join(home, '.claude', 'skills')
  for (const [root, name, description] of [[claudeSkills, 'from-claude', 'Claude skill'], [join(home, '.codex', 'skills'), 'from-codex', 'Codex skill'], [claudeSkills, 'shared-twice', 'Same everywhere'], [join(home, '.codex', 'skills'), 'shared-twice', 'Same everywhere']]) {
    await mkdir(join(root, name), { recursive: true })
    await writeFile(join(root, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n\nBody.\n`)
  }
  await act(async () => root.render(React.createElement(client.SkillManagerPage, { key: 'discover', sessionId: 'new-chat' })))
  await waitFor(() => container.querySelector('[data-action=import-skills]') && !container.querySelector('[data-action=import-skills]').disabled)
  assert.equal(container.querySelector('[role=tab]'), null, 'skills and MCP share one page without tabs')
  assert.equal(container.querySelector('.dsm_head .dsm_pill'), null, 'actions are not in the title row')
  await act(async () => container.querySelector('[data-action=import-skills]').click())
  await waitFor(() => container.querySelector('.dsm_discoverBlock[data-kind=skills] .dsm_candidates'))
  assert.equal(container.querySelector('.dsm_discoverBlock[data-kind=mcp]'), null, 'importing skills shows skills only')
  assert.ok(container.textContent.includes('Import skills from other agents'))
  const skillRow = name => [...container.querySelectorAll('.dsm_discoverBlock[data-kind=skills] .dsm_candidate')].find(node => node.querySelector('.dsm_skillName').textContent === name)
  const agentNav = () => [...container.querySelectorAll('.dsm_discoverBody .dsm_sources .dsm_sourceRow')]
  const openAgent = async name => { await act(async () => agentNav().find(node => node.querySelector('.dsm_sourceName').textContent === name).click()) }
  assert.deepEqual(agentNav().map(node => node.querySelector('.dsm_sourceName').textContent), ['Claude Code', 'Codex'], 'skills are grouped by agent')
  assert.equal(agentNav()[0].getAttribute('aria-current'), 'true')
  assert.ok(skillRow('shared-twice').textContent.includes('Also in Codex'), 'identical skills note the other agents')
  assert.equal(skillRow('from-codex'), undefined, 'other agents\' skills stay under their own agent')
  assert.equal(skillRow('alpha'), undefined, 'skills already in DSH are hidden while "Importable only" is on')
  await act(async () => skillRow('from-claude').querySelector('input').click())
  await act(async () => skillRow('shared-twice').querySelector('input').click())
  const select = label => [...container.querySelectorAll('.dsm_inlineSelect')].find(node => node.textContent.startsWith(label)).querySelector('select')
  assert.equal(select('Save skills to').value, 'project')
  await act(async () => {
    const element = select('Save skills to')
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, 'user')
    element.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
  })
  await act(async () => button('Import selected (2)').click())
  await waitFor(() => container.textContent.includes('Imported 2 skills') && !button('Done').disabled)
  assert.ok(await readFile(join(options.env.DSH_HOME, 'skills/from-claude/SKILL.md'), 'utf8'))
  assert.equal(skillRow('from-claude'), undefined, 'imported skills leave the importable list after the rescan')
  await openAgent('Codex')
  assert.ok(skillRow('shared-twice') === undefined || skillRow('shared-twice').querySelector('input').disabled, 'imported skills are no longer importable under any agent')
  await act(async () => skillRow('from-codex').querySelector('input').click())
  await act(async () => {
    const element = select('Skill method')
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, 'link')
    element.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
  })
  await act(async () => button('Import selected (1)').click())
  await waitFor(() => container.textContent.includes('Imported 1 skills'))
  const { lstat: lstatLink } = await import('node:fs/promises')
  assert.equal((await lstatLink(join(options.env.DSH_HOME, 'skills/from-codex'))).isSymbolicLink(), true, 'link mode creates a symlink in the chosen scope')
  await waitFor(() => button('Done') && !button('Done').disabled)
  await act(async () => button('Done').click())
  await waitFor(() => [...container.querySelectorAll('.dsm_skillPick')].some(node => node.textContent.startsWith('from-codex')))
  assert.ok([...container.querySelectorAll('.dsm_skillPick')].some(node => node.textContent.startsWith('from-claude')), 'the catalog refreshes after import')
  console.log('ok  real skill discovery UI: merged sources, scope and method choice, copy and link imports, refreshed catalog')
  // MCP: add a stdio server through the form, then edit, disable and delete it.
  await writeFile(patchPath, '# profile\n- id: ui-theme\n  name: x\n', { mode: 0o600 })
  await recompose()
  await act(async () => root.render(React.createElement(client.SkillManagerPage, { key: 'mcp', sessionId: null })))
  const openMcp = async () => {
    await waitFor(() => container.querySelector('[data-nav=mcp]'))
    await act(async () => container.querySelector('[data-nav=mcp]').click())
  }
  await openMcp()
  assert.equal(container.querySelector('[data-nav=mcp]').getAttribute('aria-current'), 'true', 'MCP is an entry of the shared source column')
  assert.ok(container.querySelector('.dsm_body .dsm_sources'), 'the source column stays visible beside MCP')
  await waitFor(() => container.querySelector('[data-mcp-action=create]') && !container.querySelector('[data-mcp-action=create]').disabled)
  assert.ok(button('Create skill'), 'every action stays available whatever is selected')
  assert.ok(container.textContent.includes('No MCP servers configured yet.'))
  await act(async () => container.querySelector('[data-mcp-action=create]').click())
  assert.equal(document.activeElement.name, 'serverName')
  await fill('serverName', 'docs')
  await fill('command', 'npx')
  await fill('args', '-y\n@acme/docs-mcp')
  await fill('env', 'DOCS_TOKEN=!!js process.env.DOCS_TOKEN\nMODE=fast')
  await submit()
  await waitFor(() => !form() && container.querySelector('.dsm_previewTitle')?.textContent.startsWith('docs'))
  assert.ok(container.textContent.includes('Saved and reloaded'))
  assert.ok(container.textContent.includes('ping') && container.textContent.includes('Running'))
  let saved = await readFile(patchPath, 'utf8')
  assert.ok(saved.startsWith('# profile\n- id: ui-theme\n'), 'unrelated rows and comments stay')
  assert.ok(saved.includes('!!js "process.env.DOCS_TOKEN"'), 'secrets stay expressions in the file')
  assert.deepEqual(mcpEntries[0].options.config.args, ['-y', '@acme/docs-mcp'])

  await act(async () => button('Edit').click())
  assert.equal(form().querySelector('[name=env]').value, 'DOCS_TOKEN=!!js process.env.DOCS_TOKEN\nMODE=fast')
  await act(async () => button('Remote service (HTTP)').click())
  await fill('url', 'https://mcp.example.com/mcp')
  await fill('headers', 'Authorization: !!js `Bearer ${process.env.T}`')
  await submit()
  await waitFor(() => !form() && container.textContent.includes('https://mcp.example.com/mcp'))
  assert.equal(mcpEntries[0].options.config.transport, 'streamable-http')
  assert.equal(mcpEntries[0].options.config.command, undefined, 'switching transport drops the stdio fields')
  assert.deepEqual(mcpEntries[0].options.config.headers, { Authorization: { __jsExpr: '`Bearer ${process.env.T}`' } })

  const toggle = () => container.querySelector('.dsm_preview [role=switch]')
  await act(async () => toggle().click())
  await waitFor(() => toggle()?.getAttribute('aria-checked') === 'false' && container.querySelector('.dsm_previewTitle').textContent.includes('Disabled'))
  assert.equal(mcpEntries[0].disabled, true)
  await act(async () => button('Delete').click())
  assert.ok(container.textContent.includes('Delete MCP server “docs”?'))
  await act(async () => container.querySelector('.dsm_page').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  assert.equal(container.textContent.includes('Delete MCP server “docs”?'), false, 'Escape cancels the confirmation')
  await act(async () => button('Delete').click())
  await act(async () => button('Confirm delete').click())
  await waitFor(() => container.textContent.includes('No MCP servers configured yet.'))
  saved = await readFile(patchPath, 'utf8')
  assert.equal(saved.includes('docs'), false)
  assert.equal(saved, '# profile\n- id: ui-theme\n  name: x\n')

  // Discovery: import Claude Code and Cursor servers without exposing secrets.
  await mkdir(join(agentHome, '.cursor'), { recursive: true })
  await writeFile(join(agentHome, '.claude.json'), JSON.stringify({ mcpServers: {
    pmp: { command: 'npx', args: ['-y', 'pmp-mcp'], env: { PMP_TOKEN: 'top-secret-value' } },
    legacy: { type: 'sse', url: 'https://old.example/sse' },
  } }))
  await writeFile(join(agentHome, '.cursor', 'mcp.json'), JSON.stringify({ mcpServers: {
    pmp: { command: 'npx', args: ['-y', 'pmp-mcp'] },
    review: { url: 'https://review.example/mcp', headers: { token: '${REVIEW_TOKEN}' } },
  } }))
  await waitFor(() => container.querySelector('[data-action=import-mcp]') && !container.querySelector('[data-action=import-mcp]').disabled)
  const seen = []
  const fetchBefore = globalThis.fetch
  globalThis.fetch = async (url, init) => { const response = await fetchBefore(url, init); const payload = await response.json(); seen.push(JSON.stringify(payload)); return { ...response, json: async () => payload } }
  await act(async () => container.querySelector('[data-action=import-mcp]').click())
  await waitFor(() => container.querySelector('.dsm_discoverBlock[data-kind=mcp] .dsm_candidates'))
  assert.ok(container.textContent.includes('Import MCP servers from other agents'))
  assert.equal(container.querySelector('.dsm_discoverBlock[data-kind=skills]'), null, 'importing MCP shows MCP only')
  assert.equal(seen.some(text => text.includes('top-secret-value')), false, 'secret values never reach the browser')
  const rows = () => [...container.querySelectorAll('.dsm_discoverBlock[data-kind=mcp] .dsm_candidate')]
  const row = name => rows().find(node => node.querySelector('.dsm_skillName').textContent === name)
  const mcpNav = () => [...container.querySelectorAll('.dsm_discoverBody .dsm_sources .dsm_sourceRow')].map(node => node.querySelector('.dsm_sourceName').textContent)
  assert.ok(mcpNav().includes('Claude Code') && mcpNav().includes('Cursor'), 'servers are grouped by agent')
  assert.equal(new Set(mcpNav()).size, mcpNav().length, 'each agent is listed once for skills and MCP together')
  assert.deepEqual(rows().map(node => node.querySelector('.dsm_skillName').textContent), ['pmp'], '"Importable only" also hides unsupported MCP servers')
  await act(async () => container.querySelector('.dsm_toggle input').click())
  assert.deepEqual(rows().map(node => node.querySelector('.dsm_skillName').textContent).sort(), ['legacy', 'pmp'])
  assert.ok(row('pmp').textContent.includes('Also in Cursor'))
  assert.ok(row('pmp').textContent.includes('Literal values'))
  assert.equal(row('legacy').querySelector('input').disabled, true)
  await act(async () => row('pmp').querySelector('input[type=checkbox]').click())
  await act(async () => [...container.querySelectorAll('.dsm_discoverBody .dsm_sources .dsm_sourceRow')].find(node => node.querySelector('.dsm_sourceName').textContent === 'Cursor').click())
  assert.equal(row('pmp').querySelector('input').checked, true, 'a pick follows the server into other agents')
  await act(async () => row('review').querySelector('input[type=checkbox]').click())
  const rename = row('review').querySelector('.dsm_candidateName input')
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(rename), 'value').set.call(rename, 'code-review')
    rename.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  await act(async () => button('Import selected (2)').click())
  await waitFor(() => container.textContent.includes('Saved and reloaded') && row('pmp')?.textContent.includes('Already in DSH: pmp'))
  globalThis.fetch = fetchBefore
  assert.deepEqual(mcpEntries.map(entry => entry.options.config.serverName).sort(), ['code-review', 'pmp'])
  const importedText = await readFile(patchPath, 'utf8')
  assert.ok(importedText.includes('"top-secret-value"'), 'literal values are copied on the host')
  assert.ok(importedText.includes('process.env.REVIEW_TOKEN'), '${VAR} references become expressions')
  assert.ok(container.textContent.includes('Saved and reloaded'), 'the import page stays open and reports the result')
  assert.equal(row('pmp').querySelector('input').disabled, true)
  await act(async () => container.querySelector('.dsm_page').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  assert.equal(container.querySelector('.dsm_candidates'), null, 'Escape closes the import page')
  await openMcp()
  await waitFor(() => [...container.querySelectorAll('.dsm_skillPick')].some(node => node.textContent.startsWith('code-review')))
  console.log('ok  real MCP discovery UI: merged sources, no secrets in the browser, rename, batch import, already-imported state')
  await act(async () => container.querySelector('[data-nav=skills]').click())
  await waitFor(() => container.querySelector('[data-nav=skills]').getAttribute('aria-current') === 'true' && container.querySelector('.dsm_skillPick'))
  console.log('ok  real MCP UI: shared navigation, add, edit with transport change, disable, confirm/cancel/delete over the real patch writer')
} finally {
  await act(async () => root.unmount())
  globalThis.fetch = originalFetch
  dom.window.close()
  await rm(home, { recursive: true, force: true })
}
