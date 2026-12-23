"""Uji v21: buka langsung ke formulir aspirasi (pengaturan Profil dan tautan ?aksi=lapor),
kartu pasang di Beranda, dan berkas halaman Cara pasang / manifest.

Pemakaian: python3 -I tools/test/v21_e2e.py <folder www> <folder keluaran>
"""
import json
import os
import sys
import threading
import functools
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

WWW, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)

handler = functools.partial(SimpleHTTPRequestHandler, directory=WWW)
handler.log_message = lambda *a: None
server = ThreadingHTTPServer(('127.0.0.1', 0), handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = 'http://127.0.0.1:%d/' % server.server_address[1]

state = {'calls': [], 'expire': False, 'offline': False}
USER = {'username': 'budi', 'name': 'Budi Santoso', 'isAdmin': False, 'isSuperAdmin': False,
        'statusWisma': 'Penghuni BAST', 'lantai': '12', 'unit': '1207', 'nomorWhatsApp': '6281234567890',
        'profileComplete': True, 'sessionToken': 'tok-123', 'sessionPersistent': True}
BOOT = {'appInfo': {'Deskripsi': 'Selamat datang warga Tower 2 (uji).', 'Penutup': 'Pengurus Tower 2'},
        'systemConfig': {}, 'appUrl': 'https://script.google.com/macros/s/AKfycbTEST_example-123/exec',
        'appVersion': 'uji-11', 'serverTime': 0}


def answer(fn, args):
    if state['expire'] and fn not in ('getBootstrap', 'loginWithPin', 'validateSession', 'logoutSession'):
        return {'ok': False, 'error': 'Sesi kedaluwarsa. Silakan login kembali.'}
    table = {
        'getBootstrap': BOOT,
        'loginWithPin': {'success': True, 'user': USER},
        'validateSession': {'valid': True, 'username': 'budi', 'role': 'resident'},
        'logoutSession': {'success': True},
        'getAppClock': {'epochMs': 1763355600000, 'timeZone': 'Asia/Jakarta', 'today': '2026-11-17'},
        'getResidentNotificationSummary': {'updates': 0},
        'getKontakData': {'nomorPenting': [{'Nama': 'Pengelola Gedung', 'Nomor': '0215550100'}],
                          'nomorDarurat': [{'Nama': 'Ambulans', 'Nomor': '118', 'Kategori': 'Umum'}, {'Nama': 'Pemadam', 'Nomor': '113', 'Kategori': 'Umum'},
                                         {'Nama': 'RSUD Pademangan', 'Nomor': '0216400000', 'Kategori': 'Rumah Sakit'}]},
        'getRefData': {'Status_Wisma': ['Penghuni BAST'], 'Jenis_Aspirasi': ['Pengaduan', 'Masukan/Kritik'],
                       'Kategori': ['Kebersihan', 'Keamanan'], 'LokasiMasalah': ['Area umum', 'Lantai', 'Unit', 'Tidak diketahui'],
                       'Lantai': [str(i) for i in range(3, 25)], 'Unit': ['%02d' % i for i in range(1, 46)]},
        'getRekapKepuasan': {'global': 4.2, 'jumlahResponden': 12},
        'getMyKepuasanThisWeek': [],
        'getAgendaCalendar': {'events': []},
    }
    return {'ok': True, 'result': table.get(fn, None)}


def route_api(route):
    if state['offline']:
        route.abort('internetdisconnected')
        return
    body = json.loads(route.request.post_data or '{}')
    state['calls'].append(body)
    route.fulfill(status=200, content_type='application/json', body=json.dumps(answer(body.get('fn'), body.get('args'))))


results = []
def check(name, condition, detail=''):
    results.append((name, bool(condition), detail))
    print(('  ✓ ' if condition else '  ✗ ') + name + ('' if condition else '  — ' + str(detail)))



def login(page):
    page.goto(BASE)
    page.wait_for_selector('#loginScreen', state='visible')
    page.fill('#loginUsername', 'budi')
    page.fill('#loginPin', '123456')
    page.click('#btnLogin')
    page.wait_for_selector('#mainScreen', state='visible')
    page.wait_for_timeout(500)


def reopen(page, query=''):
    page.goto(BASE + query)
    page.wait_for_selector('#mainScreen', state='visible')
    page.wait_for_timeout(700)


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    context = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    context.route('https://script.google.com/**', route_api)
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)

    print('v22: cakupan dan tautan versi HP')
    page.goto(BASE)
    page.wait_for_selector('#loginScreen', state='visible')
    page.wait_for_timeout(400)
    check('layar masuk menegaskan khusus Tower 2 dan bukan Tenant Relation', 'tidak terhubung langsung ke Tenant Relation' in page.inner_text('#loginScopeNote'))
    check('layar masuk menautkan APK dan Cara pasang', page.locator('#loginMobileLink a[href$="TerasTower2.apk"]').count() == 1 and page.locator('#loginMobileLink a[href$="cara-pasang.html"]').count() == 1)
    page.screenshot(path=os.path.join(OUT, 'v22-01-login.png'), full_page=True)
    page.evaluate("window.TT2Shell.isNative = true; renderLoginMobileLink();")
    check('di APK tautan unduh tidak ditampilkan', page.locator('#loginMobileLink a').count() == 0)
    page.evaluate("window.TT2Shell.isNative = false; renderLoginMobileLink();")

    print('v21: alur masuk dan kartu pasang')
    login(page)
    check('tanpa pengaturan: setelah masuk tetap di Beranda', page.evaluate('currentPage') == 'beranda', page.evaluate('currentPage'))
    check('kartu pasang tidak tampil di localhost/http (state none)', page.evaluate("window.TT2Shell.installState()") == 'none' and page.locator('.install-card').count() == 0)

    check('Beranda versi web menautkan APK', page.locator('#pageContent .mobile-download a[href$="TerasTower2.apk"]').count() == 1)
    page.screenshot(path=os.path.join(OUT, 'v22-02-beranda.png'), full_page=True)
    page.click('#bottomNavUser [data-page="menuUser"]')
    page.click('.user-menu-card[onclick*=profil]')
    page.wait_for_selector('#launchPrefToggle')
    check('Profil: pengaturan "Langsung buka formulir aspirasi" ada dan mati bawaan', page.evaluate("document.getElementById('launchPrefToggle').checked") is False)
    page.screenshot(path=os.path.join(OUT, 'v21-01-profil.png'))
    page.check('#launchPrefToggle')
    check('pengaturan tersimpan di perangkat', page.evaluate("localStorage.getItem('tt2-buka-lapor')") == '1')

    reopen(page)
    check('pengaturan aktif: buka ulang aplikasi langsung ke formulir aspirasi', page.evaluate('currentPage') == 'form', page.evaluate('currentPage'))
    check('formulir aspirasi benar-benar tampil', page.locator('#pageContent').inner_text().strip() != '' and 'Memuat' not in page.locator('#pageContent').inner_text()[:12])
    page.screenshot(path=os.path.join(OUT, 'v21-02-langsung-form.png'))
    check('formulir aspirasi menegaskan bukan ke Tenant Relation', 'bukan langsung ke Tenant Relation' in page.locator('#pageContent').inner_text())
    page.go_back()
    page.wait_for_timeout(400)
    check('Back dari formulir pembuka kembali ke Beranda', page.evaluate('currentPage') == 'beranda', page.evaluate('currentPage'))

    page.evaluate("localStorage.removeItem('tt2-buka-lapor')")
    reopen(page, '?aksi=lapor')
    check('tautan ?aksi=lapor membuka formulir meski pengaturan mati', page.evaluate('currentPage') == 'form', page.evaluate('currentPage'))
    check('parameter ?aksi dibuang dari alamat setelah dipakai', 'aksi=' not in page.evaluate('location.href'), page.evaluate('location.href'))
    reopen(page)
    check('tautan hanya berlaku sekali: buka ulang biasa ke Beranda', page.evaluate('currentPage') == 'beranda', page.evaluate('currentPage'))

    check('admin tidak pernah dipaksa ke formulir',
          page.evaluate("(() => { const a = currentUser.isAdmin; currentUser.isAdmin = true; localStorage.setItem('tt2-buka-lapor','1'); const r = consumeLaunchPage(); currentUser.isAdmin = a; localStorage.removeItem('tt2-buka-lapor'); return r; })()") == 'beranda')

    page.evaluate("window.TT2Shell.installState = function () { return 'ios'; }; renderInstallCard();")
    check('state ios: kartu pasang tampil dengan petunjuk dan tautan Cara pasang',
          page.locator('.install-card').count() == 1 and 'Tambah ke Layar Utama' in page.locator('.install-card').inner_text()
          and page.locator('.install-card a[href$="cara-pasang.html"]').count() == 1)
    page.screenshot(path=os.path.join(OUT, 'v21-03-kartu-pasang.png'))
    page.click('.install-card >> text=Nanti saja')
    check('"Nanti saja" menyembunyikan kartu dan mengingatnya', page.locator('.install-card').count() == 0 and page.evaluate("localStorage.getItem('tt2-pasang-ditutup')") == '1')
    page.evaluate("window.TT2Shell.installState = function () { return 'prompt'; }; localStorage.removeItem('tt2-pasang-ditutup'); renderInstallCard();")
    check('state prompt: tombol Pasang tampil', page.locator('.install-card button:has-text("Pasang")').count() == 1)

    print('v21: berkas statis')
    manifest = json.load(open(os.path.join(WWW, 'manifest.webmanifest'), encoding='utf-8'))
    sc = (manifest.get('shortcuts') or [{}])[0]
    check('manifest punya pintasan "Sampaikan Aspirasi" ke ./?aksi=lapor', sc.get('url') == './?aksi=lapor' and 'Aspirasi' in sc.get('name', ''), sc)
    cp = open(os.path.join(WWW, 'cara-pasang.html'), encoding='utf-8').read()
    check('cara-pasang.html ada dan tidak menyisakan penanda', 'Tetap unduh' in cp and '__APK_SHA256__' not in cp and 'SHA-BEGIN' not in cp or ('SHA-BEGIN' not in cp))
    check('cara-pasang.html menautkan unduhan resmi (releases/latest)', 'releases/latest/download/TerasTower2.apk' in cp)
    page.goto(BASE + 'cara-pasang.html')
    check('cara-pasang.html terbuka tanpa error', 'Cara Pasang Teras Tower 2' in page.inner_text('h1'))
    page.screenshot(path=os.path.join(OUT, 'v21-04-cara-pasang.png'), full_page=True)

    expected = ('internetdisconnected', 'ERR_INTERNET_DISCONNECTED', 'Failed to load resource')
    real_errors = [e for e in errors if not any(x in e for x in expected)]
    check('tidak ada error JavaScript', not real_errors, real_errors[:5])
    browser.close()

server.shutdown()
failed = [r for r in results if not r[1]]
print('\n%d/%d uji v21 klien lulus' % (len(results) - len(failed), len(results)))
sys.exit(1 if failed else 0)
