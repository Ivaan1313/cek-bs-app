import { KONDISI_OPTIONS } from './bsLogic.js';

export const MAX_IMAGE_PAYLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_ITEMS_COUNT = 100;

export const FIELD_MAX_LENGTHS = {
  nomor_srr: 80,
  toko: 120,
  item_nama: 150,
  item_kode: 60,
  item_kondisi: 80,
};

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

export const SRR_OCR_PROMPT = `Kamu adalah pembaca dokumen SRR (Sales Return Request / retur Bad Stock) di Indonesia.
Ekstrak informasi dari foto dokumen ini dan balas HANYA dengan satu objek JSON ketat tanpa teks lain dan tanpa blok markdown.

Format JSON wajib:
{"nomor_srr":"","toko":"","tanggal":"","nilai":0,"items":[{"nama":"","kode":"","pkg":0,"frc":0,"kondisi":""}]}

Aturan ketat:
- nomor_srr: string nomor dokumen SRR/retur (kosong "" jika tidak terbaca).
- toko: HANYA nama toko/outlet saja, singkat, tanpa alamat, tanpa kota, tanpa kode outlet. Ambil dari baris nama di bawah "Terima dari" atau dari "Pengiriman ke" (nama sebelum tanda hubung kota). Contoh: dokumen bertuliskan "201560 AFONG PS WARUNG BUNCIT LOS A 77 BANGKA JAKARTA SELATAN" dan "Pengiriman ke: AFONG - JAKARTA SELATAN" maka toko = "AFONG" saja. Kosong "" jika tidak terbaca.
- tanggal: string format YYYY-MM-DD (konversi jika di dokumen DD/MM/YYYY atau sejenisnya; kosong "" jika tidak terbaca).
- nilai: angka rupiah >= 0 tanpa simbol Rp dan tanpa pemisah ribuan (0 jika tidak terbaca).
- items: array daftar barang retur/BS. Tiap item berisi:
  - nama: string nama barang.
  - kode: string kode/SKU barang (kosong "" jika tidak ada).
  - pkg dan frc: PENTING, di dokumen SRR kuantitas tiap item tertulis sebagai DUA angka berdampingan di kolom KWANTITAS. Angka SEBELAH KIRI selalu PKG (karton), angka SEBELAH KANAN selalu FRC (pcs/eceran). Jangan pernah tertukar. Contoh baris tertulis "2    0" berarti pkg=2, frc=0. Contoh "0    5" berarti pkg=0, frc=5. Contoh "1    12" berarti pkg=1, frc=12. Jika hanya satu angka terbaca di kolom kuantitas, angka itu PKG dan frc=0, kecuali dokumen jelas menulis satuan pcs. Abaikan tanda centang/tulisan tangan di antara kedua angka itu. pkg dan frc angka bulat >= 0.
  - kondisi: string alasan/kondisi BS seperti Rusak, Kedaluwarsa, Bocor, Penyok, atau keterangan lain (kosong "" jika tidak tertulis).
- Field yang tidak terbaca wajib diisi "" (string), 0 (angka), atau [] (array).
- Jika foto bukan dokumen SRR/retur Bad Stock atau tidak terbaca sama sekali, kembalikan semua kosong: {"nomor_srr":"","toko":"","tanggal":"","nilai":0,"items":[]}.`;

function sanitizeString(value, maxLength) {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return '';
  }
  const trimmed = String(value).replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength).trim() : trimmed;
}

export function normalizeIsoDate(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return '';

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return '';
  }

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return '';
  }

  return trimmed;
}

export function normalizeNonNegativeNumber(
  raw,
  { integer = false, max = 999_999_999_999 } = {}
) {
  let num = NaN;

  if (typeof raw === 'number') {
    num = raw;
  } else if (typeof raw === 'string') {
    let cleaned = raw
      .trim()
      .replace(/^rp\.?\s*/i, '')
      .replace(/\s+/g, '');

    if (!cleaned) return 0;

    if (cleaned.includes('.') && cleaned.includes(',')) {
      const lastDot = cleaned.lastIndexOf('.');
      const lastComma = cleaned.lastIndexOf(',');
      if (lastComma > lastDot) {
        // Format Indonesia: 1.250.000,50
        cleaned = cleaned.replace(/\./g, '').replace(',', '.');
      } else {
        // Format internasional: 1,250,000.50
        cleaned = cleaned.replace(/,/g, '');
      }
    } else if (/^-?\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      // Pemisah ribuan titik (contoh: 150.000 atau 1.250.000)
      cleaned = cleaned.replace(/\./g, '');
    } else if (/^-?\d{1,3}(,\d{3})+$/.test(cleaned)) {
      // Pemisah ribuan koma (contoh: 150,000)
      cleaned = cleaned.replace(/,/g, '');
    } else if (cleaned.includes(',')) {
      // Desimal koma (contoh: 12500,5)
      cleaned = cleaned.replace(',', '.');
    }

    if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
      num = Number(cleaned);
    }
  }

  if (!Number.isFinite(num) || num <= 0) {
    return 0;
  }

  const clamped = Math.min(num, max);
  if (integer) {
    return Math.floor(clamped);
  }
  return Math.round(clamped * 100) / 100;
}

export function normalizeSrrScanResult(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};

  const nomor_srr = sanitizeString(src.nomor_srr, FIELD_MAX_LENGTHS.nomor_srr);
  const toko = sanitizeString(src.toko, FIELD_MAX_LENGTHS.toko);
  const tanggal = normalizeIsoDate(src.tanggal);
  const nilai = normalizeNonNegativeNumber(src.nilai, { integer: false });

  const rawItems = Array.isArray(src.items) ? src.items : [];
  const items = [];

  for (let i = 0; i < rawItems.length && items.length < MAX_ITEMS_COUNT; i += 1) {
    const entry = rawItems[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }

    const nama = sanitizeString(entry.nama, FIELD_MAX_LENGTHS.item_nama);
    const kode = sanitizeString(entry.kode, FIELD_MAX_LENGTHS.item_kode);
    const pkg = normalizeNonNegativeNumber(entry.pkg, { integer: true, max: 999_999 });
    const frc = normalizeNonNegativeNumber(entry.frc, { integer: true, max: 999_999 });
    const kondisi = sanitizeString(entry.kondisi, FIELD_MAX_LENGTHS.item_kondisi);

    if (!nama && !kode && pkg === 0 && frc === 0 && !kondisi) {
      continue;
    }

    items.push({ nama, kode, pkg, frc, kondisi });
  }

  return {
    nomor_srr,
    toko,
    tanggal,
    nilai,
    items,
  };
}

export function isSrrScanResultEmpty(data) {
  if (!data || typeof data !== 'object') return true;
  const hasNomor = Boolean(String(data.nomor_srr ?? '').trim());
  const hasToko = Boolean(String(data.toko ?? '').trim());
  const hasTanggal = Boolean(String(data.tanggal ?? '').trim());
  const hasNilai = Number(data.nilai) > 0;
  const hasItems = Array.isArray(data.items) && data.items.length > 0;
  return !hasNomor && !hasToko && !hasTanggal && !hasNilai && !hasItems;
}

function tryParsePlainObject(candidate) {
  try {
    const parsed = JSON.parse(candidate);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ok: true, value: parsed };
    }
    return { ok: false };
  } catch {
    return { ok: false };
  }
}

function findBalancedJsonObjects(text) {
  const blocks = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start !== -1) {
          blocks.push(text.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }

  return blocks;
}

export function extractJsonObjectFromText(text) {
  if (typeof text !== 'string' || !text.trim()) {
    return {
      ok: false,
      error: 'Respons pembaca otomatis kosong atau tidak valid.',
    };
  }

  const trimmed = text.trim();

  // 1. Coba parse JSON langsung
  const direct = tryParsePlainObject(trimmed);
  if (direct.ok) {
    return direct;
  }

  // 2. Coba ekstrak dari blok kode markdown ```json ... ``` atau ``` ... ```
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match;
  while ((match = fenceRegex.exec(trimmed)) !== null) {
    const fenced = tryParsePlainObject(match[1].trim());
    if (fenced.ok) {
      return fenced;
    }
  }

  // 3. Coba cari blok objek JSON seimbang { ... } di dalam teks
  const candidates = findBalancedJsonObjects(trimmed);
  for (const block of candidates) {
    const parsed = tryParsePlainObject(block);
    if (parsed.ok) {
      return parsed;
    }
  }

  return {
    ok: false,
    error: 'Hasil baca otomatis bukan format JSON valid. Silakan isi manual.',
  };
}

export function parseGeminiSrrResponse(geminiPayload) {
  if (!geminiPayload || typeof geminiPayload !== 'object') {
    return {
      ok: false,
      error: 'Respons layanan baca otomatis tidak valid. Silakan isi manual.',
    };
  }

  const candidates = Array.isArray(geminiPayload.candidates)
    ? geminiPayload.candidates
    : [];
  const firstCandidate = candidates[0];
  const parts = Array.isArray(firstCandidate?.content?.parts)
    ? firstCandidate.content.parts
    : [];

  const combinedText = parts
    .filter((part) => typeof part?.text === 'string')
    .map((part) => part.text)
    .join('\n')
    .trim();

  if (!combinedText) {
    return {
      ok: false,
      error: 'Layanan baca otomatis tidak mengembalikan teks hasil. Silakan isi manual.',
    };
  }

  const extracted = extractJsonObjectFromText(combinedText);
  if (!extracted.ok) {
    return extracted;
  }

  return {
    ok: true,
    data: normalizeSrrScanResult(extracted.value),
  };
}

export function validateScanRequestPayload(
  payload,
  { maxBytes = MAX_IMAGE_PAYLOAD_BYTES } = {}
) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      ok: false,
      status: 400,
      error: 'Payload JSON tidak valid.',
    };
  }

  const rawBase64 = payload.image_base64;
  if (typeof rawBase64 !== 'string' || !rawBase64.trim()) {
    return {
      ok: false,
      status: 400,
      error: 'Data foto (image_base64) wajib diisi.',
    };
  }

  if (rawBase64.length > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: 'Ukuran foto terlalu besar (maksimal 4 MB).',
    };
  }

  if (/^data:/i.test(rawBase64.trim())) {
    return {
      ok: false,
      status: 400,
      error: 'Kirim image_base64 tanpa prefix data URI.',
    };
  }

  const cleanedBase64 = rawBase64.replace(/\s+/g, '');
  if (cleanedBase64.length > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: 'Ukuran foto terlalu besar (maksimal 4 MB).',
    };
  }

  if (
    cleanedBase64.length < 16 ||
    cleanedBase64.length % 4 === 1 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanedBase64)
  ) {
    return {
      ok: false,
      status: 400,
      error: 'Format base64 foto tidak valid.',
    };
  }

  const rawMime = typeof payload.mime_type === 'string' ? payload.mime_type.trim().toLowerCase() : '';
  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

  if (!ALLOWED_IMAGE_MIME_TYPES.has(normalizedMime)) {
    return {
      ok: false,
      status: 400,
      error: 'Tipe gambar tidak didukung. Gunakan JPEG, PNG, atau WEBP.',
    };
  }

  return {
    ok: true,
    image_base64: cleanedBase64,
    mime_type: normalizedMime,
  };
}

export function mapScannedKondisiToForm(rawKondisi) {
  const cleaned = sanitizeString(rawKondisi, FIELD_MAX_LENGTHS.item_kondisi);
  if (!cleaned) {
    return { kondisiPreset: 'Rusak', kondisiCustom: '' };
  }

  const lower = cleaned.toLowerCase();
  for (const opt of KONDISI_OPTIONS) {
    if (opt !== 'Lainnya' && opt.toLowerCase() === lower) {
      return { kondisiPreset: opt, kondisiCustom: '' };
    }
  }

  if (
    lower === 'expired' ||
    lower === 'exp' ||
    lower === 'kadaluarsa' ||
    lower === 'kadaluwarsa'
  ) {
    return { kondisiPreset: 'Kedaluwarsa', kondisiCustom: '' };
  }

  return {
    kondisiPreset: 'Lainnya',
    kondisiCustom: cleaned,
  };
}

export function mergeScannedDataIntoForm(currentForm, scannedData, allocateItemId) {
  const normalized = normalizeSrrScanResult(scannedData);
  if (isSrrScanResultEmpty(normalized)) {
    return {
      empty: true,
      appliedFields: [],
      nextForm: currentForm,
    };
  }

  const nextForm = { ...currentForm };
  const appliedFields = [];

  if (normalized.nomor_srr) {
    nextForm.nomorSrr = normalized.nomor_srr;
    appliedFields.push('nomor_srr');
  }

  if (normalized.toko) {
    nextForm.toko = normalized.toko;
    appliedFields.push('toko');
  }

  if (normalized.tanggal) {
    nextForm.tanggal = normalized.tanggal;
    appliedFields.push('tanggal');
  }

  if (normalized.nilai > 0) {
    nextForm.nilai = String(normalized.nilai);
    appliedFields.push('nilai');
  }

  if (normalized.items.length > 0) {
    nextForm.items = normalized.items.map((item, idx) => {
      const kondisiMapped = mapScannedKondisiToForm(item.kondisi);
      const localId = typeof allocateItemId === 'function' ? allocateItemId() : idx + 1;
      return {
        localId,
        nama: item.nama,
        kode: item.kode,
        pkg: String(item.pkg),
        frc: String(item.frc),
        kondisiPreset: kondisiMapped.kondisiPreset,
        kondisiCustom: kondisiMapped.kondisiCustom,
      };
    });
    appliedFields.push('items');
  }

  return {
    empty: false,
    appliedFields,
    nextForm,
  };
}

export function normalizeNomorSrrForCompare(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    return '';
  }
  return String(raw)
    .trim()
    .toUpperCase()
    .replace(/[\s\-\u2010-\u2015]+/g, '');
}

export function mergeMultipleScanResults(results) {
  const list = Array.isArray(results) ? results : [];
  const normalizedResults = list.map((entry) => normalizeSrrScanResult(entry));

  const seenNomorKeys = new Map(); // normalizedKey -> first display nomor_srr
  const photoNumbers = [];
  const numberedResults = [];

  for (let i = 0; i < normalizedResults.length; i += 1) {
    const res = normalizedResults[i];
    const compareKey = normalizeNomorSrrForCompare(res.nomor_srr);
    if (compareKey) {
      numberedResults.push(res);
      photoNumbers.push({
        photoIndex: i + 1,
        nomor_srr: res.nomor_srr,
      });
      if (!seenNomorKeys.has(compareKey)) {
        seenNomorKeys.set(compareKey, res.nomor_srr);
      }
    }
  }

  const nomorList = Array.from(seenNomorKeys.values());

  if (seenNomorKeys.size > 1) {
    return {
      ok: false,
      error: 'Hanya diperbolehkan 1 SRR',
      nomorList,
      photoNumbers,
    };
  }

  const headerSources =
    numberedResults.length > 0 ? numberedResults : normalizedResults;

  let nomor_srr = '';
  let toko = '';
  let tanggal = '';
  let nilai = 0;

  for (const src of headerSources) {
    if (!nomor_srr && src.nomor_srr) {
      nomor_srr = src.nomor_srr;
    }
    if (!toko && src.toko) {
      toko = src.toko;
    }
    if (!tanggal && src.tanggal) {
      tanggal = src.tanggal;
    }
    if (src.nilai > nilai) {
      nilai = src.nilai;
    }
  }

  const mergedItems = [];
  const seenItemKeys = new Set();

  for (const src of normalizedResults) {
    for (const item of src.items) {
      if (mergedItems.length >= MAX_ITEMS_COUNT) {
        break;
      }
      const key = `${item.nama.trim().toLowerCase()}\u0000${item.kode
        .trim()
        .toLowerCase()}\u0000${item.pkg}\u0000${item.frc}`;
      if (seenItemKeys.has(key)) {
        continue;
      }
      seenItemKeys.add(key);
      mergedItems.push({ ...item });
    }
    if (mergedItems.length >= MAX_ITEMS_COUNT) {
      break;
    }
  }

  return {
    ok: true,
    data: {
      nomor_srr,
      toko,
      tanggal,
      nilai,
      items: mergedItems,
    },
    nomorList,
    photoNumbers,
  };
}
