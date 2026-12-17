import { describe, expect, it } from "vitest";

import { fewestCover } from "@/lib/brackets/target-fit";
import { goalsSchema } from "@/lib/decks/goals";

import type { BracketInput } from "../types";
import type { MtgAttrs } from "./attrs";
import { BRACKET_RULESET } from "./bracket-ruleset";
import {
  assessBracket,
  mtgBracketFixes,
  mtgBracketImpact,
  mtgBracketToward,
  mtgBrackets,
  mtgShellNotes,
} from "./brackets";
import { gameChangerCategory, REVIEWED_GAME_CHANGERS } from "./game-changers";
import { gameChangerDigest, mapIdentity } from "./scryfall-map";
import {
  atraxa,
  card,
  cardMap,
  commanderDeck,
  entry,
  fillers,
  type MtgCard,
} from "./test-fixtures";
import { isEligibleCommander, validateMtg } from "./validate";

const solRing = "6ad8011d-3471-4369-9d68-b264cc027487";
const griselbrand = "f759d112-76db-4091-a22b-b9f19ab6fa5f";
const sylvan = "52b88034-bf0f-4d29-b776-40ce421f1107";
const fast = [
  ["Ancient Tomb", "23467047-6dba-4498-b783-1ebc4f74b8c2"],
  ["Chrome Mox", "ec3d4466-547c-4e02-b1b5-a156ec4637e9"],
  ["Gaea's Cradle", "7c427c3d-ecd8-45ef-bebd-8f10f4a311db"],
  ["Gemstone Caverns", "c0adbddc-b070-4c5f-afe0-0474c72a9251"],
  ["Grim Monolith", "229d6627-1292-4ae1-8849-b0f956fa6540"],
  ["Lion's Eye Diamond", "ee6099b0-fb1f-42f1-b862-7708c6e36d05"],
  ["Mana Vault", "736892cb-a34b-4bb9-b56c-e26e3db207a2"],
  ["Mishra's Workshop", "ba284fe6-bb29-455c-8321-9714a0cdc05e"],
  ["Mox Amber", "7a43bd27-fdd8-41f0-9bc4-92568f3408f1"],
  ["Mox Diamond", "f3c5978a-70fa-431f-933b-b954bd0db0ea"],
  ["Mox Opal", "de2440de-e948-4811-903c-0bbe376ff64d"],
  ["Serra's Sanctum", "34187c71-6033-4058-aadc-2bc266f762be"],
].map(([name, externalKey]) =>
  card({
    name,
    externalKey,
    attrs: { type_line: "Artifact", oracle_text: "", game_changer: true },
  }),
);
const others = [...REVIEWED_GAME_CHANGERS]
  .filter(([, c]) => c !== "fastmana")
  .slice(0, 7)
  .map(([externalKey], i) =>
    card({
      name: `Other ${i}`,
      externalKey,
      attrs: { type_line: "Enchantment", oracle_text: "", game_changer: true },
    }),
  );

const asOf = "2026-12-16T22:06:39.315Z";
function input(specials: MtgCard[], targetLevel = 3, leader = atraxa): BracketInput<MtgAttrs> {
  const main = [...specials, ...fillers(99 - specials.length)];
  return {
    deck: commanderDeck(
      [leader],
      main.map((c) => entry(c)),
    ),
    cards: cardMap([leader, ...main]),
    combos: [],
    targetLevel,
    freshness: {
      readAt: asOf,
      feeds: Object.fromEntries(
        ["gameChangers", "extraTurns", "landDenial", "combos"].map((k) => [
          k,
          { state: "ok", asOf },
        ]),
      ),
    },
  };
}

describe("Commander, December 14, 2026", () => {
  it("pins all five categories and the membership measured independently at ingest", () => {
    expect(REVIEWED_GAME_CHANGERS.size).toBe(59);
    expect(gameChangerDigest(REVIEWED_GAME_CHANGERS.keys())).toBe(BRACKET_RULESET.gameChangers.md5);
    const counts: Record<string, number> = {};
    for (const category of REVIEWED_GAME_CHANGERS.values())
      counts[category] = (counts[category] ?? 0) + 1;
    expect(counts).toEqual({ disruption: 17, tutor: 15, advantage: 11, fastmana: 12, combo: 4 });
    for (const c of fast)
      expect(gameChangerCategory(c.externalKey), c.name).toBe("Permanent Fast Mana");
    for (const id of [
      "9a1412db-45ad-46ea-8f12-a85d203113d8",
      "299fc083-0834-4064-8344-f895aff68867",
      "1a85ba2b-ae10-4917-954a-7709b75a9740",
    ])
      expect(gameChangerCategory(id)).toBe("Tutors");
    for (const id of [griselbrand, sylvan, "74d3277a-38e5-4732-afed-084a56148f20"])
      expect(gameChangerCategory(id)).toBe("Resource Advantage");
    expect(gameChangerCategory("09ef446c-a13d-49d9-a94c-cd5f5a2d440b")).toBe("Combo Pieces");
    // Sol Ring and the four cards removed in December.
    for (const id of [
      solRing,
      "447de961-106c-4189-83ce-ca63d487e1cd",
      "e9e25800-9ee7-40c9-b22d-611c7281c125",
      "311a449d-dc74-46e6-9a47-6a597931f736",
      "505cb78d-b292-4d16-b3f2-110164b4cc93",
    ])
      expect(gameChangerCategory(id)).toBeUndefined();
  });
  it("maps the two unbans and respects commander eligibility and the current ban records", () => {
    function mapped(name: string, oracle_id: string, type_line: string, game_changer: boolean) {
      const row = mapIdentity(
        {
          name,
          id: oracle_id,
          oracle_id,
          lang: "en",
          set: "test",
          collector_number: "1",
          layout: "normal",
          type_line,
          game_changer,
          legalities: { commander: "legal" },
        },
        "2026-12-16",
      );
      return card({
        name,
        externalKey: row.external_key,
        attrs: JSON.parse(row.attrs),
        isLeaderCandidate: row.is_leader_candidate,
      });
    }
    const demon = mapped("Griselbrand", griselbrand, "Legendary Creature — Demon", true);
    const primordial = mapped("Sylvan Primordial", sylvan, "Creature — Avatar", true);
    const lutri = mapped(
      "Lutri, the Spellchaser",
      "158a6225-a246-4fd6-aa57-0df8067b4383",
      "Legendary Creature — Elemental Otter",
      false,
    );
    expect(isEligibleCommander(demon)).toBe(true);
    expect(isEligibleCommander(primordial)).toBe(false);
    expect(isEligibleCommander(lutri)).toBe(true);
    for (const spec of [input([], 3, demon), input([primordial])]) {
      expect(validateMtg(spec.deck, spec.cards)).toEqual([]);
      expect(assessBracket(spec)).toMatchObject({ minimum: 3, status: "read", blockedBy: [] });
    }
    expect(assessBracket(input([], 2, lutri))).toMatchObject({ minimum: 1, status: "read" });
    // A new or historical ban must win even if the card was on this month's list.
    for (const c of [
      demon,
      primordial,
      card({ name: "Mana Crypt" }),
      card({ name: "Jeweled Lotus" }),
    ]) {
      const spec = input([{ ...c, legality: [{ status: "banned" }] }], 5);
      expect(assessBracket(spec)).toMatchObject({ status: "blocked", blockedBy: [c.id] });
      expect(validateMtg(spec.deck, spec.cards)).toContainEqual(
        expect.objectContaining({ code: "BANNED" }),
      );
    }
  });
  it.each([
    [0, 0, 1],
    [1, 0, 3],
    [3, 0, 3],
    [0, 1, 4],
    [0, 3, 4],
    [3, 3, 4],
    [6, 0, 4],
    [0, 4, 5],
    [4, 3, 5],
    [7, 0, 5],
  ])("counts %i other Game Changers and %i Permanent Fast Mana at %i", (n, m, minimum) => {
    const spec = input([...others.slice(0, n), ...fast.slice(0, m)], minimum);
    const read = assessBracket(spec);
    expect(read).toMatchObject({ status: "read", minimum, conflicts: [] });
    expect(read.factors.find((f) => f.id === "game-changers")?.cards.length ?? 0).toBe(n + m);
    expect(read.factors.find((f) => f.id === "permanent-fast-mana")?.cards.length ?? 0).toBe(m);
  });
  it("uses Oracle IDs, ignores the maybeboard and tokens, and honors a newer membership flag", () => {
    const sol = card({ name: "Sol Ring", externalKey: solRing });
    const copy = { ...fast[0], name: "Alternate printing" };
    const spec = input([
      sol,
      { ...fast[1], attrs: { ...fast[1].attrs, game_changer: undefined } },
      copy,
    ]);
    spec.deck.zones.maybeboard = [entry(copy, 5), entry(others[0])];
    spec.deck.zones.tokens = [entry(fast[2])];
    const read = assessBracket(spec);
    expect(read).toMatchObject({ status: "read", minimum: 4, conflicts: ["permanent-fast-mana"] });
    expect(mtgBrackets.table(read).find((r) => r.id === "permanent-fast-mana")?.items).toEqual([
      [copy.id],
    ]);
    expect(mtgBracketFixes(read, spec)).toEqual([
      { factor: "permanent-fast-mana", remove: 1, from: [copy.id] },
    ]);
    expect(mtgBracketToward(read, spec, 5)?.more).toBe(6);
  });
  it("repairs both caps with one swap when the seventh card is also the fourth fast mana card", () => {
    const cards = [...others.slice(0, 3), ...fast.slice(0, 4)];
    const spec = input(cards, 4);
    const fixes = mtgBracketFixes(assessBracket(spec), spec);
    expect(fixes.map((f) => [f.factor, f.remove])).toEqual([
      ["game-changers", 1],
      ["permanent-fast-mana", 1],
    ]);
    const cover = fewestCover({
      demands: fixes.map((f) => ({ need: f.remove, cards: f.from })),
      order: cards.map((c) => c.id),
    });
    expect(cover.cards).toEqual([fast[0].id]);
    expect(
      assessBracket(
        input(
          cards.filter((c) => !cover.cards.includes(c.id)),
          4,
        ),
      ).conflicts,
    ).toEqual([]);
  });
  it("applies the same ceilings to recommendations, upgrade choices and autofill", () => {
    const impact = (held: MtgCard[], c: MtgCard, t: number) => {
      const spec = input(held, t);
      return mtgBracketImpact({ ...spec, read: assessBracket(spec), card: c, completes: [] }).map(
        (x) => x.rule,
      );
    };
    expect(impact([], fast[0], 3)).toEqual(["permanent-fast-mana"]);
    expect(impact(fast.slice(0, 2), fast[2], 4)).toEqual([]);
    expect(impact(fast.slice(0, 3), fast[3], 4)).toEqual(["permanent-fast-mana"]);
    expect(impact(others.slice(0, 6), others[6], 4)).toEqual(["game-changers"]);
    expect(impact(fast.slice(0, 6), fast[6], 5)).toEqual([]);
    const spec = input([]);
    expect(mtgBracketToward(assessBracket(spec), spec, 3)?.counts(fast[0])).toBe(false);
    expect(mtgShellNotes({ "permanent-fast-mana": 1 }, 4)[0]).toContain(
      "up to three among its Game Changers",
    );
  });
  it("keeps saved goals readable but never treats old timing or chaining answers as plan confirmations", () => {
    const warp = card({
      name: "Time Warp",
      externalKey: "002",
      attrs: { type_line: "Sorcery", oracle_text: "", extra_turn: true },
    });
    const spec = input([warp, others[0]]);
    spec.combos = [
      {
        key: "12-34",
        cardPieces: [warp.id, others[0].id],
        templates: [],
        relevant: true,
        tag: "S",
        popularity: 100,
        results: ["Win the game"],
      },
    ];
    const goals = {
      v: 1,
      targetLevel: 3,
      answers: {
        rulesetVersion: 1,
        play: { theme: "yes" },
        calls: { "combo:12-34": "no", "extra-turns:002": "no" },
      },
    } as const;
    expect(goalsSchema(mtgBrackets).parse(goals)).toEqual(goals);
    const read = assessBracket({ ...spec, answers: goals.answers });
    expect(read).toMatchObject({
      answersStale: true,
      status: "review",
      review: [
        { id: "extra-turns:plan-002", answer: null },
        { id: "combo:plan-12-34", answer: null },
      ],
    });
    const answers = {
      rulesetVersion: 2,
      calls: { "extra-turns:plan-002": "yes", "combo:plan-12-34": "no" },
    } as const;
    expect(goalsSchema(mtgBrackets).safeParse({ ...goals, answers }).success).toBe(true);
    expect(assessBracket({ ...spec, answers })).toMatchObject({
      answersStale: false,
      minimum: 3,
      suggested: 4,
      conflicts: ["extra-turns"],
    });
  });
});
