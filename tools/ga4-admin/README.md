# GA4 の設定を Admin API で確かめ、入れる

omote が送るパラメータのカスタム定義と、ウェブ ストリームの拡張計測を、
[Google Analytics Admin API](https://developers.google.com/analytics/devguides/config/admin/v1) で読み、
[`definitions.mjs`](./definitions.mjs) の一覧と比べる。`--apply` を付けると一覧に合わせて変え、読み戻して確かめる。
どちらも docker で動かすので、ホストに gcloud も node も要らない。

- 一覧が正。パラメータを足す・名前を変える PR は `definitions.mjs` も直す([`docs/ANALYTICS.md`](../../docs/ANALYTICS.md) の "Checking and rollout")。
- プロパティは測定 ID(`kMeasurementID`)から探すので、プロパティ ID は要らない。
- 一覧に無い定義は「一覧に無い」と出すだけで、アーカイブはしない。使わなくなった定義は画面でアーカイブする。
- **データフィルタ**は Admin API に無いので、画面で操作する。デベロッパー トラフィックを有効にし、内部トラフィックは無効にする
  ([`docs/ANALYTICS.md`](../../docs/ANALYTICS.md) の "Events")。

## 1. 認証する

GA はサービス アカウントとして叩く。gcloud の既定の OAuth クライアントは analytics のスコープを拒む
(「このアプリはブロックされます」)ので、自分のアカウントでは Google Cloud のスコープだけを許可し、
そのアカウントでサービス アカウントのトークンを作る(サービス アカウントの借用)。鍵のファイルは作らない。

一度だけ、Google Cloud のプロジェクトで次を用意する。

- 「Google Analytics Admin API」と「IAM Service Account Credentials API」を有効にする。
- 鍵の無いサービス アカウントを作り、自分のアカウントにそのサービス アカウントの「サービス アカウント トークン作成者」
  (`roles/iam.serviceAccountTokenCreator`)を付ける。
- GA4 のプロパティの「プロパティのアクセス管理」で、サービス アカウントのメールを「編集者」として足す。

そのうえで、自分の端末で次を打つ。表示される URL をブラウザで開いて許可し、出てきたコードを貼る。

```sh
tools/ga4-admin/run.sh login <サービス アカウントのメール>
```

資格情報は `GA4_ADMIN_GCLOUD_DIR`(既定 `~/.config/gcloud-ga4-admin`)の `application_default_credentials.json` に書かれる。
中身は自分のアカウントの refresh token と、借りるサービス アカウントの名前。
ホストの gcloud の設定(`~/.config/gcloud`)とは別のディレクトリにして、ほかの用途の資格情報を上書きしない。
ホストのディレクトリなので、マシンを入れ直すときは一緒に移すか、`login` をやり直す。
リポジトリには入れない。スクリプトを動かすコンテナには、このファイルだけを見せる。

## 2. 確かめる・入れる

```sh
tools/ga4-admin/run.sh                               # check: 読んで比べるだけ
tools/ga4-admin/run.sh definitions --apply           # 無いカスタム定義を登録し、指標の単位を直す
tools/ga4-admin/run.sh enhanced-measurement --apply  # 拡張計測を一覧に合わせる
```

- `check` は直すべき違い(未登録・スコープ・単位・拡張計測)があれば 1 で終わる。`--apply` は読み戻した結果、
  そのコマンドが扱うもの(`definitions` ならスコープ違いを含むカスタム定義、`enhanced-measurement` なら拡張計測)に
  違いが残っていれば 1 で終わる。認証や API の失敗は 3、引数の誤りや資格情報が無いときは 2 で終わる。
- スコープは後から変えられないので、`--apply` でも直さない。違っていれば、画面でアーカイブして登録し直す。
- 拡張計測で変えるのは `definitions.mjs` の `kEnhancedMeasurement` にある項目だけで、ほかの項目(サイト内検索など)には触らない。
  変える時期は #120 の「反映の順番」に従う。
- 拡張計測の API は v1alpha にしかなく、ほかは v1beta を使う。
