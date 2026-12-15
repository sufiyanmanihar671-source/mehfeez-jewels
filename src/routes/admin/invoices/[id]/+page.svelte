<script lang="ts">
  import { enhance } from '$app/forms';
  import { onMount } from 'svelte';
  import Seo from '$lib/components/Seo.svelte';
  import { amountInWords, inr, stateName } from '$lib/gst';
  import { waDigits, waLink } from '$lib/whatsapp';
  import { chooseFolder, folderSupported, readyFolder, savedFolder, writeFile } from '$lib/saveFolder';
  let { data, form } = $props();

  const i = $derived(data.invoice);
  const bill = $derived(data.bill);
  const intra = $derived(i.supply_type === 'intra');
  const date = $derived(new Date(i.invoice_date + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }));
  const fileName = $derived(`Invoice-${i.invoice_no}-${i.buyer_name}`.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) + '.pdf');
  const totalQty = $derived(data.items.reduce((a, it) => a + Number(it.qty), 0));
  const hasBank = $derived(!!(bill && (bill.bank_account_no || bill.bank_name || bill.upi_id || bill.upi_qr_url)));
  const summary = $derived(
    Object.values(
      data.items.reduce<Record<string, { rate: number; taxable: number; cgst: number; sgst: number; igst: number }>>((acc, it) => {
        const k = String(it.gst_rate);
        acc[k] ??= { rate: Number(it.gst_rate), taxable: 0, cgst: 0, sgst: 0, igst: 0 };
        acc[k].taxable += Number(it.amount);
        acc[k].cgst += Number(it.cgst);
        acc[k].sgst += Number(it.sgst);
        acc[k].igst += Number(it.igst);
        return acc;
      }, {})
    )
  );

  // ---- fit the A4 sheet to the screen (phones) ----
  const SHEET_W = 794;
  let boxW = $state(SHEET_W);
  let sheetH = $state(1123);
  const scale = $derived(Math.min(1, boxW / SHEET_W));

  // ---- UPI QR made from the UPI ID (no QR photo needed) ----
  let qr = $state('');
  onMount(async () => {
    if (bill?.upi_qr_url || !bill?.upi_id) return;
    const QRCode = (await import('qrcode')).default;
    qr = await QRCode.toDataURL(`upi://pay?pa=${bill.upi_id}&pn=${encodeURIComponent('Mehfeez Jewels')}&cu=INR`, { margin: 2, width: 720, errorCorrectionLevel: 'M' });
  });
  const qrSrc = $derived(bill?.upi_qr_url || qr);

  // ---- PDF ----
  let sheetEl: HTMLElement;
  let busy = $state<'' | 'download' | 'send'>('');
  let note = $state('');
  let waHref = $state('');

  /** Draws an SVG <img> onto a canvas (the browser renders SVG correctly) and swaps in the PNG. */
  async function svgToPng(im: HTMLImageElement) {
    const src = new Image();
    src.src = im.src;
    await src.decode().catch(() => undefined);
    // Use the size it is shown at on the bill (an SVG has no fixed pixel size), drawn 6x sharper.
    const box = im.getBoundingClientRect();
    const w = box.width || 58;
    const h = box.height || 16;
    const c = document.createElement('canvas');
    c.width = Math.round(w * 6);
    c.height = Math.round(h * 6);
    im.style.width = `${w}px`;
    im.style.height = `${h}px`;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(src, 0, 0, c.width, c.height);
    const png = c.toDataURL('image/png');
    await new Promise((r) => {
      im.onload = im.onerror = () => r(0);
      im.src = png;
    });
  }

  async function makePdf(): Promise<Blob> {
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')]);
    // Draw an un-scaled copy of the sheet, so the PDF looks the same on a phone and a computer.
    const holder = document.createElement('div');
    holder.style.cssText = `position:fixed;left:-10000px;top:0;width:${SHEET_W}px;background:#fff`;
    const clone = sheetEl.cloneNode(true) as HTMLElement;
    clone.style.margin = '0';
    holder.appendChild(clone);
    document.body.appendChild(holder);
    try {
      await Promise.all([...clone.querySelectorAll('img')].map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = () => r(0); }))));
      // The PDF tool draws SVG pictures (the UPI logo) as a grey shape: turn them into PNG first.
      await Promise.all([...clone.querySelectorAll<HTMLImageElement>('img[src$=".svg"]')].map((im) => svgToPng(im)));
      const canvas = await html2canvas(clone, { scale: 3, backgroundColor: '#ffffff', useCORS: true, width: SHEET_W, windowWidth: SHEET_W });
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
      const w = 210;
      const h = (canvas.height * w) / canvas.width;
      const img = canvas.toDataURL('image/jpeg', 0.95);
      for (let y = 0, page = 0; y < h - 0.5; y += 297, page++) {
        if (page) pdf.addPage();
        pdf.addImage(img, 'JPEG', 0, -y, w, h);
      }
      return pdf.output('blob');
    } finally {
      holder.remove();
    }
  }

  // ---- where PDFs go: a folder chosen once (e.g. D:\invoice) on a computer, else Downloads ----
  let folder = $state('');
  let canFolder = $state(false);
  onMount(async () => {
    canFolder = folderSupported();
    folder = (await savedFolder())?.name ?? '';
  });
  async function changeFolder() {
    const d = await chooseFolder();
    if (d) folder = d.name;
  }
  type Dir = Awaited<ReturnType<typeof readyFolder>>;
  /** Saves into the chosen folder, or downloads. Returns where it went (for the message). */
  async function store(blob: Blob, dir: Dir): Promise<string> {
    if (dir) {
      try {
        await writeFile(dir, fileName, blob);
        folder = dir.name;
        return `saved in your “${dir.name}” folder`;
      } catch (err) {
        console.error(err);
      }
    }
    save(blob);
    return 'downloaded';
  }

  function save(blob: Blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  async function download() {
    busy = 'download';
    note = '';
    try {
      const dir = await readyFolder();
      const where = await store(await makePdf(), dir);
      note = `PDF ${where}: ${fileName}`;
    } catch (err) {
      console.error(err);
      note = 'The PDF could not be made. Please try “Print / Save as PDF”.';
    }
    busy = '';
  }

  // Customer's WhatsApp number (10-digit Indian numbers get +91).
  const custPhone = $derived.by(() => {
    let d = waDigits(i.buyer_phone ?? '');
    if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    if (d.length === 10) d = '91' + d;
    return d.length >= 11 && d.length <= 15 ? d : '';
  });

  /**
   * "Share on WhatsApp": the PDF is saved (chosen folder, e.g. D:\invoice), then the Windows / phone
   * Share window opens with the PDF already attached -> pick WhatsApp -> pick the customer.
   * Browsers without Share: WhatsApp opens and the PDF is attached there (📎 → Document).
   */
  let pending = $state<File | null>(null);
  const shareText = $derived(`Invoice ${i.invoice_no} for ₹${inr(Number(i.total))} from Mehfeez Jewels`);

  async function shareFile(file: File): Promise<boolean> {
    try {
      await navigator.share({ files: [file], text: shareText });
      pending = null;
      return true;
    } catch (err) {
      const name = (err as Error).name;
      if (name === 'AbortError') {
        pending = null; // closed the Share window
        return true;
      }
      if (name === 'NotAllowedError') {
        pending = file; // the click "expired" while the PDF was being made: one more tap
        note = 'PDF ready. Tap “Share PDF now” to choose WhatsApp.';
        return true;
      }
      return false;
    }
  }

  async function send() {
    busy = 'send';
    note = '';
    waHref = '';
    pending = null;
    try {
      const dir = await readyFolder(); // first, while the click still counts (folder prompt)
      const blob = await makePdf();
      const where = await store(blob, dir);
      const file = new File([blob], fileName, { type: 'application/pdf' });
      if (navigator.canShare?.({ files: [file] })) {
        note = `PDF ${where} (${fileName}). In the Share window pick WhatsApp, then the customer.`;
        if (await shareFile(file)) {
          busy = '';
          return;
        }
      }
      // No Share window in this browser: open WhatsApp and attach the saved PDF there.
      waHref = custPhone ? waLink(custPhone, shareText) : `https://wa.me/?text=${encodeURIComponent(shareText)}`;
      location.href = `whatsapp://send?${custPhone ? `phone=${custPhone}&` : ''}text=${encodeURIComponent(shareText)}`;
      note = `PDF ${where} (${fileName}). In WhatsApp tap 📎 → Document and pick this file.`;
    } catch (err) {
      console.error(err);
      note = 'The PDF could not be made. Please try “Print / Save as PDF”.';
    }
    busy = '';
  }

  let confirming = $state(false);
</script>

<Seo title={`${i.invoice_no} — Invoice`} noindex />

<div class="bar no-print">
  <a class="backbtn" href="/admin/invoices"><span class="arr">←</span> All invoices</a>
  <div class="btns">
    <button class="btn" type="button" disabled={!!busy} onclick={send}>{busy === 'send' ? 'Preparing…' : 'Share on WhatsApp'}</button>
    <button class="btn btn--outline" type="button" disabled={!!busy} onclick={download}>{busy === 'download' ? 'Preparing…' : 'Download PDF'}</button>
    <button class="btn btn--outline" type="button" onclick={() => window.print()}>Print</button>
    {#if i.status === 'issued'}
      {#if !confirming}
        <button class="btn btn--outline" type="button" onclick={() => (confirming = true)}>Cancel invoice</button>
      {:else}
        <form method="POST" action="?/cancel" use:enhance={() => async ({ update }) => { await update(); confirming = false; }}>
          <button class="btn btn--danger" type="submit">Yes, cancel this invoice</button>
          <button class="btn btn--outline" type="button" onclick={() => (confirming = false)}>No</button>
        </form>
      {/if}
    {/if}
  </div>
</div>
{#if canFolder}
  <p class="tip no-print">PDFs are saved in: <strong>{folder || 'not chosen yet (you will be asked once)'}</strong> · <button type="button" class="link" onclick={changeFolder}>{folder ? 'Change folder' : 'Choose folder'}</button></p>
{/if}
{#if form?.message}<div class="alert alert--error no-print">{form.message}</div>{/if}
{#if note}
  <div class="alert alert--success no-print">{note} {#if pending}<button class="btn btn--sm" type="button" onclick={() => pending && shareFile(pending)}>Share PDF now</button>{/if} {#if waHref}<a class="wa" href={waHref} target="_blank" rel="noopener noreferrer">WhatsApp did not open? Tap here</a>{/if}</div>
{/if}
{#if !bill?.bank_account_no && !bill?.upi_id}
  <p class="tip no-print">Bank details and signature are not added yet: <a href="/admin/invoices/settings">add them in Bill details</a>.</p>
{/if}

<div class="fit" bind:clientWidth={boxW} style:height={`${sheetH * scale}px`}>
  <div class="scaler" style:transform={`scale(${scale})`}>
    <article class="sheet" bind:this={sheetEl} bind:clientHeight={sheetH} class:is-cancelled={i.status === 'cancelled'}>
      {#if i.status === 'cancelled'}<div class="stamp">CANCELLED</div>{/if}
      <p class="title">Tax Invoice</p>

      <div class="box">
        <div class="co">
          <img src={data.logo} alt="Mehfeez Jewels" crossorigin="anonymous" />
          <div class="co-text">
            <h1>{i.seller_name}</h1>
            <p>{i.seller_address}</p>
            {#if i.seller_phone}<p>Phone no.: {i.seller_phone}</p>{/if}
            <p>GSTIN: {i.seller_gstin}, State: {i.seller_state_code}-{stateName(i.seller_state_code)}</p>
          </div>
        </div>

        <div class="two">
          <div class="cell">
            <div class="bar-h">Bill To</div>
            <div class="pad">
              <p class="nm">{i.buyer_name}</p>
              {#if i.buyer_address}<p>{i.buyer_address}</p>{/if}
              {#if i.buyer_phone}<p>Contact No.: {i.buyer_phone}</p>{/if}
              {#if i.buyer_gstin}<p>GSTIN Number: {i.buyer_gstin}</p>{/if}
              <p>State: {i.buyer_state_code}-{i.buyer_state}</p>
            </div>
          </div>
          <div class="cell">
            <div class="bar-h r">Invoice Details</div>
            <div class="pad r">
              <p>Invoice No.: {i.invoice_no}</p>
              <p>Date: {date}</p>
              <p>Place of Supply: {i.buyer_state_code}-{i.buyer_state}</p>
            </div>
          </div>
        </div>

        <table class="lines">
          <thead>
            <tr>
              <th class="c w-n">#</th><th>Item Name</th><th class="w-hsn">HSN</th><th class="r w-q">Quantity</th><th class="w-u">Unit</th><th class="r w-p">Price/ Unit</th><th class="r w-a">Taxable Amount</th>
              {#if intra}<th class="r w-t">CGST</th><th class="r w-t">SGST</th>{:else}<th class="r w-t">IGST</th>{/if}
              <th class="r w-a">Amount</th>
            </tr>
          </thead>
          <tbody>
            {#each data.items as it, n (it.id)}
              {@const half = Number(it.gst_rate) / 2}
              <tr>
                <td class="c">{n + 1}</td>
                <td>{it.description}</td>
                <td>{it.hsn ?? ''}</td>
                <td class="r">{Number(it.qty)}</td>
                <td>{it.unit}</td>
                <td class="r">₹{inr(Number(it.rate))}</td>
                <td class="r">₹{inr(Number(it.amount))}</td>
                {#if intra}
                  <td class="r">₹{inr(Number(it.cgst))}<small>({half}%)</small></td>
                  <td class="r">₹{inr(Number(it.sgst))}<small>({half}%)</small></td>
                {:else}
                  <td class="r">₹{inr(Number(it.igst))}<small>({Number(it.gst_rate)}%)</small></td>
                {/if}
                <td class="r">₹{inr(Number(it.amount) + Number(it.cgst) + Number(it.sgst) + Number(it.igst))}</td>
              </tr>
            {/each}
            <tr class="tot">
              <td></td><td>Total</td><td></td><td class="r">{totalQty}</td><td></td><td></td>
              <td class="r">₹{inr(Number(i.subtotal))}</td>
              {#if intra}<td class="r">₹{inr(Number(i.cgst))}</td><td class="r">₹{inr(Number(i.sgst))}</td>{:else}<td class="r">₹{inr(Number(i.igst))}</td>{/if}
              <td class="r">₹{inr(Number(i.subtotal) + Number(i.cgst) + Number(i.sgst) + Number(i.igst))}</td>
            </tr>
          </tbody>
        </table>

        <div class="two tax">
          <div class="cell">
            <table class="mini">
              <thead><tr><th>Tax type</th><th class="r">Taxable amount</th><th class="r">Rate</th><th class="r">Tax amount</th></tr></thead>
              <tbody>
                {#each summary as s}
                  {#if intra}
                    <tr><td>CGST</td><td class="r">₹{inr(s.taxable)}</td><td class="r">{s.rate / 2}%</td><td class="r">₹{inr(s.cgst)}</td></tr>
                    <tr><td>SGST</td><td class="r">₹{inr(s.taxable)}</td><td class="r">{s.rate / 2}%</td><td class="r">₹{inr(s.sgst)}</td></tr>
                  {:else}
                    <tr><td>IGST</td><td class="r">₹{inr(s.taxable)}</td><td class="r">{s.rate}%</td><td class="r">₹{inr(s.igst)}</td></tr>
                  {/if}
                {/each}
              </tbody>
            </table>
          </div>
          <div class="cell amounts">
            <div class="bar-h">Amounts</div>
            <dl>
              <div><dt>Taxable Amount</dt><dd>₹{inr(Number(i.subtotal))}</dd></div>
              {#if intra}
                <div><dt>CGST</dt><dd>₹{inr(Number(i.cgst))}</dd></div>
                <div><dt>SGST</dt><dd>₹{inr(Number(i.sgst))}</dd></div>
              {:else}
                <div><dt>IGST</dt><dd>₹{inr(Number(i.igst))}</dd></div>
              {/if}
              {#if Number(i.round_off)}<div><dt>Round off</dt><dd>{Number(i.round_off) > 0 ? '+' : '−'}₹{inr(Math.abs(Number(i.round_off)))}</dd></div>{/if}
              <div class="grand"><dt>Total</dt><dd>₹{inr(Number(i.total))}</dd></div>
            </dl>
          </div>
        </div>

        <div class="words">
          <div class="bar-h">Invoice Amount In Words</div>
          <p class="pad">{amountInWords(Number(i.total))}</p>
        </div>

        {#if i.notes}<p class="pad notes"><strong>Notes:</strong> {i.notes}</p>{/if}

        <div class="foot" class:no-bank={!hasBank}>
          {#if hasBank}
            <div class="cell">
              <div class="bar-h">Bank Details</div>
              <div class="bank pad">
                {#if qrSrc}
                  <figure class="pay">
                    <img class="qr" src={qrSrc} alt="UPI QR" crossorigin="anonymous" />
                    <figcaption>
                      <img class="upi" src="/brand/upi-logo.svg" alt="UPI" />
                      <span class="scan">SCAN TO PAY</span>
                    </figcaption>
                  </figure>
                {/if}
                <div>
                  {#if bill?.bank_name}<p>Name: {bill.bank_name}{bill.bank_branch ? `, ${bill.bank_branch}` : ''}</p>{/if}
                  {#if bill?.bank_account_no}<p>Account No.: {bill.bank_account_no}</p>{/if}
                  {#if bill?.bank_ifsc}<p>IFSC code: {bill.bank_ifsc}</p>{/if}
                  {#if bill?.bank_account_holder}<p>Account Holder's Name: {bill.bank_account_holder}</p>{/if}
                </div>
              </div>
            </div>
          {/if}
          <div class="cell">
            <div class="bar-h">Terms and conditions</div>
            <p class="pad">{bill?.terms ?? 'Thank you for doing business with us.'}</p>
            <p class="pad small">Goods once sold will not be taken back. Subject to Mumbai jurisdiction.</p>
          </div>
          <div class="cell sign">
            <p>For: {i.seller_name}</p>
            {#if bill?.signature_url}<img class="sig" src={bill.signature_url} alt="Signature" crossorigin="anonymous" />{:else}<div class="sig-gap"></div>{/if}
            <strong>Authorized Signatory</strong>
          </div>
        </div>
      </div>
      <p class="gen">This is a computer-generated invoice.</p>
    </article>
  </div>
</div>

<style>
  .bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; }
  .btns, .btns form { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  /* Phones: compact 2-column buttons, the WhatsApp one full width on top */
  @media (max-width: 600px) {
    .bar { flex-direction: column; align-items: stretch; }
    .btns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .btns > :first-child { grid-column: 1 / -1; }
    .btns > .btn { padding-left: 8px; padding-right: 8px; min-height: 44px; }
    .btns form { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr auto; }
    .btns .btn { min-width: 0; white-space: normal; line-height: 1.2; }
  }
  .tip { color: var(--text-muted, #756666); font-size: 0.9rem; margin: 6px 0 14px; }
  .wa { display: inline-block; margin-left: 8px; font-weight: 700; color: #128c7e; }

  .fit { width: 100%; max-width: 794px; overflow: hidden; margin-top: 10px; }
  .scaler { width: 794px; transform-origin: top left; }

  /* The bill: a fixed A4-width sheet (794px = A4 at 96dpi), boxed like a standard tax invoice.
     One spacing scale: cells 8px/10px, bars 5px/10px, table cells 7px/8px. */
  .sheet { position: relative; width: 794px; box-sizing: border-box; background: #fff; color: #302323; padding: 24px 28px 18px; font-size: 11px; line-height: 1.45; border: 1px solid #e8dccf; }
  .sheet p { margin: 0; }
  .title { text-align: center; font-weight: 700; font-size: 15px; letter-spacing: 0.02em; margin-bottom: 8px !important; }
  .box { border: 1px solid #302323; }
  .stamp { position: absolute; inset: 42% 0 auto; text-align: center; font-size: 76px; font-weight: 700; letter-spacing: 0.2em; color: rgba(139, 25, 56, 0.16); transform: rotate(-18deg); pointer-events: none; z-index: 2; }
  .is-cancelled .lines, .is-cancelled .tax { opacity: 0.6; }

  .co { display: grid; grid-template-columns: 150px 1fr 150px; align-items: center; padding: 12px 14px; border-bottom: 1px solid #302323; }
  .co img { height: 66px; width: auto; max-width: 150px; object-fit: contain; }
  .co-text { text-align: center; display: grid; gap: 1px; }
  .co-text h1 { margin: 0 0 3px; font-size: 21px; line-height: 1.15; color: #650d26; }
  .co-text p { font-size: 10.5px; color: #4a3c3c; }

  .bar-h { background: #650d26; color: #fff; font-weight: 700; padding: 5px 10px; font-size: 11px; line-height: 1.3; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .bar-h.r { text-align: right; }
  .pad { padding: 8px 10px; }
  .pad.r { text-align: right; }
  .pad p + p { margin-top: 2px; }
  .nm { font-weight: 700; font-size: 12px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; }
  .two > .cell + .cell { border-left: 1px solid #302323; }

  /* website table styles must not leak into the bill */
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { letter-spacing: 0; text-transform: none; border-bottom: 0; line-height: 1.35; }
  .lines { border-top: 1px solid #302323; table-layout: fixed; }
  .lines th { background: #650d26; color: #fff; text-align: left; font-size: 10.5px; font-weight: 700; padding: 6px 8px; white-space: normal; border-left: 1px solid rgba(255, 255, 255, 0.25); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .lines th.r { text-align: right; }
  .lines th.c { text-align: center; }
  .lines td { padding: 7px 8px; border-left: 1px solid #302323; border-top: 1px solid #ddd2c6; vertical-align: top; }
  .lines td:first-child, .lines th:first-child { border-left: 0; }
  .lines small { display: block; font-size: 9px; color: #756666; margin-top: 1px; }
  .lines .tot td { font-weight: 700; border-top: 1px solid #302323; background: #f8f1e9; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .w-n { width: 26px; }
  .w-hsn { width: 62px; }
  .w-q { width: 62px; }
  .w-u { width: 40px; }
  .w-p { width: 78px; }
  .w-a { width: 92px; }
  .w-t { width: 80px; }
  .c { text-align: center; }
  .r { text-align: right; white-space: nowrap; }

  .tax { border-top: 1px solid #302323; }
  .mini th { background: #f8f1e9; color: #302323; text-align: left; font-size: 10px; font-weight: 700; padding: 6px 10px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .mini th.r { text-align: right; }
  .mini td { padding: 6px 10px; border-top: 1px solid #ddd2c6; font-size: 10.5px; }
  dl { margin: 0; padding: 8px 10px; display: grid; gap: 4px; }
  dl div { display: flex; justify-content: space-between; gap: 12px; }
  dt, dd { margin: 0; }
  dl .grand { font-weight: 700; font-size: 13.5px; border-top: 1px solid #302323; padding-top: 6px; margin-top: 2px; }

  .words { border-top: 1px solid #302323; }
  .words .pad { font-weight: 600; }
  .notes { border-top: 1px solid #302323; }
  .foot { display: grid; grid-template-columns: 1.45fr 1fr 1fr; border-top: 1px solid #302323; }
  .foot.no-bank { grid-template-columns: 1.4fr 1fr; }
  .foot > .cell { min-height: 150px; display: flex; flex-direction: column; }
  .foot > .cell + .cell { border-left: 1px solid #302323; }
  .bank { display: flex; gap: 12px; align-items: flex-start; font-size: 10.5px; }
  .bank p + p { margin-top: 3px; }
  .pay { margin: 0; flex: none; display: grid; justify-items: center; gap: 5px; }
  .qr { width: 112px; height: 112px; image-rendering: pixelated; display: block; }
  .pay figcaption { display: flex; align-items: center; gap: 6px; }
  .upi { height: 16px; width: auto; display: block; }
  .scan { background: #650d26; color: #fff; font-size: 8.5px; font-weight: 700; letter-spacing: 0.08em; line-height: 1; padding: 4px 7px; border-radius: 4px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .small { font-size: 9.5px; color: #756666; margin-top: auto !important; }
  .sign { align-items: center; justify-content: space-between; padding: 10px; text-align: center; }
  .sig { max-height: 58px; max-width: 160px; object-fit: contain; }
  .sig-gap { height: 58px; }
  .gen { text-align: center; font-size: 9.5px; color: #756666; margin-top: 8px !important; }

  @media print {
    @page { size: A4; margin: 0; }
    :global(body *) { visibility: hidden; }
    .fit, .fit :global(*) { visibility: visible; }
    .fit { position: absolute; inset: 0 auto auto 0; height: auto !important; max-width: none; overflow: visible; margin: 0; }
    .scaler { transform: none !important; }
    .sheet { border: 0; }
    .no-print { display: none !important; }
  }
  .link { background: none; border: 0; padding: 0; color: var(--burgundy-deep, #650d26); text-decoration: underline; cursor: pointer; font: inherit; }
</style>
