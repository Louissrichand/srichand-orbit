/* แถบแท็บของแอป (app/tabs.js) — โมเดลล้วน: เปิด/ปิด/สลับลำดับ/จำในเครื่อง/เพดาน/ชื่อจากเส้นทาง */
(function () {
  var T = window.OrbitTabs.model;

  function memStore() {
    var d = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null; },
      setItem: function (k, v) { d[k] = String(v); },
      raw: d
    };
  }
  function hashes(m) { return m.tabs.map(function (t) { return t.hash; }); }
  function activeHash(m) { return T.active(m).hash; }

  test('แท็บ: เริ่มด้วยแท็บหน้าแรกหนึ่งแท็บ · + เปิดท้ายสุดแล้วสลับไป', function () {
    var m = T.fresh();
    eq(hashes(m), ['#/home']);
    T.record(m, '#/mytasks');
    var t = T.open(m, '#/inbox', { at: 'end' });
    eq(hashes(m), ['#/mytasks', '#/inbox']);
    eq(m.active, t.id);
  });

  test('แท็บ: เปิดเบื้องหลัง (Ctrl+คลิก) ไม่สลับ และเรียงต่อจากแท็บที่เปิดอยู่ตามลำดับที่เปิด', function () {
    var m = T.fresh('#/home');
    T.open(m, '#/projects', { at: 'end' });              // [home, projects*]
    T.activate(m, m.tabs[0].id);                        // กลับมาหน้าแรก
    var a = T.open(m, '#/project/p_a', { background: true });
    var b = T.open(m, '#/project/p_b', { background: true });
    eq(hashes(m), ['#/home', '#/project/p_a', '#/project/p_b', '#/projects']);
    eq(activeHash(m), '#/home');
    ok(a && b);
  });

  test('แท็บ: เปลี่ยนหน้าในแอป = เปลี่ยนหน้าของแท็บที่เปิดอยู่เท่านั้น', function () {
    var m = T.fresh('#/home');
    T.open(m, '#/inbox', { at: 'end', background: true });
    eq(T.record(m, '#/project/p_x/list'), true);
    eq(hashes(m), ['#/project/p_x/list', '#/inbox']);
    eq(T.record(m, '#/project/p_x/list'), false, 'หน้าเดิมไม่ต้องบันทึกซ้ำ');
    eq(T.record(m, '#code=abc&state=xyz'), false, 'ผลล็อกอิน Microsoft ใน hash ไม่ใช่หน้า');
    eq(T.record(m, 'javascript:alert(1)'), false);
  });

  test('แท็บ: ปิดแท็บที่เปิดอยู่ไปแท็บทางขวา (ไม่มีก็ทางซ้าย) · ปิดแท็บสุดท้ายเหลือหน้าแรก', function () {
    var m = T.fresh('#/a1');
    T.open(m, '#/a2', { at: 'end' });
    T.open(m, '#/a3', { at: 'end' });
    T.activate(m, m.tabs[1].id);
    T.close(m, m.active);
    eq(activeHash(m), '#/a3');
    T.close(m, m.active);
    eq(activeHash(m), '#/a1');
    T.close(m, m.active);
    eq(hashes(m), ['#/home']);
    eq(m.tabs.length, 1);
  });

  test('แท็บ: ปิดแท็บที่ไม่ได้เปิดอยู่ แท็บที่เปิดไม่เปลี่ยน', function () {
    var m = T.fresh('#/a1');
    T.open(m, '#/a2', { at: 'end' });
    var keep = m.active;
    T.close(m, m.tabs[0].id);
    eq(m.active, keep);
    eq(hashes(m), ['#/a2']);
  });

  test('แท็บ: ปิดแท็บอื่น / ปิดแท็บทางขวา / ทำซ้ำแท็บ', function () {
    var m = T.fresh('#/a1');
    ['#/a2', '#/a3', '#/a4'].forEach(function (h) { T.open(m, h, { at: 'end' }); });
    T.closeRight(m, m.tabs[1].id);                      // แท็บที่เปิดอยู่ (a4) ถูกปิด → ไปแท็บที่กด
    eq(hashes(m), ['#/a1', '#/a2']);
    eq(activeHash(m), '#/a2');
    var d = T.duplicate(m, m.tabs[0].id);
    eq(hashes(m), ['#/a1', '#/a1', '#/a2']);
    eq(m.active, d.id);
    T.closeOthers(m, m.tabs[2].id);
    eq(hashes(m), ['#/a2']);
    eq(activeHash(m), '#/a2');
  });

  test('แท็บ: ลากสลับลำดับ', function () {
    var m = T.fresh('#/a1');
    ['#/a2', '#/a3'].forEach(function (h) { T.open(m, h, { at: 'end' }); });
    eq(T.move(m, m.tabs[2].id, 0), true);
    eq(hashes(m), ['#/a3', '#/a1', '#/a2']);
    T.move(m, m.tabs[0].id, 99);                        // เกินขอบ = ท้ายสุด
    eq(hashes(m), ['#/a1', '#/a2', '#/a3']);
    eq(activeHash(m), '#/a3', 'ย้ายแล้วแท็บที่เปิดอยู่ไม่เปลี่ยน');
  });

  test('แท็บ: เพดาน ' + T.MAX + ' แท็บ — เปิด/ทำซ้ำเพิ่มไม่ได้', function () {
    var m = T.fresh('#/home');
    for (var i = 1; i < T.MAX; i++) ok(T.open(m, '#/search/q' + i, { at: 'end' }));
    eq(m.tabs.length, T.MAX);
    eq(T.open(m, '#/inbox', { at: 'end' }), null);
    eq(T.duplicate(m, m.active), null);
    eq(m.tabs.length, T.MAX);
  });

  test('แท็บ: จำในเครื่องแยกต่อคน อ่านกลับได้ครบ ข้อมูลเสีย/เกินเพดานถูกกรอง', function () {
    var st = memStore();
    var m = T.fresh('#/inbox');
    T.open(m, '#/project/p_x/board', { at: 'end' });
    m.on = false;
    ok(T.save(st, 'u_me', m));
    var back = T.load(st, 'u_me');
    eq(hashes(back), ['#/inbox', '#/project/p_x/board']);
    eq(back.active, m.active);
    eq(back.on, false);
    eq(hashes(T.load(st, 'u_other')), ['#/home'], 'อีกคนบนเครื่องเดียวกันไม่เห็นแท็บของคนนี้');
    ok(T.load(st, 'u_other')._new && !back._new, 'ยังไม่เคยบันทึก = หน้าที่เปิดอยู่กลายเป็นแท็บแรก (ไม่เพิ่มแท็บหน้าแรกเปล่า)');
    ok(st.raw[T.storageKey('u_me')], 'ใช้คีย์ของคนนั้น');
    ok(!('orbit' in JSON.parse(st.raw[T.storageKey('u_me')])), 'เก็บเฉพาะรหัสแท็บกับ hash');

    st.setItem(T.storageKey('u_bad'), '{ไม่ใช่ JSON');
    eq(hashes(T.load(st, 'u_bad')), ['#/home']);
    var many = [];
    for (var i = 0; i < 40; i++) many.push({ id: 'tb_' + i, hash: '#/search/' + i });
    many.push({ id: 'tb_x', hash: 'javascript:alert(1)' }, { id: 'tb_0', hash: '#/inbox' }, { id: '<b>', hash: '#/inbox' });
    st.setItem(T.storageKey('u_many'), JSON.stringify({ tabs: many, active: 'nope' }));
    var mm = T.load(st, 'u_many');
    eq(mm.tabs.length, T.MAX);
    eq(mm.active, 'tb_0', 'แท็บที่เปิดหายไป = แท็บแรก');
    eq(T.load(null, 'u_me').tabs.length, 1, 'ไม่มีที่เก็บก็ไม่พัง');
    var thrower = { getItem: function () { throw new Error('blocked'); }, setItem: function () { throw new Error('blocked'); } };
    eq(T.load(thrower, 'u_me').tabs.length, 1);
    eq(T.save(thrower, 'u_me', m), false);
  });

  test('แท็บ: หาแท็บของหน้าเดียวกัน ไม่นับงานที่เปิดแผงค้างไว้', function () {
    var m = T.fresh('#/home');
    T.open(m, '#/project/p_x/list/t_1', { at: 'end' });
    T.activate(m, m.tabs[0].id);
    eq(T.pageKey('#/project/p_x/list/t_1/c_9'), '#/project/p_x/list');
    eq(T.pageKey(''), '#/home');
    eq(T.find(m, '#/project/p_x/list').hash, '#/project/p_x/list/t_1');
    eq(T.find(m, '#/project/p_y/list'), null);
  });

  test('แท็บ: ชื่อจากเส้นทาง — โปรเจกต์ + มุมมอง (แบบ Asana) · หน้าหลัก · งาน · จัดการองค์กร', function () {
    var p = S.db.projects.filter(function (x) { return !x.archived && S.projectAccess(x.id); })[0];
    var d = T.describe('#/project/' + p.id + '/list', S);
    eq(d.title, p.name + ' - รายการ');
    eq(d.color, p.color);
    ok(d.project && !d.gone);
    eq(T.describe('#/project/' + p.id + '/board/t_zzz', S).title, p.name + ' - บอร์ด', 'งานที่เปิดค้างไม่เปลี่ยนชื่อแท็บ');
    eq(T.describe('#/mytasks', S).title, 'งานของฉัน');
    eq(T.describe('#/home', S).title, 'หน้าแรก');
    eq(T.describe('', S).title, 'หน้าแรก');
    var t = S.tasksInProject(p.id)[0].task;
    eq(T.describe('#/task/' + t.id, S).title, t.name);
    eq(T.describe('#/admin/members', S, { ADMIN_TABS: [['members', 'สมาชิก', 'Members']] }).title, 'จัดการองค์กร - สมาชิก');
    eq(T.describe('#/search/' + encodeURIComponent('ใบเสนอราคา'), S).title, 'ค้นหา: ใบเสนอราคา');
  });

  test('แท็บ: เปลี่ยนชื่อโปรเจกต์แล้วชื่อแท็บเปลี่ยนตาม · โปรเจกต์ถูกลบ = ชื่อกลาง ๆ', function () {
    var p = S.db.projects.filter(function (x) { return !x.archived && S.projectAccess(x.id); })[0];
    var h = '#/project/' + p.id + '/list';
    S.updateProject(p.id, { name: 'DIRECTOR MEETING - Demo' });
    eq(T.describe(h, S).title, 'DIRECTOR MEETING - Demo - รายการ');
    S.deleteProject(p.id);
    var g = T.describe(h, S);
    eq(g.title, 'ไม่พบหน้านี้');
    ok(g.gone);
    ok(T.describe('#/project/p_nope', S).gone);
    ok(T.describe('#/task/t_nope', S).gone);
  });

  test('แท็บ: โปรเจกต์ปิดที่ไม่มีสิทธิ์ ไม่บอกชื่อ (ไปหน้าขอสิทธิ์เดิม)', function () {
    var p = S.db.projects.filter(function (x) { return !x.archived; })[0];
    p.visibility = 'private';
    p.members = [];
    p.teamShares = [];
    asRole('member');
    if (S.projectAccess(p.id)) return;          // ข้อมูลตัวอย่างให้สิทธิ์ทางอื่น — ข้าม
    var d = T.describe('#/project/' + p.id + '/list', S);
    ok(d.noaccess && !d.gone);
    ok(d.title.indexOf(p.name) < 0, 'ไม่เปิดเผยชื่อโปรเจกต์ปิด');
  });
})();
