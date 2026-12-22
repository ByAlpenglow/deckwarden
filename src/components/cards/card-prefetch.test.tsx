import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import type Link from "next/link";
import { describe, expect, it, vi } from "vitest";

import { ComboList } from "@/components/combos/combo-list";
import { MetaLensTable } from "@/components/hub/meta-lens-table";
import { StaplesTable } from "@/components/hub/staples-table";
import { getAdapter } from "@/lib/games/registry";

// Next schedules its viewport requests only in production. Capture the
// value passed to Link so an omitted prop cannot look like an explicit false.
vi.mock("next/link", () => ({
  default: ({ href, prefetch, children }: ComponentProps<typeof Link>) => (
    <a href={String(href)} data-prefetch={String(prefetch)}>
      {children}
    </a>
  ),
}));

describe("links from card lists", () => {
  it("preserves card destinations without fetching each visible card on render", () => {
    const card = { id: "sol-ring", name: "Sol Ring" };
    render(
      <>
        <StaplesTable
          staples={[{ ...card, primaryType: "Artifact", costValue: 1, cheapestUsd: null }]}
        />
        <MetaLensTable rows={[{ ...card, lists: 4, top4: 1 }]} totalLists={5} />
        <ComboList
          combosMeta={getAdapter("mtg").capabilities.combos!}
          combos={[
            {
              id: 1,
              externalKey: "example",
              results: [],
              templates: [],
              popularity: null,
              pieces: [{ ...card, externalKey: "ring" }],
            },
          ]}
        />
      </>,
    );
    const links = screen.getAllByRole("link", { name: card.name });
    expect(links).toHaveLength(3);
    for (const link of links) {
      expect(link.getAttribute("href")).toBe("/cards/sol-ring");
      expect(link.dataset.prefetch).toBe("false");
    }
  });
});
