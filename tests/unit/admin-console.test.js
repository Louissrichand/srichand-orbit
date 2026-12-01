/* จัดการองค์กร — ตัวย่อชื่อ ส่งออกรายชื่อ CSV อ่านข้อความเพิ่มหลายคน ตัวกรองสมาชิก คนที่ถูกลบ และนับไฟล์แนบ */

test('initials: ตัดสัญลักษณ์ทิ้ง ชื่อขึ้นต้นด้วย < ไม่ขึ้น "<S"', function () {
  eq(S.initials('<Somchai'), 'So');
  eq(S.initials('<script>alert(1)</script>'), 'SS');
  eq(S.initials('  "Somchai Jaidee"  '), 'SJ');
  eq(S.initials('***'), '?');
  eq(S.initials(''), '?');
  eq(S.initials(null), '?');
});

test('initials: อังกฤษคำเดียวตัวแรกใหญ่ตัวที่สองเล็ก สองคำใช้คำแรก+คำสุดท้าย', function () {
  eq(S.initials('somchai'), 'So');
  eq(S.initials('SOMCHAI'), 'So');
  eq(S.initials('anna maria lopez'), 'AL');
  eq(S.initials('somchai.k@example.com'), 'SK');
});

test('initials: ไทยใช้พยัญชนะ ข้ามสระหน้า และเก็บสระบน/ล่างไว้กับตัวอักษร', function () {
  eq(S.initials('สมชาย'), 'สม');
  eq(S.initials('สมชาย ใจดี'), 'สจ');
  eq(S.initials('เอกชัย'), 'อก');
  eq(S.initials('นิด'), 'นิด');
});

test('membersCsv: หัวตาราง BOM ป้ายบทบาท หัวหน้า และกันสูตร Excel', function () {
  fresh();
  asRole('admin');
  var db = S.db;
  var other = db.users.filter(function (u) { return u.id !== db.currentUserId; })[0];
  other.name = '=HYPERLINK("http://x","y")';
  other.managerId = db.currentUserId;
  other.role = 'viewer';
  var csv = S.membersCsv();
  ok(csv.charCodeAt(0) === 0xFEFF, 'มี BOM');
  var rows = S.parseCsv(csv);
  eq(rows[0], ['ชื่อ', 'อีเมล', 'บทบาท', 'หัวหน้า', 'ทีม', 'เข้าใช้ล่าสุด', 'สถานะ']);
  eq(rows.length, db.users.length + 1);
  ok(csv.indexOf('"\'=HYPERLINK(""http://x"",""y"")"') >= 0, 'ใส่ \' นำหน้าและ escape เครื่องหมายคำพูด');
  var line = rows.filter(function (r) { return r[1] === other.email; })[0];
  eq(line[2], 'ผู้ชม');
  eq(line[3], S.me().name);
});

test('membersCsv: คนที่ไม่ใช่ผู้ดูแลระบบได้ข้อความว่าง', function () {
  fresh();
  asRole('member');
  eq(S.membersCsv(), '');
});

test('parseBulkMembers: อีเมล, ชื่อ, ทีม, บทบาท (ไทย/อังกฤษ), อีเมลหัวหน้า และทีมใหม่', function () {
  fresh();
  var r = S.parseBulkMembers('อีเมล,ชื่อ,ทีม\n' +
    'a@x.com, เอ, ทีมใหม่ A, ผู้ชม, boss@x.com\n' +
    'b@x.com;บี;ทีมใหม่ a;Guest\n' +
    '\n' +
    'c@x.com\tซี\t\tแอดมิน\n' +
    'd@x.com, ดี, , หัวหน้าใหญ่', 'member');
  eq(r.rows.length, 4);
  eq(r.rows[0], { email: 'a@x.com', name: 'เอ', team: 'ทีมใหม่ A', role: 'viewer', managerEmail: 'boss@x.com' });
  eq(r.rows[1].role, 'guest');
  eq(r.rows[2].role, 'admin');
  eq(r.rows[3].role, 'member');                     // ไม่รู้จัก -> บทบาทที่เลือกในหน้าต่าง
  eq(r.badRole, [{ line: 6, text: 'หัวหน้าใหญ่' }]);
  eq(r.newTeams, ['ทีมใหม่ A']);                     // ไม่สนตัวพิมพ์ ชื่อซ้ำนับครั้งเดียว
});

test('parseBulkMembers: ไฟล์ CSV ที่มีเครื่องหมายคำพูด', function () {
  fresh();
  var r = S.parseBulkMembers('email,name,team,role\n"e@x.com","Doe, Jane",,viewer\n', 'member', true);
  eq(r.rows.length, 1);
  eq(r.rows[0].name, 'Doe, Jane');
  eq(r.rows[0].role, 'viewer');
});

test('bulkAddUsers: บทบาทรายบรรทัดและหัวหน้า (รวมหัวหน้าที่อยู่ในไฟล์เดียวกัน)', function () {
  fresh();
  asRole('admin');
  var p = S.parseBulkMembers('boss@x.com, บอส\nkid@x.com, ลูกทีม, , ผู้ชม, BOSS@x.com\nlost@x.com, หาย, , , nobody@x.com', 'member');
  var res = S.bulkAddUsers(p.rows, 'member');
  eq(res.added.length, 3);
  var kid = S.db.users.filter(function (u) { return u.email === 'kid@x.com'; })[0];
  var boss = S.db.users.filter(function (u) { return u.email === 'boss@x.com'; })[0];
  eq(kid.role, 'viewer');
  eq(kid.managerId, boss.id);
  eq(res.managers, 1);
  eq(res.managerMissing, ['nobody@x.com']);
});

test('roleFromText: รับชื่อไทย อังกฤษ และชื่อเก่า', function () {
  eq(S.roleFromText('ผู้ดูแลระบบ'), 'admin');
  eq(S.roleFromText(' Admin '), 'admin');
  eq(S.roleFromText('ดูอย่างเดียว'), 'viewer');
  eq(S.roleFromText('บุคคลภายนอก'), 'guest');
  eq(S.roleFromText('xyz'), null);
});

test('filterMembers + memberStatus: ค้นชื่อ/อีเมล บทบาท สถานะ', function () {
  fresh();
  asRole('admin');
  var db = S.db;
  var others = db.users.filter(function (u) { return u.id !== db.currentUserId; });
  others[0].active = false;
  others[1].lastSeenAt = null;
  db.users.forEach(function (u) { if (u !== others[1] && u.active !== false) u.lastSeenAt = '2026-11-30T00:00:00Z'; });
  eq(S.memberStatus(others[0]), 'off');
  eq(S.memberStatus(others[1].id), 'never');
  eq(S.filterMembers({ status: 'off' }).map(function (u) { return u.id; }), [others[0].id]);
  eq(S.filterMembers({ status: 'never' }).map(function (u) { return u.id; }), [others[1].id]);
  eq(S.filterMembers({ status: 'active' }).length, db.users.length - 1);
  eq(S.filterMembers({ q: others[1].email.toUpperCase() }).length, 1);
  eq(S.filterMembers({ role: 'admin' }).every(function (u) { return u.role === 'admin'; }), true);
});

test('removedMembers + restoreRemovedUser: ลบแล้วเพิ่มกลับด้วยรหัสเดิม', function () {
  fresh();
  asRole('admin');
  var db = S.db;
  var v = db.users.filter(function (u) { return u.id !== db.currentUserId; })[0];
  var vid = v.id, vname = v.name;
  ok(S.removeUser(vid));
  var gone = S.removedMembers();
  eq(gone[0].id, vid);
  eq(gone[0].name, vname);
  eq(gone[0].by, db.currentUserId);
  var back = S.restoreRemovedUser(vid);
  ok(back && back.id === vid, 'รหัสเดิม');
  eq(back.role, 'member');
  eq(S.removedMembers().filter(function (r) { return r.id === vid; }).length, 0);
});

test('fileStats: ไฟล์ที่เป็นลิงก์ไม่นับเป็นไฟล์ฝังในไฟล์ข้อมูล', function () {
  fresh();
  var t = S.db.tasks[0];
  t.attachments = [{ id: 'a1', name: 'link.pdf', url: 'https://example.com/a.pdf' },
                   { id: 'a2', name: 'x.txt', url: 'data:text/plain;base64,aGVsbG8=', size: 5 }];
  var st = S.fileStats();
  ok(st.total >= 2);
  ok(st.linked >= 1 && st.embedded >= 1);
  eq(st.total, st.linked + st.embedded);
});

test('หัวหน้า: ผู้ชม/บุคคลภายนอก/บัญชีที่ปิดเป็นหัวหน้าไม่ได้ ทั้ง setManager และ bulkAddUsers (บอกในสรุป)', function () {
  fresh();
  asRole('admin');
  var usr = function (id) { return S.db.users.filter(function (u) { return u.id === id; })[0]; };
  usr('u_ploy').role = 'viewer';
  usr('u_tor').role = 'guest';
  eq(S.setManager('u_nan', 'u_ploy'), false, 'ผู้ชม');
  eq(S.setManager('u_nan', 'u_tor'), false, 'บุคคลภายนอก');
  usr('u_tor').role = 'member'; usr('u_tor').active = false;
  eq(S.setManager('u_nan', 'u_tor'), false, 'บัญชีที่ปิด');
  usr('u_tor').active = true;
  eq(S.setManager('u_nan', 'u_tor'), true);
  eq(S.setManager('u_nan', null), true, 'เอาหัวหน้าออกได้เสมอ');
  var ploy = usr('u_ploy');
  var p = S.parseBulkMembers('v@x.com, ผู้ชม, , ผู้ชม\nkid@x.com, ลูก, , , v@x.com\nkid2@x.com, ลูก2, , , ' + ploy.email, 'member');
  var res = S.bulkAddUsers(p.rows, 'member');
  eq(res.added.length, 3);
  eq(res.managers, 0);
  eq(res.managerSkipped.sort(), ['v@x.com', String(ploy.email).toLowerCase()].sort());
  ok(S.db.users.filter(function (u) { return u.email === 'kid@x.com'; })[0].managerId == null);
});
