/* ธ.ค. 2026 — ไทม์ไลน์รวมเข้าแกนต์: ข้อมูลเดิมที่จำ 'timeline' ไว้ไม่ต้องแปลง (SCHEMA คงเดิม) แต่แสดงและจัดการเป็นแกนต์ */
(function () {
  function keys(pid) { return S.projectTabs(pid).map(function (t) { return t.key; }); }

  test('ไทม์ไลน์ → แกนต์: โปรเจกต์เก่าที่เปิดไทม์ไลน์ไว้ เห็นแท็บแกนต์ที่ตำแหน่งเดิม และไม่มีแท็บไทม์ไลน์', function () {
    fresh();
    var p = S.project('p_launch');
    p.views = ['overview', 'list', 'board', 'timeline', 'calendar'];
    eq(S.shownViews('p_launch'), ['overview', 'list', 'board', 'gantt', 'calendar']);
    var k = keys('p_launch');
    ok(k.indexOf('timeline') < 0);
    eq(k.indexOf('gantt'), k.indexOf('board') + 1);
    eq(S.viewAlias('timeline'), 'gantt');
    eq(S.viewAlias('board'), 'board');
  });

  test('ไทม์ไลน์ → แกนต์: เปิดไว้ทั้งคู่ = แท็บแกนต์แท็บเดียว · ปิดแกนต์ = เอาออกทั้งคู่', function () {
    fresh();
    var p = S.project('p_launch');
    p.views = ['overview', 'list', 'timeline', 'gantt'];
    eq(S.shownViews('p_launch'), ['overview', 'list', 'gantt']);
    ok(S.toggleProjectView('p_launch', 'gantt'));
    eq(S.project('p_launch').views, ['overview', 'list']);
    eq(S.shownViews('p_launch'), ['overview', 'list']);
  });

  test('ไทม์ไลน์ → แกนต์: เพิ่มแท็บแกนต์ตอนที่มีไทม์ไลน์เดิมอยู่ ไม่ได้แกนต์ซ้ำสองแท็บ · เพิ่มชนิดไทม์ไลน์ได้แกนต์', function () {
    fresh();
    var p = S.project('p_launch');
    p.views = ['overview', 'list', 'timeline'];
    p.savedViews = [];
    var r = S.addTab('p_launch', 'gantt');
    ok(r.ok);
    eq(r.how, 'saved');                          // มีแกนต์ (จากไทม์ไลน์เดิม) อยู่แล้ว → ได้แท็บที่บันทึกไว้ใหม่ ไม่ใช่เปิดซ้ำ
    eq(r.kind, 'gantt');
    p.views = ['overview', 'list'];
    var r2 = S.addTab('p_launch', 'timeline');
    eq(r2.key, 'gantt');
    ok(S.project('p_launch').views.indexOf('timeline') < 0);
  });

  test('ไทม์ไลน์ → แกนต์: แท็บที่บันทึกไว้ชนิดไทม์ไลน์ แสดงเป็นชนิดแกนต์ และโปรเจกต์ใหม่ตั้งต้นด้วยแกนต์', function () {
    fresh();
    var p = S.project('p_launch');
    p.savedViews = [{ id: 'v_old', name: 'แผนเดิม', icon: '📊', kind: 'timeline', view: {} }];
    var t = S.projectTabs('p_launch').filter(function (x) { return x.key === 'v_old'; })[0];
    ok(t);
    eq(t.kind, 'gantt');
    var np = S.createProject({ name: 'ทดสอบแกนต์ตั้งต้น' });
    ok(np);
    ok(S.project(np.id).views.indexOf('gantt') >= 0);
    ok(S.project(np.id).views.indexOf('timeline') < 0);
  });
})();
