/* ตรวจเทคนิครอบ 2 — วันหยุด (B1), ทำซ้ำรายเดือน (B2), พิมพ์เร็ว (B3), วันที่ใน CSV (B4),
 * กันสูตร Excel (S9), สีที่ไม่ใช่สีจริง (S3), รวมคนที่เพิ่มล่วงหน้า (D11) */

function useDefaultHolidays() { delete S.db.settings.holidays; }

test('B1: วันหยุดราชการไม่ใช่วันทำงาน และการเลื่อนวันข้ามวันหยุด', function () {
  useDefaultHolidays();
  eq(S.holidayName('2026-12-07'), 'ชดเชยวันพ่อแห่งชาติ');
  eq(S.isWorkday('2026-12-07', 'mon-fri'), false);
  eq(S.isWorkday('2026-12-08', 'mon-fri'), true);
  eq(S.isWorkday('2026-12-07', 'all'), true);                     // โหมด "ทุกวัน" นับวันปฏิทิน
  eq(S.nextWorkday('2026-12-05', 'mon-fri'), '2026-12-08');       // เสาร์ → ข้ามอาทิตย์และวันหยุดจันทร์
  eq(S.shiftDate('2026-12-09', 1, 'workdays', 'mon-fri'), '2026-12-11');   // ข้าม 10 ธ.ค. วันรัฐธรรมนูญ
});

test('B1: ผู้ดูแลตั้งวันหยุดเองได้ (ปี พ.ศ. ได้) ว่าง = กลับไปค่าเริ่มต้น บรรทัดผิด = ไม่บันทึก', function () {
  useDefaultHolidays();
  var r = S.setHolidays('2028-01-03 ชดเชยปีใหม่\n2571-04-13 สงกรานต์');
  eq(r.ok, true);
  eq(r.n, 2);
  eq(S.holidayName('2028-04-13'), 'สงกรานต์');
  eq(S.isWorkday('2028-01-03', 'mon-fri'), false);
  eq(S.holidayName('2026-12-07'), '');                            // ตั้งเองแล้วไม่ปนค่าเริ่มต้น
  var bad = S.setHolidays('2028-02-30 ไม่มีวันนี้');
  eq(bad.ok, false);
  eq(S.holidayName('2028-04-13'), 'สงกรานต์');                    // ของเดิมยังอยู่
  S.setHolidays('');
  eq(S.holidayName('2026-12-07'), 'ชดเชยวันพ่อแห่งชาติ');
});

test('B1: สมาชิกธรรมดาตั้งวันหยุดไม่ได้', function () {
  asRole('member');
  var r = S.setHolidays('2028-01-03 x');
  ok(!r || !r.ok, 'สมาชิกต้องตั้งไม่ได้');
});

test('B2: ทำซ้ำรายเดือนวันที่ 31 ไม่ติดที่ 28', function () {
  var t = S.createTask({ name: 'ปิดบัญชีสิ้นเดือน', dueOn: '2027-01-31', recur: { freq: 'monthly', interval: 1 } }, 'p_ops', 's_o1');
  var seen = [];
  for (var i = 0; i < 4; i++) {
    S.updateTask(t.id, { completed: true });
    var next = S.db.tasks.filter(function (x) { return x.name === 'ปิดบัญชีสิ้นเดือน' && !x.completed; })[0];
    seen.push(next.dueOn);
    t = next;
  }
  eq(seen, ['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
});

test('B2: ย้ายวันครบกำหนดเองแล้ว รอบถัดไปยึดวันใหม่', function () {
  eq(S.nextOccurrence({ recur: { freq: 'monthly', interval: 1, anchorDay: 31 }, dueOn: '2027-03-15' }), '2027-04-15');
  eq(S.nextOccurrence({ recur: { freq: 'monthly', interval: 1, anchorDay: 31 }, dueOn: '2027-02-28' }), '2027-03-31');
  eq(S.nextOccurrence({ recur: { freq: 'yearly', interval: 1, anchorDay: 29 }, dueOn: '2027-02-28' }), '2028-02-29');
});

test('B3: พิมพ์เร็วไม่ตัดคำที่ไม่ใช่วันที่', function () {
  eq(S.quickAdd('ติดต่อ Mon Ami ร้านอาหาร', 'p_launch'), { name: 'ติดต่อ Mon Ami ร้านอาหาร' });
  eq(S.quickAdd('แก้ไขเวอร์ชัน 2/3 ของเอกสาร', 'p_launch'), { name: 'แก้ไขเวอร์ชัน 2/3 ของเอกสาร' });
  eq(S.quickAdd('ตอบข้อ 1/2 ในแบบฟอร์ม', 'p_launch'), { name: 'ตอบข้อ 1/2 ในแบบฟอร์ม' });
  eq(S.quickAdd('send report fri', 'p_launch').dueOn, nextDow(5));          // ชื่อย่อท้ายบรรทัดยังใช้ได้
});

test('B3: ปีหลังชื่อเดือน (พ.ศ./ค.ศ.) ถูกอ่านและไม่ค้างในชื่องาน', function () {
  eq(S.quickAdd('ทบทวน 3 มีนาคม 2571', 'p_launch'), { name: 'ทบทวน', dueOn: '2028-03-03' });
  eq(S.quickAdd('ทบทวน 3 มี.ค. 2028', 'p_launch'), { name: 'ทบทวน', dueOn: '2028-03-03' });
  eq(S.quickAdd('ปิดงบ 15/12/2570', 'p_launch'), { name: 'ปิดงบ', dueOn: '2027-12-15' });
});

test('B4: นำเข้า CSV ไม่รับวันที่ที่ไม่มีอยู่จริง และอ่านแบบ เดือน/วัน/ปี ที่ชัดเจน', function () {
  var csv = 'ชื่องาน,กำหนดส่ง\nงาน ก,31/02/2027\nงาน ข,11/25/2027\nงาน ค,25/11/2570\n';
  S.importTasksCsv('p_ops', csv);
  function due(n) { return S.db.tasks.filter(function (t) { return t.name === n; })[0].dueOn; }
  eq(due('งาน ก'), null);
  eq(due('งาน ข'), '2027-11-25');
  eq(due('งาน ค'), '2027-11-25');
});

test('S9: ส่งออก CSV กันสูตร Excel และนำเข้ากลับได้ชื่อเดิม', function () {
  S.createTask({ name: '=HYPERLINK("http://x","คลิก")' }, 'p_ops', 's_o1');
  S.createTask({ name: '-ลดราคา' }, 'p_ops', 's_o1');
  var out = S.projectCsv('p_ops');
  ok(out.indexOf('"\'=HYPERLINK(') >= 0, 'ต้องมี \' นำหน้าสูตร');
  ok(out.indexOf('\'-ลดราคา') >= 0, 'ต้องมี \' นำหน้า - ที่ไม่ใช่ตัวเลข');
  var rows = S.parseCsv(out);
  var names = rows.map(function (r) { return r[1]; });
  ok(rows.some(function (r) { return r.indexOf('=HYPERLINK("http://x","คลิก")') >= 0; }), 'นำเข้ากลับต้องได้ชื่อเดิม ' + JSON.stringify(names.slice(0, 3)));
});

test('S3: สีที่ไม่ใช่สีจริงถูกเปลี่ยนเป็นสีเทาตอนบันทึกและตอนโหลด', function () {
  S.updateProject('p_launch', { color: 'red;"><img src=x onerror=alert(1)>' });
  eq(S.project('p_launch').color, '#9ca0a8');
  S.updateProject('p_launch', { color: '#4573d2' });
  eq(S.project('p_launch').color, '#4573d2');
  var d = JSON.parse(S.snapshotJSON());
  d.users[0].color = 'x" onmouseover="alert(1)';
  d.projects[0].color = 'var(--accent)';
  S.replaceDb(d);
  eq(S.db.users[0].color, '#9ca0a8');
  eq(S.db.projects[0].color, 'var(--accent)');
  eq(S.cssColor('rgba(0, 0, 0, .1)'), 'rgba(0, 0, 0, .1)');
  eq(S.cssColor('url(javascript:x)'), '#9ca0a8');
});

test('D11: คนที่เพิ่มไว้ล่วงหน้าล็อกอินครั้งแรก = คนเดิม งานที่มอบไว้ตามมาด้วย', function () {
  var pre = { id: 'u_mx0000aa_pre123', name: 'น้องใหม่', email: 'New.Hire@Example.test', color: '#4573d2', role: 'member', lastSeenAt: null };
  S.db.users.push(pre);
  var t = S.createTask({ name: 'งานรอคนใหม่', assigneeId: pre.id, notes: 'ฝาก @[น้องใหม่](' + pre.id + ') ด้วย' }, 'p_ops', 's_o1');
  S.adoptIdentity({ id: 'u_entra-oid-1', name: 'New Hire', email: 'new.hire@example.test' });
  var same = S.db.users.filter(function (u) { return String(u.email).toLowerCase() === 'new.hire@example.test'; });
  eq(same.length, 1, 'อีเมลเดียวต้องเหลือคนเดียว');
  eq(same[0].id, 'u_entra-oid-1');
  eq(same[0].role, 'member');
  eq(S.task(t.id).assigneeId, 'u_entra-oid-1');
  ok(S.task(t.id).notes.indexOf('u_entra-oid-1') >= 0, 'การกล่าวถึงในข้อความต้องเปลี่ยนรหัสตาม');
  eq(S.db.currentUserId, 'u_entra-oid-1');
});

test('D11: รวมรายชื่อซ้ำที่เกิดไปแล้ว (มีทั้งตัวจริงและตัวที่เพิ่มล่วงหน้า)', function () {
  S.db.users.push({ id: 'u_entra-oid-2', name: 'Real', email: 'dup@example.test', color: '#4573d2', role: 'member', lastSeenAt: '2026-12-01T00:00:00Z', authBy: 'microsoft' });
  S.db.users.push({ id: 'u_mx0000bb_pre456', name: 'ตัวเงา', email: 'DUP@example.test', color: '#4573d2', role: 'member', lastSeenAt: null, title: 'BD' });
  var t = S.createTask({ name: 'งานของตัวเงา', assigneeId: 'u_mx0000bb_pre456' }, 'p_ops', 's_o1');
  S.adoptIdentity({ id: 'u_entra-oid-2', name: 'Real', email: 'dup@example.test' });
  var same = S.db.users.filter(function (u) { return String(u.email).toLowerCase() === 'dup@example.test'; });
  eq(same.length, 1);
  eq(same[0].title, 'BD');                                          // ช่องที่ตัวจริงไม่มี เติมจากตัวเงา
  eq(S.task(t.id).assigneeId, 'u_entra-oid-2');
});
