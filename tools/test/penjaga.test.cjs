// Uji v2.2: setiap fungsi yang bisa dipanggil dari luar ditembak dengan peran yang salah.
// Data di spreadsheet tidak boleh berubah dan tidak boleh ada jawaban berhasil.
// Jalankan: node tools/test/penjaga.test.cjs
'use strict';
const path = require('path'), fs = require('fs'), assert = require('assert');
const { createContext } = require('./gas-mock.cjs');
const CODE = path.join(__dirname, '..', '..', 'gas', 'Code.gs'), src = fs.readFileSync(CODE, 'utf8');
const names = src.match(/const TT2_API_NAMES = \[([\s\S]*?)\];/)[1].replace(/\/\/.*/g, '').match(/\w+/g);
const PIN = '481926', START = Date.UTC(2027, 0, 2, 3, 0, 0);
const PUBLIK = ['cekPindahan', 'getBootstrap', 'logoutSession', 'validateSession', 'registerUser', 'requestForgotPin', 'loginWithPin', 'getRefData', 'getRekapKepuasan', 'reportApkRelease'];
const H = ['Username', 'PIN', 'Nama', 'Nomor_WhatsApp', 'Status_Wisma', 'Lantai', 'Unit', 'Role', 'ProfileComplete', 'Tower'];
const W = function (u) { return [u, PIN, 'Nama ' + u, '628111111111', 'Penghuni BAST', '05', '0501', 'user', 'true', 'Tower 2']; };
function env() {
  const e = createContext({ codePath: CODE, now: START, http: function () { return { code: 200, body: '{}' }; }, sheets: {
    WargaBaru: [H, W('warga'), W('korban')],
    Admins: [['Username', 'PIN', 'Keterangan', 'Peran', 'Hak', 'AksesKategori', 'AksesTower'], ['bos', PIN, 'Bos', 'Super Admin', '', '', ''], ['kecil', PIN, 'K', 'Admin', 'kepuasan', '', '']],
    SystemConfig: [['KEY', 'VALUE']], RefData: [['Status_Wisma', 'Kategori'], ['Penghuni BAST', 'Keamanan']], AppInfo: [['Deskripsi', 'Penutup'], ['x', 'y']],
    Kepuasan: [['TimeStamp', 'Username', 'Kategori', 'Skor', 'Komentar']], NomorPenting: [['Nama', 'Nomor', 'Kategori'], ['Pos', '021', 'Umum']], NomorDarurat: [['Kategori', 'Nama', 'Nomor'], ['Umum', 'Damkar', '113']],
    'Data Aspirasi': [['ID', 'Timestamp', 'Username', 'Email_Pengisi', 'Nama', 'Nomor_WhatsApp', 'Kategori', 'Detail_Aspirasi', 'StatusAspirasi', 'Sudah_Ditindaklanjuti'], ['A1', new Date(START), 'korban', 'korban', 'Nama korban', '628999888777', 'Keamanan', 'RAHASIA-KORBAN', 'Baru', 'Belum']],
    ResetPinRequests: [['RequestID', 'Timestamp', 'Username', 'Nama', 'Status', 'ProcessedAt', 'ProcessedBy'], ['r1', new Date(START), 'korban', 'x', 'Menunggu', '', '']]
  } });
  e.props.SUPER_ADMIN_USERNAME = 'teknisi'; e.props.SUPER_ADMIN_PIN_HASH = e.ctx.makePinHash_(PIN);
  e.masuk = function (u) { const r = e.ctx.loginWithPin({ username: u, pin: PIN, remember: false }); assert.ok(r.success, r.message); return r.user.sessionToken; };
  return e;
}
const ISI = function (token) { return { sessionToken: token, adminUsername: 'bos', username: 'korban', id: 'A1', nama: 'Ubah', tingkat: 'Ketua Tim', tim: 'Tim', statusWisma: 'Penghuni BAST', lantai: '06', unit: '0601', tower: '1', pin: '739154', keterangan: 'x', akses: { super: true }, status: 'Diselesaikan', judul: 'Judul', isi: 'Isi pengumuman', config: { PrimaryColor: '#000000' }, rows: [], list: [], data: [], keputusan: 'sesuai', jenis: 'bast' }; };
const LINDUNG = ['WargaBaru', 'Admins', 'SystemConfig', 'NomorPenting', 'NomorDarurat', 'Data Aspirasi', 'ResetPinRequests', 'Pengurus'];
let n = 0;
function tembak(peran) {
  const butuh = names.filter(function (f) { return PUBLIK.indexOf(f) < 0; });
  butuh.forEach(function (f) {
    const e = env(), token = peran ? e.masuk(peran) : 'token-palsu';
    const potret = function () { return JSON.stringify(LINDUNG.map(function (s) { return e.sheets[s] ? e.sheets[s].data.filter(function (r, i) { return i > 0 && String(r[0]) !== peran; }) : null; })); };
    const awal = potret();
    [[ISI(token)], [token], ['korban', token], [token, 'korban'], [token, 'A1', true]].forEach(function (args) {
      const out = e.ctx.doPost({ postData: { contents: JSON.stringify({ fn: f, args: args }) } });
      const teks = typeof out === 'string' ? out : out.getContent ? out.getContent() : JSON.stringify(out), r = JSON.parse(teks);
      if (!peran) assert.ok(r.ok === false || (r.result && (r.result.success === false || r.result.authorized === false || r.result.error)), f + ' menjawab tanpa sesi: ' + teks.slice(0, 200));
      assert.ok(teks.indexOf('RAHASIA-KORBAN') < 0 && teks.indexOf('628999888777') < 0 && !/hmac256\$|"481926"/.test(teks), f + ' membocorkan data ke ' + (peran || 'anonim') + ': ' + teks.slice(0, 200));
      n++;
    });
    // ajukanVerifikasi/updateProfile hanya boleh menyentuh baris milik sendiri, yang dikecualikan dari potret.
    assert.strictEqual(potret(), awal, f + ' mengubah data orang lain sebagai ' + (peran || 'anonim'));
  });
  console.log('  ✓ ' + butuh.length + ' fungsi ditembak sebagai ' + (peran || 'anonim'));
}
console.log('Penjaga fungsi publik');
names.forEach(function (f) { assert.ok(new RegExp('^function ' + f + '\\(', 'm').test(src), f + ' ada di daftar API tetapi tidak ada fungsinya'); });
tembak(''); tembak('warga'); tembak('kecil');
['setKetuaVerifikator', 'rapikanPinTersimpan_', 'rapikanPinUnlocked_', 'menuCadangkan', 'getSheetData_', 'constructor', '__proto__'].forEach(function (f) {
  const e = env(), out = e.ctx.doPost({ postData: { contents: JSON.stringify({ fn: f, args: [] }) } });
  assert.ok(/Fungsi tidak dikenal/.test(typeof out === 'string' ? out : out.getContent ? out.getContent() : JSON.stringify(out)), f);
});
console.log(n + ' tembakan uji penjaga lulus');
