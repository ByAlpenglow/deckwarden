/**
 * /l/[slug] — the One Piece leader hub (P4.4). The routing decision lives in
 * hub/queries.ts's header: OP hubs get their own root instead of /c/ because
 * the vocabulary differs and MTG's 4k /c/ URLs must not move.
 *
 * Cold-start composition (adapter contract types.ts: optcg ships no
 * `hub` capability, so hubs show CARD DATA ONLY): leader art, colors, life,
 * traits, effect text, namesake cross-links, and browse links into /cards —
 * plus the build CTA. Deliberately NO staples/budget/combos/deck sections:
 * those signals are MTG-only today (popularity and prices are all-NULL for
 * OP, no Spellbook analogue), and the cold-start rule (plan §1) bans
 * rendering empty or faked shelves. Real deck shelves return the day real
 * OP decks exist — the counter runs.
 *
 * P4.5 adds the one shelf that is NOT user data and never pretends to be:
 * "Top finishes" from the Limitless ingest — source-attributed EXTERNAL
 * tournament results, the same distinction /c/ hubs draw. It renders only
 * when rows exist; a leader with none gets exactly the P4.4 page.
 *
 * Caching intent: ISR, revalidate daily — same reasoning as /c/[slug]:
 * card data changes once nightly, no per-viewer state, rendered on first
 * request then cached (generateStaticParams [] makes the revalidate real —
 * LATER row 71).
 *
 * R5b (REDESIGN.md §2 "Hubs", G3): the accent band above the hero card. The
 * art goes through R2's adapter gate, which answers null for One Piece
 * before any network (§3: off until Bandai answers) — the gradient alone,
 * zero art requests; flipping the adapter flag later lights the banner
 * with no change here. The build CTA, its words and its href are
 * smoke-pinned and unchanged.
 */
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ViewTransition } from "react";

import { CardImage } from "@/components/cards/card-image";
import { TiltSurface } from "@/components/cards/tilt-surface";
import { chipsForMask, ColorChip } from "@/components/color-chip";
import { HubBuildCta } from "@/components/hub/hub-build-cta";
import { HERO_CARD_SHADOW, SurfaceHeader } from "@/components/surface-header";
import { Chip } from "@/components/ui/chip";
import { retryRead } from "@/db/retry-read";
import { FORMAT_ID, GAME_ID } from "@/db/seed-data";
import { resolveCardArt } from "@/lib/cards/art";
import { embeddablePrintingImageUrl } from "@/lib/cards/images";
import { getAdapter } from "@/lib/games/registry";
import type { CardData } from "@/lib/games/types";
import type { OptcgAttrs } from "@/lib/games/optcg/adapter";
import { maskToOptcgColorNames, maskToOptcgLetters } from "@/lib/games/optcg/colors";
import { MIN_EVENT_PLAYERS, TOP_PLACEMENT } from "@/lib/games/optcg/limitless-map";
import { loadDefaultPrinting, loadLeaderStatus, loadOpLeaderSiblings } from "@/lib/hub/queries";
import { HERO_TILT_DEG } from "@/lib/motion/tilt";
import { breadcrumbJsonLd, JsonLd } from "@/lib/seo/jsonld";
// U7b (LATER row 107): the finishes shelf reads the shared formatters the
// /tournaments pages and the set places use; the local mirrors are gone.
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

export async function generateMetadata({ params }: PageProps<"/l/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const leader = await getLeader(slug);
  if (!leader) return { title: "Leader" };
  // The external key is part of the title on purpose: 17 Monkey.D.Luffys are
  // 17 different leaders, and the key is how OP players tell them apart.
  const colors = maskToOptcgColorNames(leader.colorsMask).join("/");
  const title = `${leader.name} (${leader.externalKey}) — One Piece Leader`;
  const description = `${colors} leader for the One Piece Card Game: life, traits, effect text, and deck building for ${leader.name} (${leader.externalKey}).`;
  return {
    title,
    description,
    alternates: { canonical: `/l/${slug}` },
    openGraph: { title, description, type: "website" },
    twitter: { card: "summary_large_image" },
  };
}

export default async function LeaderHubPage({ params }: PageProps<"/l/[slug]">) {
  const { slug } = await params;
  const leader = await getLeader(slug);
  if (!leader) notFound();

  const adapter = getAdapter("optcg");
  const [[printing, art], status, siblings, topFinishes] = await Promise.all([
    // The banner's art through the adapter gate (R5b): null for One Piece
    // before any lookup — the gradient alone, no request.
    retryRead(() => loadDefaultPrinting(leader.id)).then(
      async (p) => [p, p ? await resolveCardArt(adapter, p.id) : null] as const,
    ),
    retryRead(() => loadLeaderStatus(FORMAT_ID.optcgStandard, leader.id)),
    retryRead(() => loadOpLeaderSiblings(leader.name, leader.id)),
    retryRead(() => loadTopFinishes(GAME_ID.optcg, leader.id)),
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
  const attrs = leader.attrs as OptcgAttrs;
  const imageUrl = printing ? embeddablePrintingImageUrl(printing, "normal") : null;
  const statLine = adapter.display.statLine?.(card) ?? null;
  const colorNames = maskToOptcgColorNames(leader.colorsMask);
  const colorLetters = maskToOptcgLetters(leader.colorsMask);
  const traits = attrs.traits ?? [];

  return (
    <main id="main" className="max-w-browse mx-auto w-full flex-1 px-4 py-8" data-game="optcg">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "One Piece Leaders", path: "/leaders" },
          { name: `${leader.name} (${leader.externalKey})`, path: `/l/${slug}` },
        ])}
      />
      <Link href="/leaders" className="text-muted-foreground text-sm hover:underline">
        <ArrowLeftIcon aria-hidden className="mr-1 inline size-4 align-[-0.2em]" />
        One Piece Leaders
      </Link>

      {/* The accent band (R5b, G3); the hero card overlaps its lower edge. */}
      <SurfaceHeader art={art} className="mt-4" />
      <div className="flex flex-col gap-6 md:flex-row md:gap-8">
        <TiltSurface maxDeg={HERO_TILT_DEG} className="relative -mt-24 shrink-0 md:-mt-28">
          {/* The tile on /leaders morphs into this card and back
              (VIEW-TRANSITIONS, 2026-11-02): one boundary per page, named
              like the grid's, so the names never collide. The card turns
              toward a fine pointer (CARD-TILT) and squares up on a press,
              so a click's morph starts from a square card. */}
          <ViewTransition name={`hub-card-${slug}`} share="morph" default="none">
            <CardImage
              src={imageUrl}
              alt={leader.name}
              width={488}
              height={680}
              priority
              className={`w-72 rounded-2xl ${HERO_CARD_SHADOW}`}
              fallback="Card image coming soon"
            />
          </ViewTransition>
        </TiltSurface>

        <div className="min-w-0 flex-1 md:pt-4">
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="type-title">{leader.name}</h1>
            <span className="text-muted-foreground text-lg tabular-nums uppercase">
              {leader.externalKey}
            </span>
          </div>
          <p className="text-muted-foreground mt-1">
            {adapter.display.subtitle(card)}
            {statLine ? <span className="block">{statLine}</span> : null}
          </p>

          <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            {/* R5b: the shared ColorChip (C14) replaces the hand-rolled dots. */}
            {chipsForMask("optcg", leader.colorsMask).map((def) => (
              <ColorChip
                key={def.key}
                game="optcg"
                color={def.key}
                showLabel
                className="rounded-md border px-2 py-0.5"
              />
            ))}
            {status !== "legal" && (
              <span className="rounded-md bg-destructive/15 px-2 py-0.5 text-destructive">
                {status.replace("_", " ")} in Standard
              </span>
            )}
          </p>

          <div className="mt-4 whitespace-pre-wrap text-[0.95rem] leading-relaxed">
            {adapter.display.bodyText(card)}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {/* ?leader= makes the button's words true (P4.6): the editor
                opens with this leader already in the leader zone (still a
                draft — no server row until the first real edit). W4: the
                island's server render is this exact anchor; a fresh pick
                intent adds "Use for '{deck}'" after hydration only. A
                banned or not-legal leader is shown for reference and gets
                no build action, the commander hub's rule (LATER row 508):
                `status` is the leader's current unconditional row in
                Standard, so a pair ban, which is conditional, blocks nothing. */}
            {status === "legal" && (
              <HubBuildCta
                game="optcg"
                leaderKey={leader.externalKey}
                label="Build with this leader"
                autofill={Boolean(adapter.recommend?.autofill)}
              />
            )}
            <Link href={`/cards/${leader.id}`} prefetch={false} className="text-sm underline">
              Card details, printings & legality
              <ArrowRightIcon aria-hidden className="ml-1 inline size-4 align-[-0.2em]" />
            </Link>
          </div>

          {/* U7b (WAVE5.md D8): the hub's one explainer, under its first data
              section, on the ladder's meta step; the other h2s stand alone. */}
          <h2 className="type-section mt-8">Find cards for this deck</h2>
          <p className="text-muted-foreground type-meta-multiline mt-0.5">
            A {colorNames.join("/")} leader builds from {colorNames.join(" and ")} cards.
          </p>
          <ul className="mt-2 flex flex-wrap gap-2 text-sm">
            <li>
              <Chip render={<Link href={`/cards?game=optcg&color=within:${colorLetters}`} />}>
                Browse {colorNames.join("/")} cards
              </Chip>
            </li>
            {traits.map((trait) => (
              <li key={trait}>
                <Chip
                  render={<Link href={`/cards?game=optcg&traits=${encodeURIComponent(trait)}`} />}
                >
                  {trait} cards
                </Chip>
              </li>
            ))}
          </ul>

          {siblings.length > 0 && (
            <section aria-label={`Other ${leader.name} leaders`} className="mt-8">
              <h2 className="type-section">Other {leader.name} leaders</h2>
              <ul className="mt-2 flex flex-wrap gap-2 text-sm">
                {siblings.map((s) => (
                  <li key={s.id}>
                    <Chip render={<Link href={`/l/${s.slug}`} />}>
                      <span className="tabular-nums uppercase">{s.externalKey}</span>
                      {" · "}
                      {maskToOptcgColorNames(s.colorsMask).join("/")}
                    </Chip>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      {/* Top finishes (P4.5): the shelf both hubs share (top-finishes.tsx). Cold-start
          rule: it renders nothing without rows, so a leader with none gets the P4.4 page.
          The record's third number is the source's `ties`: One Piece's word on its shelf. */}
      {tournamentsMeta && (
        <TopFinishes
          finishes={topFinishes.finishes}
          total={topFinishes.total}
          shown={TOP_FINISHES_SHOWN}
          source={tournamentsMeta}
          floor={{ placement: TOP_PLACEMENT, players: MIN_EVENT_PLAYERS }}
          leaderNoun="leader"
          thirdResult="ties"
          allHref={`/tournaments?game=optcg&leader=${slug}`}
        />
      )}

      <p className="text-muted-foreground mt-12 text-xs">
        ©Eiichiro Oda/Shueisha, Toei Animation · ONE PIECE CARD GAME ©BANDAI. Deckwarden is
        unofficial fan content, not affiliated with or endorsed by Bandai, Shueisha, or Toei
        Animation. No official card-data API exists for the One Piece Card Game:{" "}
        <Link href="/legal#one-piece" className="underline">
          how we source this data
        </Link>
        .
        {tournamentsMeta && topFinishes.total > 0 && (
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
      </p>
    </main>
  );
}
