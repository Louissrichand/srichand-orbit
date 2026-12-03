/* Orbit MCP — รันเทสต์:  node mcp/test/run.js   (ไม่มี dependency · CI รันทุก push)
 * เทสต์เป็นฟังก์ชันที่คืน Promise ได้ ลงทะเบียนด้วย t(ชื่อ, fn) ในไฟล์ *.test.js โฟลเดอร์นี้ */
'use strict';

var fs = require('fs');
var path = require('path');
var assert = require('assert');

var tests = [];
global.__mcpTest = function (name, fn) { tests.push({ name: name, fn: fn }); };
global.__assert = assert;

var out = function (s) { process.stdout.write(s + '\n'); };

fs.readdirSync(__dirname).filter(function (f) { return /\.test\.js$/.test(f); }).sort().forEach(function (f) {
  require(path.join(__dirname, f));
});

var only = process.argv[2] ? new RegExp(process.argv[2]) : null;
var passed = 0, failed = 0;

(function next(i) {
  if (i >= tests.length) {
    out('\n' + passed + ' ผ่าน, ' + failed + ' ไม่ผ่าน (รวม ' + (passed + failed) + ')');
    process.exit(failed ? 1 : 0);
    return;
  }
  var tc = tests[i];
  if (only && !only.test(tc.name)) return next(i + 1);
  var timer;
  var timeout = new Promise(function (_, rej) { timer = setTimeout(function () { rej(new Error('หมดเวลา 20 วินาที')); }, 20000); });
  Promise.race([Promise.resolve().then(tc.fn), timeout]).then(function () {
    clearTimeout(timer); passed++; out('  ok   ' + tc.name);
  }, function (e) {
    clearTimeout(timer); failed++;
    out('  FAIL ' + tc.name + '\n         ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : String(e)));
  }).then(function () { next(i + 1); });
})(0);
