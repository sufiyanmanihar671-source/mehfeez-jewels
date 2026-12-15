/**
 * Turn a bill sheet on screen into an A4 PDF and share it (phone / Windows Share window → WhatsApp).
 * Used by the khata bill and goods-return pages. Everything happens in the browser.
 */
const SHEET_W = 794; // A4 width at 96 dpi

export async function sheetToPdf(sheet: HTMLElement): Promise<Blob> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')]);
  const holder = document.createElement('div');
  holder.style.cssText = `position:fixed;left:-10000px;top:0;width:${SHEET_W}px;background:#fff`;
  const clone = sheet.cloneNode(true) as HTMLElement;
  clone.style.margin = '0';
  clone.style.maxWidth = 'none';
  clone.style.border = '0';
  clone.style.borderRadius = '0';
  clone.querySelectorAll('.no-print').forEach((n) => n.remove());
  holder.appendChild(clone);
  document.body.appendChild(holder);
  try {
    await Promise.all(
      [...clone.querySelectorAll('img')].map((im) => (im.complete ? 0 : new Promise((r) => (im.onload = im.onerror = () => r(0)))))
    );
    const canvas = await html2canvas(clone, { scale: 2.5, backgroundColor: '#ffffff', useCORS: true, width: SHEET_W, windowWidth: SHEET_W });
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
  } finally {
    holder.remove();
  }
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
