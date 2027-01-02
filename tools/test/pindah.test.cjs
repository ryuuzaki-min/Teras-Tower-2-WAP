// Uji v2.1: pindah ke email baru, dari ujung ke ujung, dengan dua akun Google tiruan.
'use strict';
const path = require('path'), assert = require('assert');
const { createContext } = require('./gas-mock.cjs');
const CODE = path.join(__dirname, '..', '..', 'gas', 'Code.gs');
const PIN = '481926', START = Date.UTC(2027, 0, 5, 3, 0, 0), LAMA = 'lama@contoh.id', BARU = 'paguyuban@contoh.id';
const URL_BARU = 'https://script.google.com/macros/s/AKfycbBARU0000000000000000/exec';
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ✓ ' + name); }
const log = console.error; console.error = function () {};
const SS = 'ssLama000000000000000000000';

function dunia(opsi) {
  opsi = opsi || {};
  const drive = { files: {}, folders: {}, deleteCode: 204, n: 0 }, d = { drive: drive, baru: null };
  const http = function (url, params) {
    if (url === URL_BARU && d.baru && !d.mati) return { code: 200, body: d.baru.ctx.doPost({ postData: { contents: params.payload } }).getContent() };
    if (url === URL_BARU) return { code: 404, body: '<html>tidak ada</html>' };
    return { code: 200, body: '{}' };
  };
  const a = d.lama = createContext({ codePath: CODE, now: START, http: http, drive: drive, email: LAMA, ssId: SS, rusakSalinan: opsi.rusak, sheets: {
    WargaBaru: [['Username', 'PIN', 'Nama', 'Nomor_WhatsApp', 'Status_Wisma', 'Lantai', 'Unit', 'Role', 'ProfileComplete', 'Tower'], ['sari', PIN, 'Sari', '6281', 'Penghuni BAST', '05', '0501', 'user', 'true', 'Tower 2'], ['budi', PIN, 'Budi', '6282', 'Penghuni BAST', '06', '0601', 'user', 'true', 'Tower 1']],
    Admins: [['Username', 'PIN', 'Keterangan'], ['admin1', PIN, 'Admin']], SystemConfig: [['KEY', 'VALUE']], AppInfo: [['Deskripsi', 'Penutup'], ['a', 'b']],
    RefData: [['Status_Wisma', 'Kategori'], ['Penghuni BAST', 'Keamanan']], Kepuasan: [['TimeStamp', 'Username', 'Kategori', 'Skor', 'Komentar'], [new Date(START), 'sari', 'Paguyuban', 80, '']],
    NomorPenting: [['Nama', 'Nomor', 'Kategori']], NomorDarurat: [['Kategori', 'Nama', 'Nomor']],
    'Data Aspirasi': [['ID', 'Timestamp', 'Username', 'Detail_Aspirasi', 'Foto_Tindak_Lanjut', 'Bukti_Pengaduan']]
  } });
  a.props.SUPER_ADMIN_USERNAME = 'teknisi'; a.props.SUPER_ADMIN_PIN_HASH = a.ctx.makePinHash_(PIN); a.props.FCM_SERVICE_ACCOUNT = '{"rahasia":"fcm"}'; a.props.RELEASE_SECRET = 'rls';
  const foto = a.ctx.getManagedDriveFolder_('Teras Tower 2 - Foto Tindak Lanjut').createFile({ data: [1, 2], mime: 'image/png', name: 'f.png' });
  const banner = a.ctx.getManagedDriveFolder_('Teras Tower 2 - Banners').createFile({ data: [3], mime: 'image/png', name: 'b.png' }); drive.files[banner.getId()].publik = true;
  d.fotoId = foto.getId(); d.bannerId = banner.getId();
  a.sheets['Data Aspirasi'].data.push(['A1', new Date(START), 'sari', 'lihat https://drive.google.com/file/d/' + SS, foto.getUrl(), '']);
  a.sheets.SystemConfig.data.push(['BannerList', JSON.stringify([{ url: 'https://lh3.googleusercontent.com/d/' + banner.getId() }])]);
  a.ctx.hashPin_ && a.ctx.loginWithPin({ username: 'budi', pin: PIN, remember: true }); a.ctx.bumpSessionVersion_('budi');
  d.token = a.ctx.loginWithPin({ username: 'sari', pin: PIN, remember: true }).user.sessionToken;
  // Salinan yang dibuat akun baru lewat File > Buat salinan (skrip ikut, Script Properties tidak).
  d.salin = function (email) {
    const asal = drive.files[SS], sheets = {};
    assert.ok(asal.viewers.indexOf(email || BARU) >= 0, 'akun baru belum diberi akses');
    Object.keys(asal.sheets).forEach(function (n) { sheets[n] = asal.sheets[n].data; });
    d.baru = createContext({ codePath: CODE, now: START + 600000, http: function () { return { code: 200, body: '{}' }; }, drive: drive, email: email || BARU, ssId: 'ssBaru000000000000000000000', sheets: sheets });
    return d.baru;
  };
  d.post = function (ctx, fn, args) { return JSON.parse(ctx.ctx.doPost({ postData: { contents: JSON.stringify({ fn: fn, args: args }) } }).getContent()); };
  return d;
}
console.log('Pindah ke email baru');

test('alur penuh: data, PIN, sesi, dan foto pindah; aplikasi lama tersambung otomatis', function () {
  const d = dunia(), a = d.lama;
  const r = a.ctx.siapkanPindah_(' Paguyuban@contoh.id ');
  assert.strictEqual(r.email, BARU); assert.ok(r.cadangan.baris > 8);
  const beku = d.post(a, 'validateSession', [d.token]); assert.strictEqual(beku.ok, false); assert.ok(/sedang dipindahkan/.test(beku.error));
  assert.throws(function () { a.ctx.withScriptLock_(function () {}); }, /sedang dipindahkan/);
  const b = d.salin(), t = b.ctx.terimaPindah_(null);
  assert.strictEqual(t.selesai, true); assert.strictEqual(t.gagal, 0);
  assert.strictEqual(b.props.FCM_SERVICE_ACCOUNT, '{"rahasia":"fcm"}'); assert.strictEqual(b.props.PINDAH_STATUS, undefined);
  a.ctx.selesaikanPindah_(URL_BARU);
  // sesi lama berlaku tanpa login ulang, lewat server lama maupun langsung
  const lewat = d.post(a, 'validateSession', [d.token]); assert.strictEqual(lewat.result.valid, true); assert.strictEqual(lewat.pindahKe, URL_BARU);
  const langsung = d.post(b, 'validateSession', [d.token]); assert.strictEqual(langsung.result.valid, true); assert.strictEqual(langsung.pindahKe, undefined);
  assert.ok(d.post(a, 'loginWithPin', [{ username: 'budi', pin: PIN }]).result.success, 'PIN lama');
  assert.ok(d.post(a, 'loginWithPin', [{ username: 'teknisi', pin: PIN }]).result.success, 'akun teknis');
  // foto: milik akun baru, tautan teks warga tidak disentuh
  const row = b.sheets['Data Aspirasi'].data[1], id = /file-\d+/.exec(row[4])[0];
  assert.notStrictEqual(id, d.fotoId); assert.strictEqual(d.drive.files[id].owner, BARU); assert.ok(!d.drive.files[id].publik);
  assert.strictEqual(d.drive.folders[d.drive.files[id].parent].owner, BARU);
  const ban = /file-\d+/.exec(b.sheets.SystemConfig.data[1][1])[0]; assert.notStrictEqual(ban, d.bannerId); assert.ok(d.drive.files[ban].publik);
  assert.ok(row[3].indexOf(SS) > 0);
  // jejak dibersihkan
  assert.ok(!Object.values(d.drive.files).some(function (f) { return /paket pindahan/.test(f.name) && !f.deleted; }), 'paket rahasia dihapus');
  assert.ok(!Object.values(d.drive.files).concat(Object.values(d.drive.folders)).some(function (f) { return f.owner === LAMA && f.viewers.length; }), 'akses dicabut');
  assert.ok(!a.sheets.Pindahan && !b.sheets.Pindahan);
  // tulisan baru hanya masuk ke server baru; server lama berhenti bekerja di latar
  const n = a.sheets.WargaBaru.data.length;
  assert.ok(d.post(a, 'registerUser', [{ username: 'baru1', pin: '739154', pinConfirm: '739154' }]).result.success);
  assert.strictEqual(a.sheets.WargaBaru.data.length, n); assert.strictEqual(b.sheets.WargaBaru.data.length, n + 1);
  assert.strictEqual(a.ctx.jalankanPembersihanAkunHarian().pindahan, 'pindah'); assert.ok(/dilewati/.test(a.ctx.kirimPengingatAgendaHarian().status));
  assert.ok(b.triggers.length >= 2); assert.ok(a.ctx.doGet().html.indexOf(URL_BARU) > 0);
  assert.throws(function () { a.ctx.batalkanPindah_(); }, /tidak bisa dibatalkan/);
});
test('salinan rusak ditolak sebelum kunci rahasia ditulis', function () {
  const d = dunia(); d.lama.ctx.siapkanPindah_(BARU); const b = d.salin(); b.sheets.WargaBaru.data.pop();
  assert.throws(function () { b.ctx.terimaPindah_(null); }, /WargaBaru: isi berbeda/); assert.strictEqual(b.props.PIN_HASH_PEPPER, undefined);
});
test('cadangan yang tidak sama menghentikan pindahan; aplikasi tidak sempat dibekukan', function () {
  const d = dunia({ rusak: function (sheets) { sheets.Kepuasan.data.pop(); } });
  assert.throws(function () { d.lama.ctx.siapkanPindah_(BARU); }, /belum sama/); assert.strictEqual(d.lama.props.PINDAH_STATUS, undefined);
});
test('akun yang tidak dituju tidak bisa menerima', function () {
  const d = dunia(); d.lama.ctx.siapkanPindah_(BARU); d.drive.files[SS].viewers.push('asing@contoh.id');
  const b = d.salin('asing@contoh.id'); assert.throws(function () { b.ctx.terimaPindah_(null); }, /tidak bisa dibuka/);
});
test('langkah 3 menolak server mati, server palsu, alamat asing, dan foto yang belum selesai', function () {
  const d = dunia(), a = d.lama; a.ctx.siapkanPindah_(BARU); const b = d.salin();
  assert.throws(function () { a.ctx.selesaikanPindah_('https://jahat.example/exec'); }, /berbentuk/);
  d.mati = true; assert.throws(function () { a.ctx.selesaikanPindah_(URL_BARU); }, /belum menjawab/); d.mati = false;
  assert.throws(function () { a.ctx.selesaikanPindah_(URL_BARU); }, /bukan server Teras WAP/);
  b.ctx.terimaPindah_(null); b.props.TERIMA_STATUS = 'foto'; assert.throws(function () { a.ctx.selesaikanPindah_(URL_BARU); }, /belum selesai menyalin/);
  assert.strictEqual(a.props.PINDAH_STATUS, 'beku');
});
test('batal: aplikasi lama jalan lagi, paket dan akses dicabut; bekuan terlupa cair sendiri', function () {
  let d = dunia(), a = d.lama; a.ctx.siapkanPindah_(BARU); a.ctx.batalkanPindah_();
  assert.strictEqual(d.post(a, 'validateSession', [d.token]).result.valid, true); assert.strictEqual(d.drive.files[SS].viewers.length, 0);
  d = dunia(); a = d.lama; a.ctx.siapkanPindah_(BARU); a.advance(3 * 3600000); assert.strictEqual(a.ctx.jalankanPembersihanAkunHarian().pindahan, 'beku');
  a.advance(20 * 3600000); assert.ok(/otomatis/.test(a.ctx.jalankanPembersihanAkunHarian().pindahan)); assert.strictEqual(a.props.PINDAH_STATUS, undefined);
});
test('masih ada foto KTP: ditolak; email salah atau sama: ditolak; bukan dari pemilik: ditolak', function () {
  const d = dunia(), a = d.lama;
  ['salah', LAMA, ''].forEach(function (m) { assert.throws(function () { a.ctx.siapkanPindah_(m); }); });
  a.ctx.lembar_('BerkasWarga', ['KegiatanID', 'Username', 'Jenis', 'FileId', 'Diunggah']).appendRow(['k', 'sari', 'KTP', 'x', '']);
  assert.throws(function () { a.ctx.siapkanPindah_(BARU); }, /KTP/); assert.strictEqual(a.props.PINDAH_STATUS, undefined);
  a.setActiveEmail(''); ['menuCadangkan', 'menuSiapkanPindah', 'menuTerimaPindah', 'menuSelesaikanPindah', 'menuBatalkanPindah', 'lanjutkanPindahanFoto'].forEach(function (f) {
    assert.throws(function () { a.ctx[f](); }, /hanya dapat dijalankan|menu Teras WAP/, f); assert.strictEqual(d.post(a, f, []).error, 'Fungsi tidak dikenal.');
  });
});
test('menu: pemilik bisa menjalankan walau email pengguna aktif kosong', function () {
  const a = dunia().lama; const pesan = []; a.setActiveEmail('');
  a.ctx.SpreadsheetApp.getUi = function () { return { ButtonSet: { OK: 1 }, alert: function (j, isi) { pesan.push(isi); } }; };
  a.ctx.menuCadangkan(); assert.ok(/tersimpan/.test(pesan[0]), pesan[0]);
});
test('foto banyak: dilanjutkan pemicu tanpa menyalin ulang', function () {
  const d = dunia(), a = d.lama; a.ctx.siapkanPindah_(BARU); const b = d.salin();
  const asli = b.ctx.salinSatuFoto_; let n = 0; b.ctx.salinSatuFoto_ = function (id) { n++; if (n === 1) b.advance(300000); return asli(id); };
  const r = b.ctx.terimaPindah_(null); assert.strictEqual(r.selesai, false); assert.strictEqual(b.props.TERIMA_STATUS, 'foto');
  const t = b.triggers.find(function (x) { return x.getHandlerFunction() === 'lanjutkanPindahanFoto'; }); assert.ok(t);
  b.ctx.lanjutkanPindahanFoto({ triggerUid: t.getUniqueId() });
  assert.strictEqual(b.props.TERIMA_STATUS, 'siap'); assert.ok(n <= 3, 'salin: ' + n); assert.ok(!b.triggers.some(function (x) { return x.getHandlerFunction() === 'lanjutkanPindahanFoto'; }));
});
console.error = log;
console.log(passed + ' uji pindah akun lulus');
