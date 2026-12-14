/* งานของฉัน — + บนหัวคอลัมน์บอร์ด (ธ.ค. 2026): mtCreateTasks วางงานบนสุด / ต่อใต้งานที่เพิ่งสร้าง
 * และงานที่สร้างต้องอยู่ในเซกชันที่เลือกเสมอ (เวลาที่จัดไม่ก่อนเวลามอบหมาย) */

function mtNames(secId) {
  var v = { mode: 'board', group: 'sections', sort: 'manual', dir: 'asc', filter: {} };
  var g = S.mtGroups(null, v).filter(function (x) { return x.key === secId; })[0];
  return g ? g.items.map(function (t) { return t.name; }) : [];
}

test("งานของฉัน: + หัวคอลัมน์ วางบนสุด แล้วงานถัดไปต่อใต้ — และอยู่ในเซกชันที่เลือกเสมอ", function () {
  fresh();
  var before = mtNames('recent');
  ok(before.length > 0, "เพิ่งได้รับมอบหมายต้องมีงานอยู่ก่อน");
  var a = S.mtCreateTasks(['หัว ก'], 'recent', null, { top: true })[0];
  var b = S.mtCreateTasks(['หัว ข'], 'recent', null, { after: a.id })[0];
  eq(JSON.stringify(mtNames('recent').slice(0, 2)), JSON.stringify(['หัว ก', 'หัว ข']));
  eq(mtNames('recent').length, before.length + 2);

  /* เวลามอบหมายช้ากว่าเวลาเริ่มสร้างเล็กน้อย ก็ต้องไม่เด้งกลับ "เพิ่งได้รับมอบหมาย" */
  var realNow = Date.now;
  Date.now = function () { return realNow() - 5; };   // เวลาที่จัดช้ากว่าเวลามอบหมาย (new Date()) 5 ms
  try {
    for (var i = 0; i < 5; i++) S.mtCreateTasks(['วันนี้ ' + i], 'today', null, i ? null : { top: true });
  } finally { Date.now = realNow; }
  eq(mtNames('today').filter(function (x) { return /^วันนี้ /.test(x); }).length, 5);
  ok(S.mtSectionOf(b) === 'recent');
});

test("งานของฉัน: ติ๊กเสร็จแล้วยังเห็นในตัวกรอง \"ยังไม่เสร็จ\" ถ้าอยู่ใน keep (แบบ Asana)", function () {
  fresh();
  var t = S.mtCreateTasks(['ติ๊กแล้วยังอยู่'], 'today', null)[0];
  S.updateTask(t.id, { completed: true });
  var v = { mode: 'board', group: 'sections', sort: 'manual', dir: 'asc', filter: {}, show: 'open' };
  var has = function (view) {
    return S.mtGroups(null, view).some(function (g) { return g.items.some(function (x) { return x.id === t.id; }); });
  };
  ok(!has(v), "ไม่มี keep — งานเสร็จถูกซ่อนตามตัวกรองเดิม");
  var keep = {}; keep[t.id] = true;
  ok(has(Object.assign({}, v, { keep: keep })), "อยู่ใน keep — ยังเห็นอยู่ที่เดิม");
});
