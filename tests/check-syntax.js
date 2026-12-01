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
/* CSS: วงเล็บปีกกา/คอมเมนต์ต้องปิดครบ — ปีกกาหายตัวเดียว (เช่นตอนรวมสาขา) เบราว์เซอร์จะทิ้งกฎทั้งหมดที่ตามมา */
function checkCss(f) {
  var s = fs.readFileSync(path.join(root, f), 'utf8');
  var depth = 0, line = 1, open = [], i = 0, q = null;
  for (; i < s.length; i++) {
    var c = s[i];
    if (c === '\n') line++;
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '/' && s[i + 1] === '*') {
      var end = s.indexOf('*/', i + 2);
      if (end < 0) return 'คอมเมนต์ไม่ปิด เริ่มบรรทัด ' + line;
      line += (s.slice(i, end).match(/\n/g) || []).length; i = end + 1; continue;
    }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === '{') { depth++; open.push(line); }
    else if (c === '}') { if (!depth) return 'ปีกกาปิดเกิน บรรทัด ' + line; depth--; open.pop(); }
  }
  return depth ? 'ปีกกาไม่ปิด ' + depth + ' ตัว (เปิดที่บรรทัด ' + open.join(', ') + ')' : '';
}
['assets/styles.css'].forEach(function (f) {
  var err = checkCss(f);
  files.push(f);
  if (err) { bad++; console.error('CSS ผิด: ' + f + '\n  ' + err); }
});
console.log(files.length + ' ไฟล์, ผิด ' + bad);
process.exit(bad ? 1 : 0);
