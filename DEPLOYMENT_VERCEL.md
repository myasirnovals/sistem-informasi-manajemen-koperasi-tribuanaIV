# Panduan Deployment Produksi Vercel (`US-20`)

Dokumen ini menjadi acuan **Deployment Lead (`fl111x`)**, **Lead Developer (`US-19`)**, dan **QA Lead (`US-23`)** untuk men-deploy **Sistem Informasi Manajemen Toko Koperasi Tribuana IV** (Frontend Vue 3 + Backend Express 5) ke platform **Vercel** dalam satu project *same-origin* terintegrasi.

---

## 1. Arsitektur Deployment (Single-Project Same-Origin)

- **Static SPA Frontend**: Dibangun dari `frontend/` menggunakan Vite (`frontend/dist`).
- **Serverless API Backend**: Express app (`backend/src/app.js`) diekspor melalui Vercel Serverless Function di `api/index.js` untuk seluruh rute `/api/*`.
- **Keuntungan Same-Origin**: Cookie autentikasi JWT (`HttpOnly`, `Secure`, `SameSite=Lax`) bekerja stabil di seluruh browser modern maupun browser kasir lama tanpa terkena blokir *third-party cookies* dan tanpa masalah CORS lintas-domain.
- **Routing SPA**: `vercel.json` meneruskan seluruh rute Vue Router (`/kasir-swalayan`, `/kelola-barang`, `/laporan-akuntansi`, dll.) ke `/index.html` sehingga *refresh* halaman tidak menghasilkan `404`.
- **Penjadwalan Voucher Otomatis**: Karena serverless tidak menjalankan `setInterval`, `vercel.json` mendaftarkan Vercel Cron harian (`0 0 * * *` / `07:00 WIB`) ke `GET /api/voucher/cron` yang dilindungi `CRON_SECRET`.

---

## 2. Pengaturan Project di Vercel Dashboard

1. Import repository GitHub `myasirnovals/sistem-informasi-manajemen-koperasi-tribuanaIV` ke Vercel.
2. Pastikan **Root Directory** dibiarkan kosong (`.` / root repository) agar `vercel.json` dan `api/index.js` terbaca otomatis.
3. Konfigurasi build sudah dikunci di `vercel.json`:
   - **Install Command**: `npm --prefix backend install --omit=dev && npm --prefix frontend install`
   - **Build Command**: `npm --prefix frontend run build`
   - **Output Directory**: `frontend/dist`
   - **Node.js Version**: `20.x` atau `22.x`

---

## 3. Environment Variables Wajib di Vercel (Production & Preview)

Isi variabel berikut pada **Vercel Project → Settings → Environment Variables** (mengacu pada kredensial Cloud Database dari **US-19**):

| Variabel | Wajib | Contoh Nilai / Keterangan |
| :--- | :---: | :--- |
| `NODE_ENV` | Ya | `production` |
| `DB_HOST` | Ya* | Host Cloud MySQL (TiDB Cloud / Aiven / Railway) |
| `DB_PORT` | Ya* | Port Cloud MySQL (contoh: `4000` TiDB, atau port dari Aiven/Railway) |
| `DB_USER` | Ya* | Username database produksi |
| `DB_PASSWORD` | Ya* | Password database produksi |
| `DB_NAME` | Ya* | `db_koperasi` |
| `DB_SSL` | Disarankan | `true` *(otomatis aktif untuk `*.tidbcloud.com`, `*.aivencloud.com`, `*.psdb.cloud`, `*.rds.amazonaws.com`)* |
| `DB_SSL_CA_BASE64` | Opsional | Sertifikat `ca.pem` dalam format Base64 (khusus bila provider seperti Aiven membutuhkan custom CA) |
| `JWT_SECRET` | **Ya** | String acak minimal 32 karakter (server menolak sign/verify di production bila kosong) |
| `JWT_EXPIRES_IN` | Opsional | `1d` |
| `CORS_ORIGIN` | **Ya** | URL produksi Vercel, mis. `https://koperasi-tribuana.vercel.app` (bisa pisah koma untuk custom domain) |
| `COOKIE_SAME_SITE` | Opsional | `lax` (default untuk same-origin) |
| `CRON_SECRET` | Disarankan | Secret acak untuk proteksi endpoint `/api/voucher/cron` |

*\*Atau gunakan satu variabel `DATABASE_URL=mysql://user:pass@host:port/db_koperasi?ssl-mode=REQUIRED`.*

### Preset Cepat Provider Cloud MySQL (`US-19`)
- **TiDB Cloud Serverless**: Set `DB_PORT=4000`, `DB_SSL=true`, `DB_SSL_REJECT_UNAUTHORIZED=true`.
- **Aiven for MySQL**: Set `DB_PORT=<port-aiven>`, `DB_SSL=true`, dan encode `ca.pem` ke Base64 lalu simpan di `DB_SSL_CA_BASE64`.
- **Railway MySQL**: Dapat langsung memakai `DATABASE_URL` atau `DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASSWORD`/`DB_NAME` dengan `DB_SSL=true` jika menggunakan public proxy TLS.

> **Catatan Penting Skema MySQL Linux (Cloud DB):**
> Cloud MySQL berjalan di Linux (`lower_case_table_names=0` pada sebagian provider). Pastikan inisialisasi skema dari `db/schema.sql`, `db/role.sql`, serta migrasi sudah dijalankan pada `US-19`, dan pastikan koordinasi dengan `US-22` (`#28`) terkait penyeragaman nama tabel lowercase bila provider menerapkan case-sensitive table names.

---

## 4. Checklist Verifikasi Pasca-Deploy (Serah Terima ke QA `US-23`)

Setelah deployment berstatus **Ready**:

1. **Healthcheck & Koneksi Cloud DB**:
   - Buka `https://<url-vercel>/api/health`.
   - Harus mengembalikan HTTP `200` dengan `{ "status": "ok", "database": "connected", "environment": "production" }`.
2. **SPA Routing & Refresh**:
   - Buka `https://<url-vercel>/login`, lalu akses langsung `https://<url-vercel>/kasir-swalayan` dan tekan `F5` — tidak boleh muncul `404 NOT_FOUND`.
3. **Autentikasi Cookie HTTPS & RBAC**:
   - Login menggunakan akun valid via HTTPS; pastikan header `Set-Cookie` berisi `HttpOnly; Secure; SameSite=Lax`.
   - Uji akses menu terproteksi & logout; pastikan cookie terhapus sempurna.
4. **Transaksi Dasar & Mutasi**:
   - Uji baca katalog `/api/barang`, transaksi POS dasar, dan lapor URL produksi ke PM/QA pada Issue `#29` (`US-23`).
