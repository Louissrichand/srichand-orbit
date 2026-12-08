/* รันเทสต์หน่วยใน Node:  node tests/run.js
 *
 * ไฟล์ของแอปเขียนสำหรับเบราว์เซอร์ (IIFE ที่รับ window) จึงจำลอง window/localStorage แบบน้อยที่สุดก่อน แล้ว require ตามลำดับเดียวกับ index.html
 * ไม่มี dependency — ใช้เฉพาะโมดูลที่มากับ Node */
'use strict';

var fs = require('fs');
var path = require('path');

var root = path.resolve(__dirname, '..');

/* ---- เบราว์เซอร์จำลอง ---- */
global.window = global;
var mem = {};
Object.defineProperty(global, 'localStorage', {
  configurable: true, writable: true,
  value: {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
    setItem: function (k, v) { mem[k] = String(v); },
    removeItem: function (k) { delete mem[k]; },
    clear: function () { mem = {}; }
  }
});
global.location = { hash: '', search: '', hostname: 'localhost', protocol: 'file:', origin: 'null', pathname: '/' };
global.addEventListener = function () {};
global.removeEventListener = function () {};
global.dispatchEvent = function () { return true; };
if (typeof global.CustomEvent === 'undefined') global.CustomEvent = function (type, o) { this.type = type; this.detail = o && o.detail; };
/* Node 21+ มี navigator ในตัว (อ่านอย่างเดียว) ถ้าไม่มีก็ใส่ให้ */
if (typeof global.navigator === 'undefined') global.navigator = { userAgent: 'node', language: 'th-TH' };

function load(rel) { require(path.join(root, rel)); }

load('tests/harness.js');
['app/errlog.js', 'app/flags.js', 'app/config.js', 'app/i18n.js', 'app/a11y.js', 'app/store.js', 'app/tabs.js'].forEach(load);
load('tests/setup.js');

var dir = path.join(__dirname, 'unit');
fs.readdirSync(dir).filter(function (f) { return /\.test\.js$/.test(f); }).sort().forEach(function (f) {
  require(path.join(dir, f));
});

var res = global.__runTests();
res.results.forEach(function (r) {
  console.log((r.ok ? '  ok   ' : '  FAIL ') + r.name + (r.ok ? '' : '\n         ' + r.error));
});
console.log('\n' + res.passed + ' ผ่าน, ' + res.failed + ' ไม่ผ่าน (รวม ' + (res.passed + res.failed) + ')');
process.exit(res.failed ? 1 : 0);
