/* ตรวจความปลอดภัย + QA รอบสิทธิ์ผู้ดูแล — ด่านสิทธิ์ในชั้นข้อมูล (H1 H2 M1 M2 L1–L3)
 * ทุกเทสต์เริ่มจากข้อมูลตัวอย่าง: u_me = ผู้ดูแลระบบ, u_nan/u_ploy/u_tor = สมาชิก */

/* แก้ข้อมูลตรง ๆ ในเทสต์แล้วต้องล้างดัชนี (สิทธิ์รายโปรเจกต์จำคำตอบไว้ต่อคู่ คน|โปรเจกต์) */
function apAs(id) { S.db.currentUserId = id; S.reindex(); }
function apUser(id) { return S.db.users.filter(function (u) { return u.id === id; })[0]; }
function apPm(pid, uid, access) {
  S.db.projectMembers = (S.db.projectMembers || []).filter(function (m) { return !(m.projectId === pid && m.userId === uid); });
  if (access) S.db.projectMembers.push({ projectId: pid, userId: uid, access: access });
  S.reindex();
}
function apAccessOf(pid, uid) {
  var m = (S.db.projectMembers || []).filter(function (x) { return x.projectId === pid && x.userId === uid; })[0];
  return m ? m.access : null;
}
function apAudit(action) { return (S.db.audit || []).filter(function (a) { return a.action === action; }); }

/* ---------- L1 ---------- */
test('L1: ผู้ดูแลที่ถูกปิดบัญชีเรียกฟังก์ชันผู้ดูแลไม่ได้ (isAdmin ตรวจว่ายังใช้งานอยู่)', function () {
  apUser('u_me').active = false;
  eq(S.isAdmin(), false);
  eq(S.setOrgLang('en'), false);
  eq(S.setUserName('u_nan', 'ชื่อใหม่'), false);
  eq(apUser('u_nan').name !== 'ชื่อใหม่', true);
});

/* ---------- L2 ---------- */
test('L2: ลบ/ลดสิทธิ์ผู้ดูแลที่ถูกปิดบัญชีได้ แม้เหลือผู้ดูแลที่ใช้งานอยู่คนเดียว', function () {
  apUser('u_nan').role = 'admin';
  apUser('u_nan').active = false;
  eq(S.adminCount(), 1);
  eq(S.setRole('u_nan', 'member'), true, 'ลดสิทธิ์ผู้ดูแลที่ปิดบัญชีแล้วได้');
  apUser('u_nan').role = 'admin';
  eq(S.removeUser('u_nan'), true, 'ลบผู้ดูแลที่ปิดบัญชีแล้วได้');
  eq(S.setRole('u_me', 'member'), false, 'ผู้ดูแลที่ใช้งานอยู่คนสุดท้ายยังลดสิทธิ์ไม่ได้');
});

/* ---------- L3 ---------- */
test('L3: setProjectMember ลดผู้ดูแลโปรเจกต์คนสุดท้ายของโปรเจกต์ปิดไม่ได้', function () {
  var p = S.project('p_ops');
  p.visibility = 'private';
  apPm('p_ops', 'u_nan', 'admin');
  eq(S.setProjectMember('p_ops', 'u_nan', 'view'), false);
  eq(apAccessOf('p_ops', 'u_nan'), 'admin');
  apPm('p_ops', 'u_tor', 'admin');
  eq(S.setProjectMember('p_ops', 'u_nan', 'view'), true, 'มีผู้ดูแลโปรเจกต์อีกคนแล้วลดได้');
});

/* ---------- M1 ---------- */
test('M1: บุคคลภายนอกที่เป็น "ผู้ดูแลโปรเจกต์" เปิดโปรเจกต์ปิดหรือเพิ่มคนไม่ได้ (เพดาน = แก้ไขได้)', function () {
  var p = S.project('p_ops');
  p.visibility = 'private';
  apPm('p_ops', 'u_nan', 'admin');
  apUser('u_nan').role = 'guest';
  apAs('u_nan');
  eq(S.projectAccess('p_ops'), 'edit');
  eq(S.canAddMembers('p_ops'), false);
  eq(S.setProjectVisibility('p_ops', 'org'), false);
  eq(p.visibility, 'private');
  eq(S.setProjectMember('p_ops', 'u_tor', 'edit'), false);
  eq(apAccessOf('p_ops', 'u_tor'), null);
});

/* ---------- M2 ---------- */
test('M2: setProjectLocked เฉพาะผู้ดูแลระบบ', function () {
  apAs('u_nan');
  apPm('p_launch', 'u_nan', 'admin');
  eq(S.setProjectLocked('p_launch', true), false);
  eq(S.project('p_launch').locked, false);
  apAs('u_me');
  eq(S.setProjectLocked('p_launch', true), true);
  eq(S.project('p_launch').locked, true);
});

test('M2: updateProject ไม่รับช่องสิทธิ์ (visibility/locked/owner/teams) จากคนที่ไม่มีสิทธิ์', function () {
  var p = S.project('p_ops');
  p.visibility = 'private'; p.locked = true;
  apPm('p_ops', 'u_nan', 'edit');
  apAs('u_nan');
  S.updateProject('p_ops', { visibility: 'org', locked: false, owner: 'u_nan', teams: [{ id: 'tm_x', access: 'admin' }], name: 'เปลี่ยนชื่อ' });
  eq([p.visibility, p.locked, p.owner === 'u_nan', (p.teams || []).length], ['private', true, false, 0]);
  /* M2 รอบสอง — ชื่อ/สี/ไอคอน = แก้โครงสร้างโปรเจกต์ (เจ้าของ/ผู้ดูแลโปรเจกต์) สมาชิก "แก้ไขได้" เปลี่ยนไม่ได้แล้ว */
  eq(p.name, 'IT & Operations', 'สมาชิกแก้ไขได้เปลี่ยนชื่อโปรเจกต์ไม่ได้');
  apPm('p_ops', 'u_nan', 'admin');
  S.updateProject('p_ops', { name: 'เปลี่ยนชื่อ' });
  eq(p.name, 'เปลี่ยนชื่อ', 'ผู้ดูแลโปรเจกต์เปลี่ยนชื่อได้');
  /* ผู้ดูแลระบบ: ช่องสิทธิ์ต้องผ่านฟังก์ชันที่มีด่านของมันเอง */
  apAs('u_me');
  S.updateProject('p_ops', { owner: 'u_ploy', visibility: 'org' });
  eq([p.owner, p.visibility], ['u_ploy', 'org']);
  ok(apAudit('project.owner').length >= 1, 'เปลี่ยนเจ้าของต้องลงบันทึกผู้ดูแล');
});

test('M2: updateProject — ดูอย่างเดียว/คนที่แก้โปรเจกต์ไม่ได้ แก้อะไรไม่ได้เลย', function () {
  var p = S.project('p_launch'), name0 = p.name;
  apAs('u_nan');
  apPm('p_launch', 'u_nan', 'view');
  S.updateProject('p_launch', { name: 'x' });
  eq(p.name, name0);
});

test('M2: Store.setProjectMember ไม่มีทางลัด quiet ข้ามด่าน', function () {
  apAs('u_nan');
  S.project('p_ops').visibility = 'private';
  eq(S.setProjectMember('p_ops', 'u_nan', 'admin', true), false);
  eq(apAccessOf('p_ops', 'u_nan'), null);
});

test('M2: updateTask แก้งานในโปรเจกต์ปิดที่ตัวเองมองไม่เห็นไม่ได้', function () {
  var t = taskNamed('สำรองข้อมูลอัตโนมัติรายวัน');           // อยู่ใน p_ops
  S.project('p_ops').visibility = 'private';
  t.assigneeId = 'u_tor'; t.createdBy = 'u_tor'; t.followers = [];
  apAs('u_nan');
  eq(S.canSeeTask(t.id), false);
  var name0 = t.name;
  S.updateTask(t.id, { name: 'ถูกแก้ชื่อ' });
  eq(t.name, name0);
  S.updateTask(t.id, { name: 'ถูกแก้ชื่อ' }, { quiet: true });
  eq(t.name, name0);
});

test('M2: setCurrentUser สลับไปบัญชีที่สิทธิ์สูงกว่าไม่ได้ (กลับบัญชีต้นทางได้)', function () {
  apAs('u_nan');
  eq(S.setCurrentUser('u_me'), false, 'สมาชิกสลับเป็นผู้ดูแลไม่ได้');
  eq(S.db.currentUserId, 'u_nan');
  apAs('u_me');
  eq(S.setCurrentUser('u_nan'), true, 'ผู้ดูแลดูในมุมสมาชิกได้');
  eq(S.setCurrentUser('u_me'), true, 'กลับบัญชีต้นทางได้');
  eq(S.db.currentUserId, 'u_me');
});

/* ---------- H1 ---------- */
test('H1: สมาชิกแชร์โปรเจกต์ปิดที่ล็อกให้ทีมของตัวเองเพื่อยกตัวเองเป็นผู้ดูแลไม่ได้', function () {
  var p = S.project('p_ops');
  p.visibility = 'private'; p.locked = true;
  apPm('p_ops', 'u_nan', 'edit');
  S.db.settings.createTeam = 'members';     // adm-share E — ค่าเริ่มต้นทีม = เฉพาะผู้ดูแลระบบ เทสต์นี้ต้องให้สมาชิกสร้างได้
  apAs('u_nan');
  var t = S.createTeam({ name: 'ทีมลับ' });
  ok(t, 'สมาชิกสร้างทีมได้');
  eq(S.shareProjectWithTeam('p_ops', t.id, 'admin'), false);
  eq(S.shareProjectWithTeam('p_ops', t.id, 'edit'), false, 'โปรเจกต์ล็อก แชร์ไม่ได้');
  eq(S.projectAccess('p_ops'), 'edit');
  eq((p.teams || []).length, 0);
});

test('H1: แชร์ให้ทีมได้ไม่เกินสิทธิ์ของตัวเอง และให้ "ผู้ดูแล" ผ่านทีมได้เฉพาะผู้ดูแลระบบ', function () {
  var p = S.project('p_ops');
  p.visibility = 'private'; p.locked = false;
  apPm('p_ops', 'u_nan', 'admin');
  S.db.settings.createTeam = 'members';     // adm-share E
  apAs('u_nan');
  var t = S.createTeam({ name: 'ทีม' });
  eq(S.shareProjectWithTeam('p_ops', t.id, 'admin'), false, 'ผู้ดูแลโปรเจกต์ให้ admin ผ่านทีมไม่ได้');
  eq(S.shareProjectWithTeam('p_ops', t.id, 'edit'), true);
  apPm('p_ops', 'u_nan', 'edit');
  eq(S.shareProjectWithTeam('p_ops', t.id, 'comment'), false, 'สิทธิ์แค่แก้ไข เพิ่มคนผ่านทีมไม่ได้');
  apAs('u_me');
  eq(S.shareProjectWithTeam('p_ops', t.id, 'admin'), true, 'ผู้ดูแลระบบให้ได้');
});

test('H1: ผู้ดูแลทีมเพิ่มคนเข้าทีมที่ถือโปรเจกต์ปิด/ล็อกไม่ได้ ถ้าเพิ่มสมาชิกโปรเจกต์นั้นเองไม่ได้', function () {
  var p = S.project('p_ops');
  p.visibility = 'private'; p.locked = true;
  var t = S.createTeam({ name: 'ทีม' });           // u_me (ผู้ดูแลระบบ) สร้าง
  S.addTeamMember(t.id, 'u_nan', 'admin');
  eq(S.shareProjectWithTeam('p_ops', t.id, 'edit'), true);
  apAs('u_nan');
  eq(S.canManageTeam(t.id), true);
  eq(S.addTeamMember(t.id, 'u_tor', 'member'), false, 'ทีมถือโปรเจกต์ล็อก');
  eq(S.isTeamMember(t.id, 'u_tor'), false);
  apAs('u_me');
  eq(S.addTeamMember(t.id, 'u_tor', 'member'), true, 'ผู้ดูแลระบบเพิ่มได้');
});

/* ---------- H2 ---------- */
test('H2: เปลี่ยนเจ้าของผ่านแถบทำพร้อมกันของพอร์ตโฟลิโอต้องแก้โครงสร้างโปรเจกต์ได้ และลงบันทึก', function () {
  var f = S.createPortfolio({ name: 'พอร์ต' });
  f.projectIds = ['p_launch'];
  S.project('p_launch').owner = 'u_ploy';
  apPm('p_launch', 'u_nan', 'edit');
  apAs('u_nan');
  eq(S.pfBulk(f.id, ['p_launch'], 'owner', 'u_nan'), 0);
  eq(S.project('p_launch').owner, 'u_ploy');
  apAs('u_me');
  eq(S.pfBulk(f.id, ['p_launch'], 'owner', 'u_tor'), 1);
  eq(S.project('p_launch').owner, 'u_tor');
  ok(apAudit('project.owner').length >= 1);
});

test('H2: canAnswerAccess เคารพการล็อกและบัญชีที่ปิด', function () {
  var p = S.project('p_ops');
  p.visibility = 'private'; p.owner = 'u_nan'; p.locked = true;
  apAs('u_nan');
  eq(S.canAnswerAccess('p_ops'), false, 'โปรเจกต์ล็อก เจ้าของที่ไม่ใช่ผู้ดูแลระบบตอบไม่ได้');
  p.locked = false;
  eq(S.canAnswerAccess('p_ops'), true);
  apUser('u_nan').active = false;
  S.reindex();
  eq(S.canAnswerAccess('p_ops'), false, 'บัญชีที่ปิดตอบไม่ได้');
});

test('H2: เจ้าของที่ไม่ใช่ผู้ดูแลโปรเจกต์ให้สิทธิ์เกินระดับตัวเองไม่ได้', function () {
  var p = S.project('p_ops');
  p.visibility = 'private'; p.owner = 'u_nan'; p.locked = false;
  apPm('p_ops', 'u_nan', 'edit');
  apAs('u_tor');
  ok(S.requestAccess('p_ops', 'ขอเข้า').ok);
  apAs('u_nan');
  eq(S.answerAccess('p_ops', 'u_tor', true, 'admin'), false);
  eq(apAccessOf('p_ops', 'u_tor'), null);
  eq(S.answerAccess('p_ops', 'u_tor', true, 'edit'), true);
  eq(apAccessOf('p_ops', 'u_tor'), 'edit');
});

/* ---------- L5 ---------- */
test('L5: เปลี่ยนบทบาทในทีม/ตอบคำขอเข้าทีม ลงบันทึกผู้ดูแล', function () {
  var t = S.createTeam({ name: 'ทีม', privacy: 'request' });
  S.addTeamMember(t.id, 'u_nan', 'member');
  eq(S.setTeamRole(t.id, 'u_nan', 'admin'), true);
  ok(apAudit('team.role').length >= 1, 'team.role');
  apAs('u_tor');
  eq(S.joinTeam(t.id), 'requested');
  apAs('u_me');
  eq(S.answerTeamRequest(t.id, 'u_tor', true), true);
  ok(apAudit('team.request').length >= 1, 'team.request');
});

/* ---------- QA-1 ---------- */
test('QA-1: กู้คืนข้อมูลว่าง (ไม่มีผู้ใช้) ไม่ได้ ข้อมูลเดิมไม่เปลี่ยน ผู้ดูแลไม่ถูกล็อกออก', function () {
  var n0 = S.db.users.length, t0 = S.db.tasks.length;
  var bad = '{"users":[],"projects":[],"tasks":[]}';
  var chk = S.previewImport(bad);
  eq(chk.ok, false);
  ok(chk.errors.length >= 1);
  throws(function () { S.importJSON(bad); }, 'importJSON ต้องปฏิเสธ');
  eq([S.db.users.length, S.db.tasks.length, S.db.currentUserId], [n0, t0, 'u_me']);
  eq(S.isAdmin(), true);
});

test('QA-1: ไฟล์ที่ทำให้คนกดหมดสิทธิ์ผู้ดูแล หรือไม่มีชุดข้อมูลหลัก กู้คืนไม่ได้', function () {
  var d = JSON.parse(S.exportJSON());
  d.users.forEach(function (u) { if (u.id === 'u_me') u.role = 'member'; if (u.id === 'u_nan') u.role = 'admin'; });
  eq(S.previewImport(JSON.stringify(d)).ok, false, 'คนกดไม่ใช่ผู้ดูแลแล้ว');
  var d2 = JSON.parse(S.exportJSON());
  d2.users = d2.users.filter(function (u) { return u.id !== 'u_me'; });
  eq(S.previewImport(JSON.stringify(d2)).ok, false, 'ไม่มีบัญชีของคนกด');
  eq(S.previewImport('{"projects":[],"tasks":[]}').ok, false, 'ไม่มี users');
  eq(S.previewImport('ไม่ใช่ json').ok, false);
});

test('QA-1: ไฟล์สำรองปกติ — สรุปจำนวนก่อนยืนยัน กู้แล้วลงบันทึก system.import', function () {
  var text = S.exportJSON();
  var chk = S.previewImport(text);
  eq(chk.ok, true, JSON.stringify(chk.errors));
  eq([chk.summary.users, chk.summary.projects, chk.summary.tasks], [S.db.users.length, S.db.projects.length, S.db.tasks.length]);
  S.importJSON(text);
  ok(apAudit('system.import').length === 1);
  eq(S.isAdmin(), true);
});

test('QA-1: สมาชิกตรวจ/กู้คืนข้อมูลไม่ได้', function () {
  var text = S.exportJSON();
  apAs('u_nan');
  eq(S.previewImport(text).ok, false);
  throws(function () { S.importJSON(text); });
});

test('QA-1: สรุปก่อนกู้คืนนับหลังทำความสะอาด (แถวว่าง/เสียไม่นับ และบอกจำนวนที่ข้าม)', function () {
  var d = JSON.parse(S.exportJSON ? S.exportJSON() : S.snapshotJSON());
  var n0 = d.tasks.length;
  d.tasks.push(null, 'x');
  var chk = S.previewImport(JSON.stringify(d));
  ok(chk.ok, chk.errors.join(','));
  eq(chk.summary.tasks, n0);
  eq(chk.summary.dropped, 2);
  S.importJSON(JSON.stringify(d));
  eq(S.db.tasks.length, chk.summary.tasks, 'ตัวเลขในหน้ายืนยันตรงกับที่กู้จริง');
});
