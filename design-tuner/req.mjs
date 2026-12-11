#!/usr/bin/env node
// design-tuner の「AIへの依頼」を AI（Claude Code / Codex）が読み書きするための小さなコマンド
//   node design-tuner/req.mjs list                       … 未対応・修正中・確認待ちの依頼（最後の発言つき）
//   node design-tuner/req.mjs show <id>                  … 1件のやりとり全部
//   node design-tuner/req.mjs start <id>                 … 「修正中」にする（作業を始めるとき）
//   node design-tuner/req.mjs reply <id> "短い返事" [--done | --question | --doing]
//        --done：完了にする  --question：確認待ち（デザイナーさんに質問）  --doing：修正中のまま
//   node design-tuner/req.mjs watch                      … 見張り（常駐）。対応が必要な依頼が届くたびに1行出す。
//        Claude Code の Monitor で動かすと、デザイナーさんがパネルから送った瞬間に通知が来る。
// 返事は1〜2文で短く。専門用語は避ける（デザイナーさんが読む）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'requests.json');
const STATUS = { open: '未対応', doing: '修正中', question: '確認待ち', done: '完了' };

function load() {
  let list = [];
  try { list = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
  for (const r of list) {
    if (!Array.isArray(r.messages)) r.messages = r.note ? [{ at: r.at, from: 'ai', text: r.note }] : [];
    if (!r.status) r.status = 'open';
  }
  return list;
}
function save(list) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(list, null, 2) + '\n', 'utf8');
}
function find(list, id) {
  const r = list.find(x => x.id === id);
  if (!r) { console.error(`依頼が見つかりません: ${id}`); process.exit(1); }
  return r;
}
const who = m => (m.from === 'ai' ? 'AI' : `${m.name || ''}さん`);
function print(r, all) {
  console.log(`■ ${r.id}  [${STATUS[r.status] || r.status}]${r.kind === 'tool' ? '  【ツール改善：design-tuner 本体への要望。AI.md の「4-2. ツール改善」の手順で】' : ''}  ${r.page || ''}  ${r.group ? 'グループ「' + r.group + '」' : (r.element || '')}`);
  if (r.selector) console.log(`  対象セレクタ: ${r.selector}${r.media && r.media !== 'all' ? `（${r.media} だけ）` : ''}`);
  console.log(`  依頼（${r.author || ''}さん）: ${r.text}`);
  const refLines = refs => (refs || []).forEach(x => console.log(`    ${x.mark} ${x.element} → ${x.selector}${x.now ? `（今：幅 ${x.now.width}・高さ ${x.now.height}・文字 ${x.now.fontSize}、画面幅 ${x.now.viewport}）` : ''}`));
  const imgLines = m => (m.images || []).forEach(x => console.log(`    参考画像: ${path.join(path.dirname(FILE), 'attachments', path.basename(x))}`));
  refLines(r.refs); imgLines(r);
  const msgs = all ? r.messages : r.messages.slice(-1);
  for (const m of msgs) { console.log(`  ${who(m)}: ${m.text}`); refLines(m.refs); imgLines(m); }
  if (!all && r.messages.length > 1) console.log(`  （やりとり ${r.messages.length}件。全部見るには show ${r.id}）`);
}

const [cmd, id, ...rest] = process.argv.slice(2);
const list = load();
const now = new Date().toISOString();

// ---------- 見張り ----------
// 「対応が必要」＝ 未対応の依頼、デザイナーさんが続きを書いた依頼、HTML に自動で入らなかった文章の書き換え
const DATA = path.dirname(FILE);
const TEXTS = path.join(DATA, 'texts.json');
const BEAT = path.join(DATA, 'watch.json');
function snapshot() {
  const reqs = load();
  let texts = [];
  try { texts = JSON.parse(fs.readFileSync(TEXTS, 'utf8')); } catch {}
  const items = new Map();
  for (const r of reqs) {
    const last = r.messages[r.messages.length - 1];
    const needs = r.status === 'open' || (last && last.from === 'designer' && r.status !== 'doing');
    if (needs) items.set('r:' + r.id + ':' + r.messages.length, `${r.kind === 'tool' ? 'ツール改善' : '依頼'} ${r.id}「${(last && last.from === 'designer' ? last.text : r.text).replace(/\s+/g, ' ').slice(0, 40)}」（${r.group ? 'グループ「' + r.group + '」' : (r.element || 'ページ全体')}）${((last && last.from === 'designer' ? last : r).images || []).length ? `（参考画像 ${(last && last.from === 'designer' ? last : r).images.length}枚）` : ''}`);
  }
  for (const t of texts) if (t.status === 'open') items.set('t:' + t.id, `文章の書き換え ${t.id}「${String(t.newText || '').slice(0, 40)}」`);
  return items;
}
// 受け取った合図（ackAt）を付ける。パネルに「AI が確認中…」と出る
function ack(keys) {
  const ids = new Set(keys.filter(k => k.startsWith('r:')).map(k => k.split(':')[1]));
  if (!ids.size) return;
  const all = load();
  const at = new Date().toISOString();
  for (const r of all) if (ids.has(r.id)) r.ackAt = at;
  save(all);
}
function watch() {
  const beat = () => { try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(BEAT, JSON.stringify({ at: Date.now(), pid: process.pid })); } catch {} };
  const stop = () => { try { fs.unlinkSync(BEAT); } catch {} process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  beat(); setInterval(beat, 5000);
  let seen = new Set();
  const first = snapshot();
  console.log(`design-tuner: 依頼の見張りを始めました（対応待ち ${first.size}件）`);
  if (first.size) ack([...first.keys()]);
  if (first.size) console.log(`対応待ちがあります: ${[...first.values()].join(' / ')} → node design-tuner/req.mjs list で確認して処理してください`);
  seen = new Set(first.keys());
  let timer = null;
  const check = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {   // 続けて届いたものは1回にまとめて知らせる
      const now = snapshot();
      const fresh = [...now.entries()].filter(([k]) => !seen.has(k));
      seen = new Set(now.keys());
      if (fresh.length) ack(fresh.map(([k]) => k));
      if (fresh.length) console.log(`新しい依頼: ${fresh.map(([, v]) => v).join(' / ')} → node design-tuner/req.mjs list で確認して処理してください`);
    }, 1500);
  };
  for (const f of [FILE, TEXTS]) fs.watchFile(f, { interval: 1000 }, check);
}

if (cmd === 'watch') {
  watch();
} else if (!cmd || cmd === 'list') {
  const open = list.filter(r => r.status !== 'done');
  if (!open.length) console.log('対応が必要な依頼はありません。');
  for (const r of open) print(r, false);
} else if (cmd === 'show') {
  print(find(list, id), true);
} else if (cmd === 'start') {
  const r = find(list, id);
  r.status = 'doing'; r.updatedAt = now;
  save(list);
  console.log(`修正中にしました: ${id}`);
} else if (cmd === 'close') {
  // 返事を書かずに完了にする（使い方の案内などだけの返事は送らない）
  const r = find(list, id);
  r.status = 'done'; r.updatedAt = now;
  save(list);
  console.log(`返事なしで完了にしました: ${id}`);
} else if (cmd === 'reply') {
  const r = find(list, id);
  const flags = rest.filter(x => x.startsWith('--'));
  const text = rest.filter(x => !x.startsWith('--')).join(' ').trim();
  if (!text) { console.error('返事の文章を入れてください'); process.exit(1); }
  r.messages.push({ at: now, from: 'ai', text });
  r.status = flags.includes('--done') ? 'done' : flags.includes('--question') ? 'question' : flags.includes('--doing') ? 'doing' : r.status;
  r.updatedAt = now;
  save(list);
  console.log(`返事を書きました（${STATUS[r.status]}）: ${id}`);
} else {
  console.error('使い方: list | show <id> | start <id> | reply <id> "文章" [--done|--question|--doing] | watch');
  process.exit(1);
}
