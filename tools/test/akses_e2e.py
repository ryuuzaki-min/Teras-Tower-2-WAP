"""Uji v25 ujung ke ujung: tampilan asli + Code.gs asli (di atas tiruan Apps Script).
Anggota lama masuk tanpa daftar ulang, warga baru memilih tower, akun teknis mengangkat pengurus,
pengurus mengangkat Admin terbatas, dan Admin terbatas hanya melihat bagiannya.

Pemakaian: python3 -I tools/test/akses_e2e.py <folder www> <folder keluaran>
"""
import functools, json, os, subprocess, sys, threading, urllib.request
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

WWW, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
PIN, PORT = '481926', 8137
here = os.path.dirname(os.path.abspath(__file__))
backend = subprocess.Popen(['node', os.path.join(here, 'server-tiruan.cjs'), str(PORT)], stdout=subprocess.PIPE)
backend.stdout.readline()


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass


web = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=WWW))
threading.Thread(target=web.serve_forever, daemon=True).start()
BASE = 'http://127.0.0.1:%d/' % web.server_address[1]


def call_backend(data):
    return urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:%d/' % PORT, data=data), timeout=20).read()


def sheets(): return json.loads(urllib.request.urlopen('http://127.0.0.1:%d/sheets' % PORT).read())


results, errors = [], []


def check(name, ok, detail=''):
    results.append(bool(ok))
    print(('  ✓ ' if ok else '  ✗ ') + name + ('' if ok else '  — ' + str(detail)[:400]))


def session(browser, username, pin=PIN):
    ctx = browser.new_context(service_workers='block', viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    ctx.route('https://script.google.com/**', lambda r: r.fulfill(status=200, content_type='application/json', body=call_backend((r.request.post_data or '{}').encode())))
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(username + ': ' + str(e)))
    page.goto(BASE)
    page.wait_for_selector('#loginScreen', state='visible')
    page.fill('#loginUsername', username); page.fill('#loginPin', pin); page.click('#btnLogin')
    page.wait_for_timeout(700)
    return page


def go(page, name, wait=600):
    page.evaluate("document.querySelectorAll('#appDialogOverlay').forEach(e => e.remove())")
    page.evaluate("navigateTo('%s')" % name); page.wait_for_timeout(wait)


def shot(page, name): page.screenshot(path=os.path.join(OUT, name + '.png'), full_page=True)
def text(page): return page.inner_text('#pageContent')
def cards(page): return [t.strip() for t in page.locator('.beranda-card-title').all_inner_texts()]


with sync_playwright() as p:
    b = p.chromium.launch()
    print('Warga')
    pg = session(b, 'lama'); shot(pg, '01-beranda-warga')
    check('anggota lama langsung masuk tanpa daftar ulang', pg.is_visible('#mainScreen') and not pg.is_visible('#profileScreen'))
    go(pg, 'profil'); shot(pg, '02-profil')
    check('profil lama tercatat Tower 2 lantai 20', pg.input_value('#editTower') == '2' and pg.input_value('#editLantai') == '20')
    pg.select_option('#editTower', '1')
    check('pindah ke Tower 1: pilihan lantai berhenti di 16', pg.locator('#editLantai option').last.get_attribute('value') == '16' and pg.input_value('#editLantai') == '')
    go(pg, 'form'); pg.click('.jenis-tile[data-value="Pengaduan"]'); pg.wait_for_timeout(200); shot(pg, '03-form-aspirasi')
    check('formulir aspirasi memilih tower sendiri sebagai awal', pg.input_value('#f_tower_masalah') == '2')
    go(pg, 'menuUser'); shot(pg, '04-menu-warga')

    pg = session(b, 'baru')
    check('warga baru diminta melengkapi profil', pg.is_visible('#profileScreen'))
    pg.fill('#profNama', 'Warga Baru'); pg.fill('#profWA', '081211112222'); pg.select_option('#profStatus', 'Penghuni BAST'); pg.wait_for_timeout(150)
    pg.click('#btnSaveProfile')
    check('tanpa tower tidak bisa disimpan', 'Tower' in pg.inner_text('#profileErrorText'))
    pg.select_option('#profTower', '3'); pg.select_option('#profLantai', '16'); pg.select_option('#profUnitSuffix', '45'); shot(pg, '05-lengkapi-profil')
    pg.click('#btnSaveProfile'); pg.wait_for_timeout(600)
    row = [r for r in sheets()['WargaBaru'] if r[0] == 'baru'][0]
    check('tersimpan sebagai Tower 3 unit 1645', 'Tower 3' in row and '1645' in row, row)

    print('Akun teknis')
    tek = session(b, 'teknisi'); go(tek, 'kartuPengelolaan'); shot(tek, '06-teknis-sebelum')
    check('sebelum ada pengurus, menu lengkap', 'Kelola Warga' in cards(tek) and 'Log Sistem' in cards(tek), cards(tek))
    go(tek, 'kelolaAdmin'); shot(tek, '07-kelola-admin-awal')
    check('ada penjelasan hak akan dibatasi', 'otomatis terbatas' in text(tek))
    tek.click('text=Tambah Admin'); tek.wait_for_timeout(200)
    tek.fill('#newAdminUsername', 'ketua'); tek.fill('#newAdminPin', PIN); tek.fill('#newAdminKeterangan', 'Rina, Ketua Paguyuban')
    tek.check('input[name=accessRole][value=super]'); shot(tek, '08-angkat-super')
    tek.click('#btnSaveAccess'); tek.wait_for_timeout(200)
    check('diminta konfirmasi', tek.is_visible('#appDialogOverlay')); tek.screenshot(path=os.path.join(OUT, '09-konfirmasi.png'))
    tek.click('#appDialogOverlay .btn-primary'); tek.wait_for_timeout(1200)
    go(tek, 'kartuPengelolaan'); shot(tek, '10-teknis-sesudah')
    check('sesudahnya menu teknis saja', sorted(cards(tek)) == sorted(['Kelola Admin', 'Kelola Aplikasi', 'Log Sistem', 'Log Pengelolaan']), cards(tek))
    go(tek, 'kelolaWarga'); check('halaman warga tidak terbuka', 'Warga Lama' not in text(tek))
    for name in ('beranda', 'notifikasi', 'customized', 'diagnostics', 'logPengelolaan', 'kelolaAdmin', 'riwayatNotifikasi', 'kartuPribadi', 'faq', 'kalenderKerja'): go(tek, name, 350)

    print('Super Admin Pengurus')
    ket = session(b, 'ketua'); shot(ket, '11-beranda-pengurus'); go(ket, 'kartuPengelolaan'); shot(ket, '12-pengurus-menu')
    check('pengurus: kerja harian ada, Log Sistem tidak', 'Kelola Warga' in cards(ket) and 'Kelola Admin' in cards(ket) and 'Log Sistem' not in cards(ket), cards(ket))
    go(ket, 'kelolaWarga'); ket.wait_for_timeout(300); shot(ket, '13-kelola-warga')
    ket.evaluate("toggleAdminStatus('sari')"); ket.wait_for_timeout(700)
    ket.check('input[name=accessHak][value=aspirasi]'); ket.wait_for_timeout(150)
    ket.uncheck('input[name=accessKategori][value=Kebersihan]'); ket.uncheck('input[name=accessKategori][value=Fasilitas]')
    ket.uncheck('input[name=accessTower][value="2"]'); ket.uncheck('input[name=accessTower][value="3"]'); shot(ket, '14-atur-hak')
    ket.click('#btnSaveAccess'); ket.wait_for_timeout(1200)
    check('warga diangkat menjadi Admin terbatas', [r for r in sheets()['Admins'] if r[0] == 'sari'][0][3:] == ['Admin', 'aspirasi', 'Keamanan', 'Tower 1'], sheets()['Admins'])
    go(ket, 'kelolaAdmin'); shot(ket, '15-daftar-admin')
    check('daftar menjelaskan hak tiap Admin', 'Aspirasi · Tower 1 · kategori Keamanan' in text(ket) and 'belum diatur' in text(ket), text(ket))
    go(ket, 'admin'); shot(ket, '16-aspirasi-pengurus')
    check('pengurus melihat semua aspirasi', ket.locator('.admin-aspirasi-card').count() == 3)
    ket.select_option('#adminTowerFilter', 'Bersama')
    check('saringan tower berfungsi', ket.locator('.admin-aspirasi-card:visible').count() == 1)

    print('Admin terbatas')
    adm = session(b, 'sari'); shot(adm, '17-beranda-admin'); go(adm, 'kartuPengelolaan'); shot(adm, '18-admin-menu')
    check('hanya menu bidangnya', sorted(cards(adm)) == sorted(['Kelola Aspirasi', 'Log Pengelolaan']), cards(adm))
    check('batas hak dijelaskan', 'Tower 1' in text(adm) and 'Keamanan' in text(adm))
    go(adm, 'admin'); shot(adm, '19-aspirasi-admin')
    check('hanya aspirasi Keamanan Tower 1', adm.locator('.admin-aspirasi-card').count() == 1 and 'Pintu darurat' in text(adm))
    go(adm, 'kelolaWarga'); check('membuka paksa Kelola Warga ditolak', 'Warga Lama' not in text(adm) and adm.is_visible('#pageContent'))
    for name in ('beranda', 'notifikasi', 'logPengelolaan', 'kartuPribadi', 'faq', 'jelajahSekitar', 'apresiasi', 'papanTindakLanjut', 'kalenderKerja', 'profil'): go(adm, name, 350)
    go(adm, 'admin')
    ket.evaluate("adminPageData=null"); go(ket, 'kelolaAdmin'); ket.evaluate("openAdminEditor('ubah','sari')"); ket.wait_for_timeout(200)
    ket.uncheck('input[name=accessHak][value=aspirasi]'); ket.check('input[name=accessHak][value=kontak]'); ket.click('#btnSaveAccess'); ket.wait_for_timeout(900)
    adm.reload(); adm.wait_for_timeout(1200); go(adm, 'kartuPengelolaan')
    check('hak yang diubah berlaku saat aplikasi dibuka lagi, tanpa masuk ulang', 'Nomor Penting' in cards(adm) and 'Kelola Aspirasi' not in cards(adm), cards(adm))
    old = session(b, 'adminlama'); go(old, 'kartuPengelolaan')
    check('Admin lama yang belum diatur tetap bekerja seperti biasa', 'Kelola Warga' in cards(old) and 'Kelola Aspirasi' in cards(old) and 'Kelola Admin' not in cards(old), cards(old))
    check('tanpa galat JavaScript', not errors, errors)
    b.close()
backend.kill(); web.shutdown()
print('%d/%d uji akses lulus' % (sum(results), len(results)))
sys.exit(0 if all(results) else 1)
