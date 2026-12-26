import { fromStore } from "svelte/store";

import { lang } from "./i18n";

// Reactive read: figures already on screen re-render when the language changes.
const current = fromStore(lang);

function loc(): string {
  return current.current === "fr" ? "fr-FR" : "en-US";
}

/** Amount with two decimals, localised (no currency symbol). */
function dec(v: number): string {
  return new Intl.NumberFormat(loc(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
}

/** Euro with the symbol AFTER the number (European convention): "72.34 €". */
export function eur(v: number): string {
  return dec(v) + " €";
}

/** Signed euro, e.g. "+271.25 €" / "−8.42 €" (localised). */
export function eurSigned(v: number): string {
  const sign = v < 0 ? "−" : "+";
  return sign + dec(Math.abs(v)) + " €";
}

/** Signed percent from a ratio (0.084 -> "+8.4%"). */
export function pct(v: number): string {
  const sign = v < 0 ? "−" : "+";
  return sign + new Intl.NumberFormat(loc(), {
    style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1,
  }).format(Math.abs(v));
}

/** Unsigned percent from a ratio, for a part of a whole (0.084 -> "8.4%"). */
export function share(v: number): string {
  return new Intl.NumberFormat(loc(), {
    style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1,
  }).format(v);
}

/** Number for an input field: localised decimal sign, no grouping, no padding. */
export function plain(v: number, decimals: number): string {
  return new Intl.NumberFormat(loc(), { maximumFractionDigits: decimals, useGrouping: false }).format(v);
}

export function shares(v: number): string {
  return new Intl.NumberFormat(loc(), { maximumFractionDigits: 4 }).format(v);
}

const MONTHS = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  fr: ["Janv", "Févr", "Mars", "Avr", "Mai", "Juin", "Juil", "Août", "Sept", "Oct", "Nov", "Déc"],
};

export function monthName(month: number): string {
  return MONTHS[current.current === "fr" ? "fr" : "en"][month - 1];
}

export function monthLabel(year: number, month: number): string {
  return `${monthName(month)} ${year}`;
}

export function toneClass(v: number): string {
  return v > 0 ? "gain" : v < 0 ? "loss" : "";
}
