/**
 * End-to-end smoke for the autofill engine (W9a): POSTs /api/decks/autofill
 * against live data — no deck rows are ever created (the route writes
 * nothing). Runs outside `pnpm check` (live server + DB).
 *
 *   pnpm smoke:autofill                                  # http://localhost:3000
 *   SMOKE_ALLOW_REMOTE=1 BASE_URL=https://deckwarden.gg pnpm smoke:autofill   # a deploy, on purpose
 *
 * Five commanders, per the W9a acceptance:
 *   - Atraxa, Praetors' Voice — 99 picks, no validation errors, evidence on
 *     every pick, real sources, topdeck evidence present (aggregate-rich);
 *   - Kinnan, Bonder Prodigy — locked tier appears (1,474-list corpus);
 *   - Talrand, Sky Summoner — ZERO topdeck-top16 evidence (honest absence);
 *   - Thrasios + Tymna — partner pair fills 98;
 *   - Kozilek, Butcher of Truth — colorless: Wastes as filler.
 * Plus: seed determinism (same seed → identical picks; another seed → ≥ 15
 * different picks), budgetUsd: 1 honesty (≤ $1 or a stated shortfall note),
 * One Piece → 400, no-store caching.
 *
 * X3 adds GET /api/combos/[key] (Kiki-Jiki's most-played fitting combo,
 * picked through the W9c route so the nightly can't rot it; an unknown key
 * → the cached 404; an off-shape key → 400) and `keep` with a combo's
 * pieces through the real planner: the pieces are never re-suggested, and
 * a kept piece outside the commander's colors comes back in `issues` —
 * never refused.
 *
 * Y6b adds goals: goals without a target plan exactly the no-goals shell;
 * a target of 2 holds no Game Changer, no land denial and one extra-turn
 * card at most, locks no staple, says what it kept out (each note naming
 * its source) — and the shell's own read, through the facts route and the
 * real adapter, never passes 2; a target of 3 holds three Game Changers at
 * most; goals that don't fit the game answer 400.
 *
 * AUTOFILL-REACH checks Etali at seed 424242 against the December 2026
 * data. Its four Game Changers already fit High-Power. Reaching Unlimited
 * by count brings in three more, borrowing one adjacent mana slot.
 *
 * AUTOFILL-TOTAL adds a deck total, with the two examples its measurement
 * recorded on the dev branch (2026-11-25, 57 commander sets at five seeds):
 * Etali, Primal Storm at seed 424242 with $100 lands at or under it, the
 * whole deck priced from the answer's own cards, every group as full as
 * without a total and every card that came in marked; Sheoldred, the
 * Apocalypse exceeds a $50 total (the commander alone costs more), and
 * the note says so, naming the commander and what the deck comes to. Prices
 * move: where an example stops being one, its check says so and the example
 * wants replacing.
 *
 * Two checks assert data a database may not hold, and say so instead of
 * failing when it does not (LATER row 489; the development branch's feeds
 * stopped on 2026-10-27, so both were red on every run there and a real
 * regression in either would have read as the usual red). "Topdeck evidence
 * present" needs the tournament aggregate to hold lists for Atraxa: one read
 * of `commander_stats` in the database `.env.local` names, which is the one
 * the local server reads. "Target 2: the shell's read stays inside it" needs
 * every feed the read depends on to be fresh: the facts route's own
 * freshness answers that. A skipped check prints `skip` with its reason and
 * the last line counts them; against a database that holds the data both run
 * as before.
 *
 * Budget: 20 autofill POSTs — all of the 20/min deckAutofill bucket, so any
 * other Autofill ask waits a minute. Never retry into a 429. The bucket is
 * rate_limits' own: `pnpm counters:reset` clears deck-create counters, not
 * this one (LATER row 516).
 */
import { BASE } from "./smoke/guard"; // first import: a non-local BASE_URL exits 1 here
import { guardDatabaseUrl } from "./smoke/db";

import { loadEnv } from "../src/lib/load-env";

loadEnv();
guardDatabaseUrl(); // right after the env load: a production DATABASE_URL exits 1 here

import postgres from "postgres";

import { getAdapter } from "../src/lib/games/registry";
import type { BracketFreshness, CardData, CompleteCombo } from "../src/lib/games/types";

const DB_URL = process.env.DATABASE_URL;
if (!DB_URL) throw new Error("DATABASE_URL is not set.");

/** Settled tournament lists the aggregate holds for one commander; 0 when it has no row. */
async function aggregateLists(leaderId: string): Promise<number> {
  const sql = postgres(DB_URL as string, { max: 1, prepare: false });
  try {
    const rows = await sql<{ lists: number }[]>`
      SELECT lists FROM commander_stats WHERE leader_ids = ARRAY[${leaderId}::uuid]`;
    return rows[0]?.lists ?? 0;
  } finally {
    await sql.end();
  }
}

let failures = 0;
let skipped = 0;
/** A check whose data this database does not hold: said and counted, never a failure. */
function skip(label: string, reason: string) {
  skipped++;
  console.log(`  skip  ${label} — ${reason}`);
}
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) {
    console.log(`  ok    ${label}`);
  } else {
    failures++;
    console.error(`  FAIL  ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ""}`);
  }
}

interface Pick {
  cardId: string;
  zone: string;
  qty: number;
  group: string;
  tier: string;
  evidence: { source: string; why: string }[];
  cheapestUsd: string | null;
}
interface ShellResponse {
  seed: number;
  picks: Pick[];
  groups: { id: string; label: string; picks: number }[];
  notes: string[];
  totals: { picks: number; estUsd: number | null; unpriced: number };
  issues: { code?: string; severity: string; message: string; cardIds?: string[] }[];
  cards: { id: string; externalKey: string; name: string; cheapestUsd?: number | null }[];
  /** AUTOFILL-TOTAL: the whole deck against its total, only when one was sent. */
  deck?: {
    totalUsd: number;
    estUsd: number;
    unpriced: number;
    keptUsd: number;
    keptUnpriced: number;
  };
}

async function autofill(body: unknown): Promise<{
  status: number;
  json: ShellResponse & { error?: string };
  headers: Headers;
}> {
  const res = await fetch(`${BASE}/api/decks/autofill`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return {
    status: res.status,
    json: (await res.json()) as ShellResponse & { error?: string },
    headers: res.headers,
  };
}

async function findCard(query: string): Promise<{ id: string; name: string }> {
  const res = await fetch(
    `${BASE}/api/cards/search?game=mtg&name=${encodeURIComponent(query)}&limit=1`,
  );
  const json = (await res.json()) as { results?: { id: string; name: string }[] };
  const hit = json.results?.[0];
  if (res.status !== 200 || !hit) throw new Error(`Card search for "${query}" failed`);
  return hit;
}

const qty = (r: ShellResponse) => r.picks.reduce((n, p) => n + p.qty, 0);
const nameOf = (r: ShellResponse, id: string) => r.cards.find((c) => c.id === id)?.name ?? id;

async function main() {
  console.log(`autofill smoke against ${BASE}`);

  const [atraxa, kinnan, talrand, thrasios, tymna, kozilek] = await Promise.all(
    [
      "Atraxa, Praetors' Voice",
      "Kinnan, Bonder Prodigy",
      "Talrand, Sky Summoner",
      "Thrasios, Triton Hero",
      "Tymna the Weaver",
      "Kozilek, Butcher of Truth",
    ].map(findCard),
  );

  console.log("\nAtraxa — full shell, evidence contract, determinism:");
  const seed = 1_234_567;
  const body = { game: "mtg", format: "commander", leaderIds: [atraxa.id], seed };
  const a1 = await autofill(body);
  check("responds 200", a1.status === 200, a1.json.error);
  check("no-store", a1.headers.get("cache-control")?.includes("no-store") === true);
  check("seed echoed", a1.json.seed === seed);
  check("exactly 99 picks", qty(a1.json) === 99, qty(a1.json));
  check("totals agree", a1.json.totals.picks === qty(a1.json));
  check(
    "validate has no errors",
    a1.json.issues.every((i) => i.severity !== "error"),
    a1.json.issues.filter((i) => i.severity === "error").slice(0, 3),
  );
  check(
    "every pick carries evidence naming a source",
    a1.json.picks.every((p) => p.evidence.length >= 1 && p.evidence.every((e) => !!e.source)),
  );
  const sources = new Set(a1.json.picks.flatMap((p) => p.evidence.map((e) => e.source)));
  check(
    "sources are the real ones",
    [...sources].every((s) =>
      ["edhrec_rank", "spellbook", "curve-template", "land-template", "topdeck-top16"].includes(s),
    ),
    [...sources],
  );
  const TOPDECK_CHECK = "topdeck evidence present for an aggregate-rich set";
  const lists = await aggregateLists(atraxa.id);
  if (lists === 0) {
    skip(TOPDECK_CHECK, "this database's tournament aggregate holds no lists for Atraxa");
  } else {
    check(TOPDECK_CHECK, sources.has("topdeck-top16"), { lists });
  }
  check(
    "lands group at the template",
    a1.json.groups.find((g) => g.id === "base")?.picks === 37,
    a1.json.groups,
  );
  check("no notes on a clean fill", a1.json.notes.length === 0, a1.json.notes);

  const a2 = await autofill(body);
  check(
    "same seed → identical picks",
    JSON.stringify(a2.json.picks.map((p) => [p.cardId, p.qty])) ===
      JSON.stringify(a1.json.picks.map((p) => [p.cardId, p.qty])),
  );
  const a3 = await autofill({ ...body, seed: seed + 1 });
  const set1 = new Set(a1.json.picks.map((p) => p.cardId));
  const diff = a3.json.picks.filter((p) => !set1.has(p.cardId)).length;
  check(`another seed → ≥ 15 different picks (got ${diff})`, diff >= 15);

  console.log("\nAtraxa — budgetUsd 1:");
  const b = await autofill({ ...body, budgetUsd: 1 });
  check("responds 200", b.status === 200, b.json.error);
  const over = b.json.picks.filter((p) => p.cheapestUsd !== null && Number(p.cheapestUsd) > 1);
  check(
    "only ≤ $1 cards",
    over.length === 0,
    over.slice(0, 3).map((p) => nameOf(b.json, p.cardId)),
  );
  check(
    "full or stated shortfall",
    qty(b.json) === 99 || b.json.notes.some((n) => n.includes("budget")),
    { picks: qty(b.json), notes: b.json.notes },
  );

  console.log("\nKinnan — locked tournament tier:");
  const k = await autofill({ game: "mtg", format: "commander", leaderIds: [kinnan.id], seed });
  check("responds 200", k.status === 200, k.json.error);
  check("99 picks", qty(k.json) === 99, qty(k.json));
  check(
    "locked tier appears (1,474-list corpus)",
    k.json.picks.some((p) => p.tier === "locked"),
  );

  console.log("\nTalrand — honest absence:");
  const t = await autofill({ game: "mtg", format: "commander", leaderIds: [talrand.id], seed });
  check("responds 200", t.status === 200, t.json.error);
  check("99 picks", qty(t.json) === 99, qty(t.json));
  check(
    "zero topdeck-top16 evidence rows",
    t.json.picks.every((p) => p.evidence.every((e) => e.source !== "topdeck-top16")),
  );

  console.log("\nThrasios + Tymna — partner pair:");
  const p = await autofill({
    game: "mtg",
    format: "commander",
    leaderIds: [thrasios.id, tymna.id],
    seed,
  });
  check("responds 200", p.status === 200, p.json.error);
  check("98 picks", qty(p.json) === 98, qty(p.json));
  check(
    "no validation errors",
    p.json.issues.every((i) => i.severity !== "error"),
    p.json.issues.filter((i) => i.severity === "error").slice(0, 3),
  );

  console.log("\nKozilek — colorless identity:");
  const z = await autofill({ game: "mtg", format: "commander", leaderIds: [kozilek.id], seed });
  check("responds 200", z.status === 200, z.json.error);
  check("99 picks", qty(z.json) === 99, qty(z.json));
  const wastes = z.json.picks.find((pk) => nameOf(z.json, pk.cardId) === "Wastes");
  check("Wastes as filler", wastes !== undefined && wastes.tier === "filler", wastes);

  console.log("\nOne Piece — the adapter declares no autofill:");
  const op = await autofill({
    game: "optcg",
    format: "standard",
    leaderIds: [atraxa.id], // never reached — the adapter gate answers first
    seed,
  });
  check("responds 400", op.status === 400, op.status);
  check("names the gate", op.json.error === "No autofill for optcg", op.json.error);

  // ------------------------------------------------------------------- Y6b
  console.log("\nAtraxa — the deck's goals (Y6b) — 4 POSTs:");
  const picksKey = (r: ShellResponse) => JSON.stringify(r.picks.map((pk) => [pk.cardId, pk.qty]));
  const g0 = await autofill({ ...body, goals: { v: 1, budget: { perCardUsd: 5 } } });
  check(
    "goals without a target (a budget alone) → the no-goals shell exactly, no notes",
    g0.status === 200 && picksKey(g0.json) === picksKey(a1.json) && g0.json.notes.length === 0,
    g0.json.notes,
  );
  const flagged = (r: ShellResponse, key: string) =>
    r.picks.filter((pk) => {
      const wire = r.cards.find((c) => c.id === pk.cardId) as { attrs?: Record<string, unknown> };
      return wire?.attrs?.[key] !== undefined;
    });
  const g2 = await autofill({ ...body, goals: { v: 1, targetLevel: 2 } });
  check(
    "target 2: responds 200, 99 picks",
    g2.status === 200 && qty(g2.json) === 99,
    g2.json.error,
  );
  check(
    "target 2: no Game Changer, no land denial, one extra-turn card at most",
    flagged(g2.json, "game_changer").length === 0 &&
      flagged(g2.json, "mld").length === 0 &&
      flagged(g2.json, "extra_turn").length <= 1,
    ["game_changer", "mld", "extra_turn"].map((k) => flagged(g2.json, k).map((pk) => pk.cardId)),
  );
  check(
    "target 2: no staple locked in (WAVE4 F)",
    g2.json.picks.every((pk) => pk.tier !== "locked"),
  );
  const gcFree = flagged(a1.json, "game_changer").length;
  check(
    `target 2: "Skipped ${gcFree} Game Changers. Your Bracket 2 target allows none (Wizards' list)"`,
    gcFree > 0 &&
      g2.json.notes.includes(
        `Skipped ${gcFree} Game Changer${gcFree === 1 ? "" : "s"}. Your Bracket 2 target allows none (Wizards' list)`,
      ),
    g2.json.notes,
  );
  check(
    "target 2: every note names its source, in plain words",
    g2.json.notes.every(
      (n) => /\((Wizards' list|Scryfall Tagger|Commander Spellbook)\)$/.test(n) && !/\d\+/.test(n),
    ),
    g2.json.notes,
  );
  // WAVE4 E's acceptance, live: the shell's own read — its facts from the
  // facts route, the real adapter — never passes the target.
  const shellIds = [...new Set([atraxa.id, ...g2.json.picks.map((pk) => pk.cardId)])].sort();
  const factsRes = await fetch(`${BASE}/api/combos/complete?game=mtg&ids=${shellIds.join(",")}`);
  const facts = (await factsRes.json()) as { combos: CompleteCombo[]; freshness: BracketFreshness };
  const cards = new Map<string, CardData>(
    g2.json.cards.map((c) => [c.id, c as unknown as CardData]),
  );
  const deck = {
    gameId: "mtg" as const,
    formatCode: "commander",
    zones: {
      commander: [{ cardId: atraxa.id, qty: 1, tags: [] }],
      main: g2.json.picks.map((pk) => ({ cardId: pk.cardId, qty: pk.qty, tags: [] })),
    },
  };
  const brackets = getAdapter("mtg").brackets!;
  const read = brackets.assess({
    deck,
    cards,
    combos: facts.combos,
    freshness: facts.freshness,
    targetLevel: 2,
  });
  const line = brackets.line(read, { deck, cards, progress: null, targetLevel: 2 });
  // The read is unavailable while a feed it depends on is stale or missing;
  // the facts route says which, and then there is no read to hold to 2.
  const unfresh =
    factsRes.status === 200
      ? Object.entries(facts.freshness.feeds).filter(
          ([, feed]) => feed.state === "stale" || feed.state === "missing",
        )
      : [];
  const TARGET_CHECK = "target 2: the shell's read stays inside it";
  if (unfresh.length > 0 && read.status === "unavailable") {
    skip(
      TARGET_CHECK,
      `no read on this database: ${unfresh
        .map(
          ([name, feed]) => `${name} is ${feed.state}${feed.asOf ? ` (as of ${feed.asOf})` : ""}`,
        )
        .join(", ")}`,
    );
  } else {
    check(
      `${TARGET_CHECK} — "${line}"`,
      factsRes.status === 200 &&
        read.minimum <= 2 &&
        read.conflicts.length === 0 &&
        read.review.every(
          (q) => q.raisesTo <= 2 || (q.id.startsWith("extra-turns:plan-") && q.cards.length === 1),
        ) &&
        /^Your target: Bracket 2 · (nothing here goes past Battlecruiser|the cards say at least 2|the cards say (1 to 2|2) or 4, planning multiple extra turns is your call)$/.test(
          line,
        ),
      { minimum: read.minimum, conflicts: read.conflicts, status: read.status },
    );
  }
  const g3 = await autofill({ ...body, goals: { v: 1, targetLevel: 3 } });
  const permanentFastMana = (r: ShellResponse) =>
    flagged(r, "game_changer").filter((pk) => {
      const card = r.cards.find((c) => c.id === pk.cardId)!;
      return brackets.guide!.list.category!(card.externalKey) === "Permanent Fast Mana";
    });
  check(
    "target 3: three Game Changers at most and no Permanent Fast Mana",
    g3.status === 200 &&
      flagged(g3.json, "game_changer").length <= 3 &&
      permanentFastMana(g3.json).length === 0,
    flagged(g3.json, "game_changer").length,
  );
  const gBad = await autofill({ ...body, goals: { v: 1, targetLevel: 9 } });
  check(
    "goals that don't fit the game → 400 Invalid goals",
    gBad.status === 400 && gBad.json.error === "Invalid goals",
    gBad.status,
  );

  // -------------------------------------------------------- AUTOFILL-REACH
  // A target that is set is built up to (the owner's call of 2026-11-17).
  // The December pool already reaches 4. Exercise the swap planner at 5.
  console.log("\nEtali — a target that is set is built up to (AUTOFILL-REACH) — 3 POSTs:");
  const etali = await findCard("Etali, Primal Storm");
  const etaliBody = { game: "mtg", format: "commander", leaderIds: [etali.id], seed: 424_242 };
  const e0 = await autofill(etaliBody);
  const e4 = await autofill({ ...etaliBody, goals: { v: 1, targetLevel: 4 } });
  const e5 = await autofill({ ...etaliBody, goals: { v: 1, targetLevel: 5 } });
  const changers = (r: ShellResponse) => flagged(r, "game_changer").length;
  const had = changers(e0.json);
  check(
    `no target: the Etali fixture starts with four Game Changers (${had})`,
    e0.status === 200 && qty(e0.json) === 99 && had === 4,
    had,
  );
  check(
    `target 4: 99 picks, four Game Changers (${changers(e4.json)})`,
    e4.status === 200 && qty(e4.json) === 99 && changers(e4.json) === 4,
    e4.json.error ?? changers(e4.json),
  );
  check(
    "target 4: at most three Permanent Fast Mana and no mass land denial",
    permanentFastMana(e4.json).length <= 3 && flagged(e4.json, "mld").length === 0,
    e4.json.notes,
  );
  check(
    "target 4: the deck already meets the target and needs no swaps",
    picksKey(e4.json) === picksKey(e0.json) && e4.json.notes.length === 0,
    e4.json.notes,
  );
  check(
    "target 5: seven Game Changers reach Unlimited by total count",
    e5.status === 200 && qty(e5.json) === 99 && changers(e5.json) === 7,
    { notes: e5.json.notes, total: changers(e5.json) },
  );
  const cameIn = e5.json.picks.filter((pk) => pk.tier === "reach");
  const cameInIds = new Set(cameIn.map((pk) => pk.cardId));
  check(
    `target 5: ${7 - had} came in, each marked and each a Game Changer`,
    cameIn.length === 7 - had &&
      flagged(e5.json, "game_changer").filter((pk) => cameInIds.has(pk.cardId)).length ===
        cameIn.length,
    cameIn.map((pk) => nameOf(e5.json, pk.cardId)),
  );
  const e0Ids = new Set(e0.json.picks.map((pk) => pk.cardId));
  const e5Ids = new Set(e5.json.picks.map((pk) => pk.cardId));
  const wentOut = e0.json.picks.filter((pk) => !e5Ids.has(pk.cardId));
  check(
    "target 5: a swap, card for card: every other pick is the no-target shell's, and what left was sampled",
    e5.json.picks.filter((pk) => !e0Ids.has(pk.cardId)).length === cameIn.length &&
      wentOut.length === cameIn.length &&
      wentOut.every((pk) => pk.tier === "sampled"),
    wentOut.map((pk) => `${nameOf(e0.json, pk.cardId)} (${pk.tier})`),
  );
  check(
    "target 4: the original mana curve and lands are unchanged",
    JSON.stringify(e4.json.groups) === JSON.stringify(e0.json.groups),
    e4.json.groups,
  );
  // No replaceable zero-drop remains for the last swap. Only the nearest
  // bucket may donate the missing slot in this fixture.
  const expectedGroups = e0.json.groups.map((group) => ({
    ...group,
    picks: group.picks + (group.id === "curve-0" ? 1 : group.id === "curve-1" ? -1 : 0),
  }));
  check(
    "target 5: one zero-mana Game Changer borrows from the adjacent one-mana slot",
    JSON.stringify(e5.json.groups) === JSON.stringify(expectedGroups),
    { before: e0.json.groups, after: e5.json.groups },
  );
  const reachNote = `Added ${cameIn.length} Game Changer${cameIn.length === 1 ? "" : "s"} toward your Bracket 5 target (Wizards' list)`;
  check(`target 5: "${reachNote}"`, e5.json.notes.includes(reachNote), e5.json.notes);
  // The shell's own read, its facts from the facts route: the floor is the target.
  const etaliIds = [...new Set([etali.id, ...e4.json.picks.map((pk) => pk.cardId)])].sort();
  const etaliFactsRes = await fetch(
    `${BASE}/api/combos/complete?game=mtg&ids=${etaliIds.join(",")}`,
  );
  const etaliFacts = (await etaliFactsRes.json()) as {
    combos: CompleteCombo[];
    freshness: BracketFreshness;
  };
  const etaliCards = new Map<string, CardData>(
    e4.json.cards.map((c) => [c.id, c as unknown as CardData]),
  );
  const etaliDeck = {
    gameId: "mtg" as const,
    formatCode: "commander",
    zones: {
      commander: [{ cardId: etali.id, qty: 1, tags: [] }],
      main: e4.json.picks.map((pk) => ({ cardId: pk.cardId, qty: pk.qty, tags: [] })),
    },
  };
  const etaliRead = brackets.assess({
    deck: etaliDeck,
    cards: etaliCards,
    combos: etaliFacts.combos,
    freshness: etaliFacts.freshness,
    targetLevel: 4,
  });
  const etaliLine = brackets.line(etaliRead, {
    deck: etaliDeck,
    cards: etaliCards,
    progress: null,
    targetLevel: 4,
  });
  check(
    `target 4: the shell's read has its floor at the target, nothing above it — "${etaliLine}"`,
    etaliFactsRes.status === 200 && etaliRead.minimum === 4 && etaliRead.conflicts.length === 0,
    { minimum: etaliRead.minimum, conflicts: etaliRead.conflicts, status: etaliRead.status },
  );
  // -------------------------------------------------------- AUTOFILL-TOTAL
  // A deck total (the owner's idea 5 of 2026-11-24): the list is fitted
  // under it, or a note says how far over it is and why. The whole deck is
  // priced here from the answer's own cards, the commander included, and
  // set beside the answer's own figure: one number, worked out one way.
  console.log("\nA deck total: fitted under it, or said how far over (AUTOFILL-TOTAL) — 2 POSTs:");
  /** The deck's cost in cents from the answer alone: the commanders' wires and every pick. */
  const deckCents = (r: ShellResponse, leaderIds: string[]) => {
    let cents = 0;
    for (const id of leaderIds) {
      const price = r.cards.find((c) => c.id === id)?.cheapestUsd ?? null;
      if (price !== null) cents += Math.round(price * 100);
    }
    for (const pk of r.picks) {
      if (pk.cheapestUsd !== null) cents += Math.round(Number(pk.cheapestUsd) * 100) * pk.qty;
    }
    return cents;
  };
  const fitted = await autofill({ ...etaliBody, totalUsd: 100 });
  const fittedCents = fitted.status === 200 ? deckCents(fitted.json, [etali.id]) : NaN;
  check(
    `Etali at $100: 99 picks, no validation error, and the whole deck costs $${(fittedCents / 100).toFixed(2)}, at or under the total`,
    fitted.status === 200 &&
      qty(fitted.json) === 99 &&
      fitted.json.issues.every((i) => i.severity !== "error") &&
      fittedCents <= 100_00,
    fitted.json.error ?? { cents: fittedCents, picks: qty(fitted.json) },
  );
  check(
    "…the answer's own figure is that number, against that total, and no note speaks of the total",
    fitted.json.deck !== undefined &&
      Math.round(fitted.json.deck.estUsd * 100) === fittedCents &&
      fitted.json.deck.totalUsd === 100 &&
      fitted.json.notes.every((n) => !/deck total/.test(n)),
    { deck: fitted.json.deck, notes: fitted.json.notes },
  );
  const plainCents = deckCents(e0.json, [etali.id]);
  const cameInCheaper = fitted.json.picks.filter((pk) => pk.tier === "fit");
  const plainIds = new Set(e0.json.picks.map((pk) => pk.cardId));
  check(
    `…the same seed with no total costs $${(plainCents / 100).toFixed(2)} and carries no figure: the fit brought in ${cameInCheaper.length} cards, each marked, and every other ranked pick is that list's`,
    plainCents > 100_00 &&
      e0.json.deck === undefined &&
      cameInCheaper.length > 0 &&
      fitted.json.picks
        .filter((pk) => pk.tier !== "fit" && pk.tier !== "filler")
        .every((pk) => plainIds.has(pk.cardId)),
    { plainCents, cameIn: cameInCheaper.length },
  );
  check(
    "…every group holds what it held without a total",
    JSON.stringify(fitted.json.groups) === JSON.stringify(e0.json.groups),
    { fitted: fitted.json.groups, plain: e0.json.groups },
  );
  const sheoldred = await findCard("Sheoldred, the Apocalypse");
  const tooDear = await autofill({
    game: "mtg",
    format: "commander",
    leaderIds: [sheoldred.id],
    seed: 424_242,
    totalUsd: 50,
  });
  const overCents = tooDear.status === 200 ? deckCents(tooDear.json, [sheoldred.id]) : NaN;
  const commanderUsd = tooDear.json.cards?.find((c) => c.id === sheoldred.id)?.cheapestUsd ?? null;
  check(
    `Sheoldred at $50 cannot: the commander alone is $${commanderUsd}, and the whole deck costs $${(overCents / 100).toFixed(2)} (the example holds while the commander costs more than the total)`,
    tooDear.status === 200 &&
      qty(tooDear.json) === 99 &&
      commanderUsd !== null &&
      commanderUsd > 50 &&
      overCents > 50_00 &&
      tooDear.json.deck !== undefined &&
      Math.round(tooDear.json.deck.estUsd * 100) === overCents,
    tooDear.json.error ?? { commanderUsd, overCents, deck: tooDear.json.deck },
  );
  const overNote = tooDear.json.notes?.find((n) => /deck total/.test(n));
  check(
    `…and one note says so, naming the commander and what the deck comes to: "${overNote}"`,
    overNote !== undefined &&
      /^Your commander comes to about \$\d[\d,.]*, already over your \$50 deck total\. Autofill picked the cheapest cards that fit, and the deck comes to about \$\d[\d,.]*\.$/.test(
        overNote,
      ) &&
      overNote.includes(`about $${Math.round(overCents / 100).toLocaleString("en-US")}.`),
    tooDear.json.notes,
  );

  // ------------------------------------------------------------------- W9c
  interface RandomLeader {
    leader: {
      id: string;
      name: string;
      isLeaderCandidate: boolean;
      legality: { status: string; condition?: unknown }[];
    } | null;
    error?: string;
  }
  console.log("\nGET /api/leaders/random (W9c) — 3 of the 30/min bucket:");
  const roll = async (game: string) => {
    const res = await fetch(`${BASE}/api/leaders/random?game=${game}`);
    return { status: res.status, headers: res.headers, json: (await res.json()) as RandomLeader };
  };
  const [r1, r2, rOp] = [await roll("mtg"), await roll("mtg"), await roll("optcg")];
  check("mtg responds 200", r1.status === 200, r1.json.error);
  check("no-store", r1.headers.get("cache-control")?.includes("no-store") === true);
  check("a leader candidate", r1.json.leader?.isLeaderCandidate === true, r1.json.leader?.name);
  check(
    "legal as rolled (no unconditional banned/not_legal row)",
    (r1.json.leader?.legality ?? []).every(
      (l) => l.condition != null || !["banned", "not_legal"].includes(l.status),
    ),
    r1.json.leader?.legality,
  );
  check(
    `two rolls differ (${r1.json.leader?.name} / ${r2.json.leader?.name}; 1-in-100 repeat odds — rerun on a tie)`,
    r1.json.leader?.id !== r2.json.leader?.id,
  );
  check("optcg responds 200", rOp.status === 200, rOp.json.error);
  check(
    "optcg leader candidate",
    rOp.json.leader?.isLeaderCandidate === true,
    rOp.json.leader?.name,
  );

  console.log("\nGET /api/cards/[id]/combos (W9c) — Kiki-Jiki, edge-cached:");
  const kiki = await findCard("Kiki-Jiki, Mirror Breaker");
  const comboRes = await fetch(`${BASE}/api/cards/${kiki.id}/combos?fit=31`);
  const comboJson = (await comboRes.json()) as {
    total: number;
    combos: { pieces: { id: string; name: string; externalKey: string }[] }[];
    error?: string;
  };
  check("responds 200", comboRes.status === 200, comboJson.error);
  check(
    "public s-maxage cache header (Vercel may rewrite — trust x-vercel-cache in prod)",
    comboRes.headers.get("cache-control")?.includes("s-maxage") === true ||
      BASE !== "http://localhost:3000",
    comboRes.headers.get("cache-control"),
  );
  check(
    "combos found for a combo-dense anchor",
    comboJson.total > 0 && comboJson.combos.length > 0,
  );
  check(
    "every piece carries an externalKey (the Add-N-pieces resolve path)",
    comboJson.combos.every((c) => c.pieces.every((pc) => !!pc.externalKey)),
  );
  const fit0 = await fetch(`${BASE}/api/cards/${kiki.id}/combos?fit=8`);
  const fit0Json = (await fit0.json()) as { total: number };
  check(
    "fit narrows honestly (mono-R ≤ WUBRG)",
    fit0.status === 200 && fit0Json.total <= comboJson.total,
    { mono: fit0Json.total, all: comboJson.total },
  );

  // ------------------------------------------------------------------- X3
  interface CardWireLite {
    id: string;
    name: string;
    externalKey: string;
    isLeaderCandidate: boolean;
    legality: unknown[];
    image: string | null;
  }
  interface ComboAnswer {
    combo?: { externalKey: string; pieces: { id: string; name: string; externalKey: string }[] };
    cards?: CardWireLite[];
    error?: string;
  }
  console.log(
    "\nGET /api/combos/[key] (X3) — Kiki-Jiki's most popular fitting combo, edge-cached:",
  );
  const kikiFit = (await (await fetch(`${BASE}/api/cards/${kiki.id}/combos?fit=8`)).json()) as {
    combos: { externalKey: string }[];
  };
  const comboKey = kikiFit.combos[0]?.externalKey ?? "";
  const one = await fetch(`${BASE}/api/combos/${comboKey}`);
  const oneJson = (await one.json()) as ComboAnswer;
  check(`responds 200 for ${comboKey}`, one.status === 200, oneJson.error);
  check(
    "public s-maxage cache header (Vercel may rewrite — trust x-vercel-cache in prod)",
    one.headers.get("cache-control")?.includes("s-maxage") === true ||
      BASE !== "http://localhost:3000",
    one.headers.get("cache-control"),
  );
  const pieces = oneJson.combo?.pieces ?? [];
  const wires = oneJson.cards ?? [];
  check(
    "one full wire per piece, in the pieces' order (name order)",
    pieces.length >= 2 &&
      JSON.stringify(wires.map((w) => w.id)) === JSON.stringify(pieces.map((pc) => pc.id)) &&
      wires.every((w) => Array.isArray(w.legality) && "image" in w),
    { pieces: pieces.map((pc) => pc.name), wires: wires.map((w) => w.name) },
  );
  const kikiWire = wires.find((w) => w.id === kiki.id);
  check(
    "the commander is a piece, a leader candidate, and resolvable by its ?leader= key",
    kikiWire?.isLeaderCandidate === true &&
      pieces.some((pc) => pc.id === kiki.id && pc.externalKey === kikiWire.externalKey),
  );
  const miss = await fetch(`${BASE}/api/combos/999999999-999999999`);
  check(
    "an unknown key → 404 with the same cache header (the miss cache)",
    miss.status === 404 &&
      (miss.headers.get("cache-control")?.includes("s-maxage") === true ||
        BASE !== "http://localhost:3000"),
    { status: miss.status, cache: miss.headers.get("cache-control") },
  );
  const offShape = await fetch(`${BASE}/api/combos/not-a-key`);
  check("an off-shape key → 400", offShape.status === 400, offShape.status);

  console.log("\nkeep with the combo's pieces, through the real planner (X3) — 2 POSTs:");
  const keepPieces = pieces
    .filter((pc) => pc.id !== kiki.id)
    .map((pc) => ({ cardId: pc.id, zone: "main", qty: 1 }));
  const kept = await autofill({
    game: "mtg",
    format: "commander",
    leaderIds: [kiki.id],
    keep: keepPieces,
    seed,
  });
  check("responds 200", kept.status === 200, kept.json.error);
  const keptIds = new Set(keepPieces.map((k) => k.cardId));
  check(
    "the pieces are never re-suggested",
    kept.json.picks.every((pk) => !keptIds.has(pk.cardId)),
    kept.json.picks
      .filter((pk) => keptIds.has(pk.cardId))
      .map((pk) => nameOf(kept.json, pk.cardId)),
  );
  check(
    `the plan fills around them: ${99 - keepPieces.length} picks`,
    qty(kept.json) === 99 - keepPieces.length,
    qty(kept.json),
  );
  check(
    "a fitting combo raises no color-identity issue",
    kept.json.issues.every((i) => i.code !== "COLOR_IDENTITY"),
    kept.json.issues,
  );
  const pestermite = await findCard("Pestermite");
  const offColor = await autofill({
    game: "mtg",
    format: "commander",
    leaderIds: [kiki.id],
    keep: [...keepPieces, { cardId: pestermite.id, zone: "main", qty: 1 }],
    seed,
  });
  check(
    "a kept piece outside the commander's colors is NOT refused (200)",
    offColor.status === 200,
  );
  check(
    "…it comes back in issues: a COLOR_IDENTITY error naming it",
    offColor.json.issues.some(
      (i) =>
        i.code === "COLOR_IDENTITY" &&
        i.severity === "error" &&
        (i.cardIds ?? []).includes(pestermite.id),
    ),
    offColor.json.issues,
  );

  const skips = skipped === 0 ? "" : ` (${skipped} skipped: this database lacks their data)`;
  console.log(
    failures === 0 ? `\nautofill smoke: all green${skips}` : `\n${failures} FAILURES${skips}`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
