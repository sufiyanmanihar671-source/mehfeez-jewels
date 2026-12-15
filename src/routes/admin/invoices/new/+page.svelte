<script lang="ts">
  import { enhance } from '$app/forms';
  import { untrack } from 'svelte';
  import Seo from '$lib/components/Seo.svelte';
  import { STATES, calcInvoice, inr, stateFromGstin, stateName } from '$lib/gst';
  let { data, form } = $props();

  type Row = { key: number; description: string; hsn: string; qty: string; rate: string; gst: string };
  let nextKey = 1;
  const blank = (): Row => ({ key: nextKey++, description: '', hsn: '7117', qty: '', rate: '', gst: '3' });
  const v = untrack(() => (form?.values ?? {}) as Record<string, any>);
  const e = $derived((form?.errors ?? {}) as Record<string, string>);

  let rows = $state<Row[]>(
    Array.isArray(v.items) && v.items.length
      ? v.items.map((r: any) => ({ key: nextKey++, description: r.description, hsn: r.hsn, qty: r.qty, rate: r.rate, gst: r.gst_rate }))
      : [blank()]
  );
  let name = $state(String(v.buyer_name ?? ''));
  let gstin = $state(String(v.buyer_gstin ?? ''));
  let stateCode = $state(String(v.buyer_state_code ?? ''));
  let address = $state(String(v.buyer_address ?? ''));
  let phone = $state(String(v.buyer_phone ?? ''));
  let busy = $state(false);
  let filled = $state(false);

  const intra = $derived(stateCode !== '' && stateCode === data.sellerState);
  const calc = $derived(
    calcInvoice(
      rows.map((r) => ({ qty: Number(r.qty) || 0, rate: Number(r.rate) || 0, gst: Number(r.gst) || 0 })),
      intra
    )
  );

  function onGstin() {
    gstin = gstin.toUpperCase().replace(/\s/g, '');
    const s = stateFromGstin(gstin);
    if (gstin.length >= 2 && s) stateCode = s; // state is the first two digits of the GST number
    // A customer billed before: fill everything else from the earlier bill.
    filled = false;
    if (gstin.length === 15) {
      const b = data.buyers.find((x) => x.buyer_gstin === gstin);
      if (b) {
        name = b.buyer_name;
        stateCode = b.buyer_state_code;
        address = b.buyer_address ?? '';
        phone = b.buyer_phone ?? '';
        filled = true;
      }
    }
  }
  function pickBuyer() {
    const b = data.buyers.find((x) => x.buyer_name.toLowerCase() === name.trim().toLowerCase());
    if (!b) return;
    gstin = b.buyer_gstin ?? '';
    stateCode = b.buyer_state_code;
    address = b.buyer_address ?? '';
    phone = b.buyer_phone ?? '';
  }
</script>

<Seo title="New invoice — Admin" noindex />

<p><a class="backbtn" href="/admin/invoices"><span class="arr">←</span> All invoices</a></p>
<h1>New GST invoice</h1>

{#if !data.gstin}
  <div class="alert alert--error">Add your GST number first: <a href="/admin/settings">Admin → Settings</a>.</div>
{:else}
  <p class="muted">Billing from <strong>Mehfeez Jewels</strong> · GSTIN {data.gstin} · {stateName(data.sellerState)}</p>
{/if}
{#if form?.message}<div class="alert alert--error">{form.message}</div>{/if}

<form
  method="POST"
  action="?/create"
  novalidate
  use:enhance={() => {
    busy = true;
    return async ({ update }) => {
      await update({ reset: false });
      busy = false;
    };
  }}
>
  <section class="card">
    <h2>Customer</h2>
    <div class="form-grid">
      <div class="field">
        <label for="n">Customer / shop name</label>
        <input id="n" name="buyer_name" list="buyers" bind:value={name} onchange={pickBuyer} autocomplete="off" aria-invalid={!!e.buyer_name} />
        <datalist id="buyers">{#each data.buyers as b}<option value={b.buyer_name}></option>{/each}</datalist>
        {#if e.buyer_name}<span class="field-error">{e.buyer_name}</span>{/if}
      </div>
      <div class="field">
        <label for="g">Customer GST number <span class="opt">(if they have one)</span></label>
        <input id="g" name="buyer_gstin" bind:value={gstin} oninput={onGstin} maxlength="15" autocapitalize="characters" autocomplete="off" aria-invalid={!!e.buyer_gstin} />
        {#if e.buyer_gstin}<span class="field-error">{e.buyer_gstin}</span>
        {:else if filled}<span class="hint">Customer found from an earlier bill: details filled in.</span>{/if}
      </div>
      <div class="field">
        <label for="s">State</label>
        <select id="s" name="buyer_state_code" bind:value={stateCode} aria-invalid={!!e.buyer_state_code}>
          <option value="">Choose state</option>
          {#each STATES as [c, n]}<option value={c}>{n} ({c})</option>{/each}
        </select>
        {#if e.buyer_state_code}<span class="field-error">{e.buyer_state_code}</span>
        {:else if stateCode}<span class="hint">{intra ? 'Same state as you: CGST + SGST will be charged.' : 'Different state: IGST will be charged.'}</span>{/if}
      </div>
      <div class="field">
        <label for="ph">Phone <span class="opt">(optional)</span></label>
        <input id="ph" name="buyer_phone" type="tel" bind:value={phone} aria-invalid={!!e.buyer_phone} />
        {#if e.buyer_phone}<span class="field-error">{e.buyer_phone}</span>{/if}
      </div>
      <div class="field wide">
        <label for="a">Address <span class="opt">(optional)</span></label>
        <textarea id="a" name="buyer_address" rows="2" bind:value={address}></textarea>
        {#if e.buyer_address}<span class="field-error">{e.buyer_address}</span>{/if}
      </div>
      <div class="field">
        <label for="d">Invoice date</label>
        <input id="d" name="invoice_date" type="date" value={v.invoice_date ?? data.today} aria-invalid={!!e.invoice_date} />
        {#if e.invoice_date}<span class="field-error">{e.invoice_date}</span>{/if}
      </div>
    </div>
  </section>

  <section class="card">
    <h2>Items</h2>
    {#if e.items}<div class="alert alert--error">{e.items}</div>{/if}
    <datalist id="products">{#each data.productNames as p}<option value={p}></option>{/each}</datalist>
    <div class="items">
      {#each rows as r, i (r.key)}
        <div class="item">
          <div class="field name">
            <label for={`d${r.key}`}>Item {i + 1}</label>
            <input id={`d${r.key}`} name="item_description" list="products" placeholder="e.g. Bridal Set" bind:value={r.description} autocomplete="off" />
          </div>
          <div class="field">
            <label for={`q${r.key}`}>Qty</label>
            <input id={`q${r.key}`} name="item_qty" type="number" inputmode="decimal" min="0" step="any" bind:value={r.qty} />
          </div>
          <div class="field">
            <label for={`r${r.key}`}>Rate ₹</label>
            <input id={`r${r.key}`} name="item_rate" type="number" inputmode="decimal" min="0" step="0.01" bind:value={r.rate} />
          </div>
          <div class="field">
            <label for={`h${r.key}`}>HSN</label>
            <input id={`h${r.key}`} name="item_hsn" inputmode="numeric" maxlength="8" bind:value={r.hsn} />
          </div>
          <div class="field">
            <label for={`t${r.key}`}>GST %</label>
            <select id={`t${r.key}`} name="item_gst" bind:value={r.gst}>
              {#each ['0', '3', '5', '12', '18', '28'] as g}<option value={g}>{g}%</option>{/each}
            </select>
          </div>
          <div class="amt">
            <span>Amount</span>
            <strong>₹{inr(calc.lines[i]?.amount ?? 0)}</strong>
          </div>
          {#if rows.length > 1}
            <button class="rm" type="button" aria-label={`Remove item ${i + 1}`} onclick={() => (rows = rows.filter((x) => x.key !== r.key))}>✕</button>
          {/if}
        </div>
      {/each}
    </div>
    <button class="btn btn--outline btn--sm" type="button" onclick={() => (rows = [...rows, blank()])}>+ Add another item</button>
  </section>

  <section class="card">
    <h2>Notes <span class="opt">(optional, printed on the bill)</span></h2>
    <div class="field">
      <textarea id="no" name="notes" rows="2" aria-label="Notes">{v.notes ?? ''}</textarea>
      {#if e.notes}<span class="field-error">{e.notes}</span>{/if}
    </div>
  </section>

  <section class="card totals" aria-live="polite">
    <div><span>Sub total</span><strong>₹{inr(calc.subtotal)}</strong></div>
    {#if !stateCode}
      <div><span>GST</span><em>Choose the customer’s state</em></div>
    {:else if intra}
      <div><span>CGST</span><strong>₹{inr(calc.cgst)}</strong></div>
      <div><span>SGST</span><strong>₹{inr(calc.sgst)}</strong></div>
    {:else}
      <div><span>IGST</span><strong>₹{inr(calc.igst)}</strong></div>
    {/if}
    {#if calc.roundOff}<div><span>Round off</span><strong>{calc.roundOff > 0 ? '+' : '−'}₹{inr(Math.abs(calc.roundOff))}</strong></div>{/if}
    <div class="grand"><span>Total</span><strong>₹{inr(calc.total)}</strong></div>
  </section>

  <div class="actions">
    <button class="btn" type="submit" disabled={busy || !data.gstin}>{busy ? 'Creating…' : 'Create invoice'}</button>
    <a class="btn btn--outline" href="/admin/invoices">Cancel</a>
  </div>
  <p class="muted small">Once created, an invoice cannot be edited (GST rule). If something is wrong, cancel it and make a new one.</p>
</form>

<style>
  form { display: grid; gap: 16px; max-width: 880px; }
  .card { margin: 0; }
  .opt { font-weight: 400; color: var(--text-muted, #756666); font-size: 0.85em; }
  .wide { grid-column: 1 / -1; }
  .items { display: grid; gap: 14px; margin-bottom: 14px; }
  .item { position: relative; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; padding: 14px; padding-right: 44px; background: var(--cream, #f8f1e9); border-radius: 12px; }
  .item .name { grid-column: 1 / -1; }
  .amt { display: grid; align-content: end; gap: 2px; font-size: 0.82rem; color: var(--text-muted, #756666); }
  .amt strong { font-size: 1rem; color: var(--text, #302323); }
  .rm { position: absolute; top: 8px; right: 8px; width: 30px; height: 30px; border-radius: 50%; border: 0; background: var(--white); color: var(--burgundy-deep, #650d26); cursor: pointer; }
  @media (min-width: 860px) {
    .item { grid-template-columns: minmax(0, 2.4fr) 0.8fr 1fr 1fr 0.9fr 1.1fr; padding-right: 48px; align-items: end; }
    .item .name { grid-column: auto; }
  }
  .totals { display: grid; gap: 8px; }
  .totals div { display: flex; justify-content: space-between; gap: 12px; }
  .totals .grand { border-top: 2px solid var(--burgundy-deep, #650d26); padding-top: 10px; font-size: 1.2rem; color: var(--burgundy-deep, #650d26); }
  .actions { display: flex; gap: 10px; flex-wrap: wrap; }
  .small { font-size: 0.85rem; }
</style>
