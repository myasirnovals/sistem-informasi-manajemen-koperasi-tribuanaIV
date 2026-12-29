# Panduan Blackbox Testing Deployment Vercel & Pelaksanaan Pra-UAT (`US-23` / `#29`)

**Sistem Informasi Manajemen Toko Koperasi Tribuana IV (Pusdiklatpassus)**  
- **Acuan Tiket GitHub**: Issue `#29` (`[US-23]`)  
- **Acuan WBS Fase 5**: `5.1.4` Uji Kompatibilitas Browser Klien, `5.2.1` Blackbox Testing Fungsional, `5.2.2` Persiapan & Pelaksanaan Pra-UAT  
- **Penanggung Jawab**: Muhamad Yasir Noval (`myasirnovals` — PM/QA Lead) & Ammar Bagas Fathurrahman Wantoro (`fl111x` — Product Owner / Deployment Lead)

---

## 1. Prasyarat Sebelum Eksekusi Live

Pastikan prasyarat berikut telah terpenuhi sebelum menjalankan pengujian pada URL produksi:

| No | Prasyarat | Referensi | Status |
| :---: | :--- | :--- | :--- |
| 1 | Cloud Database produksi (`db_koperasi`, collation `utf8mb4_unicode_ci`) aktif & skema + seed role/user sudah dimigrasi | `#25` (`US-19` — `AAKarin`) | `[ ]` Menunggu kredensial TiDB Cloud |
| 2 | Aplikasi ter-deploy di Vercel (`vercel.json` + `api/index.js` + `frontend/dist`) & Environment Variables produksi terisi lengkap | `#26` (`US-20` — `fl111x`) | `[ ]` Menunggu deploy live |
| 3 | Fitur inti Sprint 1–3 (`US-01` s.d. `US-22`, termasuk Loket Voucher `#24` & Stock Opname `#27`) sudah tergabung di `main` | PR `#34`, `#35`, `#36`, `#40` | `[x]` Sudah di `main` |

### Catatan URL Produksi (Diisi Saat `#26` Aktif)
- **URL Aplikasi Vercel**: `https://_________________________________________.vercel.app`
- **Tanggal Uji**: `____ / ____ / 2026`
- **Versi Commit (`main`)**: `_______________`

---

## 2. Verifikasi Otomatis Pasca-Deploy (Smoke Test & Playwright)

Begitu URL produksi Vercel aktif, jalankan dua perintah berikut dari root repository:

### A. Smoke Test Cepat Tanpa Dependensi Tambahan (Node.js >= 20)
```bash
# 1. Uji healthcheck DB, SPA rewrite anti-404, CORS strict, security headers, & proteksi 401
npm run test:vercel-smoke -- https://<url-vercel>

# 2. Uji lengkap termasuk login JWT HTTPS cookie, akses API terproteksi, & logout
npm run test:vercel-smoke -- https://<url-vercel> admin_sistem <password_admin>
```

### B. Menjalankan Suite Playwright E2E Langsung ke URL Vercel
```powershell
$env:PLAYWRIGHT_BASE_URL = "https://<url-vercel>"
npx playwright test e2e/00-smoke-login.spec.js
```

---

## 3. Bagian A — Checklist Teknis Deployment Vercel (HTTPS, CORS, Cookie, SPA)

| Kode | Skenario Uji | Langkah Uji | Hasil Diharapkan | Status (Pass/Fail) | Catatan |
| :---: | :--- | :--- | :--- | :---: | :--- |
| **VRC-01** | Healthcheck API & Cloud DB | Buka `GET https://<url>/api/health` | HTTP `200`, JSON `{ status: "ok", database: "connected", environment: "production" }` | `[ ]` | |
| **VRC-02** | Security Headers & Hide Fingerprint | Periksa response header `/api/health` di DevTools Network | Terdapat `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Content-Security-Policy`; tidak ada `X-Powered-By` | `[ ]` | |
| **VRC-03** | SPA Rewrite Anti-404 | Buka `/login`, `/kasir-swalayan`, `/loket-voucher`, `/stock-opname`, lalu tekan `F5` (hard refresh) | Semua halaman memuat aplikasi Vue 3 dengan normal, bukan `404 NOT_FOUND` | `[ ]` | |
| **VRC-04** | Cookie Autentikasi HTTPS | Login via form `/login` di HTTPS, cek DevTools → Application → Cookies | Cookie `token` tersimpan dengan flag `HttpOnly`, `Secure`, `SameSite=Lax` tanpa diblokir browser | `[ ]` | |
| **VRC-05** | Logout Membersihkan Cookie | Klik tombol **Keluar** pada sidebar, lalu refresh `/kelola-barang` | Cookie `token` terhapus bersih dan diarahkan kembali ke `/login` | `[ ]` | |
| **VRC-06** | Strict CORS Whitelist | Kirim preflight `OPTIONS` dengan `Origin: https://evil.example` | Header `Access-Control-Allow-Origin` **tidak** diberikan untuk origin ilegal | `[ ]` | |
| **VRC-07** | Proteksi Endpoint Cron Voucher | Akses `GET /api/voucher/cron` tanpa header `Authorization: Bearer <CRON_SECRET>` | Ditolak dengan HTTP `401 Unauthorized` | `[ ]` | |

---

## 4. Bagian B — Skenario Blackbox Testing Fungsional (`WBS 5.2.1`)

### 4.1 Autentikasi & Pembatasan Peran (RBAC)
| Kode | Role Uji | Skenario & Langkah | Hasil Diharapkan | Status |
| :---: | :--- | :--- | :--- | :---: |
| **BB-01** | Guest | Login dengan password salah / username tidak terdaftar | Tetap di `/login`, muncul pesan error ramah pengguna (tanpa stack trace / error teknis) | `[ ]` |
| **BB-02** | Kasir Swalayan | Login valid → cek menu sidebar → ketik manual `/kelola-pengguna` & `/kelola-barang` di address bar | Otomatis masuk ke `/kasir-swalayan`; hanya melihat menu Swalayan, Loket Voucher, & Rekonsiliasi Kas; akses manual dialihkan balik + notifikasi akses ditolak | `[ ]` |
| **BB-03** | Kasir Grosir | Login valid → cek menu sidebar → akses `/kasir-swalayan` & `/loket-voucher` | Masuk ke `/kasir-grosir`; ditolak ke modul selain Kasir Grosir & Rekonsiliasi Kas | `[ ]` |
| **BB-04** | Admin Gudang | Login valid → cek akses `/kelola-barang`, `/pembelian`, `/mutasi-stok`, `/stock-opname`, lalu coba `/laporan-akuntansi` | Modul gudang/barang/opname dapat diakses; `/laporan-akuntansi` & `/kelola-pengguna` diblokir | `[ ]` |

### 4.2 Master Data (Barang, Anggota, Supplier, Pengguna)
| Kode | Modul | Skenario & Langkah | Hasil Diharapkan | Status |
| :---: | :--- | :--- | :--- | :---: |
| **BB-05** | Kelola Barang | Tambah barang baru dengan harga/stok negatif, lalu perbaiki ke nilai valid → edit → hapus barang | Nilai negatif ditolak di form & backend; data valid tersimpan; tabel `overflow-x-auto` dan tombol aksi tidak terpotong di layar `1024px`; hapus melakukan *soft delete* (`is_active = 0`) | `[ ]` |
| **BB-06** | Kelola Anggota | Tambah/edit anggota (uji saldo negatif ditolak), cetak laporan detail individu, ekspor Excel | Klik **Cetak Laporan Detail** tampil tanpa `ReferenceError`, kop cetak bertuliskan `LEMBAR DATA ANGGOTA - KOPERASI TRIBUANA IV`, ekspor `.xlsx` terunduh rapi | `[ ]` |
| **BB-07** | Kelola Supplier | Tambah supplier dengan nomor telepon tidak valid (<10 / >13 digit atau tag XSS) lalu nomor valid `08...` | Input tidak valid ditolak dengan pesan jelas; supplier valid tersimpan & muncul pada pilihan PO | `[ ]` |

### 4.3 Alur Gudang, Pengadaan PO, Mutasi Stok & Stock Opname
| Kode | Modul | Skenario & Langkah | Hasil Diharapkan | Status |
| :---: | :--- | :--- | :--- | :---: |
| **BB-08** | Pembelian PO & Hutang | Buat PO Tempo (uji jatuh tempo masa lampau ditolak) → ubah status ke `Dipesan` → `Diterima` → coba batalkan ulang | Jatuh tempo lampau ditolak; status `Diterima` menambah `stok_gudang` & membuat catatan `hutang_supplier`; state machine PO pasca-`Diterima` terkunci dari pembatalan ilegal; cicilan hutang mengurangi `sisa_hutang` akurat | `[ ]` |
| **BB-09** | Mutasi Stok | Mutasi barang dari `stok_gudang` ke `Swalayan` atau `Grosir` (uji qty melebihi stok gudang) | Qty melebihi stok ditolak; mutasi valid mengurangi `stok_gudang`, menambah stok toko, dan menerbitkan pratinjau/cetak **Bukti Mutasi (`MUT-...`)** | `[ ]` |
| **BB-10** | Stock Opname & Barang Rusak (`/stock-opname`) | Cek indikator peringatan dini stok minimum; catat selisih stock opname & barang rusak/kedaluwarsa | Stok sistem tersesuaikan secara atomik, riwayat opname/kerusakan tercatat dengan alasan & petugas | `[ ]` |

### 4.4 Alur Kasir (Swalayan, Grosir), Loket Voucher & Void PIN
| Kode | Modul | Skenario & Langkah | Hasil Diharapkan | Status |
| :---: | :--- | :--- | :--- | :---: |
| **BB-11** | Loket Voucher (`/loket-voucher`) | Cari NRP anggota aktif → lihat matriks 12 bulan → klaim akumulasi voucher bulanan → coba klaim bulan yang sama lagi | Klaim valid menambah `saldo_voucher` & menandai bulan sudah diklaim; klaim ganda pada bulan & tahun sama ditolak | `[ ]` |
| **BB-12** | Kasir Swalayan + Dual-Payment Voucher | Scan/pilih barang → pilih anggota ber-NRP → pakai Voucher kelipatan Rp 100.000 + sisa Tunai/QRIS → checkout → cetak struk | Stok Swalayan & saldo voucher terpotong atomik; validasi minimal belanja Rp 100.000 & kelipatan Rp 100.000 ditegakkan; struk memuat nama kasir & rincian bayar ganda | `[ ]` |
| **BB-13** | Kasir Grosir | Pilih barang grosir (qty >= `min_beli`) → checkout Tunai/Transfer untuk Anggota & Non-Anggota | Menggunakan `harga_grosir` & memotong `stok_grosir`; opsi pembayaran voucher dibatasi khusus Swalayan (`#24`/`#37`); tidak ada error console `@blur` | `[ ]` |
| **BB-14** | Void Item & Void Transaksi (PIN Supervisor) | Ajukan void item di keranjang / void nota di Laporan dengan PIN salah, lalu PIN Supervisor valid + alasan | PIN salah ditolak tanpa mengubah stok; PIN valid mengembalikan stok + saldo voucher, mencatat `void_log`, dan menandai `status = 'Dibatalkan'` secara non-destruktif (omzet historis tetap terjaga dan tidak dihitung di dashboard/laporan) | `[ ]` |

### 4.5 Rekonsiliasi Kas, Laporan Periodik, Ekspor & Kalkulator SHU
| Kode | Modul | Skenario & Langkah | Hasil Diharapkan | Status |
| :---: | :--- | :--- | :--- | :---: |
| **BB-15** | Rekonsiliasi Kas (`/rekonsiliasi-kas`) | Kasir input uang fisik akhir shift → Supervisor/Admin Sistem melakukan verifikasi | Selisih kas (`Sesuai`/`Lebih`/`Kurang`) terhitung akurat; status berubah `Menunggu Verifikasi` → `Terverifikasi` | `[ ]` |
| **BB-16** | Laporan Harian, Bulanan & Tahunan | Buka masing-masing tab di `/laporan-akuntansi` → klik **Export Excel** & **Cetak/PDF** | Grafik tren & margin laba tampil sesuai data transaksi selesai; file `.xlsx` & pratinjau cetak PDF resmi berfungsi di semua tab (tanpa `alert()` dummy) | `[ ]` |
| **BB-17** | Kalkulator SHU & Riwayat Belanja NRP | Input Total Pool SHU + 3 porsi persentase (total harus 100%) → lihat rincian per anggota & klik detail belanja NRP | Validasi total 100% ditegakkan; nominal SHU proporsional (Simpanan + Belanja + Bagi Rata) terhitung akurat & riwayat nota NRP tampil | `[ ]` |
| **BB-18** | Responsivitas Mobile/Tablet | Uji tampilan di viewport `375x812` (Mobile) dan `768x1024` (Tablet) | Sidebar berubah menjadi drawer tombol hamburger, tidak ada horizontal overflow yang merusak layout, dan semua tombol aksi tetap dapat diklik | `[ ]` |

---

## 5. Bagian C — Uji Kompatibilitas Browser Klien & Cetak Struk (`WBS 5.1.4`)

### Catatan Teknis Kritis: Windows 7 / Chrome Lawas vs Stack Frontend Saat Ini
Berdasarkan audit [frontend/package.json](../frontend/package.json) pada cabang `main`:
- Frontend dibangun dengan **Tailwind CSS v4 (`^4.3.3`)**, **Vite 8 (`^8.1.1`)**, dan **Vue 3 (`^3.5.39`)**.
- **Tailwind CSS v4** secara resmi menargetkan browser modern (**Chrome ≥ 111**, **Edge ≥ 111**, **Firefox ≥ 128**, **Safari ≥ 16.4**) karena memanfaatkan fitur CSS modern (`@layer`, `oklch()`, `:has()`, `color-mix()`).
- Dukungan resmi Google Chrome/Edge pada **Windows 7 berhenti pada versi 109** (rilis Januari 2023), sehingga tampilan CSS Tailwind v4 pada Chrome 109 di Windows 7 berisiko tidak ter-render semestinya (warna/spacing/layout hilang).
- Di sisi lain, hasil wawancara pengurus (`Catatan_Rapat_Sistem_Koperasi_2.pdf`) mencatat bahwa PC kasir Koperasi Tribuana IV saat ini telah memakai **Windows 11**.

> **Keputusan yang Perlu Dikonfirmasi PM & Koperasi saat Pra-UAT:**
> - `[ ]` **Opsi A (Direkomendasikan — selaras SRS v3 & hasil rapat):** Menetapkan target kompatibilitas klien resmi pada **Windows 11 + Chrome/Edge/Firefox versi terbaru**.
> - `[ ]` **Opsi B:** Jika ternyata masih ada PC kasir wajib Windows 7 + Chrome 109, jadwalkan tiket khusus pasca-Sprint 3 untuk penyesuaian CSS/build target legacy.

### Matriks Pengujian Klien & Perangkat Cetak
| Kode | Lingkungan / Perangkat Uji | Aspek yang Diperiksa | Status | Temuan / Catatan |
| :---: | :--- | :--- | :---: | :--- |
| **CMP-01** | Windows 11 — Google Chrome Terbaru (`1366x768` / `1920x1080`) | Seluruh layout, login cookie HTTPS, barcode HID auto-focus, grafik Chart.js | `[ ]` | |
| **CMP-02** | Windows 11 — Microsoft Edge / Mozilla Firefox Terbaru | Render tabel, modal, ekspor Excel `.xlsx`, dialog cetak browser | `[ ]` | |
| **CMP-03** | Klien Windows 7 (Firefox ESR 115 / Chrome 109) — *jika tersedia* | Cek apakah layout/warna Tailwind v4 & JS ESM berjalan atau muncul kendala render | `[ ]` | *Catat versi browser persis* |
| **CMP-04** | Cetak Struk Thermal (`58mm` / `80mm`) | Margin kertas, pemotongan teks nama barang, nominal Rupiah, nama kasir, tanpa elemen sidebar ikut tercetak | `[ ]` | |
| **CMP-05** | Cetak Dokumen A4 (Bukti Mutasi, Laporan Resmi, Detail Anggota) | Kop resmi `KOPERASI TRIBUANA IV`, tabel tidak terpotong di batas halaman | `[ ]` | |

---

## 6. Bagian D — Daftar Temuan Bug Pra-UAT

| ID Bug | Kode Uji | Modul / URL | Tingkat Keparahan | Deskripsi Temuan & Langkah Reproduksi | Status |
| :---: | :---: | :--- | :---: | :--- | :---: |
| `UAT-01` | | | `Critical / High / Medium / Low` | *(Diisi saat pelaksanaan uji live)* | |
| `UAT-02` | | | | | |
| `UAT-03` | | | | | |

---

## 7. Bagian E — Berita Acara Pelaksanaan Pra-UAT (`WBS 5.2.2`)

- **Hari / Tanggal**: `___________________________________________`
- **Lokasi**: Koperasi Tribuana IV — Pusdiklatpassus Kopassus, Batujajar
- **URL Sistem Diuji**: `https://_________________________________.vercel.app`
- **Keputusan Hasil Pra-UAT**:
  - `[ ]` **Diterima Tanpa Catatan** (Siap lanjut ke UAT Resmi / Go-Live)
  - `[ ]` **Diterima Dengan Catatan Minor** (Daftar perbaikan terlampir pada Bagian D)
  - `[ ]` **Ditunda / Perlu Perbaikan Kritis** (Perbaiki bug Critical/High terlebih dahulu)

| Peran | Nama | Tanda Tangan & Tanggal |
| :--- | :--- | :--- |
| **Perwakilan Pengurus / Staf Koperasi Tribuana IV** | ___________________________ | _____________________ |
| **Project Manager & QA Lead** | Muhamad Yasir Noval | _____________________ |
| **Product Owner & Deployment Lead** | Ammar Bagas Fathurrahman Wantoro | _____________________ |
