/**
 * Card page: image, printings, prices, legality (P0.6).
 *
 * Caching intent: dynamic, kept by Vercel's CDN — next.config.ts sends
 * `CDN-Cache-Control: public, max-age=43200, stale-while-revalidate=43200`
 * on /cards/:id, which Vercel's CDN obeys over the `private, no-store`
 * Next sends with a dynamic page (the targeted header always wins), so a
 * page is fresh for 12 hours and may be served stale for 12 more while
 * the next request re-renders it.
 * Card data changes once nightly at ingest. Not ISR since 2026-10-18 (the
 * ISR write budget): every ISR render stored two writes, ~5 of Hobby's
 * 200K monthly write units; every deployment starts its own empty ISR
 * cache; and one crawler sweep of the 38,192 card URLs cost ~195K units
 * (2026-10-11). CDN cache writes are free, and a render that misses the
 * CDN costs what an ISR miss cost — one function invocation.
 *
 * Game-agnostic by construction: everything game-flavored (cost pips, subtitle,
 * rules text, stat line) comes through the adapter's display contract.
 *
 * R5b (G3): the accent band above the hero card — the gradient only, no
 * art: the full card IS the art here, a crop above it would be redundant,
 * and 35k card pages must not each pay a Scryfall call.
 *
 * COMMANDER-DOOR (the owner's idea 4 of 2026-11-24): a card that can lead a
 * deck gets the hub's build button, "Build with this commander" (or
 * "leader"), in a row of its own under the Legality chips. One button:
 * "Start with a starter shell" stays on the hub. The rule is
 * src/lib/decks/leader-build.ts's (a leader candidate that is legal in the
 * format a new deck opens in; no row means legal), and a removed card gets
 * none, because the new deck's `?leader=` seed refuses removed cards. The
 * caching intent is unchanged: the button reads what `getCard` already
 * loaded, so no statement and no session read is added, and the page is
 * the same for every visitor. Its one personal part, "Use for “<deck>”"
 * for a player who came from a saved deck's "Browse commanders", is the
 * island's and appears only after hydration, from sessionStorage. The CDN
 * keeps the page for up to a day, so a new ban can leave the button up
 * that long; the editor flags a banned leader at once.
 */
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ComboList } from "@/components/combos/combo-list";
import { HubBuildCta } from "@/components/hub/hub-build-cta";
import { OptcgPostureLine } from "@/components/optcg-posture-line";
import { SURFACE_BAND, SurfaceHeader } from "@/components/surface-header";
import { retryRead } from "@/db/retry-read";
import { GAME_ID, GAMES } from "@/db/seed-data";
import { withPartner } from "@/lib/buy/links";
import { INLINE_PRINTINGS_MAX, toGalleryPrinting } from "@/lib/cards/printings";
import { isTokenCard } from "@/lib/cards/tokens";
import { COMBOS_SHOWN, loadCombosForCard } from "@/lib/combos/queries";
import { leaderCanBuild, leaderFormat } from "@/lib/decks/leader-build";
import { getAdapter } from "@/lib/games/registry";
import type { CardData } from "@/lib/games/types";
import { breadcrumbJsonLd, JsonLd } from "@/lib/seo/jsonld";
import { cn } from "@/lib/utils";

// The 404 gate lives in ./layout.tsx (R6): one cached lookup, three readers.
import { getCard } from "./card";
import { PrintingsGallery, PrintingsHero, PrintingsTable } from "./printings-gallery";

export const dynamic = "force-dynamic";

// Light tints take the 800 shade (R6 contrast audit): the 700s measured
// 4.22:1 (amber) and 4.08:1 (green) on their /15 tints in the light theme;
// the 800s read 5.95:1 and 5.88:1. Dark keeps the 400s (8.3:1+).
const STATUS_STYLE: Record<string, string> = {
  legal: "bg-green-500/15 text-green-800 dark:text-green-400",
  banned: "bg-destructive/15 text-destructive",
  restricted: "bg-amber-500/15 text-amber-800 dark:text-amber-400",
  not_legal: "bg-muted text-muted-foreground",
};

export async function generateMetadata({ params }: PageProps<"/cards/[id]">): Promise<Metadata> {
  const { id } = await params;
  const data = await getCard(id);
  if (!data) return { title: "Card not found" };
  const attrs = data.identity.attrs as { type_line?: string };
  const typeLine = attrs.type_line ?? data.identity.primaryType;
  const description =
    data.identity.gameId === GAME_ID.optcg
      ? `${typeLine ? `${typeLine}. ` : ""}Card text, printings, and format legality for ${data.identity.name}.`
      : `${typeLine ? `${typeLine}. ` : ""}Printings, current prices, format legality, and Commander combos for ${data.identity.name}.`;
  return {
    title: data.identity.name,
    description,
    alternates: { canonical: `/cards/${id}` },
    openGraph: { title: data.identity.name, description, type: "website" },
    twitter: { card: "summary_large_image" },
    // DECK-TOKENS: a token's page renders (a share page's Tokens rows link it)
    // but stays out of search, like it stays out of the cards sitemap.
    ...(isTokenCard({ attrs: data.identity.attrs as Record<string, unknown> })
      ? { robots: { index: false, follow: true } }
      : {}),
  };
}

export default async function CardPage({ params }: PageProps<"/cards/[id]">) {
  const { id } = await params;
  const data = await getCard(id);
  if (!data) notFound();
  const { identity, printings, formatRows, legalityRows } = data;
  // Separate from loadCard so generateMetadata never pays for it. Section is
  // hidden outright at zero (cold-start rule) — most cards combo with nothing.
  const combosData = await retryRead(() => loadCombosForCard(identity.id));

  const gameCode = GAMES.find((g) => g.id === identity.gameId)?.code ?? "mtg";
  const adapter = getAdapter(gameCode);
  const card: CardData = {
    id: identity.id,
    name: identity.name,
    externalKey: identity.externalKey,
    primaryType: identity.primaryType,
    costValue: identity.costValue,
    colorsMask: identity.colorsMask,
    ciMask: identity.ciMask,
    isLeaderCandidate: identity.isLeaderCandidate,
    isPreview: identity.isPreview,
    cheapestUsd: identity.cheapestUsd === null ? null : Number(identity.cheapestUsd),
    popularity: identity.popularity,
    attrs: identity.attrs as Record<string, unknown>,
    legality: [],
  };

  const statLine = adapter.display.statLine?.(card) ?? null;
  const statusByFormat = new Map(legalityRows.map((l) => [l.formatId, l.status]));
  // The build action (COMMANDER-DOOR): the shared rule, read off the row of
  // the format a new deck opens in. No such row among the game's formats
  // means no button; that row with no legality row for the card means legal.
  const buildFormat = leaderFormat(gameCode);
  const buildFormatRow = buildFormat && formatRows.find((f) => f.id === buildFormat.id);
  const canBuild =
    buildFormatRow !== undefined &&
    !identity.isRemoved &&
    leaderCanBuild(identity.isLeaderCandidate, statusByFormat.get(buildFormatRow.id));
  // Slim rows for the gallery (W5): ≤ 100 into the HTML (default first — the
  // page sort above), no image URLs on the wire; "Show all" fetches the rest.
  const galleryRows = printings.slice(0, INLINE_PRINTINGS_MAX).map(toGalleryPrinting);
  // Buy link (W7): built HERE from the adapter declaration + the build-time
  // affiliate env, then passed down as data — the value is next.config.ts's
  // build-time pin, never a request-time read, and no "sponsored" literal
  // reaches the client bundle while NEXT_PUBLIC_TCGPLAYER_PARTNER_BASE is unset.
  const buyCap = adapter.capabilities.buy;
  const buy = buyCap
    ? {
        href: withPartner(buyCap.cardUrl(card)),
        vendor: buyCap.vendor,
        rel: process.env.NEXT_PUBLIC_TCGPLAYER_PARTNER_BASE ? "sponsored noopener" : "noopener",
      }
    : null;

  return (
    <main id="main" className="max-w-browse mx-auto w-full flex-1 px-4 py-8" data-game={gameCode}>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Cards", path: "/cards" },
          { name: identity.name, path: `/cards/${identity.id}` },
        ])}
      />
      <Link href="/cards" className="text-muted-foreground text-sm hover:underline">
        <ArrowLeftIcon aria-hidden className="mr-1 inline size-4 align-[-0.2em]" />
        Card search
      </Link>

      {/* The accent band (R5b, G3) — gradient only; the card overlaps its lower edge. */}
      <SurfaceHeader className={cn("mt-4", SURFACE_BAND.card)} />
      {/* The gallery provider owns which printing shows (W5, D4); the identity
          text block between its two leaves stays server-rendered. */}
      <PrintingsGallery
        cardId={identity.id}
        cardName={identity.name}
        gameCode={gameCode}
        printings={galleryRows}
        total={printings.length}
        buy={buy}
      >
        <div className="flex flex-col gap-6 md:flex-row md:gap-8">
          <PrintingsHero />

          <div className="min-w-0 flex-1 md:pt-4">
            <div className="flex flex-wrap items-baseline gap-3">
              <h1 className="type-title">{identity.name}</h1>
              <span
                className="text-lg"
                dangerouslySetInnerHTML={{ __html: adapter.display.costHtml(card) }}
              />
            </div>
            <p className="text-muted-foreground mt-1">
              {adapter.display.subtitle(card)}
              {statLine ? ` · ${statLine}` : ""}
            </p>
            {identity.isPreview && (
              <p className="mt-2 inline-block rounded-md bg-amber-500/15 px-2 py-1 text-sm text-amber-800 dark:text-amber-400">
                Preview card: not legal until release
              </p>
            )}
            <div className="mt-4 whitespace-pre-wrap text-[0.95rem] leading-relaxed">
              {adapter.display.bodyText(card)}
            </div>
            {identity.isLeaderCandidate && identity.slug && (
              <p className="mt-3">
                {/* Hub roots are per game (hub/queries.ts routing decision). */}
                {gameCode === "optcg" ? (
                  <Link href={`/l/${identity.slug}`} className="text-sm underline">
                    {adapter.display.leaderNoun} hub: profile & deck building
                    <ArrowRightIcon aria-hidden className="ml-1 inline size-4 align-[-0.2em]" />
                  </Link>
                ) : (
                  <Link href={`/c/${identity.slug}`} className="text-sm underline">
                    {adapter.display.leaderNoun} hub: staples, curve & budget picks
                    <ArrowRightIcon aria-hidden className="ml-1 inline size-4 align-[-0.2em]" />
                  </Link>
                )}
              </p>
            )}

            <h2 className="type-section mt-8">Legality</h2>
            <ul className="mt-2 flex flex-wrap gap-2">
              {formatRows.map((f) => {
                const status = statusByFormat.get(f.id) ?? f.defaultLegality;
                return (
                  <li
                    key={f.id}
                    className={`rounded-md px-2 py-1 text-sm ${STATUS_STYLE[status] ?? ""}`}
                  >
                    {f.name}: {status.replace("_", " ")}
                  </li>
                );
              })}
            </ul>
            {canBuild && (
              // A row of its own, in the hubs' wrapper: the island returns a
              // bare fragment of buttons. Never inside the chips' list.
              <div data-slot="card-build" className="mt-4 flex flex-wrap items-center gap-3">
                <HubBuildCta
                  game={gameCode}
                  leaderKey={identity.externalKey}
                  label={`Build with this ${adapter.display.leaderNoun.toLowerCase()}`}
                />
              </div>
            )}

            <PrintingsTable />

            {adapter.capabilities.combos && combosData.total > 0 && (
              <section aria-label="Combos" className="mt-8">
                <h2 className="type-section">Combos using this card</h2>
                <p className="text-muted-foreground mt-0.5 text-xs">
                  {combosData.total > COMBOS_SHOWN
                    ? `The ${combosData.combos.length} most popular of ${combosData.total} combos (by EDHREC decklist count)`
                    : `${combosData.total === 1 ? "One combo" : `${combosData.total} combos`}`}{" "}
                  featuring this card, from {adapter.capabilities.combos.sourceLabel}.
                </p>
                <ComboList
                  combos={combosData.combos}
                  combosMeta={adapter.capabilities.combos}
                  anchorCardId={identity.id}
                />
              </section>
            )}
          </div>
        </div>
      </PrintingsGallery>

      {gameCode === "optcg" ? (
        // Attribution + the gray-zone posture (P4.1): the © line stays with the
        // card image (Bandai footer wording, verified 2026-09-03), same spirit
        // as the Scryfall artist/© rule; the full statement lives on /legal.
        <OptcgPostureLine />
      ) : (
        <p className="text-muted-foreground mt-12 text-xs">
          Card data and images courtesy of{" "}
          <a href="https://scryfall.com" className="underline" rel="noreferrer" target="_blank">
            Scryfall
          </a>
          .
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
          )}{" "}
          Deckwarden is unofficial Fan Content and is not endorsed by Wizards of the Coast.
        </p>
      )}
    </main>
  );
}
