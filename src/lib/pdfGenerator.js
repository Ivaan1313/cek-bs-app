import {
  filterSrrByDateRange,
  formatItemText,
  formatRupiah,
  formatTanggalPendek,
  getItemsFromSrr,
  getStatusLabel,
  summarizeSrr,
} from './bsLogic.js';

// Pure JS PDF 1.4 generator (A4 Landscape, standard Helvetica & Helvetica-Bold).
// Produces a valid downloadable .pdf file without any third-party libraries.

const PAGE_W = 842; // A4 landscape width in pt
const PAGE_H = 595; // A4 landscape height in pt
const MARGIN_X = 28;
const MARGIN_TOP = 28;
const MARGIN_BOTTOM = 32;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 786 pt

const COLUMNS = [
  { key: 'no', label: 'No', width: 26, align: 'center' },
  { key: 'nomor', label: 'Nomor SRR', width: 90, align: 'left' },
  { key: 'toko', label: 'Toko', width: 108, align: 'left' },
  { key: 'tanggal', label: 'Tanggal SRR', width: 66, align: 'left' },
  { key: 'tanggal_cek', label: 'Tanggal Cek', width: 66, align: 'left' },
  { key: 'status', label: 'Status', width: 72, align: 'left' },
  { key: 'items', label: 'Item & Kondisi', width: 256, align: 'left' },
  { key: 'nilai', label: 'Nilai (Rp)', width: 102, align: 'right' },
];

const COL_WIDTH = Object.fromEntries(COLUMNS.map((c) => [c.key, c.width]));

function sanitizePdfText(raw) {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

function escapePdfString(raw) {
  return sanitizePdfText(raw)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

// Conservative average Helvetica width estimate per character for wrapping
function estimateTextWidth(text, fontSize, bold = false) {
  const factor = bold ? 0.56 : 0.52;
  let width = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if ('ilIjtf.,:;!| '.includes(ch)) {
      width += fontSize * 0.28;
    } else if ('mwMW@'.includes(ch)) {
      width += fontSize * 0.78;
    } else if (ch >= 'A' && ch <= 'Z') {
      width += fontSize * (bold ? 0.66 : 0.62);
    } else {
      width += fontSize * factor;
    }
  }
  return width;
}

function wrapText(text, maxWidth, fontSize, bold = false) {
  const clean = sanitizePdfText(text).trim();
  if (!clean) return ['-'];

  const words = clean.split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (estimateTextWidth(candidate, fontSize, bold) <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      current = '';
    }

    if (estimateTextWidth(word, fontSize, bold) <= maxWidth) {
      current = word;
    } else {
      // Break long tokens (like long SRR or item codes)
      let chunk = '';
      for (const ch of word) {
        if (estimateTextWidth(chunk + ch, fontSize, bold) > maxWidth && chunk) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      current = chunk;
    }
  }

  if (current) {
    lines.push(current);
  }
  return lines.length > 0 ? lines : ['-'];
}

function pdfTextOp({ x, y, text, font = 'F1', size = 9, color = '0.06 0.09 0.16' }) {
  return `BT /${font} ${size} Tf ${color} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdfString(text)}) Tj ET`;
}

function pdfAlignedTextOp({ x, y, width, text, align = 'left', font = 'F1', size = 8.5, color = '0.06 0.09 0.16' }) {
  const clean = sanitizePdfText(text);
  const textW = estimateTextWidth(clean, size, font === 'F2');
  let tx = x;
  if (align === 'right') {
    tx = Math.max(x, x + width - textW);
  } else if (align === 'center') {
    tx = x + Math.max(0, (width - textW) / 2);
  }
  return pdfTextOp({ x: tx, y, text: clean, font, size, color });
}

function pdfRectOp({ x, y, w, h, fillColor = null, strokeColor = null, lineWidth = 0.6 }) {
  const ops = [];
  if (fillColor) ops.push(`${fillColor} rg`);
  if (strokeColor) ops.push(`${lineWidth} w ${strokeColor} RG`);
  ops.push(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`);
  if (fillColor && strokeColor) {
    ops.push('B');
  } else if (fillColor) {
    ops.push('f');
  } else if (strokeColor) {
    ops.push('S');
  }
  return ops.join(' ');
}

function pdfLineOp({ x1, y1, x2, y2, strokeColor = '0.80 0.84 0.88', lineWidth = 0.5 }) {
  return `${lineWidth} w ${strokeColor} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`;
}

function buildPageHeader(ops, { startDate, endDate, printedAt, summary, isFirstPage }) {
  let cursorY = PAGE_H - MARGIN_TOP;

  // Work-blue top accent bar (#1d4ed8)
  ops.push(
    pdfRectOp({
      x: MARGIN_X,
      y: cursorY - 5,
      w: CONTENT_W,
      h: 5,
      fillColor: '0.114 0.306 0.847',
    })
  );
  cursorY -= 24;

  // Title
  ops.push(
    pdfTextOp({
      x: MARGIN_X,
      y: cursorY,
      text: 'LAPORAN CEK BS (BAD STOCK)',
      font: 'F2',
      size: 15,
      color: '0.06 0.09 0.16',
    })
  );

  const periodLabel = `Periode: ${startDate ? formatTanggalPendek(startDate) : 'Awal'} s/d ${endDate ? formatTanggalPendek(endDate) : 'Sekarang'}`;
  ops.push(
    pdfAlignedTextOp({
      x: MARGIN_X,
      y: cursorY + 2,
      width: CONTENT_W,
      text: `Dicetak: ${printedAt}`,
      align: 'right',
      font: 'F1',
      size: 8.5,
      color: '0.35 0.42 0.51',
    })
  );

  cursorY -= 15;
  ops.push(
    pdfTextOp({
      x: MARGIN_X,
      y: cursorY,
      text: periodLabel,
      font: 'F1',
      size: 9.5,
      color: '0.28 0.33 0.41',
    })
  );

  cursorY -= 12;

  if (isFirstPage) {
    const boxH = 38;
    const boxY = cursorY - boxH;
    ops.push(
      pdfRectOp({
        x: MARGIN_X,
        y: boxY,
        w: CONTENT_W,
        h: boxH,
        fillColor: '0.957 0.961 0.969',
        strokeColor: '0.80 0.84 0.88',
        lineWidth: 0.7,
      })
    );

    const metrics = [
      { label: 'Jumlah SRR', value: `${summary.totalSrr} SRR` },
      { label: 'Sudah Dicek', value: `${summary.sudahDicekCount}` },
      { label: 'Bermasalah', value: `${summary.bermasalahCount}` },
      { label: 'Total Item BS', value: `${summary.totalItems} item` },
      { label: 'Total Nilai BS', value: formatRupiah(summary.totalNilai) },
    ];

    const colW = CONTENT_W / metrics.length;
    metrics.forEach((metric, idx) => {
      const mx = MARGIN_X + idx * colW + 10;
      if (idx > 0) {
        ops.push(
          pdfLineOp({
            x1: MARGIN_X + idx * colW,
            y1: boxY + 6,
            x2: MARGIN_X + idx * colW,
            y2: boxY + boxH - 6,
            strokeColor: '0.83 0.86 0.90',
          })
        );
      }
      ops.push(
        pdfTextOp({
          x: mx,
          y: boxY + boxH - 13,
          text: metric.label,
          font: 'F1',
          size: 7.5,
          color: '0.35 0.42 0.51',
        })
      );
      ops.push(
        pdfTextOp({
          x: mx,
          y: boxY + 10,
          text: metric.value,
          font: 'F2',
          size: 10.5,
          color:
            metric.label === 'Bermasalah' && summary.bermasalahCount > 0
              ? '0.725 0.110 0.110'
              : '0.06 0.09 0.16',
        })
      );
    });

    cursorY = boxY - 12;
  }

  return cursorY;
}

function drawTableHeader(ops, topY) {
  const headerH = 22;
  const bottomY = topY - headerH;
  ops.push(
    pdfRectOp({
      x: MARGIN_X,
      y: bottomY,
      w: CONTENT_W,
      h: headerH,
      fillColor: '0.114 0.306 0.847',
    })
  );

  let colX = MARGIN_X;
  for (const col of COLUMNS) {
    ops.push(
      pdfAlignedTextOp({
        x: colX + 5,
        y: bottomY + 7,
        width: col.width - 10,
        text: col.label,
        align: col.align,
        font: 'F2',
        size: 8.5,
        color: '1 1 1',
      })
    );
    colX += col.width;
  }

  return bottomY;
}

function encodeLatin1(str) {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    bytes[i] = code <= 0xff ? code : 0x3f;
  }
  return bytes;
}

function encodePdfDocument(pageStreams) {
  const chunks = [];
  let offset = 0;

  const pushStr = (str) => {
    const bytes = encodeLatin1(str);
    chunks.push(bytes);
    offset += bytes.length;
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  // Object numbering:
  // 1 = Catalog
  // 2 = Pages
  // 3 = Helvetica (F1)
  // 4 = Helvetica-Bold (F2)
  // For each page i (0..N-1):
  //   pageObjId = 5 + i * 2
  //   contentObjId = 6 + i * 2
  const objects = [];
  const pageIds = pageStreams.map((_, i) => 5 + i * 2);

  objects.push({
    id: 1,
    body: '<< /Type /Catalog /Pages 2 0 R >>',
  });
  objects.push({
    id: 2,
    body: `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
  });
  objects.push({
    id: 3,
    body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  });
  objects.push({
    id: 4,
    body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  });

  pageStreams.forEach((streamStr, i) => {
    const pageId = 5 + i * 2;
    const contentId = 6 + i * 2;
    const streamBytes = encodeLatin1(streamStr);

    objects.push({
      id: pageId,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`,
    });
    objects.push({
      id: contentId,
      body: `<< /Length ${streamBytes.length} >>\nstream\n${streamStr}\nendstream`,
    });
  });

  const offsets = new Array(objects.length + 1).fill(0);

  for (const obj of objects) {
    offsets[obj.id] = offset;
    pushStr(`${obj.id} 0 obj\n${obj.body}\nendobj\n`);
  }

  const xrefOffset = offset;
  pushStr(`xref\n0 ${objects.length + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id <= objects.length; id += 1) {
    pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const totalLen = chunks.reduce((sum, b) => sum + b.length, 0);
  const result = new Uint8Array(totalLen);
  let pos = 0;
  for (const b of chunks) {
    result.set(b, pos);
    pos += b.length;
  }
  return result;
}

export function generateReportPdfBytes(
  srrList = [],
  { startDate = '', endDate = '', printedAt = '' } = {}
) {
  const filtered =
    startDate || endDate ? filterSrrByDateRange(srrList, startDate, endDate) : srrList;
  const summary = summarizeSrr(filtered);
  const nowLabel =
    printedAt ||
    new Date().toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  const pages = [];
  let ops = [];
  let cursorY = buildPageHeader(ops, {
    startDate,
    endDate,
    printedAt: nowLabel,
    summary,
    isFirstPage: true,
  });
  cursorY = drawTableHeader(ops, cursorY);

  const startNewPage = () => {
    pages.push(ops);
    ops = [];
    cursorY = buildPageHeader(ops, {
      startDate,
      endDate,
      printedAt: nowLabel,
      summary,
      isFirstPage: false,
    });
    cursorY = drawTableHeader(ops, cursorY);
  };

  const fontSize = 8;
  const lineH = 11;
  const cellPadY = 5;

  if (filtered.length === 0) {
    const emptyH = 28;
    const rowBottom = cursorY - emptyH;
    ops.push(
      pdfRectOp({
        x: MARGIN_X,
        y: rowBottom,
        w: CONTENT_W,
        h: emptyH,
        fillColor: '1 1 1',
        strokeColor: '0.84 0.87 0.90',
      })
    );
    ops.push(
      pdfAlignedTextOp({
        x: MARGIN_X,
        y: rowBottom + 10,
        width: CONTENT_W,
        text: 'Tidak ada data SRR pada rentang tanggal yang dipilih.',
        align: 'center',
        font: 'F1',
        size: 9,
        color: '0.35 0.42 0.51',
      })
    );
    cursorY = rowBottom;
  } else {
    filtered.forEach((srr, index) => {
      const items = getItemsFromSrr(srr);
      const itemLines = [];
      if (items.length === 0) {
        itemLines.push('-');
      } else {
        for (const item of items) {
          const wrapped = wrapText(
            `- ${formatItemText(item)}`,
            COL_WIDTH.items - 10,
            fontSize
          );
          itemLines.push(...wrapped);
        }
      }
      if (srr.catatan) {
        const noteWrapped = wrapText(
          `Catatan: ${srr.catatan}`,
          COL_WIDTH.items - 10,
          fontSize
        );
        itemLines.push(...noteWrapped);
      }

      const cellLines = {
        no: [String(index + 1)],
        nomor: wrapText(srr.nomor_srr || '-', COL_WIDTH.nomor - 10, fontSize, true),
        toko: wrapText(srr.toko || '-', COL_WIDTH.toko - 10, fontSize),
        tanggal: [formatTanggalPendek(srr.tanggal)],
        tanggal_cek: [formatTanggalPendek(srr.tanggal_cek)],
        status: [getStatusLabel(srr.status)],
        items: itemLines,
        nilai: [formatRupiah(srr.nilai)],
      };

      const maxLines = Math.max(
        1,
        ...Object.values(cellLines).map((arr) => arr.length)
      );
      const rowH = maxLines * lineH + cellPadY * 2;

      if (cursorY - rowH < MARGIN_BOTTOM + 28) {
        startNewPage();
      }

      const rowBottom = cursorY - rowH;
      const fillColor = index % 2 === 1 ? '0.973 0.980 0.988' : '1 1 1';

      ops.push(
        pdfRectOp({
          x: MARGIN_X,
          y: rowBottom,
          w: CONTENT_W,
          h: rowH,
          fillColor,
          strokeColor: '0.84 0.87 0.90',
          lineWidth: 0.45,
        })
      );

      let colX = MARGIN_X;
      for (const col of COLUMNS) {
        const lines = cellLines[col.key];
        const isBold = col.key === 'nomor' || col.key === 'nilai';
        const textColor =
          col.key === 'status' && srr.status === 'bermasalah'
            ? '0.725 0.110 0.110'
            : col.key === 'status'
            ? '0.016 0.471 0.341'
            : '0.06 0.09 0.16';

        lines.forEach((line, lineIdx) => {
          const textY = cursorY - cellPadY - (lineIdx + 1) * lineH + 2.5;
          ops.push(
            pdfAlignedTextOp({
              x: colX + 5,
              y: textY,
              width: col.width - 10,
              text: line,
              align: col.align,
              font: isBold ? 'F2' : 'F1',
              size: fontSize,
              color: textColor,
            })
          );
        });
        colX += col.width;
      }

      cursorY = rowBottom;
    });
  }

  // Total Row
  const totalH = 24;
  if (cursorY - totalH < MARGIN_BOTTOM + 16) {
    startNewPage();
  }
  const totalBottom = cursorY - totalH;
  ops.push(
    pdfRectOp({
      x: MARGIN_X,
      y: totalBottom,
      w: CONTENT_W,
      h: totalH,
      fillColor: '0.910 0.937 0.992',
      strokeColor: '0.114 0.306 0.847',
      lineWidth: 0.7,
    })
  );

  const leftTotalWidth = COLUMNS.slice(0, -1).reduce((s, c) => s + c.width, 0);
  ops.push(
    pdfTextOp({
      x: MARGIN_X + 8,
      y: totalBottom + 8,
      text: `TOTAL NILAI (${summary.totalSrr} SRR, ${summary.totalItems} item)`,
      font: 'F2',
      size: 9,
      color: '0.114 0.306 0.847',
    })
  );
  ops.push(
    pdfAlignedTextOp({
      x: MARGIN_X + leftTotalWidth + 5,
      y: totalBottom + 8,
      width: COL_WIDTH.nilai - 10,
      text: formatRupiah(summary.totalNilai),
      align: 'right',
      font: 'F2',
      size: 9.5,
      color: '0.06 0.09 0.16',
    })
  );

  pages.push(ops);

  // Add footers with page numbers
  const totalPages = pages.length;
  const pageStreams = pages.map((pageOps, idx) => {
    const footerY = 16;
    pageOps.push(
      pdfLineOp({
        x1: MARGIN_X,
        y1: footerY + 10,
        x2: MARGIN_X + CONTENT_W,
        y2: footerY + 10,
        strokeColor: '0.84 0.87 0.90',
        lineWidth: 0.5,
      })
    );
    pageOps.push(
      pdfTextOp({
        x: MARGIN_X,
        y: footerY,
        text: 'Cek BS - Laporan Bad Stock',
        font: 'F1',
        size: 7.5,
        color: '0.40 0.45 0.54',
      })
    );
    pageOps.push(
      pdfAlignedTextOp({
        x: MARGIN_X,
        y: footerY,
        width: CONTENT_W,
        text: `Halaman ${idx + 1} / ${totalPages}`,
        align: 'right',
        font: 'F1',
        size: 7.5,
        color: '0.40 0.45 0.54',
      })
    );
    return pageOps.join('\n');
  });

  return encodePdfDocument(pageStreams);
}

export function downloadReportPdf(srrList, options = {}) {
  const bytes = generateReportPdfBytes(srrList, options);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const start = options.startDate || 'awal';
  const end = options.endDate || 'akhir';
  const filename = `laporan-cek-bs-${start}-sd-${end}.pdf`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return filename;
}
