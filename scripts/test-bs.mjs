import assert from 'node:assert/strict';
import {
  MAX_PHOTOS_PER_SRR,
  buildCsvReport,
  buildPhotoPayload,
  filterAndSearchSrr,
  filterSrrByDateRange,
  formatRupiah,
  formatTanggalPendek,
  getPhotoPathsFromSrr,
  getRemovedPhotoPaths,
  getTodayDateString,
  groupSrrByDate,
  isDuplicateNomorSrr,
  isSupabaseDuplicateSrrError,
  normalizeNomorSrr,
  normalizePhotoPaths,
  parseRupiahInput,
  planPhotoAddition,
  summarizeSrr,
  validateSrrForm,
} from '../src/lib/bsLogic.js';
import { generateReportPdfBytes } from '../src/lib/pdfGenerator.js';
import {
  MAX_IMAGE_PAYLOAD_BYTES,
  MAX_ITEMS_COUNT,
  extractJsonObjectFromText,
  isSrrScanResultEmpty,
  mapScannedKondisiToForm,
  mergeMultipleScanResults,
  mergeScannedDataIntoForm,
  normalizeIsoDate,
  normalizeNomorSrrForCompare,
  normalizeNonNegativeNumber,
  normalizeSrrScanResult,
  parseGeminiSrrResponse,
  validateScanRequestPayload,
} from '../src/lib/srrOcr.js';
import bacaSrrHandler from '../api/baca-srr.js';

let passed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

const sampleSrr = [
  {
    id: '1',
    nomor_srr: 'SRR-2026-001',
    toko: 'Toko Makmur Jaya',
    tanggal: '2026-12-28',
    tanggal_cek: '2026-12-30',
    nilai: 150000,
    catatan: 'Dus basah bagian bawah',
    status: 'sudah_dicek',
    created_at: '2026-12-28T09:00:00Z',
    bs_items: [
      { id: 'i1', nama: 'Mie Instan Kuah', kode: 'SKU-101', pkg: 2, frc: 4, kondisi: 'Rusak' },
      { id: 'i2', nama: 'Saus Botol 340ml', kode: 'SKU-202', pkg: 0, frc: 3, kondisi: 'Bocor' },
    ],
  },
  {
    id: '2',
    nomor_srr: 'SRR-2026-002',
    toko: 'Warung Sumber Rezeki',
    tanggal: '2026-12-29',
    tanggal_cek: '2026-12-29',
    nilai: 275500,
    catatan: null,
    status: 'bermasalah',
    created_at: '2026-12-29T08:15:00Z',
    bs_items: [
      { id: 'i3', nama: 'Susu Kaleng 370g', kode: 'MILK-99', pkg: 1, frc: 2, kondisi: 'Penyok' },
    ],
  },
  {
    id: '3',
    nomor_srr: 'SRR-2026-003',
    toko: 'Minimarket Harapan',
    tanggal: '2026-11-15',
    tanggal_cek: '2026-11-16',
    nilai: 80000,
    catatan: 'Expired bulan lalu',
    status: 'sudah_dicek',
    created_at: '2026-11-15T10:00:00Z',
    bs_items: [
      { id: 'i4', nama: 'Biskuit Cokelat', kode: 'BSK-05', pkg: 3, frc: 0, kondisi: 'Kedaluwarsa' },
    ],
  },
];

test('formatRupiah memformat angka positif, nol, negatif, dan desimal', () => {
  assert.equal(formatRupiah(0), 'Rp 0');
  assert.equal(formatRupiah(150000), 'Rp 150.000');
  assert.equal(formatRupiah(1250000.5), 'Rp 1.250.000,50');
  assert.equal(formatRupiah(-45000), '-Rp 45.000');
  assert.equal(formatRupiah(null), 'Rp 0');
  assert.equal(formatRupiah('invalid'), 'Rp 0');
});

test('parseRupiahInput mengurai input teks rupiah Indonesia', () => {
  assert.equal(parseRupiahInput('150.000'), 150000);
  assert.equal(parseRupiahInput('Rp 275.500'), 275500);
  assert.equal(parseRupiahInput(''), 0);
  assert.equal(parseRupiahInput('12.500,5'), 12500.5);
  assert.ok(Number.isNaN(parseRupiahInput('abc')));
});

test('formatTanggalPendek memformat ISO date ke Bahasa Indonesia', () => {
  assert.equal(formatTanggalPendek('2026-12-29'), '29 Des 2026');
  assert.equal(formatTanggalPendek('2026-05-01'), '1 Mei 2026');
});

test('filterAndSearchSrr memfilter status dan mencari nomor SRR, toko, nama item, kode', () => {
  assert.equal(filterAndSearchSrr(sampleSrr, { status: 'semua' }).length, 3);
  assert.equal(filterAndSearchSrr(sampleSrr, { status: 'bermasalah' }).length, 1);
  assert.equal(filterAndSearchSrr(sampleSrr, { status: 'sudah_dicek' }).length, 2);

  // Cari berdasarkan nomor SRR
  assert.equal(filterAndSearchSrr(sampleSrr, { query: '002' })[0].id, '2');
  // Cari berdasarkan nama toko
  assert.equal(filterAndSearchSrr(sampleSrr, { query: 'makmur' })[0].id, '1');
  // Cari berdasarkan nama item
  assert.equal(filterAndSearchSrr(sampleSrr, { query: 'saus botol' })[0].id, '1');
  // Cari berdasarkan kode item
  assert.equal(filterAndSearchSrr(sampleSrr, { query: 'milk-99' })[0].id, '2');
  // Gabungan pencarian + status
  assert.equal(
    filterAndSearchSrr(sampleSrr, { query: 'milk-99', status: 'sudah_dicek' }).length,
    0
  );
});

test('groupSrrByDate mengelompokkan dan mengurutkan tanggal terbaru dulu', () => {
  const groups = groupSrrByDate(sampleSrr);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].tanggal, '2026-12-29');
  assert.equal(groups[0].totalNilai, 275500);
  assert.equal(groups[0].bermasalahCount, 1);
  assert.equal(groups[1].tanggal, '2026-12-28');
  assert.equal(groups[2].tanggal, '2026-11-15');
});

test('filterSrrByDateRange dan summarizeSrr menghitung total laporan akurat', () => {
  const decOnly = filterSrrByDateRange(sampleSrr, '2026-12-01', '2026-12-31');
  assert.equal(decOnly.length, 2);
  assert.equal(decOnly[0].tanggal, '2026-12-28');
  assert.equal(decOnly[1].tanggal, '2026-12-29');

  const summary = summarizeSrr(decOnly);
  assert.equal(summary.totalSrr, 2);
  assert.equal(summary.totalNilai, 425500);
  assert.equal(summary.sudahDicekCount, 1);
  assert.equal(summary.bermasalahCount, 1);
  assert.equal(summary.totalItems, 3);
});

test('validasi nomor SRR dobel dan error unique constraint Supabase', () => {
  assert.equal(normalizeNomorSrr('  srr-2026-001  '), 'SRR-2026-001');
  assert.equal(isDuplicateNomorSrr('srr-2026-001', sampleSrr), true);
  assert.equal(isDuplicateNomorSrr('SRR-2026-001', sampleSrr, '1'), false);
  assert.equal(isDuplicateNomorSrr('SRR-2026-999', sampleSrr), false);

  assert.equal(isSupabaseDuplicateSrrError({ code: '23505' }), true);
  assert.equal(
    isSupabaseDuplicateSrrError({ message: 'duplicate key value violates unique constraint' }),
    true
  );
  assert.equal(isSupabaseDuplicateSrrError({ message: 'network error' }), false);

  const dupValidation = validateSrrForm(
    {
      nomor_srr: ' srr-2026-002 ',
      toko: 'Toko Baru',
      tanggal: '2026-12-29',
      nilai: '50000',
      status: 'sudah_dicek',
      items: [],
    },
    sampleSrr
  );
  assert.equal(dupValidation.valid, false);
  assert.equal(dupValidation.errors.nomor_srr, 'Nomor SRR ini sudah ada');
});

test('validateSrrForm memvalidasi tanggal_cek (valid, kosong -> hari ini, format/tanggal tidak valid)', () => {
  const today = getTodayDateString();

  // tanggal_cek valid YYYY-MM-DD
  const validRes = validateSrrForm(
    {
      nomor_srr: 'SRR-2026-101',
      toko: 'Toko Cempaka',
      tanggal: '2026-12-20',
      tanggal_cek: '2026-12-30',
      nilai: '100000',
      status: 'sudah_dicek',
      items: [],
    },
    sampleSrr
  );
  assert.equal(validRes.valid, true);
  assert.equal(validRes.data.tanggal, '2026-12-20');
  assert.equal(validRes.data.tanggal_cek, '2026-12-30');

  // tanggal_cek kosong / tidak diisi -> pakai hari ini
  const emptyRes = validateSrrForm(
    {
      nomor_srr: 'SRR-2026-102',
      toko: 'Toko Melati',
      tanggal: '2026-12-20',
      tanggal_cek: '   ',
      nilai: '0',
      status: 'sudah_dicek',
      items: [],
    },
    sampleSrr
  );
  assert.equal(emptyRes.valid, true);
  assert.equal(emptyRes.data.tanggal_cek, today);

  const omittedRes = validateSrrForm(
    {
      nomor_srr: 'SRR-2026-103',
      toko: 'Toko Melati',
      tanggal: '2026-12-20',
      nilai: '0',
      status: 'sudah_dicek',
      items: [],
    },
    sampleSrr
  );
  assert.equal(omittedRes.valid, true);
  assert.equal(omittedRes.data.tanggal_cek, today);

  // format tanggal_cek salah
  const badFormatRes = validateSrrForm(
    {
      nomor_srr: 'SRR-2026-104',
      toko: 'Toko Melati',
      tanggal: '2026-12-20',
      tanggal_cek: '30/12/2026',
      nilai: '0',
      status: 'sudah_dicek',
      items: [],
    },
    sampleSrr
  );
  assert.equal(badFormatRes.valid, false);
  assert.ok(badFormatRes.errors.tanggal_cek);

  // tanggal kalender tidak valid (30 Feb)
  const badCalendarRes = validateSrrForm(
    {
      nomor_srr: 'SRR-2026-105',
      toko: 'Toko Melati',
      tanggal: '2026-12-20',
      tanggal_cek: '2026-02-30',
      nilai: '0',
      status: 'sudah_dicek',
      items: [],
    },
    sampleSrr
  );
  assert.equal(badCalendarRes.valid, false);
  assert.ok(badCalendarRes.errors.tanggal_cek);
});

test('buildCsvReport menghasilkan UTF-8 BOM, kolom Tanggal SRR & Tanggal Cek, dan delimiter titik koma Excel Indonesia', () => {
  const csv = buildCsvReport(sampleSrr, {
    startDate: '2026-12-01',
    endDate: '2026-12-31',
  });
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.ok(
    csv.includes(
      'Nomor SRR;Toko;Tanggal SRR;Tanggal Cek;Nilai (Rp);Status;Jumlah Item;Daftar Item & Kondisi;Catatan'
    )
  );
  assert.ok(
    csv.includes(
      'SRR-2026-001;Toko Makmur Jaya;2026-12-28;2026-12-30;150000;Sudah Dicek;2;'
    )
  );
  assert.ok(csv.includes('TOTAL;;;;425500;2 SRR (1 Bermasalah);3;;'));
});

test('generateReportPdfBytes menghasilkan dokumen PDF 1.4 valid berisi tabel Tanggal SRR, Tanggal Cek, dan total', () => {
  const bytes = generateReportPdfBytes(sampleSrr, {
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    printedAt: '29 Des 2026 10:00',
  });
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.length > 500);
  const text = new TextDecoder('latin1').decode(bytes);
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.includes('LAPORAN CEK BS \\(BAD STOCK\\)'));
  assert.ok(text.includes('Tanggal SRR'));
  assert.ok(text.includes('Tanggal Cek'));
  assert.ok(text.includes('30 Des 2026'));
  assert.ok(text.includes('SRR-2026-001'));
  assert.ok(text.includes('Rp 425.500'));
  assert.ok(text.includes('xref'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));

  // Verifikasi byte offset xref menunjuk tepat ke awal objek 1
  const xrefMatch = /xref\n0 \d+\n0000000000 65535 f \n(\d{10}) 00000 n /.exec(text);
  assert.ok(xrefMatch);
  const obj1Offset = Number(xrefMatch[1]);
  assert.equal(text.slice(obj1Offset, obj1Offset + 7), '1 0 obj');
});

await test('extractJsonObjectFromText mengurai JSON langsung, markdown fence, teks campuran, dan menolak non-JSON', () => {
  const direct = extractJsonObjectFromText('{"nomor_srr":"SRR-1","nilai":1000}');
  assert.equal(direct.ok, true);
  assert.equal(direct.value.nomor_srr, 'SRR-1');

  const fenced = extractJsonObjectFromText(
    'Berikut hasil pembacaan dokumen:\n```json\n{"nomor_srr":"SRR-2","toko":"Toko A"}\n```\nSemoga membantu.'
  );
  assert.equal(fenced.ok, true);
  assert.equal(fenced.value.nomor_srr, 'SRR-2');

  const mixed = extractJsonObjectFromText(
    'Hasil OCR: {"nomor_srr":"SRR-3","toko":"Toko {B}","items":[]} selesai.'
  );
  assert.equal(mixed.ok, true);
  assert.equal(mixed.value.toko, 'Toko {B}');

  const nonJson = extractJsonObjectFromText('Maaf, foto terlalu buram untuk dibaca.');
  assert.equal(nonJson.ok, false);

  const arrayOnly = extractJsonObjectFromText('[1, 2, 3]');
  assert.equal(arrayOnly.ok, false);
});

await test('normalizeIsoDate dan normalizeNonNegativeNumber menormalisasi tanggal dan angka', () => {
  assert.equal(normalizeIsoDate('2026-12-30'), '2026-12-30');
  assert.equal(normalizeIsoDate('  2024-02-29  '), '2024-02-29');
  assert.equal(normalizeIsoDate('2026-02-29'), '');
  assert.equal(normalizeIsoDate('2026-13-01'), '');
  assert.equal(normalizeIsoDate('30/12/2026'), '');
  assert.equal(normalizeIsoDate(null), '');

  assert.equal(normalizeNonNegativeNumber(150000), 150000);
  assert.equal(normalizeNonNegativeNumber('Rp 150.000'), 150000);
  assert.equal(normalizeNonNegativeNumber('1.250.000,50'), 1250000.5);
  assert.equal(normalizeNonNegativeNumber('150,000'), 150000);
  assert.equal(normalizeNonNegativeNumber(-500), 0);
  assert.equal(normalizeNonNegativeNumber('bukan-angka'), 0);
  assert.equal(normalizeNonNegativeNumber('4.8', { integer: true }), 4);
  assert.equal(normalizeNonNegativeNumber(-3, { integer: true }), 0);
});

await test('normalizeSrrScanResult membatasi panjang string, jumlah item maks 100, dan membuang item kosong', () => {
  const manyItems = Array.from({ length: 130 }, (_, idx) => ({
    nama: `  Produk ${idx + 1} ${'X'.repeat(200)} `,
    kode: `  SKU-${idx + 1}-${'K'.repeat(80)} `,
    pkg: idx === 0 ? -5 : '2',
    frc: idx === 0 ? '3.9' : -1,
    kondisi: '  Bocor  ',
  }));
  manyItems.unshift({ nama: '  ', kode: '', pkg: 0, frc: 0, kondisi: '' });

  const normalized = normalizeSrrScanResult({
    nomor_srr: `  SRR-999 ${'A'.repeat(120)} `,
    toko: `  Toko   Maju   ${'B'.repeat(150)} `,
    tanggal: '2026-02-30',
    nilai: '-9999',
    items: manyItems,
  });

  assert.ok(normalized.nomor_srr.length <= 80);
  assert.ok(normalized.toko.length <= 120);
  assert.equal(normalized.tanggal, '');
  assert.equal(normalized.nilai, 0);
  assert.equal(normalized.items.length, MAX_ITEMS_COUNT);
  assert.equal(normalized.items[0].pkg, 0);
  assert.equal(normalized.items[0].frc, 3);
  assert.equal(normalized.items[0].kondisi, 'Bocor');
  assert.ok(normalized.items[0].nama.length <= 150);
  assert.ok(normalized.items[0].kode.length <= 60);
});

await test('parseGeminiSrrResponse dan isSrrScanResultEmpty menangani respons valid dan kosong', () => {
  const okRes = parseGeminiSrrResponse({
    candidates: [
      {
        content: {
          parts: [
            {
              text: '```json\n{"nomor_srr":"SRR-77","toko":"Toko Berkah","tanggal":"2026-12-25","nilai":"Rp 250.000","items":[{"nama":"Kopi Sachet","kode":"KP-1","pkg":1,"frc":5,"kondisi":"Sobek"}]}\n```',
            },
          ],
        },
      },
    ],
  });

  assert.equal(okRes.ok, true);
  assert.equal(okRes.data.nomor_srr, 'SRR-77');
  assert.equal(okRes.data.toko, 'Toko Berkah');
  assert.equal(okRes.data.tanggal, '2026-12-25');
  assert.equal(okRes.data.nilai, 250000);
  assert.equal(okRes.data.items.length, 1);
  assert.equal(isSrrScanResultEmpty(okRes.data), false);

  const emptyRes = parseGeminiSrrResponse({
    candidates: [
      {
        content: {
          parts: [
            {
              text: '{"nomor_srr":"","toko":"","tanggal":"","nilai":0,"items":[]}',
            },
          ],
        },
      },
    ],
  });
  assert.equal(emptyRes.ok, true);
  assert.equal(isSrrScanResultEmpty(emptyRes.data), true);

  const invalidRes = parseGeminiSrrResponse({
    candidates: [{ content: { parts: [{ text: 'Bukan JSON sama sekali' }] } }],
  });
  assert.equal(invalidRes.ok, false);
});

await test('mergeScannedDataIntoForm hanya menimpa field tidak kosong dan memetakan kondisi item', () => {
  assert.deepEqual(mapScannedKondisiToForm('kedaluwarsa'), {
    kondisiPreset: 'Kedaluwarsa',
    kondisiCustom: '',
  });
  assert.deepEqual(mapScannedKondisiToForm('Expired'), {
    kondisiPreset: 'Kedaluwarsa',
    kondisiCustom: '',
  });
  assert.deepEqual(mapScannedKondisiToForm('Kemasan sobek'), {
    kondisiPreset: 'Lainnya',
    kondisiCustom: 'Kemasan sobek',
  });

  const existingForm = {
    nomorSrr: 'MANUAL-001',
    toko: 'Toko Manual',
    tanggal: '2026-12-30',
    tanggalCek: '2026-12-30',
    nilai: '50000',
    items: [
      {
        localId: 1,
        nama: 'Item Manual',
        kode: 'M-1',
        pkg: '1',
        frc: '0',
        kondisiPreset: 'Rusak',
        kondisiCustom: '',
      },
    ],
  };

  // Hasil kosong tidak boleh menimpa isian user
  const emptyMerge = mergeScannedDataIntoForm(
    existingForm,
    { nomor_srr: '', toko: '', tanggal: '', nilai: 0, items: [] },
    () => 99
  );
  assert.equal(emptyMerge.empty, true);
  assert.deepEqual(emptyMerge.nextForm, existingForm);

  // Hasil parsial hanya menimpa field yang tidak kosong dan tidak menyentuh tanggalCek
  let idSeq = 10;
  const partialMerge = mergeScannedDataIntoForm(
    existingForm,
    {
      nomor_srr: 'SRR-SCAN-01',
      toko: '',
      tanggal: '2026-12-21',
      nilai: 0,
      items: [{ nama: 'Susu UHT', kode: 'UHT-1', pkg: 2, frc: 4, kondisi: 'Kemasan sobek' }],
    },
    () => idSeq++
  );
  assert.equal(partialMerge.empty, false);
  assert.equal(partialMerge.nextForm.nomorSrr, 'SRR-SCAN-01');
  assert.equal(partialMerge.nextForm.toko, 'Toko Manual');
  assert.equal(partialMerge.nextForm.tanggal, '2026-12-21');
  assert.equal(partialMerge.nextForm.tanggalCek, '2026-12-30');
  assert.equal(partialMerge.appliedFields.includes('tanggal_cek'), false);
  assert.equal(partialMerge.nextForm.nilai, '50000');
  assert.equal(partialMerge.nextForm.items.length, 1);
  assert.equal(partialMerge.nextForm.items[0].nama, 'Susu UHT');
  assert.equal(partialMerge.nextForm.items[0].pkg, '2');
  assert.equal(partialMerge.nextForm.items[0].frc, '4');
  assert.equal(partialMerge.nextForm.items[0].kondisiPreset, 'Lainnya');
  assert.equal(partialMerge.nextForm.items[0].kondisiCustom, 'Kemasan sobek');
});

await test('validateScanRequestPayload memvalidasi mime_type, prefix data:, dan batas 4MB', () => {
  const validB64 = Buffer.from('contoh-data-gambar-srr-valid').toString('base64');
  const ok = validateScanRequestPayload({
    image_base64: validB64,
    mime_type: 'image/jpeg',
  });
  assert.equal(ok.ok, true);

  const withPrefix = validateScanRequestPayload({
    image_base64: `data:image/jpeg;base64,${validB64}`,
    mime_type: 'image/jpeg',
  });
  assert.equal(withPrefix.ok, false);
  assert.equal(withPrefix.status, 400);

  const badMime = validateScanRequestPayload({
    image_base64: validB64,
    mime_type: 'application/pdf',
  });
  assert.equal(badMime.ok, false);
  assert.equal(badMime.status, 400);

  const tooBig = validateScanRequestPayload(
    { image_base64: 'A'.repeat(100), mime_type: 'image/jpeg' },
    { maxBytes: 50 }
  );
  assert.equal(tooBig.ok, false);
  assert.equal(tooBig.status, 413);
});

function createMockRes() {
  const headers = {};
  let rawBody = '';
  return {
    statusCode: 200,
    headers,
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
    end(chunk = '') {
      rawBody += String(chunk);
    },
    json() {
      return JSON.parse(rawBody);
    },
  };
}

await test('api/baca-srr handler menolak non-POST (405), non-JSON (415), >4MB (413), dan key kosong (503)', async () => {
  const validB64 = Buffer.from('fake-jpeg-bytes-for-srr-ocr-test').toString('base64');

  // 405 Method Not Allowed
  const res405 = createMockRes();
  await bacaSrrHandler({ method: 'GET', headers: {} }, res405);
  assert.equal(res405.statusCode, 405);

  // 415 Unsupported Media Type
  const res415 = createMockRes();
  await bacaSrrHandler(
    { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' },
    res415
  );
  assert.equal(res415.statusCode, 415);

  // 413 Payload Too Large via content-length
  const res413 = createMockRes();
  await bacaSrrHandler(
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': String(MAX_IMAGE_PAYLOAD_BYTES + 10),
      },
      body: { image_base64: validB64, mime_type: 'image/jpeg' },
    },
    res413
  );
  assert.equal(res413.statusCode, 413);

  // 503 bila GEMINI_API_KEY tidak diset
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const res503 = createMockRes();
    await bacaSrrHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: { image_base64: validB64, mime_type: 'image/jpeg' },
      },
      res503
    );
    assert.equal(res503.statusCode, 503);
    assert.equal(res503.json().error, 'fitur baca otomatis belum aktif');
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

await test('api/baca-srr handler meneruskan 429 kuota habis, 502 non-JSON, dan 200 hasil ternormalisasi', async () => {
  const validB64 = Buffer.from('fake-jpeg-bytes-for-srr-ocr-test').toString('base64');
  const prevKey = process.env.GEMINI_API_KEY;
  const prevFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = 'dummy-test-key';

  try {
    // Kasus 429 kuota habis
    globalThis.fetch = async (url, opts) => {
      assert.ok(String(url).includes('/v1beta/models/gemini-3.5-flash-lite:generateContent'));
      assert.equal(opts.headers['x-goog-api-key'], 'dummy-test-key');
      return { status: 429, ok: false, json: async () => ({}) };
    };
    const res429 = createMockRes();
    await bacaSrrHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: { image_base64: validB64, mime_type: 'image/jpeg' },
      },
      res429
    );
    assert.equal(res429.statusCode, 429);
    assert.equal(res429.json().error, 'kuota baca otomatis habis, isi manual saja');

    // Kasus 502 respons non-JSON dari Gemini
    globalThis.fetch = async () => ({
      status: 200,
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Ini bukan JSON valid.' }] } }],
      }),
    });
    const res502 = createMockRes();
    await bacaSrrHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: { image_base64: validB64, mime_type: 'image/jpeg' },
      },
      res502
    );
    assert.equal(res502.statusCode, 502);
    assert.ok(typeof res502.json().error === 'string' && res502.json().error.length > 0);

    // Kasus 200 sukses dengan normalisasi
    globalThis.fetch = async () => ({
      status: 200,
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: '{"nomor_srr":" SRR-2026-888 ","toko":" Toko Sejahtera ","tanggal":"2026-12-30","nilai":"Rp 325.000","items":[{"nama":"Teh Botol","kode":"TB-01","pkg":"2","frc":-1,"kondisi":"Bocor"}]}',
                },
              ],
            },
          },
        ],
      }),
    });
    const res200 = createMockRes();
    await bacaSrrHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: { image_base64: validB64, mime_type: 'image/jpeg' },
      },
      res200
    );
    assert.equal(res200.statusCode, 200);
    assert.deepEqual(res200.json(), {
      nomor_srr: 'SRR-2026-888',
      toko: 'Toko Sejahtera',
      tanggal: '2026-12-30',
      nilai: 325000,
      items: [{ nama: 'Teh Botol', kode: 'TB-01', pkg: 2, frc: 0, kondisi: 'Bocor' }],
    });
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey !== undefined) {
      process.env.GEMINI_API_KEY = prevKey;
    } else {
      delete process.env.GEMINI_API_KEY;
    }
  }
});

await test('getPhotoPathsFromSrr menggabungkan foto_path lama dan foto_paths tanpa dobel', () => {
  // Data lama hanya foto_path
  assert.deepEqual(
    getPhotoPathsFromSrr({ foto_path: 'u1/a.jpg' }),
    ['u1/a.jpg']
  );
  assert.deepEqual(
    getPhotoPathsFromSrr({ foto_path: 'u1/a.jpg', foto_paths: [] }),
    ['u1/a.jpg']
  );
  assert.deepEqual(
    getPhotoPathsFromSrr({ foto_path: 'u1/a.jpg', foto_paths: null }),
    ['u1/a.jpg']
  );

  // Data baru dengan foto_path sama dengan elemen pertama foto_paths -> tidak dobel
  assert.deepEqual(
    getPhotoPathsFromSrr({
      foto_path: 'u1/a.jpg',
      foto_paths: ['u1/a.jpg', 'u1/b.jpg', 'u1/c.jpg'],
    }),
    ['u1/a.jpg', 'u1/b.jpg', 'u1/c.jpg']
  );

  // foto_path belum ada di foto_paths + ada duplikat & spasi kosong
  assert.deepEqual(
    getPhotoPathsFromSrr({
      foto_path: ' u1/lama.jpg ',
      foto_paths: ['u1/b.jpg', '', '  ', null, 'u1/lama.jpg', 'u1/b.jpg', 'u1/c.jpg'],
    }),
    ['u1/lama.jpg', 'u1/b.jpg', 'u1/c.jpg']
  );

  // Hanya foto_paths tanpa foto_path
  assert.deepEqual(
    getPhotoPathsFromSrr({
      foto_path: null,
      foto_paths: ['u1/x.jpg', 'u1/y.jpg'],
    }),
    ['u1/x.jpg', 'u1/y.jpg']
  );

  // Kosong / null
  assert.deepEqual(getPhotoPathsFromSrr(null), []);
  assert.deepEqual(getPhotoPathsFromSrr({ foto_path: null, foto_paths: [] }), []);
});

await test('buildPhotoPayload, normalizePhotoPaths, dan getRemovedPhotoPaths mengelola perubahan foto', () => {
  assert.deepEqual(normalizePhotoPaths([' a.jpg ', '', null, 'a.jpg', 'b.jpg']), [
    'a.jpg',
    'b.jpg',
  ]);

  assert.deepEqual(buildPhotoPayload([]), {
    foto_path: null,
    foto_paths: [],
  });
  assert.deepEqual(buildPhotoPayload(['u1/1.jpg', 'u1/2.jpg', 'u1/1.jpg']), {
    foto_path: 'u1/1.jpg',
    foto_paths: ['u1/1.jpg', 'u1/2.jpg'],
  });

  assert.deepEqual(
    getRemovedPhotoPaths(
      ['u1/1.jpg', 'u1/2.jpg', 'u1/3.jpg'],
      ['u1/1.jpg', 'u1/3.jpg', 'u1/4.jpg']
    ),
    ['u1/2.jpg']
  );
  assert.deepEqual(
    getRemovedPhotoPaths(['u1/1.jpg', 'u1/2.jpg'], []),
    ['u1/1.jpg', 'u1/2.jpg']
  );
});

await test('planPhotoAddition menegakkan batas maksimal 10 foto per SRR', () => {
  assert.equal(MAX_PHOTOS_PER_SRR, 10);

  // Tambah 3 foto dari kosong
  const p1 = planPhotoAddition(0, ['f1', 'f2', 'f3']);
  assert.deepEqual(p1.accepted, ['f1', 'f2', 'f3']);
  assert.equal(p1.skippedCount, 0);
  assert.equal(p1.remainingSlots, 10);
  assert.equal(p1.limitReached, false);

  // Sudah ada 7 foto, pilih 6 foto dari galeri -> hanya 3 diterima, 3 dilewati
  const p2 = planPhotoAddition(7, ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(p2.accepted, ['a', 'b', 'c']);
  assert.equal(p2.skippedCount, 3);
  assert.equal(p2.remainingSlots, 3);
  assert.equal(p2.limitReached, true);

  // Sudah penuh 10 foto -> 0 diterima
  const p3 = planPhotoAddition(10, ['x', 'y']);
  assert.deepEqual(p3.accepted, []);
  assert.equal(p3.skippedCount, 2);
  assert.equal(p3.remainingSlots, 0);
  assert.equal(p3.limitReached, true);

  // Pilih tepat 10 foto sekaligus dari galeri
  const ten = Array.from({ length: 10 }, (_, i) => `foto-${i + 1}`);
  const p4 = planPhotoAddition(0, ten);
  assert.equal(p4.accepted.length, 10);
  assert.equal(p4.skippedCount, 0);
  assert.equal(p4.limitReached, true);
});

await test('normalizeNomorSrrForCompare menormalisasi spasi, huruf besar, dan tanda hubung', () => {
  assert.equal(normalizeNomorSrrForCompare('  srr-2026-001  '), 'SRR2026001');
  assert.equal(normalizeNomorSrrForCompare('SRR 2026 - 001'), 'SRR2026001');
  assert.equal(normalizeNomorSrrForCompare('SRR/2026–001'), 'SRR/2026001');
  assert.equal(normalizeNomorSrrForCompare('   '), '');
  assert.equal(normalizeNomorSrrForCompare(null), '');
});

await test('mergeMultipleScanResults menolak jika ada lebih dari 1 nomor SRR berbeda', () => {
  const rejected = mergeMultipleScanResults([
    {
      nomor_srr: 'SRR-2026-001',
      toko: 'AFONG',
      tanggal: '2026-12-28',
      nilai: 150000,
      items: [{ nama: 'Mie Instan', kode: 'M-1', pkg: 1, frc: 0, kondisi: 'Rusak' }],
    },
    {
      nomor_srr: '',
      toko: '',
      tanggal: '',
      nilai: 0,
      items: [{ nama: 'Saus Botol', kode: 'S-1', pkg: 0, frc: 2, kondisi: 'Bocor' }],
    },
    {
      nomor_srr: 'SRR-2026-002',
      toko: 'TOKO MAKMUR',
      tanggal: '2026-12-29',
      nilai: 200000,
      items: [{ nama: 'Susu UHT', kode: 'U-1', pkg: 2, frc: 0, kondisi: 'Penyok' }],
    },
    {
      nomor_srr: ' srr 2026 001 ',
      toko: 'AFONG',
      tanggal: '2026-12-28',
      nilai: 150000,
      items: [],
    },
  ]);

  assert.equal(rejected.ok, false);
  assert.equal(rejected.error, 'Hanya diperbolehkan 1 SRR');
  assert.deepEqual(rejected.nomorList, ['SRR-2026-001', 'SRR-2026-002']);
  assert.deepEqual(rejected.photoNumbers, [
    { photoIndex: 1, nomor_srr: 'SRR-2026-001' },
    { photoIndex: 3, nomor_srr: 'SRR-2026-002' },
    { photoIndex: 4, nomor_srr: 'srr 2026 001' },
  ]);
  assert.equal(rejected.data, undefined);
});

await test('mergeMultipleScanResults menggabungkan beberapa foto dengan nomor SRR sama dan menduplikasi item secara tepat', () => {
  const merged = mergeMultipleScanResults([
    {
      nomor_srr: 'SRR-2026-010',
      toko: '',
      tanggal: '2026-12-28',
      nilai: 120000,
      items: [
        { nama: 'Teh Botol 350ml', kode: 'TB-01', pkg: 2, frc: 0, kondisi: 'Bocor' },
        { nama: 'Kopi Sachet', kode: 'KP-02', pkg: 1, frc: 5, kondisi: 'Rusak' },
      ],
    },
    {
      nomor_srr: '  srr 2026 - 010 ',
      toko: 'AFONG',
      tanggal: '2026-12-29',
      nilai: 350000,
      items: [
        // Dobel persis (beda huruf besar/spasi) -> harus diambil sekali
        { nama: '  teh botol 350ml ', kode: 'tb-01', pkg: 2, frc: 0, kondisi: 'Rusak' },
        // Nama & kode sama, tapi frc beda -> tetap diambil
        { nama: 'Teh Botol 350ml', kode: 'TB-01', pkg: 2, frc: 3, kondisi: 'Bocor' },
        // Item baru
        { nama: 'Biskuit Cokelat', kode: 'BSK-9', pkg: 0, frc: 4, kondisi: 'Kedaluwarsa' },
      ],
    },
    {
      nomor_srr: 'SRR2026010',
      toko: 'TOKO LAIN',
      tanggal: '',
      nilai: 200000,
      items: [
        // Dobel persis dari foto 2 -> diabaikan
        { nama: 'BISKUIT COKELAT', kode: ' bsk-9 ', pkg: 0, frc: 4, kondisi: 'Kedaluwarsa' },
      ],
    },
  ]);

  assert.equal(merged.ok, true);
  assert.deepEqual(merged.nomorList, ['SRR-2026-010']);
  assert.equal(merged.data.nomor_srr, 'SRR-2026-010');
  assert.equal(merged.data.toko, 'AFONG');
  assert.equal(merged.data.tanggal, '2026-12-28');
  assert.equal(merged.data.nilai, 350000);
  assert.equal(merged.data.items.length, 4);
  assert.deepEqual(
    merged.data.items.map((it) => `${it.nama}|${it.kode}|${it.pkg}|${it.frc}`),
    [
      'Teh Botol 350ml|TB-01|2|0',
      'Kopi Sachet|KP-02|1|5',
      'Teh Botol 350ml|TB-01|2|3',
      'Biskuit Cokelat|BSK-9|0|4',
    ]
  );
});

await test('mergeMultipleScanResults menggabungkan 1 foto bernomor SRR dan foto barang tanpa nomor dengan header dari foto bernomor', () => {
  const merged = mergeMultipleScanResults([
    {
      nomor_srr: '',
      toko: 'Noise Label Kardus',
      tanggal: '2025-01-01',
      nilai: 999999,
      items: [
        { nama: 'Susu Kaleng', kode: 'SK-1', pkg: 0, frc: 3, kondisi: 'Penyok' },
      ],
    },
    {
      nomor_srr: 'SRR-2026-055',
      toko: 'TOKO BERKAH',
      tanggal: '2026-12-30',
      nilai: 175000,
      items: [
        { nama: 'Susu Kaleng', kode: 'sk-1', pkg: 0, frc: 3, kondisi: 'Penyok' },
        { nama: 'Sirup Jeruk', kode: 'SJ-2', pkg: 1, frc: 0, kondisi: 'Bocor' },
      ],
    },
    {
      nomor_srr: '',
      toko: '',
      tanggal: '',
      nilai: 0,
      items: [
        { nama: 'Minyak Goreng 1L', kode: '', pkg: 0, frc: 2, kondisi: 'Bocor' },
      ],
    },
  ]);

  assert.equal(merged.ok, true);
  assert.equal(merged.data.nomor_srr, 'SRR-2026-055');
  assert.equal(merged.data.toko, 'TOKO BERKAH');
  assert.equal(merged.data.tanggal, '2026-12-30');
  assert.equal(merged.data.nilai, 175000);
  assert.equal(merged.data.items.length, 3);
  assert.deepEqual(
    merged.data.items.map((it) => it.nama),
    ['Susu Kaleng', 'Sirup Jeruk', 'Minyak Goreng 1L']
  );
});

await test('mergeMultipleScanResults menangani foto tanpa nomor semua, hasil kosong, dan batas MAX_ITEMS_COUNT', () => {
  const allEmpty = mergeMultipleScanResults([
    { nomor_srr: '', toko: '', tanggal: '', nilai: 0, items: [] },
    { nomor_srr: '', toko: '', tanggal: '', nilai: 0, items: [] },
  ]);
  assert.equal(allEmpty.ok, true);
  assert.equal(isSrrScanResultEmpty(allEmpty.data), true);

  const noNumberWithData = mergeMultipleScanResults([
    {
      nomor_srr: '',
      toko: 'TOKO TANPA NOMOR',
      tanggal: '2026-12-27',
      nilai: 50000,
      items: [{ nama: 'Item A', kode: 'A1', pkg: 1, frc: 0, kondisi: 'Rusak' }],
    },
    {
      nomor_srr: '',
      toko: '',
      tanggal: '',
      nilai: 80000,
      items: [{ nama: 'Item B', kode: 'B1', pkg: 0, frc: 2, kondisi: 'Bocor' }],
    },
  ]);
  assert.equal(noNumberWithData.ok, true);
  assert.equal(noNumberWithData.data.nomor_srr, '');
  assert.equal(noNumberWithData.data.toko, 'TOKO TANPA NOMOR');
  assert.equal(noNumberWithData.data.tanggal, '2026-12-27');
  assert.equal(noNumberWithData.data.nilai, 80000);
  assert.equal(noNumberWithData.data.items.length, 2);

  // Pastikan total item gabungan dibatasi MAX_ITEMS_COUNT (100)
  const batch1 = Array.from({ length: 70 }, (_, idx) => ({
    nama: `Barang ${idx + 1}`,
    kode: `K-${idx + 1}`,
    pkg: 1,
    frc: 0,
    kondisi: 'Rusak',
  }));
  const batch2 = Array.from({ length: 70 }, (_, idx) => ({
    nama: `Barang ${idx + 71}`,
    kode: `K-${idx + 71}`,
    pkg: 1,
    frc: 0,
    kondisi: 'Rusak',
  }));
  const capped = mergeMultipleScanResults([
    { nomor_srr: 'SRR-BIG', items: batch1 },
    { nomor_srr: 'SRR-BIG', items: batch2 },
  ]);
  assert.equal(capped.ok, true);
  assert.equal(capped.data.items.length, MAX_ITEMS_COUNT);
});

if (process.exitCode && process.exitCode !== 0) {
  console.error('Ada pengujian yang gagal.');
} else {
  console.log(`\nSemua ${passed} pengujian lulus.`);
}
