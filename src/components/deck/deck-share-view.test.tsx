/**
 * The share page's artwork header (R5b — G3 / F5 / F12): the band with the
 * resolved crop and its visible credit (or the gradient alone), the name at
 * the page-title step, the leaders line through the adapter (partners in
 * `leaderIds` order), author link, format · count, the Warden legality
 * line inside the header, the actions in their pinned order; Copy decklist
 * confirming with a check that resets (and saying so when the clipboard
 * refuses); the hover / focus preview on a card name that still navigates
 * on click. X1: the signed-out Like, Bookmark and Fork prompts carry the
 * way back to this deck. U6 (WAVE5 D7, direction B): the leader's card in
 * the header (priority, the hero shadow, a validation ring with its words),
 * the two meta lines, and the heading tree (h1, then h2s, then the cost
 * groups' h3s) with no Leader block.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { factsIds, factsPath } from "@/lib/brackets/facts";
import { tableBracket } from "@/lib/brackets/table";
import { toEditorCard } from "@/lib/decks/editor-state";
import { getAdapter } from "@/lib/games/registry";
import { massEntryUrl } from "@/lib/buy/links";
import { artCredit, type CardArt } from "@/lib/cards/art";
import { COMMANDER } from "@/lib/games/mtg/formats";
import { atraxa, basicLands, card, thrasios, tymna } from "@/lib/games/mtg/test-fixtures";
import type { DeckGoals } from "@/lib/decks/goals";
import { setDeckToken } from "@/lib/decks/token-store";
import { DECK_HEADER, HERO_CARD_SHADOW } from "@/components/surface-header";
import type { BracketFreshness, CardData, CompleteCombo } from "@/lib/games/types";
import {
  COPY_RESET_MS,
  DeckShareView,
  type ShareBracketFacts,
  type ShareDeckCard,
  type ShareDeckMeta,
} from "./deck-share-view";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
}));

// The owner row / tile menu preloads the Games dialog's chunk (Y9b); load it
// here first so that preload resolves from the module cache — under a full
// run a cold import could outlive this file's environment (Y10).
await import("@/components/editor/log-game-dialog");

const commanderZone = COMMANDER.zones.find((z) => z.isLeaderZone)!.id;
const mainZone = COMMANDER.zones.find((z) => !z.isLeaderZone)!.id;

const SOL_RING_IMAGE = "https://cards.scryfall.io/normal/front/8/3/83f43730.jpg";
const ATRAXA_IMAGE = "https://cards.scryfall.io/normal/front/d/0/d0d33d52.jpg";

const ART: CardArt = {
  url: "https://cards.scryfall.io/art_crop/front/2/0/20e44330.jpg",
  layout: "art_crop",
  artist: "Victor Adame Minguez",
  credit: artCredit("Victor Adame Minguez"),
};

const solRing = card({ name: "Sol Ring", primaryType: "Artifact", costValue: 1 });
// 98 more colorless singletons: with Sol Ring and the commander, exactly 100.
const filler = Array.from({ length: 98 }, (_, i) =>
  card({ name: `Filler ${i + 1}`, primaryType: "Artifact", costValue: 2 }),
);

function wire(c: CardData, zone: string, image: string | null = null): ShareDeckCard {
  return { cardId: c.id, zone, qty: 1, tags: [], printingId: null, card: { ...c, image } };
}

const deck: ShareDeckMeta = {
  id: "0d7b2b7d-2f2c-4d1c-9c8f-4b2a8f9f2e11",
  publicId: "uwvrnv2pv4t6",
  game: "mtg",
  format: "commander",
  name: "Atraxa Superfriends",
  description: null,
  notes: null,
  visibility: "public",
  likesCount: 0,
  updatedAt: "2026-09-09T04:13:26.820Z",
  leaderIds: [atraxa.id],
  ciMask: atraxa.ciMask,
};

const cards: ShareDeckCard[] = [
  wire(atraxa, commanderZone),
  wire(solRing, mainZone, SOL_RING_IMAGE),
  ...filler.map((c) => wire(c, mainZone)),
];

const author = { name: "Bobandis6", username: "bobandis6" };

const band = () => document.querySelector<HTMLElement>("header [data-slot=surface-header]");

afterEach(() => {
  vi.useRealTimers();
  push.mockReset();
});

describe("DeckShareView — the artwork header", () => {
  it("band with the crop and its visible credit, title, leaders, author, format · count, the Warden line, the actions in order", () => {
    render(<DeckShareView deck={deck} cards={cards} author={author} art={ART} />);
    const header = screen.getByRole("banner");

    expect(band()?.dataset.banner).toBe("art_crop");
    expect(band()?.querySelector("img")?.getAttribute("src")).toBe(ART.url);
    expect(band()?.querySelector("[data-slot=art-credit]")?.textContent).toBe(ART.credit);

    const h1 = within(header).getByRole("heading", { level: 1 });
    expect(h1.textContent).toBe("Atraxa Superfriends");
    expect(h1.className).toContain("type-title");
    expect(h1.className).toContain("break-words");

    // D7's two meta lines, one middle dot each (U6): the leader and the format,
    // then the count, the date and the byline.
    expect(header.querySelector("[data-slot=leader-line]")?.textContent).toBe(
      "Atraxa, Praetors' Voice · Commander",
    );
    expect(header.querySelector("[data-slot=meta-line]")?.textContent).toBe(
      "100 / 100 cards · Updated Sep 9, 2026 by Bobandis6",
    );
    expect(within(header).getByRole("link", { name: "Bobandis6" }).getAttribute("href")).toBe(
      "/u/bobandis6",
    );

    // Two live regions sit in the header (the Warden line and the Copy slot);
    // the legality line is the one carrying the format title.
    const status = within(header).getByTitle("Legal Commander deck");
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent).toBe("The Warden approves this deck ✓");

    const actions = [
      // The buy menu's trigger is a Button too, but Base UI stamps its own
      // data-slot on it (dropdown-menu-trigger) — include it in the row pin.
      ...header.querySelectorAll<HTMLElement>(
        "a[data-slot=button], button[data-slot=button], button[data-slot=dropdown-menu-trigger]",
      ),
    ].map((el) => el.textContent);
    expect(actions).toEqual(["Copy decklist", "Buy this deck", "Fork", "Bookmark", "♡ Like"]);
  });

  it("keeps the full card and promotes Fork for a signed-in visitor when the crop fails", () => {
    render(
      <DeckShareView
        deck={deck}
        cards={cards}
        author={author}
        art={ART}
        viewer={{ liked: false, bookmarked: false }}
      />,
    );
    fireEvent.error(band()!.querySelector("img")!);
    expect(band()?.dataset.banner).toBe("gradient");
    expect(document.querySelector("[data-slot=header-leader]")).toBeTruthy();
    const group = document.querySelector("[data-slot=public-actions]")!;
    expect(group.querySelector("button")?.textContent).toBe("Fork");
    expect(group.textContent).not.toContain("Sign in to");
  });

  it("an account owner (isOwner, no claim token) gets the owner's row instead (Y5, D6)", () => {
    render(<DeckShareView deck={{ ...deck, isOwner: true }} cards={cards} author={author} />);
    const header = screen.getByRole("banner");
    const actions = [
      ...header.querySelectorAll<HTMLElement>(
        "a[data-slot=button], button[data-slot=button], button[data-slot=dropdown-menu-trigger]",
      ),
    ].map((el) => el.textContent);
    // Y9b: Log a game leads the row (phone first).
    expect(actions).toEqual(["Log a game", "Open in editor", "Copy", "Share…", "Buy this deck"]);
    expect(header.querySelector(`a[href="/decks/${deck.id}/edit"]`)?.textContent).toBe(
      "Open in editor",
    );
    // One status slot for the row, as the visitor's.
    expect(header.querySelectorAll("[data-slot=copy-status]")).toHaveLength(1);
  });

  it("isOwner false is a visitor: no Open in editor", () => {
    render(<DeckShareView deck={{ ...deck, isOwner: false }} cards={cards} author={author} />);
    expect(screen.queryByText("Open in editor")).toBeNull();
    expect(screen.queryByRole("button", { name: "Share…" })).toBeNull();
  });

  it("without art (One Piece, the private gate): the gradient band and no credit anywhere in the header", () => {
    render(<DeckShareView deck={deck} cards={cards} author={author} art={null} />);
    expect(band()?.dataset.banner).toBe("gradient");
    expect(band()?.querySelector("img")).toBeNull();
    expect(screen.getByRole("banner").querySelector("[data-slot=art-credit]")).toBeNull();
  });

  it("the deck's main carries the surface the stylesheet scopes the art by, on light (globals.css)", () => {
    render(<DeckShareView deck={deck} cards={cards} author={author} art={ART} />);
    expect(screen.getByRole("main").dataset.surface).toBe("share");
  });

  it("a partner deck names both leaders in leaderIds order", () => {
    const partners: ShareDeckMeta = {
      ...deck,
      name: "Tymna & Thrasios",
      leaderIds: [tymna.id, thrasios.id],
      ciMask: tymna.ciMask | thrasios.ciMask,
    };
    // The wire sorts a zone by name (Thrasios before Tymna); leaderIds wins.
    render(
      <DeckShareView
        deck={partners}
        cards={[wire(thrasios, commanderZone), wire(tymna, commanderZone), wire(solRing, mainZone)]}
      />,
    );
    expect(document.querySelector("[data-slot=leader-line]")?.textContent).toBe(
      "Tymna the Weaver & Thrasios, Triton Hero · Commander",
    );
    // Both cards lead, side by side at the partner width (U6), in the same order.
    const leaders = [...document.querySelectorAll<HTMLElement>("header [data-slot=header-leader]")];
    expect(leaders.map((el) => el.querySelector("button")?.getAttribute("aria-label"))).toEqual([
      "Show Tymna the Weaver",
      "Show Thrasios, Triton Hero",
    ]);
    for (const el of leaders) expect(el.className).toContain(DECK_HEADER.partner);
  });

  it("a deck without a leader yet: no card, the title column alone, the format as the first line", () => {
    render(<DeckShareView deck={{ ...deck, leaderIds: [] }} cards={[wire(solRing, mainZone)]} />);
    const header = screen.getByRole("banner");
    expect(header.querySelector("[data-slot=header-leader]")).toBeNull();
    expect(header.querySelector("[data-slot=leader-line]")?.textContent).toBe("Commander");
    expect(within(header).getByRole("heading", { level: 1 }).parentElement!.className).toBe(
      DECK_HEADER.text,
    );
  });

  it("a One Piece leader: its printed id after its name, as the rows show it; the stats stay on the card", () => {
    const enel: ShareDeckCard = {
      cardId: "ef4c399f-fee2-4408-8e1c-dfefb0ac03be",
      zone: "leader",
      qty: 1,
      tags: [],
      printingId: null,
      card: {
        id: "ef4c399f-fee2-4408-8e1c-dfefb0ac03be",
        name: "Enel",
        externalKey: "OP15-058",
        primaryType: "Leader",
        costValue: null,
        colorsMask: 32,
        ciMask: 32,
        isLeaderCandidate: true,
        isPreview: false,
        cheapestUsd: null,
        popularity: null,
        legality: [],
        attrs: { category: "leader", power_num: 5000, life: 5 },
        image: null,
      },
    };
    render(
      <DeckShareView
        deck={{ ...deck, game: "optcg", format: "standard", leaderIds: [enel.cardId] }}
        cards={[enel]}
      />,
    );
    expect(document.querySelector("[data-slot=leader-line]")?.textContent).toBe(
      "Enel OP15-058 · Standard",
    );
  });
});

describe("DeckShareView — the sign-in prompts (X1, REC-1)", () => {
  const prompts = (header: HTMLElement) =>
    ["♡ Like", "Bookmark", "Fork"].map((name) => within(header).getByRole("button", { name }));

  it("signed out: Like, Bookmark and Fork link /account with this deck's path as next", () => {
    render(<DeckShareView deck={deck} cards={cards} author={author} />);
    const found = prompts(screen.getByRole("banner"));
    for (const action of found) expect(action.getAttribute("aria-description")).toBe(action.title);
    // Button render={<Link/>} keeps role button (the W4 gotcha) — real anchors still.
    expect(found.map((el) => [el.tagName, el.getAttribute("href"), el.title])).toEqual([
      ["A", "/account?next=%2Fd%2Fuwvrnv2pv4t6", "Sign in to like decks"],
      ["A", "/account?next=%2Fd%2Fuwvrnv2pv4t6", "Sign in to bookmark decks"],
      ["A", "/account?next=%2Fd%2Fuwvrnv2pv4t6", "Sign in to fork decks"],
    ]);
  });

  it("the path is the PUBLIC id — the uuid the buttons receive never reaches the link", () => {
    render(<DeckShareView deck={deck} cards={cards} author={author} />);
    const header = screen.getByRole("banner");
    for (const el of prompts(header)) {
      expect(el.getAttribute("href")).not.toContain(deck.id);
    }
  });

  it("signed in: real buttons, no sign-in link anywhere in the action row", () => {
    render(
      <DeckShareView
        deck={deck}
        cards={cards}
        author={author}
        viewer={{ liked: false, bookmarked: false }}
      />,
    );
    const header = screen.getByRole("banner");
    for (const el of prompts(header)) {
      expect(el.tagName).toBe("BUTTON");
      expect(el.getAttribute("href")).toBeNull();
    }
    expect(header.innerHTML).not.toContain("/account");
  });
});

describe("DeckShareView — F12", () => {
  const writeText = vi.fn<(text: string) => Promise<void>>();
  beforeEach(() => {
    writeText.mockReset();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
  });

  it("Copy decklist writes the list, shows the check with 'Copied' as a status, and resets", async () => {
    vi.useFakeTimers();
    writeText.mockResolvedValue(undefined);
    render(<DeckShareView deck={deck} cards={cards} />);
    const status = document.querySelector<HTMLElement>("[data-slot=copy-status]")!;
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Copy decklist" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toContain("Sol Ring");
    expect(status.textContent).toBe("Copied");
    const check = status.firstElementChild!;
    expect(check.className).toContain("motion-safe:animate-dw-in");
    expect(check.className).toContain("[--dw-scale:0.5]");
    expect(check.querySelector("svg")).toBeTruthy();
    // The button keeps its name throughout.
    expect(screen.getByRole("button", { name: "Copy decklist" })).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(COPY_RESET_MS);
    });
    expect(status.textContent).toBe("");
  });

  it("a refused clipboard write says 'Copy failed' in the same slot", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    render(<DeckShareView deck={deck} cards={cards} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy decklist" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.querySelector("[data-slot=copy-status]")?.textContent).toBe("Copy failed");
  });

  it("the leader's card leads in the header (U6): priority, the hero shadow, no accent ring; a click opens its page", () => {
    const pictured = cards.map((c) =>
      c.cardId === atraxa.id ? { ...c, card: { ...c.card, image: ATRAXA_IMAGE } } : c,
    );
    render(<DeckShareView deck={deck} cards={pictured} />);
    const header = screen.getByRole("banner");
    const leader = within(header).getByRole("button", { name: "Show Atraxa, Praetors' Voice" });
    expect(leader.closest("[data-slot=header-leader]")?.className).toContain(DECK_HEADER.card);
    expect(leader.className).not.toContain("ring-accent-game");
    expect(leader.hasAttribute("aria-describedby")).toBe(false);
    const img = within(leader).getByRole("img", { name: "Atraxa, Praetors' Voice" });
    expect(img.getAttribute("src")).toBe(ATRAXA_IMAGE);
    expect(img.getAttribute("loading")).toBe("eager");
    expect(img.getAttribute("fetchpriority")).toBe("high");
    expect(img.className).not.toContain("opacity-0");
    expect(img.className).toContain(HERO_CARD_SHADOW);
    // The card column rises into the band from md; the title column sits beside it.
    const column = leader.closest("[data-slot=header-leader]")!.parentElement!;
    expect(column.className).not.toContain("md:-mt-28");
    expect(column.parentElement!.className).toBe(DECK_HEADER.grid);
    // 16 px gutters, not the comp's 24 (LATER row 177): at 768 the title column
    // is 504 px and the owner's row (492) stays one line like the visitor's.
    expect(DECK_HEADER.grid).toContain("md:gap-x-4 md:pl-4");
    expect(DECK_HEADER.cards).toContain("md:-mt-28");
    fireEvent.click(leader);
    expect(push).toHaveBeenCalledWith(`/cards/${atraxa.id}`);
    // The Leader block is gone: no "Commander" group heading anywhere. (DECK-FACTS'
    // "Commander staples" tile in Analytics is a stat's title, not a group.)
    expect(screen.queryByRole("heading", { level: 3, name: /^Commander(?! staples$)/ })).toBeNull();
    expect(screen.getByRole("heading", { level: 3, name: "Commander staples" })).toBeTruthy();
  });

  it("a leader with a problem keeps its ring and says so (R6): the error ring and 'Has a problem'", () => {
    // Sol Ring can't be a commander: COMMANDER_INELIGIBLE names it.
    render(
      <DeckShareView
        deck={{ ...deck, leaderIds: [solRing.id] }}
        cards={[wire(solRing, commanderZone), ...filler.map((c) => wire(c, mainZone))]}
      />,
    );
    const leader = within(screen.getByRole("banner")).getByRole("button", {
      name: "Show Sol Ring",
    });
    expect(leader.className).toContain("ring-destructive");
    const described = document.getElementById(leader.getAttribute("aria-describedby")!)!;
    expect(described.textContent).toBe("Has a problem");
    expect(described.className).toBe("sr-only");
  });
});

describe("DeckShareView — the heading tree and the blocks (U6, WAVE5 D7)", () => {
  const notes = "Mulligan for Sol Ring.\n\nHold the rest.";

  it("h1, then h2s only (Cards, Notes, Sample hand, Analytics), then h3s: no level skipped, no Leader block", () => {
    render(<DeckShareView deck={{ ...deck, notes }} cards={cards} author={author} />);
    const headings = screen.getAllByRole("heading");
    const levels = headings.map((h) => Number(h.tagName.slice(1)));
    expect(levels[0]).toBe(1);
    expect(headings[0].textContent).toBe("Atraxa Superfriends");
    // Lighthouse's heading-order: never deeper than one level past the one before.
    levels.forEach((level, i) => {
      if (i > 0) expect(level).toBeLessThanOrEqual(levels[i - 1] + 1);
    });
    expect(levels[1]).toBe(2);
    expect(Math.max(...levels)).toBe(3);
    expect(headings.filter((h) => h.tagName === "H2").map((h) => h.textContent)).toEqual([
      "Cards",
      "Notes",
      "Sample hand",
      "Analytics",
    ]);
    for (const h2 of headings.filter((h) => h.tagName === "H2")) {
      expect(h2.className).toBe("type-section");
    }
    // Each block is a region named by its h2.
    const cardsRegion = screen.getByRole("region", { name: "Cards" });
    const analytics = screen.getByRole("region", { name: "Analytics" });
    expect(screen.getByRole("region", { name: "Notes" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Sample hand" })).toBeTruthy();
    // The h3s are the cost groups (label and count) and the analytics blocks' titles.
    const groups = within(cardsRegion).getAllByRole("heading", { level: 3 });
    expect(groups.map((h) => h.textContent)).toEqual(["Artifact99"]);
    expect(groups[0].querySelector("[data-slot=group-count]")?.textContent).toBe("99");
    for (const h3 of headings.filter((h) => h.tagName === "H3")) {
      expect(cardsRegion.contains(h3) || analytics.contains(h3)).toBe(true);
    }
  });

  it("the uppercase label names the cost groups and nothing else (D0, F4)", () => {
    render(<DeckShareView deck={{ ...deck, notes }} cards={cards} author={author} />);
    const upper = [...document.querySelectorAll<HTMLElement>("main *")].filter((el) =>
      /(^|\s)(uppercase|type-eyebrow|tracking-wide)(\s|$)/.test(el.getAttribute("class") ?? ""),
    );
    expect(upper.length).toBeGreaterThan(0);
    const cardsRegion = screen.getByRole("region", { name: "Cards" });
    for (const el of upper) {
      expect(el.closest("h3")).not.toBeNull();
      expect(cardsRegion.contains(el)).toBe(true);
    }
  });

  it("the controls row is the editor's: View named, not labelled; Notes and the description at reading width", () => {
    render(
      <DeckShareView
        deck={{ ...deck, notes, description: "Superfriends, proliferated." }}
        cards={cards}
        author={author}
      />,
    );
    const cardsRegion = screen.getByRole("region", { name: "Cards" });
    expect(within(cardsRegion).getByRole("group", { name: "View" })).toBeTruthy();
    expect(within(cardsRegion).queryByText("View")).toBeNull();
    expect(within(cardsRegion).getByText("Group")).toBeTruthy();
    expect(within(cardsRegion).getByText("Sort")).toBeTruthy();
    const notesBody = within(screen.getByRole("region", { name: "Notes" })).getByText(/Mulligan/);
    expect(notesBody.className).toContain("max-w-reading");
    expect(screen.getByText("Superfriends, proliferated.").className).toContain("max-w-reading");
    // The rows are the editor's read-only rows: 14 px medium counts, 11.2 px pips.
    const qty = cardsRegion.querySelector<HTMLElement>("[data-slot=qty]")!;
    expect(qty.className).toContain("text-sm font-medium");
    expect(cardsRegion.querySelector("[data-slot=pips]")?.className).toContain(
      "[--pip-size:0.8em]",
    );
  });

  it("DECK-FACTS: the Analytics stat row ends with the deck's type and its Commander staples, each a count with its source", () => {
    const edgar = card({
      name: "Edgar Markov",
      costValue: 6,
      isLeaderCandidate: true,
      popularity: 1200,
      attrs: {
        type_line: "Legendary Creature — Vampire Knight",
        oracle_text:
          "Eminence — Whenever you cast another Vampire spell, if Edgar Markov is in the command zone or on the battlefield, create a 1/1 black Vampire creature token.",
      },
    });
    const vampires = Array.from({ length: 10 }, (_, i) =>
      card({
        name: `Vampire ${i + 1}`,
        costValue: 2,
        popularity: i < 4 ? 500 : 9000,
        attrs: { type_line: "Creature — Vampire", oracle_text: "" },
      }),
    );
    render(
      <DeckShareView
        deck={{ ...deck, name: "Vampires", leaderIds: [edgar.id], ciMask: 0 }}
        cards={[
          wire(edgar, commanderZone),
          ...vampires.map((c) => wire(c, mainZone)),
          ...basicLands(5).map((c) => wire(c, mainZone)),
        ]}
      />,
    );
    const analytics = screen.getByRole("region", { name: "Analytics" });
    const tile = (title: string) =>
      [
        ...within(analytics).getByRole("heading", { level: 3, name: title }).parentElement!
          .children,
      ].map((el) => el.textContent);
    const titles = within(analytics)
      .getAllByRole("heading", { level: 3 })
      .map((h) => h.textContent);
    expect(titles.slice(0, 5)).toEqual([
      "Avg. mana value",
      "Lands",
      "Est. price",
      "Vampire cards",
      "Commander staples",
    ]);
    // Edgar and his ten Vampires are the nonland cards; Edgar and four Vampires rank 2,000 or better.
    expect(tile("Vampire cards")).toEqual([
      "Vampire cards",
      "11 of 11",
      "Nonland cards, by type line",
    ]);
    expect(tile("Commander staples")).toEqual([
      "Commander staples",
      "5 of 11",
      "Nonland cards in EDHREC's top 2,000",
    ]);
  });

  it("Analytics in the share variant: thin curve bars, one stacked bar per breakdown with its legend, no tracks", () => {
    render(<DeckShareView deck={deck} cards={cards} />);
    const analytics = screen.getByRole("region", { name: "Analytics" });
    const bars = [...analytics.querySelectorAll<HTMLElement>("[data-slot=histogram-bar]")];
    expect(bars.length).toBeGreaterThan(0);
    for (const bar of bars) expect(bar.className).toContain("w-2.5");
    const stacked = analytics.querySelectorAll("[data-slot=breakdown-bar]");
    // Magic's two breakdowns: Card types and Colors.
    expect(stacked).toHaveLength(2);
    for (const bar of stacked) expect(bar.getAttribute("aria-hidden")).toBe("true");
    const legends = [...analytics.querySelectorAll<HTMLElement>("[data-slot=breakdown-legend]")];
    // Card types counts the commander too, in the list's type order (DECK-TOKENS), not largest first.
    expect(legends[0].textContent).toBe("Creature1Artifact99");
    // No filled track behind any bar.
    expect(analytics.querySelector(".bg-muted")).toBeNull();
  });
});

describe("DeckShareView — F5 previews", () => {
  it("focusing a card name opens the card's image preview; blur closes it; click still navigates", () => {
    vi.useFakeTimers();
    render(<DeckShareView deck={deck} cards={cards} />);
    const name = screen.getByRole("button", { name: "Sol Ring" });
    expect(name.tagName).toBe("BUTTON");
    expect(name.dataset.slot).toBe("hover-card-trigger");

    act(() => {
      name.focus();
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    const popup = document.querySelector<HTMLElement>("[data-slot=hover-card-content]");
    expect(popup).toBeTruthy();
    const img = popup!.querySelector("img")!;
    expect(img.getAttribute("src")).toBe(SOL_RING_IMAGE);
    expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("width")).toBe("488");
    expect(img.getAttribute("height")).toBe("680");
    expect(popup!.textContent).toBe("Sol Ring");
    expect(name.hasAttribute("data-popup-open")).toBe(true);

    act(() => {
      name.blur();
    });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(name.hasAttribute("data-popup-open")).toBe(false);

    fireEvent.click(name);
    expect(push).toHaveBeenCalledWith(`/cards/${solRing.id}`);
  });
});

describe("DeckShareView — precon chrome (W8b, D7)", () => {
  const precon = {
    slug: "breed_lethality_c16",
    code: "BreedLethality_C16",
    setCode: "C16",
    setName: "Commander 2016",
    releaseDate: "2016-11-11",
    productName: "Breed Lethality",
  };
  const pricedCards: ShareDeckCard[] = [
    { ...wire(atraxa, commanderZone), card: { ...atraxa, image: null, cheapestUsd: 18.5 } },
    { ...wire(solRing, mainZone), card: { ...solRing, image: null, cheapestUsd: 1.2 }, qty: 1 },
    ...filler.map((c, i) => ({
      ...wire(c, mainZone),
      card: { ...c, image: null, cheapestUsd: i < 4 ? 10 - i : 0.1 },
    })),
  ];

  it("badge, product meta line, MTGJSON byline, price summary, and the Start CTA beside Fork — no 'Updated' anywhere", () => {
    render(
      <DeckShareView
        deck={{ ...deck, name: "Breed Lethality" }}
        cards={pricedCards}
        precon={precon}
      />,
    );
    const header = screen.getByRole("banner");

    expect(header.querySelector("[data-slot=precon-badge]")?.textContent).toBe("Precon");
    // U6: the format rides the leader line; the badge sits with the count.
    expect(header.querySelector("[data-slot=leader-line]")?.textContent).toBe(
      "Atraxa, Praetors' Voice · Commander",
    );
    expect(header.querySelector("[data-slot=meta-line]")?.textContent).toBe(
      "Precon 100 / 100 cards",
    );
    expect(header.querySelector("[data-slot=precon-meta]")?.textContent).toBe(
      "Preconstructed deck · Commander 2016 (C16) · Released Nov 2016",
    );
    expect(header.querySelector("[data-slot=precon-byline]")?.textContent).toBe(
      "Official product list · data via MTGJSON",
    );
    // Cold-start rule: a product page never says "Updated".
    expect(header.textContent).not.toContain("Updated");

    // Est. price today = Σ qty × cheapestUsd (18.5 + 1.2 + 10+9+8+7 + 94×0.1 = 63.1 → ≈ $63),
    // priciest five by unit price.
    const prices = header.querySelector("[data-slot=precon-prices]")!;
    expect(prices.textContent).toContain("Est. price today ≈ $63 (cheapest printings)");
    expect(prices.textContent).toContain(
      "Priciest: Atraxa, Praetors' Voice ($18.50), Filler 1 ($10.00), Filler 2 ($9.00), Filler 3 ($8.00), Filler 4 ($7.00)",
    );

    // Button render={<Link/>} keeps role button (the W4 gotcha) — a real <a> still.
    const start = within(header).getByRole("button", { name: "Start from this precon" });
    expect(start.tagName).toBe("A");
    expect(start.getAttribute("href")).toBe("/decks/new?game=mtg&from=breed_lethality_c16");
    // The CTA sits in the actions row, before Fork.
    const actions = [
      ...header.querySelectorAll<HTMLElement>(
        "a[data-slot=button], button[data-slot=button], button[data-slot=dropdown-menu-trigger]",
      ),
    ].map((el) => el.textContent);
    expect(actions).toEqual([
      "Start from this precon",
      "Copy decklist",
      "Buy this deck",
      "Fork",
      "Bookmark",
      "♡ Like",
    ]);
  });

  it("sums the estimate in cents: an exact half dollar rounds up, as /precons and the editor read it (LATER row 348)", () => {
    // 3 × $1.20 + 29 × $0.10 is $6.50 to the cent. Added as dollars in this
    // order the floats come to 6.499999999999991, which rounded to $6.
    const halfDollar: ShareDeckCard[] = [
      { ...wire(atraxa, commanderZone), card: { ...atraxa, image: null, cheapestUsd: 1.2 } },
      { ...wire(solRing, mainZone), card: { ...solRing, image: null, cheapestUsd: 1.2 } },
      ...filler.map((c, i) => ({
        ...wire(c, mainZone),
        card: { ...c, image: null, cheapestUsd: i === 0 ? 1.2 : i < 30 ? 0.1 : null },
      })),
    ];
    const floats = halfDollar.reduce((sum, c) => sum + (c.card.cheapestUsd ?? 0) * c.qty, 0);
    expect(floats).toBeLessThan(6.5);
    expect(Math.round(floats)).toBe(6);

    render(<DeckShareView deck={deck} cards={halfDollar} precon={precon} />);
    const prices = screen.getByRole("banner").querySelector("[data-slot=precon-prices]")!;
    expect(prices.textContent).toContain("Est. price today ≈ $7 (cheapest printings)");
  });

  it("a user deck shows none of the chrome (the join is the test, not the id shape)", () => {
    render(<DeckShareView deck={deck} cards={cards} author={author} />);
    const header = screen.getByRole("banner");
    expect(header.querySelector("[data-slot=precon-badge]")).toBeNull();
    expect(header.querySelector("[data-slot=precon-meta]")).toBeNull();
    expect(header.querySelector("[data-slot=precon-byline]")).toBeNull();
    expect(header.querySelector("[data-slot=precon-prices]")).toBeNull();
    expect(screen.queryByRole("button", { name: "Start from this precon" })).toBeNull();
    expect(header.textContent).toContain("Updated Sep 9, 2026");
  });

  it("no priced card → no price summary line, the rest of the chrome stays", () => {
    // The atraxa fixture ships a price — strip every price for this case.
    const unpriced = cards.map((c) => ({ ...c, card: { ...c.card, cheapestUsd: null } }));
    render(<DeckShareView deck={deck} cards={unpriced} precon={precon} />);
    const header = screen.getByRole("banner");
    expect(header.querySelector("[data-slot=precon-meta]")).toBeTruthy();
    expect(header.querySelector("[data-slot=precon-prices]")).toBeNull();
  });
});

describe("DeckShareView — the buy menu (W7, D6)", () => {
  /** Base UI menu triggers open on the pointer sequence, not a bare click. */
  function openMenu(trigger: HTMLElement) {
    fireEvent.pointerDown(trigger, { pointerType: "mouse", button: 0 });
    fireEvent.mouseDown(trigger, { button: 0 });
    fireEvent.click(trigger, { button: 0 });
  }

  const mountain = card({
    name: "Mountain",
    primaryType: "Land",
    costValue: 0,
    attrs: { type_line: "Basic Land — Mountain", oracle_text: "({T}: Add {R}.)" },
  });
  const buyCards: ShareDeckCard[] = [
    wire(atraxa, commanderZone),
    wire(solRing, mainZone),
    { ...wire(mountain, mainZone), qty: 33 },
  ];

  it("real Mass Entry links in a new tab, per-copy counts, no sponsored rel while the env is empty", async () => {
    render(<DeckShareView deck={deck} cards={buyCards} />);
    openMenu(screen.getByRole("button", { name: "Buy this deck" }));
    const menu = await screen.findByRole("menu", { name: "Buy this deck" });

    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(["Whole deck (35)", "Without basic lands (2)"]);
    expect(items[0].getAttribute("href")).toBe(
      massEntryUrl("Magic", ["1 Atraxa, Praetors' Voice", "1 Sol Ring", "33 Mountain"]),
    );
    expect(items[1].getAttribute("href")).toBe(
      massEntryUrl("Magic", ["1 Atraxa, Praetors' Voice", "1 Sol Ring"]),
    );
    for (const item of items) {
      expect(item.getAttribute("target")).toBe("_blank");
      expect(item.getAttribute("rel")).toBe("noopener");
    }
    // D6's footer label; the affiliate disclosure stays dark with the env unset.
    expect(menu.textContent).toContain(
      "Opens TCGplayer Mass Entry in a new tab · prices via Scryfall, updated daily.",
    );
    expect(menu.textContent).not.toContain("commission");
  });

  it("Only cards I'm missing renders only with a collection, same per-copy math as You own N/M", async () => {
    const { unmount } = render(<DeckShareView deck={deck} cards={buyCards} />);
    openMenu(screen.getByRole("button", { name: "Buy this deck" }));
    let menu = await screen.findByRole("menu", { name: "Buy this deck" });
    expect(within(menu).queryByRole("menuitem", { name: /missing/ })).toBeNull();
    unmount();

    // Owns the commander and Sol Ring → missing = the 33 Mountains.
    render(<DeckShareView deck={deck} cards={buyCards} owned={new Set([atraxa.id, solRing.id])} />);
    openMenu(screen.getByRole("button", { name: "Buy this deck" }));
    menu = await screen.findByRole("menu", { name: "Buy this deck" });
    const missing = within(menu).getByRole("menuitem", { name: "Only cards I'm missing (33)" });
    expect(missing.getAttribute("href")).toBe(massEntryUrl("Magic", ["33 Mountain"]));
  });

  it("no buy surface for a game whose adapter declares no buy (One Piece)", () => {
    const opDeck: ShareDeckMeta = { ...deck, game: "optcg", format: "standard", leaderIds: [] };
    render(<DeckShareView deck={opDeck} cards={[]} />);
    expect(screen.queryByRole("button", { name: "Buy this deck" })).toBeNull();
  });
});

describe("DeckShareView — at the table (Y5, WAVE4 D6)", () => {
  /** Base UI menu triggers open on the pointer sequence, not a bare click. */
  function openMenu(trigger: HTMLElement) {
    fireEvent.pointerDown(trigger, { pointerType: "mouse", button: 0 });
    fireEvent.mouseDown(trigger, { button: 0 });
    fireEvent.click(trigger, { button: 0 });
  }

  const AT = "2026-10-04T15:29:34.768Z";
  const FRESH: BracketFreshness = {
    readAt: "2026-10-05T07:00:00.000Z",
    feeds: {
      gameChangers: { state: "ok", asOf: AT },
      landDenial: { state: "ok", asOf: AT },
      extraTurns: { state: "ok", asOf: AT },
      combos: { state: "ok", asOf: AT },
    },
  };
  const SERVER: ShareBracketFacts = {
    from: "server",
    state: "ready",
    combos: [],
    freshness: FRESH,
  };
  const rhystic = card({
    name: "Rhystic Study",
    primaryType: "Enchantment",
    costValue: 3,
    attrs: { type_line: "Enchantment", oracle_text: "", game_changer: true },
  });
  const rift = card({
    name: "Cyclonic Rift",
    primaryType: "Instant",
    costValue: 2,
    attrs: { type_line: "Instant", oracle_text: "", game_changer: true },
  });
  // Atraxa, two Game Changers, 36 lands (BRACKET-SPEED counts them) and 61
  // fillers: 100 cards, at least Bracket 3.
  const gcCards: ShareDeckCard[] = [
    wire(atraxa, commanderZone),
    wire(rhystic, mainZone),
    wire(rift, mainZone),
    ...basicLands(36).map((c) => wire(c, mainZone)),
    ...filler.slice(0, 61).map((c) => wire(c, mainZone)),
  ];
  const goals: DeckGoals = {
    v: 1,
    targetLevel: 3,
    exceptions: "one thematic Game Changer — ask me",
    answers: { rulesetVersion: 2, play: { fast: "no" } },
  };
  const visitorRow = (header: HTMLElement) =>
    [
      ...header.querySelectorAll<HTMLElement>(
        "a[data-slot=button], button[data-slot=button], button[data-slot=dropdown-menu-trigger]",
      ),
    ].map((el) => el.textContent);

  const writeText = vi.fn<(text: string) => Promise<void>>();
  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    window.localStorage.clear();
  });

  it("the line after the Warden line, in the pod's words, and At the table under it", () => {
    render(<DeckShareView deck={{ ...deck, goals }} cards={gcCards} bracketFacts={SERVER} />);
    const header = screen.getByRole("banner");
    const line = header.querySelector<HTMLElement>("[data-slot=bracket-line]")!;
    expect(line.textContent).toBe("Played as Bracket 3 (Clash) · the cards say at least 3 Why?");
    // The editor's order: the Warden's line, then the bracket line.
    const warden = within(header).getByTitle("Legal Commander deck");
    expect(warden.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const table = header.querySelector<HTMLElement>("[data-slot=at-the-table]")!;
    // U6: an h2 in sentence case at the serif small step, not the uppercase label.
    const tableHeading = within(table).getByRole("heading", { level: 2, name: "At the table" });
    expect(tableHeading.className).toBe("type-small");
    expect([...table.querySelectorAll("[data-line]")].map((el) => el.textContent)).toEqual([
      "Game Changers (Wizards' list): Cyclonic Rift, Rhystic Study",
      "Combos (Commander Spellbook): none found",
      "Land denial / extra turns (Scryfall Tagger): none",
      // BRACKET-SPEED: the speed line, numbers anyone holding the list can check.
      "Speed (Scryfall Tagger roles): 0 fast mana, 0 tutors, average mana value 2.02, 36 lands",
      "Pace (owner): doesn't usually win before turn 7",
      "Exceptions (owner): one thematic Game Changer — ask me",
    ]);
    // Card names preview and open the card's page.
    fireEvent.click(within(table).getByRole("button", { name: "Rhystic Study" }));
    expect(push).toHaveBeenCalledWith(`/cards/${rhystic.id}`);
  });

  it("the visitor row is byte-identical with the line and the card above it", () => {
    // The page's own facts: the client asks for nothing.
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<DeckShareView deck={deck} cards={gcCards} author={author} bracketFacts={SERVER} />);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    expect(visitorRow(screen.getByRole("banner"))).toEqual([
      "Copy decklist",
      "Buy this deck",
      "Fork",
      "Bookmark",
      "♡ Like",
    ]);
  });

  it("a guest owner (this browser's claim token) gets the owner's row; the server never knows", () => {
    setDeckToken(deck.id, "a-claim-token");
    render(<DeckShareView deck={deck} cards={gcCards} bracketFacts={SERVER} />);
    expect(visitorRow(screen.getByRole("banner"))).toEqual([
      "Log a game",
      "Open in editor",
      "Copy",
      "Share…",
      "Buy this deck",
    ]);
  });

  it("Copy ▾ → Copy for the table pastes D6's text; Copy decklist the list; each says so", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(
      <DeckShareView
        deck={{ ...deck, goals, isOwner: true }}
        cards={gcCards}
        bracketFacts={SERVER}
      />,
    );
    openMenu(screen.getByRole("button", { name: "Copy" }));
    const menu = await screen.findByRole("menu", { name: "Copy" });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(["Copy decklist", "Copy for the table"]);
    await act(async () => {
      fireEvent.click(within(menu).getByRole("menuitem", { name: "Copy for the table" }));
    });
    expect(writeText.mock.calls[0][0].split("\n")).toEqual([
      "Atraxa Superfriends · Commander",
      "Played as Bracket 3 (Clash) · the cards say at least 3 (checked Oct 5, 2026)",
      "Game Changers (Wizards' list): Cyclonic Rift, Rhystic Study",
      "Combos (Commander Spellbook): none found",
      "Land denial / extra turns (Scryfall Tagger): none",
      "Speed (Scryfall Tagger roles): 0 fast mana, 0 tutors, average mana value 2.02, 36 lands",
      "Pace (owner): doesn't usually win before turn 7",
      "Exceptions (owner): one thematic Game Changer — ask me",
      "Reads the card list only; combos via Commander Spellbook.",
      `${window.location.origin}/d/uwvrnv2pv4t6`,
    ]);
    const status = document.querySelector<HTMLElement>("[data-slot=copy-status]")!;
    expect(status.textContent).toBe("Copied for the table");

    openMenu(screen.getByRole("button", { name: "Copy" }));
    const again = await screen.findByRole("menu", { name: "Copy" });
    await act(async () => {
      fireEvent.click(within(again).getByRole("menuitem", { name: "Copy decklist" }));
    });
    expect(writeText.mock.calls[1][0]).toContain("Rhystic Study");
    expect(status.textContent).toBe("Decklist copied");
    act(() => {
      vi.advanceTimersByTime(COPY_RESET_MS);
    });
    expect(status.textContent).toBe("");
  });

  it("Copy for the table says the checked date in the viewer's own zone", async () => {
    // 07:00 Z on Oct 5 is still Oct 4 in Pago Pago (UTC−11).
    const resolved = Intl.DateTimeFormat().resolvedOptions();
    const spy = vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...resolved,
      timeZone: "Pacific/Pago_Pago",
    });
    render(
      <DeckShareView
        deck={{ ...deck, goals, isOwner: true }}
        cards={gcCards}
        bracketFacts={SERVER}
      />,
    );
    openMenu(screen.getByRole("button", { name: "Copy" }));
    const menu = await screen.findByRole("menu", { name: "Copy" });
    await act(async () => {
      fireEvent.click(within(menu).getByRole("menuitem", { name: "Copy for the table" }));
    });
    expect(writeText.mock.calls[0][0].split("\n")[1]).toMatch(/\(checked Oct 4, 2026\)$/);
    spy.mockRestore();
  });

  it("no read to tell (no facts, One Piece, a draft): Copy holds only the decklist", async () => {
    render(<DeckShareView deck={{ ...deck, isOwner: true }} cards={cards} />);
    openMenu(screen.getByRole("button", { name: "Copy" }));
    const menu = await screen.findByRole("menu", { name: "Copy" });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(["Copy decklist"]);
  });

  it("Share… copies the link where there is no phone share sheet, and opens it where there is", async () => {
    render(<DeckShareView deck={{ ...deck, isOwner: true }} cards={cards} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Share…" }));
    });
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/d/uwvrnv2pv4t6`);
    expect(document.querySelector("[data-slot=copy-status]")?.textContent).toBe("Link copied");

    // A desktop share sheet (a fine pointer) is a surprise: the link is copied instead.
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    Object.defineProperty(window, "matchMedia", {
      value: () => ({ matches: false }) as unknown as MediaQueryList,
      configurable: true,
    });
    writeText.mockClear();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Share…" }));
    });
    expect(share).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledTimes(1);

    Object.defineProperty(window, "matchMedia", {
      value: (q: string) => ({ matches: q === "(pointer: coarse)" }) as MediaQueryList,
      configurable: true,
    });
    writeText.mockClear();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Share…" }));
    });
    expect(share).toHaveBeenCalledWith({
      title: "Atraxa Superfriends",
      url: `${window.location.origin}/d/uwvrnv2pv4t6`,
    });
    expect(writeText).not.toHaveBeenCalled();

    // Closing the sheet is a choice, not a failure: nothing copied, nothing said.
    share.mockRejectedValueOnce(new DOMException("closed", "AbortError"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Share…" }));
    });
    expect(writeText).not.toHaveBeenCalled();
    Reflect.deleteProperty(window, "matchMedia");
    Reflect.deleteProperty(navigator, "share");
  });

  it("Why? opens the sheet read-only — no target control, the owner's answer shown", async () => {
    const timeWarp = card({
      name: "Time Warp",
      primaryType: "Sorcery",
      costValue: 5,
      attrs: { type_line: "Sorcery", oracle_text: "", extra_turn: true },
    });
    const temporal = card({
      name: "Temporal Manipulation",
      primaryType: "Sorcery",
      costValue: 5,
      attrs: { type_line: "Sorcery", oracle_text: "", extra_turn: true },
    });
    const turnCards: ShareDeckCard[] = [
      wire(atraxa, commanderZone),
      wire(timeWarp, mainZone),
      wire(temporal, mainZone),
      ...filler.slice(0, 97).map((c) => wire(c, mainZone)),
    ];
    // The chain's question id, as the read asks it.
    const chainId = tableBracket({
      adapter: getAdapter("mtg"),
      format: COMMANDER,
      entries: turnCards.map((c) => ({ cardId: c.cardId, zone: c.zone, qty: 1, tags: [] })),
      cards: new Map(turnCards.map((c) => [c.cardId, toEditorCard(c.card)])),
      combos: [],
      freshness: FRESH,
      goals: null,
    })!.read.review.find((q) => q.id.startsWith("extra-turns:"))!.id;
    render(
      <DeckShareView
        deck={{
          ...deck,
          goals: {
            v: 1,
            answers: { rulesetVersion: 2, play: { theme: "no" }, calls: { [chainId]: "no" } },
          },
        }}
        cards={turnCards}
        bracketFacts={SERVER}
      />,
    );
    const line = document.querySelector<HTMLElement>("[data-slot=bracket-line]")!;
    expect(line.textContent).toContain("the owner's answers");
    fireEvent.click(within(line).getByRole("button", { name: "Why?" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).queryByRole("group", { name: "Your target" })).toBeNull();
    expect(sheet.querySelector("[data-slot=bracket-target]")).toBeNull();
    expect(sheet.querySelector("[data-slot=owner-answer]")?.textContent).toBe(
      "The owner's answer: No",
    );
    expect(within(sheet).queryByRole("radio")).toBeNull();
    // BRACKET-SPEED: the visitor reads the facts — and, on a list that looks
    // tuned (no lands here), is never asked: no How it plays, no nudge.
    const speed = sheet.querySelector<HTMLElement>("[data-slot=bracket-speed]")!;
    expect(within(speed).getByRole("heading", { name: "How fast it looks" })).toBeTruthy();
    expect([...speed.querySelectorAll("[data-speed]")].map((el) => el.textContent)).toEqual([
      "Fast mana: 0 (mana sources costing 1 or less, separate from the Permanent Fast Mana limit)",
      "Tutors: 0 (cards that search for other cards, land tutors aside)",
      "Curve: average mana value 2.06, 0 lands",
    ]);
    expect(speed.textContent).toContain(
      "These show how fast the list looks. They don't change the bracket.",
    );
    expect(sheet.querySelector("[data-slot=bracket-speed-nudge]")).toBeNull();
    expect(sheet.querySelector("[data-slot=bracket-how-it-plays]")).toBeNull();
    expect(within(sheet).queryByText(/cEDH list/)).toBeNull();
  });

  it("the private gate's facts: one GET from the client, the editor's URL, then the read", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ combos: [], freshness: FRESH }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);
    render(
      <DeckShareView deck={{ ...deck, goals }} cards={gcCards} bracketFacts={{ from: "client" }} />,
    );
    expect(document.querySelector("[data-slot=bracket-line]")?.textContent).toBe(
      "Checking combos…",
    );
    expect(document.querySelector("[data-slot=at-the-table]")).toBeNull();
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(factsPath("mtg", factsIds(gcCards)));
    expect(await screen.findByText(/^Played as Bracket 3/)).toBeTruthy();
    expect(document.querySelector("[data-slot=at-the-table]")).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it("a precon has no owner: its line is the editor's own words (D5), 'your call'", () => {
    const pieceA = card({
      name: "Piece A",
      primaryType: "Artifact",
      costValue: 1,
      attrs: { type_line: "Artifact", oracle_text: "" },
    });
    const pieceB = card({
      name: "Piece B",
      primaryType: "Artifact",
      costValue: 1,
      attrs: { type_line: "Artifact", oracle_text: "" },
    });
    const pieceC = card({
      name: "Piece C",
      primaryType: "Artifact",
      costValue: 1,
      attrs: { type_line: "Artifact", oracle_text: "" },
    });
    const pending: CompleteCombo = {
      key: "s1",
      cardPieces: [pieceA.id, pieceB.id, pieceC.id].sort(),
      templates: [],
      tag: "S",
      relevant: false,
      results: ["Win the game"],
      popularity: 10,
    };
    const preconCards: ShareDeckCard[] = [
      wire(atraxa, commanderZone),
      ...[pieceA, pieceB, pieceC].map((c) => wire(c, mainZone)),
      ...filler.slice(0, 96).map((c) => wire(c, mainZone)),
    ];
    const precon = {
      slug: "breed_lethality_c16",
      code: "BreedLethality_C16",
      setCode: "C16",
      setName: "Commander 2016",
      releaseDate: "2016-11-11",
      productName: "Breed Lethality",
    };
    render(
      <DeckShareView
        deck={deck}
        cards={preconCards}
        precon={precon}
        bracketFacts={{ ...SERVER, combos: [pending] }}
      />,
    );
    expect(document.querySelector("[data-slot=bracket-line]")?.textContent).toBe(
      "Bracket 3 or 4 · one combo is your call Why?",
    );
  });

  it("One Piece: no line, no card, no request — and nothing said about it", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const opDeck: ShareDeckMeta = { ...deck, game: "optcg", format: "standard", leaderIds: [] };
    render(<DeckShareView deck={opDeck} cards={[]} bracketFacts={{ from: "client" }} />);
    expect(document.querySelector("[data-slot=bracket-line]")).toBeNull();
    expect(document.querySelector("[data-slot=at-the-table]")).toBeNull();
    expect(document.body.textContent).not.toMatch(/bracket/i);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("DeckShareView — Log a game (Y9b, WAVE4 D10)", () => {
  const GAMES = `/api/decks/${deck.id}/games`;
  const logged = {
    game: {
      id: 42,
      version: 3,
      playedOn: "2026-10-11",
      podSize: 4,
      result: "win",
      endTurn: null,
      tableLevel: null,
      seat: null,
      opponents: null,
      notes: null,
      createdAt: "2026-10-11T20:00:00.000Z",
    },
    version: 3,
    minted: true,
    capped: false,
  };
  const fetchMock = vi.fn();
  const traffic = () =>
    fetchMock.mock.calls.map(
      ([url, init]) => `${(init as RequestInit | undefined)?.method ?? "GET"} ${String(url)}`,
    );
  /** The phone tier: neither md nor wide matches. */
  function stubPhone() {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
  }
  beforeEach(() => {
    window.localStorage.clear();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (url === GAMES && method === "GET") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            games: [],
            total: 0,
            playedSnapshots: 0,
            playedAllowance: 100,
            record: [],
            lists: [],
            names: {},
          }),
        };
      }
      if (url === GAMES && method === "POST") {
        return { ok: true, status: 201, json: async () => logged };
      }
      if (url === `${GAMES}/42` && method === "DELETE") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ deleted: true, snapshotRemoved: true }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("an account owner: Log a game → Won logs the saved list at once — the toast's Undo deletes it", async () => {
    render(<DeckShareView deck={{ ...deck, isOwner: true }} cards={cards} author={author} />);
    fireEvent.click(screen.getByRole("button", { name: "Log a game" }));
    const dialog = await screen.findByRole("dialog", { name: "Games" });
    // The players remembered (a first visit: the adapter's 4).
    const players = within(dialog).getByRole("group", { name: "Players" });
    expect(
      within(players)
        .getAllByRole("button")
        .find((b) => b.getAttribute("aria-pressed") === "true")?.textContent,
    ).toBe("4");
    fireEvent.click(within(dialog).getByRole("button", { name: "Won" }));
    const toastEl = (await screen.findByText("Logged a win")).closest(
      "[data-slot=toast]",
    ) as HTMLElement;
    // No editor here: nothing is saved first — the saved list is the screen.
    expect(traffic().filter((t) => !t.startsWith("GET "))).toEqual([`POST ${GAMES}`]);
    expect(JSON.parse(fetchMock.mock.calls.find(([, i]) => i?.method === "POST")![1].body)).toEqual(
      { result: "win", podSize: 4, playedOn: expect.any(String) },
    );
    expect(screen.queryByRole("dialog", { name: "Games" })).toBeNull();
    // The page's Toaster carries the game, so Undo rings in its accent.
    expect(toastEl.closest("[data-slot=toast-viewport]")?.getAttribute("data-game")).toBe("mtg");
    // Focus is back on the door.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Log a game" }));
    fireEvent.click(within(toastEl).getByRole("button", { name: "Undo" }));
    await act(async () => {});
    expect(traffic()).toContain(`DELETE ${GAMES}/42`);
    // Undo takes the toast with it.
    await waitFor(() => expect(screen.queryByText("Logged a win")).toBeNull());
  });

  it("the private gate's guest owner (the server says isOwner — the gate sent the token): still the sentence", async () => {
    setDeckToken(deck.id, "a-claim-token");
    render(<DeckShareView deck={{ ...deck, isOwner: true }} cards={cards} author={author} />);
    fireEvent.click(screen.getByRole("button", { name: "Log a game" }));
    const dialog = await screen.findByRole("dialog", { name: "Games" });
    expect(
      within(dialog).getByRole("link", { name: "Sign in to keep a game journal" }),
    ).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a guest owner (this browser's claim token): the sentence, back to this share page — and no request", async () => {
    setDeckToken(deck.id, "a-claim-token");
    render(<DeckShareView deck={deck} cards={cards} author={author} />);
    fireEvent.click(screen.getByRole("button", { name: "Log a game" }));
    const dialog = await screen.findByRole("dialog", { name: "Games" });
    expect(
      within(dialog)
        .getByRole("link", { name: "Sign in to keep a game journal" })
        .getAttribute("href"),
    ).toBe(`/account?next=${encodeURIComponent(`/d/${deck.publicId}`)}`);
    expect(within(dialog).queryByRole("button", { name: "Won" })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("on a phone it is the bottom Drawer: Log a game → Won → the toast", async () => {
    stubPhone();
    render(<DeckShareView deck={{ ...deck, isOwner: true }} cards={cards} author={author} />);
    fireEvent.click(screen.getByRole("button", { name: "Log a game" }));
    const dialog = await screen.findByRole("dialog", { name: "Games" });
    expect(dialog.closest("[data-slot=drawer-popup]")).not.toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Won" }));
    await screen.findByText("Logged a win");
    expect(traffic().filter((t) => t.startsWith("POST "))).toEqual([`POST ${GAMES}`]);
  });

  it("a visitor's row offers no log, and nothing about the journal is in the page", () => {
    render(<DeckShareView deck={deck} cards={cards} author={author} />);
    expect(screen.queryByRole("button", { name: "Log a game" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/game journal|Log a game/);
  });
});

describe("DeckShareView — the Maybe section (MAYBE-LIST)", () => {
  /** Banned and off Atraxa's colors: a wrong deck if it ever counted. */
  const bolt = card({
    name: "Lightning Bolt",
    primaryType: "Instant",
    costValue: 1,
    colorsMask: 8,
    ciMask: 8,
    legality: [{ status: "banned" }],
  });
  const signet = card({ name: "Arcane Signet", primaryType: "Artifact", costValue: 2 });
  const treasure = card({
    name: "Treasure",
    primaryType: "Artifact",
    attrs: { type_line: "Token Artifact — Treasure", oracle_text: "", is_token: true },
  });
  // A token beside the Maybe cards: each section takes its own zone's rows.
  const withMaybe: ShareDeckCard[] = [
    ...cards,
    wire(treasure, "tokens"),
    wire(bolt, "maybeboard"),
    wire(signet, "maybeboard"),
  ];
  const maybe = () => document.querySelector<HTMLElement>("[data-slot=maybe-section]");
  const writeText = vi.fn<(text: string) => Promise<void>>();
  beforeEach(() => {
    writeText.mockReset();
    writeText.mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  });

  it("a visitor sees it under a closed Maybe heading; the deck still reads 100 / 100 and the Warden approves", () => {
    render(<DeckShareView deck={deck} cards={withMaybe} author={author} />);
    const header = screen.getByRole("banner");
    expect(header.querySelector("[data-slot=meta-line]")?.textContent).toBe(
      "100 / 100 cards · Updated Sep 9, 2026 by Bobandis6",
    );
    expect(within(header).getByTitle("Legal Commander deck").textContent).toBe(
      "The Warden approves this deck ✓",
    );
    const trigger = within(maybe()!).getByRole("button", { name: /^Maybe \d+$/ });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.textContent).toBe("Maybe2");
    // After the deck's own groups, inside Cards.
    expect(screen.queryByRole("button", { name: "Lightning Bolt" })).toBeNull();
  });

  it("opened, it is read-only: the visitor's note and the names, no move, no remove, no legality mark", () => {
    render(<DeckShareView deck={deck} cards={withMaybe} />);
    fireEvent.click(within(maybe()!).getByRole("button", { name: /^Maybe \d+$/ }));
    const section = maybe()!;
    expect(
      within(section).getByText("Cards the builder is considering. They’re not part of the deck."),
    ).toBeTruthy();
    expect(within(section).getByRole("button", { name: "Lightning Bolt" })).toBeTruthy();
    expect(within(section).getByRole("button", { name: "Arcane Signet" })).toBeTruthy();
    expect(
      within(section).queryByRole("button", { name: /to the deck|from Maybe|Swap in/ }),
    ).toBeNull();
    expect(within(section).queryByLabelText("Has a problem")).toBeNull();
  });

  it("in the grid view the Maybe cards are tiles too, read-only: no move, no remove, no mark (the amendment)", () => {
    render(<DeckShareView deck={deck} cards={withMaybe} />);
    const cardsRegion = screen.getByRole("region", { name: "Cards" });
    fireEvent.click(
      within(within(cardsRegion).getByRole("group", { name: "View" })).getByText("Grid"),
    );
    fireEvent.click(within(maybe()!).getByRole("button", { name: /^Maybe \d+$/ }));
    const section = maybe()!;
    expect(within(section).getByRole("button", { name: "Show Lightning Bolt" })).toBeTruthy();
    expect(within(section).getByRole("button", { name: "Show Arcane Signet" })).toBeTruthy();
    expect(within(section).getAllByLabelText("1 in Maybe")).toHaveLength(2);
    expect(section.querySelector("[data-slot=maybe-tile-actions]")).toBeNull();
    expect(
      within(section).queryByRole("button", { name: /to the deck|from Maybe|Swap in/ }),
    ).toBeNull();
    expect(within(section).queryByText("Has a problem")).toBeNull();
  });

  it("Copy decklist carries the deck alone (the owner's decision 3: exports leave Maybe out)", async () => {
    render(<DeckShareView deck={deck} cards={withMaybe} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy decklist" }));
    await act(async () => {
      await Promise.resolve();
    });
    const text = writeText.mock.calls[0][0];
    expect(text).toContain("Sol Ring");
    expect(text).not.toContain("Lightning Bolt");
    expect(text).not.toContain("Arcane Signet");
  });

  it("the buy menu buys the deck alone: Whole deck (100)", async () => {
    render(<DeckShareView deck={deck} cards={withMaybe} />);
    const trigger = screen.getByRole("button", { name: "Buy this deck" });
    fireEvent.pointerDown(trigger, { pointerType: "mouse", button: 0 });
    fireEvent.mouseDown(trigger, { button: 0 });
    fireEvent.click(trigger, { button: 0 });
    const menu = await screen.findByRole("menu", { name: "Buy this deck" });
    expect(within(menu).getAllByRole("menuitem")[0].textContent).toBe("Whole deck (100)");
    expect(within(menu).getAllByRole("menuitem")[0].getAttribute("href")).not.toContain("Bolt");
  });

  it("a deck with no Maybe card shows no section", () => {
    render(<DeckShareView deck={deck} cards={cards} />);
    expect(maybe()).toBeNull();
  });
});
