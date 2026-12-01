/* ตรวจรอบ 2 — ประสิทธิภาพ/หน่วยความจำที่ต้องไม่ทำให้พฤติกรรมเปลี่ยน
 *   undo/redo แบบเก็บเป็นชิ้น (P1) · เขียนลงเครื่องแบบรวบ (P4) · ปิดการแจ้งเตือน "เลยกำหนด" ของงานที่เสร็จ (P7) */

function snap() { return JSON.stringify(S.db); }

function addMany(n) {      // ให้ tasks เกิน 20 รายการ — ทางที่ undo แยกเป็นชิ้นต่อรายการ
  var pid = S.db.projects[0].id;
  for (var i = 0; i < n; i++) S.createTask({ name: 'ทดสอบ ' + i }, pid);
}

test('undo/redo (เก็บเป็นชิ้น): ย้อนกลับได้ตรงกับก่อนแก้ทุกไบต์ และทำซ้ำได้', function () {
  addMany(30);
  var t = S.db.tasks[S.db.tasks.length - 1];
  var before = snap();
  S.updateTask(t.id, { name: 'ชื่อใหม่' });
  var after = snap();
  ok(before !== after);
  ok(S.undo());
  eq(snap(), before);
  ok(S.redo());
  eq(snap(), after);
});

test('undo: งานในชิ้นที่ไม่ได้แก้ยังเหมือนเดิม และลบ/เพิ่มงานแล้วย้อนกลับได้', function () {
  addMany(25);
  var before = snap();
  var n = S.db.tasks.length;
  S.createTask({ name: 'งานใหม่' }, S.db.projects[0].id);
  eq(S.db.tasks.length, n + 1);
  S.undo();
  eq(S.db.tasks.length, n);
  eq(snap(), before);
  var victim = S.db.tasks[3];
  S.deleteTask(victim.id);
  ok(!S.task(victim.id));
  S.undo();
  ok(!!S.task(victim.id));
  eq(snap(), before);
});

test('undo: เก็บได้ไม่เกิน 25 จุด แก้ 30 ครั้งย้อนได้ 25 ครั้ง', function () {
  var t = S.db.tasks[0];
  for (var i = 0; i < 30; i++) S.updateTask(t.id, { name: 'ครั้งที่ ' + i });
  var n = 0;
  while (S.canUndo()) { S.undo(); n++; }
  eq(n, 25);
  eq(S.task(t.id).name, 'ครั้งที่ 4');
});

test('undo: ไม่เปลี่ยนตัวตนผู้ใช้ของเครื่อง (D1) และยังเป็นอ็อบเจ็กต์ที่แก้ต่อได้', function () {
  var me = S.db.currentUserId;
  var t = S.db.tasks[0];
  S.updateTask(t.id, { name: 'X' });
  S.undo();
  eq(S.db.currentUserId, me);
  S.updateTask(t.id, { name: 'Y' });
  eq(S.task(t.id).name, 'Y');
});

test('เขียนลงเครื่องแบบรวบ: flushPersist เขียนข้อมูลล่าสุดลง localStorage', function () {
  var t = S.db.tasks[0];
  S.updateTask(t.id, { name: 'เก็บลงเครื่อง 1' });
  S.updateTask(t.id, { name: 'เก็บลงเครื่อง 2' });
  S.flushPersist();
  var raw = localStorage.getItem('orbit.db.v4');
  var saved = JSON.parse(raw);
  eq(saved.tasks.filter(function (x) { return x.id === t.id; })[0].name, 'เก็บลงเครื่อง 2');
});

test('commit: แจ้ง "เลยกำหนด" ของงานที่เสร็จแล้วถูกทำเป็นอ่านแล้ว (ใช้ดัชนี)', function () {
  var t = S.db.tasks[0];
  var n = { id: 'n_perf1', userId: S.db.currentUserId, kind: 'overdue', taskId: t.id, read: false, createdAt: new Date().toISOString() };
  var other = { id: 'n_perf2', userId: S.db.currentUserId, kind: 'overdue', taskId: 'ไม่มีงานนี้', read: false, createdAt: new Date().toISOString() };
  S.db.notifications.push(n, other);
  S.updateTask(t.id, { completed: true });
  ok(S.task(t.id).completed);
  eq(S.db.notifications.filter(function (x) { return x.id === 'n_perf1'; })[0].read, true);
  eq(S.db.notifications.filter(function (x) { return x.id === 'n_perf2'; })[0].read, false);
});
