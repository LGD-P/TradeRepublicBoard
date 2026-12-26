<script lang="ts">
  import { monthlyPace, projectCompound, type Projection, type Sources } from "@tr/core";

  import { eur, eurSigned, share, toneClass } from "$lib/format";
  import { t } from "$lib/i18n";

  let { sources }: { sources: Sources } = $props();

  let years = $state(20);
  let rate = $state(5); // % per year — the user's assumption, never a forecast

  const rows = $derived((["roundup", "saveback"] as const).map((k) => {
    const pace = monthlyPace(sources.monthly, k);
    return { key: k, label: $t(`src_${k}`), pace, p: projectCompound(sources[k].value, pace, rate / 100, years) };
  }));
  const sum = (f: (p: Projection) => number) => rows.reduce((a, r) => a + f(r.p), 0);
  const all = $derived({
    pace: rows.reduce((a, r) => a + r.pace, 0),
    paid: sum((p) => p.paid), simple: sum((p) => p.simpleInterest),
    compound: sum((p) => p.compoundInterest), total: sum((p) => p.total),
  });
  const gainToday = $derived(sources.roundup.gain + sources.saveback.gain);
  const parts = $derived([
    { key: "paid", label: $t("ci_paid"), v: all.paid },
    { key: "simple", label: $t("ci_simple"), v: all.simple },
    { key: "compound", label: $t("ci_compound"), v: all.compound },
  ]);
</script>

<section class="card">
  <div class="card-head">
    <div><h2 class="card-title">{$t("ci_title")}</h2><p class="card-sub">{$t("ci_sub")}</p></div>
  </div>

  <p class="ci-today">{$t("ci_today")} <b class="num {toneClass(gainToday)}">{eurSigned(gainToday)}</b></p>

  <div class="ci-controls">
    <div class="ci-ctl">
      <span class="ak-l">{$t("ci_years")}</span>
      <div class="seg">
        {#each [5, 10, 20, 30] as y}
          <button class="seg-btn {years === y ? 'is-on' : ''}" type="button" aria-pressed={years === y} onclick={() => (years = y)}>{y}</button>
        {/each}
      </div>
    </div>
    <label class="ci-ctl">
      <span class="ak-l">{$t("ci_rate")} <b>{share(rate / 100)}</b></span>
      <input type="range" min="0" max="10" step="0.5" bind:value={rate} />
    </label>
  </div>

  <div class="src-value num">{eur(all.total)}</div>
  <p class="card-sub">{$t("ci_after")} {years} {$t("ci_after_years")}</p>

  <div class="ci-bar" aria-hidden="true">
    {#each parts as x}{#if x.v > 0}<i class="ci-{x.key}" style="flex-grow:{x.v}"></i>{/if}{/each}
  </div>
  <ul class="ci-parts">
    {#each parts as x}
      <li><i class="sw ci-{x.key}"></i>{x.label} <b class="num">{eur(x.v)}</b></li>
    {/each}
  </ul>

  <div class="table-scroll">
    <table class="tbl">
      <thead><tr>
        <th>{$t("ci_source")}</th><th class="n">{$t("ci_pace")}</th><th class="n">{$t("ci_paid")}</th>
        <th class="n">{$t("ci_simple")}</th><th class="n">{$t("ci_compound")}</th><th class="n">{$t("total")}</th>
      </tr></thead>
      <tbody>
        {#each rows as r (r.key)}
          <tr>
            <td>{r.label}</td><td class="n num">{eur(r.pace)}</td><td class="n num">{eur(r.p.paid)}</td>
            <td class="n num">{eur(r.p.simpleInterest)}</td><td class="n num">{eur(r.p.compoundInterest)}</td>
            <td class="n num">{eur(r.p.total)}</td>
          </tr>
        {/each}
        <tr class="tbl-total">
          <td>{$t("total")}</td><td class="n num">{eur(all.pace)}</td><td class="n num">{eur(all.paid)}</td>
          <td class="n num">{eur(all.simple)}</td><td class="n num">{eur(all.compound)}</td><td class="n num">{eur(all.total)}</td>
        </tr>
      </tbody>
    </table>
  </div>
  <p class="set-note">{$t("ci_note")}</p>
</section>
