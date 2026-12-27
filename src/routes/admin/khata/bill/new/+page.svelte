<script lang="ts">
  import { enhance } from '$app/forms';
  import { onMount, tick, untrack } from 'svelte';
  import Seo from '$lib/components/Seo.svelte';
  import { formatPrice } from '$lib/format';
  import { splitDescription } from '$lib/khataGroups';
  let { data, form } = $props();

  type Row = { description: string; variant_id: string; product_id?: string; unit: 'pcs' | 'kg'; qty: string; rate: string; pick?: string; disc?: string; discType?: 'rs' | 'pct'; showDisc?: boolean; noCost?: boolean; profit?: boolean };
  // A new item starts as "Necklace Set" (the most common item) — click the box to type another name.
  const DEFAULT_ITEM = 'Necklace Set';
  const blank = (): Row => ({ description: DEFAULT_ITEM, variant_id: '', unit: 'pcs', qty: '', rate: '', disc: '', discType: 'pct' });
  // Start values (after a failed save, keep what was typed).
  // Editing a saved bill: its lines come back (discount shown as % of the price before it).
  const fromEdit = (): Row[] =>
    (data.edit?.items ?? []).map((x) => {
      const list = x.list_rate ?? x.rate;
      const pct = x.list_rate && x.list_rate > 0 ? Math.round(((x.list_rate - x.rate) / x.list_rate) * 10000) / 100 : 0;
      return { description: x.description, variant_id: '', unit: x.unit as 'pcs' | 'kg', qty: String(x.qty), rate: String(list), disc: pct ? String(pct) : '', discType: 'pct', profit: x.profit === null ? undefined : x.profit };
    });
  const start = untrack(() => ({
    rows: (form?.values?.items as Row[] | undefined)?.length ? (form!.values!.items as Row[]) : data.edit ? [...fromEdit(), blank()] : [blank()],
    party: String(form?.values?.party_id ?? data.edit?.party_id ?? data.party ?? '')
  }));
  const editing = untrack(() => data.edit);
  let rows = $state<Row[]>(start.rows.map((r) => ({ ...r })));
  let party = $state(start.party);
  let billDate = $state(String(untrack(() => form?.values?.bill_date ?? data.edit?.bill_date ?? data.today)));
  let notes = $state(String(untrack(() => form?.values?.notes ?? data.edit?.notes ?? '')));
  let busy = $state(false);

  // Unsaved bill = a draft in this browser, so going back by mistake loses nothing.
  // It is brought back next time "New bill" is opened, and removed once the bill is saved.
  type Draft = { party: string; rows: Row[]; billDate: string; notes: string };
  const DRAFT_KEY = 'mehfeez-credit-bill-draft';
  const hasItems = (rs: Row[]) => rs.some((r) => String(r.qty ?? '').trim() || String(r.rate ?? '').trim() || (r.description.trim() && r.description.trim() !== DEFAULT_ITEM));
  let ready = $state(false);
  let restored = $state(false);
  let otherDraft = $state<Draft | null>(null);
  function readDraft(): Draft | null {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as Draft | null;
      return d && Array.isArray(d.rows) && hasItems(d.rows) ? d : null;
    } catch {
      return null;
    }
  }
  function useDraft(d: Draft) {
    party = d.party || party;
    rows = d.rows.map((r) => ({ ...r }));
    if (!rows.some((x) => !String(x.qty ?? '').trim() && !String(x.rate ?? '').trim())) rows.push(blank());
    billDate = d.billDate || billDate;
    notes = d.notes ?? '';
    restored = true;
    otherDraft = null;
  }
  function startFresh() {
    localStorage.removeItem(DRAFT_KEY);
    rows = [blank()];
    notes = '';
    billDate = data.today;
    restored = false;
    otherDraft = null;
  }
  onMount(() => {
    const d = untrack(() => (form?.values || editing ? null : readDraft()));
    if (d) {
      if (!data.party || !d.party || d.party === data.party) useDraft(d);
      else otherDraft = d;
    }
    ready = true;
  });
  $effect(() => {
    if (!ready || editing) return; // an edited bill is not kept as a new-bill draft
    const d: Draft = { party, rows: $state.snapshot(rows) as Row[], billDate, notes };
    if (hasItems(d.rows)) localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    else if (!otherDraft) localStorage.removeItem(DRAFT_KEY);
  });

  type Pick = (typeof data.picks)[number];
  const byLabel = $derived(new Map(data.picks.map((p) => [p.label.toLowerCase(), p])));
  const bySku = $derived(
    data.picks.reduce((m, p) => m.set(p.sku.toLowerCase(), [...(m.get(p.sku.toLowerCase()) ?? []), p]), new Map<string, Pick[]>())
  );
  const pickOf = (r: Row) => data.picks.find((p) => p.key === r.pick);
  // The suggestion list shows each design once ("SKU · name"); choosing it brings all its colours.
  const designLabel = (p: Pick) => p.label.split(' · ').slice(0, 2).join(' · ');
  // Profit tick: until you change it, items whose name has a profit word (e.g. "necklace") start ticked.
  const profitWords = $derived(String(data.profitWords ?? 'necklace').split(',').map((w) => w.trim().toLowerCase()).filter(Boolean));
  const profitOn = (r: Row) => (r.profit !== undefined ? r.profit : profitWords.some((w) => r.description.toLowerCase().includes(w)));
  // Names typed on earlier bills (shortcut list).
  const recentByName = $derived(new Map(data.recent.map((x) => [x.name.toLowerCase(), x])));
  const designs = $derived([...new Map(data.picks.map((p) => [p.sku.toLowerCase(), designLabel(p)])).entries()]);
  const byDesign = $derived(new Map(designs.map(([sku, label]) => [label.toLowerCase(), sku])));
  const fromPick = (p: Pick, qty = ''): Row => ({
    description: p.label,
    variant_id: p.variant_id ?? '',
    product_id: p.product_id ?? '',
    unit: 'pcs',
    qty,
    rate: p.rate !== null ? String(p.rate) : '',
    pick: p.key,
    disc: '',
    discType: 'pct'
  });
  async function focusQty(i: number) {
    await tick();
    document.querySelector<HTMLInputElement>(`#q${i}`)?.focus();
  }
  // Typing a SKU (e.g. MJ-BR-001) fills the design and price. A design with several colours
  // becomes one line per colour: just type the quantity of each colour (empty = not in the bill).
  // Shortcuts: a code becomes words when a space follows it (or when leaving the box): "mk ns" → "Moissanite Kundan Necklace Set".
  const codeMap = $derived(new Map(data.shortcuts.map((x) => [x.code.toLowerCase(), x.name])));
  function expandCodes(text: string, all: boolean) {
    const parts = text.split(' ');
    const upto = all ? parts.length : parts.length - 1; // the word still being typed is left alone
    let changed = false;
    for (let k = 0; k < upto; k++) {
      const hit = codeMap.get(parts[k].toLowerCase());
      if (hit) {
        parts[k] = hit;
        changed = true;
      }
    }
    return changed ? parts.join(' ') : text;
  }
  function typed(i: number, done = false) {
    const r = rows[i];
    // A line that is already a chosen colour stays as it is.
    if (r.pick && pickOf(r)?.label === r.description) return;
    if (!r.pick && codeMap.size && (done || r.description.endsWith(' '))) {
      const ex = expandCodes(r.description, done);
      if (ex !== r.description) r.description = done ? ex.trim() : ex;
    }
    const t = r.description.trim().toLowerCase();
    const exact = byLabel.get(t); // a colour picked from an older list
    const designSku = byDesign.get(t); // a design picked from the list
    let skuKey = exact ? exact.sku.toLowerCase() : designSku ?? (bySku.has(t) ? t : undefined);
    // While typing a SKU, wait if a longer SKU also starts with it (MJ-1 vs MJ-10); Enter / leaving the box settles it.
    if (skuKey === t && !done && [...bySku.keys()].some((k) => k !== t && k.startsWith(t))) skuKey = undefined;
    const found = skuKey ? bySku.get(skuKey) : undefined;
    if (!found?.length) {
      r.pick = undefined;
      r.variant_id = '';
      // A name used on an earlier bill: fill its last rate and unit (only if the rate is still empty).
      const old = recentByName.get(t);
      if (old && !String(r.rate ?? '').trim()) {
        r.unit = old.unit;
        r.rate = String(old.rate);
        if (done || r.description.trim().length > 2) focusQty(i);
      }
      return;
    }
    // Every colour of the design, one line each (colours already on the bill are not added twice).
    const fresh = found.filter((p) => !rows.some((x, j) => j !== i && x.pick === p.key));
    if (!fresh.length) {
      rows.splice(i, 1, blank());
      return;
    }
    rows.splice(i, 1, ...fresh.map((p) => fromPick(p, exact && p.key === exact.key ? r.qty : '')));
    if (!rows.some((x) => !String(x.qty ?? '').trim() && !String(x.rate ?? '').trim())) rows.push(blank());
    const first = exact ? Math.max(0, fresh.findIndex((p) => p.key === exact.key)) : 0;
    focusQty(i + first);
  }
  function removeDesign(design: string) {
    rows = rows.filter((x) => !(x.pick && splitDescription(x.description).design === design));
    if (!rows.some((x) => !String(x.qty ?? '').trim() && !String(x.rate ?? '').trim())) rows.push(blank());
  }
  // A colour can't be sold beyond its stock: show it on the line and keep Save off.
  const over = (r: Row) => {
    const pk = pickOf(r);
    return !!pk && pk.stock !== null && Number(r.qty) > pk.stock;
  };
  const overRows = $derived(rows.filter(over));
  const overCount = $derived(overRows.length);
  // Ticked after checking the shelf: the extra pieces are added to stock when the bill is saved.
  let addStock = $state(false);
  $effect(() => {
    if (!overCount) addStock = false;
  });
  // Price after the discount (₹ off per piece / kg, or % off).
  const netRate = (r: Row) => {
    const rate = Number(r.rate) || 0;
    const d = r.unit === 'kg' ? 0 : Number(r.disc) || 0;
    return Math.max(0, Math.round(rate * (1 - d / 100) * 100) / 100); // discount is always a percent
  };
  const amount = (r: Row) => (Number(r.qty) || 0) * netRate(r);
  // One discount for every colour of a design.
  let openDisc = $state<Record<string, boolean>>({});
  const designRows = (design: string) => rows.filter((x) => x.pick && splitDescription(x.description).design === design);
  function setDesignDisc(design: string, disc: string, type: 'rs' | 'pct') {
    for (const x of designRows(design)) {
      x.disc = disc;
      x.discType = type;
    }
  }
  // One discount on every item of the bill (each item can still be changed after).
  let allOpen = $state(false);
  let allDisc = $state('');
  let allType = $state<'rs' | 'pct'>('pct');
  function applyAll() {
    for (const x of rows) if (x.unit !== 'kg' && x.description.trim() && String(x.rate ?? '').trim()) {
      x.disc = allDisc;
      x.discType = allType;
    }
  }
  const discText = (r: Row) => (Number(r.disc) > 0 ? `${Number(r.disc)}% off → ₹${netRate(r)}` : '');
  const total = $derived(Math.round(rows.reduce((a, r) => a + amount(r), 0)));
  const partyName = $derived(data.parties.find((p) => p.id === party)?.name ?? '');
  // When editing, the customer's balance already includes this bill — take it out to show what was due before.
  const prevBal = $derived(Number(data.balances[party] ?? 0) - (editing && party === editing.party_id ? editing.total : 0));
</script>

<Seo title="New credit bill" noindex />

<p class="back"><a class="backbtn" href={party ? `/admin/khata/${party}` : '/admin/khata'}><span class="arr">←</span> Back</a></p>
<h1>{editing ? `Edit Bill No. ${editing.bill_no}` : 'New credit bill'}</h1>
<p class="muted sub">No GST. The bill number (1, 2, 3 … for this customer) is given when you save. Discount only on piece items.</p>

{#if form?.message}<div class="alert alert--error">{form.message}</div>{/if}

{#if restored}
  <div class="draft">
    <span>Your unsaved bill was brought back — carry on where you left off.</span>
    <button type="button" class="btn btn--sm btn--outline" onclick={startFresh}>Start a fresh bill</button>
  </div>
{:else if otherDraft}
  <div class="draft">
    <span>You have an unsaved bill for <strong>{data.parties.find((x) => x.id === otherDraft?.party)?.name ?? 'another customer'}</strong>.</span>
    <span class="dbtns">
      <button type="button" class="btn btn--sm" onclick={() => otherDraft && useDraft(otherDraft)}>Continue that bill</button>
      <button type="button" class="btn btn--sm btn--outline" onclick={startFresh}>Discard it</button>
    </span>
  </div>
{/if}

<form
  class="card bill"
  method="POST"
  action="?/create"
  use:enhance={() => {
    busy = true;
    return async ({ result, update }) => {
      if (result.type === 'redirect') {
        ready = false;
        localStorage.removeItem(DRAFT_KEY);
      }
      await update({ reset: false });
      busy = false;
    };
  }}
>
  <div class="form-grid form-grid--2">
    <div class="field">
      <label for="b-party">Customer *</label>
      {#if editing}<input type="hidden" name="edit_id" value={editing.id} /><input type="hidden" name="party_id" value={party} />{/if}
      <select id="b-party" name={editing ? undefined : 'party_id'} bind:value={party} required disabled={!!editing}>
        <option value="">— Choose customer —</option>
        {#each data.parties as p (p.id)}<option value={p.id}>{p.name}{p.city ? ` · ${p.city}` : ''}</option>{/each}
      </select>
      <span class="hint">Not in the list? <a href="/admin/khata">Add the customer first</a>.</span>
    </div>
    <div class="field">
      <label for="b-date">Bill date *</label>
      <input id="b-date" name="bill_date" type="date" required bind:value={billDate} />
    </div>
  </div>

  <datalist id="picks">
    {#each data.recent as x (x.name)}<option value={x.name}>{x.unit === 'kg' ? `₹${x.rate}/kg` : `₹${x.rate}`}</option>{/each}
    {#each designs as [sku, label] (sku)}<option value={label}></option>{/each}
  </datalist>

  <div class="items">
    <div class="ihead" aria-hidden="true"><span class="sr">Sr.</span><span>Item</span><span>Unit</span><span>Qty</span><span>Rate ₹</span><span class="r">Amount</span><span></span></div>
    {#each rows as r, i (i)}
      {@const pk = pickOf(r)}
      {@const sp = pk ? splitDescription(r.description) : null}
      {@const prev = i > 0 && rows[i - 1].pick ? splitDescription(rows[i - 1].description).design : null}
      {#if sp?.colour && sp.design !== prev}
        <div class="dhead">
          <strong>{sp.design}</strong>
          <span class="dacts">
            <button type="button" class="discbtn" class:on={openDisc[sp.design ?? ''] || Number(r.disc) > 0} onclick={() => (openDisc[sp.design ?? ''] = !openDisc[sp.design ?? ''])}>% Discount</button>
            <button type="button" class="linkbtn" onclick={() => removeDesign(sp.design ?? '')}>Remove design</button>
          </span>
        </div>
        {#if openDisc[sp.design ?? ''] || Number(r.disc) > 0}
          <div class="discrow">
            <label for={`dd${i}`}>Discount on this design (%)</label>
            <input id={`dd${i}`} type="number" inputmode="decimal" min="0" step="0.01" value={r.disc ?? ''} placeholder="0" oninput={(e) => setDesignDisc(sp.design ?? '', e.currentTarget.value, r.discType ?? 'pct')} />
<span class="pctsign">%</span>
            {#if Number(r.disc) > 0}<button type="button" class="linkbtn" onclick={() => { setDesignDisc(sp.design ?? '', '', 'rs'); openDisc[sp.design ?? ''] = false; }}>Remove</button>{/if}
          </div>
        {/if}
      {/if}
      <div class="item" class:colrow={!!sp?.colour}>
        <div class="c srn" aria-label={`Sr. No. ${i + 1}`}>{i + 1}</div>
        <div class="c desc">
          <label class="mini" for={`d${i}`}>Item {i + 1}</label>
          {#if sp?.colour}
            <input type="hidden" name="item_description" value={r.description} />
            <div class="colname">
              <span class="dot" aria-hidden="true"></span><strong>{sp.colour}</strong>
              <span class="hint">{pk?.stock === null ? '' : `${pk?.stock} in stock`}{pk?.rate === null ? ' · no price set' : ''}</span>
            </div>
          {:else}
            <input id={`d${i}`} name="item_description" list="picks" bind:value={r.description} oninput={() => typed(i)} onchange={() => typed(i, true)} onfocus={(e) => { if (r.description === DEFAULT_ITEM) e.currentTarget.select(); }} placeholder="Item name (type 2 letters for earlier items) or SKU" autocomplete="off" />
            {#if pk}
              <span class="hint">{pk.stock === null ? 'Catalogue design' : `${pk.stock} pcs in stock`}{pk.rate === null ? ' · no price set' : ''}</span>
            {/if}
          {/if}
          <input type="hidden" name="item_variant" value={r.variant_id} />
          <input type="hidden" name="item_product" value={r.pick ? (r.product_id ?? '') : ''} />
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
          <input id={`q${i}`} name="item_qty" type="number" inputmode="decimal" min={r.unit === 'kg' ? '0.001' : '1'} step={r.unit === 'kg' ? '0.001' : '1'} bind:value={r.qty} placeholder={r.unit === 'kg' ? '0.000' : '0'} class:bad={over(r)} aria-invalid={over(r)} />
          {#if over(r)}<span class="over">Only {pickOf(r)?.stock} in stock — check</span>{/if}
        </div>
        <div class="c">
          <label class="mini" for={`r${i}`}>Rate ₹{r.unit === 'kg' ? '/kg' : ''}</label>
          <input id={`r${i}`} name="item_rate" type="number" inputmode="decimal" min="0" step="0.01" bind:value={r.rate} placeholder="0" />
          <input type="hidden" name="item_disc" value={r.unit === 'kg' ? '' : (r.disc ?? '')} />
          <input type="hidden" name="item_profit" value={r.unit === 'kg' ? '0' : profitOn(r) ? '1' : '0'} />
          <input type="hidden" name="item_disc_type" value="pct" />
          {#if sp?.colour}
            {#if Number(r.disc) > 0}<span class="disc">{discText(r)}</span>{/if}
          {:else if r.unit === 'kg'}
            <!-- no discount on kg items -->
          {:else if r.showDisc || Number(r.disc) > 0}
            <span class="discin">
              <input type="number" inputmode="decimal" min="0" step="0.01" bind:value={r.disc} placeholder="Disc" aria-label={`Discount on item ${i + 1}`} />
              <span class="pctsign">%</span>
            </span>
            {#if Number(r.disc) > 0}<span class="disc">{discText(r)}</span>{/if}
          {:else}
            <button type="button" class="discbtn sm" onclick={() => (r.showDisc = true)}>% Discount</button>
          {/if}
          {#if r.unit !== 'kg' && r.description.trim()}
            <label class="nocost" class:on={profitOn(r)} title="Ticked: the sales report counts this item's profit. Not ticked: sales only. Never shown on the bill."><input type="checkbox" checked={profitOn(r)} onchange={(e) => (r.profit = e.currentTarget.checked)} /> Profit</label>
          {/if}
        </div>
        <div class="c amt"><strong>{formatPrice(amount(r))}</strong></div>
        <div class="c x">
          {#if rows.length > 1}<button type="button" class="del" aria-label={`Remove item ${i + 1}`} onclick={() => rows.splice(i, 1)}>×</button>{/if}
        </div>
      </div>
    {/each}
    <button type="button" class="addrow" onclick={() => rows.push(blank())}>+ Add item</button>
  </div>
  <p class="hint codes">
    Shortcuts: {#each data.shortcuts.slice(0, 12) as x, k (x.code)}{k ? ' · ' : ''}<b>{x.code}</b> = {x.name}{/each}{data.shortcuts.length > 12 ? ' …' : ''}
    — <a href="/admin/khata/shortcuts">add or change</a>
  </p>

  <div class="alldisc">
    {#if allOpen}
      <label for="all-disc">Discount on all piece items (%)</label>
      <input id="all-disc" type="number" inputmode="decimal" min="0" step="0.01" bind:value={allDisc} placeholder="0" />
      <span class="pctsign">%</span>
      <button type="button" class="btn btn--sm" onclick={applyAll}>Apply to all</button>
      <button type="button" class="linkbtn" onclick={() => { allDisc = ''; applyAll(); allOpen = false; }}>Remove all discounts</button>
    {:else}
      <button type="button" class="discbtn" onclick={() => (allOpen = true)}>% Discount on all piece items</button>
    {/if}
  </div>

  <div class="field">
    <label for="b-notes">Note (optional)</label>
    <input id="b-notes" name="notes" bind:value={notes} placeholder="e.g. Delivered by hand" />
  </div>

  {#if overCount}
    <div class="stockwarn" role="alert">
      <p class="swt">⚠ More than the stock on {overCount === 1 ? '1 line' : `${overCount} lines`} — please check your shelf</p>
      <ul>
        {#each overRows as r (r.pick)}
          {@const pk = pickOf(r)}
          <li><strong>{pk?.sku} · {pk?.colour}</strong>: {pk?.stock} in stock, {Number(r.qty)} on this bill <span class="extra">({Number(r.qty) - (pk?.stock ?? 0)} extra)</span></li>
        {/each}
      </ul>
      <p class="muted swh">If the count is wrong, lower the quantity on the red {overCount === 1 ? 'line' : 'lines'}. If you really have these pieces, tick below — the extra is added to stock (shown in the colour's stock history) and the bill is saved.</p>
      <label class="swc"><input type="checkbox" name="add_stock" value="1" bind:checked={addStock} /> I checked — I have them. Add the extra to stock.</label>
    </div>
  {/if}

  <div class="foot">
    <dl class="sum">
      <dt>This bill</dt><dd>{formatPrice(total)}</dd>
      {#if party}
        <dt>Previous balance{partyName ? ` · ${partyName}` : ''}</dt><dd>{formatPrice(prevBal)}</dd>
        <dt class="big">Total balance due</dt><dd class="big">{formatPrice(prevBal + total)}</dd>
      {/if}
    </dl>
    <div class="save">
      {#if overCount && !addStock}<p class="warn">Check the stock above to save.</p>{/if}
      {#if form?.message}<p class="warn">{form.message}</p>{/if}
      <button class="btn" type="submit" disabled={busy || (overCount > 0 && !addStock)}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Save bill'}</button>
    </div>
  </div>
</form>

<style>
  .back { margin: 0 0 14px; }
  .draft { display: flex; justify-content: space-between; align-items: center; gap: 10px 14px; flex-wrap: wrap; margin: 0 0 12px; padding: 12px 14px; border: 1px solid rgba(101, 13, 38, 0.25); border-left: 4px solid var(--burgundy); border-radius: 10px; background: #fbf3f5; color: #302323; font-size: 0.92rem; }
  .dbtns { display: flex; gap: 8px; flex-wrap: wrap; }
  .sub { margin: -6px 0 14px; }
  .bill { display: grid; gap: 14px; }
  .items { display: grid; gap: 0; border: 1px solid var(--charcoal-08); border-radius: 12px; overflow: hidden; background: var(--white); }
  .ihead, .item { display: grid; grid-template-columns: 30px minmax(0, 1fr) 78px 86px 110px 120px 34px; gap: 8px; align-items: start; padding: 8px 10px; }
  .ihead { background: var(--cream, #f8f1e9); font-size: 0.68rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted, #756666); }
  .ihead .sr { text-align: center; }
  .srn { padding-top: 10px; text-align: center; font-weight: 700; color: var(--burgundy); font-variant-numeric: tabular-nums; }
  .ihead .r { text-align: right; }
  .item { border-top: 1px solid var(--charcoal-08); }
  .dhead { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 10px 4px; border-top: 1px solid var(--charcoal-08); background: #fbf7f2; }
  .dhead strong { font-size: 0.95rem; }
  .item.colrow { border-top: 1px dashed var(--charcoal-08); background: #fdfbf8; }
  .colname { display: flex; align-items: center; gap: 8px; min-height: 40px; padding-left: 12px; flex-wrap: wrap; }
  .colname .hint { margin: 0; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--burgundy); flex: none; }
  .item input.bad { border-color: #a3122b; background: #fff5f5; }
  .over { display: block; margin-top: 3px; font-size: 0.75rem; font-weight: 600; color: #a3122b; }
  .stockwarn { border: 1px solid #e2b4bd; border-left: 4px solid #a3122b; border-radius: 10px; background: #fff7f7; padding: 12px 14px; display: grid; gap: 6px; }
  .stockwarn ul { margin: 0; padding-left: 18px; display: grid; gap: 2px; font-size: 0.92rem; }
  .swt { margin: 0; font-weight: 700; color: #a3122b; }
  .swh { margin: 0; font-size: 0.85rem; }
  .extra { color: #a3122b; font-weight: 600; }
  .swc { display: flex; align-items: center; gap: 8px; font-weight: 600; cursor: pointer; margin-top: 2px; }
  .swc input { width: 18px; height: 18px; accent-color: var(--burgundy); }
  .save { display: grid; gap: 6px; justify-items: end; }
  .warn { margin: 0; color: #a3122b; font-weight: 600; font-size: 0.88rem; text-align: right; }
  .codes { margin: -6px 2px 0; font-size: 0.8rem; color: var(--muted, #756666); }
  .codes b { color: var(--burgundy); }
  .alldisc { display: flex; align-items: center; gap: 8px 10px; flex-wrap: wrap; padding: 10px 12px; border: 1px dashed rgba(101, 13, 38, 0.3); border-radius: 10px; background: #fbf7f2; }
  .alldisc label { font-weight: 600; color: var(--burgundy); font-size: 0.9rem; }
  .alldisc input { width: 100px; min-height: 38px; padding: 4px 8px; border-radius: 8px; }
  .dacts { display: inline-flex; align-items: center; gap: 12px; }
  .discbtn { border: 1px solid rgba(101, 13, 38, 0.35); background: #fff; color: var(--burgundy); font: inherit; font-size: 0.78rem; font-weight: 600; padding: 4px 10px; border-radius: 999px; cursor: pointer; }
  .discbtn.on, .discbtn:hover { background: #fbf3f5; }
  .discbtn.sm { margin-top: 4px; padding: 2px 8px; font-size: 0.72rem; }
  .discrow { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 4px 10px 8px 22px; background: #fbf7f2; font-size: 0.85rem; }
  .discrow label { font-weight: 600; color: var(--burgundy); }
  .discrow input { width: 90px; min-height: 36px; padding: 4px 8px; border-radius: 8px; }
  .discin { display: grid; grid-template-columns: minmax(64px, 1fr) auto; align-items: center; gap: 4px; margin-top: 4px; }
  .pctsign { font-weight: 700; color: var(--burgundy); }
  .discin input { min-width: 0; }
  .nocost { display: flex; align-items: center; gap: 5px; margin-top: 5px; font-size: 0.72rem; font-weight: 600; color: var(--muted, #756666); cursor: pointer; white-space: nowrap; }
  .nocost.on { color: #1f6b3a; }
  .nocost input { width: 14px; height: 14px; min-height: 0; padding: 0; accent-color: var(--burgundy); }
  .disc { display: block; margin-top: 3px; font-size: 0.74rem; font-weight: 600; color: #1f6b3a; }
  .linkbtn { background: none; border: 0; padding: 0; color: #a3122b; text-decoration: underline; cursor: pointer; font: inherit; font-size: 0.8rem; }
  .item input, .item select { min-height: 40px; padding: 6px 10px; font-size: 0.95rem; border-radius: 8px; }
  .item .hint { display: block; margin-top: 3px; font-size: 0.75rem; }
  .mini { display: none; }
  .amt { padding-top: 10px; text-align: right; font-variant-numeric: tabular-nums lining-nums; white-space: nowrap; }
  .del { width: 32px; height: 40px; border: 0; background: none; color: #a3122b; font-size: 1.3rem; cursor: pointer; border-radius: 8px; }
  .del:hover { background: #fbeaea; }
  .addrow { justify-self: stretch; border: 0; border-top: 1px dashed var(--charcoal-15, #ddd); background: none; color: var(--burgundy); font: inherit; font-weight: 600; padding: 10px; cursor: pointer; text-align: left; }
  .addrow:hover { background: var(--cream, #f8f1e9); }
  .foot { display: flex; justify-content: space-between; align-items: flex-end; gap: 14px; flex-wrap: wrap; border-top: 1px solid var(--charcoal-08); padding-top: 12px; }
  .sum { display: grid; grid-template-columns: auto auto; gap: 4px 18px; margin: 0; font-variant-numeric: tabular-nums lining-nums; }
  .sum dt { color: var(--muted, #756666); font-size: 0.9rem; }
  .sum dd { margin: 0; text-align: right; font-weight: 600; }
  .sum .big { font-size: 1.15rem; font-weight: 700; color: var(--burgundy); border-top: 1px solid var(--charcoal-08); padding-top: 4px; }
  @media (max-width: 700px) {
    .ihead { display: none; }
    .item { grid-template-columns: 70px 1fr 1fr 34px; gap: 6px 8px; padding: 10px; }
    .desc { grid-column: 1 / -1; }
    .srn { grid-column: 1 / -1; padding-top: 0; text-align: left; }
    .srn::before { content: 'Item '; font-weight: 600; }
    .mini { display: block; font-size: 0.66rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted, #756666); margin-bottom: 2px; }
    .desc .mini { display: none; }
    .amt { grid-column: 1 / -2; grid-row: 3; padding-top: 0; text-align: left; font-size: 0.9rem; }
    .x { grid-column: 4; grid-row: 2; padding-top: 16px; }
    .foot .btn { width: 100%; }
    .sum { width: 100%; }
  }
</style>
