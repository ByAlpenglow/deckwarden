/**
 * Reviewed against the December 14 Commander update and format page.
 * https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026
 * These are default table expectations. Commander legality is separate
 * and continues to come from each card's Commander status at ingest.
 *
 * Bump version when the guidance changes so saved answers get a review
 * prompt. Review game-changers.ts with the count and digest on each update.
 */
export type ExtraTurnRule = "one" | "any";
export type TwoCardComboRule = "none" | "any";

export interface BracketLevel {
  level: number;
  name: string;
  gameChangers: number | null;
  /** A subset of the total allowance. */
  permanentFastMana: number | null;
  landDenial: boolean;
  extraTurns: ExtraTurnRule;
  twoCardCombos: TwoCardComboRule;
  /** Approximate turns of setup before a loss. No minimum game length is enforced. */
  turns: number | null;
}

export const BRACKET_RULESET = {
  version: 2,
  asOf: "2026-12-14",
  levels: [
    {
      level: 1,
      name: "Exhibition",
      gameChangers: 0,
      permanentFastMana: 0,
      landDenial: false,
      extraTurns: "one",
      twoCardCombos: "none",
      turns: 9,
    },
    {
      level: 2,
      name: "Battlecruiser",
      gameChangers: 0,
      permanentFastMana: 0,
      landDenial: false,
      extraTurns: "one",
      twoCardCombos: "none",
      turns: 8,
    },
    {
      level: 3,
      name: "Clash",
      gameChangers: 3,
      permanentFastMana: 0,
      landDenial: false,
      extraTurns: "one",
      twoCardCombos: "none",
      turns: 7,
    },
    {
      level: 4,
      name: "High-Power",
      gameChangers: 6,
      permanentFastMana: 3,
      landDenial: false,
      extraTurns: "any",
      twoCardCombos: "any",
      turns: 5,
    },
    {
      level: 5,
      name: "Unlimited",
      gameChangers: null,
      permanentFastMana: null,
      landDenial: true,
      extraTurns: "any",
      twoCardCombos: "any",
      turns: null,
    },
  ] as const satisfies readonly BracketLevel[],
  gameChangers: {
    asOf: "2026-12-14",
    count: 59,
    /** gameChangerDigest over the 59 Oracle IDs verified in Scryfall's December 16 bulk. */
    md5: "9536d57135677ee7843e04145c3c185a",
  },
  sources: {
    brackets: "https://magic.wizards.com/en/formats/commander#brackets",
    gameChangers: "https://magic.wizards.com/en/formats/commander#gamechangers",
  },
} as const;
