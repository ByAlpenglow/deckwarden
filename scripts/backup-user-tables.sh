#!/usr/bin/env bash
# Nightly user-table backup → Cloudflare R2 (plan §5). User decks are the one thing
# that can't be re-downloaded; card data never needs backing up (re-ingestable).
# A dump is a restore candidate only after both matching CSVs are in R2.
set -euo pipefail
umask 077
: "${DATABASE_URL:?DATABASE_URL required}"
: "${R2_ENDPOINT:?R2_ENDPOINT required}"
: "${R2_BUCKET:?R2_BUCKET required}"
: "${R2_ACCESS_KEY_ID:?R2_ACCESS_KEY_ID required}"
: "${R2_SECRET_ACCESS_KEY:?R2_SECRET_ACCESS_KEY required}"

# R2 uses region auto. Do not inherit the local AWS profile or runner region.
export AWS_REGION=auto AWS_DEFAULT_REGION=auto AWS_RETRY_MODE=standard AWS_MAX_ATTEMPTS=5
export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"

# pg_dump wants a real session — use the direct (non -pooler) host.
DIRECT_URL="${DATABASE_URL/-pooler./.}"

# `precon_products` (W8a): forks, likes and bookmarks reference precon deck
# ids — a restore without the product meta would orphan them and the next
# ingest would collide on public_id.
# `deck_games` (Y9a, migration 0018): the game journal — one row per logged
# game, cascading from decks; its `version` numbers point into deck_versions
# (no FK) and its opponents are external keys, so it restores as-is.
# `deck_baselines` (FIRST-LIST, migration 0022): a deck's first full list, one
# row per deck, cascading from decks. Its `cards` are identity ids, so a
# restore into a rebuilt corpus remaps them with the identity map, as it does
# deck_cards. The table shipped 2026-11-26 and joined this list 2026-12-08:
# dumps taken between those dates do not hold it.
# A table added to src/db/schema.ts has to be placed here or in the test's
# not-dumped list: src/lib/backups/user-tables.test.ts fails until it is.
USER_TABLES="users decks deck_folders deck_cards deck_versions deck_likes deck_bookmarks collections precon_products deck_games deck_baselines"
# Require every table. A successful partial dump would mask a missing migration.
ARGS=()
for t in $USER_TABLES; do ARGS+=("--table=public.$t"); done
STAMP=$(date -u +%Y%m%d-%H%M)
WORK=$(mktemp -d "${TMPDIR:-/tmp}/deckwarden-backup.XXXXXXXX")
trap 'rm -f "$WORK"/*.gz; rmdir "$WORK"' EXIT
FILE="deckwarden-user-tables-$STAMP.sql.gz"
pg_dump "$DIRECT_URL" --no-password --no-owner --no-privileges --strict-names "${ARGS[@]}" | gzip >"$WORK/$FILE"

# Identity map: card_identities.id is gen_random_uuid(), so a from-scratch
# rebuild (migrate + re-ingest) mints NEW identity ids — restored deck rows
# would dangle without this id → (game_id, external_key) remap key. Printings
# need no map (their id IS the scryfall card id); games/formats ids are fixed
# by seed. The restore-drill workflow verifies the map covers every deck ref.
MAP="deckwarden-identity-map-$STAMP.csv.gz"
psql "$DIRECT_URL" -X -w -v ON_ERROR_STOP=1 -c "COPY (SELECT id, game_id, external_key FROM card_identities) TO STDOUT WITH (FORMAT csv, HEADER)" | gzip >"$WORK/$MAP"

# Account links (P2.8, fired LATER row): the OAuth identity columns only, the
# same COPY-a-subset move as the identity map. Restoring `users` without these
# would leave sign-in to better-auth's email-based re-linking — or lock people
# out. Deliberately NOT a pg_dump of `accounts`: that would put OAuth
# access/refresh tokens at rest in R2. Restore = insert rows with fresh ids;
# tokens refresh on next sign-in. (Sessions stay excluded — people sign in
# again; `verifications` is short-lived OAuth state, worthless in a restore.)
LINKS="deckwarden-account-links-$STAMP.csv.gz"
psql "$DIRECT_URL" -X -w -v ON_ERROR_STOP=1 -c "COPY (SELECT issuer, account_id, provider_id, user_id FROM accounts) TO STDOUT WITH (FORMAT csv, HEADER)" | gzip >"$WORK/$LINKS"

gzip -t "$WORK/$FILE" "$WORK/$MAP" "$WORK/$LINKS"

upload() {
  local file="$1" actual
  aws s3 cp "$WORK/$file" "s3://$R2_BUCKET/pg/$file" --endpoint-url "$R2_ENDPOINT" --only-show-errors
  actual=$(aws s3api head-object --bucket "$R2_BUCKET" --key "pg/$file" --endpoint-url "$R2_ENDPOINT" --query ContentLength --output text)
  if [ "$actual" != "$(wc -c <"$WORK/$file" | tr -d '[:space:]')" ]; then
    echo "Backup size verification failed for $file" >&2
    return 1
  fi
}

# The drill looks for the newest dump. Publish that key last.
upload "$MAP"
upload "$LINKS"
upload "$FILE"
echo "Backup $STAMP complete. Verified all three uploads."
