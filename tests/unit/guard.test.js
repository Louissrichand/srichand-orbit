/* สวิตช์ปิดฟีเจอร์ (flags.js) และบันทึกข้อผิดพลาด (errlog.js) */

function resetLog() { OrbitGuard.clear(); OrbitGuard.notify = null; }

test('flags: ค่าเริ่มต้น — สวิตช์กันพังเปิด ฟีเจอร์ที่เลือกซ่อนปิด และชื่อที่ไม่รู้จัก = เปิด', function () {
  eq(OrbitFlags.all(), { automations: true, gantt: true, portfolios: true, asanaImport: true, mcpWrites: true,
    embeds: false, timesheets: false, workload: false, goals: false, reports: false, teams: false, forms: false,
    taskExtras: false, approvals: false, taskTypes: false });
  eq(OrbitFlags.on('ไม่มีสวิตช์นี้'), true);
});

test('flags: ฟีเจอร์ที่เลือกซ่อนบอกว่า "ซ่อนอยู่" ไม่ใช่ "ปิดชั่วคราว" และเปิดคืนได้จาก config', function () {
  var keep = OrbitConfig.flags;
  try {
    OrbitConfig.flags = {};
    ok(/ซ่อนอยู่/.test(OrbitFlags.offCard('goals')), 'การ์ดต้องบอกว่าซ่อนอยู่');
    ok(!/ปิดใช้งานชั่วคราว/.test(OrbitFlags.offCard('goals')));
    var msg = null;
    eq(OrbitFlags.blocked('forms', function (m) { msg = m; }), true);
    ok(/ซ่อนอยู่/.test(msg), msg);
    OrbitConfig.flags = { goals: true };
    eq(OrbitFlags.on('goals'), true);
  } finally { OrbitConfig.flags = keep; }
});

test('flags: ค่าใน config.js ปิดฟีเจอร์ได้ และ blocked() แจ้งข้อความ', function () {
  var keep = OrbitConfig.flags;
  OrbitConfig.flags = { gantt: false };
  try {
    eq(OrbitFlags.on('gantt'), false);
    eq(OrbitFlags.on('automations'), true);
    var msg = null;
    eq(OrbitFlags.blocked('gantt', function (m) { msg = m; }), true);
    ok(/ปิดใช้งานชั่วคราว/.test(msg), 'ข้อความต้องบอกว่าปิดชั่วคราว');
    eq(OrbitFlags.blocked('automations', function () { throw new Error('ไม่ควรแจ้ง'); }), false);
    ok(/ปิดใช้งานชั่วคราว/.test(OrbitFlags.offCard('gantt')));
  } finally { OrbitConfig.flags = keep; }
});

test('flags: _clean รับเฉพาะค่า true/false (รองรับทั้งรูปแบบเรียบและห่อด้วย flags)', function () {
  eq(OrbitFlags._clean({ gantt: false, automations: 'no', embeds: true, _note: 'x' }), { gantt: false, embeds: true });
  eq(OrbitFlags._clean({ flags: { portfolios: false } }), { portfolios: false });
  eq(OrbitFlags._clean(null), {});
});

test('errlog: จดข้อผิดพลาด พร้อมเวลา หน้า รุ่น และ stack บรรทัดแรก ๆ', function () {
  resetLog();
  var e = new Error('ลองพัง');
  OrbitGuard.log(e, 'view', true);
  var a = OrbitGuard.list();
  eq(a.length, 1);
  eq(a[0].msg, 'ลองพัง');
  eq(a[0].where, 'view');
  eq(a[0].v, ORBIT_VERSION);
  ok(a[0].t && !isNaN(new Date(a[0].t)), 'ต้องมีเวลา');
  ok(a[0].stack.split('\n').length <= 3, 'stack ไม่เกิน 3 บรรทัด');
});

test('errlog: เก็บล่าสุดไม่เกิน 50 รายการ', function () {
  resetLog();
  for (var i = 0; i < 60; i++) OrbitGuard.log(new Error('พัง ' + i), 'view', true);
  var a = OrbitGuard.list();
  eq(a.length, 50);
  eq(a[0].msg, 'พัง 10');
  eq(a[49].msg, 'พัง 59');
});

test('errlog: ข้อผิดพลาดเดิมซ้ำติด ๆ กันนับเป็น x N ไม่เพิ่มแถว', function () {
  resetLog();
  var e = new Error('วนซ้ำ');
  OrbitGuard.log(e, 'view', true);
  OrbitGuard.log(e, 'view', true);
  OrbitGuard.log(e, 'view', true);
  var a = OrbitGuard.list();
  eq(a.length, 1);
  eq(a[0].n, 3);
});

test('errlog: toast แจ้งไม่เกินนาทีละครั้ง (quiet = ไม่แจ้งเลย)', function () {
  resetLog();
  var n = 0;
  OrbitGuard.notify = function () { n++; };
  OrbitGuard.log(new Error('ก'), 'window.onerror');
  OrbitGuard.log(new Error('ข'), 'window.onerror');
  OrbitGuard.log(new Error('ค'), 'unhandledrejection');
  eq(n, 1);
  resetLog();
  OrbitGuard.notify = function () { n++; };
  OrbitGuard.log(new Error('ง'), 'view', true);
  eq(n, 1, 'quiet ต้องไม่แจ้ง');
  OrbitGuard.notify = null;
});

test('guard(): ฟังก์ชันพัง = จดบันทึก + เรียก fail แทนที่จะ throw', function () {
  resetLog();
  var failed = null;
  var out = OrbitGuard.guard('view', function () { throw new Error('วาดไม่ได้'); }, function (e) { failed = e.message; });
  eq(out, undefined);
  eq(failed, 'วาดไม่ได้');
  eq(OrbitGuard.list()[0].where, 'view');
  eq(OrbitGuard.guard('view', function () { return 7; }), 7);
});

test('errlog: dump/adminSection/card ใช้ได้และ escape HTML', function () {
  resetLog();
  OrbitGuard.log(new Error('<b>อันตราย</b>'), 'view', true);
  ok(OrbitGuard.dump().indexOf('<b>อันตราย</b>') >= 0, 'dump เป็นข้อความล้วน');
  var html = OrbitGuard.adminSection();
  ok(html.indexOf('<b>อันตราย</b>') < 0 && html.indexOf('&lt;b&gt;') >= 0, 'ต้อง escape');
  ok(html.indexOf('errlog-copy') >= 0 && html.indexOf('errlog-clear') >= 0);
  ok(/ส่วนนี้มีปัญหา/.test(OrbitGuard.card('view')));
  OrbitGuard.clear();
  ok(OrbitGuard.adminSection().indexOf('errlog-copy') >= 0);
});
