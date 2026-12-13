# LAPORAN PENGUJIAN KUALITAS PERANGKAT LUNAK (QA TEST REPORT)
## Sistem Informasi Manajemen Koperasi Tribuana IV

| Atribut Dokumen | Keterangan |
|---|---|
| **ID Dokumen** | `QA-TR-KOP-TRIBUANA-IV-2026-01` |
| **Versi / Tanggal** | `v1.0` — 13 Desember 2026 |
| **Standar Acuan** | **ISO/IEC/IEEE 29119-3** (*Test Documentation*), **ISO/IEC 25010** (*Software Product Quality*), & Terminologi **ISTQB** |
| **Ruang Lingkup Rilis** | Sprint 1 (Fondasi POS, Master Data, Gudang, Voucher) & Sprint 2 (Keamanan Void PIN, Mutasi Stok, Laporan Margin, Rekonsiliasi Kas, SHU & Riwayat Belanja NRP, RBAC) |
| **Lead QA & Tester** | Muhamad Yusron Noval (`AAKarin`) — *Lead Programmer, Backend & Quality Assurance* |
| **Project Manager (PM)** | M. Yasir Noval (`myasirnovals`) |
| **Baseline Commit Diuji** | `0c76c8a` (cabang `main`, mencakup integrasi PR Sprint 2 `#17`–`#21`) |
| **Status Kelayakan Rilis** | **BELUM SIAP PRODUKSI (*Conditional Hold*)** — Backend lulus 100% (Unit & Integration), namun terdapat **2 Defect Critical** dan **3 Defect High** pada E2E & UI/UX Responsif yang wajib diperbaiki sebelum rilis/presentasi akhir. |

---

## 1. Rencana Pengujian & Lingkungan Uji (*Test Plan — ISO/IEC/IEEE 29119-3*)

### 1.1 Tujuan Pengujian
1. Memverifikasi kesesuaian fungsional seluruh modul Sprint 1 dan Sprint 2 terhadap dokumen SRS, BDD Acceptance Criteria, dan skenario **Positif**, **Negatif**, serta **Boundary Value Analysis (BVA)**.
2. Memastikan integritas data finansial dan transaksi atomik (*ACID Transaction Rollback*), keamanan otorisasi (JWT, RBAC 7 peran, hashing bcrypt password & PIN Supervisor), serta pencegahan manipulasi kasir.
3. Menguji keterhubungan langsung (*end-to-end*) antara antarmuka Vue 3, API Express, dan basis data MariaDB/MySQL pada browser Chrome nyata.
4. Mengaudit kelayakan **UI/UX Responsif** di 4 kategori ukuran layar (*Desktop, Laptop, Tablet, Mobile*) guna memverifikasi kesesuaian tampilan lintas perangkat.

### 1.2 Strategi & Teknik Pengujian (*ISTQB Test Levels & Techniques*)
- **Level 1 — Unit Testing (*White-Box / Component Testing*)**: Menggunakan *native runner* `node --test` dengan *stubbing* koneksi DB untuk menguji logika controller, middleware RBAC, helper keamanan PIN, dan migrasi idempoten secara terisolasi.
- **Level 2 — Integration Testing (*API ↔ Live Database*)**: Eksekusi HTTP request nyata terhadap server Express (`http://localhost:3000`) yang terhubung langsung ke basis data MariaDB lokal (`db_koperasi`), disertai verifikasi persistensi baris di tabel & pembersihan (*auto-cleanup*) data uji.
- **Level 3 — System / End-to-End (E2E) Testing**: Simulasi alur pengguna nyata melalui Google Chrome DevTools pada aplikasi Frontend (`http://localhost:5173`) dengan observasi *Console Errors* dan *Network Requests*.
- **Level 4 — UI/UX Responsive Audit (*Compatibility & Usability*)**: Pengukuran metrik DOM terukur (`innerWidth`, `scrollWidth`, lebar `aside`/`main`, *table clipping*, *grid column width*, dan kontrol yang terpotong) pada 6 rute utama di 4 resolusi layar (`1440×900`, `1024×768`, `768×1024`, `375×812`).
- **Teknik Desain Kasus Uji**: *Equivalence Partitioning (EP)* (Positif & Negatif), *Boundary Value Analysis (BVA)* (stok = 0, qty = 0/-1/melebihi stok, voucher = Rp 99.999 vs Rp 100.000, tanggal distribusi voucher 1–28, total porsi SHU = 100%, tahun kabisat), dan *Role-Based Security Testing*.

### 1.3 Spesifikasi Lingkungan Pengujian (*Test Environment*)

| Komponen | Spesifikasi |
|---|---|
| **Sistem Operasi** | Windows 11 |
| **Runtime & Bahasa** | Node.js `v24.23.0` |
| **Backend Stack** | Express `5.2.1`, `mysql2 3.23.1`, `bcrypt 6.0.0`, `jsonwebtoken 9.0.3`, `cookie-parser 1.4.7` |
| **Frontend Stack** | Vue `3.5.39`, Vite `8.1.1`, Vue Router `4.6.4`, Pinia `4.0.2`, Tailwind CSS `4.3.3`, Chart.js `4.5.1`, Axios `1.18.1` |
| **Database Server** | XAMPP MariaDB `10.11.16` (`127.0.0.1:3306`, skema `db_koperasi`, 14 tabel tersinkronisasi melalui 5 skrip migrasi) |
| **Browser Pengujian** | Google Chrome (via Chrome DevTools Remote Debugging `127.0.0.1:9222`) |

### 1.4 Kriteria Kelulusan (*Exit Criteria*)
- Unit Test dan Integration Test lulus 100% tanpa kegagalan regresi.
- Tidak ada *Critical* atau *High Defect* terbuka pada alur transaksi inti (*POS Checkout, Master Data, Laporan, Cetak*) maupun tata letak responsif perangkat target.

---

## 2. Ringkasan Eksekutif & Statistik Pengujian (*Test Completion Summary*)

| Level Pengujian | Lingkup / Artefak | Total Kasus / Matriks | Lulus (*Pass*) | Peringatan (*Warn*) | Gagal (*Fail / Critical*) | Tingkat Lulus (*Pass Rate*) |
|---|---|---:|---:|---:|---:|---:|
| **Unit Test — Backend** | 9 file di `backend/test/*.test.js` | 44 | 44 | 0 | 0 | **100,0%** |
| **Unit Test — Frontend RBAC** | `frontend/test/rbac.test.js` | 4 | 4 | 0 | 0 | **100,0%** |
| **Integration Test (Live API + DB)** | `backend/test/integration/api_live.test.js` (9 blok / 11 skenario `IT-01`–`IT-11`) | 9 blok (11 skenario) | 9 (11) | 0 | 0 | **100,0%** |
| **E2E Test (Chrome Browser)** | 6 skenario lintas modul (`E2E-01`–`E2E-06`) | 6 | 4 | 0 | 2 | **66,7%** |
| **UI/UX Responsive Audit** | 6 halaman utama × 4 ukuran layar | 24 | 9 | 4 | 11 *(5 Fail + 6 Critical)* | **37,5%** *(54,2% incl. Warn)* |

### Distribusi Temuan Cacat (*Defect Summary*)

| Tingkat Keparahan (*Severity*) | Jumlah | ID Defect | Area Terdampak |
|---|---:|---|---|
| **Critical (P0)** | 2 | `DEF-01`, `DEF-02` | Layout Mobile `AdminLayout.vue` (6/6 rute tidak dapat dipakai), Filter barang `Kasir Swalayan` (0 item muncul) |
| **High (P1)** | 3 | `DEF-03`, `DEF-04`, `DEF-05` | Crash cetak anggota (`KelolaAnggota.vue`), Tabel `KelolaBarang.vue` terpotong mulai `1024px`, Grid statis tablet `768px` |
| **Medium (P2)** | 2 | `DEF-06`, `DEF-07` | UI Sprint 2 (`#9` Modal Void PIN & `#12` Filter Bulan/Tahun + Margin), HTTP `500` pada error validasi bisnis transaksi |
| **Low (P3)** | 1 | `DEF-08` | Peringatan aksesibilitas DOM form login (`label`, `id/name`, `autocomplete`) |
| **Total Defect Terbuka** | **8** | `DEF-01` – `DEF-08` | **6 Frontend/UI (`Aji/KgzzzX`)**, **2 Backend (`Yusron/AAKarin` & `Ammar/fl111x`)** |

---

## 3. Evaluasi Mutu Berdasarkan Standar ISO/IEC 25010

| Karakteristik ISO/IEC 25010 | Sub-Karakteristik | Status | Hasil Observasi Terukur |
|---|---|---|---|
| **Functional Suitability** | *Completeness, Correctness, Appropriateness* | **Lulus Sebagian** | Seluruh endpoint bisnis Backend (44 unit + 11 integrasi) bekerja akurat sesuai SRS & BDD. Namun di lapisan integrasi E2E ditemukan defect fungsional `DEF-02` (filter Swalayan kosong), `DEF-03` (crash cetak anggota), dan `DEF-06` (UI `#9` & `#12` belum dihubungkan). |
| **Security** | *Confidentiality, Integrity, Accountability, Authenticity* | **Lulus (Backend)** / **Kurang di UI Void** | JWT HTTP-only cookie, proteksi 7 peran RBAC backend & router frontend (`E2E-06`), bcrypt hashing password & PIN Supervisor (terbukti tidak bocor di respons API maupun plaintext di `void_log`), dan audit trail `void_log` bekerja 100%. Di UI POS, tombol hapus item keranjang masih belum memicu modal PIN (`DEF-06`). |
| **Reliability** | *Maturity, Fault Tolerance, Recoverability* | **Lulus (ACID Terbukti)** | Pengujian `IT-08` membuktikan transaksi multi-item yang gagal di item ke-2 melakukan *rollback* atomik sehingga stok item ke-1 tidak berkurang. Namun kode respons HTTP validasi bisnis masih `500` (`DEF-07`) dan migrasi `utf8mb4_unicode_ci` telah dipastikan kompatibel dengan MariaDB 10.11. |
| **Usability** | *Operability, User Error Protection, Accessibility* | **Gagal (Mobile/Tablet)** | Pada Desktop `1440×900`, seluruh 6 halaman utama terbaca dan dapat dioperasikan dengan baik (6/6 PASS). Pada Mobile `375×812` dan Tablet `768×1024`, kegagalan responsif menyebabkan tombol aksi, input barcode, dan tab tidak dapat diakses (`DEF-01`, `DEF-04`, `DEF-05`). Terdapat peringatan aksesibilitas pada form login (`DEF-08`). |
| **Compatibility & Portability** | *Adaptability (Multi-Viewport)* | **Gagal** | Lulus 100% hanya pada `1440×900` (6/6), menurun di `1024×768` (2 Pass, 3 Warn, 1 Fail), memburuk di `768×1024` (1 Pass, 1 Warn, 4 Fail), dan **gagal total 6/6 (0%) di `375×812`**. |

---

## 4. Spesifikasi & Hasil Kasus Uji (*Test Case Specification & Execution Results*)

### 4.1 Level 1 — Unit Testing (Positif, Negatif & BVA)

Perintah eksekusi:
- Backend: `cd backend && npm test` → **44/44 PASS** (`0 failed`)
- Frontend: `cd frontend && node --test test/rbac.test.js` → **4/4 PASS** (`0 failed`)

| File Pengujian | Jumlah Test | Cakupan Skenario (Positif, Negatif & BVA) | Hasil |
|---|---:|---|---|
| `backend/test/auth_rbac.test.js` | 4 | Login valid (set cookie), input kosong (`400`), user/password salah (`401`); Register valid (`201`), field kurang (`400`), duplikat username (`400`); Logout hapus cookie; Middleware `verifyToken`, `verifyAdmin`, `authorizeRole` (`401`/`403`/`200`). | **4/4 PASS** |
| `backend/test/master_data.test.js` | 4 | CRUD Barang (nama wajib `400`, duplikat barcode `400`, create `201`, getById `404`); CRUD Supplier (`400`/`201`/`404`); Anggota create & duplikat NRP + `importAnggotaBatch` upsert aman saldo voucher; Distribusi Voucher BVA (*clamp* tanggal `1–28`, tolak bila 0 anggota aktif, distribusi sukses). | **4/4 PASS** |
| `backend/test/transaksi_pembelian_hutang.test.js` | 5 | `createTransaksi` Positif (commit atomik Swalayan + potongan voucher Rp 100.000); Negatif & BVA (rollback atomik saat item ke-2 kurang stok, validasi minimum belanja voucher Rp 100.000, saldo voucher kurang, jenis transaksi tidak valid); `pembelianController` (field wajib `400`, status invalid `400`, PO valid `201`); `hutangController.bayarHutang` (nominal `<= 0` ditolak, bayar melebihi sisa hutang ditolak); `dashboardController` ringkasan omzet & stok kritis. | **5/5 PASS** |
| `backend/test/audit_hardening.test.js` | 5 | Proteksi `/reset-password` wajib `verifyToken` & blokir non-admin reset user lain; RBAC `supplier.routes` mengizinkan `Admin Sistem`; Tolak `quantity <= 0` & simpan `harga_satuan`; Presisi kalkulasi `DECIMAL` sisa hutang; Idempotensi `migration_schema_sync`. | **5/5 PASS** |
| `backend/test/void_security.test.js` | 9 | Validasi kelayakan role & format PIN (`4–8` digit); Verifikasi PIN tunggal maupun dengan username/ID; Strip `password` & `pin` hash pada respons login; `updateSupervisorPin` tolak non-supervisor & hash bcrypt; BDD `voidItemKeranjang` (otorisasi PIN valid + hash `supervisor_pin` di `void_log`); Negatif PIN salah / alasan kosong ditolak tanpa tulis log; `voidTransaksi` kembalikan stok + saldo voucher + catat `void_log`; `getVoidLogs` menyembunyikan hash PIN; Idempotensi `migration_void_security`. | **9/9 PASS** |
| `backend/test/mutasi_stok.test.js` | 4 | BDD `mutasiBarang` (pemindahan atomik Gudang → Swalayan/Grosir + bukti mutasi); Negatif & BVA (`jumlah <= 0`, tujuan tidak valid, stok gudang kurang); RBAC rute mutasi (izinkan Admin Gudang & Admin Penjualan, blokir Kasir Swalayan); Idempotensi `migration_mutasi_stok`. | **4/4 PASS** |
| `backend/test/laporan_manajemen.test.js` | 5 | BDD `getLaporanBulanan` filter `bulan` & `tahun` (tren harian kontinu `1–31` + margin laba); BVA bulan kabisat (Februari 29 hari) & `startDate`/`endDate` invalid (`400`); `getLaporanTahunan` 12 bulan kontinu + ringkasan margin; RBAC `laporan.routes` (`401`/`403`/`200`); Idempotensi `migration_laporan_margin`. | **5/5 PASS** |
| `backend/test/rekonsiliasi_kas.test.js` | 5 | BDD `getRekonsiliasiKas` (tunai bersih, voucher, uang wajib di laci per shift); `submitRekonsiliasiKas` (status `Sesuai`/`Lebih`/`Kurang` & tolak `uang_fisik` negatif); `verifikasiRekonsiliasiKas` (verifikasi valid & tolak ID `404`); RBAC (Kasir boleh `GET`/`POST`, diblokir `403` pada `PUT /verifikasi`); Idempotensi `migration_rekonsiliasi_kas`. | **5/5 PASS** |
| `backend/test/shu_riwayat_belanja.test.js` | 3 | BDD `getLaporanSHU` (pembagian proporsional berdasarkan `simpanan`, `belanja`, & `bagi_rata`); BVA `simpanan = 0` (tanpa NaN/div-by-zero), `include_voucher=false`, validasi total porsi `!= 100%` (`400`); `getRiwayatBelanjaAnggota` (rekap NRP, detail transaksi, `404` jika NRP tidak ada). | **3/3 PASS** |
| `frontend/test/rbac.test.js` | 4 | BDD US-17: `Kasir Swalayan` hanya melihat/mengakses POS Swalayan & Rekonsiliasi Kas, ditolak ke `/kelola-barang`; `Kasir Grosir` diarahkan ke `/kasir-grosir`; `Admin Gudang` akses gudang & mutasi stok tetapi ditolak ke laporan/pengguna; Redirect deterministik saat unauthenticated & authenticated di `/login`. | **4/4 PASS** |

---

### 4.2 Level 2 — Integration Testing (Live Express API ↔ MariaDB XAMPP)

Perintah eksekusi: `cd backend && npm run test:integration` (file: `backend/test/integration/api_live.test.js`) → **9/9 Test Blocks (11 Skenario) PASS**, dengan *auto-cleanup* seluruh baris uji pada akhir eksekusi.

| ID | Jenis Uji | Skenario Integrasi Live API + MariaDB | Ekspektasi | Hasil Aktual | Status |
|---|---|---|---|---|---|
| **IT-01** | Positif | Login `admin_sistem` & `kasir_swalayan` ke `POST /api/auth/login` | HTTP `200`, cookie `token` terpasang, tanpa field `password`/`pin` | Sesuai ekspektasi | **PASS** |
| **IT-02** | Negatif | Login dengan password salah & akses `/api/dashboard` tanpa token | HTTP `401 Unauthorized` | HTTP `401` | **PASS** |
| **IT-03** | Negatif (Security) | Cookie `kasir_swalayan` mengakses `GET /api/laporan/bulanan` & `POST /api/barang` | HTTP `403 Forbidden` | HTTP `403` | **PASS** |
| **IT-04** | Positif & Negatif | CRUD Supplier & Barang di MariaDB + kirim ulang barcode duplikat | Create `201`, baris tersimpan di DB, duplikat ditolak `400` | Sesuai ekspektasi | **PASS** |
| **IT-05** | Positif & Negatif | `POST /api/barang/mutasi` (Gudang → Swalayan) + uji stok gudang tidak cukup | Mutasi valid `201` (stok gudang turun, swalayan naik, `mutasi_stok` tercatat); over-mutasi ditolak `400` | Sesuai ekspektasi | **PASS** |
| **IT-06** | Positif | Tambah Anggota uji (saldo voucher Rp 100.000) via `POST /api/anggota` | HTTP `201`, data tersimpan di tabel `Anggota` | Sesuai ekspektasi | **PASS** |
| **IT-07** | Positif (ACID) | Checkout Swalayan + potongan voucher Rp 100.000 via `POST /api/transaksi` | HTTP `201`, stok berkurang, saldo voucher terpotong Rp 100.000, `Jurnal_Akuntansi` tercipta | Sesuai ekspektasi | **PASS** |
| **IT-08** | Negatif (ACID Rollback) | Transaksi 2 item di mana item ke-1 cukup stok namun item ke-2 melebihi stok | Transaksi gagal, rollback penuh, stok item ke-1 **tetap utuh** di MariaDB | Rollback atomik terbukti; stok item ke-1 tidak berubah *(Catatan: HTTP `500`, tercatat di `DEF-07`)* | **PASS** |
| **IT-09** | Positif & Negatif (Security) | `POST /api/transaksi/void-item` (PIN salah ditolak `403`, PIN valid `123456` diterima `201`) & `POST /api/transaksi/:id/void` | Void tercatat di `void_log` dengan `supervisor_pin` berformat hash bcrypt (`$2b$...`), stok & voucher pulih, `GET /api/transaksi/void-log` tidak membocorkan hash | Sesuai ekspektasi | **PASS** |
| **IT-10** | Positif & Negatif | `POST /api/laporan/rekonsiliasi-kas` oleh kasir, tolak `uang_fisik = -5000` (`400`), `PUT .../verifikasi` oleh Admin Sistem (`200`) & tolak verifikasi oleh Kasir (`403`) | Seluruh aturan bisnis & RBAC tersinkron ke tabel `rekonsiliasi_kas` | Sesuai ekspektasi | **PASS** |
| **IT-11** | Positif & Negatif | `GET /api/laporan/bulanan?bulan=12&tahun=2026` (31 hari), `GET /api/laporan/tahunan?tahun=2026` (12 bulan), `POST /api/laporan/shu` (proporsional & tolak porsi != 100%), `GET /api/laporan/riwayat-belanja-anggota` | Struktur JSON kontinu 1–31 & 12 bulan, pembagian SHU akurat, validasi porsi `400` | Sesuai ekspektasi | **PASS** |

---

### 4.3 Level 3 — End-to-End (E2E) Testing pada Browser Chrome

| ID | Jenis Uji | Skenario E2E | Hasil Observasi di Chrome (Network & Console) | Status | Ref. Defect |
|---|---|---|---|---|---|
| **E2E-01** | Negatif | Login di `/login` dengan password salah (`admin_sistem` / `salah123`) | `POST /api/auth/login` mengembalikan `401 Unauthorized`, pengguna tetap berada di `/login`, pesan galat tampil. *(3 warning aksesibilitas DOM pada form input)*. | **PASS** | `DEF-08` |
| **E2E-02** | Positif | Login valid `admin_sistem` / `admin` dan verifikasi *health check* 11 rute utama (`/`, `/kelola-barang`, `/kelola-anggota`, `/kelola-supplier`, `/pembelian`, `/mutasi-stok`, `/laporan-akuntansi`, `/rekonsiliasi-kas`, `/kelola-pengguna`, `/kasir-swalayan`, `/kasir-grosir`) | `POST /api/auth/login` → `200 OK`, redirect ke `/`, seluruh 11 rute termuat dengan seluruh API `200`/`304` dan 0 error fatal saat *initial load*. | **PASS** | — |
| **E2E-03** | Positif (Cetak) | Buka `/kelola-anggota` lalu klik tombol **Cetak Detail Anggota** pada baris anggota aktif | **GAGAL**: Popup `"Gagal memuat detail laporan anggota."` muncul. Console mencatat `ReferenceError: isLoadingPrint is not defined` di `KelolaAnggota.vue:294` & `:302`, meskipun API backend `GET /api/anggota/001/detail-cetak` sebenarnya siap/valid. | **FAIL** | `DEF-03` |
| **E2E-04** | Positif & Negatif (POS) | Buka `/kasir-swalayan` & `/kasir-grosir`: cari produk, tambah ke keranjang, hapus item keranjang (uji modal PIN Void), dan checkout *overstock* (`qty=999`) | **GAGAL**: (1) `/kasir-swalayan` memuat **0 produk** karena filter `GET /api/barang?limit=10000&tipe=swalayan` mensyaratkan `id_supplier IS NOT NULL`; (2) Penghapusan item keranjang langsung menghapus baris tanpa modal PIN Supervisor; (3) Checkout `qty=999` diblokir oleh backend (`Stok Swalayan tidak mencukupi untuk Garam Rukyah`), namun mengembalikan HTTP `500` alih-alih `400`. | **FAIL** | `DEF-02`, `DEF-06`, `DEF-07` |
| **E2E-05** | Positif | Buka `/laporan-akuntansi`, navigasi 6 tab (`Harian`, `Bulanan`, `Tahunan`, `Kalkulasi SHU`, `Riwayat Belanja NRP`, `Rekonsiliasi Kas`) dan jalankan kalkulasi SHU | Seluruh 6 tab merender tanpa console error; seluruh endpoint (`harian`, `bulanan`, `tahunan`, `shu`, `riwayat-belanja-anggota`) mengembalikan `200 OK`. *Observasi*: tab `Bulanan` masih memakai `startDate`/`endDate` (belum memakai dropdown Bulan/Tahun `#12`). | **PASS** *(Catatan UI)* | `DEF-06` |
| **E2E-06** | Negatif (RBAC) | Login sebagai `kasir_swalayan` / `admin`, lalu coba akses langsung URL `/kelola-barang` dan `/laporan-akuntansi` | Setelah login otomatis diarahkan ke `/kasir-swalayan`. Akses langsung ke `/kelola-barang` dan `/laporan-akuntansi` diblokir oleh Vue Router Guard dan diarahkan kembali ke `/kasir-swalayan`. | **PASS** | — |

---

### 4.4 Level 4 — Matriks Audit UI/UX Responsif (6 Halaman × 4 Viewport)

Pengukuran dilakukan langsung di Chrome menggunakan *device viewport emulation* pada 4 standar layar:
- **Desktop**: `1440×900`
- **Laptop**: `1024×768`
- **Tablet (Portrait)**: `768×1024`
- **Mobile (iPhone SE/X)**: `375×812` (`isMobile=true`, `hasTouch=true`, `DPR=2`)

| Halaman / Rute | `1440×900` (Desktop) | `1024×768` (Laptop) | `768×1024` (Tablet) | `375×812` (Mobile) |
|---|---|---|---|---|
| **`/` (Dashboard)** | **PASS**<br>`aside=256`, `main=1184`, `grid-cols-4` `258px`, tabel pas (`1103/1103`) | **WARN**<br>`main=768`, kartu `grid-cols-4` agak sempit (`154px`), tabel pas (`687/687`) | **FAIL**<br>`main=512`, kartu `grid-cols-4` sangat sempit (`90.2px`), `grid-cols-3` `128px`, tabel `520px` di container `431px` | **CRITICAL FAIL**<br>`aside=256` (68% layar!), `main=119` (`SW=199`), `grid-cols-4` collapse **`0px`**, `grid-cols-3` **`2.4px`**, tabel `520px` di container `54px` |
| **`/kelola-barang`** | **PASS**<br>`main=1184`, tabel pas (`1103/1103`), `0` kontrol terpotong | **FAIL**<br>`main=768`, tabel `990px` di container `687px` dengan **`overflow-x: hidden`** → **76 tombol Aksi terpotong permanen** (`right=1259`) | **FAIL**<br>`main=512`, tabel `990px` di container `431px` (**`overflow-x: hidden`**) → kolom stok & tombol Aksi hilang permanen | **CRITICAL FAIL**<br>`aside=256`, `main=119` (`SW=232`), tabel `990px` di `54px` (`hidden`), tombol *Tambah Barang*, input cari & filter terpotong (`right=422..1187`) |
| **`/kasir-swalayan`** | **PASS**<br>`main=1184`, tabel keranjang pas (`742/742`), `0` terpotong | **WARN**<br>`main=768`, tabel keranjang scroll ringan 31px (`357/326`, `auto`), `0` terpotong | **FAIL**<br>`main=512`, panel bayar kanan menyisakan tabel keranjang hanya **`70px`** (untuk tabel `357px`) | **CRITICAL FAIL**<br>`aside=256`, `main=119`, container tabel keranjang collapse ke **`0px`**, input barcode **`w=0px`**, tombol uang cepat **`w=2.5–3px`** |
| **`/laporan-akuntansi`** | **PASS**<br>`main=1184`, `grid-cols-2` `540px`, tabel pas (`1103/1103`) | **PASS**<br>`main=768`, `grid-cols-2` `332px`, tabel pas (`687/687`) | **FAIL**<br>`main=512`, `mainSW=674` (`mainOX=true`), **2 tombol tab** (*Riwayat Belanja NRP*, *Rekonsiliasi Kas*) keluar layar (`right=820..926`) | **CRITICAL FAIL**<br>`aside=256`, `main=119` (`mainSW=674`), `grid-cols-2` collapse **`15.6px`** (teks bertumpuk), **9 tombol tab** keluar layar (`right=481..736+`) |
| **`/rekonsiliasi-kas`** | **PASS**<br>`main=1184`, 5 kartu `211px`, tabel pas (`737/737`) | **WARN**<br>`main=768`, 5 kartu agak sempit (`125px`), tabel scroll ringan 34px (`484/450`, `auto`) | **WARN**<br>`main=512`, grid sudah responsif (`sm:grid-cols-2` `208px`, form stack `433px`), hanya tabel scroll 53px (`484/431`, `auto`) | **CRITICAL FAIL**<br>`aside=256`, `main=119` (`SW=164`), kartu menyusut ke `55px`, **4 kontrol form** (tanggal, modal, dropdown kasir, tombol segarkan) keluar layar (`right=455..554`) |
| **`/mutasi-stok`** | **PASS**<br>`main=1184`, tabel pas (`642/642`), `0` kontrol terpotong | **PASS**<br>`main=768`, tabel pas (`399/399`), `0` kontrol terpotong | **PASS**<br>`main=512`, grid stack 1 kolom `448px`, tabel pas (`446/446`), `0` terpotong | **CRITICAL FAIL**<br>`aside=256`, `main=119` (`SW=289`), kartu `55px`, tabel `395/54`, **3 kontrol utama** (tab & input cari) keluar layar (`right=458..541`) |

> **Analisis Akar Masalah Responsif (*Root Cause Insight*)**:
> - Pada halaman Sprint 2 terbaru (`/rekonsiliasi-kas` dan `/mutasi-stok`), pengembang sudah menerapkan *responsive grid* Tailwind (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-5`, `grid-cols-1 lg:grid-cols-12`) sehingga lolos hingga ukuran Tablet `768×1024`.
> - Kegagalan masif **6/6 CRITICAL FAIL pada Mobile `375×812`** disebabkan oleh **satu akar masalah global**: `AdminLayout.vue` mengunci sidebar selebar `256px` (`w-64 flex-shrink-0`) tanpa *breakpoint* `hidden md:flex` maupun tombol *hamburger drawer*, sehingga menyisakan ruang konten utama hanya `119px` (31,7% layar).

---

## 5. Daftar Temuan Cacat (*Defect / Incident Report Log — ISO/IEC/IEEE 29119-3*)

| ID | Severity / Priority | Kategori & Lokasi Kode | Deskripsi Masalah & Bukti Pengujian | Langkah Reproduksi | PIC Penanggung Jawab |
|---|---|---|---|---|---|
| **DEF-01** | **Critical** / **P0** | **UI/UX Responsif**<br>`frontend/src/components/AdminLayout.vue` (baris `37–39`) | `<aside class="w-64 ... flex-shrink-0">` selalu tampil permanen selebar `256px` tanpa drawer/toggle pada layar kecil. Di mobile `375×812`, `mainW` menyusut menjadi `119px`, menyebabkan seluruh **6/6 halaman** rusak berat (`grid-cols-4` menjadi `0px`, input barcode `0px`, teks tumpang tindih). | 1. Login sebagai `admin_sistem`.<br>2. Buka Chrome DevTools → ubah viewport ke `375×812`.<br>3. Amati sidebar menutupi 68% layar di seluruh halaman. | **Aji Kartiko** (`KgzzzX` — UI/Frontend) |
| **DEF-02** | **Critical** / **P0** | **Backend / Data Filter**<br>`backend/src/controllers/barang.controller.js` (baris `64–70`) | Query filter `tipe === 'swalayan'` menyaring berdasarkan `AND id_supplier IS NOT NULL`, sedangkan `tipe === 'grosir'` menyaring `AND id_supplier IS NULL`. Akibatnya, seluruh 19 produk di DB yang memiliki `id_supplier = NULL` (termasuk produk dengan `stok_swalayan > 0` seperti *Garam Rukyah* stok `110` dan *Mie Gaga* stok `180`) **tidak muncul sama sekali** (`0 item`) di `/kasir-swalayan`. | 1. Login & buka `/kasir-swalayan`.<br>2. Periksa respons `GET /api/barang?limit=10000&tipe=swalayan` → mengembalikan `data: []`.<br>3. Cari produk "Garam Rukyah" atau barcode `123456789` → tidak ditemukan. | **M. Yusron Noval** (`AAKarin` — Backend) & **Ammar** (`fl111x`) |
| **DEF-03** | **High** / **P1** | **Fungsional Frontend**<br>`frontend/src/components/KelolaAnggota.vue` (baris `294`, `302`, `644`) | Fungsi `bukaModalCetakDetail()` mereferensikan variabel reaktif `isLoadingPrint` dan `printData` yang tidak pernah dideklarasikan di `<script setup>`, memicu `ReferenceError: isLoadingPrint is not defined` sehingga cetak detail anggota selalu gagal. Selain itu, baris `644` masih memuat judul usang `"LEMBAR DATA ANGGOTA - PROGRAM ANTIGRAVITY"`. | 1. Buka `/kelola-anggota`.<br>2. Klik tombol ikon **Cetak** pada salah satu baris anggota.<br>3. Muncul modal *"Gagal memuat detail laporan anggota."* dan error di Console. | **Aji Kartiko** (`KgzzzX` — UI/Frontend) |
| **DEF-04** | **High** / **P1** | **UI/UX Responsif**<br>`frontend/src/components/KelolaBarang.vue` (baris `344–345`) | Pembungkus tabel menggunakan kelas `overflow-hidden` alih-alih `overflow-x-auto`. Karena lebar alami tabel adalah `990px`, pada laptop `1024×768` (`pCW=687px`) dan tablet `768×1024` (`pCW=431px`), kolom stok & **76 tombol Aksi** terpotong permanen dan tidak bisa digeser secara horizontal. | 1. Buka `/kelola-barang`.<br>2. Atur lebar layar ke `1024×768` atau `768×1024`.<br>3. Kolom kanan tabel dan tombol Edit/Hapus hilang tanpa scrollbar horizontal. | **Aji Kartiko** (`KgzzzX` — UI/Frontend) |
| **DEF-05** | **High** / **P1** | **UI/UX Responsif**<br>`DashboardKoperasi.vue`, `KasirSwalayan.vue`, `LaporanAkuntansi.vue` | Komponen halaman utama masih menggunakan layout grid/flex statis tanpa responsive breakpoint (`grid-cols-4`, `grid-cols-3`, `grid-cols-2`, panel kanan POS fixed, tab bar laporan tanpa `flex-wrap`/`overflow-x-auto`). Di tablet `768×1024`: keranjang `/kasir-swalayan` menyusut ke `70px`, 2 tab `/laporan-akuntansi` keluar layar (`right=820..926`), kartu Dashboard `90.2px`. | 1. Atur viewport ke `768×1024`.<br>2. Buka `/`, `/kasir-swalayan`, dan `/laporan-akuntansi`.<br>3. Amati elemen yang terjepit atau terpotong ke kanan layar. | **Aji Kartiko** (`KgzzzX` — UI/Frontend) |
| **DEF-06** | **Medium** / **P2** | **Integrasi UI Sprint 2**<br>`KasirSwalayan.vue`, `KasirGrosir.vue`, `LaporanAkuntansi.vue` | Dua fitur Sprint 2 yang backend-nya sudah siap & lulus uji belum terhubung di UI: **(a)** Issue `#9` (`[US-11]`): klik hapus baris keranjang langsung menghapus item tanpa modal verifikasi PIN Supervisor (`POST /api/transaksi/void-item`); **(b)** Issue `#12` (`[US-14]`): tab *Bulanan* masih mengirim `startDate`/`endDate` alih-alih dropdown *Bulan & Tahun* serta belum menampilkan kartu ringkasan margin laba. | 1. Buka `/kasir-grosir`, tambah item lalu klik hapus → terhapus tanpa modal PIN.<br>2. Buka `/laporan-akuntansi` tab Bulanan → hanya tampil input tanggal rentang. | **Aji Kartiko** (`KgzzzX` — UI/Frontend) |
| **DEF-07** | **Medium** / **P2** | **Backend Error Handling**<br>`backend/src/controllers/transaksi.controller.js` (baris `166–169`) | Blok `catch (error)` pada `createTransaksi` mengembalikan HTTP `500 Internal Server Error` untuk error validasi bisnis yang memang dilempar secara sengaja (stok kurang, `qty <= 0`, minimum voucher Rp 100.000). Seharusnya menggunakan HTTP `400 Bad Request` (atau `422`) agar tidak memicu *false alarm* server error. | 1. Kirim `POST /api/transaksi` dengan `qty=999` (melebihi stok).<br>2. Respons berisi pesan benar (*"Stok Swalayan tidak mencukupi..."*), namun status HTTP-nya `500`. | **M. Yusron Noval** (`AAKarin` — Backend) |
| **DEF-08** | **Low** / **P3** | **Aksesibilitas / DOM**<br>`frontend/src/components/HalamanLogin.vue` | Chrome Console melaporkan 3 peringatan aksesibilitas pada form login: 2 input tidak berasosiasi dengan `<label for>`, tidak memiliki atribut `id`/`name`, dan input password tidak memiliki `autocomplete="current-password"`. | 1. Buka `/login` dan aktifkan Console Issues di Chrome DevTools.<br>2. Amati 3 peringatan DOM/Issues pada field form. | **Aji Kartiko** (`KgzzzX` — UI/Frontend) |

---

## 6. Kesimpulan Kelayakan Rilis & Rekomendasi Tindak Lanjut

### 6.1 Keputusan Kelayakan (*Release Readiness Verdict*)
- **Lapisan Backend & Basis Data**: **LAYAK (*READY*)** untuk Sprint 1 & Sprint 2 (Unit Test `44/44 PASS`, Integration Test Live MariaDB `9/9 blok / 11 skenario PASS`), dengan catatan perbaikan segera pada **1 defect Critical filter barang (`DEF-02`)** dan **1 defect Medium HTTP status (`DEF-07`)**.
- **Lapisan Frontend & UI/UX**: **BELUM LAYAK (*HOLD*)** hingga perbaikan **DEF-01** (responsive drawer `AdminLayout.vue`), **DEF-03** (crash cetak `KelolaAnggota.vue`), **DEF-04** (`overflow-x-auto` di `KelolaBarang.vue`), **DEF-05** (grid responsif tablet/mobile), dan penyelesaian integrasi UI Sprint 2 (**DEF-06** untuk Issue `#9` & `#12`).

### 6.2 Prioritas Aksi Tim (*Action Plan untuk PM & Tim Pengembang*)
1. **Prioritas 0 — Segera (*Blocker Presentasi*)**:
   - **[Backend — Yusron/Ammar]** Perbaiki `DEF-02` di `barang.controller.js`: ubah filter `tipe=swalayan` menjadi berbasis kelayakan jual Swalayan (mis. `stok_swalayan > 0 OR harga_swalayan > 0`, bukan `id_supplier IS NOT NULL`) agar katalog Kasir Swalayan tidak kosong.
   - **[Frontend — Aji]** Perbaiki `DEF-01` di `AdminLayout.vue`: jadikan sidebar *collapsible drawer* pada layar `< md` (`768px`) dengan tombol *hamburger* di header mobile. Perbaikan 1 file ini akan langsung menyelamatkan tampilan Mobile `375×812` di seluruh 11 halaman.
2. **Prioritas 1 — Tinggi (Sebelum Demo Sprint 2)**:
   - **[Frontend — Aji]** Perbaiki `DEF-03` di `KelolaAnggota.vue` (deklarasikan `const isLoadingPrint = ref(false); const printData = ref(null);` dan ganti judul kop `"PROGRAM ANTIGRAVITY"` menjadi `"SISTEM INFORMASI KOPERASI"`).
   - **[Frontend — Aji]** Perbaiki `DEF-04` di `KelolaBarang.vue:344` (ubah `overflow-hidden` menjadi `overflow-x-auto`) dan `DEF-05` (tambahkan breakpoint `grid-cols-1 md:grid-cols-2 lg:grid-cols-4`, *stacking* panel POS di `< lg`, serta `flex-wrap` pada tab Laporan).
3. **Prioritas 2 — Menengah (Penutupan Sprint 2 & Pemolesan)**:
   - **[Frontend — Aji]** Hubungkan UI modal PIN Supervisor untuk void keranjang (`#9`) dan dropdown Bulan/Tahun + kartu margin laba (`#12`) (`DEF-06`), serta lengkapi atribut `id`, `name`, `for`, `autocomplete` di `HalamanLogin.vue` (`DEF-08`).
   - **[Backend — Yusron]** Bedakan error validasi bisnis (`400`) vs error tak terduga server (`500`) di `transaksi.controller.js` (`DEF-07`), lalu jalankan ulang regresi penuh (`npm test`, `npm run test:integration`, dan *re-test* Chrome E2E + Responsive).

---

## Lampiran: Referensi Artefak & Bukti Pengujian
- **Suite Unit Test Backend**: `backend/test/*.test.js` (9 berkas, 44 kasus uji — 100% PASS)
- **Suite Unit Test Frontend RBAC**: `frontend/test/rbac.test.js` (4 kasus uji — 100% PASS)
- **Suite Integration Test Live API + MariaDB**: `backend/test/integration/api_live.test.js` (9 blok / 11 skenario — 100% PASS)
- **Bukti Tangkapan Layar & Rekaman Audit Chrome**: Terekam pada sesi verifikasi Chrome DevTools untuk desktop `1440×900`, laptop `1024×768` (`/kelola-barang`), tablet `768×1024` (`/`, `/kelola-barang`), dan mobile `375×812` (`/`, `/kelola-barang`, `/kasir-swalayan`, `/laporan-akuntansi`, `/rekonsiliasi-kas`, `/mutasi-stok`).
