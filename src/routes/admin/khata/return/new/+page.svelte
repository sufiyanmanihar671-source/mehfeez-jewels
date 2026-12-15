<script lang="ts">
  import { enhance } from '$app/forms';
  import { untrack } from 'svelte';
  import Seo from '$lib/components/Seo.svelte';
  import { formatDate, formatPrice } from '$lib/format';
  let { data, form } = $props();
  // Start values (after a failed save, keep what was typed).
  const start = untrack(() => {
    const typed = (form?.entered ?? {}) as Record<string, string>;
    return Object.fromEntries(data.lines.map((l) => [l.id, typed[l.id] ?? ''])) as Record<string, string>;
  });
  let qty = $state<Record<string, string>>(start);
  let busy = $state(false);
  const n = (v: number) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000));
  const total = $derived(Math.round(data.lines.reduce((a, l) => a + (Number(qty[l.id]) || 0) * l.rate, 0)));
  const over = (l: (typeof data.lines)[number]) => Number(qty[l.id]) > l.left;
</script>

<Seo title={`Goods return — ${data.party.name}`} noindex />

<p class="back"><a href={`/admin/khata/${data.party.id}`}>← {data.party.name}</a></p>
<h1>Goods return</h1>
<p class="muted sub">Write only the quantity that came back. The rest is worked out for you: the balance goes down and catalogue stock goes back up.</p>

{#if form?.message}<div class="alert alert--error">{form.message}</div>{/if}

{#if data.lines.length}
  <form
    class="card ret"
    method="POST"
    action={`?/create&party=${data.party.id}`}
    use:enhance={() => {
      busy = true;
      return async ({ update }) => {
        await update({ reset: false });
        busy = false;
      };
    }}
  >
    <div class="field date">
      <label for="r-date">Return date *</label>
      <input id="r-date" name="return_date" type="date" required value={data.today} />
    </div>

    <div class="lines">
      {#each data.lines as l (l.id)}
        <div class="line" class:on={Number(qty[l.id]) > 0} class:bad={over(l)}>
          <div class="what">
            <strong>{l.description}</strong>
            <span class="muted">Bill No. {l.bill_no} · {formatDate(l.bill_date)} · {formatPrice(l.rate)}{l.unit === 'kg' ? '/kg' : '/pc'}</span>
            <span class="have">Given {n(l.given)} {l.unit}{l.back ? ` · already back ${n(l.back)}` : ''} · <strong>with customer {n(l.left)} {l.unit}</strong></span>
          </div>
          <div class="field q">
            <label for={`q-${l.id}`}>Came back ({l.unit})</label>
            <input type="hidden" name="item_id" value={l.id} />
            <input
              id={`q-${l.id}`}
              name="item_qty"
              type="number"
              inputmode="decimal"
              min="0"
              max={l.left}
              step={l.unit === 'kg' ? '0.001' : '1'}
              bind:value={qty[l.id]}
              placeholder="0"
            />
            {#if over(l)}<span class="field-error">Only {n(l.left)} {l.unit} is with the customer</span>{/if}
          </div>
        </div>
      {/each}
    </div>

    <div class="field">
      <label for="r-notes">Note (optional)</label>
      <input id="r-notes" name="notes" placeholder="e.g. Unsold pieces, good condition" />
    </div>

    <div class="foot">
      <div class="tot"><span class="muted">Return value (comes off the balance)</span><strong>{formatPrice(total)}</strong></div>
      <button class="btn" type="submit" disabled={busy || total <= 0 || data.lines.some(over)}>{busy ? 'Saving…' : 'Save return'}</button>
    </div>
  </form>
{:else}
  <div class="card"><p class="muted">Nothing is with this customer right now — there is no goods to return.</p></div>
{/if}

<style>
  .back { margin: 0 0 6px; font-size: 0.9rem; }
  .sub { margin: -6px 0 14px; }
  .ret { display: grid; gap: 14px; }
  .date { max-width: 220px; }
  .lines { display: grid; gap: 8px; }
  .line { display: grid; grid-template-columns: minmax(0, 1fr) 150px; gap: 12px; align-items: center; padding: 12px; border: 1px solid var(--charcoal-08); border-radius: 12px; background: var(--ivory); }
  .line.on { border-color: var(--burgundy); background: var(--white); }
  .line.bad { border-color: #a3122b; }
  .what { display: grid; gap: 2px; min-width: 0; }
  .what .muted { font-size: 0.82rem; }
  .have { font-size: 0.85rem; }
  .q { margin: 0; }
  .foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; border-top: 1px solid var(--charcoal-08); padding-top: 12px; }
  .tot { display: grid; }
  .tot strong { font-size: 1.6rem; color: var(--burgundy); font-variant-numeric: tabular-nums lining-nums; }
  @media (max-width: 600px) {
    .line { grid-template-columns: 1fr; }
    .foot .btn { width: 100%; }
  }
</style>
