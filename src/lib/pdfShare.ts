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
export async function renderA4(sheet: HTMLElement, prepare?: (clone: HTMLElement) => Promise<void>, scale = 2.5) {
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
    const drawn = await html2canvas(clone, { scale, backgroundColor: '#ffffff', useCORS: true, width: SHEET_W, windowWidth: SHEET_W });
    // Copy the picture out before the frame is removed (a canvas inside a removed frame goes blank).
    const out = document.createElement('canvas');
    out.width = drawn.width;
    out.height = drawn.height;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(drawn, 0, 0);
    return out;
  } finally {
    frame.remove();
  }
}

export async function sheetToPdf(sheet: HTMLElement): Promise<Blob> {
  const [canvas, { jsPDF }] = await Promise.all([renderA4(sheet), import('jspdf')]);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const margin = 8;
  const w = 210 - margin * 2;
  const h = (canvas.height * w) / canvas.width;
  const img = canvas.toDataURL('image/jpeg', 0.92);
  const pageH = 297 - margin * 2;
  for (let y = 0, page = 0; y < h - 0.5; y += pageH, page++) {
    if (page) pdf.addPage();
    pdf.addImage(img, 'JPEG', margin, margin - y, w, h);
  }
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
