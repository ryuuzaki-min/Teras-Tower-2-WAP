// Uji v2.1: verifikasi hunian (Ketua + satu serumah) dan berkas kegiatan.
'use strict';
const path = require('path'), assert = require('assert');
const { createContext } = require('./gas-mock.cjs');
const PIN = '481926', START = Date.UTC(2027, 0, 2, 3, 0, 0);
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ✓ ' + name); }
const H = ['Username', 'PIN', 'Nama', 'Nomor_WhatsApp', 'Status_Wisma', 'Lantai', 'Unit', 'Role', 'ProfileComplete', 'Tower'];
const W = function (u, tower, lantai, unit) { return [u, PIN, 'Nama ' + u, '628111111111', 'Penghuni BAST', lantai, unit, 'user', 'true', 'Tower ' + tower]; };
const FOTO = { base64: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]).toString('base64'), mimeType: 'image/jpeg', fileName: 'ktp.jpg' };
function env() {
  const e = createContext({ codePath: path.join(__dirname, '..', '..', 'gas', 'Code.gs'), now: START, http: function () { return { code: 200, body: '{}' }; }, sheets: {
    WargaBaru: [H, W('ketua', 2, '10', '1001'), W('pemilik', 2, '05', '0501'), W('istri', 2, '05', '0501'), W('adik', 2, '05', '0501'), W('asing', 1, '05', '0501'), W('petugas', 2, '07', '0702'), W('lain', 2, '08', '0803')],
    Admins: [['Username', 'PIN', 'Keterangan', 'Peran', 'Hak', 'AksesKategori', 'AksesTower'], ['bos', PIN, 'Bos', 'Super Admin', '', '', ''], ['petugas', PIN, 'Petugas', 'Admin', 'informasi', '', ''], ['admin2', PIN, 'Admin 2', 'Admin', 'warga', '', '']],
    SystemConfig: [['KEY', 'VALUE']], RefData: [['Status_Wisma', 'Kategori'], ['Penghuni BAST', 'Keamanan']]
  } });
  e.props.SUPER_ADMIN_USERNAME = 'teknisi'; e.props.SUPER_ADMIN_PIN_HASH = e.ctx.makePinHash_(PIN);
  const tok = {};
  e.t = function (u) { if (!tok[u]) { const r = e.ctx.loginWithPin({ username: u, pin: PIN, remember: true }); assert.ok(r.success, u + ' ' + r.message); tok[u] = r.user.sessionToken; } return tok[u]; };
  e.call = function (fn, u, extra) { return e.ctx[fn](Object.assign({ sessionToken: e.t(u) }, extra)); };
  e.lihat = function (u) { return e.ctx.getVerifikasiHunian(e.t(u)); };
  return e;
}
// Ketua ditunjuk lewat Anggota Paguyuban: ubah datanya bila sudah ada, buat bila belum.
function jadikanKetua(e, oleh, username) {
  const ada = e.ctx.getPengurus(e.t(oleh)).data.find(function (p) { return p.tingkat === 'Ketua Paguyuban'; });
  const r = e.call('simpanPengurus', oleh, { id: ada ? ada.id : '', nama: 'Nama ' + username, tingkat: 'Ketua Paguyuban', username: username });
  assert.ok(r.success, r.message);
}
console.log('Verifikasi hunian dan berkas');

test('hanya Super Admin menunjuk Ketua; hanya satu Ketua; hanya Ketua yang memverifikasi', function () {
  const e = env();
  assert.throws(function () { jadikanKetua(e, 'admin2', 'admin2'); });
  jadikanKetua(e, 'bos', 'lain');
  jadikanKetua(e, 'bos', 'ketua');
  assert.strictEqual(e.lihat('lain').antrean, null);
  assert.ok(e.call('ajukanVerifikasi', 'pemilik', { jenis: 'bast' }).success);
  ['bos', 'lain', 'admin2', 'pemilik'].forEach(function (u) { assert.strictEqual(e.call('putuskanBast', u, { username: 'pemilik', keputusan: 'sesuai' }).success, false, u); });
  assert.strictEqual(e.lihat('ketua').antrean.length, 1);
  assert.strictEqual(e.lihat('ketua').antrean[0].nomorWhatsApp, undefined);
  assert.ok(e.call('putuskanBast', 'ketua', { username: 'pemilik', keputusan: 'sesuai' }).success);
  assert.strictEqual(e.lihat('pemilik').saya.status, 'Terverifikasi');
});

function siap() {
  const e = env();
  jadikanKetua(e, 'bos', 'ketua');
  e.call('ajukanVerifikasi', 'pemilik', { jenis: 'bast' }); e.call('putuskanBast', 'ketua', { username: 'pemilik', keputusan: 'sesuai' });
  return e;
}
test('serumah: satu orang, disetujui pemegang BAST unit yang sama', function () {
  const e = siap();
  assert.strictEqual(e.call('ajukanVerifikasi', 'asing', { jenis: 'serumah' }).success, false, 'tower lain');
  assert.ok(e.call('ajukanVerifikasi', 'istri', { jenis: 'serumah' }).success);
  assert.ok(e.call('ajukanVerifikasi', 'adik', { jenis: 'serumah' }).success);
  assert.strictEqual(e.call('putuskanSerumah', 'adik', { username: 'istri', keputusan: 'setuju' }).success, false);
  assert.strictEqual(e.call('putuskanSerumah', 'ketua', { username: 'istri', keputusan: 'setuju' }).success, false);
  assert.ok(e.call('putuskanSerumah', 'pemilik', { username: 'istri', keputusan: 'setuju' }).success);
  assert.strictEqual(e.call('putuskanSerumah', 'pemilik', { username: 'adik', keputusan: 'setuju' }).success, false, 'batas 1');
  assert.strictEqual(e.lihat('istri').saya.status, 'Serumah');
  assert.strictEqual(e.call('putuskanSerumah', 'istri', { username: 'adik', keputusan: 'setuju' }).success, false, 'serumah tidak berhak menyetujui');
  assert.ok(e.call('putuskanSerumah', 'ketua', { username: 'istri', keputusan: 'cabut' }).success);
  assert.strictEqual(e.lihat('istri').saya.status, '');
});
test('satu unit satu pemegang BAST; pindah unit atau ganti nama menggugurkan', function () {
  const e = siap();
  e.call('ajukanVerifikasi', 'adik', { jenis: 'bast' });
  assert.strictEqual(e.call('putuskanBast', 'ketua', { username: 'adik', keputusan: 'sesuai' }).success, false);
  e.call('ajukanVerifikasi', 'istri', { jenis: 'serumah' }); e.call('putuskanSerumah', 'pemilik', { username: 'istri', keputusan: 'setuju' });
  const base = { nama: 'Nama pemilik', statusWisma: 'Penghuni BAST', tower: '2', lantai: '05', unit: '0501', nomorWhatsApp: '08111111111' };
  assert.ok(e.call('updateProfile', 'pemilik', base).success);
  assert.strictEqual(e.lihat('pemilik').saya.status, 'Terverifikasi', 'simpan tanpa perubahan');
  assert.ok(e.call('updateProfile', 'pemilik', Object.assign({}, base, { lantai: '06', unit: '0601' })).success);
  assert.strictEqual(e.lihat('pemilik').saya.status, ''); assert.strictEqual(e.lihat('istri').saya.status, '');
});
test('akun Ketua dihapus: hak verifikasi ikut hilang', function () {
  const e = siap();
  assert.ok(e.call('deleteMyAccount', 'ketua', { konfirmasi: 'HAPUS', pin: PIN }).success);
  assert.strictEqual(e.lihat('pemilik').ketua, '');
});

const ISO = '2027-01-10';
function kegiatan(e, extra) { return e.call('buatKegiatanBerkas', 'bos', Object.assign({ judul: 'Pendataan parkir', tujuan: 'Mendata pemilik kendaraan untuk kartu parkir', perlu: ['KTP'], tower: '2', batas: ISO, simpanHari: 14, petugas: 'petugas' }, extra)); }
const idOf = function (e) { return e.ctx.getKegiatanBerkas(e.t('bos')).items[0].id; };
const berkasCount = function (e) { return Object.values(e.drive.files).filter(function (f) { return !f.sheets && !f.deleted && !f.trashed; }).length; };

test('hanya Super Admin membuat kegiatan, dengan batas waktu yang wajar', function () {
  const e = env();
  assert.throws(function () { e.call('buatKegiatanBerkas', 'petugas', {}); });
  assert.strictEqual(kegiatan(e, { simpanHari: 60 }).success, false);
  assert.strictEqual(kegiatan(e, { batas: '2026-12-01' }).success, false);
  assert.strictEqual(kegiatan(e, { petugas: 'lain' }).success, false);
  assert.strictEqual(kegiatan(e, { perlu: [] }).success, false);
  assert.ok(kegiatan(e).success);
});
test('unggah butuh persetujuan; hanya pemilik dan petugas yang bisa membuka', function () {
  const e = env(); kegiatan(e); const id = idOf(e);
  const up = { id: id, jenis: 'KTP', file: FOTO, setuju: true };
  assert.strictEqual(e.call('unggahBerkas', 'pemilik', Object.assign({}, up, { setuju: false })).success, false);
  assert.strictEqual(e.call('unggahBerkas', 'pemilik', Object.assign({}, up, { jenis: 'KK' })).success, false);
  assert.strictEqual(e.call('unggahBerkas', 'asing', up).success, false, 'tower lain');
  assert.ok(e.call('unggahBerkas', 'pemilik', up).success);
  assert.ok(e.call('unggahBerkas', 'pemilik', up).success);
  assert.strictEqual(berkasCount(e), 1, 'unggah ulang mengganti');
  const q = { id: id, username: 'pemilik', jenis: 'KTP' };
  ['bos', 'ketua', 'admin2', 'lain', 'teknisi'].forEach(function (u) {
    assert.strictEqual(e.call('lihatBerkas', u, q).success, false, u);
    assert.strictEqual(e.ctx.getPesertaBerkas(e.t(u), id).success, false, u);
  });
  assert.ok(e.call('lihatBerkas', 'pemilik', q).success);
  assert.strictEqual(e.call('lihatBerkas', 'petugas', q).base64, FOTO.base64);
  assert.strictEqual(e.ctx.getPesertaBerkas(e.t('petugas'), id).peserta.length, 1);
  assert.ok(e.sheets.AuditLog.data.some(function (r) { return r[1] === 'LIHAT_BERKAS' && r[2] === 'petugas'; }));
  assert.strictEqual(JSON.stringify(e.ctx.getKegiatanBerkas(e.t('lain'))).indexOf('file-'), -1, 'id file tidak pernah dikirim');
});
test('petugas yang dicabut kehilangan akses', function () {
  const e = env(); kegiatan(e); const id = idOf(e);
  e.call('unggahBerkas', 'pemilik', { id: id, jenis: 'KTP', file: FOTO, setuju: true });
  const token = e.t('petugas');
  e.sheets.Admins.data.splice(2, 1); e.clearCache();
  let ok = false;
  try { ok = e.ctx.lihatBerkas({ sessionToken: token, id: id, username: 'pemilik', jenis: 'KTP' }).success; } catch (err) { ok = false; }
  assert.strictEqual(ok, false);
});
test('terhapus otomatis setelah masa simpan; sebelum itu tetap ada', function () {
  const e = env(); kegiatan(e); const id = idOf(e);
  e.call('unggahBerkas', 'pemilik', { id: id, jenis: 'KTP', file: FOTO, setuju: true });
  e.advance(20 * 86400000); assert.strictEqual(e.ctx.hapusBerkasKedaluwarsa_(), 0);
  e.advance(5 * 86400000); assert.strictEqual(e.ctx.hapusBerkasKedaluwarsa_(), 1);
  assert.strictEqual(berkasCount(e), 0); assert.strictEqual(e.sheets.BerkasWarga.data.length, 1);
  const h = e.sheets.KegiatanBerkas.data; assert.strictEqual(h[1][h[0].indexOf('Status')], 'Dihapus');
});
test('Drive API menolak: file masuk Sampah; hapus sendiri, tutup kegiatan, dan hapus akun membersihkan', function () {
  const e = env(); e.drive.deleteCode = 403; kegiatan(e, { perlu: ['KTP', 'KK'] }); const id = idOf(e);
  const up = function (u, jenis) { return e.call('unggahBerkas', u, { id: id, jenis: jenis, file: FOTO, setuju: true }); };
  up('pemilik', 'KTP'); up('pemilik', 'KK'); up('istri', 'KTP'); up('lain', 'KTP');
  assert.ok(e.call('hapusBerkasSaya', 'istri', { id: id }).success); assert.strictEqual(berkasCount(e), 3);
  assert.ok(e.call('deleteMyAccount', 'pemilik', { konfirmasi: 'HAPUS', pin: PIN }).success); assert.strictEqual(berkasCount(e), 1);
  assert.ok(e.call('tutupKegiatanBerkas', 'bos', { id: id }).success); assert.strictEqual(berkasCount(e), 0);
  assert.strictEqual(e.ctx.getKegiatanBerkas(e.t('lain')).items.length, 0);
});
test('Ketua terlindung: Admin Data Warga tidak bisa mereset PIN, mengubah, atau menghapusnya', function () {
  const e = siap();
  assert.strictEqual(e.call('resetPin', 'admin2', { username: 'ketua' }).success, false);
  assert.strictEqual(e.call('deleteWarga', 'admin2', { username: 'ketua' }).success, false);
  assert.strictEqual(e.call('updateWargaByAdmin', 'admin2', { username: 'ketua', nama: 'X', statusWisma: 'Penghuni BAST', tower: '2', lantai: '10', unit: '1001' }).success, false);
  assert.ok(e.call('resetPin', 'admin2', { username: 'lain' }).success);
  assert.ok(e.call('resetPin', 'bos', { username: 'ketua' }).success);
});
test('PIN direset pengurus: foto KTP warga itu dihapus dulu', function () {
  const e = env(); kegiatan(e); const id = idOf(e);
  e.call('unggahBerkas', 'pemilik', { id: id, jenis: 'KTP', file: FOTO, setuju: true }); e.call('unggahBerkas', 'lain', { id: id, jenis: 'KTP', file: FOTO, setuju: true });
  assert.ok(e.call('resetPin', 'admin2', { username: 'pemilik' }).success);
  assert.strictEqual(berkasCount(e), 1);
});
test('unggah ke Drive terjadi di luar kunci; gagal mencatat tidak meninggalkan file', function () {
  const e = env(); kegiatan(e); const id = idOf(e), t = e.t('pemilik'), lock = e.ctx.LockService.getScriptLock;
  e.ctx.LockService.getScriptLock = function () { return { waitLock: function () { throw new Error('sibuk'); }, releaseLock: function () {} }; };
  const r = e.ctx.unggahBerkas({ sessionToken: t, id: id, jenis: 'KTP', file: FOTO, setuju: true });
  e.ctx.LockService.getScriptLock = lock;
  assert.strictEqual(r.success, false); assert.strictEqual(berkasCount(e), 0);
});
console.log(passed + ' uji verifikasi dan berkas lulus');
