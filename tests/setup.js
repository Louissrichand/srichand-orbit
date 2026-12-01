/* ตัวช่วยร่วมของเทสต์: fresh() รีเซ็ตข้อมูลเป็นชุดตัวอย่างตั้งต้น และเข้าสู่ระบบเป็น "ฉัน" (ในข้อมูลตั้งต้นเป็นผู้ดูแลระบบ — เทสต์สิทธิ์ใช้ asRole() ตั้งบทบาทเอง)
 * ต้องโหลดหลัง app/store.js */
(function (g) {
  'use strict';

  g.S = g.Store;

  g.fresh = function () {
    g.I18N.setLang('th');
    g.Store.wipeLocal();                     // กลับเป็นข้อมูลตัวอย่างจาก seed()
    /* เทสต์วันทำงานเดิมตรวจเฉพาะเสาร์-อาทิตย์ (ใช้วันในเดือน ธ.ค. 2026 ซึ่งมีวันหยุดราชการ 7 และ 10)
     * จึงปิดวันหยุดไว้เป็นค่าเริ่มต้นของเทสต์ — เทสต์วันหยุดใน holidays.test.js เปิดเอง */
    g.Store.db.settings = g.Store.db.settings || {};
    g.Store.db.settings.holidays = {};
    return g.Store.db;
  };

  /** ตั้งบทบาทของผู้ใช้ปัจจุบัน ("ฉัน") ตรง ๆ ในข้อมูล: admin | member | guest | viewer */
  g.asRole = function (role) {
    g.Store.db.users.filter(function (u) { return u.id === g.Store.db.currentUserId; })[0].role = role;
  };

  /** หางานตัวอย่างตามชื่อ */
  g.taskNamed = function (name) {
    var t = g.Store.db.tasks.filter(function (x) { return x.name === name; })[0];
    if (!t) throw new Error('ไม่พบงานตัวอย่าง: ' + name);
    return t;
  };

  /** เลื่อนวันจากวันนี้ไปข้างหน้าจนถึงวันในสัปดาห์ที่ต้องการ (0=อาทิตย์) ไม่นับวันนี้ — ไว้คำนวณค่าคาดหวังแยกจากโค้ดจริง */
  g.nextDow = function (dow) {
    var d = new Date(g.Store.today() + 'T00:00:00');
    do { d.setDate(d.getDate() + 1); } while (d.getDay() !== dow);
    return g.Store.iso(d);
  };
})(typeof window !== 'undefined' ? window : global);
