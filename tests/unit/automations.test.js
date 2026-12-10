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

/* ธ.ค. 2026 — ตัวสร้างแบบ Asana: ชื่อเส้นทางและคำอธิบายเก็บได้ (ไม่บังคับ ตัดความยาว) */
test('saveAutomation: เก็บชื่อเส้นทาง (60 ตัว) และคำอธิบาย (200 ตัว) · ค่าว่างไม่เก็บ', function () {
  var a = S.saveAutomation('p_launch', {
    name: 'ทดสอบเส้นทาง', desc: '  ' + 'ก'.repeat(250) + '  ', on: true, chain: false, trigger: { type: 'added' },
    paths: [{ name: '  งานของฉัน  ', conds: [{ f: 'priority', op: 'is', v: ['urgent'] }], acts: [{ type: 'complete', v: true }] },
            { name: 'ข'.repeat(80), conds: [], acts: [{ type: 'complete', v: true }] },
            { name: '   ', conds: [], acts: [] }],
    els: null
  });
  ok(a, 'ต้องบันทึกได้');
  var got = S.automation('p_launch', a.id);
  eq(got.desc.length, 200);
  eq(got.paths[0].name, 'งานของฉัน');
  eq(got.paths[1].name.length, 60);
  ok(!('name' in got.paths[2]), 'ชื่อว่างไม่เก็บ');
  var b = S.saveAutomation('p_launch', { name: '', desc: '   ', on: true, chain: false, trigger: { type: 'added' },
    paths: [{ conds: [], acts: [{ type: 'complete', v: true }] }], els: null });
  ok(!('desc' in S.automation('p_launch', b.id)), 'คำอธิบายว่างไม่เก็บ');
});
