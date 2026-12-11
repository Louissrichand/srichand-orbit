/* ธ.ค. 2026 — ซ่อนการขออนุมัติด้วยสวิตช์ approvals (ค่าเริ่มต้นปิด เพราะทีมยังไม่ได้ใช้)
 * ปิดอยู่ = งานขออนุมัติเดิมทำตัวเหมือนงานทั่วไป ข้อมูลอนุมัติที่เก็บไว้ไม่ถูกแตะ เปิดคืน = กลับมาเหมือนเดิม */

/** เปิดสวิตช์ชั่วคราวระหว่าง fn (เหมือนใส่ approvals: true ใน flags.json) */
function apvOn(fn) {
  var keep = OrbitConfig.flags;
  OrbitConfig.flags = Object.assign({}, keep, { approvals: true });
  try { return fn(); } finally { OrbitConfig.flags = keep; }
}
var APV_NAME = 'ตรวจข้อความโฆษณากับฝ่ายกฎหมาย';       // งานขออนุมัติในข้อมูลตัวอย่าง (รอฉันอนุมัติ)
function typeIds(pid) { return S.typeChoices(pid).map(function (x) { return x.id; }); }

test('ซ่อนการขออนุมัติ: ค่าเริ่มต้นปิด ไม่มีในตัวเลือกชนิดงาน กล่องรออนุมัติและวิดเจ็ตหน้าแรกว่าง/ซ่อน', function () {
  var t = taskNamed(APV_NAME);
  eq(S.approvalsOn(), false);
  eq(typeIds('p_launch').indexOf('approval'), -1);
  eq([S.isApproval(t), S.baseType(t), t.type, t.approval], [false, 'task', 'approval', 'pending']);
  eq(S.approvalsWaiting().length, 0);
  eq(S.widgetHidden('approvals'), true);
  eq(S.homeLayout().some(function (x) { return x.w === 'approvals'; }), false);
  apvOn(function () {
    ok(typeIds('p_launch').indexOf('approval') >= 0, 'เปิดคืนแล้วต้องเลือกได้');
    eq([S.isApproval(t), S.baseType(t)], [true, 'approval']);
    eq(S.approvalsWaiting().length, 1);
    eq(S.widgetHidden('approvals'), false);
  });
});

test('ซ่อนการขออนุมัติ: ติ๊กงานขออนุมัติเดิมให้เสร็จได้ สถานะอนุมัติที่เก็บไว้อยู่ครบ · เปิดคืน = ต้องให้ผู้อนุมัติตัดสินเหมือนเดิม', function () {
  var t = taskNamed(APV_NAME);
  apvOn(function () {
    S.updateTask(t.id, { completed: true });
    eq(S.task(t.id).completed, false, 'เปิดสวิตช์: คนขอติ๊กเสร็จเองไม่ได้');
  });
  S.updateTask(t.id, { completed: true });
  var after = S.task(t.id);
  eq([after.completed, after.type, after.approval], [true, 'approval', 'pending']);
});

test('ซ่อนการขออนุมัติ: จัดกลุ่ม/กรองตามชนิด งานขออนุมัติเดิมอยู่ในกลุ่มงานทั่วไป ไม่หลุดไป "ชนิดของโปรเจกต์อื่น"', function () {
  var t = taskNamed(APV_NAME);
  var g = S.groupItems('p_launch', [{ task: t, m: null }], 'type');
  eq(g.map(function (x) { return x.key; }), ['task']);
  apvOn(function () {
    eq(S.groupItems('p_launch', [{ task: t, m: null }], 'type').map(function (x) { return x.key; }), ['approval']);
  });
});

test('ซ่อนการขออนุมัติ: ชนิดเริ่มต้นของโปรเจกต์ที่เคยตั้งเป็นขออนุมัติ = งานใหม่เป็นงานทั่วไป', function () {
  var p = S.project('p_launch');
  p.defaultType = 'approval';
  var a = S.createTask({ name: 'งานใหม่ตอนซ่อน' }, p.id, p.sections[0].id);
  eq(a.type, 'task');
  apvOn(function () {
    var b = S.createTask({ name: 'งานใหม่ตอนเปิด' }, p.id, p.sections[0].id);
    eq(b.type, 'approval');
  });
});

test('ซ่อนการขออนุมัติ: กฎอัตโนมัติเดิม "สร้างงานขออนุมัติ" สร้างงานธรรมดา · "ตั้งเป็นงานขออนุมัติ" ข้ามไป', function () {
  var p = S.project('p_launch');
  var src = S.createTask({ name: 'งานต้นทาง' }, p.id, p.sections[0].id);
  var act = function (id) { return S.AUTO_ACTIONS.filter(function (x) { return x.id === id; })[0]; };
  act('approvers').run({ users: [S.db.currentUserId], mode: 'all' }, { t: src, p: p });
  eq(S.task(src.id).type, 'task', 'ไม่แปลงงานเป็นงานขออนุมัติ');
  var before = S.db.tasks.length;
  act('create').run({ kind: 'approval', name: 'ขออนุมัติ: {task}' }, { t: src, p: p });
  var made = S.db.tasks.slice(before).filter(function (x) { return /^ขออนุมัติ:/.test(x.name); })[0];
  ok(made, 'ต้องสร้างงาน');
  eq(made.type, 'task');
});
