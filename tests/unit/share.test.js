/* adm-share — เพดานสิทธิ์ (B) เปลี่ยนเป็นส่วนตัวไม่ทิ้งคนทำงาน (C) โดเมนอีเมล (D) ใครสร้างโปรเจกต์/ทีมได้ (E) รายการโอนงาน (F) */

function shUser(id) { return S.db.users.filter(function (u) { return u.id === id; })[0]; }
function shTasksOf(pid) { return S.tasksInProject(pid).map(function (x) { return x.task; }); }

/* ---- B ---- */
test('B: ผู้ชมที่ได้ "แก้ไขได้" ใช้ได้จริงแค่ดูอย่างเดียว', function () {
  shUser('u_nan').role = 'viewer';
  S.setProjectMember('p_launch', 'u_nan', 'edit');
  var info = S.memberAccessInfo('p_launch', 'u_nan');
  eq([info.granted, info.ceiling, info.effective, info.capped], ['edit', 'view', 'view', true]);
  eq(S.projectAccess('p_launch', 'u_nan'), 'view');
  shUser('u_nan').role = 'member';
  eq(S.memberAccessInfo('p_launch', 'u_nan').capped, false);
});

test('B: บุคคลภายนอกเป็นผู้ดูแลโปรเจกต์ไม่ได้ (เพดาน แก้ไขได้)', function () {
  shUser('u_tor').role = 'guest';
  eq(S.accessCeiling('u_tor'), 'edit');
  eq(S.capAccess('u_tor', 'admin'), 'edit');
  eq(S.capAccess('u_tor', 'comment'), 'comment');
});

test('B: เชิญหลายคนพร้อมกัน แต่ละคนไม่เกินเพดาน ย้อนกลับครั้งเดียว', function () {
  shUser('u_ploy').role = 'viewer';
  var r = S.inviteToProject('p_launch', ['u_nan', 'u_ploy'], 'edit');
  eq(r.added.length, 2);
  eq(r.capped.map(function (x) { return x.user.id + ':' + x.access; }), ['u_ploy:view']);
  eq(S.projectMembers('p_launch').length, 2);
  S.undo();
  eq(S.projectMembers('p_launch').length, 0);
});

test('B: สมาชิกที่ไม่ใช่ผู้ดูแลโปรเจกต์เชิญคนไม่ได้', function () {
  asRole('member');
  eq(S.inviteToProject('p_launch', ['u_nan'], 'edit'), null);
});

/* ---- C ---- */
test('C: ก่อนเปลี่ยนเป็นส่วนตัว — ผู้รับผิดชอบ ผู้ติดตาม คนที่เพิ่งแก้ อยู่ในรายการ', function () {
  var t = shTasksOf('p_launch').filter(function (x) { return !x.completed; })[0];
  t.assigneeId = 'u_nan';
  S.db.stories.push({ id: 'st_x1', taskId: t.id, actorId: 'u_ploy', type: 'comment', text: 'ok', createdAt: new Date().toISOString() });
  var plan = S.privatizePlan('p_launch');
  var ids = plan.map(function (x) { return x.user.id; });
  ok(ids.indexOf('u_nan') >= 0, 'ผู้รับผิดชอบ');
  ok(ids.indexOf('u_ploy') >= 0, 'คนที่เพิ่งคอมเมนต์');
  ok(ids.indexOf('u_me') < 0, 'ผู้ดูแลระบบเห็นอยู่แล้ว ไม่ต้องเพิ่ม');
  eq(plan.filter(function (x) { return x.user.id === 'u_nan'; })[0].access, 'edit');
});

test('C: สมาชิกอยู่แล้ว/บุคคลภายนอก/คนที่ได้สิทธิ์ผ่านทีม ไม่อยู่ในรายการ · ผู้ชมได้แค่ดูอย่างเดียว', function () {
  var open = shTasksOf('p_launch').filter(function (x) { return !x.completed; });
  open[0].assigneeId = 'u_nan';
  open[1].assigneeId = 'u_ploy';
  open[2].assigneeId = 'u_tor';
  S.setProjectMember('p_launch', 'u_nan', 'comment');
  shUser('u_ploy').role = 'guest';
  shUser('u_tor').role = 'viewer';
  var ids = S.privatizePlan('p_launch').map(function (x) { return x.user.id + ':' + x.access; });
  eq(ids.filter(function (x) { return /^u_(nan|ploy)/.test(x); }), []);
  ok(ids.indexOf('u_tor:view') >= 0, 'ผู้ชมถูกเพิ่มที่ระดับดูอย่างเดียว');
  S.db.teams = [{ id: 'tm_x', name: 'X', members: [{ u: 'u_tor', role: 'admin' }], requests: [], pins: [], resources: [] }];
  S.project('p_launch').teams = [{ id: 'tm_x', access: 'edit' }];
  S.setProjectMember('p_launch', 'u_me', 'admin');   // ล้างดัชนี
  ok(S.privatizePlan('p_launch').every(function (x) { return x.user.id !== 'u_tor'; }), 'ได้สิทธิ์ผ่านทีมอยู่แล้ว');
});

test('C: เปลี่ยนเป็นส่วนตัวแล้วคนที่ทำงานอยู่ยังเข้าได้ ย้อนกลับครั้งเดียวคืนทั้งหมด', function () {
  var t = shTasksOf('p_launch').filter(function (x) { return !x.completed; })[0];
  t.assigneeId = 'u_tor';
  S.setProjectMember('p_launch', 'u_me', 'admin');
  ok(S.setProjectVisibility('p_launch', 'private'));
  eq(S.project('p_launch').visibility, 'private');
  eq(S.projectAccess('p_launch', 'u_tor'), 'edit');
  S.undo();
  eq(S.project('p_launch').visibility, 'org');
  eq(S.projectMembers('p_launch').filter(function (m) { return m.userId === 'u_tor'; }).length, 0);
});

/* ---- D ---- */
test('D: ไม่ตั้งโดเมน = ล็อกอินครั้งแรกเป็นสมาชิกเหมือนเดิม', function () {
  shUser('u_me').lastSeenAt = new Date().toISOString();
  var u = S.adoptIdentity({ id: 'u_dom1', name: 'Out', email: 'out@gmail.com' });
  eq(u.role, 'member');
});

test('D: นอกโดเมนของบริษัท = บุคคลภายนอก แจ้งผู้ดูแลระบบ และลงบันทึก auth.first-login', function () {
  eq(S.setOrgDomains('srichand.co.th').ok, true);
  shUser('u_me').lastSeenAt = new Date().toISOString();
  var before = S.db.notifications.length;
  var u = S.adoptIdentity({ id: 'u_dom2', name: 'Agency', email: 'a@agency.com' });
  eq(u.role, 'guest');
  var n = S.db.notifications.slice(before).filter(function (x) { return x.userId === 'u_me'; });
  eq(n.length, 1);
  eq(n[0].route, 'admin');
  var a = S.db.audit[S.db.audit.length - 1];
  eq(a.action, 'auth.first-login');
  eq(a.detailParams.email, 'a@agency.com');
});

test('D: ในโดเมน (รวมโดเมนย่อย) = สมาชิก', function () {
  S.setOrgDomains(['@Srichand.co.th']);
  eq(S.orgDomains(), ['srichand.co.th']);
  eq(S.firstLoginRole('x@srichand.co.th'), 'member');
  eq(S.firstLoginRole('x@th.srichand.co.th'), 'member');
  eq(S.firstLoginRole('x@notsrichand.co.th'), 'guest');
  shUser('u_me').lastSeenAt = new Date().toISOString();
  eq(S.adoptIdentity({ id: 'u_dom3', name: 'In', email: 'in@srichand.co.th' }).role, 'member');
});

test('D: โดเมนผิดรูปแบบไม่บันทึก · เฉพาะผู้ดูแลระบบตั้งได้', function () {
  var r = S.setOrgDomains('srichand.co.th, not a domain, foo');
  eq(r.ok, false);
  eq(r.bad, ['not', 'a', 'domain', 'foo']);
  eq(S.orgDomains(), []);
  asRole('member');
  eq(S.setOrgDomains('srichand.co.th').ok, false);
});

/* ---- E ---- */
test('E: ค่าเริ่มต้น — สมาชิกสร้างโปรเจกต์ได้ แต่สร้างทีมไม่ได้ (เฉพาะผู้ดูแลระบบ)', function () {
  eq([S.createPolicy('project'), S.createPolicy('team')], ['members', 'admins']);
  asRole('member');
  ok(S.createProject({ name: 'P1' }), 'สร้างโปรเจกต์ได้');
  eq(S.createTeam({ name: 'T1' }), null);
  asRole('admin');
  ok(S.createTeam({ name: 'T1' }), 'ผู้ดูแลระบบสร้างทีมได้');
});

test('E: จำกัดเฉพาะผู้ดูแลระบบ — ชั้นข้อมูลปฏิเสธทุกทางที่สร้างโปรเจกต์', function () {
  ok(S.setCreatePolicy('project', 'admins'));
  asRole('member');
  var n = S.db.projects.length;
  eq(S.canCreateProject(), false);
  eq(S.createProject({ name: 'P2' }), null);
  eq(S.duplicateProject('p_launch', { tasks: true }), null);
  eq(S.convertToProject(shTasksOf('p_launch')[0].id), null);
  eq(S.db.projects.length, n);
  eq(S.setCreatePolicy('project', 'members'), false, 'สมาชิกเปลี่ยนนโยบายไม่ได้');
  asRole('admin');
  ok(S.createProject({ name: 'P2' }));
  ok(S.setCreatePolicy('team', 'members'));
  asRole('member');
  ok(S.createTeam({ name: 'T2' }));
});

/* ---- F ---- */
/* ธ.ค. 2026 — การขออนุมัติซ่อนด้วยสวิตช์ approvals (ค่าเริ่มต้นปิด) เทสต์ที่ตรวจชนิด "อนุมัติที่รออยู่" ต้องเปิดก่อน */
function shApvOn(fn) {
  var keep = OrbitConfig.flags;
  OrbitConfig.flags = Object.assign({}, keep, { approvals: true });
  try { return fn(); } finally { OrbitConfig.flags = keep; }
}
function shSetupHandover() {
  var tasks = shTasksOf('p_launch').filter(function (x) { return !x.completed && x.type !== 'approval'; });
  tasks[0].assigneeId = 'u_nan';
  var apv = S.db.tasks.filter(function (t) { return t.type === 'approval'; })[0];
  apv.assigneeId = 'u_nan'; apv.approval = 'pending'; apv.completed = false; apv.approvalVotes = {};
  S.project('p_content').owner = 'u_nan';
  S.db.teams = [
    { id: 'tm_a', name: 'A', members: [{ u: 'u_nan', role: 'admin' }, { u: 'u_tor', role: 'member' }], requests: [], pins: [], resources: [] },
    { id: 'tm_b', name: 'B', members: [{ u: 'u_nan', role: 'admin' }, { u: 'u_me', role: 'admin' }], requests: [], pins: [], resources: [] }
  ];
  S.db.portfolios[0].owner = 'u_nan';
  S.db.goals = [{ id: 'g_1', name: 'G', owner: 'u_nan', members: [], closed: null }];
  S.project('p_ops').forms = [{ id: 'fm_1', name: 'F', assignee: 'u_nan' }];
  S.project('p_ops').automations = [{ id: 'au_1', name: 'R', trigger: { type: 'added' }, els: [{ type: 'assign', mode: 'user', user: 'u_nan' }] }];
  S.setProjectMember('p_ops', 'u_me', 'admin');      // ล้างดัชนี
  return { task: tasks[0], apv: apv };
}

test('F: handoverPlan ครอบคลุมทุกชนิด', function () { shApvOn(function () {
  shSetupHandover();
  var p = S.handoverPlan('u_nan');
  eq([p.tasks.length >= 1, p.approvals.length, p.projects.map(function (x) { return x.id; }), p.teams.map(function (x) { return x.id; }),
      p.portfolios.length, p.goals.length, p.forms.length, p.rules.length],
     [true, 1, ['p_content'], ['tm_a'], 1, 1, 1, 1]);
  eq(p.tasks.some(function (t) { return t.type === 'approval'; }), false, 'งานอนุมัติไม่นับซ้ำในงาน');
}); });

test('F: ซ่อนการขออนุมัติอยู่ งานขออนุมัติที่รอคนนี้โอนไปพร้อมงานทั่วไป (ไม่ตกหล่น)', function () {
  var x = shSetupHandover();
  var p = S.handoverPlan('u_nan');
  eq(p.approvals.length, 0);
  ok(p.tasks.some(function (t) { return t.id === x.apv.id; }), 'ต้องอยู่ในงานที่ยังไม่เสร็จ');
  S.applyHandover('u_nan', 'u_ploy');
  eq(S.task(x.apv.id).assigneeId, 'u_ploy');
});

test('F: applyHandover โอนทุกอย่างให้คนเดียว บันทึกบรรทัดเดียว ย้อนกลับครั้งเดียว', function () { shApvOn(function () {
  var x = shSetupHandover();
  var nTasks = S.handoverPlan('u_nan').tasks.length;
  var auditN = S.db.audit.length;
  var r = S.applyHandover('u_nan', 'u_ploy');
  eq([r.tasks, r.approvals, r.projects, r.teams, r.portfolios, r.goals, r.forms, r.rules], [nTasks, 1, 1, 1, 1, 1, 1, 1]);
  eq(S.task(x.task.id).assigneeId, 'u_ploy');
  eq(S.task(x.apv.id).assigneeId, 'u_ploy');
  eq(S.project('p_content').owner, 'u_ploy');
  eq(S.db.teams[0].members.filter(function (m) { return m.u === 'u_ploy'; })[0].role, 'admin');
  eq(S.db.portfolios[0].owner, 'u_ploy');
  eq(S.db.goals[0].owner, 'u_ploy');
  eq(S.project('p_ops').forms[0].assignee, 'u_ploy');
  eq(S.project('p_ops').automations[0].els[0].user, 'u_ploy');
  eq(S.handoverPlan('u_nan').total, 0);
  var lines = S.db.audit.slice(auditN);
  var sum = lines.filter(function (a) { return a.action === 'user.handover'; });
  eq(sum.length, 1, 'บรรทัดสรุปบรรทัดเดียว');
  eq([sum[0].detailParams.tm, sum[0].ref], [1, 'u_ploy']);
  /* การเปลี่ยนสิทธิ์แต่ละอย่างมีบันทึกพร้อม ref ให้ตัวตรวจไฟล์กลาง */
  eq(lines.filter(function (a) { return a.action !== 'user.handover'; }).map(function (a) { return a.action + ' ' + a.ref; }).sort(),
    ['project.owner p_content', 'team.member tm:tm_a|u_ploy']);
  S.undo();
  eq(S.task(x.task.id).assigneeId, 'u_nan');
  eq(S.project('p_ops').forms[0].assignee, 'u_nan');
  eq(S.db.goals[0].owner, 'u_nan');
}); });

test('F: เลือกโอนบางชนิดได้ · เฉพาะผู้ดูแลระบบ', function () {
  shSetupHandover();
  var r = S.applyHandover('u_nan', 'u_ploy', { tasks: true, projects: false });
  eq([r.tasks > 0, r.projects, r.teams], [true, 0, 0]);
  eq(S.project('p_content').owner, 'u_nan');
  asRole('member');
  eq(S.applyHandover('u_nan', 'u_ploy'), null);
});

/* ---- ไฟล์กลาง: การเปลี่ยนสิทธิ์จากงานชุดนี้มีบันทึกผู้ดูแลรองรับ เครื่องอื่นต้องไม่ขึ้นการแจ้งเตือนสิทธิ์ ---- */
function shGuard(run) {
  var base = S.normalizeDoc(JSON.parse(JSON.stringify(S.db)));
  run();
  var after = S.normalizeDoc(JSON.parse(JSON.stringify(S.db)));
  return S.detectPermChanges(base, after).map(function (a) { return a.kind + ' ' + a.ref; });
}

test('ไฟล์กลาง: เปลี่ยนเป็นส่วนตัว (เพิ่มคนทำงานเป็นสมาชิก) ไม่ขึ้นการแจ้งเตือนสิทธิ์', function () {
  shTasksOf('p_launch').filter(function (x) { return !x.completed; })[0].assigneeId = 'u_tor';
  var al = shGuard(function () { ok(S.setProjectVisibility('p_launch', 'private')); });
  ok(S.projectMembers('p_launch').some(function (m) { return m.userId === 'u_tor'; }), 'เพิ่มแล้ว');
  eq(al, []);
});

test('ไฟล์กลาง: เชิญหลายคน และโอนงานทั้งหมด (เจ้าของ ผู้ดูแลโปรเจกต์ ผู้ดูแลทีม) ไม่ขึ้นการแจ้งเตือนสิทธิ์', function () {
  eq(shGuard(function () { S.inviteToProject('p_launch', ['u_nan', 'u_ploy'], 'edit'); }), []);
  shSetupHandover();
  S.setProjectVisibility('p_content', 'private');
  eq(shGuard(function () { ok(S.applyHandover('u_nan', 'u_tor')); }), []);
});

test('ไฟล์กลาง: ล็อกอินครั้งแรกนอกโดเมน (บุคคลภายนอก) ไม่ขึ้นการแจ้งเตือนสิทธิ์', function () {
  S.setOrgDomains('srichand.co.th');
  shUser('u_me').lastSeenAt = new Date().toISOString();
  eq(shGuard(function () { eq(S.adoptIdentity({ id: 'u_dom9', name: 'Ext', email: 'x@agency.com' }).role, 'guest'); }), []);
});

test('C: เปลี่ยนเป็นส่วนตัว — เจ้าของที่ไม่ได้เป็นสมาชิกถูกเพิ่มเป็นผู้ดูแล ไม่หลุดจากโปรเจกต์ · ไม่ขึ้นการแจ้งเตือนสิทธิ์', function () {
  S.project('p_launch').owner = 'u_nan';
  var t = shTasksOf('p_launch').filter(function (x) { return !x.completed; })[0];
  t.assigneeId = 'u_tor';
  S.reindex();
  var plan = S.privatizePlan('p_launch');
  var own = plan.filter(function (x) { return x.user.id === 'u_nan'; })[0];
  ok(own, 'เจ้าของอยู่ในรายการ');
  eq(own.access, 'admin');
  ok(own.why.indexOf('owner') >= 0);
  var base = S.normalizeDoc(S.db);
  ok(S.setProjectVisibility('p_launch', 'private'));
  eq(S.projectAccess('p_launch', 'u_nan'), 'admin');
  eq(S.projectAccess('p_launch', 'u_tor'), 'edit');
  eq(S.projectMembers('p_launch').some(function (m) { return m.userId === 'u_me'; }), false, 'มีผู้ดูแลโปรเจกต์แล้ว ไม่ต้องเพิ่มคนกด');
  eq(S.detectPermChanges(base, S.normalizeDoc(S.db)).map(function (a) { return a.kind; }), []);
});

test('C: เปลี่ยนเป็นส่วนตัว — เจ้าของเป็นบุคคลภายนอก/ผู้ชม ไม่เพิ่มเป็นผู้ดูแล · ไม่มีผู้ดูแลโปรเจกต์ = เพิ่มคนกดเป็นผู้ดูแล', function () {
  S.project('p_launch').owner = 'u_ploy';
  shUser('u_ploy').role = 'viewer';
  var t = shTasksOf('p_launch').filter(function (x) { return !x.completed; })[0];
  t.assigneeId = 'u_tor';
  S.reindex();
  ok(S.privatizePlan('p_launch').every(function (x) { return x.user.id !== 'u_ploy' || x.access === 'view'; }));
  var base = S.normalizeDoc(S.db);
  ok(S.setProjectVisibility('p_launch', 'private'));
  var adm = S.projectMembers('p_launch').filter(function (m) { return m.access === 'admin'; }).map(function (m) { return m.userId; });
  eq(adm, ['u_me'], 'คนกดเป็นผู้ดูแลโปรเจกต์');
  eq(S.projectAccess('p_launch', 'u_tor'), 'edit');
  eq(S.detectPermChanges(base, S.normalizeDoc(S.db)).map(function (a) { return a.kind; }), []);
});
