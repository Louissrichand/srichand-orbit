/* ตรวจรอบ 2 — ความครบถ้วนของข้อมูล (D10 ลบสมาชิก) */

function uRefs(db, id) {
  var hits = [];
  db.tasks.forEach(function (t) {
    if (t.assigneeId === id) hits.push('assignee:' + t.id);
    if ((t.followers || []).indexOf(id) >= 0) hits.push('follower:' + t.id);
    if ((t.approvers || []).indexOf(id) >= 0) hits.push('approver:' + t.id);
  });
  (db.projectMembers || []).forEach(function (m) { if (m.userId === id) hits.push('pm:' + m.projectId); });
  (db.teams || []).forEach(function (tm) { (tm.members || []).forEach(function (m) { if (m.u === id) hits.push('team:' + tm.id); }); });
  db.projects.forEach(function (p) { if (p.owner === id) hits.push('owner:' + p.id); if (p.roles && p.roles[id]) hits.push('role:' + p.id); });
  db.users.forEach(function (u) { if (u.managerId === id) hits.push('manager:' + u.id); });
  (db.fieldValues || []).forEach(function (v) { if (v.value === id) hits.push('field:' + v.taskId); });
  return hits;
}

test('D10: ลบสมาชิกล้างการอ้างอิงทุกที่ และจดลง removedUsers', function () {
  var d = S.db, t0 = d.tasks[0], t1 = d.tasks[1];
  d.projectMembers.push({ projectId: 'p_launch', userId: 'u_nan', access: 'edit' });
  d.teams = d.teams || [];
  d.teams.push({ id: 'tm_x', name: 'ทีม', members: [{ u: 'u_nan', role: 'member' }, { u: 'u_me', role: 'admin' }] });
  d.projects[0].owner = 'u_nan';
  d.projects[0].roles = { u_nan: 'ดีไซน์' };
  d.users.filter(function (u) { return u.id === 'u_ploy'; })[0].managerId = 'u_nan';
  t0.approvers = ['u_nan', 'u_ploy', 'u_tor'];
  t1.followers = ['u_nan', 'u_me'];
  d.projects[0].fields.push({ id: 'f_who', name: 'คนตรวจ', type: 'person', options: [] });
  d.fieldValues.push({ taskId: t0.id, fieldId: 'f_who', value: 'u_nan' });
  ok(uRefs(d, 'u_nan').length > 5, 'ตั้งข้อมูลทดสอบ');
  ok(S.removeUser('u_nan'), 'ผู้ดูแลลบได้');
  eq(uRefs(S.db, 'u_nan'), [], 'ไม่เหลือการอ้างอิง');
  eq(S.db.projects[0].owner, 'u_me', 'เจ้าของโปรเจกต์โอนให้คนลบ');
  var rec = S.db.removedUsers.filter(function (r) { return r.id === 'u_nan'; })[0];
  ok(rec && rec.kind === 'removed' && rec.email === 'somchai@example.com', 'จดลง removedUsers');
  ok(S.isRemovedUser('u_nan'), 'ห้ามเข้าอีก');
  ok(/\(ลบแล้ว\)/.test(S.user('u_nan').name), 'ประวัติยังอ่านออกว่าใคร: ' + S.user('u_nan').name);
});

test('D10: ผู้ดูแลเพิ่มกลับด้วยอีเมลเดิม = ยกเลิกการห้ามเข้า / ล้างข้อมูลตัวอย่างไม่นับเป็นการห้าม', function () {
  S.removeUser('u_nan');
  ok(S.isRemovedUser('u_nan'));
  var u = S.addUser({ id: 'u_nan', name: 'สมชาย', email: 'somchai@example.com' });
  ok(u && !u.removed && S.db.users.some(function (x) { return x.id === 'u_nan'; }), 'เพิ่มกลับได้');
  ok(!S.isRemovedUser('u_nan'), 'ไม่ถูกห้ามแล้ว');
  S.db.removedUsers.push({ id: 'u_sample_x' });
  ok(!S.isRemovedUser('u_sample_x'), 'ผู้ใช้ตัวอย่างที่ล้างออกไม่ใช่การห้ามเข้า');
});

/* ---------- D12 ซ่อมตอนโหลด + วงวน ---------- */
function brokenDoc() {
  var d = JSON.parse(S.snapshotJSON());
  var a = d.tasks[0], b = d.tasks[1], c = d.tasks[2];
  d.tasks.push(Object.assign({}, a, { name: 'สำเนาเก่า', _m: 1 }));                 // รหัสซ้ำ (เก่ากว่า)
  a._m = 5;
  b.parentId = c.id; c.parentId = b.id;                                                // งานย่อยวนกัน
  a.dependsOn = [{ id: a.id, type: 'FS' }, { id: 't_missing', type: 'FS' }, { id: b.id, type: 'FS' }];
  b.dependsOn = [{ id: a.id, type: 'FS' }];                                            // a รอ b รอ a
  d.memberships.push({ id: d.memberships[0].id, taskId: a.id, projectId: 'p_nope', sectionId: null, position: 0 });
  d.memberships.push({ id: 'm_orphan', taskId: 't_gone', projectId: 'p_launch', sectionId: 's_l1', position: 0 });
  d.projects[0].sections.push(Object.assign({}, d.projects[0].sections[0]));          // เซกชันซ้ำ
  d.removedUsers = [{ id: 'u_gone', kind: 'removed', name: 'X' }];
  d.tasks[3].assigneeId = 'u_gone';
  d.tasks[3].followers = ['u_gone', 'u_me'];
  return d;
}

test('D12: migrate ซ่อมรหัสซ้ำ อ้างอิงเสีย และคนที่ถูกลบ', function () {
  var d = brokenDoc(), aId = d.tasks[0].id;
  S.replaceDb(d);
  var db = S.db;
  eq(db.tasks.filter(function (t) { return t.id === aId; }).length, 1, 'งานซ้ำเหลือตัวเดียว');
  eq(db.tasks.filter(function (t) { return t.id === aId; })[0].name !== 'สำเนาเก่า', true, 'เก็บตัวที่แก้ล่าสุด');
  eq(S.integrityIssues(JSON.parse(S.snapshotJSON())), [], 'ไม่เหลือปัญหาที่ตัวตรวจก่อนส่งจับได้');
  ok(!db.memberships.some(function (m) { return m.id === 'm_orphan' || m.projectId === 'p_nope'; }), 'สมาชิกภาพกำพร้าถูกลบ');
  var secIds = db.projects[0].sections.map(function (s) { return s.id; });
  eq(secIds.length, new Set(secIds).size, 'เซกชันไม่ซ้ำ');
  eq(db.tasks[3].assigneeId, null);
  eq(db.tasks[3].followers, ['u_me']);
  ok(S.integrityReport().n > 0, 'มีรายงานการซ่อม');
});

test('D12: ตัดวงวนของงานย่อยและลำดับก่อนหลัง (ผลแน่นอน โหลดซ้ำไม่เปลี่ยน)', function () {
  var d = brokenDoc(), a = d.tasks[0].id, b = d.tasks[1].id, c = d.tasks[2].id;
  S.replaceDb(d);
  var T = function (id) { return S.db.tasks.filter(function (t) { return t.id === id; })[0]; };
  ok(!(T(b).parentId === c && T(c).parentId === b), 'งานย่อยไม่วนกันแล้ว');
  eq(T([b, c].sort()[0]).parentId, null, 'ตัดที่งานรหัสน้อยสุดในวง');
  ok(!T(a).dependsOn.some(function (x) { return x.id === a || x.id === 't_missing'; }), 'ไม่รอตัวเอง/งานที่ไม่มี');
  ok(!(T(a).dependsOn.some(function (x) { return x.id === b; }) && T(b).dependsOn.some(function (x) { return x.id === a; })), 'ไม่รอกันเป็นวง');
  var once = S.snapshotJSON();
  S.replaceDb(JSON.parse(once));
  eq(S.snapshotJSON() === once, true, 'idempotent');
  eq(S.integrityReport().n, 0, 'รอบสองไม่มีอะไรต้องซ่อม');
});

test('D12: ข้อมูลตั้งต้นไม่ถูกแตะ', function () {
  var before = S.snapshotJSON();
  S.replaceDb(JSON.parse(before));
  eq(S.integrityReport().n, 0);
});

/* ---------- D13 การอ้างอิงค้างหลังลบ ---------- */
test('D13: ลบโปรเจกต์ถอดออกจากหมุดทีม เป้าหมาย รายงาน ฟิลด์อ้างอิง — กู้คืนแล้วกลับมาครบ', function () {
  var d = S.db, pid = 'p_content';
  d.teams = d.teams || [];
  d.teams.push({ id: 'tm_d13', name: 'ทีม', members: [{ u: 'u_me', role: 'admin' }], pins: [pid, 'p_ops'] });
  d.goals = d.goals || [];
  d.goals.push({ id: 'g_d13', name: 'เป้า', owner: 'u_me', members: [], rel: [pid], metric: { src: 'projects', projects: [pid] } });
  d.reports = d.reports || [];
  d.reports.push({ id: 'r_d13', name: 'รายงาน', scope: { k: 'projects', ids: [pid], id: null }, share: { org: true, users: [], teams: [] }, widgets: [] });
  d.projects[0].fields.push({ id: 'f_ref', name: 'อ้างอิง', type: 'ref', options: [] });
  var t0 = S.tasksInProject('p_launch')[0].task.id;
  d.fieldValues.push({ taskId: t0, fieldId: 'f_ref', value: [pid] });
  S.deleteProject(pid);
  var tm = S.db.teams.filter(function (x) { return x.id === 'tm_d13'; })[0], g = S.db.goals.filter(function (x) { return x.id === 'g_d13'; })[0];
  var r = S.db.reports.filter(function (x) { return x.id === 'r_d13'; })[0];
  var fv = S.db.fieldValues.filter(function (v) { return v.taskId === t0 && v.fieldId === 'f_ref'; })[0];
  eq(tm.pins, ['p_ops'], 'หมุดทีม');
  eq(g.rel, [], 'goal rel');
  eq(g.metric.projects, [], 'goal metric');
  eq(r.scope.ids, [], 'report scope');
  eq(fv.value, [], 'ref field');
  var it = S.db.trash.filter(function (x) { return x.kind === 'project' && x.data.project.id === pid; })[0];
  ok(S.restoreTrash(it.id).ok, 'กู้คืนได้');
  eq(tm.pins.indexOf(pid) >= 0 && g.rel.indexOf(pid) >= 0 && g.metric.projects.indexOf(pid) >= 0 && r.scope.ids.indexOf(pid) >= 0, true, 'กลับมาครบ');
  eq(S.db.fieldValues.filter(function (v) { return v.taskId === t0 && v.fieldId === 'f_ref'; })[0].value, [pid]);
});

test('D13: ลบงานถอดออกจากฟิลด์อ้างอิงของงานอื่น กู้คืนแล้วกลับมา', function () {
  var d = S.db, ts = S.tasksInProject('p_launch'), a = ts[0].task.id, b = ts[1].task.id;
  d.projects[0].fields.push({ id: 'f_ref2', name: 'อ้างอิง', type: 'ref', options: [] });
  d.fieldValues.push({ taskId: a, fieldId: 'f_ref2', value: [b] });
  S.deleteTask(b);
  eq(S.db.fieldValues.filter(function (v) { return v.taskId === a && v.fieldId === 'f_ref2'; })[0].value, []);
  var it = S.db.trash.filter(function (x) { return x.kind !== 'project' && x.data && x.data.tasks && x.data.tasks.some(function (t) { return t.id === b; }); })[0];
  ok(S.restoreTrash(it.id).ok);
  eq(S.db.fieldValues.filter(function (v) { return v.taskId === a && v.fieldId === 'f_ref2'; })[0].value, [b]);
});

test('D13: ลบเซกชันปิดอัตโนมัติที่ใช้เซกชันนั้นพร้อมบอกเหตุ และไม่พังเมื่อไม่พบโปรเจกต์', function () {
  var p = S.project('p_launch');
  var au = p.automations.filter(function (a) { return a.trigger && a.trigger.sec === 's_l4'; })[0];
  ok(au && au.on, 'มีอัตโนมัติที่ใช้ s_l4');
  ok(S.deleteSection('p_launch', 's_l4'));
  eq(au.on, false);
  ok(/เซกชัน/.test(au.autoOff || ''));
  eq(S.deleteSection('p_nope', 's_x'), false);
  eq(S.deleteSection('p_launch', 's_nope'), false);
});

/* ---------- D14 กู้คืนแล้วไม่ชี้ไปหาสิ่งที่ไม่มี ---------- */
test('D14: กู้งานหลังโปรเจกต์ถูกลบถาวรและผู้รับผิดชอบถูกลบ — ไปลงงานของคนที่กู้ ไม่มีอ้างอิงค้าง', function () {
  var only = S.tasksInProject('p_ops').filter(function (x) {
    return S.db.memberships.filter(function (m) { return m.taskId === x.task.id; }).length === 1 && !x.task.parentId;
  })[0].task;
  var other = S.tasksInProject('p_launch')[0].task.id;
  only.assigneeId = 'u_tor';
  only.followers = ['u_tor', 'u_me'];
  only.dependsOn = [{ id: other, type: 'FS' }];
  S.deleteTask(only.id);
  var tItem = S.db.trash.filter(function (x) { return x.data && x.data.tasks && x.data.tasks.some(function (t) { return t.id === only.id; }); })[0];
  ok(S.removeUser('u_tor'));
  S.deleteProject('p_ops');
  var pItem = S.db.trash.filter(function (x) { return x.kind === 'project' && x.data.project.id === 'p_ops'; })[0];
  S.purgeTrash(pItem.id);
  S.deleteTask(other);
  var oItem = S.db.trash.filter(function (x) { return x.data && x.data.tasks && x.data.tasks.some(function (t) { return t.id === other; }); })[0];
  S.purgeTrash(oItem.id);
  ok(S.restoreTrash(tItem.id).ok, 'กู้ได้');
  var t = S.task(only.id);
  eq(t.assigneeId, 'u_me', 'ไม่มีที่อยู่ = ไปลงงานของคนที่กู้');
  eq(t.followers, ['u_me']);
  eq(t.dependsOn, [], 'งานที่ต้องรอถูกลบถาวรแล้ว');
});
