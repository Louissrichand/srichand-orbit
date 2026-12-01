/* พิมพ์เร็วในช่องเพิ่มงาน: @ชื่อ วันที่ไทย/อังกฤษ วันในสัปดาห์ #เซกชัน
 * ค่าคาดหวังคำนวณจาก S.today() จึงไม่ผูกกับวันที่รันเทสต์ */

function qa(text, pid) { return S.quickAdd(text, pid === undefined ? 'p_launch' : pid); }

test('quickAdd: ไม่มีอะไรให้แยก = คงข้อความเดิม', function () {
  eq(qa('เขียนรายงานประจำเดือน'), { name: 'เขียนรายงานประจำเดือน' });
  eq(qa('   '), { name: '' });
  eq(qa(''), { name: '' });
});

test('quickAdd: @ชื่อ + พรุ่งนี้', function () {
  var r = qa('ส่งใบเสนอราคา @สมชาย พรุ่งนี้');
  eq(r.name, 'ส่งใบเสนอราคา');
  eq(r.assigneeId, 'u_nan');
  eq(r.dueOn, S.addDays(S.today(), 1));
});

test('quickAdd: @ชื่อที่ไม่ตรงใครเลย = ไม่เดา คงข้อความเดิมทั้งก้อน', function () {
  eq(qa('โทรหาลูกค้า @ไม่มีคนนี้'), { name: 'โทรหาลูกค้า @ไม่มีคนนี้' });
});

test('quickAdd: วันนี้ / มะรืน / สัปดาห์หน้า / อังกฤษ', function () {
  var t = S.today();
  eq(qa('จองห้อง วันนี้').dueOn, t);
  eq(qa('จองห้อง มะรืน').dueOn, S.addDays(t, 2));
  eq(qa('จองห้อง สัปดาห์หน้า').dueOn, S.addDays(t, 7));
  eq(qa('book room tomorrow').dueOn, S.addDays(t, 1));
  eq(qa('book room today').dueOn, t);
  eq(qa('book room next week').dueOn, S.addDays(t, 7));
  eq(qa('book room tomorrow').name, 'book room');
});

test('quickAdd: ชื่อวันเดี่ยว ๆ = วันนั้นที่จะถึงก่อน (ไม่นับวันนี้)', function () {
  eq(qa('ส่งงาน ศุกร์').dueOn, nextDow(5));
  eq(qa('ส่งงาน ศุกร์').name, 'ส่งงาน');
  eq(qa('ส่งงาน วันจันทร์').dueOn, nextDow(1));
  eq(qa('ประชุม พฤหัส').dueOn, nextDow(4));
  eq(qa('ประชุม พฤหัสบดี').dueOn, nextDow(4));
  eq(qa('send report friday').dueOn, nextDow(5));
  eq(qa('send report fri').dueOn, nextDow(5));
});

test('quickAdd: ชื่อวันที่ติดอยู่ในคำอื่นไม่โดนตัด', function () {
  /* "พระจันทร์" มี "จันทร์" อยู่ในคำ — ต้องไม่ถูกมองเป็นวันจันทร์ */
  eq(qa('ถ่ายภาพพระจันทร์'), { name: 'ถ่ายภาพพระจันทร์' });
});

test('quickAdd: วันที่แบบ 25 ธ.ค. / 25 ธันวาคม / 25/12', function () {
  function expectFor(d, m) {
    var y = new Date(S.today() + 'T00:00:00').getFullYear();
    var c = S.iso(new Date(y, m - 1, d));
    return c < S.today() ? S.iso(new Date(y + 1, m - 1, d)) : c;
  }
  eq(qa('ปิดงบ 25 ธ.ค.').dueOn, expectFor(25, 12));
  eq(qa('ปิดงบ 25 ธันวาคม').dueOn, expectFor(25, 12));
  eq(qa('ปิดงบ 25/12').dueOn, expectFor(25, 12));
  eq(qa('ปิดงบ 25 ธ.ค.').name, 'ปิดงบ');
  eq(qa('ปิดงบ 1/3').dueOn, expectFor(1, 3));
});

test('quickAdd: วันที่ที่ไม่มีอยู่จริง (31 ก.พ.) ไม่ถูกแยก', function () {
  eq(qa('ปิดงบ 31 กุมภาพันธ์'), { name: 'ปิดงบ 31 กุมภาพันธ์' });
});

test('quickAdd: ถ้าตัดแล้วชื่อว่าง = ไม่แตะอะไรเลย', function () {
  eq(qa('พรุ่งนี้'), { name: 'พรุ่งนี้' });
  eq(qa('@สมชาย'), { name: '@สมชาย' });
});

test('quickAdd: #เซกชัน (ขึ้นต้นตรงและมีอันเดียว)', function () {
  var r = qa('ถ่ายรูป #กำลัง');
  eq(r.sectionId, 's_l2');
  eq(r.name, 'ถ่ายรูป');
  eq(qa('ถ่ายรูป #ไม่มีเซกชันนี้'), { name: 'ถ่ายรูป #ไม่มีเซกชันนี้' });
  eq(S.quickAdd('ถ่ายรูป #กำลัง', 'p_launch', true), { name: 'ถ่ายรูป #กำลัง' });   // noSection (งานย่อย) = ไม่แยกเซกชัน
});

test('quickAdd: รวม @ชื่อ + วัน + #เซกชัน ในบรรทัดเดียว', function () {
  var r = qa('ตรวจสัญญา @สมชาย พรุ่งนี้ #รอตรวจ');
  eq(r.name, 'ตรวจสัญญา');
  eq(r.assigneeId, 'u_nan');
  eq(r.dueOn, S.addDays(S.today(), 1));
  eq(r.sectionId, 's_l3');
});

test('createTasks: วางหลายบรรทัด = หลายงาน แยก @ชื่อ/วันที่ทีละบรรทัด', function () {
  var before = S.db.tasks.length;
  var made = S.createTasks(['งาน ก @สมชาย พรุ่งนี้', 'งาน ข', '  '], 'p_ops', 's_o1');
  eq(made.length, 2);
  eq(S.db.tasks.length, before + 2);
  eq(made[0].name, 'งาน ก');
  eq(made[0].assigneeId, 'u_nan');
  eq(made[0].dueOn, S.addDays(S.today(), 1));
  eq(made[1].name, 'งาน ข');
});
