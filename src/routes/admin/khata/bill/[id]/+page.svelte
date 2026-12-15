<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/Seo.svelte';
  import { formatDate, formatPrice } from '$lib/format';
  import { waLink } from '$lib/whatsapp';
  let { data, form } = $props();
  const b = $derived(data.bill);
  const p = $derived(data.party);
  const cancelled = $derived(b.status !== 'issued');
  const digits = $derived((p?.phone ?? '').replace(/\D/g, ''));
  const wa = $derived(digits.length === 10 ? `91${digits}` : digits);
  const rs = (n: number) => formatPrice(n);
  const message = $derived(
    [
      `Dear ${p?.name ?? 'Customer'},`,
      `Mehfeez Jewels — Bill No. ${b.bill_no}, dated ${formatDate(b.bill_date)}`,
      '',
      ...data.items.map((i) => `• ${i.description} — ${i.qty} × ${rs(Number(i.rate))} = ${rs(Number(i.amount))}`),
      `This bill: ${rs(Number(b.total))}`,
      ...(data.previousLines.length
        ? ['', 'Previous account:', ...data.previousLines.map((l) => `${formatDate(l.date)}  ${l.label}  ${l.kind === 'pay' ? '−' : '+'}${rs(l.amount)}`), `Previous balance: ${rs(data.previous)}`]
        : []),
      '',
      `Total balance due: ${rs(data.totalDue)}`,
      ...(data.after.length ? ['', 'Payments received after this bill:', ...data.after.map((l) => `${formatDate(l.date)}  ${l.label}  −${rs(l.amount)}`), `Balance due now: ${rs(data.afterBalance)}`] : []),
      '',
      'Thank you.'
    ].join('\n')
  );
</script>

<Seo title={`Bill ${b.bill_no} — ${p?.name ?? 'Khata'}`} noindex />

<p class="back no-print"><a href={`/admin/khata/${b.party_id}`}>← {p?.name ?? 'Khata'}</a></p>

{#if form?.message}<div class="alert alert--error no-print">{form.message}</div>{/if}
{#if form?.cancelled}<div class="alert alert--success no-print">Bill cancelled. Its amount is off the khata and catalogue stock is back.</div>{/if}

<div class="acts no-print">
  <button class="btn" type="button" onclick={() => window.print()}>Print / Save PDF</button>
  {#if wa && !cancelled}<a class="btn btn--outline" href={waLink(wa, message)} target="_blank" rel="noopener">Send on WhatsApp</a>{/if}
  <a class="btn btn--outline" href={`/admin/khata/bill/new?party=${b.party_id}`}>+ Another bill</a>
</div>

<article class="sheet" class:is-cancelled={cancelled}>
  <header>
    <img src={data.shop.logo || '/brand/mehfeez-jewels-burgundy.png'} alt="Mehfeez Jewels" height="54" />
    <div class="shop">
      {#if data.shop.address}<span>{data.shop.address}</span>{/if}
      {#if data.shop.phone}<span>Phone: {data.shop.phone}</span>{/if}
    </div>
  </header>
  <div class="title">
    <h1>Bill No. {b.bill_no}</h1>
    <span>Date: {formatDate(b.bill_date)}</span>
  </div>
  {#if cancelled}<p class="cx">CANCELLED</p>{/if}
  <div class="to">
    <span class="muted">Bill to</span>
    <strong>{p?.name}</strong>
    {#if p?.address || p?.city}<span>{[p?.address, p?.city].filter(Boolean).join(', ')}</span>{/if}
    {#if p?.phone}<span>{p.phone}</span>{/if}
  </div>
  <table class="items">
    <thead><tr><th>#</th><th>Item</th><th class="n">Qty</th><th class="n">Rate</th><th class="n">Amount</th></tr></thead>
    <tbody>
      {#each data.items as i (i.line_no)}
        <tr><td>{i.line_no}</td><td>{i.description}</td><td class="n">{i.qty}</td><td class="n">{formatPrice(Number(i.rate))}</td><td class="n">{formatPrice(Number(i.amount))}</td></tr>
      {/each}
    </tbody>
    <tfoot>
      {#if Number(b.round_off)}<tr><td colspan="4" class="n">Round off</td><td class="n">{formatPrice(Number(b.round_off))}</td></tr>{/if}
      <tr class="grand"><td colspan="4" class="n">This bill</td><td class="n">{formatPrice(Number(b.total))}</td></tr>
    </tfoot>
  </table>

  <!-- The customer's account: earlier bills and payments, then this bill, then payments since -->
  <section class="hisaab">
    <h2>Account summary</h2>
    <table class="ledger">
      <tbody>
        {#if data.previousLines.length}
          <tr class="sub"><td colspan="3">Previous account</td></tr>
          {#if data.earlier.count}
            <tr><td></td><td>Earlier balance ({data.earlier.count} older entries)</td><td class="n">{formatPrice(data.earlier.balance)}</td></tr>
          {/if}
          {#each data.previousLines as l (l.kind + l.id)}
            <tr class:pay={l.kind === 'pay'}>
              <td class="dt">{formatDate(l.date)}</td>
              <td>{l.label}</td>
              <td class="n">{l.kind === 'pay' ? '− ' : '+ '}{formatPrice(l.amount)}</td>
            </tr>
          {/each}
          <tr class="line"><td></td><td><strong>Previous balance</strong></td><td class="n"><strong>{formatPrice(data.previous)}</strong></td></tr>
        {:else}
          <tr><td></td><td>Previous balance</td><td class="n">{formatPrice(0)}</td></tr>
        {/if}
        <tr><td class="dt">{formatDate(b.bill_date)}</td><td>This bill (Bill No. {b.bill_no}){#if cancelled} — cancelled{/if}</td><td class="n">+ {formatPrice(cancelled ? 0 : Number(b.total))}</td></tr>
        <tr class="big"><td></td><td>Total balance due</td><td class="n">{formatPrice(data.totalDue)}</td></tr>
        {#if data.after.length}
          <tr class="sub"><td colspan="3">Payments received after this bill</td></tr>
          {#each data.after as l (l.id)}
            <tr class="pay"><td class="dt">{formatDate(l.date)}</td><td>{l.label}</td><td class="n">− {formatPrice(l.amount)}</td></tr>
          {/each}
          <tr class="big"><td></td><td>{data.hasNextBill ? 'Balance before the next bill' : 'Balance due now'}</td><td class="n">{formatPrice(data.afterBalance)}</td></tr>
        {/if}
      </tbody>
    </table>
    {#if data.hasNextBill}<p class="muted small">A later bill exists for this customer. Balance due today: <strong>{formatPrice(data.balanceNow)}</strong>.</p>{/if}
  </section>
  {#if b.notes}<p class="note">Note: {b.notes}</p>{/if}
  <p class="muted small">This is not a GST invoice.</p>
</article>

{#if !cancelled}
  <form
    class="cxform no-print"
    method="POST"
    action="?/cancel"
    use:enhance={({ cancel }) => {
      if (!confirm(`Cancel bill ${b.bill_no}? Its amount comes off the khata and catalogue stock goes back. The bill stays in the history as cancelled.`)) cancel();
    }}
  >
    <button class="linkbtn" type="submit">Cancel this bill</button>
  </form>
{/if}

<style>
  .back { margin: 0 0 6px; font-size: 0.9rem; }
  .acts { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; margin-bottom: 14px; }
  .sheet { position: relative; max-width: 760px; background: var(--white); border: 1px solid var(--charcoal-08); border-radius: 14px; padding: 22px; display: grid; gap: 14px; }
  header { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; border-bottom: 2px solid var(--burgundy); padding-bottom: 12px; }
  header img { height: 54px; width: auto; }
  .shop { display: grid; text-align: right; font-size: 0.85rem; color: var(--muted, #756666); }
  .title { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
  .title h1 { margin: 0; font-size: 1.6rem; }
  .cx { margin: 0; color: #a3122b; font-weight: 700; letter-spacing: 0.2em; }
  .is-cancelled table { opacity: 0.6; }
  .to { display: grid; gap: 1px; font-size: 0.92rem; }
  .to .muted { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.1em; }
  table { width: 100%; border-collapse: collapse; font-size: 0.9rem; font-variant-numeric: tabular-nums lining-nums; }
  th, td { padding: 8px 6px; border-bottom: 1px solid var(--charcoal-08); text-align: left; }
  th { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted, #756666); }
  .n { text-align: right; white-space: nowrap; }
  tfoot td { border: 0; padding: 4px 6px; }
  .grand td { font-weight: 700; font-size: 1.05rem; color: var(--burgundy); border-top: 2px solid var(--burgundy); padding-top: 8px; }
  .note { margin: 0; font-size: 0.9rem; }
  .hisaab h2 { font-size: 1.15rem; margin: 0 0 6px; }
  .ledger td { border-bottom: 1px dashed var(--charcoal-08); padding: 6px; }
  .ledger .dt { width: 96px; color: var(--muted, #756666); font-size: 0.84rem; white-space: nowrap; }
  .ledger .sub td { padding-top: 12px; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted, #756666); border-bottom: 0; }
  .ledger .pay .n { color: #1d7a3e; }
  .ledger .line td { border-bottom: 1px solid var(--charcoal-15, #ddd); }
  .ledger .big td { font-weight: 700; font-size: 1.05rem; color: var(--burgundy); border-top: 2px solid var(--burgundy); border-bottom: 0; padding-top: 8px; }
  .small { font-size: 0.78rem; margin: 0; }
  .cxform { margin-top: 14px; }
  .linkbtn { background: none; border: 0; padding: 0; color: #a3122b; text-decoration: underline; cursor: pointer; font: inherit; }
  @media (max-width: 600px) {
    .sheet { padding: 14px; }
    .items th, .items td { padding: 6px 3px; }
    .ledger .dt { width: 70px; font-size: 0.76rem; }
    table { font-size: 0.82rem; }
  }
  @media print {
    :global(.appbar), :global(.side), :global(.tabs), :global(.pub-head), :global(.bk), .no-print { display: none !important; }
    .sheet { border: 0; padding: 0; max-width: none; }
  }
</style>
