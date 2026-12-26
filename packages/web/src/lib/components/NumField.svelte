<script lang="ts">
  import { plain } from "$lib/format";

  /** Small numeric input: accepts "," or ".", applies as you type, ignores nonsense. */
  let { value, label, onset, max, min = 0, decimals = 2, unit = "" }: {
    value: number; label: string; onset: (v: number) => void;
    max: number; min?: number; decimals?: number; unit?: string;
  } = $props();

  // While typing, keep the raw text: reformatting would move the caret.
  let draft = $state<string | null>(null);
  const shown = $derived(plain(value, decimals));

  function input(e: Event) {
    draft = (e.currentTarget as HTMLInputElement).value;
    const text = draft.replace(/\s/g, "").replace(",", ".");
    const v = Number(text);
    if (text === "" || !Number.isFinite(v)) return;
    onset(+Math.min(max, Math.max(min, v)).toFixed(decimals));
  }
</script>

<span class="nf">
  <!-- "num" is what the privacy mode blurs: only amounts need it -->
  <input class={unit === "€" ? "px-input num" : "px-input"} type="text" inputmode={decimals ? "decimal" : "numeric"} maxlength="10" autocomplete="off"
    aria-label={label} value={draft ?? shown} oninput={input} onblur={() => (draft = null)} />
  {#if unit}<span class="nf-u" aria-hidden="true">{unit}</span>{/if}
</span>
