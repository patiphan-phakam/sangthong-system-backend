#!/usr/bin/env bash
# ยิง request ทดสอบ bridge ที่รันในเครื่อง — โหลด BRIDGE_API_KEY จาก .env ให้เอง
#   scripts/try.sh 'receipts?limit=1'          ใส่ key ให้อัตโนมัติ
#   scripts/try.sh --no-key 'echo?pi=1'        ไม่ใส่ key (ทดสอบ 401)
# ตัวเลือก curl อื่นใส่ต่อท้ายได้ เช่น -i
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source .env; set +a
BASE="${BRIDGE_BASE_URL:-http://localhost:4100/api/bridge}"
if [ "${1:-}" = "--no-key" ]; then shift; url="$BASE/$1"
else sep='?'; case "$1" in *\?*) sep='&';; esac; url="$BASE/$1${sep}key=$BRIDGE_API_KEY"; fi
shift
curl -sS --path-as-is "$@" "$url"; echo
