/* ตรวจความปลอดภัย L5 — ออกจากระบบแล้วไม่เหลือบันทึกข้อผิดพลาด/บันทึกการซิงก์ของบัญชีเดิมในเครื่อง
 * โหลด app/auth.js เฉพาะใน Node (ในเบราว์เซอร์ หน้าเทสต์ไม่ได้โหลด auth.js) */
if (typeof require === 'function' && typeof process !== 'undefined') {
  (function () {
    var path = require('path');
    if (!global.OrbitAuth) require(path.join(path.resolve(__dirname, '..', '..'), 'app', 'auth.js'));
    test('L5: purgeLocal (ออกจากระบบ) ล้าง orbit.errlog และ orbit.sync.log ด้วย', function () {
      if (typeof global.sessionStorage === 'undefined') global.sessionStorage = { removeItem: function () {}, getItem: function () { return null; } };
      ['orbit.errlog', 'orbit.sync.log', 'orbit.drafts', 'orbit.auth.hint'].forEach(function (k) { localStorage.setItem(k, '[1]'); });
      localStorage.setItem('orbit.lang', 'th');
      global.OrbitAuth.purgeLocal(false);
      eq(['orbit.errlog', 'orbit.sync.log', 'orbit.drafts', 'orbit.auth.hint'].map(function (k) { return localStorage.getItem(k); }), [null, null, null, null]);
      eq(localStorage.getItem('orbit.lang'), 'th', 'ค่ากำหนดหน้าจอไม่แตะ');
    });
  })();
}
