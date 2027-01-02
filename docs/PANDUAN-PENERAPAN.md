# Panduan Penerapan v11 — dari Apps Script ke APK

Repo: https://github.com/ryuuzaki-min/Teras-Tower-2-WAP
Web App: URL `/exec` sudah tertulis di `app.config.json`.

Urutan ini penting: Apps Script diperbarui lebih dulu, karena aplikasi memanggil
`doPost` dan `getBootstrap` yang baru ada di v11. Tanpa langkah 1, APK akan
menampilkan "Belum bisa terhubung".

## 1. Perbarui Apps Script (versi web tetap jalan)

1. Buat salinan spreadsheet sebagai cadangan.
2. Di editor Apps Script, ganti isi `Code.gs`, `Index.html`, `JavaScript.html`,
   `Style.html` dengan berkas di folder `gas/`.
3. **Terapkan (Deploy) > Kelola deployment > ikon pensil pada deployment yang dipakai sekarang >
   Versi: Versi baru > Terapkan.** Jangan membuat deployment baru, agar URL `/exec` tetap sama.
4. Pastikan **Jalankan sebagai: Saya** dan **Yang memiliki akses: Siapa saja**.
5. Buka versi web, login sebagai warga dan admin; semua fitur harus berjalan seperti biasa.

Yang berubah di backend:

| Perubahan | Dampak |
| --- | --- |
| Sheet `SesiAplikasi` (tersembunyi) dibuat otomatis | Sesi "Ingat saya" bertahan 30 hari sejak terakhir dipakai. Isinya hanya hash token. Jangan disunting. |
| Tanpa "Ingat saya" | Sesi 6 jam, seperti sebelumnya. |
| Reset PIN / cabut admin | Tetap langsung mengakhiri semua sesi akun itu. |
| Registrasi maks. 200/jam, lupa PIN maks. 100/jam | Mencegah pembuatan akun massal. |
| SystemConfig `RegistrasiDibuka` = `false` | Menutup pendaftaran akun baru. Kosong = dibuka. |
| SystemConfig `ApkVersiTerbaru`, `ApkTautanUnduh` | Memunculkan pemberitahuan "Versi baru tersedia" di APK lama. |
| `doPost` + `getBootstrap` | Pintu untuk aplikasi. Hanya 70 fungsi di `TT2_API_NAMES` yang bisa dipanggil. |

Bila menambah fungsi server baru yang dipanggil klien, tambahkan namanya di `TT2_API_NAMES`.

## 2. Simpan kunci tanda tangan di GitHub Secrets (sekali)

Repo ini **public**, jadi kunci TIDAK boleh diunggah ke repo (berbeda dengan launcher yang private).

1. Buka berkas `RAHASIA-kunci-APK-TerasTower2.txt`.
2. Di GitHub: **Settings > Secrets and variables > Actions > New repository secret**.
3. Buat 4 secret sesuai nama dan isi di berkas itu: `TT2_KEY_ALIAS`, `TT2_KEYSTORE_PASSWORD`,
   `TT2_KEY_PASSWORD`, `TT2_KEYSTORE_BASE64`.
4. Simpan berkas `.txt` dan `terastower2.keystore` di dua tempat aman. Jangan dibagikan.

## 3. Unggah proyek

### Dari HP (tanpa laptop)

1. **Add file > Create new file**. Di kolom nama ketik `.github/workflows/build-apk.yml`
   (garis miring otomatis membuat folder). Tempel isi berkas `build-apk.yml` dari zip. **Commit changes**.
2. Ulangi untuk `.github/workflows/bongkar-zip.yml`.
3. **Add file > Upload files**, pilih `TerasTower2-unggah.zip` (satu file saja). **Commit changes**.
4. Buka tab **Actions**: "Bongkar zip unggahan" berjalan, lalu otomatis menjalankan "Build APK & PWA".

Isi folder `.github/workflows` tidak bisa diubah lewat zip (aturan keamanan GitHub). Bila
workflow perlu diubah, sunting langsung di github.com.

### Dari komputer

Ekstrak zip proyek, lalu seret seluruh isinya (termasuk folder `.github`) ke **Upload files**.

## 4. Build pertama & GitHub Pages

- Hasil build: tab **Actions > Build APK & PWA > (run terbaru) > Artifacts**.
  Nama berakhiran `-UJI-COBA` berarti secret kunci belum terbaca.
- Versi iPhone: **Settings > Pages > Source: GitHub Actions**, lalu jalankan ulang build.
  Alamatnya `https://ryuuzaki-min.github.io/Teras-Tower-2-WAP/`.

## 5. Rilis ke warga

1. Ubah `version` di `package.json` (mis. `1.0.0`).
2. **Releases > Draft a new release > Choose a tag** `v1.0.0` > **Publish release**.
   Workflow menolak bila tag dan versi berbeda.
3. APK + `.sha256` otomatis terlampir di rilis tersebut.
4. SystemConfig `ApkVersiTerbaru`/`ApkTautanUnduh` dan notifikasi "versi baru" diisi otomatis
   oleh workflow (bagian 8). Tidak perlu diisi manual.
5. Ikuti checklist di dokumen Lynk.id.

Nama tag harus `v` + versi, tanpa titik di antaranya: `v1.1.0` benar, `v.1.1.0` ditolak.

## 6. Mengganti logo

Ganti `resources/logo.png` (latar transparan), jalankan `npm run icons` lalu commit
`web/icons/` dan `resources/`. Ikon dan splash Android dibuat ulang otomatis setiap build.

## 7. Pembaruan v12 — notifikasi push & pembersihan akun

Urutan wajib:

1. **Apps Script:** ganti 4 berkas dengan isi folder `gas/` (v12).
2. **Kunci Firebase (rahasia):** Firebase Console > ikon gerigi > Project settings > tab
   **Service accounts** > **Generate new private key**. Buka file JSON yang terunduh, salin SELURUH isinya.
   Di editor Apps Script: **Project Settings** (gerigi kiri) > **Script Properties** > **Add script property**:
   - Property: `FCM_SERVICE_ACCOUNT`
   - Value: tempel seluruh isi JSON tadi
   Simpan. Jangan kirim file ini ke chat, repo, atau grup.
3. **Aktifkan otomatisasi:** di editor, pilih fungsi `aktifkanOtomatisasiTT2` di menu atas lalu
   klik **Jalankan**. Setujui izin baru (layanan eksternal & pemicu). Log eksekusi harus berbunyi
   `... Notifikasi push: tersambung ke proyek teras-tower-2-cd033.`
4. **Deploy:** Kelola deployment > Edit > **Versi baru** > Terapkan (URL tetap).
5. **APK 1.1.0:** unggah zip pembaruan seperti biasa, lalu buat rilis bertag `v1.1.0`.
   Warga memasang APK 1.1.0 di atas versi lama dan mengizinkan notifikasi saat diminta.

### Notifikasi yang dikirim

| Kejadian | Penerima | Ketuk membuka |
| --- | --- | --- |
| Aspirasi baru masuk | Semua admin | Kelola Aspirasi |
| Status aspirasi berubah (Dibaca/Diselesaikan/Ditolak) | Warga pengirim | Riwayat Saya |
| Agenda baru dibuat / usulan agenda disetujui | Semua | Kalender Kerja |
| Pengumuman dari Kartu Pengelolaan > Kirim Pengumuman | Semua | Beranda |
| Pengingat hari ke-5 profil belum lengkap | Warga tersebut | Profil |

Pengumuman juga tampil di Beranda selama 3 hari, untuk warga tanpa APK. Batas 10 pengumuman per jam.
Teks notifikasi aspirasi dibuat umum (tanpa nama/isi) karena tampil di layar kunci.

### Pembersihan akun

- Setiap hari ±02.00 WIB: akun warga dengan profil belum lengkap 7 hari setelah daftar dihapus.
- Admin/SuperAdmin dan akun berprofil lengkap tidak pernah disentuh.
- Akun lama tanpa tanggal daftar diberi tanggal saat pembersihan pertama, jadi tetap mendapat 7 hari.
- Akun yang dihapus disalin utuh ke sheet tersembunyi `ArsipAkunDihapus` (bisa dipulihkan manual; sejak v2.2 tanpa PIN, jadi reset PIN-nya setelah dipulihkan).
- Saat login, warga berprofil belum lengkap melihat tanggal batasnya.
- SystemConfig `PembersihanAkun`: `aktif` (bawaan), `uji` (hanya dicatat di log, tidak menghapus), `mati`.
  Bila ingin melihat dulu siapa yang akan terhapus, isi `uji` selama seminggu, cek Log Pengelolaan
  (aksi `CLEANUP_UJI`), lalu ubah ke `aktif`.

Sheet baru (dibuat otomatis): `PushTokens` (tersembunyi), `Pengumuman`, `ArsipAkunDihapus` (tersembunyi).

## 8. Pembaruan v13 — rilis otomatis & satu tautan unduhan

**Tautan unduhan tetap (selamanya, selalu versi terbaru):**
`https://github.com/ryuuzaki-min/Teras-Tower-2-WAP/releases/latest/download/TerasTower2.apk`

Setiap rilis bertag `vX.Y.Z` kini otomatis:
1. melampirkan `TerasTower2.apk` (nama tetap) selain file bernomor versi;
2. menulis `ApkVersiTerbaru` dan `ApkTautanUnduh` di SystemConfig;
3. mengirim notifikasi "Versi baru Teras Tower 2" ke semua HP Android, warga dan admin.
   Ketuk notifikasi = langsung mengunduh APK. Spanduk di dalam aplikasi tetap muncul
   untuk yang menolak notifikasi.

Pengaturan sekali (kata sandi rilis ada di berkas RAHASIA):
1. Apps Script > Project Settings > Script Properties > tambah `RELEASE_SECRET`.
2. GitHub > Settings > Secrets and variables > Actions > New repository secret `TT2_RELEASE_SECRET`,
   isi SAMA dengan langkah 1.
3. Ganti `.github/workflows/build-apk.yml` dengan versi v13 (edit di github.com, tempel seluruh isi).
4. Ganti 4 berkas Apps Script dengan `gas/` v13, lalu deploy **Versi baru**.

GitHub tidak memegang akun Google siapa pun; ia hanya tahu kata sandi rilis. Kata sandi itu hanya
bisa mencatat versi yang lebih baru dan tidak bisa mengubah tautan unduhan.

## 9. Serah terima bila pengelola berganti

Tidak ada yang perlu menyerahkan email atau kata sandi pribadinya. Setiap layanan bisa
memindahkan kepemilikan ke akun lain:

| Layanan | Cara memindahkan |
| --- | --- |
| Spreadsheet + Apps Script | Bagikan spreadsheet ke akun baru sebagai Editor, lalu **Bagikan > (nama akun baru) > Transfer kepemilikan**. Apps Script yang terikat ikut pindah, termasuk Script Properties. |
| Pemicu & deployment | Pemicu milik akun lama berhenti saat aksesnya dicabut. Akun baru menjalankan `aktifkanOtomatisasiTT2` dan men-deploy versi baru. Bila URL `/exec` berubah, perbarui `app.config.json` lalu rilis APK baru. |
| GitHub | Repo > Settings > **Transfer ownership** ke akun/organisasi baru. Periksa tab Secrets; isi ulang dari berkas RAHASIA bila kosong. Perbarui `APK_DOWNLOAD_URL` di Code.gs dan tautan Lynk.id bila nama pemilik berubah. |
| Firebase | Project settings > **Users and permissions** > tambah akun baru sebagai Owner. |
| Kunci APK | Serahkan `terastower2.keystore` dan berkas RAHASIA lewat jalur aman (flashdisk / Drive akun pengurus). |

Saran: buat sekarang satu akun Google dan satu akun GitHub khusus "Pengurus Tower 2", pindahkan
semuanya ke sana, dan pakai akun pribadi hanya sebagai admin tambahan. Serah terima berikutnya
cukup mengganti siapa yang memegang akun pengurus itu.

## 10. Pembaruan v14 — tampilan, kontras, dan perbaikan spanduk versi

- **Spanduk "versi baru" tidak muncul:** Google Sheets bisa mengubah teks `1.2.0` menjadi tanggal.
  Versi terbaru kini disimpan di Script Properties (`APK_LATEST_VERSION`, `APK_LATEST_URL`) dan ditulis
  ke SystemConfig sebagai teks. Setelah deploy v14, isi sekali Script Property
  `APK_LATEST_VERSION` = `1.2.0` dan `APK_LATEST_URL` = tautan tetap (bagian 8), atau tunggu rilis berikutnya.
- **Logo** tampil di header, layar login, dan layar lengkapi profil (tersemat di CSS, ikut versi web).
- **Kontras:** warna teks dan tombol tema dihitung otomatis dari warna yang dipilih admin agar selalu
  lolos WCAG (teks >= 5,2:1, tombol >= 4,5:1). Hasil audit: 30 pola teks di bawah standar menjadi 0.
- **Token warna tahap 2:** 133 dari 149 warna langsung di CSS lama kini memakai token
  (rincian: `docs/css-v14-laporan.txt`). Skor kepuasan memakai warna status yang terbaca.
- Alat audit: `tools/test/visual_audit.py` (tangkapan layar) — jalankan ulang setelah perubahan tampilan.

## 10b. Pembaruan v15 — hasil audit tampilan (versi 1.4.0)

**Yang berubah**
- **Editor warna tema** (Kelola Aplikasi): popup bawaan HP diganti editor di dalam aplikasi (kode hex, slider Rona/Kepekatan/Terang, 6 contoh warna logo, pratinjau). Warna tetap bebas.
- **PIN**: semua kolom PIN memunculkan keyboard angka, tetap tersamar titik. Tombol mata tetap berfungsi.
- **Label tanpa emoji** di semua formulir dan judul halaman. Emoji hanya dipakai di petak dan tombol.
- **Formulir Aspirasi**: empat kolom profil yang terkunci diringkas jadi satu kartu "Data pelapor" + tautan "Ubah di Profil"; petak Jenis Aspirasi seragam (ikon di atas, teks di bawah).
- **Notifikasi (admin)**: tombol "Tandai semua dibaca".
- **Kepuasan**: tampil "Skor: 50" saja (konversi skala 5 tetap di server). Angka 0–100 kini tepat di bawah titik tengah bulatan slider.
- **Kalender Kerja**: Sabtu jingga, Minggu & libur nasional merah, titik jingga untuk hari peringatan, tulisan miring "Tidak ada agenda bulan ini", dan keterangan warna. Ketuk tanggal untuk melihat nama hari libur/peringatan.
- **Kontak Penting**: admin memilih kategori Pengelola/Keamanan/Lainnya. Warga melihat kelompok bila ada lebih dari satu kategori; bila semua satu kategori, tampilan tetap seperti dulu. Kolom `Kategori` ditambahkan otomatis di ujung sheet NomorPenting saat admin pertama kali menyimpan.
- **Masukan Pengembangan**: dua tab — Kirim Masukan | Riwayat Saya.
- **Kartu Pengelolaan**: warna kartu ikut tema.
- **Menu admin**: tombol bawah "Pribadi 👤" menjadi "Layanan 🏘️" (halaman Layanan Warga, isinya sama dengan Menu warga termasuk Kalender Kerja).
- **Kapasitas Spreadsheet**: Google membatasi 10 juta sel per berkas. Di 75% muncul peringatan kuning di halaman Notifikasi, di 90% merah, dan admin mendapat notifikasi push sekali per tingkat (dicek oleh pemicu harian yang sudah ada). Persentasenya juga tampil di Log Sistem → Kesehatan Database.

- **Kelola Aplikasi** kini berupa tab: Warna & Tampilan · Banner · Masukan · Penyimpanan. Tab Penyimpanan menunjukkan persentase terpakai dan perkiraan baris baru yang masih muat per sheet. Peringatan kapasitas di Notifikasi bisa diketuk langsung ke tab ini.
- **Kelola FAQ** (Kartu Pengelolaan, Admin & Super Admin): tambah, ubah, hapus, dan geser urutan pertanyaan; pilih "Tampil untuk" (Semua akun / Admin / Super Admin). Saat pertama kali diubah, isi bawaan disalin ke sheet baru **FAQ** dan sejak itu sheet itulah sumbernya. Admin membaca FAQ lewat Layanan → Bantuan & FAQ.
- **Bantuan & FAQ** (menu baru untuk semua peran): penjelasan tiap fitur dan cara pakai. Admin melihat bagian "Untuk Admin", Super Admin juga "Untuk Super Admin". Isi bawaannya ada di `FAQ_DEFAULTS` di `Code.gs`. Karena penjelasan sudah pindah ke FAQ, teks keterangan di Menu, Kalender, Kepuasan, Kontak, Masukan, Log, dan Kelola Aplikasi dihapus.
- **Kalender**: keterangan di bawah kalender berupa tiga baris untuk bulan yang tampil, yaitu Libur nasional (merah), Peringatan nasional (titik jingga), dan Peringatan internasional (titik biru). Hari internasional bertanggal tetap ada di daftar `INTERNATIONAL_DAYS` di `Code.gs`.

**Hari libur otomatis**
- Diambil dari kalender publik Google "Hari Libur di Indonesia" (tanpa login, disimpan 12 jam). Saat pertama kali, Apps Script mungkin meminta izin akses layanan eksternal — izin ini sama dengan yang dipakai notifikasi push.
- Untuk koreksi (mis. cuti bersama SKB yang belum ada di Google, atau hari peringatan tambahan seperti Hari Ayah), buat sheet **HariLibur** dengan kolom `Tanggal | Nama | Jenis`. Jenis: `Libur`, `Peringatan`, `Internasional`, atau `Hapus` (menyembunyikan entri pada tanggal itu). Tulis tanggal sebagai `2026-11-12`.

**Cara pasang**: salin `gas/Code.gs`, `gas/JavaScript.html`, `gas/Style.html`, `gas/Index.html` ke proyek Apps Script → Deploy → Kelola deployment → Versi baru. Rilis APK (tag `v1.4.0`) bisa menunggu sampai pengembangan Jelajah Sekitar selesai.

## 10c. Pembaruan v16 — Jelajah Sekitar baru (masih versi 1.4.0)

**Untuk warga**
- Halaman depan: kolom cari sungguhan (nama, jenis, tag, alamat, keterangan), kategori dengan jumlah tempat, *Paling disukai warga*, *Baru ditambahkan*, dan *Simpanan saya*.
- Hasil: urutkan Rating / Terdekat / Terbaru, saring Terverifikasi atau Simpanan, pilih jenis langsung dari baris tombol.
- Detail: peta kecil, jam buka, kisaran harga, tombol **Rute**, **Bagikan ke WA**, **Simpan**, **Laporkan**, dan **Ubah rekomendasi saya** (khusus pengirim; Admin juga bisa).
- Beri rekomendasi dua langkah: (1) cari tempat atau alamat **di dalam aplikasi**, geser titik di peta, atau pakai lokasi saat ini — tanpa menyalin tautan Maps; (2) kategori, jenis, cerita, jam buka, **harga skala 1–5** (1 = < Rp15 rb … 5 = > Rp100 rb per orang), dan tag yang tinggal diketuk. Muncul peringatan bila nama tempat mirip yang sudah ada.

**Untuk Admin (Kelola Jelajah)**
- Tab baru **Laporan** (laporan info salah dari warga; admin juga dapat notifikasi) dan **Pengaturan**.
- **Pengaturan → Titik Tower 2: wajib diatur sekali.** Berdiri di Tower 2, tekan *Pakai lokasi saya*, lalu *Simpan titik*. Sebelum diatur, jarak tidak ditampilkan.
- **Pengaturan → Lengkapi sekarang**: mengambil titik lokasi rekomendasi lama dari tautan Google Maps-nya (otomatis 25 per hari lewat pemicu harian).
- Tombol **Ubah** di tabel rekomendasi.

**Langkah pasang (penting)**
1. Salin `gas/Code.gs`, `gas/JavaScript.html`, `gas/Style.html`, `gas/Index.html` ke Apps Script.
2. Di editor Apps Script, pilih fungsi `aktifkanOtomatisasiTT2` lalu tekan **Jalankan** sekali. Google akan meminta **izin baru untuk layanan Maps** (pencarian lokasi). Setujui. Fungsi ini sekaligus memastikan pemicu harian (pembersihan akun, cek kapasitas, pelengkapan titik lokasi) aktif.
3. Deploy → Kelola deployment → Versi baru.
4. Buka Kelola Jelajah → Pengaturan → atur Titik Tower 2.
5. Untuk APK: unggah zip ke GitHub (bongkar-zip) lalu rilis tag `v1.4.0`. APK baru menambahkan izin lokasi Android untuk tombol *Pakai lokasi saya*.

**Catatan teknis**
- Pencarian lokasi memakai layanan Maps bawaan Apps Script (data Google, tanpa kunci API). Batas akun Gmail ±1.000 pencarian/hari; aplikasi membatasi 900/hari dan 40/jam per akun, dan menyimpan hasil pencarian 6 jam.
- Peta memakai Leaflet + OpenStreetMap (cadangan otomatis: CARTO). Butuh internet.
- *Pakai lokasi saya* paling andal di APK dan PWA. Di versi web Apps Script, peramban bisa memblokirnya; warga tetap bisa menggeser titik di peta.
- Sheet baru dibuat otomatis: `JelajahFavorit`, `JelajahLaporan`. Kolom baru di `JelajahRekomendasi`: Lat, Lng, PlaceId, JamBuka, Harga, UpdatedAt.

## 10d. Pembaruan v17 — penguatan keamanan (versi 1.4.1)

Tidak ada perubahan tampilan bagi warga, kecuali pesan baru di Jelajah saat tempat yang dikirim sudah ada.

**Yang berubah**
- **Fungsi latar dikunci.** `jalankanPembersihanAkunHarian` dan `aktifkanOtomatisasiTT2` kini hanya bisa dijalankan oleh pemicu terjadwal proyek ini atau oleh pemilik skrip dari editor. Panggilan dari luar ditolak dan dicatat di `AuditLog` sebagai `PANGGILAN_DITOLAK`.
- **Daftar nomor untuk halaman Kelola** (`getNomorPenting`, `getNomorDarurat`) kini butuh sesi Admin/Super Admin. Warga tetap melihat nomor lewat halaman Kontak seperti biasa.
- **Jelajah menolak duplikat di server** (berlaku untuk semua peran, termasuk admin). Ditolak bila tempat aktif lain:
  1. punya lokasi Google (PlaceId) yang sama, atau
  2. memuat **nomor telepon yang sama** di alamat, jam buka, atau keterangan (format 08…, +62…, 021… dianggap sama), atau
  3. **namanya sama/mirip dan titiknya < 300 m** (atau salah satunya belum punya titik).
  Nama sama di tempat jauh (cabang lain) dan titik sama dengan nama berbeda (kios lain di satu gedung) tetap boleh. Rekomendasi yang diarsipkan tidak dihitung. Warga yang ditolak mendapat tombol **Lihat tempat itu** untuk memberi ulasan di sana.
- **APK:** cadangan otomatis Android (`allowBackup`) dan lalu lintas HTTP polos dimatikan; debug WebView dimatikan. Sesi tidak ikut berpindah ke HP lain lewat cadangan Google.
- **Build otomatis kini menjalankan uji backend dan pemeriksa keamanan** (`tools/regression_check.py`). Bila ada pengamanan yang hilang, build berhenti sebelum APK dibuat.

**Langkah pasang**
1. Salin keempat berkas `gas/` ke Apps Script.
2. Deploy → Kelola deployment → Versi baru. **Tidak perlu** menjalankan `aktifkanOtomatisasiTT2` lagi; pemicu lama tetap berlaku.
3. Unggah zip ke GitHub, tunggu build hijau, lalu rilis tag `v1.4.1`.
4. Uji cepat: buka Kelola Nomor Penting sebagai admin (harus tampil), lalu coba kirim rekomendasi Jelajah yang sama dua kali (yang kedua harus ditolak).

**Cadangan wajib (dari serah terima, butir A9).** Buka Apps Script → Setelan proyek → Properti skrip, lalu simpan nilai `PIN_HASH_PEPPER` di tempat aman (mis. pengelola kata sandi), bersama berkas `RAHASIA-…` APK. Bila nilai ini hilang, semua PIN warga tidak bisa diverifikasi lagi dan harus direset.

## 10e. Pembaruan v18 (versi 1.5.0)

**Untuk warga:** Profil Saya → **Hapus akun saya** (PIN + ketik HAPUS). Halaman web permintaan hapus akun:
`https://ryuuzaki-min.github.io/Teras-Tower-2-WAP/hapus-akun.html`; kebijakan privasi:
`https://ryuuzaki-min.github.io/Teras-Tower-2-WAP/kebijakan-privasi.html`. Di Jelajah, warga lain kini melihat jenis warga
(mis. "Penyewa"), bukan nama. Versi aplikasi di kaki halaman diambil dari rilis GitHub (APK/PWA dari build, web dari rilis terbaru);
Script Property `APP_VERSION` tidak perlu diisi lagi.

**Untuk admin:** bulatan Aspirasi hanya menghitung aspirasi baru yang belum ditangani, dan hilang di semua admin begitu satu
admin menindaklanjuti (admin lain juga mendapat notifikasi "Aspirasi sudah ditangani" yang menggantikan notifikasi lama).
Halaman Notifikasi → **Riwayat notifikasi terkirim** (sheet tersembunyi `LogNotifikasi`, 2.000 baris terbaru).
Log Pengelolaan punya tab baru Kelola Jelajah, serta Akun Warga dan Keamanan & Sistem (khusus Super Admin), dengan nama aksi yang mudah dibaca.

**Penguatan:** cache 60 detik untuk Admins/SystemConfig/RefData/AppInfo (perubahan lewat aplikasi langsung berlaku; ketikan
langsung di Sheets paling lambat 60 detik). Username Super Admin tidak bisa lagi masuk sebagai admin/warga biasa, didaftarkan,
atau dijadikan Admin. ID aspirasi baru selalu teks (`A` + 9 karakter), dan pemicu harian mengisi ID kosong serta mengganti ID kembar.
Tindak lanjut aspirasi, ubah profil, ubah/hapus warga kini memakai kunci tulis. Arsip akun dan agenda tidak lagi bisa memunculkan rumus.

**Langkah pasang:** salin keempat berkas `gas/`, Deploy → versi baru, unggah zip, rilis tag `v1.5.0`. Pemicu tidak perlu dibuat ulang.

## 10f. Pembaruan v19 (versi 1.6.0)

**Fitur baru untuk warga**
- **Papan Tindak Lanjut** (Menu): perkembangan aspirasi fasilitas bersama, ringkasan bulan ini, tombol **Saya juga**. Pelapor bisa
  **Sembunyikan dari papan** di Riwayat Saya.
- **Dinding Apresiasi** (Menu), modul terpisah dari Aspirasi: langsung tampil, pengirim tampil sebagai jenis warga, maks. 5 per hari,
  bisa dihapus penulis, Admin, dan Super Admin.
- Tautan **Privasi** di kaki setiap halaman → `kebijakan-privasi.html` (GitHub Pages).

**Untuk admin**
- Kartu aspirasi di Kelola Aspirasi punya bagian **Papan Tindak Lanjut**: centang tampil, tulis judul/lokasi/catatan versi publik,
  centang konfirmasi privasi. Server menolak judul/catatan berisi nomor telepon.
- **Perlu Tindakan** kini langsung membuka dan menyorot aspirasi, permintaan reset PIN, atau usulan agenda yang dimaksud (A13).
- **Agenda (A12 tahap 1):** admin dapat notifikasi usulan baru (juga di bulatan dan Perlu Tindakan); pengusul dikabari saat
  disetujui atau ditolak (beserta catatan); usulan untuk tanggal yang sudah lewat ditolak.
- Log Pengelolaan punya tab **Papan & Apresiasi**.

**Privasi & data**
- Hapus akun: nama di aspirasi menjadi inisial, nomor WA dan unit disandikan satu arah (`enc:…`, HMAC dengan kunci rahasia proyek;
  nomor yang sama menghasilkan sandi yang sama, tetapi tidak bisa dibaca kembali).
- **Retensi otomatis** (pemicu harian): AuditLog 1 tahun, ErrorLog 60 hari, ArsipAkunDihapus 1 tahun, apresiasi terhapus 90 hari,
  username di Kepuasan 1 tahun, identitas pelapor aspirasi dianonimkan setelah 3 tahun.
- FAQ: 8 entri baru ditambahkan **sekali** ke sheet FAQ yang sudah ada oleh pemicu harian (Script Property `FAQ_V19`), tanpa menimpa isi.

**Sheet baru** (dibuat otomatis): `AspirasiDukungan` (tersembunyi), `Apresiasi`, `ApresiasiDukungan` (tersembunyi). Kolom baru di
Data Aspirasi: `Publik, JudulPublik, LokasiPublik, CatatanPublik, PublikPada, PublikOleh, DibacaPada, SelesaiPada`.

**Langkah pasang:** salin keempat berkas `gas/`, Deploy → versi baru, unggah zip, rilis tag `v1.6.0`. Pemicu tidak perlu dibuat ulang.

## 10g. Pembaruan v20 (versi 1.7.0) — agenda berulang & pengingat H-1 (A12 tahap 2–3)

**Agenda berulang (admin)**
- Form agenda di Kelola Agenda punya pilihan **Ulangi**: Tidak diulang / Setiap minggu / Setiap bulan, plus **Sampai tanggal**
  (wajib, setelah tanggal pertama, paling lama 1 tahun).
- Agenda bulanan pada tanggal 29–31 **dilewati** di bulan yang tidak punya tanggal itu (mis. 31 Januari → 31 Maret, bukan 28 Februari).
- Satu baris di sheet = satu seri. Mengubah, mengarsipkan, atau mengaktifkan kembali berlaku untuk **seluruh seri**.
- Di kalender warga dan di Kelola Agenda, agenda berulang ditandai 🔁 "Setiap minggu s.d. …".
- Kolom baru di sheet `AgendaTower2` (dibuat otomatis): `Ulang` (`mingguan`/`bulanan`/kosong) dan `UlangSampai` (yyyy-MM-dd).

**Pengingat H-1 (semua warga dan admin)**
- Setiap hari sekitar **17.00 WIB**, fungsi `kirimPengingatAgendaHarian` mengirim satu notifikasi berisi agenda aktif untuk besok
  (termasuk kejadian dari seri berulang). Satu agenda: "Besok: <judul>"; lebih dari satu: "Besok ada N agenda Tower 2".
- Tidak terkirim dua kali untuk tanggal yang sama (Script Property `AGENDA_REMINDER_LAST`). Hari tanpa agenda: tidak ada notifikasi.
- Tercatat di Log Pengelolaan sebagai **Pengingat agenda H-1**.
- Pemicunya dipasang **otomatis** oleh pemicu harian 02.00 WIB. Bila ingin langsung aktif hari ini, jalankan `aktifkanOtomatisasiTT2`
  sekali dari editor (aman diulang; pemicu tidak digandakan).

**FAQ:** 3 entri baru ditambahkan sekali ke sheet FAQ yang sudah ada (Script Property `FAQ_V20`), tanpa menimpa isi.

**Langkah pasang:** salin keempat berkas `gas/`, Deploy → Kelola deployment → versi baru, unggah zip, rilis tag `v1.7.0`.

## 10h. Pembaruan v21 (versi 1.8.0) — Cara pasang & langsung lapor

**Halaman "Cara pasang"** (`web/cara-pasang.html`, terbit di GitHub Pages bersama kebijakan privasi dan hapus akun)
- Panduan untuk warga: unduh APK dari tautan resmi, "Tetap unduh" di Chrome, "Detail lainnya → Tetap instal" di Play Protect,
  mengapa peringatan itu muncul, jangan mematikan Play Protect, dan alternatif PWA tanpa APK (Android Chrome dan iPhone Safari).
- Tautkan dari Lynk.id, selebaran, dan QR di area bersama: `https://ryuuzaki-min.github.io/Teras-Tower-2-WAP/cara-pasang.html`.
- **Sidik jari SHA-256 kunci tanda tangan** (opsional, bukan rahasia): jalankan di komputer pengelola
  `keytool -list -v -keystore terastower2.keystore -alias <alias>`, salin baris `SHA256:`, lalu isi `app.config.json` →
  `"apkSha256": "AA:BB:…"` (atau variabel `TT2_APK_SHA256` saat build). Bila kosong, bagian "Mencocokkan keaslian APK" disembunyikan.
  Jangan salin kata sandi keystore; hanya sidik jari yang boleh masuk repo.
- Screenshot popup Chrome/Play Protect belum ada (berbeda antar-merek HP). Bila ingin, tambahkan gambar ke `web/` dan sisipkan di halaman.

**Langsung ke formulir aspirasi** (target UX: ketuk ikon → langsung lapor)
- Warga bisa mengaktifkan **Menu → Profil Saya → "Langsung buka formulir aspirasi"** (tersimpan di HP itu; admin tidak terpengaruh).
  Tombol Kembali dari formulir menuju Beranda.
- Tautan `…/?aksi=lapor` membuka formulir sekali (cocok untuk QR di lobi/lift). Pada PWA yang terpasang, **tekan lama ikon** menampilkan
  pintasan **Sampaikan Aspirasi** (`shortcuts` di manifest). Belum ada pintasan ikon di APK (butuh konfigurasi native; calon pekerjaan berikutnya).

**Pasang di layar utama (PWA)**: Beranda menampilkan kartu "Pasang di layar utama" hanya di peramban HTTPS yang belum terpasang
(Chrome: tombol Pasang; iPhone Safari: petunjuk Bagikan → Tambah ke Layar Utama). Bisa ditutup ("Nanti saja"). Tidak tampil di APK atau mode web Apps Script.

**Perbaikan cache PWA:** service worker dulu menyimpan **halaman apa pun** yang dibuka di domain Pages (mis. kebijakan privasi) sebagai kerangka
aplikasi, sehingga membuka aplikasi tanpa sinyal bisa menampilkan halaman yang salah. Kini hanya akar aplikasi dan `index.html` yang ditangani.
Setelah rilis, pengguna PWA mendapat service worker baru otomatis saat membuka aplikasi.

**Perbaikan kecil:** kotak kepuasan di Beranda tidak lagi menimbulkan error bila halaman berganti sebelum data tiba.

**FAQ:** 3 entri baru bagian "Memasang aplikasi" ditambahkan sekali (Script Property `FAQ_V21`), tanpa menimpa isi.

**Langkah pasang:** salin keempat berkas `gas/`, Deploy → Kelola deployment → versi baru, unggah zip, rilis tag `v1.8.0`.
Jalankan `aktifkanOtomatisasiTT2` tidak perlu; FAQ baru masuk lewat pemicu harian 02.00 WIB.

## 10i. Pembaruan v22 (versi 1.9.0) — tautan versi HP & cakupan Tower 2

- Versi web (Apps Script dan PWA): tombol **Unduh aplikasi Android (APK)** dan **Cara pasang** di layar masuk dan Beranda. iPhone melihat petunjuk
  "Tambah ke Layar Utama". APK tidak menampilkannya.
- Penegasan "khusus Tower 2, tidak terhubung langsung ke Tenant Relation WAP" di layar masuk, formulir aspirasi, kaki halaman, FAQ (`FAQ_V22`),
  Cara pasang, kebijakan privasi, manifest, dan README.
- Perbaikan: jawaban server yang terlambat tidak lagi menimbulkan error atau menimpa halaman lain (kirim aspirasi, Kelola Jelajah).
- Cakupan: penghuni, pengunjung, pengelola, dan siapa pun yang pernah berada di Tower 2 boleh mendaftar dan memberi masukan.
- **Kontak wajib login** (`getKontakData`). APK 1.7.0 ke bawah hanya akan melihat nomor darurat kode pendek (mis. 112, 118) sampai diperbarui;
  salinan offline yang sudah tersimpan tetap terbaca saat tanpa sinyal.
- v21 (10h) belum pernah dirilis; langkah di bawah sekaligus merilisnya.

**Urutan rilis:** (1) salin 4 berkas `gas/` ke editor Apps Script lalu Deploy → Kelola deployment → versi baru; (2) unggah zip ke GitHub
(workflow membongkar, membangun, dan **langsung memperbarui PWA**); (3) buat rilis bertag `v1.9.0` untuk APK warga.

## 11. Tahap berikutnya

- Notifikasi push untuk versi iPhone/PWA (Web Push, iOS 16.4+).
- Versi App Store/TestFlight (butuh akun Apple Developer).
- Token CSS tahap 2 (blok CSS lama) dan mode gelap.

## 10j. Pembaruan v23 (versi 1.9.1) — perbaikan kalimat formulir aspirasi

- Ajakan melapor sendiri ke Tenant Relation diganti: "Segala aspirasi akan dibantu push ke para Pengelola agar lebih cepat ditindaklanjuti dan diawasi bersama." (formulir aspirasi dan FAQ).
- FAQ yang sudah terisi di sheet diperbarui otomatis (`FAQ_V23`), kecuali jawabannya sudah diubah pengurus.
- Urutan rilis: (1) salin `Code.gs` dan `JavaScript.html` ke GAS lalu terbitkan versi baru; (2) unggah zip ke GitHub; (3) buat rilis bertag `v1.9.1`.

## 10k. Pembaruan v24 (versi 1.9.2) — keamanan akun & bersih-bersih

- **Celah ditutup:** username yang ada di sheet `Admins` tidak bisa didaftarkan warga, dan akun Admin hanya bisa masuk dengan PIN di sheet `Admins`.
  Admin yang selama ini masuk memakai PIN `WargaBaru` yang berbeda perlu PIN baru dari Super Admin.
- Ganti PIN sendiri di Profil Saya (`changeMyPin`) untuk warga, Admin, dan Super Admin. Semua sesi lama dicabut.
- PIN akun Admin hanya bisa direset Super Admin.
- Akun Admin hanya bisa dihapus Super Admin, dan Admin baru dari akun warga diangkat lewat Kelola Warga (bukan Kelola Admin).
- Semua Admin dan Super Admin harus masuk ulang satu kali. Untuk mengulanginya kelak, ubah nilai `ADMIN_SESSION_SCHEMA`.
- Pemeriksaan harian akun Admin (`checkAdminAccounts_`): akun kembar, PIN berbeda, dan Admin baru dilaporkan ke Log Sistem dan HP Super Admin.
- Arsipkan deployment GAS lama. Setiap deployment aktif tetap menjalankan kode versinya sendiri di atas data yang sama.
- Percobaan login dihitung sebelum PIN diperiksa, sehingga permintaan serentak tidak melewati batas 5 kali.
- PIN berurutan/berulang ditolak. Pemilik PIN lama yang lemah tetap bisa masuk dan diajak menggantinya.
- `setupSuperAdminCredentials_` tidak lagi menghapus Script Properties lain (termasuk pepper PIN).
- Kontak offline dihapus saat keluar; membuka aplikasi tanpa sinyal tidak lagi mengeluarkan pengguna.
- Kode dan CSS yang tidak terpakai dibuang (`tools/css-tokens*.py` juga dihapus dari repo).
- Urutan rilis: (1) salin `Code.gs`, `JavaScript.html`, `Style.html` ke GAS lalu terbitkan versi baru; (2) GitHub; (3) rilis bertag `v1.9.2`.
- Bila `RegistrasiDibuka` sempat diisi `false`, kosongkan lagi setelah versi baru GAS terbit.

## 10l. Pembaruan v25 (versi 2.0.0) — Teras WAP: Tower 1–3, dua Super Admin, hak Admin

Nama aplikasi menjadi **Teras WAP**. ID aplikasi (`id.terastower2.app`), nama berkas APK, repo, dan
folder Drive sengaja tidak diganti agar pembaruan dan tautan lama tetap berfungsi.

**Tower.** Tower 1 dan 3: lantai 03–16. Tower 2: lantai 03–24. Unit 01–45. Kolom `Tower` dibuat otomatis
di `WargaBaru` dan `Data Aspirasi`, serta `Lokasi_Tower` di `Data Aspirasi`. Data lama dianggap Tower 2
dan diisi oleh pemicu harian; tidak ada yang perlu mendaftar ulang. Batasnya ada di `TOWER_FLOORS`
(Code.gs) dan `TOWER_TOP_FLOOR` (JavaScript.html). Keduanya harus sama.

**Peran.** Kolom `Peran`, `Hak`, `AksesKategori`, `AksesTower` dibuat otomatis di sheet `Admins`.
- Super Admin Pengurus: `Peran` = `Super Admin`. Boleh lebih dari satu; yang terakhir tidak bisa dicabut.
- Super Admin Teknis: akun di Script Properties. Berhak penuh sampai Super Admin Pengurus pertama diangkat.
- Admin: `Hak` berisi aspirasi, warga, informasi, kontak, konten, kepuasan. `Peran` dan `Hak` yang sama-sama
  kosong berarti Admin lama yang belum diatur, dan haknya masih penuh.

Ubah hak lewat aplikasi, bukan langsung di sheet. Perubahan langsung di sheet berlaku paling lambat 60 detik.

**Urutan setelah deploy**
1. Masuk dengan akun teknis, lalu buka Kelola Admin dan angkat Super Admin Pengurus. Sebaiknya dua orang.
2. Pengurus masuk, mengganti PIN, lalu mengatur hak tiap Admin lama.

**Fungsi server baru** yang dipanggil aplikasi wajib memakai `requireSession_(token, peran, bidang)`.
Uji `node tools/test/akses.test.cjs` mencoba semua fungsi dengan akun yang tidak berhak.

Ikon: [Lucide](https://lucide.dev), lisensi ISC.


## Memasang v2.1.0 di akun yang sekarang

1. Google Drive: buat salinan spreadsheet. Di akun lama menu cadangan belum ada sebelum v2.1 terpasang.
2. Editor Apps Script: ganti isi keempat berkas dengan isi folder `gas/`, lalu simpan.
3. **Sebelum menerapkan**, muat ulang spreadsheet dan jalankan menu **Teras WAP > Cadangkan data** sekali. Google meminta
   izin tambahan (menu spreadsheet). Kalau izin ini dilewati, web app versi baru bisa berhenti dengan pesan "perlu otorisasi".
4. Terapkan > Kelola deployment > edit deployment utama > Versi baru. Alamat `/exec` tetap.
5. Masuk sebagai warga dan admin untuk memeriksa. Bila bermasalah, pilih lagi versi sebelumnya di deployment yang sama.
6. Baru sesudah itu perbarui GitHub dan terbitkan rilis.

Kode tersimpan langsung dipakai pemicu harian (02.00 dan 17.00) walaupun belum diterapkan, jadi langkah 2 sampai 4
sebaiknya selesai di hari yang sama.

## Isi v2.2.0

- **Anggota Paguyuban** (Kartu Pengelolaan, hanya Super Admin): nama, tingkat, tower, tim, nomor WhatsApp, dan akun aplikasi. Tersimpan di sheet `Pengurus`.
  Tingkat tidak memberi hak dengan sendirinya. Hak diberikan lewat centang "Boleh mengelola aplikasi" dan tetap tersimpan di sheet `Admins`.
  Ketua Paguyuban yang akunnya terhubung otomatis menjadi satu-satunya verifikator BAST.
- **Permintaan reset PIN** hilang dari semua admin begitu PIN direset, ditutup manual, diganti sendiri, atau akunnya dihapus. Pemicu harian menutup sisa milik akun
  yang sudah tidak ada dan yang lebih tua dari 30 hari.
- **PIN tersimpan**: pemicu harian dan menu "Cadangkan data" mengubah PIN yang masih tertulis apa adanya menjadi hash. PIN warga tidak berubah.
- **Jangan kembali ke deployment sebelum v2.2** sesudah PIN diamankan: versi lama tidak mengenal format hash `hmacsha$`, sehingga sebagian warga tidak bisa masuk.
- Salinan spreadsheet yang dibuat sebelum v2.2 masih memuat PIN yang bisa dibaca. Setelah cadangan baru jadi dan aplikasi terbukti jalan, hapus salinan lama itu.

## Pindah ke email paguyuban

Syarat: v2.2.0 sudah terpasang, semua kegiatan berkas KTP/KK sudah ditutup, dan dikerjakan dari peramban komputer.
Aplikasi berhenti sejak langkah 1 sampai langkah 3, jadi pilih waktu sepi.

1. Akun lama, di spreadsheet: **Teras WAP > 1. Siapkan pindah**, isi email paguyuban. Data dicadangkan otomatis.
2. Akun paguyuban: buka tautan yang ditampilkan, pilih **Buat salinan**. Di salinan: **Teras WAP > 2. Terima pindahan**.
   Isi salinan dicocokkan per sheet, lalu foto disalin (foto yang banyak dilanjutkan otomatis).
3. Akun paguyuban: Ekstensi > Apps Script > Terapkan > Deployment baru > Aplikasi web, **Jalankan sebagai: Saya**,
   akses **Siapa saja**. Salin alamat `/exec`.
4. Akun lama: **Teras WAP > 3. Selesaikan pindah**, tempel alamat itu.
5. Masukkan alamat baru ke `app.config.json`, lalu rilis seperti biasa.

Warga tidak perlu mendaftar atau masuk ulang. Aplikasi versi lama tetap jalan karena server lama meneruskan permintaannya.
**Jangan hapus akun, skrip, atau deployment lama** sampai hampir semua warga memakai v2.1 ke atas.
Kalau macet sebelum langkah 4, jalankan **Batalkan pindah**. Bekuan yang terlupa dicairkan pemicu harian setelah 20 jam.
Setelah yakin semuanya berjalan, hapus data warga di akun lama dan folder cadangannya.
