# design-tuner（このリポジトリの開発メモ）

デザイナーさんがブラウザで フォント・文字サイズ・色・余白 を調整し、CSS ファイルに直接保存するツール。
配布物は `design-tuner/` フォルダで、ユーザーはこれをサイトの作業フォルダに丸ごとコピーして使う。
GitHub: chiba-prh/design-tuner（公開）。

## 構成
- `design-tuner/server.mjs` … 依存なしの Node サーバー。作業フォルダ（親フォルダ）を配信し HTML に `tuner.js` を差し込む。API: `GET /__tuner/state`, `POST /__tuner/save`, `POST /__tuner/request`。`--api-only` で dev サーバー併用モード。
- `design-tuner/tuner.js` … パネル本体（Shadow DOM）。全体（トークン）／要素／AIへの依頼 の3タブ。
- `design-tuner/AI.md` … 導入先プロジェクトの Claude Code / Codex が読む手順書（導入・起動・依頼処理・統合・更新）。導入時に作業フォルダの CLAUDE.md / AGENTS.md へルールのブロックを追記させる。
- `design-tuner/fonts.json` … パネルのフォント候補（Google Fonts は weight 指定を正確に。存在しない weight を書くと 400 エラーになる）。
- `demo/` … 動作確認用の見本 LP。
- `dev/share-tool.mjs` … 開発中のパネルを別の PC の design-tuner へ届ける（配布物には入れない）。`node dev/share-tool.mjs user@host` で SSH の逆トンネルを張り、相手は `server.mjs --tool-from http://127.0.0.1:5199` で起動。こちらで tuner.js を保存すると相手のパネルが自動で入れ替わる。

## 設計の決めごと
- トークンは最初のトップレベル `:root {}` だけを書き換える（値だけ置換して書式・コメントは保持）。同じ行のコメント＝ラベル、単独行のコメント＝グループ見出し。
- 個別調整は `tuner.css` にツールが丸ごと書き出す。`!important` 付き、HTML の最後に読み込む。編集中は元の `<link>` を無効にしてライブ版 `<style>` で置き換える。
- 保存前に `data/backup/` へ直前のファイルを残す（過去に @import の `;` で読み取りが崩れ、調整が消えた不具合があったため）。

## テスト
`demo/` と `design-tuner/` をスクラッチにコピーして `node design-tuner/server.mjs --no-open` → Chrome で確認。保存→再読み込みで値が戻るか、`tuner.css` の往復（保存→/state）が一致するかを見る。

## 今後やること
- デザイナーさん向けの「アニメーション付きの機能解説ページ」を作る（2026-12-07 決定）。載せる機能は `docs/features.md` にためている（★ は必ず入れる）。新しい機能を作ったら、そこにも1行足す。
