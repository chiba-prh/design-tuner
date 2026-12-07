#!/usr/bin/env node
// 開発中のパネル（design-tuner/tuner.js・fonts.json）を、別の PC で動いている design-tuner にそのまま届ける。
//   node dev/share-tool.mjs                 … この PC の 127.0.0.1:5199 で配るだけ（同じ PC で試すとき）
//   node dev/share-tool.mjs user@host       … さらに SSH の逆トンネルを張り、相手の PC の 127.0.0.1:5199 をこちらにつなぐ
// 相手の PC では  node design-tuner/server.mjs --tool-from http://127.0.0.1:5199  で起動してもらう。
// こちらで tuner.js を保存すると、相手のブラウザのパネルが数秒で入れ替わる（保存していない調整があるときは案内だけ）。
// 相手の PC のファイルは書き換えない。トンネルが切れても、相手は手元のパネルに戻るだけ。
import http from 'node:http';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const TOOL_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'design-tuner');
const PORT = Number(process.env.SHARE_PORT || 5199);
const FILES = { '/tuner.js': 'application/javascript; charset=utf-8', '/fonts.json': 'application/json; charset=utf-8' };

async function version() {
  const st = await Promise.all(Object.keys(FILES).map(f => fsp.stat(path.join(TOOL_DIR, f)).then(s => `${s.mtimeMs}:${s.size}`, () => '-')));
  return st.join('|');
}

http.createServer(async (req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  try {
    if (p === '/version') { res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); return res.end(await version()); }
    if (FILES[p]) { res.writeHead(200, { 'Content-Type': FILES[p], 'Cache-Control': 'no-store' }); return res.end(await fsp.readFile(path.join(TOOL_DIR, p))); }
  } catch {}
  res.writeHead(404); res.end();
}).listen(PORT, '127.0.0.1', () => console.log(`パネルを配っています: http://127.0.0.1:${PORT}/tuner.js（${TOOL_DIR}）`));

const target = process.argv[2];
if (target) {
  const open = () => {
    console.log(`SSH の逆トンネル: ${target} の 127.0.0.1:${PORT} → この PC`);
    const key = path.join(os.homedir(), '.ssh', 'id_ed25519_design_tuner');   // このトンネル専用の鍵（あれば使う）
    const ssh = spawn('ssh', [...(fs.existsSync(key) ? ['-i', key, '-o', 'IdentitiesOnly=yes'] : []), '-N', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=30', '-R', `${PORT}:127.0.0.1:${PORT}`, target], { stdio: 'inherit' });
    ssh.on('exit', code => { console.log(`トンネルが切れました（${code}）。10 秒後につなぎ直します`); setTimeout(open, 10000); });
  };
  open();
}
