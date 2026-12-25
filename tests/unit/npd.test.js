/* ตัวสร้างแผน NPD (ธ.ค. 2026) — นับวันย้อนหลังจากวันเปิดตัว · ตรวจไฟล์รูปแบบงาน · สร้างโปรเจกต์จากแผน
 * รูปแบบงานในไฟล์นี้แต่งขึ้นเพื่อทดสอบ ไม่ใช่ขั้นตอนจริงของบริษัท (repo เป็นสาธารณะ) */

if (!window.OrbitNpd) require(require("path").join(__dirname, "..", "..", "app", "npd.js"));

function npdFmt() {
  return {
    launch: "z.go", brands: ["แบรนด์ก"], types: [{ id: "a", n: "หลอด", d: 10 }, { id: "b", n: "กระปุก", d: 20, est: 1 }],
    starter: [{ n: "เริ่ม", d: 2, p: "AA" }],
    comps: [
      { id: "x", n: "สูตร", req: 1, gate: "z.make", s: [
        { id: "x.1", n: "คิดสูตร", d: 5, p: "AA", a: [] },
        { id: "x.2", n: "ทดสอบ", d: 3, p: "BB", a: ["x.1"] },
        { id: "x.3", n: "เสริม", d: 4, p: "BB", a: ["x.2"], off: 1 }] },
      { id: "p", n: "แพ็กเกจ", req: 1, typed: 1, gate: "z.make", s: [{ id: "p.1", n: "ผลิตแพ็กเกจ", d: 1, p: "CC", a: [], pt: 1 }],
        f: [{ id: "p.0", n: "แบบ", d: 2, p: "CC", a: [] }, { id: "p.1", n: "ผลิตแพ็กเกจ", d: 1, p: "CC", a: ["p.0"], pt: 1 }] },
      { id: "o", n: "กล่อง", gate: "z.make", s: [{ id: "o.1", n: "ทำกล่อง", d: 30, p: "CC", a: [] }] },
      { id: "z", n: "ผลิตและเปิดตัว", req: 1, gate: "z.go", s: [
        { id: "z.make", n: "ผลิต", d: 4, p: "DD", a: ["x.3"] }, { id: "z.go", n: "เปิดตัว", d: 1, p: "DD", a: ["z.make"] }] }
    ]
  };
}
function npdRows(r) {
  var m = {};
  r.secs.forEach(function (s) { s.rows.forEach(function (t) { m[t.id] = t; }); });
  return m;
}
function npdPlan(o) {
  var b = { mode: "s", picked: {}, tick: {}, days: {}, typeDays: 10, launch: "2027-03-19" };       // ศุกร์
  Object.keys(o || {}).forEach(function (k) { b[k] = o[k]; });
  return OrbitNpd.plan(npdFmt(), b);
}
var npdIso = function (n) { return OrbitNpd.toISO(n); };

test("แผน NPD: นับย้อนหลังจากวันเปิดตัว วันจบ/เริ่มไม่ตกเสาร์-อาทิตย์ งานที่ติ๊กออกลำดับทะลุไปถึงงานก่อนหน้า", function () {
  var r = npdPlan(), t = npdRows(r);
  eq([npdIso(t["z.go"].start), npdIso(t["z.go"].end)], ["2027-03-19", "2027-03-19"]);
  eq([npdIso(t["z.make"].start), npdIso(t["z.make"].end)], ["2027-03-15", "2027-03-18"]);
  eq([npdIso(t["x.2"].start), npdIso(t["x.2"].end)], ["2027-03-10", "2027-03-12"], "จบก่อนวันจันทร์ = ศุกร์ก่อนหน้า");
  eq([npdIso(t["x.1"].start), npdIso(t["x.1"].end)], ["2027-03-05", "2027-03-09"]);
  eq(t["x.3"].on, false, "งานที่ปิดไว้ตั้งต้นไม่ถูกนับ");
  eq(t["z.make"].pre.slice().sort(), ["p.1", "x.2"], "x.3 ปิดอยู่ = ผลิตรอ x.2 แทน และแพ็กเกจต้องเสร็จก่อนผลิต");
  eq([npdIso(t["p.1"].start), npdIso(r.first), r.total], ["2027-03-03", "2027-03-03", 17]);
  eq([!!t["p.1"].crit, !!t["z.make"].crit, !!t["x.1"].crit], [true, true, false]);
  eq(r.secs.map(function (s) { return s.c.id; }), ["x", "p", "z"], "component ที่ไม่เลือกไม่ขึ้น");
});

test("แผน NPD: วันตามประเภทแพ็กเกจ · แก้จำนวนวัน · เลือก component เพิ่ม · แบบละเอียด · วันเปิดตัวติ๊กออกไม่ได้", function () {
  eq(npdRows(npdPlan({ typeDays: 20 }))["p.1"].days, 20);
  eq(npdRows(npdPlan({ typeDays: 20, days: { "p.1": 3 } }))["p.1"].days, 3, "แก้เองชนะค่าตามประเภท");
  var o = npdPlan({ picked: { o: true } });
  eq(npdIso(npdRows(o)["o.1"].end), "2027-03-12");
  ok(o.total > npdPlan().total);
  ok(npdRows(npdPlan({ mode: "f" }))["p.0"].on);
  ok(npdRows(npdPlan({ tick: { "z.go": false } }))["z.go"].on);
});

test("แผน NPD: นับวันทำการข้ามเสาร์-อาทิตย์และวันหยุด", function () {
  var t = npdRows(npdPlan({ work: true, holiday: function (d) { return d === "2027-03-17"; } }));
  eq([npdIso(t["z.make"].start), npdIso(t["z.make"].end)], ["2027-03-12", "2027-03-18"], "4 วันทำการ ข้าม 17 (หยุด) และ 13–14");
});

test("แผน NPD: วันเปิดตัวเร็วที่สุด = เริ่มไม่ก่อนวันนี้ และเร็วกว่านั้นหนึ่งวันไม่ทัน", function () {
  var o = { mode: "s", picked: {}, tick: {}, days: {}, typeDays: 10 };
  ["2027-03-01", "2027-03-03", "2027-03-06", "2027-12-30"].forEach(function (d) {
    var e = OrbitNpd.earliest(npdFmt(), o, d), T = OrbitNpd.toDay(d);
    var at = function (n) { return OrbitNpd.plan(npdFmt(), Object.assign({}, o, { launch: npdIso(n) })).first; };
    ok(at(OrbitNpd.toDay(e)) >= T, d);
    ok(at(OrbitNpd.toDay(e) - 1) < T, d + " เร็วกว่านี้ต้องไม่ทัน");
  });
});

test("แผน NPD: งานรอกันเป็นวงกลมถูกจับได้ · ลบงานแล้วลำดับไม่ขาด · งานหลักลบไม่ได้", function () {
  var f = npdFmt();
  eq(OrbitNpd.findLoop(f), "");
  f.comps[0].s[0].a = ["x.3"];
  ok(OrbitNpd.findLoop(f));
  f = npdFmt();
  f.comps[0].s[0].a = ["z.go"];
  ok(OrbitNpd.findLoop(f), "งานที่รอวันเปิดตัว = วนกลับมาที่วันเปิดตัว");
  f = npdFmt();
  OrbitNpd.dropTask(f, f.comps[0], "s", "x.2");
  eq(f.comps[0].s.map(function (t) { return t.id; }), ["x.1", "x.3"]);
  eq(f.comps[0].s[1].a, ["x.1"]);
  eq(Object.keys(OrbitNpd.guarded(f)).sort(), ["z.go", "z.make"]);
});

test("รูปแบบงาน NPD: ไฟล์ผิดรูปแบบถูกปฏิเสธ · ค่าเกินขอบเขตถูกปรับ · อ้างถึงงานที่ไม่มีถูกตัด", function () {
  [null, [], {}, { comps: [] }, { comps: [{ id: "x", n: "x", s: [] }], launch: "q" }].forEach(function (x) { eq(S.npdClean(x).ok, false); });
  var f = npdFmt();
  f.comps[0].s[1].id = "x.1";
  eq(S.npdClean(f).ok, false, "รหัสซ้ำ");
  f = npdFmt();
  f.comps[0].id = "__proto__";
  eq(S.npdClean(f).ok, false);
  f = npdFmt();
  f.comps[0].s[0].d = 99999; f.comps[0].s[1].d = -4; f.comps[0].s[1].a = ["ไม่มี", "nope", "x.1", "x.1"]; f.comps[0].gate = "nope"; f.extra = "x";
  var r = S.npdClean(f);
  ok(r.ok);
  eq([r.fmt.comps[0].s[0].d, r.fmt.comps[0].s[1].d], [999, 1]);
  eq(r.fmt.comps[0].s[1].a, ["x.1"]);
  eq(r.fmt.comps[0].gate, "z.go");
  ok(!("extra" in r.fmt));
});

test("รูปแบบงาน NPD: เฉพาะผู้ดูแลระบบบันทึกได้ · บันทึกใหม่ไม่ล้างการจับคู่ PIC · ย้อนกลับได้", function () {
  fresh();
  eq(S.npdFormat(), null, "โค้ดไม่มีรูปแบบงานตั้งต้น");
  asRole("member");
  eq(S.saveNpdFormat(npdFmt()).ok, false);
  eq(S.npdFormat(), null);
  asRole("admin");
  ok(S.saveNpdFormat(npdFmt()).ok);
  var u = S.orgPeople()[1].id;
  ok(S.saveNpdPeople({ AA: u, BB: "ไม่มีคนนี้" }));
  eq(S.npdFormat().people, { AA: u });
  ok(S.saveNpdFormat(npdFmt()).ok);
  eq(S.npdFormat().people, { AA: u });
  asRole("member");
  eq(S.saveNpdPeople({}), false);
  asRole("admin");
  S.undo(); S.undo(); S.undo();
  eq(S.npdFormat(), null);
});

function npdSpec(who, vis) {
  return { name: " 27_ทดสอบ ", start: "2027-03-03", due: "2027-03-19", visibility: vis, workDays: "mon-fri", description: "x",
    sections: [{ name: "สูตร", tasks: [{ k: "1", name: "ก", start: "2027-03-03", due: "2027-03-05", who: who, pre: [] }, { k: "2", name: "ข", start: "2027-03-08", due: "2027-03-08", who: who, pre: ["1", "zz", "2"] }] },
      { name: "ว่าง", tasks: [] }, { name: "เปิดตัว", tasks: [{ k: "3", name: "เปิดตัว", start: "2027-03-19", due: "2027-03-19", ms: true, pre: ["2"] }] }] };
}
test("สร้างโปรเจกต์จากแผน NPD: เซกชัน วัน ลำดับ ไมล์สโตน ครบ · แจ้งเตือนคนละหนึ่งรายการ · ย้อนกลับครั้งเดียวหายทั้งโปรเจกต์", function () {
  fresh();
  var u = S.orgPeople().filter(function (x) { return x.id !== S.db.currentUserId; })[0].id;
  var n0 = S.db.notifications.length, p0 = S.db.projects.length, t0 = S.db.tasks.length;
  var p = S.createPlannedProject(npdSpec(u, "org"));
  eq([p.name, p.workDays, p.startOn, p.dueOn], ["27_ทดสอบ", "mon-fri", "2027-03-03", "2027-03-19"]);
  eq(S.project(p.id).sections.map(function (s) { return s.name; }), ["สูตร", "เปิดตัว"], "เซกชันว่างไม่สร้าง");
  var t = S.db.memberships.filter(function (m) { return m.projectId === p.id; }).map(function (m) { return S.task(m.taskId); }), by = {};
  t.forEach(function (x) { by[x.name] = x; });
  eq(t.length, 3);
  eq([by["ก"].startOn, by["ก"].dueOn], ["2027-03-03", "2027-03-05"]);
  eq([by["ข"].startOn, by["ข"].dueOn], [null, "2027-03-08"], "งานวันเดียวไม่มีวันเริ่ม");
  eq([by["เปิดตัว"].type, by["เปิดตัว"].startOn], ["milestone", null]);
  eq(by["ข"].dependsOn, [{ id: by["ก"].id, type: "FS" }]);
  eq(by["เปิดตัว"].dependsOn, [{ id: by["ข"].id, type: "FS" }]);
  eq(by["ก"].assigneeId, u);
  eq(S.automations(p.id).length, 0, "ไม่มีอัตโนมัติติดมา");
  eq(S.db.notifications.length - n0, 1, "2 งาน = 1 แจ้งเตือน");
  S.undo();
  eq([S.db.projects.length, S.db.tasks.length], [p0, t0]);
});

test("สร้างโปรเจกต์จากแผน NPD แบบส่วนตัว: คนที่ได้รับมอบหมายเปิดได้ คนอื่นไม่เห็น · ผู้ชมสร้างไม่ได้", function () {
  fresh();
  var o = S.orgPeople().filter(function (x) { return x.id !== S.db.currentUserId && x.role === "member"; });
  ok(o.length >= 2, "ข้อมูลตัวอย่างต้องมีสมาชิกอย่างน้อย 2 คน");
  var p = S.createPlannedProject(npdSpec(o[0].id, "private"));
  eq(S.project(p.id).visibility, "private");
  eq(S.projectAccess(p.id, S.db.currentUserId), "admin");
  eq(S.projectAccess(p.id, o[0].id), "edit");
  ok(!S.projectAccess(p.id, o[1].id));
  asRole("viewer");
  eq(S.createPlannedProject(npdSpec(null, "org")), null);
});
