#!/bin/sh
# GA4 の設定を Admin API で確かめ、入れる。使い方は README.md。
#   ./run.sh login <GCP のプロジェクト ID> [OAuth クライアントの JSON]
#                                            認証する(ブラウザで許可して、コードを貼る)
#   ./run.sh [check]                         読むだけ
#   ./run.sh definitions --apply             カスタム定義を登録する
#   ./run.sh enhanced-measurement --apply    拡張計測を変える(時期は #120 の「反映の順番」に従う)
# 資格情報は GA4_ADMIN_GCLOUD_DIR(既定 ~/.config/gcloud-ga4-admin)に置き、リポジトリには入れない。
# ホストの gcloud の設定(~/.config/gcloud)とは分けておく。
set -eu

here=$(cd "$(dirname "$0")" && pwd)
config=${GA4_ADMIN_GCLOUD_DIR:-$HOME/.config/gcloud-ga4-admin}
adc=$config/application_default_credentials.json

if [ "${1:-}" = login ]; then
  if [ $# -ne 2 ] && [ $# -ne 3 ]; then
    echo '使い方: ./run.sh login <GCP のプロジェクト ID> [OAuth クライアントの JSON]' >&2
    exit 2
  fi
  mkdir -p "$config"
  project=$2
  client=${3:-}
  set -- -e HOME=/tmp -e CLOUDSDK_CONFIG=/gcloud -v "$config:/gcloud"
  # OAuth クライアントを渡されたら、gcloud の既定のクライアントの代わりにそれを使う。
  client_flag=''
  if [ -n "$client" ]; then
    set -- "$@" -v "$(realpath "$client"):/client.json:ro"
    client_flag='--client-id-file=/client.json'
  fi
  # 自分の uid で動かし、資格情報のファイルを自分のものにする。
  exec docker run --rm -it --user "$(id -u):$(id -g)" "$@" \
    gcr.io/google.com/cloudsdktool/google-cloud-cli:slim \
    sh -c 'gcloud auth application-default login --no-launch-browser $2 \
             --scopes=https://www.googleapis.com/auth/analytics.edit,https://www.googleapis.com/auth/cloud-platform \
           && gcloud auth application-default set-quota-project "$1"' sh "$project" "$client_flag"
fi

if [ ! -f "$adc" ]; then
  echo "$adc が無い。先に ./run.sh login <GCP のプロジェクト ID> で認証する" >&2
  exit 2
fi

# node のコンテナには、資格情報のファイルだけを見せる。
exec docker run --rm --user "$(id -u):$(id -g)" \
  -v "$adc:/adc.json:ro" -v "$here:/ga4-admin:ro" \
  node:26-alpine node /ga4-admin/ga4-admin.mjs "$@"
