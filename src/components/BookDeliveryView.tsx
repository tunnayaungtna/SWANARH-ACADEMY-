import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Course,
  User,
  BookDeliveryRecord,
  BookDeliveryStatus,
  BookDeliverySenderConfig,
} from '../types/classroom';
import { ClassroomDB } from '../services/storage';
import {
  Package,
  Download,
  Printer,
  Plus,
  Edit3,
  Trash2,
  CheckCircle2,
  Search,
  Settings,
  FileSpreadsheet,
  CheckSquare,
  Square,
  ChevronLeft,
  ChevronRight,
  Phone,
  MapPin,
  Hash,
  User as UserIcon,
  X,
  RefreshCw,
  Truck,
  ClipboardPaste,
  PackageCheck,
  Lock,
  Unlock,
  ShieldCheck,
  LayoutGrid,
  Table,
  Loader2,
  Filter,
  Layers,
  History,
  UserX,
  UserPlus,
  AlertCircle,
} from 'lucide-react';
import {
  StudentBookDeliveryReminderBanner,
  ConfirmBookReceivedDialog,
  formatShortShippedDate,
} from './BookDeliveryReminderBanner';
import {
  ABROAD_OTHER_DIVISION_MM,
  OTHER_TOWNSHIP_MM,
  findDivisionByNameOrCode,
  formatStructuredAddress,
  inferRegionFromRecord,
  normalizeMyanmarDigits,
  validateMyanmarPhone,
} from '../data/myanmarLocations';
import { MyanmarLocationPicker, MyanmarLocationValue } from './MyanmarLocationPicker';
import {
  BookDeliveryPdfLayout,
  TABLE_ROWS_PER_PAGE,
  generatePortraitBookDeliveryPdf,
  renderA4Sticker2x4PageToCanvas,
  renderA4TableListPageToCanvas,
} from '../utils/bookDeliveryPdf';

export const SWANARH_SLIP_TEMPLATE_ASSET = '/assets/aistudio/image_6f500bfd.png';

// Exact pixel bounding boxes inside /assets/aistudio/image_6f500bfd.png (498x720)
const LOGO_CROP_BOX = { sx: 403, sy: 19, sw: 82, sh: 82 };
const ILLUSTRATION_CROP_BOX = { sx: 35, sy: 179, sw: 213, sh: 168 };

interface BookDeliveryViewProps {
  course: Course;
  currentUser: User;
  onRefresh: () => void;
}

/**
 * Pure TypeScript Multi-Page JPEG-to-PDF 1.4 Binary Encoder for A4 LANDSCAPE.
 * Embeds each high-DPI A4 Landscape Canvas JPEG into an exact A4 Landscape page
 * (/MediaBox [0 0 841.89 595.28] -> 297mm x 210mm) and returns a genuine `application/pdf` Blob.
 */
function buildMultiPageA4LandscapePdfBlob(
  pages: Array<{ jpegBytes: Uint8Array; widthPx: number; heightPx: number }>
): Blob {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // index 0 unused; 1-based PDF object offsets
  let currentByteLength = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    currentByteLength += bytes.byteLength;
  };

  const pushText = (str: string) => {
    pushBytes(encoder.encode(str));
  };

  // PDF 1.4 Header
  pushBytes(
    new Uint8Array([
      0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a,
    ])
  );

  const totalObjects = 2 + pages.length * 3;
  const pageObjIds = pages.map((_, i) => 3 + i * 3);

  // 1 0 obj (Catalog)
  offsets[1] = currentByteLength;
  pushText(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);

  // 2 0 obj (Pages)
  offsets[2] = currentByteLength;
  const kidsRef = pageObjIds.map((id) => `${id} 0 R`).join(' ');
  pushText(`2 0 obj\n<< /Type /Pages /Kids [ ${kidsRef} ] /Count ${pages.length} >>\nendobj\n`);

  // Exact A4 Landscape dimensions in PostScript points (297mm x 210mm)
  const a4LandscapeWidthPt = 841.89;
  const a4LandscapeHeightPt = 595.28;

  pages.forEach((page, i) => {
    const pageObjId = 3 + i * 3;
    const contentObjId = 4 + i * 3;
    const imageObjId = 5 + i * 3;
    const imgName = `/Im${i + 1}`;

    // Page Object
    offsets[pageObjId] = currentByteLength;
    pushText(
      `${pageObjId} 0 obj\n` +
        `<< /Type /Page /Parent 2 0 R /MediaBox [ 0 0 ${a4LandscapeWidthPt} ${a4LandscapeHeightPt} ] ` +
        `/Resources << /XObject << ${imgName} ${imageObjId} 0 R >> >> ` +
        `/Contents ${contentObjId} 0 R >>\n` +
        `endobj\n`
    );

    // Content Stream Object (draws the image across the full A4 Landscape page)
    const contentStream = `q\n${a4LandscapeWidthPt} 0 0 ${a4LandscapeHeightPt} 0 0 cm\n${imgName} Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);
    offsets[contentObjId] = currentByteLength;
    pushText(`${contentObjId} 0 obj\n<< /Length ${contentBytes.byteLength} >>\nstream\n`);
    pushBytes(contentBytes);
    pushText(`\nendstream\nendobj\n`);

    // Image XObject (DCTDecode JPEG)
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

  // Cross-Reference Table (xref)
  const xrefOffset = currentByteLength;
  pushText(`xref\n0 ${totalObjects + 1}\n`);
  pushText(`0000000000 65535 f \n`);
  for (let objId = 1; objId <= totalObjects; objId++) {
    const offStr = String(offsets[objId] || 0).padStart(10, '0');
    pushText(`${offStr} 00000 n \n`);
  }

  // Trailer
  pushText(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}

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
 * Strictly keeps only English numbers (0-9) for Roll No., auto-converting Burmese numerals (၀-၉).
 */
function sanitizeEnglishRollNo(value: string): string {
  return normalizeMyanmarDigits(value || '').replace(/[^0-9]/g, '');
}

const EMPTY_LOCATION_VALUE: MyanmarLocationValue = {
  regionSelection: '',
  manualRegion: '',
  townshipSelection: '',
  manualTownship: '',
};

function locationValueFromRecord(rec?: BookDeliveryRecord | null): MyanmarLocationValue {
  if (!rec?.region || !rec.region.trim()) {
    return { ...EMPTY_LOCATION_VALUE };
  }
  const matchedDiv = findDivisionByNameOrCode(rec.region);
  if (matchedDiv) {
    const rawTownship = (rec.township || '').trim();
    const matchedTownship = rawTownship
      ? matchedDiv.townships.find(
          (t) => t.mm === rawTownship || t.en.toLowerCase() === rawTownship.toLowerCase()
        )
      : undefined;
    return {
      regionSelection: matchedDiv.mm,
      manualRegion: '',
      townshipSelection: matchedTownship
        ? matchedTownship.mm
        : rawTownship
        ? OTHER_TOWNSHIP_MM
        : '',
      manualTownship: matchedTownship ? '' : rawTownship,
    };
  }
  return {
    regionSelection: ABROAD_OTHER_DIVISION_MM,
    manualRegion: rec.region.trim(),
    townshipSelection: '',
    manualTownship: (rec.township || '').trim(),
  };
}

function resolveLocationOutput(loc: MyanmarLocationValue): {
  region: string;
  township: string;
  isAbroad: boolean;
} {
  const isAbroad = loc.regionSelection === ABROAD_OTHER_DIVISION_MM;
  const region = isAbroad ? loc.manualRegion.trim() : loc.regionSelection.trim();
  const township = isAbroad
    ? loc.manualTownship.trim()
    : loc.townshipSelection === OTHER_TOWNSHIP_MM
    ? loc.manualTownship.trim()
    : loc.townshipSelection.trim();
  return { region, township, isAbroad };
}

/**
 * Word-wraps Burmese & English text across lines to fit `maxWidth` on a 2D Canvas
 * without truncating unless `truncateMaxLines` is explicitly set.
 */
function wrapCanvasTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  firstLineMaxWidth: number,
  otherLinesMaxWidth: number
): string[] {
  const rawLines = (text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (rawLines.length === 0) return [''];

  const wrapped: string[] = [];
  const getLimitForCurrentLine = () =>
    wrapped.length === 0 ? firstLineMaxWidth : otherLinesMaxWidth;

  for (const rawLine of rawLines) {
    if (ctx.measureText(rawLine).width <= getLimitForCurrentLine()) {
      wrapped.push(rawLine);
      continue;
    }
    const tokens = rawLine.split(/(\s+|၊\s*|။\s*|,\s*|\/|-)/).filter(Boolean);
    let currentLine = '';

    for (const token of tokens) {
      const limit = getLimitForCurrentLine();
      const candidate = currentLine ? currentLine + token : token;
      if (ctx.measureText(candidate).width <= limit) {
        currentLine = candidate;
      } else {
        if (currentLine.trim()) {
          wrapped.push(currentLine.trim());
          currentLine = '';
        }
        const nextLimit = getLimitForCurrentLine();
        const trimmedToken = token.trimStart();
        if (ctx.measureText(trimmedToken).width > nextLimit) {
          let charBuf = '';
          for (const ch of Array.from(trimmedToken)) {
            const charLimit = getLimitForCurrentLine();
            if (ctx.measureText(charBuf + ch).width <= charLimit) {
              charBuf += ch;
            } else {
              if (charBuf) wrapped.push(charBuf);
              charBuf = ch;
            }
          }
          currentLine = charBuf;
        } else {
          currentLine = trimmedToken;
        }
      }
    }
    if (currentLine.trim()) {
      wrapped.push(currentLine.trim());
    }
  }

  return wrapped.length > 0 ? wrapped : [''];
}

/**
 * Draws a single line of text that automatically scales down its font size
 * (between `maxFontPx` and `minFontPx`) and applies canvas `maxWidth` clamping
 * so the entire text always fits `maxWidth` ကွက်တိ with zero clipping.
 */
function drawAutoFitSingleLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  options: {
    fontWeight?: string | number;
    fontFamily: string;
    maxFontPx: number;
    minFontPx: number;
    color?: string;
    align?: CanvasTextAlign;
  }
) {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean || maxWidth <= 4) return;

  const weight = options.fontWeight ?? 800;
  let fontPx = options.maxFontPx;
  const minPx = Math.max(6, options.minFontPx);

  ctx.save();
  ctx.fillStyle = options.color || '#0f172a';
  ctx.textAlign = options.align || 'left';
  ctx.textBaseline = 'alphabetic';

  while (fontPx > minPx) {
    ctx.font = `${weight} ${fontPx.toFixed(1)}px ${options.fontFamily}`;
    if (ctx.measureText(clean).width <= maxWidth) {
      break;
    }
    fontPx -= 0.5;
  }

  ctx.font = `${weight} ${Math.max(minPx, fontPx).toFixed(1)}px ${options.fontFamily}`;
  ctx.fillText(clean, x, y, maxWidth);
  ctx.restore();
}

/**
 * Draws a multi-line Address block that starts right beside the `Address:` label on Line 1
 * and flows across the full column width on subsequent lines, automatically scaling
 * font size & line height so 100% of the address fits inside `[startY, maxBottomY]` ကွက်တိ.
 */
function drawAutoFitAddressBlock(
  ctx: CanvasRenderingContext2D,
  addressText: string,
  labelX: number,
  firstLineX: number,
  rightLimitX: number,
  startY: number,
  maxBottomY: number,
  s: number
) {
  const clean = (addressText || '').trim();
  if (!clean) return;

  const fontFamily =
    '"Padauk", "Myanmar Text", "Pyidaungsu", "Plus Jakarta Sans", sans-serif';
  const firstLineMaxW = Math.max(30 * s, rightLimitX - firstLineX);
  const fullLineMaxW = Math.max(50 * s, rightLimitX - labelX);
  const availableHeight = Math.max(20 * s, maxBottomY - startY);

  let chosenFontPx = 12.8 * s;
  const minFontPx = 7.5 * s;
  let chosenLines: string[] = [clean];
  let chosenLineGap = 16.5 * s;

  for (let fontPx = 12.8 * s; fontPx >= minFontPx; fontPx -= 0.4 * s) {
    ctx.font = `700 ${fontPx.toFixed(1)}px ${fontFamily}`;
    const lines = wrapCanvasTextLines(ctx, clean, firstLineMaxW, fullLineMaxW);
    const lineGap = Math.max(fontPx * 1.28, 10.5 * s);
    const totalNeededHeight = (lines.length - 1) * lineGap;

    chosenFontPx = fontPx;
    chosenLines = lines;
    chosenLineGap = lineGap;

    if (totalNeededHeight <= availableHeight) {
      break;
    }
  }

  ctx.save();
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 ${chosenFontPx.toFixed(1)}px ${fontFamily}`;

  // If even at minimum font size there are more lines than vertical slots, merge trailing lines
  // and clamp horizontally so not a single word is dropped.
  const maxLinesAllowed = Math.max(1, Math.floor(availableHeight / chosenLineGap) + 1);
  let renderLines = chosenLines;
  if (renderLines.length > maxLinesAllowed) {
    const head = renderLines.slice(0, maxLinesAllowed - 1);
    const tail = renderLines.slice(maxLinesAllowed - 1).join(' ');
    renderLines = [...head, tail];
  }

  renderLines.forEach((ln, idx) => {
    const drawX = idx === 0 ? firstLineX : labelX;
    const drawMaxW = idx === 0 ? firstLineMaxW : fullLineMaxW;
    const drawY = startY + idx * chosenLineGap;
    ctx.fillText(ln, drawX, drawY, drawMaxW);
  });

  ctx.restore();
}

/**
 * Draws a single SwanArh Academy Book Delivery Slip onto a 2D Canvas rectangle (x, y, w, h)
 * matching the exact layout of `/assets/aistudio/image_6f500bfd.png` and auto-fitting
 * every piece of text inside the card boundaries ကွက်တိ.
 */
interface PdfSlipBatchMeta {
  batchNumber?: number;
  dateLabel?: string;
  seqNumber?: number;
}

function drawSwanArhDeliverySlipOnCanvas(
  ctx: CanvasRenderingContext2D,
  box: { x: number; y: number; w: number; h: number },
  record: BookDeliveryRecord | null,
  sender: BookDeliverySenderConfig,
  templateImg: HTMLImageElement | null,
  batchMeta?: PdfSlipBatchMeta
) {
  const { x, y, w, h } = box;
  // Base coordinate system is 498 x 360; sx and sy map horizontally and vertically across the exact quadrant
  const sx = w / 498;
  const sy = h / 360;
  const s = Math.min(sx, sy);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Crisp White Card Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, w, h);

  // Outer Card Border (ကွက်တိ Frame)
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = Math.max(1.5, 1.8 * s);
  ctx.strokeRect(x, y, w, h);

  // 1. Top-Right Circular Logo (DR. SI THU AUNG - SWANARH ACADEMY)
  const logoSize = 84 * s;
  const logoX = x + w - logoSize - 14 * sx;
  const logoY = y + 16 * sy;

  if (templateImg && templateImg.complete && templateImg.naturalWidth > 0) {
    ctx.drawImage(
      templateImg,
      LOGO_CROP_BOX.sx,
      LOGO_CROP_BOX.sy,
      LOGO_CROP_BOX.sw,
      LOGO_CROP_BOX.sh,
      logoX,
      logoY,
      logoSize,
      logoSize
    );
  } else {
    const cx = logoX + logoSize / 2;
    const cy = logoY + logoSize / 2;
    const r = logoSize / 2 - 2 * s;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2 * s;
    ctx.strokeStyle = '#1e293b';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.65, 0, Math.PI * 2);
    ctx.strokeStyle = '#16a34a';
    ctx.lineWidth = 1.5 * s;
    ctx.stroke();

    ctx.fillStyle = '#dc2626';
    ctx.font = `800 ${Math.round(8.5 * s)}px "Georgia", serif`;
    ctx.textAlign = 'center';
    ctx.fillText('DR. SI THU AUNG', cx, cy - r * 0.72);

    ctx.fillStyle = '#15803d';
    ctx.font = `700 ${Math.round(7.5 * s)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('SWANARH ACADEMY', cx, cy + r * 0.82);
    ctx.restore();
  }

  // 2. Bottom-Left Classroom Cartoon Illustration
  const illusW = 212 * sx;
  const illusH = 166 * sy;
  const illusX = x + 32 * sx;
  const illusY = y + h - illusH - 12 * sy;

  if (templateImg && templateImg.complete && templateImg.naturalWidth > 0) {
    ctx.drawImage(
      templateImg,
      ILLUSTRATION_CROP_BOX.sx,
      ILLUSTRATION_CROP_BOX.sy,
      ILLUSTRATION_CROP_BOX.sw,
      ILLUSTRATION_CROP_BOX.sh,
      illusX,
      illusY,
      illusW,
      illusH
    );
  }

  // 3. Vertical Black Divider Line between From and Roll No.
  const divX = x + 259 * sx;

  // 4. Top-Left "From" Section (Auto-fitted before divX)
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  const fromMaxRightX = divX - 8 * sx;

  // "From"
  ctx.font = `800 ${Math.round(17 * s)}px "Georgia", "Times New Roman", serif`;
  ctx.fillText('From', x + 18 * sx, y + 38 * sy);

  // "SwanArh Academy"
  drawAutoFitSingleLine(
    ctx,
    sender.academyName || 'SwanArh Academy',
    x + 56 * sx,
    y + 63 * sy,
    fromMaxRightX - (x + 56 * sx),
    {
      fontWeight: 800,
      fontFamily: '"Georgia", "Times New Roman", "Padauk", serif',
      maxFontPx: 16 * s,
      minFontPx: 10 * s,
    }
  );

  // Sender Address Lines (Auto-fitted Burmese bold)
  const addrLines =
    sender.addressLines && sender.addressLines.length > 0
      ? sender.addressLines
      : [
          'အမှတ် (၄၆၀)၊ ဗိုလ်လက်ျာလမ်း၊',
          'ရန်အောင် (၁) ရပ်ကွက်၊ ပျဉ်းမနားမြို့၊',
          'နေပြည်တော်။',
        ];
  let addrY = y + 88 * sy;
  addrLines.slice(0, 3).forEach((line) => {
    drawAutoFitSingleLine(
      ctx,
      line,
      x + 58 * sx,
      addrY,
      fromMaxRightX - (x + 58 * sx),
      {
        fontWeight: 700,
        fontFamily: '"Padauk", "Myanmar Text", "Pyidaungsu", "Plus Jakarta Sans", sans-serif',
        maxFontPx: 13.5 * s,
        minFontPx: 8.5 * s,
      }
    );
    addrY += 23 * sy;
  });

  // Phone Icon Circle + Sender Phone Numbers (Auto-fitted)
  const phoneRowY = y + 154 * sy;
  const phoneIconCx = x + 44 * sx;
  const phoneIconCy = phoneRowY - 5 * sy;
  const phoneIconR = 8.5 * s;

  ctx.save();
  ctx.beginPath();
  ctx.arc(phoneIconCx, phoneIconCy, phoneIconR, 0, Math.PI * 2);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.6 * s;
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 ${Math.round(10 * s)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('✆', phoneIconCx, phoneIconCy + 0.5 * sy);
  ctx.restore();

  drawAutoFitSingleLine(
    ctx,
    sender.phones || '09-428121183, 09-969012234',
    x + 57 * sx,
    phoneRowY,
    fromMaxRightX - (x + 57 * sx),
    {
      fontWeight: 800,
      fontFamily: '"Georgia", "Times New Roman", serif',
      maxFontPx: 13.5 * s,
      minFontPx: 8.5 * s,
    }
  );

  // Draw the Vertical Black Divider Line
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(divX, y + 66 * sy);
  ctx.lineTo(divX, y + 157 * sy);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = Math.max(1.8, 2.2 * s);
  ctx.stroke();
  ctx.restore();

  // Optional Batch & Sequential Dispatch Tag (placed safely above Roll No. without overlapping Logo or Divider)
  if (record && batchMeta) {
    const tagParts: string[] = [];
    if (batchMeta.batchNumber && batchMeta.batchNumber > 0) {
      tagParts.push(`Batch #${batchMeta.batchNumber}`);
    }
    if (batchMeta.dateLabel) {
      tagParts.push(batchMeta.dateLabel);
    }
    if (batchMeta.seqNumber && batchMeta.seqNumber > 0) {
      tagParts.push(`#${batchMeta.seqNumber}`);
    }
    if (tagParts.length > 0) {
      const batchTagX = x + 268 * sx;
      const batchTagMaxW = Math.max(40 * sx, logoX - batchTagX - 6 * sx);
      drawAutoFitSingleLine(ctx, tagParts.join(' · '), batchTagX, y + 32 * sy, batchTagMaxW, {
        fontWeight: 700,
        fontFamily: '"Plus Jakarta Sans", sans-serif',
        maxFontPx: 10.5 * s,
        minFontPx: 7 * s,
        color: '#475569',
      });
    }
  }

  // 5. "Roll No. (   2   )" — Auto-fitted between parentheses
  const rollY = y + 100 * sy;
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 ${Math.round(14 * s)}px "Georgia", "Times New Roman", serif`;
  ctx.textAlign = 'left';
  ctx.fillText('Roll No. (', x + 274 * sx, rollY);

  const openParenEndX = x + 344 * sx;
  const closeParenX = x + 384 * sx;
  const rollSlotCenterX = (openParenEndX + closeParenX) / 2;
  const rollSlotMaxW = Math.max(20 * sx, closeParenX - openParenEndX - 4 * sx);

  const rollValue = sanitizeEnglishRollNo(record?.rollNo || '');
  if (rollValue) {
    drawAutoFitSingleLine(ctx, rollValue, rollSlotCenterX, rollY + 1 * sy, rollSlotMaxW, {
      fontWeight: 800,
      fontFamily: '"Georgia", "Times New Roman", "Plus Jakarta Sans", serif',
      maxFontPx: 18.5 * s,
      minFontPx: 9 * s,
      align: 'center',
    });
  }

  ctx.fillStyle = '#0f172a';
  ctx.font = `800 ${Math.round(14 * s)}px "Georgia", "Times New Roman", serif`;
  ctx.textAlign = 'left';
  ctx.fillText(')', closeParenX, rollY);

  // 6. Bottom-Right "To" Section — All fields auto-fitted inside [x + 266*sx, x + w - 10*sx]
  const toBaseX = x + 266 * sx;
  const labelX = x + 280 * sx;
  const rightLimitX = x + w - 10 * sx;

  // "To"
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 ${Math.round(16.5 * s)}px "Georgia", "Times New Roman", serif`;
  ctx.fillText('To', toBaseX, y + 178 * sy);

  // "Name:"
  const nameY = y + 202 * sy;
  const nameLabel = 'Name:';
  ctx.fillStyle = '#334155';
  ctx.font = `700 ${Math.round(14 * s)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(nameLabel, labelX, nameY);
  const nameValX = labelX + ctx.measureText(nameLabel).width + 6 * sx;

  if (record?.studentName) {
    drawAutoFitSingleLine(
      ctx,
      record.studentName,
      nameValX,
      nameY,
      rightLimitX - nameValX,
      {
        fontWeight: 800,
        fontFamily:
          '"Padauk", "Myanmar Text", "Pyidaungsu", "Plus Jakarta Sans", sans-serif',
        maxFontPx: 14 * s,
        minFontPx: 8.5 * s,
      }
    );
  }

  // "Address:" — Auto-fits multi-line Burmese/English address inside [y + 225*sy, y + 294*sy]
  const addrLabelY = y + 225 * sy;
  const addrLabel = 'Address:';
  ctx.fillStyle = '#334155';
  ctx.font = `700 ${Math.round(14 * s)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(addrLabel, labelX, addrLabelY);
  const addrFirstLineX = labelX + ctx.measureText(addrLabel).width + 6 * sx;

  if (record?.address) {
    drawAutoFitAddressBlock(
      ctx,
      record.address,
      labelX,
      addrFirstLineX,
      rightLimitX,
      addrLabelY,
      y + 294 * sy,
      s
    );
  }

  // "Ph No." — Auto-fits single or multiple phone numbers
  const phY = y + 315 * sy;
  const phLabel = 'Ph No.';
  ctx.fillStyle = '#334155';
  ctx.font = `700 ${Math.round(14 * s)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(phLabel, labelX, phY);
  const phValX = labelX + ctx.measureText(phLabel).width + 6 * sx;

  if (record?.phone) {
    drawAutoFitSingleLine(ctx, record.phone, phValX, phY, rightLimitX - phValX, {
      fontWeight: 800,
      fontFamily: '"Georgia", "Plus Jakarta Sans", sans-serif',
      maxFontPx: 14 * s,
      minFontPx: 8.5 * s,
    });
  }

  // "ပို့ဆောင်ရေး:" — Auto-fits "Royal Express" or "ကိုယ်တိုင်လာရောက်ယူမည်" cleanly on one line
  const deliveryY = y + 340 * sy;
  const deliveryLabel = 'ပို့ဆောင်ရေး:';
  ctx.fillStyle = '#334155';
  ctx.font = `700 ${Math.round(13 * s)}px "Padauk", "Myanmar Text", "Pyidaungsu", "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(deliveryLabel, labelX, deliveryY);

  const deliveryMethodText = (record?.note || '').trim() || 'Royal Express';
  const deliveryValX = labelX + ctx.measureText(deliveryLabel).width + 6 * sx;
  drawAutoFitSingleLine(
    ctx,
    deliveryMethodText,
    deliveryValX,
    deliveryY,
    rightLimitX - deliveryValX,
    {
      fontWeight: 800,
      fontFamily:
        '"Padauk", "Myanmar Text", "Pyidaungsu", "Plus Jakarta Sans", sans-serif',
      maxFontPx: 13 * s,
      minFontPx: 8.5 * s,
    }
  );

  ctx.restore();
}

/**
 * Renders a complete A4 LANDSCAPE Page (297mm x 210mm) with 4 Student Slips fitted ကွက်တိ (2x2 Grid).
 */
function renderA4LandscapePageToCanvas(
  canvas: HTMLCanvasElement,
  pageRecords: Array<BookDeliveryRecord | null>,
  sender: BookDeliverySenderConfig,
  templateImg: HTMLImageElement | null,
  dpiScale: number = 2,
  pageBatchMeta?: { batchNumber?: number; dateLabel?: string; startIndex?: number }
) {
  // Standard A4 Landscape aspect ratio (297mm x 210mm -> 1.4142857 : 1)
  const baseW = 1169;
  const baseH = 827;
  const W = Math.round(baseW * dpiScale);
  const H = Math.round(baseH * dpiScale);

  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Crisp white A4 Landscape sheet background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // Exact ကွက်တိ 2x2 Quadrant Division on A4 Landscape (minimal safe print border = 6px * dpiScale)
  const margin = Math.round(6 * dpiScale);
  const cellW = Math.floor((W - margin * 2) / 2);
  const cellH = Math.floor((H - margin * 2) / 2);

  for (let slot = 0; slot < 4; slot++) {
    const col = slot % 2;
    const row = Math.floor(slot / 2);
    const cellX = margin + col * cellW;
    const cellY = margin + row * cellH;
    const rec = pageRecords[slot] || null;
    const slipMeta: PdfSlipBatchMeta | undefined =
      rec && pageBatchMeta
        ? {
            batchNumber: pageBatchMeta.batchNumber || rec.batchNumber,
            dateLabel: pageBatchMeta.dateLabel,
            seqNumber: (pageBatchMeta.startIndex ?? 0) + slot + 1,
          }
        : undefined;

    drawSwanArhDeliverySlipOnCanvas(
      ctx,
      { x: cellX, y: cellY, w: cellW, h: cellH },
      rec,
      sender,
      templateImg,
      slipMeta
    );
  }

  // Center Cross Cut Line across the 4 quadrants
  const midX = margin + cellW;
  const midY = margin + cellH;
  ctx.save();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = Math.max(1.5, 1.8 * dpiScale);
  ctx.beginPath();
  ctx.moveTo(midX, margin);
  ctx.lineTo(midX, margin + cellH * 2);
  ctx.moveTo(margin, midY);
  ctx.lineTo(margin + cellW * 2, midY);
  ctx.stroke();
  ctx.restore();
}

/**
 * Interactive Single Slip Preview Component (used in Student Form & Teacher Editor)
 */
const SingleSlipPreviewCanvas: React.FC<{
  record: BookDeliveryRecord;
  sender: BookDeliverySenderConfig;
  templateImg: HTMLImageElement | null;
}> = ({ record, sender, templateImg }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const W = 996;
    const H = 720;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawSwanArhDeliverySlipOnCanvas(ctx, { x: 0, y: 0, w: W, h: H }, record, sender, templateImg);
  }, [record, sender, templateImg]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-auto rounded-2xl shadow-md border border-slate-300 dark:border-slate-700 bg-white"
    />
  );
};

type LogisticsStageTab = 'no_address' | 'ready' | 'shipped' | 'received';

interface BatchHistorySummary {
  batchNumber: number; // 0 = legacy unbatched shipped/received records
  records: BookDeliveryRecord[];
  totalCount: number;
  shippedCount: number;
  receivedCount: number;
  shippedAtLabel: string;
  shippingNote: string;
}

function formatTodayShortLabel(): string {
  try {
    return new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export const BookDeliveryView: React.FC<BookDeliveryViewProps> = ({
  course,
  currentUser,
  onRefresh,
}) => {
  const isInstructor = currentUser.role === 'admin' || currentUser.role === 'co_admin';
  const [refreshTick, setRefreshTick] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [templateImg, setTemplateImg] = useState<HTMLImageElement | null>(null);

  // Load SwanArh slip template image asset once for exact Logo + Classroom Illustration rendering
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setTemplateImg(img);
    img.src = SWANARH_SLIP_TEMPLATE_ASSET;
  }, []);

  // Cloud Sync on open & live realtime updates
  useEffect(() => {
    let mounted = true;
    ClassroomDB.syncBookDeliveriesFromCloud(true).then((changed) => {
      if (mounted && changed) {
        setRefreshTick((t) => t + 1);
        onRefresh();
      }
    });
    const handleRealtimeSync = () => {
      if (mounted) {
        setRefreshTick((t) => t + 1);
      }
    };
    window.addEventListener('classroom-realtime-sync', handleRealtimeSync);
    return () => {
      mounted = false;
      window.removeEventListener('classroom-realtime-sync', handleRealtimeSync);
    };
  }, [course.id]);

  const senderConfig = useMemo(
    () => ClassroomDB.getBookDeliverySenderConfig(),
    [refreshTick]
  );

  const allCourseDeliveries = useMemo(
    () => ClassroomDB.getBookDeliveries(course.id),
    [course.id, refreshTick]
  );

  const myStudentDelivery = useMemo(
    () => ClassroomDB.getStudentBookDelivery(course.id, currentUser.id),
    [course.id, currentUser.id, refreshTick]
  );

  const nextBatchNumber = useMemo(
    () => ClassroomDB.getNextBookDeliveryBatchNumber(course.id),
    [course.id, allCourseDeliveries]
  );

  // Student Self-Service Form State (Structured & Strictly Validated)
  const [studentRollNo, setStudentRollNo] = useState(() =>
    sanitizeEnglishRollNo(myStudentDelivery?.rollNo || '')
  );
  const [studentName, setStudentName] = useState(
    () => myStudentDelivery?.studentName || currentUser.name || ''
  );
  const [studentLocation, setStudentLocation] = useState<MyanmarLocationValue>(() =>
    locationValueFromRecord(myStudentDelivery)
  );
  const [studentStreetAddress, setStudentStreetAddress] = useState(
    () =>
      myStudentDelivery?.streetAddress ||
      (myStudentDelivery?.region ? '' : myStudentDelivery?.address || currentUser.address || '')
  );
  const [studentPhone, setStudentPhone] = useState(() =>
    normalizeMyanmarDigits(myStudentDelivery?.phone || currentUser.phone || '')
  );
  const [studentNote, setStudentNote] = useState(() => myStudentDelivery?.note || '');
  const [touchedFields, setTouchedFields] = useState<{
    roll?: boolean;
    name?: boolean;
    phone?: boolean;
    street?: boolean;
    location?: boolean;
  }>({});
  const [showConfirmSubmitModal, setShowConfirmSubmitModal] = useState(false);
  const [confirmCheckboxChecked, setConfirmCheckboxChecked] = useState(false);
  const [isSubmittingStudentAddress, setIsSubmittingStudentAddress] = useState(false);
  const [studentSavedBanner, setStudentSavedBanner] = useState<string | null>(null);
  const [studentConfirmReceivedOpen, setStudentConfirmReceivedOpen] = useState(false);

  useEffect(() => {
    if (myStudentDelivery) {
      setStudentRollNo(sanitizeEnglishRollNo(myStudentDelivery.rollNo || ''));
      setStudentName(myStudentDelivery.studentName || currentUser.name || '');
      setStudentLocation(locationValueFromRecord(myStudentDelivery));
      setStudentStreetAddress(
        myStudentDelivery.streetAddress ||
          (myStudentDelivery.region ? '' : myStudentDelivery.address || '')
      );
      setStudentPhone(normalizeMyanmarDigits(myStudentDelivery.phone || currentUser.phone || ''));
      setStudentNote(myStudentDelivery.note || '');
    }
  }, [myStudentDelivery?.id, myStudentDelivery?.updatedAtMs, myStudentDelivery?.editUnlocked]);

  // Real-time Student Validation (Part 2: All Fields Strictly Mandatory)
  const studentValidation = useMemo(() => {
    const resolvedLoc = resolveLocationOutput(studentLocation);
    const cleanRoll = sanitizeEnglishRollNo(studentRollNo);
    const cleanName = studentName.trim();
    const phoneResult = validateMyanmarPhone(studentPhone, resolvedLoc.isAbroad);
    const cleanStreet = studentStreetAddress.trim();
    const cleanDelivery = studentNote.trim();

    const rollValid = cleanRoll.length > 0;
    const nameValid = cleanName.length > 0;
    const regionValid = resolvedLoc.region.length > 0;
    const townshipValid = resolvedLoc.township.length > 0;
    const streetValid = cleanStreet.length >= 10;
    const deliveryValid = cleanDelivery.length > 0;

    const missingFields: string[] = [];
    if (!rollValid) missingFields.push('Roll No.');
    if (!nameValid) missingFields.push('အမည်');
    if (!phoneResult.valid) missingFields.push('ဖုန်းနံပါတ်');
    if (!regionValid) missingFields.push(resolvedLoc.isAbroad ? 'နိုင်ငံ / ဒေသ' : 'တိုင်း / ပြည်နယ်');
    if (!townshipValid) missingFields.push('မြို့နယ်');
    if (!streetValid) missingFields.push('လိပ်စာအပြည့်အစုံ');
    if (!deliveryValid) missingFields.push('ပို့ဆောင်ရေး');

    const fullAddress = formatStructuredAddress({
      streetAddress: cleanStreet,
      township: resolvedLoc.township,
      region: resolvedLoc.region,
    });

    return {
      isValid: missingFields.length === 0,
      missingFields,
      cleanRoll,
      cleanName,
      phoneResult,
      resolvedLoc,
      cleanStreet,
      cleanDelivery,
      fullAddress,
      rollValid,
      nameValid,
      regionValid,
      townshipValid,
      streetValid,
      deliveryValid,
    };
  }, [
    studentRollNo,
    studentName,
    studentPhone,
    studentLocation,
    studentStreetAddress,
    studentNote,
  ]);

  // Instructor 4-Stage Pipeline, Region Filter & Dual-Format Batch PDF State
  const [activeStage, setActiveStage] = useState<LogisticsStageTab>('ready');
  const [activeBatchFilter, setActiveBatchFilter] = useState<number | null>(null);
  const [regionFilter, setRegionFilter] = useState<string>('');
  const [pdfLayout, setPdfLayout] = useState<BookDeliveryPdfLayout>('sticker_2x4');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [previewPageIdx, setPreviewPageIdx] = useState(0);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [adminToast, setAdminToast] = useState<string | null>(null);

  // Batch Dispatch Confirmation Modal (shown right after printing Ready to Ship PDF)
  const [pendingBatchConfirm, setPendingBatchConfirm] = useState<{
    recordIds: string[];
    studentCount: number;
    pageCount: number;
    batchNumber: number;
    shippingNote: string;
  } | null>(null);

  // Instructor Modals
  const [editingRecord, setEditingRecord] = useState<
    BookDeliveryRecord | 'new' | { prefillStudent: User } | null
  >(null);
  const [showBulkPasteModal, setShowBulkPasteModal] = useState(false);
  const [showSenderSettingsModal, setShowSenderSettingsModal] = useState(false);
  const [deleteConfirmRecord, setDeleteConfirmRecord] = useState<BookDeliveryRecord | null>(null);

  const a4PreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Enrolled students vs submitted addresses (Stage 1: No Address)
  const enrolledCourseStudents = useMemo(() => {
    const allUsers = ClassroomDB.getAllUsers();
    const enrolledSet = new Set(course.enrolledStudentIds || []);
    return allUsers
      .filter((u) => u.role === 'student' && enrolledSet.has(u.id))
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [course.enrolledStudentIds, refreshTick]);

  const submittedStudentIdSet = useMemo(() => {
    const set = new Set<string>();
    allCourseDeliveries.forEach((rec) => {
      if (rec.studentId) set.add(rec.studentId);
    });
    return set;
  }, [allCourseDeliveries]);

  const noAddressStudents = useMemo(
    () => enrolledCourseStudents.filter((stu) => !submittedStudentIdSet.has(stu.id)),
    [enrolledCourseStudents, submittedStudentIdSet]
  );

  // Stage 2: Ready to Ship (pending + legacy printed)
  const readyRecords = useMemo(
    () =>
      allCourseDeliveries.filter(
        (r) => r.status === 'pending' || r.status === 'printed'
      ),
    [allCourseDeliveries]
  );

  // Stage 3: Shipped / In Transit
  const shippedRecords = useMemo(
    () => allCourseDeliveries.filter((r) => r.status === 'shipped'),
    [allCourseDeliveries]
  );

  // Stage 4: Received
  const receivedRecords = useMemo(
    () => allCourseDeliveries.filter((r) => r.status === 'received'),
    [allCourseDeliveries]
  );

  // Batch History (grouped across all dispatched records: shipped + received)
  const batchSummaries = useMemo<BatchHistorySummary[]>(() => {
    const map = new Map<number, BookDeliveryRecord[]>();
    allCourseDeliveries.forEach((rec) => {
      if (rec.status !== 'shipped' && rec.status !== 'received') return;
      const bNum = typeof rec.batchNumber === 'number' && rec.batchNumber > 0 ? rec.batchNumber : 0;
      const list = map.get(bNum) || [];
      list.push(rec);
      map.set(bNum, list);
    });

    const summaries: BatchHistorySummary[] = [];
    map.forEach((records, batchNumber) => {
      const receivedInBatch = records.filter((r) => r.status === 'received').length;
      const shippedOnly = records.filter((r) => r.status === 'shipped').length;
      const sampleWithDate = records.find((r) => r.shippedAt) || records[0];
      const sampleWithNote = records.find((r) => r.shippingNote && r.shippingNote.trim());
      summaries.push({
        batchNumber,
        records,
        totalCount: records.length,
        shippedCount: shippedOnly,
        receivedCount: receivedInBatch,
        shippedAtLabel: sampleWithDate ? formatShortShippedDate(sampleWithDate) : '-',
        shippingNote: sampleWithNote?.shippingNote?.trim() || '',
      });
    });

    // Sort numbered batches descending (Batch #3, #2, #1), legacy unbatched (0) last
    summaries.sort((a, b) => {
      if (a.batchNumber === 0) return 1;
      if (b.batchNumber === 0) return -1;
      return b.batchNumber - a.batchNumber;
    });

    return summaries;
  }, [allCourseDeliveries]);

  // Region/State counts for active stage (supports both structured & legacy free-text records)
  const activeStageRegionCounts = useMemo(() => {
    const baseList =
      activeStage === 'ready'
        ? readyRecords
        : activeStage === 'shipped'
        ? shippedRecords
        : activeStage === 'received'
        ? receivedRecords
        : [];
    const counts = new Map<string, number>();
    baseList.forEach((rec) => {
      const inferred = inferRegionFromRecord(rec) || 'အခြား / မသတ်မှတ်ရသေး';
      counts.set(inferred, (counts.get(inferred) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [activeStage, readyRecords, shippedRecords, receivedRecords]);

  // Filtered No Address Students
  const filteredNoAddressStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return noAddressStudents;
    return noAddressStudents.filter((stu) => {
      const hay = `${stu.name || ''} ${stu.username || ''} ${stu.phone || ''} ${stu.address || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [noAddressStudents, searchQuery]);

  // Filtered Records for Active Stage (ready | shipped | received)
  const filteredRecords = useMemo(() => {
    if (activeStage === 'no_address') return [];
    const baseList =
      activeStage === 'ready'
        ? readyRecords
        : activeStage === 'shipped'
        ? shippedRecords
        : receivedRecords;

    const q = searchQuery.trim().toLowerCase();
    return baseList.filter((rec) => {
      if (activeStage === 'shipped' && activeBatchFilter !== null) {
        const recBatch =
          typeof rec.batchNumber === 'number' && rec.batchNumber > 0 ? rec.batchNumber : 0;
        if (recBatch !== activeBatchFilter) return false;
      }
      if (regionFilter) {
        const inferred = inferRegionFromRecord(rec) || 'အခြား / မသတ်မှတ်ရသေး';
        if (inferred !== regionFilter) return false;
      }
      if (q) {
        const batchStr = rec.batchNumber ? `batch #${rec.batchNumber} batch ${rec.batchNumber}` : '';
        const hay = `${rec.rollNo} ${rec.studentName} ${rec.region || ''} ${rec.township || ''} ${rec.address} ${rec.phone} ${rec.note || ''} ${rec.shippingNote || ''} ${batchStr}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    activeStage,
    readyRecords,
    shippedRecords,
    receivedRecords,
    activeBatchFilter,
    regionFilter,
    searchQuery,
  ]);

  // Selected IDs scoped to currently visible stage records
  const selectedIdsInCurrentStage = useMemo(() => {
    const visibleSet = new Set(filteredRecords.map((r) => r.id));
    return selectedIds.filter((id) => visibleSet.has(id));
  }, [selectedIds, filteredRecords]);

  // Records shown in Live A4 Preview: if Ready tab has selected checkboxes, preview selected; otherwise filteredRecords
  const previewRecords = useMemo(() => {
    if (activeStage === 'ready' && selectedIdsInCurrentStage.length > 0) {
      const selSet = new Set(selectedIdsInCurrentStage);
      return filteredRecords.filter((r) => selSet.has(r.id));
    }
    return filteredRecords;
  }, [activeStage, filteredRecords, selectedIdsInCurrentStage]);

  const itemsPerPage =
    pdfLayout === 'sticker_2x4' ? 8 : pdfLayout === 'table_a4' ? TABLE_ROWS_PER_PAGE : 4;

  // Chunk into A4 Pages according to selected PDF layout (8 for Sticker 2x4, 16 for Table A4, 4 for Official Slip 2x2)
  const a4Pages = useMemo(() => {
    const pages: Array<Array<BookDeliveryRecord | null>> = [];
    if (previewRecords.length === 0) {
      pages.push(
        pdfLayout === 'table_a4'
          ? []
          : Array.from({ length: itemsPerPage }, () => null)
      );
      return pages;
    }
    for (let i = 0; i < previewRecords.length; i += itemsPerPage) {
      const slice: Array<BookDeliveryRecord | null> = previewRecords.slice(i, i + itemsPerPage);
      if (pdfLayout !== 'table_a4') {
        while (slice.length < itemsPerPage) {
          slice.push(null);
        }
      }
      pages.push(slice);
    }
    return pages;
  }, [previewRecords, pdfLayout, itemsPerPage]);

  useEffect(() => {
    if (previewPageIdx >= a4Pages.length) {
      setPreviewPageIdx(Math.max(0, a4Pages.length - 1));
    }
  }, [a4Pages.length, previewPageIdx]);

  // Render Live A4 Preview Canvas for Instructor (Sticker 2x4, Table A4, or Official Slip 2x2)
  useEffect(() => {
    if (!isInstructor || activeStage === 'no_address' || !a4PreviewCanvasRef.current) return;
    const currentPageRecords = a4Pages[previewPageIdx] || [];
    const previewBatchNumber =
      activeStage === 'ready'
        ? nextBatchNumber
        : activeBatchFilter && activeBatchFilter > 0
        ? activeBatchFilter
        : currentPageRecords.find((r) => r?.batchNumber)?.batchNumber;
    const courseLabel = course.title || course.code || 'Course';

    if (pdfLayout === 'sticker_2x4') {
      renderA4Sticker2x4PageToCanvas(
        a4PreviewCanvasRef.current,
        currentPageRecords,
        senderConfig,
        courseLabel,
        1.4,
        previewRecords.length > 0
          ? {
              batchNumber: previewBatchNumber,
              dateLabel: formatTodayShortLabel(),
              startIndex: previewPageIdx * 8,
            }
          : undefined
      );
    } else if (pdfLayout === 'table_a4') {
      const nonNullRecords = currentPageRecords.filter((r): r is BookDeliveryRecord => Boolean(r));
      renderA4TableListPageToCanvas(
        a4PreviewCanvasRef.current,
        nonNullRecords,
        senderConfig,
        courseLabel,
        1.4,
        {
          batchNumber: previewBatchNumber,
          dateLabel: formatTodayShortLabel(),
          startIndex: previewPageIdx * TABLE_ROWS_PER_PAGE,
          pageNumber: previewPageIdx + 1,
          totalPages: a4Pages.length,
          totalStudents: previewRecords.length,
        }
      );
    } else {
      renderA4LandscapePageToCanvas(
        a4PreviewCanvasRef.current,
        currentPageRecords,
        senderConfig,
        templateImg,
        1.5,
        previewRecords.length > 0
          ? {
              batchNumber: previewBatchNumber,
              dateLabel: formatTodayShortLabel(),
              startIndex: previewPageIdx * 4,
            }
          : undefined
      );
    }
  }, [
    isInstructor,
    activeStage,
    pdfLayout,
    a4Pages,
    previewPageIdx,
    senderConfig,
    templateImg,
    nextBatchNumber,
    activeBatchFilter,
    previewRecords.length,
    course.title,
    course.code,
  ]);

  const showAdminFeedback = (msg: string) => {
    setAdminToast(msg);
    setTimeout(() => setAdminToast(null), 5000);
  };

  const handleManualCloudSync = async () => {
    setIsSyncing(true);
    try {
      await ClassroomDB.syncBookDeliveriesFromCloud(true);
      setRefreshTick((t) => t + 1);
      onRefresh();
    } finally {
      setIsSyncing(false);
    }
  };

  /**
   * Core Multi-Format Batch PDF Generator & Downloader.
   * Supports:
   * - 'sticker_2x4' (A4 Portrait 2x4 = 8 cards/page with dashed cut lines)
   * - 'table_a4' (A4 Portrait courier handoff sign-off checklist)
   * - 'official_slip_2x2' (SwanArh A4 Landscape 4-up Official Parcel Slip)
   */
  const generateAndDownloadBatchPdf = async (
    recordsToExport: BookDeliveryRecord[],
    options: {
      batchNumber?: number;
      dateLabel?: string;
      fileTag?: string;
      openMarkShippedModal?: boolean;
      layoutOverride?: BookDeliveryPdfLayout;
    }
  ) => {
    if (isGeneratingPdf || recordsToExport.length === 0) return;
    setIsGeneratingPdf(true);

    try {
      await new Promise((r) => setTimeout(r, 40));

      const chosenLayout: BookDeliveryPdfLayout = options.layoutOverride || pdfLayout;
      const dateLabel = options.dateLabel || formatTodayShortLabel();
      let generatedPageCount = 1;

      if (chosenLayout === 'sticker_2x4' || chosenLayout === 'table_a4') {
        const res = await generatePortraitBookDeliveryPdf(
          chosenLayout,
          recordsToExport,
          senderConfig,
          course.code || 'Course',
          course.title || course.code || 'Course',
          {
            batchNumber: options.batchNumber,
            dateLabel,
            fileTag: options.fileTag,
          }
        );
        generatedPageCount = res.pageCount;
      } else {
        const exportPages: Array<Array<BookDeliveryRecord | null>> = [];
        for (let i = 0; i < recordsToExport.length; i += 4) {
          const chunk: Array<BookDeliveryRecord | null> = recordsToExport.slice(i, i + 4);
          while (chunk.length < 4) chunk.push(null);
          exportPages.push(chunk);
        }

        const offscreenCanvas = document.createElement('canvas');
        const encodedPages: Array<{ jpegBytes: Uint8Array; widthPx: number; heightPx: number }> = [];

        for (let p = 0; p < exportPages.length; p++) {
          renderA4LandscapePageToCanvas(
            offscreenCanvas,
            exportPages[p],
            senderConfig,
            templateImg,
            2.0,
            {
              batchNumber: options.batchNumber,
              dateLabel,
              startIndex: p * 4,
            }
          );
          const jpegDataUrl = offscreenCanvas.toDataURL('image/jpeg', 0.94);
          encodedPages.push({
            jpegBytes: dataUrlToUint8Array(jpegDataUrl),
            widthPx: offscreenCanvas.width,
            heightPx: offscreenCanvas.height,
          });
        }

        const pdfBlob = buildMultiPageA4LandscapePdfBlob(encodedPages);
        const url = URL.createObjectURL(pdfBlob);
        const link = document.createElement('a');
        const cleanCode = (course.code || 'Course').replace(/[^a-zA-Z0-9_-]/g, '_');
        const batchSuffix =
          options.batchNumber && options.batchNumber > 0
            ? `_Batch${options.batchNumber}`
            : options.fileTag
            ? `_${options.fileTag}`
            : '';
        link.href = url;
        link.download = `SwanArh_OfficialSlip_${cleanCode}${batchSuffix}_${recordsToExport.length}Students_${exportPages.length}Pages.pdf`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        generatedPageCount = exportPages.length;
      }

      if (options.openMarkShippedModal && options.batchNumber) {
        setPendingBatchConfirm({
          recordIds: recordsToExport.map((r) => r.id),
          studentCount: recordsToExport.length,
          pageCount: generatedPageCount,
          batchNumber: options.batchNumber,
          shippingNote: '',
        });
      } else if (options.batchNumber) {
        const formatLabel =
          chosenLayout === 'sticker_2x4'
            ? 'Sticker (2×4)'
            : chosenLayout === 'table_a4'
            ? 'Table List (A4)'
            : 'Official Slip (2×2)';
        showAdminFeedback(
          `Batch #${options.batchNumber} — ${formatLabel} (${recordsToExport.length} ဦး · A4 ${generatedPageCount} ရွက်) PDF ကို Re-print ထုတ်ယူပြီးပါပြီ (Status မပြောင်းလဲပါ)။`
        );
      }
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Primary "Ready to Ship" Print Labels CTA -> Downloads PDF + Opens Safe Confirmation Modal
  const handlePrintReadyToShipPdf = (layoutOverride?: BookDeliveryPdfLayout) => {
    const targets =
      selectedIdsInCurrentStage.length > 0
        ? filteredRecords.filter((r) => selectedIdsInCurrentStage.includes(r.id))
        : filteredRecords;
    if (targets.length === 0) return;
    generateAndDownloadBatchPdf(targets, {
      batchNumber: nextBatchNumber,
      dateLabel: formatTodayShortLabel(),
      openMarkShippedModal: true,
      layoutOverride,
    });
  };

  // Re-print Past Batch PDF -> Downloads PDF directly WITHOUT altering status or opening confirmation modal
  const handleReprintBatchPdf = (
    batch: BatchHistorySummary,
    layoutOverride: BookDeliveryPdfLayout
  ) => {
    if (batch.records.length === 0) return;
    generateAndDownloadBatchPdf(batch.records, {
      batchNumber: batch.batchNumber > 0 ? batch.batchNumber : undefined,
      dateLabel: batch.shippedAtLabel !== '-' ? batch.shippedAtLabel : formatTodayShortLabel(),
      fileTag: batch.batchNumber > 0 ? `Reprint_Batch${batch.batchNumber}` : 'Reprint_Shipped',
      openMarkShippedModal: false,
      layoutOverride,
    });
  };

  const handleConfirmBatchMarkShipped = () => {
    if (!pendingBatchConfirm) return;
    ClassroomDB.markBookDeliveryBatchShipped(
      course.id,
      pendingBatchConfirm.recordIds,
      currentUser,
      {
        batchNumber: pendingBatchConfirm.batchNumber,
        shippingNote: pendingBatchConfirm.shippingNote.trim() || undefined,
      }
    );
    const confirmedCount = pendingBatchConfirm.studentCount;
    const confirmedBatch = pendingBatchConfirm.batchNumber;
    setPendingBatchConfirm(null);
    setSelectedIds([]);
    setRefreshTick((t) => t + 1);
    onRefresh();
    showAdminFeedback(
      `Batch #${confirmedBatch} (${confirmedCount} ဦး) ကို 'စာအုပ်ပို့ပြီး (Shipped)' အဖြစ် Supabase သို့ အောင်မြင်စွာ မှတ်တမ်းတင်ပြီးပါပြီ။`
    );
  };

  // Admin 1-click Unlock/Re-Lock Edit for Pending Student Rows
  const handleToggleStudentEditUnlock = (rec: BookDeliveryRecord) => {
    if (rec.status === 'shipped' || rec.status === 'received') return;
    const nextUnlocked = !rec.editUnlocked;
    const updated = ClassroomDB.setBookDeliveryEditUnlocked(rec.id, nextUnlocked, currentUser);
    if (updated) {
      setRefreshTick((t) => t + 1);
      onRefresh();
      showAdminFeedback(
        nextUnlocked
          ? `${rec.studentName} အတွက် လိပ်စာပြင်ဆင်ခွင့် ဖွင့်ပေးပြီးပါပြီ (ကျောင်းသား ပြန်လည်အတည်ပြုပြီးသည်နှင့် အလိုအလျောက် Lock ပြန်ကျပါမည်)။`
          : `${rec.studentName} ၏ လိပ်စာပြင်ဆင်ခွင့်ကို ပြန်လည် Lock ချပြီးပါပြီ။`
      );
    }
  };

  // Export CSV / Excel Checklist (adapts to No Address list or current stage records, includes Region & Township)
  const handleExportCsvReport = () => {
    const escapeCsvCell = (cell: unknown): string => {
      let str = String(cell || '');
      if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
      }
      return `"${str.replace(/"/g, '""')}"`;
    };

    const cleanCode = (course.code || 'Course').replace(/[^a-zA-Z0-9_-]/g, '_');
    let rows: string[][] = [];
    let filename = `SwanArh_Book_List_${cleanCode}.csv`;

    if (activeStage === 'no_address') {
      rows = [['No.', 'Student Name', 'Username', 'Phone', 'Status']];
      filteredNoAddressStudents.forEach((stu, idx) => {
        rows.push([
          String(idx + 1),
          stu.name || '',
          stu.username || '',
          stu.phone || '-',
          'လိပ်စာမဖြည့်ရသေး (No Address)',
        ]);
      });
      filename = `SwanArh_No_Address_Students_${cleanCode}.csv`;
    } else {
      rows = [
        [
          'Batch #',
          'Roll No.',
          'Name',
          'Phone',
          'Region / State',
          'Township',
          'Full Address',
          'Delivery Method',
          'Status',
          'Courier / Shipping Note',
          'Shipped Time (MMT)',
          'Received Time (MMT)',
          'Submitted Time (MMT)',
        ],
      ];
      filteredRecords.forEach((r) => {
        const statusBurmese =
          r.status === 'received'
            ? 'လက်ခံရရှိပြီး (Received)'
            : r.status === 'shipped'
            ? 'ပို့ပြီး (Shipped)'
            : 'ပို့ရန်အသင့် (Ready to Ship)';
        const fullAddress = formatStructuredAddress({
          streetAddress: r.streetAddress,
          township: r.township,
          region: r.region,
          fallbackAddress: r.address,
        });
        rows.push([
          r.batchNumber ? `Batch #${r.batchNumber}` : '-',
          sanitizeEnglishRollNo(r.rollNo || ''),
          r.studentName || '',
          r.phone || '',
          r.region || inferRegionFromRecord(r) || '-',
          r.township || '-',
          fullAddress,
          r.note || 'Royal Express',
          statusBurmese,
          r.shippingNote || '-',
          r.shippedAt || '-',
          r.receivedAt || '-',
          r.createdAt || '-',
        ]);
      });
      filename = `SwanArh_Book_${activeStage}_${cleanCode}.csv`;
    }

    const csvContent = '\uFEFF' + rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 5_000);
  };

  // Step 1 of Student Submit: Validate & Open Double-Check Confirmation Modal
  const handleRequestStudentConfirmSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouchedFields({ roll: true, name: true, phone: true, street: true, location: true });
    if (!studentValidation.isValid) return;
    setConfirmCheckboxChecked(false);
    setShowConfirmSubmitModal(true);
  };

  // Step 2 of Student Submit: Confirmed & Immediately Locked
  const handleConfirmedStudentSubmitAndLock = async () => {
    if (!confirmCheckboxChecked || !studentValidation.isValid || isSubmittingStudentAddress) return;
    setIsSubmittingStudentAddress(true);
    try {
      await new Promise((r) => setTimeout(r, 150));
      ClassroomDB.saveBookDelivery(
        {
          id: myStudentDelivery?.id,
          course,
          studentId: currentUser.id,
          rollNo: studentValidation.cleanRoll,
          studentName: studentValidation.cleanName,
          region: studentValidation.resolvedLoc.region,
          township: studentValidation.resolvedLoc.township,
          streetAddress: studentValidation.cleanStreet,
          address: studentValidation.fullAddress,
          phone: studentValidation.phoneResult.normalized,
          note: studentValidation.cleanDelivery,
          editUnlocked: false,
        },
        currentUser
      );
      setShowConfirmSubmitModal(false);
      setConfirmCheckboxChecked(false);
      setRefreshTick((t) => t + 1);
      onRefresh();
      setStudentSavedBanner(
        'သင်တန်းစာအုပ်လိပ်စာကို အတည်ပြုပေးပို့ပြီး Lock ချသိမ်းဆည်းပြီးပါပြီ။'
      );
      setTimeout(() => setStudentSavedBanner(null), 6000);
    } finally {
      setIsSubmittingStudentAddress(false);
    }
  };

  const handleStudentConfirmBookReceivedConfirmed = () => {
    if (!myStudentDelivery) return;
    ClassroomDB.confirmStudentBookReceived(course.id, currentUser, true);
    setStudentConfirmReceivedOpen(false);
    setRefreshTick((t) => t + 1);
    onRefresh();
    setStudentSavedBanner(
      'စာအုပ် လက်ခံရရှိပြီးကြောင်း ဆရာ / Admin ထံ အောင်မြင်စွာ အတည်ပြုပြီးပါပြီ။'
    );
    setTimeout(() => setStudentSavedBanner(null), 5000);
  };

  const toggleSelectRecord = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllFiltered = () => {
    const filteredIdList = filteredRecords.map((r) => r.id);
    const allSelected =
      filteredIdList.length > 0 && filteredIdList.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !filteredIdList.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...filteredIdList])));
    }
  };

  const handleBatchMarkStatus = (ids: string[], status: BookDeliveryStatus) => {
    if (ids.length === 0) return;
    ClassroomDB.updateBookDeliveryStatus(ids, status, currentUser);
    setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    setRefreshTick((t) => t + 1);
    onRefresh();
  };

  const handleStageSwitch = (stage: LogisticsStageTab) => {
    setActiveStage(stage);
    setSelectedIds([]);
    setRegionFilter('');
    if (stage !== 'shipped') {
      setActiveBatchFilter(null);
    }
    setPreviewPageIdx(0);
  };

  /* ============================================================================
   * STUDENT VIEW: Reminder Banner, Address Lock After Shipping & Live Slip Preview
   * ============================================================================ */
  if (!isInstructor) {
    const isSubmitted = Boolean(myStudentDelivery);
    const isReceived = myStudentDelivery?.status === 'received';
    const isShipped = myStudentDelivery?.status === 'shipped' || isReceived;
    // Immediate post-submission lock (including legacy records where editUnlocked is undefined)
    // Student can only edit if not submitted yet OR Admin explicitly unlocked a pending record
    const canStudentEdit = !isSubmitted || (myStudentDelivery?.editUnlocked === true && !isShipped);

    const displayFullAddress =
      !canStudentEdit && myStudentDelivery
        ? formatStructuredAddress({
            streetAddress: myStudentDelivery.streetAddress,
            township: myStudentDelivery.township,
            region: myStudentDelivery.region,
            fallbackAddress: myStudentDelivery.address,
          })
        : studentValidation.fullAddress || 'လိပ်စာ ဖြည့်သွင်းရန်...';

    const livePreviewRecord: BookDeliveryRecord = {
      id: myStudentDelivery?.id || 'preview',
      courseId: course.id,
      studentId: currentUser.id,
      rollNo: !canStudentEdit && myStudentDelivery ? myStudentDelivery.rollNo : studentValidation.cleanRoll,
      studentName:
        !canStudentEdit && myStudentDelivery
          ? myStudentDelivery.studentName
          : studentValidation.cleanName || currentUser.name,
      region:
        !canStudentEdit && myStudentDelivery
          ? myStudentDelivery.region
          : studentValidation.resolvedLoc.region || undefined,
      township:
        !canStudentEdit && myStudentDelivery
          ? myStudentDelivery.township
          : studentValidation.resolvedLoc.township || undefined,
      streetAddress:
        !canStudentEdit && myStudentDelivery
          ? myStudentDelivery.streetAddress
          : studentValidation.cleanStreet || undefined,
      address: displayFullAddress,
      phone:
        !canStudentEdit && myStudentDelivery
          ? myStudentDelivery.phone
          : studentValidation.phoneResult.normalized || studentPhone.trim() || '09-XXXXXXXXX',
      note:
        !canStudentEdit && myStudentDelivery
          ? myStudentDelivery.note || 'Royal Express'
          : studentValidation.cleanDelivery || 'Royal Express',
      status: myStudentDelivery?.status || 'pending',
      batchNumber: myStudentDelivery?.batchNumber,
      shippingNote: myStudentDelivery?.shippingNote,
      updatedByRole: 'student',
      createdAt: myStudentDelivery?.createdAt || 'ယခု',
      createdAtMs: myStudentDelivery?.createdAtMs || Date.now(),
      updatedAtMs: Date.now(),
    };

    const showPhoneInlineError =
      (touchedFields.phone || studentPhone.trim().length > 0) && !studentValidation.phoneResult.valid;
    const showStreetInlineError =
      (touchedFields.street || studentStreetAddress.trim().length > 0) && !studentValidation.streetValid;

    return (
      <div className="space-y-5">
        {/* Persistent Non-Dismissible Book Receipt Reminder Banner for this Course */}
        <StudentBookDeliveryReminderBanner
          currentUser={currentUser}
          courseId={course.id}
          refreshKey={refreshTick}
          onConfirmed={() => {
            setRefreshTick((t) => t + 1);
            onRefresh();
            setStudentSavedBanner(
              'စာအုပ် လက်ခံရရှိပြီးကြောင်း ဆရာ / Admin ထံ အောင်မြင်စွာ အတည်ပြုပြီးပါပြီ။'
            );
            setTimeout(() => setStudentSavedBanner(null), 5000);
          }}
        />

        {/* Student Header & 3-Step Delivery Progress */}
        <div className="neu-card rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Package className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                သင်တန်းစာအုပ်ရယူရန် နှင့် ပို့ဆောင်မှုအခြေအနေ (Book Delivery)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                သင်တန်းစာအုပ် ပို့ဆောင်ရာတွင် လိပ်စာမှားယွင်းမှုမရှိစေရန် အချက်အလက်အားလုံးကို တိကျပြည့်စုံစွာ ဖြည့်သွင်း၍ အတည်ပြုပေးပို့ပါ။ အတည်ပြုပေးပို့ပြီးသည်နှင့် လိပ်စာကို အလိုအလျောက် Lock ချထားမည်ဖြစ်ပါသည်။
              </p>
            </div>
          </div>

          {myStudentDelivery && (
            <div
              className={`p-4 sm:p-5 rounded-xl border flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                isReceived
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/80'
                  : isShipped
                  ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800/80'
                  : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-2.5 min-w-0">
                {/* Clean 3-Step Horizontal Stepper */}
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>၁။ လိပ်စာအတည်ပြုပြီး</span>
                  </span>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    →
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 ${
                      isShipped
                        ? 'text-indigo-700 dark:text-indigo-300'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    <Truck className="w-4 h-4 shrink-0" />
                    <span>၂။ {isShipped ? 'ပို့ဆောင်ပြီး (Shipped)' : 'ပို့ရန်အသင့် (Pending)'}</span>
                  </span>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    →
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 ${
                      isReceived
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    <PackageCheck className="w-4 h-4 shrink-0" />
                    <span>၃။ {isReceived ? 'လက်ခံရရှိပြီး (Received)' : 'လက်ခံရရှိရန်'}</span>
                  </span>
                </div>

                {/* Status Description & Dispatch Metadata */}
                <div className="space-y-1">
                  <p className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {isReceived
                      ? '✅ စာအုပ်လက်ခံရရှိပြီးပါပြီ — အတည်ပြုပေးသည့်အတွက် ကျေးဇူးတင်ပါသည်။'
                      : isShipped
                      ? 'ဆရာ / Admin ဘက်မှ သင့်ထံသို့ စာအုပ်ပို့ဆောင်ပြီးပါပြီ။ စာအုပ်လက်ထဲရောက်ရှိပါက ညာဘက်ခလုတ်ကို နှိပ်၍ အတည်ပြုပေးပါ။'
                      : myStudentDelivery.editUnlocked
                      ? 'Admin မှ လိပ်စာပြင်ဆင်ခွင့် ပြန်ဖွင့်ပေးထားပါသည်။ ပြင်ဆင်ပြီး ပြန်လည်အတည်ပြုပေးပို့ပေးပါ။'
                      : 'သင့်လိပ်စာကို အတည်ပြုသိမ်းဆည်းပြီးဖြစ်ပါသည်။ စာအုပ်ပို့ဆောင်ရန် ပြင်ဆင်နေပါသည်။'}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                    {myStudentDelivery.batchNumber ? (
                      <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                        Batch #{myStudentDelivery.batchNumber}
                      </span>
                    ) : null}
                    {myStudentDelivery.shippedAt ? (
                      <>
                        {myStudentDelivery.batchNumber && <span aria-hidden="true">·</span>}
                        <span>ပို့သည့်နေ့: {myStudentDelivery.shippedAt}</span>
                      </>
                    ) : null}
                    {myStudentDelivery.shippingNote ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>မှတ်ချက်: {myStudentDelivery.shippingNote}</span>
                      </>
                    ) : null}
                    {myStudentDelivery.receivedAt ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                          လက်ခံရရှိချိန်: {myStudentDelivery.receivedAt}
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="shrink-0">
                {isReceived ? (
                  <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs sm:text-sm font-bold shadow-xs">
                    <PackageCheck className="w-4 h-4 shrink-0" />
                    <span>စာအုပ်လက်ခံရရှိပြီးပါပြီ</span>
                  </div>
                ) : isShipped ? (
                  <button
                    type="button"
                    onClick={() => setStudentConfirmReceivedOpen(true)}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-sm flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <PackageCheck className="w-4 h-4 shrink-0" />
                    <span>စာအုပ်ရရှိပြီး (Received)</span>
                  </button>
                ) : null}
              </div>
            </div>
          )}
        </div>

        {studentSavedBanner && (
          <div className="px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{studentSavedBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setStudentSavedBanner(null)}
              className="text-xs font-semibold underline cursor-pointer shrink-0"
            >
              ပိတ်မည်
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Locked Address Summary Card OR Strictly Validated Address Form */}
          {!canStudentEdit && myStudentDelivery ? (
            <div className="lg:col-span-6 neu-card rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                    <Lock className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      အတည်ပြုပြီးသော စာအုပ်ပို့လိပ်စာ (Locked)
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      ပေးပို့ချိန် (MMT): {myStudentDelivery.createdAt}
                    </p>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
                    isReceived
                      ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                      : isShipped
                      ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                      : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {isReceived
                    ? 'လက်ခံရရှိပြီး (Received)'
                    : isShipped
                    ? 'ပို့ပြီး (Shipped)'
                    : 'ပို့ရန်အသင့် (Pending)'}
                </span>
              </div>

              {/* Exact Post-Submission Lock Notice */}
              <div className="p-3.5 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                <span>
                  {isShipped
                    ? '🔒 သင့်စာအုပ်ကို ပို့ဆောင်ပြီးဖြစ်သောကြောင့် လိပ်စာပြင်ဆင်ခွင့် အပြီးပိတ်ထားပါသည်။'
                    : '🔒 လိပ်စာအတည်ပြုပြီး (ပြင်ဆင်ခွင့် ပိတ်ထားပါသည်) — မှားယွင်းဖြည့်မိပါက စာအုပ်မပို့ဆောင်မီ Admin ထံ ဆက်သွယ်၍ ပြင်ဆင်ခွင့် တောင်းခံနိုင်ပါသည်။'}
                </span>
              </div>

              {/* Read-Only Confirmed Details Grid */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200/80 dark:divide-slate-800 overflow-hidden bg-slate-50/50 dark:bg-slate-900/50">
                <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-slate-800">
                  <div className="p-3.5">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Roll No.
                    </div>
                    <div className="text-sm font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                      {myStudentDelivery.rollNo || '-'}
                    </div>
                  </div>
                  <div className="p-3.5">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      အမည် (Name)
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                      {myStudentDelivery.studentName}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-slate-800">
                  <div className="p-3.5">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      ဖုန်းနံပါတ် (Phone)
                    </div>
                    <div className="text-sm font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                      {myStudentDelivery.phone}
                    </div>
                  </div>
                  <div className="p-3.5">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      ပို့ဆောင်ရေး (Delivery Method)
                    </div>
                    <div className="text-sm font-bold text-indigo-700 dark:text-indigo-300 mt-0.5">
                      {myStudentDelivery.note || 'Royal Express'}
                    </div>
                  </div>
                </div>

                {(myStudentDelivery.region || myStudentDelivery.township) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-slate-800">
                    <div className="p-3.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        တိုင်း / ပြည်နယ် (Region / State)
                      </div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {myStudentDelivery.region || '-'}
                      </div>
                    </div>
                    <div className="p-3.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        မြို့နယ် (Township)
                      </div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {myStudentDelivery.township || '-'}
                      </div>
                    </div>
                  </div>
                )}

                <div className="p-3.5">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    လိပ်စာအပြည့်အစုံ (Full Address)
                  </div>
                  <div className="text-sm font-medium text-slate-900 dark:text-white mt-1 leading-relaxed break-words">
                    {displayFullAddress}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleRequestStudentConfirmSubmit}
              noValidate
              className="lg:col-span-6 neu-card rounded-2xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Edit3 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>စာအုပ်လက်ခံမည့်သူ အချက်အလက် ဖြည့်ရန်</span>
                </h4>
                <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                  * အားလုံးမဖြစ်မနေ ဖြည့်ရမည်
                </span>
              </div>

              {myStudentDelivery?.editUnlocked && (
                <div className="p-3.5 rounded-xl bg-indigo-50/90 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 flex items-start gap-2.5 text-xs text-indigo-800 dark:text-indigo-200 leading-relaxed">
                  <Unlock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <span>
                    Admin မှ လိပ်စာပြင်ဆင်ခွင့် ပြန်ဖွင့်ပေးထားပါသည်။ ပြင်ဆင်ပြီး အတည်ပြုပေးပို့ပြီးပါက အလိုအလျောက် ပြန်လည် Lock ချသွားပါမည်။
                  </span>
                </div>
              )}

              {/* Row 1: Roll No. & Name */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Roll No. (ဂဏန်းသာ) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Hash className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      inputMode="numeric"
                      value={studentRollNo}
                      onBlur={() => setTouchedFields((p) => ({ ...p, roll: true }))}
                      onChange={(e) => setStudentRollNo(sanitizeEnglishRollNo(e.target.value))}
                      placeholder="ဥပမာ - 12"
                      className={`w-full pl-9 pr-3 py-2.5 rounded-xl border text-sm font-semibold font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                        touchedFields.roll && !studentValidation.rollValid
                          ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-300 dark:border-rose-700'
                          : 'bg-slate-50 dark:bg-slate-800/90 border-slate-200 dark:border-slate-700'
                      }`}
                    />
                  </div>
                  {touchedFields.roll && !studentValidation.rollValid && (
                    <p className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                      Roll No. ဖြည့်သွင်းပေးပါ
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Name (ကျောင်းသားအမည်) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={studentName}
                      onBlur={() => setTouchedFields((p) => ({ ...p, name: true }))}
                      onChange={(e) => setStudentName(e.target.value)}
                      placeholder="ကျောင်းသား အမည်အပြည့်အစုံ"
                      className={`w-full pl-9 pr-3 py-2.5 rounded-xl border text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                        touchedFields.name && !studentValidation.nameValid
                          ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-300 dark:border-rose-700'
                          : 'bg-slate-50 dark:bg-slate-800/90 border-slate-200 dark:border-slate-700'
                      }`}
                    />
                  </div>
                  {touchedFields.name && !studentValidation.nameValid && (
                    <p className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                      ကျောင်းသားအမည် ဖြည့်သွင်းပေးပါ
                    </p>
                  )}
                </div>
              </div>

              {/* Row 2: Cascading Myanmar Region/State & Township Picker */}
              <MyanmarLocationPicker
                value={studentLocation}
                onChange={(next) => {
                  setStudentLocation(next);
                  setTouchedFields((p) => ({ ...p, location: true }));
                }}
                required
                showValidationErrors={Boolean(touchedFields.location)}
              />

              {/* Row 3: Full Street Address (min 10 chars) */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    အိမ်အမှတ်၊ လမ်း၊ ရပ်ကွက် နှင့် အသေးစိတ်လိပ်စာ (Street Address){' '}
                    <span className="text-rose-500">*</span>
                  </label>
                  <span
                    className={`text-[11px] font-mono tabular-nums font-semibold ${
                      studentValidation.streetValid
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {studentStreetAddress.trim().length} / 10+
                  </span>
                </div>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <textarea
                    rows={3}
                    value={studentStreetAddress}
                    onBlur={() => setTouchedFields((p) => ({ ...p, street: true }))}
                    onChange={(e) => setStudentStreetAddress(e.target.value)}
                    placeholder="ဥပမာ - အမှတ် (၁၂)၊ ဗဟိုလမ်း၊ (၄) ရပ်ကွက် (သို့မဟုတ်) လက်ခံမည့် ကားဂိတ် / Express ဌာနခွဲအမည်"
                    className={`w-full pl-9 pr-3 py-2.5 rounded-xl border text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                      showStreetInlineError
                        ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-300 dark:border-rose-700'
                        : 'bg-slate-50 dark:bg-slate-800/90 border-slate-200 dark:border-slate-700'
                    }`}
                  />
                </div>
                {showStreetInlineError && (
                  <p className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                    အိမ်အမှတ်၊ လမ်း၊ ရပ်ကွက်အပါအဝင် အနည်းဆုံး စာလုံး (၁၀) လုံး ပြည့်စုံစွာ ဖြည့်သွင်းပေးပါ
                  </p>
                )}
              </div>

              {/* Row 4: Phone Number & Delivery Method */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Ph No. (ဖုန်းနံပါတ်) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      inputMode="tel"
                      value={studentPhone}
                      onBlur={() => setTouchedFields((p) => ({ ...p, phone: true }))}
                      onChange={(e) => setStudentPhone(normalizeMyanmarDigits(e.target.value))}
                      placeholder={
                        studentValidation.resolvedLoc.isAbroad
                          ? '+66xxxxxxxxx / +65xxxxxxxx'
                          : '09xxxxxxxxx'
                      }
                      className={`w-full pl-9 pr-3 py-2.5 rounded-xl border text-sm font-semibold font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                        showPhoneInlineError
                          ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-300 dark:border-rose-700'
                          : 'bg-slate-50 dark:bg-slate-800/90 border-slate-200 dark:border-slate-700'
                      }`}
                    />
                  </div>
                  {showPhoneInlineError && (
                    <p className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 leading-snug">
                      {studentValidation.phoneResult.error}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    ပို့ဆောင်ရေး (Delivery Method) <span className="text-rose-500">*</span>
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['Royal Express', 'ကိုယ်တိုင်လာရောက်ယူမည်'] as const).map((option) => {
                      const isActive = studentNote === option;
                      return (
                        <button
                          key={option}
                          type="button"
                          onClick={() => setStudentNote(option)}
                          className={`px-2.5 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-slate-50 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                          }`}
                        >
                          <Truck className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{option}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Live Missing-Fields Indicator directly above Submit Button */}
              <div className="pt-2 space-y-3">
                {!studentValidation.isValid ? (
                  <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2 leading-relaxed">
                    <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      <strong className="font-bold">ဖြည့်ရန်ကျန်နေသေးသည်:</strong>{' '}
                      {studentValidation.missingFields.join('၊ ')}
                    </span>
                  </div>
                ) : (
                  <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/80 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>အချက်အလက်အားလုံး ပြည့်စုံမှန်ကန်ပါပြီ — အတည်ပြုပေးပို့နိုင်ပါပြီ။</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={!studentValidation.isValid}
                  className="w-full px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <ShieldCheck className="w-4.5 h-4.5 shrink-0" />
                  <span>လိပ်စာအတည်ပြုပေးပို့မည်</span>
                </button>
              </div>
            </form>
          )}

          {/* Right: Live SwanArh Academy Parcel Slip Preview */}
          <div className="lg:col-span-6 neu-card rounded-2xl p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                စာအုပ်ပို့မည့် လိပ်စာကတ် နမူနာ (Live Slip Preview)
              </h4>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                Delivery Label Preview
              </span>
            </div>

            <SingleSlipPreviewCanvas
              record={livePreviewRecord}
              sender={senderConfig}
              templateImg={templateImg}
            />

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              သင့်အချက်အလက်များသည် ပို့ဆောင်ရေး Sticker Label နှင့် SwanArh Parcel Slip တွင် အထက်ပါအတိုင်း တိကျစွာ ထွက်ရှိမည်ဖြစ်ပါသည်။
            </p>
          </div>
        </div>

        {/* Double-Check Confirmation Modal (Backdrop click close STRICTLY DISABLED) */}
        {showConfirmSubmitModal &&
          typeof document !== 'undefined' &&
          createPortal(
            <div className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto">
              <div
                role="dialog"
                aria-modal="true"
                className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5 my-auto"
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-600/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                      လိပ်စာနှင့် အချက်အလက်များကို သေချာပြန်စစ်ပါ
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      အတည်ပြုပေးပို့ပြီးပါက ပြန်လည်ပြင်ဆင်ခွင့် အလိုအလျောက် ပိတ်သွားမည်ဖြစ်သောကြောင့် အောက်ပါ Delivery Label ကို သေချာစွာ စစ်ဆေးပေးပါ။
                    </p>
                  </div>
                </div>

                {/* Crisp Delivery Label Preview Card */}
                <div className="rounded-xl border-2 border-dashed border-indigo-200 dark:border-indigo-800/80 bg-slate-50/90 dark:bg-slate-800/60 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700">
                    <span className="text-xs font-mono font-bold text-indigo-700 dark:text-indigo-300">
                      Roll No. {studentValidation.cleanRoll}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[11px] font-bold">
                      {studentValidation.cleanDelivery}
                    </span>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">အမည်:</span>
                      <span className="font-bold text-slate-900 dark:text-white text-right">
                        {studentValidation.cleanName}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">ဖုန်းနံပါတ်:</span>
                      <span className="font-bold font-mono text-slate-900 dark:text-white text-right">
                        {studentValidation.phoneResult.normalized}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">
                        တိုင်း / ပြည်နယ်:
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white text-right">
                        {studentValidation.resolvedLoc.region}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">မြို့နယ်:</span>
                      <span className="font-bold text-slate-900 dark:text-white text-right">
                        {studentValidation.resolvedLoc.township}
                      </span>
                    </div>
                    <div className="pt-1.5 border-t border-slate-200/80 dark:border-slate-700/80">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                        လိပ်စာအပြည့်အစုံ (Full Address):
                      </div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-white leading-relaxed break-words">
                        {studentValidation.fullAddress}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Mandatory Confirmation Checkbox */}
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={confirmCheckboxChecked}
                    onChange={(e) => setConfirmCheckboxChecked(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0 cursor-pointer"
                  />
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 leading-relaxed">
                    အထက်ပါ အချက်အလက်များ အားလုံးမှန်ကန်ကြောင်းနှင့် အတည်ပြုပေးပို့ပြီးပါက ပြန်လည်ပြင်ဆင်ခွင့် ပိတ်သွားမည်ဖြစ်ကြောင်း သိရှိအတည်ပြုပါသည်။
                  </span>
                </label>

                <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={isSubmittingStudentAddress}
                    onClick={() => setShowConfirmSubmitModal(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                  >
                    ပြန်ပြင်မည် (Edit)
                  </button>
                  <button
                    type="button"
                    disabled={!confirmCheckboxChecked || isSubmittingStudentAddress}
                    onClick={handleConfirmedStudentSubmitAndLock}
                    className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-colors"
                  >
                    {isSubmittingStudentAddress ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>သိမ်းဆည်းနေပါသည်...</span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-4 h-4 shrink-0" />
                        <span>သေချာပါသည် — အတည်ပြုပေးပို့မည် (Confirm &amp; Lock)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )}

        {/* Accidental-Click Protection Confirmation Dialog */}
        {studentConfirmReceivedOpen && myStudentDelivery && (
          <ConfirmBookReceivedDialog
            record={myStudentDelivery}
            onCancel={() => setStudentConfirmReceivedOpen(false)}
            onConfirm={handleStudentConfirmBookReceivedConfirmed}
          />
        )}
      </div>
    );
  }

  /* ============================================================================
   * INSTRUCTOR (ADMIN / CO-ADMIN) VIEW: 4-Stage Logistics & Batch Fulfillment
   * ============================================================================ */
  const readyPrintTargetCount =
    selectedIdsInCurrentStage.length > 0 ? selectedIdsInCurrentStage.length : filteredRecords.length;
  const readyPrintPagesCount = Math.max(1, Math.ceil(readyPrintTargetCount / itemsPerPage));

  const pipelineTabs: Array<{
    id: LogisticsStageTab;
    label: string;
    sublabel: string;
    count: number;
    icon: React.ReactNode;
    activeClass: string;
    countClass: string;
  }> = [
    {
      id: 'no_address',
      label: 'လိပ်စာမဖြည့်ရသေး',
      sublabel: 'No Address',
      count: noAddressStudents.length,
      icon: <UserX className="w-4 h-4 shrink-0" />,
      activeClass: 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100',
      countClass: 'text-slate-600 dark:text-slate-400',
    },
    {
      id: 'ready',
      label: 'ပို့ရန်အသင့်',
      sublabel: 'Ready to Ship',
      count: readyRecords.length,
      icon: <Package className="w-4 h-4 shrink-0" />,
      activeClass: 'bg-amber-600 text-white border-amber-600',
      countClass: 'text-amber-700 dark:text-amber-400',
    },
    {
      id: 'shipped',
      label: 'ပို့ပြီး',
      sublabel: 'Shipped / In Transit',
      count: shippedRecords.length,
      icon: <Truck className="w-4 h-4 shrink-0" />,
      activeClass: 'bg-indigo-600 text-white border-indigo-600',
      countClass: 'text-indigo-700 dark:text-indigo-400',
    },
    {
      id: 'received',
      label: 'လက်ခံရရှိပြီး',
      sublabel: 'Received',
      count: receivedRecords.length,
      icon: <PackageCheck className="w-4 h-4 shrink-0" />,
      activeClass: 'bg-emerald-600 text-white border-emerald-600',
      countClass: 'text-emerald-700 dark:text-emerald-400',
    },
  ];

  return (
    <div className="space-y-5">
      {/* Top Logistics Header & 4-Stage Status Pipeline */}
      <div className="neu-card rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                စာအုပ်ပို့ဆောင်မှု နှင့် Batch စီမံခန့်ခွဲမှု (Book Logistics)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                အတန်းဝင်ကျောင်းသား {enrolledCourseStudents.length} ဦး · လိပ်စာဖြည့်ပြီး {allCourseDeliveries.length} ဦး · နောက်လာမည့် Batch #{nextBatchNumber}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleManualCloudSync}
              disabled={isSyncing}
              className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/80 flex items-center gap-1.5 cursor-pointer transition-colors"
              title="Cloud မှ နောက်ဆုံး အချက်အလက်များ ဆွဲယူမည်"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-indigo-600' : ''}`} />
              <span>Sync</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsvReport}
              disabled={
                activeStage === 'no_address'
                  ? filteredNoAddressStudents.length === 0
                  : filteredRecords.length === 0
              }
              className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/80 disabled:opacity-40 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Excel/CSV</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSenderSettingsModal(true)}
              className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/80 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Settings className="w-3.5 h-3.5 text-slate-500" />
              <span>From လိပ်စာ</span>
            </button>

            <button
              type="button"
              onClick={() => setShowBulkPasteModal(true)}
              className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/80 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <ClipboardPaste className="w-3.5 h-3.5 text-amber-600" />
              <span>Bulk Paste</span>
            </button>

            <button
              type="button"
              onClick={() => setEditingRecord('new')}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>လိပ်စာအသစ် ထည့်မည်</span>
            </button>
          </div>
        </div>

        {/* 4-Stage Logistics Pipeline Filter Tabs */}
        <div
          role="tablist"
          aria-label="Book Delivery 4-Stage Pipeline"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3"
        >
          {pipelineTabs.map((tab) => {
            const isActive = activeStage === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleStageSwitch(tab.id)}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                  isActive
                    ? `${tab.activeClass} shadow-sm`
                    : 'bg-slate-50/70 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-900 dark:text-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-bold flex items-center gap-1.5 ${
                      isActive ? 'opacity-95' : tab.countClass
                    }`}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-bold font-mono tabular-nums tracking-tight">
                    {tab.count}
                  </span>
                  <span
                    className={`text-[11px] font-medium truncate ${
                      isActive ? 'opacity-80' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {tab.sublabel}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Stage Context Bar + Search Input */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200/80 dark:border-slate-800">
          <div className="text-xs text-slate-600 dark:text-slate-300">
            {activeStage === 'no_address' && (
              <span>
                အတန်းတွင် စာရင်းသွင်းထားသော်လည်း စာအုပ်လိပ်စာ မဖြည့်ရသေးသော ကျောင်းသား{' '}
                <strong className="tabular-nums text-slate-900 dark:text-white">
                  {filteredNoAddressStudents.length} ဦး
                </strong>
              </span>
            )}
            {activeStage === 'ready' && (
              <span>
                နောက်ကျမှ လိပ်စာဖြည့်သူများအပါအဝင် မပို့ရသေးသော ကျောင်းသားများသာ ဤနေရာတွင် ပေါ်နေပါမည် ({' '}
                <strong className="tabular-nums text-amber-700 dark:text-amber-400">
                  {filteredRecords.length} ဦး
                </strong>{' '}
                )
              </span>
            )}
            {activeStage === 'shipped' && (
              <span>
                ပို့ဆောင်ပြီး (လက်ခံအတည်ပြုရန် စောင့်ဆိုင်းဆဲ){' '}
                <strong className="tabular-nums text-indigo-700 dark:text-indigo-400">
                  {filteredRecords.length} ဦး
                </strong>
                {activeBatchFilter !== null && (
                  <>
                    {' · '}
                    <span className="font-semibold">
                      {activeBatchFilter > 0 ? `Batch #${activeBatchFilter} သာ` : 'Unbatched သာ'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveBatchFilter(null)}
                      className="ml-2 text-indigo-600 dark:text-indigo-400 underline font-semibold cursor-pointer"
                    >
                      အားလုံးပြန်ပြမည်
                    </button>
                  </>
                )}
              </span>
            )}
            {activeStage === 'received' && (
              <span>
                ကျောင်းသားကိုယ်တိုင် (သို့) Admin မှ စာအုပ်လက်ခံရရှိပြီးကြောင်း အတည်ပြုပြီးသူ{' '}
                <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
                  {filteredRecords.length} ဦး
                </strong>
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            {/* Compact Region / State Filter (works for structured & legacy addresses) */}
            {activeStage !== 'no_address' && activeStageRegionCounts.length > 0 && (
              <div className="relative sm:w-56">
                <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  aria-label="တိုင်း/ပြည်နယ် စစ်ထုတ်ရန်"
                  value={regionFilter}
                  onChange={(e) => {
                    setRegionFilter(e.target.value);
                    setPreviewPageIdx(0);
                  }}
                  className="w-full pl-8 pr-7 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                >
                  <option value="">တိုင်း/ပြည်နယ် အားလုံး</option>
                  {activeStageRegionCounts.map(([regionName, count]) => (
                    <option key={regionName} value={regionName}>
                      {regionName} ({count})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  activeStage === 'no_address'
                    ? 'ကျောင်းသားအမည်, @username, ဖုန်း ရှာရန်...'
                    : 'Roll No., အမည်, မြို့နယ်, ဖုန်း ရှာရန်...'
                }
                className="w-full pl-9 pr-8 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Transient Admin Feedback Notice */}
      {adminToast && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{adminToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setAdminToast(null)}
            className="text-xs underline cursor-pointer shrink-0"
          >
            ပိတ်မည်
          </button>
        </div>
      )}

      {/* ====================================================================
       * STAGE 1 VIEW: NO ADDRESS STUDENTS LIST
       * ==================================================================== */}
      {activeStage === 'no_address' ? (
        <div className="neu-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                လိပ်စာမဖြည့်ရသေးသော ကျောင်းသားစာရင်း ({filteredNoAddressStudents.length} ဦး)
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                အတန်းဝင်ကျောင်းသားများအနက် စာအုပ်လိပ်စာ မပေးပို့ရသေးသူများဖြစ်ပါသည်။ Admin ဘက်မှလည်း တိုက်ရိုက်ဖြည့်ပေးနိုင်ပါသည်။
              </p>
            </div>
            {filteredNoAddressStudents.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsvReport}
                className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                <span>No Address စာရင်း CSV ထုတ်ရန်</span>
              </button>
            )}
          </div>

          {filteredNoAddressStudents.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              <CheckCircle2 className="w-9 h-9 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                {searchQuery
                  ? 'ရှာဖွေမှုနှင့် ကိုက်ညီသော ကျောင်းသား မရှိပါ'
                  : 'အတန်းဝင်ကျောင်းသားအားလုံး လိပ်စာဖြည့်သွင်းပြီးပါပြီ!'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden">
              {filteredNoAddressStudents.map((stu, idx) => (
                <div
                  key={stu.id}
                  className="px-4 py-3 bg-white dark:bg-slate-900/70 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-7 text-xs font-mono font-semibold text-slate-400 tabular-nums shrink-0">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {stu.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono">
                        <span>@{stu.username}</span>
                        {stu.phone && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{stu.phone}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingRecord({ prefillStudent: stu })}
                    className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors shrink-0 self-end sm:self-center"
                  >
                    <UserPlus className="w-3.5 h-3.5 shrink-0" />
                    <span>လိပ်စာထည့်ပေးမည်</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* ====================================================================
           * BATCH HISTORY & RE-PRINT PANEL (Shown inside Shipped Tab)
           * ==================================================================== */}
          {activeStage === 'shipped' && batchSummaries.length > 0 && (
            <div className="neu-card rounded-2xl p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Batch History &amp; Re-print ({batchSummaries.length} Batches)
                  </h4>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Batch တစ်ခုချင်းစီအလိုက် လက်ခံရရှိမှု ရာခိုင်နှုန်းကြည့်ပြီး Status မပြောင်းဘဲ PDF ပြန်ထုတ် (Re-print) နိုင်ပါသည်။
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {batchSummaries.map((batch) => {
                  const pct =
                    batch.totalCount > 0
                      ? Math.round((batch.receivedCount / batch.totalCount) * 100)
                      : 0;
                  const isFiltered = activeBatchFilter === batch.batchNumber;

                  return (
                    <div
                      key={batch.batchNumber}
                      className={`p-4 rounded-xl border transition-all flex flex-col justify-between gap-3 ${
                        isFiltered
                          ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-400 dark:border-indigo-700'
                          : 'bg-slate-50/70 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                              <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                              <span>
                                {batch.batchNumber > 0
                                  ? `Batch #${batch.batchNumber}`
                                  : 'Legacy Shipped (Unbatched)'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                              {batch.shippedAtLabel}
                              {batch.shippingNote ? ` · ${batch.shippingNote}` : ''}
                            </div>
                          </div>
                          <span className="text-xs font-mono font-bold text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
                            {batch.totalCount} ဦး
                          </span>
                        </div>

                        {/* Receipt Progress Bar */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] tabular-nums">
                            <span className="text-slate-600 dark:text-slate-300 font-medium">
                              လက်ခံရရှိပြီး {batch.receivedCount} / {batch.totalCount} ဦး
                            </span>
                            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                              {pct}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-emerald-600 transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() =>
                            setActiveBatchFilter(isFiltered ? null : batch.batchNumber)
                          }
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                            isFiltered
                              ? 'bg-indigo-600 text-white'
                              : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {isFiltered ? 'Filter ဖြုတ်မည်' : `ပို့ပြီး (${batch.shippedCount})`}
                        </button>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isGeneratingPdf}
                            onClick={() => handleReprintBatchPdf(batch, 'sticker_2x4')}
                            title="Re-print A4 Sticker Labels (2×4) — Status မပြောင်းပါ"
                            className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                          >
                            <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                            <span>Sticker (2×4)</span>
                          </button>
                          <button
                            type="button"
                            disabled={isGeneratingPdf}
                            onClick={() => handleReprintBatchPdf(batch, 'table_a4')}
                            title="Re-print A4 Summary Table Checklist — Status မပြောင်းပါ"
                            className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-slate-700 dark:text-slate-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                          >
                            <Table className="w-3.5 h-3.5 shrink-0" />
                            <span>Table (A4)</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ====================================================================
           * MAIN 2-COLUMN WORKSPACE: Student List (7 cols) + A4 Preview & Batch PDF (5 cols)
           * ==================================================================== */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* LEFT COLUMN (7 cols): Student Delivery Records */}
            <div className="xl:col-span-7 neu-card rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleSelectAllFiltered}
                    className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    title="အားလုံး ရွေးချယ်ရန် / ပြန်ဖြုတ်ရန်"
                  >
                    {filteredRecords.length > 0 &&
                    filteredRecords.every((r) => selectedIds.includes(r.id)) ? (
                      <CheckSquare className="w-4.5 h-4.5 text-indigo-600 dark:text-indigo-400" />
                    ) : (
                      <Square className="w-4.5 h-4.5" />
                    )}
                  </button>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                    {activeStage === 'ready'
                      ? `ပို့ရန်အသင့် စာရင်း (${filteredRecords.length} ဦး)`
                      : activeStage === 'shipped'
                      ? `ပို့ပြီး စာရင်း (${filteredRecords.length} ဦး)`
                      : `လက်ခံရရှိပြီး စာရင်း (${filteredRecords.length} ဦး)`}
                  </h4>
                  {selectedIdsInCurrentStage.length > 0 && (
                    <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
                      · ရွေးထားသူ {selectedIdsInCurrentStage.length} ဦး
                    </span>
                  )}
                </div>

                {/* Contextual Bulk Actions for Selected Rows */}
                {selectedIdsInCurrentStage.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeStage === 'ready' && (
                      <button
                        type="button"
                        disabled={isGeneratingPdf}
                        onClick={() => handlePrintReadyToShipPdf()}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>ရွေးထားသူ ({selectedIdsInCurrentStage.length}) PDF ထုတ်မည်</span>
                      </button>
                    )}
                    {activeStage !== 'ready' && (
                      <button
                        type="button"
                        onClick={() => handleBatchMarkStatus(selectedIdsInCurrentStage, 'pending')}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-xs font-semibold cursor-pointer"
                      >
                        → ပို့ရန်အသင့် (Revert)
                      </button>
                    )}
                    {activeStage !== 'received' && (
                      <button
                        type="button"
                        onClick={() => handleBatchMarkStatus(selectedIdsInCurrentStage, 'received')}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 text-xs font-semibold cursor-pointer"
                      >
                        → လက်ခံရရှိပြီး
                      </button>
                    )}
                  </div>
                )}
              </div>

              {filteredRecords.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-3 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  <Package className="w-9 h-9 text-slate-400 mx-auto" />
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                      {activeStage === 'ready'
                        ? 'ပို့ရန်အသင့် (Pending) ကျောင်းသား မရှိသေးပါ'
                        : activeStage === 'shipped'
                        ? 'ပို့ပြီး (In Transit) ကျောင်းသား မရှိသေးပါ'
                        : 'လက်ခံရရှိပြီး (Received) ကျောင်းသား မရှိသေးပါ'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      {activeStage === 'ready'
                        ? 'နောက်ကျမှ လိပ်စာဖြည့်သွင်းသော ကျောင်းသားများသည် ဤ Tab ထဲသို့သာ အလိုအလျောက် ရောက်ရှိလာမည်ဖြစ်ပြီး ယခင်ပို့ပြီးသားများနှင့် မရောနှောပါ။'
                        : 'အပေါ်ရှိ Stage Tabs များမှတစ်ဆင့် အခြားအဆင့်များကို စစ်ဆေးနိုင်ပါသည်။'}
                    </p>
                  </div>
                  {activeStage === 'ready' && (
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingRecord('new')}
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                      >
                        + လိပ်စာအသစ် ထည့်မည်
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowBulkPasteModal(true)}
                        className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                      >
                        Bulk Paste သွင်းမည်
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[720px] overflow-y-auto pr-1">
                  {filteredRecords.map((rec, idx) => {
                    const isSelected = selectedIds.includes(rec.id);
                    const pageNumber = Math.floor(idx / itemsPerPage) + 1;
                    const isPendingStage = rec.status === 'pending' || rec.status === 'printed';
                    const displayAddr = formatStructuredAddress({
                      streetAddress: rec.streetAddress,
                      township: rec.township,
                      region: rec.region,
                      fallbackAddress: rec.address,
                    });
                    const locationBadgeText = [rec.region, rec.township]
                      .filter((v) => v && v.trim())
                      .join(' · ');

                    return (
                      <div
                        key={rec.id}
                        className={`p-3.5 rounded-xl border transition-colors flex flex-col gap-3 ${
                          isSelected
                            ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-400 dark:border-indigo-700'
                            : 'bg-white dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => toggleSelectRecord(rec.id)}
                              className="mt-0.5 text-slate-500 hover:text-indigo-600 cursor-pointer shrink-0"
                            >
                              {isSelected ? (
                                <CheckSquare className="w-4.5 h-4.5 text-indigo-600 dark:text-indigo-400" />
                              ) : (
                                <Square className="w-4.5 h-4.5" />
                              )}
                            </button>

                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                                  Roll ({rec.rollNo || '-'})
                                </span>
                                <span className="text-sm font-bold text-slate-900 dark:text-white">
                                  {rec.studentName}
                                </span>
                                {rec.batchNumber ? (
                                  <span className="text-xs font-mono font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
                                    · Batch #{rec.batchNumber}
                                  </span>
                                ) : null}
                                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                                  · Page {pageNumber}
                                </span>
                                {isPendingStage && rec.editUnlocked && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                                    <Unlock className="w-3 h-3" />
                                    <span>Edit Unlocked</span>
                                  </span>
                                )}
                              </div>

                              {locationBadgeText && (
                                <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 flex items-center gap-1">
                                  <MapPin className="w-3 h-3 shrink-0" />
                                  <span>{locationBadgeText}</span>
                                </div>
                              )}

                              <p className="text-xs text-slate-700 dark:text-slate-300 break-words leading-relaxed">
                                {displayAddr}
                              </p>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                  {rec.phone || '-'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-slate-700 dark:text-slate-300">
                                  {rec.note || 'Royal Express'}
                                </span>
                                {rec.shippingNote && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-indigo-700 dark:text-indigo-300 font-medium">
                                      {rec.shippingNote}
                                    </span>
                                  </>
                                )}
                                {rec.shippedAt && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>ပို့ချိန်: {rec.shippedAt}</span>
                                  </>
                                )}
                                {rec.receivedAt && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                      ရရှိချိန်: {rec.receivedAt}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Row Actions */}
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewPageIdx(Math.floor(idx / itemsPerPage))}
                              className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-semibold cursor-pointer"
                              title="ဤကျောင်းသားပါဝင်သော A4 စာမျက်နှာကို ကြည့်မည်"
                            >
                              A4 ကြည့်
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingRecord(rec)}
                              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                              title="ပြင်ဆင်မည် (Admin Direct Edit)"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmRecord(rec)}
                              className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 text-rose-600 dark:text-rose-400 cursor-pointer"
                              title="ဖျက်မည်"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Admin 1-Click Unlock Edit (Pending Only) + Stage Override Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 pl-7">
                          <div className="flex items-center gap-2">
                            {isPendingStage ? (
                              <button
                                type="button"
                                onClick={() => handleToggleStudentEditUnlock(rec)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border flex items-center gap-1 transition-colors cursor-pointer ${
                                  rec.editUnlocked
                                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700 hover:bg-indigo-100'
                                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                                }`}
                                title={
                                  rec.editUnlocked
                                    ? 'ကျောင်းသား ပြင်ဆင်ခွင့် ပြန်ပိတ်မည်'
                                    : 'ကျောင်းသားဘက်မှ လိပ်စာပြန်ပြင်နိုင်ရန် ၁ ကြိမ် ဖွင့်ပေးမည်'
                                }
                              >
                                {rec.editUnlocked ? (
                                  <>
                                    <Lock className="w-3 h-3 shrink-0" />
                                    <span>ပြန်ပိတ်မည် (Re-Lock)</span>
                                  </>
                                ) : (
                                  <>
                                    <Unlock className="w-3 h-3 shrink-0" />
                                    <span>ပြင်ခွင့်ပြန်ဖွင့်မည် (Unlock Edit)</span>
                                  </>
                                )}
                              </button>
                            ) : (
                              <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 inline-flex items-center gap-1">
                                <Lock className="w-3 h-3 shrink-0" />
                                <span>ပို့ပြီး Lock</span>
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleBatchMarkStatus([rec.id], 'pending')}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                isPendingStage
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-amber-400'
                              }`}
                            >
                              ပို့ရန်အသင့်
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                ClassroomDB.markBookDeliveryBatchShipped(
                                  course.id,
                                  [rec.id],
                                  currentUser,
                                  {
                                    batchNumber: rec.batchNumber || nextBatchNumber,
                                    shippingNote: rec.shippingNote,
                                  }
                                );
                                setRefreshTick((t) => t + 1);
                                onRefresh();
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                rec.status === 'shipped'
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                              }`}
                            >
                              ပို့ပြီး
                            </button>
                            <button
                              type="button"
                              onClick={() => handleBatchMarkStatus([rec.id], 'received')}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                rec.status === 'received'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                              }`}
                            >
                              လက်ခံရရှိပြီး
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* RIGHT COLUMN (5 cols): Multi-Format A4 Preview & Batch PDF Dispatch */}
            <div className="xl:col-span-5 neu-card rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    {pdfLayout === 'sticker_2x4'
                      ? 'A4 Sticker Labels (2×4 = 8 Cards / Page)'
                      : pdfLayout === 'table_a4'
                      ? 'A4 Summary Table List (Courier Handoff)'
                      : 'SwanArh Official Slip (2×2 A4 Landscape)'}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    {previewRecords.length} ဦး · A4 {a4Pages.length} ရွက်
                    {activeStage === 'ready' ? ` · Batch #${nextBatchNumber}` : ''}
                  </p>
                </div>
              </div>

              {/* Dual-Format (+ Official Slip) PDF Layout Selector */}
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700/80">
                {(
                  [
                    {
                      id: 'sticker_2x4' as const,
                      label: 'Sticker (2×4)',
                      icon: <LayoutGrid className="w-3.5 h-3.5 shrink-0" />,
                    },
                    {
                      id: 'table_a4' as const,
                      label: 'Table (A4)',
                      icon: <Table className="w-3.5 h-3.5 shrink-0" />,
                    },
                    {
                      id: 'official_slip_2x2' as const,
                      label: 'Slip (2×2)',
                      icon: <Printer className="w-3.5 h-3.5 shrink-0" />,
                    },
                  ] as const
                ).map((fmt) => {
                  const isActive = pdfLayout === fmt.id;
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() => {
                        setPdfLayout(fmt.id);
                        setPreviewPageIdx(0);
                      }}
                      className={`px-2 py-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        isActive
                          ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {fmt.icon}
                      <span className="truncate">{fmt.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Primary Stage-Aware PDF Print CTA */}
              {activeStage === 'ready' ? (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={isGeneratingPdf || readyPrintTargetCount === 0}
                    onClick={() => handlePrintReadyToShipPdf()}
                    className="w-full py-3.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs sm:text-sm shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <Printer className={`w-4.5 h-4.5 shrink-0 ${isGeneratingPdf ? 'animate-pulse' : ''}`} />
                    <span>
                      {isGeneratingPdf
                        ? 'Batch PDF ထုတ်ယူနေပါသည်...'
                        : selectedIdsInCurrentStage.length > 0
                        ? `Print ${pdfLayout === 'sticker_2x4' ? 'Stickers' : pdfLayout === 'table_a4' ? 'Table' : 'Slips'} PDF — Selected (${readyPrintTargetCount} ဦး · Batch #${nextBatchNumber})`
                        : `Print ${pdfLayout === 'sticker_2x4' ? 'Stickers (2×4)' : pdfLayout === 'table_a4' ? 'Table List' : 'Official Slips'} PDF (${readyPrintTargetCount} ဦး · ${readyPrintPagesCount} ရွက်)`}
                    </span>
                  </button>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    PDF ထုတ်ပြီးသည်နှင့် ဤကျောင်းသားများကို <strong>Batch #{nextBatchNumber}</strong> အဖြစ် &ldquo;ပို့ပြီး (Shipped)&rdquo; သတ်မှတ်ရန် အတည်ပြု Modal ပေါ်လာပါမည်။
                  </p>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isGeneratingPdf || previewRecords.length === 0}
                  onClick={() =>
                    generateAndDownloadBatchPdf(previewRecords, {
                      batchNumber:
                        activeBatchFilter && activeBatchFilter > 0
                          ? activeBatchFilter
                          : previewRecords[0]?.batchNumber,
                      dateLabel: formatTodayShortLabel(),
                      fileTag: `Reprint_${activeStage}`,
                      openMarkShippedModal: false,
                    })
                  }
                  className="w-full py-3 px-4 rounded-xl bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 text-white dark:text-slate-900 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>
                    {isGeneratingPdf
                      ? 'PDF ထုတ်ယူနေပါသည်...'
                      : `Re-print ${pdfLayout === 'sticker_2x4' ? 'Sticker (2×4)' : pdfLayout === 'table_a4' ? 'Table (A4)' : 'Slip (2×2)'} PDF (${previewRecords.length} ဦး · ${a4Pages.length} ရွက်)`}
                  </span>
                </button>
              )}

              {/* Page Navigation Bar */}
              {a4Pages.length > 1 && (
                <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold tabular-nums">
                  <button
                    type="button"
                    disabled={previewPageIdx <= 0}
                    onClick={() => setPreviewPageIdx((p) => Math.max(0, p - 1))}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>ရှေ့</span>
                  </button>

                  <span className="font-mono text-slate-700 dark:text-slate-200">
                    Page {previewPageIdx + 1} / {a4Pages.length}
                  </span>

                  <button
                    type="button"
                    disabled={previewPageIdx >= a4Pages.length - 1}
                    onClick={() => setPreviewPageIdx((p) => Math.min(a4Pages.length - 1, p + 1))}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                  >
                    <span>နောက်</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Live A4 Canvas Preview Stage */}
              <div className="p-3 rounded-xl bg-slate-200/80 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 flex flex-col items-center">
                <canvas
                  ref={a4PreviewCanvasRef}
                  className="w-full h-auto rounded-lg shadow-md bg-white border border-slate-300"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 text-center">
                  {pdfLayout === 'sticker_2x4'
                    ? 'A4 Portrait (210mm × 297mm) · 2×4 = ၁ ရွက် ၈ ယောက်စာ · ဖြတ်မျဉ်း (Dashed Cut Borders) ပါဝင်ပါသည်။'
                    : pdfLayout === 'table_a4'
                    ? 'A4 Portrait (210mm × 297mm) · ၁ ရွက် ၁၆ ဦးစာ · Courier / Gate Sign-off ဇယားပုံစံ။'
                    : 'A4 Landscape (297mm × 210mm) · ၁ ရွက် ၄ ယောက်စာ · SwanArh Official Parcel Slip။'}
                </p>
              </div>
            </div>
          </div>
        </>
      )}

      {/* MODAL 0: Batch PDF Print -> Safe Auto-Mark as Shipped Confirmation Modal (Backdrop click close DISABLED) */}
      {pendingBatchConfirm &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
            <div
              role="dialog"
              aria-modal="true"
              className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-600/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Truck className="w-5 h-5" />
                </div>
                <div className="space-y-1.5 min-w-0">
                  <h4 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                    PDF ထုတ်ယူပြီးပါပြီ ({pendingBatchConfirm.studentCount} ဦး) — ဤကျောင်းသားများကို Batch #{pendingBatchConfirm.batchNumber} အဖြစ် &lsquo;စာအုပ်ပို့ပြီး (Shipped)&rsquo; သတ်မှတ်မည်လား?
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    အတည်ပြုလိုက်ပါက ဤကျောင်းသား {pendingBatchConfirm.studentCount} ဦးလုံးကို{' '}
                    <strong>Batch #{pendingBatchConfirm.batchNumber}</strong> ဖြင့်{' '}
                    <strong>ပို့ပြီး (Shipped)</strong> သို့ ပြောင်းလဲသိမ်းဆည်းမည်ဖြစ်ပြီး ကျောင်းသားဘက်တွင် လိပ်စာ Lock ချ၍ စာအုပ်ရရှိကြောင်း အတည်ပြုရန် အသိပေးချက် ပေါ်လာပါမည်။
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Courier / Delivery Note (Optional မှတ်ချက်)
                </label>
                <input
                  type="text"
                  value={pendingBatchConfirm.shippingNote}
                  onChange={(e) =>
                    setPendingBatchConfirm((prev) =>
                      prev ? { ...prev, shippingNote: e.target.value } : null
                    )
                  }
                  placeholder="ဥပမာ - Royal Express / ဂိတ်တင်ပြီး"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingBatchConfirm(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                >
                  Preview ကြည့်ရုံသာ (Keep as Pending)
                </button>
                <button
                  type="button"
                  onClick={handleConfirmBatchMarkShipped}
                  className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>အတည်ပြုပြီး ပို့ပြီးမှတ်မည် (Confirm &amp; Mark Shipped)</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL 1: Add / Edit Single Student Delivery Address */}
      {editingRecord && (
        <SingleDeliveryEditorModal
          course={course}
          currentUser={currentUser}
          initialRecord={
            editingRecord !== 'new' && !('prefillStudent' in editingRecord)
              ? editingRecord
              : undefined
          }
          prefillStudent={
            editingRecord !== 'new' && 'prefillStudent' in editingRecord
              ? editingRecord.prefillStudent
              : undefined
          }
          sender={senderConfig}
          templateImg={templateImg}
          nextSuggestedRollNo={String(allCourseDeliveries.length + 1)}
          onClose={() => setEditingRecord(null)}
          onSaved={() => {
            setEditingRecord(null);
            setRefreshTick((t) => t + 1);
            onRefresh();
          }}
        />
      )}

      {/* MODAL 2: Bulk Paste / Quick Import Modal */}
      {showBulkPasteModal && (
        <BulkDeliveryImportModal
          course={course}
          currentUser={currentUser}
          startingRollNumber={allCourseDeliveries.length + 1}
          onClose={() => setShowBulkPasteModal(false)}
          onImported={() => {
            setShowBulkPasteModal(false);
            setRefreshTick((t) => t + 1);
            onRefresh();
          }}
        />
      )}

      {/* MODAL 3: Sender ("From") Settings Modal */}
      {showSenderSettingsModal && (
        <SenderConfigModal
          initialConfig={senderConfig}
          onClose={() => setShowSenderSettingsModal(false)}
          onSaved={() => {
            setShowSenderSettingsModal(false);
            setRefreshTick((t) => t + 1);
          }}
        />
      )}

      {/* MODAL 4: Delete Confirmation Modal */}
      {deleteConfirmRecord && (
        <div
          onClick={() => setDeleteConfirmRecord(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <h4 className="text-base font-bold text-slate-900 dark:text-white">
              လိပ်စာစာရင်း ဖျက်သိမ်းမည်လား?
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Roll No. ({deleteConfirmRecord.rollNo}) —{' '}
              <strong>{deleteConfirmRecord.studentName}</strong> ၏ စာအုပ်ပို့ရန် လိပ်စာကို ဖျက်သိမ်းပါမည်။
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmRecord(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                မဖျက်တော့ပါ
              </button>
              <button
                type="button"
                onClick={() => {
                  ClassroomDB.deleteBookDelivery(deleteConfirmRecord.id, currentUser);
                  setDeleteConfirmRecord(null);
                  setRefreshTick((t) => t + 1);
                  onRefresh();
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                ဖျက်သိမ်းမည်
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * SUB-MODAL 1: Single Student Address Add / Edit Modal (with Enrolled Student Picker)
 * ============================================================================ */
const SingleDeliveryEditorModal: React.FC<{
  course: Course;
  currentUser: User;
  initialRecord?: BookDeliveryRecord;
  prefillStudent?: User;
  sender: BookDeliverySenderConfig;
  templateImg: HTMLImageElement | null;
  nextSuggestedRollNo: string;
  onClose: () => void;
  onSaved: () => void;
}> = ({
  course,
  currentUser,
  initialRecord,
  prefillStudent,
  sender,
  templateImg,
  nextSuggestedRollNo,
  onClose,
  onSaved,
}) => {
  const enrolledStudents = useMemo(() => {
    const allUsers = ClassroomDB.getAllUsers();
    return allUsers.filter(
      (u) => u.role === 'student' && course.enrolledStudentIds.includes(u.id)
    );
  }, [course.enrolledStudentIds]);

  const [selectedStudentId, setSelectedStudentId] = useState(
    initialRecord?.studentId || prefillStudent?.id || ''
  );
  const [rollNo, setRollNo] = useState(
    sanitizeEnglishRollNo(initialRecord?.rollNo || nextSuggestedRollNo)
  );
  const [studentName, setStudentName] = useState(
    initialRecord?.studentName || prefillStudent?.name || ''
  );
  const [locationVal, setLocationVal] = useState<MyanmarLocationValue>(() =>
    locationValueFromRecord(initialRecord)
  );
  const [streetAddress, setStreetAddress] = useState(
    initialRecord?.streetAddress ||
      (initialRecord?.region ? '' : initialRecord?.address || prefillStudent?.address || '')
  );
  const [phone, setPhone] = useState(
    normalizeMyanmarDigits(initialRecord?.phone || prefillStudent?.phone || '')
  );
  const [note, setNote] = useState(initialRecord?.note || 'Royal Express');
  const [status, setStatus] = useState<BookDeliveryStatus>(
    initialRecord?.status || 'pending'
  );
  const [shippingNote, setShippingNote] = useState(initialRecord?.shippingNote || '');
  const [batchNumberInput, setBatchNumberInput] = useState(
    initialRecord?.batchNumber ? String(initialRecord.batchNumber) : ''
  );

  const handleSelectEnrolledStudent = (stuId: string) => {
    setSelectedStudentId(stuId);
    const stu = enrolledStudents.find((s) => s.id === stuId);
    if (stu) {
      setStudentName(stu.name || '');
      if (stu.phone) setPhone(normalizeMyanmarDigits(stu.phone));
      if (stu.address) setStreetAddress(stu.address);
    }
  };

  const resolvedLoc = resolveLocationOutput(locationVal);
  const composedAddress = formatStructuredAddress({
    streetAddress: streetAddress.trim(),
    township: resolvedLoc.township,
    region: resolvedLoc.region,
    fallbackAddress: streetAddress.trim(),
  });

  const previewRec: BookDeliveryRecord = {
    id: initialRecord?.id || 'preview',
    courseId: course.id,
    studentId: selectedStudentId || 'preview',
    rollNo: sanitizeEnglishRollNo(rollNo),
    studentName: studentName.trim(),
    region: resolvedLoc.region || undefined,
    township: resolvedLoc.township || undefined,
    streetAddress: streetAddress.trim() || undefined,
    address: composedAddress,
    phone: phone.trim(),
    note: note.trim() || 'Royal Express',
    status,
    shippingNote: shippingNote.trim() || undefined,
    updatedByRole: currentUser.role,
    createdAt: 'ယခု',
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentName.trim() || !composedAddress.trim()) return;
    const parsedBatch = parseInt(batchNumberInput.replace(/[^0-9]/g, ''), 10);
    ClassroomDB.saveBookDelivery(
      {
        id: initialRecord?.id,
        course,
        studentId: selectedStudentId || undefined,
        rollNo: sanitizeEnglishRollNo(rollNo),
        studentName: studentName.trim(),
        region: resolvedLoc.region || undefined,
        township: resolvedLoc.township || undefined,
        streetAddress: streetAddress.trim() || undefined,
        address: composedAddress,
        phone: normalizeMyanmarDigits(phone).trim(),
        note: note.trim() || 'Royal Express',
        status,
        batchNumber: !Number.isNaN(parsedBatch) && parsedBatch > 0 ? parsedBatch : undefined,
        shippingNote: shippingNote.trim() || undefined,
      },
      currentUser
    );
    onSaved();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-4"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {initialRecord
              ? 'စာအုပ်ပို့ရန် လိပ်စာ ပြင်ဆင်ခြင်း (Admin Edit)'
              : 'စာအုပ်ပို့ရန် လိပ်စာအသစ် ထည့်သွင်းခြင်း (Add Delivery Slip)'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[85dvh] overflow-y-auto">
          {!initialRecord && enrolledStudents.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                အတန်းထဲရှိ ကျောင်းသားစာရင်းမှ အမြန်ရွေးရန် (Optional Auto-Fill)
              </label>
              <select
                value={selectedStudentId}
                onChange={(e) => handleSelectEnrolledStudent(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
              >
                <option value="">-- ကိုယ်တိုင် စာရိုက်ထည့်မည် (Manual Entry) --</option>
                {enrolledStudents.map((stu) => (
                  <option key={stu.id} value={stu.id}>
                    {stu.name} ({stu.phone || stu.username})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Roll No. (English ဂဏန်းသာ)
              </label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={rollNo}
                onChange={(e) => setRollNo(sanitizeEnglishRollNo(e.target.value))}
                placeholder="ဥပမာ - 2"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-semibold font-mono text-slate-900 dark:text-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Name (ကျောင်းသားအမည်) <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                placeholder="အမည်အပြည့်အစုံ"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <MyanmarLocationPicker
            value={locationVal}
            onChange={setLocationVal}
            required={false}
          />

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Street / Full Address (အိမ်အမှတ်၊ လမ်း၊ ရပ်ကွက်) <span className="text-rose-500">*</span>
            </label>
            <textarea
              rows={2}
              required
              value={streetAddress}
              onChange={(e) => setStreetAddress(e.target.value)}
              placeholder="အိမ်အမှတ်၊ လမ်း၊ ရပ်ကွက် (သို့) ကားဂိတ်အမည်"
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Ph No. (ဖုန်းနံပါတ်)
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(normalizeMyanmarDigits(e.target.value))}
                placeholder="09xxxxxxxxx"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-semibold font-mono text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                ပို့ဆောင်ရေး (Delivery Method)
              </label>
              <select
                value={note || 'Royal Express'}
                onChange={(e) => setNote(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
              >
                <option value="Royal Express">Royal Express</option>
                <option value="ကိုယ်တိုင်လာရောက်ယူမည်">ကိုယ်တိုင်လာရောက်ယူမည်</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                စာအုပ် အခြေအနေ (Status)
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as BookDeliveryStatus)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
              >
                <option value="pending">ပို့ရန်အသင့် (Ready to Ship)</option>
                <option value="shipped">ပို့ပြီး (Shipped)</option>
                <option value="received">လက်ခံရရှိပြီး (Received)</option>
              </select>
            </div>
          </div>

          {(status === 'shipped' || status === 'received') && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Batch # (Optional)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={batchNumberInput}
                  onChange={(e) => setBatchNumberInput(sanitizeEnglishRollNo(e.target.value))}
                  placeholder="ဥပမာ - 1"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono font-semibold text-slate-900 dark:text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Courier / Shipping Note (Optional)
                </label>
                <input
                  type="text"
                  value={shippingNote}
                  onChange={(e) => setShippingNote(e.target.value)}
                  placeholder="ဥပမာ - Royal Express / ဂိတ်တင်ပြီး"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-white"
                />
              </div>
            </div>
          )}

          {/* Live Card Preview inside Editor */}
          <div className="space-y-1.5 pt-1">
            <span className="text-[11px] font-semibold text-slate-500">
              လိပ်စာကတ် နမူနာ (Live Slip Preview)
            </span>
            <SingleSlipPreviewCanvas
              record={previewRec}
              sender={sender}
              templateImg={templateImg}
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              ပယ်ဖျက်မည်
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
            >
              သိမ်းဆည်းမည် (Save)
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ============================================================================
 * SUB-MODAL 2: Bulk Paste / Quick Import Modal (Excel, Viber, Messenger Text)
 * ============================================================================ */
function parseBulkDeliveryText(
  rawText: string,
  startingRollNumber: number
): Array<{ rollNo: string; studentName: string; address: string; phone: string }> {
  const lines = (rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const results: Array<{ rollNo: string; studentName: string; address: string; phone: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const parts = line.includes('|')
      ? line.split('|').map((p) => p.trim())
      : line.includes('\t')
      ? line.split('\t').map((p) => p.trim())
      : line.split(/\s*[,;၊]\s*/).map((p) => p.trim());

    if (parts.length >= 4) {
      results.push({
        rollNo:
          sanitizeEnglishRollNo(parts[0]) || String(startingRollNumber + results.length),
        studentName: parts[1] || '',
        address: parts.slice(2, parts.length - 1).join('၊ '),
        phone: parts[parts.length - 1] || '',
      });
    } else if (parts.length === 3) {
      if (/^\d{1,4}$/.test(parts[0])) {
        results.push({
          rollNo: sanitizeEnglishRollNo(parts[0]),
          studentName: parts[1],
          address: parts[2],
          phone: '',
        });
      } else {
        results.push({
          rollNo: String(startingRollNumber + results.length),
          studentName: parts[0],
          address: parts[1],
          phone: parts[2],
        });
      }
    } else if (parts.length === 2) {
      results.push({
        rollNo: String(startingRollNumber + results.length),
        studentName: parts[0],
        address: parts[1],
        phone: '',
      });
    }
  }

  return results;
}

const BulkDeliveryImportModal: React.FC<{
  course: Course;
  currentUser: User;
  startingRollNumber: number;
  onClose: () => void;
  onImported: () => void;
}> = ({ course, currentUser, startingRollNumber, onClose, onImported }) => {
  const [rawText, setRawText] = useState('');

  const parsedEntries = useMemo(
    () => parseBulkDeliveryText(rawText, startingRollNumber),
    [rawText, startingRollNumber]
  );

  const handleImport = () => {
    if (parsedEntries.length === 0) return;
    ClassroomDB.bulkImportBookDeliveries(course, parsedEntries, currentUser);
    onImported();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-4"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              ကျောင်းသား လိပ်စာအများကြီး တစ်ခါတည်း အမြန်သွင်းခြင်း (Bulk Quick Paste)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              တစ်ကြောင်းလျှင် ကျောင်းသား (၁) ဦးနှုန်းဖြင့် `Roll No | Name | Address | Ph No` ပုံစံ Paste ချနိုင်ပါသည်။
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82dvh] overflow-y-auto">
          <div className="p-3 rounded-2xl bg-slate-100 dark:bg-slate-800/80 text-xs font-mono text-slate-600 dark:text-slate-300 space-y-1">
            <div className="font-bold text-slate-900 dark:text-white">နမူနာ ပုံစံ (Example Format):</div>
            <div>1 | မောင်အောင်အောင် | အမှတ် (၁၂)၊ ပြည်လမ်း၊ ကမာရွတ်မြို့နယ်၊ ရန်ကုန် | 09-123456789</div>
            <div>2 | မမြမြသွယ် | ၇၈ လမ်း၊ ချမ်းအေးသာစံမြို့နယ်၊ မန္တလေး | 09-987654321</div>
          </div>

          <textarea
            rows={7}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Excel သို့မဟုတ် Viber/Telegram မှ စာရင်းများကို ဤနေရာတွင် Paste ချပါ..."
            className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />

          {parsedEntries.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                ✅ အသင့်ဖတ်ယူပြီးသော ကျောင်းသား ({parsedEntries.length}) ဦး — (A4 Landscape စာမျက်နှာ{' '}
                {Math.ceil(parsedEntries.length / 4)} ရွက်စာ)
              </div>
              <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                {parsedEntries.map((item, i) => (
                  <div
                    key={i}
                    className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-mono font-extrabold text-indigo-600 dark:text-indigo-400">
                        Roll ({item.rollNo})
                      </span>{' '}
                      <strong className="text-slate-900 dark:text-white">{item.studentName}</strong>{' '}
                      <span className="text-slate-600 dark:text-slate-300">— {item.address}</span>
                    </div>
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                      {item.phone}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              ပယ်ဖျက်မည်
            </button>
            <button
              type="button"
              disabled={parsedEntries.length === 0}
              onClick={handleImport}
              className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-extrabold cursor-pointer"
            >
              ကျောင်းသား ({parsedEntries.length}) ဦး ထည့်သွင်းမည်
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * SUB-MODAL 3: Sender ("From") Address & Phone Configuration Modal
 * ============================================================================ */
const SenderConfigModal: React.FC<{
  initialConfig: BookDeliverySenderConfig;
  onClose: () => void;
  onSaved: () => void;
}> = ({ initialConfig, onClose, onSaved }) => {
  const [academyName, setAcademyName] = useState(initialConfig.academyName);
  const [addressText, setAddressText] = useState(initialConfig.addressLines.join('\n'));
  const [phones, setPhones] = useState(initialConfig.phones);

  const handleResetDefault = () => {
    const def = ClassroomDB.getDefaultBookDeliverySenderConfig();
    setAcademyName(def.academyName);
    setAddressText(def.addressLines.join('\n'));
    setPhones(def.phones);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    ClassroomDB.saveBookDeliverySenderConfig({
      academyName,
      addressLines: addressText.split(/\r?\n/),
      phones,
    });
    onSaved();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            ပေးပို့သူ (From) ကျောင်းလိပ်စာနှင့် ဖုန်းနံပါတ် ပြင်ဆင်ရန်
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              သင်တန်းကျောင်း အမည် (Academy Name)
            </label>
            <input
              type="text"
              value={academyName}
              onChange={(e) => setAcademyName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              From လိပ်စာ (စာကြောင်း ၃ ကြောင်းအထိ)
            </label>
            <textarea
              rows={3}
              value={addressText}
              onChange={(e) => setAddressText(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              ဆက်သွယ်ရန် ဖုန်းနံပါတ်များ
            </label>
            <input
              type="text"
              value={phones}
              onChange={(e) => setPhones(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={handleResetDefault}
              className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              မူလ SwanArh Academy လိပ်စာအတိုင်း ပြန်ထားမည်
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                ပိတ်မည်
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold cursor-pointer"
              >
                သိမ်းဆည်းမည်
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
