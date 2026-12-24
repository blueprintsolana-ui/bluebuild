/** Plain figures for the pitch deck page, kept free of React so they can be unit tested. */
type Estimate = { volume: string; unit_cost_usd: number; notes?: string };
type Part = { count: number; cost_usd?: number };

export function money(value: number): string {
  return value >= 1000 ? `$${Math.round(value).toLocaleString("en-US")}` : `$${value.toFixed(2)}`;
}

/** Units in a production run: "1,000 units" -> 1000, "10k" -> 10000, otherwise null. */
export function runSize(volume: string): number | null {
  const match = volume.replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*(k|m)?\b/i);
  if (!match) return null;
  const size = Number(match[1]) * ({ k: 1_000, m: 1_000_000 }[match[2]?.toLowerCase() as "k" | "m"] || 1);
  return size > 0 ? size : null;
}

/** Cost per unit for each run, smallest first, with the one-time tooling shared across the run. */
export function costRows(estimates: Estimate[], toolingUsd?: number | null) {
  return estimates
    .map((estimate) => {
      const size = runSize(estimate.volume);
      const tooling = toolingUsd && size ? toolingUsd / size : 0;
      return { volume: estimate.volume, size: size || 0, unit: estimate.unit_cost_usd, tooling, total: estimate.unit_cost_usd + tooling, notes: estimate.notes || "" };
    })
    .sort((a, b) => a.size - b.size);
}

export function partsHeadline(parts: Part[]): string {
  const count = parts.reduce((sum, part) => sum + part.count, 0);
  const total = parts.reduce((sum, part) => sum + (part.cost_usd || 0), 0);
  return `${count} part${count === 1 ? "" : "s"}${total > 0 ? `, ${money(total)} in total` : ""}`;
}

/** Long spec sentences are cut at a natural pause. */
export function shortSpec(value: string, limit = 110): string {
  if (value.length <= limit) return value;
  const cut = value.slice(0, limit);
  const pause = Math.max(cut.lastIndexOf("; "), cut.lastIndexOf(", "), cut.lastIndexOf(". "));
  return `${cut.slice(0, pause > 40 ? pause : cut.lastIndexOf(" "))}…`;
}
