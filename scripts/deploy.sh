#!/usr/bin/env bash
# Deploy the working tree to the live `folio` container: src always, the editor dist with `dist`.
set -euo pipefail
cd "$(dirname "$0")/.."
docker cp src/. folio:/app/src/
if [ "${1:-}" = "dist" ]; then
  free -m | awk 'NR==2{print "free MB:", $7}'
  npm run gen >/dev/null
  NODE_OPTIONS=--max-old-space-size=3072 npx vite build --outDir dist-new --emptyOutDir >/dev/null 2>&1
  # The Library drawer's explorer is a separate bundle.
  npx vite build --config vite.assets.config.ts --outDir dist-new >/dev/null 2>&1
  docker cp dist-new/asset-explorer.js folio:/app/dist/asset-explorer.js
  docker cp dist-new/asset-explorer.css folio:/app/dist/asset-explorer.css
  docker cp folio:/app/dist/index.html dist-new/index.previous.html
  docker cp dist-new/assets/. folio:/app/dist/assets/
  docker cp dist-new/index.html folio:/app/dist/index.html
  grep -o "assets/index-[A-Za-z0-9_-]*\.js" dist-new/index.html | head -1
fi
docker restart folio >/dev/null
for i in $(seq 1 30); do
  c=$(docker exec folio sh -lc 'curl -s -o /dev/null -w "%{http_code}" localhost:3333/health' 2>/dev/null || true)
  [ "$c" = "200" ] && break; sleep 1
done
echo "$c"
