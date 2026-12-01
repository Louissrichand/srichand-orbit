/* Orbit — บันทึกข้อผิดพลาดและกล่องกันพัง (error boundary)
 *
 * - ข้อผิดพลาดที่ไม่มีใครดักไว้ (window error / unhandledrejection) ถูกจดลง localStorage `orbit.errlog`
 *   ไว้ 50 รายการล่าสุด พร้อมหน้า เวลา รุ่น และบรรทัดแรก ๆ ของ stack — ผู้ดูแลคัดลอกส่งทีมซัพพอร์ตได้จากหน้า "ผู้ดูแล"
 * - แจ้งผู้ใช้ด้วย toast ไม่เกินนาทีละครั้ง และไม่บล็อกการใช้งาน
 * - guard(...) ครอบการวาดแต่ละส่วน ถ้าพังจะโชว์กล่อง "ส่วนนี้มีปัญหา" พร้อมปุ่มลองใหม่ แทนหน้าจอว่าง
 *
 * โหลดเป็นไฟล์ต้น ๆ เพื่อให้จับข้อผิดพลาดตอนโหลดไฟล์อื่นได้ด้วย */
/* ตรวจรอบ 2 S8 — กัน clickjacking บน GitHub Pages
 * github.io ส่ง X-Frame-Options / CSP frame-ancestors ไม่ได้ (meta ใช้ frame-ancestors ไม่ได้) เว็บอื่นจึงฝัง Orbit ใน iframe ล่องหนแล้วหลอกให้กดได้
 * ถูกฝังอยู่ = ซ่อนทั้งหน้าแล้วพาหน้าต่างบนสุดมาที่ Orbit ตรง ๆ (Azure Static Web Apps ใช้ header X-Frame-Options: DENY อยู่แล้ว)
 * จำกัดเฉพาะ github.io — ไฟล์ build-artifact/standalone ถูกเปิดในกรอบโดยตั้งใจ */
(function (w) {
  try {
    if (w.top === w.self || !/\.github\.io$/i.test(w.location.hostname)) return;
    w.document.documentElement.style.display = 'none';
    w.top.location.href = w.self.location.href;
  } catch (e) { /* ถูกฝังใน sandbox ที่ห้ามพาหน้าบนไปที่อื่น — ซ่อนค้างไว้ */ }
})(window);

(function (global) {
  'use strict';

  var KEY = 'orbit.errlog';
  var MAX = 50;
  var TOAST_GAP = 60000;
  var lastToast = 0;
  var busy = false;

  function read() {
    try {
      var a = JSON.parse(global.localStorage.getItem(KEY) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function write(a) {
    try { global.localStorage.setItem(KEY, JSON.stringify(a.slice(-MAX))); } catch (e) { /* เต็ม/ปิดไว้ — ข้าม */ }
  }
  function lang() {
    try { return !!(global.I18N && global.I18N.getLang && global.I18N.getLang() === 'en'); } catch (e) { return false; }
  }
  function t(th, en) { return lang() ? en : th; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function stackHead(s) {
    return String(s || '').split('\n').slice(0, 3).map(function (x) { return x.trim(); }).join('\n').slice(0, 400);
  }

  /** จดข้อผิดพลาด quiet = ไม่ต้องขึ้น toast (กรณีโชว์กล่องในหน้าอยู่แล้ว) */
  function log(err, where, quiet) {
    if (busy) return null;
    busy = true;
    try {
      var msg = err && err.message != null ? err.message : String(err);
      var e = {
        t: new Date().toISOString(),
        route: String((global.location && global.location.hash) || '').slice(0, 120),
        v: global.ORBIT_VERSION || '?',
        where: where || 'global',
        msg: String(msg).slice(0, 300),
        stack: stackHead(err && err.stack),
        n: 1
      };
      var a = read();
      var last = a[a.length - 1];
      if (last && last.msg === e.msg && last.where === e.where && last.stack === e.stack) {
        last.n = (last.n || 1) + 1;        // ซ้ำติด ๆ กัน (เช่นวาดใหม่วนซ้ำ) — นับ ไม่เพิ่มแถว
        last.t = e.t;
      } else a.push(e);
      write(a);
      if (!quiet) notifyOnce();
      return e;
    } catch (x) { return null; } finally { busy = false; }
  }

  function notifyOnce() {
    var now = Date.now();
    if (now - lastToast < TOAST_GAP) return;
    if (typeof OrbitGuard.notify !== 'function') return;
    lastToast = now;
    try {
      OrbitGuard.notify(t('มีข้อผิดพลาดบางอย่างเกิดขึ้น ใช้งานต่อได้ ผู้ดูแลดูรายละเอียดได้ที่หน้า “ผู้ดูแล”',
        'Something went wrong. You can keep working; an admin can see details on the Admin page.'));
    } catch (e) { /* ไม่เป็นไร */ }
  }

  /** รันฟังก์ชันแบบกันพัง: พังแล้วจดบันทึก แล้วเรียก fail(err) ให้โชว์กล่องแทน */
  function guard(where, fn, fail) {
    try { return fn(); } catch (e) {
      log(e, where, true);
      if (global.console && console.error) console.error('[Orbit] ' + where, e);
      try { if (fail) fail(e); } catch (e2) { log(e2, where + ':fail', true); }
    }
  }

  function card(where, o) {
    o = o || {};
    return '<div class="err-card" role="alert" data-where="' + esc(where) + '"><div class="err-ic">!</div><div class="err-body">' +
      '<b>' + t('ส่วนนี้มีปัญหา', 'This part has a problem') + '</b>' +
      '<p>' + t('ส่วนอื่นของแอปยังใช้งานได้ ลองใหม่อีกครั้ง ถ้ายังไม่หายกด “แจ้งผู้ดูแล” เพื่อคัดลอกรายละเอียดไปส่งให้ผู้ดูแล',
        'The rest of the app still works. Try again; if it persists, press “Report” to copy the details for your admin.') + '</p>' +
      '<div class="err-acts"><button class="btn btn-primary" data-act="err-retry">' + t('ลองใหม่', 'Retry') + '</button>' +
      '<button class="btn" data-act="err-copy">' + t('แจ้งผู้ดูแล', 'Report') + '</button>' +
      (o.close ? '<button class="btn" data-act="close-drawer">' + t('ปิด', 'Close') + '</button>' : '') +
      '</div></div></div>';
  }

  /** ข้อความล้วนสำหรับคัดลอก (n = เอาล่าสุดกี่รายการ ไม่ใส่ = ทั้งหมด) */
  function dump(n) {
    var a = read();
    if (n) a = a.slice(-n);
    var head = 'Orbit ' + (global.ORBIT_VERSION || '?') + ' · ' + (global.navigator ? global.navigator.userAgent : '') + ' · ' + new Date().toISOString();
    return head + '\n\n' + a.map(function (e) {
      return '[' + e.t + '] ' + e.v + ' ' + e.where + ' ' + (e.route || '') + (e.n > 1 ? ' x' + e.n : '') + '\n' + e.msg + (e.stack ? '\n' + e.stack : '');
    }).join('\n\n');
  }

  function fmt(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return String(iso);
    function p(x) { return (x < 10 ? '0' : '') + x; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  /** หัวข้อในหน้า "ผู้ดูแล" */
  function adminSection() {
    var a = read().slice().reverse();
    var h = '<section class="admin-sec" id="errlogSec"><h3>' + t('บันทึกข้อผิดพลาด', 'Error log') +
      '<span class="admin-count">' + a.length + ' / ' + MAX + '</span>' +
      '<button class="btn btn-sm" data-act="errlog-copy"' + (a.length ? '' : ' disabled') + '>' + t('คัดลอก', 'Copy') + '</button> ' +
      '<button class="btn btn-sm" data-act="errlog-clear"' + (a.length ? '' : ' disabled') + '>' + t('ล้าง', 'Clear') + '</button></h3>';
    if (!a.length) {
      h += '<div class="admin-empty">' + t('ยังไม่มีข้อผิดพลาดบนเครื่องนี้', 'No errors recorded on this device') + '</div>';
    } else {
      h += '<ul class="errlog">';
      a.forEach(function (e) {
        h += '<li><div class="errlog-h"><span class="errlog-t">' + esc(fmt(e.t)) + '</span> <span class="chip">' + esc(e.where) + '</span> ' +
          '<span class="errlog-r">' + esc(e.route || '') + '</span>' + (e.n > 1 ? ' <span class="chip">x' + e.n + '</span>' : '') + '</div>' +
          '<div class="errlog-m">' + esc(e.msg) + '</div>' +
          (e.stack ? '<details><summary>stack</summary><pre>' + esc(e.stack) + '</pre></details>' : '') + '</li>';
      });
      h += '</ul>';
    }
    return h + '</section>';
  }

  var OrbitGuard = global.OrbitGuard = {
    log: log, guard: guard, card: card, dump: dump, adminSection: adminSection,
    list: read, clear: function () { write([]); },
    notify: null            // main.js เสียบฟังก์ชันขึ้น toast ให้
  };

  global.addEventListener('error', function (ev) {
    var m = ev && ev.message;
    if (m && /ResizeObserver loop/.test(m)) return;                 // เสียงรบกวนของเบราว์เซอร์ ไม่ใช่บั๊ก
    if (m === 'Script error.' && !(ev && ev.error)) return;          // ไลบรารีข้ามโดเมน (MSAL) อ่านรายละเอียดไม่ได้
    log((ev && ev.error) || m, 'window.onerror');
  });
  global.addEventListener('unhandledrejection', function (ev) {
    log(ev && ev.reason, 'unhandledrejection');
  });
})(window);
