/**
 * End-to-end smoke for the recommendation engine (P3.1): builds a real guest
 * deck through the public API, then asserts the dark route's evidence
 * contract against live data. Runs outside `pnpm check` (live server + DB).
 *
 *   pnpm smoke:recommend                                  # http://localhost:3000
 *   SMOKE_ALLOW_REMOTE=1 BASE_URL=https://deckwarden.gg pnpm smoke:recommend   # a deploy, on purpose
 *
 * Covers: every recommendation carries evidence (no bare scores) · sources
 * are the real ones (edhrec_rank / spellbook / curve-template /
 * topdeck-top16 / deck-types) · deck cards and basic lands never come back ·
 * color-identity fit · combo participation names its deck partners (Basalt
 * Monolith → Rings of Brighthearth) · budget and limit params · tiny-deck
 * curve evidence degrades to low confidence · no-store caching · (P3.7)
 * `?owned=1` from a guest is honest: requested, NOT applied, reason
 * "signed-out", and the pool is NOT emptied (the signed-in states live in
 * smoke:collection). Cleans up its decks even on failure.
 *
 * P3.8 tournament-signal contract, both directions: a SECOND deck under a
 * commander with aggregated top-16 lists (Kinnan, Bonder Prodigy — 1,474
 * lists in the 180-day corpus; Talrand, the main fixture, has ZERO) must
 * surface topdeck-top16 evidence with the disclosed scope in the words, and
 * the Talrand deck must carry NO topdeck-top16 evidence at all — honest
 * absence, never a neutral filler. Costs one extra deck create against the
 * per-IP limiter (10/hour, 30/day).
 *
 * Also covers the Combo Radar route (P3.3) on the same fixture deck:
 * Basalt Monolith alone → the Rings combo in oneAway with the add target
 * named; Rings added → the pair in inDeck with no missing pieces.
 *
 * P3.11: the radar response's additive `tournaments` block (the Cut
 * Coach's signals, same fetch) — Talrand's set answers the honest empty
 * shape (null context, empty byCard); the Kinnan deck answers a measured
 * context whose byCard covers the main-deck card (lists may be 0 — real
 * data) and NEVER the commander (no self-rows at ingest).
 *
 * Y2b: the draft snapshot route (POST /api/recommendations) — the same
 * engine without a deck row. Its section creates nothing: it posts the
 * fixture deck's cards as a snapshot and must answer exactly what the deck
 * GET just answered (ids, order, evidence), honor the budget, and answer
 * 400 for One Piece, a stray id, no leader and malformed JSON.
 *
 * Y6a: goals in Suggestions, on the same fixture deck. With no target every
 * row's conflicts are flags (Rings of Brighthearth says what it would make
 * the deck); with a target of 2 and a $1 budget saved through the goals
 * PATCH (the owner's token), the over-target cards are hidden and counted —
 * the kept list is the no-goals list minus them, in order, still 25 long
 * (rank all → goals → slice) — the budget flags pricier rows, a visitor
 * (no token) gets the same hidden cards and never the budget, and the
 * snapshot with the same goals answers the same list and the same hidden
 * cards. The goals are cleared before the Radar section. The Radar's rows
 * carry the combo's tag and "relevant" mark now (Y6a's plumbing).
 *
 * COMMANDER-FIT: the list's themes, through the draft route (nothing is
 * created). Edgar Markov alone — a commander whose rules text names its own
 * type — gets Vampires, each row leading with the list's own line and
 * carrying the older evidence after it; the Talrand fixture names no type
 * and no row of its deck carries the line.
 *
 * CURVE-GAP: the curve as Suggestions read it, through the draft route
 * again. A whole precon with nothing at mana value 0 (Plunder the Graves,
 * read off the precons route) is short two cards there, not a whole gap:
 * at most two of its 25 rows cost zero mana, where ten did. And a row that
 * is there for its rank and a curve gap scores exactly the rank plus the
 * cards missing over the template's widest bucket.
 *
 * CURVE-GAP amended (the owner's call, "Keep lands out"): a land is a row
 * only where it completes a combo with the list. Peace Offering's curve
 * sits near the template, so with the 0-mana rows gone ten of its 25 rows
 * were fetch and shock lands that top-16 lists run; every land among its
 * rows now carries a Commander Spellbook line, or there is none.
 */
import { BASE } from "./smoke/guard"; // first import: a non-local BASE_URL exits 1 here

import { getAdapter } from "../src/lib/games/registry";
import { popularityScore, WEIGHTS } from "../src/lib/recommend/rank";

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) {
    console.log(`  ok    ${label}`);
  } else {
    failures++;
    console.error(`  FAIL  ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ""}`);
  }
}

async function api(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown } = {},
): Promise<{ status: number; json: unknown; headers: Headers }> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(opts.token ? { "x-deck-token": opts.token } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON is fine */
  }
  return { status: res.status, json, headers: res.headers };
}

async function findCard(query: string): Promise<{ id: string; name: string }> {
  const { status, json } = await api(
    "GET",
    `/api/cards/search?game=mtg&name=${encodeURIComponent(query)}&limit=1`,
  );
  const results = (json as { results?: { id: string; name: string }[] })?.results ?? [];
  if (status !== 200 || results.length === 0) {
    throw new Error(`Card search for "${query}" failed (status ${status})`);
  }
  return results[0];
}

interface Evidence {
  source: string;
  why: string;
  with: { cardId: string; name: string }[];
  howOften: string | null;
  confidence: string;
}
interface Conflict {
  rule: string;
  source: string;
  why: string;
  severity: "hide" | "flag";
}
interface Rec {
  cardId: string;
  name: string;
  primaryType: string | null;
  costValue: number | null;
  ciMask: number;
  cheapestUsd: string | null;
  score: number;
  confidence: string;
  evidence: Evidence[];
  conflicts: Conflict[];
}
interface RecsBody {
  recommendations?: Rec[];
  hidden?: Rec[];
  combosTruncated?: boolean;
}
interface ComboPieceWire {
  id: string;
  name: string;
}
interface DeckCombo {
  id: number;
  externalKey: string;
  results: string[];
  templates: string[];
  popularity: number | null;
  tag: string | null;
  relevant: boolean | null;
  inDeckPieces: ComboPieceWire[];
  missingPieces: ComboPieceWire[];
}
interface RadarBody {
  inDeck?: DeckCombo[];
  oneAway?: DeckCombo[];
  truncated?: boolean;
  tournaments?: {
    context: { commanderNames: string[]; lists: number; since: string | null } | null;
    byCard: Record<string, { lists: number; top4: number }>;
  };
}

const SOURCES = new Set([
  "edhrec_rank",
  "spellbook",
  "curve-template",
  "topdeck-top16",
  // COMMANDER-FIT: a card that carries one of the list's themes says so.
  "deck-types",
]);
const CONFIDENCES = new Set(["high", "medium", "low"]);
const BASICS = new Set(["Plains", "Island", "Swamp", "Mountain", "Forest", "Wastes"]);

async function main() {
  console.log(`recommend smoke against ${BASE}`);
  const commander = await findCard("talrand sky summoner");
  const monolith = await findCard("basalt monolith");
  const counterspell = await findCard("counterspell");
  console.log(`  commander "${commander.name}", in-deck combo piece "${monolith.name}"`);

  const created = await api("POST", "/api/decks", {
    body: { game: "mtg", format: "commander", name: "Recommend smoke deck" },
  });
  const createdJson = created.json as { deck: { id: string }; claimToken?: string };
  const deckId = createdJson?.deck?.id;
  const token = createdJson?.claimToken;
  if (created.status !== 201 || !deckId || !token) throw new Error("deck create failed; aborting");

  try {
    const put = await api("PUT", `/api/decks/${deckId}/cards`, {
      token,
      body: {
        cards: [
          { cardId: commander.id, zone: "commander", qty: 1, tags: [] },
          { cardId: monolith.id, zone: "main", qty: 1, tags: [] },
          { cardId: counterspell.id, zone: "main", qty: 1, tags: [] },
        ],
      },
    });
    const deckCi = (put.json as { ciMask?: number })?.ciMask ?? 0;
    check("PUT cards → 200 with ci_mask", put.status === 200 && deckCi > 0, put.json);
    const inDeck = new Set([commander.id, monolith.id, counterspell.id]);

    const res = await api("GET", `/api/decks/${deckId}/recommendations`);
    check("GET recommendations → 200", res.status === 200, res.json);
    check("response is no-store", res.headers.get("cache-control") === "no-store");
    const recs = (res.json as { recommendations?: Rec[] })?.recommendations ?? [];
    check("returns recommendations", recs.length > 0);

    check(
      "every recommendation carries evidence — never a bare score",
      recs.every((r) => Array.isArray(r.evidence) && r.evidence.length > 0),
    );
    check(
      "evidence names real sources with honest fields",
      recs.every((r) =>
        r.evidence.every(
          (e) =>
            SOURCES.has(e.source) &&
            e.why.length > 0 &&
            CONFIDENCES.has(e.confidence) &&
            Array.isArray(e.with) &&
            (e.howOften === null || e.howOften.length > 0),
        ),
      ),
    );
    check(
      "overall confidence present and scores in [0,1]",
      recs.every((r) => CONFIDENCES.has(r.confidence) && r.score >= 0 && r.score <= 1),
    );
    check(
      "never recommends cards already in the deck",
      recs.every((r) => !inDeck.has(r.cardId)),
    );
    check(
      "color-identity fit on every recommendation",
      recs.every((r) => (r.ciMask & ~deckCi) === 0),
    );
    check(
      "basic lands are never advice",
      recs.every((r) => !BASICS.has(r.name)),
    );
    check(
      "tiny deck → any curve-template evidence degrades to low confidence",
      recs.every((r) =>
        r.evidence.every((e) => e.source !== "curve-template" || e.confidence === "low"),
      ),
    );

    // Combo participation: Basalt Monolith in deck → Rings of Brighthearth
    // (colorless, CI-fits) should surface with spellbook evidence naming it.
    const rings = recs.find((r) => r.name === "Rings of Brighthearth");
    check("combo candidate Rings of Brighthearth surfaces", rings !== undefined);
    const ringsEvidence = rings?.evidence.find((e) => e.source === "spellbook");
    check(
      "spellbook evidence names the deck partner (with what)",
      ringsEvidence !== undefined && ringsEvidence.with.some((w) => w.cardId === monolith.id),
      rings?.evidence,
    );

    const limited = await api("GET", `/api/decks/${deckId}/recommendations?limit=5`);
    const limitedRecs = (limited.json as { recommendations?: Rec[] })?.recommendations ?? [];
    check("limit=5 respected", limited.status === 200 && limitedRecs.length <= 5);

    const budget = await api("GET", `/api/decks/${deckId}/recommendations?budget=2`);
    const budgetRecs = (budget.json as { recommendations?: Rec[] })?.recommendations ?? [];
    check(
      "budget=2 → only cards with a known price ≤ $2",
      budget.status === 200 &&
        budgetRecs.length > 0 &&
        budgetRecs.every((r) => r.cheapestUsd !== null && parseFloat(r.cheapestUsd) <= 2),
    );

    check(
      "invalid budget → 400",
      (await api("GET", `/api/decks/${deckId}/recommendations?budget=-3`)).status === 400,
    );

    // Collections hook (P3.7): a guest opting in gets the hook OFF, disclosed.
    const ownedGuest = await api("GET", `/api/decks/${deckId}/recommendations?owned=1`);
    const ownedMeta = (
      ownedGuest.json as { owned?: { requested: boolean; applied: boolean; reason?: string } }
    )?.owned;
    const ownedRecs = (ownedGuest.json as { recommendations?: Rec[] })?.recommendations ?? [];
    check(
      "?owned=1 signed out → 200, requested but not applied, reason signed-out, pool NOT emptied",
      ownedGuest.status === 200 &&
        ownedMeta?.requested === true &&
        ownedMeta.applied === false &&
        ownedMeta.reason === "signed-out" &&
        ownedRecs.length > 0,
      ownedMeta,
    );
    check(
      "no owned param → owned.requested false",
      (res.json as { owned?: { requested: boolean } })?.owned?.requested === false,
    );
    check(
      "invalid owned value → 400",
      (await api("GET", `/api/decks/${deckId}/recommendations?owned=2`)).status === 400,
    );

    // --- Draft snapshot route (Y2b): the same engine, no deck row, nothing
    // written. The fixture's own cards as a snapshot must answer exactly
    // what the deck GET just answered for them.
    const snapshotBody = {
      game: "mtg",
      format: "commander",
      leaderIds: [commander.id],
      entries: [
        { cardId: monolith.id, qty: 1 },
        { cardId: counterspell.id, qty: 1 },
      ],
    };
    const snap = await api("POST", "/api/recommendations", { body: snapshotBody });
    check("POST /api/recommendations (a draft snapshot) → 200", snap.status === 200, snap.json);
    check("snapshot response is no-store", snap.headers.get("cache-control") === "no-store");
    const snapJson = snap.json as { recommendations?: Rec[]; deckId?: unknown; owned?: unknown };
    const snapRecs = snapJson?.recommendations ?? [];
    const ranking = (list: Rec[]) =>
      JSON.stringify(list.map((r) => [r.cardId, r.evidence.map((e) => `${e.source}:${e.why}`)]));
    check(
      "the snapshot answers what the deck GET answered for the same cards (ids, order, evidence)",
      snapRecs.length > 0 && ranking(snapRecs) === ranking(recs),
      {
        snapshot: snapRecs.slice(0, 3).map((r) => r.name),
        deck: recs.slice(0, 3).map((r) => r.name),
      },
    );
    check(
      "the snapshot answer has no deck id and no owned block (a draft has neither)",
      snapJson?.deckId === undefined && snapJson?.owned === undefined,
    );
    const snapBudget = await api("POST", "/api/recommendations", {
      body: { ...snapshotBody, budget: 2 },
    });
    const snapBudgetRecs = (snapBudget.json as { recommendations?: Rec[] })?.recommendations ?? [];
    check(
      "snapshot budget 2 → only cards with a known price ≤ $2",
      snapBudget.status === 200 &&
        snapBudgetRecs.length > 0 &&
        snapBudgetRecs.every((r) => r.cheapestUsd !== null && parseFloat(r.cheapestUsd) <= 2),
    );
    check(
      "snapshot for One Piece → 400 (no recommendation signals)",
      (
        await api("POST", "/api/recommendations", {
          body: { game: "optcg", format: "standard", leaderIds: [commander.id] },
        })
      ).status === 400,
    );
    const stray = await api("POST", "/api/recommendations", {
      body: { ...snapshotBody, leaderIds: ["00000000-0000-4000-8000-000000000000"] },
    });
    check("snapshot with an id that is no Magic card → 400", stray.status === 400, stray.json);
    check(
      "snapshot with no leader → 400",
      (await api("POST", "/api/recommendations", { body: { ...snapshotBody, leaderIds: [] } }))
        .status === 400,
    );
    const malformed = await fetch(`${BASE}/api/recommendations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    check("snapshot with malformed JSON → 400", malformed.status === 400);

    // --- The list's themes (COMMANDER-FIT), through the draft route again,
    // so nothing is created. A commander whose rules text names its own type
    // gets that type's cards from the first card on, each one saying so
    // before anything else; the fixture's commander names no type, so no
    // row of its deck carries the line.
    const edgar = await findCard("edgar markov");
    const typal = await api("POST", "/api/recommendations", {
      body: { game: "mtg", format: "commander", leaderIds: [edgar.id], entries: [] },
    });
    const typalRecs = (typal.json as RecsBody)?.recommendations ?? [];
    const themed = typalRecs.filter((r) => r.evidence[0]?.source === "deck-types");
    check(
      "a commander that names its own type → that type's cards are suggested, the list's own line leading",
      typal.status === 200 &&
        themed.length >= 5 &&
        themed.every(
          (r) =>
            r.evidence[0].why === "Has the Vampire type, which Edgar Markov's rules text names",
        ),
      {
        status: typal.status,
        themed: themed.length,
        first: typalRecs.slice(0, 3).map((r) => [r.name, r.evidence[0]?.why]),
      },
    );
    check(
      "a theme row still carries the older evidence after its own line (never a bare theme claim)",
      themed.length > 0 &&
        themed.every((r) => r.evidence.every((e) => SOURCES.has(e.source) && e.why.length > 0)),
    );
    check(
      "a commander that names no type → no theme line on any row (honest absence)",
      recs.length > 0 && recs.every((r) => r.evidence.every((e) => e.source !== "deck-types")),
    );

    // --- The curve as Suggestions read it (CURVE-GAP), through the draft
    // route, so nothing is created. A precon is a whole list with nothing at
    // mana value 0, where the template keeps two slots: by the bucket's own
    // share that read as a whole gap and ten of this list's 25 rows cost
    // zero mana, three of them lands. By the cards missing it is two cards'
    // worth, and the list's real gaps (six short at mana value 1) lead.
    const precon = await api("GET", "/api/precons/plunder_the_graves_cma");
    const preconJson = precon.json as {
      deck?: { leaderIds: string[] };
      cards?: { cardId: string; zone: string; qty: number }[];
    };
    const preconLeaders = preconJson.deck?.leaderIds ?? [];
    const whole = await api("POST", "/api/recommendations", {
      body: {
        game: "mtg",
        format: "commander",
        leaderIds: preconLeaders,
        entries: (preconJson.cards ?? [])
          .filter((c) => c.zone === "main")
          .map((c) => ({ cardId: c.cardId, qty: c.qty })),
      },
    });
    const wholeRecs = (whole.json as RecsBody)?.recommendations ?? [];
    const zeroMana = wholeRecs.filter((r) => r.costValue === 0);
    check(
      "a whole list with nothing at mana value 0 → two cards' worth of gap there, not a wall of 0-mana rows",
      precon.status === 200 &&
        whole.status === 200 &&
        wholeRecs.length === 25 &&
        zeroMana.length <= 2,
      { precon: precon.status, status: whole.status, zeroMana: zeroMana.map((r) => r.name) },
    );
    const widest = Math.max(...(getAdapter("mtg").recommend?.curve?.buckets ?? [1]));
    const rankAndCurve = wholeRecs.filter(
      (r) => r.evidence.map((e) => e.source).join() === "edhrec_rank,curve-template",
    );
    const offBy = rankAndCurve.flatMap((r) => {
      const rank = Number((r.evidence[0].howOften ?? "").replace(/[^0-9]/g, ""));
      const counts = r.evidence[1].why.match(/: (\d+) of the template's ~(\d+) /);
      if (!counts || !(rank > 0)) return [[r.name, "unreadable"]];
      const missing = Number(counts[2]) - Number(counts[1]);
      const expected =
        WEIGHTS.popularity * popularityScore(rank) + WEIGHTS.curve * (missing / widest);
      return Math.abs(r.score - expected) > 1e-9 ? [[r.name, r.score, expected]] : [];
    });
    check(
      "a row there for its rank and a curve gap scores the rank plus the cards missing over the widest bucket",
      rankAndCurve.length >= 5 && offBy.length === 0,
      { rows: rankAndCurve.length, offBy: offBy.slice(0, 3) },
    );

    // --- Lands stay out (CURVE-GAP amended, the owner's call), the draft
    // route again. This precon's curve sits near the template, so once the
    // 0-mana rows were gone ten of its 25 rows were lands top-16 lists run.
    // A land is a row only where a combo with the list speaks for it.
    const near = await api("GET", "/api/precons/peace_offering_blc");
    const nearJson = near.json as typeof preconJson;
    const nearRows = await api("POST", "/api/recommendations", {
      body: {
        game: "mtg",
        format: "commander",
        leaderIds: nearJson.deck?.leaderIds ?? [],
        entries: (nearJson.cards ?? [])
          .filter((c) => c.zone === "main")
          .map((c) => ({ cardId: c.cardId, qty: c.qty })),
      },
    });
    const nearRecs = (nearRows.json as RecsBody)?.recommendations ?? [];
    const bareLands = nearRecs.filter(
      (r) => r.primaryType === "Land" && r.evidence.every((e) => e.source !== "spellbook"),
    );
    check(
      "a land is a row only where a combo with the list speaks for it: a whole list near the template's curve gets spells",
      near.status === 200 &&
        nearRows.status === 200 &&
        nearRecs.length === 25 &&
        bareLands.length === 0,
      { precon: near.status, status: nearRows.status, lands: bareLands.map((r) => r.name) },
    );

    // --- Goals (Y6a): the deck's own target and budget, off the row --------
    const plain = res.json as RecsBody;
    check(
      "the answer carries hidden and combosTruncated; no goals → nothing hidden",
      Array.isArray(plain.hidden) &&
        plain.hidden.length === 0 &&
        typeof plain.combosTruncated === "boolean",
      { hidden: plain.hidden?.length, combosTruncated: plain.combosTruncated },
    );
    check(
      "every row carries conflicts beside its evidence; with no target they're flags only",
      recs.every(
        (r) => Array.isArray(r.conflicts) && r.conflicts.every((c) => c.severity === "flag"),
      ),
    );
    const ringsImpact = rings?.conflicts.find((c) => c.rule === "combo");
    check(
      "no target: Rings of Brighthearth says what it would make the deck (the Basalt Monolith pair)",
      ringsImpact !== undefined &&
        ringsImpact.why.startsWith(
          "Could make this deck Bracket 4: completes a two-card combo, your call",
        ),
      rings?.conflicts,
    );

    const goals = { v: 1, targetLevel: 2, budget: { perCardUsd: 1 } };
    const patched = await api("PATCH", `/api/decks/${deckId}`, { token, body: { goals } });
    check("goals PATCH (target 2, $1 a card) → 200", patched.status === 200, patched.json);
    const owner = (await api("GET", `/api/decks/${deckId}/recommendations`, { token }))
      .json as RecsBody;
    const ownerRecs = owner.recommendations ?? [];
    const ownerHidden = owner.hidden ?? [];
    check(
      "target 2: cards are hidden, each with a reason that names the target or its rule",
      ownerHidden.length > 0 &&
        ownerHidden.every((r) =>
          r.conflicts.some((c) => c.severity === "hide" && c.why.length > 0 && c.source.length > 0),
        ),
      ownerHidden.slice(0, 5).map((r) => [r.name, r.conflicts.map((c) => c.why)]),
    );
    check(
      "Rings of Brighthearth — the two-card pair's last piece — is hidden at target 2",
      ownerHidden.some((r) => r.name === "Rings of Brighthearth"),
    );
    check(
      "the kept list holds no hidden reason, and is still full (rank all → goals → slice)",
      ownerRecs.length === recs.length &&
        ownerRecs.every((r) => r.conflicts.every((c) => c.severity === "flag")),
      { kept: ownerRecs.length, before: recs.length },
    );
    const hiddenIds = new Set(ownerHidden.map((r) => r.cardId));
    const survivors = recs.filter((r) => !hiddenIds.has(r.cardId)).map((r) => r.cardId);
    check(
      "the kept list is the no-goals list minus the hidden cards, in order, then the next ones",
      JSON.stringify(ownerRecs.slice(0, survivors.length).map((r) => r.cardId)) ===
        JSON.stringify(survivors),
      {
        survivors: survivors.length,
        kept: ownerRecs.slice(0, 5).map((r) => r.name),
        hidden: ownerHidden.map((r) => r.name),
      },
    );
    check(
      "scores and evidence untouched by goals",
      ownerRecs
        .filter((r) => recs.some((x) => x.cardId === r.cardId))
        .every((r) => {
          const before = recs.find((x) => x.cardId === r.cardId)!;
          return (
            r.score === before.score &&
            JSON.stringify(r.evidence) === JSON.stringify(before.evidence)
          );
        }),
    );
    check(
      "the owner's $1 budget flags pricier rows (the panel asked for All); a card at or under $1 never",
      ownerRecs.some((r) => r.conflicts.some((c) => c.rule === "budget")) &&
        ownerRecs
          .filter((r) => r.cheapestUsd !== null && parseFloat(r.cheapestUsd) <= 1)
          .every((r) => !r.conflicts.some((c) => c.rule === "budget")),
    );
    const visitor = (await api("GET", `/api/decks/${deckId}/recommendations`)).json as RecsBody;
    check(
      "a visitor gets the public target — the same hidden cards — and never the owner's budget",
      JSON.stringify((visitor.hidden ?? []).map((r) => r.cardId)) ===
        JSON.stringify(ownerHidden.map((r) => r.cardId)) &&
        (visitor.recommendations ?? []).every((r) => !r.conflicts.some((c) => c.rule === "budget")),
    );
    const snapGoals = (
      await api("POST", "/api/recommendations", { body: { ...snapshotBody, goals } })
    ).json as RecsBody;
    const conflictsOf = (list: Rec[]) =>
      JSON.stringify(list.map((r) => [r.cardId, r.conflicts.map((c) => c.why)]));
    check(
      "the snapshot with the same goals answers the same list and the same hidden cards",
      ranking(snapGoals.recommendations ?? []) === ranking(ownerRecs) &&
        conflictsOf(snapGoals.recommendations ?? []) === conflictsOf(ownerRecs) &&
        conflictsOf(snapGoals.hidden ?? []) === conflictsOf(ownerHidden),
    );
    check(
      "snapshot goals with a target the game doesn't have → 400",
      (
        await api("POST", "/api/recommendations", {
          body: { ...snapshotBody, goals: { v: 1, targetLevel: 9 } },
        })
      ).status === 400,
    );
    const cleared = await api("PATCH", `/api/decks/${deckId}`, { token, body: { goals: null } });
    check("goals cleared (PATCH null) → 200", cleared.status === 200, cleared.json);

    // --- Combo Radar (P3.3): the same fixture, the other question ------------
    // Basalt Monolith in deck, Rings of Brighthearth not → the pair must
    // show up one card away with the add target and the deck partner named.
    const radar1 = await api("GET", `/api/decks/${deckId}/combos`);
    check("GET combos → 200", radar1.status === 200, radar1.json);
    check("combos response is no-store", radar1.headers.get("cache-control") === "no-store");
    const r1 = radar1.json as RadarBody;
    check(
      "radar wire shape (inDeck / oneAway / truncated)",
      Array.isArray(r1.inDeck) && Array.isArray(r1.oneAway) && typeof r1.truncated === "boolean",
    );
    check(
      "radar carries the additive tournaments block; Talrand's set → null context, empty byCard",
      r1.tournaments !== undefined &&
        r1.tournaments.context === null &&
        Object.keys(r1.tournaments.byCard ?? {}).length === 0,
      r1.tournaments,
    );
    const oneAway = r1.oneAway ?? [];
    check(
      "one-away rows: exactly one missing piece, an external key, honest popularity",
      oneAway.length > 0 &&
        oneAway.every(
          (c) =>
            c.missingPieces.length === 1 &&
            c.externalKey.length > 0 &&
            (c.popularity === null || typeof c.popularity === "number"),
        ),
    );
    check(
      "radar rows carry the combo's tag and its relevant mark (Y6a; null = not ingested)",
      oneAway.every(
        (c) =>
          (c.tag === null || (typeof c.tag === "string" && c.tag.length === 1)) &&
          (c.relevant === null || typeof c.relevant === "boolean"),
      ),
    );
    const ringsCombo = oneAway.find((c) => c.missingPieces[0]?.name === "Rings of Brighthearth");
    check(
      "Basalt Monolith → Rings combo one away, partner named among in-deck pieces",
      ringsCombo !== undefined && ringsCombo.inDeckPieces.some((p) => p.id === monolith.id),
      oneAway.slice(0, 3).map((c) => c.missingPieces[0]?.name),
    );

    // Add the missing piece (the panel's add path lands on this same PUT) →
    // the pair must move to inDeck as a complete, named combo.
    const ringsCard = await findCard("rings of brighthearth");
    const put2 = await api("PUT", `/api/decks/${deckId}/cards`, {
      token,
      body: {
        cards: [
          { cardId: commander.id, zone: "commander", qty: 1, tags: [] },
          { cardId: monolith.id, zone: "main", qty: 1, tags: [] },
          { cardId: counterspell.id, zone: "main", qty: 1, tags: [] },
          { cardId: ringsCard.id, zone: "main", qty: 1, tags: [] },
        ],
      },
    });
    check("PUT adds Rings of Brighthearth", put2.status === 200, put2.json);

    const radar2 = await api("GET", `/api/decks/${deckId}/combos`);
    const r2 = radar2.json as RadarBody;
    const pair = (r2.inDeck ?? []).find(
      (c) =>
        c.missingPieces.length === 0 &&
        [monolith.id, ringsCard.id].every((id) => c.inDeckPieces.some((p) => p.id === id)),
    );
    check(
      "both pieces in deck → complete combo named in inDeck",
      radar2.status === 200 && pair !== undefined,
      (r2.inDeck ?? []).slice(0, 3).map((c) => c.inDeckPieces.map((p) => p.name)),
    );
    check("the complete pair states its results", pair !== undefined && pair.results.length > 0);
    check(
      "the pair no longer sits in oneAway",
      pair !== undefined && !(r2.oneAway ?? []).some((c) => c.id === pair.id),
    );
    check(
      "radar 404s on an unknown deck",
      (await api("GET", "/api/decks/00000000-0000-4000-8000-000000000000/combos")).status === 404,
    );

    // --- Tournament signal (P3.8), absence side: Talrand has ZERO top-16
    // lists in the corpus — no topdeck-top16 evidence may appear, ever.
    check(
      "commander with no aggregated lists → NO topdeck-top16 evidence (honest absence)",
      recs.every((r) => r.evidence.every((e) => e.source !== "topdeck-top16")),
    );

    // --- Presence side: a Kinnan deck (1,474 lists in the 180-day corpus)
    // must surface tournament evidence with the disclosed scope in the words.
    const kinnan = await findCard("kinnan bonder prodigy");
    const kCreated = await api("POST", "/api/decks", {
      body: { game: "mtg", format: "commander", name: "Recommend smoke deck (tournament)" },
    });
    const kJson = kCreated.json as { deck: { id: string }; claimToken?: string };
    const kDeckId = kJson?.deck?.id;
    const kToken = kJson?.claimToken;
    check(
      "tournament fixture deck created",
      kCreated.status === 201 && !!kDeckId && !!kToken,
      kCreated.status,
    );
    if (kDeckId && kToken) {
      try {
        const kPut = await api("PUT", `/api/decks/${kDeckId}/cards`, {
          token: kToken,
          body: {
            cards: [
              { cardId: kinnan.id, zone: "commander", qty: 1, tags: [] },
              { cardId: monolith.id, zone: "main", qty: 1, tags: [] },
            ],
          },
        });
        check("Kinnan set as commander (+ a main-deck card)", kPut.status === 200, kPut.json);

        const kRes = await api("GET", `/api/decks/${kDeckId}/recommendations`);
        const kRecs = (kRes.json as { recommendations?: Rec[] })?.recommendations ?? [];
        check("Kinnan deck returns recommendations", kRes.status === 200 && kRecs.length > 0);
        const tEvidence = kRecs
          .flatMap((r) => r.evidence)
          .filter((e) => e.source === "topdeck-top16");
        check(
          "topdeck-top16 evidence present for a commander with aggregated lists",
          tEvidence.length > 0,
        );
        check(
          "tournament why names the scope and the commander",
          tEvidence.every(
            (e) => /top-16 lists with Kinnan, Bonder Prodigy/.test(e.why) && /\d+%/.test(e.why),
          ),
          tEvidence[0]?.why,
        );
        check(
          "tournament howOften carries the raw numbers, the event floor, and the source",
          tEvidence.every(
            (e) =>
              e.howOften !== null &&
              /\d[\d,]* of \d[\d,]* top-16 lists at competitive 16\+ player events on Topdeck\.gg/.test(
                e.howOften,
              ),
          ),
          tEvidence[0]?.howOften,
        );
        check(
          "tournament evidence carries a machine confidence",
          tEvidence.every((e) => CONFIDENCES.has(e.confidence)),
        );

        // --- P3.11: the radar's tournaments block on a measured set ---------
        const kRadar = await api("GET", `/api/decks/${kDeckId}/combos`);
        const kT = (kRadar.json as RadarBody).tournaments;
        check(
          "Kinnan radar → measured context naming the commander, real denominator",
          kRadar.status === 200 &&
            kT !== undefined &&
            kT.context !== null &&
            kT.context.lists > 0 &&
            kT.context.commanderNames.includes("Kinnan, Bonder Prodigy"),
          kT?.context,
        );
        const mono = kT?.byCard[monolith.id];
        check(
          "byCard measures the main-deck card (lists ≥ 0, top4 ≤ lists), never the commander",
          mono !== undefined &&
            mono.lists >= 0 &&
            mono.top4 <= mono.lists &&
            kT?.byCard[kinnan.id] === undefined,
          kT?.byCard,
        );
      } finally {
        const kDel = await api("DELETE", `/api/decks/${kDeckId}`, { token: kToken });
        check(
          "cleanup: tournament fixture deck deleted",
          kDel.status === 200 || kDel.status === 204,
        );
      }
    }
  } finally {
    const del = await api("DELETE", `/api/decks/${deckId}`, { token });
    check("cleanup: deck deleted", del.status === 200 || del.status === 204);
  }

  console.log(failures === 0 ? "\nrecommend smoke: all green" : `\n${failures} FAILURE(S)`);
  if (failures > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
