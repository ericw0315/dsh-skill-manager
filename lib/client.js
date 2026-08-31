/**
 * dsh-skill-manager — browser half (pre-bundled client plugin).
 *
 * Adds one left-tree entry BETWEEN the shell's New Session button and the
 * Workspace browser, and a panel that previews every local skill grouped by
 * source: machine-wide shared roots (.agents/skills), DSH-only roots
 * (.dsh/skills), configured custom roots, and runtime registrations.
 *
 * dsh's sidebar shell declares no slot at that position (only
 * sidebar.brand.*, sidebar.workspaces, sidebar.settings and
 * sidebar.footer.action), so the row is a self-healing DOM insertion anchored
 * on the shell's own boxes — the same DOM-level extension other community
 * sidebar plugins use. Everything else is ordinary React in a portal root.
 */
window.__ModuleLoader__.load({
  id: 'dsh-skill-manager',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const react = require('react')
    const react_dom_client = require('react-dom/client')
    const h = react.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = react

    /** Host routes, mirrored from lib/index.js ROUTES. */
    const API = {
      list: '/api/skill-manager/list',
      detail: '/api/skill-manager/detail',
    }

    /** Locale namespace owned by this plugin. */
    const NS = 'skill-manager'

    /** Marker attribute making the sidebar row idempotent across mounts. */
    const ENTRY_ATTRIBUTE = 'data-dsh-skill-manager-entry'

    /* -------------------------------------------------------------- *
     * Styles
     * -------------------------------------------------------------- */

    const CSS = [
      '.dsm_entry{box-sizing:border-box;width:100%;height:36px;display:flex;align-items:center;gap:8px;padding:0 10px;margin:2px 0 0;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#5f6672);font:inherit;font-size:13px;white-space:nowrap;cursor:pointer;transition:background .16s ease,color .16s ease}',
      '.dsm_entry:hover{background:var(--dsw-alias-interactive-bg-hover,#0000000d);color:var(--dsw-alias-label-primary,#1c1e26)}',
      '.dsm_entry[data-active=true]{background:var(--dsw-alias-interactive-bg-hover,#0000000d);color:var(--dsw-alias-label-primary,#1c1e26);font-weight:600}',
      '.dsm_entryIcon{flex:none;width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center}',
      '.dsm_entryIcon svg{display:block;width:17px;height:17px}',
      '.dsm_entryLabel{overflow:hidden;text-overflow:ellipsis}',
      '[data-sidebar-collapsed] .dsm_entry{width:36px;height:36px;margin:0 auto;padding:0;justify-content:center;border-radius:10px}',
      '[data-sidebar-collapsed] .dsm_entryLabel{display:none}',
      '.dsm_overlay{position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;background:var(--dsw-alias-bg-mask-2,#080a1073);font-family:system-ui,-apple-system,"Segoe UI",sans-serif}',
      '.dsm_card{box-sizing:border-box;display:flex;flex-direction:column;width:min(1120px,94vw);height:min(78vh,740px);overflow:hidden;border-radius:14px;background:var(--dsw-alias-bg-overlay,#fdfdfd);color:var(--dsw-alias-label-primary,#1c1e26);box-shadow:0 22px 64px #00000045}',
      '.dsm_head{flex:none;display:flex;align-items:center;gap:12px;padding:13px 16px;border-bottom:1px solid var(--dsw-alias-border-l1,#e5e7eb);background:var(--dsw-alias-bg-base,#fff)}',
      '.dsm_headGlyph{flex:none;width:30px;height:30px;display:inline-flex;align-items:center;justify-content:center;border-radius:9px;color:#6d5ae0;background:color-mix(in srgb,#6d5ae0 12%,transparent)}',
      '.dsm_headText{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}',
      '.dsm_title{margin:0;font-size:15px;font-weight:640;line-height:20px}',
      '.dsm_subtitle{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:15px;color:var(--dsw-alias-label-tertiary,#8a8f9c)}',
      '.dsm_headActions{flex:none;display:flex;align-items:center;gap:6px}',
      '.dsm_button{border:1px solid var(--dsw-alias-border-l1,#dfe1e6);border-radius:8px;background:var(--dsw-alias-fill-l1,#f4f5f7);color:var(--dsw-alias-label-primary,#3a3f4b);padding:5px 11px;font:inherit;font-size:12px;cursor:pointer}',
      '.dsm_button:hover{background:var(--dsw-alias-interactive-bg-hover,#e9eaee)}',
      '.dsm_button:disabled{cursor:default;opacity:.55}',
      '.dsm_body{flex:1;min-height:0;display:grid;grid-template-columns:216px 296px minmax(0,1fr);grid-template-areas:"sources list preview"}',
      '@media (max-width:1000px){.dsm_body{grid-template-columns:184px minmax(0,1fr);grid-template-rows:minmax(0,42%) minmax(0,58%);grid-template-areas:"sources list" "sources preview"}}',
      '.dsm_sources{grid-area:sources;min-height:0;overflow:auto;padding:10px 8px;border-right:1px solid var(--dsw-alias-border-l1,#e5e7eb);background:var(--dsw-alias-bg-layer-1,#f8f9fb)}',
      '.dsm_bucket{margin:0 0 12px}',
      '.dsm_bucketTitle{margin:0 6px 1px;font-size:11px;font-weight:660;line-height:16px;color:var(--dsw-alias-label-primary,#2f3542)}',
      '.dsm_bucketHint{margin:0 6px 5px;font-size:9px;line-height:13px;color:var(--dsw-alias-label-tertiary,#a0a5b1)}',
      '.dsm_sourceRow{box-sizing:border-box;width:100%;display:flex;flex-direction:column;gap:1px;padding:6px 8px;margin:0 0 2px;border:1px solid transparent;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}',
      '.dsm_sourceRow:hover{background:var(--dsw-alias-interactive-bg-hover,#0000000a)}',
      '.dsm_sourceRow[data-on=true]{background:var(--dsw-alias-bg-base,#fff);border-color:var(--dsw-alias-border-l2,#d7dae0);box-shadow:0 1px 3px #0f172a14}',
      '.dsm_sourceTop{display:flex;align-items:center;gap:6px}',
      '.dsm_sourceName{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px;font-weight:560;line-height:16px}',
      '.dsm_sourceCount{flex:none;font-size:10px;line-height:14px;color:var(--dsw-alias-label-tertiary,#8a8f9c);font-variant-numeric:tabular-nums}',
      '.dsm_sourcePath{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,Consolas,monospace;font-size:9px;line-height:13px;color:var(--dsw-alias-label-tertiary,#a0a5b1)}',
      '.dsm_sourceNote{font-size:9px;line-height:13px;color:var(--dsw-alias-label-tertiary,#a0a5b1)}',
      '.dsm_list{grid-area:list;min-height:0;display:flex;flex-direction:column;border-right:1px solid var(--dsw-alias-border-l1,#e5e7eb)}',
      '.dsm_search{flex:none;box-sizing:border-box;width:calc(100% - 20px);margin:10px;padding:6px 9px;border:1px solid var(--dsw-alias-border-l1,#dfe1e6);border-radius:8px;background:var(--dsw-alias-fill-l1,#f4f5f7);color:inherit;font:inherit;font-size:12px}',
      '.dsm_listScroll{flex:1;min-height:0;overflow:auto;padding:0 8px 10px}',
      '.dsm_skillRow{box-sizing:border-box;width:100%;display:flex;flex-direction:column;gap:3px;padding:8px 9px;margin:0 0 4px;border:1px solid transparent;border-radius:9px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}',
      '.dsm_skillRow:hover{background:var(--dsw-alias-interactive-bg-hover,#0000000a)}',
      '.dsm_skillRow[data-on=true]{background:var(--dsw-alias-bg-layer-1,#f2f4f8);border-color:var(--dsw-alias-border-l2,#d7dae0)}',
      '.dsm_skillName{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,Consolas,monospace;font-size:12px;font-weight:620;line-height:17px}',
      '.dsm_skillDesc{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-secondary,#6b7280)}',
      '.dsm_badges{display:flex;flex-wrap:wrap;gap:4px}',
      '.dsm_badge{border:1px solid var(--dsw-alias-border-l1,#dde3f8);border-radius:99px;padding:0 6px;font-size:9px;line-height:15px;color:var(--dsw-alias-label-secondary,#4353a3);background:var(--dsw-alias-fill-l1,#eef2ff)}',
      '.dsm_badgeOk{color:#0f7a50;background:#ecfdf5;border-color:#c9f0dd}',
      '.dsm_badgeWarn{color:#b45309;background:#fffbeb;border-color:#fde68a}',
      '.dsm_badgeError{color:#b42318;background:#feeceb;border-color:#fbdcd9}',
      '.dsm_badgeMuted{color:var(--dsw-alias-label-tertiary,#8a8f9c);background:var(--dsw-alias-fill-l1,#f1f2f4);border-color:var(--dsw-alias-border-l1,#e3e5e9)}',
      '.dsm_preview{grid-area:preview;min-height:0;display:flex;flex-direction:column;overflow:hidden}',
      '.dsm_previewHead{flex:none;padding:14px 16px 10px;border-bottom:1px solid var(--dsw-alias-border-l1,#e5e7eb)}',
      '.dsm_previewTitle{display:flex;align-items:center;gap:8px;margin:0 0 6px;font-family:ui-monospace,Consolas,monospace;font-size:14px;font-weight:660;line-height:20px}',
      '.dsm_previewDesc{margin:0 0 8px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-primary,#3a3f4b)}',
      '.dsm_metaRow{display:flex;gap:8px;margin:2px 0;font-size:10.5px;line-height:15px}',
      '.dsm_metaKey{flex:none;width:64px;color:var(--dsw-alias-label-tertiary,#a0a5b1)}',
      '.dsm_metaValue{min-width:0;flex:1;word-break:break-all;color:var(--dsw-alias-label-secondary,#5f6672)}',
      '.dsm_mono{font-family:ui-monospace,Consolas,monospace}',
      '.dsm_previewBody{flex:1;min-height:0;overflow:auto;padding:12px 16px 18px}',
      '.dsm_sectionLabel{margin:0 0 6px;font-size:10px;font-weight:620;line-height:14px;letter-spacing:.02em;color:var(--dsw-alias-label-tertiary,#a0a5b1)}',
      '.dsm_content{margin:0;padding:12px;border:1px solid var(--dsw-alias-border-l1,#e5e7eb);border-radius:10px;background:var(--dsw-alias-bg-layer-1,#f8f9fb);font-family:ui-monospace,Consolas,monospace;font-size:11px;line-height:1.65;white-space:pre-wrap;word-break:break-word}',
      '.dsm_status{padding:18px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary,#6b7280);text-align:center}',
      '.dsm_statusError{color:var(--dsw-alias-state-error-primary,#b42318)}',
      '.dsm_notice{margin:0 0 10px;padding:7px 9px;border-radius:8px;background:var(--dsw-alias-fill-l1,#f4f5f7);font-size:10px;line-height:15px;color:var(--dsw-alias-label-tertiary,#8a8f9c)}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_card,body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_head{background:#2c2c2e;color:#f2f2f7}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_sources,body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_content{background:#1e1e20;border-color:#ffffff14}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_button,body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_search{background:#ffffff14;border-color:#ffffff1f;color:#f2f2f7}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_sourceRow[data-on=true]{background:#3a3a3c;border-color:#ffffff1f}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_skillRow[data-on=true]{background:#3a3a3c;border-color:#ffffff1f}',
    ].join('')

    /**
     * Inject the stylesheet once per page.
     * @returns {void}
     */
    function injectStyle() {
      if (typeof document === 'undefined') return
      const tagId = 'dsh-skill-manager/panel.css'
      if (document.querySelector('style[data-plugin-css=' + JSON.stringify(tagId) + ']') !== null) return
      const tag = document.createElement('style')
      tag.dataset.plugin = 'dsh-skill-manager'
      tag.dataset.pluginCss = tagId
      tag.textContent = CSS
      document.head.appendChild(tag)
    }

    /* -------------------------------------------------------------- *
     * Copy
     * -------------------------------------------------------------- */

    const zh = {
      'entry.label': '技能管理',
      'entry.tooltip': '按来源浏览与预览本机技能',
      'panel.summary': '共 {total} 个技能 · {effective} 个生效',
      'panel.workspace': '工作区 {cwd}',
      'action.refresh': '刷新',
      'action.refreshing': '正在刷新',
      'action.close': '关闭',
      'action.copyPath': '复制路径',
      'action.copied': '已复制',
      'action.retry': '重试',
      'status.loading': '正在读取技能…',
      'status.error': '技能读取失败：{error}',
      'source.all': '全部来源',
      'source.project-dsh': '项目 · .dsh/skills',
      'source.project-agents': '项目 · .agents/skills',
      'source.user-dsh': '用户 · ~/.dsh/skills',
      'source.user-agents': '用户 · ~/.agents/skills',
      'source.custom': '自定义 · {label}',
      'source.registry': '运行时注册',
      'source.missing': '目录不存在',
      'source.unreadable': '目录不可读（{error}）',
      'bucket.dsh': 'DSH 独立技能',
      'bucket.dsh.hint': '只有 DSH 会加载（.dsh/skills）',
      'bucket.shared': '本机公共技能',
      'bucket.shared.hint': '与本机其他 agent 共享（.agents/skills）',
      'bucket.custom': '自定义目录',
      'bucket.custom.hint': '部署额外配置的 skill 根',
      'bucket.builtin': '内置与运行时',
      'bucket.builtin.hint': '由宿主或插件在运行时注册，无本地文件',
      'list.search': '搜索技能…',
      'list.empty': '该来源下没有技能',
      'list.noMatch': '没有匹配「{query}」的技能',
      'badge.effective': '生效',
      'badge.shadowed': '被 {source} 覆盖',
      'badge.modelOff': '模型不可调用',
      'badge.userOff': '仅模型可用',
      'badge.invalid': '无法加载',
      'badge.symlink': '符号链接',
      'badge.flat': '单文件',
      'badge.registry': '运行时',
      'preview.placeholder': '在左侧选择一个技能查看内容',
      'preview.whenToUse': '适用场景',
      'preview.source': '来源',
      'preview.path': '文件',
      'preview.updated': '更新时间',
      'preview.size': '大小',
      'preview.content': 'SKILL.md 内容',
      'preview.loading': '正在读取内容…',
      'preview.error': '内容读取失败：{error}',
      'preview.truncated': '内容较长，预览已截断。',
      'preview.registryOnly': '该技能由运行时注册，本机没有对应文件。',
      'reason.missing-name': '无法加载：frontmatter 缺少 name',
      'reason.name-not-kebab-case': '无法加载：name 不是 kebab-case',
      'reason.missing-description': '无法加载：frontmatter 缺少 description',
      'reason.camel-case-invocation-key': '无法加载：调用开关写成了 camelCase',
      'reason.invalid-disable-model-invocation': '无法加载：disable-model-invocation 不是布尔值',
      'reason.invalid-user-invocable': '无法加载：user-invocable 不是布尔值',
      'reason.too-large': '无法加载：文件过大',
      'reason.unknown': '无法加载（{reason}）',
    }

    const en = {
      'entry.label': 'Skill Management',
      'entry.tooltip': 'Browse and preview local skills by source',
      'panel.summary': '{total} skills · {effective} active',
      'panel.workspace': 'Workspace {cwd}',
      'action.refresh': 'Refresh',
      'action.refreshing': 'Refreshing',
      'action.close': 'Close',
      'action.copyPath': 'Copy path',
      'action.copied': 'Copied',
      'action.retry': 'Retry',
      'status.loading': 'Loading skills…',
      'status.error': 'Could not load skills: {error}',
      'source.all': 'All sources',
      'source.project-dsh': 'Project · .dsh/skills',
      'source.project-agents': 'Project · .agents/skills',
      'source.user-dsh': 'User · ~/.dsh/skills',
      'source.user-agents': 'User · ~/.agents/skills',
      'source.custom': 'Custom · {label}',
      'source.registry': 'Runtime registrations',
      'source.missing': 'Directory not found',
      'source.unreadable': 'Directory unreadable ({error})',
      'bucket.dsh': 'DSH-only skills',
      'bucket.dsh.hint': 'Loaded by DSH alone (.dsh/skills)',
      'bucket.shared': 'Machine-wide shared skills',
      'bucket.shared.hint': 'Shared with other local agents (.agents/skills)',
      'bucket.custom': 'Custom roots',
      'bucket.custom.hint': 'Extra skill roots this deployment configured',
      'bucket.builtin': 'Built-in & runtime',
      'bucket.builtin.hint': 'Registered at runtime by the host or a plugin; no local file',
      'list.search': 'Search skills…',
      'list.empty': 'No skills in this source',
      'list.noMatch': 'No skill matches “{query}”',
      'badge.effective': 'Active',
      'badge.shadowed': 'Shadowed by {source}',
      'badge.modelOff': 'Model-invocation off',
      'badge.userOff': 'Model only',
      'badge.invalid': 'Not loadable',
      'badge.symlink': 'Symlink',
      'badge.flat': 'Single file',
      'badge.registry': 'Runtime',
      'preview.placeholder': 'Pick a skill on the left to preview it',
      'preview.whenToUse': 'When to use',
      'preview.source': 'Source',
      'preview.path': 'File',
      'preview.updated': 'Updated',
      'preview.size': 'Size',
      'preview.content': 'SKILL.md content',
      'preview.loading': 'Loading content…',
      'preview.error': 'Could not load content: {error}',
      'preview.truncated': 'Body truncated for preview.',
      'preview.registryOnly': 'Registered at runtime; there is no local file.',
      'reason.missing-name': 'Not loadable: frontmatter has no name',
      'reason.name-not-kebab-case': 'Not loadable: name is not kebab-case',
      'reason.missing-description': 'Not loadable: frontmatter has no description',
      'reason.camel-case-invocation-key': 'Not loadable: invocation key written in camelCase',
      'reason.invalid-disable-model-invocation': 'Not loadable: disable-model-invocation is not a boolean',
      'reason.invalid-user-invocable': 'Not loadable: user-invocable is not a boolean',
      'reason.too-large': 'Not loadable: file too large',
      'reason.unknown': 'Not loadable ({reason})',
    }

    /** Host translate function, once the locale service is bound. */
    let boundTranslate

    /**
     * Fallback dictionary while the locale service is unavailable.
     * @returns {Record<string, string>} zh for Chinese browsers, else en.
     */
    function fallbackDictionary() {
      const language = typeof navigator === 'undefined' ? 'en' : String(navigator.language ?? 'en')
      return language.toLowerCase().startsWith('zh') ? zh : en
    }

    /**
     * Translate one key with {name} interpolation.
     * @param {string} key - dictionary key.
     * @param {Record<string, unknown>} [values] - interpolation values.
     * @returns {string} the copy.
     */
    function t(key, values) {
      if (boundTranslate !== undefined) {
        try {
          return boundTranslate(key, values)
        } catch { /* fall through to the local dictionary */ }
      }
      let text = fallbackDictionary()[key] ?? key
      if (values !== undefined) {
        for (const [field, value] of Object.entries(values)) text = text.split('{' + field + '}').join(String(value))
      }
      return text
    }

    /* -------------------------------------------------------------- *
     * Pure helpers
     * -------------------------------------------------------------- */

    /** Bucket order shown in the source column. */
    const BUCKET_ORDER = ['shared', 'dsh', 'custom', 'builtin']

    /**
     * Group the host's source rows into origin buckets, dropping origins that
     * have neither skills nor an existing directory.
     * @param {object[]} groups - host group rows.
     * @returns {{ id: string, groups: object[], count: number }[]} the buckets.
     */
    function buildBuckets(groups) {
      const buckets = []
      for (const origin of BUCKET_ORDER) {
        const rows = (groups ?? []).filter((group) => group.origin === origin)
        const visible = rows.filter((group) => group.exists || (group.counts?.total ?? 0) > 0)
        if (visible.length === 0) continue
        buckets.push({
          id: origin,
          groups: visible,
          count: visible.reduce((total, group) => total + (group.counts?.total ?? 0), 0),
        })
      }
      return buckets
    }

    /**
     * Human label for one source row.
     * @param {object} group - host group row.
     * @returns {string} the label.
     */
    function sourceLabel(group) {
      if (group.kind === 'custom') return t('source.custom', { label: group.label ?? group.root ?? '' })
      const key = 'source.' + group.kind
      const label = t(key)
      return label === key ? (group.label ?? group.id) : label
    }

    /**
     * Skills of the selected source (or every source), narrowed by the query.
     * @param {object} data - catalog payload.
     * @param {string} sourceId - selected source id, or 'all'.
     * @param {string} query - search text.
     * @returns {object[]} the visible skills.
     */
    function visibleSkills(data, sourceId, query) {
      const groups = (data?.groups ?? []).filter((group) => sourceId === 'all' || group.id === sourceId)
      const skills = groups.flatMap((group) => group.skills ?? [])
      const needle = query.trim().toLowerCase()
      const filtered = needle === ''
        ? skills
        : skills.filter((skill) => (skill.name + ' ' + (skill.description ?? '')).toLowerCase().includes(needle))
      return filtered.slice().sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source))
    }

    /**
     * Badges describing one skill row.
     * @param {object} skill - skill row.
     * @returns {{ text: string, tone: string }[]} the badges.
     */
    function skillBadges(skill) {
      const badges = []
      if (!skill.valid) badges.push({ text: t('badge.invalid'), tone: 'error' })
      else if (skill.shadowedBy !== null && skill.shadowedBy !== undefined) {
        badges.push({ text: t('badge.shadowed', { source: skill.shadowedBy }), tone: 'warn' })
      } else if (skill.effective) badges.push({ text: t('badge.effective'), tone: 'ok' })
      if (skill.valid && !skill.modelInvocable) badges.push({ text: t('badge.modelOff'), tone: 'warn' })
      if (skill.valid && skill.modelInvocable && !skill.userInvocable) badges.push({ text: t('badge.userOff'), tone: 'muted' })
      if (skill.format === 'flat') badges.push({ text: t('badge.flat'), tone: 'muted' })
      if (skill.format === 'registry') badges.push({ text: t('badge.registry'), tone: 'muted' })
      if (skill.symlink) badges.push({ text: t('badge.symlink'), tone: 'muted' })
      return badges
    }

    /**
     * Readable text for an invalid skill's reason code.
     * @param {string | null} reason - host reason code.
     * @returns {string} the explanation.
     */
    function reasonText(reason) {
      if (typeof reason !== 'string' || reason === '') return ''
      const key = 'reason.' + reason
      const text = t(key)
      return text === key ? t('reason.unknown', { reason }) : text
    }

    /**
     * Byte size for the meta row.
     * @param {number | null} bytes - file size.
     * @returns {string} the formatted size.
     */
    function formatBytes(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '—'
      if (bytes < 1024) return bytes + ' B'
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
      return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
    }

    /**
     * Timestamp for the meta row.
     * @param {number | null} time - epoch milliseconds.
     * @returns {string} the formatted time.
     */
    function formatTime(time) {
      if (typeof time !== 'number' || !Number.isFinite(time)) return '—'
      try {
        return new Date(time).toLocaleString()
      } catch {
        return String(time)
      }
    }

    /* -------------------------------------------------------------- *
     * Icons
     * -------------------------------------------------------------- */

    /** The sidebar row glyph, as markup for the detached DOM button. */
    const ENTRY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
      + '<path d="M12 3.2l1.85 4.35L18.2 9.4l-4.35 1.85L12 15.6l-1.85-4.35L5.8 9.4l4.35-1.85z"/>'
      + '<path d="M17.8 15.1l.85 2 2 .85-2 .85-.85 2-.85-2-2-.85 2-.85z"/></svg>'

    /**
     * The same glyph as a React element.
     * @param {number} size - square edge in pixels.
     * @returns {object} the svg element.
     */
    function SparkGlyph(size) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
      h('path', { key: 'a', d: 'M12 3.2l1.85 4.35L18.2 9.4l-4.35 1.85L12 15.6l-1.85-4.35L5.8 9.4l4.35-1.85z' }),
      h('path', { key: 'b', d: 'M17.8 15.1l.85 2 2 .85-2 .85-.85 2-.85-2-2-.85 2-.85z' }))
    }

    /* -------------------------------------------------------------- *
     * Presentation
     * -------------------------------------------------------------- */

    /**
     * One badge.
     * @param {{ text: string, tone: string, index: number }} props - badge props.
     * @returns {object} the element.
     */
    function Badge({ text, tone, index }) {
      const toneClass = tone === 'ok' ? ' dsm_badgeOk'
        : tone === 'warn' ? ' dsm_badgeWarn'
        : tone === 'error' ? ' dsm_badgeError'
        : ' dsm_badgeMuted'
      return h('span', { key: 'badge-' + index, className: 'dsm_badge' + toneClass }, text)
    }

    /**
     * The source column: origin buckets over the host's root rows.
     * @param {{ data: object, selected: string, onSelect: Function }} props - props.
     * @returns {object} the element.
     */
    function SourceColumn({ data, selected, onSelect }) {
      const buckets = buildBuckets(data?.groups)
      const total = data?.totals?.skills ?? 0
      return h('div', { className: 'dsm_sources' },
        h('button', {
          key: 'all',
          type: 'button',
          className: 'dsm_sourceRow',
          'data-on': selected === 'all',
          onClick: () => onSelect('all'),
        }, h('span', { className: 'dsm_sourceTop' },
          h('span', { className: 'dsm_sourceName' }, t('source.all')),
          h('span', { className: 'dsm_sourceCount' }, String(total)))),
        buckets.map((bucket) => h('div', { key: bucket.id, className: 'dsm_bucket' },
          h('p', { className: 'dsm_bucketTitle' }, t('bucket.' + bucket.id) + ' (' + bucket.count + ')'),
          h('p', { className: 'dsm_bucketHint' }, t('bucket.' + bucket.id + '.hint')),
          bucket.groups.map((group) => h('button', {
            key: group.id,
            type: 'button',
            className: 'dsm_sourceRow',
            'data-on': selected === group.id,
            title: group.root ?? undefined,
            onClick: () => onSelect(group.id),
          },
          h('span', { className: 'dsm_sourceTop' },
            h('span', { className: 'dsm_sourceName' }, sourceLabel(group)),
            h('span', { className: 'dsm_sourceCount' }, String(group.counts?.total ?? 0))),
          group.root === null ? null : h('span', { className: 'dsm_sourcePath' }, group.root),
          group.readable === false
            ? h('span', { className: 'dsm_sourceNote' }, t('source.unreadable', { error: group.error ?? '' }))
            : group.exists === false ? h('span', { className: 'dsm_sourceNote' }, t('source.missing')) : null)))))
    }

    /**
     * The skill list column.
     * @param {{ skills: object[], query: string, onQuery: Function, selectedId: string | null, onSelect: Function }} props - props.
     * @returns {object} the element.
     */
    function SkillListColumn({ skills, query, onQuery, selectedId, onSelect }) {
      return h('div', { className: 'dsm_list' },
        h('input', {
          key: 'search',
          className: 'dsm_search',
          type: 'search',
          value: query,
          placeholder: t('list.search'),
          'aria-label': t('list.search'),
          onChange: (event) => onQuery(event.target.value),
        }),
        h('div', { key: 'scroll', className: 'dsm_listScroll' },
          skills.length === 0
            ? h('p', { className: 'dsm_status' }, query.trim() === '' ? t('list.empty') : t('list.noMatch', { query }))
            : skills.map((skill) => h('button', {
              key: skill.id,
              type: 'button',
              className: 'dsm_skillRow',
              'data-on': selectedId === skill.id,
              onClick: () => onSelect(skill),
            },
            h('span', { className: 'dsm_skillName' }, skill.name),
            h('span', { className: 'dsm_badges' }, skillBadges(skill).map((badge, index) => Badge({ ...badge, index }))),
            h('span', { className: 'dsm_skillDesc' }, skill.valid ? (skill.description || '—') : reasonText(skill.reason))))))
    }

    /**
     * The preview column for the selected skill.
     * @param {{ skill: object | null, detail: object | null, group: object | null, onCopyPath: Function, copied: boolean }} props - props.
     * @returns {object} the element.
     */
    function PreviewColumn({ skill, detail, group, onCopyPath, copied }) {
      if (skill === null || skill === undefined) {
        return h('div', { className: 'dsm_preview' }, h('p', { className: 'dsm_status' }, t('preview.placeholder')))
      }
      const meta = []
      meta.push(h('div', { key: 'source', className: 'dsm_metaRow' },
        h('span', { className: 'dsm_metaKey' }, t('preview.source')),
        h('span', { className: 'dsm_metaValue' }, group === null || group === undefined ? skill.source : sourceLabel(group))))
      if (typeof skill.path === 'string') {
        meta.push(h('div', { key: 'path', className: 'dsm_metaRow' },
          h('span', { className: 'dsm_metaKey' }, t('preview.path')),
          h('span', { className: 'dsm_metaValue dsm_mono' }, skill.path),
          h('button', { type: 'button', className: 'dsm_button', onClick: onCopyPath }, copied ? t('action.copied') : t('action.copyPath'))))
        meta.push(h('div', { key: 'meta', className: 'dsm_metaRow' },
          h('span', { className: 'dsm_metaKey' }, t('preview.updated')),
          h('span', { className: 'dsm_metaValue' }, formatTime(skill.updatedAt) + ' · ' + t('preview.size') + ' ' + formatBytes(skill.bytes))))
      }
      const body = skill.format === 'registry'
        ? h('p', { className: 'dsm_notice' }, t('preview.registryOnly'))
        : detail === null || detail === undefined || detail.status === 'loading'
          ? h('p', { className: 'dsm_status' }, t('preview.loading'))
          : detail.status === 'error'
            ? h('p', { className: 'dsm_status dsm_statusError' }, t('preview.error', { error: detail.error }))
            : h('div', null,
              detail.truncated ? h('p', { key: 'trunc', className: 'dsm_notice' }, t('preview.truncated')) : null,
              h('p', { key: 'label', className: 'dsm_sectionLabel' }, t('preview.content')),
              h('pre', { key: 'content', className: 'dsm_content' }, detail.content))
      return h('div', { className: 'dsm_preview' },
        h('div', { key: 'head', className: 'dsm_previewHead' },
          h('h3', { className: 'dsm_previewTitle' }, skill.name,
            h('span', { className: 'dsm_badges' }, skillBadges(skill).map((badge, index) => Badge({ ...badge, index })))),
          skill.valid
            ? (skill.description === '' ? null : h('p', { className: 'dsm_previewDesc' }, skill.description))
            : h('p', { className: 'dsm_notice' }, reasonText(skill.reason)),
          skill.whenToUse
            ? h('div', { className: 'dsm_metaRow' },
              h('span', { className: 'dsm_metaKey' }, t('preview.whenToUse')),
              h('span', { className: 'dsm_metaValue' }, skill.whenToUse))
            : null,
          meta),
        h('div', { key: 'body', className: 'dsm_previewBody' }, body))
    }

    /**
     * The whole catalog view: source buckets, skill list, preview. Pure — every
     * piece of state is owned by SkillManagerPanel.
     * @param {object} props - view props.
     * @returns {object} the element.
     */
    function CatalogView(props) {
      const { data, selectedSource, onSelectSource, query, onQuery, selectedSkill, onSelectSkill, detail, onCopyPath, copied } = props
      const skills = visibleSkills(data, selectedSource, query)
      const group = selectedSkill === null || selectedSkill === undefined
        ? null
        : (data?.groups ?? []).find((row) => row.id === selectedSkill.source) ?? null
      return h('div', { className: 'dsm_body' },
        SourceColumn({ data, selected: selectedSource, onSelect: onSelectSource }),
        SkillListColumn({
          skills,
          query,
          onQuery,
          selectedId: selectedSkill?.id ?? null,
          onSelect: onSelectSkill,
        }),
        PreviewColumn({ skill: selectedSkill ?? null, detail, group, onCopyPath, copied }))
    }

    /* -------------------------------------------------------------- *
     * Panel
     * -------------------------------------------------------------- */

    /**
     * Fetch JSON from one of this plugin's routes.
     * @param {string} url - request url.
     * @returns {Promise<object>} the parsed payload.
     */
    async function requestJson(url) {
      const response = await fetch(url, { headers: { accept: 'application/json' } })
      let payload = null
      try {
        payload = await response.json()
      } catch { /* keep payload null and report the status */ }
      if (!response.ok || payload?.ok !== true) {
        throw new Error(String(payload?.error ?? response.status))
      }
      return payload
    }

    /**
     * The panel: owns catalog/detail fetching and selection state.
     * @param {{ onClose: Function }} props - props.
     * @returns {object} the element.
     */
    function SkillManagerPanel({ onClose }) {
      const [state, setState] = useState({ status: 'loading', data: null, error: null })
      const [selectedSource, setSelectedSource] = useState('all')
      const [query, setQuery] = useState('')
      const [selectedSkill, setSelectedSkill] = useState(null)
      const [details, setDetails] = useState({})
      const [copied, setCopied] = useState(false)
      const alive = useRef(true)

      useEffect(() => () => { alive.current = false }, [])

      const load = useCallback(async () => {
        setState((current) => ({ status: 'loading', data: current.data, error: null }))
        try {
          const payload = await requestJson(API.list)
          if (!alive.current) return
          setState({ status: 'ready', data: payload, error: null })
        } catch (error) {
          if (!alive.current) return
          setState({ status: 'error', data: null, error: String(error?.message ?? error) })
        }
      }, [])

      useEffect(() => { load() }, [load])

      useEffect(() => {
        const onKeyDown = (event) => { if (event.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKeyDown)
        return () => { window.removeEventListener('keydown', onKeyDown) }
      }, [onClose])

      const pickSkill = useCallback((skill) => {
        setSelectedSkill(skill)
        setCopied(false)
        if (skill.format === 'registry' || typeof skill.path !== 'string') return
        const key = skill.source + ':' + skill.name
        setDetails((current) => (current[key]?.status === 'ready' ? current : { ...current, [key]: { status: 'loading' } }))
        if (details[key]?.status === 'ready') return
        requestJson(API.detail + '?source=' + encodeURIComponent(skill.source) + '&name=' + encodeURIComponent(skill.name))
          .then((payload) => {
            if (!alive.current) return
            setDetails((current) => ({ ...current, [key]: { status: 'ready', content: payload.content ?? '', truncated: payload.truncated === true } }))
          })
          .catch((error) => {
            if (!alive.current) return
            setDetails((current) => ({ ...current, [key]: { status: 'error', error: String(error?.message ?? error) } }))
          })
      }, [details])

      const copyPath = useCallback(() => {
        const path = selectedSkill?.path
        if (typeof path !== 'string') return
        try {
          navigator.clipboard?.writeText(path)
          setCopied(true)
        } catch { /* clipboard denied: the path stays selectable in the pane */ }
      }, [selectedSkill])

      const totals = state.data?.totals
      const subtitle = useMemo(() => {
        if (state.data === null) return ''
        return t('panel.summary', { total: totals?.skills ?? 0, effective: totals?.effective ?? 0 })
          + ' · ' + t('panel.workspace', { cwd: state.data.cwd ?? '' })
      }, [state.data, totals])

      const detailKey = selectedSkill === null ? null : selectedSkill.source + ':' + selectedSkill.name

      return h('div', {
        className: 'dsm_overlay',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('entry.label'),
        onMouseDown: (event) => { if (event.target === event.currentTarget) onClose() },
      }, h('div', { className: 'dsm_card' },
        h('div', { key: 'head', className: 'dsm_head' },
          h('span', { className: 'dsm_headGlyph' }, SparkGlyph(17)),
          h('span', { className: 'dsm_headText' },
            h('h2', { className: 'dsm_title' }, t('entry.label')),
            h('span', { className: 'dsm_subtitle' }, subtitle)),
          h('span', { className: 'dsm_headActions' },
            h('button', {
              type: 'button',
              className: 'dsm_button',
              disabled: state.status === 'loading',
              onClick: () => { load() },
            }, state.status === 'loading' ? t('action.refreshing') : t('action.refresh')),
            h('button', { type: 'button', className: 'dsm_button', onClick: () => onClose() }, t('action.close')))),
        state.status === 'error'
          ? h('div', { key: 'error', className: 'dsm_status dsm_statusError' },
            t('status.error', { error: state.error }),
            ' ',
            h('button', { type: 'button', className: 'dsm_button', onClick: () => { load() } }, t('action.retry')))
          : state.data === null
            ? h('div', { key: 'loading', className: 'dsm_status' }, t('status.loading'))
            : CatalogView({
              data: state.data,
              selectedSource,
              onSelectSource: (id) => { setSelectedSource(id); setQuery('') },
              query,
              onQuery: setQuery,
              selectedSkill,
              onSelectSkill: pickSkill,
              detail: detailKey === null ? null : details[detailKey] ?? null,
              onCopyPath: copyPath,
              copied,
            })))
    }

    /**
     * Mount the panel into its own React root, opened on demand.
     * @param {object} locale - the client locale service (optional).
     * @returns {{ toggle: Function, open: Function, close: Function, isOpen: Function, subscribe: Function, dispose: Function }} the controller.
     */
    function mountPanel(locale) {
      let root
      let container
      const listeners = new Set()
      const notify = () => { for (const listener of listeners) listener() }
      const render = () => {
        root?.render(h(SkillManagerPanel, { onClose: close }))
      }
      const close = () => {
        if (root === undefined) return
        root.unmount()
        root = undefined
        container?.remove()
        container = undefined
        notify()
      }
      const open = () => {
        if (root !== undefined) return
        container = document.createElement('div')
        container.setAttribute('data-dsh-plugin', 'dsh-skill-manager')
        container.setAttribute('data-dsh-part', 'skill-panel')
        document.body.appendChild(container)
        root = react_dom_client.createRoot(container)
        render()
        notify()
      }
      let unsubscribeLocale
      try {
        unsubscribeLocale = locale?.subscribe?.(() => { if (root !== undefined) render() })
      } catch { /* a locale service without subscribe just keeps the current copy */ }
      return {
        toggle: () => { if (root === undefined) open(); else close() },
        open,
        close,
        isOpen: () => root !== undefined,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        dispose: () => {
          close()
          listeners.clear()
          unsubscribeLocale?.()
        },
      }
    }

    /* -------------------------------------------------------------- *
     * Sidebar row (DOM insertion)
     * -------------------------------------------------------------- */

    /**
     * Whether an element's class list mentions one CSS-module base name.
     * @param {object} element - DOM element (or a test double).
     * @param {string} part - base name, e.g. 'regionArea'.
     * @returns {boolean} true on a match.
     */
    function hasClassPart(element, part) {
      const value = element?.className
      return typeof value === 'string' && value.includes(part)
    }

    /**
     * Whether an element or any descendant mentions one CSS-module base name.
     * @param {object} element - DOM element (or a test double).
     * @param {string} part - base name.
     * @returns {boolean} true on a match.
     */
    function containsClassPart(element, part) {
      if (hasClassPart(element, part)) return true
      for (const child of Array.from(element?.children ?? [])) {
        if (containsClassPart(child, part)) return true
      }
      return false
    }

    /**
     * The element our row must be inserted BEFORE so it lands between New
     * Session and the workspace browser: the browser region, else the foot,
     * else the sibling after the New Session control. Null means append.
     * @param {object} root - the sidebar shell root (or a test double).
     * @returns {object | null} the anchor.
     */
    function sidebarInsertionAnchor(root) {
      const children = Array.from(root?.children ?? []).filter((child) => !hasClassPart(child, 'dsm_entry'))
      const region = children.find((child) => hasClassPart(child, 'regionArea'))
      if (region !== undefined) return region
      const foot = children.find((child) => hasClassPart(child, 'footArea'))
      if (foot !== undefined) return foot
      const newSessionIndex = children.findIndex((child) => containsClassPart(child, 'newSession'))
      if (newSessionIndex !== -1) return children[newSessionIndex + 1] ?? null
      return null
    }

    /**
     * The sidebar shell root, or undefined before the shell renders.
     * @returns {object | undefined} the root element.
     */
    function sidebarShellRoot() {
      if (typeof document === 'undefined') return undefined
      const column = document.querySelector('[class*="sidebarCol"]')
      if (column === null) return undefined
      const logoRow = column.querySelector('[class*="logoRow"]')
      return logoRow?.parentElement ?? column.firstElementChild ?? undefined
    }

    /**
     * Build the detached row button.
     * @param {Function} onToggle - click handler.
     * @returns {{ entry: object, applyLabel: Function }} the button and its copy updater.
     */
    function createEntryElement(onToggle) {
      const entry = document.createElement('button')
      entry.type = 'button'
      entry.className = 'dsm_entry'
      entry.setAttribute(ENTRY_ATTRIBUTE, '')
      entry.setAttribute('data-dsh-plugin', 'dsh-skill-manager')
      entry.setAttribute('data-dsh-part', 'sidebar-entry')
      const icon = document.createElement('span')
      icon.className = 'dsm_entryIcon'
      icon.innerHTML = ENTRY_ICON
      const label = document.createElement('span')
      label.className = 'dsm_entryLabel'
      entry.append(icon, label)
      const applyLabel = () => {
        label.textContent = t('entry.label')
        entry.setAttribute('aria-label', t('entry.label'))
        entry.title = t('entry.tooltip')
      }
      applyLabel()
      entry.addEventListener('click', onToggle)
      return { entry, applyLabel }
    }

    /**
     * Insert the row between New Session and the workspace browser, and keep it
     * there across the shell's re-renders and fold transitions.
     * @param {{ onToggle: Function, panel?: object, locale?: object }} options - wiring.
     * @returns {Function} disposer.
     */
    function mountSidebarEntry({ onToggle, panel, locale }) {
      if (typeof document === 'undefined') return () => {}
      if (document.querySelector('[' + ENTRY_ATTRIBUTE + ']') !== null) return () => {}
      const { entry, applyLabel } = createEntryElement(onToggle)
      let root
      const place = () => {
        const current = sidebarShellRoot()
        if (current === undefined) return false
        if (root !== current) {
          rootObserver.disconnect()
          root = current
          rootObserver.observe(root, { childList: true })
        }
        if (entry.parentElement !== root) root.insertBefore(entry, sidebarInsertionAnchor(root))
        return true
      }
      const rootObserver = new MutationObserver(() => { place() })
      const bodyObserver = new MutationObserver(() => {
        if (root === undefined || !root.isConnected || !root.contains(entry)) place()
      })
      bodyObserver.observe(document.body, { childList: true, subtree: true })
      place()

      const unsubscribeLocale = (() => {
        try {
          return locale?.subscribe?.(applyLabel)
        } catch {
          return undefined
        }
      })()
      const unsubscribePanel = panel?.subscribe?.(() => {
        if (panel.isOpen()) entry.dataset.active = 'true'
        else delete entry.dataset.active
      })
      return () => {
        bodyObserver.disconnect()
        rootObserver.disconnect()
        unsubscribeLocale?.()
        unsubscribePanel?.()
        entry.remove()
      }
    }

    /* -------------------------------------------------------------- *
     * Plugin body
     * -------------------------------------------------------------- */

    /** Client services this plugin waits for. */
    const inject = ['slots', 'locale']

    /**
     * Register copy, the sidebar row, and the panel.
     * @param {object} ctx - client root context.
     * @returns {void}
     */
    function apply(ctx) {
      injectStyle()
      ctx.effect(() => {
        try {
          return ctx.locale.register(NS, { zh, en })
        } catch {
          return () => {}
        }
      }, 'skill-manager: dictionaries')
      try {
        boundTranslate = ctx.locale.bind(NS)
      } catch { /* the local dictionary stays in charge */ }

      const panel = mountPanel(ctx.locale)
      const disposers = [() => { panel.dispose() }]
      try {
        disposers.push(mountSidebarEntry({ onToggle: () => { panel.toggle() }, panel, locale: ctx.locale }))
      } catch (error) {
        console.warn('[dsh-skill-manager] sidebar entry mount failed:', error)
      }
      ctx.effect(() => () => { for (const dispose of disposers.splice(0)) dispose() }, 'skill-manager: ui mounts')
    }

    exports.apply = apply
    exports.inject = inject
    exports.API = API
    exports.zh = zh
    exports.en = en
    exports.buildBuckets = buildBuckets
    exports.visibleSkills = visibleSkills
    exports.skillBadges = skillBadges
    exports.sidebarInsertionAnchor = sidebarInsertionAnchor
    exports.formatBytes = formatBytes
    exports.CatalogView = CatalogView
    exports.SkillManagerPanel = SkillManagerPanel
    return module.exports
  },
})
