/* เทมเพลตโปรเจกต์ในตัว — เริ่มแบบไม่มีอัตโนมัติ (ธ.ค. 2026) */

/* เจ้าของระบบเลือก (ธ.ค. 2026): โปรเจกต์ใหม่ไม่มีอัตโนมัติติดมา ให้ทีมสร้างเอง */
test("เทมเพลตในตัวไม่มีอัตโนมัติติดมา และโปรเจกต์ที่สร้างจากเทมเพลตเริ่มแบบไม่มีกฎ", function () {
  var bts = S.projectTemplates().filter(function (x) { return x.builtin; });
  ok(bts.length > 0, "ต้องมีเทมเพลตในตัว");
  bts.forEach(function (x) { eq((x.data.automations || []).length, 0, x.name); });
  var p = S.useProjectTemplate(bts[0].id, { name: "จากเทมเพลต" });
  ok(p, "ต้องสร้างโปรเจกต์ได้");
  eq(S.automations(p.id || p).length, 0);
});
