#!/usr/bin/env bash
# 在部署主機上建映像並匯入 k3s containerd（叢集沒有 registry）。
# better-sqlite3 是原生模組，在目標架構上直接建最快也最可靠。
#   ./deploy/k3s/scripts/build-image.sh <tag>
set -euo pipefail
IMAGE_TAG="${1:?用法: $0 <image-tag>}"
IMAGE="gal-question:${IMAGE_TAG}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"

echo "==> 建置 ${IMAGE}"
docker build --pull --platform linux/amd64 --provenance=false --sbom=false -t "$IMAGE" "$REPO_ROOT"

echo "==> 匯入 k3s containerd（需要 sudo）"
if ! sudo -n true 2>/dev/null && [ ! -t 0 ]; then
  echo "映像已建好，但匯入需要 sudo 密碼。請用 ssh -t 連線再跑一次（映像已快取，很快）。" >&2
  exit 1
fi
docker save "$IMAGE" | sudo k3s ctr images import -
sudo k3s ctr images ls -q | grep -qF "$IMAGE" || { echo "匯入後找不到 ${IMAGE}" >&2; exit 1; }
echo "完成：${IMAGE}"
