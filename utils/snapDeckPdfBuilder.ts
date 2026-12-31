export interface PdfJpegPage {
  jpegBytes: Uint8Array;
  widthPx: number;
  heightPx: number;
}

const MAX_PDF_PAGE_PT = 842; // A4 landscape width (~11.7 in) for crisp 100% viewer presentation fit

const encoder = new TextEncoder();

function asciiBytes(str: string): Uint8Array {
  return encoder.encode(str);
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}

function computePagePoints(widthPx: number, heightPx: number): { wPt: number; hPt: number } {
  const safeW = Math.max(1, widthPx);
  const safeH = Math.max(1, heightPx);
  const maxDim = Math.max(safeW, safeH);
  const scale = MAX_PDF_PAGE_PT / maxDim;
  return {
    wPt: Math.max(72, Math.round(safeW * scale * 100) / 100),
    hPt: Math.max(72, Math.round(safeH * scale * 100) / 100),
  };
}

/**
 * Zero-dependency standard PDF 1.4 binary builder embedding multi-page JPEG streams (/DCTDecode).
 * Uses exact Uint8Array byte offsets for the xref table (never JS string lengths).
 */
export function buildPdfFromJpegPages(pages: PdfJpegPage[]): Uint8Array {
  if (pages.length === 0) {
    throw new Error('Cannot build PDF with zero pages');
  }

  const chunks: Uint8Array[] = [];
  let byteOffset = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    byteOffset += bytes.byteLength;
  };
  const pushStr = (str: string) => pushBytes(asciiBytes(str));

  // Header + binary marker bytes per PDF 1.4 spec
  pushStr('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Object layout:
  // 1: Catalog
  // 2: Pages
  // For each page i (0..N-1):
  //   imgObj     = 3 + i * 3
  //   contentObj = 4 + i * 3
  //   pageObj    = 5 + i * 3
  const totalObjects = 2 + pages.length * 3;
  const offsets: number[] = new Array(totalObjects + 1).fill(0);

  const pageObjectIds: number[] = pages.map((_, idx) => 5 + idx * 3);

  // Object 1: Catalog
  offsets[1] = byteOffset;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Object 2: Pages root
  offsets[2] = byteOffset;
  const kidsList = pageObjectIds.map((id) => `${id} 0 R`).join(' ');
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [ ${kidsList} ] /Count ${pages.length} >>\nendobj\n`);

  // Per-page objects
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const imgObjId = 3 + i * 3;
    const contentObjId = 4 + i * 3;
    const pageObjId = 5 + i * 3;
    const { wPt, hPt } = computePagePoints(page.widthPx, page.heightPx);

    // Image XObject
    offsets[imgObjId] = byteOffset;
    pushStr(
      `${imgObjId} 0 obj\n` +
        `<< /Type /XObject /Subtype /Image /Width ${Math.max(1, Math.round(page.widthPx))} ` +
        `/Height ${Math.max(1, Math.round(page.heightPx))} /ColorSpace /DeviceRGB ` +
        `/BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.byteLength} >>\n` +
        `stream\n`
    );
    pushBytes(page.jpegBytes);
    pushStr('\nendstream\nendobj\n');

    // Content Stream (fill page MediaBox exactly)
    const contentStream = `q ${wPt} 0 0 ${hPt} 0 0 cm /Im0 Do Q`;
    const contentBytes = asciiBytes(contentStream);
    offsets[contentObjId] = byteOffset;
    pushStr(
      `${contentObjId} 0 obj\n<< /Length ${contentBytes.byteLength} >>\nstream\n`
    );
    pushBytes(contentBytes);
    pushStr('\nendstream\nendobj\n');

    // Page Object
    offsets[pageObjId] = byteOffset;
    pushStr(
      `${pageObjId} 0 obj\n` +
        `<< /Type /Page /Parent 2 0 R /MediaBox [ 0 0 ${wPt} ${hPt} ] ` +
        `/Resources << /XObject << /Im0 ${imgObjId} 0 R >> >> ` +
        `/Contents ${contentObjId} 0 R >>\nendobj\n`
    );
  }

  // Exact byte-offset xref table
  const xrefStart = byteOffset;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjects; id++) {
    const padded = String(offsets[id]).padStart(10, '0');
    pushStr(`${padded} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\n` +
      `startxref\n${xrefStart}\n%%EOF\n`
  );

  return concatChunks(chunks);
}
