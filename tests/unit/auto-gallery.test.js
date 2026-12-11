/* หน้า "เพิ่มอัตโนมัติ" แบบ Asana (ธ.ค. 2026) — การ์ดแบ่งหมวด กดการ์ดแล้วได้กฎที่ใช้คอลัมน์ที่เปิดมา ไม่เดาเซกชันแรก */

var path = require("path");
if (!window.Auto2) require(path.join(__dirname, "..", "..", "app", "autos2.js"));

function gal() {
  window.Auto2.init({
    L: I18N.t,
    esc: function (x) { return String(x == null ? "" : x).replace(/[&<>"']/g, function (ch) { return "&#" + ch.charCodeAt(0) + ";"; }); },
    I: function (n) { return "<svg data-i=\"" + n + "\"></svg>"; }
  });
  return window.Auto2;
}
function count(h, s) { return h.split(s).length - 1; }

test("แกลเลอรีอัตโนมัติ: 4 หมวดมีการ์ดทุกหมวด แนะนำ = 3 การ์ด + สร้างอัตโนมัติเอง", function () {
  var A = gal();
  var rec = A.galleryHtml("p_launch", "rec");
  eq(count(rec, "data-act=\"auto-gal-cat\""), 4, "ยังไม่มีกฎของทีม = 4 หมวด");
  eq(count(rec, "data-act=\"auto-tpl\""), 3);
  eq(count(rec, "data-act=\"auto-new\""), 1);
  ["route", "notify", "work"].forEach(function (c) {
    var h = A.galleryHtml("p_launch", c);
    ok(count(h, "data-act=\"auto-tpl\"") >= 2, c + " ต้องมีการ์ด");
    eq(count(h, "data-act=\"auto-new\""), 0, c);
  });
  /* หมวดที่ไม่มีอยู่ = กลับไปแนะนำ */
  eq(A.galleryHtml("p_launch", "zzz"), rec);
});

test("การ์ดแกลเลอรี: เปิดจาก ⚡ ของคอลัมน์ = ใช้คอลัมน์นั้น ไม่งั้นหาคอลัมน์ชื่อเสร็จ หรือว่างให้เลือก", function () {
  var A = gal();
  var idx = function (id) { return A.TEMPLATES.map(function (x) { return x.id; }).indexOf(id); };
  var done = A.build("p_launch", idx("done"), "s_l2");
  eq(done.trigger.type, "completed");
  eq(done.paths[0].acts[0].sec, "s_l2");
  eq(done.name, "", "ชื่อว่าง = ใช้ประโยคสรุปตามเซกชันจริง");
  eq(A.build("p_launch", idx("done")).paths[0].acts[0].sec, "s_l4", "ไม่ได้เปิดจากคอลัมน์ = คอลัมน์ชื่อ เสร็จแล้ว");
  eq(A.build("p_launch", idx("movedone"), "s_l3").trigger.sec, "s_l3");
  var asg = A.build("p_launch", idx("moveassign"));
  eq(asg.trigger.sec, "", "ไม่เดาเซกชันแรก (ว่าง = เซกชันใดก็ได้ จนกว่าจะเลือก)");
  var saved = S.saveAutomation("p_launch", done);
  ok(saved && saved.on, "เผยแพร่แล้วเปิดใช้งาน");
  ok(S.autoTouchesSection(saved, "s_l2"), "ขึ้นในรายการของคอลัมน์นั้น");
});

test("การ์ดแกลเลอรี: ทุกการ์ดสร้างกฎที่มีตัวเริ่มและการกระทำ และอยู่ในหมวดที่มีจริง", function () {
  var A = gal();
  A.TEMPLATES.forEach(function (x, i) {
    var a = A.build("p_launch", i, "s_l2");
    ok(a && a.trigger && a.trigger.type, x.id + " ต้องมีตัวเริ่ม");
    ok(a.paths[0].acts.length > 0, x.id + " ต้องมีการกระทำ");
    ok(["route", "notify", "work"].indexOf(x.cat) >= 0, x.id + " หมวด");
    eq(x.ic.length, 2, x.id + " ไอคอน 2 ตัว");
  });
});
