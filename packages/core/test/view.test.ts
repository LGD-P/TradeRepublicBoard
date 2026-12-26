import { basename, dirname, join } from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { missingColumns, parseCsv } from "../src/csv.js";
import { computeModel, type Model } from "../src/model.js";
import { computeView } from "../src/view.js";

const here = dirname(fileURLToPath(import.meta.url));
const FIX = join(here, "..", "..", "..", "fixtures");

function view(name: string) {
  const csv = readFileSync(join(FIX, "cases", basename(name) + ".csv"), "utf-8");
  return computeView(computeModel(parseCsv(csv)));
}

describe("computeView (fallback = last transaction prices)", () => {
  it("aggregates KPIs and allocation for a DCA portfolio", () => {
    const v = view("basic_dca");
    // two ETFs, contributions + saveback add up to total cost
    expect(v.etfs.length).toBe(2);
    expect(v.kpis.totalCost).toBeCloseTo(v.kpis.contributions + v.kpis.savebackReceived, 6);
    // current value = sum of holdings valued at last price
    const sum = v.etfs.reduce((s, e) => s + e.value, 0);
    expect(v.kpis.currentValue).toBeCloseTo(sum, 6);
    // allocation shares sum to ~100%
    const pct = v.allocation.reduce((s, a) => s + a.pct, 0);
    expect(pct).toBeCloseTo(1, 6);
    // value-over-time series has one point per covered month, last = current value
    expect(v.series.length).toBeGreaterThan(0);
    expect(v.series[v.series.length - 1].value).toBeCloseTo(v.kpis.currentValue, 6);
    expect(v.pricesAreFallback).toBe(true);
  });

  it("splits monthly investment between usual buys, round-ups and saveback", () => {
    const s = view("roundup_savings_plan").sources;
    expect(s.monthly.map((m) => [m.regular, m.roundup, m.saveback].map((x) => +x.toFixed(2)))).toEqual([
      [83.33, 8.92, 9.1],
      [101.1, 16.86, 8.2],   // the manual 17.77 order is a usual buy
      [158.33, 9.48, 0],     // so is the raised 75.00 plan
    ]);
    for (const m of s.monthly) expect(m.total).toBeCloseTo(m.regular + m.roundup + m.saveback, 6);
    // last price 104.50: 2.50/101 + 6.42/101.5 + 11.86/102.5 + 5/103 + 9.48/104.5 shares
    expect(s.roundup.invested).toBeCloseTo(35.26, 2);
    expect(s.roundup.value).toBeCloseTo(35.84, 2);
    expect(s.roundup.gain).toBeCloseTo(s.roundup.value - s.roundup.invested, 6);
  });

  it("counts round-ups as the holder's own money, not as a gift", () => {
    const v = view("roundup_savings_plan");
    expect(v.kpis.contributions).toBeCloseTo(v.sources.regular.invested + v.sources.roundup.invested, 6);
    expect(v.kpis.savebackReceived).toBeCloseTo(17.3, 6);
    expect(v.kpis.savebackContribution).toBeCloseTo(v.sources.saveback.value, 6);
  });

  it("computes weighted-average-cost stock P/L", () => {
    const v = view("stock_partial_sell");
    expect(v.stocks.length).toBe(1);
    const apple = v.stocks[0];
    expect(apple.realised).toBeCloseTo(103.0, 2); // 5 @225 vs WAC 204.20, -1 fee
    expect(apple.shares).toBeCloseTo(5, 6);
    expect(v.realisedTotal).toBeCloseTo(103.0, 2);
  });

  it("honours an explicit prices map", () => {
    const csv = readFileSync(join(FIX, "cases", "single_buy.csv"), "utf-8");
    const model = computeModel(parseCsv(csv));
    const isin = model.instruments[0].isin;
    const v = computeView(model, { [isin]: 200 });
    expect(v.pricesAreFallback).toBe(false);
    expect(v.etfs[0].price).toBe(200);
    expect(v.etfs[0].value).toBeCloseTo(v.etfs[0].shares * 200, 6);
  });
});

describe("annual performance", () => {
  type Move = [date: string, kind: "buy" | "saveback" | "sell", shares: number, price: number];
  /** One-ETF model: each month's value uses the last price seen, like computeModel. */
  function model(moves: Move[]): Model {
    const etf_journal = moves.map(([date, kind, shares, price]) => ({
      date, kind, isin: "X", name: "ETF X", price: String(price), shares: String(shares),
      total: String(shares * price), fee: "0", comment: "" }));
    const ym = (d: string) => +d.slice(0, 4) * 12 + +d.slice(5, 7) - 1;
    const monthly_value = [];
    for (let k = ym(moves[0][0]); k <= ym(moves[moves.length - 1][0]); k++) {
      const seen = moves.filter((m) => ym(m[0]) <= k);
      const held = seen.reduce((s, m) => s + m[2], 0);
      monthly_value.push({ year: Math.floor(k / 12), month: (k % 12) + 1, buys: null, saveback: null,
        cost_of_month: null, cumulative_cost: "0", portfolio_value: String(held * seen[seen.length - 1][3]) });
    }
    return { etf_journal, stock_trades: [], stock_positions: [], instruments: [], monthly_value, tax: [] } as unknown as Model;
  }

  it("gives each calendar year its own gain and return", () => {
    const [a, b] = computeView(model([
      ["2024-01-01", "buy", 10, 100],    // 1000 in, worth 1200 at the end of 2024
      ["2024-12-31", "saveback", 1, 120],
      ["2025-12-31", "buy", 1, 132],     // 11 x 120 = 1320 grows to 1452
    ])).annual;
    expect([a.year, a.fromMonth, a.toMonth, a.startValue, a.invested, a.endValue]).toEqual([2024, 1, 12, 0, 1120, 1320]);
    expect(a.gain).toBeCloseTo(200, 6);
    expect(a.pct).toBeCloseTo(0.2, 6);   // the December saveback had no time to work
    expect(b.startValue).toBeCloseTo(1320, 6);
    expect(b.gain).toBeCloseTo(132, 6);
    expect(b.pct).toBeCloseTo(0.1, 6);
  });

  it("weighs a payment by the time it was invested", () => {
    const [a] = computeView(model([["2025-01-01", "buy", 10, 100], ["2025-07-02", "buy", 10, 100], ["2025-12-31", "buy", 1, 110]])).annual;
    expect(a.gain).toBeCloseTo(200, 6);
    expect(a.pct).toBeCloseTo(200 / 1500, 3);  // 1000 all year + 1000 for half of it
  });

  it("splits the fees by year", () => {
    const m = model([["2024-06-01", "buy", 10, 100], ["2025-06-01", "buy", 1, 100], ["2025-07-01", "sell", -1, 100]]);
    m.etf_journal.forEach((e, i) => (e.fee = ["1.00", "0.50", "1.00"][i]));
    const v = computeView(m);
    expect(v.annual.map((y) => y.fees)).toEqual([1, 1.5]);
    expect(v.kpis.fees).toBeCloseTo(2.5, 6);
  });

  it("does not take a sale for a loss", () => {
    const [a, b] = computeView(model([["2024-06-01", "buy", 10, 100], ["2025-06-01", "sell", -5, 120]])).annual;
    expect(a.gain).toBeCloseTo(0, 6);
    expect(b.invested).toBeCloseTo(-600, 6);
    expect(b.gain).toBeCloseTo(200, 6);
  });

  it("adds up to the overall gain, and copes with one day of data or none", () => {
    for (const name of ["basic_dca", "roundup_savings_plan", "rounding", "etf_sell"]) {
      const v = view(name);
      expect(v.annual.reduce((s, y) => s + y.gain, 0)).toBeCloseTo(v.kpis.gain, 6);
    }
    expect(view("single_buy").annual[0].pct).toBeCloseTo(view("single_buy").kpis.gainPct, 6);
    expect(view("empty").annual).toEqual([]);
  });
});

describe("usual buys per ETF", () => {
  it("adds up to the regular source", () => {
    const s = view("basic_dca").sources;
    expect(s.regularByEtf.reduce((a, e) => a + e.value, 0)).toBeCloseTo(s.regular.value, 6);
    s.monthly.forEach((m, i) =>
      expect(s.regularByEtf.reduce((a, e) => a + e.monthly[i], 0)).toBeCloseTo(m.regular, 6));
  });
});

describe("ETF sales", () => {
  // World: 10 bought at 100, 5 sold at 120 (now 120). S&P: 1 bought at 500, sold at 550.
  const v = view("etf_sell");
  const [world, sp] = ["IE00B4L5Y983", "IE00B5BMR087"];

  it("keeps the money taken out in the overall gain", () => {
    expect(v.kpis.currentValue).toBeCloseTo(600, 6);
    expect(v.kpis.totalCost).toBeCloseTo(350, 6);      // 1500 in - 1150 out
    expect(v.kpis.gain).toBeCloseTo(250, 6);           // 200 on World + 50 on S&P
    expect(v.kpis.gainPct).toBeCloseTo(250 / 1500, 6);
  });

  it("does the same per ETF, even once fully sold", () => {
    const of = (isin: string) => v.etfs.find((e) => e.isin === isin)!;
    expect([of(world).gain, of(world).gainPct]).toEqual([200, 0.2]);
    expect([of(sp).value, of(sp).gain, of(sp).gainPct]).toEqual([0, 50, 0.1]);
    expect(v.byAsset[world].avgCost).toBeCloseTo(100, 6);
  });

  it("agrees between the chart, the years and the total", () => {
    const last = v.series[v.series.length - 1];
    expect(last.value - last.cost).toBeCloseTo(250, 6);
    expect(v.series[0].cost).toBeCloseTo(1500, 6);
    const years = Object.values(v.byYear);
    expect(years.flatMap((y) => y.etfs).reduce((s, e) => s + e.gain, 0)).toBeCloseTo(250, 6);
    expect(years.flatMap((y) => y.monthly).reduce((s, m) => s + m.gain, 0)).toBeCloseTo(250, 6);
    expect(v.byAsset[world].years.reduce((s, y) => s + y.gain, 0)).toBeCloseTo(200, 6);
  });
});

describe("missingColumns", () => {
  it("accepts an export, with or without BOM, and names what a stranger file lacks", () => {
    const csv = readFileSync(join(FIX, "cases", "single_buy.csv"), "utf-8");
    expect(missingColumns(csv)).toEqual([]);
    expect(missingColumns("\ufeff" + csv.replace(/\r?\n/g, "\r\n"))).toEqual([]);
    expect(missingColumns(csv.replace("price", "cours"))).toEqual(["price"]);
    expect(missingColumns("<!doctype html>\n<html>")).toHaveLength(10);
    expect(missingColumns("")).toHaveLength(10);
  });
});
