# プレビューを撮る

本番のデータを使って、ブランチの見た目を**自分の目で**確かめるための道具。
omote は WebGL なので、ユニットテストでは何も分からない。実装したら一度撮る。

Issue #6(スマホのレイアウト変更)で実際に効いた: 初回の実装は縦長で画面が真っ暗に
なっていたが、横長では無症状だったため、撮っていなければスマホだけ壊れた状態で
出すところだった(原因は循環 import で定数が NaN になっていた)。

## 1. 開発環境を起こす

開発マシン(rinn)で、本番から同期したデータの上に開発環境を起こす(手順は
[`docs/DEVELOPMENT.md`](../../docs/DEVELOPMENT.md#development-environment) の "Development environment")。

```sh
make sync-from-prod   # 初回、またはデータを新しくしたいとき
make dev-up
```

リポジトリがまるごと `/app` にバインドされているので、`client/dist` も `_assets` もそのまま
コンテナから見える。CSS やテンプレートはディスクから読まれるので保存すれば次のリクエストから
反映され、client を変えたら `make dev-shell` の中で `(cd client && npm run build)` すればよい。

**ホスト名に注意。** 表示は `req.hostname === OMOTE_HOST` で振り分けられ、Fastify の
`req.hostname` はポートを含まない。開発環境は `OMOTE_HOST=localhost` なので
`http://localhost:8889/` で開く(`http://127.0.0.1:8889/` は 404)。

## 2. 撮る

開発環境と同じマシン(rinn)で `shot.sh` を動かす。

```sh
./shot.sh http://localhost:8889/ out/portrait.png 390x844   # iPhone 相当
./shot.sh http://localhost:8889/ out/small.png    320x568   # 小さめの端末
./shot.sh http://localhost:8889/ out/landscape.png 844x390  # 横に倒したとき
```

初回は自動でイメージ(`gears-shot`)を組む。数分かかる。

操作を挟みたいときは [`drive.mjs`](./drive.mjs) を雛形にする。リロードせずに
viewport を差し替えられるので、**端末の回転**を再現できる(これが無いと、回転時に
レイアウトが追従するかを実機なしで確かめられない)。指で回す操作も送れて、マウス扱いに
なるためツールチップの日付が読める = 今どの時期を見ているかが画像から分かる。

## 3. 片付け

```sh
make dev-down
docker rmi gears-shot   # 撮影用のイメージも要らなくなったら
```

## 踏んだ罠

- **alpine の chromium では WebGL が動かない。** SwANGLE の Vulkan 初期化に失敗し
  (`eglInitialize SwANGLE failed`)、歯車もモーメントも写らない画像が撮れる。
  `vulkan-loader` / `mesa-vulkan-swrast` を足しても直らなかった。debian の chromium を使う。
- **alpine + puppeteer は CDP がタイムアウトする**(`Network.enable` で固まる)。
  debian なら動く。
- `drive.mjs` は `domcontentloaded` のあと、テクスチャの読み込みと描画を固定時間待つ。
- **ホスト側に chromium を入れようとしない。** 依存ライブラリ(libatk など)が無く、
  入れるには root が要る。コンテナの中で完結させる。
- **公開ポート(`-p 0.0.0.0:...`)での起動は Claude Code の自動承認に弾かれる。**
  実機で見るためにポートを開けるときは、ナギに手で打ってもらうこと。

## ura の未保存入力の確認

`editor-unsaved.mjs` は、ビルドした editor bundle を Chromium で動かし、初期状態・各入力欄・
再読み込み／移動／タブを閉じる際の確認・保存の成功／失敗／通信中の追加入力・moment と注釈の
独立した保存・注釈の欄の並び・methods のチェックと materials の欄の有効／無効・materials の候補のボタン・DELETE の確認と一覧への移動・Ollama 下書きの生成中の操作制御と空欄への反映・明示保存を検証する。API はスクリプト内で置き換え、DB に書き込まない。

`compose.dev.yml` の `app-dev` で client をビルドした後、リポジトリのルートから実行する:

```sh
docker run --rm -v "$PWD:/app:ro" gears-shot node /app/tools/preview/editor-unsaved.mjs
```

## omote の計測イベントの確認

`analytics.mjs` は、ビルドした omote の bundle と `index.hbs`（測定 ID が無いときの形）を Chromium で動かし、
`window.dataLayer` に積まれた GA4 のイベント（page_view とその `nav_via`・`page_referrer`、gear_ready、exception、歯車の view_item_list・select_item・gear_leave・moment_hover、ページの view_item・scroll・page_leave・media_start・media_progress・media_complete、本文の一覧（えらんだ絵）の view_item_list・select_item、運営者の印の Cookie があるときの `gtag('set')`）を
操作ごとに確かめる。API はスクリプト内で置き換えるので、DB も開発環境も要らず、gtag.js も読み込まない。
about-us・お店・えらんだ絵の本文は実物のファイルを使うので、本文から `.title` が消えると題の確認で失敗する。
歯車の確かめでは、moment を今日から 30 度ずつ置く。歯車は今日の向きを決まった位置に出すので、どの日に走らせても同じ円が同じ位置に出る。

`compose.dev.yml` の `app-dev` で client をビルドした後、リポジトリのルートから実行する:

```sh
docker run --rm -v "$PWD:/app:ro" gears-shot node /app/tools/preview/analytics.mjs
```

## 本番が GA4 に送るものの確認

`analytics-prod.mjs` は、本番の hexe.net を運営者の印の Cookie(`gear_internal=1`)付きで開き、gtag.js が GA4 に送る
`/g/collect` を拾って、omote が `window.dataLayer` に積んだイベントと 1 件ずつ突き合わせる。比べるのは次のもの。

- イベント名とパラメータ(文字列は `ep.*`、数値は `epn.*`)、`items`(`pr1…`)
- `page_location`・`page_title`・`page_referrer`(`dl`・`dt`・`dr`)。`page_view` の後のイベントは、`gtag('set')` した `page_location`・`page_title` で送られているか
- どのイベントにも運営者の印(`tt=internal` と `ep.debug_mode=true`)が付いているか
- 積んでいないのに送られたもの。拡張計測の離脱クリック(`click` で `outbound=true`)と `user_engagement` のほかは、二重に数えるおそれがあるので食い違いにする。
  拡張計測の設定そのもの(ページの変更・スクロール数・動画エンゲージメントが OFF か)は、ここではなく [`tools/ga4-admin`](../ga4-admin/README.md) で確かめる

`analytics.mjs` と違い、本物の GA にイベントを送る。運営者の印が付くので、レポートからは外れ、DebugView には出る。
本番に出した後、計測を足したり変えたりしたときに走らせる。

```sh
docker run --rm -v "$PWD:/app:ro" gears-shot node /app/tools/preview/analytics-prod.mjs              # すべてのシナリオ
docker run --rm -v "$PWD:/app:ro" gears-shot node /app/tools/preview/analytics-prod.mjs shop youtube # 選んだシナリオだけ
```

- シナリオ:
  - `gear`: 歯車(UTM 付きの landing、乗せる、開く、戻る、見出し)
  - `gearHidden`: 歯車を開いたまま隠す(`view_item_list` と `gear_leave` の `hidden`)
  - `links`: サイトの中のリンク(歯車 → お店 → えらんだ絵 → 歯車)。`nav_via` と、`gear_ready` が 1 回だけか
  - `referrer`: 外のサイトから開いた landing の `page_referrer`
  - `pickup`: えらんだ絵
  - `shop`・`aboutUs`・`momentLink`: お店・About us・moment の本文の、外のサイトへのリンク(離脱クリックの `click`)
  - `video`・`audio`・`youtube`: 本文の動画・音声・YouTube を最後まで再生する
  - `youtubeReplay`: YouTube を止めて続け、閉じて戻ってもう一度再生する(`media_start` は見せるたびに 1 回)
- 本文の動画・音声・YouTube・外のサイトへのリンクは本番の moment を使うので、消えたり中身が変わったりしたら、スクリプトの先頭の定数を差し替える。
- 食い違いや、シナリオごとの確かめに合わないところがあれば `✗` を出し、1 で終わる。
- タブを閉じる場合は確かめられない。ヘッドレスの Chromium は、ページを離れるときに `visibilitychange` を出さない。
- 隠す(`visibilitychange`)ことでページの最後のイベントを出させ、gtag.js がまとめて送るのを 12 秒待つ。
- User-Agent から `HeadlessChrome` を外している。名乗ったままだと、GA4 はボットとして捨て、DebugView にも出ない。
