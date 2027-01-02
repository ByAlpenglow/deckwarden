// @vitest-environment node
/**
 * /l/[slug], the build action's gate (LATER row 508), rendered the way the
 * server renders it: the real page with its loaders mocked, as the commander
 * hub's test does. A leader whose current unconditional status in Standard is
 * `legal` gets the pinned build anchor; a banned or not-legal one is shown
 * for reference with its label and no build action, and keeps its link to
 * the card page. `loadLeaderStatus` answers `legal` when the leader has no
 * such row, and reads no conditional row, so a pair ban blocks nothing.
 */
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FORMAT_ID } from "@/db/seed-data";

const mocks = vi.hoisted(() => ({
  getLeader: vi.fn(),
  loadDefaultPrinting: vi.fn(),
  loadLeaderStatus: vi.fn(),
  loadOpLeaderSiblings: vi.fn(),
  loadTopFinishes: vi.fn(),
  resolveCardArt: vi.fn(),
}));

vi.mock("./leader", () => ({ getLeader: mocks.getLeader }));
vi.mock("@/lib/hub/queries", () => ({
  loadDefaultPrinting: mocks.loadDefaultPrinting,
  loadLeaderStatus: mocks.loadLeaderStatus,
  loadOpLeaderSiblings: mocks.loadOpLeaderSiblings,
}));
vi.mock("@/lib/tournaments/queries", () => ({
  TOP_FINISHES_SHOWN: 8,
  loadTopFinishes: mocks.loadTopFinishes,
}));
vi.mock("@/lib/cards/art", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cards/art")>()),
  resolveCardArt: mocks.resolveCardArt,
}));

const { default: LeaderHubPage, revalidate } = await import("./page");

const LEADER = {
  id: "f17abc33-b7f1-51b2-9a61-7f3af8c60d6a",
  gameId: 2,
  name: "Enel",
  slug: "enel-op15-058",
  externalKey: "OP15-058",
  primaryType: "Leader",
  costValue: null,
  colorsMask: 1,
  ciMask: 1,
  isLeaderCandidate: true,
  isPreview: false,
  isRemoved: false,
  cheapestUsd: null,
  popularity: null,
  attrs: {
    category: "leader",
    type_line: "Leader — Sky Island",
    oracle_text: "[Activate: Main] [Once Per Turn] Draw 1 card.",
    traits: ["Sky Island"],
    life: 5,
    power_num: 5000,
  },
};

const BUILD =
  /<a[^>]*href="\/decks\/new\?game=optcg&amp;leader=OP15-058"[^>]*>Build with this leader<\/a>/;
const CARD_PAGE = `href="/cards/${LEADER.id}"`;

async function renderHub(): Promise<string> {
  const stream = await renderToReadableStream(
    await LeaderHubPage({
      params: Promise.resolve({ slug: LEADER.slug }),
      searchParams: Promise.resolve({}),
    }),
  );
  await stream.allReady;
  return new Response(stream).text();
}

beforeEach(() => {
  mocks.getLeader.mockReset().mockResolvedValue(LEADER);
  mocks.loadDefaultPrinting.mockReset().mockResolvedValue(null);
  mocks.resolveCardArt.mockReset().mockResolvedValue(null);
  mocks.loadLeaderStatus.mockReset().mockResolvedValue("legal");
  mocks.loadOpLeaderSiblings.mockReset().mockResolvedValue([]);
  mocks.loadTopFinishes.mockReset().mockResolvedValue({ total: 0, finishes: [] });
});

describe("/l/[slug]: the build action (LATER row 508)", () => {
  it("a legal leader keeps the pinned build anchor, and the page uses daily ISR", async () => {
    expect(revalidate).toBe(86400);
    const html = await renderHub();
    expect(html).toMatch(/<main id="main"[^>]*data-game="optcg"/);
    expect(html).toMatch(BUILD);
    expect(html).not.toContain("in Standard</span>");
    expect(html).toContain(CARD_PAGE);
    // The status read is Standard's, for this leader.
    expect(mocks.loadLeaderStatus).toHaveBeenCalledWith(FORMAT_ID.optcgStandard, LEADER.id);
  });

  it.each([
    ["banned", "banned"],
    ["not_legal", "not legal"],
    ["restricted", "restricted"],
  ])(
    "a %s leader is shown for reference: its label, the card link, and no build action",
    async (status, words) => {
      mocks.loadLeaderStatus.mockResolvedValue(status);
      const html = await renderHub();
      expect(html.replace(/<!-- -->/g, "")).toContain(`${words} in Standard</span>`);
      expect(html).not.toMatch(BUILD);
      expect(html).not.toContain("/decks/new");
      expect(html).not.toContain("Build with this leader");
      // The page is still the leader's: its name, its text and the way to its card.
      expect(html).toContain("Enel");
      expect(html).toContain("Draw 1 card.");
      expect(html).toContain(CARD_PAGE);
    },
  );
});
