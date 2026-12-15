<script lang="ts">
  import { enhance } from '$app/forms';
  import { untrack } from 'svelte';
  import Seo from '$lib/components/Seo.svelte';
  import { formatPrice } from '$lib/format';
  let { data, form } = $props();

  type Row = { description: string; variant_id: string; qty: string; rate: string };
  const blank = (): Row => ({ description: '', variant_id: '', qty: '', rate: '' });
  // Start values (after a failed save, keep what was typed).
  const start = untrack(() => ({
    rows: (form?.values?.items as Row[] | undefined)?.length ? (form!.values!.items as Row[]) : [blank(), blank()],
    party: String(form?.values?.party_id ?? data.party ?? '')
  }));
  let rows = $state<Row[]>(start.rows.map((r) => ({ ...r })));
  let party = $state(start.party);
  let busy = $state(false);

  const byLabel = $derived(new Map(data.picks.map((p) => [p.label, p])));
  const pickOf = (r: Row) => data.picks.find((p) => p.variant_id === r.variant_id);
  function chose(r: Row) {
    const p = byLabel.get(r.description);
    r.variant_id = p?.variant_id ?? '';
    if (p && !r.rate && p.rate !== null) r.rate = String(p.rate);
    if (p && !r.qty) r.qty = '1';
  }
  const amount = (r: Row) => (Number(r.qty) || 0) * (Number(r.rate) || 0);
  const total = $derived(Math.round(rows.reduce((a, r) => a + amount(r), 0)));
  const partyName = $derived(data.parties.find((p) => p.id === party)?.name ?? '');
</script>

<Seo title="New khata bill" noindex />

<p class="back"><a href={party ? `/admin/khata/${party}` : '/admin/khata'}>← Back to khata</a></p>
<h1>New khata bill</h1>
<p class="muted sub">No GST. The bill number (1, 2, 3 … for this customer) is given when you save. Catalogue colours lower the stock.</p>

{#if form?.message}<div class="alert alert--error">{form.message}</div>{/if}

<form
  class="card bill"
  method="POST"
  action="?/create"
  use:enhance={() => {
    busy = true;
    return async ({ update }) => {
      await update({ reset: false });
      busy = false;
    };
  }}
>
  <div class="form-grid form-grid--2">
    <div class="field">
      <label for="b-party">Customer *</label>
      <select id="b-party" name="party_id" bind:value={party} required>
        <option value="">— Choose customer —</option>
        {#each data.parties as p (p.id)}<option value={p.id}>{p.name}{p.city ? ` · ${p.city}` : ''}</option>{/each}
      </select>
      <span class="hint">Not in the list? <a href="/admin/khata">Add the customer first</a>.</span>
    </div>
    <div class="field">
      <label for="b-date">Bill date *</label>
      <input id="b-date" name="bill_date" type="date" required value={form?.values?.bill_date ?? data.today} />
    </div>
  </div>

  <datalist id="picks">
    {#each data.picks as p (p.variant_id)}<option value={p.label}></option>{/each}
  </datalist>

  <div class="items">
    {#each rows as r, i (i)}
      {@const pk = pickOf(r)}
      <div class="item">
        <div class="field desc">
          <label for={`d${i}`}>Item {i + 1}</label>
          <input id={`d${i}`} name="item_description" list="picks" bind:value={r.description} oninput={() => chose(r)} placeholder="Type SKU / design, or any item" autocomplete="off" />
          <input type="hidden" name="item_variant" value={r.variant_id} />
          {#if pk}<span class="hint">From catalogue · {pk.stock === null ? 'stock not counted' : `${pk.stock} in stock`}</span>{/if}
        </div>
        <div class="field">
          <label for={`q${i}`}>Qty</label>
          <input id={`q${i}`} name="item_qty" type="number" inputmode="numeric" min="1" step="1" bind:value={r.qty} />
        </div>
        <div class="field">
          <label for={`r${i}`}>Rate ₹</label>
          <input id={`r${i}`} name="item_rate" type="number" inputmode="decimal" min="0" step="0.01" bind:value={r.rate} />
        </div>
        <div class="amt">
          <span class="muted">Amount</span>
          <strong>{formatPrice(amount(r))}</strong>
          {#if rows.length > 1}<button type="button" class="linkbtn" onclick={() => rows.splice(i, 1)}>Remove</button>{/if}
        </div>
      </div>
    {/each}
    <button type="button" class="btn btn--sm btn--outline add" onclick={() => rows.push(blank())}>+ Add item</button>
  </div>

  <div class="field">
    <label for="b-notes">Note (optional)</label>
    <input id="b-notes" name="notes" value={form?.values?.notes ?? ''} placeholder="e.g. Delivered by hand" />
  </div>

  <div class="foot">
    <div class="tot"><span class="muted">Bill total{partyName ? ` · ${partyName}` : ''}</span><strong>{formatPrice(total)}</strong></div>
    <button class="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save bill'}</button>
  </div>
</form>

<style>
  .back { margin: 0 0 6px; font-size: 0.9rem; }
  .sub { margin: -6px 0 14px; }
  .bill { display: grid; gap: 14px; }
  .items { display: grid; gap: 10px; }
  .item { display: grid; grid-template-columns: minmax(0, 1fr) 90px 120px 130px; gap: 10px; align-items: start; padding: 10px; border: 1px solid var(--charcoal-08); border-radius: 12px; background: var(--ivory); }
  .amt { display: grid; gap: 2px; padding-top: 22px; text-align: right; font-variant-numeric: tabular-nums lining-nums; }
  .amt .muted { font-size: 0.75rem; }
  .linkbtn { background: none; border: 0; padding: 0; color: #a3122b; text-decoration: underline; cursor: pointer; font: inherit; font-size: 0.8rem; justify-self: end; }
  .add { justify-self: start; }
  .foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; border-top: 1px solid var(--charcoal-08); padding-top: 12px; }
  .tot { display: grid; }
  .tot strong { font-size: 1.6rem; color: var(--burgundy); font-variant-numeric: tabular-nums lining-nums; }
  @media (max-width: 700px) {
    .item { grid-template-columns: 1fr 1fr; }
    .desc { grid-column: 1 / -1; }
    .amt { grid-column: 1 / -1; padding-top: 0; display: flex; justify-content: space-between; align-items: baseline; text-align: left; }
    .foot .btn { width: 100%; }
  }
</style>
