/* Orbit MCP — โหลดชั้นข้อมูลตัวจริงของแอป (app/store.js) ใน Node
 *
 * ไม่เขียนกติกาใหม่: สิทธิ์ (can/canSeeTask/canInProject) การตรวจก่อนส่ง (validateUpload) อัตโนมัติ ประวัติ ตัวประทับ _m
 * มาจากไฟล์เดียวกับที่แอปในเบราว์เซอร์ใช้ ทางเดียวกับ tests/run.js — จำลอง window/localStorage แบบน้อยที่สุดแล้ว require
 *
 * ที่เก็บในเครื่องเป็นหน่วยความจำล้วน ไม่มีอะไรลงดิสก์ (ข้อมูลทีมอยู่ใน process นี้เท่านั้น ปิด Claude แล้วหาย)
 * โหมดทีม (OrbitSync.state.mode = 'team') เปิดไว้เสมอ ตัวเลือกคนจึงมีแต่สมาชิกจริง และ migrate() ไม่ตั้งผู้ดูแลให้ใครเอง */
'use strict';

var fs = require('fs');
var path = require('path');

var loaded = null;

/** หาโฟลเดอร์ app/ — ใน repo อยู่ที่ mcp/../app ใน .mcpb อยู่ที่ server/../app */
function findAppDir() {
  var cands = [
    process.env.ORBIT_APP_DIR,
    path.resolve(__dirname, '..', '..', 'app'),
    path.resolve(__dirname, '..', 'app')
  ].filter(Boolean);
  for (var i = 0; i < cands.length; i++) {
    if (fs.existsSync(path.join(cands[i], 'store.js'))) return cands[i];
  }
  throw new Error('ไม่พบไฟล์ app/store.js ของ Orbit');
}

function memStorage(skipKeys) {
  var mem = {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
    /* ข้อมูลทั้งก้อน (orbit.db.v4) ไม่ต้องเก็บซ้ำ — ทุกคำขออ่านไฟล์กลางใหม่อยู่แล้ว */
    setItem: function (k, v) { if (!skipKeys[k]) mem[k] = String(v); },
    removeItem: function (k) { delete mem[k]; },
    clear: function () { mem = {}; },
    key: function (i) { return Object.keys(mem)[i] || null; },
    get length() { return Object.keys(mem).length; }
  };
}

/**
 * @param opts.profile ฟังก์ชันคืนโปรไฟล์ที่ล็อกอิน (ให้ store รู้ว่าเป็นโหมดล็อกอิน)
 * @returns { Store, I18N, config }
 */
function load(opts) {
  if (loaded) return loaded;
  opts = opts || {};
  var g = global;
  var appDir = findAppDir();

  if (!g.window) g.window = g;
  var ls = memStorage({ 'orbit.db.v4': true });
  Object.defineProperty(g, 'localStorage', { configurable: true, writable: true, value: ls });
  Object.defineProperty(g, 'sessionStorage', { configurable: true, writable: true, value: memStorage({}) });
  if (!g.location) g.location = { hash: '', search: '', hostname: 'orbit-mcp.invalid', protocol: 'file:', origin: 'null', pathname: '/' };
  if (!g.addEventListener) g.addEventListener = function () {};
  if (!g.removeEventListener) g.removeEventListener = function () {};
  if (!g.dispatchEvent) g.dispatchEvent = function () { return true; };
  if (typeof g.CustomEvent === 'undefined') g.CustomEvent = function (type, o) { this.type = type; this.detail = o && o.detail; };
  if (typeof g.navigator === 'undefined') g.navigator = { userAgent: 'orbit-mcp', language: 'th-TH', onLine: true };
  /* โหมดทีม + โปรไฟล์ที่ล็อกอิน (store.js อ่านสองตัวนี้ตรง ๆ) */
  g.OrbitSync = { state: { mode: 'team', status: 'synced' } };
  g.OrbitAuth = { profile: opts.profile || function () { return null; } };

  /* app/*.js เขียน console.info/warn ระหว่างรวมข้อมูล — ต้องไปลง stderr ไม่ใช่ stdout (ช่องโปรโตคอล) */
  var log = require('./log');
  ['log', 'info', 'debug'].forEach(function (k) { console[k] = function () { log.info.apply(null, arguments); }; });
  console.warn = function () { log.warn.apply(null, arguments); };
  console.error = function () { log.error.apply(null, arguments); };

  ['i18n.js', 'config.js', 'store.js'].forEach(function (f) { require(path.join(appDir, f)); });
  g.I18N.setLang('th');
  loaded = { Store: g.Store, I18N: g.I18N, config: g.OrbitConfig || {}, appDir: appDir };
  return loaded;
}

module.exports = { load: load, findAppDir: findAppDir };
