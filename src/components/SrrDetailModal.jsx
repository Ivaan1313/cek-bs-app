import { useEffect, useMemo, useRef, useState } from 'react';
import {
  KONDISI_OPTIONS,
  MAX_PHOTOS_PER_SRR,
  buildPhotoPayload,
  formatRupiah,
  formatTanggalPendek,
  getItemsFromSrr,
  getPhotoPathsFromSrr,
  getRemovedPhotoPaths,
  getTodayDateString,
  isValidIsoDate,
  parseRupiahInput,
  planPhotoAddition,
  resolveItemKondisi,
} from '../lib/bsLogic.js';
import { compressImageToJpeg, formatFileSize } from '../lib/imageCompress.js';
import {
  createSignedPhotoUrls,
  deleteBsItem,
  deleteSrrRecord,
  insertBsItem,
  mapSupabaseError,
  removeBuktiPhotos,
  updateSrrRecord,
  uploadBuktiPhoto,
} from '../lib/supabase.js';
import { CameraIcon, CloseIcon, GalleryIcon, TrashIcon } from './Icons.jsx';

export default function SrrDetailModal({
  srr,
  userId,
  onClose,
  onUpdated,
  onDeleted,
  onShowToast,
}) {
  const editCameraInputRef = useRef(null);
  const editGalleryInputRef = useRef(null);
  const nextEditPhotoIdRef = useRef(1);
  const editNewPhotosRef = useRef([]);

  const photoPaths = useMemo(() => getPhotoPathsFromSrr(srr), [srr]);
  const photoPathsKey = photoPaths.join('\n');

  const [signedUrlMap, setSignedUrlMap] = useState({});
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [lightboxIndex, setLightboxIndex] = useState(null);

  const [editing, setEditing] = useState(false);
  const [editToko, setEditToko] = useState(srr.toko || '');
  const [editTanggal, setEditTanggal] = useState(srr.tanggal || '');
  const [editTanggalCek, setEditTanggalCek] = useState(srr.tanggal_cek || '');
  const [editNilai, setEditNilai] = useState(String(srr.nilai ?? 0));
  const [editCatatan, setEditCatatan] = useState(srr.catatan || '');
  const [editExistingPaths, setEditExistingPaths] = useState(() =>
    getPhotoPathsFromSrr(srr)
  );
  const [editNewPhotos, setEditNewPhotos] = useState([]); // [{ localId, blob, width, height, sizeBytes, previewUrl }]
  const [editCompressing, setEditCompressing] = useState(false);
  const [editCompressProgress, setEditCompressProgress] = useState('');
  const [editPhotoNotice, setEditPhotoNotice] = useState('');
  const [editPhotoError, setEditPhotoError] = useState('');
  const [saveProgress, setSaveProgress] = useState('');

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

  const lightboxPhotos = useMemo(
    () =>
      photoPaths
        .map((path, index) => ({
          path,
          index,
          url: signedUrlMap[path] || '',
        }))
        .filter((entry) => Boolean(entry.url)),
    [photoPaths, signedUrlMap]
  );

  useEffect(() => {
    editNewPhotosRef.current = editNewPhotos;
  }, [editNewPhotos]);

  useEffect(() => {
    return () => {
      for (const item of editNewPhotosRef.current) {
        if (item?.previewUrl) {
          URL.revokeObjectURL(item.previewUrl);
        }
      }
    };
  }, []);

  useEffect(() => {
    setEditToko(srr.toko || '');
    setEditTanggal(srr.tanggal || '');
    setEditTanggalCek(srr.tanggal_cek || '');
    setEditNilai(String(srr.nilai ?? 0));
    setEditCatatan(srr.catatan || '');
    if (!editing) {
      setEditExistingPaths(getPhotoPathsFromSrr(srr));
    }
  }, [srr, editing]);

  useEffect(() => {
    let active = true;
    const loadSignedPhotos = async () => {
      if (photoPaths.length === 0) {
        setSignedUrlMap({});
        setPhotoError('');
        setPhotoLoading(false);
        return;
      }
      setPhotoLoading(true);
      setPhotoError('');
      try {
        const urls = await createSignedPhotoUrls(photoPaths, 3600);
        if (active) setSignedUrlMap(urls);
      } catch (err) {
        if (active) {
          setPhotoError(mapSupabaseError(err, 'Gagal memuat foto bukti.'));
        }
      } finally {
        if (active) setPhotoLoading(false);
      }
    };
    loadSignedPhotos();
    return () => {
      active = false;
    };
  }, [photoPathsKey]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (lightboxIndex !== null) {
          setLightboxIndex(null);
        } else {
          onClose();
        }
      } else if (lightboxIndex !== null && lightboxPhotos.length > 1) {
        if (event.key === 'ArrowRight') {
          setLightboxIndex((prev) =>
            prev === null ? null : (prev + 1) % lightboxPhotos.length
          );
        } else if (event.key === 'ArrowLeft') {
          setLightboxIndex((prev) =>
            prev === null
              ? null
              : (prev - 1 + lightboxPhotos.length) % lightboxPhotos.length
          );
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxIndex, lightboxPhotos.length, onClose]);

  const revokeAndClearEditNewPhotos = () => {
    for (const item of editNewPhotosRef.current) {
      if (item?.previewUrl) {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
    setEditNewPhotos([]);
    if (editCameraInputRef.current) editCameraInputRef.current.value = '';
    if (editGalleryInputRef.current) editGalleryInputRef.current.value = '';
  };

  const openEditMode = () => {
    revokeAndClearEditNewPhotos();
    setEditToko(srr.toko || '');
    setEditTanggal(srr.tanggal || '');
    setEditTanggalCek(srr.tanggal_cek || '');
    setEditNilai(String(srr.nilai ?? 0));
    setEditCatatan(srr.catatan || '');
    setEditExistingPaths(getPhotoPathsFromSrr(srr));
    setEditPhotoNotice('');
    setEditPhotoError('');
    setErrorMsg('');
    setEditing(true);
  };

  const cancelEditMode = () => {
    revokeAndClearEditNewPhotos();
    setEditExistingPaths(getPhotoPathsFromSrr(srr));
    setEditPhotoNotice('');
    setEditPhotoError('');
    setErrorMsg('');
    setEditing(false);
  };

  const handleEditPhotoSelect = async (event) => {
    const selectedFiles = Array.from(event.target.files || []);
    event.target.value = '';
    if (selectedFiles.length === 0) return;

    const currentCount = editExistingPaths.length + editNewPhotosRef.current.length;
    const plan = planPhotoAddition(currentCount, selectedFiles, MAX_PHOTOS_PER_SRR);

    setEditPhotoNotice('');
    setEditPhotoError('');

    if (plan.accepted.length === 0) {
      setEditPhotoNotice(
        `Maksimal ${MAX_PHOTOS_PER_SRR} foto per SRR sudah tercapai.`
      );
      return;
    }

    setEditCompressing(true);
    const added = [];
    let failedCount = 0;
    let firstFailMsg = '';

    try {
      for (let i = 0; i < plan.accepted.length; i += 1) {
        if (plan.accepted.length > 1) {
          setEditCompressProgress(
            `Memproses foto ${i + 1}/${plan.accepted.length}...`
          );
        } else {
          setEditCompressProgress('Memproses foto...');
        }
        try {
          const compressed = await compressImageToJpeg(plan.accepted[i], {
            maxSide: 1600,
            quality: 0.82,
          });
          const localId = nextEditPhotoIdRef.current;
          nextEditPhotoIdRef.current += 1;
          added.push({ ...compressed, localId });
        } catch (err) {
          failedCount += 1;
          if (!firstFailMsg) {
            firstFailMsg = err?.message || 'Gagal memproses foto.';
          }
        }
      }

      if (added.length > 0) {
        setEditNewPhotos((prev) => [...prev, ...added]);
      }

      if (plan.skippedCount > 0) {
        setEditPhotoNotice(
          `Maksimal ${MAX_PHOTOS_PER_SRR} foto per SRR. ${plan.skippedCount} foto tambahan tidak dimasukkan.`
        );
      }

      if (failedCount > 0) {
        setEditPhotoError(
          failedCount === 1
            ? `${firstFailMsg} Coba pilih foto lain.`
            : `${failedCount} foto gagal diproses (${firstFailMsg}).`
        );
      }
    } finally {
      setEditCompressing(false);
      setEditCompressProgress('');
    }
  };

  const handleRemoveEditExistingPhoto = (pathToRemove) => {
    setEditExistingPaths((prev) => prev.filter((p) => p !== pathToRemove));
    setEditPhotoNotice('');
  };

  const handleRemoveEditNewPhoto = (localId) => {
    setEditNewPhotos((prev) => {
      const target = prev.find((item) => item.localId === localId);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((item) => item.localId !== localId);
    });
    setEditPhotoNotice('');
  };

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

    const totalEditPhotos = editExistingPaths.length + editNewPhotos.length;
    if (totalEditPhotos > MAX_PHOTOS_PER_SRR) {
      setErrorMsg(`Maksimal ${MAX_PHOTOS_PER_SRR} foto per SRR.`);
      return;
    }

    setBusy(true);
    const uploadedNewPaths = [];

    try {
      // 1. Upload foto baru bila ada
      for (let i = 0; i < editNewPhotos.length; i += 1) {
        setSaveProgress(
          editNewPhotos.length > 1
            ? `Mengunggah foto baru ${i + 1}/${editNewPhotos.length}...`
            : 'Mengunggah foto baru...'
        );
        try {
          const uploadedPath = await uploadBuktiPhoto(userId, editNewPhotos[i].blob);
          uploadedNewPaths.push(uploadedPath);
        } catch (uploadErr) {
          if (uploadedNewPaths.length > 0) {
            await removeBuktiPhotos(uploadedNewPaths);
          }
          const prefix =
            editNewPhotos.length > 1
              ? `Gagal unggah foto baru ke-${i + 1} dari ${editNewPhotos.length}`
              : 'Gagal unggah foto baru';
          setErrorMsg(
            `${prefix}: ${mapSupabaseError(uploadErr, 'Periksa koneksi internet.')}`
          );
          return;
        }
      }

      const finalPaths = [...editExistingPaths, ...uploadedNewPaths];
      const photoCols = buildPhotoPayload(finalPaths);
      const removedPaths = getRemovedPhotoPaths(photoPaths, finalPaths);

      setSaveProgress('Menyimpan perubahan...');
      const updated = await updateSrrRecord(srr.id, userId, {
        toko: cleanToko,
        tanggal: cleanTanggal,
        tanggal_cek: cleanTanggalCek,
        nilai: parsedNilai,
        catatan: editCatatan.trim() || null,
        foto_path: photoCols.foto_path,
        foto_paths: photoCols.foto_paths,
      });

      // Hapus foto lama yang dihapus user dari storage setelah update DB berhasil
      if (removedPaths.length > 0) {
        await removeBuktiPhotos(removedPaths);
      }

      revokeAndClearEditNewPhotos();
      onUpdated({ ...srr, ...updated });
      setEditing(false);
      onShowToast?.('Perubahan SRR berhasil disimpan.');
    } catch (err) {
      if (uploadedNewPaths.length > 0) {
        await removeBuktiPhotos(uploadedNewPaths);
      }
      setErrorMsg(mapSupabaseError(err, 'Gagal menyimpan perubahan SRR.'));
    } finally {
      setBusy(false);
      setSaveProgress('');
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
      await deleteSrrRecord(srr.id, userId, photoPaths);
      onShowToast?.(`SRR ${srr.nomor_srr} dihapus.`);
      onDeleted(srr.id);
    } catch (err) {
      setErrorMsg(mapSupabaseError(err, 'Gagal menghapus SRR.'));
      setBusy(false);
    }
  };

  const totalEditPhotos = editExistingPaths.length + editNewPhotos.length;
  const isEditAtPhotoLimit = totalEditPhotos >= MAX_PHOTOS_PER_SRR;
  const removedExistingCount = getRemovedPhotoPaths(
    photoPaths,
    editExistingPaths
  ).length;
  const activeLightboxPhoto =
    lightboxIndex !== null ? lightboxPhotos[lightboxIndex] || null : null;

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
          {photoPaths.length > 0 && !editing && (
            <section className="card">
              <div className="card-title">
                <span>
                  Foto Bukti ({photoPaths.length})
                </span>
                <span className="field-hint">Ketuk untuk perbesar</span>
              </div>
              {photoLoading ? (
                <div className="state-box" style={{ padding: '16px' }}>
                  <div className="spinner" aria-hidden="true" />
                  <span className="field-hint">Memuat foto bukti...</span>
                </div>
              ) : photoError ? (
                <div className="alert alert-error">{photoError}</div>
              ) : (
                <div
                  className={`detail-photo-grid ${
                    photoPaths.length === 1 ? 'single' : ''
                  }`}
                >
                  {photoPaths.map((path, idx) => {
                    const url = signedUrlMap[path];
                    const lbIdx = lightboxPhotos.findIndex((p) => p.path === path);
                    if (!url) {
                      return (
                        <div key={path} className="detail-photo-missing">
                          <span className="field-hint">
                            Foto #{idx + 1} tidak tersedia
                          </span>
                        </div>
                      );
                    }
                    return (
                      <button
                        key={path}
                        type="button"
                        className="detail-photo-btn"
                        onClick={() => {
                          if (lbIdx >= 0) setLightboxIndex(lbIdx);
                        }}
                        aria-label={`Perbesar foto bukti ${idx + 1}`}
                      >
                        <img
                          src={url}
                          alt={`Foto bukti ${idx + 1} SRR ${srr.nomor_srr}`}
                          className="detail-photo-thumb"
                          width={600}
                          height={180}
                        />
                        {photoPaths.length > 1 && (
                          <span className="photo-thumb-badge tabular">
                            #{idx + 1}
                          </span>
                        )}
                        <span className="detail-photo-hint">Perbesar</span>
                      </button>
                    );
                  })}
                </div>
              )}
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
                  if (editing) {
                    cancelEditMode();
                  } else {
                    openEditMode();
                  }
                }}
                disabled={busy || editCompressing}
              >
                {editing ? 'Batal Edit' : 'Edit Info & Foto'}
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

                {/* Kelola Foto dalam Form Edit */}
                <div className="edit-photo-section">
                  <div className="card-title" style={{ marginBottom: 0 }}>
                    <span>Foto Bukti</span>
                    <span
                      className={`photo-count-pill tabular ${
                        isEditAtPhotoLimit ? 'full' : ''
                      }`}
                    >
                      {totalEditPhotos} / {MAX_PHOTOS_PER_SRR} foto
                    </span>
                  </div>

                  <input
                    ref={editCameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="sr-only"
                    onChange={handleEditPhotoSelect}
                    disabled={busy || editCompressing || isEditAtPhotoLimit}
                  />
                  <input
                    ref={editGalleryInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="sr-only"
                    onChange={handleEditPhotoSelect}
                    disabled={busy || editCompressing || isEditAtPhotoLimit}
                  />

                  {totalEditPhotos > 0 ? (
                    <div
                      className={`photo-grid ${
                        totalEditPhotos === 1 ? 'single' : ''
                      }`}
                    >
                      {editExistingPaths.map((path, idx) => {
                        const url = signedUrlMap[path];
                        return (
                          <div key={path} className="photo-thumb-card">
                            <div className="photo-thumb-media">
                              {url ? (
                                <img
                                  src={url}
                                  alt={`Foto tersimpan ${idx + 1}`}
                                  className="photo-thumb-img"
                                  width={400}
                                  height={160}
                                />
                              ) : (
                                <div className="detail-photo-missing">
                                  <span className="field-hint">
                                    Foto #{idx + 1}
                                  </span>
                                </div>
                              )}
                              <span className="photo-thumb-badge tabular">
                                #{idx + 1}
                              </span>
                            </div>
                            <div className="photo-thumb-footer">
                              <span className="photo-meta">Foto tersimpan</span>
                              <button
                                type="button"
                                className="btn btn-danger-outline photo-thumb-remove"
                                onClick={() => handleRemoveEditExistingPhoto(path)}
                                disabled={busy || editCompressing}
                                aria-label={`Hapus foto tersimpan ${idx + 1}`}
                              >
                                <TrashIcon size={16} />
                                Hapus
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {editNewPhotos.map((item, idx) => {
                        const displayNum = editExistingPaths.length + idx + 1;
                        return (
                          <div key={item.localId} className="photo-thumb-card">
                            <div className="photo-thumb-media">
                              <img
                                src={item.previewUrl}
                                alt={`Foto baru ${displayNum}`}
                                className="photo-thumb-img"
                                width={item.width}
                                height={item.height}
                              />
                              <span className="photo-thumb-badge new tabular">
                                #{displayNum} Baru
                              </span>
                            </div>
                            <div className="photo-thumb-footer">
                              <span className="photo-meta tabular">
                                {item.width}x{item.height} ({formatFileSize(item.sizeBytes)})
                              </span>
                              <button
                                type="button"
                                className="btn btn-danger-outline photo-thumb-remove"
                                onClick={() => handleRemoveEditNewPhoto(item.localId)}
                                disabled={busy || editCompressing}
                                aria-label={`Hapus foto baru ${displayNum}`}
                              >
                                <TrashIcon size={16} />
                                Hapus
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="field-hint" style={{ margin: 0 }}>
                      Belum ada foto bukti. Tambahkan dari kamera atau galeri.
                    </p>
                  )}

                  {removedExistingCount > 0 && (
                    <span className="field-hint">
                      {removedExistingCount} foto lama akan dihapus dari penyimpanan saat perubahan disimpan.
                    </span>
                  )}

                  {!isEditAtPhotoLimit ? (
                    <div className="photo-cta-grid">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => editCameraInputRef.current?.click()}
                        disabled={busy || editCompressing}
                      >
                        <CameraIcon size={18} />
                        {editCompressing
                          ? editCompressProgress || 'Memproses...'
                          : '+ Foto Kamera'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => editGalleryInputRef.current?.click()}
                        disabled={busy || editCompressing}
                      >
                        <GalleryIcon size={18} />
                        + Dari Galeri
                      </button>
                    </div>
                  ) : (
                    <div className="alert alert-info" role="status">
                      Maksimal {MAX_PHOTOS_PER_SRR} foto tercapai. Hapus salah satu foto jika ingin menambah lagi.
                    </div>
                  )}

                  {editPhotoNotice && (
                    <div className="alert alert-warn" role="status">
                      {editPhotoNotice}
                    </div>
                  )}

                  {editPhotoError && (
                    <div className="alert alert-error" role="alert">
                      {editPhotoError}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  className="btn btn-primary btn-block"
                  disabled={busy || editCompressing}
                >
                  {busy ? saveProgress || 'Menyimpan...' : 'Simpan Perubahan'}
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

      {activeLightboxPhoto && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau foto ukuran penuh"
          onClick={() => setLightboxIndex(null)}
        >
          <div className="lightbox-topbar" onClick={(e) => e.stopPropagation()}>
            <span className="lightbox-counter tabular">
              Foto {lightboxIndex + 1} / {lightboxPhotos.length}
            </span>
            <button
              type="button"
              className="lightbox-close"
              onClick={() => setLightboxIndex(null)}
            >
              Tutup
            </button>
          </div>
          <img
            src={activeLightboxPhoto.url}
            alt={`Foto ${lightboxIndex + 1} ukuran penuh SRR ${srr.nomor_srr}`}
            className="lightbox-img"
            width={1200}
            height={900}
            onClick={(e) => e.stopPropagation()}
          />
          {lightboxPhotos.length > 1 && (
            <div className="lightbox-nav" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="lightbox-nav-btn"
                onClick={() =>
                  setLightboxIndex(
                    (lightboxIndex - 1 + lightboxPhotos.length) %
                      lightboxPhotos.length
                  )
                }
              >
                Sebelumnya
              </button>
              <button
                type="button"
                className="lightbox-nav-btn"
                onClick={() =>
                  setLightboxIndex((lightboxIndex + 1) % lightboxPhotos.length)
                }
              >
                Berikutnya
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
