/** DSH session-local skill management UI; uses the host sessions selection feed. */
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
      toggle: '/api/skill-manager/toggle',
      groups: '/api/skill-manager/groups',
      groupsMutate: '/api/skill-manager/groups/mutate',
    }

    /** Locale namespace owned by this plugin. */
    const NS = 'skill-manager'

    /** Id of the built-in group, mirrored from lib/groups.js. */
    const DEFAULT_GROUP_ID = 'default'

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
      '.dsm_card{box-sizing:border-box;display:flex;flex-direction:column;width:min(1360px,96vw);height:min(88vh,960px);overflow:hidden;border-radius:20px;background:var(--dsw-alias-bg-overlay,#fdfdfd);color:var(--dsw-alias-label-primary,#1c1e26);box-shadow:0 22px 64px #00000045}',
      '.dsm_head{flex:none;display:flex;align-items:center;gap:14px;padding:20px 24px;border-bottom:1px solid var(--dsw-alias-border-l1,#e5e7eb);background:var(--dsw-alias-bg-base,#fff)}',
      '.dsm_headGlyph{flex:none;width:40px;height:40px;display:inline-flex;align-items:center;justify-content:center;border-radius:9px;color:#6d5ae0;background:color-mix(in srgb,#6d5ae0 12%,transparent)}',
      '.dsm_headText{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}',
      '.dsm_title{margin:0;font-size:19px;font-weight:650;line-height:26px;letter-spacing:-.03em}',
      '.dsm_subtitle{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:15px;color:var(--dsw-alias-label-tertiary,#8a8f9c)}',
      '.dsm_headActions{flex:none;display:flex;align-items:center;gap:6px}',
      '.dsm_tabs{flex:none;display:flex;align-items:center;gap:4px;padding:2px;border-radius:10px;background:var(--dsw-alias-fill-l1,#f1f2f4)}',
      '.dsm_tab{border:0;border-radius:8px;padding:5px 12px;background:transparent;color:var(--dsw-alias-label-secondary,#5f6672);font:inherit;font-size:12px;cursor:pointer}',
      '.dsm_tab[data-on=true]{background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1c1e26);font-weight:620;box-shadow:0 1px 3px #0f172a1a}',
      '.dsm_button{border:1px solid var(--dsw-alias-border-l1,#dfe1e6);border-radius:8px;background:var(--dsw-alias-fill-l1,#f4f5f7);color:var(--dsw-alias-label-primary,#3a3f4b);padding:7px 12px;font:inherit;font-size:12px;cursor:pointer}',
      '.dsm_button:hover{background:var(--dsw-alias-interactive-bg-hover,#e9eaee)}',
      '.dsm_button:disabled{cursor:default;opacity:.55}',
      '.dsm_body{flex:1;min-height:0;display:grid;grid-template-columns:224px minmax(300px,1fr) minmax(330px,1.15fr);grid-template-areas:"sources list preview"}',
      '.dsm_sources{grid-area:sources;min-height:0;overflow:auto;padding:10px 8px;border-right:1px solid var(--dsw-alias-border-l1,#e5e7eb);background:var(--dsw-alias-bg-layer-1,#f8f9fb)}',
      '.dsm_groupCol{grid-area:sources;min-height:0;display:flex;flex-direction:column;border-right:1px solid var(--dsw-alias-border-l1,#e5e7eb);background:var(--dsw-alias-bg-layer-1,#f8f9fb)}',
      '.dsm_groupScroll{flex:1;min-height:0;overflow:auto;padding:0 8px 10px}',
      '.dsm_colHead{flex:none;display:flex;align-items:center;gap:6px;padding:10px 10px 6px}',
      '.dsm_colTitle{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;font-weight:660;line-height:16px;color:var(--dsw-alias-label-primary,#2f3542)}',
      '.dsm_bucket{margin:0 0 12px}',
      '.dsm_bucketTitle{margin:0 6px 1px;font-size:11px;font-weight:660;line-height:16px;color:var(--dsw-alias-label-primary,#2f3542)}',
      '.dsm_bucketHint{margin:0 6px 5px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#a0a5b1)}',
      '.dsm_sourceRow{box-sizing:border-box;width:100%;display:flex;flex-direction:column;gap:1px;padding:6px 8px;margin:0 0 2px;border:1px solid transparent;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}',
      '.dsm_sourceRow:hover{background:var(--dsw-alias-interactive-bg-hover,#0000000a)}',
      '.dsm_sourceRow[data-on=true]{background:var(--dsw-alias-bg-base,#fff);border-color:var(--dsw-alias-border-l2,#d7dae0);box-shadow:0 1px 3px #0f172a14}',
      '.dsm_sourceTop{display:flex;align-items:center;gap:6px}',
      '.dsm_sourceName{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;font-weight:560;line-height:18px}',
      '.dsm_sourceCount{flex:none;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#8a8f9c);font-variant-numeric:tabular-nums}',
      '.dsm_sourcePath{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,Consolas,monospace;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#a0a5b1)}',
      '.dsm_sourceNote{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#a0a5b1)}',
      '.dsm_groupRow{box-sizing:border-box;width:100%;display:block;padding:12px;margin:0 0 6px;border:1px solid transparent;border-radius:9px;background:transparent;color:inherit;font:inherit;text-align:left}',
      '.dsm_groupRow[data-on=true]{background:var(--dsw-alias-bg-base,#fff);border-color:var(--dsw-alias-border-l2,#d7dae0);box-shadow:0 1px 3px #0f172a14}',
      '.dsm_groupPick{display:flex;flex-direction:column;gap:2px;width:100%;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}',
      '.dsm_groupTop{display:flex;align-items:center;gap:6px}',
      '.dsm_groupName{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:620;line-height:20px}',
      '.dsm_groupMeta{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#a0a5b1)}',
      '.dsm_groupActions{display:flex;flex-wrap:wrap;gap:4px;margin-top:7px}',
      '.dsm_miniButton{border:1px solid var(--dsw-alias-border-l1,#dfe1e6);border-radius:6px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#4b5563);padding:5px 9px;font:inherit;font-size:12px;line-height:18px;cursor:pointer}',
      '.dsm_miniButton:hover{background:var(--dsw-alias-interactive-bg-hover,#eef0f4)}',
      '.dsm_miniButton:disabled{cursor:default;opacity:.5}',
      '.dsm_miniButton[data-tone=danger]{color:#b42318;border-color:#f2cdc9}',
      '.dsm_miniButton[data-tone=primary]{color:#fff;background:var(--dsw-alias-text-brand,#2f6bff);border-color:var(--dsw-alias-text-brand,#2f6bff)}',
      '.dsm_form{display:flex;flex-direction:column;gap:6px;margin:0 8px 8px;padding:9px;border:1px solid var(--dsw-alias-border-l2,#d7dae0);border-radius:10px;background:var(--dsw-alias-bg-base,#fff)}',
      '.dsm_input{box-sizing:border-box;width:100%;padding:5px 8px;border:1px solid var(--dsw-alias-border-l1,#dfe1e6);border-radius:7px;background:var(--dsw-alias-fill-l1,#f8f9fb);color:inherit;font:inherit;font-size:11.5px}',
      '.dsm_formRow{display:flex;gap:6px;justify-content:flex-end}',
      '.dsm_note{margin:0 8px 8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#8a8f9c)}',
      '.dsm_noteWarn{color:#b45309}',
      '.dsm_noteError{color:#b42318}',
      '.dsm_chips{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin:2px 0 9px}',
      '.dsm_chipLabel{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#8a8f9c)}',
      '.dsm_chip{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--dsw-alias-border-l1,#dfe1e6);border-radius:99px;padding:2px 10px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#4b5563);font:inherit;font-size:10.5px;line-height:16px;cursor:pointer}',
      '.dsm_chip[data-on=true]{color:#fff;background:var(--dsw-alias-text-brand,#2f6bff);border-color:var(--dsw-alias-text-brand,#2f6bff)}',
      '.dsm_chip:disabled{cursor:default;opacity:.65}',
      '.dsm_list{grid-area:list;min-height:0;display:flex;flex-direction:column;border-right:1px solid var(--dsw-alias-border-l1,#e5e7eb)}',
      '.dsm_search{flex:none;box-sizing:border-box;width:calc(100% - 20px);margin:10px;padding:6px 9px;border:1px solid var(--dsw-alias-border-l1,#dfe1e6);border-radius:8px;background:var(--dsw-alias-fill-l1,#f4f5f7);color:inherit;font:inherit;font-size:12px}',
      '.dsm_listScroll{flex:1;min-height:0;overflow:auto;padding:0 8px 10px}',
      '.dsm_skillRow{box-sizing:border-box;width:100%;display:flex;align-items:flex-start;gap:6px;padding:12px;margin:0 0 5px;border:1px solid transparent;border-radius:9px;background:transparent;color:inherit;font:inherit;text-align:left}',
      '.dsm_skillPick{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}',
      '.dsm_skillRow[data-off=true] .dsm_skillPick{opacity:.55}',
      '.dsm_skillRow:hover{background:var(--dsw-alias-interactive-bg-hover,#0000000a)}',
      '.dsm_skillRow[data-on=true]{background:var(--dsw-alias-bg-layer-1,#f2f4f8);border-color:var(--dsw-alias-border-l2,#d7dae0)}',
      '.dsm_rowActions{flex:none;display:flex;align-items:center;gap:5px;padding-top:2px}',
      '.dsm_switchWrap{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.dsm_switchWrap[data-compact]{flex:none;padding-top:2px}',
      '.dsm_switchLabel{font-size:12px;color:var(--dsw-alias-text-secondary,#6b7280)}',
      '.dsm_switch{position:relative;flex:none;width:34px;height:20px;padding:0;border:0;border-radius:10px;background:var(--dsw-alias-border-l2,#d7dae0);cursor:pointer;transition:background .16s ease}',
      '.dsm_switch:disabled{cursor:not-allowed;opacity:.45}',
      '.dsm_switch[data-on]{background:var(--dsw-alias-text-brand,#2f6bff)}',
      '.dsm_switch[data-busy]{opacity:.6;cursor:progress}',
      '.dsm_switch:focus-visible{outline:2px solid var(--dsw-alias-text-brand,#2f6bff);outline-offset:2px}',
      '.dsm_switchKnob{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px #0000002e;transition:transform .16s ease}',
      '.dsm_switch[data-on] .dsm_switchKnob{transform:translateX(14px)}',
      '.dsm_switchError{font-size:12px;color:var(--dsw-alias-text-error,#c0392b)}',
      '.dsm_switchState{margin:0 0 6px;font-size:12px;color:var(--dsw-alias-text-secondary,#6b7280)}',
      '.dsm_switchState[data-on]{color:var(--dsw-alias-text-brand,#2f6bff)}',
      '.dsm_previewTitleRow{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}',
      '.dsm_skillName{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,Consolas,monospace;font-size:13px;font-weight:620;line-height:20px}',
      '.dsm_skillDesc{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:12px;line-height:19px;color:var(--dsw-alias-label-secondary,#6b7280)}',
      '.dsm_badges{display:flex;flex-wrap:wrap;gap:4px}',
      '.dsm_badge{border:1px solid var(--dsw-alias-border-l1,#dde3f8);border-radius:99px;padding:0 6px;font-size:10px;line-height:17px;color:var(--dsw-alias-label-secondary,#4353a3);background:var(--dsw-alias-fill-l1,#eef2ff)}',
      '.dsm_badgeOk{color:#0f7a50;background:#ecfdf5;border-color:#c9f0dd}',
      '.dsm_badgeWarn{color:#b45309;background:#fffbeb;border-color:#fde68a}',
      '.dsm_badgeError{color:#b42318;background:#feeceb;border-color:#fbdcd9}',
      '.dsm_badgeMuted{color:var(--dsw-alias-label-tertiary,#8a8f9c);background:var(--dsw-alias-fill-l1,#f1f2f4);border-color:var(--dsw-alias-border-l1,#e3e5e9)}',
      '.dsm_preview{grid-area:preview;min-height:0;display:flex;flex-direction:column;overflow:hidden}',
      '.dsm_previewHead{flex:none;padding:22px 24px 16px;border-bottom:1px solid var(--dsw-alias-border-l1,#e5e7eb)}',
      '.dsm_previewTitle{display:flex;align-items:center;gap:8px;margin:0 0 6px;font-family:ui-monospace,Consolas,monospace;font-size:14px;font-weight:660;line-height:20px}',
      '.dsm_previewDesc{margin:0 0 8px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-primary,#3a3f4b)}',
      '.dsm_metaRow{display:flex;gap:8px;margin:2px 0;font-size:12px;line-height:19px}',
      '.dsm_metaKey{flex:none;width:64px;color:var(--dsw-alias-label-tertiary,#a0a5b1)}',
      '.dsm_metaValue{min-width:0;flex:1;word-break:break-all;color:var(--dsw-alias-label-secondary,#5f6672)}',
      '.dsm_mono{font-family:ui-monospace,Consolas,monospace}',
      '.dsm_previewBody{flex:1;min-height:0;overflow:auto;padding:18px 24px 24px}',
      '.dsm_sectionLabel{margin:0 0 6px;font-size:10px;font-weight:620;line-height:14px;letter-spacing:.02em;color:var(--dsw-alias-label-tertiary,#a0a5b1)}',
      '.dsm_content{margin:0;padding:12px;border:1px solid var(--dsw-alias-border-l1,#e5e7eb);border-radius:10px;background:var(--dsw-alias-bg-layer-1,#f8f9fb);font-family:ui-monospace,Consolas,monospace;font-size:12px;line-height:1.8;white-space:pre-wrap;word-break:break-word}',
      '.dsm_status{padding:18px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary,#6b7280);text-align:center}',
      '.dsm_statusError{color:var(--dsw-alias-state-error-primary,#b42318)}',
      '.dsm_notice{margin:0 0 10px;padding:7px 9px;border-radius:8px;background:var(--dsw-alias-fill-l1,#f4f5f7);font-size:10px;line-height:15px;color:var(--dsw-alias-label-tertiary,#8a8f9c)}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_card,body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_head{background:#2c2c2e;color:#f2f2f7}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_sources,body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_groupCol,body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_content{background:#1e1e20;border-color:#ffffff14}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_button,body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_search,body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_input,body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_miniButton,body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_chip{background:#ffffff14;border-color:#ffffff1f;color:#f2f2f7}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_tabs{background:#ffffff0f}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_tab[data-on=true]{background:#3a3a3c;color:#f2f2f7}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_form{background:#2c2c2e;border-color:#ffffff1f}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_sourceRow[data-on=true],body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_groupRow[data-on=true]{background:#3a3a3c;border-color:#ffffff1f}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_skillRow[data-on=true]{background:#3a3a3c;border-color:#ffffff1f}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_switch{background:#5a5a5e}',

      '.dsm_card .dsm_switch{min-height:20px}.dsm_switchState[data-on]{color:var(--dsm-accent)}.dsm_groupCol .dsm_colHead{flex-wrap:wrap}.dsm_groupCol .dsm_colTitle{flex-basis:100%}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_card{color-scheme:dark;--dsw-alias-text-error:#ffaca6;--dsw-alias-bg-base:#2c2c2e;--dsw-alias-bg-layer-1:#242427;--dsw-alias-fill-l1:#ffffff0b;--dsw-alias-border-l1:#ffffff18;--dsw-alias-border-l2:#ffffff28;--dsw-alias-label-primary:#f2f2f7;--dsw-alias-label-secondary:#babac5;--dsw-alias-label-tertiary:#9999a8;--dsw-alias-text-brand:#a79df8;--dsw-alias-text-secondary:#babac5;--dsw-alias-interactive-bg-hover:#ffffff0c}.dsm_card .dsm_miniButton[data-tone=primary]{color:#fff}body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_miniButton[data-tone=primary],body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_chip[data-on=true]{background:#7469c8;border-color:#7469c8;color:#fff}',
      'body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_searchField .dsm_search{background:transparent}.dsm_search::placeholder{color:var(--dsw-alias-label-tertiary,#858c9a)}',
      '.dsm_card .dsm_search:focus-visible{outline:none}body[data-ds-dark-theme]:not([data-dsh-skin]) .dsm_switch[data-on]{background:var(--dsm-accent)}',
      '.dsm_card{--dsm-accent:var(--dsw-alias-text-brand,#635bce);--dsm-line:var(--dsw-alias-border-l1,#e6e8ee);font-size:13px;line-height:1.5;border:1px solid var(--dsm-line)}',
      '.dsm_card *{box-sizing:border-box}.dsm_card button,.dsm_card input{transition:background .15s,border-color .15s,box-shadow .15s}.dsm_card button:focus-visible,.dsm_card input:focus-visible,.dsm_card summary:focus-visible{outline:2px solid var(--dsm-accent);outline-offset:3px}.dsm_card button:disabled{cursor:not-allowed}.dsm_card button{min-height:30px}',
      '.dsm_headGlyph{color:var(--dsm-accent);background:color-mix(in srgb,var(--dsm-accent) 10%,transparent);border-radius:12px}.dsm_subtitle{font-size:12px;line-height:19px}.dsm_headActions{gap:8px}',
      '.dsm_toolbar{flex:none;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 24px;border-bottom:1px solid var(--dsm-line)}.dsm_tabs{padding:4px;gap:4px}.dsm_tab{padding:7px 14px;font-size:13px}.dsm_sessionStatus{display:flex;align-items:center;gap:8px;color:var(--dsw-alias-label-secondary,#687080);font-size:12px;min-width:0}.dsm_sessionDot{width:7px;height:7px;border-radius:50%;flex:none;background:#969daa}.dsm_sessionDot[data-on=true]{background:#199b75}.dsm_sessionStatus span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dsm_sources{padding:16px 10px}.dsm_bucket{margin-top:24px}.dsm_bucketHint{margin-top:4px;margin-bottom:8px}.dsm_sourceRow{padding:9px 10px}.dsm_sourceCount{padding:1px 6px;border-radius:6px;background:var(--dsw-alias-fill-l1,#eef0f5)}.dsm_sourceRow[data-on=true],.dsm_groupRow[data-on=true]{border-color:color-mix(in srgb,var(--dsm-accent) 28%,var(--dsm-line))}.dsm_sourceRow[data-on=true] .dsm_sourceName,.dsm_groupRow[data-on=true] .dsm_groupName{color:var(--dsm-accent)}',
      '.dsm_colHead{padding:16px 14px 12px;gap:10px}.dsm_colTitle{font-size:13px;line-height:20px}.dsm_groupPick{gap:5px}.dsm_groupActions{gap:6px;margin-top:12px}.dsm_groupActions>.dsm_miniButton[data-tone=primary]{flex-basis:100%}.dsm_groupRow .dsm_form{margin:12px 0 0;padding:10px}.dsm_groupScroll{padding:0 10px 16px}.dsm_note{margin:0 14px 10px;overflow-wrap:anywhere}.dsm_store{flex:none;padding:12px 14px;border-top:1px solid var(--dsm-line);font-size:11px;color:var(--dsw-alias-label-tertiary,#8a8f9c)}.dsm_store summary{cursor:pointer}.dsm_store p{overflow-wrap:anywhere;margin:8px 0 0}',
      '.dsm_searchField{flex:none;display:flex;align-items:center;gap:8px;margin:14px;padding:0 10px;border:1px solid var(--dsm-line);border-radius:10px;background:var(--dsw-alias-fill-l1,#f5f6f9);color:var(--dsw-alias-label-tertiary,#858c9a)}.dsm_searchField:focus-within{border-color:var(--dsm-accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsm-accent) 10%,transparent)}.dsm_searchField .dsm_search{flex:1;width:0;min-width:0;margin:0;padding:10px 0;border:0;background:transparent;font-size:13px;outline:none;box-shadow:none}.dsm_search::-webkit-search-cancel-button{display:none}.dsm_searchClear{flex:none;border:0;background:transparent;color:inherit;font:inherit;width:28px;padding:0;font-size:18px}.dsm_searchIcon{flex:none;width:16px;height:16px}',
      '.dsm_listScroll{padding:0 10px 16px}.dsm_skillPick{gap:6px;min-height:36px}.dsm_skillRow[data-on=true]{background:color-mix(in srgb,var(--dsm-accent) 6%,transparent);border-color:color-mix(in srgb,var(--dsm-accent) 25%,var(--dsm-line))}.dsm_skillDesc{line-height:1.6}.dsm_rowActions{gap:8px}.dsm_badges{gap:5px}.dsm_skillCheck{margin:4px 4px 0 0;width:17px;height:17px;accent-color:var(--dsm-accent);flex:none;cursor:pointer}',
      '.dsm_batchBar{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:12px 14px;border-top:1px solid var(--dsm-line);background:var(--dsw-alias-bg-layer-1,#f8f9fb)}.dsm_batchCount{flex:1;font-size:12px;white-space:nowrap}.dsm_batchBar>.dsm_miniButton[data-tone=primary]{margin-left:auto}.dsm_resultCount{padding:0 16px 10px;color:var(--dsw-alias-label-tertiary,#858c9a);font-size:11px}',
      '.dsm_miniButton[data-tone=primary],.dsm_chip[data-on=true]{background:var(--dsm-accent);border-color:var(--dsm-accent);color:#fff}.dsm_miniButton[data-tone=primary]:hover{filter:brightness(.94)}.dsm_switch[data-on]{background:var(--dsm-accent)}.dsm_chip{padding:4px 10px;font-size:12px}.dsm_chipLabel{font-size:12px}.dsm_chips{margin:12px 0}.dsm_previewHead{max-height:58%;overflow:auto}.dsm_previewTitle{flex-wrap:wrap;font-size:17px;line-height:26px;overflow-wrap:anywhere}.dsm_previewTitleRow{flex-wrap:wrap;margin-bottom:10px}.dsm_previewDesc{font-size:13px}.dsm_metaRow{margin:8px 0}.dsm_metaKey{width:62px}.dsm_metaDetails{margin-top:14px}.dsm_metaDetails summary{cursor:pointer;font-size:12px;color:var(--dsw-alias-label-secondary,#687080)}.dsm_content{padding:16px;border-radius:12px}.dsm_notice{padding:10px 12px;font-size:12px;line-height:1.6}.dsm_sectionLabel{font-size:11px;letter-spacing:.05em}.dsm_previewBack{display:none}.dsm_empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:32px;text-align:center;color:var(--dsw-alias-label-tertiary,#858c9a)}.dsm_empty .dsm_headGlyph{width:56px;height:56px;border-radius:16px}.dsm_empty p{margin:0;font-size:13px;max-width:250px;line-height:1.8}',
      '.dsm_feedback{flex:none;min-height:40px;padding:9px 24px;border-top:1px solid var(--dsm-line);display:flex;align-items:center;justify-content:space-between;gap:16px;font-size:12px;color:var(--dsw-alias-label-secondary,#687080)}.dsm_feedback[data-error=true]{color:var(--dsw-alias-text-error,#b42318);background:color-mix(in srgb,#b42318 5%,transparent)}.dsm_shortcut{font-size:11px;opacity:.75;white-space:nowrap}.dsm_input{padding:9px 10px;font-size:13px}.dsm_form{gap:10px;padding:12px}.dsm_form label{display:flex;flex-direction:column;gap:5px;font-size:12px}',
      '@media(max-width:1100px){.dsm_body{grid-template-columns:205px minmax(0,1fr);grid-template-areas:"sources list"}.dsm_preview{display:none}.dsm_body[data-preview=true]{grid-template-areas:"sources preview"}.dsm_body[data-preview=true] .dsm_list{display:none}.dsm_body[data-preview=true] .dsm_preview{display:flex}.dsm_previewBack{display:block;margin-bottom:14px}.dsm_toolbar{gap:10px}.dsm_sessionStatus{max-width:42%}}',
      '@media(max-width:640px){.dsm_card{width:100%;height:100dvh;max-height:100%;border:0;border-radius:0}.dsm_head{padding:14px;gap:10px;flex-wrap:wrap}.dsm_headGlyph{width:32px;height:32px}.dsm_title{font-size:17px}.dsm_headActions{margin-left:auto}.dsm_headActions .dsm_button{font-size:11px;padding:6px 8px}.dsm_toolbar{padding:10px 14px;flex-wrap:wrap;gap:8px}.dsm_sessionStatus{max-width:100%}.dsm_tabs{width:100%}.dsm_tab{flex:1}.dsm_body{grid-template-columns:150px minmax(0,1fr)}.dsm_body[data-preview=true]{grid-template-columns:minmax(0,1fr);grid-template-areas:"preview"}.dsm_body[data-preview=true] .dsm_sources,.dsm_body[data-preview=true] .dsm_groupCol{display:none}.dsm_sourcePath,.dsm_bucketHint{display:none}.dsm_sources,.dsm_groupScroll{padding-left:5px;padding-right:5px}.dsm_sourceRow,.dsm_groupRow{padding:9px 7px}.dsm_colHead{padding:12px 8px;flex-wrap:wrap}.dsm_colTitle{flex-basis:100%}.dsm_skillRow{padding:10px 7px;flex-wrap:wrap}.dsm_skillPick{flex-basis:calc(100% - 32px)}.dsm_rowActions{margin-left:auto}.dsm_searchField{margin:10px 8px}.dsm_previewHead{padding:16px}.dsm_previewBody{padding:16px}.dsm_feedback{padding:9px 14px}.dsm_shortcut{display:none}.dsm_groupName{white-space:normal;overflow-wrap:anywhere}}',
      '@media(prefers-reduced-motion:reduce){.dsm_card *{transition:none!important}}',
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
      "search.clear": "清空搜索",
      "search.results": "{count} 个结果",
      "selection.pick": "选择 {name}",
      "selection.count": "已选 {count} 项",
      "selection.all": "全选结果",
      "selection.clear": "清空选择",
      "selection.add": "加入分组 ({count})",
      "preview.back": "← 返回技能列表",
      "preview.metadata": "文件信息",
      "session.label": "仅当前会话",
      "session.active": "已应用：{name}",
      "feedback.ready": "选择分组、管理技能，仅作用于当前会话",
      "feedback.saved": "已保存到当前会话",
      "feedback.saving": "正在保存…",
      "feedback.copyFailed": "无法复制，请展开文件信息手动复制路径",
      "feedback.shortcut": "⌘ / Ctrl K 搜索 · Esc 返回",
      "group.storeLabel": "会话配置位置",

      'entry.label': '技能管理',
      'entry.tooltip': '浏览本机技能，并用分组管理它们的开关',
      'panel.summary': '共 {total} 个技能 · {effective} 个生效',
      'panel.workspace': '工作区 {cwd}',
      'tab.catalog': '全部技能',
      'tab.groups': '本会话技能分组',
      'action.refresh': '刷新',
      'action.refreshing': '正在刷新',
      'action.close': '关闭',
      'action.copyPath': '复制路径',
      'action.copied': '已复制',
      'action.retry': '重试',
      'status.loading': '正在读取技能…',
      'status.error': '技能读取失败：{error}',
      'status.loadingGroups': '正在读取分组…',
      'status.groupsError': '分组读取失败：{error}',
      'source.all': '全部来源',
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
      'switch.label': '在本分组内启用',
      'switch.on': '已选中；本会话应用后仍遵守技能文件原有的调用限制',
      'switch.off': '已停用：当该分组生效时 Agent 看不到它',
      'switch.busy': '正在写入…',
      'switch.failed': '切换失败：{error}',
      'switch.locked': '无法切换：{reason}',
      'switch.hintShadowed': '该副本被 {source} 覆盖，选择它不会改为加载这个副本',
      'disk.label': '文件当前状态',
      'disk.on': '可被 Agent 加载',
      'disk.off': '已停用（disable-model-invocation）',
      'disk.by': '文件原有状态；会话分组不会修改它',
      'session.reset': '解除本会话限制',
      'session.unconfigured': '尚未应用分组，使用 DSH 原有技能配置',
      'session.current': '会话 {id}',
      'session.required': '请先打开一个会话，再管理它的技能。',
      'group.column': '本会话技能分组',
      'group.new': '新建分组',
      'group.name': '分组名称',
      'group.description': '说明（可选）',
      'group.save': '保存',
      'group.cancel': '取消',
      'group.edit': '编辑',
      'group.delete': '删除',
      'group.confirmDelete': '删除「{name}」？分组内的技能文件不受影响。',
      'group.confirm': '确认删除',
      'group.active': '生效中',
      'group.activate': '应用到本会话',
      'group.activateHint': '仅允许本会话使用分组中开启的本地技能；保留文件自身的调用限制。其他会话及技能文件不受影响。',
      'group.activateImpact': '本会话选择 {enable} 个、排除 {disable} 个本地技能。',
      'group.builtinNote': 'default 分组固定包含全部技能，不能重命名、删除或增删成员，只能改开关。',
      'group.counts': '{total} 个技能 · {enabled} 开 · {disabled} 关',
      'group.members': '分组成员',
      'group.addSkills': '添加技能',
      'group.addDone': '返回成员列表',
      'group.remove': '移出',
      'group.add': '加入',
      'group.empty': '该分组还没有技能，点「添加技能」从全部技能中选择',
      'group.noCandidates': '全部技能都已在该分组内',
      'group.missing': '文件已不存在',
      'group.pick': '在左侧选择一个分组',
      'group.failed': '操作失败：{error}',
      'group.applied': '已保存本会话的技能配置',
      'group.drift': '有 {count} 个技能文件与生效分组不一致',
      'group.reapply': '重新应用',
      'group.inactiveNote': '该分组仅属于本会话。应用后决定本会话可用的技能，不会改动技能文件。',
      'group.store': '本会话配置：{path}',
      'membership.label': '所属分组',
      'membership.locked': '固定包含',
      'membership.empty': '还没有加入任何自定义分组',
      'membership.hint': '点击分组即可把该技能划入或移出',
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
      'reason.missing-name': '无法加载：frontmatter 缺少 name',
      'reason.name-not-kebab-case': '无法加载：name 不是 kebab-case',
      'reason.missing-description': '无法加载：frontmatter 缺少 description',
      'reason.camel-case-invocation-key': '无法加载：调用开关写成了 camelCase',
      'reason.invalid-disable-model-invocation': '无法加载：disable-model-invocation 不是布尔值',
      'reason.invalid-user-invocable': '无法加载：user-invocable 不是布尔值',
      'reason.too-large': '无法加载：文件过大',
      'reason.unknown': '无法加载（{reason}）',
      'error.duplicate-name': '已有同名分组',
      'error.invalid-name': '分组名不能为空',
      'error.builtin-group-locked': 'default 分组不能改名或删除',
      'error.builtin-group-covers-all': 'default 分组固定包含全部技能',
      'error.too-many-groups': '分组数量已达上限',
      'error.unknown-group': '分组不存在',
    }

    const en = {
      "search.clear": "Clear search",
      "search.results": "{count} results",
      "selection.pick": "Select {name}",
      "selection.count": "{count} selected",
      "selection.all": "Select results",
      "selection.clear": "Clear selection",
      "selection.add": "Add to group ({count})",
      "preview.back": "← Back to skills",
      "preview.metadata": "File information",
      "session.label": "This session only",
      "session.active": "Applied: {name}",
      "feedback.ready": "Manage skill groups for this session",
      "feedback.saved": "Saved to this session",
      "feedback.saving": "Saving…",
      "feedback.copyFailed": "Unable to copy. Expand file information to copy the path manually.",
      "feedback.shortcut": "⌘ / Ctrl K to search · Esc to go back",
      "group.storeLabel": "Session configuration location",

      'entry.label': 'Skill Management',
      'entry.tooltip': 'Browse local skills and manage their switches by group',
      'panel.summary': '{total} skills · {effective} active',
      'panel.workspace': 'Workspace {cwd}',
      'tab.catalog': 'All skills',
      'tab.groups': 'Groups',
      'action.refresh': 'Refresh',
      'action.refreshing': 'Refreshing',
      'action.close': 'Close',
      'action.copyPath': 'Copy path',
      'action.copied': 'Copied',
      'action.retry': 'Retry',
      'status.loading': 'Loading skills…',
      'status.error': 'Could not load skills: {error}',
      'status.loadingGroups': 'Loading groups…',
      'status.groupsError': 'Could not load groups: {error}',
      'source.all': 'All sources',
      'source.project-dsh': 'Project · .dsh/skills',
      'source.project-agents': 'Project · .agents/skills',
      'source.user-dsh': 'User · ~/.dsh/skills',
      'source.user-agents': 'User · ~/.agents/skills',
      'source.custom': 'Custom · {label}',
      'source.missing': 'Directory not found',
      'source.unreadable': 'Directory unreadable ({error})',
      'bucket.dsh': 'DSH-only skills',
      'bucket.dsh.hint': 'Loaded by DSH alone (.dsh/skills)',
      'bucket.shared': 'Machine-wide shared skills',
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
      'switch.label': 'Enabled in this group',
      'switch.on': 'Selected for this session; the file’s invocation rules still apply',
      'switch.off': 'Off: the agent cannot see it while this group is active',
      'switch.busy': 'Writing…',
      'switch.failed': 'Could not switch: {error}',
      'switch.locked': 'Cannot switch: {reason}',
      'switch.hintShadowed': 'This copy is shadowed by {source}; selecting it does not replace the winning copy',
      'disk.label': 'File state',
      'disk.on': 'Loadable by the agent',
      'disk.off': 'Disabled (disable-model-invocation)',
      'disk.by': 'Original file policy; session groups do not modify it',
      'session.reset': 'Clear session restrictions',
      'session.unconfigured': 'No group applied; using the host skill configuration',
      'session.current': 'Session {id}',
      'session.required': 'Open a session before managing its skills.',
      'group.column': 'Session skill groups',
      'group.new': 'New group',
      'group.name': 'Group name',
      'group.description': 'Note (optional)',
      'group.save': 'Save',
      'group.cancel': 'Cancel',
      'group.edit': 'Edit',
      'group.delete': 'Delete',
      'group.confirmDelete': 'Delete “{name}”? No skill file is touched.',
      'group.confirm': 'Confirm delete',
      'group.active': 'Active',
      'group.activate': 'Apply to this session',
      'group.activateHint': 'Only selected local skills are available in this session, subject to their file invocation policy. Other sessions and skill files stay unchanged.',
      'group.activateImpact': 'Select {enable} and exclude {disable} local skills for this session.',
      'group.builtinNote': 'The default group always holds every skill: it cannot be renamed, deleted, or have members added or removed — only its switches.',
      'group.counts': '{total} skills · {enabled} on · {disabled} off',
      'group.members': 'Members',
      'group.addSkills': 'Add skills',
      'group.addDone': 'Back to members',
      'group.remove': 'Remove',
      'group.add': 'Add',
      'group.empty': 'No skills yet — use “Add skills” to pick from the catalog',
      'group.noCandidates': 'Every skill is already in this group',
      'group.missing': 'File no longer exists',
      'group.pick': 'Pick a group on the left',
      'group.failed': 'Action failed: {error}',
      'group.applied': 'Saved this session’s skill selection',
      'group.drift': '{count} skill files differ from the active group',
      'group.reapply': 'Re-apply',
      'group.inactiveNote': 'This group belongs to this session only. Applying it controls this session’s skills without changing skill files.',
      'group.store': 'Session configuration: {path}',
      'membership.label': 'Groups',
      'membership.locked': 'always included',
      'membership.empty': 'Not in any custom group yet',
      'membership.hint': 'Click a group to move this skill in or out',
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
      'reason.missing-name': 'Not loadable: frontmatter has no name',
      'reason.name-not-kebab-case': 'Not loadable: name is not kebab-case',
      'reason.missing-description': 'Not loadable: frontmatter has no description',
      'reason.camel-case-invocation-key': 'Not loadable: invocation key written in camelCase',
      'reason.invalid-disable-model-invocation': 'Not loadable: disable-model-invocation is not a boolean',
      'reason.invalid-user-invocable': 'Not loadable: user-invocable is not a boolean',
      'reason.too-large': 'Not loadable: file too large',
      'reason.unknown': 'Not loadable ({reason})',
      'error.duplicate-name': 'A group with that name already exists',
      'error.invalid-name': 'A group needs a name',
      'error.builtin-group-locked': 'The default group cannot be renamed or deleted',
      'error.builtin-group-covers-all': 'The default group always holds every skill',
      'error.too-many-groups': 'Too many groups',
      'error.unknown-group': 'No such group',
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
     * The reference a group stores for one skill, mirrored from lib/groups.js.
     * @param {{ source: string, name: string }} skill - catalog skill row.
     * @returns {string} the reference.
     */
    function refOf(skill) {
      return String(skill?.source) + '::' + String(skill?.name)
    }

    /**
     * Every skill row of the catalog payload, flattened.
     * @param {object} data - catalog payload.
     * @returns {object[]} the skills.
     */
    function catalogSkills(data) {
      return (data?.groups ?? []).flatMap((group) => group.skills ?? [])
    }

    /**
     * Look one catalog skill up by reference.
     * @param {object} data - catalog payload.
     * @param {string} ref - the reference.
     * @returns {object | null} the skill.
     */
    function skillByRef(data, ref) {
      return catalogSkills(data).find((skill) => refOf(skill) === ref) ?? null
    }

    /**
     * One group of the groups payload.
     * @param {object} view - groups payload.
     * @param {string} id - group id.
     * @returns {object | null} the group.
     */
    function groupById(view, id) {
      return (view?.groups ?? []).find((group) => group.id === id) ?? null
    }

    /**
     * The groups one skill belongs to.
     * @param {object} view - groups payload.
     * @param {string} ref - skill reference.
     * @returns {object[]} the groups.
     */
    function groupsContaining(view, ref) {
      return (view?.groups ?? []).filter((group) => group.members.some((member) => member.ref === ref))
    }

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
     * One group's members, joined with the catalog and narrowed by the query.
     * @param {object} data - catalog payload.
     * @param {object} group - resolved group row.
     * @param {string} query - search text.
     * @returns {object[]} the member rows.
     */
    function memberRows(data, group, query) {
      const needle = String(query ?? '').trim().toLowerCase()
      return (group?.members ?? [])
        .map((member) => ({ ...member, skill: skillByRef(data, member.ref) }))
        .filter((row) => row.skill === null ? row.name.toLowerCase().includes(needle) : matchesQuery(row.skill, needle))
    }

    /**
     * Catalog skills that are NOT in the group yet, narrowed by the query.
     * @param {object} data - catalog payload.
     * @param {object} group - resolved group row.
     * @param {string} query - search text.
     * @returns {object[]} the candidates.
     */
    function candidateRows(data, group, query) {
      const present = new Set((group?.members ?? []).map((member) => member.ref))
      const needle = String(query ?? '').trim().toLowerCase()
      return catalogSkills(data)
        .filter((skill) => !present.has(refOf(skill)) && matchesQuery(skill, needle))
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source))
    }

    /**
     * What making one group active would change on disk, counted locally so the
     * confirmation says something true before anything is written.
     * @param {object} data - catalog payload.
     * @param {object} group - resolved group row.
     * @returns {{ enable: number, disable: number }} the counts.
     */
    function activationImpact(data, group) {
      const wanted = new Set((group?.members ?? []).filter((member) => member.enabled).map((member) => member.ref))
      let enable = 0
      let disable = 0
      for (const skill of catalogSkills(data)) {
        if (!skill.valid) continue
        const want = wanted.has(refOf(skill))
        if (want) enable += 1
        else disable += 1
      }
      return { enable, disable }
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
      // What the file currently says is a badge here: the interactive switch
      // lives in the groups tab, because a switch belongs to ONE group.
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

    /**
     * A small button used inside the group column and skill rows.
     * @param {object} props - label, tone, disabled and onClick.
     * @returns {object} the element.
     */
    function MiniButton({ label, tone, disabled, onClick, title, key: rowKey }) {
      return h('button', {
        key: rowKey,
        type: 'button',
        className: 'dsm_miniButton',
        'data-tone': tone,
        disabled: disabled === true,
        title,
        onClick: (event) => {
          event.stopPropagation()
          if (disabled === true) return
          onClick()
        },
      }, label)
    }

    /**
     * The per-group on/off switch.
     *
     * It is deliberately NOT bound to a file: it reports the state of ONE skill
     * inside ONE group. The active group filters this session’s skill loading;
     * shared files remain untouched.
     * @param {object} props - on, pending, failed, locked and onToggle.
     * @returns {object} the element.
     */
    function SkillSwitch({ name, on, pending, failed, locked, lockedReason, onToggle, disabled = false, compact = false }) {
      const shown = pending === undefined ? on === true : pending
      const busy = pending !== undefined
      const title = locked === true
        ? t('switch.locked', { reason: lockedReason ?? '' })
        : busy ? t('switch.busy') : shown ? t('switch.on') : t('switch.off')
      return h('span', { className: 'dsm_switchWrap', 'data-compact': compact || undefined },
        compact ? null : h('span', { key: 'label', className: 'dsm_switchLabel' }, t('switch.label')),
        h('button', {
          key: 'control',
          type: 'button',
          className: 'dsm_switch',
          role: 'switch',
          'aria-checked': shown ? 'true' : 'false',
          'aria-label': t('switch.label') + ' — ' + String(name),
          'data-on': shown || undefined,
          'data-busy': busy || undefined,
          disabled: disabled || locked === true || busy,
          title,
          onClick: (event) => {
            // The row underneath selects a skill; the switch must not.
            event.stopPropagation()
            if (disabled || locked === true || busy) return
            onToggle(!shown)
          },
        }, h('span', { className: 'dsm_switchKnob' })),
        compact || failed === null || failed === undefined
          ? null
          : h('span', { key: 'failed', className: 'dsm_switchError' }, t('switch.failed', { error: failed })))
    }

    /**
     * The source column of the catalog tab: origin buckets over the roots.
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

    /** Search with an explicit clear action and local Escape handling. */
    function SearchField({ query, onQuery }) {
      return h('div', { key: 'search', className: 'dsm_searchField' },
        h('svg', { className: 'dsm_searchIcon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, 'aria-hidden': true },
          h('circle', { cx: 10.5, cy: 10.5, r: 6.5 }), h('path', { d: 'm16 16 5 5' })),
        h('input', {
          className: 'dsm_search', type: 'search', value: query,
          placeholder: t('list.search'), 'aria-label': t('list.search'),
          onChange: (event) => onQuery(event.target.value),
          onKeyDown: (event) => {
            if (event.key === 'Escape' && query) { event.stopPropagation(); onQuery('') }
          },
        }),
        query ? h('button', { type: 'button', className: 'dsm_searchClear', 'aria-label': t('search.clear'),
          onClick: (event) => { onQuery(''); event.currentTarget.parentElement.querySelector('input')?.focus() } }, '×') : null)
    }

    /** Catalog rows show file state; editable switches belong to groups. */
    function SkillListColumn({ skills, query, onQuery, selectedId, onSelect }) {
      return h('div', { className: 'dsm_list' },
        SearchField({ query, onQuery }),
        h('div', { className: 'dsm_resultCount' }, t('search.results', { count: skills.length })),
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
            h('span', { className: 'dsm_skillName' }, skill.name),
            h('span', { className: 'dsm_badges' }, skillBadges(skill).map((badge, index) => Badge({ ...badge, index }))),
            h('span', { className: 'dsm_skillDesc' }, skill.valid ? (skill.description || '—') : reasonText(skill.reason)))))))
    }

    /**
     * The group chips in the catalog preview: which groups hold this skill, and
     * one click to move it in or out. The built-in group is shown locked.
     * @param {object} props - view, skill, busy and onToggleMembership.
     * @returns {object} the element.
     */
    function MembershipChips({ view, skill, busy, onToggleMembership }) {
      if (view === null || view === undefined) return null
      const ref = refOf(skill)
      const custom = (view.groups ?? []).filter((group) => !group.builtin)
      return h('div', { className: 'dsm_chips' },
        h('span', { key: 'label', className: 'dsm_chipLabel' }, t('membership.label')),
        h('button', {
          key: 'builtin',
          type: 'button',
          className: 'dsm_chip',
          'data-on': true,
          disabled: true,
          title: t('group.builtinNote'),
        }, DEFAULT_GROUP_ID + ' · ' + t('membership.locked')),
        custom.map((group) => {
          const inside = group.members.some((member) => member.ref === ref)
          return h('button', {
            key: group.id,
            type: 'button',
            className: 'dsm_chip',
            'data-on': inside || undefined,
            disabled: busy === true,
            title: inside ? t('group.remove') : t('group.add'),
            onClick: () => onToggleMembership(group, !inside),
          }, group.name)
        }),
        custom.length === 0
          ? h('span', { key: 'empty', className: 'dsm_chipLabel' }, t('membership.empty'))
          : h('span', { key: 'hint', className: 'dsm_chipLabel' }, t('membership.hint')))
    }

    /**
     * The preview column. Everything interactive is passed in, so the same pane
     * serves the catalog tab (membership chips) and the groups tab (a switch).
     * @param {object} props - skill, detail, source row and the controls.
     * @returns {object} the element.
     */
    function PreviewColumn({ skill, detail, group, onCopyPath, copied, controls, stateText, stateOn, extra, notes, onBack }) {
      if (skill === null || skill === undefined) {
        return h('div', { className: 'dsm_preview' }, h('div', { className: 'dsm_empty' }, h('span', { className: 'dsm_headGlyph' }, SparkGlyph(28)), h('p', null, t('preview.placeholder'))))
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
      const body = detail === null || detail === undefined || detail.status === 'loading'
        ? h('p', { className: 'dsm_status' }, t('preview.loading'))
        : detail.status === 'error'
          ? h('p', { className: 'dsm_status dsm_statusError' }, t('preview.error', { error: detail.error }))
          : h('div', null,
              detail.truncated ? h('p', { key: 'trunc', className: 'dsm_notice' }, t('preview.truncated')) : null,
              h('p', { key: 'label', className: 'dsm_sectionLabel' }, t('preview.content')),
              h('pre', { key: 'content', className: 'dsm_content' }, detail.content))
      return h('div', { className: 'dsm_preview' },
        h('div', { key: 'head', className: 'dsm_previewHead' },
          h('button', { type: 'button', className: 'dsm_button dsm_previewBack', onClick: onBack }, t('preview.back')),
          h('div', { className: 'dsm_previewTitleRow' },
            h('h3', { className: 'dsm_previewTitle' }, skill.name,
              h('span', { className: 'dsm_badges' }, skillBadges(skill).map((badge, index) => Badge({ ...badge, index })))),
            controls ?? null),
          stateText === undefined || stateText === null
            ? null
            : h('p', { className: 'dsm_switchState', 'data-on': stateOn || undefined }, stateText),
          extra ?? null,
          (notes ?? []).map((note, index) => h('p', { key: 'note-' + index, className: 'dsm_notice' }, note)),
          skill.shadowedBy === null || skill.shadowedBy === undefined
            ? null
            : h('p', { className: 'dsm_notice' }, t('switch.hintShadowed', { source: skill.shadowedBy })),
          skill.valid
            ? (skill.description === '' ? null : h('p', { className: 'dsm_previewDesc' }, skill.description))
            : h('p', { className: 'dsm_notice' }, reasonText(skill.reason)),
          skill.whenToUse
            ? h('div', { className: 'dsm_metaRow' },
              h('span', { className: 'dsm_metaKey' }, t('preview.whenToUse')),
              h('span', { className: 'dsm_metaValue' }, skill.whenToUse))
            : null,
          h('details', { className: 'dsm_metaDetails' }, h('summary', null, t('preview.metadata')), meta)),
        h('div', { key: 'body', className: 'dsm_previewBody' }, body))
    }

    /**
     * Dimension one: every skill this agent can reach, by source, with its
     * SKILL.md and the groups it belongs to. Pure — the panel owns the state.
     * @param {object} props - view props.
     * @returns {object} the element.
     */
    function CatalogView(props) {
      const {
        data, view, selectedSource, onSelectSource, query, onQuery, selectedSkill, onSelectSkill,
        detail, onCopyPath, copied, busy, onToggleMembership,
      } = props
      const skills = visibleSkills(data, selectedSource, query)
      const sourceRow = selectedSkill === null || selectedSkill === undefined
        ? null
        : (data?.groups ?? []).find((row) => row.id === selectedSkill.source) ?? null
      const activeGroup = view === null || view === undefined ? null : groupById(view, view.activeGroupId)
      const on = selectedSkill !== null && selectedSkill !== undefined && selectedSkill.modelInvocable !== false
      return h('div', { className: 'dsm_body', 'data-preview': !!selectedSkill },
        SourceColumn({ data, selected: selectedSource, onSelect: onSelectSource }),
        SkillListColumn({
          skills,
          query,
          onQuery,
          selectedId: selectedSkill?.id ?? null,
          onSelect: onSelectSkill,
        }),
        PreviewColumn({
          onBack: props.onBack,
          skill: selectedSkill ?? null,
          detail,
          group: sourceRow,
          onCopyPath,
          copied,
          stateText: selectedSkill === null || selectedSkill === undefined
            ? null
            : t('disk.label') + '：' + (on ? t('disk.on') : t('disk.off'))
              + (activeGroup === null ? '' : ' · ' + t('disk.by', { group: activeGroup.name })),
          stateOn: on,
          extra: selectedSkill === null || selectedSkill === undefined
            ? null
            : MembershipChips({ view, skill: selectedSkill, busy, onToggleMembership }),
        }))
    }

    /* -------------------------------------------------------------- *
     * Presentation — groups
     * -------------------------------------------------------------- */

    /**
     * The create/rename form. One form serves both, so the copy and the layout
     * cannot drift apart.
     * @param {object} props - editor state and handlers.
     * @returns {object} the element.
     */
    function GroupEditor({ editor, onField, onSubmit, onCancel, busy }) {
      return h('form', { className: 'dsm_form', onSubmit: (event) => { event.preventDefault(); if (!busy && editor.name.trim()) onSubmit() } },
        h('label', null, t('group.name'), h('input', {
          key: 'name', autoFocus: true, maxLength: 60, disabled: busy,
          className: 'dsm_input',
          value: editor.name,
          placeholder: t('group.name'),
          'aria-label': t('group.name'),
          onChange: (event) => onField('name', event.target.value),
        })),
        h('label', null, t('group.description'), h('input', {
          key: 'description', maxLength: 240, disabled: busy,
          className: 'dsm_input',
          value: editor.description,
          placeholder: t('group.description'),
          'aria-label': t('group.description'),
          onChange: (event) => onField('description', event.target.value),
        })),
        h('div', { key: 'row', className: 'dsm_formRow' },
          MiniButton({ key: 'cancel', label: t('group.cancel'), onClick: onCancel }),
          h('button', { type: 'submit', className: 'dsm_miniButton', 'data-tone': 'primary', disabled: busy === true || editor.name.trim() === '' }, t('group.save'))))
    }

    /**
     * The group column: every group, which one is active, and the actions on the
     * selected one.
     * @param {object} props - groups view plus handlers.
     * @returns {object} the element.
     */
    function GroupColumn(props) {
      const {
        data, view, selectedId, onSelect, editor, onEditorField, onSubmitEditor, onCancelEditor,
        onStartCreate, onStartEdit, deleting, onAskDelete, onConfirmDelete, onCancelDelete,
        activating, onAskActivate, onConfirmActivate, onCancelActivate, busy, error,
      } = props
      const groups = view?.groups ?? []
      return h('div', { className: 'dsm_groupCol' },
        h('div', { key: 'head', className: 'dsm_colHead' },
          h('span', { className: 'dsm_colTitle' }, t('group.column') + ' (' + groups.length + ')'),
          MiniButton({ key: 'new', label: t('group.new'), tone: 'primary', disabled: busy === true || editor?.mode === 'create', onClick: onStartCreate })),
        editor?.mode === 'create'
          ? GroupEditor({ editor, onField: onEditorField, onSubmit: onSubmitEditor, onCancel: onCancelEditor, busy })
          : null,
        error === null || error === undefined ? null : h('p', { key: 'error', className: 'dsm_note dsm_noteError' }, t('group.failed', { error: errorText(error) })),
        h('div', { key: 'scroll', className: 'dsm_groupScroll' },
          groups.map((group) => {
            const selected = group.id === selectedId
            const isActive = group.id === view.activeGroupId
            const impact = activating === group.id ? activationImpact(data, group) : null
            return h('div', { key: group.id, className: 'dsm_groupRow', 'data-on': selected },
              h('button', {
                key: 'pick',
                type: 'button',
                className: 'dsm_groupPick',
                onClick: () => onSelect(group.id),
              },
              h('span', { className: 'dsm_groupTop' },
                h('span', { className: 'dsm_groupName' }, group.name),
                isActive ? Badge({ text: t('group.active'), tone: 'ok', index: 0 }) : null),
              h('span', { className: 'dsm_groupMeta' }, t('group.counts', {
                total: group.counts.total,
                enabled: group.counts.enabled,
                disabled: group.counts.disabled,
              })),
              group.description === '' ? null : h('span', { className: 'dsm_groupMeta' }, group.description)),
              selected && editor?.mode === 'edit' && editor.id === group.id
                ? GroupEditor({ editor, onField: onEditorField, onSubmit: onSubmitEditor, onCancel: onCancelEditor, busy })
                : null,
              !selected ? null : h('div', { key: 'actions', className: 'dsm_groupActions' },
                MiniButton({
                  key: 'activate',
                  label: t(isActive ? 'group.reapply' : 'group.activate'),
                  tone: 'primary',
                  disabled: busy === true,
                  onClick: () => onAskActivate(group.id),
                }),
                group.builtin ? null : MiniButton({
                  key: 'edit',
                  label: t('group.edit'),
                  disabled: busy === true,
                  onClick: () => onStartEdit(group),
                }),
                group.builtin ? null : MiniButton({
                  key: 'delete',
                  label: t('group.delete'),
                  tone: 'danger',
                  disabled: busy === true,
                  onClick: () => onAskDelete(group.id),
                })),
              deleting !== group.id ? null : h('div', { key: 'confirm', className: 'dsm_form' },
                h('span', { className: 'dsm_groupMeta' }, t('group.confirmDelete', { name: group.name })),
                h('div', { className: 'dsm_formRow' },
                  MiniButton({ key: 'no', label: t('group.cancel'), onClick: onCancelDelete }),
                  MiniButton({ key: 'yes', label: t('group.confirm'), tone: 'danger', disabled: busy === true, onClick: () => onConfirmDelete(group.id) }))),
              impact === null ? null : h('div', { key: 'activate-confirm', className: 'dsm_form' },
                h('span', { className: 'dsm_groupMeta' }, t('group.activateHint')),
                h('span', { className: 'dsm_groupMeta dsm_noteWarn' }, t('group.activateImpact', impact)),
                h('div', { className: 'dsm_formRow' },
                  MiniButton({ key: 'no', label: t('group.cancel'), onClick: onCancelActivate }),
                  MiniButton({ key: 'yes', label: t('group.activate'), tone: 'primary', disabled: busy === true, onClick: () => onConfirmActivate(group.id) }))))
          })),
        view?.store === null || view?.store === undefined
          ? null
          : h('details', { key: 'store', className: 'dsm_store' }, h('summary', null, t('group.storeLabel')), h('p', null, view.store)))
    }

    /**
     * The middle column of the groups tab: the selected group's members with
     * their per-group switches, or the picker that adds catalog skills to it.
     * @param {object} props - group, catalog and handlers.
     * @returns {object} the element.
     */
    function GroupMemberColumn(props) {
      const {
        data, view, group, query, onQuery, addMode, onAddMode, selectedSkillId, onSelectSkill,
        onToggleMember, onRemoveMember, onAddMember, pending, failures, busy,
        selectedRefs = [], onToggleCandidate, onSelectCandidates, onAddSelected,
      } = props
      if (group === null || group === undefined) {
        return h('div', { className: 'dsm_list' }, h('p', { className: 'dsm_status' }, t('group.pick')))
      }
      const isActive = group.id === view.activeGroupId
      const rows = addMode ? candidateRows(data, group, query) : memberRows(data, group, query)
      const notes = []
      if (group.builtin) notes.push({ key: 'builtin', text: t('group.builtinNote'), tone: '' })
      if (!isActive) notes.push({ key: 'inactive', text: t('group.inactiveNote'), tone: ' dsm_noteWarn' })
      return h('div', { className: 'dsm_list' },
        h('div', { key: 'head', className: 'dsm_colHead' },
          h('span', { className: 'dsm_colTitle' }, (addMode ? t('group.addSkills') : t('group.members')) + ' · ' + group.name),
          group.builtin ? null : MiniButton({
            key: 'mode',
            label: addMode ? t('group.addDone') : t('group.addSkills'),
            tone: addMode ? undefined : 'primary',
            disabled: busy === true,
            onClick: () => onAddMode(!addMode),
          })),
        notes.map((note) => h('p', { key: note.key, className: 'dsm_note' + note.tone }, note.text)),
        SearchField({ query, onQuery }),
        h('div', { key: 'scroll', className: 'dsm_listScroll' },
          rows.length === 0
            ? h('p', { className: 'dsm_status' }, query.trim() !== ''
              ? t('list.noMatch', { query })
              : addMode ? t('group.noCandidates') : t('group.empty'))
            : rows.map((row) => (addMode
              ? h('div', { key: refOf(row), className: 'dsm_skillRow', 'data-on': selectedSkillId === row.id },
                h('input', { type: 'checkbox', className: 'dsm_skillCheck', checked: selectedRefs.includes(refOf(row)), disabled: busy,
                  'aria-label': t('selection.pick', { name: row.name }), onChange: () => onToggleCandidate(refOf(row)) }),
                h('button', {
                  key: 'pick',
                  type: 'button',
                  className: 'dsm_skillPick',
                  onClick: () => onSelectSkill(row),
                },
                h('span', { className: 'dsm_skillName' }, row.name),
                h('span', { className: 'dsm_skillDesc' }, row.valid ? (row.description || '—') : reasonText(row.reason))),
                h('span', { className: 'dsm_rowActions' },
                  MiniButton({ key: 'add', label: t('group.add'), tone: 'primary', disabled: busy === true, onClick: () => onAddMember(refOf(row)) })))
              : h('div', {
                key: row.ref,
                className: 'dsm_skillRow',
                'data-on': row.skill !== null && selectedSkillId === row.skill.id,
                'data-off': row.enabled ? undefined : true,
              },
              h('button', {
                key: 'pick',
                type: 'button',
                className: 'dsm_skillPick',
                disabled: row.skill === null,
                onClick: () => { if (row.skill !== null) onSelectSkill(row.skill) },
              },
              h('span', { className: 'dsm_skillName' }, row.name),
              h('span', { className: 'dsm_badges' }, row.skill === null
                ? [Badge({ text: t('group.missing'), tone: 'error', index: 0 })]
                : skillBadges(row.skill).map((badge, index) => Badge({ ...badge, index }))),
              h('span', { className: 'dsm_skillDesc' }, row.skill === null
                ? row.ref
                : row.skill.valid ? (row.skill.description || '—') : reasonText(row.skill.reason))),
              h('span', { className: 'dsm_rowActions' },
                SkillSwitch({
                  name: row.name,
                  on: row.enabled,
                  pending: pending?.[row.ref],
                  failed: failures?.[row.ref] ?? null,
                  disabled: busy,
                  locked: row.skill !== null && row.skill.valid === false,
                  lockedReason: row.skill === null ? '' : reasonText(row.skill.reason),
                  onToggle: (next) => onToggleMember(row, next),
                  compact: true,
                }),
                group.builtin ? null : MiniButton({
                  key: 'remove',
                  label: t('group.remove'),
                  disabled: busy === true,
                  onClick: () => onRemoveMember(row.ref),
                })))))),
        !addMode ? null : h('div', { className: 'dsm_batchBar' },
          h('span', { className: 'dsm_batchCount', role: 'status' }, t('selection.count', { count: selectedRefs.length })),
          MiniButton({ label: t('selection.all'), disabled: busy || rows.length === 0, onClick: () => onSelectCandidates([...new Set([...selectedRefs, ...rows.map(refOf)])]) }),
          selectedRefs.length ? MiniButton({ label: t('selection.clear'), disabled: busy, onClick: () => onSelectCandidates([]) }) : null,
          MiniButton({ label: t('selection.add', { count: selectedRefs.length }), tone: 'primary', disabled: busy || selectedRefs.length === 0, onClick: onAddSelected })))
    }

    /**
     * Dimension two: groups over the catalog. Pure — the panel owns the state.
     * @param {object} props - view props.
     * @returns {object} the element.
     */
    function GroupsView(props) {
      const {
        data, view, selectedGroupId, selectedSkill, detail, onCopyPath, copied,
        memberPending, memberFailures,
      } = props
      const group = groupById(view, selectedGroupId) ?? groupById(view, view?.activeGroupId ?? DEFAULT_GROUP_ID)
      const sourceRow = selectedSkill === null || selectedSkill === undefined
        ? null
        : (data?.groups ?? []).find((row) => row.id === selectedSkill.source) ?? null
      const member = group === null || selectedSkill === null || selectedSkill === undefined
        ? null
        : group.members.find((row) => row.ref === refOf(selectedSkill)) ?? null
      const notes = []
      if (group !== null && group.id !== view?.activeGroupId) notes.push(t('group.inactiveNote'))
      if ((view?.pending?.enable?.length ?? 0) + (view?.pending?.disable?.length ?? 0) > 0) {
        notes.push(t('group.drift', { count: view.pending.enable.length + view.pending.disable.length }))
      }
      return h('div', { className: 'dsm_body', 'data-preview': !!selectedSkill },
        GroupColumn({ ...props, selectedId: group?.id ?? null }),
        GroupMemberColumn({ ...props, group, selectedSkillId: selectedSkill?.id, pending: memberPending, failures: memberFailures }),
        PreviewColumn({
          onBack: props.onBack,
          skill: selectedSkill ?? null,
          detail,
          group: sourceRow,
          onCopyPath,
          copied,
          controls: member === null ? null : SkillSwitch({
            name: member.name,
            on: member.enabled,
            pending: memberPending?.[member.ref],
            failed: memberFailures?.[member.ref] ?? null,
            disabled: props.busy,
            locked: selectedSkill.valid === false,
            lockedReason: reasonText(selectedSkill.reason),
            onToggle: (next) => props.onToggleMember(member, next),
          }),
          stateText: member === null ? null : (member.enabled ? t('switch.on') : t('switch.off')),
          stateOn: member?.enabled === true,
          notes,
        }))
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

    /**
     * The panel: owns catalog, groups, selection and every write.
     * @param {{ onClose: Function }} props - props.
     * @returns {object} the element.
     */
    function SkillManagerPanel({ onClose, sessionId }) {
      const [tab, setTab] = useState('catalog')
      const [state, setState] = useState({ status: 'loading', data: null, error: null })
      const [groups, setGroups] = useState({ status: 'loading', data: null, error: null })
      const [selectedSource, setSelectedSource] = useState('all')
      const [query, setQuery] = useState('')
      const [groupQuery, setGroupQuery] = useState('')
      const [selectedSkill, setSelectedSkill] = useState(null)
      const [selectedGroupId, setSelectedGroupId] = useState(null)
      const [details, setDetails] = useState({})
      const [copied, setCopied] = useState(false)
      const [editor, setEditor] = useState(null)
      const [deleting, setDeleting] = useState(null)
      const [activating, setActivating] = useState(null)
      const [addMode, setAddMode] = useState(false)
      const [busy, setBusy] = useState(false)
      const [groupError, setGroupError] = useState(null)
      const [memberPending, setMemberPending] = useState({})
      const [memberFailures, setMemberFailures] = useState({})
      const [selectedRefs, setSelectedRefs] = useState([])
      const [feedback, setFeedback] = useState(null)
      const alive = useRef(true)
      const actionPending = useRef(false)
      const panelRef = useRef(null)

      useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
      useEffect(() => {
        const previousFocus = document.activeElement
        panelRef.current?.focus()
        return () => { if (previousFocus?.isConnected) previousFocus.focus() }
      }, [])
      useEffect(() => { setSelectedRefs([]) }, [selectedGroupId, addMode])

      const load = useCallback(async () => {
        setState((current) => ({ status: 'loading', data: current.data, error: null }))
        try {
          const payload = await requestJson(API.list + '?sessionId=' + encodeURIComponent(sessionId))
          if (!alive.current) return
          setState({ status: 'ready', data: payload, error: null })
        } catch (error) {
          if (!alive.current) return
          setState({ status: 'error', data: null, error: String(error?.message ?? error) })
        }
      }, [sessionId])

      const loadGroups = useCallback(async () => {
        setGroups((current) => ({ status: 'loading', data: current.data, error: null }))
        try {
          const payload = await requestJson(API.groups + '?sessionId=' + encodeURIComponent(sessionId))
          if (!alive.current) return
          setGroups({ status: 'ready', data: payload, error: null })
        } catch (error) {
          if (!alive.current) return
          setGroups({ status: 'error', data: null, error: String(error?.message ?? error) })
        }
      }, [sessionId])

      useEffect(() => { load(); loadGroups() }, [load, loadGroups])

      useEffect(() => {
        const onKeyDown = (event) => {
          const panel = panelRef.current
          if (!panel || event.defaultPrevented) return
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault()
            setSelectedSkill(null)
            requestAnimationFrame(() => { panel.querySelector('.dsm_search')?.focus() })
          } else if (event.key === 'Escape') {
            event.preventDefault()
            if (busy) return
            if (editor || deleting || activating) { setEditor(null); setDeleting(null); setActivating(null) }
            else if (selectedSkill) setSelectedSkill(null)
            else if (addMode) setAddMode(false)
            else onClose()
          } else if (event.key === 'Tab') {
            const nodes = [...panel.querySelectorAll('button:not(:disabled), input:not(:disabled), summary, [tabindex="0"]')]
              .filter((node) => node.getClientRects().length > 0)
            const first = nodes[0], last = nodes[nodes.length - 1]
            if (!first) { event.preventDefault(); panel.focus(); return }
            if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement) || document.activeElement === panel)) { event.preventDefault(); last.focus() }
            else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement) || document.activeElement === panel)) { event.preventDefault(); first.focus() }
          }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => { window.removeEventListener('keydown', onKeyDown) }
      }, [onClose, editor, deleting, activating, selectedSkill, addMode, busy])

      const pickSkill = useCallback((skill) => {
        setSelectedSkill(skill)
        setCopied(false)
        if (typeof skill.path !== 'string') return
        const key = skill.source + ':' + skill.name
        setDetails((current) => (current[key]?.status === 'ready' ? current : { ...current, [key]: { status: 'loading' } }))
        if (details[key]?.status === 'ready') return
        requestJson(API.detail + '?sessionId=' + encodeURIComponent(sessionId) + '&source=' + encodeURIComponent(skill.source) + '&name=' + encodeURIComponent(skill.name))
          .then((payload) => {
            if (!alive.current) return
            setDetails((current) => ({ ...current, [key]: { status: 'ready', content: payload.content ?? '', truncated: payload.truncated === true } }))
          })
          .catch((error) => {
            if (!alive.current) return
            setDetails((current) => ({ ...current, [key]: { status: 'error', error: String(error?.message ?? error) } }))
          })
      }, [details, sessionId])

      /**
       * Run one group mutation. The host answers with the whole refreshed
       * groups payload; an applied selection also refreshes the local catalog.
       */
      const runAction = useCallback(async (request) => {
        if (actionPending.current) return null
        actionPending.current = true
        setFeedback(null)
        setBusy(true)
        setGroupError(null)
        try {
          const payload = await postJson(API.groupsMutate, { ...request, sessionId })
          if (!alive.current) return null
          setGroups({ status: 'ready', data: payload, error: null })
          if (payload.applied !== null && payload.applied !== undefined) await load()
          if (alive.current) setFeedback(t('feedback.saved'))
          return payload
        } catch (error) {
          if (alive.current) setGroupError(String(error?.message ?? error))
          return null
        } finally {
          actionPending.current = false
          if (alive.current) setBusy(false)
        }
      }, [load, sessionId])

      const currentGroup = useMemo(() => {
        const view = groups.data
        if (view === null) return null
        return groupById(view, selectedGroupId) ?? groupById(view, view.activeGroupId) ?? view.groups[0] ?? null
      }, [groups.data, selectedGroupId])

      const toggleMember = useCallback(async (row, next) => {
        if (currentGroup === null || actionPending.current) return
        setMemberFailures((current) => {
          if (current[row.ref] === undefined) return current
          const rest = { ...current }
          delete rest[row.ref]
          return rest
        })
        setMemberPending((current) => ({ ...current, [row.ref]: next }))
        const payload = await runAction({ action: 'toggle', id: currentGroup.id, ref: row.ref, enabled: next })
        if (!alive.current) return
        if (payload === null) setMemberFailures((current) => ({ ...current, [row.ref]: 'failed' }))
        setMemberPending((current) => {
          const rest = { ...current }
          delete rest[row.ref]
          return rest
        })
      }, [currentGroup, runAction])

      const submitEditor = useCallback(async () => {
        if (editor === null) return
        const request = editor.mode === 'create'
          ? { action: 'create', name: editor.name, description: editor.description }
          : { action: 'update', id: editor.id, name: editor.name, description: editor.description }
        const payload = await runAction(request)
        if (!alive.current || payload === null) return
        setEditor(null)
        if (editor.mode === 'create' && typeof payload.groupId === 'string') {
          setSelectedGroupId(payload.groupId)
          setAddMode(true)
        }
      }, [editor, runAction])

      const copyPath = useCallback(async () => {
        const path = selectedSkill?.path
        if (typeof path !== 'string') return
        try {
          if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
          await navigator.clipboard.writeText(path)
          if (alive.current) { setCopied(true); setFeedback(t('action.copied')); setGroupError(null) }
        } catch {
          if (alive.current) setGroupError(t('feedback.copyFailed'))
        }
      }, [selectedSkill])

      const totals = state.data?.totals
      const subtitle = state.data === null ? '' :
        (state.data.cwd?.split(/[\\/]/).filter(Boolean).pop() || t('session.label')) + ' · '
        + t('panel.summary', { total: totals?.skills ?? 0, effective: totals?.effective ?? 0 })
      const activeGroup = groupById(groups.data, groups.data?.activeGroupId)

      const detailKey = selectedSkill === null ? null : selectedSkill.source + ':' + selectedSkill.name
      // After a reload the selected row is a stale object; re-read it from the
      // fresh catalog so badges and switches show the current file.
      const currentSkill = useMemo(() => {
        if (selectedSkill === null || state.data === null) return selectedSkill
        for (const group of state.data.groups ?? []) {
          for (const row of group.skills ?? []) if (row.id === selectedSkill.id) return row
        }
        return selectedSkill
      }, [selectedSkill, state.data])

      const shared = {
        data: state.data,
        view: groups.data,
        selectedSkill: currentSkill,
        onSelectSkill: pickSkill,
        onBack: () => setSelectedSkill(null),
        detail: detailKey === null ? null : details[detailKey] ?? null,
        onCopyPath: copyPath,
        copied,
        busy,
      }

      const catalogBody = state.status === 'error'
        ? h('div', { key: 'error', className: 'dsm_status dsm_statusError' },
          t('status.error', { error: state.error }),
          ' ',
          h('button', { type: 'button', className: 'dsm_button', onClick: () => { load() } }, t('action.retry')))
        : state.data === null
          ? h('div', { key: 'loading', className: 'dsm_status' }, t('status.loading'))
          : CatalogView({
            ...shared,
            selectedSource,
            onSelectSource: (id) => { setSelectedSource(id); setQuery(''); setSelectedSkill(null) },
            query,
            onQuery: setQuery,
            onToggleMembership: (group, inside) => {
              runAction({ action: inside ? 'add-members' : 'remove-members', id: group.id, refs: [refOf(currentSkill)] })
            },
          })

      const groupsBody = groups.status === 'error'
        ? h('div', { key: 'group-error', className: 'dsm_status dsm_statusError' },
          t('status.groupsError', { error: groups.error }),
          ' ',
          h('button', { type: 'button', className: 'dsm_button', onClick: () => { loadGroups() } }, t('action.retry')))
        : groups.data === null || state.data === null
          ? h('div', { key: 'group-loading', className: 'dsm_status' }, t('status.loadingGroups'))
          : GroupsView({
            ...shared,
            selectedGroupId: currentGroup?.id ?? DEFAULT_GROUP_ID,
            onSelect: (id) => { setSelectedGroupId(id); setSelectedSkill(null); setGroupQuery(''); setAddMode(false); setDeleting(null); setActivating(null); setEditor(null) },
            query: groupQuery,
            onQuery: setGroupQuery,
            addMode,
            onAddMode: (next) => { setAddMode(next); setGroupQuery(''); setSelectedSkill(null) },
            selectedRefs,
            onToggleCandidate: (ref) => setSelectedRefs((refs) => refs.includes(ref) ? refs.filter((item) => item !== ref) : [...refs, ref]),
            onSelectCandidates: setSelectedRefs,
            onAddSelected: async () => {
              const payload = await runAction({ action: 'add-members', id: currentGroup.id, refs: selectedRefs })
              if (payload && alive.current) { setSelectedRefs([]); setAddMode(false); setGroupQuery(''); setSelectedSkill(null) }
            },
            editor,
            onEditorField: (field, value) => setEditor((current) => ({ ...current, [field]: value })),
            onSubmitEditor: submitEditor,
            onCancelEditor: () => setEditor(null),
            onStartCreate: () => { setEditor({ mode: 'create', id: null, name: '', description: '' }); setDeleting(null); setActivating(null) },
            onStartEdit: (group) => { setEditor({ mode: 'edit', id: group.id, name: group.name, description: group.description }); setDeleting(null) },
            deleting,
            onAskDelete: (id) => { setDeleting(id); setEditor(null); setActivating(null) },
            onCancelDelete: () => setDeleting(null),
            onConfirmDelete: async (id) => {
              const payload = await runAction({ action: 'delete', id })
              if (!alive.current || !payload) return
              setDeleting(null)
              if (payload !== null) setSelectedGroupId(payload.activeGroupId ?? DEFAULT_GROUP_ID)
            },
            activating,
            onAskActivate: (id) => { setActivating(id); setEditor(null); setDeleting(null) },
            onCancelActivate: () => setActivating(null),
            onConfirmActivate: async (id) => {
              const payload = await runAction({ action: 'activate', id })
              if (payload && alive.current) setActivating(null)
            },
            onToggleMember: toggleMember,
            onAddMember: async (ref) => {
              const payload = await runAction({ action: 'add-members', id: currentGroup.id, refs: [ref] })
              if (payload && alive.current) setSelectedRefs((refs) => refs.filter((item) => item !== ref))
            },
            onRemoveMember: (ref) => { runAction({ action: 'remove-members', id: currentGroup.id, refs: [ref] }) },
            memberPending,
            memberFailures,
            error: null,
          })

      return h('div', {
        className: 'dsm_overlay',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('entry.label'),
        onMouseDown: (event) => { if (event.target === event.currentTarget && !busy && !editor && !deleting && !activating) onClose() },
      }, h('div', { className: 'dsm_card', ref: panelRef, tabIndex: -1 },
        h('div', { key: 'head', className: 'dsm_head' },
          h('span', { className: 'dsm_headGlyph' }, SparkGlyph(17)),
          h('span', { className: 'dsm_headText' },
            h('h2', { className: 'dsm_title' }, t('entry.label')),
            h('span', { className: 'dsm_subtitle', title: state.data?.cwd }, subtitle)),
          h('span', { className: 'dsm_headActions' },
            groups.data?.configured === true ? h('button', {
              type: 'button', className: 'dsm_button', disabled: busy,
              onClick: () => { runAction({ action: 'reset' }) },
            }, t('session.reset')) : null,
            h('button', {
              type: 'button',
              className: 'dsm_button',
              disabled: busy || state.status === 'loading' || groups.status === 'loading',
              onClick: () => { setDetails({}); setSelectedSkill(null); setFeedback(null); load(); loadGroups() },
            }, state.status === 'loading' ? t('action.refreshing') : t('action.refresh')),
            h('button', { type: 'button', className: 'dsm_button', onClick: () => onClose() }, t('action.close')))),
        h('div', { className: 'dsm_toolbar' },
          h('span', { className: 'dsm_tabs' },
            h('button', {
              key: 'catalog',
              type: 'button',
              className: 'dsm_tab',
              'data-on': tab === 'catalog',
              'aria-pressed': tab === 'catalog',
              onClick: () => { setTab('catalog'); setSelectedSkill(null) },
            }, t('tab.catalog')),
            h('button', {
              key: 'groups',
              type: 'button',
              className: 'dsm_tab',
              'data-on': tab === 'groups',
              'aria-pressed': tab === 'groups',
              onClick: () => { setTab('groups'); setSelectedSkill(null) },
            }, t('tab.groups') + (groups.data === null ? '' : ' (' + groups.data.groups.length + ')'))),
          h('div', { className: 'dsm_sessionStatus', title: t('session.current', { id: sessionId }) },
            h('span', { className: 'dsm_sessionDot', 'data-on': groups.data?.configured === true }),
            h('span', null, groups.data?.configured === true
              ? t('session.active', { name: activeGroup?.name ?? '—' }) + ' · ' + t('session.label')
              : t('session.unconfigured')))),
        tab === 'groups' ? groupsBody : catalogBody,
        h('div', { className: 'dsm_feedback', 'data-error': !!groupError },
          h('span', { role: groupError ? 'alert' : 'status', 'aria-live': 'polite' }, (groupError ? t('group.failed', { error: errorText(groupError) }) : null) || (busy ? t('feedback.saving') : feedback || t('feedback.ready'))),
          h('span', { className: 'dsm_shortcut' }, t('feedback.shortcut')))))
    }

    /**
     * Mount the panel into its own React root, opened on demand.
     * @param {object} locale - the client locale service (optional).
     * @returns {{ toggle: Function, open: Function, close: Function, isOpen: Function, subscribe: Function, dispose: Function }} the controller.
     */
    function mountPanel(locale, sessions) {
      let root
      let container
      const listeners = new Set()
      const notify = () => { for (const listener of listeners) listener() }
      const render = () => {
        const sessionId = sessions?.list.getSnapshot().current
        root?.render(sessionId
          ? h(SkillManagerPanel, { key: sessionId, sessionId, onClose: close })
          : h('div', { className: 'dsm_overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('entry.label') },
            h('div', { className: 'dsm_card' },
              h('p', { className: 'dsm_status' }, t('session.required')),
              h('button', { type: 'button', className: 'dsm_button', onClick: close }, t('action.close')))))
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
      const unsubscribeSessions = sessions?.list.subscribe(() => { if (root !== undefined) render() })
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
          unsubscribeSessions?.()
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
    const inject = ['slots', 'locale', 'sessions']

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

      const panel = mountPanel(ctx.locale, ctx.sessions)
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
    exports.refOf = refOf
    exports.buildBuckets = buildBuckets
    exports.visibleSkills = visibleSkills
    exports.skillBadges = skillBadges
    exports.memberRows = memberRows
    exports.candidateRows = candidateRows
    exports.groupsContaining = groupsContaining
    exports.groupById = groupById
    exports.activationImpact = activationImpact
    exports.sidebarInsertionAnchor = sidebarInsertionAnchor
    exports.formatBytes = formatBytes
    exports.SearchField = SearchField
    exports.GroupEditor = GroupEditor
    exports.CatalogView = CatalogView
    exports.GroupsView = GroupsView
    exports.SkillSwitch = SkillSwitch
    exports.MembershipChips = MembershipChips
    exports.SkillManagerPanel = SkillManagerPanel
    exports.mountPanel = mountPanel
    return module.exports
  },
})
