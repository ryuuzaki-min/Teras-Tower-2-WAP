"""Uji v2.2 ujung ke ujung: anggota paguyuban, notifikasi yang bisa diselesaikan, dan kolom PIN berkeyboard angka.

Pemakaian: python3 -I tools/test/pengurus_e2e.py <folder www> <folder keluaran>
"""
import functools, json, os, subprocess, sys, threading, urllib.request
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

WWW, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
PIN, PORT = '481926', 8151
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
    def bersih(pg): pg.evaluate("document.querySelectorAll('#appDialogOverlay').forEach(e => e.remove())")
    def klik(pg, label, wait=900):
        bersih(pg); pg.get_by_role('button', name=label, exact=True).first.click(); pg.wait_for_timeout(wait)
    def ya(pg): pg.locator('#appDialogOverlay .app-dialog-actions button:not(.app-dialog-cancel)').last.click(); pg.wait_for_timeout(1000)
    def dialog(pg): return pg.locator('#appDialogOverlay').inner_text() if pg.locator('#appDialogOverlay').count() else ''
    def api(fn, *args): return json.loads(call_backend(json.dumps({'fn': fn, 'args': list(args)}).encode()))

    # PIN: semua kolom memakai keyboard angka dan tetap tersamar
    PINCEK = "ids => ids.map(id => { const e = document.getElementById(id); const c = getComputedStyle(e); return [e.type, e.inputMode, e.autocomplete, c.webkitTextSecurity].join('|'); })"
    t = session(b, 'teknisi')
    HARAP = 'tel|numeric|off|disc'
    check('PIN masuk dan daftar: keyboard angka', all(x == HARAP for x in t.evaluate(PINCEK, ['loginPin', 'regPin', 'regPinConfirm'])), t.evaluate(PINCEK, ['loginPin', 'regPin', 'regPinConfirm']))
    w = session(b, 'lama'); go(w, 'profil')
    check('PIN ganti dan hapus akun: keyboard angka', all(x == HARAP for x in w.evaluate(PINCEK, ['pinLama', 'pinBaru', 'pinBaruUlang', 'deleteAccountPin'])), w.evaluate(PINCEK, ['pinLama', 'pinBaru', 'pinBaruUlang', 'deleteAccountPin']))
    w.evaluate("toggleChangePinForm(true)"); w.fill('#pinLama', '481926'); w.locator('#changePinForm .pin-eye').first.click()
    check('tombol mata memperlihatkan PIN', w.evaluate("getComputedStyle(document.getElementById('pinLama')).webkitTextSecurity") == 'none' and w.input_value('#pinLama') == '481926')
    x = session(b, 'bukanakun'); check('layar masuk rapi', x.locator('#loginPin').is_visible()); shot(x, 'p0-masuk'); x.context.close()
    go(t, 'kelolaAdmin'); klik(t, 'Tambah Admin'); check('PIN Admin baru: keyboard angka', t.evaluate(PINCEK, ['newAdminPin'])[0] == HARAP)

    # Anggota paguyuban
    go(t, 'kartuPengelolaan'); check('menu ada untuk Super Admin', 'Anggota Paguyuban' in cards(t), cards(t))
    go(t, 'pengurus'); check('daftar kosong memberi petunjuk', 'Mulai dari Ketua Paguyuban' in text(t), text(t))
    klik(t, 'Tambah anggota'); shot(t, 'p1-tambah')
    klik(t, 'Simpan', 300); check('nama wajib', 'Isi namanya' in dialog(t), dialog(t)); bersih(t)
    t.fill('#pgNama', 'Budi Santoso'); t.check('input[name=pgTingkat][value="Koordinator Tower"]')
    check('tower tampil, tim tidak', t.is_visible('#pgTower') and not t.is_visible('#pgTim'))
    check('tanpa akun, hak terkunci', t.is_disabled('#pgKelola') and not t.is_visible('#pgAkses'))
    klik(t, 'Simpan', 300); check('tower wajib untuk koordinator', 'Pilih tower' in dialog(t), dialog(t)); bersih(t)
    t.select_option('#pgTower', '2'); t.fill('#pgUsername', 'lama'); check('pemilik akun terlihat', 'Warga Lama' in t.inner_text('#pgAkunHint'), t.inner_text('#pgAkunHint'))
    t.check('#pgKelola'); pilih = lambda n: t.evaluate("n => [...document.querySelectorAll('input[name=' + n + ']:checked')].map(e => e.value).join()", n)
    check('saran hak koordinator: aspirasi dan warga di towernya', pilih('accessHak') == 'aspirasi,warga' and pilih('accessTower') == '2', pilih('accessHak') + '/' + pilih('accessTower'))
    shot(t, 'p2-koordinator'); klik(t, 'Simpan'); check('tersimpan dan diminta masuk lagi', 'masuk lagi' in dialog(t), dialog(t)); bersih(t)
    for nama, tingkat, tim in [('Citra Lestari', 'Ketua Tim', 'Keamanan'), ('Dedi', 'Anggota Tim', 'Keamanan'), ('Eka', 'Anggota Tim', 'constructor')]:
        klik(t, 'Tambah anggota'); t.fill('#pgNama', nama); t.check('input[name=pgTingkat][value="%s"]' % tingkat); t.fill('#pgTim', tim); klik(t, 'Simpan'); bersih(t)
    isi = text(t).lower(); check('dikelompokkan per tingkat dan tim, Ketua Tim lebih dulu', 0 < isi.find('budi santoso') < isi.find('tim keamanan') < isi.find('citra') < isi.find('dedi') and 'tim constructor' in isi, isi)
    shot(t, 'p3-daftar')
    k = session(b, 'lama'); check('koordinator melihat menu pengelolaan, tanpa Anggota Paguyuban', k.evaluate("currentUser.isAdmin && !currentUser.isSuperAdmin")); go(k, 'kartuPengelolaan')
    check('menu sesuai hak', 'Kelola Warga' in cards(k) and 'Anggota Paguyuban' not in cards(k), cards(k)); go(k, 'pengurus'); check('halaman tertutup baginya', 'Budi Santoso' not in text(k), text(k))

    # Notifikasi
    api('requestForgotPin', {'username': 'sari'})
    go(t, 'notifikasi', 1200); isi = text(t); shot(t, 'p4-notifikasi')
    check('permintaan akun terhapus tidak tampil', 'akunhilang' not in isi, isi); check('permintaan nyata tampil', '@sari' in isi, isi)
    klik(t, 'Tutup tanpa mengganti PIN', 300); ya(t); bersih(t); go(t, 'notifikasi', 1200); check('ditutup: hilang dari daftar', '@sari' not in text(t), text(t))
    go(k, 'notifikasi', 1200); check('hilang juga di admin lain', '@sari' not in text(k), text(k))

    # Hapus mencabut hak
    go(t, 'pengurus'); klik(t, 'Hapus', 300); check('peringatan hak ikut dicabut', 'ikut dicabut' in dialog(t), dialog(t)); ya(t); bersih(t); go(t, 'pengurus')
    check('terhapus', 'Budi Santoso' not in text(t), text(t)); z = session(b, 'lama'); check('kembali menjadi warga biasa', z.evaluate("currentUser.isAdmin") is False)
    lebar = t.evaluate("document.documentElement.scrollWidth <= innerWidth"); check('tidak melebar ke samping', lebar)
    b.close()
backend.kill()
for e in errors: print('  ✗ error halaman: ' + e)
print('%d/%d uji anggota lulus' % (sum(results), len(results)))
sys.exit(0 if all(results) and not errors else 1)
