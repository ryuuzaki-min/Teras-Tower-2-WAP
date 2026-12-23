// Uji v21: service worker hanya menangani halaman aplikasi (akar / index.html),
// dan tidak menimpa cache kerangka dengan halaman lain (kebijakan-privasi, hapus-akun, cara-pasang).
// Jalankan: node tools/test/sw.test.cjs   (setelah node tools/build-web.mjs)
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const swSource = fs.readFileSync(path.join(__dirname, '..', '..', 'www', 'sw.js'), 'utf8');
const SCOPE = 'https://contoh.github.io/Teras-Tower-2-WAP/';
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ✓ ' + name); }

function loadWorker() {
  const listeners = {};
  const puts = [];
  const cache = { addAll: () => Promise.resolve(), put: (key) => { puts.push(String(key)); return Promise.resolve(); } };
  const self = {
    location: new URL(SCOPE + 'sw.js'),
    registration: { scope: SCOPE },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => Promise.resolve(),
    clients: { claim: () => Promise.resolve() }
  };
  const caches = {
    open: () => Promise.resolve(cache),
    keys: () => Promise.resolve([]),
    match: () => Promise.resolve({ shell: true })
  };
  const fetchLog = [];
  const sandbox = {
    self, caches, URL, Promise, console,
    fetch: (req) => { fetchLog.push(req.url); return Promise.resolve({ clone: () => ({}), shell: false }); }
  };
  vm.createContext(sandbox);
  vm.runInContext(swSource, sandbox);
  return { listeners, puts, fetchLog };
}

function dispatch(w, url, mode) {
  let responded = false;
  const request = { method: 'GET', url, mode };
  w.listeners.fetch({ request, respondWith: (p) => { responded = true; return p; } });
  return responded;
}

console.log('Service worker (www/sw.js)');
test('penanda build sudah terganti', () => {
  assert.ok(!swSource.includes('__CACHE_VERSION__') && !swSource.includes('__SHELL_FILES__'));
});
test('navigasi ke akar aplikasi ditangani', () => {
  assert.strictEqual(dispatch(loadWorker(), SCOPE, 'navigate'), true);
});
test('navigasi ke akar dengan ?aksi=lapor ditangani (pintasan layar utama)', () => {
  assert.strictEqual(dispatch(loadWorker(), SCOPE + '?aksi=lapor', 'navigate'), true);
});
test('navigasi ke index.html ditangani', () => {
  assert.strictEqual(dispatch(loadWorker(), SCOPE + 'index.html', 'navigate'), true);
});
['kebijakan-privasi.html', 'hapus-akun.html', 'cara-pasang.html'].forEach(function (page) {
  test('navigasi ke ' + page + ' dibiarkan lewat dan tidak menimpa cache kerangka', () => {
    const w = loadWorker();
    assert.strictEqual(dispatch(w, SCOPE + page, 'navigate'), false);
    assert.deepStrictEqual(w.puts, []);
  });
});
test('berkas kerangka non-navigasi tetap dilayani dari cache', () => {
  assert.strictEqual(dispatch(loadWorker(), SCOPE + 'app.js', 'no-cors'), true);
});
test('permintaan lintas asal dan non-GET tidak disentuh', () => {
  const w = loadWorker();
  assert.strictEqual(dispatch(w, 'https://script.google.com/macros/s/x/exec', 'cors'), false);
  let responded = false;
  w.listeners.fetch({ request: { method: 'POST', url: SCOPE, mode: 'navigate' }, respondWith: () => { responded = true; } });
  assert.strictEqual(responded, false);
});
console.log('\n' + passed + ' uji service worker lulus');
