export const MAX_PHOTOS_PER_SRR = 10;

export const KONDISI_OPTIONS = [
  'Rusak',
  'Kedaluwarsa',
  'Bocor',
  'Penyok',
  'Lainnya',
];

export const STATUS_OPTIONS = [
  { value: 'sudah_dicek', label: 'Sudah Dicek' },
  { value: 'bermasalah', label: 'Bermasalah' },
];

export const STATUS_LABELS = {
  sudah_dicek: 'Sudah Dicek',
  bermasalah: 'Bermasalah',
};

const BULAN_PENDEK = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export function formatRupiah(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 'Rp 0';
  }
  const isNegative = num < 0;
  const abs = Math.abs(num);
  const rounded = Math.round(abs * 100) / 100;
  const intPart = Math.floor(rounded);
  const fracPart = Math.round((rounded - intPart) * 100);
  const intFormatted = String(intPart).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fracFormatted =
    fracPart > 0 ? `,${String(fracPart).padStart(2, '0')}` : '';
  return `${isNegative ? '-' : ''}Rp ${intFormatted}${fracFormatted}`;
}

export function parseRupiahInput(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  const text = String(raw ?? '').trim();
  if (!text) return 0;
  // Remove Rp prefix, spaces, and thousand separator dots; allow decimal comma
  const cleaned = text
    .replace(/^rp\.?\s*/i, '')
    .replace(/\s+/g, '')
    .replace(/\./g, '')
    .replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return NaN;
  }
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function getTodayDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getStartOfMonthString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export function formatTanggalPendek(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return '-';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIdx < 0 || monthIdx > 11) return isoDate;
  return `${day} ${BULAN_PENDEK[monthIdx]} ${year}`;
}

export function normalizeNomorSrr(nomor) {
  return String(nomor ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export function isDuplicateNomorSrr(nomorSrr, existingList = [], excludeId = null) {
  const target = normalizeNomorSrr(nomorSrr);
  if (!target) return false;
  return existingList.some((row) => {
    if (excludeId && row.id === excludeId) return false;
    return normalizeNomorSrr(row.nomor_srr) === target;
  });
}

export function isSupabaseDuplicateSrrError(error) {
  if (!error) return false;
  if (error.code === '23505') return true;
  const msg = String(error.message || error.details || '').toLowerCase();
  return (
    msg.includes('duplicate key') ||
    msg.includes('unique constraint') ||
    msg.includes('bs_srr_user_id_nomor_srr')
  );
}

export function getStatusLabel(status) {
  return STATUS_LABELS[status] || status || '-';
}

export function getItemsFromSrr(srr) {
  if (!srr) return [];
  if (Array.isArray(srr.bs_items)) return srr.bs_items;
  if (Array.isArray(srr.items)) return srr.items;
  return [];
}

export function normalizePhotoPaths(paths = []) {
  if (!Array.isArray(paths)) return [];
  const seen = new Set();
  const result = [];
  for (const raw of paths) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function getPhotoPathsFromSrr(srr) {
  if (!srr || typeof srr !== 'object') return [];
  const candidates = [];
  if (typeof srr.foto_path === 'string' && srr.foto_path.trim()) {
    candidates.push(srr.foto_path.trim());
  }
  if (Array.isArray(srr.foto_paths)) {
    for (const p of srr.foto_paths) {
      candidates.push(p);
    }
  }
  return normalizePhotoPaths(candidates);
}

export function buildPhotoPayload(paths = []) {
  const cleaned = normalizePhotoPaths(paths);
  return {
    foto_path: cleaned[0] || null,
    foto_paths: cleaned,
  };
}

export function getRemovedPhotoPaths(originalPaths = [], nextPaths = []) {
  const orig = normalizePhotoPaths(originalPaths);
  const nextSet = new Set(normalizePhotoPaths(nextPaths));
  return orig.filter((p) => !nextSet.has(p));
}

export function planPhotoAddition(
  currentCount,
  incomingItems = [],
  maxPhotos = MAX_PHOTOS_PER_SRR
) {
  const limit = Math.max(0, Number(maxPhotos) || 0);
  const current = Math.max(0, Number(currentCount) || 0);
  const list = Array.from(incomingItems || []).filter(Boolean);
  const remainingSlots = Math.max(0, limit - current);
  const accepted = list.slice(0, remainingSlots);
  const skippedCount = Math.max(0, list.length - accepted.length);
  const limitReached = current + accepted.length >= limit;
  return {
    accepted,
    skippedCount,
    remainingSlots,
    limitReached,
    maxPhotos: limit,
  };
}

export function filterAndSearchSrr(srrList = [], { query = '', status = 'semua' } = {}) {
  const q = String(query ?? '').trim().toLowerCase();
  return srrList.filter((srr) => {
    if (status && status !== 'semua' && srr.status !== status) {
      return false;
    }
    if (!q) return true;

    const nomor = String(srr.nomor_srr ?? '').toLowerCase();
    const toko = String(srr.toko ?? '').toLowerCase();
    const catatan = String(srr.catatan ?? '').toLowerCase();
    if (nomor.includes(q) || toko.includes(q) || catatan.includes(q)) {
      return true;
    }

    const items = getItemsFromSrr(srr);
    return items.some((item) => {
      const nama = String(item.nama ?? '').toLowerCase();
      const kode = String(item.kode ?? '').toLowerCase();
      const kondisi = String(item.kondisi ?? '').toLowerCase();
      return nama.includes(q) || kode.includes(q) || kondisi.includes(q);
    });
  });
}

export function groupSrrByDate(srrList = []) {
  const sorted = [...srrList].sort((a, b) => {
    const dateCmp = String(b.tanggal ?? '').localeCompare(String(a.tanggal ?? ''));
    if (dateCmp !== 0) return dateCmp;
    const createdCmp = String(b.created_at ?? '').localeCompare(
      String(a.created_at ?? '')
    );
    if (createdCmp !== 0) return createdCmp;
    return String(a.nomor_srr ?? '').localeCompare(String(b.nomor_srr ?? ''));
  });

  const groups = [];
  const map = new Map();

  for (const srr of sorted) {
    const key = srr.tanggal || 'Tanpa Tanggal';
    let group = map.get(key);
    if (!group) {
      group = {
        tanggal: key,
        label: key === 'Tanpa Tanggal' ? key : formatTanggalPendek(key),
        items: [],
        totalNilai: 0,
        bermasalahCount: 0,
      };
      map.set(key, group);
      groups.push(group);
    }
    group.items.push(srr);
    group.totalNilai += Number(srr.nilai) || 0;
    if (srr.status === 'bermasalah') {
      group.bermasalahCount += 1;
    }
  }

  return groups;
}

export function filterSrrByDateRange(srrList = [], startDate = '', endDate = '') {
  const start = String(startDate ?? '').trim();
  const end = String(endDate ?? '').trim();

  return [...srrList]
    .filter((srr) => {
      const tgl = String(srr.tanggal ?? '').slice(0, 10);
      if (!tgl) return false;
      if (start && tgl < start) return false;
      if (end && tgl > end) return false;
      return true;
    })
    .sort((a, b) => {
      const dateCmp = String(a.tanggal ?? '').localeCompare(String(b.tanggal ?? ''));
      if (dateCmp !== 0) return dateCmp;
      return String(a.nomor_srr ?? '').localeCompare(String(b.nomor_srr ?? ''));
    });
}

export function summarizeSrr(srrList = []) {
  let totalNilai = 0;
  let sudahDicekCount = 0;
  let bermasalahCount = 0;
  let totalItems = 0;

  for (const srr of srrList) {
    totalNilai += Number(srr.nilai) || 0;
    if (srr.status === 'bermasalah') {
      bermasalahCount += 1;
    } else if (srr.status === 'sudah_dicek') {
      sudahDicekCount += 1;
    }
    totalItems += getItemsFromSrr(srr).length;
  }

  return {
    totalSrr: srrList.length,
    totalNilai,
    sudahDicekCount,
    bermasalahCount,
    totalItems,
  };
}

export function formatItemText(item) {
  const nama = String(item.nama ?? '').trim();
  const kode = String(item.kode ?? '').trim();
  const pkg = Number(item.pkg) || 0;
  const frc = Number(item.frc) || 0;
  const kondisi = String(item.kondisi ?? '').trim();

  const qtyParts = [];
  if (pkg > 0 || frc === 0) qtyParts.push(`${pkg} PKG`);
  if (frc > 0) qtyParts.push(`${frc} FRC`);

  const kodePart = kode ? ` [${kode}]` : '';
  const kondisiPart = kondisi ? ` - ${kondisi}` : '';
  return `${nama}${kodePart} (${qtyParts.join(', ')}${kondisiPart})`;
}

export function escapeCsvCell(value) {
  const text = String(value ?? '');
  if (/[;"\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCsvReport(srrList = [], { startDate = '', endDate = '' } = {}) {
  const filtered =
    startDate || endDate ? filterSrrByDateRange(srrList, startDate, endDate) : srrList;
  const summary = summarizeSrr(filtered);

  const header = [
    'Nomor SRR',
    'Toko',
    'Tanggal SRR',
    'Tanggal Cek',
    'Nilai (Rp)',
    'Status',
    'Jumlah Item',
    'Daftar Item & Kondisi',
    'Catatan',
  ];

  const rows = [header.map(escapeCsvCell).join(';')];

  for (const srr of filtered) {
    const items = getItemsFromSrr(srr);
    const itemsText = items.map(formatItemText).join(' | ');
    const line = [
      srr.nomor_srr ?? '',
      srr.toko ?? '',
      srr.tanggal ?? '',
      srr.tanggal_cek ?? '',
      Number(srr.nilai) || 0,
      getStatusLabel(srr.status),
      items.length,
      itemsText,
      srr.catatan ?? '',
    ];
    rows.push(line.map(escapeCsvCell).join(';'));
  }

  rows.push(
    [
      'TOTAL',
      '',
      '',
      '',
      summary.totalNilai,
      `${summary.totalSrr} SRR (${summary.bermasalahCount} Bermasalah)`,
      summary.totalItems,
      '',
      '',
    ]
      .map(escapeCsvCell)
      .join(';')
  );

  return `\uFEFF${rows.join('\r\n')}\r\n`;
}

export function resolveItemKondisi(item) {
  const preset = String(item.kondisiPreset ?? item.kondisi ?? '').trim();
  if (preset === 'Lainnya') {
    const custom = String(item.kondisiCustom ?? '').trim();
    return custom || 'Lainnya';
  }
  return preset || 'Rusak';
}

export function sanitizeItemDrafts(drafts = []) {
  const cleaned = [];
  for (const draft of drafts) {
    const nama = String(draft.nama ?? '').trim();
    const kode = String(draft.kode ?? '').trim();
    const pkg = Math.max(0, parseInt(draft.pkg, 10) || 0);
    const frc = Math.max(0, parseInt(draft.frc, 10) || 0);
    const kondisi = resolveItemKondisi(draft);

    const hasAnyInput = Boolean(nama || kode || pkg > 0 || frc > 0);
    if (!hasAnyInput) continue;

    cleaned.push({
      nama,
      kode: kode || null,
      pkg,
      frc,
      kondisi,
    });
  }
  return cleaned;
}

export function validateSrrForm(form, existingList = [], excludeId = null) {
  const errors = {};
  const nomorSrr = String(form.nomor_srr ?? '').trim();
  const toko = String(form.toko ?? '').trim();
  const tanggal = String(form.tanggal ?? '').trim();
  const rawTanggalCek = String(form.tanggal_cek ?? '').trim();
  const tanggalCek = rawTanggalCek || getTodayDateString();
  const nilai = parseRupiahInput(form.nilai);
  const status = form.status === 'bermasalah' ? 'bermasalah' : 'sudah_dicek';

  if (!nomorSrr) {
    errors.nomor_srr = 'Nomor SRR wajib diisi.';
  } else if (isDuplicateNomorSrr(nomorSrr, existingList, excludeId)) {
    errors.nomor_srr = 'Nomor SRR ini sudah ada';
  }

  if (!toko) {
    errors.toko = 'Nama toko wajib diisi.';
  }

  if (!isValidIsoDate(tanggal)) {
    errors.tanggal = 'Tanggal SRR tidak valid.';
  }

  if (!isValidIsoDate(tanggalCek)) {
    errors.tanggal_cek = 'Tanggal cek tidak valid.';
  }

  if (!Number.isFinite(nilai) || nilai < 0) {
    errors.nilai = 'Nilai Rp harus berupa angka 0 atau lebih.';
  }

  const sanitizedItems = sanitizeItemDrafts(form.items || []);
  for (let i = 0; i < sanitizedItems.length; i += 1) {
    if (!sanitizedItems[i].nama) {
      errors.items = `Baris item #${i + 1}: nama barang wajib diisi.`;
      break;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      nomor_srr: nomorSrr,
      toko,
      tanggal,
      tanggal_cek: tanggalCek,
      nilai: Number.isFinite(nilai) ? nilai : 0,
      catatan: String(form.catatan ?? '').trim(),
      status,
      items: sanitizedItems,
    },
  };
}

export function generateUuid() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const hex = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < 36; i += 1) {
    if (i === 8 || i === 13 || i === 18 || i === 23) {
      out += '-';
    } else if (i === 14) {
      out += '4';
    } else {
      const r = Math.floor(Math.random() * 16);
      out += hex[i === 19 ? (r & 0x3) | 0x8 : r];
    }
  }
  return out;
}
