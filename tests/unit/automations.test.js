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

/* ธ.ค. 2026 — "ทำเสร็จ → ย้ายไปเซกชัน": ตัวสร้างเคยใส่เซกชันแรกให้เอง กฎที่ไม่ได้สังเกตช่องนี้จึงย้ายงานไป Backlog แทนคอลัมน์ที่ตั้งใจ */
test('autoDefaultSection: เปิดจาก ⚡ ของคอลัมน์ = คอลัมน์นั้น · ไม่ได้เปิดจากคอลัมน์ = ว่าง (ต้องเลือกเอง) ไม่ใช่เซกชันแรก', function () {
  eq(S.autoDefaultSection('p_launch', null, { type: 'completed', v: true }), '', 'ไม่มีคอลัมน์ต้นทาง = ว่าง');
  eq(S.autoDefaultSection('p_launch', 's_l4', { type: 'completed', v: true }), 's_l4');
  eq(S.autoDefaultSection('p_launch', 's_l4', { type: 'moved', sec: 's_l2' }), 's_l4');
  eq(S.autoDefaultSection('p_launch', 's_l4', { type: 'moved', sec: 's_l4' }), '', 'ย้ายเข้าคอลัมน์นี้ → ย้ายไปคอลัมน์เดิม ไม่มีความหมาย');
  eq(S.autoDefaultSection('p_launch', 's_ไม่มี', { type: 'completed', v: true }), '', 'เซกชันที่ไม่มีอยู่ = ว่าง');
  eq(S.autoDefaultSection('p_launch', 's_l4', null), 's_l4');
});

test('กฎ "งานทำเสร็จ → ย้ายไปเซกชัน": ทำเสร็จแล้วงานย้ายไปคอลัมน์ที่เลือก (ทั้งงานใน Backlog และกำลังทำ)', function () {
  var a = S.saveAutomation('p_launch', { name: '', on: true, chain: false, trigger: { type: 'completed', v: true },
    paths: [{ conds: [], acts: [{ type: 'section', sec: 's_l4' }] }], els: null });
  ok(a, 'ต้องบันทึกได้');
  function secOf(t) {
    return S.db.memberships.filter(function (m) { return m.taskId === t.id && m.projectId === 'p_launch'; })[0].sectionId;
  }
  ['วางงบสื่อรายไตรมาส', 'เปิดร้านค้าออนไลน์อย่างเป็นทางการ'].forEach(function (name) {
    var t = taskNamed(name);
    ok(secOf(t) !== 's_l4', name + ' เริ่มนอกคอลัมน์เสร็จแล้ว');
    S.updateTask(t.id, { completed: true });
    eq(S.task(t.id).completed, true);
    eq(secOf(t), 's_l4', name + ' ต้องย้ายไปคอลัมน์เสร็จแล้ว');
  });
  eq(S.autoRuns('p_launch').filter(function (r) { return r.a === a.id && r.s === 'ok'; }).length, 2, 'ประวัติการรันบอกว่าสำเร็จ 2 ครั้ง');
});

/* ธ.ค. 2026 — กฎ "งานทำเสร็จ → ย้ายไปคอลัมน์นี้" ต้องนับเป็นของคอลัมน์นั้นด้วย (เดิมนับแค่ "ย้ายเข้า")
 * ไม่งั้นเผยแพร่จาก ⚡ ของคอลัมน์แล้วรายการของคอลัมน์ไม่ขึ้นกฎใหม่ ดูเหมือนไม่ได้บันทึก */
test("autoForSection / autoTouchesSection: นับกฎที่ย้ายงานมาที่คอลัมน์นี้ด้วย", function () {
  var before = S.autoForSection("p_launch", "s_l3").length;
  var a = S.saveAutomation("p_launch", { name: "", on: true, chain: false, trigger: { type: "completed", v: true },
    paths: [{ conds: [], acts: [{ type: "section", sec: "s_l3" }] }], els: null });
  ok(a, "ต้องบันทึกได้");
  eq(S.autoForSection("p_launch", "s_l3").length, before + 1);
  eq(S.autoTouchesSection(a, "s_l3"), true);
  eq(S.autoTouchesSection(a, "s_l2"), false);
  eq(S.autoTouchesSection({ trigger: { type: "moved", sec: "s_l2" }, paths: [], els: null }, "s_l2"), true);
  eq(S.autoTouchesSection({ trigger: { type: "added" }, paths: [], els: [{ type: "section", sec: "s_l2" }] }, "s_l2"), true);
  eq(S.autoTouchesSection(a, ""), false);
  ok(S.setAutomationOn("p_launch", a.id, false));
  eq(S.autoForSection("p_launch", "s_l3").length, before, "กฎที่ปิดอยู่ไม่นับบนไอคอน");
});
