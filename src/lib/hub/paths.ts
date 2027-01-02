/**
 * The public pages that embed deck rows from the ISR cache, and the one call
 * that refreshes them when a deck is withdrawn (the 2026-10-30 security
 * audit's hub record). /c/[slug]'s "Decks with this commander" shelf and the
 * core sitemap (src/app/sitemap.ts) use daily and hourly ISR respectively.
 * Past that window the first request can still get the previous page
 * while a background render runs (Next's stale-while-revalidate; the entry
 * stays servable until the route's `expire`, a year by default). Their
 * `visibility = 'public'` predicate is bound at render time, so a deck set
 * private, unlisted or deleted kept its name, byline, likes, bracket and share
 * link on a public, indexable page for the rest of that window while its own
 * share page answered 404 at once — against the privacy page's "deletion is
 * immediate on the live site".
 *
 * `revalidatePath` expires the tag every runtime render of a path stores with
 * its entry, so the NEXT request gets a blocking fresh render instead of the
 * stale copy (on Vercel the platform's ISR cache; on the standalone server
 * Next's own file-system cache). Called from the route handlers that move a
 * deck into or out of `public`, delete a public deck, or delete an account
 * (whose /u/ profile is a sitemap entry too). Magic hubs alone carry a shelf:
 * One Piece's /l/ pages render none, so a One Piece deck refreshes the
 * sitemap only. Never throws: a failed refresh is logged and the write that
 * already happened still answers. If individual slugs cannot be read,
 * expire the hub pattern instead. The nightly guest purge runs outside the server and
 * cannot call this (LATER.md fences it).
 */
import { inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { getDb, schema } from "@/db";
import { retryRead } from "@/db/retry-read";
import { GAME_ID } from "@/db/seed-data";

/** What a listing needs of a deck row: its game and its command zone. */
export interface DeckListingRef {
  gameId: number;
  leaderIds: readonly string[];
}

/**
 * Refresh every listing the given decks sat on: each Magic commander's hub
 * and the core sitemap. Returns the paths marked, for the callers' tests.
 */
export async function revalidateDeckListings(decks: readonly DeckListingRef[]): Promise<string[]> {
  return revalidatePaths(decks, ["/sitemap.xml"]);
}

/**
 * A public deck's command zone changed (a cards save or a version restore):
 * refresh the hubs of its old and new commanders, so the withdrawal refresh
 * above, which sees only the current ones, leaves no former hub listing it
 * (the 2026-11 security audit's run-2 hub record). The sitemap holds no
 * commander, so it is left alone. Nothing for a deck that isn't public or
 * whose leader set (order aside) didn't change — an ordinary autosave.
 *
 * `previousLeaderIds` are the leaders the writer read under its deck row
 * lock (lockDeckLeaders), never the ownership gate's: the gate reads the row
 * before the lock, so of two writers changing the commander at once the
 * later one would compare against a set the earlier one had already
 * replaced, and the hub the deck had just moved to would keep its tile
 * (LATER row 415).
 */
export async function revalidateCommandZoneChange(
  deck: { gameId: number; visibility: string },
  previousLeaderIds: readonly string[],
  savedLeaderIds: readonly string[],
): Promise<string[]> {
  if (deck.visibility !== "public") return [];
  const before = new Set(previousLeaderIds);
  const after = new Set(savedLeaderIds);
  if (before.size === after.size && [...after].every((id) => before.has(id))) return [];
  return revalidatePaths([{ gameId: deck.gameId, leaderIds: [...before, ...after] }], []);
}

async function revalidatePaths(
  decks: readonly DeckListingRef[],
  extra: readonly string[],
): Promise<string[]> {
  const paths = new Set<string>(extra);
  try {
    const leaderIds = [
      ...new Set(decks.filter((d) => d.gameId === GAME_ID.mtg).flatMap((d) => d.leaderIds)),
    ];
    if (leaderIds.length > 0) {
      try {
        const leaders = await retryRead(() =>
          getDb()
            .select({ slug: schema.cardIdentities.slug })
            .from(schema.cardIdentities)
            .where(inArray(schema.cardIdentities.id, leaderIds)),
        );
        for (const { slug } of leaders) if (slug) paths.add(`/c/${slug}`);
      } catch {
        // A failed lookup must not keep a withdrawn deck on its old hub.
        console.error("Commander slug lookup failed, expiring all commander hubs");
        paths.add("/c/[slug]");
      }
    }
    for (const path of paths) {
      if (path === "/c/[slug]") revalidatePath(path, "page");
      else revalidatePath(path);
    }
  } catch (err) {
    console.error("Deck listings could not be revalidated:", err);
  }
  return [...paths];
}
