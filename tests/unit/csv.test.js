/* นำเข้า CSV: แยกบรรทัด จับคู่หัวตาราง (ไทย / Asana) และสร้างงานตามที่จับคู่ */

test('parseCsv: เครื่องหมายคำพูด จุลภาค บรรทัดใหม่ในเซลล์ และ BOM', function () {
  var rows = S.parseCsv('﻿a,b,c\r\n"x,1","he said ""hi""","line1\nline2"\r\n\r\n');
  eq(rows, [['a', 'b', 'c'], ['x,1', 'he said "hi"', 'line1\nline2']]);
});

test('parseCsv: ข้ามบรรทัดว่าง และบรรทัดสุดท้ายไม่มี newline', function () {
  eq(S.parseCsv('a,b\n\n1,2'), [['a', 'b'], ['1', '2']]);
  eq(S.parseCsv(''), []);
});

test('csvPreview: จับคู่หัวตารางภาษาไทย', function () {
  var p = S.csvPreview('p_ops', 'ชื่องาน,ผู้รับผิดชอบ,กำหนดส่ง,ความสำคัญ,รายละเอียด,วันเริ่ม\nทำรายงาน,สมชาย,25/11/2569,high,โน้ต,2026-11-20\n');
  eq(p.guess, ['name', 'assignee', 'due', 'priority', 'notes', 'start']);
  eq(p.total, 1);
});

test('csvPreview: จับคู่หัวตารางของ Asana (ไฟล์ส่งออกจริง)', function () {
  var head = 'Task ID,Created At,Completed At,Last Modified,Name,Section/Column,Assignee,Assignee Email,Start Date,Due Date,Tags,Notes,Projects,Parent task,Blocked By (Dependencies),Blocking (Dependents),Priority';
  var p = S.csvPreview('p_ops', head + '\n1,2026-11-01,,2026-11-02,งาน A,To do,Somchai,somchai@example.com,2026-11-03,2026-11-05,x,note,P,,,,high\n', 'asana');
  var m = {};
  p.head.forEach(function (h, i) { m[h] = p.guess[i]; });
  eq(m['Task ID'], 'ignore');
  eq(m['Name'], 'name');
  eq(m['Section/Column'], 'section');
  eq(m['Assignee'], 'assignee');
  eq(m['Assignee Email'], 'assigneeEmail');
  eq(m['Start Date'], 'start');
  eq(m['Due Date'], 'due');
  eq(m['Tags'], 'tags');
  eq(m['Notes'], 'notes');
  eq(m['Parent task'], 'parent');
  eq(m['Blocked By (Dependencies)'], 'blockedBy');
  eq(m['Completed At'], 'completed');
  eq(m['Priority'], 'priority');
  eq(m['Created At'], 'ignore');
});

test('importTasksCsv: นำเข้าหัวตารางไทย พร้อมวันที่ พ.ศ. และสร้างเซกชันใหม่', function () {
  asRole('admin');
  var before = S.tasksInProject('p_ops').length;
  var csv = 'ชื่องาน,ผู้รับผิดชอบ,กำหนดส่ง,ความสำคัญ,เซกชัน\n' +
    'ทำรายงาน,สมชาย,25/11/2569,high,งานใหม่\n' +
    'ส่งเอกสาร,,2026-12-31,urgent,งานใหม่\n';
  var res = S.importTasksCsv('p_ops', csv);
  eq(res.tasks, 2);
  eq(res.sections, 1);
  eq(S.tasksInProject('p_ops').length, before + 2);
  var t = S.db.tasks.filter(function (x) { return x.name === 'ทำรายงาน'; })[0];
  ok(t, 'ไม่พบงานที่นำเข้า');
  eq(t.dueOn, '2026-11-25', 'พ.ศ. 2569 ต้องแปลงเป็น ค.ศ. 2026');
  eq(t.assigneeId, 'u_nan');
  eq(t.priority, 'high');
  eq(S.db.tasks.filter(function (x) { return x.name === 'ส่งเอกสาร'; })[0].dueOn, '2026-12-31');
});

test('importTasksCsvMapped: ไม่มีคอลัมน์ชื่องาน / ไฟล์ว่าง = ปฏิเสธ', function () {
  asRole('admin');
  throws(function () { S.importTasksCsvMapped('p_ops', 'a,b\n1,2\n', ['ignore', 'ignore']); });
  throws(function () { S.importTasksCsvMapped('p_ops', 'ชื่องาน\n', ['name']); });
});

test('importTasksCsv: คนที่ไม่ใช่เจ้าของ/ผู้ดูแลโปรเจกต์นำเข้าไม่ได้', function () {
  asRole('member');
  S.project('p_ops').owner = 'u_nan';                    // ฉันเป็นสมาชิกทั่วไป ไม่ใช่เจ้าของ
  throws(function () { S.importTasksCsv('p_ops', 'ชื่องาน\nก\n'); });
});

test('L2: goalsCsv กันสูตร Excel (ชื่อขึ้นต้นด้วย = + @ -) เหมือน CSV อื่น', function () {
  asRole('admin');
  var g = S.createGoal({ name: '=HYPERLINK("https://evil.example","x")' });
  ok(g, 'สร้างเป้าหมายไม่ได้');
  var csv = S.goalsCsv([g]);
  var row = csv.replace(/^﻿/, '').split('\r\n')[1];
  ok(row.indexOf('"\'=HYPERLINK') === 0, 'ต้องมี \' นำหน้าสูตร: ' + row.slice(0, 40));
});
