/**
 * Compound-interest projection for a small, regular investment. Pure arithmetic
 * on an assumed constant rate: an illustration, never a forecast.
 */
import type { SourceMonth } from "./view.js";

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

/**
 * Recent average per month of one source, over at most `window` months. The last
 * month is skipped when possible (an export often stops midway through it), and
 * the average starts at the source's first month, not before it existed.
 */
export function monthlyPace(months: SourceMonth[], source: "regular" | "roundup" | "saveback", window = 6): number {
  const first = months.findIndex((m) => m[source] > 0);
  if (first < 0) return 0;
  const active = months.slice(first);
  const recent = (active.length > 1 ? active.slice(0, -1) : active).slice(-window);
  return recent.reduce((s, m) => s + m[source], 0) / recent.length;
}
