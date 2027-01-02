// Menjalankan Code.gs asli di atas tiruan Apps Script lewat HTTP, untuk uji tampilan ujung ke ujung.
// Pemakaian: node tools/test/server-tiruan.cjs <port>
'use strict';
const http = require('http'), path = require('path');
const { createContext } = require('./gas-mock.cjs');
const PIN = '481926', now = Date.now();
const asp = function (id, owner, nama, kategori, tower, place, detail) { return [id, new Date(now - 2 * 3600000), owner, owner, nama, 'Penghuni BAST', '05', '0501', '6281234567890', 'Pengaduan', kategori, detail, 'Belum', 'Baru', tower, place, 'Tinggi', 'Area umum', '']; };
const e = createContext({ codePath: path.join(__dirname, '..', '..', 'gas', 'Code.gs'), now: now, http: function () { return { code: 200, body: '' }; }, sheets: {
  WargaBaru: [['Username', 'PIN', 'Nama', 'Nomor_WhatsApp', 'Status_Wisma', 'Lantai', 'Unit', 'Role', 'ProfileComplete'],
    ['lama', PIN, 'Warga Lama', '081234567890', 'Penghuni BAST', '20', '2001', 'user', 'true'],
    ['sari', PIN, 'Sari Dewi', '081298765432', 'Penghuni BAST', '12', '1207', 'user', 'true'],
    ['baru', PIN, '', '', '', '', '', 'user', 'false']],
  Admins: [['Username', 'PIN', 'Keterangan'], ['adminlama', PIN, 'Admin Lama']],
  ResetPinRequests: [['RequestID', 'Timestamp', 'Username', 'Nama', 'Status', 'ProcessedAt', 'ProcessedBy'], ['r0', new Date(now - 108 * 86400000), 'akunhilang', 'akunhilang', 'Menunggu', '', '']],
  SystemConfig: [['KEY', 'VALUE'], ['PrimaryColor', '#19B786']], AppInfo: [['Deskripsi', 'Penutup'], ['Ruang aspirasi dan layanan warga.', 'Paguyuban WAP']],
  RefData: [['Status_Wisma', 'Kategori'], ['Penghuni BAST', 'Keamanan'], ['Pengunjung', 'Kebersihan'], ['', 'Fasilitas']],
  Kepuasan: [['TimeStamp', 'Username', 'Kategori', 'Skor', 'Komentar']], NomorPenting: [['Nama', 'Nomor', 'Kategori'], ['Pos Satpam', '0215550100', 'Keamanan']],
  NomorDarurat: [['Kategori', 'Nama', 'Nomor'], ['Umum', 'Ambulans', '118']],
  'Data Aspirasi': [['ID', 'Timestamp', 'Username', 'Email_Pengisi', 'Nama', 'Status_Wisma', 'Lantai', 'Unit', 'Nomor_WhatsApp', 'Jenis_Aspirasi', 'Kategori', 'Detail_Aspirasi', 'Sudah_Ditindaklanjuti', 'StatusAspirasi', 'Tower', 'Lokasi_Tower', 'Prioritas', 'Lokasi_Masalah', 'Bukti_Pengaduan'],
    asp('A1', 'lama', 'Warga Lama', 'Keamanan', '', '', 'Lampu lorong lantai 20 mati'), asp('A2', 'sari', 'Sari Dewi', 'Keamanan', 'Tower 1', 'Tower 1', 'Pintu darurat Tower 1 macet'),
    asp('A3', 'sari', 'Sari Dewi', 'Kebersihan', 'Tower 1', 'Bersama', 'Sampah menumpuk di halaman bersama')]
} });
e.props.SUPER_ADMIN_USERNAME = 'teknisi'; e.props.SUPER_ADMIN_PIN_HASH = e.ctx.makePinHash_(PIN);
http.createServer(function (req, res) {
  let body = '';
  req.on('data', function (c) { body += c; });
  req.on('end', function () {
    if (req.url === '/sheets') { const o = {}; Object.keys(e.sheets).forEach(function (n) { o[n] = e.sheets[n].data; }); res.end(JSON.stringify(o)); return; }
    const out = e.ctx.doPost({ postData: { contents: body } });
    res.setHeader('Content-Type', 'application/json');
    res.end(typeof out === 'string' ? out : (out.getContent ? out.getContent() : (out.text || out.content || JSON.stringify(out))));
  });
}).listen(Number(process.argv[2]), '127.0.0.1', function () { console.log('siap'); });
