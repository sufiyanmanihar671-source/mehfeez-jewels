<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/Seo.svelte';
  import { formatDate, formatPrice } from '$lib/format';
  import { amountInWords, inr } from '$lib/gst';
  import { discountPctText, groupLines, hasDiscount, listRateText, splitDescription } from '$lib/khataGroups';
  import { waLink } from '$lib/whatsapp';
  import { downloadBlob, safeFileName, sheetToPdf, shareFile } from '$lib/pdfShare';
  let { data, form } = $props();
  const b = $derived(data.bill);
  const p = $derived(data.party);
  const cancelled = $derived(b.status !== 'issued');
  const digits = $derived((p?.phone ?? '').replace(/\D/g, ''));
  const wa = $derived(digits.length === 10 ? `91${digits}` : digits);
  const rs = (n: number) => formatPrice(n);
  // The bill shows each design once with its total quantity (colours are not listed).
  const groups = $derived(groupLines(data.items));
  const anyDisc = $derived(groups.some(hasDiscount));
  const listOf = (l: { rate: number | string; list_rate?: number | string | null }) => (l.list_rate === null || l.list_rate === undefined ? Number(l.rate) : Number(l.list_rate));
  // Bill before the discount, the discount given, and total pieces.
  const gross = $derived(data.items.reduce((a, l) => a + Number(l.qty) * listOf(l), 0));
  const discTotal = $derived(Math.round((gross - data.items.reduce((a, l) => a + Number(l.amount), 0)) * 100) / 100);
  const pcs = $derived(data.items.filter((l) => (l.unit ?? 'pcs') !== 'kg').reduce((a, l) => a + Number(l.qty), 0));
  const kgs = $derived(data.items.filter((l) => l.unit === 'kg').reduce((a, l) => a + Number(l.qty), 0));
  // "10030 · Necklace Set" → number + name
  const parts = (d: string) => {
    const i = d.indexOf(' · ');
    return i > 0 ? { no: d.slice(0, i), name: d.slice(i + 3) } : { no: '', name: d };
  };
  // Previous balance + this bill − goods returned from this bill. On the LATEST bill, payments
  // received after it (and returns from older bills after it) come off too = today's balance.
  const paidAfterTotal = $derived(data.paidAfter.reduce((a, e) => a + e.amount, 0));
  const otherReturnsTotal = $derived(data.otherReturnsAfter.reduce((a, e) => a + e.amount, 0));
  const dueHere = $derived(data.totalDue - data.returnedTotal - paidAfterTotal - otherReturnsTotal);
  const method = (label: string) => label.replace(/^Payment · /, '');
  const today = new Date().toISOString().slice(0, 10);
  const qtyText = (i: { qty: number | string; unit?: string | null }) => (i.unit === 'kg' ? `${Number(i.qty)} kg` : `${Number(i.qty)}`);
  const message = $derived(
    [
      `Dear ${p?.name ?? 'Customer'},`,
      `Mehfeez Jewels — Bill No. ${b.bill_no}, dated ${formatDate(b.bill_date)}`,
      '',
      ...groupLines(data.items).map((g, gi) => {
        const name = g.design ?? g.lines[0].description;
        const disc = discountPctText(g);
        return `${gi + 1}. ${name} — ${qtyText({ qty: g.qty, unit: g.unit })} × ${listRateText(g, (n) => rs(n))}${disc ? ` (less ${disc})` : ''} = ${rs(g.amount)}`;
      }),
      `Bill total: ${rs(Number(b.total))}`,
      '',
      `Previous balance: ${rs(data.previous)}`,
      ...(data.returns.length || data.paidAfter.length || data.otherReturnsAfter.length ? [`This bill: +${rs(Number(b.total))}`] : []),
      ...data.returns.map((rt) => `Less: Goods returned ${formatDate(rt.date)} (${rt.lines.map((l) => `${qtyText(l)}${l.unit === 'kg' ? '' : ' pcs'} ${splitDescription(l.description).design ?? l.description}`).join(', ')}): −${rs(rt.amount)}`),
      ...data.paidAfter.map((l) => `Less: Payment received ${formatDate(l.date)} (${method(l.label)}): −${rs(l.amount)}`),
      ...data.otherReturnsAfter.map((l) => `Less: Goods returned ${formatDate(l.date)} (earlier bill): −${rs(l.amount)}`),
      `${data.paidAfter.length || data.otherReturnsAfter.length ? `Balance due as on ${formatDate(today)}` : 'Total balance due'}: ${rs(dueHere)}`,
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
      const file = new File([await sheetToPdf(sheetEl, `Bill No. ${b.bill_no} · ${p?.name ?? ''}`)], fileName, { type: 'application/pdf' });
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
      downloadBlob(await sheetToPdf(sheetEl, `Bill No. ${b.bill_no} · ${p?.name ?? ''}`), fileName);
    } catch (err) {
      console.error(err);
      shareNote = 'The PDF could not be made. Please use “Print / Save PDF”.';
    }
    sharing = false;
  }
</script>

<Seo title={`Bill ${b.bill_no} — ${p?.name ?? 'Account'}`} noindex />

<p class="backrow no-print"><a class="backbtn" href={`/admin/khata/${b.party_id}`}><span class="arr">←</span> {p?.name ?? 'Account'}</a></p>

{#if form?.message}<div class="alert alert--error no-print">{form.message}</div>{/if}
{#if form?.cancelled}<div class="alert alert--success no-print">Bill cancelled. Its amount is off the account and catalogue stock is back.</div>{/if}

<div class="acts no-print">
  <button class="btn" type="button" disabled={sharing} onclick={sharePdf}>{sharing ? 'Preparing PDF…' : 'Share on WhatsApp'}</button>
  <button class="btn btn--outline" type="button" disabled={sharing} onclick={downloadPdf}>Download PDF</button>
  <button class="btn btn--outline" type="button" onclick={() => window.print()}>Print (A4)</button>
  {#if wa && !cancelled}<a class="btn btn--outline" href={waLink(wa, message)} target="_blank" rel="noopener">WhatsApp text</a>{/if}
  <a class="btn btn--outline" href={`/admin/khata/bill/new?party=${b.party_id}`}>+ Another bill</a>
</div>
{#if shareNote}<div class="alert alert--success no-print">{shareNote} {#if pendingFile}<button class="btn btn--sm" type="button" onclick={shareAgain}>Share PDF now</button>{/if}</div>{/if}

<article class="sheet" class:is-cancelled={cancelled} bind:this={sheetEl}>
  <header class="top">
    <div class="brand">
      <img src={data.shop.logo || '/brand/mehfeez-jewels-burgundy.png'} alt="Mehfeez Jewels" height="52" />
      {#if data.shop.address}<p>{data.shop.address}</p>{/if}
      {#if data.shop.phone}<p>Phone: {data.shop.phone}</p>{/if}
    </div>
    <div class="doc">
      <h2 class="kind">Bill</h2>
      <table class="meta">
        <tbody>
          <tr><th>Bill No.</th><td>{b.bill_no}</td></tr>
          <tr><th>Date</th><td>{formatDate(b.bill_date)}</td></tr>
        </tbody>
      </table>
    </div>
  </header>
  {#if cancelled}<p class="cx">CANCELLED</p>{/if}

  <section class="to">
    <span class="cap">Bill to</span>
    <strong class="who">{p?.name}</strong>
    {#if p?.address || p?.city}<span>{[p?.address, p?.city].filter(Boolean).join(', ')}</span>{/if}
    {#if p?.phone}<span>Phone: {p.phone}</span>{/if}
    {#if p?.gstin}<span>GSTIN: {p.gstin}</span>{/if}
  </section>

  <table class="items">
    <thead><tr><th class="sr">Sr. No.</th><th>Design</th><th class="n">Qty</th><th class="n">Rate (₹)</th>{#if anyDisc}<th class="n">Disc %</th>{/if}<th class="n">Amount (₹)</th></tr></thead>
    <tbody>
      {#each groups as g, gi (gi)}
        {@const i = g.lines[0]}
        {@const nm = parts(g.design ?? i.description)}
        <tr>
          <td class="sr">{gi + 1}</td>
          <td>{#if nm.no}<span class="sku">{nm.no}</span>{/if}<span class="dn">{nm.name}</span></td>
          <td class="n">{qtyText({ qty: g.qty, unit: g.unit })}</td>
          <td class="n">{listRateText(g, inr)}</td>
          {#if anyDisc}<td class="n">{discountPctText(g) || '–'}</td>{/if}
          <td class="n amt">{inr(g.amount)}</td>
        </tr>
      {/each}
    </tbody>
    <tfoot>
      <tr class="tq"><td></td><td>Total quantity</td><td class="n">{[pcs ? `${pcs} pcs` : '', kgs ? `${Math.round(kgs * 1000) / 1000} kg` : ''].filter(Boolean).join(' + ')}</td><td colspan={anyDisc ? 3 : 2}></td></tr>
      {#if discTotal > 0}
        <tr class="ro"><td colspan={anyDisc ? 5 : 4} class="n">Total before discount</td><td class="n">{inr(gross)}</td></tr>
        <tr class="dsc"><td colspan={anyDisc ? 5 : 4} class="n">Less: Discount</td><td class="n">− {inr(discTotal)}</td></tr>
      {/if}
      <tr class="grand"><td colspan={anyDisc ? 5 : 4} class="n">Bill total</td><td class="n">₹ {inr(Number(b.total))}</td></tr>
    </tfoot>
  </table>

  <div class="bottom">
    <div class="left">
      <p class="words"><span class="cap">Balance due in words</span>{amountInWords(Math.max(0, dueHere))}</p>
      {#if b.notes}<p class="note"><span class="cap">Note</span>{b.notes}</p>{/if}
    </div>
    <section class="totals" aria-label="Account">
      <table class="acc">
        <tbody>
          <!-- every bill: one line — what was still due before this bill (payments already taken off) -->
          <tr class="prev"><th>Previous balance</th><td>₹ {inr(data.previous)}</td></tr>
          <!-- "This bill" only when money comes off below (returns / payments), so the sum is easy to follow -->
          {#if data.returns.length || data.paidAfter.length || data.otherReturnsAfter.length}
            <tr class="plus"><th>Add: This bill</th><td>+ ₹ {inr(cancelled ? 0 : Number(b.total))}</td></tr>
          {/if}
          {#each data.returns as rt (rt.id)}
            <tr class="less">
              <th>
                Less: Goods returned<small>{formatDate(rt.date)}</small>
                <span class="back">
                  {#each rt.lines as l (l.line_no)}
                    {@const sp = splitDescription(l.description)}
                    <span><b>{qtyText(l)}{l.unit === 'kg' ? '' : ' pcs'}</b> {sp.design ?? l.description}</span>
                  {/each}
                </span>
              </th>
              <td>− ₹ {inr(rt.amount)}</td>
            </tr>
          {/each}
          {#if data.paidAfter.length || data.otherReturnsAfter.length}
            <tr class="sub"><th colspan="2">Received after this bill</th></tr>
            {#each data.paidAfter as l (l.id)}
              <tr class="less"><th>Less: Payment received<small>{formatDate(l.date)} · {method(l.label)}</small></th><td>− ₹ {inr(l.amount)}</td></tr>
            {/each}
            {#each data.otherReturnsAfter as l (l.id)}
              <tr class="less"><th>Less: Goods returned (earlier bill)<small>{formatDate(l.date)}</small></th><td>− ₹ {inr(l.amount)}</td></tr>
            {/each}
          {/if}
        </tbody>
      </table>
      <div class="due">
        <span>{data.paidAfter.length || data.otherReturnsAfter.length ? `Balance due as on ${formatDate(today)}` : 'Total balance due'}</span>
        <strong>₹ {inr(dueHere)}</strong>
      </div>
    </section>
  </div>

  <footer>
    <p class="thanks">Thank you for your business!</p>
    <p class="fine">This is not a GST invoice.{#if data.shop.phone}{" "}For any query, call {data.shop.phone}.{/if}</p>
  </footer>
</article>

{#if !cancelled}
  <form
    class="cxform no-print"
    method="POST"
    action="?/cancel"
    use:enhance={({ cancel }) => {
      if (!confirm(`Cancel bill ${b.bill_no}? Its amount comes off the account and catalogue stock goes back. The bill stays in the history as cancelled.`)) cancel();
    }}
  >
    <button class="linkbtn" type="submit">Cancel this bill</button>
  </form>
{/if}

<style>
  .backrow { margin: 0 0 14px; }
  .acts { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; margin-bottom: 14px; }
  @media (max-width: 959px) { .acts { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); } }
  .sheet { position: relative; max-width: 820px; background: #fff; border: 1px solid rgba(48, 35, 35, 0.1); border-radius: 14px; padding: 32px 34px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; color: #302323; font-family: 'Inter', 'Segoe UI', system-ui, sans-serif; font-size: 0.92rem; line-height: 1.45; box-shadow: 0 6px 24px rgba(48, 35, 35, 0.06); }
  .top { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 20px; padding-bottom: 18px; border-bottom: 2px solid var(--burgundy); }
  .brand { display: grid; gap: 1px; max-width: 400px; font-size: 0.84rem; color: #5c4a4a; }
  .brand p { margin: 0; }
  .brand img { height: 52px; width: auto; margin-bottom: 8px; }
  .doc { display: grid; justify-items: end; gap: 10px; }
  .kind { margin: 0; font-family: var(--font-display); font-size: 2.3rem; font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase; color: var(--burgundy); line-height: 1; }
  .meta { border-collapse: collapse; font-size: 0.9rem; }
  .meta th, .meta td { padding: 5px 12px; border: 1px solid rgba(101, 13, 38, 0.25); }
  .meta th { font-weight: 500; font-size: 0.85rem; color: #5c4a4a; text-align: left; background: #fbf6f1; }
  .meta td { font-weight: 700; text-align: right; min-width: 110px; }
  .cx { margin: 0; text-align: center; color: #a3122b; font-weight: 700; letter-spacing: 0.3em; border: 2px solid #a3122b; padding: 4px; }
  .is-cancelled .items { opacity: 0.6; }
  .cap { display: block; font-size: 0.68rem; font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase; color: #8a7676; margin-bottom: 3px; }
  .to { display: grid; gap: 1px; padding: 2px 0 2px 14px; border-left: 3px solid var(--burgundy); font-size: 0.9rem; color: #5c4a4a; }
  .to .who { font-size: 1.15rem; font-weight: 600; color: #302323; }
  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums lining-nums; }
  .items { font-size: 0.92rem; }
  .items th { padding: 9px 10px; font-size: 0.72rem; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; text-align: left; color: var(--burgundy); background: #fbf3f5; border-top: 2px solid var(--burgundy); border-bottom: 1px solid rgba(101, 13, 38, 0.3); }
  .items td { padding: 10px; vertical-align: top; border-bottom: 1px solid rgba(48, 35, 35, 0.1); }
  .items .sr { width: 56px; text-align: center !important; font-weight: 700; color: #302323; }
  .dn { font-weight: 600; color: #302323; }
  .sku { display: inline-block; margin-right: 8px; padding: 1px 8px; border-radius: 6px; background: #fbf3f5; border: 1px solid rgba(101, 13, 38, 0.2); color: var(--burgundy); font-weight: 700; font-size: 0.85em; }
  .items tbody tr:nth-child(even) td { background: #fdfaf7; }
  .tq td { font-size: 0.85rem; font-weight: 600; color: #5c4a4a; border-top: 1px solid rgba(48, 35, 35, 0.15); }
  .dsc td { color: #1d6b38; font-weight: 600; }
  .amt { font-weight: 600; }
  .n { text-align: right !important; white-space: nowrap; }
  tfoot td { padding: 8px 10px; border: 0; }
  .ro td { color: #5c4a4a; }
  .grand td { font-weight: 700; font-size: 1.1rem; color: #fff; background: var(--burgundy); }
  .bottom { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 400px); gap: 24px; align-items: start; }
  .left { display: grid; gap: 14px; }
  .words { margin: 0; font-size: 0.9rem; font-weight: 500; }
  .note { margin: 0; font-size: 0.9rem; }
  .totals { display: grid; gap: 0; border: 1px solid rgba(101, 13, 38, 0.25); border-radius: 10px; overflow: hidden; }
  .acc { font-size: 0.9rem; table-layout: auto; }
  .acc th, .acc td, .meta th, .meta td { text-transform: none; letter-spacing: normal; }
  .acc th { background: none; font-size: inherit; font-weight: 500; color: #302323; white-space: normal; width: 100%; }
  .acc td { background: none; }
  .acc th, .acc td { padding: 7px 14px; vertical-align: top; border-bottom: 1px solid rgba(48, 35, 35, 0.08); }
  .acc th { text-align: left; font-weight: 500; color: #302323; }
  .acc th small { display: block; font-size: 0.76rem; font-weight: 400; color: #8a7676; }
  .acc td { text-align: right; font-weight: 600; white-space: nowrap; }
  .acc .less td { color: #1d6b38; }
  .acc .plus td { color: var(--burgundy); }
  .acc .prev th, .acc .prev td { font-weight: 600; }
  .acc .sub th { padding-top: 10px; font-size: 0.68rem; font-weight: 600; letter-spacing: 0.1em; text-transform: uppercase; color: #8a7676; background: #fbf6f1; }
  .back { display: grid; gap: 1px; margin-top: 3px; font-size: 0.78rem; color: #5c4a4a; }
  .back b { color: var(--burgundy); }
  .due { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 12px 14px; background: var(--burgundy); color: #fff; font-weight: 600; }
  .due strong { font-size: 1.3rem; font-variant-numeric: tabular-nums lining-nums; white-space: nowrap; }
  footer { display: grid; gap: 2px; justify-items: center; text-align: center; padding-top: 14px; border-top: 1px solid rgba(48, 35, 35, 0.12); }
  footer p { margin: 0; }
  .thanks { font-family: var(--font-display); font-size: 1.2rem; font-weight: 600; color: var(--burgundy); }
  .fine { font-size: 0.76rem; color: #8a7676; }
  .cxform { margin-top: 14px; }
  .linkbtn { background: none; border: 0; padding: 0; color: #a3122b; text-decoration: underline; cursor: pointer; font: inherit; }
  @media (max-width: 700px) {
    .bottom { grid-template-columns: 1fr; }
    .left { order: 2; }
  }
  @media (max-width: 600px) {
    .sheet { padding: 16px 14px; gap: 14px; font-size: 0.88rem; }
    .top { grid-template-columns: 1fr; gap: 12px; }
    .doc { justify-items: start; grid-template-columns: auto auto; align-items: center; gap: 14px; }
    .kind { font-size: 1.6rem; }
    .meta th, .meta td { padding: 3px 8px; }
    .meta td { min-width: 0; }
    .items { font-size: 0.82rem; }
    .items th, .items td { padding: 7px 3px; }
    .items th { font-size: 0.62rem; letter-spacing: 0.04em; }
    .items .sr { width: 30px; }
    .items td:nth-child(2) { min-width: 84px; }
    .items td.n { font-size: 0.74rem; }
    .items th { white-space: normal; }
    .acc th, .acc td { padding: 6px 10px; }
    .due strong { font-size: 1.1rem; }
  }

  /* Compact layout for the PDF copy (pdfShare adds .pdf) — about 20–25 items fit on one A4 page. */
  .sheet:global(.pdf) { padding: 14px 18px; gap: 9px; font-size: 9.5pt; line-height: 1.3; }
  .sheet:global(.pdf) .top { padding-bottom: 8px; gap: 12px; }
  .sheet:global(.pdf) .brand { font-size: 8pt; }
  .sheet:global(.pdf) .brand img { height: 36px; margin-bottom: 3px; }
  .sheet:global(.pdf) .kind { font-size: 19pt; }
  .sheet:global(.pdf) .doc { gap: 6px; }
  .sheet:global(.pdf) .meta { font-size: 9pt; }
  .sheet:global(.pdf) .meta th, .sheet:global(.pdf) .meta td { padding: 3px 9px; }
  .sheet:global(.pdf) .to { font-size: 8.5pt; padding-left: 10px; }
  .sheet:global(.pdf) .to .who { font-size: 11pt; }
  .sheet:global(.pdf) .items { font-size: 9pt; }
  .sheet:global(.pdf) .items th { font-size: 7pt; padding: 5px 7px; }
  .sheet:global(.pdf) .items td { padding: 4px 7px; }
  .sheet:global(.pdf) .sku { padding: 0 6px; font-size: 8pt; }
  .sheet:global(.pdf) tfoot td { padding: 4px 7px; }
  .sheet:global(.pdf) .tq td { font-size: 8.5pt; }
  .sheet:global(.pdf) .grand td { font-size: 10.5pt; padding: 6px 7px; }
  .sheet:global(.pdf) .bottom { gap: 14px; }
  .sheet:global(.pdf) .left { gap: 8px; }
  .sheet:global(.pdf) .words, .sheet:global(.pdf) .note { font-size: 8.5pt; }
  .sheet:global(.pdf) .acc { font-size: 9pt; }
  .sheet:global(.pdf) .acc th, .sheet:global(.pdf) .acc td { padding: 4px 10px; }
  .sheet:global(.pdf) .due { padding: 7px 10px; }
  .sheet:global(.pdf) .due strong { font-size: 12pt; }
  .sheet:global(.pdf) footer { padding-top: 6px; }
  .sheet:global(.pdf) .thanks { font-size: 11pt; }
  .sheet:global(.pdf) .fine { font-size: 7.5pt; }
  @media print {
    :global(.appbar), :global(.side), :global(.tabs), :global(.pub-head), :global(.bk), :global(.toast), :global(.topbar), .no-print { display: none !important; }
    :global(.admin) { display: block !important; min-height: 0 !important; background: #fff !important; }
    :global(.content) { padding: 0 !important; }
    .sheet { border: 0; border-radius: 0; max-width: none; box-shadow: none; }
    .sheet { padding: 0; gap: 9px; font-size: 9.5pt; line-height: 1.3; }
    .top { padding-bottom: 8px; gap: 12px; }
    .brand { font-size: 8pt; }
    .brand img { height: 36px; margin-bottom: 3px; }
    .kind { font-size: 19pt; }
    .doc { gap: 6px; }
    .meta { font-size: 9pt; }
    .meta th, .meta td { padding: 3px 9px; }
    .to { font-size: 8.5pt; padding-left: 10px; }
    .to .who { font-size: 11pt; }
    .items { font-size: 9pt; }
    .items th { font-size: 7pt; padding: 5px 7px; }
    .items td { padding: 4px 7px; }
    .sku { padding: 0 6px; font-size: 8pt; }
    tfoot td { padding: 4px 7px; }
    .tq td { font-size: 8.5pt; }
    .grand td { font-size: 10.5pt; padding: 6px 7px; }
    .bottom { gap: 14px; }
    .left { gap: 8px; }
    .words, .note { font-size: 8.5pt; }
    .acc { font-size: 9pt; }
    .acc th, .acc td { padding: 4px 10px; }
    .due { padding: 7px 10px; }
    .due strong { font-size: 12pt; }
    footer { padding-top: 6px; }
    .thanks { font-size: 11pt; }
    .fine { font-size: 7.5pt; }
    .bottom { grid-template-columns: minmax(0, 1fr) 85mm; }
    .left { order: 0; }
    thead { display: table-header-group; }
    tr, .bottom, .to, footer, .top { break-inside: avoid; }
    .items th, .meta th, .due, .grand td, .sku, .acc .sub th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
