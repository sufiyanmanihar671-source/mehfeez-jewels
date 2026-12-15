<script lang="ts">
  import { enhance } from '$app/forms';
  import { untrack } from 'svelte';
  import Seo from '$lib/components/Seo.svelte';
  import { formatPrice } from '$lib/format';
  let { data, form } = $props();

  type Row = { description: string; variant_id: string; unit: 'pcs' | 'kg'; qty: string; rate: string; pick?: string; colours?: string[] };
  const blank = (): Row => ({ description: '', variant_id: '', unit: 'pcs', qty: '', rate: '' });
  // Start values (after a failed save, keep what was typed).
  const start = untrack(() => ({
    rows: (form?.values?.items as Row[] | undefined)?.length ? (form!.values!.items as Row[]) : [blank(), blank()],
    party: String(form?.values?.party_id ?? data.party ?? '')
  }));
  let rows = $state<Row[]>(start.rows.map((r) => ({ ...r })));
  let party = $state(start.party);
  let busy = $state(false);

  type Pick = (typeof data.picks)[number];
  const byLabel = $derived(new Map(data.picks.map((p) => [p.label.toLowerCase(), p])));
  const bySku = $derived(
    data.picks.reduce((m, p) => m.set(p.sku.toLowerCase(), [...(m.get(p.sku.toLowerCase()) ?? []), p]), new Map<string, Pick[]>())
  );
  const pickOf = (r: Row) => data.picks.find((p) => p.key === r.pick);
  function use(r: Row, p: Pick) {
    r.pick = p.key;
    r.variant_id = p.variant_id ?? '';
    r.description = p.label;
    r.unit = 'pcs';
    r.colours = undefined;
    r.rate = p.rate !== null ? String(p.rate) : r.rate;
    if (!r.qty) r.qty = '1';
  }
  // Typing a SKU (e.g. MJ-BR-001) or choosing from the list fills the design, colour and price.
  function typed(r: Row) {
    const t = r.description.trim().toLowerCase();
    const exact = byLabel.get(t);
    if (exact) return use(r, exact);
    const sameSku = bySku.get(t);
    r.pick = undefined;
    r.variant_id = '';
    if (sameSku?.length === 1) return use(r, sameSku[0]);
    r.colours = sameSku && sameSku.length > 1 ? sameSku.map((p) => p.key) : undefined;
  }
  const amount = (r: Row) => (Number(r.qty) || 0) * (Number(r.rate) || 0);
  const total = $derived(Math.round(rows.reduce((a, r) => a + amount(r), 0)));
  const partyName = $derived(data.parties.find((p) => p.id === party)?.name ?? '');
  const prevBal = $derived(Number(data.balances[party] ?? 0));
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
    {#each data.picks as p (p.key)}<option value={p.label}></option>{/each}
  </datalist>

  <div class="items">
    <div class="ihead" aria-hidden="true"><span>Item</span><span>Unit</span><span>Qty</span><span>Rate ₹</span><span class="r">Amount</span><span></span></div>
    {#each rows as r, i (i)}
      {@const pk = pickOf(r)}
      <div class="item">
        <div class="c desc">
          <label class="mini" for={`d${i}`}>Item {i + 1}</label>
          <input id={`d${i}`} name="item_description" list="picks" bind:value={r.description} oninput={() => typed(r)} placeholder="SKU (e.g. MJ-BR-001) or item name" autocomplete="off" />
          <input type="hidden" name="item_variant" value={r.variant_id} />
          {#if r.colours}
            <div class="colours">
              <span class="hint">Colour:</span>
              {#each r.colours as key (key)}
                {@const c = data.picks.find((p) => p.key === key)}
                {#if c}<button type="button" class="chip" onclick={() => use(r, c)}>{c.colour}{c.stock !== null ? ` (${c.stock})` : ''}</button>{/if}
              {/each}
            </div>
          {:else if pk}
            <span class="hint">{pk.stock === null ? 'Catalogue design' : `${pk.stock} pcs in stock`}{pk.rate === null ? ' · no price set' : ''}</span>
          {/if}
        </div>
        <div class="c">
          <label class="mini" for={`u${i}`}>Unit</label>
          <select id={`u${i}`} name="item_unit" bind:value={r.unit} disabled={!!r.variant_id}>
            <option value="pcs">Pcs</option>
            <option value="kg">Kg</option>
          </select>
          {#if r.variant_id}<input type="hidden" name="item_unit" value="pcs" />{/if}
        </div>
        <div class="c">
          <label class="mini" for={`q${i}`}>{r.unit === 'kg' ? 'Kg' : 'Qty'}</label>
          <input id={`q${i}`} name="item_qty" type="number" inputmode="decimal" min={r.unit === 'kg' ? '0.001' : '1'} step={r.unit === 'kg' ? '0.001' : '1'} bind:value={r.qty} placeholder={r.unit === 'kg' ? '0.000' : '0'} />
        </div>
        <div class="c">
          <label class="mini" for={`r${i}`}>Rate ₹{r.unit === 'kg' ? '/kg' : ''}</label>
          <input id={`r${i}`} name="item_rate" type="number" inputmode="decimal" min="0" step="0.01" bind:value={r.rate} placeholder="0" />
        </div>
        <div class="c amt"><strong>{formatPrice(amount(r))}</strong></div>
        <div class="c x">
          {#if rows.length > 1}<button type="button" class="del" aria-label={`Remove item ${i + 1}`} onclick={() => rows.splice(i, 1)}>×</button>{/if}
        </div>
      </div>
    {/each}
    <button type="button" class="addrow" onclick={() => rows.push(blank())}>+ Add item</button>
  </div>

  <div class="field">
    <label for="b-notes">Note (optional)</label>
    <input id="b-notes" name="notes" value={form?.values?.notes ?? ''} placeholder="e.g. Delivered by hand" />
  </div>

  <div class="foot">
    <dl class="sum">
      <dt>This bill</dt><dd>{formatPrice(total)}</dd>
      {#if party}
        <dt>Previous balance{partyName ? ` · ${partyName}` : ''}</dt><dd>{formatPrice(prevBal)}</dd>
        <dt class="big">Total balance due</dt><dd class="big">{formatPrice(prevBal + total)}</dd>
      {/if}
    </dl>
    <button class="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save bill'}</button>
  </div>
</form>

<style>
  .back { margin: 0 0 6px; font-size: 0.9rem; }
  .sub { margin: -6px 0 14px; }
  .bill { display: grid; gap: 14px; }
  .items { display: grid; gap: 0; border: 1px solid var(--charcoal-08); border-radius: 12px; overflow: hidden; background: var(--white); }
  .ihead, .item { display: grid; grid-template-columns: minmax(0, 1fr) 78px 86px 110px 120px 34px; gap: 8px; align-items: start; padding: 8px 10px; }
  .ihead { background: var(--cream, #f8f1e9); font-size: 0.68rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted, #756666); }
  .ihead .r { text-align: right; }
  .item { border-top: 1px solid var(--charcoal-08); }
  .item input, .item select { min-height: 40px; padding: 6px 10px; font-size: 0.95rem; border-radius: 8px; }
  .item .hint { display: block; margin-top: 3px; font-size: 0.75rem; }
  .mini { display: none; }
  .amt { padding-top: 10px; text-align: right; font-variant-numeric: tabular-nums lining-nums; white-space: nowrap; }
  .del { width: 32px; height: 40px; border: 0; background: none; color: #a3122b; font-size: 1.3rem; cursor: pointer; border-radius: 8px; }
  .del:hover { background: #fbeaea; }
  .addrow { justify-self: stretch; border: 0; border-top: 1px dashed var(--charcoal-15, #ddd); background: none; color: var(--burgundy); font: inherit; font-weight: 600; padding: 10px; cursor: pointer; text-align: left; }
  .addrow:hover { background: var(--cream, #f8f1e9); }
  .colours { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-top: 6px; }
  .chip { border: 1px solid var(--burgundy); background: var(--white); color: var(--burgundy); border-radius: 999px; padding: 5px 11px; font: inherit; font-size: 0.82rem; cursor: pointer; }
  .chip:hover { background: var(--burgundy); color: var(--white); }
  .foot { display: flex; justify-content: space-between; align-items: flex-end; gap: 14px; flex-wrap: wrap; border-top: 1px solid var(--charcoal-08); padding-top: 12px; }
  .sum { display: grid; grid-template-columns: auto auto; gap: 4px 18px; margin: 0; font-variant-numeric: tabular-nums lining-nums; }
  .sum dt { color: var(--muted, #756666); font-size: 0.9rem; }
  .sum dd { margin: 0; text-align: right; font-weight: 600; }
  .sum .big { font-size: 1.15rem; font-weight: 700; color: var(--burgundy); border-top: 1px solid var(--charcoal-08); padding-top: 4px; }
  @media (max-width: 700px) {
    .ihead { display: none; }
    .item { grid-template-columns: 70px 1fr 1fr 34px; gap: 6px 8px; padding: 10px; }
    .desc { grid-column: 1 / -1; }
    .mini { display: block; font-size: 0.66rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted, #756666); margin-bottom: 2px; }
    .desc .mini { display: none; }
    .amt { grid-column: 1 / -2; grid-row: 3; padding-top: 0; text-align: left; font-size: 0.9rem; }
    .x { grid-column: 4; grid-row: 2; padding-top: 16px; }
    .foot .btn { width: 100%; }
    .sum { width: 100%; }
  }
</style>
