/* การทำซ้ำ: วันครบกำหนดของรอบถัดไป และการสร้างรอบใหม่เมื่อติ๊กเสร็จ
 * (2026-12-07 = จันทร์, 12-10 = พฤหัส) */

function occ(recur, dueOn) { return S.nextOccurrence({ recur: recur, dueOn: dueOn }); }

test('ทำซ้ำรายวัน (ทุก N วัน) ข้ามปี', function () {
  eq(occ({ freq: 'daily', interval: 1 }, '2026-12-31'), '2027-01-01');
  eq(occ({ freq: 'daily', interval: 2 }, '2026-12-30'), '2027-01-01');
});

test('ทำซ้ำรายสัปดาห์: ไม่เลือกวัน = +7 วัน, interval 2 = +14', function () {
  eq(occ({ freq: 'weekly', interval: 1 }, '2026-12-07'), '2026-12-14');
  eq(occ({ freq: 'weekly', interval: 2 }, '2026-12-07'), '2026-12-21');
});

test('ทำซ้ำรายสัปดาห์เลือกหลายวัน (จันทร์+พฤหัส)', function () {
  var r = { freq: 'weekly', interval: 1, days: [1, 4] };
  eq(occ(r, '2026-12-07'), '2026-12-10');      // จันทร์ -> พฤหัสในสัปดาห์เดียวกัน
  eq(occ(r, '2026-12-10'), '2026-12-14');      // พฤหัส -> จันทร์สัปดาห์ถัดไป
  eq(occ({ freq: 'weekly', interval: 2, days: [1, 4] }, '2026-12-10'), '2026-12-21');   // ทุก 2 สัปดาห์ กระโดดข้าม 1 สัปดาห์
});

test('ทำซ้ำรายเดือน/รายปี ตัดวันให้พอดีสิ้นเดือน', function () {
  eq(occ({ freq: 'monthly', interval: 1 }, '2026-01-31'), '2026-02-28');
  eq(occ({ freq: 'monthly', interval: 3 }, '2026-11-15'), '2027-02-15');
  eq(occ({ freq: 'yearly', interval: 1 }, '2028-02-29'), '2029-02-28');
});

test('ทำซ้ำแบบ "หลังทำเสร็จ" นับจากวันนี้ ไม่ใช่กำหนดส่งเดิม', function () {
  eq(occ({ freq: 'after', interval: 5 }, '2020-01-01'), S.addDays(S.today(), 5));
});

test('nextOccurrence: งานไม่ตั้งทำซ้ำ = null', function () {
  eq(S.nextOccurrence({ dueOn: '2026-12-07' }), null);
  eq(S.nextOccurrence(null), null);
});

test('ติ๊กเสร็จงานทำซ้ำ -> สร้างรอบถัดไป และย้ายการทำซ้ำไปที่รอบใหม่', function () {
  var t = taskNamed('ตารางลงคอนเทนต์เดือนหน้า');          // seed: ทำซ้ำรายเดือน มีกำหนดส่ง
  var due = t.dueOn;
  var before = S.db.tasks.length;
  S.updateTask(t.id, { completed: true });
  eq(S.db.tasks.length, before + 1, 'ต้องมีงานใหม่ 1 งาน');
  var next = S.db.tasks.filter(function (x) { return x.name === t.name && x.id !== t.id; })[0];
  ok(next, 'ไม่พบงานรอบถัดไป');
  eq(next.dueOn, S.addMonths(due, 1));
  eq(next.completed, false);
  ok(next.recur && next.recur.freq === 'monthly', 'รอบใหม่ต้องมีการทำซ้ำ');
  eq(S.task(t.id).recur, null, 'รอบเก่าไม่ต้องทำซ้ำต่อ');
  /* เปิดแล้วติ๊กใหม่ ต้องไม่ปั๊มซ้ำอีก */
  S.updateTask(t.id, { completed: false });
  S.updateTask(t.id, { completed: true });
  eq(S.db.tasks.length, before + 1, 'ติ๊กซ้ำต้องไม่สร้างรอบเพิ่ม');
});
