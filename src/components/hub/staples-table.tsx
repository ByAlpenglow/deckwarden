"use client";

/**
 * Hub staples list with the budget-tier toggle (P2.4). The tier filter is
 * client-side over the server-fetched top-N — no extra queries, and the hub
 * page stays ISR-cacheable because nothing here is per-viewer. Budget
 * figures are computed from the same real rows ("N at $5 or less"); an
 * empty tier says so honestly instead of padding the list. The tiers are the
 * site's one budget vocabulary (Y1, `@/lib/recommend/budget`) — inclusive,
 * so a card at exactly $5.00 shows under "≤ $5 a card".
 *
 * U7b (WAVE5.md D8): the list folds at 25 rows behind "Show all {n}". Every
 * row of the tier is rendered, the ones past the fold `hidden`, so the ISR
 * HTML still carries all 100 for crawlers (the /sets precedent) and nothing
 * moves at hydration: the server render and the first client render share
 * one state, the All tier folded. The fold is one-way and outlives a tier
 * change (a reader who asked for everything keeps everything); a tier with
 * 25 rows or fewer folds nothing and shows no button; the rank column keeps
 * counting the tier. No motion: the rows appear (D0, no entry fades on
 * page-like surfaces).
 */
import Link from "next/link";
import { useMemo, useState } from "react";

import { Segmented } from "@/components/deck/segmented";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BUDGET_OPTIONS, type BudgetTier, withinBudget } from "@/lib/recommend/budget";

/** Rows shown before "Show all {n}" (U7b). */
export const STAPLES_FOLD = 25;

export interface StapleItem {
  id: string;
  name: string;
  primaryType: string | null;
  costValue: number | null;
  /** numeric string from the DB, or null when unpriced. */
  cheapestUsd: string | null;
}

function underTier(staple: StapleItem, tier: BudgetTier): boolean {
  return withinBudget(staple.cheapestUsd === null ? null : Number(staple.cheapestUsd), tier);
}

export function StaplesTable({ staples }: { staples: StapleItem[] }) {
  const [tier, setTier] = useState<BudgetTier>("all");
  const [expanded, setExpanded] = useState(false);

  const counts = useMemo(
    () => ({
      under5: staples.filter((s) => underTier(s, "5")).length,
      under1: staples.filter((s) => underTier(s, "1")).length,
    }),
    [staples],
  );
  const shown = useMemo(() => staples.filter((s) => underTier(s, tier)), [staples, tier]);
  const folded = !expanded && shown.length > STAPLES_FOLD;

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented label="Budget" options={BUDGET_OPTIONS} value={tier} onChange={setTier} />
        <p className="text-muted-foreground text-xs tabular-nums">
          {counts.under5} of {staples.length} at $5 or less · {counts.under1} at $1 or less
        </p>
      </div>

      {shown.length === 0 ? (
        <p className="text-muted-foreground mt-3 text-sm">
          None of these staples fit that budget right now.
        </p>
      ) : (
        <>
          {/* U10a (WAVE5.md D10): the Table primitive; the fold's `hidden` rows
              and the tabular cells as before. */}
          <div className="mt-3">
            <Table className="min-w-[28rem]">
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead>
                  <TableHead>Card</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>MV</TableHead>
                  <TableHead>Price</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((s, i) => (
                  <TableRow key={s.id} hidden={folded && i >= STAPLES_FOLD}>
                    <TableCell className="text-muted-foreground text-xs tabular-nums">
                      {i + 1}
                    </TableCell>
                    <TableCell>
                      <Link
                        href={`/cards/${s.id}`}
                        prefetch={false}
                        className="font-medium hover:underline"
                      >
                        {s.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{s.primaryType ?? "—"}</TableCell>
                    <TableCell className="tabular-nums">{s.costValue ?? "—"}</TableCell>
                    <TableCell className="tabular-nums">
                      {s.cheapestUsd !== null ? `${s.cheapestUsd}` : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {folded && (
            <div className="mt-3">
              <Button type="button" variant="outline" size="sm" onClick={() => setExpanded(true)}>
                Show all {shown.length}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
