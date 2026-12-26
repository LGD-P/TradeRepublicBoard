<script lang="ts">
  import { currentPlan, projectCompound, scaleTo, type Projection, type Sources } from "@tr/core";

  import NumField from "$lib/components/NumField.svelte";
  import { eur, eurSigned, share, toneClass } from "$lib/format";
  import { t } from "$lib/i18n";

  let { sources }: { sources: Sources } = $props();

  const HORIZONS = [5, 10, 15, 20, 25, 30];
  const MAX_MONTHLY = 100_000;
  const EXTRA = ["roundup", "saveback"];

  let years = $state(20);
  let rate = $state(5); // % per year — the user's assumption, never a forecast
  // What the user changed, per line; anything else follows the recent pace / common rate.
  let amounts = $state<Record<string, number>>({});
  let rates = $state<Record<string, number>>({});

  const rows = $derived(currentPlan(sources).map((l) => {
    const monthly = amounts[l.key] ?? l.monthly;
    const r = rates[l.key] ?? rate;
    return {
      ...l, monthly, rate: r,
      label: l.key === "roundup" || l.key === "saveback" ? $t(`src_${l.key}`) : l.name,
      p: projectCompound(l.start, monthly, r / 100, years),
      // same years and returns, at the recent pace: isolates the effect of the amounts
      before: projectCompound(l.start, l.monthly, r / 100, years).total,
    };
  }));
  type Line = (typeof rows)[number];
  const sum = (f: (r: Line) => number, of: Line[] = rows) => of.reduce((a, r) => a + f(r), 0);
  const part = (f: (p: Projection) => number) => sum((r) => f(r.p));

  const etfs = $derived(rows.filter((r) => !EXTRA.includes(r.key)));
  const extras = $derived(rows.filter((r) => EXTRA.includes(r.key)));
  const all = $derived({
    pace: sum((r) => r.monthly), paid: part((p) => p.paid), simple: part((p) => p.simpleInterest),
    compound: part((p) => p.compoundInterest), total: part((p) => p.total),
  });
  const diff = $derived(all.total - sum((r) => r.before));
  const changed = $derived(Object.keys(amounts).length + Object.keys(rates).length > 0);
  const yearsUnit = $derived($t(years === 1 ? "ci_after_year" : "ci_after_years"));
  const gainToday = $derived(sources.roundup.gain + sources.saveback.gain);
  const parts = $derived([
    { key: "paid", label: $t("ci_paid"), v: all.paid },
    { key: "simple", label: $t("ci_simple"), v: all.simple },
    { key: "compound", label: $t("ci_compound"), v: all.compound },
  ]);

  /** New regular total, split like the amounts on screen. */
  function setRegular(total: number) {
    // From zero there is no split left to keep: go back to the recent one.
    const now = etfs.map((r) => r.monthly);
    const base = now.some((x) => x > 0) ? now : currentPlan(sources).filter((l) => !EXTRA.includes(l.key)).map((l) => l.monthly);
    const next = scaleTo(base, total);
    etfs.forEach((r, i) => (amounts[r.key] = next[i]));
  }
  function reset() {
    amounts = {};
    rates = {};
  }
</script>

<section class="card">
  <div class="card-head">
    <div><h2 class="card-title">{$t("ci_title")}</h2><p class="card-sub">{$t("ci_sub")}</p></div>
  </div>

  {#if extras.length}
    <p class="ci-today">{$t("ci_today")} <b class="num {toneClass(gainToday)}">{eurSigned(gainToday)}</b></p>
  {/if}

  <div class="ci-controls">
    <div class="ci-ctl">
      <span class="ak-l">{$t("ci_years")}</span>
      <div class="ci-years">
        <div class="seg">
          {#each HORIZONS as y}
            <button class="seg-btn {years === y ? 'is-on' : ''}" type="button" aria-pressed={years === y} onclick={() => (years = y)}>{y}</button>
          {/each}
        </div>
        <NumField value={years} min={1} max={60} decimals={0} label={$t("ci_custom")} unit={yearsUnit} onset={(v) => (years = v)} />
      </div>
    </div>
    {#if etfs.length}
      <div class="ci-ctl">
        <span class="ak-l">{$t("ci_regular")}</span>
        <NumField value={sum((r) => r.monthly, etfs)} max={MAX_MONTHLY} label={$t("ci_regular")} unit="€" onset={setRegular} />
        <span class="ci-hint">{$t("ci_regular_hint")}</span>
      </div>
    {/if}
    <label class="ci-ctl">
      <span class="ak-l">{$t("ci_rate")} <b>{share(rate / 100)}</b></span>
      <input type="range" min="0" max="10" step="0.5" bind:value={rate} />
    </label>
  </div>

  <div class="src-value num">{eur(all.total)}</div>
  <p class="card-sub">{$t("ci_after")} {years} {yearsUnit}{#if extras.length && etfs.length}{" · "}{$t("ci_extra")} <b class="num">{eur(sum((r) => r.p.total, extras))}</b>{/if}</p>
  {#if changed}
    <p class="ci-diff">
      {#if Math.abs(diff) >= 0.005}<span><b class="num {toneClass(diff)}">{eurSigned(diff)}</b> {$t("ci_vs_pace")}</span>{/if}
      <button class="btn" type="button" onclick={reset}>{$t("ci_reset")}</button>
    </p>
  {/if}

  <div class="ci-bar" aria-hidden="true">
    {#each parts as x}{#if x.v > 0}<i class="ci-{x.key}" style="flex-grow:{x.v}"></i>{/if}{/each}
  </div>
  <ul class="ci-parts">
    {#each parts as x}
      <li><i class="sw ci-{x.key}"></i>{x.label} <b class="num">{eur(x.v)}</b></li>
    {/each}
  </ul>

  <div class="table-scroll">
    <table class="tbl ci-tbl">
      <thead><tr>
        <th>{$t("ci_source")}</th><th class="n">{$t("ci_pace")}</th><th class="n">{$t("ci_line_rate")}</th><th class="n">{$t("ci_paid")}</th>
        <th class="n">{$t("ci_simple")}</th><th class="n">{$t("ci_compound")}</th><th class="n">{$t("total")}</th>
      </tr></thead>
      <tbody>
        {#each rows as r (r.key)}
          <tr>
            <td>{r.label}</td>
            <td class="n"><NumField value={r.monthly} max={MAX_MONTHLY} label="{r.label} — {$t('ci_pace')}" unit="€" onset={(v) => (amounts[r.key] = v)} /></td>
            <td class="n"><NumField value={r.rate} max={20} decimals={1} label="{r.label} — {$t('ci_line_rate')}" unit="%" onset={(v) => (rates[r.key] = v)} /></td>
            <td class="n num">{eur(r.p.paid)}</td>
            <td class="n num">{eur(r.p.simpleInterest)}</td><td class="n num">{eur(r.p.compoundInterest)}</td>
            <td class="n num">{eur(r.p.total)}</td>
          </tr>
        {/each}
        <tr class="tbl-total">
          <td>{$t("total")}</td><td class="n num">{eur(all.pace)}</td><td></td><td class="n num">{eur(all.paid)}</td>
          <td class="n num">{eur(all.simple)}</td><td class="n num">{eur(all.compound)}</td><td class="n num">{eur(all.total)}</td>
        </tr>
      </tbody>
    </table>
  </div>
  <p class="set-note">{$t("ci_note")}</p>
</section>
