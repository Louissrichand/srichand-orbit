/* ธ.ค. 2026 — ปิดเบราว์เซอร์แล้วเปิดใหม่ไม่ต้องกด "เข้าสู่ระบบ" เอง: เคยเข้าในเบราว์เซอร์นี้ (มี hint) = พาไป Microsoft อัตโนมัติ
 * ครั้งเดียวต่อแท็บ (กันวน) · ออกจากระบบแล้วไม่พาไปเอง · โหลด app/auth.js เฉพาะใน Node */
if (typeof require === 'function' && typeof process !== 'undefined') {
  (function () {
    var path = require('path');
    if (!global.OrbitAuth) require(path.join(path.resolve(__dirname, '..', '..'), 'app', 'auth.js'));
    function fakeSession() {
      var m = {};
      return {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
        setItem: function (k, v) { m[k] = String(v); },
        removeItem: function (k) { delete m[k]; }
      };
    }
    test('เข้าสู่ระบบอัตโนมัติ: เคยเข้าแล้วพาไป Microsoft ด้วยบัญชีเดิม ครั้งเดียวต่อแท็บ · ไม่เคยเข้า/ออกจากระบบแล้วไม่พาไป', function () {
      var had = Object.prototype.hasOwnProperty.call(global, 'sessionStorage'), old = global.sessionStorage;
      var calls = [];
      var redirect = function (req) { calls.push(req); return { then: function (f) { return f(); } }; };
      try {
        global.sessionStorage = fakeSession();
        localStorage.removeItem('orbit.auth.hint');
        eq(global.OrbitAuth.autoSignIn(redirect), false, 'ไม่เคยเข้าในเบราว์เซอร์นี้ = ไม่พาไป');
        eq(calls.length, 0);

        localStorage.setItem('orbit.auth.hint', 'someone@example.com');
        ok(global.OrbitAuth.autoSignIn(redirect), 'เคยเข้าแล้ว = พาไป');
        eq(calls.length, 1);
        eq(calls[0].loginHint, 'someone@example.com', 'ใช้บัญชีเดิม ไม่ต้องเลือกบัญชี');
        eq(global.OrbitAuth.autoSignIn(redirect), false, 'กลับมาแล้วยังไม่ได้ (ต้องกรอกรหัส/ยกเลิก) ไม่พาไปซ้ำ = ไม่วน');
        eq(calls.length, 1);

        global.sessionStorage = fakeSession();             // แท็บใหม่ / เปิดเบราว์เซอร์ใหม่
        ok(global.OrbitAuth.autoSignIn(redirect), 'แท็บใหม่ลองได้อีกครั้ง');
        eq(calls.length, 2);

        global.sessionStorage = fakeSession();
        global.OrbitAuth.purgeLocal(false);                  // ออกจากระบบ
        eq(global.OrbitAuth.autoSignIn(redirect), false, 'ออกจากระบบแล้วไม่พาไปเข้าเอง');
        eq(calls.length, 2);
      } finally {
        localStorage.removeItem('orbit.auth.hint');
        if (had) global.sessionStorage = old; else delete global.sessionStorage;
      }
    });
  })();
}
