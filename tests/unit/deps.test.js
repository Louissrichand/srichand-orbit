/* ลำดับก่อนหลัง (FS / SS / FF / SF) และการขยับงานตามเมื่อวันของงานต้นทางเลื่อน
 * ใช้วันตายตัวในปี 2027 ให้ผลคงที่ ไม่ขึ้นกับวันที่รันเทสต์ */

function mk(name, start, due) {
  return S.createTask({ name: name, startOn: start, dueOn: due }, 'p_ops', 's_o1');
}
function dates(id) { var t = S.task(id); return [t.startOn, t.dueOn]; }

test('FS: งานตามต้องเริ่มหลังงานต้นทางจบ (ขยับเฉพาะเมื่อวันชนกัน)', function () {
  var a = mk('A', '2027-03-01', '2027-03-03');
  var b = mk('B', '2027-03-02', '2027-03-04');
  ok(S.addDependency(b.id, a.id, 'FS'));
  eq(S.autoSchedule(a.id, 0, { mode: 'consume' }), [b.id]);
  eq(dates(b.id), ['2027-03-04', '2027-03-06']);          // เริ่มวันถัดจากที่ A จบ, ระยะงานคงเดิม
  /* รอบสอง วันไม่ชนแล้ว ต้องไม่ขยับอีก */
  eq(S.autoSchedule(a.id, 0, { mode: 'consume' }), []);
  eq(dates(b.id), ['2027-03-04', '2027-03-06']);
});

test('FS: ระยะห่างที่เว้นไว้เป็นกันชน ไม่ถูกขยับ', function () {
  var a = mk('A', '2027-03-01', '2027-03-03');
  var b = mk('B', '2027-03-10', '2027-03-12');
  S.addDependency(b.id, a.id, 'FS');
  eq(S.autoSchedule(a.id, 0, { mode: 'consume' }), []);
  eq(dates(b.id), ['2027-03-10', '2027-03-12']);
});

test('SS: งานตามเริ่มพร้อมหรือหลังงานต้นทางเริ่ม', function () {
  var a = mk('A', '2027-03-05', '2027-03-07');
  var b = mk('B', '2027-03-02', '2027-03-03');
  S.addDependency(b.id, a.id, 'SS');
  eq(S.autoSchedule(a.id, 0, { mode: 'consume' }), [b.id]);
  eq(dates(b.id), ['2027-03-05', '2027-03-06']);
});

test('FF: งานตามจบพร้อมหรือหลังงานต้นทางจบ', function () {
  var a = mk('A', '2027-03-05', '2027-03-07');
  var b = mk('B', '2027-03-02', '2027-03-03');
  S.addDependency(b.id, a.id, 'FF');
  eq(S.autoSchedule(a.id, 0, { mode: 'consume' }), [b.id]);
  eq(dates(b.id), ['2027-03-06', '2027-03-07']);
});

test('SF: งานตามจบหลังงานต้นทางเริ่ม', function () {
  var a = mk('A', '2027-03-05', '2027-03-07');
  var b = mk('B', '2027-03-02', '2027-03-03');
  S.addDependency(b.id, a.id, 'SF');
  eq(S.autoSchedule(a.id, 0, { mode: 'consume' }), [b.id]);
  eq(dates(b.id), ['2027-03-04', '2027-03-05']);
});

test('โหมดรักษาระยะห่าง: ขยับตามด้วยระยะเท่ากับงานต้นทาง และต่อลูกโซ่', function () {
  var a = mk('A', '2027-03-01', '2027-03-03');
  var b = mk('B', '2027-03-04', '2027-03-05');
  var c = mk('C', '2027-03-06', '2027-03-07');
  S.addDependency(b.id, a.id, 'FS');
  S.addDependency(c.id, b.id, 'FS');
  var moved = S.autoSchedule(a.id, 3, { mode: 'maintain' });
  eq(moved.sort(), [b.id, c.id].sort());
  eq(dates(b.id), ['2027-03-07', '2027-03-08']);
  eq(dates(c.id), ['2027-03-09', '2027-03-10']);
});

test('โหมด "ไม่ขยับ" ไม่แตะงานอื่น', function () {
  var a = mk('A', '2027-03-01', '2027-03-03');
  var b = mk('B', '2027-03-02', '2027-03-04');
  S.addDependency(b.id, a.id, 'FS');
  eq(S.autoSchedule(a.id, 5, { mode: 'none' }), []);
  eq(dates(b.id), ['2027-03-02', '2027-03-04']);
});

test('ขยับแล้วตกเสาร์-อาทิตย์: หลบไปจันทร์ทั้งแท่งเมื่อโปรเจกต์ใช้ จ.–ศ.', function () {
  var a = mk('A', '2027-03-01', '2027-03-05');         // 2027-03-05 = ศุกร์
  var b = mk('B', '2027-03-02', '2027-03-03');
  S.addDependency(b.id, a.id, 'FS');
  S.autoSchedule(a.id, 0, { mode: 'consume', workDays: 'mon-fri' });
  eq(dates(b.id), ['2027-03-08', '2027-03-09']);       // เริ่มเสาร์ 03-06 -> เลื่อนไปจันทร์ 03-08 ระยะงานเท่าเดิม (2 วัน)
});

test('addDependency กันการวนลูปและการพึ่งตัวเอง', function () {
  var a = mk('A', '2027-03-01', '2027-03-02');
  var b = mk('B', '2027-03-03', '2027-03-04');
  var c = mk('C', '2027-03-05', '2027-03-06');
  eq(S.addDependency(a.id, a.id, 'FS'), false);
  eq(S.addDependency(b.id, a.id, 'FS'), true);
  eq(S.addDependency(b.id, a.id, 'FS'), false, 'ซ้ำต้องไม่เพิ่ม');
  eq(S.addDependency(c.id, b.id, 'FS'), true);
  eq(S.addDependency(a.id, c.id, 'FS'), false, 'A->B->C แล้ว C ห้ามเป็นต้นทางของ A');
});
