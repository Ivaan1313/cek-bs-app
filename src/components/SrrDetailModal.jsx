import { useEffect, useState } from 'react';
import {
  KONDISI_OPTIONS,
  formatRupiah,
  formatTanggalPendek,
  getItemsFromSrr,
  getTodayDateString,
  isValidIsoDate,
  parseRupiahInput,
  resolveItemKondisi,
} from '../lib/bsLogic.js';
import {
  createSignedPhotoUrl,
  deleteBsItem,
  deleteSrrRecord,
  insertBsItem,
  mapSupabaseError,
  updateSrrRecord,
} from '../lib/supabase.js';
import { CloseIcon, TrashIcon } from './Icons.jsx';

export default function SrrDetailModal({
  srr,
  userId,
  onClose,
  onUpdated,
  onDeleted,
  onShowToast,
}) {
  const [signedUrl, setSignedUrl] = useState(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const [editing, setEditing] = useState(false);
  const [editToko, setEditToko] = useState(srr.toko || '');
  const [editTanggal, setEditTanggal] = useState(srr.tanggal || '');
  const [editTanggalCek, setEditTanggalCek] = useState(srr.tanggal_cek || '');
  const [editNilai, setEditNilai] = useState(String(srr.nilai ?? 0));
  const [editCatatan, setEditCatatan] = useState(srr.catatan || '');

  const [showAddItem, setShowAddItem] = useState(false);
  const [newNama, setNewNama] = useState('');
  const [newKode, setNewKode] = useState('');
  const [newPkg, setNewPkg] = useState('0');
  const [newFrc, setNewFrc] = useState('0');
  const [newKondisiPreset, setNewKondisiPreset] = useState('Rusak');
  const [newKondisiCustom, setNewKondisiCustom] = useState('');

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const items = getItemsFromSrr(srr);

  useEffect(() => {
    setEditToko(srr.toko || '');
    setEditTanggal(srr.tanggal || '');
    setEditTanggalCek(srr.tanggal_cek || '');
    setEditNilai(String(srr.nilai ?? 0));
    setEditCatatan(srr.catatan || '');
  }, [srr]);

  useEffect(() => {
    let active = true;
    const loadSignedPhoto = async () => {
      if (!srr.foto_path) {
        setSignedUrl(null);
        setPhotoError('');
        return;
      }
      setPhotoLoading(true);
      setPhotoError('');
      try {
        const url = await createSignedPhotoUrl(srr.foto_path, 3600);
        if (active) setSignedUrl(url);
      } catch (err) {
        if (active) {
          setPhotoError(mapSupabaseError(err, 'Gagal memuat foto bukti.'));
        }
      } finally {
        if (active) setPhotoLoading(false);
      }
    };
    loadSignedPhoto();
    return () => {
      active = false;
    };
  }, [srr.foto_path]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (lightboxOpen) {
          setLightboxOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxOpen, onClose]);

  const handleStatusChange = async (nextStatus) => {
    if (nextStatus === srr.status || busy) return;
    setErrorMsg('');
    setBusy(true);
    try {
      const updated = await updateSrrRecord(srr.id, userId, {
        status: nextStatus,
      });
      onUpdated({ ...srr, ...updated });
      onShowToast?.(
        `Status SRR ${srr.nomor_srr} diubah ke ${
          nextStatus === 'bermasalah' ? 'Bermasalah' : 'Sudah Dicek'
        }.`
      );
    } catch (err) {
      setErrorMsg(mapSupabaseError(err, 'Gagal mengubah status SRR.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (event) => {
    event.preventDefault();
    setErrorMsg('');
    const cleanToko = editToko.trim();
    const cleanTanggal = editTanggal.trim();
    const cleanTanggalCek = editTanggalCek.trim() || getTodayDateString();
    const parsedNilai = parseRupiahInput(editNilai);

    if (!cleanToko) {
      setErrorMsg('Nama toko wajib diisi.');
      return;
    }
    if (!isValidIsoDate(cleanTanggal)) {
      setErrorMsg('Tanggal SRR tidak valid.');
      return;
    }
    if (!isValidIsoDate(cleanTanggalCek)) {
      setErrorMsg('Tanggal cek tidak valid.');
      return;
    }
    if (!Number.isFinite(parsedNilai) || parsedNilai < 0) {
      setErrorMsg('Nilai Rp harus berupa angka 0 atau lebih.');
      return;
    }

    setBusy(true);
    try {
      const updated = await updateSrrRecord(srr.id, userId, {
        toko: cleanToko,
        tanggal: cleanTanggal,
        tanggal_cek: cleanTanggalCek,
        nilai: parsedNilai,
        catatan: editCatatan.trim() || null,
      });
      onUpdated({ ...srr, ...updated });
      setEditing(false);
      onShowToast?.('Perubahan SRR berhasil disimpan.');
    } catch (err) {
      setErrorMsg(mapSupabaseError(err, 'Gagal menyimpan perubahan SRR.'));
    } finally {
      setBusy(false);
    }
  };

  const handleAddItem = async (event) => {
    event.preventDefault();
    setErrorMsg('');
    const nama = newNama.trim();
    if (!nama) {
      setErrorMsg('Nama barang wajib diisi.');
      return;
    }

    setBusy(true);
    try {
      const kondisi = resolveItemKondisi({
        kondisiPreset: newKondisiPreset,
        kondisiCustom: newKondisiCustom,
      });
      const inserted = await insertBsItem(userId, srr.id, {
        nama,
        kode: newKode.trim() || null,
        pkg: newPkg,
        frc: newFrc,
        kondisi,
      });
      onUpdated({
        ...srr,
        bs_items: [...items, inserted],
      });
      setNewNama('');
      setNewKode('');
      setNewPkg('0');
      setNewFrc('0');
      setNewKondisiPreset('Rusak');
      setNewKondisiCustom('');
      setShowAddItem(false);
      onShowToast?.('Item BS ditambahkan.');
    } catch (err) {
      setErrorMsg(mapSupabaseError(err, 'Gagal menambahkan item BS.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteItem = async (itemId) => {
    if (busy) return;
    setErrorMsg('');
    setBusy(true);
    try {
      await deleteBsItem(userId, itemId);
      onUpdated({
        ...srr,
        bs_items: items.filter((item) => item.id !== itemId),
      });
      onShowToast?.('Item BS dihapus.');
    } catch (err) {
      setErrorMsg(mapSupabaseError(err, 'Gagal menghapus item BS.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSrr = async () => {
    if (busy) return;
    setErrorMsg('');
    setBusy(true);
    try {
      await deleteSrrRecord(srr.id, userId, srr.foto_path);
      onShowToast?.(`SRR ${srr.nomor_srr} dihapus.`);
      onDeleted(srr.id);
    } catch (err) {
      setErrorMsg(mapSupabaseError(err, 'Gagal menghapus SRR.'));
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet">
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2 id="detail-modal-title" className="modal-title mono">
              {srr.nomor_srr}
            </h2>
            <span className="field-hint">{srr.toko}</span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onClose}
            aria-label="Tutup detail SRR"
          >
            <CloseIcon size={20} />
          </button>
        </div>

        <div className="modal-body">
          {errorMsg && (
            <div className="alert alert-error" role="alert">
              {errorMsg}
            </div>
          )}

          {/* Foto Bukti */}
          {srr.foto_path && (
            <section className="card">
              <div className="card-title">
                <span>Foto Bukti</span>
                <span className="field-hint">Ketuk untuk perbesar</span>
              </div>
              {photoLoading ? (
                <div className="state-box" style={{ padding: '16px' }}>
                  <div className="spinner" aria-hidden="true" />
                  <span className="field-hint">Memuat foto bukti...</span>
                </div>
              ) : photoError ? (
                <div className="alert alert-error">{photoError}</div>
              ) : signedUrl ? (
                <button
                  type="button"
                  className="detail-photo-btn"
                  onClick={() => setLightboxOpen(true)}
                  aria-label="Perbesar foto bukti"
                >
                  <img
                    src={signedUrl}
                    alt={`Foto bukti SRR ${srr.nomor_srr}`}
                    className="detail-photo-thumb"
                    width={600}
                    height={180}
                  />
                  <span className="detail-photo-hint">Perbesar</span>
                </button>
              ) : null}
            </section>
          )}

          {/* Ubah Status Cepat */}
          <section className="card">
            <div className="card-title">
              <span>Status SRR</span>
            </div>
            <div className="segmented-2" role="group" aria-label="Ubah status SRR">
              <button
                type="button"
                className={`seg-btn ${srr.status === 'sudah_dicek' ? 'active-ok' : ''}`}
                aria-pressed={srr.status === 'sudah_dicek'}
                onClick={() => handleStatusChange('sudah_dicek')}
                disabled={busy}
              >
                Sudah Dicek
              </button>
              <button
                type="button"
                className={`seg-btn ${srr.status === 'bermasalah' ? 'active-danger' : ''}`}
                aria-pressed={srr.status === 'bermasalah'}
                onClick={() => handleStatusChange('bermasalah')}
                disabled={busy}
              >
                Bermasalah
              </button>
            </div>
          </section>

          {/* Info / Edit SRR */}
          <section className="card">
            <div className="card-title">
              <span>Informasi SRR</span>
              <button
                type="button"
                className="btn btn-soft"
                style={{ padding: '6px 12px', fontSize: '13px' }}
                onClick={() => {
                  setEditing((prev) => !prev);
                  setErrorMsg('');
                }}
                disabled={busy}
              >
                {editing ? 'Batal Edit' : 'Edit Info'}
              </button>
            </div>

            {!editing ? (
              <div className="form-grid">
                <div className="detail-kv-grid">
                  <div className="detail-kv">
                    <div className="detail-kv-label">Toko</div>
                    <div className="detail-kv-value">{srr.toko}</div>
                  </div>
                  <div className="detail-kv">
                    <div className="detail-kv-label">Nilai BS</div>
                    <div className="detail-kv-value tabular">
                      {formatRupiah(srr.nilai)}
                    </div>
                  </div>
                  <div className="detail-kv">
                    <div className="detail-kv-label">Tanggal SRR</div>
                    <div className="detail-kv-value tabular">
                      {formatTanggalPendek(srr.tanggal)}
                    </div>
                  </div>
                  <div className="detail-kv">
                    <div className="detail-kv-label">Tanggal Cek</div>
                    <div className="detail-kv-value tabular">
                      {formatTanggalPendek(srr.tanggal_cek)}
                    </div>
                  </div>
                </div>
                <div className="detail-kv">
                  <div className="detail-kv-label">Catatan</div>
                  <div className="detail-kv-value" style={{ fontWeight: 500 }}>
                    {srr.catatan || 'Tidak ada catatan.'}
                  </div>
                </div>
              </div>
            ) : (
              <form className="form-grid" onSubmit={handleSaveEdit}>
                <div className="form-row-2">
                  <div className="field">
                    <label htmlFor="edit-toko" className="field-label">
                      Toko
                    </label>
                    <input
                      id="edit-toko"
                      type="text"
                      className="field-input"
                      value={editToko}
                      onChange={(e) => setEditToko(e.target.value)}
                      disabled={busy}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="edit-nilai" className="field-label">
                      Nilai (Rp)
                    </label>
                    <input
                      id="edit-nilai"
                      type="text"
                      inputMode="numeric"
                      className="field-input tabular"
                      value={editNilai}
                      onChange={(e) => setEditNilai(e.target.value)}
                      disabled={busy}
                    />
                  </div>
                </div>
                <div className="form-row-2">
                  <div className="field">
                    <label htmlFor="edit-tanggal" className="field-label">
                      Tanggal SRR
                    </label>
                    <input
                      id="edit-tanggal"
                      type="date"
                      className="field-input tabular"
                      value={editTanggal}
                      onChange={(e) => setEditTanggal(e.target.value)}
                      disabled={busy}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="edit-tanggal-cek" className="field-label">
                      Tanggal Cek
                    </label>
                    <input
                      id="edit-tanggal-cek"
                      type="date"
                      className="field-input tabular"
                      value={editTanggalCek}
                      onChange={(e) => setEditTanggalCek(e.target.value)}
                      disabled={busy}
                    />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="edit-catatan" className="field-label">
                    Catatan
                  </label>
                  <textarea
                    id="edit-catatan"
                    className="field-textarea"
                    rows={2}
                    value={editCatatan}
                    onChange={(e) => setEditCatatan(e.target.value)}
                    disabled={busy}
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn-primary btn-block"
                  disabled={busy}
                >
                  {busy ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </form>
            )}
          </section>

          {/* Daftar Item BS */}
          <section className="card">
            <div className="card-title">
              <span>Daftar Item BS ({items.length})</span>
              <button
                type="button"
                className="btn btn-soft"
                style={{ padding: '6px 12px', fontSize: '13px' }}
                onClick={() => setShowAddItem((prev) => !prev)}
                disabled={busy}
              >
                {showAddItem ? 'Tutup Form' : '+ Tambah Item'}
              </button>
            </div>

            {showAddItem && (
              <form
                className="item-card"
                style={{ marginBottom: '10px' }}
                onSubmit={handleAddItem}
              >
                <div className="form-row-2">
                  <div className="field">
                    <label htmlFor="add-item-nama" className="field-label">
                      Nama Barang *
                    </label>
                    <input
                      id="add-item-nama"
                      type="text"
                      className="field-input"
                      value={newNama}
                      onChange={(e) => setNewNama(e.target.value)}
                      disabled={busy}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="add-item-kode" className="field-label">
                      Kode
                    </label>
                    <input
                      id="add-item-kode"
                      type="text"
                      className="field-input mono"
                      value={newKode}
                      onChange={(e) => setNewKode(e.target.value)}
                      disabled={busy}
                    />
                  </div>
                </div>
                <div className="item-qty-row">
                  <div className="field">
                    <label htmlFor="add-item-pkg" className="field-label">
                      PKG
                    </label>
                    <input
                      id="add-item-pkg"
                      type="number"
                      min="0"
                      inputMode="numeric"
                      className="field-input tabular"
                      value={newPkg}
                      onChange={(e) => setNewPkg(e.target.value)}
                      disabled={busy}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="add-item-frc" className="field-label">
                      FRC
                    </label>
                    <input
                      id="add-item-frc"
                      type="number"
                      min="0"
                      inputMode="numeric"
                      className="field-input tabular"
                      value={newFrc}
                      onChange={(e) => setNewFrc(e.target.value)}
                      disabled={busy}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="add-item-kondisi" className="field-label">
                      Kondisi
                    </label>
                    <select
                      id="add-item-kondisi"
                      className="field-select"
                      value={newKondisiPreset}
                      onChange={(e) => setNewKondisiPreset(e.target.value)}
                      disabled={busy}
                    >
                      {KONDISI_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {newKondisiPreset === 'Lainnya' && (
                  <div className="field">
                    <label htmlFor="add-item-kondisi-custom" className="field-label">
                      Kondisi Lainnya
                    </label>
                    <input
                      id="add-item-kondisi-custom"
                      type="text"
                      className="field-input"
                      placeholder="Tulis kondisi barang..."
                      value={newKondisiCustom}
                      onChange={(e) => setNewKondisiCustom(e.target.value)}
                      disabled={busy}
                    />
                  </div>
                )}
                <button
                  type="submit"
                  className="btn btn-primary btn-block"
                  disabled={busy}
                >
                  Simpan Item Baru
                </button>
              </form>
            )}

            {items.length === 0 ? (
              <p className="field-hint" style={{ margin: '4px 0' }}>
                Belum ada item BS pada SRR ini.
              </p>
            ) : (
              <div>
                {items.map((item) => (
                  <div key={item.id} className="detail-item-row">
                    <div className="detail-item-info">
                      <div className="detail-item-name">
                        {item.nama}{' '}
                        {item.kode ? (
                          <span className="mono field-hint">[{item.kode}]</span>
                        ) : null}
                      </div>
                      <div className="detail-item-sub tabular">
                        {item.pkg || 0} PKG, {item.frc || 0} FRC &middot;{' '}
                        <strong>{item.kondisi || '-'}</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-icon"
                      onClick={() => handleDeleteItem(item.id)}
                      disabled={busy}
                      aria-label={`Hapus item ${item.nama}`}
                    >
                      <TrashIcon size={17} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Hapus SRR dengan Konfirmasi */}
          <section className="card">
            {!confirmDelete ? (
              <button
                type="button"
                className="btn btn-danger-outline btn-block"
                onClick={() => setConfirmDelete(true)}
                disabled={busy}
              >
                <TrashIcon size={18} />
                Hapus SRR Ini
              </button>
            ) : (
              <div className="alert alert-error" role="alert">
                <strong>
                  Hapus SRR {srr.nomor_srr}? Semua item BS dan foto terkait akan ikut terhapus permanen.
                </strong>
                <div className="form-row-2">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setConfirmDelete(false)}
                    disabled={busy}
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={handleDeleteSrr}
                    disabled={busy}
                  >
                    {busy ? 'Menghapus...' : 'Ya, Hapus SRR'}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      {lightboxOpen && signedUrl && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau foto ukuran penuh"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            type="button"
            className="lightbox-close"
            onClick={() => setLightboxOpen(false)}
          >
            Tutup
          </button>
          <img
            src={signedUrl}
            alt={`Foto ukuran penuh SRR ${srr.nomor_srr}`}
            className="lightbox-img"
            width={1200}
            height={900}
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
