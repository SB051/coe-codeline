#!/bin/sh
# Daily: crontab -e ->  15 3 * * * /path/to/coe-codeline/scripts/backup.sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p backups
docker compose exec -T db pg_dump -U codeline codeline | gzip > "backups/codeline-$(date +%F-%H%M).sql.gz"
find backups -name '*.sql.gz' -mtime +14 -delete
