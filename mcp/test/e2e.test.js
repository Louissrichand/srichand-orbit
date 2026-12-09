/* End-to-end: spawn server.js จริงผ่าน stdio + Graph ปลอม (ผ่านจุดเริ่มสำหรับเทสต์ test/server-fake.js — server.js ไม่มีทางลัดทดสอบ)
 * และตรวจ tools/list กับ manifest.json ให้ตรงกัน */
'use strict';

var t = global.__mcpTest, assert = global.__assert;
var cp = require('child_process');
var path = require('path');
var fs = require('fs');

var ROOT = path.resolve(__dirname, '..');

function spawnServer(extraEnv) {
  var env = Object.assign({}, process.env, { ORBIT_MCP_TEST_USER: 'member' }, extraEnv || {});
  var entry = env.ENTRY || path.join(__dirname, 'server-fake.js');
  var child = cp.spawn(process.execPath, [entry], { env: env, stdio: ['pipe', 'pipe', 'pipe'] });
  var buf = '', waiters = {}, stdoutLines = [], stderr = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', function (d) {
    buf += d;
    var i;
    while ((i = buf.indexOf('\n')) >= 0) {
      var line = buf.slice(0, i); buf = buf.slice(i + 1);
      stdoutLines.push(line);
      var msg = JSON.parse(line);           // ทุกบรรทัดบน stdout ต้องเป็น JSON-RPC ล้วน
      if (msg.id != null && waiters[msg.id]) { waiters[msg.id](msg); delete waiters[msg.id]; }
    }
  });
  child.stderr.on('data', function (d) { stderr += d; });
  var seq = 0;
  return {
    request: function (method, params) {
      var id = ++seq;
      return new Promise(function (resolve) {
        waiters[id] = resolve;
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: id, method: method, params: params || {} }) + '\n');
      });
    },
    notify: function (method) { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: method }) + '\n'); },
    close: function () { child.stdin.end(); return new Promise(function (r) { child.on('close', r); }); },
    stdoutLines: stdoutLines,
    stderr: function () { return stderr; }
  };
}

t('e2e: initialize → tools/list → อ่าน/เขียนผ่าน stdio (ยุคเดิม) และ server/discover (ยุคใหม่)', function () {
  var s = spawnServer();
  var modern = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
  return s.request('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } }).then(function (r) {
    assert.strictEqual(r.result.protocolVersion, '2025-11-25');
    assert.strictEqual(r.result.serverInfo.name, 'orbit');
    s.notify('notifications/initialized');
    return s.request('tools/list');
  }).then(function (r) {
    var names = r.result.tools.map(function (x) { return x.name; });
    assert.ok(names.indexOf('orbit_search_tasks') >= 0 && names.indexOf('orbit_create_task') >= 0);
    return s.request('tools/call', { name: 'orbit_search_tasks', arguments: { assignee: 'me' } });
  }).then(function (r) {
    assert.ok(!r.result.isError, r.result.content[0].text);
    assert.strictEqual(r.result.content[0].type, 'text');
    var data = JSON.parse(r.result.content[0].text);
    assert.deepStrictEqual(data, r.result.structuredContent);
    assert.ok(data.total >= 3);
    return s.request('tools/call', { name: 'orbit_create_task', arguments: { name: 'จาก e2e', project: 'p_org' } });
  }).then(function (r) {
    assert.ok(!r.result.isError, r.result.content[0].text);
    return s.request('tools/call', { name: 'orbit_delete_task', arguments: {} });
  }).then(function (r) {
    assert.strictEqual(r.error.code, -32602, 'ไม่มีเครื่องมือลบ');
    return s.request('server/discover', { _meta: modern });
  }).then(function (r) {
    assert.strictEqual(r.result.resultType, 'complete');
    assert.ok(r.result.supportedVersions.indexOf('2026-07-28') >= 0);
    return s.request('tools/call', { name: 'orbit_whoami', arguments: {}, _meta: modern });
  }).then(function (r) {
    assert.strictEqual(r.result.resultType, 'complete');
    assert.strictEqual(r.result.structuredContent.user.email, 'manee@orbit.test');
    return s.close();
  }).then(function () {
    assert.ok(s.stdoutLines.length >= 7);
    assert.ok(s.stderr().indexOf('fake-access-token') < 0, 'ไม่มีโทเคนใน stderr');
  });
});

t('e2e: server.js ตัวจริงไม่มีทางลัดทดสอบ — ตั้งตัวแปรเดิมแล้วก็ยังไม่ได้ล็อกอิน', function () {
  ['server.js'].concat(fs.readdirSync(path.join(ROOT, 'lib')).map(function (f) { return 'lib/' + f; })).forEach(function (f) {
    assert.ok(!/ORBIT_MCP_TEST|fake-graph|server-fake/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), 'มีทางลัดทดสอบใน ' + f);
  });
  var s = spawnServer({ ENTRY: path.join(ROOT, 'server.js'), ORBIT_MCP_TEST: '1', ORBIT_MCP_TEST_FAKE: path.join(__dirname, 'fake-graph.js') });
  return s.request('tools/call', { name: 'orbit_whoami', arguments: {} }).then(function (r) {
    assert.strictEqual(r.result.structuredContent.signed_in, false);
    return s.close();
  });
});

t('tools/list: ชื่อ orbit_* คำอธิบายไทย schema เป็น object และ annotations ครบ · ตรงกับ manifest.json', function () {
  var defs = require('../lib/tools').DEFS;
  var server = require('../server');
  var manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  var reads = ['orbit_whoami', 'orbit_list_projects', 'orbit_get_project', 'orbit_search_tasks', 'orbit_get_task', 'orbit_my_tasks', 'orbit_list_people'];
  var writes = ['orbit_create_task', 'orbit_update_task', 'orbit_complete_task', 'orbit_add_comment'];
  var seen = {};
  defs.forEach(function (d) {
    assert.ok(/^orbit_[a-z_]+$/.test(d.name), d.name);
    assert.ok(!seen[d.name], 'ชื่อซ้ำ ' + d.name); seen[d.name] = true;
    assert.ok(/[ก-๙]/.test(d.description), 'คำอธิบายภาษาไทย ' + d.name);
    assert.strictEqual(d.inputSchema.type, 'object');
    ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'].forEach(function (k) { assert.strictEqual(typeof d.annotations[k], 'boolean', d.name + ' ' + k); });
    (d.inputSchema.required || []).forEach(function (k) { assert.ok(d.inputSchema.properties[k], d.name + ' required ' + k); });
    assert.ok(!/delete|remove|member|role|admin/i.test(d.name), 'ไม่มีเครื่องมือลบ/จัดการสมาชิก: ' + d.name);
  });
  reads.forEach(function (n) { assert.ok(seen[n], n); assert.strictEqual(defs.filter(function (d) { return d.name === n; })[0].annotations.readOnlyHint, true, n); });
  writes.forEach(function (n) { assert.ok(seen[n], n); assert.strictEqual(defs.filter(function (d) { return d.name === n; })[0].annotations.readOnlyHint, false, n); });
  /* เครื่องมือที่เขียนข้อความให้คนอื่นอ่าน = openWorldHint true (M4) · อ่านอย่างเดียว = false */
  ['orbit_create_task', 'orbit_update_task', 'orbit_add_comment'].forEach(function (n) { assert.strictEqual(defs.filter(function (d) { return d.name === n; })[0].annotations.openWorldHint, true, n); });
  reads.forEach(function (n) { assert.strictEqual(defs.filter(function (d) { return d.name === n; })[0].annotations.openWorldHint, false, n); });
  assert.deepStrictEqual(manifest.tools.map(function (x) { return x.name; }).sort(), defs.map(function (d) { return d.name; }).sort());
  assert.strictEqual(manifest.version, server.VERSION);
  assert.strictEqual(manifest.server.type, 'node');
  assert.ok(fs.existsSync(path.join(ROOT, manifest.icon)), 'มีไอคอน');
});
