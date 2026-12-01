/* ตรวจไวยากรณ์ทุกไฟล์ app/*.js และ sw.js โดยไม่รันโค้ด (เทียบเท่า node --check ทุกไฟล์) */
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.resolve(__dirname, '..');
var files = fs.readdirSync(path.join(root, 'app')).filter(function (f) { return /\.js$/.test(f); })
  .map(function (f) { return 'app/' + f; }).concat(['sw.js']);

var bad = 0;
files.forEach(function (f) {
  try { new vm.Script(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f }); }
  catch (e) { bad++; console.error('ไวยากรณ์ผิด: ' + f + '\n  ' + e.message); }
});
console.log(files.length + ' ไฟล์, ผิด ' + bad);
process.exit(bad ? 1 : 0);
