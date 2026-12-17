#!/usr/bin/env node
// design-tuner ローカルサーバー（依存パッケージなし・Node.js 18+）
//   node design-tuner/server.mjs            … 作業フォルダを配信し、HTMLに調整パネルを差し込む
//   node design-tuner/server.mjs --api-only … Vite/Next など別のdevサーバーを使う場合（保存APIとパネルJSだけ配信）
// オプション: --root <dir> 作業フォルダ（既定: design-tuner の親） / --port <n>（既定 5178） / --no-open
//   --tool-from <url> … パネル（tuner.js・fonts.json）を別の場所から読む（例 http://127.0.0.1:5199。SSH トンネルで開発者の PC につなぐ）。
//                       読めないときは手元のファイル。向こうで変わると、開いているパネルが自動で入れ替わる
//   （--tool-from が無くても、手元の tuner.js・fonts.json が書き換わると、開いているパネルは自動で入れ替わる）
//   design-tuner/data/fonts.json … そのサイト（その人）だけで使うフォントを足す。形式は fonts.json と同じ。更新で消えない
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import crypto from 'node:crypto';
import { exec, spawn } from 'node:child_process';

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url));
const args = parseArgs(process.argv.slice(2));
const ROOT = path.resolve(args.root || path.join(TOOL_DIR, '..'));
const DATA_DIR = path.join(TOOL_DIR, 'data');
const API_ONLY = !!args['api-only'];
const HOST = '127.0.0.1';
let port = Number(args.port || 5178);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf',
};

function parseArgs(list) {
  const out = {};
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    if (list[i + 1] && !list[i + 1].startsWith('--')) out[key] = list[++i];
    else out[key] = true;
  }
  return out;
}

// ---------- 設定 ----------
async function loadConfig() {
  const defaults = {
    tokens: fs.existsSync(path.join(ROOT, 'css')) ? 'css/tokens.css' : 'tokens.css',
    overrides: fs.existsSync(path.join(ROOT, 'css')) ? 'css/tuner.css' : 'tuner.css',
    breakpoint: 768,
    entry: 'index.html',
  };
  try {
    const raw = JSON.parse(await fsp.readFile(path.join(DATA_DIR, 'config.json'), 'utf8'));
    return { ...defaults, ...raw };
  } catch { return defaults; }
}
// パネルのファイル（--tool-from があればそちらを優先し、つながらなければ手元）
const TOOL_FROM = typeof args['tool-from'] === 'string' ? args['tool-from'].replace(/\/+$/, '') : '';
async function toolFile(name) {
  if (TOOL_FROM) {
    try {
      const r = await fetch(`${TOOL_FROM}/${name}`, { signal: AbortSignal.timeout(2500) });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
    } catch {}
  }
  return fsp.readFile(path.join(TOOL_DIR, name));
}
// パネルの版（ファイルの更新時刻）。変わると、開いているパネルが自動で入れ替わる（手元の tuner.js を直接書き換えたときも）
async function toolVersion() {
  const dataVer = await dataFontsVer();
  if (TOOL_FROM) {
    try { const r = await fetch(`${TOOL_FROM}/version`, { signal: AbortSignal.timeout(2500) }); if (r.ok) return (await r.text()).trim() + dataVer; } catch {}
  }
  const st = await Promise.all(['tuner.js', 'fonts.json'].map(f => fsp.stat(path.join(TOOL_DIR, f)).then(s => `${s.mtimeMs}:${s.size}`, () => '-')));
  return 'local:' + st.join('|') + dataVer;
}
// data/fonts.json（そのサイトだけのフォント。更新で消えない）の版。あれば '|data:更新時刻:大きさ'、なければ空
async function dataFontsVer() {
  try { const s = await fsp.stat(path.join(DATA_DIR, 'fonts.json')); return `|data:${s.mtimeMs}:${s.size}`; } catch { return ''; }
}
// フォント一覧：本体の fonts.json に、data/fonts.json（あれば・常に手元から）を合わせる。同じ family は data 側で置き換え（位置は本体のまま）、新しいものは末尾に足す
async function loadFonts() {
  let base = [];
  try { base = JSON.parse((await toolFile('fonts.json')).toString('utf8')); } catch {}
  let extra = [];
  try {
    const raw = await fsp.readFile(path.join(DATA_DIR, 'fonts.json'), 'utf8');
    const j = JSON.parse(raw);
    if (!Array.isArray(j)) throw new Error('配列ではありません');
    extra = j;
  } catch (e) { if (e.code !== 'ENOENT') console.warn(`[design-tuner] data/fonts.json を読めませんでした（本体のフォントだけ使います）: ${e.message}`); }
  if (!extra.length) return base;
  const out = base.slice();
  for (const f of extra) {
    const i = f && f.family ? out.findIndex(x => x && x.family === f.family) : -1;
    if (i >= 0) out[i] = f; else out.push(f);
  }
  return out;
}
async function fileMtimes(...files) {
  const out = [];
  for (const f of files) { try { out.push((await fsp.stat(f)).mtimeMs); } catch { out.push(0); } }
  return out.join(',');
}
// 編集中のページの HTML と、その HTML が読み込む CSS（ROOT の中だけ。tokens・tuner.css はパネル自身が書くので除く）。AI などが直接書き換えたらプレビューを読み直すために、更新時刻を返す
async function pageFileMtimes(page, skip = []) {
  let file;
  try { file = path.join(ROOT, decodeURIComponent(String(page || ''))); } catch { return ''; }
  if (file.endsWith(path.sep) || (!/\.html?$/i.test(file) && fs.existsSync(file) && fs.statSync(file).isDirectory())) file = path.join(file, 'index.html');
  if (!file.startsWith(ROOT) || !/\.html?$/i.test(file)) return '';
  const html = await readText(file);
  if (html == null) return '';
  const files = [file];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    if (!/rel\s*=\s*["']?stylesheet/i.test(m[0])) continue;
    const href = (m[0].match(/href\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (!href || /^(https?:)?\/\//i.test(href) || href.startsWith('data:')) continue;
    let f; try { f = path.join(href.startsWith('/') ? ROOT : path.dirname(file), decodeURIComponent(href.split(/[?#]/)[0])); } catch { continue; }
    if (f.startsWith(ROOT) && !skip.includes(f) && !files.includes(f)) files.push(f);
  }
  return fileMtimes(...files);
}
async function readText(p) { try { return await fsp.readFile(p, 'utf8'); } catch { return null; } }
async function readJson(p, fallback) { try { return JSON.parse(await fsp.readFile(p, 'utf8')); } catch { return fallback; } }
// 書き換える前のファイルを data/backup/ に残す（直近 30 個）
async function backup(file) {
  const text = await readText(file);
  if (text == null) return;
  const dir = path.join(DATA_DIR, 'backup');
  await fsp.mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  await fsp.writeFile(path.join(dir, `${stamp}_${path.basename(file)}`), text, 'utf8');
  const files = (await fsp.readdir(dir)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - 30))) await fsp.unlink(path.join(dir, f)).catch(() => {});
}
// 依頼（requests.json）を読む。古い形（note だけ）はスレッドの形にそろえる
// 見張りが受け取った（ackAt が最後のデザイナーさんの発言より新しい）未対応の依頼
const isAcked = r => r.status === 'open' && r.ackAt && r.ackAt >= ((r.messages || []).filter(m => m.from === 'designer').slice(-1)[0]?.at || r.at);
async function readRequests() {
  const list = await readJson(path.join(DATA_DIR, 'requests.json'), []);
  for (const r of list) {
    if (!Array.isArray(r.messages)) r.messages = r.note ? [{ at: r.at, from: 'ai', text: r.note }] : [];
    if (!r.status) r.status = 'open';
  }
  return list;
}
async function writeJson(p, data) {
  await fsp.mkdir(path.dirname(p), { recursive: true });
  await fsp.writeFile(p, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

// ---------- CSS の簡易パーサ ----------
// コメント・文字列を飛ばしながら、トップレベルの「前置き { 中身 }」を順に取り出す
function skipCommentOrString(css, i) {
  if (css.startsWith('/*', i)) { const e = css.indexOf('*/', i + 2); return e < 0 ? css.length : e + 2; }
  const c = css[i];
  if (c === '"' || c === "'") {
    let j = i + 1;
    while (j < css.length && css[j] !== c) { if (css[j] === '\\') j++; j++; }
    return j + 1;
  }
  return -1;
}
function matchBrace(css, open) {
  let depth = 0;
  for (let i = open; i < css.length;) {
    const s = skipCommentOrString(css, i);
    if (s >= 0) { i = s; continue; }
    if (css[i] === '{') depth++;
    else if (css[i] === '}') { depth--; if (depth === 0) return i; }
    i++;
  }
  return css.length;
}
function topLevelBlocks(css) {
  const blocks = [];
  let segStart = 0;
  for (let i = 0; i < css.length;) {
    const s = skipCommentOrString(css, i);
    if (s >= 0) { i = s; continue; }
    const c = css[i];
    if (c === '{') {
      const close = matchBrace(css, i);
      const prelude = css.slice(segStart, i).replace(/\/\*[\s\S]*?\*\//g, '').trim();
      blocks.push({ prelude, open: i, close, body: css.slice(i + 1, close) });
      i = close + 1; segStart = i; continue;
    }
    if (c === ';') segStart = i + 1;
    i++;
  }
  return blocks;
}

// tokens.css: 最初のトップレベル :root { } の中の --変数 を読む
// 「--x: 値; /* ラベル */」の同じ行のコメント → ラベル、単独行のコメント → グループ見出し
function parseTokens(css) {
  const root = topLevelBlocks(css).find(b => b.prelude === ':root');
  if (!root) return [];
  const re = /\/\*([\s\S]*?)\*\/|(--[\w-]+)\s*:\s*([^;]+?)\s*;/g;
  const tokens = [];
  let group = '', lastDeclEnd = -1, m;
  while ((m = re.exec(root.body))) {
    if (m[1] !== undefined) {
      const text = m[1].replace(/[=\-–—*#]+/g, ' ').trim();
      const between = lastDeclEnd >= 0 ? root.body.slice(lastDeclEnd, m.index) : '\n';
      if (!between.includes('\n') && tokens.length) tokens[tokens.length - 1].label = text;
      else if (text) group = text;
    } else {
      tokens.push({ name: m[2], value: m[3].trim(), label: '', group });
      lastDeclEnd = re.lastIndex;
    }
  }
  return tokens;
}
function updateTokens(css, updates) {
  const names = Object.keys(updates);
  if (!names.length) return css;
  if (css == null) css = '';
  const root = topLevelBlocks(css).find(b => b.prelude === ':root');
  if (!root) {
    const decls = names.map(n => `  ${n}: ${updates[n]};`).join('\n');
    return `:root {\n${decls}\n}\n\n` + css;
  }
  let body = root.body;
  const missing = [];
  for (const n of names) {
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(${esc}\\s*:\\s*)([^;]+?)(\\s*;)`);
    if (re.test(body)) body = body.replace(re, (_, a, _b, c) => a + updates[n] + c);
    else missing.push(n);
  }
  if (missing.length) body = body.replace(/\s*$/, '') + '\n' + missing.map(n => `  ${n}: ${updates[n]};`).join('\n') + '\n';
  return css.slice(0, root.open + 1) + body + css.slice(root.close);
}

// tuner.css（このツールが書き出す形式）を読む → { all:{selector:{prop:value}}, sp:{}, pc:{} }
function parseDecls(body) {
  const out = {};
  // パネルが自動で付けた指定のメモ（/* dt-auto: {"src":…,"props":[…],"note":…} */）
  for (const m of body.matchAll(/\/\*\s*dt-auto:\s*([\s\S]*?)\*\//g)) {
    try { (out.__auto = out.__auto || []).push(JSON.parse(m[1])); } catch {}
  }
  // グループへの調整（/* dt-group: "グループ名" */）
  const gm = body.match(/\/\*\s*dt-group:\s*([\s\S]*?)\*\//);
  if (gm) { try { out.__group = JSON.parse(gm[1]); } catch {} }
  // 移動の記録（/* dt-move: {"vw":1920,"x":-60,"y":40} */）
  const mm = body.match(/\/\*\s*dt-move:\s*([\s\S]*?)\*\//);
  if (mm) { try { out.__move = JSON.parse(mm[1]); } catch {} }
  // Delete キーで消した記録（/* dt-delete: {"at":"…"} */）
  const dm = body.match(/\/\*\s*dt-delete:\s*([\s\S]*?)\*\//);
  if (dm) { try { out.__del = JSON.parse(dm[1]); } catch {} }
  body.replace(/\/\*[\s\S]*?\*\//g, '').split(';').forEach(d => {
    const i = d.indexOf(':');
    if (i < 0) return;
    const prop = d.slice(0, i).trim();
    const value = d.slice(i + 1).replace(/!important/i, '').trim();
    if (prop && value) out[prop] = value;
  });
  return out;
}
function parseOverrides(css) {
  const rules = { all: {}, sp: {}, pc: {} };
  if (!css) return rules;
  const clean = css.replace(/@import\s+(url\([^)]*\)|"[^"]*"|'[^']*')[^;]*;/g, '');
  for (const b of topLevelBlocks(clean)) {
    if (b.prelude.startsWith('@media')) {
      const media = /max-width/.test(b.prelude) ? 'sp' : /min-width/.test(b.prelude) ? 'pc' : null;
      if (!media) continue;
      for (const r of topLevelBlocks(b.body)) rules[media][r.prelude] = { ...(rules[media][r.prelude] || {}), ...parseDecls(r.body) };
    } else if (b.prelude && !b.prelude.startsWith('@')) {
      rules.all[b.prelude] = { ...(rules.all[b.prelude] || {}), ...parseDecls(b.body) };
    }
  }
  return rules;
}
function googleImportUrl(f) { return `https://fonts.googleapis.com/css2?family=${f.google}&display=swap`; }
// サイトの HTML / JS がすでに読み込んでいる Google Fonts（family=Name）は足さない（重複読み込みでページが重くなるため）
async function alreadyLoadedFamilies() {
  const out = new Set();
  const files = [];
  for (const dir of [ROOT, path.join(ROOT, 'js')]) {
    try { for (const f of await fsp.readdir(dir)) if (/\.(html?|js)$/i.test(f)) files.push(path.join(dir, f)); } catch {}
  }
  for (const f of files) {
    const text = await readText(f) || '';
    for (const m of text.matchAll(/fonts\.googleapis\.com\/css2?\?[^"'`\s)]+/g)) {
      for (const fam of m[0].matchAll(/family=([^:&]+)/g)) out.add(decodeURIComponent(fam[1].replace(/\+/g, ' ')));
    }
  }
  return out;
}
function usedGoogleFonts(texts, fonts, skip = new Set()) {
  const all = texts.join('\n');
  return fonts.filter(f => f.google && all.includes(f.family) && !skip.has(f.family));
}
function rulesToCss(rules, bp) {
  const block = (sel, decls, indent) => {
    const props = Object.entries(decls).filter(([p, v]) => !p.startsWith('__') && v !== '' && v != null);
    if (!props.length) return '';
    const notes = (decls.__group ? `${indent}  /* dt-group: ${JSON.stringify(decls.__group).replace(/\*\//g, '* /')} */\n` : '') +
      (decls.__move ? `${indent}  /* dt-move: ${JSON.stringify(decls.__move)} */\n` : '') +
      (decls.__del ? `${indent}  /* dt-delete: ${JSON.stringify(decls.__del)} */\n` : '') +
      (decls.__auto || []).map(a => `${indent}  /* dt-auto: ${JSON.stringify(a).replace(/\*\//g, '* /')} */\n`).join('');
    return `${indent}${sel} {\n${notes}${props.map(([p, v]) => `${indent}  ${p}: ${v} !important;`).join('\n')}\n${indent}}\n`;
  };
  let out = '';
  for (const [sel, d] of Object.entries(rules.all || {})) out += block(sel, d, '') ;
  const media = [['pc', `@media (min-width: ${bp}px)`], ['sp', `@media (max-width: ${bp - 1}px)`]];
  for (const [key, q] of media) {
    const inner = Object.entries(rules[key] || {}).map(([s, d]) => block(s, d, '  ')).join('');
    if (inner.trim()) out += `\n${q} {\n${inner}}\n`;
  }
  return out;
}
function buildOverridesFile(rules, bp, fonts, tokenTexts, skip) {
  const body = rulesToCss(rules, bp);
  const gf = usedGoogleFonts([body, ...tokenTexts], fonts, skip);
  const imports = gf.map(f => `@import url("${googleImportUrl(f)}");`).join('\n');
  return [
    imports,
    '/* design-tuner: このファイルは調整パネルが自動で書き換えます。',
    '   デザイナーさんがブラウザで調整した値です。AI は勝手に消したり戻したりしないでください。',
    '   本体CSSへ統合するときは design-tuner/AI.md の「統合」の手順に従ってください。',
    '   「dt-auto」のコメントは、デザイナーさんの操作を見た目に反映するためにパネルが自動で付けた指定です（note が意図）。 */',
    '',
    body,
  ].filter((l, i) => i > 0 || l).join('\n');
}

// ---------- AI の動かし方（config.json の "autoAI"） ----------
// "monitor"（標準）… 作業中の Claude Code が `node design-tuner/req.mjs watch` を Monitor で見張り、届いたらすぐ処理する。
//                     見張りは data/watch.json に5秒ごとに生存を書くので、パネルに「待機中／未接続」を出せる。
// "claude"        … 依頼が届いたら、このサーバーが Claude Code を裏で起動して処理させる（見張る Claude がいない時用）。
//                     許可するのはファイルの読み書きと、依頼に返事を書くコマンド（req.mjs）だけ。
// "off"           … 自動では動かない（人が「design-tuner の依頼を処理して」と頼む）。
const AI_PROMPT = [
  'design-tuner の依頼を処理して。design-tuner/AI.md の「4. 依頼の処理」に従うこと。',
  '依頼ごとに、作業の前に node design-tuner/req.mjs start <id> で「修正中」にし、終わったら reply <id> "…" --done、確認したいことがあれば --question。',
  'デザイナーさんへの返事は1〜2文の短文で、専門用語・ファイル名・セレクタは出さない。',
  'design-tuner/data/texts.json の反映待ちの文章もあれば反映して status を done にする。最後の報告は1行でよい。',
].join('\n');
const ai = { running: false, again: false, timer: null, lastEnd: null, lastCode: null, error: '' };
// ---------- ツール本体のリポジトリ（「ツール改善」の直し先と、パネルの「GitHub に送る」） ----------
// 場所は config.json の "toolRepo"（既定 ~/design-tuner-src）。AI がここで直してコミットし、人がボタンで push する
async function toolRepoDir() { const c = await loadConfig(); return path.resolve(String(c.toolRepo || path.join(os.homedir(), 'design-tuner-src')).replace(/^~(?=$|[\\/])/, os.homedir())); }
function git(cwd, gitArgs, timeout = 60000) {
  return new Promise(resolve => {
    let out = '', done = false;
    const child = spawn('git', gitArgs, { cwd, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    const finish = code => { if (!done) { done = true; clearTimeout(t); resolve({ code, out: out.trim() }); } };
    const t = setTimeout(() => { child.kill(); out += '\n（時間切れ）'; finish(-1); }, timeout);
    child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
    child.on('error', e => { out += e.message; finish(-1); });
    child.on('close', finish);
  });
}
function gh(cwd, args, timeout = 60000) {
  return new Promise(resolve => {
    let out = '', done = false;
    const finish = code => { if (!done) { done = true; clearTimeout(t); resolve({ code, out: out.trim() }); } };
    let child;
    try { child = spawn('gh', args, { cwd, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1' } }); }
    catch (e) { return resolve({ code: -1, out: e.code === 'ENOENT' ? 'gh（GitHub CLI）が見つかりません' : e.message }); }
    const t = setTimeout(() => { child.kill(); out += '\n（時間切れ）'; finish(-1); }, timeout);
    child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
    child.on('error', e => { out = e.code === 'ENOENT' ? 'gh（GitHub CLI）が見つかりません' : e.message; finish(-1); });
    child.on('close', finish);
  });
}
// "https://github.com/o/n(.git)" / "git@github.com:o/n(.git)" から "o/n"
const repoFromUrl = u => { const m = String(u || '').trim().match(/[:/]([^/:]+\/[^/:]+?)(?:\.git)?\/?$/); return m ? m[1] : ''; };
async function toolRepoState() {
  const dir = await toolRepoDir();
  if (!fs.existsSync(path.join(dir, '.git'))) return { exists: false, dir };
  const branch = (await git(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])).out;
  const dirty = (await git(dir, ['status', '--porcelain'])).out.split('\n').filter(Boolean).length;
  const log = await git(dir, ['log', '@{u}..HEAD', '--format=%s']);
  const commits = log.code === 0 ? log.out.split('\n').filter(Boolean) : [];
  const up = await git(dir, ['remote', 'get-url', 'upstream']);
  const fork = up.code === 0 && !!up.out;
  const origin = await git(dir, ['remote', 'get-url', 'origin']);
  // 追跡先が origin 以外（例：本家 upstream/main から作ったブランチ）のときは「まだ送っていない」扱いにし、push -u origin で自分の GitHub に送る（本家に直接送らない）
  const track = await git(dir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
  const tracksOrigin = track.code === 0 && track.out.startsWith('origin/');
  return { exists: true, dir, branch, dirty, ahead: commits.length, commits: commits.slice(0, 10), upstream: log.code === 0 && tracksOrigin,
    fork, upstreamRepo: fork ? repoFromUrl(up.out) : '', originRepo: origin.code === 0 ? repoFromUrl(origin.out) : '', isDefaultBranch: branch === 'main' || branch === 'master' };
}
let incomingCache = { repo: '', at: 0, data: null };
// 他のサイトから勝手に押されないよう、push はこのパネル（localhost）からだけ受け付ける
const fromLocal = req => { const o = req.headers.origin; return !o || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(o); };

// ---------- パネルの更新（本体リポジトリの最新を、このサイトの design-tuner/ に反映する） ----------
// 「GitHub でマージした直し」を、(1)手元の本体リポジトリ (2)このサイトの design-tuner/ の順に取り込む。data/ には触らない。
// ボタン1つで済ませるためのもので、AI.md「6. 更新」の 1・2・4 と同じことをする（CLAUDE.md の案内ブロックの置き換えと見張りの張り直しは AI が行う）
const SELF_FILE = fileURLToPath(import.meta.url);
const hashBuf = b => crypto.createHash('sha1').update(b).digest('hex');
const STARTED_HASH = hashBuf(fs.readFileSync(SELF_FILE)); // 起動したときの server.mjs（今のファイルと違えば、入れ替えが残っている）
const RESTART_EXIT = 75;                                   // 見張り役の子が「起動し直して」と親に伝える終了コード
const IS_CHILD = process.env.DESIGN_TUNER_CHILD === '1';
const TOOL_REPO_URL = 'https://github.com/chiba-prh/design-tuner.git';
const realPath = p => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
let updating = false;
let updFetch = null; // fetch の結果だけ60秒キャッシュ（siteFiles・serverStale・dirty は毎回計算）
const sameFile = async (a, b) => { try { const [x, y] = await Promise.all([fsp.readFile(a), fsp.readFile(b)]); return x.equals(y); } catch { return false; } };
function runNode(nodeArgs, timeout = 20000) {
  return new Promise(resolve => {
    let out = '', done = false;
    const finish = code => { if (!done) { done = true; clearTimeout(t); resolve({ code, out: out.trim() }); } };
    const child = spawn(process.execPath, nodeArgs, { windowsHide: true });
    const t = setTimeout(() => { child.kill(); finish(-1); }, timeout);
    child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
    child.on('error', e => { out += e.message; finish(-1); });
    child.on('close', finish);
  });
}
// パネルを別の場所から読んでいるとき・パネルが本体リポジトリの中にあるときは、更新ボタンは使えない
function updateSupported(dir) {
  if (TOOL_FROM) return false;
  if (fs.existsSync(dir)) { const r = realPath(dir), t = realPath(TOOL_DIR); if (t === r || t.startsWith(r + path.sep)) return false; }
  return true;
}
// 取り込み元（写しなら本家 upstream、そうでなければ origin）のブランチ
async function updateSourceRef(dir, remote) {
  for (const b of ['main', 'master']) if ((await git(dir, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${b}`])).code === 0) return `${remote}/${b}`;
  return '';
}
async function updateFetchInfo(dir) {
  const up = await git(dir, ['remote', 'get-url', 'upstream']);
  const fork = up.code === 0 && !!up.out;
  const remote = fork ? 'upstream' : 'origin';
  const url = fork ? up.out : (await git(dir, ['remote', 'get-url', 'origin'])).out;
  const base = { fork, remote, sourceRepo: repoFromUrl(url), behind: 0, needsMerge: false, commits: [], ref: '' };
  const fe = await git(dir, ['fetch', remote], 45000);
  if (fe.code !== 0) return { ...base, error: fe.out.slice(-200) || 'GitHub に接続できませんでした' };
  const ref = await updateSourceRef(dir, remote);
  if (!ref) return { ...base, error: `${remote} に main が見つかりません` };
  const cnt = await git(dir, ['rev-list', '--count', '--no-merges', `HEAD..${ref}`]);
  const anc = await git(dir, ['merge-base', '--is-ancestor', ref, 'HEAD']);
  const log = await git(dir, ['log', '--no-merges', '--format=%s', '-10', `HEAD..${ref}`]);
  return { ...base, ref, behind: cnt.code === 0 ? parseInt(cnt.out, 10) || 0 : 0, needsMerge: anc.code === 1, commits: log.code === 0 ? log.out.split('\n').filter(Boolean) : [] };
}
// 本体リポジトリの design-tuner/（data/ 以外）のうち、このサイトのコピーと中身が違う／無いファイル。server.mjs は最後
async function updateSiteFiles(dir) {
  const ls = await git(dir, ['ls-files', '-z', 'design-tuner']);
  const out = [];
  for (const f of ls.out.split('\0').filter(Boolean)) {
    const rel = f.replace(/^design-tuner\//, '');
    if (rel === f || rel.startsWith('data/')) continue;
    const src = path.join(dir, f);
    if (!fs.existsSync(src)) continue;
    if (!(await sameFile(src, path.join(TOOL_DIR, rel)))) out.push(rel);
  }
  return out.sort((a, b) => (a === 'server.mjs') - (b === 'server.mjs') || a.localeCompare(b));
}
const serverIsStale = async () => { try { return hashBuf(await fsp.readFile(SELF_FILE)) !== STARTED_HASH; } catch { return false; } };
async function toolUpdateInfo(refresh) {
  const dir = await toolRepoDir();
  if (!updateSupported(dir)) return { supported: false };
  const serverStale = await serverIsStale();
  if (!fs.existsSync(path.join(dir, '.git'))) return { supported: true, exists: false, serverStale };
  let f = !refresh && updFetch && updFetch.dir === dir && Date.now() - updFetch.at < 60000 ? updFetch.data : null;
  if (!f) { f = await updateFetchInfo(dir); if (!f.error) updFetch = { dir, at: Date.now(), data: f }; }
  const dirty = (await git(dir, ['status', '--porcelain'])).out.split('\n').filter(Boolean).length;
  const info = { supported: true, exists: true, fork: f.fork, sourceRepo: f.sourceRepo, behind: f.behind, needsMerge: f.needsMerge, commits: f.commits,
    siteFiles: await updateSiteFiles(dir), serverStale, dirty };
  if (f.error) info.error = f.error;
  return info;
}
const guideBlock = s => { const m = String(s).match(/^<!-- design-tuner:start -->[\s\S]*?^<!-- design-tuner:end -->/m); return m ? m[0] : ''; };
const readOr = async p => { try { return await fsp.readFile(p, 'utf8'); } catch { return ''; } };
// 戻り値は [HTTP ステータス, 本文]
async function toolUpdateRun() {
  const dir = await toolRepoDir();
  if (!updateSupported(dir)) return [400, { error: 'この起動の仕方では、パネルの更新は使えません' }];
  if (ai.running) return [409, { error: 'AI が作業中です。終わってから押してください' }];
  // 本体リポジトリが無ければ用意する（フォルダだけ既にあるときは触らない）
  if (!fs.existsSync(path.join(dir, '.git'))) {
    if (fs.existsSync(dir)) return [409, { error: `本体を置く場所（${dir}）に、git ではないフォルダが既にあります。触っていません。AI に頼んでください` }];
    await fsp.mkdir(path.dirname(dir), { recursive: true });
    const cl = await git(path.dirname(dir), ['clone', TOOL_REPO_URL, dir], 180000);
    if (cl.code !== 0) return [500, { error: 'GitHub から本体を取得できませんでした: ' + cl.out.slice(-300) }];
    console.log(`[パネルの更新] 本体を用意しました ${dir}`);
  }
  if ((await git(dir, ['status', '--porcelain'])).out.split('\n').filter(Boolean).length) return [409, { error: 'AI がまだ直している途中です（コミットしていない変更があります）' }];
  const branch = (await git(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])).out;
  const f = await updateFetchInfo(dir);
  updFetch = null;
  if (f.error) return [500, { error: 'GitHub の最新を確かめられませんでした: ' + f.error }];
  let merged = 0;
  if (f.fork) {
    if (f.needsMerge) {
      const mg = await git(dir, ['merge', '--no-edit', f.ref], 120000);
      if (mg.code !== 0) {
        await git(dir, ['merge', '--abort']);
        if (/CONFLICT|Automatic merge failed/i.test(mg.out)) return [409, { error: '同じところを本家と自分の両方が直していて、自動では取り込めませんでした。AI に「本家の更新を取り込んで」と頼んでください' }];
        return [500, { error: '本家の更新を取り込めませんでした: ' + mg.out.slice(-300) }];
      }
      merged = f.behind;
    }
  } else if (f.needsMerge) {
    if (branch !== 'main' && branch !== 'master') return [409, { error: `いま本体は ${branch} ブランチです。AI に「main に戻して最新にして」と頼んでください` }];
    const canFF = (await git(dir, ['merge-base', '--is-ancestor', 'HEAD', f.ref])).code === 0; // 手元に未送信の直しが無い
    if (canFF) {
      const mg = await git(dir, ['merge', '--ff-only', f.ref]);
      if (mg.code !== 0) return [500, { error: '最新を取り込めませんでした: ' + mg.out.slice(-300) }];
    } else {
      const rb = await git(dir, ['rebase', '--rebase-merges', f.ref], 120000);
      if (rb.code !== 0) { await git(dir, ['rebase', '--abort']); return [409, { error: '最新を取り込めませんでした（同じところを GitHub 側でも直しています。AI に「GitHub の最新とぶつかった」と伝えてください）: ' + rb.out.slice(-300) }]; }
    }
    merged = f.behind;
  }
  // 配る前に、本体の server.mjs が壊れていないか確かめる
  const srcServer = path.join(dir, 'design-tuner', 'server.mjs');
  if (!fs.existsSync(srcServer)) return [500, { error: '本体に design-tuner/server.mjs がありません。何もコピーしていません' }];
  const chk = await runNode(['--check', srcServer]);
  if (chk.code !== 0) return [500, { error: '本体の server.mjs に誤りがあるため、何もコピーしていません: ' + chk.out.slice(-300) }];
  const files = await updateSiteFiles(dir);
  const guideBefore = guideBlock(await readOr(path.join(TOOL_DIR, 'AI.md')));
  // 上書き前の中身を data/backup/tool_<日時>/ に残してからコピー（途中で失敗したら戻す）
  const d = new Date(), p2 = n => String(n).padStart(2, '0');
  const bdir = path.join(DATA_DIR, 'backup', `tool_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`);
  const done = [];
  try {
    for (const rel of files) {
      const dest = path.join(TOOL_DIR, rel), src = path.join(dir, 'design-tuner', rel);
      const had = fs.existsSync(dest);
      if (had) { await fsp.mkdir(path.dirname(path.join(bdir, rel)), { recursive: true }); await fsp.copyFile(dest, path.join(bdir, rel)); }
      done.push({ rel, had });
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      const tmp = dest + '.upd-tmp';
      await fsp.copyFile(src, tmp);
      try { await fsp.chmod(tmp, (await fsp.stat(src)).mode & 0o777); } catch {}
      await fsp.rename(tmp, dest);
    }
  } catch (e) {
    for (const x of done.reverse()) {
      try {
        const dest = path.join(TOOL_DIR, x.rel);
        if (x.had) { await fsp.copyFile(path.join(bdir, x.rel), dest); } else await fsp.rm(dest, { force: true });
        await fsp.rm(dest + '.upd-tmp', { force: true });
      } catch {}
    }
    return [500, { error: 'パネルのファイルを入れ替えられませんでした（元に戻しました）: ' + String(e.message || e) }];
  }
  const guideChanged = guideBlock(await readOr(path.join(TOOL_DIR, 'AI.md'))) !== guideBefore;
  const restarting = await serverIsStale();
  console.log(`[パネルの更新] ${files.length}ファイルを入れ替え（本家から ${merged}件）${restarting ? '・サーバーを起動し直します' : ''}`);
  return [200, { ok: true, updated: files.length, files, merged, restarting, guideChanged }];
}
function sendUpdateResult(res, r) {
  if (r[0] === 200 && r[1].restarting) res.once('finish', () => setTimeout(restartServer, 300));
  return send(res, r[0], r[1]);
}
// 同じポートで起動し直す。元のプロセスは待受を閉じて、子（実際に配信する）の見張り役として残る
//   （Claude Code のバックグラウンドタスクや端末で、元のプロセスが終わるとタスク終了扱いになるため）。
//   子は、次に起動し直しが必要になったら終了コード 75 で終わるだけ。元のプロセスが同じ引数で立て直す（プロセスが増えない）
function restartServer() {
  clearTimeout(ai.timer);
  if (IS_CHILD) process.exit(RESTART_EXIT);
  const raw = process.argv.slice(2), childArgs = [];
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i];
    if (/^--port=/.test(a) || /^--no-open(=|$)/.test(a)) continue;
    if (a === '--port') { if (raw[i + 1] && !raw[i + 1].startsWith('--')) i++; continue; }
    childArgs.push(a);
  }
  childArgs.push('--no-open', '--port', String(port));
  let child = null, stopping = false;
  const spawnChild = () => {
    child = spawn(process.execPath, [SELF_FILE, ...childArgs], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: { ...process.env, DESIGN_TUNER_CHILD: '1' }, windowsHide: true });
    child.on('exit', code => {
      if (stopping) process.exit(0);
      if (code === RESTART_EXIT) spawnChild(); else process.exit(code == null ? 1 : code);
    });
  };
  const stop = sig => {
    if (stopping) return;
    stopping = true;
    if (!child) process.exit(0);
    try { child.kill(sig); } catch {}
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
  server.close(() => spawnChild());
  if (server.closeAllConnections) server.closeAllConnections();
}
if (IS_CHILD) process.on('disconnect', () => process.exit(0)); // 元のプロセスが強制終了されても残らない

async function aiMode() { const c = await loadConfig(); return ['claude', 'off'].includes(c.autoAI) ? c.autoAI : 'monitor'; }
async function watching() {
  const b = await readJson(path.join(DATA_DIR, 'watch.json'), null);
  return !!(b && Date.now() - b.at < 15000);
}
async function pendingCount() {
  const reqs = (await readRequests()).filter(r => r.status === 'open' || r.status === 'doing').length;
  const txts = (await readJson(path.join(DATA_DIR, 'texts.json'), [])).filter(t => t.status === 'open').length;
  return reqs + txts;
}
function scheduleAI() { clearTimeout(ai.timer); ai.timer = setTimeout(runAI, 2500); }
async function runAI() {
  if ((await aiMode()) !== 'claude') return;
  if (ai.running) { ai.again = true; return; }
  const n = await pendingCount();
  if (!n) return;
  ai.running = true; ai.again = false; ai.error = '';
  await fsp.mkdir(DATA_DIR, { recursive: true });
  const log = fs.createWriteStream(path.join(DATA_DIR, 'ai-runs.log'), { flags: 'a' });
  log.write(`\n===== ${new Date().toISOString()} 開始（対応待ち ${n}件）\n`);
  console.log(`[AI] Claude Code で依頼を処理します（${n}件）`);
  const args = ['-p', '--permission-mode', 'acceptEdits',
    '--allowedTools', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash(node design-tuner/req.mjs:*)'];
  const done = code => {
    if (!ai.running) return;
    clearTimeout(killer);
    log.write(`\n===== 終了（${code}）\n`); log.end();
    console.log(`[AI] 終了（${code}）`);
    ai.running = false; ai.lastEnd = new Date().toISOString(); ai.lastCode = code;
    if (ai.again) scheduleAI();
  };
  let child;
  try {
    child = spawn(process.env.DESIGN_TUNER_CLAUDE || 'claude', args, { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  } catch (e) { ai.error = e.message; done('起動できません'); return; }
  const killer = setTimeout(() => { log.write('\n（15分を超えたので止めました）\n'); child.kill(); }, 15 * 60 * 1000);
  child.on('error', e => { ai.error = `Claude Code を起動できません（${e.message}）`; console.log('[AI] ' + ai.error); done('error'); });
  child.stdout.on('data', d => log.write(d));
  child.stderr.on('data', d => log.write(d));
  child.on('close', code => done(code));
  child.stdin.end(AI_PROMPT);
}

// ---------- HTTP ----------
function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

// 参考画像（依頼に貼り付けた画像）。data/attachments/ に置き、依頼には ROOT からの相対パスで持たせる
const ATT_DIR = path.join(DATA_DIR, 'attachments');
const ATT_REL = path.relative(ROOT, ATT_DIR).split(path.sep).join('/');
const ATT_MAX_BYTES = 10 * 1024 * 1024, ATT_MAX_COUNT = 6;
const ATT_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
let attN = 0;
function cleanImages(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.filter(x => typeof x === 'string' && x.startsWith(ATT_REL + '/') && /^[\w.-]+\.(png|jpe?g|gif|webp)$/i.test(x.slice(ATT_REL.length + 1))).slice(0, ATT_MAX_COUNT);
}
async function readRaw(req, limit) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw Object.assign(new Error('too large'), { code: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}

// ---------- 並べ替え用：HTML ソースの要素の開始・終了の位置を調べる（コメント・script・style を飛ばし、閉じタグの省略は扱わない） ----------
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW_TAGS = new Set(['script', 'style', 'textarea', 'title']);
function parseElements(src) {
  const root = { tag: '#root', children: [], start: 0, end: src.length, closed: true };
  const stack = [root];
  let i = 0;
  const closeRe = /<\/([a-zA-Z][^\s>/]*)\s*>/y;
  const openRe = /<([a-zA-Z][^\s>/]*)/y;
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt < 0) break;
    i = lt;
    if (src.startsWith('<!--', i)) { const e = src.indexOf('-->', i + 4); i = e < 0 ? src.length : e + 3; continue; }
    if (src[i + 1] === '!' || src[i + 1] === '?') { const e = src.indexOf('>', i); i = e < 0 ? src.length : e + 1; continue; }
    if (src[i + 1] === '/') {
      closeRe.lastIndex = i; const m = closeRe.exec(src);
      if (!m) { i++; continue; }
      const name = m[1].toLowerCase();
      let k = stack.length - 1; while (k > 0 && stack[k].tag !== name) k--;
      if (k > 0) { stack[k].end = i + m[0].length; stack[k].closed = true; stack.length = k; }   // 途中で閉じられていない要素（k より上）は closed のまま付けない
      i += m[0].length; continue;
    }
    openRe.lastIndex = i; const m = openRe.exec(src);
    if (!m) { i++; continue; }
    let j = i + m[0].length, q = null;
    for (; j < src.length; j++) { const c = src[j]; if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === '>') break; }
    const tagEnd = j + 1, name = m[1].toLowerCase();
    const node = { tag: name, start: i, end: tagEnd, children: [], closed: false };
    stack[stack.length - 1].children.push(node);
    if (VOID_TAGS.has(name) || src[j - 1] === '/') { node.closed = true; i = tagEnd; continue; }
    if (RAW_TAGS.has(name)) {
      const re = new RegExp('</' + name + '\\s*>', 'i'), rest = src.slice(tagEnd), mm = re.exec(rest);
      node.end = mm ? tagEnd + mm.index + mm[0].length : src.length; node.closed = !!mm; i = node.end; continue;
    }
    stack.push(node); i = tagEnd;
  }
  return root;
}
// body の子から数えた道すじ（要素の番号）で親を探し、子の並びを perm（新しい位置 → 元の番号）の順に入れ替えた HTML を返す。見つからない・つじつまが合わないときは null
function reorderHtml(src, pathIdx, parentTag, tags, perm) {
  const root = parseElements(src);
  const find = (n, tag) => { for (const c of n.children) { if (c.tag === tag) return c; const r = find(c, tag); if (r) return r; } return null; };
  let node = find(root, 'body');
  if (!node) return null;
  for (const idx of pathIdx) { node = node.children[idx]; if (!node) return null; }
  const kids = node.children;
  if (node.tag !== parentTag || !node.closed || kids.length !== tags.length || kids.length !== perm.length) return null;
  if (kids.some((c, i) => c.tag !== tags[i] || !c.closed)) return null;
  if (new Set(perm).size !== perm.length || perm.some(p => !Number.isInteger(p) || p < 0 || p >= kids.length)) return null;
  const from = kids[0].start, to = kids[kids.length - 1].end;
  let out = '';
  for (let i = 0; i < kids.length; i++) {
    const k = kids[perm[i]];
    out += src.slice(k.start, k.end);
    if (i < kids.length - 1) out += src.slice(kids[i].end, kids[i + 1].start);   // 子と子のあいだ（空白・改行）はそのまま
  }
  return src.slice(0, from) + out + src.slice(to);
}

// 要素を HTML から消す：body からの道すじ（子の番号）で見つけ、タグ・兄弟のタグ列・id が合うときだけ。要素が占めていた行（空白だけの行）もいっしょに消す。合わなければ null
function removeHtml(src, items) {
  const root = parseElements(src);
  const find = (n, tag) => { for (const c of n.children) { if (c.tag === tag) return c; const r = find(c, tag); if (r) return r; } return null; };
  const body = find(root, 'body');
  if (!body || !Array.isArray(items) || !items.length || items.length > 200) return { error: 'body/items' };
  const nodes = [];
  for (const it of items) {
    if (!it || !Array.isArray(it.path) || !it.path.length || !Array.isArray(it.parentTags)) return { error: 'item' };
    let node = body, parent = body;
    for (const idx of it.path) { parent = node; node = node.children && node.children[idx]; if (!node) return { error: 'path ' + JSON.stringify(it.path) }; }
    if (node.tag !== String(it.tag || '').toLowerCase() || !node.closed) return { error: 'tag ' + node.tag + ' vs ' + it.tag + ' closed=' + node.closed };
    if (parent.children.length !== it.parentTags.length || parent.children.some((c, i) => c.tag !== String(it.parentTags[i]).toLowerCase())) return { error: 'siblings ' + parent.tag + ' src=' + parent.children.map(c => c.tag).join(',') + ' dom=' + it.parentTags.join(',') };
    if (it.id) { const open = src.slice(node.start, Math.min(node.end, node.start + 2000)).match(/^<[^>]*>/); if (!open || !new RegExp('\\bid\\s*=\\s*["\']' + String(it.id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '["\']').test(open[0])) return { error: 'id' }; }
    nodes.push(node);
  }
  const uniq = [...new Set(nodes)];
  const keep = uniq.filter(n => !uniq.some(o => o !== n && o.start <= n.start && o.end >= n.end));   // 入れ子は外側だけ
  keep.sort((a, b) => b.start - a.start);
  let out = src;
  for (const n of keep) {
    let a = n.start, e = n.end;
    const ls = out.lastIndexOf('\n', a - 1) + 1, nl = out.indexOf('\n', e);
    const lineEnd = nl < 0 ? out.length : nl;
    if (/^[ \t]*$/.test(out.slice(ls, a)) && /^[ \t]*$/.test(out.slice(e, lineEnd))) { a = ls; e = nl < 0 ? out.length : nl + 1; }
    out = out.slice(0, a) + out.slice(e);
  }
  return { out, count: keep.length };
}
const removeUndo = new Map();   // undoToken → { file, after }

async function handleApi(req, res, pathname) {
  const config = await loadConfig();
  const fonts = await loadFonts();
  const tokensPath = path.join(ROOT, config.tokens);
  const overridesPath = path.join(ROOT, config.overrides);

  if (pathname === '/__tuner/tuner.js') {
    return send(res, 200, await toolFile('tuner.js'), MIME['.js']);
  }
  if (pathname === '/__tuner/state' && req.method === 'GET') {
    const tokensCss = await readText(tokensPath);
    const overridesCss = await readText(overridesPath);
    return send(res, 200, {
      config, fonts,
      tokensFound: tokensCss != null, overridesFound: overridesCss != null,
      tokens: tokensCss ? parseTokens(tokensCss) : [],
      rules: parseOverrides(overridesCss),
      requests: await readRequests(),
      ai: { mode: await aiMode() },
      mtimes: await fileMtimes(tokensPath, overridesPath),
      groups: await readJson(path.join(DATA_DIR, 'groups.json'), []),
      texts: await readJson(path.join(DATA_DIR, 'texts.json'), []),
    });
  }
  if (pathname === '/__tuner/save' && req.method === 'POST') {
    const body = await readBody(req);
    if (body.mtimes && !body.force && body.mtimes !== await fileMtimes(tokensPath, overridesPath)) {
      return send(res, 409, { error: 'changed', message: 'AI などがファイルを更新しました' });
    }
    let tokensCss = await readText(tokensPath);
    if (body.tokens && Object.keys(body.tokens).length) {
      await backup(tokensPath);
      tokensCss = updateTokens(tokensCss, body.tokens);
      await fsp.mkdir(path.dirname(tokensPath), { recursive: true });
      await fsp.writeFile(tokensPath, tokensCss, 'utf8');
    }
    const rules = body.rules || { all: {}, sp: {}, pc: {} };
    await fsp.mkdir(path.dirname(overridesPath), { recursive: true });
    await backup(overridesPath);
    await fsp.writeFile(overridesPath, buildOverridesFile(rules, config.breakpoint, fonts, [tokensCss || ''], await alreadyLoadedFamilies()), 'utf8');
    if (Array.isArray(body.changes) && body.changes.length) {
      const logPath = path.join(DATA_DIR, 'changes.json');
      const log = await readJson(logPath, []);
      const at = new Date().toISOString();
      for (const c of body.changes) log.push({ at, author: body.author || '', page: body.page || '', ...c });
      await writeJson(logPath, log);
    }
    console.log(`[保存] ${body.author || '（名前なし）'}さん: ${body.changes?.length || 0} 件の変更`);
    return send(res, 200, { ok: true, mtimes: await fileMtimes(tokensPath, overridesPath) });
  }
  // 文章の書き換え：元の HTML の中に元の文章（innerHTML）が1か所だけあれば直接書き換える。無ければ texts.json に記録（AI が反映）
  // 画像のドラッグ＆ドロップ：ファイルを作業フォルダに保存（同じ名前があれば -2, -3 …）
  if (pathname === '/__tuner/upload' && req.method === 'POST') {
    const q = new URL(req.url, 'http://x').searchParams;
    const name = path.basename(String(q.get('name') || 'image')).replace(/[\\/:*?"'<>|#%\s]+/g, '-');
    const ext = path.extname(name).toLowerCase();
    if (!['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg'].includes(ext)) return send(res, 400, { error: '画像ファイル（png・jpg・gif・webp・avif・svg）だけ置けます' });
    let dir;
    try { dir = path.join(ROOT, decodeURIComponent(String(q.get('dir') || '/images/'))); } catch { return send(res, 400, { error: 'bad dir' }); }
    const inside = (d, base) => d === base || d.startsWith(base + path.sep);
    if (!inside(dir, ROOT) || inside(dir, TOOL_DIR)) return send(res, 400, { error: 'bad dir' });
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 30 * 1024 * 1024) return send(res, 413, { error: '画像が大きすぎます（30MB まで）' }); chunks.push(c); }
    await fsp.mkdir(dir, { recursive: true });
    const base = path.basename(name, ext);
    let file, i = 1;
    do { file = path.join(dir, (i === 1 ? base : `${base}-${i}`) + ext); i++; } while (fs.existsSync(file));
    await fsp.writeFile(file, Buffer.concat(chunks));
    const rel = path.relative(ROOT, file).split(path.sep);
    console.log(`[画像] ${rel.join('/')} を保存`);
    return send(res, 200, { url: '/' + rel.map(encodeURIComponent).join('/'), name: path.basename(file) });
  }
  // 画像の差し替え：HTML の中に src="元の値" が1か所だけなら、そこを直接書き換える（無理なときは applied:false → パネルが AI への指示にする）
  if (pathname === '/__tuner/imgsrc' && req.method === 'POST') {
    const b = await readBody(req);
    const page = String(b.page || '/index.html');
    let file;
    try { file = path.join(ROOT, decodeURIComponent(page)); } catch { return send(res, 400, { error: 'bad page' }); }
    if (!file.startsWith(ROOT) || !/\.html?$/i.test(file)) return send(res, 400, { error: 'bad page' });
    const oldSrc = String(b.oldSrc || ''), newSrc = String(b.newSrc || '');
    if (!oldSrc || !newSrc || /["'<>]/.test(newSrc) || !b.simple) return send(res, 200, { applied: false });
    const html = await readText(file);
    if (html == null) return send(res, 200, { applied: false });
    const pats = [`src="${oldSrc}"`, `src='${oldSrc}'`];
    const hits = pats.reduce((n, p) => n + html.split(p).length - 1, 0);
    if (hits !== 1) return send(res, 200, { applied: false });
    const p = pats.find(x => html.includes(x));
    await backup(file);
    await fsp.writeFile(file, html.replace(p, () => p.replace(oldSrc, newSrc)), 'utf8');
    const logPath = path.join(DATA_DIR, 'changes.json');
    const list = await readJson(logPath, []);
    list.push({ at: new Date().toISOString(), author: b.author || '', page, type: 'image', target: b.selector || '', from: oldSrc, to: newSrc, applied: true });
    await writeJson(logPath, list);
    console.log(`[画像] ${b.author || ''}さん: ${oldSrc} → ${newSrc}（${page}）`);
    return send(res, 200, { applied: true });
  }
  // 並べ替え（ブロックの並び）：HTML の子要素の順番を入れ替える。見つけられないとき・つじつまが合わないときは applied:false → パネルが AI への指示にする
  if (pathname === '/__tuner/reorder' && req.method === 'POST') {
    const b = await readBody(req);
    const page = String(b.page || '/index.html');
    let file;
    try { file = path.join(ROOT, decodeURIComponent(page)); } catch { return send(res, 400, { error: 'bad page' }); }
    if (!file.startsWith(ROOT) || !/\.html?$/i.test(file)) return send(res, 400, { error: 'bad page' });
    if (!Array.isArray(b.parentPath) || !Array.isArray(b.tags) || !Array.isArray(b.perm)) return send(res, 200, { applied: false });
    const html = await readText(file);
    if (html == null) return send(res, 200, { applied: false });
    const out = reorderHtml(html, b.parentPath, String(b.parentTag || '').toLowerCase(), b.tags.map(x => String(x).toLowerCase()), b.perm);
    if (out == null) return send(res, 200, { applied: false });
    if (out !== html) {
      await backup(file);
      await fsp.writeFile(file, out, 'utf8');
      const logPath = path.join(DATA_DIR, 'changes.json');
      const list = await readJson(logPath, []);
      list.push({ at: new Date().toISOString(), author: b.author || '', page, type: 'order', target: b.selector || '', from: b.perm.map((_, i) => i).join(','), to: b.perm.join(','), applied: true });
      await writeJson(logPath, list);
      console.log(`[並べ替え] ${b.author || ''}さん: ${b.selector || ''} の子の順番を入れ替え（${page}）`);
    }
    return send(res, 200, { applied: true });
  }
  // 要素を HTML から消す（Delete）。見つけられない・つじつまが合わないときは何も変えず applied:false → パネルが display:none で保存する
  if (pathname === '/__tuner/remove' && req.method === 'POST') {
    const b = await readBody(req);
    const page = String(b.page || '/index.html');
    let file;
    try { file = path.join(ROOT, decodeURIComponent(page)); } catch { return send(res, 400, { error: 'bad page' }); }
    if (!file.startsWith(ROOT) || !/\.html?$/i.test(file)) return send(res, 400, { error: 'bad page' });
    const html = await readText(file);
    if (html == null) return send(res, 200, { applied: false, reason: 'ファイルを読めません' });
    const r = removeHtml(html, b.items);
    if (!r || r.error) { if (r) console.log('[削除] 特定できず: ' + r.error); return send(res, 200, { applied: false, reason: 'HTML の中でこの要素を特定できませんでした' }); }
    const dir = path.join(DATA_DIR, 'backup');
    await fsp.mkdir(dir, { recursive: true });
    const token = `${new Date().toISOString().replace(/[:.]/g, '-')}_remove_${path.basename(file)}`;
    await fsp.writeFile(path.join(dir, token), html, 'utf8');
    await backup(file);
    await fsp.writeFile(file, r.out, 'utf8');
    removeUndo.set(token, { file, after: r.out });
    const logPath = path.join(DATA_DIR, 'changes.json');
    const list = await readJson(logPath, []);
    list.push({ at: new Date().toISOString(), author: b.author || '', page, type: 'remove', target: b.label || '', from: String(r.count), to: '', applied: true });
    await writeJson(logPath, list);
    console.log(`[削除] ${b.author || ''}さん: ${b.label || ''} を HTML から削除（${r.count}個・${page}）`);
    return send(res, 200, { applied: true, undoToken: token, count: r.count });
  }
  // 削除を元に戻す：バックアップからファイルを戻す（削除したあとに HTML が変わっていたら戻さない）
  if (pathname === '/__tuner/restore' && req.method === 'POST') {
    const b = await readBody(req);
    const token = String(b.undoToken || '');
    if (!/^[\w.-]+_remove_[\w.-]+$/.test(token)) return send(res, 400, { error: 'bad token' });
    const info = removeUndo.get(token);
    if (!info) return send(res, 200, { applied: false, reason: 'サーバーを起動し直したため、この削除は ⌘Z では戻せません（data/backup に控えがあります）' });
    const prev = await readText(path.join(DATA_DIR, 'backup', token));
    if (prev == null) return send(res, 200, { applied: false, reason: 'バックアップが見つかりません' });
    const file = info ? info.file : path.join(ROOT, decodeURIComponent(String(b.page || '/index.html')));
    if (!file.startsWith(ROOT) || !/\.html?$/i.test(file)) return send(res, 400, { error: 'bad page' });
    const cur = await readText(file);
    if (info && cur !== info.after) return send(res, 200, { applied: false, reason: '削除のあとに HTML が変わっているため、戻せません' });
    await backup(file);
    await fsp.writeFile(file, prev, 'utf8');
    removeUndo.delete(token);
    console.log(`[削除を取り消し] ${file.replace(ROOT, '')} をバックアップから戻しました`);
    return send(res, 200, { applied: true });
  }
  if (pathname === '/__tuner/text' && req.method === 'POST') {
    const b = await readBody(req);
    const page = String(b.page || '/index.html');
    let file;
    try { file = path.join(ROOT, decodeURIComponent(page)); } catch { return send(res, 400, { error: 'bad page' }); }
    if (!file.startsWith(ROOT) || !/\.html?$/i.test(file)) return send(res, 400, { error: 'bad page' });
    const at = new Date().toISOString();
    const log = async applied => {
      const logPath = path.join(DATA_DIR, 'changes.json');
      const list = await readJson(logPath, []);
      list.push({ at, author: b.author || '', page, type: 'text', target: b.selector || '', from: b.oldText || '', to: b.newText || '', applied });
      await writeJson(logPath, list);
    };
    const html = await readText(file);
    if (html != null && b.oldHTML && b.oldHTML !== b.newHTML && html.split(b.oldHTML).length - 1 === 1) {
      await backup(file);
      await fsp.writeFile(file, html.replace(b.oldHTML, () => b.newHTML), 'utf8');
      await log(true);
      console.log(`[文章] ${b.author || ''}さん: HTML を書き換え（${page}）`);
      return send(res, 200, { applied: true });
    }
    const tp = path.join(DATA_DIR, 'texts.json');
    const list = await readJson(tp, []);
    const item = { id: Date.now().toString(36), at, status: 'open', author: b.author || '', page, selector: b.selector || '',
      oldText: b.oldText || '', newText: b.newText || '', oldHTML: b.oldHTML || '', newHTML: b.newHTML || '' };
    list.push(item);
    await writeJson(tp, list);
    await log(false);
    console.log(`[文章] ${b.author || ''}さん: AI の反映待ちとして記録（${page}）`);
    scheduleAI();
    return send(res, 200, { applied: false, item });
  }
  if (pathname === '/__tuner/groups' && req.method === 'POST') {
    const body = await readBody(req);
    if (!Array.isArray(body.groups)) return send(res, 400, { error: 'groups must be an array' });
    await writeJson(path.join(DATA_DIR, 'groups.json'), body.groups);
    return send(res, 200, { ok: true });
  }
  if (pathname === '/__tuner/ai' && req.method === 'GET') {
    const reqs = await readRequests();
    return send(res, 200, { mode: await aiMode(), watching: await watching(), working: ai.running || reqs.some(r => r.status === 'doing' || isAcked(r)),
      running: ai.running, lastEnd: ai.lastEnd, lastCode: ai.lastCode, error: ai.error,
      mtimes: await fileMtimes(tokensPath, overridesPath), pageMtimes: await pageFileMtimes(new URL(req.url, 'http://x').searchParams.get('page'), [tokensPath, overridesPath]), toolVer: await toolVersion() });
  }
  if (pathname === '/__tuner/tool-repo' && req.method === 'GET') {
    return send(res, 200, await toolRepoState());
  }
  if (pathname === '/__tuner/tool-push' && req.method === 'POST') {
    if (!fromLocal(req)) return send(res, 403, { error: 'forbidden' });
    const st = await toolRepoState();
    if (!st.exists) return send(res, 400, { error: 'ツール本体のリポジトリがまだありません（AI が最初のツール改善のときに用意します）' });
    if (st.dirty) return send(res, 409, { error: 'AI がまだ直している途中です（コミットしていない変更があります）' });
    if (st.upstream && !st.ahead) return send(res, 200, { ok: true, pushed: 0, message: '送るものはありません' });
    // 追跡先の無い新しいブランチでは pull できないので飛ばす
    // GitHub 側に手元に無い変更があるときだけ取り込む。そのときも、本家から取り込んだ記録（マージ）は並べ直さずに残す（--rebase=merges）
    if (st.upstream) {
      const fetched = await git(st.dir, ['fetch']);
      if (fetched.code !== 0) return send(res, 500, { error: 'GitHub の最新を確かめられませんでした: ' + fetched.out.slice(-300) });
      const behind = await git(st.dir, ['merge-base', '--is-ancestor', '@{u}', 'HEAD']);
      if (behind.code !== 0) {
        const pull = await git(st.dir, ['pull', '--rebase=merges']);
        if (pull.code !== 0) { await git(st.dir, ['rebase', '--abort']); return send(res, 500, { error: '最新を取り込めませんでした（同じところを GitHub 側でも直しています。AI に「GitHub の最新とぶつかった」と伝えてください）: ' + pull.out.slice(-300) }); }
      }
    }
    const push = await git(st.dir, st.upstream ? ['push'] : ['push', '-u', 'origin', st.branch]);
    if (push.code !== 0) return send(res, 500, { error: 'GitHub に送れませんでした: ' + push.out.slice(-300) });
    console.log(`[ツール改善] GitHub に送りました（${st.ahead || '?'}件）`);
    return send(res, 200, { ok: true, pushed: st.ahead, commits: st.commits });
  }
  // 本家を直接使っているとき：本家に届いている取り込み依頼の一覧（読むだけ。gh は遅いので 60 秒キャッシュ）
  if (pathname === '/__tuner/tool-prs-incoming' && req.method === 'GET') {
    const st = await toolRepoState();
    if (!st.exists || st.fork) return send(res, 200, { incoming: false });
    const repo = st.originRepo;
    if (!repo) return send(res, 200, { incoming: false });
    const refresh = new URL(req.url, 'http://x').searchParams.get('refresh') === '1';
    const c = incomingCache;
    if (!refresh && c.repo === repo && Date.now() - c.at < 60000) return send(res, 200, c.data);
    const r = await gh(st.dir, ['pr', 'list', '--repo', repo, '--state', 'open', '--limit', '20', '--json', 'number,title,url,createdAt,author,headRepositoryOwner,headRefName,isDraft,headRefOid,mergeable'], 30000);
    let data;
    let list = null;
    if (r.code === 0) { try { list = JSON.parse(r.out); } catch {} }
    if (!list) data = { incoming: true, repo, prs: [], ghError: r.out.slice(-200) || '一覧を読み取れませんでした' };
    else data = { incoming: true, repo, prs: list.map(p => ({ number: p.number, title: p.title, url: p.url, createdAt: p.createdAt, author: (p.author && p.author.login) || '', from: (p.headRepositoryOwner && p.headRepositoryOwner.login) || '', branch: p.headRefName, draft: !!p.isDraft, headSha: p.headRefOid || '', mergeable: p.mergeable || '' })) };
    incomingCache = { repo, at: Date.now(), data };
    return send(res, 200, data);
  }
  if (pathname === '/__tuner/tool-update' && req.method === 'GET') {
    return send(res, 200, await toolUpdateInfo(new URL(req.url, 'http://x').searchParams.get('refresh') === '1'));
  }
  if (pathname === '/__tuner/tool-update' && req.method === 'POST') {
    if (!fromLocal(req)) return send(res, 403, { error: 'forbidden' });
    if (updating) return send(res, 409, { error: 'いま更新しています。終わるまでお待ちください' });
    updating = true;
    let r;
    try { r = await toolUpdateRun(); }
    catch (e) { r = [500, { error: String(e.message || e) }]; }
    finally { updating = false; updFetch = null; }
    return sendUpdateResult(res, r);
  }
  // 届いた取り込み依頼を本家にマージして、続けてこのサイトのパネルにも反映する（本家を直接使っているパネルだけ）
  if (pathname === '/__tuner/tool-pr-merge' && req.method === 'POST') {
    if (!fromLocal(req)) return send(res, 403, { error: 'forbidden' });
    let body;
    try { body = await readBody(req); } catch { return send(res, 400, { error: '依頼の形が正しくありません' }); }
    const number = Number(body.number), headSha = String(body.headSha || '');
    if (!Number.isInteger(number) || number <= 0 || !/^[0-9a-f]{40}$/i.test(headSha)) return send(res, 400, { error: '依頼の番号か中身の印が正しくありません。「確認し直す」を押してからやり直してください' });
    if (!updateSupported(await toolRepoDir())) return send(res, 400, { error: 'この起動の仕方では、取り込みは使えません' });
    const st = await toolRepoState();
    if (!st.exists) return send(res, 400, { error: '本体がまだこの PC にありません。先に「パネルに反映する」を押してください' });
    if (st.fork) return send(res, 400, { error: '写し（フォーク）からは取り込めません。取り込みは本家の持ち主が GitHub で行います' });
    if (!st.originRepo) return send(res, 400, { error: '本体の GitHub の場所が分かりません' });
    if (updating) return send(res, 409, { error: 'いま更新しています。終わるまでお待ちください' });
    updating = true;
    let r;
    try {
      // マージする前に断る（マージだけ済んで反映に失敗する状態を減らす）
      if (ai.running) return send(res, 409, { error: 'AI が作業中です。終わってから押してください' });
      if (st.dirty) return send(res, 409, { error: 'AI がまだ直している途中です（コミットしていない変更があります）' });
      if (!st.isDefaultBranch) return send(res, 409, { error: `いま本体は ${st.branch} ブランチです。AI に「main に戻して」と頼んでください` });
      const mg = await gh(st.dir, ['pr', 'merge', String(number), '--repo', st.originRepo, '--merge', '--match-head-commit', headSha.toLowerCase()], 90000);
      incomingCache = { repo: '', at: 0, data: null };
      if (mg.code !== 0) {
        const o = mg.out;
        const msg = /head branch was modified|match-head-commit|head commit|Head branch/i.test(o) ? '一覧を見たあとに中身が変わりました。もう一度「中身を見る」で確かめてください'
          : /not have permission|permission|Resource not accessible|must have (admin|write)|not authorized|HTTP 403/i.test(o) ? 'この GitHub アカウントには本家に取り込む権限がありません（持ち主に頼んでください）'
          : /conflict|not mergeable|cannot be cleanly/i.test(o) ? 'ほかの直しとぶつかっていて取り込めません。AI に相談してください'
          : '取り込めませんでした: ' + o.slice(-300);
        return send(res, 409, { error: msg });
      }
      console.log(`[パネルの更新] 取り込み依頼 #${number} を本家にマージしました`);
      try { r = await toolUpdateRun(); } catch (e) { r = [500, { error: String(e.message || e) }]; }
    } finally { updating = false; updFetch = null; }
    if (r[0] !== 200) return send(res, 200, { ok: false, merged: true, error: r[1].error });
    return sendUpdateResult(res, [200, { ...r[1], merged: true, mergedCount: r[1].merged }]);
  }
  if (pathname === '/__tuner/tool-pr' && req.method === 'GET') {
    const st = await toolRepoState();
    if (!st.exists || !st.fork) return send(res, 200, { fork: false });
    const r = await gh(st.dir, ['pr', 'list', '--repo', st.upstreamRepo, '--head', st.branch, '--state', 'all', '--json', 'number,url,state,title', '--limit', '1'], 30000);
    if (r.code !== 0) return send(res, 200, { fork: true, pr: null, ghError: r.out.slice(-300) });
    let list = [];
    try { list = JSON.parse(r.out); } catch { return send(res, 200, { fork: true, pr: null, ghError: r.out.slice(-300) }); }
    const p = list[0];
    return send(res, 200, { fork: true, pr: p ? { number: p.number, url: p.url, state: p.state, title: p.title } : null });
  }
  if (pathname === '/__tuner/tool-pr' && req.method === 'POST') {
    if (!fromLocal(req)) return send(res, 403, { error: 'forbidden' });
    const st = await toolRepoState();
    if (!st.exists || !st.fork) return send(res, 400, { error: '写し（フォーク）ではないので、取り込み依頼は出せません。本家を直接直している場合は『GitHub に送る』だけで全員に届きます' });
    if (st.dirty) return send(res, 409, { error: 'AI がまだ直している途中です（コミットしていない変更があります）' });
    if (st.isDefaultBranch) return send(res, 400, { error: '本家への依頼は作業用のブランチから出します。AI に『本家への依頼用のブランチを作って』と頼んでください' });
    const fetched = await git(st.dir, ['fetch', 'upstream']);
    if (fetched.code !== 0) return send(res, 500, { error: '本家の最新を取得できませんでした: ' + fetched.out.slice(-300) });
    const same = await git(st.dir, ['diff', '--quiet', 'upstream/main...HEAD']);
    if (same.code === 0) return send(res, 400, { error: '本家と違う直しがありません' });
    const push = await git(st.dir, st.upstream ? ['push'] : ['push', '-u', 'origin', st.branch]);
    if (push.code !== 0) return send(res, 500, { error: 'GitHub に送れませんでした: ' + push.out.slice(-300) });
    const ex = await gh(st.dir, ['pr', 'list', '--repo', st.upstreamRepo, '--head', st.branch, '--state', 'open', '--json', 'number,url', '--limit', '1'], 30000);
    if (ex.code === 0) {
      try { const p = JSON.parse(ex.out)[0]; if (p) return send(res, 200, { ok: true, url: p.url, number: p.number, updated: true }); } catch {}
    }
    const subj = (await git(st.dir, ['log', 'upstream/main..HEAD', '--format=%s', '--reverse'])).out.split('\n').filter(Boolean);
    const title = subj[0] || st.branch;
    const body = `写し ${st.originRepo} の ${st.branch} からの取り込み依頼です。\n\n直したこと：\n${subj.map(x => '- ' + x).join('\n')}\n\n（design-tuner のパネルの『本家に取り込み依頼を出す』ボタンから作成）`;
    const owner = (st.originRepo.split('/')[0]) || '';
    const r = await gh(st.dir, ['pr', 'create', '--repo', st.upstreamRepo, '--base', 'main', '--head', `${owner}:${st.branch}`, '--title', title, '--body', body], 60000);
    if (r.code !== 0) return send(res, 500, { error: '取り込み依頼を出せませんでした: ' + r.out.slice(-300) });
    const url = (r.out.split('\n').filter(Boolean).pop() || '').trim();
    const num = (url.match(/\/pull\/(\d+)/) || [])[1];
    console.log(`[ツール改善] 本家に取り込み依頼を出しました ${url}`);
    return send(res, 200, { ok: true, url, number: num ? Number(num) : null });
  }
  if (pathname === '/__tuner/attach' && req.method === 'POST') {
    const q = new URL(req.url, 'http://x').searchParams;
    const fromName = path.extname(String(q.get('name') || '')).slice(1).toLowerCase().replace('jpeg', 'jpg');
    const fromType = ATT_TYPES[String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()];
    const ext = ['png', 'jpg', 'gif', 'webp'].includes(fromName) ? fromName : fromType;
    if (!ext) return send(res, 400, { error: '画像は png・jpg・gif・webp だけ添付できます' });
    let buf;
    try { buf = await readRaw(req, ATT_MAX_BYTES); } catch (e) { return send(res, e.code === 413 ? 413 : 400, { error: e.code === 413 ? '画像は 1枚 10MB までです' : String(e.message) }); }
    if (!buf.length) return send(res, 400, { error: '画像が空です' });
    await fsp.mkdir(ATT_DIR, { recursive: true });
    const name = `${Date.now().toString(36)}-${++attN}.${ext}`;
    await fsp.writeFile(path.join(ATT_DIR, name), buf);
    return send(res, 200, { ok: true, path: `${ATT_REL}/${name}` });
  }
  if (pathname === '/__tuner/requests' && req.method === 'GET') {
    return send(res, 200, await readRequests());
  }
  // スレッドの続き（デザイナーさんから）。完了・確認待ちの依頼に書いたら「未対応」に戻す
  if (pathname === '/__tuner/message' && req.method === 'POST') {
    const body = await readBody(req);
    const text = String(body.text || '').trim();
    if (!text) return send(res, 400, { error: 'text is empty' });
    const list = await readRequests();
    const item = list.find(r => r.id === body.id);
    if (!item) return send(res, 404, { error: 'request not found' });
    const at = new Date().toISOString();
    item.messages.push({ at, from: 'designer', name: body.author || '', text, ...(Array.isArray(body.refs) && body.refs.length ? { refs: body.refs.slice(0, 20) } : {}), ...(cleanImages(body.images).length ? { images: cleanImages(body.images) } : {}) });
    if (item.status === 'done' || item.status === 'question') item.status = 'open';
    item.updatedAt = at;
    await writeJson(path.join(DATA_DIR, 'requests.json'), list);
    console.log(`[AIへの依頼・続き] ${body.author || ''}さん: ${text}`);
    scheduleAI();
    return send(res, 200, { ok: true, item });
  }
  if (pathname === '/__tuner/request' && req.method === 'POST') {
    const body = await readBody(req);
    if (!body.text || !String(body.text).trim()) return send(res, 400, { error: 'text is empty' });
    const p = path.join(DATA_DIR, 'requests.json');
    const list = await readRequests();
    const item = {
      id: Date.now().toString(36), at: new Date().toISOString(), status: 'open', messages: [],
      author: body.author || '', page: body.page || '', selector: body.selector || '',
      media: body.media || 'all', text: String(body.text).trim(), element: body.element || '', group: body.group || '', kind: body.kind || '', refs: Array.isArray(body.refs) ? body.refs.slice(0, 20) : [],
      ...(cleanImages(body.images).length ? { images: cleanImages(body.images) } : {}),
    };
    list.push(item);
    await writeJson(p, list);
    console.log(`[AIへの依頼] ${item.author}さん: ${item.text}`);
    scheduleAI();
    return send(res, 200, { ok: true, item });
  }
  return send(res, 404, { error: 'not found' });
}

async function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return send(res, 400, 'bad path', 'text/plain'); }
  let file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT)) return send(res, 403, 'forbidden', 'text/plain');
  try {
    const st = await fsp.stat(file);
    if (st.isDirectory()) file = path.join(file, 'index.html');
  } catch {}
  let buf;
  try { buf = await fsp.readFile(file); } catch { return send(res, 404, 'Not found: ' + rel, 'text/plain; charset=utf-8'); }
  const ext = path.extname(file).toLowerCase();
  if (ext === '.html' || ext === '.htm') {
    let html = buf.toString('utf8');
    const tag = '<script src="/__tuner/tuner.js" defer></script>';
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, tag + '\n</body>') : html + tag;
    return send(res, 200, html, MIME['.html']);
  }
  return send(res, 200, buf, MIME[ext] || 'application/octet-stream');
}

const server = http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://x');
    if (req.method === 'OPTIONS') return send(res, 204, '');
    if (pathname.startsWith('/__tuner/')) return await handleApi(req, res, pathname);
    if (API_ONLY) return send(res, 404, 'api-only mode', 'text/plain');
    return await serveStatic(req, res, pathname);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: String(e.message || e) });
  }
});

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd);
}

server.on('error', e => {
  if (e.code === 'EADDRINUSE' && !args.port) { port++; server.listen(port, HOST); }
  else { console.error(e); process.exit(1); }
});
server.on('listening', async () => {
  const config = await loadConfig();
  const url = `http://localhost:${port}/${API_ONLY ? '' : config.entry}`;
  console.log('');
  console.log('  design-tuner 起動しました');
  console.log(`  作業フォルダ : ${ROOT}`);
  if (API_ONLY) {
    console.log(`  API専用モード: 開発中のページに次の1行を入れてください`);
    console.log(`    <script src="http://localhost:${port}/__tuner/tuner.js" defer></script>`);
  } else {
    console.log(`  プレビュー   : ${url}`);
  }
  console.log(`  トークン     : ${config.tokens}`);
  console.log(`  個別調整     : ${config.overrides}`);
  console.log('  終了するには Ctrl+C');
  console.log('');
  if (!API_ONLY && !args['no-open']) openBrowser(url);
});
server.listen(port, HOST);
