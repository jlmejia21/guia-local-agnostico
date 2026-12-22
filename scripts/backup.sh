#!/usr/bin/env bash
# Backup de PostgreSQL: genera backups/guia_local_<fecha>.sql.gz y conserva 14 días.
# Añádelo a cron: 0 3 * * * cd /ruta/al/proyecto && ./scripts/backup.sh >> backups/backup.log 2>&1
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
[ -f .env.production ] || { echo "Falta .env.production" >&2; exit 1; }
set -a; source .env.production; set +a
mkdir -p backups
OUT="backups/guia_local_$(date +%Y%m%d_%H%M%S).sql.gz"
docker exec guia-local-agnostico-db pg_dump -U "${POSTGRES_USER:-guia}" "${POSTGRES_DB:-guia_local}" | gzip > "$OUT"
echo "Backup creado: $OUT ($(du -h "$OUT" | cut -f1))"
find backups -name 'guia_local_*.sql.gz' -mtime +14 -delete
