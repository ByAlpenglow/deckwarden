/**
 * The bracket line's and the Why sheet's own words (Y4a, WAVE4 D0 and D5) —
 * core's, beside the adapter's (the read's sentences and its line). One
 * table, so D0's copy guard (copy.test.ts) reads every string: none says
 * "approve" (the Warden's word stays legality-only) and none names a
 * Commander Spellbook tag (bracket numbers lead). Game-agnostic: the noun
 * and the level names come off the adapter's `brackets` declaration.
 *
 * Y4b adds the player's side: Your target, the conflict callout, the table
 * exceptions, How it plays, the answers, and "Rules changed since you
 * answered". Y6a adds goals in Suggestions: the goals line ("Your goals:
 * Bracket 2 (Core), ≤ $5 a card" and Change), the hidden count, the saved
 * budget. Y6b adds the Combo Radar's "above your target". BRACKET-SPEED
 * adds the speed block's heading and its sentence; the facts themselves
 * are the adapter's words (they name card kinds). DECK-PREVIEW-BRACKET adds
 * the Share dialog's line: what link previews say about the bracket. LATER
 * row 306 makes Your target's note say where else the target shows.
 * TARGET-CHANGES adds the callout a pick of Your target pops in: what the
 * pick did, first that the cards didn't change; the rows it quotes are the
 * adapter's guide rows, and the tools it names are core's own. BRACKET-FIT
 * adds the conflict callout's "Swap to fit" door and its sheet: the rows,
 * why a card stays, the after-line (the read's own sentences follow it) and
 * the price of the cards coming in; the role labels it quotes are the
 * adapter's. BRACKET-UP adds Your target's "Below your target" box, its
 * "Upgrade toward" door and that sheet: the rows, the chooser, the
 * after-line in the level's own words (the read's sentences follow it),
 * and where the rest of the way is the player's call; the bucket names and
 * the reasons a card would sit above the target are the adapter's.
 * AUTOFILL-TARGET adds the Autofill sheet's choice of Your target: what Add
 * will do to the deck's target, the after-line over the list Add would
 * build ("With these added…", the read's sentences after it when something
 * is above the choice), and where a shell short of its target goes next.
 */
import type { BracketsMeta } from "@/lib/games/types";

/** The conflict callout's heading, which the target-change callout points at. */
const ABOVE_TARGET = "Above your target";
/** The optional block of the player's answers, which the upgrade's after-line points at. */
const HOW_IT_PLAYS = "How it plays";
/** The open questions' block, which Below your target points at. */
const YOUR_CALL = "Your call";
/** The bracket line's door to the Why sheet, which the Autofill sheet's after-line points at. */
const WHY = "Why?";

/**
 * "1 thing", "3 things": the read's conflicts, counted in the words the
 * conflict callout uses for them ("These put the deck above it").
 */
const things = (n: number) => `${n} ${n === 1 ? "thing" : "things"}`;

/** "Suggestions", "Suggestions and Autofill", "Suggestions, Autofill and Swap Lab". */
function andList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Clauses joined by ", and ", capitalized, with a period; "" with none. */
function sentence(clauses: readonly (string | null)[]): string {
  const said = clauses.filter((c): c is string => c !== null);
  if (said.length === 0) return "";
  const text = said.join(", and ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

export const BRACKET_COPY = {
  /** D5's loading line: text, no spinner. */
  checking: "Checking combos…",
  /** D5's failure line, before its Retry. */
  failed: "Couldn't check combos",
  retry: "Retry",
  why: WHY,
  sheetTitle: (noun: string) => `Why this ${noun}?`,
  cardsShow: "What the cards show",
  readAssumes: "What this read assumes",
  draftNote: "The list isn't finished. This is what the cards show so far.",
  nothingFound: (noun: string) => `Nothing in this list raises the ${noun}.`,
  yourCall: YOUR_CALL,
  yourCallLead: "The list can't answer these. You and your table can.",
  /** A question's "yes", in the level's own words: "If yes, it's at least Bracket 4 (Optimized)." */
  ifYes: (level: string) => `If yes, it's at least ${level}.`,
  couldntCheck: "Couldn't check",
  howItWorks: "How it works",
  pieces: (n: number) => `${n} ${n === 1 ? "card" : "cards"}`,
  /** "Wizards' Commander Brackets, as of Feb 9, 2026". */
  rules: (label: string, date: string) => `${label}, as of ${date}`,
  /** The Commander Spellbook credit, in the sheet's words. */
  combosCredit: (source: string) => `Combos and their ratings from ${source}`,

  // Y4b (WAVE4 D5) — what the player says, beside what the cards show.
  yourTarget: "Your target",
  notSet: "Not set",
  /** The conflict callout: the findings above the declared target, each with its reason. */
  aboveTarget: ABOVE_TARGET,
  /** "Your target is Bracket 2 (Core). These put the deck above it:" */
  aboveTargetLead: (level: string) => `Your target is ${level}. These put the deck above it:`,
  exceptions: "Table exceptions",
  /**
   * Where the target block shows (LATER row 306): all of it on the share page
   * (the deck wire's public goals, Y5), and the target alone on the deck's
   * tile wherever it is listed and in its link previews ("Bracket 3
   * (declared)", Y5). A private deck's preview is the generic image, so
   * `previews` is false there and the note leaves them out.
   */
  targetShown: (previews: boolean) =>
    previews
      ? "Shown on your share page. Your target also shows in link previews and where the deck is listed."
      : "Shown on your share page. Your target also shows where the deck is listed.",
  howItPlays: HOW_IT_PLAYS,
  howItPlaysLead: "Optional: answer what you know. An answer can only raise the read.",
  /** "2 answered" — beside the collapsed How it plays. */
  answered: (n: number) => `${n} answered`,
  yourAnswer: "Your answer",
  yes: "Yes",
  no: "No",
  unsure: "Not sure",
  answersShown: "Answers that change the read are shown on your share page.",
  /** D5's words: answers given under an older ruleset. */
  rulesChanged: "Rules changed since you answered",
  rulesChangedLead:
    "Your answers still count. Check them against the new rules, or keep them as they are.",
  keepAnswers: "Keep my answers",

  // Y5 (WAVE4 D6) — the share page: "At the table" and what the owner copies.
  atTheTable: "At the table",
  copyForTable: "Copy for the table",
  /** The Copy menu's status once the summary is on the clipboard. */
  copiedForTable: "Copied for the table",
  /** A read-only answer in the visitor's Why sheet. */
  ownersAnswer: "The owner's answer",
  /** An answered question in the copied text: "Owner's call: Do these extra turns chain? No". */
  ownersCall: "Owner's call",
  exceptionsOwner: "Exceptions (owner)",
  /** The owner's description, never generated (D6's plan line). */
  planOwner: "Plan (owner)",
  /** "checked Oct 5, 2026" — when the read's evidence was read. */
  checked: (date: string) => `checked ${date}`,

  // Y6a (WAVE4 D7) — goals in Suggestions and atop the Why sheet.
  /** Before the goals: "Your goals: Bracket 2 (Core), ≤ $5 a card". */
  goalsLead: "Your goals:",
  /** The goals line's action — the Why sheet at Your target (the Share dialog's too, with a target). */
  changeGoals: "Change",
  /** No target and no budget (LATER row 175's door): "No bracket target yet" and "Set one". */
  noTarget: (noun: string) => `No ${noun} target yet`,
  setTarget: "Set one",
  /** "3 hidden by your goals" — the cards the goals took out of the list. */
  hiddenByGoals: (n: number) => `${n} hidden by your goals`,
  showHidden: "Show",
  hideHidden: "Hide",
  saveBudget: "Save as this deck's budget",
  /** The one-away combo scan stopped at its cap, so the goals didn't see every combo. */
  combosCapped:
    "Combo checks stopped at the most popular combos near this deck. Rarer ones weren't checked against your goals.",

  // Y6b (WAVE4 D7) — the Combo Radar's badges, beside the adapter's words.
  /** After a combo's badge when either of its levels is above the deck's target. */
  aboveTargetInline: "above your target",

  // BRACKET-SPEED (DECKCHECK-STUDY §2.2 and §2.3) — the speed block in the sheet.
  /** The block's heading; its rows are the adapter's words (the facts name card kinds). */
  speed: "How fast it looks",
  /**
   * The block's one sentence, agreeing with the read's assumption line
   * ("Tutors and fast mana don't change the read"): "These show how fast
   * the list looks. They don't change the bracket."
   */
  speedNote: (noun: string) => `These show how fast the list looks. They don't change the ${noun}.`,

  // DECK-PREVIEW-BRACKET (DECKCHECK-STUDY §2.4) — the Share dialog's line: what
  // the deck's link preview says about the bracket, in the image's own words.
  /** "Link previews show Bracket 3 (declared)." — the declared label the unfurl draws. */
  previewShows: (declared: string) => `Link previews show ${declared}.`,
  /** No target: the unfurl says nothing about the bracket. */
  previewShowsNone: (noun: string) => `Link previews show no ${noun}.`,
  /** The line's action without a target (with one, `changeGoals`): the Why sheet at Your target. */
  declare: (noun: string) => `Declare a ${noun}`,

  // TARGET-CHANGES (the owner's ask of 2026-10-24) — the callout under Your
  // target's choice: what one pick did, starting with what it didn't do.
  /** A target where there was none: "Target set: Bracket 3 (Upgraded)". */
  targetSet: (level: string) => `Target set: ${level}`,
  /** "Target changed from Bracket 2 to Bracket 3", "to" between them (U9's range word). */
  targetChanged: (from: string, to: string) => `Target changed from ${from} to ${to}`,
  targetCleared: "Target cleared",
  /** Always the callout's first line: a target never edits the list. */
  cardsUnchanged: "Your cards didn't change.",
  /** The polite status, kept short: the title and the first line, never the whole callout. */
  changeStatus: (title: string) => `${title}. Your cards didn't change.`,
  /**
   * The list against the new target, from the read the sheet renders, and
   * (`was`) the count at the old one when it moved: "Nothing in the list
   * puts the deck above it (before, 3 did).", "2 things in the list put the
   * deck above it. See Above your target below."
   */
  aboveNow: (n: number, was: number | null) => {
    const before = was === null ? "" : ` (before, ${was === 0 ? "none" : was} did)`;
    return n === 0
      ? `Nothing in the list puts the deck above it${before}.`
      : `${things(n)} in the list ${n === 1 ? "puts" : "put"} the deck above it${before}. See ${ABOVE_TARGET} below.`;
  },
  /** Cleared, when something was above the old target: "Nothing is marked above a target now (before, 3 things were)." */
  aboveCleared: (was: number) =>
    `Nothing is marked above a target now (before, ${was === 1 ? "1 thing was" : `${things(was)} were`}).`,
  /** Before a newly set target's rows: "What Bracket 3 allows:". */
  allowsLead: (level: string) => `What ${level} allows:`,
  /** Before a changed target's rows, only the ones that differ: "Where Bracket 3 differs from Bracket 2:". */
  differsLead: (to: string, from: string) => `Where ${to} differs from ${from}:`,
  /** After a row's new value, the old level's, verbatim: "Game Changers: Up to three (was None)". */
  was: (value: string) => `(was ${value})`,
  /**
   * The tools that follow a target, by the names the editor shows them
   * under: the Suggestions tab, More's "Autofill…", the Card tab's
   * Alternatives (Swap Lab, with its Swap… doors), the Combos tab (the
   * Combo Radar).
   */
  toolSuggestions: "Suggestions",
  toolAutofill: "Autofill",
  toolSwap: "Alternatives",
  toolCombos: "Combos tab",
  /**
   * What the tools the game declares do with the target: "Suggestions,
   * Autofill and Alternatives leave out cards above it, and the Combos tab
   * marks combos above it." `combos` is the Combos tab's name, or null.
   */
  toolsFollow: (cards: readonly string[], combos: string | null) =>
    sentence([
      cards.length > 0
        ? `${andList(cards)} ${cards.length === 1 ? "leaves" : "leave"} out cards above it`
        : null,
      combos ? `the ${combos} marks combos above it` : null,
    ]),
  /** Cleared: "Suggestions, Autofill and Alternatives stop leaving out cards for a target, and the Combos tab stops marking combos above one." */
  toolsStop: (cards: readonly string[], combos: string | null) =>
    sentence([
      cards.length > 0
        ? `${andList(cards)} ${cards.length === 1 ? "stops" : "stop"} leaving out cards for a target`
        : null,
      combos
        ? `the ${combos} stops marking combos above ${cards.length > 0 ? "one" : "a target"}`
        : null,
    ]),
  /**
   * Where a set or changed target shows, by `targetShown`'s rule (link
   * previews only when they draw it, never for a private deck), in the
   * present tense: an already-posted preview keeps its picture.
   */
  targetShowsAt: (level: string, previews: boolean) =>
    previews
      ? `${level} shows on your share page, in link previews and where the deck is listed.`
      : `${level} shows on your share page and where the deck is listed.`,
  /** Cleared, by the same rule: "No target shows on your share page or where the deck is listed." */
  targetShowsNone: (previews: boolean) =>
    previews
      ? "No target shows on your share page, in link previews or where the deck is listed."
      : "No target shows on your share page or where the deck is listed.",
  /** Puts the previous target back; answers and exceptions stay as they are. */
  undo: "Undo",
  /** The callout's own close ("Close" is the sheet's). */
  dismiss: "Dismiss",

  // BRACKET-FIT (the owner's ask of 2026-10-24) — the conflict callout's door
  // and the "Swap to fit" sheet: the fewest swaps that bring the deck to its
  // target, each card out for one that shares its job, reviewed, and checked
  // by the read of the list after them.
  /** The callout's door: "Swap to fit Bracket 2…". */
  fitDoor: (level: string) => `Swap to fit ${level}…`,
  /** The sheet's title: "Swap to fit Bracket 2". */
  fitTitle: (level: string) => `Swap to fit ${level}`,
  fitLead:
    "Swaps the fewest cards that put the deck above your target, each for a card that shares its job. Check the swaps you want.",
  /** The lead when no card a fix names can be swapped (the door shows anyway): the reasons follow. */
  fitNothing: (level: string) =>
    `None of the cards that put the deck above ${level} can be swapped here, but you can still remove or replace them yourself.`,
  /** The footer's one button then: nothing to apply, only to close. */
  fitDone: "Done",
  /** A row's check, before the card's name: "Swap Rhystic Study". */
  fitSwap: "Swap",
  /** A row's choices: "Instead of Rhystic Study". */
  fitInsteadOf: (name: string) => `Instead of ${name}`,
  /** An option with no known price, where its price would be. */
  fitNoPrice: "no price yet",
  /** What an option shares with the card going out, in the adapter's role labels: "Both: card draw". */
  fitShares: (labels: readonly string[]) => `Both: ${labels.join(", ")}`,
  /** An option already coming in for another card going out: "Coming in for Cyclonic Rift." */
  fitComingFor: (name: string) => `Coming in for ${name}.`,
  /** A fix that needs one card: another of its cards to swap instead. */
  fitInstead: (name: string) => `Swap ${name} instead`,
  /** A conflict a card listed above takes care of as well. */
  fitAlso: (name: string) => `Swapping ${name} takes care of this too.`,
  /** "Finding alternatives for 3 more cards…" */
  fitAsking: (n: number) => `Finding alternatives for ${n} more ${n === 1 ? "card" : "cards"}…`,
  /** Past the ask limit: what it didn't ask about, and what to do. */
  fitNotLooked: (n: number) =>
    `Didn't look at ${n} more ${n === 1 ? "card" : "cards"}. Swap these first, then open this again for more.`,
  /** The last block: what the swaps leave above the target. */
  fitLeft: "What swaps can't fix",
  /** Why part of a fix stays, one sentence per reason, naming its cards. */
  fitStaysCommander: (names: readonly string[], noun: string) =>
    `${andList(names)} ${names.length === 1 ? "is" : "are"} your ${noun.toLowerCase()}${names.length === 1 ? "" : "s"}, so ${stays(names)}.`,
  fitStaysNotOffered: (names: readonly string[]) =>
    `Alternatives aren't offered for ${andList(names)}, so ${stays(names)}.`,
  fitStaysCopies: (name: string, copies: number) =>
    `The list runs ${copies} copies of ${name}, and a swap takes one, so it stays.`,
  fitStaysNoRoles: (names: readonly string[]) =>
    `${andList(names)} ${names.length === 1 ? "has" : "have"} no community roles yet, so nothing is known to share ${names.length === 1 ? "its" : "their"} job.`,
  fitStaysNone: (names: readonly string[]) =>
    `No alternative under your goals for ${andList(names)}, so ${stays(names)}.`,
  fitStaysKept: (names: readonly string[]) => `You're keeping ${andList(names)}.`,
  fitStaysNotAsked: (names: readonly string[]) =>
    `${andList(names)} ${names.length === 1 ? "wasn't" : "weren't"} looked at, so ${stays(names)}.`,
  /** The footer, only when the read of the list after the swaps finds nothing above the target. */
  fitAfterFits: (level: string) =>
    `After these swaps, nothing in the list puts the deck above ${level}.`,
  /** The footer otherwise, before the read's own sentences. */
  fitAfterStill: (level: string) => `After these swaps, these still put the deck above ${level}:`,
  /** The verdict a screen reader hears for a miss: a whole sentence (the list stays on screen). */
  fitAfterStillCount: (n: number, level: string) =>
    `After these swaps, ${things(n)} still ${n === 1 ? "puts" : "put"} the deck above ${level}.`,
  fitAfterChecking: "Checking the list after these swaps…",
  fitAfterFailed: "Couldn't check combos for the list after these swaps.",
  /**
   * What the cards coming in cost: their cheapest printings, the ones you
   * own left out, the ones without a price counted beside the sum.
   */
  fitCost: (usd: number, owned: number, unpriced: number, total: number) => {
    if (owned >= total) return "You own every card coming in.";
    const toBuy = total - owned;
    if (unpriced >= toBuy) {
      return `No price is known for the ${toBuy === 1 ? "card" : `${toBuy} cards`} coming in${owned > 0 ? " that you don't own" : ""}.`;
    }
    // Upgrades run past $1,000 (BRACKET-UP): grouped the way the ownership line groups them.
    const price = usd.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const head = `The cards coming in cost $${price}${owned > 0 ? `, not counting the ${owned} you own` : ""}.`;
    return unpriced > 0
      ? `${head} ${unpriced} more ${unpriced === 1 ? "has" : "have"} no price yet.`
      : head;
  },
  /** The credit before its linked source (the role tags' own page). */
  fitCredit: "Alternatives share a job by community tags on",
  fitPrices: "Prices are each card's cheapest printing.",
  cancel: "Cancel",

  // BRACKET-UP (the owner's ask of 2026-10-27) — Your target's box when the
  // target is above what the cards show, its door, and the "Upgrade toward"
  // sheet: the Suggestions list in, each card for the weakest card at its
  // cost, reviewed, and checked by the read of the list after the swaps.
  /** Your target's box when the target is above the read's floor. */
  belowTarget: "Below your target",
  /** "Your target is Bracket 4 (Optimized)." Where the cards stand follows. */
  belowTargetLead: (target: string) => `Your target is ${target}.`,
  /** Where the cards stand: "The cards show at least Bracket 2 (Core)." */
  upCardsShow: (level: string) => `The cards show at least ${level}.`,
  /** Answers raised it: "The cards and your answers say Bracket 3 (Upgraded)." */
  upAnswersSay: (level: string) => `The cards and your answers say ${level}.`,
  /** An open call could raise the read: after where the cards stand. */
  upCallCanRaise: `An answer under ${YOUR_CALL} can raise it.`,
  /** Nothing flagged but an open call (possible land denial): where the cards stand, in one sentence. */
  upNothingUnlessCall: (noun: string) =>
    `Nothing in this list raises the ${noun} unless an answer under ${YOUR_CALL} does.`,
  /** The box's door: "Upgrade toward Bracket 4…". */
  upDoor: (level: string) => `Upgrade toward ${level}…`,
  /** The sheet's title: "Upgrade toward Bracket 4". */
  upTitle: (level: string) => `Upgrade toward ${level}`,
  upLead:
    "Brings in your Suggestions, each for the weakest card it can replace, at the same cost when there is one. Check the swaps you want.",
  /** Total count is one way to reach a target. These are limits, never quotas. */
  upPowerFirst: (one: string, many: string, level: string, more: number, found: number) => {
    const route = `To reach ${level} by total count, add ${more === 1 ? one : `${more} more ${many}`}`;
    return found >= more ? `${route}.` : `${route}. Your Suggestions hold ${found || "none"}.`;
  },
  /** A lead row's line: "Counts toward Bracket 4 (Optimized) as a Game Changer." */
  upCounts: (level: string, one: string) => `Counts toward ${level} as ${one}.`,
  upAsking: "Finding suggestions…",
  /** The Suggestions panel's own words for a 429. */
  upLimited: "Suggestions are rate-limited for a moment. Try again shortly.",
  upFailed: "Couldn't load suggestions.",
  /** Nothing came back: nothing to swap, only to close (`fitDone`). */
  upNone: "No suggestions fit your goals right now.",
  /** Rows whose name resolved to another card (the id guard) are left out, and said. */
  upDropped: (n: number) =>
    `${n} ${n === 1 ? "suggestion" : "suggestions"} couldn't load, so ${n === 1 ? "it's" : "they're"} left out.`,
  /** A row's check, by its card: "Swap in Arcane Signet". */
  upSwapIn: (name: string) => `Swap in ${name}`,
  /** Before a row's chooser, the card going out. */
  upReplaces: "Replaces",
  /** The chooser's name: "Card to cut for Arcane Signet". */
  upCutFor: (name: string) => `Card to cut for ${name}`,
  /** The chooser with no card in it yet. */
  upChoose: "Choose a card to cut",
  /** The chooser's first group, in the adapter's bucket words: "At mana value 3". */
  upAt: (bucket: string) => `At ${bucket}`,
  upOthers: "Other cards",
  /** A card another row takes out: "Mind Stone (out for Arcane Signet)". */
  upOutFor: (name: string, forName: string) => `${name} (out for ${forName})`,
  /** Nothing left to cut at the card's cost: the weakest card left goes, and the row says so. */
  upElsewhere: (bucket: string) =>
    `No suggested cut at ${bucket}, so the weakest card at another cost goes.`,
  /** No ordinary cut left anywhere, in Swap in's words. */
  upNoCut: "No suggested cut is left. Choose the card to cut.",
  /** The footer, from the read of the list after the swaps: "After these swaps, the cards show at least Bracket 3 (Upgraded)." */
  upAfter: (level: string) => `After these swaps, the cards show at least ${level}.`,
  upAfterAnswers: (level: string) => `After these swaps, the cards and your answers say ${level}.`,
  upAfterNothing: (noun: string) => `After these swaps, nothing in the list raises the ${noun}.`,
  /** Only when that read reaches the target. */
  upReached: "That's your target.",
  /** Short of the target: a list proves a floor, and the rest is the player's answer. */
  upFloor: (level: string) =>
    `Cards can only show a floor. If the deck plays at ${level}, say so under ${HOW_IT_PLAYS}.`,
  /** A card coming in (or two together) puts the list above the target; the read's sentences follow. */
  upAfterAbove: (level: string) => `After these swaps, these put the deck above ${level}:`,
  /** The verdict a screen reader hears then, a whole sentence. */
  upAfterAboveCount: (n: number, level: string) =>
    `After these swaps, ${things(n)} ${n === 1 ? "puts" : "put"} the deck above ${level}.`,

  // AUTOFILL-TARGET (the owner's note of 2026-11-15: "the option to set your
  // desired bracket as you click the autofill a starter shell button") — the
  // Autofill sheet's own choice of Your target: what Add will do to the
  // deck's target, the read of the list Add would build, where a shell short
  // of its target goes next, and the toast's second line.
  /** Under the choice, only when Add would move the deck's target: "Adding these cards sets this deck's target to Bracket 2 (Core)." */
  autofillSets: (level: string) => `Adding these cards sets this deck's target to ${level}.`,
  /** "…changes this deck's target from Bracket 2 to Bracket 3.", "to" between them (U9's range word). */
  autofillChanges: (from: string, to: string) =>
    `Adding these cards changes this deck's target from ${from} to ${to}.`,
  /** The choice back on Not set, on a deck that has a target. */
  autofillClears: "Adding these cards clears this deck's target.",
  /**
   * After a set or changed target: where a target shows, by `targetShown`'s
   * rule (link previews only when they draw it), said of any target: this
   * one isn't the deck's until the cards are added.
   */
  autofillTargetShows: (previews: boolean) =>
    previews
      ? "A target shows on your share page, in link previews and where the deck is listed."
      : "A target shows on your share page and where the deck is listed.",
  /** The after-line, from the read of the list Add would build: "With these added, the cards show at least Bracket 3 (Upgraded)." */
  autofillAfter: (level: string) => `With these added, the cards show at least ${level}.`,
  autofillAfterAnswers: (level: string) =>
    `With these added, the cards and your answers say ${level}.`,
  autofillAfterNothing: (noun: string) =>
    `With these added, nothing in the list raises the ${noun}.`,
  /**
   * A list nothing flags, under a target the read can't tell from the level
   * below it (the adapter's bands): the target named, never claimed as
   * shown. "With these added, nothing in the list goes past Bracket 2 (Core)."
   */
  autofillAfterWithin: (level: string) =>
    `With these added, nothing in the list goes past ${level}.`,
  /** The commander, a kept card or a pinned combo above the choice; the read's sentences follow. */
  autofillAfterAbove: (level: string) => `With these added, these put the deck above ${level}:`,
  /** The verdict a screen reader hears then, a whole sentence. */
  autofillAfterAboveCount: (n: number, level: string) =>
    `With these added, ${things(n)} ${n === 1 ? "puts" : "put"} the deck above ${level}.`,
  /**
   * A read with something left open (a call that is the player's, a list
   * short of the format's size, a card that isn't legal, a source it
   * couldn't check): before the deck's own line, quoted as the adapter says
   * it. "With these added, the deck's bracket line says:"
   */
  autofillAfterLine: (noun: string) => `With these added, the deck's ${noun} line says:`,
  autofillAfterChecking: "Checking the list with these added…",
  autofillAfterFailed: "Couldn't check combos for the list with these added.",
  /**
   * Short of the target, where more of the cards the adapter counts would
   * show it (AUTOFILL-REACH: Autofill builds up to a target, so a shell is
   * short only where it ran out): "Autofill had no more Game Changers to
   * bring in." (`many` is the adapter's word for the cards that count.)
   */
  autofillBelowShort: (many: string) => `Autofill had no more ${many} to bring in.`,
  /** After it, when the editor has the door: "Once these are in, Why? offers Upgrade toward Bracket 4." (`door` is the sheet's own title.) */
  autofillBelowUpgrade: (door: string) => `Once these are in, ${WHY} offers ${door}.`,
  /** Short of a target no count of cards shows (the top level): the rest is the player's answer. */
  autofillBelowFloor: (level: string) =>
    `Cards can only show a floor. Once these are in, ${WHY} has ${HOW_IT_PLAYS}, where you can say the deck plays at ${level}.`,
  /** The toast's second line when Add moved the target: its Undo is the list's alone. */
  autofillUndoKeeps: "Undo takes the cards back, not the target.",
} as const;

/** "it stays", "they stay". */
function stays(names: readonly string[]): string {
  return names.length === 1 ? "it stays" : "they stay";
}

/**
 * The goals line's parts (Y6a): the target in the level's own words, then
 * the per-card budget's label — "Bracket 2 (Core)", "≤ $5 a card". Empty
 * when neither is set. Y8: then the deck total's phrase when one is set
 * ("est. $212 of your $150", built by the caller — a price, not a bracket
 * word, so it stays out of this table and its guard).
 */
export function goalsParts(
  brackets: Pick<BracketsMeta, "noun" | "levels"> | undefined,
  goals: { targetLevel?: number; budget?: { perCardUsd?: number; totalUsd?: number } } | null,
  budgetLabel: (perCardUsd: number) => string,
  totalLabel?: (totalUsd: number) => string,
): string[] {
  const parts: string[] = [];
  if (brackets && goals?.targetLevel !== undefined) {
    parts.push(levelLabel(brackets, goals.targetLevel));
  }
  if (goals?.budget?.perCardUsd !== undefined) parts.push(budgetLabel(goals.budget.perCardUsd));
  if (totalLabel && goals?.budget?.totalUsd !== undefined) {
    parts.push(totalLabel(goals.budget.totalUsd));
  }
  return parts;
}

/** Not set's value in Your target's choice. */
export const NO_TARGET = "none";

/**
 * Your target's options, wherever it is chosen (the Why sheet, and since
 * AUTOFILL-TARGET the Autofill sheet): the levels by their numbers, then
 * Not set.
 */
export function targetChoices(
  brackets: Pick<BracketsMeta, "levels">,
): { value: string; label: string }[] {
  return [
    ...brackets.levels.map((l) => ({ value: String(l.level), label: String(l.level) })),
    { value: NO_TARGET, label: BRACKET_COPY.notSet },
  ];
}

/** "Bracket" — the adapter's noun, capitalized (the /precons filter's label, LATER row 151). */
export function nounLabel(brackets: Pick<BracketsMeta, "noun">): string {
  return brackets.noun.charAt(0).toUpperCase() + brackets.noun.slice(1);
}

/**
 * "Bracket 3 (declared)" — the owner's target on tiles and unfurls (Y5,
 * D6): declared, never computed, and said so. DECK-PREVIEW-BRACKET: the
 * Share dialog quotes it, so the dialog and the image say the same words.
 */
export function declaredLabel(brackets: Pick<BracketsMeta, "noun">, level: number): string {
  return `${nounLabel(brackets)} ${level} (declared)`;
}

/** "Bracket 3": the adapter's noun, capitalized, and the level's number (TARGET-CHANGES' short form). */
export function levelNumberLabel(brackets: Pick<BracketsMeta, "noun">, level: number): string {
  return `${nounLabel(brackets)} ${level}`;
}

/** "Bracket 3 (Upgraded)" — the adapter's noun, capitalized, and the level's name. */
export function levelLabel(brackets: Pick<BracketsMeta, "noun" | "levels">, level: number): string {
  const noun = nounLabel(brackets);
  const name = brackets.levels.find((l) => l.level === level)?.name;
  return name ? `${noun} ${level} (${name})` : `${noun} ${level}`;
}

/**
 * "Feb 9, 2026" — pinned to UTC, like every date a client component
 * renders (server and client must agree). `timeZone` is for text built
 * only in the browser, on a click (Y5's Copy for the table: pasted at 9 PM
 * in Chicago, a UTC date reads as tomorrow's).
 */
export function dateLabel(iso: string, timeZone = "UTC"): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Date(t).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone,
  });
}
