/* ตัวรันเทสต์จิ๋ว ไม่พึ่งไลบรารี — ใช้ได้ทั้งใน Node (tests/run.js) และในเบราว์เซอร์ (tests/browser.html)
 *
 * เทสต์เขียนเป็นสคริปต์ธรรมดาที่ใช้ตัวแปรร่วม: test(ชื่อ, ฟังก์ชัน), eq, ok, throws
 * ทุกเทสต์เริ่มจากข้อมูลตั้งต้นสะอาดด้วย fresh() (กำหนดใน tests/setup.js) */
(function (g) {
  'use strict';

  var tests = [];

  function show(v) { try { return JSON.stringify(v); } catch (e) { return String(v); } }

  g.test = function (name, fn) { tests.push({ name: name, fn: fn }); };

  g.eq = function (actual, expected, msg) {
    if (show(actual) !== show(expected)) {
      throw new Error((msg ? msg + ' — ' : '') + 'คาด ' + show(expected) + ' แต่ได้ ' + show(actual));
    }
  };

  g.ok = function (v, msg) { if (!v) throw new Error(msg || 'คาดว่าเป็นจริง แต่ได้ ' + show(v)); };

  g.throws = function (fn, msg) {
    var threw = false;
    try { fn(); } catch (e) { threw = true; }
    if (!threw) throw new Error(msg || 'คาดว่าจะ throw แต่ไม่ throw');
  };

  /** รันทุกเทสต์ตามลำดับที่ลงทะเบียน คืน { passed, failed, results } */
  g.__runTests = function () {
    var results = [], passed = 0, failed = 0;
    tests.forEach(function (t) {
      try {
        if (typeof g.fresh === 'function') g.fresh();
        t.fn();
        passed++;
        results.push({ name: t.name, ok: true });
      } catch (e) {
        failed++;
        results.push({ name: t.name, ok: false, error: e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e) });
      }
    });
    return { passed: passed, failed: failed, results: results };
  };

  g.__testCount = function () { return tests.length; };
})(typeof window !== 'undefined' ? window : global);
