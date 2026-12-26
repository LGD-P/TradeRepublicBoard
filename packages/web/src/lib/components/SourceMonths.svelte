<script lang="ts">
  import type { SourceMonth } from "@tr/core";

  import { eur, monthLabel, share } from "$lib/format";
  import { t } from "$lib/i18n";

  let { months }: { months: SourceMonth[] } = $props();

  const KEYS = ["regular", "roundup", "saveback"] as const;
  const label = $derived({ regular: $t("src_regular"), roundup: $t("src_roundup"), saveback: $t("src_saveback") });
  const max = $derived(Math.max(1, ...months.map((m) => m.total)));
  const extra = (m: SourceMonth) => (m.total ? (m.roundup + m.saveback) / m.total : 0);

  // The legend doubles as the read-out of the hovered / focused / tapped month.
  let picked = $state<number | null>(null);
  const sel = $derived(months[picked ?? months.length - 1] ?? months[months.length - 1]);

  // Long histories scroll sideways: open on the most recent months, again after an
  // import, but not on a mere price refresh (same months).
  function toLatest(el: HTMLElement, _months: number) {
    const go = () => { el.scrollLeft = el.scrollWidth; };
    go();
    return { update: go };
  }
</script>

{#if sel}
  <section class="card">
    <div class="card-head">
      <div><h2 class="card-title">{$t("sm_title")}</h2><p class="card-sub">{$t("sm_sub")}</p></div>
    </div>

    <div class="sm-read" aria-live="polite">
      <div class="sm-month">{monthLabel(sel.year, sel.month)}</div>
      <div><span class="num sm-share">{share(extra(sel))}</span> <span class="card-sub">{$t("sm_of_month")}</span></div>
      <ul class="sm-legend">
        {#each KEYS as k}
          <li><i class="sw" style="background:var(--s-{k})"></i>{label[k]} <b class="num">{eur(sel[k])}</b></li>
        {/each}
      </ul>
    </div>

    <div class="sm-scroll" use:toLatest={months.length}>
      <div class="sm-bars" onpointerleave={() => (picked = null)} role="group" aria-label={$t("sm_title")}>
        {#each months as m, i (m.year * 12 + m.month)}
          <button
            type="button" class="sm-col {m === sel ? 'is-on' : ''}"
            aria-label="{monthLabel(m.year, m.month)} — {$t('src_roundup')} {eur(m.roundup)}, {$t('src_saveback')} {eur(m.saveback)}, {share(extra(m))}"
            onpointerenter={() => (picked = i)} onfocus={() => (picked = i)} onclick={() => (picked = i)}
          >
            <span class="sm-pct num">{Math.round(extra(m) * 100)}%</span>
            <span class="sm-stack" style="height:{(m.total / max) * 160}px">
              {#each [...KEYS].reverse() as k}
                {#if m[k] > 0}<i style="flex-grow:{m[k]}; background:var(--s-{k})"></i>{/if}
              {/each}
            </span>
            <span class="sm-x">{monthLabel(m.year, m.month).split(" ")[0]}{#if i === 0 || m.month === 1}<br />{m.year}{/if}</span>
          </button>
        {/each}
      </div>
    </div>

    <details class="sm-table">
      <summary>{$t("sm_table")}</summary>
      <div class="table-scroll tall">
        <table class="tbl">
          <thead><tr>
            <th>{$t("th_month")}</th><th class="n">{$t("src_regular")}</th><th class="n">{$t("src_roundup")}</th>
            <th class="n">{$t("src_saveback")}</th><th class="n">{$t("total")}</th><th class="n">{$t("sm_share")}</th>
          </tr></thead>
          <tbody>
            {#each [...months].reverse() as m (m.year * 12 + m.month)}
              <tr>
                <td>{monthLabel(m.year, m.month)}</td>
                <td class="n num">{eur(m.regular)}</td><td class="n num">{eur(m.roundup)}</td>
                <td class="n num">{eur(m.saveback)}</td><td class="n num">{eur(m.total)}</td>
                <td class="n num">{share(extra(m))}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </details>
  </section>
{/if}
