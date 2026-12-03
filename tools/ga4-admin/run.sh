#!/bin/sh
# GA4 の設定を Admin API で確かめ、入れる。使い方は README.md。
#   ./run.sh login <GCP のプロジェクト ID>   認証する(ブラウザで許可して、コードを貼る)
#   ./run.sh [check]                         読むだけ
#   ./run.sh definitions --apply             カスタム定義を登録する
#   ./run.sh enhanced-measurement --apply    拡張計測を変える(本番に出すときだけ)
# 資格情報は GCLOUD_CONFIG_DIR(既定 ~/.config/gcloud)に置き、リポジトリには入れない。
set -eu

here=$(cd "$(dirname "$0")" && pwd)
config=${GCLOUD_CONFIG_DIR:-$HOME/.config/gcloud}

if [ "${1:-}" = login ]; then
  if [ $# -ne 2 ]; then
    echo '使い方: ./run.sh login <GCP のプロジェクト ID>' >&2
    exit 2
  fi
  mkdir -p "$config"
  # 自分の uid で動かし、資格情報のファイルを自分のものにする。
  exec docker run --rm -it --user "$(id -u):$(id -g)" \
    -e HOME=/tmp -e CLOUDSDK_CONFIG=/gcloud -v "$config:/gcloud" \
    gcr.io/google.com/cloudsdktool/google-cloud-cli:slim \
    sh -c 'gcloud auth application-default login --no-launch-browser \
             --scopes=https://www.googleapis.com/auth/analytics.edit,https://www.googleapis.com/auth/cloud-platform \
           && gcloud auth application-default set-quota-project "$1"' sh "$2"
fi

if [ ! -f "$config/application_default_credentials.json" ]; then
  echo "$config に資格情報が無い。先に ./run.sh login <GCP のプロジェクト ID> で認証する" >&2
  exit 2
fi

exec docker run --rm --user "$(id -u):$(id -g)" \
  -v "$config:/gcloud:ro" -v "$here:/ga4-admin:ro" \
  node:26-alpine node /ga4-admin/ga4-admin.mjs "$@"
