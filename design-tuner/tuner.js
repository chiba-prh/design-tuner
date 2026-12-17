// design-tuner 調整パネル（ブラウザ側）。server.mjs が HTML に自動で差し込みます。
(() => {
  if (window.__designTuner) return;
  // ページ側（調整する画面）の document / window。PC のときは本物、スマホ・iPad の「端末表示」のときは iframe の中身に入れ替える（ここより下の document.xxx は、すべて今調整している画面を指す）
  let document = window.document, PW = window;
  const TOPDOC = window.document;
  window.__designTuner = true;

  // 要素の「場所」を、tuner のパネル（#__dt-host）などの付け足しに左右されない順番の道すじで表す（body から、何番目の子か）。
  // PC のページとスマホ・iPad の窓の中のページで、状態のクラス（.in など）が違ってもセレクタが合わないことがないよう、セレクタで見つからないときの予備に使う
  const pathOf = el => {
    const out = [];
    for (let c = el; c && c.nodeType === 1 && c !== (c.ownerDocument || document).body && c !== (c.ownerDocument || document).documentElement; c = c.parentElement) {
      const p = c.parentElement; if (!p) return null;
      out.unshift([c.tagName, [...p.children].filter(x => !/^(SCRIPT|STYLE)$/.test(x.tagName) && !x.id?.startsWith('__dt')).indexOf(c)]);
    }
    return out;
  };
  const fromPath = (doc, path) => {
    let cur = doc.body;
    for (const [tag, i] of path || []) {
      cur = [...cur.children].filter(x => !/^(SCRIPT|STYLE)$/.test(x.tagName) && !x.id?.startsWith('__dt'))[i];
      if (!cur || cur.tagName !== tag) return null;
    }
    return cur;
  };
  const findEl = (doc, sel, path) => {
    let list = []; try { list = sel ? doc.querySelectorAll(sel) : []; } catch {}
    if (list.length === 1) return list[0];
    return path ? fromPath(doc, path) : null;
  };

  if (new URLSearchParams(location.search).has('dt-device')) return;   // 端末表示の iframe：何もしない（親の調整パネルが、この中のページを直接操作する）

  // ---------- スマホ表示のプレビュー（iframe の中）：パネルは出さず、親から届く CSS をそのまま当てるだけ ----------
  if (new URLSearchParams(location.search).has('dt-preview')) {
    let live = null, boxTimer = null, focusUntil = 0;
    const autoScroll = document.createElement('style');   // 本物のページに scroll-behavior:smooth があっても、連動は即座に動かす
    autoScroll.textContent = 'html{scroll-behavior:auto!important}';
    (document.head || document.documentElement).append(autoScroll);
    const apply = d => {
      const target = '/' + String(d.overrides || 'tuner.css').replace(/^\.?\//, '');
      for (const l of document.querySelectorAll('link[rel="stylesheet"]')) {
        try { if (new URL(l.href, location.href).pathname.endsWith(target)) l.disabled = true; } catch {}
      }
      for (const href of d.fonts || []) {
        if (![...document.head.querySelectorAll('link')].some(l => l.href === href)) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.append(l); }
      }
      if (!live) { live = document.createElement('style'); live.id = '__dt-live'; }
      if (!live.isConnected) document.body.append(live);
      if (live.textContent !== d.css) live.textContent = d.css;
    };
    const focusEl = sel => {
      let el = null; try { el = sel && document.querySelector(sel); } catch {}
      if (!el) return;
      focusUntil = Date.now() + 1800;   // 選んだ要素へ動いている間は、スクロール連動を止める
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      clearTimeout(boxTimer);
      setTimeout(() => {
        let b = document.getElementById('__dt-pvbox');
        if (!b) { b = document.createElement('div'); b.id = '__dt-pvbox'; document.documentElement.append(b); }
        const r = el.getBoundingClientRect();
        b.style.cssText = `position:absolute;pointer-events:none;z-index:2147483647;border:2px solid #8250df;background:rgba(130,80,223,.12);left:${r.left + scrollX}px;top:${r.top + scrollY}px;width:${r.width}px;height:${r.height}px`;
        boxTimer = setTimeout(() => b.remove(), 1400);
      }, 450);
    };
    // 親のスクロール連動：同じ見出し・セクションの同じ割合の位置へ（見つからなければページ全体の割合）
    const syncScroll = d => {
      if (Date.now() < focusUntil) return;
      let el = null; try { el = d.selector && document.querySelector(d.selector); } catch {}
      let top;
      if (el) { const r = el.getBoundingClientRect(); top = r.top + scrollY + Math.max(0, Math.min(1, d.progress)) * r.height; }
      else top = (d.ratio || 0) * Math.max(0, document.documentElement.scrollHeight - innerHeight);
      syncUntil = Date.now() + 250; scrollTo({ top, behavior: 'auto' });
    };
    // 窓の中をスクロールしたら、親（PC の画面とほかの窓）も同じセクションの同じ位置へ（親が受け取ったあと、連動 OFF なら何もしない）
    let syncUntil = 0, scRaf = 0;
    const myAnchor = () => {
      const x = Math.round(innerWidth / 2);
      let top = 0;
      for (const e of document.elementsFromPoint(x, 2)) {
        if (e === document.documentElement || e === document.body) continue;
        const pos = getComputedStyle(e).position;
        if (pos === 'fixed' || pos === 'sticky') top = Math.max(top, e.getBoundingClientRect().bottom);
      }
      const y = Math.min(Math.round(top) + 2, innerHeight - 1);
      let el = document.elementsFromPoint(x, y).find(e => e !== document.documentElement && e !== document.body && !/^__dt-/.test(e.id)) || null;
      for (; el && el !== document.body; el = el.parentElement) if (el.id || /^(SECTION|HEADER|FOOTER|ARTICLE)$/.test(el.tagName)) break;
      const m = document.documentElement.scrollHeight - innerHeight, ratio = m > 0 ? Math.max(0, Math.min(1, scrollY / m)) : 0;
      if (!el || el === document.body) return { selector: null, progress: 0, ratio };
      const r = el.getBoundingClientRect();
      return { selector: uniqueSelector(el), progress: r.height ? Math.max(0, Math.min(1, -r.top / r.height)) : 0, ratio };
    };
    addEventListener('scroll', () => {
      if (scRaf || Date.now() < syncUntil || Date.now() < focusUntil) return;
      scRaf = requestAnimationFrame(() => { scRaf = 0; if (Date.now() < syncUntil || Date.now() < focusUntil) return; try { parent.postMessage({ type: 'dt-pvscroll', ...myAnchor() }, location.origin); } catch {} });
    }, { passive: true });
    addEventListener('message', e => {
      if (e.origin !== location.origin || e.source !== parent) return;
      const d = e.data || {};
      if (d.type === 'dt-live') apply(d); else if (d.type === 'dt-focus') focusEl(d.selector); else if (d.type === 'dt-scroll') syncScroll(d); else if (d.type === 'dt-scrollto') { syncUntil = Date.now() + 250; scrollTo({ top: d.y || 0, behavior: 'auto' }); }
      else if (d.type === 'dt-mode') { selecting = true; document.documentElement.style.cursor = 'crosshair'; updBoxes(); }
      else if (d.type === 'dt-sel') { selSel = d.selector || null; selPath = d.path || null; selLabel = d.label || ''; updBoxes(); }
      else if (d.type === 'dt-hoverbox') { hoverSel = d.selector || null; updBoxes(); }
    });
    // 親の「選択モード」がオンのとき：クリックで要素を選ぶ（ページ自身の動作は止める）。選んだ要素・ホバーの枠はここに描く
    let selecting = true, selSel = null, selPath = null, selLabel = '', hoverSel = null, manual = null, dragged = false;   // 窓の中は、選択モードに関係なくクリックで選べる（編集用の画面）
    const mkBox = (id, css) => { let b = document.getElementById(id); if (!b) { b = document.createElement('div'); b.id = id; b.style.cssText = 'position:absolute;pointer-events:none;z-index:2147483646;display:none;box-sizing:border-box;' + css; document.documentElement.append(b); } return b; };
    const selEl = () => (selSel || selPath) ? findEl(document, selSel, selPath) : null;
    const placeBox = (b, sel, label, path) => {
      let el = null; try { el = path ? findEl(document, sel, path) : (sel && document.querySelector(sel)); } catch {}
      if (!el) { b.style.display = 'none'; return; }
      const r = el.getBoundingClientRect();
      Object.assign(b.style, { display: 'block', left: r.left + scrollX + 'px', top: r.top + scrollY + 'px', width: r.width + 'px', height: r.height + 'px' });
      if (label !== undefined) b.firstChild.textContent = label;
    };
    const updBoxes = () => {
      const sb = mkBox('__dt-pvsel', 'border:2px solid #1f6feb;background:rgba(31,111,235,.08)');
      if (!sb.firstChild) { const t = document.createElement('span'); t.style.cssText = 'position:absolute;left:-2px;top:-20px;background:#1f6feb;color:#fff;font:11px/18px system-ui,sans-serif;padding:0 6px;white-space:nowrap;border-radius:3px 3px 0 0'; sb.append(t); }
      placeBox(sb, selSel, selLabel, selPath);
      if (!sb.querySelector('i')) {   // 選んだ要素の枠に大きさのつまみ（PC の画面と同じ：辺と四隅）
        for (const k of ['tl', 't', 'tr', 'r', 'br', 'b', 'bl', 'l']) {
          const hd = document.createElement('i'); hd.dataset.h = k;
          const cx = k.includes('l') ? '0%' : k.includes('r') ? '100%' : '50%', cy = k.includes('t') ? '0%' : k.includes('b') ? '100%' : '50%';
          hd.style.cssText = `position:absolute;left:${cx};top:${cy};width:14px;height:14px;margin:-7px 0 0 -7px;background:#fff;border:2px solid #1f6feb;border-radius:3px;box-sizing:border-box;pointer-events:auto;cursor:${{ tl: 'nwse', br: 'nwse', tr: 'nesw', bl: 'nesw', t: 'ns', b: 'ns', l: 'ew', r: 'ew' }[k]}-resize`;
          sb.append(hd);
        }
      }
      for (const hd of sb.querySelectorAll('i')) hd.style.display = sb.style.display === 'none' ? 'none' : 'block';
      placeBox(mkBox('__dt-pvhover', 'border:1px solid #1f6feb;background:rgba(31,111,235,.06)'), selecting ? hoverSel : null);
    };
    setInterval(updBoxes, 250);
    const swallow = e => { if (selecting) { e.preventDefault(); e.stopPropagation(); } };
    // つかんで動かす／つまみで大きさを変える：動いた量だけを親に送り、親が PC の画面と同じ処理で CSS に書く（親の CSS は dt-live で戻ってくる）
    addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      const hd = e.target.closest && e.target.closest('#__dt-pvsel i');
      let mode = hd ? hd.dataset.h : null;
      if (!mode) {
        const el = selEl(); if (!el) return;
        const r = el.getBoundingClientRect();
        if (!(e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)) return;
        mode = 'move';
      }
      manual = { mode, x: e.clientX, y: e.clientY, on: false };
      if (hd) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    addEventListener('mousemove', e => {
      if (!manual) return;
      const dx = e.clientX - manual.x, dy = e.clientY - manual.y;
      if (!manual.on) { if (Math.hypot(dx, dy) < 4) return; manual.on = true; parent.postMessage({ type: 'dt-drag', phase: 'start', mode: manual.mode }, location.origin); }
      e.preventDefault(); e.stopPropagation();
      parent.postMessage({ type: 'dt-drag', phase: 'move', mode: manual.mode, dx, dy, alt: e.altKey, shift: e.shiftKey }, location.origin);
    }, true);
    addEventListener('mouseup', e => {
      if (!manual) return;
      if (manual.on) { dragged = true; setTimeout(() => { dragged = false; }, 0); parent.postMessage({ type: 'dt-drag', phase: 'end', mode: manual.mode }, location.origin); }
      manual = null;
    }, true);
    for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'dblclick', 'auxclick', 'contextmenu', 'dragstart', 'submit']) addEventListener(t, swallow, true);
    addEventListener('click', e => {
      if (!selecting) return;
      e.preventDefault(); e.stopPropagation();
      if (dragged) return;   // つかんで動かした直後は、選び直さない
      parent.postMessage({ type: 'dt-click', x: e.clientX, y: e.clientY, meta: e.metaKey || e.ctrlKey, shift: e.shiftKey }, location.origin);
      try { parent.focus(); } catch {}   // キー操作（⌘Z・Esc など）が親のパネルに届くように
    }, true);
    let hv = 0;
    addEventListener('mousemove', e => {
      if (!selecting || hv || manual) return;
      const x = e.clientX, y = e.clientY;
      hv = requestAnimationFrame(() => { hv = 0; parent.postMessage({ type: 'dt-hover', x, y }, location.origin); });
    }, true);
    addEventListener('keydown', e => {   // 画面の中にフォーカスがあっても、Esc と ⌘/Ctrl のキーは親のパネルへ渡す
      const t = e.target, inField = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
      const del = (e.key === 'Delete' || e.key === 'Backspace') && selecting && !inField;   // 選択モード中の Delete／Backspace も（選んだ要素を消す）
      if (del) e.preventDefault();
      if (e.key === 'Escape' || e.metaKey || e.ctrlKey || del) parent.postMessage({ type: 'dt-key', key: e.key, code: e.code, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey }, location.origin);
    }, true);
    const ready = () => parent.postMessage({ type: 'dt-preview-ready' }, location.origin);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
    return;
  }

  const SCRIPT = document.currentScript;
  const API = SCRIPT && SCRIPT.src ? new URL(SCRIPT.src).origin : location.origin;
  // 窓（スマホ・iPad の表示）から選んだ要素は、数値の表示もその窓の中の要素から読む（PC のページの要素は幅が違うので値がずれる）
  var pvView = null;   // { parentEl, el, v, cls }  var：起動の途中から呼ばれても落ちないように
  const viewEl = el => (pvView && el === pvView.parentEl && typeof pvOpen !== 'undefined' && pvOpen && media === pvView.cls && pvView.el.isConnected && pvView.v.col) ? pvView.el : el;
  const gcs = (el, ps) => getComputedStyle(viewEl(el), ps);
  const LS = 'design-tuner:';

  // ---------- 状態 ----------
  let config = { breakpoint: 768, tokens: 'tokens.css', overrides: 'tuner.css' };
  let fonts = [];
  let tokens = [];            // [{name, value, label, group}]
  let pageTokens = {};        // ページ読み込み時点の値（ライブ反映の基準）
  let savedTokens = {};       // 最後に保存した値
  let tokenValues = {};       // 今の値
  let rules = { all: {}, sp: {}, pc: {} };
  let handed = { all: {}, sp: {}, pc: {} };   // AI に渡した調整（tuner.css には保存しない。AI が本体CSSに反映するまで画面にだけ出す）
  let savedRules = '{}';
  let requests = [];
  let history = [];
  let lastPush = 0;
  let selected = null;        // 選択中の要素
  let scope = 'one';          // one | class
  let media = 'all';          // all | sp | pc（要素を選ぶたびに今の画面幅に合わせる）
  const mediaForWidth = () => PW.innerWidth >= (+config.breakpoint || 768) ? 'pc' : 'sp';
  let selecting = false;
  let tab = 'tokens';
  let side = localStorage.getItem(LS + 'side') || 'left';
  let collapsed = localStorage.getItem(LS + 'collapsed') === '1';

  // ---------- ユーティリティ ----------
  // ページ側のイベント（クリック・ドラッグ・キーなど）は、PC のページと端末表示の iframe の両方で同じ処理を動かす：登録を覚えておいて、iframe が出たらそちらにも付ける
  const pageRegs = []; let pageFrame = null;   // pageFrame: { doc, win } 端末表示のとき
  // 端末表示の間、親の画面（背景・パネル）で起きたマウス操作は、ページ側の処理に渡さない（座標系が違うため）
  const pageGuard = fn => function (e) { if (pageFrame && e && e.target && /^(mouse|click|dblclick|pointer|wheel|drag|drop|contextmenu|auxclick)/.test(e.type) && (e.target.ownerDocument || e.target) === TOPDOC) return; return fn.apply(this, arguments); };
  function pageOn(type, fn0, opts) { const fn = pageGuard(fn0); pageRegs.push({ w: false, type, fn, opts }); TOPDOC.addEventListener(type, fn, opts); if (pageFrame) pageFrame.doc.addEventListener(type, fn, opts); }
  function pageWinOn(type, fn0, opts) { const fn = pageGuard(fn0); pageRegs.push({ w: true, type, fn, opts }); window.addEventListener(type, fn, opts); if (pageFrame) pageFrame.win.addEventListener(type, fn, opts); }
  const $ = (sel, root = shadow) => root.querySelector(sel) || (root === shadow && typeof ovl !== 'undefined' ? ovl.querySelector(sel) : null);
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
    return String(value).replace(/var\((--[\w-]+)\)/g, (_, n) => tokenValues[n] ?? gcs(document.documentElement).getPropertyValue(n).trim());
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
  const STATE_CLASS = /^(is|has|js|u-is|swiper|slick|aos|wow|animate)[-_]|^(active|current|open|opened|show|shown|visible|hidden|selected|focus|hover|loaded|fixed|sticky|scrolled|animated|in-view|inview|in|on|drawn|done|ready|lazyloaded|lazyload|entered)$/i;
  const okClass = c => c && !/[:/\[\]()!@.#%]/.test(c) && !c.startsWith('__dt') && !STATE_CLASS.test(c);
  const classesOf = el => [...el.classList].filter(okClass).slice(0, 3);
  const simple = el => el.tagName.toLowerCase() + classesOf(el).map(c => '.' + CSS.escape(c)).join('');
  const count = sel => { try { return document.querySelectorAll(sel).length; } catch { return 0; } };
  function uniqueSelector(el) {
    const doc = el.ownerDocument || document;   // プレビューの iframe の中の要素にも使えるように
    const count = sel => { try { return doc.querySelectorAll(sel).length; } catch { return 0; } };
    if (el.id && /^[A-Za-z][\w-]*$/.test(el.id) && count('#' + el.id) === 1) return '#' + el.id;
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && cur !== doc.documentElement) {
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
  const scopeGroup = () => scope.startsWith('g:') ? (groups.find(g => 'g:' + g.id === scope && g.members.length) || null) : null;
  // 選んだときの「どこまで変えるか」。グループに入っている要素はそのグループ全体、同じクラスが2つ以上ある見出しっぽい要素は「同じ種類すべて」を既定にする。
  // 押して切り替えた選択は、そのグループ／クラスごとに覚えておく（このページを開いている間）
  const scopeMemo = {};
  const HEADING_CLS = /(^|[-_])h[1-6]($|[-_])|label|kw|ttl|title|head/i;
  function scopeKeyFor(el) {
    const g = groups.find(x => x.members.some(m => { try { return el.matches(m); } catch { return false; } }));
    if (g) return { key: 'g:' + g.id, on: 'g:' + g.id };
    const cls = classSelector(el);
    if (cls && count(cls) >= 2 && (/^H[1-4]$/.test(el.tagName) || classesOf(el).some(c => HEADING_CLS.test(c)))) return { key: cls, on: 'class' };
    return null;
  }
  function defaultScope(el) {
    const k = scopeKeyFor(el);
    return k ? (scopeMemo[k.key] || k.on) : 'one';
  }
  function setScope(v) {
    scope = v;
    const k = selected && scopeKeyFor(selected);
    if (k) scopeMemo[k.key] = v === 'one' ? 'one' : v;
  }
  // 要素を人が読める言葉で表す（セレクタはマウスを当てたときだけ出す）
  const KIND = { H1: '見出し', H2: '見出し', H3: '小見出し', H4: '小見出し', H5: '小見出し', H6: '小見出し', P: '文章', SPAN: '文字の一部',
    A: 'リンク', BUTTON: 'ボタン', IMG: '画像', PICTURE: '画像', SVG: '図形', VIDEO: '動画', LI: 'リストの項目', UL: 'リスト', OL: 'リスト',
    SECTION: 'セクション', HEADER: 'ヘッダー', FOOTER: 'フッター', NAV: 'メニュー', ASIDE: '補足', FIGURE: '図', FIGCAPTION: '図の説明',
    DIV: 'ブロック', ARTICLE: 'まとまり', DL: 'リスト', DT: '項目名', DD: '項目の中身', TABLE: '表', FORM: 'フォーム', INPUT: '入力欄',
    LABEL: 'ラベル', SMALL: '小さい文字', STRONG: '太字', B: '太字', EM: '強調', MAIN: 'ページ本文', TIME: '日付', BLOCKQUOTE: '引用' };
  const kindOf = el => KIND[el.tagName.toUpperCase()] || el.tagName.toLowerCase();
  const snippetOf = (el, n = 24) => {
    const t = (el.getAttribute('alt') || el.querySelector?.('img[alt]')?.getAttribute('alt') || el.textContent || '').replace(/\s+/g, ' ').trim();
    return t.length > n ? t.slice(0, n) + '…' : t;
  };
  const describe = el => { const t = snippetOf(el); return t ? `${kindOf(el)}「${t}」` : kindOf(el); };
  function placeOf(el) {
    const sec = el.parentElement && el.parentElement.closest('section, header, footer, nav, aside');
    if (!sec) return 'ページ全体の中';
    const head = sec.querySelector('h1, h2, h3');
    const name = ((head && head.textContent) || sec.id || '').replace(/\s+/g, ' ').trim();
    return `${kindOf(sec)}${name ? `「${name.length > 20 ? name.slice(0, 20) + '…' : name}」` : ''}の中`;
  }
  const describeSel = sel => { try { const el = document.querySelector(sel); return el ? describe(el) : '（このページには見つかりません）'; } catch { return sel; } };
  let reorderOn = false;     // 「ドラッグで並べ替え」のスイッチ
  let multiSel = [];         // 範囲選択で選んだ要素（scope = 'multi'）
  const isMulti = () => scope === 'multi' && multiSel.length > 0;
  const multiSelector = () => multiSel.filter(e => document.contains(e)).map(uniqueSelector).join(', ');
  const currentSelector = () => {
    if (!selected) return null;
    const g = scopeGroup();
    if (g) return groupSelector(g);
    if (isMulti()) return multiSelector();
    return (scope === 'class' && classSelector(selected)) || uniqueSelector(selected);
  };

  // ---------- 履歴（元に戻す） ----------
  function snapshot() { return JSON.stringify({ tokenValues, rules }); }
  const selState = () => ({ sel: selected, multi: multiSel.slice(), scope });
  let future = [];   // やり直し（Shift+Cmd+Z／Ctrl+Shift+Z／Ctrl+Y）用。新しく操作したら消える
  function pushHistory() {
    const now = Date.now();
    if (now - lastPush > 700) { history.push({ s: snapshot(), ...selState() }); if (history.length > 200) history.shift(); }
    lastPush = now; lastActAt = now; future = [];
  }
  // 選ぶ要素が変わる直前に呼ぶ（Ctrl+Z で前に選んでいた所へ戻れるように）
  function pushSel() {
    const top = history[history.length - 1];
    if (top && top.sel === selected && top.scope === scope && top.multi.length === multiSel.length && top.s === snapshot()) return;
    history.push({ s: snapshot(), ...selState() }); if (history.length > 200) history.shift();
    lastPush = 0; lastActAt = Date.now(); future = [];
  }
  let lastActAt = 0;   // 最後に調整・選び直しをした時刻（指示欄にいても、そのあと文字を打っていなければ Ctrl+Z・Esc はパネルの操作に効かせる）
  // 画像を置いた・差し替えたなど、CSS 以外の操作を 1 回分の履歴にする（Ctrl+Z で fn を実行して戻す）
  function pushAction(fn, redoFn) {
    history.push({ s: snapshot(), ...selState(), fn, redo: redoFn }); if (history.length > 200) history.shift();
    lastPush = 0; lastActAt = Date.now(); future = [];
    renderAll();
  }
  function undo() {
    const h = history.pop();
    if (!h) return;
    future.push({ s: snapshot(), ...selState(), fn: h.fn, redo: h.redo });
    if (h.fn) { try { h.fn(); } catch {} }
    restoreState(h);
  }
  function redo() {
    const f = future.pop();
    if (!f) return;
    history.push({ s: snapshot(), ...selState(), fn: f.fn, redo: f.redo });
    if (f.redo) { try { f.redo(); } catch {} }
    restoreState(f);
    setStatus('やり直しました。', 'ok');
  }
  function restoreState(h) {
    const o = JSON.parse(h.s);
    tokenValues = o.tokenValues; rules = o.rules;
    // そのときに選んでいた要素に戻す（もうページに無い要素は外す）
    selected = h.sel && document.contains(h.sel) ? h.sel : null;
    multiSel = h.multi.filter(el => document.contains(el));
    scope = selected ? h.scope : 'one';
    if (scope === 'multi' && multiSel.length < 2) { scope = 'one'; multiSel = []; }
    lastPush = 0;
    applyLive(); renderAll(); updateBoxes();
  }
  const isDirty = () => JSON.stringify(tokenValues) !== JSON.stringify(savedTokens) || JSON.stringify(rules) !== savedRules;

  // ---------- ページへのライブ反映 ----------
  let liveStyle, overridesLink;
  const fontLinks = new Set();
  function bp() { return +config.breakpoint || 768; }
  function rulesCss(src = rules) {
    const block = (sel, d) => {
      const props = Object.entries(d).filter(([k, v]) => !k.startsWith('__') && v !== '' && v != null);
      return props.length ? `${sel}{${props.map(([p, v]) => `${p}:${v} !important`).join(';')}}` : '';
    };
    let css = Object.entries(src.all).map(([s, d]) => block(s, d)).join('\n');
    const pc = Object.entries(src.pc).map(([s, d]) => block(s, d)).join('\n');
    const sp = Object.entries(src.sp).map(([s, d]) => block(s, d)).join('\n');
    if (pc) css += `\n@media (min-width:${bp()}px){${pc}}`;
    if (sp) css += `\n@media (max-width:${bp() - 1}px){${sp}}`;
    return css;
  }
  // SVG の色（mask-image）の url は、tuner.css の置き場所からの相対で保存する。ページの中の <style>（ライブ）は基準がページなので、ここで絶対URLに直して出す
  function cssBaseUrl() {
    const t = '/' + String(config.overrides).replace(/^\.?\//, '');
    let l = overridesLink;
    if (!l) for (const x of document.querySelectorAll('link[rel="stylesheet"]')) { try { if (new URL(x.href, location.href).pathname.endsWith(t)) { l = x; break; } } catch {} }
    if (l) return new URL(l.getAttribute('href'), document.baseURI).href;
    return new URL(String(config.overrides).replace(/^\.?\//, ''), document.baseURI).href;   // 見つからないときは、ページと同じ階層に置く前提
  }
  const liveUrls = css => css.replace(/(mask-image:\s*url\(")([^"]+)("\))/g, (m, a, u, c) => { try { return a + new URL(u, cssBaseUrl()).href + c; } catch { return m; } });
  // AI への依頼欄の下に、いま調整中（未保存）の値を出し続ける。動かす・大きさ・余白を変えるたびに更新（Enter で送ると一緒に渡る）
  // 依頼の文章に入っている %E5%AE%B6… のような URL の記号を、人が読める文字に直して見せる（保存されている文章はそのまま）
  const dispText = t => String(t == null ? '' : t).replace(/(?:%[0-9A-Fa-f]{2})+/g, m => { try { return decodeURIComponent(m); } catch { return m; } });
  // ---------- ヘルプ（？ボタン／? キー／F1）：操作の一覧を、言葉で検索して調べる ----------
  // [分類, 見出し, [手順…], ショートカット, 検索用の言い換え]。docs/features.md と実際の操作から書いている（機能を足したらここにも足す）
  const HELP = [
    ['選ぶ', '要素を選ぶ（選択モード）', ['パネルの「選択モード」ボタンを押す（V キーでも切り替え）', 'ページの文字・画像・ブロックをクリックすると選ばれる', '選んだあとも続けて別の要素をクリックして選び直せる'], 'V', 'せんたく クリック 指定 えらぶ 選択 カーソル'],
    ['選ぶ', '選択を外す', ['Esc を押す（選択モードはそのまま）', '何も選んでいないときにもう一度 Esc で選択モードも終わる'], 'Esc', '解除 はずす 取り消し やめる キャンセル'],
    ['選ぶ', '複数をまとめて選ぶ（Shift＋クリック）', ['選択モードで Shift を押しながらクリック', '足す・外すが切り替わる', '選んだものをまとめて移動・削除・整列・グループにできる'], 'Shift＋クリック', '複数 まとめて 追加 いくつも 同時'],
    ['選ぶ', '範囲を囲んで選ぶ（範囲選択）', ['「範囲選択」ボタン（Q キー）を押す', 'ページ上をドラッグして四角を描く', '当たった画像・文字がまとめて選ばれる', '選択を外すときは「選択解除」か Esc'], 'Q', '範囲 四角 囲む ドラッグ なげなわ まとめ'],
    ['選ぶ', '親・子の要素を選ぶ', ['要素タブの「↑ 親要素を選ぶ」で、ひとつ外側のまとまりを選ぶ', '「↓ 子要素を選ぶ」で、中の要素に移る', '位置を動かさず続けて押せる'], '', '親 子 外側 内側 ブロック 入れ物 まとまり'],
    ['選ぶ', '重なって選べない要素を選ぶ', ['選択モードで ⌘（Windows は Ctrl）を押しながらクリック', '押すたびに、重なっている奥の要素へ1つずつ進む', '画面に固定された帯（申し込みバーなど）の後ろも、これで選べる'], '⌘＋クリック', '後ろ 奥 重なり 選べない 隠れている 固定 帯 フッター 追従'],
    ['選ぶ', '階層パネルで選ぶ', ['パネル上の「階層」ボタンを押す', 'ページの要素が入れ子の一覧で出る', '名前をクリックするとその要素を選べる'], '', 'レイヤー 一覧 ツリー 構造 階層'],
    ['選ぶ', 'グループにまとめる', ['範囲選択などで複数を選ぶ', '⌘G（Ctrl+G）でグループにする', 'グループタブから、まとめて調整・AIへ依頼できる'], '⌘G', 'グループ まとめる 束ねる 色で囲む'],
    ['動かす・変える', '要素を動かす', ['選んだ要素をドラッグ', '細かくは ←→↑↓ キー（Shift を押すと大きく動く）', '背景色の切り替わり位置や中央に近づくと、ピンクの線が出てカチッと止まる'], '← → ↑ ↓', '移動 位置 ずらす ドラッグ 動かせない 吸着 スナップ ガイド'],
    ['動かす・変える', '大きさを変える', ['選ぶと四辺と四隅に持ち手が出る', 'ドラッグして大きさを変える（つかんだ反対側は動かない）', '画像は四隅で縦横比そのまま。Shift を押しながらで縦横を別々に', '辺は幅だけ・高さだけ変わる'], '', 'サイズ 拡大 縮小 幅 高さ リサイズ 小さく 大きく 縮められない'],
    ['動かす・変える', '余白（すきま）を変える', ['選ぶと外側の余白（margin）がオレンジ、内側の余白（padding）が緑で見える', '要素タブの余白の欄に数字を入れる、またはスライダーを動かす', 'Alt＋クリックで複数の欄を選ぶと、同じ値を一度に入れられる'], '', '余白 すきま 隙間 padding margin パディング マージン 間隔 ゆとり あき'],
    ['動かす・変える', '数値の欄の使い方', ['数字を打つと打っている途中からページに反映される', '↑↓キーで増減（Shift で10倍）', 'スライダーは ←→ キーで1つずつ。右端まで動かして離すと上限が広がる'], '↑ ↓', '数値 入力 スライダー 欄 px 数字 増やす 減らす'],
    ['動かす・変える', '画像の中の写真だけを動かす（トリミング）', ['画像をダブルクリック', '枠はそのまま、中の写真だけをドラッグで動かせる', 'Enter・Esc・外をクリックで終わり'], 'ダブルクリック', 'トリミング 切り抜き 写真 位置 見える部分 クロップ 顔 中身 パン'],
    ['動かす・変える', '回転させる', ['選ぶと枠の上に丸い持ち手が出る', 'ドラッグで回転（Shift で15°ずつ）', 'ダブルクリックで0°に戻る', '要素タブの「回転」欄に角度を入れてもよい'], '', '傾ける 角度 ぐるっと 斜め ローテーション'],
    ['動かす・変える', '左右・上下を反転する', ['要素を選ぶ', '「よく使う」の反転ボタン、またはショートカット', 'もう一度押すと元に戻る'], 'Shift+H（左右）／Shift+V（上下）', 'ひっくり返す 反転 鏡 逆向き 向きを変える'],
    ['動かす・変える', '重なり順を変える', ['要素タブの「最背面／背面へ／前面へ／最前面」を押す', 'ショートカットでも変えられる（Shift でいちばん後ろ／前）'], 'Ctrl+[ ／ Ctrl+]', '前面 背面 手前 奥 z-index ゼットインデックス 隠れる 上に出す 下に'],
    ['動かす・変える', '複数をそろえる（整列）', ['範囲選択で複数を選ぶ', '要素タブの「整列」で、基準（選択範囲・基準の要素・親要素）を決める', '左・中央・右など、そろえたい向きを押す'], '', '揃える 整列 中央 等間隔 そろえる 右揃え 左揃え'],
    ['動かす・変える', 'カードの並び順を入れ替える', ['同じ種類のカードのひとつを選ぶ', '「よく使う」の「並べ替え」で ← 前へ／後ろへ → を押す', 'ONにするとドラッグで挿入位置を選べる'], '', '順番 入れ替え 並べ替え 前後 カード 順序'],
    ['文字・色・見た目', '文字を書き換える', ['文字をダブルクリックして、その場で直す', 'Enter で改行（Shift+Enter も）', '⌘Enter（Ctrl+Enter）か、枠の外をクリックで確定', 'HTML に直接書き込まれる'], 'ダブルクリック', 'テキスト 文章 編集 修正 打ち直す 誤字 文言 コピー'],
    ['文字・色・見た目', '文字を新しく置く', ['「テキスト」ボタン（T キー）を押す', 'ページの置きたい所をクリックして日本語を打つ', '⌘Enter か枠の外をクリックで確定。空で Esc なら取りやめ'], 'T', 'テキスト 追加 新規 文字入れ ラベル'],
    ['文字・色・見た目', 'フォント・文字サイズ・行間・色', ['要素を選び、要素タブの「よく使う」や「文字」の欄を変える', 'フォントは「このページで使っているフォント」が上に出る', 'フォントの種類・太さは PC・SP 共通で保存される', '色は打っている途中で反映（Enter 不要）'], '', '書体 フォント サイズ 大きさ 太字 太さ 行間 行の高さ 文字色 カラー'],
    ['文字・色・見た目', '背景色・枠線・影', ['要素を選び、要素タブの「背景・形」や「よく使う」を開く', '枠線・塗りつぶし・影は「あり／なし」のボタンで切り替え', '影はずれ・ぼかし・広がり・色・濃さを動かせる'], '', '背景 枠 ボーダー 影 シャドウ 塗り 角丸 box-shadow border'],
    ['文字・色・見た目', '背景の色の境目を動かす', ['背景が「上は白・下は色」のような帯のときに使う', '要素を選ぶと、境目に青い点線の持ち手（↕）が出る', '上下にドラッグして位置を変える'], '', 'グラデーション 境目 帯 背景色 切り替わり 線 ライン'],
    ['文字・色・見た目', '線の太さを変える', ['吹き出しの線のような細い飾りを選ぶ', '「線の太さ」の欄で 0.5〜12px の間で変える'], '', '線 太さ 細い 太く 罫線 飾り 吹き出し'],
    ['文字・色・見た目', 'ページの色をまとめて変える', ['全体タブの「このページで使っている色」を開く', '使用数順に並ぶので、1つ変えると、同じ色を使う所がまとめて変わる'], '', '配色 カラー テーマ 色 全部 一括'],
    ['画像・削除', '画像を差し替える／置く', ['Finder の画像をページにドラッグ＆ドロップ', '画像の上に落とすと差し替え（HTML に直接書き込み）', 'ほかの所に落とすと仮に表示して、AIへの指示欄に「ここに置きたい」が入る'], 'ドラッグ＆ドロップ', '写真 画像 差し替え 入れ替え 置き換え アップロード 変更 ファイル'],
    ['画像・削除', '要素を消す', ['要素を選ぶ', 'Delete（または Backspace）を押す', 'HTML から消えて、その場で保存される', '⌘Z で戻せる'], 'Delete', '削除 消す 取る 無くす 非表示 いらない'],
    ['画像・削除', '見たままの表示で確認する', ['Shift+W で、枠や持ち手を消して仕上がりに近い見た目にする', 'ボタンは選択モードの列の下の「表示」の行にある', 'もう一度押すと戻る', '動かしたあとは3秒だけ自動で枠を隠す'], 'Shift+W', '見た目 プレビュー 枠を消す 確認 きれいに 邪魔 ラベル 取っ手'],
    ['画面の幅（スマホ・PC）', '「PC・SP共通／PCだけ／SPだけ」の切り替え', ['調整の欄の上で選ぶ（いまの画面幅が最初から選ばれる）', '「SPだけ」にすると、スマホ幅にだけ効く', '切り替えたとき見えない幅なら、スマホ窓が自動で開く'], '', 'スマホだけ PCだけ SP PC 共通 レスポンシブ 画面幅 ブレークポイント 影響範囲'],
    ['画面の幅（スマホ・PC）', '端末表示：画面全体をスマホ・iPad の幅にする', ['パネル上の「端末」ボタン、または Shift+D', '幅（375・390・768 など）や高さを選ぶ・入力できる', '「画面に合わせる」で縮小して全体を見られる', 'もう一度押すと PC に戻る。PC と同じ操作で調整できる'], 'Shift+D', 'スマホ表示 モバイル iPad タブレット 検証ツール 幅を変える 実機 ディバイス デバイス'],
    ['画面の幅（スマホ・PC）', 'スマホ・iPad表示を横に並べる', ['パネル上のボタンで、スマホ・iPad の窓を PC の横に出す', 'PC、スマホ、iPad のどれをスクロールしても、同じ場所へ付いてくる（「スクロール連動」で入り切り）', '窓の中の要素をクリックすると、自動で「端末表示」に切り替わる'], '', '並べる 同時 比較 スクロール連動 窓 プレビュー スマホ iPad 横並び'],
    ['画面の幅（スマホ・PC）', '自動で切り替わるスライダーを調整する', ['スライダーの写真をクリックすると、そのスライドで止まる', '「◀ 前のスライド」「次のスライド ▶」で、ほかのスライドの同じ場所へ移る', '選択を外すと、また動き出す'], '', 'スライダー カルーセル スライド ファーストビュー FV 自動 切り替わる 消える 写真 止める 止まらない'],
    ['AIに頼む', 'AIに依頼する', ['パネル下の欄に、直したいことを書く', 'Enter を2回続けて押すと送れる（Shift+Enter は改行）', '動かした・大きさを変えたなど、保存していない調整も一緒に届く', '欄の下に「調整中：…」と、一緒に送る値が出る'], 'Enter 2回', '依頼 送る 指示 お願い 頼む チャット 質問 AI クロード 相談 聞く'],
    ['AIに頼む', '要素を指して依頼する', ['選択モードで要素をクリックすると、依頼の欄に【…】の印が入る', '「＋ 要素を指す」でも、選択モードを使わずに指せる', '続けて文章を書いて送る'], '', '指す 指定 ここを この要素 番号 ①'],
    ['AIに頼む', '参考画像を付けて依頼する', ['依頼の欄に ⌘V で貼り付ける、またはドラッグ＆ドロップ', '「画像を添付」ボタンでも選べる', '6枚まで・1枚10MBまで（png・jpg・gif・webp）'], '⌘V', '画像 添付 スクリーンショット 参考 イメージ ペースト 貼る'],
    ['AIに頼む', '依頼の状況を見る・続きを書く', ['「AIへの依頼」タブを開く', '状態（受付済み／修正中／順番待ち／確認待ち／完了）が見える', '依頼を開くと続きを書ける', '完了分をまとめて既読にするボタンで、新着の印を消せる'], '', '履歴 状況 ステータス 返信 完了 既読 進み具合 スレッド 新着 返事'],
    ['AIに頼む', 'ツールそのものへの要望・不具合を送る', ['「ツール改善」タブを開く', '「こうしてほしい」「ここが動かない」を書いて送る', 'サイトの依頼とは別に、パネル自体を直す依頼になる', '直ったあと「GitHub に送る」ボタンで公開できる'], '', '要望 不具合 バグ 改善 使いにくい 動かない おかしい GitHub push'],
    ['AIに頼む', '写しの直しを本家に取り込んでもらう', ['ツール改善タブの『本家に取り込み依頼を出す』を押す', '作業用のブランチで直したものだけ出せる（AI に『本家への依頼用のブランチを作って』と頼む）', '取り込むかどうかは本家の持ち主が決める'], '', 'プルリクエスト PR 本家 取り込み 依頼 フォーク 写し'],
    ['AIに頼む', '本家に届いた取り込み依頼を取り込んで反映する', ['本家を直接使っているパネルの『ツール改善』タブのいちばん上『本家の直しを反映する』を見る', '①依頼が届く → ②取り込む → ③パネルに反映、の今いる段に色が付く', '依頼の『中身を見る』で GitHub で確かめ、『取り込んで反映する』を押すと、本家に取り込んでこのサイトのパネルにも反映する', 'GitHub だけでマージしても、パネルは自動では新しくならない。戻って『パネルに反映する』を押す', 'ほかのサイトのパネルは、それぞれで押す'], '', 'プルリクエスト PR 取り込み 一覧 届いた 本家 マージ 反映 最新 更新'],
    ['AIに頼む', 'マージした直しをパネルに反映する', ['「ツール改善」タブのいちばん上の『本家の直しを反映する』（写しのパネルは『パネルの更新』）を見る', '『パネルに反映する』を押す（保存していない調整があるときは、先に保存する）', '手元の本体とこのサイトのパネルが新しくなる（サーバーが入れ替わるときは自動で起動し直す）', 'GitHub でマージして戻ってきたとき、『確認し直す』でも取り直せる'], '', '最新 更新 マージ 反映 アップデート 取り込み'],
    ['保存・戻す', '保存する', ['調整したあと、パネル下の保存ボタンを押す', '入力欄を触っていなければ Enter でも保存できる', '誰がいつ何を変えたかも記録される'], 'Enter／⌘S', '保存 セーブ 確定 書き込み 反映 しまう'],
    ['保存・戻す', '元に戻す・やり直す', ['⌘Z（Windows は Ctrl+Z）で、調整・選択・画像の差し替えを戻す', 'Shift+⌘Z（Ctrl+Shift+Z／Ctrl+Y）でやり直し', 'パネルの「元に戻す」ボタンでも戻せる'], '⌘Z／Shift+⌘Z', '戻す 元に戻す 取り消し アンドゥ undo やり直し リドゥ redo 失敗 間違えた'],
    ['保存・戻す', '保存しないで未保存の調整を AI に送る', ['調整したあと、依頼の欄に何か書く（空でもよい）', 'Enter を2回続けて押す', '保存しなくても、調整した値が依頼に付いて届く'], 'Enter 2回', '未保存 一緒に 値 位置を伝える 反映してほしい'],
    ['パネル', 'パネルを動かす・幅を変える・しまう', ['上の帯をドラッグすると好きな位置へ動かせる（ダブルクリックで元の位置）', '端をドラッグで幅（下の端で高さ）を変える。ダブルクリックで元の幅', '「⇆」で左右の端に移動、「—」でたたむ'], '', 'パネル 位置 大きさ 邪魔 小さく 移動 閉じる たたむ 隠す 表示'],
    ['パネル', '閉じるとき、未保存の調整があるとき', ['「保存して閉じる／保存せずに閉じる／キャンセル」から選ぶ', 'Esc でキャンセル、Enter で保存して閉じる'], '', '閉じる 終了 やめる 未保存 確認'],
    ['パネル', 'ショートカット一覧', ['V：選択モード　Q：範囲選択　T：テキストを置く', 'Esc：選択を外す　Delete：消す　←→↑↓：動かす（Shift で10倍）', 'Shift+D：端末表示　Shift+W：見たまま表示　Shift+H／V：反転', '⌘Z：戻す　Shift+⌘Z：やり直し　⌘G：グループ　⌘⇧A：選択を解除　⌘C：範囲選択の文字をコピー', 'Ctrl+[ ／ Ctrl+]：重なり順　？または F1：このヘルプ'], '? ／ F1', 'キー キーボード 一覧 ショートカット 早見表 操作 コマンド'],
  ];
  let helpOpen = false;
  // ひらがなで打っても漢字の言葉に当たるように（読み → 漢字）
  const HELP_YOMI = { もどす: ['戻'], もどる: ['戻'], しゃしん: ['写真'], がぞう: ['画像'], よはく: ['余白'], すきま: ['余白', 'すきま'], さくじょ: ['削除'], けす: ['消'], ほぞん: ['保存'], もじ: ['文字'], ぶんしょう: ['文章'], いろ: ['色'], おおきさ: ['大きさ', 'サイズ'], うごかす: ['動かす', '移動'], えらぶ: ['選'], かいてん: ['回転'], はんてん: ['反転'], はいけい: ['背景'], かげ: ['影'], せん: ['線'], ならべかえ: ['並べ'], いらい: ['依頼'], ようぼう: ['要望'], たんまつ: ['端末'], せいれつ: ['整列'], かさなり: ['重なり'], すまほ: ['スマホ'], ぐるーぷ: ['グループ'], ふぉんと: ['フォント'], たいとる: ['見出し'], みだし: ['見出し'], さしかえ: ['差し替え', '置き換え'], とりけし: ['取り消し', '戻'], きりぬき: ['トリミング', '切り抜き'], こうせい: ['構成'] };
  const helpGroups = q => helpNorm(q).split(/\s+/).filter(Boolean).map(t => [t, ...(HELP_YOMI[t] || []).map(helpNorm)]);
  // 検索用に、全角・半角、カタカナ・ひらがな、大文字・小文字をそろえる（1文字ずつ変えるので、文字の位置は変わらない）
  const helpNorm = str => Array.from(String(str)).map(c => { let n = c.normalize('NFKC'); if (n.length !== c.length) n = c; n = n.toLowerCase(); const k = n.charCodeAt(0); return (k >= 0x30A1 && k <= 0x30F6) ? String.fromCharCode(k - 0x60) : n; }).join('');
  function helpMark(text, terms) {
    const nt = helpNorm(text), spans = [];
    for (const t of terms) { for (let i = nt.indexOf(t); i >= 0; i = nt.indexOf(t, i + t.length)) spans.push([i, i + t.length]); }
    if (!spans.length) return [TOPDOC.createTextNode(text)];
    spans.sort((a, b) => a[0] - b[0]);
    const out = []; let pos = 0;
    for (const [a, b] of spans) { if (b <= pos) continue; const s0 = Math.max(a, pos); if (s0 > pos) out.push(TOPDOC.createTextNode(text.slice(pos, s0))); out.push(h('mark', {}, text.slice(s0, b))); pos = b; }
    if (pos < text.length) out.push(TOPDOC.createTextNode(text.slice(pos)));
    return out;
  }
  function renderHelp() {
    const box = $('.helpbody'); if (!box) return;
    const q = $('.helpq').value;
    const groups = helpGroups(q), terms = groups.flat();
    box.innerHTML = '';
    const hit = HELP.filter(e => { const hay = helpNorm([e[1], e[2].join(' '), e[3], e[4], e[0]].join(' ')); return groups.every(g => g.some(t => hay.includes(t))); });
    $('.helpcount').textContent = terms.length ? `${hit.length}件` : `全${HELP.length}件`;
    if (!hit.length) { box.append(h('p', { class: 'helpnone' }, '見つかりませんでした。別の言葉（例：余白・戻す・写真）で試すか、見つからないときは「AIへの依頼」で聞いてください。')); return; }
    let cat = '';
    for (const e of hit) {
      if (!terms.length && e[0] !== cat) { cat = e[0]; box.append(h('div', { class: 'helpcat' }, cat)); }
      const card = h('div', { class: 'helpitem' });
      const title = h('div', { class: 'helptitle' }); title.append(...helpMark(e[1], terms));
      if (e[3]) title.append(h('kbd', {}, e[3]));
      card.append(title);
      const ol = h('ol', {}); for (const st of e[2]) { const li = h('li', {}); li.append(...helpMark(st, terms)); ol.append(li); }
      card.append(ol);
      box.append(card);
    }
  }
  function setHelp(on) {
    helpOpen = on; const p = $('.help'); if (!p) return;
    p.style.top = ($('.panel > header').offsetHeight || 34) + 'px'; p.hidden = !on; $('.helpbtn').classList.toggle('on', on);
    if (on) { $('.helpq').value = ''; renderHelp(); setTimeout(() => $('.helpq').focus(), 0); }
    else { try { $('.helpq').blur(); window.focus(); } catch {} }
  }
  // Enter 2回（0.6秒以内・間に他のキーなし）で AI に送る。1回目はヒントを出すだけ
  let enterAt = 0;
  const enterTwice = () => { const now = Date.now(), twice = now - enterAt < 600; enterAt = twice ? 0 : now; if (!twice) setStatus('もう一度 Enter で AI に送信', 'ok'); return twice; };
  const enterReset = e => { if (e.key !== 'Enter' && !/^(Shift|Control|Alt|Meta)$/.test(e.key)) enterAt = 0; };
  let askNoteRaf = 0;
  function updateAskNote() {
    if (askNoteRaf) return;
    askNoteRaf = requestAnimationFrame(() => {
      askNoteRaf = 0;
      const box = $('.asknote'); if (!box) return;
      let t = '';
      try { const tg = askTarget(); t = tg && !tg.kind ? unsavedNote(tg.selector) : ''; } catch {}
      t = t.replace(/^\s*（パネルで調整中・未保存：/, '').replace(/。画面幅.*$/s, '').trim();
      box.style.display = t ? '' : 'none';
      box.textContent = t ? '調整中：' + t : '';
    });
  }
  function applyLive() {
    updateAskNote();
    if (!liveStyle) { liveStyle = document.createElement('style'); liveStyle.id = '__dt-live'; }
    if (!liveStyle.isConnected) document.body.append(liveStyle);
    const changed = Object.entries(tokenValues).filter(([n, v]) => pageTokens[n] !== v);
    const tokenCss = changed.length ? `:root{${changed.map(([n, v]) => `${n}:${v}`).join(';')}}\n` : '';
    liveStyle.textContent = liveUrls(tokenCss + rulesCss(handed) + '\n' + rulesCss());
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
    pvSchedule();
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
  // 入力欄（AI への指示など）で Esc を2回続けて押すと、入力欄から抜ける（ショートカットのキーがまた効くように）。変換中の Esc は数えない
  let escAt = 0;
  shadow.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229) return;
    const a = shadow.activeElement;
    if (!a || !a.isContentEditable) { escAt = 0; return; }   // 数字・スライダー・選択・指示欄の Esc は、下の document のキー処理が受け持つ
    const now = Date.now();
    if (now - escAt < 1000) { e.preventDefault(); e.stopPropagation(); escAt = 0; a.blur(); try { window.focus(); } catch {} setStatus('入力欄から抜けました。キーのショートカットが使えます。', 'ok'); }
    else escAt = now;
  }, true);
  shadow.innerHTML = `<style>${PANEL_CSS()}</style>
    <div class="dev" hidden>
      <div class="devbar">
        <b>端末表示</b><span class="devpre"></span>
        <span class="devsize"><input class="devw" type="number" min="200" max="3000" title="画面の幅（px）"> × <input class="devh" type="number" min="200" max="4000" title="画面の高さ（px）"></span>
        <label class="devfitlab" title="画面に収まらないときは、縮小して全体を見せる"><input class="devfit" type="checkbox"> 画面に合わせる</label>
        <span class="devinfo"></span>
        <button class="devexit" title="PC 表示に戻る（Shift+D）">PC に戻る</button>
      </div>
      <div class="devarea"><div class="devwrap"><div class="devbox"></div></div></div>
    </div>
    <button class="fab" title="調整パネルの表示／非表示">調整</button>
    <div class="layers"><div class="lhead"><b>階層</b><span class="lhint">クリックで選ぶ</span><button class="icon lclose" title="しまう">×</button></div><div class="ltree"></div></div>
    <div class="cmodal" hidden><div class="cbox" role="dialog" aria-modal="true">
      <p>保存していない調整があります。閉じる前にどうしますか？</p>
      <div class="cbtns"><button class="btn cprimary csave">保存して閉じる</button><button class="btn cdiscard">保存せずに閉じる</button><button class="btn ccancel">キャンセル</button></div>
    </div></div>
    <div class="pv" hidden>
      <div class="pvh">
        <div class="pvrow"><b>スマホ・iPad表示</b><span class="pvshow"></span><label class="pvsynclab" title="PC の画面とスマホ・iPad の窓のどちらをスクロールしても、ほかも同じセクションの同じ位置へ動く"><input type="checkbox" class="pvsync">スクロール連動</label><span class="pvscale"></span><button class="icon pvx" title="しまう">×</button></div>
      </div>
      <div class="pvbody"><div class="pvdevs"></div></div>
      <div class="pvgrip" title="ドラッグで窓の高さ（縦）と、右側の画面の幅（横）を変える"></div><div class="pvdim"></div>
    </div>
    <div class="panel">
      <header title="ドラッグでパネルを動かせます（ダブルクリックで元の位置）">
        <b>Design Tuner</b>
        <span class="width"></span>
        <button class="icon lyr" title="階層パネルを出す／しまう（ページの要素を入れ子の一覧で見る）">階層</button>
        <button class="icon devbtn" title="Chrome の検証ツールのように、画面全体をスマホ・iPad の幅に切り替えて調整する（Shift+D。もう一度押すと PC に戻る）">端末</button>
        <button class="icon pvbtn" title="スマホ幅の画面を横に並べて、調整を同時に確認する（もう一度押すとしまう）"><svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="4.5" y="1.5" width="7" height="13" rx="1.5"/><path d="M7 12.5h2"/></svg> スマホ・iPad</button>
        <button class="icon helpbtn" title="使い方を調べる（？ キー／F1）。言葉で検索できます">？</button>
        <button class="icon side" title="パネルを左右の端に移動（ドラッグで動かした位置も戻す）">⇆</button>
        <button class="icon min" title="たたむ">—</button>
      </header>
      <div class="help" hidden>
        <div class="helphead"><input class="helpq" type="text" placeholder="わからない操作を検索（例：余白・戻す・写真・スマホ）" spellcheck="false"><span class="helpcount"></span><button class="icon helpx" title="閉じる（Esc）">×</button></div>
        <div class="helpbody"></div>
      </div>
      <div class="rs" data-e="l" title=""ドラッグで幅を変える（ダブルクリックで元の幅）"></div><div class="rs" data-e="r" title="ドラッグで幅を変える（ダブルクリックで元の幅）"></div>
      <div class="rs" data-e="b" title="ドラッグで高さを変える"></div><div class="rs" data-e="bl"></div><div class="rs" data-e="br"></div>
      <nav>
        <button data-tab="tokens">全体</button>
        <button data-tab="element">要素</button>
        <button data-tab="group">グループ</button>
        <button data-tab="requests">AIへの依頼</button>
        <button data-tab="tool" title="design-tuner（このパネル）自体への要望・不具合を送る">ツール改善</button>
      </nav>
      <div class="toolbar"></div>
      <main></main>
      <footer>
        <div class="ask">
          <div class="askhead"><div class="askto"></div><button class="askpin" title="ページ上の要素をクリックすると、① ② と番号を付けて文章に入れます（何個でも）">＋ 要素を指す</button></div>
          <div class="askrefs"></div>
          <textarea class="asktext" rows="7" placeholder="AI に指示（Enterを2回で送る／Shift+Enterで改行）"></textarea>
          <div class="asknote" style="display:none"></div>
          <div class="askrow"><span class="aistate"></span><button class="asksend" title="AI に送る">AI に送る</button></div>
        </div>
        <input class="author" placeholder="お名前（保存の記録用）">
        <div class="row">
          <button class="undo" title="元に戻す（Ctrl+Z）">↶ 元に戻す</button>
          <button class="save primary">保存</button>
        </div>
        <div class="savehint">Enter で保存／⌘Enter で AI に送る</div>
        <div class="status"></div>
      </footer>
    </div>`;
  // 選んだ要素の枠・つまみ・ガイドなど「ページの上に重ねるもの」は別の入れ物にして、調整している画面（PC のページ／端末表示の iframe）の中に置く。座標がそのまま合う
  const ovlHost = document.createElement('div');
  ovlHost.id = '__dt-ovl';
  ovlHost.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
  const ovl = ovlHost.attachShadow({ mode: 'open' });
  ovl.innerHTML = `<style>${PANEL_CSS()}</style>
    <div class="gboxes"></div>
    <div class="rboxes"></div>
    <div class="rangebox"></div>
    <div class="mboxes"></div>
    <div class="box hover"></div><div class="box lhover"><span class="tag"></span></div>
    <div class="sel-margin"></div><div class="sel-padding"></div><div class="box sel"><span class="tag"></span></div>
    <div class="bands"></div>
    <div class="rh"><b data-h="t"></b><b data-h="r"></b><b data-h="b"></b><b data-h="l"></b><i data-h="tl"></i><i data-h="tr"></i><i data-h="br"></i><i data-h="bl"></i><s class="rot" data-h="rot" title="ドラッグで回転（Shift で15°ずつ・ダブルクリックで0°に戻す）"></s><span class="rhsize"></span></div>
    <div class="dphs"></div><div class="box drop"><span class="tag"></span></div>
    <div class="guide gv"></div><div class="guide gh"></div><div class="guide insbar"></div>
    <div class="editlabel"></div>`;
  hostEl.contains = n => n === hostEl || n === ovlHost || Node.prototype.contains.call(hostEl, n);   // 重ねる枠の入れ物も「このツールの一部」として扱う
  window.__dtOvl = () => ovl;   // 動作確認用（重ねる枠の入れ物）

  function PANEL_CSS() {
    return `
    :host{all:initial}
    .panel,.fab,.box,.gboxes,.sel-margin,.sel-padding{-webkit-user-modify:read-only}
    *{box-sizing:border-box;font-family:"Hiragino Sans","Yu Gothic UI","Meiryo",system-ui,sans-serif}
    .panel{position:fixed;top:10px;bottom:68px;width:340px;background:#fff;color:#1f2328;border:1px solid #d0d7de;border-radius:12px;
      box-shadow:0 10px 30px rgba(0,0,0,.18);display:flex;flex-direction:column;pointer-events:auto;font-size:12px;overflow:hidden}
    .panel.right{right:10px}.panel.left{left:10px}
    .fab{position:fixed;bottom:16px;right:16px;pointer-events:auto;background:#1f6feb;color:#fff;border:0;border-radius:999px;
      padding:10px 16px;font-size:13px;font-weight:700;box-shadow:0 6px 18px rgba(0,0,0,.25);cursor:pointer;display:none}
    .fab.open{background:#fff;color:#1f6feb;box-shadow:0 0 0 2px #1f6feb inset,0 6px 18px rgba(0,0,0,.25)}
    header{display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding:10px 10px;border-bottom:1px solid #eaeef2;background:#f6f8fa;cursor:move;user-select:none;touch-action:none}
    header .icon{cursor:pointer}
    .dev{position:fixed;inset:0;background:#d5dae0;pointer-events:auto;display:flex;flex-direction:column}
    .dev[hidden]{display:none}
    .devbar{flex:none;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px;background:#f6f8fa;border-bottom:1px solid #d0d7de;font-size:12px;color:#1f2328}
    .devbar b{font-size:13px}
    .devpre{display:flex;gap:4px;flex-wrap:wrap}
    .devpre button{border:1px solid #d0d7de;background:#fff;border-radius:6px;padding:2px 7px;font-size:11px;cursor:pointer;color:#1f2328}.devpre button.on{background:#1f6feb;border-color:#1f6feb;color:#fff}
    .devsize input{width:60px;border:1px solid #d0d7de;border-radius:6px;padding:2px 4px;font-size:12px}
    .devfitlab{display:flex;align-items:center;gap:3px;cursor:pointer;font-size:11px}.devfitlab input{margin:0}
    .devinfo{color:#57606a;font-size:11px;flex:1;white-space:nowrap}
    .devexit{border:1px solid #1f6feb;background:#fff;color:#1f6feb;border-radius:6px;padding:3px 10px;font-size:12px;font-weight:700;cursor:pointer}
    .devarea{position:absolute;left:0;right:0;top:44px;bottom:0;overflow:auto;padding:12px;display:flex;justify-content:center;align-items:flex-start}
    .devwrap{flex:none;position:relative;box-shadow:0 6px 24px rgba(0,0,0,.25);background:#fff}
    .devbox{position:absolute;left:0;top:0;transform-origin:0 0}
    .devbox iframe{display:block;border:0;background:#fff;width:100%;height:100%}
    header .icon.devbtn{font-size:11px;border:1px solid #d0d7de;padding:1px 6px;white-space:nowrap}header .icon.devbtn.on{background:#1f6feb;color:#fff;border-color:#1f6feb}
    header .icon.pvbtn{font-size:11px;border:1px solid #d0d7de;padding:1px 6px;white-space:nowrap}header .icon.pvbtn.on{background:#1f6feb;color:#fff;border-color:#1f6feb}
    .cmodal{position:fixed;inset:0;background:rgba(31,35,40,.45);display:flex;align-items:center;justify-content:center;pointer-events:auto;z-index:10}
    .cmodal[hidden]{display:none}
    .cbox{background:#fff;color:#1f2328;border-radius:12px;padding:18px 20px;width:min(360px,90vw);box-shadow:0 12px 40px rgba(0,0,0,.3);font-size:13px}
    .cbox p{margin:0 0 14px;line-height:1.6;font-weight:700}
    .cbtns{display:flex;flex-direction:column;gap:8px}
    .cbtns .btn{width:100%;padding:8px;font-size:13px}
    .cbtns .cprimary{background:#1f6feb;color:#fff;border-color:#1f6feb}
    .editlabel{position:fixed;display:none;pointer-events:none;background:#2f9e44;color:#fff;font-size:11px;padding:3px 8px;border-radius:6px;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.25);z-index:3}
    .pv{position:fixed;display:flex;flex-direction:column;background:#fff;color:#1f2328;border:1px solid #d0d7de;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.25);pointer-events:auto;overflow:hidden;font-size:12px;z-index:2}
    .pv[hidden]{display:none}
    .pvh{background:#f6f8fa;border-bottom:1px solid #eaeef2;padding:6px 8px;cursor:move;user-select:none;display:flex;flex-direction:column;gap:5px}
    .pvrow{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
    .pvmode{background:#e7f0ff;color:#1f6feb;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:700;white-space:nowrap}.pvmode.pc{background:#e8f5ec;color:#1a7f37}
    .pvscale{color:#8c959f;font-size:11px;flex:1;white-space:nowrap}
    .pvshow{display:flex;gap:0}.pvshow button{border:1px solid #d0d7de;background:#fff;padding:2px 8px;font-size:11px;cursor:pointer;color:#1f2328}.pvshow button:first-child{border-radius:6px 0 0 6px}.pvshow button:last-child{border-radius:0 6px 6px 0}.pvshow button+button{border-left:0}.pvshow button.on{background:#1f6feb;color:#fff;border-color:#1f6feb}
    .pvsynclab{font-size:11px;display:flex;align-items:center;gap:3px;cursor:pointer;white-space:nowrap}.pvsynclab input{margin:0}
    .pvpresets{display:flex;gap:4px;flex-wrap:wrap}
    .pvpresets button{border:1px solid #d0d7de;background:#fff;border-radius:6px;padding:2px 6px;font-size:11px;cursor:pointer;color:#1f2328}.pvpresets button.on{background:#1f6feb;color:#fff;border-color:#1f6feb}
    .pvw{width:58px;border:1px solid #d0d7de;border-radius:6px;padding:2px 4px;font-size:12px}
    .pvbody{flex:1;min-height:0;background:#dfe3e8;overflow:hidden;position:relative}
    .pvdevs{display:flex;gap:10px;align-items:flex-start;justify-content:center;height:100%}
    .pvdev{display:flex;flex-direction:column;height:100%;flex:none}
    .pvdh{background:#f6f8fa;border-bottom:1px solid #eaeef2;padding:4px 6px;display:flex;flex-direction:column;gap:4px;font-size:11px}
    .pvdh .pvrow{gap:4px}.pvdh b{font-size:11px}
    .pvclip{position:relative;flex:1;min-height:0;overflow:hidden}
    .pvstage{position:absolute;left:50%;top:0;transform-origin:top left;background:#fff}
    .pvframe{display:block;border:0;background:#fff;width:100%;height:100%}
    .pvgrip{position:absolute;right:0;bottom:0;width:18px;height:18px;cursor:nwse-resize;background:linear-gradient(135deg,transparent 50%,#8c959f 50%,#8c959f 58%,transparent 58%,transparent 72%,#8c959f 72%,#8c959f 80%,transparent 80%)}
    .pvdim{position:absolute;right:22px;bottom:6px;background:rgba(31,35,40,.85);color:#fff;border-radius:6px;padding:2px 8px;font-size:11px;display:none;pointer-events:none}
    .pv.drag .pvframe{pointer-events:none}
    header .icon.lyr{white-space:nowrap;font-size:11px;border:1px solid #d0d7de;padding:1px 6px}header .icon.lyr.on{background:#1f6feb;color:#fff;border-color:#1f6feb}
    .layers{position:fixed;top:10px;bottom:68px;width:250px;background:#fff;color:#1f2328;border:1px solid #d0d7de;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.18);
      display:none;flex-direction:column;pointer-events:auto;font-size:12px;overflow:hidden}
    .lhead{display:flex;align-items:center;gap:8px;padding:9px 10px;border-bottom:1px solid #eaeef2;background:#f6f8fa}.lhead b{font-size:13px}
    .lhint{color:#8c959f;font-size:10px;margin-right:auto}
    .ltree{overflow:auto;flex:1;padding:4px 0}
    .lrow{display:flex;align-items:center;gap:2px;height:24px;padding-right:8px;cursor:pointer;white-space:nowrap;border-left:3px solid transparent}
    .lrow.sel{background:#ddeafd;border-left-color:#1f6feb;font-weight:700}
    .lrow:hover{background:#ffe3c7;border-left-color:#e8590c}   /* ページ側の枠（.lhover）と同じ色 */
    .lrow.anc>.lname{color:#1f6feb}
    .lrow.ref{box-shadow:inset 0 0 0 1px #c9b6f5}
    .ltog{width:22px;flex:none;align-self:stretch;display:flex;align-items:center;justify-content:center;border-radius:5px;color:#57606a}
    .ltog.has::before{content:'';border-style:solid;border-width:5px 0 5px 8px;border-color:transparent transparent transparent currentColor}   /* 開閉の矢印。文字の ▸▾ は小さく見えるので図形で描く */
    .ltog.has.open::before{border-width:8px 5px 0;border-color:currentColor transparent transparent}
    .ltog.has:hover{background:rgba(31,35,40,.12);color:#1f2328}
    .lname{overflow:hidden;text-overflow:ellipsis;min-width:0}
    .lname small{color:#8c959f;font-weight:400;margin-left:4px}
    .lrow.dim{opacity:.45}
    .rs{position:absolute;z-index:5;touch-action:none}
    .rs[data-e=l]{left:0;top:0;bottom:0;width:6px;cursor:ew-resize}.rs[data-e=r]{right:0;top:0;bottom:0;width:6px;cursor:ew-resize}
    .rs[data-e=b]{left:0;right:0;bottom:0;height:6px;cursor:ns-resize}
    .rs[data-e=bl]{left:0;bottom:0;width:14px;height:14px;cursor:nesw-resize}.rs[data-e=br]{right:0;bottom:0;width:14px;height:14px;cursor:nwse-resize}
    .rs:hover,.panel.resizing .rs.on{background:rgba(31,111,235,.18)}
    .panel.docked.right .rs:not([data-e=l]),.panel.docked.left .rs:not([data-e=r]){display:none}
    .panel.resizing{user-select:none}
    .panel.dragging{opacity:.92;box-shadow:0 16px 40px rgba(0,0,0,.28)}
    header b{font-size:13px}.width{margin-left:auto;color:#57606a;font-size:11px}
    .icon{border:0;background:transparent;cursor:pointer;font-size:14px;padding:2px 6px;border-radius:6px;color:#57606a}
    .icon:hover{background:#eaeef2}
    .panel{min-width:0;overflow-wrap:anywhere}
    nav{display:flex;border-bottom:1px solid #eaeef2;overflow:hidden}
    nav button{flex:1 1 auto;min-width:0;white-space:nowrap;border:0;background:#fff;padding:9px 4px;cursor:pointer;font-size:12px;color:#57606a;border-bottom:2px solid transparent}
    nav button.on{color:#1f6feb;border-bottom-color:#1f6feb;font-weight:700}
    main{flex:1;overflow-y:auto;overflow-x:hidden;min-width:0;padding:10px 12px}
    footer{border-top:1px solid #eaeef2;padding:10px 12px;background:#f6f8fa;display:flex;flex-direction:column;gap:6px}
    footer .row{display:flex;gap:6px}
    .ask{display:flex;flex-direction:column;gap:3px;padding-bottom:6px;border-bottom:1px dashed #d0d7de}
    .askto{font-size:10px;color:#57606a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .askto b{color:#1f2328}
    .askrow{display:flex;gap:6px;align-items:center;justify-content:space-between}
    .askhead{display:flex;align-items:center;gap:6px}.askhead .askto{flex:1;min-width:0}
    footer .askpin{padding:2px 8px;font-size:11px;border-color:#c8b6ff;color:#8250df;white-space:nowrap}
    footer .askpin.on{background:#8250df;border-color:#8250df;color:#fff}
    .askrefs{display:flex;flex-wrap:wrap;gap:4px}
    .chip{display:inline-flex;align-items:center;gap:3px;background:#f3f0ff;border:1px solid #d8ccff;color:#5a32a3;border-radius:999px;padding:1px 4px 1px 8px;font-size:11px;max-width:100%}
    .chip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    footer .chip button{border:0;background:transparent;padding:0 3px;color:#8250df;font-size:12px}
    .rboxes{position:fixed;inset:0;pointer-events:none}
    .rangebox{position:fixed;display:none;pointer-events:none;border:1.5px dashed #1f6feb;background:rgba(31,111,235,.08)}
    .mboxes{position:fixed;inset:0;pointer-events:none}
    .mbox{position:fixed;outline:2px solid #1f6feb;background:rgba(31,111,235,.06)}
    .mbox.mkey{outline:3px solid #e5484d;background:rgba(229,72,77,.08)}.mbox.mkey b{position:absolute;right:-3px;bottom:-20px;background:#e5484d;color:#fff;font:700 11px/18px sans-serif;padding:0 6px;border-radius:0 0 4px 4px}
    .alignbtns{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin:4px 0}.alignbtns .btn{padding:4px 2px;font-size:11px}
    .mbox span{position:absolute;left:-2px;top:-20px;background:#1f6feb;color:#fff;font:700 11px/18px "Hiragino Sans","Yu Gothic UI",sans-serif;padding:0 6px;border-radius:4px 4px 0 0;white-space:nowrap}
    .tool .inspect+.inspect{margin-left:-2px}
    .inspect:disabled{opacity:.4;cursor:default}
    .rbox{position:fixed;outline:2px solid #8250df;background:rgba(130,80,223,.08);border-radius:2px}
    .rbox span{position:absolute;left:-2px;top:-20px;background:#8250df;color:#fff;font:700 11px/18px "Hiragino Sans","Yu Gothic UI",sans-serif;padding:0 6px;border-radius:4px 4px 0 0;white-space:nowrap}
    .attstrip{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0}.attstrip:empty{display:none}
    .att{position:relative;width:46px;height:46px}.att img{width:46px;height:46px;object-fit:cover;border-radius:5px;border:1px solid #d0d7de;display:block}
    .att button{position:absolute;top:-6px;right:-6px;width:16px;height:16px;padding:0;border-radius:50%;border:1px solid #57606a;background:#fff;color:#24292f;font-size:11px;line-height:1;cursor:pointer}
    .bimgs{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}.bimgs img{width:56px;height:56px;object-fit:cover;border-radius:5px;border:1px solid #d0d7de;cursor:zoom-in;display:block}
    textarea.attover{outline:2px dashed #8250df}
    header .icon.helpbtn{font-weight:700;border:1px solid #1f6feb;border-radius:50%;width:20px;height:20px;padding:0;line-height:18px;font-size:12px;background:#1f6feb;color:#fff}header .icon.helpbtn:hover{background:#1a5fd0;border-color:#1a5fd0;color:#fff}header .icon.helpbtn.on{background:#0b3d91;color:#fff;border-color:#0b3d91}
    .help{position:absolute;left:0;right:0;top:34px;bottom:0;background:#fff;z-index:60;display:flex;flex-direction:column}.help[hidden]{display:none}
    .helphead{display:flex;align-items:center;gap:6px;padding:8px;border-bottom:1px solid #d0d7de}.helpq{flex:1;min-width:0;font-size:13px;padding:6px 8px;border:1px solid #1f6feb;border-radius:6px}.helpcount{font-size:11px;color:#57606a;white-space:nowrap}
    .helpbody{flex:1;overflow:auto;padding:6px 10px 14px}.helpcat{font-size:11px;font-weight:700;color:#57606a;margin:12px 0 4px;border-bottom:1px solid #eaeef2}
    .helpitem{margin:8px 0;padding:8px 10px;border:1px solid #eaeef2;border-radius:8px;background:#fafbfc}.helptitle{font-weight:700;font-size:13px;margin-bottom:4px}.helptitle kbd{margin-left:8px;font-size:11px;font-weight:400;background:#fff;border:1px solid #d0d7de;border-bottom-width:2px;border-radius:4px;padding:0 5px;white-space:nowrap}
    .helpitem ol{margin:0;padding-left:18px;font-size:12px;line-height:1.55}.helpitem mark{background:#fff3a3;color:inherit;border-radius:2px}.helpnone{font-size:12.5px;line-height:1.7;color:#57606a;padding:14px 4px}
    .asknote{font-size:11.5px;line-height:1.45;color:#1f6feb;background:#eef4ff;border-radius:6px;padding:4px 7px;margin:4px 0 0;max-height:4.4em;overflow:auto;word-break:break-all}
    .asktext{width:100%;height:calc(7 * 1.45em + 10px);resize:vertical;line-height:1.45}
    .aistate{font-size:10px;color:#8250df;font-weight:700}
    .notice{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
    .savehint{font-size:10px;color:#8c959f;margin-top:-2px}
    footer .asksend{background:#8250df;border-color:#8250df;color:#fff;font-weight:700}
    footer .asksend:hover{background:#6f42c1}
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
    .ctl .znum{flex:none;width:38px;text-align:right;font-size:11px;color:#57606a}.btnrow{display:flex;margin:2px 0}.btnrow .btn{flex:1}
    .flip{display:flex;gap:6px;margin:8px 0}.flip .btn{flex:1}.flip .btn.on{background:#1f6feb;color:#fff;border-color:#1f6feb}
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
    .boxctl input.lk{outline:2px solid #8250df;outline-offset:0;background:#f3f0ff}
    .boxctl .cap{cursor:pointer;user-select:none}
    .seg{display:flex;border:1px solid #d0d7de;border-radius:6px;overflow:hidden}
    .seg button{flex:1;border:0;background:#fff;padding:5px 4px;cursor:pointer;font-size:11px;color:#57606a}
    .seg button+button{border-left:1px solid #d0d7de}
    .seg button.on{background:#1f6feb;color:#fff}
    .info{background:#f6f8fa;border:1px solid #eaeef2;border-radius:8px;padding:8px;margin-bottom:8px;line-height:1.5}
    .info code{font-family:Consolas,monospace;font-size:11px;word-break:break-all;color:#0550ae}
    .hint{color:#57606a;line-height:1.6;margin:4px 0}
    .warn{color:#9a6700;background:#fff8c5;border:1px solid #eedc82;border-radius:6px;padding:6px 8px;line-height:1.5;margin:6px 0}
    .pick{width:100%;margin-bottom:8px}
    .toolbar{padding:8px 12px 0;border-bottom:1px solid #f0f2f4}
    .toolbar .tool{margin:0 0 8px}
    .inspect kbd{font:10px Consolas,monospace;border:1px solid currentColor;border-radius:4px;padding:0 4px;opacity:.7;margin-left:2px}
    .gboxes{position:fixed;inset:0;pointer-events:none}
    .gbox{position:fixed;outline:2px solid var(--gc);background:color-mix(in srgb,var(--gc) 16%,transparent);border-radius:2px}
    .gbox span{position:absolute;left:-2px;top:-20px;background:var(--gc);color:#fff;font:700 11px/18px "Hiragino Sans","Yu Gothic UI",sans-serif;padding:0 6px;border-radius:4px 4px 0 0;white-space:nowrap}
    .gadd{display:flex;gap:6px;margin-bottom:10px}.gadd input{flex:1}
    .gcard{display:flex;align-items:center;gap:6px;border:1px solid #eaeef2;border-radius:8px;padding:6px 8px;margin-bottom:6px}
    .gcard.on{border-color:var(--gc);box-shadow:0 0 0 1px var(--gc) inset;background:color-mix(in srgb,var(--gc) 7%,#fff)}
    .gdot{display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--gc);flex:none}
    .gtitle{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .gcount{color:#8c959f;font-size:10px;white-space:nowrap}
    .gdel{border:0;background:transparent;color:#8c959f;cursor:pointer;font-size:14px;padding:0 4px}.gdel:hover{color:#cf222e}
    .gedit{border:2px solid var(--gc);border-radius:10px;padding:8px;margin:10px 0;background:color-mix(in srgb,var(--gc) 6%,#fff)}
    .ghead{display:flex;align-items:center;gap:6px;margin-bottom:6px}
    .gpick{width:100%}.gpick.on{background:var(--gc)!important;border-color:var(--gc)!important;color:#fff!important}
    .gseg button{display:inline-flex;align-items:center;justify-content:center;gap:5px}
    .gseg button.on{background:var(--gc)!important;color:#fff}
    .gseg button.on .gdot{background:#fff}
    .gaddsel{width:100%;color:#57606a}
    .gnote{color:var(--gc);font-weight:700;display:flex;align-items:center;gap:4px}
    .gmem{display:flex;align-items:center;gap:6px;padding:3px 0;border-top:1px dashed #eaeef2}
    .gmem .mname{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .info .place{color:#57606a;font-size:11px}
    .palette{display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:6px;padding:4px 0 8px}
    .psw{display:flex;align-items:center;gap:4px;border:1px solid #d0d7de;border-radius:6px;padding:3px;cursor:pointer;background:#fff;font-size:10px;color:#57606a}.psw:hover{border-color:#1f6feb}
    .psw input[type=color]{width:22px;height:22px;padding:0;border:0;background:none;flex:none}.psw .phex{flex:1;font-family:ui-monospace,monospace;font-size:10px}.psw b{font-weight:400;color:#8c959f}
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
    .tool{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin:2px 0 10px}
    .movebtn{width:100%;display:flex;align-items:center;justify-content:center;gap:8px;border:1px solid #d0d7de;background:#fff;border-radius:8px;padding:9px 10px;margin:0 0 10px;cursor:pointer;font-size:13px;font-weight:700;color:#1f2328}
    .movebtn:hover{background:#f3f4f6}
    .movebtn .mvico{font-size:16px;line-height:1;color:#57606a}
    .movebtn.on{background:#1f6feb;border-color:#1f6feb;color:#fff}.movebtn.on .mvico{color:#fff}
    .inspect{white-space:nowrap;flex:none;display:inline-flex;align-items:center;gap:6px;border:1px solid #d0d7de;background:#fff;border-radius:6px;padding:5px 10px;cursor:pointer;font-size:12px;color:#1f2328}
    .inspect:hover{background:#f3f4f6}
    .inspect .ico{display:inline-flex;color:#57606a}
    .inspect.on{background:#e8f0fe;border-color:#1f6feb;color:#1f6feb;font-weight:700}
    .inspect.on .ico{color:#1f6feb}
    .toolbtns{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;width:100%}
    .asisrow{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;width:100%;border-top:1px dashed #d0d7de;margin-top:4px;padding-top:6px}
    .asislbl{font-size:11px;color:#57606a;flex:none}
    .asisbtn{display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;padding:2px 4px;cursor:pointer;font-size:12px;color:#1f2328;white-space:nowrap;max-width:100%}
    .asisbtn kbd{font:10px Consolas,monospace;border:1px solid currentColor;border-radius:4px;padding:0 4px;opacity:.7}
    .asistrack{position:relative;flex:none;width:28px;height:16px;border-radius:8px;background:#afb8c1;transition:background .15s}
    .asistrack i{position:absolute;left:2px;top:2px;width:12px;height:12px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.3);transition:left .15s}
    .asisbtn.on .asistrack{background:#1f6feb}.asisbtn.on .asistrack i{left:14px}
    .asisbtn.on{font-weight:700;color:#1f6feb}
    .asishelp{flex:none;width:16px;height:16px;padding:0;border:1px solid #8c959f;border-radius:50%;background:#fff;color:#57606a;font-size:11px;font-weight:700;line-height:1;font-family:inherit;display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
    .asishelp:hover,.asishelp.on{border-color:#1f6feb;color:#1f6feb}
    .asistip{display:none;flex:0 0 100%;box-sizing:border-box;width:100%;max-width:100%;background:#fff;border:1px solid #d0d7de;border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,.12);font-size:12px;color:#1f2328;line-height:1.6;padding:8px 10px;white-space:normal;overflow-wrap:anywhere}
    .asistip.show{display:block}
    .toolhint{color:#8c959f;font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
    .nav2{display:flex;gap:6px;margin-bottom:6px}.nav2 .btn{flex:1;white-space:nowrap}
    .ename{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;height:18px}
    .info .selcode{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:15px;height:30px}
    .info .gnote.selcode{display:flex;align-items:flex-start}
    .pick.on{background:#1f6feb;color:#fff;border-color:#1f6feb}
    .opts{display:flex;flex-direction:column;gap:6px;margin-bottom:6px}
    textarea{width:100%;min-height:64px;resize:vertical}
    .repobox{border:1px solid #d0d7de;border-radius:8px;padding:8px;margin-bottom:10px;background:#f6f8fa}
    .req{border:1px solid #eaeef2;border-radius:8px;padding:8px;margin-bottom:6px;line-height:1.5}
    .req .meta{color:#8c959f;font-size:10px}

    .badge{display:inline-block;font-size:10px;border-radius:999px;padding:0 6px;background:#ddf4ff;color:#0969da;margin-right:4px}
    .req.done .badge{background:#dafbe1;color:#1a7f37}
    .req.clickable{cursor:pointer}.req.clickable:hover{border-color:#8250df;background:#fbf8ff}
    .tabcount{display:inline-block;margin-left:3px;min-width:14px;padding:0 4px;border-radius:999px;background:#cf222e;color:#fff;font-size:10px;line-height:14px;text-align:center}
    .badge.st-open{background:#eaeef2;color:#57606a}
    .badge.st-doing{background:#ddf4ff;color:#0969da}
    .badge.st-question{background:#fff8c5;color:#9a6700}
    .badge.st-done{background:#dafbe1;color:#1a7f37}
    .newdot{display:inline-block;font-size:10px;border-radius:999px;padding:0 6px;background:#cf222e;color:#fff;margin-right:4px}
    .tabdot{display:inline-block;width:7px;height:7px;border-radius:50%;background:#cf222e;margin-left:4px;vertical-align:middle}
    .thead{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:8px 0}
    .btn.small{padding:2px 8px;font-size:11px}
    .thread{display:flex;flex-direction:column;gap:8px;margin:6px 0 10px}
    .bub{max-width:88%;border-radius:10px;padding:6px 9px;line-height:1.55;white-space:pre-wrap;word-break:break-word}
    .bub.me{align-self:flex-end;background:#ddf4ff}
    .bub.ai{align-self:flex-start;background:#f3f0ff;border:1px solid #e5dbff}
    .bub .who{font-size:10px;color:#57606a;margin-bottom:2px}
    .typing{align-self:flex-start;color:#0969da;font-size:11px}
    .badge.st-ack{background:#f3f0ff;color:#8250df}
    .badge.st-wait{background:#eaeef2;color:#57606a}
    .waiting{color:#8c959f;font-size:11px;margin-top:3px}
    .badge.st-doing,.badge.st-ack{animation:dtpulse 1.4s ease-in-out infinite}
    @keyframes dtpulse{0%,100%{opacity:1}50%{opacity:.45}}
    .req.busy{border-color:#c8b6ff;background:#fbf9ff}
    .working{display:flex;align-items:center;gap:6px;color:#8250df;font-size:11px;font-weight:700;margin-top:3px}
    .spin{width:10px;height:10px;border:2px solid #d8ccff;border-top-color:#8250df;border-radius:50%;animation:dtspin .8s linear infinite;display:inline-block}
    @keyframes dtspin{to{transform:rotate(360deg)}}
    .dots::after{content:'';animation:dtdots 1.2s steps(4,end) infinite}
    @keyframes dtdots{0%{content:''}25%{content:'.'}50%{content:'..'}75%{content:'...'}}
    .aistate.busy{animation:dtpulse 1.4s ease-in-out infinite}
    .box{position:fixed;pointer-events:none;display:none}
    .bands{position:fixed;inset:0;pointer-events:none}
    .bandh{position:fixed;height:14px;margin-top:-7px;cursor:ns-resize;pointer-events:auto;display:none;touch-action:none;z-index:2}
    .bandh i{position:absolute;left:0;right:0;top:6px;border-top:2px dashed #1f6feb}
    .bandh b{position:absolute;right:8px;top:0;height:14px;line-height:14px;background:#1f6feb;color:#fff;font-size:11px;padding:0 6px;border-radius:7px;font-weight:700}
    .bandh em{position:absolute;left:8px;top:-22px;background:rgba(31,35,40,.9);color:#fff;font-style:normal;font-size:11px;padding:2px 8px;border-radius:6px;white-space:nowrap;display:none}
    .bandh.bot{pointer-events:none}.bandh.bot b,.bandh.bot em{pointer-events:auto}
    .bandh.on em{display:block}.bandh:hover i,.bandh.on i{border-top-color:#0b4bb3}
    .rh{position:fixed;pointer-events:none;display:none}
    .rh i{position:absolute;width:11px;height:11px;margin:-5.5px 0 0 -5.5px;background:#fff;border:2px solid #1f6feb;border-radius:2px;pointer-events:auto;box-shadow:0 1px 3px rgba(0,0,0,.3);z-index:1}
    .rh i[data-h=tl]{left:0;top:0;cursor:nwse-resize}.rh i[data-h=tr]{left:100%;top:0;cursor:nesw-resize}
    .rh i[data-h=br]{left:100%;top:100%;cursor:nwse-resize}.rh i[data-h=bl]{left:0;top:100%;cursor:nesw-resize}
    .rh b{position:absolute;pointer-events:auto}
    .rh b[data-h=t],.rh b[data-h=b]{left:6px;right:6px;height:8px;cursor:ns-resize}.rh b[data-h=t]{top:-4px}.rh b[data-h=b]{bottom:-4px}
    .rh b[data-h=l],.rh b[data-h=r]{top:6px;bottom:6px;width:8px;cursor:ew-resize}.rh b[data-h=l]{left:-4px}.rh b[data-h=r]{right:-4px}
    .rh b:hover{background:rgba(31,111,235,.25)}
    .rh s.rot{position:absolute;left:50%;top:-34px;width:14px;height:14px;margin-left:-7px;border-radius:50%;background:#fff;border:2px solid #1f6feb;box-shadow:0 1px 3px rgba(0,0,0,.3);pointer-events:auto;text-decoration:none;z-index:1;
      cursor:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20' viewBox='0 0 20 20'%3E%3Cpath d='M10 3a7 7 0 1 0 7 7' fill='none' stroke='white' stroke-width='4'/%3E%3Cpath d='M10 3a7 7 0 1 0 7 7' fill='none' stroke='black' stroke-width='1.6'/%3E%3C/svg%3E") 10 10,grab}
    .rh s.rot::before{content:'';position:absolute;left:4px;top:12px;height:20px;border-left:1.5px solid #1f6feb}
    .rh.norot s.rot{display:none}
    .rh.crop{outline:2px solid #f0379a;outline-offset:0}.rh.crop i{border-color:#f0379a}
    .rhsize{position:absolute;right:0;bottom:-26px;background:#1f6feb;color:#fff;font:11px/1.6 system-ui,sans-serif;padding:0 6px;border-radius:4px;white-space:nowrap;display:none}
    .rh.on .rhsize{display:block}
    .dphs{position:fixed;left:0;top:0;pointer-events:none}
    .dph{position:fixed;width:11px;height:11px;margin:-5.5px 0 0 -5.5px;background:#fff;border:2px solid #1f6feb;border-radius:2px;pointer-events:auto;box-shadow:0 1px 3px rgba(0,0,0,.3);cursor:nwse-resize;touch-action:none}
    .dph em{position:absolute;right:0;top:16px;background:#1f6feb;color:#fff;font:normal 11px/1.6 system-ui,sans-serif;padding:0 6px;border-radius:4px;white-space:nowrap;display:none}
    .dph.on em{display:block}
    .shin{flex-wrap:wrap;gap:4px}.shn{display:inline-flex;align-items:center;gap:3px;font-size:11px}.shn input{width:52px}.shv{font-size:11px;min-width:34px}
    .tbar{position:fixed;pointer-events:auto;display:none;gap:6px;align-items:center;background:#fff;border:1px solid #d0d7de;border-radius:8px;padding:4px 8px;box-shadow:0 2px 8px rgba(0,0,0,.2);font:12px system-ui,sans-serif;color:#24292f;z-index:5}
    .tbar input[type=number]{width:54px}.tbar input[type=color]{width:26px;height:22px;padding:0;border:0;background:none}.tbar button.on{background:#1f6feb;color:#fff}
    .guide{position:fixed;pointer-events:none;display:none;background:#f0379a;z-index:3}
    .guide.gv{width:1px}.guide.gh{height:1px}
    .guide.insbar{background:#8250df;box-shadow:0 0 0 1px #fff;border-radius:2px;z-index:5}
    .box.drop{border:2px dashed #8250df;background:rgba(130,80,223,.08)}
    .box.drop .tag{position:absolute;left:-2px;top:-22px;background:#8250df;color:#fff;font:11px/1.6 system-ui,sans-serif;padding:1px 6px;border-radius:4px;white-space:nowrap}
    .hover{outline:2px dashed #1f6feb;background:rgba(31,111,235,.06)}
    .lhover{outline:2px solid #e8590c;background:rgba(255,146,43,.25)}   /* 階層の行にカーソルを合わせた要素。選択の青と見分けがつく色（.lrow:hover と同じ） */
    .lhover .tag{position:absolute;left:-2px;top:-22px;background:#e8590c;color:#fff;font:11px/1.6 system-ui,sans-serif;padding:1px 6px;border-radius:4px;white-space:nowrap}
    .lhover.low .tag{top:0}
    .sel{outline:2px solid #1f6feb}
    :host(.dt-clean) .sel,:host(.dt-clean) .mbox,:host(.dt-clean) .mbox.mkey{outline:none;background:none}
    :host(.dt-clean) .sel .tag,:host(.dt-clean) .mbox span,:host(.dt-clean) .mbox.mkey b,:host(.dt-clean) .rhsize,:host(.dt-clean:not(.dt-shade)) .sel-margin,:host(.dt-clean:not(.dt-shade)) .sel-padding,:host(.dt-clean) .hover{display:none!important}
    :host(.dt-clean) .rh,:host(.dt-clean) .bands{opacity:0}
    :host(.dt-clean) .rbox,:host(.dt-clean) .gbox{outline:none;background:none}
    :host(.dt-clean) .rbox span,:host(.dt-clean) .gbox span{display:none!important}
    :host(.dt-asis) .rh *,:host(.dt-asis) .bands *{pointer-events:none!important}
    :host(.dt-clean) .sel::after,:host(.dt-clean) .mbox::after{content:'';position:absolute;inset:-4px;pointer-events:none;
      background:linear-gradient(#1f6feb,#1f6feb) left top/10px 1.5px no-repeat,linear-gradient(#1f6feb,#1f6feb) left top/1.5px 10px no-repeat,
        linear-gradient(#1f6feb,#1f6feb) right top/10px 1.5px no-repeat,linear-gradient(#1f6feb,#1f6feb) right top/1.5px 10px no-repeat,
        linear-gradient(#1f6feb,#1f6feb) left bottom/10px 1.5px no-repeat,linear-gradient(#1f6feb,#1f6feb) left bottom/1.5px 10px no-repeat,
        linear-gradient(#1f6feb,#1f6feb) right bottom/10px 1.5px no-repeat,linear-gradient(#1f6feb,#1f6feb) right bottom/1.5px 10px no-repeat}
    .sel .tag{position:absolute;left:-2px;top:-20px;background:#1f6feb;color:#fff;font:11px/18px Consolas,monospace;padding:0 6px;border-radius:4px 4px 0 0;white-space:nowrap}
    .sel-margin,.sel-padding{position:fixed;pointer-events:none;display:none;border-style:solid}
    .sel-margin{border-color:rgba(246,178,107,.45)}
    .sel-padding{border-color:rgba(147,196,125,.5)}
    `;
  }

  // パネルの入力欄で文字を打っている間は、ページ側（他の拡張機能のショートカットなど）から「入力中」と分かるようにする。
  // Shadow DOM の中の入力欄は外から見えず、1文字ショートカットの拡張機能などにキーを横取りされるため（例：e で新しいタブ）。
  const isField = el => el && (/^(TEXTAREA|SELECT)$/.test(el.tagName) || (el.tagName === 'INPUT' && !/^(range|color|checkbox|radio|button)$/.test(el.type)));
  shadow.addEventListener('focusin', e => { if (isField(e.target)) hostEl.setAttribute('contenteditable', 'true'); });
  shadow.addEventListener('focusout', () => hostEl.removeAttribute('contenteditable'));
  const panel = $('.panel');
  const main = $('main');
  // ドラッグで動かした位置（無ければ左右の端に寄せる）
  let pos = (() => { try { return JSON.parse(localStorage.getItem(LS + 'pos') || 'null'); } catch { return null; } })();
  // パネルの幅（端をドラッグで変える。ドラッグで動かしたときは高さも）
  const W0 = 340, WMIN = 280;
  let pw = +localStorage.getItem(LS + 'w') || W0;
  const clampW = w => Math.round(Math.min(Math.max(w, WMIN), Math.max(WMIN, window.innerWidth - 20)));
  function placePanel() {
    panel.style.width = clampW(pw) + 'px';
    panel.classList.toggle('docked', !pos);
    if (!pos) {
      Object.assign(panel.style, { left: '', right: '', top: '', bottom: '', height: '' });
      return;
    }
    const w = clampW(pw);
    const hMax = window.innerHeight - 20;
    const height = Math.min(pos.h || hMax, hMax);
    const x = Math.min(Math.max(pos.x, 0), window.innerWidth - w);
    const y = Math.min(Math.max(pos.y, 0), window.innerHeight - Math.min(height, 120));
    Object.assign(panel.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto', height: Math.min(height, window.innerHeight - y - 10) + 'px' });
    if (typeof placeLayers === 'function') placeLayers();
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
  for (const rs of shadow.querySelectorAll('.rs')) {
    const e0 = rs.dataset.e;
    let st = null;
    rs.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const r = panel.getBoundingClientRect();
      st = { mx: e.clientX, my: e.clientY, x: r.left, y: r.top, w: r.width, h: r.height };
      rs.setPointerCapture(e.pointerId);
      rs.classList.add('on'); panel.classList.add('resizing');
      e.preventDefault(); e.stopPropagation();
    });
    rs.addEventListener('pointermove', e => {
      if (!st) return;
      const dx = e.clientX - st.mx, dy = e.clientY - st.my;
      if (e0.includes('l')) { pw = clampW(st.w - dx); if (pos) pos.x = st.x + st.w - pw; }
      if (e0.includes('r')) pw = clampW(st.w + dx);
      if (e0.includes('b')) { if (!pos) pos = { x: st.x, y: st.y }; pos.h = Math.max(200, st.h + dy); }
      placePanel();
    });
    const end = () => {
      if (!st) return;
      st = null; rs.classList.remove('on'); panel.classList.remove('resizing');
      localStorage.setItem(LS + 'w', String(pw));
      if (pos) localStorage.setItem(LS + 'pos', JSON.stringify(pos));
    };
    rs.addEventListener('pointerup', end);
    rs.addEventListener('pointercancel', end);
    rs.addEventListener('dblclick', () => { pw = W0; localStorage.removeItem(LS + 'w'); placePanel(); });
  }
  // ---------- 階層パネル（Illustrator のレイヤーのように、ページの要素を入れ子の一覧で見る） ----------
  let layersOpen = localStorage.getItem(LS + 'layers') === '1';
  const layersEl = $('.layers'), ltree = $('.ltree');
  const lOpen = new Set();     // 手で開いた要素
  const lClosed = new Set();   // 手で閉じた要素（選んでいる所の親でも閉じたまま）
  const SKIP_TAGS = /^(SCRIPT|STYLE|LINK|META|NOSCRIPT|TEMPLATE|BR|WBR|SOURCE|TRACK|PATH|G|DEFS|USE)$/i;
  const layerKids = el => [...el.children].filter(c => c !== hostEl && !SKIP_TAGS.test(c.tagName) && !c.classList.contains('__dt-dropped'));
  // 簡潔な名前：種類＋中の文字の先頭（無ければ class）
  function layerName(el) {
    const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').replace(/\s+/g, ' ').trim();
    const t = (el.tagName === 'IMG' ? el.getAttribute('alt') : own) || (layerKids(el).length ? '' : snippetOf(el, 12));
    const cls = classesOf(el)[0];
    const short = t ? `「${t.length > 12 ? t.slice(0, 12) + '…' : t}」` : '';
    return { name: kindOf(el) + short, sub: cls ? '.' + cls : (el.id ? '#' + el.id : '') };
  }
  function placeLayers() {
    if (!layersOpen || collapsed) { layersEl.style.display = 'none'; return; }
    layersEl.style.display = 'flex';
    const r = panel.getBoundingClientRect(), W = 250, gap = 8;
    // パネルの内側（画面の中央寄り）に並べる。はみ出すときは反対側
    let left = r.left - W - gap;
    if (side === 'left' && !pos) left = r.right + gap;
    if (left < 0) left = r.right + gap;
    if (left + W > window.innerWidth) left = Math.max(0, r.left - W - gap);
    Object.assign(layersEl.style, { left: left + 'px', right: 'auto' });
  }
  function selectFromLayer(el) {
    if (el !== selected) pushSel();
    selected = el; scope = defaultScope(el); multiSel = []; childTrail = [];
    if (tab !== 'element') tab = 'element';
    pvView = null; media = mediaForWidth();
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > PW.innerHeight) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    renderAll(); updateBoxes();
  }
  // 階層の行にカーソルを合わせた要素を、行と同じ色でページに示す（選択用の点線枠 .hover はパネル上でマウスが動くと消えるので、別の枠にする。見たまま表示でも出す）
  const lHoverBox = $('.lhover');
  let lHoverEl = null;
  function showLayerHover(el, name) {
    lHoverEl = el;
    const r = el && el.isConnected ? el.getBoundingClientRect() : null;
    if (!r || !(r.width || r.height)) { lHoverEl = null; lHoverBox.style.display = 'none'; return; }
    if (name) lHoverBox.querySelector('.tag').textContent = name;
    place(el, lHoverBox);
    lHoverBox.classList.toggle('low', r.top < 24);   // 画面の上端に近いときは、名前を枠の内側に出す
    // パネルと階層の上には重ねない（行が読めなくなるため、その部分を切り抜く）。名前は隠れていない所から出す
    const b = lHoverBox.getBoundingClientRect(), tag = lHoverBox.querySelector('.tag');
    const covers = ovlHost.ownerDocument !== document ? [] : [panel, layersEl].map(x => x.getBoundingClientRect()).filter(q => q.width && q.left < b.right && q.right > b.left && q.top < b.bottom && q.bottom > b.top - 22).sort((m, n) => m.left - n.left);
    let x = Math.max(0, b.left);
    for (const q of covers) if (x > q.left - 12 && x < q.right) x = q.right + 4;
    const hidden = covers.length > 0 && x >= b.right;   // 全部パネルの下に隠れる要素は、切り抜かずに枠だけ重ねて場所を示す
    lHoverBox.style.background = hidden ? 'none' : '';
    tag.style.display = hidden ? 'none' : '';
    tag.style.left = covers.length ? (x - b.left) + 'px' : '';
    const rect = (l, t, rr, bb) => `M${l} ${t}H${rr}V${bb}H${l}Z`;
    lHoverBox.style.clipPath = covers.length && !hidden
      ? `path(evenodd, "${rect(-9999, -9999, 99999, 99999)}${covers.map(q => rect(q.left - b.left, q.top - b.top, q.right - b.left, q.bottom - b.top)).join('')}")` : '';
  }
  function renderLayers() {
    showLayerHover(null);
    if (!layersOpen || collapsed) { placeLayers(); return; }
    placeLayers();
    $('.lyr').classList.toggle('on', layersOpen);
    const keep = ltree.scrollTop;
    ltree.innerHTML = '';
    const path = new Set();
    for (let p = selected; p; p = p.parentElement) path.add(p);
    const refEls = new Set(chatRefs.flatMap(r => r.els || [r.el]));
    let selRow = null, count = 0;
    const walk = (el, depth) => {
      if (count > 1500) return;
      const kids = layerKids(el);
      const open = !lClosed.has(el) && (lOpen.has(el) || (path.has(el) && el !== selected) || depth === 0);
      for (const c of kids) {
        count++;
        const cKids = layerKids(c);
        const cOpen = cKids.length && !lClosed.has(c) && (lOpen.has(c) || (path.has(c) && c !== selected));
        const { name, sub } = layerName(c);
        const cs = gcs(c);
        const row = h('div', { class: 'lrow' + (c === selected || multiSel.includes(c) ? ' sel' : '') + (path.has(c) && c !== selected ? ' anc' : '') + (refEls.has(c) ? ' ref' : '') + (cs.display === 'none' || cs.visibility === 'hidden' ? ' dim' : ''),
          style: `padding-left:${4 + depth * 12}px`, title: uniqueSelector(c) },
          h('span', { class: 'ltog' + (cKids.length ? ' has' : '') + (cOpen ? ' open' : ''), title: cKids.length ? (cOpen ? '中をたたむ' : '中を開く') : null }),
          h('span', { class: 'lname' }, name, sub ? h('small', {}, sub) : null));
        row.querySelector('.ltog').onclick = ev => {
          ev.stopPropagation();
          if (cOpen) { lOpen.delete(c); lClosed.add(c); } else { lClosed.delete(c); lOpen.add(c); }
          renderLayers();
        };
        row.onclick = () => selectFromLayer(c);
        row.onmouseenter = () => showLayerHover(c, name);
        row.onmouseleave = () => showLayerHover(null);
        ltree.append(row);
        if (c === selected) selRow = row;
        if (cOpen) walk(c, depth + 1);
      }
    };
    walk(document.body, 0);
    ltree.scrollTop = keep;
    // 選んでいる行が見えるように
    if (selRow) {
      const tr = ltree.getBoundingClientRect(), rr = selRow.getBoundingClientRect();
      if (rr.top < tr.top || rr.bottom > tr.bottom) ltree.scrollTop += rr.top - tr.top - tr.height / 2;
    }
  }
  $('.helpbtn').onclick = () => setHelp(!helpOpen);
  $('.helpx').onclick = () => setHelp(false);
  $('.helpq').addEventListener('input', renderHelp);
  $('.helpq').addEventListener('keydown', e => { if (e.key === 'Escape' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); e.stopPropagation(); setHelp(false); } });
  $('.lyr').onclick = () => { layersOpen = !layersOpen; localStorage.setItem(LS + 'layers', layersOpen ? '1' : '0'); $('.lyr').classList.toggle('on', layersOpen); renderLayers(); };
  $('.lclose').onclick = () => { layersOpen = false; localStorage.setItem(LS + 'layers', '0'); $('.lyr').classList.remove('on'); renderLayers(); };

  function layout() {
    panel.classList.toggle('right', side === 'right');
    panel.classList.toggle('left', side === 'left');
    placePanel();
    $('.fab').style.right = side === 'right' ? '16px' : 'auto';
    $('.fab').style.left = side === 'left' ? '16px' : 'auto';
    panel.style.display = collapsed ? 'none' : 'flex';
    requestAnimationFrame(placeLayers);
    $('.fab').style.display = 'block';
    $('.fab').classList.toggle('open', !collapsed);
  }
  $('.side').onclick = () => {
    if (pos) { pos = null; localStorage.removeItem(LS + 'pos'); }   // ドラッグで動かしていたら、まず端に戻す
    else { side = side === 'right' ? 'left' : 'right'; localStorage.setItem(LS + 'side', side); }
    layout();
  };
  // パネルを閉じる：保存していない調整があれば、「保存して閉じる／保存せずに閉じる／キャンセル」を選ばせる
  function closePanel() { collapsed = true; setSelecting(false); localStorage.setItem(LS + 'collapsed', '1'); layout(); updateBoxes(); }
  const cmodal = $('.cmodal');
  const showCloseModal = on => { cmodal.hidden = !on; if (on) $('.csave').focus(); };
  function requestClose() { if (isDirty()) showCloseModal(true); else closePanel(); }
  $('.min').onclick = requestClose;
  $('.fab').onclick = () => { if (collapsed) { collapsed = false; localStorage.setItem(LS + 'collapsed', '0'); layout(); updateBoxes(); } else requestClose(); };
  async function saveAndClose() {
    if (!authorInput.value.trim()) { showCloseModal(false); requireAuthor(); return; }   // 名前が空：閉じずに名前欄へ
    showCloseModal(false);
    await save();
    if (!isDirty()) closePanel();   // 保存できたときだけ閉じる（失敗・409 のときは save 側の表示を残す）
  }
  function discardAndClose() {
    showCloseModal(false);
    localStorage.setItem(LS + 'collapsed', '1');   // 閉じた状態で再読み込み（画面の調整・文字の書き換え・画像などを確実に元へ）
    skipUnloadWarn = true;
    location.reload();
  }
  $('.csave').onclick = saveAndClose;
  $('.cdiscard').onclick = discardAndClose;
  $('.ccancel').onclick = () => showCloseModal(false);
  cmodal.addEventListener('mousedown', e => { if (e.target === cmodal) showCloseModal(false); });
  pageOn('keydown', e => {
    if (cmodal.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); showCloseModal(false); }
    else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopImmediatePropagation(); saveAndClose(); }
  }, true);
  for (const b of shadow.querySelectorAll('nav button')) b.onclick = () => { tab = b.dataset.tab; if (tab !== 'group') setGroupAdding(false); renderAll(); updateBoxes(); };
  // 見たまま表示：動かす・色を変えるなど調整しているあいだ（と、手動でオンにしているあいだ）は、選択の枠・色づけ・つまみを消して四隅の印だけにする
  let asIs = localStorage.getItem(LS + 'asis') === '1', cleanOn = false, cleanT = 0;
  let cleanShade = false;   // 値を変えている間は、余白・内側の色づけ（変えている結果そのもの）は残す
  function applyClean() { for (const x of [hostEl, ovlHost]) { x.classList.toggle('dt-clean', asIs || cleanOn); x.classList.toggle('dt-asis', asIs); x.classList.toggle('dt-shade', cleanOn && cleanShade && !asIs); } }
  let cleanUntil = 0, editPress = false;
  // 値を変えた直後・動かした（ドラッグ・矢印キー・大きさ/回転）直後は 3 秒（変え続ける間は数え直し）、ラベルや取っ手を隠して見たままに近くする（長いほうを優先）
  function cleanPulse(ms = 3000, shade = cleanShade) {
    cleanOn = true; cleanShade = shade; applyClean();
    cleanUntil = Math.max(cleanUntil, Date.now() + ms);
    clearTimeout(cleanT); cleanT = setTimeout(() => { cleanOn = false; cleanUntil = 0; applyClean(); }, cleanUntil - Date.now());
  }
  function cleanCancel() { clearTimeout(cleanT); cleanOn = false; cleanShade = false; cleanUntil = 0; applyClean(); }
  // ページ側（パネル以外）でマウスを押したら一度ふつうの表示に戻し、離したときに値が動いていれば（ドラッグ・大きさ・回転）3 秒隠す
  pageWinOn('mousedown', e => { editPress = !e.composedPath().includes(panel); if (editPress && cleanOn) cleanCancel(); }, true);
  pageWinOn('keydown', e => { if (e.key === 'Escape' && cleanOn) cleanCancel(); }, true);
  pageWinOn('mouseup', () => { if (editPress && cleanOn) setTimeout(() => cleanPulse(3000), 0); editPress = false; }, true);
  // 見たままの「？」の説明吹き出し：カーソルを合わせる／フォーカスで出て、外れたら閉じる。クリックで固定（もう一度？・Esc・外クリックで閉じる）。状態は変数で持ち、renderAll で消えない
  let asisTipHover = false, asisTipPinned = false;
  function syncAsisTip() { const on = asisTipHover || asisTipPinned; const t = $('.asistip'), b = $('.asishelp'); if (t) t.classList.toggle('show', on); if (b) { b.classList.toggle('on', on); b.setAttribute('aria-expanded', on ? 'true' : 'false'); } }
  function closeAsisTip() { asisTipHover = false; asisTipPinned = false; syncAsisTip(); }
  const asisTipOutside = e => { if (!asisTipPinned) return; const p = e.composedPath ? e.composedPath() : []; if (p.some(n => n && n.classList && (n.classList.contains('asishelp') || n.classList.contains('asistip')))) return; closeAsisTip(); };
  pageWinOn('mousedown', asisTipOutside, true);
  shadow.addEventListener('mousedown', asisTipOutside, true);
  function setAsIs(on) { asIs = !!on; localStorage.setItem(LS + 'asis', asIs ? '1' : '0'); applyClean(); setStatus(asIs ? '見たまま表示：オン（選択は四隅の印だけ）' : '見たまま表示：オフ', 'ok'); renderAll(); }
  applyClean();
  const authorInput = $('.author');
  authorInput.value = localStorage.getItem(LS + 'author') || '';
  authorInput.oninput = () => { localStorage.setItem(LS + 'author', authorInput.value.trim()); authorInput.classList.remove('need'); };
  $('.undo').onclick = undo;
  $('.save').onclick = save;

  // 選んだ要素の文字を集める（ページ上の並び順・入れ子は外側だけ・パネル自身は除く）
  function collectText(els) {
    const list = els.filter(e => e && document.contains(e) && e !== hostEl && !hostEl.contains(e) && !e.closest('.__dt-dropped'));
    const outer = list.filter(e => !list.some(o => o !== e && o.contains(e)));
    outer.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1);
    const textOf = el => {
      if (el.tagName === 'IMG') { const alt = (el.getAttribute('alt') || '').trim(); return alt ? `[画像：${alt}]` : ''; }
      if (el.contains(hostEl)) return [...el.children].filter(c => c !== hostEl).map(textOf).filter(Boolean).join('\n');
      return (el.innerText || '').trim();
    };
    return outer.map(textOf).filter(Boolean).join('\n');
  }
  async function writeClipboard(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.append(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    return ok;
  }
  async function copySelectedText() {
    const els = isMulti() ? multiSel : (selected ? [selected] : []);
    const text = collectText(els);
    if (!text) { setStatus('コピーできる文字がありませんでした（画像だけ・空の要素など）', 'err'); return ''; }
    const ok = await writeClipboard(text);
    setStatus(ok ? `テキストをコピーしました（${text.length}文字）` : 'コピーできませんでした。もう一度お試しください', ok ? 'ok' : 'err');
    return ok ? text : '';
  }
  function setStatus(msg, kind = '') { const s = $('.status'); s.textContent = msg; s.className = 'status ' + kind; }
  function updateFooter() {
    const dirty = isDirty();
    $('.save').disabled = !dirty;
    $('.save').textContent = dirty ? '保存（ファイルに書き込む）' : '保存済み';
    $('.undo').disabled = !history.length;
  }
  function updateWidth() {
    const w = PW.innerWidth;
    $('.width').textContent = `画面幅 ${w}px（${w < bp() ? 'SP' : 'PC'}）`;
  }

  function renderAll() {
    for (const b of shadow.querySelectorAll('nav button')) b.classList.toggle('on', b.dataset.tab === tab);
    main.innerHTML = '';
    const tb = $('.toolbar'); tb.innerHTML = ''; tb.append(inspectTool());
    if (tab === 'tokens') renderTokens();
    else if (tab === 'element') renderElement();
    else if (tab === 'group') renderGroups();
    else if (tab === 'tool') renderToolRequests();
    else renderRequests();
    $('.ask').style.display = tab === 'tool' ? 'none' : '';   // ツール改善タブは専用の欄で送る
    updateFooter(); updateWidth(); updateAskTo(); syncSlidePin(); updateAskNote();
    renderLayers();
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
    // 打っている途中も、数として読める間は逐一ページに反映する（Enter・欄を出る前から見た目が変わる）
    text.addEventListener('input', e => { if (e.isComposing) return; const v = text.value.trim(); if (parseNum(v)) { onChange(v); syncRange(); } });
    // Enter：確定して、未保存の調整があれば AI に送る（変換中・Shift+Enter は除く）
    text.addEventListener('keydown', e => {
      enterReset(e);
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
      onChange(text.value.trim()); syncRange();
      if (askSendFn) setTimeout(() => {
        const tg = askTarget(); if (!tg || tg.kind || !unsavedNote(tg.selector)) { enterAt = 0; return; }
        if (enterTwice()) askSendFn();
      }, 0);
    });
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
    // 打っている途中でも、色として成り立つ値になったらすぐ反映する（Enter 不要）
    text.addEventListener('input', () => {
      const v = text.value.trim();
      if (!v || !(/^var\(\s*--[\w-]+\s*\)$/.test(v) || (window.CSS && CSS.supports('color', v)))) return;
      picker.value = toHex(resolveVar(v)); onChange(v);
    });
    const wrap = h('div', { class: 'in' }, picker, text);
    wrap.setValue = v => { text.value = v ?? ''; picker.value = toHex(resolveVar(v || '#000')); };
    return wrap;
  }
  // ページで実際に使われているフォント（文字を直接持つ要素の computed font-family を集計）。端末表示のときは iframe 側のページを見る。重くならないよう 3000 要素まで・2秒は使い回す
  let pageFontCache = null;
  const firstFont = v => String(v || '').split(',')[0].replace(/["']/g, '').trim();
  function pageFonts() {
    const now = Date.now();
    if (pageFontCache && pageFontCache.doc === document && now - pageFontCache.at < 2000) return pageFontCache;
    const counts = new Map();
    let n = 0;
    for (const el of document.body ? document.body.querySelectorAll('*') : []) {
      if (++n > 3000) break;
      if (SKIP_TAGS.test(el.tagName) || el === hostEl || el === ovlHost || el.closest('.__dt-dropped')) continue;
      let has = false;
      for (const c of el.childNodes) if (c.nodeType === 3 && c.nodeValue.trim()) { has = true; break; }
      if (!has) continue;
      const cs = gcs(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const f = cs.fontFamily; if (!f) continue;
      counts.set(f, (counts.get(f) || 0) + 1);
    }
    const list = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([family, count]) => ({ family, count }));
    // :root の CSS 変数のうち、フォント指定に見えるもの（--font-* か、serif / sans-serif / monospace / cursive を含む）。使っている数の多い順
    const rootCs = getComputedStyle(document.documentElement);
    const vars = [];
    for (const t of tokens) {
      const raw = String(tokenValues[t.name] ?? t.value ?? '');
      if (!(/^--font/i.test(t.name) || /\b(serif|sans-serif|monospace|cursive)\b/i.test(raw))) continue;
      const resolved = rootCs.getPropertyValue(t.name).trim() || raw;
      const key = firstFont(resolved).toLowerCase();
      const used = list.filter(x => firstFont(x.family).toLowerCase() === key).reduce((a, x) => a + x.count, 0);
      vars.push({ name: t.name, first: firstFont(resolved) || t.name, used });
    }
    vars.sort((a, b) => b.used - a.used);
    pageFontCache = { doc: document, at: now, list, vars };
    return pageFontCache;
  }
  function fontInput(value, onChange) {
    const sel = h('select', {});
    const fill = () => {
      const pf = pageFonts();
      const cur = firstFont(value && /^var\(/.test(value) ? getComputedStyle(document.documentElement).getPropertyValue(value.slice(4, -1).trim()) : value).toLowerCase();
      const mark = name => (cur && name.toLowerCase() === cur ? '・今のフォント' : '');
      const seen = new Set();
      const used = [];
      for (const v of pf.vars) { used.push(h('option', { value: `var(${v.name})` }, `${v.first}（${v.name}）${mark(v.first)}`)); seen.add(v.first.toLowerCase()); }
      for (const x of pf.list) { const f = firstFont(x.family); used.push(h('option', { value: x.family }, `${f}（${x.count}か所）${mark(f)}`)); seen.add(f.toLowerCase()); }
      const rest = fonts.filter(f => !seen.has(String(f.family).toLowerCase()));
      sel.textContent = '';
      sel.append(h('option', { value: '' }, 'フォントを選ぶ…'));
      if (used.length) sel.append(h('optgroup', { label: 'このページで使っているフォント' }, used));
      if (rest.length) sel.append(h('optgroup', { label: 'そのほかのフォント' }, rest.map(f => h('option', { value: f.stack || `"${f.family}", ${f.fallback || 'sans-serif'}` }, f.family + mark(f.family)))));
    };
    fill();
    sel.addEventListener('focus', fill);
    sel.addEventListener('mousedown', fill);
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
     h('div', { class: 'toolbtns' },
      h('button', { class: 'inspect' + (selecting ? ' on' : ''), title: 'ページ内の要素を選んで調整（V キーで切り替え）', onclick: () => toggleSelecting() },
        h('span', { class: 'ico', html: INSPECT_ICON }), selecting ? '選択モード ON' : '選択モード', h('kbd', {}, 'V')),
      h('button', { class: 'inspect' + (rangeMode ? ' on' : ''), title: 'ページ上をドラッグして四角を描くと、当たった要素をまとめて選ぶ（Q キーで切り替え・Esc でやめる）', onclick: () => setRangeMode(!rangeMode) },
        h('span', { class: 'ico', html: RANGE_ICON }), rangeMode ? '範囲選択 ON' : '範囲選択', h('kbd', {}, 'Q')),
      h('button', { class: 'inspect' + (textMode ? ' on' : ''), title: 'ページをクリックして文字を置く（T キーで切り替え・Esc でやめる）。置いた文字は仮の表示で、指示欄に「AI への依頼」として入ります', onclick: () => setTextMode(!textMode) },
        h('span', { class: 'ico' }, 'T'), textMode ? 'テキスト ON' : 'テキスト', h('kbd', {}, 'T')),
      h('button', { class: 'inspect', disabled: !selected, title: '選んでいる要素の選択を外す（Esc・⌘⇧A / Ctrl+Shift+A でも外せます）', onclick: () => clearSelection() }, '選択解除')),
     h('div', { class: 'asisrow' },
      h('span', { class: 'asislbl' }, '表示'),
      h('button', { class: 'asisbtn' + (asIs ? ' on' : ''), role: 'switch', 'aria-checked': asIs ? 'true' : 'false', title: '選択の枠・色づけ・つまみを消して、見たままの見た目で調整する（四隅の印だけ残ります）。Shift+W で切り替え。動かす・色を変えているあいだは、オフでも自動でこの表示になります', onclick: () => setAsIs(!asIs) },
        h('span', { class: 'asistrack' }, h('i', {})), asIs ? '見たまま ON' : '見たまま', h('kbd', {}, '⇧W')),
      h('button', { class: 'asishelp' + (asisTipHover || asisTipPinned ? ' on' : ''), type: 'button', 'aria-label': '見たまま表示の説明', 'aria-expanded': asisTipHover || asisTipPinned ? 'true' : 'false',
        onmouseenter: () => { asisTipHover = true; syncAsisTip(); }, onmouseleave: () => { asisTipHover = false; syncAsisTip(); },
        onfocus: () => { asisTipHover = true; syncAsisTip(); }, onblur: () => { asisTipHover = false; syncAsisTip(); },
        onclick: () => { asisTipPinned = !asisTipPinned; syncAsisTip(); } }, '？'),
      h('div', { class: 'asistip' + (asisTipHover || asisTipPinned ? ' show' : ''), role: 'note' },
        h('div', {}, '見たまま表示：選んだ要素の青い枠・色づけ・つまみを消して、仕上がりに近い見た目で調整できます（四隅の小さな印だけ残ります）。'),
        h('div', {}, '・オン／オフ：このスイッチか Shift+W'),
        h('div', {}, '・動かす・色を変えているあいだは、オフでも自動でこの表示になり、終わって3秒で戻ります'))),
      h('span', { class: 'toolhint' }, rangeMode ? 'ページ上をドラッグして四角で囲む（Optionで文字・画像だけ）／Q・Escでやめる' : selecting ? (selected && tab === 'element' ? 'クリックで選び直す・ドラッグ／←→↑↓で移動／Escで終わる' : 'ページ上の要素をクリックして選ぶ／Escでやめる') : (selected && tab === 'element' ? '選んだ要素：ドラッグ／←→↑↓で移動・ダブルクリックで文章' : '')));
  }
  const RANGE_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">' +
    '<rect x="1.5" y="1.5" width="13" height="13" rx="1.5" stroke-dasharray="2.5 2"/><rect x="5" y="5" width="6" height="6" fill="currentColor" stroke="none" opacity=".35"/></svg>';
  // ---------- 範囲選択：ドラッグで四角を描き、当たった要素（文章・見出し・画像・ボタンなど目に見える中身）をまとめて選ぶ ----------
  let rangeMode = false, rangeStart = null;
  function setRangeMode(on) {
    rangeMode = on;
    if (on) { setSelecting(false); setGroupAdding(false); if (pickingForChat) setPickingForChat(false); }
    document.documentElement.style.cursor = on ? 'crosshair' : '';
    document.documentElement.style.userSelect = on ? 'none' : '';   // ドラッグで文字が選ばれないように
    $('.rangebox').style.display = 'none';
    renderAll();
  }
  // 範囲選択の対象は「画像」と「テキスト」、それに四角にまるごと入った「枠」（背景・線・影のあるカードなど）。セクションや大きなブロックは選ばない（大きなまとまりは親要素を選ぶで）
  const RANGE_MEDIA = /^(IMG|SVG|VIDEO|CANVAS|IFRAME)$/i;
  const BLOCKY = 'img, picture, svg, video, canvas, iframe, section, article, header, footer, nav, main, aside, div, figure, ul, ol, dl, table, form';
  const isContent = el => {
    if (RANGE_MEDIA.test(el.tagName)) return true;
    if (el.closest('svg') && el.tagName.toUpperCase() !== 'SVG') return false;   // SVG の中の部品は選ばない（SVG 全体で）
    const ownText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    return ownText && !el.querySelector(BLOCKY);
  };
  // 「見た目の枠」を持つ要素（背景色・背景画像・線・影のどれかがある）。範囲選択では、四角にまるごと入っているときだけ選ぶ
  const BOX_SKIP = /^(SECTION|HEADER|FOOTER|MAIN|ARTICLE|BODY|HTML)$/i;
  const clear = c => !c || c === 'transparent' || /^rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)$/.test(c);
  const isBox = el => {
    if (BOX_SKIP.test(el.tagName) || el.closest('svg')) return false;
    const cs = gcs(el);
    if (!clear(cs.backgroundColor) || (cs.backgroundImage && cs.backgroundImage !== 'none')) return true;
    if (cs.boxShadow && cs.boxShadow !== 'none') return true;
    return ['Top', 'Right', 'Bottom', 'Left'].some(s => parseFloat(cs['border' + s + 'Width']) > 0 && cs['border' + s + 'Style'] !== 'none' && !clear(cs['border' + s + 'Color']));
  };
  // 四角が1つの画像（img・svg・video・canvas・背景画像だけの要素）の内側にすっぽり収まっているときは、その画像だけを選ぶ（いちばん手前のもの）
  function imageUnder(L, R, T, B) {
    const ok = el => {
      if (el === hostEl || hostEl.contains(el) || el.closest('svg') && el.tagName.toUpperCase() !== 'SVG') return false;
      const media = /^(IMG|SVG|VIDEO|CANVAS)$/i.test(el.tagName) || (hasBg(el) && !(el.innerText || '').trim());
      if (!media) return false;
      const r = el.getBoundingClientRect(), cs = gcs(el);
      return r.width && r.height && L >= r.left && R <= r.right && T >= r.top && B <= r.bottom && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity !== 0;
    };
    const all = [...document.body.querySelectorAll('*')].filter(ok);
    if (!all.length) return null;
    const stack = document.elementsFromPoint((L + R) / 2, (T + B) / 2);
    const seen = all.map(el => ({ el, i: stack.indexOf(el) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i)[0];
    return seen ? seen.el : all[all.length - 1];   // pointer-events:none の画像は一覧に出ないので、DOM で後ろのもの（＝手前）
  }
  function pickInRect(x1, y1, x2, y2, withBoxes = true) {
    const L = Math.min(x1, x2), R = Math.max(x1, x2), T = Math.min(y1, y2), B = Math.max(y1, y2);
    const one = imageUnder(L, R, T, B);
    if (one) return [one];
    const hits = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (el === hostEl || hostEl.contains(el) || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SOURCE|BR)$/.test(el.tagName)) continue;
      const content = isContent(el);
      if (!content && !withBoxes) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.right < L || r.left > R || r.bottom < T || r.top > B) continue;   // 当たっていない
      if (!content && !(r.left >= L && r.right <= R && r.top >= T && r.bottom <= B && isBox(el))) continue;   // 枠は、四角にまるごと入っているときだけ
      if (r.width * r.height > PW.innerWidth * PW.innerHeight * 0.5) continue;   // 画面の半分を超える大きな要素は選ばない
      const cs = gcs(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
      hits.push(el);
    }
    // 外側の要素が選ばれていれば、その中の要素は外す（文章とその中の文字の一部 → 文章だけ）
    return hits.filter(el => !hits.some(o => o !== el && o.contains(el))).slice(0, 60);
  }
  function selectMany(els) {
    if (!els.length) { setStatus('四角の中に選べる要素がありませんでした。', 'err'); return; }
    pushSel();
    if (els.length === 1) { selected = els[0]; scope = 'one'; multiSel = []; }
    else { multiSel = els; selected = els[0]; scope = 'multi'; }
    childTrail = []; pvView = null; media = mediaForWidth(); tab = 'element';
    setStatus(els.length > 1 ? `${els.length}個の要素をまとめて選びました。` : '');
    renderAll(); updateBoxes();
  }
  // Shift＋クリックで、複数選択に足す／外す（範囲選択と同じ状態になるので、まとめて動かす・消す・整列・グループも同じ）
  function shiftToggle(el) {
    const cur = isMulti() ? multiSel.filter(e => document.contains(e)) : (selected ? [selected] : []);
    let next;
    if (!cur.length) next = [el];
    else if (cur.includes(el)) next = cur.filter(e => e !== el);
    else next = [...cur, el];
    if (!next.length) { clearSelection(); return; }
    pushSel();
    if (next.length === 1) { selected = next[0]; scope = 'one'; multiSel = []; }
    else { multiSel = next; selected = next.includes(selected) ? selected : next[0]; scope = 'multi'; }
    selPs = null; selPsHost = null; childTrail = []; pvView = null; tab = 'element';
    setStatus(next.length > 1 ? `${next.length}個を選んでいます（Shift＋クリックで追加・解除）` : '1個に戻しました（Shift＋クリックでほかの要素を追加できます）', 'ok');
    renderAll(); updateBoxes();
  }
  // 範囲で選んだ要素をグループにまとめる（ボタンと ⌘G / Ctrl+G で共通）
  // ---------- 整列（イラレのように、基準をそろえて揃える。範囲で選んだ複数の要素） ----------
  let alignKey = null, alignBase = 'sel';   // 基準の要素・基準の種類（sel = 選択範囲 / key = 基準の要素 / parent = 親要素）
  const alignKeyEl = () => (multiSel.includes(alignKey) && document.contains(alignKey) ? alignKey : multiSel.find(e => document.contains(e)));
  const contentBox = el => {
    const r = boxRect(el), cs = gcs(el), f = k => parseFloat(cs[k]) || 0;
    return { l: r.left + f('borderLeftWidth') + f('paddingLeft'), r: r.right - f('borderRightWidth') - f('paddingRight'), t: r.top + f('borderTopWidth') + f('paddingTop'), b: r.bottom - f('borderBottomWidth') - f('paddingBottom') };
  };
  function alignDo(op) {
    const els = multiSel.filter(e => document.contains(e));
    if (els.length < 2) return;
    const rs = new Map(els.map(e => { const r = boxRect(e); return [e, { l: r.left, r: r.right, t: r.top, b: r.bottom }]; }));
    const all = [...rs.values()];
    let ref = e => ({ l: Math.min(...all.map(a => a.l)), r: Math.max(...all.map(a => a.r)), t: Math.min(...all.map(a => a.t)), b: Math.max(...all.map(a => a.b)) });
    if (alignBase === 'key') { const k = rs.get(alignKeyEl()); ref = () => k; }
    else if (alignBase === 'parent') {
      let c = els[0].parentElement;
      while (c && !els.every(e => c.contains(e) && c !== e)) c = c.parentElement;
      if (c && c !== document.documentElement) { const cb = contentBox(c); ref = () => cb; }
      else ref = e => contentBox(e.parentElement || document.body);
    }
    const d = new Map(els.map(e => [e, { x: 0, y: 0 }]));
    const keyEl = alignBase === 'key' ? alignKeyEl() : null;
    if (op === 'hdist' || op === 'vdist') {
      if (els.length < 3) return;
      const H = op === 'hdist', lo = H ? 'l' : 't', hi = H ? 'r' : 'b';
      const list = els.slice().sort((a, b) => (rs.get(a)[lo] + rs.get(a)[hi]) - (rs.get(b)[lo] + rs.get(b)[hi]));
      const first = rs.get(list[0]), last = rs.get(list[list.length - 1]);
      const total = list.reduce((n, e) => n + rs.get(e)[hi] - rs.get(e)[lo], 0);
      const gap = (last[hi] - first[lo] - total) / (list.length - 1);
      let cur = first[lo] + (first[hi] - first[lo]) + gap;
      for (const e of list.slice(1, -1)) { const r = rs.get(e); d.get(e)[H ? 'x' : 'y'] = cur - r[lo]; cur += r[hi] - r[lo] + gap; }
    } else {
      for (const e of els) {
        if (e === keyEl) continue;
        const r = rs.get(e), t = ref(e);
        if (op === 'left') d.get(e).x = t.l - r.l;
        else if (op === 'right') d.get(e).x = t.r - r.r;
        else if (op === 'hcenter') d.get(e).x = (t.l + t.r) / 2 - (r.l + r.r) / 2;
        else if (op === 'top') d.get(e).y = t.t - r.t;
        else if (op === 'bottom') d.get(e).y = t.b - r.b;
        else if (op === 'vcenter') d.get(e).y = (t.t + t.b) / 2 - (r.t + r.b) / 2;
      }
    }
    lastPush = 0;   // 1回の整列＝取り消し1回
    const keep = { selected, ctlEl };
    try {
      for (const e of els) {
        const m = d.get(e);
        if (Math.abs(m.x) < 0.01 && Math.abs(m.y) < 0.01) continue;
        const sel = uniqueSelector(e);
        const own = ruleFor(media, sel).translate ?? (media !== 'all' ? ruleFor('all', sel).translate : undefined);
        const cur = parseTranslate(own != null ? own : gcs(e).translate);
        selected = e; ctlEl = e;   // 文字の一部（inline）を動かすときの印などは、その要素に対して付ける
        setTranslate(cur.x + m.x, cur.y + m.y, sel);
      }
    } finally { selected = keep.selected; ctlEl = keep.ctlEl; }
    renderAll(); updateBoxes();
    setStatus('整列しました。保存すると CSS に書き込みます（元に戻すのは ⌘Z / Ctrl+Z）。', 'ok');
  }
  // 範囲で選んだ要素をクリック：選び直さずに「基準の要素」にする（整列の基準）
  function pickAlignKey(e) {
    const hit = multiSel.filter(x => document.contains(x) && x.contains(e.target));
    if (!hit.length) return false;
    const area = x => { const r = x.getBoundingClientRect(); return r.width * r.height; };
    alignKey = hit.reduce((a, b) => area(b) < area(a) ? b : a); alignBase = 'key';
    renderAll(); updateBoxes();
    setStatus(`基準の要素にしました：${describe(alignKey)}（整列で、これを動かさずにそろえます）`, 'ok');
    return true;
  }
  function alignControl() {
    const els = multiSel.filter(e => document.contains(e)), key = alignKeyEl();
    const sel = h('select', { title: '基準にする要素（選んだ要素をクリックしても決められます）' }, els.map((e, i) => h('option', { value: i, selected: e === key }, `${i + 1}. ${describe(e)}`)));
    sel.onchange = () => { alignKey = els[+sel.value]; alignBase = 'key'; renderAll(); updateBoxes(); };
    const base = (k, l, t) => h('button', { class: alignBase === k ? 'on' : '', title: t, onclick: () => { alignBase = k; renderAll(); updateBoxes(); } }, l);
    const btn = (op, l, t, dis) => h('button', { class: 'btn', title: t, disabled: !!dis, onclick: () => alignDo(op) }, l);
    return h('div', { class: 'alignbox' },
      h('h4', {}, '整列'),
      h('div', { class: 'seg' }, base('sel', '選択範囲', '選んだ全体を囲む四角を基準にする'), base('key', '基準の要素', '1つの要素を基準にして、そのほかをそろえる（基準は動かない）'), base('parent', '親要素', '親要素の中（余白の内側）を基準にする')),
      h('div', { class: 'ctl', style: 'grid-template-columns:70px 1fr' }, h('div', { class: 'lab' }, '基準の要素'), sel),
      h('div', { class: 'alignbtns' },
        btn('left', '左揃え', '左端をそろえる'), btn('hcenter', '左右中央', '横の中央をそろえる'), btn('right', '右揃え', '右端をそろえる'),
        btn('top', '上揃え', '上端をそろえる'), btn('vcenter', '上下中央', '縦の中央をそろえる'), btn('bottom', '下揃え', '下端をそろえる'),
        btn('hdist', '横に等間隔', '両端の要素は動かさず、間を同じ間隔にする（3つ以上）', els.length < 3), btn('vdist', '縦に等間隔', '両端の要素は動かさず、間を同じ間隔にする（3つ以上）', els.length < 3)),
      h('div', { class: 'hint', style: 'font-size:10px' }, '基準の要素は、選んだ要素をクリックしても決められます（赤い枠＝基準）。'));
  }
  function groupMulti() {
    if (!isMulti()) return false;
    const g = { id: Date.now().toString(36), name: `グループ${groups.length + 1}`, color: GROUP_COLORS[groups.length % GROUP_COLORS.length], members: [] };
    groups.push(g);
    const before = multiSelector();
    g.members.push(...multiSel.map(uniqueSelector));
    moveRules(before, groupSelector(g), g.name);
    multiSel = []; scope = 'g:' + g.id;
    applyLive(); saveGroups(); renderAll(); updateBoxes();
    setStatus(`「${g.name}」としてグループにしました（名前はグループタブで変えられます）。`, 'ok');
    return true;
  }
  // Delete / Backspace：選んでいる要素を HTML から消して、その場で保存する（バックアップは data/backup/。⌘Z で戻せる）。HTML の中で特定できないときだけ、display:none をルールに入れて保存する
  function deleteSelected() {
    const multi = isMulti() && multiSel.some(e => document.contains(e));   // 範囲選択（複数）も消せる
    if (!multi && (!selected || !document.contains(selected))) return false;
    const sel = multi && !scopeGroup() ? multiSelector() : currentSelector();
    if (!sel) return false;
    let els = [];
    try { els = [...document.querySelectorAll(sel)].filter(e => e !== hostEl && !hostEl.contains(e)); } catch {}
    if (!els.length) return false;
    const pageArea = Math.max(document.documentElement.scrollWidth, PW.innerWidth) * Math.max(document.documentElement.scrollHeight, PW.innerHeight);
    const big = els.some(e => /^(BODY|MAIN|HTML)$/i.test(e.tagName) || (() => { const r = e.getBoundingClientRect(); return r.width * r.height > pageArea / 2; })());
    if (big) { setStatus('大きなまとまりは Delete では消せません（AI に頼んでください）', 'err'); return true; }
    const g = scopeGroup();
    const n = isMulti() ? multiSel.length : g ? g.members.length : 0;
    const what = g ? `グループ「${g.name}」の${n}個` : n ? `${n}個` : '選んだ要素';
    removeEls(els, sel, g, what);
    return true;
  }
  const htmlLocator = el => { const par = el.parentElement, path = par ? bodyPath(par) : null; return path && par ? { path: [...path, [...par.children].indexOf(el)], tag: el.tagName, parentTags: [...par.children].map(c => c.tagName), id: el.id || '' } : null; };
  async function removeCall(els, label) {
    const items = els.map(htmlLocator);
    if (items.some(x => !x)) return { applied: false, reason: 'この要素の場所を数えられません' };
    try {
      const res = await fetch(API + '/__tuner/remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ author: authorInput.value.trim(), page: pagePath(), label, items }) });
      return await res.json();
    } catch (e) { return { applied: false, reason: '通信できませんでした' }; }
  }
  async function removeEls(els, sel, g, what) {
    clearSelection(true);   // 消えた要素に枠が残らないように、先に選択を外す
    setStatus(`${what}を消しています…`);
    const label = describe(els[0]) + (els.length > 1 ? ` ほか${els.length - 1}個` : '');
    const res = await removeCall(els, label);
    if (res.applied) {
      const spots = els.map(e => ({ e, p: e.parentNode, next: e.nextSibling }));
      const detach = () => spots.forEach(x => x.e.remove());
      const attach = () => [...spots].reverse().forEach(x => { if (x.p) x.p.insertBefore(x.e, x.next && x.next.parentNode === x.p ? x.next : null); });
      detach();
      let token = res.undoToken;
      pushAction(() => {   // ⌘Z：画面に戻して、HTML もバックアップから戻す
        attach();
        fetch(API + '/__tuner/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ undoToken: token, page: pagePath() }) }).then(r => r.json()).then(j => {
          if (j.applied) setStatus(`${what}を元に戻しました（HTML も戻しました）。`, 'ok');
          else setStatus('画面には戻しましたが、HTML は戻せませんでした：' + (j.reason || '') + '（AI に頼んでください）', 'err');
        }).catch(() => setStatus('画面には戻しましたが、HTML を戻せませんでした（サーバーに届きません）。', 'err'));
        updateBoxes();
      }, async () => {      // やり直し：もう一度 HTML から消す
        detach();
        const r2 = await removeCall(els, label);
        if (r2.applied) { token = r2.undoToken; setStatus(`${what}をもう一度消しました（HTML から消して保存済み）。`, 'ok'); }
        else setStatus('画面からは消しましたが、HTML からは消せませんでした：' + (r2.reason || ''), 'err');
        updateBoxes();
      });
      setStatus(`${what}を削除しました（HTMLから消して保存済み。⌘Z で戻せます）`, 'ok');
      updateBoxes();
      return;
    }
    // HTML から消せないとき：display:none を書いて、その場で保存する
    pushHistory();
    for (const m of ['pc', 'sp']) if (rules[m][sel] && rules[m][sel].display) { delete rules[m][sel].display; if (!Object.keys(rules[m][sel]).length) delete rules[m][sel]; }
    const r = rules.all[sel] = rules.all[sel] || {};
    r.display = 'none';
    r.__del = { at: new Date().toISOString() };
    if (g) r.__group = g.name;
    applyLive();
    renderAll(); updateBoxes();
    setStatus(`${what}を非表示にしました（HTML では特定できなかったため、${res.reason || ''}）。保存します…`, 'ok');
    await save();
    if (!isDirty()) setStatus(`${what}を非表示にして保存しました（HTML からは消えていません。${res.reason || ''}）。⌘Z で画面は戻せますが、保存済みの分は保存し直してください。`, 'ok');
  }
  // 選択を外す。選んだときに指示欄へ入った【…】の印と紫の枠もまとめて外す（自分で書いた文字は残す）
  function clearSelection(noPush = false) {
    if (!noPush && (selected || multiSel.length)) pushSel();
    selected = null; multiSel = []; scope = 'one'; childTrail = [];
    if (chatRefs.length) {
      for (const ta of new Set([$('.asktext'), chatTa].filter(x => x && x.isConnected))) {
        let v = ta.value;
        for (const r of chatRefs) v = v.replace(r.mark, '');
        if (v !== ta.value) { ta.value = v.replace(/^\s+$/, ''); ta.dispatchEvent(new Event('input')); }
      }
      chatRefs = []; refSeq = 0; renderChatRefs();
    }
    if (rangeMode) { rangeMode = false; rangeStart = null; document.documentElement.style.cursor = ''; document.documentElement.style.userSelect = ''; $('.rangebox').style.display = 'none'; }
    hoverBox.style.display = 'none';
    renderAll(); updateBoxes();
  }
  function toggleSelecting(on = !selecting) {
    if (on) { setGroupAdding(false); if (pickingForChat) setPickingForChat(false); if (rangeMode) { rangeMode = false; $('.rangebox').style.display = 'none'; } }
    setSelecting(on);
    renderAll();
  }

  // ---------- 全体（トークン）タブ ----------
  // ---------- このページで使っている色（全体タブ）：色ごとにまとめて、1か所変えるとページ全体で変わる ----------
  const palHi = [];   // マウスを当てた色の使われている場所を囲む枠
  function paletteScan() {
    const map = new Map();   // computed の色 → 使われている所 [{ el, ps, prop }]
    const add = (c, el, ps, prop) => {
      if (!c || c === 'none' || /^rgba\([^)]*,\s*0\)$/.test(c) || c === 'transparent' || !/^rgba?\(/.test(c)) return;
      (map.get(c) || map.set(c, []).get(c)).push({ el, ps, prop });
    };
    const SHAPES = /^(svg|path|circle|rect|line|polyline|polygon|ellipse|g|use)$/i;
    for (const el of document.body.querySelectorAll('*')) {
      if (el === hostEl || hostEl.contains(el) || el.closest('.__dt-dropped') || SKIP_TAGS.test(el.tagName) && !SHAPES.test(el.tagName)) continue;
      for (const ps of ['', '::before', '::after']) {
        const cs = gcs(el, ps || null);
        if (ps && (cs.content === 'none' || cs.content === 'normal' || cs.display === 'none')) continue;
        if (!ps && (cs.display === 'none' || cs.visibility === 'hidden')) continue;
        if ((ps || [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) && (ps ? cs.content !== '""' && cs.content !== "''" : true)) add(cs.color, el, ps, 'color');
        add(cs.backgroundColor, el, ps, 'background-color');
        for (const sd of ['top', 'right', 'bottom', 'left'])
          if (parseFloat(cs.getPropertyValue(`border-${sd}-width`)) > 0 && cs.getPropertyValue(`border-${sd}-style`) !== 'none') add(cs.getPropertyValue(`border-${sd}-color`), el, ps, `border-${sd}-color`);
        if (SHAPES.test(el.tagName) && !ps) { add(cs.fill, el, ps, 'fill'); add(cs.stroke, el, ps, 'stroke'); }
        if (cs.backgroundImage.includes('gradient(')) for (const c of gradColors(cs.backgroundImage)) add(c, el, ps, 'background-image');
      }
    }
    return [...map.entries()].map(([c, uses]) => ({ c, uses, hex: toHex(c), n: uses.length })).sort((a, b) => b.n - a.n);
  }
  // 色の「元」を調べる：同じ色になっている CSS 変数（:root のトークン、#peek などのセクションごとの変数）
  function paletteVars(hex) {
    const out = [], seen = new Set();
    const eachRule = (list, fn) => { for (const r of list) { if (r.cssRules && !r.selectorText) eachRule(r.cssRules, fn); else if (r.selectorText && r.style) fn(r); } };
    for (const sh of document.styleSheets) {
      if (sh.ownerNode && sh.ownerNode.id === '__dt-live') continue;
      try {
        eachRule(sh.cssRules, r => {
          for (let i = 0; i < r.style.length; i++) {
            const k = r.style[i];
            if (!k.startsWith('--')) continue;
            let node = null; try { node = document.querySelector(r.selectorText); } catch {}
            if (!node) continue;
            const v = gcs(node).getPropertyValue(k).trim();
            if (!/^(#|rgb|hsl)/i.test(v) || normHex(v) !== hex) continue;
            const key = k + '@' + r.selectorText;
            if (seen.has(key)) continue; seen.add(key);
            out.push({ name: k, selector: r.selectorText, root: node === document.documentElement && tokens.some(t => t.name === k) });
          }
        });
      } catch {}
    }
    return out;
  }
  // 変える手順を作る（色を変え始めたときに1回だけ）。変数があれば変数、残りは使っている要素ごとに上書き
  function palettePlan(item) {
    const vars = paletteVars(item.hex);
    // 変数を仮の色にして、それでも元の色のままの使い方（直に書かれた色）だけを拾う
    const tmp = document.createElement('style');
    tmp.textContent = vars.map(v => `${v.root ? ':root' : v.selector}{${v.name}:#010203 !important}`).join('\n');
    document.head.append(tmp);
    const literal = item.uses.filter(u => gcs(u.el, u.ps || null).getPropertyValue(u.prop === 'background-image' ? 'background-image' : u.prop) .includes(item.c));
    tmp.remove();
    // 同じクラスの要素がすべて同じ使い方なら、クラスのセレクタでまとめて書く
    const groups = new Map();
    for (const u of literal) {
      const k = u.prop + '|' + u.ps;
      (groups.get(k) || groups.set(k, { prop: u.prop, ps: u.ps, els: new Set() }).get(k)).els.add(u.el);
    }
    const writes = [];
    for (const g of groups.values()) {
      const used = new Set(), sels = [];
      for (const el of g.els) {
        if (used.has(el)) continue;
        const cls = classSelector(el);
        const all = cls ? [...document.querySelectorAll(cls)] : [];
        const same = cls && all.length > 1 && all.every(x => g.els.has(x));
        if (same) { all.forEach(x => used.add(x)); sels.push({ sel: cls, el }); }
        else { used.add(el); sels.push({ sel: uniqueSelector(el), el }); }
      }
      for (const { sel, el } of sels) writes.push({ prop: g.prop, ps: g.ps, sel, el, cur: item.c });
    }
    return { vars, writes };
  }
  function paletteApply(plan, v) {
    const m0 = media; media = 'all';   // 「PC・SP共通」に書く
    try {
      for (const x of plan.vars) {
        if (x.root) { pushHistory(); tokenValues[x.name] = v; applyLive(); } else setProp(x.name, v, x.selector);
      }
      for (const w of plan.writes) {
        const sel = w.ps ? pseudoSel(w.sel, w.ps) : w.sel;
        if (w.prop === 'background-image') {
          const now = gcs(w.el, w.ps || null).backgroundImage, next = now.split(w.cur).join(v);
          if (next !== now) { setProp('background-image', next, sel); w.cur = cssColor(v); }
        } else setProp(w.prop, v, sel);
      }
    } finally { media = m0; }
  }
  function palHighlight(item) {
    palHiClear();
    const wrap = $('.gboxes');
    const seen = new Set();
    for (const u of item.uses) {
      if (seen.has(u.el) || seen.size > 400) continue; seen.add(u.el);
      const r = u.el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const b = h('div', { class: 'gbox', style: `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;--gc:#e5484d` });
      palHi.push(b); wrap.append(b);
    }
  }
  const palHiClear = () => { while (palHi.length) palHi.pop().remove(); };
  function paletteBlock() {
    const items = paletteScan();
    const det = h('details', { class: 'grp', open: true }, h('summary', {}, h('span', { class: 'gname' }, 'このページで使っている色'), h('span', { class: 'gprev' }, `${items.length}色`)));
    const wrap = h('div', { class: 'palette' });
    for (const it of items.slice(0, 60)) {
      let plan = null;
      const pick = h('input', { type: 'color', value: it.hex, title: '色を変えると、この色が使われているところがページ全体で変わります（変数があれば変数を変えます）' });
      pick.addEventListener('input', () => {
        if (!plan) plan = palettePlan(it);
        paletteApply(plan, pick.value);
        hex.textContent = al ? `${pick.value} ·${al}` : pick.value;
        setStatus(`この色を ${pick.value} に変えています（${it.n}か所）。保存すると CSS に書き込みます。`, 'ok');
      });
      pick.addEventListener('change', () => { plan = null; renderAll(); });
      const al = (it.c.match(/^rgba\([^)]*,\s*([\d.]+)\)$/) || [])[1];
      const hex = h('span', { class: 'phex', title: it.c }, al ? `${it.hex} ·${al}` : it.hex);
      const sw = h('label', { class: 'psw' }, pick, hex, h('b', {}, `${it.n}`));
      sw.addEventListener('mouseenter', () => palHighlight(it)); sw.addEventListener('mouseleave', palHiClear);
      wrap.append(sw);
    }
    det.append(wrap);
    return det;
  }

  function renderTokens() {
    main.append(paletteBlock());
    if (!tokens.length) {
      main.append(h('div', { class: 'warn', html:
        `トークンファイル <code>${esc(config.tokens)}</code> に <code>:root { --変数: 値; }</code> が見つかりません。<br>` +
        `AI に「design-tuner を導入して」と頼むと、今のCSSから自動で作ってくれます。` }));
      return;
    }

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
    { sec: '背景・形', prop: 'border-color', label: '枠線の色', type: 'color', tok: 'color' },
    { sec: '背景・形', prop: 'border-width', label: '枠線の太さ', type: 'length', opt: { max: 20, step: 0.5 }, hint: '0.5px ずつ。↑↓キーでも変えられます' },
    { sec: '背景・形', prop: 'border-style', label: '枠線の種類', type: 'select', options: ['none', 'solid', 'dashed', 'dotted', 'double'] },
    { sec: '背景・形', prop: 'stroke', label: '線の色（図）', type: 'color', tok: 'color', when: (cs, el) => !!el.closest('svg') },
    { sec: '背景・形', prop: 'fill', label: '塗り（図）', type: 'color', tok: 'color', when: (cs, el) => !!el.closest('svg') },
    { sec: '背景・形', prop: 'border-radius', label: '角丸', type: 'length', tok: 'length' },
    { sec: '背景・形', prop: 'width', label: '幅', type: 'length', opt: { max: 1200 } },
    { sec: '背景・形', prop: 'height', label: '高さ', type: 'length', opt: { max: 1200 }, when: (cs, el) => isNoText(el) },
    { sec: '背景・形', prop: 'max-width', label: '最大幅', type: 'length', opt: { max: 1600 } },
  ];
  const SIDES = ['top', 'right', 'bottom', 'left'];
  const QUICK = ['font-size', 'width', 'line-height'];
  // 画像・動画・図など文字を持たない要素では、文字の項目（フォント・文字サイズ・色・行間など）を出さない
  const MEDIA_TAGS = /^(IMG|PICTURE|SVG|VIDEO|CANVAS|IFRAME|OBJECT|EMBED)$/i;
  const isNoText = el => MEDIA_TAGS.test(el.tagName) ||
    (!(el.textContent || '').trim() && !!el.querySelector('img, picture, svg, video, canvas, iframe'));

  // ---------- 位置をずらす（position: relative でずらすのと同じ見た目。CSS の translate を使う） ----------
  let moving = false;
  let moveRefs = null;
  const parseTranslate = v => {
    const [a, b] = String(v || '').trim().split(/\s+/);
    const x = parseNum(a || '0'), y = parseNum(b || '0');
    return { x: x ? x.n : 0, y: y ? y.n : 0 };
  };
  function setTranslate(x, y, sel, keepFields = false) {
    cleanPulse(3000, false);
    setProp('translate', x === 0 && y === 0 ? '' : `${round(x)}px ${round(y)}px`, sel);
    // 消しても、ページ自身の CSS の translate が残るときは 0 と明示する（反転・回転と同じ考え方）
    if (x === 0 && y === 0 && selected && gcs(selected).translate !== 'none' && gcs(selected).translate !== '0px') setProp('translate', '0px 0px', sel);
    // 移動は見た目の確認用（translate）。保存すると AI への「位置の反映」依頼になり、AI がレスポンシブを保つ形で本体CSSに直す
    const r = rules[media][sel];
    if (r) { if (r.translate) r.__move = { vw: PW.innerWidth, x: round(x), y: round(y) }; else delete r.__move; }
    // 文字の一部（span など display:inline）は translate が効かないので、動かすときだけ inline-block にする（自動で付けた印を残す）
    const mark = rr => (rr && rr.__auto || []).find(a => a.src === sel && a.props.includes('display') && a.kind === 'move');
    if (r && r.translate) {
      if (!mark(r) && r.display == null && ctlEl && gcs(ctlEl).display === 'inline') {
        r.display = 'inline-block';
        (r.__auto = r.__auto || []).push({ src: sel, props: ['display'], kind: 'move', note: `${describe(ctlEl)} を動かすため inline-block にする（文字の一部は translate が効かないため）` });
        applyLive();
      }
    } else {
      const rr = rules[media][sel];
      const m = mark(rr);
      if (m) {
        delete rr.display;
        rr.__auto = rr.__auto.filter(a => a !== m); if (!rr.__auto.length) delete rr.__auto;
        if (!Object.keys(rr).some(k => !k.startsWith('__'))) delete rules[media][sel];
        applyLive();
      }
    }
    if (moveRefs) {
      if (!keepFields) { moveRefs.xi.value = round(x) + 'px'; moveRefs.yi.value = round(y) + 'px'; }
      moveRefs.row.classList.toggle('changed', !!(x || y));
    }
  }
  function moveBy(dx, dy) {
    const sel = dragSelector();
    if (!sel) return;
    const { x, y } = parseTranslate(ruleFor(media, sel).translate);
    setTranslate(x + dx, y + dy, sel);
  }
  // ---------- 重なり順（z-index）。position が static のままだと効かないので relative にする ----------
  // 「見た目で重なっている相手」を調べて、その相手より後ろ／前になる値にする（兄弟の z-index だけ見ると、別の入れ物の中のカードや飾りの上に残ってしまう）
  const isCtx = n => { const c = gcs(n); return (c.position !== 'static' && c.zIndex !== 'auto') || parseFloat(c.opacity) < 1 || c.transform !== 'none' || c.filter !== 'none' || c.isolation === 'isolate' || c.mixBlendMode !== 'normal' || /fixed|sticky/.test(c.position); };
  const zNum = c => { const z = parseInt(c.zIndex, 10); return isNaN(z) ? 0 : z; };
  function zPeers(el) {   // [{ lvl, what }]：重なっている相手の重なりの高さ（0＝位置指定あり・z-index なし、-0.5＝位置指定なしで何か描いているもの）
    const r = el.getBoundingClientRect(), out = [];
    const hit = b => Math.min(r.right, b.left + b.width) - Math.max(r.left, b.left) > 2 && Math.min(r.bottom, b.top + b.height) - Math.max(r.top, b.top) > 2;
    const lca = P => { let a = P; while (a && !a.contains(el)) a = a.parentElement; return a; };
    const movable = a => { for (let n = el; n && n !== a; n = n.parentElement) if (n !== el && isCtx(n)) return false; return true; };   // el より上に別の重なりの単位があると、el の z-index では動かせない
    const lvlOf = (P, a) => {
      let top = null;
      for (let n = P; n && n !== a; n = n.parentElement) if (isCtx(n)) top = n;   // いちばん外側の「重なりの単位」
      if (top) return zNum(gcs(top));
      const c = gcs(P);
      if (c.position !== 'static') return zNum(c);
      return null;
    };
    const paints = (P, c) => /^(IMG|SVG|VIDEO|CANVAS|PICTURE|IFRAME)$/i.test(P.tagName) || (c.backgroundColor !== 'rgba(0, 0, 0, 0)' && c.backgroundColor !== 'transparent') || c.backgroundImage !== 'none' || ['Top', 'Left'].some(sd => parseFloat(c['border' + sd + 'Width']) > 0 && c['border' + sd + 'Style'] !== 'none') || [...P.childNodes].some(nd => nd.nodeType === 3 && nd.textContent.trim());
    for (const P of document.body.querySelectorAll('*')) {
      if (P === el || el.contains(P) || P.contains(el) || hostEl.contains(P) || SKIP_TAGS.test(P.tagName) || P.closest('.__dt-dropped')) continue;
      const pc = gcs(P);
      if (pc.display === 'none' || pc.visibility === 'hidden' || pc.opacity === '0') continue;
      const a = lca(P);
      if (!a || !movable(a)) continue;
      const pr = P.getBoundingClientRect();
      if (pr.width && pr.height && hit({ left: pr.left, top: pr.top, width: pr.width, height: pr.height })) {
        const lv = lvlOf(P, a);
        if (lv != null) out.push({ lvl: lv, what: P });
        else if (paints(P, pc)) out.push({ lvl: -0.5, what: P });
      }
      for (const ps of ['::before', '::after']) {   // 飾り（矢印など）も相手にする
        const c = gcs(P, ps);
        if (c.content === 'none' || c.content === 'normal' || c.display === 'none' || !/absolute|fixed/.test(c.position)) continue;
        const b = psBox(P, ps); if (!b || !hit(b)) continue;
        const lv = lvlOf(P, a);
        let top = null; for (let n = P; n && n !== a; n = n.parentElement) if (isCtx(n)) top = n;
        out.push({ lvl: top ? zNum(gcs(top)) : zNum(c), what: P });
      }
    }
    return out;
  }
  function setZ(sel, mode) {
    const el = ctlEl;
    if (!el) return;
    const cs = gcs(el);
    const z = zNum(cs);
    const lv = zPeers(el).map(x => x.lvl);
    const below = n => Number.isInteger(n) ? n - 1 : Math.floor(n), above = n => Number.isInteger(n) ? n + 1 : Math.ceil(n);
    let t;
    if (lv.length) {
      if (mode === 'bottom') t = Math.min(z, below(Math.min(...lv)));
      else if (mode === 'top') t = Math.max(z, above(Math.max(...lv)));
      else if (mode === 'down') { const r = lv.filter(n => n <= z); t = r.length ? below(Math.max(...r)) : z - 1; }
      else { const r = lv.filter(n => n >= z); t = r.length ? above(Math.min(...r)) : z + 1; }
    } else {
      const others = [...(el.parentElement ? el.parentElement.children : [])].filter(x => x !== el).map(x => parseInt(gcs(x).zIndex)).filter(n => !isNaN(n));
      t = mode === 'up' ? z + 1 : mode === 'down' ? z - 1 : mode === 'top' ? Math.max(z, 0, ...others) + 1 : Math.min(z, 0, ...others) - 1;
    }
    if (cs.position === 'static') setProp('position', 'relative', sel);
    // マイナスにすると、重なりの単位（stacking context）が無いかぎり、入れ物の背景（セクションの色など）より後ろに隠れてしまう。入れ物に isolation:isolate を付けて、その中だけで後ろにする
    const par = el.parentElement;
    if (t < 0 && par && par !== document.body && par !== document.documentElement && !isCtx(par)) { try { setProp('isolation', 'isolate', uniqueSelector(par)); } catch {} }
    setProp('z-index', String(t), sel);
    setStatus(`重なり順を ${t} にしました（大きいほど前）。${lv.length ? '重なっている物を見て決めました。' : ''}`, 'ok');
    renderAll(); updateBoxes();
  }
  function zControl(sel) {
    const cur = ruleFor(media, sel)['z-index'];
    const shown = cur != null ? cur : (ctlEl ? gcs(ctlEl).zIndex : 'auto');
    const b = (label, mode, title) => h('button', { class: 'btn small', title, onclick: () => setZ(sel, mode) }, label);
    const reset = h('button', { class: 'reset', title: '重なり順の調整を消す', onclick: () => { setProp('z-index', '', sel); if (ruleFor(media, sel).position === 'relative') setProp('position', '', sel); try { const par = ctlEl && ctlEl.parentElement; if (par) { const ps = uniqueSelector(par); if (ruleFor(media, ps).isolation === 'isolate') setProp('isolation', '', ps); } } catch {} renderAll(); } }, '↺');
    return h('div', { class: 'ctl' + (cur != null ? ' changed' : '') },
      h('div', { class: 'lab', title: '大きいほど前に出ます' }, '重なり順', h('small', {}, `z-index：${shown}`)),
      h('div', { class: 'in', style: 'flex-wrap:wrap;gap:4px' },
        b('最背面', 'bottom', 'いちばん後ろへ（Ctrl+Shift+[）'), b('背面へ', 'down', '1つ後ろへ（Ctrl+[）'),
        b('前面へ', 'up', '1つ前へ（Ctrl+]）'), b('最前面', 'top', 'いちばん前へ（Ctrl+Shift+]）')),
      reset);
  }
  function moveControl(sel) {
    const { x, y } = parseTranslate(ruleFor(media, sel).translate);
    const xi = h('input', { type: 'text', value: x + 'px', title: '横（右がプラス）' });
    const yi = h('input', { type: 'text', value: y + 'px', title: '縦（下がプラス）' });
    // 空欄は 0（元の位置）。打っている途中もその都度反映し、欄を離れたら「0px」のように整える
    const val = v => (String(v).trim() === '' ? 0 : (parseNum(v) ? parseNum(v).n : null));
    const commit = (live = false) => {
      const a = val(xi.value), b = val(yi.value);
      if (a === null || b === null) return;   // 「-」だけなど、打っている途中
      setTranslate(a, b, sel, live);
    };
    for (const i of [xi, yi]) {
      i.addEventListener('input', () => commit(true));
      i.addEventListener('change', () => commit(false));
      i.addEventListener('keydown', e => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        const n = parseNum(i.value) || { n: 0 };
        e.preventDefault();
        i.value = round(n.n + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)) + 'px';
        commit();
      });
    }
    const row = h('div', { class: 'ctl' + (x || y ? ' changed' : '') },
      h('div', { class: 'lab' }, '元の位置からのずれ', h('small', {}, 'translate')),
      h('div', { class: 'in move' }, h('span', {}, '横'), xi, h('span', {}, '縦'), yi),
      h('button', { class: 'reset', title: 'ずらしを消す', onclick: () => setTranslate(0, 0, sel) }, '↺'));
    moveRefs = { xi, yi, row };
    return h('div', {}, row, h('div', { class: 'hint', style: 'font-size:10px;margin:0 0 4px' },
      '選んだ要素は、そのままドラッグや←→↑↓キー（Shiftで10px）で動かせます。保存すると、AI がどの画面幅でも崩れない形に直します。'));
  }
  const ruleFor = (m, sel) => ({ ...((handed[m] && handed[m][sel]) || {}), ...((rules[m] && rules[m][sel]) || {}) });
  // 枠線が見えている辺（太さがあって none でない最初の辺。なければ上）
  const borderSide = cs => ['top', 'right', 'bottom', 'left'].find(sd => parseFloat(cs.getPropertyValue(`border-${sd}-width`)) > 0 && cs.getPropertyValue(`border-${sd}-style`) !== 'none') || 'top';
  const hasBorder = cs => ['top', 'right', 'bottom', 'left'].some(sd => parseFloat(cs.getPropertyValue(`border-${sd}-width`)) > 0 && cs.getPropertyValue(`border-${sd}-style`) !== 'none' && !/rgba\([^)]*,\s*0\)$/.test(cs.getPropertyValue(`border-${sd}-color`)));
  // 選んだ要素が flex／grid で並んだものの1つなら、その並び（親）の gap を変える欄。四角どうしのすき間はこの親の値で決まる

  // 並びの間隔（flex/grid ではなく、ふつうに縦に積んだ四角どうし）：兄弟どうしの border box の間を測り、あとの兄弟の margin-top に書く
  const gapTwins = [];
  function marginGapRow(refEl) {
    let container = refEl.parentElement, base = refEl;
    // 入れ物（ol/ul/div）そのものを選んでいるときは、その中の同じ種類の子を見本にする
    const kids = el => [...el.children].filter(c => !SKIP_TAGS.test(c.tagName) && c !== hostEl);
    if (kids(refEl).length >= 2 && kids(refEl).every(c => c.tagName === kids(refEl)[0].tagName) && !/flex|grid/.test(gcs(refEl).display)) { container = refEl; base = kids(refEl)[0]; }
    if (!container || container === document.body || hostEl.contains(container)) return null;
    const cls = classSelector(base);
    let sibSel;
    try { sibSel = cls && container.querySelectorAll(':scope > ' + cls).length >= 2 ? cls : uniqueSelector(container) + ' > ' + base.tagName.toLowerCase(); } catch { return null; }
    let list = []; try { list = [...document.querySelectorAll(sibSel)].filter(x => x.parentElement === container); } catch { return null; }
    list = list.filter(x => gcs(x).display !== 'none' && !/^inline$/.test(gcs(x).display) && !/absolute|fixed/.test(gcs(x).position));
    if (list.length < 2) return null;
    // 窓（スマホ・iPad）で選んだ対象なら、窓の中の兄弟で測る
    let mlist = list;
    if (pvView && pvOpen && media === pvView.cls && pvView.v.col && pvView.el.isConnected) {
      try { mlist = [...pvView.el.ownerDocument.querySelectorAll(sibSel)].filter(x => x.parentElement && x.parentElement.children.length >= 2).filter(x => getComputedStyle(x).display !== 'none'); } catch {}
      if (mlist.length < 2) mlist = list;
    }
    const gaps = []; for (let i = 1; i < mlist.length; i++) gaps.push(mlist[i].getBoundingClientRect().top - mlist[i - 1].getBoundingClientRect().bottom);
    const v = Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length * 10) / 10;
    const adj = `${sibSel} + ${sibSel}`, notLast = `${sibSel}:not(:last-child)`;
    const own = ruleFor(media, adj)['margin-top'];
    const row = h('div', { class: 'ctl' + (own != null ? ' changed' : '') });
    const input = lengthInput((own != null ? own : v + 'px'), val => {
      if (val === '') { setProp('margin-top', '', adj); setProp('margin-bottom', '', notLast); row.classList.remove('changed'); }
      else {
        setProp('margin-top', val, adj);
        if (mlist.some(x => parseFloat(getComputedStyle(x).marginBottom) > 0)) setProp('margin-bottom', '0px', notLast);   // 間隔を前の兄弟の margin-bottom で作っていたら、そちらは 0 にして、ここで決めた値だけが効くように
        row.classList.add('changed');
      }
      for (const t of gapTwins) if (t.input !== input) t.input.setValue(val);
      updateBoxes();
    }, { max: 200 });
    const reset = h('button', { class: 'reset', title: 'この調整を消す', onclick: () => { setProp('margin-top', '', adj); setProp('margin-bottom', '', notLast); renderAll(); } }, '×');
    row.append(h('div', { class: 'lab', title: `縦に並んだ四角どうしのすき間（${adj} の margin-top）` }, '並びの間隔（四角どうし）', h('small', {}, 'margin-top・兄弟')), h('div', { class: 'in' }, input, reset));
    gapTwins.push({ input });
    return row;
  }

  // ---------- 枠線・塗りつぶし・影の あり／なし（ワンタッチ）。なし＝打ち消す指定を書く（色・太さは残すので、あり に戻すと元どおり） ----------
  function onoffRow(sel, el, ps = '') {
    const cs = ps ? getComputedStyle(el, ps) : gcs(el);
    const none = c => c === 'rgba(0, 0, 0, 0)' || c === 'transparent';
    const borderOn = hasBorder(cs);
    const fillOn = !none(cs.backgroundColor) || (!ps && /gradient\(/.test(cs.backgroundImage));
    const shadowOn = cs.boxShadow && cs.boxShadow !== 'none';
    const cur = () => ps ? getComputedStyle(el, ps) : gcs(el);
    const own = p => ruleFor(media, sel)[p];
    // 要素自身に枠線がなく、見える枠が ::before / ::after（中身が空・position:absolute・要素をほぼ覆う）にあるとき（見出しの枠など）は、その飾りの枠線を対象にする
    let framePs = '', frameOff = false;
    if (!ps && !borderOn && own('border-style') !== 'none' && el.getBoundingClientRect) {   // 要素自身の枠線を なし にした直後は、要素のほうを優先（あり に戻せるように）
      const er = el.getBoundingClientRect();
      for (const q of ['::before', '::after']) {
        const pc = getComputedStyle(el, q);
        if (!/^["']{2}$/.test(pc.content) || !/absolute|fixed/.test(pc.position) || pc.display === 'none') continue;
        const off = ruleFor(media, pseudoSel(sel, q))['border-style'] === 'none';
        if (!hasBorder(pc) && !off) continue;
        if (parseFloat(pc.width) >= er.width * 0.7 && parseFloat(pc.height) >= er.height * 0.7) { framePs = q; frameOff = off; break; }
      }
    }
    const btn = (label, on, fn, note = '') => h('button', { class: 'btn' + (on ? ' on' : ''), title: `${label}を${on ? 'なしにする' : 'ありにする'}${note}`, onclick: () => { fn(); renderAll(); updateBoxes(); } }, `${label}：${on ? 'あり' : 'なし'}`);
    return h('div', { class: 'ctl onoff' }, h('div', { class: 'lab' }, 'あり／なし'), h('div', { class: 'in shin' },
      btn('枠線', framePs ? !frameOff : borderOn, () => {
        if (framePs) { setProp('border-style', frameOff ? '' : 'none', pseudoSel(sel, framePs)); return; }   // 見える枠は飾り（::before / ::after）の枠線
        if (borderOn) { setProp('border-style', 'none', sel); return; }
        if (own('border-style') === 'none') setProp('border-style', '', sel);
        if (!hasBorder(cur())) setProp('border', `2px solid ${tokens.some(t => t.name === '--mn-navy') ? 'var(--mn-navy)' : 'currentColor'}`, sel);
      }, framePs ? `（見えている枠は飾り ${framePs} の枠線です）` : ''),
      btn('塗りつぶし', fillOn, () => {
        if (fillOn) { setProp('background-color', 'transparent', sel); if (!ps && /gradient\(/.test(cs.backgroundImage)) setProp('background-image', 'none', sel); return; }   // 図形の画像（url）は消さない
        if (own('background-color') === 'transparent') setProp('background-color', '', sel);
        if (own('background-image') === 'none') setProp('background-image', '', sel);
        const c = cur();
        if (none(c.backgroundColor) && !/gradient\(/.test(c.backgroundImage)) setProp('background-color', '#ffffff', sel);
      }),
      btn('影', !!shadowOn, () => {
        if (shadowOn) { setProp('box-shadow', 'none', sel); return; }
        if (own('box-shadow') === 'none') setProp('box-shadow', '', sel);
        const c = cur(); if (!c.boxShadow || c.boxShadow === 'none') setProp('box-shadow', '0px 6px 18px rgba(0, 0, 0, 0.16)', sel);
      })));
  }
  // ---------- 線の太さ（吹き出しの線など、細い線として使っている飾り ::before / ::after）。線の向きに合わせて height か width、枠線だけの線は border-*-width を変える ----------
  const LINE_MAX = 12;
  function lineInfo(el, ps) {
    if (!el || !document.contains(el)) return null;
    const cs = gcs(el, ps);
    if (cs.content === 'none' || cs.content === 'normal' || cs.display === 'none') return null;
    const none = c => c === 'rgba(0, 0, 0, 0)' || c === 'transparent';
    const sides = ['top', 'right', 'bottom', 'left'].filter(sd => parseFloat(cs.getPropertyValue(`border-${sd}-width`)) > 0 && cs.getPropertyValue(`border-${sd}-style`) !== 'none');
    if (sides.length && none(cs.backgroundColor) && cs.backgroundImage === 'none') return { props: sides.map(sd => `border-${sd}-width`), v: parseFloat(cs.getPropertyValue(`border-${sides[0]}-width`)) };
    const w = parseFloat(cs.width), hh = parseFloat(cs.height);
    if (!(w > 0) && !(hh > 0)) return null;
    if (hh > 0 && hh <= 6 && w > 3 * hh) return { props: ['height'], v: hh };
    if (w > 0 && w <= 6 && hh > 3 * w) return { props: ['width'], v: w };
    return null;
  }
  const lineTwins = [];
  function lineThickRow(label, targets) {   // targets: [{ psel, info }]
    const own = media => targets.some(t => t.info.props.some(p => ruleFor(media, t.psel)[p] != null));
    const row = h('div', { class: 'ctl' + (own(media) ? ' changed' : '') });
    const i = h('input', { type: 'number', min: 0.5, max: LINE_MAX, step: 0.5, value: Math.round(targets[0].info.v * 100) / 100 });
    i.addEventListener('input', () => {
      const v = parseFloat(i.value); if (isNaN(v)) return;
      const nv = Math.max(0.5, Math.min(LINE_MAX, v));
      for (const t of targets) for (const p of t.info.props) setProp(p, nv + 'px', t.psel);
      row.classList.add('changed'); updateBoxes();
    });
    const reset = h('button', { class: 'reset', title: '線の太さを元に戻す', onclick: () => { for (const t of targets) for (const p of t.info.props) setProp(p, '', t.psel); renderAll(); updateBoxes(); } }, '×');
    row.append(h('div', { class: 'lab', title: '細い線として使っている飾りの太さ（線の向きに合わせて height か width、枠線の線なら枠線の太さ）' }, label, h('small', {}, targets[0].info.props[0])), h('div', { class: 'in shin' }, h('label', { class: 'shn' }, 'px', i)), reset);
    return row;
  }
  function lineHostRow(sel, el) {   // 文字などを選んだとき：その ::before / ::after の線をまとめて
    if (!el || isMulti()) return null;
    const targets = [];
    for (const ps of ['::before', '::after']) { const info = lineInfo(el, ps); if (info) targets.push({ psel: pseudoSel(sel, ps), info }); }
    return targets.length ? lineThickRow('飾りの線の太さ', targets) : null;
  }
  function linePseudoRow(psel, host, ps) {
    const info = lineInfo(host, ps);
    return info ? lineThickRow('線の太さ', [{ psel, info }]) : null;
  }

  // ---------- SVGの色（インラインSVG・<img src=*.svg>・図形の背景に使った .svg）。画像は「マスク」で形を残して色だけ変える ----------
  const SVG_SHAPES = 'path,circle,rect,ellipse,polygon,polyline,line';
  const SVG_MASK_KEYS = ['background-color', 'background-image', '-webkit-mask-image', 'mask-image', '-webkit-mask-repeat', 'mask-repeat', '-webkit-mask-position', 'mask-position', '-webkit-mask-size', 'mask-size', 'object-fit', 'object-position'];
  const svgUrlOf = v => { const m = String(v || '').match(/url\(["']?([^"')]+)["']?\)/); return m && /\.svg([?#]|$)/i.test(m[1]) ? m[1] : ''; };
  const svgCssUrl = u => {   // tuner.css の置き場所からの相対パス（../assets/img/x.svg）。サブフォルダに置いても動く
    try {
      const abs = new URL(u, document.baseURI), base = new URL(cssBaseUrl());
      if (abs.origin !== base.origin) return abs.href;
      const a = base.pathname.split('/').slice(0, -1), b = abs.pathname.split('/');
      let i = 0; while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
      return '../'.repeat(a.length - i) + b.slice(i).join('/') + abs.search;
    } catch { return u; }
  };
  function svgColorRow(sel, el, ps = '') {
    if (!el || isMulti() || !document.contains(el)) return null;
    const own = ruleFor(media, sel);
    const masked = !!(own['mask-image'] || own['-webkit-mask-image']);
    const isImg = !ps && el.tagName === 'IMG';
    const inline = !ps && !isImg && !!el.closest('svg');
    let src = '';
    if (masked) { src = svgUrlOf(own['mask-image'] || own['-webkit-mask-image']); try { src = new URL(src, cssBaseUrl()).href; } catch {} }
    else if (ps) src = svgUrlOf(getComputedStyle(el, ps).backgroundImage);
    else if (isImg) src = svgUrlOf(`url(${el.currentSrc || el.src})`);
    if (!inline && !src) return null;
    const cs = ps ? getComputedStyle(el, ps) : gcs(el);
    const key = 'svgc' + ps;
    delete bgTwins[key];
    let targets = [], cur;
    if (inline) {
      const tag = el.tagName.toLowerCase();
      if (/^(svg|g|use|symbol|defs)$/.test(tag)) targets = [...el.querySelectorAll(SVG_SHAPES)].slice(0, 60).map(d => ({ d, sel: uniqueSelector(d) }));
      else targets = [{ d: el, sel }];
      const t0 = targets.find(t => { const c = gcs(t.d); return (c.fill && c.fill !== 'none' && !c.fill.startsWith('url(')) || (c.stroke && c.stroke !== 'none' && !c.stroke.startsWith('url(')); });
      if (!t0) return null;
      const c0 = gcs(t0.d); cur = toHex(c0.fill && c0.fill !== 'none' ? c0.fill : c0.stroke);
    } else cur = toHex(masked ? (own['background-color'] || cs.backgroundColor) : cs.color);
    const apply = v => {
      if (inline) {
        for (const t of targets) { const c = gcs(t.d); if (c.fill && c.fill !== 'none' && !c.fill.startsWith('url(')) setProp('fill', v, t.sel); if (c.stroke && c.stroke !== 'none' && !c.stroke.startsWith('url(')) setProp('stroke', v, t.sel); }
        return;
      }
      const u = `url("${svgCssUrl(src)}")`;
      if (!masked && !(own['mask-image'])) {   // 初めて色を付けるとき、もとの置き方（大きさ・位置）をマスクに引き継ぐ
        const sz = ps ? (['contain', 'cover', '100% 100%'].includes(cs.backgroundSize) ? cs.backgroundSize : 'contain') : (/^(contain|cover)$/.test(cs.objectFit) ? cs.objectFit : 'contain');
        setProp('mask-size', sz, sel); setProp('-webkit-mask-size', sz, sel);
        const pos = ps ? cs.backgroundPosition : 'center'; setProp('mask-position', pos, sel); setProp('-webkit-mask-position', pos, sel);
        setProp('mask-repeat', 'no-repeat', sel); setProp('-webkit-mask-repeat', 'no-repeat', sel);
        if (ps) setProp('background-image', 'none', sel); else { setProp('object-fit', 'none', sel); setProp('object-position', '-99999px 0', sel); }
      }
      setProp('mask-image', u, sel); setProp('-webkit-mask-image', u, sel);
      setProp('background-color', v, sel);
    };
    const row = colorRow('SVGの色', inline ? 'fill / stroke' : 'mask + background-color', cur, apply, key);
    row.querySelector('.lab').title = inline ? '図の塗り（fill）と線（stroke）をまとめて同じ色にします（なし のところは そのまま）' : '線画・単色のSVG画像の形はそのままに、色だけ変えます';
    const changed = inline ? targets.some(t => ruleFor(media, t.sel).fill != null || ruleFor(media, t.sel).stroke != null) : masked;
    row.classList.toggle('changed', changed);
    row.append(h('button', { class: 'reset', title: 'SVGの色を元に戻す', onclick: () => {
      if (inline) for (const t of targets) { setProp('fill', '', t.sel); setProp('stroke', '', t.sel); }
      else for (const k of SVG_MASK_KEYS) setProp(k, '', sel);
      renderAll(); updateBoxes();
    } }, '×'));
    return row;
  }
  function parentGapRow(refEl) {
    if (refEl && !/flex|grid/.test(gcs(refEl).display) && [...refEl.children].filter(c => !SKIP_TAGS.test(c.tagName)).length >= 2) { const r = marginGapRow(refEl); if (r) return r; }
    const parent = refEl && refEl.parentElement;
    if (!parent || parent === document.body || hostEl.contains(parent)) return null;
    const pcs = gcs(parent);
    if (!/flex|grid/.test(pcs.display)) return marginGapRow(refEl);   // flex/grid でない入れ物は、並んだ兄弟の margin で間隔を作っている
    if (parent.children.length < 2) return null;
    let psel; try { psel = uniqueSelector(parent); } catch { return null; }
    const own = ruleFor(media, psel).gap;
    const v = own != null ? own : (pcs.rowGap !== 'normal' ? pcs.rowGap : pcs.columnGap);
    const row = h('div', { class: 'ctl' + (own != null ? ' changed' : '') });
    const input = lengthInput(v, val => { setProp('gap', val, psel); row.classList.toggle('changed', val !== ''); }, { max: 200 });
    const reset = h('button', { class: 'reset', title: 'この調整を消す', onclick: () => { setProp('gap', '', psel); renderAll(); } }, '×');
    row.append(h('div', { class: 'lab', title: '並んでいる四角どうしのすき間（この要素の入れ物の gap）' }, '並びの間隔（四角どうし）', h('small', {}, 'gap・親')), h('div', { class: 'in' }, input), reset);
    return row;
  }
  function getVal(prop, sel) {
    const own = ruleFor(media, sel)[prop];
    if (FONT_ALL.includes(prop) && ruleFor('all', sel)[prop] != null) return { v: ruleFor('all', sel)[prop], set: true };
    if (own != null) return { v: own, set: true };
    if (media !== 'all' && ruleFor('all', sel)[prop] != null) return { v: ruleFor('all', sel)[prop], set: false };
    const cs = psOk() && ctlEl === selected ? getComputedStyle(selected, selPs) : gcs(ctlEl);   // 図形（飾り）を選んでいるときは、飾りの値
    let v = cs.getPropertyValue(prop);
    if (prop === 'color' || prop === 'background-color') v = cs.getPropertyValue(prop) === 'rgba(0, 0, 0, 0)' ? 'transparent' : toHex(v);
    if (prop === 'font-family') v = v.split(',').slice(0, 2).join(',');
    if (prop === 'border-color') v = toHex(cs.getPropertyValue('border-' + borderSide(cs) + '-color'));   // 4辺の色が違うこともあるので、見えている辺の色
    if (prop === 'border-width') v = cs.getPropertyValue('border-' + borderSide(cs) + '-width');
    if (prop === 'border-style') v = cs.getPropertyValue('border-' + borderSide(cs) + '-style');
    if ((prop === 'stroke' || prop === 'fill') && v && v !== 'none' && !v.startsWith('url(')) v = toHex(v);
    return { v, set: false };
  }
  // フォントの種類・太さ・スタイルは、「PCだけ／SPだけ」のどちらを選んでいても、いつも PC・SP 共通（all）に書く。同じ要素の幅別の古い指定は消す（残ると共通の値に勝ってしまうため）
  const FONT_ALL = ['font-family', 'font-weight', 'font-style'];
  function setProp(prop, value, sel) {
    cleanPulse(3000, prop !== 'translate');
    pushHistory();
    if (FONT_ALL.includes(prop)) for (const m of ['pc', 'sp']) {
      const rr = rules[m][sel];
      if (rr && prop in rr) { delete rr[prop]; if (!Object.keys(rr).some(k => !k.startsWith('__'))) delete rules[m][sel]; }
    }
    const bucket = FONT_ALL.includes(prop) ? rules.all : rules[media];
    const r = bucket[sel] = bucket[sel] || {};
    if (value === '' || value == null) delete r[prop]; else r[prop] = value;
    if (prop === 'display') delete r.__del;   // 表示を自分で変えたら「Delete で消した」印は外す
    if (ctlGroup && sel === groupSelector(ctlGroup)) r.__group = ctlGroup.name;   // tuner.css に「どのグループへの調整か」を残す
    if (!Object.keys(r).some(k => !k.startsWith('__'))) delete bucket[sel];
    applyLive();
    if (WIDTH_PROPS.includes(prop)) widenFor(sel);
    // 拡大した写真（clip-path で切り取り中）の角丸を変えたら、切り取りの角も合わせる
    if (/^border(-[a-z]+)*-radius$/.test(prop)) { let el = null; try { el = document.querySelector(sel); } catch {} const z = el && zoomOf(el); if (z) setImgZoom(el, sel, z.k, z.tx, z.ty); }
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
    const el = ctlEl;
    const own = ruleFor(media, sel);
    // 指定した幅（width があれば width、無ければ min-width / max-width）
    const want = [own.width, own['min-width'], own['max-width']].map(v => parseNum(v || '')).find(p => p && p.u === 'px');
    if (!el || !want) { renderAutoBox(sel); return; }
    const W = want.n;
    const label = ctlGroup ? `グループ「${ctlGroup.name}」` : simple(el);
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
    const mw = gcs(el).maxWidth;
    if (mw !== 'none' && parseFloat(mw) < W) add(sel, { 'max-width': 'none' }, `${label} の幅を ${W}px にするため、最大幅を外す`);
    // 2) 親が狭い → 足りる所まで順に広げる
    const sideMargins = e => { const cs = gcs(e); const l = px(cs, 'marginLeft'), r = px(cs, 'marginRight'); return l === r ? 0 : l + r; };   // 左右同じ＝中央寄せの auto とみなす
    let need = W + sideMargins(el);
    const limit = document.documentElement.clientWidth;
    for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const cs = gcs(a);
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
      ...items.map(([s, t]) => h('div', {}, h('span', { title: s }, describeSel(s)), ' … ', t)),
      h('div', { class: 'hint' }, 'AI が本体CSSに統合するとき、この意図に合う形に整えます。')));
    if (autoWarn) { box.append(h('div', { class: 'warn' }, autoWarn)); autoWarn = ''; }
  }

  function moveTool() {
    return h('button', { class: 'movebtn' + (moving ? ' on' : ''), title: '選んだ要素をドラッグや←→↑↓キー（Shiftで10px）で動かす',
      onclick: () => { moving = !moving; renderAll(); } },
      h('span', { class: 'mvico' }, '✥'), moving ? '移動 ON（ドラッグ・←→↑↓で動かす）' : '移動');
  }
  function renderElement() {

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
      slideInfo(selected) ? h('div', { class: 'nav2', title: '自動で切り替わるスライダーの中を選んでいます。選んでいる間はこのスライドで止めています（選択を外すと動き出します）' },
        h('button', { class: 'btn', onclick: () => stepSlide(-1) }, '◀ 前のスライド'),
        h('button', { class: 'btn', onclick: () => stepSlide(1) }, `次のスライド ▶（${slideInfo(selected).index + 1}/${slideInfo(selected).sibs.length}）`)) : '',
      h('div', { class: 'ename', title: sel }, h('b', {}, kindOf(selected)), snippetOf(selected) ? `「${snippetOf(selected)}」` : ''),
      // 高さを2行に固定（押すたびに下のボタンの位置が変わらないように）。全文はマウスを当てると出る
      isMulti() ? h('div', { class: 'selcode place', title: multiSel.map(describe).join(' / ') }, `範囲で選んだ ${multiSel.length}個をまとめて調整中：${multiSel.slice(0, 4).map(e => kindOf(e)).join('・')}${multiSel.length > 4 ? '…' : ''}`)
      : scopeGroup() ? h('div', { class: 'gnote selcode', style: `--gc:${scopeGroup().color}` }, h('i', { class: 'gdot' }), ` グループ「${scopeGroup().name}」（${count(groupSelector(scopeGroup()))}個）をまとめて変えています（「この要素だけ」で切り替え）`)
        : scope === 'class' && clsSel && n > 1 ? h('div', { class: 'gnote selcode', title: clsSel }, `同じ見出し（${n}個）をまとめて変えています（「この要素だけ」で切り替え）`)
        : h('div', { class: 'selcode place', title: sel }, placeOf(selected))));

    if (psOk() && !isMulti()) { renderPseudoPanel(sel); return; }
    const opts = h('div', { class: 'opts' });
    const segScope = h('div', { class: 'seg' },
      h('button', { class: scope === 'one' ? 'on' : '', onclick: () => { setScope('one'); renderAll(); updateBoxes(); } }, 'この要素だけ'),
      h('button', { class: scope === 'class' ? 'on' : '', disabled: !clsSel, title: clsSel ? clsSel : 'クラスが無い要素です',
        onclick: () => { setScope('class'); renderAll(); updateBoxes(); } }, clsSel ? `同じ種類すべて（${n}個）` : '同じ種類すべて'));
    const segMedia = h('div', { class: 'seg' },
      ...[['all', 'PC・SP共通'], ['pc', 'PCだけ'], ['sp', 'SPだけ']].map(([k, l]) =>
        h('button', { class: media === k ? 'on' : '', onclick: () => setMedia(k) }, l)));
    if (isMulti()) {
      // 範囲で選んだ要素：まとめて調整。グループとして残すこともできる
      opts.append(h('div', { class: 'seg' },
        h('button', { class: 'on' }, `範囲で選んだ ${multiSel.length}個`),
        h('button', { onclick: () => { scope = 'one'; multiSel = []; renderAll(); updateBoxes(); } }, '1つ目だけにする')));
      opts.append(h('button', { class: 'btn', title: '選んだ要素の文字をコピーします（⌘C / Ctrl+C でも）', onclick: () => copySelectedText() }, 'テキストをコピー'));
      opts.append(h('button', { class: 'btn', title: '範囲で選んだ要素をグループにまとめます（⌘G / Ctrl+G でも）', onclick: () => groupMulti() }, 'この範囲をグループにする'));
      opts.append(segMedia);
      main.append(opts);
      main.append(alignControl());
      renderControls(sel, selected, { label: `範囲で選んだ ${multiSel.length}個` });
      return;
    }
    opts.append(segScope);
    // この要素が入っているグループ → 「同じグループ」でグループ全体をまとめて選ぶ
    const isMember = g => g.members.some(m => { try { return selected.matches(m); } catch { return false; } });
    const mine = groups.filter(isMember);
    if (mine.length) {
      opts.append(h('div', { class: 'seg gseg' }, mine.map(g => h('button', {
        class: scope === 'g:' + g.id ? 'on' : '', style: `--gc:${g.color}`,
        onclick: () => { setScope(scope === 'g:' + g.id ? 'one' : 'g:' + g.id); renderAll(); updateBoxes(); },
      }, h('i', { class: 'gdot' }), `同じグループ「${g.name}」（${g.members.length}個）`))));
    }
    // まだ入っていないグループに入れる
    const others = groups.filter(g => !isMember(g));
    const addSel = h('select', { class: 'gaddsel' }, h('option', { value: '' }, 'グループに入れる…'),
      others.map(g => h('option', { value: g.id }, `「${g.name}」に入れる`)), h('option', { value: '__new' }, '＋ 新しいグループを作って入れる'));
    addSel.addEventListener('change', () => {
      const v = addSel.value;
      if (!v) return;
      const member = (scope === 'class' && classSelector(selected)) || uniqueSelector(selected);
      let g = groups.find(x => x.id === v);
      if (v === '__new') {
        g = { id: Date.now().toString(36), name: `グループ${groups.length + 1}`, color: GROUP_COLORS[groups.length % GROUP_COLORS.length], members: [] };
        groups.push(g);
      }
      scope = 'g:' + g.id;
      changeMembers(g, list => list.push(member));
    });
    opts.append(addSel);
    opts.append(segMedia);
    main.append(opts);
    // 中の文字が別の大きさ・色になっている（親の調整が見た目に出ない）ときだけ案内する
    const pcs = gcs(selected);
    const textEls = [...selected.querySelectorAll('*')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
    const overridden = textEls.some(e => { const c = gcs(e); return c.fontSize !== pcs.fontSize || c.color !== pcs.color; });
    if (overridden)
      main.append(h('div', { class: 'warn' }, '文字はこの要素の中の別の要素に入っています。文字の大きさや色を変えても見た目が変わらないときは、文字を直接クリックして選んでください。'));
    const vw = PW.innerWidth;
    const pvSeen = pvOpen && pvShown().find(v => v.loaded && (v.w >= bp() ? 'pc' : 'sp') === media);
    if (media !== 'all' && pvSeen && (vw >= bp() ? 'pc' : 'sp') !== media) main.append(h('div', { class: 'hint', style: 'font-size:11px;margin:4px 0' }, `${media === 'sp' ? 'SP' : 'PC'}だけの調整は、右の${pvSeen.name}表示（${pvSeen.w}px）で確認できます`));
    else if (media === 'sp' && vw >= bp()) main.append(h('div', { class: 'warn' }, `「SPだけ」の調整は画面幅 ${bp() - 1}px 以下で見えます。今は ${vw}px なので、DevTools のスマホ表示などで確認してください。`));
    else if (media === 'pc' && vw < bp()) main.append(h('div', { class: 'warn' }, `「PCだけ」の調整は画面幅 ${bp()}px 以上で見えます。`));

    const sg = scopeGroup();
    renderControls(sel, selected, sg
      ? { group: sg, label: `グループ「${sg.name}」（${sg.members.length}個）` }
      : { label: `<${selected.tagName.toLowerCase()}> ${(selected.textContent || '').trim().slice(0, 40)}` });
  }

  // 調整項目一式（要素タブとグループタブで共通）。sel：書き込むセレクタ、refEl：今の値を読む見本の要素
  let ctlEl = null, ctlSel = null, ctlGroup = null;
  function renderControls(sel, refEl, ctx = {}) {
    ctlEl = refEl; ctlSel = sel; ctlGroup = ctx.group || null;
    const cs = gcs(refEl);
    // 同じ項目が「よく使う」と下のまとまりの両方にあるので、片方を変えたらもう片方も揃える
    const twins = {};
    const propRow = p => {
      const { v, set } = getVal(p.prop, sel);
      const row = h('div', { class: 'ctl' + (set ? ' changed' : '') });
      let input;
      const change = val => {
        if (p.prop === 'border-width') {   // border-left:0 のように、わざと太さ0の辺はそのまま（見えている辺だけ変える）
          const sides = ['top', 'right', 'bottom', 'left'].filter(sd => parseFloat(cs.getPropertyValue(`border-${sd}-width`)) > 0);
          for (const sd of (sides.length ? sides : ['top', 'right', 'bottom', 'left'])) setProp(`border-${sd}-width`, val, sel);
        } else setProp(p.prop, val, sel);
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
      const reset = h('button', { class: 'reset', title: 'この調整を消す', onclick: () => { setProp(p.prop, '', sel); if (p.prop === 'border-width') for (const sd of ['top', 'right', 'bottom', 'left']) setProp(`border-${sd}-width`, '', sel); renderAll(); } }, '↺');
      row.append(h('div', { class: 'lab', title: p.hint || '' }, p.label, h('small', {}, p.prop), FONT_ALL.includes(p.prop) ? h('small', { title: 'PCだけ・SPだけのどちらを選んでいても、すべての画面幅に反映します' }, 'フォント・太さは PC・SP 共通で保存します') : null), h('div', { class: 'in' }, input, tokSel), reset);
      (twins[p.prop] = twins[p.prop] || []).push({ input, row });
      return row;
    };

    // よく使うもの（下のまとまりにも同じ項目があります）。画像などは文字の項目を除き、幅・高さ
    const noText = isNoText(refEl);
    main.append(h('h4', { class: 'quick' }, 'よく使う'));
    if (!ctx.group || true) main.append(onoffRow(sel, selected && !isMulti() ? selected : refEl));
    { const sr = svgColorRow(sel, selected && !isMulti() ? selected : refEl); if (sr) main.append(sr); }
    for (const name of noText ? ['width', 'height', ...(MEDIA_TAGS.test(refEl.tagName) || hasBg(refEl) ? ['border-radius'] : [])] : QUICK) main.append(propRow(PROPS.find(p => p.prop === name)));   // 写真は角丸もすぐ出す
    if (hasBorder(selected && !isMulti() ? gcs(selected) : cs)) { main.append(propRow(PROPS.find(p => p.prop === 'border-color'))); main.append(propRow(PROPS.find(p => p.prop === 'border-width'))); }   // 枠線が見えている要素は、枠線の色・太さもすぐ出す
    if (/flex|grid/.test(cs.display)) main.append(propRow(PROPS.find(p => p.prop === 'gap')));   // 並べる入れ物なら、中の間隔もすぐ出す
    gapTwins.length = 0;
    { const pg = parentGapRow(refEl); if (pg) main.append(pg); }   // 並んだ四角の1つを選んだときは、親の間隔（gap）を変える欄
    main.append(bgExtras(sel, refEl, true));
    main.append(markerBlock(sel, refEl, true));
    { const lr = lineHostRow(sel, selected && !isMulti() ? selected : refEl); if (lr) main.append(lr); }
    { const ro = reorderRow(); if (ro) main.append(ro); }
    main.append(shadowBlock(sel, refEl, true));   // 影が見えているときは、よく使うにも出す   // 背景がグラデーション・飾り（::before/::after）のときだけ、よく使うにも出す
    if (!ctx.group && !isMulti() && canCrop(refEl)) main.append(zoomControl(sel, refEl));
    main.append(flipControl(sel));
    main.append(rotateControl(sel));
    main.append(moveControl(sel));
    main.append(zControl(sel));

    let sec = null;
    for (const p of PROPS) {
      if (noText && p.sec === '文字') continue;
      if (p.when && !p.when(cs, refEl)) continue;
      if (p.sec !== sec) { sec = p.sec; main.append(h('h4', {}, sec)); if (sec === '背景・形') main.append(onoffRow(sel, selected && !isMulti() ? selected : refEl));
      if (sec === '余白') { const pg2 = parentGapRow(refEl); if (pg2) main.append(pg2); } }   // 並びの間隔は、余白のまとまりにも出す
      if (p.type === 'box') { main.append(boxControl(p, sel)); continue; }
      main.append(propRow(p));
      if (p.prop === 'color') main.append(markerBlock(sel, refEl, false));
      if (p.prop === 'background-color') { main.append(bgExtras(sel, refEl, false)); main.append(shadowBlock(sel, refEl, false)); }
    }
    main.append(h('div', { class: 'autobox' }));
    renderAutoBox(sel);
    const r = ruleFor(media, sel);
    if (Object.keys(r).length) {
      main.append(h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: () => {
        pushHistory(); clearAuto(sel); delete rules[media][sel]; lastPush = 0; applyLive(); renderAll();
      } }, `${ctx.group ? 'このグループ' : 'この要素'}の調整をすべて消す（${media === 'all' ? '共通' : media.toUpperCase()}）`)));
    }

  }

  // ---------- 背景色が「ほかのもの」で描かれているとき：グラデーションの各色・::before / ::after の背景色・上に重なっている旨のヒント ----------
  const bgTwins = {};   // 「よく使う」と下のまとまりの両方に同じ行が出るので、片方を変えたらもう片方も揃える
  const normHex = v => { try { return toHex(resolveVar(v)); } catch { return ''; } };
  const cssColor = v => { const t = document.createElement('span'); t.style.color = resolveVar(v); document.body.append(t); const c = gcs(t).color; t.remove(); return c; };   // 「#fde」などを computed の rgb(...) の形にする
  // 背景に使われている CSS 変数の名前（この要素にあたる規則の background / background-image の中の var(--名前)）
  function bgVarNames(el) {
    const names = new Set();
    const walk = list => {
      for (const r of list) {
        if (r.cssRules && !r.selectorText) { walk(r.cssRules); continue; }
        if (!r.selectorText || !r.cssText) continue;
        let ok = false; try { ok = el.matches(r.selectorText); } catch {}
        if (!ok) continue;
        for (const d of r.cssText.matchAll(/background(?:-image)?\s*:[^;}]*/g)) for (const v of d[0].matchAll(/var\(\s*(--[\w-]+)/g)) names.add(v[1]);
      }
    };
    for (const sh of document.styleSheets) {
      if (sh.ownerNode && sh.ownerNode.id === '__dt-live') continue;
      try { walk(sh.cssRules); } catch {}
    }
    return [...names];
  }
  // 疑似要素（::before / ::after）の枠線の色が、CSS 変数（自分か祖先が決めている。html・body は除く）から来ているとき、その変数と決めている要素を返す。
  // （var() の入った border は CSSOM から中身が読めないので、「値が枠線の色と同じ色の変数」を、近い要素から探す）
  function pseudoBorderVar(el, ps) {
    const pcs = gcs(el, ps), target = toHex(pcs.getPropertyValue(`border-${borderSide(pcs)}-color`));
    const eachRule = (list, fn) => { for (const r of list) { if (r.cssRules && !r.selectorText) eachRule(r.cssRules, fn); else if (r.selectorText) fn(r); } };
    const sheets = [...document.styleSheets].filter(sh => !(sh.ownerNode && sh.ownerNode.id === '__dt-live'));
    for (let node = el; node && node !== document.documentElement && node !== document.body; node = node.parentElement) {
      const ncs = gcs(node);
      let found = null;
      for (const sh of sheets) {
        try {
          eachRule(sh.cssRules, r => {
            if (found || !r.style) return;
            let ok = false; try { ok = node.matches(r.selectorText); } catch {}
            if (!ok) return;
            for (let i = 0; i < r.style.length; i++) {
              const k = r.style[i];
              if (!k.startsWith('--')) continue;
              const v = ncs.getPropertyValue(k).trim();
              if (/^(#|rgb|hsl)/i.test(v) && normHex(v) === target) { found = { name: k, node, value: v }; return; }
            }
          });
        } catch {}
        if (found) break;
      }
      if (found) return found;
    }
    return null;
  }
  // 「セレクタ」→「セレクタ::before」（カンマで並んでいるグループのセレクタも、1つずつに付ける）
  const pseudoSel = (sel, ps) => splitTop(sel).map(x => x + ps).join(', ');
  const gradColors = bg => {
    const out = [];
    if (!bg || bg === 'none') return out;
    for (const layer of splitTop(bg)) {
      if (!/gradient\(/.test(layer)) continue;
      for (const m of layer.matchAll(/rgba?\([^)]*\)/g)) if (!out.includes(m[0])) out.push(m[0]);
    }
    return out;
  };
  function colorRow(label, prop, value, change, key) {
    const row = h('div', { class: 'ctl' });
    const input = colorInput(value, v => { change(v); row.classList.add('changed'); for (const t of bgTwins[key] || []) if (t.input !== input) { t.input.setValue(v); t.row.classList.add('changed'); } });
    row.append(h('div', { class: 'lab' }, label, h('small', {}, prop)), h('div', { class: 'in' }, input, tokenSelect('color', v => { input.setValue(v); change(v); })));
    (bgTwins[key] = bgTwins[key] || []).push({ input, row });
    return row;
  }
  function bgExtras(sel, el, quick) {
    const box = h('div', {});
    if (!el || isMulti()) return box;
    if (selected && document.contains(selected) && selected !== el) el = selected;   // グループ・同じ種類すべてのときも、いま選んでいる要素の見た目を基準にする
    if (quick) for (const k of Object.keys(bgTwins)) delete bgTwins[k];
    const cs = gcs(el);
    const bg = cs.backgroundImage;
    const cols = gradColors(bg);
    const names = cols.length ? bgVarNames(el) : [];
    cols.forEach((c0, i) => {
      let cur = c0;
      // 色が CSS 変数から来ていれば、変数を変える（レイアウトはそのまま・同じ変数を使う所にも効く）。なければグラデーションの文字を書き換える
      const vname = names.find(n => { const v = cs.getPropertyValue(n); return /^\s*(#|rgb|hsl|[a-z]+\s*$)/i.test(v) && normHex(v) === toHex(c0); });
      const change = v => {
        if (vname) { setProp(vname, v, sel); return; }
        const now = gcs(el).backgroundImage, next = now.split(cur).join(v);
        if (next !== now) { setProp('background-image', next, sel); cur = cssColor(v); }
      };
      box.append(colorRow(`背景のグラデーションの色${i + 1}`, vname || 'background-image', toHex(c0), change, 'g' + i));
    });
    // ::before / ::after の飾りの背景
    for (const [ps, lab] of [['::before', '前の飾り'], ['::after', '後ろの飾り']]) {
      const pc = gcs(el, ps);
      if (pc.content === 'none' || pc.content === 'normal' || pc.display === 'none') continue;
      const psel = pseudoSel(sel, ps);
      if (pc.backgroundColor !== 'rgba(0, 0, 0, 0)' && pc.backgroundColor !== 'transparent')
        box.append(colorRow(`背景色（${lab}）`, ps, toHex(pc.backgroundColor), v => setProp('background-color', v, psel), 'p' + ps));
      if (hasBorder(pc)) {   // 疑似要素の枠線（白い見出しの枠線など）。色が CSS 変数から来ていて、「この要素だけ」を選んでいれば、その変数を決めている要素で変える
        const side = borderSide(pc), bc = pc.getPropertyValue(`border-${side}-color`);
        const pv = scope === 'one' ? pseudoBorderVar(el, ps) : null;
        const defSel = pv ? uniqueSelector(pv.node) : '';
        box.append(colorRow(`枠線の色（${lab}）`, pv ? `${pv.name}（${defSel}）` : `${ps} border-color`, toHex(bc),
          v => pv ? setProp(pv.name, v, defSel) : setProp('border-color', v, psel), 'pb' + ps));
      }
      gradColors(pc.backgroundImage).forEach((c0, i) => {
        let cur = c0;
        box.append(colorRow(`${lab}のグラデーションの色${i + 1}`, ps, toHex(c0), v => {
          const now = gcs(el, ps).backgroundImage, next = now.split(cur).join(v);
          if (next !== now) { setProp('background-image', next, psel); cur = cssColor(v); }
        }, 'pg' + ps + i));
      });
    }
    if (quick) { if (box.children.length) box.prepend(h('h4', { class: 'quick' }, '背景・枠線の色（グラデーション・飾り）')); return box; }
    // 背景色を決めても、上にグラデーション・画像が重なっていて見えないとき
    const hasColor = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent';
    const opaque = c => !/^rgba\(/.test(c) || /,\s*1\)$/.test(c);
    if (hasColor && cols.length && cols.every(opaque))
      box.prepend(h('div', { class: 'hint', style: 'font-size:10px;margin:0 0 4px' }, 'グラデーションが上に重なっているので、下の「背景のグラデーションの色」で変えてください'));
    else if (hasColor && /url\(/.test(bg)) box.prepend(h('div', { class: 'hint', style: 'font-size:10px;margin:0 0 4px' }, '背景の画像が上に重なっているので、背景色は透けている所だけに見えます'));
    return box;
  }



  // ---------- 文字の後ろ（マーカー・下線・波線・枠線）：種類を選ぶと、必要な CSS をまとめて書く。なし＝この調整で書いたものを消す ----------
  const markerTwins = [];
  const MK_PROPS = ['background-image', 'background-color', 'padding-left', 'padding-right', 'border-radius', 'box-decoration-break', '-webkit-box-decoration-break', 'border'];
  const MK_DECO = ['text-decoration-line', 'text-decoration-style', 'text-decoration-color', 'text-decoration-thickness', 'text-underline-offset'];
  function markerState(el) {
    const cs = getComputedStyle(el);
    const st = { type: 'none', hex: '#ffdeb9', pct: 38, thick: 2, offset: 3, padX: .2, radius: 0 };
    const bi = cs.backgroundImage;
    const gm = bi.match(/linear-gradient\([^,]*,?\s*(rgba?\([^)]*\)|transparent)\s+(\d+(?:\.\d+)?)%\s*,\s*(rgba?\([^)]*\))\s+[\d.]+%\)/);
    const pad = parseFloat(cs.paddingLeft) / (parseFloat(cs.fontSize) || 16);
    if (gm && /^(transparent|rgba\([^)]*,\s*0\))$/.test(gm[1])) { st.type = 'marker'; st.hex = toHex(gm[3]); st.pct = Math.round(100 - parseFloat(gm[2])); st.padX = Math.round(pad * 100) / 100; }
    else if (/underline/.test(cs.textDecorationLine) || [...el.children].some(c => /underline/.test(getComputedStyle(c).textDecorationLine))) {
      const c0 = /underline/.test(cs.textDecorationLine) ? cs : getComputedStyle([...el.children].find(c => /underline/.test(getComputedStyle(c).textDecorationLine)));
      st.type = /wavy/.test(c0.textDecorationStyle) ? 'wavy' : 'underline'; st.hex = toHex(c0.textDecorationColor); st.thick = parseFloat(c0.textDecorationThickness) || 2; st.offset = parseFloat(c0.textUnderlineOffset) || 3;
    }
    else if (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent' && /^inline/.test(cs.display)) { st.type = 'full'; st.hex = toHex(cs.backgroundColor); st.padX = Math.round(pad * 100) / 100; st.radius = parseFloat(cs.borderTopLeftRadius) || 0; }
    else if (/^inline/.test(cs.display) && parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') { st.type = 'box'; st.hex = toHex(cs.borderTopColor); st.thick = parseFloat(cs.borderTopWidth); st.padX = Math.round(pad * 100) / 100; st.radius = parseFloat(cs.borderTopLeftRadius) || 0; }
    return st;
  }
  function markerBlock(sel, el, quick) {
    const box = h('div', {});
    if (!el || isMulti()) return box;
    if (selected && document.contains(selected) && selected !== el) el = selected;
    // 行の途中だけ折り返さないための .nb（inline-block）を選んでいるときは、それを包む span（マーカーや下線が付いている側）を対象にする
    const par = el.parentElement;
    if (scope === 'one' && el.classList.contains('nb') && par && par.tagName === 'SPAN' && ![...par.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) { el = par; sel = uniqueSelector(par); }
    if (!([...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || el.querySelector('.nb'))) return box;
    if (quick) markerTwins.length = 0;
    const star = splitTop(sel).map(x => x.trim() + ' *').join(', ');
    const wrap = h('div', { class: 'markbox' });
    const self = { refresh: () => build() };
    markerTwins.push(self);
    const sync = () => { for (const t of markerTwins) if (t !== self) t.refresh(); };
    function build() {
      wrap.replaceChildren();
      const st = markerState(el);
      const clearAll = () => { for (const k of MK_PROPS) setProp(k, '', sel); for (const k of MK_DECO) { setProp(k, '', sel); setProp(k, '', star); } };
      const write = () => {
        const c = st.hex, br = st.type === 'full' || st.type === 'box' ? `${st.radius}px` : '';
        if (st.type === 'none') return;
        if (st.type === 'marker') {
          const x = 100 - st.pct;
          setProp('background-image', `linear-gradient(transparent ${x}%, ${c} ${x}%)`, sel); setProp('background-color', 'transparent', sel);
        } else if (st.type === 'full') { setProp('background-color', c, sel); setProp('background-image', 'none', sel); }
        if (st.type === 'marker' || st.type === 'full' || st.type === 'box') {
          setProp('padding-left', st.padX + 'em', sel); setProp('padding-right', st.padX + 'em', sel);
          setProp('box-decoration-break', 'clone', sel); setProp('-webkit-box-decoration-break', 'clone', sel);
          if (br) setProp('border-radius', br, sel);
        }
        if (st.type === 'box') setProp('border', `${st.thick}px solid ${c}`, sel);
        if (st.type === 'underline' || st.type === 'wavy') {
          for (const t of [sel, star]) {   // inline-block の子（.nb など）は親の下線が届かないので、子にも同じ指定を書く
            setProp('text-decoration-line', 'underline', t); setProp('text-decoration-style', st.type === 'wavy' ? 'wavy' : 'solid', t);
            setProp('text-decoration-color', c, t); setProp('text-decoration-thickness', st.thick + 'px', t); setProp('text-underline-offset', st.offset + 'px', t);
          }
        }
      };
      const pageHas = () => { const cs = getComputedStyle(el); return cs.backgroundImage !== 'none' || /underline/.test(cs.textDecorationLine) || parseFloat(cs.borderTopWidth) > 0 || (cs.backgroundColor !== 'rgba(0, 0, 0, 0)'); };
      const sets = h('select', {}, ...[['none', 'なし'], ['marker', '下の方にマーカー'], ['full', '全体マーカー（ぬりつぶし）'], ['underline', '下線'], ['wavy', '波線'], ['box', '枠線（文字を囲む）']].map(([v, l]) => h('option', { value: v }, l)));
      sets.value = st.type;
      sets.addEventListener('change', () => {
        clearAll(); st.type = sets.value;
        if (st.type === 'none') { if (pageHas()) { setProp('background-image', 'none', sel); setProp('background-color', 'transparent', sel); for (const t of [sel, star]) setProp('text-decoration-line', 'none', t); setProp('border', 'none', sel); } }
        else {
          if (st.type === 'full') st.padX = st.padX || .2;
          if (st.type !== 'marker' && st.type !== 'full' && /gradient\(/.test(getComputedStyle(el).backgroundImage)) setProp('background-image', 'none', sel);   // ページ自身のマーカーは、ほかの種類にしたら消す
          write();
        }
        build(); sync();
      });
      wrap.append(h('div', { class: 'ctl' }, h('div', { class: 'lab' }, '文字の後ろ', h('small', {}, 'マーカー・下線')), h('div', { class: 'in' }, sets)));
      if (st.type !== 'none') {
        const num = (lab, k, min, max, step) => {
          const i = h('input', { type: 'number', min, max, step, value: st[k] });
          i.addEventListener('input', () => { const v = parseFloat(i.value); if (isNaN(v)) return; st[k] = Math.max(min, Math.min(max, v)); write(); sync(); });
          return h('label', { class: 'shn' }, lab, i);
        };
        const colIn = colorInput(st.hex, v => { st.hex = toHex(resolveVar(v)); write(); sync(); });
        const fields = [];
        if (st.type === 'marker') fields.push(num('高さ%', 'pct', 10, 100, 1));
        if (st.type === 'underline' || st.type === 'wavy') fields.push(num('太さ', 'thick', 1, 12, 1), num('下げる', 'offset', 0, 20, 1));
        if (st.type === 'box') fields.push(num('太さ', 'thick', 1, 10, 1));
        if (st.type === 'marker' || st.type === 'full' || st.type === 'box') fields.push(num('左右余白em', 'padX', 0, 2, .05));
        if (st.type === 'full' || st.type === 'box') fields.push(num('角丸', 'radius', 0, 40, 1));
        wrap.append(h('div', { class: 'ctl' }, h('div', { class: 'lab' }, '色'), h('div', { class: 'in' }, colIn, tokenSelect('color', v => { colIn.setValue(v); st.hex = toHex(resolveVar(v)); write(); sync(); }))),
          h('div', { class: 'ctl' }, h('div', { class: 'lab' }, '太さ・余白'), h('div', { class: 'in shin' }, ...fields)));
      }
    }
    build();
    return wrap;
  }


  // ---------- 図形（::before / ::after で描かれた矢印・飾り）を選んで、位置・大きさ・回転・表示を直す ----------
  var selPs = null, selPsHost = null;   // 選んでいる飾りの種類（'::before' / '::after'）とその持ち主。var：起動途中の描き直しからも参照されるため
  const PS_LAB = { '::before': '前の飾り', '::after': '後ろの飾り' };
  function psOk() { return !!(selPs && selPsHost && selPsHost === selected && document.contains(selected)); }   // function：起動の途中の描き直しからも呼ばれるため
  const zIdx = el => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const z = parseInt(getComputedStyle(n).zIndex, 10); if (!isNaN(z)) return z; } return 0; };
  // 飾りに直接書かれている left/right/top/bottom/width/height（% や calc のまま）。図形を動かすとき、元の単位・向きを保つために使う
  function psSpec(el, ps) {
    const out = {};
    const eachRule = list => { for (const r of list) {
      if (r.cssRules && !r.selectorText) { try { if (!r.media || matchMedia(r.media.mediaText).matches) eachRule(r.cssRules); } catch {} continue; }
      if (!r.selectorText || !r.style) continue;
      for (const part of splitTop(r.selectorText)) {
        const m = part.match(/^(.*?)::?(before|after)$/); if (!m || '::' + m[2] !== ps) continue;
        let ok = false; try { ok = el.matches(m[1] || '*'); } catch {}
        if (!ok) continue;
        for (const k of ['left', 'right', 'top', 'bottom', 'width', 'height']) { const v = r.style.getPropertyValue(k); if (v) out[k] = v; }
      }
    } };
    for (const sh of document.styleSheets) { if (sh.ownerNode && sh.ownerNode.id === '__dt-live') continue; try { eachRule(sh.cssRules); } catch {} }
    return out;
  }
  // 飾り（position:absolute/fixed）の、画面上の四角（回転・移動を含む外枠）。l,t,w,h は回転前の位置と大きさ、cw/ch は基準になる入れ物の大きさ
  function psBox(el, ps) {
    const cs = getComputedStyle(el, ps);
    if (cs.content === 'none' || cs.content === 'normal' || cs.display === 'none') return null;
    if (cs.position !== 'absolute' && cs.position !== 'fixed') return null;
    const w = parseFloat(cs.width), hh = parseFloat(cs.height);
    if (!(w > 0 && hh > 0)) return null;
    let ox, oy, cw, ch;
    if (cs.position === 'fixed') { ox = 0; oy = 0; cw = PW.innerWidth; ch = PW.innerHeight; }
    else {
      let cb = el;
      while (cb && cb !== document.documentElement && getComputedStyle(cb).position === 'static') cb = cb.parentElement;
      if (!cb || cb === document.documentElement) { ox = -PW.scrollX; oy = -PW.scrollY; cw = document.documentElement.clientWidth; ch = PW.innerHeight; }
      else { const r = cb.getBoundingClientRect(); ox = r.left + cb.clientLeft; oy = r.top + cb.clientTop; cw = cb.clientWidth; ch = cb.clientHeight; }
    }
    const hr = el.getBoundingClientRect();
    let l = parseFloat(cs.left), t = parseFloat(cs.top);
    if (isNaN(l)) { const r = parseFloat(cs.right); l = isNaN(r) ? hr.left - ox : cw - r - w; }
    if (isNaN(t)) { const b = parseFloat(cs.bottom); t = isNaN(b) ? hr.top - oy : ch - b - hh; }
    l += parseFloat(cs.marginLeft) || 0; t += parseFloat(cs.marginTop) || 0;
    const [tox, toy] = (cs.transformOrigin || '').split(' ').map(parseFloat).map(x => isNaN(x) ? 0 : x);
    let m = null; const mm = cs.transform.match(/^matrix\(([^)]*)\)$/); if (mm) { const a = mm[1].split(',').map(parseFloat); m = { a: a[0], b: a[1], c: a[2], d: a[3], e: a[4], f: a[5] }; }
    const ang = (parseFloat(cs.rotate) || 0) * Math.PI / 180;
    const scl = (cs.scale && cs.scale !== 'none' ? cs.scale : '1').split(' ').map(parseFloat), sx = scl[0] || 1, sy = scl.length > 1 ? (scl[1] || 1) : sx;
    const tr = (cs.translate || '').split(' ').map(parseFloat).map(x => isNaN(x) ? 0 : x);
    const pts = [[0, 0], [w, 0], [w, hh], [0, hh]].map(([x, y]) => {
      let px = x - tox, py = y - toy;
      if (m) { const nx = m.a * px + m.c * py + m.e, ny = m.b * px + m.d * py + m.f; px = nx; py = ny; }
      px *= sx; py *= sy;
      if (ang) { const nx = px * Math.cos(ang) - py * Math.sin(ang), ny = px * Math.sin(ang) + py * Math.cos(ang); px = nx; py = ny; }
      return [ox + l + tox + px + (tr[0] || 0), oy + t + toy + py + (tr[1] || 0)];
    });
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return { left: Math.min(...xs), top: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys), l, t, w, h: hh, cw, ch, cs };
  }
  const psIsShape = cs => (cs.backgroundImage && cs.backgroundImage !== 'none') || (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent');
  // クリックした所にある図形（飾り）の候補。手前（z-index が大きい・後ろに書かれた）ほど前
  function psCands(e, anyKind) {
    const out = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (el === hostEl || hostEl.contains(el) || el.closest('.__dt-dropped') || SKIP_TAGS.test(el.tagName)) continue;
      for (const ps of ['::before', '::after']) {
        const cs = getComputedStyle(el, ps);
        if (cs.content === 'none' || cs.content === 'normal' || cs.position === 'static' || cs.position === 'relative') continue;
        if (!anyKind && !psIsShape(cs)) continue;
        if (anyKind && !psIsShape(cs) && !(parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderLeftWidth) > 0)) continue;
        const b = psBox(el, ps); if (!b) continue;
        if (e.clientX >= b.left && e.clientX <= b.left + b.width && e.clientY >= b.top && e.clientY <= b.top + b.height) { const oz = parseInt(cs.zIndex, 10), hr = el.getBoundingClientRect(); out.push({ el, ps, z: isNaN(oz) ? zIdx(el) : oz, small: b.width * b.height < 0.5 * Math.max(1, hr.width * hr.height) }); }
      }
    }
    return out.sort((a, b) => b.z - a.z || ((a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING) ? 1 : -1));
  }
  // ふつうのクリック：図形のほうが手前に描かれていて、クリックした先がその持ち主の中の文字・画像でなければ、図形を選ぶ
  function pickAtX(e) {
    const base = pickAt(e);
    const c = base && base.nodeType === 1 ? psCands(e, false).find(x => (x.el !== base || x.small) && (!x.el.contains(base) || x.small) && (x.z > zIdx(base) || (x.z === zIdx(base) && (base.compareDocumentPosition(x.el) & Node.DOCUMENT_POSITION_FOLLOWING)))) : null;
    return c ? { el: c.el, ps: c.ps } : { el: base, ps: null };
  }
  // ⌘＋クリック：図形（飾り）も含めて、重なっているものを手前から順に1つずつ奥へ
  function pickBehindX(e) {
    const list = [...psCands(e, true).map(c => ({ el: c.el, ps: c.ps })), ...stackAt(e).map(el => ({ el, ps: null }))];
    if (!list.length) return null;
    const at = list.findIndex(i => i.el === selected && (i.ps || null) === (psOk() ? selPs : null));
    const base = at >= 0 ? at : list.findIndex(i => !i.ps && i.el === pickAt(e));
    return list[(base + 1) % list.length];
  }
  const psImgName = (el, ps) => { const m = (getComputedStyle(el, ps).backgroundImage || '').match(/url\(["']?([^"')]+)["']?\)/); return m ? decodeURIComponent(m[1].split('/').pop().split('?')[0]) : ''; };
  const psDesc = (selector, ps, el) => { const img = psImgName(el, ps); return `${selector}（${PS_LAB[ps]}${img ? '：画像 ' + img : ''}）`; };
  // 位置を書く（元が right／bottom で書かれていればそちら、% で書かれていれば % のまま）
  function psPosWrite(axis, px, b, spec, psel) {
    const horiz = axis === 'x', size = horiz ? b.w : b.h, box = horiz ? b.cw : b.ch;
    const near = horiz ? 'left' : 'top', far = horiz ? 'right' : 'bottom';
    const useFar = spec[near] == null && spec[far] != null;
    const unitFrom = useFar ? spec[far] : spec[near];
    const val = useFar ? box - px - size : px;
    setProp(useFar ? far : near, /%$/.test(unitFrom || '') ? (Math.round(val / box * 10000) / 100) + '%' : Math.round(val * 10) / 10 + 'px', psel);
  }
  function psNudge(dx, dy) {
    cleanPulse(3000, false);
    const b = psBox(selected, selPs); if (!b) return;
    const psel = pseudoSel(currentSelector(), selPs), spec = psSpec(selected, selPs);
    if (dx) psPosWrite('x', b.l + dx, b, spec, psel);
    if (dy) psPosWrite('y', b.t + dy, b, spec, psel);
    updateBoxes();
  }
  function renderPseudoPanel(baseSel) {
    const host = selected, ps = selPs, lab = PS_LAB[ps], psel = pseudoSel(baseSel, ps);
    ctlEl = host; ctlSel = psel;
    const clsSel = classSelector(host), n = clsSel ? count(clsSel) : 0;
    main.append(h('div', { class: 'opts' }, h('div', { class: 'seg' },
      h('button', { class: scope === 'one' ? 'on' : '', onclick: () => { setScope('one'); renderAll(); updateBoxes(); } }, 'この1つだけ'),
      h('button', { class: scope === 'class' ? 'on' : '', disabled: !clsSel, onclick: () => { setScope('class'); renderAll(); updateBoxes(); } }, clsSel ? `同じ種類すべて（${n}個）` : '同じ種類すべて'))));
    main.append(mediaSeg());
    main.append(h('h4', { class: 'quick' }, `図形（${lab}）`), h('div', { class: 'hint', style: 'font-size:10px;word-break:break-all' }, psel));
    main.append(onoffRow(psel, host, ps));
    { const sr = svgColorRow(psel, host, ps); if (sr) main.append(sr); }
    { const lr = linePseudoRow(psel, host, ps); if (lr) main.append(lr); }
    const b = psBox(host, ps), cs = getComputedStyle(host, ps), spec = psSpec(host, ps);
    const hidden = cs.display === 'none';
    const row = (name, ...kids) => h('div', { class: 'ctl' }, h('div', { class: 'lab' }, name), h('div', { class: 'in shin' }, ...kids));
    const numIn = (label, val, min, max, step, onInput) => {
      const i = h('input', { type: 'number', min, max, step, value: val });
      i.addEventListener('input', () => { const v = parseFloat(i.value); if (isNaN(v)) return; onInput(Math.max(min, Math.min(max, v))); updateBoxes(); });
      return h('label', { class: 'shn' }, label, i);
    };
    main.append(h('div', { class: 'ctl' }, h('div', { class: 'lab' }, '表示'), h('div', { class: 'in' },
      h('button', { class: 'btn', onclick: () => { setProp('display', hidden ? '' : 'none', psel); renderAll(); updateBoxes(); } }, hidden ? '表示する' : '隠す'))));
    if (!b) { main.append(h('div', { class: 'hint' }, hidden ? '隠しています。「表示する」で戻せます。' : 'この飾りは position:absolute ではないため、位置・大きさの調整は出せません。')); }
    else {
      const farX = spec.left == null && spec.right != null, farY = spec.top == null && spec.bottom != null;
      main.append(row('位置', numIn(farX ? '右' : '左', Math.round((farX ? b.cw - b.l - b.w : b.l) * 10) / 10, -3000, 3000, 1, v => psPosWrite('x', farX ? b.cw - v - b.w : v, b, spec, psel)),
        numIn(farY ? '下' : '上', Math.round((farY ? b.ch - b.t - b.h : b.t) * 10) / 10, -3000, 3000, 1, v => psPosWrite('y', farY ? b.ch - v - b.h : v, b, spec, psel))));
      let keep = true; const ratio = b.h / b.w;
      const wIn = numIn('幅', Math.round(b.w), 4, 3000, 1, v => { setProp('width', v + 'px', psel); if (keep) { setProp('height', Math.round(v * ratio) + 'px', psel); hIn.querySelector('input').value = Math.round(v * ratio); } });
      const hIn = numIn('高さ', Math.round(b.h), 4, 3000, 1, v => { setProp('height', v + 'px', psel); if (keep) { setProp('width', Math.round(v / ratio) + 'px', psel); wIn.querySelector('input').value = Math.round(v / ratio); } });
      const ck = h('input', { type: 'checkbox' }); ck.checked = true; ck.addEventListener('change', () => { keep = ck.checked; });
      main.append(row('大きさ', wIn, hIn, h('label', { class: 'shn' }, ck, '比率固定')));
    }
    const ang = parseFloat(cs.rotate) || 0;
    main.append(flipControl(psel));
    main.append(row('回転', numIn('度', Math.round(ang * 10) / 10, -360, 360, 1, v => setProp('rotate', v + 'deg', psel))));
    const op = h('input', { type: 'range', min: 0, max: 100, step: 1, value: Math.round(parseFloat(cs.opacity) * 100) });
    const opv = h('span', { class: 'shv' }, op.value + '%');
    op.addEventListener('input', () => { opv.textContent = op.value + '%'; setProp('opacity', String(op.value / 100), psel); });
    main.append(row('透明度', op, opv));
    main.append(row('重なり順', numIn('z-index', parseInt(cs.zIndex, 10) || 0, -100, 1000, 1, v => setProp('z-index', String(v), psel))));
    const svgMasked = !!ruleFor(media, psel)['mask-image'];
    if (/url\(/.test(cs.backgroundImage) || svgMasked) {
      const bs = h('select', {}, ...[['contain', '全体を収める（contain）'], ['cover', '枠いっぱいに（cover）'], ['100% 100%', '枠に合わせて伸ばす']].map(([v2, l2]) => h('option', { value: v2 }, l2)));
      const cur = svgMasked ? (ruleFor(media, psel)['mask-size'] || 'contain') : cs.backgroundSize; bs.value = ['contain', 'cover', '100% 100%'].includes(cur) ? cur : 'contain';
      bs.addEventListener('change', () => { if (svgMasked) { setProp('mask-size', bs.value, psel); setProp('-webkit-mask-size', bs.value, psel); } else setProp('background-size', bs.value, psel); updateBoxes(); });
      main.append(h('div', { class: 'ctl' }, h('div', { class: 'lab' }, 'はみ出し方', h('small', {}, 'background-size')), h('div', { class: 'in' }, bs)));
    }
    const im = (cs.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/) || [])[1];
    if (im) {
      const u = h('input', { type: 'text', value: im.replace(location.origin, ''), style: 'width:100%' });
      u.addEventListener('change', () => { if (u.value.trim()) { setProp('background-image', `url("${u.value.trim()}")`, psel); updateBoxes(); } });
      main.append(h('div', { class: 'ctl' }, h('div', { class: 'lab' }, '画像（差し替え）', h('small', {}, 'background-image')), h('div', { class: 'in' }, u)));
    }
    if (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent')
      main.append(colorRow('背景色', 'background-color', toHex(cs.backgroundColor), v => setProp('background-color', v, psel), 'psbg'));
    if (hasBorder(cs)) main.append(colorRow('枠線の色', 'border-color', toHex(cs.getPropertyValue(`border-${borderSide(cs)}-color`)), v => setProp('border-color', v, psel), 'psbd'));
    for (const k of Object.keys(shadowTwins)) delete shadowTwins[k];
    main.append(shadowRow({ key: 'pss', el: host, label: '影', prop: 'box-shadow', ps, psel }));
    main.append(h('div', { class: 'hint', style: 'font-size:10px' }, '図形のまわりをドラッグ・矢印キーで動かせます（Shift＝10px）。もとの書き方が % なら % のまま動かします。'));
  }
  let psDrag = null;
  pageOn('mousedown', e => {
    if (e.button !== 0 || !psOk() || tab !== 'element' || collapsed || editing || inPanel(e) || groupAdding || rangeMode || textMode) return;
    const b = psBox(selected, selPs);
    if (!b || !(e.clientX >= b.left && e.clientX <= b.left + b.width && e.clientY >= b.top && e.clientY <= b.top + b.height)) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    psDrag = { mx: e.clientX, my: e.clientY, b, spec: psSpec(selected, selPs), psel: pseudoSel(currentSelector(), selPs), moved: false };
  }, true);
  pageOn('mousemove', e => {
    if (!psDrag) return;
    const dx = e.clientX - psDrag.mx, dy = e.clientY - psDrag.my;
    if (!psDrag.moved && Math.hypot(dx, dy) < 4) return;
    psDrag.moved = true; e.preventDefault(); e.stopPropagation();
    const lock = e.shiftKey ? (Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y') : '';
    if (lock !== 'y' && Math.abs(dx) >= 0.5) psPosWrite('x', psDrag.b.l + dx, psDrag.b, psDrag.spec, psDrag.psel);
    if (lock !== 'x' && Math.abs(dy) >= 0.5) psPosWrite('y', psDrag.b.t + dy, psDrag.b, psDrag.spec, psDrag.psel);
    updateBoxes();
  }, true);
  pageOn('mouseup', () => {
    if (!psDrag) return;
    if (psDrag.moved) { suppressClick = true; renderAll(); }
    psDrag = null; updateBoxes();
  }, true);

  // ---------- 影（box-shadow・文字の影 text-shadow）：1つ目の影を、ずれ・ぼかし・広がり・色・濃さ・内側で調整。2つ目以降の影はそのまま残す ----------
  const shadowTwins = {};   // 「よく使う」と下のまとまりに同じ行が出るので、片方を変えたらもう片方も読み直す
  function parseShadow(str, text) {
    if (!str || str === 'none') return { list: [], first: null };
    const list = splitTop(str);
    let t = list[0], color = '';
    t = t.replace(/(rgba?\([^)]*\)|hsla?\([^)]*\)|#[0-9a-f]{3,8}\b|color-mix\((?:[^()]|\([^)]*\))*\))/i, m => { color = m; return ''; });
    const inset = /\binset\b/.test(t); t = t.replace(/\binset\b/, '');
    const n = (t.match(/-?[\d.]+(?=px)/g) || []).map(parseFloat);
    const am = color.match(/rgba?\(\s*[\d.]+[,\s]+[\d.]+[,\s]+[\d.]+[,\s/]+([\d.]+)\s*\)/);
    return { list, first: { x: n[0] || 0, y: n[1] || 0, blur: n[2] || 0, spread: text ? 0 : (n[3] || 0), inset, hex: toHex(color || '#000'), alpha: am ? Math.round(parseFloat(am[1]) * 100) : 100, raw: color } };
  }
  function shadowRow(o) {
    const wrap = h('div', { class: 'shadowbox' });
    const self = { refresh: () => build() };
    (shadowTwins[o.key] = shadowTwins[o.key] || []).push(self);
    const sync = () => { for (const t of shadowTwins[o.key]) if (t !== self && t.refresh) t.refresh(); };
    function build() {
      wrap.replaceChildren();
      const cs = o.ps ? gcs(o.el, o.ps) : gcs(o.el);
      const { list, first } = parseShadow(cs.getPropertyValue(o.prop), o.text);
      const rest = list.slice(1);
      const head = h('div', { class: 'lab' }, o.label, h('small', {}, o.prop));
      if (!first) {
        wrap.append(h('div', { class: 'ctl' }, head, h('div', { class: 'in' }, h('button', { class: 'btn', onclick: () => {
          setProp(o.prop, o.text ? '1px 2px 4px rgba(0, 0, 0, 0.3)' : '0px 6px 18px rgba(0, 0, 0, 0.16)', o.psel); build(); sync(); } }, o.text ? '文字の影をつける' : '影をつける'))));
        return;
      }
      const st = { ...first };
      const write = () => {
        const col = st.rawVar ? (st.alpha < 100 ? `color-mix(in srgb, ${st.rawVar} ${st.alpha}%, transparent)` : st.rawVar) : (() => { const r = parseInt(st.hex.slice(1, 3), 16), g = parseInt(st.hex.slice(3, 5), 16), b = parseInt(st.hex.slice(5, 7), 16); return st.alpha < 100 ? `rgba(${r}, ${g}, ${b}, ${st.alpha / 100})` : `rgb(${r}, ${g}, ${b})`; })();
        const one = [st.inset && !o.text ? 'inset' : '', `${st.x}px`, `${st.y}px`, `${st.blur}px`, o.text ? '' : `${st.spread}px`, col].filter(Boolean).join(' ');
        setProp(o.prop, [one, ...rest].join(', '), o.psel);
        sync();
      };
      const num = (lab, k, min, max) => {
        const i = h('input', { type: 'number', min, max, step: 1, value: st[k] });
        i.addEventListener('input', () => { const v = parseFloat(i.value); if (isNaN(v)) return; st[k] = Math.max(min, Math.min(max, v)); write(); });
        return h('label', { class: 'shn' }, lab, i);
      };
      const x = [num('横', 'x', -100, 100), num('縦', 'y', -100, 100), num('ぼかし', 'blur', 0, 200)];
      if (!o.text) x.push(num('広がり', 'spread', -50, 100));
      const colIn = colorInput(st.hex, v => {
        if (/^var\(/.test(v)) { st.rawVar = v; st.hex = toHex(resolveVar(v)); } else { st.rawVar = null; st.hex = toHex(v); }
        write();
      });
      const slider = h('input', { type: 'range', min: 0, max: 100, step: 1, value: st.alpha, title: '影の濃さ（0＝見えない〜100＝まっ黒／まっ色）' });
      const out = h('span', { class: 'shv' }, st.alpha + '%');
      slider.addEventListener('input', () => { st.alpha = +slider.value; out.textContent = st.alpha + '%'; write(); });
      const rm = h('button', { class: 'btn', title: 'この影を消す（2つ目以降の影は残ります）', onclick: () => { setProp(o.prop, rest.length ? rest.join(', ') : 'none', o.psel); build(); sync(); } }, '×');
      wrap.append(h('div', { class: 'ctl' }, head, h('div', { class: 'in shin' }, ...x, rm)),
        h('div', { class: 'ctl' }, h('div', { class: 'lab' }, '影の色・濃さ'), h('div', { class: 'in' }, colIn, tokenSelect('color', v => { colIn.setValue(v); if (/^var\(/.test(v)) { st.rawVar = v; st.hex = toHex(resolveVar(v)); } else { st.rawVar = null; st.hex = toHex(v); } write(); }), slider, out)));
      if (!o.text) {
        const ck = h('input', { type: 'checkbox' }); ck.checked = st.inset;
        ck.addEventListener('change', () => { st.inset = ck.checked; write(); });
        wrap.append(h('div', { class: 'ctl' }, h('div', { class: 'lab' }, '内側の影'), h('div', { class: 'in' }, h('label', {}, ck, ' 内側にする'))));
      }
      if (rest.length) wrap.append(h('div', { class: 'hint', style: 'font-size:10px' }, `ほかに ${rest.length} 個の影があります（そのまま残します）`));
    }
    build();
    return wrap;
  }
  function shadowBlock(sel, el, quick) {
    const box = h('div', {});
    if (!el || isMulti()) return box;
    if (selected && document.contains(selected) && selected !== el) el = selected;
    if (quick) for (const k of Object.keys(shadowTwins)) delete shadowTwins[k];
    const has = (cs, prop) => { const v = cs.getPropertyValue(prop); return v && v !== 'none'; };
    const cs0 = gcs(el);
    const ownText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    const add = o => { if (quick && !has(o.ps ? gcs(el, o.ps) : cs0, o.prop)) return; box.append(shadowRow({ el, ...o })); };
    add({ key: 'bs', label: '影', prop: 'box-shadow', ps: '', psel: sel });
    for (const [ps, lab] of [['::before', '前の飾り'], ['::after', '後ろの飾り']]) {
      const pc = gcs(el, ps);
      if (pc.content === 'none' || pc.content === 'normal' || pc.display === 'none') continue;
      add({ key: 'bs' + ps, label: `影（${lab}）`, prop: 'box-shadow', ps, psel: pseudoSel(sel, ps) });
    }
    if (ownText || has(cs0, 'text-shadow')) add({ key: 'ts', label: '文字の影', prop: 'text-shadow', ps: '', psel: sel, text: true });
    if (quick && box.children.length) box.prepend(h('h4', { class: 'quick' }, '影'));
    return box;
  }

  // ---------- 左右反転・上下反転（独立した CSS の scale。動かす translate とぶつからない。1 1 に戻ったら指定を消す） ----------
  const parseScale = v => {
    if (!v || v === 'none') return [1, 1];
    const n = String(v).trim().split(/\s+/).map(parseFloat);
    return [isNaN(n[0]) ? 1 : n[0], isNaN(n[1]) ? (isNaN(n[0]) ? 1 : n[0]) : n[1]];
  };
  function flipBy(axis, sel) {
    if (!sel || !ctlEl) return;
    const [x, y] = parseScale(getVal('scale', sel).v);
    const nx = axis === 'x' ? -x : x, ny = axis === 'y' ? -y : y;
    let val = `${nx} ${ny}`;
    if (nx === 1 && ny === 1) {
      // 「共通」に反転が入っているとき、PC・SP だけの側で戻すなら、消さずに 1 1 と書く（消すと共通の反転が効いてしまう）
      const base = media !== 'all' ? parseScale(ruleFor('all', sel).scale)[0] * parseScale(ruleFor('all', sel).scale)[1] : 1;
      val = base !== 1 ? '1 1' : '';
    }
    setProp('scale', val, sel);
    // 消しても、ページ自身の CSS に反転（scale）が入っていれば反転が残る。そのときは 1 1 と明示して戻す
    if (!val && ctlEl) {
      const [cx, cy] = parseScale((psOk() && ctlEl === selected ? getComputedStyle(selected, selPs) : gcs(ctlEl)).scale);
      if (cx !== 1 || cy !== 1) setProp('scale', '1 1', sel);
    }
    renderAll(); updateBoxes();
    const [fx, fy] = parseScale(getVal('scale', sel).v);
    setStatus(`${axis === 'x' ? '左右' : '上下'}を反転しました${(axis === 'x' ? fx : fy) < 0 ? '' : '（元に戻しました）'}。もう一度押すと戻ります。`, 'ok');
  }
  function flipControl(sel) {
    const [x, y] = parseScale(getVal('scale', sel).v);
    return h('div', { class: 'flip' },
      h('button', { class: 'btn' + (x < 0 ? ' on' : ''), title: '選んだ要素を左右に反転（Shift+H）。もう一度押すと戻ります', onclick: () => flipBy('x', sel) }, '左右反転'),
      h('button', { class: 'btn' + (y < 0 ? ' on' : ''), title: '選んだ要素を上下に反転（Shift+V）。もう一度押すと戻ります', onclick: () => flipBy('y', sel) }, '上下反転'));
  }

  // ---------- 回転（独立した CSS の rotate。translate・scale とぶつからない。0° に戻ったら指定を消す） ----------
  const parseAngle = v => { const n = parseFloat(v); return !v || v === 'none' || isNaN(n) ? 0 : n; };
  const normAngle = a => { a = ((a % 360) + 360) % 360; return a > 180 ? a - 360 : a; };
  const canRotate = el => el && (isImgEl(el) || gcs(el).display !== 'inline');
  function setRotate(deg, sel) {
    deg = Math.round(deg * 10) / 10;
    if (deg === 0) {
      setProp('rotate', '', sel);
      if (ctlEl && (psOk() && ctlEl === selected ? getComputedStyle(selected, selPs) : gcs(ctlEl)).rotate !== 'none') setProp('rotate', '0deg', sel);   // ページ自身の CSS に回転があるときは、消さずに 0deg と書く
    } else setProp('rotate', deg + 'deg', sel);
  }
  function rotateControl(sel) {
    const cur = parseAngle(getVal('rotate', sel).v);
    const inp = h('input', { type: 'text', value: cur + '°', title: '回転の角度（右回りがプラス。↑↓キーで1°、Shift で15°）' });
    const val = v => { const t = String(v).replace('°', '').trim(); return t === '' ? 0 : (isNaN(+t) ? null : +t); };
    const commit = (live = false) => {
      const a = val(inp.value); if (a === null) return;
      if (!canRotate(ctlEl)) { setStatus('この要素は回転できません（文字の一部など行の中の要素は、親の段落を選んでください）', 'err'); return; }
      setRotate(a, sel);
      if (!live) { inp.value = parseAngle(getVal('rotate', sel).v) + '°'; renderAll(); updateBoxes(); }
    };
    inp.addEventListener('input', () => commit(true));
    inp.addEventListener('change', () => commit(false));
    inp.addEventListener('keydown', e => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      inp.value = ((val(inp.value) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 15 : 1)) + '°';
      commit();
    });
    return h('div', { class: 'ctl' + (cur ? ' changed' : '') },
      h('div', { class: 'lab' }, '回転', h('small', {}, 'rotate')),
      h('div', { class: 'in move' }, inp),
      h('button', { class: 'reset', title: '回転を消す', onclick: () => { setRotate(0, sel); renderAll(); updateBoxes(); } }, '↺'));
  }

  // 余白の上下左右を Alt＋クリックで同時選択（同じ値を一度に入れる）。描き直しても残るよう、要素とプロパティごとに覚える
  let boxLink = { key: '', sides: new Set() };
  function boxControl(p, sel) {
    const wrap = h('div', {});
    const box = h('div', { class: 'boxctl ' + p.prop });
    const key = p.prop + '|' + sel + '|' + media;
    if (boxLink.key !== key) boxLink = { key, sides: new Set() };
    const inputs = {};
    const paint = () => { for (const [s, el] of Object.entries(inputs)) el.classList.toggle('lk', boxLink.sides.has(s)); };
    const cell = s => {
      const prop = `${p.prop}-${s}`;
      const { v, set } = getVal(prop, sel);
      const i = h('input', { type: 'text', value: v, title: `${prop}（Alt＋クリックで複数を同時に選んで同じ値に）`, class: set ? 'chg' : '' });
      inputs[s] = i;
      i.addEventListener('mousedown', e => {
        if (e.altKey) {   // Alt＋クリック：同時選択に足す／外す（今の欄も一緒に入れる）
          e.preventDefault();
          const cur = shadow.activeElement && Object.entries(inputs).find(([, el]) => el === shadow.activeElement);
          if (cur && !boxLink.sides.size) boxLink.sides.add(cur[0]);
          if (boxLink.sides.has(s)) boxLink.sides.delete(s); else boxLink.sides.add(s);
          paint(); i.focus(); i.select();
        } else if (!boxLink.sides.has(s)) { boxLink.sides.clear(); paint(); }   // 普通のクリックで別の欄に移ったら解除
      });
      const commit = () => {
        const val = i.value.trim();
        const sides = boxLink.sides.has(s) ? [...boxLink.sides] : [s];
        if (sides.length > 1) { for (const t of sides) if (t !== s) { setProp(`${p.prop}-${t}`, val, sel); inputs[t].value = val; inputs[t].classList.toggle('chg', val !== ''); } }
        setProp(prop, val, sel); i.classList.toggle('chg', val !== '');
      };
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
    const lab = h('div', { class: 'cap', title: 'クリックで上下左右をまとめて選ぶ／もう一度で解除' }, p.prop);
    box.append(h('span'), cell('top'), h('span'), cell('left'), lab, cell('right'), h('span'), cell('bottom'), h('span'));
    lab.addEventListener('mousedown', e => {
      e.preventDefault();
      const all = boxLink.sides.size === 4;
      boxLink.sides = new Set(all ? [] : ['top', 'right', 'bottom', 'left']);
      paint(); if (!all) { inputs.top.focus(); inputs.top.select(); }
    });
    paint();
    wrap.append(h('div', { class: 'lab', style: 'margin:2px 0 4px' }, p.label), box,
      h('div', { class: 'hint', style: 'font-size:10px' }, '↑↓キーで1px、Shift+↑↓で10px。Alt＋クリックで複数の欄を同時に選んで同じ値に（真ん中の文字で上下左右すべて）。ダブルクリックで調整を消す。'));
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
  // ---------- 自動で切り替わるスライダー：選んでいる間は、そのスライドを表に出して止める ----------
  // ページ側のタイマーは止めず、見た目だけを上書きする（保存する CSS やHTMLには何も入らない）。選択を外すと元に戻る
  const SLIDE_ACTIVE = ['on', 'active', 'is-active', 'current', 'is-current', 'show', 'is-show', 'visible', 'swiper-slide-active', 'slick-active', 'is-selected'];
  function slideInfo(el) {
    if (!el || !el.parentElement) return null;
    for (let a = el; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const p = a.parentElement; if (!p) break;
      const sibs = [...p.children].filter(c => c.tagName === a.tagName);
      if (sibs.length < 2) continue;
      const act = sibs.filter(c => SLIDE_ACTIVE.some(k => c.classList.contains(k)));
      if (!act.length || act.length === sibs.length) continue;
      const stacked = sibs.every(c => /absolute|fixed/.test(gcs(c).position));
      if (!stacked && !/slide|carousel|swiper|slick|slider/i.test(String(a.className) + ' ' + String(p.className))) continue;
      return { slide: a, parent: p, sibs, index: sibs.indexOf(a) };
    }
    return null;
  }
  let pinDoc = null;
  function unpinSlides() {
    if (!pinDoc) return;
    for (const e of pinDoc.querySelectorAll('[data-dt-pin],[data-dt-pinsib]')) { e.removeAttribute('data-dt-pin'); e.removeAttribute('data-dt-pinsib'); }
    const st = pinDoc.getElementById('__dt-pinstyle'); if (st) st.remove();
    pinDoc = null;
  }
  function syncSlidePin() {
    const info = !isMulti() && tab === 'element' ? slideInfo(selected) : null;
    if (!info) { unpinSlides(); return; }
    if (pinDoc && pinDoc !== document) unpinSlides();
    pinDoc = document;
    if (!document.getElementById('__dt-pinstyle')) {
      const st = document.createElement('style'); st.id = '__dt-pinstyle';
      st.textContent = '[data-dt-pin]{opacity:1!important;visibility:visible!important;z-index:2147480000!important;transition:none!important;pointer-events:auto!important}[data-dt-pin] *{animation:none!important;transition:none!important}[data-dt-pinsib]{opacity:0!important;transition:none!important;pointer-events:none!important}';
      document.head.append(st);
    }
    for (const c of info.sibs) { c.removeAttribute('data-dt-pin'); c.removeAttribute('data-dt-pinsib'); c.setAttribute(c === info.slide ? 'data-dt-pin' : 'data-dt-pinsib', ''); }
  }
  // 選んでいるものを、前／次のスライドの同じ場所の要素に切り替える（自動送りの途中の写真を、ここから選べる）
  function stepSlide(d) {
    const info = slideInfo(selected); if (!info) return;
    const to = info.sibs[(info.index + d + info.sibs.length) % info.sibs.length];
    const trail = []; for (let n = selected; n && n !== info.slide; n = n.parentElement) trail.unshift([...n.parentElement.children].indexOf(n));
    let t = to; for (const i of trail) { if (!t || !t.children[i]) { t = null; break; } t = t.children[i]; }
    if (!t) t = to;
    pushSel(); selected = t; scope = defaultScope(t); childTrail = []; multiSel = [];
    renderAll(); updateBoxes();
    setStatus(`${info.sibs.indexOf(to) + 1}枚目のスライドに切り替えました（${info.sibs.length}枚中）`, 'ok');
  }
  function selectParent() {
    if (selected && selected.parentElement && selected.parentElement !== document.documentElement && selected.parentElement !== document.body) {
      childTrail.push(selected);
      pushSel();
      selected = selected.parentElement; scope = 'one'; renderAll(); updateBoxes();
    }
  }
  function selectChild() {
    const c = childOf(selected);
    if (!c) return;
    if (childTrail[childTrail.length - 1] === c) childTrail.pop(); else childTrail = [];
    pushSel();
    selected = c; scope = 'one'; renderAll(); updateBoxes();
  }

  // ---------- グループ ----------
  // 複数の要素をグループにまとめ、まとめて調整・AI に指示する。グループは data/groups.json にすぐ保存。
  // 調整はグループのセレクタ（メンバーをカンマでつないだもの）に書き、tuner.css に dt-group のコメントで名前を残す
  const GROUP_COLORS = ['#e8590c', '#2f9e44', '#9c36b5', '#1971c2', '#e03131', '#0c8599', '#f08c00'];
  let groups = [];
  let activeGroupId = null;
  let groupAdding = false;
  const groupSelector = g => g.members.join(', ');
  const activeGroup = () => groups.find(g => g.id === activeGroupId) || null;
  async function saveGroups() {
    try {
      const res = await fetch(API + '/__tuner/groups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ groups }) });
      if (!res.ok) throw new Error(res.status);
    } catch (e) { setStatus('グループの保存に失敗しました: ' + e.message, 'err'); }
  }
  // メンバーが変わるとセレクタ（調整の書き込み先）も変わるので、付けた調整を新しいセレクタへ移す
  function moveRules(oldKey, newKey, name) {
    if (oldKey === newKey) return;
    for (const m of ['all', 'pc', 'sp']) {
      const b = rules[m];
      if (oldKey && b[oldKey]) {
        const r = b[oldKey];
        delete b[oldKey];
        if (newKey) b[newKey] = { ...(b[newKey] || {}), ...r, __group: name };
      }
      for (const r of Object.values(b)) for (const a of r.__auto || []) if (a.src === oldKey) a.src = newKey;
    }
  }
  function changeMembers(g, fn) {
    const before = groupSelector(g);
    fn(g.members);
    moveRules(before, groupSelector(g), g.name);
    applyLive(); saveGroups(); renderAll(); updateBoxes();
  }
  function toggleMember(el, sameKind) {
    const g = activeGroup();
    if (!g) return;
    const hit = g.members.find(m => { try { return el.matches(m); } catch { return false; } });
    changeMembers(g, list => {
      if (hit) list.splice(list.indexOf(hit), 1);
      else list.push(sameKind && classSelector(el) ? classSelector(el) : uniqueSelector(el));
    });
  }
  function setGroupAdding(on) {
    groupAdding = on;
    if (on) { setSelecting(false); moving = false; }
    hoverBox.style.display = 'none';
    document.documentElement.style.cursor = on ? 'copy' : (selecting ? 'crosshair' : '');
  }
  function mediaSeg() {
    return h('div', { class: 'opts' }, h('div', { class: 'seg' },
      ...[['all', 'PC・SP共通'], ['pc', 'PCだけ'], ['sp', 'SPだけ']].map(([k, l]) =>
        h('button', { class: media === k ? 'on' : '', onclick: () => setMedia(k) }, l))));
  }
  function renderGroups() {
    main.append(h('p', { class: 'hint' }, '複数の要素をグループにまとめて、まとめて調整したり、AI にまとめて指示したりできます。'));
    const name = h('input', { type: 'text', placeholder: '新しいグループの名前（例：見出しまわり）' });
    const addGroup = () => {
      const g = { id: Date.now().toString(36), name: name.value.trim() || `グループ${groups.length + 1}`,
        color: GROUP_COLORS[groups.length % GROUP_COLORS.length], members: [] };
      groups.push(g); activeGroupId = g.id; setGroupAdding(true); saveGroups(); renderAll(); updateBoxes();
    };
    name.addEventListener('keydown', e => { if (e.key === 'Enter') addGroup(); });
    main.append(h('div', { class: 'gadd' }, name, h('button', { class: 'btn', onclick: addGroup }, '＋ 追加')));
    for (const g of groups) {
      const on = g.id === activeGroupId;
      main.append(h('div', { class: 'gcard' + (on ? ' on' : ''), style: `--gc:${g.color}` },
        h('i', { class: 'gdot' }), h('b', { class: 'gtitle' }, g.name), h('span', { class: 'gcount' }, `${g.members.length}個`),
        h('button', { class: 'btn', onclick: () => { activeGroupId = on ? null : g.id; pvView = null; media = mediaForWidth(); setGroupAdding(false); renderAll(); updateBoxes(); } }, on ? '編集を終わる' : '編集'),
        h('button', { class: 'gdel', title: 'グループを消す（付けた調整は残ります）', onclick: () => {
          groups = groups.filter(x => x !== g);
          if (on) { activeGroupId = null; setGroupAdding(false); }
          for (const m of ['all', 'pc', 'sp']) { const r = rules[m][groupSelector(g)]; if (r) delete r.__group; }
          saveGroups(); renderAll(); updateBoxes();
        } }, '×')));
    }
    if (!groups.length) main.append(h('p', { class: 'hint' }, 'まだグループはありません。名前を入れて「＋ 追加」を押してください。'));
    const g = activeGroup();
    if (!g) return;
    main.append(h('div', { class: 'gedit', style: `--gc:${g.color}` },
      h('div', { class: 'ghead' }, h('i', { class: 'gdot' }), '編集中：', h('b', {}, g.name), `（${g.members.length}個）`),
      h('button', { class: 'btn gpick' + (groupAdding ? ' on' : ''), onclick: () => { setGroupAdding(!groupAdding); renderAll(); } },
        groupAdding ? '要素を追加・外す ON（Escで終了）' : '要素を追加・外す'),
      h('div', { class: 'hint' }, 'ページ上の要素をクリックで追加、もう一度クリックで外します。Shift＋クリックで「同じ種類すべて」を追加。'),
      ...g.members.map(m => h('div', { class: 'gmem' }, h('span', { class: 'mname', title: m }, describeSel(m)), h('span', { class: 'gcount' }, `${count(m)}個`),
        h('button', { class: 'gdel', title: 'グループから外す', onclick: () => changeMembers(g, list => list.splice(list.indexOf(m), 1)) }, '×')))));
    if (!g.members.length) return;
    const ref = g.members.map(m => { try { return document.querySelector(m); } catch { return null; } }).find(Boolean);
    if (!ref) { main.append(h('div', { class: 'warn' }, 'このページにはグループの要素が見つかりません。')); return; }
    main.append(h('h4', { class: 'quick' }, 'グループをまとめて調整'));
    main.append(mediaSeg());
    renderControls(groupSelector(g), ref, { group: g, label: `グループ「${g.name}」（${g.members.length}個）` });
  }

  // ---------- 文章の書き換え（選択モード中に、選んだ要素をダブルクリック） ----------
  // 確定すると server が HTML の中から元の文章を探し、1か所だけなら HTML を直接書き換える。見つからなければ data/texts.json に記録（AI が反映）
  let editing = null;
  let beforeClick = null;
  let beforeMulti = [];   // 1回目のクリックで範囲選択が外れる前の、範囲で選んでいた要素（ダブルクリックで文章を編集するとき、範囲を戻すため）
  let texts = [];
  const pagePath = () => location.pathname.endsWith('/') ? location.pathname + 'index.html' : location.pathname;
  function ensureEditStyle() {
    if (document.getElementById('__dt-edit-style')) return;
    const st = document.createElement('style');
    st.id = '__dt-edit-style';
    st.textContent = '.__dt-editing{outline:2px dashed #2f9e44!important;outline-offset:3px!important;cursor:text!important;background:rgba(47,158,68,.06)!important}';
    document.head.append(st);
  }
  // span など行の中に並ぶ要素（inline / inline-block / inline-flex）をダブルクリックしたら、文字だけでできた親のブロック（p・li・見出しなど）をまるごと編集する
  // （inline-block の中の改行は見た目に出ないため。親が大きい・中にブロックがあるときは今までどおりその要素を編集）
  const INLINE_LEVEL = /^(inline|inline-block|inline-flex|inline-grid)$/;
  function editTargetFor(el) {
    if (!el || !INLINE_LEVEL.test(gcs(el).display)) return el;
    let a = el.parentElement;
    while (a && a !== document.body && INLINE_LEVEL.test(gcs(a).display)) a = a.parentElement;
    if (!a || a === document.body || a === document.documentElement || /^(MAIN|SECTION|ARTICLE|HEADER|FOOTER|NAV|ASIDE|FORM|TABLE)$/i.test(a.tagName)) return el;
    if (a.querySelector(BLOCKY) || a.querySelector('input, textarea, select, button, svg, video, canvas, iframe')) return el;   // 文字だけの親に限る
    const r = a.getBoundingClientRect();
    if (!(a.textContent || '').trim() || r.width * r.height > PW.innerWidth * PW.innerHeight * 0.5) return el;
    return a;
  }
  const EDIT_HINT = 'Enter で改行／⌘Enter か枠の外クリックで確定／Esc で取り消し';
  function placeEditLabel() {
    const lb = $('.editlabel');
    if (!editing || !editing.el.isConnected) { lb.style.display = 'none'; return; }
    const r = editing.el.getBoundingClientRect();
    lb.style.display = 'block';
    const w = lb.offsetWidth;
    lb.style.left = Math.max(4, Math.min(PW.innerWidth - w - 4, r.right - w)) + 'px';
    lb.style.top = (r.top - 28 < 4 ? Math.min(r.bottom + 6, PW.innerHeight - 28) : r.top - 28) + 'px';
  }
  // 改行（<br>）を、見た目に出る場所へ入れる：inline-block の要素の端なら、その要素の外（前／後ろ）に。途中ならその場に
  function insertBreak() {
    const root = editing.el, sel = PW.getSelection();
    if (!sel.rangeCount || !root.contains(sel.anchorNode)) return;
    const range = sel.getRangeAt(0);
    if (!range.collapsed) range.deleteContents();
    let n = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement, child = null;
    for (; n && n !== root; n = n.parentElement) if (/^(inline-block|inline-flex|inline-grid)$/.test(gcs(n).display)) child = n;   // いちばん外側の inline-block
    const br = document.createElement('br');
    if (child) {
      const tail = document.createRange(); tail.selectNodeContents(child); tail.setStart(range.startContainer, range.startOffset);
      const head = document.createRange(); head.selectNodeContents(child); head.setEnd(range.startContainer, range.startOffset);
      if (!tail.toString() && !tail.cloneContents().querySelector('img,br')) child.after(br);
      else if (!head.toString() && !head.cloneContents().querySelector('img,br')) child.before(br);
      else range.insertNode(br);
    } else range.insertNode(br);
    const c = document.createRange(); c.setStartAfter(br); c.collapse(true);
    sel.removeAllRanges(); sel.addRange(c);
  }
  function startEdit(el) {
    if (!el || isNoText(el) || !(el.textContent || '').trim()) { setStatus('この要素には文章がありません。', 'err'); return; }
    if (!requireAuthor()) return;
    ensureEditStyle();
    el = editTargetFor(el);
    editing = { el, oldHTML: el.innerHTML, oldText: el.innerText, sel: uniqueSelector(el) };
    el.setAttribute('contenteditable', 'true');
    el.classList.add('__dt-editing');
    el.focus();
    el.addEventListener('keydown', onEditKey, true);
    el.addEventListener('blur', commitEdit, { once: true });
    $('.editlabel').textContent = EDIT_HINT;
    placeEditLabel();
    setStatus('文章を編集中：' + EDIT_HINT);
  }
  function onEditKey(e) {
    if (!editing) return;
    const composing = e.isComposing || e.keyCode === 229;   // 日本語入力の変換中の Enter は、変換の確定に使われるので触らない
    if (e.key === 'Enter' && !composing && (e.metaKey || e.ctrlKey)) { e.preventDefault(); editing.el.blur(); }   // ⌘Enter・Ctrl+Enter で確定
    else if (e.key === 'Enter' && !composing) { e.preventDefault(); insertBreak(); }   // Enter・Shift+Enter で改行
    else if (e.key === 'Escape') { e.preventDefault(); editing.cancel = true; editing.el.blur(); }
    e.stopPropagation();
  }
  async function commitEdit() {
    const ed = editing;
    editing = null;
    if (!ed) return;
    const el = ed.el;
    el.removeEventListener('keydown', onEditKey, true);
    el.removeAttribute('contenteditable');
    el.classList.remove('__dt-editing');
    placeEditLabel();
    if (ed.cancel) { el.innerHTML = ed.oldHTML; setStatus('文章の書き換えを取り消しました。'); updateBoxes(); return; }
    if (el.innerHTML === ed.oldHTML) { setStatus(''); return; }
    try {
      const res = await fetch(API + '/__tuner/text', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        author: authorInput.value.trim(), page: pagePath(), selector: ed.sel,
        oldHTML: ed.oldHTML, newHTML: el.innerHTML, oldText: ed.oldText, newText: el.innerText,
      }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || res.status);
      if (j.applied) setStatus('文章を HTML に書き込みました。', 'ok');
      else {
        texts.push(j.item);
        setStatus(aiAuto ? '文章の書き換えを記録しました（HTML の作りが複雑なため、AI が反映します）。' : '文章の書き換えを記録しました（HTML の作りが複雑なため、AI が反映します）。Claude / Codex に「design-tuner の依頼を処理して」と伝えてください。', 'ok');
      }
    } catch (e) { setStatus('文章の保存に失敗しました: ' + e.message, 'err'); }
    updateBoxes();
    if (tab === 'requests') renderAll();
  }
  // まだ HTML に入っていない書き換え（AI 待ち）を、画面には反映して見せる
  function applyPendingTexts() {
    for (const t of texts) {
      if (t.status !== 'open' || t.page !== pagePath()) continue;
      try { const el = document.querySelector(t.selector); if (el && el.innerHTML === t.oldHTML) el.innerHTML = t.newHTML; } catch {}
    }
  }
  pageOn('dblclick', e => {
    if (tab !== 'element' || inPanel(e) || editing) return;
    if (cropping) { e.preventDefault(); e.stopPropagation(); return; }
    // 画像（背景画像の要素も）をダブルクリック → トリミング
    {
      let t = selected && selected.contains(e.target) ? selected : null;
      if (beforeClick && beforeClick !== selected && beforeClick.contains(e.target) && canCrop(beforeClick)) { selected = beforeClick; renderAll(); t = beforeClick; }
      if (t && canCrop(t) && (t.tagName === 'IMG' || !t.innerText.trim())) { e.preventDefault(); e.stopPropagation(); startCrop(t); return; }
    }
    // 範囲選択で選んだ要素の中をダブルクリック → その要素の文章を編集（範囲選択はそのまま残す）
    const inMulti = list => list.find(el => document.contains(el) && el.contains(e.target));
    if (rangeMode) {   // 範囲選択モード中：動かさずにダブルクリックしたら編集（四角を描く操作と取り違えない）
      const t = (isMulti() && inMulti(multiSel)) || (selected && selected.contains(e.target) ? selected : null) || pickAt(e);
      suppressClick = false; rangeStart = null; $('.rangebox').style.display = 'none';
      if (t && t.nodeType === 1 && t !== document.documentElement && t !== document.body) {
        e.preventDefault(); e.stopPropagation();
        setRangeMode(false);
        startEdit(t);
      }
      return;
    }
    if (!selecting) {
      const t = isMulti() ? inMulti(multiSel) : (selected && selected.contains(e.target) ? selected : null);
      if (t) { e.preventDefault(); e.stopPropagation(); startEdit(t); }
      return;
    }
    if (isMulti() && inMulti(multiSel)) { e.preventDefault(); e.stopPropagation(); startEdit(inMulti(multiSel)); return; }   // 範囲選択の中をダブルクリック：その要素の文章を編集
    if (beforeMulti.length > 1 && inMulti(beforeMulti)) {   // 選択モード中に範囲選択の中をダブルクリック：1回目のクリックで外れた範囲を戻してから編集
      e.preventDefault(); e.stopPropagation();
      const t = inMulti(beforeMulti);
      multiSel = beforeMulti.slice(); selected = multiSel[0]; scope = 'multi'; beforeMulti = [];
      renderAll(); updateBoxes();
      startEdit(t);
      return;
    }
    e.preventDefault(); e.stopPropagation();
    // ダブルクリックの1回目で中の要素が選ばれ直すので、その前に選んでいた要素（中をクリックした場合）を編集する
    let target = selected;
    if (beforeClick && beforeClick !== selected && beforeClick.contains(e.target)) { selected = beforeClick; renderAll(); updateBoxes(); target = beforeClick; }
    startEdit(target);
  }, true);

  // ---------- 依頼タブ ----------
  // 依頼の状態：未対応 → 修正中（AI が作業中）→ 完了。AI から質問があるときは「確認待ち」
  const STATUS = { open: '未対応', ack: '受付済み', wait: '順番待ち', doing: '修正中', question: '確認待ち', done: '完了' };
  // 見張りの AI が受け取った（ackAt が最後のデザイナーさんの発言より新しい）未対応の依頼は「受付済み」として見せる
  const lastDesignerAt = r => ((r.messages || []).filter(m => m.from === 'designer').slice(-1)[0] || {}).at || r.at;
  const viewStatus = r => {
    if (r.status === 'open' && r.ackAt && r.ackAt >= lastDesignerAt(r)) return requests.some(x => x !== r && x.status === 'doing') ? 'wait' : 'ack';   // AI は1件ずつ。ほかを作業中なら順番待ち
    if (r.status === 'open' && requests.some(x => x !== r && x.status === 'doing')) return 'wait';
    return r.status || 'open';
  };
  const workingLine = st => st === 'doing' ? h('div', { class: 'working' }, h('i', { class: 'spin' }), 'AI が作業しています', h('span', { class: 'dots' }))
    : st === 'ack' ? h('div', { class: 'working' }, h('i', { class: 'spin' }), 'AI が確認しています', h('span', { class: 'dots' }))
    : st === 'wait' ? h('div', { class: 'waiting' }, '前の依頼が終わったら始めます') : null;
  let openReq = null;          // 開いているスレッドの id
  const drafts = {};           // 書きかけの文章
  let seen = {};
  try { seen = JSON.parse(localStorage.getItem(LS + 'seen') || '{}'); } catch {}
  const aiCount = r => (r.messages || []).filter(m => m.from === 'ai').length;
  const isUnread = r => aiCount(r) > (seen[r.id] || 0);
  function markSeen(r) { if (isUnread(r)) { seen[r.id] = aiCount(r); localStorage.setItem(LS + 'seen', JSON.stringify(seen)); updateReqBadge(); } }
  function updateReqBadge() {
    const dot = '<span class="tabdot" title="AI から新しい返事があります"></span>';
    const n = requests.filter(r => r.kind !== 'tool' && isUnread(r)).length;
    const nt = requests.filter(r => r.kind === 'tool' && isUnread(r)).length;
    shadow.querySelector('nav button[data-tab="requests"]').innerHTML = 'AIへの依頼' + (n ? dot : '');
    shadow.querySelector('nav button[data-tab="tool"]').innerHTML = 'ツール改善' + (nt ? dot : '');
    updateIncomingBadge();
  }
  const fmt = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

  // ---------- チャットで要素を指す（① ② …） ----------
  const CIRC = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  const circ = n => CIRC[n - 1] || `(${n})`;
  let chatRefs = [];          // [{ n, selector, desc, el }]
  let refSeq = 0;
  let pickingForChat = false;
  let chatTa = null;          // 番号を入れる先（下の指示欄 or スレッドの返信欄）
  function setPickingForChat(on) {
    pickingForChat = on;
    if (on) { setSelecting(false); setGroupAdding(false); }
    $('.askpin').classList.toggle('on', on);
    $('.askpin').textContent = on ? '指すのをやめる（Esc）' : '＋ 要素を指す';
    document.documentElement.style.cursor = on ? 'crosshair' : '';
    if (!on) hoverBox.style.display = 'none';
  }
  function insertAtCaret(ta, text) {
    const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? ta.value.length;
    ta.value = ta.value.slice(0, a) + text + ta.value.slice(b);
    ta.selectionStart = ta.selectionEnd = a + text.length;
    ta.dispatchEvent(new Event('input'));
  }
  // 入力欄に入れる印：中の文字の先頭3文字（例【高野川…】）。文字が無ければ種類（【画像】）
  function tokenFor(el, sameKind) {
    const t = (el.getAttribute('alt') || el.textContent || '').replace(/\s+/g, '').trim();
    const head = t ? (t.length > 3 ? t.slice(0, 3) + '…' : t) : kindOf(el);
    return `【${head}${sameKind ? '（同じ種類すべて）' : ''}】`;
  }
  function addChatRef(el, sameKind, focus = !pickingForChat, ps = null) {
    if (ps) sameKind = scope === 'class';
    let selector = sameKind && classSelector(el) ? classSelector(el) : uniqueSelector(el);
    if (ps) selector = pseudoSel(selector, ps);
    if (chatRefs.some(r => r.selector === selector)) return;   // 同じ要素は重ねて入れない
    const n = ++refSeq;
    const mark = tokenFor(el, sameKind && !!classSelector(el));
    const ref = { n, selector, mark, desc: ps ? psDesc(selector, ps, el) : describe(el) + (sameKind && classSelector(el) ? `（同じ種類すべて ${count(selector)}個）` : ''), el };
    chatRefs.push(ref);
    // 入れる先：最後にカーソルがあった欄（画面が作り直されていたら、開いているスレッドの欄 → 下の指示欄）
    const target = (chatTa && chatTa.isConnected) ? chatTa : ((tab === 'requests' && openReq && $('main textarea')) || $('.asktext'));
    insertAtCaret(target, mark);
    if (focus) target.focus();   // 書いている途中で選んだときは、そのまま続きを書けるように
    renderChatRefs(); updateBoxes();
  }
  function addChatRefMany(els, focus = true) {
    const selector = els.map(uniqueSelector).join(', ');
    if (chatRefs.some(r => r.selector === selector)) return;
    const n = ++refSeq;
    const mark = `【範囲${els.length}個】`;
    const ref = { n, selector, mark, desc: `範囲で選んだ ${els.length}個（${els.slice(0, 3).map(describe).join('、')}${els.length > 3 ? ' など' : ''}）`, el: els[0], els };
    chatRefs.push(ref);
    const target = (chatTa && chatTa.isConnected) ? chatTa : ((tab === 'requests' && openReq && $('main textarea')) || $('.asktext'));
    insertAtCaret(target, mark);
    if (focus) target.focus();
    renderChatRefs(); updateBoxes();
  }
  // 指示欄に書いている途中か（その時に選んだ要素は、自動で【①…】として入れる）
  function composing() {
    const ta = (chatTa && chatTa.isConnected) ? chatTa : $('.asktext');
    return !!(ta.value.trim() || chatRefs.length);
  }
  function renderChatRefs() {
    const box = $('.askrefs');
    box.innerHTML = '';
    for (const r of chatRefs) box.append(h('span', { class: 'chip', title: r.selector },
      h('span', {}, `${r.mark} ${r.desc}`),
      h('button', { title: '外す', onclick: () => { chatRefs = chatRefs.filter(x => x !== r); renderChatRefs(); updateBoxes(); } }, '×')));
    updateAskTo();
  }
  function drawRefBoxes() {
    const wrap = $('.rboxes');
    wrap.innerHTML = '';
    if (collapsed) return;
    for (const r of chatRefs) {
      (r.els || [r.el]).forEach((el, i) => {
        if (!el || !document.contains(el)) return;
        const b = el.getBoundingClientRect();
        if (!b.width && !b.height) return;
        wrap.append(h('div', { class: 'rbox', style: `left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px` }, i === 0 ? h('span', {}, r.mark) : null));
      });
    }
  }
  // 送るときに AI へ渡す中身（今の大きさなども添える）
  function refsPayload() {
    return chatRefs.map(r => {
      const el = r.el && document.contains(r.el) ? r.el : null;
      const ve = el && viewEl(el), cs = el && gcs(el), b = el && (ve !== el ? boxRect(ve) : el.getBoundingClientRect());
      return { n: r.n, mark: r.mark || circ(r.n), selector: r.selector, element: r.desc,
        now: el ? { width: Math.round(b.width) + 'px', height: Math.round(b.height) + 'px', fontSize: cs.fontSize, viewport: ve !== el ? `${pvView.v.w}px（${pvView.v.name}表示で測定）` : window.innerWidth + 'px' } : null };
    });
  }
  function takeRefs(text) {
    const refs = refsPayload();
    let extra = '';
    for (const r of refs) { const n = unsavedNote(r.selector); if (n) { extra += n; handOff(r.selector); } }
    chatRefs = []; refSeq = 0; renderChatRefs(); updateBoxes();
    return { refs, text: text + extra };
  }
  {
    const pin = $('.askpin');
    pin.onclick = () => { if (!pickingForChat) chatTa = chatTa || $('.asktext'); setPickingForChat(!pickingForChat); };
    // 番号を入れる先は、最後にカーソルがあった欄
    shadow.addEventListener('focusin', e => { if (e.target.tagName === 'TEXTAREA') chatTa = e.target; });
  }

  // 今の画面に合わせた「指示の対象」（要素／グループ／ページ全体）
  function askTarget() {
    if (tab === 'group' && activeGroup() && activeGroup().members.length) {
      const g = activeGroup();
      return { selector: groupSelector(g), group: g.name, element: `グループ「${g.name}」（${g.members.length}個）`, label: `グループ「${g.name}」` };
    }
    if (tab === 'element' && selected && document.contains(selected)) {
      const g = scopeGroup();
      if (g) return { selector: groupSelector(g), group: g.name, element: `グループ「${g.name}」（${g.members.length}個）`, label: `グループ「${g.name}」` };
      if (isMulti()) return { selector: multiSelector(), group: '', element: `範囲で選んだ ${multiSel.length}個（${multiSel.slice(0, 3).map(describe).join('、')}${multiSel.length > 3 ? ' など' : ''}）`, label: `範囲で選んだ ${multiSel.length}個` };
      return { selector: currentSelector(), group: '', element: describe(selected), label: describe(selected) };
    }
    return { selector: '', group: '', element: 'ページ全体', label: 'ページ全体' };
  }
  function updateAskTo() {
    const t = openReq && tab === 'requests' ? null : askTarget();
    $('.askto').innerHTML = '';
    if (chatRefs.length) { $('.askto').append(h('span', {}, '指している要素：')); return; }
    $('.askto').append(t ? h('span', {}, '対象：', h('b', {}, t.label)) : h('span', {}, '開いている依頼の続きは、上の欄に書いてください'));
  }
  // 指示を送るとき、その要素（グループ）の「パネルで変えたけれど未保存の値」を添える（AI からは保存した値しか見えないため）
  // この対象に関係する未保存の調整のセレクタ：対象そのもの・その ::before/::after・グループの各メンバー（とその飾り）・この選択で書いた CSS 変数（--x）の書き込み先
  // 並びの間隔の書き込み（`S + S` の margin-top／`S:not(:last-child)` の margin-bottom）。S が対象と同じ種類、または対象が S の入れ物のとき
  function spacingOf(key, parts) {
    const m = key.match(/^(.+) \+ \1$/) || key.match(/^(.+):not\(:last-child\)$/);
    if (!m) return null;
    const S = m[1];
    if (parts.includes(S)) return S;
    try { if (parts.some(p => document.querySelector(p)?.matches(S))) return S; } catch {}   // 対象（:nth-of-type などで絞ったもの）が S の兄弟の1つ
    try { const par = document.querySelector(S)?.parentElement; if (par && parts.some(p => par.matches(p))) return S; } catch {}
    return null;
  }
  function relatedKeys(sel) {
    const parts = splitTop(sel).map(x => x.trim());
    const before = JSON.parse(savedRules);
    const out = new Set();
    for (const m of ['all', 'pc', 'sp']) {
      for (const [key, r] of Object.entries(rules[m] || {})) {
        const ks = splitTop(key).map(x => x.trim());
        if (key === sel || ks.some(k => parts.some(p => k === p || k === p + '::before' || k === p + '::after'))) out.add(key);
        else if (spacingOf(key, parts)) out.add(key);
        else if (selected && r.order != null && (() => { try { const e = document.querySelector(key); return e && e.parentElement === selected.parentElement; } catch { return false; } })()) out.add(key);   // 並び順（兄弟みんなの order）
        else if (selected && Object.keys(r).some(k => /^(fill|stroke|mask-image|-webkit-mask-image)$/.test(k)) && (() => { try { return selected.contains(document.querySelector(key)); } catch { return false; } })()) out.add(key);   // SVGの色（中の図形に書いた指定も）
        else if (Object.keys(r).some(k => k.startsWith('--') && r[k] !== ((before[m] || {})[key] || {})[k])) out.add(key);
      }
    }
    return [...out];
  }
  // 窓（スマホ・iPad）で選んだ対象なら、その窓の幅。それ以外はいまのページの幅
  const viewW = () => (pvView && pvOpen && media === pvView.cls && pvView.v.col && selected === pvView.parentEl) ? pvView.v.w : PW.innerWidth;
  function unsavedNote(sel) {
    if (!sel) return '';
    const before = JSON.parse(savedRules);
    const parts = [];
    for (const key of relatedKeys(sel)) {
      const tag = spacingOf(key, splitTop(sel).map(x => x.trim())) ? '（並びの間隔）' : /::before$/.test(key) ? '（前の飾り）' : /::after$/.test(key) ? '（後ろの飾り）' : key === sel ? '' : `${key} に `;   // 対象そのものが飾り（…::after）のときも、飾りの値だと分かるように
      for (const m of ['all', 'pc', 'sp']) {
        const now = (rules[m] || {})[key] || {}, was = (before[m] || {})[key] || {};
        let lineP = null; if (/::(before|after)$/.test(key)) { try { const ln = lineInfo(document.querySelector(key.replace(/::(before|after)$/, '')), key.match(/::(before|after)$/)[0]); if (ln) lineP = ln.props; } catch {} }
        const svgc = !!(now['mask-image'] || now['-webkit-mask-image']);
        for (const k of Object.keys(now)) if (k === 'order' && now[k] !== was[k]) { let from = '?'; try { const e = document.querySelector(key); from = String(orderKids(e.parentElement).indexOf(e) + 1); } catch {} if (from !== String((parseInt(now[k], 10) || 0) + 1)) parts.push(`${tag}（並び順）${from}番目→${(parseInt(now[k], 10) || 0) + 1}番目${m === 'all' ? '' : `（${m === 'pc' ? 'PC' : 'SP'}だけ）`}`); }
        else if (lineP && lineP.includes(k) && now[k] !== was[k]) parts.push(`${tag}（線の太さ）${now[k]}${m === 'all' ? '' : `（${m === 'pc' ? 'PC' : 'SP'}だけ）`}`);
        else if (svgc && /^(-webkit-)?mask-(?!image)|^-webkit-mask-image$|^object-(fit|position)$/.test(k)) continue;
        else if (!k.startsWith('__') && now[k] !== was[k] && (k === 'fill' || k === 'stroke' || (svgc && k === 'background-color'))) parts.push(`${tag}（SVGの色）${now[k]}${m === 'all' ? '' : `（${m === 'pc' ? 'PC' : 'SP'}だけ）`}`);
        else if (svgc && (k === 'mask-image' || k === 'background-image' && now[k] === 'none')) continue;
        else if (!k.startsWith('__') && now[k] !== was[k]) parts.push(`${tag}${k === 'display' && now.__del ? '削除（display: none）' : `${k}: ${now[k]}`}${m === 'all' ? (FONT_ALL.includes(k) ? '（PC・SP共通）' : '') : `（${m === 'pc' ? 'PC' : 'SP'}だけ）`}`);
      }
    }
    return parts.length ? `
（パネルで調整中・未保存：${parts.join(' / ')}。画面幅 ${viewW(sel)}px${viewW(sel) !== PW.innerWidth ? `（${pvView.v.name}表示）` : ''} で確認）` : '';
  }
  // 未保存の調整を AI に渡す：保存はせず、画面には出し続ける（AI が確定させたら再読み込みで入れ替わる）
  function handOff(sel) {
    const before = JSON.parse(savedRules);
    for (const key of relatedKeys(sel)) for (const m of ['all', 'pc', 'sp']) {
      const now = (rules[m] || {})[key];
      if (!now) continue;
      const was = (before[m] || {})[key];
      handed[m][key] = { ...(handed[m][key] || {}), ...now };
      if (was) rules[m][key] = JSON.parse(JSON.stringify(was)); else delete rules[m][key];
    }
    applyLive();
  }
  // ---------- 参考画像の添付（⌘V で貼る／ドラッグ＆ドロップ／「画像を添付」）。送る前にサムネイルを出し、送るときに data/attachments/ へ保存 ----------
  const ATT_MAX = 6, ATT_BYTES = 10 * 1024 * 1024, ATT_OK = /^image\/(png|jpe?g|gif|webp)$/;
  const attDrafts = {};   // 入力欄ごとの添付待ち { items: [{ file, url }] }。再描画しても残す
  const attState = key => attDrafts[key] || (attDrafts[key] = { items: [] });
  function attachUI(state, ta, onNotice) {
    const strip = h('div', { class: 'attstrip' });
    const input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', multiple: true, style: 'display:none' });
    const btn = h('button', { class: 'btn small attbtn', type: 'button', title: '参考画像を付ける（⌘V で貼り付け・ドラッグ＆ドロップもできます）', onclick: () => input.click() }, '画像を添付');
    const draw = () => {
      strip.textContent = '';
      state.items.forEach((it, i) => strip.append(h('span', { class: 'att' }, h('img', { src: it.url, alt: '' }),
        h('button', { type: 'button', title: '外す', onclick: () => { URL.revokeObjectURL(it.url); state.items.splice(i, 1); draw(); } }, '×'))));
    };
    const add = files => {
      let skipped = 0, over = 0;
      for (const f of files) {
        if (!f || !ATT_OK.test(f.type)) { skipped++; continue; }
        if (f.size > ATT_BYTES) { over++; continue; }
        if (state.items.length >= ATT_MAX) { over++; continue; }
        state.items.push({ file: f, url: URL.createObjectURL(f) });
      }
      draw();
      if (skipped) onNotice('画像（png・jpg・gif・webp）だけ添付できます。ほかのファイルは付けていません。');
      else if (over) onNotice(`画像は ${ATT_MAX}枚まで・1枚 10MB までです。入りきらないものは付けていません。`);
    };
    input.addEventListener('change', () => { add([...input.files]); input.value = ''; });
    ta.addEventListener('paste', e => {
      const fs = [...(e.clipboardData && e.clipboardData.items || [])].filter(i => i.kind === 'file' && /^image\//.test(i.type)).map(i => i.getAsFile()).filter(Boolean);
      if (fs.length) { e.preventDefault(); add(fs); }   // 画像のないとき（文字の貼り付け）はそのまま
    });
    const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    ta.addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); ta.classList.add('attover'); });
    ta.addEventListener('dragleave', () => ta.classList.remove('attover'));
    ta.addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); ta.classList.remove('attover'); add([...e.dataTransfer.files]); });
    draw();
    return { strip, btn, input };
  }
  // 送るとき：添付待ちを保存して、ROOT からの相対パスの一覧を返す。失敗したら null（送らない）
  async function uploadAttach(state) {
    const paths = [];
    for (const it of state.items) {
      try {
        const res = await fetch(API + '/__tuner/attach?name=' + encodeURIComponent(it.file.name || 'image.png'), { method: 'POST', headers: { 'Content-Type': it.file.type }, body: it.file });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error);
        paths.push(j.path);
      } catch (e) { setStatus('画像を送れませんでした: ' + e.message, 'err'); return null; }
    }
    return paths;
  }
  const attClear = state => { for (const it of state.items) URL.revokeObjectURL(it.url); state.items.length = 0; };
  const attImgs = (images, cls = 'bimgs') => (images || []).length ? h('div', { class: cls }, ...images.map(p => h('a', { href: API + '/' + p, target: '_blank', title: '原寸で開く' }, h('img', { src: API + '/' + p, alt: '参考画像' })))) : null;
  let askSendFn = null;   // AI への依頼欄の「送る」（キー操作から呼ぶ）
  async function postRequest(t, text, mediaFor = media, images = []) {
    if (!text.trim()) return null;
    if (!requireAuthor()) return null;
    const note = t.kind ? '' : unsavedNote(t.selector);
    if (note) { text = text + note; handOff(t.selector); }
    let refs = [];
    if (!t.kind && chatRefs.length) ({ refs, text } = takeRefs(text));
    try {
      const res = await fetch(API + '/__tuner/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        author: authorInput.value.trim(), page: pagePath(), selector: t.selector, group: t.group, element: t.element, kind: t.kind || '', media: mediaFor, text, refs, images,
      }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      requests.push(j.item);
      setStatus(aiAuto ? (note ? 'AI に送りました（動かした位置などの調整も一緒に渡しました）。AI が確定させます。' : 'AI に送りました。AI が作業を始めます（終わると「完了」になります）。') : 'AI への指示を記録しました。AI が見張っていないため、Claude Code に「編集モード起動して」か「design-tuner の依頼を処理して」と伝えてください。', 'ok');
      return j.item;
    } catch (e) { setStatus('送れませんでした: ' + e.message, 'err'); return null; }
  }
  {
    const ta = $('.asktext');
    const st = attState('__ask'), ui = attachUI(st, ta, m => setStatus(m, 'err'));
    ta.after(ui.strip); $('.askrow').prepend(ui.btn, ui.input);
    const send = async () => {
      if (!ta.value.trim()) {
        // 欄が空でも、動かした・大きさを変えた・余白を変えた調整があれば、その値をそのまま AI に送る
        const tg = askTarget();
        if (!tg || tg.kind || !unsavedNote(tg.selector)) return;
        ta.value = 'この調整で';
      }
      const images = st.items.length ? await uploadAttach(st) : [];
      if (!images) return;
      const item = await postRequest(askTarget(), ta.value, media, images);
      if (!item) return;
      ta.value = ''; attClear(st); ui.strip.textContent = '';
      if (tab === 'requests') renderAll();
    };
    ta.addEventListener('keydown', e => {
      enterReset(e);
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        const tg = askTarget();
        if (!ta.value.trim() && !(tg && !tg.kind && unsavedNote(tg.selector))) { enterAt = 0; return; }
        if (enterTwice()) send();
      }
    });
    $('.asksend').onclick = send;
    askSendFn = send;
  }

  function bubble(m) {
    return h('div', { class: 'bub ' + (m.from === 'ai' ? 'ai' : 'me') },
      h('div', { class: 'who' }, m.from === 'ai' ? 'AI' : `${m.name || ''}さん`, '　', fmt(m.at)),
      h('div', {}, dispText(m.text)),
      attImgs(m.images),
      (m.refs || []).length ? h('div', { class: 'meta' }, '指した要素：' + m.refs.map(r => `${r.mark}${r.element}`).join('　')) : null);
  }
  function showTarget(r) {
    const first = String(r.selector || '').split(',')[0].trim();
    let el = null;
    try { el = first ? document.querySelector(first) : null; } catch {}
    if (!el) { setStatus('このページには対象の要素が見つかりません。', 'err'); return; }
    selected = el; childTrail = []; scope = 'one';
    const g = r.group && groups.find(x => x.name === r.group);
    if (g) scope = 'g:' + g.id;
    tab = 'element'; openReq = null;
    el.scrollIntoView({ block: 'center' });
    renderAll(); updateBoxes();
  }
  function renderThread(r) {
    markSeen(r);
    main.append(h('button', { class: 'btn', onclick: () => { openReq = null; renderAll(); } }, '← 一覧に戻る'));
    main.append(h('div', { class: 'thead' },
      h('span', { class: 'badge st-' + viewStatus(r) }, STATUS[viewStatus(r)] || '未対応'),
      h('span', { class: 'meta' }, r.group ? `グループ「${r.group}」` : (r.element || '')),
      r.selector ? h('button', { class: 'btn small', onclick: () => showTarget(r) }, 'この要素を見る') : null));
    const box = h('div', { class: 'thread' });
    box.append(bubble({ from: 'designer', name: r.author, text: dispText(r.text), at: r.at, refs: r.refs, images: r.images }));
    for (const m of r.messages || []) box.append(bubble(m));
    const wl = workingLine(viewStatus(r));
    if (wl) box.append(wl);
    main.append(box);
    const ta = h('textarea', { placeholder: r.status === 'done' ? '続けて頼む（送ると「未対応」に戻ります）' : '続けて書く（Enterで送る／Shift+Enterで改行）' });
    ta.value = drafts[r.id] || '';
    ta.addEventListener('input', () => { drafts[r.id] = ta.value; });
    const st = attState('r:' + r.id), ui = attachUI(st, ta, m => setStatus(m, 'err'));
    const send = async () => {
      let text = ta.value.trim();
      if (!text || !requireAuthor()) return;
      const images = st.items.length ? await uploadAttach(st) : [];
      if (!images) return;
      const note = unsavedNote(r.selector);
      if (note) { text += note; handOff(r.selector); }
      let refs = [];
      if (chatRefs.length) ({ refs, text } = takeRefs(text));
      try {
        const res = await fetch(API + '/__tuner/message', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: r.id, text, author: authorInput.value.trim(), refs, images }) });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error);
        Object.assign(r, j.item);
        drafts[r.id] = ''; attClear(st);
        setStatus(aiAuto ? '続きを送りました。AI が作業を始めます。' : '続きを送りました。Claude / Codex に「design-tuner の依頼を処理して」と伝えてください。', 'ok');
        renderAll();
      } catch (e) { setStatus('送れませんでした: ' + e.message, 'err'); }
    };
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); } });
    main.append(ta, ui.strip, h('div', { style: 'margin-top:6px;display:flex;gap:6px' }, ui.btn, ui.input, h('button', { class: 'btn primary', onclick: send }, '送る')));
    requestAnimationFrame(() => { main.scrollTop = main.scrollHeight; });
  }
  // ツール改善：design-tuner 自体への要望・不具合。サイトの依頼とは分けて、AI が本体のリポジトリで直す
  function renderToolRequests() {
    const r = openReq && requests.find(x => x.id === openReq && x.kind === 'tool');
    if (r) return renderThread(r);
    openReq = null;
    const updBox = h('div', { class: 'repobox', style: 'margin:0 0 10px;display:none' });   // 気づきやすいよう、いちばん上に出す
    main.append(updBox);
    (async () => {
      let fork = false;
      try { fork = !!(await (await fetch(API + '/__tuner/tool-repo')).json()).fork; } catch {}
      if (updBox.isConnected) { updBox.style.display = ''; fillUpdateBox(updBox, false, fork); }
    })();
    main.append(h('p', { class: 'hint' }, 'このパネル（design-tuner）自体への「こうしてほしい」「ここがおかしい」を送る欄です。サイトの修正は「AIへの依頼」へ。'));
    const ta = h('textarea', { class: 'tooltext', rows: 5, placeholder: '例：余白の欄をもっと大きくしてほしい／画像を置くと位置がずれる（Enterで送る／Shift+Enterで改行）' });
    ta.value = drafts.__tool || '';
    ta.addEventListener('input', () => { drafts.__tool = ta.value; });
    const st = attState('__tool'), ui = attachUI(st, ta, m => setStatus(m, 'err'));
    const send = async () => {
      const text = ta.value.trim();
      if (!text) return;
      const images = st.items.length ? await uploadAttach(st) : [];
      if (!images) return;
      const item = await postRequest({ selector: '', group: '', element: 'design-tuner 本体', kind: 'tool' }, text + `\n（画面幅 ${window.innerWidth}px・${navigator.userAgent.includes('Mac') ? 'Mac' : navigator.userAgent.includes('Windows') ? 'Windows' : 'その他'}）`, 'all', images);
      if (!item) return;
      drafts.__tool = ''; attClear(st);
      renderAll();
    };
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); } });
    main.append(ta, ui.strip, h('div', { style: 'margin:6px 0 10px;display:flex;gap:6px' }, ui.btn, ui.input, h('button', { class: 'btn primary', onclick: send }, 'ツールの改善を送る')));
    const repoBox = h('div', { class: 'repobox' }, h('span', { class: 'meta' }, '直したものの状態を確認中…'));
    main.append(repoBox);
    fillRepoBox(repoBox);
    reqList(requests.filter(q => q.kind === 'tool'));
  }
  // 本家の直しをパネルに反映する：①依頼が届く → ②取り込む（GitHub でマージ）→ ③パネルに反映（手元の本体 → このサイトのコピー）
  //   本家を直接使うパネルは、届いた依頼の一覧と反映の状態を1つの欄にまとめ、「取り込んで反映する」まで1回で済ませる。
  //   写し（フォーク）は「パネルの更新」だけ（本家に新しい直しがあるとき「パネルに反映する」）
  var updBusy = false, updMsg = '', updFocusAt = 0, updRedraw = null, updFocusBound = false, updInfo = null;
  async function loadUpdate(refresh) {
    try { updInfo = await (await fetch(API + '/__tuner/tool-update' + (refresh ? '?refresh=1' : ''))).json(); } catch { updInfo = null; }
    updateIncomingBadge();
    return updInfo;
  }
  // 反映が済んだあとの表示（サーバーが入れ替わるときは、つながるまで待ってからページを読み込み直す）。読み込み直しに入ったら true
  async function afterToolUpdate(j, label) {
    const guide = j.guideChanged ? ' AI に「design-tuner の案内も最新にして」と頼んでください。' : '';
    const done = label + (j.updated ? `（${j.updated}ファイル）。` : '。') + guide;
    setStatus(done, 'ok');
    if (!j.restarting) return false;
    setStatus('サーバーを起動し直しています…', 'ok');
    await new Promise(r => setTimeout(r, 1500));
    let up = false;
    for (let i = 0; i < 28 && !up; i++) {
      try { up = (await fetch(API + '/__tuner/ai', { cache: 'no-store' })).ok; } catch {}
      if (!up) await new Promise(r => setTimeout(r, 600));
    }
    if (!up) { setStatus('サーバーがつながりませんでした。しばらくしてからページを開き直してください。', 'err'); return false; }
    if (isDirty()) { showReloadNotice(label + '。保存していない調整があるので、保存するか元に戻してから再読み込みしてください。' + guide); return false; }
    autoReload(label + '。読み込み直します…' + guide, done);
    return true;
  }
  async function fillUpdateBox(box, refresh, fork) {
    const sec = h('div', { 'data-updsec': '1' });
    box.append(sec);
    sec.append(h('div', { class: 'meta' }, '確認しています…'));
    let d = null, inc = null;
    const load = async rf => {
      const [u, i] = await Promise.all([loadUpdate(rf), fork ? null : loadIncoming(rf)]);
      d = u; inc = i;
    };
    const draw = () => {
      if (!box.isConnected || !sec.isConnected) return;
      sec.innerHTML = '';
      const canUpdate = !!d && d.supported === true;
      const prs = !fork && inc && inc.incoming && !inc.ghError ? (inc.prs || []) : [];
      if (!canUpdate && !(inc && inc.incoming)) { sec.remove(); box.style.display = 'none'; if (updRedraw === redraw) updRedraw = null; return; }   // どちらも使えない起動のときは何も出さない
      const rl = h('button', { class: 'btn', style: 'margin-left:auto;padding:1px 8px;font-size:10px;white-space:nowrap;flex:none' }, '確認し直す');
      rl.disabled = updBusy;
      rl.onclick = () => redraw(true);
      const title = fork ? 'パネルの更新' : canUpdate ? '本家の直しを反映する' : '本家に届いている取り込み依頼';
      sec.append(h('div', { style: 'display:flex;align-items:center;gap:6px' }, h('b', { style: 'font-size:12px;white-space:nowrap;flex:none' }, title), rl));
      const behind = canUpdate ? d.behind || 0 : 0, files = canUpdate ? d.siteFiles || [] : [];
      const stale = canUpdate && d.exists !== false && !d.error && (behind > 0 || d.needsMerge || files.length > 0 || d.serverStale);
      const blocked = !canUpdate || updBusy || (d && d.dirty > 0);
      // 流れ（今いる段だけ色を付ける）。写しには出さない
      if (!fork && canUpdate) {
        const stage = prs.length ? 2 : stale ? 3 : 0;
        const chip = (n, t) => h('div', { style: `flex:1 1 0;min-width:0;text-align:center;padding:3px 1px;border-radius:4px;font-size:10px;line-height:1.35;border:1px solid ${stage === n ? '#0969da' : '#d0d7de'};background:${stage === n ? '#ddf4ff' : '#f6f8fa'};color:${stage === n ? '#0969da' : '#6e7781'};font-weight:${stage === n ? 700 : 400}` }, t);
        const arrow = () => h('span', { style: 'flex:none;color:#8c959f;font-size:10px' }, '→');
        sec.append(h('div', { style: 'display:flex;align-items:center;gap:3px;margin-top:6px' }, chip(1, '① 依頼が届く'), arrow(), chip(2, '② 取り込む'), arrow(), chip(3, '③ パネルに反映')));
      }
      const runUpdate = async (url, body, label, confirmMsg) => {
        if (isDirty()) { setStatus('先に保存してください（保存していない調整があるため、止めました）。', 'err'); return; }
        if (confirmMsg && !window.confirm(confirmMsg)) return;
        updBusy = true; updMsg = body ? '本家に取り込んでいます…' : 'パネルに反映しています…'; draw();
        const t2 = body ? setTimeout(() => { if (updBusy) { updMsg = 'パネルに反映しています…'; draw(); } }, 2500) : 0;
        let reloading = false;
        try {
          const res = await fetch(API + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
          const j = await res.json();
          if (!res.ok) throw new Error(j.error);
          if (j.ok === false) setStatus(j.merged ? `本家には取り込みました。パネルへの反映だけ失敗しました：${j.error}` : j.error, 'err');
          else reloading = await afterToolUpdate(j, label);
        } catch (e) { setStatus(e.message, 'err'); }
        clearTimeout(t2);
        updBusy = false; updMsg = '';
        if (!reloading && updRedraw) updRedraw(true);
      };
      // ② 届いた依頼
      if (!fork && inc && inc.incoming) {
        if (inc.ghError) sec.append(h('div', { class: 'meta', style: 'margin-top:6px' }, 'GitHub から一覧を取れませんでした（gh にログインしているか確認してください）'));
        for (const p of prs) {
          const conflict = p.mergeable === 'CONFLICTING';
          const card = h('div', { class: 'req', style: 'margin:6px 0 0;word-break:break-all' },
            h('b', { style: 'font-size:12px' }, `#${p.number} ${p.title}`),
            h('div', { class: 'meta' }, `${p.from || p.author}さん ・ ${fmt(p.createdAt)}`),
            h('a', { href: p.url, target: '_blank', rel: 'noopener', style: 'color:#0969da;font-size:11px' }, '中身を見る'));
          if (p.draft) card.append(h('div', { class: 'meta' }, '下書きなので、まだ取り込めません'));
          else if (conflict) card.append(h('div', { class: 'meta' }, 'ほかの直しとぶつかっていて取り込めません。AI に相談してください'));
          else if (canUpdate) {
            const mb = h('button', { class: 'btn' + (blocked ? '' : ' primary'), style: 'margin-top:4px' }, '取り込んで反映する');
            mb.disabled = blocked || !p.headSha;
            mb.onclick = () => runUpdate('/__tuner/tool-pr-merge', { number: p.number, headSha: p.headSha }, '反映しました',
              `#${p.number}『${p.title}』を本家に取り込みます。design-tuner を使う全員に届く直しになり、このサイトのパネルにもすぐ反映します。よろしいですか？`);
            card.append(h('div', {}, mb));
          }
          sec.append(card);
        }
      }
      // ③ 取り込み済みで、まだパネルに入っていない直し
      let msg = '';
      if (canUpdate) {
        if (updBusy) msg = updMsg || '反映しています…';
        else if (d.exists === false) msg = 'まだ本体がこの PC にありません。押すと用意します。';
        else if (d.dirty) msg = 'AI が直している途中です。終わってから反映できます。';
        else if (d.error) msg = 'GitHub の最新を確かめられませんでした';
        else if (stale) msg = fork ? (behind > 0 || d.needsMerge ? `本家に新しい直しが ${behind}件あります。` : files.length ? 'このサイトのパネルが古いままです。' : 'パネルのサーバーの入れ替えが残っています。')
          : behind > 0 || d.needsMerge ? `取り込み済みで、このパネルにまだ入っていない直しが ${behind}件あります。` : files.length ? 'このサイトのパネルが古いままです。' : 'パネルのサーバーの入れ替えが残っています。';
        else if (fork) msg = 'このパネルは最新です。';
        else if (!prs.length && !(inc && inc.ghError)) msg = '届いている依頼はありません。このパネルは最新です。';
        else if (updBusy) msg = '';
      } else if (!fork && !prs.length && inc && inc.incoming && !inc.ghError) msg = '届いている取り込み依頼はありません。';
      if (msg) sec.append(h('div', { class: 'meta', style: 'margin-top:6px' }, msg));
      if (canUpdate && !updBusy && !d.dirty && !d.error && stale) for (const c of d.commits || []) sec.append(h('div', { class: 'meta' }, '・' + c));
      if (canUpdate && (stale || d.exists === false || updBusy)) {
        const can = !updBusy && !(d.dirty > 0);
        const btn = h('button', { class: 'btn' + (can ? ' primary' : '') }, 'パネルに反映する');
        btn.disabled = !can;
        btn.onclick = () => runUpdate('/__tuner/tool-update', null, '反映しました');
        sec.append(h('div', { style: 'margin-top:6px;display:flex' }, btn));
      }
      if (!fork && canUpdate && !updBusy && (prs.length || stale)) sec.append(h('div', { class: 'meta', style: 'margin-top:6px' }, (prs.length ? 'GitHub の画面でマージしたときは、ここに戻って「パネルに反映する」を押します。' : '') + 'ほかのサイトには、それぞれのパネルで反映します。'));
    };
    const redraw = async rf => {
      if (!sec.isConnected) return;
      if (rf) { sec.innerHTML = ''; sec.append(h('div', { class: 'meta' }, '確認しています…')); }
      await load(rf);
      draw();
    };
    updRedraw = redraw;
    // GitHub のタブでマージして戻ってきたとき、古い表示のままにならないよう取り直す（5秒に1回まで・反映している最中は除く）
    if (!updFocusBound) {
      updFocusBound = true;
      window.addEventListener('focus', () => {
        if (updBusy || !updRedraw || Date.now() - updFocusAt < 5000) return;
        const cur = shadow.querySelector('[data-updsec]');
        if (!cur || !cur.isConnected) return;
        updFocusAt = Date.now();
        updRedraw(true);
      });
    }
    await load(!!refresh);
    draw();
  }
  // AI が本体のリポジトリで直してコミットしたものを、ボタンで GitHub に送る
  let pushing = false, prSending = false;
  async function fillRepoBox(box) {
    let st;
    try { st = await (await fetch(API + '/__tuner/tool-repo')).json(); } catch { box.innerHTML = ''; return; }
    if (!box.isConnected) return;
    box.innerHTML = '';
    if (!st.exists) { box.append(h('span', { class: 'meta' }, 'まだ直したものはありません（最初のツール改善のときに AI が用意します）。')); return; }
    const can = !pushing && !st.dirty && (st.ahead > 0 || !st.upstream);
    const msg = pushing ? 'GitHub に送っています…' : st.dirty ? 'AI が直している途中です。' : st.ahead ? `GitHub にまだ送っていない修正が ${st.ahead}件あります。` : st.upstream ? 'GitHub に送っていない修正はありません。' : 'まだ GitHub に送っていません。';
    box.append(h('div', { class: 'meta' }, msg));
    for (const c of st.commits || []) box.append(h('div', { class: 'meta' }, '・' + c));
    const btn = h('button', { class: 'btn' + (can ? ' primary' : '') }, 'GitHub に送る（push）');
    btn.disabled = !can;
    btn.onclick = async () => {
      pushing = true; fillRepoBox(box);
      try {
        const res = await fetch(API + '/__tuner/tool-push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error);
        setStatus(j.pushed ? `GitHub に送りました（${j.pushed}件）。` : (j.message || 'GitHub に送りました。'), 'ok');
      } catch (e) { setStatus(e.message, 'err'); }
      pushing = false; if (box.isConnected) fillRepoBox(box);
    };
    box.append(h('div', { style: 'margin-top:6px;display:flex' }, btn));
    if (st.fork) fillPrSection(box, st);
  }
  // 本家を直接使っているとき：本家に届いている取り込み依頼の一覧（見るだけ。取り込みは GitHub 側で決める）
  var incoming = null, incomingAt = 0;
  async function loadIncoming(refresh) {
    try { incoming = await (await fetch(API + '/__tuner/tool-prs-incoming' + (refresh ? '?refresh=1' : ''))).json(); } catch { incoming = null; }
    incomingAt = Date.now();
    updateIncomingBadge();
    return incoming;
  }
  function updateIncomingBadge() {
    const b = shadow.querySelector('nav button[data-tab="tool"]'); if (!b) return;
    const np = incoming && incoming.incoming && incoming.prs ? incoming.prs.length : 0;
    const stale = !!(updInfo && updInfo.supported && updInfo.exists !== false && !updInfo.error && ((updInfo.behind || 0) > 0 || updInfo.needsMerge || (updInfo.siteFiles || []).length || updInfo.serverStale));
    const n = np + (stale ? 1 : 0);
    let s = b.querySelector('.tabcount');
    if (!n) { if (s) s.remove(); return; }
    if (!s) { s = document.createElement('span'); s.className = 'tabcount'; b.append(s); }
    s.textContent = n; s.title = [np ? `本家に届いている取り込み依頼が ${np}件あります` : '', stale ? 'パネルに反映していない直しがあります' : ''].filter(Boolean).join(' ／ ');
  }
  // 写し（フォーク）の直しを、本家に取り込んでもらう依頼（プルリクエスト）
  async function fillPrSection(box, st) {
    const sec = h('div', { style: 'margin-top:8px;padding-top:8px;border-top:1px dotted #d0d7de' });
    box.append(sec);
    sec.append(h('div', { class: 'meta' }, `本家（${st.upstreamRepo}）への取り込み依頼`));
    let pr = null;
    try { pr = (await (await fetch(API + '/__tuner/tool-pr')).json()).pr; } catch {}
    if (!box.isConnected) return;
    const open = !!pr && pr.state === 'OPEN';
    if (pr) {
      const label = { OPEN: '受付中', MERGED: '取り込み済み', CLOSED: '閉じられた' }[pr.state] || pr.state;
      const a = h('a', { href: pr.url, target: '_blank', rel: 'noopener', style: 'color:#0969da;word-break:break-all' }, `取り込み依頼 #${pr.number}（状態：${label}）`);
      sec.append(h('div', { class: 'meta', style: 'margin-top:4px' }, a));
    }
    const can = !pushing && !prSending && !st.dirty && !st.isDefaultBranch;
    const pbtn = h('button', { class: 'btn' + (can ? ' primary' : ''), style: 'max-width:100%;white-space:normal' }, prSending ? '依頼を出しています…' : open ? '依頼の中身を更新する' : '本家に取り込み依頼を出す');
    pbtn.disabled = !can;
    pbtn.onclick = async () => {
      if (!window.confirm(`本家（${st.upstreamRepo}）の持ち主に、この直しを取り込んでもらう依頼を出します。よろしいですか？`)) return;
      prSending = true; fillRepoBox(box);
      try {
        const res = await fetch(API + '/__tuner/tool-pr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error);
        setStatus(j.updated ? `取り込み依頼 #${j.number} の中身を更新しました` : `本家に取り込み依頼を出しました：#${j.number}`, 'ok');
      } catch (e) { setStatus(e.message, 'err'); }
      prSending = false; if (box.isConnected) fillRepoBox(box);
    };
    const row = h('div', { style: 'margin-top:6px;display:flex;flex-wrap:wrap;gap:6px;align-items:center' }, pbtn);
    if (st.isDefaultBranch) row.append(h('span', { class: 'meta' }, '作業用のブランチで直したものだけ出せます'));
    sec.append(row);
  }
  function renderRequests() {
    const r = openReq && requests.find(x => x.id === openReq && x.kind !== 'tool');
    if (r) return renderThread(r);
    openReq = null;
    main.append(h('p', { class: 'hint' }, 'AI に頼んだことの一覧です。押すと、やりとりの続きを書けます。新しい指示は、いちばん下の欄からいつでも送れます。'));
    const pend = texts.filter(t => t.status === 'open');
    if (pend.length) {
      main.append(h('h4', {}, `文章の書き換え（AI の反映待ち ${pend.length}件）`));
      for (const t of [...pend].reverse()) main.append(h('div', { class: 'req' },
        h('div', {}, h('span', { class: 'badge st-open' }, '未反映'), t.newText),
        h('div', { class: 'meta' }, `元：${t.oldText.slice(0, 60)}`),
        h('div', { class: 'meta' }, `${t.author || ''}さん ・ ${fmt(t.at)} ・ ${t.page}`)));
      main.append(h('h4', {}, 'AIへの依頼'));
    }
    reqList(requests.filter(q => q.kind !== 'tool'));
  }
  function reqList(items) {
    if (!items.length) { main.append(h('p', { class: 'hint' }, 'まだ依頼はありません。')); return; }
    // 完了していて「新着」が付いているものを、まとめて既読にする
    const doneUnread = items.filter(q => q.status === 'done' && isUnread(q));
    if (doneUnread.length) main.append(h('div', { style: 'margin:4px 0 8px;display:flex' }, h('button', { class: 'btn', title: '完了した依頼の「新着」の印を、まとめて消します', onclick: () => {
      for (const q of doneUnread) seen[q.id] = aiCount(q);
      localStorage.setItem(LS + 'seen', JSON.stringify(seen)); updateReqBadge(); renderAll();
      setStatus(`完了した ${doneUnread.length}件 を既読にしました。`, 'ok');
    } }, `完了したものをすべて既読にする（${doneUnread.length}件）`)));
    const order = { question: 0, doing: 1, ack: 1, wait: 2, open: 2, done: 3 };
    const list = [...items].sort((x, y) => (order[viewStatus(x)] ?? 2) - (order[viewStatus(y)] ?? 2) || String(y.updatedAt || y.at).localeCompare(String(x.updatedAt || x.at)));
    for (const q of list) {
      const last = (q.messages || []).slice(-1)[0];
      const vs = viewStatus(q);
      main.append(h('div', { class: 'req clickable' + (q.status === 'done' ? ' done' : '') + (vs === 'doing' || vs === 'ack' ? ' busy' : ''), onclick: () => { openReq = q.id; renderAll(); } },
        h('div', {}, h('span', { class: 'badge st-' + vs }, STATUS[vs] || '未対応'), isUnread(q) ? h('span', { class: 'newdot' }, '新着') : null, dispText(q.text)),
        workingLine(vs),
        last ? h('div', { class: 'meta' }, `${last.from === 'ai' ? 'AI' : (last.name || '') + 'さん'}：${dispText(last.text).length > 50 ? dispText(last.text).slice(0, 50) + '…' : dispText(last.text)}`) : null,
        h('div', { class: 'meta' }, `${q.author || ''}さん ・ ${fmt(q.at)} ・ ${q.group ? 'グループ「' + q.group + '」' : (q.element || '')}`)));
    }
  }
  // AI の返事・状態の変化を拾うため、5秒ごとに読み直す（書いている途中は画面を作り直さない）
  let lastReqJson = '';
  let aiAuto = false, loadedMtimes = '', loadedToolVer = '', toolNoticeShown = false;
  // 再読み込みしても、開いていたタブ・スレッド・スクロール位置を戻す
  // 打ち込み中の文字・【…】の印・カーソル位置も覚えて戻す。キーを打っている最中（1.5秒以内）は待ってから読み込み直す
  let lastTypeAt = 0;
  shadow.addEventListener('input', e => { if (e.target.tagName === 'TEXTAREA' && e.isTrusted) lastTypeAt = Date.now(); }, true);   // 自分で打ったときだけ（【…】の自動挿入は数えない）
  function autoReload(msg, after = 'AI の作業を反映しました。') {
    setStatus(msg, 'ok');
    const go = () => {
      if (Date.now() - lastTypeAt < 1500) { setTimeout(go, 800); return; }   // 打っている最中は待つ
      const ask = $('.asktext');
      const a = shadow.activeElement;
      const thread = $('main textarea');
      if (thread && openReq) drafts[openReq] = thread.value;
      const state = { tab, openReq, y: window.scrollY, at: Date.now(), after,
        ask: ask.value, drafts,
        focus: a === ask ? 'ask' : (a && a === thread ? 'thread' : ''), caret: a && a.tagName === 'TEXTAREA' ? [a.selectionStart, a.selectionEnd] : null,
        refs: chatRefs.map(r => ({ n: r.n, selector: r.selector, mark: r.mark, desc: r.desc, many: !!r.els })) };
      try { sessionStorage.setItem(LS + 'restore', JSON.stringify(state)); } catch {}
      location.reload();
    };
    setTimeout(go, 1200);
  }
  function restoreAfterReload() {
    let r = null;
    try { r = JSON.parse(sessionStorage.getItem(LS + 'restore') || 'null'); sessionStorage.removeItem(LS + 'restore'); } catch {}
    if (!r || Date.now() - r.at > 60000) return;
    tab = r.tab || tab; openReq = r.openReq || null;
    // 打ち込み中だった文字と【…】の印を戻す
    if (r.ask) $('.asktext').value = r.ask;
    Object.assign(drafts, r.drafts || {});
    for (const x of r.refs || []) {
      let els = [];
      try { els = [...document.querySelectorAll(x.selector)]; } catch {}
      if (!els.length) continue;
      chatRefs.push({ n: x.n, selector: x.selector, mark: x.mark, desc: x.desc, el: els[0], ...(x.many ? { els } : {}) });
      refSeq = Math.max(refSeq, x.n);
    }
    setTimeout(() => {
      window.scrollTo(0, r.y || 0);
      renderChatRefs(); updateBoxes();
      const ta = r.focus === 'ask' ? $('.asktext') : r.focus === 'thread' ? $('main textarea') : null;
      if (ta) { ta.focus(); if (r.caret) { ta.selectionStart = r.caret[0]; ta.selectionEnd = r.caret[1]; } }
      setStatus(r.after || 'AI の作業を反映しました。', 'ok');
    }, 400);
  }
  function showReloadNotice(msg) {
    const st = $('.status');
    st.className = 'status ok notice';
    st.innerHTML = '';
    st.append(h('span', {}, msg), h('button', { class: 'btn small', onclick: () => {
      if (isDirty()) { setStatus('保存していない調整があります。保存するか「元に戻す」で戻してから再読み込みしてください。', 'err'); return; }
      location.reload();
    } }, '再読み込み'));
  }
  async function pollAI() {
    try {
      const a = await (await fetch(API + '/__tuner/ai?page=' + encodeURIComponent(pagePath()))).json();
      aiAuto = a.mode === 'claude' || (a.mode === 'monitor' && a.watching);
      const st = $('.aistate');
      st.title = '';
      st.classList.toggle('busy', !!a.working);
      if (a.error) st.textContent = `⚠ ${a.error}`;
      else if (a.working) st.textContent = '● AI 作業中…';
      else if (a.mode === 'monitor') {
        st.textContent = a.watching ? 'AI：Claude Code が待機中' : '⚠ AI 未接続';
        if (!a.watching) st.title = 'Claude Code に「編集モード起動して」と頼むと、AI が見張りを始めて、送った指示にすぐ対応します。';
      } else st.textContent = a.mode === 'claude' ? 'AI：自動で対応' : 'AI：手動';
      // パネル自体が新しくなったら（--tool-from で開発者の PC から読んでいるとき）入れ替える
      if (a.toolVer) {
        if (!loadedToolVer) loadedToolVer = a.toolVer;
        else if (a.toolVer !== loadedToolVer && !toolNoticeShown) {
          toolNoticeShown = true;
          if (!isDirty()) autoReload('パネルが新しくなりました。読み込み直します…', 'パネルを新しくしました。');
          else showReloadNotice('パネルが新しくなりました。保存するか元に戻してから再読み込みしてください。');
        }
      }
      // AI などが HTML・CSS を直接書き換えたら、スマホ・iPad のプレビューだけ読み直す（親のページは読み直さない）
      if (a.pageMtimes) {
        if (loadedPageMtimes && a.pageMtimes !== loadedPageMtimes) pvReloadAll();
        loadedPageMtimes = a.pageMtimes;
      }
      if (loadedMtimes && a.mtimes !== loadedMtimes && !a.working && !fileNoticeShown) {
        fileNoticeShown = true;
        showReloadNotice('AI がファイルを更新しました。再読み込みすると反映されます。');
      }
    } catch {}
  }
  let fileNoticeShown = false, loadedPageMtimes = '';
  async function pollRequests() {
    if (collapsed) return;
    pollAI();
    try {
      const list = await (await fetch(API + '/__tuner/requests')).json();
      const nowDone = list.filter(r => r.status === 'done' && (requests.find(x => x.id === r.id) || {}).status !== 'done');
      if (lastReqJson && nowDone.length) {
        // AI の作業が終わったら、自動で再読み込みして反映を見せる（保存していない調整があるときだけは、消えないようボタンで）
        if (!isDirty()) autoReload(`AI の作業が終わりました（${nowDone.length}件）。再読み込みします…`);
        else showReloadNotice(`AI の作業が終わりました（${nowDone.length}件）。保存していない調整があるので、保存するか元に戻してから再読み込みしてください。`);
      }
      const js = JSON.stringify(list);
      if (js === lastReqJson) return;
      lastReqJson = js; requests = list;
      updateReqBadge();
      // スレッドの返信欄で書いている途中だけは作り直さない（下の指示欄は main の外なので関係ない）
      const a = shadow.activeElement;
      const typingInThread = a && a.tagName === 'TEXTAREA' && main.contains(a) && a.value.trim();
      if ((tab === 'requests' || tab === 'tool') && !typingInThread) renderAll();
    } catch {}
  }
  setInterval(pollRequests, 5000);
  // 本家に届いた取り込み依頼の件数：パネルを開いたとき1回、以後5分おき
  loadIncoming(false); loadUpdate(false); setInterval(() => { loadIncoming(true); loadUpdate(true); }, 300000);

  // ---------- 選択モード ----------
  const hoverBox = $('.hover'), selBox = $('.sel'), mBox = $('.sel-margin'), pBox = $('.sel-padding');
  const inPanel = e => { const p = e.composedPath(); return p.includes(hostEl) || p.includes(ovlHost); };
  function place(el, box) {
    const r = boxRect(el);
    Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  }
  // 選んでいる要素の枠は、選択モードをオフにしても残す（グループタブとパネルをたたんだ時だけ消す）
  function drawGroupBoxes() {
    const wrap = $('.gboxes');
    wrap.innerHTML = '';
    const g = tab === 'group' ? activeGroup() : tab === 'element' ? scopeGroup() : null;
    if (!g || collapsed) return;
    let first = true;
    for (const m of g.members) {
      let els = [];
      try { els = [...document.querySelectorAll(m)]; } catch {}
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        const b = h('div', { class: 'gbox', style: `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;--gc:${g.color}` });
        if (first) { b.append(h('span', {}, g.name)); first = false; }
        wrap.append(b);
      }
    }
  }
  function drawMultiBoxes() {
    const wrap = $('.mboxes');
    wrap.innerHTML = '';
    if (!isMulti() || tab !== 'element' || collapsed) return;
    multiSel.forEach((el, i) => {
      if (!document.contains(el)) return;
      const r = el.getBoundingClientRect();
      const isKey = alignBase === 'key' && el === alignKeyEl();
      const b = h('div', { class: 'mbox' + (isKey ? ' mkey' : ''), style: `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px` });
      if (i === 0) b.append(h('span', {}, `範囲で選んだ ${multiSel.length}個`));
      if (isKey) b.append(h('b', {}, '基準'));
      wrap.append(b);
    });
  }
  // 置いた仮の画像の右下につまみ（大きさ変更）。画像ごとに1つ、動かす・スクロールに合わせて付け直す
  function placePvHandles() {
    const box = $('.dphs');
    const imgs = [...document.querySelectorAll('.__dt-dropped')];
    for (const hd of [...box.children]) if (!imgs.includes(hd._pv)) hd.remove();
    for (const pv of imgs) {
      let hd = [...box.children].find(x => x._pv === pv);
      if (!hd) {
        hd = h('div', { class: 'dph', title: 'ドラッグで大きさを変える（縦横比はそのまま）' }, h('em'));
        hd._pv = pv; box.append(hd);
        let st = null;
        hd.addEventListener('pointerdown', e => {
          if (e.button !== 0) return;
          e.preventDefault(); e.stopPropagation();
          const r = pv.getBoundingClientRect();
          st = { x: e.clientX, y: e.clientY, w: r.width, k: r.width / Math.max(1, r.height) };
          if (pv._text) { pv.style.width = Math.round(r.width) + 'px'; }
          hd.setPointerCapture(e.pointerId); hd.classList.add('on');
        });
        hd.addEventListener('pointermove', e => {
          if (!st) return;
          if (pv._text) {   // 置いた文字：左上は止めて、幅だけ変える
            const w = Math.max(40, Math.round(st.w + e.clientX - st.x));
            pv.style.width = w + 'px'; hd.querySelector('em').textContent = `幅 ${w}`; placePvHandles();
            return;
          }
          // 中心は動かさない（translate(-50%,-50%) なので幅だけ変える）。つまみがポインタに付いてくるよう、幅の変化は動かした量の2倍（縦横の大きいほうに合わせる）
          const w = Math.max(24, Math.round(st.w + 2 * (Math.abs(e.clientX - st.x) >= Math.abs((e.clientY - st.y) * st.k) ? e.clientX - st.x : (e.clientY - st.y) * st.k)));
          pv.style.maxWidth = 'none'; pv.style.width = w + 'px'; pv.style.height = 'auto';
          hd.querySelector('em').textContent = `${w} × ${Math.round(w / st.k)}`;
          placePvHandles(); if (typeof placeTbar === 'function') placeTbar();
        });
        const end = () => {
          if (!st) return;
          st = null; hd.classList.remove('on');
          suppressClick = true;
          if (pv._onMoved) pv._onMoved();
        };
        hd.addEventListener('pointerup', end); hd.addEventListener('pointercancel', end);
      }
      const r = pv.getBoundingClientRect();
      hd.style.left = r.right + 'px'; hd.style.top = r.bottom + 'px';
    }
  }
  function updateBoxes() {
    placePvHandles(); placeTbar();
    pvFocus();
    pvSelState();
    if (editing) placeEditLabel();
    drawGroupBoxes();
    drawRefBoxes();
    drawMultiBoxes();
    if (!selected || !document.contains(selected) || collapsed || tab === 'group' || isMulti()) { selBox.style.display = mBox.style.display = pBox.style.display = 'none'; rh.style.display = 'none'; bandEls.forEach(n => { if (!n.classList.contains('on')) n.style.display = 'none'; }); return; }
    if (psOk()) {   // 図形（飾り）を選んでいるときは、飾りの四角だけに枠を出す
      const b = psBox(selected, selPs);
      mBox.style.display = pBox.style.display = 'none'; rh.style.display = 'none'; bandEls.forEach(n => { if (!n.classList.contains('on')) n.style.display = 'none'; });
      if (!b) { selBox.style.display = 'none'; rh.style.display = 'none'; return; }
      Object.assign(selBox.style, { display: 'block', left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px' });
      rh.classList.add('img'); rh.classList.remove('norot');   // 画像と同じつまみ（四隅は縦横比そのまま、辺は片方だけ、上の丸で回転）
      Object.assign(rh.style, { display: 'block', left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px' });
      selBox.querySelector('.tag').textContent = `図形（${PS_LAB[selPs]}）${psImgName(selected, selPs)}`;
      return;
    }
    place(selected, selBox);
    placeHandles();
    placeBands();
    selBox.querySelector('.tag').textContent = describe(selected);
    const r = boxRect(selected);
    const cs = gcs(selected);
    const px = k => parseFloat(cs[k]) || 0;
    const [mt, mr, mb, ml] = SIDES.map(s => Math.max(0, px('margin' + s[0].toUpperCase() + s.slice(1))));
    const [pt, pr, pb, pl] = SIDES.map(s => px('padding' + s[0].toUpperCase() + s.slice(1)));
    Object.assign(mBox.style, { display: 'block', left: r.left - ml + 'px', top: r.top - mt + 'px', width: r.width + ml + mr + 'px', height: r.height + mt + mb + 'px',
      borderWidth: `${mt}px ${mr}px ${mb}px ${ml}px` });
    Object.assign(pBox.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px',
      borderWidth: `${pt}px ${pr}px ${pb}px ${pl}px` });
  }
  // ---------- 背景の色の境目（2色の帯など、linear-gradient の px の境目）をドラッグで動かす ----------
  const bandsEl = $('.bands'), bandEls = [];
  const splitTop = str => { const out = []; let d = 0, cur = ''; for (const ch of str) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && d === 0) { out.push(cur.trim()); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur.trim()); return out; };
  // 要素の背景（computed）にある、縦向き linear-gradient の「色が切り替わる px の位置」を集める
  function hardStops(el) {
    const bg = gcs(el).backgroundImage;
    if (!bg || !bg.includes('linear-gradient(')) return [];
    const out = [];
    for (const layer of splitTop(bg)) {
      const m = layer.match(/^linear-gradient\((.*)\)$/s);
      if (!m) continue;
      let parts = splitTop(m[1]);
      if (/^(to |-?[\d.]+(deg|turn|rad|grad))/.test(parts[0])) {
        if (!/^(to bottom|180deg)$/.test(parts[0])) continue;   // 縦向き（上→下）だけ
        parts = parts.slice(1);
      }
      const stops = parts.map(p => { const mm = p.match(/^(.*?)\s+(-?[\d.]+)(px|%)$/); return mm ? { pos: +mm[2], u: mm[3] } : { pos: null, u: '' }; });
      for (let i = 0; i < stops.length - 1; i++) if (stops[i].u === 'px' && stops[i + 1].u === 'px' && stops[i].pos > 0 && stops[i + 1].pos <= stops[i].pos &&   // 次の色が同じ位置（または前より手前）から始まる＝くっきり切り替わる
         !out.some(o => o.px === stops[i].pos)) out.push({ px: stops[i].pos, layer, bg });
    }
    return out;
  }
  // 境目の値を決めている CSS 変数（background / background-image の中の var(--名前) で、いまの値がその px と同じもの）を探す
  function bandVarFor(el, px) {
    const names = new Set();
    const walk = list => {
      for (const r of list) {
        if (r.cssRules && !r.selectorText) { walk(r.cssRules); continue; }
        if (!r.selectorText || !r.cssText) continue;
        let ok = false; try { ok = el.matches(r.selectorText); } catch {}
        if (!ok) continue;
        for (const d of r.cssText.matchAll(/background(?:-image)?\s*:[^;}]*/g)) for (const v of d[0].matchAll(/var\(\s*(--[\w-]+)/g)) names.add(v[1]);
      }
    };
    for (const sh of document.styleSheets) {
      if (sh.ownerNode && sh.ownerNode.id === '__dt-live') continue;
      try { walk(sh.cssRules); } catch {}
    }
    const cs = gcs(el);
    for (const n of names) if (parseFloat(cs.getPropertyValue(n)) === px && /px\s*$/.test(cs.getPropertyValue(n).trim())) return n;
    return null;
  }
  // 帯の下端：縦向き linear-gradient（くっきり切り替わる境目がある層）の最後の帯が、下から何px手前で終わるか
  const colorOf = part => part.replace(/\s+(-?[\d.]+(px|%)|calc\(.*\))$/s, '');
  function bandBottomInfo(el) {
    const bg = gcs(el).backgroundImage;
    if (!bg || !bg.includes('linear-gradient(')) return null;
    const tops = hardStops(el);
    if (!tops.length) return null;
    const layers = splitTop(bg);
    const li = layers.findIndex(l => l === tops[0].layer);
    if (li < 0) return null;
    const m = layers[li].match(/^linear-gradient\((.*)\)$/s);
    let parts = splitTop(m[1]), dir = '';
    if (/^(to |-?[\d.]+(deg|turn|rad|grad))/.test(parts[0])) { dir = parts[0]; parts = parts.slice(1); }
    if (parts.length < 3) return null;
    const calcRe = /calc\(\s*100%\s*-\s*([\d.]+)px\s*\)$/;
    const n = parts.length, last = parts[n - 1], prev = parts[n - 2];
    let N = 0, base;
    if (calcRe.test(prev) && /\s0(px)?$/.test(last)) { N = parseFloat(prev.match(calcRe)[1]); base = parts.slice(0, -2); }
    else {
      const e = last.match(/\s(-?[\d.]+)(px|%)$/);
      if (/calc\(/.test(last) || (e && !(e[2] === 'px' ? +e[1] === 0 : +e[1] >= 100))) return null;
      base = parts.slice();
    }
    const bandColor = colorOf(N ? prev : last), firstColor = colorOf(parts[0]);
    return { N, layers, li, dir, base, bandColor, firstColor, tops: tops.filter(t => t.layer === tops[0].layer), bg };
  }
  // 下端 N px の形に組み直した background-image（N=0 なら元の形）。上の境目に CSS 変数があれば var() のまま戻す
  function bandBottomBg(el, info, N) {
    let body = info.base.join(', ');
    for (const t of info.tops) {
      const name = bandVarFor(el, t.px);
      if (name) body = body.replace(new RegExp(`(?<![\\d.])${t.px}px(?=,|$)`, 'g'), `var(${name})`);
    }
    if (N > 0) body += `, ${info.bandColor} calc(100% - ${N}px), ${info.firstColor} 0px`;
    const layers = info.layers.slice();
    layers[info.li] = `linear-gradient(${info.dir ? info.dir + ', ' : ''}${body})`;
    return layers.join(', ');
  }
  let botDrag = null, botNode = null;
  function placeBottomBand(ok, r) {
    if (!botNode) {
      const lab = h('em', {}), node = h('div', { class: 'bandh bot', title: 'ドラッグで色の帯の下端を動かす（Shift で10px ずつ）' }, h('i'), h('b', {}, '↕'), lab);
      node._lab = lab;
      node.addEventListener('pointerdown', e => {
        if (e.button !== 0 || !selected || !ctlSel) return;
        const info = bandBottomInfo(selected); if (!info) return;
        botDrag = { y0: e.clientY, n0: info.N, info, el: selected, sel: ctlSel };
        node.setPointerCapture(e.pointerId); node.classList.add('on'); lab.textContent = `帯の下端 ${info.N}px`;
        e.preventDefault(); e.stopPropagation();
      });
      node.addEventListener('pointermove', e => {
        if (!botDrag) return;
        let v = botDrag.n0 - (e.clientY - botDrag.y0);   // 上へ引くほど、帯の下の元の色が増える
        v = e.shiftKey ? Math.round(v / 10) * 10 : Math.round(v);
        v = Math.max(0, Math.min(v, botDrag.el.clientHeight));
        setProp('background-image', bandBottomBg(botDrag.el, botDrag.info, v), botDrag.sel);
        lab.textContent = `帯の下端 ${v}px`;
        updateBoxes();
      });
      const end = () => {
        if (!botDrag) return;
        botDrag = null; node.classList.remove('on');
        renderAll(); updateBoxes();
        setStatus('帯の下端を動かしました。保存すると CSS に書き込みます。', 'ok');
      };
      node.addEventListener('pointerup', end); node.addEventListener('pointercancel', end);
      botNode = node; $('.rh').after(node);   // 大きさ変更のつまみ（下の辺）より手前に出す
    }
    const info = ok ? bandBottomInfo(selected) : null;
    if (!info || !r) { if (!botDrag) botNode.style.display = 'none'; return; }
    if (!botDrag) botNode._lab.textContent = `帯の下端 ${info.N}px`;
    Object.assign(botNode.style, { display: 'block', left: r.left + 'px', width: r.width + 'px', top: r.top + selected.clientTop + selected.clientHeight - info.N + 'px' });
  }
  let bandDrag = null;
  // 色の境目のつまみを出す相手：選んだ要素自身に境目があればその要素、なければ親をさかのぼって最初に境目のある要素（セクションの中の .wrap などを選んでいても、親セクションの帯を動かせる）
  function bandHost(el) {
    if (!el) return null;
    if (hardStops(el).length) return el;
    for (let a = el.parentElement, d = 0; a && a !== document.body && a !== document.documentElement && d < 6; a = a.parentElement, d++) if (hardStops(a).length) return a;
    return null;
  }
  function placeBands() {
    const el = selected;
    const ok = el && document.contains(el) && ctlSel && tab === 'element' && !editing && !collapsed && !isMulti() && !cropping;
    const host = ok ? bandHost(el) : null;
    const stops = host ? hardStops(host) : [];
    if (bandDrag && bandDrag.stops && !ok) bandDrag = null;
    while (bandEls.length < stops.length) {
      const i = bandEls.length;
      const lab = h('em', {}), node = h('div', { class: 'bandh', title: 'ドラッグで色の境目を動かす（Shift で10px ずつ）' }, h('i'), h('b', {}, '↕'), lab);
      node._lab = lab;
      node.addEventListener('pointerdown', e => {
        if (e.button !== 0 || !selected || !ctlSel) return;
        const host = bandHost(selected); if (!host) return;
        const cur = hardStops(host)[i]; if (!cur) return;
        bandDrag = { i, y0: e.clientY, v0: cur.px, bg0: cur.bg, name: bandVarFor(host, cur.px), sel: host === selected ? ctlSel : uniqueSelector(host) };
        node.setPointerCapture(e.pointerId); node.classList.add('on'); lab.textContent = `色の境目 ${cur.px}px`;
        e.preventDefault(); e.stopPropagation();
      });
      node.addEventListener('pointermove', e => {
        if (!bandDrag || bandDrag.i !== i) return;
        let v = bandDrag.v0 + (e.clientY - bandDrag.y0);
        v = e.shiftKey ? Math.round(v / 10) * 10 : Math.round(v);
        v = Math.max(0, v);
        if (bandDrag.name) setProp(bandDrag.name, v + 'px', bandDrag.sel);
        else setProp('background-image', bandDrag.bg0.replace(new RegExp(`(?<![\\d.])(?<!- )${bandDrag.v0}px`, 'g'), `${v}px`), bandDrag.sel);   // calc(100% - Npx) の中の同じ数字は書き換えない
        lab.textContent = `色の境目 ${v}px`;
        updateBoxes();
      });
      const end = () => {
        if (!bandDrag || bandDrag.i !== i) return;
        const how = bandDrag.name ? `（${bandDrag.name} を変えました）` : '';
        bandDrag = null; node.classList.remove('on');
        renderAll(); updateBoxes();
        setStatus(`色の境目を動かしました${how}。保存すると CSS に書き込みます。`, 'ok');
      };
      node.addEventListener('pointerup', end); node.addEventListener('pointercancel', end);
      bandEls.push(node); bandsEl.append(node);
    }
    placeBottomBand(ok, ok ? boxRect(el) : null);
    const r = host ? boxRect(host) : null;
    bandEls.forEach((node, i) => {
      if (!r || !stops[i]) { node.style.display = 'none'; return; }
      node.title = host !== el ? `親（${describe(host)}）の色の境目：ドラッグで動かす（Shift で10px ずつ）` : 'ドラッグで色の境目を動かす（Shift で10px ずつ）';
      Object.assign(node.style, { display: 'block', left: r.left + 'px', width: r.width + 'px', top: r.top + host.clientTop + stops[i].px + 'px' });
    });
  }
  // ---------- 選んだ要素の端のつまみで大きさを変える（画像は縦横比そのまま） ----------
  const rh = $('.rh');
  const isImgEl = el => el && /^(IMG|PICTURE|VIDEO|svg|CANVAS)$/.test(el.tagName);
  function placeHandles() {
    const el = selected;
    const ok = el && ctlSel && tab === 'element' && !editing && !collapsed && !isMulti() && (isImgEl(el) || gcs(el).display !== 'inline');
    if (!ok) { rh.style.display = 'none'; return; }
    const r = boxRect(el);
    rh.classList.toggle('img', isImgEl(el));
    rh.classList.toggle('norot', !!cropping);   // トリミング中は回転の持ち手を出さない
    Object.assign(rh.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  }
  {
    const rot = rh.querySelector('.rot');
    let st = null;
    const angleAt = (e, c) => Math.atan2(e.clientX - c.x, -(e.clientY - c.y)) * 180 / Math.PI;   // 中心から真上が 0°、右回りがプラス
    rot.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !selected || !ctlSel) return;
      if (!psOk() && !canRotate(selected)) { setStatus('この要素は回転できません', 'err'); return; }
      const r = psOk() ? (psBox(selected, selPs) || selected.getBoundingClientRect()) : selected.getBoundingClientRect(), c = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      st = { c, a0: angleAt(e, c), v0: parseAngle(getVal('rotate', ctlSel).v), sel: ctlSel };
      rot.setPointerCapture(e.pointerId); rh.classList.add('on');
      e.preventDefault(); e.stopPropagation();
    });
    rot.addEventListener('pointermove', e => {
      if (!st) return;
      let v = st.v0 + (angleAt(e, st.c) - st.a0);   // 持ち手をつかんだ位置からの回し量（すでに回っていても飛ばない）
      v = normAngle(e.shiftKey ? Math.round(v / 15) * 15 : Math.round(v));
      setRotate(v, st.sel);
      rh.querySelector('.rhsize').textContent = `${v}°`;
      updateBoxes();
    });
    const end = () => {
      if (!st) return;
      st = null; rh.classList.remove('on'); renderAll(); updateBoxes();
      setStatus('回転しました。保存すると CSS に書き込みます。', 'ok');
    };
    rot.addEventListener('pointerup', end); rot.addEventListener('pointercancel', end);
    rot.addEventListener('dblclick', () => { if (!ctlSel) return; setRotate(0, ctlSel); renderAll(); updateBoxes(); setStatus('回転を0°に戻しました。', 'ok'); });
  }

  // 図形（飾り）の大きさ変更：画像のつまみと同じ操作（四隅＝縦横比そのまま・Shift で自由／辺＝片方だけ）。左・上のつまみは left／top も合わせて、反対側の辺を止める
  function psResizeStart(e) {
    const b = psBox(selected, selPs); if (!b || !ctlSel) return null;
    return { ps: true, mx: e.clientX, my: e.clientY, b, spec: psSpec(selected, selPs), psel: pseudoSel(currentSelector(), selPs) };
  }
  function psResizeStep(kind, st, dx, dy, e) {
    const b = st.b, H = kind.includes('l') ? -1 : kind.includes('r') ? 1 : 0, V = kind.includes('t') ? -1 : kind.includes('b') ? 1 : 0;
    let w = b.w, hh = b.h;
    const corner = H && V;
    if (corner && !e.shiftKey) {
      const kw = (b.w + H * dx) / b.w, kh = (b.h + V * dy) / b.h, k = Math.max(kw, kh);
      w = Math.max(8, Math.round(b.w * k)); hh = Math.max(8, Math.round(w * b.h / b.w));
    } else {
      if (H) w = Math.max(8, Math.round(b.w + H * dx));
      if (V) hh = Math.max(8, Math.round(b.h + V * dy));
    }
    if (H) setProp('width', w + 'px', st.psel);
    if (V || (corner && !e.shiftKey)) setProp('height', hh + 'px', st.psel);
    if (corner && !e.shiftKey) { setProp('width', w + 'px', st.psel); }
    const farX = st.spec.left == null && st.spec.right != null, farY = st.spec.top == null && st.spec.bottom != null;
    if (H === -1 || (farX && H)) psPosWrite('x', H === -1 ? b.l + (b.w - w) : b.l, { ...b, w }, st.spec, st.psel);
    if (V === -1 || (farY && V)) psPosWrite('y', V === -1 ? b.t + (b.h - hh) : b.t, { ...b, h: hh }, st.spec, st.psel);
    rh.querySelector('.rhsize').textContent = `${w} × ${hh}`;
    updateBoxes();
  }
  // 大きさ変更の1歩ぶん（PC の画面のつまみも、スマホ・iPad の窓の中のつまみも同じ処理）。st.el＝大きさを測る要素（窓の中なら、その窓の中の要素）
  function resizeStart(el, x, y, extra = {}) {
    const r = boxRect(el);
    return { mx: x, my: y, w: r.width, h: r.height, img: isImgEl(el), sel: ctlSel, r, el, ...extra };
  }
  function resizeStep(kind, st, dx0, dy, e) {
    let dx = dx0;
    const H = kind.includes('l') ? -1 : kind.includes('r') ? 1 : 0;   // 横に広げる向き
    const V = kind.includes('t') ? -1 : kind.includes('b') ? 1 : 0;   // 縦に広げる向き
    if (H && !e.altKey && !st.noSnap) {   // 動かす辺が、すぐ上・すぐ下のアイテムの左右の端に近づいたら止まる（幅をそろえる）
      if (!st.items) st.items = nearItems(st.el, st.r);
      const edge0 = (H === 1 ? st.r.right : st.r.left) + dx;
      const hit = st.items.flatMap(it => [it.l, it.r].map(x => ({ d: x - edge0, at: x, it }))).filter(c => Math.abs(c.d) <= SNAP).sort((a, b) => Math.abs(a.d) - Math.abs(b.d))[0];
      if (hit) {
        dx += hit.d;
        const top = st.r.top, bot = st.r.bottom, gt = Math.max(0, Math.min(hit.it.t - PW.scrollY, top)), gb = Math.min(PW.innerHeight, Math.max(hit.it.b - PW.scrollY, bot));
        Object.assign(gv.style, { display: 'block', left: Math.round(hit.at) + 'px', top: gt + 'px', height: gb - gt + 'px' });
      } else gv.style.display = 'none';
    } else if (H && !st.noSnap) gv.style.display = 'none';
    let w = st.w, hh = st.h;
    const cropBox = st.img && cropping && cropping.el === st.el;   // トリミング中は枠だけ変える（中の写真は cover で切り取られる）
    const edge = !H || !V;   // 辺（上下左右）をつかんだ：画像でも幅だけ・高さだけを自由に変える
    if (st.img && !e.shiftKey && !cropBox && !edge) {   // 画像の四隅：縦横比そのまま。幅を決めて高さは auto
      const kw = H ? (st.w + H * dx) / st.w : 0, kh = V ? (st.h + V * dy) / st.h : 0;
      const k = H && V ? Math.max(kw, kh) : (H ? kw : kh);
      w = Math.max(16, Math.round(st.w * k));
      setProp('width', w + 'px', st.sel); setProp('height', 'auto', st.sel);
      hh = Math.round(w * st.h / st.w);
    } else {
      if (st.img && edge) {   // 画像の辺：反対の向きの寸法はいまの大きさで止め、伸び縮みでゆがまないよう切り取り表示（cover）にする
        if (!st.fixed) {
          st.fixed = true;
          if (H) setProp('height', Math.round(st.h) + 'px', st.sel); else setProp('width', Math.round(st.w) + 'px', st.sel);
          if (st.el.tagName === 'IMG' && gcs(st.el).objectFit === 'fill') setProp('object-fit', 'cover', st.sel);
        }
      }
      if (H) { w = Math.max(16, Math.round(st.w + H * dx)); setProp('width', w + 'px', st.sel); }
      if (V) {
        hh = Math.max(8, Math.round(st.h + V * dy));
        if (st.img) setProp('height', hh + 'px', st.sel);   // 画像（Shift／トリミング中）：高さもそのまま決める
        else setProp('min-height', hh + 'px', st.sel);      // 高さは最低の高さ（文字が増えてもはみ出さない）
      }
    }
    // 反対側の辺を止めておく（左や上をつかんだら右・下が、右や下をつかんだら左・上が動かないよう translate で合わせる）
    const now = boxRect(st.el);
    const cur = parseTranslate(ruleFor(media, st.sel).translate);
    let nx = cur.x, ny = cur.y;
    if (H === -1 || (H === 0 && st.img && V)) nx += (H === -1 ? st.r.right - now.right : st.r.left - now.left);
    else nx += st.r.left - now.left;
    if (V === -1) ny += st.r.bottom - now.bottom; else ny += st.r.top - now.top;
    if (Math.round(nx) !== Math.round(cur.x) || Math.round(ny) !== Math.round(cur.y)) setTranslate(Math.round(nx), Math.round(ny), st.sel);
    rh.querySelector('.rhsize').textContent = `${w} × ${hh}`;
    updateBoxes();
  }
  for (const hd of rh.querySelectorAll('i, b')) {
    const kind = hd.dataset.h;   // t r b l / tl tr br bl。動かした辺の反対側は止めたまま
    hd.title = isImgEl(selected) ? (kind.length === 2 ? 'ドラッグで大きさを変える（縦横比そのまま。Shift を押しながらで縦横を別々に）' : 'ドラッグで幅だけ／高さだけを変える（はみ出す分は切り取って表示）') : 'ドラッグで大きさを変える';
    let st = null;
    hd.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !selected || !ctlSel) return;
      st = psOk() ? psResizeStart(e) : resizeStart(selected, e.clientX, e.clientY);
      if (!st) return;
      hd.setPointerCapture(e.pointerId);
      rh.classList.add('on');
      e.preventDefault(); e.stopPropagation();
    });
    hd.addEventListener('pointermove', e => { if (st) (st.ps ? psResizeStep : (k, a, b, c, d) => resizeStep(k, a, b, c, d))(kind, st, e.clientX - st.mx, e.clientY - st.my, e); });
    const end = () => {
      if (!st) return;
      st = null; hideGuides(); rh.classList.remove('on');
      renderAll(); updateBoxes();
      setStatus('大きさを変えました。保存すると CSS に書き込みます（AI に頼めば、どの画面幅でも崩れない形に直します）。', 'ok');
    };
    hd.addEventListener('pointerup', end);
    hd.addEventListener('pointercancel', end);
    hd.addEventListener('dblclick', () => {   // ダブルクリックで大きさの調整を消す
      if (!ctlSel) return;
      for (const p of ['width', 'height', 'min-height', 'object-fit']) setProp(p, '', ctlSel);
      renderAll(); updateBoxes();
    });
  }

  // ---------- トリミング：画像をダブルクリック → 枠はそのまま、中の写真だけをドラッグで動かす ----------
  // <img> は object-fit:cover ＋ object-position、背景画像の要素は background-position を変える。枠の大きさは四隅・辺で変えられる（中は切り取り）
  let cropping = null;
  const hasBg = el => el && el.tagName !== 'IMG' && gcs(el).backgroundImage.includes('url(');
  const canCrop = el => el && (el.tagName === 'IMG' || hasBg(el));
  // クリックした所の要素：文字の無い覆い（リンクの枠・飾りの div など）に当たったときは、その下のいちばん手前の画像を選ぶ
  // pointer-events:none でクリックが素通りする「画像」と「自分の文字を持つ要素」（写真に重ねた名前など）の一覧
  function noPointer(doc) {
    const own = x => [...x.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    const list = [...doc.images];
    for (const x of doc.body ? doc.body.querySelectorAll('*') : []) if (!MEDIA_TAGS.test(x.tagName) && own(x) && !hostEl.contains(x) && gcs(x).pointerEvents === 'none') list.push(x);
    return list;
  }
  function pickAt(e) {
    const el = e.target;
    if (!el || el.nodeType !== 1) return el;
    // pointer-events:none の画像は取れないので、その位置に見た目で重なっている画像（取れた要素より手前＝z-index が大きい、または同じなら後ろに書かれたもの）を優先して選ぶ（文字・写真の上に重ねた画像も）
    const doc = el.ownerDocument || document;
    const zOf = x => { for (let n = x; n && n.nodeType === 1; n = n.parentElement) { const z = parseInt(gcs(n).zIndex, 10); if (!isNaN(z)) return z; } return 0; };
    const ze = zOf(el);
    const over = noPointer(doc).filter(i => {
      if (i === el || hostEl.contains(i) || gcs(i).pointerEvents !== 'none' || gcs(i).visibility === 'hidden') return false;
      const r = i.getBoundingClientRect();
      if (!(r.width && r.height && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)) return false;
      const zi = zOf(i);
      return zi > ze || (zi === ze && (el.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING));
    });
    if (over.length) return over.reduce((a, b) => zOf(b) > zOf(a) || (zOf(b) === zOf(a) && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)) ? b : a);
    if (MEDIA_TAGS.test(el.tagName)) return el;
    if ((el.innerText || '').trim()) return el;
    const stack = doc.elementsFromPoint(e.clientX, e.clientY).filter(x => x !== hostEl && x !== ovlHost && x !== doc.documentElement && x !== doc.body);
    const m = stack.find(x => MEDIA_TAGS.test(x.tagName) || hasBg(x));
    if (m) return m.tagName === 'PICTURE' ? (m.querySelector('img') || m) : m;
    // pointer-events:none の画像は上の一覧に出ないので、その位置にある画像のうち後ろに書かれたもの（＝手前）を選ぶ
    const hit = [...doc.images].filter(i => { const r = i.getBoundingClientRect(); return r.width && r.height && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom && gcs(i).visibility !== 'hidden'; });
    return hit.length ? hit[hit.length - 1] : el;
  }
  // ⌘（Windows は Ctrl）＋クリック：その位置で重なっている要素を、いま選んでいるものの奥へ1つずつ選ぶ（いちばん奥まで行ったら手前に戻る）
  // 候補は、画像・背景・枠・自分の文字を持つ要素だけ（中身のない入れ物は飛ばす）。pointer-events:none の画像も含める
  function stackAt(e) {
    const stack = document.elementsFromPoint(e.clientX, e.clientY).filter(x => x !== hostEl && !hostEl.contains(x) && x !== document.documentElement && x !== document.body);
    for (const i of noPointer(document)) {   // pointer-events:none の画像・文字は一覧に出ないので、DOM の順（後ろに書かれたほうが手前）で差し込む
      if (stack.includes(i) || hostEl.contains(i) || gcs(i).pointerEvents !== 'none' || gcs(i).visibility === 'hidden') continue;
      const r = i.getBoundingClientRect();
      if (!(r.width && r.height && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)) continue;
      const at = stack.findIndex(x => x.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING);
      stack.splice(at < 0 ? stack.length : at, 0, i);
    }
    const own = x => [...x.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    return stack.map(x => x.tagName === 'PICTURE' ? (x.querySelector('img') || x) : x)
      .filter((x, i, a) => a.indexOf(x) === i && (MEDIA_TAGS.test(x.tagName) || hasBg(x) || own(x) || isBox(x)));
  }
  function pickBehind(e) {
    const list = stackAt(e);
    if (!list.length) return null;
    const base = list.indexOf(selected) >= 0 ? list.indexOf(selected) : list.indexOf(pickAt(e));
    return list[(base + 1) % list.length];
  }
  // 写真の拡大（トリミング中）。<img> は transform: translate(TX, TY) scale(k) ＋ clip-path で見える範囲を元の枠に保つ。いまの k・TX・TY は computed から読み戻す
  const zoomOf = el => {
    if (!el || el.tagName !== 'IMG') return null;
    const cs = gcs(el);
    if (!/^inset\(/.test(cs.clipPath)) return null;
    const m = cs.transform.match(/^matrix\(\s*([-\d.e]+),\s*0,\s*0,\s*([-\d.e]+),\s*([-\d.e]+),\s*([-\d.e]+)\)$/);
    if (!m || Math.abs(m[1] - m[2]) > 1e-6 || +m[1] <= 1.0001) return null;
    return { k: +m[1], tx: +m[3], ty: +m[4] };
  };
  // 拡大した写真は getBoundingClientRect が大きくなるので、元の枠の位置・大きさに直す（選択の枠・つまみ用）
  const boxRect = el => {
    const r = el.getBoundingClientRect(), z = zoomOf(el);
    if (!z) return r;
    const w = r.width / z.k, hh = r.height / z.k;
    return new DOMRect(r.left + r.width / 2 - z.tx - w / 2, r.top + r.height / 2 - z.ty - hh / 2, w, hh);
  };
  const ZMIN = 1, ZMAX = 4;
  function setImgZoom(el, sel, k, tx, ty) {
    k = Math.min(ZMAX, Math.max(ZMIN, Math.round(k * 100) / 100));
    if (k <= 1.0001) { for (const p of ['transform', 'clip-path', 'transform-origin']) setProp(p, '', sel); return { k: 1, tx: 0, ty: 0 }; }
    const W = el.offsetWidth, H = el.offsetHeight;
    tx = Math.min(W / 2 * (k - 1), Math.max(-W / 2 * (k - 1), tx)); ty = Math.min(H / 2 * (k - 1), Math.max(-H / 2 * (k - 1), ty));
    tx = Math.round(tx * 10) / 10; ty = Math.round(ty * 10) / 10;
    const r1 = v => Math.round(v * 10) / 10;
    const l = W / 2 - (W / 2 + tx) / k, rt = W / 2 + (W / 2 - tx) / k, t = H / 2 - (H / 2 + ty) / k, b = H / 2 + (H / 2 - ty) / k;
    setProp('transform', `translate(${tx}px, ${ty}px) scale(${k})`, sel);
    setProp('transform-origin', '50% 50%', sel);
    const rad = parseFloat(gcs(el).borderTopLeftRadius) || 0;   // 角丸の写真は、拡大しても見た目の角丸が同じになるように（拡大前の半径 ÷ k）
    setProp('clip-path', `inset(${r1(t)}px ${r1(W - rt)}px ${r1(H - b)}px ${r1(l)}px${rad ? ` round ${r1(rad / k)}px` : ''})`, sel);
    return { k, tx, ty };
  }
  // 背景画像：background-size を「写真の元の大きさ × cover の倍率 × k」の px にする（k=1 は cover）
  function bgCoverSize(c) {
    const r = c.el.getBoundingClientRect(), nw = c.im.naturalWidth || r.width, nh = c.im.naturalHeight || r.height;
    const cv = Math.max(r.width / nw, r.height / nh);
    return { nw, nh, cv, r };
  }
  function setBgZoom(c, k) {
    k = Math.min(ZMAX, Math.max(ZMIN, Math.round(k * 100) / 100));
    if (k <= 1.0001) { setProp('background-size', 'cover', c.sel); return 1; }
    const { nw, nh, cv } = bgCoverSize(c);
    setProp('background-size', `${Math.round(nw * cv * k * 10) / 10}px ${Math.round(nh * cv * k * 10) / 10}px`, c.sel);
    return k;
  }
  // 写真の拡大の共通の入り口（スライダー・ホイール・＋−キー）。いまの拡大・ずれは computed から読み戻す
  const bgImCache = new WeakMap();
  function bgImOf(el) {
    const u = (gcs(el).backgroundImage.match(/url\(["']?(.*?)["']?\)/) || [])[1] || '';
    let im = bgImCache.get(el);
    if (!im || im._u !== u) { im = new Image(); im._u = u; im.src = u; bgImCache.set(el, im); }
    return im;
  }
  function zoomState(el) {
    if (el.tagName === 'IMG') { const z = zoomOf(el); return z || { k: 1, tx: 0, ty: 0 }; }
    const c = { el, im: bgImOf(el) }, m = gcs(el).backgroundSize.match(/^([\d.]+)px/);
    if (m && c.im.naturalWidth) { const { nw, cv } = bgCoverSize(c); return { k: Math.min(ZMAX, Math.max(ZMIN, +m[1] / (nw * cv))), tx: 0, ty: 0 }; }
    return { k: 1, tx: 0, ty: 0 };
  }
  // 枠の大きさを今のままに固定してから cover にする（縦横比を崩して伸ばしていた画像も、切り取りに変わる）
  function ensureCover(el, sel) {
    const cs = gcs(el);
    if (el.tagName === 'IMG') {
      if (cs.objectFit !== 'cover') { const r = boxRect(el); setProp('width', Math.round(r.width) + 'px', sel); setProp('height', Math.round(r.height) + 'px', sel); setProp('object-fit', 'cover', sel); }
    } else if (cs.backgroundSize === 'auto' || cs.backgroundSize === 'auto auto') setProp('background-size', 'cover', sel);
  }
  function zoomTo(el, sel, k) {
    const cur = zoomState(el);
    ensureCover(el, sel);
    k = Math.min(ZMAX, Math.max(ZMIN, k));
    let st;
    if (el.tagName === 'IMG') { const f = cur.k > 0 ? k / cur.k : 1; st = setImgZoom(el, sel, k, cur.tx * f, cur.ty * f); }
    else st = { k: setBgZoom({ el, sel, im: bgImOf(el) }, k), tx: 0, ty: 0 };
    if (cropping && cropping.el === el) { cropping.k = st.k; cropping.tx = st.tx; cropping.ty = st.ty; }
    syncZoomUI(st.k);
    updateBoxes();
    return st;
  }
  // 要素タブの「写真の拡大」スライダー
  let zoomUI = null;
  function syncZoomUI(k) {
    if (!zoomUI || !zoomUI.range.isConnected) return;
    const v = Math.round(k * 100);
    zoomUI.range.value = v; zoomUI.num.textContent = v + '%'; zoomUI.row.classList.toggle('changed', v > 100);
  }
  function zoomControl(sel, el) {
    const k0 = zoomState(el).k, v0 = Math.round(k0 * 100);
    const range = h('input', { type: 'range', min: 100, max: 400, step: 1, value: v0, title: '写真だけを拡大（枠の大きさは変わりません）。100%で元の大きさ' });
    const num = h('span', { class: 'znum' }, v0 + '%');
    const row = h('div', { class: 'ctl' + (v0 > 100 ? ' changed' : '') },
      h('div', { class: 'lab' }, '写真の拡大', h('small', {}, el.tagName === 'IMG' ? 'transform' : 'background-size')),
      h('div', { class: 'in' }, range, num),
      h('button', { class: 'reset', title: '元の大きさに戻す（100%）', onclick: () => { zoomTo(el, sel, 1); setStatus('写真の拡大を元に戻しました。', 'ok'); } }, '↺'));
    range.addEventListener('input', () => {
      const st = zoomTo(el, sel, +range.value / 100);
      setStatus(`写真を ${Math.round(st.k * 100)}% に拡大しています。保存すると CSS に書き込みます。`, 'ok');
    });
    zoomUI = { range, num, row };
    return h('div', {}, row,
      h('div', { class: 'btnrow' }, h('button', { class: 'btn', onclick: () => { zoomTo(el, sel, 1); setStatus('写真の拡大を元に戻しました。', 'ok'); } }, '元に戻す')),
      h('div', { class: 'hint', style: 'font-size:10px;margin:0 0 4px' }, '写真の位置は、写真をダブルクリック（トリミング）してドラッグ'));
  }
  function cropZoomBy(f, reset) {
    const c = cropping; if (!c) return;
    const st = zoomTo(c.el, c.sel, reset ? 1 : c.k * f);
    rh.querySelector('.rhsize').textContent = `拡大 ${Math.round(st.k * 100)}%`;
    rh.classList.add('on'); clearTimeout(c.zt); c.zt = setTimeout(() => { if (!cropDrag) rh.classList.remove('on'); }, 900);
  }
  function startCrop(el) {
    if (!ctlSel) return;
    const isImg = el.tagName === 'IMG';
    ensureCover(el, ctlSel);
    cropping = { el, sel: ctlSel, isImg, k: 1, tx: 0, ty: 0 };
    if (!isImg) cropping.im = bgImOf(el);
    Object.assign(cropping, zoomState(el));
    rh.classList.add('crop');
    hostEl.shadowRoot.activeElement?.blur();   // 指示欄などに入力の印が残っていると、＋−0 のキーが効かないので外す
    document.documentElement.style.cursor = 'grab';
    setStatus('トリミング中：写真をドラッグで動かす・ホイール／ピンチ／＋−で拡大縮小（0 で元の大きさ）・四隅・辺で枠の大きさ。Enter／Esc／外をクリックで終わり。', 'ok');
    updateBoxes();
  }
  function endCrop() {
    if (!cropping) return;
    clearTimeout(cropping.zt); cropping = null; rh.classList.remove('crop');
    document.documentElement.style.cursor = selecting ? 'crosshair' : '';
    setStatus('トリミングを終えました。保存すると CSS に書き込みます。', 'ok');
    renderAll(); updateBoxes();
  }
  const pctPair = (v, def = 50) => { const a = String(v || '').trim().split(/\s+/); const n = x => (x && x.endsWith('%')) ? parseFloat(x) : ({ left: 0, top: 0, center: 50, right: 100, bottom: 100 }[x] ?? def); return [n(a[0]), n(a[1] ?? a[0])]; };
  let cropDrag = null;
  pageOn('mousedown', e => {
    if (!cropping || e.button !== 0 || inPanel(e)) return;
    if (!cropping.el.contains(e.target)) { endCrop(); return; }
    e.preventDefault(); e.stopPropagation();
    const el = cropping.el, cs = gcs(el), r = boxRect(el);
    if (cropping.isImg && cropping.k > 1.0001) {   // 拡大中の <img>：ドラッグで写真そのものを動かす（枠の外へは出ない）
      cropDrag = { mx: e.clientX, my: e.clientY, pan: true, tx: cropping.tx, ty: cropping.ty, moved: false };
      document.documentElement.style.cursor = 'grabbing';
      return;
    }
    // 枠からはみ出している量（これが 0 の向きには動かせない）
    let ow = 0, oh = 0;
    if (cropping.isImg) { const nw = el.naturalWidth || r.width, nh = el.naturalHeight || r.height; const k = Math.max(r.width / nw, r.height / nh); ow = nw * k - r.width; oh = nh * k - r.height; }
    else { const { nw, nh, cv } = bgCoverSize(cropping); ow = nw * cv * cropping.k - r.width; oh = nh * cv * cropping.k - r.height; }
    const [px, py] = pctPair(cropping.isImg ? cs.objectPosition : `${cs.backgroundPositionX} ${cs.backgroundPositionY}`);
    cropDrag = { mx: e.clientX, my: e.clientY, px, py, ow, oh, moved: false };
    document.documentElement.style.cursor = 'grabbing';
  }, true);
  pageOn('mousemove', e => {
    if (!cropDrag) return;
    e.preventDefault(); e.stopPropagation();
    const dx = e.clientX - cropDrag.mx, dy = e.clientY - cropDrag.my;
    if (Math.hypot(dx, dy) > 2) cropDrag.moved = true;
    if (cropDrag.pan) {
      const nz = setImgZoom(cropping.el, cropping.sel, cropping.k, cropDrag.tx + dx, cropDrag.ty + dy);
      cropping.tx = nz.tx; cropping.ty = nz.ty;
      rh.querySelector('.rhsize').textContent = `拡大 ${Math.round(cropping.k * 100)}%`;
      rh.classList.add('on'); updateBoxes();
      return;
    }
    const clamp = v => Math.min(100, Math.max(0, Math.round(v * 10) / 10));
    const x = cropDrag.ow > 0.5 ? clamp(cropDrag.px - dx / cropDrag.ow * 100) : cropDrag.px;   // 写真を右へ動かす＝見える所は左へ
    const y = cropDrag.oh > 0.5 ? clamp(cropDrag.py - dy / cropDrag.oh * 100) : cropDrag.py;
    setProp(cropping.isImg ? 'object-position' : 'background-position', `${x}% ${y}%`, cropping.sel);
    rh.querySelector('.rhsize').textContent = `位置 ${x}% ${y}%`;
    rh.classList.add('on');
  }, true);
  pageOn('mouseup', e => {
    if (!cropDrag) return;
    e.preventDefault(); e.stopPropagation();
    if (cropDrag.moved) suppressClick = true;
    else suppressClick = true;   // トリミング中のクリックで選び直さない
    cropDrag = null; rh.classList.remove('on');
    document.documentElement.style.cursor = 'grab';
  }, true);
  pageOn('keydown', e => {
    if (cropping && (e.key === 'Escape' || e.key === 'Enter')) { e.preventDefault(); e.stopImmediatePropagation(); endCrop(); return; }
    if (cropping && !e.metaKey && !e.ctrlKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(hostEl.shadowRoot.activeElement?.tagName || '') && !editing) {
      if (e.key === '+' || e.key === '=' || e.key === ';') { e.preventDefault(); e.stopImmediatePropagation(); cropZoomBy(1.1); }
      else if (e.key === '-') { e.preventDefault(); e.stopImmediatePropagation(); cropZoomBy(1 / 1.1); }
      else if (e.key === '0') { e.preventDefault(); e.stopImmediatePropagation(); cropZoomBy(1, true); }
    }
  }, true);
  // トリミング中、写真の上でホイール／トラックパッド（ピンチは ctrl 付きのホイール）→ 拡大縮小。ページはスクロールさせない
  pageOn('wheel', e => {
    if (!cropping || inPanel(e) || !cropping.el.contains(e.target)) return;
    e.preventDefault(); e.stopPropagation();
    cropZoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)));
  }, { capture: true, passive: false });

  // ---------- 動かすときの吸着（Figma のように、中央や端に近づくとカチッと止まり、ピンクの線が出る） ----------
  const SNAP = 6, SNAP_C = 16;   // 端は 6px、中央は 16px 以内で吸い付く（中央は強めに）
  const gv = $('.gv'), gh = $('.gh');
  function hideGuides() { gv.style.display = gh.style.display = 'none'; }
  // 吸着の相手：要素より広い（高い）いちばん近い親。中央・両端にそろえる
  function snapBox(el, r, axis) {
    let p = el.parentElement;
    while (p && p !== document.documentElement) {
      const b = p.getBoundingClientRect();
      if (axis === 'x' ? b.width > r.width + 4 : b.height > r.height + 4) return b;
      p = p.parentElement;
    }
    return { left: 0, top: 0, right: PW.innerWidth, bottom: PW.innerHeight, width: PW.innerWidth, height: PW.innerHeight };
  }
  // 背景の色が切り替わる横の線（ページ上の y）。広い要素の背景の上端・下端と、縦グラデーションのくっきりした境目
  function colorEdges(skip) {
    const ys = [], W = Math.min(300, PW.innerWidth * .3);
    const opaque = cs => { const m = cs.backgroundColor.match(/rgba?\(([^)]+)\)/); const a = m ? m[1].split(',')[3] : null; return (m && (a === undefined || +a > 0.05)) || cs.backgroundImage !== 'none'; };
    for (const el of document.body.querySelectorAll('*')) {
      if (el === hostEl || hostEl.contains(el) || (skip && (skip === el || skip.contains(el))) || el.classList.contains('__dt-dropped')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < W || r.height < 8) continue;
      const cs = gcs(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || !opaque(cs)) continue;
      ys.push(r.top + PW.scrollY, r.bottom + PW.scrollY);
      for (const h of hardStops(el)) ys.push(r.top + PW.scrollY + h.px);
    }
    return [...new Set(ys.map(Math.round))].sort((a, b) => a - b);
  }
  // 横の吸着の相手：LP の内側の左右の余白（padding）の内側の端と、その外側の端。ページ上で幅のある要素と、動かす要素の親すべてから集める（1回のドラッグで1度だけ）
  function contentCols(skip, top, bottom) {
    const out = new Map(), W = Math.min(300, PW.innerWidth * .3);
    const anc = new Set(); for (let p = skip.parentElement; p && p !== document.documentElement; p = p.parentElement) anc.add(p);
    const add = (x, kind, t, b) => { const k = kind + Math.round(x); const o = out.get(k); if (o) { o.t = Math.min(o.t, t); o.b = Math.max(o.b, b); } else out.set(k, { x, kind, t, b }); };
    for (const el of [document.body, ...document.body.querySelectorAll('*')]) {
      if (el === hostEl || hostEl.contains(el) || skip === el || skip.contains(el)) continue;
      const isAnc = anc.has(el);
      const r = el.getBoundingClientRect();
      if (!isAnc && (r.width < W || r.bottom < top - 200 || r.top > bottom + 200)) continue;
      const cs = gcs(el);
      if (!isAnc && (cs.display === 'none' || cs.visibility === 'hidden')) continue;
      const pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0;
      if (!(pl > 0 || pr > 0)) continue;
      const t = r.top + PW.scrollY, b = r.bottom + PW.scrollY;
      add(r.left + (parseFloat(cs.borderLeftWidth) || 0) + pl, 'c', t, b);
      add(r.right - (parseFloat(cs.borderRightWidth) || 0) - pr, 'c', t, b);
      add(r.left, 'o', t, b); add(r.right, 'o', t, b);
    }
    return [...out.values()];
  }
  // 要素の左端・右端が、その線に近づいたら止まる（余白の内側の端と外側の端）
  const colCands = (cols, left, right) => cols.flatMap(c => [{ d: c.x - left, at: c.x, col: c }, { d: c.x - right, at: c.x, col: c }]);
  // 動かす要素のすぐ上・すぐ下にある「アイテム」（画像・文字・枠のある要素）。左右の端・中央にそろえて止まる（1回のドラッグで1度だけ集める）
  function nearItems(skip, r) {
    const cand = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (el === hostEl || hostEl.contains(el) || SKIP_TAGS.test(el.tagName) || skip === el || skip.contains(el) || el.contains(skip) || el.closest('svg') && el.tagName !== 'svg') continue;
      const rr = el.getBoundingClientRect();
      if (rr.width < 8 || rr.height < 8 || rr.width >= PW.innerWidth - 2) continue;   // 画面いっぱいの区画などは相手にしない
      if (rr.bottom < r.top - 450 || rr.top > r.bottom + 450) continue;
      const cs = gcs(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
      const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      if (!(MEDIA_TAGS.test(el.tagName) || own || isBox(el))) continue;
      cand.push(rr);
    }
    const ov = c => Math.min(c.right, r.right) - Math.max(c.left, r.left);
    const best = list => list.reduce((b, c) => {
      const o = ov(c) > 0, bo = b && ov(b.c) > 0, gap = b ? b.gap : 0;
      const g = c.gap;
      if (!b) return { c, gap: g };
      if (o !== bo) return o ? { c, gap: g } : b;
      return g < b.gap - 1 || (Math.abs(g - b.gap) <= 1 && ov(c) > ov(b.c)) ? { c, gap: g } : b;
    }, null);
    const above = cand.filter(c => c.bottom <= r.top + 2 && ov(c) > -150).map(c => Object.assign(c, { gap: r.top - c.bottom }));
    const below = cand.filter(c => c.top >= r.bottom - 2 && ov(c) > -150).map(c => Object.assign(c, { gap: c.top - r.bottom }));
    return [best(above), best(below)].filter(Boolean).map(({ c }) => ({ l: c.left, r: c.right, t: c.top + PW.scrollY, b: c.bottom + PW.scrollY }));
  }
  const itemCands = (items, left, right) => items.flatMap(it => {
    const col = { t: it.t, b: it.b }, cx = (it.l + it.r) / 2, w = right - left;
    return [{ d: it.l - left, at: it.l, col }, { d: it.r - right, at: it.r, col },
      { d: cx - (left + w / 2), at: cx, col, t: SNAP_C }];
  });
  function snapMove(nx, ny, lock = '') {
    const r0 = elDrag.r, el = elDrag.el;
    if (!elDrag.edges) elDrag.edges = colorEdges(el);
    if (!elDrag.cols) { elDrag.cols = contentCols(el, elDrag.r.top, elDrag.r.bottom); elDrag.items = nearItems(el, elDrag.r); }
    const left = r0.left - elDrag.x + nx, top = r0.top - elDrag.y + ny;
    const px = snapBox(el, r0, 'x'), py = snapBox(el, r0, 'y');
    const pick = cands => cands.reduce((best, c) => Math.abs(c.d) <= (c.t || SNAP) && (!best || Math.abs(c.d) < Math.abs(best.d)) ? c : best, null);
    let sx = pick([
      { d: px.left + px.width / 2 - (left + r0.width / 2), at: px.left + px.width / 2, t: SNAP_C },   // 親の中央
      { d: PW.innerWidth / 2 - (left + r0.width / 2), at: PW.innerWidth / 2, t: SNAP_C },                    // 画面の中央
      { d: px.left - left, at: px.left },                                                   // 親の左端
      { d: px.right - (left + r0.width), at: px.right },                                    // 親の右端
      { d: -nx, at: r0.left - elDrag.x + r0.width / 2 },                                    // 元の位置（ずらす前）
      ...itemCands(elDrag.items, left, left + r0.width),                                     // すぐ上・すぐ下のアイテムの左右の端・中央
      ...colCands(elDrag.cols, left, left + r0.width),                                       // LP の左右の余白の内側（padding の内側の端）と外側の端
    ]);
    let sy = pick([
      { d: py.top + py.height / 2 - (top + r0.height / 2), at: py.top + py.height / 2, t: SNAP_C },
      { d: py.top - top, at: py.top },
      { d: py.bottom - (top + r0.height), at: py.bottom },
      { d: -ny, at: r0.top - elDrag.y + r0.height / 2 },
      // 背景の色が変わる線：要素の中央（強め）・上端・下端がその線に来たら止まる
      ...elDrag.edges.map(Y => Y - PW.scrollY).filter(y => y > -200 && y < PW.innerHeight + 200).flatMap(y => [
        { d: y - (top + r0.height / 2), at: y, t: SNAP_C },
        { d: y - top, at: y },
        { d: y - (top + r0.height), at: y },
      ]),
    ]);
    if (lock === 'y') sx = null;   // まっすぐ動かしている方向以外は吸着で動かさない
    if (lock === 'x') sy = null;
    if (sx) {
      nx += sx.d;
      // 余白の端に吸着したときの線は、その要素の縦の範囲（画面内）まで。それ以外は従来どおり
      const c = sx.col, gt = c ? Math.max(0, Math.min(c.t - PW.scrollY, top)) : Math.min(py.top, top), gb = c ? Math.min(PW.innerHeight, Math.max(c.b - PW.scrollY, top + r0.height)) : Math.min(py.top, top) + Math.max(py.height, r0.height);
      Object.assign(gv.style, { display: 'block', left: Math.round(sx.at) + 'px', top: gt + 'px', height: gb - gt + 'px' });
    } else gv.style.display = 'none';
    if (sy) { ny += sy.d; Object.assign(gh.style, { display: 'block', top: Math.round(sy.at) + 'px', left: Math.min(px.left, left) + 'px', width: Math.max(px.width, r0.width) + 'px' }); } else gh.style.display = 'none';
    return { x: Math.round(nx), y: Math.round(ny) };
  }

  // ---------- Finder（エクスプローラー）から画像をドラッグ＆ドロップ ----------
  // 画像の上に落とす → その画像を差し替え（HTML の src を直接書き換え。できないときは指示欄に入れて AI へ）
  // それ以外の所に落とす → 落とした所に仮に表示し、指示欄に「ここに置きたい」を入れる（送ると AI がきちんと組み込む）
  const dropBox = $('.drop');
  const isFileDrag = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  const dropTarget = e => {
    let el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === document.documentElement) return document.body;
    if (el.tagName === 'SOURCE') el = el.parentElement.querySelector('img') || el;
    return el;
  };
  const imgDir = () => {   // 新しい画像を置くフォルダ：ページの画像でいちばん多いフォルダ（無ければ /images/）
    const n = {};
    for (const im of document.images) {
      try { const u = new URL(im.currentSrc || im.src, location.href); if (u.origin !== location.origin) continue; const d = u.pathname.replace(/[^/]*$/, ''); n[d] = (n[d] || 0) + 1; } catch {}
    }
    return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || '/images/';
  };
  pageOn('dragover', e => {
    if (!isFileDrag(e) || collapsed || inPanel(e)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
    const t = dropTarget(e);
    place(t, dropBox);
    const into = selected && !isMulti() && tab === 'element' && !isImgEl(selected) && t.tagName !== 'IMG' ? selected : null;
    if (into) place(into, dropBox);
    dropBox.querySelector('.tag').textContent = t.tagName === 'IMG' ? 'ここに落とすと、この画像を差し替え' : into ? '選んでいる要素の中に置く' : 'ここに置く';
  }, true);
  pageOn('dragleave', e => { if (!e.relatedTarget) dropBox.style.display = 'none'; }, true);
  pageOn('drop', async e => {
    if (!isFileDrag(e) || collapsed || inPanel(e)) return;
    e.preventDefault(); e.stopPropagation();
    dropBox.style.display = 'none';
    const file = [...e.dataTransfer.files].find(f => /^image\//.test(f.type) || /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(f.name));
    if (!file) { setStatus('画像ファイル（png・jpg・gif・webp・avif・svg）を落としてください。', 'err'); return; }
    const t = dropTarget(e);
    const replacing = t.tagName === 'IMG';
    const rawOld = replacing ? (t.getAttribute('src') || '') : '';
    let dir = imgDir();
    if (replacing) { try { dir = new URL(t.currentSrc || t.src, location.href).pathname.replace(/[^/]*$/, ''); } catch {} }
    setStatus('画像を保存しています…');
    let up;
    try {
      const res = await fetch(API + `/__tuner/upload?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file });
      up = await res.json();
      if (!res.ok) throw new Error(up.error || res.status);
    } catch (err) { setStatus('画像の保存に失敗しました: ' + err.message, 'err'); return; }
    const ask = $('.asktext');
    const before = { ask: ask.value, refs: chatRefs.slice(), refSeq };
    const restoreAsk = () => { ask.value = before.ask; chatRefs = before.refs; refSeq = before.refSeq; renderChatRefs(); };
    if (replacing) {
      const simple = !t.closest('picture') && !t.hasAttribute('srcset');
      const oldSrcset = t.getAttribute('srcset');
      const pic = t.closest('picture');
      const oldSources = pic ? [...pic.querySelectorAll('source')] : [];
      const newRaw = rawOld.includes('/') ? rawOld.replace(/[^/]*$/, '') + up.name : (rawOld && !rawOld.startsWith('/') ? up.name : up.url);
      t.removeAttribute('srcset'); t.closest('picture')?.querySelectorAll('source').forEach(s => s.remove());
      t.src = up.url;
      let applied = false;
      try {
        const res = await fetch(API + '/__tuner/imgsrc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          author: authorInput.value.trim(), page: pagePath(), selector: uniqueSelector(t), oldSrc: rawOld, newSrc: newRaw, simple }) });
        applied = (await res.json()).applied;
      } catch {}
      if (applied) setStatus(`画像を差し替えました（${up.url}）。HTML に書き込みました。Ctrl+Z で元に戻せます。`, 'ok');
      else {
        addChatRef(t, false, true);
        insertAtCaret($('.asktext'), `を、置いた画像「${up.url}」に差し替えたい`);
        setStatus('画像を保存しました。HTML の作りが複雑なので、指示欄の内容を確かめて「AI に送る」を押してください。', 'ok');
      }
      const after = { ask: ask.value, refs: chatRefs.slice(), refSeq };
      const setSrc = (from, to) => fetch(API + '/__tuner/imgsrc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        author: authorInput.value.trim(), page: pagePath(), selector: uniqueSelector(t), oldSrc: from, newSrc: to, simple: true }) }).catch(() => {});
      pushAction(() => {   // Ctrl+Z：画面の画像と HTML を元に戻す
        t.setAttribute('src', rawOld);
        if (oldSrcset != null) t.setAttribute('srcset', oldSrcset);
        for (const so of oldSources) pic.insertBefore(so, t);
        if (applied) setSrc(newRaw, rawOld); else restoreAsk();
        setStatus('画像の差し替えを元に戻しました。', 'ok');
      }, () => {           // やり直し：もう一度差し替える
        t.removeAttribute('srcset'); for (const so of oldSources) so.remove();
        t.src = up.url;
        if (applied) setSrc(rawOld, newRaw); else { ask.value = after.ask; chatRefs = after.refs.slice(); refSeq = after.refSeq; renderChatRefs(); }
        setStatus('画像の差し替えをやり直しました。', 'ok');
      });
      updateBoxes();
      return;
    }
    // 新しく置く：落とした所に仮に表示し、指示欄に入れる。要素を選んでいれば、その要素の中に置く
    const into = selected && !isMulti() && tab === 'element' && !isImgEl(selected) ? selected : null;
    const box = into || t;
    const tr = box.getBoundingClientRect();
    const fx = Math.round((e.clientX - tr.left) / Math.max(1, tr.width) * 100), fy = Math.round((e.clientY - tr.top) / Math.max(1, tr.height) * 100);
    const pv = document.createElement('img');
    pv.src = up.url; pv.className = '__dt-dropped';
    pv.addEventListener('load', () => updateBoxes());
    pv.style.cssText = `position:absolute;left:${e.clientX + PW.scrollX}px;top:${e.clientY + PW.scrollY}px;width:240px;max-width:40vw;height:auto;transform:translate(-50%,-50%);outline:2px solid #1f6feb;outline-offset:1px;z-index:2147483000;cursor:move;opacity:.95`;
    document.body.append(pv);
    if (!chatRefs.some(r => r.el === box)) addChatRef(box, false, true);
    // 指示の文。置いた画像を動かすと、位置（左から○%・上から○%）も書き直す
    const placeText = (x, y) => {
      const w = Math.round(pv.getBoundingClientRect().width) || 240;
      const inside = x >= tr.left && x <= tr.right && y >= tr.top && y <= tr.bottom;
      const b = box.getBoundingClientRect();
      const px = Math.round((x - b.left) / Math.max(1, b.width) * 100), py = Math.round((y - b.top) / Math.max(1, b.height) * 100);
      return inside || (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)
        ? `の中（左から${px}%・上から${py}%のあたり）に、画像「${up.url}」を幅${w}pxで置きたい`
        : `の中に、画像「${up.url}」を幅${w}pxで置きたい`;
    };
    let curText = placeText(e.clientX, e.clientY);
    insertAtCaret($('.asktext'), curText);
    pv._onMoved = () => {
      const r = pv.getBoundingClientRect();
      const next = placeText(r.left + r.width / 2, r.top + r.height / 2);
      if (ask.value.includes(curText)) { ask.value = ask.value.replace(curText, next); ask.dispatchEvent(new Event('input')); }
      curText = next;
    };
    // 置いた画像だけを選んだ状態に（ほかの選択は外す。指示欄の【…】はそのまま）
    selected = null; multiSel = []; scope = 'one';
    renderAll(); updateBoxes();
    setStatus('画像を保存して、仮に表示しました。指示欄を確かめて「AI に送る」を押すと、AI がきちんと組み込みます（Ctrl+Z で置く前に戻せます）。', 'ok');
    const after = { ask: ask.value, refs: chatRefs.slice(), refSeq };
    pushAction(() => { pv.remove(); restoreAsk(); setStatus('画像を置く前に戻しました。', 'ok'); updateBoxes(); },
      () => { document.body.append(pv); ask.value = after.ask; chatRefs = after.refs.slice(); refSeq = after.refSeq; renderChatRefs(); setStatus('画像を置き直しました。', 'ok'); updateBoxes(); });
  }, true);

  // 置いた画像（仮の表示）はドラッグで動かせる。離すと指示欄の位置も書き直す
  let pvDrag = null;
  pageOn('mousedown', e => {
    const p = e.button === 0 && e.target.closest && e.target.closest('.__dt-dropped');
    if (!p) return;
    if (p._text) showTbar(p);
    if (p.isContentEditable) return;   // 文字を打っている間は、ふつうに文字カーソル・選択（つかんで動かさない）
    e.preventDefault(); e.stopPropagation();
    pvDrag = { p, mx: e.clientX, my: e.clientY, l: parseFloat(p.style.left), t: parseFloat(p.style.top), moved: false };
  }, true);
  pageOn('mousemove', e => {
    if (!pvDrag) return;
    e.preventDefault(); e.stopPropagation();
    let dx = e.clientX - pvDrag.mx, dy = e.clientY - pvDrag.my;
    if (e.shiftKey) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; }   // Shift でまっすぐ
    if (Math.hypot(dx, dy) > 2) pvDrag.moved = true;
    let ddx = dx;
    if (!e.altKey) {   // 置いた画像も、LP の左右の余白の端に吸着する（横だけ）
      const p = pvDrag.p, w = p.getBoundingClientRect().width;
      if (!pvDrag.colsRaw) { const r = p.getBoundingClientRect(); pvDrag.colsRaw = contentCols(p, r.top, r.bottom); pvDrag.items = nearItems(p, r); pvDrag.cx = r.left + w / 2; }
      const left = pvDrag.cx + dx - w / 2;
      const best = [...colCands(pvDrag.colsRaw, left, left + w), ...itemCands(pvDrag.items, left, left + w)].reduce((b, c) => Math.abs(c.d) <= SNAP && (!b || Math.abs(c.d) < Math.abs(b.d)) ? c : b, null);
      if (best) {
        ddx = dx + best.d;
        const c = best.col, r = p.getBoundingClientRect(), gt = Math.max(0, Math.min(c.t - PW.scrollY, r.top)), gb = Math.min(PW.innerHeight, Math.max(c.b - PW.scrollY, r.bottom));
        Object.assign(gv.style, { display: 'block', left: Math.round(best.at) + 'px', top: gt + 'px', height: gb - gt + 'px' });
      } else gv.style.display = 'none';
    } else gv.style.display = 'none';
    pvDrag.p.style.left = pvDrag.l + ddx + 'px'; pvDrag.p.style.top = pvDrag.t + dy + 'px';
    placePvHandles();
  }, true);
  pageOn('mouseup', e => {
    if (!pvDrag) return;
    e.preventDefault(); e.stopPropagation();
    hideGuides();
    suppressClick = true;   // 離したときのクリックで、ほかの要素を選ばない
    if (pvDrag.moved && pvDrag.p._onMoved) pvDrag.p._onMoved();
    pvDrag = null;
    updateBoxes();
  }, true);


  // ---------- テキストを置く（T）：ページをクリックした所に文字の枠を置いて打つ。HTML は tuner.css では足せないので、置いた画像と同じく仮の表示＋指示欄への依頼にする ----------
  var textMode = false, textActive = null, tbar = null;   // var：起動の途中の描き直しからも呼ばれるため
  function setTextMode(on) {
    textMode = on;
    if (on) { setSelecting(false); setGroupAdding(false); if (pickingForChat) setPickingForChat(false); if (rangeMode) setRangeMode(false); clearSelection(); setStatus('文字を置く所をクリックしてください（Esc でやめる）。', 'ok'); }
    document.documentElement.style.cursor = on ? 'crosshair' : '';
    renderAll();
  }
  tbar = h('div', { class: 'tbar' });
  $('.dphs').after(tbar);
  function placeTbar() {
    const pv = textActive;
    if (!tbar) return;
    if (!pv || !document.contains(pv)) { tbar.style.display = 'none'; return; }
    const r = pv.getBoundingClientRect();
    tbar.style.display = 'flex';
    tbar.style.left = Math.max(4, Math.min(PW.innerWidth - 260, r.left)) + 'px';
    tbar.style.top = Math.max(4, r.top - 38) + 'px';
  }
  function showTbar(pv) {
    textActive = pv; tbar.replaceChildren();
    const cs = gcs(pv);
    const size = h('input', { type: 'number', min: 8, max: 200, value: parseInt(cs.fontSize), title: '文字の大きさ（px）' });
    const col = h('input', { type: 'color', value: toHex(cs.color), title: '文字の色' });
    const bold = h('button', { class: +cs.fontWeight >= 600 ? 'on' : '', title: '太さ（太字／ふつう）' }, 'B');
    size.addEventListener('input', () => { pv.style.fontSize = (+size.value || 16) + 'px'; pv._changed(); placePvHandles(); });
    col.addEventListener('input', () => { pv.style.color = col.value; pv._changed(); });
    bold.addEventListener('mousedown', e => e.preventDefault());
    bold.addEventListener('click', () => { pv.style.fontWeight = +gcs(pv).fontWeight >= 600 ? '400' : '700'; bold.classList.toggle('on', +gcs(pv).fontWeight >= 600); pv._changed(); });
    tbar.append(h('span', {}, '文字'), size, h('span', {}, 'px'), col, bold);
    placeTbar();
  }
  function placeText(x, y) {
    const t = document.elementFromPoint(x, y);
    const base = t && t.nodeType === 1 && t !== hostEl && !hostEl.contains(t) ? t : document.body;
    const box = base.closest('section,header,footer,main,article,[id]') || document.body;
    const cs = gcs(base);
    const pv = document.createElement('div');
    pv.className = '__dt-dropped __dt-text'; pv._text = true;
    pv.contentEditable = 'true'; pv.spellcheck = false;
    pv.style.cssText = `position:absolute;left:${Math.round(x + PW.scrollX)}px;top:${Math.round(y + PW.scrollY)}px;width:240px;min-height:1.4em;box-sizing:border-box;padding:2px 4px;white-space:pre-wrap;word-break:break-word;outline:2px dashed #1f6feb;outline-offset:1px;z-index:2147483640;margin:0;`
      + `font-family:${cs.fontFamily};font-size:${cs.fontSize};font-weight:${cs.fontWeight};line-height:${cs.lineHeight === 'normal' ? '1.6' : cs.lineHeight};letter-spacing:${cs.letterSpacing};color:${cs.color};text-align:left;`;
    document.body.append(pv);
    const ask = $('.asktext');
    let curText = null, committed = false, before = null;
    const textOf = () => pv.innerText.replace(/\n+$/, '');
    const describeText = () => {
      const b = box.getBoundingClientRect(), r = pv.getBoundingClientRect(), c = gcs(pv);
      const lines = textOf().replace(/\n/g, '⏎');
      return `の中（左から${Math.round(r.left - b.left)}px・上から${Math.round(r.top - b.top)}px、幅${Math.round(r.width)}px）に、文字「${lines}」を追加したい（文字${parseInt(c.fontSize)}px・色${toHex(c.color)}・太さ${c.fontWeight}、PC/SP共通）`;
    };
    pv._changed = pv._onMoved = () => {
      if (!committed) return;
      const next = describeText();
      if (ask.value.includes(curText)) { ask.value = ask.value.replace(curText, next); ask.dispatchEvent(new Event('input')); }
      curText = next;
    };
    const confirm = () => {
      pv.contentEditable = 'false'; pv.style.cursor = 'move'; pv.style.userSelect = 'none';
      if (!textOf().trim()) { pv.remove(); textActive = null; tbar.style.display = 'none'; updateBoxes(); return; }
      if (!committed) {
        committed = true;
        before = { ask: ask.value, refs: chatRefs.slice(), refSeq };
        if (!chatRefs.some(r => r.el === box)) addChatRef(box, false, true);
        curText = describeText(); insertAtCaret(ask, curText);
        const after = { ask: ask.value, refs: chatRefs.slice(), refSeq };
        pushAction(() => { pv.remove(); textActive = null; tbar.style.display = 'none'; ask.value = before.ask; chatRefs = before.refs; refSeq = before.refSeq; renderChatRefs(); setStatus('文字を置く前に戻しました。', 'ok'); updateBoxes(); },
          () => { document.body.append(pv); ask.value = after.ask; chatRefs = after.refs.slice(); refSeq = after.refSeq; renderChatRefs(); setStatus('文字を置き直しました。', 'ok'); updateBoxes(); });
        setStatus('文字を置きました（仮の表示）。指示欄を確かめて「AI に送る」を押すと、AI が本物の HTML として組み込みます。ドラッグで動かす・つまみで幅・上の欄で大きさや色を変えられます。', 'ok');
      } else pv._changed();
      showTbar(pv); updateBoxes();
    };
    pv.addEventListener('blur', () => { if (pv.isContentEditable) confirm(); });
    pv.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;   // 変換中の Enter・Esc は変換のため
      if (e.key === 'Escape') { e.preventDefault(); if (!textOf().trim()) { pv.contentEditable = 'false'; pv.remove(); textActive = null; tbar.style.display = 'none'; updateBoxes(); } else pv.blur(); }
      else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); pv.blur(); }
    });
    pv.addEventListener('dblclick', () => { pv.contentEditable = 'true'; pv.style.userSelect = 'text'; pv.style.cursor = 'text'; pv.focus(); });
    pv.addEventListener('mousedown', () => { if (!pv.isContentEditable) showTbar(pv); });
    showTbar(pv); updateBoxes();
    pv.focus();
  }
  pageOn('mousedown', e => {
    if (!textMode || e.button !== 0 || inPanel(e)) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    suppressClick = true;
    setTextMode(false);
    placeText(e.clientX, e.clientY);
  }, true);

  function setSelecting(on) {
    selecting = on;
    requestAnimationFrame(updateBoxes);
    if (!on) hoverBox.style.display = 'none';
    document.documentElement.style.cursor = on ? 'crosshair' : '';
  }
  // ---------- 並べ替え（カードなど、兄弟の順番）。flex／grid の親は CSS の order（画面幅ごとに変えられる）、ふつうのブロックは HTML の順番を入れ替える ----------
  const orderKids = P => [...P.children].filter(c => c !== hostEl && !SKIP_TAGS.test(c.tagName) && !c.closest('.__dt-dropped') && (() => { const c2 = gcs(c); return c2.display !== 'none' && !/absolute|fixed/.test(c2.position); })());
  const isFlexGrid = P => /^(inline-)?(flex|grid)$/.test(gcs(P).display);
  const seqOf = (kids, flex) => kids.map((k, i) => ({ k, i, o: flex ? (parseInt(gcs(k).order, 10) || 0) : 0 })).sort((a, b) => a.o - b.o || a.i - b.i).map(x => x.k);
  function reorderCtx() {
    if (psOk() || tab !== 'element' || !selected) return null;
    const els = isMulti() ? multiSel.slice() : [selected];
    const P = els[0] && els[0].parentElement;
    if (!P || P === document.body || P === document.documentElement || hostEl.contains(P) || els.some(e => e.parentElement !== P)) return null;
    const kids = orderKids(P);
    if (!els.every(e => kids.includes(e)) || kids.filter(c => c.tagName === els[0].tagName).length < 2) return null;
    return { P, els, kids, flex: isFlexGrid(P) };
  }
  function bodyPath(P) { const out = []; for (let n = P; n && n !== document.body; n = n.parentElement) { if (!n.parentElement) return null; out.unshift([...n.parentElement.children].indexOf(n)); } return out; }
  function moveInDom(P, from, to) {   // 子どうしのあいだの空白などはそのままに、要素だけ入れ替える
    const ph = from.map(c => { const m = document.createComment(''); c.replaceWith(m); return m; });
    ph.forEach((m, i) => m.replaceWith(to[i]));
  }
  async function reorderHtmlCall(P, all, perm) {
    try {
      const res = await fetch(API + '/__tuner/reorder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        author: authorInput.value.trim(), page: pagePath(), selector: uniqueSelector(P), parentPath: bodyPath(P), parentTag: P.tagName, tags: all.map(c => c.tagName), perm }) });
      return !!(await res.json()).applied;
    } catch { return false; }
  }
  function applyReorder(ctx, newSeq) {   // newSeq：kids を新しい順に並べたもの
    const { P, kids, flex } = ctx;
    const cur = seqOf(kids, flex);
    if (cur.every((k, i) => k === newSeq[i])) return;
    const fromPos = cur.indexOf(ctx.els[0]) + 1, toPos = newSeq.indexOf(ctx.els[0]) + 1;
    if (flex) {   // CSS の order
      newSeq.forEach((k, i) => setProp('order', String(i), uniqueSelector(k)));
      setStatus(`並び順を ${fromPos}番目→${toPos}番目 にしました（${media === 'all' ? 'すべての画面幅' : media === 'pc' ? 'PCだけ' : 'SPだけ'}）。`, 'ok');
      renderAll(); updateBoxes();
      return;
    }
    const all = [...P.children];
    const slots = all.map((c, i) => kids.includes(c) ? i : -1).filter(i => i >= 0);
    const newAll = all.slice(); slots.forEach((slot, j) => { newAll[slot] = newSeq[j]; });
    const perm = newAll.map(c => all.indexOf(c));
    const inv = []; perm.forEach((p, i) => { inv[p] = i; });
    moveInDom(P, all, newAll);
    let applied = false;
    const ask = $('.asktext');
    const before = { ask: ask.value, refs: chatRefs.slice(), refSeq };
    pushAction(() => {   // Ctrl+Z
      moveInDom(P, newAll, all);
      if (applied) reorderHtmlCall(P, newAll.map(c => c), inv); else { ask.value = before.ask; chatRefs = before.refs.slice(); refSeq = before.refSeq; renderChatRefs(); }
      setStatus('並べ替えを元に戻しました。', 'ok');
    }, () => {
      moveInDom(P, all, newAll);
      if (applied) reorderHtmlCall(P, all, perm);
      setStatus('並べ替えをやり直しました。', 'ok');
    });
    reorderHtmlCall(P, all, perm).then(ok => {
      applied = ok;
      if (ok) setStatus(`並び順を ${fromPos}番目→${toPos}番目 にしました。HTML の順番を入れ替えて書き込みました。Ctrl+Z で元に戻せます。`, 'ok');
      else {
        if (ctx.els.length > 1) addChatRefMany(ctx.els, true); else addChatRef(ctx.els[0], false, true);
        insertAtCaret($('.asktext'), `を、並びの ${fromPos}番目から ${toPos}番目に移したい（HTML の順番を入れ替える）`);
        setStatus('画面の並びは入れ替えました。HTML の作りが複雑なので、指示欄の内容を確かめて「AI に送る」を押してください。', 'ok');
      }
    });
  }
  function moveSetStep(ctx, dir) {
    const seq = seqOf(ctx.kids, ctx.flex), set = new Set(ctx.els);
    if (dir < 0) { for (let i = 1; i < seq.length; i++) if (set.has(seq[i]) && !set.has(seq[i - 1])) [seq[i - 1], seq[i]] = [seq[i], seq[i - 1]]; }
    else { for (let i = seq.length - 2; i >= 0; i--) if (set.has(seq[i]) && !set.has(seq[i + 1])) [seq[i + 1], seq[i]] = [seq[i], seq[i + 1]]; }
    applyReorder(ctx, seq);
  }
  function reorderRow() {
    const ctx = reorderCtx();
    if (!ctx) return null;
    const note = ctx.flex ? 'CSS の order で並べ替えます（PC・スマホで別々にできます）' : 'HTML の順番を入れ替えます';
    return h('div', { class: 'ctl' }, h('div', { class: 'lab', title: note }, '並べ替え', h('small', {}, ctx.flex ? 'order' : 'HTML')),
      h('div', { class: 'in', style: 'flex-wrap:wrap;gap:4px' },
        h('button', { class: 'btn small', title: '1つ前へ（見た目の並びで）', onclick: () => moveSetStep(ctx, -1) }, '← 前へ'),
        h('button', { class: 'btn small', title: '1つ後ろへ', onclick: () => moveSetStep(ctx, 1) }, '後ろへ →'),
        h('button', { class: 'btn small' + (reorderOn ? ' on' : ''), title: `ONの間は、カードをドラッグして好きな所に入れられます（Escで取り消し）。${note}`, onclick: () => { reorderOn = !reorderOn; renderAll(); } }, 'ドラッグで並べ替え')));
  }
  // ページ（パネルの外）を押したら、パネルの入力欄に残っているフォーカスを外す。残ったままだと、動かしたあとの矢印キー／Shift+矢印が入力欄に取られて、要素が動かない
  pageOn('mousedown', e => {
    if (e.button !== 0 || inPanel(e) || pickingForChat || editing) return;
    const a = shadow.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { a.blur(); try { window.focus(); } catch {} }
  }, true);
  let roDrag = null;
  const roBar = $('.insbar');
  function roSlot(e) {
    const { ctx, set } = roDrag;
    const seq = seqOf(ctx.kids.filter(k => !set.includes(k)), ctx.flex);
    let best = null;
    for (const k of seq) {
      const r = k.getBoundingClientRect();
      const d = Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom));
      if (!best || d < best.d) best = { k, r, d };
    }
    if (!best) return null;
    const nx = (e.clientX - (best.r.left + best.r.width / 2)) / (best.r.width || 1), ny = (e.clientY - (best.r.top + best.r.height / 2)) / (best.r.height || 1);
    const horiz = Math.abs(nx) >= Math.abs(ny), after = horiz ? nx > 0 : ny > 0;
    return { seq, idx: seq.indexOf(best.k) + (after ? 1 : 0), r: best.r, horiz, after };
  }
  function roEnd() { roDrag = null; roBar.style.display = 'none'; document.documentElement.style.cursor = ''; }
  pageOn('mousedown', e => {
    if (!reorderOn || e.button !== 0 || inPanel(e) || editing || cropping || groupAdding || rangeMode || textMode || pickingForChat) return;
    const ctx = reorderCtx(); if (!ctx) return;
    const t = ctx.kids.find(k => k.contains(e.target) || inNoPointerBox(k, e));
    if (!t) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    roDrag = { ctx, set: ctx.els.includes(t) ? ctx.els : [t], mx: e.clientX, my: e.clientY, moved: false, slot: null };
  }, true);
  pageOn('mousemove', e => {
    if (!roDrag) return;
    if (!roDrag.moved && Math.hypot(e.clientX - roDrag.mx, e.clientY - roDrag.my) < 4) return;
    roDrag.moved = true; e.preventDefault(); e.stopPropagation(); hoverBox.style.display = 'none';
    document.documentElement.style.cursor = 'grabbing';
    const sl = roSlot(e); roDrag.slot = sl;
    if (!sl) { roBar.style.display = 'none'; return; }
    const r = sl.r, g = 3;
    if (sl.horiz) Object.assign(roBar.style, { display: 'block', width: '4px', height: r.height + 'px', left: (sl.after ? r.right + g : r.left - g - 4) + 'px', top: r.top + 'px' });
    else Object.assign(roBar.style, { display: 'block', height: '4px', width: r.width + 'px', top: (sl.after ? r.bottom + g : r.top - g - 4) + 'px', left: r.left + 'px' });
  }, true);
  pageOn('mouseup', e => {
    if (!roDrag) return;
    const d = roDrag, sl = d.slot; roEnd();
    if (!d.moved) return;
    suppressClick = true; e.preventDefault(); e.stopPropagation();
    if (!sl) return;
    const ordered = seqOf(d.ctx.kids, d.ctx.flex).filter(k => d.set.includes(k));   // いっしょに動かすものは、いまの並びの順のまま
    const seq = sl.seq.slice(); seq.splice(sl.idx, 0, ...ordered);
    applyReorder(d.ctx, seq);
  }, true);
  pageOn('keydown', e => { if (roDrag && e.key === 'Escape') { if (roDrag.moved) suppressClick = true; e.preventDefault(); e.stopPropagation(); roEnd(); } }, true);
  // 選択モード中に、選んでいる要素を押したままドラッグ → 位置をずらす（translate）。少しだけの動きはクリック扱い
  let elDrag = null, suppressClick = false;
  // 範囲選択・要素の移動・選択モード中は、画像や文字をブラウザが「つかんで運ぶ」動きを止める
  pageOn('dragstart', e => { if (rangeMode || elDrag || selecting || canDrag(e)) e.preventDefault(); }, true);
  pageOn('mousedown', e => {
    if (!rangeMode || e.button !== 0 || inPanel(e)) return;
    e.preventDefault(); e.stopPropagation();
    rangeStart = { x: e.clientX, y: e.clientY };
  }, true);
  pageOn('mousemove', e => {
    if (!rangeMode || !rangeStart) return;
    e.preventDefault();
    const b = $('.rangebox');
    Object.assign(b.style, { display: 'block', left: Math.min(rangeStart.x, e.clientX) + 'px', top: Math.min(rangeStart.y, e.clientY) + 'px',
      width: Math.abs(e.clientX - rangeStart.x) + 'px', height: Math.abs(e.clientY - rangeStart.y) + 'px' });
  }, true);
  pageOn('mouseup', e => {
    if (!rangeMode || !rangeStart) return;
    e.preventDefault(); e.stopPropagation();
    const st = rangeStart; rangeStart = null;
    $('.rangebox').style.display = 'none';
    suppressClick = true;
    if (Math.hypot(e.clientX - st.x, e.clientY - st.y) < 6) return;   // ほぼ動いていなければ何もしない
    const els = pickInRect(st.x, st.y, e.clientX, e.clientY, !e.altKey);   // Option（Alt）を押していれば枠は無視して文字・画像だけ
    const wasComposing = composing();
    rangeMode = false; document.documentElement.style.cursor = ''; document.documentElement.style.userSelect = '';
    try { PW.getSelection().removeAllRanges(); } catch {}
    selectMany(els);
    if (els.length) { if (els.length === 1) addChatRef(els[0], false, wasComposing); else addChatRefMany(els, wasComposing); }
  }, true);
  // pointer-events:none の画像（飾り）は、押しても e.target にならない。選んでいる要素の枠の中を押したときは、その要素を押したものとして扱う
  const inNoPointerBox = (el, e) => { if (!el || !e || e.clientX == null || el.nodeType !== 1 || gcs(el).pointerEvents !== 'none') return false; const r = el.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
  // 画面に固定された帯（追従する申し込みバーなど）が選んだ要素の上に重なっていても、その要素を選び直さずに動かせるようにする
  const fixedCover = t => { for (let a = t; a && a.nodeType === 1 && a !== document.body && a !== document.documentElement; a = a.parentElement) { const p = getComputedStyle(a).position; if (p === 'fixed' || p === 'sticky') return a; } return null; };
  const underCover = (t, e, el) => { if (!el || !e || e.clientX == null || el.nodeType !== 1 || !fixedCover(t)) return false; const r = el.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
  const inSelection = (t, e) => isMulti() ? multiSel.some(el => el.contains(t) || inNoPointerBox(el, e) || underCover(t, e, el)) : (selected && (selected.contains(t) || inNoPointerBox(selected, e) || underCover(t, e, selected)));
  // 動かす対象のセレクタ。「要素」タブ以外（AIへの依頼・全体）でも、選んでいる枠が出ているあいだは動かせる（ctlSel は「要素」タブを描いたときだけ更新されるため、他のタブでは現在の選択から作る）
  const dragSelector = () => tab === 'element' ? ctlSel : (tab !== 'group' && selected && document.contains(selected) ? (isMulti() ? multiSelector() : currentSelector()) : null);
  const canDrag = e => !psOk() && !editing && !cropping && !groupAdding && !rangeMode && tab !== 'group' && selected && dragSelector() && !collapsed && !inPanel(e) && inSelection(e.target, e);
  pageOn('mousedown', e => {
    if (e.button !== 0 || !canDrag(e)) return;
    e.preventDefault();   // 文字が選択されないように
    // パネルの指定が無いときは、ページ自身の CSS の translate から始める（0 から始めると、つかんだ瞬間に元の位置へ跳ぶ）
    const dsel = dragSelector();
    const own = ruleFor(media, dsel).translate ?? (media !== 'all' ? ruleFor('all', dsel).translate : undefined);
    const { x, y } = parseTranslate(own != null ? own : gcs(selected).translate);
    elDrag = { mx: e.clientX, my: e.clientY, x, y, moved: false, sel: dsel, r: boxRect(selected), el: selected };
  }, true);
  // 動かす計算（吸着・書き込み・再描画）は、1フレームに1回だけ（動きが速くても、ポインターに遅れず付いてくる）。マウスを離したときは、残りを先にやってから確定
  function elDragApply() {
    if (!elDrag || !elDrag.pend) return;
    const { dx, dy, shift, alt } = elDrag.pend; elDrag.pend = null; elDrag.raf = 0;
    // Shift を押している間は、縦か横のまっすぐだけ（動いた量の大きい方）
    const lock = shift ? (Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y') : '';
    let nx = Math.round(elDrag.x + (lock === 'y' ? 0 : dx)), ny = Math.round(elDrag.y + (lock === 'x' ? 0 : dy));
    if (!alt) ({ x: nx, y: ny } = snapMove(nx, ny, lock)); else hideGuides();   // Alt を押している間は吸着しない
    setTranslate(nx, ny, elDrag.sel);
  }
  pageOn('mousemove', e => {
    if (!elDrag) return;
    const dx = e.clientX - elDrag.mx, dy = e.clientY - elDrag.my;
    if (!elDrag.moved && Math.hypot(dx, dy) < 4) return;
    elDrag.moved = true;
    e.preventDefault(); e.stopPropagation();
    hoverBox.style.display = 'none';
    elDrag.pend = { dx, dy, shift: e.shiftKey, alt: e.altKey };
    if (!elDrag.raf) elDrag.raf = requestAnimationFrame(elDragApply);
  }, true);
  pageOn('mouseup', () => {
    if (!elDrag) return;
    if (elDrag.raf) cancelAnimationFrame(elDrag.raf);
    elDragApply();
    if (elDrag.moved) suppressClick = true;
    hideGuides();
    elDrag = null;
  }, true);
  pageOn('mousemove', e => {
    if (elDrag) return;
    if (!inPanel(e)) {
      const over = canDrag(e);
      document.documentElement.style.cursor = over ? 'move' : (selecting ? 'crosshair' : (groupAdding ? 'copy' : ''));
      if (!selecting && !groupAdding && !rangeMode) { if (over && !isMulti()) place(selected, hoverBox); else hoverBox.style.display = 'none'; }
      if (rangeMode) document.documentElement.style.cursor = 'crosshair';
    }
    if (!(selecting || groupAdding || pickingForChat) || inPanel(e)) { if (inPanel(e) || !canDrag(e)) hoverBox.style.display = 'none'; return; }
    const el = (selecting && (e.metaKey || e.ctrlKey)) ? (pickBehind(e) || pickAt(e)) : pickAt(e);   // ⌘ を押している間は、次に選ばれる奥の要素に枠を出す
    if (el && el.nodeType === 1 && el !== document.documentElement && el !== document.body) place(el, hoverBox);
  }, true);
  // 文章の編集中に、編集している枠の外（パネル以外）を押したら、選択モードの ON/OFF に関係なく確定するだけ（同じクリックで要素は選ばない）
  pageOn('mousedown', e => {
    if (!editing || e.button !== 0 || inPanel(e) || editing.el.contains(e.target)) return;
    e.preventDefault(); e.stopPropagation();
    editing.el.blur();   // → commitEdit
    suppressClick = true;
    document.addEventListener('mouseup', () => setTimeout(() => { suppressClick = false; }, 0), { once: true, capture: true });
  }, true);
  const block = e => {
    if (editing && editing.el.contains(e.target)) return;
    if ((selecting || groupAdding || pickingForChat) && !inPanel(e)) { e.preventDefault(); e.stopPropagation(); }
  };
  pageOn('mousedown', block, true);
  pageOn('mouseup', block, true);
  pageOn('click', e => {
    if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopPropagation(); return; }   // ドラッグの直後はクリックにしない
    if (pickingForChat && !inPanel(e)) {   // チャットで要素を指す：クリックした要素に番号を付けて文章に入れる（Shift＋クリックで同じ種類すべて）
      e.preventDefault(); e.stopPropagation();
      const el = e.target;
      if (el && el.nodeType === 1 && el !== document.documentElement && el !== document.body) addChatRef(el, e.shiftKey);
      return;
    }
    if (groupAdding && !inPanel(e)) {   // グループ編集中：クリックした要素を追加／外す
      e.preventDefault(); e.stopPropagation();
      const el = e.target;
      if (el && el.nodeType === 1 && el !== document.documentElement && el !== document.body) toggleMember(el, e.shiftKey);
      return;
    }
    if (editing && editing.el.contains(e.target)) return;   // 文章の編集中は、その中のクリックはそのまま
    if (e.shiftKey && !e.metaKey && !e.ctrlKey && !inPanel(e) && e.detail < 2 && (selecting || (selected && tab === 'element'))) {   // Shift＋クリック：複数選択に足す／外す
      e.preventDefault(); e.stopPropagation();
      const it = pickAtX(e), el = it && it.el;
      if (el && el.nodeType === 1 && el !== document.documentElement && el !== document.body && !it.ps) shiftToggle(el);
      return;
    }
    if (!selecting && !groupAdding && tab === 'element' && selected && !inPanel(e) && inSelection(e.target, e)) { e.preventDefault(); e.stopPropagation(); if (isMulti() && e.detail < 2) pickAlignKey(e); return; }
    if (!selecting || inPanel(e)) return;
    e.preventDefault(); e.stopPropagation();
    if (e.detail >= 2) return;
    const behind = e.metaKey || e.ctrlKey;
    const item = behind ? pickBehindX(e) : pickAtX(e);
    const el = item && item.el;
    if (!el || el.nodeType !== 1 || el === document.documentElement || el === document.body) return;
    if (isMulti() && !behind && !item.ps && pickAlignKey(e)) return;
    if (!behind && !item.ps && fixedCover(el)) setStatus(`画面に固定された帯（${describe(el)}）が上に重なっています。その後ろの要素は ⌘＋クリック（Ctrl＋クリック）で選べます。`, 'ok');
    beforeClick = selected;
    beforeMulti = isMulti() ? multiSel.slice() : [];
    if (el !== selected || (item.ps || null) !== (psOk() ? selPs : null)) pushSel();
    selected = el; scope = defaultScope(el); childTrail = []; multiSel = [];
    selPs = item.ps || null; selPsHost = item.ps ? el : null;
    if (selPs) scope = classSelector(el) && count(classSelector(el)) > 1 ? 'class' : 'one';   // 飾りの CSS は同じクラスの全部に当たっていることが多いので、初期値は「同じ種類すべて」
    pvView = null; media = mediaForWidth();   // 今の画面幅に合わせて「PCだけ／SPだけ」を選んでおく
    // 選んでも選択モードは続ける（続けて別の要素を選び直せる）。終えるのは「選択モード」ボタン／V／何も選んでいないときの Esc
    hoverBox.style.display = 'none';
    tab = openReq && tab === 'requests' ? tab : 'element';
    const wasComposing = composing();
    renderAll(); updateBoxes();
    addChatRef(el, false, wasComposing, selPs);
    if (behind) setStatus(`後ろの要素を選びました（⌘＋クリックでさらに奥へ）：${selPs ? describe(el) + 'の' + PS_LAB[selPs] : describe(el)}`, 'ok');
  }, true);
  pageOn('keydown', e => {
    if (editing) return;   // 文章の編集中はキーをそのまま文章に
    if (psOk() && tab === 'element' && !collapsed && !groupAdding) {   // 図形（飾り）を選んでいる間は、矢印キーでその図形を動かす
      const a = shadow.activeElement, inF = a && /INPUT|TEXTAREA|SELECT/.test(a.tagName);
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (d && !inF && !e.metaKey && !e.ctrlKey) { e.preventDefault(); e.stopPropagation(); const k = e.shiftKey ? 10 : 1; psNudge(d[0] * k, d[1] * k); return; }
    }
    // 要素タブで要素を選んでいれば、←→↑↓ でその要素（同じグループならグループごと）を動かす
    if (tab !== 'group' && selected && dragSelector() && !collapsed && !groupAdding && !(tab !== 'element' && !!(shadow.activeElement && /INPUT|TEXTAREA|SELECT/.test(shadow.activeElement.tagName)))) {
      const a = shadow.activeElement;
      const inField = a && /INPUT|TEXTAREA|SELECT/.test(a.tagName);
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (d && !inField) {
        e.preventDefault(); e.stopPropagation();
        const k = e.shiftKey ? 10 : 1;
        moveBy(d[0] * k, d[1] * k);
        return;
      }
    }
    if (e.key === 'Escape' && asisTipPinned) { e.preventDefault(); e.stopPropagation(); closeAsisTip(); return; }
    if (e.key === 'Escape' && helpOpen) { setHelp(false); return; }
    if (e.key === 'Escape' && textMode) { setTextMode(false); return; }
    if (e.key === 'Escape' && pickingForChat) { setPickingForChat(false); return; }
    if (e.key === 'Escape' && rangeMode) { rangeStart = null; setRangeMode(false); return; }
    if (e.key === 'Escape' && groupAdding) { setGroupAdding(false); renderAll(); }
    if (e.key === 'Escape' && !groupAdding && !rangeMode && !pickingForChat) {
      const a = shadow.activeElement;
      const has = !!(selected || multiSel.length);
      if (a && /^(INPUT|SELECT)$/.test(a.tagName)) {   // 数字・スライダー・色・選択の欄：Esc 1回で、欄から抜けて選択も外す
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault(); e.stopPropagation(); a.blur(); try { window.focus(); } catch {}
        if (has) clearSelection();
        return;
      }
      if (a && a.tagName === 'TEXTAREA' && lastTypeAt >= lastActAt) {   // 指示欄に文字を打ったあと：1回目は欄から抜けるだけ（文字は残す）、2回目で選択を外す
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault(); e.stopPropagation(); a.blur(); try { window.focus(); } catch {}
        lastTypeAt = 0; setStatus('入力欄から抜けました。もう一度 Esc で選択を外します。', 'ok');
        return;
      }
      if (has) clearSelection();   // 選んでいれば、まず選択を外す（選択モードはそのまま）
      else if (selecting) { setSelecting(false); renderAll(); }          // 何も選んでいなければ選択モードを終える
    }
    const typing = (() => { const a = shadow.activeElement || document.activeElement; return a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== 'range'; })();
    // 指示欄にいても、選んだあと自分で文字を打っていなければ、Ctrl+Z はパネルの「元に戻す」（選んだ所も戻る）
    const askUntyped = (() => { const a = shadow.activeElement; return a && a.tagName === 'TEXTAREA' && lastTypeAt < lastActAt; })();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && (!typing || askUntyped)) { e.preventDefault(); undo(); }
    // やり直し：Shift+Cmd+Z（Mac）／Ctrl+Shift+Z・Ctrl+Y（Windows）
    if ((e.ctrlKey || e.metaKey) && ((e.shiftKey && e.key.toLowerCase() === 'z') || (!e.shiftKey && e.key.toLowerCase() === 'y')) && (!typing || askUntyped)) { e.preventDefault(); redo(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
    // ⌘C / Ctrl+C：選んでいる要素の文字をコピー（入力欄・文字を選択中は普通のコピーのまま）
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c' && !collapsed && (selected || isMulti()) && !typing
      && !(document.activeElement && document.activeElement.isContentEditable && document.activeElement !== hostEl)
      && !(PW.getSelection && String(PW.getSelection()).length)) { e.preventDefault(); copySelectedText(); }
    const altC = e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyC';
    // V だけで選択モードの切り替え（Figma と同じ）。入力欄・文章の編集中は普通に「v」が入る
    const editable = (() => { const a = document.activeElement; return a && a.isContentEditable && a !== hostEl; })();
    // Shift+H：左右反転、Shift+V：上下反転（Figma と同じ）。何か選んでいるときだけ
    if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && (e.code === 'KeyH' || e.code === 'KeyV') && !typing && !editable && !e.isComposing && !collapsed
      && ctlSel && (tab === 'element' || tab === 'group') && (selected || tab === 'group')) {
      e.preventDefault(); e.stopPropagation(); flipBy(e.code === 'KeyH' ? 'x' : 'y', ctlSel); return;
    }
    const vKey = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.code === 'KeyV' && !typing && !editable && !e.isComposing;
    // 動かす・大きさを変えたあとの Enter＝保存、⌘Enter／Ctrl+Enter＝いまの選択に未保存の調整を付けて AI に送る（入力欄・文章の編集中・変換中は対象外）
    if (e.key === 'Enter' && !e.altKey && !e.shiftKey && !collapsed && !typing && !editable && !e.isComposing && e.keyCode !== 229 && !(shadow.activeElement && /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(shadow.activeElement.tagName))) {
      if (e.metaKey || e.ctrlKey) {
        if (selected || isMulti()) {
          e.preventDefault(); e.stopPropagation();
          const ta = $('.asktext');
          if (!ta.value.trim()) ta.value = 'この位置・大きさで';
          if (askSendFn) askSendFn();
          return;
        }
      } else if (isDirty()) { e.preventDefault(); e.stopPropagation(); save(); return; }
    }
    // 範囲選択中に Enter：選んだ要素のうち最初の文字要素で文章の編集を始める（Figma の Enter と同じ感覚）
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !collapsed && !typing && !editable && !e.isComposing && e.keyCode !== 229 && isMulti() && !(shadow.activeElement && shadow.activeElement.tagName === 'BUTTON')) {
      const t = multiSel.find(el => document.contains(el) && !isNoText(el) && (el.textContent || '').trim());
      if (t) { e.preventDefault(); e.stopPropagation(); startEdit(t); return; }
    }
    // Delete / Backspace：選んでいる要素を消す（入力欄・文章の編集中・修飾キー付きは普通の動作のまま）
    if ((e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !collapsed && !typing && !editable && !e.isComposing && (selected || isMulti())) {
      if (deleteSelected()) { e.preventDefault(); e.stopPropagation(); return; }
    }
    // Illustrator に合わせたキー：Q＝範囲選択（なげなわ）、⌘⇧A＝選択を解除、⌘G＝グループ
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    if (e.key === 'F1' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); setHelp(!helpOpen); return; }
    if (!collapsed && !typing && !editable && !e.isComposing) {
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); setHelp(!helpOpen); return; }
      if (plain && e.code === 'KeyT') { e.preventDefault(); e.stopPropagation(); setTextMode(!textMode); return; }
      if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'KeyD') { e.preventDefault(); e.stopPropagation(); devToggle(); return; }
      if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'KeyW') { e.preventDefault(); e.stopPropagation(); setAsIs(!asIs); return; }
      if (plain && e.code === 'KeyQ') { e.preventDefault(); e.stopPropagation(); setRangeMode(!rangeMode); return; }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyA') {
        e.preventDefault(); e.stopPropagation();
        if (selected || multiSel.length) clearSelection(); else if (rangeMode) setRangeMode(false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyG' && isMulti()) { e.preventDefault(); e.stopPropagation(); groupMulti(); return; }
    }
    if ((vKey || altC || ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'c')) && !collapsed) { e.preventDefault(); e.stopPropagation(); toggleSelecting(); }
    // 重なり順：Ctrl+] で前へ・Ctrl+[ で後ろへ（Shift も押すといちばん前／後ろ）
    if ((e.ctrlKey || e.metaKey) && !typing && tab === 'element' && ctlSel && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
      e.preventDefault(); e.stopPropagation();
      setZ(ctlSel, e.code === 'BracketRight' ? (e.shiftKey ? 'top' : 'up') : (e.shiftKey ? 'bottom' : 'down'));
    }
  }, true);
  pageWinOn('scroll', () => requestAnimationFrame(() => { updateBoxes(); if (lHoverEl) showLayerHover(lHoverEl); }), true);
  window.addEventListener('resize', () => { updateBoxes(); updateWidth(); });
  let skipUnloadWarn = false;
  window.addEventListener('beforeunload', e => { if (isDirty() && !skipUnloadWarn) { e.preventDefault(); e.returnValue = ''; } });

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
  // 前回の保存から位置（translate）が変わった要素
  function movedSinceSave() {
    const before = JSON.parse(savedRules);
    const out = [];
    for (const m of ['all', 'pc', 'sp']) {
      for (const [sel, r] of Object.entries(rules[m] || {})) {
        const prev = ((before[m] || {})[sel] || {}).translate;
        if (r.translate && r.translate !== prev && r.__move) out.push({ media: m, sel, r });
      }
    }
    return out;
  }
  async function sendMoveRequests(moves) {
    const mediaName = { all: 'PC・SP共通', pc: 'PCだけ', sp: 'SPだけ' };
    let n = 0;
    for (const { media: m, sel, r } of moves) {
      const mv = r.__move;
      const dir = `${mv.x ? `横 ${mv.x > 0 ? '右へ' : '左へ'}${Math.abs(mv.x)}px` : ''}${mv.x && mv.y ? '・' : ''}${mv.y ? `縦 ${mv.y > 0 ? '下へ' : '上へ'}${Math.abs(mv.y)}px` : ''}`;
      const text = `【位置の反映】画面幅 ${mv.vw}px で見ながら、${dir} 動かしました（${mediaName[m]}）。` +
        `どの画面幅でも崩れないように、意図をくんで本体CSSに反映してください（仮の translate は外してOK）。`;
      const item = await postRequest({ selector: sel, group: r.__group || '', element: r.__group ? `グループ「${r.__group}」` : describeSel(sel), kind: 'move' }, text, m);
      if (item) n++;
    }
    if (n) setStatus(`保存しました。動かした ${n} か所を、AI への「位置の反映」の依頼にしました（AI がレスポンシブを保つ形で直します）。`, 'ok');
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
        author: authorInput.value.trim(), page: location.pathname, tokens: changedTokens, rules, changes: diffChanges(), mtimes: loadedMtimes,
      }) });
      const j = await res.json();
      if (res.status === 409) {
        showReloadNotice('AI がファイルを更新したため、保存を止めました（上書きしないため）。再読み込みしてから、もう一度調整してください。');
        updateFooter();
        return;
      }
      if (!res.ok) throw new Error(j.error || res.status);
      if (j.mtimes) loadedMtimes = j.mtimes;
      const moves = movedSinceSave();
      savedTokens = clone(tokenValues); savedRules = JSON.stringify(rules);
      setStatus(`保存しました（${new Date().toLocaleTimeString()}）→ ${config.tokens} / ${config.overrides}`, 'ok');
      if (moves.length) await sendMoveRequests(moves);
      renderAll();
    } catch (e) {
      setStatus('保存に失敗しました: ' + e.message + '（design-tuner のサーバーが止まっていないか確認してください）', 'err');
      updateFooter();
    }
  }

  // ---------- スマホ・iPad表示：同じページを iframe で横に並べ、調整（未保存分も）をそのまま送って同時に見る ----------
  const PV_DEVS = [
    { id: 'ph', name: 'スマホ', key: 'pv-w', def: 375, presets: [[375, 'iPhone SE/mini'], [390, 'iPhone'], [430, '大きいiPhone']] },
    { id: 'ip', name: 'iPad', key: 'pv-w2', def: 768, presets: [[768, 'iPad'], [820, 'iPad Air'], [1024, 'iPad Pro 11"']] },
  ];
  const pvEl = $('.pv'), pvDevs = $('.pvdevs');
  var pvOpen = localStorage.getItem(LS + 'pv-open') === '1';
  let pvShow = ['ph', 'ip', 'both'].includes(localStorage.getItem(LS + 'pv-show')) ? localStorage.getItem(LS + 'pv-show') : 'both';
  let pvSync = localStorage.getItem(LS + 'pv-sync') !== '0';
  let pvH = +localStorage.getItem(LS + 'pv-h') || 0;
  let pvPos = (() => { try { return JSON.parse(localStorage.getItem(LS + 'pv-pos')); } catch { return null; } })();
  const pvDev = {};   // id → { w, col, stage, frame, loaded, focusSel, ... }
  for (const d of PV_DEVS) pvDev[d.id] = { ...d, w: Math.max(200, Math.min(3000, +localStorage.getItem(LS + d.key) || d.def)), loaded: false, focusSel: null };
  let pvTimer = null, pvScale = 1;
  const pvShown = () => PV_DEVS.filter(d => pvShow === 'both' || pvShow === d.id).map(d => pvDev[d.id]);
  const pvSave = () => {
    for (const d of PV_DEVS) localStorage.setItem(LS + d.key, pvDev[d.id].w);
    localStorage.setItem(LS + 'pv-h', pvH); localStorage.setItem(LS + 'pv-show', pvShow); localStorage.setItem(LS + 'pv-sync', pvSync ? '1' : '0');
    if (pvPos) localStorage.setItem(LS + 'pv-pos', JSON.stringify(pvPos));
  };
  // 見せる画面だけ列（見出し＋iframe）を作る。残る画面の iframe は作り直さない（読み直しを避ける）
  function pvBuild() {
    const shown = pvShown();
    for (const d of PV_DEVS) {
      const v = pvDev[d.id];
      if (shown.includes(v)) {
        if (v.col) continue;
        const u = new URL(location.href); u.searchParams.set('dt-preview', '1');
        v.mode = h('span', { class: 'pvmode' });
        v.input = h('input', { class: 'pvw', type: 'number', min: 200, max: 3000, title: '画面の幅（px）' });
        v.input.addEventListener('change', () => { v.w = Math.max(200, Math.min(3000, Math.round(+v.input.value) || v.w)); pvSave(); pvLayout(); pvScrollSend(); });
        v.presets = h('span', { class: 'pvpresets' }, d.presets.map(([w, label]) => h('button', { 'data-w': w, title: label, onclick: () => { v.w = w; pvSave(); pvLayout(); pvScrollSend(); } }, String(w))));
        v.frame = h('iframe', { class: 'pvframe', title: `${d.name}幅のプレビュー` });
        v.stage = h('div', { class: 'pvstage' }, v.frame);
        v.col = h('div', { class: 'pvdev' },
          h('div', { class: 'pvdh' }, h('div', { class: 'pvrow' }, h('b', {}, d.name), v.mode), h('div', { class: 'pvrow' }, v.presets, v.input, h('span', {}, 'px'))),
          h('div', { class: 'pvclip' }, v.stage));
        v.loaded = false; v.focusSel = null;
        v.frame.src = u.pathname + u.search + u.hash;
        pvDevs.append(v.col);
      } else if (v.col) { v.col.remove(); v.col = null; v.loaded = false; }
    }
    for (const v of shown) pvDevs.append(v.col);   // いつも スマホ → iPad の順に並べる
    for (const b of $('.pvshow').children) b.classList.toggle('on', b.dataset.v === pvShow);
    $('.pvsync').checked = pvSync;
  }
  function pvLayout() {
    if (pvEl.hidden) return;
    const shown = pvShown(), n = shown.length;
    const gap = 10, pad = 16, minCol = 200;
    const maxWinW = Math.max(300, Math.floor(innerWidth * (n > 1 ? 0.62 : 0.42)));
    const sumW = shown.reduce((a, v) => a + v.w, 0);
    pvScale = Math.min(1, (maxWinW - pad - gap * (n - 1)) / sumW);   // 全部の画面で同じ倍率（高さが揃う）
    const cols = shown.map(v => Math.max(Math.round(v.w * pvScale), minCol));
    const winW = Math.max(300, cols.reduce((a, c) => a + c, 0) + gap * (n - 1) + pad);
    const maxH = innerHeight - 20;
    if (!pvH) pvH = Math.min(maxH, 760);
    pvH = Math.max(280, Math.min(pvH, maxH));
    pvEl.style.width = winW + 'px'; pvEl.style.height = pvH + 'px';
    if (!pvPos) pvPos = { x: side === 'left' ? innerWidth - winW - 16 : 16, y: 10 };
    pvPos.x = Math.max(0, Math.min(pvPos.x, innerWidth - winW)); pvPos.y = Math.max(0, Math.min(pvPos.y, innerHeight - 80));
    pvEl.style.left = pvPos.x + 'px'; pvEl.style.top = pvPos.y + 'px';
    const bpv = +config.breakpoint || 768;
    shown.forEach((v, i) => {
      v.col.style.width = cols[i] + 'px';
      const clipH = Math.max(100, pvH - $('.pvh').offsetHeight - v.col.firstChild.offsetHeight - 2 - 8);
      v.stage.style.width = v.w + 'px'; v.stage.style.height = Math.round(clipH / pvScale) + 'px';
      v.stage.style.transform = `translateX(${-Math.round(v.w * pvScale) / 2}px) scale(${pvScale})`;
      v.mode.textContent = v.w >= bpv ? 'PC表示' : 'SP表示'; v.mode.title = v.w >= bpv ? 'PC用の調整が効く幅' : 'SP用の調整が効く幅'; v.mode.classList.toggle('pc', v.w >= bpv);
      v.input.value = v.w;
      for (const b of v.presets.children) b.classList.toggle('on', +b.dataset.w === v.w);
    });
    $('.pvscale').textContent = pvScale < 1 ? `${Math.round(pvScale * 100)}% で表示中` : '100%';
  }
  const pvLive = () => pvShown().filter(v => v.loaded && v.frame && v.frame.contentWindow);
  function pvSend() {
    if (!pvOpen || !liveStyle) return;
    const fonts = [...document.head.querySelectorAll('link[href*="fonts.googleapis.com"]')].map(l => l.href);
    for (const v of pvLive()) v.frame.contentWindow.postMessage({ type: 'dt-live', css: liveStyle.textContent, fonts, overrides: config.overrides }, location.origin);
  }
  function pvSchedule() { if (pvOpen && !pvTimer) pvTimer = setTimeout(() => { pvTimer = null; pvSend(); }, 80); }
  // プレビューの中でも要素を選べるように：選択モード・選んでいる要素・ホバーを、各画面へ知らせる
  function pvSelState() {
    if (!pvOpen) return;
    const sel = selected && document.contains(selected) && !isMulti() && tab === 'element' ? currentSelector() : null;
    const label = sel ? describe(selected) : '';
    for (const v of pvLive()) {
      const key = `${sel}|${label}`;
      if (v.selKey === key) continue;
      v.selKey = key;
      v.frame.contentWindow.postMessage({ type: 'dt-mode', selecting: true }, location.origin);
      v.frame.contentWindow.postMessage({ type: 'dt-sel', selector: sel, path: sel && selected ? pathOf(selected) : null, label }, location.origin);
    }
  }
  // プレビューの中でクリックした要素を、親ページの同じ要素として選ぶ。適用先（media）はその画面の幅に合わせる
  let pvSelEl = null, pvMan = null;
  function pvSelectFrom(v, x, y, shift = false) {
    const doc = v.frame.contentDocument; if (!doc) return;
    const t = doc.elementFromPoint(x, y);
    const el = pickAt({ target: t, clientX: x, clientY: y });
    if (!el || el.nodeType !== 1 || el === doc.documentElement || el === doc.body) return;
    pvSelEl = el;
    const sel = uniqueSelector(el);
    const mine = findEl(document, sel, pathOf(el));   // セレクタで見つからない・複数あるときは、body からの順番の道すじで探す（窓の中だけ .in などの状態クラスが違っても合うように）
    if (!mine) { setStatus('この要素は、PC 側のページに見つかりませんでした。', 'err'); return; }
    // 「＋ 要素を指す」中・グループ編集中は、PC のページと同じく、選択は変えずに指す・足すだけ
    if (pickingForChat) { addChatRef(mine, shift); return; }
    if (groupAdding) { toggleMember(mine, shift); return; }
    if (shift) { shiftToggle(mine); return; }
    // 並べ表示の窓で要素を選んだら、その窓の幅の「端末表示」に切り替えて、同じ要素を選ぶ（端末表示は PC と同じ操作：動かす・大きさ・矢印・Delete などがそのまま使える）
    devFromPreview(v, uniqueSelector(el), pathOf(el)); return;
    if (mine !== selected) pushSel();
    selected = mine; scope = 'one'; childTrail = []; multiSel = [];
    const bpv = +config.breakpoint || 768;
    media = v.w >= bpv ? 'pc' : 'sp';
    hoverBox.style.display = 'none';
    tab = 'element';
    pvView = { parentEl: mine, el, v, cls: media };
    selPs = null; selPsHost = null;
    const wasComposing = composing();
    renderAll(); updateBoxes();
    addChatRef(mine, false, wasComposing);   // 指示欄の対象にも入れる（PC のページで選んだときと同じ）
    v.focusSel = currentSelector();   // 選んだ画面自身は、選び直しでスクロールさせない
    setStatus(`${v.name}画面（${v.w}px）で選びました。直すと${media === 'pc' ? 'PC' : 'SP'}だけに効きます（${describe(mine)}）`, 'ok');
  }
  window.addEventListener('message', e => {
    if (e.origin !== location.origin || !e.data) return;
    const d = e.data;
    if (!['dt-click', 'dt-hover', 'dt-key', 'dt-drag'].includes(d.type)) return;
    const v = pvShown().find(x => x.frame && x.frame.contentWindow === e.source);
    if (!v) return;
    if (d.type === 'dt-click') pvSelectFrom(v, d.x, d.y, !!d.shift);
    else if (d.type === 'dt-drag') pvManual(v, d);
    else if (d.type === 'dt-hover') {
      const doc = v.frame.contentDocument; if (!doc) return;
      const el = pickAt({ target: doc.elementFromPoint(d.x, d.y), clientX: d.x, clientY: d.y });
      let sel = null; try { if (el && el.nodeType === 1 && el !== doc.documentElement && el !== doc.body) sel = uniqueSelector(el); } catch {}
      v.frame.contentWindow.postMessage({ type: 'dt-hoverbox', selector: sel }, location.origin);
    } else if (d.type === 'dt-key') {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: d.key, code: d.code, metaKey: d.metaKey, ctrlKey: d.ctrlKey, shiftKey: d.shiftKey, altKey: d.altKey, bubbles: true, cancelable: true }));
    }
  });
  // 窓の中でつかんで動かす／大きさを変える（PC の画面のドラッグと同じ処理。書き込み先は、その窓の幅に合う PC／SP）
  function pvManual(v, d) {
    if (d.phase === 'start') {
      if (!selected || !ctlSel || tab !== 'element') return;
      const doc = v.frame.contentDocument; if (!doc) return;
      const el = findEl(doc, uniqueSelector(selected), pathOf(selected)); if (!el) return;
      media = v.w >= (+config.breakpoint || 768) ? 'pc' : 'sp';
      const own = ruleFor(media, ctlSel).translate ?? (media !== 'all' ? ruleFor('all', ctlSel).translate : undefined);
      const t = parseTranslate(own != null ? own : gcs(el).translate);
      pvMan = d.mode === 'move' ? { move: true, x: t.x, y: t.y, sel: ctlSel } : { kind: d.mode, st: resizeStart(el, 0, 0, { noSnap: true }) };
      return;
    }
    if (!pvMan) return;
    if (d.phase === 'move') {
      if (pvMan.move) {
        const lock = d.shift ? (Math.abs(d.dx) >= Math.abs(d.dy) ? 'x' : 'y') : '';
        setTranslate(Math.round(pvMan.x + (lock === 'y' ? 0 : d.dx)), Math.round(pvMan.y + (lock === 'x' ? 0 : d.dy)), pvMan.sel);
      } else resizeStep(pvMan.kind, pvMan.st, d.dx, d.dy, { altKey: true, shiftKey: d.shift });
    } else if (d.phase === 'end') {
      const was = pvMan; pvMan = null;
      renderAll(); updateBoxes();
      setStatus(`${v.name}画面（${v.w}px）で${was.move ? '動かしました' : '大きさを変えました'}。${media === 'pc' ? 'PC' : 'SP'}だけに効きます。保存すると CSS に書き込みます`, 'ok');
    }
  }
  // 「SPだけ／PCだけ」に切り替えたとき、いまのページの幅ではその調整が見えないなら、スマホ・iPad の窓を自動で開いて同じ要素を選ぶ
  function setMedia(k) {
    media = k; renderAll();
    if (k === 'all') return;
    const mine = PW.innerWidth >= bp() ? 'pc' : 'sp';
    if (k === mine) return;
    const bpv = +config.breakpoint || 768;
    if (!pvOpen) { if (!pvShown().some(d => (d.w >= bpv ? 'pc' : 'sp') === k)) { pvShow = k === 'sp' ? 'ph' : 'ip'; pvSave(); } pvToggle(true); }
    else if (!pvShown().some(d => (d.w >= bpv ? 'pc' : 'sp') === k)) { pvShow = k === 'sp' ? 'ph' : 'ip'; pvSave(); pvBuild(); pvLayout(); pvSend(); }
    setStatus(`${k === 'sp' ? 'SP' : 'PC'}だけの調整は、右の${k === 'sp' ? 'スマホ' : 'iPad'}表示で確認できます`, 'ok');
    const target = selected;
    let n = 0;
    const t = setInterval(() => {
      const v = pvShown().find(d => d.loaded && d.frame && d.frame.contentDocument && (d.w >= bpv ? 'pc' : 'sp') === k);
      if (v && target && target === selected && media === k) {
        clearInterval(t);
        const el = findEl(v.frame.contentDocument, uniqueSelector(target), pathOf(target));
        if (el) { pvView = { parentEl: target, el, v, cls: k }; v.focusSel = null; renderAll(); updateBoxes(); }
      } else if (++n > 40 || !target || target !== selected) clearInterval(t);
    }, 250);
  }
  function pvFocus() {
    if (!pvOpen) return;
    const sel = selected && document.contains(selected) ? currentSelector() : null;
    for (const v of pvLive()) {
      if (sel === v.focusSel) continue;
      v.focusSel = sel;
      if (sel) { v.frame.contentWindow.postMessage({ type: 'dt-focus', selector: sel }, location.origin); }
    }
  }
  // スクロール連動：画面の上端（固定ヘッダーの下）にある要素から、id・section などの区切りまでたどり、その中の進み具合を送る
  function pvAnchor() {
    const x = Math.round(PW.innerWidth / 2);
    const skip = e => e === hostEl || hostEl.contains(e);
    let top = 0;
    for (const e of document.elementsFromPoint(x, 2)) {
      if (skip(e) || e === document.documentElement || e === document.body) continue;
      const pos = gcs(e).position;
      if (pos === 'fixed' || pos === 'sticky') top = Math.max(top, e.getBoundingClientRect().bottom);
    }
    const y = Math.min(Math.round(top) + 2, PW.innerHeight - 1);
    let el = document.elementsFromPoint(x, y).find(e => !skip(e) && e !== document.documentElement && e !== document.body) || null;
    for (; el && el !== document.body; el = el.parentElement) if (el.id || /^(SECTION|HEADER|FOOTER|ARTICLE)$/.test(el.tagName)) break;
    if (!el || el === document.body) return { selector: null, progress: 0, ratio: pvRatio() };
    const r = el.getBoundingClientRect();
    return { selector: uniqueSelector(el), progress: r.height ? Math.max(0, Math.min(1, -r.top / r.height)) : 0, ratio: pvRatio() };
  }
  const pvRatio = () => { const m = document.documentElement.scrollHeight - PW.innerHeight; return m > 0 ? Math.max(0, Math.min(1, PW.scrollY / m)) : 0; };
  function pvScrollSend() {
    if (!pvOpen || !pvSync) return;
    const live = pvLive(); if (!live.length) return;
    const a = pvAnchor();
    for (const v of live) v.frame.contentWindow.postMessage({ type: 'dt-scroll', ...a }, location.origin);
  }
  let pvRaf = 0, pvEchoUntil = 0;
  // 窓（スマホ・iPad）のほうをスクロールしたとき：PC の画面と、ほかの窓を同じセクション・同じ位置へ
  window.addEventListener('message', e => {
    if (e.origin !== location.origin || !e.data || e.data.type !== 'dt-pvscroll' || !pvOpen || !pvSync) return;
    const v = pvShown().find(x => x.frame && x.frame.contentWindow === e.source);
    if (!v) return;
    const d = e.data; let el = null; try { el = d.selector && document.querySelector(d.selector); } catch {}
    let top;
    if (el) { const r = el.getBoundingClientRect(); top = r.top + window.scrollY + Math.max(0, Math.min(1, d.progress)) * r.height; }
    else top = (d.ratio || 0) * Math.max(0, TOPDOC.documentElement.scrollHeight - window.innerHeight);
    pvEchoUntil = Date.now() + 250;
    window.scrollTo({ top, behavior: 'instant' });
    for (const o of pvLive()) if (o !== v) o.frame.contentWindow.postMessage({ type: 'dt-scroll', selector: d.selector, progress: d.progress, ratio: d.ratio }, location.origin);
  });
  window.addEventListener('scroll', () => { if (pvOpen && pvSync && !pvRaf && Date.now() >= pvEchoUntil) pvRaf = requestAnimationFrame(() => { pvRaf = 0; pvScrollSend(); }); }, { passive: true });
  // プレビューを読み直す（同じスクロール位置に戻す：連動 ON なら親の位置、OFF ならその画面自身の位置）
  function pvReloadAll() {
    if (!pvOpen) return;
    for (const v of pvShown()) {
      if (!v.frame || !v.frame.contentWindow) continue;
      try { v.restoreY = v.frame.contentWindow.scrollY; } catch { v.restoreY = null; }
      v.loaded = false; v.focusSel = null;
      try { v.frame.contentWindow.location.reload(); } catch { v.frame.src = v.frame.src; }
    }
  }
  function pvToggle(on = !pvOpen) {
    pvOpen = on; if (!on) pvView = null; localStorage.setItem(LS + 'pv-open', on ? '1' : '0');
    $('.pvbtn').classList.toggle('on', on);
    pvEl.hidden = !on;
    if (on) { pvBuild(); pvLayout(); pvSend(); }
    else for (const d of PV_DEVS) { const v = pvDev[d.id]; if (v.col) { v.col.remove(); v.col = null; } v.loaded = false; v.focusSel = null; }
  }
  window.addEventListener('message', e => {
    if (e.origin !== location.origin || !e.data || e.data.type !== 'dt-preview-ready') return;
    const v = pvShown().find(x => x.frame && x.frame.contentWindow === e.source);
    if (!v) return;
    v.loaded = true; v.focusSel = null; v.selKey = null; pvSend(); pvFocus(); pvSelState();
    if (v.restoreY != null && !pvSync) {   // 読み直したあとは、前のスクロール位置へ（画像の読み込みで高さが変わるので少し待ってもう一度）
      const y = v.restoreY, go = () => { try { v.frame.contentWindow.postMessage({ type: 'dt-scrollto', y }, location.origin); } catch {} };
      go(); setTimeout(go, 600); v.restoreY = null;
    } else { v.restoreY = null; pvScrollSend(); setTimeout(pvScrollSend, 600); }
  });
  for (const [v, label] of [['ph', 'スマホ'], ['ip', 'iPad'], ['both', '両方']]) $('.pvshow').append(h('button', { 'data-v': v, onclick: () => { pvShow = v; pvSave(); pvBuild(); pvLayout(); pvSend(); } }, label));
  $('.pvsync').addEventListener('change', e => { pvSync = e.target.checked; pvSave(); if (pvSync) pvScrollSend(); });
  $('.pvx').onclick = () => pvToggle(false);
  $('.pvbtn').onclick = () => pvToggle();
  $('.pvh').addEventListener('mousedown', e => {
    if (e.button !== 0 || e.target.closest('button,input,label')) return;
    e.preventDefault();
    const ox = e.clientX - pvPos.x, oy = e.clientY - pvPos.y;
    pvEl.classList.add('drag');
    const mv = ev => { pvPos = { x: ev.clientX - ox, y: ev.clientY - oy }; pvLayout(); };
    const up = () => { pvEl.classList.remove('drag'); removeEventListener('mousemove', mv, true); removeEventListener('mouseup', up, true); pvSave(); };
    addEventListener('mousemove', mv, true); addEventListener('mouseup', up, true);
  });
  $('.pvgrip').addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const shown = pvShown(), v = shown[shown.length - 1];   // 横は、いちばん右の画面の幅を変える
    const sx = e.clientX, sy = e.clientY, w0 = v.w, h0 = pvH, sc = pvScale, dim = $('.pvdim');
    pvEl.classList.add('drag'); dim.style.display = 'block';
    const mv = ev => {
      v.w = Math.max(200, Math.min(3000, Math.round(w0 + (ev.clientX - sx) / sc))); pvH = h0 + (ev.clientY - sy);
      pvLayout(); dim.textContent = `${v.name} 幅 ${v.w}px`;
    };
    const up = () => { pvEl.classList.remove('drag'); dim.style.display = 'none'; removeEventListener('mousemove', mv, true); removeEventListener('mouseup', up, true); pvSave(); pvScrollSend(); };
    addEventListener('mousemove', mv, true); addEventListener('mouseup', up, true);
  });
  window.addEventListener('resize', () => pvLayout());

  // ---------- 端末表示（検証ツールのように、画面全体をスマホ・iPad の幅に切り替える）----------
  // ページを iframe に入れ、調整の仕組み（選ぶ・動かす・つまみ・キー・Delete・文字の編集）は PC のページと同じものがその iframe の中のページを直接操作する。
  // 調整パネルは親の画面に残り、枠・つまみ・ガイドは iframe の中に重ねる（pageOn で登録したイベントは、両方の画面に付く）
  const DEV_PRE = [[375, 667, 'iPhone SE'], [390, 844, 'iPhone'], [399, 844, '399'], [430, 932, '大きいiPhone'], [768, 1024, 'iPad'], [820, 1180, 'iPad Air'], [1024, 1366, 'iPad Pro']];
  const devEl = $('.dev'), devBox = $('.devbox'), devWrap = $('.devwrap'), devArea = $('.devarea');
  var devOn = false;
  let devW = Math.max(200, Math.min(3000, +localStorage.getItem(LS + 'dev-w') || 390)), devH = Math.max(200, Math.min(4000, +localStorage.getItem(LS + 'dev-h') || 844));
  let devFit = localStorage.getItem(LS + 'dev-fit') !== '0', devFrame = null, devTopLive = null, devTimer = 0, devScale = 1;
  const devPre = $('.devpre');
  for (const [w, hh, label] of DEV_PRE) devPre.append(h('button', { 'data-w': w, 'data-h': hh, title: `${label}（${w}×${hh}）`, onclick: () => { devW = w; devH = hh; devSave(); devLayout(); } }, String(w)));
  const devSave = () => { localStorage.setItem(LS + 'dev-w', devW); localStorage.setItem(LS + 'dev-h', devH); localStorage.setItem(LS + 'dev-fit', devFit ? '1' : '0'); };
  function devLayout() {
    if (!devOn) return;
    // 調整パネルの横（空いている側）に、端末の画面を中央寄せで置く
    let l = 0, r = 0;
    if (!collapsed && panel.offsetWidth) { const pr = panel.getBoundingClientRect(); if (pr.left + pr.width / 2 < window.innerWidth / 2) l = Math.max(0, pr.right + 6); else r = Math.max(0, window.innerWidth - pr.left + 6); }
    devArea.style.left = l + 'px'; devArea.style.right = r + 'px';
    const aw = devArea.clientWidth - 24, ah = devArea.clientHeight - 24;
    devScale = devFit ? Math.max(0.2, Math.min(1, aw / devW, ah / devH)) : 1;
    devWrap.style.width = Math.round(devW * devScale) + 'px'; devWrap.style.height = Math.round(devH * devScale) + 'px';
    devBox.style.width = devW + 'px'; devBox.style.height = devH + 'px'; devBox.style.transform = devScale < 1 ? `scale(${devScale})` : '';
    $('.devw').value = devW; $('.devh').value = devH; $('.devfit').checked = devFit;
    for (const b of devPre.children) b.classList.toggle('on', +b.dataset.w === devW && +b.dataset.h === devH);
    const iw = devFrame && devFrame.contentWindow ? devFrame.contentWindow.innerWidth : devW;
    $('.devinfo').textContent = `${iw}px・${iw >= bp() ? 'PC' : 'SP'}の調整が効く幅${devScale < 1 ? '・' + Math.round(devScale * 100) + '% で表示中' : ''}`;
    if (pageFrame) { updateWidth(); updateBoxes(); }
  }
  // iframe のページを「調整する画面」にする
  function devAttach() {
    if (!devOn || !devFrame) return;
    const win = devFrame.contentWindow, doc = win && win.document;
    if (!doc || !doc.body) return;
    if (pageFrame && pageFrame.doc !== doc) devUnhook();
    if (pageFrame && pageFrame.doc === doc) return;
    clearSelection(true);
    if (!devTopLive) devTopLive = liveStyle;
    liveStyle = null; fontLinks.clear();
    pageFrame = { doc, win }; document = doc; PW = win;
    for (const r of pageRegs) (r.w ? win : doc).addEventListener(r.type, r.fn, r.opts);
    const sm = doc.createElement('style'); sm.textContent = 'html{scroll-behavior:auto!important}'; doc.head.append(sm);
    overridesLink = null; disableFileOverrides();
    doc.documentElement.append(ovlHost);
    setSelecting(selecting);
    applyLive();
    pvView = null; media = mediaForWidth();
    devLayout(); renderAll(); updateBoxes();
    devSelectPending();
  }
  function devUnhook() {
    if (!pageFrame) return;
    for (const r of pageRegs) { try { (r.w ? pageFrame.win : pageFrame.doc).removeEventListener(r.type, r.fn, r.opts); } catch {} }
    pageFrame = null;
  }
  function devToggle(on = !devOn) {
    if (on === devOn) return;
    if (on) {
      if (pvOpen) pvToggle(false);
      devOn = true; localStorage.setItem(LS + 'dev-on', '1');
      $('.devbtn').classList.add('on'); devEl.hidden = false;
      const u = new URL(location.href); u.searchParams.set('dt-device', '1');
      devFrame = h('iframe', { title: '端末表示（調整する画面）' });
      devFrame.addEventListener('load', () => setTimeout(devAttach, 30));
      devBox.append(devFrame);
      devFrame.src = u.pathname + u.search + u.hash;
      devLayout(); clearInterval(devTimer); devTimer = setInterval(devLayout, 500);
      setStatus(`端末表示にしました（${devW}×${devH}）。PC のページは隠れています。もう一度 Shift+D で PC に戻ります。`, 'ok');
    } else {
      clearSelection(true);
      devUnhook();
      document = TOPDOC; PW = window;
      devOn = false; localStorage.setItem(LS + 'dev-on', '0'); clearInterval(devTimer);
      if (devFrame) { devFrame.remove(); devFrame = null; }
      devEl.hidden = true; $('.devbtn').classList.remove('on');
      liveStyle = devTopLive; devTopLive = null; fontLinks.clear();
      overridesLink = null; disableFileOverrides();
      document.documentElement.append(ovlHost);
      setSelecting(selecting);
      pvView = null; media = mediaForWidth();
      applyLive(); updateWidth(); renderAll(); updateBoxes();
      setStatus('PC 表示に戻りました。', 'ok');
    }
  }
  $('.devbtn').onclick = () => devToggle();
  $('.devexit').onclick = () => devToggle(false);
  $('.devw').addEventListener('change', e => { devW = Math.max(200, Math.min(3000, Math.round(+e.target.value) || devW)); devSave(); devLayout(); });
  $('.devh').addEventListener('change', e => { devH = Math.max(200, Math.min(4000, Math.round(+e.target.value) || devH)); devSave(); devLayout(); });
  $('.devfit').addEventListener('change', e => { devFit = e.target.checked; devSave(); devLayout(); });
  window.addEventListener('resize', () => devLayout());

  let devPending = null;
  function devFromPreview(v, sel, path) {
    devW = v.w; const pre = DEV_PRE.find(p => p[0] === v.w); devH = pre ? pre[1] : (v.w >= 700 ? 1024 : 844); devSave();
    devPending = { sel, path };
    devToggle(true);
  }
  function devSelectPending() {
    const p = devPending; devPending = null;
    if (!p) return;
    const el = findEl(document, p.sel, p.path); if (!el) return;
    selected = el; scope = defaultScope(el); childTrail = []; multiSel = []; selPs = null; selPsHost = null; pvView = null;
    media = mediaForWidth(); tab = 'element'; hoverBox.style.display = 'none';
    try { el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) {}
    renderAll(); updateBoxes();
    setStatus(`端末表示（${devW}px）で選びました：${describe(el)}。PC と同じ操作で動かす・大きさを変えられます。`, 'ok');
  }

  // ---------- 起動 ----------
  async function init() {
    document.body.append(hostEl);
    document.documentElement.append(ovlHost);
    layout();
    try {
      const res = await fetch(API + '/__tuner/state');
      const s = await res.json();
      config = s.config; fonts = s.fonts || []; tokens = s.tokens || []; requests = s.requests || []; groups = s.groups || []; texts = s.texts || [];
      lastReqJson = JSON.stringify(requests); updateReqBadge();
      aiAuto = (s.ai || {}).mode === 'claude'; loadedMtimes = s.mtimes || '';
      restoreAfterReload();
      pollAI();
      rules = { all: {}, sp: {}, pc: {}, ...(s.rules || {}) };
      for (const t of tokens) { tokenValues[t.name] = t.value; }
      pageTokens = clone(tokenValues); savedTokens = clone(tokenValues); savedRules = JSON.stringify(rules);
      pvView = null; media = mediaForWidth();
      disableFileOverrides();
      applyPendingTexts();
      applyLive();
      if (localStorage.getItem(LS + 'dev-on') === '1') devToggle(true);
      else if (pvOpen) pvToggle(true); else $('.pvbtn').classList.remove('on');
      setStatus(s.overridesFound ? '' : `${config.overrides} はまだありません。保存すると作られます（HTMLに読み込みタグがあるか AI に確認してもらってください）。`);
    } catch (e) {
      setStatus('design-tuner のサーバーにつながりません: ' + e.message, 'err');
    }
    renderAll();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
