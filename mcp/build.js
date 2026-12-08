#!/usr/bin/env node
/* Orbit MCP — สร้างไฟล์ส่วนขยาย Claude Desktop (.mcpb = zip) โดยไม่พึ่ง npm
 *
 *   node mcp/build.js [โฟลเดอร์ปลายทาง]     → <ปลายทาง>/orbit-<version>.mcpb (ค่าเริ่มต้น mcp/dist)
 *
 * โครงในไฟล์:
 *   manifest.json · icon.png · README.md
 *   server/server.js · server/lib/*.js          (โค้ด MCP)
 *   app/i18n.js · app/config.js · app/store.js  (ชั้นข้อมูลตัวเดียวกับแอป — กติกาสิทธิ์ชุดเดียวกัน)
 * ไม่รวมเทสต์ ไม่รวมข้อมูลใด ๆ (imports/ ฯลฯ)
 *
 * สร้างซ้ำได้ไบต์เดิมทุกครั้ง (reproducible) — ตรวจไฟล์ที่ดาวน์โหลดด้วย SHA-256 หรือสร้างเองจาก tag เดียวกันแล้วเทียบได้:
 *   - เวลาของทุกไฟล์ใน zip คงที่ (1980-01-01 00:00) ไม่ใช่เวลาที่สร้าง · ลำดับไฟล์คงที่
 *   - เก็บแบบไม่บีบอัด (stored) — ตัวบีบอัดของ Node (zlib) ให้ไบต์ต่างกันได้ตามรุ่น/CPU
 *   - ไฟล์ข้อความ (.js .json .md) แปลงท้ายบรรทัด CRLF เป็น LF (เช็กเอาต์บน Windows กับ Linux ได้ไฟล์เดียวกัน)
 *   - เขียน <ไฟล์>.sha256 รูปแบบเดียวกับ sha256sum ไว้ข้าง ๆ */
'use strict';

var fs = require('fs');
var path = require('path');
var zlib = require('zlib');
var crypto = require('crypto');

/* เวลาคงที่ของทุกไฟล์ใน zip: 1980-01-01 00:00:00 (ค่าต่ำสุดของรูปแบบ DOS) — ไม่ขึ้นกับเวลาที่สร้าง */
var FIXED_TIME = 0;
var FIXED_DATE = (0 << 9) | (1 << 5) | 1;
var TEXT_RE = /\.(js|json|md)$/i;

var MCP = __dirname;
var ROOT = path.resolve(MCP, '..');

var CRC_TABLE = (function () {
  var t = new Int32Array(256);
  for (var n = 0; n < 256; n++) {
    var c = n;
    for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  var c = -1;
  for (var i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/** เขียน zip จากรายการ [{ name, data: Buffer }] — แบบ stored (ไม่บีบอัด) เวลาคงที่: เนื้อเดิม = ไบต์เดิมเสมอ */
function zip(entries) {
  var locals = [], centrals = [], offset = 0;
  var when = { time: FIXED_TIME, date: FIXED_DATE };
  entries.forEach(function (e) {
    var name = Buffer.from(e.name, 'utf8');
    var comp = e.data;                                   // stored: เนื้อเดิม ไม่บีบอัด
    var crc = crc32(e.data);
    var lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(10, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0, 8);
    lh.writeUInt16LE(when.time, 10); lh.writeUInt16LE(when.date, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(e.data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, name, comp);
    var ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(0x0314, 4); ch.writeUInt16LE(10, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(when.time, 12); ch.writeUInt16LE(when.date, 14); ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(e.data.length, 24); ch.writeUInt16LE(name.length, 28);
    ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32); ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE((0o100644 << 16) >>> 0, 38); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += lh.length + name.length + comp.length;
  });
  var cd = Buffer.concat(centrals);
  var end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(0, 20);
  return Buffer.concat(locals.concat([cd, end]));
}

/** อ่าน zip ที่ zip() เขียน (ใช้ตรวจในเทสต์) คืน { ชื่อ: Buffer } */
function unzip(buf) {
  var eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('ไม่ใช่ไฟล์ zip');
  var n = buf.readUInt16LE(eocd + 10), p = buf.readUInt32LE(eocd + 16), out = {};
  for (var i = 0; i < n; i++) {
    var method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28);
    var xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), loff = buf.readUInt32LE(p + 42);
    var name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    var ds = loff + 30 + buf.readUInt16LE(loff + 26) + buf.readUInt16LE(loff + 28);
    var raw = buf.slice(ds, ds + csize);
    out[name] = method === 8 ? zlib.inflateRawSync(raw) : raw;
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

function files() {
  var list = [
    ['manifest.json', path.join(MCP, 'manifest.json')],
    ['icon.png', path.join(MCP, 'icon.png')],
    ['README.md', path.join(MCP, 'README.md')],
    ['server/server.js', path.join(MCP, 'server.js')]
  ];
  fs.readdirSync(path.join(MCP, 'lib')).filter(function (f) { return /\.js$/.test(f); }).sort().forEach(function (f) {
    list.push(['server/lib/' + f, path.join(MCP, 'lib', f)]);
  });
  ['i18n.js', 'config.js', 'store.js'].forEach(function (f) { list.push(['app/' + f, path.join(ROOT, 'app', f)]); });
  return list;
}

function build(outDir) {
  var manifest = JSON.parse(fs.readFileSync(path.join(MCP, 'manifest.json'), 'utf8'));
  var ver = require('./server').VERSION;
  if (manifest.version !== ver) throw new Error('version ใน manifest.json (' + manifest.version + ') ไม่ตรงกับ server.js (' + ver + ')');
  var entries = files().map(function (x) {
    var data = fs.readFileSync(x[1]);
    if (TEXT_RE.test(x[0])) data = Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
    return { name: x[0], data: data };
  });
  var out = path.join(outDir || path.join(MCP, 'dist'), 'orbit-' + ver + '.mcpb');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  var buf = zip(entries);
  fs.writeFileSync(out, buf);
  var sha = crypto.createHash('sha256').update(buf).digest('hex');
  fs.writeFileSync(out + '.sha256', sha + '  ' + path.basename(out) + '\n');
  return { file: out, sha256File: out + '.sha256', sha256: sha, bytes: buf.length, entries: entries.map(function (e) { return e.name; }) };
}

if (require.main === module) {
  var r = build(process.argv[2] ? path.resolve(process.argv[2]) : null);
  process.stdout.write('สร้าง ' + r.file + ' (' + Math.round(r.bytes / 1024) + ' KB, ' + r.entries.length + ' ไฟล์)\n');
  process.stdout.write('SHA-256 ' + r.sha256 + '  → ' + path.basename(r.sha256File) + '\n');
}

module.exports = { build: build, zip: zip, unzip: unzip, crc32: crc32, files: files, FIXED_TIME: FIXED_TIME, FIXED_DATE: FIXED_DATE };
