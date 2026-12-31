/** Skill catalog page: a left-sidebar entry opening a standalone main-area panel. */
window.__ModuleLoader__.load({
  id: 'dsh-skills-mcp',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const react = require('react')
    const h = react.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = react

    /** The host's Markdown renderer; SKILL.md falls back to plain source without it. */
    const MarkdownText = (() => {
      try { return require('@deepseek-ai/dsh-client-ui-primitives')?.MarkdownText } catch { return undefined }
    })()

    /** Host routes, mirrored from lib/index.js ROUTES. */
    const API = {
      list: '/api/skills-mcp/list',
      detail: '/api/skills-mcp/detail',
      create: '/api/skills-mcp/create',
      install: '/api/skills-mcp/install',
      delete: '/api/skills-mcp/delete',
      mcpList: '/api/skills-mcp/mcp/list',
      mcpMutate: '/api/skills-mcp/mcp/mutate',
      mcpDiscover: '/api/skills-mcp/mcp/discover',
      discover: '/api/skills-mcp/discover',
      import: '/api/skills-mcp/import',
    }

    /** Source-column id of the MCP servers entry. */
    const MCP_SOURCE = ':mcp'

    /** Locale namespace owned by this plugin. */
    const NS = 'skills-mcp'

    /** Key of the main-area panel and id of its left-sidebar entry. */
    const PANEL_ID = 'dsh-skills-mcp'

    /** Sidebar order: right after the context-insight entry (20). */
    const PANEL_ORDER = 25


    /* -------------------------------------------------------------- *
     * Styles
     * -------------------------------------------------------------- */

    const CSS = [
      /* Tokens: DSH's own neutral palette, so themes and skins apply unchanged.
         The page paints one canvas layer and one workspace panel. */
      '.dsm_page{--dsm-ink:var(--dsw-alias-label-primary,#0f1115);--dsm-muted:var(--dsw-alias-label-secondary,#52555c);--dsm-faint:var(--dsw-alias-label-tertiary,#81858c);--dsm-line:var(--dsw-alias-border-l2,rgba(0,0,0,.1));--dsm-control:var(--dsw-alias-border-l4,rgba(0,0,0,.16));--dsm-panel:var(--dsw-alias-bg-layer-1,#fff);--dsm-canvas:var(--dsw-alias-bg-base,#fff);--dsm-hover:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));--dsm-selected:var(--dsw-alias-interactive-bg-active,rgba(38,49,72,.1));--dsm-accent:var(--dsw-alias-button-primary-fill,#0f1115);--dsm-accent-hover:var(--dsw-alias-button-primary-hover,#33363c);--dsm-on-accent:var(--dsw-alias-label-primary-foreground,#fff);--dsm-focus:var(--dsw-alias-state-business-primary,#4d6bfe);--dsm-ok:var(--dsw-alias-state-success-primary,#22c55e);--dsm-warn:var(--dsw-alias-state-warn-primary,#f59e0b);--dsm-error:var(--dsw-alias-state-error-primary,#ec1313);--dsm-error-text:color-mix(in srgb,var(--dsm-error) 82%,var(--dsm-ink));--dsm-r-sm:var(--dsw-radius-sm,6px);--dsm-r:var(--dsw-radius-md,9px);--dsm-r-lg:var(--dsw-radius-xl,14px);--dsm-mono:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace)}',
      'body:not([data-ds-dark-theme]):not([data-dsh-skin]) .dsm_page{--dsm-canvas:var(--dsw-static-neutral-bluish-50,var(--dsw-alias-bg-base,#fafafa))}',
      'html[data-dsh-dream-skin-wash] body .dsm_page{--dsm-canvas:var(--dsw-alias-bg-base,transparent)}',

      /* Frame. */
      '.dsm_page,.dsm_page *{box-sizing:border-box}',
      '.dsm_page{position:relative;display:flex;flex-direction:column;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;padding:0 clamp(16px,2.5cqi,32px) 20px;background:var(--dsm-canvas);color:var(--dsm-ink);font-size:13px;line-height:20px;container:dsm-page/inline-size}',
      '.dsm_page:focus{outline:none}',
      '.dsm_page button,.dsm_page input,.dsm_page select,.dsm_page textarea{font:inherit;color:inherit}',
      '.dsm_page button:not(:disabled){cursor:pointer}',
      '.dsm_page button:disabled{cursor:not-allowed}',
      '.dsm_page :is(button,input,select,textarea,summary):focus-visible{outline:2px solid var(--dsm-focus);outline-offset:1px}',
      '.dsm_top{flex:none;display:flex;align-items:center;gap:20px;min-width:0;padding:16px 0 12px var(--dsh-frame-leading-clearance,0px)}',
      '.dsm_head{flex:none}',
      '[data-platform=darwin] .dsm_top{padding-top:calc(16px + var(--dsh-frame-top-clearance,0px))}',
      '.dsm_title{margin:0;font-size:16px;font-weight:600;line-height:28px;white-space:nowrap}',
      '.dsm_mono{font-family:var(--dsm-mono)}',
      '.dsm_srOnly{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}',

      /* Buttons: one geometry; tone only for commit and destructive actions. */
      '.dsm_pill,.dsm_miniButton,.dsm_button{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:28px;padding:0 10px;border:1px solid var(--dsm-control);border-radius:var(--dsm-r);background:var(--dsm-panel);color:var(--dsm-ink);font-size:12px;font-weight:500;line-height:20px;white-space:nowrap;transition:background-color .15s,border-color .15s}',
      '.dsm_pill:hover:not(:disabled),.dsm_miniButton:hover:not(:disabled),.dsm_button:hover:not(:disabled){background:linear-gradient(var(--dsm-hover),var(--dsm-hover)),var(--dsm-panel)}',
      '.dsm_pill:disabled,.dsm_miniButton:disabled,.dsm_button:disabled{opacity:.45}',
      '.dsm_pill svg{flex:none;color:var(--dsm-muted)}',
      '.dsm_page .dsm_miniButton[data-tone=primary]{border-color:transparent;background:var(--dsm-accent);color:var(--dsm-on-accent)}',
      '.dsm_page .dsm_miniButton[data-tone=primary]:hover:not(:disabled){background:var(--dsm-accent-hover)}',
      '.dsm_page .dsm_miniButton[data-tone=danger]{color:var(--dsm-error-text)}',
      '.dsm_page .dsm_miniButton[data-tone=danger]:hover:not(:disabled){border-color:color-mix(in srgb,var(--dsm-error) 40%,transparent);background:var(--dsw-alias-interactive-bg-hover-danger,rgba(236,19,19,.05))}',
      '.dsm_iconAction{flex:none;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:var(--dsm-r);background:transparent;transition:background-color .15s}',
      '.dsm_page .dsm_iconAction{color:var(--dsm-muted)}',
      '.dsm_iconAction:hover:not(:disabled){background:var(--dsm-hover)}',
      '.dsm_iconAction:disabled{opacity:.45}',
      '.dsm_iconAction[data-loading]{opacity:1}',
      '.dsm_iconAction[data-loading] svg{animation:dsm-spin .9s linear infinite}',
      '@keyframes dsm-spin{to{transform:rotate(360deg)}}',

      /* Action bar: every action in a fixed place, grouped by kind. */
      '.dsm_actionBar{flex:1;min-width:0;display:flex;align-items:center;gap:10px}',
      '.dsm_actionGroup{flex:none;display:flex;align-items:center;height:28px;border:1px solid var(--dsm-line);border-radius:var(--dsm-r);background:var(--dsm-panel);overflow:hidden}',
      '.dsm_page .dsm_actionGroup .dsm_pill{height:26px;border:0;border-left:1px solid var(--dsm-line);border-radius:0;font-weight:400}',
      '.dsm_actionGroup .dsm_pill:focus-visible{outline-offset:-2px}',
      '.dsm_pill>span::after{content:attr(data-short);display:none}',
      '.dsm_actionGroupLabel{display:inline-flex;align-items:center;gap:5px;padding:0 10px;color:var(--dsm-muted);font-size:12px;white-space:nowrap}',
      '.dsm_actionRefresh{margin-left:auto}',

      /* Workspace: a single panel whose columns are divided by hairlines. */
      '.dsm_body{flex:1;min-height:0;display:grid;grid-template-columns:224px minmax(260px,360px) minmax(0,1fr);grid-template-areas:"sources list preview";overflow:hidden;border:1px solid var(--dsm-line);border-radius:var(--dsm-r-lg);background:var(--dsm-panel)}',
      '.dsm_body>*{min-width:0;min-height:0}',
      '.dsm_sources{grid-area:sources;overflow:auto;padding:12px 8px;border-right:1px solid var(--dsm-line)}',
      '.dsm_list{grid-area:list;display:flex;flex-direction:column;overflow:hidden;border-right:1px solid var(--dsm-line)}',
      '.dsm_preview{grid-area:preview;display:flex;flex-direction:column;overflow:auto}',
      '.dsm_status{margin:0;padding:24px 16px;color:var(--dsm-muted);text-align:center;overflow-wrap:anywhere}',
      '.dsm_page>.dsm_status{flex:1;display:flex;align-items:center;justify-content:center;gap:12px;border:1px solid var(--dsm-line);border-radius:var(--dsm-r-lg);background:var(--dsm-panel)}',
      '.dsm_statusError{color:var(--dsm-error-text)}',

      /* Source column. */
      '.dsm_navHeader,.dsm_sourceRow{width:100%;display:flex;align-items:center;gap:8px;min-height:30px;padding:4px 8px;border:0;border-radius:var(--dsm-r);background:transparent;text-align:left;transition:background-color .12s}',
      '.dsm_page .dsm_navHeader{font-weight:600}',
      '.dsm_navHeader:hover,.dsm_sourceRow:hover,.dsm_bucketSummary:hover{background:var(--dsm-hover)}',
      '.dsm_navHeader[data-on=true],.dsm_sourceRow[data-on=true]{background:var(--dsm-selected)}',
      '.dsm_navHeader[data-nav=mcp]{margin-top:12px}',
      '.dsm_navHeaderIcon{flex:none;display:inline-flex;color:var(--dsm-muted)}',
      '.dsm_navHeaderText{min-width:0;flex:1;display:flex;flex-direction:column}',
      '.dsm_navHeaderName{white-space:nowrap}',
      '.dsm_navHeaderNote{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsm-muted);font-size:12px;font-weight:400;line-height:16px}',
      '.dsm_sourceCount{flex:none;margin-left:auto;color:var(--dsm-muted);font-size:12px;font-weight:400;font-variant-numeric:tabular-nums}',
      /* Tree: each guide line drops from the centre of its parent's glyph
         (the Skills icon, then the category chevron). */
      '.dsm_navChildren{margin:2px 0 0 15px;padding-left:5px;border-left:1px solid var(--dsm-line)}',
      '.dsm_bucket+.dsm_bucket{margin-top:2px}',
      '.dsm_bucketSummary{display:flex;align-items:center;gap:6px;min-height:28px;padding:4px 8px 4px 6px;border-radius:var(--dsm-r);font-weight:500;list-style:none;cursor:pointer;user-select:none}',
      '.dsm_bucketSummary::-webkit-details-marker{display:none}',
      '.dsm_bucketTitle{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dsm_bucketChevron{flex:none;width:10px;height:10px;color:var(--dsm-muted);transform:rotate(-90deg);transition:transform .15s}',
      '.dsm_bucket[open]>.dsm_bucketSummary .dsm_bucketChevron{transform:none}',
      '.dsm_sourceBranches{margin:0 0 0 10px;padding:0 0 0 5px;border-left:1px solid var(--dsm-line);list-style:none}',
      '.dsm_bucket[data-on=true]>.dsm_sourceBranches{border-left-color:var(--dsm-faint)}',
      '.dsm_sourceBranch+.dsm_sourceBranch{margin-top:1px}',
      '.dsm_sourceIcon{flex:none;width:15px;height:15px;color:var(--dsm-muted)}',
      '.dsm_sourceText{min-width:0;flex:1;display:flex;flex-direction:column}',
      '.dsm_sourceName{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dsm_sourceNote{margin:0;color:var(--dsm-muted);font-size:12px;line-height:16px;overflow-wrap:anywhere}',

      /* Search. */
      '.dsm_searchField{flex:none;display:flex;align-items:center;gap:8px;height:30px;margin:10px 10px 6px;padding:0 8px 0 10px;border:1px solid var(--dsm-control);border-radius:var(--dsm-r);background:transparent;transition:border-color .15s}',
      '.dsm_searchField:focus-within{border-color:var(--dsm-focus);box-shadow:0 0 0 1px var(--dsm-focus)}',
      '.dsm_searchIcon{flex:none;width:14px;height:14px;color:var(--dsm-muted)}',
      '.dsm_search{flex:1;width:0;min-width:0;padding:0;border:0;background:transparent}',
      '.dsm_page .dsm_search:focus-visible{outline:none}',
      '.dsm_search::placeholder,.dsm_input::placeholder{color:var(--dsm-faint)}',
      '.dsm_search::-webkit-search-cancel-button{display:none}',
      '.dsm_searchClear{flex:none;width:24px;height:24px;padding:0;border:0;border-radius:var(--dsm-r-sm);background:transparent;font-size:16px;line-height:1}',
      '.dsm_kbd{flex:none;padding:0 5px;border:1px solid var(--dsm-line);border-radius:5px;color:var(--dsm-muted);font-size:12px;line-height:18px}',
      '.dsm_resultCount{padding:0 16px 6px;color:var(--dsm-muted);font-size:12px}',

      /* Rows: name over a one-line summary; only exceptions carry a tag. */
      '.dsm_listScroll{flex:1;min-height:0;overflow:auto;padding:0 8px 12px}',
      '.dsm_skillRow{position:relative;display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:var(--dsm-r);transition:background-color .12s}',
      '.dsm_skillRow:hover{background:var(--dsm-hover)}',
      '.dsm_skillRow[data-on=true]{background:var(--dsm-selected)}',
      '.dsm_skillRow[data-off=true] .dsm_skillName{color:var(--dsm-muted)}',
      '.dsm_skillRow:has(.dsm_skillPick:focus-visible){outline:2px solid var(--dsm-focus);outline-offset:-2px}',
      '.dsm_skillPick{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px;padding:0;border:0;background:transparent;text-align:left}',
      '.dsm_skillPick::after{content:"";position:absolute;inset:0}',
      '.dsm_page .dsm_skillPick:focus-visible{outline:none}',
      '.dsm_skillHeading{display:flex;align-items:center;gap:8px;min-width:0;max-width:100%}',
      '.dsm_skillName{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}',
      '.dsm_skillDesc{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsm-muted);font-size:12px;line-height:18px}',
      '.dsm_badges{display:inline-flex;flex:none;flex-wrap:wrap;gap:4px;max-width:100%}',
      '.dsm_badge{display:inline-flex;align-items:center;gap:5px;padding:0 6px;border-radius:var(--dsm-r-sm);background:var(--dsm-hover);color:var(--dsm-muted);font-size:12px;font-weight:400;line-height:18px;white-space:nowrap}',
      '.dsm_badge::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--dsm-tone)}',
      '.dsm_badgeMuted::before{display:none}',
      '.dsm_badgeOk{--dsm-tone:var(--dsm-ok)}.dsm_badgeWarn{--dsm-tone:var(--dsm-warn)}.dsm_badgeError{--dsm-tone:var(--dsm-error)}',
      '.dsm_stateDot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--dsm-tone,var(--dsw-alias-border-selected,#a0a3a9))}',
      '.dsm_stateDot[data-tone=ok]{--dsm-tone:var(--dsm-ok)}.dsm_stateDot[data-tone=warn]{--dsm-tone:var(--dsm-warn)}.dsm_stateDot[data-tone=error]{--dsm-tone:var(--dsm-error)}',

      /* Switch. */
      '.dsm_switch{position:relative;z-index:1;flex:none;width:32px;height:18px;padding:0;border:0;border-radius:999px;background:var(--dsm-control);transition:background-color .15s}',
      '.dsm_switch::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-switch-thumb,#fff);box-shadow:0 1px 2px rgba(0,0,0,.2);transition:transform .15s}',
      '.dsm_switch[aria-checked=true]{background:var(--dsw-alias-state-business-primary,#4d6bfe)}',
      '.dsm_switch[aria-checked=true]::after{transform:translateX(14px)}',
      '.dsm_switch[aria-disabled=true]{opacity:.45}',
      '.dsm_switch::before{content:"";position:absolute;inset:-6px}',

      /* Detail. */
      '.dsm_previewHead{flex:none;padding:20px 24px 16px;border-bottom:1px solid var(--dsm-line)}',
      '.dsm_page .dsm_previewBack{display:none}',
      '.dsm_previewTitleRow{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px}',
      '.dsm_previewTitle{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;min-width:0;margin:0;font-size:17px;font-weight:600;line-height:26px;overflow-wrap:anywhere}',
      '.dsm_rowActions{flex:none;display:flex;align-items:center;gap:8px}',
      '.dsm_previewDesc{margin:8px 0 0;color:var(--dsm-muted);line-height:21px;overflow-wrap:anywhere}',
      '.dsm_meta{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 16px;margin:14px 0 0;font-size:12px}',
      '.dsm_metaRow{display:contents}',
      '.dsm_metaKey{color:var(--dsm-muted)}',
      '.dsm_metaValue{min-width:0;overflow-wrap:anywhere}',
      '.dsm_metaValue .dsm_button{margin-left:8px;vertical-align:middle}',
      '.dsm_previewBody{flex:1;padding:16px 24px 32px}',
      '.dsm_bodyHead{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}',
      '.dsm_sectionLabel{margin:0;color:var(--dsm-muted);font-size:12px;font-weight:500}',
      '.dsm_source{margin:0;padding:14px 16px;border-radius:var(--dsm-r);background:var(--dsw-alias-markdown-code-block,var(--dsm-hover));font-family:var(--dsm-mono);font-size:12px;line-height:20px;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.dsm_doc{max-width:760px;font-size:14px;line-height:1.7;overflow-wrap:anywhere}',
      '.dsm_toolList{margin:0;padding:0;list-style:none}',
      '.dsm_tool{padding:10px 0;border-top:1px solid var(--dsm-line)}',
      '.dsm_tool:first-child{border-top:0}',
      '.dsm_tool .dsm_skillName{display:block;font-family:var(--dsm-mono);font-size:12px}',
      '.dsm_tool .dsm_skillDesc{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;margin-top:2px;white-space:normal}',
      '.dsm_empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;min-height:200px;padding:32px;color:var(--dsm-muted);text-align:center}',
      '.dsm_empty p{max-width:280px;margin:0}',
      '.dsm_headGlyph{display:inline-flex;color:var(--dsm-faint)}',
      '.dsm_notice{margin:12px 0 0;padding:10px 12px;border-radius:var(--dsm-r);background:var(--dsm-hover);color:var(--dsm-muted);font-size:12px;line-height:18px;overflow-wrap:anywhere}',
      '.dsm_noticeError{background:color-mix(in srgb,var(--dsm-error) 8%,transparent);color:var(--dsm-error-text)}',
      '.dsm_confirm{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;color:var(--dsm-ink)}',
      '.dsm_repair{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 12px 8px;color:var(--dsm-ink)}',
      '.dsm_repair>span{flex:1;min-width:160px}',
      '.dsm_listNotice{margin:0 12px 8px}',

      /* Segmented control. */
      '.dsm_tabs{align-self:flex-start;display:inline-flex;gap:2px;padding:2px;border-radius:var(--dsm-r);background:var(--dsm-hover)}',
      '.dsm_tab{min-height:26px;padding:3px 12px;border:0;border-radius:calc(var(--dsm-r) - 2px);background:transparent;font-size:12px}',
      '.dsm_page .dsm_tab{color:var(--dsm-muted)}',
      '.dsm_page .dsm_tab[data-on=true]{background:var(--dsm-panel);color:var(--dsm-ink);font-weight:500;box-shadow:0 1px 2px rgba(0,0,0,.08)}',
      '[data-ds-dark-theme] .dsm_page .dsm_tab[data-on=true]{background:var(--dsm-selected)}',

      /* Forms. */
      '.dsm_addBody{flex:1;min-height:0;overflow:auto;border:1px solid var(--dsm-line);border-radius:var(--dsm-r-lg);background:var(--dsm-panel)}',
      '.dsm_addForm{display:flex;flex-direction:column;gap:20px;max-width:640px;margin:0 auto;padding:28px 24px 0}',
      '.dsm_addForm h3{margin:0;font-size:17px;font-weight:600;line-height:26px}',
      '.dsm_addForm p{margin:4px 0 0;color:var(--dsm-muted);overflow-wrap:anywhere}',
      '.dsm_addForm fieldset{display:flex;flex-direction:column;gap:18px;min-width:0;margin:0;padding:0;border:0}',
      '.dsm_addForm label{display:flex;flex-direction:column;gap:6px;min-width:0;font-weight:500}',
      '.dsm_addForm small{color:var(--dsm-muted);font-size:12px;font-weight:400;line-height:18px;overflow-wrap:anywhere}',
      '.dsm_addForm textarea{resize:vertical;line-height:20px}',
      '.dsm_addForm .dsm_notice{margin:0}',
      '.dsm_input{width:100%;min-height:32px;padding:5px 10px;border:1px solid var(--dsm-control);border-radius:var(--dsm-r);background:transparent;font-weight:400;transition:border-color .15s}',
      '.dsm_page .dsm_input:focus-visible{outline:none;border-color:var(--dsm-focus);box-shadow:0 0 0 1px var(--dsm-focus)}',
      '.dsm_page .dsm_input.dsm_mono{font-family:var(--dsm-mono);font-size:12px}',
      '.dsm_page option{background:var(--dsm-panel);color:var(--dsm-ink)}',
      '.dsm_addGrid{display:grid;grid-template-columns:1fr 1fr;gap:12px}',
      '.dsm_more>summary{width:max-content;color:var(--dsm-muted);cursor:pointer}',
      '.dsm_more[open]>summary{margin-bottom:14px}',
      '.dsm_more>div{display:flex;flex-direction:column;gap:18px}',
      '.dsm_addError{color:var(--dsm-error-text);overflow-wrap:anywhere}',
      '.dsm_addActions{position:sticky;bottom:0;display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:4px;padding:14px 0;border-top:1px solid var(--dsm-line);background:var(--dsm-panel)}',

      /* Import: agents on the left, their items by location on the right. */
      '.dsm_discoverPage{flex:1;min-height:0;display:flex;flex-direction:column;gap:12px}',
      '.dsm_discoverIntro{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px}',
      '.dsm_discoverIntro h3{margin:0;font-size:15px;font-weight:600;line-height:24px}',
      '.dsm_discoverIntro .dsm_more[open]{flex-basis:100%}',
      '.dsm_discoverIntro .dsm_more>summary{font-size:12px}',
      '.dsm_discoverIntro .dsm_more[open]>summary{margin-bottom:4px}',
      '.dsm_discoverIntro .dsm_more p{max-width:860px;margin:0;color:var(--dsm-muted);font-size:12px;line-height:19px}',
      '.dsm_discoverIntro .dsm_more>div{gap:4px}',
      '.dsm_body.dsm_discoverBody{grid-template-columns:224px minmax(0,1fr);grid-template-areas:"sources list"}',
      '.dsm_discoverBody .dsm_list{border-right:0}',
      '.dsm_navMissing,.dsm_navEmpty{padding:10px 8px 0}',
      '.dsm_discoverTools{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;padding:12px 16px 8px}',
      '.dsm_discoverTools .dsm_searchField{flex:1;min-width:180px;margin:0}',
      '.dsm_toggle{display:inline-flex;align-items:center;gap:6px;cursor:pointer}',
      '.dsm_page input[type=checkbox]{flex:none;width:16px;height:16px;margin:0;accent-color:var(--dsm-focus)}',
      '.dsm_discoverResult{margin:0 16px 8px}',
      '.dsm_discoverSection{margin:0 0 12px}',
      '.dsm_discoverSectionHead{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:8px;margin:0;padding:8px;background:var(--dsm-panel);color:var(--dsm-muted);font-size:12px;font-weight:500}',
      '.dsm_discoverSectionHead .dsm_sourceCount{margin-left:0}',
      '.dsm_discoverSectionPath{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--dsm-mono);font-weight:400}',
      '.dsm_discoverBlockHead{display:flex;align-items:center;gap:8px;margin:8px;font-size:13px;font-weight:600}',
      '.dsm_discoverBlockHead .dsm_sourceCount{margin-left:0}',
      '.dsm_candidates{margin:0;padding:0;list-style:none}',
      '.dsm_candidate{display:flex;align-items:flex-start;gap:12px;padding:9px 8px;border-radius:var(--dsm-r);transition:background-color .12s}',
      '.dsm_candidate:not([data-off]){cursor:pointer}',
      '.dsm_candidate:not([data-off]):hover{background:var(--dsm-hover)}',
      '.dsm_candidate[data-on]{background:var(--dsm-selected)}',
      '.dsm_candidate[data-off] .dsm_skillName{color:var(--dsm-muted)}',
      '.dsm_candidate .dsm_skillCheck{margin-top:2px}',
      '.dsm_candidateMain{flex:1;min-width:0}',
      '.dsm_candidateMain .dsm_skillHeading{flex-wrap:wrap;gap:2px 8px}',
      '.dsm_candidateKeys{display:block;color:var(--dsm-muted);font-size:12px;line-height:18px;overflow-wrap:anywhere}',
      '.dsm_candidateName{display:inline-flex;align-items:center;gap:8px;margin-top:6px;font-size:12px;color:var(--dsm-muted)}',
      '.dsm_page .dsm_candidateName .dsm_input{width:220px;min-height:28px;padding:3px 8px;color:var(--dsm-ink)}',
      '.dsm_rowError{display:block;color:var(--dsm-error-text);font-size:12px;line-height:18px}',
      '.dsm_discoverBar{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:8px}',
      '.dsm_batchCount{margin-right:auto;font-weight:500}',
      '.dsm_inlineSelect{display:inline-flex;align-items:center;gap:6px;color:var(--dsm-muted);font-size:12px}',
      '.dsm_page .dsm_inlineSelect .dsm_input{width:auto;min-height:28px;padding:3px 6px;background:var(--dsm-panel);color:var(--dsm-ink)}',
      '.dsm_page .dsm_inlineSelect .dsm_input:disabled{opacity:.45}',

      /* Toast. */
      '.dsm_toastArea{position:absolute;left:50%;bottom:32px;z-index:5;max-width:min(560px,calc(100% - 48px));transform:translateX(-50%);pointer-events:none}',
      '.dsm_toast{display:flex;align-items:center;gap:10px;padding:9px 14px;border-radius:var(--dsm-r);background:var(--dsw-alias-toast-bg,#33363c);color:var(--dsw-alias-toast-label,#fff);box-shadow:0 6px 24px rgba(0,0,0,.18);overflow-wrap:anywhere;pointer-events:auto;animation:dsm-rise .18s ease-out}',
      '.dsm_toast[data-error=true]::before{content:"";flex:none;width:7px;height:7px;border-radius:50%;background:var(--dsm-error)}',
      '.dsm_page .dsm_toastClose{flex:none;width:24px;height:24px;margin:-2px -6px -2px 0;padding:0;border:0;border-radius:var(--dsm-r-sm);background:transparent;color:inherit;font-size:16px;line-height:1}',
      '@keyframes dsm-rise{from{opacity:0;transform:translateY(6px)}}',

      /* Loading placeholder. */
      '.dsm_skeleton{padding:14px 12px}',
      '.dsm_skeleton i{display:block;height:12px;margin:0 0 10px;border-radius:4px;background:var(--dsw-alias-bg-skeleton,var(--dsm-hover));animation:dsm-pulse 1.2s ease-in-out infinite alternate}',
      '.dsm_skeleton i:nth-child(even){width:62%;margin-bottom:22px}',
      '@keyframes dsm-pulse{to{opacity:.4}}',

      /* The group label carries the noun, so narrow pages drop it from the buttons
         instead of wrapping: the bar is one line at every width. */
      '@container dsm-page (width<=1120px){.dsm_pill>span{font-size:0}.dsm_pill>span::after{display:inline;font-size:12px}}',
      '@container dsm-page (width<=1000px){.dsm_body{grid-template-columns:208px minmax(0,1fr);grid-template-areas:"sources list"}.dsm_list{border-right:0}.dsm_preview{display:none}.dsm_body[data-preview=true]{grid-template-areas:"sources preview"}.dsm_body[data-preview=true] .dsm_list{display:none}.dsm_body[data-preview=true] .dsm_preview{display:flex}.dsm_page .dsm_previewBack{display:inline-flex;margin-bottom:12px}}',
      '@container dsm-page (width<=640px){.dsm_top{gap:10px}.dsm_title{display:none}.dsm_actionBar{gap:6px}.dsm_actionGroupLabel svg,.dsm_pill svg{display:none}.dsm_actionGroupLabel,.dsm_page .dsm_actionGroup .dsm_pill{padding:0 8px}.dsm_body,.dsm_body.dsm_discoverBody{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);grid-template-areas:"sources" "list"}.dsm_body[data-preview=true]{grid-template-areas:"sources" "preview"}.dsm_sources{display:flex;gap:4px;padding:8px;border-right:0;border-bottom:1px solid var(--dsm-line)}.dsm_sources .dsm_navChildren,.dsm_navMissing{display:none}.dsm_navHeader,.dsm_discoverBody .dsm_sourceRow{width:auto;flex:none}.dsm_navHeader[data-nav=mcp]{margin-top:0}.dsm_navHeaderNote,.dsm_discoverBody .dsm_sourceNote{display:none}.dsm_previewHead,.dsm_previewBody{padding-left:16px;padding-right:16px}.dsm_addForm{padding:20px 16px 0}.dsm_addGrid{grid-template-columns:minmax(0,1fr)}}',
      '@media(prefers-reduced-motion:reduce){.dsm_page,.dsm_page *{transition:none!important;animation:none!important}}',
    ].join('')

    /**
     * Inject the stylesheet once per page.
     * @returns {void}
     */
    function injectStyle() {
      if (typeof document === 'undefined') return
      const tagId = 'dsh-skills-mcp/panel.css'
      if (document.querySelector('style[data-plugin-css=' + JSON.stringify(tagId) + ']') !== null) return
      const tag = document.createElement('style')
      tag.dataset.plugin = 'dsh-skills-mcp'
      tag.dataset.pluginCss = tagId
      tag.textContent = CSS
      document.head.appendChild(tag)
    }

    /* -------------------------------------------------------------- *
     * Copy
     * -------------------------------------------------------------- */

    const zh = {
      "mcp.onDemandNote": "按需加载：模型先调用 load_tools 再使用这个服务的工具，所以这里只列出加载器。",
      "nav.skillSources": "技能来源",
      "actions.short.create": "创建",
      "actions.short.install": "安装",
      "actions.short.add": "添加",
      "actions.short.import": "导入",
      "action.copy": "复制",
      "action.dismiss": "关闭提示",
      "preview.view.rendered": "预览",
      "preview.view.source": "源码",
      "preview.footnotes": "脚注",
      "form.more": "更多选项",
      "import.about": "扫描范围与导入方式",
      "mcp.search": "搜索服务或工具…",
      "mcp.noMatch": "没有匹配「{query}」的 MCP 服务",
      "mcp.state.idle": "已加载，无工具",
      "mcp.state.waiting": "等待授权",
      "mcp.enableNamed": "启用 {name}",
      "mcp.disableNamed": "停用 {name}",
      "mcp.restart": "重新连接",
      "mcp.managedShort": "DSH 内置管理",
      "mcp.managed": "由 DSH 内置的 MCP 管理器维护，此处只读。配置请在 DSH 设置或 mcp-manager 条目中修改。",
      "error.copy-failed": "无法写入剪贴板，请手动选择路径复制。",
      "mcp.legacy": "配置文件中有 {count} 条由旧版本写入、一直未生效的 MCP 配置（其中 {duplicates} 条重复）。修复后会改为正确格式并立即加载，重复的会移除。",
      "mcp.repair": "修复并加载",
      "error.mcp-not-applied": "配置已写入但 DSH 没有加载这个服务，已撤销本次修改。请刷新后重试，或查看 DSH 日志。",
      "error.nothing-to-repair": "没有需要修复的配置。",
      "actions.label": "操作",
      "actions.createSkill": "创建技能",
      "actions.installSkill": "安装技能",
      "actions.importSkills": "从其他 Agent 导入技能",
      "actions.addMcp": "添加 MCP 服务",
      "actions.importMcp": "从其他 Agent 导入 MCP 服务",
      "import.title.skills": "从其他 Agent 导入技能",
      "import.title.mcp": "从其他 Agent 导入 MCP 服务",
      "import.title.both": "从其他 Agent 导入",
      "import.hint.skills": "只读扫描 Claude Code（含已安装插件）、Codex、Cursor、Gemini CLI、OpenCode、Windsurf、GitHub Copilot 的技能目录；有会话时也扫描当前项目的同类目录。左侧选择 Agent，右侧按位置分节，勾选后批量导入。",
      "import.hint.mcp": "只读扫描 Claude Code、Claude Desktop、Cursor、Codex、Gemini CLI、VS Code、Windsurf 的 MCP 配置；有会话时也扫描当前项目的配置。左侧选择 Agent，右侧按配置位置分节，勾选后批量导入。",
      "import.hint.both": "只读扫描本机其他 Agent 的技能和 MCP 配置。左侧选择 Agent，右侧分「技能」「MCP」两部分，勾选后一次导入。",
      "import.notice.skills": "复制：在 DSH 技能目录中生成独立副本；链接：创建指向原技能的符号链接，跟随来源更新。其他 Agent 的文件不会被修改。",
      "import.notice.mcp": "导入时在本机重新读取源配置：${VAR} 引用转为 !!js 表达式，其余值（含「含明文值」）原样写入 DSH 配置（权限 600）。源文件不会被修改。",
      "import.notice.both": "技能：复制生成独立副本，链接跟随来源更新。MCP：在本机重新读取源配置，${VAR} 引用转为 !!js 表达式，其余值原样写入 DSH 配置（权限 600）。其他 Agent 的文件不会被修改。",
      "import.selectedSkills": "已选 {count} 个技能",
      "import.selectedMcp": "已选 {count} 个 MCP 服务",
      "import.navImportable": "{count}/{total} 可导入",
      "nav.skills": "技能",
      "nav.mcp": "MCP",
      "nav.mcpServers": "MCP 服务",
      "nav.mcpRunning": "{count} 个运行中",
      "import.navSkills": "技能 {count} 可导入",
      "import.navMcp": "MCP {count} 可导入",
      "import.none": "没有条目",
      "import.scanning": "正在扫描本机其他 Agent…",
      "import.selected": "已选 {skills} 个技能、{mcp} 个 MCP 服务",
      "import.skillOptions": "仅用于技能",
      "import.skillScope": "技能保存到",
      "import.skillMode": "技能方式",
      "discover.loc.userConfig": "用户配置",
      "discover.loc.user": "用户目录",
      "discover.loc.plugin": "插件 {name}",
      "discover.loc.builtin": "内置",
      "discover.loc.project": "当前项目",
      "discover.loc.local": "当前项目（私有）",
      "discover.agents": "Agent",
      "discover.noAgents": "没有找到其他 Agent 的配置",
      "discover.missing": "未找到：{agents}",
      "discover.separator": "、",
      "discover.alsoIn": "也在 {agents}",
      "discover.none": "没有条目",
      "discover.selectAgent": "全选 {agent}",
      "discover.clearAgent": "取消全选 {agent}",
      "discover.scanning": "正在扫描其他 Agent 的技能…",
      "discover.error": "扫描失败：{error}",
      "discover.present": "DSH 已有",
      "discover.conflict": "DSH 已有同名技能（内容不同）",
      "discover.variants": "{count} 个版本",
      "discover.onlyNew": "只显示可导入",
      "discover.mode.copy": "复制",
      "discover.mode.link": "链接",
      "discover.modeHint": "复制：在 DSH 技能目录中生成独立副本（含脚本和资源），之后与来源互不影响。链接：创建指向原技能的符号链接，跟随来源更新；来源被删除或卸载后该技能会失效。导入不会修改其他 Agent 的文件。",
      "discover.close": "完成",
      "discover.failed": "导入失败：{error}",
      "discover.imported": "已导入 {count} 个技能：{names}",
      "error.unknown-skill-candidate": "来源已变化，请重新扫描。",
      "error.invalid-skill": "该技能无法加载，不能导入。",
      "mcp.discovering": "正在扫描本机 MCP 配置…",
      "mcp.discoverError": "扫描失败：{error}",
      "mcp.imported": "已在 DSH 中：{name}",
      "mcp.sseUnsupported": "SSE 传输暂不支持",
      "mcp.invalidSource": "配置无法识别",
      "mcp.sourceDisabled": "源中已停用（导入后保持停用）",
      "mcp.literalValues": "含明文值",
      "mcp.pick": "选择 {name}",
      "mcp.importAs": "导入名称",
      "mcp.importSelected": "导入所选 ({count})",
      "error.nothing-to-import": "请先选择要导入的服务。",
      "error.unknown-mcp-candidate": "源配置已变化，请重新扫描。",
      "error.mcp-transport-unsupported": "该服务使用 DSH 不支持的传输方式。",
      "error.mcp-already-imported": "该服务已在 DSH 中。",
      "mcp.create": "添加 MCP 服务",
      "mcp.edit": "编辑",
      "mcp.editTitle": "编辑 MCP 服务",
      "mcp.save": "保存并应用",
      "mcp.formHint": "每个服务对应配置文件中的一条 MCP 客户端配置。保存后立即重新加载配置，服务的工具会以 mcp__<名称>__<工具> 出现在模型工具列表中。",
      "mcp.serverName": "服务名称",
      "mcp.serverNameHint": "1–32 个字母、数字、下划线或连字符；用作工具名前缀，不能与其他服务重名。",
      "mcp.transport": "连接方式",
      "mcp.transport.stdio": "本地命令 (stdio)",
      "mcp.transport.streamable-http": "远程服务 (HTTP)",
      "mcp.command": "命令",
      "mcp.commandHint": "在运行 DSH 的机器上执行，例如 npx、uvx 或可执行文件的绝对路径。",
      "mcp.args": "参数（每行一个）",
      "mcp.argsHint": "按行拆分，不经过 shell，无需引号。",
      "mcp.env": "环境变量（每行 KEY=VALUE）",
      "mcp.envHint": "值以 \"!!js \" 开头时作为表达式保存，例如 !!js process.env.GITHUB_TOKEN，密钥不必写入文件。",
      "mcp.cwd": "工作目录（可选）",
      "mcp.url": "服务地址",
      "mcp.headers": "请求头（每行 Name: Value）",
      "mcp.headersHint": "同样支持 \"!!js \" 表达式。",
      "mcp.timeout": "单次调用超时（毫秒，可选）",
      "mcp.timeoutHint": "默认 60000。",
      "mcp.secretHint": "配置保存在当前 Profile 的 cordis.patch.yml（权限 600）。建议用 !!js process.env.XXX 引用环境变量，而不是直接写入令牌。",
      "mcp.tools": "{count} 个工具",
      "mcp.toolsTitle": "工具 ({count})",
      "mcp.noTools": "服务已加载但没有可用工具；连接可能失败，请检查命令或地址，详见 DSH 日志。",
      "mcp.toolsUnavailable": "服务未运行，暂无工具。",
      "mcp.empty": "还没有配置 MCP 服务。",
      "mcp.placeholder": "选择一个 MCP 服务查看详情",
      "mcp.back": "← 返回服务列表",
      "mcp.state.active": "运行中",
      "mcp.state.failed": "启动失败",
      "mcp.state.disabled": "已停用",
      "mcp.state.stopped": "未运行",
      "mcp.state.loading": "启动中",
      "mcp.delete": "删除",
      "mcp.deleteConfirm": "确认删除",
      "mcp.confirmDelete": "删除 MCP 服务「{name}」？将从配置文件中移除该条配置并断开连接。",
      "mcp.readOnly": "该服务由插件包或其他配置层提供，此处只读；可在插件管理中启停。",
      "mcp.diagnostic": "启动失败：{error}",
      "mcp.meta.transport": "连接",
      "mcp.meta.url": "地址",
      "mcp.meta.command": "命令",
      "mcp.meta.cwd": "目录",
      "mcp.meta.env": "环境变量",
      "mcp.meta.headers": "请求头",
      "mcp.meta.timeout": "超时",
      "mcp.meta.id": "配置 ID",
      "mcp.loading": "正在读取 MCP 服务…",
      "mcp.loadError": "MCP 服务读取失败：{error}",
      "mcp.restartOnly": "当前未启用热重载：保存后需重启 DSH 生效",
      "mcp.unavailable": "无法读取当前 Profile 的配置文件",
      "mcp.savedLive": "已保存并重新加载配置",
      "mcp.savedRestart": "已保存，重启 DSH 后生效",
      "error.invalid-server-name": "服务名称需为 1–32 个字母、数字、下划线或连字符。",
      "error.duplicate-server-name": "已有同名的 MCP 服务。",
      "error.invalid-mcp-transport": "请选择连接方式。",
      "error.mcp-command-required": "请填写要执行的命令。",
      "error.invalid-mcp-args": "参数格式无效。",
      "error.invalid-mcp-env": "环境变量格式无效：每行 KEY=VALUE，KEY 由字母、数字和下划线组成。",
      "error.invalid-mcp-cwd": "工作目录无效。",
      "error.invalid-mcp-url": "请填写有效的 http:// 或 https:// 地址。",
      "error.invalid-mcp-headers": "请求头格式无效：每行 Name: Value。",
      "error.invalid-mcp-timeout": "超时需为 1000–3600000 之间的整数毫秒。",
      "error.unknown-mcp-server": "该 MCP 服务已不存在，请刷新。",
      "error.mcp-server-read-only": "该服务不由当前 Profile 配置定义，无法在此修改。",
      "error.unsupported-patch-format": "配置文件不是块格式的 YAML 列表，无法安全编辑。",
      "error.profile-unavailable": "当前宿主没有可编辑的 Profile 配置。",
      "error.invalid-mcp-action": "不支持的操作。",
      "error.invalid-mcp-config": "MCP 配置无效。",
      "skill.create": "创建技能",
      "skill.install": "安装技能",
      "skill.createHint": "定义技能的用途与执行指令，保存为可使用的 SKILL.md。",
      "skill.installHint": "导入已有技能，并保留目录中的脚本、参考资料和其他资源。",
      "skill.name": "技能名称",
      "skill.nameHint": "最多 64 个字符，使用小写字母、数字和连字符。",
      "skill.description": "用途描述",
      "skill.descriptionPlaceholder": "说明这个技能做什么，以及什么时候使用。",
      "skill.instructions": "技能指令（Markdown）",
      "skill.instructionsPlaceholder": "# 执行步骤\n\n1. 明确输入和目标\n2. 按步骤执行任务\n3. 检查结果并输出",
      "skill.sourceType": "安装来源",
      "skill.local": "本地目录 / 文件",
      "skill.github": "GitHub",
      "skill.localSource": "本地路径",
      "skill.githubSource": "GitHub 链接",
      "skill.localHint": "填写运行 DSH 的机器上的绝对路径或 ~/ 路径；支持含 SKILL.md 的目录或单个 Markdown 技能文件。",
      "skill.githubHint": "支持公开仓库、技能目录或 SKILL.md 链接。仓库含多个技能时，请指定其中一个目录。",
      "skill.directory": "仓库内技能目录（可选）",
      "skill.ref": "分支 / 标签 / 提交（可选）",
      "skill.defaultRef": "使用链接中的版本或默认分支",
      "skill.scope": "保存位置",
      "skill.project": "当前项目",
      "skill.user": "用户全局",
      "skill.scopeHint": "项目技能可供本项目会话发现；用户技能可供本用户的所有项目发现。",
      "skill.cancel": "返回列表",
      "skill.working": "正在写入技能…",
      "skill.created": "已创建 {name}",
      "skill.installed": "已安装 {name}",
      'skill.delete': '删除技能',
      'skill.deleteTitle': '删除技能“{name}”？',
      'skill.deleteBundle': '将永久删除此技能目录及其中的脚本、参考资料等文件。',
      'skill.deleteFlat': '将永久删除此 Markdown 技能文件。',
      'skill.deleteLink': '仅移除技能目录中的符号链接，链接指向的文件保持不变。',
      'skill.deleteConfirm': '确认删除技能',
      'skill.deleting': '正在删除…',
      'skill.deleted': '已删除 {name}',
      'error.delete-source-forbidden': '仅支持删除 DSH 独立目录中的技能，不能删除公共或自定义来源的文件。',
      'error.invalid-skill-target': '技能文件信息无效，请刷新后重试。',
      'error.skill-changed': '技能文件已发生变化，请返回并刷新列表，再确认删除。',
      'error.skill-not-found': '技能文件已不存在，请返回并刷新列表。',
      "error.invalid-skill-name": "名称需为 1–64 个小写字母、数字或连字符，且不能以连字符开头或结尾。",
      "error.missing-instructions": "请填写技能指令；导入的 SKILL.md 正文也不能为空。",
      "error.missing-description": "请填写有效的技能用途描述。",
      "error.skill-already-exists": "已存在同名技能或目录，请修改名称或检查现有技能。原文件未被覆盖。",
      "error.missing-frontmatter": "SKILL.md 缺少以 --- 包围的元数据，需要 name 和 description。",
      "error.skill-too-large": "SKILL.md 不能超过 1 MB。",
      "error.bundle-too-large": "技能包超出限制：最多 256 个文件，总计 16 MB，单个资源不超过 4 MB。",
      "error.install-source-required": "请填写安装来源。",
      "error.absolute-source-required": "本地路径须为绝对路径或以 ~/ 开头。",
      "error.source-symlink": "技能包包含符号链接或子模块，请使用实际文件目录。",
      "error.unsafe-target-directory": "目标目录是符号链接或不是目录，无法修改其中的技能。",
      "error.skill-markdown-required": "单文件安装仅支持 Markdown 技能文件。",
      "error.unsupported-source-entry": "技能目录包含不支持的文件类型。",
      "error.invalid-github-url": "请填写有效的 https://github.com 公开仓库、技能目录或 SKILL.md 链接。",
      "error.invalid-skill-directory": "请填写仓库内的相对目录，不要使用 .. 或绝对路径。",
      "error.invalid-github-ref": "分支、标签或提交格式无效。",
      "error.github-not-found": "未找到公开仓库或指定版本，请检查链接与分支。",
      "error.github-rate-limit": "GitHub 请求频率受限，请稍后重试。",
      "error.github-timeout": "GitHub 下载超时，请检查网络后重试。",
      "error.github-download-failed": "GitHub 下载失败，请检查网络后重试。",
      "error.github-tree-too-large": "仓库目录过大，无法完整读取技能文件。",
      "error.skill-directory-required": "该位置没有 SKILL.md。请指定包含 SKILL.md 的技能目录。",
      "error.ENOENT": "找不到路径或 SKILL.md，请检查输入。",
      "error.EACCES": "没有读取来源或写入目标目录的权限 (EACCES)。",
      "error.EPERM": "系统拒绝访问来源或目标目录。",
      "error.EROFS": "目标目录只读，请更换保存位置。",
      "error.ENOSPC": "目标磁盘空间不足。",
      "error.ELOOP": "路径包含无法读取的符号链接。",
      "error.ERR_ENCODING_INVALID_ENCODED_DATA": "SKILL.md 必须使用有效的 UTF-8 编码。",
      "search.clear": "清空搜索",
      "search.results": "{count} 个结果",
      "preview.back": "← 返回技能列表",
      "feedback.saving": "正在保存…",

      'entry.label': '技能与 MCP',
      'action.refresh': '刷新',
      'action.refreshing': '正在刷新',
      'action.cancel': '取消',
      'action.copyPath': '复制路径',
      'action.copied': '已复制',
      'action.retry': '重试',
      'action.failed': '操作失败：{error}',
      'status.loading': '正在读取技能…',
      'status.error': '技能读取失败：{error}',
      'source.projectRoot': '项目目录',
      'source.userRoot': '用户目录',
      'source.project-dsh': '项目 · .dsh/skills',
      'source.project-agents': '项目 · .agents/skills',
      'source.user-dsh': '用户 · ~/.dsh/skills',
      'source.user-agents': '用户 · ~/.agents/skills',
      'source.custom': '自定义 · {label}',
      'source.missing': '目录不存在',
      'source.unreadable': '目录不可读（{error}）',
      'bucket.dsh': 'DSH 独立技能',
      'bucket.dsh.hint': '只有 DSH 会加载（.dsh/skills）',
      'bucket.shared': '本机公共技能',
      'bucket.shared.hint': '与本机其他 agent 共享（.agents/skills）',
      'bucket.custom': '自定义目录',
      'bucket.custom.hint': '部署额外配置的 skill 根',
      'list.search': '搜索技能…',
      'list.empty': '该来源下没有技能',
      'list.noMatch': '没有匹配「{query}」的技能',
      'badge.effective': '生效',
      'badge.shadowed': '被 {source} 覆盖',
      'badge.userOff': '仅模型可用',
      'badge.invalid': '无法加载',
      'badge.symlink': '符号链接',
      'badge.flat': '单文件',
      'badge.diskOff': '当前已停用',
      'switch.hintShadowed': '该副本被 {source} 覆盖，选择它不会改为加载这个副本',
      'preview.placeholder': '选择一个技能查看内容',
      'preview.whenToUse': '适用场景',
      'preview.source': '来源',
      'preview.path': '文件',
      'preview.updated': '更新时间',
      'preview.content': 'SKILL.md 内容',
      'preview.loading': '正在读取内容…',
      'preview.error': '内容读取失败：{error}',
      'preview.truncated': '内容较长，预览已截断。',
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
      "mcp.onDemandNote": "On-demand loading: the model calls load_tools before using this server's tools, so only the loader is listed here.",
      "nav.skillSources": "Skill sources",
      "actions.short.create": "Create",
      "actions.short.install": "Install",
      "actions.short.add": "Add",
      "actions.short.import": "Import",
      "action.copy": "Copy",
      "action.dismiss": "Dismiss",
      "preview.view.rendered": "Preview",
      "preview.view.source": "Source",
      "preview.footnotes": "Footnotes",
      "form.more": "More options",
      "import.about": "What is scanned and how import works",
      "mcp.search": "Search servers or tools…",
      "mcp.noMatch": "No MCP server matches “{query}”",
      "mcp.state.idle": "Loaded, no tools",
      "mcp.state.waiting": "Needs authorization",
      "mcp.enableNamed": "Enable {name}",
      "mcp.disableNamed": "Disable {name}",
      "mcp.restart": "Reconnect",
      "mcp.managedShort": "managed by DSH",
      "mcp.managed": "Maintained by DSH’s built-in MCP manager and read-only here. Change it in DSH settings or the mcp-manager entry.",
      "error.copy-failed": "The clipboard is unavailable. Select the path and copy it manually.",
      "mcp.legacy": "{count} MCP entries written by an earlier version never took effect ({duplicates} duplicates). Repair rewrites them in the correct form and loads them; duplicates are removed.",
      "mcp.repair": "Repair and load",
      "error.mcp-not-applied": "The configuration was written but DSH did not load the server, so the change was undone. Refresh and retry, or check the DSH log.",
      "error.nothing-to-repair": "Nothing needs repair.",
      "actions.label": "Actions",
      "actions.createSkill": "Create skill",
      "actions.installSkill": "Install skill",
      "actions.importSkills": "Import skills from agents",
      "actions.addMcp": "Add MCP server",
      "actions.importMcp": "Import MCP servers from agents",
      "import.title.skills": "Import skills from other agents",
      "import.title.mcp": "Import MCP servers from other agents",
      "import.title.both": "Import from other agents",
      "import.hint.skills": "Reads (never writes) the skill folders of Claude Code (with installed plugins), Codex, Cursor, Gemini CLI, OpenCode, Windsurf and GitHub Copilot, plus the same folders in the current project when a session is open. Pick an agent; its skills are grouped by location.",
      "import.hint.mcp": "Reads (never writes) the MCP configs of Claude Code, Claude Desktop, Cursor, Codex, Gemini CLI, VS Code and Windsurf, plus project configs when a session is open. Pick an agent; its servers are grouped by config location.",
      "import.hint.both": "Reads (never writes) other local agents’ skills and MCP configs. Pick an agent; its Skills and MCP items are imported together.",
      "import.notice.skills": "Copy creates an independent copy in a DSH skill folder; Link creates a symlink that follows the source. Other agents’ files are never modified.",
      "import.notice.mcp": "Source configs are re-read on the host: ${VAR} references become !!js expressions and other values (including “Literal values”) are written to the DSH configuration as-is (mode 600). Source files are never modified.",
      "import.notice.both": "Skills: Copy makes an independent copy, Link follows the source. MCP: source configs are re-read on the host; ${VAR} references become !!js expressions and other values are written as-is (mode 600). Other agents’ files are never modified.",
      "import.selectedSkills": "{count} skills selected",
      "import.selectedMcp": "{count} MCP servers selected",
      "import.navImportable": "{count}/{total} importable",
      "nav.skills": "Skills",
      "nav.mcp": "MCP",
      "nav.mcpServers": "MCP servers",
      "nav.mcpRunning": "{count} running",
      "import.navSkills": "Skills {count} importable",
      "import.navMcp": "MCP {count} importable",
      "import.none": "Nothing here",
      "import.scanning": "Scanning other local agents…",
      "import.selected": "{skills} skills, {mcp} MCP servers selected",
      "import.skillOptions": "Applies to skills only",
      "import.skillScope": "Save skills to",
      "import.skillMode": "Skill method",
      "discover.loc.userConfig": "User config",
      "discover.loc.user": "User folder",
      "discover.loc.plugin": "Plugin {name}",
      "discover.loc.builtin": "Built-in",
      "discover.loc.project": "This project",
      "discover.loc.local": "This project (private)",
      "discover.agents": "Agents",
      "discover.noAgents": "No other agent configurations found",
      "discover.missing": "Not found: {agents}",
      "discover.separator": ", ",
      "discover.alsoIn": "Also in {agents}",
      "discover.none": "Nothing found",
      "discover.selectAgent": "Select all in {agent}",
      "discover.clearAgent": "Clear {agent}",
      "discover.scanning": "Scanning other agents’ skills…",
      "discover.error": "Scan failed: {error}",
      "discover.present": "In DSH",
      "discover.conflict": "DSH has a different skill with this name",
      "discover.variants": "{count} versions",
      "discover.onlyNew": "Importable only",
      "discover.mode.copy": "Copy",
      "discover.mode.link": "Link",
      "discover.modeHint": "Copy creates an independent copy in a DSH skill folder, including scripts and resources. Link creates a symlink that follows the source; it stops working if the source is removed or uninstalled. Other agents’ files are never modified.",
      "discover.close": "Done",
      "discover.failed": "Import failed: {error}",
      "discover.imported": "Imported {count} skills: {names}",
      "error.unknown-skill-candidate": "The source changed. Scan again.",
      "error.invalid-skill": "This skill cannot be loaded, so it cannot be imported.",
      "mcp.discovering": "Scanning local MCP configurations…",
      "mcp.discoverError": "Scan failed: {error}",
      "mcp.imported": "Already in DSH: {name}",
      "mcp.sseUnsupported": "SSE transport not supported",
      "mcp.invalidSource": "Unrecognized config",
      "mcp.sourceDisabled": "Disabled at source (imported disabled)",
      "mcp.literalValues": "Literal values",
      "mcp.pick": "Select {name}",
      "mcp.importAs": "Import as",
      "mcp.importSelected": "Import selected ({count})",
      "error.nothing-to-import": "Select servers to import first.",
      "error.unknown-mcp-candidate": "The source configuration changed. Scan again.",
      "error.mcp-transport-unsupported": "This server uses a transport DSH does not support.",
      "error.mcp-already-imported": "This server is already in DSH.",
      "mcp.create": "Add MCP server",
      "mcp.edit": "Edit",
      "mcp.editTitle": "Edit MCP server",
      "mcp.save": "Save and apply",
      "mcp.formHint": "Each server is one MCP client entry in the profile configuration. Saving reloads the configuration immediately; its tools appear to the model as mcp__<name>__<tool>.",
      "mcp.serverName": "Server name",
      "mcp.serverNameHint": "1–32 letters, digits, underscores or hyphens. Used as the tool-name prefix and must be unique.",
      "mcp.transport": "Transport",
      "mcp.transport.stdio": "Local command (stdio)",
      "mcp.transport.streamable-http": "Remote service (HTTP)",
      "mcp.command": "Command",
      "mcp.commandHint": "Runs on the DSH host, e.g. npx, uvx or an absolute executable path.",
      "mcp.args": "Arguments (one per line)",
      "mcp.argsHint": "Split by line without a shell; no quoting needed.",
      "mcp.env": "Environment (KEY=VALUE per line)",
      "mcp.envHint": "Values starting with \"!!js \" are saved as expressions, e.g. !!js process.env.GITHUB_TOKEN, so secrets stay out of the file.",
      "mcp.cwd": "Working directory (optional)",
      "mcp.url": "Endpoint URL",
      "mcp.headers": "Headers (Name: Value per line)",
      "mcp.headersHint": "\"!!js \" expressions are supported too.",
      "mcp.timeout": "Per-call timeout (ms, optional)",
      "mcp.timeoutHint": "Defaults to 60000.",
      "mcp.secretHint": "Saved in the active profile’s cordis.patch.yml (mode 600). Prefer !!js process.env.XXX over literal tokens.",
      "mcp.tools": "{count} tools",
      "mcp.toolsTitle": "Tools ({count})",
      "mcp.noTools": "The server is loaded but exposes no tools; the connection may have failed. Check the command or URL and the DSH log.",
      "mcp.toolsUnavailable": "The server is not running, so no tools are available.",
      "mcp.empty": "No MCP servers configured yet.",
      "mcp.placeholder": "Pick an MCP server to see its details",
      "mcp.back": "← Back to servers",
      "mcp.state.active": "Running",
      "mcp.state.failed": "Failed",
      "mcp.state.disabled": "Disabled",
      "mcp.state.stopped": "Not running",
      "mcp.state.loading": "Starting",
      "mcp.delete": "Delete",
      "mcp.deleteConfirm": "Confirm delete",
      "mcp.confirmDelete": "Delete MCP server “{name}”? Its entry is removed from the configuration and the connection closes.",
      "mcp.readOnly": "Provided by a bundle or another configuration layer; read-only here. Use Plugins to enable or disable it.",
      "mcp.diagnostic": "Startup failed: {error}",
      "mcp.meta.transport": "Transport",
      "mcp.meta.url": "URL",
      "mcp.meta.command": "Command",
      "mcp.meta.cwd": "Directory",
      "mcp.meta.env": "Env",
      "mcp.meta.headers": "Headers",
      "mcp.meta.timeout": "Timeout",
      "mcp.meta.id": "Entry ID",
      "mcp.loading": "Loading MCP servers…",
      "mcp.loadError": "Could not load MCP servers: {error}",
      "mcp.restartOnly": "Hot reload is off: saved changes apply after restarting DSH",
      "mcp.unavailable": "The active profile configuration cannot be read",
      "mcp.savedLive": "Saved and reloaded",
      "mcp.savedRestart": "Saved; applies after restarting DSH",
      "error.invalid-server-name": "Use 1–32 letters, digits, underscores or hyphens for the server name.",
      "error.duplicate-server-name": "An MCP server with this name already exists.",
      "error.invalid-mcp-transport": "Choose a transport.",
      "error.mcp-command-required": "Enter the command to run.",
      "error.invalid-mcp-args": "Invalid arguments.",
      "error.invalid-mcp-env": "Invalid environment: one KEY=VALUE per line, KEY of letters, digits and underscores.",
      "error.invalid-mcp-cwd": "Invalid working directory.",
      "error.invalid-mcp-url": "Enter a valid http:// or https:// URL.",
      "error.invalid-mcp-headers": "Invalid headers: one Name: Value per line.",
      "error.invalid-mcp-timeout": "Timeout must be an integer between 1000 and 3600000 ms.",
      "error.unknown-mcp-server": "This MCP server no longer exists. Refresh.",
      "error.mcp-server-read-only": "This server is not defined by the active profile and cannot be changed here.",
      "error.unsupported-patch-format": "The configuration file is not a block YAML list and cannot be edited safely.",
      "error.profile-unavailable": "This host has no editable profile configuration.",
      "error.invalid-mcp-action": "Unsupported action.",
      "error.invalid-mcp-config": "Invalid MCP configuration.",
      "skill.create": "Create skill",
      "skill.install": "Install skill",
      "skill.createHint": "Define when to use the skill and its instructions. Save it as a ready-to-use SKILL.md.",
      "skill.installHint": "Import an existing skill with its scripts, references and other resources.",
      "skill.name": "Skill name",
      "skill.nameHint": "Up to 64 lowercase letters, digits and hyphens.",
      "skill.description": "Description",
      "skill.descriptionPlaceholder": "Describe what the skill does and when to use it.",
      "skill.instructions": "Instructions (Markdown)",
      "skill.instructionsPlaceholder": "# Steps\n\n1. Understand the input and goal\n2. Execute the task\n3. Check and present the result",
      "skill.sourceType": "Installation source",
      "skill.local": "Local folder / file",
      "skill.github": "GitHub",
      "skill.localSource": "Local path",
      "skill.githubSource": "GitHub URL",
      "skill.localHint": "Absolute or ~/ path on the machine running DSH. Use a folder containing SKILL.md or a standalone Markdown skill.",
      "skill.githubHint": "Public repository, skill folder or SKILL.md URL. For repositories with multiple skills, specify one skill directory.",
      "skill.directory": "Skill directory in repository (optional)",
      "skill.ref": "Branch / tag / commit (optional)",
      "skill.defaultRef": "URL revision or default branch",
      "skill.scope": "Save to",
      "skill.project": "Current project",
      "skill.user": "User-wide",
      "skill.scopeHint": "Project skills are discoverable by this project’s sessions; user skills by all your projects.",
      "skill.cancel": "Back to list",
      "skill.working": "Writing skill…",
      "skill.created": "Created {name}",
      "skill.installed": "Installed {name}",
      'skill.delete': 'Delete skill',
      'skill.deleteTitle': 'Delete “{name}”?',
      'skill.deleteBundle': 'This permanently deletes the skill directory, including scripts, references and other files.',
      'skill.deleteFlat': 'This permanently deletes this Markdown skill file.',
      'skill.deleteLink': 'Only the symlink in the skill directory is removed. Its target files are kept.',
      'skill.deleteConfirm': 'Confirm skill deletion',
      'skill.deleting': 'Deleting…',
      'skill.deleted': 'Deleted {name}',
      'error.delete-source-forbidden': 'Only skills in DSH-exclusive directories can be deleted. Shared and custom sources are protected.',
      'error.invalid-skill-target': 'Invalid skill file details. Refresh and try again.',
      'error.skill-changed': 'The skill file changed. Go back and refresh the list before confirming deletion again.',
      'error.skill-not-found': 'The skill file no longer exists. Go back and refresh the list.',
      "error.invalid-skill-name": "Use 1–64 lowercase letters, digits and hyphens, with no leading or trailing hyphen.",
      "error.missing-instructions": "Instructions are required; imported SKILL.md bodies must also be nonempty.",
      "error.missing-description": "A valid skill description is required.",
      "error.skill-already-exists": "A skill or directory with this name already exists. Rename it or check the existing skill. No files were overwritten.",
      "error.missing-frontmatter": "SKILL.md needs metadata between --- fences, including name and description.",
      "error.skill-too-large": "SKILL.md must be at most 1 MB.",
      "error.bundle-too-large": "Skill limit exceeded: 256 files, 16 MB total, 4 MB per resource.",
      "error.install-source-required": "Enter an installation source.",
      "error.absolute-source-required": "Use an absolute local path or a path starting with ~/.",
      "error.source-symlink": "The bundle contains symbolic links or submodules. Use a folder with regular files.",
      "error.unsafe-target-directory": "The destination is a symlink or is not a directory.",
      "error.skill-markdown-required": "Single-file installation requires a Markdown skill file.",
      "error.unsupported-source-entry": "The skill contains an unsupported file type.",
      "error.invalid-github-url": "Enter an https://github.com URL for a public repository, skill directory or SKILL.md.",
      "error.invalid-skill-directory": "Use a relative repository directory without .. components.",
      "error.invalid-github-ref": "Invalid branch, tag or commit.",
      "error.github-not-found": "Public repository or revision not found. Check the URL and branch.",
      "error.github-rate-limit": "GitHub rate limit reached. Please retry later.",
      "error.github-timeout": "GitHub download timed out. Check your connection and retry.",
      "error.github-download-failed": "GitHub download failed. Check your connection and retry.",
      "error.github-tree-too-large": "The repository tree is too large to read completely.",
      "error.skill-directory-required": "SKILL.md was not found here. Specify a directory containing SKILL.md.",
      "error.ENOENT": "Path or SKILL.md not found. Check the source.",
      "error.EACCES": "Permission denied when reading the source or writing the destination (EACCES).",
      "error.EPERM": "The system denied access to the source or destination.",
      "error.EROFS": "The destination is read-only. Choose another location.",
      "error.ENOSPC": "The destination disk is full.",
      "error.ELOOP": "The path contains an unreadable symbolic link.",
      "error.ERR_ENCODING_INVALID_ENCODED_DATA": "SKILL.md must use valid UTF-8 encoding.",
      "search.clear": "Clear search",
      "search.results": "{count} results",
      "preview.back": "← Back to skills",
      "feedback.saving": "Saving…",

      'entry.label': 'Skills & MCP',
      'action.refresh': 'Refresh',
      'action.refreshing': 'Refreshing',
      'action.cancel': 'Cancel',
      'action.copyPath': 'Copy path',
      'action.copied': 'Copied',
      'action.retry': 'Retry',
      'action.failed': 'Action failed: {error}',
      'status.loading': 'Loading skills…',
      'status.error': 'Could not load skills: {error}',
      'source.projectRoot': 'Project',
      'source.userRoot': 'User',
      'source.project-dsh': 'Project · .dsh/skills',
      'source.project-agents': 'Project · .agents/skills',
      'source.user-dsh': 'User · ~/.dsh/skills',
      'source.user-agents': 'User · ~/.agents/skills',
      'source.custom': 'Custom · {label}',
      'source.missing': 'Directory not found',
      'source.unreadable': 'Directory unreadable ({error})',
      'bucket.dsh': 'DSH-only skills',
      'bucket.dsh.hint': 'Loaded by DSH alone (.dsh/skills)',
      'bucket.shared': 'Shared skills',
      'bucket.shared.hint': 'Shared with other local agents (.agents/skills)',
      'bucket.custom': 'Custom roots',
      'bucket.custom.hint': 'Extra skill roots this deployment configured',
      'list.search': 'Search skills…',
      'list.empty': 'No skills in this source',
      'list.noMatch': 'No skill matches “{query}”',
      'badge.effective': 'Active',
      'badge.shadowed': 'Shadowed by {source}',
      'badge.userOff': 'Model only',
      'badge.invalid': 'Not loadable',
      'badge.symlink': 'Symlink',
      'badge.flat': 'Single file',
      'badge.diskOff': 'Disabled',
      'switch.hintShadowed': 'This copy is shadowed by {source}; selecting it does not replace the winning copy',
      'preview.placeholder': 'Pick a skill to preview it',
      'preview.whenToUse': 'When to use',
      'preview.source': 'Source',
      'preview.path': 'File',
      'preview.updated': 'Updated',
      'preview.content': 'SKILL.md content',
      'preview.loading': 'Loading content…',
      'preview.error': 'Could not load content: {error}',
      'preview.truncated': 'Body truncated for preview.',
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

    /**
     * Readable text for one host error code.
     * @param {string} code - the error code.
     * @returns {string} the explanation.
     */
    function errorText(code) {
      const key = 'error.' + String(code)
      const text = t(key)
      return text === key ? String(code) : text
    }

    /* -------------------------------------------------------------- *
     * Pure helpers
     * -------------------------------------------------------------- */

    /** Bucket order shown in the source column. */
    const BUCKET_ORDER = ['shared', 'dsh', 'custom']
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
     * Whether one skill matches a search box.
     * @param {object} skill - catalog skill row.
     * @param {string} needle - lowercased search text.
     * @returns {boolean} true on a match.
     */
    function matchesQuery(skill, needle) {
      if (needle === '') return true
      return (skill.name + ' ' + (skill.description ?? '')).toLowerCase().includes(needle)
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
      return skills
        .filter((skill) => matchesQuery(skill, needle))
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source))
    }

    /**
     * Badges describing one skill row.
     * @param {object} skill - skill row.
     * @returns {{ text: string, tone: string }[]} the badges.
     */
    function skillBadges(skill, { exceptionsOnly = false } = {}) {
      const badges = []
      if (!skill.valid) badges.push({ text: t('badge.invalid'), tone: 'error' })
      else if (skill.shadowedBy !== null && skill.shadowedBy !== undefined) {
        badges.push({ text: t('badge.shadowed', { source: skill.shadowedBy }), tone: 'warn' })
      } else if (skill.effective && !exceptionsOnly) badges.push({ text: t('badge.effective'), tone: 'ok' })
      if (skill.valid && skill.modelInvocable === false) badges.push({ text: t('badge.diskOff'), tone: 'muted' })
      if (skill.valid && skill.modelInvocable && !skill.userInvocable) badges.push({ text: t('badge.userOff'), tone: 'muted' })
      if (skill.format === 'flat') badges.push({ text: t('badge.flat'), tone: 'muted' })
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

    /** The sidebar entry and page glyph. */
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

    /** The MCP glyph: a plug. */
    function PlugGlyph(size) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7,
        strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('path', { d: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4' }))
    }

    /** Small action glyphs for the toolbar pills. */
    function ActionGlyph(d) {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d }))
    }
    const PlusGlyph = () => ActionGlyph('M12 5v14M5 12h14')
    const DownloadGlyph = () => ActionGlyph('M12 4v11M7 10l5 5 5-5M5 20h14')
    const ImportGlyph = () => ActionGlyph('M4 7h11M11 3l4 4-4 4M20 17H9M13 13l-4 4 4 4')

    /** The search glyph used by the discovery pill. */
    function SearchGlyph() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('circle', { cx: 10.5, cy: 10.5, r: 6.5 }), h('path', { d: 'm16 16 5 5' }))
    }

    /** The refresh glyph used by the page-head pill. */
    function RefreshGlyph() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('path', { d: 'M20 7v5h-5M4 17v-5h5M6.1 7a7 7 0 0 1 11.6-1L20 9M4 15l2.3 3A7 7 0 0 0 17.9 17' }))
    }

    /* -------------------------------------------------------------- *
     * Presentation — shared pieces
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

    /** A two-state switch with an accessible name. */
    function Switch({ checked, label, disabled, onChange }) {
      return h('button', { type: 'button', role: 'switch', className: 'dsm_switch', 'aria-checked': checked, 'aria-label': label, title: label,
        // Not `disabled`: that would drop keyboard focus for the length of a save.
        'aria-disabled': disabled || undefined,
        onClick: event => { event.stopPropagation(); if (!disabled) onChange(!checked) } })
    }

    /** Placeholder rows while the first load runs. */
    function Skeleton(label) {
      return h('div', { className: 'dsm_skeleton', role: 'status' }, h('span', { className: 'dsm_srOnly' }, label),
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(index => h('i', { key: index, 'aria-hidden': true })))
    }

    /** SKILL.md without its frontmatter, which the page already shows as fields. */
    function markdownBody(text) {
      return String(text ?? '').replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, '').trim()
    }

    /** A document the host renderer cannot draw is shown as source instead. */
    const DocumentBoundary = react.Component === undefined ? null : class extends react.Component {
      constructor(props) { super(props); this.state = { failed: false } }
      static getDerivedStateFromError() { return { failed: true } }
      render() { return this.state.failed ? this.props.fallback : this.props.children }
    }

    /** SKILL.md, rendered by default with a source view beside it. */
    function SkillDocument({ content }) {
      const [view, setView] = useState('rendered')
      const canRender = MarkdownText !== undefined && DocumentBoundary !== null
      const source = h('pre', { className: 'dsm_source' }, content)
      const rendered = canRender && view === 'rendered'
      return h('div', { className: 'dsm_content' },
        h('div', { className: 'dsm_bodyHead' },
          h('p', { className: 'dsm_sectionLabel' }, 'SKILL.md'),
          canRender ? h('div', { className: 'dsm_tabs', role: 'group', 'aria-label': t('preview.content') }, ['rendered', 'source'].map(id => h('button', {
            key: id, type: 'button', className: 'dsm_tab', 'data-on': view === id, 'aria-pressed': view === id, onClick: () => setView(id),
          }, t('preview.view.' + id)))) : null),
        rendered
          ? h(DocumentBoundary, { fallback: source }, h('div', { className: 'dsm_doc' }, h(MarkdownText, {
            text: markdownBody(content), omitHtml: true,
            labels: { code: { copyLabel: t('action.copy'), copiedLabel: t('action.copied') }, footnotes: t('preview.footnotes') },
          })))
          : source)
    }

    /** Additive skill form; entered values live in the panel until success/cancel. */
    function SkillAddForm({ draft, onChange, onCancel, onSubmit, busy, error, data, hasSession }) {
      const create = draft.mode === 'create'
      const root = data?.groups?.find(row => row.id === (draft.scope === 'project' ? 'project-dsh' : 'user-dsh'))?.root
      const field = (name, label, props = {}, hint) => h('label', { key: name },
        label,
        h(props.rows ? 'textarea' : 'input', { className: 'dsm_input', name, value: draft[name], ...props, onChange: event => onChange(name, event.target.value) }),
        hint ? h('small', null, hint) : null)
      return h('div', { className: 'dsm_addBody' }, h('form', {
        className: 'dsm_addForm', 'aria-label': t('skill.' + draft.mode), 'aria-busy': busy,
        onSubmit: event => { event.preventDefault(); if (!busy) onSubmit() },
      },
      h('div', null, h('h3', null, t('skill.' + draft.mode)), h('p', null, t('skill.' + draft.mode + 'Hint'))),
      h('fieldset', { disabled: busy },
        !create ? h('div', { className: 'dsm_tabs', 'aria-label': t('skill.sourceType') }, ['local', 'github'].map(kind => h('button', {
          type: 'button', key: kind, className: 'dsm_tab', 'data-on': draft.kind === kind, 'aria-pressed': draft.kind === kind,
          onClick: () => onChange('kind', kind),
        }, t('skill.' + kind)))) : null,
        create ? field('name', t('skill.name'), { required: true, pattern: '[a-z0-9]+(-[a-z0-9]+)*', maxLength: 64, placeholder: 'my-skill', autoFocus: true }, t('skill.nameHint')) :
          field(draft.kind === 'local' ? 'localSource' : 'githubSource', t('skill.' + draft.kind + 'Source'), { required: true, maxLength: 4096, autoFocus: true, placeholder: draft.kind === 'local' ? '~/Downloads/my-skill' : 'https://github.com/owner/repo/tree/main/skills/my-skill' }, t('skill.' + draft.kind + 'Hint')),
        !create && draft.kind === 'github' ? h('div', { className: 'dsm_addGrid' },
          field('directory', t('skill.directory'), { placeholder: 'skills/my-skill' }),
          field('ref', t('skill.ref'), { placeholder: t('skill.defaultRef') })) : null,
        h('label', null, t('skill.scope'), h('select', { className: 'dsm_input', name: 'scope', value: draft.scope, onChange: event => onChange('scope', event.target.value) },
          h('option', { value: 'project', disabled: !hasSession }, t('skill.project')), h('option', { value: 'user' }, t('skill.user'))),
          h('small', null, root ? root + '/' + (create && draft.name ? draft.name : '<skill-name>') + '/SKILL.md' : '')),
        create ? field('description', t('skill.description'), { required: true, maxLength: 4096, rows: 2, placeholder: t('skill.descriptionPlaceholder') }) : null,
        create ? field('instructions', t('skill.instructions'), { required: true, rows: 8, placeholder: t('skill.instructionsPlaceholder') }) : null),
      h('div', { className: 'dsm_notice' }, t('skill.scopeHint')),
      error ? h('div', { className: 'dsm_addError', role: 'alert' }, errorText(error)) : null,
      h('div', { className: 'dsm_addActions' },
        h('button', { type: 'button', className: 'dsm_miniButton', disabled: busy, onClick: onCancel }, t('skill.cancel')),
        h('button', { type: 'submit', className: 'dsm_miniButton', 'data-tone': 'primary', disabled: busy }, busy ? t('skill.working') : t('skill.' + draft.mode)))))
    }

    /** Small, decorative glyphs for source categories and directory scopes. */
    function SourceGlyph(kind) {
      const paths = {
        all: 'M3 3h6v6H3z M15 3h6v6h-6z M3 15h6v6H3z M15 15h6v6h-6z',
        category: 'm12 3 9 5-9 5-9-5z M3 12l9 5 9-5 M3 16l9 5 9-5',
        project: 'M3 7h6l2-3h5l2 3h3v13H3z M3 11h18',
        user: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a8 6 0 0 1 16 0v2',
        folder: 'M3 5h6l2 3h10v12H3z',
      }
      return h('svg', { className: 'dsm_sourceIcon', viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('path', { d: paths[kind] ?? paths.folder }))
    }

    /**
     * The source column of the catalog tab: native disclosures over root lists.
     * @param {{ data: object, selected: string, onSelect: Function }} props - props.
     * @returns {object} the element.
     */
    function SourceColumn({ data, selected, onSelect, mcp }) {
      const buckets = buildBuckets(data?.groups)
      const total = data?.totals?.skills ?? 0
      // Section headers are the "everything" entries: Skills lists every skill,
      // MCP servers lists every server. Sources nest under Skills.
      const header = (key, icon, label, count, on, onClick, note) => h('button', {
        key, type: 'button', className: 'dsm_navHeader', 'data-nav': key, 'data-on': on,
        'aria-current': on ? 'true' : undefined, onClick,
      },
      h('span', { className: 'dsm_navHeaderIcon' }, icon),
      // Name and status stack, so the name keeps the full width of the row.
      h('span', { className: 'dsm_navHeaderText' },
        h('span', { className: 'dsm_navHeaderName' }, label),
        note ? h('span', { className: 'dsm_navHeaderNote' }, note) : null),
      h('span', { className: 'dsm_sourceCount' }, count))
      return h('nav', { className: 'dsm_sources', 'aria-label': t('entry.label') },
        header('skills', SparkGlyph(15), t('nav.skills'), String(total), selected === 'all', () => onSelect('all')),
        // A three-level tree: Skills > category > directory. Each level is
        // indented under a guide line that drops from its parent's glyph.
        buckets.length === 0 ? null : h('div', { key: 'skill-sources', className: 'dsm_navChildren', role: 'group', 'aria-label': t('nav.skillSources') },
        buckets.map((bucket) => h('details', { key: bucket.id, className: 'dsm_bucket', open: true,
          'data-on': bucket.groups.some((group) => group.id === selected) },
        h('summary', { className: 'dsm_bucketSummary', title: t('bucket.' + bucket.id + '.hint'),
          'aria-label': t('bucket.' + bucket.id) + ' (' + bucket.count + ')' },
        h('svg', { className: 'dsm_bucketChevron', viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor',
          strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'm2 4 4 4 4-4' })),
        h('span', { className: 'dsm_bucketTitle' }, t('bucket.' + bucket.id)),
        h('span', { className: 'dsm_sourceCount' }, String(bucket.count))),
        h('ul', { className: 'dsm_sourceBranches', 'aria-label': t('bucket.' + bucket.id) },
          bucket.groups.map((group) => h('li', { key: group.id, className: 'dsm_sourceBranch', 'data-on': selected === group.id },
          h('button', {
            type: 'button',
            className: 'dsm_sourceRow',
            'data-on': selected === group.id,
            'aria-current': selected === group.id ? 'true' : undefined,
            'aria-label': sourceLabel(group) + ' (' + (group.counts?.total ?? 0) + ')'
              + (group.readable === false ? ' — ' + t('source.unreadable', { error: group.error ?? '' })
                : group.exists === false ? ' — ' + t('source.missing') : ''),
            title: group.root ?? undefined,
            onClick: () => onSelect(group.id),
          },
          SourceGlyph(group.scope),
          h('span', { className: 'dsm_sourceText' },
            h('span', { className: 'dsm_sourceName' }, group.scope === 'project' ? t('source.projectRoot')
              : group.scope === 'user' ? t('source.userRoot') : (group.label ?? sourceLabel(group))),
            group.readable === false
              ? h('span', { className: 'dsm_sourceNote' }, t('source.unreadable', { error: group.error ?? '' }))
              : group.exists === false ? h('span', { className: 'dsm_sourceNote' }, t('source.missing')) : null),
          h('span', { className: 'dsm_sourceCount' }, String(group.counts?.total ?? 0))))))))),
        mcp ? header('mcp', PlugGlyph(15), t('nav.mcpServers'), mcp.count === null ? '…' : String(mcp.count), selected === MCP_SOURCE,
          () => onSelect(MCP_SOURCE), mcp.count ? t('nav.mcpRunning', { count: mcp.running }) : null) : null)
    }

    /** Search with an explicit clear action and local Escape handling. */
    function SearchField({ query, onQuery, placeholder = t('list.search'), hint = false }) {
      return h('div', { key: 'search', className: 'dsm_searchField' },
        h('svg', { className: 'dsm_searchIcon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, 'aria-hidden': true },
          h('circle', { cx: 10.5, cy: 10.5, r: 6.5 }), h('path', { d: 'm16 16 5 5' })),
        h('input', {
          className: 'dsm_search', type: 'search', value: query,
          placeholder, 'aria-label': placeholder,
          onChange: (event) => onQuery(event.target.value),
          onKeyDown: (event) => {
            if (event.key === 'Escape' && query) { event.stopPropagation(); onQuery('') }
          },
        }),
        query ? h('button', { type: 'button', className: 'dsm_searchClear', 'aria-label': t('search.clear'),
          onClick: (event) => { onQuery(''); event.currentTarget.parentElement.querySelector('input')?.focus() } }, '×') : hint ? h('kbd', { className: 'dsm_kbd', 'aria-hidden': true }, /Mac|iP/.test(globalThis.navigator?.platform ?? '') ? '⌘K' : 'Ctrl K') : null)
    }

    /** Catalog rows show what each SKILL.md declares. */
    function SkillListColumn({ skills, query, onQuery, selectedId, onSelect }) {
      return h('div', { className: 'dsm_list' },
        SearchField({ query, onQuery, hint: true }),
        query.trim() === '' ? null : h('div', { className: 'dsm_resultCount', role: 'status' }, t('search.results', { count: skills.length })),
        h('div', { key: 'scroll', className: 'dsm_listScroll' },
          skills.length === 0
            ? h('p', { className: 'dsm_status' }, query.trim() === '' ? t('list.empty') : t('list.noMatch', { query }))
            : skills.map((skill) => h('div', {
              key: skill.id,
              className: 'dsm_skillRow',
              'data-on': selectedId === skill.id,
              'data-off': skill.valid && skill.modelInvocable === false ? true : undefined,
            },
            h('button', {
              key: 'pick',
              type: 'button',
              className: 'dsm_skillPick',
              onClick: () => onSelect(skill),
            },
            h('span', { className: 'dsm_skillHeading' },
              h('span', { className: 'dsm_skillName', title: skill.name }, skill.name),
              h('span', { className: 'dsm_badges' }, skillBadges(skill, { exceptionsOnly: true }).map((badge, index) => Badge({ ...badge, index })))),
            h('span', { className: 'dsm_skillDesc' }, skill.valid ? (skill.description || '—') : reasonText(skill.reason)))))))
    }

    /**
     * The preview column. Everything interactive is passed in;
     * the page owns all state.
     * @param {object} props - skill, detail, source row and the controls.
     * @returns {object} the element.
     */
    function PreviewColumn({ skill, detail, group, onCopyPath, copied, onBack, onDelete, busy }) {
      if (skill === null || skill === undefined) {
        return h('div', { className: 'dsm_preview' }, h('div', { className: 'dsm_empty' }, h('span', { className: 'dsm_headGlyph' }, SparkGlyph(32)), h('p', null, t('preview.placeholder'))))
      }
      const meta = (key, label, ...value) => h('div', { key, className: 'dsm_metaRow' },
        h('dt', { className: 'dsm_metaKey' }, label), h('dd', { className: 'dsm_metaValue', style: { margin: 0 } }, value))
      const body = detail === null || detail === undefined || detail.status === 'loading'
        ? Skeleton(t('preview.loading'))
        : detail.status === 'error'
          ? h('p', { className: 'dsm_status dsm_statusError' }, t('preview.error', { error: errorText(detail.error) }))
          : [
              detail.truncated ? h('p', { key: 'trunc', className: 'dsm_notice', style: { margin: '0 0 12px' } }, t('preview.truncated')) : null,
              h(SkillDocument, { key: skill.id, content: detail.content }),
            ]
      return h('div', { className: 'dsm_preview' },
        h('div', { key: 'head', className: 'dsm_previewHead' },
          h('button', { type: 'button', className: 'dsm_button dsm_previewBack', onClick: onBack }, t('preview.back')),
          h('div', { className: 'dsm_previewTitleRow' },
            h('h3', { className: 'dsm_previewTitle' }, skill.name,
              h('span', { className: 'dsm_badges' }, skillBadges(skill, { exceptionsOnly: true }).map((badge, index) => Badge({ ...badge, index })))),
            h('div', { className: 'dsm_rowActions' },
              onDelete && skill.path && skill.origin === 'dsh' && ['project-dsh', 'user-dsh'].includes(skill.source)
                ? h('button', { type: 'button', className: 'dsm_miniButton', 'data-tone': 'danger',
                    'data-skill-action': 'delete', disabled: busy, onClick: () => onDelete(skill) }, t('skill.delete')) : null)),
          skill.shadowedBy === null || skill.shadowedBy === undefined
            ? null
            : h('p', { className: 'dsm_notice' }, t('switch.hintShadowed', { source: skill.shadowedBy })),
          skill.valid
            ? (skill.description === '' ? null : h('p', { className: 'dsm_previewDesc' }, skill.description))
            : h('p', { className: 'dsm_notice dsm_noticeError' }, reasonText(skill.reason)),
          h('dl', { className: 'dsm_meta' },
            skill.whenToUse ? meta('when', t('preview.whenToUse'), skill.whenToUse) : null,
            meta('source', t('preview.source'), group === null || group === undefined ? skill.source : sourceLabel(group)),
            typeof skill.path === 'string' ? [
              meta('path', t('preview.path'), h('span', { key: 'value', className: 'dsm_mono' }, skill.path),
                h('button', { key: 'copy', type: 'button', className: 'dsm_button', onClick: onCopyPath }, copied ? t('action.copied') : t('action.copyPath'))),
              meta('meta', t('preview.updated'), formatTime(skill.updatedAt) + ' · ' + formatBytes(skill.bytes)),
            ] : null)),
        h('div', { key: 'body', className: 'dsm_previewBody' }, body))
    }

    /**
     * Every skill this agent can reach, by source, with its SKILL.md. Pure — the
     * page owns the state.
     * @param {object} props - view props.
     * @returns {object} the element.
     */
    function CatalogView(props) {
      const {
        data, selectedSource, onSelectSource, query, onQuery, selectedSkill, onSelectSkill,
        detail, onCopyPath, copied, busy, mcpNav,
      } = props
      const skills = visibleSkills(data, selectedSource, query)
      const sourceRow = selectedSkill === null || selectedSkill === undefined
        ? null
        : (data?.groups ?? []).find((row) => row.id === selectedSkill.source) ?? null
      return h('div', { className: 'dsm_body', 'data-preview': !!selectedSkill },
        SourceColumn({ data, selected: selectedSource, onSelect: onSelectSource, mcp: mcpNav }),
        SkillListColumn({
          skills,
          query,
          onQuery,
          selectedId: selectedSkill?.id ?? null,
          onSelect: onSelectSkill,
        }),
        PreviewColumn({
          onBack: props.onBack,
          onDelete: props.onDelete,
          busy,
          skill: selectedSkill ?? null,
          detail,
          group: sourceRow,
          onCopyPath,
          copied,
        }))
    }

    /* -------------------------------------------------------------- *
     * Page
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
     * POST JSON to one of this plugin's routes.
     * @param {string} url - request url.
     * @param {object} body - JSON body.
     * @returns {Promise<object>} the parsed payload.
     */
    async function postJson(url, body) {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
      })
      let payload = null
      try {
        payload = await response.json()
      } catch { /* keep payload null and report the status */ }
      if (!response.ok || payload?.ok !== true) {
        throw new Error(String(payload?.error ?? response.status))
      }
      return payload
    }

    /** A pinned file identity keeps confirmation independent of later catalog updates. */
    function SkillDeleteForm({ skill, busy, error, onCancel, onConfirm }) {
      const cancelRef = useRef(null)
      useEffect(() => { cancelRef.current?.focus() }, [])
      const path = skill.format === 'bundle' ? skill.path.replace(/[/\\]SKILL\.md$/, '') : skill.path
      return h('div', { className: 'dsm_addBody' },
        h('form', { className: 'dsm_addForm dsm_deleteForm', 'aria-label': t('skill.delete'), 'aria-busy': busy,
          onSubmit: event => { event.preventDefault(); if (!busy) onConfirm() } },
        h('h3', null, t('skill.deleteTitle', { name: skill.name })),
        h('p', null, t(skill.symlink ? 'skill.deleteLink' : skill.format === 'bundle' ? 'skill.deleteBundle' : 'skill.deleteFlat')),
        h('pre', { className: 'dsm_content' }, path),
        error ? h('div', { className: 'dsm_addError', role: 'alert' }, errorText(error)) : null,
        h('div', { className: 'dsm_addActions' },
          h('button', { type: 'button', className: 'dsm_miniButton', ref: cancelRef, disabled: busy, onClick: onCancel }, t('action.cancel')),
          h('button', { type: 'submit', className: 'dsm_miniButton', 'data-tone': 'danger', disabled: busy }, t(busy ? 'skill.deleting' : 'skill.deleteConfirm')))))
    }
    /* -------------------------------------------------------------- *
     * MCP servers
     * -------------------------------------------------------------- */

    /** Lines of `KEY<sep>value`; `!!js expr` values stay expressions. */
    function dictToText(dict, separator) {
      return Object.entries(dict ?? {}).map(([key, value]) => key + separator
        + (value !== null && typeof value === 'object' && typeof value.js === 'string' ? '!!js ' + value.js : String(value ?? ''))).join('\n')
    }

    /**
     * Parse `KEY<sep>value` lines back into a config dictionary.
     * @param {string} text - the textarea value.
     * @param {string} separator - '=' for env, ':' for headers.
     * @returns {Record<string, string | { __jsExpr: string }>} the dictionary.
     */
    function textToDict(text, separator) {
      const out = {}
      for (const line of String(text ?? '').split('\n')) {
        if (line.trim() === '' || line.trimStart().startsWith('#')) continue
        const index = line.indexOf(separator)
        const key = (index === -1 ? line : line.slice(0, index)).trim()
        const value = index === -1 ? '' : line.slice(index + separator.length).trim()
        out[key] = value.startsWith('!!js ') ? { __jsExpr: value.slice(5).trim() } : value
      }
      return out
    }

    /** One argument per line; blank lines are dropped. */
    function textToArgs(text) {
      return String(text ?? '').split('\n').map(line => line.trim()).filter(line => line !== '')
    }

    /** An empty create form, or an edit form seeded from one server's config. */
    function mcpDraft(server) {
      const config = server?.config ?? {}
      return {
        mode: server ? 'edit' : 'create',
        id: server?.id ?? null,
        serverName: config.serverName ?? '',
        transport: config.transport === 'streamable-http' ? 'streamable-http' : 'stdio',
        command: typeof config.command === 'string' ? config.command : '',
        args: Array.isArray(config.args) ? config.args.join('\n') : '',
        env: dictToText(config.env, '='),
        cwd: typeof config.cwd === 'string' ? config.cwd : '',
        url: typeof config.url === 'string' ? config.url : '',
        headers: dictToText(config.headers, ': '),
        toolCallTimeoutMs: typeof config.toolCallTimeoutMs === 'number' ? String(config.toolCallTimeoutMs) : '',
      }
    }

    /** The request config for one draft. */
    function draftConfig(draft) {
      const base = { serverName: draft.serverName.trim(), transport: draft.transport, ...draft.toolCallTimeoutMs.trim() === '' ? {} : { toolCallTimeoutMs: Number(draft.toolCallTimeoutMs) } }
      return draft.transport === 'stdio'
        ? { ...base, command: draft.command.trim(), args: textToArgs(draft.args), env: textToDict(draft.env, '='), cwd: draft.cwd.trim() }
        : { ...base, url: draft.url.trim(), headers: textToDict(draft.headers, ':') }
    }

    /** Dot tone and label for one server's live state. */
    function mcpStateBadge(server) {
      // The client entry stays active while its connection is down, so an
      // active entry only counts as running once it has registered tools.
      const idle = server.state === 'active' && !server.managed && !server.onDemand && server.tools.length === 0
      const state = idle ? 'idle' : ['active', 'failed', 'disabled', 'stopped', 'waiting'].includes(server.state) ? server.state : 'loading'
      const tone = { active: 'ok', failed: 'error', stopped: 'warn', idle: 'warn', waiting: 'warn' }[state] ?? 'muted'
      return { text: t('mcp.state.' + state), tone, running: state === 'active' }
    }

    /** One-line transport summary for list rows. */
    function mcpSummary(server) {
      const config = server.config ?? {}
      if (config.transport === 'streamable-http') return String(config.url ?? '')
      return [config.command, ...(Array.isArray(config.args) ? config.args : [])].filter(part => typeof part === 'string').join(' ')
    }

    /**
     * MCP list, details, toggles and deletion, with its own request state.
     * @param {boolean} active - whether the MCP view is shown.
     * @returns {object} state and actions.
     */
    function useMcpManager(active, sessionId = null) {
      const [state, setState] = useState({ status: 'idle', data: null, error: null })
      const [discovery, setDiscovery] = useState(null)
      const [picked, setPicked] = useState({})
      const [selectedId, setSelectedId] = useState(null)
      const [query, setQuery] = useState('')
      const [draft, setDraft] = useState(null)
      const [confirmDelete, setConfirmDelete] = useState(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const [feedback, setFeedback] = useState(null)
      const alive = useRef(true)
      const polls = useRef(0)
      useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
      useEffect(() => {
        if (feedback === null) return undefined
        const timer = setTimeout(() => { if (alive.current) setFeedback(null) }, 4000)
        return () => { clearTimeout(timer) }
      }, [feedback])

      const load = useCallback(async ({ background = false } = {}) => {
        if (!background) setState(current => ({ status: 'loading', data: current.data, error: null }))
        try {
          const payload = await requestJson(API.mcpList)
          if (alive.current) setState({ status: 'ready', data: payload, error: null })
        } catch (failure) {
          if (alive.current && !background) setState({ status: 'error', data: null, error: String(failure?.message ?? failure) })
        }
      }, [])

      useEffect(() => { if (active && state.status === 'idle') load() }, [active, state.status, load])
      // Servers connect after the profile reconciles; follow them briefly.
      const starting = (state.data?.servers ?? []).some(server => server.state === 'loading' || server.state === 'pending')
      useEffect(() => {
        if (!active || !starting || polls.current >= 20) return undefined
        const timer = setTimeout(() => { polls.current += 1; load({ background: true }) }, 1500)
        return () => { clearTimeout(timer) }
      }, [active, starting, state.data, load])

      const mutate = async (request, done) => {
        if (busy) return false
        setBusy(true)
        setError(null)
        try {
          const payload = await postJson(API.mcpMutate, request)
          if (!alive.current) return true
          polls.current = 0
          setState({ status: 'ready', data: payload, error: null })
          done?.(payload)
          const note = payload.applied === 'restart' ? t('mcp.savedRestart') : t('mcp.savedLive')
          setFeedback((payload.warnings ?? []).length > 0 ? note + ' · ' + payload.warnings.map(String).join('; ') : note)
          return true
        } catch (failure) {
          if (alive.current) setError(String(failure?.message ?? failure))
          return false
        } finally {
          if (alive.current) setBusy(false)
        }
      }

      const discover = async ({ background = false } = {}) => {
        setError(null)
        if (!background) {
          setDraft(null)
          setConfirmDelete(null)
          setPicked({})
          setDiscovery({ status: 'loading', data: null, error: null })
        }
        try {
          const payload = await requestJson(API.mcpDiscover + (sessionId ? '?sessionId=' + encodeURIComponent(sessionId) : ''))
          if (alive.current) setDiscovery({ status: 'ready', data: payload, error: null })
        } catch (failure) {
          if (alive.current) setDiscovery({ status: 'error', data: null, error: String(failure?.message ?? failure) })
        }
      }

      const servers = state.data?.servers ?? []
      const selected = servers.find(server => server.id === selectedId) ?? null
      const importable = (discovery?.data?.candidates ?? []).filter(candidate => candidate.supported && candidate.imported === null)
      return {
        state, servers, selected, draft, confirmDelete, busy, error, feedback, load,
        query, setQuery,
        discovery, picked, importable, discover,
        clearError: () => setError(null),
        restart: server => mutate({ action: 'restart', id: server.id }),
        pickMany: (keys, on) => setPicked(current => {
          const next = { ...current }
          for (const key of keys) {
            if (!on) delete next[key]
            else if (!(key in next)) next[key] = importable.find(candidate => candidate.key === key)?.serverName ?? ''
          }
          return next
        }),
        closeDiscover: () => { setDiscovery(null); setPicked({}); setError(null) },
        pick: (key, on) => setPicked(current => {
          const next = { ...current }
          if (on) next[key] = next[key] ?? (importable.find(candidate => candidate.key === key)?.serverName ?? '')
          else delete next[key]
          return next
        }),
        pickAll: on => setPicked(on ? Object.fromEntries(importable.map(candidate => [candidate.key, picked[candidate.key] ?? candidate.serverName])) : {}),
        rename: (key, name) => setPicked(current => key in current ? { ...current, [key]: name } : current),
        importPicked: () => mutate(
          { action: 'import', sessionId, items: Object.entries(picked).map(([key, serverName]) => ({ key, serverName })) },
          payload => { setPicked({}); setSelectedId(payload.ids?.[0] ?? payload.id ?? null); discover({ background: true }) }),
        select: id => { setSelectedId(id); setConfirmDelete(null); setError(null) },
        startCreate: () => { setError(null); setConfirmDelete(null); setDraft(mcpDraft(null)) },
        startEdit: server => { setError(null); setConfirmDelete(null); setDraft(mcpDraft(server)) },
        changeDraft: (field, value) => setDraft(current => ({ ...current, [field]: value })),
        cancelDraft: () => { setDraft(null); setError(null) },
        submitDraft: () => draft && mutate(
          draft.mode === 'create' ? { action: 'create', config: draftConfig(draft) } : { action: 'update', id: draft.id, config: draftConfig(draft) },
          payload => { setDraft(null); setSelectedId(payload.id ?? draft.id) }),
        toggle: server => mutate({ action: server.disabled ? 'enable' : 'disable', id: server.id }),
        repair: () => mutate({ action: 'repair' }, payload => { setSelectedId(payload.ids?.[0] ?? null) }),
        askDelete: id => { setError(null); setConfirmDelete(id) },
        cancelDelete: () => setConfirmDelete(null),
        remove: id => mutate({ action: 'delete', id }, () => { setConfirmDelete(null); setSelectedId(null) }),
      }
    }

    /** The create/edit form for one MCP server. Pure. */
    function McpForm({ draft, busy, error, onChange, onCancel, onSubmit }) {
      const field = (name, label, props = {}, hint) => h('label', { key: name }, label,
        h(props.rows ? 'textarea' : 'input', { className: 'dsm_input', name, value: draft[name], ...props, onChange: event => onChange(name, event.target.value) }),
        hint ? h('small', null, hint) : null)
      const stdio = draft.transport === 'stdio'
      return h('div', { className: 'dsm_addBody' }, h('form', {
        className: 'dsm_addForm', 'aria-label': t(draft.mode === 'create' ? 'mcp.create' : 'mcp.editTitle'), 'aria-busy': busy,
        onSubmit: event => { event.preventDefault(); if (!busy) onSubmit() },
      },
      h('div', null, h('h3', null, t(draft.mode === 'create' ? 'mcp.create' : 'mcp.editTitle')), h('p', null, t('mcp.formHint'))),
      h('fieldset', { disabled: busy },
        field('serverName', t('mcp.serverName'), { required: true, pattern: '[A-Za-z0-9_\\-]{1,32}', maxLength: 32, placeholder: 'github', autoFocus: true }, t('mcp.serverNameHint')),
        h('div', { className: 'dsm_tabs', role: 'group', 'aria-label': t('mcp.transport') }, ['stdio', 'streamable-http'].map(kind => h('button', {
          type: 'button', key: kind, className: 'dsm_tab', 'data-on': draft.transport === kind, 'aria-pressed': draft.transport === kind,
          onClick: () => onChange('transport', kind),
        }, t('mcp.transport.' + kind)))),
        stdio ? field('command', t('mcp.command'), { required: true, placeholder: 'npx', className: 'dsm_input dsm_mono' }, t('mcp.commandHint')) : null,
        stdio ? field('args', t('mcp.args'), { rows: 3, placeholder: '-y\n@modelcontextprotocol/server-github', className: 'dsm_input dsm_mono' }, t('mcp.argsHint')) : null,
        stdio ? field('env', t('mcp.env'), { rows: 3, placeholder: 'GITHUB_TOKEN=!!js process.env.GITHUB_TOKEN', className: 'dsm_input dsm_mono' }, t('mcp.envHint')) : null,
        !stdio ? field('url', t('mcp.url'), { required: true, type: 'url', placeholder: 'http://localhost:3000/mcp', className: 'dsm_input dsm_mono' }) : null,
        !stdio ? field('headers', t('mcp.headers'), { rows: 3, placeholder: 'Authorization: !!js `Bearer ${process.env.MCP_TOKEN}`', className: 'dsm_input dsm_mono' }, t('mcp.headersHint')) : null,
        h('details', { className: 'dsm_more', open: draft.mode === 'edit' && !!(draft.cwd || draft.toolCallTimeoutMs) || undefined }, h('summary', null, t('form.more')), h('div', null,
          stdio ? field('cwd', t('mcp.cwd'), { placeholder: '/Users/me/work', className: 'dsm_input dsm_mono' }) : null,
          field('toolCallTimeoutMs', t('mcp.timeout'), { type: 'number', min: 1000, max: 3600000, step: 1, placeholder: '60000' }, t('mcp.timeoutHint'))))),
      h('div', { className: 'dsm_notice' }, t('mcp.secretHint')),
      error ? h('div', { className: 'dsm_addError', role: 'alert' }, errorText(error)) : null,
      h('div', { className: 'dsm_addActions' },
        h('button', { type: 'button', className: 'dsm_miniButton', disabled: busy, onClick: onCancel }, t('action.cancel')),
        h('button', { type: 'submit', className: 'dsm_miniButton', 'data-tone': 'primary', disabled: busy }, busy ? t('feedback.saving') : t('mcp.save')))))
    }

    /**
     * Discovery and import of skills installed for other agents.
     * @param {string | null} sessionId - current session; project scope needs one.
     * @param {Function} onImported - called with the import payload after a write.
     * @returns {object} state and actions.
     */
    function useSkillDiscovery(sessionId, onImported) {
      const [state, setState] = useState(null)
      const [picked, setPicked] = useState([])
      const [query, setQuery] = useState('')
      const [onlyNew, setOnlyNew] = useState(true)
      const [scope, setScope] = useState(sessionId ? 'project' : 'user')
      const [mode, setMode] = useState('copy')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const [results, setResults] = useState(null)
      const alive = useRef(true)
      useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
      const scan = async () => {
        setError(null)
        setResults(null)
        setState(current => ({ status: 'loading', data: current?.data ?? null, error: null }))
        try {
          const payload = await requestJson(API.discover + (sessionId ? '?sessionId=' + encodeURIComponent(sessionId) : ''))
          if (!alive.current) return
          setState({ status: 'ready', data: payload, error: null })
          setPicked(current => current.filter(key => payload.candidates.some(row => row.key === key && row.importable)))
        } catch (failure) {
          if (alive.current) setState({ status: 'error', data: null, error: String(failure?.message ?? failure) })
        }
      }
      const candidates = state?.data?.candidates ?? []
      return {
        state, candidates, picked, query, onlyNew, scope, mode, busy, error, results,
        open: () => { setPicked([]); setQuery(''); scan() },
        close: () => { setState(null); setPicked([]); setResults(null); setError(null) },
        rescan: scan,
        setQuery, setOnlyNew, setScope, setMode,
        // One copy per name: picking a variant releases the other variants.
        pick: (key, on) => setPicked(current => {
          const row = candidates.find(item => item.key === key)
          const rest = current.filter(item => item !== key && candidates.find(other => other.key === item)?.name !== row?.name)
          return on ? [...rest, key] : rest
        }),
        // Several keys at once (an agent's rows), still one copy per name.
        pickKeys: (keys, on) => setPicked(current => {
          if (!on) return current.filter(key => !keys.includes(key))
          const next = [...current]
          for (const key of keys) {
            const row = candidates.find(item => item.key === key)
            if (row?.importable && !next.some(item => candidates.find(other => other.key === item)?.name === row.name)) next.push(key)
          }
          return next
        }),
        importPicked: async () => {
          if (busy || picked.length === 0) return
          setBusy(true)
          setError(null)
          try {
            const payload = await postJson(API.import, { sessionId, scope, mode, keys: picked })
            if (!alive.current) return
            setResults(payload.results)
            setPicked(payload.results.filter(row => !row.ok).map(row => row.key).filter(key => candidates.some(row => row.key === key)))
            await onImported(payload)
            if (alive.current) await scan()
            if (alive.current) setResults(payload.results)
          } catch (failure) {
            if (alive.current) setError(String(failure?.message ?? failure))
          } finally {
            if (alive.current) setBusy(false)
          }
        },
      }
    }

    /**
     * The agent owning a source or origin. Hosts that predate the `agent`
     * field label plugin folders "Claude Code · <plugin>"; the agent is the
     * part before the separator, so those never become agents of their own.
     */
    function agentOf(item) {
      if (typeof item?.agent === 'string' && item.agent !== '') return item.agent
      return String(item?.label ?? '').split(' · ')[0]
    }

    /** Plugin name of a source, from the field or the legacy label suffix. */
    function pluginOf(source) {
      if (source?.plugin) return source.plugin
      const [, suffix] = String(source?.label ?? '').split(' · ')
      return suffix || (String(source?.id ?? '').startsWith('claude-plugin:') ? String(source.id).slice(14).split('@')[0] : null)
    }

    /** Title of one location (folder or config file) inside an agent group. */
    function locationTitle(source) {
      const plugin = pluginOf(source)
      if (plugin) return t('discover.loc.plugin', { name: plugin })
      if (source.scope === 'builtin') return t('discover.loc.builtin')
      if (source.scope === 'project') return t('discover.loc.project')
      if (source.scope === 'local') return t('discover.loc.local')
      // MCP sources are configuration files, skill sources are folders.
      return t(/\.(json|toml|ya?ml)$/i.test(String(source.path ?? '')) ? 'discover.loc.userConfig' : 'discover.loc.user')
    }

    /**
     * Group discovery candidates by agent, then by the location they came
     * from. A candidate found in several agents appears under each of them;
     * inside one agent it appears once, under its first location.
     * @param {object[]} sources - scanned locations in priority order.
     * @param {object[]} candidates - merged candidates with `origins`.
     * @returns {{ agent: string, found: boolean, sources: object[], sections: object[], rows: object[] }[]} the groups.
     */
    function agentGroups(sources, candidates) {
      const groups = new Map()
      for (const source of sources ?? []) {
        const agent = agentOf(source)
        if (!groups.has(agent)) groups.set(agent, { agent, found: false, sources: [], sections: [], keys: new Set() })
        const group = groups.get(agent)
        group.sources.push(source)
        if (source.found && !source.shared && !source.alias) group.found = true
        const rows = (candidates ?? []).filter(row => !group.keys.has(row.key) && row.origins.some(origin => origin.source === source.id))
        for (const row of rows) group.keys.add(row.key)
        if (rows.length > 0) group.sections.push({ id: source.id, title: locationTitle(source), path: source.path, rows })
      }
      return [...groups.values()].map(({ keys, ...group }) => ({ ...group, rows: group.sections.flatMap(section => section.rows) }))
    }

    /** Agents other than `agent` that also list this candidate. */
    function alsoIn(row, agent) {
      return [...new Set(row.origins.map(agentOf).filter(name => name !== agent))]
    }

    /**
     * Shared two-pane layout of both discovery pages: agents on the left,
     * the selected agent's items grouped by location on the right, and one
     * action bar. Pure.
     * @param {object} props - texts, groups, rendered sections and the bar.
     * @returns {object} the element.
     */
    function DiscoverShell({ title, hint, nav, activeAgent, onAgent, missing, tools, before, blocks, sections, empty, notice, error, bar, busy }) {
      const renderSections = list => list.map(section => h('section', { key: section.id, className: 'dsm_discoverSection' },
        h('h4', { className: 'dsm_discoverSectionHead', title: section.path },
          h('span', null, section.title),
          h('span', { className: 'dsm_sourceCount' }, String(section.rows.length)),
          h('span', { className: 'dsm_discoverSectionPath' }, section.path)),
        h('ul', { className: 'dsm_candidates' }, section.rows)))
      const content = blocks
        ? blocks.map(block => h('div', { key: block.id, className: 'dsm_discoverBlock', 'data-kind': block.id },
          blocks.length === 1 ? null : h('h3', { className: 'dsm_discoverBlockHead' }, block.icon ?? null, h('span', null, block.title), h('span', { className: 'dsm_sourceCount' }, String(block.count))),
          block.sections.length === 0 ? block.empty : renderSections(block.sections)))
        : renderSections(sections ?? [])
      const isEmpty = blocks ? blocks.length === 0 : (sections ?? []).length === 0
      return h('div', { className: 'dsm_discoverPage', 'aria-busy': busy },
        h('div', { key: 'intro', className: 'dsm_discoverIntro' }, h('h3', null, title),
          h('details', { className: 'dsm_more' }, h('summary', null, t('import.about')), h('div', null, h('p', null, hint), notice ? h('p', null, notice) : null))),
        h('div', { key: 'body', className: 'dsm_body dsm_discoverBody' },
          h('nav', { className: 'dsm_sources', 'aria-label': t('discover.agents') },
            nav.length === 0 ? h('p', { className: 'dsm_sourceNote dsm_navEmpty' }, t('discover.noAgents')) : null,
            nav.map(group => h('button', {
              key: group.agent, type: 'button', className: 'dsm_sourceRow', 'data-on': group.agent === activeAgent,
              'aria-current': group.agent === activeAgent ? 'true' : undefined,
              title: group.sources.map(source => locationTitle(source) + ': ' + source.path).join('\n'),
              onClick: () => onAgent(group.agent),
            },
            h('span', { className: 'dsm_sourceText' },
              h('span', { className: 'dsm_sourceName' }, group.agent),
              group.note ? h('span', { className: 'dsm_sourceNote' }, group.note) : null),
            h('span', { className: 'dsm_sourceCount' }, String(group.count)))),
            missing.length === 0 ? null : h('p', { className: 'dsm_sourceNote dsm_navMissing' }, t('discover.missing', { agents: missing.join(t('discover.separator')) }))),
          h('div', { className: 'dsm_list' },
            tools ?? null,
            before ?? null,
            h('div', { className: 'dsm_listScroll' }, isEmpty ? empty : content))),
        error ? h('div', { key: 'error', className: 'dsm_addError', role: 'alert' }, errorText(error)) : null,
        h('div', { key: 'bar', className: 'dsm_discoverBar' }, bar))
    }

    /**
     * One "import from other agents" page for skills and MCP servers. Agents
     * are the navigation; the selected agent shows a Skills block and an MCP
     * block, each split by location. One selection and one import action
     * cover both kinds. Pure — the skill-discovery and MCP hooks own state.
     * @param {{ skills: object, mcp: object, hasSession: boolean, agent: string | null, onAgent: Function, onImport: Function }} props - hook state.
     * @returns {object} the element.
     */
    function ImportView({ skills, mcp, hasSession, agent, onAgent, onImport, kind = 'both' }) {
      const withSkills = kind !== 'mcp'
      const withMcp = kind !== 'skills'
      const skillState = withSkills ? skills.state ?? { status: 'loading', data: null } : { status: 'ready', data: null }
      const mcpState = withMcp ? mcp.discovery ?? { status: 'loading', data: null } : { status: 'ready', data: null }
      const skillCandidates = skillState.data?.candidates ?? []
      const mcpCandidates = mcpState.data?.candidates ?? []
      const needle = skills.query.trim().toLowerCase()
      const mcpImportable = row => row.supported && row.imported === null
      const skillRows = skillCandidates.filter(row => (!skills.onlyNew || row.importable) && (needle === '' || (row.name + ' ' + row.description).toLowerCase().includes(needle)))
      const mcpRows = mcpCandidates.filter(row => (!skills.onlyNew || mcpImportable(row)) && (needle === '' || (row.name + ' ' + row.summary).toLowerCase().includes(needle)))
      const skillAll = agentGroups(skillState.data?.sources ?? [], skillCandidates)
      const mcpAll = agentGroups(mcpState.data?.sources ?? [], mcpCandidates)
      const skillGroups = agentGroups(skillState.data?.sources ?? [], skillRows)
      const mcpGroups = agentGroups(mcpState.data?.sources ?? [], mcpRows)
      const names = [...new Set([...skillAll, ...mcpAll].map(group => group.agent))]
      const find = (list, name) => list.find(group => group.agent === name)
      const nav = names.map(name => {
        const allSkills = find(skillAll, name), allMcp = find(mcpAll, name)
        const found = !!(allSkills?.found || allMcp?.found)
        const count = (find(skillGroups, name)?.rows.length ?? 0) + (find(mcpGroups, name)?.rows.length ?? 0)
        const importableSkills = allSkills?.rows.filter(row => row.importable).length ?? 0
        const importableMcp = allMcp?.rows.filter(mcpImportable).length ?? 0
        const parts = [
          kind === 'both' ? (allSkills?.rows.length ? t('import.navSkills', { count: importableSkills }) : null) : null,
          kind === 'both' ? (allMcp?.rows.length ? t('import.navMcp', { count: importableMcp }) : null) : null,
          kind === 'skills' && allSkills?.rows.length ? t('import.navImportable', { count: importableSkills, total: allSkills.rows.length }) : null,
          kind === 'mcp' && allMcp?.rows.length ? t('import.navImportable', { count: importableMcp, total: allMcp.rows.length }) : null,
        ].filter(Boolean)
        return { agent: name, found, count, sources: [...allSkills?.sources ?? [], ...allMcp?.sources ?? []], note: parts.length ? parts.join(' · ') : t('discover.none') }
      }).filter(group => group.found)
      const missing = names.filter(name => !nav.some(group => group.agent === name))
      const activeAgent = nav.some(group => group.agent === agent) ? agent : (nav.find(group => group.count > 0) ?? nav[0])?.agent ?? null
      const busy = skills.busy || mcp.busy
      const failures = (skills.results ?? []).filter(row => !row.ok)
      const imported = (skills.results ?? []).filter(row => row.ok)
      const mcpPicked = mcp.picked

      const skillRow = (row, section) => {
        const on = skills.picked.includes(row.key)
        const failure = failures.find(item => item.key === row.key)
        const others = alsoIn(row, activeAgent)
        const origin = row.origins.find(item => item.source === section.id) ?? row.origins[0]
        const badges = [
          ...!row.valid ? [{ text: t('badge.invalid'), tone: 'error' }] : row.status === 'present' ? [{ text: t('discover.present'), tone: 'ok' }]
            : row.status === 'conflict' ? [{ text: t('discover.conflict'), tone: 'warn' }] : [],
          ...row.variants > 1 ? [{ text: t('discover.variants', { count: row.variants }), tone: 'warn' }] : [],
          ...row.format === 'flat' ? [{ text: t('badge.flat'), tone: 'muted' }] : [],
          ...others.length ? [{ text: t('discover.alsoIn', { agents: others.join(t('discover.separator')) }), tone: 'muted' }] : [],
        ]
        return h('li', { key: row.key, className: 'dsm_candidate', 'data-on': on || undefined, 'data-off': !row.importable || undefined, onClick: event => { if (row.importable && !busy && !event.target.closest('input,label,button')) skills.pick(row.key, !on) } },
          h('input', { type: 'checkbox', className: 'dsm_skillCheck', checked: on, disabled: !row.importable || busy,
            'aria-label': t('mcp.pick', { name: row.name }), onChange: event => skills.pick(row.key, event.target.checked) }),
          h('div', { className: 'dsm_candidateMain' },
            h('span', { className: 'dsm_skillHeading' },
              h('span', { className: 'dsm_skillName' }, row.name),
              h('span', { className: 'dsm_badges' }, badges.map((item, index) => Badge({ ...item, index })))),
            h('span', { className: 'dsm_skillDesc', title: [row.description, origin.path].filter(Boolean).join('\n\n') }, row.valid ? (row.description || '—') : reasonText(row.reason)),
            failure ? h('span', { className: 'dsm_rowError' }, t('discover.failed', { error: errorText(failure.error) })) : null))
      }
      const mcpRow = (row, section) => {
        const selectable = mcpImportable(row)
        const on = row.key in mcpPicked
        const others = alsoIn(row, activeAgent)
        const origin = row.origins.find(item => item.source === section.id) ?? row.origins[0]
        const badges = [
          ...row.imported !== null ? [{ text: t('mcp.imported', { name: row.imported }), tone: 'ok' }] : [],
          ...!row.supported ? [{ text: t(row.reason === 'sse-unsupported' ? 'mcp.sseUnsupported' : 'mcp.invalidSource'), tone: 'warn' }] : [],
          ...row.disabled ? [{ text: t('mcp.sourceDisabled'), tone: 'muted' }] : [],
          ...row.literalSecrets && selectable ? [{ text: t('mcp.literalValues'), tone: 'warn' }] : [],
          ...others.length ? [{ text: t('discover.alsoIn', { agents: others.join(t('discover.separator')) }), tone: 'muted' }] : [],
        ]
        return h('li', { key: row.key, className: 'dsm_candidate', 'data-on': on || undefined, 'data-off': !selectable || undefined, onClick: event => { if (selectable && !busy && !event.target.closest('input,label,button')) mcp.pick(row.key, !on) } },
          h('input', { type: 'checkbox', className: 'dsm_skillCheck', checked: on, disabled: !selectable || busy,
            'aria-label': t('mcp.pick', { name: row.name }), onChange: event => mcp.pick(row.key, event.target.checked) }),
          h('div', { className: 'dsm_candidateMain' },
            h('span', { className: 'dsm_skillHeading' },
              h('span', { className: 'dsm_skillName' }, origin.name ?? row.name),
              h('span', { className: 'dsm_badges' }, badges.map((item, index) => Badge({ ...item, index })))),
            h('span', { className: 'dsm_skillDesc dsm_mono', title: row.origins.map(item => item.path).join('\n') }, row.summary || '—'),
            row.envKeys.length + row.headerKeys.length === 0 ? null : h('span', { className: 'dsm_candidateKeys' },
              [row.envKeys.length ? t('mcp.meta.env') + ': ' + row.envKeys.join(', ') : null,
                row.headerKeys.length ? t('mcp.meta.headers') + ': ' + row.headerKeys.join(', ') : null].filter(Boolean).join(' · ')),
            on ? h('label', { className: 'dsm_candidateName' }, t('mcp.importAs'),
              h('input', { className: 'dsm_input dsm_mono', value: mcpPicked[row.key], maxLength: 32, disabled: busy,
                'aria-label': t('mcp.importAs') + ' ' + row.name, onChange: event => mcp.rename(row.key, event.target.value) })) : null))
      }
      const blockState = (state, retry, loadingKey, errorKey) => state.status === 'loading' && !state.data ? h('p', { className: 'dsm_status' }, t(loadingKey))
        : state.status === 'error' ? h('p', { className: 'dsm_status dsm_statusError' }, t(errorKey, { error: errorText(state.error) }), ' ',
          h('button', { type: 'button', className: 'dsm_button', onClick: retry }, t('action.retry')))
          : h('p', { className: 'dsm_status' }, t('import.none'))
      const activeSkills = find(skillGroups, activeAgent)
      const activeMcp = find(mcpGroups, activeAgent)
      const blocks = activeAgent === null ? [] : [
        withSkills && { id: 'skills', icon: SparkGlyph(15), title: t('nav.skills'), count: activeSkills?.rows.length ?? 0,
          sections: (activeSkills?.sections ?? []).map(section => ({ ...section, rows: section.rows.map(row => skillRow(row, section)) })),
          empty: blockState(skillState, skills.rescan, 'discover.scanning', 'discover.error') },
        withMcp && { id: 'mcp', icon: PlugGlyph(15), title: t('nav.mcp'), count: activeMcp?.rows.length ?? 0,
          sections: (activeMcp?.sections ?? []).map(section => ({ ...section, rows: section.rows.map(row => mcpRow(row, section)) })),
          empty: blockState(mcpState, () => mcp.discover(), 'mcp.discovering', 'mcp.discoverError') },
      ].filter(Boolean)
      const agentSkillKeys = (activeSkills?.rows ?? []).filter(row => row.importable).map(row => row.key)
      const agentMcpKeys = (activeMcp?.rows ?? []).filter(mcpImportable).map(row => row.key)
      const allPicked = agentSkillKeys.length + agentMcpKeys.length > 0
        && agentSkillKeys.every(key => skills.picked.includes(key)) && agentMcpKeys.every(key => key in mcpPicked)
      const skillCount = skills.picked.length
      const mcpCount = Object.keys(mcpPicked).length
      const loading = (skillState.status === 'loading' && !skillState.data) || (mcpState.status === 'loading' && !mcpState.data)
      return DiscoverShell({
        title: t('import.title.' + kind), hint: t('import.hint.' + kind), busy,
        nav, activeAgent, onAgent, missing: loading ? [] : missing,
        tools: h('div', { className: 'dsm_discoverTools' },
          SearchField({ query: skills.query, onQuery: skills.setQuery, placeholder: t(kind === 'mcp' ? 'mcp.search' : 'list.search') }),
          h('label', { className: 'dsm_toggle' }, h('input', { type: 'checkbox', checked: skills.onlyNew, onChange: event => skills.setOnlyNew(event.target.checked) }), t('discover.onlyNew'))),
        before: [
          imported.length > 0 ? h('p', { key: 'skills-done', className: 'dsm_notice dsm_discoverResult', role: 'status' }, t('discover.imported', { count: imported.length, names: imported.map(row => row.name).join(', ') })) : null,
          mcp.feedback ? h('p', { key: 'mcp-done', className: 'dsm_notice dsm_discoverResult', role: 'status' }, mcp.feedback) : null,
        ],
        blocks,
        empty: loading ? Skeleton(t('import.scanning')) : h('div', { className: 'dsm_empty' }, h('span', { className: 'dsm_headGlyph' }, SparkGlyph(32)), h('p', null, t('discover.noAgents'))),
        notice: t('import.notice.' + kind),
        error: skills.error ?? mcp.error,
        bar: [
          h('span', { key: 'count', className: 'dsm_batchCount', role: 'status' },
            kind === 'skills' ? t('import.selectedSkills', { count: skillCount }) : kind === 'mcp' ? t('import.selectedMcp', { count: mcpCount }) : t('import.selected', { skills: skillCount, mcp: mcpCount })),
          !withSkills ? null : h('label', { key: 'scope', className: 'dsm_inlineSelect', title: t('import.skillOptions') }, t('import.skillScope'),
            h('select', { className: 'dsm_input', value: skills.scope, disabled: busy || skillCount === 0, onChange: event => skills.setScope(event.target.value) },
              h('option', { value: 'project', disabled: !hasSession }, t('skill.project')), h('option', { value: 'user' }, t('skill.user')))),
          !withSkills ? null : h('label', { key: 'mode', className: 'dsm_inlineSelect', title: t('discover.modeHint') }, t('import.skillMode'),
            h('select', { className: 'dsm_input', value: skills.mode, disabled: busy || skillCount === 0, onChange: event => skills.setMode(event.target.value) },
              h('option', { value: 'copy' }, t('discover.mode.copy')), h('option', { value: 'link' }, t('discover.mode.link')))),
          h('button', { key: 'all', type: 'button', className: 'dsm_miniButton', disabled: busy || agentSkillKeys.length + agentMcpKeys.length === 0,
            onClick: () => { skills.pickKeys(agentSkillKeys, !allPicked); mcp.pickMany(agentMcpKeys, !allPicked) } },
          t(allPicked ? 'discover.clearAgent' : 'discover.selectAgent', { agent: activeAgent ?? '' })),
          h('button', { key: 'done', type: 'button', className: 'dsm_miniButton', disabled: busy, onClick: () => { if (withSkills) skills.close(); if (withMcp) mcp.closeDiscover() } }, t('discover.close')),
          h('button', { key: 'import', type: 'button', className: 'dsm_miniButton', 'data-tone': 'primary',
            disabled: busy || skillCount + mcpCount === 0 || (skillCount > 0 && skills.scope === 'project' && !hasSession), onClick: onImport },
          busy ? t('feedback.saving') : t('mcp.importSelected', { count: skillCount + mcpCount })),
        ],
      })
    }

    /** MCP server list and details. Pure — the page owns the state. */
    function McpView({ mcp, onBack, nav }) {
      const { servers, selected, busy, confirmDelete } = mcp
      const needle = (mcp.query ?? '').trim().toLowerCase()
      const visible = needle === '' ? servers : servers.filter(server => (String(server.serverName ?? server.id) + ' ' + mcpSummary(server) + ' ' + server.tools.map(tool => tool.name).join(' ')).toLowerCase().includes(needle))
      const meta = (key, value, mono) => value === '' || value === null || value === undefined ? null
        : h('div', { key, className: 'dsm_metaRow' }, h('dt', { className: 'dsm_metaKey' }, t('mcp.meta.' + key)),
          h('dd', { className: 'dsm_metaValue' + (mono ? ' dsm_mono' : ''), style: { margin: 0 } }, value))
      const config = selected?.config ?? {}
      const keys = dict => Object.keys(dict ?? {}).join(', ')
      const nameOf = server => server.serverName ?? server.id
      const toggle = server => Switch({ checked: !server.disabled, disabled: busy, label: t(server.disabled ? 'mcp.enableNamed' : 'mcp.disableNamed', { name: nameOf(server) }), onChange: () => mcp.toggle(server) })
      const badge = selected === null ? null : mcpStateBadge(selected)
      const loading = mcp.state.data === null
      return h('div', { className: 'dsm_body', 'data-view': nav ? 'mcp-nav' : 'mcp', 'data-preview': !!selected },
        nav ?? null,
        h('div', { key: 'list', className: 'dsm_list' },
          servers.length === 0 ? null : SearchField({ query: mcp.query ?? '', onQuery: mcp.setQuery, placeholder: t('mcp.search'), hint: true }),
          (mcp.state.data?.legacy?.count ?? 0) === 0 ? null : h('div', { className: 'dsm_notice dsm_repair', role: 'alert' },
            h('span', null, t('mcp.legacy', { count: mcp.state.data.legacy.count, duplicates: mcp.state.data.legacy.duplicates })),
            h('button', { type: 'button', className: 'dsm_miniButton', 'data-tone': 'primary', 'data-mcp-action': 'repair', disabled: busy, onClick: mcp.repair }, t('mcp.repair'))),
          mcp.state.data && mcp.state.data.live === false ? h('p', { className: 'dsm_notice dsm_listNotice' }, t('mcp.restartOnly')) : null,
          h('div', { className: 'dsm_listScroll' }, loading ? Skeleton(t('mcp.loading')) : servers.length === 0
            ? h('div', { className: 'dsm_empty' }, h('span', { className: 'dsm_headGlyph' }, PlugGlyph(32)), h('p', null, t('mcp.empty')),
              h('button', { type: 'button', className: 'dsm_miniButton', disabled: busy || !mcp.state.data?.available, onClick: mcp.startCreate }, t('mcp.create')))
            : visible.length === 0 ? h('p', { className: 'dsm_status' }, t('mcp.noMatch', { query: mcp.query }))
              : visible.map(server => {
                const state = mcpStateBadge(server)
                return h('div', { key: server.id, className: 'dsm_skillRow', 'data-on': selected?.id === server.id, 'data-off': server.disabled || undefined },
                  h('button', { type: 'button', className: 'dsm_skillPick', onClick: () => mcp.select(server.id) },
                    h('span', { className: 'dsm_skillHeading' },
                      h('span', { className: 'dsm_stateDot', 'data-tone': state.tone, 'aria-hidden': true }),
                      h('span', { className: 'dsm_skillName', title: nameOf(server) }, nameOf(server))),
                    h('span', { className: 'dsm_skillDesc' }, [state.text, server.tools.length > 0 ? t('mcp.tools', { count: server.tools.length }) : null, server.managed ? t('mcp.managedShort') : null].filter(Boolean).join(' · '))),
                  server.editable ? toggle(server) : null)
              }))),
        h('div', { key: 'detail', className: 'dsm_preview' }, selected === null
          ? h('div', { className: 'dsm_empty' }, h('span', { className: 'dsm_headGlyph' }, PlugGlyph(32)), h('p', null, t('mcp.placeholder')))
          : [
            h('div', { key: 'head', className: 'dsm_previewHead' },
              h('button', { type: 'button', className: 'dsm_button dsm_previewBack', onClick: onBack }, t('mcp.back')),
              h('div', { className: 'dsm_previewTitleRow' },
                h('h3', { className: 'dsm_previewTitle' }, nameOf(selected), h('span', { className: 'dsm_badges' }, Badge({ ...badge, index: 0 }))),
                selected.editable ? h('div', { className: 'dsm_rowActions' },
                  h('button', { type: 'button', className: 'dsm_miniButton', disabled: busy, 'data-mcp-action': 'edit', onClick: () => mcp.startEdit(selected) }, t('mcp.edit')),
                  h('button', { type: 'button', className: 'dsm_miniButton', 'data-tone': 'danger', 'data-mcp-action': 'delete', disabled: busy, onClick: () => mcp.askDelete(selected.id) }, t('mcp.delete')),
                  toggle(selected)) : selected.managed && !selected.disabled ? h('div', { className: 'dsm_rowActions' },
                  h('button', { type: 'button', className: 'dsm_miniButton', disabled: busy, 'data-mcp-action': 'restart', onClick: () => mcp.restart(selected) }, t('mcp.restart'))) : null),
              confirmDelete === selected.id ? h('div', { className: 'dsm_notice dsm_confirm', role: 'alert' },
                h('span', null, t('mcp.confirmDelete', { name: nameOf(selected) })),
                h('span', { className: 'dsm_rowActions' },
                  h('button', { type: 'button', className: 'dsm_miniButton', disabled: busy, onClick: mcp.cancelDelete }, t('action.cancel')),
                  h('button', { type: 'button', className: 'dsm_miniButton', 'data-tone': 'danger', disabled: busy, onClick: () => mcp.remove(selected.id) }, t('mcp.deleteConfirm')))) : null,
              selected.editable ? null : h('p', { className: 'dsm_notice' }, t(selected.managed ? 'mcp.managed' : 'mcp.readOnly')),
              selected.diagnostic ? h('p', { className: 'dsm_notice dsm_noticeError' }, t('mcp.diagnostic', { error: selected.diagnostic })) : null,
              h('dl', { className: 'dsm_meta' },
                config.transport ? meta('transport', t('mcp.transport.' + config.transport)) : null,
                config.transport === 'streamable-http' ? meta('url', config.url, true) : meta('command', mcpSummary(selected), true),
                meta('cwd', config.cwd, true),
                meta('env', keys(config.env), true),
                meta('headers', keys(config.headers), true),
                meta('timeout', typeof config.toolCallTimeoutMs === 'number' ? config.toolCallTimeoutMs + ' ms' : ''),
                selected.managed ? null : meta('id', selected.id, true))),
            h('div', { key: 'body', className: 'dsm_previewBody' },
              selected.onDemand ? h('p', { key: 'on-demand', className: 'dsm_status' }, t('mcp.onDemandNote')) : null,
              selected.tools.length === 0
                ? h('p', { className: 'dsm_status' }, t(selected.state === 'active' ? 'mcp.noTools' : 'mcp.toolsUnavailable'))
                : [
                  h('p', { key: 'label', className: 'dsm_sectionLabel' }, t('mcp.toolsTitle', { count: selected.tools.length })),
                  h('ul', { key: 'tools', className: 'dsm_toolList' }, selected.tools.map(tool => h('li', { key: tool.name, className: 'dsm_tool' },
                    h('span', { className: 'dsm_skillName' }, tool.name),
                    tool.description ? h('span', { className: 'dsm_skillDesc', title: tool.description }, tool.description) : null))),
                ]),
          ]))
    }

    /**
     * The current Session id from the client sessions service, when one exists.
     * A global main-area panel receives no Session binding of its own; the
     * selection the Conversation last showed stays current while it is open.
     * @param {object | undefined} sessions - the client sessions service.
     * @returns {string | null} the session id.
     */
    function currentSessionId(sessions) {
      try {
        const snapshot = sessions?.list?.getSnapshot?.()
        // DSH 0.2+ marks the Session the main view shows on its summary; the
        // list-level `current` field only existed before that.
        const shown = Object.values(snapshot?.byId ?? {}).find(session => (session?.retainedBy?.mainView ?? 0) > 0)
        const current = shown?.id ?? snapshot?.current
        return typeof current === 'string' && current !== '' ? current : null
      } catch {
        return null
      }
    }

    /**
     * Subscribe to the current Session id.
     * @param {object | undefined} sessions - the client sessions service.
     * @returns {string | null} the session id.
     */
    function useCurrentSession(sessions) {
      const [sessionId, setSessionId] = useState(() => currentSessionId(sessions))
      useEffect(() => {
        const sync = () => { setSessionId(currentSessionId(sessions)) }
        sync()
        let unsubscribe
        try { unsubscribe = sessions?.list?.subscribe?.(sync) } catch { /* no live updates */ }
        return () => { unsubscribe?.() }
      }, [sessions])
      return sessionId
    }

    /**
     * The page: owns catalog loading, selection, previews and file actions.
     * @param {{ sessionId: string | null }} props - props.
     * @returns {object} the element.
     */
    function SkillManagerPage({ sessionId }) {
      const mcp = useMcpManager(true, sessionId)
      const [importAgent, setImportAgent] = useState(null)
      const skillDiscovery = useSkillDiscovery(sessionId, async (payload) => {
        const count = payload.results.filter(row => row.ok).length
        if (count > 0) { setDetails({}); await load() }
        setAddedNote(t('discover.imported', { count, names: payload.results.filter(row => row.ok).map(row => row.name).join(', ') }))
      })
      const [state, setState] = useState({ status: 'loading', data: null, error: null })
      const [selectedSource, setSelectedSource] = useState('all')
      const [query, setQuery] = useState('')
      const [selectedSkill, setSelectedSkill] = useState(null)
      const [details, setDetails] = useState({})
      const [copied, setCopied] = useState(false)
      const [busy, setBusy] = useState(false)
      const [actionError, setActionError] = useState(null)
      const [feedback, setFeedback] = useState(null)
      const [skillDraft, setSkillDraft] = useState(null)
      const [deleteTarget, setDeleteTarget] = useState(null)
      const [skillError, setSkillError] = useState(null)
      const [addedNote, setAddedNote] = useState(null)
      const skillPending = useRef(false)
      const skillTrigger = useRef(null)
      const alive = useRef(true)
      const pageRef = useRef(null)

      useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
      // A success note that never leaves reads as stale state; errors persist.
      useEffect(() => {
        if (feedback === null) return undefined
        const timer = setTimeout(() => { if (alive.current) setFeedback(null) }, 2600)
        return () => { clearTimeout(timer) }
      }, [feedback])
      useEffect(() => {
        if (addedNote === null) return undefined
        const timer = setTimeout(() => { if (alive.current) setAddedNote(null) }, 6000)
        return () => { clearTimeout(timer) }
      }, [addedNote])

      // On a narrow page a pick replaces the list, taking the focused row with
      // it; keep focus inside the page so its shortcuts go on working.
      const shownId = selectedSkill?.id ?? mcp.selected?.id ?? null
      useEffect(() => {
        if (shownId === null) return undefined
        const frame = requestAnimationFrame(() => {
          const active = document.activeElement
          if (active === null || active === document.body || (pageRef.current?.contains(active) && active !== pageRef.current && active.checkVisibility?.() === false)) pageRef.current?.focus({ preventScroll: true })
        })
        return () => { cancelAnimationFrame(frame) }
      }, [shownId])

      const load = useCallback(async () => {
        setState((current) => ({ status: 'loading', data: current.data, error: null }))
        try {
          const payload = await requestJson(API.list + (sessionId ? '?sessionId=' + encodeURIComponent(sessionId) : ''))
          if (!alive.current) return
          setState({ status: 'ready', data: payload, error: null })
        } catch (error) {
          if (!alive.current) return
          setState({ status: 'error', data: null, error: String(error?.message ?? error) })
        }
      }, [sessionId])

      useEffect(() => { load() }, [load])

      /**
       * Page-scoped keys: the page is not modal, so it only reacts to keys
       * pressed while focus is inside it.
       * @param {KeyboardEvent} event - the keydown event.
       * @returns {void}
       */
      const onKeyDown = (event) => {
        const page = pageRef.current
        if (!page || event.defaultPrevented) return
        if (skillDiscovery.state !== null || mcp.discovery !== null) {
          if (event.key === 'Escape' && !skillDiscovery.busy && !mcp.busy) { event.preventDefault(); closeImport() }
          return
        }
        const mcpView = selectedSource === MCP_SOURCE
        const formOpen = !!skillDraft || !!deleteTarget || !!mcp.draft
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !formOpen) {
          event.preventDefault()
          event.stopPropagation()
          page.querySelector('.dsm_search')?.focus()
          // A narrow page shows either the list or the detail.
          if (!page.querySelector('.dsm_search')?.offsetParent) {
            if (mcpView) mcp.select(null)
            else setSelectedSkill(null)
            requestAnimationFrame(() => { page.querySelector('.dsm_search')?.focus() })
          }
        } else if (event.key === 'Escape' && mcpView) {
          if (mcp.busy) return
          if (mcp.draft) { event.preventDefault(); mcp.cancelDraft() }
          else if (mcp.confirmDelete) { event.preventDefault(); mcp.cancelDelete(); requestAnimationFrame(() => page.querySelector('[data-mcp-action="delete"]')?.focus()) }
          else if (mcp.selected) { event.preventDefault(); mcp.select(null) }
        } else if (event.key === 'Escape') {
          if (busy) return
          if (deleteTarget) { event.preventDefault(); setDeleteTarget(null); requestAnimationFrame(() => page.querySelector('[data-skill-action="delete"]')?.focus()) }
          else if (skillDraft) { event.preventDefault(); setSkillDraft(null); requestAnimationFrame(() => page.querySelector('[data-skill-action="' + skillTrigger.current + '"]')?.focus()) }
          else if (selectedSkill) { event.preventDefault(); setSelectedSkill(null) }
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          // Roving focus over the visible rows. Focus only — moving does not
          // fetch a preview, so holding the key cannot storm the host.
          const active = document.activeElement
          const inList = active instanceof Element
            && (active.closest('.dsm_listScroll') !== null || active.closest('.dsm_searchField') !== null)
          if (!inList) return
          const rows = [...page.querySelectorAll('.dsm_listScroll .dsm_skillPick:not(:disabled)')]
          if (rows.length === 0) return
          event.preventDefault()
          const index = rows.indexOf(active.closest?.('.dsm_skillPick'))
          const step = event.key === 'ArrowDown' ? 1 : -1
          const target = index === -1
            ? (step === 1 ? rows[0] : rows[rows.length - 1])
            : rows[Math.min(rows.length - 1, Math.max(0, index + step))]
          target?.focus()
          target?.scrollIntoView({ block: 'nearest' })
        }
      }

      const pickSkill = useCallback((skill, { fresh = false } = {}) => {
        setSelectedSkill(skill)
        setCopied(false)
        if (typeof skill.path !== 'string') return
        const key = skill.source + ':' + skill.name
        if (!fresh && details[key]?.status === 'ready') return
        setDetails((current) => (current[key]?.status === 'ready' ? current : { ...current, [key]: { status: 'loading' } }))
        requestJson(API.detail + (sessionId ? '?sessionId=' + encodeURIComponent(sessionId) + '&' : '?') + 'source=' + encodeURIComponent(skill.source) + '&name=' + encodeURIComponent(skill.name))
          .then((payload) => {
            if (!alive.current) return
            setDetails((current) => ({ ...current, [key]: { status: 'ready', content: payload.content ?? '', truncated: payload.truncated === true } }))
          })
          .catch((error) => {
            if (!alive.current) return
            setDetails((current) => ({ ...current, [key]: { status: 'error', error: String(error?.message ?? error) } }))
          })
      }, [details, sessionId])

      const startSkill = (mode) => {
        skillTrigger.current = mode
        setSkillError(null)
        setActionError(null)
        setSkillDraft({ mode, scope: !sessionId || selectedSource.startsWith('user-') ? 'user' : 'project', kind: 'local', name: '', description: '', instructions: '', localSource: '', githubSource: '', directory: '', ref: '' })
      }
      const confirmSkillDelete = async () => {
        if (!deleteTarget || skillPending.current) return
        skillPending.current = true
        setBusy(true)
        setSkillError(null)
        const target = deleteTarget
        try {
          await postJson(API.delete, { sessionId, source: target.source, slug: target.slug, format: target.format,
            path: target.path, bytes: target.bytes, updatedAt: target.updatedAt, symlink: target.symlink })
          if (!alive.current) return
          setDeleteTarget(null)
          setSelectedSkill(null)
          setDetails({})
          setFeedback(null)
          await load()
          if (alive.current) { setAddedNote(t('skill.deleted', { name: target.name })); pageRef.current?.focus() }
        } catch (error) {
          if (alive.current) setSkillError(String(error?.message ?? error))
        } finally {
          skillPending.current = false
          if (alive.current) setBusy(false)
        }
      }
      const submitSkill = async () => {
        if (!skillDraft || skillPending.current) return
        skillPending.current = true
        setBusy(true)
        setSkillError(null)
        const draft = skillDraft
        try {
          const request = { sessionId, scope: draft.scope, ...(draft.mode === 'create'
            ? { name: draft.name.trim(), description: draft.description, instructions: draft.instructions }
            : { kind: draft.kind, source: draft.kind === 'local' ? draft.localSource : draft.githubSource, directory: draft.directory, ref: draft.ref }) }
          const payload = await postJson(API[draft.mode], request)
          if (!alive.current) return
          setSkillDraft(null)
          setSelectedSource(payload.skill.source)
          setQuery('')
          setFeedback(null)
          setAddedNote(t(draft.mode === 'create' ? 'skill.created' : 'skill.installed', { name: payload.skill.name }))
          await load()
          if (alive.current) { pickSkill(payload.skill, { fresh: true }); pageRef.current?.focus() }
        } catch (error) {
          if (alive.current) setSkillError(String(error?.message ?? error))
        } finally {
          skillPending.current = false
          if (alive.current) setBusy(false)
        }
      }

      const copyPath = useCallback(async () => {
        const path = selectedSkill?.path
        if (typeof path !== 'string') return
        try {
          if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
          await navigator.clipboard.writeText(path)
          if (alive.current) { setCopied(true); setFeedback(t('action.copied')); setActionError(null) }
        } catch {
          if (alive.current) setActionError('copy-failed')
        }
      }, [selectedSkill])

      const selectSource = (id) => { setSelectedSource(id); setQuery(''); setSelectedSkill(null) }
      const mcpNav = { count: mcp.state.data === null ? null : mcp.servers.length, running: mcp.servers.filter(server => mcpStateBadge(server).running).length }
      // Each kind has its own import page, opened from its own action.
      const openImport = (kind) => {
        setImportAgent(null)
        setAddedNote(null)
        if (kind === 'skills') skillDiscovery.open()
        else mcp.discover()
      }
      const closeImport = () => { skillDiscovery.close(); mcp.closeDiscover() }
      // One action imports both kinds: skills first, then MCP servers.
      const importAll = async () => {
        if (skillDiscovery.picked.length > 0) await skillDiscovery.importPicked()
        if (Object.keys(mcp.picked).length > 0) { if (await mcp.importPicked()) setSelectedSource(MCP_SOURCE) }
      }
      const detailKey = selectedSkill === null ? null : selectedSkill.source + ':' + selectedSkill.name
      // After a reload the selected row is a stale object; re-read it from the
      // fresh catalog so badges show the current file.
      const currentSkill = useMemo(() => {
        if (selectedSkill === null || state.data === null) return selectedSkill
        for (const group of state.data.groups ?? []) {
          for (const row of group.skills ?? []) if (row.id === selectedSkill.id && row.path === selectedSkill.path) return row
        }
        return selectedSkill
      }, [selectedSkill, state.data])

      const catalogBody = state.status === 'error'
        ? h('div', { key: 'error', className: 'dsm_status dsm_statusError' },
          t('status.error', { error: state.error }),
          ' ',
          h('button', { type: 'button', className: 'dsm_button', onClick: () => { load() } }, t('action.retry')))
        : state.data === null
          ? h('div', { key: 'loading', className: 'dsm_body' }, h('div', { className: 'dsm_sources' }), h('div', { className: 'dsm_list' }, Skeleton(t('status.loading'))), h('div', { className: 'dsm_preview' }))
          : CatalogView({
            data: state.data,
            selectedSkill: currentSkill,
            onSelectSkill: pickSkill,
            onBack: () => setSelectedSkill(null),
            detail: detailKey === null ? null : details[detailKey] ?? null,
            onCopyPath: copyPath,
            copied,
            busy,
            onDelete: skill => { setSkillError(null); setActionError(null); setDeleteTarget(skill) },
            selectedSource,
            onSelectSource: selectSource,
            query,
            onQuery: setQuery,
            mcpNav,
          })

      // One page for skills and MCP: the source column lists skill sources and
      // the MCP servers entry; header actions follow what is selected.
      const mcpMode = selectedSource === MCP_SOURCE
      const importOpen = skillDiscovery.state !== null || mcp.discovery !== null
      const importKind = skillDiscovery.state !== null && mcp.discovery !== null ? 'both' : skillDiscovery.state !== null ? 'skills' : 'mcp'
      const editing = !!skillDraft || !!deleteTarget || !!mcp.draft || importOpen
      const mcpBody = mcp.state.status === 'error'
        ? h('div', { key: 'mcp-error', className: 'dsm_status dsm_statusError' }, t('mcp.loadError', { error: errorText(mcp.state.error) }), ' ',
          h('button', { type: 'button', className: 'dsm_button', onClick: () => { mcp.load() } }, t('action.retry')))
        : McpView({ mcp, onBack: () => mcp.select(null), nav: SourceColumn({ data: state.data, selected: selectedSource, onSelect: selectSource, mcp: mcpNav }) })
      // One toast for both kinds: results fade, errors stay until dismissed.
      const formOpen = !!mcp.draft || !!skillDraft || !!deleteTarget
      const toastError = formOpen || importOpen ? null : mcp.error ? t('action.failed', { error: errorText(mcp.error) }) : actionError ? t('action.failed', { error: errorText(actionError) }) : null
      const toastText = importOpen ? null : mcp.feedback || feedback || addedNote
      const pending = busy || mcp.busy || skillDiscovery.busy
      const body = importOpen
        ? ImportView({ skills: skillDiscovery, mcp, hasSession: !!sessionId, agent: importAgent, onAgent: setImportAgent, onImport: importAll, kind: importKind })
        : mcp.draft ? h(McpForm, {
          draft: mcp.draft, busy: mcp.busy, error: mcp.error,
          onChange: mcp.changeDraft, onCancel: mcp.cancelDraft, onSubmit: mcp.submitDraft,
        }) : deleteTarget ? h(SkillDeleteForm, {
          skill: deleteTarget, busy, error: skillError, onConfirm: confirmSkillDelete,
          onCancel: () => { setDeleteTarget(null); requestAnimationFrame(() => pageRef.current?.querySelector('[data-skill-action="delete"]')?.focus()) },
        }) : skillDraft ? h(SkillAddForm, {
          draft: skillDraft, busy, error: skillError, data: state.data, hasSession: !!sessionId,
          onChange: (field, value) => setSkillDraft(current => ({ ...current, [field]: value })),
          onCancel: () => { setSkillDraft(null); requestAnimationFrame(() => pageRef.current?.querySelector('[data-skill-action="' + skillTrigger.current + '"]')?.focus()) },
          onSubmit: submitSkill,
        }) : mcpMode ? mcpBody : catalogBody

      return h('section', {
        className: 'dsm_page',
        ref: pageRef,
        tabIndex: -1,
        'aria-label': t('entry.label'),
        'data-dsh-plugin': 'dsh-skills-mcp',
        'data-dsh-part': 'skill-page',
        onKeyDown,
      },
      // Same page head as the context-insight page: a plain title row on the
      // canvas, pill controls, and the window-drag mark for macOS chrome.
      h('div', { key: 'top', className: 'dsm_top', 'data-window-drag': true }, h('div', { className: 'dsm_head' },
        h('h1', { className: 'dsm_title' }, t('entry.label')),
      ),
      // Every action has a fixed place beside the title, grouped by kind,
      // whatever the source column selects. Forms and imports bring their own.
      editing ? null : h('div', { key: 'actions', className: 'dsm_actionBar', role: 'toolbar', 'aria-label': t('actions.label') },
        h('div', { className: 'dsm_actionGroup', role: 'group', 'aria-label': t('nav.skills') },
          h('span', { className: 'dsm_actionGroupLabel' }, SparkGlyph(14), h('span', null, t('nav.skills'))),
          h('button', { type: 'button', className: 'dsm_pill', 'data-skill-action': 'create', disabled: pending || editing || !state.data, onClick: () => startSkill('create') }, PlusGlyph(), h('span', { 'data-short': t('actions.short.create') }, t('actions.createSkill'))),
          h('button', { type: 'button', className: 'dsm_pill', 'data-skill-action': 'install', disabled: pending || editing || !state.data, onClick: () => startSkill('install') }, DownloadGlyph(), h('span', { 'data-short': t('actions.short.install') }, t('actions.installSkill'))),
          h('button', { type: 'button', className: 'dsm_pill', 'data-action': 'import-skills', disabled: pending || editing || !state.data, onClick: () => openImport('skills') }, ImportGlyph(), h('span', { 'data-short': t('actions.short.import') }, t('actions.importSkills')))),
        h('div', { className: 'dsm_actionGroup', role: 'group', 'aria-label': t('nav.mcpServers') },
          h('span', { className: 'dsm_actionGroupLabel' }, PlugGlyph(14), h('span', null, t('nav.mcp'))),
          h('button', { type: 'button', className: 'dsm_pill', 'data-mcp-action': 'create', disabled: pending || editing || !mcp.state.data?.available,
            title: mcp.state.data && !mcp.state.data.available ? t('mcp.unavailable') : undefined,
            onClick: () => { setSelectedSource(MCP_SOURCE); setSelectedSkill(null); mcp.startCreate() } }, PlusGlyph(), h('span', { 'data-short': t('actions.short.add') }, t('actions.addMcp'))),
          h('button', { type: 'button', className: 'dsm_pill', 'data-action': 'import-mcp', disabled: pending || editing || !mcp.state.data?.available, onClick: () => openImport('mcp') }, ImportGlyph(), h('span', { 'data-short': t('actions.short.import') }, t('actions.importMcp')))),
        h('button', {
          key: 'refresh', type: 'button', className: 'dsm_iconAction dsm_actionRefresh',
          'aria-label': state.status === 'loading' || mcp.state.status === 'loading' ? t('action.refreshing') : t('action.refresh'),
          title: t('action.refresh'),
          'data-loading': state.status === 'loading' || mcp.state.status === 'loading' || undefined,
          disabled: pending || editing || state.status === 'loading' || mcp.state.status === 'loading',
          onClick: () => { setFeedback(null); load(); mcp.load(); if (selectedSkill) pickSkill(selectedSkill, { fresh: true }) },
        }, RefreshGlyph()))),
      body,
      h('div', { className: 'dsm_toastArea', role: toastError ? 'alert' : 'status', 'aria-live': 'polite' }, toastError || toastText
        ? h('div', { key: toastError ?? toastText, className: 'dsm_toast', 'data-error': !!toastError }, h('span', null, toastError ?? toastText),
          toastError ? h('button', { type: 'button', className: 'dsm_toastClose', 'aria-label': t('action.dismiss'), onClick: () => { setActionError(null); mcp.clearError() } }, '×') : null)
        : null))
    }

    /**
     * Build the main-area panel component bound to the sessions service. The
     * page is keyed by Session so switching conversations starts it fresh.
     * @param {object | undefined} sessions - the client sessions service.
     * @returns {Function} the panel component.
     */
    function createSkillManagerRoute(sessions) {
      return function SkillManagerRoute() {
        const sessionId = useCurrentSession(sessions)
        return h(SkillManagerPage, { key: sessionId ?? 'library', sessionId })
      }
    }

    /**
     * The left-sidebar entry icon; the sidebar owns the button, label and
     * selected state around it.
     * @param {{ size?: number }} props - the sidebar's icon share.
     * @returns {object} the svg element.
     */
    function SkillManagerIcon({ size }) {
      return SparkGlyph(typeof size === 'number' ? size : 18)
    }

    /* -------------------------------------------------------------- *
     * Plugin body
     * -------------------------------------------------------------- */

    /** Client services this plugin waits for. */
    const inject = ['slots', 'locale', 'sessions']

    /**
     * Register copy, the standalone main-area page and its left-sidebar entry.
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
      }, 'skills-mcp: dictionaries')
      try {
        boundTranslate = ctx.locale.bind(NS)
      } catch { /* the local dictionary stays in charge */ }

      const Route = createSkillManagerRoute(ctx.sessions)
      // The page and its launcher are separate registrations; both follow the
      // declaring region's lifetime and are released on disposal.
      ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main', key: PANEL_ID, locale: NS,
      }, Route)), 'skills-mcp: main page')
      ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist', id: PANEL_ID, order: PANEL_ORDER, locale: NS,
        label: () => t('entry.label'),
      }, SkillManagerIcon)), 'skills-mcp: sidebar entry')
      ctx.effect(() => () => {
        // Leave the page only when it is the selected one; never reset another.
        try {
          const layout = typeof ctx.get === 'function' ? ctx.get('layout') : undefined
          if (layout?.panelInfo?.getSnapshot?.().activePanelId === PANEL_ID) layout.selectPanel(null)
        } catch { /* the layout already retained its own selection */ }
      }, 'skills-mcp: leave page on dispose')
    }

    exports.apply = apply
    exports.inject = inject
    exports.API = API
    exports.PANEL_ID = PANEL_ID
    exports.zh = zh
    exports.en = en
    exports.buildBuckets = buildBuckets
    exports.visibleSkills = visibleSkills
    exports.skillBadges = skillBadges
    exports.formatBytes = formatBytes
    exports.SearchField = SearchField
    exports.CatalogView = CatalogView
    exports.SkillManagerPage = SkillManagerPage
    exports.SkillManagerIcon = SkillManagerIcon
    exports.createSkillManagerRoute = createSkillManagerRoute
    exports.currentSessionId = currentSessionId
    exports.McpView = McpView
    exports.McpForm = McpForm
    exports.ImportView = ImportView
    exports.SourceColumn = SourceColumn
    exports.agentGroups = agentGroups
    exports.agentOf = agentOf
    exports.DiscoverShell = DiscoverShell
    exports.mcpDraft = mcpDraft
    exports.draftConfig = draftConfig
    exports.textToDict = textToDict
    exports.dictToText = dictToText
    return module.exports
  },
})
