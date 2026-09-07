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
assert.match(source, /\/api\/skill-manager\/groups\/mutate/, 'must call the host group routes')
assert.match(source, /regionArea/, 'must anchor on the workspace browser region')

new Function(source)()
const entry = globalThis.__captured
assert.equal(entry.id, 'dsh-skill-manager')

let renderedPanel = null
const client = entry.factory((specifier) => {
  if (specifier === 'react') return react
  if (specifier === 'react-dom/client') return { createRoot: () => ({ render: tree => { renderedPanel = tree }, unmount: () => { renderedPanel = null } }) }
  throw new Error('unexpected require: ' + specifier)
})

for (const name of [
  'apply', 'inject', 'buildBuckets', 'visibleSkills', 'skillBadges', 'sidebarInsertionAnchor',
  'CatalogView', 'GroupsView', 'SkillSwitch', 'MembershipChips', 'SkillManagerPanel',
  'memberRows', 'candidateRows', 'groupsContaining', 'activationImpact', 'refOf',
]) {
  assert.equal(typeof client[name], name === 'inject' ? 'object' : 'function', 'missing export: ' + name)
}
assert.deepEqual(client.inject, ['slots', 'locale', 'sessions'])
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
const onToggle = (next) => { toggled = next }

const onSwitch = findByClass(client.SkillSwitch({ name: 'on-skill', on: true, pending: undefined, failed: null, onToggle }), 'dsm_switch')
assert.equal(onSwitch.props['aria-checked'], 'true')
assert.equal(onSwitch.props['data-on'], true)
assert.equal(onSwitch.props.disabled, false)
assert.ok(onSwitch.props.title.includes('文件原有的调用限制'), 'the tooltip explains the enabled state')

const offSwitch = findByClass(client.SkillSwitch({ name: 'off-skill', on: false, pending: undefined, failed: null, onToggle }), 'dsm_switch')
assert.equal(offSwitch.props['aria-checked'], 'false')
assert.equal(offSwitch.props['data-on'], undefined)
assert.ok(offSwitch.props.title.includes('Agent 看不到它'), 'the tooltip explains the disabled state')

// Clicking asks for the opposite state and never falls through to row selection.
const firstEvent = clickEvent()
onSwitch.props.onClick(firstEvent)
assert.equal(toggled, false, 'an enabled switch asks to disable')
assert.equal(firstEvent.stopped, true, 'the click must not also select the row')
offSwitch.props.onClick(clickEvent())
assert.equal(toggled, true, 'a disabled switch asks to enable')

// While a write is in flight the control shows the pending value and is inert.
toggled = null
const busySwitch = findByClass(client.SkillSwitch({ name: 'on-skill', on: true, pending: false, failed: null, onToggle }), 'dsm_switch')
assert.equal(busySwitch.props['aria-checked'], 'false', 'the pending value is rendered')
assert.equal(busySwitch.props['data-busy'], true)
assert.equal(busySwitch.props.disabled, true)
busySwitch.props.onClick(clickEvent())
assert.equal(toggled, null, 'a busy switch ignores clicks')

// A skill that cannot be parsed has no file worth rewriting.
const lockedTree = client.SkillSwitch({ name: 'broken-skill', on: false, locked: true, lockedReason: '缺少 description', onToggle })
const locked = findByClass(lockedTree, 'dsm_switch')
assert.equal(locked.props.disabled, true)
assert.ok(texts(lockedTree).some((line) => line.includes('无法切换')), 'the locked reason is shown')
locked.props.onClick(clickEvent())
assert.equal(toggled, null, 'a locked switch ignores clicks')

// A failed write is reported next to the control, not swallowed.
const failedTree = client.SkillSwitch({ name: 'on-skill', on: true, pending: undefined, failed: 'write-failed:EACCES', onToggle })
assert.ok(texts(failedTree).some((line) => line.includes('write-failed:EACCES')), 'the error reaches the user')
console.log('ok  switch: state, pending, locked, failure and click isolation')

/* ------------------------------ groups ------------------------------ */

const catalog = {
  ...data,
  totals: { skills: 2, effective: 2, shadowed: 0, invalid: 0, sources: 1 },
  groups: [group({ id: 'user-agents', origin: 'shared', root: '/Users/demo/.agents/skills', skills: [enabledRow, disabledRow] })],
}

/**
 * One member row double.
 * @param {object} fields - overrides.
 * @returns {object} the member.
 */
function member(fields) {
  return {
    ref: 'user-agents::' + fields.name,
    source: 'user-agents',
    name: fields.name,
    enabled: fields.enabled ?? true,
    missing: fields.missing ?? false,
    valid: fields.valid ?? true,
    onDisk: fields.onDisk ?? true,
  }
}

/**
 * One resolved group double.
 * @param {object} fields - overrides.
 * @returns {object} the group view row.
 */
function groupView(fields) {
  const members = fields.members ?? []
  return {
    id: fields.id,
    name: fields.name,
    description: fields.description ?? '',
    builtin: fields.builtin ?? false,
    coversAll: fields.coversAll ?? false,
    createdAt: 1767225600000,
    updatedAt: 1767225600000,
    members,
    counts: {
      total: members.length,
      enabled: members.filter((row) => row.enabled).length,
      disabled: members.filter((row) => !row.enabled).length,
      missing: members.filter((row) => row.missing).length,
    },
  }
}

const groupsView = {
  activeGroupId: 'default',
  defaultGroupId: 'default',
  store: '/Users/demo/.dsh/skill-manager/groups.json',
  pending: { enable: [], disable: [] },
  groups: [
    groupView({
      id: 'default',
      name: 'default',
      builtin: true,
      coversAll: true,
      members: [member({ name: 'on-skill' }), member({ name: 'off-skill', enabled: false, onDisk: false })],
    }),
    groupView({
      id: 'g-1',
      name: 'Docs only',
      description: '窄配置',
      members: [member({ name: 'on-skill' })],
    }),
  ],
}

assert.deepEqual(client.memberRows(catalog, groupsView.groups[0], '').map((row) => row.ref), ['user-agents::on-skill', 'user-agents::off-skill'])
assert.deepEqual(client.memberRows(catalog, groupsView.groups[0], 'off').map((row) => row.name), ['off-skill'], 'members are searchable')
assert.deepEqual(client.candidateRows(catalog, groupsView.groups[1], '').map((row) => row.name), ['off-skill'], 'only skills outside the group can be added')
assert.deepEqual(client.candidateRows(catalog, groupsView.groups[0], ''), [], 'the default group already holds everything')
assert.deepEqual(client.groupsContaining(groupsView, 'user-agents::on-skill').map((row) => row.id), ['default', 'g-1'])
assert.deepEqual(client.groupsContaining(groupsView, 'user-agents::off-skill').map((row) => row.id), ['default'])

// The narrow group would disable the one skill it does not include.
assert.deepEqual(client.activationImpact(catalog, groupsView.groups[1]), { enable: 1, disable: 1 },
  'off-skill is already disabled on disk, so activating changes nothing')
const wideGroup = groupView({ id: 'g-2', name: 'Wide', members: [member({ name: 'on-skill' }), member({ name: 'off-skill' })] })
assert.deepEqual(client.activationImpact(catalog, wideGroup), { enable: 2, disable: 0 }, 'a group can also switch a skill back on')
console.log('ok  group helpers: membership, candidates, activation impact')

let action = null
const groupHandlers = {
  onSelect: (id) => { action = { select: id } },
  onToggleMember: (row, next) => { action = { toggle: row.ref, next } },
  onAddMember: (ref) => { action = { add: ref } },
  onRemoveMember: (ref) => { action = { remove: ref } },
  onAddMode: (next) => { action = { addMode: next } },
  onStartCreate: () => { action = { create: true } },
  onStartEdit: (row) => { action = { edit: row.id } },
  onAskDelete: (id) => { action = { askDelete: id } },
  onConfirmDelete: (id) => { action = { delete: id } },
  onCancelDelete: () => {},
  onAskActivate: (id) => { action = { askActivate: id } },
  onConfirmActivate: (id) => { action = { activate: id } },
  onCancelActivate: () => {},
  onEditorField: () => {},
  onSubmitEditor: () => {},
  onCancelEditor: () => {},
  onSelectSkill: () => {},
  onCopyPath: () => {},
}

const groupsTree = client.GroupsView({
  data: catalog,
  view: groupsView,
  selectedGroupId: 'default',
  query: '',
  onQuery: () => {},
  addMode: false,
  editor: null,
  deleting: null,
  activating: null,
  selectedSkill: enabledRow,
  detail: { status: 'ready', content: 'body', truncated: false },
  copied: false,
  busy: false,
  memberPending: {},
  memberFailures: {},
  error: null,
  ...groupHandlers,
})
const groupsText = texts(groupsTree).join('\n')
for (const expected of ['技能分组 (2)', '新建分组', 'default', 'Docs only', '生效中', '2 个技能 · 1 开 · 1 关', 'default 分组固定包含全部技能', '/Users/demo/.dsh/skill-manager/groups.json']) {
  assert.ok(groupsText.includes(expected), 'groups view must render: ' + expected)
}
// Two member rows carry a switch, and the preview head carries the labelled one.
assert.equal(collectByClass(groupsTree, 'dsm_switch').length, 3)
assert.ok(groupsText.includes('在本分组内启用'), 'the preview switch is labelled')

// The built-in group offers no membership edits at all.
assert.equal(groupsText.includes('添加技能'), false, 'the default group cannot take new members')
assert.equal(groupsText.includes('移出'), false, 'the default group cannot lose members')

// Flipping a member reports the reference and the requested state.
const memberSwitches = collectByClass(groupsTree, 'dsm_switch')
memberSwitches[0].props.onClick(clickEvent())
assert.deepEqual(action, { toggle: 'user-agents::on-skill', next: false }, 'switching a member is a group-local edit')

const narrowTree = client.GroupsView({
  data: catalog,
  view: groupsView,
  selectedGroupId: 'g-1',
  query: '',
  onQuery: () => {},
  addMode: false,
  editor: null,
  deleting: null,
  activating: 'g-1',
  selectedSkill: null,
  detail: null,
  copied: false,
  busy: false,
  memberPending: {},
  memberFailures: {},
  error: null,
  ...groupHandlers,
})
const narrowText = texts(narrowTree).join('\n')
for (const expected of ['添加技能', '移出', '编辑', '删除', '应用到本会话', '该分组仅属于本会话', '本会话选择 1 个、排除 1 个本地技能。']) {
  assert.ok(narrowText.includes(expected), 'a custom group must offer: ' + expected)
}
console.log('ok  groups view: rows, counts, per-group switches and guarded actions')

const addTree = client.GroupsView({
  data: catalog,
  view: groupsView,
  selectedGroupId: 'g-1',
  query: '',
  onQuery: () => {},
  addMode: true,
  editor: null,
  deleting: null,
  activating: null,
  selectedSkill: null,
  detail: null,
  copied: false,
  busy: false,
  memberPending: {},
  memberFailures: {},
  error: null,
  ...groupHandlers,
})
const addText = texts(addTree).join('\n')
assert.ok(addText.includes('返回成员列表'))
assert.ok(addText.includes('off-skill'), 'the picker lists what is missing from the group')
assert.equal(addText.includes('on-skill'), false, 'a skill already in the group is not offered again')
const addButton = collectByClass(addTree, 'dsm_miniButton').find((node) => node.props.children === '加入')
addButton.props.onClick(clickEvent())
assert.deepEqual(action, { add: 'user-agents::off-skill' })
console.log('ok  groups view: the picker adds catalog skills to the selected group')

// Batch selection includes earlier searches, deduplicates visible results,
// and sends nothing until the explicit add action.
let batchSelection = ['user-agents::from-another-search']
let batchAdded = false
const batchTree = client.GroupsView({
  data: catalog, view: groupsView, selectedGroupId: 'g-1', query: 'off', onQuery: () => {},
  addMode: true, selectedSkill: null, busy: false, ...groupHandlers,
  selectedRefs: batchSelection,
  onToggleCandidate: (ref) => { action = { candidate: ref } },
  onSelectCandidates: (refs) => { batchSelection = refs },
  onAddSelected: () => { batchAdded = true },
})
const batchButtons = collectByClass(batchTree, 'dsm_miniButton')
findByClass(batchTree, 'dsm_skillCheck').props.onChange()
assert.deepEqual(action, { candidate: 'user-agents::off-skill' })
batchButtons.find((node) => node.props.children === '全选结果').props.onClick(clickEvent())
assert.deepEqual(batchSelection, ['user-agents::from-another-search', 'user-agents::off-skill'])
assert.equal(batchAdded, false, 'selection never writes membership by itself')
batchButtons.find((node) => node.props.children === '加入分组 (1)').props.onClick(clickEvent())
assert.equal(batchAdded, true)
batchButtons.find((node) => node.props.children === '清空选择').props.onClick(clickEvent())
assert.deepEqual(batchSelection, [])
assert.equal(collectByClass(addTree, 'dsm_miniButton').find((node) => node.props.children === '加入分组 (0)').props.disabled, true)
const selectedMember = collectByClass(groupsTree, 'dsm_skillRow').find((node) => texts(node).includes('on-skill'))
assert.equal(selectedMember.props['data-on'], true, 'selected member stays highlighted while previewing')
assert.equal(findByClass(groupsTree, 'dsm_body').props['data-preview'], true, 'narrow screens expose selected preview')
console.log('ok  batch picker retains search selections and requires explicit submission')

let searchValue = 'review'
let searchFocused = false
const searchTree = client.SearchField({ query: searchValue, onQuery: (value) => { searchValue = value } })
findByClass(searchTree, 'dsm_searchClear').props.onClick({ currentTarget: { parentElement: { querySelector: () => ({ focus: () => { searchFocused = true } }) } } })
assert.equal(searchValue, '')
assert.equal(searchFocused, true, 'clear returns focus to search')
const escape = Object.assign(clickEvent(), { key: 'Escape' })
findByClass(searchTree, 'dsm_search').props.onKeyDown(escape)
assert.equal(escape.stopped, true, 'Escape clears an active query before closing the dialog')
let submitted = false
const editorTree = client.GroupEditor({ editor: { name: 'Review', description: '' }, onField: () => {}, onSubmit: () => { submitted = true }, onCancel: () => {}, busy: false })
assert.equal(editorTree.type, 'form')
editorTree.props.onSubmit({ preventDefault: () => {} })
assert.equal(submitted, true, 'Enter submits the group editor')
submitted = false
client.GroupEditor({ editor: { name: '  ', description: '' }, onSubmit: () => { submitted = true }, busy: false }).props.onSubmit({ preventDefault: () => {} })
assert.equal(submitted, false, 'blank names cannot be submitted with Enter')
console.log('ok  search clear, staged Escape and keyboard group submission')

/* --------------------------- membership chips ----------------------- */

let membership = null
const chips = client.MembershipChips({
  view: groupsView,
  skill: disabledRow,
  busy: false,
  onToggleMembership: (row, inside) => { membership = { group: row.id, inside } },
})
const chipButtons = collectByClass(chips, 'dsm_chip')
assert.equal(chipButtons.length, 2, 'one locked chip for default, one per custom group')
assert.equal(chipButtons[0].props.disabled, true, 'the default group is not a choice')
assert.equal(chipButtons[1].props['data-on'], undefined, 'off-skill is not in the narrow group')
chipButtons[1].props.onClick(clickEvent())
assert.deepEqual(membership, { group: 'g-1', inside: true }, 'clicking an outside chip adds the skill')

const insideChips = collectByClass(client.MembershipChips({
  view: groupsView,
  skill: enabledRow,
  busy: false,
  onToggleMembership: (row, inside) => { membership = { group: row.id, inside } },
}), 'dsm_chip')
assert.equal(insideChips[1].props['data-on'], true)
insideChips[1].props.onClick(clickEvent())
assert.deepEqual(membership, { group: 'g-1', inside: false }, 'clicking a member chip removes the skill')
console.log('ok  catalog preview moves a skill in and out of groups')

/* ------------------------------ panel ------------------------------- */

resetHooks()
const panelText = texts(client.SkillManagerPanel({ onClose: () => {} })).join('\n')
assert.ok(panelText.includes('技能管理'), 'panel head carries the plugin title')
assert.ok(panelText.includes('正在读取技能…'), 'panel starts in its loading state')
assert.ok(panelText.includes('刷新'))
console.log('ok  panel renders its loading state')

/* Session navigation remounts the panel and removes its subscription on dispose. */
let selectedSession = 'session-a'
let selectionListener
let unsubscribed = false
const panelMount = client.mountPanel(null, { list: {
  getSnapshot: () => ({ current: selectedSession }),
  subscribe: listener => { selectionListener = listener; return () => { unsubscribed = true } },
} })
panelMount.open()
assert.equal(renderedPanel.props.sessionId, 'session-a')
assert.equal(renderedPanel.props.key, 'session-a')
selectedSession = 'session-b'
selectionListener()
assert.equal(renderedPanel.props.sessionId, 'session-b')
assert.equal(renderedPanel.props.key, 'session-b', 'new session cannot reuse previous request state')
selectedSession = undefined
selectionListener()
assert.ok(texts(renderedPanel).join(' ').includes('请先打开一个会话'))
panelMount.dispose()
assert.equal(unsubscribed, true)
assert.equal(renderedPanel, null)
console.log('ok  session selection, keyed remount, no-session UI and subscription cleanup')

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
