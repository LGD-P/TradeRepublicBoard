/**
 * View layer — turns the canonical, price-independent `Model` into the
 * dashboard-ready aggregates a UI needs (KPIs, allocation, series, positions).
 *
 * It takes a `prices` map (ISIN -> current price). When omitted it falls back to
 * each instrument's **last transaction price**, so the dashboard is fully usable
 * offline, with zero network, straight from the CSV.
 *
 * Costs are net of sales (money in - money taken out), so `gain = value - cost`
 * keeps what was earned on shares already sold. Percentages divide by the money
 * put in, which a sale does not shrink.
 */
import type { Model } from "./model.js";

const n = (s: string | null | undefined): number => (s == null ? 0 : Number(s));
const ratio = (part: number, whole: number): number => (whole > 0 ? part / whole : 0);

export interface EtfRow {
  isin: string;
  name: string;
  shares: number;
  costBasis: number;
  buys: number;
  saveback: number;
  price: number;
  value: number;
  gain: number;
  gainPct: number;
}

export interface StockRow {
  isin: string;
  name: string;
  shares: number;
  avgCost: number;
  remainingCost: number;
  price: number;
  value: number;
  unrealised: number;
  unrealisedPct: number;
  realised: number;
}

export interface SeriesPoint {
  year: number;
  month: number;
  cost: number;
  value: number;
}

export interface YearEtfRow {
  isin: string;
  name: string;
  shares: number;
  cost: number;
  value: number;
  gain: number;
  gainPct: number;
}

export interface YearMonthInstr {
  isin: string;
  name: string;
  buys: number;
  saveback: number;
  cost: number;
  value: number;
  gain: number;
  gainPct: number;
}

export interface YearMonthRow {
  month: number;
  buys: number;
  saveback: number;
  cost: number;
  value: number;
  gain: number;
  instruments: YearMonthInstr[];
}

export interface YearDetail {
  etfs: YearEtfRow[];
  monthly: YearMonthRow[];
}

export interface AssetMonthRow {
  month: number;
  buys: number;
  saveback: number;
  cost: number;
  value: number;
  gain: number;
  gainPct: number;
}

export interface AssetYearRow {
  year: number;
  buys: number;
  saveback: number;
  cost: number;
  value: number;
  gain: number;
  gainPct: number;
  months: AssetMonthRow[];
}

export interface AssetDetail {
  isin: string;
  name: string;
  type: "etf" | "stock";
  shares: number;
  invested: number;
  value: number;
  gain: number;
  gainPct: number;
  avgCost: number;
  series: SeriesPoint[];
  years: AssetYearRow[];
}

/** What one source of money bought, valued as if every share had been kept. */
export interface SourceStats {
  invested: number;
  value: number;
  gain: number;
  gainPct: number;
}

/** One month of ETF investment, split by where the money came from. */
export interface SourceMonth {
  year: number;
  month: number;
  regular: number;
  roundup: number;
  saveback: number;
  total: number;
}

/** One ETF bought with the holder's usual buys, and what it receives each month. */
export interface RegularEtf {
  isin: string;
  name: string;
  value: number;      // usual buys still held (sales deducted), at today's price
  monthly: number[];  // aligned with `Sources.monthly`
}

export interface Sources {
  regular: SourceStats;   // the holder's usual buys (plans and manual orders)
  roundup: SourceStats;   // spare change on card payments: the holder's money too
  saveback: SourceStats;  // offered by Trade Republic
  monthly: SourceMonth[];
  regularByEtf: RegularEtf[];
}

/** ETF performance over one calendar year (or the part of it the export covers). */
export interface YearPerf {
  year: number;
  fromMonth: number;
  toMonth: number;
  startValue: number;
  invested: number;    // buys + saveback - sales
  fees: number;
  endValue: number;
  gain: number;        // what the market added: endValue - startValue - invested
  pct: number | null;  // gain / money at work (Modified Dietz); null if undefined
}

export interface View {
  kpis: {
    contributions: number;
    savebackReceived: number;
    totalCost: number;
    fees: number;
    currentValue: number;
    gain: number;
    gainPct: number;
    savebackContribution: number;
  };
  etfs: EtfRow[];
  allocation: { isin: string; name: string; value: number; pct: number }[];
  sources: Sources;
  series: SeriesPoint[];
  annual: YearPerf[];
  stocks: StockRow[];
  realisedTotal: number;
  tax: Model["tax"];
  prices: Record<string, number>;
  pricesAreFallback: boolean;
  years: number[];
  byYear: Record<number, YearDetail>;
  byAsset: Record<string, AssetDetail>;
}

/** Last transaction price per ISIN (ETF journal + stock trades). */
export function lastTransactionPrices(model: Model): Record<string, number> {
  const p: Record<string, number> = {};
  for (const e of model.etf_journal) if (e.price) p[e.isin] = n(e.price);
  for (const t of model.stock_trades) if (t.price) p[t.isin] = n(t.price);
  return p;
}

/** Split the ETF buys by origin: usual buys, card round-ups, saveback. */
function computeSources(model: Model, px: Record<string, number>): Sources {
  const stats = (): SourceStats => ({ invested: 0, value: 0, gain: 0, gainPct: 0 });
  const out = { regular: stats(), roundup: stats(), saveback: stats() };
  const monthly: SourceMonth[] = model.monthly_value.map((m) => (
    { year: m.year, month: m.month, regular: 0, roundup: 0, saveback: 0, total: 0 }));
  const monthOf = new Map(monthly.map((m) => [m.year * 12 + m.month, m]));
  const byEtf = new Map<string, RegularEtf>();
  for (const e of model.etf_journal) {
    const usual = e.kind === "buy" && e.comment !== "card_roundup";
    if (usual || e.kind === "sell") {
      let r = byEtf.get(e.isin);
      if (!r) byEtf.set(e.isin, (r = { isin: e.isin, name: e.name, value: 0, monthly: monthly.map(() => 0) }));
      r.value += n(e.shares) * (px[e.isin] ?? 0);
      if (usual) r.monthly[monthly.indexOf(monthOf.get(+e.date.slice(0, 4) * 12 + +e.date.slice(5, 7))!)] += n(e.total);
    }
    if (e.kind === "sell") continue;
    const src = e.kind === "saveback" ? "saveback" : e.comment === "card_roundup" ? "roundup" : "regular";
    const total = n(e.total);
    out[src].invested += total;
    out[src].value += n(e.shares) * (px[e.isin] ?? 0);
    const m = monthOf.get(+e.date.slice(0, 4) * 12 + +e.date.slice(5, 7))!;
    m[src] += total;
    m.total += total;
  }
  for (const s of Object.values(out)) {
    s.gain = s.value - s.invested;
    s.gainPct = s.invested ? s.gain / s.invested : 0;
  }
  const regularByEtf = [...byEtf.values()].map((r) => ({ ...r, value: Math.max(0, r.value) }));
  return { ...out, monthly, regularByEtf };
}

/**
 * Gain and return of each calendar year. A payment only counts for the part of
 * the year it was invested (Modified Dietz), so money added in December does not
 * dilute the year. Partial years are not annualised.
 */
function computeAnnual(model: Model, series: SeriesPoint[]): YearPerf[] {
  const journal = model.etf_journal;
  if (!journal.length) return [];
  const dates = journal.map((e) => e.date.slice(0, 10)).sort();
  const day = (d: string) => Date.parse(d) / 86_400_000;
  const years = [...new Set(series.map((p) => p.year))];
  let startValue = 0;
  return years.map((year, i) => {
    const points = series.filter((p) => p.year === year);
    const from = day(i === 0 ? dates[0] : `${year - 1}-12-31`);
    const to = day(i === years.length - 1 ? dates[dates.length - 1] : `${year}-12-31`);
    let invested = 0, fees = 0, atWork = startValue;
    for (const e of journal) {
      if (+e.date.slice(0, 4) !== year) continue;
      const total = n(e.total);
      invested += total;
      fees += n(e.fee);
      atWork += total * (to > from ? (to - day(e.date.slice(0, 10))) / (to - from) : 1);
    }
    const endValue = points[points.length - 1].value;
    const gain = endValue - startValue - invested;
    const row = { year, fromMonth: points[0].month, toMonth: points[points.length - 1].month,
                  startValue, invested, fees, endValue, gain, pct: atWork > 0 ? gain / atWork : null };
    startValue = endValue;
    return row;
  });
}

export function computeView(model: Model, prices?: Record<string, number>): View {
  const pricesAreFallback = prices === undefined;
  const px = prices ?? lastTransactionPrices(model);

  // Aggregate the ETF journal per instrument.
  const map = new Map<string, EtfRow>();
  const bought = new Map<string, number>();   // shares ever received, sales ignored
  for (const e of model.etf_journal) {
    let r = map.get(e.isin);
    if (!r) {
      r = { isin: e.isin, name: e.name, shares: 0, costBasis: 0, buys: 0, saveback: 0,
            price: 0, value: 0, gain: 0, gainPct: 0 };
      map.set(e.isin, r);
    }
    r.shares += n(e.shares);
    if (e.kind === "buy") r.buys += n(e.total);
    else if (e.kind === "saveback") r.saveback += n(e.total);
    r.costBasis += n(e.total);   // a sale has a negative total
    if (e.kind !== "sell") bought.set(e.isin, (bought.get(e.isin) ?? 0) + n(e.shares));
  }
  const etfs = [...map.values()].map((r) => {
    r.price = px[r.isin] ?? 0;
    r.value = r.shares * r.price;
    r.gain = r.value - r.costBasis;
    r.gainPct = ratio(r.gain, r.buys + r.saveback);
    return r;
  });
  etfs.sort((a, b) => b.value - a.value);

  const contributions = etfs.reduce((s, e) => s + e.buys, 0);
  const savebackReceived = etfs.reduce((s, e) => s + e.saveback, 0);
  const totalCost = etfs.reduce((s, e) => s + e.costBasis, 0);
  const fees = model.etf_journal.reduce((s, e) => s + n(e.fee), 0);
  const currentValue = etfs.reduce((s, e) => s + e.value, 0);
  const gain = currentValue - totalCost;
  const gainPct = ratio(gain, contributions + savebackReceived);

  const sources = computeSources(model, px);
  // Saveback contribution = current worth of the "free" shares.
  const savebackContribution = sources.saveback.value;

  const allocation = etfs
    .filter((e) => e.value > 0)
    .map((e) => ({ isin: e.isin, name: e.name, value: e.value,
                   pct: currentValue ? e.value / currentValue : 0 }));

  const lastIdx = model.monthly_value.length - 1;
  // The model's cumulative cost only counts what was bought: take the sales off.
  const soldBy = (year: number, month: number) => model.etf_journal.reduce((s, e) =>
    e.kind === "sell" && +e.date.slice(0, 4) * 12 + +e.date.slice(5, 7) <= year * 12 + month ? s - n(e.total) : s, 0);
  const series: SeriesPoint[] = model.monthly_value.map((m, i) => ({
    year: m.year,
    month: m.month,
    cost: n(m.cumulative_cost) - soldBy(m.year, m.month),
    value: i === lastIdx ? currentValue : n(m.portfolio_value),
  }));

  const annual = computeAnnual(model, series);

  const stocks: StockRow[] = model.stock_positions.map((s) => {
    const price = px[s.isin] ?? 0;
    const shares = n(s.shares_held);
    const remainingCost = n(s.remaining_cost);
    const value = shares * price;
    return {
      isin: s.isin, name: s.name, shares, avgCost: n(s.avg_cost), remainingCost,
      price, value, unrealised: value - remainingCost,
      unrealisedPct: remainingCost ? (value - remainingCost) / remainingCost : 0,
      realised: n(s.realised_gain),
    };
  });
  const realisedTotal = stocks.reduce((s, x) => s + x.realised, 0);

  // --- per-year drilldown (like the "By ETF" sheet): ETF journal + stock trades
  //     unified into movements, grouped by year, with a monthly recap. ---
  interface Mv { year: number; month: number; isin: string; name: string; kind: string; shares: number; total: number; price: number; }
  const mvs: Mv[] = [];
  for (const e of model.etf_journal)
    mvs.push({ year: +e.date.slice(0, 4), month: +e.date.slice(5, 7), isin: e.isin, name: e.name, kind: e.kind, shares: n(e.shares), total: n(e.total), price: n(e.price) });
  for (const tr of model.stock_trades) {
    const sell = tr.dir === "SELL";
    mvs.push({ year: +tr.date.slice(0, 4), month: +tr.date.slice(5, 7), isin: tr.isin, name: tr.name,
               kind: sell ? "sell" : "buy", shares: sell ? -n(tr.qty) : n(tr.qty), total: sell ? -n(tr.amount) : n(tr.amount), price: n(tr.price) });
  }
  // Money put in (the base of every percentage): sales, negative, are left out.
  const paidOf = (m: Mv): number => Math.max(0, m.total);

  const years = [...new Set(mvs.map((m) => m.year))].sort((a, b) => a - b);
  const byYear: Record<number, YearDetail> = {};
  for (const y of years) {
    const rows = new Map<string, YearEtfRow & { paid: number }>();
    // Per month: aggregate buys/saveback + a per-instrument cohort breakdown.
    interface MInstr { name: string; buys: number; saveback: number; cost: number; shares: number; }
    const months = new Map<number, { buys: number; saveback: number; instr: Map<string, MInstr> }>();
    for (const m of mvs) {
      if (m.year !== y) continue;
      let r = rows.get(m.isin);
      if (!r) rows.set(m.isin, (r = { isin: m.isin, name: m.name, shares: 0, cost: 0, value: 0, gain: 0, gainPct: 0, paid: 0 }));
      r.shares += m.shares;
      r.cost += m.total;
      r.paid += paidOf(m);
      let mm = months.get(m.month);
      if (!mm) months.set(m.month, (mm = { buys: 0, saveback: 0, instr: new Map() }));
      if (m.kind === "buy") mm.buys += m.total;
      else if (m.kind === "saveback") mm.saveback += m.total;
      let mi = mm.instr.get(m.isin);
      if (!mi) mm.instr.set(m.isin, (mi = { name: m.name, buys: 0, saveback: 0, cost: 0, shares: 0 }));
      if (m.kind === "buy") mi.buys += m.total;
      else if (m.kind === "saveback") mi.saveback += m.total;
      mi.cost += m.total;
      mi.shares += m.shares;
    }
    const yEtfs = [...rows.values()].map(({ paid, ...r }) => {
      r.value = r.shares * (px[r.isin] ?? 0);
      r.gain = r.value - r.cost;
      r.gainPct = ratio(r.gain, paid);
      return r;
    }).sort((a, b) => b.value - a.value);
    const monthly: YearMonthRow[] = [...months.entries()].sort((a, b) => a[0] - b[0]).map(([month, mm]) => {
      const instruments: YearMonthInstr[] = [...mm.instr.entries()].map(([isin, mi]) => {
        const cost = mi.cost;
        const value = mi.shares * (px[isin] ?? 0);
        return { isin, name: mi.name, buys: mi.buys, saveback: mi.saveback, cost, value, gain: value - cost, gainPct: ratio(value - cost, mi.buys + mi.saveback) };
      }).sort((a, b) => b.cost - a.cost);
      const value = instruments.reduce((s, i) => s + i.value, 0);
      const cost = instruments.reduce((s, i) => s + i.cost, 0);
      return { month, buys: mm.buys, saveback: mm.saveback, cost, value, gain: value - cost, instruments };
    });
    byYear[y] = { etfs: yEtfs, monthly };
  }

  // --- per-asset drilldown: one instrument followed by year → month, plus a
  //     monthly cost-vs-value series for its own chart (reuses the global one). ---
  const etfByIsin = new Map(etfs.map((e) => [e.isin, e]));
  const stockByIsin = new Map(stocks.map((s) => [s.isin, s]));
  const assetIsins = [...new Set(mvs.map((m) => m.isin))];
  const byAsset: Record<string, AssetDetail> = {};
  for (const isin of assetIsins) {
    const ms = mvs.filter((m) => m.isin === isin).sort((a, b) => a.year - b.year || a.month - b.month);
    const name = ms[ms.length - 1]?.name ?? isin;
    const isEtf = etfByIsin.has(isin);
    const price = px[isin] ?? 0;

    // Position header — reuse the exact figures from the portfolio tables.
    let shares0 = 0, invested = 0, value = 0, gainv = 0, gainPct0 = 0, avgCost = 0;
    if (isEtf) {
      const e = etfByIsin.get(isin)!;
      shares0 = e.shares; invested = e.costBasis; value = e.value; gainv = e.gain; gainPct0 = e.gainPct;
      avgCost = ratio(e.buys + e.saveback, bought.get(isin) ?? 0);
    } else {
      const s = stockByIsin.get(isin);
      shares0 = s?.shares ?? 0; invested = s?.remainingCost ?? 0; value = s?.value ?? 0;
      gainv = s?.unrealised ?? 0; gainPct0 = s?.unrealisedPct ?? 0; avgCost = s?.avgCost ?? 0;
    }

    // Cohort year → month history (value = shares acquired that period × today's price).
    const yMap = new Map<number, { buys: number; saveback: number; cost: number; shares: number; months: Map<number, { buys: number; saveback: number; cost: number; shares: number }> }>();
    for (const m of ms) {
      let yy = yMap.get(m.year);
      if (!yy) yMap.set(m.year, (yy = { buys: 0, saveback: 0, cost: 0, shares: 0, months: new Map() }));
      let mm = yy.months.get(m.month);
      if (!mm) yy.months.set(m.month, (mm = { buys: 0, saveback: 0, cost: 0, shares: 0 }));
      if (m.kind === "buy") { yy.buys += m.total; mm.buys += m.total; }
      else if (m.kind === "saveback") { yy.saveback += m.total; mm.saveback += m.total; }
      yy.cost += m.total; mm.cost += m.total; yy.shares += m.shares; mm.shares += m.shares;
    }
    const yearRows: AssetYearRow[] = [...yMap.entries()].sort((a, b) => a[0] - b[0]).map(([year, yy]) => {
      const yValue = yy.shares * price, yGain = yValue - yy.cost;
      const monthsArr: AssetMonthRow[] = [...yy.months.entries()].sort((a, b) => a[0] - b[0]).map(([month, mm]) => {
        const mValue = mm.shares * price, mGain = mValue - mm.cost;
        return { month, buys: mm.buys, saveback: mm.saveback, cost: mm.cost, value: mValue, gain: mGain, gainPct: ratio(mGain, mm.buys + mm.saveback) };
      });
      return { year, buys: yy.buys, saveback: yy.saveback, cost: yy.cost, value: yValue, gain: yGain, gainPct: ratio(yGain, yy.buys + yy.saveback), months: monthsArr };
    });

    // Monthly cost-vs-value series along the global timeline: cumulative shares ×
    // this asset's carry-forward price; the final point uses today's price.
    const priceOf = new Map<string, number>();   // "YYYY-MM" -> last tx price that month
    const deltaOf = new Map<string, { shares: number; cost: number }>();
    let firstKey: string | null = null;
    for (const m of ms) {
      const key = `${m.year}-${String(m.month).padStart(2, "0")}`;
      if (firstKey === null) firstKey = key;
      if (m.price) priceOf.set(key, m.price);
      const d = deltaOf.get(key) ?? { shares: 0, cost: 0 };
      d.shares += m.shares; d.cost += m.total;
      deltaOf.set(key, d);
    }
    const timeline = model.monthly_value.map((mv) => `${mv.year}-${String(mv.month).padStart(2, "0")}`);
    const lastKey = timeline[timeline.length - 1];
    const aSeries: SeriesPoint[] = [];
    let cumShares = 0, cumCost = 0, lastPrice = 0, started = false;
    for (const key of timeline) {
      if (key === firstKey) started = true;
      const d = deltaOf.get(key);
      if (d) { cumShares += d.shares; cumCost += d.cost; }
      if (priceOf.has(key)) lastPrice = priceOf.get(key)!;
      if (!started) continue;
      const p = key === lastKey ? price : (lastPrice || price);
      const [yStr, mStr] = key.split("-");
      aSeries.push({ year: +yStr, month: +mStr, cost: cumCost, value: cumShares * p });
    }

    byAsset[isin] = {
      isin, name, type: isEtf ? "etf" : "stock",
      shares: shares0, invested, value, gain: gainv, gainPct: gainPct0, avgCost,
      series: aSeries, years: yearRows,
    };
  }

  return {
    kpis: { contributions, savebackReceived, totalCost, fees, currentValue,
            gain, gainPct, savebackContribution },
    etfs, allocation, sources, series, annual, stocks, realisedTotal,
    tax: model.tax, prices: px, pricesAreFallback, years, byYear, byAsset,
  };
}
