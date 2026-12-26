/**
 * Compound-interest projection for a small, regular investment. Pure arithmetic
 * on an assumed constant rate: an illustration, never a forecast.
 */
import type { SourceMonth, Sources } from "./view.js";

export interface Projection {
  paid: number;              // starting amount + monthly payments
  simpleInterest: number;    // interest earned on the money paid in
  compoundInterest: number;  // interest earned on earlier interest
  total: number;
}

/** `start` grows for `years`, plus `monthly` paid in at the end of each month. */
export function projectCompound(start: number, monthly: number, annualRate: number, years: number): Projection {
  const months = Math.round(years * 12);
  const rate = Math.pow(1 + annualRate, 1 / 12) - 1;
  const growth = Math.pow(1 + rate, months);
  const paid = start + monthly * months;
  const total = start * growth + (rate ? (monthly * (growth - 1)) / rate : monthly * months);
  const simpleInterest = rate * (start * months + (monthly * months * (months - 1)) / 2);
  return { paid, simpleInterest, compoundInterest: total - paid - simpleInterest, total };
}

type Source = "regular" | "roundup" | "saveback";

/** Months the recent average covers, as [start, end) indexes; null if never used. */
function recentWindow(months: SourceMonth[], source: Source, window: number): [number, number] | null {
  const first = months.findIndex((m) => m[source] > 0);
  if (first < 0) return null;
  const end = months.length - first > 1 ? months.length - 1 : months.length;
  return [Math.max(first, end - window), end];
}

/**
 * Recent average per month of one source, over at most `window` months. The last
 * month is skipped when possible (an export often stops midway through it), and
 * the average starts at the source's first month, not before it existed.
 */
export function monthlyPace(months: SourceMonth[], source: Source, window = 6): number {
  const w = recentWindow(months, source, window);
  if (!w) return 0;
  return months.slice(...w).reduce((s, m) => s + m[source], 0) / (w[1] - w[0]);
}

/** One thing the money goes into: an ETF bought regularly, round-up or saveback. */
export interface PlanLine {
  key: string;      // the ETF's ISIN, "roundup" or "saveback"
  name: string;     // the ETF's name, empty for the other two
  start: number;    // today's value
  monthly: number;  // recent pace
}

/**
 * Starting point of the simulator: what is held today and what goes in each
 * month. The ETF lines share one window, so they add up to the regular pace.
 */
export function currentPlan(sources: Sources, window = 6): PlanLine[] {
  const w = recentWindow(sources.monthly, "regular", window);
  const lines: PlanLine[] = sources.regularByEtf.map((e) => ({
    key: e.isin, name: e.name, start: e.value,
    monthly: w ? e.monthly.slice(...w).reduce((s, x) => s + x, 0) / (w[1] - w[0]) : 0,
  }));
  lines.sort((a, b) => b.monthly - a.monthly || b.start - a.start);
  for (const key of ["roundup", "saveback"] as const)
    lines.push({ key, name: "", start: sources[key].value, monthly: monthlyPace(sources.monthly, key, window) });
  return lines.filter((l) => l.start > 0 || l.monthly > 0);
}

/** Bring `amounts` to a new total, keeping their proportions (equal parts from zero). */
export function scaleTo(amounts: number[], total: number): number[] {
  const sum = amounts.reduce((s, x) => s + x, 0);
  return amounts.map((x) => (sum > 0 ? (x / sum) * total : total / amounts.length));
}
