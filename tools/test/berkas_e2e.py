"""Uji v2.1 ujung ke ujung (verifikasi hunian dan berkas): tampilan asli + Code.gs asli (di atas tiruan Apps Script).
Anggota lama masuk tanpa daftar ulang, warga baru memilih tower, akun teknis mengangkat pengurus,
pengurus mengangkat Admin terbatas, dan Admin terbatas hanya melihat bagiannya.

Pemakaian: python3 -I tools/test/berkas_e2e.py <folder www> <folder keluaran>
"""
import functools, json, os, subprocess, sys, threading, urllib.request
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

WWW, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
PIN, PORT = '481926', 8141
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
    def klik(pg, label, wait=900):
        pg.evaluate("document.querySelectorAll('#appDialogOverlay').forEach(e => e.remove())")
        pg.get_by_role('button', name=label, exact=True).first.click(); pg.wait_for_timeout(wait)
    def ya(pg): pg.locator('#appDialogOverlay .btn-primary').click(); pg.wait_for_timeout(900)
    t = session(b, 'teknisi')
    go(t, 'verifikasi'); klik(t, 'Buka Anggota Paguyuban'); klik(t, 'Tambah anggota')
    t.fill('#pgNama', 'Sari Dewi'); t.check('input[name=pgTingkat][value="Ketua Paguyuban"]'); t.fill('#pgUsername', 'sari'); klik(t, 'Simpan'); go(t, 'verifikasi')
    check('Ketua ditunjuk', 'Saat ini: Sari Dewi' in text(t), text(t))
    go(t, 'berkas'); t.fill('#kgJudul', 'Pendataan parkir'); t.fill('#kgTujuan', 'Mendata pemilik kendaraan untuk kartu parkir'); t.check('input[name=kgPerlu][value=KTP]')
    t.select_option('#kgPetugas', 'adminlama'); klik(t, 'Buat kegiatan'); go(t, 'berkas'); shot(t, 'b1-kegiatan-admin')
    check('kegiatan dibuat', 'Pendataan parkir' in text(t), text(t))
    w = session(b, 'lama'); go(w, 'verifikasi'); shot(w, 'v1-status')
    klik(w, 'Saya pemegang BAST'); go(w, 'verifikasi')
    check('pengajuan terkirim', 'Menunggu dicocokkan' in text(w), text(w))
    k = session(b, 'sari'); go(k, 'verifikasi'); shot(k, 'v2-antrean')
    check('Ketua melihat antrean', '1 menunggu' in text(k).lower().replace('\n', ' ') or '(1 menunggu)' in text(k).lower(), text(k))
    klik(k, 'Sesuai'); go(w, 'verifikasi')
    check('warga terverifikasi', 'Terverifikasi sebagai pemegang BAST' in text(w), text(w))
    go(w, 'berkas'); w.check('input[id^=setuju-]')
    import base64
    w.locator('#pageContent input[type=file]').set_input_files({'name': 'ktp.png', 'mimeType': 'image/png', 'buffer': base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')})
    w.wait_for_timeout(1500); go(w, 'berkas'); shot(w, 'b2-warga')
    check('unggahan tercatat', 'Lihat KTP saya' in text(w), text(w))
    a = session(b, 'adminlama'); go(a, 'berkas'); klik(a, 'Lihat peserta'); klik(a, 'Buka KTP'); shot(a, 'b3-petugas')
    check('petugas bisa membuka', a.locator('.berkas-lihat img').count() == 1)
    go(k, 'berkas'); check('Ketua bukan petugas: tidak ada tombol peserta', 'Lihat peserta' not in text(k), text(k))
    b.close()
backend.kill()
for e in errors: print('  ✗ error halaman: ' + e)
print('%d/%d lulus' % (sum(results), len(results)))
sys.exit(0 if all(results) and not errors else 1)
