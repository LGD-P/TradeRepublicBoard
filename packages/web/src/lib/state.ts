import { get, writable } from "svelte/store";

import { computeModel, computeView, lastTransactionPrices, missingColumns, parseCsv, type Model, type View } from "@tr/core";

import type { Key } from "./i18n";
import sampleCsv from "./sample_transactions.csv?raw";

export const view = writable<View | null>(null);
export const usingSample = writable(false);
/** Why the last import failed; `missing` lists absent columns when only a few are. */
export const importError = writable<{ key: Key; missing: string[] } | null>(null);

// Imported data + prices live in sessionStorage: they survive a page refresh
// but are cleared when the tab closes — no long-term retention.
const CSV_KEY = "trb.csv";
const PX_KEY = "trb.px";
const LIVE_KEY = "trb.live";
const AT_KEY = "trb.at";
const AUTO_KEY = "trb.online"; // online-prices on/off (localStorage)

// The price proxy the app talks to. Local by default; when deploying (e.g. to a
// Cloudflare Worker) change this AND connect-src in svelte.config.js.
const PROXY_URL = "https://traderepublic-price-proxy.trade-republic-board-proxy.workers.dev";

let model: Model | null = null;
let manualPrices: Record<string, number> = loadManualPrices();
let livePrices: Record<string, number> = loadLivePrices();

/** Manual current-price overrides (ISIN -> price), for the Settings UI. */
export const manualPriceMap = writable<Record<string, number>>(manualPrices);
/** When prices were last refreshed online (display string), null if never. */
export const refreshedAt = writable<string | null>(loadRefreshedAt());
/** True while an online refresh is in flight. */
export const refreshing = writable(false);

function loadLivePrices(): Record<string, number> {
  if (typeof sessionStorage === "undefined") return {};
  try {
    const raw = JSON.parse(sessionStorage.getItem(LIVE_KEY) ?? "{}");
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw)) if (typeof v === "number" && v > 0) out[k] = v;
    return out;
  } catch {
    return {};
  }
}
function loadRefreshedAt(): string | null {
  return typeof sessionStorage !== "undefined" ? sessionStorage.getItem(AT_KEY) : null;
}

/** Online prices on/off — OFF by default (zero network until you opt in). When
 *  on, only ISINs are ever sent to the proxy, never your holdings. */
export const autoRefresh = writable<boolean>(
  typeof localStorage !== "undefined" && localStorage.getItem(AUTO_KEY) === "1",
);
export function setAutoRefresh(on: boolean): void {
  autoRefresh.set(on);
  if (typeof localStorage !== "undefined") localStorage.setItem(AUTO_KEY, on ? "1" : "0");
}

function loadManualPrices(): Record<string, number> {
  if (typeof sessionStorage === "undefined") return {};
  try {
    const raw = JSON.parse(sessionStorage.getItem(PX_KEY) ?? "{}");
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw)) if (typeof v === "number" && v > 0) out[k] = v;
    return out;
  } catch {
    return {};
  }
}

function persistManualPrices(): void {
  if (typeof sessionStorage === "undefined") return;
  if (Object.keys(manualPrices).length) sessionStorage.setItem(PX_KEY, JSON.stringify(manualPrices));
  else sessionStorage.removeItem(PX_KEY);
}

/** Recompute the view, applying online (fresh) then manual price overrides on
 *  top of the last-transaction fallback. */
function recompute(): void {
  if (!model) return;
  const hasOverride = Object.keys(livePrices).length || Object.keys(manualPrices).length;
  const prices = hasOverride
    ? { ...lastTransactionPrices(model), ...livePrices, ...manualPrices }
    : undefined; // undefined => the view falls back to last-transaction prices
  view.set(computeView(model, prices));
}

export function loadCsvText(text: string, sample = false): void {
  const missing = missingColumns(text);
  if (missing.length) {
    importError.set({ key: "err_not_tr", missing: missing.length <= 3 ? missing : [] });
    return;
  }
  try {
    model = computeModel(parseCsv(text));
    usingSample.set(sample);
    importError.set(null);
    recompute();
    if (typeof sessionStorage !== "undefined") {
      if (sample) sessionStorage.removeItem(CSV_KEY);
      else sessionStorage.setItem(CSV_KEY, text);
    }
    // Refresh live prices once on a real import (when online prices are on).
    if (!sample && get(autoRefresh)) void refreshPrices();
  } catch {
    importError.set({ key: "err_unreadable", missing: [] });
  }
}

export function loadSample(): void {
  loadCsvText(sampleCsv, true);
}

/** Restore imported data after a refresh; returns true if something was restored. */
export function restore(): boolean {
  if (typeof sessionStorage !== "undefined") {
    const saved = sessionStorage.getItem(CSV_KEY);
    if (saved) {
      loadCsvText(saved, false);
      return true;
    }
  }
  return false;
}

/** Set (or clear, with null/invalid) the current price of one holding. */
export function setManualPrice(isin: string, price: number | null): void {
  if (price == null || !Number.isFinite(price) || price <= 0) delete manualPrices[isin];
  else manualPrices[isin] = price;
  manualPrices = { ...manualPrices };
  manualPriceMap.set(manualPrices);
  persistManualPrices();
  recompute();
}

/** Drop all manual overrides — back to last-transaction (or live) prices. */
export function resetManualPrices(): void {
  manualPrices = {};
  manualPriceMap.set(manualPrices);
  persistManualPrices();
  recompute();
}

function persistLivePrices(): void {
  if (typeof sessionStorage === "undefined") return;
  if (Object.keys(livePrices).length) sessionStorage.setItem(LIVE_KEY, JSON.stringify(livePrices));
  else sessionStorage.removeItem(LIVE_KEY);
}

/** Fetch the current price of every holding from the proxy (ISIN only leaves the
 *  browser). Manual overrides still win. Returns how many resolved / failed. */
export async function refreshPrices(): Promise<{ ok: number; fail: number }> {
  const v = get(view);
  const base = PROXY_URL.replace(/\/+$/, "");
  if (!v) return { ok: 0, fail: 0 };
  const isins = [...new Set([...v.etfs.map((e) => e.isin), ...v.stocks.map((s) => s.isin)])].filter(Boolean);
  if (!isins.length) return { ok: 0, fail: 0 };
  refreshing.set(true);
  try {
    const results = await Promise.allSettled(isins.map(async (isin) => {
      const r = await fetch(`${base}/?isin=${encodeURIComponent(isin)}`, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error("http " + r.status);
      const d = await r.json();
      if (typeof d.price === "number" && d.price > 0) { livePrices[isin] = d.price; return true; }
      return false;
    }));
    let ok = 0, fail = 0;
    for (const x of results) (x.status === "fulfilled" && x.value) ? ok++ : fail++;
    livePrices = { ...livePrices };
    persistLivePrices();
    if (ok) {
      const at = new Date().toISOString().slice(0, 16).replace("T", " ");
      refreshedAt.set(at);
      if (typeof sessionStorage !== "undefined") sessionStorage.setItem(AT_KEY, at);
      recompute();
    }
    return { ok, fail };
  } catch {
    return { ok: 0, fail: isins.length };
  } finally {
    refreshing.set(false);
  }
}

/** Wipe everything from this browser session (CSV + prices). Keeps the proxy URL config. */
export function clearData(): void {
  model = null;
  manualPrices = {};
  livePrices = {};
  manualPriceMap.set(manualPrices);
  refreshedAt.set(null);
  view.set(null);
  usingSample.set(false);
  importError.set(null);
  if (typeof sessionStorage !== "undefined") {
    sessionStorage.removeItem(CSV_KEY);
    sessionStorage.removeItem(PX_KEY);
    sessionStorage.removeItem(LIVE_KEY);
    sessionStorage.removeItem(AT_KEY);
  }
}
