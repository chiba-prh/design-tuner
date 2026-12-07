// design-tuner 調整パネル（ブラウザ側）。server.mjs が HTML に自動で差し込みます。
(() => {
  if (window.__designTuner) return;
  window.__designTuner = true;

  const SCRIPT = document.currentScript;
  const API = SCRIPT && SCRIPT.src ? new URL(SCRIPT.src).origin : location.origin;
  const LS = 'design-tuner:';

  // ---------- 状態 ----------
  let config = { breakpoint: 768, tokens: 'tokens.css', overrides: 'tuner.css' };
  let fonts = [];
  let tokens = [];            // [{name, value, label, group}]
  let pageTokens = {};        // ページ読み込み時点の値（ライブ反映の基準）
  let savedTokens = {};       // 最後に保存した値
  let tokenValues = {};       // 今の値
  let rules = { all: {}, sp: {}, pc: {} };
  let savedRules = '{}';
  let requests = [];
  let history = [];
  let lastPush = 0;
  let selected = null;        // 選択中の要素
  let scope = 'one';          // one | class
  let media = 'all';          // all | sp | pc
  let selecting = false;
  let tab = 'tokens';
  let side = localStorage.getItem(LS + 'side') || 'left';
  let collapsed = localStorage.getItem(LS + 'collapsed') === '1';

  // ---------- ユーティリティ ----------
  const $ = (sel, root = shadow) => root.querySelector(sel);
  const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
    return el;
  };
  const clone = o => JSON.parse(JSON.stringify(o));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function toHex(color) {
    const cv = toHex.cv || (toHex.cv = document.createElement('canvas').getContext('2d'));
    cv.fillStyle = '#000000';
    cv.fillStyle = color;
    const v = cv.fillStyle;
    if (v.startsWith('#')) return v;
    const m = v.match(/[\d.]+/g);
    if (!m) return '#000000';
    return '#' + m.slice(0, 3).map(n => Math.round(+n).toString(16).padStart(2, '0')).join('');
  }
  function resolveVar(value) {
    // var(--x) を今の値に置き換える（カラーピッカー表示用）
    return String(value).replace(/var\((--[\w-]+)\)/g, (_, n) => tokenValues[n] ?? getComputedStyle(document.documentElement).getPropertyValue(n).trim());
  }
  function tokenType(value) {
    const v = String(value).trim();
    if (/^(#[0-9a-f]{3,8}|rgba?\(|hsla?\(|oklch\(|transparent$|white$|black$)/i.test(v)) return 'color';
    if (/^-?[\d.]+(px|rem|em|%|vw|vh|svh|dvh)$/.test(v) || /^clamp\(|^calc\(|^min\(|^max\(/.test(v)) return 'length';
    if (/^-?[\d.]+$/.test(v)) return 'number';
    if (/["',]|serif|sans-serif|monospace/.test(v)) return 'font';
    return 'other';
  }
  const parseNum = v => { const m = String(v).trim().match(/^(-?\d*\.?\d+)([a-z%]*)$/i); return m ? { n: parseFloat(m[1]), u: m[2] } : null; };
  const round = n => Math.round(n * 1000) / 1000;
  const stepFor = (u, n = 1) => /r?em/.test(u) ? (Math.abs(n) < 1 ? 0.01 : 0.05) : u === '' ? (Math.abs(n) >= 10 ? 1 : 0.05) : 1;
  const maxFor = (u, n = 1) => u === 'px' ? 200 : /r?em/.test(u) ? (Math.abs(n) < 1 ? 1 : 10) : u === '' ? (Math.abs(n) >= 10 ? Math.max(200, n * 2) : 4) : 100;

  // ---------- 要素のセレクタ ----------
  // JS が付け外しする状態のクラス（is-visible / js-fade / active など）はセレクタに使わない（再読み込みで外れるため）
  const STATE_CLASS = /^(is|has|js|u-is|swiper|slick|aos|wow|animate)[-_]|^(active|current|open|opened|show|shown|visible|hidden|selected|focus|hover|loaded|fixed|sticky|scrolled|animated|in-view|inview)$/i;
  const okClass = c => c && !/[:/\[\]()!@.#%]/.test(c) && !c.startsWith('__dt') && !STATE_CLASS.test(c);
  const classesOf = el => [...el.classList].filter(okClass).slice(0, 3);
  const simple = el => el.tagName.toLowerCase() + classesOf(el).map(c => '.' + CSS.escape(c)).join('');
  const count = sel => { try { return document.querySelectorAll(sel).length; } catch { return 0; } };
  function uniqueSelector(el) {
    if (el.id && /^[A-Za-z][\w-]*$/.test(el.id) && count('#' + el.id) === 1) return '#' + el.id;
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement) {
      if (cur !== el && cur.id && /^[A-Za-z][\w-]*$/.test(cur.id) && count('#' + cur.id) === 1) {
        parts.unshift('#' + cur.id);
        const sel = parts.join(' > ');
        if (count(sel) === 1) return sel;
        break;
      }
      let part = simple(cur);
      parts.unshift(part);
      if (count(parts.join(' > ')) === 1) return parts.join(' > ');
      const parent = cur.parentElement;
      if (parent) {
        const sibs = [...parent.children].filter(c => c.tagName === cur.tagName);
        if (sibs.length > 1) {
          parts[0] = part + `:nth-of-type(${sibs.indexOf(cur) + 1})`;
          if (count(parts.join(' > ')) === 1) return parts.join(' > ');
        }
      }
      cur = parent;
    }
    return parts.join(' > ');
  }
  function classSelector(el) {
    const cls = classesOf(el);
    return cls.length ? simple(el) : null;
  }
  const currentSelector = () => !selected ? null : (scope === 'class' && classSelector(selected)) || uniqueSelector(selected);

  // ---------- 履歴（元に戻す） ----------
  function snapshot() { return JSON.stringify({ tokenValues, rules }); }
  function pushHistory() {
    const now = Date.now();
    if (now - lastPush > 700) { history.push(snapshot()); if (history.length > 200) history.shift(); }
    lastPush = now;
  }
  function undo() {
    const s = history.pop();
    if (!s) return;
    const o = JSON.parse(s);
    tokenValues = o.tokenValues; rules = o.rules;
    lastPush = 0;
    applyLive(); renderAll();
  }
  const isDirty = () => JSON.stringify(tokenValues) !== JSON.stringify(savedTokens) || JSON.stringify(rules) !== savedRules;

  // ---------- ページへのライブ反映 ----------
  let liveStyle, overridesLink;
  const fontLinks = new Set();
  function bp() { return +config.breakpoint || 768; }
  function rulesCss() {
    const block = (sel, d) => {
      const props = Object.entries(d).filter(([k, v]) => !k.startsWith('__') && v !== '' && v != null);
      return props.length ? `${sel}{${props.map(([p, v]) => `${p}:${v} !important`).join(';')}}` : '';
    };
    let css = Object.entries(rules.all).map(([s, d]) => block(s, d)).join('\n');
    const pc = Object.entries(rules.pc).map(([s, d]) => block(s, d)).join('\n');
    const sp = Object.entries(rules.sp).map(([s, d]) => block(s, d)).join('\n');
    if (pc) css += `\n@media (min-width:${bp()}px){${pc}}`;
    if (sp) css += `\n@media (max-width:${bp() - 1}px){${sp}}`;
    return css;
  }
  function applyLive() {
    if (!liveStyle) { liveStyle = document.createElement('style'); liveStyle.id = '__dt-live'; }
    if (!liveStyle.isConnected) document.body.append(liveStyle);
    const changed = Object.entries(tokenValues).filter(([n, v]) => pageTokens[n] !== v);
    const tokenCss = changed.length ? `:root{${changed.map(([n, v]) => `${n}:${v}`).join(';')}}\n` : '';
    liveStyle.textContent = tokenCss + rulesCss();
    // 使っている Google Fonts を読み込む
    const text = liveStyle.textContent;
    for (const f of fonts) {
      if (f.google && text.includes(f.family) && !fontLinks.has(f.family)) {
        fontLinks.add(f.family);
        document.head.append(h('link', { rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${f.google}&display=swap` }));
      }
    }
    updateBoxes();
    updateFooter();
  }
  function disableFileOverrides() {
    // ページが読み込んでいる tuner.css は、編集中はライブ版に置き換える（消した調整がすぐ見えるように）
    const target = '/' + String(config.overrides).replace(/^\.?\//, '');
    for (const l of document.querySelectorAll('link[rel="stylesheet"]')) {
      try { if (new URL(l.href, location.href).pathname.endsWith(target)) { l.disabled = true; overridesLink = l; } } catch {}
    }
  }

  // ---------- パネル ----------
  const hostEl = document.createElement('div');
  hostEl.id = '__dt-host';
  hostEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
  const shadow = hostEl.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${PANEL_CSS()}</style>
    <div class="box hover"></div>
    <div class="sel-margin"></div><div class="sel-padding"></div><div class="box sel"><span class="tag"></span></div>
    <button class="fab" title="調整パネルの表示／非表示">調整</button>
    <div class="panel">
      <header title="ドラッグでパネルを動かせます（ダブルクリックで元の位置）">
        <b>Design Tuner</b>
        <span class="width"></span>
        <button class="icon side" title="パネルを左右の端に移動（ドラッグで動かした位置も戻す）">⇆</button>
        <button class="icon min" title="たたむ">—</button>
      </header>
      <nav>
        <button data-tab="tokens">全体</button>
        <button data-tab="element">要素</button>
        <button data-tab="requests">AIへの依頼</button>
      </nav>
      <main></main>
      <footer>
        <input class="author" placeholder="お名前（保存の記録用）">
        <div class="row">
          <button class="undo" title="元に戻す（Ctrl+Z）">↶ 元に戻す</button>
          <button class="save primary">保存</button>
        </div>
        <div class="status"></div>
      </footer>
    </div>`;

  function PANEL_CSS() {
    return `
    :host{all:initial}
    *{box-sizing:border-box;font-family:"Hiragino Sans","Yu Gothic UI","Meiryo",system-ui,sans-serif}
    .panel{position:fixed;top:10px;bottom:68px;width:340px;background:#fff;color:#1f2328;border:1px solid #d0d7de;border-radius:12px;
      box-shadow:0 10px 30px rgba(0,0,0,.18);display:flex;flex-direction:column;pointer-events:auto;font-size:12px;overflow:hidden}
    .panel.right{right:10px}.panel.left{left:10px}
    .fab{position:fixed;bottom:16px;right:16px;pointer-events:auto;background:#1f6feb;color:#fff;border:0;border-radius:999px;
      padding:10px 16px;font-size:13px;font-weight:700;box-shadow:0 6px 18px rgba(0,0,0,.25);cursor:pointer;display:none}
    .fab.open{background:#fff;color:#1f6feb;box-shadow:0 0 0 2px #1f6feb inset,0 6px 18px rgba(0,0,0,.25)}
    header{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #eaeef2;background:#f6f8fa;cursor:move;user-select:none;touch-action:none}
    header .icon{cursor:pointer}
    .panel.dragging{opacity:.92;box-shadow:0 16px 40px rgba(0,0,0,.28)}
    header b{font-size:13px}.width{margin-left:auto;color:#57606a;font-size:11px}
    .icon{border:0;background:transparent;cursor:pointer;font-size:14px;padding:2px 6px;border-radius:6px;color:#57606a}
    .icon:hover{background:#eaeef2}
    nav{display:flex;border-bottom:1px solid #eaeef2}
    nav button{flex:1;border:0;background:#fff;padding:9px 0;cursor:pointer;font-size:12px;color:#57606a;border-bottom:2px solid transparent}
    nav button.on{color:#1f6feb;border-bottom-color:#1f6feb;font-weight:700}
    main{flex:1;overflow:auto;padding:10px 12px}
    footer{border-top:1px solid #eaeef2;padding:10px 12px;background:#f6f8fa;display:flex;flex-direction:column;gap:6px}
    footer .row{display:flex;gap:6px}
    button{font:inherit}
    .btn,footer button{border:1px solid #d0d7de;background:#fff;border-radius:6px;padding:6px 10px;cursor:pointer;font-size:12px;color:#1f2328}
    .btn:hover,footer button:hover{background:#f3f4f6}
    .primary{background:#1f6feb!important;border-color:#1f6feb!important;color:#fff!important;flex:1;font-weight:700}
    .primary:disabled{opacity:.45;cursor:default}
    button:disabled{opacity:.45;cursor:default}
    .status{font-size:11px;color:#57606a;min-height:14px}.status.err{color:#cf222e}.status.ok{color:#1a7f37}
    input,select,textarea{font:inherit;font-size:12px;border:1px solid #d0d7de;border-radius:6px;padding:4px 6px;background:#fff;color:#1f2328;min-width:0}
    input:focus,select:focus,textarea:focus{outline:2px solid #1f6feb33;border-color:#1f6feb}
    input.need{border-color:#cf222e;background:#fff5f5}
    h4{margin:14px 0 6px;font-size:11px;color:#57606a;letter-spacing:.05em}
    h4:first-child{margin-top:2px}
    .ctl{display:grid;grid-template-columns:92px 1fr 18px;align-items:center;gap:6px;padding:4px 0}
    .ctl .lab{line-height:1.25}.ctl .lab small{display:block;color:#8c959f;font-size:10px;word-break:break-all}
    .ctl.changed .lab{color:#1f6feb;font-weight:700}
    .ctl .in{display:flex;gap:4px;align-items:center;min-width:0}
    .ctl .in input[type=text]{flex:1;width:100%}
    .ctl input[type=color]{width:28px;height:24px;padding:1px;flex:none}
    .ctl input[type=range]{width:100%;margin:2px 0 0}
    .ctl input[type=range]:focus{outline:2px solid #1f6feb55;border-radius:4px}
    .ctl .in.move{gap:4px}.ctl .in.move span{color:#57606a;font-size:11px}.ctl .in.move input{width:56px;flex:1}
    h4.quick{color:#1f6feb}
    .capmax{font-size:10px;color:#8c959f;text-align:right;line-height:1;margin-top:-1px}
    .ctl .stack{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0}
    .ctl select.tok{max-width:84px;flex:none;color:#57606a}
    .reset{border:0;background:transparent;color:#8c959f;cursor:pointer;padding:0;font-size:13px;visibility:hidden}
    .ctl.changed .reset{visibility:visible}.reset:hover{color:#cf222e}
    .boxctl{border:1px dashed #d0d7de;border-radius:8px;padding:6px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;align-items:center;text-align:center;position:relative}
    .boxctl input{width:100%;text-align:center}
    .boxctl .cap{font-size:10px;color:#8c959f}
    .boxctl.margin{background:#fff4e5}.boxctl.padding{background:#ecfdf3}
    .boxctl .chg{border-color:#1f6feb;color:#1f6feb;font-weight:700}
    .seg{display:flex;border:1px solid #d0d7de;border-radius:6px;overflow:hidden}
    .seg button{flex:1;border:0;background:#fff;padding:5px 4px;cursor:pointer;font-size:11px;color:#57606a}
    .seg button+button{border-left:1px solid #d0d7de}
    .seg button.on{background:#1f6feb;color:#fff}
    .info{background:#f6f8fa;border:1px solid #eaeef2;border-radius:8px;padding:8px;margin-bottom:8px;line-height:1.5}
    .info code{font-family:Consolas,monospace;font-size:11px;word-break:break-all;color:#0550ae}
    .hint{color:#57606a;line-height:1.6;margin:4px 0}
    .warn{color:#9a6700;background:#fff8c5;border:1px solid #eedc82;border-radius:6px;padding:6px 8px;line-height:1.5;margin:6px 0}
    .pick{width:100%;margin-bottom:8px}
    details.grp{border-top:1px solid #eaeef2}
    details.grp>summary{list-style:none;cursor:pointer;display:flex;align-items:baseline;gap:8px;padding:8px 0 6px;font-size:11px;color:#57606a;letter-spacing:.05em;user-select:none}
    details.grp>summary::-webkit-details-marker{display:none}
    details.grp>summary::before{content:'▸';color:#8c959f;width:10px}
    details.grp[open]>summary::before{content:'▾'}
    details.grp>summary:hover{color:#1f6feb}
    .gname{font-weight:700;line-height:1.5}
    .gprev{color:#8c959f;font-size:10px;letter-spacing:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0}
    details.grp[open] .gprev{display:none}
    .gprev.sw{display:flex;gap:3px;align-items:center;flex-wrap:wrap}
    .gprev.sw i{display:block;width:12px;height:12px;border-radius:3px;border:1px solid rgba(0,0,0,.15)}
    details.grp[open] .gprev.sw{display:none}
    .tool{display:flex;align-items:center;gap:8px;margin:2px 0 10px}
    .inspect{display:inline-flex;align-items:center;gap:6px;border:1px solid #d0d7de;background:#fff;border-radius:6px;padding:5px 10px;cursor:pointer;font-size:12px;color:#1f2328}
    .inspect:hover{background:#f3f4f6}
    .inspect .ico{display:inline-flex;color:#57606a}
    .inspect.on{background:#e8f0fe;border-color:#1f6feb;color:#1f6feb;font-weight:700}
    .inspect.on .ico{color:#1f6feb}
    .toolhint{color:#8c959f;font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
    .nav2{display:flex;gap:6px;margin-bottom:6px}.nav2 .btn{flex:1;white-space:nowrap}
    .ename{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .pick.on{background:#1f6feb;color:#fff;border-color:#1f6feb}
    .opts{display:flex;flex-direction:column;gap:6px;margin-bottom:6px}
    textarea{width:100%;min-height:64px;resize:vertical}
    .req{border:1px solid #eaeef2;border-radius:8px;padding:8px;margin-bottom:6px;line-height:1.5}
    .req .meta{color:#8c959f;font-size:10px}
    .req.done{opacity:.55}
    .badge{display:inline-block;font-size:10px;border-radius:999px;padding:0 6px;background:#ddf4ff;color:#0969da;margin-right:4px}
    .req.done .badge{background:#dafbe1;color:#1a7f37}
    .box{position:fixed;pointer-events:none;display:none}
    .hover{outline:2px dashed #1f6feb;background:rgba(31,111,235,.06)}
    .sel{outline:2px solid #1f6feb}
    .sel .tag{position:absolute;left:-2px;top:-20px;background:#1f6feb;color:#fff;font:11px/18px Consolas,monospace;padding:0 6px;border-radius:4px 4px 0 0;white-space:nowrap}
    .sel-margin,.sel-padding{position:fixed;pointer-events:none;display:none;border-style:solid}
    .sel-margin{border-color:rgba(246,178,107,.45)}
    .sel-padding{border-color:rgba(147,196,125,.5)}
    `;
  }

  const panel = $('.panel');
  const main = $('main');
  // ドラッグで動かした位置（無ければ左右の端に寄せる）
  let pos = (() => { try { return JSON.parse(localStorage.getItem(LS + 'pos') || 'null'); } catch { return null; } })();
  function placePanel() {
    if (!pos) {
      Object.assign(panel.style, { left: '', right: '', top: '', bottom: '', height: '' });
      return;
    }
    const w = panel.offsetWidth || 340;
    const hMax = window.innerHeight - 20;
    const height = Math.min(pos.h || hMax, hMax);
    const x = Math.min(Math.max(pos.x, 0), window.innerWidth - w);
    const y = Math.min(Math.max(pos.y, 0), window.innerHeight - Math.min(height, 120));
    Object.assign(panel.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto', height: Math.min(height, window.innerHeight - y - 10) + 'px' });
  }
  {
    const head = $('header');
    let start = null;
    head.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const r = panel.getBoundingClientRect();
      start = { mx: e.clientX, my: e.clientY, x: r.left, y: r.top, h: r.height };
      head.setPointerCapture(e.pointerId);
      panel.classList.add('dragging');
      e.preventDefault();
    });
    head.addEventListener('pointermove', e => {
      if (!start) return;
      pos = { x: start.x + e.clientX - start.mx, y: start.y + e.clientY - start.my, h: start.h };
      placePanel();
    });
    const end = () => {
      if (!start) return;
      start = null;
      panel.classList.remove('dragging');
      if (pos) localStorage.setItem(LS + 'pos', JSON.stringify(pos));
    };
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
    head.addEventListener('dblclick', e => { if (e.target.closest('button')) return; pos = null; localStorage.removeItem(LS + 'pos'); placePanel(); });
    window.addEventListener('resize', () => placePanel());
  }
  function layout() {
    panel.classList.toggle('right', side === 'right');
    panel.classList.toggle('left', side === 'left');
    placePanel();
    $('.fab').style.right = side === 'right' ? '16px' : 'auto';
    $('.fab').style.left = side === 'left' ? '16px' : 'auto';
    panel.style.display = collapsed ? 'none' : 'flex';
    $('.fab').style.display = 'block';
    $('.fab').classList.toggle('open', !collapsed);
  }
  $('.side').onclick = () => {
    if (pos) { pos = null; localStorage.removeItem(LS + 'pos'); }   // ドラッグで動かしていたら、まず端に戻す
    else { side = side === 'right' ? 'left' : 'right'; localStorage.setItem(LS + 'side', side); }
    layout();
  };
  $('.min').onclick = () => { collapsed = true; setSelecting(false); localStorage.setItem(LS + 'collapsed', '1'); layout(); updateBoxes(); };
  $('.fab').onclick = () => { collapsed = !collapsed; if (collapsed) setSelecting(false); localStorage.setItem(LS + 'collapsed', collapsed ? '1' : '0'); layout(); updateBoxes(); };
  for (const b of shadow.querySelectorAll('nav button')) b.onclick = () => { tab = b.dataset.tab; renderAll(); };
  const authorInput = $('.author');
  authorInput.value = localStorage.getItem(LS + 'author') || '';
  authorInput.oninput = () => { localStorage.setItem(LS + 'author', authorInput.value.trim()); authorInput.classList.remove('need'); };
  $('.undo').onclick = undo;
  $('.save').onclick = save;

  function setStatus(msg, kind = '') { const s = $('.status'); s.textContent = msg; s.className = 'status ' + kind; }
  function updateFooter() {
    const dirty = isDirty();
    $('.save').disabled = !dirty;
    $('.save').textContent = dirty ? '保存（ファイルに書き込む）' : '保存済み';
    $('.undo').disabled = !history.length;
  }
  function updateWidth() {
    const w = window.innerWidth;
    $('.width').textContent = `画面幅 ${w}px（${w < bp() ? 'SP' : 'PC'}）`;
  }

  function renderAll() {
    for (const b of shadow.querySelectorAll('nav button')) b.classList.toggle('on', b.dataset.tab === tab);
    main.innerHTML = '';
    if (tab === 'tokens') renderTokens();
    else if (tab === 'element') renderElement();
    else renderRequests();
    updateFooter(); updateWidth();
  }

  // ---------- 共通の入力部品 ----------
  // 数値入力＋スライダー
  // ・値の欄：↑↓キーで増減（Shift で10倍）
  // ・スライダー：←→↑↓キーで1つずつ（px なら1px、Shift で10px）
  // ・スライダーを右端まで動かして離す／上限を超える値を入れると、上限が1.5倍に広がる
  function lengthInput(value, onChange, opt = {}) {
    const text = h('input', { type: 'text', value: value ?? '', spellcheck: 'false' });
    const range = h('input', { type: 'range', title: '←→キーで1つずつ動かせます（Shiftで10）。右端まで動かして離すと上限が広がります' });
    const cap = h('div', { class: 'capmax' });
    let hi = null, lastUnit = null;
    const info = () => {
      const p = parseNum(text.value);
      const unit = p ? p.u : (opt.unit ?? 'px');
      return { p, unit, step: opt.step ?? stepFor(unit, p ? p.n : 1) };
    };
    const nice = (n, step) => { const g = step >= 1 ? 10 : step >= 0.05 ? 0.5 : 0.1; return round(Math.ceil(n / g) * g); };
    const syncRange = () => {
      const { p, unit, step } = info();
      const base = opt.max ?? maxFor(unit, p ? p.n : 1);
      if (unit !== lastUnit) { hi = base; lastUnit = unit; }
      if (p && p.n >= hi) hi = nice(Math.max(p.n * 1.5, hi * 1.5), step);   // 上限に届いたら広げる
      let lo = Math.min(opt.min ?? 0, p ? p.n : 0);
      if (p && p.n < 0) lo = -nice(-p.n * 1.5, step);
      range.min = lo; range.max = hi; range.step = step;
      range.disabled = !p;
      if (p) range.value = p.n;
      cap.textContent = p ? `上限 ${round(hi)}${unit}` : '';
    };
    const setNum = n => {
      const { p } = info();
      text.value = round(n) + (p ? p.u : (opt.unit ?? 'px'));
      onChange(text.value); syncRange();
    };
    syncRange();
    text.addEventListener('change', () => { onChange(text.value.trim()); syncRange(); });
    text.addEventListener('keydown', e => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const { p, step } = info();
      if (!p) return;
      e.preventDefault();
      setNum(p.n + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
    });
    range.addEventListener('keydown', e => {
      const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      if (!dir) return;
      const { p, step } = info();
      if (!p) return;
      e.preventDefault(); e.stopPropagation();
      setNum(p.n + dir * step * (e.shiftKey ? 10 : 1));
    });
    range.addEventListener('input', () => {   // ドラッグ中は目盛りを変えない
      const { p } = info();
      text.value = round(+range.value) + (p ? p.u : (opt.unit ?? 'px'));
      onChange(text.value);
    });
    range.addEventListener('change', syncRange);   // 離したとき、右端なら上限を広げる
    const wrap = h('div', { class: 'stack' }, text, range, cap);
    wrap.setValue = v => { text.value = v ?? ''; syncRange(); };
    return wrap;
  }
  function colorInput(value, onChange) {
    const picker = h('input', { type: 'color', value: toHex(resolveVar(value || '#000')) });
    const text = h('input', { type: 'text', value: value ?? '', spellcheck: 'false' });
    picker.addEventListener('input', () => { text.value = picker.value; onChange(picker.value); });
    text.addEventListener('change', () => { picker.value = toHex(resolveVar(text.value)); onChange(text.value.trim()); });
    const wrap = h('div', { class: 'in' }, picker, text);
    wrap.setValue = v => { text.value = v ?? ''; picker.value = toHex(resolveVar(v || '#000')); };
    return wrap;
  }
  function fontInput(value, onChange) {
    const sel = h('select', {}, h('option', { value: '' }, 'フォントを選ぶ…'),
      fonts.map(f => h('option', { value: f.stack || `"${f.family}", ${f.fallback || 'sans-serif'}` }, f.family)));
    const text = h('input', { type: 'text', value: value ?? '', spellcheck: 'false' });
    sel.addEventListener('change', () => { if (!sel.value) return; text.value = sel.value; onChange(sel.value); sel.value = ''; });
    text.addEventListener('change', () => onChange(text.value.trim()));
    const wrap = h('div', { class: 'stack' }, sel, text);
    wrap.setValue = v => { text.value = v ?? ''; };
    return wrap;
  }
  function tokenSelect(type, onPick) {
    const list = tokens.filter(t => tokenType(t.value) === type);
    if (!list.length) return null;
    const s = h('select', { class: 'tok', title: 'トークン（全体の設定）を使う' }, h('option', { value: '' }, '変数…'),
      list.map(t => h('option', { value: `var(${t.name})` }, t.label || t.name)));
    s.addEventListener('change', () => { if (s.value) onPick(s.value); s.value = ''; });
    return s;
  }

  // ---------- 選択モードのボタン（DevTools の「ページ内の要素を選択」と同じ形） ----------
  const INSPECT_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">' +
    '<path d="M6.5 13.5H3a1.5 1.5 0 0 1-1.5-1.5V3A1.5 1.5 0 0 1 3 1.5h9A1.5 1.5 0 0 1 13.5 3v3.5"/>' +
    '<path d="M8 8l6.5 2.4-2.9 1.2-1.2 2.9z" fill="currentColor" stroke-linejoin="round"/></svg>';
  function inspectTool() {
    return h('div', { class: 'tool' },
      h('button', { class: 'inspect' + (selecting ? ' on' : ''), title: 'ページ内の要素を選んで調整（Ctrl+Shift+C）', onclick: () => toggleSelecting() },
        h('span', { class: 'ico', html: INSPECT_ICON }), selecting ? '選択モード ON' : '選択モード'),
      h('span', { class: 'toolhint' }, selecting ? 'ページ上の要素をクリック／Escで終了' : 'Ctrl+Shift+C'));
  }
  function toggleSelecting(on = !selecting) {
    setSelecting(on);
    if (on) moving = false;
    renderAll();
  }

  // ---------- 全体（トークン）タブ ----------
  function renderTokens() {
    if (!tokens.length) {
      main.append(h('div', { class: 'warn', html:
        `トークンファイル <code>${esc(config.tokens)}</code> に <code>:root { --変数: 値; }</code> が見つかりません。<br>` +
        `AI に「design-tuner を導入して」と頼むと、今のCSSから自動で作ってくれます。` }));
      return;
    }
    main.append(h('p', { class: 'hint' }, 'サイト全体で共通の値です。変えると、その値を使っている所がすべて変わります。'));
    main.append(inspectTool());
    // まとまりごとに開け閉めできる。フォントだけのまとまりは最初はたたむ（開け閉めの状態は覚えておく）
    let openState = {};
    try { openState = JSON.parse(localStorage.getItem(LS + 'groups') || '{}'); } catch {}
    const groups = [];
    for (const t of tokens) {
      const g = groups[groups.length - 1];
      if (!g || g.name !== t.group) groups.push({ name: t.group, items: [t] }); else g.items.push(t);
    }
    for (const g of groups) {
      const key = g.name || 'トークン';
      const isOpen = openState[key] ?? false;   // 最初はすべてたたむ（使うときだけ開く）
      const det = h('details', { class: 'grp', open: isOpen },
        h('summary', {}, h('span', { class: 'gname' }, key), groupPreview(g.items)));
      det.addEventListener('toggle', () => { openState[key] = det.open; localStorage.setItem(LS + 'groups', JSON.stringify(openState)); });
      main.append(det);
      for (const t of g.items) det.append(tokenRow(t));
    }
  }
  // たたんだまとまりの横に出す今の値（色は見本、フォントは名前、そのほかは数値）
  function groupPreview(items) {
    const types = items.map(t => tokenType(savedTokens[t.name] ?? t.value));
    if (types.every(x => x === 'color'))
      return h('span', { class: 'gprev sw' }, items.map(t => h('i', { style: `background:${tokenValues[t.name]}`, title: (t.label || t.name) + ' ' + tokenValues[t.name] })));
    const text = items.map((t, i) => types[i] === 'font'
      ? String(tokenValues[t.name] || '').split(',')[0].replace(/["']/g, '').trim()
      : String(tokenValues[t.name] || '')).join(' / ');
    return h('span', { class: 'gprev', title: text }, text);
  }
  function tokenRow(t) {
    {
      const type = tokenType(savedTokens[t.name] ?? t.value);
      const row = h('div', { class: 'ctl' });
      const set = v => {
        pushHistory();
        tokenValues[t.name] = v;
        row.classList.toggle('changed', v !== savedTokens[t.name]);
        applyLive();
      };
      const cur = tokenValues[t.name];
      const input = type === 'color' ? colorInput(cur, set)
        : type === 'font' ? fontInput(cur, set)
        : type === 'length' || type === 'number' ? lengthInput(cur, set, type === 'number' ? { unit: '' } : {})
        : (() => { const i = h('input', { type: 'text', value: cur }); i.onchange = () => set(i.value.trim()); const w = h('div', { class: 'in' }, i); w.setValue = v => i.value = v; return w; })();
      const reset = h('button', { class: 'reset', title: '保存済みの値に戻す', onclick: () => { set(savedTokens[t.name]); input.setValue(savedTokens[t.name]); } }, '↺');
      row.append(h('div', { class: 'lab' }, t.label || t.name, t.label ? h('small', {}, t.name) : null), h('div', { class: 'in' }, input), reset);
      row.classList.toggle('changed', cur !== savedTokens[t.name]);
      return row;
    }
  }

  // ---------- 要素タブ ----------
  const PROPS = [
    { sec: '文字', prop: 'font-family', label: 'フォント', type: 'font' },
    { sec: '文字', prop: 'font-size', label: '文字サイズ', type: 'length', tok: 'length' },
    { sec: '文字', prop: 'font-weight', label: '太さ', type: 'select', options: ['100', '200', '300', '400', '500', '600', '700', '800', '900'] },
    { sec: '文字', prop: 'color', label: '文字色', type: 'color', tok: 'color' },
    { sec: '文字', prop: 'line-height', label: '行間', type: 'length', opt: { step: 0.05, max: 4, unit: '' }, hint: '1.8 のように倍率でもOK' },
    { sec: '文字', prop: 'letter-spacing', label: '字間', type: 'length', opt: { step: 0.01, max: 1, min: -0.2, unit: 'em' } },
    { sec: '文字', prop: 'text-align', label: '揃え', type: 'select', options: ['left', 'center', 'right', 'justify'] },
    { sec: '余白', prop: 'margin', label: '外側の余白（margin）', type: 'box' },
    { sec: '余白', prop: 'padding', label: '内側の余白（padding）', type: 'box' },
    { sec: '余白', prop: 'gap', label: '子要素の間隔', type: 'length', tok: 'length', when: cs => /flex|grid/.test(cs.display) },
    { sec: '背景・形', prop: 'background-color', label: '背景色', type: 'color', tok: 'color' },
    { sec: '背景・形', prop: 'border-radius', label: '角丸', type: 'length', tok: 'length' },
    { sec: '背景・形', prop: 'width', label: '幅', type: 'length', opt: { max: 1200 } },
    { sec: '背景・形', prop: 'max-width', label: '最大幅', type: 'length', opt: { max: 1600 } },
  ];
  const SIDES = ['top', 'right', 'bottom', 'left'];
  const QUICK = ['font-size', 'width', 'line-height'];

  // ---------- 位置をずらす（position: relative でずらすのと同じ見た目。CSS の translate を使う） ----------
  let moving = false;
  let moveRefs = null;
  const parseTranslate = v => {
    const [a, b] = String(v || '').trim().split(/\s+/);
    const x = parseNum(a || '0'), y = parseNum(b || '0');
    return { x: x ? x.n : 0, y: y ? y.n : 0 };
  };
  function setTranslate(x, y, sel) {
    setProp('translate', x === 0 && y === 0 ? '' : `${round(x)}px ${round(y)}px`, sel);
    if (moveRefs) {
      moveRefs.xi.value = round(x) + 'px'; moveRefs.yi.value = round(y) + 'px';
      moveRefs.row.classList.toggle('changed', !!(x || y));
    }
  }
  function moveBy(dx, dy) {
    const sel = currentSelector();
    if (!sel) return;
    const { x, y } = parseTranslate(ruleFor(media, sel).translate);
    setTranslate(x + dx, y + dy, sel);
  }
  function moveControl(sel) {
    const { x, y } = parseTranslate(ruleFor(media, sel).translate);
    const xi = h('input', { type: 'text', value: x + 'px', title: '横（右がプラス）' });
    const yi = h('input', { type: 'text', value: y + 'px', title: '縦（下がプラス）' });
    const commit = () => { const a = parseNum(xi.value) || { n: 0 }, b = parseNum(yi.value) || { n: 0 }; setTranslate(a.n, b.n, sel); };
    for (const i of [xi, yi]) {
      i.addEventListener('change', commit);
      i.addEventListener('keydown', e => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        const n = parseNum(i.value); if (!n) return;
        e.preventDefault();
        i.value = round(n.n + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)) + 'px';
        commit();
      });
    }
    const row = h('div', { class: 'ctl' + (x || y ? ' changed' : '') },
      h('div', { class: 'lab' }, '位置をずらす', h('small', {}, 'translate')),
      h('div', { class: 'in move' }, h('span', {}, '横'), xi, h('span', {}, '縦'), yi),
      h('button', { class: 'reset', title: 'ずらしを消す', onclick: () => setTranslate(0, 0, sel) }, '↺'));
    moveRefs = { xi, yi, row };
    const btn = h('button', { class: 'btn pick' + (moving ? ' on' : ''), style: 'margin:4px 0 2px',
      onclick: () => { moving = !moving; if (moving) setSelecting(false); renderAll(); } },
      moving ? 'キーで動かす ON（Escで終了）' : 'キーで動かす（←→↑↓ 1px／Shift 10px）');
    return h('div', {}, row, btn);
  }
  const ruleFor = (m, sel) => (rules[m] && rules[m][sel]) || {};
  function getVal(prop, sel) {
    const own = ruleFor(media, sel)[prop];
    if (own != null) return { v: own, set: true };
    if (media !== 'all' && ruleFor('all', sel)[prop] != null) return { v: ruleFor('all', sel)[prop], set: false };
    const cs = getComputedStyle(selected);
    let v = cs.getPropertyValue(prop);
    if (prop === 'color' || prop === 'background-color') v = cs.getPropertyValue(prop) === 'rgba(0, 0, 0, 0)' ? 'transparent' : toHex(v);
    if (prop === 'font-family') v = v.split(',').slice(0, 2).join(',');
    return { v, set: false };
  }
  function setProp(prop, value, sel) {
    pushHistory();
    const bucket = rules[media];
    const r = bucket[sel] = bucket[sel] || {};
    if (value === '' || value == null) delete r[prop]; else r[prop] = value;
    if (!Object.keys(r).length) delete bucket[sel];
    applyLive();
    if (WIDTH_PROPS.includes(prop)) widenFor(sel);
  }

  // ---------- 幅を広げたとき、効かない原因（自分の最大幅・狭い親）も自動で広げる ----------
  // 自動で付けた指定は rules[...][selector].__auto = [{ src, props, note }] に記録し、tuner.css にはコメントで残す（AI が意図を読んで統合するため）
  const WIDTH_PROPS = ['width', 'max-width', 'min-width'];
  function clearAuto(src) {
    const bucket = rules[media];
    for (const [s, r] of Object.entries(bucket)) {
      const list = r.__auto || [];
      const mine = list.filter(a => a.src === src);
      if (!mine.length) continue;
      for (const a of mine) for (const p of a.props) delete r[p];
      const rest = list.filter(a => a.src !== src);
      if (rest.length) r.__auto = rest; else delete r.__auto;
      if (!Object.keys(r).length) delete bucket[s];
    }
  }
  function widenFor(sel) {
    clearAuto(sel);
    applyLive();
    const el = selected;
    const own = ruleFor(media, sel);
    // 指定した幅（width があれば width、無ければ min-width / max-width）
    const want = [own.width, own['min-width'], own['max-width']].map(v => parseNum(v || '')).find(p => p && p.u === 'px');
    if (!el || !want) { renderAutoBox(sel); return; }
    const W = want.n;
    const label = simple(el);
    const px = (cs, k) => parseFloat(cs[k]) || 0;
    const add = (s, props, note) => {
      const r = rules[media][s] = rules[media][s] || {};
      const keys = Object.keys(props).filter(k => r[k] == null);   // デザイナーさんが自分で入れた値は上書きしない
      if (!keys.length) return;
      for (const k of keys) r[k] = props[k];
      (r.__auto = r.__auto || []).push({ src: sel, props: keys, note });
      applyLive();
    };
    // 1) 自分の最大幅が狭い
    const mw = getComputedStyle(el).maxWidth;
    if (mw !== 'none' && parseFloat(mw) < W) add(sel, { 'max-width': 'none' }, `${label} の幅を ${W}px にするため、最大幅を外す`);
    // 2) 親が狭い → 足りる所まで順に広げる
    const sideMargins = e => { const cs = getComputedStyle(e); const l = px(cs, 'marginLeft'), r = px(cs, 'marginRight'); return l === r ? 0 : l + r; };   // 左右同じ＝中央寄せの auto とみなす
    let need = W + sideMargins(el);
    const limit = document.documentElement.clientWidth;
    for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      const pad = px(cs, 'paddingLeft') + px(cs, 'paddingRight') + px(cs, 'borderLeftWidth') + px(cs, 'borderRightWidth');
      if (a.getBoundingClientRect().width - pad + 0.5 >= need) break;
      if (need + pad > limit) { autoWarn = `画面幅（${limit}px）より広くなるため、これ以上は親を広げていません。`; break; }
      const props = { 'min-width': Math.ceil(cs.boxSizing === 'border-box' ? need + pad : need) + 'px' };
      if (cs.maxWidth !== 'none') props['max-width'] = 'none';
      add(uniqueSelector(a), props, `${label} の幅を ${W}px にするため、親の幅を広げる`);
      need = a.getBoundingClientRect().width + sideMargins(a);
    }
    renderAutoBox(sel);
  }
  let autoWarn = '';
  function renderAutoBox(sel) {
    const box = $('.autobox');
    if (!box) return;
    box.innerHTML = '';
    const items = [];
    for (const [s, r] of Object.entries(rules[media])) for (const a of r.__auto || []) if (a.src === sel) items.push([s, a.props.map(p => `${p}: ${r[p]}`).join(' / ')]);
    if (items.length) box.append(h('div', { class: 'info' }, h('b', {}, '幅を広げるため、自動で付けた指定'),
      ...items.map(([s, t]) => h('div', {}, h('code', {}, s), ' … ', t)),
      h('div', { class: 'hint' }, 'AI が本体CSSに統合するとき、この意図に合う形に整えます。')));
    if (autoWarn) { box.append(h('div', { class: 'warn' }, autoWarn)); autoWarn = ''; }
  }

  function renderElement() {
    main.append(inspectTool());
    if (!selected) {
      main.append(h('p', { class: 'hint' }, 'ページ上で調整したい文字やブロックをクリックしてください。リンクやボタンも、選択モード中は押しても移動しません。'));
      return;
    }
    if (!document.contains(selected)) { selected = null; renderAll(); return; }
    const sel = currentSelector();
    const clsSel = classSelector(selected);
    const n = clsSel ? count(clsSel) : 0;
    // 親・子のボタンは、長さが変わる説明（要素名・セレクタ）より上に置き、位置が動かないようにする（続けて押せるように）
    main.append(h('div', { class: 'info' },
      h('div', { class: 'nav2' },
        h('button', { class: 'btn', onclick: () => selectParent() }, '↑ 親要素を選ぶ'),
        h('button', { class: 'btn', disabled: !childOf(selected), title: childOf(selected) ? simple(childOf(selected)) : '中に要素がありません',
          onclick: () => selectChild() }, '↓ 子要素を選ぶ')),
      h('div', { class: 'ename' }, h('b', {}, selected.tagName.toLowerCase()), ' ', (selected.textContent || '').trim().slice(0, 24)),
      h('code', {}, sel)));

    const opts = h('div', { class: 'opts' });
    const segScope = h('div', { class: 'seg' },
      h('button', { class: scope === 'one' ? 'on' : '', onclick: () => { scope = 'one'; renderAll(); } }, 'この要素だけ'),
      h('button', { class: scope === 'class' ? 'on' : '', disabled: !clsSel, title: clsSel ? clsSel : 'クラスが無い要素です',
        onclick: () => { scope = 'class'; renderAll(); } }, clsSel ? `同じ種類すべて（${n}個）` : '同じ種類すべて'));
    const segMedia = h('div', { class: 'seg' },
      ...[['all', 'PC・SP共通'], ['pc', 'PCだけ'], ['sp', 'SPだけ']].map(([k, l]) =>
        h('button', { class: media === k ? 'on' : '', onclick: () => { media = k; renderAll(); } }, l)));
    opts.append(segScope, segMedia);
    main.append(opts);
    // 中の文字が別の大きさ・色になっている（親の調整が見た目に出ない）ときだけ案内する
    const pcs = getComputedStyle(selected);
    const textEls = [...selected.querySelectorAll('*')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
    const overridden = textEls.some(e => { const c = getComputedStyle(e); return c.fontSize !== pcs.fontSize || c.color !== pcs.color; });
    if (overridden)
      main.append(h('div', { class: 'warn' }, '文字はこの要素の中の別の要素に入っています。文字の大きさや色を変えても見た目が変わらないときは、文字を直接クリックして選んでください。'));
    const vw = window.innerWidth;
    if (media === 'sp' && vw >= bp()) main.append(h('div', { class: 'warn' }, `「SPだけ」の調整は画面幅 ${bp() - 1}px 以下で見えます。今は ${vw}px なので、DevTools のスマホ表示などで確認してください。`));
    if (media === 'pc' && vw < bp()) main.append(h('div', { class: 'warn' }, `「PCだけ」の調整は画面幅 ${bp()}px 以上で見えます。`));

    const cs = getComputedStyle(selected);
    // 同じ項目が「よく使う」と下のまとまりの両方にあるので、片方を変えたらもう片方も揃える
    const twins = {};
    const propRow = p => {
      const { v, set } = getVal(p.prop, sel);
      const row = h('div', { class: 'ctl' + (set ? ' changed' : '') });
      let input;
      const change = val => {
        setProp(p.prop, val, sel);
        row.classList.toggle('changed', val !== '');
        for (const t of twins[p.prop] || []) if (t.input !== input) { t.input.setValue(val); t.row.classList.toggle('changed', val !== ''); }
      };
      if (p.type === 'color') input = colorInput(v, change);
      else if (p.type === 'font') input = fontInput(v, change);
      else if (p.type === 'select') {
        const s = h('select', {}, p.options.map(o => h('option', { value: o, selected: String(v) === o }, o)));
        if (!p.options.includes(String(v))) s.prepend(h('option', { value: v, selected: true }, v));
        s.onchange = () => change(s.value);
        input = h('div', { class: 'in' }, s); input.setValue = () => {};
      } else input = lengthInput(v, change, p.opt);
      const tokSel = p.tok ? tokenSelect(p.tok, val => { input.setValue(val); change(val); }) : null;
      const reset = h('button', { class: 'reset', title: 'この調整を消す', onclick: () => { setProp(p.prop, '', sel); renderAll(); } }, '↺');
      row.append(h('div', { class: 'lab', title: p.hint || '' }, p.label, h('small', {}, p.prop)), h('div', { class: 'in' }, input, tokSel), reset);
      (twins[p.prop] = twins[p.prop] || []).push({ input, row });
      return row;
    };

    // よく使うもの（下のまとまりにも同じ項目があります）
    main.append(h('h4', { class: 'quick' }, 'よく使う'));
    for (const name of QUICK) main.append(propRow(PROPS.find(p => p.prop === name)));
    main.append(moveControl(sel));

    let sec = null;
    for (const p of PROPS) {
      if (p.when && !p.when(cs)) continue;
      if (p.sec !== sec) { sec = p.sec; main.append(h('h4', {}, sec)); }
      if (p.type === 'box') { main.append(boxControl(p, sel)); continue; }
      main.append(propRow(p));
    }
    main.append(h('div', { class: 'autobox' }));
    renderAutoBox(sel);
    const r = ruleFor(media, sel);
    if (Object.keys(r).length) {
      main.append(h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: () => {
        pushHistory(); clearAuto(sel); delete rules[media][sel]; lastPush = 0; applyLive(); renderAll();
      } }, `この要素の調整をすべて消す（${media === 'all' ? '共通' : media.toUpperCase()}）`)));
    }

    // AI への依頼
    main.append(h('h4', {}, 'AIへの依頼（パネルで変えられないこと）'));
    const ta = h('textarea', { placeholder: '例）この見出しをもっと高級感のある雰囲気に／ここに実績の写真を3枚並べたい' });
    main.append(ta, h('div', { style: 'margin-top:6px' }, h('button', { class: 'btn', onclick: async () => {
      if (!ta.value.trim()) return;
      if (!requireAuthor()) return;
      try {
        const res = await fetch(API + '/__tuner/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          author: authorInput.value.trim(), page: location.pathname, selector: sel, media, text: ta.value,
          element: `<${selected.tagName.toLowerCase()}> ${(selected.textContent || '').trim().slice(0, 40)}`,
        }) });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error);
        requests.push(j.item); ta.value = '';
        setStatus('依頼を記録しました。Claude / Codex に「design-tuner の依頼を処理して」と伝えてください。', 'ok');
      } catch (e) { setStatus('依頼の記録に失敗しました: ' + e.message, 'err'); }
    } }, '依頼を記録する')));
  }

  function boxControl(p, sel) {
    const wrap = h('div', {});
    const box = h('div', { class: 'boxctl ' + p.prop });
    const cell = s => {
      const prop = `${p.prop}-${s}`;
      const { v, set } = getVal(prop, sel);
      const i = h('input', { type: 'text', value: v, title: prop, class: set ? 'chg' : '' });
      const commit = () => { setProp(prop, i.value.trim(), sel); i.classList.toggle('chg', i.value.trim() !== ''); };
      i.addEventListener('change', commit);
      i.addEventListener('keydown', e => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        const n = parseNum(i.value); if (!n) return;
        e.preventDefault();
        const step = /r?em/.test(n.u) ? 0.05 : 1;
        i.value = round(n.n + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)) + (n.u || 'px');
        commit();
      });
      i.addEventListener('dblclick', () => { setProp(prop, '', sel); renderAll(); });
      return i;
    };
    const lab = h('div', { class: 'cap' }, p.prop);
    box.append(h('span'), cell('top'), h('span'), cell('left'), lab, cell('right'), h('span'), cell('bottom'), h('span'));
    wrap.append(h('div', { class: 'lab', style: 'margin:2px 0 4px' }, p.label), box,
      h('div', { class: 'hint', style: 'font-size:10px' }, '↑↓キーで1px、Shift+↑↓で10px。ダブルクリックで調整を消す。'));
    return wrap;
  }

  // 親へ上がったときの道筋を覚えておき、「子要素を選ぶ」でその子に戻る。覚えが無ければ、見えている最初の子
  let childTrail = [];
  const visible = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  function childOf(el) {
    if (!el) return null;
    const back = childTrail[childTrail.length - 1];
    if (back && back.parentElement === el && document.contains(back)) return back;
    const kids = [...el.children].filter(c => !/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(c.tagName));
    return kids.find(visible) || kids[0] || null;
  }
  function selectParent() {
    if (selected && selected.parentElement && selected.parentElement !== document.documentElement && selected.parentElement !== document.body) {
      childTrail.push(selected);
      selected = selected.parentElement; scope = 'one'; renderAll(); updateBoxes();
    }
  }
  function selectChild() {
    const c = childOf(selected);
    if (!c) return;
    if (childTrail[childTrail.length - 1] === c) childTrail.pop(); else childTrail = [];
    selected = c; scope = 'one'; renderAll(); updateBoxes();
  }

  // ---------- 依頼タブ ----------
  function renderRequests() {
    main.append(inspectTool());
    main.append(h('p', { class: 'hint', html:
      'パネルで変えられないこと（文章・レイアウト・画像の差し替えなど）を AI に頼むための箱です。<br>' +
      '要素タブで要素を選んで依頼を書き、Claude / Codex に<b>「design-tuner の依頼を処理して」</b>と伝えてください。' }));
    if (!requests.length) { main.append(h('p', { class: 'hint' }, 'まだ依頼はありません。')); return; }
    for (const r of [...requests].reverse()) {
      main.append(h('div', { class: 'req' + (r.status === 'done' ? ' done' : '') },
        h('div', {}, h('span', { class: 'badge' }, r.status === 'done' ? '対応済み' : '未対応'), r.text),
        h('div', { class: 'meta' }, `${r.author || ''}さん ・ ${new Date(r.at).toLocaleString()} ・ ${r.page} ${r.element || ''}`),
        r.note ? h('div', { class: 'meta' }, 'AIのメモ: ' + r.note) : null));
    }
  }

  // ---------- 選択モード ----------
  const hoverBox = $('.hover'), selBox = $('.sel'), mBox = $('.sel-margin'), pBox = $('.sel-padding');
  const inPanel = e => e.composedPath().includes(hostEl);
  function place(el, box) {
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  }
  function updateBoxes() {
    if (!selected || !document.contains(selected) || collapsed) { selBox.style.display = mBox.style.display = pBox.style.display = 'none'; return; }
    place(selected, selBox);
    selBox.querySelector('.tag').textContent = simple(selected);
    const r = selected.getBoundingClientRect();
    const cs = getComputedStyle(selected);
    const px = k => parseFloat(cs[k]) || 0;
    const [mt, mr, mb, ml] = SIDES.map(s => Math.max(0, px('margin' + s[0].toUpperCase() + s.slice(1))));
    const [pt, pr, pb, pl] = SIDES.map(s => px('padding' + s[0].toUpperCase() + s.slice(1)));
    Object.assign(mBox.style, { display: 'block', left: r.left - ml + 'px', top: r.top - mt + 'px', width: r.width + ml + mr + 'px', height: r.height + mt + mb + 'px',
      borderWidth: `${mt}px ${mr}px ${mb}px ${ml}px` });
    Object.assign(pBox.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px',
      borderWidth: `${pt}px ${pr}px ${pb}px ${pl}px` });
  }
  function setSelecting(on) {
    selecting = on;
    if (!on) hoverBox.style.display = 'none';
    document.documentElement.style.cursor = on ? 'crosshair' : '';
  }
  document.addEventListener('mousemove', e => {
    if (!selecting || inPanel(e)) { hoverBox.style.display = 'none'; return; }
    const el = e.target;
    if (el && el.nodeType === 1 && el !== document.documentElement && el !== document.body) place(el, hoverBox);
  }, true);
  const block = e => { if (selecting && !inPanel(e)) { e.preventDefault(); e.stopPropagation(); } };
  document.addEventListener('mousedown', block, true);
  document.addEventListener('mouseup', block, true);
  document.addEventListener('click', e => {
    if (!selecting || inPanel(e)) return;
    e.preventDefault(); e.stopPropagation();
    const el = e.target;
    if (!el || el.nodeType !== 1 || el === document.documentElement || el === document.body) return;
    selected = el; scope = 'one'; childTrail = [];
    hoverBox.style.display = 'none';
    tab = 'element';
    renderAll(); updateBoxes();
  }, true);
  document.addEventListener('keydown', e => {
    if (moving && selected && !collapsed) {
      const a = shadow.activeElement;
      const inField = a && /INPUT|TEXTAREA|SELECT/.test(a.tagName);
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (d && !inField) {
        e.preventDefault(); e.stopPropagation();
        const k = e.shiftKey ? 10 : 1;
        moveBy(d[0] * k, d[1] * k);
        return;
      }
      if (e.key === 'Escape') { moving = false; renderAll(); return; }
    }
    if (e.key === 'Escape' && selecting) { setSelecting(false); renderAll(); }
    const typing = (() => { const a = shadow.activeElement || document.activeElement; return a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== 'range'; })();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !typing) { e.preventDefault(); undo(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'c' && !collapsed) { e.preventDefault(); toggleSelecting(); }
  }, true);
  window.addEventListener('scroll', () => requestAnimationFrame(updateBoxes), true);
  window.addEventListener('resize', () => { updateBoxes(); updateWidth(); });
  window.addEventListener('beforeunload', e => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- 保存 ----------
  function requireAuthor() {
    if (authorInput.value.trim()) return true;
    authorInput.classList.add('need'); authorInput.focus();
    setStatus('お名前を入れてください（誰が変えたかの記録に使います）', 'err');
    return false;
  }
  function diffChanges() {
    const out = [];
    for (const [n, v] of Object.entries(tokenValues)) if (savedTokens[n] !== v) out.push({ type: 'token', target: n, from: savedTokens[n] ?? null, to: v });
    const before = JSON.parse(savedRules);
    for (const m of ['all', 'pc', 'sp']) {
      const a = before[m] || {}, b = rules[m] || {};
      for (const sel of new Set([...Object.keys(a), ...Object.keys(b)])) {
        for (const prop of new Set([...Object.keys(a[sel] || {}), ...Object.keys(b[sel] || {})])) {
          if (prop.startsWith('__')) continue;
          const x = (a[sel] || {})[prop], y = (b[sel] || {})[prop];
          const auto = ((b[sel] || {}).__auto || []).find(v => v.props.includes(prop));
          if (x !== y) out.push({ type: 'rule', media: m, target: sel, prop, from: x ?? null, to: y ?? null, ...(auto ? { auto: auto.note } : {}) });
        }
      }
    }
    return out;
  }
  async function save() {
    if (!isDirty()) return;
    if (!requireAuthor()) return;
    const changedTokens = {};
    for (const [n, v] of Object.entries(tokenValues)) if (savedTokens[n] !== v) changedTokens[n] = v;
    $('.save').disabled = true;
    setStatus('保存中…');
    try {
      const res = await fetch(API + '/__tuner/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        author: authorInput.value.trim(), page: location.pathname, tokens: changedTokens, rules, changes: diffChanges(),
      }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || res.status);
      savedTokens = clone(tokenValues); savedRules = JSON.stringify(rules);
      setStatus(`保存しました（${new Date().toLocaleTimeString()}）→ ${config.tokens} / ${config.overrides}`, 'ok');
      renderAll();
    } catch (e) {
      setStatus('保存に失敗しました: ' + e.message + '（design-tuner のサーバーが止まっていないか確認してください）', 'err');
      updateFooter();
    }
  }

  // ---------- 起動 ----------
  async function init() {
    document.body.append(hostEl);
    layout();
    try {
      const res = await fetch(API + '/__tuner/state');
      const s = await res.json();
      config = s.config; fonts = s.fonts || []; tokens = s.tokens || []; requests = s.requests || [];
      rules = { all: {}, sp: {}, pc: {}, ...(s.rules || {}) };
      for (const t of tokens) { tokenValues[t.name] = t.value; }
      pageTokens = clone(tokenValues); savedTokens = clone(tokenValues); savedRules = JSON.stringify(rules);
      disableFileOverrides();
      applyLive();
      setStatus(s.overridesFound ? '' : `${config.overrides} はまだありません。保存すると作られます（HTMLに読み込みタグがあるか AI に確認してもらってください）。`);
    } catch (e) {
      setStatus('design-tuner のサーバーにつながりません: ' + e.message, 'err');
    }
    renderAll();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
