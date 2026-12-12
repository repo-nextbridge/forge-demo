#!/usr/bin/env bash
# THE BOX'S BACKUP, RESTORED AND ASKED WHAT IT HOLDS — monthly, on a clean machine (the BRIX bench), never on
# the box itself. A backup nobody has restored is a hope.
#
#   bash bin/backup-restore-proof.sh [--snapshot <id|latest>] [--max-age-hours 36] [--min-products 100] [--sample 12]
#
# ENVIRONMENT — the same repository the box writes, read with ANY identity that may read it:
#   RESTIC_REPOSITORY      e.g. gs:<bucket>:/demo-prod (gcloud credentials) or the box's s3: URL (HMAC)
#   RESTIC_PASSWORD_FILE   the repository's password, in a file
#   FORGE_BACKUP_TAG       the series (default: the one deploy/prod.env declares)
#   RESTIC_BIN             the restic binary (default `restic`)
#
# ── WHAT IT PROVES, AND WHY "A FILE CAME BACK" IS NOT ON THE LIST ─────────────────────────────────────────
#
#   1 · RECENT      the latest snapshot of the series is younger than --max-age-hours: the box's timer runs
#   2 · WHOLE       every file matches the SHA256SUMS the box wrote before sending
#   3 · RESTORABLE  the dump goes into an EMPTY postgres of the image the box runs, `pg_restore --exit-on-error`
#   4 · THE SAME    an exact count of every table equals the count the box took right after its dump
#   5 · A SHOP      products ≥ --min-products, image references > 0 — a database with no catalogue restores
#                   "successfully" too, and a 200 with the shop empty is still a 200
#   6 · PHOTOGRAPHS a random sample of image references is FETCHED at the box's public media base: 200, an
#                   image content type, bytes. The photographs live in the media bucket, not in this backup —
#                   so the proof is that what the restored database points at still exists
#   7 · THE KEY     the box's secrets came along, the vault key among them (named, never printed): a database
#                   restored without it holds payment credentials nobody can read
#
# The restored database lives in a throwaway container with no published port, and dies with the run. A full
# bench restore (the stack up on the restored data, then bin/prove-shop.mjs against it) is the next rung;
# docs/operations/backup-box.md says how.
#
# Exit: 0 proven · 1 a proof failed (named) · 2 refused before starting.

set -uo pipefail
TAG='[restore-proof]'
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$HERE" || exit 2

refuse() { printf '%s ⛔ %s\n' "$TAG" "$*" >&2; exit 2; }
fail() { printf '\n%s ✖ %s\n' "$TAG" "$*" >&2; exit 1; }
pass() { printf '%s ✔ %s\n' "$TAG" "$*" >&2; }

SNAPSHOT=latest MAX_AGE_H=36 MIN_PRODUCTS=100 SAMPLE=12
while [ $# -gt 0 ]; do
  case "$1" in
    --snapshot) SNAPSHOT="${2:?--snapshot needs an id}"; shift ;;
    --max-age-hours) MAX_AGE_H="${2:?}"; shift ;;
    --min-products) MIN_PRODUCTS="${2:?}"; shift ;;
    --sample) SAMPLE="${2:?}"; shift ;;
    -h | --help) sed -n '2,6p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) refuse "unknown option $1" ;;
  esac
  shift
done

RESTIC="${RESTIC_BIN:-restic}"
command -v "$RESTIC" >/dev/null 2>&1 || refuse "no restic binary ($RESTIC)"
for c in docker jq curl sha256sum; do command -v "$c" >/dev/null 2>&1 || refuse "$c is required"; done
[ -n "${RESTIC_REPOSITORY:-}" ] || refuse "RESTIC_REPOSITORY is not set"
[ -n "${RESTIC_PASSWORD_FILE:-}" ] && [ -r "$RESTIC_PASSWORD_FILE" ] || refuse "RESTIC_PASSWORD_FILE is not set or unreadable"
unset RESTIC_PASSWORD
SERIES="${FORGE_BACKUP_TAG:-$(sed -n 's/^FORGE_BACKUP_TAG=//p' deploy/prod.env | tail -1)}"
[ -n "$SERIES" ] || refuse "no series: FORGE_BACKUP_TAG is unset and deploy/prod.env declares none"
PG_IMAGE="$(awk '/^  postgres:/{p=1;next} p&&/^    image:/{print $2; exit}' compose.yml)"
[ -n "$PG_IMAGE" ] || refuse "could not read the postgres image from compose.yml"
# The counting question, read out of the script that asked it on the box — one text, never a copy.
COUNTS_SQL="$(sed -n '/^COUNTS_SQL="/,/;"$/p' bin/backup-box.sh | sed '1s/^COUNTS_SQL="//; $s/"$//')"
[ -n "$COUNTS_SQL" ] || refuse "could not read COUNTS_SQL out of bin/backup-box.sh"

work="$(mktemp -d)"
PG="forge-restore-proof-$$"
cleanup() { docker rm -f "$PG" >/dev/null 2>&1; rm -rf "$work"; }
trap cleanup EXIT

# ── 1 · RECENT ─────────────────────────────────────────────────────────────────────────────────────────────
if [ "$SNAPSHOT" = latest ]; then
  json="$("$RESTIC" snapshots --json --latest 1 --tag "$SERIES")" || fail "restic could not list the series $SERIES"
  json="$(jq -c 'sort_by(.time) | last | [.]' <<<"$json")"
else
  json="$("$RESTIC" snapshots --json "$SNAPSHOT")" || fail "restic could not find snapshot $SNAPSHOT"
fi
id="$(jq -r '.[0].id // empty' <<<"$json")"
[ -n "$id" ] || fail "no snapshot in series $SERIES — the box has never backed up, or the tag is wrong"
taken="$(jq -r '.[0].time' <<<"$json")"
path="$(jq -r '.[0].paths[0]' <<<"$json")"
age_h=$(( ( $(date -u +%s) - $(date -u -d "$taken" +%s) ) / 3600 ))
[ "$SNAPSHOT" != latest ] || [ "$age_h" -le "$MAX_AGE_H" ] ||
  fail "1 RECENT — the latest snapshot is ${age_h} h old (limit ${MAX_AGE_H} h): the box's timer is not running"
pass "1 RECENT      snapshot $(jq -r '.[0].short_id' <<<"$json") of $taken (${age_h} h old) from $(jq -r '.[0].hostname' <<<"$json")"

# ── 2 · WHOLE ──────────────────────────────────────────────────────────────────────────────────────────────
raw="$work/raw"
"$RESTIC" restore "$id:$path" --target "$raw" >/dev/null || fail "restic restore failed"
[ -f "$raw/SHA256SUMS" ] || fail "2 WHOLE — the snapshot has no SHA256SUMS"
(cd "$raw" && sha256sum --quiet -c SHA256SUMS) || fail "2 WHOLE — a file does not match the sums the box wrote"
pass "2 WHOLE       $(wc -l <"$raw/SHA256SUMS") file(s) match their sums · dump $(du -h "$raw/db.dump" | cut -f1)"

# ── 3 · RESTORABLE ─────────────────────────────────────────────────────────────────────────────────────────
docker run -d --name "$PG" --tmpfs /var/lib/postgresql:rw -e POSTGRES_PASSWORD=proof -e POSTGRES_DB=forge "$PG_IMAGE" >/dev/null ||
  fail "3 RESTORABLE — could not start $PG_IMAGE"
for _ in $(seq 1 60); do docker exec "$PG" pg_isready -h 127.0.0.1 -U postgres -d forge >/dev/null 2>&1 && break; sleep 1; done
docker exec "$PG" pg_isready -h 127.0.0.1 -U postgres -d forge >/dev/null 2>&1 || fail "3 RESTORABLE — postgres never became ready"
docker exec -i "$PG" pg_restore -U postgres -d forge --no-owner --no-acl --exit-on-error <"$raw/db.dump" ||
  fail "3 RESTORABLE — pg_restore failed on an empty $PG_IMAGE"
pass "3 RESTORABLE  pg_restore into an empty $PG_IMAGE, --exit-on-error"
psql_proof() { docker exec -i "$PG" psql -U postgres -d forge -X -At -v ON_ERROR_STOP=1 -f -; }

# ── 4 · THE SAME ───────────────────────────────────────────────────────────────────────────────────────────
printf '%s\n' "$COUNTS_SQL" | psql_proof >"$work/counts.restored" || fail "4 THE SAME — the restored tables could not be counted"
if ! diff -u "$raw/counts.tsv" "$work/counts.restored" >"$work/counts.diff"; then
  head -20 "$work/counts.diff" >&2
  fail "4 THE SAME — the restored row counts differ from the ones the box took"
fi
pass "4 THE SAME    $(wc -l <"$work/counts.restored") table(s), every row count equal to the box's"

# ── 5 · A SHOP ─────────────────────────────────────────────────────────────────────────────────────────────
products="$(awk -F'\t' '$1 ~ /\.product$/ {s += $2} END {print s + 0}' "$work/counts.restored")"
schemas="$(awk -F'\t' '$1 ~ /\.media_ref$/ && $2 > 0 {sub(/\.media_ref$/, "", $1); print $1}' "$work/counts.restored")"
images=0
for s in $schemas; do
  n="$(printf "select count(*) from \"%s\".media_ref where kind = 'image';\n" "$s" | psql_proof)" || fail "5 A SHOP — could not count images in $s"
  images=$((images + n))
done
[ "$products" -ge "$MIN_PRODUCTS" ] || fail "5 A SHOP — $products product(s), below the floor of $MIN_PRODUCTS: the backup restores an empty shop"
[ "$images" -gt 0 ] || fail "5 A SHOP — no image reference at all: a catalogue without photographs"
pass "5 A SHOP      $products product(s) · $images image reference(s) across $(wc -w <<<"$schemas") tenant(s)"

# ── 6 · PHOTOGRAPHS ────────────────────────────────────────────────────────────────────────────────────────
base="$(grep '^FORGE_MEDIA_BASE_URL=' "$raw/env.full" | tail -1 | cut -d= -f2- | tr -d "'\"")"
[ -n "$base" ] || fail "6 PHOTOGRAPHS — the box declares no FORGE_MEDIA_BASE_URL: every photograph would be a placeholder"
union=''
for s in $schemas; do
  union="${union:+$union union all }select provider_key from \"$s\".media_ref where kind = 'image'"
done
mapfile -t keys < <(printf 'select provider_key from (%s) k order by random() limit %d;\n' "$union" "$SAMPLE" | psql_proof)
[ "${#keys[@]}" -gt 0 ] || fail "6 PHOTOGRAPHS — no key to sample"
served=0
for k in "${keys[@]}"; do
  url="${base%/}/${k#/}"
  read -r code ctype size < <(curl -sS -o /dev/null --max-time 20 -w '%{http_code} %{content_type} %{size_download}\n' "$url" 2>/dev/null || echo "000 - 0")
  if [ "$code" = 200 ] && [[ "$ctype" == image/* ]] && [ "${size%.*}" -gt 0 ]; then
    served=$((served + 1))
  else
    printf '   not served: %s → %s %s %s\n' "$url" "$code" "$ctype" "$size" >&2
  fi
done
[ "$served" -eq "${#keys[@]}" ] || fail "6 PHOTOGRAPHS — $served of ${#keys[@]} sampled photograph(s) served at $base"
pass "6 PHOTOGRAPHS ${served}/${#keys[@]} sampled at $base: 200, image/*, bytes"

# ── 7 · THE KEY ────────────────────────────────────────────────────────────────────────────────────────────
grep -q '^forge-vault-key=.' "$raw/secrets.full" 2>/dev/null ||
  fail "7 THE KEY — the box's secrets did not come along with the vault key"
pass "7 THE KEY     the box's secrets came along ($(grep -c '=' "$raw/secrets.full") line(s)), the vault key among them"

printf '\n%s PROVEN — series %s restores into a clean database, the same, with its shop and its photographs.\n' "$TAG" "$SERIES" >&2
