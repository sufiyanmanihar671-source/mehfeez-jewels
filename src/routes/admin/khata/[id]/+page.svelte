<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/Seo.svelte';
  import { formatDate, formatPrice } from '$lib/format';
  import { waLink } from '$lib/whatsapp';
  let { data, form } = $props();
  const p = $derived(data.party);
  let editing = $state(false);
  let paying = $state(false);
  const pv = $derived((form?.pay ?? {}) as Record<string, string>);
  const pe = $derived((form?.payErrors ?? {}) as Record<string, string>);
  const ev = $derived((form?.edit ?? p) as Record<string, string | null>);
  const ee = $derived((form?.editErrors ?? {}) as Record<string, string>);
  $effect(() => {
    if (form?.payErrors) paying = true;
    if (form?.editErrors) editing = true;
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
  <button class="btn btn--outline" type="button" onclick={() => window.print()}>Print statement</button>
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

{#if data.goods.length}
  <section class="card goods">
    <h2>Goods with customer</h2>
    <p class="muted small">Given on bills and not returned yet.</p>
    <ul>
      {#each data.goods as g (g.id)}
        <li>
          <span><strong>{g.description}</strong> · <a class="billno" href={`/admin/khata/bill/${g.bill_id}`}>Bill No. {g.bill_no}</a></span>
          <span class="q">{Number(g.left)} {g.unit}{g.back ? ` (of ${Number(g.given)})` : ''}</span>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<section class="card statement">
  <div class="st-head">
    <h2>Account statement</h2>
    <span class="muted print-only">{p.name} · Mehfeez Jewels · {formatDate(new Date().toISOString())}</span>
  </div>
  {#if data.lines.length}
    <ul class="lines">
      {#each data.lines as l (l.kind + l.id)}
        <li class:cx={l.cancelled}>
          <span class="d">{l.kind === 'opening' ? 'Old account' : formatDate(l.date)}</span>
          <span class="what">
            {#if l.kind === 'bill'}
              <a href={`/admin/khata/bill/${l.id}`}><strong>{l.label}</strong></a>
              <a class="open no-print" href={`/admin/khata/bill/${l.id}`}>Open bill ›</a>
            {:else if l.kind === 'return'}
              <a href={`/admin/khata/return/${l.id}`}><strong>{l.label}</strong></a>
              <a class="open no-print" href={`/admin/khata/return/${l.id}`}>Open return ›</a>
            {:else if l.kind === 'opening'}
              <strong>{l.label}</strong>
            {:else}
              <strong>Payment · {METHODS[l.method ?? 'cash']}</strong>
              {#if l.reference}<span class="muted"> · {l.reference}</span>{/if}
              {#if l.notes}<span class="muted"> · {l.notes}</span>{/if}
            {/if}
            {#if l.cancelled}<span class="badge">cancelled</span>{/if}
          </span>
          <span class="money" class:plus={l.plus} class:minus={l.minus}>{l.plus ? `+ ${formatPrice(l.plus)}` : `− ${formatPrice(l.minus)}`}</span>
          <span class="run">Balance {formatPrice(l.balance)}</span>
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
              <button class="linkbtn" type="submit">Cancel payment</button>
            </form>
          {/if}
        </li>
      {/each}
    </ul>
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
  .lines li { display: grid; grid-template-columns: 92px minmax(0, 1fr) auto; gap: 2px 10px; padding: 10px 0; border-bottom: 1px solid var(--charcoal-08); align-items: baseline; }
  .lines li.cx { opacity: 0.5; }
  .lines li.cx .money { text-decoration: line-through; }
  .d { font-size: 0.82rem; color: var(--muted, #756666); }
  .what { min-width: 0; font-size: 0.92rem; }
  .money { font-weight: 700; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums lining-nums; }
  .money.plus { color: var(--burgundy); }
  .money.minus { color: #1d7a3e; }
  .run { grid-column: 3; text-align: right; font-size: 0.78rem; color: var(--muted, #756666); white-space: nowrap; }
  .cxf { grid-column: 2; }
  .linkbtn { background: none; border: 0; padding: 0; color: #a3122b; text-decoration: underline; cursor: pointer; font: inherit; font-size: 0.8rem; }
  .badge { margin-left: 6px; }
  .print-only { display: none; }
  .old { padding: 12px; border-radius: 12px; background: var(--cream, #f8f1e9); }
  .goods { display: grid; gap: 6px; margin-bottom: 14px; }
  .goods h2 { font-size: 1.3rem; margin: 0; }
  .goods ul { list-style: none; margin: 0; padding: 0; }
  .goods li { display: flex; justify-content: space-between; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--charcoal-08); font-size: 0.92rem; }
  .billno { color: var(--burgundy); font-size: 0.88rem; text-decoration: underline; }
  .open { display: inline-block; margin-left: 8px; padding: 3px 10px; border: 1px solid var(--burgundy); border-radius: 999px; font-size: 0.78rem; font-weight: 600; color: var(--burgundy); text-decoration: none !important; white-space: nowrap; }
  .open:hover { background: var(--burgundy); color: var(--white); }
  .goods .q { font-weight: 700; white-space: nowrap; color: var(--burgundy); }
  .small { font-size: 0.82rem; margin: 0; }
  @media (max-width: 600px) {
    .lines li { grid-template-columns: minmax(0, 1fr) auto; }
    .d { grid-column: 1 / -1; }
    .run { grid-column: 2; }
    .cxf { grid-column: 1; }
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
