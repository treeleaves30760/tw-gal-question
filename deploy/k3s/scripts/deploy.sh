#!/usr/bin/env bash
# 套用 k3s 資源。機密從專案根目錄的 .env 讀出後建成 Secret，不寫進任何 YAML。
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_ROOT="$(cd "$HERE/../.." && pwd)"
NS=gal-question
export KUBECONFIG="${KUBECONFIG:-$HOME/.kube/config}"

command -v envsubst >/dev/null || { echo "缺少 envsubst：sudo apt install -y gettext-base" >&2; exit 1; }
[[ -f "$HERE/deploy.env" ]] || { echo "缺少 $HERE/deploy.env（從 deploy.env.example 複製）" >&2; exit 1; }
[[ -f "$REPO_ROOT/.env" ]] || { echo "缺少 $REPO_ROOT/.env（管理員帳密來源）" >&2; exit 1; }

set -a; source "$HERE/deploy.env"; set +a
: "${APP_HOST:?deploy.env 未設定 APP_HOST}"
: "${IMAGE_TAG:?deploy.env 未設定 IMAGE_TAG}"
: "${NODE_CIDR:?deploy.env 未設定 NODE_CIDR}"
: "${APP_NODEPORT:=30302}"; export APP_NODEPORT
: "${DATA_SIZE:=2Gi}"; export DATA_SIZE

read_env() { grep -E "^${1}=" "$REPO_ROOT/.env" | tail -1 | cut -d= -f2- ; }
ADMIN_USERNAME="$(read_env NUXT_ADMIN_USERNAME)"
ADMIN_PASSWORD="$(read_env NUXT_ADMIN_PASSWORD)"
SOURCE_SALT="$(read_env NUXT_SOURCE_SALT)"
[[ -n "$SOURCE_SALT" ]] || { echo ".env 的 NUXT_SOURCE_SALT 是空的（openssl rand -hex 24 產生一個）" >&2; exit 1; }

echo "==> 應用資源（APP_HOST=${APP_HOST}, IMAGE_TAG=${IMAGE_TAG}）"
envsubst '${APP_HOST} ${IMAGE_TAG} ${APP_NODEPORT} ${DATA_SIZE} ${NODE_CIDR}' < "$HERE/app.yaml" | kubectl apply -f -

echo "==> Secret"
kubectl -n "$NS" create secret generic gal-question-secrets \
  --from-literal=NUXT_ADMIN_USERNAME="$ADMIN_USERNAME" \
  --from-literal=NUXT_ADMIN_PASSWORD="$ADMIN_PASSWORD" \
  --from-literal=NUXT_SOURCE_SALT="$SOURCE_SALT" \
  --dry-run=client -o yaml | kubectl apply -f -

kubectl -n "$NS" rollout restart deploy/gal-question
kubectl -n "$NS" rollout status deploy/gal-question --timeout=300s
kubectl -n "$NS" get pod,svc,pvc

echo "==> 經 NodePort 驗證"
for i in $(seq 1 15); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "http://127.0.0.1:${APP_NODEPORT}/api/health" || true)
  [[ "$code" == "200" ]] && { echo "  nodeport ${APP_NODEPORT} -> 200"; exit 0; }
  sleep 2
done
echo "  NodePort 不可達（最後狀態 ${code}），檢查 NetworkPolicy 的 NODE_CIDR 與 Service" >&2
exit 1
