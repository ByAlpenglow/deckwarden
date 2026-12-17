# Commander review for December 14, 2026

## Format legality

[The December announcement](https://magic.wizards.com/en/news/announcements/commander-banned-and-restricted-december-14-2026) returned Griselbrand and Sylvan Primordial to Commander. Both are Game Changers. Griselbrand can lead a deck. Sylvan Primordial can go in the main deck when its color identity fits. Mana Crypt and Jeweled Lotus remain banned.

Use the Commander section of the [official banned list](https://magic.wizards.com/en/banned-restricted-list). Other formats have different lists. [Lutri’s February ruling](https://magic.wizards.com/en/news/announcements/commander-banned-and-restricted-february-9-2026) allows the command zone and main deck while prohibiting Lutri as a companion. Deckwarden does not model a companion slot.

The import takes `legalities.commander` from Scryfall and closes superseded exceptions. Current status changes at ingest. The history records when Deckwarden observed a change. Never override a future ban using this review.

## Default bracket guidance

The [December bracket update](https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026) and [Commander format page](https://magic.wizards.com/en/formats/commander) describe a pregame discussion. Setup is an estimate of how long players have before a loss. A table can agree on bracket exceptions. Commander legality applies at all five levels.

| Bracket | Game Changers | Of those, Permanent Fast Mana | Planned two-card combos | Planned extra turns | Mass land denial | Setup |
| --- | ---: | ---: | --- | --- | --- | --- |
| 1 Exhibition | 0 | 0 | None | At most one | No | About 9 turns |
| 2 Battlecruiser | 0 | 0 | None | At most one | No | About 8 turns |
| 3 Clash | 3 max | 0 | None | At most one | No | About 7 turns |
| 4 High-Power | 6 max | 3 max | Allowed | Unrestricted | No | About 5 turns |
| 5 Unlimited | Unrestricted | Unrestricted | Allowed | Unrestricted | Yes | No estimate |

A player who aims to win as quickly as possible can select Unlimited without playing cEDH. Brackets 1 through 3 exclude planned two-card combos even late in a game. A single card can produce multiple extra turns if the deck plans to reuse it. Accidental interactions and opponents’ cards can create unplanned results. The review asks about intent and distinguishes it from what the list alone establishes.

### Game Changer changes

- Added Griselbrand, Sylvan Primordial, Demonic Consultation, Tainted Pact, Entomb, Displacer Kitten, Mana Drain, Gemstone Caverns, Mox Amber and Mox Opal.
- Removed Biorhythm, Coalition Victory, Consecrated Sphinx and Panoptic Mirror. All four remain legal.
- The 59 entries split into 17 Disruption, 15 Tutors, 11 Resource Advantage, 12 Permanent Fast Mana and 4 Combo Pieces. Only Permanent Fast Mana has an additional limit. Sol Ring counts against neither limit.
- [The reviewed mapping](src/lib/games/mtg/game-changers.ts) lists every Oracle ID and name. Different printings use the same identity. Membership follows the imported flag.

### Deckwarden estimates

Only the command zone and main deck contribute. Commander Spellbook identifies possible combos. Deckwarden counts a commander as a piece, asks about intent for relevant pairs and uses Spellbook estimates for other interactions. An incomplete template still needs player confirmation. Scryfall Tagger supplies possible extra turns and land denial. Review ambiguous land denial with the player. Speed metrics and the turn-seven pace question are estimates. These tools can miss interactions.

The [Tagger review](data/mtg/tagger-overrides.json) compares nine newly tagged cards with Wizards’ [definition of land denial](https://magic.wizards.com/en/news/announcements/introducing-commander-brackets-beta) and the December limits. Deckwarden treats Destructive Force, Hall of Gemstone and Sway of the Stars as affecting the whole table. Burning of Xinye, Freyalise’s Radiance, Nicol Bolas, Planeswalker, Number Crunch, Pox and Rakdos the Defiler require judgment about conditions, targeting or repetition. These classifications are Deckwarden estimates. A ban or card-pool exclusion still takes precedence.

Ruleset version 2 prompts owners to review older answers. Questions about intended combos and multiple turns use new IDs so a previous answer about timing or chaining cannot silently confirm or dismiss the plan.

## Verification and future review

On December 16, 2026, the [Scryfall default cards feed](https://scryfall.com/docs/api/bulk-data) from 22:06 UTC yielded 114,638 accepted printings and 36,867 distinct identities. The [Commander bans](https://scryfall.com/search?q=banned%3Acommander) matched 40 individual bans plus 25 conspiracies, 9 ante cards and 7 cards covered by the offensive-content exclusion. All [59 Game Changers](https://scryfall.com/search?q=is%3Agamechanger) matched the official list and categories.

For a new announcement, compare the Commander section and all five categories against fresh data. Review the Oracle IDs, changes to the level table, date, version, count and sorted-ID fingerprint together. The nightly check also detects category changes that leave membership intact. When a new import disagrees with this review, the guide and deck checker warn that review is pending.

Run `pnpm ruleset:watch` after a successful development ingest, then `pnpm check` and `pnpm build`. The next scheduled panel check-in is March 8, 2027, according to the [December announcement](https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026).
