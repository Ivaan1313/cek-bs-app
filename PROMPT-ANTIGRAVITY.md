Bangun aplikasi web "Cek BS" (cek Bad Stock) lengkap di folder ini. Vite + React 18, @supabase/supabase-js. Bahasa Indonesia. Mobile-first Android, tombol besar min 48px, UX ringkas jangan scroll kepanjangan, tema terang industrial biru kerja (theme #1d4ed8, background #f4f5f7), daftar ringkas baris pendek bisa dilipat, pencarian/filter sticky.

Backend Supabase sudah ada (env VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY di .env, JANGAN tampilkan/commit isinya):
- Tabel bs_srr: id, user_id, nomor_srr, toko, tanggal, nilai numeric, catatan, status ('sudah_dicek'|'bermasalah'), foto_path, created_at, updated_at. Unique(user_id, nomor_srr). RLS own rows.
- Tabel bs_items: id, user_id, srr_id FK cascade, nama, kode, pkg int, frc int, kondisi, created_at. RLS own rows.
- Storage bucket privat 'bs-bukti', path wajib folder user_id, tampil via signed URL.

Fitur wajib:
1. Login/daftar email+password Supabase Auth (daftar langsung masuk), keluar.
2. Tab bawah: SRR, Tambah, Laporan.
3. Tambah SRR foto dulu: tombol besar Foto Bukti (input file accept image capture environment + galeri), kompres resize maks 1600px JPEG di browser, pratinjau, ganti/hapus. Lalu nomor SRR, toko, tanggal default hari ini, nilai Rp, catatan opsional, status pilihan Sudah Dicek/Bermasalah. Daftar item BS dinamis: nama, kode opsional, jumlah PKG, FRC, kondisi (pilihan rusak/kedaluwarsa/bocor/penyok/lainnya + bebas). Tambah/hapus baris item. Simpan: upload foto dulu ke bs-bukti/<user_id>/<uuid>.jpg, insert bs_srr lalu bs_items. Nomor SRR dobel: pesan jelas "Nomor SRR ini sudah ada" jangan simpan dobel. Gagal upload: pilihan Coba Lagi / Simpan Tanpa Foto, data form tidak hilang.
4. Tab SRR: ringkasan jumlah SRR, total nilai, jumlah bermasalah. Pencarian sticky (nomor SRR/toko/nama item/kode), filter chip Semua/Sudah Dicek/Bermasalah. Daftar ringkas per SRR (nomor, toko, tanggal, nilai, status pill, jumlah item), ketuk membuka detail: foto thumbnail ketuk besar, catatan, daftar item, ubah status, edit nilai/catatan/toko/tanggal, tambah/hapus item, hapus SRR dengan konfirmasi. Kelompokkan/lipat per tanggal bila daftar panjang.
5. Tab Laporan: rentang tanggal default awal bulan ini-hari ini, pratinjau ringkasan, Unduh PDF dan Unduh CSV (BOM titik koma Excel Indonesia). PDF dibuat di browser tanpa library berat (generator PDF murni sederhana atau window.print fallback yang rapi — pilih yang benar-benar menghasilkan file .pdf terunduh), isi judul, rentang, ringkasan, tabel per SRR (nomor, toko, tanggal, nilai, status, item+kondisi), total nilai.
6. PWA: manifest.webmanifest nama Cek BS, ikon 192/512 any+maskable digenerate script prebuild Node stdlib (scripts/generate-pwa-icons.mjs, motif kotak/centang biru), sw.js cache app shell saja (jangan cache Supabase/API), banner Install Aplikasi beforeinstallprompt + petunjuk manual, sembunyi bila standalone.
7. package.json scripts dev/build/preview/test, prebuild generate icons. .gitignore node_modules dist .env. README singkat cara pakai + setup env. .env.example tanpa nilai asli.
8. Test node sederhana scripts/test-bs.mjs untuk logika murni (format rupiah, filter/pencarian, total laporan, validasi dobel) yang diekstrak ke src/lib, dan npm test menjalankannya.

Jangan pakai data perusahaan. Jangan tambah dependensi selain react, react-dom, @supabase/supabase-js, vite, @vitejs/plugin-react. Selesai: jalankan npm install dan npm run build dan npm test, perbaiki sampai lolos.
