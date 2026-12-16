import { BookDeliveryRecord, BookDeliverySenderConfig } from '../types/classroom';
import { formatStructuredAddress } from '../data/myanmarLocations';

export type BookDeliveryPdfLayout = 'sticker_2x4' | 'table_a4' | 'official_slip_2x2';

const MM_FONT_STACK =
  '"Padauk", "Pyidaungsu", "Myanmar Text", "Plus Jakarta Sans", sans-serif';

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Pure TypeScript Multi-Page JPEG-to-PDF 1.4 Binary Encoder for A4 PORTRAIT (210mm x 297mm).
 */
export function buildMultiPageA4PortraitPdfBlob(
  pages: Array<{ jpegBytes: Uint8Array; widthPx: number; heightPx: number }>
): Blob {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let currentByteLength = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    currentByteLength += bytes.byteLength;
  };
  const pushText = (str: string) => pushBytes(encoder.encode(str));

  pushBytes(
    new Uint8Array([
      0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a,
    ])
  );

  const totalObjects = 2 + pages.length * 3;
  const pageObjIds = pages.map((_, i) => 3 + i * 3);

  offsets[1] = currentByteLength;
  pushText(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);

  offsets[2] = currentByteLength;
  const kidsRef = pageObjIds.map((id) => `${id} 0 R`).join(' ');
  pushText(`2 0 obj\n<< /Type /Pages /Kids [ ${kidsRef} ] /Count ${pages.length} >>\nendobj\n`);

  // Exact A4 Portrait in PostScript points (210mm x 297mm)
  const a4W = 595.28;
  const a4H = 841.89;

  pages.forEach((page, i) => {
    const pageObjId = 3 + i * 3;
    const contentObjId = 4 + i * 3;
    const imageObjId = 5 + i * 3;
    const imgName = `/Im${i + 1}`;

    offsets[pageObjId] = currentByteLength;
    pushText(
      `${pageObjId} 0 obj\n` +
        `<< /Type /Page /Parent 2 0 R /MediaBox [ 0 0 ${a4W} ${a4H} ] ` +
        `/Resources << /XObject << ${imgName} ${imageObjId} 0 R >> >> ` +
        `/Contents ${contentObjId} 0 R >>\n` +
        `endobj\n`
    );

    const contentStream = `q\n${a4W} 0 0 ${a4H} 0 0 cm\n${imgName} Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);
    offsets[contentObjId] = currentByteLength;
    pushText(`${contentObjId} 0 obj\n<< /Length ${contentBytes.byteLength} >>\nstream\n`);
    pushBytes(contentBytes);
    pushText(`\nendstream\nendobj\n`);

    offsets[imageObjId] = currentByteLength;
    pushText(
      `${imageObjId} 0 obj\n` +
        `<< /Type /XObject /Subtype /Image ` +
        `/Width ${page.widthPx} /Height ${page.heightPx} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
        `/Filter /DCTDecode /Length ${page.jpegBytes.byteLength} >>\n` +
        `stream\n`
    );
    pushBytes(page.jpegBytes);
    pushText(`\nendstream\nendobj\n`);
  });

  const xrefOffset = currentByteLength;
  pushText(`xref\n0 ${totalObjects + 1}\n`);
  pushText(`0000000000 65535 f \n`);
  for (let objId = 1; objId <= totalObjects; objId++) {
    const offStr = String(offsets[objId] || 0).padStart(10, '0');
    pushText(`${offStr} 00000 n \n`);
  }

  pushText(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const clean = (text || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return [''];
  const paragraphs = clean.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const tokens = para.split(/(\s+|၊\s*|။\s*|,\s*|\/|-)/).filter(Boolean);
    let current = '';
    for (const token of tokens) {
      const candidate = current ? current + token : token;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current.trim()) {
          lines.push(current.trim());
          current = '';
        }
        const trimmed = token.trimStart();
        if (ctx.measureText(trimmed).width > maxWidth) {
          let buf = '';
          for (const ch of Array.from(trimmed)) {
            if (ctx.measureText(buf + ch).width <= maxWidth) {
              buf += ch;
            } else {
              if (buf) lines.push(buf);
              buf = ch;
            }
          }
          current = buf;
        } else {
          current = trimmed;
        }
      }
    }
    if (current.trim()) lines.push(current.trim());
  }
  return lines.length > 0 ? lines : [''];
}

function drawFitLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  fontPx: number,
  minPx: number,
  weight: number | string = 700,
  color: string = '#0f172a',
  align: CanvasTextAlign = 'left'
) {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean || maxWidth <= 4) return;
  ctx.save();
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  let size = fontPx;
  while (size > minPx) {
    ctx.font = `${weight} ${size.toFixed(1)}px ${MM_FONT_STACK}`;
    if (ctx.measureText(clean).width <= maxWidth) break;
    size -= 0.5;
  }
  ctx.font = `${weight} ${Math.max(minPx, size).toFixed(1)}px ${MM_FONT_STACK}`;
  ctx.fillText(clean, x, y, maxWidth);
  ctx.restore();
}

/**
 * Renders an A4 Portrait page with 2×4 = 8 Sticker Label Cards with clean dashed cut borders.
 */
export function renderA4Sticker2x4PageToCanvas(
  canvas: HTMLCanvasElement,
  pageRecords: Array<BookDeliveryRecord | null>,
  sender: BookDeliverySenderConfig,
  courseLabel: string,
  dpiScale: number = 2,
  meta?: { batchNumber?: number; dateLabel?: string; startIndex?: number }
) {
  // Standard A4 Portrait 210mm x 297mm ratio
  const baseW = 827;
  const baseH = 1169;
  const W = Math.round(baseW * dpiScale);
  const H = Math.round(baseH * dpiScale);

  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const s = dpiScale;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  const marginX = Math.round(18 * s);
  const marginY = Math.round(18 * s);
  const cols = 2;
  const rows = 4;
  const cellW = Math.floor((W - marginX * 2) / cols);
  const cellH = Math.floor((H - marginY * 2) / rows);

  // Render each of the 8 sticker slots
  for (let slot = 0; slot < 8; slot++) {
    const col = slot % cols;
    const row = Math.floor(slot / cols);
    const x = marginX + col * cellW;
    const y = marginY + row * cellH;
    const rec = pageRecords[slot] || null;

    // Dashed Cut Border around each sticker card
    ctx.save();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2 * s;
    ctx.setLineDash([6 * s, 4 * s]);
    ctx.strokeRect(x, y, cellW, cellH);
    ctx.restore();

    if (!rec) continue;

    const padX = 14 * s;
    const padY = 12 * s;
    const innerX = x + padX;
    const innerW = cellW - padX * 2;
    const seqNo = (meta?.startIndex ?? 0) + slot + 1;
    const seqTag = `#${String(seqNo).padStart(2, '0')}`;
    const batchNum = meta?.batchNumber || rec.batchNumber;

    // Top Header Band inside Sticker Card
    const headerH = 28 * s;
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(x + 2 * s, y + 2 * s, cellW - 4 * s, headerH);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1 * s;
    ctx.beginPath();
    ctx.moveTo(x + 2 * s, y + 2 * s + headerH);
    ctx.lineTo(x + cellW - 2 * s, y + 2 * s + headerH);
    ctx.stroke();

    // Left of header: Seq # + Batch # + Course
    const leftHeader = [
      seqTag,
      batchNum ? `Batch #${batchNum}` : null,
      rec.rollNo ? `Roll (${rec.rollNo})` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    drawFitLine(
      ctx,
      leftHeader,
      innerX,
      y + 20 * s,
      innerW * 0.65,
      11.5 * s,
      8 * s,
      800,
      '#1e293b',
      'left'
    );

    // Right of header: Delivery Method badge text
    const deliveryMethod = (rec.note || '').trim() || 'Royal Express';
    drawFitLine(
      ctx,
      deliveryMethod,
      x + cellW - padX,
      y + 20 * s,
      innerW * 0.34,
      10 * s,
      7.5 * s,
      800,
      '#4338ca',
      'right'
    );

    // TO: Recipient Name (Bold & Prominent)
    let curY = y + headerH + 22 * s;
    drawFitLine(
      ctx,
      `TO: ${rec.studentName}`,
      innerX,
      curY,
      innerW,
      14 * s,
      9.5 * s,
      800,
      '#0f172a',
      'left'
    );

    // Phone Number (Prominent Mono/Bold)
    curY += 19 * s;
    drawFitLine(
      ctx,
      `Ph: ${rec.phone || '-'}`,
      innerX,
      curY,
      innerW,
      12.5 * s,
      9 * s,
      800,
      '#1e293b',
      'left'
    );

    // Region / Township Tag Line (if structured)
    const locSummary = [rec.township, rec.region].filter(Boolean).join(' · ');
    if (locSummary) {
      curY += 18 * s;
      drawFitLine(
        ctx,
        locSummary,
        innerX,
        curY,
        innerW,
        10.5 * s,
        8 * s,
        700,
        '#4338ca',
        'left'
      );
    }

    // Full Address Block (Auto-scaled multi-line inside remaining height above footer)
    const footerH = 34 * s;
    const footerTopY = y + cellH - footerH;
    const addrStartY = curY + 16 * s;
    const addrAvailH = Math.max(24 * s, footerTopY - addrStartY - 6 * s);

    const displayAddr = formatStructuredAddress({
      streetAddress: rec.streetAddress,
      township: rec.township,
      region: rec.region,
      fallbackAddress: rec.address,
    });

    let fontPx = 11 * s;
    const minAddrPx = 7.5 * s;
    let lines: string[] = [displayAddr];
    let lineH = 14.5 * s;

    for (let px = 11 * s; px >= minAddrPx; px -= 0.5 * s) {
      ctx.font = `600 ${px.toFixed(1)}px ${MM_FONT_STACK}`;
      const wrapped = wrapText(ctx, displayAddr, innerW);
      const lh = Math.max(px * 1.32, 10 * s);
      fontPx = px;
      lines = wrapped;
      lineH = lh;
      if (wrapped.length * lh <= addrAvailH) break;
    }

    ctx.save();
    ctx.fillStyle = '#334155';
    ctx.font = `600 ${fontPx.toFixed(1)}px ${MM_FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const maxLines = Math.max(1, Math.floor(addrAvailH / lineH));
    const renderLines =
      lines.length > maxLines
        ? [...lines.slice(0, maxLines - 1), lines.slice(maxLines - 1).join(' ')]
        : lines;
    renderLines.forEach((ln, idx) => {
      ctx.fillText(ln, innerX, addrStartY + idx * lineH, innerW);
    });
    ctx.restore();

    // Compact Sender Footer Band
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1 * s;
    ctx.beginPath();
    ctx.moveTo(innerX, footerTopY);
    ctx.lineTo(x + cellW - padX, footerTopY);
    ctx.stroke();

    drawFitLine(
      ctx,
      `From: ${sender.academyName || 'SwanArh Academy'} (${sender.phones || '09-428121183'})`,
      innerX,
      footerTopY + 13 * s,
      innerW,
      8.5 * s,
      6.5 * s,
      700,
      '#475569',
      'left'
    );
    drawFitLine(
      ctx,
      `${courseLabel}${meta?.dateLabel ? ` · ${meta.dateLabel}` : ''}`,
      innerX,
      footerTopY + 25 * s,
      innerW,
      8 * s,
      6.5 * s,
      600,
      '#64748b',
      'left'
    );
  }
}

/**
 * Renders an A4 Portrait Summary Table Checklist Page (up to 16 rows per page) for courier handoff/gate sign-off.
 */
export const TABLE_ROWS_PER_PAGE = 16;

export function renderA4TableListPageToCanvas(
  canvas: HTMLCanvasElement,
  pageRecords: BookDeliveryRecord[],
  sender: BookDeliverySenderConfig,
  courseLabel: string,
  dpiScale: number = 2,
  meta?: {
    batchNumber?: number;
    dateLabel?: string;
    startIndex?: number;
    pageNumber?: number;
    totalPages?: number;
    totalStudents?: number;
  }
) {
  const baseW = 827;
  const baseH = 1169;
  const W = Math.round(baseW * dpiScale);
  const H = Math.round(baseH * dpiScale);

  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const s = dpiScale;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  const marginX = 26 * s;
  const topY = 26 * s;
  const contentW = W - marginX * 2;

  // Document Header
  drawFitLine(
    ctx,
    `${sender.academyName || 'SwanArh Academy'} — စာအုပ်ပို့ဆောင်မှု စာရင်း (Courier Handoff Checklist)`,
    marginX,
    topY + 18 * s,
    contentW * 0.78,
    15 * s,
    10 * s,
    800,
    '#0f172a',
    'left'
  );

  drawFitLine(
    ctx,
    `Page ${meta?.pageNumber || 1} / ${meta?.totalPages || 1}`,
    W - marginX,
    topY + 18 * s,
    contentW * 0.2,
    11 * s,
    8 * s,
    700,
    '#475569',
    'right'
  );

  const subMeta = [
    courseLabel,
    meta?.batchNumber ? `Batch #${meta.batchNumber}` : null,
    meta?.dateLabel ? `Date: ${meta.dateLabel}` : null,
    meta?.totalStudents ? `Total: ${meta.totalStudents} ဦး` : null,
  ]
    .filter(Boolean)
    .join('  ·  ');

  drawFitLine(
    ctx,
    subMeta,
    marginX,
    topY + 37 * s,
    contentW,
    10.5 * s,
    8 * s,
    600,
    '#475569',
    'left'
  );

  // Table Columns: # | Roll | Name & Phone | Region/Township & Full Address | Delivery | Sign
  const colWidths = [
    36 * s, // #
    48 * s, // Roll
    165 * s, // Name & Phone
    348 * s, // Address
    110 * s, // Delivery
    contentW - (36 + 48 + 165 + 348 + 110) * s, // Sign
  ];
  const colHeaders = ['#', 'Roll', 'အမည် & ဖုန်း', 'တိုင်း/မြို့နယ် နှင့် လိပ်စာ', 'ပို့ဆောင်ရေး', 'Sign'];

  const tableTop = topY + 52 * s;
  const headerH = 28 * s;

  // Table Header Background
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(marginX, tableTop, contentW, headerH);

  let colX = marginX;
  colHeaders.forEach((h, idx) => {
    drawFitLine(
      ctx,
      h,
      colX + 6 * s,
      tableTop + 18 * s,
      colWidths[idx] - 12 * s,
      10 * s,
      7.5 * s,
      800,
      '#ffffff',
      'left'
    );
    colX += colWidths[idx];
  });

  // Table Rows
  const rowH = 60 * s;
  pageRecords.forEach((rec, rIdx) => {
    const rowY = tableTop + headerH + rIdx * rowH;
    const seqNo = (meta?.startIndex ?? 0) + rIdx + 1;

    // Alternating row tint
    if (rIdx % 2 === 1) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(marginX, rowY, contentW, rowH);
    }

    // Row Border
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 0.8 * s;
    ctx.strokeRect(marginX, rowY, contentW, rowH);

    // Vertical column dividers
    let vx = marginX;
    for (let c = 0; c < colWidths.length - 1; c++) {
      vx += colWidths[c];
      ctx.beginPath();
      ctx.moveTo(vx, rowY);
      ctx.lineTo(vx, rowY + rowH);
      ctx.stroke();
    }

    let cx = marginX;

    // Col 0: #
    drawFitLine(
      ctx,
      String(seqNo).padStart(2, '0'),
      cx + 6 * s,
      rowY + 24 * s,
      colWidths[0] - 10 * s,
      10 * s,
      7.5 * s,
      700,
      '#475569'
    );
    cx += colWidths[0];

    // Col 1: Roll
    drawFitLine(
      ctx,
      rec.rollNo || '-',
      cx + 6 * s,
      rowY + 24 * s,
      colWidths[1] - 10 * s,
      10 * s,
      7.5 * s,
      700,
      '#0f172a'
    );
    cx += colWidths[1];

    // Col 2: Name + Phone
    drawFitLine(
      ctx,
      rec.studentName,
      cx + 6 * s,
      rowY + 22 * s,
      colWidths[2] - 12 * s,
      10.5 * s,
      7.5 * s,
      800,
      '#0f172a'
    );
    drawFitLine(
      ctx,
      rec.phone || '-',
      cx + 6 * s,
      rowY + 41 * s,
      colWidths[2] - 12 * s,
      10 * s,
      7.5 * s,
      700,
      '#334155'
    );
    cx += colWidths[2];

    // Col 3: Region/Township + Address (up to 3 wrapped lines)
    const locLine = [rec.region, rec.township].filter(Boolean).join(' · ');
    const fullAddr = formatStructuredAddress({
      streetAddress: rec.streetAddress,
      township: rec.township,
      region: rec.region,
      fallbackAddress: rec.address,
    });
    const addrToDraw = locLine ? `[${locLine}] ${rec.streetAddress || rec.address}` : fullAddr;

    ctx.save();
    ctx.fillStyle = '#1e293b';
    ctx.font = `600 ${(9.2 * s).toFixed(1)}px ${MM_FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const wrapped = wrapText(ctx, addrToDraw, colWidths[3] - 12 * s);
    const linesToDraw =
      wrapped.length > 3 ? [...wrapped.slice(0, 2), wrapped.slice(2).join(' ')] : wrapped;
    linesToDraw.forEach((ln, li) => {
      ctx.fillText(ln, cx + 6 * s, rowY + 18 * s + li * 14 * s, colWidths[3] - 12 * s);
    });
    ctx.restore();
    cx += colWidths[3];

    // Col 4: Delivery Method
    drawFitLine(
      ctx,
      (rec.note || '').trim() || 'Royal Express',
      cx + 6 * s,
      rowY + 24 * s,
      colWidths[4] - 12 * s,
      9.5 * s,
      7 * s,
      700,
      '#4338ca'
    );
    if (rec.shippingNote) {
      drawFitLine(
        ctx,
        rec.shippingNote,
        cx + 6 * s,
        rowY + 41 * s,
        colWidths[4] - 12 * s,
        8.5 * s,
        6.5 * s,
        600,
        '#64748b'
      );
    }
    cx += colWidths[4];

    // Col 5: Sign box (empty checkbox for gate/courier sign-off)
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1 * s;
    ctx.strokeRect(cx + 22 * s, rowY + 21 * s, 16 * s, 16 * s);
  });

  // Bottom Footer Sign-off Line
  const bottomY = H - 24 * s;
  drawFitLine(
    ctx,
    `Sender: ${sender.academyName || 'SwanArh Academy'} (${sender.phones || ''})  ·  Courier / Gate Sign-off: ______________________`,
    marginX,
    bottomY,
    contentW,
    9.5 * s,
    7.5 * s,
    600,
    '#64748b'
  );
}

/**
 * Generates & downloads either A4 Sticker Labels (2×4) OR Summary Table List (A4) PDF Blob.
 */
export async function generatePortraitBookDeliveryPdf(
  layout: 'sticker_2x4' | 'table_a4',
  records: BookDeliveryRecord[],
  sender: BookDeliverySenderConfig,
  courseCode: string,
  courseLabel: string,
  options: {
    batchNumber?: number;
    dateLabel?: string;
    fileTag?: string;
  }
): Promise<{ pageCount: number }> {
  const offscreen = document.createElement('canvas');
  const encodedPages: Array<{ jpegBytes: Uint8Array; widthPx: number; heightPx: number }> = [];

  if (layout === 'sticker_2x4') {
    const pages: Array<Array<BookDeliveryRecord | null>> = [];
    for (let i = 0; i < records.length; i += 8) {
      const slice: Array<BookDeliveryRecord | null> = records.slice(i, i + 8);
      while (slice.length < 8) slice.push(null);
      pages.push(slice);
    }

    for (let p = 0; p < pages.length; p++) {
      renderA4Sticker2x4PageToCanvas(offscreen, pages[p], sender, courseLabel, 2.0, {
        batchNumber: options.batchNumber,
        dateLabel: options.dateLabel,
        startIndex: p * 8,
      });
      const jpeg = offscreen.toDataURL('image/jpeg', 0.94);
      encodedPages.push({
        jpegBytes: dataUrlToUint8Array(jpeg),
        widthPx: offscreen.width,
        heightPx: offscreen.height,
      });
    }
  } else {
    const pages: BookDeliveryRecord[][] = [];
    for (let i = 0; i < records.length; i += TABLE_ROWS_PER_PAGE) {
      pages.push(records.slice(i, i + TABLE_ROWS_PER_PAGE));
    }

    for (let p = 0; p < pages.length; p++) {
      renderA4TableListPageToCanvas(offscreen, pages[p], sender, courseLabel, 2.0, {
        batchNumber: options.batchNumber,
        dateLabel: options.dateLabel,
        startIndex: p * TABLE_ROWS_PER_PAGE,
        pageNumber: p + 1,
        totalPages: pages.length,
        totalStudents: records.length,
      });
      const jpeg = offscreen.toDataURL('image/jpeg', 0.94);
      encodedPages.push({
        jpegBytes: dataUrlToUint8Array(jpeg),
        widthPx: offscreen.width,
        heightPx: offscreen.height,
      });
    }
  }

  const pdfBlob = buildMultiPageA4PortraitPdfBlob(encodedPages);
  const url = URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  const cleanCode = (courseCode || 'Course').replace(/[^a-zA-Z0-9_-]/g, '_');
  const layoutTag = layout === 'sticker_2x4' ? 'Sticker2x4' : 'TableChecklist';
  const batchSuffix =
    options.batchNumber && options.batchNumber > 0
      ? `_Batch${options.batchNumber}`
      : options.fileTag
      ? `_${options.fileTag}`
      : '';
  link.href = url;
  link.download = `SwanArh_${layoutTag}_${cleanCode}${batchSuffix}_${records.length}Students_${encodedPages.length}Pages.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);

  return { pageCount: encodedPages.length };
}
