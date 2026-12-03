# GA4 の設定を Admin API で確かめ、入れる

omote が送るパラメータのカスタム定義と、ウェブ ストリームの拡張計測を、
[Google Analytics Admin API](https://developers.google.com/analytics/devguides/config/admin/v1) で読み、
[`definitions.mjs`](./definitions.mjs) の一覧と比べる。`--apply` を付けると一覧に合わせて変え、読み戻して確かめる。
どちらも docker で動かすので、ホストに gcloud も node も要らない。

- 一覧が正。パラメータを足す・名前を変える PR は `definitions.mjs` も直す([`docs/ANALYTICS.md`](../../docs/ANALYTICS.md) の "Checking and rollout")。
- プロパティは測定 ID(`kMeasurementID`)から探すので、プロパティ ID は要らない。
- 一覧に無い定義は「一覧に無い」と出すだけで、アーカイブはしない。使わなくなった定義は画面でアーカイブする。
- **データフィルタ**(内部トラフィック・デベロッパー トラフィック)は Admin API に無いので、画面で操作する。

## 1. 認証する

一度だけ、次のものを用意する。

- quota project にする Google Cloud のプロジェクトで「Google Analytics Admin API」を有効にする
  (<https://console.cloud.google.com/apis/library/analyticsadmin.googleapis.com>)。
- 自分の Google アカウントが、GA4 のプロパティで編集者以上の権限を持っている。

そのうえで、自分の端末で次を打つ。表示される URL をブラウザで開いて許可し、出てきたコードを貼る。

```sh
tools/ga4-admin/run.sh login <GCP のプロジェクト ID>
```

資格情報は `GCLOUD_CONFIG_DIR`(既定 `~/.config/gcloud`)の `application_default_credentials.json` に書かれる。
ホストのディレクトリなので、マシンを入れ直すときは一緒に移すか、`login` をやり直す。
リポジトリには入れない。

## 2. 確かめる・入れる

```sh
tools/ga4-admin/run.sh                               # check: 読んで比べるだけ
tools/ga4-admin/run.sh definitions --apply           # 無いカスタム定義を登録し、指標の単位を直す
tools/ga4-admin/run.sh enhanced-measurement --apply  # 拡張計測を一覧に合わせる
```

- `check` は直すべき違い(未登録・スコープ・単位・拡張計測)があれば 1 で終わる。`--apply` は読み戻した結果、
  そのコマンドが直すものに違いが残っていれば 1 で終わる。
- スコープは後から変えられないので、`--apply` でも直さない。違っていれば、画面でアーカイブして登録し直す。
- 拡張計測で変えるのは `definitions.mjs` の `kEnhancedMeasurement` にある項目だけで、ほかの項目(サイト内検索など)には触らない。
  **「ブラウザの履歴イベントに基づくページの変更」を切るのは、SPA の `page_view` を送るコードを本番に出すのと同時**にする
  (先に切ると `page_view` が欠け、後に切ると二重に数えられる)。
- 拡張計測の API は v1alpha にしかなく、ほかは v1beta を使う。

## 未確認

- gcloud の既定の OAuth クライアントで analytics.edit のスコープを許可できるか。最初の `login` で確かめ、
  拒まれたら自前の OAuth クライアント(`--client-id-file`)に切り替えて、ここを本文に移す。
