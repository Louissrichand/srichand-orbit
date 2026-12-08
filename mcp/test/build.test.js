/* สร้าง .mcpb แล้วแตกไฟล์ไปรันจริงจากโฟลเดอร์ปลายทาง (โครงเดียวกับที่ Claude Desktop ติดตั้ง) */
'use strict';

var t = global.__mcpTest, assert = global.__assert;
var fs = require('fs');
var os = require('os');
var path = require('path');
var cp = require('child_process');
var B = require('../build');

t('build: crc32 ถูกต้อง และ zip อ่านกลับได้ครบ', function () {
  assert.strictEqual(B.crc32(Buffer.from('123456789')), 0xCBF43926);
  var z = B.zip([{ name: 'a/ข.txt', data: Buffer.from('สวัสดี') }, { name: 'b.json', data: Buffer.from('{}') }]);
  var u = B.unzip(z);
  assert.strictEqual(u['a/ข.txt'].toString('utf8'), 'สวัสดี');
  assert.strictEqual(u['b.json'].toString(), '{}');
});

t('build: .mcpb มี manifest/server/app ครบ ไม่มีเทสต์ และแตกไฟล์แล้ว server รันได้', function () {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-mcpb-'));
  var r = B.build(dir);
  var u = B.unzip(fs.readFileSync(r.file));
  ['manifest.json', 'icon.png', 'README.md', 'server/server.js', 'server/lib/tools.js', 'server/lib/orbit.js', 'app/store.js', 'app/i18n.js', 'app/config.js']
    .forEach(function (n) { assert.ok(u[n], 'ขาด ' + n); });
  Object.keys(u).forEach(function (n) {
    assert.ok(!/test|fixture|fake/i.test(n), 'ไม่ควรมีไฟล์เทสต์: ' + n);
    assert.ok(n.indexOf('\\') < 0, 'ชื่อไฟล์ใน zip ต้องใช้ /');
  });
  var mf = JSON.parse(u['manifest.json']);
  assert.ok(u[mf.server.entry_point], 'entry_point อยู่ในไฟล์');
  var ext = path.join(dir, 'x');
  Object.keys(u).forEach(function (n) { var p = path.join(ext, n); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, u[n]); });
  return new Promise(function (resolve, reject) {
    /* จุดเริ่มชั่วคราวนอก .mcpb: ใช้ server.js ที่แตกออกมา + Graph ปลอมของ repo */
    var entry = path.join(dir, 'entry.js');
    fs.writeFileSync(entry, 'require(' + JSON.stringify(path.join(__dirname, 'server-fake.js')) + ').run(require(' + JSON.stringify(path.join(ext, 'server', 'server.js')) + '));\n');
    var child = cp.spawn(process.execPath, [entry], {
      env: Object.assign({}, process.env, { ORBIT_MCP_TEST_USER: 'member2' }),
      stdio: ['pipe', 'pipe', 'pipe']
    });
    var out = '';
    child.stdout.on('data', function (d) {
      out += d;
      if (out.indexOf('\n') >= 0) {
        try {
          var m = JSON.parse(out.split('\n')[0]);
          assert.strictEqual(m.result.structuredContent.user.email, 'somchai@orbit.test');
          child.stdin.end();
          resolve();
        } catch (e) { reject(e); }
      }
    });
    child.on('error', reject);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'orbit_whoami', arguments: {} } }) + '\n');
  }).then(function () {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ปล่อยไว้ใน temp */ }
  });
});

t('build (M6): สร้างสองครั้งได้ไบต์เดียวกัน · เวลาในไฟล์คงที่ · stored · ไฟล์ข้อความเป็น LF · มีไฟล์ .sha256 ที่ตรงกับไฟล์จริง', function () {
  var crypto = require('crypto');
  var d1 = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-repro1-'));
  var d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-repro2-'));
  var r1 = B.build(d1);
  return new Promise(function (res) { setTimeout(res, 2100); }).then(function () {    // ข้ามขอบ 2 วินาทีของเวลาแบบ DOS
    var r2 = B.build(d2);
    var a = fs.readFileSync(r1.file), b = fs.readFileSync(r2.file);
    assert.ok(a.equals(b), 'สองรอบต้องได้ไบต์เดียวกัน');
    var hex = crypto.createHash('sha256').update(a).digest('hex');
    assert.strictEqual(r1.sha256, hex);
    assert.strictEqual(fs.readFileSync(r1.file + '.sha256', 'utf8'), hex + '  ' + path.basename(r1.file) + '\n', 'รูปแบบเดียวกับ sha256sum');
    assert.strictEqual(fs.readFileSync(r2.sha256File, 'utf8'), fs.readFileSync(r1.sha256File, 'utf8'));
    /* ทุกรายการใน zip: stored (0) เวลา/วันที่คงที่ ทั้ง local header และ central directory */
    var eocd = a.length - 22, n = a.readUInt16LE(eocd + 10), p = a.readUInt32LE(eocd + 16);
    for (var i = 0; i < n; i++) {
      assert.strictEqual(a.readUInt16LE(p + 10), 0, 'stored');
      assert.strictEqual(a.readUInt16LE(p + 12), B.FIXED_TIME);
      assert.strictEqual(a.readUInt16LE(p + 14), B.FIXED_DATE);
      var loff = a.readUInt32LE(p + 42);
      assert.strictEqual(a.readUInt16LE(loff + 10), B.FIXED_TIME);
      assert.strictEqual(a.readUInt16LE(loff + 12), B.FIXED_DATE);
      p += 46 + a.readUInt16LE(p + 28) + a.readUInt16LE(p + 30) + a.readUInt16LE(p + 32);
    }
    var u = B.unzip(a);
    Object.keys(u).filter(function (k) { return /\.(js|json|md)$/.test(k); }).forEach(function (k) {
      assert.ok(u[k].toString('utf8').indexOf('\r\n') < 0, 'ท้ายบรรทัดเป็น LF: ' + k);
    });
    [d1, d2].forEach(function (d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* ปล่อยไว้ */ } });
  });
});
