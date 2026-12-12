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
DEP=$(clasp deployments | grep -v '@HEAD' | grep -oE 'AKfy[A-Za-z0-9_-]+' | head -n1 || true)
if [ -n "$DEP" ]; then
  clasp deploy -i "$DEP" -d "auto $(date -u +%F)"
else
  echo "找不到原本的網頁應用程式部署，請先在 Apps Script 手動部署一次。"
  exit 1
fi
rm -f "$HOME/.clasprc.json" .clasp.json
