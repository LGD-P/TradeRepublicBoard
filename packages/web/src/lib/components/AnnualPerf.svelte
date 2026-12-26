<script lang="ts">
  import type { YearPerf } from "@tr/core";

  import { eur, eurSigned, monthName, pct, toneClass } from "$lib/format";
  import { t } from "$lib/i18n";

  let { annual }: { annual: YearPerf[] } = $props();

  const rows = $derived([...annual].reverse()); // latest year first
  const partial = (y: YearPerf) => y.fromMonth > 1 || y.toMonth < 12;
  const sum = (f: (y: YearPerf) => number) => annual.reduce((a, y) => a + f(y), 0);
</script>

<section class="card">
  <div class="card-head">
    <div><h2 class="card-title">{$t("ann_title")}</h2><p class="card-sub">{$t("ann_sub")}</p></div>
  </div>
  <div class="table-scroll">
    <table class="tbl">
      <thead><tr>
        <th>{$t("ann_year")}</th><th class="n">{$t("th_gain")}</th><th class="n">{$t("ann_perf")}</th>
        <th class="n">{$t("ann_start")}</th><th class="n">{$t("ann_in")}</th><th class="n">{$t("ann_end")}</th>
      </tr></thead>
      <tbody>
        {#each rows as y (y.year)}
          <tr>
            <td>{y.year}{#if partial(y)}<span class="cell-pct ann-part">{monthName(y.fromMonth)} – {monthName(y.toMonth)}</span>{/if}</td>
            <td class="n num {toneClass(y.gain)}">{eurSigned(y.gain)}</td>
            <td class="n num {toneClass(y.gain)}">{y.pct === null ? "—" : pct(y.pct)}</td>
            <td class="n num">{eur(y.startValue)}</td>
            <td class="n num">{eur(y.invested)}</td>
            <td class="n num">{eur(y.endValue)}</td>
          </tr>
        {/each}
        {#if annual.length > 1}
          <tr class="tbl-total">
            <td>{$t("total")}</td><td class="n num {toneClass(sum((y) => y.gain))}">{eurSigned(sum((y) => y.gain))}</td><td></td>
            <td></td><td class="n num">{eur(sum((y) => y.invested))}</td><td class="n num">{eur(rows[0].endValue)}</td>
          </tr>
        {/if}
      </tbody>
    </table>
  </div>
  <p class="set-note">{$t("ann_note")}</p>
</section>
