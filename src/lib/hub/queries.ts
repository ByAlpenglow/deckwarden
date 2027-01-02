/**
 * Hub data access (P2.4; game-scoped P4.4). Routing decision (the "M4
 * revisits" this header used to promise): each game keeps its own hub root —
 * /commanders → /c/[slug] for MTG, /leaders → /l/[slug] for OP — because the
 * vocabulary differs ("commander" is MTG-speak; OP players say "leader") and
 * the 4,012 existing /c/ URLs are live SEO surface that must not move.
 * Cross-game slug collisions are structurally dead regardless: ci_slug is
 * unique per game, and OP slugs embed the external key (leaderHubSlug).
 * Slug-taking loaders are game_id-parameterized; MTG-signal loaders
 * (staples, decks shelf, the popularity-ordered index) stay MTG-only by
 * construction and say so. Everything here reads card data only — hubs carry
 * no per-viewer state, which is what lets the pages be ISR-cached.
 *
 * Staples contract (cold-start rule): cards that FIT the leader's color
 * identity ((ci_mask & ~leaderCi) = 0), ranked by edhrec_rank popularity —
 * an honestly-good zero-corpus signal — excluding the leader itself, basic
 * lands (Forest is not advice), preview/removed cards, and anything with a
 * current unconditional banned/not_legal row for the leader format.
 */
import { and, asc, desc, eq, inArray, isNull, ne, sql, type SQL } from "drizzle-orm";

import { getDb, schema } from "@/db";
import { FORMAT_ID, GAME_ID, type GameCode } from "@/db/seed-data";
import { cacheCatalogRows } from "@/lib/cards/catalog-cache";
import {
  deckCollectionSelect,
  defaultPrintingJoin,
  type DeckCollectionRow,
} from "@/lib/decks/collections";
import { appliedMatch, type ColorMatch } from "@/lib/hub/color-filter";
import { META_LENS_LIMIT, META_LENS_MIN_LISTS, type MetaLens } from "@/lib/hub/meta-lens";
import { nameMatchCondition, nameMatchOrder, parseNameQuery } from "@/lib/search/name-match";

const {
  cardIdentities,
  cardPrintings,
  commanderCardStats,
  commanderStats,
  decks,
  legalities,
  users,
} = schema;

export type LeaderRow = typeof schema.cardIdentities.$inferSelect;

const SLUG_RE = /^[a-z0-9-]{1,60}$/;

/** Slug lookup within ONE game's namespace (ci_slug is unique per game). */
export async function loadLeaderBySlug(gameId: number, slug: string): Promise<LeaderRow | null> {
  if (!SLUG_RE.test(slug)) return null;
  const [leader] = await getDb()
    .select()
    .from(cardIdentities)
    .where(
      and(
        eq(cardIdentities.gameId, gameId),
        eq(cardIdentities.slug, slug),
        eq(cardIdentities.isLeaderCandidate, true),
      ),
    )
    .limit(1);
  return leader ?? null;
}

/**
 * Default printing (for the image); null for identities with no printings.
 * `hasBack` is the printing's second face (CARD-FLIP-HUB): the commander
 * hub's hero turns over when it has one. The other callers read the id and
 * the override and nothing else.
 */
export async function loadDefaultPrinting(cardIdentityId: string) {
  const [printing] = await getDb()
    .select({
      id: cardPrintings.id,
      imageOverride: cardPrintings.imageOverride,
      hasBack: cardPrintings.hasBack,
    })
    .from(cardPrintings)
    .where(and(eq(cardPrintings.cardIdentityId, cardIdentityId), eq(cardPrintings.isDefault, true)))
    .limit(1);
  return printing ?? null;
}

/** What a printing's image derives from (src/lib/cards/images.ts): its id and the rare override. */
export type DefaultPrinting = Pick<
  NonNullable<Awaited<ReturnType<typeof loadDefaultPrinting>>>,
  "id" | "imageOverride"
>;

/**
 * Default printings for many identities in ONE query (R5a) — the batched
 * sibling for callers that already hold full deck rows (/account, the mine
 * route); the collection queries join the printing instead. Ids the
 * database does not know are simply absent from the map.
 */
export async function loadDefaultPrintings(
  cardIdentityIds: readonly string[],
): Promise<Map<string, DefaultPrinting>> {
  const ids = [...new Set(cardIdentityIds)];
  const map = new Map<string, DefaultPrinting>();
  if (ids.length === 0) return map;
  const rows = await getDb()
    .select({
      cardIdentityId: cardPrintings.cardIdentityId,
      id: cardPrintings.id,
      imageOverride: cardPrintings.imageOverride,
    })
    .from(cardPrintings)
    .where(and(inArray(cardPrintings.cardIdentityId, ids), eq(cardPrintings.isDefault, true)));
  for (const row of rows)
    map.set(row.cardIdentityId, { id: row.id, imageOverride: row.imageOverride });
  return map;
}

/** The leader's own current unconditional status in the given format ('legal' when no row). */
export async function loadLeaderStatus(formatId: number, cardIdentityId: string): Promise<string> {
  const [row] = await getDb()
    .select({ status: legalities.status })
    .from(legalities)
    .where(
      and(
        eq(legalities.formatId, formatId),
        eq(legalities.cardIdentityId, cardIdentityId),
        isNull(legalities.effectiveTo),
        isNull(legalities.condition),
      ),
    )
    .limit(1);
  return row?.status ?? "legal";
}

export interface StapleRow {
  id: string;
  name: string;
  primaryType: string | null;
  costValue: number | null;
  ciMask: number;
  cheapestUsd: string | null;
  popularity: number | null;
}

export const STAPLES_LIMIT = 100;

export async function loadStaples(leader: { id: string; ciMask: number }): Promise<StapleRow[]> {
  // Any two commanders with the same colors share the ranking. Read one
  // spare to keep the shelf full after excluding the current commander.
  const candidates = await staplesForColors(leader.ciMask);
  return candidates.filter((card) => card.id !== leader.id).slice(0, STAPLES_LIMIT);
}

const staplesForColors = cacheCatalogRows(async (ciMask: number): Promise<StapleRow[]> => {
  return getDb()
    .select({
      id: cardIdentities.id,
      name: cardIdentities.name,
      primaryType: cardIdentities.primaryType,
      costValue: cardIdentities.costValue,
      ciMask: cardIdentities.ciMask,
      cheapestUsd: cardIdentities.cheapestUsd,
      popularity: cardIdentities.popularity,
    })
    .from(cardIdentities)
    .where(
      and(
        eq(cardIdentities.gameId, GAME_ID.mtg),
        eq(cardIdentities.isRemoved, false),
        eq(cardIdentities.isPreview, false),
        sql`${cardIdentities.popularity} IS NOT NULL`,
        // ::int disambiguates ~ (bitwise NOT) from ~ (regex) on the untyped param.
        sql`(${cardIdentities.ciMask} & ~${ciMask}::int) = 0`,
        sql`coalesce(${cardIdentities.attrs}->>'type_line', '') NOT LIKE '%Basic%'`,
        sql`NOT EXISTS (
          SELECT 1 FROM ${legalities} l
          WHERE l.card_identity_id = ${cardIdentities.id}
            AND l.format_id = ${FORMAT_ID.commander}
            AND l.effective_to IS NULL AND l.condition IS NULL
            AND l.status IN ('banned', 'not_legal'))`,
      ),
    )
    .orderBy(asc(cardIdentities.popularity), asc(cardIdentities.id))
    .limit(STAPLES_LIMIT + 1);
});

/** The tile row (R5a): the collection shape, so the shelf renders the same DeckTile as home. */
export type HubDeckRow = DeckCollectionRow;

export const HUB_DECKS_LIMIT = 10;

/**
 * "Decks with this commander" (P2.5 — the shelf P2.4 deliberately deferred).
 * Public decks whose command zone contains this leader, most-liked first,
 * recency as the tiebreak. Cold-start rule: callers render the shelf only
 * when this returns rows — an empty shelf is padding, not honesty. Community
 * data, but still zero per-viewer state, so hub ISR is untouched. Since R5a
 * the row carries the tile fields, the byline and the first leader's
 * default printing (one LEFT JOIN each, still one statement).
 */
export async function loadHubDecks(leaderId: string): Promise<HubDeckRow[]> {
  return getDb()
    .select(deckCollectionSelect)
    .from(decks)
    .leftJoin(users, eq(decks.userId, users.id))
    .leftJoin(cardPrintings, defaultPrintingJoin)
    .where(
      and(
        eq(decks.visibility, "public"),
        // Community decks only (W8a): precons get their own shelf in W8b.
        eq(decks.kind, "user"),
        // The decks_hub GIN index serves @> containment.
        sql`${decks.leaderIds} @> ARRAY[${leaderId}]::uuid[]`,
      ),
    )
    .orderBy(desc(decks.likesCount), desc(decks.updatedAt))
    .limit(HUB_DECKS_LIMIT);
}

export const HUB_PRECONS_LIMIT = 6;

/**
 * "Precons led by {commander}" (W8b, D7): official product lists whose
 * command zone contains this leader, newest release first (updated_at IS
 * the release date on kind='precon' rows — W8a). Same cold-start rule as
 * the community shelf: callers render it only when non-empty, ABOVE
 * "Decks with this commander". Public product data, zero viewer state —
 * hub ISR untouched.
 */
export async function loadHubPrecons(leaderId: string): Promise<HubDeckRow[]> {
  return getDb()
    .select(deckCollectionSelect)
    .from(decks)
    .leftJoin(users, eq(decks.userId, users.id))
    .leftJoin(cardPrintings, defaultPrintingJoin)
    .where(
      and(
        eq(decks.visibility, "public"),
        eq(decks.kind, "precon"),
        sql`${decks.leaderIds} @> ARRAY[${leaderId}]::uuid[]`,
      ),
    )
    .orderBy(desc(decks.updatedAt))
    .limit(HUB_PRECONS_LIMIT);
}

/** postgres.js row shape (snake_case); the index signature is drizzle's execute<T> constraint. */
type MetaLensRaw = Record<string, unknown> & {
  id: string;
  name: string;
  lists: number;
  top4: number;
  total_lists: number;
  set_count: number;
  since: string;
};

/**
 * "Most played with this commander" (P3.10, LATER row 34): the top cards by
 * settled top-16 lists, unioned across every commander set CONTAINING this
 * leader — a partner's pairings all count; a solo commander collapses to its
 * exact set. MTG-only by construction: commander_card_stats is the Topdeck
 * aggregate (P3.8), and commanders are excluded from their own lists at
 * ingest, so the leader never ranks itself. Query shape measured 2026-09-17:
 * the ~970-row commander_stats scan feeding the pair PK prefix (1.2ms / 286
 * buffers) beats a single @> scan over the 168k pair rows (21ms / 2507) —
 * one statement, once per hourly ISR render. Null when the union denominator
 * sits under META_LENS_MIN_LISTS: the section renders honest absence, never
 * a noisy share.
 */
export async function loadCommanderMetaLens(leaderId: string): Promise<MetaLens | null> {
  const rows = await getDb().execute<MetaLensRaw>(sql`
    WITH sets AS (
      SELECT leader_ids, lists, first_seen FROM ${commanderStats}
      WHERE leader_ids @> ARRAY[${leaderId}]::uuid[])
    SELECT ci.id, ci.name,
           sum(ccs.lists)::int AS lists, sum(ccs.top4)::int AS top4,
           (SELECT sum(lists)::int FROM sets) AS total_lists,
           (SELECT count(*)::int FROM sets) AS set_count,
           (SELECT min(first_seen)::text FROM sets) AS since
    FROM ${commanderCardStats} ccs
    JOIN sets s ON s.leader_ids = ccs.leader_ids
    JOIN ${cardIdentities} ci ON ci.id = ccs.card_identity_id
    GROUP BY ci.id, ci.name
    ORDER BY sum(ccs.lists) DESC, ci.name ASC
    LIMIT ${META_LENS_LIMIT}`);
  const list = [...rows];
  if (list.length === 0) return null;
  const { total_lists, set_count, since } = list[0];
  if (total_lists < META_LENS_MIN_LISTS) return null;
  return {
    rows: list.map((r) => ({ id: r.id, name: r.name, lists: r.lists, top4: r.top4 })),
    totalLists: total_lists,
    setCount: set_count,
    since,
  };
}

export interface LeaderIndexRow {
  id: string;
  name: string;
  slug: string | null;
  ciMask: number;
  costValue: number | null;
  popularity: number | null;
  cheapestUsd: string | null;
  /** The default printing (R5a): the image behind the index grid and the home shelf; null = none. */
  printingId: string | null;
  imageOverride: unknown;
}

export const LEADERS_PAGE_SIZE = 60;

/**
 * The index's color condition (COLOR-INCLUDES), null when no color is
 * picked. Exactly is the identity itself, the condition the index has always
 * sent. Including is every identity that holds all the mask's colors,
 * `(ci_mask & m) = m`, the card search's `including` (`search/translate.ts`).
 * A mask of 0 has no color to include and would match every row, so
 * `appliedMatch` (`./color-filter`) runs Colorless exactly whatever the
 * reader chose.
 */
export function leaderColorCondition(
  ciMask: number | null,
  ciMatch: ColorMatch = "exactly",
): SQL | null {
  if (ciMask === null) return null;
  return appliedMatch({ mask: ciMask, match: ciMatch }) === "including"
    ? // ::int types the bound mask for the bitwise & (the staples query's note on untyped parameters).
      sql`(${cardIdentities.ciMask} & ${ciMask}::int) = ${ciMask}::int`
    : eq(cardIdentities.ciMask, ciMask);
}

/**
 * Leader index page: popularity order (edhrec_rank asc = most played first;
 * unranked leaders sort last), optional color-identity filter, exact unless
 * `ciMatch` says including (COLOR-INCLUDES).
 * MTG-only by construction — popularity is an MTG signal (EDHREC), and the
 * OP index below deliberately doesn't pretend to have one. Since R5a the
 * default printing rides along (LEFT JOIN on cp_default_one — one row per
 * identity, still one statement) and `limit` lets the homepage shelf take
 * page 1's top six.
 */
export async function loadLeaderIndex(opts: {
  ciMask: number | null;
  /**
   * How `ciMask` is read (COLOR-INCLUDES; `./color-filter` holds the rule and
   * the URL, `leaderColorCondition` the SQL). "exactly", the default and
   * every caller's reading before the commander index's second mode: that
   * identity and no other. "including": every identity that holds all the
   * mask's colors. The page hands over the reader's choice as chosen;
   * Colorless runs exactly whatever this says.
   */
  ciMatch?: ColorMatch;
  page: number;
  limit?: number;
  /**
   * Name filter (W4; X2 REC-3: the shared ranked matcher). With a name the
   * list is the matcher's — classes 1–4 plus near misses from four
   * characters, in rank order, then play — so `atraxa praetors` and `kiki
   * jiki` find their commanders and the best match leads page 1. Page 2 of
   * a filtered list is rows 61–120 of that same order. Without a name the
   * order is the index's own: most played first.
   */
  q?: string;
}): Promise<LeaderIndexRow[]> {
  const conditions = [
    eq(cardIdentities.gameId, GAME_ID.mtg),
    eq(cardIdentities.isLeaderCandidate, true),
    eq(cardIdentities.isRemoved, false),
    sql`${cardIdentities.slug} IS NOT NULL`,
  ];
  const color = leaderColorCondition(opts.ciMask, opts.ciMatch);
  if (color) conditions.push(color);
  const nameQuery = parseNameQuery(opts.q);
  if (nameQuery) conditions.push(nameMatchCondition(nameQuery, "list"));
  return getDb()
    .select({
      id: cardIdentities.id,
      name: cardIdentities.name,
      slug: cardIdentities.slug,
      ciMask: cardIdentities.ciMask,
      costValue: cardIdentities.costValue,
      popularity: cardIdentities.popularity,
      cheapestUsd: cardIdentities.cheapestUsd,
      printingId: cardPrintings.id,
      imageOverride: cardPrintings.imageOverride,
    })
    .from(cardIdentities)
    .leftJoin(
      cardPrintings,
      and(eq(cardPrintings.cardIdentityId, cardIdentities.id), eq(cardPrintings.isDefault, true)),
    )
    .where(and(...conditions))
    .orderBy(
      ...(nameQuery
        ? nameMatchOrder(nameQuery)
        : [sql`${cardIdentities.popularity} ASC NULLS LAST`, asc(cardIdentities.name)]),
    )
    .limit(opts.limit ?? LEADERS_PAGE_SIZE)
    .offset((opts.page - 1) * LEADERS_PAGE_SIZE);
}

/** The homepage's Magic shelf (R5a): page 1's most-played commanders with their printings. */
export function loadTopCommanders(limit: number): Promise<LeaderIndexRow[]> {
  return loadLeaderIndex({ ciMask: null, page: 1, limit });
}

/**
 * "Surprise me" sampling width (W9c): Magic rolls uniformly inside the
 * SURPRISE_POOL most-played commanders — wide enough that two rolls
 * virtually never repeat, narrow enough that every surprise is a commander
 * people actually play.
 */
export const SURPRISE_POOL = 100;

/**
 * One random legal leader for "Surprise me" (W9c). Unlike loadLeaderIndex,
 * this DOES exclude banned/not-legal leaders (the staples NOT EXISTS shape) —
 * a surprise must be playable as rolled. Sampling follows the game's signal,
 * like the index orderings above: Magic uniformly inside the SURPRISE_POOL
 * most-played (popularity is an MTG signal), One Piece uniformly over all
 * legal leaders (the honest zero-signal roll). Slugged, non-preview
 * candidates only — the same set the hubs browse.
 */
export async function loadRandomLeaderId(game: GameCode, formatId: number): Promise<string | null> {
  const db = getDb();
  const conditions = [
    eq(cardIdentities.gameId, GAME_ID[game]),
    eq(cardIdentities.isLeaderCandidate, true),
    eq(cardIdentities.isRemoved, false),
    eq(cardIdentities.isPreview, false),
    sql`${cardIdentities.slug} IS NOT NULL`,
    sql`NOT EXISTS (
      SELECT 1 FROM ${legalities} l
      WHERE l.card_identity_id = ${cardIdentities.id}
        AND l.format_id = ${formatId}
        AND l.effective_to IS NULL AND l.condition IS NULL
        AND l.status IN ('banned', 'not_legal'))`,
  ];
  if (game === "mtg") {
    const pool = db
      .select({ id: cardIdentities.id })
      .from(cardIdentities)
      .where(and(...conditions, sql`${cardIdentities.popularity} IS NOT NULL`))
      .orderBy(asc(cardIdentities.popularity), asc(cardIdentities.name))
      .limit(SURPRISE_POOL)
      .as("pool");
    const [row] = await db
      .select({ id: pool.id })
      .from(pool)
      .orderBy(sql`random()`)
      .limit(1);
    return row?.id ?? null;
  }
  const [row] = await db
    .select({ id: cardIdentities.id })
    .from(cardIdentities)
    .where(and(...conditions))
    .orderBy(sql`random()`)
    .limit(1);
  return row?.id ?? null;
}

export interface OpLeaderIndexRow {
  id: string;
  name: string;
  slug: string | null;
  externalKey: string;
  colorsMask: number;
  attrs: unknown;
}

/** An index row plus its default printing (P4.9: the /leaders grid's small image). */
export interface OpLeaderIndexEntry extends OpLeaderIndexRow {
  printingId: string | null;
  imageOverride: unknown;
}

/**
 * OP leader index (P4.4): every slugged OP leader, name order — the honest
 * zero-signal ordering (popularity/prices are all-NULL for OP, and
 * external_key order interleaves EB/OP/P/ST prefixes, a poor "newest first"
 * proxy; LATER row 55 holds the release-date map). 142 rows today, no
 * pagination needed; exact colors_mask filter, /commanders' default reading
 * and the only one here (its including mode is not on /leaders; LATER row
 * 439) (colors_mask == ci_mask for OP by ingest contract). P4.9: the default
 * printing is LEFT JOINed, as on /commanders — still one statement.
 */
export async function loadOpLeaderIndex(opts: {
  colorsMask: number | null;
  /**
   * Name filter (W4 — /leaders parity with /commanders; X2 REC-3: the
   * shared ranked matcher, in rank order, then name and card number — One
   * Piece has no play signal). Without a name the order is A to Z.
   */
  q?: string;
}): Promise<OpLeaderIndexEntry[]> {
  const conditions = [
    eq(cardIdentities.gameId, GAME_ID.optcg),
    eq(cardIdentities.isLeaderCandidate, true),
    eq(cardIdentities.isRemoved, false),
    sql`${cardIdentities.slug} IS NOT NULL`,
  ];
  if (opts.colorsMask !== null) conditions.push(eq(cardIdentities.colorsMask, opts.colorsMask));
  const nameQuery = parseNameQuery(opts.q);
  if (nameQuery) conditions.push(nameMatchCondition(nameQuery, "list"));
  return getDb()
    .select({
      id: cardIdentities.id,
      name: cardIdentities.name,
      slug: cardIdentities.slug,
      externalKey: cardIdentities.externalKey,
      colorsMask: cardIdentities.colorsMask,
      attrs: cardIdentities.attrs,
      printingId: cardPrintings.id,
      imageOverride: cardPrintings.imageOverride,
    })
    .from(cardIdentities)
    .leftJoin(
      cardPrintings,
      and(eq(cardPrintings.cardIdentityId, cardIdentities.id), eq(cardPrintings.isDefault, true)),
    )
    .where(and(...conditions))
    .orderBy(
      ...(nameQuery
        ? nameMatchOrder(nameQuery)
        : [asc(cardIdentities.name), asc(cardIdentities.externalKey)]),
    );
}

/**
 * Same-name OP leaders (P4.4): the 17-Luffys problem as a feature — each hub
 * cross-links its namesakes so a searcher landing on the wrong Luffy finds
 * the right one. Callers render the block only when this returns rows.
 */
export async function loadOpLeaderSiblings(
  name: string,
  excludeId: string,
): Promise<OpLeaderIndexRow[]> {
  return getDb()
    .select({
      id: cardIdentities.id,
      name: cardIdentities.name,
      slug: cardIdentities.slug,
      externalKey: cardIdentities.externalKey,
      colorsMask: cardIdentities.colorsMask,
      attrs: cardIdentities.attrs,
    })
    .from(cardIdentities)
    .where(
      and(
        eq(cardIdentities.gameId, GAME_ID.optcg),
        eq(cardIdentities.isLeaderCandidate, true),
        eq(cardIdentities.isRemoved, false),
        eq(cardIdentities.name, name),
        ne(cardIdentities.id, excludeId),
        sql`${cardIdentities.slug} IS NOT NULL`,
      ),
    )
    .orderBy(asc(cardIdentities.externalKey));
}
