#!/usr/bin/env node
// design-tuner の「AIへの依頼」を AI（Claude Code / Codex）が読み書きするための小さなコマンド
//   node design-tuner/req.mjs list                       … 未対応・修正中・確認待ちの依頼（最後の発言つき）
//   node design-tuner/req.mjs show <id>                  … 1件のやりとり全部
//   node design-tuner/req.mjs start <id>                 … 「修正中」にする（作業を始めるとき）
//   node design-tuner/req.mjs reply <id> "短い返事" [--done | --question | --doing]
//        --done：完了にする  --question：確認待ち（デザイナーさんに質問）  --doing：修正中のまま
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
  console.log(`■ ${r.id}  [${STATUS[r.status] || r.status}]  ${r.page || ''}  ${r.group ? 'グループ「' + r.group + '」' : (r.element || '')}`);
  if (r.selector) console.log(`  対象セレクタ: ${r.selector}${r.media && r.media !== 'all' ? `（${r.media} だけ）` : ''}`);
  console.log(`  依頼（${r.author || ''}さん）: ${r.text}`);
  const msgs = all ? r.messages : r.messages.slice(-1);
  for (const m of msgs) console.log(`  ${who(m)}: ${m.text}`);
  if (!all && r.messages.length > 1) console.log(`  （やりとり ${r.messages.length}件。全部見るには show ${r.id}）`);
}

const [cmd, id, ...rest] = process.argv.slice(2);
const list = load();
const now = new Date().toISOString();

if (!cmd || cmd === 'list') {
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
  console.error('使い方: list | show <id> | start <id> | reply <id> "文章" [--done|--question|--doing]');
  process.exit(1);
}
