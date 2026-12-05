#!/usr/bin/env bash
# 例行更新：拉程式碼 → 備份資料庫 → 建映像 → 遞增 tag → 部署 → 驗收。
# 在部署主機上、專案根目錄，用有 tty 的連線執行（匯入映像要 sudo 密碼）：
#   ssh -t <主機> 'cd ~/tw-gal-question && ./deploy/k3s/scripts/update.sh'
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_ROOT="$(cd "$HERE/../.." && pwd)"
NS=gal-question
ENV_FILE="$HERE/deploy.env"
export KUBECONFIG="${KUBECONFIG:-$HOME/.kube/config}"
cd "$REPO_ROOT"

echo "==> git pull"
git pull --ff-only

TAG="$(date +%Y%m%d-%H%M)-$(git rev-parse --short HEAD)"

echo "==> 備份 SQLite（pod 還在跑才做）"
if kubectl -n "$NS" get deploy/gal-question >/dev/null 2>&1; then
  mkdir -p "$HOME/backups/gal-question"
  out="$HOME/backups/gal-question/gal-question-$(date +%Y%m%d-%H%M%S).sqlite"
  # 用 SQLite 的線上備份 API，寫入中也能拿到一致的快照
  kubectl -n "$NS" exec deploy/gal-question -- node -e "
    const D=require('/app/.output/server/node_modules/better-sqlite3');
    new D(process.env.NUXT_DATABASE_PATH,{readonly:true}).backup('/tmp/backup.sqlite').then(()=>console.log('ok'))"
  kubectl -n "$NS" exec deploy/gal-question -- cat /tmp/backup.sqlite > "$out"
  kubectl -n "$NS" exec deploy/gal-question -- rm -f /tmp/backup.sqlite
  echo "  -> $out ($(du -h "$out" | cut -f1))"
  ls -1t "$HOME/backups/gal-question"/*.sqlite | tail -n +31 | xargs -r rm -f
fi

"$HERE/scripts/build-image.sh" "$TAG"

sed -i.bak -E "s/^IMAGE_TAG=.*/IMAGE_TAG=${TAG}/" "$ENV_FILE" && rm -f "$ENV_FILE.bak"
"$HERE/scripts/deploy.sh"

set -a; source "$ENV_FILE"; set +a
echo "==> 對外驗收"
code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "https://${APP_HOST}/api/health" || true)
echo "  https://${APP_HOST}/api/health -> ${code}"
for h in ${NEIGHBOR_HOSTS:-}; do
  echo "  鄰居 ${h} -> $(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "https://${h}/" || true)"
done
echo "完成：${TAG}"
