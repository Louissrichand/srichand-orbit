/* ตรวจคำผิดแบบกลไก (ไทย + อังกฤษ) สำหรับ agent orbit-spellcheck — รันด้วย Node ไม่ต้องติดตั้งอะไร
 *
 *   node dev/spellcheck.js                 รายงานทุกหัวข้อ (ข้อความในโค้ด + เอกสาร)
 *   node dev/spellcheck.js --comments      นับคอมเมนต์ในโค้ดด้วย (ปกติข้าม เพราะผู้ใช้ไม่เห็น)
 *   node dev/spellcheck.js --words out.txt เขียนคำอังกฤษทุกคำ (+จำนวน) ไว้ตรวจกับพจนานุกรม
 *   node dev/spellcheck.js --pairs out.tsv เขียนคู่ คีย์ไทย → อังกฤษ ของ app/i18n.js (บรรทัด<TAB>ไทย<TAB>อังกฤษ) ไว้อ่านทีละช่วง
 *
 * สคริปต์นี้แค่ "ชี้จุดที่น่าสงสัย" — คนหรือ agent ต้องอ่านบริบทก่อนแก้ทุกครั้ง
 * ไม่อ่าน imports/ (ข้อมูลจริง) และไม่แก้ไฟล์ใด ๆ
 * เจอคู่คำผิดใหม่ที่แน่ใจ → เพิ่มใน MISSPELL / FAMILIES ข้างล่าง ให้รอบหน้าจับได้เอง */
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.resolve(__dirname, '..');
var args = process.argv.slice(2);
var withComments = args.indexOf('--comments') >= 0;
function argVal(name) { var i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; }

/* ---------- ไฟล์ที่ตรวจ ---------- */
function list(dir, re) {
  var d = path.join(root, dir);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter(function (f) { return re.test(f); }).map(function (f) { return dir + '/' + f; });
}
var CODE = list('app', /\.js$/).concat(['mcp/lib/tools.js']);
var DATA = ['mcp/manifest.json', 'index.html', 'manifest.webmanifest'];
var DOCS = ['README.md', 'CHANGELOG.md', 'SETUP-M365.md', 'mcp/README.md'].concat(list('docs', /\.md$/));
function read(f) { return fs.readFileSync(path.join(root, f), 'utf8'); }
function exists(f) { return fs.existsSync(path.join(root, f)); }

/* ---------- แยกสตริงกับคอมเมนต์ในไฟล์ JS (ไม่ต้องสมบูรณ์ แค่พอแยกข้อความผู้ใช้ออกจากคอมเมนต์) ---------- */
function jsPieces(src) {
  var out = [], i = 0, n = src.length, line = 1, last = '';
  function push(kind, text, l) { out.push({ kind: kind, text: text, line: l }); }
  while (i < n) {
    var c = src[i], c2 = src[i + 1];
    if (c === '\n') { line++; i++; continue; }
    if (c === '/' && c2 === '/') {
      var e = src.indexOf('\n', i); if (e < 0) e = n;
      push('comment', src.slice(i, e), line); i = e; continue;
    }
    if (c === '/' && c2 === '*') {
      var e2 = src.indexOf('*/', i + 2); if (e2 < 0) e2 = n;
      var body = src.slice(i, e2 + 2);
      push('comment', body, line); line += (body.match(/\n/g) || []).length; i = e2 + 2; continue;
    }
    if (c === '\'' || c === '"' || c === '`') {
      var q = c, j = i + 1, l0 = line;
      while (j < n && src[j] !== q) {
        if (src[j] === '\\') j++;
        else if (src[j] === '\n') { if (q !== '`') break; line++; }
        j++;
      }
      push('string', src.slice(i + 1, j), l0); i = src[j] === '\n' ? j : j + 1; last = 'x'; continue;   // สตริงไม่ปิดในบรรทัด: ปล่อยให้นับบรรทัดใหม่
    }
    if (c === '/' && /[(,=:[!&|?{};+\-*%<>~^]|^$/.test(last)) {   // regex literal
      var k = i + 1, cls = false;
      while (k < n && src[k] !== '\n') {
        if (src[k] === '\\') k++;
        else if (src[k] === '[') cls = true;
        else if (src[k] === ']') cls = false;
        else if (src[k] === '/' && !cls) break;
        k++;
      }
      i = src[k] === '\n' ? k : k + 1; last = 'x'; continue;
    }
    if (!/\s/.test(c)) last = /[A-Za-z0-9_$)\]]/.test(c) ? 'x' : c;
    i++;
  }
  return out;
}

/* หน่วยข้อความ: { file, line, text, kind } — kind = string | comment | doc */
var units = [];
CODE.forEach(function (f) {
  if (!exists(f)) return;
  jsPieces(read(f)).forEach(function (p) {
    if (p.kind === 'comment' && !withComments) return;
    var lines = p.text.split('\n');
    lines.forEach(function (t, k) { units.push({ file: f, line: p.line + k, text: t, kind: p.kind }); });
  });
});
DATA.concat(DOCS).forEach(function (f) {
  if (!exists(f)) return;
  read(f).split(/\r?\n/).forEach(function (t, k) { units.push({ file: f, line: k + 1, text: t, kind: 'doc' }); });
});
var TH = /[\u0E00-\u0E7F]/;
function where(u) { return u.file + ':' + u.line; }

var report = [];
function section(title) { report.push('', '## ' + title); }
function row(s) { report.push('- ' + s); }

/* ---------- 1) คำยืมที่สะกดได้หลายแบบ: ตัวแรกในรายการคือแบบที่ราชบัณฑิตฯ ใช้ ----------
 * ถ้าทีมใช้แบบอื่นจนเป็นมาตรฐานแล้ว ให้ย้ายแบบนั้นขึ้นเป็นตัวแรก (ตัวแรก = แบบที่ถือว่าถูก) */
var FAMILIES = [
  ['โปรเจกต์', 'โปรเจ็กต์', 'โปรเจค', 'โปรเจ็ค', 'โปรเจคท์', 'โปรเจกท์'],
  ['เซกชัน', 'เซกชั่น', 'เซ็กชัน', 'เซ็กชั่น', 'เซคชัน', 'เซคชั่น', 'เซ็คชั่น'],
  ['อัปเดต', 'อัพเดต', 'อัพเดท', 'อัปเดท'],
  ['อัปโหลด', 'อัพโหลด'],
  ['ดาวน์โหลด', 'ดาวโหลด'],
  ['อีเมล', 'อีเมล์', 'อีเมลล์'],
  ['ลิงก์', 'ลิงค์', 'ลิ้งค์', 'ลิ้งก์'],
  ['เทมเพลต', 'เทมเพลท', 'เทมเพล็ต'],
  ['แท็ก', 'แท็ค', 'แท๊ก', 'แทก'],
  ['คลิก', 'คลิ๊ก', 'คลิ้ก', 'คลิค'],
  ['เช็ก', 'เช็ค'],
  ['ซิงก์', 'ซิงค์'],
  ['ล็อกอิน', 'ล็อคอิน', 'ล๊อกอิน'],
  ['ล็อกเอาต์', 'ล็อกเอาท์', 'ล็อคเอาท์'],
  ['เวอร์ชัน', 'เวอร์ชั่น'],
  ['คอมเมนต์', 'คอมเมนท์', 'คอมเม้นต์', 'คอมเม้นท์'],
  ['ฟีเจอร์', 'ฟีเจอ(?!ร์)'],
  ['ไอคอน', 'ไอค่อน'],
  ['แบ็กอัป', 'แบ็คอัพ', 'แบ็กอัพ', 'แบคอัพ', 'แบ็คอัป'],
  ['พอร์ตโฟลิโอ', 'พอร์ตฟอลิโอ', 'พอร์ทโฟลิโอ', 'พอร์ตโฟริโอ'],
  ['แกนต์', 'แกนท์', 'แก๊นต์'],
  ['เบราว์เซอร์', 'บราวเซอร์', 'เบราเซอร์', 'บราวเซอร'],
  ['เซิร์ฟเวอร์', 'เซิฟเวอร์', 'เซิร์ฟเว่อร์'],
  ['แอป(?!พลิ)', 'แอพ(?!พลิ)'],
  ['แอปพลิเคชัน', 'แอปพลิเคชั่น', 'แอพพลิเคชั่น', 'แอพพลิเคชัน', 'แอพลิเคชั่น'],
  ['อีโมจิ', 'อิโมจิ'],
  ['คอลัมน์', 'คอลัมภ์', 'คอลัม(?![น])'],
  ['สปรินต์', 'สปรินท์', 'สปริ้นต์', 'สปริ้นท์'],
  ['เวิร์กโฟลว์', 'เวิร์คโฟลว์', 'เวิร์คโฟลว'],
  ['ฟอนต์', 'ฟ้อนต์', 'ฟอนท์'],
  ['ฟังก์ชัน', 'ฟังก์ชั่น', 'ฟังชั่น', 'ฟังชัน'],
  ['ไฮไลต์', 'ไฮไลท์'],
  ['โพสต์', 'โพสท์'],
  ['อีเวนต์', 'อีเว้นท์', 'อีเว้นต์', 'อีเวนท์'],
  ['คอนเทนต์', 'คอนเทนท์', 'คอนเท้นต์'],
  ['ซอฟต์แวร์', 'ซอฟท์แวร์'],
  ['เว็บไซต์', 'เว็บไซท์', 'เวบไซต์'],
  ['เว็บ', 'เวบ(?!ไ)'],
  ['อินเทอร์เน็ต', 'อินเตอร์เน็ต', 'อินเตอร์เนต'],
  ['สคริปต์', 'สคริปท์'],
  ['สเปก', 'สเปค'],
  ['โค้ด', 'โค๊ด'],
  ['โน้ต', 'โน๊ต'],
  ['แชต', 'แชท'],
  ['เปอร์เซ็นต์', 'เปอร์เซนต์', 'เปอร์เซ็น(?!ต)'],
  ['กราฟิก', 'กราฟฟิก', 'กราฟฟิค', 'กราฟิค'],
  ['แพ็กเกจ', 'แพ็คเกจ', 'แพคเกจ'],
  ['บล็อก', 'บล็อค', 'บล๊อก'],
  ['ล็อก(?!อิน|เอา)', 'ล็อค(?!อิน|เอา)', 'ล๊อก'],
  ['ฟีดแบ็ก', 'ฟีดแบ็ค', 'ฟีดแบค'],
  ['สกรีนช็อต', 'สกรีนช็อท', 'สกรีนชอต'],
  ['แท็บ', 'แท็ป', 'แทป'],
  ['ไลก์', 'ไลค์'],
  ['ออปชัน', 'ออปชั่น', 'ออพชั่น', 'ออพชัน'],
  ['แพลตฟอร์ม', 'แพลทฟอร์ม', 'แพล็ตฟอร์ม'],
  ['สต็อก', 'สต๊อก', 'สต็อค', 'สต๊อค'],
  ['เช็กลิสต์', 'เช็คลิสต์', 'เช็กลิสท์', 'เช็คลิสท์'],
  ['ลิสต์', 'ลิสท์'],
  ['เดดไลน์', 'เดทไลน์', 'เดตไลน์'],
  ['ดีบัก', 'ดีบั๊ก'],
  ['ไลบรารี', 'ไลบรารี่', 'ไลบราลี่'],
  ['เฟซบุ๊ก', 'เฟสบุ๊ค', 'เฟซบุ๊ค', 'เฟสบุ๊ก'],
  ['แฮชแท็ก', 'แฮชแท็ค', 'แฮชแทก'],
  ['เมตริก', 'เมทริก', 'เมตริค', 'เมทริค'],
  ['รีเฟรช', 'รีเฟรซ', 'รีเฟรส'],
  ['ไทม์ไลน์', 'ไทม์ไลน'],
  ['ไทม์ชีต', 'ไทม์ชีท'],
  ['เบิร์นอัป', 'เบิร์นอัพ'],
  ['คอนเซปต์', 'คอนเซ็ปต์'],
  ['อินบ็อกซ์', 'อินบอกซ์', 'อินบ๊อกซ์'],
  ['เกม(?!ส์)', 'เกมส์'],
  ['สิทธิ์', 'สิทธิ(?![์ก-ฮ])'],
  ['อื่น ๆ', 'อื่นๆ'],
  ['ต่าง ๆ', 'ต่างๆ'],
  ['เรื่อย ๆ', 'เรื่อยๆ'],
  ['ใหม่ ๆ', 'ใหม่ๆ']
];

/* ---------- 2) คำไทยที่มักสะกดผิด (ผิด → ถูก) เฉพาะคู่ที่แน่ใจ ---------- */
var MISSPELL = [
  ['อนุญาติ', 'อนุญาต'], ['สังเกตุ', 'สังเกต'], ['ปรากฎ', 'ปรากฏ'], ['(?<!รา)กฏ', 'กฎ'],
  ['ปฎ', 'ปฏ'], ['คำนวน(?!ณ)', 'คำนวณ'], ['ผลลัพท์', 'ผลลัพธ์'], ['ลายเซ็นต์', 'ลายเซ็น'],
  ['อัติโนมัติ', 'อัตโนมัติ'], ['อัตโนมัต(?!ิ)', 'อัตโนมัติ'], ['สัปดาร์', 'สัปดาห์'], ['ธุระกิจ', 'ธุรกิจ'],
  ['โอกาศ', 'โอกาส'], ['ประโยชณ์', 'ประโยชน์'], ['บันทัด', 'บรรทัด'], ['บรรทึก', 'บันทึก'],
  ['พิมท์', 'พิมพ์'], ['กระทันหัน', 'กะทันหัน'], ['จำนวณ', 'จำนวน'], ['สัญญลักษณ์', 'สัญลักษณ์'],
  ['เกณท์', 'เกณฑ์'], ['ลิขสิทธ์', 'ลิขสิทธิ์'], ['มาตราฐาน', 'มาตรฐาน'], ['ผลิตภัณท์', 'ผลิตภัณฑ์'],
  ['เทคโนโลยีย์', 'เทคโนโลยี'], ['อัตตรา', 'อัตรา'], ['ประกาส', 'ประกาศ'], ['รายระเอียด', 'รายละเอียด'],
  ['ศัพย์', 'ศัพท์'], ['ไอเดียร์', 'ไอเดีย'], ['ทำงาณ', 'ทำงาน'], ['ปัจจุบรรณ', 'ปัจจุบัน'],
  ['ดาวโหลด', 'ดาวน์โหลด'], ['เครดิท', 'เครดิต'], ['ผู้ประสาณ', 'ผู้ประสาน'], ['อนุมัต(?!ิ)', 'อนุมัติ'],
  ['ตรวจสอป', 'ตรวจสอบ'], ['ผิดพลาท', 'ผิดพลาด'], ['เปลี่ยณ', 'เปลี่ยน'], ['ทั้งหมต', 'ทั้งหมด'],
  ['เลื่อก', 'เลือก'], ['ผู้รับผิดชอป', 'ผู้รับผิดชอบ'], ['รับผิดขอบ', 'รับผิดชอบ'], ['กำหนดส่้ง', 'กำหนดส่ง'],
  ['เรียบร้อ(?!ย)', 'เรียบร้อย'], ['อุปกรณ(?!์)', 'อุปกรณ์'], ['ประสิทธิภาพพ', 'ประสิทธิภาพ'],
  ['ทศนิยน', 'ทศนิยม'], ['บุคคลากร', 'บุคลากร']
].filter(function (p) { return p[1]; });
/* หมายเหตุ: ห้ามใส่แบบ "ตัวอักษรซ้ำท้ายคำ" เช่น ระบบบ ข้อมูลล — ภาษาไทยไม่เว้นวรรค จึงไปชนคำถูก (ระบบ|บัญชี, ข้อมูล|ลูกค้า) */

/* ---------- 3) ตัวสะกดไทยที่ผิดรูป (ลำดับวรรณยุกต์/สระ) ---------- */
var THAI_FORM = [
  [/[\u0E48-\u0E4B][\u0E31\u0E34-\u0E39\u0E47]/, 'วรรณยุกต์มาก่อนสระบน/ล่าง (ต้องพิมพ์สระก่อน แล้วค่อยวรรณยุกต์) — ค้นหา/เรียงลำดับจะเพี้ยน'],
  [/[\u0E48-\u0E4C]{2}/, 'วรรณยุกต์/การันต์ซ้อนกันสองตัว'],
  [/([\u0E31\u0E34-\u0E3A\u0E47])\1/, 'สระซ้ำสองตัว'],
  [/\u0E4D\u0E32/, 'สระอำแยกเป็น ํ + า (ต้องเป็น ำ ตัวเดียว)'],
  [/\u0E33[\u0E48-\u0E4B]/, 'วรรณยุกต์อยู่หลังสระอำ (ต้องอยู่ก่อน เช่น น้ำ)'],
  [/\u0E40\u0E40/, 'เ + เ แทน แ'],
  [/(^|[^\u0E01-\u0E2E\u0E31-\u0E3A\u0E47-\u0E4E])[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/, 'สระ/วรรณยุกต์ลอย ไม่มีพยัญชนะนำ'],
  [/[\u0E01-\u0E4F]\u0E46/, 'ไม้ยมกติดคำหน้า (ราชบัณฑิตฯ: เว้นวรรคก่อนและหลัง ๆ)'],
  [/\u0E46[\u0E01-\u0E4F]/, 'ไม้ยมกติดคำหลัง (ควรเว้นวรรคหลัง ๆ)'],
  [/[\u0E01-\u0E4F]\s{2,}[\u0E01-\u0E4F]/, 'เว้นวรรคสองช่องในข้อความไทย'],
  [/ ([\u0E30-\u0E3A\u0E47-\u0E4E])/, 'เว้นวรรคก่อนสระ/วรรณยุกต์']
];

function scanRegexList(pairs, label, mapRight) {
  var hits = {};
  pairs.forEach(function (p) {
    var re = new RegExp(p[0], 'g');
    units.forEach(function (u) {
      if (!TH.test(u.text)) return;
      re.lastIndex = 0;
      var m;
      while ((m = re.exec(u.text))) {
        var key = m[0] + ' → ' + mapRight(p, m[0]);
        (hits[key] = hits[key] || []).push(where(u) + (u.kind === 'comment' ? ' (คอมเมนต์)' : ''));
        if (!m[0].length) re.lastIndex++;
      }
    });
  });
  return hits;
}

/* 1) */
section('คำยืมที่สะกดหลายแบบ (นับทั้ง repo) — แบบที่ใช้มากสุดคือมาตรฐานของทีม ตัวที่เหลือควรแก้ตาม');
var famCount = 0;
FAMILIES.forEach(function (fam) {
  /* นับด้วย regex เดียวต่อกลุ่ม (แบบยาวก่อน) — แบบที่เป็นส่วนหน้าของอีกแบบ เช่น ไทม์ไลน กับ ไทม์ไลน์ จะไม่ถูกนับซ้ำ */
  var order = fam.map(function (v, k) { return k; }).sort(function (a, b) { return fam[b].length - fam[a].length; });
  var re = new RegExp(order.map(function (k) { return '(' + fam[k] + ')'; }).join('|'), 'g');
  var counts = fam.map(function (v) { return { v: v.replace(/\(\?.*?\)/g, ''), c: 0, locs: [] }; });
  units.forEach(function (u) {
    if (!TH.test(u.text)) return;
    var m; re.lastIndex = 0;
    while ((m = re.exec(u.text))) {
      for (var g = 1; g < m.length; g++) if (m[g] != null) { var x = counts[order[g - 1]]; x.c++; if (x.locs[x.locs.length - 1] !== where(u)) x.locs.push(where(u)); break; }
    }
  });
  var used = counts.filter(function (x) { return x.c; });
  if (!used.length) return;
  if (used.length === 1) {   // ใช้แบบเดียวทั้ง repo แต่ไม่ใช่แบบราชบัณฑิตฯ — ไม่ต้องแก้เอง ให้เจ้าของตัดสิน
    if (used[0] !== counts[0]) { famCount++; row(used[0].v + ' ×' + used[0].c + ' — ใช้แบบเดียวทั้ง repo แต่ราชบัณฑิตฯ เขียน ' + counts[0].v + ' (เจ้าของตัดสิน): ' + used[0].locs.slice(0, 10).join(', ')); }
    return;
  }
  famCount++;
  var top = used.slice().sort(function (a, b) { return b.c - a.c; })[0];
  row(used.map(function (x) { return x.v + ' ×' + x.c; }).join(' · ') + '  (ราชบัณฑิตฯ: ' + counts[0].v + ', ใช้มากสุด: ' + top.v + ')');
  used.filter(function (x) { return x !== top; }).forEach(function (x) {
    report.push('    ' + x.v + ': ' + x.locs.slice(0, 40).join(', ') + (x.locs.length > 40 ? ' … (+' + (x.locs.length - 40) + ')' : ''));
  });
});
if (!famCount) row('ไม่พบ');

/* 2) */
section('คำไทยที่มักสะกดผิด');
var ms = scanRegexList(MISSPELL, '', function (p) { return p[1]; });
Object.keys(ms).forEach(function (k) { row(k + ' — ' + ms[k].join(', ')); });
if (!Object.keys(ms).length) row('ไม่พบ');

/* 3) */
section('รูปตัวสะกดไทยผิดรูป');
var formHits = 0;
THAI_FORM.forEach(function (p) {
  var locs = [];
  units.forEach(function (u) { if (p[0].test(u.text)) locs.push(where(u)); });
  if (!locs.length) return;
  formHits++;
  row(p[1] + ' ×' + locs.length + ': ' + locs.slice(0, 30).join(', ') + (locs.length > 30 ? ' …' : ''));
});
if (!formHits) row('ไม่พบ');

/* ---------- 4) i18n: คีย์ไทย ↔ คำแปลอังกฤษ ---------- */
var i18nSrc = read('app/i18n.js');
var sandbox = { window: {}, navigator: { language: 'th' }, localStorage: { getItem: function () { return null; }, setItem: function () {} },
  document: { documentElement: {} }, location: { search: '' } };
var EN = null;
try {
  vm.runInNewContext(i18nSrc.replace(/var EN = \{/, 'var EN = window.__EN = {'), sandbox, { filename: 'app/i18n.js' });
  EN = sandbox.window.__EN;
} catch (e) { section('i18n'); row('อ่าน app/i18n.js ไม่ได้: ' + e.message); }

if (EN) {
  /* บรรทัดของแต่ละคีย์ + คีย์ซ้ำ */
  var keyLines = {}, dups = [];
  /* ค้นทั้งไฟล์ (คีย์กับคำแปลอยู่คนละบรรทัดได้) แล้วนับบรรทัดจากตำแหน่ง · ตัดคอมเมนต์ทิ้งก่อนโดยคงจำนวนบรรทัดไว้ */
  var unq = function (s) { return s.replace(/\\(.)/g, function (all, ch) { return ch === 'n' ? '\n' : ch === 't' ? '\t' : ch; }); };
  var bare = i18nSrc.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, function (c) { return c.replace(/[^\n]/g, ' '); });
  var kre = /'((?:[^'\\\n]|\\.)*)'\s*:\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)")/g;
  var m0, lineAt = 1, lastIdx = 0;
  while ((m0 = kre.exec(bare))) {
    for (; lastIdx < m0.index; lastIdx++) if (bare.charCodeAt(lastIdx) === 10) lineAt++;
    var key = unq(m0[1]), val = unq(m0[2] != null ? m0[2] : m0[3]);
    if (keyLines[key] && keyLines[key].val !== val) dups.push(key + ' (บรรทัด ' + keyLines[key].line + ' "' + keyLines[key].val + '" ↔ ' + lineAt + ' "' + val + '")');
    keyLines[key] = { line: lineAt, val: val };
  }
  var keys = Object.keys(EN).filter(function (k) { return k.indexOf('__') !== 0 && typeof EN[k] === 'string'; });

  /* คีย์ซ้ำ: แอปเห็นได้แค่ค่าเดียว (บล็อกส่วนใหญ่ตัวหลังทับ แต่บล็อกที่รวมด้วย if (!(k in EN)) ตัวแรกชนะ) — ดู "ใช้จริง" */
  section('i18n — คีย์ไทยเดียวกันแต่คำแปลต่างกัน (แอปใช้ได้ค่าเดียว ที่อื่นจะได้คำแปลผิดความหมาย)');
  if (dups.length) dups.forEach(function (d) { var k = d.slice(0, d.indexOf(' (บรรทัด ')); row(d + ' · ใช้จริง "' + EN[k] + '"'); });
  else row('ไม่พบ');

  section('i18n — ข้อความไทยใน L(\'…\') ที่ยังไม่มีคำแปล (ทั้ง repo)');
  var used = {};
  CODE.forEach(function (f) {
    if (f.indexOf('app/') !== 0) return;
    /* L('ก' + 'ข') — ต่อสตริงที่บวกกันเป็นคีย์เดียว */
    var src = read(f), re = /\b(?:L|I18N\.t)\(\s*'((?:[^'\\\n]|\\.)*)'((?:\s*\+\s*'(?:[^'\\\n]|\\.)*')*)/g, m;
    while ((m = re.exec(src))) {
      var raw = m[1] + (m[2] ? m[2].replace(/^\s*\+\s*'|'\s*\+\s*'|'$/g, '') : '');
      var s = raw.replace(/\\(.)/g, function (all, ch) { return ch === 'n' ? '\n' : ch === 't' ? '\t' : ch; });
      if (TH.test(s) && !used[s]) used[s] = f + ':' + (src.slice(0, m.index).split('\n').length);
    }
  });
  var missing = Object.keys(used).filter(function (s) { return !(s in EN); });
  if (missing.length) missing.forEach(function (s) { row(used[s] + '  ' + s); }); else row('ไม่พบ');
  console.error('i18n: ' + keys.length + ' คีย์ · ข้อความไทยใน L() ' + Object.keys(used).length + ' · ยังไม่แปล ' + missing.length);

  section('i18n — คำแปลที่น่าสงสัยเชิงกลไก');
  var mech = 0;
  function flag(k, why) { mech++; row('app/i18n.js:' + (keyLines[k] ? keyLines[k].line : '?') + '  ' + k + ' → "' + EN[k] + '" — ' + why); }
  keys.forEach(function (k) {
    var v = EN[k];
    /* ตัวแทนค่า: {n} หรือรูปพหูพจน์ [n|one|many] / [{n}|one|many] นับเป็นตัวเดียวกัน */
    var ph = function (s) {
      var set = {};
      (s.match(/\{\w+\}|\[\{?\w+\}?\|/g) || []).forEach(function (x) { set[x.replace(/[{}[|]/g, '')] = 1; });
      return Object.keys(set).sort().join(',');
    };
    if (ph(k) !== ph(v)) flag(k, 'ตัวแทนค่า {…} ไม่ตรงกัน');
    if (TH.test(v)) flag(k, 'คำแปลยังมีภาษาไทย');
    if (/\s$/.test(k) !== /\s$/.test(v) || /^\s/.test(k) !== /^\s/.test(v)) flag(k, 'ช่องว่างหน้า/ท้ายไม่ตรงกับคีย์');
    if (/ {2,}/.test(v.trim())) flag(k, 'เว้นวรรคสองช่อง');
    var rep = v.match(/\b([A-Za-z]+)\s+\1\b/i);
    if (rep && !/^(that|had|is)$/i.test(rep[1])) flag(k, 'คำซ้ำ "' + rep[0] + '"');
    if (/\s[,.;:!?](\s|$)/.test(v)) flag(k, 'เว้นวรรคก่อนเครื่องหมายวรรคตอน');
    if (/[a-z][,;][A-Za-z]/.test(v)) flag(k, 'ไม่เว้นวรรคหลังจุลภาค');
    if (/\ba [aei][a-z]/i.test(v) && !/\ba (?:euro|eu)/i.test(v)) flag(k, '"a" หน้าสระ (ควรเป็น "an"?)');
    if (/\ban [bcdfgjklmnpqrstvwxz][a-z]/.test(v)) flag(k, '"an" หน้าพยัญชนะ (ควรเป็น "a"?)');
    var open = (v.match(/\(/g) || []).length, close = (v.match(/\)/g) || []).length;
    if (open !== close) flag(k, 'วงเล็บไม่ครบคู่');
    if (/\.\.(?!\.)/.test(v.replace(/\.\.\./g, ''))) flag(k, 'จุดซ้ำ');
    if (/[?]$/.test(k.trim()) && !/[?]$/.test(v.trim())) flag(k, 'คีย์ลงท้าย ? แต่คำแปลไม่ใช่');
    if (/…$/.test(k.trim()) && !/(…|\.\.\.)$/.test(v.trim())) flag(k, 'คีย์ลงท้าย … แต่คำแปลไม่ใช่');
  });
  if (!mech) row('ไม่พบ');

  section('i18n — ป้ายสั้นที่ตัวพิมพ์ใหญ่เล็กไม่ตรงกัน (ข้อความเดียวกันเขียนสองแบบ)');
  var byLower = {};
  keys.forEach(function (k) {
    var v = EN[k].trim();
    if (v.split(/\s+/).length > 5) return;
    var lo = v.toLowerCase();
    (byLower[lo] = byLower[lo] || {})[v] = (byLower[lo][v] || []).concat([keyLines[k] ? keyLines[k].line : '?']);
  });
  var caseGroups = 0;
  Object.keys(byLower).forEach(function (lo) {
    var forms = Object.keys(byLower[lo]);
    if (forms.length < 2) return;
    caseGroups++;
    row(forms.map(function (f) { return '"' + f + '" (บรรทัด ' + byLower[lo][f].join(',') + ')'; }).join(' ↔ '));
  });
  if (!caseGroups) row('ไม่พบ');

  section('i18n — ป้าย Title Case (Asana/Orbit ใช้ Sentence case: ตัวแรกใหญ่ตัวเดียว ยกเว้นชื่อเฉพาะ)');
  var PROPER = /^(Orbit|Asana|Microsoft|SharePoint|Teams|Outlook|Excel|Graph|Claude|Gantt|CSV|PDF|ICS|URL|API|AI|MCP|PDPA|IT|BD|ID|OK|Kanban|Google|Slack|Entra|Azure|OneDrive|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec|Mon|Tue|Wed|Thu|Fri|Sat|Sun|Thai|English|Markdown|JSON|HTML|PWA|Wi-Fi|Q[1-4]|[A-Z]{2,}|\{\w+\}|[A-Z]\.?)$/;
  var tc = [];
  keys.forEach(function (k) {
    var words = EN[k].trim().split(/\s+/);
    while (words.length && !/[A-Za-z]/.test(words[0])) words.shift();     // ข้ามไอคอน/เครื่องหมายนำหน้า เช่น "+ Add", "🗑 Delete"
    if (words.length < 2 || words.length > 6) return;
    if (/\b(Day|Bucha|Phansa|Eve)\b/.test(EN[k]) || /e\.g\./.test(EN[k])) return;   // ชื่อวันหยุด และตัวอย่างชื่อ
    var caps = words.slice(1).filter(function (w) { return /^[A-Z][a-z]/.test(w) && !PROPER.test(w.replace(/[^\w{}-]/g, '')); });
    if (caps.length) tc.push('app/i18n.js:' + (keyLines[k] ? keyLines[k].line : '?') + '  "' + EN[k] + '"');
  });
  if (tc.length) tc.forEach(row); else row('ไม่พบ');

  section('i18n — สะกดแบบอังกฤษ (UK) ปนอเมริกัน (US) — Orbit ใช้ US ตาม Asana');
  var UK = [['colour', 'color'], ['organis', 'organiz'], ['customis', 'customiz'], ['cancelled', 'canceled'],
    ['labelled', 'labeled'], ['favourite', 'favorite'], ['behaviour', 'behavior'], ['centre', 'center'],
    ['licence', 'license'], ['analys(?=e|ing)', 'analyz'], ['catalogue', 'catalog'], ['grey', 'gray'],
    ['prioritis', 'prioritiz'], ['recognis', 'recogniz'], ['summaris', 'summariz'], ['modelling', 'modeling'],
    ['travelled', 'traveled'], ['labour', 'labor'], ['optimis', 'optimiz'], ['synchronis', 'synchroniz'],
    ['minimis', 'minimiz'], ['authoris', 'authoriz'], ['apologis', 'apologiz'], ['emphasis(?=e|ing)', 'emphasiz'],
    ['finalis', 'finaliz'], ['normalis', 'normaliz'], ['initialis', 'initializ'], ['visualis', 'visualiz']];
  var ukHits = 0;
  keys.forEach(function (k) {
    UK.forEach(function (p) {
      var m = EN[k].match(new RegExp('\\b\\w*' + p[0] + '\\w*', 'i'));
      if (m) { ukHits++; row('app/i18n.js:' + (keyLines[k] ? keyLines[k].line : '?') + '  "' + m[0] + '" (US: ' + p[1] + ') ใน "' + EN[k] + '"'); }
    });
  });
  if (!ukHits) row('ไม่พบ');

  /* ธ.ค. 2026 — เจ้าของ: "ตรงไหนควรเหมือน asana ให้เหมือน asana" · Asana ไม่มีภาษาไทย ฝั่งอังกฤษจึงใช้คำของ Asana
   * ชี้ให้ดูเท่านั้น (ตรวจบริบทก่อนแก้) — เพิ่มคู่ใหม่ได้เมื่อเจอคำที่ไม่ตรงอีก */
  section('i18n — ศัพท์อังกฤษที่ไม่ตรงกับ Asana');
  var ASANA = [[/\bMy Tasks\b/, 'My tasks'], [/\bAutomation rules?\b/, 'Rules / rule'],
    [/\bfollowers?\b/i, 'collaborator(s) — ผู้ติดตามงาน'], [/\bCopy link to this task\b/, 'Copy task link'],
    [/\bStar this project\b/, 'Add to starred'], [/\bActivity log\b/, 'Audit log (หน้าจัดการองค์กร)'],
    [/\bMark as (?:in)?complete\b/i, 'Mark complete'], [/\bSub-tasks?\b/i, 'subtask'], [/\bDeadline\b/i, 'Due date']];
  /* ผู้ติดตามระดับโปรเจกต์/พอร์ตโฟลิโอ (Asana ไม่มี) และป้ายนำเข้า CSV ที่ตั้งใจเขียนคำเก่าไว้ให้จับคู่หัวคอลัมน์ได้ */
  var ASANA_OK = { 'ผู้ติดตาม {n} คน: {who}': 1, 'ยังไม่มีผู้ติดตาม': 1, 'ผู้ร่วมงาน (ผู้ติดตาม)': 1 };
  var asHits = 0;
  keys.forEach(function (k) {
    if (ASANA_OK[k]) return;
    ASANA.forEach(function (p) {
      var m = EN[k].match(p[0]);
      if (m) { asHits++; row('app/i18n.js:' + (keyLines[k] ? keyLines[k].line : '?') + '  "' + m[0] + '" (Asana: ' + p[1] + ') ใน "' + EN[k] + '"'); }
    });
  });
  if (!asHits) row('ไม่พบ');

  /* L('ปิด', { _ctx: 'state' }) อ่านคีย์ 'ปิด::state' — ไม่มีคีย์ก็ตกไปใช้คำแปลปกติ ซึ่งมักผิดความหมายตรงนั้น */
  section('i18n — L(…, { _ctx }) ที่ยังไม่มีคีย์บริบท');
  var ctxMiss = 0;
  CODE.forEach(function (f) {
    if (f.indexOf('app/') !== 0) return;
    var src = read(f), re = /\bL\(\s*'((?:[^'\\\n]|\\.)*)'\s*,\s*\{\s*_ctx:\s*'(\w+)'/g, m;
    while ((m = re.exec(src))) {
      if (!((m[1] + '::' + m[2]) in EN)) { ctxMiss++; row(f + ':' + src.slice(0, m.index).split('\n').length + '  ' + m[1] + '::' + m[2]); }
    }
  });
  if (!ctxMiss) row('ไม่พบ');

  var pairsOut = argVal('--pairs');
  if (pairsOut) {
    var lines = keys.map(function (k) { return (keyLines[k] ? keyLines[k].line : 0) + '\t' + k + '\t' + EN[k]; })
      .sort(function (a, b) { return parseInt(a, 10) - parseInt(b, 10); });
    fs.writeFileSync(pairsOut, lines.join('\n') + '\n', 'utf8');
    console.error('เขียนคู่คำแปล ' + lines.length + ' คู่ → ' + pairsOut);
  }
}

/* ---------- 5) คำอังกฤษทั้งหมด (ไว้ตรวจกับพจนานุกรม) ---------- */
var wordsOut = argVal('--words');
if (wordsOut) {
  var wc = {};
  var texts = [];
  if (EN) Object.keys(EN).forEach(function (k) { if (typeof EN[k] === 'string') texts.push({ t: EN[k], at: 'app/i18n.js' }); });
  units.forEach(function (u) { if (u.file !== 'app/i18n.js' && (u.kind !== 'string' || /\s/.test(u.text))) texts.push({ t: u.text, at: where(u) }); });
  texts.forEach(function (x) {
    (x.t.replace(/`[^`]*`|https?:\/\/\S+|\{\w+\}|[\w.-]+\.(js|md|json|html|css|ps1|mcpb)\b/g, ' ').match(/[A-Za-z][a-z]{2,}(?:'[a-z]+)?/g) || [])
      .forEach(function (w) { var e = wc[w] = wc[w] || { c: 0, at: x.at }; e.c++; });
  });
  var wl = Object.keys(wc).sort().map(function (w) { return w + '\t' + wc[w].c + '\t' + wc[w].at; });
  fs.writeFileSync(wordsOut, wl.join('\n') + '\n', 'utf8');
  console.error('เขียนคำอังกฤษ ' + wl.length + ' คำ → ' + wordsOut);
}

console.log('# รายงานตรวจคำผิดแบบกลไก — ' + CODE.length + ' ไฟล์โค้ด, ' + DOCS.length + ' เอกสาร' + (withComments ? ' (รวมคอมเมนต์)' : ''));
console.log(report.join('\n'));
