"use client";

/**
 * Cut Coach panel (P3.4) — the right pane's fourth tab: when the deck
 * exceeds its legal size, rank the deck's OWN cards for removal, every row
 * leading with its TRADEOFF (what cutting costs the deck) — never a bare
 * ordered list. The inverse of Suggestions, sharing its evidence contract:
 * that tab ranks outside cards to add; this one ranks in-deck cards to cut.
 *
 * Architecture (the validate/analyze precedent, stated in cuts.ts): the
 * ranker is pure and runs HERE, on every edit — the editor already holds
 * full CardData per card, tags per entry, and both editorial templates off
 * the adapter, so cuts re-rank instantly mid-edit with zero server cost.
 * The client-missing signals — combo membership, and since P3.11 the
 * tournament shares for the deck's exact commander set — reuse the Combo
 * Radar's route (GET /api/decks/[id]/combos) under the same fetch policy
 * (active tab + leader + deck row + autosave settled + deckStateKey
 * change): never a second per-edit route, and at most one panel fetches
 * per edit since only one tab is active. While combo data is pending,
 * absent (no leader: deck ci_mask 0 would hide colored combos and mislabel
 * their pieces as ordinary cuts), or failed, the panel says so explicitly —
 * rankings without combo protection are disclosed, never silent. Tournament
 * data needs no such note: absence is the aggregate's honest cold start
 * (most commander sets have no measured lists), and a card added since the
 * last fetch simply carries no tournament line until the next settled
 * fetch measures it (byCard presence, never a fabricated zero).
 *
 * COMMANDER-FIT: the list's themes are read HERE too, from the same entries
 * and client-held cards on every edit (recommend/themes.ts — the read the
 * server makes for Suggestions), so a card that carries one says what
 * cutting it takes from the theme and ranks lower for it. No fetch: the
 * type lines and the commander's rules text are already in the editor.
 *
 * The gate is the deck's size computation, not a new one: deckSizeCount
 * over countsTowardSize zones vs FormatDef.deckSize.max — exactly what the
 * deck list header and validate count. Under the limit the tab stays (no
 * layout shift) with an honest "nothing needs cutting" state.
 *
 * A cut is a DECREMENT through the editor's own edit path: one click =
 * setQty(qty − 1) on that entry (the last copy removes the row) → the same
 * applyEdit → autosave as every other edit. Over-limit is counted in
 * copies, so one click always takes exactly one card off the count. The
 * leader zone is never ranked.
 */
import { ArrowRightIcon, ArrowUpRightIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfidenceChip, sourceMeta } from "@/components/editor/recommendations-panel";
import type { DeckComboView } from "@/lib/combos/queries";
import { deckSizeCount, type EditorCard, type EditorEntry } from "@/lib/decks/editor-state";
import { deckStateKey, hasLeader } from "@/lib/decks/panel-view";
import { playableEntries } from "@/lib/decks/playable";
import { DECK_TOKEN_HEADER, getDeckToken } from "@/lib/decks/token-store";
import {
  completeCombosByCard,
  rankCuts,
  type CutCandidate,
  type CutEntryInput,
  type TournamentCutSignals,
} from "@/lib/recommend/cuts";
import { themeByCard, themesOfList, type ThemeListEntry } from "@/lib/recommend/themes";
import type { FormatDef, GameAdapter } from "@/lib/games/types";

interface CutCoachPanelProps {
  adapter: GameAdapter;
  format: FormatDef;
  /** Live deck id — null until draft mode's first autosave creates the row. */
  deckId: string | null;
  /** Full entries (tags included — the role signal reads them). */
  entries: readonly EditorEntry[];
  cards: ReadonlyMap<string, EditorCard>;
  saveStatus: "saved" | "dirty" | "saving" | "error";
  /** Tab visibility: no fetching (lazy) and no work while hidden. */
  active: boolean;
  /** The editor's own edit path — a cut is one decrement on its entry. */
  onSetQty: (zoneId: string, cardId: string, qty: number) => string | undefined;
}

export function CutCoachPanel({
  adapter,
  format,
  deckId,
  entries,
  cards,
  saveStatus,
  active,
  onSetQty,
}: CutCoachPanelProps) {
  const [combosInDeck, setCombosInDeck] = useState<DeckComboView[] | null>(null);
  const [tournaments, setTournaments] = useState<TournamentCutSignals | null>(null);
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const lastKeyRef = useRef<string | null>(null);

  const max = format.deckSize.max;
  const total = deckSizeCount(entries, format);
  const overBy = max !== null ? total - max : 0;
  const leader = hasLeader(entries, format);
  const fetchKey = `${deckStateKey(playableEntries(entries, format))}§n:${nonce}`;

  // Combo membership via the Radar's route — same fetch policy, PLUS the
  // over-limit gate: under the limit nothing here needs combo data at all.
  useEffect(() => {
    if (!active || overBy <= 0 || !leader || !deckId || saveStatus !== "saved") return;
    if (fetchKey === lastKeyRef.current) return;
    const controller = new AbortController();
    void (async () => {
      setFetching(true);
      setFetchError(null);
      try {
        const token = getDeckToken(deckId);
        const res = await fetch(`/api/decks/${deckId}/combos`, {
          headers: token ? { [DECK_TOKEN_HEADER]: token } : {},
          cache: "no-store",
          signal: controller.signal,
        });
        if (res.status === 429) {
          throw new Error("The combo check is rate-limited for a moment. Try again shortly.");
        }
        if (!res.ok) throw new Error(`The combo check failed (${res.status}).`);
        const json: { inDeck: DeckComboView[]; tournaments?: TournamentCutSignals } =
          await res.json();
        lastKeyRef.current = fetchKey;
        setCombosInDeck(json.inDeck);
        setTournaments(json.tournaments ?? null);
        setFetching(false);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setFetching(false);
        setFetchError(err instanceof Error ? err.message : "The combo check failed.");
      }
    })();
    return () => controller.abort();
  }, [active, overBy, leader, deckId, saveStatus, fetchKey]);

  // The pure ranking — instant on every edit, no save gate. Combo data may
  // lag a fetch behind; completeCombosByCard re-verifies each combo against
  // the CURRENT entries, so a just-cut partner demotes its warning now.
  const ranking = useMemo(() => {
    if (overBy <= 0) return null;
    const cutEntries: CutEntryInput[] = [];
    const themeEntries: ThemeListEntry[] = [];
    const excludedZones = new Set(format.zones.filter((z) => z.isLeaderZone).map((z) => z.id));
    // The playable list (DECK-TOKENS): cutting a token never brings the 100 down.
    for (const e of playableEntries(entries, format)) {
      const card = cards.get(e.cardId);
      if (!card) continue;
      cutEntries.push({ card, zone: e.zone, qty: e.qty, tags: e.tags });
      themeEntries.push({ card, qty: e.qty, isLeader: excludedZones.has(e.zone) });
    }
    const presentIds = new Set(entries.map((e) => e.cardId));
    // The list's themes (COMMANDER-FIT), read from the same entries.
    const themesMeta = adapter.recommend?.themes;
    const themes = themesOfList(themesMeta, themeEntries);
    return rankCuts({
      meta: adapter.recommend ?? {},
      roleTargets: adapter.hub?.roles ?? [],
      entries: cutEntries,
      excludedZones,
      completeCombosByCard: completeCombosByCard(combosInDeck ?? [], presentIds),
      tournamentsByCard: new Map(Object.entries(tournaments?.byCard ?? {})),
      tournamentContext: tournaments?.context ?? null,
      themeByCard: themeByCard(themesMeta, themes, themeEntries),
    });
  }, [overBy, entries, cards, format, adapter, combosInDeck, tournaments]);

  const toggleExpanded = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };

  if (max === null) {
    return (
      <div className="text-muted-foreground flex h-full items-center justify-center p-6 text-center text-sm">
        {format.label} has no maximum deck size. Nothing to cut down to.
      </div>
    );
  }

  if (overBy <= 0) {
    return (
      <div className="text-muted-foreground flex h-full items-center justify-center p-6 text-center text-sm">
        {total} of {max}. Nothing needs cutting.
      </div>
    );
  }

  // The combo signal's honest status — one line, only while it's not live.
  const comboNote = !leader
    ? `Combo warnings need a ${adapter.display.leaderNoun}. Rankings don't include combo protection yet.`
    : fetchError
      ? null // rendered with its retry button below
      : combosInDeck === null
        ? deckId && saveStatus === "saved"
          ? "Checking combos…"
          : "Combo check runs after the deck saves."
        : fetching
          ? "Updating combo check…"
          : null;

  return (
    <div className="p-3">
      <p className="text-sm font-medium">
        Over by {overBy}. Cut {overBy} card{overBy === 1 ? "" : "s"} to reach {max}.
      </p>
      <p className="text-muted-foreground mt-0.5 text-xs">
        Each cut removes one copy. Ranked by what cutting costs the deck, cheapest tradeoff first.
      </p>

      {comboNote && <p className="text-muted-foreground mt-1.5 text-xs">{comboNote}</p>}
      {fetchError && (
        <p className="mt-1.5 text-xs">
          <span className="text-destructive">
            {fetchError} Rankings don’t include combo protection.
          </span>{" "}
          <button
            type="button"
            onClick={() => setNonce((n) => n + 1)}
            className="text-muted-foreground cursor-pointer underline"
          >
            Try again
          </button>
        </p>
      )}

      {ranking && ranking.cuts.length === 0 ? (
        <p className="text-muted-foreground mt-2 text-sm">
          No signal data for these cards: nothing honest to rank. Cut from the deck list instead.
        </p>
      ) : (
        ranking && (
          <ul className="mt-2 space-y-1.5">
            {ranking.cuts.map((cut) => {
              const key = `${cut.zone}:${cut.cardId}`;
              return (
                <CutRow
                  key={key}
                  adapter={adapter}
                  cut={cut}
                  expanded={expanded.has(key)}
                  onToggle={() => toggleExpanded(key)}
                  onCut={() => onSetQty(cut.zone, cut.cardId, cut.qty - 1)}
                />
              );
            })}
          </ul>
        )
      )}

      {ranking && ranking.unranked > 0 && (
        <p className="text-muted-foreground mt-3 text-xs leading-relaxed">
          {ranking.unranked} card{ranking.unranked === 1 ? " carries" : "s carry"} no signal data
          and {ranking.unranked === 1 ? "isn't" : "aren't"} ranked.
        </p>
      )}
    </div>
  );
}

function CutRow({
  adapter,
  cut,
  expanded,
  onToggle,
  onCut,
}: {
  adapter: GameAdapter;
  cut: CutCandidate;
  expanded: boolean;
  onToggle: () => void;
  onCut: () => void;
}) {
  // Machine order is presentation order: the tradeoff that matters most
  // (a combo it breaks) leads; keep-side lines render as the cost they are.
  const top = cut.evidence[0];
  const sourceLabels = [...new Set(cut.evidence.map((e) => sourceMeta(adapter, e.source).label))];
  const price = cut.cheapestUsd !== null ? `$${cut.cheapestUsd.toFixed(2)}` : null;

  return (
    <li
      className={`rounded-lg border px-2.5 py-2 ${cut.inCompleteCombo ? "border-amber-600/40" : ""}`}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-label={`${expanded ? "Collapse" : "Expand"} tradeoffs for ${cut.name}`}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
        >
          <span className="min-w-0 flex-1 truncate text-sm font-medium">
            {cut.name}
            {cut.qty > 1 && <span className="text-muted-foreground font-normal"> ×{cut.qty}</span>}
          </span>
          {cut.inCompleteCombo && (
            <Badge
              variant="outline"
              className="border-amber-600/40 font-normal text-amber-700 dark:text-amber-400"
            >
              in combo
            </Badge>
          )}
          <ConfidenceChip level={cut.confidence} />
        </button>
        <Button
          size="xs"
          variant="secondary"
          aria-label={`Cut one copy of ${cut.name}`}
          onClick={onCut}
        >
          Cut
        </Button>
      </div>

      {/* The tradeoff leads even collapsed — never a bare "remove this". */}
      <p
        className={`mt-1 text-xs leading-relaxed ${expanded ? "" : "line-clamp-2"} ${
          top.side === "keep" ? "text-amber-700 dark:text-amber-400" : ""
        }`}
      >
        {top.why}
      </p>
      <p className="text-muted-foreground mt-0.5 text-xs">
        {sourceLabels.join(", ")}
        {price ? ` · ${price}` : ""}
      </p>

      {expanded && (
        <div className="mt-2 space-y-2 border-t pt-2">
          {cut.evidence.map((e, i) => {
            const src = sourceMeta(adapter, e.source);
            return (
              <div key={i} className="text-xs">
                <p className="flex items-center gap-1.5">
                  {src.href ? (
                    <a
                      href={src.href}
                      target="_blank"
                      rel="noreferrer"
                      className="text-muted-foreground underline"
                    >
                      {src.label}
                      <ArrowUpRightIcon
                        aria-hidden
                        className="ml-0.5 inline size-3.5 align-[-0.15em]"
                      />
                    </a>
                  ) : (
                    <span className="text-muted-foreground">{src.label}</span>
                  )}
                  <ConfidenceChip level={e.confidence} />
                </p>
                {/* The top entry's why is already shown in full above. */}
                {i > 0 && (
                  <p
                    className={`mt-0.5 leading-relaxed ${
                      e.side === "keep" ? "text-amber-700 dark:text-amber-400" : ""
                    }`}
                  >
                    {e.why}
                  </p>
                )}
                {e.with.length > 0 && (
                  <p className="text-muted-foreground mt-0.5">
                    with{" "}
                    {e.with.map((w, j) => (
                      <span key={w.cardId}>
                        {j > 0 && " + "}
                        <Link
                          href={`/cards/${w.cardId}`}
                          prefetch={false}
                          target="_blank"
                          className="hover:underline"
                        >
                          {w.name}
                        </Link>
                      </span>
                    ))}
                  </p>
                )}
                {e.howOften && <p className="text-muted-foreground mt-0.5">{e.howOften}</p>}
              </div>
            );
          })}
          <p className="text-xs">
            <Link
              href={`/cards/${cut.cardId}`}
              prefetch={false}
              target="_blank"
              className="text-muted-foreground hover:underline"
            >
              Card page
              <ArrowRightIcon aria-hidden className="ml-1 inline size-3.5 align-[-0.15em]" />
            </Link>
          </p>
        </div>
      )}
    </li>
  );
}
