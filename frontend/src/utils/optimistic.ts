export type PendingMutation =
  | { jobId: string; kind: 'bulk-move'; to: string; companyIds: number[] }
  | { jobId: string; kind: 'move-all'; source: string; target: string };

export interface CompanyLike {
  id: string;
  column: string;
  company_name: string;
}

export interface OverlayResult<T extends CompanyLike> {
  companies: T[];
  totals: Record<string, number>;
}

/**
 * Apply optimistic overlay for a set of pending mutations.
 * - For bulk-move, uses a pre-move snapshot per mutation to compute source counts correctly
 * - For move-all, empties source totals and increments target by moved count from totals snapshot
 */
export function applyOptimisticOverlay<T extends CompanyLike>(
  companies: T[],
  totalsByColumn: Record<string, number>,
  mutations: PendingMutation[],
): OverlayResult<T> {
  let overlayCompanies: T[] = companies;
  let overlayTotals: Record<string, number> = { ...totalsByColumn };

  for (const m of mutations) {
    if (m.kind === 'bulk-move') {
      const before = overlayCompanies;
      const ids = new Set(m.companyIds);
      // Move visible companies based on the pre-move snapshot
      overlayCompanies = before.map((c) => (ids.has(parseInt(c.id)) ? { ...c, column: m.to } : c));

      // Adjust totals based on items' previous columns from the snapshot
      const bySource: Record<string, number> = {};
      before.forEach((c) => {
        if (ids.has(parseInt(c.id))) {
          bySource[c.column] = (bySource[c.column] ?? 0) + 1;
        }
      });
      for (const [src, count] of Object.entries(bySource)) {
        if (src !== m.to) {
          overlayTotals[src] = Math.max(0, (overlayTotals[src] ?? 0) - count);
          overlayTotals[m.to] = (overlayTotals[m.to] ?? 0) + count;
        }
      }
    } else if (m.kind === 'move-all') {
      // Move all visible companies from source to target
      overlayCompanies = overlayCompanies.map((c) => (c.column === m.source ? { ...c, column: m.target } : c));
      // Use header totals to reflect complete move-all (includes not-yet-loaded items)
      const movedCount = overlayTotals[m.source] ?? 0;
      overlayTotals[m.source] = 0;
      overlayTotals[m.target] = (overlayTotals[m.target] ?? 0) + movedCount;
    }
  }

  return { companies: overlayCompanies, totals: overlayTotals };
}


