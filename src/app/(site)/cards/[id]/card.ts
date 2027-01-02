/**
 * The card page's one lookup (P2.6, extracted in R6): React `cache` dedupes
 * it across the segment layout (the 404 gate above the loading boundary),
 * generateMetadata and the page within a request. The queries are P2.6's,
 * moved verbatim.
 */
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { cache } from "react";

import { getDb, schema } from "@/db";
import { retryRead } from "@/db/retry-read";
import { cacheCatalogRows } from "@/lib/cards/catalog-cache";

const { cardIdentities, cardPrintings, sets, formats, legalities } = schema;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const formatsForGame = cacheCatalogRows(async (gameId) =>
  getDb().select().from(formats).where(eq(formats.gameId, gameId)).orderBy(asc(formats.id)),
);

async function loadCard(id: string) {
  if (!UUID_RE.test(id)) return null;
  const db = getDb();
  const [identity] = await db.select().from(cardIdentities).where(eq(cardIdentities.id, id));
  if (!identity) return null;

  const [printings, formatRows, legalityRows] = await Promise.all([
    db
      .select({
        id: cardPrintings.id,
        setCode: sets.code,
        setName: sets.name,
        collectorNumber: cardPrintings.collectorNumber,
        rarity: cardPrintings.rarity,
        releasedAt: cardPrintings.releasedAt,
        isDefault: cardPrintings.isDefault,
        hasBack: cardPrintings.hasBack,
        prices: cardPrintings.prices,
        imageOverride: cardPrintings.imageOverride,
      })
      .from(cardPrintings)
      .innerJoin(sets, eq(sets.id, cardPrintings.setId))
      // Removed printings don't exist for the gallery (W5) — the counts and
      // rows here must match what /api/cards/[id]/printings serves.
      .where(and(eq(cardPrintings.cardIdentityId, id), eq(cardPrintings.isRemoved, false)))
      .orderBy(desc(cardPrintings.releasedAt)),
    formatsForGame(identity.gameId),
    db
      .select({ formatId: legalities.formatId, status: legalities.status })
      .from(legalities)
      .where(
        and(
          eq(legalities.cardIdentityId, id),
          isNull(legalities.effectiveTo),
          isNull(legalities.condition),
        ),
      ),
  ]);

  // Default (displayed) printing first; stable sort keeps release order within groups.
  printings.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  return { identity, printings, formatRows, legalityRows };
}

// One DB lookup shared by the layout (the 404 gate, R6), generateMetadata and the page render (P2.6).
export const getCard = cache((id: string) => retryRead(() => loadCard(id)));
