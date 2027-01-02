// ===================================================================
// TERAS WAP (dulu Teras Tower 2) - Backend Apps Script (v25 - TOWER 1-3, DUA SUPER ADMIN, HAK ADMIN PER BIDANG; v24 - GANTI PIN SENDIRI & PENGUATAN LOGIN; v22 - TAUTAN VERSI HP & PENEGASAN CAKUPAN TOWER 2; v21 - CARA PASANG & LANGSUNG LAPOR; v20 - AGENDA BERULANG & PENGINGAT H-1; v19 - PAPAN TINDAK LANJUT, DINDING APRESIASI, RETENSI DATA, PRIVASI)
// ===================================================================

// SUPER ADMIN CREDENTIALS
// Credentials are configured once with setupSuperAdminCredentials_(username, pin)
// and stored as a salted SHA-256 hash in Script Properties. Never hardcode them here.
const PROP_SUPER_ADMIN_USERNAME = 'SUPER_ADMIN_USERNAME';
const PROP_SUPER_ADMIN_PIN_HASH = 'SUPER_ADMIN_PIN_HASH';
const PROP_SUPER_ADMIN_PIN_SALT = 'SUPER_ADMIN_PIN_SALT';
const PROP_PIN_HASH_PEPPER = 'PIN_HASH_PEPPER';
const SESSION_SCHEMA_VERSION = 'TT2-auth-hardening-v1';
// Penanda sesi pengurus. Mengubah nilainya mengeluarkan semua Admin dan Super Admin (warga tidak terpengaruh).
// v24: sesi Admin yang dibuat sebelum celah pendaftaran ditutup tidak berlaku lagi.
const ADMIN_SESSION_SCHEMA = SESSION_SCHEMA_VERSION + '/admin-v24';
function sessionSchemaFor_(role) { return role === 'resident' ? SESSION_SCHEMA_VERSION : ADMIN_SESSION_SCHEMA; }
const AUDIT_SHEET = 'AuditLog';

const SHEET_DATA = 'Data Aspirasi';
const SHEET_REFDATA = 'RefData';
const SHEET_ADMINS = 'Admins';
const SHEET_APPINFO = 'AppInfo';
const SHEET_SYSTEMCONFIG = 'SystemConfig';
const SHEET_WARGA = 'WargaBaru';
const SHEET_NOMORPENTING = 'NomorPenting';
const SHEET_NOMORDARURAT = 'NomorDarurat';
const SHEET_KEPUASAN = 'Kepuasan';
const SHEET_RESETREQUESTS = 'ResetPinRequests';
const SHEET_APPFEEDBACK = 'AppFeedback';
const SHEET_JELAJAH = 'JelajahRekomendasi';
const SHEET_JELAJAH_KATEGORI = 'JelajahKategori';
const SHEET_JELAJAH_JENIS = 'JelajahJenis';
const SHEET_JELAJAH_ULASAN = 'JelajahUlasan';
const SHEET_AGENDA = 'AgendaTower2';
const SHEET_AGENDA_PROPOSALS = 'UsulanAgenda';
// v25: lantai tiap tower. Data lama tanpa tower dianggap Tower 2 (aplikasi ini dulu khusus Tower 2).
const TOWER_FLOORS = { '1': [3, 16], '2': [3, 24], '3': [3, 16] };
const TOWER_LEGACY = '2';
const TOWER_SHARED = 'Bersama';
function normalizeTower_(value) {
  const m = String(value == null ? '' : value).trim().match(/^(?:tower\s*)?([123])$/i);
  return m ? m[1] : '';
}
function towerLabel_(tower) { return normalizeTower_(tower) ? 'Tower ' + normalizeTower_(tower) : (String(tower) === TOWER_SHARED ? 'Area bersama' : ''); }
// Tower akun warga. Kosong hanya untuk akun yang profilnya belum dilengkapi.
function wargaTower_(row) { return normalizeTower_(row.Tower) || (isProfileCompleteValue_(row.ProfileComplete) ? TOWER_LEGACY : ''); }
function aspirasiTower_(row) {
  const place = String(row.Lokasi_Tower || '').trim();
  if (place === TOWER_SHARED) return TOWER_SHARED;
  return normalizeTower_(place) || normalizeTower_(row.Tower) || TOWER_LEGACY;
}
const UNIT_SUFFIX_MIN_8O = 1;
const UNIT_SUFFIX_MAX_8O = 45;
const KATEGORI_KEPUASAN = ['Pengelola Gedung', 'Pengelola Parkir', 'Pengelola Food Court', 'Paguyuban'];
const BANNER_MAX = 5;
const ASPIRATION_PRIORITIES_8L = ['Sangat Tinggi', 'Tinggi', 'Rendah'];
const ASPIRATION_LOCATION_TYPES = ['Area umum', 'Lantai', 'Unit', 'Tidak diketahui'];
const BANNER_FOLDER = 'Teras Tower 2 - Banners';
const BANNER_CONFIG_KEY = 'BannerList';
const DRIVE_FOLDER_PROPERTY_BY_NAME = {
  'Teras Tower 2 - Bukti Pengaduan': 'FOLDER_EVIDENCE_ID',
  'Teras Tower 2 - Foto Tindak Lanjut': 'FOLDER_FOLLOWUP_ID',
  'Teras Tower 2 - Banners': 'FOLDER_BANNER_ID',
  'Teras Tower 2 - Background Images': 'FOLDER_BACKGROUND_ID',
  'Teras WAP - Berkas Kegiatan': 'FOLDER_BERKAS_ID',
  'Teras WAP - Cadangan': 'FOLDER_CADANGAN_ID'
};

// ===================================================================
// SECURITY HELPERS
// ===================================================================
function legacyHashPin_(pin, salt) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(pin) + String(salt),
    Utilities.Charset.UTF_8
  );
  return bytes.map(function (b) {
    const v = b < 0 ? b + 256 : b;
    return ('0' + v.toString(16)).slice(-2);
  }).join('');
}

function getPinHashPepper_() {
  const props = PropertiesService.getScriptProperties();
  let pepper = props.getProperty(PROP_PIN_HASH_PEPPER);
  if (pepper) return pepper;
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    pepper = props.getProperty(PROP_PIN_HASH_PEPPER);
    if (!pepper) {
      pepper = Utilities.getUuid() + Utilities.getUuid();
      props.setProperty(PROP_PIN_HASH_PEPPER, pepper);
    }
    return pepper;
  } finally { lock.releaseLock(); }
}

function hashPin_(pin, salt) {
  const bytes = Utilities.computeHmacSha256Signature(
    String(pin) + '$' + String(salt), getPinHashPepper_(), Utilities.Charset.UTF_8
  );
  return bytes.map(function (b) {
    const v = b < 0 ? b + 256 : b;
    return ('0' + v.toString(16)).slice(-2);
  }).join('');
}

const PIN_HASH_PREFIX = 'hmac256$';
const LEGACY_PIN_HASH_PREFIX = 'sha256$';
// v2.2: hash lama (tanpa kunci rahasia) yang dibungkus HMAC, menunggu pemiliknya masuk lagi.
const WRAPPED_PIN_HASH_PREFIX = 'hmacsha$';
const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCK_SECONDS = 600;
function makePinHash_(pin) { const salt = Utilities.getUuid(); return PIN_HASH_PREFIX + salt + '$' + hashPin_(pin, salt); }
function verifyStoredPin_(pin, stored) {
  const value = String(stored == null ? '' : stored);
  if (value.indexOf(PIN_HASH_PREFIX) === 0) {
    const parts = value.split('$');
    return parts.length === 3 && hashPin_(pin, parts[1]) === parts[2];
  }
  if (value.indexOf(LEGACY_PIN_HASH_PREFIX) === 0) {
    const parts = value.split('$');
    return parts.length === 3 && legacyHashPin_(pin, parts[1]) === parts[2];
  }
  if (value.indexOf(WRAPPED_PIN_HASH_PREFIX) === 0) {
    const parts = value.split('$');
    return parts.length === 3 && hashPin_(legacyHashPin_(pin, parts[1]), parts[1]) === parts[2];
  }
  return value !== '' && value === String(pin);
}
// v2.2: PIN yang masih tersimpan apa adanya di spreadsheet diubah menjadi hash, tanpa mengubah PIN-nya.
// Juga mengosongkan PIN pada baris milik akun teknis, kolom PIN ganda, dan arsip akun terhapus.
// Aman diulang.
function amankanPinTersimpan_(value) {
  const text = String(value == null ? '' : value);
  if (!text || text.indexOf(PIN_HASH_PREFIX) === 0 || text.indexOf(WRAPPED_PIN_HASH_PREFIX) === 0) return text;
  if (text.indexOf(LEGACY_PIN_HASH_PREFIX) === 0) {
    const parts = text.split('$');
    return parts.length === 3 ? WRAPPED_PIN_HASH_PREFIX + parts[1] + '$' + hashPin_(parts[2], parts[1]) : text;
  }
  // Angka yang diketik di sheet kehilangan nol di depan: 12345 berarti PIN 012345.
  const pin = /^\d{1,5}$/.test(text) ? ('000000' + text).slice(-6) : text;
  const hash = makePinHash_(pin);
  if (!verifyStoredPin_(pin, hash)) throw new Error('Pengamanan PIN gagal diperiksa.');
  return hash;
}
function rapikanPinTersimpan_() {
  // Di salinan spreadsheet kunci rahasianya berbeda; mengubah PIN di sana membuat semua PIN tidak cocok.
  if (!PropertiesService.getScriptProperties().getProperty(PROP_SUPER_ADMIN_PIN_HASH)) return { diamankan: 0, dikosongkan: 0 };
  getPinHashPepper_(); // dibuat lebih dulu bila belum ada, karena pembuatannya memakai kunci sendiri
  return withScriptLock_(rapikanPinUnlocked_);
}
function rapikanPinUnlocked_() {
  const report = { diamankan: 0, dikosongkan: 0 };
  const sama = {}; // akun yang ada di WargaBaru dan Admins harus tetap memakai hash yang sama
  [SHEET_WARGA, SHEET_ADMINS, SHEET_ACCOUNT_ARCHIVE].forEach(function (name) {
    const sheet = getSheet_(name);
    if (!sheet || sheet.getLastRow() < 2) return;
    const values = sheet.getDataRange().getValues();
    const headers = values[0].map(String), userCol = headers.indexOf('Username'), pinCol = headers.indexOf('PIN');
    headers.forEach(function (header, col) {
      if (header !== 'PIN') return;
      for (let i = 1; i < values.length; i++) {
        const old = String(values[i][col] == null ? '' : values[i][col]);
        if (!old) continue;
        const buang = name === SHEET_ACCOUNT_ARCHIVE || col !== pinCol || isReservedSuperAdminUsername_(values[i][userCol]);
        const kunci = String(values[i][userCol] || '').trim().toLowerCase() + '|' + old;
        const baru = buang ? '' : sama[kunci] || (sama[kunci] = amankanPinTersimpan_(old));
        if (baru === old) continue;
        sheet.getRange(i + 1, col + 1).setValue(baru);
        report[buang ? 'dikosongkan' : 'diamankan']++;
      }
    });
  });
  if (report.diamankan || report.dikosongkan) writeAuditLog_('AMANKAN_PIN', 'sistem', '', report.diamankan + ' PIN diubah menjadi hash, ' + report.dikosongkan + ' sisa PIN dikosongkan');
  return report;
}
function makeNumericPin_() {
  // Ambil 20 bit dari UUID dan tolak nilai di luar rentang 000000-999999
  // agar distribusi enam digit tidak bias oleh operasi modulo sederhana.
  for (let attempt = 0; attempt < 10; attempt++) {
    const hex = Utilities.getUuid().replace(/-/g, '').substring(0, 5);
    const value = parseInt(hex, 16);
    const pin = ('000000' + value).slice(-6);
    if (value < 1000000 && !isWeakPin_(pin)) return pin;
  }
  throw new Error('Generator PIN tidak dapat menghasilkan nilai aman.');
}
// Dipanggil setelah PIN terbukti benar: hash format lama diganti format terbaru di WargaBaru dan Admins sekaligus.
function upgradePlainPin_(stored, username, pin) {
  if (String(stored || '').indexOf(PIN_HASH_PREFIX) === 0) return;
  try {
    const hash = makePinHash_(pin); // di luar kunci: kunci rahasia PIN bisa dibuat di sini dan memakai kunci sendiri
    withScriptLock_(function () { writeAccountPinHash_(username, hash); });
  }
  catch (err) { writeApplicationError_('upgradePlainPin_', err, username); }
}
// v24: PIN yang polanya mudah ditebak (111111, 123456, 121212, 123123, 112233) tidak boleh dipakai.
const WEAK_PIN_MESSAGE = 'PIN ini mudah ditebak. Hindari angka berurutan atau berulang, seperti 123456 atau 112233.';
function isWeakPin_(pin) {
  const p = String(pin);
  if (/^(\d)\1{5}$|^(\d\d)\2\2$|^(\d{3})\3$|^(\d)\4(\d)\5(\d)\6$/.test(p)) return true;
  return '01234567890'.indexOf(p) >= 0 || '09876543210'.indexOf(p) >= 0;
}
// Menulis hash PIN ke semua baris akun ini (WargaBaru dan Admins) agar keduanya selalu sama.
function writeAccountPinHash_(username, pinHash) {
  const target = String(username || '').toLowerCase();
  let found = false;
  [SHEET_WARGA, SHEET_ADMINS].forEach(function (sheetName) {
    const sheet = getSheet_(sheetName);
    if (!sheet) return;
    const values = sheet.getDataRange().getValues();
    const userCol = (values[0] || []).indexOf('Username');
    const pinCol = (values[0] || []).indexOf('PIN');
    if (userCol < 0 || pinCol < 0) return;
    for (let i = 1; i < values.length; i++) {
      if (String(values[i][userCol] || '').toLowerCase() !== target) continue;
      sheet.getRange(i + 1, pinCol + 1).setValue(pinHash);
      found = true;
      break;
    }
  });
  return found;
}
// v24: percobaan dihitung SEBELUM PIN diperiksa, di dalam kunci, sehingga permintaan
// serentak tidak bisa melewati batas. Login yang berhasil menghapus hitungannya.
function reserveLoginAttempt_(username) {
  return withScriptLock_(function () {
    if (isLoginRateLimited_(username)) return false;
    recordLoginFailure_(username);
    return true;
  });
}
function loginRateKey_(username) { return 'login-fail:' + String(username || '').toLowerCase(); }
function isLoginRateLimited_(username) { return Number(CacheService.getScriptCache().get(loginRateKey_(username)) || 0) >= LOGIN_MAX_FAILURES; }
function recordLoginFailure_(username) { const cache=CacheService.getScriptCache(); const key=loginRateKey_(username); cache.put(key,String(Number(cache.get(key)||0)+1),LOGIN_LOCK_SECONDS); }
function clearLoginFailures_(username) { CacheService.getScriptCache().remove(loginRateKey_(username)); }

function setupSuperAdminCredentials_(username, pin) {
  username = String(username || '').trim();
  pin = String(pin || '').trim();
  if (!username || pin.length !== 6 || !/^\d{6}$/.test(pin)) {
    throw new Error('Username dan PIN 6 digit wajib diisi.');
  }
  if (isWeakPin_(pin)) throw new Error(WEAK_PIN_MESSAGE);
  const encodedPin = makePinHash_(pin);
  const props = PropertiesService.getScriptProperties();
  const previousUsername = props.getProperty(PROP_SUPER_ADMIN_USERNAME) || '';
  props.setProperties({
    [PROP_SUPER_ADMIN_USERNAME]: username,
    [PROP_SUPER_ADMIN_PIN_HASH]: encodedPin,
    [PROP_SUPER_ADMIN_PIN_SALT]: ''
  }); // jangan beri argumen true: itu menghapus semua Script Properties lain, termasuk pepper PIN
  if (previousUsername) bumpSessionVersion_(previousUsername);
  bumpSessionVersion_(username);
  return 'Credential Super Admin tersimpan memakai HMAC-SHA-256 bergaram. Hapus atau nonaktifkan fungsi setup setelah konfigurasi.';
}

function getSuperAdminConfig_() {
  const props = PropertiesService.getScriptProperties();
  return {
    username: props.getProperty(PROP_SUPER_ADMIN_USERNAME) || '',
    pinHash: props.getProperty(PROP_SUPER_ADMIN_PIN_HASH) || '',
    pinSalt: props.getProperty(PROP_SUPER_ADMIN_PIN_SALT) || ''
  };
}

function isReservedSuperAdminUsername_(username) {
  const su = String(getSuperAdminConfig_().username || '').trim().toLowerCase();
  return !!su && String(username || '').trim().toLowerCase() === su;
}

function verifySuperAdmin_(username, pin) {
  const config = getSuperAdminConfig_();
  if (!config.username || !config.pinHash || String(username).toLowerCase() !== config.username.toLowerCase()) return false;
  if (config.pinHash.indexOf(PIN_HASH_PREFIX) === 0) return verifyStoredPin_(pin, config.pinHash);
  // Compatibility with the prior Script Properties format (plain SHA-256 + separate salt).
  return !!config.pinSalt && legacyHashPin_(pin, config.pinSalt) === config.pinHash;
}

function sessionVersionKey_(username) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(username || '').toLowerCase(), Utilities.Charset.UTF_8);
  const digest = bytes.map(function (b) { const v = b < 0 ? b + 256 : b; return ('0' + v.toString(16)).slice(-2); }).join('');
  return 'SESSION_VERSION_' + digest;
}
function getSessionVersion_(username) {
  return Number(PropertiesService.getScriptProperties().getProperty(sessionVersionKey_(username)) || 0);
}
function bumpSessionVersion_(username) {
  if (!username) return;
  invalidateSmallSheetCache_(['admins']);
  const key = sessionVersionKey_(username);
  const props = PropertiesService.getScriptProperties();
  props.setProperty(key, String(Number(props.getProperty(key) || 0) + 1));
}

// ===================================================================
// SESI PERSISTEN (v11 — persiapan aplikasi Android/iOS)
// -------------------------------------------------------------------
// Sebelumnya sesi hanya ada di CacheService (maks. 6 jam), sehingga
// "Ingat saya" tetap meminta login ulang. Sekarang:
//   • Tanpa "Ingat saya": sesi hanya di cache, berlaku 6 jam (sama seperti dulu).
//   • Dengan "Ingat saya": sesi juga dicatat di sheet SesiAplikasi dan berlaku
//     30 hari sejak terakhir dipakai (diperpanjang otomatis, paling sering 1x/hari).
//   • Sheet hanya menyimpan HASH SHA-256 dari token, bukan tokennya. Orang yang
//     bisa membuka spreadsheet tidak bisa memakai isi sheet untuk masuk.
//   • Pencabutan sesi lama tetap memakai authVersion (bumpSessionVersion_):
//     reset PIN / cabut admin langsung membatalkan semua sesi akun tersebut.
// ===================================================================
const SHEET_SESSIONS = 'SesiAplikasi';
const SESSION_HEADERS = ['TokenHash', 'Username', 'Role', 'AuthVersion', 'SchemaVersion', 'CreatedAt', 'ExpiresAt', 'LastSeenAt'];
const SESSION_CACHE_SECONDS = 21600;                    // batas maksimum CacheService (6 jam)
const SESSION_SHORT_MS = SESSION_CACHE_SECONDS * 1000;  // sesi tanpa "Ingat saya"
const SESSION_LONG_MS = 30 * 24 * 60 * 60 * 1000;       // sesi "Ingat saya": 30 hari
const SESSION_TOUCH_MS = 24 * 60 * 60 * 1000;           // perpanjang masa berlaku paling sering 1x/hari

function sessionTokenHash_(token) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'tt2-session:' + String(token || ''), Utilities.Charset.UTF_8);
  return bytes.map(function (b) { const v = b < 0 ? b + 256 : b; return ('0' + v.toString(16)).slice(-2); }).join('');
}

function getSessionSheet_(createIfMissing) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_SESSIONS);
  if (!sheet && createIfMissing) {
    sheet = ss.insertSheet(SHEET_SESSIONS);
    sheet.getRange(1, 1, 1, SESSION_HEADERS.length).setValues([SESSION_HEADERS]);
    sheet.setFrozenRows(1);
    try { sheet.hideSheet(); } catch (ignore) {}
  }
  return sheet;
}

// Mencari baris sesi berdasarkan hash token. Mengembalikan { rowNumber, values } atau null.
function findPersistentSessionRow_(sheet, tokenHash) {
  if (!sheet || sheet.getLastRow() < 2) return null;
  const cell = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).createTextFinder(tokenHash).matchEntireCell(true).findNext();
  if (!cell) return null;
  const rowNumber = cell.getRow();
  return { rowNumber: rowNumber, values: sheet.getRange(rowNumber, 1, 1, SESSION_HEADERS.length).getValues()[0] };
}

// Menghapus sesi persisten yang sudah lewat masa berlakunya. Dipanggil sesekali saat login.
function pruneExpiredSessions_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return;
  const now = Date.now();
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, SESSION_HEADERS.length).getValues();
  for (let i = values.length - 1; i >= 0; i--) {
    const expires = new Date(values[i][6]).getTime();
    if (!expires || expires < now) sheet.deleteRow(i + 2);
  }
}

function createSessionUser_(user, remember) {
  const token = Utilities.getUuid() + Utilities.getUuid();
  const now = Date.now();
  const persistent = remember === true;
  const session = {
    username: user.username,
    role: user.isSuperAdmin_ ? 'super_admin' : (user.isAdmin ? 'admin' : 'resident'),
    authVersion: getSessionVersion_(user.username),
    schemaVersion: sessionSchemaFor_(user.isSuperAdmin_ ? 'super_admin' : (user.isAdmin ? 'admin' : 'resident')),
    createdAt: new Date(now).toISOString(),
    expiresAt: now + (persistent ? SESSION_LONG_MS : SESSION_SHORT_MS),
    persistent: persistent
  };
  CacheService.getScriptCache().put('session:' + token, JSON.stringify(session), SESSION_CACHE_SECONDS);
  if (persistent) {
    try {
      withScriptLock_(function () {
        const sheet = getSessionSheet_(true);
        sheet.appendRow([sessionTokenHash_(token), sheetText_(session.username), session.role, session.authVersion,
          session.schemaVersion, new Date(now), new Date(session.expiresAt), new Date(now)]);
        if (Math.random() < 0.1) pruneExpiredSessions_(sheet);
      });
    } catch (err) {
      // Sesi tetap berlaku 6 jam lewat cache walaupun pencatatan sheet gagal.
      writeApplicationError_('createSessionUser_', err, session.username);
      session.persistent = false;
      session.expiresAt = now + SESSION_SHORT_MS;
      CacheService.getScriptCache().put('session:' + token, JSON.stringify(session), SESSION_CACHE_SECONDS);
    }
  }
  user.sessionToken = token;
  user.sessionExpiresAt = session.expiresAt;
  user.sessionPersistent = session.persistent;
  // Public flags are kept for the frontend; the server-side role remains authoritative.
  const effective = session.role === 'resident' ? 'resident' : accountRole_(session.username);
  user.isAdmin = effective !== 'resident';
  user.isSuperAdmin = effective === 'super_admin';
  user.akses = accessForClient_({ role: effective, akses: effective === 'admin' ? adminAccessOf_(session.username) : null, akunTeknis: session.role === 'super_admin' });
  return user;
}

// Dipanggil saat sesi tidak ada di cache: cari di sheet, perpanjang bila perlu,
// lalu simpan lagi ke cache supaya permintaan berikutnya tidak membaca sheet.
function loadPersistentSession_(token) {
  const sheet = getSessionSheet_(false);
  if (!sheet) return null;
  const tokenHash = sessionTokenHash_(token);
  const found = findPersistentSessionRow_(sheet, tokenHash);
  if (!found) return null;
  const row = found.values;
  const now = Date.now();
  let expiresAt = new Date(row[6]).getTime();
  const lastSeen = new Date(row[7]).getTime() || 0;
  // Jangan memakai withScriptLock_ di sini: requireSession_ bisa dipanggil dari
  // dalam callback yang sudah memegang kunci, dan kunci Apps Script tidak bersarang.
  // Baris kedaluwarsa dibersihkan oleh pruneExpiredSessions_ saat login berikutnya.
  if (!expiresAt || expiresAt < now) return null;
  if (now - lastSeen > SESSION_TOUCH_MS) {
    expiresAt = now + SESSION_LONG_MS;
    try { sheet.getRange(found.rowNumber, 7, 1, 2).setValues([[new Date(expiresAt), new Date(now)]]); } catch (ignore) {}
  }
  const session = {
    username: String(row[1] || ''),
    role: String(row[2] || ''),
    authVersion: Number(row[3] || 0),
    schemaVersion: String(row[4] || ''),
    createdAt: new Date(row[5]).toISOString(),
    expiresAt: expiresAt,
    persistent: true
  };
  const ttl = Math.max(60, Math.min(SESSION_CACHE_SECONDS, Math.floor((expiresAt - now) / 1000)));
  CacheService.getScriptCache().put('session:' + String(token), JSON.stringify(session), ttl);
  return session;
}

// ===================================================================
// v25 — PERAN DAN HAK AKSES
// -------------------------------------------------------------------
// • super_admin : Super Admin Pengurus. Semua kerja harian dan mengatur Admin.
//                 Tercatat di sheet Admins dengan kolom Peran = "Super Admin".
// • teknis      : Super Admin Teknis, yaitu akun di Script Properties. Hanya log galat,
//                 penyimpanan, tampilan, masukan aplikasi, dan memulihkan Super Admin Pengurus.
//                 SEBELUM ada Super Admin Pengurus, akun ini tetap berhak penuh (super_admin).
// • admin       : sesuai kolom Hak, AksesKategori, dan AksesTower di sheet Admins.
//                 Peran dan Hak sama-sama kosong = Admin lama yang belum diatur: hak penuh.
// • resident    : warga.
// Peran dihitung ulang di setiap permintaan, jadi perubahan langsung berlaku tanpa masuk ulang.
// ===================================================================
const SEMUA_PERAN = ['resident', 'admin', 'super_admin', 'teknis'];
const ADMIN_PERMISSIONS = {
  aspirasi: 'Aspirasi', warga: 'Data Warga', informasi: 'Informasi', kontak: 'Kontak', konten: 'Konten', kepuasan: 'Kepuasan'
};
const PERAN_SUPER = 'Super Admin';
const ADMIN_ACCESS_COLUMNS = ['Peran', 'Hak', 'AksesKategori', 'AksesTower'];

function readAdminAccess_(row) {
  const split = function (value, separator) { return String(value == null ? '' : value).split(separator).map(function (v) { return v.trim(); }).filter(Boolean); };
  const peran = String(row.Peran || '').trim();
  const hakText = String(row.Hak || '').trim();
  const hak = split(hakText, ',').filter(function (key) { return Object.prototype.hasOwnProperty.call(ADMIN_PERMISSIONS, key); });
  const towerText = String(row.AksesTower == null ? '' : row.AksesTower).trim();
  const kategori = split(row.AksesKategori, '|');
  return {
    super: peran === PERAN_SUPER,
    hak: !peran && !hakText ? null : hak,               // null = semua bidang (Admin lama)
    kategori: kategori.length ? kategori : null,        // null = semua kategori
    tower: towerText ? split(towerText, ',').map(normalizeTower_).filter(Boolean) : null // null = semua tower
  };
}
function getAdminAccessMapCached_() {
  return getCachedJson_('admins', function () {
    const map = {};
    if (!getSheet_(SHEET_ADMINS)) return map;
    getSheetData_(SHEET_ADMINS).forEach(function (row) {
      const name = String(row.Username || '').trim().toLowerCase();
      if (name && !map[name]) map[name] = readAdminAccess_(row);
    });
    return map;
  });
}
function adminAccessOf_(username) {
  const map = getAdminAccessMapCached_();
  const name = String(username || '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(map, name) ? map[name] : null;
}
function pengurusSuperNames_() {
  const map = getAdminAccessMapCached_();
  return Object.keys(map).filter(function (name) { return map[name].super && !isSuperAdmin_(name); });
}
// Peran akun pengurus saat ini, di luar sesi (mis. untuk penerima notifikasi).
function accountRole_(username) {
  if (isSuperAdmin_(String(username || ''))) return pengurusSuperNames_().length ? 'teknis' : 'super_admin';
  const access = adminAccessOf_(username);
  return access ? (access.super ? 'super_admin' : 'admin') : 'resident';
}
function accessAllows_(role, access, permission) {
  if (role === 'super_admin') return true;
  return role === 'admin' && !!access && (access.hak === null || access.hak.indexOf(permission) >= 0);
}
function accessCoversTower_(role, access, tower) {
  if (role === 'super_admin' || !access || access.tower === null || !tower || tower === TOWER_SHARED) return true;
  return access.tower.indexOf(tower) >= 0;
}
function accessCoversAspirasi_(role, access, tower, kategori) {
  if (!accessAllows_(role, access, 'aspirasi') || !accessCoversTower_(role, access, tower)) return false;
  return role === 'super_admin' || access.kategori === null || access.kategori.indexOf(String(kategori || '')) >= 0;
}
function can_(session, permission) { return accessAllows_(session.role, session.akses, permission); }
function aspirasiInScope_(session, row) { return accessCoversAspirasi_(session.role, session.akses, aspirasiTower_(row), row.Kategori); }
function wargaInScope_(session, row) { return can_(session, 'warga') && accessCoversTower_(session.role, session.akses, wargaTower_(row)); }
function findWargaRow_(username) {
  const name = String(username || '').trim().toLowerCase();
  return getSheetData_(SHEET_WARGA).find(function (row) { return String(row.Username || '').trim().toLowerCase() === name; }) || null;
}
// Ringkasan hak untuk tampilan. Server tetap memeriksa sendiri di setiap permintaan.
function accessForClient_(session) {
  const limited = session.role === 'admin' ? session.akses : null;
  return {
    role: session.role,
    hak: session.role === 'super_admin' ? Object.keys(ADMIN_PERMISSIONS) : Object.keys(ADMIN_PERMISSIONS).filter(function (key) { return can_(session, key); }),
    kategori: limited ? limited.kategori : null,
    tower: limited ? limited.tower : null,
    akunTeknis: session.akunTeknis === true
  };
}

// Penolakan yang wajar (sesi habis, di luar hak, aplikasi sedang dipindah), bukan kerusakan server:
// pesannya diteruskan apa adanya ke pengguna dan tidak dicatat di Log Sistem.
function galatAkses_(message) { const err = new Error(message); err.akses = true; return err; }

// permission: kunci ADMIN_PERMISSIONS yang wajib dimiliki bila pemanggilnya Admin.
function requireSession_(token, roles, permission) {
  tolakBilaPindah_();
  if (!token) throw galatAkses_('Sesi tidak ditemukan. Silakan login kembali.');
  const raw = CacheService.getScriptCache().get('session:' + String(token));
  let session = raw ? JSON.parse(raw) : loadPersistentSession_(token);
  if (session && session.expiresAt && Number(session.expiresAt) < Date.now()) session = null;
  if (!session) throw galatAkses_('Sesi kedaluwarsa. Silakan login kembali.');
  if (session.schemaVersion !== sessionSchemaFor_(session.role)) throw galatAkses_('Sesi lama tidak lagi berlaku. Silakan login kembali.');
  if (Number(session.authVersion || 0) !== getSessionVersion_(session.username)) throw galatAkses_('Sesi telah dicabut. Silakan login kembali.');
  const baseRole = session.role;
  session = Object.assign({}, session, { baseRole: baseRole, akunTeknis: baseRole === 'super_admin', akses: null });
  if (baseRole === 'super_admin') {
    if (!isSuperAdmin_(session.username)) throw galatAkses_('Hak Admin sudah dicabut. Silakan login kembali.');
    session.role = accountRole_(session.username);
  } else if (baseRole === 'admin') {
    session.akses = adminAccessOf_(session.username);
    if (!session.akses) throw galatAkses_('Hak Admin sudah dicabut. Silakan login kembali.');
    if (session.akses.super) session.role = 'super_admin';
  }
  // Daftar peran "teknis" juga menerima akun teknis yang masih berhak penuh.
  const allowed = !roles || roles.indexOf(session.role) >= 0 || (session.akunTeknis && roles.indexOf('teknis') >= 0);
  if (!allowed) throw galatAkses_('Anda tidak memiliki akses.');
  if (permission && session.role === 'admin' && !can_(session, permission)) throw galatAkses_('Bagian ini di luar bidang yang diberikan kepada Anda.');
  return session;
}

function logoutSession(token) {
  if (!token) return { success: true };
  CacheService.getScriptCache().remove('session:' + String(token));
  try {
    const sheet = getSessionSheet_(false);
    if (sheet) withScriptLock_(function () {
      const found = findPersistentSessionRow_(sheet, sessionTokenHash_(token));
      if (found) sheet.deleteRow(found.rowNumber);
    });
  } catch (err) { writeApplicationError_('logoutSession', err, ''); }
  return { success: true };
}

function validateSession(token) {
  tolakBilaPindah_(); // di luar try: pindahan bukan alasan mengeluarkan warga dari akunnya
  try {
    const session = requireSession_(token, SEMUA_PERAN);
    return { valid: true, username: session.username, role: session.role, akses: accessForClient_(session) };
  } catch (err) {
    return { valid: false };
  }
}

function validateString_(value, name, min, max) {
  const text = String(value == null ? '' : value).trim();
  if (text.length < min || text.length > max) throw new Error(name + ' harus ' + min + '-' + max + ' karakter.');
  return text;
}

// WhatsApp is stored as a phone number, not hashed. Accept common Indonesian
// entry formats and return canonical digits for validation/storage.
function normalizeWhatsAppNumber_(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw || /[•●*xX]/.test(raw) || !/^\+?[0-9\s().-]+$/.test(raw)) return '';
  let digits = raw.replace(/\D/g, '');
  if (digits.indexOf('00') === 0) digits = digits.substring(2);
  if (digits.indexOf('0') === 0) digits = '62' + digits.substring(1);
  else if (digits.indexOf('62') !== 0 && digits.indexOf('8') === 0) digits = '62' + digits;
  return /^62[0-9]{8,11}$/.test(digits) ? digits : '';
}

// Prefix apostrophe for strings that Google Sheets could parse as formulas.
// The apostrophe is a text marker in Sheets and prevents execution of formulas
// submitted through forms while preserving the displayed text.
function sheetText_(value) {
  const text = String(value == null ? '' : value);
  return /^[\u0000-\u0020]*[=+\-@]/.test(text) ? "'" + text : text;
}

// v18 (A8): untuk nilai yang DIBACA dari sheet lalu ditulis ulang. getValues() tidak
// mengembalikan apostrof pelindung, jadi teks harus dilindungi lagi; angka/tanggal dibiarkan.
function sheetTextKeep_(value) {
  return typeof value === 'string' ? sheetText_(value) : value;
}

function floorOptions8O_(tower) {
  const range = TOWER_FLOORS[normalizeTower_(tower) || TOWER_LEGACY];
  const values = [];
  for (let i = range[0]; i <= range[1]; i++) values.push(('0' + i).slice(-2));
  return values;
}
function unitSuffixOptions8O_() {
  const values = [];
  for (let i = UNIT_SUFFIX_MIN_8O; i <= UNIT_SUFFIX_MAX_8O; i++) values.push(('0' + i).slice(-2));
  return values;
}
function normalizeFloorUnit8O_(floorValue, unitValue, statusWisma, towerValue) {
  const tower = normalizeTower_(towerValue) || TOWER_LEGACY;
  const floorMin = TOWER_FLOORS[tower][0], floorMax = TOWER_FLOORS[tower][1];
  const floorError = 'Lantai Tower ' + tower + ' harus 03–' + floorMax + '.';
  const rawFloor = String(floorValue == null ? '' : floorValue).trim();
  const rawUnit = String(unitValue == null ? '' : unitValue).trim();
  if (!rawFloor && !rawUnit) {
    if (statusWisma === 'Penghuni BAST') return { ok: false, reason: 'Lantai dan unit kosong untuk Penghuni BAST.' };
    return { ok: true, floor: '', suffix: '', unit: '', inferred: false };
  }
  let floor = rawFloor.replace(/^0+/, '') ? parseInt(rawFloor, 10) : 0;
  let floorText = '';
  if (floor >= floorMin && floor <= floorMax && /^\d{1,2}$/.test(rawFloor)) floorText = ('0' + floor).slice(-2);
  if (rawFloor && !floorText) return { ok: false, reason: floorError };
  const unitDigits = rawUnit.replace(/[-/\s]/g, '');
  if (!/^\d{1,4}$/.test(unitDigits)) return { ok: false, reason: 'Format unit bukan angka 1–4 digit.' };
  let suffixText = '';
  let inferred = false;
  if (unitDigits.length === 4) {
    const unitFloor = unitDigits.substring(0, 2);
    const unitSuffix = parseInt(unitDigits.substring(2), 10);
    if (unitSuffix < UNIT_SUFFIX_MIN_8O || unitSuffix > UNIT_SUFFIX_MAX_8O) return { ok: false, reason: 'Nomor unit harus berakhiran 01–45.' };
    if (!floorText) { floorText = unitFloor; inferred = true; }
    if (unitFloor !== floorText) return { ok: false, reason: 'Awalan unit tidak sama dengan nomor lantai.' };
    suffixText = ('0' + unitSuffix).slice(-2);
  } else if (unitDigits.length === 3) {
    const unitFloor = ('0' + unitDigits.substring(0, 1)).slice(-2);
    const unitSuffix = parseInt(unitDigits.substring(1), 10);
    if (unitSuffix < UNIT_SUFFIX_MIN_8O || unitSuffix > UNIT_SUFFIX_MAX_8O) return { ok: false, reason: 'Nomor unit harus berakhiran 01–45.' };
    if (!floorText) { floorText = unitFloor; inferred = true; }
    if (unitFloor !== floorText) return { ok: false, reason: 'Awalan unit tidak sama dengan nomor lantai.' };
    suffixText = ('0' + unitSuffix).slice(-2);
  } else {
    if (!floorText) return { ok: false, reason: 'Lantai wajib diisi untuk unit dua digit.' };
    const suffix = parseInt(unitDigits, 10);
    if (suffix < UNIT_SUFFIX_MIN_8O || suffix > UNIT_SUFFIX_MAX_8O) return { ok: false, reason: 'Nomor unit harus 01–45.' };
    suffixText = ('0' + suffix).slice(-2);
  }
  const floorNumber = parseInt(floorText, 10);
  if (floorNumber < floorMin || floorNumber > floorMax) return { ok: false, reason: floorError };
  return { ok: true, floor: floorText, suffix: suffixText, unit: floorText + suffixText, inferred: inferred || rawUnit.length !== 4 || rawUnit !== floorText + suffixText };
}
function validateFloorUnit8O_(statusWisma, floorValue, unitValue, tower) {
  const floor = String(floorValue == null ? '' : floorValue).trim();
  const unit = String(unitValue == null ? '' : unitValue).trim();
  if (statusWisma !== 'Penghuni BAST' && (floor || unit)) throw new Error('Lantai dan unit hanya diisi untuk Penghuni BAST.');
  const normalized = normalizeFloorUnit8O_(floor, unit, statusWisma, tower);
  if (!normalized.ok) throw new Error(normalized.reason);
  return normalized;
}
function getFloorUnitAnomaly8O_(row) {
  if (!String(row.Status_Wisma || '').trim()) return { normalized: { ok: false }, reason: 'Status di Wisma kosong.' };
  const normalized = normalizeFloorUnit8O_(row.Lantai, row.Unit, row.Status_Wisma, row.Tower);
  if (!normalized.ok) return { normalized: normalized, reason: normalized.reason };
  return { normalized: normalized, reason: '' };
}

function validateImageSignature_(fileObj) {
  const mime = String(fileObj.mimeType || '').toLowerCase();
  const bytes = Utilities.base64Decode(String(fileObj.base64 || '').replace(/^data:[^,]+,/, ''));
  const startsWith = function (sig) {
    return sig.every(function (value, index) { return (bytes[index] & 0xFF) === value; });
  };
  let valid = false;
  if (mime === 'image/jpeg') valid = startsWith([0xFF, 0xD8, 0xFF]);
  else if (mime === 'image/png') valid = startsWith([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  else if (mime === 'image/webp') {
    valid = startsWith([0x52, 0x49, 0x46, 0x46]) &&
      (bytes[8] & 0xFF) === 0x57 && (bytes[9] & 0xFF) === 0x45 && (bytes[10] & 0xFF) === 0x42 && (bytes[11] & 0xFF) === 0x50;
  }
  if (!valid) throw new Error('Isi file tidak cocok dengan tipe gambar yang diklaim.');
}

function validateFilePayload_(fileObj, required) {
  if (!fileObj) {
    if (required) throw new Error('File bukti wajib diisi.');
    return;
  }
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (allowed.indexOf(String(fileObj.mimeType || '').toLowerCase()) < 0) throw new Error('Bukti harus berupa JPG, PNG, atau WebP.');
  if (!fileObj.base64 || String(fileObj.base64).length > 7 * 1024 * 1024) throw new Error('Ukuran bukti terlalu besar atau tidak valid. Maksimal sekitar 5 MB.');
  validateString_(fileObj.fileName, 'Nama file', 1, 120);
  validateImageSignature_(fileObj);
}

// v12: notifikasi yang diantrekan di dalam kunci (queuePush_) dikirim SETELAH
// kunci dilepas, supaya permintaan HTTP ke Firebase tidak menahan warga lain.
let SCRIPT_LOCK_DEPTH_ = 0;
function withScriptLock_(callback) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try { tolakBilaPindah_(); } catch (err) { lock.releaseLock(); throw err; }
  SCRIPT_LOCK_DEPTH_++;
  try { return callback(); } finally {
    SCRIPT_LOCK_DEPTH_--;
    lock.releaseLock();
    if (SCRIPT_LOCK_DEPTH_ === 0) flushPushQueue_();
  }
}

function writeAuditLog_(action, actor, target, detail) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(AUDIT_SHEET);
    if (!sheet) {
      sheet = ss.insertSheet(AUDIT_SHEET);
      sheet.appendRow(['Timestamp', 'Action', 'Actor', 'Target', 'Detail']);
    }
    sheet.appendRow([new Date(), sheetText_(action), sheetText_(actor), sheetText_(target), sheetText_(String(detail || '').substring(0, 2000))]);
  } catch (err) {
    console.error('Audit log gagal: ' + err.message);
  }
}

function getManagementLog(sessionToken, category) {
  const session = requireSession_(sessionToken, ['admin', 'super_admin', 'teknis']);
  if (session.role === 'admin' && !isAdminUsername_(session.username)) return { authorized: false, data: [] };
  const categories = {
    warga: ['UPDATE_WARGA', 'DELETE_WARGA', 'ACTIVATE_ADMIN', 'DEACTIVATE_ADMIN'],
    pin: ['RESET_PIN', 'REQUEST_RESET_PIN', 'PROCESS_RESET_PIN', 'CHANGE_OWN_PIN', 'CHANGE_OWN_PIN_FAILED'],
    aspirasi: ['SUBMIT_ASPIRASI', 'UPDATE_TINDAK_LANJUT'],
    kepuasan: ['UPDATE_KEPUASAN'],
    agenda: ['SUBMIT_AGENDA_PROPOSAL', 'APPROVE_AGENDA_PROPOSAL', 'REJECT_AGENDA_PROPOSAL', 'CREATE_TOWER_AGENDA', 'UPDATE_TOWER_AGENDA', 'ARCHIVE_TOWER_AGENDA', 'RESTORE_TOWER_AGENDA'],
    nomorPenting: ['UPDATE_NOMOR_PENTING'],
    nomorDarurat: ['UPDATE_NOMOR_DARURAT'],
    admin: ['ADD_ADMIN', 'REMOVE_ADMIN', 'UPDATE_ADMIN_ACCESS', 'UPDATE_ADMIN_PROFILE', 'UPDATE_SUPER_ADMIN_PROFILE', 'SIMPAN_PENGURUS', 'HAPUS_PENGURUS', 'SET_KETUA_VERIFIKATOR'],
    aplikasi: ['UPDATE_THEME', 'UPDATE_BANNERS', 'UPDATE_APP_FEEDBACK', 'KIRIM_PENGUMUMAN', 'RILIS_APK'],
    faq: ['ADD_FAQ', 'UPDATE_FAQ', 'DELETE_FAQ', 'MOVE_FAQ'],
    // v18: kategori yang sebelumnya tidak tampil di tab mana pun.
    jelajah: ['SUBMIT_JELAJAH_RECOMMENDATION', 'UPDATE_JELAJAH_RECOMMENDATION', 'VERIFY_JELAJAH_RECOMMENDATION', 'UPSERT_JELAJAH_REVIEW',
      'MODERATE_JELAJAH_COMMENT', 'REPORT_JELAJAH', 'RESOLVE_JELAJAH_REPORT', 'ADD_JELAJAH_CATEGORY', 'UPDATE_JELAJAH_CATEGORY',
      'ADD_JELAJAH_TYPE', 'UPDATE_JELAJAH_TYPE', 'SET_TOWER_LOCATION', 'FILL_JELAJAH_COORDINATES', 'HIDE_JELAJAH_RECOMMENDATION', 'RESTORE_JELAJAH_RECOMMENDATION'],
    papan: ['PUBLISH_ASPIRASI', 'UNPUBLISH_ASPIRASI', 'SUBMIT_APRESIASI', 'DELETE_APRESIASI'],
    akun: ['REGISTER', 'CLEANUP_HAPUS_AKUN', 'CLEANUP_UJI', 'DELETE_OWN_ACCOUNT', 'DELETE_OWN_ACCOUNT_FAILED'],
    logSystem: ['LOGIN_FAILED', 'MARK_ERROR_LOG_SEEN', 'PANGGILAN_DITOLAK', 'LAPORAN_RILIS_DITOLAK', 'PERBAIKI_ID_ASPIRASI', 'RETENSI_DATA', 'PENGINGAT_AGENDA', 'AMANKAN_PIN']
  };
  // Kategori yang hanya untuk Super Admin (berisi aktivitas pihak lain/sistem).
  const superOnly = { admin: true, aplikasi: true, akun: true, logSystem: true };
  // Akun teknis hanya melihat catatan sistem dan perubahan Super Admin, bukan kegiatan pengelolaan warga.
  const teknisOnly = { logSystem: true, aplikasi: true };
  if (session.role === 'teknis' && !teknisOnly[category]) return { authorized: false, data: [] };
  if (session.role === 'admin' && superOnly[category]) return { authorized: false, data: [] };
  const allowed = categories[category] || Object.keys(categories).reduce(function (all, key) { return all.concat(categories[key]); }, []);
  const sheet = getSheet_(AUDIT_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return { authorized: true, data: [] };
  // v18 (A7): baca paling banyak MANAGEMENT_LOG_SCAN_ROWS baris terakhir, bukan seluruh log.
  const lastRow = sheet.getLastRow();
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  const startRow = Math.max(2, lastRow - MANAGEMENT_LOG_SCAN_ROWS + 1);
  const values = sheet.getRange(startRow, 1, lastRow - startRow + 1, headers.length).getValues();
  const col = {}; headers.forEach(function (h, i) { col[h] = i; });
  const me = String(session.username || '').toLowerCase();
  const rows = [];
  for (let i = values.length - 1; i >= 0 && rows.length < 300; i--) {
    const row = values[i];
    const action = String(row[col.Action] || '');
    if (allowed.indexOf(action) < 0) continue;
    if (session.role === 'admin' && String(row[col.Actor] || '').toLowerCase() !== me) continue;
    rows.push({ timestamp: formatTanggal_(row[col.Timestamp]), action: action, actor: row[col.Actor] || '', target: row[col.Target] || '', detail: row[col.Detail] || '' });
  }
  return { authorized: true, data: rows };
}
const MANAGEMENT_LOG_SCAN_ROWS = 5000;

function writeApplicationError_(area, err, actor) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName('ErrorLog');
    pruneErrorLog_(sheet);
    if (!sheet) {
      sheet = ss.insertSheet('ErrorLog');
      sheet.appendRow(['Timestamp', 'Area', 'Actor', 'Message']);
    }
    const raw = err && err.message ? err.message : String(err || 'Unknown error');
    const message = raw.replace(/sessionToken[^,\s]*/gi, 'sessionToken=[redacted]').replace(/pin\s*[:=]\s*\d+/gi, 'PIN=[redacted]').substring(0, 500);
    sheet.appendRow([new Date(), sheetText_(area || 'unknown'), sheetText_(String(actor || '').substring(0, 100)), sheetText_(message)]);
  } catch (logErr) {
    console.error('Error log gagal: ' + logErr.message);
  }
}
const ERROR_LOG_RETENTION_DAYS = 60;
function pruneErrorLog_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return;
  const cutoff = new Date().getTime() - ERROR_LOG_RETENTION_DAYS * 86400000;
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.max(4, sheet.getLastColumn())).getValues();
  for (let i = values.length - 1; i >= 0; i--) {
    const stamp = notificationDate_(values[i][0]);
    if (stamp > 0 && stamp < cutoff) sheet.deleteRow(i + 2);
  }
}
function getErrorLogSummary(sessionToken, periodDays) {
  const session = requireSession_(sessionToken, ['teknis']);
  const sheet = getSheet_('ErrorLog');
  if (!sheet) return { total: 0, last24: 0, last7: 0, last30: 0, unread: 0, rows: [], retentionDays: ERROR_LOG_RETENTION_DAYS };
  pruneErrorLog_(sheet);
  const rows = getSheetData_('ErrorLog');
  const now = new Date().getTime();
  const lastSeen = getNotificationLastSeen_(session.username, 'errorLog');
  const days = Math.max(1, Math.min(Number(periodDays) || 30, ERROR_LOG_RETENTION_DAYS));
  const filtered = rows.filter(function (row) { return now - notificationDate_(row.Timestamp) <= days * 86400000; });
  return {
    total: filtered.length,
    last24: rows.filter(function (row) { return now - notificationDate_(row.Timestamp) <= 86400000; }).length,
    last7: rows.filter(function (row) { return now - notificationDate_(row.Timestamp) <= 7 * 86400000; }).length,
    last30: rows.filter(function (row) { return now - notificationDate_(row.Timestamp) <= 30 * 86400000; }).length,
    unread: lastSeen === null ? 0 : rows.filter(function (row) { return notificationDate_(row.Timestamp) > lastSeen; }).length,
    retentionDays: ERROR_LOG_RETENTION_DAYS,
    rows: filtered.slice(-100).reverse().map(function (row) {
      return { timestamp: formatTanggal_(row.Timestamp), area: String(row.Area || ''), actor: String(row.Actor || ''), message: String(row.Message || '').substring(0, 500) };
    })
  };
}
function markErrorLogSeen(sessionToken) {
  const session = requireSession_(sessionToken, ['teknis']);
  setNotificationLastSeen_(session.username, 'errorLog');
  return { success: true };
}
// v15: Google Sheets membatasi 10 juta sel per berkas (termasuk baris/kolom kosong
// yang sudah dibuat). Hitungan memakai ukuran grid tiap sheet.
const SPREADSHEET_CELL_LIMIT = 10000000;
function getSpreadsheetCapacity_() {
  const sheets = SpreadsheetApp.getActiveSpreadsheet().getSheets();
  let used = 0, largest = '', largestCells = 0;
  const list = sheets.map(function (sheet) {
    const maxRows = sheet.getMaxRows(), maxCols = sheet.getMaxColumns();
    const cells = maxRows * maxCols;
    used += cells;
    if (cells > largestCells) { largestCells = cells; largest = sheet.getName(); }
    return { name: sheet.getName(), dataRows: Math.max(sheet.getLastRow() - 1, 0), maxRows: maxRows, columns: maxCols, cells: cells, emptyRows: Math.max(maxRows - sheet.getLastRow(), 0) };
  });
  const free = Math.max(SPREADSHEET_CELL_LIMIT - used, 0);
  // Perkiraan baris baru yang masih muat: baris kosong yang sudah ada + sisa sel dibagi jumlah kolom sheet.
  list.forEach(function (item) { item.rowsAvailable = item.emptyRows + Math.floor(free / Math.max(item.columns, 1)); });
  list.sort(function (a, b) { return b.cells - a.cells; });
  const percent = Math.round(used / SPREADSHEET_CELL_LIMIT * 1000) / 10;
  return { usedCells: used, limitCells: SPREADSHEET_CELL_LIMIT, freeCells: free, percent: percent, largest: largest, largestCells: largestCells, sheets: list,
    level: percent >= 90 ? 'kritis' : (percent >= 75 ? 'waspada' : 'ok') };
}
// Halaman Kelola Aplikasi > Penyimpanan Data (Super Admin).
function getStorageInfo(sessionToken) {
  requireSession_(sessionToken, ['teknis']);
  const cap = getSpreadsheetCapacity_();
  try { CacheService.getScriptCache().put('sheet-capacity-v1', JSON.stringify(cap), 21600); } catch (ignore) {}
  cap.checkedAt = formatTanggal_(new Date());
  return cap;
}
function getSpreadsheetCapacityCached_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('sheet-capacity-v1');
  if (cached) { try { return JSON.parse(cached); } catch (ignore) {} }
  const value = getSpreadsheetCapacity_();
  try { cache.put('sheet-capacity-v1', JSON.stringify(value), 21600); } catch (ignore) {}
  return value;
}
// Dipanggil pemicu harian: kirim push ke admin saat kapasitas melewati 75% / 90%,
// sekali per tingkat (tidak berulang setiap hari).
function checkSpreadsheetCapacity_() {
  const cap = getSpreadsheetCapacity_();
  try { CacheService.getScriptCache().put('sheet-capacity-v1', JSON.stringify(cap), 21600); } catch (ignore) {}
  const props = PropertiesService.getScriptProperties();
  const lastLevel = props.getProperty('CAPACITY_ALERT_LEVEL') || 'ok';
  if (cap.level !== lastLevel) {
    props.setProperty('CAPACITY_ALERT_LEVEL', cap.level);
    if (cap.level !== 'ok' && (lastLevel === 'ok' || cap.level === 'kritis')) {
      queuePush_({ admins: true, teknis: true }, {
        title: cap.level === 'kritis' ? 'Penyimpanan data hampir penuh' : 'Penyimpanan data mulai penuh',
        body: 'Spreadsheet Teras WAP sudah terpakai ' + cap.percent + '%. Buka Notifikasi untuk rinciannya.',
        page: 'notifikasi'
      });
    }
  }
  return cap;
}

function getDatabaseHealth(sessionToken) {
  requireSession_(sessionToken, ['teknis']);
  const expected = [
    { name: SHEET_DATA, required: ['ID', 'Timestamp', 'Username', 'Detail_Aspirasi', 'StatusAspirasi', 'DibacaAdmin', 'StatusUpdatedAt', 'StatusUpdatedBy', 'CatatanPenolakan', 'Prioritas', 'Catatan_Tindak_Lanjut', 'Tanggal_Tindak_Lanjut', 'Foto_Tindak_Lanjut', 'Lokasi_Masalah', 'Lokasi_Masalah_Detail'], anyRequired: [['Admin_Penangan', 'Admin_Tindak_Lanjut']] },
    { name: SHEET_WARGA, required: ['Username', 'PIN', 'Nama'] },
    { name: SHEET_ADMINS, required: ['Username', 'PIN'] },
    { name: SHEET_REFDATA, required: [] },
    { name: SHEET_APPINFO, required: [] },
    { name: SHEET_SYSTEMCONFIG, required: [] },
    { name: SHEET_KEPUASAN, required: [], anyRequired: [['TimeStamp', 'Timestamp']] },
    { name: SHEET_APPFEEDBACK, required: ['Timestamp', 'Username', 'Kategori', 'Masukan', 'Status', 'Dibaca'] }
  ];
  const checks = expected.map(function (item) {
    const sheet = getSheet_(item.name);
    if (!sheet) return { name: item.name, status: 'missing', missing: item.required };
    const headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(String);
    const missing = item.required.filter(function (header) { return headers.indexOf(header) < 0; });
    (item.anyRequired || []).forEach(function (options) { if (!options.some(function (header) { return headers.indexOf(header) >= 0; })) missing.push(options.join(' atau ')); });
    return { name: item.name, status: missing.length ? 'warning' : 'ok', missing: missing, rows: Math.max(sheet.getLastRow() - 1, 0) };
  });
  let capacity = null;
  try { capacity = getSpreadsheetCapacity_(); } catch (ignore) {}
  return { checkedAt: formatTanggal_(new Date()), ok: checks.filter(function (x) { return x.status === 'ok'; }).length, warnings: checks.filter(function (x) { return x.status !== 'ok'; }).length, checks: checks, capacity: capacity };
}

// ===================================================================
// APP VERSION
// Google Apps Script tidak mengekspos nomor versi deployment melalui ScriptApp.
// Nilai APP_VERSION disimpan di Script Properties dan diperbarui saat deployment.
// ===================================================================
function getAppVersion_() {
  return PropertiesService.getScriptProperties().getProperty('APP_VERSION') || 'dev';
}

// ===================================================================
// ENTRY POINT
// ===================================================================
function doGet(e) {
  if (statusPindah_()) return halamanPindah_();
  const template = HtmlService.createTemplateFromFile('Index');
  template.appInfo = getAppInfoData_();
  // v18: versi rilis GitHub terbaru ikut dikirim agar versi web tampil sama dengan APK.
  const webConfig = getSystemConfig_();
  const latestApk = getLatestApkInfo_();
  webConfig.ApkVersiTerbaru = latestApk.version;
  webConfig.ApkTautanUnduh = latestApk.url;
  template.systemConfig = webConfig;
  template.appUrl = ScriptApp.getService().getUrl();
  template.appVersion = getAppVersion_();

  return template.evaluate()
    .setTitle('Teras WAP')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// ===================================================================
// API UNTUK APLIKASI ANDROID/iOS/PWA (v11)
// -------------------------------------------------------------------
// Versi web Apps Script tetap memakai doGet + google.script.run seperti biasa.
// Aplikasi terpasang (APK, iPhone, PWA) memanggil doPost lewat fetch dengan
// body JSON { fn: "namaFungsi", args: [...] } dan Content-Type text/plain
// (agar tidak memicu preflight CORS yang tidak didukung Apps Script).
//
// Hanya fungsi di TT2_API yang bisa dipanggil — persis 69 fungsi yang sudah
// dipanggil klien lewat google.script.run, ditambah getBootstrap. Fungsi
// berakhiran garis bawah (_) tidak pernah bisa dipanggil dari luar.
// Pemeriksaan sesi & peran tetap dilakukan di dalam masing-masing fungsi.
// Bila menambah fitur baru yang dipanggil klien, tambahkan namanya di sini.
// ===================================================================
const TT2_API_NAMES = [
  // v2.1: verifikasi hunian dan berkas kegiatan
  'getVerifikasiHunian', 'ajukanVerifikasi', 'putuskanBast', 'putuskanSerumah',
  // v2.2: anggota paguyuban
  'getPengurus', 'simpanPengurus', 'hapusPengurus', 'abaikanResetPin',
  'getKegiatanBerkas', 'buatKegiatanBerkas', 'tutupKegiatanBerkas', 'unggahBerkas', 'hapusBerkasSaya', 'getPesertaBerkas', 'lihatBerkas',
  'cekPindahan',
  'getApresiasi', 'submitApresiasi', 'deleteApresiasi', 'toggleApresiasiDukungan',
  'getPapanTindakLanjut', 'getPapanDetail', 'setAspirasiPublik', 'hideMyAspirasiFromPapan', 'toggleAspirasiDukungan',
  'getNotificationLog',
  'deleteMyAccount',
  'getBootstrap',
  'logoutSession', 'validateSession', 'getManagementLog', 'getErrorLogSummary', 'markErrorLogSeen', 'getDatabaseHealth',
  'registerUser', 'requestForgotPin', 'loginWithPin', 'updateProfile', 'getProfile', 'getAllWarga',
  'getJelajahSekitar', 'submitJelajahRecommendation', 'submitJelajahReview', 'getJelajahReviews', 'getKelolaJelajah',
  'addJelajahCategory', 'addJelajahType', 'updateJelajahCategory', 'updateJelajahType', 'setJelajahCategoryActive',
  'setJelajahTypeActive', 'setJelajahRecommendationDeleted', 'setJelajahVerification', 'getJelajahReviewsAdmin',
  'setJelajahCommentVisibility', 'toggleAdminFromWarga', 'updateWargaByAdmin', 'deleteWarga', 'resetPin', 'changeMyPin',
  'getPendingWork', 'getNotificationSummary', 'markNotificationSeen', 'markAllNotificationsSeen',
  'getResidentNotificationSummary', 'getMyAppFeedback', 'markResidentNotificationSeen', 'getRefData', 'submitAspirasi',
  'getRiwayatSaya', 'getFollowupPhoto', 'getSemuaAspirasi', 'updateTindakLanjut', 'getNomorPenting', 'getNomorDarurat',
  'saveNomorPenting', 'saveNomorDarurat', 'getAllAdmins', 'addAdmin', 'saveAdminAccess', 'removeAdmin', 'updateSystemConfig', 'saveBanners',
  'submitAppFeedback', 'getAppFeedback', 'markAppFeedbackSeen', 'updateAppFeedback', 'getRekapKepuasan',
  'getMyKepuasanThisWeek', 'submitKepuasan', 'getAllKepuasanAdmin', 'getKontakData', 'getAppClock', 'getAgendaCalendar',
  'saveAgenda', 'setAgendaActive', 'submitAgendaProposal', 'getAgendaManagementData', 'reviewAgendaProposal',
  // v12
  'registerPushToken', 'unregisterPushToken', 'sendPengumuman', 'getPengumumanTerbaru', 'getPengumumanAdmin',
  // v13: dipanggil workflow GitHub (dijaga RELEASE_SECRET, bukan sesi)
  'reportApkRelease',
  // v15
  'getStorageInfo', 'getFaq', 'saveFaqItem', 'deleteFaqItem', 'moveFaqItem',
  // v16 Jelajah
  'searchJelajahPlaces', 'reverseJelajahLocation', 'updateJelajahRecommendation', 'toggleJelajahFavorite',
  'submitJelajahReport', 'resolveJelajahReport', 'setJelajahTowerLocation', 'fillJelajahCoordinates'
];

// Peta nama -> fungsi dibuat saat dipanggil, sehingga urutan deklarasi tidak berpengaruh.
function getApiFunction_(name) {
  if (TT2_API_NAMES.indexOf(name) < 0) return null;
  const fn = globalThis[name];
  return typeof fn === 'function' ? fn : null;
}

function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  let request;
  try {
    request = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return jsonOutput_({ ok: false, error: 'Permintaan tidak valid.' });
  }
  const name = String(request && request.fn || '');
  const fn = getApiFunction_(name);
  if (!fn) return jsonOutput_({ ok: false, error: 'Fungsi tidak dikenal.' });
  const pindah = statusPindah_();
  if (pindah === 'pindah') return teruskanKeServerBaru_(e.postData.contents);
  if (pindah) return jsonOutput_({ ok: false, error: PESAN_BEKU });
  const args = Array.isArray(request.args) ? request.args : [];
  try {
    const result = fn.apply(null, args);
    return jsonOutput_({ ok: true, result: result === undefined ? null : result });
  } catch (err) {
    // Sama seperti google.script.run: pesan error diteruskan ke failure handler klien.
    return jsonOutput_({ ok: false, error: String(err && err.message || err || 'Kesalahan server.') });
  }
}

// Data awal yang pada versi web disisipkan doGet ke template Index.html.
// Isinya sama dengan yang sudah terlihat oleh siapa pun yang membuka halaman login.
function getBootstrap() {
  const appInfo = getAppInfoData_();
  const systemConfig = getSystemConfig_();
  // v14: versi APK terbaru selalu dikirim sebagai teks yang valid (lihat normalizeVersion_).
  const apk = getLatestApkInfo_();
  systemConfig.ApkVersiTerbaru = apk.version;
  systemConfig.ApkTautanUnduh = apk.url;
  return {
    appInfo: { Deskripsi: appInfo.Deskripsi || '', Penutup: appInfo.Penutup || '' },
    systemConfig: systemConfig,
    appUrl: ScriptApp.getService().getUrl(),
    appVersion: getAppVersion_(),
    serverTime: Date.now()
  };
}

// ===================================================================
// AUTH: REGISTER
// ===================================================================
// -------------------------------------------------------------------
// PEMBATASAN REGISTRASI & LUPA PIN (v11)
// • SystemConfig KEY "RegistrasiDibuka" = "false" menutup pendaftaran akun baru.
//   Kosong / tidak ada / nilai lain = dibuka (perilaku lama).
// • Batas global per jam memakai CacheService (bucket per jam, kedaluwarsa otomatis).
// -------------------------------------------------------------------
// v2.1: dinaikkan untuk peluncuran tiga tower (dulu 30).
const REGISTER_MAX_PER_HOUR = 200;
const FORGOT_PIN_MAX_PER_HOUR = 100;

function isRegistrationOpen_() {
  const raw = getSystemConfig_().RegistrasiDibuka;
  const value = String(raw == null ? '' : raw).trim().toLowerCase();
  return !(value === 'false' || value === 'tidak' || value === 'tutup' || value === '0');
}
function hourlyBucketKey_(name) {
  return 'hourly:' + name + ':' + Math.floor(Date.now() / 3600000);
}
function isHourlyLimitReached_(name, max) {
  return Number(CacheService.getScriptCache().get(hourlyBucketKey_(name)) || 0) >= max;
}
// Panggil dari dalam withScriptLock_ agar penambahan hitungan tidak saling menimpa.
function countHourlyEvent_(name) {
  const cache = CacheService.getScriptCache();
  const key = hourlyBucketKey_(name);
  cache.put(key, String(Number(cache.get(key) || 0) + 1), 3700);
}

function registerUser(payload) {
  tolakBilaPindah_();
  try {
    const username = payload.username.trim().toLowerCase();
    const pin = payload.pin.trim();
    const pinConfirm = payload.pinConfirm.trim();

    if (!username || !pin || !pinConfirm) {
      return { success: false, message: 'Semua field wajib diisi.' };
    }
    if (username.length < 3) {
      return { success: false, message: 'Username minimal 3 karakter.' };
    }
    if (isReservedSuperAdminUsername_(username)) {
      return { success: false, message: 'Username sudah digunakan.' };
    }
    if (!/^[a-z0-9_]+$/.test(username)) {
      return { success: false, message: 'Username hanya boleh huruf kecil, angka, dan underscore (_).' };
    }
    if (pin.length !== 6 || !/^\d{6}$/.test(pin)) {
      return { success: false, message: 'PIN harus 6 digit angka.' };
    }
    if (pin !== pinConfirm) {
      return { success: false, message: 'PIN dan konfirmasi PIN tidak cocok.' };
    }
    if (isWeakPin_(pin)) return { success: false, message: WEAK_PIN_MESSAGE };

    if (!isRegistrationOpen_()) {
      return { success: false, message: 'Pendaftaran akun baru sedang ditutup. Silakan hubungi pengurus.' };
    }
    const pinHash = makePinHash_(pin);
    return withScriptLock_(function () {
      // Batas global: aplikasi terpasang di HP warga, jadi alamat backend tidak lagi
      // tersembunyi. Batas ini mencegah pembuatan akun massal oleh skrip.
      if (isHourlyLimitReached_('register', REGISTER_MAX_PER_HOUR)) {
        return { success: false, message: 'Terlalu banyak pendaftaran dalam satu jam terakhir. Silakan coba lagi nanti.' };
      }
      // v24: username di sheet Admins juga dianggap terpakai. Tanpa ini, siapa pun bisa mendaftar
      // memakai username Admin lalu masuk sebagai Admin.
      const taken = getSheetData_(SHEET_WARGA).concat(getSheetData_(SHEET_ADMINS));
      if (taken.some(function(row) { return String(row.Username || '').trim().toLowerCase() === username; })) {
        return { success: false, message: 'Username sudah terdaftar. Silakan pilih username lain.' };
      }

      const sheet = getSheet_(SHEET_WARGA);
      sheet.appendRow([
        sheetText_(username), pinHash, '', '', '', '', '', 'user', 'false'
      ]);
      // v12: tanggal daftar, dasar pembersihan otomatis akun yang tidak dilengkapi.
      sheet.getRange(sheet.getLastRow(), ensureSheetColumn_(sheet, WARGA_REGISTERED_COL)).setValue(new Date());
      countHourlyEvent_('register');
      writeAuditLog_('REGISTER', username, username, 'new_account');

      return { success: true, message: 'Akun berhasil dibuat! Silakan login.' };
    });
  } catch (err) {
    return { success: false, message: 'Terjadi kesalahan: ' + err.message };
  }
}

function requestForgotPin(payload) {
  try {
    const username = String(payload && payload.username || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,80}$/.test(username)) return { success: false, message: 'Username tidak valid.' };
    return withScriptLock_(function () {
      const cooldownKey = 'forgot-pin:' + username;
      const cache = CacheService.getScriptCache();
      if (cache.get(cooldownKey)) return { success: true, message: 'Jika username terdaftar, permintaan reset akan dicatat. Silakan hubungi admin untuk proses selanjutnya.' };
      if (isHourlyLimitReached_('forgot-pin', FORGOT_PIN_MAX_PER_HOUR)) {
        return { success: false, message: 'Terlalu banyak permintaan reset PIN dalam satu jam terakhir. Silakan coba lagi nanti atau hubungi admin.' };
      }
      countHourlyEvent_('forgot-pin');
      let sheet = getSheet_(SHEET_RESETREQUESTS);
      if (!sheet) {
        sheet = SpreadsheetApp.getActiveSpreadsheet().insertSheet(SHEET_RESETREQUESTS);
        sheet.appendRow(['RequestID', 'Timestamp', 'Username', 'Nama', 'Status', 'ProcessedAt', 'ProcessedBy']);
      }
      const warga = getSheetData_(SHEET_WARGA).find(function (row) { return String(row.Username || '').toLowerCase() === username; });
      const admins = getSheetData_(SHEET_ADMINS).find(function (row) { return String(row.Username || '').toLowerCase() === username; });
      // PIN akun teknis tidak tersimpan di spreadsheet, jadi permintaannya tidak akan pernah bisa diproses dari aplikasi.
      const found = isReservedSuperAdminUsername_(username) ? null : warga || admins;
      const displayName = found ? (found.Nama || found.Keterangan || found.Username || username) : username;
      const rows = getSheetData_(SHEET_RESETREQUESTS);
      const duplicate = rows.some(function (row) { return String(row.Username || '').toLowerCase() === username && String(row.Status || '') === 'Menunggu'; });
      if (found && !duplicate) sheet.appendRow([Utilities.getUuid().substring(0, 8), new Date(), sheetText_(username), sheetText_(displayName), 'Menunggu', '', '']);
      if (found) writeAuditLog_('REQUEST_RESET_PIN', username, username, duplicate ? 'duplicate_pending' : 'new_request');
      if (found && !duplicate) invalidateAdminNotificationCaches_();
      cache.put(cooldownKey, '1', 120);
      return { success: true, message: 'Jika username terdaftar, permintaan reset akan dicatat. Silakan hubungi admin untuk proses selanjutnya.' };
    });
  } catch (err) { return { success: false, message: 'Permintaan reset tidak dapat diproses.' }; }
}

// ===================================================================
// AUTH: LOGIN
// ===================================================================
function loginWithPin(payload) {
  tolakBilaPindah_();
  try {
    const username = payload.username.trim().toLowerCase();
    const pin = payload.pin.trim();
    // "Ingat saya" dari layar login: true -> sesi 30 hari, false -> 6 jam.
    const remember = payload.remember === true;

    if (!username || !pin) {
      return { success: false, message: 'Username dan PIN wajib diisi.' };
    }
    if (!reserveLoginAttempt_(username)) return { success: false, message: 'Terlalu banyak percobaan login. Coba lagi dalam 10 menit.' };
    const pinLemah = isWeakPin_(pin);

    // Cek Super Admin dari salted hash di Script Properties.
    const superAdmin = getSuperAdminConfig_();
    if (verifySuperAdmin_(username, pin)) {
      clearLoginFailures_(username);
      return {
        success: true,
        user: createSessionUser_({
          username: superAdmin.username,
          name: superAdmin.username,
          isAdmin: true,
          isSuperAdmin_: true,
          pinLemah: pinLemah,
          profileComplete: true
        }, remember)
      };
    }
    // v18 (A11): username Super Admin hanya boleh masuk sebagai Super Admin. Dulu, bila
    // username yang sama juga ada di Admins/WargaBaru, PIN lain bisa membuatnya masuk
    // sebagai admin/warga biasa sehingga "role SuperAdmin hilang".
    if (superAdmin.username && username === String(superAdmin.username).toLowerCase()) {
      writeAuditLog_('LOGIN_FAILED', username, username, 'PIN Super Admin salah');
      return { success: false, message: 'Username atau PIN salah.' };
    }

    // Cek di sheet Admins (Username, PIN, Keterangan)
    const adminsData = getSheetData_(SHEET_ADMINS);
    const adminMatch = adminsData.find(function (row) {
      return row.Username && String(row.Username).toLowerCase() === username && verifyStoredPin_(pin, row.PIN);
    });

    if (adminMatch) {
      clearLoginFailures_(username);
      upgradePlainPin_(adminMatch.PIN, adminMatch.Username, pin);
      return {
        success: true,
        user: createSessionUser_({
          username: adminMatch.Username,
          name: adminMatch.Keterangan || adminMatch.Username,
          isAdmin: true,
          isSuperAdmin_: false,
          pinLemah: pinLemah,
          profileComplete: true
        }, remember)
      };
    }
    // v24: akun Admin hanya bisa masuk dengan PIN di sheet Admins. Baris WargaBaru dengan
    // username yang sama tidak boleh memberi hak Admin.
    if (adminsData.some(function (row) { return String(row.Username || '').trim().toLowerCase() === username; })) {
      writeAuditLog_('LOGIN_FAILED', username, username, 'PIN Admin salah');
      return { success: false, message: 'Username atau PIN salah.' };
    }

    // Cek di sheet Warga
    const wargaData = getSheetData_(SHEET_WARGA);
    const user = wargaData.find(function(row) {
      return String(row.Username || '').toLowerCase() === username;
    });

    if (!user || !verifyStoredPin_(pin, user.PIN)) {
      writeAuditLog_('LOGIN_FAILED', username, username, 'invalid_credentials');
      return { success: false, message: 'Username atau PIN salah.' };
    }
    clearLoginFailures_(username);
    upgradePlainPin_(user.PIN, user.Username, pin);

    return {
      success: true,
      user: createSessionUser_({
        username: user.Username,
        name: user.Nama || user.Username,
        isAdmin: false,
        pinLemah: pinLemah,
        isSuperAdmin_: false,
        statusWisma: user.Status_Wisma || '',
        tower: wargaTower_(user),
        lantai: user.Lantai || '',
        unit: user.Unit || '',
        nomorWhatsApp: user.Nomor_WhatsApp || '',
        profileComplete: user.ProfileComplete === 'true' || user.ProfileComplete === true,
        profileDeadline: getProfileDeadline_(user)
      }, remember)
    };
  } catch (err) {
    return { success: false, message: 'Terjadi kesalahan: ' + err.message };
  }
}

// ===================================================================
// AUTH: PROFILE
// ===================================================================
// v18: dibungkus kunci tulis. Fungsi ini mencari nomor baris lalu menulis ke baris itu;
// tanpa kunci, penghapusan baris oleh proses lain di antaranya bisa menggeser target.
function updateProfile(payload) {
  try {
    return withScriptLock_(function () { return updateProfileUnlocked_(payload); });
  } catch (err) {
    if (err.akses) return { success: false, message: err.message };
    writeApplicationError_('updateProfile', err, 'sistem');
    return { success: false, message: 'Server sedang sibuk. Coba lagi sebentar.' };
  }
}

function updateProfileUnlocked_(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  payload.username = session.username;
  payload.adminUsername = session.username;
  try {
    const nama = validateString_(payload.nama, 'Nama', 1, 120);
    const rawWhatsApp = String(payload.nomorWhatsApp || '').trim();
    const nomorWhatsApp = rawWhatsApp ? normalizeWhatsAppNumber_(rawWhatsApp) : '';
    if (rawWhatsApp && !nomorWhatsApp) throw new Error('Format WhatsApp tidak valid. Gunakan 08…, 8…, 62… atau +62…; jangan gunakan nomor yang disamarkan.');

    // Admin and Super Admin do not have a resident profile in WargaBaru.
    // Persist the editable display name for regular admins; Super Admin identity
    // remains controlled by Script Properties and is not written to a sheet.
    if (session.role !== 'resident') {
      if (session.baseRole === 'admin') {
        const adminSheet = getSheet_(SHEET_ADMINS);
        const adminValues = adminSheet.getDataRange().getValues();
        const adminHeaders = adminValues[0];
        const adminUsernameCol = adminHeaders.indexOf('Username');
        const adminDescriptionCol = adminHeaders.indexOf('Keterangan');
        if (adminUsernameCol >= 0 && adminDescriptionCol >= 0) {
          for (let i = 1; i < adminValues.length; i++) {
            if (String(adminValues[i][adminUsernameCol] || '').toLowerCase() === session.username.toLowerCase()) {
              adminSheet.getRange(i + 1, adminDescriptionCol + 1).setValue(sheetText_(nama));
              writeAuditLog_('UPDATE_ADMIN_PROFILE', session.username, session.username, 'display_name');
              return { success: true };
            }
          }
        }
        return { success: false, message: 'Akun admin tidak ditemukan.' };
      }
      writeAuditLog_('UPDATE_SUPER_ADMIN_PROFILE', session.username, session.username, 'display_name_local_only');
      return { success: true };
    }

    const statusWisma = validateString_(payload.statusWisma, 'Status di Wisma', 1, 80);
    const refStatuses = getRefData().Status_Wisma || [];
    if (refStatuses.length && refStatuses.indexOf(statusWisma) < 0) throw new Error('Status di Wisma tidak tersedia pada RefData.');
    const lantai = String(payload.lantai || '').trim();
    const unit = String(payload.unit || '').trim();
    const towerInput = String(payload.tower == null ? '' : payload.tower).trim();
    if (towerInput && !normalizeTower_(towerInput)) throw new Error('Pilih Tower 1, 2, atau 3.');

    const sheet = getSheet_(SHEET_WARGA);
    const towerCol = ensureSheetColumn_(sheet, 'Tower');
    const values = sheet.getDataRange().getValues();
    const headers = values[0];
    const usernameCol = headers.indexOf('Username');
    const namaCol = headers.indexOf('Nama');
    const statusCol = headers.indexOf('Status_Wisma');
    const lantaiCol = headers.indexOf('Lantai');
    const unitCol = headers.indexOf('Unit');
    const waCol = headers.indexOf('Nomor_WhatsApp');
    const profileCol = headers.indexOf('ProfileComplete');

    for (let i = 1; i < values.length; i++) {
      if (String(values[i][usernameCol]).toLowerCase() === session.username.toLowerCase()) {
        // Aplikasi versi lama belum mengirim tower: pakai yang tersimpan, atau Tower 2.
        const tower = normalizeTower_(towerInput) || normalizeTower_(values[i][towerCol - 1]) || TOWER_LEGACY;
        const normalizedFloorUnit = validateFloorUnit8O_(statusWisma, lantai, unit, tower);
        assertRowOwner_(sheet, i + 1, usernameCol, session.username);
        if (hunianBerubah_(headers, values[i], nama, tower, normalizedFloorUnit)) gugurkanVerifikasi_(session.username, session.username);
        sheet.getRange(i + 1, towerCol).setValue('Tower ' + tower);
        sheet.getRange(i + 1, namaCol + 1).setValue(sheetText_(nama));
        sheet.getRange(i + 1, statusCol + 1).setValue(sheetText_(statusWisma));
        sheet.getRange(i + 1, lantaiCol + 1).setValue(normalizedFloorUnit.floor);
        sheet.getRange(i + 1, unitCol + 1).setValue(normalizedFloorUnit.unit);
        sheet.getRange(i + 1, waCol + 1).setValue(sheetText_(nomorWhatsApp));
        sheet.getRange(i + 1, profileCol + 1).setValue('true');
        return { success: true };
      }
    }
    return { success: false, message: 'User tidak ditemukan.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function getProfile(username, sessionToken) {
  try {
    const session = requireSession_(sessionToken, SEMUA_PERAN);
    username = session.role === 'resident' ? session.username : (String(username || '').trim() || session.username);
    if (!username) return { success: false, message: 'Username warga tidak valid.' };
    const wargaData = getSheetData_(SHEET_WARGA);
    const user = wargaData.find(function(row) {
      return String(row.Username || '').toLowerCase() === username.toLowerCase();
    });
    if (!user) return { success: false, message: 'User tidak ditemukan.' };
    if (username.toLowerCase() !== String(session.username).toLowerCase() && !wargaInScope_(session, user)) {
      return { success: false, message: 'Data warga ini di luar bidang atau tower Anda.' };
    }
    return {
      success: true,
      profile: {
        username: user.Username,
        name: user.Nama || '',
        statusWisma: user.Status_Wisma || '',
        tower: wargaTower_(user),
        lantai: user.Lantai || '',
        unit: user.Unit || '',
        nomorWhatsApp: user.Nomor_WhatsApp || ''
      }
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ===================================================================
// KELOLA WARGA (Admin & SuperAdmin)
// ===================================================================
function getWargaAttentionReasons_(row, pendingPinReset, accountOnlyAdmin, floorUnitCheck) {
  const reasons = [];
  if (pendingPinReset) reasons.push('Permintaan reset PIN menunggu');
  if (accountOnlyAdmin) return reasons;
  if (!(row.ProfileComplete === true || String(row.ProfileComplete || '').toLowerCase() === 'true')) reasons.push('Profil belum lengkap');
  if (!String(row.Nama || '').trim()) reasons.push('Nama belum diisi');
  if (!normalizeWhatsAppNumber_(row.Nomor_WhatsApp)) reasons.push('Nomor WhatsApp kosong/tidak valid');
  const floorUnit = floorUnitCheck || getFloorUnitAnomaly8O_(row);
  if (floorUnit.reason) reasons.push('Data hunian: ' + floorUnit.reason);
  return reasons;
}

function getAllWarga(requesterUsername, sessionToken) {
  const requester = requireSession_(sessionToken, ['admin', 'super_admin'], 'warga');
  requesterUsername = requester.username;
  if (requester.role === 'admin' && !isAdminUsername_(requesterUsername)) return { authorized: false, data: [] };
  const wargaSheet = getSheet_(SHEET_WARGA);
  if (!wargaSheet || wargaSheet.getLastColumn() < 1) return { authorized: true, data: [] };
  const data = getSheetData_(SHEET_WARGA);
  const adminData = getSheetData_(SHEET_ADMINS);
  const adminNames = adminData.map(function (row) { return String(row.Username || '').toLowerCase(); });
  const pendingResetNames = {};
  const resetSheet = getSheet_(SHEET_RESETREQUESTS);
  if (resetSheet) getSheetData_(SHEET_RESETREQUESTS).forEach(function (row) {
    if (String(row.Status || '') === 'Menunggu') pendingResetNames[String(row.Username || '').toLowerCase()] = true;
  });
  // Never send PIN values to the browser, even to an authorized admin UI.
  const safeData = data.filter(function (row) { return !isSuperAdmin_(String(row.Username || '')) && wargaInScope_(requester, row); }).map(function (row) {
    const floorUnitCheck = getFloorUnitAnomaly8O_(row);
    const pendingPinReset = !!pendingResetNames[String(row.Username || '').toLowerCase()];
    const attentionReasons = getWargaAttentionReasons_(row, pendingPinReset, false, floorUnitCheck);
    return {
      Username: row.Username || '',
      Nama: row.Nama || '',
      Status_Wisma: row.Status_Wisma || '',
      Tower: wargaTower_(row),
      Lantai: row.Lantai || '',
      Unit: row.Unit || '',
      Nomor_WhatsApp: row.Nomor_WhatsApp || '',
      Role: row.Role || '',
      ProfileComplete: row.ProfileComplete || '',
      IsAdmin: adminNames.indexOf(String(row.Username || '').toLowerCase()) >= 0,
      IsSuperAdmin: false,
      AccountOnlyAdmin: false,
      PendingPinReset: pendingPinReset,
      DataAnomaly: !!floorUnitCheck.reason,
      DataAnomalyReason: floorUnitCheck.reason,
      NeedsAttention: attentionReasons.length > 0,
      AttentionReasons: attentionReasons
    };
  });
  const residentNames = {};
  data.forEach(function (row) { residentNames[String(row.Username || '').toLowerCase()] = true; });
  if (requester.role === 'super_admin') adminData.forEach(function (row) {
    const username = String(row.Username || '').trim();
    if (!username || isSuperAdmin_(username) || residentNames[username.toLowerCase()]) return;
    const pendingPinReset = !!pendingResetNames[username.toLowerCase()];
    const attentionReasons = getWargaAttentionReasons_({}, pendingPinReset, true);
    safeData.push({ Username: username, Nama: row.Keterangan || '', Status_Wisma: '', Tower: '', Lantai: '', Unit: '', Nomor_WhatsApp: '', Role: 'admin', ProfileComplete: '', IsAdmin: true, IsSuperAdmin: false, AccountOnlyAdmin: true, PendingPinReset: pendingPinReset, DataAnomaly: false, DataAnomalyReason: '', NeedsAttention: attentionReasons.length > 0, AttentionReasons: attentionReasons });
  });
  return { authorized: true, data: safeData };
}

function ensureJelajahHeaders_(sheet, requiredHeaders) {
  if (!sheet) throw new Error('Sheet Jelajah tidak tersedia.');
  const lastColumn = Math.max(sheet.getLastColumn(), 1);
  let headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function (value) { return String(value || '').trim(); });
  if (!headers[0]) {
    sheet.getRange(1, 1, 1, requiredHeaders.length).setValues([requiredHeaders]);
    return;
  }
  requiredHeaders.forEach(function (header) {
    if (headers.indexOf(header) < 0) {
      const column = sheet.getLastColumn() + 1;
      sheet.getRange(1, column).setValue(header);
      headers.push(header);
    }
  });
}
function getJelajahIconOptions_() {
  return ['🍽️', '🛠️', '🌳', '👮', '🏥', '🛒', '💊', '☕', '🚗', '🏦', '🏪', '🏫', '🐾', '🚌', '🏨', '🎬', '📍', '⚽', '🛍️', '💇', '🏋️', '🎨', '📚', '🧺'];
}
function defaultJelajahCategoryIcon_(category) {
  const name = String(category || '').toLowerCase();
  if (name.indexOf('restoran') >= 0 || name.indexOf('makan') >= 0 || name.indexOf('kuliner') >= 0) return '🍽️';
  if (name.indexOf('bengkel') >= 0 || name.indexOf('servis') >= 0) return '🛠️';
  if (name.indexOf('taman') >= 0 || name.indexOf('hiburan') >= 0) return '🌳';
  if (name.indexOf('polisi') >= 0) return '👮';
  if (name.indexOf('apotek') >= 0 || name.indexOf('farmasi') >= 0 || name.indexOf('klinik') >= 0) return '💊';
  if (name.indexOf('rumah sakit') >= 0 || name.indexOf('kesehatan') >= 0) return '🏥';
  if (name.indexOf('kopi') >= 0 || name.indexOf('kafe') >= 0) return '☕';
  if (name.indexOf('toko') >= 0 || name.indexOf('belanja') >= 0) return '🛒';
  return '📍';
}
function isAllowedJelajahIcon_(icon) {
  const value = String(icon || '').trim();
  if (!value || value.length > 16) return false;
  try { return /^[\p{Extended_Pictographic}\p{Emoji_Component}\p{S}\uFE0F\u200D\u20E3]+$/u.test(value); }
  catch (err) { return getJelajahIconOptions_().indexOf(value) >= 0; }
}
function isJelajahCatalogActive_(value) {
  if (value === false || value === 0) return false;
  const normalized = String(value == null ? '' : value).trim().toUpperCase();
  return !['FALSE', '0', 'TIDAK', 'NO', 'NONAKTIF', 'INACTIVE', 'DISABLED'].includes(normalized);
}
function getJelajahCategorySheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_JELAJAH_KATEGORI);
  const isNew = !sheet;
  if (!sheet) sheet = ss.insertSheet(SHEET_JELAJAH_KATEGORI);
  ensureJelajahHeaders_(sheet, ['Kategori', 'Ikon', 'Aktif']);
  if (isNew || sheet.getLastRow() < 2) {
    if (sheet.getLastRow() < 2) sheet.getRange(2, 1, 4, 2).setValues([['Restoran', '🍽️'], ['Bengkel', '🛠️'], ['Taman/Tempat Hiburan', '🌳'], ['Kantor Polisi', '👮']]);
  }
  return sheet;
}
function getJelajahTypeSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_JELAJAH_JENIS);
  const isNew = !sheet;
  if (!sheet) sheet = ss.insertSheet(SHEET_JELAJAH_JENIS);
  ensureJelajahHeaders_(sheet, ['Kategori', 'Jenis', 'Aktif', 'Ikon']);
  if (isNew || sheet.getLastRow() < 2) {
    if (sheet.getLastRow() < 2) {
      sheet.getRange(2, 1, 21, 3).setValues([
        ['Restoran', 'Bakso', true], ['Restoran', 'Mie Ayam', true], ['Restoran', 'Nasi Padang', true], ['Restoran', 'Sate', true], ['Restoran', 'Seafood', true], ['Restoran', 'Kopi/Kafe', true],
        ['Bengkel', 'Servis Motor', true], ['Bengkel', 'Servis Mobil', true], ['Bengkel', 'Tambal Ban', true], ['Bengkel', 'Servis AC', true],
        ['Taman/Tempat Hiburan', 'Taman', true], ['Taman/Tempat Hiburan', 'Taman Bermain Anak', true], ['Taman/Tempat Hiburan', 'Tempat Olahraga', true], ['Taman/Tempat Hiburan', 'Bioskop', true], ['Taman/Tempat Hiburan', 'Pusat Hiburan', true],
        ['Kantor Polisi', 'Polsek', true], ['Kantor Polisi', 'Polres', true], ['Kantor Polisi', 'Pos Polisi', true], ['Kantor Polisi', 'Layanan Pengaduan', true], ['Kantor Polisi', 'Layanan SIM', true], ['Kantor Polisi', 'Layanan SKCK', true]
      ]);
    }
  }
  return sheet;
}
function getJelajahRecommendationSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_JELAJAH);
  if (!sheet) sheet = ss.insertSheet(SHEET_JELAJAH);
  ensureJelajahHeaders_(sheet, JELAJAH_REC_HEADERS);
  return sheet;
}
function getJelajahReviewSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_JELAJAH_ULASAN);
  if (!sheet) sheet = ss.insertSheet(SHEET_JELAJAH_ULASAN);
  ensureJelajahHeaders_(sheet, ['ID', 'RecommendationID', 'Username', 'NamaPengulas', 'Rating', 'Komentar', 'StatusKomentar', 'CreatedAt', 'UpdatedAt']);
  return sheet;
}
function isAllowedGoogleMapsUrl_(value) {
  const url = String(value || '').trim();
  if (!url || url.length > 1000) return false;
  const match = url.match(/^https:\/\/([^\/?#]+)(\/[^?#]*)?/i);
  if (!match) return false;
  let host = String(match[1] || '').toLowerCase();
  if (host.endsWith(':443')) host = host.slice(0, -4);
  if (host.indexOf(':') >= 0) return false;
  const path = String(match[2] || '/').toLowerCase();
  if (host === 'maps.app.goo.gl') return path !== '/' && path.length > 1;
  if (host === 'maps.google.com' || host === 'maps.google.co.id') return path !== '/' || url.indexOf('?') >= 0;
  if (host === 'goo.gl') return path.indexOf('/maps/') === 0 || path === '/maps';
  if (host === 'google.com' || host === 'www.google.com' || host === 'google.co.id' || host === 'www.google.co.id') return path.indexOf('/maps') === 0;
  return false;
}
function getJelajahCatalog_() {
  getJelajahCategorySheet_();
  getJelajahTypeSheet_();
  const categoryRows = getSheetData_(SHEET_JELAJAH_KATEGORI);
  const allCategories = categoryRows.map(function (row) { return String(row.Kategori || '').trim(); }).filter(function (item, index, all) { return !!item && all.indexOf(item) === index; });
  const categoryActiveByName = {};
  const categoryIcons = {};
  allCategories.forEach(function (category) {
    Object.defineProperty(categoryActiveByName, category, { value: true, writable: true, enumerable: true, configurable: true });
    Object.defineProperty(categoryIcons, category, { value: defaultJelajahCategoryIcon_(category), writable: true, enumerable: true, configurable: true });
  });
  categoryRows.forEach(function (row) {
    const category = String(row.Kategori || '').trim();
    if (!category || !Object.prototype.hasOwnProperty.call(categoryActiveByName, category)) return;
    Object.defineProperty(categoryActiveByName, category, { value: isJelajahCatalogActive_(row.Aktif), writable: true, enumerable: true, configurable: true });
    const icon = String(row.Ikon || '').trim();
    if (isAllowedJelajahIcon_(icon)) Object.defineProperty(categoryIcons, category, { value: icon, writable: true, enumerable: true, configurable: true });
  });
  const activeCategories = allCategories.filter(function (category) { return categoryActiveByName[category] !== false; });
  const allTypesByCategory = {};
  const typeIconsByCategory = {};
  const typeActiveByCategory = {};
  const typesByCategory = {};
  allCategories.forEach(function (category) {
    Object.defineProperty(allTypesByCategory, category, { value: [], writable: true, enumerable: true, configurable: true });
    Object.defineProperty(typeIconsByCategory, category, { value: {}, writable: true, enumerable: true, configurable: true });
    Object.defineProperty(typeActiveByCategory, category, { value: {}, writable: true, enumerable: true, configurable: true });
  });
  activeCategories.forEach(function (category) { Object.defineProperty(typesByCategory, category, { value: [], writable: true, enumerable: true, configurable: true }); });
  const typeRows = getSheetData_(SHEET_JELAJAH_JENIS);
  typeRows.forEach(function (row) {
    const category = String(row.Kategori || '').trim();
    const type = String(row.Jenis || '').trim();
    if (!type || !Object.prototype.hasOwnProperty.call(allTypesByCategory, category)) return;
    const active = isJelajahCatalogActive_(row.Aktif);
    if (allTypesByCategory[category].indexOf(type) < 0) allTypesByCategory[category].push(type);
    Object.defineProperty(typeActiveByCategory[category], type, { value: active, writable: true, enumerable: true, configurable: true });
    const typeIcon = String(row.Ikon || '').trim();
    if (isAllowedJelajahIcon_(typeIcon)) Object.defineProperty(typeIconsByCategory[category], type, { value: typeIcon, writable: true, enumerable: true, configurable: true });
    if (active && Object.prototype.hasOwnProperty.call(typesByCategory, category) && typesByCategory[category].indexOf(type) < 0) typesByCategory[category].push(type);
  });
  Object.keys(allTypesByCategory).forEach(function (category) { allTypesByCategory[category].sort(); });
  Object.keys(typesByCategory).forEach(function (category) { typesByCategory[category].sort(); });
  return { categories: activeCategories, allCategories: allCategories, categoryActiveByName: categoryActiveByName, typesByCategory: typesByCategory, allTypesByCategory: allTypesByCategory, typeActiveByCategory: typeActiveByCategory, categoryIcons: categoryIcons, typeIconsByCategory: typeIconsByCategory, iconOptions: getJelajahIconOptions_() };
}
// v18 (A3): warga lain hanya melihat JENIS warga (Status_Wisma), bukan nama.
// Nama asli tetap tersimpan di sheet dan tampil untuk admin di Kelola Jelajah.
function jelajahPublicLabeler_() {
  const status = {};
  try {
    getSheetData_(SHEET_WARGA).forEach(function (row) {
      const u = String(row.Username || '').trim().toLowerCase();
      if (u) status[u] = String(row.Status_Wisma || '').trim();
    });
  } catch (ignore) {}
  const admins = getAdminUsernameSet_();
  return function (username) {
    const u = String(username || '').trim().toLowerCase();
    if (u && admins[u]) return 'Pengurus';
    return status[u] || 'Warga WAP';
  };
}

function getJelajahReviewSummary_(reviewRows, labelOf) {
  const summary = {};
  reviewRows.forEach(function (row) {
    const recId = String(row.RecommendationID || '');
    const score = Number(row.Rating);
    if (!recId || score < 1 || score > 5 || Math.floor(score) !== score) return;
    if (!summary[recId]) summary[recId] = { total: 0, sum: 0, latestComment: null };
    summary[recId].total++;
    summary[recId].sum += score;
    const comment = String(row.Komentar || '').trim();
    const visible = String(row.StatusKomentar || 'Tampil') !== 'Disembunyikan';
    const stamp = new Date(row.UpdatedAt || row.CreatedAt || 0).getTime() || 0;
    if (comment && visible && (!summary[recId].latestComment || stamp >= summary[recId].latestComment._stamp)) {
      summary[recId].latestComment = { text: comment, name: labelOf ? labelOf(row.Username) : String(row.NamaPengulas || 'Warga'), rating: score, _stamp: stamp };
    }
  });
  Object.keys(summary).forEach(function (id) {
    summary[id].average = summary[id].total ? Math.round(summary[id].sum / summary[id].total * 10) / 10 : 0;
    if (summary[id].latestComment) delete summary[id].latestComment._stamp;
  });
  return summary;
}
function getJelajahRecommendationRows_() {
  getJelajahRecommendationSheet_();
  return getSheetData_(SHEET_JELAJAH);
}
function buildJelajahRecommendationPublic_(row, summary, labelOf) {
  const id = String(row.ID || '');
  const score = summary[id] || { total: 0, sum: 0, average: 0, latestComment: null };
  return {
    id: id, timestamp: row.Timestamp ? formatTanggal_(row.Timestamp) : '',
    namaPengirim: labelOf ? labelOf(row.Username) : String(row.NamaPengirim || ''), kategori: String(row.Kategori || ''), jenis: String(row.Jenis || ''),
    namaLokasi: String(row.NamaLokasi || ''), tautanMaps: String(row.TautanMaps || ''), alamat: String(row.Alamat || ''),
    keterangan: String(row.Keterangan || ''), tags: String(row.Tagging || ''),
    verified: String(row.StatusVerifikasi || '') === 'Terverifikasi',
    lat: (function () { const c = parseJelajahCoordinate_(row.Lat, row.Lng); return c ? c.lat : null; })(),
    lng: (function () { const c = parseJelajahCoordinate_(row.Lat, row.Lng); return c ? c.lng : null; })(),
    jamBuka: String(row.JamBuka || ''), harga: Number(row.Harga) >= 1 && Number(row.Harga) <= 5 ? Number(row.Harga) : 0,
    createdMs: row.Timestamp ? new Date(row.Timestamp).getTime() || 0 : 0,
    ratingAverage: score.average || 0, ratingCount: score.total || 0,
    featuredComment: score.latestComment ? score.latestComment.text : '',
    featuredCommentName: score.latestComment ? score.latestComment.name : '', featuredCommentRating: score.latestComment ? score.latestComment.rating : 0
  };
}
function getJelajahSekitar(sessionToken) {
  const session = requireSession_(sessionToken, SEMUA_PERAN);
  withScriptLock_(function () { getJelajahCategorySheet_(); getJelajahTypeSheet_(); getJelajahRecommendationSheet_(); getJelajahReviewSheet_(); });
  const catalog = getJelajahCatalog_();
  const reviews = getSheetData_(SHEET_JELAJAH_ULASAN);
  const labelOf = jelajahPublicLabeler_();
  const summary = getJelajahReviewSummary_(reviews, labelOf);
  const me = String(session.username || '').toLowerCase();
  getJelajahFavoriteSheet_();
  const favorites = getSheetData_(SHEET_JELAJAH_FAVORIT).filter(function (row) { return String(row.Username || '').toLowerCase() === me; }).map(function (row) { return String(row.RecommendationID); });
  const recommendations = getJelajahRecommendationRows_().filter(function (row) { return String(row.StatusRekomendasi || 'Aktif') !== 'Dihapus'; })
    .map(function (row) {
      const item = buildJelajahRecommendationPublic_(row, summary, labelOf);
      item.mine = String(row.Username || '').toLowerCase() === me;
      item.favorited = favorites.indexOf(item.id) >= 0;
      return item;
    }).reverse();
  return { success: true, tower: getJelajahTowerLocation_(), priceLabels: JELAJAH_PRICE_LABELS, reportReasons: JELAJAH_REPORT_REASONS, canManage: session.role !== 'resident', categories: catalog.categories, allCategories: catalog.allCategories, categoryActiveByName: catalog.categoryActiveByName, typesByCategory: catalog.typesByCategory, allTypesByCategory: catalog.allTypesByCategory, typeActiveByCategory: catalog.typeActiveByCategory, categoryIcons: catalog.categoryIcons, typeIconsByCategory: catalog.typeIconsByCategory, iconOptions: catalog.iconOptions, recommendations: recommendations };
}
// -------------------------------------------------------------------
// v17 — CEK DUPLIKAT REKOMENDASI JELAJAH (di server, berlaku untuk semua peran)
// Ditolak bila tempat aktif lain:
//   1. punya PlaceId Google yang sama, atau
//   2. memuat nomor telepon yang sama (dibaca dari alamat, jam buka, atau keterangan), atau
//   3. namanya sama/mirip DAN titiknya berjarak < JELAJAH_DUPLICATE_RADIUS_M
//      (atau salah satunya belum punya titik).
// Nama saja tidak cukup (cabang waralaba di tempat lain tetap boleh), dan titik saja
// tidak cukup (beberapa kios bisa berada di satu gedung/food court).
// Rekomendasi yang diarsipkan (Dihapus) tidak dihitung.
// -------------------------------------------------------------------
const JELAJAH_DUPLICATE_RADIUS_M = 300;

function jelajahNameKey_(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function jelajahNamesMatch_(a, b) {
  if (a.length < 3 || b.length < 3) return false;
  if (a === b) return true;
  return a.length >= 5 && b.length >= 5 && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0);
}

// Nomor Indonesia: 08xx, +628xx, 628xx, atau nomor kantor 021-xxxx. Hasil dinormalkan ke 62xxxxxxxx.
function jelajahPhoneNumbers_(text) {
  const out = [];
  const matches = String(text || '').match(/(?<![0-9.,])(?:\+?62[ .\-]?|\(?0)[1-9][0-9 ().\-]{6,16}[0-9]/g) || [];
  matches.forEach(function (raw) {
    let digits = raw.replace(/[^0-9]/g, '');
    if (digits.charAt(0) === '0') digits = '62' + digits.substring(1);
    if (digits.length >= 9 && digits.length <= 15 && out.indexOf(digits) < 0) out.push(digits);
  });
  return out;
}

function jelajahPhoneLabel_(digits) {
  return '0' + String(digits).substring(2);
}

function findJelajahDuplicate_(input, ignoreId) {
  const nameKey = jelajahNameKey_(input.namaLokasi);
  const phones = jelajahPhoneNumbers_([input.alamat, input.jamBuka, input.keterangan].join(' '));
  const placeId = String(input.placeId || '').trim();
  const placeIdUsable = placeId && placeId !== 'tidak-ditemukan';
  const rows = getJelajahRecommendationRows_();
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const id = String(row.ID || '');
    if (!id || id === ignoreId || String(row.StatusRekomendasi || 'Aktif') === 'Dihapus') continue;
    const name = String(row.NamaLokasi || '');
    if (placeIdUsable && String(row.PlaceId || '').trim() === placeId) {
      return { id: id, namaLokasi: name, reason: 'lokasi Google yang sama' };
    }
    if (phones.length) {
      const rowPhones = jelajahPhoneNumbers_([row.Alamat, row.JamBuka, row.Keterangan].join(' '));
      const shared = phones.filter(function (p) { return rowPhones.indexOf(p) >= 0; })[0];
      if (shared) return { id: id, namaLokasi: name, reason: 'nomor telepon yang sama (' + jelajahPhoneLabel_(shared) + ')' };
    }
    if (jelajahNamesMatch_(nameKey, jelajahNameKey_(name))) {
      const rowCoord = parseJelajahCoordinate_(row.Lat, row.Lng);
      if (!input.coord || !rowCoord) return { id: id, namaLokasi: name, reason: 'nama yang sama' };
      if (haversineMeters_(input.coord, rowCoord) < JELAJAH_DUPLICATE_RADIUS_M) return { id: id, namaLokasi: name, reason: 'nama yang sama di lokasi berdekatan' };
    }
  }
  return null;
}

function jelajahDuplicateResponse_(dup) {
  return {
    success: false,
    duplicate: { id: dup.id, namaLokasi: dup.namaLokasi },
    message: '"' + dup.namaLokasi + '" sudah ada di Jelajah Sekitar (' + dup.reason + '). Beri ulasan di tempat itu bila sama, atau ubah nama/titiknya bila memang tempat berbeda.'
  };
}

function submitJelajahRecommendation(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  payload = payload || {};
  let input;
  try { input = readJelajahRecommendationInput_(payload); } catch (err) { return { success: false, message: err.message }; }
  try {
    const senderName = jelajahSenderName_(session.username);
    return withScriptLock_(function () {
      const catalog = getJelajahCatalog_();
      if (catalog.categories.indexOf(input.kategori) < 0 || (catalog.typesByCategory[input.kategori] || []).indexOf(input.jenis) < 0) return { success: false, message: 'Kategori atau jenis sudah tidak tersedia. Muat ulang halaman dan pilih kembali.' };
      const dup = findJelajahDuplicate_(input, '');
      if (dup) return jelajahDuplicateResponse_(dup);
      const id = Utilities.getUuid();
      const record = jelajahRecordFromInput_(input);
      record.ID = id; record.Timestamp = new Date(); record.Username = sheetText_(session.username); record.NamaPengirim = sheetText_(senderName);
      record.StatusVerifikasi = 'Menunggu'; record.StatusRekomendasi = 'Aktif';
      appendRowByHeaders_(getJelajahRecommendationSheet_(), record);
      writeAuditLog_('SUBMIT_JELAJAH_RECOMMENDATION', session.username, id, 'category=' + input.kategori);
      return { success: true, id: id, message: 'Rekomendasi berhasil disimpan dan langsung tersedia untuk warga.' };
    });
  } catch (err) {
    writeApplicationError_('submitJelajahRecommendation', err, session.username);
    return { success: false, message: 'Rekomendasi belum tersimpan. Coba lagi sebentar.' };
  }
}
function submitJelajahReview(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  payload = payload || {};
  const recommendationId = String(payload.recommendationId || '').trim();
  const rating = Number(payload.rating);
  const comment = String(payload.comment || '').trim();
  if (!recommendationId) return { success: false, message: 'Rekomendasi tidak valid.' };
  if (rating < 1 || rating > 5 || Math.floor(rating) !== rating) return { success: false, message: 'Pilih rating 1 sampai 5 bintang.' };
  if (comment.length > 500) return { success: false, message: 'Komentar maksimal 500 karakter.' };
  try {
    const resident = getSheetData_(SHEET_WARGA).find(function (row) { return String(row.Username || '').toLowerCase() === String(session.username || '').toLowerCase(); });
    const reviewerName = String(resident && resident.Nama || session.username);
    return withScriptLock_(function () {
      const recRows = getJelajahRecommendationRows_();
      const targetRecommendation = recRows.find(function (row) { return String(row.ID || '') === recommendationId; });
      if (!targetRecommendation || String(targetRecommendation.StatusRekomendasi || 'Aktif') === 'Dihapus') return { success: false, message: 'Rekomendasi tidak ditemukan atau sedang diarsipkan.' };
      const sheet = getJelajahReviewSheet_();
      const values = sheet.getDataRange().getValues();
      const headers = values[0].map(function (h) { return String(h || ''); });
      const index = {};
      headers.forEach(function (h, i) { index[h] = i; });
      let rowIndex = -1;
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][index.RecommendationID] || '') === recommendationId && String(values[i][index.Username] || '').toLowerCase() === String(session.username).toLowerCase()) { rowIndex = i; break; }
      }
      const now = new Date();
      if (rowIndex >= 0) {
        const sheetRow = rowIndex + 1;
        sheet.getRange(sheetRow, index.Rating + 1).setValue(rating);
        sheet.getRange(sheetRow, index.Komentar + 1).setValue(sheetText_(comment));
        sheet.getRange(sheetRow, index.NamaPengulas + 1).setValue(sheetText_(reviewerName));
        sheet.getRange(sheetRow, index.UpdatedAt + 1).setValue(now);
      } else {
        sheet.appendRow([Utilities.getUuid(), recommendationId, sheetText_(session.username), sheetText_(reviewerName), rating, sheetText_(comment), 'Tampil', now, now]);
      }
      writeAuditLog_('UPSERT_JELAJAH_REVIEW', session.username, recommendationId, 'rating=' + rating);
      return { success: true, message: 'Rating dan komentar berhasil disimpan.' };
    });
  } catch (err) { writeApplicationError_('submitJelajahReview', err, session.username); return { success: false, message: 'Rating belum tersimpan. Coba lagi.' }; }
}
function getJelajahReviews(recommendationId, sessionToken) {
  const session = requireSession_(sessionToken, SEMUA_PERAN);
  const id = String(recommendationId || '').trim();
  const rec = getJelajahRecommendationRows_().find(function (row) { return String(row.ID || '') === id; });
  if (!rec || String(rec.StatusRekomendasi || 'Aktif') === 'Dihapus') return { success: false, message: 'Rekomendasi tidak ditemukan atau sedang diarsipkan.' };
  getJelajahReviewSheet_();
  const rows = getSheetData_(SHEET_JELAJAH_ULASAN).filter(function (row) { return String(row.RecommendationID || '') === id; });
  const labelOf = jelajahPublicLabeler_();
  const summary = getJelajahReviewSummary_(rows, labelOf)[id] || { total: 0, sum: 0, average: 0 };
  const own = rows.find(function (row) { return String(row.Username || '').toLowerCase() === String(session.username || '').toLowerCase(); });
  const comments = rows.filter(function (row) { return String(row.Komentar || '').trim() && String(row.StatusKomentar || 'Tampil') !== 'Disembunyikan'; })
    .sort(function (a, b) { return new Date(b.UpdatedAt || b.CreatedAt || 0).getTime() - new Date(a.UpdatedAt || a.CreatedAt || 0).getTime(); })
    .slice(0, 100).map(function (row) { return { nama: labelOf(row.Username), rating: Number(row.Rating) || 0, komentar: String(row.Komentar || ''), tanggal: row.UpdatedAt || row.CreatedAt ? formatTanggal_(row.UpdatedAt || row.CreatedAt) : '' }; });
  return { success: true, recommendation: buildJelajahRecommendationPublic_(rec, (function () { const obj = {}; obj[id] = summary; return obj; })(), labelOf), ratingAverage: summary.average || 0, ratingCount: summary.total || 0, ownReview: own ? { rating: Number(own.Rating) || 0, comment: String(own.Komentar || ''), commentHidden: String(own.StatusKomentar || '') === 'Disembunyikan' } : null, comments: comments };
}
function requireJelajahAdmin_(token) {
  const session = requireSession_(token, ['admin', 'super_admin'], 'konten');
  if (!isAdminUsername_(session.username)) throw new Error('Anda tidak memiliki akses Admin.');
  return session;
}
function getKelolaJelajah(sessionToken) {
  const session = requireJelajahAdmin_(sessionToken);
  withScriptLock_(function () { getJelajahCategorySheet_(); getJelajahTypeSheet_(); getJelajahRecommendationSheet_(); getJelajahReviewSheet_(); });
  const catalog = getJelajahCatalog_();
  const reviews = getSheetData_(SHEET_JELAJAH_ULASAN);
  const summary = getJelajahReviewSummary_(reviews);
  const recommendations = getJelajahRecommendationRows_().map(function (row) {
    const item = buildJelajahRecommendationPublic_(row, summary);
    item.username = String(row.Username || ''); item.statusVerifikasi = String(row.StatusVerifikasi || 'Menunggu'); item.verifikasiOleh = String(row.VerifikasiOleh || '');
    item.statusRekomendasi = String(row.StatusRekomendasi || 'Aktif');
    return item;
  }).reverse();
  getJelajahReportSheet_();
  const recNames = {};
  recommendations.forEach(function (r) { recNames[r.id] = r.namaLokasi; });
  const reports = getSheetData_(SHEET_JELAJAH_LAPORAN).filter(function (row) { return String(row.Status || 'Baru') === 'Baru'; }).map(function (row) {
    return { id: String(row.ID), recommendationId: String(row.RecommendationID), namaLokasi: recNames[String(row.RecommendationID)] || '(sudah dihapus)', alasan: String(row.Alasan || ''), catatan: String(row.Catatan || ''), pelapor: String(row.NamaPelapor || row.Username || ''), tanggal: row.CreatedAt ? formatTanggal_(row.CreatedAt) : '' };
  }).reverse();
  const missingCoords = recommendations.filter(function (r) { return r.statusRekomendasi !== 'Dihapus' && (r.lat === null || r.lng === null); }).length;
  return { success: true, actor: session.username, reports: reports, tower: getJelajahTowerLocation_(), missingCoords: missingCoords, categories: catalog.allCategories, typesByCategory: catalog.allTypesByCategory, categoryActiveByName: catalog.categoryActiveByName, typeActiveByCategory: catalog.typeActiveByCategory, categoryIcons: catalog.categoryIcons, typeIconsByCategory: catalog.typeIconsByCategory, iconOptions: catalog.iconOptions, recommendations: recommendations };
}
function addJelajahCategory(payload) {
  const session = requireJelajahAdmin_(payload && payload.sessionToken);
  const category = String(payload && payload.category || '').trim();
  const icon = String(payload && payload.icon || '').trim() || defaultJelajahCategoryIcon_(category);
  if (category.length < 2 || category.length > 60) return { success: false, message: 'Nama kategori harus 2–60 karakter.' };
  if (!isAllowedJelajahIcon_(icon)) return { success: false, message: 'Masukkan satu emoji atau simbol yang valid (maksimal 16 karakter).' }
  try {
    return withScriptLock_(function () {
      const sheet = getJelajahCategorySheet_();
      const all = getSheetData_(SHEET_JELAJAH_KATEGORI);
      if (all.some(function (row) { return String(row.Kategori || '').trim().toLowerCase() === category.toLowerCase(); })) return { success: false, message: 'Kategori itu sudah ada.' };
      const categoryHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) { return String(h || '').trim(); });
      const newCategoryRow = Array(categoryHeaders.length).fill('');
      newCategoryRow[categoryHeaders.indexOf('Kategori')] = sheetText_(category);
      newCategoryRow[categoryHeaders.indexOf('Ikon')] = icon;
      newCategoryRow[categoryHeaders.indexOf('Aktif')] = true;
      sheet.appendRow(newCategoryRow);
      writeAuditLog_('ADD_JELAJAH_CATEGORY', session.username, category, '');
      return { success: true, message: 'Kategori berhasil ditambahkan.' };
    });
  } catch (err) { return { success: false, message: 'Kategori belum tersimpan: ' + err.message }; }
}
function addJelajahType(payload) {
  const session = requireJelajahAdmin_(payload && payload.sessionToken);
  const category = String(payload && payload.category || '').trim();
  const type = String(payload && payload.type || '').trim();
  const icon = String(payload && payload.icon || '').trim() || defaultJelajahCategoryIcon_(category);
  if (!category || type.length < 2 || type.length > 80) return { success: false, message: 'Pilih kategori dan isi jenis 2–80 karakter.' };
  if (!isAllowedJelajahIcon_(icon)) return { success: false, message: 'Masukkan satu emoji atau simbol yang valid (maksimal 16 karakter).' };
  try {
    return withScriptLock_(function () {
      const catalog = getJelajahCatalog_();
      if (catalog.categories.indexOf(category) < 0) return { success: false, message: 'Kategori tidak ditemukan atau sedang dinonaktifkan.' };
      if ((catalog.typesByCategory[category] || []).some(function (item) { return item.toLowerCase() === type.toLowerCase(); })) return { success: false, message: 'Jenis tersebut sudah ada pada kategori ini.' };
      const sheet = getJelajahTypeSheet_();
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) { return String(h || '').trim(); });
      const row = Array(headers.length).fill('');
      row[headers.indexOf('Kategori')] = sheetText_(category);
      row[headers.indexOf('Jenis')] = sheetText_(type);
      row[headers.indexOf('Aktif')] = true;
      row[headers.indexOf('Ikon')] = icon;
      sheet.appendRow(row);
      writeAuditLog_('ADD_JELAJAH_TYPE', session.username, category + ' / ' + type, 'icon=' + icon);
      return { success: true, message: 'Jenis berhasil ditambahkan.' };
    });
  } catch (err) { return { success: false, message: 'Jenis belum tersimpan: ' + err.message }; }
}

function updateJelajahCategory(payload) {
  const session = requireJelajahAdmin_(payload && payload.sessionToken);
  const oldCategory = String(payload && payload.oldCategory || '').trim();
  const newCategory = String(payload && payload.category || '').trim();
  const icon = String(payload && payload.icon || '').trim();
  if (!oldCategory || newCategory.length < 2 || newCategory.length > 60) return { success: false, message: 'Nama kategori harus 2–60 karakter.' };
  try {
    return withScriptLock_(function () {
      const categorySheet = getJelajahCategorySheet_();
      const categoryRows = categorySheet.getDataRange().getValues();
      const categoryHeaders = categoryRows[0].map(function (value) { return String(value || '').trim(); });
      const categoryCol = categoryHeaders.indexOf('Kategori');
      const iconCol = categoryHeaders.indexOf('Ikon');
      if (categoryCol < 0) return { success: false, message: 'Kolom kategori tidak ditemukan.' };
      let found = false;
      for (let i = 1; i < categoryRows.length; i++) {
        const current = String(categoryRows[i][categoryCol] || '').trim();
        if (current.toLowerCase() === oldCategory.toLowerCase()) found = true;
        if (current.toLowerCase() === newCategory.toLowerCase() && current.toLowerCase() !== oldCategory.toLowerCase()) return { success: false, message: 'Nama kategori itu sudah digunakan.' };
      }
      if (!found) return { success: false, message: 'Kategori yang akan diedit tidak ditemukan.' };
      if (icon && !isAllowedJelajahIcon_(icon)) return { success: false, message: 'Masukkan satu emoji atau simbol yang valid (maksimal 16 karakter).' }
      const oldExact = categoryRows.slice(1).map(function (row) { return String(row[categoryCol] || '').trim(); }).find(function (value) { return value.toLowerCase() === oldCategory.toLowerCase(); });
      const safeNew = sheetText_(newCategory);
      for (let i = 1; i < categoryRows.length; i++) {
        if (String(categoryRows[i][categoryCol] || '').trim() === oldExact) {
          categorySheet.getRange(i + 1, categoryCol + 1).setValue(safeNew);
          if (icon && iconCol >= 0) categorySheet.getRange(i + 1, iconCol + 1).setValue(icon);
        }
      }
      const typeSheet = getJelajahTypeSheet_();
      const typeRows = typeSheet.getDataRange().getValues();
      const typeHeaders = typeRows[0].map(function (value) { return String(value || '').trim(); });
      const typeCategoryCol = typeHeaders.indexOf('Kategori');
      if (typeCategoryCol >= 0) {
        for (let i = 1; i < typeRows.length; i++) {
          if (String(typeRows[i][typeCategoryCol] || '').trim() === oldExact) typeSheet.getRange(i + 1, typeCategoryCol + 1).setValue(safeNew);
        }
      }
      const recommendationSheet = getJelajahRecommendationSheet_();
      const recommendationRows = recommendationSheet.getDataRange().getValues();
      const recommendationHeaders = recommendationRows[0].map(function (value) { return String(value || '').trim(); });
      const recommendationCategoryCol = recommendationHeaders.indexOf('Kategori');
      if (recommendationCategoryCol >= 0) {
        for (let i = 1; i < recommendationRows.length; i++) {
          if (String(recommendationRows[i][recommendationCategoryCol] || '').trim() === oldExact) recommendationSheet.getRange(i + 1, recommendationCategoryCol + 1).setValue(safeNew);
        }
      }
      writeAuditLog_('UPDATE_JELAJAH_CATEGORY', session.username, oldExact, 'new=' + newCategory);
      return { success: true, message: 'Nama kategori diperbarui. Jenis dan rekomendasi lama ikut disesuaikan.' };
    });
  } catch (err) { return { success: false, message: 'Kategori belum diperbarui: ' + err.message }; }
}
function updateJelajahType(payload) {
  const session = requireJelajahAdmin_(payload && payload.sessionToken);
  const category = String(payload && payload.category || '').trim();
  const oldType = String(payload && payload.oldType || '').trim();
  const newType = String(payload && payload.type || '').trim();
  const icon = String(payload && payload.icon || '').trim();
  if (!category || !oldType || newType.length < 2 || newType.length > 80) return { success: false, message: 'Nama jenis harus 2–80 karakter.' };
  if (icon && !isAllowedJelajahIcon_(icon)) return { success: false, message: 'Masukkan satu emoji atau simbol yang valid (maksimal 16 karakter).' };
  try {
    return withScriptLock_(function () {
      const catalog = getJelajahCatalog_();
      const actualCategory = catalog.allCategories.find(function (item) { return item.toLowerCase() === category.toLowerCase(); });
      if (!actualCategory) return { success: false, message: 'Kategori tidak ditemukan.' };
      const availableTypes = catalog.allTypesByCategory[actualCategory] || [];
      const actualType = availableTypes.find(function (item) { return item.toLowerCase() === oldType.toLowerCase(); });
      if (!actualType) return { success: false, message: 'Jenis yang akan diedit tidak ditemukan atau sudah tidak aktif.' };
      if (availableTypes.some(function (item) { return item.toLowerCase() === newType.toLowerCase() && item.toLowerCase() !== actualType.toLowerCase(); })) return { success: false, message: 'Jenis itu sudah ada pada kategori ini.' };
      const typeSheet = getJelajahTypeSheet_();
      const typeRows = typeSheet.getDataRange().getValues();
      const typeHeaders = typeRows[0].map(function (value) { return String(value || '').trim(); });
      const typeCategoryCol = typeHeaders.indexOf('Kategori');
      const typeNameCol = typeHeaders.indexOf('Jenis');
      const typeIconCol = typeHeaders.indexOf('Ikon');
      let changed = false;
      for (let i = 1; i < typeRows.length; i++) {
        if (String(typeRows[i][typeCategoryCol] || '').trim() === actualCategory && String(typeRows[i][typeNameCol] || '').trim() === actualType) {
          typeSheet.getRange(i + 1, typeNameCol + 1).setValue(sheetText_(newType));
          if (icon && typeIconCol >= 0) typeSheet.getRange(i + 1, typeIconCol + 1).setValue(icon);
          changed = true;
        }
      }
      if (!changed) return { success: false, message: 'Jenis yang akan diedit tidak ditemukan.' };
      const recommendationSheet = getJelajahRecommendationSheet_();
      const recommendationRows = recommendationSheet.getDataRange().getValues();
      const recommendationHeaders = recommendationRows[0].map(function (value) { return String(value || '').trim(); });
      const recCategoryCol = recommendationHeaders.indexOf('Kategori');
      const recTypeCol = recommendationHeaders.indexOf('Jenis');
      if (recCategoryCol >= 0 && recTypeCol >= 0) {
        for (let i = 1; i < recommendationRows.length; i++) {
          if (String(recommendationRows[i][recCategoryCol] || '').trim() === actualCategory && String(recommendationRows[i][recTypeCol] || '').trim() === actualType) recommendationSheet.getRange(i + 1, recTypeCol + 1).setValue(sheetText_(newType));
        }
      }
      writeAuditLog_('UPDATE_JELAJAH_TYPE', session.username, actualCategory + ' / ' + actualType, 'new=' + newType);
      return { success: true, message: 'Jenis diperbarui. Rekomendasi lama ikut disesuaikan.' };
    });
  } catch (err) { return { success: false, message: 'Jenis belum diperbarui: ' + err.message }; }
}
function setJelajahCategoryActive(payload) {
  const session = requireJelajahAdmin_(payload && payload.sessionToken);
  const category = String(payload && payload.category || '').trim();
  const active = payload && payload.active === true;
  if (!category) return { success: false, message: 'Kategori tidak valid.' };
  try {
    return withScriptLock_(function () {
      const sheet = getJelajahCategorySheet_();
      const values = sheet.getDataRange().getValues();
      const headers = values[0].map(function (h) { return String(h || '').trim(); });
      const categoryCol = headers.indexOf('Kategori'); const activeCol = headers.indexOf('Aktif');
      if (categoryCol < 0 || activeCol < 0) return { success: false, message: 'Kolom status kategori tidak tersedia.' };
      let changed = 0;
      for (let i = 1; i < values.length; i++) if (String(values[i][categoryCol] || '').trim().toLowerCase() === category.toLowerCase()) { sheet.getRange(i + 1, activeCol + 1).setValue(active); changed++; }
      if (!changed) return { success: false, message: 'Kategori tidak ditemukan.' };
      writeAuditLog_(active ? 'ENABLE_JELAJAH_CATEGORY' : 'DISABLE_JELAJAH_CATEGORY', session.username, category, 'history=preserved');
      return { success: true, message: active ? 'Kategori diaktifkan kembali. Jenis yang masih aktif tersedia untuk rekomendasi baru.' : 'Kategori dinonaktifkan. Kategori tersembunyi dari pilihan baru; rekomendasi dan ulasan lama tetap tersimpan dan tampil.' };
    });
  } catch (err) { return { success: false, message: 'Status kategori belum berubah: ' + err.message }; }
}
function setJelajahTypeActive(payload) {
  const session = requireJelajahAdmin_(payload && payload.sessionToken);
  const category = String(payload && payload.category || '').trim();
  const type = String(payload && payload.type || '').trim();
  const active = payload && payload.active === true;
  if (!category || !type) return { success: false, message: 'Kategori atau jenis tidak valid.' };
  try {
    return withScriptLock_(function () {
      const catalog = getJelajahCatalog_();
      const actualCategory = catalog.allCategories.find(function (item) { return item.toLowerCase() === category.toLowerCase(); });
      if (!actualCategory) return { success: false, message: 'Kategori tidak ditemukan.' };
      const actualType = (catalog.allTypesByCategory[actualCategory] || []).find(function (item) { return item.toLowerCase() === type.toLowerCase(); });
      if (!actualType) return { success: false, message: 'Jenis tidak ditemukan.' };
      const sheet = getJelajahTypeSheet_();
      const values = sheet.getDataRange().getValues();
      const headers = values[0].map(function (h) { return String(h || '').trim(); });
      const categoryCol = headers.indexOf('Kategori'); const typeCol = headers.indexOf('Jenis'); const activeCol = headers.indexOf('Aktif');
      if (categoryCol < 0 || typeCol < 0 || activeCol < 0) return { success: false, message: 'Kolom status jenis tidak tersedia.' };
      let changed = 0;
      for (let i = 1; i < values.length; i++) if (String(values[i][categoryCol] || '').trim() === actualCategory && String(values[i][typeCol] || '').trim() === actualType) { sheet.getRange(i + 1, activeCol + 1).setValue(active); changed++; }
      if (!changed) return { success: false, message: 'Jenis tidak ditemukan.' };
      writeAuditLog_(active ? 'ENABLE_JELAJAH_TYPE' : 'DISABLE_JELAJAH_TYPE', session.username, actualCategory + ' / ' + actualType, 'history=preserved');
      return { success: true, message: active ? (catalog.categoryActiveByName[actualCategory] ? 'Jenis diaktifkan kembali dan tersedia untuk rekomendasi baru.' : 'Jenis diaktifkan kembali, tetapi tetap tersembunyi sampai kategorinya diaktifkan.') : 'Jenis dinonaktifkan dari pilihan baru; rekomendasi dan ulasan lama tetap tersimpan dan tampil.' };
    });
  } catch (err) { return { success: false, message: 'Status jenis belum berubah: ' + err.message }; }
}

function setJelajahRecommendationDeleted(payload) {
  const session = requireJelajahAdmin_(payload && payload.sessionToken);
  const id = String(payload && payload.recommendationId || '').trim();
  const deleted = payload && payload.deleted === true;
  if (!id || (payload.deleted !== true && payload.deleted !== false)) return { success: false, message: 'Rekomendasi atau status tidak valid.' };
  try {
    return withScriptLock_(function () {
      const sheet = getJelajahRecommendationSheet_();
      const values = sheet.getDataRange().getValues();
      if (!values.length) return { success: false, message: 'Rekomendasi tidak ditemukan.' };
      const headers = values[0].map(function (h) { return String(h || '').trim(); });
      const idCol = headers.indexOf('ID');
      const statusCol = headers.indexOf('StatusRekomendasi');
      if (idCol < 0 || statusCol < 0) return { success: false, message: 'Kolom status rekomendasi tidak tersedia.' };
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][idCol] || '') !== id) continue;
        sheet.getRange(i + 1, statusCol + 1).setValue(deleted ? 'Dihapus' : 'Aktif');
        writeAuditLog_(deleted ? 'HIDE_JELAJAH_RECOMMENDATION' : 'RESTORE_JELAJAH_RECOMMENDATION', session.username, id, 'reviews=preserved');
        return { success: true, message: deleted ? 'Rekomendasi disembunyikan dari tampilan warga. Riwayat rating dan komentar tetap tersimpan.' : 'Rekomendasi dipulihkan dan ditampilkan kembali kepada warga.' };
      }
      return { success: false, message: 'Rekomendasi tidak ditemukan.' };
    });
  } catch (err) {
    writeApplicationError_('setJelajahRecommendationDeleted', err, session.username);
    return { success: false, message: 'Status rekomendasi belum berubah. Coba lagi.' };
  }
}

function setJelajahVerification(payload) {
  const session = requireJelajahAdmin_(payload && payload.sessionToken);
  const id = String(payload && payload.recommendationId || '').trim();
  const verified = !!(payload && payload.verified);
  if (!id) return { success: false, message: 'Rekomendasi tidak valid.' };
  try {
    return withScriptLock_(function () {
      const sheet = getJelajahRecommendationSheet_();
      const values = sheet.getDataRange().getValues();
      const headers = values[0].map(function (h) { return String(h || ''); });
      const idCol = headers.indexOf('ID') + 1;
      const statusCol = headers.indexOf('StatusVerifikasi') + 1;
      const byCol = headers.indexOf('VerifikasiOleh') + 1;
      const dateCol = headers.indexOf('TanggalVerifikasi') + 1;
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][idCol - 1] || '') !== id) continue;
        sheet.getRange(i + 1, statusCol).setValue(verified ? 'Terverifikasi' : 'Menunggu');
        sheet.getRange(i + 1, byCol).setValue(verified ? sheetText_(session.username) : '');
        sheet.getRange(i + 1, dateCol).setValue(verified ? new Date() : '');
        writeAuditLog_('VERIFY_JELAJAH_RECOMMENDATION', session.username, id, verified ? 'Terverifikasi' : 'Menunggu');
        return { success: true, message: verified ? 'Rekomendasi ditandai terverifikasi.' : 'Status verifikasi dikembalikan ke Menunggu.' };
      }
      return { success: false, message: 'Rekomendasi tidak ditemukan.' };
    });
  } catch (err) { return { success: false, message: 'Status verifikasi belum diperbarui.' }; }
}
function getJelajahReviewsAdmin(recommendationId, sessionToken) {
  requireJelajahAdmin_(sessionToken);
  const id = String(recommendationId || '').trim();
  const rec = getJelajahRecommendationRows_().find(function (row) { return String(row.ID || '') === id; });
  if (!rec) return { success: false, message: 'Rekomendasi tidak ditemukan.' };
  getJelajahReviewSheet_();
  const rows = getSheetData_(SHEET_JELAJAH_ULASAN).filter(function (row) { return String(row.RecommendationID || '') === id; })
    .sort(function (a, b) { return new Date(b.UpdatedAt || b.CreatedAt || 0).getTime() - new Date(a.UpdatedAt || a.CreatedAt || 0).getTime(); })
    .map(function (row) { return { id: String(row.ID || ''), nama: String(row.NamaPengulas || row.Username || 'Warga'), rating: Number(row.Rating) || 0, komentar: String(row.Komentar || ''), hidden: String(row.StatusKomentar || '') === 'Disembunyikan', tanggal: row.UpdatedAt || row.CreatedAt ? formatTanggal_(row.UpdatedAt || row.CreatedAt) : '' }; });
  return { success: true, reviews: rows };
}
function setJelajahCommentVisibility(payload) {
  const session = requireJelajahAdmin_(payload && payload.sessionToken);
  const reviewId = String(payload && payload.reviewId || '').trim();
  const visible = !!(payload && payload.visible);
  if (!reviewId) return { success: false, message: 'Komentar tidak valid.' };
  try {
    return withScriptLock_(function () {
      const sheet = getJelajahReviewSheet_();
      const values = sheet.getDataRange().getValues();
      const headers = values[0].map(function (h) { return String(h || ''); });
      const idCol = headers.indexOf('ID') + 1;
      const commentCol = headers.indexOf('Komentar') + 1;
      const statusCol = headers.indexOf('StatusKomentar') + 1;
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][idCol - 1] || '') !== reviewId) continue;
        if (!String(values[i][commentCol - 1] || '').trim()) return { success: false, message: 'Ulasan ini tidak memiliki komentar.' };
        sheet.getRange(i + 1, statusCol).setValue(visible ? 'Tampil' : 'Disembunyikan');
        writeAuditLog_('MODERATE_JELAJAH_COMMENT', session.username, reviewId, visible ? 'Tampil' : 'Disembunyikan');
        return { success: true, message: visible ? 'Komentar ditampilkan kembali.' : 'Komentar disembunyikan; rating tetap dihitung.' };
      }
      return { success: false, message: 'Komentar tidak ditemukan.' };
    });
  } catch (err) { return { success: false, message: 'Status komentar belum diperbarui.' }; }
}

// Membaca centangan hak dari layar Kelola Admin. Melempar galat bila tidak lengkap, sehingga
// tidak pernah ada Admin baru yang mendapat hak penuh karena kelalaian.
function parseAccessInput_(input) {
  if (!input || typeof input !== 'object') throw new Error('Pilih dulu hak aksesnya. Jika pilihan hak tidak tampil, perbarui aplikasi Anda.');
  if (input.super === true) return { Peran: PERAN_SUPER, Hak: '', AksesKategori: '', AksesTower: '' };
  const list = function (value) { return Array.isArray(value) ? value.map(function (v) { return String(v).trim(); }).filter(Boolean) : []; };
  const hak = Object.keys(ADMIN_PERMISSIONS).filter(function (key) { return list(input.hak).indexOf(key) >= 0; });
  if (!hak.length || hak.length !== list(input.hak).length) throw new Error('Pilih minimal satu bidang untuk Admin ini.');
  const withAspirasi = hak.indexOf('aspirasi') >= 0;
  const known = withAspirasi ? (getRefData().Kategori || []).map(String) : [];
  const kategori = withAspirasi ? list(input.kategori) : [];
  if (known.length && !kategori.length) throw new Error('Pilih minimal satu kategori aspirasi.');
  if (kategori.some(function (name) { return known.indexOf(name) < 0 || name.indexOf('|') >= 0; })) throw new Error('Ada kategori aspirasi yang tidak dikenal. Muat ulang halaman.');
  const scoped = withAspirasi || hak.indexOf('warga') >= 0;
  const tower = scoped ? list(input.tower).map(normalizeTower_) : [];
  if (scoped && !tower.length) throw new Error('Pilih minimal satu tower.');
  if (tower.indexOf('') >= 0) throw new Error('Pilihan tower tidak valid.');
  return {
    Peran: 'Admin', Hak: hak.join(', '), AksesKategori: kategori.length === known.length ? '' : kategori.join(' | '),
    AksesTower: tower.length === Object.keys(TOWER_FLOORS).length ? '' : tower.map(function (t) { return 'Tower ' + t; }).join(', ')
  };
}
function accessSummary_(values) {
  if (values.Peran === PERAN_SUPER) return PERAN_SUPER;
  return values.Hak + ' · ' + (values.AksesTower || 'semua tower') + (values.Hak.indexOf('aspirasi') >= 0 ? ' · ' + (values.AksesKategori || 'semua kategori') : '');
}
// Kabari Super Admin lain saat ada Super Admin baru atau dicabut, agar perubahan diam-diam ketahuan.
function notifySuperChange_(actor, title, body) {
  const names = pengurusSuperNames_().concat([String(getSuperAdminConfig_().username || '')]).filter(function (name) { return name && name.toLowerCase() !== String(actor).toLowerCase(); });
  if (names.length) queuePush_({ usernames: names }, { title: title, body: body, page: 'notifikasi' });
}
function findAdminRow_(sheet, username) {
  const values = sheet.getDataRange().getValues();
  const col = (values[0] || []).map(String).indexOf('Username');
  for (let i = 1; i < values.length; i++) if (String(values[i][col] || '').trim().toLowerCase() === String(username).trim().toLowerCase()) return i + 1;
  return -1;
}
function appendAdminRow_(username, pinHash, keterangan, access) {
  const sheet = getSheet_(SHEET_ADMINS);
  if (!sheet) throw new Error('Sheet Admins belum tersedia.');
  ADMIN_ACCESS_COLUMNS.forEach(function (header) { ensureSheetColumn_(sheet, header); });
  const record = Object.assign({ Username: sheetText_(username), PIN: pinHash, Keterangan: sheetText_(keterangan) }, access, { AksesKategori: sheetText_(access.AksesKategori) });
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  sheet.appendRow(headers.map(function (header) { return Object.prototype.hasOwnProperty.call(record, header) ? record[header] : ''; }));
}

// Mengubah hak Admin yang sudah ada. Berlaku langsung tanpa masuk ulang.
function saveAdminAccess(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['super_admin', 'teknis']);
  const username = String(payload.username || '').trim();
  try {
    const access = parseAccessInput_(payload.akses);
    if (session.role === 'teknis' && access.Peran !== PERAN_SUPER) return { success: false, message: 'Akun teknis hanya bisa mengangkat Super Admin Pengurus.' };
    if (username.toLowerCase() === String(session.username).toLowerCase()) return { success: false, message: 'Hak akun Anda sendiri hanya bisa diubah Super Admin lain.' };
    return withScriptLock_(function () {
      const sheet = getSheet_(SHEET_ADMINS);
      const rowNumber = sheet ? findAdminRow_(sheet, username) : -1;
      if (rowNumber < 0) return { success: false, message: 'Admin tidak ditemukan. Muat ulang halaman.' };
      const before = adminAccessOf_(username);
      const supers = pengurusSuperNames_();
      if (before && before.super && access.Peran !== PERAN_SUPER && supers.length <= 1) return { success: false, message: 'Ini satu-satunya Super Admin Pengurus. Angkat penggantinya dulu.' };
      ADMIN_ACCESS_COLUMNS.forEach(function (header) {
        sheet.getRange(rowNumber, ensureSheetColumn_(sheet, header)).setValue(sheetText_(access[header]));
      });
      invalidateSmallSheetCache_(['admins']);
      invalidateAdminNotificationCaches_();
      writeAuditLog_('UPDATE_ADMIN_ACCESS', session.username, username, accessSummary_(access));
      const wasSuper = !!(before && before.super), isSuper = access.Peran === PERAN_SUPER;
      if (wasSuper !== isSuper) notifySuperChange_(session.username, isSuper ? 'Super Admin baru' : 'Super Admin dicabut', username + (isSuper ? ' diangkat' : ' dijadikan Admin biasa') + ' oleh ' + session.username + '.');
      return { success: true, message: 'Hak ' + username + ' disimpan.' };
    });
  } catch (err) { return { success: false, message: err.message }; }
}

function toggleAdminFromWarga(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['super_admin']);
  const actor = session.username;
  const username = String(payload && payload.username || '').trim();
  if (!username) return { success: false, message: 'Username warga tidak valid.' };
  if (username.toLowerCase() === actor.toLowerCase() || isReservedSuperAdminUsername_(username)) return { success: false, message: 'Status akun ini tidak bisa diubah dari sini.' };
  try {
    return withScriptLock_(function () {
      const resident = findWargaRow_(username);
      if (!resident) return { success: false, message: 'Warga tidak ditemukan.' };
      const adminSheet = getSheet_(SHEET_ADMINS);
      if (!adminSheet) return { success: false, message: 'Sheet Admins belum tersedia.' };
      const rowNumber = findAdminRow_(adminSheet, username);
      if (rowNumber > 0) {
        const before = adminAccessOf_(username);
        if (before && before.super) return { success: false, message: 'Akun ini Super Admin. Cabut dari Kelola Admin.' };
        adminSheet.deleteRow(rowNumber);
        bumpSessionVersion_(username);
        writeAuditLog_('DEACTIVATE_ADMIN', actor, username, 'Dari Kelola Warga');
        return { success: true, isAdmin: false, message: 'Status Admin dinonaktifkan.' };
      }
      if (!resident.PIN) return { success: false, message: 'PIN warga tidak ditemukan.' };
      const access = parseAccessInput_(payload.akses);
      appendAdminRow_(String(resident.Username), resident.PIN, String(resident.Nama || 'Admin'), access);
      bumpSessionVersion_(username);
      writeAuditLog_('ACTIVATE_ADMIN', actor, username, accessSummary_(access));
      if (access.Peran === PERAN_SUPER) notifySuperChange_(actor, 'Super Admin baru', username + ' diangkat oleh ' + actor + '.');
      return { success: true, isAdmin: true, message: 'Warga diangkat menjadi ' + access.Peran + '.' };
    });
  } catch (err) { return { success: false, message: err.message }; }
}

// v18: dibungkus kunci tulis. Fungsi ini mencari nomor baris lalu menulis ke baris itu;
// tanpa kunci, penghapusan baris oleh proses lain di antaranya bisa menggeser target.
function updateWargaByAdmin(payload) {
  try {
    return withScriptLock_(function () { return updateWargaByAdminUnlocked_(payload); });
  } catch (err) {
    if (err.akses) return { success: false, message: err.message };
    writeApplicationError_('updateWargaByAdmin', err, 'sistem');
    return { success: false, message: 'Server sedang sibuk. Coba lagi sebentar.' };
  }
}

function updateWargaByAdminUnlocked_(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin'], 'warga');
  payload.adminUsername = session.username;
  const targetUsername = String(payload && payload.username || '').trim();
  if (!isAdminUsername_(payload.adminUsername)) {
    return { success: false, message: 'Anda tidak memiliki akses.' };
  }
  if (!targetUsername) return { success: false, message: 'Username warga tidak valid.' };
  try {
    const nama = validateString_(payload.nama, 'Nama', 1, 120);
    const statusWisma = validateString_(payload.statusWisma, 'Status di Wisma', 1, 80);
    const lantai = String(payload.lantai || '').trim();
    const unit = String(payload.unit || '').trim();
    const refStatus = getRefData().Status_Wisma || [];
    if (refStatus.length && refStatus.indexOf(statusWisma) < 0) throw new Error('Status di Wisma tidak tersedia pada RefData.');
    const current = findWargaRow_(targetUsername);
    if (!current) return { success: false, message: 'User tidak ditemukan.' };
    if (!wargaInScope_(session, current)) return { success: false, message: 'Data warga ini di luar bidang atau tower Anda.' };
    if (session.role !== 'super_admin' && adalahKetua_(current)) return { success: false, message: KETUA_TERLINDUNG };
    const tower = normalizeTower_(payload.tower) || wargaTower_(current) || TOWER_LEGACY;
    if (!accessCoversTower_(session.role, session.akses, tower)) return { success: false, message: 'Anda tidak memegang Tower ' + tower + '. Minta Super Admin memindahkannya.' };
    const normalizedFloorUnit = validateFloorUnit8O_(statusWisma, lantai, unit, tower);
    const sheet = getSheet_(SHEET_WARGA);
    const towerCol = ensureSheetColumn_(sheet, 'Tower');
    const values = sheet.getDataRange().getValues();
    const headers = values[0];
    const usernameCol = headers.indexOf('Username');
    const namaCol = headers.indexOf('Nama');
    const statusCol = headers.indexOf('Status_Wisma');
    const lantaiCol = headers.indexOf('Lantai');
    const unitCol = headers.indexOf('Unit');

    for (let i = 1; i < values.length; i++) {
      if (String(values[i][usernameCol]).toLowerCase() === targetUsername.toLowerCase()) {
        assertRowOwner_(sheet, i + 1, usernameCol, targetUsername);
        if (hunianBerubah_(headers, values[i], nama, tower, normalizedFloorUnit)) gugurkanVerifikasi_(targetUsername, payload.adminUsername);
        sheet.getRange(i + 1, towerCol).setValue('Tower ' + tower);
        if (namaCol >= 0) sheet.getRange(i + 1, namaCol + 1).setValue(sheetText_(nama));
        if (statusCol >= 0) sheet.getRange(i + 1, statusCol + 1).setValue(sheetText_(statusWisma));
        if (lantaiCol >= 0) sheet.getRange(i + 1, lantaiCol + 1).setValue(normalizedFloorUnit.floor);
        if (unitCol >= 0) sheet.getRange(i + 1, unitCol + 1).setValue(normalizedFloorUnit.unit);
        writeAuditLog_('UPDATE_WARGA', payload.adminUsername, targetUsername, 'Verifikasi nama/status/tower/lantai/unit');
        invalidateAdminNotificationCaches_();
        return { success: true };
      }
    }
    return { success: false, message: 'User tidak ditemukan.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// v18: dibungkus kunci tulis. Fungsi ini mencari nomor baris lalu menulis ke baris itu;
// tanpa kunci, penghapusan baris oleh proses lain di antaranya bisa menggeser target.
function deleteWarga(payload) {
  try {
    return withScriptLock_(function () { return deleteWargaUnlocked_(payload); });
  } catch (err) {
    if (err.akses) return { success: false, message: err.message };
    writeApplicationError_('deleteWarga', err, 'sistem');
    return { success: false, message: 'Server sedang sibuk. Coba lagi sebentar.' };
  }
}

function deleteWargaUnlocked_(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin'], 'warga');
  payload.adminUsername = session.username;
  if (!isAdminUsername_(payload.adminUsername)) {
    return { success: false, message: 'Anda tidak memiliki akses.' };
  }
  if (session.role !== 'super_admin' && isAdminUsername_(String(payload.username || ''))) {
    return { success: false, message: 'Akun Admin hanya bisa dihapus oleh Super Admin.' };
  }
  const targetRow = findWargaRow_(payload.username);
  if (targetRow && !wargaInScope_(session, targetRow)) return { success: false, message: 'Data warga ini di luar bidang atau tower Anda.' };
  if (session.role !== 'super_admin' && adalahKetua_(targetRow)) return { success: false, message: KETUA_TERLINDUNG };
  try {
    const sheet = getSheet_(SHEET_WARGA);
    const values = sheet.getDataRange().getValues();
    const headers = values[0];
    const usernameCol = headers.indexOf('Username');
    for (let i = values.length - 1; i >= 1; i--) {
      if (String(values[i][usernameCol]).toLowerCase() === payload.username.toLowerCase()) {
        assertRowOwner_(sheet, i + 1, usernameCol, payload.username);
        sheet.deleteRow(i + 1);
        hapusBerkasPengguna_(payload.username);
        bumpSessionVersion_(payload.username);
        removePushTokensForUser_(payload.username);
        if (!isAdminUsername_(payload.username)) bersihkanJejakAkun_(payload.username);
        invalidateAdminNotificationCaches_();
        writeAuditLog_('DELETE_WARGA', payload.adminUsername, payload.username, '');
      }
    }
    return { success: true };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// v24: ganti PIN sendiri. Semua sesi lama dicabut; perangkat ini langsung mendapat sesi baru.
function changeMyPin(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const username = String(session.username || '');
  const oldPin = String(payload.pinLama || '').trim();
  const newPin = String(payload.pinBaru || '').trim();
  if (!/^\d{6}$/.test(oldPin)) return { success: false, message: 'Masukkan PIN lama 6 angka.' };
  if (!/^\d{6}$/.test(newPin)) return { success: false, message: 'PIN baru harus 6 angka.' };
  if (newPin !== String(payload.pinBaruUlang || '').trim()) return { success: false, message: 'PIN baru dan ulangannya tidak sama.' };
  if (newPin === oldPin) return { success: false, message: 'PIN baru harus berbeda dari PIN lama.' };
  if (isWeakPin_(newPin)) return { success: false, message: WEAK_PIN_MESSAGE };
  try {
    const newHash = makePinHash_(newPin);
    const failed = withScriptLock_(function () {
      if (isLoginRateLimited_(username)) return { success: false, message: 'Terlalu banyak percobaan. Coba lagi dalam 10 menit.' };
      let valid = false;
      if (session.akunTeknis) valid = verifySuperAdmin_(username, oldPin);
      else {
        const account = getSheetData_(session.baseRole === 'admin' ? SHEET_ADMINS : SHEET_WARGA).find(function (row) {
          return String(row.Username || '').toLowerCase() === username.toLowerCase();
        });
        valid = !!account && verifyStoredPin_(oldPin, account.PIN);
      }
      if (!valid) {
        recordLoginFailure_(username);
        writeAuditLog_('CHANGE_OWN_PIN_FAILED', username, username, 'PIN lama salah');
        return { success: false, message: 'PIN lama salah.' };
      }
      if (session.akunTeknis) {
        PropertiesService.getScriptProperties().setProperties({ [PROP_SUPER_ADMIN_PIN_HASH]: newHash, [PROP_SUPER_ADMIN_PIN_SALT]: '' });
      } else if (!writeAccountPinHash_(username, newHash)) return { success: false, message: 'Akun tidak ditemukan.' };
      clearLoginFailures_(username);
      bumpSessionVersion_(username);
      completePendingResetRequests_(username, username);
      writeAuditLog_('CHANGE_OWN_PIN', username, username, 'Sesi lama dicabut');
      return null;
    });
    if (failed) return failed;
    const fresh = createSessionUser_({ username: username, isAdmin: session.baseRole === 'admin', isSuperAdmin_: session.akunTeknis }, session.persistent === true);
    return { success: true, sessionToken: fresh.sessionToken, sessionExpiresAt: fresh.sessionExpiresAt, sessionPersistent: fresh.sessionPersistent,
      message: 'PIN berhasil diganti. Perangkat lain yang memakai akun ini harus masuk ulang.' };
  } catch (err) {
    writeApplicationError_('changeMyPin', err, username);
    return { success: false, message: 'PIN belum diganti. Coba lagi sebentar.' };
  }
}

function resetPin(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin', 'teknis'], 'warga');
  const adminUsername = session.username;
  if (!isAdminUsername_(adminUsername)) return { success: false, message: 'Anda tidak memiliki akses.' };
  const username = String(payload && payload.username || '').trim();
  if (!username) return { success: false, message: 'Username tidak valid.' };
  if (isReservedSuperAdminUsername_(username)) return { success: false, message: 'PIN akun teknis tidak bisa direset dari aplikasi. Gunakan Ganti PIN di Profil Saya.' };
  // v25: akun teknis hanya boleh memulihkan Super Admin Pengurus; Admin biasa hanya warga di lingkupnya.
  const targetAccess = adminAccessOf_(username);
  if (session.role === 'teknis' && !(targetAccess && targetAccess.super)) return { success: false, message: 'Akun teknis hanya bisa mereset PIN Super Admin Pengurus.' };
  if (session.role === 'admin' && !targetAccess) {
    const targetRow = findWargaRow_(username);
    if (targetRow && !wargaInScope_(session, targetRow)) return { success: false, message: 'Data warga ini di luar bidang atau tower Anda.' };
    if (adalahKetua_(targetRow)) return { success: false, message: KETUA_TERLINDUNG };
  }
  // v24: PIN baru tampil di layar pereset, jadi PIN akun pengurus hanya boleh direset Super Admin.
  if (session.role === 'admin' && isAdminUsername_(username)) {
    return { success: false, message: username.toLowerCase() === adminUsername.toLowerCase()
      ? 'Untuk PIN Anda sendiri, gunakan Ganti PIN di Profil Saya.'
      : 'PIN akun Admin hanya bisa direset oleh Super Admin.' };
  }
  try {
    const newPin = makeNumericPin_();
    const newHash = makePinHash_(newPin);
    return withScriptLock_(function () {
      const found = writeAccountPinHash_(username, newHash);
      if (!found) return { success: false, message: 'Username tidak ditemukan.' };
      completePendingResetRequests_(username, adminUsername);
      bumpSessionVersion_(username);
      const berkasDihapus = hapusBerkasPengguna_(username);
      if (berkasDihapus) queuePush_({ usernames: [username] }, { title: 'PIN Anda direset', body: 'Foto KTP/KK yang pernah diunggah dihapus demi keamanan. Unggah lagi bila masih diperlukan.', page: 'berkas' });
      writeAuditLog_('RESET_PIN', adminUsername, username, 'PIN diganti; sesi sebelumnya dicabut' + (berkasDihapus ? '; ' + berkasDihapus + ' berkas dihapus' : ''));
      invalidateAdminNotificationCaches_();
      return { success: true, pin: newPin, message: 'PIN baru: ' + newPin };
    });
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ===================================================================
// HELPER
// ===================================================================
const RESET_PIN_KEDALUWARSA_HARI = 30;
// Menutup permintaan reset yang masih menunggu. statusUntuk(row) mengembalikan status akhirnya, atau '' bila dibiarkan.
function tutupPermintaanReset_(statusUntuk, processedBy) {
  const sheet = getSheet_(SHEET_RESETREQUESTS);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(String);
  const usernameCol = headers.indexOf('Username'), statusCol = headers.indexOf('Status');
  const processedAtCol = headers.indexOf('ProcessedAt'), processedByCol = headers.indexOf('ProcessedBy'), timeCol = headers.indexOf('Timestamp');
  if (usernameCol < 0 || statusCol < 0) return 0;
  let closed = 0;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][statusCol] || '').trim() !== 'Menunggu') continue;
    const status = statusUntuk({ username: String(values[i][usernameCol] || '').trim().toLowerCase(), waktu: notificationDate_(values[i][timeCol]) });
    if (!status) continue;
    sheet.getRange(i + 1, statusCol + 1).setValue(status);
    if (processedAtCol >= 0) sheet.getRange(i + 1, processedAtCol + 1).setValue(new Date());
    if (processedByCol >= 0) sheet.getRange(i + 1, processedByCol + 1).setValue(sheetText_(processedBy || ''));
    closed++;
  }
  if (closed) invalidateAdminNotificationCaches_();
  return closed;
}
function completePendingResetRequests_(username, processedBy, status) {
  const name = String(username || '').trim().toLowerCase();
  return tutupPermintaanReset_(function (row) { return row.username === name ? status || 'Selesai' : ''; }, processedBy);
}
// Pemicu harian: permintaan milik akun yang sudah tidak ada, atau yang dibiarkan 30 hari, tidak boleh menggantung.
function tutupResetUsang_() {
  const known = {};
  [SHEET_WARGA, SHEET_ADMINS].forEach(function (name) {
    if (getSheet_(name)) getSheetData_(name).forEach(function (row) { known[String(row.Username || '').trim().toLowerCase()] = true; });
  });
  const limit = Date.now() - RESET_PIN_KEDALUWARSA_HARI * DAY_MS_;
  return tutupPermintaanReset_(function (row) {
    if (!known[row.username] || isReservedSuperAdminUsername_(row.username)) return 'Akun tidak ada';
    return row.waktu && row.waktu < limit ? 'Kedaluwarsa' : '';
  }, 'sistem');
}
// Warga yang sudah ingat PIN-nya tidak perlu direset; permintaannya cukup ditutup.
function abaikanResetPin(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin', 'teknis']);
  const username = String(payload.username || '').trim();
  const target = findWargaRow_(username);
  if (!username || !canHandleReset_(session, username, !!target && wargaInScope_(session, target))) return { success: false, message: 'Permintaan ini di luar kewenangan Anda.' };
  return withScriptLock_(function () {
    if (!completePendingResetRequests_(username, session.username, 'Diabaikan')) return { success: false, message: 'Permintaan ini sudah ditutup.' };
    writeAuditLog_('PROCESS_RESET_PIN', session.username, username, 'Permintaan ditutup tanpa mengganti PIN');
    return { success: true, message: 'Permintaan ditutup. PIN tidak berubah.' };
  });
}
// Dipanggil setiap kali akun hilang, lewat jalan mana pun, agar tidak ada sisa yang menunggu atau
// menempel pada orang lain yang kelak memakai username yang sama.
function bersihkanJejakAkun_(username) {
  completePendingResetRequests_(username, 'sistem', 'Akun tidak ada');
  scrubUserRows_('NotificationState', 'Username', username, null);
  scrubUserRows_(SHEET_SESSIONS, 'Username', username, null);
  scrubUserRows_(SHEET_PENGURUS, 'Username', username, { Username: '', Nomor_WhatsApp: '' });
  CacheService.getScriptCache().remove('notif-warga:' + String(username || '').trim().toLowerCase());
}

function getSheet_(sheetName) {
  return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
}

function getNotificationStateSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('NotificationState');
  if (!sheet) {
    sheet = ss.insertSheet('NotificationState');
    sheet.appendRow(['Username', 'Menu', 'LastSeenAt']);
  }
  return sheet;
}
function notificationDate_(value) {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return isNaN(time) ? 0 : time;
}
function getNotificationLastSeen_(username, menu) {
  const sheet = getNotificationStateSheet_();
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0] || '').toLowerCase() === String(username || '').toLowerCase() && String(values[i][1] || '') === menu) return notificationDate_(values[i][2]);
  }
  return null;
}
function setNotificationLastSeen_(username, menu) {
  const sheet = getNotificationStateSheet_();
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0] || '').toLowerCase() === String(username || '').toLowerCase() && String(values[i][1] || '') === menu) {
      sheet.getRange(i + 1, 3).setValue(new Date());
      return;
    }
  }
  sheet.appendRow([username, menu, new Date()]);
}
function countNewNotificationRows_(rows, lastSeen, dateFields) {
  if (lastSeen === null) return 0;
  return rows.filter(function (row) {
    return dateFields.some(function (field) { return notificationDate_(row[field]) > lastSeen; });
  }).length;
}
function notificationSummaryCacheKey_(username) {
  return 'notification-summary:' + String(username || '').toLowerCase().replace(/[^a-z0-9_.-]/g, '_').substring(0, 80);
}
function invalidateNotificationSummaryCache_(username) {
  if (username) CacheService.getScriptCache().remove(notificationSummaryCacheKey_(username));
}
function aspirationStatusOf_(row) {
  const raw = String(row.StatusAspirasi || '');
  if (['Baru', 'Dibaca', 'Diselesaikan', 'Ditolak'].indexOf(raw) >= 0) return raw;
  return String(row.Sudah_Ditindaklanjuti || 'Belum') === 'Sudah' ? 'Diselesaikan' : 'Dibaca';
}

// v18: kosongkan ringkasan notifikasi SEMUA admin (bukan hanya yang mengubah), agar
// tindakan satu admin langsung terlihat di admin lain dan Super Admin.
function invalidateAdminNotificationCaches_() {
  try {
    const cache = CacheService.getScriptCache();
    const keys = [];
    Object.keys(getAdminUsernameSet_()).forEach(function (name) { if (name) keys.push(notificationSummaryCacheKey_(name), pendingWorkCacheKey_(name)); });
    if (keys.length) cache.removeAll(keys);
  } catch (err) {
    writeApplicationError_('invalidateAdminNotificationCaches_', err, 'sistem');
  }
}

// Siapa yang bisa menyelesaikan permintaan reset PIN ini: akun Super Admin oleh Super Admin/teknis,
// akun Admin oleh Super Admin, warga oleh Admin bidang Data Warga di towernya.
function canHandleReset_(session, username, residentVisible) {
  if (isReservedSuperAdminUsername_(username)) return false;
  const access = adminAccessOf_(username);
  if (session.role === 'teknis') return !!access && access.super;
  // Akun yang sudah tidak ada tidak bisa direset, jadi tidak ditampilkan sebagai pekerjaan.
  if (session.role === 'super_admin') return !!access || residentVisible === true;
  return !access && residentVisible === true;
}
// Warga yang benar-benar tampil di Kelola Warga bagi pengurus ini. Baris lama milik akun teknis tidak ikut,
// karena tidak bisa dibuka dari sana sehingga notifikasinya tidak akan pernah hilang.
function wargaTerkelola_(session) {
  if (!can_(session, 'warga')) return [];
  const teknis = String(getSuperAdminConfig_().username || '').trim().toLowerCase();
  return getSheetData_(SHEET_WARGA).filter(function (row) {
    const name = String(row.Username || '').trim().toLowerCase();
    return name && name !== teknis && wargaInScope_(session, row);
  });
}
// Profil yang belum dilengkapi bukan data janggal: warganya diingatkan sendiri dan akunnya dibersihkan otomatis.
function dataHunianJanggal_(row) { return isProfileCompleteValue_(row.ProfileComplete) && !!getFloorUnitAnomaly8O_(row).reason; }
function pendingWorkCacheKey_(username) { return 'pending-work-v3:' + notificationSummaryCacheKey_(username); }
function getPendingWork(sessionToken) {
  const session = requireSession_(sessionToken, ['admin', 'super_admin', 'teknis']);
  const cache = CacheService.getScriptCache();
  const cacheKey = pendingWorkCacheKey_(session.username);
  const cached = cache.get(cacheKey);
  if (cached) {
    try { return JSON.parse(cached); } catch (ignore) { cache.remove(cacheKey); }
  }

  const now = Date.now();
  const limit = 15;
  function ageDays(value) {
    const timestamp = notificationDate_(value);
    return timestamp ? Math.max(0, Math.floor((now - timestamp) / 86400000)) : 0;
  }
  function pack(items) {
    items.sort(function (a, b) { return (b.rank - a.rank) || (b.ageDays - a.ageDays); });
    return {
      total: items.length,
      items: items.slice(0, limit).map(function (item) {
        const safeItem = {};
        Object.keys(item).forEach(function (key) { if (key !== 'rank') safeItem[key] = item[key]; });
        return safeItem;
      })
    };
  }

  try {
    const aspirasi = [];
    const aspirasiSheet = getSheet_(SHEET_DATA);
    (aspirasiSheet && can_(session, 'aspirasi') ? getSheetData_(SHEET_DATA) : []).forEach(function (row) {
      if (!row.ID || !aspirasiInScope_(session, row)) return;
      const rawStatus = String(row.StatusAspirasi || '');
      const status = ['Baru', 'Dibaca', 'Diselesaikan', 'Ditolak'].indexOf(rawStatus) >= 0
        ? rawStatus
        : (String(row.Sudah_Ditindaklanjuti || 'Belum') === 'Sudah' ? 'Diselesaikan' : 'Dibaca');
      if (status !== 'Baru' && status !== 'Dibaca') return;
      const priority = String(row.Prioritas || '');
      aspirasi.push({
        id: String(row.ID), jenis: String(row.Jenis_Aspirasi || ''), kategori: String(row.Kategori || ''),
        status: status, prioritas: priority, ageDays: ageDays(row.Timestamp),
        rank: priority === 'Sangat Tinggi' || priority === 'Tinggi' ? 1 : 0
      });
    });

    const resetPin = [];
    const resetSheet = getSheet_(SHEET_RESETREQUESTS);
    if (resetSheet && (can_(session, 'warga') || session.role === 'teknis')) {
      const wargaNames = {}, wargaVisible = {};
      const wargaSheet = getSheet_(SHEET_WARGA);
      (wargaSheet ? getSheetData_(SHEET_WARGA) : []).forEach(function (row) {
        const username = String(row.Username || '').toLowerCase();
        if (username) { wargaNames[username] = String(row.Nama || ''); wargaVisible[username] = wargaInScope_(session, row); }
      });
      getSheetData_(SHEET_RESETREQUESTS).forEach(function (row) {
        if (String(row.Status || '') !== 'Menunggu') return;
        const username = String(row.Username || '').trim();
        if (!username || !canHandleReset_(session, username, wargaVisible[username.toLowerCase()])) return;
        resetPin.push({ username: username, nama: wargaNames[username.toLowerCase()] || '', ageDays: ageDays(row.Timestamp), rank: 0 });
      });
    }

    const dataWarga = wargaTerkelola_(session).filter(dataHunianJanggal_).map(function (row) {
      return { username: String(row.Username), nama: String(row.Nama || ''), alasan: getFloorUnitAnomaly8O_(row).reason, ageDays: null, rank: 0 };
    });

    const feedback = [];
    if (session.role === 'super_admin' || session.role === 'teknis') {
      const feedbackSheet = getSheet_(SHEET_APPFEEDBACK);
      if (feedbackSheet) getSheetData_(SHEET_APPFEEDBACK).forEach(function (row) {
        if (!row.Masukan || String(row.Status || 'Baru') !== 'Baru') return;
        feedback.push({ username: String(row.Username || ''), kategori: String(row.Kategori || ''), ageDays: ageDays(row.Timestamp), rank: 0 });
      });
    }

    const agendaUsulan = [];
    if (can_(session, 'informasi') && getSheet_(SHEET_AGENDA_PROPOSALS)) getSheetData_(SHEET_AGENDA_PROPOSALS).forEach(function (row) {
      if (!row.ID || String(row.Status || '') !== 'Menunggu Verifikasi') return;
      agendaUsulan.push({ id: String(row.ID), judul: String(row.Judul || ''), tanggal: agendaDateKey_(row.Tanggal), ageDays: ageDays(row.Timestamp), rank: 0 });
    });
    const result = { aspirasi: pack(aspirasi), resetPin: pack(resetPin), dataWarga: pack(dataWarga), feedback: pack(feedback), agendaUsulan: pack(agendaUsulan) };
    cache.put(cacheKey, JSON.stringify(result), 30);
    return result;
  } catch (err) {
    writeApplicationError_('getPendingWork', err, session.username);
    return { error: true, aspirasi: { total: 0, items: [] }, resetPin: { total: 0, items: [] }, feedback: { total: 0, items: [] } };
  }
}
function getNotificationSummary(sessionToken) {
  let actor = '';
  try {
    const session = requireSession_(sessionToken, ['admin', 'super_admin', 'teknis']);
    actor = session.username;
    const username = session.username;
    const cached = CacheService.getScriptCache().get(notificationSummaryCacheKey_(username));
    if (cached) {
      try { return JSON.parse(cached); } catch (ignore) { invalidateNotificationSummaryCache_(username); }
    }
    const now = new Date().getTime();
    const result = { aspirasi: 0, kepuasan: 0, warga: 0, admin: 0, nomorPenting: 0, nomorDarurat: 0, resetPin: 0, anomaliWarga: 0, agendaUsulan: 0 };
    const wargaRows = wargaTerkelola_(session);
    result.anomaliWarga = wargaRows.filter(dataHunianJanggal_).length;
  const aspirasiSheet = can_(session, 'aspirasi') ? getSheet_(SHEET_DATA) : null;
  if (aspirasiSheet) {
    const aspirasiRows = getSheetData_(SHEET_DATA).filter(function (row) { return aspirasiInScope_(session, row); });
    result.aspirasiTotal = aspirasiRows.length;
    result.aspirasiSudahSelesai = aspirasiRows.filter(function (row) { return String(row.Sudah_Ditindaklanjuti || 'Belum') === 'Sudah'; }).length;
    result.aspirasiBelumSelesai = aspirasiRows.filter(function (row) {
      return String(row.Sudah_Ditindaklanjuti || 'Belum') !== 'Sudah';
    }).length;
    result.aspirasiPrioritasTinggi = aspirasiRows.filter(function (row) {
      if (String(row.Sudah_Ditindaklanjuti || 'Belum') === 'Sudah') return false;
      if (String(row.Prioritas || '') === 'Tinggi') return true;
      const created = notificationDate_(row.Timestamp);
      return created > 0 && (now - created) >= 7 * 86400000;
    }).length;
  }
  // v18 (A4): bulatan Aspirasi = aspirasi BARU (masuk setelah admin ini terakhir membuka
  // halaman Aspirasi) yang statusnya masih Baru. Begitu admin mana pun menindaklanjuti,
  // statusnya berubah dan bulatan hilang untuk semua admin. Perubahan tindak lanjut
  // tidak lagi dihitung sebagai "baru".
  if (aspirasiSheet) {
    const aspirasiLastSeen = getNotificationLastSeen_(username, 'aspirasi');
    if (aspirasiLastSeen === null) setNotificationLastSeen_(username, 'aspirasi');
    else result.aspirasi = getSheetData_(SHEET_DATA).filter(function (row) {
      return aspirasiInScope_(session, row) && aspirationStatusOf_(row) === 'Baru' && notificationDate_(row.Timestamp) > aspirasiLastSeen;
    }).length;
  }
  // v19: usulan agenda menunggu, dengan aturan yang sama seperti aspirasi (A4).
  if (can_(session, 'informasi') && getSheet_(SHEET_AGENDA_PROPOSALS)) {
    // Belum pernah membuka Kelola Agenda: semua usulan yang masih menunggu dihitung.
    const agendaLastSeen = getNotificationLastSeen_(username, 'agendaUsulan') || 0;
    result.agendaUsulan = getSheetData_(SHEET_AGENDA_PROPOSALS).filter(function (row) {
      return String(row.Status || '') === 'Menunggu Verifikasi' && notificationDate_(row.Timestamp) > agendaLastSeen;
    }).length;
  }
  const sources = [
    ['kepuasan', SHEET_KEPUASAN, ['TimeStamp', 'Timestamp']],
    ['warga', SHEET_WARGA, ['CreatedAt', 'ProfileUpdatedAt']],
    ['admin', SHEET_ADMINS, ['CreatedAt', 'UpdatedAt']],
    ['nomorPenting', SHEET_NOMORPENTING, ['CreatedAt', 'UpdatedAt']],
    ['nomorDarurat', SHEET_NOMORDARURAT, ['CreatedAt', 'UpdatedAt']]
  ];
  sources.forEach(function (source) {
    const menu = source[0];
    const needed = { kepuasan: 'kepuasan', warga: 'warga', nomorPenting: 'kontak', nomorDarurat: 'kontak' }[menu];
    if (needed ? !can_(session, needed) : session.role !== 'super_admin') return;
    const sheet = getSheet_(source[1]);
    if (!sheet) return;
    const lastSeen = getNotificationLastSeen_(username, menu);
    if (lastSeen === null) { setNotificationLastSeen_(username, menu); return; }
    result[menu] = countNewNotificationRows_(menu === 'warga' ? wargaRows : getSheetData_(source[1]), lastSeen, source[2]);
  });
  const resetSheet = getSheet_(SHEET_RESETREQUESTS);
  if (resetSheet && (can_(session, 'warga') || session.role === 'teknis')) {
    const visibleNames = {};
    wargaRows.forEach(function (row) { visibleNames[String(row.Username || '').trim().toLowerCase()] = true; });
    const resetLastSeen = getNotificationLastSeen_(username, 'resetPin');
    if (resetLastSeen === null) {
      setNotificationLastSeen_(username, 'resetPin');
    } else {
      result.resetPin = getSheetData_(SHEET_RESETREQUESTS).filter(function (row) {
        return String(row.Status || '') === 'Menunggu' && notificationDate_(row.Timestamp) > resetLastSeen &&
          canHandleReset_(session, String(row.Username || ''), visibleNames[String(row.Username || '').trim().toLowerCase()]);
      }).length;
    }
  }
    if (session.role !== 'admin' || session.akses.hak === null) try { const cap = getSpreadsheetCapacityCached_(); result.kapasitas = { level: cap.level, percent: cap.percent, usedCells: cap.usedCells, limitCells: cap.limitCells, largest: cap.largest }; } catch (ignore) {}
    result.generatedAt = now;
    CacheService.getScriptCache().put(notificationSummaryCacheKey_(username), JSON.stringify(result), 30);
    return result;
  } catch (err) {
    if (!err.akses) writeApplicationError_('getNotificationSummary', err, actor);
    throw err;
  }
}
function markNotificationSeen(sessionToken, menu) {
  const session = requireSession_(sessionToken, ['admin', 'super_admin', 'teknis']);
  const allowed = ['aspirasi', 'kepuasan', 'warga', 'admin', 'nomorPenting', 'nomorDarurat', 'resetPin', 'residentAspirasi', 'agendaUsulan'];
  if (allowed.indexOf(String(menu || '')) < 0) return { success: false, message: 'Menu notifikasi tidak valid.' };
  setNotificationLastSeen_(session.username, String(menu));
  invalidateNotificationSummaryCache_(session.username);
  return { success: true };
}
function markAllNotificationsSeen(sessionToken) {
  const session = requireSession_(sessionToken, ['admin', 'super_admin', 'teknis']);
  ['aspirasi', 'kepuasan', 'warga', 'admin', 'nomorPenting', 'nomorDarurat', 'resetPin', 'agendaUsulan'].forEach(function (menu) {
    setNotificationLastSeen_(session.username, menu);
  });
  invalidateNotificationSummaryCache_(session.username);
  return { success: true };
}
function getResidentNotificationSummary(sessionToken) {
  const session = requireSession_(sessionToken, ['resident']);
  return getCachedJson_('notif-warga:' + String(session.username).toLowerCase(), function () { return hitungNotifikasiWarga_(session.username); }, 180);
}
function hitungNotifikasiWarga_(username) {
  const lastSeen = getNotificationLastSeen_(username, 'residentAspirasi');
  if (lastSeen === null) {
    setNotificationLastSeen_(username, 'residentAspirasi');
    return { updates: 0 };
  }
  const rows = getSheetData_(SHEET_DATA).filter(function (row) {
    const owner = String(row.Email_Pengisi || row.Username || row.Username_Pengisi || '').toLowerCase();
    return owner === String(username || '').toLowerCase();
  });
  const aspirationUpdates = rows.filter(function (row) {
    return Math.max(notificationDate_(row.LastUpdatedAt), notificationDate_(row.UpdatedAt), notificationDate_(row.Tanggal_Tindak_Lanjut)) > lastSeen;
  }).length;
  let feedbackUpdates = 0;
  const feedbackSheet = getSheet_(SHEET_APPFEEDBACK);
  if (feedbackSheet) {
    feedbackUpdates = getSheetData_(SHEET_APPFEEDBACK).filter(function (row) {
      return String(row.Username || '').toLowerCase() === String(username || '').toLowerCase() &&
        notificationDate_(row.UpdatedAt || row.Timestamp) > lastSeen;
    }).length;
  }
  return { updates: aspirationUpdates + feedbackUpdates, aspirationUpdates: aspirationUpdates, feedbackUpdates: feedbackUpdates };
}
function getMyAppFeedback(sessionToken) {
  const session = requireSession_(sessionToken, ['resident']);
  getAppFeedbackSheet_();
  const rows = getSheetData_(SHEET_APPFEEDBACK);
  return rows.filter(function (row) {
    return String(row.Username || '').toLowerCase() === String(session.username || '').toLowerCase();
  }).map(function (row) {
    return {
      timestamp: formatTanggal_(row.Timestamp),
      kategori: String(row.Kategori || ''),
      masukan: String(row.Masukan || ''),
      status: String(row.Status || 'Baru'),
      catatanAdmin: String(row['Catatan Admin'] || ''),
      updatedAt: formatTanggal_(row.UpdatedAt || row.Timestamp)
    };
  }).reverse();
}
function markResidentNotificationSeen(sessionToken) {
  const session = requireSession_(sessionToken, ['resident']);
  setNotificationLastSeen_(session.username, 'residentAspirasi');
  invalidateSmallSheetCache_(['notif-warga:' + String(session.username).toLowerCase()]);
  return { success: true };
}

function getSheetData_(sheetName) {
  const sheet = getSheet_(sheetName);

  if (!sheet) {
    throw new Error('Sheet "' + sheetName + '" tidak ditemukan. Pastikan sudah dibuat di Google Sheets dengan nama persis sama.');
  }

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const rows = values.slice(1);
  return rows
    .filter(function (row) { return row.some(function (cell) { return cell !== ''; }); })
    .map(function (row) {
      const obj = {};
      // Judul kolom ganda: kolom PERTAMA yang berlaku, sama dengan kolom yang ditulis aplikasi (indexOf).
      headers.forEach(function (header, i) { if (!Object.prototype.hasOwnProperty.call(obj, header)) obj[header] = row[i]; });
      return obj;
    });
}
// (v19: definisi ganda ensureSheetColumn_ dihapus; yang berlaku ada di bawah.)
function ensureAspirasiBookColumns_() {
  return withScriptLock_(function () {
    const sheet = getSheet_(SHEET_DATA);
    if (!sheet) throw new Error('Sheet Data Aspirasi tidak ditemukan.');
    ensureSheetColumn_(sheet, 'Lokasi_Masalah');
    ensureSheetColumn_(sheet, 'Lokasi_Masalah_Detail');
    ensureSheetColumn_(sheet, 'Tower');
    ensureSheetColumn_(sheet, 'Lokasi_Tower');
    PAPAN_COLUMNS.forEach(function (header) { ensureSheetColumn_(sheet, header); });
    return true;
  });
}

function isAdminUsername_(username) {
  if (!username) return false;
  if (username.toLowerCase() === String(getSuperAdminConfig_().username).toLowerCase()) return true;
  return getAdminUsernamesCached_().indexOf(username.toLowerCase()) >= 0;
}

// -------------------------------------------------------------------
// v18 (A7) — CACHE SHEET KECIL (60 detik)
// Admins (hanya daftar username), SystemConfig, RefData, dan AppInfo dibaca di
// hampir setiap permintaan. Cache dikosongkan otomatis saat aplikasi mengubahnya
// (bumpSessionVersion_ untuk perubahan admin, upsertSystemConfigValue_ untuk config).
// Perubahan yang diketik langsung di Google Sheets berlaku paling lambat 60 detik.
// -------------------------------------------------------------------
const SMALL_SHEET_CACHE_SECONDS = 60;
const SMALL_SHEET_CACHE_PREFIX = 'sheetcache:v2:';

function getCachedJson_(key, producer, seconds) {
  const cache = CacheService.getScriptCache();
  const raw = cache.get(SMALL_SHEET_CACHE_PREFIX + key);
  if (raw) { try { return JSON.parse(raw); } catch (ignore) {} }
  const value = producer();
  try {
    const json = JSON.stringify(value);
    if (json.length < 90000) cache.put(SMALL_SHEET_CACHE_PREFIX + key, json, seconds || SMALL_SHEET_CACHE_SECONDS);
  } catch (ignore) {}
  return value;
}

function invalidateSmallSheetCache_(keys) {
  try { CacheService.getScriptCache().removeAll((keys || ['admins', 'systemConfig', 'refData', 'appInfo']).map(function (k) { return SMALL_SHEET_CACHE_PREFIX + k; })); } catch (ignore) {}
}

function getAdminUsernamesCached_() { return Object.keys(getAdminAccessMapCached_()); }

function isSuperAdmin_(username) {
  return !!username && username.toLowerCase() === String(getSuperAdminConfig_().username).toLowerCase();
}

function getAppInfoData_() {
  return getCachedJson_('appInfo', function () {
    const info = getSheetData_(SHEET_APPINFO)[0] || {};
    // v25: teks sambutan lama di sheet masih memakai nama lama aplikasi.
    Object.keys(info).forEach(function (key) { if (typeof info[key] === 'string') info[key] = info[key].replace(/Teras Tower 2/gi, 'Teras WAP'); });
    return info;
  });
}

function getSystemConfig_() {
  try {
    // Salinan baru setiap panggilan: pemanggil boleh menambah kunci (mis. ApkVersiTerbaru).
    return Object.assign({}, getCachedJson_('systemConfig', function () {
      const config = {};
      getSheetData_(SHEET_SYSTEMCONFIG).forEach(function (row) { config[row.KEY] = row.VALUE; });
      return config;
    }));
  } catch (e) { return {}; }
}

// ===================================================================
// REF DATA
// ===================================================================
function getRefData() {
  const data = getCachedJson_('refData', function () { return getSheetData_(SHEET_REFDATA); });
  const columns = ['Status_Wisma', 'Lantai', 'Unit', 'Jenis_Aspirasi', 'Kategori', 'Status_Tindak_Lanjut'];
  const result = {};
  columns.forEach(function (col) {
    const values = data
      .map(function (row) { return row[col]; })
      .filter(function (v) { return v !== '' && v !== undefined && v !== null; });
    result[col] = values;
  });
  result.LokasiMasalah = ASPIRATION_LOCATION_TYPES.slice();
  result.Lantai = floorOptions8O_();
  result.LantaiPerTower = {};
  Object.keys(TOWER_FLOORS).forEach(function (tower) { result.LantaiPerTower[tower] = floorOptions8O_(tower); });
  result.Unit = unitSuffixOptions8O_();
  return result;
}



function submitAspirasi(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['resident']);
  payload = payload || {};
  const username = session.username;
  try {
    const profile = getSheetData_(SHEET_WARGA).find(function (row) {
      return String(row.Username || '').toLowerCase() === String(username || '').toLowerCase();
    });
    if (!profile || !(profile.ProfileComplete === true || String(profile.ProfileComplete || '').toLowerCase() === 'true')) {
      throw new Error('Profil warga belum lengkap. Lengkapi profil sebelum mengirim aspirasi.');
    }
    const nama = validateString_(profile.Nama, 'Nama profil', 1, 120);
    const statusWisma = validateString_(profile.Status_Wisma, 'Status di Wisma', 1, 80);
    const normalizedFloorUnit = validateFloorUnit8O_(statusWisma, profile.Lantai, profile.Unit, profile.Tower);
    const tower = wargaTower_(profile) || TOWER_LEGACY;
    const towerInput = String(payload.towerMasalah || '').trim();
    const issueTower = !towerInput ? tower : (towerInput === TOWER_SHARED ? TOWER_SHARED : normalizeTower_(towerInput));
    if (!issueTower) throw new Error('Pilih tower lokasi masalah.');
    const nomorWhatsApp = normalizeWhatsAppNumber_(profile.Nomor_WhatsApp);
    if (!nomorWhatsApp) throw new Error('Nomor WhatsApp pada profil tidak valid. Gunakan 08…, 8…, 62… atau +62…, lalu perbarui Profil Saya.');

    const jenis = validateString_(payload.jenisAspirasi, 'Jenis aspirasi', 1, 30);
    if (['Masukan', 'Kritik', 'Pengaduan'].indexOf(jenis) < 0) throw new Error('Jenis aspirasi tidak valid.');
    const kategori = validateString_(payload.kategori, 'Kategori', 1, 120);
    const categories = getRefData().Kategori || [];
    if (categories.length && categories.indexOf(kategori) < 0) throw new Error('Kategori tidak tersedia pada RefData.');
    const detail = validateString_(payload.detailAspirasi, 'Detail aspirasi', 10, 5000);
    const issueLocation = String(payload.lokasiMasalah || '').trim();
    const issueLocationDetail = String(payload.lokasiMasalahDetail || '').trim();
    if (issueLocation && ASPIRATION_LOCATION_TYPES.indexOf(issueLocation) < 0) throw new Error('Jenis lokasi masalah tidak valid.');
    if (issueLocationDetail.length > 160) throw new Error('Rincian lokasi masalah maksimal 160 karakter.');
    if (issueLocationDetail && !issueLocation) throw new Error('Pilih jenis lokasi masalah terlebih dahulu.');
    if (jenis === 'Pengaduan' && !issueLocation) throw new Error('Pilih jenis lokasi masalah atau pilih Tidak diketahui.');
    const priority = String(payload.prioritas || '').trim();
    if (jenis === 'Pengaduan' && ASPIRATION_PRIORITIES_8L.indexOf(priority) < 0) throw new Error('Prioritas wajib dipilih untuk Pengaduan.');
    if (jenis !== 'Pengaduan' && priority) throw new Error('Prioritas hanya berlaku untuk Pengaduan.');
    const kesediaan = String(payload.kesediaanSwadaya || '').trim();
    if (['Ya', 'Tidak'].indexOf(kesediaan) < 0) throw new Error('Kesediaan swadaya tidak valid.');
    validateFilePayload_(payload.bukti, false);

    ensureAspirasiBookColumns_();

    return withScriptLock_(function () {
      const sheet = getSheet_(SHEET_DATA);
      // v18 (A11): ID selalu teks. ID heksadesimal seperti "12e45678" atau "00012345"
      // bisa diubah Sheets menjadi angka sehingga pencarian ID gagal ("Data tidak ditemukan").
      const id = 'A' + Utilities.getUuid().replace(/-/g, '').substring(0, 9).toUpperCase();
      const timestamp = new Date();
      let buktiLink = '';
      if (payload.bukti) buktiLink = uploadBuktiToDrive_(payload.bukti, id);
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
      const rowValues = {
        ID: id, Timestamp: timestamp, Username: sheetText_(username), Email_Pengisi: sheetText_(username),
        Nama: sheetText_(nama), Status_Wisma: sheetText_(statusWisma),
        Tower: 'Tower ' + tower, Lokasi_Tower: issueTower === TOWER_SHARED ? TOWER_SHARED : 'Tower ' + issueTower,
        Lantai: normalizedFloorUnit.floor, Unit: normalizedFloorUnit.unit,
        Nomor_WhatsApp: sheetText_(nomorWhatsApp), Jenis_Aspirasi: sheetText_(jenis),
        Kategori: sheetText_(kategori), Detail_Aspirasi: sheetText_(detail), Bukti_Pengaduan: buktiLink,
        Lokasi_Masalah: sheetText_(issueLocation), Lokasi_Masalah_Detail: sheetText_(issueLocationDetail),
        Kesediaan_Swadaya: sheetText_(kesediaan), Sudah_Ditindaklanjuti: 'Belum',
        StatusAspirasi: 'Baru', DibacaAdmin: 'Belum Dibaca', StatusUpdatedAt: timestamp,
        StatusUpdatedBy: '', CatatanPenolakan: '', Prioritas: priority
      };
      sheet.appendRow(headers.map(function (header) { return Object.prototype.hasOwnProperty.call(rowValues, header) ? rowValues[header] : ''; }));
      writeAuditLog_('SUBMIT_ASPIRASI', username, id, kategori);
      // v12: notifikasi ke admin. Isi dibuat umum (tanpa nama warga) karena tampil di layar kunci.
      queuePush_({ admins: true, bidang: 'aspirasi', kategori: kategori, tower: issueTower }, { title: 'Aspirasi baru masuk', body: kategori + ' · ' + towerLabel_(issueTower) + '. Ketuk untuk menindaklanjuti.', page: 'admin', tag: 'aspirasi-' + id });
      invalidateAdminNotificationCaches_();
      return { success: true, id: id };
    });
  } catch (err) {
    return { success: false, message: err.message };
  }
}
function uploadBuktiToDrive_(bukti, id) {
  return uploadFileToDrive_(bukti, id, 'Teras Tower 2 - Bukti Pengaduan');
}

function getManagedDriveFolder_(folderName) {
  const propertyKey = DRIVE_FOLDER_PROPERTY_BY_NAME[folderName];
  const props = PropertiesService.getScriptProperties();
  const storedId = propertyKey ? props.getProperty(propertyKey) : '';
  if (storedId) {
    try { return DriveApp.getFolderById(storedId); } catch (err) { props.deleteProperty(propertyKey); }
  }
  // Folder bernama sama yang dibagikan orang lain tidak boleh terpakai.
  const existing = DriveApp.getFoldersByName(folderName);
  let folder = null;
  while (!folder && existing.hasNext()) { const candidate = existing.next(); if (milikSendiri_(candidate)) folder = candidate; }
  if (!folder) folder = DriveApp.createFolder(folderName);
  if (propertyKey) props.setProperty(propertyKey, folder.getId());
  return folder;
}

function milikSendiri_(item) {
  try { return kecil_(item.getOwner().getEmail()) === kecil_(Session.getEffectiveUser().getEmail()); } catch (err) { return false; }
}
function uploadFileToDrive_(fileObj, id, folderName) {
  const folder = getManagedDriveFolder_(folderName);
  const decoded = Utilities.base64Decode(fileObj.base64);
  const blob = Utilities.newBlob(decoded, fileObj.mimeType, id + '_' + fileObj.fileName);
  const file = folder.createFile(blob);
  return file.getUrl();
}

// ===================================================================
// RIWAYAT
// ===================================================================
function getRiwayatSaya(username, sessionToken) {
  const session = requireSession_(sessionToken, SEMUA_PERAN);
  username = session.username;
  const data = getSheetData_(SHEET_DATA);
  return data
    .filter(function (row) {
      // Backward-compatible lookup: older sheets use Email_Pengisi while
      // newer versions may use Username for the same logical owner field.
      const owner = String(row.Email_Pengisi || row.Username || row.Username_Pengisi || '').toLowerCase();
      return owner === String(username || '').toLowerCase();
    })
    .sort(function (a, b) { return new Date(b.Timestamp) - new Date(a.Timestamp); })
    .map(function (row) {
      return {
        id: row.ID,
        timestamp: formatTanggal_(row.Timestamp),
        jenisAspirasi: row.Jenis_Aspirasi,
        kategori: row.Kategori,
        detailAspirasi: row.Detail_Aspirasi,
        towerMasalah: aspirasiTower_(row),
        lokasiMasalah: String(row.Lokasi_Masalah || ''),
        lokasiMasalahDetail: String(row.Lokasi_Masalah_Detail || ''),
        kesediaanSwadaya: row.Kesediaan_Swadaya || '',
        sudahDitindaklanjuti: row.Sudah_Ditindaklanjuti || 'Belum',
        statusAspirasi: ['Baru', 'Dibaca', 'Diselesaikan', 'Ditolak'].indexOf(String(row.StatusAspirasi || '')) >= 0 ? String(row.StatusAspirasi) : (String(row.Sudah_Ditindaklanjuti || 'Belum') === 'Sudah' ? 'Diselesaikan' : 'Dibaca'),
        tampilDiPapan: String(row.Publik || '') === 'Ya',
        prioritas: row.Prioritas || '',
        catatanPenolakan: row.CatatanPenolakan || '',
        catatanTindakLanjut: row.Catatan_Tindak_Lanjut || '',
        tanggalTindakLanjut: row.Tanggal_Tindak_Lanjut ? formatTanggal_(row.Tanggal_Tindak_Lanjut) : '',
        fotoTindakLanjut: !!String(row.Foto_Tindak_Lanjut || '').trim(),
        lastUpdatedAt: row.LastUpdatedAt ? formatTanggal_(row.LastUpdatedAt) : '',
        lastUpdatedBy: row.LastUpdatedBy || '',
        lastUpdateType: row.LastUpdateType || ''
      };
    });
}

function getFollowupPhoto(sessionToken, aspirationId) {
  const session = requireSession_(sessionToken, SEMUA_PERAN);
  const targetId = String(aspirationId || '').trim();
  if (!targetId) throw new Error('ID aspirasi tidak valid.');
  const rows = getSheetData_(SHEET_DATA);
  const row = rows.find(function (item) { return String(item.ID || '').trim() === targetId; });
  if (!row) throw new Error('Aspirasi tidak ditemukan.');
  const owner = String(row.Email_Pengisi || row.Username || row.Username_Pengisi || '').toLowerCase();
  if (session.role === 'resident' && owner !== String(session.username || '').toLowerCase()) {
    throw new Error('Anda tidak memiliki akses ke foto ini.');
  }
  if (session.role !== 'resident' && owner !== String(session.username || '').toLowerCase() && !aspirasiInScope_(session, row)) throw new Error('Anda tidak memiliki akses ke foto ini.');
  const storedUrl = String(row.Foto_Tindak_Lanjut || '').trim();
  const fileIdMatch = storedUrl.match(/[-\w]{25,}/);
  if (!fileIdMatch) throw new Error('Foto tindak lanjut tidak tersedia.');
  const file = DriveApp.getFileById(fileIdMatch[0]);
  const blob = file.getBlob();
  const mime = String(blob.getContentType() || '').toLowerCase();
  if (['image/jpeg', 'image/png', 'image/webp'].indexOf(mime) < 0) throw new Error('Tipe foto tidak didukung.');
  const bytes = blob.getBytes();
  if (bytes.length > 6 * 1024 * 1024) throw new Error('Foto terlalu besar untuk ditampilkan.');
  return { success: true, mimeType: mime, base64: Utilities.base64Encode(bytes) };
}

function formatTanggal_(dateValue) {
  if (!dateValue) return '';
  const date = new Date(dateValue);
  if (isNaN(date.getTime())) return String(dateValue);
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'd MMMM yyyy');
}
function formatTanggalISO_(dateValue) {
  if (!dateValue) return '';
  const date = new Date(dateValue);
  return isNaN(date.getTime()) ? '' : Utilities.formatDate(date, 'UTC', 'yyyy-MM-dd');
}

// ===================================================================
// DASHBOARD ADMIN
// ===================================================================
function getSemuaAspirasi(requesterUsername, sessionToken) {
  const requester = requireSession_(sessionToken, ['admin', 'super_admin'], 'aspirasi');
  ensureAspirasiBookColumns_();
  const data = getSheetData_(SHEET_DATA).filter(function (row) { return aspirasiInScope_(requester, row); });
  const mapped = data.map(function (row) {
    return {
      id: row.ID,
      timestamp: formatTanggal_(row.Timestamp),
      nama: row.Nama,
      statusWisma: row.Status_Wisma,
      tower: normalizeTower_(row.Tower) || TOWER_LEGACY,
      towerMasalah: aspirasiTower_(row),
      lantai: row.Lantai,
      unit: row.Unit,
      nomorWhatsApp: row.Nomor_WhatsApp,
      jenisAspirasi: row.Jenis_Aspirasi,
      kategori: row.Kategori,
      detailAspirasi: row.Detail_Aspirasi,
      lokasiMasalah: String(row.Lokasi_Masalah || ''),
      lokasiMasalahDetail: String(row.Lokasi_Masalah_Detail || ''),
      buktiPengaduan: row.Bukti_Pengaduan || '',
      kesediaanSwadaya: row.Kesediaan_Swadaya || '',
      sudahDitindaklanjuti: row.Sudah_Ditindaklanjuti || 'Belum',
      catatanTindakLanjut: row.Catatan_Tindak_Lanjut || '',
      fotoTindakLanjut: !!String(row.Foto_Tindak_Lanjut || '').trim(),
      adminPenangan: row.Admin_Penangan || row.Admin_Tindak_Lanjut || '',
      statusAspirasi: ['Baru', 'Dibaca', 'Diselesaikan', 'Ditolak'].indexOf(String(row.StatusAspirasi || '')) >= 0 ? String(row.StatusAspirasi) : (String(row.Sudah_Ditindaklanjuti || 'Belum') === 'Sudah' ? 'Diselesaikan' : 'Dibaca'),
      catatanPenolakan: row.CatatanPenolakan || '',
      lastUpdatedAt: row.LastUpdatedAt ? formatTanggal_(row.LastUpdatedAt) : '',
      lastUpdatedBy: row.LastUpdatedBy || '',
      lastUpdateType: row.LastUpdateType || '',
      publik: String(row.Publik || '') === 'Ya',
      judulPublik: String(row.JudulPublik || ''),
      lokasiPublik: String(row.LokasiPublik || ''),
      catatanPublik: String(row.CatatanPublik || ''),
      tanggalISO: formatTanggalISO_(row.Timestamp),
      prioritas: row.Prioritas || ''
    };
  });
  const now = new Date();
  mapped.forEach(function (item) {
    if (!item.prioritas) {
      const created = item.tanggalISO ? new Date(item.tanggalISO) : null;
      const ageDays = created && !isNaN(created.getTime()) ? Math.floor((now - created) / 86400000) : 0;
      item.prioritas = item.jenisAspirasi === 'Pengaduan' ? 'Rendah' : (item.sudahDitindaklanjuti !== 'Sudah' && ageDays >= 7 ? 'Tinggi' : 'Normal');
    }
  });
  mapped.sort(function (a, b) {
    if (a.sudahDitindaklanjuti !== b.sudahDitindaklanjuti) {
      return a.sudahDitindaklanjuti === 'Sudah' ? 1 : -1;
    }
    return 0;
  });
  const summary = { total: mapped.length, baru: 0, dibaca: 0, diselesaikan: 0, ditolak: 0, belum: 0, sudah: 0, prioritasTinggi: 0, kategori: {} };
  mapped.forEach(function (item) {
    summary[item.statusAspirasi === 'Diselesaikan' ? 'diselesaikan' : item.statusAspirasi === 'Ditolak' ? 'ditolak' : item.statusAspirasi === 'Baru' ? 'baru' : 'dibaca']++;
    if (item.sudahDitindaklanjuti === 'Sudah') summary.sudah++; else summary.belum++;
    if (item.prioritas === 'Sangat Tinggi' || item.prioritas === 'Tinggi') summary.prioritasTinggi++;
    const key = item.kategori || 'Tanpa kategori';
    summary.kategori[key] = (summary.kategori[key] || 0) + 1;
  });
  return { authorized: true, data: mapped, summary: summary };
}

function updateTindakLanjut(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin'], 'aspirasi');
  payload.username = session.username;
  payload.adminUsername = session.username;
  if (!isAdminUsername_(payload.adminUsername)) {
    return { success: false, message: 'Anda tidak memiliki akses admin.' };
  }
  const targetId = String(payload && payload.id != null ? payload.id : '').trim();
  if (!targetId) return { success: false, message: 'ID data tidak valid.' };
  // v18: withScriptLock_ (bukan kunci manual) agar notifikasi push dikirim SETELAH kunci dilepas.
  try {
    return withScriptLock_(function () {
      const sheet = getSheet_(SHEET_DATA);
      const values = sheet.getDataRange().getValues();
      let headers = values[0];
      const idCol = headers.indexOf('ID');
      const statusCol = headers.indexOf('Sudah_Ditindaklanjuti');
      const status8Col = ensureSheetColumn_(sheet, 'StatusAspirasi');
      const readCol = ensureSheetColumn_(sheet, 'DibacaAdmin');
      const statusUpdatedCol = ensureSheetColumn_(sheet, 'StatusUpdatedAt');
      const statusUpdatedByCol = ensureSheetColumn_(sheet, 'StatusUpdatedBy');
      const rejectionCol = ensureSheetColumn_(sheet, 'CatatanPenolakan');
      const catatanColNumber = ensureSheetColumn_(sheet, 'Catatan_Tindak_Lanjut');
      const tanggalColNumber = ensureSheetColumn_(sheet, 'Tanggal_Tindak_Lanjut');
      const fotoTlColNumber = ensureSheetColumn_(sheet, 'Foto_Tindak_Lanjut');
      const adminColNumber = headers.indexOf('Admin_Penangan') >= 0
        ? headers.indexOf('Admin_Penangan') + 1
        : headers.indexOf('Admin_Tindak_Lanjut') >= 0
          ? headers.indexOf('Admin_Tindak_Lanjut') + 1
          : ensureSheetColumn_(sheet, 'Admin_Penangan');
      headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
      const lastUpdatedCol = ensureSheetColumn_(sheet, 'LastUpdatedAt');
      const lastUpdatedByCol = ensureSheetColumn_(sheet, 'LastUpdatedBy');
      const lastUpdateTypeCol = ensureSheetColumn_(sheet, 'LastUpdateType');

      for (let i = 1; i < values.length; i++) {
        if (String(values[i][idCol] == null ? '' : values[i][idCol]).trim() === targetId) {
          const rowObject = {};
          values[0].forEach(function (header, c) { rowObject[header] = values[i][c]; });
          if (!aspirasiInScope_(session, rowObject)) return { success: false, message: 'Aspirasi ini di luar bidang atau tower Anda.' };
          const previousStatus = String(values[i][statusCol] || 'Belum');
          const nextStatus = String(payload.status || 'Dibaca');
          if (['Diselesaikan', 'Ditolak', 'Dibaca'].indexOf(nextStatus) < 0) return { success: false, message: 'Status tindak lanjut tidak valid.' };
          if (nextStatus === 'Ditolak' && !String(payload.catatan || '').trim()) return { success: false, message: 'Catatan wajib diisi jika aspirasi Ditolak.' };
          const status8 = nextStatus === 'Diselesaikan' ? 'Diselesaikan' : nextStatus === 'Ditolak' ? 'Ditolak' : 'Dibaca';
          const updateType = previousStatus !== nextStatus
            ? 'Status ' + previousStatus + ' menjadi ' + nextStatus
            : (String(payload.catatan || '').trim() ? 'Catatan tindak lanjut diperbarui' : 'Data tindak lanjut diperbarui');
          sheet.getRange(i + 1, statusCol + 1).setValue(nextStatus === 'Diselesaikan' ? 'Sudah' : 'Belum');
          sheet.getRange(i + 1, status8Col).setValue(status8);
          sheet.getRange(i + 1, readCol).setValue('Sudah Dibaca');
          sheet.getRange(i + 1, statusUpdatedCol).setValue(new Date());
          sheet.getRange(i + 1, statusUpdatedByCol).setValue(payload.adminUsername);
          if (rejectionCol > 0) sheet.getRange(i + 1, rejectionCol).setValue(nextStatus === 'Ditolak' ? sheetText_(String(payload.catatan || '')) : '');
          sheet.getRange(i + 1, catatanColNumber).setValue(sheetText_(payload.catatan));
          sheet.getRange(i + 1, tanggalColNumber).setValue(nextStatus === 'Diselesaikan' ? new Date() : '');
          if (adminColNumber > 0) sheet.getRange(i + 1, adminColNumber).setValue(nextStatus === 'Diselesaikan' ? payload.adminUsername : '');
          if (payload.foto) {
            validateFilePayload_(payload.foto, false);
            const fotoLink = uploadFileToDrive_(payload.foto, targetId + '_TL', 'Teras Tower 2 - Foto Tindak Lanjut');
            sheet.getRange(i + 1, fotoTlColNumber).setValue(fotoLink);
          }
          sheet.getRange(i + 1, lastUpdatedCol).setValue(new Date());
          sheet.getRange(i + 1, lastUpdatedByCol).setValue(payload.adminUsername);
          sheet.getRange(i + 1, lastUpdateTypeCol).setValue(updateType);
          // v19: waktu untuk linimasa Papan Tindak Lanjut dan rata-rata waktu tanggap.
          const dibacaPadaCol = ensureSheetColumn_(sheet, 'DibacaPada');
          const selesaiPadaCol = ensureSheetColumn_(sheet, 'SelesaiPada');
          if (!values[i][dibacaPadaCol - 1]) sheet.getRange(i + 1, dibacaPadaCol).setValue(new Date());
          if (status8 === 'Diselesaikan') { if (!values[i][selesaiPadaCol - 1]) sheet.getRange(i + 1, selesaiPadaCol).setValue(new Date()); }
          else if (values[i][selesaiPadaCol - 1]) sheet.getRange(i + 1, selesaiPadaCol).setValue('');
          invalidatePapanCache_();
          writeAuditLog_('UPDATE_TINDAK_LANJUT', payload.adminUsername, targetId, updateType);
          // v12: kabari warga pengirim hanya bila statusnya benar-benar berubah.
          const ownerCol = headers.indexOf('Username');
          const owner = ownerCol >= 0 ? String(values[i][ownerCol] || '').trim() : '';
          // Bandingkan dengan StatusAspirasi lama (bukan kolom Sudah/Belum), dibaca sebelum diubah.
          const previousStatus8 = String(values[i][status8Col - 1] || '').trim();
          if (owner && previousStatus8 !== status8) {
            const pushBody = nextStatus === 'Diselesaikan' ? 'Aspirasi Anda telah diselesaikan pengurus.'
              : nextStatus === 'Ditolak' ? 'Aspirasi Anda tidak dapat ditindaklanjuti. Ketuk untuk melihat catatan pengurus.'
              : 'Aspirasi Anda sudah dibaca pengurus.';
            queuePush_({ usernames: [owner] }, { title: 'Aspirasi Anda diperbarui', body: pushBody, page: 'riwayat' });
          }
          // v18: kabari admin lain bahwa aspirasi BARU ini sudah ditangani. Memakai tag yang
          // sama dengan notifikasi "Aspirasi baru masuk", sehingga di HP admin lain notifikasi
          // lama diganti (bukan ditambah).
          if (previousStatus8 === 'Baru' && status8 !== 'Baru') {
            const kategoriCol = headers.indexOf('Kategori');
            queuePush_({ admins: true, bidang: 'aspirasi', kategori: String(rowObject.Kategori || ''), tower: aspirasiTower_(rowObject), excludeUsernames: [session.username] }, {
              title: 'Aspirasi sudah ditangani',
              body: (kategoriCol >= 0 ? String(values[i][kategoriCol] || '') + ' · ' : '') + status8 + ' oleh ' + session.username,
              page: 'admin', tag: 'aspirasi-' + targetId
            });
          }
          invalidateAdminNotificationCaches_();
          return { success: true };
        }
      }
      // v18 (A11): catat agar penyebabnya bisa ditelusuri, dan beri tahu admin langkahnya.
      writeApplicationError_('updateTindakLanjut', new Error('ID aspirasi tidak ditemukan: ' + targetId + ' (kolom ID ' + (idCol >= 0 ? 'ada' : 'TIDAK ADA') + ', ' + (values.length - 1) + ' baris)'), session.username);
      return { success: false, notFound: true, message: 'Data tidak ditemukan. Daftar aspirasi dimuat ulang; coba lagi. Bila tetap gagal, laporkan ID ' + targetId + ' ke Super Admin.' };
    });
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// v18 (A11): dijalankan pemicu harian. Mengisi ID aspirasi yang kosong dan mengganti ID
// kembar (mis. baris yang disalin manual di Sheets) agar tindak lanjut tidak salah baris
// atau gagal dengan "Data tidak ditemukan".
function repairAspirasiIds_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_DATA);
  if (!sheet || sheet.getLastRow() < 2) return { kosong: 0, kembar: 0 };
  const values = sheet.getDataRange().getValues();
  const idCol = values[0].map(String).indexOf('ID');
  if (idCol < 0) return { kosong: 0, kembar: 0, catatan: 'kolom ID tidak ada' };
  const seen = {};
  const fixed = { kosong: 0, kembar: 0 };
  for (let i = 1; i < values.length; i++) {
    const rowHasData = values[i].some(function (v, c) { return c !== idCol && String(v == null ? '' : v).trim() !== ''; });
    if (!rowHasData) continue;
    const id = String(values[i][idCol] == null ? '' : values[i][idCol]).trim();
    if (id && !seen[id]) { seen[id] = true; continue; }
    const fresh = 'A' + Utilities.getUuid().replace(/-/g, '').substring(0, 9).toUpperCase();
    sheet.getRange(i + 1, idCol + 1).setValue(fresh);
    seen[fresh] = true;
    if (id) fixed.kembar++; else fixed.kosong++;
  }
  if (fixed.kosong || fixed.kembar) writeAuditLog_('PERBAIKI_ID_ASPIRASI', 'sistem', SHEET_DATA, JSON.stringify(fixed));
  return fixed;
}

// ===================================================================
// NOMOR PENTING & DARURAT
// ===================================================================
// v17: versi publik hanya untuk halaman Kelola (admin). Warga membaca lewat getKontakData.
function getNomorPentingData_() { return getSheetData_(SHEET_NOMORPENTING); }
function getNomorPenting(sessionToken) {
  requireSession_(sessionToken, ['admin', 'super_admin'], 'kontak');
  return getNomorPentingData_();
}
// v15: pastikan sheet punya kolom berjudul `header`; kembalikan nomor kolomnya (1-based).
function ensureSheetColumn_(sheet, header) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  const found = headers.indexOf(header);
  if (found >= 0) return found + 1;
  const col = headers.join('') === '' ? 1 : lastCol + 1;
  sheet.getRange(1, col).setValue(header);
  return col;
}
function getNomorDaruratData_() { return getSheetData_(SHEET_NOMORDARURAT); }
function getNomorDarurat(sessionToken) {
  requireSession_(sessionToken, ['admin', 'super_admin'], 'kontak');
  return getNomorDaruratData_();
}

function saveNomorPenting(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin'], 'kontak');
  if (!isAdminUsername_(session.username)) return { success: false, message: 'Anda tidak memiliki akses admin.' };
  try {
    const input = Array.isArray(payload && payload.data) ? payload.data : [];
    if (input.length > 100) throw new Error('Maksimal 100 nomor penting.');
    const kategoriAllowed = ['Pengelola', 'Keamanan', 'Lainnya'];
    const rows = input.map(function (item) {
      return [sheetText_(validateString_(item && item.nama, 'Nama kontak', 1, 120)), sheetText_(validateString_(item && item.nomor, 'Nomor kontak', 1, 250))];
    });
    const kategori = input.map(function (item) {
      const value = String(item && item.kategori || 'Lainnya');
      return [kategoriAllowed.indexOf(value) >= 0 ? value : 'Lainnya'];
    });
    return withScriptLock_(function () {
      const sheet = getSheet_(SHEET_NOMORPENTING);
      const kategoriCol = ensureSheetColumn_(sheet, 'Kategori');
      const lastRow = sheet.getLastRow();
      if (lastRow > 1) { sheet.getRange(2, 1, lastRow - 1, 2).clearContent(); sheet.getRange(2, kategoriCol, lastRow - 1, 1).clearContent(); }
      if (rows.length) { sheet.getRange(2, 1, rows.length, 2).setValues(rows); sheet.getRange(2, kategoriCol, rows.length, 1).setValues(kategori); }
      writeAuditLog_('UPDATE_NOMOR_PENTING', session.username, SHEET_NOMORPENTING, 'rows=' + rows.length);
      return { success: true };
    });
  } catch (err) { return { success: false, message: err.message }; }
}

function saveNomorDarurat(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin'], 'kontak');
  if (!isAdminUsername_(session.username)) return { success: false, message: 'Anda tidak memiliki akses admin.' };
  try {
    const input = Array.isArray(payload && payload.data) ? payload.data : [];
    if (input.length > 100) throw new Error('Maksimal 100 nomor darurat.');
    const rows = input.map(function (item) {
      const kategori = validateString_(item && item.kategori, 'Kategori kontak', 1, 80);
      return [sheetText_(kategori), sheetText_(validateString_(item && item.nama, 'Nama kontak', 1, 120)), sheetText_(validateString_(item && item.nomor, 'Nomor kontak', 1, 250))];
    });
    return withScriptLock_(function () {
      const sheet = getSheet_(SHEET_NOMORDARURAT);
      const lastRow = sheet.getLastRow();
      if (lastRow > 1) sheet.getRange(2, 1, lastRow - 1, 3).clearContent();
      if (rows.length) sheet.getRange(2, 1, rows.length, 3).setValues(rows);
      writeAuditLog_('UPDATE_NOMOR_DARURAT', session.username, SHEET_NOMORDARURAT, 'rows=' + rows.length);
      return { success: true };
    });
  } catch (err) { return { success: false, message: err.message }; }
}

// ===================================================================
// KELOLA ADMIN (HANYA SUPERADMIN)
// ===================================================================
function getAllAdmins(requesterUsername, sessionToken) {
  const requester = requireSession_(sessionToken, ['super_admin', 'teknis']);
  const data = getSheetData_(SHEET_ADMINS).filter(function (row) { return String(row.Username || '').trim() && !isSuperAdmin_(String(row.Username)); }).map(function (row) {
    const access = readAdminAccess_(row);
    return { Username: String(row.Username), Keterangan: row.Keterangan || '', super: access.super, hak: access.hak, kategori: access.kategori, tower: access.tower };
  }).filter(function (item) { return requester.role !== 'teknis' || item.super; });
  return {
    authorized: true, data: data, teknis: requester.role === 'teknis', akunTeknis: requester.akunTeknis,
    jumlahSuper: pengurusSuperNames_().length, bidang: ADMIN_PERMISSIONS, kategori: (getRefData().Kategori || []).map(String), tower: Object.keys(TOWER_FLOORS)
  };
}

function addAdmin(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['super_admin', 'teknis']);
  payload.adminUsername = session.username;
  const username = String(payload.username || '').trim().toLowerCase();
  const pin = String(payload.pin || '').trim();
  const keterangan = String(payload.keterangan || '').trim();

  if (!/^[a-z0-9][a-z0-9_.@+-]{2,79}$/.test(username)) return { success: false, message: 'Username Admin tidak valid.' };
  if (isReservedSuperAdminUsername_(username)) return { success: false, message: 'Username ini milik Super Admin dan tidak bisa dijadikan Admin.' };
  if (keterangan.length > 120) return { success: false, message: 'Keterangan maksimal 120 karakter.' };
  if (!username || !pin) {
    return { success: false, message: 'Username/Email dan PIN wajib diisi.' };
  }
  if (pin.length !== 6 || !/^\d{6}$/.test(pin)) {
    return { success: false, message: 'PIN harus 6 digit angka.' };
  }
  if (isWeakPin_(pin)) return { success: false, message: WEAK_PIN_MESSAGE };

  try {
    const access = parseAccessInput_(payload.akses);
    if (session.role === 'teknis' && access.Peran !== PERAN_SUPER) return { success: false, message: 'Akun teknis hanya bisa mengangkat Super Admin Pengurus.' };
    const pinHash = makePinHash_(pin);
    return withScriptLock_(function () {
      const existing = getSheetData_(SHEET_ADMINS);
      if (existing.some(function (row) { return row.Username && String(row.Username).toLowerCase() === username.toLowerCase(); })) {
        return { success: false, message: 'Username tersebut sudah terdaftar sebagai admin.' };
      }
      // v24: satu orang satu PIN. Akun warga diangkat lewat Kelola Warga agar tidak ada akun kembar.
      if (getSheetData_(SHEET_WARGA).some(function (row) { return String(row.Username || '').trim().toLowerCase() === username; })) {
        return { success: false, message: 'Username ini sudah dipakai akun warga. Angkat sebagai Admin dari Kelola Warga.' };
      }
      appendAdminRow_(username, pinHash, keterangan, access);
      bumpSessionVersion_(username);
      writeAuditLog_('ADD_ADMIN', payload.adminUsername, username, accessSummary_(access));
      if (access.Peran === PERAN_SUPER) notifySuperChange_(session.username, 'Super Admin baru', username + ' ditambahkan oleh ' + session.username + '.');
      return { success: true };
    });
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function removeAdmin(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['super_admin']);
  const adminUsername = session.username;
  const target = String(payload && payload.username || '').trim();
  if (!target) return { success: false, message: 'Username admin tidak valid.' };
  if (target.toLowerCase() === String(adminUsername).toLowerCase()) return { success: false, message: 'Anda tidak bisa mencabut akun sendiri.' };
  try {
    return withScriptLock_(function () {
      const before = adminAccessOf_(target);
      if (before && before.super && pengurusSuperNames_().length <= 1) return { success: false, message: 'Ini satu-satunya Super Admin Pengurus. Angkat penggantinya dulu.' };
      const sheet = getSheet_(SHEET_ADMINS);
      const values = sheet.getDataRange().getValues();
      const headers = values[0] || [];
      const usernameCol = headers.indexOf('Username');
      if (usernameCol < 0) return { success: false, message: 'Kolom Username tidak ditemukan.' };
      let removed = false;
      for (let i = values.length - 1; i >= 1; i--) {
        if (String(values[i][usernameCol] || '').toLowerCase() === target.toLowerCase()) {
          sheet.deleteRow(i + 1);
          removed = true;
        }
      }
      if (removed) {
        bumpSessionVersion_(target);
        writeAuditLog_('REMOVE_ADMIN', adminUsername, target, 'Dari Kelola Admin; sesi dicabut');
        if (before && before.super) notifySuperChange_(adminUsername, 'Super Admin dicabut', target + ' dicabut oleh ' + adminUsername + '.');
      }
      return { success: true, removed: removed };
    });
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ===================================================================
// KUSTOMISASI (FIXED - with bgImage upload support)
// ===================================================================
function updateSystemConfig(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['super_admin', 'teknis']);
  if (!isAdminUsername_(session.username)) {
    return { success: false, message: 'Anda tidak memiliki akses admin.' };
  }
  try {
    return withScriptLock_(function () {
      const cfg = payload.config || {};

      // Upload background image (jika ada) -> file publik agar bisa dipakai sebagai gambar
      let bgImageUrl = '';
      if (payload.bgImage) {
        validateFilePayload_(payload.bgImage, true);
        bgImageUrl = uploadPublicImage_(payload.bgImage, 'bg_' + Date.now(), 'Teras Tower 2 - Background Images');
        cfg.BackgroundImage = bgImageUrl;
      }

      const color = String(cfg.PrimaryColor || '').trim();
      if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error('Warna utama harus berformat #RRGGBB.');
      const bg = String(cfg.BackgroundImage || '').trim();
      if (bg && !/^https:\/\/[^\s"'()<>\\]+$/i.test(bg)) {
        throw new Error('URL background harus diawali https:// dan tidak boleh mengandung spasi atau tanda kutip.');
      }

      // upsert: baris dibuat otomatis kalau belum ada di sheet SystemConfig
      if (color) upsertSystemConfigValue_('PrimaryColor', color);
      upsertSystemConfigValue_('BackgroundImage', bg);
      writeAuditLog_('UPDATE_THEME', session.username, 'SystemConfig', 'Warna/background diperbarui');

      const result = { success: true };
      if (bgImageUrl) result.bgImageUrl = bgImageUrl;
      return result;
    });
  } catch (err) {
    writeApplicationError_('updateSystemConfig', err, session.username);
    return { success: false, message: err.message };
  }
}

// ===================================================================
// BANNER CAROUSEL (Beranda)
// Disimpan sebagai JSON di SystemConfig, key = BannerList
// ===================================================================
function uploadPublicImage_(fileObj, id, folderName) {
  const folder = getManagedDriveFolder_(folderName);
  const decoded = Utilities.base64Decode(fileObj.base64);
  const blob = Utilities.newBlob(decoded, fileObj.mimeType, id + '_' + fileObj.fileName);
  const file = folder.createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    file.setTrashed(true);
    throw new Error('Drive tidak mengizinkan berbagi publik untuk banner (kebijakan akun/Workspace).');
  }
  return 'https://lh3.googleusercontent.com/d/' + file.getId();
}

function upsertSystemConfigValue_(key, value) {
  invalidateSmallSheetCache_(['systemConfig']);
  const sheet = getSheet_(SHEET_SYSTEMCONFIG);
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const keyCol = headers.indexOf('KEY');
  const valCol = headers.indexOf('VALUE');
  if (keyCol < 0 || valCol < 0) throw new Error('Sheet SystemConfig harus memiliki kolom KEY dan VALUE.');
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][keyCol]) === key) { sheet.getRange(i + 1, valCol + 1).setValue(value); invalidateSmallSheetCache_(['systemConfig']); return; }
  }
  const row = new Array(headers.length).fill('');
  row[keyCol] = key;
  row[valCol] = value;
  sheet.appendRow(row);
  invalidateSmallSheetCache_(['systemConfig']);
}

function saveBanners(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin'], 'konten');
  if (!isAdminUsername_(session.username)) return { success: false, message: 'Anda tidak memiliki akses admin.' };
  try {
    return withScriptLock_(function () {
      const items = Array.isArray(payload.banners) ? payload.banners : [];
      if (items.length > BANNER_MAX) throw new Error('Maksimal ' + BANNER_MAX + ' banner.');
      const saved = items.map(function (item, i) {
        let url = String(item.url || '');
        const id = 'b' + Date.now().toString(36) + i;
        if (item.upload) {
          validateFilePayload_(item.upload, true);
          url = uploadPublicImage_(item.upload, id, BANNER_FOLDER);
        } else if (!/^https:\/\/lh3\.googleusercontent\.com\/d\/[A-Za-z0-9_-]+$/.test(url)) {
          throw new Error('URL banner ke-' + (i + 1) + ' tidak valid.');
        }
        const link = String(item.link || '').trim();
        if (link && !/^https?:\/\/[^\s<>"'\\]+$/i.test(link)) {
          throw new Error('Link banner ke-' + (i + 1) + ' harus diawali http:// atau https://');
        }
        return { id: id, url: url, link: link.substring(0, 500), aktif: item.aktif !== false };
      });
      const json = JSON.stringify(saved);
      upsertSystemConfigValue_(BANNER_CONFIG_KEY, json);
      writeAuditLog_('UPDATE_BANNERS', session.username, 'SystemConfig', saved.length + ' banner');
      return { success: true, bannerList: json };
    });
  } catch (err) {
    writeApplicationError_('saveBanners', err, session.username);
    return { success: false, message: err.message };
  }
}

// ===================================================================
// MASUKAN PENGEMBANGAN APLIKASI
// ===================================================================
function getAppFeedbackSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_APPFEEDBACK);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_APPFEEDBACK);
    sheet.appendRow(['Timestamp', 'Username', 'Nama', 'Kategori', 'Masukan', 'Status', 'Catatan Admin', 'UpdatedAt', 'UpdatedBy', 'Dibaca']);
  } else {
    const lastColumn = Math.max(sheet.getLastColumn(), 1);
    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(String);
    if (headers.indexOf('Dibaca') < 0) {
      const readCol = lastColumn + 1;
      sheet.getRange(1, readCol).setValue('Dibaca');
      if (sheet.getLastRow() > 1) sheet.getRange(2, readCol, sheet.getLastRow() - 1, 1).setValue('Sudah Dibaca');
    }
  }
  return sheet;
}

// v18: dibungkus kunci tulis. Fungsi ini mencari nomor baris lalu menulis ke baris itu;
// tanpa kunci, penghapusan baris oleh proses lain di antaranya bisa menggeser target.
function submitAppFeedback(payload) {
  try {
    return withScriptLock_(function () { return submitAppFeedbackUnlocked_(payload); });
  } catch (err) {
    if (err.akses) return { success: false, message: err.message };
    writeApplicationError_('submitAppFeedback', err, 'sistem');
    return { success: false, message: 'Server sedang sibuk. Coba lagi sebentar.' };
  }
}

function submitAppFeedbackUnlocked_(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['resident']);
  const kategori = validateString_(payload && payload.kategori, 'Kategori', 1, 40);
  const masukan = validateString_(payload && payload.masukan, 'Masukan', 10, 1000);
  const nama = String(payload && payload.nama || '').trim().substring(0, 120);
  const sheet = getAppFeedbackSheet_();
  sheet.appendRow([new Date(), sheetText_(session.username), sheetText_(nama), sheetText_(kategori), sheetText_(masukan), 'Dipertimbangkan', '', new Date(), sheetText_(session.username), 'Belum Dibaca']);
  return { success: true };
}

function getAppFeedback(sessionToken) {
  const session = requireSession_(sessionToken, ['super_admin', 'teknis']);
  const sheet = getAppFeedbackSheet_();
  const rows = getSheetData_(SHEET_APPFEEDBACK);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  const readCol = headers.indexOf('Dibaca');
  const data = rows.map(function (row, index) {
    const unread = String(row.Dibaca || 'Belum Dibaca') !== 'Sudah Dibaca';
    return {
      timestamp: formatTanggal_(row.Timestamp),
      username: String(row.Username || ''),
      nama: String(row.Nama || ''),
      kategori: String(row.Kategori || ''),
      masukan: String(row.Masukan || ''),
      status: String(row.Status || 'Dipertimbangkan'),
      catatanAdmin: String(row['Catatan Admin'] || ''),
      unread: unread,
      rowNumber: index + 2
    };
  });
  return { authorized: true, data: data.reverse() };
}

// v18: dibungkus kunci tulis. Fungsi ini mencari nomor baris lalu menulis ke baris itu;
// tanpa kunci, penghapusan baris oleh proses lain di antaranya bisa menggeser target.
function markAppFeedbackSeen(sessionToken) {
  try {
    return withScriptLock_(function () { return markAppFeedbackSeenUnlocked_(sessionToken); });
  } catch (err) {
    if (err.akses) return { success: false, message: err.message };
    writeApplicationError_('markAppFeedbackSeen', err, 'sistem');
    return { success: false, message: 'Server sedang sibuk. Coba lagi sebentar.' };
  }
}

function markAppFeedbackSeenUnlocked_(sessionToken) {
  requireSession_(sessionToken, ['super_admin', 'teknis']);
  const sheet = getAppFeedbackSheet_();
  const headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(String);
  const readCol = headers.indexOf('Dibaca');
  const rows = Math.max(0, sheet.getLastRow() - 1);
  if (readCol >= 0 && rows > 0) sheet.getRange(2, readCol + 1, rows, 1).setValues(Array.from({ length: rows }, function () { return ['Sudah Dibaca']; }));
  return { success: true, marked: rows };
}

function updateAppFeedback(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['super_admin', 'teknis']);
  const rowNumber = Number(payload && payload.rowNumber);
  const status = validateString_(payload && payload.status, 'Status', 1, 30);
  const catatan = sheetText_(String(payload && payload.catatanAdmin || '').trim().substring(0, 500));
  if (!Number.isInteger(rowNumber) || rowNumber < 2) return { success: false, message: 'Baris masukan tidak valid.' };
  return withScriptLock_(function () {
    const sheet = getAppFeedbackSheet_();
    if (rowNumber > sheet.getLastRow()) return { success: false, message: 'Masukan tidak ditemukan.' };
    const headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0];
    const usernameCol = headers.indexOf('Username');
    const feedbackOwner = usernameCol >= 0 ? String(sheet.getRange(rowNumber, usernameCol + 1).getValue() || '') : '';
    if (['Dipertimbangkan', 'Diterapkan', 'Ditolak'].indexOf(status) < 0) return { success: false, message: 'Status masukan tidak valid.' };
    const statusCol = headers.indexOf('Status');
    const noteCol = headers.indexOf('Catatan Admin');
    const updatedAtCol = headers.indexOf('UpdatedAt');
    const updatedByCol = headers.indexOf('UpdatedBy');
    if (statusCol < 0 || noteCol < 0) return { success: false, message: 'Struktur sheet AppFeedback belum lengkap.' };
    sheet.getRange(rowNumber, statusCol + 1).setValue(status);
    sheet.getRange(rowNumber, noteCol + 1).setValue(catatan);
    if (updatedAtCol >= 0) sheet.getRange(rowNumber, updatedAtCol + 1).setValue(new Date());
    if (updatedByCol >= 0) sheet.getRange(rowNumber, updatedByCol + 1).setValue(session.username);
    writeAuditLog_('UPDATE_APP_FEEDBACK', session.username, String(rowNumber), status);
    invalidateNotificationSummaryCache_(feedbackOwner);
    invalidateAdminNotificationCaches_();
    return { success: true };
  });
}

// ===================================================================
// KEPUASAN LAYANAN (NEW)
// ===================================================================


function isSameMinggu_(date1, date2) {
  const d1 = new Date(date1);
  const d2 = new Date(date2);
  d1.setHours(0, 0, 0, 0);
  d2.setHours(0, 0, 0, 0);
  const day1 = d1.getDay();
  const day2 = d2.getDay();
  const start1 = new Date(d1);
  start1.setDate(d1.getDate() - day1);
  const start2 = new Date(d2);
  start2.setDate(d2.getDate() - day2);
  return start1.getTime() === start2.getTime();
}

function getKepuasanData_() {
  try {
    return getSheetData_(SHEET_KEPUASAN);
  } catch (e) {
    return [];
  }
}

// Dipanggil di setiap bukaan Beranda: cukup dihitung ulang tiap 5 menit atau saat ada penilaian baru.
function getRekapKepuasan() { return getCachedJson_('rekapKepuasan', hitungRekapKepuasan_, 300); }
function hitungRekapKepuasan_() {
  const data = getKepuasanData_();
  const result = {};
  KATEGORI_KEPUASAN.forEach(function (kat) {
    const items = data.filter(function (row) { return row.Kategori === kat; });
    const total = items.reduce(function (sum, row) { return sum + (Number(row.Skor) || 0); }, 0);
    result[kat] = items.length > 0 ? total / items.length : 0;
  });
  // Rata-rata global
  const allSkor = data.map(function (row) { return Number(row.Skor) || 0; });
  result.global = allSkor.length > 0 ? allSkor.reduce(function (a, b) { return a + b; }, 0) / allSkor.length : 0;
  result.jumlahResponden = [...new Set(data.map(function (row) { return row.Username; }))].length;
  return result;
}

function getMyKepuasanThisWeek(username, sessionToken) {
  const session = requireSession_(sessionToken, SEMUA_PERAN);
  username = session.username;
  const data = getKepuasanData_();
  const now = new Date();
  return data.filter(function (row) {
    return String(row.Username || '').toLowerCase() === username.toLowerCase() &&
      isSameMinggu_(row.TimeStamp, now);
  }).map(function (row) { return row.Kategori; });
}

function submitKepuasan(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  try {
    const kategori = String(payload && payload.kategori || '').trim();
    const skor = Number(payload && payload.skor);
    const komentar = String(payload && payload.komentar || '').trim();
    if (KATEGORI_KEPUASAN.indexOf(kategori) < 0) throw new Error('Kategori kepuasan tidak valid.');
    if (!Number.isFinite(skor) || skor < 0 || skor > 100) throw new Error('Skor harus antara 0-100.');
    if (komentar.length > 1000) throw new Error('Komentar maksimal 1000 karakter.');
    return withScriptLock_(function () {
      const alreadySubmitted = getKepuasanData_().some(function (row) {
        return String(row.Username || '').toLowerCase() === String(session.username || '').toLowerCase() &&
          row.Kategori === kategori && isSameMinggu_(row.TimeStamp, new Date());
      });
      if (alreadySubmitted) return { success: false, message: 'Anda sudah memberikan penilaian untuk ' + kategori + ' minggu ini. Silakan coba lagi minggu depan.' };
      const sheet = getSheet_(SHEET_KEPUASAN);
      sheet.appendRow([new Date(), sheetText_(session.username), sheetText_(kategori), skor, sheetText_(komentar)]);
      invalidateSmallSheetCache_(['rekapKepuasan']);
      if (session.role !== 'resident') writeAuditLog_('UPDATE_KEPUASAN', session.username, kategori, 'Penilaian kepuasan diperbarui');
      return { success: true };
    });
  } catch (err) {
    return { success: false, message: err.message };
  }
}
function getAllKepuasanAdmin(requesterUsername, sessionToken) {
  const requester = requireSession_(sessionToken, ['admin', 'super_admin'], 'kepuasan');
  requesterUsername = requester.username;
  if (!isAdminUsername_(requesterUsername)) {
    return { authorized: false, data: [], rekap: {} };
  }
  const data = getKepuasanData_();
  const rekap = getRekapKepuasan();
  // Masking nama: huruf pertama + bintang + huruf terakhir
  const masked = data.map(function (row) {
    const name = String(row.Username || '');
    let maskedName = name;
    if (name.length > 2) {
      maskedName = name.charAt(0) + '*'.repeat(name.length - 2) + name.charAt(name.length - 1);
    } else if (name.length === 2) {
      maskedName = name.charAt(0) + '*';
    }
    return {
      timestamp: formatTanggal_(row.TimeStamp),
      username: maskedName,
      kategori: row.Kategori,
      skor: Number(row.Skor) || 0,
      skorSkala5: ((Number(row.Skor) || 0) / 20).toFixed(2),
      komentar: row.Komentar || ''
    };
  });
  return { authorized: true, data: masked, rekap: rekap };
}


// v22: daftar kontak hanya untuk yang sudah masuk. APK lama (tanpa token) tetap diberi nomor
// darurat layanan umum (kode pendek seperti 110/112/119) agar tidak kosong saat genting.
function getKontakData(sessionToken) {
  if (sessionToken) {
    requireSession_(sessionToken, SEMUA_PERAN);
    return { nomorPenting: getNomorPentingData_(), nomorDarurat: getNomorDaruratData_() };
  }
  return {
    nomorPenting: [],
    nomorDarurat: getNomorDaruratData_().filter(function (row) {
      return /^\d{3,4}$/.test(String(row.Nomor || '').trim());
    })
  };
}

// ===================================================================
// KALENDER KERJA — hanya agenda disimpan; grid kalender dan jam berjalan
// dirender di klien. Waktu server dipakai sebagai acuan Asia/Jakarta.
// ===================================================================
function getAppClock(sessionToken) {
  requireSession_(sessionToken, SEMUA_PERAN);
  const now = new Date();
  return {
    epochMs: now.getTime(),
    timeZone: 'Asia/Jakarta',
    today: Utilities.formatDate(now, 'Asia/Jakarta', 'yyyy-MM-dd')
  };
}

// ===================================================================
// v15 — HARI LIBUR & HARI PERINGATAN OTOMATIS
// -------------------------------------------------------------------
// Sumber utama: kalender publik "Hari Libur di Indonesia" milik Google (format ICS,
// tanpa login). Hasil per tahun disimpan di cache 12 jam.
// Koreksi manual (mis. cuti bersama baru / hari peringatan tambahan): buat sheet
// "HariLibur" dengan kolom Tanggal | Nama | Jenis (Libur / Peringatan / Internasional / Hapus).
// Hari internasional bertanggal tetap ada di daftar INTERNATIONAL_DAYS di bawah.
// Baris "Hapus" menyembunyikan entri Google pada tanggal itu.
// ===================================================================
const SHEET_HARILIBUR = 'HariLibur';
const HOLIDAY_ICS_URL = 'https://calendar.google.com/calendar/ical/id.indonesian%23holiday%40group.v.calendar.google.com/public/basic.ics';

function parseHolidayIcs_(text) {
  const lines = String(text || '').replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const out = [];
  let current = null;
  lines.forEach(function (line) {
    if (line === 'BEGIN:VEVENT') { current = {}; return; }
    if (line === 'END:VEVENT') { if (current && current.date && current.name) out.push(current); current = null; return; }
    if (!current) return;
    const idx = line.indexOf(':'); if (idx < 0) return;
    const key = line.substring(0, idx).split(';')[0];
    const value = line.substring(idx + 1).replace(/\\,/g, ',').replace(/\\n/g, '\n').replace(/\\;/g, ';').trim();
    if (key === 'DTSTART') { const m = value.match(/^(\d{4})(\d{2})(\d{2})/); if (m) current.date = m[1] + '-' + m[2] + '-' + m[3]; }
    else if (key === 'SUMMARY') current.name = value;
    else if (key === 'DESCRIPTION') current.description = value;
  });
  return out.map(function (item) {
    const desc = String(item.description || '').toLowerCase();
    const observance = /observance|peringatan|perayaan/.test(desc) && !/libur|public holiday/.test(desc.split('\n')[0]);
    return { date: item.date, name: item.name, type: observance ? 'peringatan' : 'libur' };
  });
}

function getGoogleHolidays_(year) {
  const cache = CacheService.getScriptCache();
  const key = 'holidays-v1-' + year;
  const cached = cache.get(key);
  if (cached) { try { return JSON.parse(cached); } catch (ignore) {} }
  let list = [];
  try {
    const response = UrlFetchApp.fetch(HOLIDAY_ICS_URL, { muteHttpExceptions: true, followRedirects: true });
    if (response.getResponseCode() === 200) {
      list = parseHolidayIcs_(response.getContentText()).filter(function (item) { return item.date.indexOf(String(year)) === 0; });
    }
  } catch (err) { console.warn('Kalender libur Google tidak terambil: ' + err.message); }
  try { cache.put(key, JSON.stringify(list), list.length ? 43200 : 1800); } catch (ignore) {}
  return list;
}

function getManualHolidays_() {
  const sheet = getSheet_(SHEET_HARILIBUR);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return getSheetData_(SHEET_HARILIBUR).map(function (row) {
    const jenis = String(row.Jenis || 'Libur').trim().toLowerCase();
    return { date: agendaDateKey_(row.Tanggal), name: String(row.Nama || '').trim(), type: jenis === 'hapus' ? 'hapus' : (jenis === 'peringatan' ? 'peringatan' : (jenis === 'internasional' ? 'internasional' : 'libur')) };
  }).filter(function (item) { return /^\d{4}-\d{2}-\d{2}$/.test(item.date); });
}

// Hari internasional yang tanggalnya tetap dan benar-benar diperingati luas (sebagian besar hari PBB/WHO).
const INTERNATIONAL_DAYS = [
  ['01-27', 'Hari Peringatan Holocaust Internasional'], ['02-04', 'Hari Kanker Sedunia'], ['02-21', 'Hari Bahasa Ibu Internasional'],
  ['03-08', 'Hari Perempuan Internasional'], ['03-15', 'Hari Hak Konsumen Sedunia'], ['03-21', 'Hari Hutan Internasional'], ['03-22', 'Hari Air Sedunia'],
  ['04-07', 'Hari Kesehatan Sedunia'], ['04-22', 'Hari Bumi'], ['04-23', 'Hari Buku Sedunia'],
  ['05-01', 'Hari Buruh Internasional'], ['05-31', 'Hari Tanpa Tembakau Sedunia'],
  ['06-05', 'Hari Lingkungan Hidup Sedunia'], ['06-14', 'Hari Donor Darah Sedunia'], ['06-26', 'Hari Anti Narkotika Internasional'],
  ['08-12', 'Hari Remaja Internasional'], ['09-08', 'Hari Aksara Internasional'], ['09-21', 'Hari Perdamaian Internasional'], ['09-29', 'Hari Jantung Sedunia'],
  ['10-01', 'Hari Lanjut Usia Internasional'], ['10-05', 'Hari Guru Sedunia'], ['10-10', 'Hari Kesehatan Jiwa Sedunia'], ['10-16', 'Hari Pangan Sedunia'], ['10-24', 'Hari Perserikatan Bangsa-Bangsa'],
  ['11-14', 'Hari Diabetes Sedunia'], ['11-19', 'Hari Toilet Sedunia'], ['11-20', 'Hari Anak Sedunia'],
  ['12-01', 'Hari AIDS Sedunia'], ['12-03', 'Hari Penyandang Disabilitas Internasional'], ['12-05', 'Hari Relawan Internasional'], ['12-10', 'Hari Hak Asasi Manusia']
];

function getHolidaysForMonth_(year, month) {
  const monthKey = String(year) + '-' + ('0' + month).slice(-2);
  const manual = getManualHolidays_().filter(function (item) { return item.date.indexOf(monthKey) === 0; });
  const removed = {};
  manual.forEach(function (item) { if (item.type === 'hapus') removed[item.date] = true; });
  const merged = getGoogleHolidays_(year).filter(function (item) { return item.date.indexOf(monthKey) === 0 && !removed[item.date]; });
  manual.forEach(function (item) {
    if (item.type === 'hapus' || !item.name) return;
    if (!merged.some(function (x) { return x.date === item.date && x.name === item.name; })) merged.push(item);
  });
  INTERNATIONAL_DAYS.forEach(function (day) {
    const date = String(year) + '-' + day[0];
    if (date.indexOf(monthKey) !== 0 || removed[date]) return;
    // Tanggal yang sudah libur nasional, atau sudah ada dengan nama serupa (mis. 1 Mei), tidak diulang.
    const key = day[1].toLowerCase().split(' ').slice(0, 2).join(' ');
    if (merged.some(function (x) { return x.date === date && (x.type === 'libur' || x.name.toLowerCase().indexOf(key) >= 0); })) return;
    merged.push({ date: date, name: day[1], type: 'internasional' });
  });
  const order = { libur: 0, peringatan: 1, internasional: 2 };
  return merged.sort(function (a, b) { return a.date.localeCompare(b.date) || order[a.type] - order[b.type]; });
}

function getAgendaSheet_() {
  const headers = ['ID', 'Tanggal', 'JamMulai', 'JamSelesai', 'Judul', 'Lokasi', 'Detail', 'StatusAgenda', 'CreatedAt', 'CreatedBy', 'UpdatedAt', 'UpdatedBy', 'Ulang', 'UlangSampai'];
  return withScriptLock_(function () {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(SHEET_AGENDA);
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_AGENDA);
      sheet.appendRow(headers);
      return sheet;
    }
    headers.forEach(function (header) { ensureSheetColumn_(sheet, header); });
    return sheet;
  });
}

function agendaSpreadsheetTimeZone_() {
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    return spreadsheet && typeof spreadsheet.getSpreadsheetTimeZone === 'function'
      ? (spreadsheet.getSpreadsheetTimeZone() || 'Asia/Jakarta')
      : 'Asia/Jakarta';
  } catch (ignore) { return 'Asia/Jakarta'; }
}
function agendaDateKey_(value) {
  if (!value) return '';
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    // Legacy sheet cells may have been auto-parsed using the Spreadsheet's
    // timezone. Format in that same timezone to preserve the entered date.
    return Utilities.formatDate(value, agendaSpreadsheetTimeZone_(), 'yyyy-MM-dd');
  }
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const parsed = new Date(text);
  return isNaN(parsed.getTime()) ? '' : Utilities.formatDate(parsed, agendaSpreadsheetTimeZone_(), 'yyyy-MM-dd');
}
function agendaTimeKey_(value) {
  if (!value) return '';
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    // Legacy time cells may be Date objects at midnight in the sheet's zone.
    return Utilities.formatDate(value, agendaSpreadsheetTimeZone_(), 'HH:mm');
  }
  const text = String(value).trim();
  const match = text.match(/(?:^|\s)(\d{1,2}):(\d{2})(?::\d{2})?/);
  return match ? ('0' + match[1]).slice(-2) + ':' + match[2] : '';
}

function writeAgendaRow_(sheet, headers, row, existingRowNumber) {
  const rowNumber = existingRowNumber || Math.max(sheet.getLastRow() + 1, 2);
  if (rowNumber > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), rowNumber - sheet.getMaxRows());
  ['Tanggal', 'JamMulai', 'JamSelesai'].forEach(function (header) {
    const col = headers.indexOf(header) + 1;
    if (col > 0) sheet.getRange(rowNumber, col).setNumberFormat('@');
  });
  sheet.getRange(rowNumber, 1, 1, headers.length).setValues([row]);
  return rowNumber;
}

function isValidAgendaDate_(value) {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const parts = text.split('-').map(Number);
  if (parts[0] < 2000 || parts[0] > 2100) return false;
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return date.getUTCFullYear() === parts[0] && date.getUTCMonth() === parts[1] - 1 && date.getUTCDate() === parts[2];
}

function agendaMonthCacheKey_(year, month, isAdmin) {
  return 'tower-agenda-v3:' + year + '-' + ('0' + month).slice(-2) + ':' + (isAdmin ? 'admin' : 'public');
}
function invalidateAgendaCacheForDate_(dateValue) {
  const date = agendaDateKey_(dateValue);
  if (!date) return;
  const parts = date.split('-');
  const year = Number(parts[0]), month = Number(parts[1]);
  const cache = CacheService.getScriptCache();
  cache.remove(agendaMonthCacheKey_(year, month, false));
  cache.remove(agendaMonthCacheKey_(year, month, true));
}

// ===================================================================
// v20 (A12 tahap 3) — AGENDA BERULANG
// Ulang: '' | 'mingguan' | 'bulanan'. UlangSampai: yyyy-MM-dd (paling lama 1 tahun
// setelah tanggal pertama). Satu baris = satu seri; kalender menampilkan tiap kejadian.
// Bulanan memakai tanggal yang sama; bulan yang tidak punya tanggal itu dilewati.
// ===================================================================
const AGENDA_REPEAT_MODES = ['mingguan', 'bulanan'];
const AGENDA_REPEAT_MAX_DAYS = 366;

function agendaKeyToUtc_(key) { const p = key.split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]); }
function agendaUtcToKey_(ms) { return new Date(ms).toISOString().slice(0, 10); }

function agendaRepeatOf_(row) {
  const mode = String(row.Ulang || '').trim().toLowerCase();
  const until = agendaDateKey_(row.UlangSampai);
  if (AGENDA_REPEAT_MODES.indexOf(mode) < 0 || !until) return null;
  return { mode: mode, until: until };
}

// Semua tanggal kejadian satu baris agenda di antara fromKey..toKey (inklusif).
function agendaOccurrences_(row, fromKey, toKey) {
  const start = agendaDateKey_(row.Tanggal);
  if (!start) return [];
  const repeat = agendaRepeatOf_(row);
  if (!repeat) return (start >= fromKey && start <= toKey) ? [start] : [];
  const end = repeat.until < toKey ? repeat.until : toKey;
  const out = [];
  if (repeat.mode === 'mingguan') {
    for (let t = agendaKeyToUtc_(start), i = 0; i < 60; i++, t += 7 * 86400000) {
      const key = agendaUtcToKey_(t);
      if (key > end) break;
      if (key >= fromKey) out.push(key);
    }
  } else {
    const p = start.split('-').map(Number);
    for (let i = 0; i < 14; i++) {
      const d = new Date(Date.UTC(p[0], p[1] - 1 + i, p[2]));
      if (d.getUTCDate() !== p[2]) continue; // mis. tanggal 31 di bulan 30 hari
      const key = agendaUtcToKey_(d.getTime());
      if (key > end) break;
      if (key >= fromKey) out.push(key);
    }
  }
  return out;
}

function agendaRepeatLabel_(repeat) {
  if (!repeat) return '';
  return (repeat.mode === 'mingguan' ? 'Setiap minggu' : 'Setiap bulan') + ' s.d. ' + formatAgendaDateForPush_(repeat.until, '');
}

function invalidateAgendaCacheRange_(fromKey, toKey) {
  if (!fromKey) return;
  const end = toKey && toKey > fromKey ? toKey : fromKey;
  let p = fromKey.split('-').map(Number);
  const q = end.split('-').map(Number);
  for (let i = 0; i < 15; i++) {
    invalidateAgendaCacheForDate_(p[0] + '-' + ('0' + p[1]).slice(-2) + '-01');
    if (p[0] > q[0] || (p[0] === q[0] && p[1] >= q[1])) break;
    p = p[1] === 12 ? [p[0] + 1, 1] : [p[0], p[1] + 1];
  }
}

function getAgendaCalendar(sessionToken, yearValue, monthValue) {
  const session = requireSession_(sessionToken, SEMUA_PERAN);
  const agendaSheet = getSheet_(SHEET_AGENDA);
  const now = new Date();
  let year, month;
  if ((yearValue === null || yearValue === undefined || yearValue === '') && (monthValue === null || monthValue === undefined || monthValue === '')) {
    const current = Utilities.formatDate(now, 'Asia/Jakarta', 'yyyy-MM').split('-');
    year = Number(current[0]); month = Number(current[1]);
  } else {
    year = Number(yearValue); month = Number(monthValue);
    if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) throw new Error('Bulan kalender tidak valid.');
  }
  const monthKey = String(year) + '-' + ('0' + month).slice(-2);
  const isAdmin = can_(session, 'informasi');
  const cache = CacheService.getScriptCache();
  const cacheKey = agendaMonthCacheKey_(year, month, isAdmin);
  let events = null;
  const cached = cache.get(cacheKey);
  if (cached) {
    try { const parsed = JSON.parse(cached); if (Array.isArray(parsed)) events = parsed; } catch (ignore) {}
  }
  if (!events) {
    const monthStart = monthKey + '-01';
    const monthEnd = agendaUtcToKey_(Date.UTC(year, month, 0));
    events = [];
    (agendaSheet ? getSheetData_(SHEET_AGENDA) : []).forEach(function (row) {
      if (!row.ID || String(row.StatusAgenda || 'Aktif') === 'Diarsipkan') return;
      const repeat = agendaRepeatOf_(row);
      const seriesDate = agendaDateKey_(row.Tanggal);
      agendaOccurrences_(row, monthStart, monthEnd).forEach(function (date) {
        events.push({
          id: String(row.ID), date: date, seriesDate: seriesDate, startTime: agendaTimeKey_(row.JamMulai), endTime: agendaTimeKey_(row.JamSelesai),
          title: String(row.Judul || ''), location: String(row.Lokasi || ''), detail: String(row.Detail || ''), active: true,
          repeat: repeat ? repeat.mode : '', repeatUntil: repeat ? repeat.until : '', repeatLabel: agendaRepeatLabel_(repeat)
        });
      });
    });
    events.sort(function (a, b) {
      return a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title);
    });
    try { cache.put(cacheKey, JSON.stringify(events), 60); } catch (ignore) {}
  }
  let holidays = [];
  try { holidays = getHolidaysForMonth_(year, month); } catch (err) { writeApplicationError_('getHolidaysForMonth_', err, session.username); }
  return {
    success: true, year: year, month: month, monthKey: monthKey, events: events, holidays: holidays,
    isAdmin: isAdmin, serverTimeMs: now.getTime(), serverToday: Utilities.formatDate(now, 'Asia/Jakarta', 'yyyy-MM-dd'), timeZone: 'Asia/Jakarta'
  };
}

function saveAgenda(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin'], 'informasi');
  payload = payload || {};
  const id = String(payload.id || '').trim();
  const date = String(payload.date || '').trim();
  const startTime = String(payload.startTime || '').trim();
  const endTime = String(payload.endTime || '').trim();
  const title = validateString_(payload.title, 'Judul agenda', 1, 120);
  const location = String(payload.location || '').trim();
  const detail = String(payload.detail || '').trim();
  if (id.length > 80) return { success: false, message: 'ID agenda tidak valid.' };
  if (!isValidAgendaDate_(date)) return { success: false, message: 'Tanggal agenda tidak valid.' };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) return { success: false, message: 'Jam mulai harus diisi dengan format HH:mm.' };
  if (endTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)) return { success: false, message: 'Jam selesai tidak valid.' };
  if (endTime && endTime <= startTime) return { success: false, message: 'Jam selesai harus setelah jam mulai pada tanggal yang sama.' };
  if (location.length > 120 || detail.length > 1200) return { success: false, message: 'Lokasi atau rincian agenda melebihi batas karakter.' };
  // v20: agenda berulang
  const repeatMode = String(payload.repeat || '').trim().toLowerCase();
  const repeatUntil = String(payload.repeatUntil || '').trim();
  if (repeatMode && AGENDA_REPEAT_MODES.indexOf(repeatMode) < 0) return { success: false, message: 'Pilihan pengulangan tidak valid.' };
  if (repeatMode) {
    if (!isValidAgendaDate_(repeatUntil)) return { success: false, message: 'Isi tanggal akhir pengulangan.' };
    if (repeatUntil <= date) return { success: false, message: 'Tanggal akhir pengulangan harus setelah tanggal agenda.' };
    if (agendaKeyToUtc_(repeatUntil) - agendaKeyToUtc_(date) > AGENDA_REPEAT_MAX_DAYS * 86400000) return { success: false, message: 'Pengulangan paling lama 1 tahun. Buat seri baru setelahnya.' };
  }
  const sheet = getAgendaSheet_();
  return withScriptLock_(function () {
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
    const sheetValues = sheet.getDataRange().getValues();
    const idCol = headers.indexOf('ID');
    let index = -1;
    if (id && idCol >= 0) {
      for (let i = 1; i < sheetValues.length; i++) if (String(sheetValues[i][idCol] || '') === id) { index = i - 1; break; }
    }
    if (id && index < 0) return { success: false, message: 'Agenda tidak ditemukan.' };
    const existing = {};
    if (index >= 0) headers.forEach(function (header, col) { existing[header] = sheetValues[index + 1][col]; });
    const eventId = id || Utilities.getUuid();
    const now = new Date();
    const rowData = {
      ID: eventId, Tanggal: sheetText_(date), JamMulai: sheetText_(startTime), JamSelesai: sheetText_(endTime),
      Judul: sheetText_(title), Lokasi: sheetText_(location), Detail: sheetText_(detail),
      StatusAgenda: sheetText_(String(existing.StatusAgenda || 'Aktif')),
      CreatedAt: existing.CreatedAt || now, CreatedBy: sheetTextKeep_(existing.CreatedBy) || sheetText_(session.username),
      UpdatedAt: now, UpdatedBy: sheetText_(session.username),
      Ulang: repeatMode, UlangSampai: repeatMode ? sheetText_(repeatUntil) : ''
    };
    const row = headers.map(function (header) {
      return Object.prototype.hasOwnProperty.call(rowData, header) ? rowData[header] : (existing[header] === undefined ? '' : sheetTextKeep_(existing[header]));
    });
    ['UlangSampai'].forEach(function (header) { const c = headers.indexOf(header); if (c >= 0) row[c] = repeatMode ? sheetText_(repeatUntil) : ''; });
    writeAgendaRow_(sheet, headers, row, index >= 0 ? index + 2 : null);
    if (index >= 0) {
      const oldRepeat = agendaRepeatOf_(existing);
      invalidateAgendaCacheRange_(agendaDateKey_(existing.Tanggal), oldRepeat ? oldRepeat.until : '');
    }
    invalidateAgendaCacheRange_(date, repeatMode ? repeatUntil : '');
    writeAuditLog_(id ? 'UPDATE_TOWER_AGENDA' : 'CREATE_TOWER_AGENDA', session.username, eventId, title + (repeatMode ? ' (' + repeatMode + ' s.d. ' + repeatUntil + ')' : ''));
    if (!id) queuePush_({ all: true }, { title: 'Agenda baru', body: title + ' — ' + formatAgendaDateForPush_(date, startTime) + (repeatMode ? ' · ' + agendaRepeatLabel_({ mode: repeatMode, until: repeatUntil }).toLowerCase() : ''), page: 'kalenderKerja' });
    return { success: true, id: eventId, message: id ? 'Agenda berhasil diperbarui.' : 'Agenda berhasil ditambahkan.' };
  });
}

function setAgendaActive(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin'], 'informasi');
  const id = String(payload && payload.id || '').trim();
  const active = payload && payload.active === true;
  if (!id || id.length > 80) return { success: false, message: 'ID agenda tidak valid.' };
  const sheet = getAgendaSheet_();
  return withScriptLock_(function () {
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
    const values = sheet.getDataRange().getValues();
    const idCol = headers.indexOf('ID');
    const dateCol = headers.indexOf('Tanggal');
    let rowNumber = -1;
    for (let i = 1; i < values.length; i++) if (String(values[i][idCol] || '') === id) { rowNumber = i + 1; break; }
    const index = rowNumber < 0 ? -1 : rowNumber - 2;
    if (index < 0) return { success: false, message: 'Agenda tidak ditemukan.' };
    const targetDate = values[rowNumber - 1][dateCol];
    const statusCol = headers.indexOf('StatusAgenda') + 1;
    const updatedAtCol = headers.indexOf('UpdatedAt') + 1;
    const updatedByCol = headers.indexOf('UpdatedBy') + 1;
    sheet.getRange(rowNumber, statusCol).setValue(active ? 'Aktif' : 'Diarsipkan');
    sheet.getRange(rowNumber, updatedAtCol).setValue(new Date());
    sheet.getRange(rowNumber, updatedByCol).setValue(sheetText_(session.username));
    const rowObj = {}; headers.forEach(function (h, c) { rowObj[h] = values[rowNumber - 1][c]; });
    const repeatInfo = agendaRepeatOf_(rowObj);
    invalidateAgendaCacheRange_(agendaDateKey_(targetDate), repeatInfo ? repeatInfo.until : '');
    writeAuditLog_(active ? 'RESTORE_TOWER_AGENDA' : 'ARCHIVE_TOWER_AGENDA', session.username, id, active ? 'Aktif' : 'Diarsipkan');
    return { success: true, message: active ? 'Agenda dipulihkan.' : 'Agenda diarsipkan; riwayat tetap tersimpan.' };
  });
}

function getAgendaProposalSheet_() {
  const headers = ['ID', 'Timestamp', 'Username', 'Nama', 'Judul', 'Tanggal', 'JamMulai', 'JamSelesai', 'Lokasi', 'Detail', 'Status', 'CatatanReview', 'ReviewedAt', 'ReviewedBy', 'AgendaID'];
  return withScriptLock_(function () {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(SHEET_AGENDA_PROPOSALS);
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_AGENDA_PROPOSALS);
      sheet.appendRow(headers);
    } else {
      headers.forEach(function (header) { ensureSheetColumn_(sheet, header); });
    }
    return sheet;
  });
}

function submitAgendaProposal(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['resident']);
  payload = payload || {};
  const title = validateString_(payload.title, 'Judul agenda', 3, 120);
  const date = String(payload.date || '').trim();
  const startTime = String(payload.startTime || '').trim();
  const endTime = String(payload.endTime || '').trim();
  const location = String(payload.location || '').trim();
  const detail = String(payload.detail || '').trim();
  if (!isValidAgendaDate_(date)) return { success: false, message: 'Tanggal usulan tidak valid.' };
  // v19 (A12): usulan untuk tanggal yang sudah lewat ditolak (zona Asia/Jakarta).
  const todayKey = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
  if (date < todayKey) return { success: false, message: 'Tanggal usulan sudah lewat. Pilih hari ini atau tanggal mendatang.' };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) return { success: false, message: 'Jam mulai harus diisi dengan format HH:mm.' };
  if (endTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)) return { success: false, message: 'Jam selesai tidak valid.' };
  if (endTime && endTime <= startTime) return { success: false, message: 'Jam selesai harus setelah jam mulai.' };
  if (location.length > 120 || detail.length > 1200) return { success: false, message: 'Lokasi atau rincian usulan melebihi batas karakter.' };
  const profile = getSheetData_(SHEET_WARGA).find(function (row) {
    return String(row.Username || '').toLowerCase() === String(session.username || '').toLowerCase();
  });
  if (!profile) return { success: false, message: 'Profil warga tidak ditemukan. Lengkapi profil terlebih dahulu.' };
  const name = validateString_(profile.Nama || session.username, 'Nama profil', 1, 120);
  const cache = CacheService.getScriptCache();
  const rateKey = 'agenda-proposal-rate:' + String(session.username || '').toLowerCase();
  if (cache.get(rateKey)) return { success: false, message: 'Tunggu sebentar sebelum mengirim usulan agenda berikutnya.' };
  const sheet = getAgendaProposalSheet_();
  return withScriptLock_(function () {
    if (cache.get(rateKey)) return { success: false, message: 'Tunggu sebentar sebelum mengirim usulan agenda berikutnya.' };
    const id = Utilities.getUuid();
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
    const proposalRecord = {
      ID: sheetText_(id), Timestamp: new Date(), Username: sheetText_(session.username), Nama: sheetText_(name), Judul: sheetText_(title),
      Tanggal: sheetText_(date), JamMulai: sheetText_(startTime), JamSelesai: sheetText_(endTime), Lokasi: sheetText_(location), Detail: sheetText_(detail),
      Status: 'Menunggu Verifikasi', CatatanReview: '', ReviewedAt: '', ReviewedBy: '', AgendaID: ''
    };
    writeAgendaRow_(sheet, headers, headers.map(function (header) { return Object.prototype.hasOwnProperty.call(proposalRecord, header) ? proposalRecord[header] : ''; }));
    cache.put(rateKey, '1', 20);
    writeAuditLog_('SUBMIT_AGENDA_PROPOSAL', session.username, id, title);
    // v19 (A12): kabari admin agar usulan cepat diperiksa.
    queuePush_({ admins: true, bidang: 'informasi' }, { title: 'Usulan agenda baru', body: title + ' — ' + formatAgendaDateForPush_(date, startTime), page: 'kelolaAgenda', tag: 'agenda-usulan-' + id });
    invalidateAdminNotificationCaches_();
    return { success: true, id: id, message: 'Usulan agenda terkirim dan menunggu pemeriksaan Admin. Agenda belum tampil di kalender.' };
  });
}

function getAgendaManagementData(sessionToken) {
  const session = requireSession_(sessionToken, ['admin', 'super_admin'], 'informasi');
  const agendaSheet = getSheet_(SHEET_AGENDA);
  const proposalSheet = getSheet_(SHEET_AGENDA_PROPOSALS);
  const agenda = (agendaSheet ? getSheetData_(SHEET_AGENDA) : []).map(function (row) {
    return {
      id: String(row.ID || ''), date: agendaDateKey_(row.Tanggal), startTime: agendaTimeKey_(row.JamMulai), endTime: agendaTimeKey_(row.JamSelesai),
      title: String(row.Judul || ''), location: String(row.Lokasi || ''), detail: String(row.Detail || ''), active: String(row.StatusAgenda || 'Aktif') !== 'Diarsipkan',
      repeat: (agendaRepeatOf_(row) || {}).mode || '', repeatUntil: (agendaRepeatOf_(row) || {}).until || '', repeatLabel: agendaRepeatLabel_(agendaRepeatOf_(row))
    };
  }).filter(function (item) { return !!item.id; }).sort(function (a, b) {
    return (a.active === b.active ? 0 : (a.active ? -1 : 1)) || a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime);
  });
  const proposals = (proposalSheet ? getSheetData_(SHEET_AGENDA_PROPOSALS) : []).map(function (row) {
    return {
      id: String(row.ID || ''), username: String(row.Username || ''), name: String(row.Nama || ''), title: String(row.Judul || ''),
      date: agendaDateKey_(row.Tanggal), startTime: agendaTimeKey_(row.JamMulai), endTime: agendaTimeKey_(row.JamSelesai),
      location: String(row.Lokasi || ''), detail: String(row.Detail || ''), status: String(row.Status || 'Menunggu Verifikasi'),
      reviewNote: String(row.CatatanReview || ''), submittedAt: row.Timestamp ? formatTanggal_(row.Timestamp) : '',
      sortTime: row.Timestamp ? new Date(row.Timestamp).getTime() : 0
    };
  }).filter(function (item) { return !!item.id; }).sort(function (a, b) {
    return (a.status === b.status ? 0 : (a.status === 'Menunggu Verifikasi' ? -1 : 1)) || b.sortTime - a.sortTime;
  });
  proposals.forEach(function (item) { delete item.sortTime; });
  return {
    success: true, isSuperAdmin: session.role === 'super_admin', agenda: agenda, proposals: proposals,
    pendingCount: proposals.filter(function (item) { return item.status === 'Menunggu Verifikasi'; }).length
  };
}

function reviewAgendaProposal(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin'], 'informasi');
  payload = payload || {};
  const id = validateString_(payload.id, 'ID usulan', 1, 80);
  const decision = String(payload.decision || '').trim();
  const note = String(payload.note || '').trim();
  if (['approve', 'reject'].indexOf(decision) < 0) return { success: false, message: 'Keputusan usulan tidak valid.' };
  if (note.length > 500) return { success: false, message: 'Catatan pemeriksaan maksimal 500 karakter.' };
  const proposalSheet = getSheet_(SHEET_AGENDA_PROPOSALS);
  if (!proposalSheet) return { success: false, message: 'Usulan agenda tidak ditemukan.' };
  const agendaSheet = decision === 'approve' ? getAgendaSheet_() : null;
  return withScriptLock_(function () {
    const proposalHeaders = proposalSheet.getRange(1, 1, 1, proposalSheet.getLastColumn()).getValues()[0].map(String);
    const proposalValues = proposalSheet.getDataRange().getValues();
    const idCol = proposalHeaders.indexOf('ID');
    let rowNumber = -1;
    for (let i = 1; i < proposalValues.length; i++) if (String(proposalValues[i][idCol] || '') === id) { rowNumber = i + 1; break; }
    if (rowNumber < 0) return { success: false, message: 'Usulan agenda tidak ditemukan.' };
    const proposal = {};
    proposalHeaders.forEach(function (header, col) { proposal[header] = proposalValues[rowNumber - 1][col]; });
    if (String(proposal.Status || '') !== 'Menunggu Verifikasi') return { success: false, message: 'Usulan ini sudah pernah diperiksa.' };
    let agendaId = '';
    if (decision === 'approve') {
      const date = agendaDateKey_(proposal.Tanggal);
      const startTime = agendaTimeKey_(proposal.JamMulai);
      const endTime = agendaTimeKey_(proposal.JamSelesai);
      const title = validateString_(proposal.Judul, 'Judul agenda', 3, 120);
      if (!isValidAgendaDate_(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) || (endTime && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime) || endTime <= startTime))) {
        return { success: false, message: 'Data tanggal atau jam pada usulan tidak valid; agenda tidak dipublikasikan.' };
      }
      agendaId = 'proposal-' + id;
      const agendaHeaders = agendaSheet.getRange(1, 1, 1, agendaSheet.getLastColumn()).getValues()[0].map(String);
      const agendaIdCol = agendaHeaders.indexOf('ID');
      const agendaValues = agendaSheet.getDataRange().getValues();
      const alreadyPublished = agendaIdCol >= 0 && agendaValues.slice(1).some(function (row) { return String(row[agendaIdCol] || '') === agendaId; });
      if (!alreadyPublished) {
        const now = new Date();
        const agendaRecord = {
          ID: agendaId, Tanggal: sheetText_(date), JamMulai: sheetText_(startTime), JamSelesai: sheetText_(endTime),
          Judul: sheetText_(title), Lokasi: sheetText_(proposal.Lokasi || ''), Detail: sheetText_(proposal.Detail || ''), StatusAgenda: 'Aktif',
          CreatedAt: now, CreatedBy: sheetText_(session.username), UpdatedAt: now, UpdatedBy: sheetText_(session.username)
        };
        writeAgendaRow_(agendaSheet, agendaHeaders, agendaHeaders.map(function (header) {
          return Object.prototype.hasOwnProperty.call(agendaRecord, header) ? agendaRecord[header] : '';
        }));
      }
      invalidateAgendaCacheForDate_(date);
    }
    const statusCol = proposalHeaders.indexOf('Status') + 1;
    const noteCol = proposalHeaders.indexOf('CatatanReview') + 1;
    const reviewedAtCol = proposalHeaders.indexOf('ReviewedAt') + 1;
    const reviewedByCol = proposalHeaders.indexOf('ReviewedBy') + 1;
    const agendaIdCol = proposalHeaders.indexOf('AgendaID') + 1;
    proposalSheet.getRange(rowNumber, statusCol).setValue(decision === 'approve' ? 'Disetujui' : 'Ditolak');
    proposalSheet.getRange(rowNumber, noteCol).setValue(sheetText_(note));
    proposalSheet.getRange(rowNumber, reviewedAtCol).setValue(new Date());
    proposalSheet.getRange(rowNumber, reviewedByCol).setValue(sheetText_(session.username));
    if (agendaIdCol > 0) proposalSheet.getRange(rowNumber, agendaIdCol).setValue(agendaId);
    writeAuditLog_(decision === 'approve' ? 'APPROVE_AGENDA_PROPOSAL' : 'REJECT_AGENDA_PROPOSAL', session.username, id, note || String(proposal.Judul || ''));
    if (decision === 'approve') queuePush_({ all: true, excludeUsernames: [String(proposal.Username || '')] }, { title: 'Agenda baru', body: String(proposal.Judul || '') + ' — ' + formatAgendaDateForPush_(agendaDateKey_(proposal.Tanggal), agendaTimeKey_(proposal.JamMulai)), page: 'kalenderKerja' });
    // v19 (A12): kabari pengusul hasilnya, termasuk catatan admin bila ditolak.
    if (proposal.Username) {
      queuePush_({ usernames: [String(proposal.Username)] }, decision === 'approve'
        ? { title: 'Usulan agenda disetujui', body: String(proposal.Judul || '') + ' sudah tampil di kalender.', page: 'kalenderKerja' }
        : { title: 'Usulan agenda belum disetujui', body: String(proposal.Judul || '') + (note ? ' — ' + note : ''), page: 'kalenderKerja' });
    }
    // Notifikasi "Usulan agenda baru" di HP admin lain diganti, dan bulatan diperbarui.
    queuePush_({ admins: true, bidang: 'informasi', excludeUsernames: [session.username] }, { title: 'Usulan agenda sudah diperiksa', body: String(proposal.Judul || '') + ' · ' + (decision === 'approve' ? 'disetujui' : 'ditolak') + ' oleh ' + session.username, page: 'kelolaAgenda', tag: 'agenda-usulan-' + id });
    invalidateAdminNotificationCaches_();
    return { success: true, agendaId: agendaId, message: decision === 'approve' ? 'Usulan disetujui dan agenda sekarang tampil di kalender.' : 'Usulan agenda ditolak.' };
  });
}

// ===================================================================
// v12 — PEMBERSIHAN OTOMATIS AKUN YANG TIDAK DILENGKAPI
// -------------------------------------------------------------------
// • Akun warga yang profilnya belum lengkap 7 hari setelah daftar dihapus
//   otomatis setiap hari sekitar pukul 02.00 WIB.
// • Hari ke-5: pengingat lewat notifikasi push (bila warga memasang APK).
// • Sebelum dihapus, baris akun disalin utuh ke sheet tersembunyi
//   ArsipAkunDihapus, sehingga bisa dipulihkan manual bila keliru.
// • Akun Admin/SuperAdmin dan akun yang profilnya lengkap tidak pernah disentuh.
// • Akun lama tanpa tanggal daftar diberi tanggal saat pembersihan pertama
//   berjalan, jadi mereka tetap mendapat 7 hari penuh.
// • SystemConfig KEY "PembersihanAkun": aktif (bawaan) | uji (hanya mencatat,
//   tidak menghapus) | mati.
// Aktifkan sekali: jalankan fungsi aktifkanOtomatisasiTT2 dari editor Apps Script.
// ===================================================================
const WARGA_REGISTERED_COL = 'TerdaftarPada';
const WARGA_REMINDER_COL = 'PengingatProfil';
const SHEET_ACCOUNT_ARCHIVE = 'ArsipAkunDihapus';
const ACCOUNT_CLEANUP_DAYS = 7;
const ACCOUNT_REMINDER_DAYS = 5;
const DAY_MS_ = 24 * 60 * 60 * 1000;

function isProfileCompleteValue_(value) {
  return value === true || String(value || '').trim().toLowerCase() === 'true';
}

function getCleanupMode_() {
  const raw = String(getSystemConfig_().PembersihanAkun || '').trim().toLowerCase();
  if (raw === 'mati' || raw === 'off' || raw === 'false') return 'mati';
  if (raw === 'uji' || raw === 'test') return 'uji';
  return 'aktif';
}

// Batas waktu melengkapi profil (ISO) untuk ditampilkan saat login; '' bila tidak berlaku.
function getProfileDeadline_(userRow) {
  if (!userRow || isProfileCompleteValue_(userRow.ProfileComplete)) return '';
  if (getCleanupMode_() !== 'aktif') return '';
  const registered = new Date(userRow[WARGA_REGISTERED_COL]);
  if (!userRow[WARGA_REGISTERED_COL] || isNaN(registered.getTime())) return '';
  return new Date(registered.getTime() + ACCOUNT_CLEANUP_DAYS * DAY_MS_).toISOString();
}

function getAdminUsernameSet_() {
  const set = {};
  set[String(getSuperAdminConfig_().username || '').toLowerCase()] = true;
  getAdminUsernamesCached_().forEach(function (name) { set[name] = true; });
  return set;
}

function getAccountArchiveSheet_(headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_ACCOUNT_ARCHIVE);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_ACCOUNT_ARCHIVE);
    sheet.getRange(1, 1, 1, headers.length + 2).setValues([['DihapusPada', 'Alasan'].concat(headers)]);
    sheet.setFrozenRows(1);
    try { sheet.hideSheet(); } catch (ignore) {}
  }
  return sheet;
}

// Inti pembersihan. options.now (ms) hanya untuk pengujian.
function runAccountCleanup_(options) {
  const mode = getCleanupMode_();
  const report = { mode: mode, stamped: 0, reminded: 0, deleted: [], wouldDelete: [] };
  if (mode === 'mati') return report;
  const now = (options && options.now) || Date.now();
  withScriptLock_(function () {
    const sheet = getSheet_(SHEET_WARGA);
    const registeredCol = ensureSheetColumn_(sheet, WARGA_REGISTERED_COL);
    const reminderCol = ensureSheetColumn_(sheet, WARGA_REMINDER_COL);
    const values = sheet.getDataRange().getValues();
    const headers = values[0].map(String);
    const userCol = headers.indexOf('Username');
    const completeCol = headers.indexOf('ProfileComplete');
    if (userCol < 0 || completeCol < 0) throw new Error('Kolom Username/ProfileComplete tidak ditemukan di WargaBaru.');
    const admins = getAdminUsernameSet_();
    const toDelete = [];
    for (let i = 1; i < values.length; i++) {
      const row = values[i];
      const username = String(row[userCol] || '').trim();
      if (!username || admins[username.toLowerCase()] || isProfileCompleteValue_(row[completeCol])) continue;
      const registeredValue = row[registeredCol - 1];
      const registered = registeredValue ? new Date(registeredValue).getTime() : NaN;
      if (!registeredValue || isNaN(registered)) {
        sheet.getRange(i + 1, registeredCol).setValue(new Date(now));
        report.stamped++;
        continue;
      }
      const ageDays = (now - registered) / DAY_MS_;
      if (ageDays >= ACCOUNT_CLEANUP_DAYS) {
        toDelete.push({ rowNumber: i + 1, username: username, row: row });
      } else if (ageDays >= ACCOUNT_REMINDER_DAYS && !row[reminderCol - 1] && mode === 'aktif') {
        const deadline = new Date(registered + ACCOUNT_CLEANUP_DAYS * DAY_MS_);
        queuePush_({ usernames: [username] }, {
          title: 'Lengkapi profil Anda',
          body: 'Akun Teras WAP Anda akan dihapus otomatis pada ' +
            Utilities.formatDate(deadline, 'Asia/Jakarta', 'dd/MM/yyyy') + ' bila profil belum dilengkapi.',
          page: 'profil'
        });
        sheet.getRange(i + 1, reminderCol).setValue(new Date(now));
        report.reminded++;
      }
    }
    if (mode === 'uji') {
      report.wouldDelete = toDelete.map(function (item) { return item.username; });
      if (toDelete.length) writeAuditLog_('CLEANUP_UJI', 'sistem', '', 'Akan dihapus: ' + report.wouldDelete.join(', '));
      return;
    }
    if (!toDelete.length) return;
    const archive = getAccountArchiveSheet_(values[0]);
    // Hapus dari baris paling bawah agar nomor baris di atasnya tidak bergeser.
    toDelete.sort(function (a, b) { return b.rowNumber - a.rowNumber; }).forEach(function (item) {
      archive.appendRow([new Date(now), 'Profil tidak dilengkapi dalam ' + ACCOUNT_CLEANUP_DAYS + ' hari'].concat(item.row.map(function (cell, col) { return headers[col] === 'PIN' ? '' : sheetTextKeep_(cell); })));
      sheet.deleteRow(item.rowNumber);
      bumpSessionVersion_(item.username);
      removePushTokensForUser_(item.username);
      bersihkanJejakAkun_(item.username);
      writeAuditLog_('CLEANUP_HAPUS_AKUN', 'sistem', item.username, 'Profil tidak dilengkapi dalam ' + ACCOUNT_CLEANUP_DAYS + ' hari');
      report.deleted.push(item.username);
    });
  });
  return report;
}

// ===================================================================
// v18 — HAPUS AKUN MANDIRI (syarat Google Play: "Account deletion")
// -------------------------------------------------------------------
// Warga menghapus akunnya sendiri dari Profil, setelah mengetik ulang PIN dan
// kata HAPUS. Yang terjadi, dalam satu kunci tulis:
//   • Baris akun di WargaBaru dihapus; di ArsipAkunDihapus hanya dicatat
//     waktu, alasan, dan username (TANPA nama, nomor WA, unit, atau PIN).
//   • Sesi, token notifikasi, simpanan Jelajah, permintaan reset PIN, dan
//     status baca notifikasi dihapus.
//   • Isi yang sudah dibagikan ke pengelola/warga lain (aspirasi, ulasan,
//     rekomendasi Jelajah, masukan, skor kepuasan, usulan agenda) TETAP ada
//     sebagai catatan pengelolaan, tetapi identitasnya dihapus: nama diganti
//     "Warga (akun dihapus)", username/WA/unit dikosongkan.
//   • AuditLog tetap disimpan (catatan keamanan), sesuai kebijakan privasi.
// Akun Admin/Super Admin tidak bisa menghapus dirinya sendiri di sini.
// ===================================================================
const DELETED_ACCOUNT_LABEL = 'Warga (akun dihapus)';

// v19: inisial nama, mis. "Budi Santoso" -> "B.S.".
function nameInitials_(name) {
  const parts = String(name || '').replace(/[^A-Za-z\u00C0-\u024F ]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 3).map(function (p) { return p.charAt(0).toUpperCase() + '.'; }).join('');
}

// v19: menyandikan data pribadi satu arah (HMAC-SHA256 dengan kunci rahasia proyek).
// Hasilnya tidak bisa dibaca kembali, tetapi nilai yang sama selalu menghasilkan sandi
// yang sama, sehingga pengurus masih bisa mengenali laporan dari nomor/unit yang sama.
function sealPersonalValue_(value, kind) {
  let text = String(value == null ? '' : value).trim();
  if (!text) return '';
  if (kind === 'wa') text = normalizeWhatsAppNumber_(text) || text.replace(/[^0-9]/g, '');
  else text = text.toLowerCase();
  const bytes = Utilities.computeHmacSha256Signature(kind + ':' + text, getPinHashPepper_() + ':data', Utilities.Charset.UTF_8);
  return 'enc:' + bytes.slice(0, 8).map(function (b) { const v = b < 0 ? b + 256 : b; return ('0' + v.toString(16)).slice(-2); }).join('');
}

function deletedAccountLabel_(name) {
  const initials = nameInitials_(name);
  return initials ? 'Warga ' + initials + ' (akun dihapus)' : DELETED_ACCOUNT_LABEL;
}

// Mengubah atau menghapus baris milik username di satu sheet. changes: {Header: nilaiBaru}
// atau null untuk menghapus barisnya. Mengembalikan jumlah baris yang tersentuh.
// v19: lapisan kedua di samping kunci tulis — tepat sebelum menulis/menghapus, baca ulang
// username di baris itu. Bila sudah bergeser (mis. sheet diurutkan manual di Google Sheets
// saat aplikasi berjalan), batalkan daripada mengubah baris warga lain.
function assertRowOwner_(sheet, rowNumber, usernameCol, username) {
  const actual = String(sheet.getRange(rowNumber, usernameCol + 1).getValue() || '').trim().toLowerCase();
  if (actual !== String(username || '').trim().toLowerCase()) {
    throw new Error('Data berubah saat sedang disimpan. Muat ulang lalu coba lagi.');
  }
}

function scrubUserRows_(sheetName, usernameHeader, username, changes) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(String);
  const userCol = headers.indexOf(usernameHeader);
  if (userCol < 0) return 0;
  const target = String(username || '').trim().toLowerCase();
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][userCol] || '').trim().toLowerCase() === target) rows.push(i);
  }
  if (!rows.length) return 0;
  if (changes === null) {
    rows.sort(function (a, b) { return b - a; }).forEach(function (i) { sheet.deleteRow(i + 1); });
    return rows.length;
  }
  // Tulis hanya sel yang berubah. Menulis ulang baris utuh dari getValues() berbahaya:
  // apostrof pelindung (sheetText_) sudah hilang saat dibaca, sehingga teks "=..." bisa
  // menjadi rumus dan "0812..." kehilangan angka nol.
  // changes boleh berupa fungsi(rowObj) → {Header: nilai}, untuk nilai yang bergantung pada isi baris.
  rows.forEach(function (i) {
    let rowChanges = changes;
    if (typeof changes === 'function') {
      const obj = {}; headers.forEach(function (h, c) { obj[h] = values[i][c]; });
      rowChanges = changes(obj) || {};
    }
    Object.keys(rowChanges).forEach(function (header) {
      const col = headers.indexOf(header);
      if (col >= 0) sheet.getRange(i + 1, col + 1).setValue(rowChanges[header]);
    });
  });
  return rows.length;
}

function deleteMyAccount(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const username = String(session.username || '').trim();
  if (session.role !== 'resident' || isAdminUsername_(username)) {
    return { success: false, message: 'Akun pengurus tidak bisa dihapus dari sini. Minta Super Admin mencabut akses admin Anda terlebih dahulu.' };
  }
  if (String(payload.konfirmasi || '').trim().toUpperCase() !== 'HAPUS') return { success: false, message: 'Ketik HAPUS untuk mengonfirmasi.' };
  const pin = String(payload.pin || '').trim();
  if (!/^\d{6}$/.test(pin)) return { success: false, message: 'Masukkan PIN 6 angka Anda.' };
  try {
    return withScriptLock_(function () {
      if (isLoginRateLimited_(username)) return { success: false, message: 'Terlalu banyak percobaan. Coba lagi dalam 10 menit.' };
      const wargaSheet = getSheet_(SHEET_WARGA);
      const values = wargaSheet.getDataRange().getValues();
      const headers = values[0].map(String);
      const userCol = headers.indexOf('Username');
      const pinCol = headers.indexOf('PIN');
      let rowIndex = -1;
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][userCol] || '').trim().toLowerCase() === username.toLowerCase()) { rowIndex = i; break; }
      }
      if (rowIndex < 0) return { success: false, message: 'Akun tidak ditemukan.' };
      if (!verifyStoredPin_(pin, values[rowIndex][pinCol])) {
        recordLoginFailure_(username);
        writeAuditLog_('DELETE_OWN_ACCOUNT_FAILED', username, username, 'PIN salah');
        return { success: false, message: 'PIN salah.' };
      }
      clearLoginFailures_(username);

      const label = sheetText_(DELETED_ACCOUNT_LABEL);
      const report = {};
      // v19: aspirasi memakai inisial; nomor WA dan unit disandikan satu arah.
      report.aspirasi = scrubUserRows_(SHEET_DATA, 'Username', username, function (row) {
        return { Username: '', Email_Pengisi: '', Nama: sheetText_(deletedAccountLabel_(row.Nama)),
          Nomor_WhatsApp: sealPersonalValue_(row.Nomor_WhatsApp, 'wa'), Unit: sealPersonalValue_(row.Unit, 'unit') };
      });
      report.jelajah = scrubUserRows_(SHEET_JELAJAH, 'Username', username, { Username: '', NamaPengirim: label });
      report.ulasan = scrubUserRows_(SHEET_JELAJAH_ULASAN, 'Username', username, { Username: '', NamaPengulas: label });
      report.laporanJelajah = scrubUserRows_(SHEET_JELAJAH_LAPORAN, 'Username', username, { Username: '', NamaPelapor: label });
      report.masukan = scrubUserRows_(SHEET_APPFEEDBACK, 'Username', username, { Username: '', Nama: label });
      report.kepuasan = scrubUserRows_(SHEET_KEPUASAN, 'Username', username, { Username: '' });
      report.usulanAgenda = scrubUserRows_(SHEET_AGENDA_PROPOSALS, 'Username', username, { Username: '', Nama: label });
      report.favorit = scrubUserRows_(SHEET_JELAJAH_FAVORIT, 'Username', username, null);
      report.dukunganAspirasi = scrubUserRows_(SHEET_ASPIRASI_DUKUNGAN, 'Username', username, null);
      // Apresiasi tetap tampil tanpa pengirim; dukungan pengguna ini dihapus.
      report.apresiasi = scrubUserRows_(SHEET_APRESIASI, 'Username', username, { Username: '' });
      report.dukunganApresiasi = scrubUserRows_(SHEET_APRESIASI_DUKUNGAN, 'Username', username, null);
      report.resetPin = scrubUserRows_(SHEET_RESETREQUESTS, 'Username', username, null);
      bersihkanJejakAkun_(username);
      report.tokenNotifikasi = removePushTokensForUser_(username);
      report.berkasKegiatan = hapusBerkasPengguna_(username);

      const archive = getAccountArchiveSheet_(values[0]);
      const archiveRow = new Array(headers.length + 2).fill('');
      archiveRow[0] = new Date(); archiveRow[1] = 'Dihapus sendiri oleh pemilik akun'; archiveRow[2 + userCol] = sheetText_(username);
      archive.appendRow(archiveRow);
      wargaSheet.deleteRow(rowIndex + 1);
      bumpSessionVersion_(username);
      writeAuditLog_('DELETE_OWN_ACCOUNT', username, username, JSON.stringify(report));
      return { success: true, message: 'Akun Anda sudah dihapus. Terima kasih telah menggunakan Teras WAP.' };
    });
  } catch (err) {
    writeApplicationError_('deleteMyAccount', err, username);
    return { success: false, message: 'Akun belum terhapus: ' + err.message };
  }
}

// Dipanggil pemicu harian. Aman bila terpanggil lebih dari sekali sehari: hasilnya sama.
// v17: hanya boleh berjalan dari pemicu terjadwal proyek ini atau dari editor oleh pemilik.
// Tanpa penjaga ini, siapa pun bisa memanggilnya lewat google.script.run di versi web.
function isTrustedBackgroundCall_(e) {
  try {
    if (e && e.triggerUid) {
      const uid = String(e.triggerUid);
      return ScriptApp.getProjectTriggers().some(function (t) { return String(t.getUniqueId()) === uid; });
    }
    const active = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
    const effective = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
    return !!active && active === effective;
  } catch (err) {
    return false;
  }
}

function requireTrustedBackgroundCall_(e, name) {
  if (isTrustedBackgroundCall_(e)) return;
  writeAuditLog_('PANGGILAN_DITOLAK', 'anonim', name, 'Fungsi latar dipanggil dari luar pemicu/editor');
  throw new Error('Fungsi ini hanya dapat dijalankan oleh pemicu terjadwal atau pemilik skrip.');
}

// v24: pemeriksaan harian akun Admin. Temuan masuk Log Sistem dan dikirim ke HP Super Admin,
// sekali saja untuk temuan yang sama.
function checkAdminAccounts_() {
  const props = PropertiesService.getScriptProperties();
  const nameOf = function (row) { return String(row.Username || '').trim().toLowerCase(); };
  const admins = getSheetData_(SHEET_ADMINS).filter(nameOf);
  const residents = {};
  getSheetData_(SHEET_WARGA).forEach(function (row) { if (nameOf(row)) residents[nameOf(row)] = String(row.PIN || ''); });
  const superName = String(getSuperAdminConfig_().username || '').toLowerCase();
  const names = admins.map(nameOf);
  const findings = [];
  admins.forEach(function (row, index) {
    const name = nameOf(row);
    if (names.indexOf(name) !== index) findings.push(name + ': tercatat dua kali di sheet Admins');
    else if (residents[name] !== undefined && residents[name] !== String(row.PIN || '')) findings.push(name + ': PIN di WargaBaru berbeda dari Admins. Jika akun ini dikenal, reset PIN-nya dari Kelola Warga');
  });
  // Baris lama tanpa PIN tidak bisa dipakai masuk, jadi tidak perlu dilaporkan.
  if (superName && (residents[superName] || admins.some(function (row) { return nameOf(row) === superName && String(row.PIN || ''); }))) findings.push(superName + ': username Super Admin dipakai akun lain');
  let known = null;
  try { known = JSON.parse(props.getProperty('ADMIN_NAMES_KNOWN') || 'null'); } catch (ignore) {}
  const added = Array.isArray(known) ? names.filter(function (name, index) { return known.indexOf(name) < 0 && names.indexOf(name) === index; }) : [];
  added.forEach(function (name) { findings.push(name + ': Admin baru sejak pemeriksaan sebelumnya'); });
  props.setProperty('ADMIN_NAMES_KNOWN', JSON.stringify(names));
  // v25: Super Admin Pengurus baru juga dilaporkan, termasuk yang ditulis langsung di sheet.
  invalidateSmallSheetCache_(['admins']);
  const supers = pengurusSuperNames_();
  let knownSupers = null;
  try { knownSupers = JSON.parse(props.getProperty('SUPER_NAMES_KNOWN') || 'null'); } catch (ignore) {}
  if (Array.isArray(knownSupers)) supers.forEach(function (name) { if (knownSupers.indexOf(name) < 0) findings.push(name + ': Super Admin baru sejak pemeriksaan sebelumnya'); });
  props.setProperty('SUPER_NAMES_KNOWN', JSON.stringify(supers));
  const signature = findings.join(' | ');
  if (signature !== (props.getProperty('ADMIN_CHECK_LAST') || '')) {
    props.setProperty('ADMIN_CHECK_LAST', signature);
    if (findings.length) {
      writeApplicationError_('Pemeriksaan akun Admin', new Error(signature), 'sistem');
      queuePush_({ usernames: [superName].concat(supers).filter(Boolean) }, { title: 'Periksa akun Admin', body: findings.length + ' hal perlu dilihat. Periksa daftar di Kelola Admin.', page: 'kelolaAdmin' });
    }
  }
  return findings;
}

// v25: menulis "Tower 2" pada data lama yang belum punya tower (akun berprofil lengkap dan aspirasi),
// supaya isi spreadsheet sama dengan yang dianggap aplikasi. Akun baru yang belum lengkap dibiarkan.
function fillLegacyTower_() {
  const report = { warga: 0, aspirasi: 0 };
  [[SHEET_WARGA, 'warga'], [SHEET_DATA, 'aspirasi']].forEach(function (item) {
    const sheet = getSheet_(item[0]);
    if (!sheet || sheet.getLastRow() < 2) return;
    const towerCol = ensureSheetColumn_(sheet, 'Tower');
    const values = sheet.getDataRange().getValues();
    const headers = values[0].map(String);
    const userCol = headers.indexOf(item[1] === 'warga' ? 'Username' : 'ID'), completeCol = headers.indexOf('ProfileComplete');
    const column = values.slice(1).map(function (row) {
      const now = row[towerCol - 1];
      const legacy = now === '' && String(row[userCol] || '') && (item[1] === 'aspirasi' || isProfileCompleteValue_(row[completeCol]));
      if (legacy) report[item[1]]++;
      return [legacy ? 'Tower ' + TOWER_LEGACY : now];
    });
    if (report[item[1]]) sheet.getRange(2, towerCol, column.length, 1).setValues(column);
  });
  return report;
}

function jalankanPembersihanAkunHarian(e) {
  requireTrustedBackgroundCall_(e, 'jalankanPembersihanAkunHarian');
  if (statusPindah_()) return urusPindahanTertunda_();
  try {
    const report = runAccountCleanup_();
    console.log('Pembersihan akun: ' + JSON.stringify(report));
    try { report.kapasitas = checkSpreadsheetCapacity_(); } catch (err) { writeApplicationError_('checkSpreadsheetCapacity_', err, 'sistem'); }
    try { report.jelajahTitik = withScriptLock_(function () { return fillJelajahCoordinates_(25); }); } catch (err) { writeApplicationError_('fillJelajahCoordinates_', err, 'sistem'); }
    try { report.logNotifikasiDipangkas = withScriptLock_(pruneNotificationLog_); } catch (err) { writeApplicationError_('pruneNotificationLog_', err, 'sistem'); }
    try { report.idAspirasi = withScriptLock_(repairAspirasiIds_); } catch (err) { writeApplicationError_('repairAspirasiIds_', err, 'sistem'); }
    try { report.pin = rapikanPinTersimpan_(); } catch (err) { writeApplicationError_('rapikanPinTersimpan_', err, 'sistem'); }
    try { report.resetPinDitutup = withScriptLock_(tutupResetUsang_); } catch (err) { writeApplicationError_('tutupResetUsang_', err, 'sistem'); }
    try { report.towerLama = withScriptLock_(fillLegacyTower_); } catch (err) { writeApplicationError_('fillLegacyTower_', err, 'sistem'); }
    try { report.berkasKedaluwarsa = hapusBerkasKedaluwarsa_(); } catch (err) { writeApplicationError_('hapusBerkasKedaluwarsa_', err, 'sistem'); }
    try { report.akunAdmin = checkAdminAccounts_(); } catch (err) { writeApplicationError_('checkAdminAccounts_', err, 'sistem'); }
    try { report.retensi = withScriptLock_(applyDataRetention_); } catch (err) { writeApplicationError_('applyDataRetention_', err, 'sistem'); }
    // v20: pasang pemicu pengingat agenda bila belum ada (tanpa perlu dijalankan dari editor).
    try { report.pemicuPengingat = ensureAgendaReminderTrigger_(false) ? 'dibuat' : 'ada'; } catch (err) { writeApplicationError_('ensureAgendaReminderTrigger_', err, 'sistem'); }
    try {
      const fp = PropertiesService.getScriptProperties();
      if (fp.getProperty('FAQ_SEEDED') === '1' && faqMigrationPending_(fp)) { withScriptLock_(ensureFaqSheet_); report.faqBaru = true; }
    } catch (err) { writeApplicationError_('ensureFaqSheet_', err, 'sistem'); }
    return report;
  } catch (err) {
    writeApplicationError_('jalankanPembersihanAkunHarian', err, 'sistem');
    throw err;
  }
}

// Jalankan SEKALI dari editor Apps Script (pilih fungsi ini lalu klik Jalankan).
// Membuat pemicu harian pembersihan akun dan sekaligus meminta izin yang
// dibutuhkan notifikasi push (akses ke layanan eksternal).
function aktifkanOtomatisasiTT2(e) {
  requireTrustedBackgroundCall_(e, 'aktifkanOtomatisasiTT2');
  const handler = 'jalankanPembersihanAkunHarian';
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === handler) ScriptApp.deleteTrigger(trigger);
  });
  ScriptApp.newTrigger(handler).timeBased().everyDays(1).atHour(2).inTimezone('Asia/Jakarta').create();
  ensureAgendaReminderTrigger_(true);
  const fcm = getFcmConfig_();
  let fcmStatus = 'belum diatur (Script Property FCM_SERVICE_ACCOUNT kosong)';
  if (fcm) {
    try { getFcmAccessToken_(true); fcmStatus = 'tersambung ke proyek ' + fcm.project_id; }
    catch (err) { fcmStatus = 'GAGAL: ' + err.message; }
  }
  const message = 'Pemicu pembersihan harian aktif (sekitar 02.00 WIB), mode: ' + getCleanupMode_() + '. Pengingat agenda H-1 aktif (sekitar ' + AGENDA_REMINDER_HOUR + '.00 WIB). Notifikasi push: ' + fcmStatus + '.';
  console.log(message);
  return message;
}

// ===================================================================
// v12 — NOTIFIKASI PUSH (Firebase Cloud Messaging HTTP v1)
// -------------------------------------------------------------------
// • Token perangkat disimpan di sheet tersembunyi PushTokens.
// • Kunci service account Firebase disimpan di Script Properties dengan nama
//   FCM_SERVICE_ACCOUNT (isi file JSON utuh). Tidak pernah di repo/sheet.
//   Bila belum diatur, semua fungsi tetap berjalan; notifikasi tidak terkirim.
// • queuePush_ hanya mengantrekan; pengiriman terjadi setelah kunci skrip
//   dilepas (withScriptLock_) atau lewat flushPushQueue_.
// • Kegagalan kirim tidak pernah menggagalkan aksi utama (simpan aspirasi dll.).
// ===================================================================
const SHEET_PUSH_TOKENS = 'PushTokens';
const PUSH_TOKEN_HEADERS = ['Token', 'Username', 'Platform', 'UpdatedAt'];
const PUSH_MAX_TOKENS_PER_USER = 5;
const PUSH_CHANNEL_ID = 'tt2_umum';
let PUSH_QUEUE_ = [];
let PUSH_FLUSHING_ = false;

function getPushTokenSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_PUSH_TOKENS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_PUSH_TOKENS);
    sheet.getRange(1, 1, 1, PUSH_TOKEN_HEADERS.length).setValues([PUSH_TOKEN_HEADERS]);
    sheet.setFrozenRows(1);
    try { sheet.hideSheet(); } catch (ignore) {}
  }
  return sheet;
}

function readPushTokens_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PUSH_TOKENS);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, PUSH_TOKEN_HEADERS.length).getValues()
    .filter(function (row) { return row[0]; })
    .map(function (row) { return { token: String(row[0]), username: String(row[1] || ''), platform: String(row[2] || '') }; });
}

// Tanpa kunci: pemanggil yang menentukan (lihat catatan kunci bersarang di atas).
function removePushTokensWhere_(predicate) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PUSH_TOKENS);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, PUSH_TOKEN_HEADERS.length).getValues();
  let removed = 0;
  for (let i = values.length - 1; i >= 0; i--) {
    if (predicate(values[i])) { sheet.deleteRow(i + 2); removed++; }
  }
  return removed;
}
function removePushTokensForUser_(username) {
  const target = String(username || '').toLowerCase();
  if (!target) return 0;
  return removePushTokensWhere_(function (row) { return String(row[1] || '').toLowerCase() === target; });
}

function validatePushToken_(token) {
  const value = String(token || '').trim();
  if (value.length < 20 || value.length > 4096 || !/^[A-Za-z0-9:_\-]+$/.test(value)) throw new Error('Token notifikasi tidak valid.');
  return value;
}

// Dipanggil aplikasi setelah login & izin notifikasi diberikan.
function registerPushToken(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const token = validatePushToken_(payload && payload.token);
  const platform = String(payload && payload.platform || 'android').toLowerCase() === 'ios' ? 'ios' : (String(payload && payload.platform || '').toLowerCase() === 'web' ? 'web' : 'android');
  return withScriptLock_(function () {
    const sheet = getPushTokenSheet_();
    // Satu perangkat = satu token. Bila perangkat dipakai akun lain, pemiliknya diganti.
    removePushTokensWhere_(function (row) { return String(row[0]) === token; });
    sheet.appendRow([token, sheetText_(session.username), platform, new Date()]);
    // Batasi jumlah perangkat per akun: hapus yang paling lama.
    const mine = readPushTokens_().filter(function (item) { return item.username.toLowerCase() === session.username.toLowerCase(); });
    if (mine.length > PUSH_MAX_TOKENS_PER_USER) {
      const drop = mine.slice(0, mine.length - PUSH_MAX_TOKENS_PER_USER).map(function (item) { return item.token; });
      removePushTokensWhere_(function (row) { return drop.indexOf(String(row[0])) >= 0; });
    }
    return { success: true };
  });
}

// Dipanggil aplikasi saat keluar, agar perangkat tidak menerima notifikasi akun itu lagi.
function unregisterPushToken(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const token = validatePushToken_(payload && payload.token);
  return withScriptLock_(function () {
    removePushTokensWhere_(function (row) {
      return String(row[0]) === token && String(row[1] || '').toLowerCase() === session.username.toLowerCase();
    });
    return { success: true };
  });
}

// target: { all: true } | { admins: true, bidang, kategori, tower } | { usernames: ['a','b'] }
// message: { title, body, page }
function queuePush_(target, message) {
  PUSH_QUEUE_.push({ target: target || {}, message: message || {} });
  if (SCRIPT_LOCK_DEPTH_ === 0) flushPushQueue_();
}

function getFcmConfig_() {
  const raw = PropertiesService.getScriptProperties().getProperty('FCM_SERVICE_ACCOUNT');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed.client_email || !parsed.private_key || !parsed.project_id) return null;
    return parsed;
  } catch (err) { return null; }
}

function base64UrlJson_(value) {
  return Utilities.base64EncodeWebSafe(JSON.stringify(value)).replace(/=+$/, '');
}

// Token akses OAuth untuk FCM, disimpan di cache 50 menit (berlaku 60 menit).
function getFcmAccessToken_(forceRefresh) {
  const cache = CacheService.getScriptCache();
  if (!forceRefresh) {
    const cached = cache.get('fcm-access-token');
    if (cached) return cached;
  }
  const config = getFcmConfig_();
  if (!config) throw new Error('FCM_SERVICE_ACCOUNT belum diatur.');
  const nowSec = Math.floor(Date.now() / 1000);
  const tokenUri = config.token_uri || 'https://oauth2.googleapis.com/token';
  const unsigned = base64UrlJson_({ alg: 'RS256', typ: 'JWT' }) + '.' + base64UrlJson_({
    iss: config.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: tokenUri, iat: nowSec, exp: nowSec + 3600
  });
  const signature = Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(unsigned, config.private_key)).replace(/=+$/, '');
  const response = UrlFetchApp.fetch(tokenUri, {
    method: 'post', muteHttpExceptions: true,
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + signature }
  });
  if (response.getResponseCode() !== 200) throw new Error('Gagal mendapat token Firebase: HTTP ' + response.getResponseCode() + ' ' + response.getContentText().substring(0, 200));
  const accessToken = JSON.parse(response.getContentText()).access_token;
  cache.put('fcm-access-token', accessToken, 3000);
  return accessToken;
}

// target.bidang/kategori/tower menyaring Admin sesuai haknya; Super Admin Pengurus selalu menerima.
// target.teknis = pemberitahuan teknis (kapasitas data).
function adminReceivesPush_(username, target) {
  const role = accountRole_(username);
  if (role === 'super_admin') return true;
  if (role === 'teknis') return target.teknis === true;
  const access = adminAccessOf_(username);
  if (!access) return false;
  if (target.teknis) return access.hak === null;
  if (!target.bidang) return true;
  if (target.bidang === 'aspirasi') return accessCoversAspirasi_(role, access, target.tower, target.kategori);
  return accessAllows_(role, access, target.bidang);
}

function resolvePushRecipients_(target, allTokens, adminSet) {
  if (target.platform) allTokens = allTokens.filter(function (item) { return (item.platform || 'android') === target.platform; });
  if (target.excludeUsernames && target.excludeUsernames.length) {
    const skip = {};
    target.excludeUsernames.forEach(function (name) { skip[String(name || '').toLowerCase()] = true; });
    allTokens = allTokens.filter(function (item) { return !skip[String(item.username || '').toLowerCase()]; });
  }
  if (target.all) return allTokens;
  if (target.admins) return allTokens.filter(function (item) { return adminSet[item.username.toLowerCase()] && adminReceivesPush_(item.username, target); });
  const wanted = {};
  (target.usernames || []).forEach(function (name) { wanted[String(name || '').toLowerCase()] = true; });
  return allTokens.filter(function (item) { return wanted[item.username.toLowerCase()]; });
}

function buildFcmMessage_(token, message) {
  const data = { page: String(message.page || 'beranda') };
  if (message.url && /^https:\/\//.test(message.url)) data.url = String(message.url);
  return {
    message: {
      token: token,
      notification: { title: String(message.title || 'Teras WAP').substring(0, 100), body: String(message.body || '').substring(0, 400) },
      data: data,
      android: { priority: 'HIGH', notification: Object.assign({ channel_id: PUSH_CHANNEL_ID, icon: 'ic_stat_tt2', color: '#0E9CBF' }, message.tag ? { tag: String(message.tag).substring(0, 64) } : {}) },
      apns: Object.assign({ payload: { aps: { sound: 'default' } } }, message.tag ? { headers: { 'apns-collapse-id': String(message.tag).substring(0, 64) } } : {})
    }
  };
}

// Mengirim semua notifikasi yang diantrekan. Tidak pernah melempar error.
function flushPushQueue_() {
  if (PUSH_FLUSHING_ || !PUSH_QUEUE_.length) return { sent: 0, failed: 0 };
  PUSH_FLUSHING_ = true;
  const queue = PUSH_QUEUE_;
  PUSH_QUEUE_ = [];
  const result = { sent: 0, failed: 0, removed: 0 };
  // v18 (A5): hitungan per notifikasi untuk LogNotifikasi.
  queue.forEach(function (item) { item.stat = { devices: 0, sent: 0, failed: 0, note: '' }; });
  try {
    const config = getFcmConfig_();
    if (!config) { queue.forEach(function (item) { item.stat.note = 'FCM belum diatur'; }); return result; }
    const allTokens = readPushTokens_();
    if (!allTokens.length) { queue.forEach(function (item) { item.stat.note = 'Belum ada perangkat terdaftar'; }); return result; }
    const needsAdmins = queue.some(function (item) { return item.target.admins; });
    const adminSet = needsAdmins ? getAdminUsernameSet_() : {};
    const accessToken = getFcmAccessToken_();
    const url = 'https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(config.project_id) + '/messages:send';
    const jobs = [];
    queue.forEach(function (item) {
      const seen = {};
      resolvePushRecipients_(item.target, allTokens, adminSet).forEach(function (recipient) {
        if (seen[recipient.token]) return;
        seen[recipient.token] = true;
        item.stat.devices++;
        jobs.push({ token: recipient.token, item: item, body: buildFcmMessage_(recipient.token, item.message) });
      });
    });
    const invalid = [];
    for (let start = 0; start < jobs.length; start += 100) {
      const batch = jobs.slice(start, start + 100);
      const responses = UrlFetchApp.fetchAll(batch.map(function (job) {
        return { url: url, method: 'post', contentType: 'application/json', muteHttpExceptions: true,
          headers: { Authorization: 'Bearer ' + accessToken }, payload: JSON.stringify(job.body) };
      }));
      responses.forEach(function (response, index) {
        const code = response.getResponseCode();
        if (code === 200) { result.sent++; batch[index].item.stat.sent++; return; }
        result.failed++;
        batch[index].item.stat.failed++;
        const text = response.getContentText();
        if (code === 404 || /UNREGISTERED|registration-token-not-registered/.test(text) ||
            (code === 400 && /INVALID_ARGUMENT/.test(text) && /token/i.test(text))) invalid.push(batch[index].token);
        if (code === 401) CacheService.getScriptCache().remove('fcm-access-token');
      });
    }
    if (invalid.length) {
      withScriptLock_(function () {
        result.removed = removePushTokensWhere_(function (row) { return invalid.indexOf(String(row[0])) >= 0; });
      });
    }
  } catch (err) {
    queue.forEach(function (item) { if (!item.stat.note) item.stat.note = 'Galat: ' + String(err && err.message || err).substring(0, 120); });
    try { writeApplicationError_('flushPushQueue_', err, 'sistem'); } catch (ignore) {}
  } finally {
    try { writeNotificationLog_(queue); } catch (logErr) { try { writeApplicationError_('writeNotificationLog_', logErr, 'sistem'); } catch (ignore) {} }
    PUSH_FLUSHING_ = false;
  }
  return result;
}

// -------------------------------------------------------------------
// v18 (A5) — LOG RIWAYAT NOTIFIKASI
// Sheet tersembunyi LogNotifikasi. Admin melihat notifikasi untuk admin dan
// untuk semua warga; Super Admin melihat semuanya (termasuk ke warga tertentu).
// Disimpan maksimal NOTIF_LOG_MAX_ROWS baris terbaru.
// -------------------------------------------------------------------
const SHEET_NOTIF_LOG = 'LogNotifikasi';
const NOTIF_LOG_HEADERS = ['Waktu', 'Jenis', 'Sasaran', 'Judul', 'Isi', 'Halaman', 'Perangkat', 'Terkirim', 'Gagal', 'Catatan'];
const NOTIF_LOG_MAX_ROWS = 2000;

function describePushTarget_(target) {
  target = target || {};
  const suffix = target.platform ? ' (' + target.platform + ')' : '';
  if (target.all) return { kind: 'semua', text: 'Semua warga' + suffix };
  if (target.admins) return { kind: 'admin', text: 'Admin' + (target.teknis ? ' teknis' : target.bidang ? ' bidang ' + ADMIN_PERMISSIONS[target.bidang] : '') + (target.excludeUsernames && target.excludeUsernames.length ? ' (kecuali ' + target.excludeUsernames.join(', ') + ')' : '') + suffix };
  return { kind: 'pribadi', text: (target.usernames || []).join(', ') + suffix };
}

function writeNotificationLog_(queue) {
  if (!queue || !queue.length) return;
  const rows = queue.map(function (item) {
    const target = describePushTarget_(item.target);
    const st = item.stat || { devices: 0, sent: 0, failed: 0, note: '' };
    return [new Date(), target.kind, sheetText_(target.text), sheetText_(String(item.message.title || '').substring(0, 100)),
      sheetText_(String(item.message.body || '').substring(0, 400)), String(item.message.page || ''), st.devices, st.sent, st.failed, sheetText_(st.note || '')];
  });
  // Tanpa withScriptLock_: fungsi ini bisa terpanggil saat kunci masih dipegang
  // (mis. updateTindakLanjut memakai LockService langsung). appendRow aman dipakai bersamaan.
  const sheet = getNotificationLogSheet_();
  rows.forEach(function (row) { sheet.appendRow(row); });
}

function getNotificationLogSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NOTIF_LOG);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NOTIF_LOG);
    sheet.appendRow(NOTIF_LOG_HEADERS);
    sheet.setFrozenRows(1);
    try { sheet.hideSheet(); } catch (ignore) {}
  }
  return sheet;
}

// Dipanggil pemicu harian (di dalam kunci).
function pruneNotificationLog_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NOTIF_LOG);
  if (!sheet) return 0;
  const extra = sheet.getLastRow() - 1 - NOTIF_LOG_MAX_ROWS;
  if (extra > 0) sheet.deleteRows(2, extra);
  return Math.max(0, extra);
}

function getNotificationLog(sessionToken) {
  const session = requireSession_(sessionToken, ['admin', 'super_admin', 'teknis']);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NOTIF_LOG);
  if (!sheet || sheet.getLastRow() < 2) return { success: true, items: [] };
  const isSuper = session.role === 'super_admin';
  const items = getSheetData_(SHEET_NOTIF_LOG).filter(function (row) {
    const kind = String(row.Jenis || '');
    if (isSuper) return true;
    // Admin yang haknya dibatasi hanya melihat kiriman untuk semua warga.
    return kind === 'semua' || (kind === 'admin' && (session.role === 'teknis' || session.akses.hak === null));
  }).slice(-150).reverse().map(function (row) {
    return {
      waktu: row.Waktu ? formatTanggal_(row.Waktu) : '', jenis: String(row.Jenis || ''), sasaran: String(row.Sasaran || ''),
      judul: String(row.Judul || ''), isi: String(row.Isi || ''), halaman: String(row.Halaman || ''),
      perangkat: Number(row.Perangkat) || 0, terkirim: Number(row.Terkirim) || 0, gagal: Number(row.Gagal) || 0, catatan: String(row.Catatan || '')
    };
  });
  return { success: true, items: items, isSuper: isSuper };
}

// ===================================================================
// v12 — PENGUMUMAN PENGURUS
// Disimpan di sheet Pengumuman, dikirim sebagai notifikasi ke semua perangkat,
// dan tampil di Beranda selama 3 hari (untuk warga tanpa APK/notifikasi).
// ===================================================================
const SHEET_PENGUMUMAN = 'Pengumuman';
const PENGUMUMAN_HEADERS = ['ID', 'DikirimPada', 'Judul', 'Isi', 'Oleh', 'Perangkat'];
const PENGUMUMAN_HOME_DAYS = 3;
const PENGUMUMAN_MAX_PER_HOUR = 10;

function getPengumumanSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_PENGUMUMAN);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_PENGUMUMAN);
    sheet.getRange(1, 1, 1, PENGUMUMAN_HEADERS.length).setValues([PENGUMUMAN_HEADERS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readPengumuman_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PENGUMUMAN);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, PENGUMUMAN_HEADERS.length).getValues()
    .filter(function (row) { return row[0]; })
    .map(function (row) {
      const sentAt = new Date(row[1]);
      return { id: String(row[0]), dikirimPada: isNaN(sentAt.getTime()) ? '' : sentAt.toISOString(), judul: String(row[2] || ''),
        isi: String(row[3] || ''), oleh: String(row[4] || ''), perangkat: Number(row[5] || 0) };
    })
    .sort(function (a, b) { return String(b.dikirimPada).localeCompare(String(a.dikirimPada)); });
}

function sendPengumuman(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin'], 'informasi');
  if (!isAdminUsername_(session.username)) return { success: false, message: 'Anda tidak memiliki akses.' };
  try {
    const judul = validateString_(payload.judul, 'Judul pengumuman', 3, 80);
    const isi = validateString_(payload.isi, 'Isi pengumuman', 3, 500);
    return withScriptLock_(function () {
      if (isHourlyLimitReached_('pengumuman', PENGUMUMAN_MAX_PER_HOUR)) {
        return { success: false, message: 'Batas ' + PENGUMUMAN_MAX_PER_HOUR + ' pengumuman per jam tercapai. Coba lagi nanti.' };
      }
      const deviceCount = readPushTokens_().length;
      const id = 'PGM-' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMddHHmmss') + '-' + Math.floor(Math.random() * 1000);
      getPengumumanSheet_().appendRow([id, new Date(), sheetText_(judul), sheetText_(isi), sheetText_(session.username), deviceCount]);
      countHourlyEvent_('pengumuman');
      writeAuditLog_('KIRIM_PENGUMUMAN', session.username, id, judul);
      queuePush_({ all: true }, { title: judul, body: isi, page: 'beranda' });
      return { success: true, id: id, perangkat: deviceCount, pushAktif: !!getFcmConfig_() };
    });
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function getPengumumanTerbaru(sessionToken) {
  requireSession_(sessionToken, SEMUA_PERAN);
  const latest = readPengumuman_()[0];
  if (!latest || !latest.dikirimPada) return { success: true, pengumuman: null };
  const age = Date.now() - new Date(latest.dikirimPada).getTime();
  return { success: true, pengumuman: age <= PENGUMUMAN_HOME_DAYS * DAY_MS_ ? latest : null };
}

function getPengumumanAdmin(sessionToken) {
  const session = requireSession_(sessionToken, ['admin', 'super_admin'], 'informasi');
  if (!isAdminUsername_(session.username)) return { success: false, message: 'Anda tidak memiliki akses.' };
  return { success: true, daftar: readPengumuman_().slice(0, 20), perangkat: readPushTokens_().length, pushAktif: !!getFcmConfig_() };
}

function formatAgendaDateForPush_(date, startTime) {
  const parsed = date instanceof Date ? date : new Date(String(date || '') + 'T00:00:00+07:00');
  const label = isNaN(parsed.getTime()) ? String(date || '') : Utilities.formatDate(parsed, 'Asia/Jakarta', 'dd/MM/yyyy');
  const time = String(startTime || '').trim();
  return label + (time ? ' pukul ' + time : '');
}

// ===================================================================
// v13 — LAPORAN RILIS APK OTOMATIS DARI GITHUB
// -------------------------------------------------------------------
// Workflow GitHub memanggil reportApkRelease setelah APK terlampir di rilis.
// Fungsi ini:
//   1. menulis ApkVersiTerbaru & ApkTautanUnduh di SystemConfig,
//   2. mengirim notifikasi "Versi baru tersedia" ke semua HP Android
//      (warga DAN admin) yang memasang aplikasi.
// Keamanan: GitHub TIDAK memegang akun Google siapa pun. Ia hanya tahu satu
// kata sandi rilis (Script Property RELEASE_SECRET = GitHub Secret
// TT2_RELEASE_SECRET). Tautan unduhan tidak bisa diatur pemanggil (selalu
// tautan tetap di bawah), dan versi harus lebih baru dari yang tercatat,
// jadi kata sandi yang bocor paling jauh hanya bisa memicu satu notifikasi.
// ===================================================================
const APK_DOWNLOAD_URL = 'https://github.com/ryuuzaki-min/Teras-Tower-2-WAP/releases/latest/download/TerasTower2.apk';

function compareVersionStrings_(a, b) {
  const pa = String(a || '0').split('.').map(Number);
  const pb = String(b || '0').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

function constantTimeEquals_(a, b) {
  a = String(a || ''); b = String(b || '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

// v14: Google Sheets bisa mengubah teks "1.2.0" menjadi TANGGAL. Versi yang tidak
// berbentuk angka.angka.angka dianggap kosong, dan sumber utamanya Script Properties.
function normalizeVersion_(value) {
  const text = value instanceof Date ? '' : String(value == null ? '' : value).trim();
  return /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(text) ? text : '';
}
function getLatestApkInfo_() {
  const props = PropertiesService.getScriptProperties();
  const config = getSystemConfig_();
  const version = normalizeVersion_(props.getProperty('APK_LATEST_VERSION')) || normalizeVersion_(config.ApkVersiTerbaru);
  const url = String(props.getProperty('APK_LATEST_URL') || config.ApkTautanUnduh || '').trim();
  return { version: version, url: /^https:\/\//.test(url) ? url : '' };
}

function reportApkRelease(payload) {
  const expected = PropertiesService.getScriptProperties().getProperty('RELEASE_SECRET');
  if (!expected || expected.length < 24) return { success: false, message: 'RELEASE_SECRET belum diatur di Script Properties.' };
  if (!constantTimeEquals_(payload && payload.secret, expected)) {
    writeAuditLog_('LAPORAN_RILIS_DITOLAK', 'github', '', 'Kata sandi rilis salah');
    return { success: false, message: 'Kata sandi rilis salah.' };
  }
  const version = String(payload && payload.version || '').trim();
  if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(version)) return { success: false, message: 'Format versi harus angka.angka.angka.' };
  return withScriptLock_(function () {
    const current = getLatestApkInfo_().version;
    if (current && compareVersionStrings_(version, current) <= 0) {
      return { success: true, changed: false, message: 'Versi ' + version + ' tidak lebih baru dari ' + current + '; tidak ada yang diubah.' };
    }
    PropertiesService.getScriptProperties().setProperties({ APK_LATEST_VERSION: version, APK_LATEST_URL: APK_DOWNLOAD_URL });
    // Tanda petik di depan memaksa Sheets menyimpan sebagai teks, bukan tanggal.
    upsertSystemConfigValue_('ApkVersiTerbaru', "'" + version);
    upsertSystemConfigValue_('ApkTautanUnduh', APK_DOWNLOAD_URL);
    writeAuditLog_('RILIS_APK', 'github', version, APK_DOWNLOAD_URL);
    queuePush_({ all: true, platform: 'android' }, {
      title: 'Versi baru Teras WAP',
      body: 'Versi ' + version + ' sudah tersedia. Ketuk untuk mengunduh, lalu pasang di atas aplikasi lama.',
      page: 'beranda',
      url: APK_DOWNLOAD_URL
    });
    return { success: true, changed: true, version: version, url: APK_DOWNLOAD_URL };
  });
}

// v15: isi FAQ bawaan. Dipakai sampai Admin pertama kali mengubah FAQ; setelah itu
// isinya disalin ke sheet "FAQ" dan sheet itulah sumbernya.
const FAQ_DEFAULTS = [
  ["Mengenal aplikasi","warga","Apa itu Teras WAP?","Aplikasi warga Tower 1, 2, dan 3 Wisma Atlet Pademangan untuk menyampaikan aspirasi, menilai layanan, melihat agenda, menghubungi nomor penting, dan berbagi rekomendasi tempat di sekitar. Aplikasi dikelola pengurus Paguyuban."],
  ["Mengenal aplikasi","warga","Apa saja isi menu bawah?","Kontak Darurat untuk nomor yang perlu cepat dihubungi. Tombol tengah (Aspirasi) untuk mengirim masukan, kritik, atau pengaduan. Menu berisi semua layanan lain. Logo di kiri atas membawa Anda kembali ke Beranda."],
  ["Mengenal aplikasi","warga","Apa yang tampil di Beranda?","Salam dan jam, pengumuman terbaru dari pengurus, banner kegiatan, agenda terdekat, dan ringkasan kepuasan layanan warga."],
  ["Mengenal aplikasi","warga","Bagaimana memasang aplikasi di HP?","Android: unduh berkas APK dari tautan resmi pengurus, lalu izinkan pemasangan dari sumber tersebut saat diminta. iPhone: buka alamat aplikasi di Safari, tekan tombol Bagikan, lalu pilih “Tambahkan ke Layar Utama”."],
  ["Mengenal aplikasi","warga","Bagaimana saya tahu ada versi baru?","Spanduk kuning muncul di dalam aplikasi dan HP Android menerima notifikasi. Tautan unduhan selalu sama, jadi cukup buka tautan itu lagi lalu pasang di atas versi lama. Data Anda tidak hilang."],
  ["Akun & masuk","warga","Bagaimana cara mendaftar?","Di layar masuk, pilih Daftar. Isi username, PIN 6 angka, dan data diri, lalu lengkapi profil (status di wisma, lantai, unit, dan nomor WhatsApp)."],
  ["Akun & masuk","warga","Kenapa profil harus dilengkapi dalam 7 hari?","Akun yang profilnya belum lengkap 7 hari setelah mendaftar dihapus otomatis supaya data warga tetap rapi. Pengingat muncul beberapa hari sebelumnya. Jika terhapus, Anda bisa mendaftar lagi."],
  ["Akun & masuk","warga","Apa arti “Ingat saya”?","Jika dicentang, Anda tetap masuk selama 30 hari di HP itu. Tanpa centang, sesi berakhir setelah sekitar 6 jam. Jangan centang di HP milik orang lain."],
  ["Akun & masuk","warga","Saya lupa PIN. Apa yang harus dilakukan?","Di layar masuk, tekan “Lupa PIN?” lalu isi username. Admin akan membuat PIN baru dan mengirimkannya ke WhatsApp Anda."],
  ["Akun & masuk","warga","Bisakah saya mengganti PIN sendiri?","Bisa. Buka Profil Saya, lalu ketuk “Ganti PIN”. Jika lupa PIN lama, ajukan reset lewat “Lupa PIN?” di layar masuk."],
  ["Akun & masuk","warga","Bagaimana mengubah nomor WhatsApp, lantai, atau unit?","Buka Menu → Profil Saya. Nomor WhatsApp hanya bisa diubah oleh pemilik akun, Admin tidak dapat mengubahnya."],
  ["Aspirasi & riwayat","warga","Apa beda Masukan, Kritik, dan Pengaduan?","Masukan: usulan perbaikan atau ide. Kritik: keberatan terhadap layanan atau kebijakan. Pengaduan: masalah nyata yang perlu ditangani, misalnya fasilitas rusak, kotor, atau tidak aman. Pengaduan bisa disertai foto dan tingkat prioritas."],
  ["Aspirasi & riwayat","warga","Data pelapor diambil dari mana?","Nama, status, lantai, unit, dan nomor WhatsApp diambil dari profil Anda. Untuk mengubahnya, tekan “Ubah di Profil”."],
  ["Aspirasi & riwayat","warga","Apa bedanya lokasi masalah dengan lantai/unit saya?","Lantai dan unit adalah tempat tinggal Anda. Lokasi masalah adalah tempat kejadiannya, misalnya lift, lobi, atau lantai lain."],
  ["Aspirasi & riwayat","warga","Apa arti status di Riwayat?","Dibaca: aspirasi sudah diterima pengurus dan sedang ditangani. Diselesaikan: sudah ditindaklanjuti, kadang disertai catatan dan foto. Ditolak: tidak dapat diproses, alasannya tercantum di kartu aspirasi."],
  ["Aspirasi & riwayat","warga","Apakah saya diberi tahu jika status berubah?","Ya. Aplikasi Android menerima notifikasi, dan tanda angka muncul di menu Riwayat."],
  ["Aspirasi & riwayat","warga","Apa maksud kesediaan swadaya?","Pernyataan bahwa Anda bersedia ikut membantu, misalnya tenaga atau iuran, bila penyelesaiannya membutuhkan peran warga. Tidak wajib."],
  ["Kepuasan layanan","warga","Layanan apa saja yang dinilai?","Pengelola Gedung, Pengelola Parkir, Pengelola Food Court, dan Paguyuban."],
  ["Kepuasan layanan","warga","Bagaimana cara menilai?","Geser slider ke angka 0 (sangat tidak puas) sampai 100 (sangat puas), tambahkan komentar bila perlu, lalu tekan Kirim Penilaian pada layanan tersebut."],
  ["Kepuasan layanan","warga","Berapa kali saya boleh menilai?","Satu kali per layanan setiap minggu. Layanan yang sudah dinilai terkunci sampai minggu berikutnya."],
  ["Kepuasan layanan","warga","Siapa yang melihat penilaian saya?","Pengurus melihat rekap dan komentar untuk perbaikan layanan. Rata-rata seluruh warga tampil di Beranda."],
  ["Kalender kerja","warga","Apa arti warna di kalender?","Merah: hari Minggu dan libur nasional. Jingga: hari Sabtu. Titik jingga: hari peringatan nasional. Titik biru: hari peringatan internasional. Kotak bergaris tebal: hari ini. Daftar hari libur dan peringatan bulan itu tampil di bawah kalender."],
  ["Kalender kerja","warga","Bagaimana melihat detail agenda?","Sentuh tanggalnya. Detail agenda, nama hari libur, atau hari peringatan muncul di jendela kecil."],
  ["Kalender kerja","warga","Bagaimana mengusulkan agenda?","Tekan “+ Usulkan agenda” atau pilih tanggal lalu tekan tombol usulan. Agenda tampil setelah disetujui Admin."],
  ["Kalender kerja","warga","Waktu agenda memakai zona apa?","Semua jam memakai Waktu Indonesia Barat (WIB)."],
  ["Kontak darurat & penting","warga","Apa beda Kontak Darurat dan Kontak Penting?","Kontak Darurat berisi nomor untuk keadaan genting seperti ambulans, pemadam kebakaran, polisi, dan rumah sakit. Kontak Penting berisi nomor sehari-hari di lingkungan WAP, misalnya pengelola dan keamanan."],
  ["Kontak darurat & penting","warga","Bagaimana cara menghubungi?","Sentuh kotak kontak, lalu pilih Telepon atau WhatsApp."],
  ["Kontak darurat & penting","warga","Nomornya salah atau sudah tidak aktif?","Sampaikan lewat Aspirasi (jenis Masukan) agar Admin memperbaikinya."],
  ["Jelajah sekitar","warga","Apa itu Jelajah Sekitar?","Kumpulan rekomendasi tempat di sekitar WAP dari sesama warga: kuliner, jasa, kesehatan, fasilitas umum, dan lainnya. Halaman depannya menampilkan tempat yang paling disukai warga dan yang baru ditambahkan."],
  ["Jelajah sekitar","warga","Bagaimana mencari tempat?","Ketik di kolom cari (nama, jenis, tag, atau alamat), atau ketuk kategori. Hasil bisa diurutkan berdasarkan rating, jarak terdekat dari WAP, atau yang terbaru, dan disaring hanya yang Terverifikasi."],
  ["Jelajah sekitar","warga","Bagaimana memberi rekomendasi?","Pilih Beri rekomendasi. Langkah 1: cari nama tempat atau alamatnya, pilih hasil yang tepat, lalu geser titik di peta bila perlu. Bisa juga memakai lokasi Anda saat sedang berada di sana. Langkah 2: pilih kategori dan jenis, ceritakan tempatnya, lalu kirim. Tidak perlu membuka Google Maps."],
  ["Jelajah sekitar","warga","Tempatnya tidak ditemukan saat dicari. Bagaimana?","Tempat kecil kadang belum terdaftar di Google. Geser atau ketuk titik di peta tepat di lokasinya, lalu tulis namanya di langkah 2. Anda juga bisa menempel tautan Google Maps lewat pilihan di bawah peta."],
  ["Jelajah sekitar","warga","Apa arti angka 1–5 pada kisaran harga?","Perkiraan harga per orang: 1 = di bawah Rp15 ribu, 2 = Rp15–30 ribu, 3 = Rp30–50 ribu, 4 = Rp50–100 ribu, 5 = di atas Rp100 ribu. Boleh dikosongkan."],
  ["Jelajah sekitar","warga","Bagaimana memberi rating dan ulasan?","Buka detail tempat, pilih bintang, dan tulis komentar. Setiap akun punya satu ulasan per tempat dan bisa mengubahnya kapan saja."],
  ["Jelajah sekitar","warga","Apa fungsi tombol Simpan, Bagikan ke WA, dan Rute?","Simpan menaruh tempat di daftar Simpanan saya. Bagikan ke WA mengirim nama, rating, alamat, dan tautan lokasi lewat WhatsApp. Rute membuka petunjuk arah di Google Maps."],
  ["Jelajah sekitar","warga","Infonya salah atau tempatnya sudah tutup. Apa yang harus dilakukan?","Buka detail tempat, tekan Laporkan, pilih alasannya, lalu kirim. Admin langsung mendapat notifikasi untuk memeriksanya."],
  ["Jelajah sekitar","warga","Bisakah mengubah rekomendasi yang sudah saya kirim?","Bisa. Buka detail tempat yang Anda kirim, lalu tekan Ubah rekomendasi saya."],
  ["Jelajah sekitar","warga","Kenapa muncul peringatan tempat dengan nama mirip?","Supaya satu tempat tidak tercatat dua kali. Bila tempatnya sama, beri ulasan di tempat yang sudah ada. Bila memang berbeda, lanjutkan saja."],
  ["Jelajah sekitar","warga","Apa arti tanda Terverifikasi?","Tempat tersebut sudah diperiksa Admin, misalnya lokasi dan namanya sudah dicocokkan."],
  ["Notifikasi & masukan aplikasi","warga","Kenapa saya tidak menerima notifikasi?","Notifikasi hanya untuk aplikasi Android versi terbaru. Pastikan izin notifikasi diaktifkan saat diminta. Pengguna iPhone dan browser tetap bisa melihat pengumuman di Beranda."],
  ["Notifikasi & masukan aplikasi","warga","Berapa lama pengumuman tampil di Beranda?","Pengumuman pengurus tampil di Beranda selama 3 hari."],
  ["Notifikasi & masukan aplikasi","warga","Apa beda Masukan Pengembangan dengan Aspirasi?","Masukan Pengembangan khusus untuk aplikasi ini, misalnya ide fitur, tampilan, atau kendala, dan dibaca Super Admin. Masalah di gedung atau layanan disampaikan lewat Aspirasi. Status masukan bisa dilihat di tab Riwayat Saya."],
  ["Untuk Admin","admin","Apa isi Kartu Pengelolaan?","Semua menu pengelolaan: warga, aspirasi, kepuasan, agenda, pengumuman, nomor penting dan darurat, Jelajah, FAQ, serta log. Tombol Layanan di menu bawah membuka layanan yang sama seperti yang dilihat warga, termasuk Profil dan halaman Bantuan & FAQ ini."],
  ["Untuk Admin","admin","Bagaimana menindaklanjuti aspirasi?","Buka Kelola Aspirasi, pilih aspirasi, ubah statusnya, lalu isi catatan tindak lanjut (dan foto bila ada). Pengirim otomatis mendapat notifikasi saat status berubah. Aspirasi prioritas tinggi atau yang lebih dari 7 hari belum selesai ikut disorot di Perlu Tindakan."],
  ["Untuk Admin","admin","Bagaimana mereset PIN warga?","Buka Kelola Warga, lalu tekan tombol kirim PIN (ikon pesawat kertas) pada warga tersebut. Sistem membuat PIN acak baru dan membuka draf WhatsApp berisi PIN itu. Pesan tidak terkirim otomatis, periksa dulu lalu kirim."],
  ["Untuk Admin","admin","Apa arti “Data warga perlu diverifikasi”?","Ada isian lantai/unit yang tidak wajar, misalnya nomor unit tidak sesuai lantainya. Periksa dan perbaiki di Kelola Warga."],
  ["Untuk Admin","admin","Bagaimana mengirim pengumuman?","Buka Kirim Pengumuman, isi judul dan isi. Pengumuman dikirim sebagai notifikasi ke semua HP Android dan tampil di Beranda selama 3 hari. Maksimal 10 pengumuman per jam."],
  ["Untuk Admin","admin","Bagaimana mengelola agenda dan usulan warga?","Di Kelola Agenda, tambahkan agenda atau periksa usulan warga lalu setujui atau tolak. Agenda yang tidak dipakai bisa diarsipkan tanpa menghapus riwayatnya."],
  ["Untuk Admin","admin","Bagaimana mengatur Nomor Penting dan Darurat?","Nomor Penting punya kategori Pengelola, Keamanan, dan Lainnya. Warga melihat kelompoknya bila kategorinya lebih dari satu. Satu kontak bisa punya beberapa nomor, pisahkan dengan koma."],
  ["Untuk Admin","admin","Apa yang bisa diatur di Kelola Jelajah?","Empat tab: Tabel Rekomendasi (ubah, verifikasi, arsipkan, moderasi komentar), Kategori & Jenis, Laporan (laporan info salah dari warga), dan Pengaturan (titik acuan WAP dan pelengkapan titik lokasi data lama)."],
  ["Untuk Admin","admin","Kenapa jarak belum tampil di Jelajah?","Jarak dihitung dari titik acuan WAP yang diatur di Kelola Jelajah → Pengaturan. Cara paling tepat: berdiri di area WAP, tekan Pakai lokasi saya, lalu Simpan titik."],
  ["Untuk Admin","admin","Bagaimana menangani laporan info salah?","Buka Kelola Jelajah → Laporan. Ubah tempatnya bila infonya salah, arsipkan bila tempatnya sudah tutup, lalu tekan Tandai selesai."],
  ["Untuk Admin","admin","Apa fungsi Notifikasi dan Tandai semua dibaca?","Halaman Notifikasi merangkum data baru sejak terakhir Anda membuka tiap menu, ditambah daftar Perlu Tindakan. Tandai semua dibaca mengosongkan hitungan tanpa menghapus data."],
  ["Untuk Admin","admin","Bagaimana mengubah isi FAQ?","Buka Kartu Pengelolaan → Kelola FAQ. Tambah, ubah, hapus, atau geser urutan pertanyaan. Pilih \"Tampil untuk\" agar pertanyaan hanya terlihat oleh peran tertentu. Perubahan langsung tampil di Bantuan & FAQ."],
  ["Untuk Admin","admin","Apa itu Log Pengelolaan?","Catatan tindakan pengelolaan: siapa melakukan apa dan kapan. Admin melihat log miliknya sendiri; Super Admin melihat semuanya."],
  ["Untuk Super Admin","super","Apa isi Kelola Aplikasi?","Empat tab: Warna & Tampilan (warna tema dan gambar latar), Banner (gambar bergilir di Beranda), Masukan (masukan pengembangan aplikasi dari warga), dan Penyimpanan (kapasitas data)."],
  ["Untuk Super Admin","super","Apakah warna tema bebas dipilih?","Ya. Aplikasi otomatis menyesuaikan warna teks dan tombol agar tetap terbaca. Pratinjau di editor menunjukkan hasil yang sama dengan aplikasi."],
  ["Untuk Super Admin","super","Apa arti tab Penyimpanan?","Google Sheets membatasi 10 juta sel per berkas, termasuk baris dan kolom kosong. Tab ini menunjukkan persentase terpakai dan perkiraan baris baru yang masih muat di tiap sheet. Peringatan muncul di Notifikasi pada 75% dan 90%, dan Admin mendapat notifikasi sekali per tingkat."],
  ["Untuk Super Admin","super","Bagaimana mengosongkan penyimpanan?","Hapus baris dan kolom kosong di sheet terbesar (klik kanan → hapus baris/kolom), atau pindahkan data lama (misalnya aspirasi tahun lalu) ke berkas arsip lain."],
  ["Untuk Super Admin","super","Hari libur di kalender datang dari mana?","Dari kalender publik Google “Hari Libur di Indonesia”, ditambah daftar hari internasional. Untuk koreksi, buat sheet HariLibur dengan kolom Tanggal | Nama | Jenis (Libur, Peringatan, Internasional, atau Hapus). Contoh tanggal: 2026-11-12."],
  ["Untuk Super Admin","super","Apa isi Log Sistem?","Daftar kesalahan aplikasi selama 60 hari terakhir dan pemeriksaan struktur database. Gunakan saat ada laporan fitur yang tidak berjalan."],
  ["Untuk Super Admin","super","Siapa yang bisa menambah Admin?","Hanya Super Admin, lewat Kelola Admin."]
];

// ===================================================================
// v15 — BANTUAN & FAQ (dapat dikelola Admin)
// -------------------------------------------------------------------
// Sheet "FAQ": ID | Bagian | Peran | Pertanyaan | Jawaban | Urutan | UpdatedAt | UpdatedBy
// Peran: warga (semua akun), admin (Admin & Super Admin), super (Super Admin).
// Sebelum ada perubahan pertama, aplikasi memakai FAQ_DEFAULTS. Saat Admin pertama
// kali menyimpan, isi bawaan disalin ke sheet (Script Property FAQ_SEEDED=1),
// sehingga menghapus semua pertanyaan tidak memunculkan isi bawaan lagi.
// ===================================================================
const SHEET_FAQ = 'FAQ';
const FAQ_HEADERS = ['ID', 'Bagian', 'Peran', 'Pertanyaan', 'Jawaban', 'Urutan', 'UpdatedAt', 'UpdatedBy'];
const FAQ_ROLES = ['warga', 'admin', 'super'];

// v19: FAQ untuk fitur baru. Ikut jadi bawaan pada instalasi baru, dan ditambahkan
// SEKALI ke sheet FAQ yang sudah ada (Script Property FAQ_V19=1), tanpa menimpa isi.
const FAQ_V19_ADDITIONS = [
  ['Papan Tindak Lanjut', 'warga', 'Apa itu Papan Tindak Lanjut?', 'Papan yang menunjukkan perkembangan aspirasi tentang fasilitas bersama: masuk, dibaca pengurus, ditindaklanjuti, sampai selesai. Hanya aspirasi yang dipilih pengurus yang tampil, dan nama, unit, nomor WhatsApp, isi asli, serta foto pelapor tidak pernah ditampilkan.'],
  ['Papan Tindak Lanjut', 'warga', 'Untuk apa tombol "Saya juga"?', 'Tekan bila Anda mengalami masalah yang sama. Jumlahnya membantu pengurus menentukan prioritas. Tekan sekali lagi untuk membatalkan.'],
  ['Papan Tindak Lanjut', 'warga', 'Aspirasi saya tampil di papan. Bisa disembunyikan?', 'Bisa. Buka Riwayat Saya, lalu ketuk "Sembunyikan dari papan" pada aspirasi itu. Pengurus akan diberi tahu.'],
  ['Papan Tindak Lanjut', 'admin', 'Kapan aspirasi sebaiknya ditampilkan di papan?', 'Untuk masalah fasilitas bersama (lift, lampu, kebersihan lorong, parkir). Tulis judul dan catatan versi publik tanpa nama, nomor unit, atau nomor telepon, lalu centang konfirmasi privasi. Pelapor mendapat notifikasi dan bisa menyembunyikannya.'],
  ['Dinding Apresiasi', 'warga', 'Apa itu Dinding Apresiasi?', 'Tempat mengucapkan terima kasih kepada petugas keamanan, kebersihan, teknisi, pengelola, pengurus, atau sesama warga. Apresiasi langsung tampil, dan pengirimnya ditampilkan sebagai jenis warga, bukan nama. Maksimal 5 apresiasi per hari.'],
  ['Dinding Apresiasi', 'warga', 'Bagaimana menghapus apresiasi?', 'Ketuk "Hapus" pada apresiasi yang Anda tulis. Admin dan Super Admin juga bisa menghapus apresiasi yang tidak pantas.'],
  ['Akun & privasi', 'warga', 'Bagaimana menghapus akun saya?', 'Buka Menu → Profil Saya, gulir ke bawah, ketuk "Hapus akun saya…", masukkan PIN, lalu ketik HAPUS. Akun dan data pribadi langsung dihapus. Aspirasi yang pernah dikirim tetap tersimpan sebagai catatan pengelolaan dengan inisial nama saja.'],
  ['Akun & privasi', 'warga', 'Di mana kebijakan privasi aplikasi ini?', 'Ketuk tautan "Privasi" di bagian bawah setiap halaman.']
];
Array.prototype.push.apply(FAQ_DEFAULTS, FAQ_V19_ADDITIONS);
// v20: agenda berulang dan pengingat H-1 (Script Property FAQ_V20=1).
const FAQ_V20_ADDITIONS = [
  ['Kalender Kerja', 'warga', 'Apakah saya diingatkan sebelum agenda?', 'Ya. Sekitar pukul 17.00 WIB, aplikasi mengirim notifikasi berisi agenda WAP untuk besok. Pastikan notifikasi aplikasi diizinkan di HP Anda.'],
  ['Kalender Kerja', 'warga', 'Apa arti tanda 🔁 di agenda?', 'Agenda itu berulang, misalnya setiap minggu atau setiap bulan, sampai tanggal yang tertulis di sampingnya.'],
  ['Kalender Kerja', 'admin', 'Bagaimana membuat agenda berulang?', 'Di Kelola Agenda, buat agenda seperti biasa lalu pilih "Ulangi" setiap minggu atau setiap bulan dan isi tanggal akhirnya (paling lama 1 tahun). Agenda bulanan pada tanggal 29–31 dilewati di bulan yang tidak punya tanggal itu. Mengubah atau mengarsipkan agenda berulang berlaku untuk seluruh seri.']
];
Array.prototype.push.apply(FAQ_DEFAULTS, FAQ_V20_ADDITIONS);
// v21: memasang aplikasi dan membuka langsung ke formulir aspirasi (Script Property FAQ_V21=1).
const FAQ_V21_ADDITIONS = [
  ['Memasang aplikasi', 'warga', 'Mengapa muncul peringatan "file mungkin berbahaya" saat memasang?', 'Aplikasi dipasang langsung dari luar toko aplikasi dan pengembangnya belum terdaftar di Google, sehingga Chrome dan Play Protect memberi peringatan. Ini bukan tanda aplikasinya bermasalah. Ketuk "Tetap unduh", lalu "Detail lainnya" → "Tetap instal". Jangan mematikan Play Protect. Panduan lengkap ada di halaman Cara pasang: https://ryuuzaki-min.github.io/Teras-Tower-2-WAP/cara-pasang.html'],
  ['Memasang aplikasi', 'warga', 'Bisakah dipasang tanpa APK?', 'Bisa. Buka versi web di Chrome lalu ketuk menu ⋮ → "Instal aplikasi" atau "Tambahkan ke layar utama". Di iPhone (Safari) ketuk "Bagikan" → "Tambah ke Layar Utama". Cara ini tidak memunculkan peringatan apa pun.'],
  ['Memasang aplikasi', 'warga', 'Bagaimana agar aplikasi langsung membuka formulir aspirasi?', 'Buka Menu → Profil Saya, lalu aktifkan "Langsung buka formulir aspirasi". Pengaturan ini berlaku di HP yang Anda pakai. Pada versi yang dipasang dari peramban, tekan lama ikon aplikasi lalu pilih "Sampaikan Aspirasi".']
];
Array.prototype.push.apply(FAQ_DEFAULTS, FAQ_V21_ADDITIONS);
// v22: cakupan aplikasi (Script Property FAQ_V22=1).
const FAQ_V22_ADDITIONS = [
  ['Mengenal aplikasi', 'warga', 'Apakah aplikasi ini terhubung ke Tenant Relation WAP?', 'Tidak secara langsung. Aplikasi ini tidak terhubung langsung ke Tenant Relation WAP, hanya ke Paguyuban warga WAP. Segala aspirasi akan dibantu push ke para Pengelola agar lebih cepat ditindaklanjuti dan diawasi bersama.'],
  ['Mengenal aplikasi', 'warga', 'Siapa yang boleh memakai aplikasi ini?', 'Untuk penghuni, pengunjung, pengelola, dan siapa pun yang pernah berada di Tower 1, 2, atau 3 Wisma Atlet Pademangan. Masukan dari mereka semua diterima; saat mendaftar, pilih status yang sesuai.']
];
Array.prototype.push.apply(FAQ_DEFAULTS, FAQ_V22_ADDITIONS);
// v25: Teras WAP (Tower 1–3, hak Admin per bidang).
const FAQ_V25_ADDITIONS = [
  ['Mengenal aplikasi', 'warga', 'Saya sudah punya akun Teras Tower 2. Perlu mendaftar lagi?', 'Tidak. Username dan PIN lama tetap dipakai, dan akun Anda otomatis tercatat di Tower 2. Kalau Anda tinggal di tower lain, ubah di Profil Saya.'],
  ['Untuk Admin', 'admin', 'Kenapa saya tidak melihat semua menu pengelolaan?', 'Setiap Admin hanya melihat bidang, kategori aspirasi, dan tower yang diberikan Super Admin. Kalau ada yang kurang, minta Super Admin mengubahnya di Kelola Admin.'],
  ['Untuk Super Admin', 'super', 'Bagaimana membatasi hak seorang Admin?', 'Buka Kelola Admin, pilih Atur hak, lalu centang bidangnya. Untuk bidang Aspirasi, kategorinya bisa dipilih. Tower juga bisa dibatasi. Perubahan berlaku saat itu juga, tanpa Admin masuk ulang.'],
  ['Untuk Super Admin', 'super', 'Apa beda Super Admin Pengurus dan Super Admin Teknis?', 'Super Admin Pengurus memegang pekerjaan harian dan mengangkat Admin. Super Admin Teknis menangani log galat, penyimpanan, dan tampilan, serta memulihkan akun Super Admin Pengurus bila PIN-nya hilang. Ia tidak bisa membuka data warga dan aspirasi lewat aplikasi.']
];
// Nama dan cakupan lama yang diganti di FAQ yang sudah tersimpan di sheet.
const FAQ_V25_REPLACEMENTS = [
  ["Teras Tower 2", "Teras WAP"],
  ["warga Tower 2 Wisma Atlet Pademangan", "warga Tower 1, 2, dan 3 Wisma Atlet Pademangan"],
  ["hanya ke Paguyuban yang diwakili Koordinator Tower 2 WAP", "hanya ke Paguyuban warga WAP"],
  ["berada di Tower 2 Wisma Atlet", "berada di Tower 1, 2, atau 3 Wisma Atlet"],
  ["dikelola pengurus Tower 2", "dikelola pengurus Paguyuban"],
  ["lingkungan Tower 2", "lingkungan WAP"],
  ["sekitar Tower 2", "sekitar WAP"],
  ["terdekat dari Tower 2", "terdekat dari WAP"],
  ["titik Tower 2", "titik acuan WAP"],
  ["berdiri di Tower 2", "berdiri di area WAP"],
  ["agenda Tower 2", "agenda WAP"]
];
const FAQ_MIGRATIONS = [['FAQ_V19', 'V19', FAQ_V19_ADDITIONS], ['FAQ_V20', 'V20', FAQ_V20_ADDITIONS], ['FAQ_V21', 'V21', FAQ_V21_ADDITIONS], ['FAQ_V22', 'V22', FAQ_V22_ADDITIONS], ['FAQ_V25', 'V25', FAQ_V25_ADDITIONS]];
function replaceOldScope_(text) {
  return FAQ_V25_REPLACEMENTS.reduce(function (out, pair) { return out.split(pair[0]).join(pair[1]); }, String(text || ''));
}
function faqMigrationPending_(props) {
  return FAQ_REVISIONS.some(function (r) { return props.getProperty(r.flag) !== '1'; }) || FAQ_MIGRATIONS.some(function (m) { return props.getProperty(m[0]) !== '1'; });
}
// Jawaban bawaan yang berubah. Di sheet yang sudah terisi, jawaban diganti hanya bila masih persis
// sama dengan teks lama; jawaban yang sudah diubah pengurus tidak disentuh.
const FAQ_REVISIONS = [
  { flag: 'FAQ_V23', now: FAQ_V22_ADDITIONS[0][3],
    old: 'Tidak secara langsung. Aplikasi ini tidak terhubung langsung ke Tenant Relation WAP, hanya ke Paguyuban yang diwakili Koordinator Tower 2 WAP. Untuk urusan yang harus ditangani Tenant Relation, laporkan juga langsung ke sana.' },
  { flag: 'FAQ_V24', now: 'Bisa. Buka Profil Saya, lalu ketuk “Ganti PIN”. Jika lupa PIN lama, ajukan reset lewat “Lupa PIN?” di layar masuk.',
    old: 'Belum. Untuk mengganti PIN, ajukan reset lewat “Lupa PIN?” atau hubungi Admin.' }
];

function faqRolesFor_(role) {
  if (role === 'super_admin' || role === 'teknis') return ['warga', 'admin', 'super'];
  if (role === 'admin') return ['warga', 'admin'];
  return ['warga'];
}
function faqDefaultItems_() {
  return FAQ_DEFAULTS.map(function (row, index) {
    return { id: 'bawaan-' + (index + 1), bagian: row[0], peran: row[1], pertanyaan: row[2], jawaban: row[3], urutan: index + 1 };
  });
}
function readFaqItems_() {
  if (PropertiesService.getScriptProperties().getProperty('FAQ_SEEDED') !== '1') return faqDefaultItems_();
  const sheet = getSheet_(SHEET_FAQ);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return getSheetData_(SHEET_FAQ).map(function (row) {
    return { id: String(row.ID || ''), bagian: String(row.Bagian || 'Lainnya'), peran: FAQ_ROLES.indexOf(String(row.Peran)) >= 0 ? String(row.Peran) : 'warga',
      pertanyaan: String(row.Pertanyaan || ''), jawaban: String(row.Jawaban || ''), urutan: Number(row.Urutan) || 0 };
  }).filter(function (item) { return item.id && item.pertanyaan; }).sort(function (a, b) { return a.urutan - b.urutan; });
}
// Menyalin isi bawaan ke sheet bila belum pernah. Harus dipanggil di dalam withScriptLock_.
function ensureFaqSheet_() {
  const props = PropertiesService.getScriptProperties();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_FAQ);
  if (!sheet) { sheet = ss.insertSheet(SHEET_FAQ); sheet.appendRow(FAQ_HEADERS); }
  if (props.getProperty('FAQ_SEEDED') !== '1') {
    const now = new Date();
    const rows = faqDefaultItems_().map(function (item, index) {
      return ['FAQ-' + ('00' + (index + 1)).slice(-3), item.bagian, item.peran, item.pertanyaan, item.jawaban, (index + 1) * 10, now, 'bawaan'];
    });
    if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, FAQ_HEADERS.length).clearContent();
    if (rows.length) sheet.getRange(2, 1, rows.length, FAQ_HEADERS.length).setValues(rows);
    props.setProperty('FAQ_SEEDED', '1');
    FAQ_MIGRATIONS.forEach(function (m) { props.setProperty(m[0], '1'); });
    FAQ_REVISIONS.forEach(function (r) { props.setProperty(r.flag, '1'); });
  } else if (faqMigrationPending_(props)) {
    const existing = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, FAQ_HEADERS.length).getValues() : [];
    const questions = existing.map(function (r) { return String(r[3] || '').trim().toLowerCase(); });
    if (props.getProperty('FAQ_V25') !== '1') {
      // Dijalankan sebelum pertanyaan baru ditambahkan; jawaban buatan pengurus ikut diganti hanya pada nama/cakupan lama.
      existing.forEach(function (row, index) {
        const next = [row[3], row[4]].map(function (text) {
          return replaceOldScope_(text);
        });
        if (next[0] === String(row[3] || '') && next[1] === String(row[4] || '')) return;
        sheet.getRange(index + 2, 4, 1, 2).setValues([[sheetText_(next[0]), sheetText_(next[1])]]);
        questions[index] = next[0].trim().toLowerCase();
      });
    }
    let order = existing.reduce(function (m, r) { return Math.max(m, Number(r[5]) || 0); }, 0);
    const now = new Date();
    FAQ_MIGRATIONS.forEach(function (m) {
      if (props.getProperty(m[0]) === '1') return;
      m[2].forEach(function (item, index) {
        if (questions.indexOf(item[2].toLowerCase()) >= 0) return;
        order += 10;
        questions.push(item[2].toLowerCase());
        sheet.appendRow(['FAQ-' + m[1] + '-' + ('0' + (index + 1)).slice(-2), sheetText_(item[0]), item[1], sheetText_(item[2]), sheetText_(item[3]), order, now, 'bawaan']);
      });
      props.setProperty(m[0], '1');
    });
    const revisions = FAQ_REVISIONS.filter(function (r) { return props.getProperty(r.flag) !== '1'; });
    if (revisions.length && sheet.getLastRow() > 1) {
      sheet.getRange(2, 5, sheet.getLastRow() - 1, 1).getValues().forEach(function (row, index) {
        const hit = revisions.find(function (r) { return r.old === String(row[0]) || replaceOldScope_(r.old) === String(row[0]); });
        if (hit) sheet.getRange(index + 2, 5).setValue(hit.now);
      });
    }
    revisions.forEach(function (r) { props.setProperty(r.flag, '1'); });
  }
  return sheet;
}
function faqRowIndex_(sheet, id) {
  const ids = sheet.getRange(1, 1, Math.max(sheet.getLastRow(), 1), 1).getValues();
  for (let i = 1; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 1;
  return -1;
}
function mapFaqId_(id) {
  // ID bawaan "bawaan-N" berubah menjadi "FAQ-00N" setelah disalin ke sheet.
  const m = String(id || '').match(/^bawaan-(\d+)$/);
  return m ? 'FAQ-' + ('00' + m[1]).slice(-3) : String(id || '');
}

function getFaq(sessionToken) {
  const session = requireSession_(sessionToken, SEMUA_PERAN);
  const allowed = faqRolesFor_(session.role);
  const items = readFaqItems_().filter(function (item) { return allowed.indexOf(item.peran) >= 0; });
  return { success: true, items: items, canEdit: can_(session, 'informasi'), editableRoles: session.role === 'super_admin' ? FAQ_ROLES : ['warga', 'admin'] };
}

function saveFaqItem(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin'], 'informasi');
  try {
    const editable = session.role === 'super_admin' ? FAQ_ROLES : ['warga', 'admin'];
    const peran = String(payload.peran || 'warga');
    if (editable.indexOf(peran) < 0) throw new Error('Anda tidak dapat mengatur FAQ untuk peran ini.');
    const bagian = validateString_(payload.bagian, 'Bagian', 2, 60);
    const pertanyaan = validateString_(payload.pertanyaan, 'Pertanyaan', 5, 200);
    const jawaban = validateString_(payload.jawaban, 'Jawaban', 5, 1500);
    return withScriptLock_(function () {
      const sheet = ensureFaqSheet_();
      const now = new Date();
      const id = mapFaqId_(payload.id);
      if (id) {
        const row = faqRowIndex_(sheet, id);
        if (row < 0) throw new Error('Pertanyaan tidak ditemukan. Muat ulang halaman.');
        const oldRole = String(sheet.getRange(row, 3).getValue());
        if (editable.indexOf(oldRole) < 0) throw new Error('Anda tidak dapat mengubah pertanyaan ini.');
        sheet.getRange(row, 2, 1, 4).setValues([[sheetText_(bagian), peran, sheetText_(pertanyaan), sheetText_(jawaban)]]);
        sheet.getRange(row, 7, 1, 2).setValues([[now, session.username]]);
        writeAuditLog_('UPDATE_FAQ', session.username, id, pertanyaan.substring(0, 80));
        return { success: true, id: id, message: 'Pertanyaan disimpan.' };
      }
      const items = readFaqItems_();
      const sameSection = items.filter(function (item) { return item.bagian === bagian; });
      const maxOrder = (sameSection.length ? sameSection : items).reduce(function (m, item) { return Math.max(m, item.urutan); }, 0);
      const newId = 'FAQ-' + Utilities.getUuid().substring(0, 8);
      sheet.appendRow([newId, sheetText_(bagian), peran, sheetText_(pertanyaan), sheetText_(jawaban), maxOrder + 1, now, session.username]);
      writeAuditLog_('ADD_FAQ', session.username, newId, pertanyaan.substring(0, 80));
      return { success: true, id: newId, message: 'Pertanyaan ditambahkan.' };
    });
  } catch (err) { return { success: false, message: err.message }; }
}

function deleteFaqItem(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin'], 'informasi');
  try {
    const editable = session.role === 'super_admin' ? FAQ_ROLES : ['warga', 'admin'];
    return withScriptLock_(function () {
      const sheet = ensureFaqSheet_();
      const id = mapFaqId_(payload.id);
      const row = faqRowIndex_(sheet, id);
      if (row < 0) throw new Error('Pertanyaan tidak ditemukan. Muat ulang halaman.');
      const values = sheet.getRange(row, 1, 1, 4).getValues()[0];
      if (editable.indexOf(String(values[2])) < 0) throw new Error('Anda tidak dapat menghapus pertanyaan ini.');
      sheet.deleteRow(row);
      writeAuditLog_('DELETE_FAQ', session.username, id, String(values[3]).substring(0, 80));
      return { success: true, message: 'Pertanyaan dihapus.' };
    });
  } catch (err) { return { success: false, message: err.message }; }
}

// Menggeser pertanyaan satu langkah ke atas/bawah di dalam bagiannya.
function moveFaqItem(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin'], 'informasi');
  try {
    const direction = Number(payload.direction) < 0 ? -1 : 1;
    return withScriptLock_(function () {
      const sheet = ensureFaqSheet_();
      const id = mapFaqId_(payload.id);
      const items = readFaqItems_();
      const current = items.filter(function (item) { return item.id === id; })[0];
      if (!current) throw new Error('Pertanyaan tidak ditemukan. Muat ulang halaman.');
      const visible = faqRolesFor_(session.role);
      const section = items.filter(function (item) { return item.bagian === current.bagian && visible.indexOf(item.peran) >= 0; });
      const pos = section.indexOf(current);
      const other = section[pos + direction];
      if (!other) return { success: true, message: 'Sudah di ujung.' };
      const rowA = faqRowIndex_(sheet, current.id), rowB = faqRowIndex_(sheet, other.id);
      const orderA = current.urutan === other.urutan ? other.urutan + direction : other.urutan;
      sheet.getRange(rowA, 6).setValue(orderA);
      sheet.getRange(rowB, 6).setValue(current.urutan);
      writeAuditLog_('MOVE_FAQ', session.username, id, direction < 0 ? 'naik' : 'turun');
      return { success: true };
    });
  } catch (err) { return { success: false, message: err.message }; }
}

// ===================================================================
// v16 — JELAJAH SEKITAR BARU
// -------------------------------------------------------------------
// • Titik lokasi (Lat/Lng/PlaceId), jam buka, harga skala 1–5 di sheet JelajahRekomendasi.
// • Cari lokasi di dalam aplikasi lewat layanan Maps bawaan Apps Script (data Google,
//   tanpa kunci API). Kuota akun Gmail: ±1.000 pencarian/hari — dibatasi 900/hari dan
//   40/jam per akun agar aman. Hasil pencarian disimpan di cache 6 jam.
// • Favorit (JelajahFavorit) dan laporan info salah (JelajahLaporan).
// • Titik acuan jarak diatur Admin (SystemConfig TowerLat/TowerLng); jarak hanya tampil bila sudah diatur.
// ===================================================================
const SHEET_JELAJAH_FAVORIT = 'JelajahFavorit';
const SHEET_JELAJAH_LAPORAN = 'JelajahLaporan';
const JELAJAH_REC_HEADERS = ['ID', 'Timestamp', 'Username', 'NamaPengirim', 'Kategori', 'Jenis', 'NamaLokasi', 'TautanMaps', 'Alamat', 'Keterangan', 'Tagging', 'StatusVerifikasi', 'VerifikasiOleh', 'TanggalVerifikasi', 'StatusRekomendasi', 'Lat', 'Lng', 'PlaceId', 'JamBuka', 'Harga', 'UpdatedAt'];
const JELAJAH_REPORT_REASONS = ['Tutup permanen', 'Lokasi salah', 'Info tidak sesuai', 'Lainnya'];
const JELAJAH_PRICE_LABELS = ['', '< Rp15 rb', 'Rp15–30 rb', 'Rp30–50 rb', 'Rp50–100 rb', '> Rp100 rb'];
// Batas wilayah "sekitar": Jabodetabek. Dipakai untuk bias pencarian dan validasi titik.
const JELAJAH_BOUNDS = { south: -6.8, west: 106.3, north: -5.8, east: 107.3 };
const JELAJAH_GEOCODE_DAILY_LIMIT = 900;
const JELAJAH_GEOCODE_USER_HOURLY = 40;

function getJelajahFavoriteSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_JELAJAH_FAVORIT);
  if (!sheet) sheet = ss.insertSheet(SHEET_JELAJAH_FAVORIT);
  ensureJelajahHeaders_(sheet, ['Username', 'RecommendationID', 'CreatedAt']);
  return sheet;
}
function getJelajahReportSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_JELAJAH_LAPORAN);
  if (!sheet) sheet = ss.insertSheet(SHEET_JELAJAH_LAPORAN);
  ensureJelajahHeaders_(sheet, ['ID', 'RecommendationID', 'Username', 'NamaPelapor', 'Alasan', 'Catatan', 'CreatedAt', 'Status', 'DiprosesOleh', 'DiprosesPada']);
  return sheet;
}
// Menulis satu baris berdasarkan nama kolom (urutan kolom di sheet boleh berbeda).
function appendRowByHeaders_(sheet, record) {
  const headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(String);
  sheet.appendRow(headers.map(function (h) { return Object.prototype.hasOwnProperty.call(record, h) ? record[h] : ''; }));
}
function findRowByColumn_(sheet, header, value) {
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(String);
  const col = headers.indexOf(header);
  if (col < 0) return { row: -1, headers: headers };
  for (let i = 1; i < values.length; i++) if (String(values[i][col]) === String(value)) return { row: i + 1, headers: headers, values: values[i] };
  return { row: -1, headers: headers };
}
function setRowValuesByHeaders_(sheet, rowNumber, headers, record) {
  Object.keys(record).forEach(function (key) {
    const col = headers.indexOf(key);
    if (col >= 0) sheet.getRange(rowNumber, col + 1).setValue(record[key]);
  });
}

function parseJelajahCoordinate_(lat, lng) {
  const la = Number(lat), ln = Number(lng);
  if (!isFinite(la) || !isFinite(ln) || lat === '' || lng === '' || lat == null || lng == null) return null;
  if (la < JELAJAH_BOUNDS.south || la > JELAJAH_BOUNDS.north || ln < JELAJAH_BOUNDS.west || ln > JELAJAH_BOUNDS.east) return null;
  return { lat: Math.round(la * 1e6) / 1e6, lng: Math.round(ln * 1e6) / 1e6 };
}
function getJelajahTowerLocation_() {
  const cfg = getSystemConfig_();
  return parseJelajahCoordinate_(cfg.TowerLat, cfg.TowerLng);
}
function buildJelajahMapsUrl_(name, coord, placeId) {
  if (placeId) return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(name || (coord ? coord.lat + ',' + coord.lng : '')) + '&query_place_id=' + encodeURIComponent(placeId);
  return 'https://www.google.com/maps/search/?api=1&query=' + coord.lat + ',' + coord.lng;
}
// Mengambil koordinat dari berbagai bentuk tautan Google Maps.
function extractCoordsFromMapsUrl_(url) {
  const text = decodeURIComponent(String(url || '')).replace(/\+/g, ' ');
  const patterns = [/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /@(-?\d+\.\d+),(-?\d+\.\d+)/, /[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /\/place\/(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /\/search\/(-?\d+\.\d+),\s*(-?\d+\.\d+)/];
  for (let i = 0; i < patterns.length; i++) {
    const m = text.match(patterns[i]);
    if (m) { const c = parseJelajahCoordinate_(m[1], m[2]); if (c) return c; }
  }
  return null;
}
// Tautan pendek (maps.app.goo.gl / goo.gl) diikuti sampai 3 kali untuk mendapat tautan lengkap.
function resolveMapsShortUrl_(url) {
  let current = String(url || '');
  for (let i = 0; i < 3; i++) {
    if (!/^https:\/\/(maps\.app\.goo\.gl|goo\.gl)\//i.test(current)) return current;
    const response = UrlFetchApp.fetch(current, { followRedirects: false, muteHttpExceptions: true });
    const headers = response.getAllHeaders ? response.getAllHeaders() : (response.getHeaders ? response.getHeaders() : {});
    const location = headers.Location || headers.location;
    if (!location) return current;
    current = Array.isArray(location) ? location[0] : String(location);
  }
  return current;
}

// ---------- kuota pencarian ----------
function takeGeocodeBudget_(username) {
  const cache = CacheService.getScriptCache();
  const userKey = 'geo-user-' + String(username).toLowerCase();
  const used = Number(cache.get(userKey) || 0);
  if (used >= JELAJAH_GEOCODE_USER_HOURLY) throw new Error('Pencarian lokasi sudah terlalu sering. Coba lagi sekitar satu jam lagi, atau geser titik di peta.');
  const props = PropertiesService.getScriptProperties();
  const dayKey = 'GEOCODE_' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd');
  const daily = Number(props.getProperty(dayKey) || 0);
  if (daily >= JELAJAH_GEOCODE_DAILY_LIMIT) throw new Error('Kuota pencarian lokasi hari ini sudah habis. Geser titik di peta atau pakai lokasi Anda saat ini.');
  cache.put(userKey, String(used + 1), 3600);
  props.setProperty(dayKey, String(daily + 1));
}
function geocodeResultToPlace_(result, tower) {
  const loc = result && result.geometry && result.geometry.location;
  const coord = loc ? parseJelajahCoordinate_(loc.lat, loc.lng) : null;
  if (!coord) return null;
  const components = result.address_components || [];
  const types = result.types || [];
  const isPlace = types.indexOf('establishment') >= 0 || types.indexOf('point_of_interest') >= 0;
  const first = components[0] && components[0].long_name ? String(components[0].long_name) : '';
  const address = String(result.formatted_address || '');
  let name = isPlace && first ? first : address.split(',')[0];
  let shortAddress = address;
  if (name && shortAddress.indexOf(name + ', ') === 0) shortAddress = shortAddress.substring(name.length + 2);
  return { nama: name, alamat: shortAddress.replace(/, Indonesia$/, ''), lat: coord.lat, lng: coord.lng, placeId: String(result.place_id || ''), tempat: isPlace,
    jarak: tower ? Math.round(haversineMeters_(tower, coord)) : null };
}
function haversineMeters_(a, b) {
  const R = 6371000, toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad, dLng = (b.lng - a.lng) * toRad;
  const h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(h));
}
function searchJelajahPlaces(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const query = String(payload && payload.query || '').trim().replace(/\s+/g, ' ');
  if (query.length < 3 || query.length > 120) return { success: false, message: 'Ketik minimal 3 huruf nama tempat atau alamat.' };
  const tower = getJelajahTowerLocation_();
  const cache = CacheService.getScriptCache();
  const cacheKey = 'geo-q-' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, query.toLowerCase())).substring(0, 22);
  const cached = cache.get(cacheKey);
  let results;
  if (cached) { try { results = JSON.parse(cached); } catch (ignore) {} }
  if (!results) {
    try { takeGeocodeBudget_(session.username); } catch (err) { return { success: false, message: err.message }; }
    try {
      const geocoder = Maps.newGeocoder().setRegion('id').setLanguage('id').setBounds(JELAJAH_BOUNDS.south, JELAJAH_BOUNDS.west, JELAJAH_BOUNDS.north, JELAJAH_BOUNDS.east);
      const response = geocoder.geocode(query + (/jakarta|bekasi|tangerang|depok|bogor/i.test(query) ? '' : ', Jakarta'));
      results = (response && response.results || []).map(function (r) { return geocodeResultToPlace_(r, null); }).filter(Boolean).slice(0, 6);
      try { cache.put(cacheKey, JSON.stringify(results), 21600); } catch (ignore) {}
    } catch (err) {
      writeApplicationError_('searchJelajahPlaces', err, session.username);
      return { success: false, message: 'Pencarian lokasi sedang tidak tersedia. Geser titik di peta atau pakai lokasi Anda.' };
    }
  }
  results = results.map(function (r) { const copy = JSON.parse(JSON.stringify(r)); copy.jarak = tower ? Math.round(haversineMeters_(tower, r)) : null; return copy; });
  if (tower) results.sort(function (a, b) { return a.jarak - b.jarak; });
  return { success: true, results: results };
}
function reverseJelajahLocation(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const coord = parseJelajahCoordinate_(payload && payload.lat, payload && payload.lng);
  if (!coord) return { success: false, message: 'Titik berada di luar wilayah Jabodetabek.' };
  try { takeGeocodeBudget_(session.username); } catch (err) { return { success: false, message: err.message }; }
  try {
    const response = Maps.newGeocoder().setLanguage('id').reverseGeocode(coord.lat, coord.lng);
    const place = response && response.results && response.results[0] ? geocodeResultToPlace_(response.results[0], getJelajahTowerLocation_()) : null;
    return { success: true, alamat: place ? (place.tempat ? place.alamat : [place.nama, place.alamat].filter(Boolean).join(', ')) : '' };
  } catch (err) {
    writeApplicationError_('reverseJelajahLocation', err, session.username);
    return { success: true, alamat: '' };
  }
}

// ---------- validasi isian rekomendasi (kirim & ubah) ----------
function readJelajahRecommendationInput_(payload) {
  const out = {
    kategori: String(payload.kategori || '').trim(), jenis: String(payload.jenis || '').trim(),
    namaLokasi: String(payload.namaLokasi || '').trim(), alamat: String(payload.alamat || '').trim(),
    keterangan: String(payload.keterangan || '').trim(), jamBuka: String(payload.jamBuka || '').trim(),
    harga: payload.harga === '' || payload.harga == null ? '' : Number(payload.harga),
    coord: parseJelajahCoordinate_(payload.lat, payload.lng), placeId: String(payload.placeId || '').trim().substring(0, 300),
    tautanMaps: String(payload.tautanMaps || '').trim()
  };
  const tags = Array.isArray(payload.tags) ? payload.tags : String(payload.tags || '').split(',');
  out.tags = tags.map(function (tag) { return String(tag || '').trim().replace(/^#/, ''); }).filter(function (t, i, all) { return t && all.indexOf(t) === i; });
  if (!out.kategori || out.kategori.length > 60) throw new Error('Kategori wajib dipilih.');
  if (!out.jenis || out.jenis.length > 80) throw new Error('Jenis rekomendasi wajib dipilih.');
  if (!out.namaLokasi || out.namaLokasi.length > 140) throw new Error('Nama tempat wajib diisi (maksimal 140 karakter).');
  if (out.alamat.length > 240 || out.keterangan.length > 1200 || out.jamBuka.length > 80) throw new Error('Alamat, keterangan, atau jam buka terlalu panjang.');
  if (out.tags.length > 8 || out.tags.some(function (tag) { return tag.length > 32; })) throw new Error('Maksimal 8 tag, masing-masing maksimal 32 karakter.');
  if (out.harga !== '' && (out.harga < 1 || out.harga > 5 || Math.floor(out.harga) !== out.harga)) throw new Error('Kisaran harga harus 1 sampai 5.');
  if ((payload.lat !== undefined && payload.lat !== '' && payload.lat !== null) && !out.coord) throw new Error('Titik lokasi berada di luar wilayah Jabodetabek.');
  if (!out.coord) {
    if (!isAllowedGoogleMapsUrl_(out.tautanMaps)) throw new Error('Pilih lokasi di peta terlebih dahulu.');
    out.coord = extractCoordsFromMapsUrl_(out.tautanMaps);
  }
  if (out.coord && !out.tautanMaps) out.tautanMaps = buildJelajahMapsUrl_(out.namaLokasi, out.coord, out.placeId);
  if (out.coord && out.placeId && !isAllowedGoogleMapsUrl_(out.tautanMaps)) out.tautanMaps = buildJelajahMapsUrl_(out.namaLokasi, out.coord, out.placeId);
  return out;
}
function jelajahRecordFromInput_(input) {
  return {
    Kategori: sheetText_(input.kategori), Jenis: sheetText_(input.jenis), NamaLokasi: sheetText_(input.namaLokasi), TautanMaps: sheetText_(input.tautanMaps),
    Alamat: sheetText_(input.alamat), Keterangan: sheetText_(input.keterangan), Tagging: sheetText_(input.tags.join(', ')),
    Lat: input.coord ? input.coord.lat : '', Lng: input.coord ? input.coord.lng : '', PlaceId: sheetText_(input.placeId),
    JamBuka: sheetText_(input.jamBuka), Harga: input.harga === '' ? '' : input.harga, UpdatedAt: new Date()
  };
}
function jelajahSenderName_(username) {
  const warga = getSheetData_(SHEET_WARGA).find(function (row) { return String(row.Username || '').toLowerCase() === String(username || '').toLowerCase(); });
  return String(warga && warga.Nama || username);
}

function updateJelajahRecommendation(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  payload = payload || {};
  const id = String(payload.id || '').trim();
  let input;
  try { input = readJelajahRecommendationInput_(payload); } catch (err) { return { success: false, message: err.message }; }
  try {
    return withScriptLock_(function () {
      const sheet = getJelajahRecommendationSheet_();
      const found = findRowByColumn_(sheet, 'ID', id);
      if (found.row < 0) return { success: false, message: 'Rekomendasi tidak ditemukan. Muat ulang halaman.' };
      const owner = String(found.values[found.headers.indexOf('Username')] || '');
      const isOwner = owner.toLowerCase() === String(session.username).toLowerCase();
      if (!isOwner && !can_(session, 'konten')) return { success: false, message: 'Hanya pengirim yang dapat mengubah rekomendasi ini.' };
      if (String(found.values[found.headers.indexOf('StatusRekomendasi')] || 'Aktif') === 'Dihapus') return { success: false, message: 'Rekomendasi ini sedang diarsipkan.' };
      const catalog = getJelajahCatalog_();
      const oldCategory = String(found.values[found.headers.indexOf('Kategori')] || ''), oldType = String(found.values[found.headers.indexOf('Jenis')] || '');
      const unchangedCatalog = oldCategory === input.kategori && oldType === input.jenis;
      if (!unchangedCatalog && (catalog.categories.indexOf(input.kategori) < 0 || (catalog.typesByCategory[input.kategori] || []).indexOf(input.jenis) < 0)) return { success: false, message: 'Kategori atau jenis sudah tidak tersedia.' };
      const dup = findJelajahDuplicate_(input, id);
      if (dup) return jelajahDuplicateResponse_(dup);
      setRowValuesByHeaders_(sheet, found.row, found.headers, jelajahRecordFromInput_(input));
      writeAuditLog_('UPDATE_JELAJAH_RECOMMENDATION', session.username, id, isOwner ? 'oleh pengirim' : 'oleh admin');
      return { success: true, message: 'Rekomendasi diperbarui.' };
    });
  } catch (err) {
    writeApplicationError_('updateJelajahRecommendation', err, session.username);
    return { success: false, message: 'Perubahan belum tersimpan. Coba lagi.' };
  }
}

function toggleJelajahFavorite(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const id = String(payload && payload.recommendationId || '').trim();
  if (!id) return { success: false, message: 'Rekomendasi tidak valid.' };
  return withScriptLock_(function () {
    const sheet = getJelajahFavoriteSheet_();
    const values = sheet.getDataRange().getValues();
    const me = String(session.username).toLowerCase();
    for (let i = values.length - 1; i >= 1; i--) {
      if (String(values[i][0]).toLowerCase() === me && String(values[i][1]) === id) { sheet.deleteRow(i + 1); return { success: true, favorited: false, message: 'Dihapus dari Simpanan.' }; }
    }
    sheet.appendRow([sheetText_(session.username), id, new Date()]);
    return { success: true, favorited: true, message: 'Disimpan ke Simpanan saya.' };
  });
}

function submitJelajahReport(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  payload = payload || {};
  const id = String(payload.recommendationId || '').trim();
  const reason = String(payload.alasan || '');
  const note = String(payload.catatan || '').trim();
  if (JELAJAH_REPORT_REASONS.indexOf(reason) < 0) return { success: false, message: 'Pilih alasan laporan.' };
  if (note.length > 500) return { success: false, message: 'Catatan maksimal 500 karakter.' };
  try {
    return withScriptLock_(function () {
      const rec = getJelajahRecommendationRows_().find(function (row) { return String(row.ID || '') === id; });
      if (!rec || String(rec.StatusRekomendasi || 'Aktif') === 'Dihapus') return { success: false, message: 'Rekomendasi tidak ditemukan.' };
      const sheet = getJelajahReportSheet_();
      const open = getSheetData_(SHEET_JELAJAH_LAPORAN).some(function (row) { return String(row.RecommendationID) === id && String(row.Username).toLowerCase() === String(session.username).toLowerCase() && String(row.Status || 'Baru') === 'Baru'; });
      if (open) return { success: false, message: 'Laporan Anda untuk tempat ini masih menunggu ditinjau Admin.' };
      const reportId = 'LAP-' + Utilities.getUuid().substring(0, 8);
      appendRowByHeaders_(sheet, { ID: reportId, RecommendationID: id, Username: sheetText_(session.username), NamaPelapor: sheetText_(jelajahSenderName_(session.username)), Alasan: reason, Catatan: sheetText_(note), CreatedAt: new Date(), Status: 'Baru' });
      writeAuditLog_('REPORT_JELAJAH', session.username, id, reason);
      queuePush_({ admins: true, bidang: 'konten' }, { title: 'Laporan info Jelajah', body: reason + ': ' + String(rec.NamaLokasi || ''), page: 'kelolaJelajah' });
      return { success: true, message: 'Terima kasih. Laporan dikirim ke Admin.' };
    });
  } catch (err) {
    writeApplicationError_('submitJelajahReport', err, session.username);
    return { success: false, message: 'Laporan belum terkirim. Coba lagi.' };
  }
}
function resolveJelajahReport(payload) {
  const session = requireJelajahAdmin_(payload && payload.sessionToken);
  const id = String(payload && payload.id || '').trim();
  return withScriptLock_(function () {
    const sheet = getJelajahReportSheet_();
    const found = findRowByColumn_(sheet, 'ID', id);
    if (found.row < 0) return { success: false, message: 'Laporan tidak ditemukan.' };
    setRowValuesByHeaders_(sheet, found.row, found.headers, { Status: 'Selesai', DiprosesOleh: sheetText_(session.username), DiprosesPada: new Date() });
    writeAuditLog_('RESOLVE_JELAJAH_REPORT', session.username, id, '');
    return { success: true, message: 'Laporan ditandai selesai.' };
  });
}
function setJelajahTowerLocation(payload) {
  const session = requireJelajahAdmin_(payload && payload.sessionToken);
  const coord = parseJelajahCoordinate_(payload && payload.lat, payload && payload.lng);
  if (!coord) return { success: false, message: 'Titik berada di luar wilayah Jabodetabek.' };
  return withScriptLock_(function () {
    upsertSystemConfigValue_('TowerLat', coord.lat);
    upsertSystemConfigValue_('TowerLng', coord.lng);
    writeAuditLog_('SET_TOWER_LOCATION', session.username, 'SystemConfig', coord.lat + ',' + coord.lng);
    return { success: true, message: 'Titik acuan disimpan.', tower: coord };
  });
}

// Melengkapi titik lokasi rekomendasi lama dari tautan Maps-nya. Dipanggil pemicu harian
// (maks 25 per hari) dan dari Kelola Jelajah. Yang gagal ditandai agar tidak dicoba terus.
function fillJelajahCoordinates_(limit) {
  const sheet = getJelajahRecommendationSheet_();
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(String);
  const col = function (h) { return headers.indexOf(h); };
  let filled = 0, failed = 0, tried = 0, remaining = 0;
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (String(row[col('Lat')]) !== '' && String(row[col('Lng')]) !== '') continue;
    if (String(row[col('PlaceId')]) === 'tidak-ditemukan') continue;
    if (tried >= limit) { remaining++; continue; }
    tried++;
    let coord = null;
    try {
      const url = String(row[col('TautanMaps')] || '');
      coord = extractCoordsFromMapsUrl_(url) || extractCoordsFromMapsUrl_(resolveMapsShortUrl_(url));
    } catch (ignore) {}
    if (coord) { sheet.getRange(i + 1, col('Lat') + 1, 1, 2).setValues([[coord.lat, coord.lng]]); filled++; }
    else { sheet.getRange(i + 1, col('PlaceId') + 1).setValue('tidak-ditemukan'); failed++; }
  }
  return { filled: filled, failed: failed, remaining: remaining };
}
function fillJelajahCoordinates(sessionToken) {
  const session = requireJelajahAdmin_(sessionToken);
  return withScriptLock_(function () {
    const report = fillJelajahCoordinates_(60);
    writeAuditLog_('FILL_JELAJAH_COORDINATES', session.username, 'JelajahRekomendasi', JSON.stringify(report));
    return { success: true, report: report, message: report.filled + ' titik dilengkapi, ' + report.failed + ' tidak ditemukan' + (report.remaining ? ', ' + report.remaining + ' menunggu giliran' : '') + '.' };
  });
}

// ===================================================================
// v19 — PAPAN TINDAK LANJUT (transparansi aspirasi)
// -------------------------------------------------------------------
// Admin memilih aspirasi yang tampil ke warga (biasanya soal fasilitas bersama) dan
// menulis judul/lokasi/catatan versi publik. Warga hanya melihat versi publik itu:
// TIDAK PERNAH nama, unit, nomor WA, isi asli, atau foto pelapor. Pelapor bisa
// menyembunyikan aspirasinya sendiri dari papan. Warga lain bisa menekan
// "Saya juga mengalami" (sheet AspirasiDukungan) untuk membantu prioritas.
// ===================================================================
const PAPAN_COLUMNS = ['Publik', 'JudulPublik', 'LokasiPublik', 'CatatanPublik', 'PublikPada', 'PublikOleh', 'DibacaPada', 'SelesaiPada'];
const SHEET_ASPIRASI_DUKUNGAN = 'AspirasiDukungan';
const PAPAN_CACHE_KEY = 'papan-v2';

function invalidatePapanCache_() {
  try { CacheService.getScriptCache().remove(PAPAN_CACHE_KEY); } catch (ignore) {}
}

function papanStage_(row) {
  const status = aspirationStatusOf_(row);
  if (status === 'Diselesaikan') return { step: 4, label: 'Selesai' };
  if (status === 'Ditolak') return { step: 4, label: 'Tidak dapat ditindaklanjuti', rejected: true };
  if (status === 'Baru') return { step: 1, label: 'Menunggu dibaca pengurus' };
  if (String(row.CatatanPublik || '').trim()) return { step: 3, label: 'Sedang ditindaklanjuti' };
  return { step: 2, label: 'Dibaca pengurus' };
}

function getAspirasiDukunganSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_ASPIRASI_DUKUNGAN);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_ASPIRASI_DUKUNGAN);
    sheet.appendRow(['AspirasiID', 'Username', 'CreatedAt']);
    try { sheet.hideSheet(); } catch (ignore) {}
  }
  return sheet;
}

// Data papan bersama (tanpa info per pengguna), di-cache 60 detik.
function buildPapanBase_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(PAPAN_CACHE_KEY);
  if (cached) { try { return JSON.parse(cached); } catch (ignore) {} }
  const rows = getSheet_(SHEET_DATA) ? getSheetData_(SHEET_DATA) : [];
  const now = new Date();
  const monthKey = Utilities.formatDate(now, 'Asia/Jakarta', 'yyyy-MM');
  const inMonth = function (value) { const t = notificationDate_(value); return t ? Utilities.formatDate(new Date(t), 'Asia/Jakarta', 'yyyy-MM') === monthKey : false; };
  const stats = { masuk: 0, ditangani: 0, selesai: 0, rataTanggapJam: null };
  let responseSum = 0, responseCount = 0;
  const items = [];
  rows.forEach(function (row) {
    if (!row.ID) return;
    const status = aspirationStatusOf_(row);
    if (inMonth(row.Timestamp)) stats.masuk++;
    if (status === 'Dibaca') stats.ditangani++;
    if (status === 'Diselesaikan' && inMonth(row.SelesaiPada || row.Tanggal_Tindak_Lanjut || row.LastUpdatedAt)) stats.selesai++;
    const t0 = notificationDate_(row.Timestamp), t1 = notificationDate_(row.DibacaPada);
    if (t0 && t1 && t1 >= t0 && inMonth(row.DibacaPada)) { responseSum += (t1 - t0); responseCount++; }
    if (String(row.Publik || '') !== 'Ya') return;
    const stage = papanStage_(row);
    const updated = Math.max(notificationDate_(row.LastUpdatedAt) || 0, notificationDate_(row.PublikPada) || 0, t0 || 0);
    items.push({
      id: String(row.ID), kategori: String(row.Kategori || ''), judul: String(row.JudulPublik || ''), tower: towerLabel_(aspirasiTower_(row)), lokasi: String(row.LokasiPublik || 'Area umum'),
      catatan: String(row.CatatanPublik || ''), step: stage.step, statusLabel: stage.label, ditolak: !!stage.rejected,
      masukPada: t0 ? formatTanggal_(new Date(t0)) : '', diperbaruiMs: updated
    });
  });
  if (responseCount) stats.rataTanggapJam = Math.round(responseSum / responseCount / 360000) / 10;
  items.sort(function (a, b) { return (a.step === 4) - (b.step === 4) || b.diperbaruiMs - a.diperbaruiMs; });
  const base = { bulan: Utilities.formatDate(now, 'Asia/Jakarta', 'MM/yyyy'), stats: stats, items: items };
  try { cache.put(PAPAN_CACHE_KEY, JSON.stringify(base), 60); } catch (ignore) {}
  return base;
}

function papanSupportIndex_(username) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_ASPIRASI_DUKUNGAN);
  const counts = {}, mine = {};
  if (!sheet || sheet.getLastRow() < 2) return { counts: counts, mine: mine };
  const me = String(username || '').toLowerCase();
  getSheetData_(SHEET_ASPIRASI_DUKUNGAN).forEach(function (row) {
    const id = String(row.AspirasiID || '');
    if (!id) return;
    counts[id] = (counts[id] || 0) + 1;
    if (String(row.Username || '').toLowerCase() === me) mine[id] = true;
  });
  return { counts: counts, mine: mine };
}

function getPapanTindakLanjut(sessionToken) {
  const session = requireSession_(sessionToken, SEMUA_PERAN);
  const base = buildPapanBase_();
  const support = papanSupportIndex_(session.username);
  const owned = {};
  getSheetData_(SHEET_DATA).forEach(function (row) {
    if (String(row.Publik || '') === 'Ya' && String(row.Username || '').toLowerCase() === String(session.username || '').toLowerCase()) owned[String(row.ID)] = true;
  });
  return {
    success: true, bulan: base.bulan, stats: base.stats,
    items: base.items.map(function (it) {
      return Object.assign({}, it, { dukungan: support.counts[it.id] || 0, didukung: !!support.mine[it.id], milikSaya: !!owned[it.id] });
    })
  };
}

function getPapanDetail(sessionToken, id) {
  const session = requireSession_(sessionToken, SEMUA_PERAN);
  const target = String(id || '').trim();
  const row = getSheetData_(SHEET_DATA).find(function (r) { return String(r.ID || '') === target && String(r.Publik || '') === 'Ya'; });
  if (!row) return { success: false, message: 'Aspirasi ini tidak (lagi) ditampilkan di papan.' };
  const stage = papanStage_(row);
  const support = papanSupportIndex_(session.username);
  const fmt = function (v) { const t = notificationDate_(v); return t ? formatTanggal_(new Date(t)) : ''; };
  const timeline = [{ label: 'Aspirasi masuk', waktu: fmt(row.Timestamp), done: true }];
  timeline.push({ label: 'Dibaca pengurus', waktu: fmt(row.DibacaPada), done: stage.step >= 2 });
  timeline.push({ label: 'Ditindaklanjuti', waktu: fmt(row.PublikPada), catatan: String(row.CatatanPublik || ''), done: stage.step >= 3 });
  timeline.push({ label: stage.rejected ? 'Tidak dapat ditindaklanjuti' : 'Selesai', waktu: fmt(row.SelesaiPada || (stage.step === 4 ? row.LastUpdatedAt : '')), done: stage.step >= 4 });
  return {
    success: true,
    item: {
      id: target, kategori: String(row.Kategori || ''), judul: String(row.JudulPublik || ''), tower: towerLabel_(aspirasiTower_(row)), lokasi: String(row.LokasiPublik || 'Area umum'),
      step: stage.step, statusLabel: stage.label, ditolak: !!stage.rejected, timeline: timeline,
      dukungan: support.counts[target] || 0, didukung: !!support.mine[target],
      milikSaya: String(row.Username || '').toLowerCase() === String(session.username || '').toLowerCase()
    }
  };
}

function setAspirasiPublik(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['admin', 'super_admin'], 'aspirasi');
  const id = String(payload.id || '').trim();
  const publik = !!payload.publik;
  const judul = publik ? validateString_(payload.judul, 'Judul untuk warga', 5, 120) : '';
  const lokasi = publik ? validateString_(payload.lokasi || 'Area umum', 'Lokasi untuk warga', 2, 60) : '';
  const catatan = String(payload.catatan || '').trim();
  if (catatan.length > 400) return { success: false, message: 'Catatan perkembangan maksimal 400 karakter.' };
  if (publik && payload.konfirmasiPrivasi !== true) return { success: false, message: 'Centang konfirmasi bahwa judul dan catatan tidak memuat nama, nomor unit, atau nomor telepon.' };
  if (publik && /(\b0?8\d{8,}|\+?62\d{8,})/.test(judul + ' ' + catatan)) return { success: false, message: 'Judul atau catatan tampak memuat nomor telepon. Hapus dulu.' };
  ensureAspirasiBookColumns_();
  return withScriptLock_(function () {
    const sheet = getSheet_(SHEET_DATA);
    const values = sheet.getDataRange().getValues();
    const headers = values[0].map(String);
    const col = function (h) { return headers.indexOf(h) + 1; };
    for (let i = 1; i < values.length; i++) {
      if (String(values[i][col('ID') - 1] == null ? '' : values[i][col('ID') - 1]).trim() !== id) continue;
      const rowObject = {};
      headers.forEach(function (header, c) { rowObject[header] = values[i][c]; });
      if (!aspirasiInScope_(session, rowObject)) return { success: false, message: 'Aspirasi ini di luar bidang atau tower Anda.' };
      const wasPublic = String(values[i][col('Publik') - 1] || '') === 'Ya';
      sheet.getRange(i + 1, col('Publik')).setValue(publik ? 'Ya' : '');
      if (publik) {
        sheet.getRange(i + 1, col('JudulPublik')).setValue(sheetText_(judul));
        sheet.getRange(i + 1, col('LokasiPublik')).setValue(sheetText_(lokasi));
        sheet.getRange(i + 1, col('CatatanPublik')).setValue(sheetText_(catatan));
        sheet.getRange(i + 1, col('PublikPada')).setValue(new Date());
        sheet.getRange(i + 1, col('PublikOleh')).setValue(sheetText_(session.username));
      }
      writeAuditLog_(publik ? 'PUBLISH_ASPIRASI' : 'UNPUBLISH_ASPIRASI', session.username, id, publik ? judul : '');
      invalidatePapanCache_();
      const owner = String(values[i][col('Username') - 1] || '').trim();
      if (publik && !wasPublic && owner) {
        queuePush_({ usernames: [owner] }, { title: 'Aspirasi Anda tampil di Papan Tindak Lanjut', body: 'Tanpa nama dan unit Anda. Bisa disembunyikan dari Riwayat Aspirasi.', page: 'riwayat' });
      }
      return { success: true, message: publik ? 'Aspirasi tampil di Papan Tindak Lanjut.' : 'Aspirasi disembunyikan dari papan.' };
    }
    return { success: false, notFound: true, message: 'Data tidak ditemukan. Muat ulang daftar aspirasi.' };
  });
}

// Pelapor menyembunyikan aspirasinya sendiri dari papan.
function hideMyAspirasiFromPapan(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const id = String(payload.id || '').trim();
  return withScriptLock_(function () {
    const sheet = getSheet_(SHEET_DATA);
    const values = sheet.getDataRange().getValues();
    const headers = values[0].map(String);
    const idCol = headers.indexOf('ID'), userCol = headers.indexOf('Username'), pubCol = headers.indexOf('Publik');
    if (pubCol < 0) return { success: false, message: 'Aspirasi ini tidak tampil di papan.' };
    for (let i = 1; i < values.length; i++) {
      if (String(values[i][idCol] || '').trim() !== id) continue;
      if (String(values[i][userCol] || '').toLowerCase() !== String(session.username || '').toLowerCase()) return { success: false, message: 'Hanya pelapor yang bisa menyembunyikan aspirasi ini.' };
      sheet.getRange(i + 1, pubCol + 1).setValue('');
      writeAuditLog_('UNPUBLISH_ASPIRASI', session.username, id, 'Disembunyikan oleh pelapor');
      invalidatePapanCache_();
      const rowObject = {};
      headers.forEach(function (header, c) { rowObject[header] = values[i][c]; });
      queuePush_({ admins: true, bidang: 'aspirasi', kategori: String(rowObject.Kategori || ''), tower: aspirasiTower_(rowObject) }, { title: 'Aspirasi disembunyikan pelapor', body: 'Pelapor meminta aspirasinya tidak tampil di Papan Tindak Lanjut.', page: 'admin' });
      return { success: true, message: 'Aspirasi Anda tidak lagi tampil di papan.' };
    }
    return { success: false, message: 'Aspirasi tidak ditemukan.' };
  });
}

function toggleAspirasiDukungan(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const id = String(payload.id || '').trim();
  const row = getSheetData_(SHEET_DATA).find(function (r) { return String(r.ID || '') === id && String(r.Publik || '') === 'Ya'; });
  if (!row) return { success: false, message: 'Aspirasi ini tidak (lagi) ditampilkan di papan.' };
  if (String(row.Username || '').toLowerCase() === String(session.username || '').toLowerCase()) return { success: false, message: 'Ini aspirasi Anda sendiri.' };
  return withScriptLock_(function () {
    const sheet = getAspirasiDukunganSheet_();
    const values = sheet.getDataRange().getValues();
    const me = String(session.username || '').toLowerCase();
    for (let i = values.length - 1; i >= 1; i--) {
      if (String(values[i][0]) === id && String(values[i][1]).toLowerCase() === me) {
        sheet.deleteRow(i + 1);
        return { success: true, didukung: false, dukungan: papanSupportIndex_(session.username).counts[id] || 0 };
      }
    }
    sheet.appendRow([sheetText_(id), sheetText_(session.username), new Date()]);
    return { success: true, didukung: true, dukungan: papanSupportIndex_(session.username).counts[id] || 0 };
  });
}

// ===================================================================
// v19 — DINDING APRESIASI (modul terpisah dari Aspirasi)
// -------------------------------------------------------------------
// Ucapan terima kasih langsung tampil. Penulis bisa menghapus miliknya sendiri;
// Admin dan Super Admin bisa menghapus apa pun (moderasi). Warga lain melihat
// pengirim sebagai jenis warga (Status_Wisma), bukan nama.
// ===================================================================
const SHEET_APRESIASI = 'Apresiasi';
const SHEET_APRESIASI_DUKUNGAN = 'ApresiasiDukungan';
const APRESIASI_HEADERS = ['ID', 'CreatedAt', 'Username', 'Untuk', 'UntukDetail', 'Pesan', 'Status', 'DihapusOleh', 'DihapusPada'];
const APRESIASI_TARGETS = ['Keamanan', 'Kebersihan', 'Teknisi', 'Pengelola', 'Pengurus', 'Sesama warga'];
const APRESIASI_MAX_PER_DAY = 5;

function getApresiasiSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_APRESIASI);
  if (!sheet) { sheet = ss.insertSheet(SHEET_APRESIASI); sheet.appendRow(APRESIASI_HEADERS); sheet.setFrozenRows(1); }
  return sheet;
}

function getApresiasiDukunganSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_APRESIASI_DUKUNGAN);
  if (!sheet) { sheet = ss.insertSheet(SHEET_APRESIASI_DUKUNGAN); sheet.appendRow(['ApresiasiID', 'Username', 'CreatedAt']); try { sheet.hideSheet(); } catch (ignore) {} }
  return sheet;
}

function getApresiasi(sessionToken) {
  const session = requireSession_(sessionToken, SEMUA_PERAN);
  const me = String(session.username || '').toLowerCase();
  const canModerate = can_(session, 'konten');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_APRESIASI);
  if (!sheet || sheet.getLastRow() < 2) return { success: true, items: [], targets: APRESIASI_TARGETS, canModerate: canModerate };
  const counts = {}, mine = {};
  const dukSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_APRESIASI_DUKUNGAN);
  if (dukSheet && dukSheet.getLastRow() > 1) getSheetData_(SHEET_APRESIASI_DUKUNGAN).forEach(function (row) {
    const id = String(row.ApresiasiID || ''); if (!id) return;
    counts[id] = (counts[id] || 0) + 1;
    if (String(row.Username || '').toLowerCase() === me) mine[id] = true;
  });
  const labelOf = jelajahPublicLabeler_();
  const now = Date.now();
  const items = getSheetData_(SHEET_APRESIASI).filter(function (row) { return row.ID && String(row.Status || 'Aktif') === 'Aktif'; })
    .slice(-300).reverse().map(function (row) {
      const owner = String(row.Username || '').toLowerCase();
      const t = notificationDate_(row.CreatedAt);
      return {
        id: String(row.ID), untuk: String(row.Untuk || ''), untukDetail: String(row.UntukDetail || ''), pesan: String(row.Pesan || ''),
        dari: owner ? labelOf(owner) : 'Warga (akun dihapus)', waktuMs: t || 0, waktu: t ? formatTanggal_(new Date(t)) : '',
        milikSaya: !!owner && owner === me, bisaHapus: canModerate || (!!owner && owner === me),
        dukungan: counts[String(row.ID)] || 0, didukung: !!mine[String(row.ID)]
      };
    });
  return { success: true, items: items, targets: APRESIASI_TARGETS, canModerate: canModerate, serverNowMs: now };
}

function submitApresiasi(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const untuk = String(payload.untuk || '').trim();
  if (APRESIASI_TARGETS.indexOf(untuk) < 0) return { success: false, message: 'Pilih untuk siapa apresiasi ini.' };
  const untukDetail = String(payload.untukDetail || '').trim();
  if (untukDetail.length > 60) return { success: false, message: 'Keterangan penerima maksimal 60 karakter.' };
  const pesan = validateString_(payload.pesan, 'Pesan', 5, 280);
  if (/(\b0?8\d{8,}|\+?62\d{8,})/.test(pesan + ' ' + untukDetail)) return { success: false, message: 'Mohon jangan mencantumkan nomor telepon di dinding.' };
  return withScriptLock_(function () {
    const sheet = getApresiasiSheet_();
    const me = String(session.username || '').toLowerCase();
    const dayAgo = Date.now() - 86400000;
    const today = getSheetData_(SHEET_APRESIASI).filter(function (row) {
      return String(row.Username || '').toLowerCase() === me && notificationDate_(row.CreatedAt) > dayAgo;
    }).length;
    if (today >= APRESIASI_MAX_PER_DAY) return { success: false, message: 'Batas ' + APRESIASI_MAX_PER_DAY + ' apresiasi per hari sudah tercapai. Coba lagi besok.' };
    const id = 'P' + Utilities.getUuid().replace(/-/g, '').substring(0, 9).toUpperCase();
    sheet.appendRow([id, new Date(), sheetText_(session.username), untuk, sheetText_(untukDetail), sheetText_(pesan), 'Aktif', '', '']);
    writeAuditLog_('SUBMIT_APRESIASI', session.username, id, untuk);
    return { success: true, id: id, message: 'Terima kasih! Apresiasi Anda sudah tampil di dinding.' };
  });
}

function deleteApresiasi(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const id = String(payload.id || '').trim();
  const canModerate = can_(session, 'konten');
  return withScriptLock_(function () {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_APRESIASI);
    if (!sheet) return { success: false, message: 'Apresiasi tidak ditemukan.' };
    const values = sheet.getDataRange().getValues();
    const h = values[0].map(String);
    for (let i = 1; i < values.length; i++) {
      if (String(values[i][h.indexOf('ID')]) !== id) continue;
      const owner = String(values[i][h.indexOf('Username')] || '').toLowerCase();
      if (!canModerate && owner !== String(session.username || '').toLowerCase()) return { success: false, message: 'Hanya penulis atau pengurus bidang Konten yang bisa menghapus.' };
      sheet.getRange(i + 1, h.indexOf('Status') + 1).setValue('Dihapus');
      sheet.getRange(i + 1, h.indexOf('DihapusOleh') + 1).setValue(sheetText_(session.username));
      sheet.getRange(i + 1, h.indexOf('DihapusPada') + 1).setValue(new Date());
      writeAuditLog_('DELETE_APRESIASI', session.username, id, owner === String(session.username || '').toLowerCase() ? 'oleh penulis' : 'moderasi');
      return { success: true, message: 'Apresiasi dihapus dari dinding.' };
    }
    return { success: false, message: 'Apresiasi tidak ditemukan.' };
  });
}

function toggleApresiasiDukungan(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const id = String(payload.id || '').trim();
  const exists = getSheet_(SHEET_APRESIASI) && getSheetData_(SHEET_APRESIASI).some(function (row) { return String(row.ID) === id && String(row.Status || 'Aktif') === 'Aktif'; });
  if (!exists) return { success: false, message: 'Apresiasi ini sudah tidak ada.' };
  return withScriptLock_(function () {
    const sheet = getApresiasiDukunganSheet_();
    const values = sheet.getDataRange().getValues();
    const me = String(session.username || '').toLowerCase();
    let count = 0, found = -1;
    for (let i = 1; i < values.length; i++) {
      if (String(values[i][0]) !== id) continue;
      count++;
      if (String(values[i][1]).toLowerCase() === me) found = i;
    }
    if (found > 0) { sheet.deleteRow(found + 1); return { success: true, didukung: false, dukungan: count - 1 }; }
    sheet.appendRow([sheetText_(id), sheetText_(session.username), new Date()]);
    return { success: true, didukung: true, dukungan: count + 1 };
  });
}

// ===================================================================
// v19 — RETENSI DATA (sesuai Kebijakan Privasi), dijalankan pemicu harian
// -------------------------------------------------------------------
//   AuditLog ............................ 1 tahun
//   ErrorLog ............................ 60 hari (ERROR_LOG_RETENTION_DAYS)
//   ArsipAkunDihapus .................... 1 tahun
//   LogNotifikasi ....................... 2.000 baris terbaru (pruneNotificationLog_)
//   Apresiasi yang sudah dihapus ........ 90 hari, lalu barisnya dihapus
//   Kepuasan ............................ username dikosongkan setelah 1 tahun (skor tetap)
//   Aspirasi ............................ identitas pelapor dianonimkan setelah 3 tahun
//                                         (isi tetap sebagai arsip pengelolaan gedung)
//   Akun tanpa profil lengkap ........... 7 hari (pembersihan akun)
//   Sesi masuk .......................... 6 jam / 30 hari ("Ingat saya")
// ===================================================================
const RETENTION_DAYS = { audit: 365, archive: 365, apresiasiDeleted: 90, kepuasanUser: 365, aspirasiIdentity: 365 * 3 };
const RETENTION_MAX_ROWS_PER_RUN = 3000;

// Untuk log yang ditulis berurutan (kolom pertama = waktu): hapus baris terlama sekaligus.
function pruneLogByAge_(sheetName, days) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const limit = Math.min(sheet.getLastRow() - 1, RETENTION_MAX_ROWS_PER_RUN);
  const stamps = sheet.getRange(2, 1, limit, 1).getValues();
  const cutoff = Date.now() - days * 86400000;
  let n = 0;
  while (n < stamps.length) {
    const t = notificationDate_(stamps[n][0]);
    if (!t || t >= cutoff) break;
    n++;
  }
  if (n > 0) sheet.deleteRows(2, n);
  return n;
}

function applyDataRetention_() {
  const report = {};
  const cutoff = function (days) { return Date.now() - days * 86400000; };
  report.auditLog = pruneLogByAge_(AUDIT_SHEET, RETENTION_DAYS.audit);
  report.errorLog = pruneLogByAge_('ErrorLog', ERROR_LOG_RETENTION_DAYS);
  report.arsipAkun = pruneLogByAge_(SHEET_ACCOUNT_ARCHIVE, RETENTION_DAYS.archive);

  // Apresiasi yang sudah dihapus: buang barisnya setelah 90 hari.
  const ap = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_APRESIASI);
  report.apresiasiDihapus = 0;
  if (ap && ap.getLastRow() > 1) {
    const v = ap.getDataRange().getValues(); const h = v[0].map(String);
    for (let i = v.length - 1; i >= 1; i--) {
      if (String(v[i][h.indexOf('Status')]) === 'Dihapus' && notificationDate_(v[i][h.indexOf('DihapusPada')]) < cutoff(RETENTION_DAYS.apresiasiDeleted)) {
        ap.deleteRow(i + 1); report.apresiasiDihapus++;
      }
    }
  }

  // Kepuasan: kosongkan username setelah 1 tahun.
  report.kepuasan = 0;
  const kp = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_KEPUASAN);
  if (kp && kp.getLastRow() > 1) {
    const v = kp.getDataRange().getValues(); const h = v[0].map(String);
    const uc = h.indexOf('Username'), tc = h.findIndex(function (name) { return name.toLowerCase() === 'timestamp'; });
    if (uc >= 0 && tc >= 0) for (let i = 1; i < v.length && report.kepuasan < RETENTION_MAX_ROWS_PER_RUN; i++) {
      if (v[i][uc] && notificationDate_(v[i][tc]) && notificationDate_(v[i][tc]) < cutoff(RETENTION_DAYS.kepuasanUser)) { kp.getRange(i + 1, uc + 1).setValue(''); report.kepuasan++; }
    }
  }

  // Aspirasi: anonimkan identitas pelapor setelah 3 tahun.
  report.aspirasi = 0;
  const as = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_DATA);
  if (as && as.getLastRow() > 1) {
    const v = as.getDataRange().getValues(); const h = v[0].map(String);
    const c = function (name) { return h.indexOf(name); };
    for (let i = 1; i < v.length && report.aspirasi < RETENTION_MAX_ROWS_PER_RUN; i++) {
      const t = notificationDate_(v[i][c('Timestamp')]);
      if (!t || t >= cutoff(RETENTION_DAYS.aspirasiIdentity)) continue;
      const alreadyDone = !v[i][c('Username')] && /\(akun dihapus\)|\(diarsipkan\)/.test(String(v[i][c('Nama')] || ''));
      if (alreadyDone) continue;
      const set = function (name, value) { if (c(name) >= 0) as.getRange(i + 1, c(name) + 1).setValue(value); };
      set('Nama', sheetText_((nameInitials_(v[i][c('Nama')]) ? 'Warga ' + nameInitials_(v[i][c('Nama')]) : 'Warga') + ' (diarsipkan)'));
      set('Username', ''); set('Email_Pengisi', '');
      if (c('Nomor_WhatsApp') >= 0) set('Nomor_WhatsApp', sealPersonalValue_(v[i][c('Nomor_WhatsApp')], 'wa'));
      if (c('Unit') >= 0) set('Unit', sealPersonalValue_(v[i][c('Unit')], 'unit'));
      report.aspirasi++;
    }
  }
  if (Object.keys(report).some(function (k) { return report[k] > 0; })) writeAuditLog_('RETENSI_DATA', 'sistem', 'harian', JSON.stringify(report));
  return report;
}


// ===================================================================
// v20 (A12 tahap 2) — PENGINGAT AGENDA H-1
// Pemicu terpisah sekitar 17.00 WIB mengirim satu notifikasi ke semua warga berisi
// agenda besok (termasuk kejadian agenda berulang). Dipasang otomatis oleh pemicu
// harian; aktifkanOtomatisasiTT2 juga memasangnya ulang. Satu kali per tanggal.
// ===================================================================
const AGENDA_REMINDER_HANDLER = 'kirimPengingatAgendaHarian';
const AGENDA_REMINDER_HOUR = 17;
const PROP_AGENDA_REMINDER_LAST = 'AGENDA_REMINDER_LAST';

function ensureAgendaReminderTrigger_(recreate) {
  const existing = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === AGENDA_REMINDER_HANDLER; });
  if (existing.length && !recreate) return false;
  existing.forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger(AGENDA_REMINDER_HANDLER).timeBased().everyDays(1).atHour(AGENDA_REMINDER_HOUR).inTimezone('Asia/Jakarta').create();
  return true;
}

function agendaEventsOn_(dateKey) {
  if (!getSheet_(SHEET_AGENDA)) return [];
  return getSheetData_(SHEET_AGENDA).filter(function (row) {
    return row.ID && String(row.StatusAgenda || 'Aktif') !== 'Diarsipkan' && agendaOccurrences_(row, dateKey, dateKey).length > 0;
  }).map(function (row) {
    return { title: String(row.Judul || ''), startTime: agendaTimeKey_(row.JamMulai), location: String(row.Lokasi || '') };
  }).sort(function (a, b) { return a.startTime.localeCompare(b.startTime); });
}

function buildAgendaReminderMessage_(events, dateKey) {
  if (!events.length) return null;
  if (events.length === 1) {
    const ev = events[0];
    return { title: 'Besok: ' + ev.title, body: formatAgendaDateForPush_(dateKey, ev.startTime) + (ev.location ? ' · ' + ev.location : '') + '. Ketuk untuk melihat kalender.' };
  }
  const list = events.slice(0, 3).map(function (ev) { return ev.title + (ev.startTime ? ' (' + ev.startTime + ')' : ''); }).join(', ');
  return { title: 'Besok ada ' + events.length + ' agenda', body: list + (events.length > 3 ? ', dan lainnya' : '') + '.' };
}

function kirimPengingatAgendaHarian(e) {
  requireTrustedBackgroundCall_(e, 'kirimPengingatAgendaHarian');
  if (statusPindah_()) return { status: 'dilewati: data sudah atau sedang dipindahkan' };
  const props = PropertiesService.getScriptProperties();
  const todayKey = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
  const tomorrowKey = agendaUtcToKey_(agendaKeyToUtc_(todayKey) + 86400000);
  try {
    return withScriptLock_(function () {
      if (props.getProperty(PROP_AGENDA_REMINDER_LAST) === tomorrowKey) return { tanggal: tomorrowKey, status: 'sudah dikirim' };
      const events = agendaEventsOn_(tomorrowKey);
      props.setProperty(PROP_AGENDA_REMINDER_LAST, tomorrowKey);
      const message = buildAgendaReminderMessage_(events, tomorrowKey);
      if (!message) return { tanggal: tomorrowKey, status: 'tidak ada agenda' };
      queuePush_({ all: true }, { title: message.title, body: message.body, page: 'kalenderKerja', tag: 'agenda-besok-' + tomorrowKey });
      writeAuditLog_('PENGINGAT_AGENDA', 'sistem', tomorrowKey, events.length + ' agenda');
      return { tanggal: tomorrowKey, status: 'terkirim', jumlah: events.length };
    });
  } catch (err) {
    writeApplicationError_('kirimPengingatAgendaHarian', err, 'sistem');
    return { tanggal: tomorrowKey, status: 'gagal: ' + err.message };
  }
}

// ===================================================================
// v2.1: VERIFIKASI HUNIAN
// Daftar BAST tidak disimpan di aplikasi. Ketua mencocokkan sendiri dari daftar miliknya.
// Hanya satu akun (kolom VerifikatorBAST di WargaBaru) yang boleh memverifikasi,
// dan tiap pemegang BAST boleh menyetujui satu anggota serumah.
// ===================================================================
const KOLOM_HUNIAN = ['BAST_Status', 'BAST_Oleh', 'BAST_Tanggal', 'Serumah_Induk', 'VerifikatorBAST'];
const BAST_DIAJUKAN = 'Diajukan', BAST_SAH = 'Terverifikasi', BAST_DITOLAK = 'Ditolak';
const SERUMAH_DIAJUKAN = 'Serumah diajukan', SERUMAH_SAH = 'Serumah';
const SERUMAH_MAKS = 1;
const KETUA_TERLINDUNG = 'Akun Ketua verifikator hanya bisa diubah Super Admin.';

function kecil_(value) { return String(value == null ? '' : value).trim().toLowerCase(); }
function wargaRows_() { return getSheetData_(SHEET_WARGA); }
function cariWarga_(rows, username) {
  const name = kecil_(username);
  return name ? rows.find(function (row) { return kecil_(row.Username) === name; }) || null : null;
}
function tulisWarga_(username, values) {
  const sheet = getSheet_(SHEET_WARGA);
  const rowNumber = findAdminRow_(sheet, username);
  if (rowNumber < 0) return false;
  Object.keys(values).forEach(function (header) {
    sheet.getRange(rowNumber, ensureSheetColumn_(sheet, header)).setValue(values[header] instanceof Date ? values[header] : sheetText_(values[header]));
  });
  return true;
}
function unitKey_(row) {
  return wargaTower_(row) + '|' + Number(row.Lantai) + '|' + String(row.Unit || '').replace(/\D/g, '').slice(-2);
}
function adalahKetua_(row) { return !!row && String(row.VerifikatorBAST || '') === 'Ya'; }
// Serumah hanya berlaku selama induknya masih terverifikasi di unit yang sama.
function statusHunian_(rows, row) {
  const status = String(row.BAST_Status || '');
  if (status !== SERUMAH_SAH && status !== SERUMAH_DIAJUKAN) return status;
  const induk = cariWarga_(rows, row.Serumah_Induk);
  return induk && induk.BAST_Status === BAST_SAH && unitKey_(induk) === unitKey_(row) ? status : '';
}
function anggotaSerumah_(rows, induk, status) {
  return rows.filter(function (row) { return kecil_(row.Serumah_Induk) === kecil_(induk) && statusHunian_(rows, row) === status; });
}
function ringkasHunian_(row) {
  return { username: String(row.Username), nama: String(row.Nama || ''), tower: wargaTower_(row), lantai: String(row.Lantai || ''), unit: String(row.Unit || '') };
}
function hunianBerubah_(headers, values, nama, tower, floorUnit) {
  const row = {};
  headers.forEach(function (header, i) { row[header] = values[i]; });
  if (!row.BAST_Status) return false;
  return kecil_(row.Nama) !== kecil_(sheetText_(nama)) || unitKey_(row) !== unitKey_({ Tower: 'Tower ' + tower, Lantai: floorUnit.floor, Unit: floorUnit.unit });
}
function gugurkanVerifikasi_(username, actor) {
  tulisWarga_(username, { BAST_Status: '', BAST_Oleh: '', BAST_Tanggal: '', Serumah_Induk: '' });
  wargaRows_().forEach(function (row) {
    if (kecil_(row.Serumah_Induk) === kecil_(username)) tulisWarga_(row.Username, { BAST_Status: '', Serumah_Induk: '' });
  });
  writeAuditLog_('VERIFIKASI_GUGUR', actor, username, 'Data hunian berubah');
}

function getVerifikasiHunian(sessionToken) {
  const session = requireSession_(sessionToken, SEMUA_PERAN);
  const rows = wargaRows_();
  const me = cariWarga_(rows, session.username);
  const ketua = rows.find(adalahKetua_) || null;
  const result = {
    success: true, saya: null, permintaanSerumah: [], anggota: [], antrean: null, sah: null,
    ketua: ketua ? String(ketua.Nama || ketua.Username) : '',
    bolehAturKetua: session.role === 'super_admin'
  };
  if (me) {
    const status = statusHunian_(rows, me);
    const induk = cariWarga_(rows, me.Serumah_Induk);
    result.saya = Object.assign(ringkasHunian_(me), {
      status: status, induk: induk && (status === SERUMAH_SAH || status === SERUMAH_DIAJUKAN) ? String(induk.Nama || induk.Username) : '',
      profilLengkap: isProfileCompleteValue_(me.ProfileComplete)
    });
    if (status === BAST_SAH) {
      result.permintaanSerumah = anggotaSerumah_(rows, me.Username, SERUMAH_DIAJUKAN).map(ringkasHunian_);
      result.anggota = anggotaSerumah_(rows, me.Username, SERUMAH_SAH).map(ringkasHunian_);
    }
    if (adalahKetua_(me)) {
      result.antrean = rows.filter(function (row) { return row.BAST_Status === BAST_DIAJUKAN; }).map(ringkasHunian_);
      result.sah = rows.filter(function (row) { return row.BAST_Status === BAST_SAH; }).map(ringkasHunian_);
    }
  }
  return result;
}

function ajukanVerifikasi(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const jenis = String(payload.jenis || '');
  return withScriptLock_(function () {
    const rows = wargaRows_();
    const me = cariWarga_(rows, session.username);
    if (!me || !isProfileCompleteValue_(me.ProfileComplete) || !me.Lantai || !me.Unit) return { success: false, message: 'Lengkapi dulu nama, tower, lantai, dan unit di Profil.' };
    const status = statusHunian_(rows, me);
    if (status === BAST_SAH || status === SERUMAH_SAH) return { success: false, message: 'Akun Anda sudah terverifikasi.' };
    if (jenis === 'bast') {
      tulisWarga_(me.Username, { BAST_Status: BAST_DIAJUKAN, Serumah_Induk: '', BAST_Oleh: '', BAST_Tanggal: '' });
      const ketua = rows.find(adalahKetua_);
      if (status !== BAST_DIAJUKAN && ketua) queuePush_({ usernames: [String(ketua.Username)] }, { title: 'Permintaan verifikasi hunian', body: 'Ada warga menunggu dicocokkan dengan daftar BAST.', page: 'verifikasi' });
      return { success: true, message: 'Terkirim. Menunggu dicocokkan Ketua Paguyuban.' };
    }
    if (jenis !== 'serumah') return { success: false, message: 'Pilihan tidak dikenal.' };
    const induk = rows.find(function (row) { return row.BAST_Status === BAST_SAH && unitKey_(row) === unitKey_(me) && kecil_(row.Username) !== kecil_(me.Username); });
    if (!induk) return { success: false, message: 'Pemegang BAST di unit ini belum terverifikasi. Minta beliau mengajukan verifikasi dulu.' };
    if (anggotaSerumah_(rows, induk.Username, SERUMAH_SAH).length >= SERUMAH_MAKS) return { success: false, message: 'Unit ini sudah punya anggota serumah.' };
    tulisWarga_(me.Username, { BAST_Status: SERUMAH_DIAJUKAN, Serumah_Induk: induk.Username });
    queuePush_({ usernames: [String(induk.Username)] }, { title: 'Permintaan anggota serumah', body: String(me.Nama || me.Username) + ' mengaku serumah dengan Anda.', page: 'verifikasi' });
    return { success: true, message: 'Terkirim. Menunggu persetujuan pemegang BAST unit Anda.' };
  });
}

function putuskanBast(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const keputusan = String(payload.keputusan || '');
  return withScriptLock_(function () {
    const rows = wargaRows_();
    if (!adalahKetua_(cariWarga_(rows, session.username))) return { success: false, message: 'Hanya Ketua Paguyuban yang bisa memverifikasi.' };
    const target = cariWarga_(rows, payload.username);
    if (!target) return { success: false, message: 'Warga tidak ditemukan. Muat ulang halaman.' };
    if (keputusan === 'cabut') {
      if (target.BAST_Status !== BAST_SAH) return { success: false, message: 'Warga ini belum terverifikasi.' };
      gugurkanVerifikasi_(target.Username, session.username);
      return { success: true, message: 'Verifikasi dicabut.' };
    }
    if (keputusan !== 'sesuai' && keputusan !== 'tidak') return { success: false, message: 'Keputusan tidak dikenal.' };
    if (target.BAST_Status !== BAST_DIAJUKAN) return { success: false, message: 'Permintaan ini sudah diproses. Muat ulang halaman.' };
    if (keputusan === 'sesuai' && rows.some(function (row) { return row.BAST_Status === BAST_SAH && unitKey_(row) === unitKey_(target); })) {
      return { success: false, message: 'Unit ini sudah punya pemegang BAST terverifikasi. Cabut dulu yang lama.' };
    }
    tulisWarga_(target.Username, { BAST_Status: keputusan === 'sesuai' ? BAST_SAH : BAST_DITOLAK, BAST_Oleh: session.username, BAST_Tanggal: new Date() });
    writeAuditLog_('VERIFIKASI_BAST', session.username, target.Username, keputusan);
    queuePush_({ usernames: [String(target.Username)] }, { title: 'Verifikasi hunian', body: keputusan === 'sesuai' ? 'Data hunian Anda sudah terverifikasi.' : 'Data Anda belum cocok dengan daftar BAST. Periksa Profil lalu ajukan lagi.', page: 'verifikasi' });
    return { success: true, message: keputusan === 'sesuai' ? 'Ditandai sesuai.' : 'Ditandai tidak sesuai.' };
  });
}

// Pemegang BAST menyetujui, menolak, atau mencabut anggota serumahnya. Ketua juga boleh mencabut.
function putuskanSerumah(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const keputusan = String(payload.keputusan || '');
  return withScriptLock_(function () {
    const rows = wargaRows_();
    const me = cariWarga_(rows, session.username);
    const target = cariWarga_(rows, payload.username);
    if (!me || !target) return { success: false, message: 'Data tidak ditemukan. Muat ulang halaman.' };
    const milikSaya = kecil_(target.Serumah_Induk) === kecil_(me.Username) && me.BAST_Status === BAST_SAH;
    if (!milikSaya && !(keputusan === 'cabut' && adalahKetua_(me))) return { success: false, message: 'Permintaan ini bukan untuk Anda.' };
    const status = statusHunian_(rows, target);
    if (keputusan === 'setuju') {
      if (status !== SERUMAH_DIAJUKAN) return { success: false, message: 'Permintaan ini sudah diproses. Muat ulang halaman.' };
      if (anggotaSerumah_(rows, me.Username, SERUMAH_SAH).length >= SERUMAH_MAKS) return { success: false, message: 'Anda sudah punya satu anggota serumah. Cabut dulu yang lama.' };
      tulisWarga_(target.Username, { BAST_Status: SERUMAH_SAH, BAST_Oleh: session.username, BAST_Tanggal: new Date() });
    } else if ((keputusan === 'tolak' && status === SERUMAH_DIAJUKAN) || (keputusan === 'cabut' && status === SERUMAH_SAH)) {
      tulisWarga_(target.Username, { BAST_Status: '', Serumah_Induk: '', BAST_Oleh: '', BAST_Tanggal: '' });
    } else return { success: false, message: 'Permintaan ini sudah diproses. Muat ulang halaman.' };
    writeAuditLog_('VERIFIKASI_SERUMAH', session.username, target.Username, keputusan);
    queuePush_({ usernames: [String(target.Username)] }, { title: 'Anggota serumah', body: keputusan === 'setuju' ? 'Anda disetujui sebagai anggota serumah.' : 'Status serumah Anda tidak disetujui atau dicabut.', page: 'verifikasi' });
    return { success: true, message: 'Tersimpan.' };
  });
}

// ===================================================================
// v2.2: ANGGOTA PAGUYUBAN
// Satu daftar untuk semua pengurus. Tingkat menjelaskan jabatannya; hak mengelola aplikasi
// dicentang terpisah dan disimpan di sheet Admins, jadi jabatan saja tidak pernah membuka data warga.
// Satu pengecualian: akun Ketua Paguyuban otomatis menjadi satu-satunya verifikator BAST.
// ===================================================================
const SHEET_PENGURUS = 'Pengurus';
const PENGURUS_HEADERS = ['ID', 'Nama', 'Tingkat', 'Tower', 'Tim', 'Nomor_WhatsApp', 'Username', 'DiubahOleh', 'Diubah'];
const TINGKAT_KETUA = 'Ketua Paguyuban', TINGKAT_KOORDINATOR = 'Koordinator Tower', TINGKAT_KETUA_TIM = 'Ketua Tim', TINGKAT_ANGGOTA = 'Anggota Tim';
const TINGKAT_PENGURUS = [TINGKAT_KETUA, TINGKAT_KOORDINATOR, TINGKAT_KETUA_TIM, TINGKAT_ANGGOTA];

function pengurusRows_() { return getSheet_(SHEET_PENGURUS) ? getSheetData_(SHEET_PENGURUS).filter(function (row) { return row.ID; }) : []; }
function getPengurus(sessionToken) {
  const session = requireSession_(sessionToken, ['super_admin']);
  const warga = wargaRows_(), nama = {};
  warga.forEach(function (row) { nama[kecil_(row.Username)] = String(row.Nama || ''); });
  const teknis = kecil_(getSuperAdminConfig_().username);
  return {
    success: true, tingkat: TINGKAT_PENGURUS, bidang: ADMIN_PERMISSIONS, kategori: (getRefData().Kategori || []).map(String), tower: Object.keys(TOWER_FLOORS),
    data: pengurusRows_().map(function (row) {
      const name = kecil_(row.Username), access = name ? adminAccessOf_(name) : null;
      return {
        id: String(row.ID), nama: String(row.Nama || ''), tingkat: String(row.Tingkat || ''), tower: normalizeTower_(row.Tower), tim: String(row.Tim || ''),
        nomor: String(row.Nomor_WhatsApp || ''), username: String(row.Username || ''), sendiri: !!name && name === kecil_(session.username),
        akun: !name ? '' : access ? (access.super ? 'super' : 'admin') : nama[name] !== undefined ? 'warga' : 'hilang',
        akses: access && !access.super ? { hak: access.hak, kategori: access.kategori, tower: access.tower } : null
      };
    }),
    akunWarga: warga.filter(function (row) { return row.Username && kecil_(row.Username) !== teknis; }).slice(0, 3000).map(function (row) { return { username: String(row.Username), nama: String(row.Nama || '') }; })
  };
}

// Mencabut hak mengelola aplikasi. Mengembalikan penjelasan bila haknya sengaja dibiarkan.
function cabutHakPengurus_(session, username) {
  const access = username ? adminAccessOf_(username) : null;
  if (!access || kecil_(username) === kecil_(session.username)) return '';
  if (access.super) return ' Akun ' + username + ' masih Super Admin; cabut dari Kelola Admin bila perlu.';
  if (!findWargaRow_(username)) return ' Akun ' + username + ' khusus Admin; cabut dari Kelola Admin bila perlu.';
  const sheet = getSheet_(SHEET_ADMINS), rowNumber = findAdminRow_(sheet, username);
  if (rowNumber < 0) return '';
  sheet.deleteRow(rowNumber);
  bumpSessionVersion_(username);
  writeAuditLog_('DEACTIVATE_ADMIN', session.username, username, 'Dari Anggota Paguyuban');
  return ' Hak ' + username + ' mengelola aplikasi dicabut.';
}
function beriHakPengurus_(session, username, keterangan, access) {
  const before = adminAccessOf_(username);
  if (before && (before.super || kecil_(username) === kecil_(session.username))) return '';
  const sheet = getSheet_(SHEET_ADMINS);
  if (!sheet) throw new Error('Sheet Admins belum tersedia.');
  const rowNumber = findAdminRow_(sheet, username);
  if (rowNumber > 0) {
    ADMIN_ACCESS_COLUMNS.forEach(function (header) { sheet.getRange(rowNumber, ensureSheetColumn_(sheet, header)).setValue(sheetText_(access[header])); });
    invalidateSmallSheetCache_(['admins']);
    writeAuditLog_('UPDATE_ADMIN_ACCESS', session.username, username, accessSummary_(access));
    return '';
  }
  const resident = findWargaRow_(username);
  if (!resident || !resident.PIN) throw new Error('Akun warga ini belum punya PIN.');
  appendAdminRow_(String(resident.Username), resident.PIN, keterangan, access);
  bumpSessionVersion_(username);
  writeAuditLog_('ACTIVATE_ADMIN', session.username, username, accessSummary_(access));
  return ' ' + username + ' perlu masuk lagi agar menu pengelolaan muncul.';
}
function selaraskanKetua_(session) {
  const ketua = pengurusRows_().find(function (row) { return row.Tingkat === TINGKAT_KETUA; });
  const name = ketua ? kecil_(ketua.Username) : '';
  wargaRows_().forEach(function (row) {
    const harus = !!name && kecil_(row.Username) === name;
    if (harus === adalahKetua_(row)) return;
    tulisWarga_(row.Username, { VerifikatorBAST: harus ? 'Ya' : '' });
    writeAuditLog_('SET_KETUA_VERIFIKATOR', session.username, String(row.Username), harus ? 'Ditunjuk' : 'Dicabut');
    notifySuperChange_(session.username, 'Verifikator BAST diganti', row.Username + (harus ? ' ditunjuk' : ' dicabut') + ' oleh ' + session.username + '.');
  });
}

// payload.akses: tidak dikirim = biarkan; null = cabut; { hak, kategori, tower } = beri atau ubah.
function simpanPengurus(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['super_admin']);
  try {
    const nama = validateString_(payload.nama, 'Nama', 2, 120);
    const tingkat = String(payload.tingkat || '');
    if (TINGKAT_PENGURUS.indexOf(tingkat) < 0) throw new Error('Pilih tingkatnya.');
    const tower = tingkat === TINGKAT_KETUA ? '' : normalizeTower_(payload.tower);
    if (tingkat === TINGKAT_KOORDINATOR && !tower) throw new Error('Pilih tower yang dikoordinasi.');
    const berTim = tingkat === TINGKAT_KETUA_TIM || tingkat === TINGKAT_ANGGOTA;
    const tim = berTim ? validateString_(payload.tim, 'Nama tim', 2, 60) : '';
    const nomorInput = String(payload.nomor || '').trim(), nomor = normalizeWhatsAppNumber_(nomorInput);
    if (nomorInput && !nomor) throw new Error('Nomor WhatsApp tidak terbaca. Contoh: 081234567890.');
    const usernameInput = String(payload.username || '').trim();
    const akses = payload.akses && typeof payload.akses === 'object' ? payload.akses : null;
    if (akses && akses.super) throw new Error('Super Admin diangkat dari Kelola Admin.');
    if (akses && !usernameInput) throw new Error('Hubungkan akunnya dulu sebelum memberi hak.');
    const access = akses ? parseAccessInput_(akses) : null;
    return withScriptLock_(function () {
      const rows = pengurusRows_(), id = String(payload.id || '');
      const lama = id ? rows.find(function (row) { return String(row.ID) === id; }) : null;
      if (id && !lama) return { success: false, message: 'Data ini sudah dihapus. Muat ulang halaman.' };
      const lain = rows.filter(function (row) { return row !== lama; });
      let username = '';
      if (usernameInput) {
        if (isReservedSuperAdminUsername_(usernameInput)) return { success: false, message: 'Akun teknis tidak bisa dihubungkan. Pakai akun warganya.' };
        const warga = findWargaRow_(usernameInput);
        if (!warga && !adminAccessOf_(usernameInput)) return { success: false, message: 'Akun "' + usernameInput + '" tidak ditemukan. Minta ia mendaftar dulu, atau kosongkan.' };
        if (!warga && tingkat === TINGKAT_KETUA) return { success: false, message: 'Ketua harus memakai akun warga agar bisa memverifikasi BAST.' };
        username = warga ? String(warga.Username) : usernameInput.toLowerCase();
        const dipakai = lain.find(function (row) { return kecil_(row.Username) === kecil_(username); });
        if (dipakai) return { success: false, message: 'Akun ini sudah dihubungkan ke ' + dipakai.Nama + '.' };
      }
      const ketua = lain.find(function (row) { return row.Tingkat === TINGKAT_KETUA; });
      if (tingkat === TINGKAT_KETUA && ketua) return { success: false, message: 'Ketua Paguyuban saat ini ' + ketua.Nama + '. Ubah tingkatnya dulu.' };

      let sheet = getSheet_(SHEET_PENGURUS);
      if (!sheet) { sheet = SpreadsheetApp.getActiveSpreadsheet().insertSheet(SHEET_PENGURUS); sheet.appendRow(PENGURUS_HEADERS); sheet.setFrozenRows(1); }
      // Hak diurus lebih dulu: bila gagal, daftar tidak ikut berubah.
      let catatan = '';
      if (lama && lama.Username && kecil_(lama.Username) !== kecil_(username)) catatan += cabutHakPengurus_(session, String(lama.Username));
      if (access) catatan += beriHakPengurus_(session, username, nama + ', ' + tingkat, access);
      else if (payload.akses === null && username) catatan += cabutHakPengurus_(session, username);
      const record = { ID: lama ? id : 'P' + Utilities.getUuid().substring(0, 8), Nama: sheetText_(nama), Tingkat: tingkat, Tower: tower ? 'Tower ' + tower : '', Tim: sheetText_(tim),
        Nomor_WhatsApp: nomor, Username: sheetText_(username), DiubahOleh: sheetText_(session.username), Diubah: new Date() };
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
      if (lama) {
        const ids = sheet.getRange(1, headers.indexOf('ID') + 1, sheet.getLastRow(), 1).getValues();
        const rowNumber = ids.findIndex(function (cell, i) { return i > 0 && String(cell[0]) === id; }) + 1;
        headers.forEach(function (header, col) { if (Object.prototype.hasOwnProperty.call(record, header)) sheet.getRange(rowNumber, col + 1).setValue(record[header]); });
      } else sheet.appendRow(headers.map(function (header) { return Object.prototype.hasOwnProperty.call(record, header) ? record[header] : ''; }));
      selaraskanKetua_(session);
      invalidateAdminNotificationCaches_();
      writeAuditLog_('SIMPAN_PENGURUS', session.username, username || nama, [tingkat, record.Tower, tim].filter(Boolean).join(' · '));
      return { success: true, message: nama + ' tersimpan.' + catatan };
    });
  } catch (err) { return { success: false, message: err.message }; }
}
function hapusPengurus(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['super_admin']);
  const id = String(payload.id || '');
  return withScriptLock_(function () {
    const row = pengurusRows_().find(function (item) { return String(item.ID) === id; });
    if (!id || !row) return { success: false, message: 'Data ini sudah dihapus. Muat ulang halaman.' };
    const catatan = cabutHakPengurus_(session, String(row.Username || ''));
    scrubUserRows_(SHEET_PENGURUS, 'ID', id, null);
    selaraskanKetua_(session);
    invalidateAdminNotificationCaches_();
    writeAuditLog_('HAPUS_PENGURUS', session.username, String(row.Username || row.Nama), String(row.Tingkat));
    return { success: true, message: row.Nama + ' dihapus dari daftar.' + catatan };
  });
}

// ===================================================================
// v2.1: BERKAS KEGIATAN (KTP/KK)
// Berkas hanya diminta per kegiatan, hanya bisa dibuka pemilik dan satu petugas,
// tiap pembukaan oleh petugas dicatat, dan terhapus otomatis.
// ===================================================================
const SHEET_KEGIATAN = 'KegiatanBerkas';
const SHEET_BERKAS = 'BerkasWarga';
const KEGIATAN_HEADERS = ['ID', 'Judul', 'Tujuan', 'Tower', 'Perlu', 'BatasUnggah', 'HapusPada', 'Petugas', 'Status', 'DibuatOleh', 'Dibuat'];
const BERKAS_HEADERS = ['KegiatanID', 'Username', 'Jenis', 'FileId', 'Diunggah'];
const BERKAS_JENIS = ['KTP', 'KK'];
const BERKAS_FOLDER = 'Teras WAP - Berkas Kegiatan';
const HARI_MS = 86400000;

function lembar_(name, headers) {
  let sheet = getSheet_(name);
  if (!sheet) {
    sheet = SpreadsheetApp.getActiveSpreadsheet().insertSheet(name);
    sheet.appendRow(headers);
  }
  return sheet;
}
// Membaca tidak pernah membuat sheet: dua pembacaan serentak bisa saling bertabrakan.
function kegiatanRows_() { return getSheet_(SHEET_KEGIATAN) ? getSheetData_(SHEET_KEGIATAN) : []; }
function berkasRows_() { return getSheet_(SHEET_BERKAS) ? getSheetData_(SHEET_BERKAS) : []; }
function cariKegiatan_(id) { return kegiatanRows_().find(function (row) { return String(row.ID) === String(id); }) || null; }
function waktu_(value) { return new Date(value).getTime(); }
function tanggalIso_(value) { return value ? Utilities.formatDate(new Date(value), 'Asia/Jakarta', 'yyyy-MM-dd') : ''; }
function akhirHari_(iso) { return new Date(String(iso) + 'T23:59:59+07:00'); }
function kegiatanHidup_(row) { return row.Status !== 'Dihapus' && waktu_(row.HapusPada) > Date.now(); }
function kegiatanTerbuka_(row) { return row.Status === 'Aktif' && waktu_(row.BatasUnggah) >= Date.now(); }
// Petugas harus masih pengurus saat membuka; dicabut dari Admin berarti aksesnya ikut hilang.
function petugasSah_(session, kegiatan) {
  return kecil_(kegiatan.Petugas) === kecil_(session.username) && !!adminAccessOf_(session.username) && !isSuperAdmin_(session.username);
}

function buangFile_(fileId) {
  try {
    // Hapus permanen lewat Drive API; bila ditolak, masuk Sampah (hilang setelah 30 hari).
    const response = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId), {
      method: 'delete', headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true
    });
    if (response.getResponseCode() === 204) return true;
  } catch (err) { console.error('Hapus permanen gagal: ' + err.message); }
  try { DriveApp.getFileById(fileId).setTrashed(true); return true; }
  catch (err) { writeApplicationError_('buangFile_', err, 'sistem'); return false; }
}
// Menghapus baris BerkasWarga yang cocok beserta filenya. Baris tetap ada bila file gagal dihapus.
function dalamKunci_(callback) { return SCRIPT_LOCK_DEPTH_ > 0 ? callback() : withScriptLock_(callback); }
function hapusBerkas_(cocok, batasMs) {
  const mulai = Date.now(), selesai = {};
  let jumlah = 0;
  // File dihapus di luar kunci (tiap file satu panggilan ke Google), baris dihapus sekaligus di dalam kunci.
  berkasRows_().filter(cocok).some(function (row) {
    if (buangFile_(String(row.FileId))) { selesai[String(row.FileId)] = true; jumlah++; }
    return !!batasMs && Date.now() - mulai > batasMs;
  });
  if (!jumlah) return 0;
  dalamKunci_(function () {
    const sheet = getSheet_(SHEET_BERKAS);
    const values = sheet.getDataRange().getValues();
    const col = values[0].map(String).indexOf('FileId');
    const sisa = values.slice(1).filter(function (row) { return !selesai[String(row[col])]; });
    const dibuang = values.length - 1 - sisa.length;
    if (sisa.length) sheet.getRange(2, 1, sisa.length, values[0].length).setValues(sisa);
    if (dibuang) sheet.deleteRows(2 + sisa.length, dibuang);
  });
  return jumlah;
}
function hapusBerkasPengguna_(username) {
  return hapusBerkas_(function (row) { return kecil_(row.Username) === kecil_(username); });
}
function hapusBerkasKedaluwarsa_() {
  const habis = {};
  kegiatanRows_().forEach(function (row) { if (row.Status !== 'Dihapus' && waktu_(row.HapusPada) <= Date.now()) habis[String(row.ID)] = true; });
  if (!Object.keys(habis).length) return 0;
  const jumlah = hapusBerkas_(function (row) { return habis[String(row.KegiatanID)] === true; }, 120000);
  dalamKunci_(function () {
    const sheet = getSheet_(SHEET_KEGIATAN), sisa = {};
    berkasRows_().forEach(function (row) { sisa[String(row.KegiatanID)] = true; });
    const statusCol = ensureSheetColumn_(sheet, 'Status');
    kegiatanRows_().forEach(function (row, i) {
      if (habis[String(row.ID)] && !sisa[String(row.ID)]) sheet.getRange(i + 2, statusCol).setValue('Dihapus');
    });
  });
  return jumlah;
}

function getKegiatanBerkas(sessionToken) {
  const session = requireSession_(sessionToken, SEMUA_PERAN);
  const me = findWargaRow_(session.username);
  const tower = me ? wargaTower_(me) : '';
  const boleh = session.role === 'super_admin';
  const berkas = berkasRows_();
  const items = kegiatanRows_().filter(kegiatanHidup_).map(function (row) {
    const petugas = petugasSah_(session, row);
    const towerCocok = !!tower && (!row.Tower || normalizeTower_(row.Tower) === tower);
    const milik = berkas.filter(function (b) { return String(b.KegiatanID) === String(row.ID) && kecil_(b.Username) === kecil_(session.username); }).map(function (b) { return String(b.Jenis); });
    if (!petugas && !boleh && !milik.length && !(towerCocok && kegiatanTerbuka_(row))) return null;
    const petugasRow = findWargaRow_(row.Petugas);
    return {
      id: String(row.ID), judul: String(row.Judul), tujuan: String(row.Tujuan), tower: normalizeTower_(row.Tower),
      perlu: String(row.Perlu).split(',').map(function (v) { return v.trim(); }), batas: tanggalIso_(row.BatasUnggah), hapus: tanggalIso_(row.HapusPada),
      petugas: petugasRow && petugasRow.Nama ? String(petugasRow.Nama) : String(row.Petugas),
      terbuka: kegiatanTerbuka_(row), bisaUnggah: towerCocok && kegiatanTerbuka_(row), sayaPetugas: petugas, milik: milik
    };
  }).filter(Boolean);
  const admins = boleh ? Object.keys(getAdminAccessMapCached_()).filter(function (name) { return !isSuperAdmin_(name); }) : [];
  return { success: true, items: items, bolehBuat: boleh, petugas: admins };
}

function buatKegiatanBerkas(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['super_admin']);
  try {
    const judul = validateString_(payload.judul, 'Nama kegiatan', 3, 80);
    const tujuan = validateString_(payload.tujuan, 'Tujuan', 10, 300);
    const perlu = BERKAS_JENIS.filter(function (j) { return (payload.perlu || []).indexOf(j) >= 0; });
    if (!perlu.length) return { success: false, message: 'Pilih berkas yang diperlukan.' };
    const tower = String(payload.tower || '');
    if (tower && !normalizeTower_(tower)) return { success: false, message: 'Pilihan tower tidak valid.' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(payload.batas || ''))) return { success: false, message: 'Isi batas waktu unggah.' };
    const batas = akhirHari_(payload.batas);
    if (!(batas.getTime() > Date.now()) || batas.getTime() > Date.now() + 91 * HARI_MS) return { success: false, message: 'Batas unggah harus antara hari ini dan 90 hari ke depan.' };
    const simpan = Number(payload.simpanHari);
    if (!(simpan >= 1 && simpan <= 30 && simpan === Math.floor(simpan))) return { success: false, message: 'Berkas disimpan 1 sampai 30 hari setelah batas unggah.' };
    const petugas = kecil_(payload.petugas);
    if (!adminAccessOf_(petugas) || isSuperAdmin_(petugas)) return { success: false, message: 'Petugas harus salah satu akun pengurus.' };
    return withScriptLock_(function () {
      const id = Utilities.getUuid();
      lembar_(SHEET_KEGIATAN, KEGIATAN_HEADERS).appendRow([id, sheetText_(judul), sheetText_(tujuan), tower ? 'Tower ' + normalizeTower_(tower) : '', perlu.join(', '),
        batas, new Date(batas.getTime() + simpan * HARI_MS), sheetText_(petugas), 'Aktif', sheetText_(session.username), new Date()]);
      writeAuditLog_('BUAT_KEGIATAN_BERKAS', session.username, id, judul + ' · petugas ' + petugas);
      notifySuperChange_(session.username, 'Kegiatan berkas baru', judul + ' · petugas: ' + petugas + '.');
      queuePush_({ usernames: [petugas] }, { title: 'Anda petugas berkas', body: judul, page: 'berkas' });
      return { success: true, message: 'Kegiatan dibuat.' };
    });
  } catch (err) { return { success: false, message: err.message }; }
}

function tutupKegiatanBerkas(payload) {
  const session = requireSession_(payload && payload.sessionToken, ['super_admin']);
  const id = String(payload.id || '');
  // Ditandai habis dulu: sejak saat itu tidak ada yang bisa membuka berkasnya, lalu file dihapus.
  const ada = withScriptLock_(function () {
    const index = kegiatanRows_().findIndex(function (row) { return String(row.ID) === id; });
    if (index < 0) return false;
    const sheet = getSheet_(SHEET_KEGIATAN);
    sheet.getRange(index + 2, ensureSheetColumn_(sheet, 'HapusPada')).setValue(new Date());
    return true;
  });
  if (!ada) return { success: false, message: 'Kegiatan tidak ditemukan.' };
  hapusBerkasKedaluwarsa_();
  const sisa = berkasRows_().filter(function (row) { return String(row.KegiatanID) === id; }).length;
  writeAuditLog_('TUTUP_KEGIATAN_BERKAS', session.username, id, sisa ? sisa + ' berkas belum terhapus' : 'berkas dihapus');
  return { success: true, message: sisa ? 'Kegiatan ditutup. ' + sisa + ' berkas sisanya dihapus otomatis malam ini dan sudah tidak bisa dibuka.' : 'Kegiatan ditutup dan berkasnya dihapus.' };
}

function periksaUnggah_(session, id, jenis) {
  const kegiatan = cariKegiatan_(id);
  if (!kegiatan || !kegiatanHidup_(kegiatan) || !kegiatanTerbuka_(kegiatan)) throw new Error('Kegiatan ini sudah ditutup.');
  const me = findWargaRow_(session.username);
  if (!me || !isProfileCompleteValue_(me.ProfileComplete)) throw new Error('Lengkapi Profil dulu.');
  if (kegiatan.Tower && normalizeTower_(kegiatan.Tower) !== wargaTower_(me)) throw new Error('Kegiatan ini untuk ' + kegiatan.Tower + '.');
  if (String(kegiatan.Perlu).split(', ').indexOf(jenis) < 0) throw new Error('Berkas ini tidak diminta.');
  return kegiatan;
}
function unggahBerkas(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  let fileId = '';
  try {
    if (payload.setuju !== true) return { success: false, message: 'Centang persetujuan dulu.' };
    validateFilePayload_(payload.file, true);
    const jenis = String(payload.jenis || '');
    periksaUnggah_(session, payload.id, jenis);
    const ext = { 'image/png': '.png', 'image/webp': '.webp' }[String(payload.file.mimeType).toLowerCase()] || '.jpg';
    // Unggah ke Drive di luar kunci: butuh beberapa detik dan tidak boleh menahan warga lain.
    fileId = getManagedDriveFolder_(BERKAS_FOLDER).createFile(Utilities.newBlob(Utilities.base64Decode(payload.file.base64), payload.file.mimeType, Utilities.getUuid() + ext)).getId();
    const lama = {};
    const kegiatan = withScriptLock_(function () {
      const row = periksaUnggah_(session, payload.id, jenis);
      const sheet = lembar_(SHEET_BERKAS, BERKAS_HEADERS);
      berkasRows_().forEach(function (b) { if (String(b.KegiatanID) === String(row.ID) && kecil_(b.Username) === kecil_(session.username) && b.Jenis === jenis) lama[String(b.FileId)] = true; });
      sheet.appendRow([String(row.ID), sheetText_(session.username), jenis, sheetText_(fileId), new Date()]);
      writeAuditLog_('UNGGAH_BERKAS', session.username, row.ID, jenis);
      return row;
    });
    fileId = '';
    if (Object.keys(lama).length) hapusBerkas_(function (b) { return lama[String(b.FileId)] === true; });
    return { success: true, message: jenis + ' tersimpan. Terhapus otomatis ' + tanggalIso_(kegiatan.HapusPada) + '.' };
  } catch (err) {
    if (fileId) buangFile_(fileId);
    return { success: false, message: err.message };
  }
}

function hapusBerkasSaya(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  return withScriptLock_(function () {
    const n = hapusBerkas_(function (row) { return String(row.KegiatanID) === String(payload.id) && kecil_(row.Username) === kecil_(session.username); });
    writeAuditLog_('HAPUS_BERKAS_SENDIRI', session.username, payload.id, String(n));
    return { success: n > 0, message: n > 0 ? 'Berkas Anda sudah dihapus.' : 'Tidak ada berkas untuk dihapus.' };
  });
}

function getPesertaBerkas(sessionToken, id) {
  const session = requireSession_(sessionToken, SEMUA_PERAN);
  const kegiatan = cariKegiatan_(id);
  if (!kegiatan || !kegiatanHidup_(kegiatan) || !petugasSah_(session, kegiatan)) return { success: false, message: 'Hanya petugas kegiatan ini yang bisa melihat.' };
  const warga = getSheetData_(SHEET_WARGA);
  const peserta = {};
  berkasRows_().filter(function (row) { return String(row.KegiatanID) === String(id); }).forEach(function (row) {
    const key = kecil_(row.Username);
    if (!peserta[key]) peserta[key] = Object.assign(ringkasHunian_(cariWarga_(warga, key) || { Username: row.Username }), { jenis: [] });
    peserta[key].jenis.push(String(row.Jenis));
  });
  return { success: true, peserta: Object.keys(peserta).map(function (key) { return peserta[key]; }) };
}

function lihatBerkas(payload) {
  const session = requireSession_(payload && payload.sessionToken, SEMUA_PERAN);
  const username = kecil_(payload.username) || kecil_(session.username);
  const kegiatan = cariKegiatan_(payload.id);
  const milikSendiri = username === kecil_(session.username);
  if (!kegiatan || !kegiatanHidup_(kegiatan) || (!milikSendiri && !petugasSah_(session, kegiatan))) return { success: false, message: 'Anda tidak memiliki akses ke berkas ini.' };
  const row = berkasRows_().find(function (b) { return String(b.KegiatanID) === String(kegiatan.ID) && kecil_(b.Username) === username && b.Jenis === payload.jenis; });
  if (!row) return { success: false, message: 'Berkas tidak ditemukan.' };
  const blob = DriveApp.getFileById(String(row.FileId)).getBlob();
  if (!milikSendiri) {
    withScriptLock_(function () {
      writeAuditLog_('LIHAT_BERKAS', session.username, row.Username, kegiatan.ID + ' ' + row.Jenis);
      queuePush_({ usernames: [String(row.Username)] }, { title: 'Berkas Anda dibuka', body: row.Jenis + ' Anda dibuka petugas untuk ' + kegiatan.Judul + '.', page: 'berkas' });
    });
  }
  return { success: true, mimeType: String(blob.getContentType()), base64: Utilities.base64Encode(blob.getBytes()) };
}

// ===================================================================
// v2.1: PINDAH KE EMAIL BARU
// -------------------------------------------------------------------
// Dijalankan dari menu "Teras WAP" di spreadsheet (peramban komputer):
//   Akun lama: 1. Siapkan pindah (isi email baru). Aplikasi dibekukan sebentar.
//   Akun baru: buka spreadsheet yang dibagikan, File > Buat salinan, lalu di salinan
//              2. Terima pindahan. Kemudian Terapkan > Deployment baru (Aplikasi web).
//   Akun lama: 3. Selesaikan pindah (tempel alamat web app baru).
// Sesudah langkah 3 server lama hanya meneruskan permintaan, jadi aplikasi yang sudah terpasang
// tetap jalan tanpa pasang ulang, dan aplikasi versi 2.1 ke atas langsung beralih sendiri.
// PIN dan sesi tetap berlaku karena kunci rahasianya ikut dipindahkan. Kunci itu lewat satu file
// Drive yang hanya dibagikan ke email baru dan dihapus begitu langkah 3 selesai atau dibatalkan.
// Langkah 3 hanya diterima bila server baru membuktikan memegang kunci yang sama.
// ===================================================================
const PESAN_BEKU = 'Data Teras WAP sedang dipindahkan ke akun pengurus. Coba lagi beberapa menit lagi.';
const SHEET_PINDAHAN = 'Pindahan';
const SHEET_PETA_FOTO = 'PetaFoto';
const CADANGAN_FOLDER = 'Teras WAP - Cadangan';
const LOG_SHEETS = ['AuditLog', 'ErrorLog', 'LogNotifikasi'];
const URL_WEBAPP_POLA = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/;
const FOTO_POLA = /(https:\/\/(?:drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)|lh3\.googleusercontent\.com\/d\/))([-\w]{20,})/g;
const FOTO_BUDGET_MS = 240000;
const FOTO_HANDLER = 'lanjutkanPindahanFoto';
const BEKU_MAKS_MS = 20 * 3600000;

function propsScript_() { return PropertiesService.getScriptProperties(); }
function statusPindah_() { return propsScript_().getProperty('PINDAH_STATUS') || ''; }
function tolakBilaPindah_() { if (statusPindah_()) throw galatAkses_(PESAN_BEKU); }
function halamanPindah_() {
  const url = statusPindah_() === 'pindah' ? propsScript_().getProperty('PINDAH_URL') : '';
  return HtmlService.createHtmlOutput('<meta name="viewport" content="width=device-width, initial-scale=1"><div style="font:16px/1.5 sans-serif;padding:32px">' +
    (URL_WEBAPP_POLA.test(url || '') ? '<p>Teras WAP sudah pindah alamat.</p><p><a target="_top" href="' + url + '">Buka Teras WAP</a></p>' : '<p>' + PESAN_BEKU + '</p>') + '</div>').setTitle('Teras WAP');
}
function teruskanKeServerBaru_(body) {
  const url = propsScript_().getProperty('PINDAH_URL');
  try {
    const response = UrlFetchApp.fetch(url, { method: 'post', contentType: 'text/plain;charset=utf-8', payload: body, muteHttpExceptions: true, followRedirects: true });
    const answer = JSON.parse(response.getContentText());
    answer.pindahKe = url; // aplikasi versi baru menyimpan alamat ini dan tidak lewat sini lagi
    return jsonOutput_(answer);
  } catch (err) {
    console.error('Penerusan gagal: ' + err.message);
    return jsonOutput_({ ok: false, error: 'Server tidak dapat dihubungi. Coba lagi beberapa saat lagi.' });
  }
}

function emailSaya_() { return kecil_(Session.getEffectiveUser().getEmail()); }
function berkasSpreadsheet_() { return DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId()); }
// Untuk menu spreadsheet. getUi() gagal bila dipanggil dari web app, jadi fungsi menu tidak bisa dipanggil warga.
// Email pengguna aktif tidak dipakai karena bisa kosong saat dijalankan dari menu.
function pastikanPemilik_(name) {
  try { SpreadsheetApp.getUi(); } catch (err) {
    writeAuditLog_('PANGGILAN_DITOLAK', 'anonim', name, 'Fungsi menu dipanggil dari luar spreadsheet');
    throw new Error('Jalankan dari menu Teras WAP di spreadsheet.');
  }
  // Izin Google bisa dicentang sebagian. Ini memunculkan lagi jendela izin bila ada yang belum diberikan.
  if (ScriptApp.requireAllScopes) ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  const file = berkasSpreadsheet_();
  if (milikSendiri_(file)) return;
  let saya = '', pemilik = '', galat = '';
  try { saya = Session.getEffectiveUser().getEmail(); } catch (err) { galat = err.message; }
  try { pemilik = file.getOwner().getEmail(); } catch (err) { galat = galat || err.message; }
  throw new Error('Hanya pemilik spreadsheet ini yang bisa menjalankannya. Akun terbaca: ' + (saya || '(kosong)') + '. Pemilik terbaca: ' + (pemilik || '(kosong)') + '.' + (galat ? ' Galat: ' + galat : ''));
}
function sidikSheet_(sheet) {
  const values = sheet.getDataRange().getValues();
  const text = JSON.stringify(values.map(function (row) { return row.map(function (cell) { return cell instanceof Date ? 'T' + cell.getTime() : cell; }); }));
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return { baris: sheet.getLastRow(), sidik: bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('') };
}
function sidikData_(ss) {
  const result = {};
  ss.getSheets().forEach(function (sheet) { const name = sheet.getName(); if (name !== SHEET_PINDAHAN && name !== SHEET_PETA_FOTO) result[name] = sidikSheet_(sheet); });
  return result;
}
function bandingkanSidik_(asal, hasil) {
  const masalah = [];
  Object.keys(asal).forEach(function (name) {
    if (!hasil[name]) masalah.push(name + ': tidak ada');
    else if (LOG_SHEETS.indexOf(name) >= 0) { if (hasil[name].baris < asal[name].baris) masalah.push(name + ': baris berkurang'); }
    else if (hasil[name].sidik !== asal[name].sidik) masalah.push(name + ': isi berbeda (' + asal[name].baris + ' baris menjadi ' + hasil[name].baris + ')');
  });
  return masalah;
}

// Salinan penuh spreadsheet di folder pribadi, lalu dicocokkan isinya dengan yang asli.
function cadangkanData_() {
  if (!statusPindah_()) rapikanPinTersimpan_(); // supaya salinan tidak pernah memuat PIN yang bisa dibaca
  SpreadsheetApp.flush();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const folder = getManagedDriveFolder_(CADANGAN_FOLDER);
  const name = 'Cadangan Teras WAP ' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH.mm');
  const asal = sidikData_(ss);
  const file = berkasSpreadsheet_().makeCopy(name, folder);
  const masalah = bandingkanSidik_(asal, sidikData_(SpreadsheetApp.openById(file.getId())));
  if (masalah.length) throw new Error('Cadangan dibuat tetapi isinya belum sama: ' + masalah.join('; ') + '. Jalankan lagi.');
  return { nama: name, id: file.getId(), sheet: Object.keys(asal).length, baris: Object.keys(asal).reduce(function (n, key) { return n + asal[key].baris; }, 0) };
}

function siapkanPindah_(emailInput) {
  const email = kecil_(emailInput), props = propsScript_();
  if (!/^[^\s@"'<>]+@[^\s@"'<>]+\.[a-z]{2,}$/.test(email)) throw new Error('Alamat email tidak valid.');
  if (email === emailSaya_()) throw new Error('Email baru sama dengan email yang sekarang.');
  if (statusPindah_()) throw new Error('Pindahan sudah berjalan. Batalkan dulu bila ingin mengulang.');
  if (!props.getProperty(PROP_SUPER_ADMIN_PIN_HASH)) throw new Error('Ini salinan atau cadangan, bukan spreadsheet yang dipakai aplikasi.');
  if (berkasRows_().length) throw new Error('Masih ada foto KTP/KK warga. Tutup dulu semua kegiatan berkas supaya foto itu tidak ikut tersalin.');
  getPinHashPepper_();
  const cadangan = cadangkanData_();
  writeAuditLog_('SIAPKAN_PINDAH', emailSaya_(), email, cadangan.nama);
  // Dibekukan di dalam kunci: menunggu tulisan yang sedang berjalan, lalu menolak yang baru.
  withScriptLock_(function () { props.setProperty('PINDAH_STATUS', 'beku'); props.setProperty('PINDAH_MULAI', String(Date.now())); props.setProperty('PINDAH_EMAIL', email); });
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const rahasia = props.getProperties();
    Object.keys(rahasia).forEach(function (key) { if (/^(PINDAH_|FOLDER_)/.test(key)) delete rahasia[key]; });
    const paket = DriveApp.createFile('Teras WAP - paket pindahan (jangan dibagikan)', JSON.stringify({ versi: 1, asal: ss.getId(), email: email, props: rahasia, sidik: sidikData_(ss) }), 'application/json');
    props.setProperty('PINDAH_PAKET', paket.getId());
    let sheet = ss.getSheetByName(SHEET_PINDAHAN);
    if (!sheet) sheet = ss.insertSheet(SHEET_PINDAHAN);
    sheet.getRange(1, 1, 2, 2).setValues([['Paket', 'Asal'], [paket.getId(), ss.getId()]]);
    try { sheet.hideSheet(); } catch (ignore) {}
    paket.addViewer(email);
    berkasSpreadsheet_().addViewer(email);
    folderFoto_().forEach(function (folder) { folder.addViewer(email); });
    return { email: email, cadangan: cadangan, url: 'https://docs.google.com/spreadsheets/d/' + ss.getId() + '/copy' };
  } catch (err) { bersihkanPindahan_(true); throw err; }
}
function folderFoto_() {
  return Object.keys(DRIVE_FOLDER_PROPERTY_BY_NAME).filter(function (name) { return name !== BERKAS_FOLDER && name !== CADANGAN_FOLDER; })
    .map(function (name) { return propsScript_().getProperty(DRIVE_FOLDER_PROPERTY_BY_NAME[name]); }).filter(Boolean)
    .map(function (id) { try { return DriveApp.getFolderById(id); } catch (err) { return null; } }).filter(Boolean);
}
// Menghapus paket rahasia dan mencabut akses email baru dari data lama.
function bersihkanPindahan_(cairkan) {
  const props = propsScript_(), email = props.getProperty('PINDAH_EMAIL'), paket = props.getProperty('PINDAH_PAKET');
  const gagal = [];
  const coba = function (label, action) { try { action(); } catch (err) { gagal.push(label + ': ' + err.message); } };
  if (paket) {
    coba('akses paket', function () { DriveApp.getFileById(paket).removeViewer(email); });
    if (buangFile_(paket)) props.deleteProperty('PINDAH_PAKET'); else gagal.push('paket belum terhapus');
  }
  if (email) {
    coba('akses spreadsheet', function () { berkasSpreadsheet_().removeViewer(email); });
    folderFoto_().forEach(function (folder) { coba('akses folder foto', function () { folder.removeViewer(email); }); });
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet(), sheet = ss.getSheetByName(SHEET_PINDAHAN);
  if (sheet) coba('sheet Pindahan', function () { ss.deleteSheet(sheet); });
  if (cairkan) ['PINDAH_STATUS', 'PINDAH_MULAI', 'PINDAH_URL'].forEach(function (key) { props.deleteProperty(key); });
  return gagal;
}
function batalkanPindah_() {
  const status = statusPindah_();
  if (!status) throw new Error('Tidak ada pindahan yang berjalan.');
  if (status === 'pindah') throw new Error('Pindahan sudah selesai. Data baru warga sudah masuk ke akun baru, jadi tidak bisa dibatalkan dari sini.');
  const gagal = bersihkanPindahan_(true);
  writeAuditLog_('BATALKAN_PINDAH', emailSaya_(), propsScript_().getProperty('PINDAH_EMAIL'), gagal.join('; '));
  return gagal;
}
// Pemicu harian: bekuan yang terlupa dicairkan, paket rahasia yang belum terhapus dicoba lagi.
function urusPindahanTertunda_() {
  const props = propsScript_();
  if (statusPindah_() === 'beku' && Date.now() - Number(props.getProperty('PINDAH_MULAI') || 0) > BEKU_MAKS_MS) { batalkanPindah_(); return { pindahan: 'dibatalkan otomatis' }; }
  if (statusPindah_() === 'pindah' && props.getProperty('PINDAH_PAKET')) bersihkanPindahan_(false);
  return { pindahan: statusPindah_() };
}

// --- Akun baru ---
function terimaPindah_(e) {
  const ss = SpreadsheetApp.getActiveSpreadsheet(), props = propsScript_();
  if (props.getProperty('TERIMA_STATUS') === 'foto') return salinFoto_(e);
  const info = ss.getSheetByName(SHEET_PINDAHAN);
  if (!info) throw new Error('Spreadsheet ini bukan salinan pindahan, atau pindahannya sudah selesai.');
  const values = info.getRange(2, 1, 1, 2).getValues()[0];
  if (String(values[1]) === ss.getId()) throw new Error('Ini masih spreadsheet lama. Buat salinannya dulu dari akun baru.');
  let paket;
  try { paket = JSON.parse(DriveApp.getFileById(String(values[0])).getBlob().getDataAsString()); }
  catch (err) { throw new Error('Paket pindahan tidak bisa dibuka. Pastikan Anda masuk dengan email yang dituju dan pindahannya belum dibatalkan.'); }
  if (paket.versi !== 1 || paket.asal !== String(values[1]) || kecil_(paket.email) !== emailSaya_()) throw new Error('Paket pindahan ini bukan untuk akun Anda.');
  const masalah = bandingkanSidik_(paket.sidik, sidikData_(ss));
  if (masalah.length) throw new Error('Isi salinan tidak sama dengan aslinya: ' + masalah.join('; ') + '. Hapus salinan ini lalu buat lagi.');
  // Folder dibuat baru, supaya folder lama yang dibagikan tidak ikut terpakai.
  Object.keys(DRIVE_FOLDER_PROPERTY_BY_NAME).forEach(function (name) { props.setProperty(DRIVE_FOLDER_PROPERTY_BY_NAME[name], DriveApp.createFolder(name).getId()); });
  props.setProperties(paket.props);
  props.setProperty('TERIMA_STATUS', 'foto');
  ss.deleteSheet(info);
  return salinFoto_(e);
}
function salinFoto_(e) {
  const ss = SpreadsheetApp.getActiveSpreadsheet(), mulai = Date.now(), peta = {};
  let petaSheet = ss.getSheetByName(SHEET_PETA_FOTO);
  if (!petaSheet) { petaSheet = ss.insertSheet(SHEET_PETA_FOTO); petaSheet.appendRow(['Lama', 'Baru']); try { petaSheet.hideSheet(); } catch (ignore) {} }
  petaSheet.getDataRange().getValues().slice(1).forEach(function (row) { peta[String(row[0])] = String(row[1]); });
  const milikBaru = {};
  Object.keys(peta).forEach(function (id) { milikBaru[peta[id]] = true; });
  let habisWaktu = false;
  ss.getSheets().forEach(function (sheet) {
    const name = sheet.getName();
    if (habisWaktu || name === SHEET_PETA_FOTO || LOG_SHEETS.indexOf(name) >= 0) return;
    const values = sheet.getDataRange().getValues();
    values.forEach(function (row, r) {
      row.forEach(function (cell, c) {
        if (habisWaktu || typeof cell !== 'string' || cell.indexOf('https://') < 0) return;
        let berubah = false;
        const teks = cell.replace(FOTO_POLA, function (all, awalan, id) {
          if (milikBaru[id]) return all;
          if (peta[id] === undefined) {
            if (Date.now() - mulai > FOTO_BUDGET_MS) { habisWaktu = true; return all; }
            peta[id] = salinSatuFoto_(id);
            if (peta[id]) milikBaru[peta[id]] = true;
            petaSheet.appendRow([sheetText_(id), sheetText_(peta[id])]);
          }
          if (!peta[id]) return all;
          berubah = true;
          return awalan + peta[id];
        });
        if (berubah) sheet.getRange(r + 1, c + 1).setValue(teks);
      });
    });
  });
  const ids = Object.keys(peta), gagal = ids.filter(function (id) { return !peta[id]; }).length;
  const hapusPemicuFoto = function () { ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === FOTO_HANDLER) ScriptApp.deleteTrigger(t); }); };
  if (habisWaktu) {
    hapusPemicuFoto();
    ScriptApp.newTrigger(FOTO_HANDLER).timeBased().after(60000).create();
    return { selesai: false, foto: ids.length, gagal: gagal };
  }
  propsScript_().setProperty('TERIMA_STATUS', 'siap');
  propsScript_().setProperty('TERIMA_FOTO_GAGAL', String(gagal));
  aktifkanOtomatisasiTT2(e);
  hapusPemicuFoto(); // terakhir: identitas pemicu ini dipakai pemeriksaan di atas
  return { selesai: true, foto: ids.length, gagal: gagal };
}
// Hanya foto di folder aplikasi yang disalin. Tautan Drive lain (misalnya yang ditulis warga di aspirasi)
// dibiarkan apa adanya, dan hanya banner serta latar yang dibuka untuk umum.
function salinSatuFoto_(id) {
  try {
    const asal = DriveApp.getFileById(id), induk = asal.getParents();
    const nama = induk.hasNext() ? induk.next().getName() : '';
    if (!DRIVE_FOLDER_PROPERTY_BY_NAME[nama]) return id;
    const baru = asal.makeCopy(asal.getName(), getManagedDriveFolder_(nama));
    if (/Banners|Background/.test(nama)) baru.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return baru.getId();
  } catch (err) { console.error('Foto ' + id + ' tidak tersalin: ' + err.message); return ''; }
}
function lanjutkanPindahanFoto(e) {
  requireTrustedBackgroundCall_(e, FOTO_HANDLER);
  if (propsScript_().getProperty('TERIMA_STATUS') === 'foto') salinFoto_(e);
}

// Bukti bahwa server ini memegang kunci yang sama, tanpa membocorkan kuncinya.
function buktiPindahan_(nonce) {
  return Utilities.computeHmacSha256Signature('pindahan:' + nonce, getPinHashPepper_(), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function cekPindahan(nonce) {
  if (!/^[0-9a-f-]{36}$/.test(String(nonce || ''))) throw new Error('Permintaan tidak valid.');
  return { siap: !statusPindah_() && propsScript_().getProperty('TERIMA_STATUS') === 'siap', bukti: buktiPindahan_(String(nonce)) };
}

// --- Akun lama, langkah terakhir ---
function selesaikanPindah_(urlInput) {
  const url = String(urlInput || '').trim(), props = propsScript_();
  if (statusPindah_() !== 'beku') throw new Error(statusPindah_() ? 'Pindahan sudah selesai.' : 'Jalankan dulu "Siapkan pindah".');
  if (!URL_WEBAPP_POLA.test(url)) throw new Error('Alamat harus berbentuk https://script.google.com/macros/s/…/exec');
  const nonce = Utilities.getUuid();
  let jawaban;
  try { jawaban = JSON.parse(UrlFetchApp.fetch(url, { method: 'post', contentType: 'text/plain;charset=utf-8', payload: JSON.stringify({ fn: 'cekPindahan', args: [nonce] }), muteHttpExceptions: true }).getContentText()).result; }
  catch (err) { jawaban = null; }
  if (!jawaban || !jawaban.bukti) throw new Error('Server baru belum menjawab. Pastikan deployment-nya "Jalankan sebagai: Saya" dan akses "Siapa saja".');
  if (jawaban.bukti !== buktiPindahan_(nonce)) throw new Error('Alamat itu bukan server Teras WAP yang menerima pindahan ini.');
  if (jawaban.siap !== true) throw new Error('Server baru belum selesai menyalin foto. Tunggu beberapa menit lalu ulangi.');
  props.setProperty('PINDAH_URL', url);
  props.setProperty('PINDAH_STATUS', 'pindah');
  const gagal = bersihkanPindahan_(false);
  return { url: url, gagal: gagal };
}

// --- Menu di spreadsheet ---
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Teras WAP')
    .addItem('Cadangkan data', 'menuCadangkan').addSeparator()
    .addItem('1. Siapkan pindah (akun lama)', 'menuSiapkanPindah')
    .addItem('2. Terima pindahan (akun baru)', 'menuTerimaPindah')
    .addItem('3. Selesaikan pindah (akun lama)', 'menuSelesaikanPindah').addSeparator()
    .addItem('Batalkan pindah', 'menuBatalkanPindah').addToUi();
}
function jalankanMenu_(action) {
  const ui = SpreadsheetApp.getUi();
  try { const pesan = action(ui); if (pesan) ui.alert('Teras WAP', pesan, ui.ButtonSet.OK); }
  catch (err) { ui.alert('Belum berhasil', err.message, ui.ButtonSet.OK); }
}
function tanyaMenu_(ui, pertanyaan) {
  const jawab = ui.prompt('Teras WAP', pertanyaan, ui.ButtonSet.OK_CANCEL);
  return jawab.getSelectedButton() === ui.Button.OK ? String(jawab.getResponseText()).trim() : '';
}
function menuCadangkan() {
  pastikanPemilik_('menuCadangkan');
  jalankanMenu_(function () { const r = cadangkanData_(); return r.nama + ' tersimpan di folder "' + CADANGAN_FOLDER + '". Isinya sudah dicocokkan: ' + r.sheet + ' sheet, ' + r.baris + ' baris.'; });
}
function menuSiapkanPindah() {
  pastikanPemilik_('menuSiapkanPindah');
  jalankanMenu_(function (ui) {
    const email = tanyaMenu_(ui, 'Email paguyuban yang akan memegang data. Periksa ejaannya: email ini menerima seluruh data warga. Aplikasi berhenti sebentar sampai langkah 3 selesai.');
    if (!email) return '';
    const r = siapkanPindah_(email);
    return 'Siap. Masuk sebagai ' + r.email + ', buka ' + r.url + ' lalu pilih "Buat salinan". Di salinan itu jalankan menu Teras WAP > 2. Terima pindahan.';
  });
}
function menuTerimaPindah() {
  pastikanPemilik_('menuTerimaPindah');
  jalankanMenu_(function () {
    const r = terimaPindah_(null);
    if (!r.selesai) return r.foto + ' foto tersalin. Sisanya dilanjutkan otomatis, tidak perlu ditunggu di sini.';
    return 'Data cocok dan ' + (r.foto - r.gagal) + ' foto tersalin' + (r.gagal ? ' (' + r.gagal + ' foto tidak bisa dibuka)' : '') + '. Lanjut: Ekstensi > Apps Script > Terapkan > Deployment baru > Aplikasi web, jalankan sebagai Saya, akses Siapa saja. Kirim alamat /exec ke akun lama untuk langkah 3.';
  });
}
function menuSelesaikanPindah() {
  pastikanPemilik_('menuSelesaikanPindah');
  jalankanMenu_(function (ui) {
    const url = tanyaMenu_(ui, 'Tempel alamat web app baru (berakhiran /exec).');
    if (!url) return '';
    const r = selesaikanPindah_(url);
    return 'Pindahan selesai. Warga sudah memakai server baru.' + (r.gagal.length ? ' Perlu diperiksa: ' + r.gagal.join('; ') : '') + ' Jangan hapus deployment lama: aplikasi versi lama masih lewat sini.';
  });
}
function menuBatalkanPindah() {
  pastikanPemilik_('menuBatalkanPindah');
  jalankanMenu_(function () { const gagal = batalkanPindah_(); return 'Pindahan dibatalkan. Aplikasi kembali jalan di akun ini.' + (gagal.length ? ' Perlu diperiksa: ' + gagal.join('; ') : ''); });
}
