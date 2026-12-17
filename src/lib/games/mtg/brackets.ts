/*
 * Parts of this file are ported from Commander Spellbook's deck bracket
 * estimate (SpaceCowMedia/commander-spellbook-backend,
 * backend/spellbook/models/variant.py, estimate_bracket and its patterns, read
 * at commit 190735d9abe0), under this license:
 *
 * MIT License
 *
 * Copyright (c) 2023 Commander-Spellbook
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

/**
 * Magic's bracket read (Y3b, WAVE4 D4) — pure, attributed, versioned. The
 * same code runs in the editor (Y4a) and on the server (Y5, the calibration).
 *
 * What it reads, from named sources only: Game Changers (Wizards' list via
 * Scryfall's `game_changer`), mass land denial and extra turns (Scryfall
 * Tagger, reviewed in data/mtg/tagger-overrides.json), and the list's
 * complete combos (Commander Spellbook: each combo's tag, "relevant" mark
 * and results). What it says: the lowest bracket the cards prove, the
 * questions only the player can answer, and what it couldn't check — never
 * one authoritative number. The highest rule wins.
 *
 * A list shows possible interactions, not intent. Ask about planned
 * two-card combos and multiple turns, including a repeated single card.
 * Commander Spellbook tags still guide other interactions. A required
 * template is always a question. A tag is never a legality ruling.
 *
 * Never lower: a source that is missing, stale or switched off adds a
 * "Couldn't check" line and makes the read `unavailable` — its minimum is
 * then only a floor — while whatever its data still shows keeps counting.
 * Only reviewed Game Changers count toward the Permanent Fast Mana cap.
 * A banned or not-legal card blocks the read at every level.
 */
import type {
  BracketAnswers,
  BracketComboBadge,
  BracketConflict,
  BracketFactor,
  BracketFix,
  BracketFreshness,
  BracketGuideMeta,
  BracketImpactInput,
  BracketInput,
  BracketQuestion,
  BracketRead,
  BracketsMeta,
  BracketToward,
  CardData,
  CompleteCombo,
  FeedFreshness,
  FormatDef,
  IngestRunFacts,
} from "../types";
import type { MtgAttrs } from "./attrs";
import { MTG_BRACKET_GUIDE } from "./bracket-guide";
import {
  MTG_BRACKET_LINKS,
  MTG_TABLE_NOTE,
  MTG_UNFLAGGED,
  mtgBracketBands,
  mtgBracketLine,
  mtgBracketTable,
} from "./bracket-line";
import { BRACKET_RULESET, type BracketLevel } from "./bracket-ruleset";
import { REVIEWED_GAME_CHANGERS } from "./game-changers";
import { mtgFormat } from "./formats";
import { watchGameChangers } from "./ruleset-watch";
import { bracketTagOf, type SpellbookBracketTag } from "./spellbook-tags";
import { mtgBracketSpeed } from "./speed";
import { legalityIssue } from "./validate";

type MtgCard = CardData<MtgAttrs>;

// --- Spellbook's result patterns, ported verbatim (variant.py ≈24–30) ----------
// Python's re.IGNORECASE is the i flag; re.search is test(). Our `results`
// keep S/H/C features only, which is every name these match (measured on the
// 2026-10-01 bulk: 0 utility-only matches).

const INFINITE_TURNS_REGEX = String.raw`(?:near-)?infinite (?:extra )?turns?`;
export const MASS_LAND_DENIAL_PATTERN = /mass land (?:destruction|denial|removal)/i;
export const EXTRA_TURN_PATTERN = new RegExp(INFINITE_TURNS_REGEX, "i");
export const EXTRA_TURN_FOR_OPPONENT_PATTERN = new RegExp(
  INFINITE_TURNS_REGEX + String.raw` for .* opponent`,
  "i",
);
export const CONTROL_ALL_OPPONENTS_PATTERN = /you control (?:your|(up to )?three) opponents/i;

/** Spellbook's tag → bracket (variant.py's `bracket` field): R 4, S 3, P 3, O 2, C 2, E 1. */
const TAG_LEVEL: Record<SpellbookBracketTag, number> = { R: 4, S: 3, P: 3, O: 2, C: 2, E: 1 };
/** The tags D4 reads as a range — the top of it is the player's call. */
const TAG_UP_TO: Partial<Record<SpellbookBracketTag, number>> = { S: 4, O: 3 };
/** The tags a known commander can raise (the others already count the combo as two-card, or top). */
const COMMANDER_CAN_RAISE: ReadonlySet<SpellbookBracketTag> = new Set(["E", "O", "S"]);

// --- The ruleset, read as levels ------------------------------------------------

const LEVELS: readonly BracketLevel[] = BRACKET_RULESET.levels;
const TOP_LEVEL = LEVELS[LEVELS.length - 1].level;

function lowestLevel(allows: (l: BracketLevel) => boolean): number {
  return (LEVELS.find(allows) ?? LEVELS[LEVELS.length - 1]).level;
}
const levelOf = (n: number): BracketLevel => LEVELS.find((l) => l.level === n)!;

/** The lowest bracket allowing `n` Game Changers. */
function gameChangerLevel(n: number): number {
  return lowestLevel((l) => l.gameChangers === null || l.gameChangers >= n);
}
function fastManaLevel(n: number): number {
  return lowestLevel((l) => l.permanentFastMana === null || l.permanentFastMana >= n);
}
function isPermanentFastMana(card: MtgCard): boolean {
  return (
    card.attrs.game_changer === true && REVIEWED_GAME_CHANGERS.get(card.externalKey) === "fastmana"
  );
}

const LAND_DENIAL_LEVEL = lowestLevel((l) => l.landDenial);
const MULTIPLE_TURNS_LEVEL = lowestLevel((l) => l.extraTurns === "any");
const TWO_CARD_LEVEL = lowestLevel((l) => l.twoCardCombos === "any");
const CONTROL_ALL_LEVEL = TAG_LEVEL.R;
// Pace is a play-style estimate, independent of the turn a combo is used.
const EARLY_TURN = levelOf(3).turns!;
const FAST_DECK_LEVEL = lowestLevel((l) => l.turns === null || l.turns < EARLY_TURN);
/** "Staples and high card quality" — Bracket 3's own words. */
const QUALITY_LEVEL = 3;
/** Not theme first: past Exhibition. */
const NOT_THEME_LEVEL = 2;

const READ_RULESET = {
  version: BRACKET_RULESET.version,
  asOf:
    BRACKET_RULESET.gameChangers.asOf > BRACKET_RULESET.asOf
      ? BRACKET_RULESET.gameChangers.asOf
      : BRACKET_RULESET.asOf,
};

// --- Named sources (WAVE4 D0) -----------------------------------------------------

export const BRACKET_SOURCES = {
  gameChangers: "Wizards' Game Changers list (via Scryfall)",
  tagger: "Community-tagged on Scryfall Tagger",
  spellbook: "Commander Spellbook",
  twoCard: "Commander Spellbook (the combo) and Wizards' brackets (the rule)",
} as const;

// --- Freshness ------------------------------------------------------------------------

/** The feeds the read checks — keys of BracketFreshness.feeds. */
export const BRACKET_FEEDS = ["gameChangers", "landDenial", "extraTurns", "combos"] as const;
export type BracketFeed = (typeof BRACKET_FEEDS)[number];

/** A feed not refreshed for longer than this reads "Couldn't check". */
export const STALE_AFTER_DAYS = 7;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function field(v: unknown, key: string): Record<string, unknown> | null {
  if (!isObject(v)) return null;
  const inner = v[key];
  return isObject(inner) ? inner : null;
}

/**
 * The latest successful Scryfall and Spellbook runs → each feed's freshness.
 * - Game Changers: the Scryfall run matches the reviewed list and categories.
 * - Land denial / extra turns: Tagger's status per flag — fresh reads the run's
 *   date, kept reads its `stale_since`, disabled is off.
 * - Combos: the Spellbook run recorded `bracket_tags` (a run before Y3a didn't).
 * Stale = older than STALE_AFTER_DAYS at `readAt`.
 */
export function mtgBracketFreshness(
  runs: readonly IngestRunFacts[],
  readAt: string,
): BracketFreshness {
  const scryfall = runs.find((r) => r.source === "scryfall") ?? null;
  const spellbook = runs.find((r) => r.source === "spellbook") ?? null;
  const missing: FeedFreshness = { state: "missing", asOf: null };
  const timed = (asOf: string): FeedFreshness => {
    const age = Date.parse(readAt) - Date.parse(asOf);
    const stale = !(age <= STALE_AFTER_DAYS * 86_400_000); // NaN reads stale
    return { state: stale ? "stale" : "ok", asOf };
  };

  const gc = field(scryfall?.stats, "game_changers");
  // A new feed can be recent but incompatible with the reviewed category map.
  let gameChangers = missing;
  if (scryfall && gc && typeof gc.count === "number" && typeof gc.md5 === "string") {
    gameChangers = watchGameChangers(scryfall).ok
      ? timed(scryfall.startedAt)
      : { state: "unreviewed", asOf: scryfall.startedAt };
  }

  const tagger = field(scryfall?.stats, "tagger");
  const taggerFeed = (flag: "mld" | "extra_turn"): FeedFreshness => {
    const status = field(tagger, "status")?.[flag];
    if (!scryfall || status === undefined) return missing;
    if (status === "disabled") return { state: "off", asOf: null };
    if (status === "fresh") return timed(scryfall.startedAt);
    if (status === "kept") {
      const since = field(tagger, "stale_since")?.[flag];
      return timed(typeof since === "string" ? since : scryfall.startedAt);
    }
    return missing;
  };

  const tags = field(spellbook?.stats, "bracket_tags");
  const combos = spellbook && tags ? timed(spellbook.startedAt) : missing;

  return {
    readAt,
    feeds: {
      gameChangers,
      landDenial: taggerFeed("mld"),
      extraTurns: taggerFeed("extra_turn"),
      combos,
    },
  };
}

// --- Words ------------------------------------------------------------------------------

function joinList(items: readonly string[], last: "and" | "or"): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} ${last} ${items[items.length - 1]}`;
}
const joinAnd = (items: readonly string[]) => joinList(items, "and");
const joinOr = (items: readonly string[]) => joinList(items, "or");
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
];
const numberWord = (n: number) => NUMBER_WORDS[n] ?? String(n);

/** [1, 2] → "Brackets 1 and 2"; [1, 2, 3] → "Brackets 1 to 3"; [1] → "Bracket 1". */
function bracketsPhrase(levels: readonly number[]): string {
  if (levels.length === 1) return `Bracket ${levels[0]}`;
  if (levels.length === 2) return `Brackets ${levels[0]} and ${levels[1]}`;
  return `Brackets ${levels[0]} to ${levels[levels.length - 1]}`;
}
/** "Bracket 1 expects" / "Brackets 1 and 2 expect" — the verb agrees with however many there are. */
function bracketsVerb(levels: readonly number[], one: string, many: string): string {
  return `${bracketsPhrase(levels)} ${levels.length === 1 ? one : many}`;
}
const levelsWhere = (pred: (l: BracketLevel) => boolean) => LEVELS.filter(pred).map((l) => l.level);

/** "2026-10-02T04:54:15Z" → "Oct 2, 2026", pinned to UTC. */
function dateLabel(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Date(t).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

const byName = (a: MtgCard, b: MtgCard) => a.name.localeCompare(b.name, "en");

/**
 * "How it plays" (Y4b asks them): each answer only ever raises the read.
 * `table` (Y5) is what the share page tells the pod an answer means, under
 * the owner's name — D6's "Pace (owner): doesn't usually win before turn 7".
 */
export const MTG_BRACKET_QUESTIONS = [
  {
    key: "theme",
    question: "Theme first, over power?",
    table: { label: "Theme (owner)", yes: "theme first, over power", no: "not theme first" },
  },
  {
    key: "quality",
    question: "Staples and high card quality?",
    table: {
      label: "Card quality (owner)",
      yes: "staples and high card quality",
      no: "not built on staples",
    },
  },
  {
    key: "fast",
    question: `Can it usually win or lock the table before turn ${EARLY_TURN}?`,
    table: {
      label: "Pace (owner)",
      yes: `can usually win or lock the table before turn ${EARLY_TURN}`,
      no: `doesn't usually win before turn ${EARLY_TURN}`,
    },
  },
  {
    key: "unlimited",
    question: "Built to win as quickly as possible, even outside cEDH?",
    table: {
      label: "Goal (owner)",
      yes: "built for the fastest win",
      no: "not aiming for the fastest win",
    },
  },
  {
    key: "cedh",
    question: "Tuned for the cEDH metagame?",
    table: { label: "cEDH (owner)", yes: "tuned for the cEDH metagame", no: "not tuned for cEDH" },
  },
] as const;

/** What the read assumes — fixed text, the date from ingest (WAVE4 D5). */
function assumptionsFor(gameChangersAsOf: string | null): string[] {
  const timed = LEVELS.filter((l) => l.turns !== null);
  const turns = joinAnd(timed.map((l) => String(l.turns)));
  return [
    `Reads the card list only. It can't see how fast your deck wins. Wizards suggests about ${turns} setup turns for Brackets ${timed[0].level} to ${timed[timed.length - 1].level}, respectively.`,
    "Commander Spellbook ratings estimate combo strength. Your table decides how to handle exceptions.",
    "A commander counts as a piece of a two-card combo. We ask about your plans because accidental combos can happen.",
    "Only Game Changers in the Permanent Fast Mana category count toward its limit. Sol Ring is outside that list. There is no separate tutor limit.",
    "Scryfall community tags identify potential land denial and extra turns.",
    "Combos no EDHREC deck has played aren't checked.",
    gameChangersAsOf
      ? `Scryfall last checked Game Changers on ${dateLabel(gameChangersAsOf)}.`
      : "Game Changers: Wizards' list.",
  ];
}

/** What a feed's "Couldn't check" line says. `null` = the freshness itself didn't load. */
const FEED_WORDS: Record<BracketFeed, { what: string; source: string; data: string }> = {
  gameChangers: {
    what: "Game Changers",
    source: BRACKET_SOURCES.gameChangers,
    data: "the card data",
  },
  landDenial: {
    what: "mass land denial",
    source: BRACKET_SOURCES.tagger,
    data: "Scryfall Tagger's list",
  },
  extraTurns: {
    what: "extra turns",
    source: BRACKET_SOURCES.tagger,
    data: "Scryfall Tagger's list",
  },
  combos: {
    what: "combos",
    source: BRACKET_SOURCES.spellbook,
    data: "Commander Spellbook's ratings",
  },
};

function uncheckedFeed(feed: BracketFeed, f: FeedFreshness | null): BracketFactor {
  const w = FEED_WORDS[feed];
  let why: string;
  if (f === null) why = "its freshness didn't load";
  else if (f.state === "unreviewed")
    why = "the latest list or its categories changed and need review";
  else if (f.state === "off") why = `${w.data} is switched off`;
  else if (f.state === "stale" && f.asOf)
    why = `${w.data} hasn't refreshed since ${dateLabel(f.asOf)}`;
  else why = `${w.data} hasn't been read yet`;
  return {
    id: `unchecked:${feed}`,
    sentence: `Couldn't check ${w.what}: ${why}.`,
    cards: [],
    source: w.source,
    atLeast: null,
    change: null,
  };
}

// --- Combos -----------------------------------------------------------------------------

interface ComboRead {
  /** The pieces in name order, "A + B", and their ids in that order. */
  label: string;
  cards: string[];
  factor: BracketFactor | null;
  question: Omit<BracketQuestion, "answer"> | null;
  /** The combo's rating (or its "relevant" mark, where it matters) couldn't be read. */
  unchecked: boolean;
}

function readCombo(
  combo: CompleteCombo,
  cards: ReadonlyMap<string, MtgCard>,
  commanderIds: ReadonlySet<string>,
): ComboRead {
  const pieces = combo.cardPieces
    .map((id) => cards.get(id) ?? null)
    .filter((c): c is MtgCard => c !== null)
    .sort(byName);
  const label = pieces.map((c) => c.name).join(" + ");
  const others = pieces.filter((c) => !commanderIds.has(c.id));
  const usesCommander = combo.cardPieces.some((id) => commanderIds.has(id));
  const tag = bracketTagOf(combo.tag);
  const landDenial = combo.results.find((r) => MASS_LAND_DENIAL_PATTERN.test(r));
  const turns = combo.results.find(
    (r) => EXTRA_TURN_PATTERN.test(r) && !EXTRA_TURN_FOR_OPPONENT_PATTERN.test(r),
  );
  const controlAll = combo.results.find((r) => CONTROL_ALL_OPPONENTS_PATTERN.test(r));
  const base = { id: `combo:${combo.key}`, cards: pieces.map((c) => c.id), combo: combo.key };
  const commanderMayRaise = usesCommander && tag !== null && COMMANDER_CAN_RAISE.has(tag);

  // Old answers concerned timing or missing pieces, never intent. Use a
  // distinct call key so a previous "no" cannot waive the new question.
  const twoCard = combo.relevant === true && combo.cardPieces.length + combo.templates.length <= 2;
  const plan = twoCard || !!turns;
  const intentId = `combo:plan-${combo.key}`;
  // A combo that needs a template is never confirmed by the list: one
  // question, whose "yes" is what the combo would prove with it.
  if (combo.templates.length > 0) {
    const ifMet = Math.max(
      landDenial ? LAND_DENIAL_LEVEL : 1,
      turns ? MULTIPLE_TURNS_LEVEL : 1,
      controlAll ? CONTROL_ALL_LEVEL : 1,
      tag ? (TAG_UP_TO[tag] ?? TAG_LEVEL[tag]) : 1,
      twoCard ? TWO_CARD_LEVEL : 1,
      commanderMayRaise ? TAG_LEVEL.R : 1,
    );
    return {
      label,
      cards: base.cards,
      factor: null,
      question:
        ifMet > 1
          ? {
              ...base,
              id: plan ? intentId : base.id,
              question: plan
                ? "Do you have the missing pieces and plan to use this combo?"
                : "Does your deck have the rest of this combo?",
              because: `${label} also needs ${joinAnd(combo.templates)}.`,
              source: BRACKET_SOURCES.spellbook,
              raisesTo: ifMet,
            }
          : null,
      unchecked: tag === null || combo.relevant === null,
    };
  }

  if (plan && !landDenial) {
    const labelKind = twoCard ? "two-card combo" : "extra-turn combo";
    return {
      label,
      cards: base.cards,
      factor: null,
      question: {
        ...base,
        id: intentId,
        question: `Do you plan to use this ${labelKind}?`,
        because: turns
          ? `${label} can give you multiple extra turns. Only planned turns count.`
          : `${label} can work together. Planned two-card combos start at Bracket ${TWO_CARD_LEVEL}, even late in the game.`,
        source: twoCard ? BRACKET_SOURCES.twoCard : BRACKET_SOURCES.spellbook,
        raisesTo: turns ? MULTIPLE_TURNS_LEVEL : TWO_CARD_LEVEL,
      },
      unchecked: tag === null || combo.relevant === null,
    };
  }
  // Every rule that fires; the highest names the factor (`what` is the
  // result it read, when the rule is about one).
  const rules: { level: number; what?: string; words: string; source: string }[] = [];
  if (landDenial)
    rules.push({
      level: LAND_DENIAL_LEVEL,
      what: "mass land denial",
      words: `${bracketsVerb(
        levelsWhere((l) => !l.landDenial),
        "expects",
        "expect",
      )} none.`,
      source: BRACKET_SOURCES.spellbook,
    });
  if (controlAll)
    rules.push({
      level: CONTROL_ALL_LEVEL,
      what: "control of every opponent",
      words: `Commander Spellbook rates that Bracket ${CONTROL_ALL_LEVEL}.`,
      source: BRACKET_SOURCES.spellbook,
    });
  if (tag === "R")
    rules.push({
      level: TAG_LEVEL.R,
      words: `Commander Spellbook rates it Bracket ${TAG_LEVEL.R}.`,
      source: BRACKET_SOURCES.spellbook,
    });
  if (tag !== null && tag !== "R" && tag !== "E") {
    const upTo = TAG_UP_TO[tag];
    rules.push({
      level: TAG_LEVEL[tag],
      words: `Commander Spellbook rates it Bracket ${TAG_LEVEL[tag]}${upTo ? ` or ${upTo}` : ""}.`,
      source: BRACKET_SOURCES.spellbook,
    });
  }
  // Stable: among equal levels the order above wins (a named result first).
  rules.sort((a, b) => b.level - a.level);
  const top = rules[0] ?? null;
  const firm = top?.level ?? 1;

  // The player's call: the top of an S / O range, and a combo with your
  // commander whose rating may have undercounted it.
  const because: string[] = [];
  let raisesTo = firm;
  const upTo = tag ? TAG_UP_TO[tag] : undefined;
  if (tag && upTo !== undefined && upTo > firm) {
    raisesTo = upTo;
    because.push(`Commander Spellbook rates it Bracket ${TAG_LEVEL[tag]} or ${upTo}.`);
  }
  if (commanderMayRaise && TAG_LEVEL.R > firm) {
    raisesTo = TAG_LEVEL.R;
    because.push(
      `${because.length > 0 ? "It" : "Commander Spellbook"} rates combos without knowing your commander. With yours always there, it may be faster.`,
    );
  }

  return {
    label,
    cards: base.cards,
    factor: top
      ? {
          ...base,
          sentence: `Combo: ${label}${top.what ? ` (${top.what})` : ""}. ${top.words}`,
          source: top.source,
          atLeast: top.level,
          change:
            others.length > 0
              ? `Remove ${joinOr(others.map((c) => c.name))} to fit Bracket ${top.level - 1}.`
              : null,
        }
      : null,
    question:
      raisesTo > firm
        ? {
            ...base,
            question:
              raisesTo >= TAG_LEVEL.R
                ? `Can this combo win or lock the game before turn ${EARLY_TURN}?`
                : "Does this combo win or lock the game in your deck?",
            because: `${label}: ${because.join(" ")}`,
            source: BRACKET_SOURCES.spellbook,
            raisesTo,
          }
        : null,
    unchecked: tag === null || (combo.relevant === null && others.length <= 2),
  };
}

// --- The read ------------------------------------------------------------------------------

function extraTurnPlan(keys: string[]): string {
  return `extra-turns:plan-${keys.sort().join("+")}`;
}

function suggestedLevel(
  minimum: number,
  answers: BracketAnswers | null | undefined,
  review: readonly BracketQuestion[],
): number | null {
  if (!answers) return null;
  let floor: number | null = null;
  const raise = (n: number) => {
    floor = floor === null ? n : Math.max(floor, n);
  };
  const play = answers.play ?? {};
  if (play.cedh === "yes" || play.unlimited === "yes") raise(TOP_LEVEL);
  if (play.fast === "yes") raise(FAST_DECK_LEVEL);
  if (play.quality === "yes") raise(QUALITY_LEVEL);
  if (play.theme === "no") raise(NOT_THEME_LEVEL);
  if (play.theme === "yes") raise(1);
  for (const q of review) {
    if (q.answer === "yes") raise(q.raisesTo);
    // Declining a plan alone cannot distinguish Exhibition from Battlecruiser.
    else if (q.answer === "no" && minimum > 1) raise(minimum);
  }
  return floor === null ? null : Math.max(minimum, floor);
}

/** Use the same physical cards for the read, swap planner and recommendations. */
function deckCards(deck: BracketInput<MtgAttrs>["deck"], format: FormatDef) {
  const copies = new Map<string, number>();
  const commanderIds = new Set<string>();
  for (const zone of format.zones) {
    if (!zone.countsTowardSize) continue;
    for (const e of deck.zones[zone.id] ?? []) {
      copies.set(e.cardId, (copies.get(e.cardId) ?? 0) + e.qty);
      if (zone.isLeaderZone) commanderIds.add(e.cardId);
    }
  }
  return { copies, commanderIds };
}

export function assessBracket(input: BracketInput<MtgAttrs>): BracketRead {
  const { deck, cards } = input;
  const answersStale =
    input.answers != null && input.answers.rulesetVersion !== BRACKET_RULESET.version;
  const format = mtgFormat(deck.formatCode);
  if (!format) {
    return {
      status: "unavailable",
      minimum: 1,
      suggested: null,
      factors: [],
      assumptions: [],
      review: [],
      blockedBy: [],
      conflicts: [],
      ruleset: READ_RULESET,
      answersStale,
    };
  }

  // The list: copies per card (playing zones), the commander, the size.
  const { copies, commanderIds } = deckCards(deck, format);
  let size = 0;
  let underZone = false;
  for (const zone of format.zones) {
    const n = (deck.zones[zone.id] ?? []).reduce((s, e) => s + e.qty, 0);
    if (zone.countsTowardSize) size += n;
    if (n < zone.min) underZone = true;
  }
  const isDraft = underZone || size < format.deckSize.min;

  const held: { card: MtgCard; qty: number }[] = [];
  const unknown: string[] = [];
  for (const [id, qty] of copies) {
    const card = cards.get(id);
    if (card) held.push({ card, qty });
    else unknown.push(id);
  }
  held.sort((a, b) => byName(a.card, b.card));
  const blockedBy = held
    .filter((h) => {
      const issue = legalityIssue(h.card);
      return issue?.code === "BANNED" || issue?.code === "NOT_LEGAL";
    })
    .map((h) => h.card.id);

  const factors: BracketFactor[] = [];
  const unchecked: BracketFactor[] = [];
  const questions: Omit<BracketQuestion, "answer">[] = [];
  const feedOf = (feed: BracketFeed): FeedFreshness | null =>
    input.freshness ? (input.freshness.feeds[feed] ?? { state: "missing", asOf: null }) : null;
  /** True when the feed can vouch for an absence; otherwise notes "Couldn't check". */
  const checkFeed = (feed: BracketFeed): boolean => {
    const f = feedOf(feed);
    if (f?.state === "ok") return true;
    unchecked.push(uncheckedFeed(feed, f));
    return false;
  };
  let complete = true;
  if (unknown.length > 0) {
    complete = false;
    unchecked.push({
      id: "unchecked:cards",
      sentence: `Couldn't check ${unknown.length} ${plural(unknown.length, "card", "cards")}: ${plural(unknown.length, "its", "their")} card data didn't load.`,
      cards: [...unknown].sort(),
      source: "Deckwarden",
      atLeast: null,
      change: null,
    });
  }

  // Game Changers (Wizards' list via Scryfall).
  const gameChangers = held.filter((h) => h.card.attrs.game_changer === true);
  const gcCount = gameChangers.reduce((s, h) => s + h.qty, 0);
  if (gcCount > 0) {
    const level = gameChangerLevel(gcCount);
    const below = levelOf(level - 1);
    const allowance = below.gameChangers ?? 0;
    const names = gameChangers.map((h) => h.card.name);
    factors.push({
      id: "game-changers",
      sentence: `${gcCount} ${plural(gcCount, "Game Changer", "Game Changers")}: ${joinAnd(names)}. ${
        allowance === 0
          ? `${bracketsVerb(
              levelsWhere((l) => l.gameChangers === 0),
              "allows",
              "allow",
            )} none.`
          : `Bracket ${below.level} allows up to ${numberWord(allowance)}.`
      }`,
      cards: gameChangers.map((h) => h.card.id),
      source: BRACKET_SOURCES.gameChangers,
      atLeast: level,
      change:
        allowance === 0
          ? `Remove ${joinAnd(names)} to fit Bracket ${below.level}.`
          : `Remove ${gcCount - allowance} of them to fit Bracket ${below.level}.`,
    });
  }
  // This is a subset cap. A single removal can satisfy both constraints.
  const fastMana = gameChangers.filter(({ card }) => isPermanentFastMana(card));
  const fastCount = fastMana.reduce((sum, h) => sum + h.qty, 0);
  if (fastCount > 0) {
    const level = fastManaLevel(fastCount);
    const below = levelOf(level - 1);
    const allowance = below.permanentFastMana ?? 0;
    const names = fastMana.map(({ card }) => card.name);
    factors.push({
      id: "permanent-fast-mana",
      sentence: `Permanent Fast Mana includes ${joinAnd(names)}. Bracket ${below.level} allows ${allowance === 0 ? "none" : `up to ${numberWord(allowance)}`} among its Game Changers.`,
      cards: fastMana.map(({ card }) => card.id),
      source: BRACKET_SOURCES.gameChangers,
      atLeast: level,
      change: `Remove ${allowance === 0 ? joinAnd(names) : `${fastCount - allowance} of them`} to meet the Bracket ${below.level} fast mana limit.`,
    });
  }
  if (!checkFeed("gameChangers")) complete = false;

  // Mass land denial (Scryfall Tagger, split clear / edge by the overrides file).
  const clear = held.filter((h) => h.card.attrs.mld === "clear");
  if (clear.length > 0) {
    const names = clear.map((h) => h.card.name);
    factors.push({
      id: "land-denial",
      sentence: `Mass land denial: ${joinAnd(names)}. ${bracketsVerb(
        levelsWhere((l) => !l.landDenial),
        "expects",
        "expect",
      )} none.`,
      cards: clear.map((h) => h.card.id),
      source: BRACKET_SOURCES.tagger,
      atLeast: LAND_DENIAL_LEVEL,
      change: `Remove ${joinAnd(names)} to fit Bracket ${LAND_DENIAL_LEVEL - 1}.`,
    });
  }
  for (const h of held.filter((x) => x.card.attrs.mld === "edge")) {
    questions.push({
      id: `land-denial:${h.card.externalKey}`,
      question: "Does it deny lands the way Armageddon does?",
      because: `${h.card.name} is tagged land denial, but it depends on how it's played.`,
      cards: [h.card.id],
      source: BRACKET_SOURCES.tagger,
      raisesTo: LAND_DENIAL_LEVEL,
    });
  }
  if (!checkFeed("landDenial")) complete = false;

  // One card can be copied or recurred. Several cards can be alternatives.
  // Neither the number of cards nor whether the turns chain decides intent.
  const extraTurns = held.filter((h) => h.card.attrs.extra_turn === true);
  const turnCount = extraTurns.reduce((s, h) => s + h.qty, 0);
  if (turnCount > 0) {
    const ids = extraTurns.map((h) => h.card.id);
    factors.push({
      id: "extra-turns",
      sentence: `${turnCount} extra-turn ${plural(turnCount, "card", "cards")}: ${joinAnd(extraTurns.map((h) => h.card.name))}. One planned extra turn fits every bracket.`,
      cards: ids,
      source: BRACKET_SOURCES.tagger,
      atLeast: 1,
      change: null,
    });
    questions.push({
      id: extraTurnPlan(extraTurns.map((h) => h.card.externalKey)),
      question: "Do you plan to take more than one extra turn in a game?",
      because: `${bracketsPhrase(levelsWhere((l) => l.extraTurns === "one"))} expect at most one planned extra turn. Reusing a card counts, even on separate turns.`,
      cards: ids,
      source: BRACKET_SOURCES.tagger,
      raisesTo: MULTIPLE_TURNS_LEVEL,
    });
  }
  if (!checkFeed("extraTurns")) complete = false;

  // Complete combos (Commander Spellbook) — re-checked against this list, so
  // facts fetched for an older snapshot can't count a combo that's gone.
  if (input.combos === null) {
    complete = false;
    unchecked.push({
      id: "unchecked:combos",
      sentence: "Couldn't check combos.",
      cards: [],
      source: BRACKET_SOURCES.spellbook,
      atLeast: null,
      change: null,
    });
  } else {
    const feedOk = checkFeed("combos");
    if (!feedOk) complete = false;
    const seen = new Set<string>();
    for (const combo of input.combos) {
      if (seen.has(combo.key)) continue;
      seen.add(combo.key);
      if (combo.cardPieces.length === 0 || !combo.cardPieces.every((id) => copies.has(id)))
        continue;
      if (!combo.cardPieces.every((id) => cards.has(id))) continue;
      const read = readCombo(combo, cards, commanderIds);
      if (read.factor) factors.push(read.factor);
      if (read.question) questions.push(read.question);
      if (read.unchecked) {
        complete = false;
        // A feed that can't vouch already says so once for every combo.
        if (feedOk) {
          unchecked.push({
            id: `unchecked:combo:${combo.key}`,
            sentence: `Couldn't check how Commander Spellbook rates ${read.label}.`,
            cards: read.cards,
            source: BRACKET_SOURCES.spellbook,
            atLeast: null,
            change: null,
            combo: combo.key,
          });
        }
      }
    }
  }

  factors.sort((a, b) => (b.atLeast ?? 0) - (a.atLeast ?? 0));
  const minimum = Math.max(1, ...factors.map((f) => f.atLeast ?? 1));
  const review: BracketQuestion[] = questions
    .filter(
      (q) =>
        q.raisesTo > minimum ||
        // A stronger finding can mask a planned combo when trying to reach a lower target.
        ((q.id.startsWith("combo:plan-") || q.id.startsWith("extra-turns:plan-")) &&
          (input.answers?.calls?.[q.id] !== undefined ||
            q.raisesTo > (input.targetLevel ?? TOP_LEVEL))),
    )
    .sort((a, b) => b.raisesTo - a.raisesTo)
    .map((q) => ({ ...q, answer: input.answers?.calls?.[q.id] ?? null }));
  // Keep a confirmed plan editable, even when it puts the deck over
  // target. The card-only minimum stays independent of the owner's answers.
  for (const q of review) {
    if (q.answer !== "yes") continue;
    if (q.id.startsWith("extra-turns:plan-")) {
      const evidence = factors.find((f) => f.id === "extra-turns")!;
      evidence.atLeast = q.raisesTo;
      evidence.sentence = "You plan to take multiple extra turns in a game.";
      evidence.change = "Plan for at most one extra turn to play at a lower bracket.";
    } else if (q.id.startsWith("combo:plan-")) {
      factors.push({
        id: q.id,
        cards: q.cards,
        combo: q.combo,
        source: q.source,
        sentence: `You plan to use this combo. ${q.because}`,
        atLeast: q.raisesTo,
        change: "Leave this combo out of your plan to play at a lower bracket.",
      });
    }
  }
  const suggested = suggestedLevel(minimum, input.answers, review);
  const settled = suggested ?? minimum;
  const open = review.some(
    (q) => (q.answer === null || q.answer === "unsure") && q.raisesTo > settled,
  );
  const target = input.targetLevel ?? null;

  return {
    status:
      blockedBy.length > 0
        ? "blocked"
        : isDraft
          ? "draft"
          : !complete
            ? "unavailable"
            : open
              ? "review"
              : "read",
    minimum,
    suggested,
    factors: [...factors, ...unchecked],
    assumptions: assumptionsFor(feedOf("gameChangers")?.asOf ?? null),
    review,
    blockedBy,
    conflicts:
      target === null
        ? []
        : factors.filter((f) => f.atLeast !== null && f.atLeast > target).map((f) => f.id),
    ruleset: READ_RULESET,
    answersStale,
  };
}

// --- Fixes (BRACKET-FIT): what each conflict needs out of the list -------------------

/**
 * What each of the read's conflicts needs out of the list to fit the target
 * it was assessed at (BRACKET-FIT) — the read's own counts, said as cards to
 * take out, so core's planner never names a rule:
 * - Game Changers: the count less the target's allowance (Wizards' list,
 *   counted per copy as `assessBracket` counts it), of the Game Changers;
 * - mass land denial: every clear copy (Brackets 1 to 4 allow none);
 * - multiple extra turns: change the plan, with no mandatory cut;
 * - a combo: one piece that isn't your commander (the read counts a combo
 *   only while every piece is in the list), none to take when every piece is.
 * A commander is never in `from`. A Game Changer commander still counts
 * against the allowance, so `remove` can be more than `from` holds: that
 * part stays with the commander.
 */
export function mtgBracketFixes(read: BracketRead, input: BracketInput<MtgAttrs>): BracketFix[] {
  const target = input.targetLevel ?? null;
  const format = mtgFormat(input.deck.formatCode);
  if (target === null || !format || read.conflicts.length === 0) return [];
  const { copies, commanderIds } = deckCards(input.deck, format);
  const held = (ids: readonly string[]) => ids.reduce((n, id) => n + (copies.get(id) ?? 0), 0);
  const factors = new Map(read.factors.map((f) => [f.id, f]));
  return read.conflicts.flatMap((id): BracketFix[] => {
    const factor = factors.get(id);
    if (!factor) return [];
    const from = factor.cards.filter((c) => !commanderIds.has(c));
    if (id === "game-changers" || id === "permanent-fast-mana") {
      const cap = id === "game-changers" ? "gameChangers" : "permanentFastMana";
      const allowance = LEVELS.find((l) => l.level === target)?.[cap] ?? null;
      const over = allowance === null ? 0 : held(factor.cards) - allowance;
      return over > 0 ? [{ factor: id, remove: over, from }] : [];
    }
    if (id === "land-denial") {
      return [{ factor: id, remove: held(factor.cards), from }];
    }
    return factor.combo !== undefined ? [{ factor: id, remove: 1, from }] : [];
  });
}

// --- Toward (BRACKET-UP, power first): what carries the read up to a target ----------

/**
 * What carries the read up to a target by Magic's measure of power
 * (BRACKET-UP's power first, the owner's call of 2026-10-27): Wizards' Game
 * Changers, the cards its list names for warping games, counted per copy as
 * `assessBracket` counts them. A count of them is the one way the cards
 * alone show a higher bracket without a card most tables avoid (mass land
 * denial) or a question only the player can answer (a combo or extra-turn plan).
 * Total counts of one, four and seven reach Brackets 3, 4 and 5.
 * The separate Permanent Fast Mana cap can raise the floor sooner. A target
 * no count shows exactly (Bracket 2, which allows none) or a floor already
 * at it takes nothing.
 */
export function mtgBracketToward(
  read: BracketRead,
  input: BracketInput<MtgAttrs>,
  target: number,
): BracketToward<MtgAttrs> | null {
  if (target <= (read.suggested ?? read.minimum)) return null;
  const previousCap = LEVELS.find((l) => l.level === target - 1)?.gameChangers;
  if (previousCap == null) return null;
  const need = previousCap + 1;
  if (gameChangerLevel(need) !== target) return null;
  let held = 0;
  for (const zone of mtgFormat(input.deck.formatCode)?.zones ?? []) {
    if (!zone.countsTowardSize) continue;
    const entries = input.deck.zones[zone.id] ?? [];
    for (const e of entries) {
      if (input.cards.get(e.cardId)?.attrs.game_changer === true) held += e.qty;
    }
  }
  return need > held
    ? {
        more: need - held,
        counts: (card) =>
          card.attrs.game_changer === true &&
          (!isPermanentFastMana(card) || fastManaLevel(1) <= target),
        one: "a Game Changer",
        many: "Game Changers",
      }
    : null;
}

// --- Goals (Y6a, WAVE4 D7): one more card, against the read --------------------------

/** The attrs keys the read takes — all of them (`assess` and `impact` read nothing else). */
export const MTG_BRACKET_FLAG_PATHS = [["game_changer"], ["mld"], ["extra_turn"]] as const;

const ORDINAL_WORDS = [
  "zeroth",
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
];
/** 4 → "fourth", 21 → "21st". */
function ordinal(n: number): string {
  if (ORDINAL_WORDS[n]) return ORDINAL_WORDS[n];
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

const SOURCE_SHORT = {
  gameChangers: "Wizards' list",
  tagger: "Scryfall Tagger",
  spellbook: "Commander Spellbook",
} as const;

/** One rule the card fires — firm (the cards would prove it) or a question it would open (`call`). */
interface Effect {
  rule: "game-changers" | "permanent-fast-mana" | "land-denial" | "extra-turns" | "combo";
  level: number;
  call: boolean;
  source: string;
  /** Game Changers / extra turns: which copy the card would be (1 = the first). */
  nth?: number;
  /** A combo the two-card rule rates. */
  twoCard?: boolean;
}

/** With a target: why it sits above it. Every line names its source (D0). */
function overTargetWords(e: Effect, target: number): string {
  switch (e.rule) {
    case "game-changers": {
      const allowance = levelOf(target).gameChangers ?? 0;
      return allowance === 0
        ? `A Game Changer (${SOURCE_SHORT.gameChangers}). Your Bracket ${target} target allows none`
        : `A ${ordinal(e.nth ?? 1)} Game Changer (${SOURCE_SHORT.gameChangers}). Your Bracket ${target} target allows up to ${numberWord(allowance)}`;
    }
    case "permanent-fast-mana": {
      const cap = levelOf(target).permanentFastMana;
      return `Permanent Fast Mana (${SOURCE_SHORT.gameChangers}). Your Bracket ${target} target allows ${cap ? `up to ${numberWord(cap)}` : "none"} among its Game Changers`;
    }
    case "land-denial": {
      const where = bracketsPhrase(levelsWhere((l) => !l.landDenial));
      return e.call
        ? `Possible mass land denial, your call. Wizards expects none at ${where} (${SOURCE_SHORT.tagger})`
        : `Mass land denial. Wizards expects none at ${where} (${SOURCE_SHORT.tagger})`;
    }
    case "extra-turns":
      return `${e.nth === 1 ? "An" : `A ${ordinal(e.nth ?? 2)}`} extra-turn card. ${bracketsPhrase(levelsWhere((l) => l.extraTurns === "one"))} expect at most one planned extra turn (${SOURCE_SHORT.tagger})`;
    case "combo":
      if (e.twoCard)
        return `Completes a two-card combo. Planned combos of this kind start at Bracket ${TWO_CARD_LEVEL} (${SOURCE_SHORT.spellbook})`;
      if (e.call)
        return `Completes a combo that may make a deck Bracket ${e.level}, your call (${SOURCE_SHORT.spellbook})`;
      return `Completes a combo that alone makes a deck at least Bracket ${e.level} (${SOURCE_SHORT.spellbook})`;
  }
}

/** With no target: how it would raise the line. */
function raiseWords(e: Effect): string {
  const head = e.call
    ? `Could make this deck Bracket ${e.level}`
    : `Would make this deck at least Bracket ${e.level}`;
  switch (e.rule) {
    case "game-changers":
      return `${head}: ${(e.nth ?? 1) > 1 ? `a ${ordinal(e.nth!)}` : "a"} Game Changer (${SOURCE_SHORT.gameChangers})`;
    case "permanent-fast-mana":
      return `${head}: Permanent Fast Mana (${SOURCE_SHORT.gameChangers})`;
    case "land-denial":
      return `${head}: ${e.call ? "possible mass land denial, your call" : "mass land denial"} (${SOURCE_SHORT.tagger})`;
    case "extra-turns":
      return `${head}: ${e.nth === 1 ? "an" : `a ${ordinal(e.nth ?? 2)}`} extra-turn card, ${e.call ? "if you plan" : "you plan"} to take multiple extra turns (${SOURCE_SHORT.tagger})`;
    case "combo":
      return `${head}: completes a ${e.twoCard ? "two-card combo" : "combo"}${e.call ? ", your call" : ""} (${SOURCE_SHORT.spellbook})`;
  }
}

/**
 * What one more card would do to the read (Y6a): the rules it fires, each
 * through the same helpers `assessBracket` uses — a Game Changer counts
 * against the total and any Permanent Fast Mana cap, a second extra-turn
 * card prompts a warning about planning multiple turns, a combo reads exactly
 * as `readCombo` would read it in the list. A question the player already
 * answered (its stable id) counts as answered: no settles it, yes makes it
 * firm. With a target, every rule above it; with none, every rule above the
 * line as it reads now (the answers' level, else the minimum). One line per
 * rule — firm before a question, then the highest.
 */
export function mtgBracketImpact(input: BracketImpactInput<MtgAttrs>): BracketConflict[] {
  const { deck, cards, card, read } = input;
  const format = mtgFormat(deck.formatCode);
  if (!format) return [];
  const { copies, commanderIds } = deckCards(deck, format);
  if (copies.has(card.id)) return [];
  const held: { card: MtgCard; qty: number }[] = [];
  for (const [id, qty] of copies) {
    const c = cards.get(id);
    if (c) held.push({ card: c, qty });
  }
  const calls = input.answers?.calls ?? {};
  /** A question's answer: no settles it (null), yes makes it firm. */
  const asked = (id: string): { call: boolean } | null => {
    const answer = calls[id];
    if (answer === "no") return null;
    return { call: answer !== "yes" };
  };

  const effects: Effect[] = [];
  if (card.attrs.game_changer === true) {
    const n = held.reduce((s, h) => s + (h.card.attrs.game_changer === true ? h.qty : 0), 0);
    effects.push({
      rule: "game-changers",
      level: gameChangerLevel(n + 1),
      call: false,
      source: BRACKET_SOURCES.gameChangers,
      nth: n + 1,
    });
  }
  if (isPermanentFastMana(card)) {
    const n = held.reduce((s, h) => s + (isPermanentFastMana(h.card) ? h.qty : 0), 0);
    effects.push({
      rule: "permanent-fast-mana",
      level: fastManaLevel(n + 1),
      call: false,
      source: BRACKET_SOURCES.gameChangers,
      nth: n + 1,
    });
  }
  if (card.attrs.mld === "clear") {
    effects.push({
      rule: "land-denial",
      level: LAND_DENIAL_LEVEL,
      call: false,
      source: BRACKET_SOURCES.tagger,
    });
  } else if (card.attrs.mld === "edge") {
    const a = asked(`land-denial:${card.externalKey}`);
    if (a)
      effects.push({
        rule: "land-denial",
        level: LAND_DENIAL_LEVEL,
        call: a.call,
        source: BRACKET_SOURCES.tagger,
      });
  }
  if (card.attrs.extra_turn === true) {
    const turns = held.filter((h) => h.card.attrs.extra_turn === true);
    const t = turns.reduce((s, h) => s + h.qty, 0);
    const a = asked(extraTurnPlan([...turns.map((h) => h.card.externalKey), card.externalKey]));
    // One card fits all targets. A second is a conservative planning
    // warning, unless the owner has already ruled out multiple turns.
    if (a && (t > 0 || !a.call || input.targetLevel == null))
      effects.push({
        rule: "extra-turns",
        level: MULTIPLE_TURNS_LEVEL,
        call: a.call,
        source: BRACKET_SOURCES.tagger,
        nth: t + 1,
      });
  }
  const withCard = new Map(cards).set(card.id, card);
  for (const combo of input.completes) {
    if (!combo.cardPieces.includes(card.id)) continue;
    if (!combo.cardPieces.every((id) => id === card.id || copies.has(id))) continue;
    const r = readCombo(combo, withCard, commanderIds);
    if (r.factor?.atLeast) {
      effects.push({
        rule: "combo",
        level: r.factor.atLeast,
        call: false,
        source: r.factor.source,
      });
    }
    if (r.question) {
      const a = asked(r.question.id);
      if (a)
        effects.push({
          rule: "combo",
          level: r.question.raisesTo,
          call: a.call,
          source: r.question.source,
          twoCard: r.question.source === BRACKET_SOURCES.twoCard && combo.cardPieces.length <= 2,
        });
    }
  }

  const target = input.targetLevel ?? null;
  const line = read.suggested ?? read.minimum;
  const above = effects.filter((e) => e.level > (target ?? line));
  const best = new Map<Effect["rule"], Effect>();
  for (const e of above) {
    const kept = best.get(e.rule);
    if (!kept || (kept.call && !e.call) || (kept.call === e.call && e.level > kept.level))
      best.set(e.rule, e);
  }
  return [...best.values()]
    .sort((a, b) => Number(a.call) - Number(b.call) || b.level - a.level)
    .map((e) => ({
      rule: e.rule,
      level: e.level,
      source: e.source,
      why: target !== null ? overTargetWords(e, target) : raiseWords(e),
    }));
}

// --- Goals in Autofill and the Combo Radar (Y6b, WAVE4 D7) ----------------------------

/**
 * Autofill's notes (Y6b): what the deck's target kept out of a starter
 * shell — one line per rule `impact` names, with its count, in the order
 * the read lists its findings. Every line names its source (D0).
 */
export function mtgShellNotes(skipped: Readonly<Record<string, number>>, target: number): string[] {
  const count = (rule: Effect["rule"]) => skipped[rule] ?? 0;
  const notes: string[] = [];
  const gameChangers = count("game-changers");
  if (gameChangers > 0) {
    const allowance = levelOf(target).gameChangers;
    notes.push(
      `Skipped ${gameChangers} ${plural(gameChangers, "Game Changer", "Game Changers")}. Your Bracket ${target} target allows ${
        allowance === null
          ? "any number"
          : allowance === 0
            ? "none"
            : `up to ${numberWord(allowance)}`
      } (${SOURCE_SHORT.gameChangers})`,
    );
  }
  const fastMana = count("permanent-fast-mana");
  if (fastMana > 0) {
    const cap = levelOf(target).permanentFastMana;
    notes.push(
      `Skipped ${fastMana} Permanent Fast Mana ${plural(fastMana, "card", "cards")}. Your Bracket ${target} target allows ${cap ? `up to ${numberWord(cap)}` : "none"} among its Game Changers (${SOURCE_SHORT.gameChangers})`,
    );
  }
  const landDenial = count("land-denial");
  if (landDenial > 0) {
    notes.push(
      `Skipped ${landDenial} land-denial ${plural(landDenial, "card", "cards")}. Wizards expects no mass land denial at ${bracketsPhrase(
        levelsWhere((l) => !l.landDenial),
      )} (${SOURCE_SHORT.tagger})`,
    );
  }
  const extraTurns = count("extra-turns");
  if (extraTurns > 0) {
    const cards = plural(extraTurns, "card", "cards");
    notes.push(
      `Skipped ${extraTurns} more extra-turn ${cards}. ${bracketsPhrase(levelsWhere((l) => l.extraTurns === "one"))} expect at most one planned extra turn (${SOURCE_SHORT.tagger})`,
    );
  }
  const combos = count("combo");
  if (combos > 0) {
    notes.push(
      `Skipped ${combos} ${plural(combos, "card", "cards")} that would complete a combo above your Bracket ${target} target (${SOURCE_SHORT.spellbook})`,
    );
  }
  return notes;
}

/**
 * Autofill's notes on building up to the target (AUTOFILL-REACH, the
 * owner's call of 2026-11-17): how many Game Changers it brought in so the
 * cards show the target (`mtgBracketToward`'s count: one shows Bracket 3,
 * four show Bracket 4, and seven show Bracket 5), and how many the shell is still short where it had no
 * more to bring in: the candidates held none, a per-card budget left none,
 * or the kept cards left no pick to replace. Counts, never card names (the
 * notes' rule), and every line names its source (D0).
 *
 * AUTOFILL-OWNED (the owner's decision 9 of 2026-11-24): with
 * `fromCollection` the candidates were only cards the player owns, so both
 * lines say "from your collection": where the Game Changers came from, and
 * where Autofill found no more. The second stays about what Autofill could
 * bring in, as without the flag: it is also what a list reads when the
 * collection holds more of them and the kept cards left no pick to replace.
 * No per-card budget applies to owned cards, so that clause never rides
 * with it.
 *
 * AUTOFILL-TOTAL (the owner's decisions 9 and 17 of 2026-11-24): with
 * `totalUsd` the list was fitted under a deck total, and the total wins over
 * the target. The count of what came in is taken after the fit, so it never
 * names a Game Changer the list no longer holds; and where the list is short,
 * the line names the total, beside a per-card budget when both narrowed it.
 * Autofill tried again under the total before saying so: a Game Changer came
 * back in wherever the deck stayed at or under it.
 */
export function mtgReachNotes(
  reach: Readonly<{
    added: number;
    short: number;
    budgetUsd?: number;
    fromCollection?: boolean;
    totalUsd?: number;
  }>,
  target: number,
): string[] {
  const owned = reach.fromCollection === true;
  const notes: string[] = [];
  if (reach.added > 0) {
    const cards = `${reach.added} ${plural(reach.added, "Game Changer", "Game Changers")}${
      owned ? " from your collection" : ""
    }`;
    notes.push(
      `Added ${cards} toward your Bracket ${target} target (${SOURCE_SHORT.gameChangers})`,
    );
  }
  if (reach.short > 0) {
    const cards = `${reach.short} ${plural(reach.short, "Game Changer", "Game Changers")}`;
    const limits = [
      ...(reach.budgetUsd === undefined ? [] : [`the $${reach.budgetUsd}-a-card budget`]),
      ...(reach.totalUsd === undefined
        ? []
        : [`your $${reach.totalUsd.toLocaleString("en-US")} deck total`]),
    ];
    const limit = owned
      ? " from your collection"
      : limits.length === 0
        ? ""
        : ` under ${limits.join(" and ")}`;
    notes.push(
      `Still ${cards} short of Bracket ${target}. Autofill had no more to bring in${limit} (${SOURCE_SHORT.gameChangers})`,
    );
  }
  return notes;
}

/**
 * The Combo Radar's badge (Y6b): one combo read on its own, exactly as
 * `readCombo` reads it inside a list. The pieces stand in for the cards —
 * a combo's reading takes their ids alone, never their flags — and the
 * deck's leaders say which piece is the commander. A question the player
 * answered counts as answered, as `impact` counts it: no drops the call,
 * yes makes it firm. Null when the combo raises nothing and asks nothing.
 */
export function mtgComboBadge(
  combo: CompleteCombo,
  commanderIds: ReadonlySet<string>,
  answers?: BracketAnswers | null,
): BracketComboBadge | null {
  const stand = new Map<string, MtgCard>(
    combo.cardPieces.map((id) => [
      id,
      {
        id,
        name: id,
        externalKey: id,
        primaryType: null,
        costValue: null,
        colorsMask: 0,
        ciMask: 0,
        isLeaderCandidate: false,
        isPreview: false,
        cheapestUsd: null,
        popularity: null,
        attrs: { type_line: "", oracle_text: "" },
        legality: [],
      },
    ]),
  );
  const r = readCombo(combo, stand, commanderIds);
  let level = r.factor?.atLeast ?? 1;
  let callLevel = r.question && r.question.raisesTo > level ? r.question.raisesTo : null;
  const answer = r.question ? answers?.calls?.[r.question.id] : undefined;
  if (callLevel !== null && answer === "no") callLevel = null;
  if (callLevel !== null && answer === "yes") {
    level = callLevel;
    callLevel = null;
  }
  const source = BRACKET_SOURCES.spellbook;
  if (level <= 1 && callLevel === null) {
    return r.unchecked
      ? { level: 1, callLevel: null, words: "Couldn't check how this combo is rated", source }
      : null;
  }
  const twoCard = r.question?.source === BRACKET_SOURCES.twoCard;
  const usesCommander = combo.cardPieces.some((id) => commanderIds.has(id));
  const head = twoCard
    ? usesCommander
      ? "A two-card combo with your commander"
      : "A two-card combo"
    : "This combo";
  const words =
    callLevel === null
      ? r.question?.id.startsWith("combo:plan-") && answer === "yes"
        ? `Planning to use this combo puts the deck at Bracket ${level} or higher`
        : `${head} alone makes a deck at least Bracket ${level}`
      : level <= 1
        ? `${head} could make a deck Bracket ${callLevel}, your call`
        : `${head} alone makes a deck Bracket ${level} or ${callLevel}, your call`;
  return { level, callLevel, words, source };
}

// --- The guide (BRACKETS-PAGE): the read said for strangers --------------------------

/** The level a reason must get past: the top of the pair a list with nothing flagged reads (Battlecruiser). */
const PAST_UNFLAGGED = MTG_UNFLAGGED.top.level;

/** The guide's reasons, in the order its precon spread names them when their counts tie. */
const REASONS = {
  gameChangers: "A Game Changer",
  twoCard: "A two-card combo",
  combo: `A combo Commander Spellbook rates Bracket ${PAST_UNFLAGGED + 1} or higher`,
  landDenial: "Mass land denial",
  extraTurns: "An extra-turn card",
} as const;

/**
 * What puts a read past Battlecruiser — `mtgBrackets.guide.reasons` (the guide's
 * precon spread): each kind of evidence the read found above the unflagged
 * pair, once, in REASONS' order. A two-card combo is the one whose top rule
 * is Wizards' (`BRACKET_SOURCES.twoCard`); a combo past Battlecruiser for any other
 * rule was rated by Commander Spellbook. Extra turns alone never get past
 * Battlecruiser without an answer, so that reason only speaks if
 * a reviewed ruleset ever moves them.
 */
export function mtgBracketReasons(read: BracketRead): string[] {
  const found = new Set<string>();
  for (const f of read.factors) {
    if (f.atLeast === null || f.atLeast <= PAST_UNFLAGGED) continue;
    if (f.id === "game-changers" || f.id === "permanent-fast-mana") found.add(REASONS.gameChangers);
    else if (f.id === "land-denial") found.add(REASONS.landDenial);
    else if (f.id === "extra-turns") found.add(REASONS.extraTurns);
    else if (f.combo !== undefined) {
      found.add(f.source === BRACKET_SOURCES.twoCard ? REASONS.twoCard : REASONS.combo);
    }
  }
  return Object.values(REASONS).filter((r) => found.has(r));
}

/**
 * `mtgBrackets.guide` (BRACKETS-PAGE): the levels, the note and the list
 * from ./bracket-guide.ts; from here the read's own assumption lines (the
 * same function every read calls, so the page and the Why sheet never
 * disagree) and its reasons.
 */
export const mtgBracketGuide: BracketGuideMeta = {
  ...MTG_BRACKET_GUIDE,
  assumptions: (freshness) => assumptionsFor(freshness?.feeds.gameChangers?.asOf ?? null),
  reasons: mtgBracketReasons,
};

/** The Magic adapter's `brackets` declaration (Y3b; the line and the sheet's links, Y4a). */
export const mtgBrackets: BracketsMeta<MtgAttrs> = {
  noun: "bracket",
  levels: LEVELS.map(({ level, name }) => ({ level, name })),
  ruleset: READ_RULESET,
  questions: MTG_BRACKET_QUESTIONS,
  exceptionsHint: "e.g. one thematic Game Changer, ask me",
  freshnessSources: ["scryfall", "spellbook"],
  freshness: mtgBracketFreshness,
  assess: assessBracket,
  line: mtgBracketLine,
  bands: mtgBracketBands,
  table: mtgBracketTable,
  tableNote: MTG_TABLE_NOTE,
  links: MTG_BRACKET_LINKS,
  flagPaths: MTG_BRACKET_FLAG_PATHS,
  impact: mtgBracketImpact,
  shellNotes: mtgShellNotes,
  // AUTOFILL-REACH: what Autofill brought in to show the target, and what it is still short.
  reachNotes: mtgReachNotes,
  // BRACKET-FIT: what each conflict needs out of the list (the "Swap to fit" sheet's planner).
  fixes: mtgBracketFixes,
  // BRACKET-UP: what carries the read up to a target (the "Upgrade toward" sheet's lead).
  toward: mtgBracketToward,
  comboBadge: mtgComboBadge,
  // BRACKET-SPEED: the three speed facts beside the read, never in it (./speed.ts).
  speed: mtgBracketSpeed,
  // BRACKETS-PAGE: the public /brackets page's words (./bracket-guide.ts and above).
  guide: mtgBracketGuide,
};
