/**
 * Y6b — Magic's words for goals in Autofill and the Combo Radar (WAVE4 D7):
 *
 * 1. `shellNotes`: one line per rule with its count, exact text, every line
 *    naming its source.
 * 2. `comboBadge`: one combo on its own, read exactly as the list's read
 *    reads it — pinned against `assessBracket` over a finished list holding
 *    the combo (its factor's level, its question's level) — in plain words.
 * 3. D0's copy guard over both: no "approve", no Spellbook tag names, no
 *    notation.
 * 4. `reachNotes` (AUTOFILL-REACH, the owner's call of 2026-11-17): what
 *    Autofill brought in to show the target and what it is still short,
 *    exact text, counts and never card names, every line naming its source.
 */
import { describe, expect, it } from "vitest";

import type { BracketFreshness, CompleteCombo } from "../types";
import { assessBracket, mtgComboBadge, mtgReachNotes, mtgShellNotes } from "./brackets";
import { card, cardMap, commanderDeck, entry, fillers, type MtgCard } from "./test-fixtures";

const FRESH: BracketFreshness = {
  readAt: "2026-10-10T12:00:00.000Z",
  feeds: {
    gameChangers: { state: "ok", asOf: "2026-10-10T04:54:15.655Z" },
    landDenial: { state: "ok", asOf: "2026-10-10T04:54:15.655Z" },
    extraTurns: { state: "ok", asOf: "2026-10-10T04:54:15.655Z" },
    combos: { state: "ok", asOf: "2026-10-10T04:55:53.189Z" },
  },
};

describe("mtgShellNotes — what the target kept out, one line per rule", () => {
  it("each rule's line, exact, at the targets it can fire", () => {
    expect(mtgShellNotes({ "game-changers": 4 }, 2)).toEqual([
      "Skipped 4 Game Changers. Your Bracket 2 target allows none (Wizards' list)",
    ]);
    expect(mtgShellNotes({ "game-changers": 1 }, 1)).toEqual([
      "Skipped 1 Game Changer. Your Bracket 1 target allows none (Wizards' list)",
    ]);
    expect(mtgShellNotes({ "game-changers": 2 }, 3)).toEqual([
      "Skipped 2 Game Changers. Your Bracket 3 target allows up to three (Wizards' list)",
    ]);
    expect(mtgShellNotes({ "land-denial": 1 }, 3)).toEqual([
      "Skipped 1 land-denial card. Wizards expects no mass land denial at Brackets 1 to 4 (Scryfall Tagger)",
    ]);
    expect(mtgShellNotes({ "extra-turns": 2 }, 1)).toEqual([
      "Skipped 2 more extra-turn cards. Brackets 1 to 3 expect at most one planned extra turn (Scryfall Tagger)",
    ]);
    expect(mtgShellNotes({ "extra-turns": 1 }, 2)).toEqual([
      "Skipped 1 more extra-turn card. Brackets 1 to 3 expect at most one planned extra turn (Scryfall Tagger)",
    ]);
    expect(mtgShellNotes({ combo: 3 }, 2)).toEqual([
      "Skipped 3 cards that would complete a combo above your Bracket 2 target (Commander Spellbook)",
    ]);
  });

  it("the read's order whatever the keys' order; a rule without a count says nothing", () => {
    expect(
      mtgShellNotes({ combo: 1, "extra-turns": 1, "land-denial": 2, "game-changers": 3 }, 2),
    ).toEqual([
      "Skipped 3 Game Changers. Your Bracket 2 target allows none (Wizards' list)",
      "Skipped 2 land-denial cards. Wizards expects no mass land denial at Brackets 1 to 4 (Scryfall Tagger)",
      "Skipped 1 more extra-turn card. Brackets 1 to 3 expect at most one planned extra turn (Scryfall Tagger)",
      "Skipped 1 card that would complete a combo above your Bracket 2 target (Commander Spellbook)",
    ]);
    expect(mtgShellNotes({}, 2)).toEqual([]);
    expect(mtgShellNotes({ "game-changers": 0 }, 2)).toEqual([]);
  });
});

describe("mtgReachNotes — what building up to the target brought in, and what it is still short", () => {
  it("what came in, at the targets a count of Game Changers shows", () => {
    expect(mtgReachNotes({ added: 1, short: 0 }, 4)).toEqual([
      "Added 1 Game Changer toward your Bracket 4 target (Wizards' list)",
    ]);
    expect(mtgReachNotes({ added: 2, short: 0 }, 4)).toEqual([
      "Added 2 Game Changers toward your Bracket 4 target (Wizards' list)",
    ]);
    expect(mtgReachNotes({ added: 1, short: 0 }, 3)).toEqual([
      "Added 1 Game Changer toward your Bracket 3 target (Wizards' list)",
    ]);
  });

  it("a target of 5 can be reached with Game Changers", () => {
    expect(mtgReachNotes({ added: 2, short: 0 }, 5)).toEqual([
      "Added 2 Game Changers toward your Bracket 5 target (Wizards' list)",
    ]);
    expect(mtgReachNotes({ added: 0, short: 1 }, 5)).toEqual([
      "Still 1 Game Changer short of Bracket 5. Autofill had no more to bring in (Wizards' list)",
    ]);
  });

  it("still short: how many, and the budget when one narrowed the candidates", () => {
    expect(mtgReachNotes({ added: 0, short: 4 }, 4)).toEqual([
      "Still 4 Game Changers short of Bracket 4. Autofill had no more to bring in (Wizards' list)",
    ]);
    expect(mtgReachNotes({ added: 0, short: 1, budgetUsd: 1 }, 3)).toEqual([
      "Still 1 Game Changer short of Bracket 3. Autofill had no more to bring in under the $1-a-card budget (Wizards' list)",
    ]);
    // Both: what came in first, then what is still missing.
    expect(mtgReachNotes({ added: 2, short: 2, budgetUsd: 5 }, 4)).toEqual([
      "Added 2 Game Changers toward your Bracket 4 target (Wizards' list)",
      "Still 2 Game Changers short of Bracket 4. Autofill had no more to bring in under the $5-a-card budget (Wizards' list)",
    ]);
  });

  it("nothing brought in and nothing short says nothing", () => {
    expect(mtgReachNotes({ added: 0, short: 0 }, 4)).toEqual([]);
  });

  it("from the player's collection (AUTOFILL-OWNED): where the Game Changers came from, and where Autofill found no more", () => {
    // A target of 4 with no Game Changers in the collection.
    expect(mtgReachNotes({ added: 0, short: 4, fromCollection: true }, 4)).toEqual([
      "Still 4 Game Changers short of Bracket 4. Autofill had no more to bring in from your collection (Wizards' list)",
    ]);
    expect(mtgReachNotes({ added: 1, short: 0, fromCollection: true }, 3)).toEqual([
      "Added 1 Game Changer from your collection toward your Bracket 3 target (Wizards' list)",
    ]);
    expect(mtgReachNotes({ added: 2, short: 2, fromCollection: true }, 4)).toEqual([
      "Added 2 Game Changers from your collection toward your Bracket 4 target (Wizards' list)",
      "Still 2 Game Changers short of Bracket 4. Autofill had no more to bring in from your collection (Wizards' list)",
    ]);
    // A target of 5 is still never claimed.
    expect(mtgReachNotes({ added: 3, short: 1, fromCollection: true }, 5)).toEqual([
      "Added 3 Game Changers from your collection toward your Bracket 5 target (Wizards' list)",
      "Still 1 Game Changer short of Bracket 5. Autofill had no more to bring in from your collection (Wizards' list)",
    ]);
    // No per-card budget applies to an owned card: one handed in beside the flag is not named.
    expect(mtgReachNotes({ added: 0, short: 1, budgetUsd: 5, fromCollection: true }, 3)).toEqual([
      "Still 1 Game Changer short of Bracket 3. Autofill had no more to bring in from your collection (Wizards' list)",
    ]);
    // The flag off is the wording above, whether it is false or absent.
    expect(mtgReachNotes({ added: 1, short: 1, budgetUsd: 5, fromCollection: false }, 3)).toEqual(
      mtgReachNotes({ added: 1, short: 1, budgetUsd: 5 }, 3),
    );
  });

  it("under a deck total (AUTOFILL-TOTAL): the short line names the total, beside a per-card budget when both narrowed the list", () => {
    // The total wins over the target: what is short is what did not fit under it.
    expect(mtgReachNotes({ added: 0, short: 3, totalUsd: 100 }, 4)).toEqual([
      "Still 3 Game Changers short of Bracket 4. Autofill had no more to bring in under your $100 deck total (Wizards' list)",
    ]);
    expect(mtgReachNotes({ added: 0, short: 1, totalUsd: 50 }, 3)).toEqual([
      "Still 1 Game Changer short of Bracket 3. Autofill had no more to bring in under your $50 deck total (Wizards' list)",
    ]);
    expect(mtgReachNotes({ added: 0, short: 2, budgetUsd: 1, totalUsd: 1500 }, 4)).toEqual([
      "Still 2 Game Changers short of Bracket 4. Autofill had no more to bring in under the $1-a-card budget and your $1,500 deck total (Wizards' list)",
    ]);
    // What came in reads as it always has: the count is the planner's, taken after the fit.
    expect(mtgReachNotes({ added: 2, short: 1, totalUsd: 150 }, 5)).toEqual([
      "Added 2 Game Changers toward your Bracket 5 target (Wizards' list)",
      "Still 1 Game Changer short of Bracket 5. Autofill had no more to bring in under your $150 deck total (Wizards' list)",
    ]);
    expect(mtgReachNotes({ added: 1, short: 0, totalUsd: 150 }, 3)).toEqual(
      mtgReachNotes({ added: 1, short: 0 }, 3),
    );
    // No total is the wording above, to the letter.
    expect(mtgReachNotes({ added: 0, short: 1, budgetUsd: 5, totalUsd: undefined }, 3)).toEqual(
      mtgReachNotes({ added: 0, short: 1, budgetUsd: 5 }, 3),
    );
    // A list built from the collection takes no total (the owner's decision 5): the collection is what is named.
    expect(mtgReachNotes({ added: 0, short: 1, fromCollection: true, totalUsd: 100 }, 3)).toEqual(
      mtgReachNotes({ added: 0, short: 1, fromCollection: true }, 3),
    );
    // U9's marks and the source, as every reach note.
    const lines = [3, 4, 5].flatMap((t) =>
      mtgReachNotes({ added: 1, short: 2, budgetUsd: 5, totalUsd: 250 }, t),
    );
    expect(lines).toHaveLength(6);
    expect(lines.filter((s) => /[—–·]/.test(s))).toEqual([]);
    expect(lines.filter((s) => !s.endsWith("(Wizards' list)"))).toEqual([]);
    expect(lines.filter((s) => /approv|\d\+|est\./i.test(s))).toEqual([]);
  });
});

const commander = card({ name: "Test Commander", isLeaderCandidate: true });
const [a, b, c] = ["Piece A", "Piece B", "Piece C"].map((name) => card({ name }));

function combo(
  key: string,
  pieces: MtgCard[],
  over: Partial<Omit<CompleteCombo, "key" | "cardPieces">> = {},
): CompleteCombo {
  return {
    key,
    cardPieces: pieces.map((p) => p.id).sort(),
    templates: [],
    tag: "E",
    relevant: true,
    results: ["Win the game"],
    popularity: 1000,
    ...over,
  };
}

/** The engine's read of a finished list holding the combo's pieces: its level and its question's. */
function engineRead(k: CompleteCombo) {
  const pieces = [a, b, c].filter((p) => k.cardPieces.includes(p.id));
  const fill = fillers(99 - pieces.length);
  const read = assessBracket({
    deck: commanderDeck(
      [commander],
      [...pieces, ...fill].map((p) => entry(p)),
    ),
    cards: cardMap([commander, ...pieces, ...fill]),
    combos: [k],
    freshness: FRESH,
  });
  const factor = read.factors.find((f) => f.combo === k.key && f.atLeast !== null);
  const question = read.review.find((q) => q.combo === k.key);
  return { level: factor?.atLeast ?? 1, callLevel: question?.raisesTo ?? null };
}

const COMMANDER = new Set([commander.id]);
const CASES: { name: string; combo: CompleteCombo; words: string | null }[] = [
  {
    name: "R — at least 4",
    combo: combo("r", [a, b, c], { tag: "R", relevant: false }),
    words: "This combo alone makes a deck at least Bracket 4",
  },
  {
    name: "a relevant two-card combo tagged E needs a plan",
    combo: combo("two", [a, b]),
    words: "A two-card combo could make a deck Bracket 4, your call",
  },
  {
    name: "S — 3, and 4 is your call",
    combo: combo("s", [a, b, c], { tag: "S", relevant: false }),
    words: "This combo alone makes a deck Bracket 3 or 4, your call",
  },
  {
    name: "O — 2, and 3 is your call",
    combo: combo("o", [a, b, c], { tag: "O", relevant: false }),
    words: "This combo alone makes a deck Bracket 2 or 3, your call",
  },
  {
    name: "C — at least 2",
    combo: combo("c", [a, b, c], { tag: "C", relevant: false }),
    words: "This combo alone makes a deck at least Bracket 2",
  },
  {
    name: "infinite turns — 4 when planned",
    combo: combo("t", [a, b, c], { relevant: false, results: ["Infinite turns"] }),
    words: "This combo could make a deck Bracket 4, your call",
  },
  {
    name: "a template combo — only a call",
    combo: combo("tpl", [a, b], { tag: "P", templates: ["A creature with power 5+"] }),
    words: "This combo could make a deck Bracket 3, your call",
  },
  {
    name: "E, not relevant — nothing to say",
    combo: combo("e", [a, b, c], { relevant: false }),
    words: null,
  },
  {
    name: "a rating that wasn't ingested — couldn't check, never a low badge",
    combo: combo("null", [a, b, c], { tag: null, relevant: null }),
    words: "Couldn't check how this combo is rated",
  },
];

describe("mtgComboBadge · one combo on its own, as the list's read reads it", () => {
  it.each(CASES)("$name", ({ combo: k, words }) => {
    const badge = mtgComboBadge(k, new Set());
    expect(badge?.words ?? null).toBe(words);
    if (badge) {
      expect(badge.source).toBe("Commander Spellbook");
      // The engine agrees: the same level, the same question.
      const read = engineRead(k);
      expect(badge.level).toBe(read.level);
      expect(badge.callLevel).toBe(read.callLevel);
    }
  });

  it("a three-piece combo with your commander may be faster", () => {
    const k = combo("cmd", [commander, a, b]);
    expect(mtgComboBadge(k, COMMANDER)).toEqual({
      level: 1,
      callLevel: 4,
      words: "This combo could make a deck Bracket 4, your call",
      source: "Commander Spellbook",
    });
    // Without knowing the commander it's a three-card combo rated E: nothing.
    expect(mtgComboBadge(k, new Set())).toBeNull();
  });

  it("an answered question counts as answered: no drops the call, yes makes it firm", () => {
    const k = combo("s", [a, b, c], { tag: "S", relevant: false });
    const answers = (answer: "yes" | "no" | "unsure") => ({
      rulesetVersion: 1,
      calls: { "combo:s": answer },
    });
    expect(mtgComboBadge(k, new Set(), answers("no"))?.words).toBe(
      "This combo alone makes a deck at least Bracket 3",
    );
    expect(mtgComboBadge(k, new Set(), answers("yes"))?.words).toBe(
      "This combo alone makes a deck at least Bracket 4",
    );
    expect(mtgComboBadge(k, new Set(), answers("unsure"))?.words).toBe(
      "This combo alone makes a deck Bracket 3 or 4, your call",
    );
    const tpl = combo("tpl", [a, b], { tag: "P", templates: ["A creature with power 5+"] });
    expect(mtgComboBadge(tpl, new Set(), { rulesetVersion: 1, calls: { "combo:tpl": "no" } })).toBe(
      null,
    );
  });
});

describe("D0's copy guard over the notes and the badges", () => {
  const every = [
    ...[1, 2, 3].flatMap((t) =>
      mtgShellNotes({ "game-changers": 2, "land-denial": 1, "extra-turns": 1, combo: 2 }, t),
    ),
    ...[1, 2, 3].flatMap((t) => mtgShellNotes({ "game-changers": 1, combo: 1 }, t)),
    ...[3, 4, 5].flatMap((t) => mtgReachNotes({ added: 2, short: 1, budgetUsd: 5 }, t)),
    ...[3, 4, 5].flatMap((t) => mtgReachNotes({ added: 1, short: 2 }, t)),
    // AUTOFILL-OWNED: the same lines for a list built from the collection.
    ...[3, 4, 5].flatMap((t) => mtgReachNotes({ added: 2, short: 1, fromCollection: true }, t)),
    ...CASES.flatMap((k) => mtgComboBadge(k.combo, new Set())?.words ?? []),
    mtgComboBadge(combo("cmd", [commander, a, b]), COMMANDER)!.words,
  ];

  it("reads every string", () => {
    expect(every.length).toBeGreaterThan(20);
  });

  it("no 'approve', no Spellbook tag names, no notation", () => {
    expect(every.filter((s) => /approv/i.test(s))).toEqual([]);
    expect(
      every.filter((s) => /ruthless|spicy|powerful|oddball|precon appropriate|casual/i.test(s)),
    ).toEqual([]);
    expect(every.filter((s) => /\d\+|est\./i.test(s))).toEqual([]);
  });

  it("U9's marks hold in the reach notes: no dash aside, no middle dot, and every line names its source", () => {
    const reach = every.filter((s) => /^(Added|Still) /.test(s));
    // Twelve without the collection, six with it.
    expect(reach).toHaveLength(18);
    expect(reach.filter((s) => s.includes("from your collection"))).toHaveLength(6);
    expect(reach.filter((s) => /[—–·]/.test(s))).toEqual([]);
    expect(reach.filter((s) => !s.endsWith("(Wizards' list)"))).toEqual([]);
  });
});
