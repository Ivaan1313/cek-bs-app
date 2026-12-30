import { useMemo, useState } from 'react';
import {
  filterAndSearchSrr,
  formatRupiah,
  formatTanggalPendek,
  getItemsFromSrr,
  getPhotoPathsFromSrr,
  getStatusLabel,
  groupSrrByDate,
  summarizeSrr,
} from '../lib/bsLogic.js';
import { ChevronIcon, CloseIcon, SearchIcon } from './Icons.jsx';

export default function SrrListTab({
  srrList,
  loading,
  error,
  onReload,
  onSelectSrr,
  onGoToAdd,
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('semua');
  const [manualFold, setManualFold] = useState({}); // { [tanggal]: boolean }

  const overallSummary = useMemo(() => summarizeSrr(srrList), [srrList]);

  const filteredList = useMemo(
    () => filterAndSearchSrr(srrList, { query, status: statusFilter }),
    [srrList, query, statusFilter]
  );

  const groupedByDate = useMemo(
    () => groupSrrByDate(filteredList),
    [filteredList]
  );

  const shouldAutoFold = filteredList.length > 5 || groupedByDate.length > 2;
  const isSearching = Boolean(query.trim());

  const isGroupOpen = (tanggal, index) => {
    if (isSearching) return true;
    if (Object.prototype.hasOwnProperty.call(manualFold, tanggal)) {
      return manualFold[tanggal];
    }
    if (!shouldAutoFold) return true;
    return index === 0;
  };

  const toggleGroup = (tanggal, currentlyOpen) => {
    setManualFold((prev) => ({ ...prev, [tanggal]: !currentlyOpen }));
  };

  const allOpen = groupedByDate.every((g, idx) => isGroupOpen(g.tanggal, idx));

  const toggleAllGroups = () => {
    const nextState = !allOpen;
    const nextMap = {};
    for (const g of groupedByDate) {
      nextMap[g.tanggal] = nextState;
    }
    setManualFold(nextMap);
  };

  return (
    <div>
      {/* Ringkasan Kompak */}
      <section className="summary-strip" aria-label="Ringkasan SRR">
        <div className="summary-cell">
          <span className="summary-label">Jumlah SRR</span>
          <span className="summary-value tabular">{overallSummary.totalSrr}</span>
        </div>
        <div className="summary-cell">
          <span className="summary-label">Total Nilai</span>
          <span className="summary-value tabular">
            {formatRupiah(overallSummary.totalNilai)}
          </span>
        </div>
        <div className="summary-cell">
          <span className="summary-label">Bermasalah</span>
          <span
            className={`summary-value tabular ${
              overallSummary.bermasalahCount > 0 ? 'danger' : ''
            }`}
          >
            {overallSummary.bermasalahCount}
          </span>
        </div>
      </section>

      {/* Pencarian & Filter Sticky */}
      <section className="sticky-toolbar" aria-label="Pencarian dan filter SRR">
        <div className="search-wrap">
          <span className="search-icon">
            <SearchIcon size={18} />
          </span>
          <label htmlFor="srr-search" className="sr-only">
            Cari nomor SRR, toko, nama item, atau kode
          </label>
          <input
            id="srr-search"
            type="search"
            className="search-input"
            placeholder="Cari SRR, toko, nama item, kode..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              onClick={() => setQuery('')}
              aria-label="Hapus pencarian"
            >
              <CloseIcon size={18} />
            </button>
          )}
        </div>

        <div className="filter-row" role="group" aria-label="Filter status">
          <button
            type="button"
            className={`chip ${statusFilter === 'semua' ? 'active' : ''}`}
            aria-pressed={statusFilter === 'semua'}
            onClick={() => setStatusFilter('semua')}
          >
            Semua ({overallSummary.totalSrr})
          </button>
          <button
            type="button"
            className={`chip ${statusFilter === 'sudah_dicek' ? 'active' : ''}`}
            aria-pressed={statusFilter === 'sudah_dicek'}
            onClick={() => setStatusFilter('sudah_dicek')}
          >
            Sudah Dicek ({overallSummary.sudahDicekCount})
          </button>
          <button
            type="button"
            className={`chip chip-danger ${
              statusFilter === 'bermasalah' ? 'active' : ''
            }`}
            aria-pressed={statusFilter === 'bermasalah'}
            onClick={() => setStatusFilter('bermasalah')}
          >
            Bermasalah ({overallSummary.bermasalahCount})
          </button>

          {groupedByDate.length > 1 && !isSearching && (
            <button
              type="button"
              className="chip chip-toggle-fold"
              onClick={toggleAllGroups}
            >
              {allOpen ? 'Lipat Semua' : 'Buka Semua'}
            </button>
          )}
        </div>
      </section>

      {/* Daftar SRR */}
      <div className="srr-list-container">
        {loading ? (
          <div className="state-box" role="status">
            <div className="spinner" aria-hidden="true" />
            <p className="state-title">Memuat data SRR...</p>
          </div>
        ) : error ? (
          <div className="alert alert-error" role="alert">
            <span>{error}</span>
            <button type="button" className="btn btn-secondary" onClick={onReload}>
              Coba Muat Ulang
            </button>
          </div>
        ) : srrList.length === 0 ? (
          <div className="state-box">
            <p className="state-title">Belum ada data SRR</p>
            <p className="state-desc">
              Mulai catat pengecekan Bad Stock dengan foto bukti dari tab Tambah.
            </p>
            <button type="button" className="btn btn-primary" onClick={onGoToAdd}>
              + Tambah SRR Pertama
            </button>
          </div>
        ) : filteredList.length === 0 ? (
          <div className="state-box">
            <p className="state-title">Data tidak ditemukan</p>
            <p className="state-desc">
              Tidak ada SRR yang cocok dengan pencarian atau filter status saat ini.
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setQuery('');
                setStatusFilter('semua');
              }}
            >
              Reset Pencarian &amp; Filter
            </button>
          </div>
        ) : (
          groupedByDate.map((group, idx) => {
            const open = isGroupOpen(group.tanggal, idx);
            return (
              <section key={group.tanggal} className="date-group">
                <button
                  type="button"
                  className="date-group-header"
                  aria-expanded={open}
                  onClick={() => toggleGroup(group.tanggal, open)}
                >
                  <div className="date-group-left">
                    <ChevronIcon size={18} rotated={open} />
                    <span className="date-group-title tabular">{group.label}</span>
                    <span className="date-group-count">
                      ({group.items.length} SRR
                      {group.bermasalahCount > 0
                        ? `, ${group.bermasalahCount} masalah`
                        : ''}
                      )
                    </span>
                  </div>
                  <div className="date-group-right tabular">
                    {formatRupiah(group.totalNilai)}
                  </div>
                </button>

                {open && (
                  <div>
                    {group.items.map((srr) => {
                      const itemCount = getItemsFromSrr(srr).length;
                      const photoCount = getPhotoPathsFromSrr(srr).length;
                      return (
                        <button
                          key={srr.id}
                          type="button"
                          className="srr-row"
                          onClick={() => onSelectSrr(srr)}
                        >
                          <div className="srr-row-top">
                            <span className="srr-nomor mono">{srr.nomor_srr}</span>
                            <span className={`status-pill ${srr.status}`}>
                              {getStatusLabel(srr.status)}
                            </span>
                          </div>
                          <div className="srr-row-mid">
                            <span className="srr-toko">{srr.toko}</span>
                            <span className="srr-nilai tabular">
                              {formatRupiah(srr.nilai)}
                            </span>
                          </div>
                          <div className="srr-row-meta tabular">
                            <span>Tanggal SRR: {formatTanggalPendek(srr.tanggal)}</span>
                            <span>&middot;</span>
                            <span>Tanggal Cek: {formatTanggalPendek(srr.tanggal_cek)}</span>
                            <span>&middot;</span>
                            <span>{itemCount} item</span>
                            {photoCount > 0 ? (
                              <>
                                <span>&middot;</span>
                                <span
                                  className={
                                    photoCount > 1 ? 'photo-count-badge' : undefined
                                  }
                                >
                                  {photoCount > 1 ? `${photoCount} foto` : 'Ada foto'}
                                </span>
                              </>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
