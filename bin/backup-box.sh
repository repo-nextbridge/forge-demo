#!/usr/bin/env bash
# THE BOX BACKS ITSELF UP — every night, ON the box, by its own timer (deploy/systemd/forge-backup.*).
#
#   bash bin/backup-box.sh          dump, archive, copy the secrets, hand the lot to restic, clean up
#   bash bin/backup-box.sh --plan   say what it would carry and where; touch nothing
#
# Runs on the deployed box, which has bash, docker and python3 but NO node (bin/remote-box.sh) — so this file
# is plain bash, and everything node knows (the STATE list, the dispositions) is pinned here and kept equal to
# its source by bin/backup-box.guard.mjs.
#
# ── WHAT A NIGHT CARRIES — the raw material of a gold, not a gold ──────────────────────────────────────────
#
#   db.dump              pg_dump -Fc of the box's database                   (STATE: dump)
#   counts.tsv           an exact row count of every table, taken right after — the restore proof compares
#   migrations.txt       the migrations the database had applied
#   vol-<v>.tar          every STATE volume whose disposition is ARCHIVE, when the box has it (media under the
#                        local driver; under s3 the photographs live in the bucket, not here)
#   forge.lock           what the box ran
#   env.full, secrets.full   the box's WHOLE `.env` and `.secrets`. A gold carries only the PAIR (the names the
#                        birth minted); a disaster needs every secret — the vault key above all: a database
#                        restored without it holds payment credentials nobody can read.
#   SHA256SUMS
#
# ⛔ IT DOES NOT CALL `bin/snapshot.sh take`, and that is deliberate: `take` points `gold/LATEST` at what it
# took, and `bin/demo-reset.sh` restores LATEST. A nightly take of a public admin's dirty state would become the
# state the weekly reset goes BACK to. This file never writes under `gold/`.
#
# ── WHERE IT GOES, AND WITH WHAT IDENTITY ──────────────────────────────────────────────────────────────────
#
# `.env` names the restic repository (FORGE_BACKUP_REPOSITORY, from deploy/<env>.env) and the series
# (FORGE_BACKUP_TAG). The box's secrets (env-source.sh → `secret`) hold the repository password and an HMAC key
# of a WRITE-ONLY identity: it can create and read, and delete only stale `locks/`. Retention and prune run
# elsewhere, from an identity this box never holds — a box that can delete its backups can lose them with
# itself. See docs/operations/backup-box.md.
#
# ⚠️ THE WINDOW. A dump taken while the weekly cycle reborns the box would be a half-seeded database. The cycle
# runs from the operator's machine and its lock lives there, invisible from here — so the timer is set clear of
# the cycle's window, and the cycle's own window is the thing to move if it ever grows into this one.
#
# Exit: 0 backed up · 1 a step failed (named) · 2 refused before touching anything.

set -uo pipefail
TAG='[backup-box]'
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BOX_DIR="${FORGE_BACKUP_BOX_DIR:-$HERE}"

refuse() { printf '%s ⛔ %s\n' "$TAG" "$*" >&2; exit 2; }
die() { printf '%s ⛔ %s\n' "$TAG" "$*" >&2; exit 1; }
say() { printf '%s %s  (+%ss)\n' "$TAG" "$*" "$SECONDS" >&2; }

PLAN=0
case "${1:-}" in
  '') ;;
  --plan) PLAN=1 ;;
  -h | --help) sed -n '2,6p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) refuse "unknown argument $1 — usage: bash bin/backup-box.sh [--plan]" ;;
esac

cd "$BOX_DIR" || refuse "the box directory $BOX_DIR does not exist"

# ── WHAT IS STATE — pinned copies of the answers node gives (bin/snapshot-pair.mjs STATE_DISPOSITION) ──────
# bin/backup-box.guard.mjs fails the day either list stops matching it.
DUMP_SERVICE=postgres
ARCHIVE_VOLUMES='media'

# The two questions bin/snapshot.sh asks of the database, character for character (the guard compares them).
# shellcheck disable=SC2016
COUNTS_SQL="select table_schema || '.' || table_name || E'\t' ||
  (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text
from information_schema.tables
where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')
order by 1;"
MIGRATIONS_SQL="select 'system/' || name from forge_control._system_migrations
union
select 'tenant/' || x::text from forge_control.tenant t,
  lateral unnest(xpath('/table/row/name/text()', query_to_xml(format('select name from %I._migrations', t.schema_name), false, false, ''))) x
order by 1;"

env_declares() { # <VAR> → its last value in .env, quotes stripped (compose reads it the same way)
  local line
  line="$(grep "^$1=" .env 2>/dev/null | tail -n1)" || return 1
  [ -n "$line" ] || return 1
  line="${line#*=}"
  line="${line%\'}"; line="${line#\'}"; line="${line%\"}"; line="${line#\"}"
  printf '%s' "$line"
}

# ── REFUSALS FIRST — before a byte is written ──────────────────────────────────────────────────────────────
[ -f .env ] || refuse "no .env in $BOX_DIR — this is not a box directory"
[ -f forge.lock ] || refuse "no forge.lock in $BOX_DIR — a backup must say what the box ran"
[ -f .secrets ] || refuse "no .secrets in $BOX_DIR — the box's secrets are not in a file here, and a backup without the vault key restores a store whose payment credentials are unreadable. Teach this script the box's secret backend first."
REPOSITORY="$(env_declares FORGE_BACKUP_REPOSITORY)" || refuse "FORGE_BACKUP_REPOSITORY is not declared in .env (deploy/<env>.env) — where the backup goes is a decision, never a default"
SERIES="$(env_declares FORGE_BACKUP_TAG)" || refuse "FORGE_BACKUP_TAG is not declared in .env (deploy/<env>.env) — the tag is the series the retention counts"
PROJECT="${COMPOSE_PROJECT_NAME:-$(env_declares COMPOSE_PROJECT_NAME || basename "$BOX_DIR")}"
RESTIC="${RESTIC_BIN:-restic}"
STAGE="$BOX_DIR/backup/staging"

if [ "$PLAN" = 1 ]; then
  printf '%s PLAN — nothing is touched\n' "$TAG"
  printf '   box          %s   (compose project %s)\n' "$BOX_DIR" "$PROJECT"
  printf '   carries      %s dump · archive: %s · forge.lock · .env · .secrets\n' "$DUMP_SERVICE" "$ARCHIVE_VOLUMES"
  printf '   staged at    %s (removed after)\n' "$STAGE"
  printf '   to           %s   series %s\n' "$REPOSITORY" "$SERIES"
  exit 0
fi

command -v "$RESTIC" >/dev/null 2>&1 || refuse "no restic binary ($RESTIC) — install the pinned one (docs/operations/backup-box.md)"
command -v docker >/dev/null 2>&1 || refuse "no docker on PATH"

# The secrets, through the box's own accessor. Exported into THIS shell only, as env-source.sh is meant to be.
set -a
# shellcheck disable=SC1091
. ./env-source.sh >/dev/null || refuse "env-source.sh refused — its own message names the missing secret"
# shellcheck disable=SC1091
. ./bin/images-from-lock.sh >/dev/null || refuse "bin/images-from-lock.sh refused"
set +a
export COMPOSE_PROJECT_NAME="$PROJECT"
PASSWORD="$(secret forge-backup-restic-password 2>/dev/null)" && [ -n "$PASSWORD" ] ||
  refuse "the secret forge-backup-restic-password is missing — add it to the box's secrets"
KEY_ID="$(secret forge-backup-hmac-access-id 2>/dev/null)" && [ -n "$KEY_ID" ] ||
  refuse "the secret forge-backup-hmac-access-id is missing — the write-only identity's HMAC key"
KEY_SECRET="$(secret forge-backup-hmac-secret 2>/dev/null)" && [ -n "$KEY_SECRET" ] ||
  refuse "the secret forge-backup-hmac-secret is missing — the write-only identity's HMAC secret"

umask 077
PASSFILE="$(mktemp "${TMPDIR:-/tmp}/restic-pass.XXXXXX")" || die "could not create the password file"
cleanup() { rm -f "$PASSFILE"; rm -rf "$STAGE"; }
trap cleanup EXIT
printf '%s' "$PASSWORD" >"$PASSFILE"
unset PASSWORD

dc() { docker compose -f compose.yml -f compose.override.yml "$@"; }
psql_box() { dc exec -T "$DUMP_SERVICE" psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X -At -v ON_ERROR_STOP=1 -f -; }

# ── 1 · THE RAW MATERIAL ───────────────────────────────────────────────────────────────────────────────────
say "staging in $STAGE"
rm -rf "$STAGE"
mkdir -p "$STAGE" && chmod 700 "$BOX_DIR/backup" "$STAGE" || die "could not create $STAGE"

dc exec -T "$DUMP_SERVICE" pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc >"$STAGE/db.dump" ||
  die "pg_dump failed — is $DUMP_SERVICE up? Nothing was sent."
[ -s "$STAGE/db.dump" ] || die "pg_dump wrote nothing. Nothing was sent."
printf '%s\n' "$COUNTS_SQL" | psql_box >"$STAGE/counts.tsv" || die "the tables could not be counted. Nothing was sent."
printf '%s\n' "$MIGRATIONS_SQL" | psql_box >"$STAGE/migrations.txt" ||
  die "the migration ledger could not be read — not a migrated Forge database? Nothing was sent."
say "$DUMP_SERVICE · dump $(du -h "$STAGE/db.dump" | cut -f1) · $(wc -l <"$STAGE/counts.tsv") table(s) counted · $(wc -l <"$STAGE/migrations.txt") migration(s)"

for vol in $ARCHIVE_VOLUMES; do
  if docker volume inspect "${PROJECT}_$vol" >/dev/null 2>&1; then
    docker run --rm -v "${PROJECT}_$vol:/v:ro" -v "$STAGE:/g" alpine tar -C /v -cf "/g/vol-$vol.tar" . ||
      die "could not archive $vol. Nothing was sent."
    say "$vol · archive $(du -h "$STAGE/vol-$vol.tar" | cut -f1)"
  else
    say "$vol · absent on this box — recorded as absent"
  fi
done

cp forge.lock "$STAGE/forge.lock" && cp .env "$STAGE/env.full" && cp .secrets "$STAGE/secrets.full" ||
  die "could not copy the lock and the secrets. Nothing was sent."
printf 'box=%s\nproject=%s\ntaken=%s\n' "$BOX_DIR" "$PROJECT" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$STAGE/origin"
(cd "$STAGE" && sha256sum -- * >SHA256SUMS.tmp && mv SHA256SUMS.tmp SHA256SUMS) || die "could not write SHA256SUMS"

# ── 2 · RESTIC — the only gesture that leaves the box ──────────────────────────────────────────────────────
say "restic backup → $REPOSITORY (series $SERIES)"
RESTIC_REPOSITORY="$REPOSITORY" RESTIC_PASSWORD_FILE="$PASSFILE" \
  AWS_ACCESS_KEY_ID="$KEY_ID" AWS_SECRET_ACCESS_KEY="$KEY_SECRET" \
  "$RESTIC" backup --tag "$SERIES" --host "$PROJECT" "$STAGE" ||
  die "restic backup failed (above). The staged copy is removed; the next night tries again."
say "done"
