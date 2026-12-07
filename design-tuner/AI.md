# design-tuner — AI（Claude Code / Codex）向けの手順書

このフォルダ `design-tuner/` は、デザイナーさんがブラウザ上で **フォント・文字サイズ・色・余白** などを調整し、
その結果を **そのままCSSファイルに保存** するためのツールです。AI はこの文書に従って導入・運用してください。

人がよく言う依頼と、対応する節：

| 言われたこと | やること |
|---|---|
| 「design-tuner を導入して」「調整パネルを入れて」 | → [1. 導入](#1-導入) |
| 「編集モード起動して」「調整パネル開いて」 | → [2. 起動](#2-起動) |
| 「design-tuner の依頼を処理して」 | → [4. 依頼の処理](#4-依頼の処理) |
| 「調整を本体CSSに統合して」「tuner.css を整理して」 | → [5. 統合](#5-統合) |
| 「design-tuner を更新して」 | → [6. 更新](#6-更新) |

---

## 仕組み（先に理解しておくこと）

- `node design-tuner/server.mjs` を実行すると、作業フォルダ（このフォルダの親）をローカル配信し、HTML に調整パネル `tuner.js` を自動で差し込みます。
- パネルで変更して「保存」すると、次の2つのファイルが書き換わります（場所は `design-tuner/data/config.json` で決める）。
  - **トークンファイル**（既定 `css/tokens.css`）… 最初の `:root { }` の中の `--変数: 値;` を、値だけ書き換えます。サイト全体の「フォント・文字サイズ・色・余白」の設定です。
  - **個別調整ファイル**（既定 `css/tuner.css`）… 「この要素だけ」の調整。パネルが丸ごと書き出す専用ファイルで、`!important` 付きです。必ず **最後に** 読み込みます。
- 記録：
  - `design-tuner/data/changes.json` … 誰が・いつ・何を・どう変えたか
  - `design-tuner/data/requests.json` … デザイナーさんから AI への依頼（パネルで変えられないこと）

### トークンファイルの書式（パネルがこれを読みます）

```css
:root {
  /* フォント */
  --font-base: "Noto Sans JP", sans-serif; /* 本文フォント */
  --font-heading: "Zen Kaku Gothic New", sans-serif; /* 見出しフォント */

  /* 文字サイズ */
  --fs-h1: 48px; /* 大見出し */
  --fs-body: 16px; /* 本文 */

  /* 色 */
  --color-main: #1f4e79; /* メインカラー */
  --color-text: #333333; /* 本文の文字色 */

  /* 余白 */
  --space-section: 120px; /* セクション同士の間 */
}
```

- **単独行のコメント** → パネルでのグループ見出し。**同じ行の後ろのコメント** → その変数の日本語ラベル。デザイナーさんが読む名前なので必ず付ける。
- 値は `48px` `1.6` `#1f4e79` のような **単純な値** にする（スライダーで動かせる）。`clamp()` も使えるが、スライダーは効かず文字入力になる。
- SP用に値を変えたいときは、`:root` の後に `@media (max-width: 767px) { :root { --fs-h1: 32px; } }` のように書く（パネルが書き換えるのは最初の `:root` だけ）。

---

## 1. 導入

1. **サイトの作り方を確認する**
   - 素の HTML/CSS（`index.html` を直接開ける）→ この手順のまま。
   - Vite / Next.js / Astro など dev サーバーがある → 手順はこのまま行い、[2. 起動](#2-起動) の「dev サーバーがある場合」を使う。
   - Tailwind CSS → トークンは CSS 変数で定義し（v4 なら `@theme`、v3 なら `:root` に変数を置いて `tailwind.config` から `var(--…)` を参照）、パネルが読めるよう **最初の `:root { }` に値を置く**。
   - Sass（`.scss` から CSS を作っている）→ トークンは CSS 変数のまま `tokens.css` に置き、Sass 側から `var(--…)` で参照する（下の「Sass の場合」）。
   - WordPress のテーマなど、このツールが配信できない構成 → 導入せずに人に相談する。

   **Sass の場合**
   - Sass の変数を `$f-ja: string.unquote('var(--font-ja, "元のフォント", serif)');` のように CSS 変数参照にする。ただし `rgba($c, .5)` や `color.channel()` など **Sass の関数に渡している変数は、CSS 変数にすると変換できなくなる**。そういう変数は残し、値を直接使っている所だけ `var(--c-xxx, #{$c-xxx})` にする。
   - 画面幅で伸び縮みする値（`clamp()` で作る値）は、`--名前-sp` / `--名前-pc` の **単位なしの数値（px）** を2つ持つトークンにし、Sass の関数で `clamp()` を組み立てる（スライダーで動かせるようにするため）。例：
     ```scss
     @function fluid-t($name, $from: 375, $to: 1440) {
       $sp: "var(--#{$name}-sp)"; $pc: "var(--#{$name}-pc)";
       @return string.unquote("clamp(calc(min(#{$sp}, #{$pc}) * 1px), calc(#{$sp} * 1px + (#{$pc} - #{$sp}) * ((100vw - #{$from}px) / (#{$to} - #{$from}))), calc(max(#{$sp}, #{$pc}) * 1px))");
     }
     ```
   - Sass を変換する道具が手元に無いときは、Sass と変換済み CSS の **両方に同じ置き換え** を入れ、次に変換し直しても同じ結果になるようにする。置き換えた件数が Sass 側の使用回数と一致するか確かめる。
   - 導入前後で、PC 幅・中間幅・SP 幅の主な要素の大きさが変わっていないことを確かめる。
2. **トークンファイルを作る**（既定 `css/tokens.css`。CSS フォルダが無ければ作業フォルダ直下 `tokens.css`）
   - 今の CSS から、繰り返し出てくる **フォント・文字サイズ・色・余白（セクション間・要素間）・行間** を抜き出して変数にする。
   - 上の書式どおり、グループ見出しと日本語ラベルを付ける。数は 15〜40 個くらいが目安（多すぎるとデザイナーさんが探せない）。
   - 既存 CSS の該当箇所を `var(--…)` に置き換える。**見た目が変わらないこと** を確認する。
3. **個別調整ファイルを作る**：`css/tuner.css`（中身は空でよい。パネルが書き出す）。
4. **すべての HTML の `<head>` で読み込み順をそろえる**：
   ```html
   <link rel="stylesheet" href="css/tokens.css">   <!-- 最初 -->
   <link rel="stylesheet" href="css/style.css">    <!-- 既存のCSS -->
   <link rel="stylesheet" href="css/tuner.css">    <!-- 必ず最後 -->
   ```
   dev サーバーのある構成では、`tokens.css` → 既存CSS → `tuner.css` の順に import する。
5. **設定ファイル** `design-tuner/data/config.json` を作る：
   ```json
   { "tokens": "css/tokens.css", "overrides": "css/tuner.css", "breakpoint": 768, "entry": "index.html" }
   ```
   - `breakpoint` はサイトの SP/PC の切り替え幅（既存 CSS の `@media` に合わせる）。この値以上が PC、未満が SP。
   - `entry` は起動時に開くページ。
6. **作業フォルダのルールに追記する**：作業フォルダ直下の `CLAUDE.md` と `AGENTS.md`（無ければ作る）の末尾に、次のブロックを **そのまま** 追記する（既にあれば置き換える）。
7. **公開対象から外す**：`design-tuner/` は制作用の道具なので本番サーバーに上げない。FTP 自動デプロイ（GitHub Actions など）や公開用のコピー手順があれば、除外設定に `design-tuner/**` を足す（例：SamKirkland/FTP-Deploy-Action なら `exclude:` に `**/design-tuner/**`）。`css/tokens.css` と `css/tuner.css` は本番にも必要なので除外しない。あわせて `.gitignore` に `design-tuner/data/backup/` を足す。
8. 起動して（[2. 起動](#2-起動)）、パネルにトークンが並ぶこと・要素を選んで値を変えると見た目が変わることを確認し、人に「起動できました」と URL を伝える。

```markdown
<!-- design-tuner:start -->
## design-tuner（デザイナーさんの調整パネル）のルール

このサイトは design-tuner でデザイナーさんがフォント・文字サイズ・色・余白を直接調整します。詳しくは `design-tuner/AI.md`。

- フォント・文字サイズ・色・余白・行間は、CSS に数値を直接書かず **トークンファイル（design-tuner/data/config.json の tokens）の変数 `var(--…)` を使う**。新しい値が必要なら変数を追加し、同じ行に日本語ラベルのコメントを付ける。
- **個別調整ファイル（config の overrides、例 css/tuner.css）は書き換えない・消さない**。デザイナーさんが調整した値です。HTML では必ず最後に読み込む。
- トークンファイルの値や `design-tuner/data/changes.json` に記録された変更を、指示なく元に戻さない。
- 要素には意味のあるクラス名を付ける（例 `.hero-title` `.feature-card`）。HTML 構造を大きく変えるとデザイナーさんの個別調整が効かなくなるので、変えたときは「tuner.css の○○の調整が外れた可能性があります」と人に伝える。
- 「編集モード起動して」と言われたら `node design-tuner/server.mjs` をバックグラウンドで起動し、表示された URL を伝える。
- 「design-tuner の依頼を処理して」と言われたら `design-tuner/AI.md` の「4. 依頼の処理」に従う。
<!-- design-tuner:end -->
```

---

## 2. 起動

### 素の HTML の場合
```
node design-tuner/server.mjs
```
- **バックグラウンドで実行**し（止まらないコマンドなので）、出力された「プレビュー」の URL を人に伝える。既定で Chrome などの既定ブラウザが自動で開く。
- ポート 5178 が使用中なら自動で次の番号になる。開かせたくないときは `--no-open`。
- 人がダブルクリックで起動したい場合：Windows は `design-tuner/start.cmd`、Mac は `design-tuner/start.command`。

### dev サーバーがある場合（Vite / Next.js など）
1. いつもどおり dev サーバーを起動する。
2. 別に `node design-tuner/server.mjs --api-only` をバックグラウンドで起動する。
3. **開発時だけ** ページに次の1行が入るようにする（本番ビルドに入れない。例：`import.meta.env.DEV` / `process.env.NODE_ENV === 'development'` で分岐）。
   ```html
   <script src="http://localhost:5178/__tuner/tuner.js" defer></script>
   ```
4. dev サーバーの URL を人に伝える。
   - この構成では、パネルで「調整を消す」と、ページを再読み込みするまで古い調整が残って見えることがある（保存は正しく行われる）。

---

## 3. パネルで人ができること（説明を求められたら）

- **全体タブ**：トークン（変数）を変える。サイト全体に効く。
- **要素タブ**：ページ上の要素をクリックして選び、フォント・文字サイズ・太さ・文字色・行間・字間・揃え・外側/内側の余白・子要素の間隔・背景色・角丸・幅を変える。
  - 「この要素だけ」／「同じ種類すべて（同じクラス）」、「PC・SP共通／PCだけ／SPだけ」を選べる。
  - 値の欄で ↑↓ キー（Shift で10倍）、スライダー、「変数…」から選んでトークンを使うこともできる。
- **AIへの依頼タブ**：パネルで変えられないこと（文章・レイアウト・画像など）を要素付きで記録する。
- 下部：名前（記録用）、元に戻す（Ctrl+Z）、保存（Ctrl+S）。

---

## 4. 依頼の処理

1. `design-tuner/data/requests.json` を読み、`"status": "open"` のものを処理する。
   - `page` … ページのパス、`selector` … 対象要素の CSS セレクタ、`media` … all/pc/sp、`element` … 要素のタグと文字の冒頭、`text` … 依頼内容。
2. 依頼の内容を実装する（HTML/CSS の修正）。上の「ルール」を守る。判断がつかない依頼は勝手に作らず、人に確認する。
3. 処理したものは `"status": "done"` にし、`"note"` に何をしたかを1行で書く（パネルの依頼タブに表示される）。対応できなかったものは `open` のまま `note` に理由を書く。
4. 人に、処理した件数と内容を報告する。ブラウザを再読み込みすると反映されることを伝える。

---

## 5. 統合

個別調整ファイル（`tuner.css`）が増えてきたら、本体の CSS に移して整理する。**人に頼まれたときだけ** 行う。

1. `tuner.css` の各ルールについて、元の CSS で同じ要素に効いているルールを探し、値をそちらへ移す（`!important` は外す）。
   - 値がトークンと同じなら `var(--…)` に置き換える。何度も出てくる値は新しいトークンにする。
   - `@media` の中の調整は、既存 CSS の同じブレイクポイントの `@media` に移す。
2. 移したルールを `tuner.css` から消す。冒頭の `@import`（Google Fonts）は、フォントの読み込みを本体（HTML の `<link>` など）へ移してから消す。最後は空のファイル（コメントだけ）にしてよい。
3. 統合の前後で **見た目が変わっていないこと** を確認する（可能ならスクリーンショットで PC 幅・SP 幅を比べる）。
4. `design-tuner/data/changes.json` は消さない（履歴）。

---

## 6. 更新

design-tuner 本体を新しい版にするときは、`design-tuner/` フォルダの中身を最新版で置き換える。ただし **`design-tuner/data/` は残す**（設定と記録が入っている）。
