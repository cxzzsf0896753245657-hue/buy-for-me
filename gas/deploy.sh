#!/usr/bin/env bash
# 由 GitHub Actions 呼叫：把 gas/ 推到 Apps Script，並更新原本的網頁應用程式部署（網址不變）
set -euo pipefail
if [ -z "${CLASPRC:-}" ] || [ -z "${SCRIPT_ID:-}" ]; then
  echo "沒有設定登入資料或腳本 ID，略過這個信箱。"
  exit 0
fi
umask 077
trap 'rm -f "$HOME/.clasprc.json" gas/.clasp.json .clasp.json' EXIT
printf '%s' "$CLASPRC" > "$HOME/.clasprc.json"
cd gas
printf '{"scriptId":"%s","rootDir":"."}' "$SCRIPT_ID" > .clasp.json
clasp push -f
# 一個專案可能有好幾個部署（手動多部署過一次就會這樣），帳本用的不一定是第一個，所以全部更新到同一版
LIST=$(clasp deployments | grep -v '@HEAD' | grep 'AKfy' || true)
if [ -z "$LIST" ]; then
  echo "找不到原本的網頁應用程式部署，請先在 Apps Script 手動部署一次。"
  exit 1
fi
echo "更新前："; echo "$LIST" | sed -E 's/AKfy[A-Za-z0-9_-]*([A-Za-z0-9_-]{6})/…\1/'
VER=$(clasp version "auto $(date -u +%F)" | grep -oE 'version [0-9]+' | grep -oE '[0-9]+' | head -n1)
for DEP in $(echo "$LIST" | grep -oE 'AKfy[A-Za-z0-9_-]+'); do
  clasp deploy -i "$DEP" -V "$VER" -d "auto $(date -u +%F)" | sed -E 's/AKfy[A-Za-z0-9_-]*([A-Za-z0-9_-]{6})/…\1/'
done
rm -f "$HOME/.clasprc.json" .clasp.json
