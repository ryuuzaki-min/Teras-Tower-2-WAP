"""Uji v24: ganti PIN di Profil, ajakan ganti PIN lemah, tombol reset PIN Admin,
kontak offline saat keluar, dan buka ulang tanpa sinyal.

Pemakaian: python3 -I tools/test/v24_e2e.py <folder www> <folder keluaran>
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
        'loginWithPin': {'success': True, 'user': dict(USER, **state.get('user', {}))},
        'validateSession': {'valid': True, 'username': 'budi', 'role': state.get('role', 'resident')},
        'changeMyPin': {'success': True, 'sessionToken': 'tok-baru', 'sessionExpiresAt': 1, 'sessionPersistent': True, 'message': 'PIN berhasil diganti.'},
        'getAllWarga': {'authorized': True, 'data': [
            {'Username': 'pengurus1', 'Nama': 'Pengurus', 'IsAdmin': True, 'AttentionReasons': []},
            {'Username': 'warga1', 'Nama': 'Warga', 'IsAdmin': False, 'AttentionReasons': []}]},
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

    print('v24: PIN, sesi, dan data offline')
    state['user'] = {'pinLemah': True}
    login(page)
    dialog = page.locator('#appDialogOverlay')
    check('PIN lemah: ajakan mengganti muncul', dialog.count() == 1 and 'mudah ditebak' in dialog.inner_text())
    check('tanda PIN lemah tidak ikut tersimpan', 'pinLemah' not in page.evaluate("localStorage.getItem('teras_tower_user')"))
    dialog.get_by_text('Ganti PIN', exact=True).click()
    page.wait_for_timeout(700)
    check('formulir Ganti PIN langsung terbuka di Profil', page.locator('#pinLama').is_visible())
    page.screenshot(path=os.path.join(OUT, 'v24-01-ganti-pin.png'))
    page.fill('#pinLama', '123456'); page.fill('#pinBaru', '730518'); page.fill('#pinBaruUlang', '730519')
    page.click('#changePinForm .btn-primary'); page.wait_for_timeout(300)
    check('ulangan berbeda ditahan di HP', not any(c['fn'] == 'changeMyPin' for c in state['calls']))
    page.evaluate('closeAppDialog && closeAppDialog()') if page.evaluate("typeof closeAppDialog === 'function'") else page.locator('#appDialogOverlay button').last.click()
    page.wait_for_timeout(300)
    page.fill('#pinBaruUlang', '730518'); page.click('#changePinForm .btn-primary'); page.wait_for_timeout(500)
    sent = [c for c in state['calls'] if c['fn'] == 'changeMyPin']
    check('permintaan ganti PIN terkirim sekali', len(sent) == 1 and sent[0]['args'][0]['pinBaru'] == '730518', sent)
    check('sesi baru dipakai dan disimpan', page.evaluate("currentUser.sessionToken === 'tok-baru' && JSON.parse(localStorage.getItem('teras_tower_user')).sessionToken === 'tok-baru'"))
    check('formulir ditutup dan dikosongkan', page.locator('#pinLama').is_hidden() and page.input_value('#pinBaru') == '')
    page.locator('#appDialogOverlay button').last.click() if page.locator('#appDialogOverlay').count() else None

    page.evaluate("navigateTo('kontakDarurat')"); page.wait_for_timeout(500)
    keys = "Object.keys(localStorage).filter(k => k.indexOf('tt2-offline:getKontakData') === 0).length"
    check('kontak tersimpan untuk mode offline', page.evaluate(keys) == 1)
    state['offline'] = True
    page.reload(); page.wait_for_timeout(1500)
    check('buka ulang tanpa sinyal: tetap masuk', page.locator('#mainScreen').is_visible() and not page.locator('#loginScreen').is_visible())
    page.evaluate("navigateTo('kontakDarurat')"); page.wait_for_timeout(600)
    check('tanpa sinyal: kontak darurat tetap terbaca', 'Ambulans' in page.inner_text('#pageContent'))
    state['offline'] = False
    page.evaluate('returnToLoginScreen()')
    check('keluar: kontak offline terhapus', page.evaluate(keys) == 0)

    state['user'] = {'isAdmin': True}; state['role'] = 'admin'
    login(page); page.evaluate("navigateTo('kelolaWarga')"); page.wait_for_timeout(700)
    page.evaluate("setWargaAdminTab && setWargaAdminTab('all')") if page.evaluate("typeof setWargaAdminTab === 'function'") else None
    page.wait_for_timeout(200)
    row = lambda u: page.locator('tr[data-username="%s"] .btn-reset' % u).count()
    check('Admin: tombol reset ada untuk warga, tidak ada untuk Admin lain', (row('warga1'), row('pengurus1')) == (1, 0), (row('warga1'), row('pengurus1')))
    page.screenshot(path=os.path.join(OUT, 'v24-02-kelola-warga.png'))

    expected = ('internetdisconnected', 'ERR_INTERNET_DISCONNECTED', 'Failed to load resource', 'Permintaan server gagal', 'Server tidak dapat dihubungi', 'Tidak ada koneksi')
    real = [e for e in errors if not any(x in e for x in expected)]
    check('tidak ada error JavaScript', not real, real[:5])
    browser.close()

server.shutdown()
failed = [r for r in results if not r[1]]
print('\n%d/%d uji v24 klien lulus' % (len(results) - len(failed), len(results)))
sys.exit(1 if failed else 0)
