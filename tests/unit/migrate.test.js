/* migrate(): ไฟล์ข้อมูลรุ่นเก่า (ขาดฟิลด์ใหม่ ๆ) ต้องโหลดได้และถูกเติมค่าเริ่มต้นครบ
 * ทำ fixture โดยเอา seed() มาแล้วถอดฟิลด์ที่เพิ่มทีหลังออก (replaceDb ผ่าน migrate เหมือนตอนโหลดจริง) */

function oldSchemaDoc() {
  var d = JSON.parse(S.snapshotJSON());
  d.version = 1;                       // รุ่นแรก ๆ (ยังไม่มี settings) — ผ่านทางเดินเติมค่าของ migrate ทุกขั้น
  ['portfolios', 'taskTemplates', 'audit', 'settings', 'teams', 'goals', 'pages', 'personal', 'timeEntries'].forEach(function (k) { delete d[k]; });
  d.projects.forEach(function (p) {
    ['automations', 'autoRuns', 'savedViews', 'statusLog', 'status', 'members', 'views', 'embeds', 'visibility'].forEach(function (k) { delete p[k]; });
  });
  d.tasks.forEach(function (t) {
    ['dependsOn', 'followers', 'attachments', 'type', 'recur', 'approvers', 'likes'].forEach(function (k) { delete t[k]; });
  });
  d.users.forEach(function (u) { delete u.role; delete u.active; });
  return d;
}

test('migrate: ฐานข้อมูลรุ่นเก่าโหลดได้ ไม่สูญเสียงาน/โปรเจกต์/ผู้ใช้', function () {
  var cur = JSON.parse(S.snapshotJSON());
  var old = oldSchemaDoc();
  S.replaceDb(old);
  eq(S.db.tasks.length, cur.tasks.length);
  eq(S.db.projects.length, cur.projects.length);
  eq(S.db.users.length, cur.users.length);
  eq(S.db.tasks.map(function (t) { return t.name; }).sort(), cur.tasks.map(function (t) { return t.name; }).sort());
});

test('migrate: เติมฟิลด์ใหม่ครบ (เวอร์ชัน การตั้งค่า ฟิลด์ของงาน/โปรเจกต์)', function () {
  var curVersion = JSON.parse(S.snapshotJSON()).version;
  S.replaceDb(oldSchemaDoc());
  var db = S.db;
  eq(db.version, curVersion);
  ok(db.settings && typeof db.settings === 'object', 'settings');
  ok(Array.isArray(db.portfolios), 'portfolios');
  ok(Array.isArray(db.taskTemplates), 'taskTemplates');
  ok(Array.isArray(db.audit), 'audit');
  db.tasks.forEach(function (t) {
    ok(Array.isArray(t.dependsOn), 'dependsOn ของ ' + t.name);
    ok(Array.isArray(t.tags), 'tags ของ ' + t.name);
    ok(Array.isArray(t.followers), 'followers ของ ' + t.name);
    ok(typeof t.type === 'string' && t.type, 'type ของ ' + t.name);
  });
  db.projects.forEach(function (p) {
    ok(Array.isArray(p.automations), 'automations ของ ' + p.name);
    ok(Array.isArray(p.sections) && p.sections.length > 0, 'sections ของ ' + p.name);
    ok(Array.isArray(p.fields), 'fields ของ ' + p.name);
  });
  db.users.forEach(function (u) { ok(['admin', 'member', 'guest', 'viewer'].indexOf(S.role(u.id)) >= 0, 'role ของ ' + u.name); });
});

test('migrate: ผลลัพธ์เสถียร — โหลดซ้ำแล้วไม่เปลี่ยน (idempotent)', function () {
  S.replaceDb(oldSchemaDoc());
  var once = S.snapshotJSON();
  S.replaceDb(JSON.parse(once));
  eq(S.snapshotJSON() === once, true);
});

test('migrate: งานเดิมยังแสดงในโปรเจกต์เดิม (memberships ไม่หาย)', function () {
  var before = S.tasksInProject('p_launch').length;
  ok(before > 0);
  S.replaceDb(oldSchemaDoc());
  eq(S.tasksInProject('p_launch').length, before);
});

test('migrate: ข้อมูลว่าง/พังเข้ามา = ใช้ข้อมูลตั้งต้น ไม่ throw', function () {
  S.replaceDb({});
  ok(S.db.projects.length >= 1, 'ต้องกลับเป็นข้อมูลตั้งต้น');
  S.replaceDb(null);
  ok(S.db.tasks.length >= 1);
});
