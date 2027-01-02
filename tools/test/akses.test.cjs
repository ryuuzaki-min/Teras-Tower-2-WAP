// Uji v25: Tower 1-3, dua Super Admin, dan hak Admin per bidang/kategori/tower.
// Jalankan: node tools/test/akses.test.cjs
'use strict';
const path = require('path'), fs = require('fs'), assert = require('assert');
const { createContext, FORMULA_HITS } = require('./gas-mock.cjs');
const CODE = path.join(__dirname, '..', '..', 'gas', 'Code.gs');
const PIN = '481926';
const WARGA = ['Username', 'PIN', 'Nama', 'Nomor_WhatsApp', 'Status_Wisma', 'Lantai', 'Unit', 'Role', 'ProfileComplete', 'Tower'];
const DATA = ['ID', 'Timestamp', 'Username', 'Email_Pengisi', 'Nama', 'Status_Wisma', 'Lantai', 'Unit', 'Nomor_WhatsApp', 'Jenis_Aspirasi', 'Kategori', 'Detail_Aspirasi', 'Sudah_Ditindaklanjuti', 'StatusAspirasi', 'Tower', 'Lokasi_Tower'];
const START = Date.UTC(2027, 0, 2, 3, 0, 0);
const TOK = function (n) { return n + 'abcdefghijklmnopqrstuvwxyz0123456789'; };
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ✓ ' + name); }

const asp = function (id, owner, kategori, tower, place) { return [id, new Date(START - 3600000), owner, owner, 'Nama ' + owner, 'Penghuni BAST', '05', '0501', '628123456789', 'Pengaduan', kategori, 'Rincian rahasia ' + id, 'Belum', 'Baru', tower, place]; };
function env(admins) {
  const e = createContext({ codePath: CODE, now: START, http: function () { return { code: 200, body: '{}' }; }, sheets: {
    WargaBaru: [WARGA,
      ['lama', PIN, 'Warga Lama', '628111111111', 'Penghuni BAST', '20', '2001', 'user', 'true', ''],
      ['satu', PIN, 'Warga Satu', '628222222222', 'Penghuni BAST', '05', '0501', 'user', 'true', 'Tower 1'],
      ['tiga', PIN, 'Warga Tiga', '628333333333', 'Penghuni BAST', '16', '1645', 'user', 'true', 'Tower 3'],
      ['baru', PIN, '', '', '', '', '', 'user', 'false', '']],
    Admins: [['Username', 'PIN', 'Keterangan', 'Peran', 'Hak', 'AksesKategori', 'AksesTower']].concat(admins || []),
    SystemConfig: [['KEY', 'VALUE']], AppInfo: [['Deskripsi', 'Penutup'], ['Selamat datang di Teras Tower 2', 'y']],
    RefData: [['Status_Wisma', 'Kategori'], ['Penghuni BAST', 'Keamanan'], ['Pengunjung', 'Kebersihan']],
    Kepuasan: [['TimeStamp', 'Username', 'Kategori', 'Skor', 'Komentar'], [new Date(START), 'satu', 'Paguyuban', 80, 'ok']],
    NomorPenting: [['Nama', 'Nomor', 'Kategori'], ['Pos', '021', 'Keamanan']], NomorDarurat: [['Kategori', 'Nama', 'Nomor'], ['Umum', 'Damkar', '113']],
    'Data Aspirasi': [DATA, asp('A1', 'lama', 'Keamanan', '', ''), asp('A2', 'satu', 'Keamanan', 'Tower 1', 'Tower 1'), asp('A3', 'satu', 'Kebersihan', 'Tower 1', 'Tower 1'),
      asp('A4', 'tiga', 'Keamanan', 'Tower 3', 'Bersama')],
    ResetPinRequests: [['RequestID', 'Timestamp', 'Username', 'Nama', 'Status', 'ProcessedAt', 'ProcessedBy'], ['r1', new Date(START), 'satu', 'x', 'Menunggu', '', ''], ['r2', new Date(START), 'lama', 'x', 'Menunggu', '', ''], ['r3', new Date(START), 'ketua', 'x', 'Menunggu', '', '']]
  } });
  e.props.SUPER_ADMIN_USERNAME = 'teknisi'; e.props.SUPER_ADMIN_PIN_HASH = e.ctx.makePinHash_(PIN);
  e.login = function (u) { const r = e.ctx.loginWithPin({ username: u, pin: PIN, remember: true }); assert.ok(r.success, u + ': ' + r.message); return r.user.sessionToken; };
  e.user = function (u) { return e.ctx.loginWithPin({ username: u, pin: PIN, remember: false }).user; };
  return e;
}
const KETUA = ['ketua', PIN, 'Ketua', 'Super Admin', '', '', ''];
const AMAN1 = ['aman1', PIN, 'Keamanan T1', 'Admin', 'aspirasi', 'Keamanan', 'Tower 1'];
const DATA3 = ['data3', PIN, 'Data T3', 'Admin', 'warga', '', 'Tower 3'];
const LAMA = ['adminlama', PIN, 'Admin Lama', '', '', '', ''];
const ids = function (r) { return Array.from(r.data).map(function (x) { return x.id; }).sort().join(); };
const names = function (r) { return Array.from(r.data).map(function (x) { return x.Username; }).sort().join(); };
console.log('Hak akses v25');

test('lantai per tower; anggota lama tetap Tower 2 tanpa daftar ulang', function () {
  const e = env(), n = e.ctx.normalizeFloorUnit8O_;
  assert.ok(n('16', '1645', 'Penghuni BAST', '1').ok); assert.ok(!n('17', '1701', 'Penghuni BAST', '1').ok); assert.ok(!n('17', '1701', 'Penghuni BAST', 'Tower 3').ok);
  assert.ok(n('24', '2445', 'Penghuni BAST', '2').ok); assert.ok(!n('25', '2501', 'Penghuni BAST', '2').ok); assert.ok(!n('02', '0201', 'Penghuni BAST', '1').ok); assert.ok(!n('05', '0546', 'Penghuni BAST', '1').ok);
  assert.strictEqual(e.user('lama').tower, '2'); assert.strictEqual(e.user('tiga').tower, '3'); assert.strictEqual(e.user('baru').tower, '');
  const rep = e.ctx.fillLegacyTower_();
  assert.strictEqual(rep.warga, 1); assert.strictEqual(rep.aspirasi, 1);
  const W = e.sheets.WargaBaru.data; assert.strictEqual(W[1][9], 'Tower 2'); assert.strictEqual(W[2][9], 'Tower 1'); assert.strictEqual(W[4][9], '');
  assert.strictEqual(e.ctx.fillLegacyTower_().warga, 0, 'aman diulang');
});

test('profil: tower tersimpan, batas lantai dipaksa server, aplikasi lama tanpa tower tetap jalan', function () {
  const e = env(), t = e.login('satu');
  const base = { sessionToken: t, nama: 'Warga Satu', nomorWhatsApp: '08222222222', statusWisma: 'Penghuni BAST' };
  assert.strictEqual(e.ctx.updateProfile(Object.assign({}, base, { tower: '3', lantai: '20', unit: '2001' })).success, false);
  assert.strictEqual(e.ctx.updateProfile(Object.assign({}, base, { tower: '9', lantai: '05', unit: '0501' })).success, false);
  assert.strictEqual(e.ctx.updateProfile(Object.assign({}, base, { tower: '3', lantai: '10', unit: '1002' })).success, true);
  assert.strictEqual(e.sheets.WargaBaru.data[2][9], 'Tower 3');
  assert.strictEqual(e.ctx.updateProfile(Object.assign({}, base, { lantai: '11', unit: '1102' })).success, true);
  assert.strictEqual(e.sheets.WargaBaru.data[2][9], 'Tower 3', 'tower tidak hilang oleh aplikasi lama');
});

test('aspirasi mencatat tower pelapor dan tower masalah', function () {
  const e = env(), t = e.login('satu');
  const base = { sessionToken: t, jenisAspirasi: 'Masukan', kategori: 'Keamanan', detailAspirasi: 'Mohon lampu ditambah', kesediaanSwadaya: 'Ya' };
  assert.ok(e.ctx.submitAspirasi(Object.assign({ towerMasalah: 'Bersama' }, base)).success);
  assert.ok(e.ctx.submitAspirasi(base).success);
  assert.strictEqual(e.ctx.submitAspirasi(Object.assign({ towerMasalah: '7' }, base)).success, false);
  const h = e.sheets['Data Aspirasi'].data[0], rows = e.sheets['Data Aspirasi'].data.slice(-2);
  assert.strictEqual(rows[0][h.indexOf('Lokasi_Tower')], 'Bersama'); assert.strictEqual(rows[0][h.indexOf('Tower')], 'Tower 1'); assert.strictEqual(rows[1][h.indexOf('Lokasi_Tower')], 'Tower 1');
});

test('sebelum ada Super Admin Pengurus: akun teknis berhak penuh; sesudahnya langsung terbatas tanpa masuk ulang', function () {
  const e = env([LAMA]), t = e.login('teknisi');
  assert.strictEqual(e.ctx.validateSession(t).role, 'super_admin');
  assert.strictEqual(names(e.ctx.getAllWarga('', t)).indexOf('lama') >= 0, true);
  e.ctx.getErrorLogSummary(t, 30);
  const r = e.ctx.addAdmin({ sessionToken: t, username: 'ketua', pin: '730518', keterangan: 'Ketua', akses: { super: true } });
  assert.ok(r.success, r.message);
  const v = e.ctx.validateSession(t);
  assert.strictEqual(v.role, 'teknis'); assert.strictEqual(v.akses.akunTeknis, true); assert.strictEqual(v.akses.hak.length, 0);
  assert.throws(function () { e.ctx.getAllWarga('', t); }, /tidak memiliki akses/);
  assert.throws(function () { e.ctx.getSemuaAspirasi('', t); }, /tidak memiliki akses/);
  e.ctx.getErrorLogSummary(t, 30); e.ctx.getStorageInfo(t); e.ctx.getAppFeedback(t);
});

test('akun teknis: hanya mengangkat/memulihkan Super Admin Pengurus', function () {
  const e = env([KETUA, AMAN1]), t = e.login('teknisi');
  assert.strictEqual(names(e.ctx.getAllAdmins('', t)), 'ketua');
  assert.strictEqual(e.ctx.getPendingWork(t).resetPin.items.map(function (x) { return x.username; }).join(), 'ketua');
  assert.strictEqual(e.ctx.addAdmin({ sessionToken: t, username: 'x123', pin: '730518', akses: { hak: ['warga'] } }).success, false);
  assert.strictEqual(e.ctx.saveAdminAccess({ sessionToken: t, username: 'aman1', akses: { hak: ['warga'] } }).success, false);
  assert.strictEqual(e.ctx.resetPin({ sessionToken: t, username: 'aman1' }).success, false);
  assert.strictEqual(e.ctx.resetPin({ sessionToken: t, username: 'satu' }).success, false);
  assert.strictEqual(e.ctx.getProfile('satu', t).success, false);
  const r = e.ctx.resetPin({ sessionToken: t, username: 'ketua' });
  assert.ok(r.success && e.ctx.loginWithPin({ username: 'ketua', pin: r.pin }).user.isSuperAdmin);
  assert.throws(function () { e.ctx.removeAdmin({ sessionToken: t, username: 'aman1' }); });
  assert.throws(function () { e.ctx.toggleAdminFromWarga({ sessionToken: t, username: 'satu', akses: { super: true } }); });
  assert.strictEqual(e.ctx.getManagementLog(t, 'warga').authorized, false);
});

test('Super Admin Pengurus: kerja harian ya, diagnostik tidak; yang terakhir tidak bisa dicabut', function () {
  const e = env([KETUA, AMAN1]), t = e.login('ketua'), teknis = e.login('teknisi');
  assert.strictEqual(e.user('ketua').isSuperAdmin, true);
  assert.strictEqual(ids(e.ctx.getSemuaAspirasi('', t)), 'A1,A2,A3,A4');
  assert.throws(function () { e.ctx.getErrorLogSummary(t, 30); }); assert.throws(function () { e.ctx.getDatabaseHealth(t); });
  assert.ok(e.ctx.addAdmin({ sessionToken: t, username: 'rina', pin: '730518', akses: { hak: ['kontak'] } }).success);
  assert.strictEqual(e.ctx.addAdmin({ sessionToken: t, username: 'tanpahak', pin: '730518' }).success, false, 'wajib memilih hak');
  assert.strictEqual(e.ctx.addAdmin({ sessionToken: t, username: 'tanpahak', pin: '730518', akses: { hak: ['dewa'] } }).success, false);
  assert.strictEqual(e.ctx.saveAdminAccess({ sessionToken: t, username: 'ketua', akses: { hak: ['warga'] } }).success, false, 'tidak bisa mengubah diri sendiri');
  assert.strictEqual(e.ctx.saveAdminAccess({ sessionToken: t, username: 'aman1', akses: { hak: ['warga'], tower: [] } }).success, false, 'tower kosong tidak berarti semua tower');
  assert.strictEqual(e.ctx.removeAdmin({ sessionToken: t, username: 'ketua' }).success, false);
  const other = e.ctx.saveAdminAccess({ sessionToken: t, username: 'rina', akses: { super: true } }); assert.ok(other.success, other.message);
  assert.ok(e.ctx.removeAdmin({ sessionToken: t, username: 'rina' }).success, 'boleh selama masih ada yang lain');
  assert.throws(function () { e.ctx.removeAdmin({ sessionToken: teknis, username: 'ketua' }); });
});

test('akun teknis tidak bisa merebut kembali hak penuh dengan mencabut pengurus', function () {
  const e = env([KETUA]), t = e.login('teknisi');
  assert.throws(function () { const r = e.ctx.removeAdmin({ sessionToken: t, username: 'ketua' }); if (!r.success) throw new Error(r.message); });
  assert.strictEqual(e.ctx.validateSession(t).role, 'teknis');
});

test('Admin aspirasi: hanya kategori dan towernya (plus area bersama)', function () {
  const e = env([KETUA, AMAN1]), t = e.login('aman1');
  assert.strictEqual(ids(e.ctx.getSemuaAspirasi('', t)), 'A2,A4');
  ['A1', 'A3'].forEach(function (id) {
    assert.strictEqual(e.ctx.updateTindakLanjut({ sessionToken: t, id: id, status: 'Dibaca', catatan: '' }).success, false, id);
    assert.strictEqual(e.ctx.setAspirasiPublik({ sessionToken: t, id: id, publik: true, judul: 'Judul publik', lokasi: 'Lobi', konfirmasiPrivasi: true }).success, false, id);
    assert.throws(function () { e.ctx.getFollowupPhoto(t, id); }, /akses ke foto/);
  });
  assert.strictEqual(e.ctx.updateTindakLanjut({ sessionToken: t, id: 'A2', status: 'Dibaca', catatan: 'ok' }).success, true);
  assert.strictEqual(e.ctx.getProfile('satu', t).success, false, 'tidak boleh membuka data warga');
  const pending = e.ctx.getPendingWork(t);
  assert.strictEqual(pending.resetPin.total, 0); assert.ok(pending.aspirasi.items.every(function (x) { return ['A2', 'A4'].indexOf(x.id) >= 0; }));
  assert.strictEqual(e.ctx.getNotificationSummary(t).aspirasiTotal, 2);
});

test('Admin data warga: hanya towernya; tidak bisa memindahkan keluar lingkup', function () {
  const e = env([KETUA, DATA3]), t = e.login('data3');
  assert.strictEqual(names(e.ctx.getAllWarga('', t)), 'baru,tiga');
  ['satu', 'lama', 'ketua'].forEach(function (u) {
    assert.strictEqual(e.ctx.resetPin({ sessionToken: t, username: u }).success, false, u);
    assert.strictEqual(e.ctx.deleteWarga({ sessionToken: t, username: u }).success, false, u);
    assert.strictEqual(e.ctx.getProfile(u, t).success, false, u);
    assert.strictEqual(e.ctx.updateWargaByAdmin({ sessionToken: t, username: u, nama: 'X', statusWisma: 'Penghuni BAST', tower: '3', lantai: '05', unit: '0501' }).success, false, u);
  });
  assert.strictEqual(e.ctx.updateWargaByAdmin({ sessionToken: t, username: 'tiga', nama: 'X', statusWisma: 'Penghuni BAST', tower: '1', lantai: '05', unit: '0501' }).success, false);
  assert.strictEqual(e.ctx.updateWargaByAdmin({ sessionToken: t, username: 'tiga', nama: 'X', statusWisma: 'Penghuni BAST', tower: '3', lantai: '05', unit: '0501' }).success, true);
  assert.strictEqual(e.ctx.resetPin({ sessionToken: t, username: 'tiga' }).success, true);
  assert.strictEqual(e.ctx.getPendingWork(t).resetPin.total, 0);
  assert.throws(function () { e.ctx.getSemuaAspirasi('', t); }, /di luar bidang/);
});

test('perubahan hak berlaku langsung; daftar tugas tidak bocor lewat cache', function () {
  const e = env([KETUA, LAMA]), ts = e.login('ketua'), t = e.login('adminlama');
  assert.strictEqual(ids(e.ctx.getSemuaAspirasi('', t)), 'A1,A2,A3,A4', 'Admin lama tetap penuh sampai diatur');
  assert.strictEqual(e.ctx.getPendingWork(t).aspirasi.total, 4);
  assert.ok(e.ctx.saveAdminAccess({ sessionToken: ts, username: 'adminlama', akses: { hak: ['aspirasi'], kategori: ['Kebersihan'], tower: ['1'] } }).success);
  assert.strictEqual(ids(e.ctx.getSemuaAspirasi('', t)), 'A3');
  assert.strictEqual(e.ctx.getPendingWork(t).aspirasi.total, 1);
  assert.strictEqual(e.ctx.validateSession(t).akses.hak.join(), 'aspirasi');
  e.sheets.Admins.data[2][4] = 'salah-ketik'; e.advance(61000);
  assert.throws(function () { e.ctx.getSemuaAspirasi('', t); }, /di luar bidang/, 'isi yang tidak dikenal = tanpa hak');
});

test('notifikasi aspirasi hanya ke Admin yang berhak dan Super Admin Pengurus', function () {
  const e = env([KETUA, AMAN1, DATA3, LAMA]);
  ['ketua', 'aman1', 'data3', 'adminlama', 'teknisi', 'satu'].forEach(function (u) { e.ctx.registerPushToken({ sessionToken: e.login(u), token: TOK(u), platform: 'android' }); });
  const to = function (target) { return Array.from(e.ctx.resolvePushRecipients_(target, e.ctx.readPushTokens_(), e.ctx.getAdminUsernameSet_())).map(function (x) { return x.username; }).sort().join(); };
  assert.strictEqual(to({ admins: true, bidang: 'aspirasi', kategori: 'Keamanan', tower: '1' }), 'adminlama,aman1,ketua');
  assert.strictEqual(to({ admins: true, bidang: 'aspirasi', kategori: 'Keamanan', tower: '2' }), 'adminlama,ketua');
  assert.strictEqual(to({ admins: true, bidang: 'aspirasi', kategori: 'Keamanan', tower: 'Bersama' }), 'adminlama,aman1,ketua');
  assert.strictEqual(to({ admins: true, bidang: 'informasi' }), 'adminlama,ketua');
  assert.strictEqual(to({ admins: true, teknis: true }), 'adminlama,ketua,teknisi');
});

// Semua fungsi API dicoba oleh akun yang seharusnya tidak berhak. Isi rahasia tidak boleh muncul di jawaban.
test('sapu semua fungsi API: Admin tanpa bidang terkait dan akun teknis tidak menerima data warga lain', function () {
  const src = fs.readFileSync(CODE, 'utf8');
  const list = Array.from(src.match(/const TT2_API_NAMES = \[([\s\S]*?)\];/)[1].matchAll(/'(\w+)'/g)).map(function (m) { return m[1]; });
  const SECRET = /Rincian rahasia|6281[12]|628222222222|628333333333|Warga (Lama|Satu|Tiga)|Nama (lama|satu|tiga)/;
  const KONTAK = ['kontakadm', PIN, 'K', 'Admin', 'kontak', '', ''];
  ['kontakadm', 'teknisi', 'satu'].forEach(function (who) {
    list.filter(function (n) { return ['loginWithPin', 'registerUser', 'logoutSession', 'changeMyPin', 'deleteMyAccount'].indexOf(n) < 0; }).forEach(function (name) {
      const e = env([KETUA, KONTAK]), t = e.login(who);
      const before = JSON.stringify([e.sheets.WargaBaru.data.slice(1).filter(function (r) { return r[0] !== who; }), e.sheets.Admins.data.filter(function (r) { return r[0] !== who; })]);
      const payload = { sessionToken: t, username: 'tiga', id: 'A4', rowNumber: 2, nama: 'Diubah', statusWisma: 'Penghuni BAST', lantai: '05', unit: '0501', tower: '3', status: 'Dibaca', akses: { super: true }, pin: '730518', publik: true, judul: 'Judul publik', lokasi: 'Lobi', konfirmasiPrivasi: true };
      [[payload], ['tiga', t], [t, 'A4'], [t], [t, 'warga'], [t, 'aspirasi']].forEach(function (args) {
        let out = '';
        try { out = JSON.stringify(e.ctx[name].apply(null, args.map(function (a) { return typeof a === 'object' ? Object.assign({}, a) : a; }))) || ''; } catch (err) { return; }
        if (who === 'satu') out = out.replace(/628222222222|Warga Satu|Nama satu|Rincian rahasia A[23]/g, '');
        assert.ok(!SECRET.test(out), who + ' -> ' + name + ': ' + out.slice(0, 300));
      });
      const after = JSON.stringify([e.sheets.WargaBaru.data.slice(1).filter(function (r) { return r[0] !== who; }), e.sheets.Admins.data.filter(function (r) { return r[0] !== who; })]);
      // Akun teknis memang boleh mengangkat Super Admin Pengurus; selain itu tidak ada yang berubah.
      if (!(who === 'teknisi' && ['addAdmin', 'saveAdminAccess'].indexOf(name) >= 0)) assert.strictEqual(after, before, who + ' mengubah data lewat ' + name);
    });
  });
});

test('nama baru di sambutan dan FAQ lama; jawaban pengurus lain tidak disentuh', function () {
  const e = env();
  assert.strictEqual(e.ctx.getBootstrap().appInfo.Deskripsi, 'Selamat datang di Teras WAP');
  const src = fs.readFileSync(CODE, 'utf8');
  e.ctx.withScriptLock_(e.ctx.ensureFaqSheet_);
  assert.ok(!e.sheets.FAQ.data.some(function (r) { return /Tower 2/.test(r[4]) && !/Teras Tower 2|tercatat di Tower 2/.test(r[3] + r[4]); }));
  e.sheets.FAQ.data.push(['X', 'Lain', 'warga', 'Di mana pos satpam?', 'Di lobi Tower 2. Buka Teras Tower 2.', 999, new Date(START), 'adminlama']);
  e.props.FAQ_V25 = '0'; e.ctx.withScriptLock_(e.ctx.ensureFaqSheet_);
  assert.strictEqual(e.sheets.FAQ.data.find(function (r) { return r[0] === 'X'; })[4], 'Di lobi Tower 2. Buka Teras WAP.');
  assert.ok(src.length);
});

assert.strictEqual(FORMULA_HITS.length, 0, JSON.stringify(FORMULA_HITS.slice(0, 3)));
console.log(passed + ' uji hak akses lulus');
