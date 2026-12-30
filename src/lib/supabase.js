import { createClient } from '@supabase/supabase-js';
import {
  buildPhotoPayload,
  generateUuid,
  getPhotoPathsFromSrr,
  getTodayDateString,
  isSupabaseDuplicateSrrError,
  normalizePhotoPaths,
} from './bsLogic.js';

export const STORAGE_BUCKET = 'bs-bukti';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;

export function mapSupabaseError(error, fallback = 'Terjadi kesalahan. Coba lagi.') {
  if (!error) return fallback;
  if (isSupabaseDuplicateSrrError(error)) {
    return 'Nomor SRR ini sudah ada';
  }
  const msg = String(error.message || '').trim();
  const lower = msg.toLowerCase();

  if (lower.includes('invalid login credentials')) {
    return 'Email atau kata sandi salah.';
  }
  if (lower.includes('user already registered')) {
    return 'Email ini sudah terdaftar. Silakan masuk.';
  }
  if (lower.includes('password should be at least')) {
    return 'Kata sandi minimal 6 karakter.';
  }
  if (lower.includes('invalid email') || lower.includes('unable to validate email')) {
    return 'Format email tidak valid.';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror')) {
    return 'Koneksi internet bermasalah. Periksa jaringan lalu coba lagi.';
  }
  if (lower.includes('row-level security')) {
    return 'Akses ditolak. Pastikan Anda sudah masuk dengan akun yang benar.';
  }
  return msg || fallback;
}

export async function fetchSrrWithItems(userId) {
  if (!supabase) throw new Error('Konfigurasi Supabase belum tersedia.');
  const { data, error } = await supabase
    .from('bs_srr')
    .select(
      'id, user_id, nomor_srr, toko, tanggal, tanggal_cek, nilai, catatan, status, foto_path, foto_paths, created_at, updated_at, bs_items(id, user_id, srr_id, nama, kode, pkg, frc, kondisi, created_at)'
    )
    .eq('user_id', userId)
    .order('tanggal', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data || []).map((row) => ({
    ...row,
    nilai: Number(row.nilai) || 0,
    foto_paths: Array.isArray(row.foto_paths) ? row.foto_paths : [],
    bs_items: Array.isArray(row.bs_items)
      ? [...row.bs_items].sort((a, b) =>
          String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''))
        )
      : [],
  }));
}

export async function uploadBuktiPhoto(userId, jpegBlob) {
  if (!supabase) throw new Error('Konfigurasi Supabase belum tersedia.');
  const filePath = `${userId}/${generateUuid()}.jpg`;
  const { error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(filePath, jpegBlob, {
      contentType: 'image/jpeg',
      cacheControl: '3600',
      upsert: false,
    });
  if (error) throw error;
  return filePath;
}

export async function removeBuktiPhotos(fotoPaths) {
  if (!supabase) return;
  const list = Array.isArray(fotoPaths)
    ? normalizePhotoPaths(fotoPaths)
    : typeof fotoPaths === 'string' && fotoPaths.trim()
    ? [fotoPaths.trim()]
    : [];
  if (list.length === 0) return;
  try {
    await supabase.storage.from(STORAGE_BUCKET).remove(list);
  } catch {
    // Best-effort cleanup; ignore storage deletion errors
  }
}

export async function removeBuktiPhoto(fotoPath) {
  return removeBuktiPhotos(fotoPath ? [fotoPath] : []);
}

export async function createSignedPhotoUrl(fotoPath, expiresIn = 3600) {
  if (!supabase || !fotoPath) return null;
  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrl(fotoPath, expiresIn);
  if (error) throw error;
  return data?.signedUrl || null;
}

export async function createSignedPhotoUrls(fotoPaths = [], expiresIn = 3600) {
  const paths = normalizePhotoPaths(fotoPaths);
  if (!supabase || paths.length === 0) return {};

  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrls(paths, expiresIn);

  if (error) throw error;

  const urlMap = {};
  for (let i = 0; i < (data || []).length; i += 1) {
    const entry = data[i];
    const key = entry?.path || paths[i];
    if (key && entry?.signedUrl) {
      urlMap[key] = entry.signedUrl;
    }
  }
  return urlMap;
}

export async function insertSrrAndItems({
  userId,
  srrData,
  items = [],
  fotoPath = null,
  fotoPaths = null,
}) {
  if (!supabase) throw new Error('Konfigurasi Supabase belum tersedia.');

  const combinedPaths = Array.isArray(fotoPaths)
    ? fotoPath
      ? [fotoPath, ...fotoPaths]
      : fotoPaths
    : fotoPath
    ? [fotoPath]
    : [];
  const photoCols = buildPhotoPayload(combinedPaths);

  const { data: insertedSrr, error: srrError } = await supabase
    .from('bs_srr')
    .insert({
      user_id: userId,
      nomor_srr: srrData.nomor_srr,
      toko: srrData.toko,
      tanggal: srrData.tanggal,
      tanggal_cek: srrData.tanggal_cek || getTodayDateString(),
      nilai: srrData.nilai,
      catatan: srrData.catatan,
      status: srrData.status,
      foto_path: photoCols.foto_path,
      foto_paths: photoCols.foto_paths,
    })
    .select(
      'id, user_id, nomor_srr, toko, tanggal, tanggal_cek, nilai, catatan, status, foto_path, foto_paths, created_at, updated_at'
    )
    .single();

  if (srrError) {
    throw srrError;
  }

  let insertedItems = [];
  if (items.length > 0) {
    const payload = items.map((item) => ({
      user_id: userId,
      srr_id: insertedSrr.id,
      nama: item.nama,
      kode: item.kode,
      pkg: item.pkg,
      frc: item.frc,
      kondisi: item.kondisi,
    }));

    const { data: itemsData, error: itemsError } = await supabase
      .from('bs_items')
      .insert(payload)
      .select('id, user_id, srr_id, nama, kode, pkg, frc, kondisi, created_at');

    if (itemsError) {
      throw itemsError;
    }
    insertedItems = itemsData || [];
  }

  return {
    ...insertedSrr,
    nilai: Number(insertedSrr.nilai) || 0,
    foto_paths: Array.isArray(insertedSrr.foto_paths) ? insertedSrr.foto_paths : [],
    bs_items: insertedItems,
  };
}

export async function updateSrrRecord(srrId, userId, patch) {
  if (!supabase) throw new Error('Konfigurasi Supabase belum tersedia.');
  const { data, error } = await supabase
    .from('bs_srr')
    .update({
      ...patch,
      updated_at: new Date().toISOString(),
    })
    .eq('id', srrId)
    .eq('user_id', userId)
    .select(
      'id, user_id, nomor_srr, toko, tanggal, tanggal_cek, nilai, catatan, status, foto_path, foto_paths, created_at, updated_at'
    )
    .single();

  if (error) throw error;
  return {
    ...data,
    nilai: Number(data.nilai) || 0,
    foto_paths: Array.isArray(data.foto_paths) ? data.foto_paths : [],
  };
}

export async function deleteSrrRecord(srrId, userId, fotoPathsOrSrr) {
  if (!supabase) throw new Error('Konfigurasi Supabase belum tersedia.');
  const { error } = await supabase
    .from('bs_srr')
    .delete()
    .eq('id', srrId)
    .eq('user_id', userId);
  if (error) throw error;

  let pathsToRemove = [];
  if (Array.isArray(fotoPathsOrSrr)) {
    pathsToRemove = normalizePhotoPaths(fotoPathsOrSrr);
  } else if (typeof fotoPathsOrSrr === 'string') {
    pathsToRemove = normalizePhotoPaths([fotoPathsOrSrr]);
  } else if (fotoPathsOrSrr && typeof fotoPathsOrSrr === 'object') {
    pathsToRemove = getPhotoPathsFromSrr(fotoPathsOrSrr);
  }

  if (pathsToRemove.length > 0) {
    await removeBuktiPhotos(pathsToRemove);
  }
}

export async function insertBsItem(userId, srrId, item) {
  if (!supabase) throw new Error('Konfigurasi Supabase belum tersedia.');
  const { data, error } = await supabase
    .from('bs_items')
    .insert({
      user_id: userId,
      srr_id: srrId,
      nama: item.nama,
      kode: item.kode || null,
      pkg: Math.max(0, parseInt(item.pkg, 10) || 0),
      frc: Math.max(0, parseInt(item.frc, 10) || 0),
      kondisi: item.kondisi,
    })
    .select('id, user_id, srr_id, nama, kode, pkg, frc, kondisi, created_at')
    .single();

  if (error) throw error;
  return data;
}

export async function deleteBsItem(userId, itemId) {
  if (!supabase) throw new Error('Konfigurasi Supabase belum tersedia.');
  const { error } = await supabase
    .from('bs_items')
    .delete()
    .eq('id', itemId)
    .eq('user_id', userId);
  if (error) throw error;
}
