/* UX ธ.ค. — ตัวกรองค้นหาด่วนเริ่มสะอาด · เทมเพลตกฎ อย. · พิมพ์วันที่ในตัวเลือกวันที่ · แท็บจากลิงก์ใช้แท็บเดิม */
(function () {
  /* ---------- ข้อ 1: ค้นหาด่วนไม่เอาตัวกรองที่ค้างมากรอง ---------- */
  test('ค้นหาด่วน: เริ่มพิมพ์จากหน้าอื่น = ตัวกรองว่าง (เดิมเงื่อนไขจากการ์ด "งานเลยกำหนด" ค้างจน "ไม่พบงาน")', function () {
    var stale = { conds: S.execConds('overdue'), mode: 'calendar', open: true, help: true, temp: true };
    var a = S.searchAdvNext(stale, 'home', 'search');
    eq(a.conds, []);
    eq(a.mode, 'list');
    eq(a.open, false);
    eq(a.temp, false);
    eq(a.help, true, 'กล่องวิธีใช้ที่เปิดไว้ยังเปิดอยู่');
    ok(a !== stale, 'คืนออบเจกต์ใหม่ ไม่แก้ของเดิม');
    eq(stale.conds.length, 4);
  });

  test('ค้นหาด่วน: พิมพ์ต่อในหน้าค้นหาเดิม = เก็บตัวกรองที่ตั้งเองไว้', function () {
    var adv = { conds: [{ f: 'completed', op: 'no', v: null }], mode: 'list', open: true, help: false, temp: false };
    ok(S.searchAdvNext(adv, 'search', 'search') === adv);
  });

  test('ค้นหาด่วน: ตัวกรองชั่วคราวจากการ์ดหายเมื่อออกจากหน้าค้นหา ตัวกรองที่ตั้งเองไม่หาย', function () {
    var tmp = { conds: S.execConds('week'), mode: 'list', open: false, help: false, temp: true };
    eq(S.searchAdvNext(tmp, null, 'home').conds, []);
    var mine = { conds: [{ f: 'completed', op: 'no', v: null }], mode: 'list', open: true, help: false, temp: false };
    ok(S.searchAdvNext(mine, null, 'home') === mine);
    eq(S.searchAdvNext(null, 'home', 'search').conds, []);
  });

  test('ค้นหาด่วน: เริ่มสะอาดแล้วเจองานที่มีอยู่จริง (ตัวกรองค้างเคยทำให้ไม่เจอ)', function () {
    fresh();
    var t = S.db.tasks.filter(function (x) { return !x.completed && !x.parentId && x.dueOn && x.dueOn >= S.today(); })[0];
    ok(t, 'มีงานตัวอย่างที่ยังไม่เลยกำหนด');
    var q = t.name.slice(0, 6);
    eq(S.searchAdv({ q: q, conds: S.execConds('overdue') }).some(function (x) { return x.id === t.id; }), false, 'ตัวกรองเลยกำหนดค้าง = ไม่เจอ');
    var a = S.searchAdvNext({ conds: S.execConds('overdue'), temp: true }, 'home', 'search');
    eq(S.searchAdv({ q: q, conds: a.conds }).some(function (x) { return x.id === t.id; }), true);
  });

  /* ---------- ข้อ 2: เทมเพลตกฎ อย. ---------- */
  function proj(opts, secs) {
    return { fields: [{ id: 'f1', name: 'สถานะ อย.', type: 'select', options: opts.map(function (n) { return { name: n }; }) }],
      sections: (secs || ['ไอเดีย', 'จดแจ้ง อย.', 'ผลิตล็อตแรก', 'เปิดตัว']).map(function (n, i) { return { id: 's' + i, name: n }; }) };
  }

  test('เทมเพลต อย.: เทมเพลต NPD ใช้ได้ทันที — ค่า "อนุมัติแล้ว" และเซกชันที่อยู่ถัดจาก "จดแจ้ง อย." จริง', function () {
    fresh();
    var tp = S.projectTemplate('bt_npd');
    ok(tp && tp.data, 'มีเทมเพลต NPD');
    var pk = S.autoTplFda(tp.data);
    eq(pk.field && pk.field.name, 'สถานะ อย.');
    ok(/อนุมัติ/.test(pk.val), 'ได้ค่าที่แปลว่าอนุมัติ: ' + pk.val);
    var secs = tp.data.sections, at = -1;
    secs.forEach(function (s, i) { if (s.name === 'จดแจ้ง อย.') at = i; });
    eq(pk.sec, secs[at + 1].id, 'เซกชันถัดไปของ จดแจ้ง อย.');
    eq(secs[at + 1].name, 'ผลิตล็อตแรก');
  });

  test('เทมเพลต อย.: ไม่มีค่าที่แปลว่าผ่าน = ว่าง (ไม่หยิบตัวเลือกแรก "ยังไม่ยื่น")', function () {
    var pk = S.autoTplFda(proj(['ยังไม่ยื่น', 'ยื่นแล้ว']));
    eq(pk.val, '');
    eq(pk.field.id, 'f1');
  });

  test('เทมเพลต อย.: จับ อนุมัติ / ได้รับ / ผ่าน และไม่จับ "ไม่ผ่าน" "ยังไม่ได้รับ"', function () {
    eq(S.autoTplFda(proj(['ยังไม่ยื่น', 'ได้รับเลขจดแจ้ง'])).val, 'ได้รับเลขจดแจ้ง');
    eq(S.autoTplFda(proj(['ไม่ผ่าน', 'ผ่านแล้ว'])).val, 'ผ่านแล้ว');
    eq(S.autoTplFda(proj(['ยังไม่ได้รับ', 'รออนุมัติ', 'อนุมัติแล้ว'])).val, 'รออนุมัติ',
      'คำว่าอนุมัติตัวแรกที่ไม่มี "ไม่/ยัง"');
    eq(S.autoTplFda(proj(['ยังไม่ยื่น', 'ยื่นแล้ว', 'อนุมัติแล้ว (ได้รับเลขจดแจ้ง)'])).val, 'อนุมัติแล้ว (ได้รับเลขจดแจ้ง)');
  });

  test('เทมเพลต อย.: เซกชัน อย. เป็นเซกชันสุดท้าย หรือไม่มี = เซกชันว่าง (ให้เลือกเอง ไม่เดาจากคำว่า "ผลิต")', function () {
    eq(S.autoTplFda(proj(['อนุมัติแล้ว'], ['ผลิต', 'เปิดตัว', 'จดแจ้ง อย.'])).sec, '');
    eq(S.autoTplFda(proj(['อนุมัติแล้ว'], ['ผลิต', 'เปิดตัว'])).sec, '');
    eq(S.autoTplFda(proj(['อนุมัติแล้ว'], ['ทดสอบ', 'ยื่น FDA', 'บรรจุ', 'ผลิต'])).sec, 's2');
    eq(S.autoTplFda({ fields: [], sections: [] }).field, null);
  });

  /* ---------- ข้อ 3: พิมพ์วันที่ในตัวเลือกวันที่ (ตัวอ่านเดียวกับช่องเพิ่มงาน) ---------- */
  test('ช่องวันที่: ศุกร์ / วันศุกร์ / friday / fri = ศุกร์ที่จะถึง', function () {
    fresh();
    eq(S.parseDateText('ศุกร์'), nextDow(5));
    eq(S.parseDateText('วันศุกร์'), nextDow(5));
    eq(S.parseDateText('friday'), nextDow(5));
    eq(S.parseDateText('Fri'), nextDow(5));
    eq(S.parseDateText('จันทร์'), nextDow(1));
  });

  test('ช่องวันที่: วันนี้ พรุ่งนี้ มะรืน สัปดาห์หน้า tomorrow', function () {
    var t = S.today();
    eq(S.parseDateText('วันนี้'), t);
    eq(S.parseDateText('พรุ่งนี้'), S.addDays(t, 1));
    eq(S.parseDateText('  พรุ่งนี้  '), S.addDays(t, 1));
    eq(S.parseDateText('มะรืน'), S.addDays(t, 2));
    eq(S.parseDateText('สัปดาห์หน้า'), S.addDays(t, 7));
    eq(S.parseDateText('tomorrow'), S.addDays(t, 1));
  });

  test('ช่องวันที่: 15/12/2569 (พ.ศ.) 15/12/2026 15-12-2026 2026-12-15 = 15 ธ.ค. 2026', function () {
    eq(S.parseDateText('15/12/2569'), '2026-12-15');
    eq(S.parseDateText('15/12/2026'), '2026-12-15');
    eq(S.parseDateText('15-12-2026'), '2026-12-15');
    eq(S.parseDateText('15.12.2569'), '2026-12-15');
    eq(S.parseDateText('2026-12-15'), '2026-12-15');
    eq(S.parseDateText('5/12/2569'), '2026-12-05');
  });

  test('ช่องวันที่: 15/12 และ 15 ธ.ค. ไม่มีปี = ครั้งถัดไปที่ยังไม่ผ่าน (แบบเดียวกับช่องเพิ่มงาน)', function () {
    var a = S.parseDateText('15/12'), b = S.parseDateText('15 ธ.ค.'), c = S.parseDateText('15 ธันวาคม');
    ok(/^\d{4}-12-15$/.test(a) && a >= S.today(), a);
    eq(b, a);
    eq(c, a);
    eq(S.parseDateText('15 ธ.ค. 2569'), '2026-12-15');
    eq(S.quickAdd('x 15 ธ.ค.', null, true).dueOn, a, 'ได้ผลเดียวกับ quickAdd');
  });

  test('ช่องวันที่: ว่าง = "" · อ่านไม่ออก/มีคำอื่นปน/วันที่ไม่มีจริง = null (ไม่เดา)', function () {
    eq(S.parseDateText(''), '');
    eq(S.parseDateText('   '), '');
    eq(S.parseDateText(null), '');
    eq(S.parseDateText('ประชุม'), null);
    eq(S.parseDateText('ศุกร์ ประชุม'), null);
    eq(S.parseDateText('31/2/2569'), null);
    eq(S.parseDateText('2026-02-31'), null);
    eq(S.parseDateText('พระจันทร์'), null);
  });

  /* ---------- ข้อ 10: ลิงก์ที่เปิดเข้ามาใช้แท็บเดิม ---------- */
  var T = window.OrbitTabs.model;
  function hashes(m) { return m.tabs.map(function (t) { return t.hash; }); }

  test('แท็บ: ลิงก์หน้าเดียวกันใช้แท็บเดิม (ไม่นับงานที่เปิดแผง)', function () {
    var m = T.fresh('#/home');
    T.open(m, '#/inbox', { at: 'end' });
    T.open(m, '#/project/p_a/list', { at: 'end' });
    T.activate(m, m.tabs[0].id);
    var r = T.openOrReuse(m, '#/project/p_a/list/t_1', { at: 'next' });
    eq(r.reused, true);
    eq(m.tabs.length, 3);
    eq(T.active(m).hash, '#/project/p_a/list/t_1');
  });

  test('แท็บ: ลิงก์โปรเจกต์เดียวกันคนละมุมมองใช้แท็บของโปรเจกต์นั้น · โปรเจกต์อื่นเปิดแท็บใหม่', function () {
    var m = T.fresh('#/home');
    T.open(m, '#/project/p_a/list', { at: 'end' });
    T.activate(m, m.tabs[0].id);
    var r = T.openOrReuse(m, '#/project/p_a/board/t_9', { at: 'next' });
    eq(r.reused, true);
    eq(hashes(m), ['#/home', '#/project/p_a/board/t_9']);
    var r2 = T.openOrReuse(m, '#/project/p_b/list', { at: 'next' });
    eq(r2.reused, false);
    eq(m.tabs.length, 3);
    eq(T.entityKey('#/project/p_a/board/t_9'), '#/project/p_a');
    eq(T.entityKey('#/inbox'), null);
  });

  test('แท็บ: เปิดลิงก์ซ้ำหลายครั้งไม่งอกแท็บ', function () {
    var m = T.fresh('#/home');
    for (var i = 0; i < 10; i++) T.openOrReuse(m, '#/project/p_a/list/t_' + i, { at: 'next' });
    eq(m.tabs.length, 2);
  });

  test('แท็บ: เต็ม 15 แท็บแล้วลิงก์ใหม่ปิดแท็บที่ไม่ได้ใช้นานที่สุด (ไม่ใช่แท็บที่เปิดอยู่)', function () {
    var m = T.fresh('#/project/p_0/list');
    for (var i = 1; i < T.MAX; i++) T.open(m, '#/project/p_' + i + '/list', { at: 'end' });
    eq(m.tabs.length, T.MAX);
    /* ใช้แท็บ p_0 ล่าสุด แล้วกลับมาแท็บ p_5 — แท็บที่นานที่สุดคือ p_1 */
    T.activate(m, m.tabs[0].id);
    T.activate(m, m.tabs[5].id);
    var r = T.openOrReuse(m, '#/project/p_new/list', { at: 'next' });
    eq(r.reused, false);
    ok(r.tab, 'เปิดแท็บใหม่ได้');
    eq(m.tabs.length, T.MAX, 'ยังไม่เกินเพดาน');
    ok(hashes(m).indexOf('#/project/p_1/list') < 0, 'ปิดแท็บ p_1');
    ok(hashes(m).indexOf('#/project/p_0/list') >= 0, 'แท็บที่เพิ่งใช้ไม่ถูกปิด');
    eq(T.active(m).hash, '#/project/p_new/list');
  });

  test('แท็บ: เวลาใช้ล่าสุดจำลงเครื่องและอ่านกลับได้ ค่าเสียถูกกรองทิ้ง', function () {
    var d = {};
    var st = { getItem: function (k) { return d[k] || null; }, setItem: function (k, v) { d[k] = String(v); } };
    T._unforgetForTests();
    var m = T.fresh('#/home');
    T.open(m, '#/inbox', { at: 'end' });
    T.save(st, 'u_x', m);
    var back = T.load(st, 'u_x');
    ok(back.tabs.every(function (t) { return typeof t.u === 'number'; }));
    var bad = T.sanitize({ tabs: [{ id: 'a', hash: '#/home', u: 'x' }, { id: 'b', hash: '#/inbox', u: Infinity }], active: 'a' });
    ok(!('u' in bad.tabs[0]) && !('u' in bad.tabs[1]));
  });

  /* ---------- แกนต์แบบ Asana: จัดวันให้งานใหม่อัตโนมัติ ---------- */
  test('แกนต์: จัดวันงานใหม่อัตโนมัติเปิดเป็นค่าเริ่มต้น ทั้งมุมมองใหม่และมุมมองเก่าที่ไม่มีคีย์นี้', function () {
    eq(S.fillView({}).gAutoSched, true);
    eq(S.fillView({ gZoom: 'week', gCols: { due: true } }).gAutoSched, true);
    ok(!('gAutoSched' in S.viewDiff(S.fillView({}))), 'ค่าเริ่มต้นไม่ถูกเก็บซ้ำในข้อมูลกลาง');
    var off = S.fillView({});
    off.gAutoSched = false;
    eq(S.viewDiff(off).gAutoSched, false);
  });

  test('แกนต์: ปิดจัดวันอัตโนมัติแล้วตั้งเป็นค่าเริ่มต้นของโปรเจกต์ได้ (เก็บกับชนิดแกนต์ ไม่ติดไปมุมมองรายการ)', function () {
    fresh();
    var pid = S.db.projects[0].id;
    var v = S.fillView({});
    v.gAutoSched = false;
    ok(S.setProjectViewDefault(pid, 'gantt', v));
    eq(S.projectViewDefault(pid, 'gantt').gAutoSched, false);
    ok(S.setProjectViewDefault(pid, 'list', v));
    eq(S.projectViewDefault(pid, 'list').gAutoSched, true, 'คีย์ของแกนต์ไม่ถูกเก็บเป็นค่าเริ่มต้นของรายการ');
  });
})();
