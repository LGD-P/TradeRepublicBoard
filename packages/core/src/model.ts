/**
 * TypeScript port of the Trade Republic data layer — must reproduce, byte for
 * byte, the canonical model emitted by `tr_board.py --emit-model` for every
 * fixture (see ../../../docs/MODEL.md and fixtures/).
 *
 * Parity strategy: all computation uses plain `number` (IEEE-754 double, exactly
 * like Python `float`), in the SAME operation order and the SAME iteration/sort
 * orders as the Python core. The only rounding is at the boundary, via `q()`,
 * which mirrors Python's `Decimal(str(x)).quantize(..., ROUND_HALF_UP)`.
 */
import Decimal from "decimal.js";

import type { Row } from "./csv.js";

// --- Model shape (the canonical, language-neutral contract) ----------------
export interface ModelInstrument { isin: string; name: string; }
export interface ModelEntry {
  date: string; kind: "buy" | "saveback" | "sell"; isin: string; name: string;
  price: string | null; shares: string | null; total: string | null;
  fee: string | null; comment: string | null;
}
export interface ModelTrade {
  date: string; dir: "BUY" | "SELL"; isin: string; name: string;
  qty: string | null; price: string | null; amount: string | null; fee: string | null;
}
export interface ModelPosition {
  isin: string; name: string; shares_held: string | null; avg_cost: string | null;
  remaining_cost: string | null; realised_gain: string | null;
}
export interface ModelMonth {
  year: number; month: number; buys: string | null; saveback: string | null;
  cost_of_month: string | null; cumulative_cost: string | null; portfolio_value: string | null;
}
export interface ModelTax {
  year: number; interest: string | null; realised_gain: string | null; contributions: string | null;
}
export interface Model {
  schema: number;
  instruments: ModelInstrument[];
  etf_journal: ModelEntry[];
  stock_trades: ModelTrade[];
  stock_positions: ModelPosition[];
  monthly_value: ModelMonth[];
  tax: ModelTax[];
}

// --- decimal quantiser (money 2dp, price 4dp, shares 10dp; ROUND_HALF_UP) ---
function q(x: number | null | undefined, places: number): string | null {
  if (x === null || x === undefined) return null;
  if (x === 0) x = 0; // normalise -0 (String(-0) === "0")
  return new Decimal(String(x)).toFixed(places, Decimal.ROUND_HALF_UP);
}

function num(v: string | undefined): number | null {
  const s = (v ?? "").trim();
  return s === "" ? null : Number(s);
}

function dayNum(date: string): number {
  const y = +date.slice(0, 4);
  const m = +date.slice(5, 7);
  const d = +date.slice(8, 10);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

function safeText(s: string): string {
  const c = s.charAt(0);
  return c === "=" || c === "+" || c === "-" || c === "@" ? "'" + s : s;
}

function isTrade(r: Row): boolean {
  return r.category === "TRADING" || r.type === "BUY" || r.type === "SELL";
}

function direction(r: Row): "BUY" | "SELL" {
  if (r.type.includes("SELL") || r.type.includes("SALE")) return "SELL";
  if (r.type === "BUY") return "BUY";
  return (num(r.amount) ?? 0) > 0 ? "SELL" : "BUY";
}

function isRoundupType(t: string): boolean {
  return t.includes("SPARE") || t.includes("ROUND");
}

function indexNames(rows: Row[]): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (r.symbol && r.name) {
      let m = counts.get(r.symbol);
      if (!m) counts.set(r.symbol, (m = new Map()));
      m.set(r.name, (m.get(r.name) ?? 0) + 1);
    }
  }
  const out = new Map<string, string>();
  for (const [isin, m] of counts) {
    let best: string | null = null;
    let bestCount = -1;
    for (const [name, cnt] of m) if (cnt > bestCount) [best, bestCount] = [name, cnt];
    out.set(isin, best!);
  }
  return out;
}

function displayName(r: Row, names: Map<string, string>): string {
  return safeText(names.get(r.symbol) || r.name || r.symbol || "?");
}

interface Trade {
  date: string;
  dir: "BUY" | "SELL";
  isin: string;
  name: string;
  qty: number;
  price: number;
  amount: number;
  fee: number;
}

function toTrade(r: Row, names: Map<string, string>): Trade {
  return {
    date: r.date,
    dir: direction(r),
    isin: r.symbol,
    name: displayName(r, names),
    qty: Math.abs(num(r.shares) ?? 0),
    price: num(r.price) ?? 0,
    amount: Math.abs(num(r.amount) ?? 0),
    fee: Math.abs(num(r.fee) ?? 0),
  };
}

interface Entry {
  date: string;
  kind: "buy" | "saveback" | "sell";
  isRoundup: boolean;
  isin: string;
  name: string;
  price: number | null;
  shares: number | null;
  total: number;
  fee: number;
}

/**
 * Indexes of the buys that are card round-ups (spare change).
 *
 * Trade Republic exports them as plain "Savings plan execution" buys, with no
 * dedicated type, so they are recognised by their shape: with card payments in
 * the export, one instrument receives several plan executions of irregular,
 * non-whole amounts. An amount seen 3+ times is a regular plan. A whole-euro
 * amount only counts right after another round-up, and never above the largest.
 */
function findRoundups(rows: Row[], buys: Row[], used: boolean[]): Set<number> {
  const found = new Set<number>();
  if (!rows.some((r) => r.type.startsWith("CARD_TRANSACTION"))) return found;
  const byIsin = new Map<string, { i: number; cents: number; day: number }[]>();
  buys.forEach((b, i) => {
    if (used[i] || !(b.description ?? "").trim().toLowerCase().startsWith("savings plan execution")) return;
    const p = { i, cents: Math.round(Math.abs(num(b.amount) ?? 0) * 100), day: dayNum(b.date) };
    const plan = byIsin.get(b.symbol);
    if (plan) plan.push(p);
    else byIsin.set(b.symbol, [p]);
  });
  for (const plan of byIsin.values()) {
    const seen = new Map<number, number>();
    for (const p of plan) seen.set(p.cents, (seen.get(p.cents) ?? 0) + 1);
    const odd = plan.filter((p) => p.cents % 100 !== 0 && seen.get(p.cents)! < 3);
    if (new Set(odd.map((p) => p.cents)).size < 2) continue;
    const largest = odd.reduce((m, p) => Math.max(m, p.cents), 0);
    for (const p of odd) found.add(p.i);
    for (const p of plan) {
      const whole = p.cents % 100 === 0 && seen.get(p.cents)! < 3 && p.cents <= largest;
      if (whole && odd.some((o) => p.day - o.day >= 0 && p.day - o.day <= 10)) found.add(p.i);
    }
  }
  return found;
}

function buildEtfJournal(rows: Row[], names: Map<string, string>): Entry[] {
  const fund = rows.filter((r) => isTrade(r) && r.asset_class === "FUND");
  const buys = fund.filter((r) => direction(r) === "BUY");
  const sells = fund.filter((r) => direction(r) === "SELL");
  const benefits = rows.filter((r) => r.type.startsWith("BENEFITS_"));

  const used = buys.map(() => false);
  const benefitOf = new Map<number, string>();
  const amount2 = (r: Row) => Math.abs(num(r.amount) ?? 0).toFixed(2);
  for (const cr of benefits) {
    const m = amount2(cr);
    const d = cr.date;
    let best = -1;
    let bkey: [number, number] | null = null;
    for (let i = 0; i < buys.length; i++) {
      if (used[i] || amount2(buys[i]) !== m) continue;
      const db = buys[i].date;
      const key: [number, number] = [db >= d ? 0 : 1, Math.abs(dayNum(db) - dayNum(d))];
      if (bkey === null || key[0] < bkey[0] || (key[0] === bkey[0] && key[1] < bkey[1])) {
        bkey = key;
        best = i;
      }
    }
    if (best >= 0) {
      used[best] = true;
      benefitOf.set(best, cr.type);
    }
  }

  // Round-ups stay "buy" entries (the holder's own money), only flagged.
  const roundups = findRoundups(rows, buys, used);
  const entries: Entry[] = [];
  buys.forEach((b, i) => {
    const roundup = roundups.has(i) || (benefitOf.has(i) && isRoundupType(benefitOf.get(i)!));
    const benefit = benefitOf.has(i) && !roundup;
    entries.push({
      date: b.date,
      kind: benefit ? "saveback" : "buy",
      isRoundup: roundup,
      isin: b.symbol,
      name: displayName(b, names),
      price: num(b.price),
      shares: num(b.shares),
      total: Math.abs(num(b.amount) ?? 0),
      fee: Math.abs(num(b.fee) ?? 0),
    });
  });
  for (const v of sells) {
    entries.push({
      date: v.date,
      kind: "sell",
      isRoundup: false,
      isin: v.symbol,
      name: displayName(v, names),
      price: num(v.price),
      shares: -Math.abs(num(v.shares) ?? 0),
      total: -Math.abs(num(v.amount) ?? 0),
      fee: Math.abs(num(v.fee) ?? 0),
    });
  }

  const rank: Record<string, number> = { buy: 0, sell: 0, saveback: 1 };
  return stableSort(entries, (a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (rank[a.kind] !== rank[b.kind]) return rank[a.kind] - rank[b.kind];
    if (a.name !== b.name) return a.name < b.name ? -1 : 1;
    return 0;
  });
}

interface Position {
  qty: number;
  cost: number;
  name: string;
  isin: string;
}

function positionsWac(trades: Trade[]) {
  const state = new Map<string, Position>();
  const realYear = new Map<string, number>();
  const realIsin = new Map<string, number>();
  const sorted = stableSort(trades, (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const t of sorted) {
    let s = state.get(t.isin);
    if (!s) state.set(t.isin, (s = { qty: 0, cost: 0, name: t.name, isin: t.isin }));
    if (t.dir === "BUY") {
      s.qty += t.qty;
      s.cost += t.qty * t.price + t.fee;
    } else {
      const wac = s.qty ? s.cost / s.qty : 0;
      const gain = t.qty * t.price - t.qty * wac - t.fee;
      const y = t.date.slice(0, 4);
      realYear.set(y, (realYear.get(y) ?? 0) + gain);
      realIsin.set(t.isin, (realIsin.get(t.isin) ?? 0) + gain);
      s.cost -= t.qty * wac;
      s.qty -= t.qty;
    }
  }
  return { state, realYear, realIsin };
}

function coveredMonths(entries: Entry[]): [number, number][] {
  if (entries.length === 0) return [];
  let lo = entries[0].date;
  let hi = entries[0].date;
  for (const e of entries) {
    if (e.date < lo) lo = e.date;
    if (e.date > hi) hi = e.date;
  }
  let y = +lo.slice(0, 4);
  let m = +lo.slice(5, 7);
  const hy = +hi.slice(0, 4);
  const hm = +hi.slice(5, 7);
  const out: [number, number][] = [];
  while (y < hy || (y === hy && m <= hm)) {
    out.push([y, m]);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

function monthlyHistoricValue(entries: Entry[], months: [number, number][]): number[] {
  const SEP = " ";
  const monthPrice = new Map<string, number>();
  const monthShares = new Map<string, number>();
  const names: string[] = [];
  for (const e of entries) {
    const ym = e.date.slice(0, 7);
    const key = e.name + SEP + ym;
    if (e.price) monthPrice.set(key, e.price);
    monthShares.set(key, (monthShares.get(key) ?? 0) + (e.shares ?? 0));
    if (!names.includes(e.name)) names.push(e.name);
  }
  const cum = new Map<string, number>();
  const lastPrice = new Map<string, number>();
  const values: number[] = [];
  for (const [y, m] of months) {
    const ym = `${y}-${String(m).padStart(2, "0")}`;
    for (const name of names) {
      const key = name + SEP + ym;
      if (monthPrice.has(key)) lastPrice.set(name, monthPrice.get(key)!);
      cum.set(name, (cum.get(name) ?? 0) + (monthShares.get(key) ?? 0));
    }
    let v = 0;
    for (const name of names) if (lastPrice.has(name)) v += cum.get(name)! * lastPrice.get(name)!;
    values.push(v);
  }
  return values;
}

function commentCode(e: Entry): string | null {
  if (e.isRoundup) return "card_roundup";
  if (e.kind === "saveback") return "card_saveback";
  if (e.kind === "sell") return "sell";
  return null;
}

export function computeModel(rows: Row[]): Model {
  const names = indexNames(rows);
  const entries = buildEtfJournal(rows, names);
  const single = rows
    .filter((r) => isTrade(r) && r.asset_class !== "FUND" && r.symbol)
    .map((r) => toTrade(r, names));
  const etfTrades = rows
    .filter((r) => isTrade(r) && r.asset_class === "FUND" && r.symbol)
    .map((r) => toTrade(r, names));

  const { realYear: realEtfYear } = positionsWac(etfTrades);
  const { state: stockState, realYear: realStockYear, realIsin: realStockIsin } = positionsWac(single);

  const realYear = new Map<string, number>();
  for (const [y, g] of realEtfYear) realYear.set(y, (realYear.get(y) ?? 0) + g);
  for (const [y, g] of realStockYear) realYear.set(y, (realYear.get(y) ?? 0) + g);

  // tax summary
  const tax = new Map<string, { interest: number; gain: number; contrib: number }>();
  const slot = (a: string) => {
    let s = tax.get(a);
    if (!s) tax.set(a, (s = { interest: 0, gain: 0, contrib: 0 }));
    return s;
  };
  for (const r of rows) if (r.type === "INTEREST_PAYMENT") slot(r.date.slice(0, 4)).interest += num(r.amount) ?? 0;
  for (const e of entries) if (e.kind !== "sell") slot(String(+e.date.slice(0, 4))).contrib += e.total;
  for (const [y, g] of realYear) slot(y).gain += g;

  const months = coveredMonths(entries);
  const values = monthlyHistoricValue(entries, months);
  const monthly: ModelMonth[] = [];
  let cum = 0;
  months.forEach(([y, m], idx) => {
    let mb = 0;
    let ms = 0;
    for (const e of entries) {
      if (+e.date.slice(0, 4) === y && +e.date.slice(5, 7) === m) {
        if (e.kind === "buy") mb += e.total;
        else if (e.kind === "saveback") ms += e.total;
      }
    }
    cum += mb + ms;
    monthly.push({
      year: y,
      month: m,
      buys: q(mb, 2),
      saveback: q(ms, 2),
      cost_of_month: q(mb + ms, 2),
      cumulative_cost: q(cum, 2),
      portfolio_value: q(values[idx], 2),
    });
  });

  const byIsin = <T extends { isin: string }>(a: T, b: T) =>
    a.isin < b.isin ? -1 : a.isin > b.isin ? 1 : 0;
  const byName = <T extends { name: string }>(a: T, b: T) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

  return {
    schema: 1,
    instruments: [...names.entries()]
      .map(([isin, name]) => ({ isin, name }))
      .sort(byIsin),
    etf_journal: entries.map((e) => ({
      date: e.date,
      kind: e.kind,
      isin: e.isin,
      name: e.name,
      price: q(e.price, 4),
      shares: q(e.shares, 10),
      total: q(e.total, 2),
      fee: q(e.fee, 2),
      comment: commentCode(e),
    })),
    stock_trades: stableSort(single, (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map((t) => ({
      date: t.date,
      dir: t.dir,
      isin: t.isin,
      name: t.name,
      qty: q(t.qty, 10),
      price: q(t.price, 4),
      amount: q(t.amount, 2),
      fee: q(t.fee, 2),
    })),
    stock_positions: [...stockState.values()].sort(byName).map((s) => ({
      isin: s.isin,
      name: s.name,
      shares_held: q(s.qty, 10),
      avg_cost: q(s.qty ? s.cost / s.qty : 0, 4),
      remaining_cost: q(s.cost, 2),
      realised_gain: q(realStockIsin.get(s.isin) ?? 0, 2),
    })),
    monthly_value: monthly,
    tax: [...tax.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([y, d]) => ({
        year: +y,
        interest: q(d.interest, 2),
        realised_gain: q(d.gain, 2),
        contributions: q(d.contrib, 2),
      })),
  };
}

/** Stable sort (Node's Array.sort is stable, but be explicit for clarity). */
function stableSort<T>(arr: T[], cmp: (a: T, b: T) => number): T[] {
  return arr
    .map((v, i) => [v, i] as [T, number])
    .sort((a, b) => cmp(a[0], b[0]) || a[1] - b[1])
    .map(([v]) => v);
}
