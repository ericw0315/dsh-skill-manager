/** Read a bounded skill bundle without executing its scripts or following links. */
import { constants } from 'node:fs'
import { lstat, open, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, resolve } from 'node:path'

const MAX_FILES = 256
const MAX_BYTES = 16 * 1024 * 1024
const MAX_FILE_BYTES = 4 * 1024 * 1024
const SKIP = new Set(['.git', 'node_modules', '.DS_Store', '__pycache__'])

function fail(message) { throw new Error(message) }

function addFile(files, path, content, mode = 0o644) {
  if (files.length >= MAX_FILES || content.length > MAX_FILE_BYTES
    || files.reduce((sum, file) => sum + file.content.length, 0) + content.length > MAX_BYTES) fail('bundle-too-large')
  files.push({ path, content, mode })
}

/** Open regular files only; cap reads even if a source grows after stat. */
export async function readRegularFile(path, limit = MAX_FILE_BYTES) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await handle.stat()
    if (!info.isFile()) fail('unsupported-source-entry')
    if (info.size > limit) fail('bundle-too-large')
    const buffer = Buffer.alloc(limit + 1)
    let bytes = 0
    while (bytes < buffer.length) {
      const read = await handle.read(buffer, bytes, buffer.length - bytes, null)
      if (!read.bytesRead) break
      bytes += read.bytesRead
    }
    if (bytes > limit) fail('bundle-too-large')
    return { content: Buffer.from(buffer.subarray(0, bytes)), mode: info.mode & 0o111 ? 0o755 : 0o644 }
  } finally { await handle.close() }
}

async function readLocal(source, home) {
  const path = source.startsWith('~/') ? join(home, source.slice(2)) : source
  if (!isAbsolute(path)) fail('absolute-source-required')
  const files = []
  const info = await lstat(path)
  if (info.isSymbolicLink()) fail('source-symlink')
  if (info.isFile()) {
    if (!path.toLowerCase().endsWith('.md')) fail('skill-markdown-required')
    const file = await readRegularFile(path)
    addFile(files, 'SKILL.md', file.content, file.mode)
    return files
  }
  if (!info.isDirectory()) fail('unsupported-source-entry')
  let entries = 0
  async function walk(directory, prefix = '', depth = 0) {
    if (depth > 12) fail('bundle-too-large')
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (++entries > 2048) fail('bundle-too-large')
      if (SKIP.has(entry.name)) continue
      const relative = prefix + entry.name
      if (entry.isSymbolicLink()) fail('source-symlink')
      if (entry.isDirectory()) await walk(join(directory, entry.name), relative + '/', depth + 1)
      else if (entry.isFile()) {
        const file = await readRegularFile(join(directory, entry.name))
        addFile(files, relative, file.content, file.mode)
      } else fail('unsupported-source-entry')
    }
  }
  // Check this first so a repository root is not copied accidentally.
  await readRegularFile(join(path, 'SKILL.md'), 1024 * 1024)
  await walk(resolve(path))
  return files
}

/** Repository URLs and GitHub folder/file URLs. Slash refs use the separate ref input. */
export function githubSource(source, { directory = '', ref = '' } = {}) {
  if (typeof directory !== 'string' || directory.length > 2048) fail('invalid-skill-directory')
  if (typeof ref !== 'string') fail('invalid-github-ref')
  let url
  try { url = new URL(source) } catch { fail('invalid-github-url') }
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.port || url.username || url.password
    || url.search || url.hash) fail('invalid-github-url')
  const parts = url.pathname.replace(/\/$/, '').slice(1).split('/').map(part => decodeURIComponent(part))
  const [owner, repoPart, kind, urlRef, ...rest] = parts
  const repo = repoPart?.replace(/\.git$/, '')
  if (!/^[\w-]+$/.test(owner ?? '') || !/^[\w.-]+$/.test(repo ?? '') || repo === '.' || repo === '..') fail('invalid-github-url')
  if (kind && !['tree', 'blob'].includes(kind)) fail('invalid-github-url')
  if (kind && !urlRef) fail('invalid-github-url')
  if (kind === 'blob' && rest.pop() !== 'SKILL.md') fail('invalid-github-url')
  const folder = (directory.trim() || rest.join('/')).replace(/\/$/, '')
  if (folder && folder.split('/').some(part => !part || part === '.' || part === '..' || /[\\\x00-\x1f]/.test(part))) fail('invalid-skill-directory')
  const revision = ref.trim() || urlRef || 'HEAD'
  if (revision.length > 200 || /[\x00-\x20\\?#]/.test(revision)) fail('invalid-github-ref')
  return { owner, repo, directory: folder, ref: revision }
}

async function fetchBytes(url, limit, signal, fetcher) {
  const response = await fetcher(url, { redirect: 'error', signal, headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'dsh-skill-manager' } })
  if (!response.ok) {
    if (response.status === 404) fail('github-not-found')
    if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) fail('github-rate-limit')
    fail('github-download-failed')
  }
  if (Number(response.headers.get('content-length')) > limit) { await response.body?.cancel(); fail('bundle-too-large') }
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > limit) fail('bundle-too-large')
      chunks.push(Buffer.from(value))
    }
    return Buffer.concat(chunks)
  } finally { await reader.cancel() }
}

async function readGithub(source, options, fetcher) {
  const parsed = githubSource(source, options)
  const { owner, repo, ref } = parsed
  let { directory } = parsed
  const api = `https://api.github.com/repos/${owner}/${repo}`
  const signal = AbortSignal.timeout(90_000)
  const getJson = async url => JSON.parse((await fetchBytes(url, 6 * 1024 * 1024, signal, fetcher)).toString('utf8'))
  const commit = await getJson(api + '/commits/' + encodeURIComponent(ref))
  if (!/^[a-f0-9]{40}$/.test(commit.sha)) fail('github-download-failed')
  // Pin every resource to the same commit, even when the branch moves mid-install.
  const tree = await getJson(api + '/git/trees/' + commit.sha + '?recursive=1')
  if (tree.truncated || !Array.isArray(tree.tree)) fail('github-tree-too-large')
  const skills = tree.tree.filter(entry => entry.type === 'blob' && basename(entry.path) === 'SKILL.md')
  if (!directory && !skills.some(entry => entry.path === 'SKILL.md') && skills.length === 1) directory = skills[0].path.slice(0, -9).replace(/\/$/, '')
  const prefix = directory ? directory + '/' : ''
  if (!skills.some(entry => entry.path === prefix + 'SKILL.md')) fail('skill-directory-required')
  const files = []
  const selected = tree.tree.filter(entry => entry.path.startsWith(prefix) && entry.type !== 'tree')
    .map(entry => ({ ...entry, relative: entry.path.slice(prefix.length) }))
    .filter(entry => !entry.relative.split('/').some(part => SKIP.has(part)))
  if (selected.length > MAX_FILES || selected.reduce((sum, entry) => sum + (entry.size ?? 0), 0) > MAX_BYTES) fail('bundle-too-large')
  for (const entry of selected) {
    if (!entry.relative || entry.relative.split('/').some(part => !part || part === '.' || part === '..' || /[\\\x00-\x1f]/.test(part))) fail('invalid-skill-directory')
    if (entry.type !== 'blob' || !['100644', '100755'].includes(entry.mode)) fail('source-symlink')
    if (entry.size > MAX_FILE_BYTES) fail('bundle-too-large')
    const url = `https://raw.githubusercontent.com/${owner}/${repo}/${commit.sha}/` + entry.path.split('/').map(encodeURIComponent).join('/')
    const content = await fetchBytes(url, MAX_FILE_BYTES, signal, fetcher)
    addFile(files, entry.relative, content, entry.mode === '100755' ? 0o755 : 0o644)
  }
  return files
}

/** Read one skill directory (including assets), or a standalone Markdown skill. */
export async function readSkillImport(request, { home = homedir(), fetcher = globalThis.fetch } = {}) {
  if (typeof request.source !== 'string' || !request.source.trim() || request.source.length > 4096) fail('install-source-required')
  const source = request.source.trim()
  if (request.kind === 'github') {
    try { return await readGithub(source, request, fetcher) } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') fail('github-timeout')
      if (error instanceof TypeError && error.message === 'fetch failed') fail('github-download-failed')
      throw error
    }
  }
  if (request.kind !== 'local') fail('invalid-install-kind')
  return readLocal(source, home)
}
