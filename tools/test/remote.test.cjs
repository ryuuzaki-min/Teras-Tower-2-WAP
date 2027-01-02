// Uji v2.1: tt2-remote.js beralih ke server baru, menolak alamat asing, dan kembali bila server baru mati.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'tt2-remote.js'), 'utf8');
const A = 'https://script.google.com/macros/s/AKfycbLAMA00000000000000000/exec', B = 'https://script.google.com/macros/s/AKfycbBARU00000000000000000/exec';
function app(store, answer, api) {
  const calls = [], window = { TT2_CONFIG: { apiUrl: api || A } };
  vm.runInNewContext(src, { window: window, console: console, setTimeout: setTimeout, clearTimeout: clearTimeout, AbortController: AbortController, navigator: { onLine: true }, Proxy: Proxy, Promise: Promise, Error: Error,
    localStorage: { getItem: function (k) { return k in store ? store[k] : null; }, setItem: function (k, v) { store[k] = String(v); }, removeItem: function (k) { delete store[k]; } },
    fetch: function (url) { calls.push(url); const r = answer(url); return r === null ? Promise.reject(new Error('mati')) : Promise.resolve({ ok: true, json: function () { return Promise.resolve(r); } }); } });
  return { r: window.TT2Remote, calls: calls };
}
(async function () {
  let s = {}, x = app(s, function (u) { return u === A ? { ok: true, result: 1, pindahKe: B } : { ok: true, result: 2 }; });
  assert.strictEqual(await x.r.call('a'), 1); assert.strictEqual(await x.r.call('a'), 2); assert.deepStrictEqual(x.calls, [A, B]);
  x = app(s, function () { return { ok: true, result: 3 }; }); await x.r.call('a'); assert.deepStrictEqual(x.calls, [B]); console.log('  ✓ beralih dan diingat setelah aplikasi dibuka ulang');
  x = app(s, function (u) { return u === B ? null : { ok: true, result: 4 }; }); await assert.rejects(x.r.call('a')); assert.strictEqual(await x.r.call('a'), 4); console.log('  ✓ server baru mati: kembali lewat server lama');
  for (const jahat of ['https://jahat.example/macros/s/AKfycbBARU00000000000000000/exec', 'javascript:alert(1)', 5]) { s = {}; x = app(s, function () { return { ok: true, result: 1, pindahKe: jahat }; }); await x.r.call('a'); assert.strictEqual(x.r.endpoint, A); }
  console.log('  ✓ alamat di luar web app Google ditolak');
  s = { 'tt2-server-pindah': JSON.stringify({ dari: A, ke: B }) }; x = app(s, function () { return { ok: true }; }, B.replace('BARU', 'RILI')); assert.ok(/RILI/.test(x.r.endpoint)); console.log('  ✓ rilis baru dengan alamat baru menang atas simpanan lama');
  console.log('4 uji alih server lulus');
})().catch(function (e) { console.error(e); process.exit(1); });
