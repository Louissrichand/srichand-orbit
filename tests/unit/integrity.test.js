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
