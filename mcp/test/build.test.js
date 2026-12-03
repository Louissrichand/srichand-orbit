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
