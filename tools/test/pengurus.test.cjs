// Uji v2.2: anggota paguyuban, notifikasi yang tidak boleh menggantung, dan PIN yang tersimpan.
// Jalankan: node tools/test/pengurus.test.cjs
'use strict';
const path = require('path'), assert = require('assert');
const { createContext } = require('./gas-mock.cjs');
const PIN = '481926', START = Date.UTC(2027, 0, 2, 3, 0, 0), HARI = 86400000;
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ✓ ' + name); }
const H = ['Username', 'PIN', 'Nama', 'Nomor_WhatsApp', 'Status_Wisma', 'Lantai', 'Unit', 'Role', 'ProfileComplete', 'Tower'];
const W = function (u, pin, status) { return [u, pin === undefined ? PIN : pin, 'Nama ' + u, '628111111111', status === undefined ? 'Penghuni BAST' : status, '05', '0501', 'user', 'true', 'Tower 2']; };
const AKSES = { hak: ['aspirasi', 'warga'], kategori: ['Keamanan'], tower: ['2'] };
function env(opt) {
  opt = opt || {};
  const e = createContext({ codePath: path.join(__dirname, '..', '..', 'gas', 'Code.gs'), now: START, http: function () { return { code: 200, body: '{}' }; }, sheets: {
    WargaBaru: [H].concat(opt.warga || [W('ketua'), W('koor'), W('tim1'), W('tim2'), W('warga')]),
    Admins: opt.admins || [['Username', 'PIN', 'Keterangan', 'Peran', 'Hak', 'AksesKategori', 'AksesTower'], ['bos', PIN, 'Bos', 'Super Admin', '', '', ''], ['aman', PIN, 'Keamanan', 'Admin', 'warga', '', '']],
    ResetPinRequests: [['RequestID', 'Timestamp', 'Username', 'Nama', 'Status', 'ProcessedAt', 'ProcessedBy']].concat(opt.reset || []),
    SystemConfig: [['KEY', 'VALUE']], RefData: [['Status_Wisma', 'Kategori'], ['Penghuni BAST', 'Keamanan'], ['Lainnya', 'Kebersihan']]
  } });
  e.props.SUPER_ADMIN_USERNAME = 'Teknisi'; e.props.SUPER_ADMIN_PIN_HASH = e.ctx.makePinHash_(PIN);
  const tok = {};
  e.masuk = function (u, pin) { return e.ctx.loginWithPin({ username: u, pin: pin || PIN, remember: true }); };
  e.t = function (u) { if (!tok[u]) { const r = e.masuk(u); assert.ok(r.success, u + ' ' + r.message); tok[u] = r.user.sessionToken; } return tok[u]; };
  e.call = function (fn, u, extra) { return e.ctx[fn](Object.assign({ sessionToken: e.t(u) }, extra)); };
  e.daftar = function () { return Array.from(e.ctx.getPengurus(e.t('bos')).data); };
  e.cari = function (nama) { return e.daftar().find(function (p) { return p.nama === nama; }); };
  e.simpan = function (extra) { return e.call('simpanPengurus', 'bos', extra); };
  e.peran = function (u) { return e.ctx.accountRole_(u); };
  e.baris = function (sheet, u) { return e.sheets[sheet].data.find(function (r) { return String(r[0]).toLowerCase() === u; }); };
  return e;
}
console.log('Anggota paguyuban, notifikasi, dan PIN v2.2');

test('hanya Super Admin yang bisa melihat dan mengubah daftar', function () {
  const e = env();
  ['aman', 'warga'].forEach(function (u) {
    assert.throws(function () { e.ctx.getPengurus(e.t(u)); }); assert.throws(function () { e.call('simpanPengurus', u, { nama: 'X', tingkat: 'Ketua Tim' }); }); assert.throws(function () { e.call('hapusPengurus', u, { id: 'x' }); });
  });
  assert.strictEqual(e.daftar().length, 0);
});
test('isian tiap tingkat diperiksa', function () {
  const e = env(), gagal = function (x) { assert.strictEqual(e.simpan(x).success, false, JSON.stringify(x)); };
  gagal({ nama: 'Ani', tingkat: 'Raja' }); gagal({ nama: '', tingkat: 'Ketua Tim', tim: 'Keamanan' }); gagal({ nama: 'Ani', tingkat: 'Koordinator Tower' });
  gagal({ nama: 'Ani', tingkat: 'Koordinator Tower', tower: '4' }); gagal({ nama: 'Ani', tingkat: 'Ketua Tim' }); gagal({ nama: 'Ani', tingkat: 'Ketua Tim', tim: 'Keamanan', nomor: 'abc' });
  gagal({ nama: 'Ani', tingkat: 'Ketua Tim', tim: 'Keamanan', username: 'tidakada' }); gagal({ nama: 'Ani', tingkat: 'Ketua Tim', tim: 'Keamanan', username: 'teknisi' });
  gagal({ nama: 'Ani', tingkat: 'Ketua Tim', tim: 'Keamanan', akses: AKSES }); gagal({ nama: 'Ani', tingkat: 'Ketua Tim', tim: 'Keamanan', username: 'tim1', akses: { super: true } }); gagal({ id: 'hantu', nama: 'Ani', tingkat: 'Ketua Tim', tim: 'Keamanan' });
  assert.strictEqual(e.daftar().length, 0); assert.strictEqual(e.peran('tim1'), 'resident');
  assert.ok(e.simpan({ nama: '=HYPERLINK("x")', tingkat: 'Anggota Tim', tim: '+Tim', nomor: '0812 3456 7890' }).success);
  const d = e.daftar()[0]; assert.strictEqual(d.nomor, '6281234567890'); assert.ok(/^'/.test(e.sheets.Pengurus.data[1][1]) || d.nama.indexOf('=') === 0);
});
test('jabatan saja tidak memberi hak; hak mengikuti centangan dan bisa dicabut', function () {
  const e = env();
  assert.ok(e.simpan({ nama: 'Koor', tingkat: 'Koordinator Tower', tower: '2', username: 'koor', akses: null }).success);
  assert.strictEqual(e.peran('koor'), 'resident'); assert.strictEqual(e.cari('Koor').akun, 'warga');
  const lama = e.t('koor'), id = e.cari('Koor').id;
  assert.ok(e.simpan({ id: id, nama: 'Koor', tingkat: 'Koordinator Tower', tower: '2', username: 'koor', akses: AKSES }).success);
  assert.strictEqual(e.peran('koor'), 'admin'); assert.strictEqual(e.ctx.validateSession(lama).valid, false, 'sesi lama dicabut');
  const s = e.masuk('koor').user; assert.strictEqual(s.isAdmin, true); assert.strictEqual(s.isSuperAdmin, false); assert.deepStrictEqual(Array.from(s.akses.tower), ['2']);
  assert.ok(e.simpan({ id: id, nama: 'Koor', tingkat: 'Koordinator Tower', tower: '2', username: 'koor' }).success); assert.strictEqual(e.peran('koor'), 'admin', 'akses tidak dikirim = dibiarkan');
  assert.ok(e.simpan({ id: id, nama: 'Koor', tingkat: 'Koordinator Tower', tower: '2', username: 'koor', akses: null }).success); assert.strictEqual(e.peran('koor'), 'resident');
  assert.ok(e.baris('WargaBaru', 'koor'), 'akun warga tetap ada'); assert.strictEqual(e.daftar().length, 1, 'ubah tidak menambah baris');
});
test('ganti akun atau hapus anggota ikut mencabut hak lama; Super Admin dan akun khusus Admin tidak tersentuh', function () {
  const e = env();
  e.simpan({ nama: 'Ayu', tingkat: 'Ketua Tim', tim: 'Keamanan', username: 'tim1', akses: AKSES });
  assert.ok(e.simpan({ id: e.cari('Ayu').id, nama: 'Ayu', tingkat: 'Ketua Tim', tim: 'Keamanan', username: 'tim2', akses: AKSES }).success);
  assert.strictEqual(e.peran('tim1'), 'resident'); assert.strictEqual(e.peran('tim2'), 'admin');
  assert.strictEqual(e.simpan({ nama: 'Bima', tingkat: 'Anggota Tim', tim: 'Keamanan', username: 'TIM2' }).success, false, 'satu akun satu orang');
  assert.ok(e.call('hapusPengurus', 'bos', { id: e.cari('Ayu').id }).success); assert.strictEqual(e.peran('tim2'), 'resident'); assert.strictEqual(e.daftar().length, 0);
  ['bos', 'aman'].forEach(function (u) {
    assert.ok(e.simpan({ nama: 'X ' + u, tingkat: 'Anggota Tim', tim: 'Inti', username: u, akses: null }).success);
    assert.ok(e.call('hapusPengurus', 'bos', { id: e.cari('X ' + u).id }).success);
  });
  assert.strictEqual(e.peran('bos'), 'super_admin'); assert.strictEqual(e.peran('aman'), 'admin');
});
test('Ketua: satu orang, otomatis verifikator, berpindah dan berhenti bersama jabatannya', function () {
  const e = env(), ver = function (u) { const i = e.sheets.WargaBaru.data[0].indexOf('VerifikatorBAST'); return i >= 0 && e.baris('WargaBaru', u)[i] === 'Ya'; };
  assert.strictEqual(e.simpan({ nama: 'Kadek', tingkat: 'Ketua Paguyuban', username: 'aman' }).success, false, 'akun khusus Admin tidak bisa memverifikasi');
  assert.ok(e.simpan({ nama: 'Kadek', tingkat: 'Ketua Paguyuban', username: 'ketua' }).success); assert.ok(ver('ketua'));
  assert.strictEqual(e.simpan({ nama: 'K2', tingkat: 'Ketua Paguyuban', username: 'tim1' }).success, false); assert.ok(!ver('tim1'));
  assert.ok(e.simpan({ id: e.cari('Kadek').id, nama: 'Kadek', tingkat: 'Anggota Tim', tim: 'Inti', username: 'ketua' }).success); assert.ok(!ver('ketua'));
  assert.ok(e.simpan({ nama: 'K2', tingkat: 'Ketua Paguyuban', username: 'tim1' }).success); assert.ok(ver('tim1'));
  assert.ok(e.call('hapusPengurus', 'bos', { id: e.cari('K2').id }).success); assert.ok(!ver('tim1'));
});
test('akun Ketua dihapus: orang lain yang mendaftar dengan username itu tidak mewarisi apa pun', function () {
  const e = env();
  e.simpan({ nama: 'Kadek', tingkat: 'Ketua Paguyuban', username: 'ketua', nomor: '081234567890' });
  assert.ok(e.call('deleteWarga', 'bos', { username: 'ketua' }).success);
  const k = e.cari('Kadek'); assert.strictEqual(k.username, ''); assert.strictEqual(k.nomor, '');
  assert.ok(e.ctx.registerUser({ username: 'ketua', pin: '739154', pinConfirm: '739154' }).success);
  e.simpan({ nama: 'Zaki', tingkat: 'Anggota Tim', tim: 'Inti' });
  const i = e.sheets.WargaBaru.data[0].indexOf('VerifikatorBAST'); assert.notStrictEqual(e.baris('WargaBaru', 'ketua')[i], 'Ya');
});

// ---------- notifikasi
const MINTA = function (id, hari, u, status) { return [id, new Date(START - hari * HARI), u, u, status || 'Menunggu', '', '']; };
test('permintaan reset milik akun yang sudah tidak ada tidak muncul, lalu ditutup pemicu harian', function () {
  const e = env({ reset: [MINTA('r1', 108, 'hilang1'), MINTA('r2', 85, 'hilang2'), MINTA('r3', 2, 'warga'), MINTA('r4', 40, 'tim1'), MINTA('r5', 1, 'teknisi')] });
  const p = e.ctx.getPendingWork(e.t('bos')).resetPin;
  assert.deepStrictEqual(Array.from(p.items).map(function (x) { return x.username; }).sort(), ['tim1', 'warga']);
  const r = e.ctx.jalankanPembersihanAkunHarian(); assert.strictEqual(r.resetPinDitutup, 4);
  assert.deepStrictEqual(e.sheets.ResetPinRequests.data.slice(1).map(function (x) { return x[4]; }), ['Akun tidak ada', 'Akun tidak ada', 'Menunggu', 'Kedaluwarsa', 'Akun tidak ada']);
  assert.strictEqual(e.ctx.jalankanPembersihanAkunHarian().resetPinDitutup, 0);
});
test('reset, tutup manual, ganti PIN sendiri, dan hapus akun langsung menghilangkan permintaan di semua admin', function () {
  const e = env({ reset: [MINTA('a', 1, 'warga'), MINTA('b', 1, 'tim1'), MINTA('c', 1, 'tim2'), MINTA('d', 1, 'koor')] });
  const jumlah = function (u) { return e.ctx.getPendingWork(e.t(u)).resetPin.total; };
  assert.strictEqual(jumlah('bos'), 4); assert.strictEqual(jumlah('aman'), 4);
  assert.ok(e.call('resetPin', 'aman', { username: 'warga' }).success); assert.strictEqual(jumlah('bos'), 3); assert.strictEqual(jumlah('aman'), 3);
  assert.throws(function () { e.call('abaikanResetPin', 'koor', { username: 'tim1' }); });
  assert.ok(e.call('abaikanResetPin', 'aman', { username: 'tim1' }).success); assert.strictEqual(jumlah('bos'), 2); assert.ok(e.masuk('tim1').success, 'PIN tidak berubah');
  assert.strictEqual(e.call('abaikanResetPin', 'aman', { username: 'tim1' }).success, false);
  assert.ok(e.call('changeMyPin', 'tim2', { pinLama: PIN, pinBaru: '739154', pinBaruUlang: '739154' }).success); assert.strictEqual(jumlah('aman'), 1);
  assert.ok(e.call('deleteWarga', 'bos', { username: 'koor' }).success); assert.strictEqual(jumlah('bos'), 0); assert.strictEqual(jumlah('aman'), 0);
});
test('akun teknis: tidak membuat permintaan reset dan tidak bisa direset diam-diam', function () {
  const e = env({ warga: [W('Teknisi'), W('warga')] });
  assert.ok(e.ctx.requestForgotPin({ username: 'teknisi' }).success); assert.strictEqual(e.sheets.ResetPinRequests.data.length, 1);
  assert.strictEqual(e.call('resetPin', 'bos', { username: 'Teknisi' }).success, false); assert.ok(e.masuk('teknisi').success);
});
test('data janggal: baris akun teknis dan profil belum lengkap tidak dihitung; hilang setelah diperbaiki', function () {
  const belum = ['baru', PIN, '', '', '', '', '', 'user', 'false', ''];
  const e = env({ warga: [W('Teknisi', PIN, ''), W('kosong', PIN, ''), W('warga'), belum] });
  const lihat = function (u) { return Array.from(e.ctx.getPendingWork(e.t(u)).dataWarga.items).map(function (x) { return x.username; }); };
  assert.deepStrictEqual(lihat('bos'), ['kosong']); assert.deepStrictEqual(lihat('aman'), ['kosong']); assert.strictEqual(e.ctx.getNotificationSummary(e.t('bos')).anomaliWarga, 1);
  assert.ok(e.call('updateWargaByAdmin', 'aman', { username: 'kosong', nama: 'Nama kosong', statusWisma: 'Lainnya', tower: '2' }).success);
  assert.deepStrictEqual(lihat('bos'), []); assert.strictEqual(e.ctx.getNotificationSummary(e.t('bos')).anomaliWarga, 0);
});

// ---------- PIN
test('PIN polos dan hash lama diamankan tanpa mengubah PIN; nol di depan pulih; aman diulang', function () {
  const e = env({ warga: [W('polos'), W('angka', 481926), W('nol', 12457), W('lama'), W('Teknisi', '112233')] });
  const garam = 'abc', lama = 'sha256$' + garam + '$' + e.ctx.legacyHashPin_('739154', garam); e.baris('WargaBaru', 'lama')[1] = lama;
  e.sheets.Admins.data.push(['polos', PIN, 'P', 'Admin', 'warga', '', '']);
  assert.strictEqual(e.masuk('nol', '012457').success, false, 'sebelumnya tidak bisa masuk');
  const r = e.ctx.rapikanPinTersimpan_(); assert.strictEqual(r.dikosongkan, 1); assert.strictEqual(r.diamankan, 7);
  e.sheets.WargaBaru.data.concat(e.sheets.Admins.data).slice(1).forEach(function (row) { assert.ok(row[1] === 'PIN' || row[1] === '' || /^hmac(256|sha)\$/.test(row[1]), row[0]); });
  assert.strictEqual(e.baris('WargaBaru', 'polos')[1], e.baris('Admins', 'polos')[1], 'hash sama di dua sheet'); assert.ok(e.baris('WargaBaru', 'lama')[1].indexOf(lama.split('$')[2]) < 0);
  assert.ok(e.masuk('polos').success); assert.ok(e.masuk('angka').success); assert.ok(e.masuk('nol', '012457').success); assert.ok(e.masuk('lama', '739154').success);
  assert.strictEqual(e.masuk('polos', '000000').success, false); assert.strictEqual(e.masuk('lama', '481926').success, false); assert.ok(/^hmac256\$/.test(e.baris('WargaBaru', 'lama')[1]), 'naik format setelah masuk');
  assert.deepStrictEqual(Object.assign({}, e.ctx.rapikanPinTersimpan_()), { diamankan: 0, dikosongkan: 0 }); assert.ok(e.masuk('teknisi').success); assert.strictEqual(e.lockHeld(), 0);
});
test('kolom PIN ganda di Admins: reset berlaku, PIN lama mati, sisa dikosongkan', function () {
  const e = env({ admins: [['Username', 'PIN', 'Keterangan', 'PIN', 'Peran', 'Hak', 'AksesKategori', 'AksesTower'], ['bos', PIN, 'Bos', '', 'Super Admin', '', '', ''], ['rahman', PIN, 'R', '739154', 'Admin', 'warga', '', '']] });
  assert.ok(e.masuk('rahman').success); assert.strictEqual(e.masuk('rahman', '739154').success, false);
  const baru = e.call('resetPin', 'bos', { username: 'rahman' }).pin; assert.ok(e.masuk('rahman', baru).success); assert.strictEqual(e.masuk('rahman').success, false);
  e.ctx.rapikanPinTersimpan_(); assert.strictEqual(e.baris('Admins', 'rahman')[3], ''); assert.ok(e.masuk('rahman', baru).success);
});
test('salinan spreadsheet (tanpa kunci rahasia) tidak pernah mengubah PIN', function () {
  const e = env(); delete e.props.SUPER_ADMIN_PIN_HASH; e.ctx.rapikanPinTersimpan_(); assert.strictEqual(e.baris('WargaBaru', 'warga')[1], PIN);
});
test('sesi habis: pesannya jujur dan tidak memenuhi Log Sistem; sisa baris akun teknis tidak dilaporkan', function () {
  const e = env({ warga: [W('Teknisi', '112233'), W('warga')] });
  ['updateProfile', 'updateWargaByAdmin', 'deleteWarga', 'submitAppFeedback'].forEach(function (f) { const r = e.ctx[f]({ sessionToken: 'basi', username: 'warga' }); assert.strictEqual(r.success, false); assert.ok(/login kembali/.test(r.message), f + ': ' + r.message); });
  assert.throws(function () { e.ctx.getNotificationSummary('basi'); }, /login kembali/);
  const r = e.ctx.jalankanPembersihanAkunHarian(); assert.strictEqual(r.pin.dikosongkan, 1); assert.strictEqual(r.akunAdmin.length, 0, r.akunAdmin.join());
  assert.ok(!e.sheets.ErrorLog || e.sheets.ErrorLog.data.length < 2);
});
console.log(passed + ' uji anggota, notifikasi, dan PIN lulus');
