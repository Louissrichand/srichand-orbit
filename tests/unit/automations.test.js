/* เครื่องมืออัตโนมัติ — ทดลองรัน (autoDryRun) ต้องบอกว่าจะเปลี่ยนอะไร โดย "ไม่บันทึกอะไรจริง" */

function rule(conds, acts) {
  return { trigger: { type: 'added' }, paths: [{ conds: conds, acts: acts }], els: null };
}

test('autoDryRun: กฎ "ทำเครื่องหมายเสร็จ" แสดงผลที่จะเกิด และข้อมูลจริงไม่เปลี่ยน', function () {
  var t = taskNamed('ถ่ายภาพสินค้า 12 รายการ');
  var snap = JSON.stringify(S.db);
  var res = S.autoDryRun('p_launch', rule([], [{ type: 'complete', v: true }]), t.id);
  eq(res.matched, true);
  eq(res.tasks.length, 1);
  eq(res.tasks[0].id, t.id);
  ok(res.tasks[0].keys.indexOf('completed') >= 0, 'ต้องบอกว่า completed จะเปลี่ยน');
  eq(res.tasks[0].to.completed, true);
  eq(JSON.stringify(S.db), snap, 'dry run ห้ามแก้ข้อมูลจริง');
  eq(S.task(t.id).completed, false);
});

test('autoDryRun: เงื่อนไขไม่ตรง = ไม่รัน', function () {
  var t = taskNamed('ถ่ายภาพสินค้า 12 รายการ');          // ความสำคัญ medium
  var res = S.autoDryRun('p_launch',
    rule([{ f: 'priority', op: 'is', v: ['urgent'] }], [{ type: 'complete', v: true }]), t.id);
  eq(res.matched, false);
  eq(res.tasks.length, 0);
});

test('autoDryRun: เงื่อนไขตรง = รัน', function () {
  var t = taskNamed('ถ่ายภาพสินค้า 12 รายการ');
  var res = S.autoDryRun('p_launch',
    rule([{ f: 'priority', op: 'is', v: ['medium'] }], [{ type: 'complete', v: true }]), t.id);
  eq(res.matched, true);
});

test('autoDryRun: กฎมอบหมายคนเปลี่ยนผู้รับผิดชอบในผลลัพธ์', function () {
  var t = taskNamed('ถ่ายภาพสินค้า 12 รายการ');
  var res = S.autoDryRun('p_launch', rule([], [{ type: 'assign', mode: 'user', user: 'u_nan' }]), t.id);
  eq(res.matched, true);
  eq(res.tasks[0].to.assigneeId, 'u_nan');
  eq(S.task(t.id).assigneeId, 'u_tor', 'ผู้รับผิดชอบจริงต้องไม่เปลี่ยน');
});

test('autoDryRun: โปรเจกต์/งานไม่มีอยู่ หรือไม่ส่งกฎ = null', function () {
  var t = taskNamed('ถ่ายภาพสินค้า 12 รายการ');
  eq(S.autoDryRun('p_ไม่มี', rule([], []), t.id), null);
  eq(S.autoDryRun('p_launch', rule([], []), 't_ไม่มี'), null);
  eq(S.autoDryRun('p_launch', null, t.id), null);
});

test('กฎตัวอย่างใน seed: ย้ายงานเข้า "เสร็จแล้ว" ทำเครื่องหมายเสร็จให้เอง', function () {
  var t = taskNamed('ถ่ายภาพสินค้า 12 รายการ');
  var rules = S.automations('p_launch');
  ok(rules.length >= 1, 'seed ต้องมีกฎอัตโนมัติ');
  S.moveTask(t.id, 'p_launch', 's_l4');
  eq(S.task(t.id).completed, true);
});
