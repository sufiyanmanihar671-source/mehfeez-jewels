<script lang="ts">
  import { enhance } from '$app/forms';
  import { tick } from 'svelte';
  import Seo from '$lib/components/Seo.svelte';
  import { formatDate, formatPrice } from '$lib/format';
  import { waLink } from '$lib/whatsapp';
  import { splitDescription } from '$lib/khataGroups';
  let { data, form } = $props();
  const p = $derived(data.party);
  let editing = $state(false);
  let paying = $state(false);
  // The list shows bills only (payments and returns are on the bills); the full statement is one tap away.
  let showAll = $state(false);
  const shown = $derived(showAll ? data.lines : data.lines.filter((l) => l.kind === 'bill'));
  async function printStatement() {
    showAll = true;
    await tick();
    window.print();
  }
  const pv = $derived((form?.pay ?? {}) as Record<string, string>);
  const pe = $derived((form?.payErrors ?? {}) as Record<string, string>);
  const ev = $derived((form?.edit ?? p) as Record<string, string | null>);
  const ee = $derived((form?.editErrors ?? {}) as Record<string, string>);
  $effect(() => {
    if (form?.payErrors) paying = true;
    if (form?.editErrors) editing = true;
  });
  const goodsByDesign = $derived.by(() => {
    const m = new Map<string, { key: string; design: string; unit: string; total: number; colours: Map<string, number> }>();
    for (const g of data.goods) {
      const sp = splitDescription(g.description);
      const key = `${sp.design ?? g.description}|${g.unit}`;
      const e = m.get(key) ?? { key, design: sp.design ?? g.description, unit: g.unit, total: 0, colours: new Map<string, number>() };
      e.total += Number(g.left);
      if (sp.colour) e.colours.set(sp.colour, (e.colours.get(sp.colour) ?? 0) + Number(g.left));
      m.set(key, e);
    }
    return [...m.values()].map((e) => ({ ...e, colours: [...e.colours.entries()] }));
  });
  const METHODS: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', cheque: 'Cheque', other: 'Other' };
  const digits = $derived((p.phone ?? '').replace(/\D/g, ''));
  const wa = $derived(digits.length === 10 ? `91${digits}` : digits);
  const reminder = $derived(
    `Dear ${p.name},\nThis is a gentle reminder from Mehfeez Jewels: a balance of ${formatPrice(data.balance)} is due on your account.\nKindly arrange the payment at the earliest. Thank you.`
  );
</script>

<Seo title={`${p.name} — Khata`} noindex />

<p class="back"><a href="/admin/khata">← All customers</a></p>

<div class="head">
  <div>
    <h1>{p.name}</h1>
    <p class="muted">{[p.city, p.phone, p.gstin ? `GSTIN ${p.gstin}` : ''].filter(Boolean).join(' · ') || 'No contact details'}</p>
  </div>
  <button class="btn btn--sm btn--outline" type="button" onclick={() => (editing = !editing)}>Edit details</button>
</div>

<div class="bal" class:clear={data.balance <= 0}>
  <span class="l">{data.balance < 0 ? 'Advance (paid extra)' : data.balance === 0 ? 'Account settled' : 'Balance due'}</span>
  <span class="v">{formatPrice(Math.abs(data.balance))}</span>
  <span class="s">{#if Number(p.opening_balance)}Old balance {formatPrice(Number(p.opening_balance))} · {/if}Bills {formatPrice(data.billed)} · Paid {formatPrice(data.paid)}{data.returned ? ` · Returned ${formatPrice(data.returned)}` : ''}</span>
</div>

<div class="acts">
  <button class="btn" type="button" onclick={() => (paying = !paying)}>₹ Receive payment</button>
  <a class="btn btn--outline" href={`/admin/khata/bill/new?party=${p.id}`}>+ New bill</a>
  {#if data.goods.length}<a class="btn btn--outline" href={`/admin/khata/return/new?party=${p.id}`}>↩ Goods return</a>{/if}
  {#if wa && data.balance > 0}
    <a class="btn btn--outline" href={waLink(wa, reminder)} target="_blank" rel="noopener">WhatsApp reminder</a>
  {/if}
  <button class="btn btn--outline" type="button" onclick={printStatement}>Print statement</button>
  {#if !Number(p.opening_balance)}<button class="btn btn--outline" type="button" onclick={() => (editing = true)}>+ Old balance</button>{/if}
</div>

{#if form?.message}<div class="alert alert--error">{form.message}</div>{/if}
{#if form?.paid}<div class="alert alert--success">Payment of {formatPrice(Number(form.paid))} saved.</div>{/if}
{#if form?.updated}<div class="alert alert--success">Details saved.</div>{/if}

{#if paying}
  <form class="card box" method="POST" action="?/pay" use:enhance={() => async ({ result, update }) => { await update(); if (result.type === 'success') paying = false; }}>
    <h2>Receive payment</h2>
    <div class="form-grid form-grid--2">
      <div class="field">
        <label for="amt">Amount ₹ *</label>
        <input id="amt" name="amount" type="number" inputmode="decimal" min="1" step="0.01" required value={pv.amount ?? ''} />
        {#if pe.amount}<span class="field-error">{pe.amount}</span>{/if}
      </div>
      <div class="field">
        <label for="pd">Date *</label>
        <input id="pd" name="pay_date" type="date" required value={pv.pay_date ?? data.today} />
      </div>
      <div class="field">
        <label for="pm">How</label>
        <select id="pm" name="method">
          {#each Object.entries(METHODS) as [k, label]}<option value={k} selected={(pv.method ?? 'cash') === k}>{label}</option>{/each}
        </select>
      </div>
      <div class="field">
        <label for="pr">UTR / cheque no. (optional)</label>
        <input id="pr" name="reference" value={pv.reference ?? ''} />
      </div>
    </div>
    <div class="field">
      <label for="pn">Note (optional)</label>
      <input id="pn" name="notes" value={pv.notes ?? ''} />
    </div>
    <div class="row">
      <button class="btn" type="submit">Save payment</button>
      <button class="btn btn--outline" type="button" onclick={() => (paying = false)}>Cancel</button>
    </div>
  </form>
{/if}

{#if editing}
  <form class="card box" method="POST" action="?/update" use:enhance={() => async ({ result, update }) => { await update({ reset: false }); if (result.type === 'success') editing = false; }}>
    <h2>Customer details</h2>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="e-name">Name / shop *</label><input id="e-name" name="name" required value={ev.name ?? ''} />{#if ee.name}<span class="field-error">{ee.name}</span>{/if}</div>
      <div class="field"><label for="e-phone">Mobile (WhatsApp)</label><input id="e-phone" name="phone" type="tel" value={ev.phone ?? ''} />{#if ee.phone}<span class="field-error">{ee.phone}</span>{/if}</div>
      <div class="field"><label for="e-city">City</label><input id="e-city" name="city" value={ev.city ?? ''} /></div>
      <div class="field"><label for="e-gst">GSTIN</label><input id="e-gst" name="gstin" value={ev.gstin ?? ''} />{#if ee.gstin}<span class="field-error">{ee.gstin}</span>{/if}</div>
    </div>
    <div class="field"><label for="e-addr">Address</label><input id="e-addr" name="address" value={ev.address ?? ''} /></div>
    <div class="field"><label for="e-notes">Note</label><input id="e-notes" name="notes" value={ev.notes ?? ''} /></div>
    <div class="old">
      <div class="field">
        <label for="e-open">Old balance ₹ (purana baaki)</label>
        <input id="e-open" name="opening_balance" type="number" inputmode="decimal" step="0.01" value={ev.opening_balance ?? ''} placeholder="0" />
        <span class="hint">Amount due from before the khata. Minus = advance.</span>
        {#if ee.opening_balance}<span class="field-error">{ee.opening_balance}</span>{/if}
      </div>

    </div>
    <div class="row">
      <button class="btn" type="submit">Save</button>
      <button class="btn btn--outline" type="button" onclick={() => (editing = false)}>Cancel</button>
    </div>
  </form>
{/if}

{#if goodsByDesign.length}
  <section class="card goods">
    <div class="g-head">
      <h2>Goods with customer</h2>
      <span class="muted small">{goodsByDesign.length} design{goodsByDesign.length === 1 ? '' : 's'} · not returned yet</span>
    </div>
    <ul>
      {#each goodsByDesign as g (g.key)}
        <li>
          <div class="g-row">
            <strong>{g.design}</strong>
            <span class="q">{Number(g.total.toFixed(3))} {g.unit}</span>
          </div>
          {#if g.colours.length}
            <div class="g-cols">{#each g.colours as [c, n] (c)}<span class="chip">{c} <b>{Number(n.toFixed(3))}</b></span>{/each}</div>
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}

<section class="card statement">
  <div class="st-head">
    <h2>{showAll ? 'Account statement' : 'Bills'}</h2>
    <span class="muted print-only">{p.name} · Mehfeez Jewels · {formatDate(new Date().toISOString())}</span>
  </div>
  {#if data.lines.length}
    <div class="lhead" aria-hidden="true"><span>Date</span><span>{showAll ? 'Entry' : 'Bill'}</span><span class="r">Amount</span><span class="r">{showAll ? 'Balance' : 'Due after bill'}</span><span></span></div>
    <ul class="lines">
      {#each shown as l (l.kind + l.id)}
        {@const href = l.kind === 'bill' ? `/admin/khata/bill/${l.id}` : l.kind === 'return' ? `/admin/khata/return/${l.id}` : ''}
        <li class:cx={l.cancelled} class:link={!!href}>
          <span class="d">{l.kind === 'opening' ? 'Old account' : formatDate(l.date)}</span>
          <span class="what">
            {#if href}
              <a class="stretch" {href}>{l.kind === 'return' ? 'Goods returned' : l.label}</a>
            {:else if l.kind === 'opening'}
              Old balance
            {:else}
              Payment · {METHODS[l.method ?? 'cash']}{#if l.reference}<span class="muted"> · {l.reference}</span>{/if}{#if l.notes}<span class="muted"> · {l.notes}</span>{/if}
            {/if}
            {#if l.cancelled}<span class="badge">cancelled</span>{/if}
            {#if l.kind === 'pay' && !l.cancelled}
              <form
                class="cxf no-print"
                method="POST"
                action="?/cancelPayment"
                use:enhance={({ cancel }) => {
                  if (!confirm(`Cancel this payment of ${formatPrice(l.minus)}? The amount goes back on the balance. It stays in the history as cancelled.`)) cancel();
                }}
              >
                <input type="hidden" name="id" value={l.id} />
                <button class="linkbtn" type="submit">Cancel</button>
              </form>
            {/if}
          </span>
          <span class="money" class:plus={l.plus} class:minus={l.minus}>{l.plus ? `+${formatPrice(l.plus)}` : `−${formatPrice(l.minus)}`}</span>
          <span class="run">{formatPrice(l.balance)}</span>
          {#if href}<span class="go no-print" aria-hidden="true">›</span>{/if}
        </li>
      {/each}
    </ul>
    {#if !shown.length}<p class="muted">No bills yet.</p>{/if}
    <button class="toggle no-print" type="button" onclick={() => (showAll = !showAll)}>
      {showAll ? 'Show bills only' : 'Show payments & returns too'}
    </button>
  {:else}
    <p class="muted">No bills or payments yet.</p>
  {/if}
</section>

<style>
  .back { margin: 0 0 6px; font-size: 0.9rem; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap; }
  .head h1 { margin: 0 0 2px; }
  .bal { margin: 14px 0; padding: 16px; border-radius: 14px; background: var(--burgundy); color: var(--white); display: grid; gap: 2px; }
  .bal.clear { background: #1d7a3e; }
  .bal .l { font-size: 0.8rem; opacity: 0.9; }
  .bal .v { font-size: 2rem; font-weight: 600; font-variant-numeric: tabular-nums lining-nums; }
  .bal .s { font-size: 0.82rem; opacity: 0.85; }
  .acts { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; margin-bottom: 14px; }
  @media (max-width: 959px) { .acts { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); } }
  .box { display: grid; gap: 12px; margin-bottom: 14px; }
  .box h2, .statement h2 { font-size: 1.3rem; margin: 0; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; }
  .st-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 8px; }
  .lines { list-style: none; margin: 0; padding: 0; }
  .lhead, .lines li { display: grid; grid-template-columns: 100px minmax(0, 1fr) 130px 130px 16px; gap: 2px 12px; align-items: center; }
  .lhead { padding: 6px 10px; font-size: 0.68rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted, #756666); border-bottom: 1px solid var(--charcoal-08); }
  .lhead .r { text-align: right; }
  .lines li { position: relative; padding: 11px 10px; border-bottom: 1px solid var(--charcoal-08); border-radius: 8px; }
  .lines li.link:hover { background: var(--cream, #f8f1e9); }
  .lines li.cx { opacity: 0.5; }
  .lines li.cx .money { text-decoration: line-through; }
  .d { font-size: 0.84rem; color: var(--muted, #756666); }
  .what { min-width: 0; font-size: 0.95rem; font-weight: 600; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .what .muted { font-weight: 400; }
  .stretch { color: var(--burgundy); text-decoration: none !important; }
  .stretch::after { content: ''; position: absolute; inset: 0; }
  .money { font-weight: 700; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums lining-nums; }
  .money.plus { color: var(--burgundy); }
  .money.minus { color: #1d7a3e; }
  .run { text-align: right; font-size: 0.88rem; color: var(--muted, #756666); white-space: nowrap; font-variant-numeric: tabular-nums lining-nums; }
  .go { color: var(--burgundy); font-size: 1.2rem; text-align: right; }
  .cxf { display: inline; position: relative; z-index: 1; }
  .linkbtn { background: none; border: 0; padding: 0; color: #a3122b; text-decoration: underline; cursor: pointer; font: inherit; font-size: 0.78rem; font-weight: 400; }
  .badge { margin-left: 6px; }
  .toggle { margin-top: 10px; background: none; border: 0; padding: 4px 0; color: var(--burgundy); text-decoration: underline; cursor: pointer; font: inherit; font-size: 0.88rem; }
  .print-only { display: none; }
  .old { padding: 12px; border-radius: 12px; background: var(--cream, #f8f1e9); }
  .goods { display: grid; gap: 8px; margin-bottom: 14px; }
  .g-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; flex-wrap: wrap; }
  .goods h2 { font-size: 1.3rem; margin: 0; }
  .goods ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .goods li { padding: 10px 12px; border: 1px solid var(--charcoal-08); border-radius: 10px; background: #fdfbf8; }
  .g-row { display: flex; justify-content: space-between; gap: 10px; align-items: baseline; font-size: 0.95rem; }
  .goods .q { font-weight: 700; white-space: nowrap; color: var(--burgundy); }
  .g-cols { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
  .chip { padding: 2px 9px; border: 1px solid var(--charcoal-15, #ddd); border-radius: 999px; font-size: 0.8rem; background: #fff; white-space: nowrap; }
  .chip b { color: var(--burgundy); }
  .small { font-size: 0.82rem; margin: 0; }
  @media (max-width: 700px) {
    .lhead { display: none; }
    .lines li { grid-template-columns: minmax(0, 1fr) auto 14px; gap: 2px 10px; padding: 10px 6px; }
    .d { grid-column: 1; grid-row: 2; font-size: 0.76rem; }
    .what { grid-column: 1; grid-row: 1; }
    .money { grid-column: 2; grid-row: 1; }
    .run { grid-column: 2; grid-row: 2; font-size: 0.76rem; }
    .go { grid-column: 3; grid-row: 1 / span 2; }
  }
  @media print {
    :global(.appbar), :global(.side), :global(.tabs), :global(.pub-head), :global(.bk), :global(.toast), :global(.topbar), .acts, .back, .no-print, .head button, .box, .goods { display: none !important; }
    :global(.admin) { display: block !important; min-height: 0 !important; background: #fff !important; }
    :global(.content) { padding: 0 !important; font-size: 10.5pt; }
    .lines li { break-inside: avoid; padding: 5px 0; }
    .print-only { display: inline; }
    .bal { color: #000; background: none !important; border: 1px solid #000; }
    .statement { box-shadow: none; border: 0; padding: 0; }
  }
</style>
