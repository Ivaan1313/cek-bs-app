import assert from 'node:assert/strict';
import {
  buildCsvReport,
  filterAndSearchSrr,
  filterSrrByDateRange,
  formatRupiah,
  formatTanggalPendek,
  groupSrrByDate,
  isDuplicateNomorSrr,
  isSupabaseDuplicateSrrError,
  normalizeNomorSrr,
  parseRupiahInput,
  summarizeSrr,
  validateSrrForm,
} from '../src/lib/bsLogic.js';
import { generateReportPdfBytes } from '../src/lib/pdfGenerator.js';

let passed = 0;

function test(name, fn) {
  try {
    fn();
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

test('buildCsvReport menghasilkan UTF-8 BOM dan delimiter titik koma Excel Indonesia', () => {
  const csv = buildCsvReport(sampleSrr, {
    startDate: '2026-12-01',
    endDate: '2026-12-31',
  });
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.ok(csv.includes('Nomor SRR;Toko;Tanggal;Nilai (Rp);Status;Jumlah Item;Daftar Item & Kondisi;Catatan'));
  assert.ok(csv.includes('SRR-2026-001;Toko Makmur Jaya;2026-12-28;150000;Sudah Dicek;2;'));
  assert.ok(csv.includes('TOTAL;;;425500;2 SRR (1 Bermasalah);3;;'));
});

test('generateReportPdfBytes menghasilkan dokumen PDF 1.4 valid berisi tabel dan total', () => {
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

if (process.exitCode && process.exitCode !== 0) {
  console.error('Ada pengujian yang gagal.');
} else {
  console.log(`\nSemua ${passed} pengujian lulus.`);
}
