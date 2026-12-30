import { useEffect, useRef, useState } from 'react';
import {
  KONDISI_OPTIONS,
  MAX_PHOTOS_PER_SRR,
  formatRupiah,
  getTodayDateString,
  isSupabaseDuplicateSrrError,
  parseRupiahInput,
  planPhotoAddition,
  validateSrrForm,
} from '../lib/bsLogic.js';
import { blobToBase64, compressImageToJpeg, formatFileSize } from '../lib/imageCompress.js';
import {
  mergeMultipleScanResults,
  mergeScannedDataIntoForm,
} from '../lib/srrOcr.js';
import {
  insertSrrAndItems,
  mapSupabaseError,
  removeBuktiPhotos,
  uploadBuktiPhoto,
} from '../lib/supabase.js';
import { CameraIcon, GalleryIcon, ScanDocIcon, TrashIcon } from './Icons.jsx';

function createEmptyItem(id) {
  return {
    localId: id,
    nama: '',
    kode: '',
    pkg: '0',
    frc: '0',
    kondisiPreset: 'Rusak',
    kondisiCustom: '',
  };
}

export default function AddSrrTab({ userId, existingSrr, onSaved, onShowToast }) {
  const nextItemIdRef = useRef(2);
  const nextPhotoIdRef = useRef(1);
  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);
  const scanAbortRef = useRef(null);
  const photosRef = useRef([]);

  const [photos, setPhotos] = useState([]); // [{ localId, blob, width, height, sizeBytes, previewUrl }]
  const [compressing, setCompressing] = useState(false);
  const [compressProgress, setCompressProgress] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [photoNotice, setPhotoNotice] = useState('');
  const [readingPhoto, setReadingPhoto] = useState(false);
  const [scanProgress, setScanProgress] = useState('');
  const [scanStatus, setScanStatus] = useState('idle'); // 'idle' | 'success' | 'empty' | 'error'
  const [scanMessage, setScanMessage] = useState('');
  const [scanMismatchPhotos, setScanMismatchPhotos] = useState([]);

  const [nomorSrr, setNomorSrr] = useState('');
  const [toko, setToko] = useState('');
  const [tanggal, setTanggal] = useState(getTodayDateString);
  const [tanggalCek, setTanggalCek] = useState(getTodayDateString);
  const [nilai, setNilai] = useState('');
  const [catatan, setCatatan] = useState('');
  const [status, setStatus] = useState('sudah_dicek');
  const [items, setItems] = useState(() => [createEmptyItem(1)]);

  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [uploadFailed, setUploadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState('');

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(() => {
    return () => {
      for (const item of photosRef.current) {
        if (item?.previewUrl) {
          URL.revokeObjectURL(item.previewUrl);
        }
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      scanAbortRef.current?.abort();
    };
  }, []);

  const resetScanState = () => {
    scanAbortRef.current?.abort();
    scanAbortRef.current = null;
    setReadingPhoto(false);
    setScanProgress('');
    setScanStatus('idle');
    setScanMessage('');
    setScanMismatchPhotos([]);
  };

  const clearAllPhotos = () => {
    resetScanState();
    for (const item of photosRef.current) {
      if (item?.previewUrl) {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
    setPhotos([]);
    setPhotoError('');
    setPhotoNotice('');
    setUploadFailed(false);
    if (cameraInputRef.current) cameraInputRef.current.value = '';
    if (galleryInputRef.current) galleryInputRef.current.value = '';
  };

  const removePhotoAt = (localId) => {
    resetScanState();
    setPhotos((prev) => {
      const target = prev.find((p) => p.localId === localId);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((p) => p.localId !== localId);
    });
    setPhotoError('');
    setPhotoNotice('');
    setUploadFailed(false);
  };

  const handlePhotoSelect = async (event) => {
    const selectedFiles = Array.from(event.target.files || []);
    event.target.value = '';
    if (selectedFiles.length === 0) return;

    const currentCount = photosRef.current.length;
    const plan = planPhotoAddition(currentCount, selectedFiles, MAX_PHOTOS_PER_SRR);

    setPhotoError('');
    setPhotoNotice('');
    setUploadFailed(false);

    if (plan.accepted.length === 0) {
      setPhotoNotice(
        `Maksimal ${MAX_PHOTOS_PER_SRR} foto per SRR sudah tercapai.`
      );
      return;
    }

    resetScanState();

    setCompressing(true);
    const added = [];
    let failedCount = 0;
    let firstFailMsg = '';

    try {
      for (let i = 0; i < plan.accepted.length; i += 1) {
        if (plan.accepted.length > 1) {
          setCompressProgress(`Memproses foto ${i + 1}/${plan.accepted.length}...`);
        } else {
          setCompressProgress('Memproses foto...');
        }
        try {
          const compressed = await compressImageToJpeg(plan.accepted[i], {
            maxSide: 1600,
            quality: 0.82,
          });
          const localId = nextPhotoIdRef.current;
          nextPhotoIdRef.current += 1;
          added.push({ ...compressed, localId });
        } catch (err) {
          failedCount += 1;
          if (!firstFailMsg) {
            firstFailMsg = err?.message || 'Gagal memproses foto.';
          }
        }
      }

      if (added.length > 0) {
        setPhotos((prev) => [...prev, ...added]);
      }

      if (plan.skippedCount > 0) {
        setPhotoNotice(
          `Maksimal ${MAX_PHOTOS_PER_SRR} foto per SRR. ${plan.skippedCount} foto tambahan tidak dimasukkan.`
        );
      }

      if (failedCount > 0) {
        setPhotoError(
          failedCount === 1
            ? `${firstFailMsg} Coba pilih foto lain.`
            : `${failedCount} foto gagal diproses (${firstFailMsg}).`
        );
      }
    } finally {
      setCompressing(false);
      setCompressProgress('');
    }
  };

  const isAtPhotoLimit = photos.length >= MAX_PHOTOS_PER_SRR;

  const handleAutoReadPhoto = async () => {
    if (photos.length === 0 || readingPhoto || saving || compressing) return;

    const photosToScan = photos.slice(0, MAX_PHOTOS_PER_SRR);
    const totalPhotos = photosToScan.length;

    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;

    setReadingPhoto(true);
    setScanProgress(`Membaca foto 1 dari ${totalPhotos}...`);
    setScanStatus('idle');
    setScanMessage('');
    setScanMismatchPhotos([]);

    try {
      const scanResults = [];

      for (let i = 0; i < totalPhotos; i += 1) {
        if (controller.signal.aborted) return;

        const photoNum = i + 1;
        setScanProgress(`Membaca foto ${photoNum} dari ${totalPhotos}...`);

        const targetPhoto = photosToScan[i];
        if (!targetPhoto?.blob) {
          setScanStatus('error');
          setScanMessage(
            totalPhotos > 1
              ? `Foto ${photoNum} dari ${totalPhotos} tidak dapat dibaca. Isian form tidak diubah.`
              : 'Foto tidak dapat dibaca. Silakan isi manual.'
          );
          return;
        }

        let response;
        try {
          const imageBase64 = await blobToBase64(targetPhoto.blob);
          const mimeType = targetPhoto.blob.type || 'image/jpeg';

          response = await fetch('/api/baca-srr', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              image_base64: imageBase64,
              mime_type: mimeType,
            }),
            signal: controller.signal,
          });
        } catch (err) {
          if (err?.name === 'AbortError') return;
          setScanStatus('error');
          setScanMessage(
            totalPhotos > 1
              ? `Gagal terhubung saat membaca foto ${photoNum} dari ${totalPhotos}. Periksa koneksi atau isi manual. Isian form tidak diubah.`
              : 'Tidak dapat terhubung ke layanan baca otomatis. Periksa koneksi atau isi manual.'
          );
          return;
        }

        const payload = await response.json().catch(() => null);

        if (!response.ok || !payload || typeof payload !== 'object') {
          const rawErr =
            (typeof payload?.error === 'string' && payload.error.trim()) ||
            'Gagal membaca foto otomatis. Silakan isi manual.';
          setScanStatus('error');
          setScanMessage(
            totalPhotos > 1
              ? `Gagal pada foto ${photoNum} dari ${totalPhotos}: ${rawErr} Isian form tidak diubah.`
              : rawErr
          );
          return;
        }

        scanResults.push(payload);
      }

      if (controller.signal.aborted) return;

      const combined = mergeMultipleScanResults(scanResults);

      if (!combined.ok) {
        setScanStatus('error');
        setScanMessage(combined.error);
        setScanMismatchPhotos(combined.photoNumbers || []);
        return;
      }

      const merged = mergeScannedDataIntoForm(
        {
          nomorSrr,
          toko,
          tanggal,
          nilai,
          items,
        },
        combined.data,
        () => {
          const id = nextItemIdRef.current;
          nextItemIdRef.current += 1;
          return id;
        }
      );

      if (merged.empty) {
        setScanStatus('empty');
        setScanMessage(
          totalPhotos > 1
            ? 'Semua foto tidak terbaca atau bukan dokumen SRR. Isian Anda tidak diubah, silakan isi manual.'
            : 'Foto tidak terbaca atau bukan dokumen SRR. Isian Anda tidak diubah, silakan isi manual.'
        );
        return;
      }

      if (merged.appliedFields.includes('nomor_srr')) {
        setNomorSrr(merged.nextForm.nomorSrr);
      }
      if (merged.appliedFields.includes('toko')) {
        setToko(merged.nextForm.toko);
      }
      if (merged.appliedFields.includes('tanggal')) {
        setTanggal(merged.nextForm.tanggal);
      }
      if (merged.appliedFields.includes('nilai')) {
        setNilai(merged.nextForm.nilai);
      }
      if (merged.appliedFields.includes('items')) {
        setItems(merged.nextForm.items);
      }

      setFieldErrors((prev) => {
        const next = { ...prev };
        for (const field of merged.appliedFields) {
          delete next[field];
        }
        return next;
      });
      setSubmitError('');
      setScanStatus('success');
      setScanMessage(
        totalPhotos > 1
          ? `Terbaca dari ${totalPhotos} foto, periksa lagi sebelum simpan`
          : 'Terbaca, periksa lagi sebelum simpan'
      );
    } finally {
      if (scanAbortRef.current === controller) {
        scanAbortRef.current = null;
        setReadingPhoto(false);
        setScanProgress('');
      }
    }
  };

  const updateItemField = (localId, field, value) => {
    setItems((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, [field]: value } : item
      )
    );
    if (fieldErrors.items) {
      setFieldErrors((prev) => ({ ...prev, items: undefined }));
    }
  };

  const addItemRow = () => {
    const id = nextItemIdRef.current;
    nextItemIdRef.current += 1;
    setItems((prev) => [...prev, createEmptyItem(id)]);
  };

  const removeItemRow = (localId) => {
    setItems((prev) => {
      if (prev.length <= 1) {
        return [createEmptyItem(nextItemIdRef.current++)];
      }
      return prev.filter((item) => item.localId !== localId);
    });
  };

  const resetForm = () => {
    clearAllPhotos();
    setNomorSrr('');
    setToko('');
    setTanggal(getTodayDateString());
    setTanggalCek(getTodayDateString());
    setNilai('');
    setCatatan('');
    setStatus('sudah_dicek');
    const freshId = nextItemIdRef.current++;
    setItems([createEmptyItem(freshId)]);
    setFieldErrors({});
    setSubmitError('');
    setUploadFailed(false);
  };

  const executeSave = async ({ skipPhoto = false } = {}) => {
    setSubmitError('');
    setUploadFailed(false);

    const validation = validateSrrForm(
      {
        nomor_srr: nomorSrr,
        toko,
        tanggal,
        tanggal_cek: tanggalCek,
        nilai,
        catatan,
        status,
        items,
      },
      existingSrr
    );

    setFieldErrors(validation.errors);
    if (!validation.valid) {
      if (validation.errors.nomor_srr) {
        setSubmitError(validation.errors.nomor_srr);
      } else {
        setSubmitError('Periksa kembali kolom yang masih belum lengkap.');
      }
      return;
    }

    setSaving(true);
    const uploadedPaths = [];
    const hadPhotos = photos.length > 0;

    try {
      // 1. Upload semua foto bukti terlebih dahulu bila ada dan tidak dilewati
      if (hadPhotos && !skipPhoto) {
        for (let i = 0; i < photos.length; i += 1) {
          setSaveProgress(
            photos.length > 1
              ? `Mengunggah foto ${i + 1}/${photos.length}...`
              : 'Mengunggah foto...'
          );
          try {
            const path = await uploadBuktiPhoto(userId, photos[i].blob);
            uploadedPaths.push(path);
          } catch (uploadErr) {
            if (uploadedPaths.length > 0) {
              await removeBuktiPhotos(uploadedPaths);
            }
            setUploadFailed(true);
            const prefix =
              photos.length > 1
                ? `Gagal unggah foto ke-${i + 1} dari ${photos.length}`
                : 'Gagal unggah foto bukti';
            setSubmitError(
              `${prefix}: ${mapSupabaseError(uploadErr, 'Periksa koneksi internet.')}`
            );
            return;
          }
        }
      }

      // 2. Insert ke bs_srr lalu bs_items
      setSaveProgress('Menyimpan SRR...');
      const created = await insertSrrAndItems({
        userId,
        srrData: validation.data,
        items: validation.data.items,
        fotoPaths: uploadedPaths,
      });

      resetForm();
      onShowToast?.(
        skipPhoto && hadPhotos
          ? `SRR ${created.nomor_srr} tersimpan tanpa foto.`
          : `SRR ${created.nomor_srr} berhasil disimpan.`
      );
      onSaved?.(created);
    } catch (err) {
      if (uploadedPaths.length > 0) {
        await removeBuktiPhotos(uploadedPaths);
      }
      if (isSupabaseDuplicateSrrError(err)) {
        setFieldErrors((prev) => ({
          ...prev,
          nomor_srr: 'Nomor SRR ini sudah ada',
        }));
        setSubmitError('Nomor SRR ini sudah ada');
      } else {
        setSubmitError(mapSupabaseError(err, 'Gagal menyimpan data SRR.'));
      }
    } finally {
      setSaving(false);
      setSaveProgress('');
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    executeSave({ skipPhoto: false });
  };

  const parsedNilai = parseRupiahInput(nilai);

  return (
    <form className="section-pad" onSubmit={handleSubmit} noValidate>
      {/* Langkah 1: Foto Bukti */}
      <section className="card photo-box" aria-labelledby="foto-bukti-heading">
        <div className="card-title">
          <span id="foto-bukti-heading">1. Foto Bukti SRR</span>
          <span
            className={`photo-count-pill tabular ${isAtPhotoLimit ? 'full' : ''}`}
          >
            {photos.length} / {MAX_PHOTOS_PER_SRR} foto
          </span>
        </div>
        <span className="field-hint">
          Bisa pilih banyak foto sekaligus dari galeri atau tambah satu-satu dari kamera. Otomatis kompres maks 1600px.
        </span>

        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={handlePhotoSelect}
          disabled={saving || compressing || readingPhoto || isAtPhotoLimit}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          onChange={handlePhotoSelect}
          disabled={saving || compressing || readingPhoto || isAtPhotoLimit}
        />

        {photos.length === 0 ? (
          <div className="photo-cta-grid">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => cameraInputRef.current?.click()}
              disabled={saving || compressing}
            >
              <CameraIcon size={20} />
              {compressing ? compressProgress || 'Memproses...' : 'Foto Kamera'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => galleryInputRef.current?.click()}
              disabled={saving || compressing}
            >
              <GalleryIcon size={18} />
              Pilih Galeri
            </button>
          </div>
        ) : (
          <>
            <div
              className={`photo-grid ${photos.length === 1 ? 'single' : ''}`}
            >
              {photos.map((item, idx) => (
                <div key={item.localId} className="photo-thumb-card">
                  <div className="photo-thumb-media">
                    <img
                      src={item.previewUrl}
                      alt={`Pratinjau foto bukti ${idx + 1}`}
                      className="photo-thumb-img"
                      width={item.width}
                      height={item.height}
                    />
                    <span className="photo-thumb-badge tabular">
                      {idx === 0 && photos.length > 1 ? '#1 Utama' : `#${idx + 1}`}
                    </span>
                  </div>
                  <div className="photo-thumb-footer">
                    <span className="photo-meta tabular">
                      {item.width}x{item.height} ({formatFileSize(item.sizeBytes)})
                    </span>
                    <button
                      type="button"
                      className="btn btn-danger-outline photo-thumb-remove"
                      onClick={() => removePhotoAt(item.localId)}
                      disabled={saving || readingPhoto}
                      aria-label={`Hapus foto nomor ${idx + 1}`}
                    >
                      <TrashIcon size={16} />
                      Hapus
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {!isAtPhotoLimit ? (
              <div className="photo-cta-grid">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => cameraInputRef.current?.click()}
                  disabled={saving || compressing || readingPhoto}
                >
                  <CameraIcon size={18} />
                  {compressing ? compressProgress || 'Memproses...' : '+ Foto Kamera'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => galleryInputRef.current?.click()}
                  disabled={saving || compressing || readingPhoto}
                >
                  <GalleryIcon size={18} />
                  + Dari Galeri
                </button>
              </div>
            ) : (
              <div className="alert alert-info" role="status">
                Maksimal {MAX_PHOTOS_PER_SRR} foto tercapai. Hapus salah satu foto jika ingin menambah foto lain.
              </div>
            )}

            <button
              type="button"
              className="btn btn-primary btn-block btn-scan-srr"
              onClick={handleAutoReadPhoto}
              disabled={readingPhoto || saving || compressing}
            >
              {readingPhoto ? (
                <>
                  <span className="btn-spinner" aria-hidden="true" />
                  {scanProgress || 'Sedang membaca foto...'}
                </>
              ) : (
                <>
                  <ScanDocIcon size={20} />
                  Baca Otomatis dari Foto
                </>
              )}
            </button>
            {photos.length > 1 && (
              <span className="field-hint">
                Membaca semua {photos.length} foto berurutan dan menggabungkan item dari 1 SRR yang sama.
              </span>
            )}

            {readingPhoto && scanProgress && (
              <div className="alert alert-info tabular" role="status" aria-live="polite">
                {scanProgress}
              </div>
            )}
            {scanStatus === 'success' && scanMessage && (
              <div className="alert alert-ok" role="status">
                {scanMessage}
              </div>
            )}
            {scanStatus === 'empty' && scanMessage && (
              <div className="alert alert-warn" role="status">
                {scanMessage}
              </div>
            )}
            {scanStatus === 'error' && scanMessage && (
              <div className="alert alert-error" role="alert">
                {scanMismatchPhotos.length > 0 ? (
                  <>
                    <strong>{scanMessage}</strong>
                    <div className="scan-mismatch-list">
                      <span>Nomor SRR yang terbaca:</span>
                      <ul className="scan-nomor-list">
                        {scanMismatchPhotos.map((entry) => (
                          <li key={`${entry.photoIndex}-${entry.nomor_srr}`}>
                            Foto #{entry.photoIndex}:{' '}
                            <span className="mono">{entry.nomor_srr}</span>
                          </li>
                        ))}
                      </ul>
                      <span>
                        Hapus foto SRR yang berbeda lalu klik Baca Otomatis lagi.
                      </span>
                    </div>
                  </>
                ) : (
                  scanMessage
                )}
              </div>
            )}
          </>
        )}

        {photoNotice && (
          <div className="alert alert-warn" role="status">
            {photoNotice}
          </div>
        )}

        {photoError && (
          <div className="alert alert-error" role="alert">
            {photoError}
          </div>
        )}
      </section>

      {/* Langkah 2: Data SRR */}
      <section className="card form-grid" aria-labelledby="data-srr-heading">
        <div className="card-title">
          <span id="data-srr-heading">2. Data SRR</span>
        </div>

        <div className="form-row-2">
          <div className="field">
            <label htmlFor="input-nomor-srr" className="field-label">
              Nomor SRR *
            </label>
            <input
              id="input-nomor-srr"
              type="text"
              className="field-input mono"
              placeholder="Contoh: SRR-2026-001"
              value={nomorSrr}
              onChange={(e) => {
                setNomorSrr(e.target.value);
                if (fieldErrors.nomor_srr) {
                  setFieldErrors((prev) => ({ ...prev, nomor_srr: undefined }));
                }
              }}
              disabled={saving}
              required
            />
            {fieldErrors.nomor_srr && (
              <span className="field-error" role="alert">
                {fieldErrors.nomor_srr}
              </span>
            )}
          </div>

          <div className="field">
            <label htmlFor="input-toko" className="field-label">
              Toko *
            </label>
            <input
              id="input-toko"
              type="text"
              className="field-input"
              placeholder="Nama toko / outlet"
              value={toko}
              onChange={(e) => {
                setToko(e.target.value);
                if (fieldErrors.toko) {
                  setFieldErrors((prev) => ({ ...prev, toko: undefined }));
                }
              }}
              disabled={saving}
              required
            />
            {fieldErrors.toko && (
              <span className="field-error">{fieldErrors.toko}</span>
            )}
          </div>
        </div>

        <div className="form-row-2">
          <div className="field">
            <label htmlFor="input-tanggal" className="field-label">
              Tanggal SRR *
            </label>
            <input
              id="input-tanggal"
              type="date"
              className="field-input tabular"
              value={tanggal}
              onChange={(e) => {
                setTanggal(e.target.value);
                if (fieldErrors.tanggal) {
                  setFieldErrors((prev) => ({ ...prev, tanggal: undefined }));
                }
              }}
              disabled={saving}
              required
            />
            {fieldErrors.tanggal && (
              <span className="field-error">{fieldErrors.tanggal}</span>
            )}
          </div>

          <div className="field">
            <label htmlFor="input-tanggal-cek" className="field-label">
              Tanggal Cek
            </label>
            <input
              id="input-tanggal-cek"
              type="date"
              className="field-input tabular"
              value={tanggalCek}
              onChange={(e) => {
                setTanggalCek(e.target.value);
                if (fieldErrors.tanggal_cek) {
                  setFieldErrors((prev) => ({ ...prev, tanggal_cek: undefined }));
                }
              }}
              disabled={saving}
            />
            {fieldErrors.tanggal_cek && (
              <span className="field-error">{fieldErrors.tanggal_cek}</span>
            )}
          </div>
        </div>

        <div className="field">
          <label htmlFor="input-nilai" className="field-label">
            Nilai (Rp)
          </label>
          <input
            id="input-nilai"
            type="text"
            inputMode="numeric"
            className="field-input tabular"
            placeholder="0"
            value={nilai}
            onChange={(e) => {
              setNilai(e.target.value);
              if (fieldErrors.nilai) {
                setFieldErrors((prev) => ({ ...prev, nilai: undefined }));
              }
            }}
            disabled={saving}
          />
          {fieldErrors.nilai ? (
            <span className="field-error">{fieldErrors.nilai}</span>
          ) : (
            <span className="field-hint tabular">
              {Number.isFinite(parsedNilai) && nilai.trim()
                ? formatRupiah(parsedNilai)
                : 'Rp 0'}
            </span>
          )}
        </div>

        <div className="field">
          <span className="field-label">Status Pemeriksaan</span>
          <div className="segmented-2" role="group" aria-label="Status SRR">
            <button
              type="button"
              className={`seg-btn ${status === 'sudah_dicek' ? 'active-ok' : ''}`}
              aria-pressed={status === 'sudah_dicek'}
              onClick={() => setStatus('sudah_dicek')}
              disabled={saving}
            >
              Sudah Dicek
            </button>
            <button
              type="button"
              className={`seg-btn ${status === 'bermasalah' ? 'active-danger' : ''}`}
              aria-pressed={status === 'bermasalah'}
              onClick={() => setStatus('bermasalah')}
              disabled={saving}
            >
              Bermasalah
            </button>
          </div>
        </div>

        <div className="field">
          <label htmlFor="input-catatan" className="field-label">
            Catatan (Opsional)
          </label>
          <textarea
            id="input-catatan"
            className="field-textarea"
            rows={2}
            placeholder="Catatan tambahan lapangan..."
            value={catatan}
            onChange={(e) => setCatatan(e.target.value)}
            disabled={saving}
          />
        </div>
      </section>

      {/* Langkah 3: Daftar Item BS Dinamis */}
      <section className="card form-grid" aria-labelledby="item-bs-heading">
        <div className="card-title">
          <span id="item-bs-heading">3. Daftar Item BS ({items.length})</span>
        </div>

        {items.map((item, idx) => (
          <div key={item.localId} className="item-card">
            <div className="item-card-head">
              <span className="item-index">Item #{idx + 1}</span>
              <button
                type="button"
                className="btn btn-danger-outline"
                style={{ padding: '6px 12px', fontSize: '13px' }}
                onClick={() => removeItemRow(item.localId)}
                disabled={saving}
                aria-label={`Hapus item nomor ${idx + 1}`}
              >
                <TrashIcon size={15} />
                Hapus
              </button>
            </div>

            <div className="form-row-2">
              <div className="field">
                <label
                  htmlFor={`item-nama-${item.localId}`}
                  className="field-label"
                >
                  Nama Barang
                </label>
                <input
                  id={`item-nama-${item.localId}`}
                  type="text"
                  className="field-input"
                  placeholder="Nama produk BS"
                  value={item.nama}
                  onChange={(e) =>
                    updateItemField(item.localId, 'nama', e.target.value)
                  }
                  disabled={saving}
                />
              </div>

              <div className="field">
                <label
                  htmlFor={`item-kode-${item.localId}`}
                  className="field-label"
                >
                  Kode (Opsional)
                </label>
                <input
                  id={`item-kode-${item.localId}`}
                  type="text"
                  className="field-input mono"
                  placeholder="SKU / kode"
                  value={item.kode}
                  onChange={(e) =>
                    updateItemField(item.localId, 'kode', e.target.value)
                  }
                  disabled={saving}
                />
              </div>
            </div>

            <div className="item-qty-row">
              <div className="field">
                <label
                  htmlFor={`item-pkg-${item.localId}`}
                  className="field-label"
                >
                  PKG
                </label>
                <input
                  id={`item-pkg-${item.localId}`}
                  type="number"
                  min="0"
                  inputMode="numeric"
                  className="field-input tabular"
                  value={item.pkg}
                  onChange={(e) =>
                    updateItemField(item.localId, 'pkg', e.target.value)
                  }
                  disabled={saving}
                />
              </div>

              <div className="field">
                <label
                  htmlFor={`item-frc-${item.localId}`}
                  className="field-label"
                >
                  FRC
                </label>
                <input
                  id={`item-frc-${item.localId}`}
                  type="number"
                  min="0"
                  inputMode="numeric"
                  className="field-input tabular"
                  value={item.frc}
                  onChange={(e) =>
                    updateItemField(item.localId, 'frc', e.target.value)
                  }
                  disabled={saving}
                />
              </div>

              <div className="field">
                <label
                  htmlFor={`item-kondisi-${item.localId}`}
                  className="field-label"
                >
                  Kondisi
                </label>
                <select
                  id={`item-kondisi-${item.localId}`}
                  className="field-select"
                  value={item.kondisiPreset}
                  onChange={(e) =>
                    updateItemField(item.localId, 'kondisiPreset', e.target.value)
                  }
                  disabled={saving}
                >
                  {KONDISI_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {item.kondisiPreset === 'Lainnya' && (
              <div className="field">
                <label
                  htmlFor={`item-kondisi-custom-${item.localId}`}
                  className="field-label"
                >
                  Tulis Kondisi Lainnya
                </label>
                <input
                  id={`item-kondisi-custom-${item.localId}`}
                  type="text"
                  className="field-input"
                  placeholder="Contoh: Kemasan sobek / segel lepas"
                  value={item.kondisiCustom}
                  onChange={(e) =>
                    updateItemField(item.localId, 'kondisiCustom', e.target.value)
                  }
                  disabled={saving}
                />
              </div>
            )}
          </div>
        ))}

        {fieldErrors.items && (
          <div className="alert alert-error" role="alert">
            {fieldErrors.items}
          </div>
        )}

        <button
          type="button"
          className="btn btn-soft btn-block"
          onClick={addItemRow}
          disabled={saving}
        >
          + Tambah Baris Item BS
        </button>
      </section>

      {/* Alert Error & Upload Failure Recovery */}
      {submitError && (
        <div className="alert alert-error" role="alert">
          <span>{submitError}</span>
          {uploadFailed && (
            <div className="form-row-2">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => executeSave({ skipPhoto: false })}
                disabled={saving}
              >
                Coba Lagi
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => executeSave({ skipPhoto: true })}
                disabled={saving}
              >
                Simpan Tanpa Foto
              </button>
            </div>
          )}
        </div>
      )}

      <button
        type="submit"
        className="btn btn-primary btn-block"
        style={{ minHeight: '52px', fontSize: '15px' }}
        disabled={saving || compressing || readingPhoto}
      >
        {saving ? saveProgress || 'Menyimpan SRR...' : 'Simpan SRR'}
      </button>
    </form>
  );
}
