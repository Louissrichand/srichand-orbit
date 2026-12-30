/* รอบไล่หาบั๊กละเอียด (ธ.ค. 2026) — ข้อมูลหายตอนรวม สิทธิ์ ย้อนกลับ วันที่ และไฟล์ CSV
 * เทียบกับโค้ดก่อนรอบนี้ (8cb354c): ตก 40 จาก 49 ข้อ ที่ผ่านคือข้อที่กันไม่ให้การแก้รอบนี้ทำของเดิมที่ถูกอยู่แล้วพัง
 * ("ไม่แก้เกิน" ส่วนใหญ่ · ลบงานที่เพื่อนเพิ่งเขียนความเห็นแบบยังไม่เห็น · ย้อน "อ่านทั้งหมด") */

/** สองคนแก้จากข้อมูลชุดเดียวกันโดยยังไม่เห็นของกัน: A ส่งขึ้นก่อน B รวมแล้วรับผลมาใช้ (ประทับเวลาด้วยทางเดียวกับโหมดทีม) */
function twoPeople(before, editA, editB) {
  if (before) before();
  var base = S.snapshotJSON();
  function run(edit) {
    S.setRemoteSave(null);
    S.replaceDb(JSON.parse(base));
    S.setRemoteSave(function () {});
    edit();
    var out = JSON.parse(S.snapshotJSON());
    S.setRemoteSave(null);
    var t0 = Date.now();
    while (Date.now() === t0) { /* ให้เวลาของคนถัดไปมากกว่าเสมอ */ }
    return out;
  }
  var a = run(editA), b = run(editB);
  var d = S.mergeDocs(JSON.parse(base), b, a);
  S.replaceDb(d);
  return d;
}
function sec0(pid) { return S.project(pid).sections[0].id; }
/** ให้ "ฉัน" เป็นสมาชิกธรรมดา โดยมีอีกคนเป็นผู้ดูแล (ไม่มีผู้ดูแลเหลือเลย แอปตั้งกลับให้เองตอนโหลด) */
function demote(otherId, role) {
  S.db.users.filter(function (u) { return u.id === otherId; })[0].role = 'admin';
  asRole(role || 'member');
  S.replaceDb(JSON.parse(S.snapshotJSON()));
  eq(S.role(), role || 'member');
}
function homes(id) { return S.db.memberships.filter(function (m) { return m.taskId === id; }).length; }

test('รวมข้อมูล: คนหนึ่งลบงาน อีกคนแก้งานเดียวกันต่อ — งานกลับมาครบทั้งโปรเจกต์ ความเห็น และค่าฟิลด์', function () {
  var id;
  twoPeople(function () {
    id = S.tasksInProject('p_launch')[2].task.id;
    S.addComment(id, 'ความเห็นสำคัญ');
    S.setFieldValue(id, 'f_budget', 5000);
  }, function () { S.deleteTask(id); }, function () { S.updateTask(id, { notes: 'แก้ต่อ' }); });
  ok(S.task(id), 'งานยังอยู่');
  eq(S.task(id).notes, 'แก้ต่อ');
  eq(homes(id), 1, 'อยู่ในโปรเจกต์เดิม');
  eq(S.fieldValue(id, 'f_budget'), 5000);
  ok(S.db.stories.some(function (s) { return s.taskId === id && s.type === 'comment' && s.text === 'ความเห็นสำคัญ'; }), 'ความเห็นอยู่ครบ');
});

test('รวมข้อมูล: คนหนึ่งลบงานหลัก อีกคนเพิ่มงานย่อยในนั้น — งานหลักกลับมา งานย่อยไม่ลอยหาย', function () {
  var id, sub;
  twoPeople(function () { id = S.tasksInProject('p_launch')[2].task.id; },
    function () { S.deleteTask(id); },
    function () { sub = S.createTask({ name: 'งานย่อยใหม่', parentId: id }).id; });
  ok(S.task(id) && S.task(sub), 'ทั้งสองงานอยู่');
  eq(S.task(sub).parentId, id);
  eq(homes(id), 1);
});

test('รวมข้อมูล: คนหนึ่งลบโปรเจกต์ อีกคนเพิ่มและแก้งานในนั้น — งานไปอยู่ในถังขยะพร้อมโปรเจกต์ กู้แล้วได้ครบ', function () {
  var old, neu, n0;
  twoPeople(function () { old = S.tasksInProject('p_ops')[0].task.id; n0 = S.tasksInProject('p_ops').length; },
    function () { S.deleteProject('p_ops'); },
    function () { neu = S.createTask({ name: 'งานใหม่' }, 'p_ops', sec0('p_ops')).id; S.updateTask(old, { notes: 'แก้แล้ว' }); });
  ok(!S.project('p_ops') && !S.task(neu), 'โปรเจกต์ที่ลบยังลบอยู่ ไม่มีงานลอย');
  var it = S.db.trash.filter(function (x) { return x.kind === 'project'; })[0];
  ok(S.restoreTrash(it.id).ok);
  eq(S.tasksInProject('p_ops').length, n0 + 1);
  ok(S.task(neu), 'งานใหม่กลับมา');
  eq(S.task(old).notes, 'แก้แล้ว');
});

test('รวมข้อมูล: งานอยู่สองโปรเจกต์ แต่ละคนเอาออกคนละโปรเจกต์ — ยังอยู่อย่างน้อยหนึ่งโปรเจกต์', function () {
  var id;
  twoPeople(function () { id = S.createTask({ name: 'สองบ้าน' }, 'p_launch', sec0('p_launch')).id; S.addTaskToProject(id, 'p_ops'); },
    function () { S.removeTaskFromProject(id, 'p_ops'); },
    function () { S.removeTaskFromProject(id, 'p_launch'); });
  eq(homes(id), 1);
});

test('รวมข้อมูล: สองคนเขียนหน้าเดียวกันและรายละเอียดงานเดียวกันพร้อมกัน — ข้อความที่แพ้ยังหาอ่านได้', function () {
  var pg, id;
  twoPeople(function () { pg = S.createPage('p_launch', { title: 'บันทึก', body: 'วาระ' }).id; id = S.tasksInProject('p_launch')[2].task.id; },
    function () { S.savePage(pg, { body: 'วาระ\nของ A' }); S.updateTask(id, { notes: 'โน้ตของ A' }); },
    function () { S.savePage(pg, { body: 'วาระ\nของ B' }); S.updateTask(id, { notes: 'โน้ตของ B' }); });
  var x = S.pageLoc(pg).page;
  eq(x.body, 'วาระ\nของ B');
  ok(x.versions.some(function (v) { return v.body === 'วาระ\nของ A'; }), 'ข้อความของ A อยู่ในประวัติเวอร์ชัน');
  eq(S.task(id).notes, 'โน้ตของ B');
  ok(S.db.stories.some(function (s) { return s.taskId === id && JSON.stringify(s).indexOf('โน้ตของ A') >= 0; }), 'โน้ตของ A อยู่ในความเคลื่อนไหว');
});

test('รวมข้อมูล: สองคนติ๊กงานทำซ้ำเสร็จพร้อมกัน — รอบถัดไปมีงานเดียว', function () {
  var id;
  twoPeople(function () { id = S.createTask({ name: 'รายสัปดาห์', dueOn: '2027-01-04', recur: { freq: 'weekly', interval: 1 } }, 'p_ops', sec0('p_ops')).id; },
    function () { S.updateTask(id, { completed: true }); },
    function () { S.updateTask(id, { completed: true }); });
  eq(S.db.tasks.filter(function (t) { return t.name === 'รายสัปดาห์' && !t.completed; }).length, 1);
});

/* รอบถัดไปของสองคนเหลืองานเดียวเฉพาะเมื่อยังไม่มีใครแตะ — ทำงานต่อแบบไหนก็ต้องเหลือทั้งสองงาน */
[
  ['ลงเวลา', function (n) { S.addTimeEntry(n.id, { minutes: 90, date: '2027-01-12' }); }, function (n) { return (n.time || []).length === 1; }],
  ['ย้ายเซกชัน', function (n) { S.moveTask(n.id, 'p_ops', S.project('p_ops').sections[1].id); },
    function (n) { return S.db.memberships.some(function (m) { return m.taskId === n.id && m.sectionId === S.project('p_ops').sections[1].id; }); }],
  ['เพิ่มเข้าอีกโปรเจกต์', function (n) { S.addTaskToProject(n.id, 'p_launch'); }, function (n) { return homes(n.id) === 2; }],
  ['เพิ่มผู้ติดตาม', function (n) { S.toggleFollower(n.id, 'u_ploy'); }, function (n) { return n.followers.indexOf('u_ploy') >= 0; }],
  ['ความเห็นในงานย่อย', function (n) { S.addComment(S.subtasks(n.id)[0].id, 'สำคัญ'); }, function () { return S.db.stories.some(function (s) { return s.text === 'สำคัญ'; }); }],
  ['ให้งานอื่นรอ', function (n) { S.addDependency(S.tasksInProject('p_ops')[0].task.id, n.id); },
    function (n) { return S.db.tasks.some(function (t) { return t.dependsOn.some(function (d) { return d.id === n.id; }); }); }]
].forEach(function (c) {
  test('ไม่แก้เกิน: รอบถัดไปที่คนทำงานต่อแล้ว (' + c[0] + ') ไม่ถูกตัดทิ้ง', function () {
    var id;
    var open = function () { return S.db.tasks.filter(function (t) { return t.name === 'รายสัปดาห์' && !t.completed; }); };
    twoPeople(function () {
      id = S.createTask({ name: 'รายสัปดาห์', dueOn: '2027-01-04', recur: { freq: 'weekly', interval: 1 } }, 'p_ops', sec0('p_ops')).id;
      S.createTask({ name: 'ขั้นตอน', parentId: id });
    }, function () { S.updateTask(id, { completed: true }); },
    function () { S.updateTask(id, { completed: true }); c[1](open()[0]); });
    ok(open().some(c[2]), 'งานที่ทำต่อยังอยู่');
  });
});

test('ไม่แก้เกิน: ลำดับที่วน (กู้งานคืนหลังมีคนผูกลำดับกลับทาง) ไม่ดันวันไปไกลและไม่ค้าง', function () {
  var s = sec0('p_ops'), id = {};
  [['Z', '04'], ['C', '05'], ['B', '06'], ['A', '07']].forEach(function (x) { id[x[0]] = S.createTask({ name: x[0], startOn: '2027-01-' + x[1], dueOn: '2027-01-' + x[1] }, 'p_ops', s).id; });
  S.addDependency(id.C, id.Z); S.addDependency(id.B, id.C); S.addDependency(id.A, id.B);
  S.deleteTask(id.B);
  S.addDependency(id.C, id.A);
  ok(S.restoreTrash(S.db.trash[S.db.trash.length - 1].id).ok);
  ok(!S.task(id.A).dependsOn.length, 'เส้นเดิมที่ทำให้วนไม่กลับมา');
  S.updateTask(id.Z, { startOn: '2027-01-06', dueOn: '2027-01-06' });
  S.autoSchedule(id.Z, 2, { mode: 'consume' });
  ok(S.task(id.B).dueOn < '2027-01-20');
  S.task(id.A).dependsOn.push({ id: id.B, type: 'FS' });          // ลำดับวนที่มาจากการรวมข้อมูล
  S.reindex();
  S.updateTask(id.Z, { startOn: '2027-01-12', dueOn: '2027-01-12' });
  S.autoSchedule(id.Z, 6, { mode: 'consume' });
  ok(S.task(id.A).dueOn < '2027-02-01' && S.task(id.B).dueOn < '2027-02-01', S.task(id.A).dueOn);
});

/** หลายคนซิงก์กับไฟล์กลางสลับกันไปมา (แต่ละคนมีรุ่นที่ส่งครั้งล่าสุดของตัวเอง) */
function crew(n) {
  var server = S.snapshotJSON(), c = [];
  for (var i = 0; i < n; i++) c.push({ base: server, doc: server });
  function load(x) { S.setRemoteSave(null); S.replaceDb(JSON.parse(x)); }
  function wait() { var t0 = Date.now(); while (Date.now() === t0) { /* ให้เวลาของคนถัดไปมากกว่าเสมอ */ } }
  return {
    edit: function (k, fn) { load(c[k].doc); S.setRemoteSave(function () {}); var r = fn(); c[k].doc = S.snapshotJSON(); S.setRemoteSave(null); wait(); return r; },
    sync: function (k) {
      load(c[k].doc);
      if (c[k].base !== server) load(JSON.stringify(S.mergeDocs(JSON.parse(c[k].base), JSON.parse(c[k].doc), JSON.parse(server))));
      server = c[k].base = c[k].doc = S.snapshotJSON();
      wait();
    }
  };
}
[false, true].forEach(function (seen) {
  test('รวมข้อมูล: ลบงานที่เพื่อนเพิ่งเขียนความเห็น' + (seen ? 'และเพิ่มงานย่อย (เห็นแล้ว' : ' (ยังไม่เห็น') + ') คนที่สามแก้งานนั้น — กลับมาครบ', function () {
    var id = S.tasksInProject('p_launch')[0].task.id, other = S.tasksInProject('p_launch')[2].task.id, w = crew(3), sub;
    w.edit(0, function () { S.addComment(id, 'ตกลงราคา 120'); if (seen) sub = S.createTask({ name: 'ขั้นถัดไป', parentId: id }).id; }); w.sync(0);
    if (seen) w.sync(1);
    w.edit(1, function () { S.deleteTask(id); }); w.sync(1);
    w.edit(2, function () { S.updateTask(id, { name: 'ชื่อใหม่' }); }); w.sync(2);
    w.edit(1, function () { S.updateTask(other, { name: 'งานอื่น' }); }); w.sync(1);
    w.sync(0); w.sync(2);
    eq(S.task(id).name, 'ชื่อใหม่');
    ok(S.db.stories.some(function (s) { return s.taskId === id && s.text === 'ตกลงราคา 120'; }), 'ความเห็นอยู่กับงาน');
    if (seen) ok(S.task(sub) && S.task(sub).parentId === id, 'งานย่อยอยู่กับงาน');
  });
});

test('รวมข้อมูล: กู้งานหรือโปรเจกต์คืน ระหว่างที่เพื่อนเพิ่งเขียนความเห็นหรือเพิ่มงานในนั้น — ของเพื่อนกลับมาด้วย', function () {
  var id = S.tasksInProject('p_launch')[0].task.id, w = crew(2), old, neu;
  w.edit(0, function () { old = S.addComment(id, 'ความเห็นเก่า').id; }); w.sync(0); w.sync(1);
  w.edit(1, function () { S.deleteTask(id); }); w.sync(1);
  w.edit(0, function () { S.addComment(id, 'ความเห็นของเพื่อน'); }); w.sync(0);
  ok(!S.task(id), 'งานอยู่ในถังขยะ');
  w.edit(1, function () { ok(S.restoreTrash(S.db.trash[S.db.trash.length - 1].id).ok); S.deleteComment(old); }); w.sync(1); w.sync(0);
  ok(S.task(id));
  ok(S.db.stories.some(function (s) { return s.taskId === id && s.text === 'ความเห็นของเพื่อน'; }), 'ความเห็นของเพื่อนอยู่');
  ok(!S.db.stories.some(function (s) { return s.id === old; }), 'ความเห็นที่ลบหลังกู้คืนไม่กลับมา');

  w.edit(1, function () { S.deleteProject('p_ops'); }); w.sync(1);
  w.edit(0, function () { neu = S.createTask({ name: 'งานของเพื่อน' }, 'p_ops', sec0('p_ops')).id; }); w.sync(0);
  ok(!S.task(neu), 'อยู่ในถังขยะพร้อมโปรเจกต์');
  w.edit(1, function () { ok(S.restoreTrash(S.db.trash.filter(function (x) { return x.kind === 'project'; })[0].id).ok); }); w.sync(1); w.sync(0);
  ok(S.project('p_ops') && S.task(neu), 'งานของเพื่อนกลับมา');
  eq(homes(neu), 1);
});

test('รวมข้อมูล: งานถูกลบถาวร ระหว่างที่อีกคนเขียนความเห็น — ไม่เหลือความเห็นค้างในไฟล์ที่ไม่มีงาน', function () {
  var id = S.tasksInProject('p_launch')[0].task.id;
  twoPeople(null, function () { S.deleteTask(id); S.purgeTrash(S.db.trash[S.db.trash.length - 1].id); }, function () { S.addComment(id, 'ความเห็น'); });
  ok(!S.task(id));
  eq(S.db.stories.filter(function (s) { return s.taskId === id; }).length, 0);
});

test('รวมข้อมูล: สองคนเขียนบรีฟโปรเจกต์พร้อมกัน — ชุดที่ไม่ได้ใช้เก็บเป็นหน้าส่วนตัวของคนเขียน และแจ้งคนนั้นคนเดียว', function () {
  var me = S.db.currentUserId;
  twoPeople(function () { S.setBrief('p_launch', 'บรีฟเดิม'); },
    function () { S.db.currentUserId = 'u_nan'; S.db.users.filter(function (u) { return u.id === 'u_nan'; })[0].role = 'admin'; S.setBrief('p_launch', 'บรีฟของสม'); S.db.currentUserId = me; },
    function () { S.setBrief('p_launch', 'บรีฟของฉัน'); });
  eq(S.project('p_launch').brief, 'บรีฟของฉัน');
  var pg = S.db.pages.filter(function (x) { return x.body === 'บรีฟของสม'; });
  eq(pg.length, 1);
  ok(pg[0].private && pg[0].owner === 'u_nan', 'หน้าส่วนตัวของคนเขียน');
  ok(!S.canSeePage(pg[0].id), 'คนอื่นไม่เห็น');
  eq(S.db.notifications.filter(function (n) { return n.route === 'page:' + pg[0].id; }).map(function (n) { return n.userId; }).join(), 'u_nan');
});

test('รายละเอียดงานและบรีฟ: มีคนแก้ระหว่างที่พิมพ์ — ใช้ของเรา ข้อความของเขายังอ่านได้', function () {
  var id = S.tasksInProject('p_launch')[2].task.id, n0 = S.db.stories.length;
  S.updateTask(id, { notes: 'ของเขา' });
  ok(S.saveNotes(id, 'ของเรา', 'ตอนเริ่มพิมพ์'));
  eq(S.task(id).notes, 'ของเรา');
  ok(S.db.stories.some(function (s) { return s.taskId === id && s.params && s.params.v === 'ของเขา'; }), 'อยู่ในความเคลื่อนไหว');
  S.undo();
  eq(S.task(id).notes, 'ของเขา');
  n0 = S.db.stories.length;
  ok(!S.saveNotes(id, 'แก้ต่อจากของเขา', 'ของเขา'), 'ไม่มีใครแก้ระหว่างนั้น = บันทึกตามปกติ');
  eq(S.db.stories.length, n0 + 1);
  S.setBrief('p_launch', 'บรีฟของเขา');
  S.setBrief('p_launch', 'บรีฟของเรา', '');
  ok(S.db.pages.some(function (x) { return x.private && x.body === 'บรีฟของเขา'; }));
});

test('ย้อนกลับ: "อ่านทั้งหมด" และ "เก็บทั้งหมด" ย้อนแล้วรายการกลับเป็นยังไม่อ่าน', function () {
  var un = function () { return S.db.notifications.filter(function (n) { return n.userId === S.db.currentUserId && !n.read && !n.archived; }).length; };
  var n = un();
  ok(n > 0);
  ['markAllRead', 'archiveAll'].forEach(function (k) {
    S[k](S.db.currentUserId); eq(un(), 0, k);
    S.undo(); eq(un(), n, 'ย้อน ' + k);
    S.redo(); eq(un(), 0, 'ทำซ้ำ ' + k);
    S.undo();
  });
});

test('รวมข้อมูล: สองคนเพิ่มงานเดียวกันเข้าโปรเจกต์ที่มีรหัสงาน ได้คนละเลข — รหัสไม่ซ้ำ', function () {
  var f, id;
  twoPeople(function () { id = S.tasksInProject('p_launch')[2].task.id; S.addField('p_ops', { name: 'รหัส', type: 'id', prefix: 'REQ' }); f = S.project('p_ops').fields.filter(function (x) { return x.type === 'id'; })[0].id; },
    function () { S.addTaskToProject(id, 'p_ops'); S.createTask({ name: 'ของ A' }, 'p_ops', sec0('p_ops')); },
    function () { S.createTask({ name: 'ของ B' }, 'p_ops', sec0('p_ops')); S.addTaskToProject(id, 'p_ops'); });
  var seen = {}, v = S.db.fieldValues.filter(function (x) { return x.fieldId === f; });
  ok(v.length >= 3, 'มีรหัส ' + v.length);
  v.forEach(function (x) { ok(!seen[x.value], 'รหัส ' + x.value + ' ซ้ำ'); seen[x.value] = true; });
});

test('ไม่แก้เกิน: รหัสงานใหม่ตอนรวมไม่ซ้ำกับงานในถังขยะที่กู้คืนได้', function () {
  var f, y;
  twoPeople(function () { S.addField('p_ops', { name: 'รหัส', type: 'id', prefix: 'REQ' }); f = S.project('p_ops').fields.filter(function (x) { return x.type === 'id'; })[0].id; },
    function () { S.createTask({ name: 'X' }, 'p_ops', sec0('p_ops')); y = S.createTask({ name: 'Y' }, 'p_ops', sec0('p_ops')).id; S.deleteTask(y); },
    function () { S.createTask({ name: 'Z' }, 'p_ops', sec0('p_ops')); });
  ok(S.restoreTrash(S.db.trash[S.db.trash.length - 1].id).ok && S.task(y));
  var seen = {};
  S.db.fieldValues.forEach(function (v) { if (v.fieldId === f) { ok(!seen[v.value], 'รหัส ' + v.value + ' ซ้ำ'); seen[v.value] = true; } });
});

test('ไม่แก้เกิน: พิมพ์พร้อมกันหลายรอบ แจ้งคนละครั้ง และเก็บข้อความรุ่นล่าสุดไว้ไม่กองเป็นสิบ', function () {
  var id = S.tasksInProject('p_launch')[2].task.id, a = 'ของ A ' + 'ก'.repeat(200), b = 'ของ B ' + 'ข'.repeat(200), n0 = S.db.notifications.length;
  for (var i = 0; i < 6; i++) {
    a += ' คำ' + i; b += ' word' + i;
    twoPeople(null, function () { S.updateTask(id, { notes: a }); }, function () { S.updateTask(id, { notes: b }); });
  }
  var kept = S.db.stories.filter(function (s) { return s.taskId === id && /ข้อความชุดนี้ไม่ได้ถูกใช้/.test(s.text); });
  ok(kept.length >= 1 && kept.length <= 2, 'เก็บไว้ ' + kept.length + ' ชุด');
  ok(kept.some(function (s) { return s.params.v === a; }), 'รุ่นล่าสุดของ A อ่านได้ครบ');
  ok(S.db.notifications.length - n0 <= 4, 'แจ้งเตือนใหม่ ' + (S.db.notifications.length - n0));
});

test('ไม่แก้เกิน: รอบถัดไปที่คนเพิ่มงานย่อยแล้วไม่ถูกตัดทิ้ง (งานซ้ำดีกว่างานหาย)', function () {
  var id;
  twoPeople(function () { id = S.createTask({ name: 'รายสัปดาห์', dueOn: '2027-01-04', recur: { freq: 'weekly', interval: 1 } }, 'p_ops', sec0('p_ops')).id; },
    function () { S.updateTask(id, { completed: true }); },
    function () {
      S.updateTask(id, { completed: true });
      var n = S.db.tasks.filter(function (t) { return t.name === 'รายสัปดาห์' && !t.completed; })[0];
      S.createTask({ name: 'งานย่อยที่เพิ่มเอง', parentId: n.id });
    });
  ok(S.db.tasks.some(function (t) { return t.name === 'งานย่อยที่เพิ่มเอง'; }));
});

test('รวมข้อมูล: สองคนสร้างงานพร้อมกันในโปรเจกต์ที่มีรหัสงาน — รหัสไม่ซ้ำ', function () {
  var f;
  twoPeople(function () { S.addField('p_ops', { name: 'รหัส', type: 'id', prefix: 'REQ' }); f = S.project('p_ops').fields.filter(function (x) { return x.type === 'id'; })[0].id; },
    function () { S.createTask({ name: 'ของ A' }, 'p_ops', sec0('p_ops')); },
    function () { S.createTask({ name: 'ของ B' }, 'p_ops', sec0('p_ops')); });
  var v = S.db.fieldValues.filter(function (x) { return x.fieldId === f; }).map(function (x) { return x.value; }), seen = {};
  v.forEach(function (n) { ok(!seen[n], 'รหัส ' + n + ' ซ้ำ'); seen[n] = true; });
});

test('รวมข้อมูล: คนหนึ่งเลื่อนกำหนดส่ง อีกคนเลื่อนวันเริ่ม — วันเริ่มไม่เลยกำหนดส่ง', function () {
  var id;
  twoPeople(function () { id = S.createTask({ name: 'ช่วง', startOn: '2027-01-05', dueOn: '2027-01-20' }, 'p_ops', sec0('p_ops')).id; },
    function () { S.updateTask(id, { dueOn: '2027-01-08' }); },
    function () { S.updateTask(id, { startOn: '2027-01-15' }); });
  eq([S.task(id).startOn, S.task(id).dueOn], ['2027-01-08', '2027-01-08']);
});

test('ตั้งกำหนดส่งหลายงานพร้อมกันเป็นวันก่อนวันเริ่ม — วันเริ่มเลื่อนตาม', function () {
  var id = S.createTask({ name: 'ช่วง', startOn: '2027-01-10', dueOn: '2027-01-20' }, 'p_ops', sec0('p_ops')).id;
  S.bulkUpdate([id], { dueOn: '2027-01-05' });
  eq([S.task(id).startOn, S.task(id).dueOn], ['2027-01-05', '2027-01-05']);
  S.updateTask(id, { startOn: '2027-01-09' });
  eq([S.task(id).startOn, S.task(id).dueOn], ['2027-01-09', '2027-01-09']);
});

test('ย้อนกลับ: ย้อนชื่องานไม่ลบข้อความในหน้า ชื่อโปรเจกต์ และการเก็บเข้าคลังที่ทำทีหลัง', function () {
  var pg = S.createPage('p_launch', { title: 'บันทึก', body: 'วาระ' }).id, id = S.tasksInProject('p_launch')[2].task.id;
  var was = S.task(id).name;
  S.updateTask(id, { name: 'ชื่อผิด' });
  S.savePage(pg, { body: 'วาระ\nมติประชุม' });
  S.undo();
  eq(S.task(id).name, was);
  eq(S.pageLoc(pg).page.body, 'วาระ\nมติประชุม');
  S.updateTask(id, { name: 'ชื่อผิด' });
  S.updateProject('p_launch', { name: 'ชื่อโปรเจกต์ใหม่' });
  S.archiveProject('p_launch', true);
  S.undo();
  eq([S.project('p_launch').archived, S.project('p_launch').name], [false, 'ชื่อโปรเจกต์ใหม่'], 'ย้อนทีละขั้น');
  S.undo();
  ok(S.project('p_launch').name !== 'ชื่อโปรเจกต์ใหม่');
  eq(S.task(id).name, 'ชื่อผิด');
});

test('สิทธิ์: บุคคลภายนอกไม่เห็น ไม่แก้ และไม่ลบหน้าขององค์กร เห็นเฉพาะหน้าที่ตัวเองสร้าง', function () {
  var pg = S.createPage(null, { title: 'นโยบาย', body: 'ภายใน' });
  var me = S.db.currentUserId, other = S.db.users.filter(function (u) { return u.id !== me; })[0].id;
  S.pageLoc(pg.id).page.owner = other;
  ok(S.canSeePage(pg.id) && S.myPages().length > 0, 'คนในองค์กรเห็น');
  asRole('guest');
  eq([S.canSeePage(pg.id), S.canEditPage(pg.id), S.myPages().length], [false, false, 0]);
  S.pageLoc(pg.id).page.owner = me;
  eq(S.canSeePage(pg.id), true);
});

test('สิทธิ์: ผู้ชมโปรเจกต์ปิดเอางานไปใส่โปรเจกต์ที่เปิดไม่ได้ และผู้ชมล้างสถานะพอร์ตโฟลิโอไม่ได้', function () {
  var me = S.db.currentUserId, other = S.db.users.filter(function (u) { return u.id !== me; })[0].id;
  var id = S.createTask({ name: 'งานลับ' }, 'p_launch', sec0('p_launch')).id;
  var t = S.task(id);
  t.createdBy = other; t.assigneeId = other; t.followers = [other];
  S.project('p_launch').visibility = 'private';
  S.project('p_launch').owner = other;
  S.db.projectMembers = [{ projectId: 'p_launch', userId: other, access: 'admin' }, { projectId: 'p_launch', userId: me, access: 'view' }];
  demote(other);
  ok(S.canSeeTask(id), 'ผู้ชมเห็นงาน');
  S.addTaskToProject(id, 'p_ops');
  eq(S.bulkAddToProject([id], 'p_ops'), 0, 'ไม่นับงานที่เพิ่มไม่ได้');
  eq(homes(id), 1);
  var pf = S.portfolios()[0];
  pf.status = { state: 'on', text: '', by: other, at: '2026-12-01' };
  asRole('viewer');
  S.updatePortfolio(pf.id, { status: null });
  ok(S.portfolio(pf.id).status, 'สถานะยังอยู่');
});

test('ส่งขึ้น: ลบโปรเจกต์ที่มีงานเกือบทั้งหมดส่งได้ แต่ข้อมูลที่หดไปเฉย ๆ ยังถูกกัน', function () {
  var p = S.createProject({ name: 'ใหญ่' }), s = S.project(p.id).sections[0].id;
  for (var i = 0; i < 400; i++) S.createTask({ name: 'ง' + i }, p.id, s);
  var base = S.snapshotJSON();
  var cut = JSON.parse(base);
  cut.tasks = cut.tasks.slice(0, 5);
  var shrink = function (r) { return (r.errors || r || []).some(function (x) { return /^shrink:tasks/.test(x); }); };
  ok(shrink(S.validateUpload(JSON.stringify(cut), base)), 'หายเฉย ๆ = กัน');
  S.deleteProject(p.id);
  ok(!shrink(S.validateUpload(S.snapshotJSON(), base)), 'คนลบเอง = ส่งได้');
});

test('แกนต์: งานที่รอสองสาย สายสั้นมาถึงก่อน — ทุกงานที่ตามหลังไม่ทับกัน', function () {
  var s = sec0('p_ops'), T = {};
  var mk = function (k, a, b, deps) {
    T[k] = S.createTask({ name: k, startOn: '2027-01-' + a, dueOn: '2027-01-' + b }, 'p_ops', s).id;
    deps.forEach(function (d) { S.addDependency(T[k], T[d]); });
  };
  mk('A', '01', '02', []); mk('B', '03', '03', ['A']); mk('X', '03', '04', ['A']); mk('Y', '05', '06', ['X']);
  mk('D', '07', '08', ['B', 'Y']); mk('E', '09', '10', ['D']);
  S.updateTask(T.A, { dueOn: '2027-01-06' });
  S.autoSchedule(T.A, 4, { mode: 'consume' });
  Object.keys(T).forEach(function (k) {
    S.task(T[k]).dependsOn.forEach(function (d) { ok(S.task(T[k]).startOn > S.task(d.id).dueOn, k + ' เริ่ม ' + S.task(T[k]).startOn + ' ทับงานก่อนหน้า'); });
  });
});

test('เทมเพลตโปรเจกต์: ฟิลด์วันที่เลื่อนตามวันเริ่ม และเปลี่ยนตัวเลือกข้ามเสาร์-อาทิตย์แล้ววันไม่เพี้ยน', function () {
  var p = S.createProject({ name: 'ต้นแบบ' }), s = S.project(p.id).sections[0].id;
  S.addField(p.id, { name: 'วันถ่ายทำ', type: 'date' });
  var f = S.project(p.id).fields[0].id;
  var a = S.createTask({ name: 'เริ่ม', startOn: '2027-03-01', dueOn: '2027-03-05' }, p.id, s);
  S.createTask({ name: 'จบ', startOn: '2027-03-29', dueOn: '2027-03-31' }, p.id, s);
  S.setFieldValue(a.id, f, '2027-03-03');
  var use = function (id, start, skip) {
    var q = S.useProjectTemplate(id, { name: 'x', start: start, skipWeekends: skip }), l = S.tasksInProject(q.id);
    return [S.fieldValue(l[0].task.id, S.project(q.id).fields[0].id), l[1].task.dueOn];
  };
  var cal = S.saveProjectTemplate(p.id, { name: 'T', withTasks: true }).id;
  var wd = S.saveProjectTemplate(p.id, { name: 'T2', withTasks: true, skipWeekends: true }).id;
  eq(use(cal, '2027-06-01', false), ['2027-06-03', '2027-07-01']);
  eq(use(cal, '2027-03-01', true), ['2027-03-03', '2027-03-31']);
  eq(use(wd, '2027-03-01', false), ['2027-03-03', '2027-03-31']);
  eq(use(wd, '2027-03-01', true), ['2027-03-03', '2027-03-31']);
  delete S.projectTemplate(wd).data.wd;                          // เทมเพลตที่บันทึกไว้ก่อนแก้
  S.updateProjectTemplate(wd, { skipWeekends: false });
  eq(use(wd, '2027-03-01', false), ['2027-03-03', '2027-03-31']);
});

test('คัดลอกโปรเจกต์: ฟิลด์ที่ต้องกรอกชี้ฟิลด์ของสำเนา และคนคัดลอกเปิดสำเนาของโปรเจกต์ปิดได้', function () {
  S.setRequiredFields('p_launch', ['f_budget']);
  var d = S.duplicateProject('p_launch', { tasks: true });
  var b = d.fields.filter(function (f) { return f.name === S.fieldDef('f_budget').name; })[0].id;
  eq(d.requiredFields, [b]);
  var t = S.tasksInProject(d.id).filter(function (x) { return !x.task.completed && x.task.type === 'task'; })[0].task;
  S.setFieldValue(t.id, b, 999);
  S.updateTask(t.id, { completed: true });
  eq(S.task(t.id).completed, true);

  var me = S.db.currentUserId, other = S.db.users.filter(function (u) { return u.id !== me; })[0];
  S.project('p_ops').owner = other.id;
  S.project('p_ops').visibility = 'private';
  S.db.projectMembers = [{ projectId: 'p_ops', userId: me, access: 'admin' }, { projectId: 'p_ops', userId: other.id, access: 'admin' }];
  demote(other.id);
  var c = S.duplicateProject('p_ops', { tasks: false });
  eq(S.projectAccess(c.id), 'admin');
});

test('ฟิลด์ที่ต้องกรอกถูกเอาออกจากโปรเจกต์แล้ว ไม่กันการติ๊กเสร็จ', function () {
  var f = S.createLibField({ name: 'Actual Finish', type: 'text' });
  S.addLibFieldToProject('p_launch', f.id);
  S.addLibFieldToProject('p_ops', f.id);
  S.setRequiredFields('p_launch', [f.id]);
  var t = S.tasksInProject('p_launch').filter(function (x) { return !x.task.completed && x.task.type === 'task'; })[0].task;
  S.updateTask(t.id, { completed: true });
  eq(S.task(t.id).completed, false, 'ยังมีฟิลด์อยู่ = ต้องกรอก');
  S.deleteField('p_launch', f.id);
  S.updateTask(t.id, { completed: true });
  eq(S.task(t.id).completed, true);
});

test('ลบเซกชันแล้วลากการ์ด: อยู่ตรงที่วาง แม้เลขตำแหน่งในข้อมูลเก่าจะซ้ำกัน', function () {
  var p = S.createProject({ name: 'ลำดับ', sections: ['A', 'B'] }), a = S.project(p.id).sections[0].id, b = S.project(p.id).sections[1].id;
  ['a1', 'a2', 'a3'].forEach(function (n) { S.createTask({ name: n }, p.id, a); });
  ['b1', 'b2', 'b3'].forEach(function (n) { S.createTask({ name: n }, p.id, b); });
  S.deleteSection(p.id, b);
  var names = function () { return S.tasksInSection(p.id, a).map(function (x) { return x.task.name; }).join(' '); };
  var id = function (n) { return S.tasksInSection(p.id, a).filter(function (x) { return x.task.name === n; })[0].task.id; };
  eq(names(), 'a1 a2 a3 b1 b2 b3');
  S.db.memberships.forEach(function (m) { if (m.projectId === p.id) m.position = 1; });
  S.replaceDb(JSON.parse(S.snapshotJSON()));
  var l = names().split(' ');
  S.moveTask(id(l[5]), p.id, a, id(l[1]));
  eq(names(), [l[0], l[5], l[1], l[2], l[3], l[4]].join(' '));
});

test('CSV: ตัวเลขอ่านตามที่เขียน อ่านไม่แน่ใจเก็บข้อความเดิมไว้ในรายละเอียด', function () {
  var p = S.createProject({ name: 'เลข' });
  S.addField(p.id, { name: 'ราคา', type: 'number' });
  var f = S.project(p.id).fields[0].id;
  var want = { '(500)': -500, '-5': -5, '1e3': 1000, '5 m2': 5, '"1.234,50"': 1234.5, '"1,234.50"': 1234.5, '"1,234,567"': 1234567, '"12,5"': 12.5,
    '฿1000': 1000, 'THB 20': 20, '50%': 50, '1 234': 1234, '.5': 0.5, '1.234.567': 1234567, '10-20': null, '3 x 4': null, 'Q3': null, '12.05.2027': null };
  var k = Object.keys(want);
  var r = S.importTasksCsv(p.id, 'Name,ราคา\n' + k.map(function (x, i) { return 'ง' + i + ',' + x; }).join('\n'));
  var rows = S.tasksInProject(p.id);
  k.forEach(function (x, i) {
    var v = S.fieldValue(rows[i].task.id, f);
    eq(v === undefined ? null : v, want[x], x);
    if (want[x] === null) eq(rows[i].task.notes, 'ราคา: ' + x);
  });
  eq(r.kept, 4);
});

test('CSV: ตัวเลขทุกรูปแบบที่แอปแสดง ส่งออกแล้วนำเข้ากลับได้ค่าเดิม', function () {
  ['number', 'currency', 'percent', 'unit'].forEach(function (style) {
    var p = S.createProject({ name: 'รูปแบบ' });
    S.addField(p.id, { name: 'ค่า', type: 'number', format: { kind: style, decimals: 2, currency: 'THB', unit: 'm2' } });
    var f = S.project(p.id).fields[0].id, s = S.project(p.id).sections[0].id;
    [1234.5, -1234.5, 0.25, 1000000].forEach(function (v) { S.setFieldValue(S.createTask({ name: 'v' + v }, p.id, s).id, f, v); });
    var q = S.createProject({ name: 'กลับ' });
    S.addField(q.id, { name: 'ค่า', type: 'number' });
    S.importTasksCsv(q.id, S.projectCsv(p.id));
    eq(S.tasksInProject(q.id).map(function (x) { return S.fieldValue(x.task.id, S.project(q.id).fields[0].id); }), [1234.5, -1234.5, 0.25, 1000000], style);
  });
});

test('CSV: ส่งออกมีงานย่อย และลำดับก่อนหลังของงานที่ชื่อมีจุลภาคนำเข้ากลับได้', function () {
  var p = S.createProject({ name: 'ส่งออก' }), s = S.project(p.id).sections[0].id;
  var t = S.createTask({ name: 'งานหลัก' }, p.id, s), k = S.createTask({ name: 'งานย่อย', parentId: t.id });
  S.createTask({ name: 'งานย่อยชั้นสอง', parentId: k.id });
  var x = S.createTask({ name: 'ถ่ายรูป, ตัดต่อ' }, p.id, s), y = S.createTask({ name: 'ลงโพสต์' }, p.id, s);
  S.addDependency(y.id, x.id);
  S.addDependency(y.id, t.id);
  var q = S.createProject({ name: 'กลับ' }), r = S.importTasksCsv(q.id, S.projectCsv(p.id));
  eq([r.tasks, r.subtasks, r.deps], [5, 2, 2]);
  eq(S.tasksInProject(q.id).map(function (z) { return z.task.name; }), ['งานหลัก', 'ถ่ายรูป, ตัดต่อ', 'ลงโพสต์']);
  var k2 = S.subtasks(S.tasksInProject(q.id)[0].task.id)[0];
  eq([k2.name, S.subtasks(k2.id)[0].name], ['งานย่อย', 'งานย่อยชั้นสอง']);
});

test('จัดกลุ่มตามฟิลด์: งานที่ค่าถูกลบออกจากตัวเลือก หรือคนที่ถูกลบ ยังอยู่บนหน้า', function () {
  var f = S.addField('p_launch', { name: 'ช่องทาง', type: 'select', options: [{ name: 'ก', color: '#4573d2' }, { name: 'ข', color: '#4573d2' }] }).id;
  var m = S.addField('p_launch', { name: 'หลายค่า', type: 'multi', options: [{ name: 'x', color: '#4573d2' }, { name: 'y', color: '#4573d2' }] }).id;
  var ids = S.tasksInProject('p_launch').map(function (x) { return x.task.id; });
  S.setFieldValue(ids[0], f, 'ก'); S.setFieldValue(ids[1], f, 'ข');
  S.setFieldValue(ids[0], m, ['x', 'y']); S.setFieldValue(ids[1], m, ['y']);
  S.updateFieldDef(f, { options: [{ name: 'ก', color: '#4573d2' }] });
  S.updateFieldDef(m, { options: [{ name: 'x', color: '#4573d2' }] });
  var items = S.tasksInProject('p_launch');
  [f, m].forEach(function (id) {
    var seen = {};
    S.groupItems('p_launch', items, 'field:' + id).forEach(function (g) { g.items.forEach(function (x) { seen[x.task.id] = (seen[x.task.id] || 0) + 1; }); });
    eq(ids.filter(function (t) { return !seen[t]; }), [], 'ไม่มีงานหาย');
  });
  eq(S.groupItems('p_launch', items, 'field:' + f).map(function (g) { return g.label; }).slice(0, 2), ['ก', 'ข']);
  S.task(ids[2]).assigneeId = 'u_gone';
  ok(S.groupItems('p_launch', items, 'assignee').some(function (g) { return g.items.some(function (x) { return x.task.id === ids[2]; }); }));
});

test('พิมพ์เร็ว: วันอาทิตย์หน้า ปีสองหลัก และ "ทุกวัน…" ไม่ทิ้งเศษคำไว้ในชื่องาน', function () {
  var q = function (s) { return S.quickAdd(s, 'p_launch'); }, dow = function (d) { return new Date(d + 'T00:00:00').getDay(); };
  var sun = q('ส่งงาน วันอาทิตย์หน้า');
  eq([sun.name, dow(sun.dueOn)], ['ส่งงาน', 0]);
  ok(sun.dueOn >= q('ส่งงาน วันจันทร์หน้า').dueOn, 'อาทิตย์ท้ายสัปดาห์เดียวกับจันทร์หน้า');
  eq(q('ส่งงาน อาทิตย์หน้า'), { name: 'ส่งงาน', dueOn: S.addDays(S.today(), 7) });
  eq(q('ประชุมทีม ทุกวันจันทร์'), { name: 'ประชุมทีม ทุกวันจันทร์' });
  eq(q('ทุกวันนี้ทำอะไรอยู่'), { name: 'ทุกวันนี้ทำอะไรอยู่' });
  var y = new Date().getFullYear() + 1, yy = String(y + 543).slice(-2);
  eq(q('ส่งแบบ 5 ม.ค. ' + yy), { name: 'ส่งแบบ', dueOn: y + '-01-05' });
  eq(q('ส่งแบบ 5/1/' + yy), { name: 'ส่งแบบ', dueOn: y + '-01-05' });
  eq(q('สั่งของ 5 ม.ค. ' + yy + ' ชิ้น').name, 'สั่งของ ' + yy + ' ชิ้น');
});

test('คัดลอกงาน: งานย่อยที่รองานย่อยอีกชิ้น สำเนารอสำเนาด้วยกัน งานนอกชุดยังชี้งานเดิม', function () {
  var s = sec0('p_launch'), out = S.createTask({ name: 'นอกชุด' }, 'p_launch', s).id, a = S.createTask({ name: 'แม่' }, 'p_launch', s).id;
  var k1 = S.createTask({ name: 'ก', parentId: a }).id, k2 = S.createTask({ name: 'ข', parentId: a }).id;
  S.addDependency(k2, k1);
  S.addDependency(k2, out);
  var c = S.duplicateTask(a, {}), ks = S.subtasks(c.id), by = function (n) { return ks.filter(function (t) { return t.name === n; })[0]; };
  eq(by('ข').dependsOn.map(function (d) { return d.id; }), [by('ก').id, out]);
  eq(S.task(k2).dependsOn.map(function (d) { return d.id; }), [k1, out], 'ต้นฉบับไม่เปลี่ยน');
});

test('ย้อนกลับ: สมุดโน้ตที่พิมพ์ทีหลังไม่หาย และรู้ว่าจุดย้อนกลับเปลี่ยนไปแล้ว', function () {
  var id = S.createTask({ name: 'งาน' }, 'p_launch', sec0('p_launch')).id, m0 = S.undoMark();
  S.setNotepad('จดไว้');
  eq(S.undoMark(), m0, 'จดโน้ตไม่ใช่จุดย้อนกลับ');
  S.undo();
  eq([S.task(id), S.personalOf().notepad], [null, 'จดไว้']);
  S.updateTask(S.tasksInProject('p_launch')[0].task.id, { name: 'ชื่อใหม่' });
  ok(S.undoMark() !== m0);
});

test('โหลดข้อมูล: รายการที่ผิดชนิดหรือวันที่ไม่มีจริงรายการเดียว ไม่ทำให้เปิดแอปไม่ได้ทั้งทีม', function () {
  var good = S.snapshotJSON();
  [function (d) { d.tasks[0].followers = 5; }, function (d) { d.tasks[0].dependsOn = 'x'; }, function (d) { d.projects[0].fields = [null, 3]; },
   function (d) { d.projects[0].automations = { a: 1 }; }, function (d) { d.tasks.push(null); }, function (d) { d.memberships = 'x'; },
   function (d) { d.tasks[0].startOn = '2027-99-99'; d.tasks[0].dueOn = 'x'; }].forEach(function (hurt, i) {
    var d = JSON.parse(good);
    hurt(d);
    S.replaceDb(d);
    ok(S.db.tasks.length > 0 && S.project('p_launch'), 'กรณี ' + i);
    eq(S.taskDays({ startOn: '2027-99-99', dueOn: 'x' }), [], 'กรณี ' + i);
  });
});

test('CSV: คำไทยของความสำคัญ/ชนิดงาน วันที่แบบเขียนชื่อเดือนหรือปีสองหลัก อ่านได้ ค่าที่ใช้ไม่ได้เก็บไว้ในรายละเอียด', function () {
  var cy = new Date().getFullYear() + 1, be = cy + 543, y2 = function (y) { return String(y).slice(-2); };
  var rows = [['ก', '6 ม.ค. ' + be, '13 มกราคม พ.ศ. ' + be, 'ด่วน', 'หมุดหมาย', '', ''], ['ข', '07/01/' + y2(cy), '14/1/' + y2(be), 'ปานกลาง', '', '', ''],
    ['ค', '6-Jan-' + y2(cy), 'January 9, ' + cy, 'สูง', '', '', ''], ['ง', '5/1/' + be + ' 14:30', '๖ ม.ค. ' + be, 'high', 'milestone', '', ''],
    ['จ', cy + '-01-20', cy + '-01-10', 'ต่ำ', '', 'ไม่มีคนนี้', 'โน้ตเดิม'], ['ฉ', '31/02/' + cy, 'กลางเดือนหน้า', 'สำคัญสุด ๆ', '', '', '']];
  var csv = [['ชื่องาน', 'เริ่ม', 'ส่ง', 'สำคัญ', 'ชนิด', 'ใคร', 'โน้ต']].concat(rows).map(function (r) { return r.map(function (c) { return '"' + c + '"'; }).join(','); }).join('\n');
  var res = S.importTasksCsvMapped('p_launch', csv, ['name', 'start', 'due', 'priority', 'type', 'assignee', 'notes']);
  var d = function (n) { return cy + '-01-' + n; };
  eq(res.ids.map(function (id) { var t = S.task(id); return [t.name, t.startOn, t.dueOn, t.priority, t.type, t.notes]; }), [
    ['ก', d('06'), d('13'), 'urgent', 'milestone', ''], ['ข', d('07'), d('14'), 'medium', 'task', ''], ['ค', d('06'), d('09'), 'high', 'task', ''],
    ['ง', d('05'), d('06'), 'high', 'milestone', ''],
    ['จ', d('10'), d('10'), 'low', 'task', 'โน้ตเดิม\n\nใคร: ไม่มีคนนี้\nเริ่ม: ' + d('20')],
    ['ฉ', null, null, 'none', 'task', 'สำคัญ: สำคัญสุด ๆ\nเริ่ม: 31/02/' + cy + '\nส่ง: กลางเดือนหน้า']]);
  eq(res.kept, 5);
});

test('พอร์ตโฟลิโอ: ขอรายงานสถานะ — แจ้งเตือนพาไปแท็บภาพรวม และไม่มีชื่อคนส่งซ้ำในข้อความ', function () {
  var pf = S.createPortfolio({ name: 'พอร์ต' }), p = S.project('p_launch');
  S.addToPortfolio(pf.id, 'p_launch');
  p.owner = 'u_nan'; p.status = null; p.statusLog = [];
  eq(S.pfRequestStatus(pf.id), 1);
  var n = S.db.notifications.filter(function (x) { return x.kind === 'status' && x.userId === 'u_nan'; }).pop();
  eq([n.route, n.projectId, n.key, n.params], ['p-overview', 'p_launch', 'ขอรายงานสถานะโปรเจกต์ {p}', { p: p.name }]);
});

test('งานของฉัน: ตัวกรองจากชิปหน้าแรกใช้ชั่วคราว ไม่ทับที่บันทึกไว้ ที่เลือกเองต่อจากนั้นยังจำ', function () {
  S.mtPeek(null);
  S.mtSetView({ show: 'open', due: 'any', project: 'p_ops', appr: '' });
  S.mtPeek({ show: 'done', due: 'any', project: '', appr: '' });
  eq([S.mtView().show, S.mtView().project], ['done', '']);
  eq(S.mtGroups().every(function (g) { return g.items.every(function (t) { return t.completed; }); }), true);
  eq([S.personalOf().mt.view.show, S.personalOf().mt.view.project], ['open', 'p_ops'], 'ที่บันทึกไว้ไม่เปลี่ยน');
  S.mtSetView({ due: 'week' });
  eq([S.mtView().show, S.mtView().due], ['done', 'week']);
  S.mtPeek(null);
  eq([S.mtView().show, S.mtView().due, S.mtView().project], ['open', 'week', 'p_ops']);
});

test('วันที่: งานที่ทำก่อน 7 โมงเช้าเวลาไทยเป็นของวันนั้น ไม่ใช่เมื่อวาน', function () {
  var env = typeof process !== 'undefined' && process.env, old = env && env.TZ;
  if (env) env.TZ = 'Asia/Bangkok';                    // เครื่อง CI ใช้เวลา UTC ซึ่งไม่เจอบั๊กนี้
  try {
    var at = new Date(2027, 0, 5, 0, 30).toISOString(), t = S.tasksInProject('p_launch')[0].task;
    t.createdAt = t.completedAt = at;
    eq([S.dayOf(at), S.dayOf('2027-01-05'), S.dayOf(null), S.dayOf('ไม่ใช่เวลาเลยสักนิด').length], ['2027-01-05', '2027-01-05', '', 10]);
    eq([S.taskValue(t, 'created'), S.taskValue(t, 'completedOn')], ['2027-01-05', '2027-01-05']);
  } finally { if (env) { if (old == null) delete env.TZ; else env.TZ = old; } }
});

if (typeof require === 'function' && typeof __dirname !== 'undefined') {
  test('ภาษาอังกฤษ: ป้าย "ย้อนกลับแล้ว: …" ทุกอันมีคำแปล', function () {
    var fs = require('fs'), dir = require('path').resolve(__dirname, '../../app'), miss = [];
    I18N.setLang('en');
    try {
      fs.readdirSync(dir).filter(function (f) { return /\.js$/.test(f) && f !== 'i18n.js'; }).forEach(function (f) {
        var src = fs.readFileSync(dir + '/' + f, 'utf8'), re = /\b(?:snapshot|batch|quietBatch)\(\s*([^;{]*?)(?:,|\))/g, m;
        while ((m = re.exec(src))) (m[1].match(/'(?:[^'\\]|\\.)*[ก-๙](?:[^'\\]|\\.)*'/g) || []).forEach(function (q) {
          var s = q.slice(1, -1);
          if (I18N.t(s) === s) miss.push(f + ': ' + s);
        });
      });
    } finally { I18N.setLang('th'); }
    eq(miss, []);
  });
}
