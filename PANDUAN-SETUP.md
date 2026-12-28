# Panduan Setup Platform UKKP Hospital Baling

Platform ini dibina khas untuk **Ketua Unit + 3 orang Staf Unit Keselamatan dan Kesihatan Pekerjaan (UKKP), Hospital Baling** bagi memudahkan komunikasi, penjejakan kerja harian, tugasan pending, program unit, serta penggera/reminder automatik.

---

## Langkah 1: Cuba Terus di Komputer Anda (Mod Tempatan)
1. Buka folder `ukkp-hospital-baling`.
2. Klik dua kali pada fail `index.html` untuk membukanya menggunakan **Google Chrome** atau **Microsoft Edge**.
3. Sistem terus sedia digunakan dengan data contoh UKKP Hospital Baling.

---

## Langkah 2: Online-kan Platform Supaya Semua Staf Boleh Akses dari Telefon & PC
Anda tidak perlu pasang sebarang perisian pembangun (Node.js/Git). Anda boleh hoskan folder ini secara **PERCUMA**:

### Cara 1: Guna GitHub & GitHub Pages (Percuma, Terus Online)
1. Daftar / log masuk ke `https://github.com`.
2. Klik butang **`+`** (kanan atas) → **New repository**.
3. Namakan repositori sebagai `ukkp-hospital-baling`, pilih **Public** (diperlukan untuk GitHub Pages percuma — jangan risau kerana tiada token rahsia disimpan dalam kod asal ini), kemudian klik **Create repository**.
4. Pada halaman repositori baru, klik pautan **uploading an existing file**.
5. Buka folder `C:\Users\ajeri\.gemini\antigravity\scratch\ukkp-hospital-baling`, pilih **semua fail dan folder** (termasuk folder `assets` dan fail `index.html`, `styles.css`, `app.js`, `manifest.webmanifest`, `sw.js`, `.nojekyll`) dan seret (*drag & drop*) ke dalam halaman GitHub tersebut.
6. Klik **Commit changes**.
7. Untuk jadikan ia laman web yang boleh dibuka oleh semua staf di telefon & PC:
   - Pergi ke **Settings** repositori tersebut → menu kiri **Pages**.
   - Di bawah **Build and deployment → Source**, pilih **Deploy from a branch**.
   - Di bawah **Branch**, pilih **`main`** dan folder **`/(root)`**, kemudian klik **Save**.
8. Tunggu 1–2 minit dan muat semula halaman **Settings → Pages**. Anda akan nampak pautan laman web anda seperti:
   `https://<username-github-anda>.github.io/ukkp-hospital-baling/`

> **Penting:** Jangan sesekali muat naik token Telegram atau kunci peribadi anda ke dalam fail repositori GitHub Public. Masukkan Bot Token dan URL Supabase hanya di dalam tetapan aplikasi web atau Google Apps Script.

### Cara 2: Netlify Drop (Alternatif 1 Minit)
1. Layari `https://app.netlify.com/drop` dalam pelayar anda (daftar akaun percuma jika diminta).
2. Seret dan lepaskan (**drag & drop**) keseluruhan folder `ukkp-hospital-baling` ke dalam kotak muat naik tersebut.
3. Anda akan mendapat satu pautan web seperti `https://ukkp-hospital-baling.netlify.app`.
4. Kongsikan pautan tersebut kepada 3 orang staf anda. Di telefon Android/iPhone, staf boleh tekan **Add to Home Screen** supaya ia kelihatan seperti aplikasi mudah alih!

*(Alternatif lain yang juga percuma: Cloudflare Pages atau GitHub Pages.)*

---

## Langkah 3: Aktifkan Sync Online Pelbagai Peranti (Supabase — Percuma)
Supaya kemaskini status oleh **Staf 1, Staf 2, Staf 3 dan Ketua Unit** dapat dilihat secara serentak pada semua telefon & PC:

1. Daftar akaun percuma di `https://supabase.com` dan klik **New Project** (pilih rantau terdekat seperti *Singapore*).
2. Dalam menu kiri Supabase, buka **SQL Editor** → **New Query**.
3. Buka fail `supabase-schema.sql`, salin semua kodnya, tampal ke dalam SQL Editor, dan klik **Run**.
4. Pergi ke **Project Settings → API**, salin:
   - **Project URL** (cth: `https://abcxyz.supabase.co`)
   - **anon public key**
5. Buka platform UKKP → menu **Sync, Telegram & Staf**:
   - Tampal **Project URL** dan **Anon Key**, kemudian klik **Sambung & Sync Sekarang**.
   - Pada peranti pertama sahaja, klik **Muat Naik Data Sedia Ada ke Cloud** supaya senarai staf & data asas dimasukkan ke Supabase.
   - Pada telefon/PC staf lain, hanya masukkan URL & Key yang sama (atau simpan URL tersebut). Selepas itu, pilih nama masing-masing di bahagian atas (**Aktif sebagai: ...**).

---

## Langkah 4: Setup Alarm / Peringatan Automatik ke Telegram Group
1. Buka Telegram dan cari **`@BotFather`**.
2. Hantar mesej `/newbot`, beri nama bot (cth: `UKKP Baling Reminder`) dan username (cth: `ukkp_baling_bot`). Salin **Bot Token** yang diberi.
3. Masukkan bot tersebut ke dalam **Kumpulan Telegram UKKP Hospital Baling** (jadikan Admin kumpulan supaya boleh hantar mesej).
4. Untuk dapatkan **Group Chat ID**:
   - Hantar satu mesej ujian dalam kumpulan Telegram itu (cth: `/test`).
   - Buka pautan ini di pelayar (ganti `<TOKEN>` dengan Bot Token anda):
     `https://api.telegram.org/bot<TOKEN>/getUpdates`
   - Cari nombor `"chat":{"id":-100...}` (biasanya bermula dengan tanda tolak `-`). Itulah **Chat ID** anda.
5. Masukkan **Bot Token** dan **Chat ID** di halaman **Sync, Telegram & Staf** dalam platform UKKP dan klik **Uji Mesej Telegram**.

### Pilihan Tambahan: Peringatan Telegram 24/7 Walaupun Komputer Pejabat Ditutup
Jika anda mahu peringatan automatik terus dihantar ke Telegram Group pada waktu malam/hujung minggu walaupun tiada siapa membuka laman web:
1. Buka `https://script.google.com` dan klik **New Project**.
2. Tampal kod daripada fail `telegram-24x7-apps-script.js`.
3. Isi 4 maklumat dalam `CONFIG` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `TG_BOT_TOKEN`, `TG_CHAT_ID`).
4. Klik ikon **Triggers (Jam)** di sebelah kiri → **Add Trigger**:
   - Fungsi: `semakDanHantarPenggera`
   - Jenis: `Time-driven` → `Minutes timer` → `Every 5 minutes`.
5. Anda juga boleh tambah 1 trigger harian (cth: jam 8:00–9:00 pagi) untuk fungsi `hantarRingkasanPagi`.

---

## Nota Keselamatan & Privasi (KKM)
- Anda boleh menetapkan **Kod PIN Akses Unit** di menu **Tetapan** supaya pautan web hanya boleh dibuka oleh staf unit.
- **Jangan** masukkan data peribadi pesakit (nama penuh pesakit, No. Kad Pengenalan penuh, atau rekod perubatan sulit) ke dalam ruangan tugasan atau chat. Gunakan rujukan kes umum atau lokasi wad sahaja.
