# Cek BS

Aplikasi web mobile-first (PWA) untuk pencatatan dan pemeriksaan Bad Stock (BS) berbasis SRR. Dibangun dengan Vite, React 18, dan Supabase.

## Fitur Utama

- **Autentikasi Supabase**: masuk dan daftar baru menggunakan email + kata sandi (daftar langsung masuk) serta keluar.
- **Tab Tambah (Foto Dulu)**: ambil foto bukti dari kamera belakang (`capture="environment"`) atau galeri, otomatis dikompres dan diperkecil maksimal 1600px JPEG di browser. Unggah foto terlebih dahulu ke bucket privat `bs-bukti/<user_id>/<uuid>.jpg`, cek nomor SRR dobel, dan sediakan opsi **Coba Lagi** atau **Simpan Tanpa Foto** bila unggah gagal tanpa menghilangkan isi formulir.
- **Tab SRR**: ringkasan jumlah SRR, total nilai, dan jumlah bermasalah; pencarian sticky (nomor SRR, toko, nama item, kode); filter chip status; daftar ringkas yang dikelompokkan dan dapat dilipat per tanggal; serta tampilan detail untuk perbesar foto (signed URL), ubah status, edit SRR, tambah/hapus item BS, dan hapus SRR dengan konfirmasi.
- **Tab Laporan**: filter rentang tanggal (default awal bulan ini sampai hari ini), pratinjau ringkasan & tabel, **Unduh PDF** (dibuat langsung di browser tanpa pustaka eksternal), dan **Unduh CSV** (UTF-8 BOM dengan pemisah titik koma `;` untuk Excel Indonesia).
- **PWA**: manifest, ikon 192/512 (`any` + `maskable`) yang dihasilkan otomatis saat `prebuild`, service worker cache app shell saja (tidak meng-cache Supabase/API), serta banner pasang aplikasi.

## Pengaturan Environment

1. Salin berkas contoh environment:
   ```bash
   cp .env.example .env
   ```
2. Isi nilai proyek Supabase Anda pada berkas `.env` (jangan commit `.env` ke repositori):
   ```env
   VITE_SUPABASE_URL=https://your-project-ref.supabase.co
   VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
   ```

Backend Supabase yang digunakan:
- Tabel `bs_srr` (`id, user_id, nomor_srr, toko, tanggal, nilai, catatan, status, foto_path, created_at, updated_at`, unique `(user_id, nomor_srr)`, RLS own rows).
- Tabel `bs_items` (`id, user_id, srr_id, nama, kode, pkg, frc, kondisi, created_at`, FK cascade ke `bs_srr`, RLS own rows).
- Storage bucket privat `bs-bukti` dengan folder per `user_id`.

## Perintah

```bash
# Pasang dependensi
npm install

# Jalankan server pengembangan
npm run dev

# Jalankan pengujian logika murni
npm test

# Bangun produksi (otomatis generate ikon PWA + precache sw.js)
npm run build

# Pratinjau hasil build
npm run preview
```

Fitur foto SRR auto kebaca memakai env server GEMINI_API_KEY (Gemini Flash-Lite). Tanpa env itu tombol baca otomatis menampilkan pesan belum aktif dan form manual tetap jalan.
