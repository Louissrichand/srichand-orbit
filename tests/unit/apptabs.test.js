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

  test('แท็บ: หน้าส่วนตัวของคนอื่นไม่บอกชื่อ (canSeePage) · หน้าของตัวเองเห็นชื่อ', function () {
    var pg = S.createPage('', { title: 'บันทึกลับของฉัน', private: true });
    ok(pg, 'สร้างหน้าได้');
    eq(T.describe('#/page/' + pg.id, S).title, 'บันทึกลับของฉัน');
    eq(T.describe('#/pages/' + pg.id, S).title, 'บันทึกลับของฉัน');
    var other = S.db.users.filter(function (u) { return u.id !== S.db.currentUserId; })[0];
    pg.owner = other.id;                                // เป็นหน้าส่วนตัวของคนอื่น
    ok(!S.canSeePage(pg.id));
    var a = T.describe('#/page/' + pg.id, S), b = T.describe('#/pages/' + pg.id, S);
    ok(a.gone && b.gone);
    ok(a.title.indexOf('บันทึกลับ') < 0 && b.title.indexOf('บันทึกลับ') < 0, 'ไม่เปิดเผยชื่อหน้า');
  });

  test("แท็บ: hash ที่มี ' (encodeURIComponent ไม่แปลง) บันทึกได้ · ของอันตรายยังถูกกรอง", function () {
    var h = '#/search/' + encodeURIComponent("Q4's report");
    eq(h, "#/search/Q4's%20report");
    ok(T.okHash(h));
    var m = T.fresh('#/home');
    ok(T.record(m, h));
    eq(T.active(m).hash, h);
    eq(T.describe(h, S).title, "ค้นหา: Q4's report");
    ok(!T.okHash('#/search/<img>'));
    ok(!T.okHash('#/search/a b'));
    ok(!T.okHash('#/x"y'));
    ok(!T.okHash('#code=abc&state=x'));
  });

  test('แท็บ: ประวัติย้อนกลับ/ไปข้างหน้าแยกต่อแท็บ ไม่ข้ามไปแท็บอื่น', function () {
    var m = T.fresh('#/home');
    var a = m.tabs[0].id;
    var b = T.open(m, '#/inbox', { at: 'end', background: true }).id;
    T.histPush(m, a, '#/home');                         // แท็บ A: home → mytasks → project
    T.histPush(m, a, '#/mytasks');
    T.histPush(m, b, '#/inbox');                        // แท็บ B: inbox → calendar
    eq(T.histBack(m, a, '#/project/p_x/list'), '#/mytasks');
    eq(T.histBack(m, a, '#/mytasks'), '#/home');
    eq(T.histBack(m, a, '#/home'), null, 'สุดประวัติของแท็บ A แล้ว ไม่ไปหน้าของแท็บ B');
    eq(T.histFwd(m, a, '#/home'), '#/mytasks');
    eq(T.histFwd(m, a, '#/mytasks'), '#/project/p_x/list');
    eq(T.histFwd(m, a, '#/project/p_x/list'), null);
    T.histBack(m, a, '#/project/p_x/list');
    T.histPush(m, a, '#/mytasks');                      // ไปหน้าใหม่หลังย้อน = ล้าง forward แบบเบราว์เซอร์
    eq(T.histFwd(m, a, '#/x'), null);
    eq(T.histBack(m, b, '#/calendar'), '#/inbox', 'แท็บ B มีประวัติของตัวเอง');
    T.histPush(m, a, '#/a1'); T.histPush(m, a, '#/a1');
    eq(T.hist(m, a).back.filter(function (x) { return x === '#/a1'; }).length, 1, 'หน้าเดียวกันซ้ำติดกันไม่นับสองขั้น');
    for (var i = 0; i < 80; i++) T.histPush(m, a, '#/search/' + i);
    ok(T.hist(m, a).back.length <= 50, 'จำกัดความยาวประวัติ');
    T.close(m, b);
    ok(!m._hist[b], 'ปิดแท็บแล้วทิ้งประวัติของแท็บนั้น');
  });

  test('แท็บ: เปิดแอปเฉย ๆ / กลับจากหน้าเข้าสู่ระบบ Microsoft (#code=…) = กลับไปแท็บที่ค้างไว้ · ลิงก์ที่เจาะจง = ไม่', function () {
    ok(T.bareBoot('', false, 'navigate'));
    ok(T.bareBoot('#/', false, 'navigate'));
    ok(T.bareBoot('#code=0.AX&client_info=e30&state=eyJ9', false, 'navigate'), 'ผลล็อกอิน (code + state)');
    ok(T.bareBoot('#/code=0.AX&state=abc', false, 'navigate'));
    ok(T.bareBoot('#error=interaction_required&error_description=x&state=abc', false, 'navigate'), 'ล็อกอินไม่สำเร็จก็ hash เดิมหายเหมือนกัน');
    ok(T.bareBoot('#state=abc', false, 'navigate'));
    ok(T.bareBoot('#/home', true, 'navigate'), 'start_url ของแอปที่ติดตั้ง');
    ok(!T.bareBoot('#/home', true, 'reload'), 'รีเฟรชหน้าแรก = อยู่หน้าแรก');
    ok(!T.bareBoot('#/home', false, 'navigate'), 'พิมพ์ #/home ในเบราว์เซอร์ = ตั้งใจไปหน้าแรก');
    ok(!T.bareBoot('#/inbox', false, 'navigate'));
    ok(!T.bareBoot('#/project/p_x/list/t_1', true, 'navigate'));
    ok(!T.bareBoot('#/search/code=1', false, 'navigate'), 'ไม่มี state= ไม่ใช่ผลล็อกอิน');
    ok(T.authHash('#code=x&state=y') && !T.authHash('#/inbox'));
  });

  test('แท็บ: ออกจากระบบ (forget) ลบแท็บทุกคนในเครื่อง และเขียนกลับไม่ได้จนกว่าจะโหลดหน้าใหม่', function () {
    var d = {};
    var st = {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null; },
      setItem: function (k, v) { d[k] = String(v); },
      removeItem: function (k) { delete d[k]; },
      key: function (i) { return Object.keys(d)[i]; },
      get length() { return Object.keys(d).length; }
    };
    var m = T.fresh('#/search/' + encodeURIComponent("secret plan's"));
    ok(T.save(st, 'u_me', m));
    ok(T.save(st, 'u_other', T.fresh('#/inbox')));
    st.setItem('orbit.data', 'ไม่เกี่ยว');
    try {
      T.forget(st);
      ok(T.isForgotten());
      eq(Object.keys(d), ['orbit.data'], 'เหลือเฉพาะคีย์ที่ไม่ใช่แท็บ');
      eq(T.save(st, 'u_me', m), false, 'วาดใหม่/รับหน้าเข้าแท็บหลังออกจากระบบ เขียนลงเครื่องไม่ได้');
      T.record(m, '#/search/again');
      T.save(st, 'u_me', m);
      ok(!Object.keys(d).some(function (k) { return k.indexOf('orbit.apptabs.') === 0; }), 'ไม่มีคีย์ orbit.apptabs.* กลับมา');
    } finally {
      T._unforgetForTests();                          // เทสต์อื่นในรอบเดียวกันยังต้องบันทึกได้
    }
  });
})();
