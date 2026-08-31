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
assert.match(source, /\/api\/skill-manager\/list/, 'must call the host list route')
assert.match(source, /\/api\/skill-manager\/detail/, 'must call the host detail route')
assert.match(source, /regionArea/, 'must anchor on the workspace browser region')

new Function(source)()
const entry = globalThis.__captured
assert.equal(entry.id, 'dsh-skill-manager')

const client = entry.factory((specifier) => {
  if (specifier === 'react') return react
  if (specifier === 'react-dom/client') return { createRoot: () => ({ render: () => {}, unmount: () => {} }) }
  throw new Error('unexpected require: ' + specifier)
})

for (const name of ['apply', 'inject', 'buildBuckets', 'visibleSkills', 'skillBadges', 'sidebarInsertionAnchor', 'CatalogView', 'SkillManagerPanel']) {
  assert.equal(typeof client[name], name === 'inject' ? 'object' : 'function', 'missing export: ' + name)
}
assert.deepEqual(client.inject, ['slots', 'locale'])
assert.deepEqual(Object.keys(client.zh).sort(), Object.keys(client.en).sort(), 'dictionaries must share one key set')
console.log('ok  module loads through the stub loader with matching dictionaries')

/* ------------------------ sidebar placement ------------------------- */

/**
 * Sidebar shell double in the shell's real child order.
 * @param {string[]} classNames - child class names.
 * @returns {object} the root double.
 */
function shell(classNames) {
  return { children: classNames.map((className) => ({ className, children: [] })) }
}

const current = shell(['hash_logoRow', 'hash_newSession', 'hash_regionArea', 'hash_footArea'])
assert.equal(client.sidebarInsertionAnchor(current), current.children[2], 'row goes right before the workspace region')

const withoutRegion = shell(['hash_logoRow', 'hash_newSession', 'hash_footArea'])
assert.equal(client.sidebarInsertionAnchor(withoutRegion), withoutRegion.children[2], 'falls back to the foot')

const wrapped = {
  children: [
    { className: 'hash_logoRow', children: [] },
    { className: 'tooltipWrap', children: [{ className: 'hash_newSession', children: [] }] },
    { className: 'hash_regionArea', children: [] },
  ],
}
assert.equal(client.sidebarInsertionAnchor(wrapped), wrapped.children[2], 'a wrapped New Session button still resolves')

const onlyNewSession = shell(['hash_logoRow', 'hash_newSession'])
assert.equal(client.sidebarInsertionAnchor(onlyNewSession), null, 'nothing after New Session means append')

const alreadyPlaced = shell(['hash_logoRow', 'hash_newSession', 'dsm_entry', 'hash_regionArea'])
assert.equal(client.sidebarInsertionAnchor(alreadyPlaced), alreadyPlaced.children[3], 'our own row is never an anchor')
console.log('ok  sidebar row lands between New Session and the workspace browser')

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
for (const expected of ['本机公共技能 (3)', 'DSH 独立技能 (1)', '用户 · ~/.agents/skills', 'public-skill', 'shared with other agents', '被 user-dsh 覆盖', '无法加载', '在左侧选择一个技能查看内容']) {
  assert.ok(viewText.includes(expected), 'catalog view must render: ' + expected)
}
assert.ok(viewText.includes('/Users/demo/.agents/skills'), 'source rows show their root path')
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
for (const expected of ['SKILL.md 内容', 'name: public-skill', '内容较长，预览已截断。', '/root/public-skill/SKILL.md', '复制路径']) {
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
assert.ok(englishView.includes('Machine-wide shared skills'), 'an English browser gets the English dictionary')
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

const enabledRow = skill({ name: 'on-skill', source: 'user-agents', origin: 'shared' })
const disabledRow = skill({ name: 'off-skill', source: 'user-agents', origin: 'shared', modelInvocable: false })

let toggled = null
const onToggle = (skillRow, next) => { toggled = { name: skillRow.name, next } }

const onSwitch = findByClass(client.InvocationSwitch({ skill: enabledRow, pending: undefined, failed: null, onToggle }), 'dsm_switch')
assert.equal(onSwitch.props['aria-checked'], 'true')
assert.equal(onSwitch.props['data-on'], true)
assert.equal(onSwitch.props.disabled, false)
assert.ok(onSwitch.props.title.includes('Agent 可以加载'), 'the tooltip explains the enabled state')

const offSwitch = findByClass(client.InvocationSwitch({ skill: disabledRow, pending: undefined, failed: null, onToggle }), 'dsm_switch')
assert.equal(offSwitch.props['aria-checked'], 'false')
assert.equal(offSwitch.props['data-on'], undefined)
assert.ok(offSwitch.props.title.includes('Agent 看不到它'), 'the tooltip explains the disabled state')

// Clicking asks for the opposite state and never falls through to row selection.
const firstEvent = clickEvent()
onSwitch.props.onClick(firstEvent)
assert.deepEqual(toggled, { name: 'on-skill', next: false }, 'an enabled switch asks to disable')
assert.equal(firstEvent.stopped, true, 'the click must not also select the row')
offSwitch.props.onClick(clickEvent())
assert.deepEqual(toggled, { name: 'off-skill', next: true }, 'a disabled switch asks to enable')

// While a write is in flight the control shows the pending value and is inert.
toggled = null
const busy = findByClass(client.InvocationSwitch({ skill: enabledRow, pending: false, failed: null, onToggle }), 'dsm_switch')
assert.equal(busy.props['aria-checked'], 'false', 'the pending value is rendered')
assert.equal(busy.props['data-busy'], true)
assert.equal(busy.props.disabled, true)
busy.props.onClick(clickEvent())
assert.equal(toggled, null, 'a busy switch ignores clicks')

// A skill that cannot be parsed has no file worth rewriting.
const lockedTree = client.InvocationSwitch({ skill: brokenSkill, pending: undefined, failed: null, onToggle })
const locked = findByClass(lockedTree, 'dsm_switch')
assert.equal(locked.props.disabled, true)
assert.ok(texts(lockedTree).some((line) => line.includes('无法切换')), 'the locked reason is shown')
locked.props.onClick(clickEvent())
assert.equal(toggled, null, 'a locked switch ignores clicks')

// A failed write is reported next to the control, not swallowed.
const failedTree = client.InvocationSwitch({ skill: enabledRow, pending: undefined, failed: 'write-failed:EACCES', onToggle })
assert.ok(texts(failedTree).some((line) => line.includes('write-failed:EACCES')), 'the error reaches the user')
console.log('ok  switch: state, pending, locked, failure and click isolation')

// Every list row gets a switch, and the preview head gets the labelled one.
const switchView = client.CatalogView({
  data: {
    ...data,
    groups: [group({ id: 'user-agents', origin: 'shared', root: '/Users/demo/.agents/skills', skills: [enabledRow, disabledRow] })],
  },
  selectedSource: 'all',
  onSelectSource: () => {},
  query: '',
  onQuery: () => {},
  selectedSkill: disabledRow,
  onSelectSkill: () => {},
  detail: { status: 'ready', content: 'body', truncated: false },
  onCopyPath: () => {},
  copied: false,
  pending: {},
  failures: {},
  onToggle,
})
assert.equal(collectByClass(switchView, 'dsm_switch').length, 3, 'two list rows plus the preview head')
const switchText = texts(switchView).join('\n')
assert.ok(switchText.includes('Agent 可加载'), 'the preview switch is labelled')
assert.ok(switchText.includes('已停用'), 'the preview states the current stance')
console.log('ok  switch is wired into every list row and the preview head')

/* ------------------------------ panel ------------------------------- */

resetHooks()
const panelText = texts(client.SkillManagerPanel({ onClose: () => {} })).join('\n')
assert.ok(panelText.includes('技能管理'), 'panel head carries the plugin title')
assert.ok(panelText.includes('正在读取技能…'), 'panel starts in its loading state')
assert.ok(panelText.includes('刷新'))
console.log('ok  panel renders its loading state')

/* ------------------------------ apply ------------------------------- */

let registeredNamespace = null
const disposers = []
client.apply({
  effect: (fn) => { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose) },
  locale: {
    register: (namespace, dictionaries) => {
      registeredNamespace = { namespace, locales: Object.keys(dictionaries) }
      return () => {}
    },
    bind: () => (key) => key,
    subscribe: () => () => {},
  },
})
assert.deepEqual(registeredNamespace, { namespace: 'skill-manager', locales: ['zh', 'en'] })
assert.equal(styleTags.length, 1, 'the stylesheet is injected once')
assert.match(styleTags[0].textContent, /dsm_entry/)
for (const dispose of disposers) dispose()
console.log('ok  apply registers copy, styles and disposable UI mounts')

console.log('\nbrowser half: all checks passed')
