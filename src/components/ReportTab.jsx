import { useMemo, useState } from 'react';
import {
  buildCsvReport,
  filterSrrByDateRange,
  formatItemText,
  formatRupiah,
  formatTanggalPendek,
  getItemsFromSrr,
  getStartOfMonthString,
  getStatusLabel,
  getTodayDateString,
  summarizeSrr,
} from '../lib/bsLogic.js';
import { downloadReportPdf } from '../lib/pdfGenerator.js';
import { ChevronIcon, DownloadIcon } from './Icons.jsx';

export default function ReportTab({ srrList, onShowToast }) {
  const [startDate, setStartDate] = useState(getStartOfMonthString);
  const [endDate, setEndDate] = useState(getTodayDateString);
  const [previewOpen, setPreviewOpen] = useState(true);

  const filtered = useMemo(
    () => filterSrrByDateRange(srrList, startDate, endDate),
    [srrList, startDate, endDate]
  );

  const summary = useMemo(() => summarizeSrr(filtered), [filtered]);

  const applyQuickRange = (preset) => {
    const today = new Date();
    if (preset === 'month') {
      setStartDate(getStartOfMonthString(today));
      setEndDate(getTodayDateString(today));
    } else if (preset === '7days') {
      const start = new Date(today);
      start.setDate(today.getDate() - 6);
      setStartDate(getTodayDateString(start));
      setEndDate(getTodayDateString(today));
    } else {
      setStartDate('');
      setEndDate('');
    }
  };

  const handleDownloadCsv = () => {
    const csvContent = buildCsvReport(filtered, { startDate, endDate });
    const blob = new Blob([csvContent], {
      type: 'text/csv;charset=utf-8;',
    });
    const filename = `laporan-cek-bs-${startDate || 'awal'}-sd-${endDate || 'akhir'}.csv`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    onShowToast?.(`File ${filename} diunduh.`);
  };

  const handleDownloadPdf = () => {
    const filename = downloadReportPdf(filtered, {
      startDate,
      endDate,
    });
    onShowToast?.(`File ${filename} diunduh.`);
  };

  return (
    <div className="section-pad">
      {/* Rentang Tanggal */}
      <section className="card form-grid" aria-labelledby="rentang-heading">
        <div className="card-title">
          <span id="rentang-heading">Rentang Tanggal Laporan</span>
        </div>

        <div className="form-row-2">
          <div className="field">
            <label htmlFor="report-start" className="field-label">
              Dari Tanggal
            </label>
            <input
              id="report-start"
              type="date"
              className="field-input tabular"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="report-end" className="field-label">
              Sampai Tanggal
            </label>
            <input
              id="report-end"
              type="date"
              className="field-input tabular"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
        </div>

        <div className="filter-row">
          <button
            type="button"
            className="chip"
            onClick={() => applyQuickRange('month')}
          >
            Bulan Ini
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => applyQuickRange('7days')}
          >
            7 Hari Terakhir
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => applyQuickRange('all')}
          >
            Semua Tanggal
          </button>
        </div>
      </section>

      {/* Ringkasan Laporan */}
      <section className="card form-grid" aria-labelledby="ringkasan-laporan-heading">
        <div className="card-title">
          <span id="ringkasan-laporan-heading">Pratinjau Ringkasan</span>
          <span className="field-hint tabular">
            {startDate ? formatTanggalPendek(startDate) : 'Awal'} s/d{' '}
            {endDate ? formatTanggalPendek(endDate) : 'Sekarang'}
          </span>
        </div>

        <div className="report-summary-grid">
          <div className="report-stat span-2">
            <div className="report-stat-label">Total Nilai Bad Stock</div>
            <div className="report-stat-val tabular">
              {formatRupiah(summary.totalNilai)}
            </div>
          </div>
          <div className="report-stat">
            <div className="report-stat-label">Jumlah SRR</div>
            <div className="report-stat-val tabular">{summary.totalSrr}</div>
          </div>
          <div className="report-stat">
            <div className="report-stat-label">Total Item BS</div>
            <div className="report-stat-val tabular">{summary.totalItems}</div>
          </div>
          <div className="report-stat">
            <div className="report-stat-label">Sudah Dicek</div>
            <div className="report-stat-val tabular" style={{ color: 'var(--ok)' }}>
              {summary.sudahDicekCount}
            </div>
          </div>
          <div className="report-stat">
            <div className="report-stat-label">Bermasalah</div>
            <div
              className="report-stat-val tabular"
              style={{
                color:
                  summary.bermasalahCount > 0 ? 'var(--danger)' : 'var(--ink)',
              }}
            >
              {summary.bermasalahCount}
            </div>
          </div>
        </div>

        <div className="report-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleDownloadPdf}
          >
            <DownloadIcon size={18} />
            Unduh PDF
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleDownloadCsv}
          >
            <DownloadIcon size={18} />
            Unduh CSV
          </button>
        </div>
        <span className="field-hint">
          CSV menggunakan UTF-8 BOM dan pemisah titik koma (;) agar langsung rapi saat dibuka di Excel Indonesia.
        </span>
      </section>

      {/* Pratinjau Tabel SRR (Bisa Dilipat) */}
      <section className="date-group">
        <button
          type="button"
          className="date-group-header"
          aria-expanded={previewOpen}
          onClick={() => setPreviewOpen((prev) => !prev)}
        >
          <div className="date-group-left">
            <ChevronIcon size={18} rotated={previewOpen} />
            <span className="date-group-title">
              Daftar SRR dalam Laporan ({filtered.length})
            </span>
          </div>
          <span className="date-group-right tabular">
            {formatRupiah(summary.totalNilai)}
          </span>
        </button>

        {previewOpen && (
          <div style={{ padding: '10px' }}>
            {filtered.length === 0 ? (
              <p className="field-hint" style={{ margin: '4px 0', textAlign: 'center' }}>
                Tidak ada data SRR pada rentang tanggal yang dipilih.
              </p>
            ) : (
              <div className="report-table-wrap">
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>Nomor SRR</th>
                      <th>Toko</th>
                      <th>Tanggal SRR</th>
                      <th>Tanggal Cek</th>
                      <th>Status</th>
                      <th>Item &amp; Kondisi</th>
                      <th className="num">Nilai</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((srr) => {
                      const items = getItemsFromSrr(srr);
                      return (
                        <tr key={srr.id}>
                          <td className="mono">{srr.nomor_srr}</td>
                          <td>{srr.toko}</td>
                          <td className="tabular">
                            {formatTanggalPendek(srr.tanggal)}
                          </td>
                          <td className="tabular">
                            {formatTanggalPendek(srr.tanggal_cek)}
                          </td>
                          <td>
                            <span className={`status-pill ${srr.status}`}>
                              {getStatusLabel(srr.status)}
                            </span>
                          </td>
                          <td>
                            {items.length === 0
                              ? '-'
                              : items.map(formatItemText).join('; ')}
                          </td>
                          <td className="num tabular">
                            {formatRupiah(srr.nilai)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
