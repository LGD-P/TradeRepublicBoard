<script lang="ts">
  import type { Sources } from "@tr/core";

  import { eur, eurSigned, pct, share, toneClass } from "$lib/format";
  import { t } from "$lib/i18n";

  let { sources }: { sources: Sources } = $props();

  const total = $derived(sources.regular.invested + sources.roundup.invested + sources.saveback.invested);
  const tiles = $derived([
    { key: "regular", label: $t("src_regular"), sub: $t("src_regular_sub"), s: sources.regular },
    { key: "roundup", label: $t("src_roundup"), sub: $t("src_roundup_sub"), s: sources.roundup },
    { key: "saveback", label: $t("src_saveback"), sub: $t("src_saveback_sub"), s: sources.saveback },
  ]);
</script>

<section class="card">
  <div class="card-head">
    <div><h2 class="card-title">{$t("src_title")}</h2><p class="card-sub">{$t("src_title_sub")}</p></div>
  </div>
  <div class="src-tiles">
    {#each tiles as x (x.key)}
      <div class="src-tile" data-source={x.key}>
        <div class="src-name"><i class="sw" style="background:var(--s-{x.key})"></i>{x.label}</div>
        <p class="card-sub">{x.sub}</p>
        {#if x.s.invested > 0}
          <div class="src-value num">{eur(x.s.value)}</div>
          <dl class="src-facts">
            <div><dt>{$t("src_invested")}</dt><dd class="num">{eur(x.s.invested)}</dd></div>
            <div><dt>{$t("src_gain")}</dt><dd class="num {toneClass(x.s.gain)}">{eurSigned(x.s.gain)} · {pct(x.s.gainPct)}</dd></div>
            <div><dt>{$t("src_share_all")}</dt><dd class="num">{share(x.s.invested / total)}</dd></div>
          </dl>
        {:else}
          <p class="src-none">{$t("src_none")}</p>
        {/if}
      </div>
    {/each}
  </div>
  {#if sources.roundup.invested > 0}<p class="set-note">{$t("src_detect_note")}</p>{/if}
</section>
