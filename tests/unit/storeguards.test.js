/* ตรวจความปลอดภัย M2 รอบสอง — ด่านสิทธิ์ในชั้นข้อมูลของทุกฟังก์ชันที่แก้ข้อมูล (ตรงกับ NEEDS ใน main.js)
 * ตาราง: บทบาท × ฟังก์ชัน → ทำได้ / ถูกปฏิเสธ (ดูผลที่ข้อมูลจริง ไม่ใช่ค่าที่ฟังก์ชันคืน)
 *
 * ทุกกรณีใช้โปรเจกต์ p_launch (เจ้าของ u_me) ทำเป็นโปรเจกต์ปิด และงานเป้าหมายที่ u_nan ไม่ได้เป็นคู่กรณี
 * บทบาท (u_nan เป็นคนเรียก ยกเว้น admin):
 *   admin      u_me ผู้ดูแลระบบ
 *   padmin     สมาชิก + ผู้ดูแลโปรเจกต์ p_launch
 *   editor     สมาชิก + "แก้ไขได้"
 *   commenter  สมาชิก + "แสดงความเห็นได้"
 *   viewer     บทบาทผู้ชม (ถูกเชิญด้วย "แก้ไขได้" ก็ยังดูอย่างเดียว)
 *   guest      บุคคลภายนอกที่ไม่ได้ถูกเชิญเข้าโปรเจกต์นี้
 *   off        สมาชิก "แก้ไขได้" แต่บัญชีถูกปิด */

var SG_ROLES = ['admin', 'padmin', 'editor', 'commenter', 'viewer', 'guest', 'off'];

function sgUser(id) { return S.db.users.filter(function (u) { return u.id === id; })[0]; }

/** เตรียมข้อมูลสะอาด แล้วคืน { t: งานเป้าหมาย, st: ความเห็นของคนอื่นในงานนั้น } */
function sgSetup(roleName) {
  fresh();
  var p = S.project('p_launch');
  p.visibility = 'private';
  var t = S.tasksInProject('p_launch').filter(function (x) { return !x.task.parentId; })[0].task;
  t.assigneeId = 'u_ploy'; t.followers = ['u_ploy']; t.createdBy = 'u_me'; t.likes = []; t.tags = ['เดิม'];
  t.type = 'task'; t.dependsOn = [];
  t.attachments = [{ id: 'a_sg', name: 'x.png', url: 'data:image/png;base64,AA', mime: 'image/png', addedBy: 'u_ploy' }];
  S.db.stories.push({ id: 'st_sg', taskId: t.id, actorId: 'u_ploy', type: 'comment', text: 'สวัสดี',
    createdAt: new Date().toISOString(), parentId: null, editedAt: null, pinned: false, deleted: false });
  S.db.projectMembers = (S.db.projectMembers || []).filter(function (m) { return !(m.projectId === 'p_launch' && m.userId === 'u_nan'); });
  /* งานอื่นในโปรเจกต์เดียวกันที่ u_nan ไม่ได้เป็นคู่กรณี — ใช้กับลำดับก่อนหลัง */
  S.db.tasks.forEach(function (x) { if (x !== t && x.followers) x.followers = x.followers.filter(function (u) { return u !== 'u_nan'; }); });
  var nan = sgUser('u_nan');
  var access = { padmin: 'admin', editor: 'edit', commenter: 'comment', viewer: 'edit', off: 'edit' }[roleName];
  if (access) S.db.projectMembers.push({ projectId: 'p_launch', userId: 'u_nan', access: access });
  if (roleName === 'viewer') nan.role = 'viewer';
  if (roleName === 'guest') nan.role = 'guest';
  if (roleName === 'off') nan.active = false;
  S.db.currentUserId = roleName === 'admin' ? 'u_me' : 'u_nan';
  S.reindex();
  return { t: t, p: p };
}

/** [ชื่อ, การกระทำ → true ถ้าข้อมูลเปลี่ยนจริง, ผลที่คาดตามลำดับ SG_ROLES] */
var Y = true, N = false;
var SG_CASES = [
  ['updateTask (เปลี่ยนชื่อ)', function (c) { S.updateTask(c.t.id, { name: 'แฮ็ก' }); return c.t.name === 'แฮ็ก'; }, [Y, Y, Y, N, N, N, N]],
  ['updateTask (ติ๊กเสร็จ)', function (c) { S.updateTask(c.t.id, { completed: true }); return !!c.t.completed; }, [Y, Y, Y, N, N, N, N]],
  ['setFieldValue', function (c) { S.setFieldValue(c.t.id, 'f_budget', 999); return S.fieldValue(c.t.id, 'f_budget') === 999; }, [Y, Y, Y, N, N, N, N]],
  ['addAttachment', function (c) { S.addAttachment(c.t.id, 'y.pdf', 'https://example.com/y.pdf'); return c.t.attachments.length === 2; }, [Y, Y, Y, N, N, N, N]],
  ['removeAttachment', function (c) { S.removeAttachment(c.t.id, 'a_sg'); return c.t.attachments.length === 0; }, [Y, Y, Y, N, N, N, N]],
  ['setCover', function (c) { S.setCover(c.t.id, 'a_sg'); return c.t.coverId === 'a_sg'; }, [Y, Y, Y, N, N, N, N]],
  ['setEstimate', function (c) { S.setEstimate(c.t.id, 90); return c.t.estimate === 90; }, [Y, Y, Y, N, N, N, N]],
  ['addDependency', function (c) {
    var b = S.tasksInProject('p_launch').filter(function (x) { return x.task.id !== c.t.id && !x.task.parentId; })[0].task;
    b.dependsOn = [];
    S.addDependency(c.t.id, b.id); return c.t.dependsOn.length === 1;
  }, [Y, Y, Y, N, N, N, N]],
  ['bulkAddTag', function (c) { S.bulkAddTag([c.t.id], 'ใหม่'); return c.t.tags.indexOf('ใหม่') >= 0; }, [Y, Y, Y, N, N, N, N]],
  ['bulkAddFollowers', function (c) { S.bulkAddFollowers([c.t.id], ['u_tor']); return c.t.followers.indexOf('u_tor') >= 0; }, [Y, Y, Y, N, N, N, N]],
  ['bulkSetField', function (c) { S.bulkSetField([c.t.id], 'f_budget', 5); return S.fieldValue(c.t.id, 'f_budget') === 5; }, [Y, Y, Y, N, N, N, N]],
  ['setTaskType', function (c) { S.setTaskType(c.t.id, 'milestone'); return c.t.type === 'milestone'; }, [Y, Y, Y, N, N, N, N]],

  ['addComment', function (c) { S.addComment(c.t.id, 'ข้อความ'); return S.storiesOfTask(c.t.id).some(function (s) { return s.text === 'ข้อความ'; }); }, [Y, Y, Y, Y, N, N, N]],
  ['addCommentWithFiles', function (c) {
    S.addCommentWithFiles(c.t.id, 'มีไฟล์', null, [{ name: 'f.txt', url: 'data:text/plain;base64,QQ==', size: 1, mime: 'text/plain' }]);
    return S.storiesOfTask(c.t.id).some(function (s) { return s.text === 'มีไฟล์'; });
  }, [Y, Y, Y, Y, N, N, N]],
  ['toggleLike', function (c) { S.toggleLike(c.t.id); return c.t.likes.length === 1; }, [Y, Y, Y, Y, N, N, N]],
  ['toggleFollower (ตามเอง)', function (c) { S.toggleFollower(c.t.id, S.db.currentUserId); return c.t.followers.indexOf(S.db.currentUserId) >= 0; }, [Y, Y, Y, Y, N, N, N]],
  ['toggleFollower (เอาคนอื่นออก)', function (c) { S.toggleFollower(c.t.id, 'u_ploy'); return c.t.followers.indexOf('u_ploy') < 0; }, [Y, Y, Y, Y, N, N, N]],
  ['toggleReaction', function (c) { S.toggleReaction('st_sg', '👍'); return !!(S.story('st_sg').reactions || {})['👍']; }, [Y, Y, Y, Y, N, N, N]],
  ['togglePinComment', function (c) { S.togglePinComment('st_sg'); return S.story('st_sg').pinned === true; }, [Y, Y, Y, Y, N, N, N]],
  ['addTimeEntry', function (c) { S.addTimeEntry(c.t.id, { minutes: 30 }); return (c.t.time || []).length === 1; }, [Y, Y, Y, Y, N, N, N]],
  ['startTimer', function (c) { S.startTimer(c.t.id); return !!(S.db.timers || {})[S.db.currentUserId]; }, [Y, Y, Y, Y, N, N, N]],

  ['addSection', function (c) { var n = c.p.sections.length; S.addSection('p_launch', 'ใหม่'); return c.p.sections.length === n + 1; }, [Y, Y, Y, N, N, N, N]],
  ['renameSection', function (c) { S.renameSection('p_launch', c.p.sections[0].id, 'ชื่อใหม่'); return c.p.sections[0].name === 'ชื่อใหม่'; }, [Y, Y, Y, N, N, N, N]],
  ['setProjectStatus', function (c) { S.setProjectStatus('p_launch', 'at_risk', 'x'); return c.p.status && c.p.status.state === 'at_risk'; }, [Y, Y, Y, N, N, N, N]],
  ['setProjectRole', function (c) { S.setProjectRole('p_launch', 'u_ploy', 'ผู้ประสานงาน'); return c.p.roles.u_ploy === 'ผู้ประสานงาน'; }, [Y, Y, Y, N, N, N, N]],
  ['setBaseline', function (c) { S.setBaseline('p_launch'); return !!c.p.baseline; }, [Y, Y, Y, N, N, N, N]],
  ['saveView', function (c) { var n = c.p.savedViews.length; S.saveView('p_launch', 'มุมมองใหม่', {}, null, 'list'); return c.p.savedViews.length === n + 1; }, [Y, Y, Y, N, N, N, N]],
  ['renameTag (งานในโปรเจกต์นี้)', function (c) { S.renameTag('เดิม', 'ชื่อใหม่'); return c.t.tags.indexOf('ชื่อใหม่') >= 0; }, [Y, Y, Y, N, N, N, N]],
  ['deleteTag (งานในโปรเจกต์นี้)', function (c) { S.deleteTag('เดิม'); return c.t.tags.indexOf('เดิม') < 0; }, [Y, Y, Y, N, N, N, N]],

  ['updateProject (ชื่อ)', function (c) { S.updateProject('p_launch', { name: 'ชื่อโปรเจกต์ใหม่' }); return c.p.name === 'ชื่อโปรเจกต์ใหม่'; }, [Y, Y, N, N, N, N, N]],
  ['updateProject (สี)', function (c) { S.updateProject('p_launch', { color: '#000000' }); return c.p.color === '#000000'; }, [Y, Y, N, N, N, N, N]],
  ['updateFieldDef (ฟิลด์โปรเจกต์)', function (c) { S.updateFieldDef('p_launch', 'f_budget', { name: 'เงิน' }); return S.fieldDef('f_budget').name === 'เงิน'; }, [Y, Y, N, N, N, N, N]],
  ['setFieldFormat', function (c) { S.setFieldFormat('p_launch', 'f_budget', { kind: 'percent' }); return !!S.fieldDef('f_budget').format && S.fieldDef('f_budget').format.kind === 'percent'; }, [Y, Y, N, N, N, N, N]],

  ['createPortfolio', function () { var n = (S.db.portfolios || []).length; S.createPortfolio({ name: 'พอร์ต' }); return (S.db.portfolios || []).length === n + 1; }, [Y, Y, Y, Y, N, N, N]],
  ['createLibField', function () { var n = (S.db.fieldLib || []).length; S.createLibField({ name: 'คลัง', type: 'text' }); return (S.db.fieldLib || []).length === n + 1; }, [Y, Y, Y, Y, N, N, N]],
  ['setSetting', function () { S.setSetting('orgDomains', ['evil.example']); return JSON.stringify(S.db.settings.orgDomains) === '["evil.example"]'; }, [Y, N, N, N, N, N, N]]
];

SG_CASES.forEach(function (row) {
  test('M2 รอบสอง: ' + row[0] + ' — ' + SG_ROLES.map(function (r, i) { return r + (row[2][i] ? '✓' : '✗'); }).join(' '), function () {
    var got = SG_ROLES.map(function (r) {
      var ctx = sgSetup(r);
      return !!row[1](ctx);
    });
    eq(got, row[2], row[0] + ' (' + SG_ROLES.join(', ') + ')');
  });
});

test('M2 รอบสอง: ระบบอัตโนมัติ/ทางภายในยังแก้ได้ — ส่งฟอร์มแนบไฟล์ได้แม้คนส่งแก้โปรเจกต์ไม่ได้', function () {
  sgSetup('commenter');
  asRole('admin');
  S.db.currentUserId = 'u_me';
  var f = S.saveForm('p_launch', { name: 'แบบฟอร์ม', on: true, items: [{ id: 'q1', kind: 'name', label: 'ชื่อ', req: true }, { id: 'q2', kind: 'file', label: 'ไฟล์' }] });
  ok(f, 'สร้างฟอร์มไม่ได้');
  S.db.currentUserId = 'u_nan';
  S.reindex();
  var out = S.submitForm(f.id, { q1: 'เรื่องใหม่', q2: [{ name: 'a.txt', url: 'data:text/plain;base64,QQ==', size: 1 }] });
  ok(out && out.task, 'ส่งฟอร์มไม่สำเร็จ');
  eq(out.task.attachments.length, 1, 'ไฟล์จากฟอร์มต้องติดมากับงาน');
});

test('M2 รอบสอง: markAllRead/archiveAll แตะการแจ้งเตือนของคนอื่นไม่ได้', function () {
  fresh();
  S.db.notifications.push({ id: 'n_o', userId: 'u_ploy', read: false, archived: false, kind: 'activity', createdAt: new Date().toISOString() });
  eq(S.markAllRead('u_ploy'), 0);
  S.archiveAll('u_ploy');
  var n = S.db.notifications.filter(function (x) { return x.id === 'n_o'; })[0];
  eq([n.read, n.archived], [false, false]);
});

test('M2 รอบสอง: คัดลอกงานที่มองไม่เห็นไม่ได้ (duplicateTask)', function () {
  var c = sgSetup('guest');
  var before = S.db.tasks.length;
  asRole('member');                       // สมาชิกที่ไม่ได้อยู่ในโปรเจกต์ปิด — สร้างงานส่วนตัวได้ แต่ไม่เห็นงานต้นทาง
  S.reindex();
  S.duplicateTask(c.t.id);
  eq(S.db.tasks.length, before);
});

test('M2 รอบสอง: เลื่อนวันแล้วไม่ดันงานที่แก้ไม่ได้ (autoSchedule)', function () {
  var c = sgSetup('editor');
  /* งานในโปรเจกต์อื่นที่ u_nan ดูได้อย่างเดียว รองานเป้าหมายอยู่ */
  var other = S.tasksInProject('p_ops').filter(function (x) { return !x.task.parentId; })[0].task;
  S.project('p_ops').visibility = 'private';
  S.db.projectMembers.push({ projectId: 'p_ops', userId: 'u_nan', access: 'view' });
  other.followers = []; if (other.assigneeId === 'u_nan') other.assigneeId = 'u_tor'; other.createdBy = 'u_tor';
  c.t.dueOn = S.today(); c.t.startOn = null;
  other.startOn = S.addDays(S.today(), 1); other.dueOn = S.addDays(S.today(), 2);
  other.dependsOn = [{ id: c.t.id, type: 'FS' }];
  S.reindex();
  var before = other.dueOn;
  S.autoSchedule(c.t.id, 5, { mode: 'maintain' });
  eq(other.dueOn, before, 'งานที่ดูได้อย่างเดียวต้องไม่ถูกดัน');
  asRole('admin'); S.db.currentUserId = 'u_me'; S.reindex();
  S.autoSchedule(c.t.id, 5, { mode: 'maintain' });
  ok(other.dueOn !== before, 'ผู้ดูแลระบบดันงานตามได้');
});

/* ---------- QA สิทธิ์ (รอบเดียวกัน) ---------- */
test('QA สิทธิ์: setManager กันสายหัวหน้าวน (A→B แล้ว B→A, A→B→C แล้ว C→A)', function () {
  fresh();
  eq(S.setManager('u_nan', 'u_ploy'), true);
  eq(S.setManager('u_ploy', 'u_nan'), false, 'สองคนเป็นหัวหน้ากันและกันไม่ได้');
  eq(S.setManager('u_ploy', 'u_tor'), true);
  eq(S.setManager('u_tor', 'u_nan'), false, 'วนสามคนไม่ได้');
  eq(S.setManager('u_tor', 'u_me'), true, 'ตั้งนอกสายได้ตามปกติ');
});

test('QA สิทธิ์: บุคคลภายนอกเห็นรายชื่อเฉพาะคนที่อยู่โปรเจกต์/ทีมเดียวกัน', function () {
  fresh();
  S.db.users.filter(function (u) { return u.id === 'u_nan'; })[0].role = 'guest';
  S.db.projectMembers = (S.db.projectMembers || []).filter(function (m) { return m.userId !== 'u_nan'; });
  S.db.projectMembers.push({ projectId: 'p_ops', userId: 'u_nan', access: 'edit' });
  S.db.projectMembers.push({ projectId: 'p_ops', userId: 'u_ploy', access: 'edit' });
  /* งานทุกชิ้นให้ u_tor (เจ้าของ p_ops) เป็นคู่กรณีอย่างเดียว — u_me ไม่ได้ทำงานอะไรร่วมกับ u_nan */
  S.db.tasks.forEach(function (t) { t.assigneeId = 'u_tor'; t.createdBy = 'u_tor'; t.followers = []; });
  S.db.teams = [];
  S.db.currentUserId = 'u_nan';
  S.reindex();
  var ids = S.orgPeople().map(function (u) { return u.id; }).sort();
  /* u_tor = เจ้าของ p_ops, u_ploy = สมาชิกร่วม, u_nan = ตัวเอง — u_me (ไม่ได้อยู่ในรายชื่อสมาชิก p_ops) ไม่โผล่ */
  eq(ids, ['u_nan', 'u_ploy', 'u_tor']);
  /* คู่กรณีของงานในโปรเจกต์เดียวกันก็นับว่าอยู่ด้วยกัน */
  S.tasksInProject('p_ops')[0].task.followers = ['u_me'];
  S.reindex();
  ok(S.orgPeople().some(function (u) { return u.id === 'u_me'; }), 'ผู้ติดตามงานในโปรเจกต์เดียวกันต้องโผล่');
  S.db.currentUserId = 'u_me';
  S.reindex();
  eq(S.orgPeople().length >= 4, true, 'ผู้ดูแลระบบยังเห็นทุกคน');
});

/* u_nan = บุคคลภายนอกใน p_ops (เจ้าของ u_tor สมาชิก u_ploy) · u_me = คนในบริษัทที่ไม่ได้อยู่โปรเจกต์นี้ */
function sgGuestInOps() {
  fresh();
  S.db.users.filter(function (u) { return u.id === 'u_nan'; })[0].role = 'guest';
  S.project('p_ops').owner = 'u_tor';
  S.db.projectMembers = [{ projectId: 'p_ops', userId: 'u_nan', access: 'edit' }, { projectId: 'p_ops', userId: 'u_ploy', access: 'edit' }];
  S.db.tasks.forEach(function (t) { t.assigneeId = 'u_tor'; t.createdBy = 'u_tor'; t.followers = []; });
  S.db.stories = [];
  S.db.teams = [];
  S.db.currentUserId = 'u_nan';
  S.reindex();
}

test('สิทธิ์: บุคคลภายนอกเปิดโปรไฟล์ได้เฉพาะตัวเองกับคนที่อยู่ด้วยกัน', function () {
  sgGuestInOps();
  var see = function () { return ['u_nan', 'u_tor', 'u_ploy', 'u_me', 'u_ไม่มี'].map(function (id) { return S.canSeePerson(id); }); };
  eq(see(), [true, true, true, false, false]);
  S.user('u_ploy').active = false;
  eq(S.canSeePerson('u_ploy'), true, 'คนในโปรเจกต์ที่ปิดบัญชีไปแล้วยังเปิดดูได้');
  var T = window.OrbitTabs.model;
  eq(T.describe('#/profile/u_tor', S).title, S.user('u_tor').name);
  ok(T.describe('#/profile/u_me', S).title.indexOf(S.user('u_me').name) < 0, 'ชื่อแท็บไม่บอกชื่อคนที่มองไม่เห็น');
  S.db.currentUserId = 'u_me';
  S.reindex();
  eq(see(), [true, true, true, true, false], 'คนในองค์กรเปิดได้ทุกคนเหมือนเดิม');
});

test('สิทธิ์: "คนที่ทำงานด้วย" ของบุคคลภายนอกมีเฉพาะคนที่อยู่ด้วยกัน', function () {
  sgGuestInOps();
  var t = S.tasksInProject('p_ops')[0].task;
  t.assigneeId = 'u_nan';
  t.followers = ['u_tor'];
  S.db.stories.push({ id: 'st_g1', taskId: t.id, actorId: 'u_me', type: 'comment', text: 'ผ่านมาดู', createdAt: new Date().toISOString() });
  S.reindex();
  var ids = function () { return S.frequentCollaborators('u_nan', 8).map(function (c) { return c.user.id; }).sort(); };
  eq(ids(), ['u_tor']);
  S.db.currentUserId = 'u_tor';
  S.reindex();
  eq(ids(), ['u_me', 'u_tor'], 'คนในองค์กรเห็นครบ');
});

test('แจ้งเตือน: บุคคลภายนอกเพิ่มงาน คนในองค์กรที่ขอแจ้งเตือนงานใหม่ไว้ยังได้รับ', function () {
  sgGuestInOps();
  S.user('u_me').prefs = { projNotify: { p_ops: { newTasks: true } } };
  S.db.notifications = [];
  var t = S.createTask({ name: 'งานจากคนนอก' }, 'p_ops', S.project('p_ops').sections[0].id);
  ok(t, 'บุคคลภายนอกระดับแก้ไขเพิ่มงานได้');
  eq(S.db.notifications.filter(function (n) { return n.taskId === t.id && n.kind === 'newtask'; }).map(function (n) { return n.userId; }), ['u_me']);
});
