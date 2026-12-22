/**
 * robots.txt (P2.6).
 *
 * Caching intent: ISR, revalidate daily — the only dynamic piece is the card
 * sitemap chunk count (grows by a few thousand URLs a year), and a day-stale
 * chunk list at worst hides the newest cards from discovery for a day.
 *
 * Disallows are the non-content surfaces: APIs, the editor (/decks/*), the
 * account page and the collection page (COLLECTION-PAGE: signed-in only,
 * one player's cards; a crawler would only ever meet its sign-in buttons).
 * Share pages (/d, /f) stay crawlable — private/unlisted
 * ones carry noindex metadata instead, so crawlers can fetch and then drop
 * them rather than indexing bare disallowed URLs.
 *
 * Name only bulk crawlers. Search engines, link previews and fetches
 * requested by a person keep the general rules. A named group replaces
 * the wildcard rules for that product token (RFC 9309).
 */
import { and, count, eq, inArray } from "drizzle-orm";
import type { MetadataRoute } from "next";

import { getDb, schema } from "@/db";
import { GAME_ID } from "@/db/seed-data";
import { notTokenSql } from "@/lib/cards/tokens-sql";
import { absUrl, CARDS_SITEMAP_CHUNK } from "@/lib/seo/site";

export const revalidate = 86400;

// Meta's indexer triggers speculative navigation across card lists.
// Keep facebookexternalhit and Meta-ExternalFetcher available for shared links.
const BULK_CRAWLERS = [
  "Reflectionbot",
  "ClaudeBot",
  "GPTBot",
  "Meta-WebIndexer",
  "Meta-ExternalAgent",
];

export default async function robots(): Promise<MetadataRoute.Robots> {
  const [{ n }] = await getDb()
    .select({ n: count() })
    .from(schema.cardIdentities)
    // Must mirror cards/sitemap.ts's scope (MTG + OP since P4.4, tokens out
    // since DECK-TOKENS) or the chunk count here drifts from the chunks that
    // actually exist.
    .where(
      and(
        inArray(schema.cardIdentities.gameId, [GAME_ID.mtg, GAME_ID.optcg]),
        eq(schema.cardIdentities.isRemoved, false),
        notTokenSql(schema.cardIdentities.attrs),
      ),
    );
  const chunks = Math.max(1, Math.ceil(n / CARDS_SITEMAP_CHUNK));

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/decks/", "/account", "/collection"],
      },
      { userAgent: BULK_CRAWLERS, disallow: "/" },
    ],
    sitemap: [
      absUrl("/sitemap.xml"),
      absUrl("/c/sitemap.xml"),
      absUrl("/l/sitemap.xml"),
      ...Array.from({ length: chunks }, (_, i) => absUrl(`/cards/sitemap/${i}.xml`)),
    ],
  };
}
