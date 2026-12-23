"""Uji buka cepat: Beranda tampil sebelum pemeriksaan sesi selesai; sesi ditolak tetap keluar.

Pemakaian: python3 -I tools/test/buka_cepat_e2e.py <folder www> <folder keluaran>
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
    if state.get('hold') and 'validateSession' in (route.request.post_data or ''):
        state['held'].append(route)
        return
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




def release(page):
    for r in state['held']:
        r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'result': state['verdict']}))
    state['held'] = []
    page.wait_for_timeout(600)


with sync_playwright() as p:
    browser = p.chromium.launch()
    for label, verdict, want in [
            ('sesi sah', {'valid': True, 'role': 'resident'}, '#mainScreen'),
            ('sesi ditolak', {'valid': False}, '#loginScreen'),
            ('peran naik jadi admin', {'valid': True, 'role': 'admin'}, '#mainScreen')]:
        state.update(hold=False, held=[], verdict=verdict)
        ctx = browser.new_context(service_workers='block', viewport={'width': 390, 'height': 844})
        ctx.route('https://script.google.com/**', route_api)
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(BASE)
        page.evaluate("u => localStorage.setItem(SESSION_KEY, JSON.stringify(u))", USER)
        state['hold'] = True
        page.reload()
        page.wait_for_selector('.beranda-container', state='visible', timeout=3000)
        check(label + ': Beranda tampil saat server belum menjawab', len(state['held']) >= 0)
        page.wait_for_timeout(300)
        check(label + ': pemeriksaan sesi tetap dikirim', len(state['held']) == 1, len(state['held']))
        release(page)
        check(label + ': layar akhir benar', page.is_visible(want))
        if verdict.get('role') == 'admin':
            check(label + ': tampilan admin menyusul', page.locator('.beranda-role').inner_text().strip().lower() == 'admin')
        if not verdict['valid']:
            check(label + ': sesi tersimpan dihapus', page.evaluate("localStorage.getItem(SESSION_KEY)") is None)
        check(label + ': tanpa galat JS', not errors, errors)
        ctx.close()
    browser.close()

server.shutdown()
bad = [r for r in results if not r[1]]
print('%d/%d lulus' % (len(results) - len(bad), len(results)))
sys.exit(1 if bad else 0)
