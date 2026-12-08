/* H3 — การเปลี่ยนสิทธิ์ที่มากับไฟล์กลาง: จับได้ บันทึกผู้ดูแลรวมแบบเพิ่มอย่างเดียว ผู้ดูแลย้อนกลับได้ (+ L4)
 * base = รุ่นที่ซิงก์ล่าสุด remote = ไฟล์กลางที่เพิ่งรับ (มีคนแก้ตรง ๆ ไม่ผ่านแอป) */

function psBase() { return S.normalizeDoc(S.db); }
function psClone(d) { return JSON.parse(JSON.stringify(d)); }
function psU(d, id) { return d.users.filter(function (u) { return u.id === id; })[0]; }
function psKinds(list) { return list.map(function (a) { return a.kind; }).sort(); }
function psAudit(d, row) {
  d.audit = d.audit || [];
  d.audit.push(Object.assign({ id: 'a_t' + d.audit.length + '_' + Math.random().toString(36).slice(2, 7), at: new Date().toISOString() }, row));
}

test('H3: เปลี่ยนบทบาทในไฟล์กลางโดยไม่มีบันทึกผู้ดูแล = แจ้งเตือน', function () {
  var base = psBase(), remote = psClone(base);
  psU(remote, 'u_nan').role = 'admin';
  var al = S.detectPermChanges(base, remote);
  eq(psKinds(al), ['user.role']);
  eq([al[0].ref, al[0].from, al[0].to], ['u_nan', 'member', 'admin']);
});

test('H3: มีบันทึกใหม่จากผู้ดูแลที่ใช้งานอยู่ในรุ่นตั้งต้น = ไม่แจ้ง · บันทึกจากสมาชิก/บันทึกเก่า = ยังแจ้ง', function () {
  var base = psBase();
  var r1 = psClone(base);
  psU(r1, 'u_nan').role = 'admin';
  /* H2 รอบสอง — บันทึก user.role ต้องบอกบทบาทใหม่ (detailParams.v) ตรงกับที่เปลี่ยนจริง เหมือนบันทึกที่ setRole เขียน */
  psAudit(r1, { actorId: 'u_me', action: 'user.role', target: 'x', ref: 'u_nan', detailParams: { v: 'admin' } });
  eq(S.detectPermChanges(base, r1).length, 0, 'ผู้ดูแลเปลี่ยนเอง');
  var r2 = psClone(base);
  psU(r2, 'u_nan').role = 'admin';
  psAudit(r2, { actorId: 'u_tor', action: 'user.role', target: 'x', ref: 'u_nan' });
  eq(psKinds(S.detectPermChanges(base, r2)), ['user.role'], 'สมาชิกปลอมบันทึก');
  /* บันทึกที่มีอยู่แล้วในรุ่นตั้งต้นใช้ซ้ำไม่ได้ */
  psAudit(base, { actorId: 'u_me', action: 'user.role', target: 'x', ref: 'u_nan' });
  var r3 = psClone(base);
  psU(r3, 'u_nan').role = 'admin';
  eq(psKinds(S.detectPermChanges(base, r3)), ['user.role'], 'บันทึกเก่า');
});

test('H3: คนที่ถูกลบกลับมาเอง / สมาชิกโปรเจกต์ / เจ้าของ ล็อก ความเป็นส่วนตัว ทีม = แจ้งเตือน', function () {
  var base = psBase();
  base.removedUsers = [{ id: 'u_gone', kind: 'removed', name: 'คนเก่า', email: 'old@x.test', at: '2026-01-01T00:00:00Z', by: 'u_me' }];
  base.teams = [{ id: 'tm_a', name: 'ทีม A', privacy: 'public', members: [{ u: 'u_me', role: 'admin' }, { u: 'u_nan', role: 'member' }], requests: [] }];
  var r = psClone(base);
  r.users.push({ id: 'u_gone', name: 'คนเก่า', email: 'old@x.test', role: 'admin' });
  r.projectMembers.push({ projectId: 'p_ops', userId: 'u_tor', access: 'admin' });
  var p = r.projects.filter(function (x) { return x.id === 'p_ops'; })[0];
  p.owner = 'u_nan'; p.locked = true; p.visibility = 'private';
  p.teams = [{ id: 'tm_a', access: 'admin' }];
  r.teams[0].members[1].role = 'admin';
  eq(psKinds(S.detectPermChanges(base, r)),
    ['pm.add', 'project.locked', 'project.owner', 'project.teams', 'project.visibility', 'team.role', 'user.readd']);
});

test('H3: ลบบันทึกผู้ดูแลในไฟล์กลาง = แจ้งเตือน และการรวมไม่ลบบันทึก (เพิ่มอย่างเดียว)', function () {
  S.setOrgLang('en');                        // มีบันทึกผู้ดูแลอย่างน้อยหนึ่งรายการ
  S.setOrgLang('th');
  var base = psBase();
  ok(base.audit.length >= 2);
  var theirs = psClone(base);
  theirs.audit = [];
  eq(psKinds(S.detectPermChanges(base, theirs)), ['audit.delete']);
  var mine = psClone(base);
  var m = S.merge3(base, mine, theirs).doc;
  eq(m.audit.length, base.audit.length, 'merge3 ต้องไม่ลบบันทึก');
  /* อีกฝั่งเพิ่มบันทึกใหม่ เราเพิ่มอีกอัน — ได้ทั้งคู่ */
  var t2 = psClone(base), m2 = psClone(base);
  psAudit(t2, { actorId: 'u_me', action: 'x.theirs' });
  psAudit(m2, { actorId: 'u_me', action: 'x.mine' });
  var acts = S.merge3(base, m2, t2).doc.audit.map(function (a) { return a.action; });
  ok(acts.indexOf('x.theirs') >= 0 && acts.indexOf('x.mine') >= 0);
});

test('H3: guardRemote คืนบันทึกที่ถูกลบ จดการแจ้งเตือน ไม่ซ้ำ — ผู้ดูแลเห็นและย้อนกลับได้ สมาชิกทำไม่ได้', function () {
  S.setOrgLang('en');
  var base = psBase(), remote = psClone(base);
  psU(remote, 'u_nan').role = 'admin';
  remote.audit = [];
  var g = S.guardRemote(base, remote, { by: 'สมชาย' });
  eq(g.changed, true);
  eq(psKinds(g.alerts), ['audit.delete', 'user.role']);
  ok(g.doc.audit.length >= 1, 'บันทึกในเครื่องถูกคืนเข้าเอกสาร');
  S.replaceDb(g.doc);
  eq(S.db.currentUserId, 'u_me');
  eq(S.role('u_nan'), 'admin');
  var list = S.permAlerts({ open: true });
  eq(list.length, 2);
  eq(list.filter(function (a) { return a.kind === 'user.role'; })[0].by, 'สมชาย');
  /* รับไฟล์เดิมซ้ำ ไม่จดซ้ำ */
  var g2 = S.guardRemote(base, psClone(remote));
  eq(g2.alerts.length, 0);
  /* สมาชิก (ที่เพิ่งยกตัวเองเป็นผู้ดูแล — ลดกลับก่อน) เห็น/ย้อนไม่ได้ */
  var roleAlert = list.filter(function (a) { return a.kind === 'user.role'; })[0];
  S.db.users.filter(function (u) { return u.id === 'u_tor'; })[0].role = 'member';
  S.db.currentUserId = 'u_tor'; S.reindex();
  eq(S.permAlerts().length, 0);
  eq(S.revertPermAlert(roleAlert.id), false);
  S.db.currentUserId = 'u_me'; S.reindex();
  eq(S.revertPermAlert(roleAlert.id), true);
  eq(S.role('u_nan'), 'member');
  eq(S.permAlerts({ open: true }).length, 1);
  ok(S.db.audit.some(function (a) { return a.action === 'perm.revert' && a.ref === 'u_nan'; }));
  var del = S.permAlerts({ open: true })[0];
  eq(S.revertPermAlert(del.id), false, 'บันทึกที่ถูกลบคืนเองแล้ว ไม่มีอะไรให้ย้อน');
  eq(S.dismissPermAlert(del.id), true);
  eq(S.permAlerts({ open: true }).length, 0);
});

test('H3: ย้อนสมาชิกโปรเจกต์/ล็อก/ทีมที่ถูกเพิ่มจากไฟล์กลาง', function () {
  var base = psBase(), r = psClone(base);
  r.projectMembers.push({ projectId: 'p_ops', userId: 'u_tor', access: 'admin' });
  r.projects.filter(function (x) { return x.id === 'p_ops'; })[0].locked = true;
  var g = S.guardRemote(base, r), before = psClone(g.doc);
  S.replaceDb(g.doc);
  S.permAlerts({ open: true }).forEach(function (a) { ok(S.revertPermAlert(a.id), a.kind); });
  eq(S.projectMembers('p_ops').some(function (m) { return m.userId === 'u_tor'; }), false);
  eq(S.project('p_ops').locked, false);
  /* การย้อนมีบันทึก perm.revert จากผู้ดูแล — เครื่องอื่นที่รับไฟล์นี้จะไม่แจ้งซ้ำ */
  var after = S.normalizeDoc(S.db);
  eq(JSON.stringify(S.detectPermChanges(S.normalizeDoc(before), after)), '[]');
});

test('H3: คนที่ถูกลบแล้วโผล่ในรายชื่อ นับว่าเพิ่มกลับเฉพาะเมื่อมีบันทึก user.add จากผู้ดูแลหลังเวลาที่ถูกลบ', function () {
  S.db.removedUsers = [{ id: 'u_nan', kind: 'removed', name: 'สมชาย', email: 'somchai@example.com', at: '2026-01-01T00:00:00Z', by: 'u_me' }];
  S.reindex();
  eq(S.isRemovedUser('u_nan'), true, 'ไม่มีบันทึก = ยังถือว่าถูกลบ');
  S.db.audit.push({ id: 'a_old', at: '2025-12-01T00:00:00Z', actorId: 'u_me', action: 'user.add', target: 'สมชาย', ref: 'u_nan' });
  eq(S.isRemovedUser('u_nan'), true, 'บันทึกก่อนเวลาที่ถูกลบไม่นับ');
  S.db.audit.push({ id: 'a_mem', at: '2026-02-01T00:00:00Z', actorId: 'u_tor', action: 'user.add', target: 'สมชาย', ref: 'u_nan' });
  eq(S.isRemovedUser('u_nan'), true, 'สมาชิกเพิ่มไม่นับ');
  S.db.audit.push({ id: 'a_new', at: '2026-02-01T00:00:00Z', actorId: 'u_me', action: 'user.add', target: 'สมชาย', ref: 'u_nan' });
  eq(S.isRemovedUser('u_nan'), false);
});

test('H3: ไฟล์ที่มี permAlerts เสีย/ซ้ำ ซ่อมตอนโหลด และ validateUpload จับชนิดผิด', function () {
  var d = psBase();
  d.permAlerts = [{ id: 'pa_1', kind: 'user.role', status: 'open' }, { id: 'pa_1', kind: 'user.role', status: 'open' }, null, { nokind: 1 }];
  var n = S.normalizeDoc(d);
  eq(n.permAlerts.length, 1);
  var bad = psBase();
  bad.permAlerts = 'x';
  ok(S.validateUpload(JSON.stringify(bad), JSON.stringify(psBase())).errors.indexOf('bad:permAlerts') >= 0);
});

/* ---------- L4 ---------- */
test('L4: โหมดทีมไม่ยกใครเป็นผู้ดูแลเงียบ ๆ ตอนโหลดไฟล์ที่ไม่มีผู้ดูแล — ยกคนที่ล็อกอินพร้อมบันทึกและการแจ้งเตือน', function () {
  var d = psBase();
  d.users.forEach(function (u) { u.role = 'member'; u.lastSeenAt = '2026-11-01T00:00:00Z'; });
  S.setIdentity('u_nan');
  var n = S.normalizeDoc(d);
  eq(n.users.filter(function (u) { return u.role === 'admin'; }).length, 0, 'migrate ไม่ยกเองในโหมดทีม');
  S.replaceDb(n);
  S.adoptIdentity({ id: 'u_nan', name: 'สมชาย', email: 'somchai@example.com' });
  eq(S.role('u_nan'), 'admin');
  ok(S.db.audit.some(function (a) { return a.action === 'user.admin-recover' && a.ref === 'u_nan'; }), 'ลงบันทึก');
  ok((S.db.permAlerts || []).some(function (a) { return a.kind === 'admin.recover' && a.ref === 'u_nan'; }), 'มีการแจ้งเตือน');
});

test('L4: โหมดเครื่องเดียว ไฟล์ที่มีผู้ใช้จริงแต่ไม่มีผู้ดูแล — ยกคนในเครื่องและลงบันทึกไว้', function () {
  var d = psBase();
  d.users.forEach(function (u) { u.role = 'member'; u.lastSeenAt = '2026-11-01T00:00:00Z'; });
  d.currentUserId = 'u_me';
  var n = S.normalizeDoc(d);
  eq(psU(n, n.users[0].id).role, 'admin');
  ok(n.audit.some(function (a) { return a.action === 'user.admin-recover'; }));
});

test('H3: ย้อนกลับ (undo) การเปลี่ยนบทบาท ไม่ลบบันทึก และลงบันทึก perm.revert — เครื่องอื่นไม่แจ้งผิด', function () {
  eq(S.setRole('u_nan', 'admin'), true);
  var pushed = S.normalizeDoc(S.db);
  var n0 = S.db.audit.length;
  S.undo();
  eq(S.role('u_nan'), 'member');
  ok(S.db.audit.length > n0, 'บันทึกไม่หาย และมีบันทึกการย้อน');
  ok(S.db.audit.some(function (a) { return a.action === 'perm.revert' && a.ref === 'u_nan'; }));
  eq(JSON.stringify(S.detectPermChanges(pushed, S.normalizeDoc(S.db))), '[]');
});

test('H3: คนที่เพิ่มไว้ล่วงหน้าล็อกอินครั้งแรก (รหัสเปลี่ยน) สิทธิ์โปรเจกต์ย้ายตามรหัส ไม่แจ้งเตือน', function () {
  var pre = { id: 'u_mx0000aa_pre123', name: 'น้องใหม่', email: 'new.hire@corp.test', color: '#4573d2', role: 'member', lastSeenAt: null };
  S.db.users.push(pre);
  S.db.projectMembers.push({ projectId: 'p_ops', userId: pre.id, access: 'edit' });
  S.reindex();
  var base = S.normalizeDoc(S.db);
  S.setIdentity('u_entra-oid-9');          // ตัวซิงก์ตั้งตัวตนก่อนรับไฟล์กลาง (sync.start)
  S.adoptIdentity({ id: 'u_entra-oid-9', name: 'New Hire', email: 'new.hire@corp.test' });
  var al = S.detectPermChanges(base, S.normalizeDoc(S.db));
  eq(JSON.stringify(al), '[]');
});

test('H3: ซิงก์ครั้งแรกจากข้อมูลตัวอย่าง — บันทึก/การแจ้งเตือนในเครื่องไม่ขึ้นไฟล์กลาง · สำเนาองค์กรเดิมยังรวมแบบเพิ่มอย่างเดียว', function () {
  S.db.audit.push({ id: 'a_demo_local', at: new Date().toISOString(), actorId: 'u_me', action: 'user.role', target: 'demo', ref: 'u_nan' });
  S.db.permAlerts = [{ id: 'pa_demo_local', at: new Date().toISOString(), kind: 'user.role', ref: 'u_nan', name: 'demo', from: 'member', to: 'admin', status: 'open' }];
  var remote = psBase();
  remote.audit = [{ id: 'a_org_only', at: new Date().toISOString(), actorId: 'u_me', action: 'org.lang', target: 'th' }];
  remote.permAlerts = [];
  var ids = function (d) { return (d.audit || []).map(function (a) { return a.id; }); };
  /* ไม่มีรุ่นตั้งต้น ไม่บอกว่าเป็นสำเนาองค์กร = รับของไฟล์กลางตามนั้น */
  var g = S.guardRemote(null, psClone(remote));
  eq(ids(g.doc), ['a_org_only']);
  eq((g.doc.permAlerts || []).length, 0);
  eq(g.changed, false);
  var g1 = S.guardRemote(null, psClone(remote), { localIsOrg: false });
  eq(ids(g1.doc), ['a_org_only']);
  eq(g1.changed, false);
  /* ตัวซิงก์บอกว่าเป็นสำเนาองค์กรนี้ (มีงานค้างส่ง/แคชเป็นของคนที่ล็อกอิน) = รวมเหมือนเดิม */
  var g2 = S.guardRemote(null, psClone(remote), { localIsOrg: true });
  ok(ids(g2.doc).indexOf('a_demo_local') >= 0);
  ok(g2.doc.permAlerts.some(function (a) { return a.id === 'pa_demo_local'; }));
  eq(g2.changed, true);
  /* มีรุ่นตั้งต้น (ซิงก์รอบถัดไป) และ opts.localIsOrg บังคับไม่รวม */
  var g3 = S.guardRemote(psBase(), psClone(remote));
  ok(ids(g3.doc).indexOf('a_demo_local') >= 0, 'รอบสอง: บันทึกที่ถูกลบจากไฟล์กลางถูกคืน');
  var g4 = S.guardRemote(psBase(), psClone(remote), { localIsOrg: false });
  ok(ids(g4.doc).indexOf('a_demo_local') < 0);
});

test('H3: ผู้ดูแลโปรเจกต์ผ่านทีม (ทีมได้แชร์ระดับผู้ดูแล) เชิญคน เปลี่ยนเป็นส่วนตัว เปลี่ยนเจ้าของ แชร์ทีม — ไม่ขึ้นการแจ้งเตือนสิทธิ์', function () {
  var t = S.createTeam({ name: 'BD' });
  ok(t && S.addTeamMember(t.id, 'u_nan', 'member'));
  var t2 = S.createTeam({ name: 'Ops' });
  ok(S.shareProjectWithTeam('p_launch', t.id, 'admin'));
  var base = S.normalizeDoc(S.db);
  S.db.currentUserId = 'u_nan'; S.reindex();
  eq(S.projectAccess('p_launch'), 'admin');
  ok(S.inviteToProject('p_launch', ['u_ploy'], 'edit'), 'เชิญได้');
  ok(S.setProjectVisibility('p_launch', 'private'), 'เปลี่ยนเป็นส่วนตัวได้');
  ok(S.setProjectOwner('p_launch', 'u_nan'), 'เปลี่ยนเจ้าของได้');
  ok(S.shareProjectWithTeam('p_launch', t2.id, 'edit'), 'แชร์ทีมได้');
  var al = S.detectPermChanges(base, S.normalizeDoc(S.db)).map(function (a) { return a.kind + ' ' + a.ref; });
  eq(al, []);
  /* ผู้ชมในทีมเดียวกันไม่นับเป็นผู้ดูแลโปรเจกต์ (เหมือน computeAccess) */
  var base2 = S.normalizeDoc(S.db);
  base2.users.filter(function (u) { return u.id === 'u_tor'; })[0].role = 'viewer';
  base2.teams.filter(function (x) { return x.id === t.id; })[0].members.push({ u: 'u_tor', role: 'member' });
  var r2 = JSON.parse(JSON.stringify(base2));
  r2.users.filter(function (u) { return u.id === 'u_tor'; })[0].role = 'viewer';
  r2.projectMembers = r2.projectMembers.filter(function (m) { return !(m.projectId === 'p_launch' && m.userId === 'u_tor'); });
  r2.projectMembers.push({ projectId: 'p_launch', userId: 'u_tor', access: 'admin' });
  r2.audit.push({ id: 'a_fake_v', at: new Date().toISOString(), actorId: 'u_tor', action: 'project.member', target: 'x', ref: 'pm:p_launch|u_tor' });
  var k2 = S.detectPermChanges(base2, r2).map(function (a) { return a.kind; });
  eq(k2.length, 1);
  ok(/^pm./.test(k2[0]), k2[0]);
});

/* ---------- H2 รอบสอง — ฉากของผู้ตรวจความปลอดภัย ----------
 * ไม่มีทางแก้ให้หายขาดฝั่งเครื่อง (actorId เขียนเองได้) แต่ต้องไม่ยอมของปลอมแบบง่าย ๆ */
test('H2: system.import ปลอม (แถวเดียว actorId = ผู้ดูแล) ไม่ทำให้การยกสิทธิ์ผ่านเงียบ ๆ', function () {
  var base = psBase(), r = psClone(base);
  psU(r, 'u_nan').role = 'admin';
  r.projectMembers.push({ projectId: 'p_ops', userId: 'u_nan', access: 'admin' });
  psAudit(r, { actorId: 'u_me', action: 'system.import', target: null, detail: 'กู้คืนข้อมูลจากสำรอง' });
  eq(psKinds(S.detectPermChanges(base, r)), ['pm.add', 'user.role']);
});

test('H2: system.import จริง (เนื้อหาส่วนใหญ่เปลี่ยน) ยังยอมทั้งก้อน · import ที่เปลี่ยนน้อยยอมเฉพาะการลดสิทธิ์', function () {
  var base = psBase();
  /* กู้คืนจากสำรองเก่า: งานเกือบทั้งหมดต่างจากรุ่นตั้งต้น */
  var r = psClone(base);
  r.tasks.forEach(function (t) { t.name = t.name + ' (สำรอง)'; });
  r.users.forEach(function (u) { u.title = 'เดิม'; });
  r.projects.forEach(function (p) { p.description = 'เดิม'; });
  psU(r, 'u_nan').role = 'admin';
  psAudit(r, { actorId: 'u_me', action: 'system.import' });
  eq(S.detectPermChanges(base, r).length, 0, 'กู้คืนทั้งก้อน');
  /* ปั๊ม _m ทุกรายการไม่นับว่าเปลี่ยน */
  var r2 = psClone(base);
  r2.tasks.forEach(function (t) { t._m = Date.now() + 1; });
  psU(r2, 'u_nan').role = 'admin';
  psU(r2, 'u_tor').role = 'viewer';
  psAudit(r2, { actorId: 'u_me', action: 'system.import' });
  eq(psKinds(S.detectPermChanges(base, r2)), ['user.role'], 'ลดสิทธิ์ (u_tor) ผ่านด้วยบันทึกกู้คืน การยก (u_nan) ไม่ผ่าน');
});

test('H2: บันทึก user.role ปลอมด้วยรหัสผู้ดูแล — บทบาทในบันทึกไม่ตรง / คนบันทึกไฟล์คือคนที่ได้สิทธิ์เอง = แจ้งเตือน', function () {
  var base = psBase();
  var r = psClone(base);
  psU(r, 'u_nan').role = 'admin';
  psAudit(r, { actorId: 'u_me', action: 'user.role', target: 'สมชาย', ref: 'u_nan', detailParams: { v: 'viewer' } });
  eq(psKinds(S.detectPermChanges(base, r)), ['user.role'], 'บันทึกบอกคนละบทบาท');
  var r2 = psClone(base);
  psU(r2, 'u_nan').role = 'admin';
  psAudit(r2, { actorId: 'u_me', action: 'user.role', target: 'สมชาย', ref: 'u_nan', detailParams: { v: 'admin' } });
  var nan = psU(base, 'u_nan');
  eq(psKinds(S.detectPermChanges(base, r2, { by: nan.email || nan.name })), ['user.role'], 'SharePoint บอกว่าสมชายบันทึกไฟล์เอง');
  eq(S.detectPermChanges(base, r2, { by: psU(base, 'u_me').email || psU(base, 'u_me').name }).length, 0, 'ผู้ดูแลบันทึกเอง = ผ่าน');
  /* ผู้ดูแลที่ถูกปิดบัญชีในรุ่นตั้งต้นรองรับไม่ได้ */
  var b3 = psClone(base); psU(b3, 'u_tor').role = 'admin'; psU(b3, 'u_tor').active = false;
  var r3 = psClone(b3); psU(r3, 'u_nan').role = 'admin';
  psAudit(r3, { actorId: 'u_tor', action: 'user.role', ref: 'u_nan', detailParams: { v: 'admin' } });
  eq(psKinds(S.detectPermChanges(b3, r3)), ['user.role'], 'ผู้ดูแลที่ปิดบัญชี');
});

test('H2: ล็อก/เปิดเผยโปรเจกต์ และสมาชิกโปรเจกต์ — บันทึกต้องเป็นทิศ/ระดับเดียวกับที่เปลี่ยน', function () {
  var base = psBase(), r = psClone(base);
  var p = r.projects.filter(function (x) { return x.id === 'p_ops'; })[0];
  p.locked = false;                                                                // รุ่นตั้งต้นล็อก ไฟล์ที่รับมาปลดล็อก
  base.projects.filter(function (x) { return x.id === 'p_ops'; })[0].locked = true;
  psAudit(r, { actorId: 'u_me', action: 'project.lock', ref: 'p_ops' });            // บันทึก "ล็อก" แต่จริง ๆ ปลดล็อก
  r.projectMembers.push({ projectId: 'p_ops', userId: 'u_nan', access: 'admin' });
  psAudit(r, { actorId: 'u_me', action: 'project.member', ref: 'pm:p_ops|u_nan', detail: 'สมชาย → view' });
  eq(psKinds(S.detectPermChanges(base, r)), ['pm.add', 'project.locked']);
});
