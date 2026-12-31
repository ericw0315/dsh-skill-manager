/**
 * Browser-half smoke test: loads lib/client.js through a stub module loader and
 * a minimal React (createElement + single-pass hooks), then checks the pure
 * helpers, the rendered catalog view, and that apply() wires up cleanly.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/* ---------------------------- stub React ---------------------------- */

let hookCells = []
let hookCursor = 0

/**
 * Reset the hook harness before rendering a stateful component.
 * @returns {void}
 */
function resetHooks() {
  hookCells = []
  hookCursor = 0
}

const react = {
  createElement: (type, props, ...children) => ({
    type,
    props: { ...(props ?? {}), children: children.length === 0 ? undefined : children.length === 1 ? children[0] : children },
  }),
  useState: (initial) => {
    const index = hookCursor
    hookCursor += 1
    if (!(index in hookCells)) hookCells[index] = typeof initial === 'function' ? initial() : initial
    return [hookCells[index], (next) => { hookCells[index] = typeof next === 'function' ? next(hookCells[index]) : next }]
  },
  useEffect: () => {},
  useMemo: (factory) => factory(),
  useCallback: (fn) => fn,
  useRef: (initial) => {
    const index = hookCursor
    hookCursor += 1
    if (!(index in hookCells)) hookCells[index] = { current: initial }
    return hookCells[index]
  },
}

/* ---------------------------- stub DOM ------------------------------ */

const styleTags = []

/**
 * Minimal element double covering everything the client half touches.
 * @param {string} tag - tag name.
 * @returns {object} the element.
 */
function element(tag) {
  const node = {
    tagName: tag.toUpperCase(),
    dataset: {},
    children: [],
    className: '',
    textContent: '',
    innerHTML: '',
    title: '',
    type: '',
    parentElement: null,
    isConnected: true,
    attributes: {},
    listeners: {},
    setAttribute: (key, value) => { node.attributes[key] = value },
    getAttribute: (key) => node.attributes[key],
    append: (...nodes) => { for (const child of nodes) { child.parentElement = node; node.children.push(child) } },
    appendChild: (child) => { child.parentElement = node; node.children.push(child); return child },
    insertBefore: (child, anchor) => {
      child.parentElement = node
      const index = anchor === null ? node.children.length : node.children.indexOf(anchor)
      node.children.splice(index === -1 ? node.children.length : index, 0, child)
      return child
    },
    remove: () => {
      const parent = node.parentElement
      if (parent === null) return
      parent.children = parent.children.filter((child) => child !== node)
      node.parentElement = null
    },
    contains: (other) => node.children.includes(other),
    querySelector: () => null,
    addEventListener: (name, fn) => { node.listeners[name] = fn },
    removeEventListener: () => {},
  }
  return node
}

const body = element('div')
const head = element('div')

globalThis.window = {
  __ModuleLoader__: { load: (entry) => { globalThis.__captured = entry } },
  addEventListener: () => {},
  removeEventListener: () => {},
}
let browserLanguage = 'zh-CN'
Object.defineProperty(globalThis, 'navigator', { configurable: true, get: () => ({ language: browserLanguage }) })
globalThis.MutationObserver = class {
  observe() {}
  disconnect() {}
}
globalThis.document = {
  body,
  head: { appendChild: (node) => { styleTags.push(node); return node } },
  createElement: (tag) => {
    const node = element(tag)
    if (tag === 'style') return node
    return node
  },
  querySelector: () => null,
}

/* ---------------------------- load module --------------------------- */

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const source = readFileSync(join(root, 'lib', 'client.js'), 'utf8')
assert.match(source, /\/api\/skills-mcp\/list/, 'must call the host list route')
assert.match(source, /\/api\/skills-mcp\/detail/, 'must call the host detail route')
assert.doesNotMatch(source, /\/api\/skills-mcp\/(groups|binding|toggle)/, 'group and binding routes are gone')
assert.doesNotMatch(source, /regionArea|sidebarCol|MutationObserver/, 'the sidebar entry is a slot registration, not DOM surgery')

new Function(source)()
const entry = globalThis.__captured
assert.equal(entry.id, JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name, 'the module id must equal the package name')

const client = entry.factory((specifier) => {
  if (specifier === 'react') return react
  throw new Error('unexpected require: ' + specifier)
})

for (const name of [
  'apply', 'inject', 'buildBuckets', 'visibleSkills', 'skillBadges',
  'CatalogView', 'SkillManagerPage', 'SkillManagerIcon', 'createSkillManagerRoute', 'currentSessionId',
]) {
  assert.equal(typeof client[name], name === 'inject' ? 'object' : 'function', 'missing export: ' + name)
}
for (const removed of ['GroupsView', 'SkillSwitch', 'MembershipChips', 'SkillGroupSelect', 'SkillGroupPicker', 'mountPanel', 'sidebarInsertionAnchor']) {
  assert.equal(client[removed], undefined, 'group/overlay export must be gone: ' + removed)
}
assert.deepEqual(client.inject, ['slots', 'locale', 'sessions'])
assert.equal(client.PANEL_ID, 'dsh-skills-mcp')
assert.deepEqual(Object.keys(client.zh).sort(), Object.keys(client.en).sort(), 'dictionaries must share one key set')
assert.equal(Object.keys(client.zh).some((key) => /^(group|picker|membership|selection)\./.test(key)), false, 'no group copy remains')
console.log('ok  module loads through the stub loader with matching dictionaries')

/* ---------------------------- catalog view -------------------------- */

/**
 * One skill row double.
 * @param {object} fields - overrides.
 * @returns {object} the skill.
 */
function skill(fields) {
  return {
    id: fields.source + ':' + fields.name,
    name: fields.name,
    slug: fields.name,
    description: fields.description ?? 'described',
    whenToUse: '',
    source: fields.source,
    origin: fields.origin,
    scope: 'user',
    rank: 400,
    root: '/root',
    path: '/root/' + fields.name + '/SKILL.md',
    format: fields.format ?? 'bundle',
    symlink: false,
    bytes: 1024,
    updatedAt: 1767225600000,
    provider: null,
    modelInvocable: fields.modelInvocable ?? true,
    userInvocable: true,
    effective: fields.effective ?? true,
    shadowedBy: fields.shadowedBy ?? null,
    loaded: true,
    valid: fields.valid ?? true,
    reason: fields.reason ?? null,
  }
}

/**
 * Group row double.
 * @param {object} fields - overrides.
 * @returns {object} the group.
 */
function group(fields) {
  const skills = fields.skills ?? []
  return {
    id: fields.id,
    kind: fields.kind ?? fields.id,
    origin: fields.origin,
    scope: 'user',
    rank: 400,
    root: fields.root ?? null,
    label: fields.label ?? fields.id,
    exists: fields.exists ?? true,
    readable: fields.readable ?? true,
    error: fields.error ?? null,
    skills,
    counts: {
      total: skills.length,
      effective: skills.filter((row) => row.effective).length,
      shadowed: skills.filter((row) => row.shadowedBy !== null).length,
      invalid: skills.filter((row) => !row.valid).length,
    },
  }
}

const dshSkill = skill({ name: 'dsh-only-skill', source: 'user-dsh', origin: 'dsh' })
const sharedShadowed = skill({ name: 'dsh-only-skill', source: 'user-agents', origin: 'shared', effective: false, shadowedBy: 'user-dsh' })
const sharedSkill = skill({ name: 'public-skill', source: 'user-agents', origin: 'shared', description: 'shared with other agents' })
const brokenSkill = skill({ name: 'broken-skill', source: 'user-agents', origin: 'shared', valid: false, reason: 'missing-description', effective: false })

const data = {
  cwd: '/Users/demo/work',
  projectRoot: '/Users/demo/work',
  totals: { skills: 4, effective: 2, shadowed: 1, invalid: 1, sources: 2 },
  groups: [
    group({ id: 'project-dsh', origin: 'dsh', root: '/Users/demo/work/.dsh/skills', exists: false }),
    group({ id: 'user-dsh', origin: 'dsh', root: '/Users/demo/.dsh/skills', skills: [dshSkill] }),
    group({ id: 'user-agents', origin: 'shared', root: '/Users/demo/.agents/skills', skills: [sharedShadowed, sharedSkill, brokenSkill] }),
  ],
  registry: { available: false, complete: null },
}

assert.deepEqual(client.buildBuckets(data.groups).map((bucket) => bucket.id), ['shared', 'dsh'], 'empty missing roots drop out')
assert.deepEqual(client.buildBuckets(data.groups).map((bucket) => bucket.count), [3, 1])

// The built-in/runtime category was removed on purpose: even a populated
// builtin group from an older host must not come back as a bucket.
const withBuiltin = data.groups.concat([group({
  id: 'registry',
  origin: 'builtin',
  root: null,
  skills: [skill({ name: 'runtime-thing', source: 'registry', origin: 'builtin' })],
})])
assert.deepEqual(client.buildBuckets(withBuiltin).map((bucket) => bucket.id), ['shared', 'dsh'], 'no builtin category')
assert.deepEqual(client.visibleSkills(data, 'all', '').map((row) => row.name), ['broken-skill', 'dsh-only-skill', 'dsh-only-skill', 'public-skill'])
assert.deepEqual(client.visibleSkills(data, 'user-dsh', '').map((row) => row.source), ['user-dsh'])
assert.deepEqual(client.visibleSkills(data, 'all', 'other agents').map((row) => row.name), ['public-skill'], 'search also matches the description')
assert.deepEqual(client.visibleSkills(data, 'all', 'nothing-here'), [])

const shadowBadges = client.skillBadges(sharedShadowed)
assert.equal(shadowBadges[0].tone, 'warn')
assert.match(shadowBadges[0].text, /user-dsh/)
assert.equal(client.skillBadges(brokenSkill)[0].tone, 'error')
assert.equal(client.skillBadges(dshSkill)[0].tone, 'ok')
// Model invocation is the switch, not a badge.
const disabledSkill = skill({ name: 'off-skill', source: 'user-agents', origin: 'shared', modelInvocable: false })
assert.equal(client.skillBadges(disabledSkill).some((badge) => /模型|Model/.test(badge.text)), false, 'no model-invocation badge')
console.log('ok  buckets, filtering and badges')

/**
 * Collect every string a stub element tree renders.
 * @param {unknown} node - element tree.
 * @param {string[]} out - accumulator.
 * @returns {string[]} the strings.
 */
function texts(node, out = []) {
  if (node === null || node === undefined || node === false || node === true) return out
  if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return out }
  if (Array.isArray(node)) { for (const item of node) texts(item, out); return out }
  if (typeof node === 'object') {
    if (typeof node.type === 'function') return out
    for (const key of ['placeholder', 'title', 'aria-label']) {
      if (typeof node.props?.[key] === 'string') out.push(node.props[key])
    }
    texts(node.props?.children, out)
  }
  return out
}

/** Elements whose type is a component, which the stub renderer does not expand. */
function collectComponents(node, out = []) {
  if (node === null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const item of node) collectComponents(item, out); return out }
  if (typeof node.type === 'function') out.push(node)
  collectComponents(node.props?.children, out)
  return out
}

const view = client.CatalogView({
  data,
  selectedSource: 'all',
  onSelectSource: () => {},
  query: '',
  onQuery: () => {},
  selectedSkill: null,
  onSelectSkill: () => {},
  detail: null,
  onCopyPath: () => {},
  copied: false,
})
const viewText = texts(view).join('\n')
for (const expected of ['本机公共技能 (3)', 'DSH 独立技能 (1)', '用户 · ~/.agents/skills', 'public-skill', 'shared with other agents', '被 user-dsh 覆盖', '无法加载', '选择一个技能查看内容']) {
  assert.ok(viewText.includes(expected), 'catalog view must render: ' + expected)
}
assert.ok(viewText.includes('/Users/demo/.agents/skills'), 'source rows show their root path')
assert.equal(viewText.includes('生效'), false, 'the normal state carries no tag; only exceptions do')
// The source column is a three-level tree: Skills > category > directory.
const tree = findByClass(view, 'dsm_sources')
const treeChildren = [].concat(tree.props.children).flat().filter(Boolean)
assert.deepEqual(treeChildren.map(node => node.props.className), ['dsm_navHeader', 'dsm_navChildren'], 'categories nest under the Skills header')
const branch = findByClass(tree, 'dsm_navChildren')
assert.equal(branch.props.role, 'group')
assert.equal(collectByClass(branch, 'dsm_navHeader').length, 0, 'top-level entries never sit inside the branch')
const buckets = collectByClass(branch, 'dsm_bucket')
assert.equal(buckets.length, 2)
for (const bucket of buckets) {
  const summary = findByClass(bucket, 'dsm_bucketSummary')
  const parts = [].concat(summary.props.children).map(node => node.props.className)
  assert.deepEqual(parts, ['dsm_bucketChevron', 'dsm_bucketTitle', 'dsm_sourceCount'], 'a category leads with its disclosure chevron and ends with its count')
  assert.ok(collectByClass(findByClass(bucket, 'dsm_sourceBranches'), 'dsm_sourceRow').length > 0, 'directories nest under their category')
}
assert.deepEqual(buckets.map(bucket => texts(findByClass(bucket, 'dsm_bucketSummary').props.children).join(' ')), ['本机公共技能 3', 'DSH 独立技能 1'])
console.log('ok  catalog view renders source buckets, badges and the empty preview')

const preview = client.CatalogView({
  data,
  selectedSource: 'user-agents',
  onSelectSource: () => {},
  query: '',
  onQuery: () => {},
  selectedSkill: sharedSkill,
  onSelectSkill: () => {},
  detail: { status: 'ready', content: '---\nname: public-skill\n---\n\n# body', truncated: true },
  onCopyPath: () => {},
  copied: false,
})
const previewText = texts(preview).join('\n')
const previewDocument = collectComponents(preview).find(node => node.props.content !== undefined)
assert.ok(previewDocument.props.content.includes('# body'), 'the document receives the SKILL.md body')
resetHooks()
assert.ok(texts(previewDocument.type(previewDocument.props)).join('\n').includes('name: public-skill'), 'without the host renderer the source is shown')
for (const expected of ['内容较长，预览已截断。', '/root/public-skill/SKILL.md', '复制路径']) {
  assert.ok(previewText.includes(expected), 'preview must render: ' + expected)
}
console.log('ok  preview pane renders the SKILL.md body and file metadata')

browserLanguage = 'en-US'
const englishView = texts(client.CatalogView({
  data,
  selectedSource: 'all',
  onSelectSource: () => {},
  query: 'zzz',
  onQuery: () => {},
  selectedSkill: null,
  onSelectSkill: () => {},
  detail: null,
  onCopyPath: () => {},
  copied: false,
})).join('\n')
assert.ok(englishView.includes('Shared skills'), 'an English browser gets the English dictionary')
assert.ok(englishView.includes('No skill matches “zzz”'))
browserLanguage = 'zh-CN'
console.log('ok  fallback dictionary follows the browser language')

/* ------------------------------ switch ------------------------------ */

/**
 * Find the first element in a stub tree whose className matches.
 * @param {unknown} node - element tree.
 * @param {string} className - class to find.
 * @returns {object | null} the element.
 */
function findByClass(node, className) {
  if (node === null || node === undefined || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findByClass(item, className)
      if (hit !== null) return hit
    }
    return null
  }
  if (typeof node.props?.className === 'string' && node.props.className.split(' ').includes(className)) return node
  return findByClass(node.props?.children, className)
}

/**
 * Collect every element in a stub tree whose className matches.
 * @param {unknown} node - element tree.
 * @param {string} className - class to find.
 * @param {object[]} out - accumulator.
 * @returns {object[]} the elements.
 */
function collectByClass(node, className, out = []) {
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const item of node) collectByClass(item, className, out)
    return out
  }
  if (typeof node.props?.className === 'string' && node.props.className.split(' ').includes(className)) out.push(node)
  collectByClass(node.props?.children, className, out)
  return out
}

/**
 * A click event double that records propagation.
 * @returns {object} the event.
 */
function clickEvent() {
  const event = { stopped: false, stopPropagation: () => { event.stopped = true } }
  return event
}

let searchValue = 'review'
let searchFocused = false
const searchTree = client.SearchField({ query: searchValue, onQuery: (value) => { searchValue = value } })
findByClass(searchTree, 'dsm_searchClear').props.onClick({ currentTarget: { parentElement: { querySelector: () => ({ focus: () => { searchFocused = true } }) } } })
assert.equal(searchValue, '')
assert.equal(searchFocused, true, 'clear returns focus to search')
const escape = Object.assign(clickEvent(), { key: 'Escape' })
findByClass(searchTree, 'dsm_search').props.onKeyDown(escape)
assert.equal(escape.stopped, true, 'Escape clears an active query before anything else')
console.log('ok  search clear and staged Escape')

/* ------------------------------- page ------------------------------- */

resetHooks()
const pageTree = client.SkillManagerPage({ sessionId: null })
assert.equal(pageTree.type, 'section', 'the page is a main-area section, not a dialog overlay')
assert.equal(pageTree.props.role, undefined)
assert.equal(pageTree.props['aria-modal'], undefined)
assert.ok(pageTree.props.className.includes('dsm_page'))
const pageText = texts(pageTree).join('\n')
assert.ok(pageText.includes('技能与 MCP'), 'page head carries the plugin title')
assert.ok(pageText.includes('正在读取技能…'), 'page starts in its loading state')
assert.ok(pageText.includes('刷新'))
for (const absent of ['技能分组', '关闭']) assert.equal(pageText.includes(absent), false, 'page must not render: ' + absent)
assert.equal(findByClass(pageTree, 'dsm_top').props['data-window-drag'], true, 'the header row drags the macOS window')
console.log('ok  page renders as a standalone section without group tabs or a close button')

assert.equal(client.currentSessionId({ list: { getSnapshot: () => ({ current: 'chat-a' }) } }), 'chat-a')
assert.equal(client.currentSessionId({ list: { getSnapshot: () => ({ current: undefined }) } }), null)
assert.equal(client.currentSessionId({ list: { getSnapshot: () => ({ ids: ['a', 'b'], byId: { a: { id: 'a', retainedBy: {} }, b: { id: 'b', retainedBy: { mainView: 1 } } } }) } }), 'b', 'DSH 0.2+ marks the shown Session on its summary')
assert.equal(client.currentSessionId({ list: { getSnapshot: () => ({ ids: ['a'], byId: { a: { id: 'a', retainedBy: { mainView: 0 } } } }) } }), null)
assert.equal(client.currentSessionId(undefined), null)
assert.equal(client.currentSessionId({ list: { getSnapshot: () => { throw new Error('gone') } } }), null)
resetHooks()
const routed = client.createSkillManagerRoute({ list: { getSnapshot: () => ({ current: 'chat-b' }), subscribe: () => () => {} } })()
assert.equal(routed.type, client.SkillManagerPage)
assert.equal(routed.props.sessionId, 'chat-b')
assert.equal(routed.props.key, 'chat-b', 'switching conversations remounts the page state')
resetHooks()
const libraryRoute = client.createSkillManagerRoute(undefined)()
assert.equal(libraryRoute.props.key, 'library', 'the page also opens without a conversation')
console.log('ok  route follows the current session and keys the page by it')

/* ------------------------------ apply ------------------------------- */

let registeredNamespace = null
const disposers = []
const registrations = new Map()
const disposedSlots = []
let leftPanel = null
let activePanelId = 'dsh-skills-mcp'
client.apply({
  effect: (fn) => { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose) },
  get: (name) => name === 'layout' ? {
    panelInfo: { getSnapshot: () => ({ activePanelId }) },
    selectPanel: (id) => { leftPanel = id },
  } : undefined,
  locale: {
    register: (namespace, dictionaries) => {
      registeredNamespace = { namespace, locales: Object.keys(dictionaries) }
      return () => {}
    },
    bind: () => (key, values = {}) => (client.zh[key] ?? key).replace(/\{(\w+)\}/g, (match, name) => String(values[name] ?? match)),
    subscribe: () => () => {},
  },
  sessions: { list: { getSnapshot: () => ({ current: 'chat-c' }), subscribe: () => () => {} } },
  slots: {
    inject: (name, callback) => {
      callback()
      return () => { disposedSlots.push(name) }
    },
    register: (options, component) => { registrations.set(options.name, { options, component }) },
  },
})
assert.deepEqual(registeredNamespace, { namespace: 'skills-mcp', locales: ['zh', 'en'] })
assert.equal(styleTags.length, 1, 'the stylesheet is injected once')
assert.match(styleTags[0].textContent, /dsm_page/)
assert.deepEqual([...registrations.keys()].sort(), ['main', 'sidebar.panellist'], 'only the page and its launcher are registered')
const mainPage = registrations.get('main')
const launcher = registrations.get('sidebar.panellist')
assert.equal(mainPage.options.key, 'dsh-skills-mcp', 'the page is a uniquely keyed main panel')
assert.equal(launcher.options.id, mainPage.options.key, 'the sidebar entry addresses the same panel key')
assert.equal(launcher.options.order, 25, 'the entry sits right after the context-insight entry')
assert.equal(launcher.options.label(), '技能与 MCP')
const icon = launcher.component({ size: 16 })
assert.equal(icon.type, 'svg')
assert.equal(icon.props.width, 16, 'the icon honours the sidebar size')
resetHooks()
assert.equal(mainPage.component().props.sessionId, 'chat-c', 'the page reads the current session')
for (const dispose of disposers) dispose()
assert.deepEqual(disposedSlots.sort(), ['main', 'sidebar.panellist'], 'both registrations are released')
assert.equal(leftPanel, null, 'disposal leaves the page when it is the selected panel')
leftPanel = 'untouched'
activePanelId = 'plugins'
for (const dispose of disposers) dispose()
assert.equal(leftPanel, 'untouched', 'disposal never resets another selected panel')
console.log('ok  apply registers copy, styles, the main page and its sidebar entry')


/* ------------------------------- MCP -------------------------------- */

assert.deepEqual(client.textToDict('A=1\n# note\n\nTOKEN=!!js process.env.T\nB= x=y ', '='), { A: '1', TOKEN: { __jsExpr: 'process.env.T' }, B: 'x=y' })
assert.deepEqual(client.textToDict('Authorization: Bearer a:b', ':'), { Authorization: 'Bearer a:b' })
assert.equal(client.dictToText({ A: '1', T: { js: 'process.env.T' } }, '='), 'A=1\nT=!!js process.env.T')
const stdioServer = {
  id: 'mcp-docs', serverName: 'docs', transport: 'stdio', disabled: false, state: 'active', editable: true,
  config: { serverName: 'docs', transport: 'stdio', command: 'npx', args: ['-y', 'docs'], env: { TOKEN: { js: 'process.env.T' } }, toolCallTimeoutMs: 30000 },
  tools: [{ name: 'search', description: 'Search the docs' }],
}
const editDraft = client.mcpDraft(stdioServer)
assert.equal(editDraft.mode, 'edit')
assert.equal(editDraft.args, '-y\ndocs')
assert.deepEqual(client.draftConfig(editDraft), { serverName: 'docs', transport: 'stdio', toolCallTimeoutMs: 30000, command: 'npx', args: ['-y', 'docs'], env: { TOKEN: { __jsExpr: 'process.env.T' } }, cwd: '' },
  'an edit round-trips expressions instead of resolving them')
assert.deepEqual(client.draftConfig({ ...client.mcpDraft(null), serverName: ' web ', transport: 'streamable-http', url: 'https://x/mcp', headers: 'X-Key: !!js process.env.K' }),
  { serverName: 'web', transport: 'streamable-http', url: 'https://x/mcp', headers: { 'X-Key': { __jsExpr: 'process.env.K' } } })

const mcpActions = []
const mcpState = (overrides = {}) => ({
  state: { status: 'ready', data: { available: true, live: true, servers: [] } }, servers: [], selected: null, busy: false, confirmDelete: null,
  select: id => mcpActions.push(['select', id]), startCreate: () => mcpActions.push(['create']), startEdit: s => mcpActions.push(['edit', s.id]),
  toggle: s => mcpActions.push(['toggle', s.id]), askDelete: id => mcpActions.push(['ask', id]), cancelDelete: () => {}, remove: id => mcpActions.push(['remove', id]),
  ...overrides,
})
const emptyMcp = client.McpView({ mcp: mcpState(), onBack: () => {} })
assert.ok(texts(emptyMcp).join('\n').includes('还没有配置 MCP 服务'))
collectByClass(emptyMcp, 'dsm_miniButton').find(node => node.props.children === '添加 MCP 服务').props.onClick()
assert.deepEqual(mcpActions.pop(), ['create'])
const failedServer = { ...stdioServer, id: 'mcp-bad', serverName: 'bad', state: 'failed', diagnostic: 'spawn bad ENOENT', tools: [] }
const bundled = { ...stdioServer, id: 'bundle-mcp', serverName: 'bundled', editable: false }
const detailTree = client.McpView({ mcp: mcpState({ servers: [stdioServer, failedServer, bundled], selected: stdioServer }), onBack: () => {} })
const detailText = texts(detailTree).join('\n')
for (const expected of ['docs', '运行中', '启动失败', '1 个工具', 'npx -y docs', 'TOKEN', '30000 ms', '工具 (1)', 'Search the docs', '编辑', '停用', '删除']) assert.ok(detailText.includes(expected), 'mcp view must render: ' + expected)
assert.equal(detailText.includes('process.env.T'), false, 'env values are not shown in details')
const detailButtons = collectByClass(detailTree, 'dsm_miniButton')
const switches = collectByClass(detailTree, 'dsm_switch')
assert.deepEqual(switches.map(node => [node.props.role, node.props['aria-checked'], node.props['aria-label']]).at(-1), ['switch', true, '停用 docs'])
switches.at(-1).props.onClick({ stopPropagation: () => {} })
assert.deepEqual(mcpActions.pop(), ['toggle', 'mcp-docs'])
detailButtons.find(node => node.props.children === '删除').props.onClick()
assert.deepEqual(mcpActions.pop(), ['ask', 'mcp-docs'])
const failedText = texts(client.McpView({ mcp: mcpState({ servers: [failedServer], selected: failedServer }), onBack: () => {} })).join('\n')
assert.ok(failedText.includes('启动失败：spawn bad ENOENT'))
const readOnlyTree = client.McpView({ mcp: mcpState({ servers: [bundled], selected: bundled }), onBack: () => {} })
assert.ok(texts(readOnlyTree).join('\n').includes('此处只读'))
assert.equal(collectByClass(readOnlyTree, 'dsm_miniButton').some(node => node.props.children === '删除'), false, 'bundle-provided servers cannot be deleted here')
// An active entry without tools is not reported as running; DSH's own servers are read-only.
const idleText = texts(client.McpView({ mcp: mcpState({ servers: [{ ...stdioServer, tools: [] }] }), onBack: () => {} })).join('\n')
assert.ok(idleText.includes('已加载，无工具') && !idleText.includes('运行中'))
const lazyServer = { ...stdioServer, onDemand: true, tools: [{ name: 'load_tools', description: '' }] }
const lazyText = texts(client.McpView({ mcp: mcpState({ servers: [lazyServer], selected: lazyServer }), onBack: () => {} })).join('\n')
assert.ok(lazyText.includes('运行中') && !lazyText.includes('已加载，无工具') && lazyText.includes('按需加载'), 'an on-demand server is running, with a note')
const managedServer = { ...stdioServer, id: 'managed:github', serverName: 'github', editable: false, managed: true }
const restarts = []
const managedTree = client.McpView({ mcp: mcpState({ servers: [managedServer], selected: managedServer, restart: s => restarts.push(s.id) }), onBack: () => {} })
assert.ok(texts(managedTree).join('\n').includes('由 DSH 内置的 MCP 管理器维护'))
assert.equal(collectByClass(managedTree, 'dsm_switch').length, 0)
collectByClass(managedTree, 'dsm_miniButton').find(node => node.props.children === '重新连接').props.onClick()
assert.deepEqual(restarts, ['managed:github'])
const filtered = client.McpView({ mcp: mcpState({ servers: [stdioServer, failedServer], query: 'SEARCH' }), onBack: () => {} })
assert.deepEqual(collectByClass(filtered, 'dsm_skillRow').length, 1, 'search covers tool names')
const confirmText = texts(client.McpView({ mcp: mcpState({ servers: [stdioServer], selected: stdioServer, confirmDelete: 'mcp-docs' }), onBack: () => {} })).join('\n')
assert.ok(confirmText.includes('删除 MCP 服务「docs」'))
const formTree = client.McpForm({ draft: client.mcpDraft(null), busy: false, error: 'duplicate-server-name', onChange: () => {}, onCancel: () => {}, onSubmit: () => {} })
const formText = texts(formTree).join('\n')
for (const expected of ['添加 MCP 服务', '服务名称', '本地命令 (stdio)', '远程服务 (HTTP)', '命令', '环境变量', '已有同名的 MCP 服务。']) assert.ok(formText.includes(expected), 'mcp form must render: ' + expected)
resetHooks()
const mergedPage = client.SkillManagerPage({ sessionId: null })
assert.equal(collectByClass(mergedPage, 'dsm_segment').length, 0, 'skills and MCP share one page: no tab switch')
// Actions live in a fixed toolbar, grouped by kind, independent of the selection.
const actionBar = findByClass(mergedPage, 'dsm_actionBar')
assert.ok(actionBar, 'actions sit in a toolbar under the title')
assert.equal(findByClass(findByClass(mergedPage, 'dsm_head'), 'dsm_pill'), null, 'the title row carries no actions')
const actionGroups = collectByClass(actionBar, 'dsm_actionGroup').map(group => collectByClass(group, 'dsm_pill').map(pill => texts(pill.props.children).join('')))
assert.deepEqual(actionGroups, [['创建技能', '安装技能', '从其他 Agent 导入技能'], ['添加 MCP 服务', '从其他 Agent 导入 MCP 服务']])
assert.deepEqual(collectByClass(actionBar, 'dsm_actionGroupLabel').map(label => texts(label.props.children).join('')), ['技能', 'MCP'])
// The source column carries both kinds: skill sources, then the MCP servers entry.
const navPicks = []
const mergedNav = client.SourceColumn({ data, selected: ':mcp', onSelect: id => navPicks.push(id), mcp: { count: 4, running: 3 } })
const navText = texts(mergedNav).join('\n')
for (const expected of ['技能', 'MCP 服务', '4', '3 个运行中', '本机公共技能']) assert.ok(navText.includes(expected), 'source column must render: ' + expected)
assert.equal(navText.includes('全部来源'), false, 'no separate "all sources" row')
const navHeaders = collectByClass(mergedNav, 'dsm_navHeader')
assert.deepEqual(navHeaders.map(node => node.props['data-nav']), ['skills', 'mcp'], 'Skills and MCP servers are the two section headers')
navHeaders[0].props.onClick()
assert.deepEqual(navPicks.pop(), 'all', 'the Skills header shows every skill')
const mcpEntry = navHeaders[1]
assert.equal(mcpEntry.props['data-on'], true)
mcpEntry.props.onClick()
assert.deepEqual(navPicks, [':mcp'])
assert.equal(texts(client.SourceColumn({ data, selected: 'all', onSelect: () => {} })).join('\n').includes('MCP 服务'), false, 'the MCP entry is opt-in')
const mcpWithNav = client.McpView({ mcp: mcpState({ servers: [stdioServer], selected: stdioServer }), onBack: () => {}, nav: mergedNav })
assert.equal(mcpWithNav.props['data-view'], 'mcp-nav', 'MCP columns sit beside the shared source column')
assert.equal(findByClass(mcpWithNav, 'dsm_sources'), mergedNav)
console.log('ok  mcp ui: draft conversion, list/detail rendering, read-only rows, confirmation, form and merged navigation')


/* --------------------------- agent grouping ------------------------- */

const groupSources = [
  { id: 'claude-code', agent: 'Claude Code', label: 'Claude Code', scope: 'user', path: '/h/.claude/skills', found: true, count: 2 },
  { id: 'codex', agent: 'Codex', label: 'Codex', scope: 'user', path: '/h/.codex/skills', found: true, count: 1 },
  { id: 'cursor-builtin', agent: 'Cursor', label: 'Cursor', scope: 'builtin', path: '/h/.cursor/skills-cursor', found: true, count: 1 },
  { id: 'gemini', agent: 'Gemini CLI', label: 'Gemini CLI', scope: 'user', path: '/h/.gemini/skills', found: false, count: 0 },
  { id: 'claude-plugin:superpowers', agent: 'Claude Code', label: 'Claude Code · superpowers', plugin: 'superpowers', scope: 'plugin', path: '/h/p/superpowers/skills', found: true, count: 1 },
]
const origin = (source, extra = {}) => ({ source, agent: groupSources.find(row => row.id === source).agent, label: groupSources.find(row => row.id === source).label, scope: 'user', path: '/x/' + source, ...extra })
const groupRows = [
  { key: 'review', name: 'review', origins: [origin('claude-code'), origin('codex')] },
  { key: 'solo', name: 'solo', origins: [origin('claude-code')] },
  { key: 'brainstorm', name: 'brainstorm', origins: [origin('claude-plugin:superpowers')] },
  { key: 'rule', name: 'rule', origins: [origin('cursor-builtin')] },
]
const grouped = client.agentGroups(groupSources, groupRows)
assert.deepEqual(grouped.map(group => group.agent), ['Claude Code', 'Codex', 'Cursor', 'Gemini CLI'], 'one group per agent, in scan order')
assert.deepEqual(grouped[0].sections.map(section => [section.title, section.rows.map(row => row.key)]), [['用户目录', ['review', 'solo']], ['插件 superpowers', ['brainstorm']]], 'agents split by location, plugins included')
assert.deepEqual(grouped[1].rows.map(row => row.key), ['review'], 'a skill shared by two agents appears under both')
assert.equal(grouped[2].sections[0].title, '内置')
assert.equal(grouped[3].found, false)
console.log('ok  agent grouping: agents in scan order, locations as sections, shared items under each agent')

/* ------------------------ combined import page ---------------------- */

const importActions = []
const mcpSources = [
  { id: 'claude-code', agent: 'Claude Code', label: 'Claude Code', scope: 'user', path: '/h/.claude.json', found: true, count: 2 },
  { id: 'claude-desktop', agent: 'Claude Desktop', label: 'Claude Desktop', scope: 'user', path: '/h/desktop.json', found: true, count: 1 },
  { id: 'windsurf', agent: 'Windsurf', label: 'Windsurf', scope: 'user', path: '/h/w.json', found: false, count: 0 },
]
const mcpOrigin = (source, name) => ({ source, agent: mcpSources.find(row => row.id === source).agent, label: mcpSources.find(row => row.id === source).label, scope: 'user', path: mcpSources.find(row => row.id === source).path, name })
const mcpCandidate = overrides => ({ key: 'claude-code:pmp', name: 'pmp', serverName: 'pmp', transport: 'stdio', supported: true, disabled: false, imported: null,
  summary: 'npx -y pmp-mcp', envKeys: ['PMP_TOKEN'], headerKeys: [], literalSecrets: true, origins: [mcpOrigin('claude-code', 'pmp'), mcpOrigin('claude-desktop', 'pmp')], ...overrides })
const mcpCandidates = [mcpCandidate({}), mcpCandidate({ key: 'claude-code:old', name: 'old', supported: false, reason: 'sse-unsupported', literalSecrets: false, envKeys: [], origins: [mcpOrigin('claude-code', 'old')] })]
const skillCandidate = overrides => ({ key: 'claude-code:bundle:review', name: 'review', description: 'Review code', valid: true, reason: null, format: 'bundle', status: 'new', importable: true, variants: 1,
  origins: [origin('claude-code'), origin('codex')], ...overrides })
const skillCandidates = [skillCandidate({}), skillCandidate({ key: 'claude-code:bundle:taken', name: 'taken', status: 'conflict', importable: false, origins: [origin('claude-code')] }),
  skillCandidate({ key: 'claude-plugin:superpowers:bundle:brainstorm', name: 'brainstorm', origins: [origin('claude-plugin:superpowers')] })]
const importSkills = (overrides = {}) => ({
  state: { status: 'ready', data: { sources: groupSources, candidates: skillCandidates } }, candidates: skillCandidates, picked: [], query: '', onlyNew: false,
  scope: 'user', mode: 'copy', busy: false, error: null, results: null, rescan: () => {}, close: () => importActions.push(['close-skills']),
  setQuery: () => {}, setOnlyNew: () => {}, setScope: () => {}, setMode: () => {}, pick: (key, on) => importActions.push(['skill', key, on]),
  pickKeys: (keys, on) => importActions.push(['skills', keys, on]), importPicked: () => {}, ...overrides,
})
const importMcp = (overrides = {}) => ({
  discovery: { status: 'ready', data: { sources: mcpSources, candidates: mcpCandidates } }, picked: {}, busy: false, error: null, feedback: null,
  discover: () => {}, closeDiscover: () => importActions.push(['close-mcp']), pick: (key, on) => importActions.push(['mcp', key, on]),
  pickMany: (keys, on) => importActions.push(['mcps', keys, on]), rename: () => {}, ...overrides,
})
const importTree = (skillsOverrides, mcpOverrides, agent = null) => client.ImportView({ skills: importSkills(skillsOverrides), mcp: importMcp(mcpOverrides), hasSession: false, agent, onAgent: name => importActions.push(['agent', name]), onImport: () => importActions.push(['import']) })
const combined = importTree()
const combinedNav = collectByClass(findByClass(combined, 'dsm_sources'), 'dsm_sourceRow').map(row => texts(row.props.children).join(' '))
assert.deepEqual(combinedNav, ['Claude Code 技能 2 可导入 · MCP 1 可导入 5', 'Codex 技能 1 可导入 1', 'Cursor 没有条目 0', 'Claude Desktop MCP 1 可导入 1'], 'one agent list across skills and MCP')
assert.ok(texts(findByClass(combined, 'dsm_navMissing')).join('').includes('Gemini CLI、Windsurf'))
const blockHeads = collectByClass(combined, 'dsm_discoverBlockHead').map(head => texts(head.props.children).filter(text => !/^\d+$/.test(text)).join(''))
assert.deepEqual(blockHeads, ['技能', 'MCP'], 'the agent shows a Skills block and an MCP block')
const combinedText = texts(combined).join('\n')
for (const expected of ['从其他 Agent 导入', 'review', '也在 Codex', 'brainstorm', '插件 superpowers', 'pmp', '也在 Claude Desktop', 'SSE 传输暂不支持', '已选 0 个技能、0 个 MCP 服务', '全选 Claude Code', '导入所选 (0)']) assert.ok(combinedText.includes(expected), 'import page must render: ' + expected)
const combinedChecks = collectByClass(combined, 'dsm_skillCheck')
assert.deepEqual(combinedChecks.map(node => node.props.disabled), [false, true, false, false, true])
combinedChecks[0].props.onChange({ target: { checked: true } })
assert.deepEqual(importActions.pop(), ['skill', 'claude-code:bundle:review', true])
combinedChecks[3].props.onChange({ target: { checked: true } })
assert.deepEqual(importActions.pop(), ['mcp', 'claude-code:pmp', true])
collectByClass(combined, 'dsm_miniButton').find(node => node.props.children === '全选 Claude Code').props.onClick()
assert.deepEqual(importActions.splice(-2), [['skills', ['claude-code:bundle:review', 'claude-plugin:superpowers:bundle:brainstorm'], true], ['mcps', ['claude-code:pmp'], true]], 'select-all covers both kinds for the agent')
collectByClass(combined, 'dsm_miniButton').find(node => node.props.children === '完成').props.onClick()
assert.deepEqual(importActions.splice(-2), [['close-skills'], ['close-mcp']])
const scopeSelect = collectByClass(combined, 'dsm_input').find(node => node.type === 'select')
assert.equal(scopeSelect.props.disabled, true, 'skill options wait for a picked skill')
const pickedCombined = importTree({ picked: ['claude-code:bundle:review'] }, { picked: { 'claude-code:pmp': 'pmp' } })
assert.ok(texts(pickedCombined).join('\n').includes('已选 1 个技能、1 个 MCP 服务'))
collectByClass(pickedCombined, 'dsm_miniButton').find(node => node.props.children === '导入所选 (2)').props.onClick()
assert.deepEqual(importActions.pop(), ['import'])
const desktop = importTree({}, {}, 'Claude Desktop')
assert.deepEqual(collectByClass(desktop, 'dsm_discoverBlockHead').length, 2)
assert.ok(texts(desktop).join('\n').includes('没有条目'), 'an agent without skills says so in its Skills block')
const loadingTree = client.ImportView({ skills: importSkills({ state: { status: 'loading', data: null } }), mcp: importMcp({ discovery: { status: 'loading', data: null } }), hasSession: false, agent: null, onAgent: () => {}, onImport: () => {} })
assert.ok(texts(loadingTree).join('\n').includes('正在扫描本机其他 Agent…'))
const onlySkills = client.ImportView({ skills: importSkills(), mcp: importMcp(), hasSession: false, agent: null, onAgent: () => {}, onImport: () => {}, kind: 'skills' })
assert.deepEqual(collectByClass(onlySkills, 'dsm_discoverBlock').map(block => block.props['data-kind']), ['skills'])
assert.ok(texts(onlySkills).join('\n').includes('从其他 Agent 导入技能'))
assert.deepEqual(collectByClass(findByClass(onlySkills, 'dsm_sources'), 'dsm_sourceRow').map(row => texts(row.props.children)[0]), ['Claude Code', 'Codex', 'Cursor'], 'the skills page lists only agents with skill folders')
const onlyMcp = client.ImportView({ skills: importSkills({ state: null }), mcp: importMcp(), hasSession: false, agent: null, onAgent: () => {}, onImport: () => {}, kind: 'mcp' })
assert.deepEqual(collectByClass(onlyMcp, 'dsm_discoverBlock').map(block => block.props['data-kind']), ['mcp'])
assert.equal(collectByClass(onlyMcp, 'dsm_input').some(node => node.type === 'select'), false, 'no skill options on the MCP page')
assert.ok(texts(onlyMcp).join('\n').includes('已选 0 个 MCP 服务'))
assert.deepEqual(collectByClass(findByClass(onlyMcp, 'dsm_sources'), 'dsm_sourceRow').map(row => texts(row.props.children)[0]), ['Claude Code', 'Claude Desktop'])
console.log('ok  import pages: per-kind pages for skills and MCP, plus the combined view')

/* ----------------- grouping with hosts before `agent` --------------- */

// A host that has not restarted since the upgrade sends plugin folders as
// "Claude Code · <plugin>" without `agent`/`plugin`: they must still merge.
const legacySources = [
  { id: 'claude-code', label: 'Claude Code', scope: 'user', path: '/h/.claude/skills', found: true, count: 1 },
  { id: 'claude-plugin:superpowers@official', label: 'Claude Code · superpowers', scope: 'plugin', path: '/h/p/s/skills', found: true, count: 1 },
  { id: 'claude-plugin:codex@openai-codex', label: 'Claude Code · codex', scope: 'plugin', path: '/h/p/c/skills', found: true, count: 1 },
  { id: 'claude-plugin:shopee-gas-expert@x', label: 'Claude Code · shopee-gas-expert', scope: 'plugin', path: '/h/p/g/skills', found: true, count: 1 },
  { id: 'codex', label: 'Codex', scope: 'user', path: '/h/.codex/skills', found: true, count: 1 },
]
const legacyRows = [
  { key: 'a', name: 'a', origins: [{ source: 'claude-code', label: 'Claude Code' }, { source: 'codex', label: 'Codex' }] },
  { key: 'b', name: 'b', origins: [{ source: 'claude-plugin:superpowers@official', label: 'Claude Code · superpowers' }] },
  { key: 'c', name: 'c', origins: [{ source: 'claude-plugin:codex@openai-codex', label: 'Claude Code · codex' }] },
  { key: 'd', name: 'd', origins: [{ source: 'claude-plugin:shopee-gas-expert@x', label: 'Claude Code · shopee-gas-expert' }] },
]
const legacyGroups = client.agentGroups(legacySources, legacyRows)
assert.deepEqual(legacyGroups.map(group => group.agent), ['Claude Code', 'Codex'], 'plugin folders belong to Claude Code even without the agent field')
assert.deepEqual(legacyGroups[0].sections.map(section => section.title), ['用户目录', '插件 superpowers', '插件 codex', '插件 shopee-gas-expert'])
assert.equal(client.agentOf({ label: 'Claude Code · superpowers' }), 'Claude Code')
console.log('ok  grouping before a host restart: legacy "Claude Code · plugin" labels merge into Claude Code')


/* ------------------------ legacy MCP repair -------------------------- */

const repairCalls = []
const legacyTree = client.McpView({ mcp: mcpState({ state: { status: 'ready', data: { available: true, live: true, servers: [], legacy: { count: 3, duplicates: 2 } } }, repair: () => repairCalls.push('repair') }), onBack: () => {} })
assert.ok(texts(legacyTree).join('\n').includes('有 3 条由旧版本写入、一直未生效的 MCP 配置（其中 2 条重复）'))
collectByClass(legacyTree, 'dsm_miniButton').find(node => node.props.children === '修复并加载').props.onClick()
assert.deepEqual(repairCalls, ['repair'])
assert.equal(findByClass(client.McpView({ mcp: mcpState(), onBack: () => {} }), 'dsm_repair'), null, 'no banner without legacy rows')
console.log('ok  legacy MCP rows: banner with counts and one-click repair')


/* --------------------------- title row only -------------------------- */

resetHooks()
const titleRow = findByClass(client.SkillManagerPage({ sessionId: null }), 'dsm_head')
assert.equal(findByClass(titleRow, 'dsm_subtitle'), null, 'the title row carries no summary line')
assert.deepEqual(texts(titleRow.props.children), ['技能与 MCP'])
console.log('ok  title row shows only the title')

console.log('\nbrowser half: all checks passed')
