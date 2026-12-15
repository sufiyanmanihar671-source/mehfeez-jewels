<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/Seo.svelte';
  import { formatDate, formatPrice } from '$lib/format';
  import { amountInWords, inr } from '$lib/gst';
  import { colourList, groupLines, groupRate, splitDescription } from '$lib/khataGroups';
  import { waLink } from '$lib/whatsapp';
  import { downloadBlob, safeFileName, sheetToPdf, shareFile } from '$lib/pdfShare';
  let { data, form } = $props();
  const b = $derived(data.bill);
  const p = $derived(data.party);
  const cancelled = $derived(b.status !== 'issued');
  const digits = $derived((p?.phone ?? '').replace(/\D/g, ''));
  const wa = $derived(digits.length === 10 ? `91${digits}` : digits);
  const rs = (n: number) => formatPrice(n);
  const groups = $derived(groupLines(data.items));
  // This bill's own total due: previous balance + this bill − goods returned from this bill.
  const dueHere = $derived(data.totalDue - data.returnedTotal);
  const qtyText = (i: { qty: number | string; unit?: string | null }) => (i.unit === 'kg' ? `${Number(i.qty)} kg` : `${Number(i.qty)}`);
  const message = $derived(
    [
      `Dear ${p?.name ?? 'Customer'},`,
      `Mehfeez Jewels — Bill No. ${b.bill_no}, dated ${formatDate(b.bill_date)}`,
      '',
      ...groupLines(data.items).map((g) => {
        const rate = groupRate(g);
        const name = g.design ? `${g.design} (${g.lines.length > 1 ? colourList(g) : g.lines[0].colour})` : g.lines[0].description;
        return `• ${name} — ${qtyText({ qty: g.qty, unit: g.unit })}${rate === null ? '' : ` × ${rs(rate)}`} = ${rs(g.amount)}`;
      }),
      `Bill total: ${rs(Number(b.total))}`,
      '',
      `Previous balance: ${rs(data.base)}`,
      ...data.since.map((l) => `Less: ${l.kind === 'pay' ? 'Payment received' : 'Goods returned'} ${formatDate(l.date)}${l.kind === 'pay' ? ` (${l.label.replace(/^Payment · /, '')})` : ''}: −${rs(l.amount)}`),
      `This bill: +${rs(Number(b.total))}`,
      ...data.returns.map((rt) => `Less: Goods returned ${formatDate(rt.date)} (${rt.lines.map((l) => `${qtyText(l)}${l.unit === 'kg' ? '' : ' pcs'} ${splitDescription(l.description).colour ?? l.description}`).join(', ')}): −${rs(rt.amount)}`),
      `Total balance due: ${rs(dueHere)}`,
      `(${amountInWords(Math.max(0, dueHere))})`,
      '',
      'Thank you.'
    ].join('\n')
  );

  // ---- Share the bill as a PDF (Share window → WhatsApp → customer) ----
  let sheetEl = $state<HTMLElement>();
  let sharing = $state(false);
  let shareNote = $state('');
  let pendingFile = $state<File | null>(null);
  const fileName = $derived(`Bill-${b.bill_no}-${safeFileName(p?.name ?? 'customer')}.pdf`);
  const shareText = $derived(`Mehfeez Jewels — Bill No. ${b.bill_no} for ${p?.name ?? ''}`);
  async function sharePdf() {
    if (!sheetEl || sharing) return;
    sharing = true;
    shareNote = '';
    pendingFile = null;
    try {
      const file = new File([await sheetToPdf(sheetEl)], fileName, { type: 'application/pdf' });
      const res = await shareFile(file, shareText);
      if (res === 'tap-again') {
        pendingFile = file;
        shareNote = 'PDF ready — tap “Share PDF now”, then pick WhatsApp.';
      } else if (res === 'unsupported') {
        downloadBlob(file, fileName);
        shareNote = `PDF downloaded (${fileName}). WhatsApp is opening — tap 📎 → Document and pick this file.`;
        window.open(wa ? waLink(wa, shareText) : `https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener');
      }
    } catch (err) {
      console.error(err);
      shareNote = 'The PDF could not be made. Please use “Print / Save PDF”.';
    }
    sharing = false;
  }
  async function shareAgain() {
    if (!pendingFile) return;
    const res = await shareFile(pendingFile, shareText);
    if (res !== 'tap-again') {
      pendingFile = null;
      shareNote = '';
    }
  }
  async function downloadPdf() {
    if (!sheetEl || sharing) return;
    sharing = true;
    try {
      downloadBlob(await sheetToPdf(sheetEl), fileName);
    } catch (err) {
      console.error(err);
      shareNote = 'The PDF could not be made. Please use “Print / Save PDF”.';
    }
    sharing = false;
  }
</script>

<Seo title={`Bill ${b.bill_no} — ${p?.name ?? 'Khata'}`} noindex />

<p class="back no-print"><a href={`/admin/khata/${b.party_id}`}>← {p?.name ?? 'Khata'}</a></p>

{#if form?.message}<div class="alert alert--error no-print">{form.message}</div>{/if}
{#if form?.cancelled}<div class="alert alert--success no-print">Bill cancelled. Its amount is off the khata and catalogue stock is back.</div>{/if}

<div class="acts no-print">
  <button class="btn" type="button" disabled={sharing} onclick={sharePdf}>{sharing ? 'Preparing PDF…' : 'Share on WhatsApp'}</button>
  <button class="btn btn--outline" type="button" disabled={sharing} onclick={downloadPdf}>Download PDF</button>
  <button class="btn btn--outline" type="button" onclick={() => window.print()}>Print (A4)</button>
  {#if wa && !cancelled}<a class="btn btn--outline" href={waLink(wa, message)} target="_blank" rel="noopener">WhatsApp text</a>{/if}
  <a class="btn btn--outline" href={`/admin/khata/bill/new?party=${b.party_id}`}>+ Another bill</a>
</div>
{#if shareNote}<div class="alert alert--success no-print">{shareNote} {#if pendingFile}<button class="btn btn--sm" type="button" onclick={shareAgain}>Share PDF now</button>{/if}</div>{/if}

<article class="sheet" class:is-cancelled={cancelled} bind:this={sheetEl}>
  <header>
    <div class="brand">
      <img src={data.shop.logo || '/brand/mehfeez-jewels-burgundy.png'} alt="Mehfeez Jewels" height="54" />
      {#if data.shop.address}<span>{data.shop.address}</span>{/if}
      {#if data.shop.phone}<span>Phone: {data.shop.phone}</span>{/if}
    </div>
    <div class="doc">
      <span class="kind">Bill</span>
      <dl>
        <dt>Bill No.</dt><dd>{b.bill_no}</dd>
        <dt>Date</dt><dd>{formatDate(b.bill_date)}</dd>
      </dl>
    </div>
  </header>
  {#if cancelled}<p class="cx">CANCELLED</p>{/if}

  <div class="to">
    <span class="cap">Bill to</span>
    <strong>{p?.name}</strong>
    {#if p?.address || p?.city}<span>{[p?.address, p?.city].filter(Boolean).join(', ')}</span>{/if}
    {#if p?.phone}<span>Phone: {p.phone}</span>{/if}
    {#if p?.gstin}<span>GSTIN: {p.gstin}</span>{/if}
  </div>

  <table class="items">
    <thead><tr><th>Sr.</th><th>Item description</th><th class="n">Qty</th><th class="n">Rate (₹)</th><th class="n">Amount (₹)</th></tr></thead>
    <tbody>
      {#each groups as g, gi (gi)}
        {@const i = g.lines[0]}
        {@const rate = groupRate(g)}
        <tr>
          <td>{gi + 1}</td>
          <td>
            {#if g.design}<strong>{g.design}</strong><span class="cols">{#each g.lines as l (l.line_no)}<span class="chip">{l.colour} <b>× {Number(l.qty)}</b></span>{/each}</span>{:else}{i.description}{/if}
          </td>
          <td class="n">{qtyText({ qty: g.qty, unit: g.unit })}</td>
          <td class="n">{rate === null ? '—' : inr(rate)}</td>
          <td class="n">{inr(g.amount)}</td>
        </tr>
      {/each}
    </tbody>
    <tfoot>
      {#if Number(b.round_off)}<tr><td colspan="4" class="n">Round off</td><td class="n">{inr(Number(b.round_off))}</td></tr>{/if}
      <tr class="grand"><td colspan="4" class="n">Bill total</td><td class="n">₹{inr(Number(b.total))}</td></tr>
    </tfoot>
  </table>

  <!-- The customer's account: earlier bills and payments, then this bill, then payments since -->
  <!-- Simple total: previous due carried forward + this bill -->
  <section class="totals">
    <dl>
      <dt>Previous balance</dt><dd>₹{inr(data.base)}</dd>
      {#each data.since as l (l.kind + l.id)}
        <dt class="less">Less: {l.kind === 'pay' ? 'Payment received' : 'Goods returned'} · {formatDate(l.date)}{l.kind === 'pay' ? ` (${l.label.replace(/^Payment · /, '')})` : ''}</dt>
        <dd class="less">− ₹{inr(l.amount)}</dd>
      {/each}
      <dt>This bill</dt><dd>+ ₹{inr(cancelled ? 0 : Number(b.total))}</dd>
      {#each data.returns as rt (rt.id)}
        <dt class="less">
          Less: Goods returned · {formatDate(rt.date)}
          <span class="back">
            {#each rt.lines as l (l.line_no)}
              {@const sp = splitDescription(l.description)}
              <span><b>{qtyText(l)}{l.unit === 'kg' ? '' : ' pcs'}</b> — {sp.colour ? `${sp.colour} (${sp.design})` : l.description}</span>
            {/each}
          </span>
        </dt>
        <dd class="less">− ₹{inr(rt.amount)}</dd>
      {/each}
    </dl>
    <div class="due">
      <span>Total balance due</span>
      <strong>₹{inr(dueHere)}</strong>
    </div>
    <p class="words"><span class="cap">In words</span>{amountInWords(Math.max(0, dueHere))}</p>
  </section>

  {#if b.notes}<p class="note"><span class="cap">Note</span>{b.notes}</p>{/if}
  <footer>
    <div>
      <p class="thanks">Thank you for your business!</p>
      <p class="muted small">This is not a GST invoice.</p>
    </div>
    <div class="sign">
      <span>For Mehfeez Jewels</span>
      <span class="line-sign">Authorised signatory</span>
    </div>
  </footer>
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
  .acts { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; margin-bottom: 14px; }
  @media (max-width: 959px) { .acts { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); } }
  .sheet { position: relative; max-width: 800px; background: var(--white); border: 1px solid var(--charcoal-08); border-radius: 14px; padding: 26px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; color: #302323; }
  header { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 16px; border-bottom: 2px solid var(--burgundy); padding-bottom: 14px; }
  .brand { display: grid; gap: 2px; max-width: 380px; font-size: 0.82rem; color: var(--muted, #756666); }
  .brand img { height: 54px; width: auto; margin-bottom: 6px; }
  .doc { text-align: right; }
  .kind { display: block; font-family: var(--font-display); font-size: 2rem; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--burgundy); line-height: 1; margin-bottom: 8px; }
  .doc dl { display: grid; grid-template-columns: auto auto; gap: 2px 12px; margin: 0; font-size: 0.9rem; justify-content: end; }
  .doc dt { color: var(--muted, #756666); }
  .doc dd { margin: 0; font-weight: 700; text-align: right; }
  .cx { margin: 0; text-align: center; color: #a3122b; font-weight: 700; letter-spacing: 0.3em; border: 2px solid #a3122b; padding: 4px; }
  .is-cancelled table { opacity: 0.6; }
  .cap { display: block; font-size: 0.7rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--muted, #756666); margin-bottom: 2px; }
  .to { display: grid; gap: 1px; font-size: 0.92rem; padding: 12px 14px; background: var(--cream, #f8f1e9); border-radius: 10px; }
  .to strong { font-size: 1.05rem; }
  table { width: 100%; border-collapse: collapse; font-size: 0.9rem; font-variant-numeric: tabular-nums lining-nums; }
  th, td { padding: 8px; text-align: left; }
  th { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--white); background: var(--burgundy); }
  .items tbody td { vertical-align: top; }
  .items tbody tr:nth-child(even) { background: #fbf7f2; }
  .cols { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
  .chip { display: inline-block; padding: 1px 8px; border: 1px solid var(--charcoal-15, #ddd); border-radius: 999px; font-size: 0.76rem; color: #302323; background: #fff; white-space: nowrap; }
  .chip b { color: var(--burgundy); }
  .items tbody td { border-bottom: 1px solid var(--charcoal-08); }
  .n { text-align: right; white-space: nowrap; }
  tfoot td { padding: 6px 8px; }
  .grand td { font-weight: 700; font-size: 1.1rem; color: var(--burgundy); border-top: 2px solid var(--burgundy); }
  .words { margin: -6px 0 0; font-size: 0.88rem; font-style: italic; }
  .words .cap { font-style: normal; }
  .totals { display: grid; gap: 8px; margin-left: auto; width: min(100%, 460px); }
  .totals dl { display: grid; grid-template-columns: 1fr auto; gap: 4px 18px; margin: 0; font-size: 0.95rem; font-variant-numeric: tabular-nums lining-nums; }
  .totals dt { color: var(--muted, #756666); }
  .totals dd { margin: 0; text-align: right; font-weight: 600; }
  .totals .less { color: #1d7a3e; }
  .back { display: grid; gap: 1px; margin-top: 3px; font-size: 0.8rem; color: #302323; }
  .back b { color: var(--burgundy); }
  .note { margin: 0; font-size: 0.9rem; }
  .due { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 12px 14px; border-radius: 10px; background: var(--burgundy); color: var(--white); font-weight: 600; }
  .due strong { font-size: 1.3rem; font-variant-numeric: tabular-nums lining-nums; }
  footer { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; border-top: 1px solid var(--charcoal-08); padding-top: 14px; }
  footer p { margin: 0; }
  .thanks { font-family: var(--font-display); font-size: 1.15rem; color: var(--burgundy); }
  .sign { display: grid; gap: 34px; text-align: right; font-size: 0.85rem; font-weight: 600; }
  .line-sign { border-top: 1px solid #302323; padding-top: 4px; font-weight: 400; color: var(--muted, #756666); min-width: 170px; }
  .small { font-size: 0.78rem; margin: 0; }
  .cxform { margin-top: 14px; }
  .linkbtn { background: none; border: 0; padding: 0; color: #a3122b; text-decoration: underline; cursor: pointer; font: inherit; }
  @media (max-width: 600px) {
    .sheet { padding: 14px; gap: 12px; }
    header { grid-template-columns: 1fr; }
    .doc { text-align: left; display: flex; align-items: baseline; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    .doc .kind { margin: 0; }
    .doc dl { justify-content: start; }
    .doc dd { text-align: left; }
    .kind { font-size: 1.5rem; }
    .items th, .items td { padding: 6px 3px; }
    .items th:first-child, .items td:first-child { width: 18px; }
    th { font-size: 0.6rem; letter-spacing: 0.04em; }
    .doc dl { gap: 2px 8px; }
    table { font-size: 0.8rem; }
    .due strong { font-size: 1.1rem; }
  }
  @media print {
    :global(.appbar), :global(.side), :global(.tabs), :global(.pub-head), :global(.bk), :global(.toast), :global(.topbar), .no-print { display: none !important; }
    :global(.admin) { display: block !important; min-height: 0 !important; background: #fff !important; }
    :global(.content) { padding: 0 !important; }
    .sheet { border: 0; border-radius: 0; padding: 0; max-width: none; gap: 10px; font-size: 10.5pt; box-shadow: none; }
    header img { height: 44px; }
    .kind { font-size: 1.5rem; }
    table { font-size: 9.5pt; }
    th, td { padding: 5px 6px; }
    thead { display: table-header-group; }
    tr, .due, .to, footer { break-inside: avoid; }
    .due strong { font-size: 1.1rem; }
    th, .due, .to, .items tbody tr:nth-child(even) { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
