/**
 * Turn a bill sheet on screen into an A4 PDF and share it (phone / Windows Share window → WhatsApp).
 * Used by the khata bill and goods-return pages. Everything happens in the browser.
 */
const SHEET_W = 794; // A4 width at 96 dpi

/**
 * Draws a copy of the sheet inside a hidden A4-wide frame (794 px). The page's phone styles
 * (@media max-width …) look at the FRAME's width, so the PDF always has the full A4 layout —
 * the same on a phone and on a computer.
 */
type Layout = { canvas: HTMLCanvasElement; breaks: number[]; head: { y: number; h: number } | null };

export async function renderA4(sheet: HTMLElement, prepare?: (clone: HTMLElement) => Promise<void>, scale = 2.5) {
  return (await renderFrame(sheet, prepare, scale)).canvas;
}

/** Renders the sheet and also notes where a page may break (bottom of every table row and block). */
async function renderFrame(sheet: HTMLElement, prepare?: (clone: HTMLElement) => Promise<void>, scale = 2.5): Promise<Layout> {
  const { default: html2canvas } = await import('html2canvas-pro');
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${SHEET_W}px;height:1123px;border:0;visibility:hidden`;
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument!;
    const styles = [...document.querySelectorAll('style, link[rel="stylesheet"]')].map((n) => n.outerHTML).join('');
    doc.open();
    doc.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><base href="${location.origin}/">${styles}<style>html,body{margin:0;padding:0;background:#fff;width:${SHEET_W}px}</style></head><body></body></html>`);
    doc.close();
    const clone = doc.importNode(sheet, true) as HTMLElement;
    clone.style.margin = '0';
    clone.style.maxWidth = 'none';
    clone.style.width = `${SHEET_W}px`;
    clone.style.border = '0';
    clone.style.borderRadius = '0';
    clone.style.boxShadow = 'none';
    clone.querySelectorAll('.no-print').forEach((n) => n.remove());
    clone.classList.add('pdf'); // pages may use a compact layout for the PDF
    doc.body.appendChild(clone);
    // Wait for the stylesheets, fonts and pictures inside the frame.
    await Promise.all(
      [...doc.querySelectorAll('link[rel="stylesheet"]')].map((l) =>
        (l as HTMLLinkElement).sheet ? 0 : new Promise((r) => { l.addEventListener('load', r, { once: true }); l.addEventListener('error', r, { once: true }); setTimeout(r, 4000); })
      )
    );
    await Promise.all([...clone.querySelectorAll('img')].map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = () => r(0); }))));
    await (doc.fonts?.ready ?? Promise.resolve());
    if (prepare) await prepare(clone);
    // Safe places to start a new page: under each table row and under each block of the sheet.
    const top = clone.getBoundingClientRect().top;
    const breaks = new Set<number>();
    clone.querySelectorAll('tr').forEach((tr) => breaks.add(tr.getBoundingClientRect().bottom - top));
    [...clone.children].forEach((c) => {
      const r = c.getBoundingClientRect();
      breaks.add(r.top - top);
      breaks.add(r.bottom - top);
    });
    clone.querySelectorAll('.bottom > *, .acc tr, footer > *').forEach((c) => breaks.add(c.getBoundingClientRect().bottom - top));
    const th = clone.querySelector('table.items thead');
    const hr = th?.getBoundingClientRect();
    const head = hr ? { y: hr.top - top, h: hr.height } : null;
    const drawn = await html2canvas(clone, { scale, backgroundColor: '#ffffff', useCORS: true, width: SHEET_W, windowWidth: SHEET_W });
    // Copy the picture out before the frame is removed (a canvas inside a removed frame goes blank).
    const out = document.createElement('canvas');
    out.width = drawn.width;
    out.height = drawn.height;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(drawn, 0, 0);
    return { canvas: out, breaks: [...breaks].filter((y) => y > 0).sort((x, y) => x - y), head };
  } finally {
    frame.remove();
  }
}

/**
 * A4 PDF of a bill / goods return. Long bills go over several pages: a page never cuts a line
 * in half, the table heading repeats at the top of every next page, and each page shows
 * "Page 1 of 3" (and the bill name, when given) at the bottom.
 */
export async function sheetToPdf(sheet: HTMLElement, label = ''): Promise<Blob> {
  const [{ canvas, breaks, head }, { jsPDF }] = await Promise.all([renderFrame(sheet), import('jspdf')]);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const margin = 8;
  const w = 210 - margin * 2; // mm
  const k = canvas.width / SHEET_W; // canvas px per CSS px
  const mmPerCss = w / SHEET_W;
  const footer = 7; // mm kept for the page number
  const pageCss = (297 - margin * 2 - footer) / mmPerCss; // CSS px that fit on one page
  const total = canvas.height / k;
  const headH = head ? head.h : 0;

  // Work out the slices first (so "Page x of N" is known).
  const slices: { from: number; to: number; withHead: boolean }[] = [];
  let from = 0;
  while (from < total - 1) {
    const withHead = slices.length > 0 && !!head && from > head.y + headH;
    const room = pageCss - (withHead ? headH : 0);
    let to = from + room;
    if (to >= total) to = total;
    else {
      const safe = breaks.filter((y) => y > from + 40 && y <= to);
      if (safe.length) to = safe[safe.length - 1];
    }
    slices.push({ from, to, withHead });
    from = to;
  }

  slices.forEach((sl, i) => {
    if (i) pdf.addPage();
    const parts: [number, number][] = sl.withHead && head ? [[head.y, head.y + headH], [sl.from, sl.to]] : [[sl.from, sl.to]];
    const hCss = parts.reduce((a, [f, t]) => a + (t - f), 0);
    const page = document.createElement('canvas');
    page.width = canvas.width;
    page.height = Math.ceil(hCss * k);
    const ctx = page.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, page.width, page.height);
    let y = 0;
    for (const [f, t] of parts) {
      const sy = Math.round(f * k);
      const sh = Math.max(1, Math.round((t - f) * k));
      ctx.drawImage(canvas, 0, sy, canvas.width, sh, 0, y, canvas.width, sh);
      y += sh;
    }
    pdf.addImage(page.toDataURL('image/jpeg', 0.92), 'JPEG', margin, margin, w, hCss * mmPerCss);
    if (slices.length > 1) {
      pdf.setFontSize(8);
      pdf.setTextColor(120, 102, 102);
      if (label) pdf.text(label, margin, 297 - margin + 1);
      pdf.text(`Page ${i + 1} of ${slices.length}`, 210 - margin, 297 - margin + 1, { align: 'right' });
    }
  });
  return pdf.output('blob');
}

export function downloadBlob(blob: Blob, fileName: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export const safeFileName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-').slice(0, 80);

/**
 * 'shared' | 'cancelled' — Share window was used or closed;
 * 'tap-again' — the browser wants one more tap (PDF took a moment to make);
 * 'unsupported' — this browser cannot share files.
 */
export async function shareFile(file: File, text: string): Promise<'shared' | 'cancelled' | 'tap-again' | 'unsupported'> {
  if (!navigator.canShare?.({ files: [file] })) return 'unsupported';
  try {
    await navigator.share({ files: [file], text });
    return 'shared';
  } catch (err) {
    const name = (err as Error).name;
    if (name === 'AbortError') return 'cancelled';
    if (name === 'NotAllowedError') return 'tap-again';
    return 'unsupported';
  }
}
