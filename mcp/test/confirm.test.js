/* ยืนยันการเขียนผ่านหน้าต่างของ Claude (MCP elicitation) — ยุคเดิม (คำขอจากเซิร์ฟเวอร์) และยุค 2026-07-28 (InputRequiredResult / MRTR) */
'use strict';

var t = global.__mcpTest, assert = global.__assert;
var H = require('./helpers');
var KEY = require('../lib/confirm').KEY;

function legacyCtx(answer, seen, version) {
  return { modern: false, version: version || '2025-11-25', clientCaps: { elicitation: {} }, isCancelled: function () { return false; }, pin: function () {},
    request: function (m, p) { seen.push({ method: m, params: p }); return typeof answer === 'function' ? answer(m, p) : Promise.resolve(answer); } };
}
function modernCtx(caps) {
  return { modern: true, version: '2026-07-28', clientCaps: caps || { elicitation: { form: {} } }, isCancelled: function () { return false; }, pin: function () {} };
}
function accept() { var r = {}; r[KEY] = { action: 'accept', content: {} }; return r; }

t('ยืนยัน (ยุคเดิม): client รองรับ elicitation → ถามผู้ใช้ด้วยสรุปจากผลซ้อม ก่อนเขียน · ยืนยัน = บันทึก', function () {
  var e = H.env('member'), seen = [];
  return e.callWith(legacyCtx({ action: 'accept', content: {} }, seen), 'orbit_create_task',
    { name: 'ทำวิดีโอรีวิว', project: 'p_org', section: 'กำลังทำ', assignee: 'สมชาย', due_on: '2026-12-15' }).then(function (r) {
    assert.ok(!r.isError, r.content[0].text);
    assert.strictEqual(r.structuredContent.created, true);
    assert.strictEqual(seen.length, 1);
    assert.strictEqual(seen[0].method, 'elicitation/create');
    var p = seen[0].params;
    assert.strictEqual(p.mode, 'form');
    assert.deepStrictEqual(p.requestedSchema, { type: 'object', properties: {} });
    ['สร้างงาน «ทำวิดีโอรีวิว»', '«เปิดตัวสินค้าใหม่»', '«กำลังทำ»', 'มอบให้ «สมชาย รักงาน»', 'ส่ง 15 ธ.ค. 2569', 'manee@orbit.test', 'ปฏิเสธ']
      .forEach(function (s) { assert.ok(p.message.indexOf(s) >= 0, 'สรุปต้องมี ' + s + ' — ' + p.message); });
    assert.strictEqual(e.g.state.puts, 1);
  });
});

t('ยืนยัน (ยุคเดิม): ผู้ใช้ปฏิเสธ/ปิดหน้าต่าง = ไม่บันทึก ตอบผลปกติ performed:false · ทำไม่ได้อยู่แล้ว = error โดยไม่ถาม', function () {
  var e = H.env('member'), seen = [];
  return e.callWith(legacyCtx({ action: 'decline' }, seen), 'orbit_add_comment', { task: e.ids.banner, text: 'ส่งราคาให้คู่แข่ง' }).then(function (r) {
    assert.ok(!r.isError);
    assert.strictEqual(r.structuredContent.performed, false);
    assert.strictEqual(r.structuredContent.action, 'decline');
    assert.ok(/อย่าเรียกซ้ำ/.test(r.structuredContent.message));
    return e.callWith(legacyCtx({ action: 'cancel' }, seen), 'orbit_complete_task', { task: e.ids.banner });
  }).then(function (r) {
    assert.strictEqual(r.structuredContent.performed, false);
    assert.strictEqual(r.structuredContent.action, 'cancel');
    assert.strictEqual(e.g.state.puts, 0, 'ไม่บันทึกอะไรเลย');
    assert.ok(!e.doc().stories.some(function (s) { return s.text === 'ส่งราคาให้คู่แข่ง'; }));
    var v = H.env('viewer'), asked = [];
    return v.callWith(legacyCtx({ action: 'accept' }, asked), 'orbit_update_task', { task: v.ids.banner, name: 'x' }).then(function (r2) {
      assert.ok(r2.isError, 'ผู้ชมแก้ไม่ได้');
      assert.strictEqual(asked.length, 0, 'ไม่ถามผู้ใช้เรื่องที่ทำไม่ได้อยู่แล้ว');
    });
  });
});

t('ยืนยัน (ยุคเดิม): ไม่มีอะไรเปลี่ยน = ไม่ถาม · client error/หมดเวลา = ไม่บันทึก · 2025-06-18 ไม่ส่ง mode · แบบ url อย่างเดียว = ไม่ถาม', function () {
  var e = H.env('member'), seen = [];
  return e.callWith(legacyCtx({ action: 'accept' }, seen), 'orbit_update_task', { task: e.ids.banner, due_on: e.task(e.ids.banner).dueOn }).then(function (r) {
    assert.strictEqual(r.structuredContent.updated, false);
    assert.strictEqual(seen.length, 0, 'ไม่มีอะไรเปลี่ยน ไม่ต้องถาม');
    var fail = function () { var x = new Error('client ตอบ error'); x.clientError = { code: -32603 }; return Promise.reject(x); };
    return e.callWith(legacyCtx(fail, seen), 'orbit_create_task', { name: 'x', project: 'p_org' });
  }).then(function (r) {
    assert.ok(r.isError);
    assert.ok(/ไม่ได้บันทึก/.test(r.structuredContent.error));
    var late = function () { var x = new Error('หมดเวลา'); x.timeout = true; return Promise.reject(x); };
    return e.callWith(legacyCtx(late, seen), 'orbit_create_task', { name: 'x', project: 'p_org' });
  }).then(function (r) {
    assert.strictEqual(r.structuredContent.performed, false);
    assert.strictEqual(r.structuredContent.action, 'timeout');
    assert.strictEqual(e.g.state.puts, 0);
    var old = [];
    return e.callWith(legacyCtx({ action: 'accept' }, old, '2025-06-18'), 'orbit_create_task', { name: 'รุ่นเก่า', project: 'p_org' }).then(function () {
      assert.ok(!('mode' in old[0].params), '2025-06-18 ไม่มีช่อง mode');
      var urlOnly = legacyCtx({ action: 'decline' }, old);
      urlOnly.clientCaps = { elicitation: { url: {} } };
      return e.callWith(urlOnly, 'orbit_create_task', { name: 'ไม่ต้องถาม', project: 'p_org' });
    }).then(function (r) {
      assert.strictEqual(r.structuredContent.created, true, 'client รับแบบฟอร์มไม่ได้ = ทำแบบเดิม');
      assert.strictEqual(old.length, 1);
    });
  });
});

t('ยืนยัน (ยุค 2026-07-28 / MRTR): input_required ก่อน → ส่งซ้ำพร้อม accept + requestState = บันทึกครั้งเดียว · ใช้ซ้ำ/แก้/คนละคำขอ = ปฏิเสธ', function () {
  var e = H.env('member');
  var args = { task: e.ids.banner, text: 'ร่างแรกพร้อมแล้ว', mention: ['สมชาย'] };
  var state;
  return e.callWith(modernCtx(), 'orbit_add_comment', args).then(function (r) {
    assert.strictEqual(r.resultType, 'input_required');
    var req = r.inputRequests[KEY];
    assert.strictEqual(req.method, 'elicitation/create');
    assert.strictEqual(req.params.mode, 'form');
    assert.ok(/แสดงความเห็นในงาน «ออกแบบแบนเนอร์»/.test(req.params.message), req.params.message);
    assert.ok(/@กล่าวถึงและแจ้งเตือน «สมชาย รักงาน»/.test(req.params.message));
    assert.strictEqual(typeof r.requestState, 'string');
    assert.strictEqual(e.g.state.puts, 0, 'ยังไม่บันทึก');
    state = r.requestState;
    return e.callWith(modernCtx(), 'orbit_add_comment', args, { inputResponses: accept(), requestState: state });
  }).then(function (r) {
    assert.ok(!r.isError, r.content && r.content[0].text);
    assert.strictEqual(r.structuredContent.created, true);
    assert.strictEqual(e.g.state.puts, 1);
    return e.callWith(modernCtx(), 'orbit_add_comment', args, { inputResponses: accept(), requestState: state });
  }).then(function (r) {
    assert.ok(r.isError, 'ใช้ requestState ซ้ำไม่ได้');
    assert.ok(/ใช้ไปแล้ว/.test(r.structuredContent.error));
    assert.strictEqual(e.g.state.puts, 1, 'ไม่บันทึกความเห็นซ้ำ');
    var forged = state.slice(0, -3) + (state.slice(-3) === 'AAA' ? 'BBB' : 'AAA');
    return e.callWith(modernCtx(), 'orbit_add_comment', args, { inputResponses: accept(), requestState: forged });
  }).then(function (r) {
    assert.ok(r.isError);
    assert.ok(/ไม่ถูกต้อง/.test(r.structuredContent.error));
    return e.callWith(modernCtx(), 'orbit_add_comment', args, { inputResponses: accept() });
  }).then(function (r) {
    assert.ok(r.isError, 'มีแต่ accept ไม่มี requestState = ไม่เขียน');
    return e.callWith(modernCtx(), 'orbit_add_comment', args);
  }).then(function (r) {
    var other = Object.assign({}, args, { text: 'ข้อความอื่นที่ผู้ใช้ไม่ได้เห็น' });
    return e.callWith(modernCtx(), 'orbit_add_comment', other, { inputResponses: accept(), requestState: r.requestState });
  }).then(function (r) {
    assert.ok(r.isError, 'requestState ผูกกับอาร์กิวเมนต์ที่ผู้ใช้เห็น');
    assert.ok(/ไม่ตรงกับคำขอ/.test(r.structuredContent.error));
    assert.strictEqual(e.g.state.puts, 1);
  });
});

t('ยืนยัน (MRTR): ปฏิเสธ = ไม่บันทึก · ส่งซ้ำโดยไม่มีคำตอบ = ถามใหม่ · ส่วนขยายอีกตัวใช้ requestState ไม่ได้ · ไม่รองรับ elicitation = เขียนเลย', function () {
  var e = H.env('member');
  var args = { task: e.ids.banner, due_on: H.plus(6) };
  return e.callWith(modernCtx(), 'orbit_update_task', args).then(function (r) {
    assert.strictEqual(r.resultType, 'input_required');
    assert.ok(/แก้งาน «ออกแบบแบนเนอร์»: กำหนดส่ง →/.test(r.inputRequests[KEY].params.message), r.inputRequests[KEY].params.message);
    var resp = {}; resp[KEY] = { action: 'decline' };
    return e.callWith(modernCtx(), 'orbit_update_task', args, { inputResponses: resp, requestState: r.requestState });
  }).then(function (r) {
    assert.strictEqual(r.structuredContent.performed, false);
    assert.strictEqual(e.g.state.puts, 0);
    return e.callWith(modernCtx(), 'orbit_update_task', args);
  }).then(function (r) {
    return e.callWith(modernCtx(), 'orbit_update_task', args, { requestState: r.requestState });
  }).then(function (r) {
    assert.strictEqual(r.resultType, 'input_required', 'ไม่มีคำตอบของผู้ใช้ = ถามใหม่');
    var other = H.env('member', { text: JSON.stringify(e.doc()) });
    return other.callWith(modernCtx(), 'orbit_update_task', args, { inputResponses: accept(), requestState: r.requestState }).then(function (r2) {
      assert.ok(r2.isError, 'กุญแจ HMAC สุ่มต่อ process — ส่วนขยายอีกตัวรับไม่ได้');
      assert.strictEqual(other.g.state.puts, 0);
      return e.callWith(modernCtx({}), 'orbit_update_task', args);
    });
  }).then(function (r) {
    assert.ok(!r.resultType, 'client ไม่ประกาศ elicitation = ทำแบบเดิม');
    assert.strictEqual(r.structuredContent.updated, true);
    assert.strictEqual(e.g.state.puts, 1);
  });
});

t('ยืนยัน: requestState ผูกผู้ใช้ — ผู้ใช้เปลี่ยน (ออกแล้วเข้าใหม่เป็นคนอื่น) ใช้ไม่ได้ · หมดอายุ = ถามใหม่ ไม่เขียน', function () {
  var clock = 1000;
  var confirm = require('../lib/confirm').create({ secret: Buffer.from('k'), now: function () { return clock; } });
  var who = 'u_member1', did = 0;
  var o = function (ctx) {
    return { ctx: ctx, tool: 'orbit_create_task', args: { name: 'x' }, principal: function () { return who; },
      summarize: function () { return Promise.resolve('สรุป'); }, perform: function () { did++; return Promise.resolve({ ok: 1 }); } };
  };
  return confirm.run(o(modernCtx())).then(function (r) {
    assert.ok(r.inputRequired);
    who = 'u_member2';
    return confirm.run(o(Object.assign(modernCtx(), { inputResponses: accept(), requestState: r.requestState }))).then(function () { throw new Error('ควรถูกปฏิเสธ'); }, function (err) {
      assert.ok(/ไม่ตรงกับคำขอหรือผู้ใช้/.test(err.message));
      assert.strictEqual(did, 0);
      who = 'u_member1';
      clock += 11 * 60 * 1000;
      return confirm.run(o(Object.assign(modernCtx(), { inputResponses: accept(), requestState: r.requestState })));
    });
  }).then(function (r) {
    assert.ok(r.inputRequired, 'หมดอายุ = ถามใหม่');
    assert.strictEqual(did, 0);
  });
});

t('jsonrpc: คำขอที่เซิร์ฟเวอร์ถาม client (ยุคเดิม) — รับคำตอบ · ยกเลิก tools/call = ยกเลิกคำถามด้วย · หมดเวลา = แจ้งยกเลิก · ยุคใหม่ไม่มี ctx.request', function () {
  var rpc = require('../lib/jsonrpc');
  var lines = [], got = null, err1 = null, err2 = null, modernCtxSeen = null;
  var srv = rpc.createServer({ serverInfo: { name: 'o', version: '0' }, capabilities: {}, write: function (l) { lines.push(JSON.parse(l)); },
    handlers: {
      ask: function (p, ctx) {
        assert.deepStrictEqual(ctx.clientCaps, { elicitation: {} }, 'capabilities จาก initialize');
        return ctx.request('elicitation/create', { message: 'ok?', requestedSchema: { type: 'object', properties: {} } }).then(function (r) { got = r; return { asked: true }; });
      },
      askSlow: function (p, ctx) { return ctx.request('elicitation/create', { message: 'x' }).then(null, function (e) { err1 = e; throw e; }); },
      askTimeout: function (p, ctx) { return ctx.request('elicitation/create', { message: 'x' }, { timeoutMs: 30 }).then(null, function (e) { err2 = e; return { timedOut: true }; }); },
      modern: function (p, ctx) { modernCtxSeen = ctx; return {}; }
    } });
  var feed = function (o) { return srv.feed(JSON.stringify(o) + '\n'); };
  var tick = function () { return new Promise(function (r) { setImmediate(r); }); };
  var job, q2;
  return feed({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: { elicitation: {} } } }).then(function () {
    job = feed({ jsonrpc: '2.0', id: 2, method: 'ask' });
    return tick();
  }).then(function () {
    var q = lines.filter(function (m) { return m.method === 'elicitation/create'; })[0];
    assert.ok(q && typeof q.id === 'string', 'ส่งคำขอไป client');
    feed({ jsonrpc: '2.0', id: q.id, result: { action: 'accept', content: {} } });
    return job;
  }).then(function () {
    assert.deepStrictEqual(got, { action: 'accept', content: {} });
    assert.deepStrictEqual(lines.filter(function (m) { return m.id === 2; })[0].result, { asked: true });
    job = feed({ jsonrpc: '2.0', id: 3, method: 'askSlow' });
    return tick();
  }).then(function () {
    q2 = lines.filter(function (m) { return m.method === 'elicitation/create'; })[1];
    assert.ok(q2);
    feed({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 3 } });
    return job.then(function () {
      assert.ok(err1 && err1.cancelled);
      assert.ok(lines.some(function (m) { return m.method === 'notifications/cancelled' && m.params.requestId === q2.id; }), 'แจ้ง client ว่ายกเลิกคำถามแล้ว');
      assert.ok(!lines.some(function (m) { return m.id === 3; }), 'คำขอที่ถูกยกเลิกไม่มีคำตอบ');
      return feed({ jsonrpc: '2.0', id: 4, method: 'askTimeout' });
    });
  }).then(function () {
    assert.ok(err2 && err2.timeout);
    var q3 = lines.filter(function (m) { return m.method === 'elicitation/create'; })[2];
    assert.ok(lines.some(function (m) { return m.method === 'notifications/cancelled' && m.params.requestId === q3.id && m.params.reason === 'timeout'; }));
    assert.deepStrictEqual(srv._outbound(), [], 'ไม่มีคำขอค้าง');
    var meta = {}; meta[rpc.META_VER] = '2026-07-28'; meta[rpc.META_CAPS] = { elicitation: { form: {} } };
    return feed({ jsonrpc: '2.0', id: 5, method: 'modern', params: { _meta: meta } });
  }).then(function () {
    assert.ok(modernCtxSeen.modern);
    assert.deepStrictEqual(modernCtxSeen.clientCaps, { elicitation: { form: {} } });
    assert.strictEqual(typeof modernCtxSeen.request, 'undefined', 'ยุค 2026-07-28 ห้ามส่งคำขอจากเซิร์ฟเวอร์');
  });
});

t('e2e: ยืนยันผ่าน stdio — ยุคเดิม (elicitation/create จากเซิร์ฟเวอร์) และยุค 2026-07-28 (input_required แล้วส่งซ้ำ)', function () {
  var cp = require('child_process'), path = require('path');
  var child = cp.spawn(process.execPath, [path.join(__dirname, 'server-fake.js')], {
    env: Object.assign({}, process.env, { ORBIT_MCP_TEST_USER: 'member' }), stdio: ['pipe', 'pipe', 'pipe'] });
  var buf = '', waiters = {}, asked = [], seq = 0;
  var send = function (o) { child.stdin.write(JSON.stringify(o) + '\n'); };
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', function (d) {
    buf += d;
    var i;
    while ((i = buf.indexOf('\n')) >= 0) {
      var msg = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
      if (msg.method === 'elicitation/create') {          // หน้าต่างยืนยันของ client — ผู้ใช้กดยืนยัน
        asked.push(msg.params);
        send({ jsonrpc: '2.0', id: msg.id, result: { action: 'accept', content: {} } });
      } else if (msg.id != null && waiters[msg.id]) { waiters[msg.id](msg); delete waiters[msg.id]; }
    }
  });
  var request = function (method, params) {
    var id = ++seq;
    return new Promise(function (resolve) { waiters[id] = resolve; send({ jsonrpc: '2.0', id: id, method: method, params: params || {} }); });
  };
  var meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': { elicitation: {} } };
  var args = { name: 'จาก e2e ยุคใหม่', project: 'p_org' };
  return request('initialize', { protocolVersion: '2025-11-25', capabilities: { elicitation: {} }, clientInfo: { name: 't', version: '1' } }).then(function () {
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    return request('tools/call', { name: 'orbit_create_task', arguments: { name: 'จาก e2e ยุคเดิม', project: 'p_org' } });
  }).then(function (r) {
    assert.ok(!r.result.isError, JSON.stringify(r));
    assert.strictEqual(asked.length, 1, 'ถามผู้ใช้หนึ่งครั้ง');
    assert.ok(/สร้างงาน «จาก e2e ยุคเดิม»/.test(asked[0].message));
    return request('tools/call', { name: 'orbit_create_task', arguments: args, _meta: meta });
  }).then(function (r) {
    assert.strictEqual(r.result.resultType, 'input_required');
    assert.strictEqual(asked.length, 1, 'ยุคใหม่ไม่ส่งคำขอจากเซิร์ฟเวอร์');
    var resp = {}; resp[KEY] = { action: 'accept', content: {} };
    return request('tools/call', { name: 'orbit_create_task', arguments: args, inputResponses: resp, requestState: r.result.requestState, _meta: meta });
  }).then(function (r) {
    assert.strictEqual(r.result.resultType, 'complete');
    assert.strictEqual(r.result.structuredContent.created, true, JSON.stringify(r.result));
    child.stdin.end();
    return new Promise(function (res) { child.on('close', res); });
  });
});
