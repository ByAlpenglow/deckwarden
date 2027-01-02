/**
 * /c/[slug] — the Commander hub page (P2.4, hub v1a).
 *
 * Cold-start rule (plan §1): everything here is honestly good with zero
 * users — staples ranked by Scryfall's edhrec_rank for the leader's color
 * identity, a curve computed from those staples, budget tiers from current
 * prices, and an editorial role template clearly labeled as a template.
 * No community shelves until community decks exist (P2.5+ decides that).
 *
 * Caching intent: ISR, revalidate daily. Changes to public deck visibility
 * invalidate the corresponding hub immediately (lib/hub/paths). Other
 * card data changes once nightly at ingest and the page has no per-viewer
 * state (the budget toggle filters client-side for exactly this reason).
 * Rendered on first request, then cached: generateStaticParams returns []
 * (~4k leaders would bloat the build for nothing), and that empty export
 * is what makes the revalidate real (LATER row 71).
 *
 * R5b (REDESIGN.md §2 "Hubs", G3): the accent band with the commander's
 * art-crop banner and its visible credit (R2's resolver — one Scryfall call
 * per printing per day, no database statement, nothing per viewer, so the
 * page stays ISR), the hero card overlapping it, and "Build with this
 * commander" (LATER's /c/ CTA row, fired) through the ?leader= seam.
 *
 * X3 (WAVE3.md D3): each combo row gains "Build around this combo" — the
 * same seam plus `combo` and the autofill latch — under the build CTA's
 * own gate. The CTA island itself is untouched (its anchors are pinned).
 *
 * U7b (WAVE5.md D8): every section opens with its serif h2 standing alone;
 * the one explainer sits under the first data section (the staples). The
 * lines that carry a count, a floor or a source (the Meta Lens, the combos,
 * the finishes) keep their words byte-identical — the smokes read them —
 * and sit under their block as a source line; the lines that restated their
 * heading (the template, the precons, the decks) are gone. The staples fold
 * at 25 inside StaplesTable, every row still in this HTML. The finishes
 * shelf reads the shared tournament formatters (LATER row 107).
 *
 * CARD-FLIP-HUB (2026-11-15): a commander whose default printing has a back
 * turns over in the hero (src/components/hub/hub-hero-flip.tsx). The server
 * HTML is the front, `priority`, and nothing about the back is in it; which
 * side is up lives on the client alone, so the page stays ISR. A hub without
 * a back renders the hero it always did, element for element.
 */
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ViewTransition } from "react";

import { CardImage } from "@/components/cards/card-image";
import { TiltSurface } from "@/components/cards/tilt-surface";
import { ComboList } from "@/components/combos/combo-list";
import { AnalyticsBlocks } from "@/components/deck/analytics-blocks";
import { DeckTile, DeckTileGrid } from "@/components/deck/deck-tile";
import { HubBuildCta } from "@/components/hub/hub-build-cta";
import { HubHeroFlip } from "@/components/hub/hub-hero-flip";
import { MetaLensTable } from "@/components/hub/meta-lens-table";
import { StaplesTable } from "@/components/hub/staples-table";
import { HERO_CARD_SHADOW, SurfaceHeader } from "@/components/surface-header";
import { retryRead } from "@/db/retry-read";
import { FORMAT_ID, GAME_ID } from "@/db/seed-data";
import { resolveCardArt } from "@/lib/cards/art";
import { embeddablePrintingImageUrl } from "@/lib/cards/images";
import { COMBOS_SHOWN, loadCombosForCard } from "@/lib/combos/queries";
import { comboDoorHref } from "@/lib/combos/view";
import { releasedLabel } from "@/lib/decks/precon-info";
import { rowPrinting, tileFromDeck } from "@/lib/decks/tiles";
import { ciPipsHtml } from "@/lib/games/colors";
import { getAdapter } from "@/lib/games/registry";
import type { CardData } from "@/lib/games/types";
import { MIN_EVENT_PLAYERS, TOP_PLACEMENT } from "@/lib/games/mtg/topdeck-map";
import { staplesCurveBlock } from "@/lib/hub/curve";
import { sinceLabel } from "@/lib/hub/meta-lens";
import {
  loadCommanderMetaLens,
  loadDefaultPrinting,
  loadHubDecks,
  loadHubPrecons,
  loadLeaderStatus,
  loadStaples,
  STAPLES_LIMIT,
} from "@/lib/hub/queries";
import { HERO_TILT_DEG } from "@/lib/motion/tilt";
import { breadcrumbJsonLd, JsonLd } from "@/lib/seo/jsonld";
import { TopFinishes } from "@/components/tournaments/top-finishes";
import { loadTopFinishes, TOP_FINISHES_SHOWN } from "@/lib/tournaments/queries";

export const revalidate = 86400;

// ISR needs this (LATER row 71, fired in R1b): `revalidate` alone renders on
// every request — Next treats a dynamic route as ISR only when
// generateStaticParams exists, and an empty array means "nothing at build
// time, everything on first request, then cached for `revalidate`". Looks
// unused; do not delete.
export function generateStaticParams() {
  return [];
}

// The 404 gate lives in ./layout.tsx (R6): one cached lookup, three readers.
import { getLeader } from "./leader";

export async function generateMetadata({ params }: PageProps<"/c/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const leader = await getLeader(slug);
  if (!leader) return { title: "Commander" };
  const title = `${leader.name} — Commander hub`;
  const description = `Staples, curve, budget picks, and combos for ${leader.name} Commander decks.`;
  return {
    title,
    description,
    alternates: { canonical: `/c/${slug}` },
    openGraph: { title, description, type: "website" },
    twitter: { card: "summary_large_image" },
  };
}

export default async function CommanderHubPage({ params }: PageProps<"/c/[slug]">) {
  const { slug } = await params;
  const leader = await getLeader(slug);
  if (!leader) notFound();

  const adapter = getAdapter("mtg");
  const [
    [printing, art],
    status,
    staples,
    combosData,
    hubDecks,
    hubPrecons,
    topFinishes,
    metaLens,
  ] = await Promise.all([
    // The banner's art (R5b): the default printing's crop through R2's
    // resolver, resolved alongside the reads — null without an artist.
    retryRead(() => loadDefaultPrinting(leader.id)).then(
      async (p) => [p, p ? await resolveCardArt(adapter, p.id) : null] as const,
    ),
    retryRead(() => loadLeaderStatus(FORMAT_ID.commander, leader.id)),
    retryRead(() => loadStaples(leader)),
    // Only combos a deck with THIS commander could actually run (CI fit).
    retryRead(() => loadCombosForCard(leader.id, { fitCiMask: leader.ciMask })),
    retryRead(() => loadHubDecks(leader.id)),
    retryRead(() => loadHubPrecons(leader.id)),
    retryRead(() => loadTopFinishes(GAME_ID.mtg, leader.id)),
    retryRead(() => loadCommanderMetaLens(leader.id)),
  ]);

  const tournamentsMeta = adapter.capabilities.tournaments;
  const card: CardData = {
    id: leader.id,
    name: leader.name,
    externalKey: leader.externalKey,
    primaryType: leader.primaryType,
    costValue: leader.costValue,
    colorsMask: leader.colorsMask,
    ciMask: leader.ciMask,
    isLeaderCandidate: leader.isLeaderCandidate,
    isPreview: leader.isPreview,
    cheapestUsd: leader.cheapestUsd === null ? null : Number(leader.cheapestUsd),
    popularity: leader.popularity,
    attrs: leader.attrs as Record<string, unknown>,
    legality: [],
  };
  const curve = staplesCurveBlock(staples);
  // The hero turns over when the default printing has a back (CARD-FLIP-HUB):
  // 119 of 4,144 commanders on the dev branch, 2026-11-14. The flag alone is
  // not enough: with no back address to show there is no control, and the
  // hero stays the image.
  const turning =
    printing?.hasBack && embeddablePrintingImageUrl(printing, "normal", "back") ? printing : null;

  return (
    <main id="main" className="max-w-browse mx-auto w-full flex-1 px-4 py-8" data-game="mtg">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Commanders", path: "/commanders" },
          { name: leader.name, path: `/c/${slug}` },
        ])}
      />
      <Link href="/commanders" className="text-muted-foreground text-sm hover:underline">
        <ArrowLeftIcon aria-hidden className="mr-1 inline size-4 align-[-0.2em]" />
        Commanders
      </Link>

      {/* The artwork header (R5b, G3): the accent band with the crop banner
          and its visible credit; the hero card overlaps its lower edge. */}
      <SurfaceHeader art={art} className="mt-4" />
      <div className="flex flex-col gap-6 md:flex-row md:gap-8">
        <TiltSurface maxDeg={HERO_TILT_DEG} className="relative -mt-24 shrink-0 md:-mt-28">
          {/* The tile on /commanders morphs into this card and back
              (VIEW-TRANSITIONS, 2026-11-02): one boundary per page, named
              like the grid's, so the names never collide. The card turns
              toward a fine pointer (CARD-TILT) and squares up on a press,
              so a click's morph starts from a square card. A printing with
              a back turns over (CARD-FLIP-HUB): HubHeroFlip brings that one
              boundary itself, around the box the card turns in, with Flip
              under it. Every other hub keeps the image alone, as it was. */}
          {turning ? (
            <HubHeroFlip
              name={`hub-card-${slug}`}
              printing={{ id: turning.id, imageOverride: turning.imageOverride }}
              alt={leader.name}
            />
          ) : (
            <ViewTransition name={`hub-card-${slug}`} share="morph" default="none">
              <CardImage
                src={printing ? embeddablePrintingImageUrl(printing, "normal") : null}
                alt={leader.name}
                width={488}
                height={680}
                priority
                className={`w-72 rounded-2xl ${HERO_CARD_SHADOW}`}
                fallback="No image"
              />
            </ViewTransition>
          )}
        </TiltSurface>

        <div className="min-w-0 flex-1 md:pt-4">
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="type-title">{leader.name}</h1>
            <span dangerouslySetInnerHTML={{ __html: ciPipsHtml(leader.ciMask) }} />
          </div>
          <p className="text-muted-foreground mt-1">
            {adapter.display.subtitle(card)}
            {leader.cheapestUsd !== null ? ` · from $${leader.cheapestUsd}` : ""}
          </p>
          {status !== "legal" && (
            <p className="mt-2 inline-block rounded-md bg-destructive/15 px-2 py-1 text-sm text-destructive">
              {status === "banned"
                ? "Banned in Commander, shown for reference"
                : "Not legal in Commander"}
            </p>
          )}
          <div className="mt-4 text-[0.95rem] leading-relaxed whitespace-pre-wrap">
            {adapter.display.bodyText(card)}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {/* Build with this commander (R5b — LATER's /c/ CTA row, fired):
                ?leader= carries the oracle id (external_key); resolve's pass 0
                seeds it into the draft's leader zone as state only, through
                the seam /l/ has used since P4.6. A banned or not-legal
                commander is shown for reference and gets no build action.
                W4: the island's server render is this exact anchor; a fresh
                pick intent adds "Use for '{deck}'" after hydration only. */}
            {status === "legal" && (
              <HubBuildCta
                game="mtg"
                leaderKey={leader.externalKey}
                label="Build with this commander"
                autofill={Boolean(adapter.recommend?.autofill)}
              />
            )}
            <Link href={`/cards/${leader.id}`} prefetch={false} className="text-sm underline">
              Card details, printings & prices
              <ArrowRightIcon aria-hidden className="ml-1 inline size-4 align-[-0.2em]" />
            </Link>
          </div>

          {adapter.hub && (
            <section aria-label="Deck template" className="mt-8">
              <h2 className="type-section">{adapter.hub.templateTitle}</h2>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {adapter.hub.roles.map((role) => (
                  <li key={role.label} className="rounded-lg border px-3 py-2">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium">{role.label}</span>
                      <span className="text-lg font-semibold tabular-nums">{role.count}</span>
                    </span>
                    {role.hint && (
                      <span className="text-muted-foreground block text-xs">{role.hint}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      <section aria-label="Staples" className="mt-10">
        <h2 className="type-section">Staples in these colors</h2>
        <p className="text-muted-foreground type-meta-multiline mt-0.5">
          The {STAPLES_LIMIT} cards that fit this color identity in the most EDHREC decklists
          (EDHREC rank via Scryfall).
        </p>
        {staples.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">
            No ranked staples for this color identity yet.
          </p>
        ) : (
          <StaplesTable
            staples={staples.map((s) => ({
              id: s.id,
              name: s.name,
              primaryType: s.primaryType,
              costValue: s.costValue,
              cheapestUsd: s.cheapestUsd,
            }))}
          />
        )}
      </section>

      {curve && (
        <section aria-label="Staples curve" className="mt-8 max-w-xl">
          <AnalyticsBlocks blocks={[curve]} />
        </section>
      )}

      {/* Meta Lens (P3.10): directly after staples + curve so the two card
          tables read generic → specific — color-identity staples by EDHREC
          rank, then THIS commander's measured tournament play. (Grouping
          with Top finishes was the alternative; rejected because the Topdeck
          attribution already rides this section itself, and the finishes
          shelf is event-level, not card-level.) Gated on real aggregate rows
          past the disclosed floor — cold-start honest absence. */}
      {tournamentsMeta && metaLens && (
        <section aria-label="Most played with this commander" className="mt-10">
          <h2 className="type-section">Most played with {leader.name}</h2>
          <MetaLensTable rows={metaLens.rows} totalLists={metaLens.totalLists} />
          {/* The source line (U7b): the words are byte-identical (hubs-smoke
              reads "ranked by lists played"); it now closes the block. */}
          <p className="text-muted-foreground type-meta-multiline mt-2">
            The {metaLens.rows.length} most-played cards in {metaLens.totalLists} settled top-
            {TOP_PLACEMENT} lists running {leader.name}
            {metaLens.setCount > 1 ? " (any pairing)" : ""} at competitive {MIN_EVENT_PLAYERS}+
            player events since {sinceLabel(metaLens.since)}, ranked by lists played. Competitive
            means most lists at the event hold four or more Game Changers. Top-4 counts shown for
            context. Results from{" "}
            <a
              href={tournamentsMeta.sourceHref}
              className="underline"
              rel="noreferrer"
              target="_blank"
            >
              {tournamentsMeta.sourceLabel}
            </a>
            .
          </p>
        </section>
      )}

      {/* Cold-start rule: both shelves render only with real rows — never padding. */}
      {adapter.capabilities.combos && combosData.total > 0 && (
        <section aria-label="Combos" className="mt-10">
          <h2 className="type-section">Combos with {leader.name}</h2>
          <ComboList
            combos={combosData.combos}
            combosMeta={adapter.capabilities.combos}
            anchorCardId={leader.id}
            // The combo door (X3, D3): only where "Build with this commander"
            // renders — a legal commander — and the adapter declares the
            // autofill sheet the door opens. Server HTML; the page stays ISR.
            buildHref={
              status === "legal" && adapter.recommend?.autofill
                ? (combo) => comboDoorHref("mtg", leader.externalKey, combo.externalKey)
                : undefined
            }
          />
          {/* The source line (U7b): byte-identical words (combos-smoke reads
              "most popular of N combos"), closing the block. */}
          <p className="text-muted-foreground type-meta-multiline mt-2">
            {combosData.total > COMBOS_SHOWN
              ? `The ${combosData.combos.length} most popular of ${combosData.total} combos (by EDHREC decklist count)`
              : `${combosData.total === 1 ? "One combo" : `${combosData.total} combos`}`}{" "}
            using this commander that fit its color identity, from{" "}
            {adapter.capabilities.combos.sourceLabel}.
          </p>
        </section>
      )}

      {/* Top finishes (P3.5): the shelf both hubs share (top-finishes.tsx); it
          renders nothing without rows. A partner pair names the other commander. */}
      {tournamentsMeta && (
        <TopFinishes
          finishes={topFinishes.finishes}
          total={topFinishes.total}
          shown={TOP_FINISHES_SHOWN}
          source={tournamentsMeta}
          floor={{ placement: TOP_PLACEMENT, players: MIN_EVENT_PLAYERS }}
          leaderNoun="commander"
          thirdResult="draws"
          partnerOf={leader.name}
          allHref={`/tournaments?leader=${slug}`}
        />
      )}

      {/* Precons ABOVE community decks (W8b, D7): official product lists
          whose command zone runs this commander. Renders only when
          non-empty (cold-start rule); tiles carry the release date, never
          "Updated". */}
      {hubPrecons.length > 0 && (
        <section aria-label={`Precons led by ${leader.name}`} className="mt-10 max-w-2xl">
          <h2 className="type-section">Precons led by {leader.name}</h2>
          <DeckTileGrid className="mt-2">
            {hubPrecons.map((deck) => (
              <DeckTile
                key={deck.publicId}
                badge="Precon"
                tile={{
                  ...tileFromDeck(deck, rowPrinting(deck), { href: `/d/${deck.publicId}` }),
                  // kind='precon' rows carry their release date as updated_at (W8a).
                  dateLabel: `Released ${releasedLabel(deck.updatedAt)}`,
                }}
              />
            ))}
          </DeckTileGrid>
        </section>
      )}

      {hubDecks.length > 0 && (
        <section aria-label="Decks with this commander" className="mt-10 max-w-2xl">
          <h2 className="type-section">Decks with this commander</h2>
          {/* R5a: the shared DeckTile (G5/G8) — no per-viewer state, so the hub stays ISR. */}
          <DeckTileGrid className="mt-2">
            {hubDecks.map((deck) => (
              <DeckTile
                key={deck.publicId}
                tile={tileFromDeck(deck, rowPrinting(deck), { href: `/d/${deck.publicId}` })}
              />
            ))}
          </DeckTileGrid>
        </section>
      )}

      <p className="text-muted-foreground mt-12 text-xs">
        Card data and images courtesy of{" "}
        <a href="https://scryfall.com" className="underline" rel="noreferrer" target="_blank">
          Scryfall
        </a>
        ; popularity ranking from EDHREC decklist data included in Scryfall bulk.
        {combosData.total > 0 && (
          <>
            {" "}
            Combo data courtesy of{" "}
            <a
              href="https://commanderspellbook.com"
              className="underline"
              rel="noreferrer"
              target="_blank"
            >
              Commander Spellbook
            </a>
            .
          </>
        )}
        {/* P3.10: the credit conditions on EITHER Topdeck-fed section. */}
        {tournamentsMeta && (topFinishes.total > 0 || metaLens !== null) && (
          <>
            {" "}
            Tournament results courtesy of{" "}
            <a
              href={tournamentsMeta.sourceHref}
              className="underline"
              rel="noreferrer"
              target="_blank"
            >
              {tournamentsMeta.sourceLabel}
            </a>
            .
          </>
        )}
        {/* W8b: the precon shelf's source credit, only when the shelf shows. */}
        {hubPrecons.length > 0 && (
          <>
            {" "}
            Precon product lists via{" "}
            <a href="https://mtgjson.com" className="underline" rel="noreferrer" target="_blank">
              MTGJSON
            </a>
            .
          </>
        )}{" "}
        Deckwarden is unofficial Fan Content and is not endorsed by Wizards of the Coast.
      </p>
    </main>
  );
}
