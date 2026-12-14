/* Orbit — interaction layer
 * routing (hash), event delegation, drag & drop, keyboard, modals
 */
(function (global) {
  'use strict';

  var S = global.Store, R = global.Render, L = global.I18N.t, I = global.Icons.icon;
  var esc = function (s) { return R.esc(s); };

  var $sidebar = document.getElementById('sidebar');
  var $topbar  = document.getElementById('topbar');
  var $view    = document.getElementById('view');
  var $drawer  = document.getElementById('drawer');
  var $dwBack  = document.getElementById('drawerBackdrop');
  var $modal   = document.getElementById('modal');
  var $mdBack  = document.getElementById('modalBackdrop');
  var $toast   = document.getElementById('toast');

  var state = {
    route: { type: 'home' },
    openTaskId: null,
    /* กล่องแจ้งเตือน — แท็บและตัวกรองอยู่แค่ในหน้าจอ (การเรียงกับความหนาแน่นจำไว้ใน db.personal) */
    /* Sprint 2B — open: งานที่กางรายการรวมกลุ่มไว้ (taskId -> true)  snoozed: กำลังดูรายการที่เลื่อนเตือนไว้ */
    inbox: { tab: 'activity', f: {}, open: {}, snoozed: false },
    /* งานของฉัน — เซกชันที่ยุบไว้ และวันที่ปฏิทินกำลังแสดง (มุมมอง/ตัวกรองจำไว้ใน db.personal) */
    mt: { collapsed: {}, calAnchor: null, keep: {} },   // keep = งานที่เพิ่งติ๊กเสร็จในหน้านี้ ยังโชว์ไว้จนกว่าจะออกจากหน้า
    home: { mine: 'upcoming', assigned: 'week', allProjects: false, edit: false },
    reopenAddIn: null,
    sel: {},                 // งานที่ถูกเลือกไว้ (id -> true)
    views: {},               // ตัวกรองต่อโปรเจกต์
    bMore: {},               // บอร์ดใหญ่ — จำนวนการ์ดที่โหลดแล้วต่อคอลัมน์ (projectId -> { ckey: n }) ไม่หดกลับเมื่อแก้งาน
    ganttCollapsed: {},
    ganttScroll: null,
    ganttSearch: null,       // null = ยังไม่เปิดช่องค้นหา, '' = เปิดแต่ยังไม่พิมพ์
    optPage: 'root',         // หน้าย่อยที่เปิดอยู่ในแผงตัวเลือก Gantt
    viewName: 'Gantt',
    viewIcon: '📊',
    suppressHash: false,
    auditFilter: { group: '', q: '' },  // ตัวกรองบันทึกการทำงานในหน้าผู้ดูแล
    /* จัดการองค์กร — แท็บสมาชิก: ค้นหา/ตัวกรอง คนที่เลือก (ทำพร้อมกัน) ตารางบทบาทเปิด/ปิด รายชื่อคนที่ถูกลบ */
    adminUi: { q: '', role: '', status: '', sel: {}, rolesClosed: false, removedOpen: false },
    setTab: 'general',                  // แท็บที่เปิดอยู่ในหน้าตั้งค่าของฉัน
    openThreads: {},         // เธรดความเห็นที่กางอยู่ (รหัสความเห็นแม่ -> true)
    editStory: null,         // ความเห็นที่กำลังแก้อยู่
    flashStory: null,        // ความเห็นที่ต้องเลื่อนไปหาและไฮไลต์ครั้งถัดไปที่วาดแผงงาน
    subView: { sort: 'manual', hideDone: false, mine: false },   // เรียง/กรองงานย่อยในแผงงาน
    /* 2b — มุมมองของโปรเจกต์ */
    svWork: {},              // สำเนาที่กำลังแก้ของแท็บที่บันทึกไว้ (รหัสแท็บ -> มุมมอง) ยังไม่บันทึกทับจนกว่าจะกด
    subOpen: {},             // งานที่กางงานย่อยไว้ในรายการ
    cursor: null,            // งานที่ถูกชี้อยู่ในรายการ (Enter เพิ่มงานต่อจากแถวนี้ Ctrl+↑/↓ ย้ายแถวนี้)
    selAnchor: null,         // จุดเริ่มของการเลือกช่วงด้วย Shift+คลิก
    calx: {},                // วันที่ที่ปฏิทินแต่ละขอบเขตกำลังแสดง
    /* 2c — ค้นหาขั้นสูง เงื่อนไขอยู่แค่ในหน้าจอจนกว่าจะกดบันทึก (ของที่บันทึกแล้วอยู่ใน db.personal) */
    adv: { conds: [], mode: 'list', open: false, help: false, temp: false },   // temp = ตัวกรองจากการ์ดตัวเลข หายเมื่อออกจากหน้าค้นหา
    csv: null,               // ไฟล์ CSV ที่กำลังจับคู่คอลัมน์ { pid, file, text, enc, map }
    /* 3b — คำตอบที่กรอกค้างในหน้าส่งฟอร์ม ตัวแก้ฟอร์ม ตัวแก้ชนิดงาน ตัวแก้เทมเพลตงาน ตัวสร้างรายงานสถานะ */
    ff: null, fe: null, te: null, tte: null, sb: null, np: null, ttSec: null
  };

  /* 4b — ที่เสียบของส่วนขยาย (ดู EXT_API ท้ายไฟล์) */
  var EXT = { acts: [], changes: [], routes: {}, projViews: {}, pfViews: {}, after: [], openRoute: null, deep: [], hooks: {} };

  /* มุมมองที่ทำงานอยู่ของโปรเจกต์
   * อยู่บนแท็บที่บันทึกไว้ = สำเนาของแท็บนั้น (แก้แล้วกด "บันทึกมุมมอง" ถึงจะทับของทีม)
   * อยู่บนแท็บในตัว = มุมมองส่วนตัวของคนนี้ จำลง db.personal เองทุกครั้งที่วาด (ดู persistView) */
  function viewFor(projectId) {
    var r = state.route;
    if (r.type === 'project' && r.id === projectId && r.sv) {
      var sv = S.savedView(projectId, r.sv);
      if (sv) {
        if (!state.svWork[r.sv]) state.svWork[r.sv] = S.fillView(S.clone(sv.view || {}));
        return S.fillView(state.svWork[r.sv]);
      }
    }
    /* View save — ค่าเริ่มต้นของโปรเจกต์ขึ้นกับชนิดมุมมอง สลับชนิดแล้วโหลดใหม่ (ของส่วนตัวถูกจำไว้ทุกครั้งที่วาด) */
    var vk = (r.type === 'project' && r.id === projectId) ? r.view : null;
    if (S.SV_KINDS.indexOf(vk) < 0) vk = null;
    state.viewsKind = state.viewsKind || {};
    if (!state.views[projectId] || (vk && state.viewsKind[projectId] !== vk)) {
      state.views[projectId] = S.projView(projectId, vk);
      if (vk) state.viewsKind[projectId] = vk;
    }
    /* มุมมองที่โหลดมาจากที่บันทึกไว้อาจเก่ากว่าตัวเลือกที่มีตอนนี้ เติมคีย์ที่ขาดทุกครั้ง
     * ถูกกว่าการไล่เช็ค undefined ทีละจุดตอนวาด */
    return S.fillView(state.views[projectId]);
  }

  /** แท็บที่บันทึกไว้ซึ่งมีการแก้ค้างอยู่ (คืนรหัสแท็บ หรือ null) */
  function dirtySv() {
    var r = state.route;
    if (r.type !== 'project' || !r.sv || !state.svWork[r.sv]) return null;
    var sv = S.savedView(r.id, r.sv);
    if (!sv) return null;
    var a = JSON.stringify(S.viewDiff(S.clone(state.svWork[r.sv])));
    var b = JSON.stringify(S.viewDiff(S.fillView(S.clone(sv.view || {}))));
    return a !== b ? r.sv : null;
  }

  /** จำมุมมองส่วนตัวของแท็บในตัวลงข้อมูลกลาง (เงียบ ๆ ไม่วาดใหม่) */
  function persistView() {
    var r = state.route;
    if (r.type !== 'project' || r.sv || !state.views[r.id] || !S.isActive()) return;
    S.setProjView(r.id, state.views[r.id]);
  }

  var $scrim = document.getElementById('sbScrim');

  /** เมนูข้างบนมือถือ — เลื่อนเข้ามาทับ พร้อมฉากทึบให้แตะปิด */
  function setSidebar(open) {
    var sb = document.getElementById('sidebar');
    /* Sprint 1A — ปิดเมนูมือถือแล้วลืมหมวดที่แตะดูค้างไว้ เปิดใหม่ต้องเห็นหมวดของหน้าที่อยู่จริง
     * เดิมแตะดู "กลยุทธ์" แล้วปิดเมนูไปทำงานต่อ เปิดเมนูอีกครั้งยังค้างที่กลยุทธ์ หาเมนูของหน้าปัจจุบันไม่เจอ */
    if (!open && sb.classList.contains('open') && state.navPick) {
      state.navPick = null;
      $sidebar.innerHTML = R.sidebar(state.route, null);
    }
    sb.classList.toggle('open', !!open);
    if ($scrim) $scrim.classList.toggle('open', !!open);
  }
  function closeSidebar() { setSidebar(false); }

  /** จอสัมผัสไม่มี hover — ใช้ตัดสินว่าจะเปิดการลากไหม */
  function isTouch() {
    /* 4b — ลากด้วยนิ้วผ่าน touch.js (กดค้างแล้วลาก) ต้องผ่านตัวจัดการลากชุดเดิมได้ */
    if (global.OrbitTouch && global.OrbitTouch.active) return false;
    try { return global.matchMedia('(hover: none)').matches; } catch (e) { return false; }
  }

  function selCount() { return Object.keys(state.sel).length; }
  function clearSel() { state.sel = {}; }

  /* อัปเดตเฉพาะสิ่งที่เปลี่ยนตอนเลือกงาน
   * ถ้า re-render ทั้งหน้าทุกครั้งที่ติ๊ก จอจะกระตุกและ scroll เด้งกลับด้านบน */
  function updateSelectionUI(id) {
    var on = !!state.sel[id];
    if (id) {
      var nodes = $view.querySelectorAll('.row[data-id="' + id + '"], .card[data-id="' + id + '"], .tr[data-id="' + id + '"], ' +
        '.g-lrow.g-task[data-id="' + id + '"], .g-bar[data-id="' + id + '"], .g-ms[data-id="' + id + '"]');
      Array.prototype.forEach.call(nodes, function (n) {
        if (on) n.classList.add('sel'); else n.classList.remove('sel');
        var box = n.querySelector('.selbox');
        if (box) { if (on) box.classList.add('on'); else box.classList.remove('on'); }
      });
    }
    var html = R.bulkbar(state.sel);
    var bar = $view.querySelector('.bulkbar');
    if (bar && html) bar.outerHTML = html;
    else if (bar) bar.parentNode.removeChild(bar);
    else if (html) $view.insertAdjacentHTML('beforeend', html);
    /* แถบโผล่/หายระหว่างที่ข้อความแจ้งยังค้างอยู่ — ยกหรือลดข้อความตามแถบ (ดู toast) */
    var nb = $view.querySelector('.bulkbar');
    $toast.classList.toggle('above-bulk', !!nb);
    if (nb) $toast.style.setProperty('--bulk-h', nb.getBoundingClientRect().height + 'px');
  }

  /** ล้างการเลือกแล้วเก็บกวาดหน้าจอโดยไม่ต้อง re-render ทั้งหน้า */
  function clearSelUI() {
    state.sel = {};
    syncSelDom();
    updateSelectionUI(null);
  }

  /** Sprint 1A — ทำไฮไลต์ทุกแถวบนจอให้ตรงกับ state.sel
   *  เดิมล้างเฉพาะแถวที่อยู่ใน state.sel ถ้าสถานะถูกล้างไปก่อน (เช่นหลังมอบหมายหลายงาน) แถวยังติดไฮไลต์
   *  จอบอกว่าเลือก 3 งาน แต่คำสั่งถัดไปเห็นว่าไม่ได้เลือกอะไร — ไล่ทุกแถวแทน จอกับสถานะจึงตรงกันเสมอ */
  function syncSelDom() {
    Array.prototype.forEach.call($view.querySelectorAll('.row[data-id], .card[data-id], .tr[data-id], .g-lrow.g-task[data-id], .g-bar[data-id], .g-ms[data-id]'), function (n) {
      var on = !!state.sel[n.dataset.id];
      n.classList.toggle('sel', on);
      var box = n.querySelector('.selbox');
      if (box) box.classList.toggle('on', on);
    });
  }

  /* ---------- toast ---------- */

  var toastTimer = null;
  /* Sprint 1A — ข้อความแจ้งที่มีปุ่ม (ย้อนกลับ) ค้างไว้ 9 วินาที เอาเมาส์ชี้แล้วหยุดนับ
   * เดิมหายใน 3.6 วินาที คนอ่านไม่ทันก็กดไม่ทัน และกล่องยังปล่อยคลิกทะลุไปโดนแถวข้างใต้ (CSS)
   * บอก Ctrl+Z ไว้ข้างปุ่มด้วย (เฉพาะเครื่องที่มีเมาส์/คีย์บอร์ด) คนที่พลาดปุ่มจะรู้ว่ายังย้อนได้ */
  var toastLeft = 0, toastStart = 0;
  function armToast(ms) {
    clearTimeout(toastTimer);
    toastLeft = ms;
    toastStart = Date.now();
    toastTimer = setTimeout(function () { $toast.classList.remove('show'); }, ms);
  }
  /* ข้อความแจ้งเป็น live region (index.html: role=status) — ข้อความผิดพลาด/ไม่มีสิทธิ์ สลับเป็น role=alert ให้อ่านทันที
   * kind: 'err' บังคับเป็นข้อผิดพลาด · ไม่ส่ง = เดาจากถ้อยคำ */
  var TOAST_ERR = /ไม่สำเร็จ|ไม่มีสิทธิ์|ทำไม่ได้|ทำสิ่งนี้ไม่ได้|ผิดพลาด|ล้มเหลว|failed|couldn.t|can.t|cannot|error|permission/i;
  function toast(msg, actionLabel, actionAttr, kind) {
    var err = kind === 'err' || (kind !== 'ok' && TOAST_ERR.test(String(msg || '')));
    $toast.setAttribute('role', err ? 'alert' : 'status');
    $toast.setAttribute('aria-live', err ? 'assertive' : 'polite');
    var kbd = actionAttr === 'undo' && !isTouch() ? ' <span class="toast-kbd">Ctrl+Z</span>' : '';
    $toast.innerHTML = '<span class="toast-msg">' + R.esc(msg) + '</span>' +
      (actionLabel ? ' <button data-act="' + actionAttr + '">' + R.esc(actionLabel) + '</button>' + kbd : '');
    $toast.classList.toggle('has-act', !!actionLabel);
    /* แถบแก้หลายงานอยู่ตำแหน่งเดียวกับกล่องแจ้งเตือน (ล่างกลางจอ) — ข้อความ "ทำไม่ได้เพราะ…" ทับปุ่มในแถบ
     * มีแถบอยู่ = ยกกล่องแจ้งเตือนขึ้นไปเหนือแถบ (styles.css .toast.above-bulk) */
    var bb = document.querySelector('.bulkbar');
    $toast.classList.toggle('above-bulk', !!bb);
    if (bb) $toast.style.setProperty('--bulk-h', bb.getBoundingClientRect().height + 'px');
    $toast.classList.add('show');
    armToast(actionLabel ? 9000 : 4500);
  }
  $toast.addEventListener('mouseenter', function () {
    if (!$toast.classList.contains('show')) return;
    clearTimeout(toastTimer);
    toastLeft = Math.max(2000, toastLeft - (Date.now() - toastStart));
  });
  $toast.addEventListener('mouseleave', function () {
    if ($toast.classList.contains('show') && !$toast.contains(document.activeElement)) armToast(toastLeft);
  });
  /* WCAG 2.2.1 — ปุ่มในข้อความแจ้ง (ย้อนกลับ) ต้องกดทันด้วยคีย์บอร์ด: โฟกัสอยู่ในกล่อง = หยุดนับเวลา ออกจากกล่องค่อยนับต่อ
   * กดปุ่มแล้วกล่องหาย = โฟกัสกลับไปที่เดิมก่อนเข้ากล่อง */
  var toastFrom = null;
  $toast.addEventListener('focusin', function (e) {
    if (!$toast.contains(e.relatedTarget)) toastFrom = global.A11y.describe(e.relatedTarget);
    if (!$toast.classList.contains('show')) return;
    clearTimeout(toastTimer);
    toastLeft = Math.max(2000, toastLeft - (Date.now() - toastStart));
  });
  $toast.addEventListener('focusout', function (e) {
    if ($toast.contains(e.relatedTarget)) return;
    if ($toast.classList.contains('show') && !$toast.matches(':hover')) armToast(toastLeft);
  });
  $toast.addEventListener('click', function () {
    var back = toastFrom;
    setTimeout(function () { if (back && global.A11y.lost()) global.A11y.restore(back); }, 0);
  });

  /* ---------- theme ---------- */

  /** ตั้งภาษาให้ตรงกับที่ผู้ใช้เลือก ถ้ายังไม่เคยเลือกให้เดาจากเบราว์เซอร์
   *
   * ธีมกับภาษาเป็นค่าของแต่ละคน ไม่ใช่ของฐานข้อมูล
   * ในโหมดทีมทุกคนใช้ข้อมูลก้อนเดียวกัน ถ้าเก็บรวมจะเปลี่ยนตามกันหมด */
  function applyLang() {
    /* ลำดับ: ที่ตัวเองเลือก > ที่เลือกไว้ที่หน้าเข้าสู่ระบบ > ค่าเริ่มต้นขององค์กร (ผู้ดูแลตั้ง) > ไทย */
    global.I18N.setLang(S.pref('lang') || global.I18N.gateLang() || (S.db.settings && S.db.settings.orgLang) || global.I18N.detect());
  }

  function applyTheme() {
    var th = S.pref('theme') || 'auto';
    if (th === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', th);

    /* โหมดแน่นกับเลขบรรทัดเป็นคลาสบน body แล้วให้ CSS จัดการต่อ */
    document.body.classList.toggle('compact', !!S.pref('compact'));
    document.body.classList.toggle('rownum', !!S.pref('rowNumbers'));
  }

  /* ---------- hash routing ---------- */

  function buildHash() {
    var r = state.route, parts;
    if (r.type === 'project') parts = ['project', r.id, r.sv || r.view].concat(r.view === 'pages' && r.page ? [r.page] : (r.view === 'embed' && r.embed ? [r.embed] : []));
    else if (r.type === 'pages') parts = r.page ? ['pages', r.page] : ['pages'];
    else if (r.type === 'portfolio') parts = ['portfolio', r.id, r.sv || r.view || 'list'];
    else if (r.type === 'team') parts = ['team', r.id, r.view || 'overview'];
    else if (r.type === 'goals') parts = ['goals', r.view || 'company'];
    else if (r.type === 'goal') parts = ['goal', r.id];
    else if (r.type === 'search') parts = r.ss ? ['saved', r.ss] : (r.q ? ['search', encodeURIComponent(r.q)] : ['search']);
    else if (r.type === 'tag') parts = ['tag', encodeURIComponent(r.name)];
    else if (r.type === 'noaccess') parts = ['project', r.id];
    else if (r.type === 'trash' && r.pid) parts = ['trash', r.pid];
    else if (r.type === 'profile') parts = ['profile', r.id];
    else if (r.type === 'form') parts = ['form', r.id];
    else if (r.type === 'admin') parts = ['admin', r.view || 'members'];     // จัดการองค์กร — จำแท็บใน URL
    else if (EXT.routes[r.type]) parts = EXT.routes[r.type].hash(r);
    else parts = [r.type];
    if (state.openTaskId) parts.push(state.openTaskId);
    return '#/' + parts.join('/');
  }

  /* กลับจากหน้าล็อกอิน Microsoft ผลจะมาใน hash (#code=...&state=...)
   * ต้องปล่อยไว้ให้ MSAL อ่านก่อน ถ้าเขียนทับเป็น #/home การล็อกอินจะหายเงียบ
   * MSAL ล้าง hash เองเมื่ออ่านเสร็จ จากนั้นค่อยกลับมาตั้งเส้นทางตามปกติ */
  function authResponseInHash() {
    var h = global.location.hash || '';
    return /^#\/?(?:.*&)?(?:code|error)=/.test(h) && h.indexOf('state=') !== -1;
  }

  function syncHash() {
    if (authResponseInHash()) return;
    var want = buildHash();
    if (global.location.hash === want) return;
    state.suppressHash = true;
    /* จำที่อยู่ที่แอปเขียนเอง — hashchange ของมันมาหลัง setTimeout ได้ (ลำดับระหว่างคิวไม่แน่นอนตอนเครื่องยุ่ง)
     * เดิมตอนนั้นตัวรับวาดทั้งแอปใหม่ทับระหว่างพิมพ์ค้นหา (ช่องค้นหาด้านบนถูกสร้างใหม่) */
    global.location.hash = want;
    state.syncedHash = global.location.hash;          // ค่าที่เบราว์เซอร์เก็บจริง (ตัวอักษรไทยถูกเข้ารหัส %E0…)
    setTimeout(function () { state.suppressHash = false; }, 0);
  }

  /* ลิงก์ตรงถึงความเห็นต่อท้ายด้วย /c_<รหัสความเห็น> และลิงก์สั้นถึงงาน #/task/<รหัสงาน>
   * เดิม #/task/... อ่านได้เฉพาะตอนเปิดแอปครั้งแรก คนที่เปิดแอปค้างไว้แล้ววางลิงก์ลงช่องที่อยู่
   * จะไม่เกิดอะไรขึ้นเลย เพราะตัวรับ hashchange ไม่รู้จักรูปแบบนี้ */
  function readHash() {
    if (authResponseInHash()) return null;
    var raw = (global.location.hash || '').replace(/^#\/?/, '');
    if (!raw) return null;
    var seg = raw.split('/').filter(function (s) { return s !== ''; });
    if (!seg.length) return null;

    var storyId = null;
    if (seg[seg.length - 1].indexOf('c_') === 0) storyId = seg.pop().slice(2);
    if (!seg.length) return null;
    var taskId = null;
    if (seg[seg.length - 1].indexOf('t_') === 0) taskId = seg.pop();

    var out = routeOf(seg, taskId);
    if (out) out.storyId = storyId;
    return out;
  }

  /** งานที่เปิดจากลิงก์สั้น — พาไปโปรเจกต์แรกของงานที่เข้าได้ ไม่มีก็ไปงานของฉัน */
  function homeRouteOf(taskId) {
    var homes = S.projectsOfTask(taskId).filter(function (x) { return S.projectAccess(x.project.id); });
    if (homes.length) {
      var pid = homes[0].project.id;
      var okV = S.shownViews(pid);
      var dv = S.viewAlias(homes[0].project.defaultView);
      return { type: 'project', id: pid, view: okV.indexOf(dv) >= 0 ? dv : okV[0] };
    }
    return { type: 'mytasks' };
  }

  function routeOf(seg, taskId) {
    var type = seg.length ? seg[0] : 'task';
    /* 4b — หน้าที่ส่วนขยายลงทะเบียนไว้ (ภาระงาน ไทม์ชีต รายงาน) */
    if (EXT.routes[type]) {
      var xr = EXT.routes[type].parse(seg);
      return xr ? { route: xr, taskId: taskId } : null;
    }
    if (type === 'task') {
      if (!taskId || !S.task(taskId)) return null;
      return { route: homeRouteOf(taskId), taskId: taskId };
    }
    if (type === 'project' && seg[1]) {
      var p = S.project(seg[1]);
      if (!p) return null;
      var oldTl = seg[2] === 'timeline';
      if (oldTl) seg[2] = 'gantt';          // ไทม์ไลน์รวมเข้าแกนต์แล้ว (ลิงก์เก่า — แก้ที่อยู่ให้เป็น /gantt ด้วย)
      /* ยอมเฉพาะมุมมองที่โปรเจกต์นี้เปิดอยู่ ลิงก์เก่าที่ชี้ไปมุมมองที่ถูกปิดแล้ว
       * ต้องตกไปมุมมองแรกที่เหลือ ไม่ใช่เปิดมาแล้วเจอหน้าว่าง */
      var okViews = S.shownViews(seg[1]);
      /* แท็บที่บันทึกไว้อยู่ในตำแหน่งเดียวกับมุมมอง (#/project/<id>/v_…) */
      var svId = seg[2] && seg[2].indexOf('v_') === 0 ? seg[2]
        : (!seg[2] && p.defaultTab ? p.defaultTab : null);
      var sv = svId ? S.savedView(seg[1], svId) : null;
      var dtt = !seg[2] && !sv ? S.defaultTabTarget(seg[1]) : null;      // เก็บตก 2 — หน้า/สื่อฝังเป็นแท็บเริ่มต้น
      if (dtt && dtt.type === 'page') return { route: { type: 'project', id: seg[1], view: 'pages', page: dtt.key }, taskId: taskId };
      if (dtt && dtt.type === 'embed' && !S.viewHidden('embed')) return { route: { type: 'project', id: seg[1], view: 'embed', embed: dtt.key }, taskId: taskId };
      if (sv) return { route: { type: 'project', id: seg[1], view: S.viewAlias(sv.kind || 'list'), sv: sv.id }, taskId: taskId };
      var tabPg = seg[2] === 'pages' && seg[3] ? S.pageLoc(seg[3]) : null;
      if (seg[2] === 'embed' && seg[3] && S.projectEmbeds(seg[1]).some(function (e) { return e.id === seg[3]; })) return { route: { type: 'project', id: seg[1], view: 'embed', embed: seg[3] }, taskId: taskId };
      if (seg[2] === 'pages' && (okViews.indexOf('pages') >= 0 || (tabPg && tabPg.project && tabPg.project.id === seg[1] && tabPg.page.tab))) return { route: { type: 'project', id: seg[1], view: 'pages', page: seg[3] && S.pageLoc(seg[3]) ? seg[3] : null }, taskId: taskId };
      var v = seg[2] || S.viewAlias(p.defaultView) || okViews[0];
      /* UX ธ.ค. ข้อ 24 — แท็บที่โปรเจกต์ไม่มี (#/project/p/gantt) ไปมุมมองเริ่มต้น และแก้ที่อยู่ให้ตรง (fixHash) */
      var vBad = okViews.indexOf(v) < 0;
      if (vBad) v = okViews.indexOf(S.viewAlias(p.defaultView)) >= 0 ? S.viewAlias(p.defaultView) : okViews[0];
      return { route: { type: 'project', id: seg[1], view: v }, taskId: taskId, fixHash: (vBad && !!seg[2]) || oldTl };
    }
    if (type === 'portfolio' && seg[1]) {
      var pfx = S.portfolio(seg[1]);
      if (!pfx) return null;
      /* 4a — แท็บที่บันทึกไว้ #/portfolio/<id>/pv_… และแท็บเริ่มต้นเมื่อไม่ระบุ */
      var pvId = seg[2] && seg[2].indexOf('pv_') === 0 ? seg[2] : (!seg[2] && pfx.defaultTab ? pfx.defaultTab : null);
      if (pvId && S.pfSavedView(seg[1], pvId)) return { route: { type: 'portfolio', id: seg[1], view: 'list', sv: pvId }, taskId: taskId };
      var pv = seg[2] || 'list';
      var pok = R.PF_TABS.some(function (x) { return x[0] === pv; });
      return { route: { type: 'portfolio', id: seg[1], view: pok ? pv : 'list' }, taskId: taskId };
    }
    /* 4a — ทีม #/team/<id>/<แท็บ> หน้ารวมทีม #/teams เป้าหมาย #/goals/<แท็บ> และ #/goal/<id> */
    if (type === 'team' && seg[1]) {
      if (!S.team(seg[1])) return null;
      var tv = R.TEAM_TABS.some(function (x) { return x[0] === seg[2]; }) ? seg[2] : 'overview';
      return { route: { type: 'team', id: seg[1], view: tv }, taskId: taskId };
    }
    if (type === 'teams') return { route: { type: 'teams' }, taskId: taskId };
    if (type === 'goals') return { route: { type: 'goals', view: seg[1] || 'company' }, taskId: taskId };
    if (type === 'goal' && seg[1]) return { route: { type: 'goal', id: seg[1] }, taskId: taskId };
    if (type === 'search') {
      var sq = '';
      try { sq = seg[1] ? decodeURIComponent(seg[1]) : ''; } catch (e) { sq = seg[1] || ''; }
      return { route: { type: 'search', q: sq }, taskId: taskId };
    }
    /* 2c — การค้นหาที่บันทึกไว้ #/saved/<id> และหน้าแท็ก #/tag/<ชื่อ> */
    if (type === 'saved' && seg[1]) {
      var ssv = S.savedSearch(seg[1]);
      if (!ssv) return null;
      return { route: { type: 'search', q: ssv.q, ss: ssv.id }, taskId: taskId, ss: ssv };
    }
    if (type === 'tag' && seg[1]) {
      var tg;
      try { tg = decodeURIComponent(seg[1]); } catch (e2) { tg = seg[1]; }
      return { route: { type: 'tag', name: tg }, taskId: taskId };
    }
    if (type === 'trash' && seg[1] && S.project(seg[1])) {
      return { route: { type: 'trash', pid: seg[1] }, taskId: taskId };
    }
    if (type === 'profile') {
      /* ไม่ระบุใคร = โปรไฟล์ของตัวเอง ทำให้ลิงก์ #/profile ใช้ได้กับทุกคน */
      var uid = seg[1] || (S.me() && S.me().id);
      if (!S.user(uid)) return null;
      return { route: { type: 'profile', id: uid }, taskId: taskId };
    }
    /* 3b — หน้าส่งฟอร์ม #/form/<id> */
    if (type === 'form' && seg[1]) return { route: { type: 'form', id: seg[1] }, taskId: taskId };
    /* 3c — หน้าเอกสาร #/pages[/<id>] และลิงก์ตรง #/page/<id> (หน้าของโปรเจกต์พาไปแท็บหน้าของโปรเจกต์) */
    if (type === 'pages') return { route: { type: 'pages', page: seg[1] && S.pageLoc(seg[1]) ? seg[1] : null }, taskId: taskId };
    if (type === 'page' && seg[1]) {
      var pgl = S.pageLoc(seg[1]);
      if (!pgl) return null;
      return { route: pgl.project ? { type: 'project', id: pgl.project.id, view: 'pages', page: seg[1] } : { type: 'pages', page: seg[1] }, taskId: taskId };
    }
    if (type === 'admin') {          // จัดการองค์กร #/admin/<แท็บ> — แท็บที่ไม่มีแล้ว (เช่น settings) ตกไปแท็บสมาชิก
      var av = R.ADMIN_TABS.some(function (x) { return x[0] === seg[1]; }) ? seg[1] : 'members';
      return { route: { type: 'admin', view: av }, taskId: taskId };
    }
    if (['home', 'mytasks', 'inbox', 'calendar', 'projects', 'trash', 'portfolios'].indexOf(type) >= 0) {
      return { route: { type: type }, taskId: taskId };
    }
    return null;
  }

  global.addEventListener('hashchange', function () {
    var mine = !!state.syncedHash && global.location.hash === state.syncedHash;      // ที่อยู่ที่แอปเพิ่งเขียนเอง (syncHash)
    if (!mine) state.syncedHash = null;              // ผู้ใช้ย้อนกลับ/ไปข้างหน้า/วางลิงก์ — ลืมค่าที่จำไว้
    if (state.suppressHash || mine) return;
    var parsed = readHash();
    if (!parsed) return;
    state.route = parsed.route;
    loadSavedSearch(parsed.ss);
    var prevTask = state.openTaskId;
    state.openTaskId = parsed.taskId && S.task(parsed.taskId) &&
      (!S.canSeeTask || S.canSeeTask(parsed.taskId)) ? parsed.taskId : null;
    if (state.openTaskId && state.openTaskId !== prevTask) resetDrawerState();
    focusStory(parsed.storyId);
    clearSel();
    renderAll(true);
    /* UX ธ.ค. ข้อ 24 — ที่อยู่ชี้แท็บที่ไม่มี: แทนที่ด้วยที่อยู่ของหน้าที่เปิดจริง (replace ไม่เพิ่มประวัติ กดย้อนกลับไม่วนมาหน้าเดิม) */
    if (parsed.fixHash) {
      var fixTo = buildHash();
      if (global.location.hash !== fixTo) {
        state.suppressHash = true;
        global.location.replace(global.location.pathname + global.location.search + fixTo);
        setTimeout(function () { state.suppressHash = false; }, 0);
      }
    }
  });

  /** เปิดแผงงานมาที่ความเห็นนี้ — กางเธรดถ้าเป็นคำตอบ แล้วเลื่อนไปหาพร้อมไฮไลต์ */
  function focusStory(storyId) {
    if (!storyId) return;
    var st = S.story(storyId);
    if (!st || st.taskId !== state.openTaskId) return;
    state.actTab = 'comments';
    if (st.parentId) state.openThreads[st.parentId] = true;
    state.flashStory = storyId;
  }

  /* ---------- render ---------- */

  /* Sprint 3 — ซ่อนสิ่งที่ "ดูเหมือนกดได้แต่จะโดนปฏิเสธ" ตามสิทธิ์
   * คนที่ดูอย่างเดียว/แสดงความเห็นได้ เห็นช่องติ๊กและช่องแก้วันที่/ผู้รับผิดชอบ/ความสำคัญเหมือนคนแก้ได้ กดแล้วเด้ง "ไม่มีสิทธิ์"
   * ทำที่เดียวหลังวาดหน้า (ใช้ S.can ตัวเดียวกับด่าน allowed) ไม่ต้องไล่แก้ทุกจุดที่ออกปุ่มพวกนี้ ช่องติ๊กเป็น disabled ช่องแก้ไม่มี data-act */
  function dropDeniedAffordances(root) {
    if (!root) return;
    var can = Object.create(null);          // งานเดียวมีหลายเซลล์ — ถามสิทธิ์ครั้งเดียวต่องาน
    Array.prototype.forEach.call(root.querySelectorAll('[data-act="edit-cell"],[data-act="toggle"]'), function (el) {
      var tid = el.dataset.id;
      if (!tid) return;
      if (!(tid in can)) can[tid] = S.can('write', tid);
      if (can[tid]) return;
      el.classList.add('ro');
      if (el.dataset.act === 'toggle') el.disabled = true;
      else {
        el.removeAttribute('data-act');
        /* เซลล์ที่ render.js ใส่ role/tabindex/ชื่อไว้แล้ว (a11yCell) — แก้ไม่ได้ก็ไม่ใช่ปุ่ม */
        el.removeAttribute('role'); el.removeAttribute('tabindex'); el.removeAttribute('aria-label');
      }
    });
  }

  /* ---------- ตรวจรอบ 2 (P6): คีย์บอร์ดเข้าถึงหัวคอลัมน์และเซลล์ที่แก้ได้ ----------
   * หัวคอลัมน์เรียง (th-sortable) เซลล์แก้ไข (td-edit) และยอดรวมท้ายคอลัมน์ (td-foot) เป็น div ที่รับแค่เมาส์
   * ใส่ role="button" + tabindex + ชื่อให้โปรแกรมอ่านหน้าจอ และให้ Enter/Space ทำงานเหมือนคลิก
   * หัวคอลัมน์ Tab ถึงเสมอ ส่วนเซลล์ในตารางหลายพันแถว Tab ถึงเฉพาะแถวที่เคอร์เซอร์คีย์บอร์ดอยู่ (j/k) ไม่งั้นต้องกด Tab หลายพันครั้ง */
  /* เซลล์ในแถวรายการ render.js ใส่ role/tabindex/ชื่อมาแล้ว (a11yCell) — ตรงนี้เหลือหัวคอลัมน์ ยอดรวมท้ายคอลัมน์ และเซลล์ที่ยังไม่มี role */
  var A11Y_SEL = '.th-sortable[data-act]:not([role]), .td-edit[data-act]:not([role]), .td-foot[data-act]:not([role])';
  /* WCAG 1.3.1/4.1.2 — เซลล์บอกชื่อคอลัมน์ด้วย ("กำหนดส่ง: 8 ธ.ค." / "กำหนดส่ง: ว่าง — เพิ่มวันที่") ไม่ใช่ "แก้ไข" หรือ "—" */
  function colNames(tbl) {
    var head = tbl && tbl.querySelector('.tbl-head');
    if (!head) return null;
    return Array.prototype.map.call(head.children, function (th) {
      var n = th.querySelector('.th-nm');
      return ((n || th).textContent || '').replace(/\s+/g, ' ').trim();
    });
  }
  function cellLabel(el, names) {
    var row = el.parentNode;
    if (!names || !row || !row.classList || !row.classList.contains('tr')) return '';
    var col = names[Array.prototype.indexOf.call(row.children, el)];
    if (!col) return '';
    var v = global.A11y.textOf(el, '.avatar');
    if (!v || v === '—') v = el.querySelector('.cell-date-empty') ? L('ว่าง — เพิ่มวันที่') : L('ว่าง — เพิ่มค่า');
    return col + ': ' + v;
  }
  function enhanceA11y(root) {
    if (!root || !root.querySelectorAll) return;
    var list = root.querySelectorAll(A11Y_SEL);
    if (root.matches && root.matches(A11Y_SEL)) list = [root];
    var names = null;
    if (list.length) {
      var tbl = root.closest ? root.closest('.tbl') : null;
      names = colNames(tbl || $view.querySelector('.tbl'));
    }
    Array.prototype.forEach.call(list, function (el) {
      if (el.getAttribute('role')) return;
      el.setAttribute('role', 'button');
      var head = el.classList.contains('th-sortable');
      var inCur = !!(el.closest && el.closest('.tr.cursor'));
      el.setAttribute('tabindex', head || inCur ? '0' : '-1');
      if (!el.getAttribute('aria-label')) {
        var nm = head ? '' : cellLabel(el, names);
        if (!nm) nm = (el.getAttribute('title') || el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!nm) nm = L('แก้ไข');
        el.setAttribute('aria-label', nm.slice(0, 120));
      }
    });
    /* tabindex ของช่องติ๊ก/เซลล์ตามแถวที่เคอร์เซอร์อยู่มากับ HTML แล้ว (render.js listRow) ไม่ต้องไล่ทุกแถวหลังวาด */
    global.A11y.patch(root);
  }
  /** แถวในรายการ: ชื่องาน Tab ถึงทุกแถว · ช่องติ๊กและเซลล์ Tab ถึงเฉพาะแถวที่เคอร์เซอร์อยู่ (ตาราง 2,000 แถวไม่ต้องกด Tab หลายพันครั้ง)
   *  ทีละแถว — setCursor เรียกเฉพาะแถวเก่ากับแถวใหม่ (เดิมไล่ทุกแถวทุกครั้งที่ขยับเคอร์เซอร์ ~24 ms ที่ 2,000 งาน) */
  function rowTabStops(row) {
    if (!row || !row.matches || !row.matches('.tr[data-id]')) return;
    var v = row.classList.contains('cursor') ? '0' : '-1';
    var cs = row.querySelectorAll('.td-edit[role="button"], .td-foot[role="button"], .check');
    for (var i = 0; i < cs.length; i++) if (cs[i].getAttribute('tabindex') !== v) cs[i].setAttribute('tabindex', v);
  }
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var t = e.target;
    if (!t || !t.getAttribute || t.getAttribute('role') !== 'button' || !t.hasAttribute('data-act')) return;
    if (t.matches('button, a, input, textarea, select') || t.isContentEditable) return;
    e.preventDefault();
    t.click();
  }, true);

  /* ---------- ตรวจรอบ 2 (P1): วาดมุมมองรายการแบบเปลี่ยนเฉพาะแถว ----------
   *
   * เดิมทุกการแก้ไขวาดตารางใหม่ทั้งก้อน (2,000 งาน ≈ 40,000 องค์ประกอบ) แม้แก้ชื่องานเดียว
   * ตอนนี้ยังสร้างสตริง HTML ทั้งหน้าเหมือนเดิม (ถูก: ~25 ms) แต่เทียบกับของรอบก่อนแถวต่อแถว
   * แล้วสลับเฉพาะแถวที่เปลี่ยน ส่วนอื่นของหน้าไม่ถูกแตะ — ผลลัพธ์บนจอเหมือนวาดใหม่ทั้งหมดทุกประการ
   * ถ้าโครงสร้างอื่นเปลี่ยน (หัวตาราง จำนวนแถว ยอดรวม ส่วนหัวกลุ่ม ฯลฯ) หรือมีแถวเปลี่ยนมากเกินไป
   * หรือเนื้อ DOM ไม่ตรงกับที่จำไว้ จะถอยกลับไปวาดใหม่ทั้งหน้าเหมือนเดิม */
  var ROW_END = '<div class="td td-add"></div></div>';
  var ROW_MAX_PATCH = 60;
  var rowCache = null;          // { key, text[], rows[], first }
  function splitRows(html) {
    var text = [], rows = [], pos = 0;
    for (;;) {
      var i = html.indexOf('<div class="tr', pos);
      while (i >= 0 && html.charAt(i + 14) !== '"' && html.charAt(i + 14) !== ' ') i = html.indexOf('<div class="tr', i + 14);
      if (i < 0) break;
      var e = html.indexOf(ROW_END, i);
      if (e < 0) break;
      e += ROW_END.length;
      text.push(html.slice(pos, i));
      rows.push(html.slice(i, e));
      pos = e;
    }
    text.push(html.slice(pos));
    return { text: text, rows: rows };
  }
  function rowClassOf(rowHtml) {
    var m = rowHtml.match(/^<div class="([^"]*)"/);
    return m ? m[1] : null;
  }
  /** วาดมุมมองรายการ — คืน true ถ้าสลับเฉพาะแถวสำเร็จ */
  function paintListView(html, key) {
    var sp = splitRows(html);
    var c = rowCache;
    var els = null;
    var ok = c && c.key === key && c.first && c.first === $view.firstElementChild &&
      sp.rows.length === c.rows.length && sp.text.length === c.text.length;
    if (ok) {
      els = $view.querySelectorAll('.tr');
      ok = els.length === sp.rows.length;
    }
    if (ok) for (var t = 0; t < sp.text.length; t++) if (sp.text[t] !== c.text[t]) { ok = false; break; }
    var diff = [];
    if (ok) {
      var dirty = {};
      Array.prototype.forEach.call($view.querySelectorAll('.pop, input, textarea, select, [contenteditable]'), function (n) {
        var r = n.closest('.tr');   // ตัวที่ไม่ได้อยู่ในแถวข้ามไป
        for (var k = 0; k < els.length && r; k++) if (els[k] === r) { dirty[k] = true; break; }
      });
      for (var i = 0; i < sp.rows.length && ok; i++) {
        if (sp.rows[i] !== c.rows[i] || dirty[i] || els[i].className !== rowClassOf(sp.rows[i])) {
          diff.push(i);
          if (diff.length > ROW_MAX_PATCH) ok = false;
        }
      }
    }
    if (!ok) {
      $view.innerHTML = html;
      dropDeniedAffordances($view);
      enhanceA11y($view);
      rowCache = { key: key, text: sp.text, rows: sp.rows, first: $view.firstElementChild };
      return false;
    }
    var tpl = document.createElement("template");
    diff.forEach(function (i) {
      tpl.innerHTML = sp.rows[i];
      var ne = tpl.content.firstElementChild;
      els[i].parentNode.replaceChild(ne, els[i]);
      dropDeniedAffordances(ne);
      enhanceA11y(ne);
    });
    rowCache = { key: key, text: sp.text, rows: sp.rows, first: c.first };
    return true;
  }

  /* กล่องกันพัง — วาดส่วนไหนพัง โชว์การ์ด "ส่วนนี้มีปัญหา" พร้อมปุ่มลองใหม่ ส่วนที่เหลือของแอปยังใช้ได้ */
  function renderViewBody() {
    return global.OrbitGuard.guard('view', renderViewBodyRaw, function () {
      $view.innerHTML = global.OrbitGuard.card('view');
    });
  }

  /* ---------- บอร์ดใหญ่ (ธ.ค. 2026) — การ์ดทีละชุด + จำตำแหน่งเลื่อนของแต่ละคอลัมน์ ----------
   * render.js วาดคอลัมน์ละ 50 ใบแรก (R.BOARD_PAGE) ปุ่ม "แสดงอีก" ท้ายคอลัมน์โหลดชุดถัดไปต่อท้ายโดยไม่วาดทั้งบอร์ดใหม่
   * เลื่อนลงใกล้ท้ายคอลัมน์ = โหลดเอง (IntersectionObserver) แบบ Asana ปุ่มยังอยู่ให้กดด้วยคีย์บอร์ด หรือเมื่อเบราว์เซอร์ไม่มี IO
   * ทุกการแก้งานวาดบอร์ดใหม่ทั้งก้อน — เดิมคอลัมน์เด้งกลับบนสุดทุกครั้ง ตอนนี้จำ scrollTop ของแต่ละคอลัมน์แล้วคืนให้ */
  function boardRouteKey() {
    var r = state.route;
    return r.type === 'project' && r.view === 'board' ? r.id + '/' + (r.sv || '') : null;
  }
  function boardScrollSnap() {
    var at = boardRouteKey();
    if (!at || !$view.querySelector('.board')) return null;
    var cols = {};
    Array.prototype.forEach.call($view.querySelectorAll('.board .col-body[data-ckey]'), function (b) {
      if (b.scrollTop) cols[b.dataset.ckey] = b.scrollTop;
    });
    return { at: at, cols: cols };
  }
  function restoreBoardScroll(snap) {
    if (!snap || snap.at !== boardRouteKey()) return;
    Array.prototype.forEach.call($view.querySelectorAll('.board .col-body[data-ckey]'), function (b) {
      var y = snap.cols[b.dataset.ckey];
      if (y) b.scrollTop = y;
    });
  }
  var moreObs = [];
  function watchBoardMore() {
    moreObs.forEach(function (o) { o.disconnect(); });
    moreObs = [];
    Array.prototype.forEach.call($view.querySelectorAll('.board .col-more'), observeMore);
  }
  function observeMore(btn) {
    if (!global.IntersectionObserver) return;
    var body = btn.closest('.col-body');
    if (!body) return;
    /* คอลัมน์ที่เลื่อนในตัวเอง (บอร์ดปกติ) ดูจากคอลัมน์ · แถว swimlane ไม่เลื่อนในตัว ดูจากหน้าจอหลัก */
    var root = body.scrollHeight > body.clientHeight + 1 ? body : $view;
    var o = new IntersectionObserver(function (ents) {
      for (var i = 0; i < ents.length; i++) {
        if (ents[i].isIntersecting && ents[i].target.isConnected) { o.disconnect(); boardLoadMore(ents[i].target); return; }
      }
    }, { root: root, rootMargin: '0px 0px 600px 0px' });
    o.observe(btn);
    moreObs.push(o);
  }
  /** ให้คอลัมน์นี้วาดอย่างน้อย n ใบ (ตอนโหลดเพิ่ม และตอนวาง/เพิ่มงานตรงรอยต่อที่ยังไม่โหลด) */
  function boardKeep(pid, ckey, n) {
    if (!pid || !ckey) return;
    var m = state.bMore[pid] || (state.bMore[pid] = {});
    if (!(m[ckey] >= n)) m[ckey] = n;
  }
  function boardLoadMore(btn) {
    var r = state.route;
    if (r.type !== 'project' || r.view !== 'board' || !btn || !btn.isConnected) return;
    var body = btn.closest('.col-body');
    if (!body) return;
    var key = btn.dataset.key;
    var from = body.querySelectorAll(':scope > .card[data-id]').length;
    var out = R.boardMore(r.id, viewFor(r.id), state.sel, key, from, from + R.BOARD_PAGE);
    if (!out) return;
    boardKeep(r.id, key, from + R.BOARD_PAGE);
    var hadFocus = document.activeElement === btn;
    var tpl = document.createElement('template');
    tpl.innerHTML = out.html;
    var nodes = Array.prototype.slice.call(tpl.content.children);
    btn.parentNode.replaceChild(tpl.content, btn);
    nodes.forEach(function (n) { dropDeniedAffordances(n); enhanceA11y(n); });
    var last = nodes[nodes.length - 1];
    var next = last && last.classList.contains('col-more') ? last : null;
    /* ปุ่ม "+ เพิ่มงาน" ล่างคอลัมน์ — งานใหม่ต่อจากการ์ดใบสุดท้ายที่เห็นตอนนี้ (โหลดครบแล้ว = ท้ายคอลัมน์ตามปกติ) */
    var add = body.parentNode && body.parentNode.querySelector(':scope > .col-add');
    if (add) {
      if (next && out.lastId) add.setAttribute('data-after', out.lastId);
      else { add.removeAttribute('data-after'); add.removeAttribute('data-ckey'); }
    }
    /* โฟกัสอยู่ที่ปุ่ม (กด Tab มาถึง หรือกด Enter) — ปุ่มหายไปแล้ว ส่งโฟกัสต่อให้การ์ดใบแรกที่เพิ่งโหลด ไม่หลุดไป body */
    /* ช่องเลือกการ์ด (selbox) ซ่อนจนกว่าจะชี้ = รับโฟกัสไม่ได้ ไล่ตัวถัดไปจนเจอตัวที่รับโฟกัสจริง (ปกติคือช่องติ๊ก "ทำเสร็จ") */
    if (hadFocus) {
      var cands = nodes[0] && nodes[0].classList.contains('card')
        ? nodes[0].querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])') : [];
      var moved = false;
      for (var ci = 0; ci < cands.length && !moved; ci++) { cands[ci].focus(); moved = document.activeElement === cands[ci]; }
      if (!moved && next) next.focus();
    }
    if (next) observeMore(next);
  }

  /* ฟีเจอร์ที่ซ่อนด้วยสวิตช์ใน flags.json — ลิงก์เก่าหรือการแจ้งเตือนที่ชี้มาเจอกล่อง "ซ่อนอยู่" แทนหน้า */
  var ROUTE_FLAG = { goals: 'goals', goal: 'goals', reports: 'reports', report: 'reports',
    workload: 'workload', timesheets: 'timesheets', team: 'teams', teams: 'teams', form: 'forms' };
  function hiddenRouteFlag(r) {
    var fl = ROUTE_FLAG[r.type];
    if (!fl && r.type === 'project' && !r.sv && S.viewHidden(r.view)) fl = r.view === 'embed' ? 'embeds' : r.view;
    if (!fl && r.type === 'portfolio' && r.view === 'workload') fl = 'workload';
    return fl && !global.OrbitFlags.on(fl) ? fl : null;
  }

  function renderViewBodyRaw() {
    var r = state.route;
    var body = '', listKey = null;
    if (r.type !== 'home') state.home.edit = false;   /* Pre-pilot B — ออกจากหน้าแรกแล้วปิดโหมดปรับแต่ง */
    if (r.type !== 'mytasks') state.mt.keep = {};     /* ออกจากงานของฉันแล้ว งานที่เพิ่งติ๊กเสร็จค่อยหายตามตัวกรอง */

    /* สมุดโน้ตบนหน้าแรกบันทึกระหว่างพิมพ์ การบันทึกทำให้หน้าวาดใหม่
     * จึงเก็บข้อความกับเคอร์เซอร์ไว้ แล้วคืนให้ช่องใหม่ ไม่ให้โฟกัสหลุดกลางประโยค */
    var note = document.activeElement && document.activeElement.classList &&
      document.activeElement.classList.contains('hnote') ? document.activeElement : null;
    var keepNote = note ? { v: note.value, a: note.selectionStart, b: note.selectionEnd, top: note.scrollTop } : null;
    /* การ์ดว่างที่กำลังพิมพ์บนบอร์ดงานของฉัน — หน้าวาดใหม่จากเรื่องอื่น (เช็กเตือนกำหนดส่ง ข้อมูลซิงก์เข้า)
     * ต้องไม่ทำการ์ดหาย: จำคอลัมน์ ข้อความ วันที่ แล้วเปิดคืนหลังวาด */
    var keepMtAdd = (function () {
      var c = r.type === 'mytasks' ? $view.querySelector('.mt-new-card') : null;
      var i = c && c.querySelector('input');
      if (!i || (document.activeElement !== i && !i.value.trim())) return null;
      return { sec: i.dataset.mtsec, top: !!i.dataset.mttop, v: i.value, due: c.mtDue || '', a: i.selectionStart, b: i.selectionEnd };
    })();

    var hideFlag = hiddenRouteFlag(r);
    if (hideFlag) {
      body = global.OrbitFlags.offCard(hideFlag);
    } else if (r.type === 'home') {
      body = R.homeView(state.home, { drafts: draftList() });
    } else if (r.type === 'project') {
      var p = S.project(r.id);
      if (!p) { state.route = { type: 'home' }; return renderAll(); }
      /* ไม่มีสิทธิ์เห็นโปรเจกต์นี้ — ถอยออกเงียบ ๆ เหมือนโปรเจกต์ไม่มีอยู่จริง
       * ไม่บอกว่า "ไม่มีสิทธิ์" เพราะนั่นเท่ากับยืนยันว่าโปรเจกต์นี้มีอยู่ */
      /* 2c — ยกเว้นโปรเจกต์ปิดที่เปิดจากลิงก์ ให้ขอสิทธิ์เข้าถึงได้แบบ Asana (ลิงก์มีคนส่งมาให้แล้ว) */
      if (!S.projectAccess(r.id)) {
        state.route = p.visibility === 'private' && S.isActive() ? { type: 'noaccess', id: r.id } : { type: 'home' };
        return renderAll();
      }
      var v = viewFor(r.id);
      if (r.view === 'board') body = R.boardView(r.id, v, state.sel, state.bMore[r.id]);
      else if (r.view === 'gantt') body = !global.OrbitFlags.on('gantt') ? global.OrbitFlags.offCard('gantt') : ganttLegendBar(r.id, v) +
        R.ganttView(r.id, v, state.ganttCollapsed, v.q, state.sel, $view.clientWidth);
      else if (r.view === 'calendar') body = R.projectCalendar(r.id, v, calxGet('p:' + r.id).anchor);
      else if (r.view === 'dashboard') body = R.dashboardView(r.id);
      else if (r.view === 'overview') body = R.overviewView(r.id);
      else if (r.view === 'files') body = R.filesView(r.id);
      else if (r.view === 'messages') body = R.messagesView(r.id, { files: state.msgFiles });
      else if (r.view === 'pages') body = R.pagesView(r.id, r.page, pageUi());
      else if (EXT.projViews[r.view]) body = EXT.projViews[r.view](r.id, r);       // 4b — ภาระงาน สื่อฝัง
      else { body = R.listView(r.id, v, state.sel, { subOpen: state.subOpen, cursor: state.cursor }); listKey = 'p/' + r.id + '/' + (r.view || '') + '/' + (r.sv || ''); }
    } else if ((r.type === 'portfolio' || r.type === 'portfolios') && !global.OrbitFlags.on('portfolios')) {
      body = global.OrbitFlags.offCard('portfolios');
    } else if (r.type === 'portfolio') {
      if (!S.portfolio(r.id)) { state.route = { type: 'home' }; return renderAll(); }
      if (r.sv && !S.pfSavedView(r.id, r.sv)) { delete r.sv; r.view = 'list'; }
      if (!r.sv && EXT.pfViews[r.view]) body = EXT.pfViews[r.view](r.id, r);
      else body = R.portfolioView(r.id, r.view || 'list', { view: pfViewFor(r.id), sv: r.sv || null, dirty: pfDirty(),
        files: state.msgFiles, tl: state.pfTl, tk: state.pfTk, sel: state.pfSel });
    } else if (r.type === 'team') {
      if (!S.team(r.id) || !S.canSeeTeam(r.id)) { state.route = { type: 'teams' }; return renderAll(); }
      var tcx = calxGet('team:' + r.id);
      body = R.teamView(r.id, r.view || 'overview', { files: state.msgFiles, tdone: state.teamDone,
        calMode: tcx.mode, anchor: tcx.anchor });
    } else if (r.type === 'teams') {
      body = R.teamsView();
    } else if (r.type === 'portfolios') {
      body = R.portfoliosView();
    } else if (r.type === 'goals' || r.type === 'goal') {
      /* เป้าหมายส่วนตัวที่ไม่ได้เป็นสมาชิก — ถอยไปหน้ารวมเงียบ ๆ เหมือนไม่มีอยู่ */
      if (r.type === 'goal' && (!S.goal(r.id) || !S.canSeeGoal(r.id))) { state.route = { type: 'goals', view: 'company' }; return renderAll(); }
      body = goalsBody(r);
    } else if (r.type === 'mytasks') {
      body = R.myTasksView(state.sel, state.mt);
    } else if (r.type === 'inbox') {
      body = R.inboxView(state.inbox);
    } else if (r.type === 'pages') {
      body = R.pagesView('', r.page, pageUi());
    } else if (r.type === 'calendar') {
      body = R.globalCalendar(S.calPrefs(), calxGet('all').anchor);
    } else if (r.type === 'projects') {
      body = R.projectsView();
    } else if (r.type === 'profile') {
      if (!S.user(r.id)) { state.route = { type: 'home' }; return renderAll(); }
      body = R.profileView(r.id);
    } else if (r.type === 'admin') {
      // ไม่ใช่ผู้ดูแลก็ไม่ต้องเห็น — เป็นเรื่องความเรียบร้อยของเมนู ไม่ใช่การกันสิทธิ์จริง
      if (!S.isAdmin()) { state.route = { type: 'home' }; return renderAll(); }
      body = R.adminView(state.auditFilter, r.view || 'members', state.adminUi);
    } else if (r.type === 'search') {
      body = R.searchView(r.q, state.sel, {
        conds: state.adv.conds, mode: state.adv.mode, panel: advPanelHtml(),
        anchor: calxGet('search').anchor, calMode: calxGet('search').mode
      });
    } else if (r.type === 'tag') {
      body = R.tagView(r.name, state.sel);
    } else if (r.type === 'noaccess') {
      if (!S.project(r.id)) { state.route = { type: 'home' }; return renderAll(); }
      if (S.projectAccess(r.id)) return goProject(r.id);
      body = R.noAccessView(r.id);
    } else if (r.type === 'trash') {
      body = R.trashView(r.pid);
    } else if (r.type === 'form') {
      if (!state.ff || state.ff.id !== r.id) state.ff = { id: r.id, ans: {} };
      body = R.formPage(r.id, state.ff);
    } else if (EXT.routes[r.type]) {
      body = EXT.routes[r.type].body(r);
      if (body === null) return renderAll();          // ส่วนขยายเปลี่ยนเส้นทางเอง (เช่นไม่มีสิทธิ์)
    }

    // ออกจาก Gantt แล้วแผงตัวเลือกไม่มีความหมายอีก ปล่อยค้างไว้จะบังหน้าจอเปล่า ๆ
    if (!(r.type === 'project' && R.VIEWS_WITH_TOOLBAR.indexOf(r.view) >= 0) && optOpen()) closeOpts();

    // เก็บตำแหน่งเลื่อนแกนต์ไว้ก่อน re-render ไม่งั้นจอจะเด้งกลับต้นทุกครั้งที่ลาก
    var prevG = $view.querySelector('.gantt-scroll');
    if (prevG && state.ganttScroll && !state.ganttScroll.today) state.ganttScroll = { x: prevG.scrollLeft, y: prevG.scrollTop };
    var prevCols = boardScrollSnap();

    /* 3c — ตัวแก้ไขในหน้า (บรีฟ ประกาศ) ที่กำลังพิมพ์อยู่ ไม่ให้หายเมื่อหน้าวาดใหม่ระหว่างพิมพ์ */
    var keepEd = (function () {
      var ae = document.activeElement;
      if (!ae || !ae.classList || !ae.classList.contains('rte') || !$view.contains(ae) || !ae.dataset.key) return null;
      return { key: ae.dataset.key, html: ae.innerHTML, off: global.RichText.caretOffsets(ae) };
    })();
    persistView();
    if (listKey) paintListView(body + R.bulkbar(state.sel), listKey);
    else {
      rowCache = null;
      $view.innerHTML = body + R.bulkbar(state.sel);
      dropDeniedAffordances($view);
      enhanceA11y($view);
    }
    if (keepNote) {
      var nn = $view.querySelector('.hnote');
      if (nn) {
        nn.value = keepNote.v;
        nn.focus();
        try { nn.setSelectionRange(keepNote.a, keepNote.b); } catch (e) { /* ช่องเปลี่ยนชนิด */ }
        nn.scrollTop = keepNote.top;
      }
    }
    restoreMsgDrafts();
    markPageAnchors();
    if (keepEd) {
      var ne3 = $view.querySelector('.rte[data-key="' + keepEd.key + '"]');
      if (ne3) { ne3.innerHTML = keepEd.html; ne3.focus(); global.RichText.setOffsets(ne3, keepEd.off); }
    }
    resumeInlineAdd();
    if (keepMtAdd && !$view.querySelector('.mt-new-card')) restoreMtNewCard(keepMtAdd);
    restoreGanttScroll();
    restoreBoardScroll(prevCols);
    watchBoardMore();
    markKbCursor();
    EXT.after.forEach(function (fn) { try { fn($view); } catch (e) { console.error(e); } });
  }

  /* ---------- แถบเครื่องมือ Gantt ----------
   *
   * ซ้าย = สิ่งที่ทำกับงาน (เพิ่มงาน เลื่อนดูช่วงเวลา)
   * ขวา = สิ่งที่ทำกับมุมมอง (ซูม กรอง เรียง จัดกลุ่ม ตัวเลือก บันทึก)
   * แยกสองฝั่งแบบเดียวกับ Asana เพราะคนที่ย้ายมาจะหาปุ่มเจอทันทีโดยไม่ต้องกวาดตา
   */
  function zoomLabel(id) {
    var z = S.GANTT_ZOOMS.filter(function (x) { return x.id === id; })[0];
    return z ? L(z.label) : id;
  }

  /* แถบสีอธิบายผัง Gantt — ส่วนควบคุมย้ายไปอยู่บนแถบเครื่องมือร่วมแล้ว
   * เหลือไว้แค่คำอธิบายสี ซึ่งต้องอยู่ติดกับตัวผังถึงจะอ่านคู่กันได้ */
  function ganttLegendBar(projectId, v) {
    var p = S.project(projectId);
    var legend = R.ganttLegend(p, v.gColorBy);
    return legend ? '<div class="g-legendbar">' + legend + '</div>' : '';
  }


  /* ---------- แผงตัวเลือกของ Gantt ---------- */

  var $opt     = document.getElementById('optPanel');
  var $optBack = document.getElementById('optBackdrop');

  function optOpen() { return !!$opt && $opt.classList.contains('open'); }

  function openOpts(page) {
    if (page) state.optPage = page;
    $opt.innerHTML = optPanelHtml();
    $opt.classList.add('open');
    $opt.setAttribute('aria-hidden', 'false');
    $optBack.classList.add('open');
  }

  function closeOpts() {
    if (!$opt) return;
    $opt.classList.remove('open');
    $opt.setAttribute('aria-hidden', 'true');
    $optBack.classList.remove('open');
    /* ล้างเนื้อในทิ้งด้วย ไม่ใช่แค่ซ่อน
     * ถ้าปล่อยไว้ ช่องกรอกที่มองไม่เห็นยังอยู่ใน DOM แล้วโค้ดที่ค้นด้วย id
     * จะไปเจอค่าเก่าของแผงที่ปิดไปแล้ว เหมือนที่ปุ่มบันทึกมุมมองเคยเจอ */
    $opt.innerHTML = '';
    state.optPage = 'root';
  }

  /** วาดแผงใหม่ถ้ากำลังเปิดอยู่ ใช้หลังแก้ค่าจากที่อื่น ค่าในแผงจะได้ไม่ค้างของเก่า */
  function refreshOpts() { if (optOpen()) $opt.innerHTML = optPanelHtml(); }

  function optRow(act, icon, label, value, arrow, extra) {
    return '<button class="opt-row" data-act="' + act + '"' + (extra || '') + '>' +
      I(icon, 15) + '<span class="grow">' + esc(label) + '</span>' +
      (value ? '<span class="val">' + esc(value) + '</span>' : '') +
      (arrow ? I('chevronRight', 13) : '') + '</button>';
  }

  function optToggle(act, label, on, desc, extra) {
    return '<div class="opt-toggle"><div class="grow"><b>' + esc(label) + '</b>' +
      (desc ? '<em>' + esc(desc) + '</em>' : '') + '</div>' +
      '<button class="switch' + (on ? ' on' : '') + '" data-act="' + act + '"' +
      (extra || '') + ' role="switch" aria-checked="' + (on ? 'true' : 'false') + '"><i></i></button></div>';
  }

  function optSelect(act, options, current, extra) {
    var h = '<select class="opt-select" data-act="' + act + '"' + (extra || '') + '>';
    options.forEach(function (o) {
      h += '<option value="' + esc(o[0]) + '"' + (current === o[0] ? ' selected' : '') +
        '>' + esc(o[1]) + '</option>';
    });
    return h + '</select>';
  }

  function optHead(title, back) {
    return '<div class="opt-head">' +
      (back ? '<button class="opt-back" data-act="g-opt-page" data-page="root" title="' +
        L('ย้อนกลับ', { _ctx: 'back' }) + '">' + I('arrowLeft', 16) + '</button>' : '') +
      '<h2>' + esc(title) + '</h2>' +
      (back ? '' : '<button class="opt-close" data-act="g-opt-close" title="' + L('ปิด') +
        '">' + I('close', 16) + '</button>') + '</div>';
  }

  /* UX ตรวจซ้ำ #2 — บนมือถือปุ่ม "บันทึกมุมมอง ▾" ล้นแถบเครื่องมือ ย้ายมาไว้บนสุดของแผ่น "⚙ มุมมอง" (เห็นเฉพาะจอเล็ก)
   * อ่านสถานะจากปุ่มบนแถบเครื่องมือที่วาดไว้แล้ว — ใช้กติกาเดียวกันว่ามุมมองเปลี่ยนหรือยัง */
  function optSaveBlock() {
    var b = document.querySelector('.vtb [data-act="sv-menu"]');
    if (!b) return '';
    var sid = b.dataset.id, base = sid === '__base', can = !!b.dataset.can;
    return '<div class="opt-save-m"><div class="opt-lbl">' + L('มุมมองนี้มีการเปลี่ยนแปลง') + '</div>' +
      (can ? '<button class="btn btn-sm btn-primary" data-act="' + (base ? 'sv-save-base' : 'sv-update') + '" data-id="' + R.esc(sid) + '">' +
        L('บันทึกให้ทุกคนในโปรเจกต์') + '</button>' : '') +
      (S.can('structure') ? '<button class="btn btn-sm" data-act="save-view">' + L('บันทึกเป็นแท็บใหม่') + '</button>' : '') +
      '<button class="btn btn-sm btn-ghost" data-act="' + (base ? 'reset-view' : 'sv-discard') + '" data-id="' + R.esc(sid) + '">' +
      L('ล้างการเปลี่ยนแปลง') + '</button></div>';
  }
  function optPanelHtml() {
    var id = state.route.id;
    var p = S.project(id);
    if (!p) return '';
    var v = viewFor(id);
    var page = state.optPage || 'root';
    var h = '';

    if (page === 'layout') {
      h += optHead(L('รูปแบบการแสดงผล'), true);
      h += '<div class="opt-body"><label class="opt-lbl">' + L('ระบายสีแท่งงานตาม') + '</label>' +
        optSelect('g-colorby', S.COLOR_BYS.filter(function (x) { return x.id !== 'approval' || feat('approvals'); }).map(function (x) { return [x.id, L(x.label)]; }), v.gColorBy) +
        '<p class="opt-note">' + L('สีช่วยให้กวาดตาแล้วเห็นภาพรวมทันที เช่น เลือก “ความคืบหน้า” แล้วแท่งแดงคืองานที่เลยกำหนด') + '</p>' +
        '</div>';
      return h + optFoot();
    }

    if (page === 'deps') {
      h += optHead(L('การจัดตารางและแผนเดิม'), true);
      h += '<div class="opt-body">';
      /* โหมดการเลื่อนวันเป็นของโปรเจกต์ ไม่ใช่ของมุมมองส่วนตัว
       * ถ้าให้แต่ละคนตั้งเอง วันที่จะขยับไม่เหมือนกันแล้วแต่ว่าใครลาก */
      var ds = p.depShift || { mode: 'consume', scope: 'downstream' };
      var dsLabel = (S.DEP_SHIFT.filter(function (m) { return m.id === ds.mode; })[0] || {}).label;
      if (S.canStructureProject(id)) h += optRow('project-settings', 'repeat', L('การเลื่อนวันของงานที่พึ่งพากัน'),
        L(dsLabel || ''), true, ' data-id="' + esc(id) + '" data-tab="deps"');
      if (S.canStructureProject(id)) h += optRow('project-settings', 'calendar', L('วันทำงานของโปรเจกต์'),
        L((S.WORK_DAYS.filter(function (w) { return w.id === p.workDays; })[0] || {}).label || ''),
        true, ' data-id="' + esc(id) + '" data-tab="scheduling"');
      h += '<div class="opt-sep"></div>';
      h += '<div class="opt-base">' + I('calendar', 15) +
        '<span class="grow">' + (p.baseline
          ? esc(L('บันทึกแผนเดิมไว้เมื่อ {when}', { when: R.fmtWhen(p.baseline.at) }))
          : L('ยังไม่ได้บันทึกแผนเดิม')) + '</span></div>';
      h += optToggle('g-basetoggle', L('แสดงแผนเดิม'), v.gShowBaseline,
        p.baseline ? L('เส้นจาง ๆ ใต้แท่งคือแผนเดิม เทียบแล้วรู้ทันทีว่าหลุดไปกี่วัน')
                   : L('ต้องบันทึกแผนเดิมก่อนจึงจะแสดงได้'));
      h += '<div class="opt-acts">' +
        '<button class="btn btn-sm" data-act="g-set-baseline">' +
        (p.baseline ? L('ตั้งแผนเดิมใหม่จากวันปัจจุบัน') : L('ตั้งแผนเดิมจากวันปัจจุบัน')) + '</button>' +
        (p.baseline ? '<button class="btn btn-sm btn-ghost" data-act="g-clear-baseline">' +
          L('ลบแผนเดิม') + '</button>' : '') + '</div>';
      h += '<p class="opt-note">' + L('แผนเดิมคือภาพถ่ายวันที่ของทุกงาน ณ ตอนที่กด ใช้ตอบคำถามว่า “แผนเดิมบอกว่าเสร็จวันไหน” ตั้งใหม่ได้ทุกเมื่อ แต่ของเดิมจะถูกทับ') + '</p>';
      h += '</div>';
      return h + optFoot();
    }

    if (page === 'cols') {
      h += optHead(L('แสดง/ซ่อนคอลัมน์'), true);
      h += '<div class="opt-body"><p class="opt-note" style="margin-top:0">' +
        L('เลือกคอลัมน์ที่จะแสดงในตารางฝั่งซ้าย') + '</p>';
      S.GANTT_COLS.forEach(function (c) {
        h += optToggle('g-col', L(c.label), !!v.gCols[c.id], '', ' data-col="' + c.id + '"');
      });
      h += '</div>';
      return h + optFoot();
    }

    if (page === 'filters') {
      h += optHead(L('ตัวกรอง'), true);
      h += '<div class="opt-body">';
      /* ทางลัดที่ใช้บ่อย — กดอีกครั้งเพื่อเอาออก */
      var meOn = v.filters.some(function (c) { return isMeFilter(c); });
      var dueOn = v.filters.some(function (c) { return c.f === 'due' && c.op === 'week'; });
      h += '<div class="flt-quick">' +
        '<button class="flt-chip' + (!v.showCompleted ? ' on' : '') + '" data-act="f-completed">' +
        I('checkCircle', 12) + ' ' + L('ยังไม่เสร็จ') + '</button>' +
        '<button class="flt-chip' + (meOn ? ' on' : '') + '" data-act="flt-me">' + I('users', 12) + ' ' +
        L('ผู้รับผิดชอบคือฉัน') + '</button>' +
        '<button class="flt-chip' + (dueOn ? ' on' : '') + '" data-act="flt-week">' + I('calendar', 12) + ' ' +
        L('ครบกำหนดใน 7 วัน') + '</button></div>';
      if (!v.filters.length) {
        h += '<p class="opt-note">' + L('ยังไม่มีเงื่อนไข กด “+ เพิ่มตัวกรอง” แล้วเลือกฟิลด์ใดก็ได้ รวมถึงฟิลด์ที่สร้างเอง') + '</p>';
      }
      h += fltRowsHtml(id, v);
      h += '<div class="opt-acts"><button class="btn btn-sm" data-act="flt-add">' + I('plus', 13) + ' ' +
        L('เพิ่มตัวกรอง') + '</button>' +
        (S.filterCount(v) ? '<button class="btn btn-sm btn-ghost" data-act="flt-clear">' + L('ล้างตัวกรอง') + '</button>' : '') +
        '</div>';
      h += '<p class="opt-note">' + L('ทุกเงื่อนไขต้องตรงพร้อมกัน “ฉัน” คือคนที่กำลังเปิดดู บันทึกเป็นแท็บแล้วแต่ละคนจะเห็นงานของตัวเอง') + '</p>';
      h += '</div>';
      return h + optFoot();
    }

    if (page === 'sorts') {
      h += optHead(L('เรียงลำดับ'), true);
      var sk = sortKeys(p);
      h += '<div class="opt-body">';
      if (!v.sorts.length) h += '<p class="opt-note" style="margin-top:0">' + L('ใช้ลำดับที่จัดเอง (ลากแถวสลับได้)') + '</p>';
      v.sorts.forEach(function (s, i) {
        h += '<div class="flt-line srt-line"><span class="flt-and">' + (i ? L('แล้วตาม') : L('เรียงตาม')) + '</span>' +
          optSelect('srt-key', sk, s.k, ' data-i="' + i + '"') +
          '<button class="btn btn-sm" data-act="srt-dir" data-i="' + i + '">' +
          I(s.d === 'desc' ? 'arrowDown' : 'arrowUp', 13) + ' ' + (s.d === 'desc' ? L('มากไปน้อย') : L('น้อยไปมาก')) +
          '</button><button class="flt-del" data-act="srt-del" data-i="' + i + '" title="' + L('เอาออก') + '">' +
          I('close', 13) + '</button></div>';
      });
      if (v.sorts.length < 5) {
        h += '<div class="opt-acts"><button class="btn btn-sm" data-act="srt-add">' + I('plus', 13) + ' ' +
          (v.sorts.length ? L('เรียงต่ออีกชั้น') : L('เพิ่มการเรียง')) + '</button></div>';
      }
      h += '<p class="opt-note">' + L('คลิกหัวคอลัมน์ในรายการเพื่อเรียงชั้นแรก Shift+คลิกเพื่อเพิ่มอีกชั้น') + '</p>';
      h += '</div>';
      return h + optFoot();
    }

    if (page === 'groups') {
      var vwg = state.route.view || 'list';
      h += optHead(vwg === 'board' ? L('คอลัมน์และแถว') : L('จัดกลุ่ม'), true);
      h += '<div class="opt-body">';
      if (vwg === 'board') {
        h += '<label class="opt-lbl">' + L('คอลัมน์ตาม') + '</label>' +
          optSelect('b-group', boardGroupChoices(p, false), v.bGroup);
        h += '<label class="opt-lbl">' + L('แถว (swimlane) ตาม') + '</label>' +
          optSelect('b-swim', boardGroupChoices(p, true), v.bSwim);
        h += optToggle('f-showempty', L('แสดงคอลัมน์ที่ว่าง'), v.showEmpty,
          L('ตัวเลือกหรือคนที่ยังไม่มีงานก็มีคอลัมน์ ลากงานไปวางได้ทันที'));
        h += '<div class="opt-acts">' +
          '<button class="btn btn-sm btn-ghost" data-act="bcol-all" data-v="0">' + L('ขยายทุกคอลัมน์') + '</button>' +
          '<button class="btn btn-sm btn-ghost" data-act="bcol-all" data-v="1">' + L('ย่อทุกคอลัมน์') + '</button></div>';
        h += '<p class="opt-note">' + L('ลากการ์ดข้ามคอลัมน์หรือแถว = เปลี่ยนค่าของฟิลด์นั้นให้งานทันที') + '</p>';
      } else {
        h += '<label class="opt-lbl">' + L('จัดกลุ่มตาม') + '</label>' + optSelect('f-group', listGroupChoices(p), v.group);
        h += optToggle('f-showempty', L('แสดงกลุ่มที่ว่าง'), v.showEmpty,
          L('เช่น ตัวเลือกที่ยังไม่มีงาน หรือสมาชิกที่ยังไม่ได้รับงาน'));
        h += '<div class="opt-acts">' +
          '<button class="btn btn-sm btn-ghost" data-act="' + (vwg === 'gantt' ? 'g-expand-all' : 'sec-expand-all') + '">' +
          L('ขยายทุกกลุ่ม') + '</button>' +
          '<button class="btn btn-sm btn-ghost" data-act="' + (vwg === 'gantt' ? 'g-collapse-all' : 'sec-collapse-all') + '">' +
          L('ย่อทุกกลุ่ม') + '</button></div>';
      }
      h += '</div>';
      return h + optFoot();
    }

    if (page === 'lcols') {
      h += optHead(L('คอลัมน์ในรายการ'), true);
      h += '<div class="opt-body"><p class="opt-note" style="margin-top:0">' +
        L('เปิดปิดและเลื่อนลำดับคอลัมน์ ชื่องานอยู่ซ้ายสุดเสมอ') + '</p>';
      var lc = S.listColumns(id, v);
      lc.forEach(function (c, i) {
        h += '<div class="lcol-row"><div class="lcol-mv">' +
          '<button data-act="lcol-move" data-col="' + esc(c.id) + '" data-d="-1"' + (i ? '' : ' disabled') +
          ' title="' + L('ย้ายขึ้น') + '">' + I('arrowUp', 12) + '</button>' +
          '<button data-act="lcol-move" data-col="' + esc(c.id) + '" data-d="1"' + (i < lc.length - 1 ? '' : ' disabled') +
          ' title="' + L('ย้ายลง') + '">' + I('arrowDown', 12) + '</button></div>' +
          '<span class="grow">' + esc(c.field ? c.label : L(c.label)) + '</span>' +
          '<button class="switch' + (c.on ? ' on' : '') + '" data-act="lcol-toggle" data-col="' + esc(c.id) +
          '" role="switch" aria-checked="' + (c.on ? 'true' : 'false') + '"><i></i></button></div>';
      });
      h += '<div class="opt-acts"><button class="btn btn-sm btn-ghost" data-act="reset-cols">' +
        L('คืนความกว้างคอลัมน์') + '</button></div></div>';
      return h + optFoot();
    }

    if (page === 'board') {
      h += optHead(L('การ์ดบนบอร์ด'), true);
      h += '<div class="opt-body"><label class="opt-lbl">' + L('ขนาดการ์ด') + '</label>' +
        '<div class="segmented">' + [['s', 'เล็ก'], ['m', 'กลาง'], ['l', 'ใหญ่']].map(function (x) {
          return '<button data-act="bsize" data-v="' + x[0] + '" class="' + (v.bSize === x[0] ? 'on' : '') + '">' +
            L(x[1]) + '</button>';
        }).join('') + '</div>';
      h += '<label class="opt-lbl">' + L('แสดงบนการ์ด') + '</label>';
      S.CARD_PARTS.forEach(function (c) {
        h += optToggle('bcard', L(c.label), S.cardShows(v, c.id), '', ' data-k="' + c.id + '"');
      });
      p.fields.forEach(function (f) {
        h += optToggle('bcard', f.name, S.cardShows(v, 'field:' + f.id), '', ' data-k="field:' + esc(f.id) + '"');
      });
      h += '<p class="opt-note">' + L('รูปปกมาจากไฟล์แนบที่เป็นรูป — เปิดงานแล้วกด “ตั้งเป็นรูปปก” ที่ไฟล์นั้น การ์ดเล็กไม่แสดงรูปปก') + '</p>';
      h += '</div>';
      return h + optFoot();
    }

    /* ---- หน้าหลัก ---- */
    var hidden = S.GANTT_COLS.filter(function (c) { return !v.gCols[c.id]; }).length;
    var sortLab = v.sorts.length ? v.sorts.map(function (s) { return sortLabel(p, s.k); }).join(' → ')
      : L('ไม่ได้เรียง');
    var groupLab = groupLabelOf(p, v.group);

    var vw = state.route.view || 'list';
    var vdef = (S.PROJECT_VIEWS.filter(function (x) { return x.id === vw; })[0]) || {};
    var vname = L(vdef.label || 'Gantt');
    var isG = vw === 'gantt';
    var curSv = state.route.sv ? S.savedView(id, state.route.sv) : null;

    h += optHead(curSv ? curSv.name : vname);
    h += '<div class="opt-body">' + optSaveBlock();
    h += '<div class="opt-namerow">' +
      '<div><label class="opt-lbl">' + L('ไอคอน') + '</label>' +
      '<input class="opt-icon" id="gvIcon" maxlength="2" value="' + esc(curSv ? curSv.icon : (state.viewIcon || '📊')) + '"></div>' +
      '<div class="grow"><label class="opt-lbl">' + L('ชื่อแท็บใหม่') + '</label>' +
      '<input class="opt-name" id="gvName" value="' + esc(curSv ? curSv.name + ' ' + L('(สำเนา)') : '') +
      '" placeholder="' + esc(L('เช่น งานของฉันสัปดาห์นี้')) + '"></div></div>';

    /* กลุ่มนี้เป็นของผัง Gantt ล้วน แผนเดิม ระดับการซูม และคอลัมน์ในตารางซ้าย
     * มุมมองอื่นไม่มีของพวกนี้ ถ้าโชว์ไว้จะกลายเป็นปุ่มที่กดแล้วไม่มีอะไรเปลี่ยน */
    h += '<div class="opt-sep"></div>';
    if (isG) {
      h += optRow('g-opt-page', 'pencil', L('รูปแบบการแสดงผล'), '', true, ' data-page="layout"');
      /* โหมดแน่นเป็นค่าส่วนตัวของแต่ละคน (ใช้กับรายการ บอร์ด แกนต์พร้อมกัน) เก็บไว้ที่ตั้งค่าที่เดียว
       * แถวนี้เป็นทางลัดไปหน้านั้น แบบ “Go to settings” ในตัวเลือกแกนต์ของ Asana */
      h += optRow('open-settings', 'rows', L('โหมดแน่น'), S.pref('compact') ? L('เปิด') : L('ปิด'), true, ' data-tab="display"');
      h += optRow('g-opt-page', 'repeat', L('การจัดตารางและแผนเดิม'),
        L(((S.DEP_SHIFT.filter(function (m) {
          return m.id === ((p.depShift && p.depShift.mode) || 'consume');
        })[0]) || {}).label || ''), true, ' data-page="deps"');
      h += '<div class="opt-row"><span class="ic-wrap">' + I('search', 15) + '</span>' +
        '<span class="grow">' + L('ระดับการซูม') + '</span>' +
        optSelect('g-zoom-set', S.GANTT_ZOOMS.map(function (x) { return [x.id, L(x.label)]; }), v.gZoom) +
        '</div>';
      h += '<div class="opt-sep"></div>';
      h += optRow('g-opt-page', 'grid', L('แสดง/ซ่อนคอลัมน์'),
        hidden ? L('ซ่อนอยู่ {n}', { n: hidden }) : L('แสดงครบ'), true, ' data-page="cols"');
    } else if (vw === 'list') {
      var lcHidden = S.listColumns(id, v).filter(function (c) { return !c.on; }).length;
      h += optRow('g-opt-page', 'grid', L('แสดง/ซ่อนคอลัมน์'),
        lcHidden ? L('ซ่อนอยู่ {n}', { n: lcHidden }) : L('แสดงครบ'), true, ' data-page="lcols"');
    } else if (vw === 'board') {
      h += optRow('g-opt-page', 'grid', L('การ์ดบนบอร์ด'),
        L({ s: 'เล็ก', m: 'กลาง', l: 'ใหญ่' }[v.bSize] || 'กลาง'), true, ' data-page="board"');
    } else if (vw === 'calendar') {
      h += optToggle('cal-weekends', L('แสดงเสาร์-อาทิตย์'), v.cWeekends !== false);
      h += '<div class="opt-row"><span class="ic-wrap">' + I('palette', 15) + '</span>' +
        '<span class="grow">' + L('ระบายสีตาม') + '</span>' +
        optSelect('cal-colorby', S.colorChoices(id).map(function (c) { return [c[0], L(c[1])]; }), v.cColorBy) + '</div>';
    }
    if (isG) {
      h += optToggle('crit-toggle', L('ไฮไลต์เส้นทางวิกฤต'), !!v.critical, L('สายงานที่ต่อกันด้วยลำดับก่อนหลังแล้วกินเวลายาวที่สุด งานในสายนี้ช้า = ทั้งโปรเจกต์ช้า'));
      h += optToggle('g-autosched', L('จัดวันให้งานใหม่อัตโนมัติ'), v.gAutoSched !== false,
        L('งานที่เพิ่มในแกนต์ได้วันถัดจากงานก่อนหน้า ยาว 1 วัน (ซูมครึ่งปี/ปี = 5 วัน) ข้ามวันหยุดของโปรเจกต์ พิมพ์วันที่ต่อท้ายชื่อเองได้เสมอ'));
    }
    /* ธ.ค. 2026 — ตัวกรอง/เรียง/จัดกลุ่ม ซ้ำกับปุ่มบนแถบเครื่องมือ (แผงแบบ Asana ทำได้ครบกว่า) จอคอมใช้ปุ่มบนแถบทางเดียว
     * แถวเหล่านี้ขึ้นเฉพาะจอ ≤700px ที่ซ่อนปุ่มบนแถบ (data-mobile, styles.css) — ย่อ/ขยายทุกกลุ่มอยู่ในเมนู ⋯ ของกลุ่มด้วย */
    h += optRow('g-opt-page', 'filter', L('ตัวกรอง'),
      S.filterCount(v) ? L('ใช้อยู่ {n}', { n: S.filterCount(v) }) : L('ไม่มี'), true, ' data-page="filters" data-mobile="1"');
    h += optRow('g-opt-page', 'arrowUp', L('เรียงลำดับ'), sortLab, true, ' data-page="sorts" data-mobile="1"');
    if (vw !== 'calendar') {
      h += optRow('g-opt-page', 'hash', vw === 'board' ? L('คอลัมน์และแถว') : L('จัดกลุ่ม'),
        vw === 'board' ? groupLabelOf(p, v.bGroup) + (v.bSwim !== 'none' ? ' × ' + groupLabelOf(p, v.bSwim) : '')
          : groupLab, true, ' data-page="groups" data-mobile="1"');
    }
    if (isG) {
      h += '<div class="opt-row"><span class="ic-wrap">' + I('subtask', 15) + '</span>' +
        '<span class="grow">' + L('งานย่อย') + '</span>' +
        optSelect('g-subtasks', [['collapsed', L('ซ่อนไว้')], ['expanded', L('กางออก')]], v.gSubtasks) +
        '</div>';
      /* ย้ายมาจากแถบเครื่องมือ (แบบ Asana ที่แถวนั้นมีแต่ปุ่มหลัก) */
      h += '<div class="opt-sep"></div>' +
        '<button class="opt-row" data-act="g-set-baseline" title="' + esc(L('บันทึกวันที่ของทุกงานไว้เป็นแผนเดิม แล้วเทียบกับวันที่ปัจจุบัน')) + '">' +
        I('calendar', 15) + '<span class="grow">' + L('บันทึกแผนเดิม') + '</span></button>' +
        '<button class="opt-row" data-act="s4b-print-gantt" data-id="' + esc(id) + '">' +
        I('printer', 15) + '<span class="grow">' + L('พิมพ์ / PDF') + '</span></button>';
    }
    /* 3a — อัตโนมัติของโปรเจกต์ (เปิดเป็นหน้าต่าง รายการ + ประวัติการรัน) */
    var nAuto = S.automations(id).filter(function (a) { return a.on; }).length;
    if (S.canStructureProject(id)) h += '<div class="opt-sep"></div>' + optRow('auto-open', 'bolt', L('ระบบอัตโนมัติ'),
      nAuto ? L('เปิดอยู่ {n}', { n: nAuto }) : L('ไม่มี'), true, ' data-id="' + esc(id) + '"');

    h += '<div class="opt-sep"></div><label class="opt-lbl">' +
      L('แท็บที่บันทึกไว้ {n}/{max}', { n: p.savedViews.length, max: S.SV_MAX }) + '</label>';
    if (!p.savedViews.length) {
      h += '<p class="opt-note" style="margin-top:0">' +
        L('ตั้งตัวกรอง เรียง จัดกลุ่มให้ถูกใจ แล้วกด “บันทึกมุมมอง ▾” → “บันทึกเป็นแท็บใหม่” แท็บจะขึ้นต่อท้ายแท็บของโปรเจกต์ให้ทุกคนใช้') + '</p>';
    } else {
      h += '<div class="opt-views">';
      p.savedViews.forEach(function (sv) {
        h += '<div class="opt-view' + (sv.id === state.route.sv ? ' on' : '') + '"><button class="grow" data-act="open-sv" data-id="' + esc(sv.id) + '">' +
          '<span class="em">' + esc(sv.icon || '📊') + '</span>' + esc(sv.name) +
          '<em class="opt-view-kind">' + esc(L(((S.PROJECT_VIEWS.filter(function (x) { return x.id === sv.kind; })[0]) || {}).label || '')) +
          '</em></button></div>';
      });
      h += '</div>';
    }
    h += '</div>';
    return h + optFoot();
  }

  function optFoot() {
    /* UX#5 — ไม่มีปุ่มบันทึกในแผงแล้ว เปลี่ยนแล้วมีผลทันที จะเก็บให้ทุกคน/เป็นแท็บใหม่ ใช้ปุ่ม “บันทึกมุมมอง ▾” บนแถบเครื่องมือ */
    return '<div class="opt-foot opt-foot-v">' +
      '<p class="opt-note opt-foot-note">' + L('เปลี่ยนแล้วแสดงผลทันที · กด “บันทึกมุมมอง” บนแถบเครื่องมือเพื่อเก็บไว้ให้ทุกคน') + '</p>' +
      '</div>';
  }

  /* ---------- ส่วนประกอบของแผงตัวเลือก (2b) ---------- */

  function isMeFilter(c) {
    return c.f === 'assignee' && c.op === 'is' && Array.isArray(c.v) && c.v.length === 1 && c.v[0] === S.ME;
  }

  /** แถวเงื่อนไขทั้งหมดของมุมมอง [ฟิลด์][ตัวดำเนินการ] × + ช่องค่า — ใช้ทั้งในแผงตัวเลือกและป๊อปโอเวอร์ "ตัวกรอง" แบบ Asana */
  function fltRowsHtml(id, v) {
    var ffs = S.filterFields(id), h = '';
    v.filters.forEach(function (c, i) {
      var def = S.filterField(id, c.f);
      var ops = def ? S.FILTER_OPS[def.kind] || [] : [];
      h += '<div class="flt-row">' + (i ? '<span class="flt-and">' + L('และ') + '</span>' : '') +
        '<div class="flt-line">' +
        optSelect('flt-field', ffs.map(function (x) {
          return [x.id, x.custom ? x.label : L(x.label)];
        }).concat(def ? [] : [[c.f, L('(ฟิลด์ถูกลบแล้ว)')]]), c.f, ' data-i="' + i + '" aria-label="' + L('ฟิลด์') + '"') +
        optSelect('flt-op', ops.map(function (o) { return [o[0], L(o[1])]; }), c.op, ' data-i="' + i + '" aria-label="' + L('เงื่อนไข') + '"') +
        '<button class="flt-del" data-act="flt-del" data-i="' + i + '" title="' + L('เอาเงื่อนไขนี้ออก') + '" aria-label="' + L('เอาเงื่อนไขนี้ออก') + '">' +
        I('close', 13) + '</button></div>' + fltValueHtml(id, c, i) + '</div>';
    });
    return h;
  }

  /** ช่องค่าของเงื่อนไขหนึ่งแถว ตามชนิดฟิลด์และตัวดำเนินการ */
  function fltValueHtml(pid, c, i, pre) {
    pre = pre || 'flt';             // 'as' = ค้นหาขั้นสูง (ชุดคำสั่งแยกจากตัวกรองของโปรเจกต์)
    var def = S.filterField(pid, c.f);
    if (!def) return '';
    var kind = def.kind, op = c.op;
    if (kind === 'bool' || op === 'empty' || op === 'notempty' ||
        ['overdue', 'today', 'week', 'thisweek', 'nextweek'].indexOf(op) >= 0) return '';
    var di = ' data-i="' + i + '"';
    if (kind === 'person' || kind === 'select' || kind === 'multi') {
      var ch = S.filterChoices(pid, c.f);
      var cur = [].concat(c.v || []);
      if (!ch.length) return '<div class="flt-none">' + L('ยังไม่มีตัวเลือกให้เลือก') + '</div>';
      var userText = def.custom || c.f === 'tags' || c.f === 'section' || kind === 'person' ||
        c.f === 'followers' || c.f === 'project' || c.f === 'psection';
      return '<div class="flt-chips">' + ch.map(function (o) {
        var on = cur.indexOf(o[0]) >= 0;
        return '<button class="flt-chip' + (on ? ' on' : '') + '" data-act="' + pre + '-opt"' + di +
          ' data-v="' + esc(o[0]) + '">' + (o[2] ? '<i class="flt-dot" style="background:' + esc(o[2]) + '"></i>' : '') +
          (o[0] === S.ME ? I('users', 11) + ' ' + (pre === 'aec' ? L('คนที่กดอยู่ตอนนั้น') : L('ฉัน')) : esc(userText ? o[1] : L(o[1]))) + '</button>';
      }).join('') + '</div>';
    }
    if (kind === 'date') {
      if (op === 'next' || op === 'last') {
        return '<div class="flt-val"><input type="number" min="0" max="3650" class="opt-select flt-n" data-act="' + pre + '-val"' + di +
          ' value="' + esc(c.v == null ? '' : c.v) + '"><span>' + L('วัน') + '</span></div>';
      }
      if (op === 'between') {
        var a = (c.v && c.v[0]) || '', b = (c.v && c.v[1]) || '';
        return '<div class="flt-val"><input type="date" class="opt-select" data-act="' + pre + '-val"' + di + ' value="' + esc(a) + '">' +
          '<span>–</span><input type="date" class="opt-select" data-act="' + pre + '-val2"' + di + ' value="' + esc(b) + '"></div>';
      }
      return '<div class="flt-val"><input type="date" class="opt-select" data-act="' + pre + '-val"' + di +
        ' value="' + esc(c.v || '') + '"></div>';
    }
    if (kind === 'number') {
      return '<div class="flt-val"><input type="number" step="any" class="opt-select" data-act="' + pre + '-val"' + di +
        ' value="' + esc(c.v == null ? '' : c.v) + '"></div>';
    }
    return '<div class="flt-val"><input type="text" class="opt-select" data-act="' + pre + '-val"' + di +
      ' value="' + esc(c.v || '') + '" placeholder="' + esc(L('พิมพ์คำ')) + '"></div>';
  }

  /** ค่าเริ่มต้นของเงื่อนไขเมื่อเปลี่ยนฟิลด์หรือตัวดำเนินการ */
  function fltDefaultV(kind, op) {
    if (kind === 'person' || kind === 'select' || kind === 'multi') return [];
    if (op === 'between') return ['', ''];
    if (op === 'next' || op === 'last') return 7;
    return '';
  }

  var EXTRA_SORTS = [['start', 'วันเริ่ม'], ['completedOn', 'วันที่ทำเสร็จ'], ['modified', 'แก้ไขล่าสุด'],
                     ['createdBy', 'สร้างโดย']];

  /* 3b — ชนิดงานกับสถานะ เลือกได้เมื่อโปรเจกต์มีชนิดงานกำหนดเอง */
  function typeGroupChoices(p) {
    return (p.types || []).length ? [['cstatus', L('สถานะ (ชนิดงาน)')], ['type', L('ชนิดงาน')]] : [];
  }

  function sortKeys(p) {
    return S.SORTS.filter(function (x) { return x.id !== 'manual'; })
      .map(function (x) { return [x.id, L(x.label)]; })
      .concat(EXTRA_SORTS.map(function (x) { return [x[0], L(x[1])]; }))
      .concat(typeGroupChoices(p))
      .concat(p.fields.map(function (f) { return ['field:' + f.id, f.name]; }));
  }

  function sortLabel(p, k) {
    var hit = sortKeys(p).filter(function (x) { return x[0] === k; })[0];
    return hit ? hit[1] : k;
  }

  /** ตัวเลือกจัดกลุ่มของรายการ/ไทม์ไลน์/Gantt — ของในตัว + ฟิลด์ตัวเลือก คน และวันที่ */
  function listGroupChoices(p) {
    return S.GROUPS.map(function (x) { return [x.id, L(x.label)]; })
      .concat(typeGroupChoices(p))
      .concat(p.fields.filter(function (f) { return f.type === 'select' || f.type === 'person' || f.type === 'date'; })
        .map(function (f) { return ['field:' + f.id, f.name]; }));
  }

  /** ตัวเลือกคอลัมน์/แถวของบอร์ด — ต้องเป็นค่าที่ "ลากไปวางแล้วตั้งค่าได้" เท่านั้น */
  function boardGroupChoices(p, lanes) {
    var out = lanes ? [['none', L('ไม่แบ่งแถว')]] : [];
    out.push(['section', L('เซกชันของโปรเจกต์')], ['assignee', L('ผู้รับผิดชอบ')], ['priority', L('ความสำคัญ')]);
    out = out.concat(typeGroupChoices(p));
    p.fields.forEach(function (f) {
      if (f.type === 'select' || f.type === 'person') out.push(['field:' + f.id, f.name]);
    });
    return out;
  }

  function groupLabelOf(p, g) {
    var all = listGroupChoices(p).concat(boardGroupChoices(p, true));
    var hit = all.filter(function (x) { return x[0] === g; })[0];
    return hit ? hit[1] : '';
  }

  /** ความกว้างต่อวันของผัง Gantt ที่วาดอยู่ตอนนี้ */
  function ganttDayW() {
    var sc = $view.querySelector('.gantt-scroll');
    var w = sc && parseFloat(sc.dataset.w);
    return w > 0 ? w : R.G_ZOOMS.month.w;
  }

  function restoreGanttScroll() {
    var sc = $view.querySelector('.gantt-scroll');
    if (!sc) return;
    var gs = state.ganttScroll;
    if (gs && !gs.today) { sc.scrollLeft = gs.x; sc.scrollTop = gs.y; return; }
    if (gs) sc.scrollTop = gs.y;
    scrollGanttToToday();
  }

  /* ซูม = กลับไปที่วันนี้ เพราะพิกัด px เดิมเป็นคนละวันกันแล้ว (ผังเต็มจอเลื่อนได้ทุกโปรเจกต์ คืน px เดิมแล้ววันนี้หลุดจอ)
   * แต่แถวที่เลื่อนลงไว้คงที่ ไม่เด้งกลับบนสุด · renderViewBody เห็นเครื่องหมาย today แล้วไม่จำตำแหน่งเก่าทับ */
  function ganttScrollToTodayOnRender() {
    var sc = $view.querySelector('.gantt-scroll');
    state.ganttScroll = { today: true, y: sc ? sc.scrollTop : 0 };
  }

  /* เปลี่ยนระดับซูมของแกนต์ (ปุ่ม −/+ เมนูที่ป้ายซูม ช่องเลือกในแผงตัวเลือก) — วาดแถบเครื่องมือใหม่ด้วย ไม่ใช่แค่ผัง
   * เดิมวาดแค่ผัง ป้ายระดับซูมค้างระดับเก่า ปุ่ม −/+ ที่ปลายสุดค้างกดไม่ได้ จนกว่าจะมีอย่างอื่นวาดแถบใหม่
   * ปุ่มที่โฟกัสอยู่ถูกวาดใหม่ = คืนโฟกัสให้ตัวเทียบเท่า ตัวที่เพิ่งกดไม่ได้ (ถึงปลายสุด) ส่งไปที่ป้ายระดับซูมแทน ไม่หลุดไป body */
  function ganttSetZoom(z) {
    viewFor(state.route.id).gZoom = z;
    ganttScrollToTodayOnRender();  // ซูมแล้วพิกัดเดิมไม่มีความหมาย ให้กลับไปที่วันนี้ (อ่านตำแหน่งแถวจากผังเดิมก่อนวาดใหม่)
    var ae = document.activeElement;
    var keep = ae && ($topbar.contains(ae) || (optOpen() && $opt.contains(ae))) ? global.A11y.describe(ae) : null;
    /* ปุ่ม − กับ + มี data-act เดียวกัน ต่างกันแค่ data-d ซึ่ง A11y.describe ไม่ได้จำ — เติมให้ ไม่งั้นกด + แล้วโฟกัสไปตกที่ − */
    if (keep && ae.getAttribute('data-act') === 'g-zoom-step') keep.attrs['data-d'] = ae.getAttribute('data-d');
    refreshView();
    if (keep && global.A11y.lost() && !global.A11y.restore(keep, true)) {
      var zl = $topbar.querySelector('.g-zoomctl [data-act="g-zoom-menu"]');
      if (zl) zl.focus();
    }
  }

  /* ผังแกนต์ยาวตามความกว้างจอตอนวาด (ดู fitW ใน gantt.js) — จอกว้างขึ้นทีหลัง (ขยายหน้าต่าง ซ่อนแถบเมนู ปิดแผงงาน)
   * ผังที่วาดไว้อาจสั้นกว่าพื้นที่ใหม่ วาดใหม่เฉพาะตอนนั้น (จำตำแหน่งเลื่อนไว้ตามปกติ) จอหดไม่ต้องวาด เพราะยังเต็มอยู่แล้ว
   * หลังวาดใหม่ ผังกว้างกว่าพื้นที่เสมอ เงื่อนไขจึงไม่จริงซ้ำ ไม่วนวาดไม่จบ */
  var ganttFitQ = 0;
  function ganttRefit() {
    ganttFitQ = 0;
    var sc = $view.querySelector('.gantt-scroll'), body = sc && sc.querySelector('.gantt-body');
    if (body && body.offsetWidth < sc.clientWidth - 1) renderViewBody();
  }
  function ganttRefitSoon() { if (!ganttFitQ) ganttFitQ = global.requestAnimationFrame(ganttRefit); }
  if (global.ResizeObserver) new global.ResizeObserver(ganttRefitSoon).observe($view);
  else global.addEventListener('resize', ganttRefitSoon);

  function scrollGanttToToday() {
    var sc = $view.querySelector('.gantt-scroll');
    var line = $view.querySelector('.g-today');
    if (!sc || !line) return;
    var x = parseFloat(line.style.left) || 0;
    /* R.G_LEFT เป็นฟังก์ชัน ไม่ใช่ตัวเลข บวกตรง ๆ จะได้สตริงแล้ว scrollLeft กลายเป็น NaN
     * วัดจากแผงซ้ายจริงแทน แม่นกว่าด้วยเพราะคอลัมน์เปิดปิดได้ */
    var pane = $view.querySelector('.g-left');
    var lw = pane ? pane.getBoundingClientRect().width : 0;
    /* วางวันนี้กลางพื้นที่ผังที่มองเห็น (ขวาของตารางที่ติดอยู่ทางซ้าย ไม่นับที่ว่างใต้แผงงานลอย) ไม่ใช่กลางทั้งกล่อง
     * เดิมใช้กลางกล่อง ตารางกว้างเกินครึ่งจอ (เปิดหลายคอลัมน์ จอ 1440) วันนี้ไปซ่อนอยู่ใต้ตาราง */
    var padR = parseFloat(global.getComputedStyle(sc).paddingRight) || 0;
    sc.scrollLeft = Math.max(0, x - (sc.clientWidth - padR - lw) / 2);
    state.ganttScroll = { x: sc.scrollLeft, y: sc.scrollTop };
  }

  function renderTopbar() {
    var html = R.topbar(state.route);
    /* แถบเครื่องมือเดียวใช้ทุกมุมมอง ปุ่มจึงอยู่ที่เดิมเสมอไม่ว่าจะสลับไปมุมมองไหน
     * Gantt เพิ่มปุ่มเลื่อนช่วงเวลากับซูมเข้ามาทางซ้าย เพราะเป็นของเฉพาะผังนั้น */
    if (state.route.type === 'project' && S.project(state.route.id) &&
        R.VIEWS_WITH_TOOLBAR.indexOf(state.route.view) >= 0) {
      var tv = viewFor(state.route.id);
      var ex = state.route.view === 'gantt' ? ganttExtras(tv) : {};
      ex.kind = state.route.view;
      var tbp0 = S.project(state.route.id);
      if (tv.sorts[0]) ex.sortLabel = sortLabel(tbp0, tv.sorts[0].k);
      ex.groupLabel = tv.group !== 'section' && state.route.view !== 'board' ? groupLabelOf(tbp0, tv.group)
        : state.route.view === 'board' && tv.bGroup !== 'section' ? groupLabelOf(tbp0, tv.bGroup) : '';
      ex.dirty = dirtySv();
      /* UX#5 — แท็บในตัวที่ต่างจากค่าเริ่มต้นของโปรเจกต์ ก็ขึ้นปุ่ม "บันทึกมุมมอง ▾" (แทนปุ่มบันทึกในแผงตัวเลือก) */
      if (!ex.dirty && !state.route.sv && S.SV_KINDS.indexOf(state.route.view) >= 0 &&
          JSON.stringify(S.viewDiff(S.clone(tv))) !== JSON.stringify(S.viewDiff(S.projectViewDefault(state.route.id, state.route.view)))) ex.dirty = '__base';
      ex.canSave = S.can('structure') && S.canInProject(state.route.id, 'edit');
      html += R.viewToolbar(state.route.id, tv, ex);
    }
    $topbar.innerHTML = html;
  }

  /** วาดแถบเครื่องมือ เนื้อหา และแผงตัวเลือกใหม่หลังแก้มุมมอง (ไม่แตะแถบข้างกับแผงงาน) */
  function refreshView() {
    renderTopbar();
    renderViewBody();
    refreshOpts();
    tbRepop();
  }

  /** ปุ่มที่มีเฉพาะใน Gantt แทรกเข้าไปในแถบเครื่องมือร่วม */
  function ganttExtras(v) {
    var zi = S.GANTT_ZOOMS.map(function (x) { return x.id; }).indexOf(v.gZoom);
    return {
      left: '<div class="g-nav">' +
        '<button data-act="g-pan" data-d="-1" title="' + L('เลื่อนไปทางซ้าย') + '">' +
        I('arrowLeft', 14) + '</button>' +
        '<button class="g-today-btn" data-act="g-today">' + L('วันนี้') + '</button>' +
        '<button data-act="g-pan" data-d="1" title="' + L('เลื่อนไปทางขวา') + '">' +
        I('arrowRight', 14) + '</button></div>',
      right: '<div class="g-zoomctl">' +
        '<span class="lbl" data-act="g-zoom-menu" role="button" tabindex="0">' +
        R.esc(zoomLabel(v.gZoom)) + '</span>' +
        '<button data-act="g-zoom-step" data-d="1"' +
        (zi >= S.GANTT_ZOOMS.length - 1 ? ' disabled' : '') +
        ' title="' + L('ดูช่วงกว้างขึ้น') + '">&minus;</button>' +
        '<button data-act="g-zoom-step" data-d="-1"' + (zi <= 0 ? ' disabled' : '') +
        ' title="' + L('ดูละเอียดขึ้น') + '">+</button></div>'
    };
  }

  function renderAll(skipHash) {
    /* ไทม์ไลน์รวมเข้าแกนต์แล้ว — แท็บที่บันทึกไว้ชนิดไทม์ไลน์หรือทางเข้าเก่าใดก็ตามเปิดเป็นแกนต์ */
    if (state.route.type === 'project' && state.route.view === 'timeline') state.route.view = 'gantt';
    // โปรเจกต์อาจถูกลบไประหว่างนี้ ต้องถอยกลับก่อนวาด ไม่งั้นหน้าจะพัง
    if (state.route.type === 'project' && !S.project(state.route.id)) {
      state.route = { type: 'home' };
      state.openTaskId = null;
      clearSel();
    }
    applyLang();
    /* WCAG 2.4.3 — ปุ่มที่โฟกัสอยู่ถูกวาดใหม่ (กดแท็บ ติ๊กงาน สลับมุมมอง …) = โฟกัสกลับไปที่ตัวเทียบเท่าในหน้าใหม่ ไม่หลุดไป body */
    var rfa = document.activeElement;
    var keepFocus = rfa && rfa !== document.body && ($sidebar.contains(rfa) || $topbar.contains(rfa) || $view.contains(rfa))
      ? global.A11y.describe(rfa) : null;
    /* จัดการองค์กร (ข้อ 9) — เปลี่ยนหน้าแล้วเมนูลอย (เช่นเมนูบัญชี) ต้องปิดตาม เดิมค้างอยู่บนหน้าใหม่ */
    var rkNow = state.route.type + '/' + (state.route.id || '') + '/' + (state.route.view || '');
    if (state.lastRouteKey && state.lastRouteKey !== rkNow) closePops();
    state.lastRouteKey = rkNow;
    /* UX ธ.ค. ข้อ 1 — ตัวกรองชั่วคราวจากการ์ดตัวเลขไม่ติดไปกับการค้นหาครั้งหน้า */
    if (state.route.type !== 'search' && state.adv.temp) state.adv = S.searchAdvNext(state.adv, null, state.route.type);
    /* UX ธ.ค. ข้อ 17 — ออกจากหน้าจัดการองค์กรแล้ว คนที่ติ๊กเลือกไว้ไม่ค้าง (กลับมาแล้วเผลอทำกับคนที่ลืมว่าเลือกไว้) */
    if (state.route.type !== 'admin' && state.adminUi && state.adminUi.sel && Object.keys(state.adminUi.sel).length) state.adminUi.sel = {};
    /* บัญชีถูกปิดใช้งาน — กั้นไว้ก่อนวาดแอป และบอกเหตุผลให้ชัด
     * ไม่ปล่อยให้เห็นหน้าจอที่กดอะไรก็ไม่ขึ้นโดยไม่รู้ว่าทำไม */
    if (!S.isActive()) {
      /* Sprint 1B — หน้าเข้าสู่ระบบขึ้นอยู่ (เพิ่งออกจากโหมดเครื่องเดียว) ให้หน้านั้นอยู่ต่อ
       * ไม่งั้นหน้าบัญชีถูกปิดจะทับ ทั้งที่คนเพิ่งเลือกออกไปแล้ว */
      if (!$gate.hidden && !$gate.dataset.kind) return;
      /* Sprint 1B — โหมดเครื่องเดียว (สลับผู้ใช้ทดสอบมาเป็นบัญชีที่ถูกปิด) มีทางกลับบัญชีเดิม
       * ไม่ต้องกดออกจากระบบ ซึ่งเดิมล้างข้อมูลทั้งเครื่องทิ้ง */
      var dsTeam = global.OrbitSync && global.OrbitSync.state.mode === 'team';
      var dsBack = !dsTeam && viewAsOrigin() ? S.user(viewAsOrigin()) : null;
      $gate.innerHTML = R.disabledScreen({ local: !dsTeam, back: dsBack && dsBack.active !== false ? dsBack : null });
      $gate.dataset.kind = "disabled";
      $gate.hidden = false;
      document.body.classList.add('gated');
      return;
    }
    if ($gate.dataset.kind === "disabled") {   // เพิ่งถูกเปิดใช้งานกลับ ต้องเก็บหน้ากั้นออก
      delete $gate.dataset.kind;
      hideGate();
    }
    applyTheme();
    /* 3c — สมุดโน้ตส่วนตัวเป็นหน้าเอกสาร สร้างให้ครั้งแรกที่เปิดแอป (commit แล้ววาดใหม่เอง) */
    if (S.me() && !S.notepadPage() && S.ensureNotepadPage()) return;
    /* Sprint 1A — ไปหน้าอื่นแล้วล้างหมวดที่แตะดูไว้ทิ้ง (เดิมแค่ไม่ใช้ แต่ยังค้างในสถานะ) */
    if (state.navPick && state.navPick.key !== R.routeKey(state.route)) state.navPick = null;
    global.OrbitGuard.guard('sidebar', function () { $sidebar.innerHTML = R.sidebar(state.route, state.navPick); },
      function () { $sidebar.innerHTML = global.OrbitGuard.card('sidebar'); });
    global.OrbitGuard.guard('topbar', renderTopbar, function () { $topbar.innerHTML = ''; });
    renderViewBody();
    renderDrawer();
    global.OrbitGuard.guard('pill', renderPill);
    a11yAfterRender();
    if (keepFocus && global.A11y.lost() && !$mdBack.classList.contains('open')) global.A11y.restore(keepFocus, true);
    if (!skipHash) syncHash();
  }
  /* WCAG 1.3.1/4.1.2 — หลังวาดทั้งหน้า: สถานะแท็บ/แถบข้าง (aria-current) หัวข้อระดับ 1 ของหน้า
   * และผูก #view เป็น tabpanel ของแท็บแอปที่เปิดอยู่ (แถบแท็บ tabs.js วาดตามหลังได้ จึงซ้ำอีกรอบหลังเฟรมนี้) */
  function a11yAfterRender() {
    global.A11y.patch($sidebar);
    global.A11y.patch($topbar);
    var tt = $topbar.querySelector('.tb-title');
    if (tt) {
      var hd = tt.querySelector('.nm') || tt;
      if (!hd.getAttribute('role')) { hd.setAttribute('role', 'heading'); hd.setAttribute('aria-level', '1'); }
    }
    syncViewPanel();
    setTimeout(syncViewPanel, 0);
  }
  /** แถบแท็บแอปแสดงอยู่ไหม — ดูจากคลาสและขนาดจอ (styles.css: body.has-apptabs, ซ่อนเมื่อ gated หรือจอ ≤600px)
   *  เดิมใช้ getClientRects() ซึ่งบังคับจัดเลย์เอาต์ทั้งหน้ากลางการวาด (~300 ms ต่อครั้งที่ 2,000 งาน แก้ชื่องานเดียวก็โดน) */
  function appTabsShown(at) {
    var b = document.body;
    if (!b.classList.contains('has-apptabs') || b.classList.contains('gated') || (at.closest && at.closest('[hidden]'))) return false;
    return !(global.matchMedia && global.matchMedia('(max-width: 600px), print').matches);
  }
  function syncViewPanel() {
    var at = document.querySelector('.at-tab[aria-selected="true"]');
    /* แตะแอตทริบิวต์เฉพาะตอนค่าเปลี่ยน — #view มีแถวนับพัน การตั้งค่าเดิมซ้ำทุกการวาดก็ทำให้ตรวจสไตล์ใหม่ได้ */
    if (at && at.id && appTabsShown(at)) {
      if ($view.getAttribute('role') !== 'tabpanel') $view.setAttribute('role', 'tabpanel');
      if ($view.getAttribute('aria-labelledby') !== at.id) $view.setAttribute('aria-labelledby', at.id);
    } else {
      if ($view.hasAttribute('role')) $view.removeAttribute('role');
      if ($view.hasAttribute('aria-labelledby')) $view.removeAttribute('aria-labelledby');
    }
  }

  /* ---------- ร่างความเห็น ----------
   *
   * พิมพ์ความเห็นยาว ๆ ค้างไว้แล้วเผลอปิดแผง หรือมีคนอื่นแก้งานจนหน้าจอวาดใหม่
   * ข้อความไม่ควรหาย เก็บแยกต่อคนต่อช่อง (ความเห็นของงาน คำตอบในเธรด การแก้ความเห็น)
   * ไว้ในหน่วยความจำกับ localStorage ของเครื่องนี้ ไม่ใส่ในข้อมูลกลาง
   * เพราะร่างเป็นของส่วนตัว และไม่ควรทำให้ไฟล์ของทั้งทีมเปลี่ยนทุกครั้งที่กดแป้น
   */
  var DRAFT_KEY = 'orbit.drafts';
  var drafts = (function () {
    try { return JSON.parse(global.localStorage.getItem(DRAFT_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  })();
  function draftId(key) { return (S.db.currentUserId || '') + '|' + key; }
  function getDraft(key) { return drafts[draftId(key)] || ''; }
  function setDraft(key, md) {
    if (md && md.trim()) drafts[draftId(key)] = md; else delete drafts[draftId(key)];
    try { global.localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts)); } catch (e) {}
  }

  /** ร่างความเห็นของคนที่ใช้อยู่ สำหรับวิดเจ็ต "ร่างความเห็น" บนหน้าแรก
   *  คีย์ c:<งาน> ความเห็นใหม่ · r:<ความเห็นแม่> คำตอบ · e:<ความเห็น> กำลังแก้ */
  function draftList() {
    var pre = (S.db.currentUserId || '') + '|';
    var out = [];
    Object.keys(drafts).forEach(function (k) {
      if (k.indexOf(pre) !== 0) return;
      var key = k.slice(pre.length);
      var ref = key.slice(2);
      var tid = key.charAt(0) === 'c' ? ref : (S.story(ref) || {}).taskId;
      var t = tid ? S.task(tid) : null;
      if (!t || !S.canSeeTask(t.id)) return;
      out.push({ key: key, taskId: t.id, taskName: t.name,
                 text: S.plainText(drafts[k]).replace(/\s+/g, ' ').trim() });
    });
    return out;
  }

  /* ---------- แนบไฟล์ในช่องความเห็น (แบบ Asana) ----------
   * ไฟล์ที่เลือก/ลากมาวาง/วางรูปจากคลิปบอร์ด รออยู่ในหน่วยความจำต่อคนต่อช่อง (c:<งาน> r:<ความเห็นแม่>)
   * แผงวาดใหม่ไฟล์ก็ยังอยู่ ไม่ลง localStorage (ไฟล์ใหญ่ได้ถึง 2 MB ต่อไฟล์ ที่เก็บของเบราว์เซอร์ไม่พอ)
   * กดส่งแล้วกลายเป็นไฟล์แนบของงาน + ความเห็นที่ชี้ไฟล์เหล่านั้น ในจุดย้อนกลับเดียว (S.addCommentWithFiles)
   * เพดานเดียวกับปุ่มแนบไฟล์เดิม (ATT_MAX_BYTES ต่อไฟล์) และไม่เกิน CF_MAX ไฟล์ต่อความเห็น */
  var cfPending = {}, cfBusyN = {}, cfSeq = 0, CF_MAX = S.CMT_FILES_MAX || 10;
  function cfList(key) { return cfPending[draftId(key)] || []; }
  /** ไฟล์ของช่องนี้ที่ยังอ่าน/อัปไม่เสร็จ [{ id, name, size }] — นับรวมในเพดานจำนวนไฟล์ ห้ามส่งระหว่างนั้น และโชว์เป็นชิป "กำลังอัป…" */
  function cfUploading(key) { return cfBusyN[draftId(key)] || []; }
  function cfBusy(key) { return cfUploading(key).length; }
  function cfName(f) {
    var n = f.name || '';
    if (!n || /^image\.(png|jpe?g|gif|webp)$/i.test(n)) {        // รูปที่วางจากคลิปบอร์ดชื่อ image.png ทุกรูป
      var d = new Date(), p2 = function (x) { return (x < 10 ? '0' : '') + x; };
      var ext = (/\/(\w+)/.exec(f.type || '') || [])[1] || 'png';
      n = 'image-' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes()) +
        p2(d.getSeconds()) + '.' + (ext === 'jpeg' ? 'jpg' : ext);
    }
    return n.slice(0, 200);
  }
  function cfTake(key, taskId, fileList) {
    var files = Array.prototype.slice.call(fileList || []).filter(Boolean);
    if (!files.length || !/^[cr]:/.test(key || '')) return;
    if (!S.can('comment', taskId)) { denyToast(); return; }
    /* โหมดทีม (ไฟล์บน SharePoint/OneDrive): อัปขึ้นไดรฟ์ทันทีแบบปุ่มแนบไฟล์เดิม (ui4b2.js) เก็บแค่ข้อมูลอ้างอิงไว้รอส่ง
     * ไม่ฝังเป็น data: ลงไฟล์กลางของทีม — รูปจากมือถือสิบรูปจะดันไฟล์กลางเกินเพดาน (DOC_MAX_BYTES) แล้วซิงก์ค้าง
     * เพดานขนาดของไดรฟ์ตรวจที่ OrbitFiles.upload เอง · โหมดเครื่องเดียว: อ่านเป็น data: ไม่เกิน 2 MB ต่อไฟล์ */
    var F = global.OrbitFiles, graph = !!(F && F.mode && F.mode() === 'graph');
    var ok = files;
    if (!graph) {
      var big = files.filter(function (f) { return f.size > ATT_MAX_BYTES; });
      if (big.length) {
        toast(L('“{f}” {mb} MB เกิน {n} MB ที่แนบได้', { f: big[0].name,
          mb: (big[0].size / 1048576).toFixed(1), n: Math.round(ATT_MAX_BYTES / 1048576) }));
      }
      ok = files.filter(function (f) { return f.size <= ATT_MAX_BYTES; });
    }
    var k = draftId(key);
    var room = CF_MAX - cfList(key).length - cfBusy(key);      // นับไฟล์ที่ยังอ่าน/อัปไม่เสร็จด้วย
    if (ok.length > room) { toast(L('แนบได้ไม่เกิน {n} ไฟล์ต่อความเห็น', { n: CF_MAX })); ok = ok.slice(0, Math.max(0, room)); }
    if (!ok.length) return;
    var left = ok.length;
    var add = function (item) { if (item) (cfPending[k] = cfPending[k] || []).push(item); };
    /* ไฟล์ที่กำลังอ่าน/อัปขึ้นเป็นชิป "กำลังอัป… ชื่อไฟล์" ในกล่อง (ไม่มี ×) เสร็จทีละไฟล์ก็กลายเป็นชิปปกติทีละไฟล์
     * อัปไม่สำเร็จ = ขึ้นข้อความแล้วชิปหายไป */
    var redraw = function (focus) {
      if (!state.openTaskId) return;
      renderDrawer();
      var ed = focus && $drawer.querySelector('.rte-compose[data-key="' + cssEsc(key) + '"]');
      if (ed) global.RichText.focusEnd(ed);
    };
    var jobs = ok.map(function (f) { return { id: 'u' + (++cfSeq), name: cfName(f), size: f.size }; });
    cfBusyN[k] = (cfBusyN[k] || []).concat(jobs);
    if (graph) redraw(false);              // อ่านไฟล์ในเครื่องเร็วมาก ไม่ต้องวาดชิปกำลังอัปก่อน
    var finish = function (job) {
      cfBusyN[k] = (cfBusyN[k] || []).filter(function (x) { return x !== job; });
      redraw(--left === 0);
    };
    ok.forEach(function (f, i) {
      var job = jobs[i], name = job.name;
      var done = function () { finish(job); };
      if (graph) {
        F.upload(f, name, taskId).then(function (m) {
          add({ name: m.name || name, size: m.size || f.size, mime: m.mime || f.type || null, url: m.url || m.webUrl || '',
                driveId: m.driveId, driveItemId: m.driveItemId, webUrl: m.webUrl });
        }, function (e) {
          toast(L('อัปโหลด “{f}” ไม่สำเร็จ', { f: name }) + (e && e.status ? ' (' + e.status + ')' : ''));
        }).then(done);
        return;
      }
      var fr = new FileReader();
      fr.onload = function () { add({ name: name, size: f.size, mime: f.type || null, url: fr.result }); done(); };
      fr.onerror = function () { toast(L('อ่านไฟล์ไม่สำเร็จ')); done(); };
      fr.readAsDataURL(f);
    });
  }
  function cfPick(key, taskId) {
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.multiple = true;
    inp.addEventListener('change', function () { cfTake(key, taskId, inp.files); });
    inp.click();
  }
  /* ลากไฟล์มาวางบนกล่องความเห็น/ช่องตอบกลับ */
  function cfBoxOf(t) {
    var box = t && t.closest && t.closest('.comment-box, .reply-box');
    return box && $drawer.contains(box) && box.querySelector('.rte-compose') ? box : null;
  }
  function cfHasFiles(e) {
    var ty = e.dataTransfer && e.dataTransfer.types;
    return !!ty && Array.prototype.indexOf.call(ty, 'Files') >= 0;
  }
  /* ไฟล์ที่ลากมาตกที่อื่นในแผงงาน (ไม่ใช่กล่องความเห็น) ส่งเข้าช่องความเห็นหลักแทน
   * ไม่งั้นเบราว์เซอร์เปิดไฟล์นั้นแทนหน้าแอป ไฟล์ที่รอส่งและร่างที่พิมพ์ค้างหายหมด */
  function cfMainBox() {
    var ed = document.getElementById('commentInput');
    return ed && $drawer.contains(ed) ? ed.closest('.comment-box') : null;
  }
  document.addEventListener('dragover', function (e) {
    if (!cfHasFiles(e) || !e.target || !$drawer.contains(e.target)) return;
    e.preventDefault();
    var box = cfBoxOf(e.target) || cfMainBox();
    e.dataTransfer.dropEffect = box ? 'copy' : 'none';
    Array.prototype.forEach.call($drawer.querySelectorAll('.cf-drop'), function (x) { if (x !== box) x.classList.remove('cf-drop'); });
    if (box) box.classList.add('cf-drop');
  });
  document.addEventListener('dragleave', function (e) {
    if (e.relatedTarget && $drawer.contains(e.relatedTarget)) return;      // ยังอยู่ในแผง dragover จัดการเอง
    Array.prototype.forEach.call($drawer.querySelectorAll('.cf-drop'), function (x) { x.classList.remove('cf-drop'); });
  });
  document.addEventListener('drop', function (e) {
    if (!cfHasFiles(e) || !e.target || !$drawer.contains(e.target)) return;
    e.preventDefault();
    Array.prototype.forEach.call($drawer.querySelectorAll('.cf-drop'), function (x) { x.classList.remove('cf-drop'); });
    var box = cfBoxOf(e.target) || cfMainBox();
    if (!box) return;          // ดูอย่างเดียว (ไม่มีช่องความเห็น) — แค่กันเบราว์เซอร์เปิดไฟล์
    var ed = box.querySelector('.rte-compose');
    cfTake(ed.dataset.key, ed.dataset.id, e.dataTransfer.files);
  });
  /* วางรูปจากคลิปบอร์ด (จับภาพหน้าจอแล้ว Ctrl+V) — เฉพาะเมื่อคลิปบอร์ดมีแต่ไฟล์
   * คัดลอกข้อความจาก Word/Excel มักมีรูปของข้อความติดมาด้วย ถ้าเอาไฟล์ด้วยจะได้รูปแนบที่ไม่ได้ตั้งใจ */
  document.addEventListener('paste', function (e) {
    var ed = e.target && e.target.closest ? e.target.closest('.rte-compose') : null;
    if (!ed || !$drawer.contains(ed) || !/^[cr]:/.test(ed.dataset.key || '')) return;
    var cd = e.clipboardData;
    if (!cd || (cd.getData('text/plain') || '').trim()) return;
    var files = [];
    Array.prototype.forEach.call(cd.items || [], function (it) {
      if (it.kind === 'file') { var f = it.getAsFile(); if (f) files.push(f); }
    });
    if (!files.length && cd.files) files = Array.prototype.slice.call(cd.files);
    if (!files.length) return;
    e.preventDefault();
    cfTake(ed.dataset.key, ed.dataset.id, files);
  });

  /** ตัวแก้ไขที่โฟกัสอยู่ในแผงงาน — เก็บไว้ก่อนวาดใหม่ แล้วคืนเนื้อหาและเคอร์เซอร์ให้หลังวาด
   *  ไม่งั้นทุกครั้งที่ซิงก์ข้อมูลเข้ามาระหว่างพิมพ์ ข้อความที่ยังไม่บันทึกจะหายและโฟกัสหลุด */
  function captureEditor() {
    var ae = document.activeElement;
    if (!ae || !ae.classList || !ae.classList.contains('rte') || !$drawer.contains(ae)) return null;
    return { key: ae.dataset.key, html: ae.innerHTML, off: global.RichText.caretOffsets(ae) };
  }
  function restoreEditor(keep) {
    if (!keep) return;
    var ne = $drawer.querySelector('.rte[data-key="' + keep.key + '"]');
    if (!ne) return;
    ne.innerHTML = keep.html;
    ne.focus();
    global.RichText.setOffsets(ne, keep.off);
  }

  var drawerRendering = false;

  /** ส่งจากช่องพิมพ์ช่องไหนก็ได้ — ความเห็นใหม่ คำตอบในเธรด หรือบันทึกการแก้ความเห็น */
  function submitComposer(ed) {
    var key = ed.dataset.key || '';
    var kind = key.charAt(0), ref = key.slice(2);
    var act = kind === 'c' ? 'send-comment' : kind === 'r' ? 'send-reply' : 'comment-save';
    if (!allowed(act, ed)) return;
    var md = global.RichText.fromNode(ed);
    if (kind !== 'e' && cfBusy(key)) { toast(L('รอให้ไฟล์แนบเสร็จก่อน แล้วค่อยส่ง')); return; }
    var files = kind === 'e' ? [] : cfList(key).slice();      // แนบไฟล์อย่างเดียวไม่ต้องพิมพ์ก็ส่งได้ (แบบ Asana)
    if (!md.trim() && !files.length) { if (kind !== 'e') toast(L('พิมพ์ข้อความก่อน')); return; }
    var send = function () {
      /* ล้างช่องก่อนบันทึก การบันทึกทำให้แผงวาดใหม่และคืนเนื้อหาของช่องที่โฟกัสอยู่
       * ถ้ายังไม่ล้าง ข้อความที่เพิ่งส่งไปจะเด้งกลับมาอยู่ในช่องอีกรอบ */
      ed.innerHTML = '';
      setDraft(key, '');
      var sent = null;
      /* ไฟล์รอส่งออกจากช่องก่อนบันทึกด้วยเหตุผลเดียวกัน — ส่งไม่สำเร็จ (ไม่มีสิทธิ์) คืนไฟล์ให้ */
      if (kind === 'c' || kind === 'r') {
        var held = cfPending[draftId(key)];
        delete cfPending[draftId(key)];
        var cTask = kind === 'c' ? ref : ed.dataset.id, cParent = kind === 'r' ? ref : null;
        if (cParent) state.openThreads[cParent] = true;
        sent = files.length ? S.addCommentWithFiles(cTask, md, cParent, files) : S.addComment(cTask, md, cParent);
        if (!sent) {
          /* ส่งไม่สำเร็จ (ไม่มีสิทธิ์ ฯลฯ) — คืนข้อความและไฟล์ให้ช่องเดิม
           * ต้องใส่กลับในช่องที่โฟกัสอยู่ก่อนวาดใหม่ ไม่งั้น captureEditor เก็บช่องว่าง ๆ ไปทับร่าง */
          if (held) cfPending[draftId(key)] = held;
          if (md.trim()) {
            setDraft(key, md);
            if (ed.isConnected) ed.innerHTML = global.RichText.toHtml(md, { editable: true });
          }
          if (held || md.trim()) renderDrawer();
        }
      } else {
        state.editStory = null;
        if (!S.editComment(ref, md)) renderDrawer();   // ไม่ได้แก้อะไร ก็แค่ปิดโหมดแก้
      }
      /* Sprint 1A — บอกให้เห็นว่าส่งไปแล้ว: เลื่อนไปหาความเห็นใหม่แล้วไฮไลต์ + ข้อความ "ส่งแล้ว"
       * เดิมส่งแล้วเงียบ ความเห็นใหม่อาจอยู่นอกจอ คนเลยกดซ้ำหรือคิดว่ายังไม่ส่ง */
      if (sent && state.openTaskId) {
        state.flashStory = sent.id;
        renderDrawer();
        toast(L('ส่งแล้ว'));
      }
    };
    /* Sprint 1B — @ชื่อ คนนอกโปรเจกต์ปิด = เขากลายเป็นผู้ติดตามและเห็นทั้งงาน ถามก่อนส่ง
     * ยกเลิกแล้วข้อความยังอยู่ในช่อง แก้ชื่อออกแล้วส่งใหม่ได้ */
    var cTid = kind === 'e' ? ((S.story(ref) || {}).taskId || null) : (kind === 'c' ? ref : ed.dataset.id);
    confirmReveal(cTid, S.mentionedIn(md), send);
  }

  /* Sprint 1A — กดปุ่มส่งแล้วไม่ให้ช่องพิมพ์เสียโฟกัส
   * ถ้าช่องเสียโฟกัสตอนกดเมาส์ลง แถบเครื่องมือหุบ กล่องเตี้ยลง ปุ่มเลื่อนหนีจากใต้เมาส์/นิ้วก่อนปล่อย
   * คลิกแรกจึงหาย (มือถือแป้นพิมพ์ยังหุบด้วย ยิ่งเลื่อนมาก) ห้ามการย้ายโฟกัสไว้ คลิกจึงถึงปุ่มเสมอ */
  var SEND_ACTS = ['send-comment', 'send-reply', 'comment-save', 'post-message', 'msg-reply', 'cf-pick', 'cf-remove'];

  /* ประกาศ/ตอบในหน้าประกาศแล้ว ช่องพิมพ์ที่เพิ่งส่งยังโฟกัสอยู่และแถบเครื่องมือยังกาง (rte-on)
   * พอผู้ใช้ไปคลิกช่อง "ตอบ" ของประกาศใหม่ ช่องบนค่อยหุบตามหลัง หน้าเลื่อนขึ้น ~38px ระหว่างพิมพ์
   * ปุ่ม "ตอบ" ที่เล็งไว้จึงขยับหนี คลิกแรกหาย — หลังส่งสำเร็จให้ช่องนั้นหุบทันทีเลย ไม่มีอะไรค้างให้หุบทีหลัง */
  function settleComposer(ed) {
    if (!ed) return;
    if (document.activeElement === ed && ed.blur) ed.blur();
    var w = ed.closest && ed.closest('.rte-wrap');
    if (w) w.classList.remove('rte-on');
  }
  document.addEventListener('mousedown', function (e) {
    var b = e.target.closest && e.target.closest('[data-act]');
    if (!b || SEND_ACTS.indexOf(b.dataset.act) < 0) return;
    var ae = document.activeElement;
    if (ae && ae.classList && ae.classList.contains('rte')) e.preventDefault();
  }, true);

  /** เปิดงานใหม่ เริ่มแผงจากสภาพตั้งต้นเสมอ */
  function resetDrawerState() {
    /* เปิดงานใหม่ให้กลับมาที่แท็บความเห็นเสมอ
     * ถ้าจำแท็บข้ามงาน คนที่เผลอเปิดค้างไว้ที่ความเคลื่อนไหวทั้งหมด
     * จะเจอบันทึกอัตโนมัติกองหนึ่งทุกครั้งที่เปิดงาน แทนที่จะเจอสิ่งที่ทีมคุยกันไว้ */
    state.actTab = 'comments';
    state.actAll = false;
    state.openThreads = {};
    state.editStory = null;
  }

  /* ---------- บันทึกรายละเอียดงานตอนออกจากช่อง ----------
   *
   * ปัญหาของการบันทึกตอน blur คือมันเกิดตอนกดเมาส์ลงบนปุ่มอื่น ก่อนปล่อยเมาส์
   * การบันทึกทำให้แผงวาดใหม่ทั้งแผง ปุ่มที่กำลังกดอยู่จึงถูกแทนที่ก่อนจะเกิด click
   * ผลคือกดครั้งแรกหลังพิมพ์รายละเอียดแล้วไม่มีอะไรเกิดขึ้น
   * จึงเลื่อนการบันทึกไปทำหลังปล่อยเมาส์ ให้ click ของปุ่มนั้นทำงานกับหน้าจอเดิมก่อน */
  var mouseIsDown = false, afterMouse = [];
  document.addEventListener('mousedown', function () { mouseIsDown = true; }, true);
  document.addEventListener('mouseup', function () {
    mouseIsDown = false;
    if (!afterMouse.length) return;
    var run = afterMouse;
    afterMouse = [];
    setTimeout(function () { run.forEach(function (fn) { fn(); }); }, 0);
  }, true);
  function afterClick(fn) { if (mouseIsDown) afterMouse.push(fn); else fn(); }

  function saveNotes(ed) {
    if (drawerRendering) return;
    var tid = ed.dataset.id;
    var t = S.task(tid);
    if (!t) return;
    var md = global.RichText.fromNode(ed);
    if (md === (t.notes || '')) return;
    if (!allowed('edit-notes', ed)) return;
    afterClick(function () { if (S.task(tid)) S.updateTask(tid, { notes: md }); });
  }

  document.addEventListener('focusout', function (e) {
    var ed = e.target;
    if (ed && ed.classList && ed.classList.contains('rte') && ed.dataset.save === 'notes') saveNotes(ed);
  });

  /* ช่องความเห็นเก็บร่างทุกครั้งที่พิมพ์ */
  document.addEventListener('input', function (e) {
    var ed = e.target;
    if (!ed || !ed.classList || !ed.classList.contains('rte-compose')) return;
    setDraft(ed.dataset.key, global.RichText.fromNode(ed));
  });

  /* ลิงก์ในตัวแก้ไข ถามด้วยหน้าต่างของแอป ไม่ใช่ prompt() ของเบราว์เซอร์ */
  global.RichText.ask = function (title, value, cb) {
    askText(title, value, cb, { type: 'url', ok: L('ใส่ลิงก์'),
      note: L('เว้นว่างแล้วกดตกลงเพื่อเอาลิงก์ออก') });
  };

  /* แผงงานลากขอบซ้ายเพื่อปรับความกว้างได้แบบ Asana — จำไว้ในเครื่องนี้ (ไม่ใช่ข้อมูลกลาง)
   * ดับเบิลคลิกที่ขอบ = กลับเป็นความกว้างเดิม · คีย์บอร์ด: ลูกศรซ้าย/ขวา ทีละ 24px
   * จอแคบ (≤ 860px) แผงเต็มจอเหมือนเดิม ไม่มีที่จับ (CSS ซ่อน) */
  var DW_KEY = 'orbit.drawerW', DW_MIN = 380;
  function dwMaxW() { return Math.max(DW_MIN, global.innerWidth - 320); }
  function dwClamp(w) { return Math.round(Math.min(dwMaxW(), Math.max(DW_MIN, w))); }
  function dwApply(w) {
    if (w) $drawer.style.setProperty('--drawer-user-w', dwClamp(w) + 'px');
    else $drawer.style.removeProperty('--drawer-user-w');
  }
  function dwSaved() {
    try { var n = parseInt(global.localStorage.getItem(DW_KEY), 10); return n > 0 ? n : 0; } catch (e) { return 0; }
  }
  function dwSave(w) {
    try { if (w) global.localStorage.setItem(DW_KEY, String(w)); else global.localStorage.removeItem(DW_KEY); } catch (e) { /* ไม่มีที่เก็บ */ }
  }
  function dwResizeHandle() {
    var w = Math.round($drawer.getBoundingClientRect().width) || 0;
    return '<div class="dw-resize" role="separator" aria-orientation="vertical" tabindex="0"' +
      ' aria-valuemin="' + DW_MIN + '" aria-valuemax="' + dwMaxW() + '" aria-valuenow="' + w + '"' +
      ' aria-label="' + R.esc(L('ลากเพื่อปรับความกว้าง')) + '" title="' +
      R.esc(L('ลากเพื่อปรับความกว้าง') + ' · ' + L('ดับเบิลคลิกเพื่อกลับเป็นขนาดเดิม')) + '"></div>';
  }
  /* ปรับความกว้างเองแล้ว = เลิกโหมดขยายกว้าง (ปุ่มขยาย) ให้ขนาดที่ลากเป็นตัวจริง */
  function dwLeaveWide() {
    if (!state.dwWide) return;
    state.dwWide = false;
    $drawer.classList.remove('wide');
    /* ปุ่ม ⤢ บนหัวแผงกลับเป็น "ขยาย" ด้วย (ไม่วาดแผงใหม่กลางการลาก) */
    var wb = $drawer.querySelector('.dw-wide-btn');
    if (wb) {
      wb.innerHTML = I('expand', 14);
      wb.title = L('ขยาย');
      wb.setAttribute('aria-label', L('ขยาย'));
    }
  }
  dwApply(dwSaved());
  (function () {
    var drag = null;
    $drawer.addEventListener('pointerdown', function (e) {
      var h = e.target.closest && e.target.closest('.dw-resize');
      if (!h || e.button !== 0) return;
      e.preventDefault();
      drag = { x: e.clientX, w: $drawer.getBoundingClientRect().width, h: h, id: e.pointerId };
      try { h.setPointerCapture(e.pointerId); } catch (er) { /* เบราว์เซอร์เก่า */ }
      h.classList.add('drag');
      document.body.classList.add('dw-resizing');
    });
    /* ฟังที่ document ไม่ใช่ที่แผง — ถ้าแผงวาดใหม่กลางการลาก (ซิงก์/เตือนความจำ) ที่จับเดิมหลุดจาก DOM
     * pointer capture หายไปด้วย ปล่อยเมาส์นอกแผงแล้วจะไม่มี pointerup มาถึงแผง การลากค้างและความกว้างตามเมาส์ไปตลอด
     * pointermove ที่ไม่มีปุ่มกดอยู่แล้ว (buttons 0) = ปล่อยไปแล้วแต่เราพลาด pointerup ก็จบการลากตรงนั้น */
    document.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      if (e.buttons === 0) { end(e); return; }
      dwLeaveWide();
      dwApply(drag.w + (drag.x - e.clientX));
    });
    function end(e) {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      drag.h.classList.remove('drag');
      document.body.classList.remove('dw-resizing');
      var w = dwClamp($drawer.getBoundingClientRect().width);
      var hNow = $drawer.querySelector('.dw-resize') || drag.h;      // อาจเป็นที่จับตัวใหม่หลังวาดใหม่
      hNow.setAttribute('aria-valuenow', String(w));
      if (Math.abs(w - drag.w) >= 2) dwSave(w);
      drag = null;
    }
    document.addEventListener('pointerup', end, true);
    document.addEventListener('pointercancel', end, true);
    $drawer.addEventListener('dblclick', function (e) {
      if (!(e.target.closest && e.target.closest('.dw-resize'))) return;
      dwApply(0); dwSave(0);
      toast(L('แผงงานกลับเป็นความกว้างเดิมแล้ว'));
    });
    $drawer.addEventListener('keydown', function (e) {
      var h = e.target.closest && e.target.closest('.dw-resize');
      if (!h) return;
      var step = e.key === 'ArrowLeft' ? 24 : e.key === 'ArrowRight' ? -24 : 0;
      /* Home = กลับเป็นความกว้างเดิม · End = กว้างสุด — บอกค่าใหม่ให้โปรแกรมอ่านหน้าจอด้วย (aria-valuenow) */
      if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        dwLeaveWide();
        if (e.key === 'Home') { dwApply(0); dwSave(0); } else { dwApply(dwMaxW()); dwSave(dwClamp(dwMaxW())); }
        h.setAttribute('aria-valuenow', String(Math.round($drawer.getBoundingClientRect().width)));
        h.setAttribute('aria-valuemax', String(dwMaxW()));
        return;
      }
      if (!step) return;
      e.preventDefault();
      dwLeaveWide();
      var w = dwClamp($drawer.getBoundingClientRect().width + step);
      dwApply(w); dwSave(w);
      h.setAttribute('aria-valuenow', String(w));
    });
    /* หน้าต่างเล็กลงจนแผงที่จำไว้กว้างเกิน: บีบให้พอดี (ไม่เขียนทับค่าที่จำ) */
    global.addEventListener('resize', function () { var s = dwSaved(); if (s) dwApply(s); });
  })();

  /* หัวแผงแบบ Asana: ชื่องานเลื่อนพ้นขอบบนของเนื้อหาแล้ว หัวแผงโชว์ ✓ + ชื่องานแทนปุ่มทำเสร็จ (.dw-head.scrolled)
   * ใช้ IntersectionObserver กับช่องชื่องาน ไม่ต้องคำนวณทุกครั้งที่เลื่อน · เบราว์เซอร์เก่าใช้ scroll แทน
   * วาดแผงใหม่ = ตัวเฝ้าใหม่ (ช่องชื่อเป็นโหนดใหม่) ตั้งค่าแรกทันทีจากตำแหน่งเลื่อนที่คืนให้ หัวแผงจึงไม่กะพริบ */
  var dwTitleObs = null;
  function dwWatchTitle(body) {
    if (dwTitleObs) { dwTitleObs.disconnect(); dwTitleObs = null; }
    var head = $drawer.querySelector('.dw-head'), ti = $drawer.querySelector('.dw-title');
    if (!head || !ti || !body) return;
    var set = function (hidden) { head.classList.toggle('scrolled', !!hidden); };
    set(ti.getBoundingClientRect().bottom < body.getBoundingClientRect().top);
    if (global.IntersectionObserver) {
      dwTitleObs = new global.IntersectionObserver(function (ents) {
        var en = ents[ents.length - 1];
        set(!en.isIntersecting && en.boundingClientRect.top < (en.rootBounds ? en.rootBounds.top : 0) + 1);
      }, { root: body, threshold: 0 });
      dwTitleObs.observe(ti);
    } else {
      body.addEventListener('scroll', function () { set(ti.getBoundingClientRect().bottom < body.getBoundingClientRect().top); }, { passive: true });
    }
  }

  function renderDrawer() {
    return global.OrbitGuard.guard('drawer', renderDrawerRaw, function () {
      drawerRendering = false;
      $drawer.innerHTML = global.OrbitGuard.card('drawer', { close: true });
      $drawer.classList.add('open');
      $dwBack.classList.add('open');
      $drawer.setAttribute('aria-hidden', 'false');
    });
  }

  function renderDrawerRaw() {
    /* UX ธ.ค. ข้อ 5 — จอเดสก์ท็อป (≥ 1024) แผงงานลอยทับเนื้อหาแบบ Asana แถบซ้ายไม่ยุบเอง (เดิม < 1440 ยุบเหลือราง หาเมนูไม่เจอ)
     * ยุบเหลือรางเฉพาะจอแคบ 861–1023 ที่แผงงานกินเกือบครึ่งจอ · dw-over = มีแผงลอยอยู่ (Gantt/ไทม์ไลน์ปรับตัวให้ยังใช้ได้) */
    var dwOn = !!(state.openTaskId && S.task(state.openTaskId));
    document.body.classList.toggle('sb-auto', dwOn && global.innerWidth < 1024);
    document.body.classList.toggle('dw-over', dwOn && global.innerWidth >= 1024);
    if (state.openTaskId && S.task(state.openTaskId)) {
      var keep = captureEditor();
      /* ปุ่มในแผงที่โฟกัสอยู่ (ทำเสร็จ ถูกใจ แท็บความเห็น …) ถูกวาดใหม่ — โฟกัสกลับไปที่ปุ่มเทียบเท่าในแผงใหม่ */
      var dfa = document.activeElement;
      var dKeep = dfa && dfa !== $drawer && $drawer.contains(dfa) && !dfa.isContentEditable ? global.A11y.describe(dfa) : null;
      var body = $drawer.querySelector('.dw-body');
      var sameTask = $drawer.dataset.task === state.openTaskId;
      var scroll = body && sameTask ? body.scrollTop : 0;
      if (state.editStory && !S.story(state.editStory)) state.editStory = null;
      drawerRendering = true;
      global.RichText.closeMention();
      $drawer.innerHTML = R.drawer(state.openTaskId,
        { actTab: state.actTab, actSort: state.actSort, actAll: state.actAll,
          wide: state.dwWide, moreFields: state.dwMore, pMore: state.dwPMore, fsOn: state.dwFS, fq: state.dwFQ,
          draft: getDraft, pending: cfList, uploading: cfUploading, openThreads: state.openThreads, subView: state.subView,
          editStory: state.editStory, flashStory: state.flashStory });
      drawerRendering = false;
      $drawer.insertAdjacentHTML('afterbegin', dwResizeHandle());
      $drawer.dataset.task = state.openTaskId;
      $drawer.classList.toggle('wide', !!state.dwWide);
      $drawer.classList.add('open');
      $dwBack.classList.add('open');
      $drawer.setAttribute('aria-hidden', 'false');
      $drawer.setAttribute('aria-label', L('รายละเอียดงาน'));
      global.A11y.patch($drawer);
      autoGrow($drawer.querySelector('.dw-title'));
      var nb = $drawer.querySelector('.dw-body');
      if (nb) nb.scrollTop = scroll;
      dwWatchTitle(nb);
      restoreEditor(keep);
      if (dKeep && global.A11y.lost() && !$mdBack.classList.contains('open')) global.A11y.restore(dKeep, true);
      if (state.flashStory) {
        var fs = document.getElementById('st-' + state.flashStory);
        state.flashStory = null;
        /* เลื่อนทันที ไม่ใช้ smooth เพราะแผงยังเลื่อนเข้ามาจากขอบจออยู่ แอนิเมชันจะตีกันจนไม่ถึงที่ */
        var scrollToStory = function () {
          if (!fs.isConnected || !nb) return;
          var top = fs.getBoundingClientRect().top - nb.getBoundingClientRect().top;
          nb.scrollTop += top - Math.max(0, (nb.clientHeight - fs.offsetHeight) / 2);
        };
        if (fs) { scrollToStory(); setTimeout(scrollToStory, 220); }
      }
      markReqMiss();
      watchDwFoot();
    } else {
      document.body.classList.remove('dw-open');
      delete $drawer.dataset.task;
      $drawer.classList.remove('open');
      $dwBack.classList.remove('open');
      $drawer.setAttribute('aria-hidden', 'true');
      state.openTaskId = null;
    }
  }

  /* UX ธ.ค. ข้อ 8 — ติ๊กเสร็จไม่ได้เพราะฟิลด์ที่ต้องกรอกยังว่าง: เปิดแผงงาน ไฮไลต์ช่องที่ขาด บอกเหตุผลที่ช่อง และโฟกัสช่องแรก
   * (เดิมขึ้นแค่ข้อความลอยแวบเดียว ต้องไปหาเองว่าช่องไหน) ไฮไลต์หายเองเมื่อกรอกครบ */
  /* UX ธ.ค. ข้อ 15 — ป้ายนาฬิกาจับเวลาลอยมุมขวาล่างเคยทับปุ่ม 📎/ส่ง ของช่องความเห็น: เปิดแผงงานอยู่ = ยกป้ายขึ้นเหนือช่องความเห็น
   * วัดความสูงช่องความเห็นจริง (โตตามข้อความที่พิมพ์) ใส่ตัวแปร --dwfoot */
  var dwFootObs = null;
  function watchDwFoot() {
    document.body.classList.add('dw-open');
    var foot = $drawer.querySelector('.dw-foot');
    var set = function () { document.body.style.setProperty('--dwfoot', (foot && foot.isConnected ? foot.offsetHeight : 0) + 'px'); };
    set();
    if (dwFootObs) dwFootObs.disconnect();
    if (foot && global.ResizeObserver) { dwFootObs = new global.ResizeObserver(set); dwFootObs.observe(foot); }
  }
  function reqMissIds(tid) {
    var t = S.task(tid);
    if (!t || t.parentId) return [];
    var out = [];
    S.projectsOfTask(S.rootOf(t).id).forEach(function (x) {
      var p = x.project;
      (p.requiredFields || []).forEach(function (fid) {
        var v = S.fieldValue(tid, fid);
        if ((v == null || v === '' || (Array.isArray(v) && !v.length)) && out.indexOf(fid) < 0) out.push(fid);
      });
    });
    return out;
  }
  function markReqMiss(focusFirst) {
    var rm = state.reqMiss;
    if (!rm || rm.tid !== state.openTaskId) return;
    var ids = reqMissIds(rm.tid);
    if (!ids.length) { state.reqMiss = null; return; }
    var first = null;
    ids.forEach(function (fid) {
      Array.prototype.forEach.call($drawer.querySelectorAll('.dw-pv [data-field="' + fid + '"]'), function (inp) {
        var row = inp.closest('.dw-prow');
        if (!row) return;
        if (!first) first = inp;
        if (row.classList.contains('dw-req-miss')) return;
        row.classList.remove('dw-hide');
        row.classList.add('dw-req-miss');
        inp.setAttribute('aria-invalid', 'true');
        var msg = document.createElement('div');
        msg.className = 'dw-req-msg';
        msg.id = 'reqmsg-' + fid;
        msg.textContent = L('ต้องกรอกช่องนี้ก่อนทำงานให้เสร็จ');
        row.querySelector('.dw-pv').appendChild(msg);
        inp.setAttribute('aria-describedby', msg.id);
      });
    });
    if (focusFirst && first) {
      try { first.scrollIntoView({ block: 'center' }); } catch (e) { first.scrollIntoView(); }
      try { first.focus({ preventScroll: true }); } catch (e) { first.focus(); }
    }
  }
  function showReqMiss(tid) {
    if (!S.task(tid) || !reqMissIds(tid).length) return false;
    state.reqMiss = { tid: tid };
    if (state.openTaskId !== tid) openTask(tid); else renderDrawer();
    setTimeout(function () { markReqMiss(true); }, 60);
    return true;
  }

  function autoGrow(el) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }

  /* หน้าต่างลำดับก่อนหลังที่เปิดอยู่ตามข้อมูลด้วย (ย้อนกลับจากข้อความแจ้ง ซิงก์ เปลี่ยนชนิดการรอ) */
  S.onChange(function () { renderAll(); noticeNewInbox(); refreshDepModal(); });

  /* ข้อผิดพลาดที่ไม่มีใครดัก: แจ้งแบบไม่บล็อก (errlog.js จำกัดนาทีละครั้ง) */
  global.OrbitGuard.notify = function (msg) { toast(msg); };
  /* สวิตช์ปิดฟีเจอร์ (flags.json) เพิ่งดึงมาและค่าเปลี่ยน — วาดใหม่ให้ตรงกัน */
  global.addEventListener('orbit:flags', function () { renderAll(); });
  /** ฟีเจอร์ถูกปิดไหม — ปิดอยู่จะขึ้น toast "ปิดใช้งานชั่วคราว" แล้วคืน true */
  function flagOff(name) { return global.OrbitFlags.blocked(name, toast); }
  /** ฟีเจอร์ที่ซ่อนได้ด้วยสวิตช์ใน flags.json เปิดอยู่ไหม (ใช้ตัดสินว่าจะแสดงปุ่ม/เมนูหรือไม่) */
  function feat(name) { return global.OrbitFlags.on(name); }

  /** style.background คืนเป็น rgb() — แปลงกลับเป็น hex ให้เก็บลงข้อมูล */
  function rgbToHex(v) {
    if (!v) return S.OPTION_COLORS[0];
    if (v.charAt(0) === '#') return v;
    var m = v.match(/(\d+)\D+(\d+)\D+(\d+)/);
    if (!m) return S.OPTION_COLORS[0];
    return '#' + [m[1], m[2], m[3]].map(function (x) {
      var h = Number(x).toString(16);
      return h.length < 2 ? '0' + h : h;
    }).join('');
  }

  /** เมนูเลือกค่าของฟิลด์ตัวเลือก ใช้ทั้งเซลล์ในตารางและแผงงาน */
  function optionMenu(tid, f) {
    var fid = f.id;
    var cur = S.fieldValue(tid, fid);
    var multi = f.type === 'multi';
    var chosen = multi ? [].concat(cur || []) : [cur];
    var oh = '';
    if (!multi) {
      oh += '<button data-act="cell-set-option" data-id="' + R.esc(tid) + '" data-field="' +
        R.esc(fid) + '" data-v="">' + L('ไม่ระบุ') + '</button>';
    }
    (f.options || []).forEach(function (o) {
      var on = chosen.indexOf(o.name) >= 0;
      oh += '<button data-act="' + (multi ? 'cell-toggle-option' : 'cell-set-option') +
        '" data-id="' + R.esc(tid) + '" data-field="' + R.esc(fid) +
        '" data-v="' + R.esc(o.name) + '">' +
        '<span class="opt-pill" data-tint style="' + global.A11y.tintStyle(R.esc(o.color)) + '">' + R.esc(o.name) + '</span>' +
        (on ? '<span style="margin-left:auto">' + I('check', 13) + '</span>' : '') +
        '</button>';
    });
    if (!(f.options || []).length) {
      oh += '<div style="padding:8px 10px;font-size:13px;color:var(--fg-faint)">' +
        L('ฟิลด์นี้ยังไม่มีตัวเลือก') + '</div>';
    }
    return oh;
  }

  /** หาฟิลด์จากรหัส — ฟิลด์เป็นของโปรเจกต์ แต่แผงงานไม่รู้ว่ามาจากโปรเจกต์ไหน */
  function findField(fid) {
    var hit = null;
    S.db.projects.forEach(function (p) {
      (p.fields || []).forEach(function (f) { if (f.id === fid) hit = f; });
    });
    return hit;
  }

  /** แก้ค่าในเซลล์ตาราง — เลือกวิธีตามชนิดของคอลัมน์ */
  function editCell(cell) {
    var kind = cell.dataset.cell;
    var tid = cell.dataset.id;
    var t = S.task(tid);
    if (!t) return;

    if (kind === 'assignee') {
      if (popIsOpenFor(cell)) { closePops(); return; }
      if (!S.can('write', tid)) { openTask(tid); return; }      // แก้ไม่ได้ = ไม่มีตัวเลือกคน เปิดดูงานแทน
      if (getComputedStyle(cell).position === 'static') cell.style.position = 'relative';
      openAssigneePop(cell, tid, 'cell-set-assignee');
      return;
    }

    if (kind === 'due' || kind === 'start') { openTaskDatePicker(cell, tid, kind); return; }      // Date+Grid — ปฏิทินเลือกช่วงวันทันที (งานที่รออยู่เลื่อนตามใน setDates)
    if (kind === 'priority') {
      if (popIsOpenFor(cell)) { closePops(); return; }
      var prh = '';
      S.PRIORITIES.forEach(function (x) {
        prh += '<button data-act="cell-set-priority" data-id="' + R.esc(tid) + '" data-v="' + x.id + '">' +
          '<span class="swatch" style="background:' + x.color + '"></span> ' + L(x.label) + '</button>';
      });
      cell.style.position = 'relative';
      openPop(cell, prh);
      return;
    }

    var fid = cell.dataset.field;
    var p = S.project(state.route.id);
    var f = p.fields.filter(function (x) { return x.id === fid; })[0];
    if (!f) return;
    var cur = S.fieldValue(tid, fid);
    if (f.type === 'formula') return;          // 3c — สูตรแก้ไม่ได้
    if (f.type === 'ref') {                      // 3c — เลือกงาน/โปรเจกต์/พอร์ตโฟลิโอ
      if (popIsOpenFor(cell)) { closePops(); return; }
      cell.style.position = 'relative';
      openPop(cell, refPop(tid, fid, ''));
      setTimeout(function () { var q = document.getElementById('refQ'); if (q) q.focus(); }, 20);
      return;
    }

    if (f.type === 'select' || f.type === 'multi') {
      if (popIsOpenFor(cell)) { closePops(); return; }
      cell.style.position = 'relative';
      openPop(cell, optionMenu(tid, f));
      return;
    }

    if (f.type === 'person') {
      if (popIsOpenFor(cell)) { closePops(); return; }
      var ph2 = '<button data-act="cell-set-option" data-id="' + R.esc(tid) + '" data-field="' +
        R.esc(fid) + '" data-v="">' + L('ไม่ระบุ') + '</button>';
      S.orgPeople().forEach(function (u) {
        ph2 += '<button data-act="cell-set-option" data-id="' + R.esc(tid) + '" data-field="' +
          R.esc(fid) + '" data-v="' + R.esc(u.id) + '">' + R.avatar(u) + ' ' +
          R.esc(u.name) + '</button>';
      });
      cell.style.position = 'relative';
      openPop(cell, ph2);
      return;
    }

    if (f.type === 'date') {      // Date+Grid — ฟิลด์วันที่ใช้ปฏิทินตัวเดียวกัน (วันเดียว)
      openDatePicker(cell, {
        range: false,
        read: function () { var cv = S.fieldValue(tid, fid); return { start: '', due: cv ? String(cv).slice(0, 10) : '' }; },
        apply: function (p) { S.setFieldValue(tid, fid, p.due || null); }
      });
      return;
    }
    var itype = f.type === 'number' ? 'number' : 'text';
    inlineInput(cell, itype, cur == null ? '' : cur, function (v) {
      if (f.type === 'number') S.setFieldValue(tid, fid, v === '' ? null : Number(v));
      else S.setFieldValue(tid, fid, v || null);
    });
  }

  /** วางช่องกรอกทับเซลล์ชั่วคราว บันทึกเมื่อกด Enter หรือคลิกที่อื่น */
  function inlineInput(cell, type, value, onSave) {
    var old = cell.innerHTML;
    cell.innerHTML = '';
    var inp = document.createElement('input');
    inp.type = type;
    inp.value = value;
    inp.className = 'cell-input';
    /* ช่องที่วางทับเซลล์ได้ชื่อจากเซลล์ (เช่น "กำหนดส่ง: …") ไม่ใช่ช่องไร้ชื่อ */
    var cnm = cell.getAttribute('aria-label') || cell.getAttribute('title');
    if (cnm) inp.setAttribute('aria-label', cnm);
    cell.appendChild(inp);
    inp.focus();
    if (type === 'text') inp.select();

    var done = false;
    function finish(save) {
      if (done) return;
      done = true;
      var v = inp.value;
      cell.innerHTML = old;
      if (save) onSave(v);
    }
    inp.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
      ev.stopPropagation();
    });
    inp.addEventListener('click', function (ev) { ev.stopPropagation(); });
    inp.addEventListener('blur', function () { finish(true); });
  }

  /* ---------- Sprint 1C — ช่องวันที่ทุกช่องรับปี พ.ศ. ได้ และไม่ยอมเก็บปีที่ผิดรูป ----------
   *
   * ช่องวันที่ของเบราว์เซอร์ (input type=date) เป็น ค.ศ. เสมอ แต่หน้าจอภาษาไทยแสดงปี พ.ศ.
   * คนไทยจึงพิมพ์ 04/12/2569 ตามความเคยชิน แล้วได้ปี ค.ศ. 2569 ลงข้อมูลจริง (โชว์เป็น "4 ธ.ค. 12")
   * หรือพิมพ์เลขเกินจนได้ปี 122026 โดยไม่มีอะไรเตือนเลย
   *
   * Chrome ยิง input/change ทุกครั้งที่พิมพ์เลขหนึ่งหลัก ระหว่างพิมพ์ปีจึงเป็น 0002 0025 0256 …
   * และช่องในแผงงานบันทึกแล้ววาดใหม่ทุกครั้งที่ได้ change พิมพ์วันเสร็จหนึ่งช่องโฟกัสก็หลุด พิมพ์ต่อไม่ได้
   * จึงดักที่ window ช่วง capture (ก่อนตัวจัดการของแอปทุกตัว):
   *   ค่าที่มาจากการพิมพ์ = เก็บไว้ก่อน ยังไม่ให้แอปเห็น (เลือกจากปฏิทินของเบราว์เซอร์ = ผ่านทันทีเหมือนเดิม)
   *   ออกจากช่องหรือกด Enter ค่อยตัดสินค่าสุดท้ายแล้วยิง change ครั้งเดียว:
   *     ปีปกติ 2000–2100 = ผ่าน
   *     ปี ≥ 2400 = พ.ศ. ลบ 543 ให้ แล้วบอกด้วยข้อความสั้น ๆ
   *     ปีนอกช่วง = ไม่บันทึก คืนค่าล่าสุดที่ถูกต้อง และบอกว่าทำไม (Enter ไม่ไปกดบันทึกของหน้าต่างต่อ)
   * ช่องที่อ่านค่าตอนกดปุ่มบันทึกก็ได้ค่าที่แปลงแล้ว เพราะ blur เกิดก่อน click ของปุ่มเสมอ
   * ทำที่เดียวตรงนี้ ทุกช่องวันที่ในแอป (งาน กำหนดส่งหลายงาน โปรเจกต์ ตัวกรอง ฟอร์ม เป้าหมาย …) ได้ครบ */
  var DATE_Y_MIN = 2000, DATE_Y_MAX = 2100, BE_FROM = 2400;
  function dgYear(v) { var m = /^(\d{4,6})-\d\d-\d\d$/.exec(v || ''); return m ? +m[1] : null; }
  function dgIsDate(el) { return !!el && el.tagName === 'INPUT' && el.type === 'date'; }
  function dgOk(v) { var y = dgYear(v); return !v || (y !== null && y >= DATE_Y_MIN && y <= DATE_Y_MAX); }

  function dgFire(el) {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  /** ตัดสินค่าสุดท้ายของช่องที่ค้างอยู่ คืน false ถ้าปฏิเสธ (ค่าถูกคืนเป็นของเดิมแล้ว) */
  function dgSettle(el) {
    el._dgKey = false;
    if (!el._dgPend) return true;
    el._dgPend = false;
    var v = el.value, y = dgYear(v);
    if (dgOk(v)) {
      if (v !== el._dgOk) { el._dgOk = v; dgFire(el); }
      return true;
    }
    if (y !== null && y >= BE_FROM && y - 543 >= DATE_Y_MIN && y - 543 <= DATE_Y_MAX) {
      el.value = (y - 543) + v.slice(String(y).length);
      el._dgOk = el.value;
      toast(L('แปลงปี พ.ศ. {b} เป็น ค.ศ. {g} ให้แล้ว', { b: y, g: y - 543 }));
      dgFire(el);
      return true;
    }
    /* ช่องในหน้าต่าง (กำหนดส่งหลายงาน ฯลฯ) — เดิมคืนค่าเดิม (ค่าตั้งต้นคือวันนี้) Enter ครั้งที่สองจึงบันทึก "วันนี้"
     * ทั้งที่ผู้ใช้ไม่ได้ตั้งใจ ช่องในหน้าต่างให้ว่างและติดธง _dgBad ไว้ ปุ่มหลักของหน้าต่างไม่ทำงานจนกว่าจะแก้ปี
     * (ว่างเฉย ๆ ไม่ได้ เพราะบางหน้าต่าง "ว่าง" แปลว่าลบวัน) · ช่องนอกหน้าต่างไม่มีปุ่มบันทึก คืนค่าเดิมเหมือนเดิม */
    if (el.closest && el.closest('#modal, .modal')) {
      el.value = '';
      el._dgBad = true;
      el.classList.add('inp-bad');
    } else {
      el.value = el._dgOk || '';
    }
    toast(L('ปี {y} ไม่ถูกต้อง ใช้ปี ค.ศ. {a}–{z} (หรือ พ.ศ.) — ยังไม่ได้บันทึกวันที่นี้',
      { y: y === null ? '?' : y, a: DATE_Y_MIN, z: DATE_Y_MAX }));
    return false;
  }
  /** ช่องวันที่ที่เพิ่งถูกปฏิเสธและยังไม่ได้แก้ — หน้าต่างอย่าเพิ่งบันทึก */
  function dgBlocked(root) {
    var bad = root && root.querySelector && Array.prototype.filter.call(root.querySelectorAll('input[type="date"]'),
      function (x) { return x._dgBad; })[0];
    if (!bad) return false;
    toast(L('แก้ปีในช่องวันที่ก่อน (หรือเลือกจากปฏิทิน)'));
    bad.focus();
    return true;
  }
  function dgClearBad(el) { if (el && el._dgBad) { el._dgBad = false; el.classList.remove('inp-bad'); } }
  global.addEventListener('focusin', function (e) {
    var el = e.target;
    if (dgIsDate(el) && !el._dgPend) el._dgOk = dgOk(el.value) ? el.value : '';
  }, true);
  function dgGuard(e) {
    var el = e.target;
    if (!dgIsDate(el)) return;
    if (dgOk(el.value) && !el._dgKey) {
      el._dgOk = el.value; el._dgPend = false;
      if (el.value) dgClearBad(el);          // เลือกวันจากปฏิทินของเบราว์เซอร์แล้ว
      return;
    }
    if (!('_dgOk' in el)) el._dgOk = dgOk(el.defaultValue) ? el.defaultValue : '';
    el._dgPend = true;
    e.stopImmediatePropagation();            // ยังพิมพ์ไม่จบ — แอปยังไม่ต้องเห็น
  }
  global.addEventListener('input', dgGuard, true);
  global.addEventListener('change', dgGuard, true);
  global.addEventListener('blur', function (e) { if (dgIsDate(e.target)) dgSettle(e.target); }, true);
  global.addEventListener('keydown', function (e) {
    var el = e.target;
    if (!dgIsDate(el)) return;
    if (e.key !== 'Enter') {
      /* ตัวเลข ลบ หรือลูกศรขึ้นลง = กำลังพิมพ์/แก้ค่าเอง (Tab กับลูกศรซ้ายขวาแค่ย้ายช่อง) */
      if (/^\d$/.test(e.key) || e.key === 'Backspace' || e.key === 'Delete' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        el._dgKey = true;
        dgClearBad(el);                       // เริ่มแก้แล้ว — ให้ตัดสินค่าใหม่ตอนออกจากช่อง/กด Enter
      }
      return;
    }
    if (!el._dgPend) {
      el._dgKey = false;
      /* ยังไม่ได้แก้ช่องที่เพิ่งถูกปฏิเสธ — Enter อย่าไปกดบันทึกของหน้าต่าง */
      if (el._dgBad) { e.preventDefault(); e.stopImmediatePropagation(); dgBlocked(el.parentNode || el); }
      return;
    }
    if (!dgSettle(el)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  /* ---------- modal ---------- */

  /* WCAG 2.4.3 / 2.1.2 — หน้าต่าง (modal) จำปุ่มที่เปิด กักโฟกัสไว้ข้างใน (Tab วน + ซ่อนด้านหลัง) Esc ปิด
   * ปิดแล้วคืนโฟกัสให้ปุ่มเดิม (หรือปุ่มเทียบเท่าตาม data-act/data-id ถ้าหน้าถูกวาดใหม่) — ทุกหน้าต่างผ่านจุดนี้จุดเดียว */
  var modalOpener = null;
  var recentPopOpener = null;      // เมนูลอยที่เพิ่งปิดเพื่อเปิดหน้าต่างนี้ — หน้าต่างปิดแล้วโฟกัสกลับไปที่ปุ่มของเมนู
  /* ด้านหลังหน้าต่าง: .app ซ่อนจากโปรแกรมอ่านหน้าจอด้วย aria-hidden เท่านั้น — ไม่ใส่ inert ที่ .app
   * inert บนกล่องใหญ่ (#view 2,000 แถว) ทำให้เบราว์เซอร์คำนวณสไตล์ใหม่ทั้งหน้า ~0.5–1 วินาทีทั้งตอนเปิดและปิดทุกหน้าต่าง
   * คลิกด้านหลังโดนฉากหลังของหน้าต่างกันไว้ Tab วนอยู่ในหน้าต่าง (A11y.trap) และ #modal เป็น aria-modal อยู่แล้ว
   * inert ใช้เฉพาะกล่องเล็กที่ถูก (แถบข้าง แผงงาน แผงตัวเลือก หน้าเข้าสู่ระบบ — วัดได้ไม่กี่ ms) ห้ามใส่ที่ #view/#topbar */
  var BG_HIDE = '.app';
  var BG_INERT = ['#sidebar', '#drawer', '#optPanel', '#gate'];
  function setBgInert(on) {
    var app = document.querySelector(BG_HIDE);
    if (app) { if (on) app.setAttribute('aria-hidden', 'true'); else app.removeAttribute('aria-hidden'); }
    BG_INERT.forEach(function (sel) {
      var el = document.querySelector(sel);
      if (!el) return;
      if (on) el.setAttribute('inert', ''); else el.removeAttribute('inert');
    });
  }
  /** โฟกัสที่ตัวหน้าต่างเอง (ไม่มีกรอบ — .modal:focus) ใช้ตอนยังไม่มีตัวอื่นให้โฟกัส ไม่ให้โฟกัสค้างที่ body */
  function focusModal() {
    $modal.setAttribute('tabindex', '-1');
    try { $modal.focus({ preventScroll: true }); } catch (er) { $modal.focus(); }
  }
  function labelModal() {
    var hd = $modal.querySelector('h1, h2, h3');
    if (hd) {
      $modal.setAttribute('aria-labelledby', global.A11y.idOf(hd, 'modal-h'));
      $modal.removeAttribute('aria-label');
    } else {
      $modal.removeAttribute('aria-labelledby');
      if (!$modal.getAttribute('aria-label')) $modal.setAttribute('aria-label', L('หน้าต่าง'));
    }
  }

  function openModal(html, wide) {
    var wasOpen = $mdBack.classList.contains('open');
    if (!wasOpen) {
      var ae = document.activeElement;
      /* เปิดจากรายการในเมนูลอย (เมนู ⋯ ของงาน → ลำดับก่อนหลัง…) — รายการนั้นหายไปพร้อมเมนู จำปุ่มที่เปิดเมนูแทน */
      var inPop = ae && ae.closest && ae.closest('.pop');
      modalOpener = global.A11y.lost() || (ae && $modal.contains(ae))
        ? (recentPopOpener && Date.now() - recentPopOpener.t < 1500 ? recentPopOpener.d : null)
        : inPop ? (popOpener || global.A11y.describe(ae)) : global.A11y.describe(ae);
    }
    closeSidebar();
    /* เมนูลอยที่เปิดหน้าต่างนี้ (เมนูโปรเจกต์ เมนูอวาตาร์ เมนูงาน …) ต้องปิดไปด้วย
     * เดิมแต่ละคำสั่งต้องจำเรียก closePops เอง ที่ลืมไว้เมนูจึงลอยค้างอยู่หลังหน้าต่าง — ปิดที่จุดเดียวตรงนี้ */
    closePops();
    askBack = null;           // หน้าต่างใหม่มาแทนหน้าต่างถาม — ทางกลับเดิมไม่ใช้แล้ว
    /* ธ.ค. 2026 — wide = 'full' คือหน้าต่างเต็มจอแบบ Asana (ตัวสร้างอัตโนมัติ แกลเลอรี/สร้างโปรเจกต์) */
    $modal.className = 'modal' + (wide === 'full' ? ' full' : wide ? ' wide' : '');
    $mdBack.classList.toggle('full', wide === 'full');
    $modal.innerHTML = html;
    $mdBack.classList.add('open');
    /* UX ธ.ค. ข้อ 7 — หน้าต่างใหม่เริ่มที่บนสุดเสมอ (เดิมค้างตำแหน่งเลื่อนของหน้าต่างก่อน/เลื่อนลงไปหาช่องกรอก หัวเรื่องหายไป) */
    $modal.scrollTop = 0;
    labelModal();
    global.A11y.patch($modal);
    /* ย้ายโฟกัสเข้าหน้าต่างก่อนซ่อนด้านหลัง — ปุ่มที่เปิดอยู่ใน .app ที่กำลังจะ aria-hidden (ห้ามซ่อนตัวที่โฟกัสอยู่)
     * และไม่ให้ปุ่มเดิมยังโฟกัสอยู่ระหว่างรอโฟกัสช่องแรก (Enter จะกลายเป็นกดปุ่มนั้นซ้ำ) */
    if (!$modal.contains(document.activeElement)) focusModal();
    setBgInert(true);
    /* หน้าต่างแบบมีแท็บ (ตั้งค่า ตั้งค่าโปรเจกต์) เริ่มที่แท็บที่เปิดอยู่ — เดิมโฟกัสช่องแรกพร้อมเลือกข้อความทั้งหมด
     * (ตั้งค่าของผู้ดูแล = ช่องวันหยุดราชการ พิมพ์อะไรลงไปรายการวันหยุดหายทั้งก้อน) · สลับแท็บแล้วโฟกัสยังอยู่ที่แท็บ */
    var first = $modal.querySelector('.prj-tabs > button.on') ||
      $modal.querySelector('input:not([type="hidden"]), select, textarea');
    /* Sprint 1A — select() ใช้กับช่องวันที่/ตัวเลขไม่ได้ (โยน error) ครอบไว้
     * หน้าต่างที่ไม่มีช่องกรอก (askConfirm/askChoice) โฟกัสอยู่ที่ตัวหน้าต่าง (ด้านบน) */
    if (first) setTimeout(function () {
      if (!first.isConnected) return;                      // หน้าต่างถูกวาดใหม่ระหว่างรอ — ตัวใหม่จัดการโฟกัสเอง
      /* ผู้ใช้ย้ายโฟกัสไปเองแล้วระหว่างรอ (เช่นเปิดตัวเลือกวันที่) — ไม่ดึงกลับมาที่ช่องแรก */
      if (document.activeElement !== $modal && !global.A11y.lost()) return;
      try { first.focus({ preventScroll: true }); } catch (er) { first.focus(); }
      /* เลือกข้อความทั้งหมดเฉพาะช่องบรรทัดเดียว (ชื่อ ฯลฯ พิมพ์ทับได้ทันที) — ไม่ทำกับ textarea ที่มีข้อความยาว */
      try { if (first.tagName === 'INPUT' && first.select) first.select(); } catch (er) { /* ช่องชนิดนี้เลือกข้อความไม่ได้ */ }
      $modal.scrollTop = 0;
    }, 40);
  }
  /* Tab/Shift+Tab ในหน้าต่างวนอยู่ข้างใน — เมนูลอยที่เปิดจากในหน้าต่าง (อยู่นอก #modal) ปล่อยให้เมนูจัดการเอง */
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab' || !$mdBack.classList.contains('open') || e.defaultPrevented) return;
    var ae = document.activeElement, pop = ae && ae.closest && ae.closest('.pop');
    if (pop) return;
    global.A11y.trap(e, $modal);
  });

  /* Sprint 1A — Enter ในหน้าต่างถาม = ปุ่มหลัก (ตกลง / บันทึก / สร้าง) · Esc = ยกเลิก (ตัวจัดการคีย์หลัก)
   * เดิมมีแค่ช่อง askText ที่ Enter ใช้ได้ หน้าต่างเพิ่มฟิลด์ สร้างแท็ก ยืนยัน/เลือกทาง กด Enter แล้วไม่เกิดอะไร
   * ผูกที่ window ให้ทำงานหลังตัวจัดการอื่นทุกตัว ถ้ามีใครจัดการ Enter ไปแล้ว (preventDefault) จะไม่ซ้ำ
   * ไม่แตะ textarea / ตัวแก้ไขข้อความ (Enter = ขึ้นบรรทัดใหม่) ปุ่ม/ลิงก์ (Enter = กดตัวมันเอง) และ select
   * หน้าต่างที่ปุ่มหลักคือ "ปิด" (เช่นตั้งค่า) ไม่ปิดให้ — แก้ค่าในช่องแล้วกด Enter ไม่ควรพาหน้าต่างหายไป */
  global.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing) return;
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!$mdBack.classList.contains('open')) return;
    var t = e.target;
    /* โฟกัสที่ body ไม่นับว่าอยู่ในหน้าต่าง — เดิมนับ เมนูลอยในหน้าต่างปิดด้วย Esc แล้วโฟกัสค้างที่ body
     * Enter ถัดมากดปุ่มหลักให้เอง (หน้าต่างใช้เทมเพลต: เลือกวันที่ → Esc → Enter = สร้างโปรเจกต์ทันที)
     * คลิกที่ว่างในหน้าต่างได้โฟกัสที่ตัวหน้าต่าง (tabindex=-1 ตั้งแต่เปิด) จึงยังกด Enter = ปุ่มหลักได้เหมือนเดิม */
    if (!t || (t !== $modal && !$modal.contains(t))) return;
    var tag = t.tagName;
    if (tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A' || tag === 'SELECT' || t.isContentEditable) return;
    if (tag === 'INPUT' && /^(file|button|submit|reset|color|range)$/i.test(t.type)) return;
    var primary = function () {
      var b = $modal.querySelector('[data-act="ask-ok"]') ||
        $modal.querySelector('.ask-choices .btn-primary') ||
        $modal.querySelector('.modal-acts .btn-primary');
      return b && !b.disabled && b.dataset.act !== 'close-modal' ? b : null;
    };
    if (!primary()) return;
    e.preventDefault();
    /* ให้ change ของช่องนี้เกิดก่อนกดปุ่ม (บางหน้าต่างวาดใหม่ตอน change จึงหาปุ่มใหม่อีกรอบ) */
    if (tag === 'INPUT' && t.blur) t.blur();
    var ok = primary();
    if (ok) ok.click();
  });
  function closeModal() {
    $mdBack.classList.remove('open', 'full');
    $modal.innerHTML = '';
    $modal.className = 'modal';         // UX ธ.ค. ข้อ 25 — ไม่ให้กล่องขาวเปล่าค้าง (คลาสกว้าง/พิเศษของหน้าต่างก่อนหน้าออกด้วย)
    $modal.scrollTop = 0;
    $modal.removeAttribute('aria-labelledby');
    $modal.removeAttribute('aria-label');
    setBgInert(false);
    var op = modalOpener;
    modalOpener = null;
    /* หน้าต่างถามที่เปิดทับหน้าต่างแก้ไข (ฟอร์ม อัตโนมัติ) — ยกเลิกแล้วต้องกลับไปที่หน้าต่างเดิม
     * ไม่ใช่หายไปทั้งคู่พร้อมสิ่งที่แก้ค้างไว้ (askChoice opts.back) */
    var back = askBack;
    askBack = null;
    if (back) back();
    if ($mdBack.classList.contains('open')) { modalOpener = op; return; }      // หน้าต่างเดิมกลับมา — ยังจำปุ่มที่เปิดไว้
    /* คืนโฟกัสหลังตัวจัดการปุ่มทำงานเสร็จ (บางปุ่มวาดหน้าใหม่ต่อจากปิดหน้าต่าง) — เฉพาะตอนโฟกัสหลุดไปที่ body */
    if (op) setTimeout(function () {
      if ($mdBack.classList.contains('open') || !global.A11y.lost()) return;
      if (typeof op.back === 'function' && op.back()) return;          // ผู้เปิดบอกเองว่าให้กลับไปที่ไหน (ดูการวางหลายบรรทัด)
      if (global.A11y.restore(op)) return;
      /* ปุ่มที่เปิดหายไปแล้ว (รายการในเมนูลอย ปุ่มในแผงที่วาดใหม่ไม่เหมือนเดิม) — แผงงานเปิดอยู่: กลับไปที่ปุ่ม ⋯ หรือชื่องานของแผง ไม่ค้างที่ body */
      if (state.openTaskId && $drawer.classList.contains('open')) {
        var dwBack = $drawer.querySelector('[data-act="task-menu"]') || $drawer.querySelector('.dw-title');
        if (dwBack) global.A11y.restore({ el: dwBack }, true);
      }
    }, 0);
  }

  /* ---------- ถามผู้ใช้ด้วยหน้าต่างของแอปเอง ----------
   *
   * เดิมใช้ prompt() กับ confirm() ของเบราว์เซอร์ ซึ่งพังเงียบในหลายที่
   * หน้าเว็บที่รันใน iframe แบบ sandbox โดยไม่ได้เปิดสิทธิ์ allow-modals
   * จะถูกเบราว์เซอร์เมินคำสั่งพวกนี้ทั้งหมด ไม่มี error ไม่มีอะไรขึ้น
   * prompt() คืน null แล้วโค้ดก็ break ทิ้ง ปุ่มจึงกดแล้วไม่เกิดอะไรเลย
   * ส่วน confirm() คืน false ทำให้ทุกปุ่มที่มีคำถามยืนยันกลายเป็นปุ่มตาย
   *
   * ใช้หน้าต่างของแอปเองแทน นอกจากทำงานได้ทุกที่แล้วยังแปลภาษาได้
   * และหน้าตาเข้าชุดกับที่เหลือ ต่างจากกล่องของเบราว์เซอร์ที่บังคับใช้ภาษาระบบ
   */
  var pendingAsk = null;
  var askChoiceFns = [];
  var askBack = null;       // askChoice ที่ยกเลิกแล้วต้องกลับไปหน้าต่างเดิม (ดู closeModal)

  var askPasteCtx = null;   // ช่องถามนี้เป็นช่องเพิ่มงานไหม (วางหลายบรรทัด = หลายงาน)

  function askText(title, value, onOk, opts) {
    opts = opts || {};
    pendingAsk = onOk;
    askPasteCtx = opts.pasteCtx || null;
    openModal('<h2>' + R.esc(title) + '</h2>' +
      (opts.note ? '<p class="prj-note">' + R.esc(opts.note) + '</p>' : '') +
      '<div class="field"><input id="askInput" type="' + (opts.type || 'text') + '" value="' +
      R.esc(value == null ? '' : value) + '" placeholder="' + R.esc(opts.placeholder || '') + '"></div>' +
      '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="ask-ok">' +
      R.esc(opts.ok || L('ตกลง')) + '</button></div>');
  }

  function askConfirm(title, body, onOk, opts) {
    opts = opts || {};
    pendingAsk = onOk;
    openModal('<h2>' + R.esc(title) + '</h2>' +
      (body ? '<p class="ask-body">' + R.esc(body) + '</p>' : '') +
      '<div class="modal-acts"><button class="btn" data-act="close-modal">' +
      L('ยกเลิก') + '</button>' +
      '<button class="btn ' + (opts.safe ? 'btn-primary' : 'btn-danger') +
      '" data-act="ask-ok">' + R.esc(opts.ok || L('ยืนยัน')) + '</button></div>');
    askBack = opts.back || null;      // ยกเลิกแล้วกลับไปหน้าต่างเดิม (เหมือน askChoice) เช่นลบอัตโนมัติจากรายการ
  }

  /** ถามแบบหลายทางเลือก ใช้ตอนที่ "ยกเลิก" ไม่ใช่คำตอบตรงข้ามของ "ตกลง"
   *  opts.back — ยกเลิก (ปุ่ม Esc คลิกนอกหน้าต่าง) แล้วเรียกตัวนี้ เช่นเปิดหน้าต่างแก้ไขเดิมกลับมา */
  function askChoice(title, body, choices, opts) {
    pendingAsk = null;
    askChoiceFns = [];
    askBack = null;
    var h = '<h2>' + R.esc(title) + '</h2>' +
      (body ? '<p class="ask-body">' + R.esc(body) + '</p>' : '') +
      '<div class="ask-choices">';
    choices.forEach(function (c, i) {
      askChoiceFns[i] = c.run;
      h += '<button class="btn' + (c.primary ? ' btn-primary' : '') +
        '" data-act="ask-choice" data-i="' + i + '">' + R.esc(c.label) + '</button>';
    });
    h += '</div><div class="modal-acts"><button class="btn" data-act="close-modal">' +
      L('ยกเลิก') + '</button></div>';
    openModal(h);
    askBack = (opts && opts.back) || null;
  }

  /* ---------- Sprint 1B: ถามก่อนให้คนนอกโปรเจกต์เห็นงาน ----------
   *
   * มอบหมาย เพิ่มผู้ติดตาม หรือ @ชื่อ คนที่ไม่ได้เป็นสมาชิกโปรเจกต์ (ปิด) ทำให้เขาเห็นทั้งงาน
   * และความเห็นทุกอันในงานนั้น เดิมเกิดขึ้นเงียบ ๆ ราคาที่คุยกันในโปรเจกต์ปิดจึงหลุดไปถึงคนนอก
   * ตอนนี้ถามก่อนทุกครั้ง ให้เลือกเองว่าจะเพิ่มเขาเป็นสมาชิก ให้เห็นแค่งานนี้ หรือยกเลิก
   * ทางเลือกที่เลือกกับการกระทำจริงอยู่ในจุดย้อนกลับเดียวกัน */
  function confirmReveal(taskIds, userIds, run) {
    var r = S.revealOutsiders(taskIds, userIds);
    if (!r.users.length) { run(); return; }
    var ids = r.users.map(function (u) { return u.id; });
    askReveal(r, function (access) {
      S.batch('ให้คนนอกโปรเจกต์เห็นงาน', null, function () {
        S.revealTo(taskIds, ids, access);
        run();
      });
    });
  }

  /* ถามแบบเดียวกันแต่ "งานยังไม่เกิด" (สร้างจากภาระงาน หน้าเอกสาร เทมเพลต)
   * งานยังไม่มี revealOutsiders จึงหาคนนอกไม่ได้ ใช้รายชื่อสมาชิกของโปรเจกต์ปลายทางแทน (S.outsidersOf)
   * run() สร้างงานแล้วคืนงานที่สร้าง (อาร์เรย์หรือชิ้นเดียว) — ทำตามที่เลือกหลังสร้างในจุดย้อนกลับเดียวกัน
   * ยกเลิก = ไม่มีอะไรถูกสร้าง ไม่มีใครถูกเพิ่ม · ไม่มีคนนอก = ทำเลยไม่ถาม (ไม่มีจุดย้อนกลับเกินมา)
   * back — ถามทับหน้าต่างอื่นอยู่ (นำเข้า CSV) ยกเลิกแล้วเปิดหน้าต่างเดิมกลับมา */
  function confirmRevealNew(projectId, userIds, run, back) {
    var r = S.outsidersOf(projectId, userIds);
    if (!r.users.length) { run(); return; }
    var ids = r.users.map(function (u) { return u.id; });
    askReveal(r, function (access) {
      S.batch('ให้คนนอกโปรเจกต์เห็นงาน', null, function () {
        /* เพิ่มสมาชิกก่อนสร้าง งานใหม่จะได้แจ้งและคิดสิทธิ์ตามสมาชิกชุดใหม่ */
        if (access) S.revealTo([], ids, access, projectId);
        var made = [].concat(run() || []).filter(Boolean);
        if (!access && made.length) S.revealTo(made.map(function (t) { return t.id; }), ids, null, projectId);
      });
    }, { back: back });
  }

  /* เอางานที่มีอยู่แล้วเข้าโปรเจกต์ปิดอีกโปรเจกต์ (เพิ่มเข้าโปรเจกต์ ทำให้เป็นสาธารณะ แก้หลายงาน)
   * คู่กรณีของงานที่ไม่ได้เป็นสมาชิกโปรเจกต์ปลายทางจะเห็นทุกอย่างที่คุยกันในงานนั้นต่อ ถามก่อน (S.joinOutsiders)
   * run() เอางานเข้าโปรเจกต์แล้วคืนค่าจริงถ้าสำเร็จ · ยกเลิก = ไม่มีอะไรเปลี่ยน
   * ทำไม่ได้อยู่แล้ว (สิทธิ์ปลายทาง) ไม่ต้องถาม ให้ run ไปโดนด่านสร้างงานปฏิเสธพร้อมเหตุผลเหมือนเดิม */
  function confirmJoin(projectId, taskIds, run) {
    var r = S.canCreateTask(projectId) ? S.joinOutsiders(taskIds, projectId) : { users: [] };
    if (!r.users.length) { run(); return; }
    var ids = r.users.map(function (u) { return u.id; });
    var p = r.projects[0];
    askReveal(r, function (access) {
      S.batch('ให้คนนอกโปรเจกต์เห็นงาน', null, function () {
        if (access) S.revealTo([], ids, access, projectId);
        var ok = run();
        if (!access && ok) S.revealTo(taskIds, ids, null, projectId);
      });
    }, {
      body: L('{who} เป็นผู้รับผิดชอบหรือผู้ติดตามของงานนี้ ถ้าเพิ่มเข้า “{p}” เขาจะเห็นทุกอย่างที่คุยกันในงานนี้ต่อจากนี้ รวมถึงความเห็นและไฟล์แนบ (แม้โปรเจกต์จะเป็นโปรเจกต์ปิด)',
        { who: r.users.map(function (u) { return u.name; }).join(', '), p: p ? p.name : '' })
    });
  }

  /* ค่าที่จะ "มอบงานในอนาคต" (ผู้รับผิดชอบเริ่มต้นของฟอร์ม คนที่อัตโนมัติจะมอบ/เพิ่มเป็นผู้ติดตาม)
   * ยังไม่มีงานให้ใครเห็นตอนบันทึก แต่ทุกงานที่เกิดทีหลังจะเปิดให้คนนั้นเห็น เตือนตอนบันทึก
   * ให้เลือกเพิ่มเป็นสมาชิก บันทึกต่อทั้งอย่างนั้น หรือยกเลิกกลับไปแก้ (ไม่บันทึก) */
  function confirmFutureReveal(projectId, userIds, what, run, back) {
    var r = S.outsidersOf(projectId, userIds);
    if (!r.users.length) { run(); return; }
    var ids = r.users.map(function (u) { return u.id; });
    askReveal(r, function (access) {
      if (!access) { run(); return; }          // บันทึกต่อเฉย ๆ ไม่มีอะไรต้องรวมจุดย้อนกลับ
      S.batch('ให้คนนอกโปรเจกต์เห็นงาน', null, function () {
        S.revealTo([], ids, access, projectId);
        run();
      });
    }, {
      body: L('{what}จะมอบงานในโปรเจกต์นี้ให้ {who} ทุกงานที่เกิดขึ้น {who} จะเห็นทั้งงาน รวมถึงความเห็นและไฟล์แนบ (แม้โปรเจกต์จะเป็นโปรเจกต์ปิด)',
        { what: what, who: r.users.map(function (u) { return u.name; }).join(', ') }),
      only: L('บันทึกต่อ (ให้เห็นเฉพาะงานที่ได้รับ)'),
      back: back
    });
  }

  /** หน้าต่างถามชุดเดียวกันของทั้งสามทางข้างบน — go(access) ทำตามที่เลือก */
  function askReveal(r, go, o) {
    o = o || {};
    var names = r.users.map(function (u) { return u.name; }).join(', ');
    var p = r.projects[0];
    var canAdd = !!p && S.canAddMembers(p.id);
    var choices = [];
    if (canAdd) {
      choices.push({ label: L('เพิ่มเป็นสมาชิกโปรเจกต์ (แสดงความเห็นได้)'), primary: true, run: function () { go('comment'); } });
      choices.push({ label: L('เพิ่มเป็นสมาชิกโปรเจกต์ (แก้ไขได้)'), run: function () { go('edit'); } });
    }
    choices.push({ label: o.only || L('ให้เห็นเฉพาะงานนี้'), primary: !choices.length, run: function () { go(null); } });
    askChoice(L('{who} ไม่ได้เป็นสมาชิกของ “{p}”', { who: names, p: p ? p.name : '' }),
      (o.body || L('ถ้าทำต่อ {who} จะเห็นงานนี้ รวมถึงความเห็นและไฟล์แนบทั้งหมดในงาน (แม้โปรเจกต์จะเป็นโปรเจกต์ปิด)', { who: names })) +
      (p && !canAdd ? ' ' + L('ถ้าต้องการให้เป็นสมาชิกโปรเจกต์ ขอให้ผู้ดูแลโปรเจกต์หรือผู้ดูแลระบบเพิ่มให้') : ''),
      choices, { back: o.back });
  }

  /* ---------- popover ---------- */

  /* WCAG 2.4.3 / 4.1.2 — เมนูลอยทุกอันผ่าน openPop/closePops: มีบทบาท (dialog) และชื่อตามปุ่มที่เปิด
   * เปิดด้วยคีย์บอร์ด = โฟกัสเข้าไปในเมนู (ช่องค้นหา > ตัวที่เลือกอยู่ > ตัวเลือกแรก) ลูกศรขึ้นลงย้ายตัวเลือก
   * ปิด (Esc / เลือกแล้ว) ตอนโฟกัสอยู่ในเมนู = โฟกัสกลับไปที่ปุ่มที่เปิด (หรือปุ่มเทียบเท่าถ้าหน้าวาดใหม่) */
  var popOpener = null, popExpanded = null;
  function closePops() {
    var pops = document.querySelectorAll('.pop');
    var ae = document.activeElement;
    var had = Array.prototype.some.call(pops, function (p) { return p.contains(ae); });
    Array.prototype.forEach.call(pops, function (p) { p.remove(); });
    if (popExpanded) { popExpanded.setAttribute('aria-expanded', 'false'); popExpanded = null; }
    var back = popOpener;
    popOpener = null;
    popAnchor = null;
    dp = null;
    if (!back || !(had || global.A11y.lost())) return;
    recentPopOpener = { d: back, t: Date.now() };
    setTimeout(function () {
      /* เมนูใหม่ที่เปิดแทนจัดการโฟกัสเอง · หน้าต่างที่เปิดต่อจากเมนูก็เช่นกัน (openModal โฟกัสตัวหน้าต่างทันที — lost() เป็นเท็จ) */
      if (document.querySelector('.pop') || !global.A11y.lost()) return;
      if ($mdBack.classList.contains('open')) {
        /* เมนูที่เปิดจากในหน้าต่าง (ช่องวันที่ ตัวเลือกในตัวแก้อัตโนมัติ/ฟอร์ม …) ปิดด้วย Esc/เลือกแล้ว — โฟกัสกลับปุ่มในหน้าต่าง
         * เดิมค้างที่ body แล้ว Enter ถัดมาไปกดปุ่มหลักของหน้าต่าง · ปุ่มเดิมหายไปแล้ว = โฟกัสที่ตัวหน้าต่าง (ไม่คืนไปที่ด้านหลัง) */
        var inM = back.scope === 'modal' ? global.A11y.locate(back) : null;
        if (!(inM && $modal.contains(inM) && global.A11y.restore({ el: inM }))) focusModal();
        return;
      }
      global.A11y.restore(back);
    }, 0);
  }
  /* เมนูลอยผูกไว้กับ body และวางด้วยพิกัดจริง
   * ถ้าแปะไว้ในตารางจะโดน overflow:hidden ของหัวคอลัมน์และกรอบเลื่อนตัดหายไป */
  var popAnchor = null;

  function openPop(anchorEl, html) {
    var same = popAnchor === anchorEl && document.querySelector('.pop');
    closePops();
    if (same) return null;

    var pop = document.createElement('div');
    pop.className = 'pop';
    pop.innerHTML = html;
    pop.setAttribute('role', 'dialog');
    var nm = global.A11y.nameOf(anchorEl);
    if (nm) pop.setAttribute('aria-label', nm);
    document.body.appendChild(pop);
    popAnchor = anchorEl;
    popOpener = global.A11y.describe(anchorEl);
    /* ปุ่มที่เปิดเมนูบอกสถานะ "กางอยู่" (เฉพาะปุ่มที่ไม่ได้ใช้ aria-expanded ของตัวเองอยู่แล้ว) */
    if (anchorEl && anchorEl.matches && anchorEl.matches('button, [role="button"]') &&
        (!anchorEl.hasAttribute('aria-expanded') || anchorEl.hasAttribute('data-pop-exp'))) {
      anchorEl.setAttribute('aria-expanded', 'true');
      anchorEl.setAttribute('data-pop-exp', '');
      popExpanded = anchorEl;
    }

    var a = anchorEl.getBoundingClientRect();
    pop.style.top = (a.bottom + 5) + 'px';
    pop.style.left = a.left + 'px';
    keepInView(pop, a);
    /* ผู้เรียกมักเติมเนื้อหา/ชื่อ/บทบาทต่อหลัง openPop คืนค่า — รอให้เสร็จก่อนค่อยเติม ARIA และย้ายโฟกัส */
    var kb = global.A11y.viaKeyboard();
    setTimeout(function () {
      if (!pop.isConnected) return;
      global.A11y.patch(pop);
      if (kb && !pop.contains(document.activeElement)) global.A11y.focusInto(pop);
    }, 0);
    return pop;
  }
  /* ลูกศรขึ้นลง/Home/End ในเมนูลอย ย้ายตัวเลือก — ฟังช่วง bubble: เมนูที่มีลูกศรของตัวเอง (ผู้รับผิดชอบ แชร์ เมนูแท็บ
   * ตัวเลือกวันที่) จัดการไปก่อนแล้ว (defaultPrevented) จึงไม่ย้ายซ้ำ */
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented) return;
    var ae = document.activeElement, pop = ae && ae.closest && ae.closest('.pop');
    if (!pop || pop.classList.contains('dp-pop') || pop.classList.contains('asg-pop')) return;
    global.A11y.popKey(e, pop);
  });

  function popIsOpenFor(el) {
    return popAnchor === el && !!document.querySelector('.pop');
  }

  /** ดันกลับเข้าจอถ้าล้นขอบ ปุ่มริมขวาหรือใกล้ก้นจอจะเปิดเมนูออกนอกจอได้ */
  function keepInView(pop, anchorRect) {
    var pad = 8;
    var r = pop.getBoundingClientRect();

    if (r.right > global.innerWidth - pad) {
      pop.style.left = Math.max(pad, global.innerWidth - pad - r.width) + 'px';
    }
    r = pop.getBoundingClientRect();
    if (r.bottom > global.innerHeight - pad) {
      // ถ้าใต้ปุ่มไม่พอ ให้พลิกไปอยู่เหนือปุ่มแทน
      var above = anchorRect ? anchorRect.top - 5 - r.height : 0;
      if (anchorRect && above > pad) pop.style.top = above + 'px';
      else {
        /* Pre-pilot A — เหนือก็ไม่พอ: ชิดขอบล่างจอ แล้วจำกัดความสูงไม่ให้เกินขอบบน (เดิมหลุดขึ้นไปเหนือจอบนมือถือ) */
        var maxH = Math.max(120, global.innerHeight - 2 * pad);
        pop.style.maxHeight = maxH + 'px';
        r = pop.getBoundingClientRect();
        pop.style.top = Math.max(pad, Math.min(r.top, global.innerHeight - pad - r.height)) + 'px';
      }
    }
    r = pop.getBoundingClientRect();
    if (r.top < pad) pop.style.top = pad + 'px';
  }

  /* ---------- navigation ---------- */

  function goProject(id, view) {
    var p = S.project(id);
    if (!p) return;
    var okViews = S.shownViews(id);
    var dsv = !view && p.defaultTab ? S.savedView(id, p.defaultTab) : null;
    var v = S.viewAlias(view || p.defaultView || okViews[0]);
    if (okViews.indexOf(v) < 0) v = okViews[0];
    var dtt2 = !view && !dsv ? S.defaultTabTarget(id) : null;      // เก็บตก 2
    state.route = dsv ? { type: 'project', id: id, view: S.viewAlias(dsv.kind || 'list'), sv: dsv.id }
      : dtt2 && dtt2.type === 'page' ? { type: 'project', id: id, view: 'pages', page: dtt2.key }
      : dtt2 && dtt2.type === 'embed' && !S.viewHidden('embed') ? { type: 'project', id: id, view: 'embed', embed: dtt2.key }
      : { type: 'project', id: id, view: v };
    clearSel();
    renderAll();
  }

  /** เปิดหน้าโปรไฟล์ ไม่ส่ง id = ของตัวเอง */
  function goProfile(id) {
    var uid = id || (S.me() && S.me().id);
    if (!S.user(uid)) return;
    state.route = { type: 'profile', id: uid };
    clearSel();
    renderAll();
  }

  /* WCAG 2.4.3 — เปิดแผงงานด้วยคีย์บอร์ด = โฟกัสเข้าแผง (ช่องชื่องาน) · ปิดแผง = โฟกัสกลับไปที่แถว/ปุ่มที่เปิด */
  var drawerOpener = null;
  function openTask(id) {
    if (!S.task(id) || !S.canSeeTask(id)) return;
    var wasOpen = !!state.openTaskId && $drawer.classList.contains('open');
    if (!wasOpen) {
      var oae = document.activeElement;
      drawerOpener = oae && oae !== document.body && !$drawer.contains(oae) ? global.A11y.describe(oae) : null;
    }
    outsideClose = null;        // Sprint 1A — คลิกนอกแผงที่เปิดงานอื่น = สลับงาน ไม่ต้องปิดแผง
    flushEditor();
    if (state.openTaskId !== id) resetDrawerState();
    state.openTaskId = id;
    /* เปิดดูแล้ว จุดสีฟ้าในงานของฉันหาย — mtMarkSeen commit แล้ววาดใหม่ทั้งหน้าให้เอง */
    if (!S.mtMarkSeen(id)) renderDrawer();
    syncHash();
    if (!wasOpen && global.A11y.viaKeyboard()) {
      setTimeout(function () {
        if ($mdBack.classList.contains('open') || document.querySelector('.pop') || $drawer.contains(document.activeElement)) return;
        var ti = $drawer.querySelector('.dw-title') || $drawer.querySelector('.dw-head button');
        if (ti) ti.focus();
      }, 0);
    }
  }

  /** ออกจากตัวแก้ไขที่โฟกัสอยู่ในแผงงาน ให้รายละเอียดที่พิมพ์ค้างถูกบันทึกก่อนแผงเปลี่ยน */
  function flushEditor() {
    var ae = document.activeElement;
    if (ae && ae.classList && ae.classList.contains('rte') && $drawer.contains(ae)) ae.blur();
  }

  function closeDrawer() {
    var had = $drawer.contains(document.activeElement);
    var tid = state.openTaskId, back = drawerOpener;
    drawerOpener = null;
    flushEditor();
    state.openTaskId = null;
    renderDrawer();
    syncHash();
    /* แผงที่ปิดแล้วยังมีเนื้อหาเดิมค้าง (ซ่อนนอกจอ) — โฟกัสห้ามค้างอยู่ในนั้น */
    if (had && $drawer.contains(document.activeElement) && document.activeElement.blur) document.activeElement.blur();
    if (!had && !global.A11y.lost()) return;
    setTimeout(function () {
      if ($mdBack.classList.contains('open') || !global.A11y.lost()) return;
      if (back && global.A11y.restore(back)) return;
      var row = tid && $view.querySelector('.tr[data-id="' + tid + '"] .nm-btn, .row[data-id="' + tid + '"], .card[data-id="' + tid + '"]');
      if (row && row.focus) row.focus();
    }, 0);
  }

  /* ---------- inline add ---------- */

  /* Sprint 3 — พิมพ์เร็ว: ใส่ @ชื่อ วันที่ และ #เซกชัน ในบรรทัดเดียว */
  /** ปุ่ม "+ เพิ่มงาน" ล่างคอลัมน์บอร์ดที่ยังโหลดไม่ครบ (data-after) — วางงานใหม่ต่อจากการ์ดใบสุดท้ายที่เห็น
   *  และวาดเพิ่มหนึ่งใบให้เห็นงานที่เพิ่งเพิ่ม · ปุ่มอื่น ๆ (หรือพิมพ์ #เซกชันอื่น) = แบบเดิม */
  function boardQuickCreate(v, projectId, sectionId, btn) {
    var after = btn && btn.getAttribute('data-after');
    if (!after) return quickCreate(v, projectId, sectionId);
    var q = S.quickAdd(v, projectId);
    if (q.sectionId && q.sectionId !== sectionId) return S.createTask(q, projectId, q.sectionId);
    var body = btn.parentNode && btn.parentNode.querySelector(':scope > .col-body');
    if (body) boardKeep(projectId, btn.getAttribute('data-ckey'), body.querySelectorAll(':scope > .card[data-id]').length + 1);
    return S.createTaskNear(q, projectId, after, false);
  }
  function quickCreate(v, projectId, sectionId) {
    var q = S.quickAdd(v, projectId);
    ganttAutoDate(q, projectId, q.sectionId || sectionId);
    return S.createTask(q, projectId, q.sectionId || sectionId);
  }

  /* ธ.ค. 2026 — แกนต์แบบ Asana: จัดวันให้งานใหม่ที่เพิ่มในแกนต์ (ปิดได้ใน ⚙ ตัวเลือก)
   * งานก่อนหน้า = งานสุดท้ายที่มีวันในเซกชันเดียวกัน ไม่มีก็ไล่เซกชันก่อนหน้าขึ้นไป · ไม่มีเลย = วันเริ่มโปรเจกต์ หรือวันนี้
   * งานใหม่เริ่มวันทำงานถัดไป ยาว 1 วัน (ซูมครึ่งปี/ปี = 5 วัน) ข้ามวันหยุดตามวันทำงานของโปรเจกต์ · พิมพ์วันที่เองได้เสมอ */
  function ganttSchedLen(v) { return (v.gZoom === 'half' || v.gZoom === 'year') ? 5 : 1; }
  function ganttSpan(start, len, mode) {
    var s = S.nextWorkday(start, mode), d = s;
    for (var k = 1; k < len; k++) d = S.nextWorkday(S.addDays(d, 1), mode);
    return len > 1 ? { startOn: s, dueOn: d } : { dueOn: d };
  }
  function ganttAutoDate(attrs, projectId, sectionId) {
    var r = state.route;
    if (!attrs || attrs.dueOn || attrs.startOn) return attrs;
    if (r.type !== 'project' || r.id !== projectId || r.view !== 'gantt') return attrs;
    var p = S.project(projectId), v = viewFor(projectId);
    if (!p || v.gAutoSched === false) return attrs;
    var secs = p.sections.map(function (x) { return x.id; }), prev = null;
    for (var i = Math.max(secs.indexOf(sectionId), 0); i >= 0 && !prev; i--) {
      var items = S.tasksInSection(projectId, secs[i]);
      for (var j = items.length - 1; j >= 0; j--) {
        var pt = items[j].task;
        if (pt.dueOn || pt.startOn) { prev = pt; break; }
      }
    }
    var start = prev ? S.addDays(prev.dueOn || prev.startOn, 1) : (p.startOn || S.today());
    var sp = ganttSpan(start, ganttSchedLen(v), p.workDays || 'all');
    Object.keys(sp).forEach(function (k) { attrs[k] = sp[k]; });
    return attrs;
  }
  /** เปิดช่องเพิ่มงานท้ายเซกชันในแกนต์ (secId ว่าง = เซกชันแรกที่เห็น) · เซกชันถูกย่อ = กางก่อน */
  function ganttAddInto(secId, retry) {
    var sel = secId ? '.g-addbtn[data-act="inline-add"][data-section="' + CSS.escape(secId) + '"]' : '.g-addbtn[data-act="inline-add"]';
    var b = $view.querySelector(sel);
    if (!b) {
      if (retry) return false;
      if (secId) delete state.ganttCollapsed[secId];
      else { var gp0 = S.project(state.route.id); if (gp0 && gp0.sections[0]) delete state.ganttCollapsed[gp0.sections[0].id]; }
      renderViewBody();
      return ganttAddInto(secId, true);
    }
    b.scrollIntoView({ block: 'nearest' });
    inlineAdd(b, b.dataset.section);
    return true;
  }

  /* Pre-pilot A — พิมพ์เร็วในหน้าต่างถามชื่องาน: ตัวอย่างสดใต้ช่อง + แปลงเป็นค่าตอนบันทึก (ตัวอ่านเดียวกับช่องเพิ่มงาน)
   * projectId null = งานส่วนตัว (อ่านแค่วันที่ ไม่แยก @ชื่อ/#เซกชัน) */
  function quickParse(v, projectId, extra) {
    var q = S.quickAdd(v, projectId || null, !projectId), attrs = {};
    Object.keys(extra || {}).forEach(function (k) { attrs[k] = extra[k]; });
    attrs.name = q.name;
    if (q.dueOn) attrs.dueOn = q.dueOn;
    if (q.assigneeId) attrs.assigneeId = q.assigneeId;     // UX#1 — งานส่วนตัวก็ "@ชื่อ" มอบให้คนอื่นได้ (แบบ Asana)
    return { attrs: attrs, sectionId: projectId ? q.sectionId : null };
  }
  function quickHint(projectId) {
    var inp = document.getElementById("askInput");
    if (!inp || document.getElementById("askQuickHint")) return;
    var box = document.createElement("div");
    box.id = "askQuickHint";
    box.className = "ask-quick";
    box.innerHTML = "<div class=\"ask-quick-tip\">" + R.esc(projectId
      ? L("พิมพ์ @ชื่อ #เซกชัน หรือวันที่ (พรุ่งนี้ ศุกร์ 5 ธ.ค.) ต่อท้ายชื่องานได้")
      : L("พิมพ์ @ชื่อ หรือวันที่ (พรุ่งนี้ ศุกร์ 5 ธ.ค.) ต่อท้ายชื่องานได้")) + "</div><div class=\"ask-quick-chips\"></div>";
    inp.parentNode.insertAdjacentElement("afterend", box);
    var chips = box.lastChild;
    inp.addEventListener("input", function () {
      var v = inp.value.trim(), bits = [], q = { name: v }, warn = "";
      if (v) {
        q = S.quickAdd(v, projectId || null, !projectId);
        if (q.assigneeId) { var qu = S.user(q.assigneeId); if (qu) bits.push(L("มอบให้ {who}", { who: qu.name })); }
        if (q.dueOn) bits.push(L("ส่ง {d}", { d: R.fmtDate(q.dueOn) }));
        if (projectId && q.sectionId) { var qs = S.section(projectId, q.sectionId); if (qs) bits.push(L("ใน {s}", { s: qs.name })); }
        /* UX#1 — @ชื่อ ที่ไม่ตรงใคร: คง "@ชื่อ" ไว้ในชื่องาน และบอกตรง ๆ ว่างานจะเป็นของเรา */
        var am = (" " + v).match(/\s@(\S+)/);
        if (am && !q.assigneeId) warn = L("ไม่พบ “{n}” งานนี้จะเป็นของคุณ", { n: am[1] });
      }
      chips.innerHTML = (bits.length ? "<span class=\"ask-quick-line\">→ " + R.esc(q.name) + " · " + bits.map(R.esc).join(" · ") + "</span>" : "") +
        (warn ? "<span class=\"ask-quick-warn\">" + R.esc(warn) + "</span>" : "");
      inp.dispatchEvent(new CustomEvent("orbit:quickparse", { detail: { dueOn: v ? q.dueOn || null : null } }));
    });
  }

  /* Subtasks — "@ชื่อ วันที่" ในชื่องานย่อย: คืน attrs {name, assigneeId?, dueOn?} (id = งานย่อยหรืองานแม่) */
  function subQuick(taskId, text) {
    var tk = S.task(taskId), pid = tk && tk.parentId ? tk.parentId : taskId;
    var hp = (S.projectsOfTask(pid) || [])[0];
    var q = S.quickAdd(text, hp && hp.project ? hp.project.id : null, true), a = {};
    a.name = q.name || text;
    if (q.assigneeId) a.assigneeId = q.assigneeId;
    if (q.dueOn) a.dueOn = q.dueOn;
    return a;
  }
  /* ปุ่ม "+ เพิ่มงานย่อย" → แถวว่างท้ายรายการ: Enter = สร้างแล้วเปิดแถวใหม่, Esc/ว่างตอนออกจากช่อง = ทิ้ง, มีข้อความตอนออก = บันทึก */
  function subAddRow(btn) {
    var parentId = btn.dataset.id;
    if (document.querySelector('.sub-new-inp')) { document.querySelector('.sub-new-inp').focus(); return; }
    var row = document.createElement('div');
    row.className = 'sub-row sub-new';
    var inp = document.createElement('input');
    inp.className = 'sub-name-inp sub-new-inp'; inp.dataset.id = parentId;
    inp.placeholder = L('ชื่องานย่อย — พิมพ์ @ชื่อ วันที่ ได้');
    inp.setAttribute('aria-label', L('ชื่องานย่อย'));
    row.appendChild(inp);
    btn.parentNode.insertBefore(row, btn);
    var done = false;
    var fin = function (save, again) {
      if (done) return; done = true;
      var v = inp.value.trim();
      if (save && v) S.createTask(Object.assign(subQuick(parentId, v), { parentId: parentId }), null, null);
      renderAll();
      if (again) {
        var nb = document.querySelector('[data-act="sub-add-row"][data-id="' + parentId + '"]');
        if (nb) subAddRow(nb);
      }
    };
    inp.addEventListener('keydown', function (ke) {
      if (ke.key === 'Enter') { ke.preventDefault(); ke.stopPropagation(); if (inp.value.trim()) fin(true, true); }
      else if (ke.key === 'Escape') { ke.preventDefault(); ke.stopPropagation(); fin(false); }
    });
    inp.addEventListener('blur', function () { fin(true); });
    inp.focus();
    inp.scrollIntoView({ block: 'nearest' });
  }

  function inlineAdd(btn, sectionId) {
    var projectId = state.route.id;
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'inp inline-add-input';
    input.dataset.project = projectId;
    input.dataset.section = sectionId;
    input.placeholder = L('ชื่องาน แล้วกด Enter (วางหลายบรรทัด = หลายงาน)');
    input.setAttribute('aria-label', L('ชื่องานใหม่'));
    input.style.cssText = 'border:1px solid var(--accent);background:var(--bg);margin:4px 0';
    btn.style.display = 'none';
    btn.parentNode.insertBefore(input, btn);
    input.focus();

    /* Sprint 3 — ตัวอย่างก่อนกด Enter: พิมพ์ "ส่งสไลด์ @สมชาย ศุกร์" แล้วเห็นว่าระบบจะใส่ใครและวันไหน (ไม่เจอ = ไม่โชว์อะไร) */
    var hint = document.createElement('div');
    hint.className = 'inline-add-hint';
    hint.hidden = true;
    input.parentNode.insertBefore(hint, btn);
    input.addEventListener('input', function () {
      var q = S.quickAdd(input.value.trim(), projectId), bits = [];
      if (q.assigneeId) { var qu = S.user(q.assigneeId); if (qu) bits.push(L('มอบให้ {who}', { who: qu.name })); }
      if (q.dueOn) bits.push(L('ส่ง {d}', { d: R.fmtDate(q.dueOn) }));
      if (q.sectionId) { var qs = S.section(projectId, q.sectionId); if (qs) bits.push(L('ใน {s}', { s: qs.name })); }
      hint.hidden = !bits.length;
      hint.textContent = bits.length ? '→ ' + q.name + ' · ' + bits.join(' · ') : '';
    });

    function done() {
      var v = input.value.trim();
      input.value = '';
      input.remove();
      hint.remove();
      btn.style.display = '';
      if (v) boardQuickCreate(v, projectId, sectionId, btn);
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        var v = input.value.trim();
        input.value = '';
        if (v) {
          state.reopenAddIn = sectionId;
          boardQuickCreate(v, projectId, sectionId, btn);
        }
      } else if (e.key === 'Escape') {
        input.value = '';
        input.blur();
        if (btn.isConnected) btn.focus();        // ช่องหายไปแล้ว — โฟกัสกลับปุ่ม "เพิ่มงาน" ไม่หลุดไป body
      }
    });
    input.addEventListener('blur', done);
  }

  /* ธ.ค. 2026 — ปุ่ม + บนหัวคอลัมน์บอร์ด/หัวเซกชันรายการ (แบบ Asana) = ช่องพิมพ์งานใหม่บนสุดของเซกชัน
   * Enter = สร้างงานไว้บนสุด แล้วช่องเปิดค้างให้พิมพ์งานถัดไป (งานถัดไปอยู่ใต้งานที่เพิ่งสร้าง) · Esc/ออกจากช่อง = ปิด */
  function inlineAddTop(btn, sectionId) {
    var projectId = state.route.id;
    var col = btn.closest('.col'), sec = btn.closest('.tbl-sec');
    var host = col ? col.querySelector(':scope > .col-body') : sec && sec.nextElementSibling && sec.nextElementSibling.classList.contains('sec-body') ? sec.nextElementSibling : null;
    if (!host) { inlineAdd(btn, sectionId); return; }
    var old = host.querySelector(':scope > .top-add');
    if (old) { var oi = old.querySelector('input'); if (oi) oi.focus(); return; }
    var box = document.createElement('div');
    box.className = col ? 'top-add top-add-card' : 'top-add';
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'inp inline-add-input';
    input.dataset.project = projectId;
    input.dataset.section = sectionId;
    input.placeholder = L('ชื่องาน แล้วกด Enter');
    input.setAttribute('aria-label', L('ชื่องานใหม่'));
    box.appendChild(input);
    host.insertBefore(box, host.firstChild);
    if (col) host.scrollTop = 0;
    input.focus();
    var closed = false;
    function close() { if (closed) return; closed = true; box.remove(); state.topAddLast = null; }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        var v = input.value.trim();
        if (!v) { close(); if (btn.isConnected) btn.focus(); return; }
        input.value = '';
        /* งานแรกขึ้นบนสุด งานถัดไปต่อใต้งานที่เพิ่งสร้าง (ลำดับเดียวกับที่พิมพ์ เหมือน Asana)
         * การวาดใหม่เกิดทันทีตอนสร้างงาน — ตั้งให้ช่องเปิดค้างไว้ก่อนสร้าง แล้วจำงานล่าสุดไว้ใช้กับ Enter ครั้งถัดไป */
        var last = state.topAddLast && state.topAddLast.sec === sectionId && S.task(state.topAddLast.id) ? state.topAddLast.id : null;
        var q = S.quickAdd(v, projectId), t;
        state.reopenAddTop = sectionId;
        if (q.sectionId && q.sectionId !== sectionId) t = S.createTask(q, projectId, q.sectionId);
        else {
          var ref = last || ((S.tasksInSection(projectId, sectionId)[0] || {}).task || {}).id;
          t = ref ? S.createTaskNear(q, projectId, ref, !last) : S.createTask(q, projectId, sectionId);
        }
        state.reopenAddTop = null;
        state.topAddLast = t && t.id ? { sec: sectionId, id: t.id } : null;
      } else if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        close(); if (btn.isConnected) btn.focus();
      }
    });
    input.addEventListener('blur', function () { if (!input.value.trim()) close(); });
  }

  function resumeInlineAdd() {
    if (state.reopenAddTop) {
      var tsec = state.reopenAddTop;
      state.reopenAddTop = null;
      var tb = $view.querySelector('[data-act="inline-add-top"][data-section="' + (global.CSS && CSS.escape ? CSS.escape(tsec) : tsec) + '"]');
      if (tb) { inlineAddTop(tb, tsec); return; }
      state.topAddLast = null;
    }
    if (state.reopenMtTop) {
      var mtsec = state.reopenMtTop;
      state.reopenMtTop = null;
      var mtb = $view.querySelector('[data-act="mt-col-add"][data-section="' + cssEsc(mtsec) + '"]');
      if (mtb) { mtInlineAddTop(mtb, mtsec); return; }
      state.mtTopLast = null;
    }
    if (state.reopenMtAdd) {
      var msec = state.reopenMtAdd;
      state.reopenMtAdd = null;
      var mb = $view.querySelectorAll('[data-act="mt-add"]');
      for (var k = 0; k < mb.length; k++) {
        if (mb[k].getAttribute('data-section') === msec) { mtInlineAdd(mb[k], msec); return; }
      }
    }
    if (!state.reopenAddIn) return;
    var sec = state.reopenAddIn;
    state.reopenAddIn = null;
    var all = $view.querySelectorAll('[data-act="inline-add"]');
    for (var i = 0; i < all.length; i++) {
      if (all[i].getAttribute('data-section') === sec) { inlineAdd(all[i], sec); return; }
    }
  }

  /* ---------- modal builders ---------- */

  /** แถวตัวเลือกหนึ่งบรรทัดในหน้าต่างสร้างฟิลด์ */
  function optionRow(name, color) {
    return '<div class="opt-row">' +
      '<button type="button" class="opt-dot" data-act="opt-color" style="background:' +
      R.esc(color) + '"></button>' +
      '<input class="opt-name" value="' + R.esc(name || '') +
      '" placeholder="' + L('ชื่อตัวเลือก') + '">' +
      '<button type="button" class="btn btn-sm btn-ghost" data-act="remove-option">' +
      I('close', 13) + '</button></div>';
  }

  /** @param forLib  true = สร้างในคลังฟิลด์ขององค์กร (ไม่มีชนิดรหัสงาน) */
  function addFieldModal(type, forLib) {
    var types = S.FIELD_TYPES.filter(function (x) { return !forLib || (x.id !== 'id' && x.id !== 'formula' && x.id !== 'ref'); });
    var ft = types.filter(function (x) { return x.id === type; })[0] || types[0];
    var h = '<h2>' + (forLib ? L('สร้างฟิลด์ในคลัง') : L('เพิ่มฟิลด์')) + '</h2>';

    h += '<div class="field"><label>' + L('ชื่อฟิลด์') + ' *</label>' +
      '<input id="nfName" placeholder="' + L('เช่น สถานะ, ผู้อนุมัติ, งบ') + '"></div>';

    h += '<div class="field"><label title="' + R.esc(L('ชนิดกำหนดรูปแบบค่าที่กรอก เช่น ข้อความ ตัวเลข ตัวเลือก วันที่ — เปลี่ยนภายหลังไม่ได้')) + '">' + L('ชนิด') + ' <span class="fld-info">ⓘ</span></label><select id="nfType" data-act="nf-type">';
    types.forEach(function (x) {
      h += '<option value="' + x.id + '"' + (x.id === ft.id ? ' selected' : '') +
        '>' + L(x.label) + '</option>';
    });
    h += '</select></div>';

    h += '<div class="field"><label>' + L('คำอธิบาย') + '</label><input id="nfDesc" placeholder="' +
      L('บอกทีมว่าฟิลด์นี้ใช้กรอกอะไร (ไม่บังคับ)') + '"></div>';

    h += '<div class="field" id="nfOptWrap"' + (ft.hasOptions ? '' : ' style="display:none"') + '>' +
      '<label>' + L('ตัวเลือก') + ' *</label><div id="nfOpts">' +
      optionRow('', S.OPTION_COLORS[3]) + optionRow('', S.OPTION_COLORS[0]) + '</div>' +
      '<button type="button" class="btn btn-sm btn-ghost" data-act="add-option">' +
      I('plus', 13) + ' ' + L('เพิ่มตัวเลือก') + '</button>' +
      '<label class="chk"><input type="checkbox" id="nfNotify"> ' + L('แจ้งผู้ติดตามงานเมื่อค่าในฟิลด์นี้เปลี่ยน') + '</label></div>';

    h += '<div class="field" id="nfIdWrap"' + (ft.id === 'id' ? '' : ' hidden') + '><label>' + L('คำนำหน้ารหัส') + '</label>' +
      '<input id="nfPrefix" maxlength="8" value="ID" placeholder="REQ"><div class="fld-hint">' +
      L('งานในโปรเจกต์ได้เลขรันเอง เช่น REQ-1, REQ-2 ค้นหาและพิมพ์ @REQ-2 ในความเห็นได้') + '</div></div>';

    h += formulaFieldsHtml(state.route.id, '', ft.id !== 'formula');      // 3c — สูตรและอ้างอิง
    h += '<div class="field" id="nfRefWrap"' + (ft.id === 'ref' ? '' : ' hidden') + '><label>' + L('อ้างอิงถึง') + '</label>' +
      S.REF_KINDS.filter(function (k) { return k[0] !== 'goal' || feat('goals'); }).map(function (k) { return '<label class="chk"><input type="checkbox" class="nf-refkind" value="' + k[0] + '" checked> ' + L(k[1]) + '</label>'; }).join('') +
      '</div>';    // Sprint 1A — เอาข้อความ "เป้าหมายจะเพิ่มได้เมื่อมีหน้าเป้าหมาย" ออก หน้าเป้าหมายมีแล้วและอ้างอิงเป้าหมายได้จริง
    h += '<div id="nfNumWrap"' + (ft.id === 'number' || ft.id === 'formula' ? '' : ' hidden') + '>' + numberFormatFields(null) + '</div>';

    if (!forLib) {
      h += '<label class="chk" id="nfLibWrap"' + (ft.id === 'id' ? ' hidden' : '') + '><input type="checkbox" id="nfLib"> ' +
        L('บันทึกลงคลังฟิลด์ขององค์กรด้วย (โปรเจกต์อื่นใช้ได้)') + '</label>';
    }

    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') +
      '</button><button class="btn btn-primary" data-act="create-field"' + (forLib ? ' data-lib="1"' : '') + '>' +
      L('สร้างฟิลด์') + '</button></div>';
    return h;
  }

  /* Sprint 3 — ช่องค้นหาในรายชื่อคน (.pop-filter) กรองด้วยการซ่อนปุ่ม data-user (ตัวฟัง input ด้านล่าง)
   * (peopleFilterHtml ของตัวเลือกผู้ติดตามเดิมเอาออกพร้อมส่วนผู้ติดตามในเนื้อแผง) */
  function focusPopFilter() {
    var f = document.querySelector('.pop .pop-filter');
    if (f) setTimeout(function () { f.focus(); }, 0);
  }
  /* เลือกผู้รับผิดชอบแบบ Asana — หัว "ผู้รับผิดชอบ" ✕ ปิด · ช่องค้นหา (ชื่อคนปัจจุบันถูกเลือกไว้ พิมพ์ทับได้) ⊗ = เลิกมอบหมาย
   * รายชื่อคนในองค์กร (S.orgPeople: โหมดทีม = สมาชิกจริง) รูป ชื่อ อีเมล · พิมพ์กรองชื่อ/อีเมล · ลูกศรขึ้นลง + Enter
   * ใช้ร่วมกันทั้งแผงงาน เซลล์ตาราง การ์ดบอร์ด แถว Gantt/งานของฉัน — บันทึกผ่านทางเดิม (ย้อนกลับได้ แจ้งเตือนตามเดิม) */
  function openAssigneePop(anchor, tid, act) {
    var t = S.task(tid), cur = t && S.user(t.assigneeId);
    var row = function (u) {
      return '<button class="asg-opt' + (cur && u && cur.id === u.id ? ' on' : '') + '" data-act="' + act + '" data-id="' + R.esc(tid) +
        '" data-user="' + R.esc(u ? u.id : '') + '">' + R.avatar(u) + '<span class="asg-tx"><b>' + R.esc(u ? u.name : L('ยังไม่มอบหมาย')) +
        '</b>' + (u && u.email ? '<em>' + R.esc(u.email) + '</em>' : '') + '</span></button>';
    };
    var h = '<div class="asg-head"><b>' + L('ผู้รับผิดชอบ') + '</b><button class="asg-x" data-act="asg-close" title="' + R.esc(L('ปิด')) + '">' + I('close', 13) + '</button></div>' +
      '<div class="asg-search"><input class="pop-filter asg-q" type="search" autocomplete="off" placeholder="' + R.esc(L('ค้นหาชื่อหรืออีเมล')) +
      '" aria-label="' + R.esc(L('ค้นหาชื่อหรืออีเมล')) + '" value="' + R.esc(cur ? cur.name : '') + '">' +
      (cur ? '<button class="asg-clear" data-act="' + act + '" data-id="' + R.esc(tid) + '" data-user="" title="' + R.esc(L('เลิกมอบหมาย')) + '">' + I('close', 11) + '</button>' : '') +
      '</div><div class="asg-list">' + S.orgPeople().map(row).join('') + '</div>';
    if (act === 'set-assignee') {
      h += '<div class="pop-sep"></div><button data-act="assign-copies" data-id="' + R.esc(tid) + '">' + I('users', 15) + ' ' + L('มอบสำเนาให้หลายคน…') + '</button>';
    }
    var pop = openPop(anchor, h);
    if (pop) pop.classList.add('asg-pop');
    var q = document.querySelector('.pop .asg-q');
    if (q) { q.focus(); q.select(); }
  }
  /* หน้าต่างผู้ร่วมงาน (render.js collabPop) — ยึดกับรูปผู้ร่วมงานบนหัวแผงเสมอ (เปิดจากปุ่ม ⊕ หรือจากหน้าต่างแชร์ก็ตาม)
   * เพิ่ม/เอาออก/ติดตาม แล้วแผงวาดใหม่ (ปุ่มเดิมหายไปแล้ว) จึงเปิดใหม่ทับที่รูปชุดใหม่ ด้วยเนื้อหาล่าสุด
   * search = true: กางรายชื่อคนที่เพิ่มได้และโฟกัสช่องค้นหา (ปุ่ม ⊕) */
  function openCollabPop(tid, search) {
    if (!state.openTaskId || !S.task(tid)) return;
    var anchor = $drawer.querySelector('.dw-collab') || $drawer.querySelector('.dw-head');
    if (!anchor) return;
    closePops();
    var pop = openPop(anchor, R.collabPop(tid));
    if (!pop) return;
    pop.classList.add('collab-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', L('ผู้ร่วมงาน'));
    var pick = pop.querySelector('.collab-pick');
    if (pick && search) pick.classList.add('open');
    var q = pop.querySelector('.collab-q');
    if (q && search) q.focus();
    keepInView(pop, anchor.getBoundingClientRect());
  }
  /* พิมพ์ในช่องค้นหาผู้ร่วมงาน = กางรายชื่อ · Enter = เพิ่มคนแรกที่ยังเห็นอยู่ */
  document.addEventListener('input', function (e) {
    var q = e.target;
    if (!q || !q.classList || !q.classList.contains('collab-q')) return;
    var pk = q.closest('.collab-pick');
    if (pk) pk.classList.toggle('open', !!q.value.trim() || pk.classList.contains('open'));
  });
  document.addEventListener('keydown', function (e) {
    var q = e.target;
    if (e.key !== 'Enter' || !q || !q.classList || !q.classList.contains('collab-q')) return;
    var first = Array.prototype.filter.call(q.closest('.pop').querySelectorAll('.collab-cands button[data-user]'),
      function (b) { return b.style.display !== 'none'; })[0];
    if (first) { e.preventDefault(); e.stopPropagation(); first.click(); }
  }, true);

  /* จัดการองค์กร (ข้อ 4) — เลือกหัวหน้าด้วยตัวเลือกคนแบบเดียวกับผู้รับผิดชอบ (ค้นหา รูป อีเมล ✓ คนปัจจุบัน)
   * ids = คนที่จะตั้ง (คนเดียวจากแถว หรือหลายคนจากแถบเลือกหลายคน) ไม่มีผู้ชม/บุคคลภายนอก/บัญชีที่ปิดในรายชื่อ */
  function managerPop(anchor, ids) {
    ids = (ids || []).filter(function (x) { return S.user(x); });
    if (!ids.length) return;
    var one = ids.length === 1 ? S.user(ids[0]) : null;
    var cur = one && one.managerId ? S.user(one.managerId) : null;
    var idsAttr = R.esc(ids.join(','));
    var row = function (u) {
      var on = !!(cur && u && cur.id === u.id);
      return '<button class="asg-opt' + (on ? ' on' : '') + '" data-act="adm-mgr-pick" data-ids="' + idsAttr + '" data-user="' + R.esc(u ? u.id : '') + '"' +
        (on ? ' aria-current="true"' : '') + '>' + (u ? R.avatar(u) : '<span class="avatar avatar-empty">–</span>') +
        '<span class="asg-tx"><b>' + R.esc(u ? u.name : L('ไม่มีหัวหน้า')) + '</b>' + (u && u.email ? '<em>' + R.esc(u.email) + '</em>' : '') + '</span>' +
        (on ? '<span class="asg-on">' + I('check', 14) + '</span>' : '') + '</button>';
    };
    var people = S.orgPeople().filter(function (x) { return ids.indexOf(x.id) < 0 && S.canBeManager(x); });   // กติกาเดียวกับ Store.setManager
    /* UX ธ.ค. ข้อ 17 — เลือกทุกคนไว้ = ไม่เหลือใครเป็นหัวหน้าได้ (หัวหน้าต้องไม่อยู่ในกลุ่มที่เลือก) บอกเหตุผลแทนรายการว่าง */
    var nobody = !people.length ? '<div class="pop-empty asg-empty">' + R.esc(ids.length > 1
      ? L('ไม่มีใครให้เลือก — หัวหน้าต้องเป็นคนที่ไม่ได้อยู่ใน {n} คนที่เลือก และเป็นสมาชิกหรือผู้ดูแลที่ยังใช้งานอยู่ ลองเลือกน้อยลง', { n: ids.length })
      : L('ไม่มีใครให้เลือก — หัวหน้าต้องเป็นสมาชิกหรือผู้ดูแลที่ยังใช้งานอยู่')) + '</div>' : '';
    var h = '<div class="asg-head"><b>' + R.esc(one ? L('หัวหน้าของ {n}', { n: one.name }) : L('หัวหน้าของ {n} คนที่เลือก', { n: ids.length })) + '</b>' +
      '<button class="asg-x" data-act="asg-close" title="' + R.esc(L('ปิด')) + '">' + I('close', 13) + '</button></div>' +
      '<div class="asg-search"><input class="pop-filter asg-q" type="search" autocomplete="off" placeholder="' + R.esc(L('ค้นหาชื่อหรืออีเมล')) +
      '" aria-label="' + R.esc(L('ค้นหาชื่อหรืออีเมล')) + '"></div>' +
      '<div class="asg-list">' + (cur ? row(null) : '') + people.map(row).join('') + nobody + '</div>' +
      '<div class="asg-note">' + R.esc(L('ใช้เลือกผู้รับโอนงานให้อัตโนมัติตอนปิดบัญชี')) + '</div>';
    var pop = openPop(anchor, h);
    if (pop) pop.classList.add('asg-pop');
    var q = document.querySelector('.pop .asg-q');
    if (q) q.focus();
  }
  /** คนที่เลือกไว้ในแท็บสมาชิก (ที่ยังมีอยู่) */
  function admSelected() {
    var sel = state.adminUi.sel || {};
    return Object.keys(sel).filter(function (x) { return sel[x] && S.user(x); });
  }
  function cssEsc(s) { return global.CSS && global.CSS.escape ? global.CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'); }

  /* ลูกศรขึ้นลงไล่รายชื่อที่ยังเห็น Enter ในช่องค้นหา = เลือกคนแรกที่ตรง */
  document.addEventListener('keydown', function (e) {
    var el = e.target, pop = el && el.closest && el.closest('.asg-pop');
    if (!pop || ['ArrowDown', 'ArrowUp', 'Enter'].indexOf(e.key) < 0) return;
    var vis = Array.prototype.filter.call(pop.querySelectorAll('.asg-list button'), function (b) { return b.style.display !== 'none'; });
    if (!vis.length) return;
    var i = vis.indexOf(el);
    if (e.key === 'Enter') { if (el.classList.contains('asg-q')) { e.preventDefault(); e.stopPropagation(); vis[0].click(); } return; }
    e.preventDefault();
    var n = e.key === 'ArrowDown' ? (i < 0 ? 0 : Math.min(vis.length - 1, i + 1)) : (i <= 0 ? -1 : i - 1);
    if (n < 0) pop.querySelector('.asg-q').focus(); else vis[n].focus();
  }, true);
  /* adm-share A — ช่องค้นหาคนในหน้าต่างแชร์: พิมพ์กรองรายชื่อ · Enter = เลือกคนแรกที่ตรง · Backspace ในช่องว่าง = เอาชิปสุดท้ายออก */
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || !el.classList || !el.classList.contains('sh-q')) return;
    var q = el.value.trim().toLowerCase(), box = el.closest('.sh-invite');
    if (!box) return;
    box.classList.toggle('open', !!q);          // รายชื่อขึ้นเมื่อเริ่มพิมพ์ (หรือกดที่ช่อง) ไม่บังรายชื่อสมาชิกตั้งแต่เปิดหน้าต่าง
    Array.prototype.forEach.call(box.querySelectorAll('.sh-opt'), function (b) {
      b.style.display = !q || (b.dataset.q || '').indexOf(q) >= 0 ? '' : 'none';
    });
  });
  document.addEventListener('keydown', function (e) {
    var el = e.target;
    if (!el || !el.classList || !el.classList.contains('sh-q')) return;
    var box = el.closest('.sh-invite');
    if (e.key === 'Escape' && box.classList.contains('open')) { e.preventDefault(); e.stopPropagation(); box.classList.remove('open'); return; }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      box.classList.add('open');
      var vis = Array.prototype.filter.call(box.querySelectorAll('.sh-opt'), function (b) { return b.style.display !== 'none'; });
      if (vis[0]) vis[0].focus();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault(); e.stopPropagation();
      var first = Array.prototype.filter.call(box.querySelectorAll('.sh-opt'), function (b) { return b.style.display !== 'none'; })[0];
      if (first && el.value.trim()) first.click();
    } else if (e.key === 'Backspace' && !el.value) {
      var chips = box.querySelectorAll('.sh-chip button');
      if (chips.length) { e.preventDefault(); chips[chips.length - 1].click(); }
    }
  }, true);
  document.addEventListener('click', function (e) {
    var el = e.target, box = el && el.closest && el.closest('.sh-invite');
    if (el && el.classList && el.classList.contains('sh-q') && box) box.classList.add('open');
    else if (!box) Array.prototype.forEach.call(document.querySelectorAll('.sh-invite.open'), function (b) { b.classList.remove('open'); });
  });
  /* ธ.ค. 2026 — ตัวสร้างอัตโนมัติ/สร้างโปรเจกต์แบบ Asana: ค้นในรายการทริกเกอร์/การกระทำ ตัวนับตัวอักษร
   * และชื่อโปรเจกต์ในตัวอย่างด้านขวาเปลี่ยนตามที่พิมพ์ (ไม่วาดใหม่ทั้งหน้าต่าง เคอร์เซอร์ไม่หลุด) */
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || !el.classList || !$modal.contains(el)) return;
    if (el.classList.contains('ab-q')) {
      var q = el.value.trim().toLowerCase(), box = el.closest('.ab-sb'), any = false;
      if (!box) return;
      Array.prototype.forEach.call(box.querySelectorAll('.ab-pg'), function (g) {
        var vis = 0;
        Array.prototype.forEach.call(g.querySelectorAll('.ab-item'), function (b) {
          var on = !q || (b.dataset.q || '').indexOf(q) >= 0;
          b.hidden = !on;
          if (on) vis++;
        });
        g.hidden = !vis;
        if (vis) any = true;
      });
      var none = box.querySelector('.ab-none');
      if (none) none.hidden = any;
      return;
    }
    var da = el.dataset && el.dataset.act;
    if (da === 'ae-name' || da === 'ae-desc') {
      var cnt = el.nextElementSibling;
      if (cnt && cnt.classList.contains('ab-cnt')) cnt.textContent = el.value.length + '/' + el.maxLength;
    } else if (da === 'np-name' && state.np) {
      state.np.name = el.value;
      if (el.value.trim()) el.removeAttribute('aria-invalid');
      var pn = $modal.querySelector('.np-pname');
      if (pn) { pn.textContent = el.value.trim() || L('ชื่อโปรเจกต์'); pn.classList.toggle('ph', !el.value.trim()); }
    } else if (da === 'np-sec' && state.np) {                       // ชื่อเซกชันในตัวอย่างเปลี่ยนตามที่พิมพ์
      state.np.secs[+el.dataset.i] = el.value;
      var ps = $modal.querySelectorAll('.np-psec')[+el.dataset.i];
      if (ps) { if (el.value.trim()) ps.textContent = el.value.trim(); else ps.innerHTML = '<i></i>'; }
    }
  });
  /* Enter ในช่องค้นทริกเกอร์/การกระทำ = เลือกตัวแรกที่เห็น · ลูกศรลง = ไปที่รายการ */
  document.addEventListener('keydown', function (e) {
    var el = e.target;
    /* หน้าแก้ไขเซกชันของโปรเจกต์ใหม่ — Enter = เพิ่มเซกชันถัดไปใต้ช่องนี้ (แบบพิมพ์รายการ) */
    if (el && el.dataset && el.dataset.act === 'np-sec' && e.key === 'Enter' && !e.isComposing && state.np) {
      e.preventDefault();
      if (state.np.secs.length >= 30) return;
      var si = +el.dataset.i;
      state.np.secs[si] = el.value;
      state.np.secs.splice(si + 1, 0, '');
      repaintModal(npHtml());
      var sn = $modal.querySelectorAll('[data-act="np-sec"]')[si + 1];
      if (sn) sn.focus();
      return;
    }
    if (!el || !el.classList || !el.classList.contains('ab-q')) return;
    var box = el.closest('.ab-sb');
    var vis = box ? Array.prototype.filter.call(box.querySelectorAll('.ab-item'), function (b) { return !b.hidden && !b.closest('.ab-pg').hidden; }) : [];
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (vis[0] && el.value.trim()) vis[0].click(); }
    else if (e.key === 'ArrowDown' && vis[0]) { e.preventDefault(); vis[0].focus(); }
  });
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || !el.classList || !el.classList.contains('pop-filter')) return;
    var q = el.value.trim().toLowerCase(), pop = el.closest('.pop');
    if (!pop) return;
    Array.prototype.forEach.call(pop.querySelectorAll('button[data-user]'), function (b) {
      b.style.display = (!q || b.dataset.user === '' || b.textContent.toLowerCase().indexOf(q) >= 0) ? '' : 'none';
    });
  });

  /* Sprint 4 — เลือกฟิลด์ที่ต้องกรอกก่อนทำเสร็จ (ต่อโปรเจกต์) */
  function requiredFieldsModal(projectId) {
    var p = S.project(projectId);
    if (!p) return '';
    var cur = p.requiredFields || [];
    var list = (p.fields || []).filter(function (f) { return f.type !== 'id' && f.type !== 'formula'; });
    var h = '<h2>' + L('ฟิลด์ที่ต้องกรอกก่อนทำเสร็จ') + '</h2><p class="modal-sub">' +
      R.esc(L('งานที่ฟิลด์เหล่านี้ยังว่างจะกดทำเสร็จไม่ได้ (เฉพาะงานหลัก ไม่รวมงานย่อย งานอนุมัติและกฎอัตโนมัติไม่ถูกกั้น)')) + '</p>';
    if (!list.length) h += '<div class="ovw-empty">' + L('โปรเจกต์นี้ยังไม่มีฟิลด์') + '</div>';
    list.forEach(function (f) {
      h += '<label class="chk"><input type="checkbox" class="rf-cb" data-id="' + R.esc(f.id) + '"' + (cur.indexOf(f.id) >= 0 ? ' checked' : '') + '> ' + R.esc(f.name) + '</label>';
    });
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="save-required-fields">' + L('บันทึก') + '</button></div>';
    return h;
  }

  /* ======================================================================
   * ธ.ค. 2026 — สร้างโปรเจกต์แบบ Asana (+ สร้าง → โปรเจกต์) ดูจากวิดีโอ "How to create a project" ของศูนย์ช่วยเหลือ Asana
   *   1) แกลเลอรีเทมเพลตเต็มจอ: ชิปหมวด (สำหรับคุณ · ขององค์กร · ตั้งต้น) การ์ดมีภาพตัวอย่าง
   *      มุมขวาบน: นำเข้า · + โปรเจกต์เปล่า · ×
   *   2) กดเทมเพลต: ← กลับไปที่เทมเพลต · ซ้าย = ข้อมูล + ช่องที่ต้องกรอกก่อนใช้ + "ใช้เทมเพลต" · ขวา = ตัวอย่างเซกชันและงาน
   *   3) โปรเจกต์เปล่า "โปรเจกต์ใหม่": ชื่อโปรเจกต์ · การเข้าถึง · แชร์กับ (ไม่บังคับ) · ดำเนินการต่อ
   *      ขวา = ตัวอย่างโปรเจกต์ที่ชื่อเปลี่ยนตามที่พิมพ์ (กดไอคอนเพื่อเปลี่ยนสี)
   *      Asana มี "ตั้งค่าด้วย Asana AI" → หน้าแก้ไขเซกชัน — Orbit ไม่มี AI จึงเป็นปุ่ม "แก้ไขเซกชัน" ให้ตั้งเอง
   * ธ.ค. 2026 (เจ้าของขอ "ไม่มีเทมเพลตเป็นค่าเริ่มต้น") — ปุ่มสร้างทุกทางเปิดที่ "โปรเจกต์ใหม่" (เปล่า) เลย
   *   แถบบนสุดเป็นตัวเลือก "เริ่มจาก" เรียงแบบหน้าสร้างโปรเจกต์ของ Asana: โปรเจกต์เปล่า · ใช้เทมเพลต · นำเข้า
   *   เทมเพลตและนำเข้ายังอยู่ครบ กดจากแถบนี้ · พอร์ตโฟลิโอที่ผูกเทมเพลตไว้ยังเปิดที่แกลเลอรี (แท็บของพอร์ตนั้น)
   * state.np = { step: gallery|tpl|form|secs, cat, tpl, name, vis, team, color, secs, imp }
   * ====================================================================== */
  function npStart(opts) {
    opts = opts || {};
    var defVis = S.db.settings && S.db.settings.orgPrivacy === 'private' ? 'private' : 'org';
    state.np = { step: opts.step || 'form', cat: opts.cat || '', tpl: null, name: '', vis: defVis, team: '', imp: false,
      color: S.PALETTE[(S.db.projects || []).length % S.PALETTE.length],
      secs: L('ค้างอยู่, กำลังทำ, รอตรวจ, เสร็จแล้ว').split(',').map(function (x) { return x.trim(); }).filter(Boolean) };
    npOpen();
  }
  function npOpen() { openModal(npHtml(), 'full'); }
  /** กลับมาที่แกลเลอรีหลังหน้าต่างอื่น (เปลี่ยนชื่อ/ลบเทมเพลต) */
  function npReopen() {
    if (!state.np) { npStart({ step: 'gallery' }); return; }
    state.np.step = 'gallery'; state.np.tpl = null;
    npOpen();
  }
  function npHtml() {
    var n = state.np;
    if (!n) return '';
    if (n.step === 'tpl' && n.tpl && S.projectTemplate(n.tpl)) return npTplHtml(n, S.projectTemplate(n.tpl));
    if (n.step === 'form' || n.step === 'secs') return npFormHtml(n);
    return npGalleryHtml(n);
  }

  function npCats() {
    var cats = [];
    if (state.npPf && S.portfolioTemplates(state.npPf).length) cats.push(['pf', L('ของพอร์ตโฟลิโอนี้')]);
    return cats.concat([['foryou', L('สำหรับคุณ')], ['org', L('ขององค์กร')], ['builtin', L('เทมเพลตตั้งต้น')]]);
  }

  function npClose() {
    return '<button class="ab-ic" data-act="close-modal" title="' + esc(L('ปิด')) + '" aria-label="' + esc(L('ปิด')) + '">' + I('close', 16) + '</button>';
  }
  /** แถบ "เริ่มโปรเจกต์จาก" — โปรเจกต์เปล่าอยู่ก่อนและเลือกไว้เป็นค่าเริ่มต้น · นำเข้าเฉพาะผู้ดูแลระบบ (เหมือนเดิม) */
  function npModes(n) {
    var cur = n.step === 'gallery' ? 'tpl' : n.imp ? 'imp' : 'blank';
    var b = function (k, act, ic, label) {
      return '<button type="button" data-act="' + act + '"' + (k === 'tpl' ? ' data-v="gallery"' : '') +
        ' aria-pressed="' + (cur === k ? 'true' : 'false') + '"' + (cur === k ? ' class="on"' : '') + '>' +
        I(ic, 14) + '<span>' + esc(label) + '</span></button>';
    };
    return '<div class="segmented np-modes" role="group" aria-label="' + esc(L('เริ่มโปรเจกต์จาก')) + '">' +
      b('blank', 'np-blank', 'plus', L('โปรเจกต์เปล่า')) + b('tpl', 'np-step', 'grid', L('ใช้เทมเพลต')) +
      (S.isAdmin() && S.canCreateProject() ? b('imp', 'np-import', 'upload', L('นำเข้า')) : '') + '</div>';
  }

  function npGalleryHtml(n) {
    var cats = npCats();
    if (!cats.some(function (c) { return c[0] === n.cat; })) n.cat = cats[0][0];
    var all = S.projectTemplates(), me = S.db.currentUserId;
    var builtin = all.filter(function (x) { return x.builtin; });
    /* UX ธ.ค. ข้อ 21 — เทมเพลตพัฒนาสินค้าใหม่ (NPD) เป็นงานหลักของทีม BD ขึ้นก่อน */
    builtin.sort(function (a, b) { return (b.id === 'bt_npd') - (a.id === 'bt_npd'); });
    var orgT = all.filter(function (x) { return !x.builtin; });
    var h = '<div class="np-top">' + npModes(n) + npClose() + '</div>';
    h += '<div class="np-gal"><h2 class="np-gal-h">' + L('แกลเลอรีเทมเพลต') + '</h2>' +
      '<div class="np-chips" role="tablist" aria-label="' + esc(L('หมวดเทมเพลต')) + '">' + cats.map(function (c) {
      return '<button role="tab" aria-selected="' + (n.cat === c[0] ? 'true' : 'false') + '" class="' + (n.cat === c[0] ? 'on' : '') +
        '" data-act="np-cat" data-v="' + c[0] + '">' + esc(c[1]) + '</button>';
    }).join('') + '</div>';
    var sec = function (title, sub, list, empty) {
      var s = '<div class="np-sec"><h3>' + esc(title) + '</h3>' + (sub ? '<p>' + esc(sub) + '</p>' : '');
      if (!list.length) return s + '<p class="au-empty">' + esc(empty) + '</p></div>';
      return s + '<div class="np-grid">' + list.map(npCard).join('') + '</div></div>';
    };
    var noOrg = L('ยังไม่มี — เปิดโปรเจกต์ที่อยากใช้เป็นแบบ แล้วกดเมนู ⋯ → “บันทึกเป็นเทมเพลตโปรเจกต์…”');
    if (n.cat === 'pf') {
      h += sec(L('เทมเพลตของพอร์ตโฟลิโอนี้'), L('พอร์ตโฟลิโอนี้ผูกเทมเพลตเหล่านี้ไว้ โปรเจกต์ที่สร้างจะเข้าพอร์ตนี้ให้'), S.portfolioTemplates(state.npPf), '');
    } else if (n.cat === 'org') {
      h += sec(L('เทมเพลตขององค์กร'), L('เทมเพลตที่คนในองค์กรบันทึกไว้และแชร์ให้คุณใช้'), orgT, noOrg);
    } else if (n.cat === 'builtin') {
      h += sec(L('เทมเพลตตั้งต้น'), L('เทมเพลตพร้อมใช้ของ Orbit สำหรับงานของทีม'), builtin, '');
    } else {
      var mine = orgT.filter(function (x) { return x.by === me; });
      if (mine.length) h += sec(L('เทมเพลตของคุณ'), L('เทมเพลตที่คุณสร้างไว้'), mine, '');
      h += sec(L('เริ่มทำงานได้ในไม่กี่วินาที'), L('เทมเพลตยอดนิยมของ Orbit สำหรับงานประจำของทีม'), builtin, '');
      var others = orgT.filter(function (x) { return x.by !== me; });
      if (others.length) h += sec(L('เทมเพลตขององค์กร'), L('เทมเพลตที่คนในองค์กรบันทึกไว้และแชร์ให้คุณใช้'), others, '');
    }
    return h + '</div>';
  }

  /** การ์ดเทมเพลต — ภาพตัวอย่างเป็นรายการย่อส่วน (สีของเทมเพลต) แบบการ์ดในแกลเลอรีของ Asana */
  function npCard(x) {
    var d = ' data-id="' + esc(x.id) + '"', by = S.user(x.by), data = x.data || {};
    var secs = (data.sections || []).slice(0, 2);
    var th = '<span class="np-thumb" aria-hidden="true"><span class="np-th-h"><span class="np-th-ic" style="background:' + esc(x.color || '#9ca0a8') + '">' + esc(x.icon || '') + '</span><i></i></span>';
    (secs.length ? secs : [{}]).forEach(function (s, i) {
      th += '<span class="np-th-sec"></span>';
      for (var r = 0; r < 3 - i; r++) th += '<span class="np-th-row"><i></i><span></span><b style="background:' + esc(x.color || '#9ca0a8') + (r % 2 ? '55' : '99') + '"></b></span>';
    });
    th += '</span>';
    return '<div class="np-card"><button class="np-cmain" data-act="pt-pick"' + d + '>' + th +
      '<span class="np-cname">' + esc(x.icon || '') + ' ' + esc(x.name) + '</span><span class="np-cdesc">' + esc(x.desc || '') + '</span>' +
      '<span class="np-cfoot">' + esc(ptCounts(x)) + (!x.builtin && by ? ' · ' + esc(by.name) : x.builtin ? ' · Orbit' : '') + '</span></button>' +
      (S.ptCanEdit(x) ? '<span class="pt-acts">' +
        '<button class="btn btn-sm btn-ghost" data-act="pt-rename"' + d + ' title="' + esc(L('เปลี่ยนชื่อ')) + '" aria-label="' + esc(L('เปลี่ยนชื่อ')) + '">' + I('pencil', 12) + '</button>' +
        '<button class="btn btn-sm btn-ghost" data-act="pt-share"' + d + ' title="' + esc(L('ใครใช้หรือแก้เทมเพลตนี้ได้')) + '" aria-label="' + esc(L('ใครใช้หรือแก้เทมเพลตนี้ได้')) + '">' + I('users', 12) + '</button>' +
        '<button class="btn btn-sm btn-ghost btn-danger" data-act="pt-del"' + d + ' title="' + esc(L('ลบ')) + '" aria-label="' + esc(L('ลบ')) + '">' + I('trash', 12) + '</button></span>' : '') +
      '</div>';
  }

  /** หน้าเทมเพลต: ซ้าย = ข้อมูล ช่องกรอก และ "ใช้เทมเพลต" · ขวา = ตัวอย่างเซกชัน/งาน/ฟิลด์ (id ช่องเดิมของ ptUseModal) */
  function npTplHtml(n, x) {
    var d = x.data || {}, by = S.user(x.by);
    var h = '<div class="np-top np-top-back"><button class="as-link np-back" data-act="np-step" data-v="gallery">' + I('arrowLeft', 14) + ' ' + L('กลับไปที่เทมเพลต') + '</button>' +
      '<button class="ab-ic" data-act="close-modal" title="' + esc(L('ปิด')) + '" aria-label="' + esc(L('ปิด')) + '">' + I('close', 16) + '</button></div>';
    h += '<div class="np-split"><div class="np-left">';
    h += '<div class="np-by">' + (x.builtin ? I('star', 12) + ' ' + L('สร้างโดย Orbit') : by ? R.avatar(by, 'sm') + ' ' + esc(L('สร้างโดย {n}', { n: by.name })) : '') + '</div>';
    h += '<h2>' + esc(x.icon || '') + ' ' + esc(x.name) + '</h2>';
    if (x.desc) h += '<p class="np-desc">' + esc(x.desc) + '</p>';
    h += '<p class="np-meta">' + esc(ptCounts(x)) + ((d.fields || []).length ? ' · ' + esc(L('{n} ฟิลด์', { n: d.fields.length })) : '') + '</p>';
    h += '<div class="field"><label for="ptuName">' + L('ชื่อโปรเจกต์') + '</label><input id="ptuName" maxlength="120" value="' + esc(x.name) + '"></div>';
    /* UX ธ.ค. ข้อ 21 — ใช้ตัวเลือกวันที่ของ Orbit (พ.ศ. แบบเดียวกับทั้งแอป) แทนช่องวันที่ของเบราว์เซอร์ที่ขึ้น ค.ศ. 08/12/2026 */
    h += '<div class="field"><label for="ptuStartBtn">' + L('วันเริ่มโปรเจกต์ (วันของงานนับจากวันนี้)') + '</label>' + dateFieldHtml('ptuStart', S.today()) + '</div>';
    h += '<label class="chk"><input type="checkbox" id="ptuSkip"' + (x.skipWeekends ? ' checked' : '') + '> ' + L('ข้ามเสาร์-อาทิตย์ (นับเฉพาะวันทำงาน)') + '</label>';
    if ((d.roles || []).length) {
      h += '<label class="opt-lbl">' + L('มอบบทบาทให้คน') + '</label><div class="ptu-roles">';
      d.roles.forEach(function (r) {
        var def = r.user && S.user(r.user) && S.user(r.user).active !== false ? r.user : '';
        h += '<div class="flt-line"><span class="ptu-role">' + esc(r.name) + '</span><select class="opt-select" id="ptuRole-' + esc(r.k) + '" aria-label="' + esc(r.name) + '">' +
          '<option value="">' + L('ยังไม่มอบหมาย') + '</option>' + auUsers().map(function (u) {
            return '<option value="' + esc(u[0]) + '"' + (u[0] === def ? ' selected' : '') + '>' + esc(u[1]) + '</option>';
          }).join('') + '</select></div>';
      });
      h += '</div>';
    }
    h += '<div class="modal-acts np-acts"><button class="btn btn-primary" data-act="pt-use" data-id="' + esc(x.id) + '">' + L('ใช้เทมเพลต') + '</button></div>';
    h += '</div><div class="np-right">' + npPreview(x.icon, x.color, x.name, (d.sections || []).map(function (s) {
      return { name: s.name, tasks: (d.tasks || []).filter(function (t) { return t.sec === s.id; }).map(function (t) { return t.name; }) };
    }), true) + '</div></div>';
    return h;
  }

  /** ตัวอย่างโปรเจกต์ด้านขวา: ไอคอนสี + ชื่อ + แท็บมุมมอง + รายการตามเซกชัน (ไม่มีชื่องาน = แถบเทาแทน) */
  function npPreview(icon, color, name, secs, label) {
    var h = '<div class="np-prev">' + (label ? '<div class="np-prev-l">' + L('ตัวอย่างโปรเจกต์') + '</div>' : '') +
      '<div class="np-ph">' + (label ? '<span class="np-pic" style="background:' + esc(color) + '">' + esc(icon || '') + '</span>'
        : '<button class="np-pic" data-act="np-color" style="background:' + esc(color) + '" title="' + esc(L('กดเพื่อเปลี่ยนสี')) + '" aria-label="' + esc(L('เปลี่ยนสีโปรเจกต์')) + '">' + esc(icon || '') + '</button>') +
      '<div><b class="np-pname' + (name ? '' : ' ph') + '">' + esc(name || L('ชื่อโปรเจกต์')) + '</b><div class="np-ptabs"><span class="on">' + L('รายการ') + '</span><span>' + L('บอร์ด') +
      '</span><span>' + L('แกนต์') + '</span><span>' + L('ปฏิทิน') + '</span></div></div></div>';
    (secs.length ? secs : [{ name: '', tasks: [] }]).slice(0, 6).forEach(function (s, si) {
      h += '<div class="np-psec">' + (s.name ? esc(s.name) : '<i></i>') + '</div>';
      var rows = s.tasks && s.tasks.length ? s.tasks.slice(0, 3) : [null, null, null].slice(0, si ? 2 : 3);
      rows.forEach(function (t, ri) {
        h += '<div class="np-prow"><span class="np-pchk">' + I('check', 10) + '</span>' + (t ? '<span class="np-pt">' + esc(t) + '</span>' : '<span class="np-pbar" style="width:' + (52 + (ri * 17 + si * 11) % 30) + '%"></span>') +
          '<span class="np-pav"></span><span class="np-pdate"></span><b style="background:' + esc(color) + (ri % 2 ? '55' : '99') + '"></b></div>';
      });
      if (s.tasks && s.tasks.length > 3) h += '<div class="np-pmore">' + L('อีก {n} งาน', { n: s.tasks.length - 3 }) + '</div>';
    });
    return h + '</div>';
  }

  /** โปรเจกต์ใหม่ (เปล่า) — ขั้น form: ชื่อ การเข้าถึง แชร์กับ · ขั้น secs: แก้ไขเซกชัน (แทน "ตั้งค่าด้วย Asana AI") */
  function npFormHtml(n) {
    var h = n.step === 'secs'
      ? '<div class="np-top np-top-back"><button class="as-link np-back" data-act="np-step" data-v="form">' + I('arrowLeft', 14) + ' ' + L('ย้อนกลับ', { _ctx: 'back' }) + '</button>' + npClose() + '</div>'
      : '<div class="np-top">' + npModes(n) + npClose() + '</div>';
    h += '<div class="np-split"><div class="np-left">';
    if (n.step === 'secs') {
      h += '<h2>' + L('แก้ไขเซกชัน') + '</h2><p class="np-desc">' + L('Orbit จะสร้างเซกชันเหล่านี้ในโปรเจกต์ เพิ่ม ลบ หรือเปลี่ยนชื่อเพื่อบอกว่าโปรเจกต์นี้ทำอะไร') + '</p>';
      h += '<label class="opt-lbl">' + L('เซกชัน') + '</label><div class="np-secs">';
      n.secs.forEach(function (s, i) {
        h += '<div class="np-secrow"><input class="opt-select" data-act="np-sec" data-i="' + i + '" maxlength="80" value="' + esc(s) + '" aria-label="' + esc(L('ชื่อเซกชันที่ {n}', { n: i + 1 })) + '">' +
          '<button class="ab-ic" data-act="np-sec-del" data-i="' + i + '" title="' + esc(L('ลบเซกชันนี้')) + '" aria-label="' + esc(L('ลบเซกชัน “{s}”', { s: s })) + '"' + (n.secs.length < 2 ? ' disabled' : '') + '>' + I('close', 14) + '</button></div>';
      });
      h += '</div>' + (n.secs.length < 30 ? '<button class="as-link np-addsec" data-act="np-sec-add">' + I('plus', 13) + ' ' + L('เพิ่มเซกชัน') + '</button>' : '');
      h += '<div class="modal-acts np-acts"><button class="btn btn-primary" data-act="create-project">' + (n.imp ? L('สร้างโปรเจกต์แล้วเลือกไฟล์') : L('สร้างโปรเจกต์')) + '</button></div>';
    } else {
      h += '<h2>' + (n.imp ? L('นำเข้าเป็นโปรเจกต์ใหม่') : L('โปรเจกต์ใหม่')) + '</h2>';
      if (n.imp) h += '<p class="np-desc">' + L('ตั้งชื่อโปรเจกต์ก่อน แล้วเลือกไฟล์ CSV หรือ Excel ที่จะนำงานเข้า') + '</p>';
      h += '<div class="field"><label for="pName">' + L('ชื่อโปรเจกต์') + '</label><input id="pName" data-act="np-name" maxlength="120" autocomplete="off" value="' + esc(n.name || '') + '"></div>';
      h += '<div class="field"><label for="pVis">' + L('การเข้าถึงโปรเจกต์') + '</label><select id="pVis" data-act="np-vis">' +
        '<option value="org"' + (n.vis !== 'private' ? ' selected' : '') + '>' + L('ทั้งองค์กร') + '</option>' +
        '<option value="private"' + (n.vis === 'private' ? ' selected' : '') + '>' + L('ส่วนตัว — เห็นเฉพาะคนที่เชิญ') + '</option></select></div>';
      var teams = S.teams();
      if (teams.length) {
        h += '<div class="field"><label for="pTeam">' + L('แชร์กับ (ไม่บังคับ)') + '</label><select id="pTeam" data-act="np-team"><option value="">' + L('ไม่แชร์ให้ทีม') + '</option>' +
          teams.map(function (t) {
            var cnt = (t.members || []).length;
            return '<option value="' + esc(t.id) + '"' + (n.team === t.id ? ' selected' : '') + '>' + esc(t.name) + (cnt ? ' · ' + esc(L('{n} คน', { n: cnt })) : '') + '</option>';
          }).join('') + '</select></div>';
      }
      var tm = n.team && teams.filter(function (t) { return t.id === n.team; })[0];
      h += '<p class="np-hint">' + I(n.vis === 'private' ? 'lock' : 'building', 13) + ' ' + esc(n.vis === 'private'
        ? (tm ? L('เห็นเฉพาะคนที่คุณเชิญ และสมาชิกทีม “{t}” ซึ่งแก้ไขงานได้', { t: tm.name }) : L('เห็นเฉพาะคนที่คุณเชิญ เชิญเพิ่มได้จากปุ่ม “แชร์” ของโปรเจกต์'))
        : (tm ? L('ทุกคนในองค์กรเห็นและเข้าร่วมได้ สมาชิกทีม “{t}” แก้ไขงานได้', { t: tm.name }) : L('ทุกคนในองค์กรเห็นและเข้าร่วมโปรเจกต์นี้ได้'))) + '</p>';
      h += '<div class="modal-acts np-acts"><button class="btn" data-act="np-step" data-v="secs">' + I('rows', 13) + ' ' + L('แก้ไขเซกชัน') + '</button>' +
        '<button class="btn btn-primary" data-act="create-project">' + L('ดำเนินการต่อ') + '</button></div>';
    }
    h += '</div><div class="np-right">' + npPreview('📁', n.color, n.name.trim(), n.step === 'secs' ? n.secs.map(function (s) { return { name: s, tasks: [] }; }) : [], false) + '</div></div>';
    return h;
  }

  /* ---------- adm-share A — หน้าต่าง "แชร์ {โปรเจกต์}" แบบ Asana ----------
   * เดิมสิทธิ์ของโปรเจกต์ซ่อนอยู่ในเมนู ⋯ (สองรายการแยกกัน: "ใครเข้าถึงโปรเจกต์นี้ได้" กับ "แชร์ให้ทีม…")
   * และโปรเจกต์ที่เปิดทั้งองค์กรไม่โชว์รายชื่อสมาชิกเลย ตอนนี้รวมเป็นหน้าต่างเดียว เปิดจากปุ่ม "แชร์" บนหัวโปรเจกต์
   *   1) เชิญ — ค้นหาคนได้หลายคน เลือกระดับ แล้วกด "เชิญ"
   *   2) สมาชิกของโปรเจกต์ — โชว์เสมอ (รวมโปรเจกต์ที่เปิดทั้งองค์กร) ระดับของแต่ละคน ถอดออก และทีมที่แชร์ให้
   *   3) การเข้าถึง — เปิดทั้งองค์กร/ส่วนตัว และแชร์ให้ทีม
   * โชว์เฉพาะปุ่มที่คนเปิดใช้ได้จริง (canAddMembers / แก้โครงสร้างได้ / ผู้ดูแลระบบสำหรับล็อก)
   * adm-share B — สิทธิ์ที่ให้เกินเพดานของบทบาท (ผู้ชมที่ได้ "แก้ไขได้") แสดงตามที่ใช้ได้จริง พร้อมคำอธิบาย */
  function accessText(info) {
    return info.capped ? L('{lvl} (จำกัดโดยบทบาท)', { lvl: L(accessLabel(info.effective)) }) : L(accessLabel(info.granted));
  }
  function cappedTip(u, info) {
    var p = { name: u.name, role: R.roleLabel(u.role), lvl: L(accessLabel(info.granted)) };
    return info.effective === 'view'
      ? L('บทบาทในองค์กรของ {name} คือ ‘{role}’ จึงแก้ไขไม่ได้ แม้จะให้สิทธิ์ ‘{lvl}’ ในโปรเจกต์ เปลี่ยนบทบาทได้ที่ จัดการองค์กร', p)
      : L('บทบาทในองค์กรของ {name} คือ ‘{role}’ จึงจัดการโปรเจกต์ไม่ได้ แม้จะให้สิทธิ์ ‘{lvl}’ ในโปรเจกต์ เปลี่ยนบทบาทได้ที่ จัดการองค์กร', p);
  }
  function shareSelOf(projectId) {
    var s = state.shareSel;
    if (!s || s.pid !== projectId) return [];
    return s.ids.filter(function (id) { var u = S.user(id); return u && u.active !== false; });
  }
  function projectAccessModal(projectId) {
    var p = S.project(projectId);
    if (!p) return '';
    var esc = R.esc, d = ' data-id="' + esc(projectId) + '"';
    var priv = p.visibility === 'private';
    var members = S.projectMembers(projectId).filter(function (m) { return !!S.user(m.userId); });
    /* ด่านเดียวกับ NEEDS 'members' และชั้นข้อมูล — ผู้ดูแลระบบ หรือผู้ดูแลโปรเจกต์ (ที่ไม่ได้ล็อกรายชื่อ) */
    var canManage = S.canAddMembers(projectId);
    var lockedByAdmin = p.locked && !S.isAdmin();
    var canEdit = canManage && !lockedByAdmin;
    var canTeam = S.canShareWithTeam(projectId);          // ด่านเดียวกับชั้นข้อมูล (admin ผ่านทีม = ผู้ดูแลระบบเท่านั้น)
    var rank = { view: 1, comment: 2, edit: 3, admin: 4 };
    var gcap = rank[S.accessGrantCap(projectId)] || 0;       // H2 — ให้ได้ไม่เกินสิทธิ์ของคนให้
    var shared = S.teamsOfProject(projectId);

    var h = '<div class="sh-modal"><h2>' + esc(L('แชร์ {p}', { p: p.name })) + '</h2>';

    /* ---- 1) เชิญ ---- */
    if (canEdit) {
      var sel = shareSelOf(projectId);
      var memberIds = {};
      members.forEach(function (m) { memberIds[m.userId] = true; });
      var cand = S.orgPeople().filter(function (u) {
        return u.active !== false && !memberIds[u.id] && sel.indexOf(u.id) < 0 && u.id !== S.db.currentUserId;
      });
      h += '<div class="sh-invite"><div class="sh-field"><div class="sh-box">';
      sel.forEach(function (id) {
        var u = S.user(id);
        h += '<span class="sh-chip">' + R.avatar(u, 'sm') + '<span>' + esc(u.name) + '</span>' +
          '<button data-act="share-unpick"' + d + ' data-user="' + esc(id) + '" title="' + esc(L('เอาออก')) + '" aria-label="' +
          esc(L('เอาออก')) + '">' + I('close', 11) + '</button></span>';
      });
      h += '<input id="shQ" class="sh-q" type="search" autocomplete="off" placeholder="' +
        esc(sel.length ? L('เพิ่มอีก…') : L('เชิญด้วยชื่อหรืออีเมล')) + '" aria-label="' + esc(L('เชิญด้วยชื่อหรืออีเมล')) + '"></div>';
      h += '<div class="sh-sugg" role="listbox">';
      if (!cand.length) h += '<div class="sh-none">' + esc(L('ทุกคนเป็นสมาชิกแล้ว')) + '</div>';
      cand.forEach(function (u) {
        var tag = u.role === 'guest' || u.role === 'viewer' ? '<span class="sh-role">' + esc(R.roleLabel(u.role)) + '</span>' : '';
        h += '<button class="sh-opt" data-act="share-pick"' + d + ' data-user="' + esc(u.id) + '" data-q="' +
          esc((u.name + ' ' + (u.email || '')).toLowerCase()) + '">' + R.avatar(u, 'sm') +
          '<span class="grow"><b>' + esc(u.name) + '</b><em>' + esc(u.email || '') + '</em></span>' + tag + '</button>';
      });
      h += '</div></div>';
      /* ระดับที่ทุกคนที่เลือกได้ไม่เกินเพดาน — สูงกว่านั้นปิดไว้ (B) */
      var top = 0, capped = [];
      sel.forEach(function (id) { top = Math.max(top, rank[S.accessCap(id)] || 0); });
      if (!sel.length) top = 4;
      top = Math.min(top, gcap);
      var lvl = (state.shareSel && state.shareSel.pid === projectId && state.shareSel.lvl) || 'edit';
      if ((rank[lvl] || 0) > top) lvl = (S.PROJECT_ACCESS.filter(function (a) { return rank[a.id] === top; })[0] || { id: 'view' }).id;
      sel.forEach(function (id) { if ((rank[S.accessCap(id)] || 0) < (rank[lvl] || 0)) capped.push(id); });
      h += '<div class="sh-inv-row"><select id="shLevel" class="sh-level" data-act="share-level"' + d + ' aria-label="' + esc(L('ให้สิทธิ์ระดับ')) + '">';
      S.PROJECT_ACCESS.forEach(function (a) {
        var off = (rank[a.id] || 0) > top, overMe = (rank[a.id] || 0) > gcap;
        h += '<option value="' + a.id + '"' + (a.id === lvl ? ' selected' : '') + (off ? ' disabled' : '') + '>' +
          esc(L(a.label)) + (off ? ' — ' + esc(overMe ? L('เกินสิทธิ์ของคุณ') : L('เกินบทบาทในองค์กร')) : '') + '</option>';
      });
      h += '</select><button class="btn btn-primary" data-act="share-invite"' + d + (sel.length ? '' : ' disabled') + '>' +
        esc(L('เชิญ')) + (sel.length > 1 ? ' (' + sel.length + ')' : '') + '</button></div>';
      /* แยกตามเพดานของแต่ละคน (บุคคลภายนอก = แก้ไขได้ ผู้ชม = ดูอย่างเดียว) — เดิมใช้เพดานของคนแรกกับทุกคน */
      var capBy = {}, capOrder = [];
      capped.forEach(function (id) {
        var c = S.accessCap(id);
        if (!capBy[c]) { capBy[c] = []; capOrder.push(c); }
        capBy[c].push(S.user(id).name);
      });
      capOrder.forEach(function (c) {
        h += '<p class="sh-note">' + I('alert', 13) + ' ' + esc(L('{names} จะได้ ‘{lvl}’ ตามบทบาทในองค์กร', {
          names: capBy[c].join(', '), lvl: L(accessLabel(c)) })) + '</p>';
      });
      h += '</div>';
    }

    /* ---- 2) สมาชิกของโปรเจกต์ (โชว์เสมอ) ---- */
    /* UX ธ.ค. ข้อ 12 — นับเจ้าของที่แสดงอยู่ด้วย (เดิมขึ้น "0 คน" ทั้งที่มีแถวเจ้าของให้เห็น) */
    var ownerU = p.owner && S.user(p.owner);
    var paN = members.length + (ownerU && !members.some(function (m) { return m.userId === ownerU.id; }) ? 1 : 0);
    h += '<div class="pa-head">' + esc(L('สมาชิกของโปรเจกต์')) + '<span>' + esc(L('{n} คน', { n: paN })) + '</span></div>';
    h += '<div class="pa-list">';
    if (!priv) {
      h += '<div class="pa-row sh-org"><span class="sh-ico">' + I('building', 15) + '</span><div class="grow"><b>' +
        esc(L('ทุกคนในองค์กร')) + '</b><em>' + esc(L('โปรเจกต์นี้เปิดให้ทั้งองค์กร พนักงานทุกคนเห็นและแก้ไขงานได้')) +
        '</em></div><span class="acc-pill static">' + esc(L(accessLabel('edit'))) + '</span></div>';
    }
    var owner = p.owner && S.user(p.owner);
    if (owner && !members.some(function (m) { return m.userId === owner.id; })) {
      var oa = S.projectAccess(projectId, owner.id);
      h += '<div class="pa-row">' + R.avatar(owner) + '<div class="grow"><b>' + esc(owner.name) +
        ' <span class="sh-tag">' + esc(L('เจ้าของ')) + '</span></b><em>' + esc(owner.email || '') + '</em></div>' +
        '<span class="acc-pill static">' + esc(oa ? L(accessLabel(oa)) : L('เข้าไม่ได้')) + '</span></div>';
    }
    if (!members.length && priv) h += '<div class="pa-empty">' + esc(L('ยังไม่มีสมาชิก ยังไม่มีใครเข้าโปรเจกต์นี้ได้')) + '</div>';
    members.forEach(function (m) {
      var u = S.user(m.userId), info = S.memberAccessInfo(projectId, m.userId);
      var tip = info.capped ? cappedTip(u, info) : '';
      h += '<div class="pa-row' + (u.active === false ? ' is-off' : '') + '">' + R.avatar(u) +
        '<div class="grow"><b>' + esc(u.name) + (p.owner === u.id ? ' <span class="sh-tag">' + esc(L('เจ้าของ')) + '</span>' : '') +
        (u.active === false ? ' <span class="sh-tag">' + esc(L('ปิดใช้งาน')) + '</span>' : '') + '</b>' +
        '<em>' + esc(u.email || '') + '</em></div>' +
        '<button class="acc-pill' + (info.capped ? ' capped' : '') + '"' + (tip ? ' title="' + esc(tip) + '"' : '') +
        (canEdit ? ' data-act="pick-access"' + d + ' data-user="' + esc(m.userId) + '"' : ' disabled') + '>' +
        (info.capped ? I('alert', 12) + ' ' : '') + esc(accessText(info)) + (canEdit ? ' ' + I('chevronDown', 12) : '') + '</button>' +
        (canEdit ? '<button class="icon-btn" data-act="drop-member"' + d + ' data-user="' + esc(m.userId) + '" title="' +
          esc(L('ถอดออกจากโปรเจกต์')) + '" aria-label="' + esc(L('ถอดออกจากโปรเจกต์')) + '">' + I('close', 14) + '</button>' : '') +
        '</div>';
    });
    shared.forEach(function (x) {
      var t = x.team;
      h += '<div class="pa-row"><span class="hproj-ic" style="background:' + esc(t.color) + '22">' + esc(t.icon) + '</span>' +
        '<div class="grow"><b>' + esc(t.name) + ' <span class="sh-tag">' + esc(L('ทีม')) + '</span></b><em>' +
        esc(L('{n} สมาชิก', { n: t.members.length })) + '</em></div>' +
        (canTeam && S.canShareWithTeam(projectId, x.access) ? optSelect('team-share-set', S.PROJECT_ACCESS.filter(function (a) {
            return a.id === x.access || S.canShareWithTeam(projectId, a.id);
          }).map(function (a) { return [a.id, L(a.label)]; }), x.access,
            ' data-p="' + esc(projectId) + '" data-t="' + esc(t.id) + '" data-re="share" aria-label="' + esc(L('สิทธิ์ของทีม')) + '"') +
          '<button class="icon-btn" data-act="share-team-drop"' + d + ' data-t="' + esc(t.id) + '" title="' + esc(L('เลิกแชร์ให้ทีม')) +
          '" aria-label="' + esc(L('เลิกแชร์ให้ทีม')) + '">' + I('close', 14) + '</button>'
          : '<span class="acc-pill static">' + esc(L(accessLabel(x.access))) + '</span>') + '</div>';
    });
    h += '</div>';
    if (lockedByAdmin) {
      h += '<div class="pa-note">' + I('shield', 14) + '<span>' +
        esc(L('โปรเจกต์นี้ถูกล็อก เฉพาะผู้ดูแลระบบเท่านั้นที่เพิ่มหรือถอดสมาชิกได้')) + '</span></div>';
    } else if (!canManage) {
      h += '<div class="pa-note">' + I('shield', 14) + '<span>' +
        esc(L('เฉพาะผู้ดูแลโปรเจกต์หรือผู้ดูแลระบบเท่านั้นที่เพิ่มหรือถอดสมาชิกได้')) + '</span></div>';
    }

    /* ---- 3) การเข้าถึง ---- */
    h += '<div class="pa-head">' + esc(L('การเข้าถึง')) + '</div><div class="pa-vis">';
    [['org', 'เปิดให้ทั้งองค์กร', 'พนักงานทุกคนเห็นและเข้าทำงานได้', 'users'],
     ['private', 'ส่วนตัว เห็นเฉพาะสมาชิก', 'ไม่ขึ้นในเมนูของคนอื่น และเปิดจากลิงก์ตรงก็ไม่ได้', 'shield']
    ].forEach(function (o) {
      var on = (o[0] === 'private') === priv;
      h += '<button class="pa-opt' + (on ? ' on' : '') + '"' +
        (canManage && !on ? ' data-act="set-visibility"' + d + ' data-v="' + o[0] + '"' : (on ? ' aria-pressed="true"' : ' disabled')) + '>' +
        I(o[3], 17) + '<span><b>' + esc(L(o[1])) + '</b><em>' + esc(L(o[2])) + '</em></span>' +
        (on ? I('check', 15) : '') + '</button>';
    });
    h += '</div>';
    /* ตรวจรอบ 2 D15 — บอกตรง ๆ ว่า "ส่วนตัว" คือซ่อนบนหน้าจอเท่านั้น (บังคับสิทธิ์จริงรอเซิร์ฟเวอร์ใน Phase 5) */
    if (priv) {
      h += '<p class="prj-note pa-priv-warn">' + I('alert', 13) + ' ' +
        esc(L('โปรเจกต์ปิดซ่อนจากหน้าจอของคนอื่นเท่านั้น ข้อมูลยังอยู่ในไฟล์ข้อมูลกลางที่ทุกคนในทีมดาวน์โหลด ห้ามใส่ข้อมูลลับ (เช่น วาระประชุมผู้บริหาร โปรเจกต์ NPD) จนกว่าจะย้ายไปเซิร์ฟเวอร์ที่บังคับสิทธิ์จริง')) + '</p>';
      if (S.isAdmin() || p.locked) {
        h += '<label class="pa-lock' + (p.locked ? ' on' : '') + '">' +
          '<input type="checkbox" data-act="toggle-lock"' + d + (p.locked ? ' checked' : '') + (S.isAdmin() ? '' : ' disabled') + '>' +
          '<span><b>' + esc(L('ล็อกรายชื่อสมาชิก')) + '</b><em>' +
          esc(L('สมาชิกเชิญคนเพิ่มเองไม่ได้ ต้องให้ผู้ดูแลระบบทำเท่านั้น')) + '</em></span></label>';
      }
    }
    if (canTeam) {
      var freeTeams = S.visibleTeams().filter(function (t) { return !shared.some(function (x) { return x.team.id === t.id; }); });
      h += '<div class="sh-team"><label class="opt-lbl" for="shTeam">' + esc(L('แชร์ให้ทีม')) + '</label>';
      if (!freeTeams.length) {
        h += '<p class="prj-note">' + esc(S.visibleTeams().length ? L('แชร์ให้ทุกทีมแล้ว') : L('ยังไม่มีทีม')) + '</p>';
      } else {
        h += '<div class="sh-inv-row"><select id="shTeam" class="sh-level">' + freeTeams.map(function (t) {
          return '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>';
        }).join('') + '</select><select id="shTeamLvl" class="sh-level" aria-label="' + esc(L('สิทธิ์ของทีม')) + '">' +
          S.PROJECT_ACCESS.filter(function (a) { return S.canShareWithTeam(projectId, a.id); }).map(function (a) {
            return '<option value="' + a.id + '"' + (a.id === 'edit' ? ' selected' : '') + '>' + esc(L(a.label)) + '</option>';
          }).join('') + '</select><button class="btn" data-act="share-team-add"' + d + '>' + esc(L('แชร์')) + '</button></div>';
        h += '<p class="prj-note">' + esc(L('สมาชิกของทีมได้สิทธิ์ตามที่เลือก บวกเพิ่มจากสิทธิ์ที่มีอยู่แล้ว (ใช้ระดับที่สูงที่สุด) โปรเจกต์ปิดก็เห็นได้ถ้าแชร์ให้ทีม')) + '</p>';
      }
      h += '</div>';
    }

    /* ---- แถบปุ่มติดล่าง ---- */
    h += '<div class="modal-acts sh-acts"><button class="btn btn-ghost" data-act="copy-project-link"' + d + '>' + I('link', 14) + ' ' +
      esc(L('คัดลอกลิงก์โปรเจกต์')) + '</button><span class="grow"></span>' +
      '<button class="btn btn-primary" data-act="close-modal">' + esc(L('เสร็จแล้ว', { _ctx: 'done' })) + '</button></div>';
    return h + '</div>';
  }

  function accessLabel(id) {
    var a = S.PROJECT_ACCESS.filter(function (x) { return x.id === id; })[0];
    return a ? a.label : id;
  }
  /* ---------- เมนูจัดการโปรเจกต์ ----------
   *
   * เป็นเมนูลอย ไม่ใช่หน้าต่างซ้อน เพราะเกินครึ่งของรายการเป็นทางผ่านไปหน้าอื่นอยู่แล้ว
   * ถ้าเปิดเป็นหน้าต่างจะต้องปิดสองชั้นทุกครั้งกว่าจะถึงของจริง
   */
  /** UX ธ.ค. ข้อ 14 — โปรเจกต์ประชุม = มีวันประชุมครั้งถัดไป หรือมีหน้าบันทึกประชุม (สร้างจากเทมเพลตประชุม/แม่แบบบันทึกประชุม) */
  function isMeetingProject(p) {
    if (!p) return false;
    if (p.nextMeeting) return true;
    return (p.pages || []).some(function (g) { return g && (g.meeting || g.icon === '🗓️'); });
  }

  function projectMenu(projectId) {
    var p = S.project(projectId);
    var d = ' data-id="' + R.esc(projectId) + '"';
    var h = '';
    function item(act, icon, label, extra) {
      return '<button data-act="' + act + '"' + d + (extra || '') + '>' +
        I(icon, 14) + '<span class="grow">' + label + '</span></button>';
    }
    /* UX ธ.ค. ข้อ 11 — เมนู ⋯ เดิมยาว ~35 รายการ จัดของที่ใช้นาน ๆ ครั้งเป็นเมนูย่อย (กดแล้วกางในเมนูเดิม ใช้แป้นพิมพ์ได้) */
    function sub(k, icon, label, body) {
      if (!body) return '';
      return '<button class="pm-sub" data-act="pm-sub" data-k="' + k + '" aria-expanded="false" aria-controls="pmsub-' + k + '">' +
        I(icon, 14) + '<span class="grow">' + label + '</span><span class="pm-caret" aria-hidden="true">' + I('chevronRight', 12) + '</span></button>' +
        '<div class="pm-sub-list" id="pmsub-' + k + '" role="group" aria-label="' + R.esc(label) + '" hidden>' + body + '</div>';
    }
    /* Sprint 1B — เมนูตามสิทธิ์ เดิมทุกคนเห็นครบ (ลบโปรเจกต์ นำเข้า CSV อัตโนมัติ คัดลอก…)
     * กดแล้วค่อยโดนปฏิเสธ คนที่แก้ไม่ได้เห็นแค่ของที่ใช้ได้จริง: ดูสิทธิ์ แจ้งเตือน ลิงก์ ส่งออก ฟอร์ม
     * ธ.ค. 2026 — ตัดรายการที่ซ้ำกับปุ่มอื่นออก: สถานะ (ป้ายสถานะบนหัว) · คัดลอกลิงก์ (ในหน้าต่างแชร์)
     * ฟิลด์/ฟิลด์ที่ต้องกรอก/เตือนงานนิ่ง/แจ้งเตือนของโปรเจกต์/อัตโนมัติ (แผงปรับแต่ง) · แชร์กับติดตามขึ้นเฉพาะจอแคบ
     * ที่ซ่อนปุ่มบนหัวโปรเจกต์ (class pm-m) */
    var canStruct = S.can('structure') && S.canInProject(projectId, 'edit');
    var canCreate = S.canCreateTask(projectId);
    var canAdm = S.canStructureProject(projectId);   /* Pre-pilot B — เจ้าของ/ผู้ดูแลโปรเจกต์/ผู้ดูแลระบบ */
    var canW = S.can('write') && S.canInProject(projectId, 'edit');
    if (canAdm) h += item('project-settings', 'settings', L('ตั้งค่าโปรเจกต์'));
    /* adm-share A — "ใครเข้าถึงโปรเจกต์นี้ได้" กับ "แชร์ให้ทีม…" รวมเป็นหน้าต่างแชร์เดียว (ปุ่ม "แชร์" บนหัวโปรเจกต์ก็เปิดอันเดียวกัน) */
    h += item('project-access', 'users', L('แชร์…'), ' class="pm-m"');
    /* Sprint 2B — ติดตาม/เลิกติดตามจากเมนูด้วย (จอแคบซ่อนปุ่มบนหัวโปรเจกต์ไว้ ไม่ให้เบียดชื่อกับสถานะ) */
    h += item('follow-toggle', 'bell', S.projFollowing(projectId) ? L('เลิกติดตามโปรเจกต์') : L('ติดตามโปรเจกต์'),
      ' data-kind="project" class="pm-m"');
    h += '<div class="pop-sep pm-m"></div>';
    /* ประชุม — เฉพาะโปรเจกต์ประชุม (UX ธ.ค. ข้อ 14) · เลื่อนงานเลยกำหนดใช้ได้ทุกโปรเจกต์ */
    var meet = '';
    if (canW && isMeetingProject(p)) {
      meet += item('carry-open', 'calendar', L('ยกงานที่ยังไม่เสร็จไปประชุมครั้งหน้า…'));
      meet += item('set-next-meeting', 'calendar', L('ตั้งวันประชุมครั้งถัดไป…'));
      if ((p.pages || []).length) meet += item('new-meeting-page', 'text', L('บันทึกประชุมครั้งใหม่'));
    }
    h += sub('meet', 'calendar', L('ประชุม'), meet);
    if (canW) h += item('slip-overdue', 'calendar', L('เลื่อนงานเลยกำหนดไปรอบถัดไป…'));
    if (feat('forms')) h += item('forms-open', 'note', L('ฟอร์ม'));          // ฟอร์มเปิดให้คนนอกส่งเรื่องเข้ามาได้โดยตั้งใจ
    var setup = '';
    if (canAdm) setup += item('project-look', 'pencil', L('ตั้งสีและไอคอน'));   // M2 รอบสอง — store ตรวจ canStructureProject
    if (canAdm && feat('taskTypes')) setup += item('types-open', 'diamond', L('ชนิดงานและสถานะ'));   // ซ่อนด้วยสวิตช์ taskTypes
    if (canStruct) {
      setup += item('manage-templates', 'star', L('เทมเพลตงาน'));
      setup += item('reset-cols', 'arrowLeft', L('คืนความกว้างคอลัมน์เดิม'));
    }
    h += sub('setup', 'settings', L('ฟิลด์ ชนิดงาน และการแสดงผล'), setup);
    var copy = '';
    if (canStruct) {
      copy += item('add-to-portfolio', 'star', L('เพิ่มเข้าพอร์ตโฟลิโอ'));
      if (S.canCreateProject()) copy += item('dup-project', 'copy', L('คัดลอกโปรเจกต์'));     // adm-share E
      copy += item('pt-save', 'star', L('บันทึกเป็นเทมเพลตโปรเจกต์…'));
    }
    h += sub('copy', 'copy', L('คัดลอกและเทมเพลต'), copy);
    var io = '';
    if (canAdm && canCreate) io += item('import-csv', 'archive', L('นำเข้างานจาก CSV / Excel'));
    if (canAdm && canCreate) io += item('import-asana', 'archive', L('นำเข้าจาก Asana'));
    io += item('export-csv', 'send', L('ส่งออกเป็น CSV'));
    io += item('export-xlsx', 'send', L('ส่งออกเป็น Excel (.xlsx)'));          // Sprint 4c
    if (feat('timesheets')) io += item('time-csv', 'send', L('ส่งออกเวลาที่บันทึก (CSV)'));          // 3c
    io += item('export-json', 'send', L('ส่งออกเป็น JSON'));
    io += item('export-ics', 'calendar', L('ดาวน์โหลดปฏิทิน .ics'));
    io += item('print-list', 'note', L('พิมพ์รายการงาน'));
    h += sub('io', 'send', canAdm && canCreate ? L('นำเข้า / ส่งออก') : L('ส่งออก / พิมพ์'), io);
    if (canCreate || canAdm || S.can('manage')) h += '<div class="pop-sep"></div>';
    if (canCreate) h += item('project-trash', 'trash', L('ถังขยะของโปรเจกต์นี้'));
    if (canAdm) {
      h += item('toggle-archive', p.archived ? 'arrowLeft' : 'archive',
        p.archived ? L('เอากลับจากคลัง') : L('เก็บโปรเจกต์เข้าคลัง'));
    }
    if (S.can('manage')) {                                // ลบโปรเจกต์ = ผู้ดูแลระบบ (ตาม NEEDS)
      h += '<button class="danger" data-act="delete-project"' + d + '>' +
        I('trash', 14) + '<span class="grow">' + L('ลบโปรเจกต์') + '</span></button>';
    }
    return h;
  }

  /* ---------- พอร์ตโฟลิโอ ---------- */

  function portfolioMenu(pfId) {
    var d = ' data-id="' + R.esc(pfId) + '"';
    function item(act, icon, label) {
      return '<button data-act="' + act + '"' + d + '>' + I(icon, 14) +
        '<span class="grow">' + label + '</span></button>';
    }
    var h = '', pcan = S.pfCan(), pff = S.portfolio(pfId);
    if (pcan) {
      h += item('pf-rename', 'pencil', L('เปลี่ยนชื่อ'));
      h += item('pf-desc', 'text', L('แก้คำอธิบาย'));
      h += item('pf-look', 'star', L('ตั้งสีและไอคอน'));
      h += item('pf-tpls', 'copy', L('เทมเพลตโปรเจกต์ของพอร์ต…'));
      h += '<div class="pop-sep"></div>';
      h += '<button data-act="pf-add" data-pf="' + R.esc(pfId) + '">' + I('plus', 14) +
        '<span class="grow">' + L('เพิ่มโปรเจกต์เข้าพอร์ต') + '</span></button>';
    }
    h += item('pf-status', 'flag', L('อัปเดตสถานะ'));
    /* Sprint 2B — ติดตามพอร์ตโฟลิโอ (จอแคบใช้ทางนี้แทนปุ่มบนหัว) */
    h += '<button data-act="follow-toggle" data-kind="portfolio"' + d + '>' + I('bell', 14) + '<span class="grow">' +
      (S.pfFollowing(pfId) ? L('เลิกติดตามพอร์ตโฟลิโอ') : L('ติดตามพอร์ตโฟลิโอ')) + '</span></button>';
    if (pcan) {
      h += '<div class="pop-sep"></div>';
      h += pff && pff.archived ? item('pf-restore', 'repeat', L('คืนค่าพอร์ตโฟลิโอ')) : item('pf-archive', 'archive', L('เก็บพอร์ตโฟลิโอ'));
      h += '<button class="danger" data-act="pf-delete"' + d + '>' + I('trash', 14) +
        '<span class="grow">' + L('ลบพอร์ตโฟลิโอ') + '</span></button>';
    }
    return h;
  }

  function portfolioStatusMenu(pfId) {
    var f = S.portfolio(pfId);
    var cur = f && f.status ? f.status.state : null;
    var h = '', sep = false;
    S.PROJECT_STATES.forEach(function (x) {
      if (x.done && !sep) { h += '<div class="pop-sep"></div>'; sep = true; }
      h += '<button class="st-opt' + (cur === x.id ? ' on' : '') +
        '" data-act="pf-pick-status" data-id="' + R.esc(pfId) + '" data-v="' + x.id + '">' +
        '<i style="background:' + x.color + '"></i>' +
        '<span class="grow" style="color:' + x.color + '">' + R.esc(L(x.label)) + '</span>' +
        (cur === x.id ? R.ICON.check : '') + '</button>';
    });
    if (cur) {
      h += '<div class="pop-sep"></div><button data-act="pf-clear-status" data-id="' +
        R.esc(pfId) + '">' + I('close', 14) + '<span class="grow">' + L('ล้างสถานะ') + '</span></button>';
    }
    return h;
  }

  function portfolioLookModal(pfId) {
    var f = S.portfolio(pfId);
    if (!f) return '';
    var h = '<h2>' + L('ตั้งสีและไอคอน') + '</h2>';
    h += '<div class="look-prev"><span class="look-ic" id="lookPrev" style="background:' +
      R.esc(f.color) + '22">' + R.esc(f.icon) + '</span><b>' + R.esc(f.name) + '</b></div>';
    h += '<label class="opt-lbl">' + L('สี') + '</label><div class="swatch-pick" id="pColors">';
    S.PALETTE.forEach(function (c) {
      h += '<button type="button" data-color="' + c + '" class="' + (c === f.color ? 'on' : '') +
        '" style="background:' + c + '"></button>';
    });
    h += '</div>';
    h += '<label class="opt-lbl">' + L('ไอคอน') + '</label><div class="icon-pick" id="pIcons">';
    PROJECT_ICONS.forEach(function (em) {
      h += '<button type="button" data-icon="' + R.esc(em) + '" class="' +
        (em === f.icon ? 'on' : '') + '">' + em + '</button>';
    });
    h += '</div>';
    h += '<div class="field" style="max-width:170px;margin-top:12px"><label>' +
      L('หรือพิมพ์อีโมจิเอง') + '</label><input id="pIcon" value="' + R.esc(f.icon) +
      '" maxlength="4"></div>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="save-pf-look" data-id="' + R.esc(pfId) +
      '">' + L('บันทึก') + '</button></div>';
    return h;
  }

  /** เลือกโปรเจกต์ใส่พอร์ตโฟลิโอ — เห็นเฉพาะโปรเจกต์ที่ตัวเองเข้าถึงได้ */
  function portfolioAddModal(pfId) {
    var f = S.portfolio(pfId);
    if (!f) return '';
    var all = S.visibleProjects();
    var h = '<h2>' + L('เพิ่มโปรเจกต์เข้า') + ' ' + R.esc(f.icon) + ' ' + R.esc(f.name) + '</h2>';
    var free = all.filter(function (p) { return f.projectIds.indexOf(p.id) < 0; });
    if (!free.length) {
      h += '<p class="prj-note">' + L('โปรเจกต์ที่คุณเข้าถึงได้ถูกใส่ไว้ในพอร์ตโฟลิโอนี้หมดแล้ว') + '</p>';
    } else {
      h += '<p class="prj-note">' + L('เลือกโปรเจกต์ที่จะรวมไว้ในภาพรวมนี้ กดได้หลายอันติดกัน') + '</p>';
      h += '<div class="pf-pick">';
      free.forEach(function (p) {
        var s = S.projectStats(p.id);
        h += '<label class="pf-pick-row">' +
          '<input type="checkbox" class="pf-cb" value="' + R.esc(p.id) + '">' +
          '<span class="hproj-ic" style="background:' + R.esc(p.color) + '22">' + R.esc(p.icon) + '</span>' +
          '<span class="grow"><b>' + R.esc(p.name) + '</b><em>' +
          L('{n} งาน · เสร็จ {p}%', { n: s.total, p: s.percent }) + '</em></span></label>';
      });
      h += '</div><div class="pf-multi-bar"><button class="btn btn-primary btn-sm" data-act="pf-pick-multi" data-pf="' + R.esc(pfId) + '">' +
        L('เพิ่มที่เลือก') + '</button></div>';
    }
    var inside = S.portfolioProjects(pfId);
    if (inside.length) {
      h += '<label class="opt-lbl">' + L('อยู่ในพอร์ตโฟลิโอแล้ว') + '</label><div class="pf-inside">';
      inside.forEach(function (p) {
        h += '<span class="chip">' + R.esc(p.icon) + ' ' + R.esc(p.name) +
          '<button data-act="pf-remove" data-pf="' + R.esc(pfId) + '" data-id="' + R.esc(p.id) +
          '" title="' + L('ถอดออก') + '">✕</button></span>';
      });
      h += '</div>';
    }
    /* 4a — พอร์ตโฟลิโอย่อย ซ้อนกันได้หลายชั้นแต่ห้ามวน (ตัวที่จะทำให้วนแสดงเป็นกดไม่ได้) */
    var others = S.portfolios().filter(function (x) { return x.id !== pfId && f.portfolioIds.indexOf(x.id) < 0; });
    h += '<label class="opt-lbl">' + L('พอร์ตโฟลิโอย่อย') + '</label>';
    if (!others.length) h += '<p class="prj-note">' + L('ไม่มีพอร์ตโฟลิโออื่นให้ใส่') + '</p>';
    else {
      h += '<div class="pf-pick pf-pick-sm">';
      others.forEach(function (x) {
        var ok = S.canNestPortfolio(pfId, x.id);
        h += '<button class="pf-pick-row' + (ok ? '' : ' off') + '" data-act="pf-nest" data-pf="' + R.esc(pfId) + '" data-id="' + R.esc(x.id) + '"' +
          (ok ? '' : ' title="' + R.esc(L('ใส่ไม่ได้ เพราะพอร์ตโฟลิโอนี้ครอบพอร์ตโฟลิโอปัจจุบันอยู่แล้ว (จะวนกัน)')) + '"') + '>' +
          '<span class="hproj-ic" style="background:' + R.esc(x.color) + '22">' + R.esc(x.icon) + '</span>' +
          '<span class="grow"><b>' + R.esc(x.name) + '</b><em>' + (ok ? L('{n} โปรเจกต์', { n: S.allProjectsUnder(x.id).length })
            : L('จะทำให้วนกัน')) + '</em></span>' + I(ok ? 'plus' : 'blocked', 15) + '</button>';
      });
      h += '</div>';
    }
    if (f.portfolioIds.length) {
      h += '<div class="pf-inside" style="margin-top:8px">';
      f.portfolioIds.map(S.portfolio).filter(Boolean).forEach(function (x) {
        h += '<span class="chip">' + R.esc(x.icon) + ' ' + R.esc(x.name) + '<button data-act="pf-unnest" data-pf="' + R.esc(pfId) +
          '" data-id="' + R.esc(x.id) + '" title="' + L('ถอดออก') + '">✕</button></span>';
      });
      h += '</div>';
    }
    h += '<div class="modal-acts"><button class="btn btn-primary" data-act="close-modal">' +
      L('เสร็จแล้ว', { _ctx: 'done' }) + '</button></div>';
    return h;
  }

  /** เปิดจากเมนูโปรเจกต์ — ติ๊กว่าโปรเจกต์นี้อยู่ในพอร์ตโฟลิโอไหนบ้าง */
  function addProjectToPortfolioModal(projectId) {
    var p = S.project(projectId);
    if (!p) return '';
    var all = S.portfolios();
    var h = '<h2>' + L('พอร์ตโฟลิโอของ') + ' ' + R.esc(p.icon) + ' ' + R.esc(p.name) + '</h2>';
    if (!all.length) {
      h += '<p class="prj-note">' + L('ยังไม่มีพอร์ตโฟลิโอเลย สร้างจากแถบซ้ายได้ที่หัวข้อ “พอร์ตโฟลิโอ”') + '</p>';
    } else {
      h += '<div class="pf-pick">';
      all.forEach(function (f) {
        var on = f.projectIds.indexOf(projectId) >= 0;
        h += '<button class="pf-pick-row' + (on ? ' on' : '') + '" data-act="pf-toggle-project" data-pf="' +
          R.esc(f.id) + '" data-id="' + R.esc(projectId) + '">' +
          '<span class="hproj-ic" style="background:' + R.esc(f.color) + '22">' + R.esc(f.icon) + '</span>' +
          '<span class="grow"><b>' + R.esc(f.name) + '</b><em>' +
          L('{n} โปรเจกต์', { n: S.portfolioProjects(f.id).length }) + '</em></span>' +
          (on ? R.ICON.check : I('plus', 15)) + '</button>';
      });
      h += '</div>';
    }
    h += '<div class="modal-acts"><button class="btn btn-primary" data-act="close-modal">' +
      L('เสร็จแล้ว', { _ctx: 'done' }) + '</button></div>';
    return h;
  }

  /* ---------- ตั้งค่าโปรเจกต์ ---------- */

  var PRJ_TABS = [
    ['details',   'รายละเอียดโปรเจกต์'],
    ['deps',      'ลำดับก่อนหลัง'],
    ['scheduling', 'ตารางวันทำงาน']
  ];

  /* Sprint 1C — หน้าต่างคัดลอกโปรเจกต์
   * เดิมถามแค่ "เอางานไปด้วยไหม" แล้วตั้งชื่อเป็น "(สำเนา)" ให้เอง ต้องไปเปลี่ยนชื่อและไล่เลื่อนวันทีละงานทีหลัง
   * คนจัดประชุมประจำต้องการยกเฉพาะเรื่องที่ยังค้างไปประชุมครั้งหน้า จึงมีตัวเลือก "เฉพาะงานที่ยังไม่เสร็จ"
   * เลื่อนวัน = เลือกวันเริ่มใหม่ ทุกวันในสำเนาเลื่อนเท่ากันจากวันแรกสุดของโปรเจกต์เดิม */
  function dupProjectModal(pid) {
    var p = S.project(pid);
    var first = S.projectFirstDate(pid, false);
    var h = '<h2>' + L('คัดลอกโปรเจกต์') + '</h2>';
    h += '<div class="field"><label>' + L('ชื่อโปรเจกต์ใหม่') + '</label><input id="dupName" maxlength="200" value="' +
      R.esc(L('{name} (สำเนา)', { name: p.name })) + '"></div>';
    h += '<div class="dup-opts">';
    h += '<label class="chk"><input type="checkbox" id="dupTasks" data-act="dup-sync" checked><span>' + L('คัดลอกงานไปด้วย') +
      '<em>' + L('รวมงานย่อยทุกชั้น ลำดับก่อนหลัง วันเริ่ม/กำหนดส่ง และค่าฟิลด์ (งานที่เสร็จแล้วกลับเป็นยังไม่เสร็จ)') + '</em></span></label>';
    h += '<div class="dup-sub" id="dupTaskSub"><label class="chk"><input type="checkbox" id="dupOpen"><span>' +
      L('เฉพาะงานที่ยังไม่เสร็จ') + '<em>' + L('ยกเรื่องที่ยังค้างไปประชุมหรือรอบถัดไป') + '</em></span></label></div>';
    h += '<label class="chk"><input type="checkbox" id="dupShift" data-act="dup-sync"><span>' + L('เลื่อนวันทั้งหมด') +
      '<em>' + (first ? R.esc(L('วันแรกสุดของโปรเจกต์นี้คือ {d} จะถูกเลื่อนไปเป็นวันเริ่มใหม่ วันอื่นเลื่อนตามเท่ากัน', { d: R.fmtDate(first) }))
                      : L('โปรเจกต์นี้ยังไม่มีวันที่ วันเริ่มใหม่จะเป็นวันเริ่มของโปรเจกต์สำเนา')) + '</em></span></label>';
    h += '<div class="dup-sub off" id="dupShiftSub"><span>' + L('วันเริ่มใหม่') + '</span><input type="date" id="dupStart" value="' +
      S.today() + '"></div>';
    h += '</div>';
    h += '<p class="prj-note">' + L('คอลัมน์ ฟิลด์ มุมมองที่บันทึกไว้ คอลัมน์ที่เปิดอยู่ อัตโนมัติ ฟอร์ม และชนิดงานไปด้วยเสมอ ความเห็นและประวัติไม่ไปด้วย') + '</p>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="dup-project-go" data-id="' + R.esc(pid) + '">' + L('คัดลอก') + '</button></div>';
    return h;
  }
  /** เปิด/ปิดตัวเลือกย่อยตามช่องติ๊กของหน้าต่างคัดลอกโปรเจกต์ */
  function dupSync() {
    var t = document.getElementById('dupTasks'), s = document.getElementById('dupShift');
    var ts = document.getElementById('dupTaskSub'), ss = document.getElementById('dupShiftSub');
    if (ts && t) ts.classList.toggle('off', !t.checked);
    if (ss && s) ss.classList.toggle('off', !s.checked);
  }

  /* Sprint 1C — ร่างของแท็บ "รายละเอียดโปรเจกต์"
   * เดิมพิมพ์คำอธิบาย/กำหนดส่งแล้วสลับไปแท็บตารางวันทำงาน ปุ่มบันทึกหายไป กลับมาค่าที่พิมพ์ก็หายเงียบ ๆ
   * ตอนนี้สลับแท็บ = เก็บร่างไว้ในหน่วยความจำ (ไม่ลงข้อมูลจนกดบันทึก) แท็บอื่นมีแถบเตือนพร้อมปุ่มบันทึก
   * และปิดหน้าต่างทั้งที่ยังมีร่างค้าง จะถามก่อนทิ้ง */
  var psDraft = null;
  var PS_KEYS = ['name', 'owner', 'start', 'due', 'view', 'desc'];
  function psFromProject(p) {
    return { pid: p.id, name: p.name || '', owner: p.owner || '', start: p.startOn || '', due: p.dueOn || '',
             view: S.viewAlias(p.defaultView || 'list'), desc: p.description || '' };
  }
  function psValues(p) { return psDraft && psDraft.pid === p.id ? psDraft : psFromProject(p); }
  /** อ่านค่าจากช่องของแท็บรายละเอียด (ถ้าเปิดอยู่) เก็บเป็นร่าง */
  function psCapture() {
    var nm = document.getElementById('psName');
    if (!nm || !nm.dataset.pid || !$modal.contains(nm)) return;
    var v = function (id) { var e = document.getElementById(id); return e ? e.value : ''; };
    psDraft = { pid: nm.dataset.pid, name: nm.value, owner: v('psOwner'), start: v('psStart'), due: v('psDue'),
                view: v('psView'), desc: v('psDesc') };
  }
  function psDirty() {
    var p = psDraft && S.project(psDraft.pid);
    if (!p) return false;
    var o = psFromProject(p);
    return PS_KEYS.some(function (k) { return String(psDraft[k] || '').trim() !== String(o[k] || '').trim(); });
  }
  /** บันทึกร่าง คืน false ถ้าค่าไม่ผ่าน (ร่างยังอยู่) */
  function psSave(id) {
    psCapture();
    var p = S.project(id);
    if (!p) return false;
    var pd = psValues(p);
    if (pd.start && pd.due && pd.start > pd.due) { toast(L('วันเริ่มโปรเจกต์ต้องไม่หลังกำหนดส่ง')); return false; }
    S.updateProject(id, {
      name: String(pd.name).trim() || p.name,
      owner: pd.owner || null,
      startOn: pd.start || null,
      dueOn: pd.due || null,
      defaultView: pd.view || p.defaultView,
      description: String(pd.desc).trim()
    });
    psDraft = null;
    return true;
  }
  /** ปิดหน้าต่างตั้งค่าโปรเจกต์ทั้งที่มีร่างค้าง — ถามก่อน คืน true ถ้าถามแล้ว (ยังไม่ปิด) */
  function psGuardClose() {
    if (!$modal.querySelector('.prj-set')) return false;
    psCapture();
    if (!psDirty()) { psDraft = null; return false; }
    var gid = psDraft.pid;
    askChoice(L('ยังไม่ได้บันทึกรายละเอียดโปรเจกต์'), L('ค่าที่พิมพ์ไว้ในแท็บรายละเอียดโปรเจกต์ยังไม่ได้บันทึก'), [
      { label: L('บันทึก'), primary: true, run: function () {
        if (psSave(gid)) { renderAll(); toast(L('บันทึกการตั้งค่าแล้ว')); }
        else openModal(projectSettingsModal(gid, 'details'), true);
      } },
      { label: L('กลับไปแก้ต่อ'), run: function () { openModal(projectSettingsModal(gid, 'details'), true); } },
      { label: L('ทิ้งการแก้ไข'), run: function () { psDraft = null; } }
    ]);
    return true;
  }

  function projectSettingsModal(projectId, tab) {
    var p = S.project(projectId);
    if (!p) return '';
    tab = tab || 'details';
    var d = ' data-id="' + R.esc(projectId) + '"';
    var pv = psValues(p);           // Sprint 1C — ร่างที่ค้างจากการสลับแท็บ (ถ้ามี)

    var h = '<h2>' + L('ตั้งค่าโปรเจกต์') + '</h2>';
    h += '<div class="prj-set"><nav class="prj-tabs">';
    PRJ_TABS.forEach(function (t) {
      h += '<button class="' + (tab === t[0] ? 'on' : '') +
        '" data-act="project-settings"' + d + ' data-tab="' + t[0] + '">' + L(t[1]) + '</button>';
    });
    h += '</nav><div class="prj-pane">';
    /* Sprint 1C — มีร่างค้างจากแท็บรายละเอียด บอกไว้บนสุดของแท็บอื่น และบันทึกได้จากตรงนี้เลย */
    if (tab !== 'details' && psDraft && psDraft.pid === projectId && psDirty()) {
      h += '<div class="ps-draft">' + I('alert', 14) + '<span class="grow">' +
        L('มีรายละเอียดโปรเจกต์ที่แก้ไว้แต่ยังไม่ได้บันทึก') + '</span>' +
        '<button class="btn btn-sm" data-act="project-settings"' + d + ' data-tab="details">' + L('กลับไปดู') + '</button>' +
        '<button class="btn btn-sm btn-primary" data-act="save-project-details"' + d + '>' + L('บันทึก') + '</button></div>';
    }

    if (tab === 'details') {
      h += '<div class="prj-2col">';
      h += '<div class="field"><label>' + L('ชื่อโปรเจกต์') + '</label>' +
        '<input id="psName" data-pid="' + R.esc(projectId) + '" value="' + R.esc(pv.name) + '"></div>';
      h += '<div class="field"><label>' + L('เจ้าของโปรเจกต์') + '</label><select id="psOwner">' +
        '<option value="">' + L('ยังไม่ระบุ') + '</option>';
      S.orgPeople().forEach(function (u) {
        h += '<option value="' + R.esc(u.id) + '"' + (pv.owner === u.id ? ' selected' : '') +
          '>' + R.esc(u.name) + '</option>';
      });
      h += '</select></div>';
      /* Sprint 1C — วันเริ่มโปรเจกต์ (เดิมวันเริ่มที่เลือกตอนใช้เทมเพลตหายไปเลย ไม่มีที่ให้เห็น) */
      h += '<div class="field"><label>' + L('วันเริ่มโปรเจกต์') + '</label>' +
        '<input id="psStart" type="date" value="' + R.esc(pv.start) + '"></div>';
      h += '<div class="field"><label>' + L('กำหนดส่งของโปรเจกต์') + '</label>' +
        '<input id="psDue" type="date" value="' + R.esc(pv.due) + '"></div>';
      h += '<div class="field"><label>' + L('มุมมองที่เปิดเป็นค่าเริ่มต้น') + '</label><select id="psView">';
      S.PROJECT_VIEWS.filter(function (v) {
        return S.shownViews(projectId).indexOf(v.id) >= 0;
      }).forEach(function (v) {
        h += '<option value="' + v.id + '"' + (pv.view === v.id ? ' selected' : '') +
          '>' + R.esc(L(v.label)) + '</option>';
      });
      h += '</select></div>';
      h += '</div>';
      h += '<div class="field"><label>' + L('คำอธิบายโปรเจกต์') + '</label>' +
        '<textarea id="psDesc" rows="4" placeholder="' + L('โปรเจกต์นี้เกี่ยวกับอะไร') + '">' +
        R.esc(pv.desc) + '</textarea></div>';

      var st = S.projectStats(projectId);
      h += '<div class="prj-facts">' +
        '<span>' + L('งานทั้งหมด') + ' <b>' + st.total + '</b></span>' +
        '<span>' + L('เสร็จแล้ว') + ' <b>' + st.done + '</b></span>' +
        '<span>' + L('เลยกำหนด') + ' <b>' + st.overdue + '</b></span>' +
        '<span>' + L('สมาชิกโปรเจกต์') + ' <b>' + S.projectMembers(projectId).length + '</b></span>' +
        '</div>';
      h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
        '<button class="btn btn-primary" data-act="save-project-details"' + d + '>' + L('บันทึก') + '</button></div>';
    }

    if (tab === 'deps') {
      var cur = p.depShift || { mode: 'consume', scope: 'downstream' };
      h += '<h3 class="prj-h">' + L('การเลื่อนวันของงานที่พึ่งพากัน') + '</h3>';
      h += '<p class="prj-note">' +
        L('เลือกว่าเมื่อเลื่อนงานหนึ่ง งานที่ผูกลำดับไว้กับมันควรขยับตามอย่างไร') + '</p>';
      S.DEP_SHIFT.forEach(function (m) {
        h += '<label class="prj-radio' + (cur.mode === m.id ? ' on' : '') + '">' +
          '<input type="radio" name="depmode" value="' + m.id + '" data-act="set-depmode"' + d +
          (cur.mode === m.id ? ' checked' : '') + '>' +
          '<span><b>' + L(m.label) + '</b><em>' + L(m.desc) + '</em></span></label>';
        if (m.id === 'maintain' && cur.mode === 'maintain') {
          h += '<div class="prj-sub">' +
            '<label class="prj-radio' + (cur.scope === 'downstream' ? ' on' : '') + '">' +
            '<input type="radio" name="depscope" value="downstream" data-act="set-depscope"' + d +
            (cur.scope === 'downstream' ? ' checked' : '') + '>' +
            '<span>' + L('เฉพาะงานที่รออยู่ข้างหน้า') + '</span></label>' +
            '<label class="prj-radio' + (cur.scope === 'all' ? ' on' : '') + '">' +
            '<input type="radio" name="depscope" value="all" data-act="set-depscope"' + d +
            (cur.scope === 'all' ? ' checked' : '') + '>' +
            '<span>' + L('งานที่พึ่งพากันทั้งสองทาง') + '</span></label></div>';
        }
      });
      h += '<p class="prj-note">' +
        L('ทุกโหมดคงระยะเวลาของงานไว้เท่าเดิม คือเลื่อนทั้งช่วง ไม่ยืดไม่หด และไม่แตะงานที่ทำเสร็จแล้ว') +
        '</p>';
      h += '<div class="modal-acts"><button class="btn btn-primary" data-act="close-modal">' + L('ปิด') + '</button></div>';
    }

    if (tab === 'scheduling') {
      h += '<h3 class="prj-h">' + L('ตารางวันทำงาน') + '</h3>';
      h += '<p class="prj-note">' +
        L('กำหนดวันทำงานของโปรเจกต์ เวลาระบบเลื่อนวันให้อัตโนมัติจะได้ไม่ไปตกวันหยุด') + '</p>';
      h += '<div class="field" style="max-width:260px"><label>' + L('วันทำงาน') + '</label>' +
        '<select data-act="set-workdays"' + d + '>';
      S.WORK_DAYS.forEach(function (w) {
        h += '<option value="' + w.id + '"' + (p.workDays === w.id ? ' selected' : '') +
          '>' + L(w.label) + '</option>';
      });
      h += '</select></div>';
      if (p.workDays !== 'all') {
        var offList = S.tasksInProject(projectId).filter(function (x) {
          return x.task.dueOn && !S.isWorkday(x.task.dueOn, p.workDays);
        });
        var off = offList.length;
        var offNames = offList.slice(0, 4).map(function (x) { return '“' + R.esc(x.task.name) + '”'; }).join(', ') + (off > 4 ? ' …' : '');
        h += '<div class="prj-warn">' + I('alert', 15) + '<span>' +
          (off ? L('ตอนนี้มี {n} งานที่ครบกำหนดตรงวันหยุด: {t} ระบบไม่ย้ายให้เอง เพราะวันที่คนตั้งไว้เองต้องเคารพไว้ก่อน', { n: off, t: offNames })
               : L('ไม่มีงานไหนครบกำหนดตรงวันหยุด')) + '</span></div>';
      }
      h += '<div class="modal-acts"><button class="btn btn-primary" data-act="close-modal">' + L('ปิด') + '</button></div>';
    }

    h += '</div></div>';
    return h;
  }

  /* ---------- สีและไอคอนของโปรเจกต์ ---------- */

  var PROJECT_ICONS = (
    '📁 🚀 📅 ⚙️ 🎯 💡 🧪 🧴 🧼 🏭 📦 🛒 💰 📈 📊 📝 🗂 🔍 🎨 📷 ' +
    '🎬 📣 🤝 🏆 ⭐ ❤️ 🔧 🧭 🌏 🏢 🧾 ✅ ⏰ 🔔 🧩 🛠 🥇 🍃 💎 🔥'
  ).split(' ');

  function projectLookModal(projectId) {
    var p = S.project(projectId);
    if (!p) return '';
    var h = '<h2>' + L('ตั้งสีและไอคอน') + '</h2>';
    h += '<div class="look-prev"><span class="look-ic" id="lookPrev" style="background:' +
      R.esc(p.color) + '22">' + R.esc(p.icon) + '</span><b>' + R.esc(p.name) + '</b></div>';

    h += '<label class="opt-lbl">' + L('สี') + '</label><div class="swatch-pick" id="pColors">';
    S.PALETTE.forEach(function (c) {
      h += '<button type="button" data-color="' + c + '" class="' + (c === p.color ? 'on' : '') +
        '" style="background:' + c + '"></button>';
    });
    h += '</div>';

    h += '<label class="opt-lbl">' + L('ไอคอน') + '</label><div class="icon-pick" id="pIcons">';
    PROJECT_ICONS.forEach(function (em) {
      h += '<button type="button" data-icon="' + R.esc(em) + '" class="' +
        (em === p.icon ? 'on' : '') + '">' + em + '</button>';
    });
    h += '</div>';
    h += '<div class="field" style="max-width:170px;margin-top:12px"><label>' +
      L('หรือพิมพ์อีโมจิเอง') + '</label><input id="pIcon" value="' + R.esc(p.icon) +
      '" maxlength="4"></div>';

    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="save-project-look" data-id="' + R.esc(projectId) +
      '">' + L('บันทึก') + '</button></div>';
    return h;
  }

  /** " (รอ 2 · มีงานรอ 1)" ต่อท้ายเมนูลำดับก่อนหลัง — ว่างถ้ายังไม่มี */
  function depCountTxt(t) {
    var a = (t.dependsOn || []).length, b = S.blocking(t.id).length;
    if (!a && !b) return '';
    return ' <span class="menu-sub">' + R.esc([a ? L('รอ {n}', { n: a }) : '', b ? L('มีงานรอ {n}', { n: b }) : ''].filter(Boolean).join(' · ')) + '</span>';
  }
  /** จับเวลา / บันทึกเวลา / เวลาประมาณ ในเมนู ⋯ ของงาน (สิทธิ์เดียวกับปุ่มเดิมในส่วน "เวลา") */
  function timeMenuItems(t) {
    if (!feat('timesheets')) return '';          // ซ่อนด้วยสวิตช์ใน flags.json
    var q = R.esc(t.id), run = S.runningTimer(), mine = run && run.taskId === t.id;
    var canC = S.can('comment', t.id), canW = S.can('write', t.id);
    var act = S.timeRollup(t).ownAct;
    var h = '';
    if (mine) h += '<button class="btn" data-act="timer-stop" data-id="' + q + '">' + I('clock', 14) + ' ' + L('หยุดจับเวลา') + '</button>';
    else if (canC) h += '<button class="btn" data-act="timer-start" data-id="' + q + '">' + I('clock', 14) + ' ' + L('เริ่มจับเวลา') + '</button>';
    if (canC) {
      h += '<button class="btn" data-act="tt-add" data-id="' + q + '">' + I('plus', 14) + ' ' + L('บันทึกเวลา…') +
        (act ? ' <span class="menu-sub">' + R.esc(L('ใช้ไป {v}', { v: S.fmtMinutes(act) })) + '</span>' : '') + '</button>';
    }
    if (canW) {
      h += '<button class="btn" data-act="est-open" data-id="' + q + '">' + I('gauge', 14) + ' ' + L('เวลาประมาณ…') +
        (t.estimate ? ' <span class="menu-sub">' + R.esc(S.fmtMinutes(t.estimate)) + '</span>' : '') + '</button>';
    }
    return h;
  }

  /* UX ธ.ค. ข้อ 6 — เมนู ⋯ ของงานเป็นเมนูลอยที่ปุ่ม (เดิมหน้าต่างกลางจอ ปุ่มเรียงกัน ~20 ปุ่ม) แบ่งหมวดมีเส้นคั่น ใช้ลูกศรได้
   * คำสั่งครบเหมือนเดิม และใช้ด่านสิทธิ์เดียวกัน (แก้งานนี้ได้ไหม) — คนที่แสดงความเห็นได้/ดูอย่างเดียวเห็นเฉพาะสิ่งที่ทำได้จริง
   * (สร้างงานติดตามผลของตัวเอง คัดลอก คัดลอกลิงก์ รันอัตโนมัติ) เดิมเห็น "ลบงาน" และกดลบได้จริงด้วย
   * คืนรายการหมวด [{ label, items: [html ของปุ่ม] }] ให้ทั้งเมนูลอย (จอกว้าง) และหน้าต่าง (จอมือถือ) ใช้ชุดเดียวกัน */
  function taskMenuGroups(taskId) {
    var t = S.task(taskId);
    var q = R.esc(taskId);
    function item(act, icon, label, cls) {
      return '<button class="btn' + (cls ? ' ' + cls : '') + '" role="menuitem" data-act="' + act + '" data-id="' + q + '">' + I(icon, 14) +
        ' <span class="grow">' + label + '</span></button>';
    }
    var canW = S.can('write', taskId), canC = S.can('comment', taskId);
    var g1 = [
      item('followup', 'plus', L('สร้างงานติดตามผล') + ' <kbd>Shift+Tab+F</kbd>'),
      item('dup-task', 'copy', L('คัดลอกงาน…')),
      item('copy-link', 'link', L('คัดลอกลิงก์ของงานนี้')),
      (state.openTaskId === taskId ? item('task-share', 'userPlus', L('แชร์…')) : ''),
      /* ติดตาม/เลิกติดตาม — ย้ายจากปุ่มกระดิ่งบนหัวแผงมาไว้ในหน้าต่างผู้ร่วมงาน และยังอยู่ตรงนี้ด้วย */
      (canC ? item('toggle-follow', 'bell', t.followers.indexOf(S.db.currentUserId) >= 0 ? L('เลิกติดตาม') : L('ติดตามงานนี้')) : ''),
      /* จอมือถือหัวแผงเหลือแค่ ← ทำเสร็จ รูปผู้ร่วมงาน ⋯ — ถูกใจกับแชร์มาอยู่ในเมนูนี้ (จอใหญ่ก็ใช้ได้) */
      (canC && feat('taskExtras') ? item('toggle-like', 'thumbsUp', t.likes.indexOf(S.db.currentUserId) >= 0 ? L('เลิกถูกใจ') : L('ถูกใจ')) : ''),
      (S.isActive() ? item('rm-open', 'bell', L('เตือนฉัน…')) : '')
    ];
    var g2 = [
      (canW ? item('task-tags', 'hash', L('แท็ก…')) : ''),
      /* Sprint 2A — ย้ายคอลัมน์ในโปรเจกต์/เซกชันในงานของฉันได้โดยไม่ต้องลาก (จอสัมผัส) — mobile.js */
      (global.OrbitMobile && global.OrbitMobile.canMoveSec(taskId) ? item('m2a-move-sec', 'grid', L('ย้ายไปเซกชัน…')) : ''),
      (!canW ? '' : t.parentId ? item('promote-task', 'arrowUp', L('ย้ายออกเป็นงานหลัก')) : item('make-subtask', 'subtask', L('แปลงเป็นงานย่อยของ…'))),
      /* ตัวเลือกชนิดงานในแผงซ่อนอยู่ (สวิตช์ taskTypes) — หมุดหมายสลับได้จากตรงนี้แบบ Asana ไม่ติดเป็นหมุดหมายถาวร */
      (canW && !feat('taskTypes') ? item('toggle-milestone', 'diamond', t.type === 'milestone' ? L('ทำเป็นงานธรรมดา') : L('ทำเป็นหมุดหมาย')) : ''),
      (canW && feat('taskExtras') ? item('merge-task', 'checkCircle', L('รวมเป็นงานซ้ำของ…')) : ''),
      (!t.parentId && canW && feat('taskExtras') && S.canCreateProject() ? item('to-project', 'grid', L('แปลงเป็นโปรเจกต์…')) : ''),
      (canW && S.can('structure') ? item('save-template', 'star', L('บันทึกเป็นเทมเพลต')) : '')   // NEEDS: structure — ไม่โชว์ปุ่มที่กดแล้วโดนปฏิเสธ
    ];
    /* ลำดับก่อนหลังและเวลา — สองส่วนนี้ไม่อยู่ในเนื้อแผงแล้ว (เจ้าของสั่ง ธ.ค. 2026) ทางเข้าอยู่ที่เมนูนี้แทน */
    var g3 = [item('dep-open', 'blocked', L('ลำดับก่อนหลัง…') + depCountTxt(t))]
      .concat(timeMenuItems(t).split('</button>').filter(Boolean).map(function (x) {
        return x.replace('<button class="btn"', '<button class="btn" role="menuitem"') + '</button>';
      }))
      .concat([(t.recur && canW ? item('stop-recur', 'repeat', L('หยุดทำซ้ำ')) : ''),
               (S.manualAutomationsFor(taskId).length ? item('auto-run-pick', 'bolt', L('รันอัตโนมัติ…')) : '')]);
    var g4 = [canW ? item('delete-task', 'trash', L('ลบงาน'), 'btn-danger danger') : ''];
    return [{ label: L('งานนี้'), items: g1 }, { label: L('จัดระเบียบ'), items: g2 },
            { label: feat('timesheets') ? L('ลำดับ เวลา และอัตโนมัติ') : L('ลำดับและอัตโนมัติ'), items: g3 }, { label: '', items: g4 }]
      .map(function (g) { return { label: g.label, items: g.items.filter(Boolean) }; })
      .filter(function (g) { return g.items.length; });
  }

  function taskMenuModal(taskId) {
    var t = S.task(taskId);
    var h = '<h2>' + R.esc(t.name) + '</h2><div class="task-menu" role="menu" aria-label="' + R.esc(L('เมนูงาน')) + '">';
    taskMenuGroups(taskId).forEach(function (g, i) {
      if (i) h += '<div class="pop-sep" role="separator"></div>';
      if (g.label) h += '<div class="tm-h">' + R.esc(g.label) + '</div>';
      h += g.items.join('');
    });
    h += '</div><div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    return h;
  }

  /** เปิดเมนู ⋯ ของงานเป็นเมนูลอยที่ปุ่มที่กด (จอมือถือ/ไม่มีปุ่มให้ยึด ใช้หน้าต่างเหมือนเดิม) */
  function openTaskMenu(anchor, taskId) {
    if (!S.task(taskId)) return;
    var ar = anchor && document.body.contains(anchor) ? anchor.getBoundingClientRect() : null;
    if (global.innerWidth <= 600 || !ar || !ar.width) { openModal(taskMenuModal(taskId)); return; }
    /* ชื่องานบนหัวเมนูเป็นแค่ภาพ (ในเมนูมีได้แค่รายการ/กลุ่ม/เส้นคั่น) — ชื่อเมนูที่โปรแกรมอ่านหน้าจออ่านมีชื่องานอยู่แล้ว */
    var h = '<div class="tm-title" aria-hidden="true">' + R.esc(S.task(taskId).name) + '</div>';
    taskMenuGroups(taskId).forEach(function (g, i) {
      if (i) h += '<div class="pop-sep" role="separator"></div>';
      if (g.label) h += '<div class="tm-h" aria-hidden="true">' + R.esc(g.label) + '</div>';
      h += '<div role="group"' + (g.label ? ' aria-label="' + R.esc(g.label) + '"' : '') + '>' + g.items.join('') + '</div>';
    });
    /* ปุ่ม ⋯ บอกว่าเปิดเมนู (aria-haspopup) — aria-expanded และคืนโฟกัสเมื่อปิดมาจาก openPop/closePops (การเข้าถึง) */
    if (anchor.setAttribute) anchor.setAttribute('aria-haspopup', 'menu');
    var pop = openPop(anchor, h);
    if (!pop) return;                                   // กดปุ่มเดิมซ้ำ = ปิดเมนู
    pop.classList.add('task-menu-pop');
    pop.setAttribute('role', 'menu');
    pop.setAttribute('aria-label', L('เมนูงาน') + ': ' + S.task(taskId).name);
    keepInView(pop, ar);
    var items = function () { return Array.prototype.slice.call(pop.querySelectorAll('[role="menuitem"]')); };
    /* กดคำสั่ง = ปิดเมนูก่อน แล้วตัวจัดการเดิมทำงานต่อ (หลายคำสั่งเปิดหน้าต่าง/เมนูลอยอีกอันที่ปุ่ม ⋯ เดิม) */
    pop.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-act]') : null;
      if (!b || !pop.contains(b)) return;
      closePops();
      setTimeout(function () {
        var busy = document.querySelector('.pop') || ($mdBack && $mdBack.classList.contains('open'));
        if (!busy && document.body.contains(anchor) && (!document.activeElement || document.activeElement === document.body)) anchor.focus();
      }, 0);
    }, true);
    pop.addEventListener('keydown', function (ev) {
      var list = items(), i = list.indexOf(document.activeElement);
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault(); ev.stopPropagation();
        var n = ev.key === 'ArrowDown' ? (i + 1) % list.length : (i - 1 + list.length) % list.length;
        if (list[n]) list[n].focus();
      } else if (ev.key === 'Home' || ev.key === 'End') {
        ev.preventDefault(); ev.stopPropagation();
        var e2 = ev.key === 'Home' ? list[0] : list[list.length - 1];
        if (e2) e2.focus();
      } else if (ev.key === 'Escape') {
        ev.preventDefault(); ev.stopPropagation();
        closePops();
        if (document.body.contains(anchor)) anchor.focus();
      } else if (ev.key === 'Tab') {
        closePops();
        if (document.body.contains(anchor)) anchor.focus();
      } else if (ev.key !== 'Enter' && ev.key !== ' ') ev.stopPropagation();   // ไม่ให้ตัวอักษรหลุดไปเป็นคีย์ลัดของรายการ
    });
    var first = items()[0];
    if (first) first.focus();
  }

  /* ---- คัดลอกงานแบบเลือกได้ว่าจะเอาอะไรไปบ้าง ----
   * ค่าเริ่มต้นติ๊กไว้ทุกช่อง ยกเว้นลำดับก่อนหลัง เพราะสำเนาที่รองานเดิมอยู่มักไม่ใช่สิ่งที่ตั้งใจ */
  var DUP_LABELS = {
    assignee: 'ผู้รับผิดชอบ', notes: 'รายละเอียด', subtasks: 'งานย่อย', attachments: 'ไฟล์แนบ',
    tags: 'แท็ก', followers: 'ผู้ติดตาม', projects: 'โปรเจกต์', deps: 'ลำดับก่อนหลัง',
    dates: 'วันเริ่ม กำหนดส่ง และการทำซ้ำ', fields: 'ค่าในฟิลด์'
  };
  function dupModal(taskId) {
    var t = S.task(taskId);
    var h = '<h2>' + L('คัดลอกงาน') + '</h2>';
    h += '<div class="field"><label>' + L('ชื่องาน') + '</label><input id="dupName" value="' +
      R.esc(t.name + ' ' + L('(สำเนา)')) + '"></div>';
    h += '<label class="opt-lbl">' + L('เอาอะไรไปด้วย') + '</label><div class="dup-grid">';
    S.DUP_KEYS.forEach(function (k) {
      var on = k !== 'deps';
      h += '<label class="chk"><input type="checkbox" class="dup-opt" data-k="' + k + '"' +
        (on ? ' checked' : '') + '> ' + R.esc(L(DUP_LABELS[k])) + '</label>';
    });
    h += '</div>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-dup" data-id="' + R.esc(taskId) + '">' +
      L('สร้างสำเนา') + '</button></div>';
    return h;
  }

  /* ---- งานติดตามผล ---- */
  function followUpModal(taskId) {
    var t = S.task(taskId);
    return '<h2>' + L('สร้างงานติดตามผล') + '</h2>' +
      '<p class="prj-note">' + L('มอบหมายให้คุณ อยู่โปรเจกต์และเซกชันเดียวกับงานเดิม และลิงก์กลับไปที่งานเดิมในรายละเอียด') + '</p>' +
      '<div class="field"><label>' + L('ชื่องาน') + '</label><input id="fuName" value="' +
      R.esc(L('ติดตาม:') + ' ' + t.name) + '"></div>' +
      '<div class="field"><label>' + L('กำหนดส่ง') + '</label><input id="fuDue" type="date" value="' +
      R.esc(S.addDays(S.today(), 7)) + '"></div>' +
      '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-followup" data-id="' + R.esc(taskId) + '">' +
      L('สร้างงาน') + '</button></div>';
  }

  /* ---------- 2a: ตัวช่วยของงานของฉัน กล่องแจ้งเตือน และปฏิทิน ---------- */

  /** ตัวเลือกปัจจุบันของกล่องแจ้งเตือน ส่งให้ S.inboxList */
  function inboxOpts() {
    var f = state.inbox.f || {};
    return { tab: state.inbox.tab, from: f.from, project: f.project, mention: f.mention,
             toMe: f.toMe, byMe: f.byMe, unread: f.unread, snoozed: !!state.inbox.snoozed,   // Sprint 2B
             sort: S.personalOf().inbox.sort === 'relevance' ? 'relevance' : 'new' };
  }

  /** ชื่อของเซกชัน "เพิ่งได้รับมอบหมาย" ตามที่เจ้าตัวตั้งไว้ */
  function recentLabel() {
    var s = S.mtSection(S.MT_RECENT);
    return s && s.name ? L(s.name) : L('เพิ่งได้รับมอบหมาย');
  }

  function popCheck(on) { return '<span class="pop-check">' + (on ? I('check', 13) : '') + '</span>'; }

  /** แผงตัวกรองกล่องแจ้งเตือน — ติ๊กได้หลายอย่างโดยแผงไม่ปิด */
  function inboxFilterPop() {
    var f = state.inbox.f || {};
    var h = '<div class="pop-note strong">' + R.esc(L('แสดงเฉพาะ')) + '</div>';
    R.INBOX_FLAGS.forEach(function (x) {
      h += '<button data-act="inbox-f" data-k="' + x[0] + '"' + (f[x[0]] ? ' class="on"' : '') + '>' +
        popCheck(f[x[0]]) + '<span class="grow">' + R.esc(L(x[1])) + '</span></button>';
    });
    var people = S.inboxPeople();
    if (people.length) {
      h += '<div class="pop-sep"></div><div class="pop-note strong">' + R.esc(L('จากใคร')) + '</div>';
      people.forEach(function (u) {
        h += '<button data-act="inbox-f" data-k="from" data-v="' + R.esc(u.id) + '"' +
          (f.from === u.id ? ' class="on"' : '') + '>' + popCheck(f.from === u.id) + R.avatar(u, 'sm') +
          '<span class="grow">' + R.esc(u.name) + '</span></button>';
      });
    }
    var projs = S.visibleProjects();
    if (projs.length) {
      h += '<div class="pop-sep"></div><div class="pop-note strong">' + R.esc(L('โปรเจกต์')) + '</div>';
      projs.forEach(function (p) {
        h += '<button data-act="inbox-f" data-k="project" data-v="' + R.esc(p.id) + '"' +
          (f.project === p.id ? ' class="on"' : '') + '>' + popCheck(f.project === p.id) +
          '<span class="swatch" style="background:' + R.esc(p.color) + '"></span>' +
          '<span class="grow">' + R.esc(p.name) + '</span></button>';
      });
    }
    return h;
  }

  /** แผงตัวกรอง / เรียง / จัดกลุ่มของงานของฉัน */
  function mtPop(kind) {
    var v = S.personalOf().mt.view;
    var h = '';
    function opt(k, val, label, extra) {
      var on = String(v[k]) === String(val);
      return '<button data-act="mt-set" data-k="' + k + '" data-v="' + R.esc(val) + '"' + ' class="tb-opt' + (on ? ' on' : '') + '"' + '>' +
        popCheck(on) + (extra || '') + '<span class="grow">' + R.esc(label) + '</span></button>';
    }
    if (kind === 'filter') {
      h += '<div class="pop-note strong">' + R.esc(L('สถานะงาน')) + '</div>';
      h += opt('show', 'open', L('งานที่ยังไม่เสร็จ')) + opt('show', 'done', L('งานที่เสร็จแล้ว')) +
        opt('show', 'all', L('งานทั้งหมด', { _ctx: 'filter' }));
      /* Sprint 2B — งานขออนุมัติที่รอฉันตัดสิน (กดซ้ำเพื่อเอาออก) */
      if (feat('approvals')) {
        var nApv = S.approvalsWaiting().length;
        h += '<div class="pop-sep"></div><div class="pop-note strong">' + R.esc(L('การอนุมัติ')) + '</div>';
        h += opt('appr', '1', L('รออนุมัติจากฉัน') + (nApv ? ' (' + nApv + ')' : ''));
      }
      h += '<div class="pop-sep"></div><div class="pop-note strong">' + R.esc(L('กำหนดส่ง')) + '</div>';
      S.DUE_FILTERS.forEach(function (d) { h += opt('due', d.id, L(d.label)); });
      h += '<div class="pop-sep"></div><div class="pop-note strong">' + R.esc(L('โปรเจกต์')) + '</div>';
      h += opt('project', '', L('ทุกโปรเจกต์')) + opt('project', '__private', L('งานส่วนตัว (ไม่อยู่ในโปรเจกต์)'), I('lock', 13));
      S.visibleProjects().forEach(function (p) {
        h += opt('project', p.id, p.name, '<span class="swatch" style="background:' + R.esc(p.color) + '"></span>');
      });
    } else if (kind === 'sort') {
      S.SORTS.forEach(function (s) {
        if (S.MT_SORTS.indexOf(s.id) < 0) return;
        var on = v.sort === s.id;
        h += '<button data-act="mt-set" data-k="sort" data-v="' + s.id + '"' + (on ? ' class="on"' : '') + '>' +
          popCheck(on) + '<span class="grow">' + R.esc(L(s.label)) + '</span>' +
          (on && s.id !== 'manual' ? I(v.dir === 'desc' ? 'arrowDown' : 'arrowUp', 13) : '') + '</button>';
      });
      h += '<div class="pop-note">' + R.esc(L('กดซ้ำเพื่อสลับมากไปน้อย · เรียงอยู่จะลากจัดลำดับในเซกชันไม่ได้')) + '</div>';
    } else {
      S.MT_GROUPS.forEach(function (g) { h += opt('group', g.id, L(g.label)); });
      h += '<div class="pop-note">' + R.esc(L('จัดกลุ่มตามวันครบกำหนด = มุมมองงานของฉันแบบเดิม')) + '</div>';
    }
    return h;
  }

  /** การ์ดว่างสำหรับพิมพ์งานใหม่บนบอร์ดงานของฉัน — หน้าตาเหมือนการ์ดงานแบบ Asana
   *  วงติ๊ก + ช่องชื่อ · แถวล่างมีปุ่มปฏิทินวงประ (ใส่กำหนดส่งก่อนกด Enter ได้ — box.mtDue)
   *  onLeave = โฟกัสออกจากการ์ดจริง ๆ (ไม่นับตอนเปิดปฏิทินเลือกวัน) */
  function mtNewCard(input, extra, onLeave) {
    var box = document.createElement('div');
    box.className = 'card mt-new-card' + (extra ? ' ' + extra : '');
    var top = document.createElement('div');
    top.className = 'top';
    top.innerHTML = '<span class="check" aria-hidden="true"><span>' + R.ICON.check + '</span></span>';
    top.appendChild(input);
    box.appendChild(top);
    var foot = document.createElement('div');
    foot.className = 'mt-new-foot';
    foot.innerHTML = '<button type="button" class="mt-new-due" data-act="mt-new-due" title="' + esc(L('ใส่กำหนดส่ง')) +
      '" aria-label="' + esc(L('ใส่กำหนดส่ง')) + '">' + I('calendar', 14) + '<span class="mt-new-due-t"></span></button>';
    box.appendChild(foot);
    var dueBtn = foot.firstChild;
    box.mtDue = '';
    box.mtSetDue = function (d) {
      box.mtDue = d || '';
      dueBtn.querySelector('.mt-new-due-t').textContent = d ? R.fmtDate(d) : '';
      dueBtn.classList.toggle('on', !!d);
      dueBtn.setAttribute('aria-label', d ? L('กำหนดส่ง {d}', { d: R.fmtDate(d) }) : L('ใส่กำหนดส่ง'));
    };
    box.mtPickDue = function () {
      openDatePicker(dueBtn, {
        range: false,
        read: function () { return { start: '', due: box.mtDue }; },
        apply: function (v) {
          if (v && Object.prototype.hasOwnProperty.call(v, 'due')) box.mtSetDue(v.due);
          setTimeout(function () { if (box.isConnected && !document.querySelector('.dp-pop')) input.focus(); }, 0);
        }
      });
    };
    /* คลิกที่ว่างในการ์ด = โฟกัสช่องพิมพ์ · กดปุ่มปฏิทินไม่ทำให้ช่องหลุดโฟกัส (การ์ดไม่ปิด) */
    box.addEventListener('mousedown', function (e) {
      if (e.target === input) return;
      e.preventDefault();
      if (!dueBtn.contains(e.target)) input.focus();
    });
    box.addEventListener('focusout', function (e) {
      var to = e.relatedTarget;
      if (to && (box.contains(to) || (to.closest && to.closest('.pop')))) return;
      setTimeout(function () {
        if (!box.isConnected || document.querySelector('.dp-pop')) return;
        var ae = document.activeElement;
        if (ae && (box.contains(ae) || (ae.closest && ae.closest('.pop')))) return;
        if (onLeave) onLeave();
      }, 0);
    });
    return box;
  }

  /** เปิดการ์ดว่างคืนหลังหน้าวาดใหม่ — ข้อความ เคอร์เซอร์ และวันที่ที่เลือกไว้อยู่ครบ */
  function restoreMtNewCard(k) {
    var sel = k.top ? '[data-act="mt-col-add"]' : '.mt-board [data-act="mt-add"]';
    var btn = null;
    Array.prototype.some.call($view.querySelectorAll(sel), function (b) {
      if (b.getAttribute('data-section') === k.sec) { btn = b; return true; }
      return false;
    });
    if (!btn) return;
    if (k.top) mtInlineAddTop(btn, k.sec); else mtInlineAdd(btn, k.sec);
    var c = $view.querySelector('.mt-new-card');
    var i = c && c.querySelector('input');
    if (!i) return;
    i.value = k.v;
    if (k.due && c.mtSetDue) c.mtSetDue(k.due);
    try { i.setSelectionRange(k.a, k.b); } catch (e) { /* ช่องเปลี่ยนชนิด */ }
  }

  /** + บนหัวคอลัมน์บอร์ดงานของฉัน — การ์ดว่างบนสุดของคอลัมน์ (แบบ inlineAddTop ของโปรเจกต์)
   *  Enter = สร้างแล้วการ์ดเปิดค้างให้พิมพ์ต่อ · งานถัดไปต่อใต้งานที่เพิ่งสร้าง · Esc/ช่องว่าง = ปิด */
  function mtInlineAddTop(btn, secId) {
    var col = btn.closest('.col');
    var host = col && col.querySelector(':scope > .col-body');
    if (!host) return;
    var old = host.querySelector(':scope > .top-add');
    if (old) { var oi = old.querySelector('input'); if (oi) oi.focus(); return; }
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'inp inline-add-input';
    input.dataset.mtsec = secId;
    input.dataset.mttop = '1';
    input.placeholder = L('ชื่องาน แล้วกด Enter');
    input.setAttribute('aria-label', L('ชื่องานใหม่'));
    var closed = false;
    function close() { if (closed) return; closed = true; box.remove(); state.mtTopLast = null; }
    var box = mtNewCard(input, 'top-add', function () { if (!input.value.trim()) close(); });
    host.insertBefore(box, host.firstChild);
    host.scrollTop = 0;
    input.focus();
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        var v = input.value.trim();
        if (!v) { close(); if (btn.isConnected) btn.focus(); return; }
        input.value = '';
        var last = state.mtTopLast && state.mtTopLast.sec === secId && S.task(state.mtTopLast.id) ? state.mtTopLast.id : null;
        state.reopenMtTop = secId;          // การวาดใหม่เกิดทันทีตอนสร้าง — เปิดช่องคืนหลังวาด
        var made = S.mtCreateTasks([v], secId, box.mtDue ? { dueOn: box.mtDue } : null, last ? { after: last } : { top: true });
        state.reopenMtTop = null;
        state.mtTopLast = made[0] ? { sec: secId, id: made[0].id } : null;
      } else if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        close(); if (btn.isConnected) btn.focus();
      }
    });
  }

  /** ช่องพิมพ์ชื่องานใต้เซกชันของงานของฉัน — Enter แล้วพิมพ์ต่อได้เลย
   *  บอร์ด: การ์ดว่างขึ้นเหนือปุ่ม "+ เพิ่มงาน" (ปุ่มยังอยู่) · รายการ: ช่องพิมพ์แทนที่ปุ่มเหมือนเดิม */
  function mtInlineAdd(btn, secId) {
    var onBoard = !!(btn.closest && btn.closest('.mt-board .col-body'));
    var prev = onBoard && btn.previousElementSibling;
    if (prev && prev.classList.contains('mt-new-card')) { prev.querySelector('input').focus(); return; }
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'inp inline-add-input';
    input.dataset.mtsec = secId;
    input.placeholder = L('ชื่องาน แล้วกด Enter (วางหลายบรรทัด = หลายงาน)');
    input.setAttribute('aria-label', L('ชื่องานใหม่'));
    var closed = false;
    function done() {
      if (closed) return;
      closed = true;
      var v = input.value.trim(), due = box.mtDue;
      input.value = '';
      box.remove();
      btn.style.display = '';
      if (v) S.mtCreateTasks([v], secId, due ? { dueOn: due } : null);
    }
    var box = input;
    if (onBoard) {
      box = mtNewCard(input, '', done);
      input.placeholder = L('ชื่องาน แล้วกด Enter');
    } else {
      input.style.cssText = 'border:1px solid var(--accent);background:var(--bg);margin:4px 0';
      btn.style.display = 'none';
      input.addEventListener('blur', done);
    }
    btn.parentNode.insertBefore(box, btn);
    try { box.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ }
    input.focus();
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        var v = input.value.trim();
        input.value = '';
        if (v) { state.reopenMtAdd = secId; S.mtCreateTasks([v], secId, box.mtDue ? { dueOn: box.mtDue } : null); }
      } else if (e.key === 'Escape') {
        input.value = '';
        done();
        if (btn.isConnected) btn.focus();        // ช่องหายไปแล้ว — โฟกัสกลับปุ่ม "เพิ่มงาน" ไม่หลุดไป body
      }
    });
  }

  /* ปฏิทินที่วาดด้วย R.calBoard บอกขอบเขตไว้ใน data-scope
   * 'mt' = งานของฉัน (มุมมองจำไว้ใน db.personal วันที่อยู่ในหน้าจอ)
   * ขอบเขตอื่น (เช่น 'p:<projectId>' ของชิ้นงาน 2b) เก็บใน state.calx */
  function calxScope(el) {
    var box = el.closest ? el.closest('.calx') : null;
    return box ? box.dataset.scope : '';
  }
  function calxGet(scope) {
    if (scope === 'mt') {
      return { mode: S.personalOf().mt.view.cal === 'month' ? 'month' : 'week',
               anchor: state.mt.calAnchor || S.today() };
    }
    state.calx = state.calx || {};
    var c = state.calx[scope] || (state.calx[scope] = { mode: 'month', anchor: S.today() });
    /* โหมดสัปดาห์/เดือนจำไว้ — ปฏิทินโปรเจกต์อยู่ในมุมมอง ปฏิทินรวมอยู่ในของส่วนตัว */
    if (scope === 'all') c.mode = S.calPrefs().mode;
    else if (scope.indexOf('p:') === 0 && state.route.type === 'project') c.mode = viewFor(scope.slice(2)).cMode;
    return c;
  }
  function calxSet(scope, patch) {
    if (scope === 'mt') {
      if (patch.anchor) state.mt.calAnchor = patch.anchor;
      if (patch.mode && patch.mode !== S.personalOf().mt.view.cal) { S.mtSetView({ cal: patch.mode }); return; }
      renderViewBody();
      return;
    }
    var c = calxGet(scope);
    if (patch.anchor) c.anchor = patch.anchor;
    if (patch.mode && patch.mode !== c.mode) {
      if (scope === 'all') { c.mode = patch.mode; S.setCalPrefs({ mode: patch.mode }); return; }
      if (scope.indexOf('p:') === 0) viewFor(scope.slice(2)).cMode = patch.mode;
      c.mode = patch.mode;
      refreshView();
      return;
    }
    renderViewBody();
  }

  /** วันที่ใต้ตำแหน่งเมาส์ในแถวสัปดาห์ของปฏิทิน (คิดเฉพาะวันที่แสดงอยู่ — ซ่อนเสาร์-อาทิตย์ได้) */
  function calxDays(row) {
    if (row.dataset.days) return row.dataset.days.split(',');
    var out = [];
    for (var i = 0; i < 7; i++) out.push(S.addDays(row.dataset.start, i));
    return out;
  }
  function calxDateAt(row, x) {
    var days = calxDays(row);
    var r = row.getBoundingClientRect();
    var col = Math.floor((x - r.left) / (r.width / days.length));
    col = Math.max(0, Math.min(days.length - 1, col));
    return days[col];
  }

  /* ---------- 2b — ตัวช่วยของมุมมองโปรเจกต์ ---------- */

  /** เลือกทุกแถว/การ์ดระหว่างสองงานตามลำดับที่เห็นบนจอ (Shift+คลิก) */
  function selectRange(fromId, toId) {
    var ids = [];
    Array.prototype.forEach.call($view.querySelectorAll('.tr[data-id], .card[data-id], .row[data-id], .g-lrow.g-task[data-id]'), function (n) {
      if (ids.indexOf(n.dataset.id) < 0) ids.push(n.dataset.id);
    });
    var a = ids.indexOf(fromId), b = ids.indexOf(toId);
    if (a < 0 || b < 0) { state.sel[toId] = true; updateSelectionUI(toId); return; }
    if (a > b) { var tmp = a; a = b; b = tmp; }
    for (var i = a; i <= b; i++) {
      state.sel[ids[i]] = true;
      updateSelectionUI(ids[i]);
    }
  }

  /** แถวที่ถูกชี้ในรายการ — แต่งคลาสตรง ๆ ไม่วาดใหม่ทั้งหน้า */
  function setCursor(id) {
    state.cursor = id;
    Array.prototype.forEach.call($view.querySelectorAll('.tr.cursor, .row.cursor, .card.cursor'), function (n) {
      n.classList.remove('cursor');
      rowTabStops(n);                     // แถวเก่า: ช่องติ๊ก/เซลล์กลับเป็น tabindex -1
    });
    /* 2c — แถวในงานของฉัน ค้นหา แท็ก และการ์ดบอร์ดก็ถูกชี้ได้ (ลูกศรขึ้นลง Tab+คีย์) */
    var row = $view.querySelector('.tr[data-id="' + id + '"], .row[data-id="' + id + '"], .card[data-id="' + id + '"]');
    if (row) { row.classList.add('cursor'); rowTabStops(row); }
  }
  /* โฟกัสคีย์บอร์ดเข้าแถวไหน (Tab ถึงชื่องาน) แถวนั้นเป็นแถวที่ถูกชี้ — ช่องติ๊ก/เซลล์ของแถวนั้น Tab ถึงได้ และคีย์ลัดใช้กับแถวนั้น */
  $view.addEventListener('focusin', function (e) {
    var row = e.target && e.target.closest ? e.target.closest('.tr[data-id]') : null;
    if (row && state.cursor !== row.dataset.id) setCursor(row.dataset.id);
  });

  /** Tab+O — จอกว้างซ่อนแถบซ้ายถาวร (จำไว้ในเบราว์เซอร์นี้) จอแคบเปิดปิดแบบเลื่อนทับ */
  function toggleSidebarCollapse(force) {
    if (global.innerWidth <= 860) { setSidebar(!document.getElementById('sidebar').classList.contains('open')); return; }
    var on = typeof force === 'boolean' ? force : !document.body.classList.contains('sb-collapsed');
    document.body.classList.toggle('sb-collapsed', on);
    try { global.localStorage.setItem('orbit.sbCollapsed', on ? '1' : ''); } catch (e) { /* ไม่มีที่เก็บก็ไม่จำ */ }
  }
  try { if (global.localStorage.getItem('orbit.sbCollapsed') === '1') document.body.classList.add('sb-collapsed'); } catch (e) { /* ไม่เป็นไร */ }

  /* UX#3 — ลากขอบขวาของแถบข้ายปรับความกว้าง 200–320px (แบบ Asana) จำไว้ในเบราว์เซอร์นี้ ดับเบิลคลิก = ค่าเริ่มต้น */
  (function sbResize() {
    var root = document.documentElement, sb = document.getElementById('sidebar');
    function setW(w) { if (w) root.style.setProperty('--sb-user-w', w + 'px'); else root.style.removeProperty('--sb-user-w'); }
    try { var w0 = +global.localStorage.getItem('orbit.sbW'); if (w0 >= 200 && w0 <= 320) setW(w0); } catch (e) { /* ไม่เป็นไร */ }
    if (!sb) return;
    function ensure() {
      if (sb.querySelector(':scope > .sb-resize')) return;
      var h = document.createElement('div');
      h.className = 'sb-resize';
      h.title = L('ลากเพื่อปรับความกว้าง');
      sb.appendChild(h);
    }
    new MutationObserver(ensure).observe(sb, { childList: true });
    ensure();
    sb.addEventListener('dblclick', function (e) {
      if (!e.target.classList.contains('sb-resize')) return;
      setW(0);
      try { global.localStorage.removeItem('orbit.sbW'); } catch (er) { /* ไม่เป็นไร */ }
    });
    sb.addEventListener('mousedown', function (e) {
      var h = e.target;
      if (!h.classList || !h.classList.contains('sb-resize')) return;
      e.preventDefault();
      var rail = sb.querySelector('.sb-rail'), off = sb.getBoundingClientRect().left + (rail ? rail.offsetWidth : 0), last = 0;
      h.classList.add('drag');
      function mv(ev) { last = Math.max(200, Math.min(320, Math.round(ev.clientX - off))); setW(last); }
      function up() {
        h.classList.remove('drag');
        document.removeEventListener('mousemove', mv);
        document.removeEventListener('mouseup', up);
        if (last) { try { global.localStorage.setItem('orbit.sbW', String(last)); } catch (er) { /* ไม่เป็นไร */ } }
      }
      document.addEventListener('mousemove', mv);
      document.addEventListener('mouseup', up);
    });
  })();

  /** เมนูปุ่ม + ท้ายหัวตาราง — เปิดปิดคอลัมน์ และเพิ่มฟิลด์ใหม่ */
  function colMenu() {
    var pid = state.route.id;
    var v = viewFor(pid);
    var h = '<div class="col-pop"><div class="pop-note">' + L('คอลัมน์ที่แสดง') + '</div>';
    S.listColumns(pid, v).forEach(function (c) {
      h += '<button data-act="lcol-toggle" data-col="' + esc(c.id) + '">' + popCheck(c.on) +
        esc(c.field ? c.label : L(c.label)) + '</button>';
    });
    h += '<button data-act="col-order">' + I('arrowDown', 14) + ' ' + L('จัดลำดับคอลัมน์…') + '</button>';
    if (S.can('structure') && S.canInProject(pid, 'edit')) {
      h += '<div class="pop-sep"></div><div class="pop-note">' + L('เพิ่มฟิลด์ใหม่') + '</div>';
      S.FIELD_TYPES.forEach(function (x) {
        h += '<button data-act="pick-ftype" data-v="' + x.id + '">' + I(x.icon, 14) + ' ' + L(x.label) + '</button>';
      });
    }
    return h + '</div>';
  }

  /** เมนูของแท็บ (ลูกศรเล็กบนแท็บ หรือคลิกขวา) — key = id มุมมองในตัว | แท็บที่บันทึก | หน้า | สื่อฝัง */
  function tabMenu(pid, key) {
    var p = S.project(pid);
    var tabs = S.projectTabs(pid);
    var t = tabs.filter(function (x) { return x.key === key; })[0];
    if (!p || !t) return '';
    var canSt = S.canStructureProject(pid);
    var i = tabs.indexOf(t);
    var k = esc(key);
    var h = '';
    if (t.type === 'sv') {
      var dirty = dirtySv() === key;
      if (dirty && canSt) h += '<button data-act="sv-update" data-id="' + k + '">' + I('check', 14) + ' ' + L('บันทึกการเปลี่ยนแปลง') + '</button>';
      if (dirty) h += '<button data-act="sv-discard" data-id="' + k + '">' + I('repeat', 14) + ' ' + L('ทิ้งการเปลี่ยนแปลง') + '</button>';
      if (h && canSt) h += '<div class="pop-sep"></div>';
    }
    if (!canSt) return h || '<div class="pop-note">' + L('เฉพาะคนที่แก้โครงสร้างโปรเจกต์ได้จึงแก้แท็บนี้ได้') + '</div>';
    var defKey = S.defaultTabTarget(pid) ? p.defaultTab : S.viewAlias(p.defaultView || S.shownViews(pid)[0]);
    h += '<button data-act="tab-rename" data-key="' + k + '">' + I('pencil', 14) + ' ' + L('เปลี่ยนชื่อ') + '</button>';
    if (t.type === 'view' || t.type === 'sv' || t.type === 'page' || t.type === 'embed') {
      h += defKey === key ? '<div class="pop-note">' + L('นี่คือมุมมองเริ่มต้นของโปรเจกต์') + '</div>'
        : '<button data-act="tab-default" data-tab="' + k + '">' + I('home', 14) + ' ' + L('ตั้งเป็นแท็บเริ่มต้น') + '</button>';
    }
    if (t.type === 'sv') h += '<button data-act="tab-dup" data-key="' + k + '">' + I('copy', 14) + ' ' + L('ทำสำเนา') + '</button>';
    if (i > 0) h += '<button data-act="tab-move" data-key="' + k + '" data-d="-1">' + I('arrowLeft', 14) + ' ' + L('ย้ายไปทางซ้าย') + '</button>';
    if (i < tabs.length - 1) h += '<button data-act="tab-move" data-key="' + k + '" data-d="1">' + I('arrowRight', 14) + ' ' + L('ย้ายไปทางขวา') + '</button>';
    h += '<div class="pop-sep"></div><button data-act="tab-del" data-key="' + k + '">' + I('trash', 14) + ' ' + L('ลบแท็บ') + '</button>';
    return h;
  }

  var SEC_DUP_LABELS = {
    assignee: 'ผู้รับผิดชอบ', dates: 'วันเริ่มและกำหนดส่ง', notes: 'รายละเอียด', subtasks: 'งานย่อย',
    tags: 'แท็ก', followers: 'ผู้ติดตาม', attachments: 'ไฟล์แนบ', fields: 'ค่าฟิลด์ที่สร้างเอง'
  };

  /** หน้าต่างทำสำเนาคอลัมน์ — ลงโปรเจกต์เดิมหรือโปรเจกต์อื่น เลือกได้ว่าจะเอาอะไรไปด้วย */
  function dupSectionModal(pid, secId) {
    var sec = S.section(pid, secId);
    if (!sec) return '';
    var n = S.tasksInSection(pid, secId).length;
    var h = '<h2>' + L('ทำสำเนาเซกชัน') + '</h2>';
    h += '<p class="opt-note" style="margin:0 0 10px">' + esc(L('“{s}” มีงาน {n} งาน', { s: sec.name, n: n })) + '</p>';
    h += '<div class="field"><label>' + L('ชื่อเซกชันใหม่') + '</label><input id="dsecName" value="' +
      esc(sec.name + ' ' + L('(สำเนา)')) + '"></div>';
    h += '<div class="field"><label>' + L('วางไว้ในโปรเจกต์') + '</label><select id="dsecProject">';
    S.visibleProjects().filter(function (p) {
      return !p.archived && S.canInProject(p.id, 'edit');
    }).forEach(function (p) {
      h += '<option value="' + esc(p.id) + '"' + (p.id === pid ? ' selected' : '') + '>' +
        esc(p.name) + (p.id === pid ? ' ' + L('(โปรเจกต์นี้)') : '') + '</option>';
    });
    h += '</select></div>';
    h += '<label class="opt-lbl">' + L('เอาอะไรไปด้วย') + '</label><div class="dup-grid">';
    S.SEC_DUP_KEYS.forEach(function (k) {
      var on = k !== 'attachments' && k !== 'followers';
      h += '<label class="chk"><input type="checkbox" class="dsec-opt" data-k="' + k + '"' +
        (on ? ' checked' : '') + '> ' + esc(L(SEC_DUP_LABELS[k])) + '</label>';
    });
    h += '</div><p class="opt-note">' + L('ค่าฟิลด์ที่สร้างเองคัดลอกได้เฉพาะในโปรเจกต์เดียวกัน เพราะฟิลด์เป็นของแต่ละโปรเจกต์') + '</p>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-dup-section" data-section="' + esc(secId) + '">' +
      L('ทำสำเนา') + '</button></div>';
    return h;
  }

  /** Ctrl+↑/↓ เลื่อนแถวที่ชี้อยู่ในคอลัมน์  Ctrl+Shift+↑/↓ ย้ายไปคอลัมน์ก่อนหน้า/ถัดไป */
  function moveCursorTask(delta, crossSection) {
    var pid = state.route.id, id = state.cursor;
    var p = S.project(pid);
    var m = S.projectsOfTask(id).filter(function (x) { return x.project.id === pid; })[0];
    if (!p || !m) return;
    var secId = m.membership.sectionId;
    if (crossSection) {
      var si = -1;
      p.sections.forEach(function (s, i) { if (s.id === secId) si = i; });
      var sj = si + delta;
      if (si < 0 || sj < 0 || sj >= p.sections.length) return;
      var target = p.sections[sj];
      var tl = S.tasksInSection(pid, target.id);
      S.moveTask(id, pid, target.id, delta > 0 && tl.length ? tl[0].task.id : null);
      toast(L('ย้ายไป “{s}” แล้ว', { s: target.name }), L('ย้อนกลับ'), 'undo');
      return;
    }
    if (viewFor(pid).sorts.length) { toast(L('เลิกเรียงก่อน จึงจะเลื่อนลำดับเองได้')); return; }
    var ids = S.tasksInSection(pid, secId).map(function (x) { return x.task.id; });
    var i = ids.indexOf(id), j = i + delta;
    if (i < 0 || j < 0 || j >= ids.length) return;
    S.moveTask(id, pid, secId, delta < 0 ? ids[j] : (ids[j + 1] || null));
  }

  /* ---------- เพิ่มงานต่อจากแถว (Enter / Shift+Enter ในรายการ) ---------- */
  function addNear(refId, above) {
    if (state.route.type !== 'project') return false;
    var row = $view.querySelector('.tr[data-id="' + refId + '"]:not(.sub), .card[data-id="' + refId + '"]');
    if (!row) return false;
    return openAddRow(row.parentNode, above ? row : row.nextSibling, { refId: refId, above: !!above, secId: null });
  }

  /* Inline add — ปุ่ม "+ เพิ่มงาน" ในโปรเจกต์ = แทรกแถว/การ์ดว่างบนสุดของเซกชันแรก พิมพ์ได้เลย (เหมือน Asana)
   * คืน false = แทรกไม่ได้ (ให้ผู้เรียกใช้หน้าต่างถามชื่อแทน) */
  function addTop(retry) {
    var pid = state.route.id, p = S.project(pid);
    if (state.route.type !== 'project' || !p) return false;
    if (!S.canCreateTask(pid)) { denyToast(); return true; }
    var vw = state.route.view || 'list';
    if (vw === 'gantt') return ganttAddInto(null, retry);
    if (vw !== 'list' && vw !== 'board') {
      state.route.view = 'list';
      delete state.route.sv;
      renderAll();
      vw = 'list';
    }
    var host = vw === 'board'
      ? $view.querySelector('.col:not(.folded) > .col-body')
      : $view.querySelector('.sec-body');
    if (!host) {
      if (retry) return false;
      var cv = viewFor(pid);                  // เซกชันแรกถูกย่ออยู่ — ขยายแล้วลองใหม่
      if (cv.collapsed) { delete cv.collapsed[p.sections[0].id]; delete cv.collapsed._; }
      if (cv.bCollapsed) { delete cv.bCollapsed[p.sections[0].id]; delete cv.bCollapsed._; }
      renderAll();
      return addTop(true);
    }
    var first = host.querySelector('.tr[data-id]:not(.sub), .card[data-id]');
    return openAddRow(host, host.firstChild, {
      refId: first ? first.getAttribute('data-id') : null, above: true,
      secId: host.getAttribute('data-section') || p.sections[0].id
    });
  }

  function openAddRow(parent, before, o) {
    var old = $view.querySelector('.tr-new');
    if (old) old.parentNode.removeChild(old);
    var pid = state.route.id;
    var isCard = parent.classList.contains('col-body');
    var box = document.createElement('div');
    box.className = (isCard ? 'card' : 'tr') + ' tr-new';
    box.innerHTML = (isCard ? '' : '<div class="td td-name"><span class="sub-caret-sp"></span>') +
      '<input class="cell-input tr-new-input inline-add-input" aria-label="' + esc(L('ชื่องานใหม่')) + '" placeholder="' +
      esc(L('ชื่องาน แล้วกด Enter (วางหลายบรรทัด = หลายงาน)')) + '">' + (isCard ? '' : '</div>');
    parent.insertBefore(box, before);
    var inp = box.querySelector('input');
    inp.dataset.project = pid;
    var refSec = o.secId;
    if (!refSec && o.refId) {
      var mm = S.projectsOfTask(o.refId).filter(function (x) { return x.project.id === pid; })[0];
      refSec = mm && mm.membership.sectionId;
    }
    inp.dataset.section = refSec || '';
    inp.focus();
    var narrow = global.matchMedia && global.matchMedia('(max-width:700px)').matches;
    try { box.scrollIntoView({ block: narrow ? 'center' : 'nearest' }); } catch (e) { /* ignore */ }
    var done = false;
    function finish() {
      if (done) return;
      done = true;
      if (box.parentNode) box.parentNode.removeChild(box);
    }
    function save(v) {
      var q = S.quickAdd(v, pid);
      return (o.refId && !q.sectionId)
        ? S.createTaskNear(q, pid, o.refId, !!o.above)
        : S.createTask(q, pid, q.sectionId || refSec || S.project(pid).sections[0].id);
    }
    inp.addEventListener('keydown', function (ev) {
      ev.stopPropagation();
      if (ev.key === 'Escape') {
        ev.preventDefault(); finish();
        /* ช่องหายไปแล้ว — โฟกัสกลับแถวที่เพิ่มต่อ (หรือปุ่ม "เพิ่มงาน" ของเซกชัน) ไม่หลุดไป body */
        var back = o.refId && $view.querySelector('.tr[data-id="' + o.refId + '"] .nm-btn, .card[data-id="' + o.refId + '"]');
        if (!back && o.secId) back = $view.querySelector('[data-act="inline-add"][data-section="' + o.secId + '"]');
        if (back && back.focus) back.focus();
        return;
      }
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      var v = inp.value.trim();
      if (!v) { finish(); return; }
      done = true;
      var t = save(v);
      if (t) {
        state.cursor = t.id;
        state.reopenNear = { ref: t.id, above: false };
        resumeNear();
      } else { done = false; finish(); }     // Sprint 1B — ถูกปฏิเสธ เก็บช่องพิมพ์ทิ้ง ไม่ค้างไว้
    });
    inp.addEventListener('blur', function () {
      if (done) return;
      var v = inp.value.trim();
      if (!v) { setTimeout(finish, 0); return; }
      done = true;                            // คลิกที่อื่น/Tab ทั้งที่มีข้อความ = บันทึก
      var t = save(v);
      if (t) state.cursor = t.id; else { done = false; finish(); }
    });
    return true;
  }

  function resumeNear() {
    if (!state.reopenNear) return;
    var rn = state.reopenNear;
    state.reopenNear = null;
    addNear(rn.ref, rn.above);
  }

  /** ทำงานส่วนตัวให้เป็นสาธารณะ — เลือกโปรเจกต์และเซกชันที่จะวาง */
  function makePublicModal(taskId) {
    var projs = S.visibleProjects().filter(function (p) { return S.canInProject(p.id, 'edit'); });
    var h = '<h2>' + L('ทำให้เป็นสาธารณะ') + '</h2>' +
      '<p class="prj-note">' + L('เพิ่มงานนี้เข้าโปรเจกต์ แล้วทุกคนที่เห็นโปรเจกต์นั้นจะเห็นงานนี้ด้วย (รวมงานย่อย)') + '</p>';
    if (!projs.length) {
      return h + '<div class="prj-warn">' + I('alert', 15) + '<span>' +
        L('ยังไม่มีโปรเจกต์ที่คุณแก้ไขได้') + '</span></div>' +
        '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    }
    h += '<div class="field"><label>' + L('โปรเจกต์') + '</label><select id="mpProject" class="inp" data-act="mp-project">';
    projs.forEach(function (p) {
      h += '<option value="' + R.esc(p.id) + '">' + R.esc(p.icon + ' ' + p.name) + '</option>';
    });
    h += '</select></div>';
    h += '<div class="field"><label>' + L('เซกชัน') + '</label><select id="mpSection" class="inp">' +
      sectionOptions(projs[0].id) + '</select></div>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-make-public" data-id="' + R.esc(taskId) + '">' +
      L('ทำให้เป็นสาธารณะ') + '</button></div>';
    return h;
  }

  function sectionOptions(projectId) {
    var p = S.project(projectId);
    return (p ? p.sections : []).map(function (s) {
      return '<option value="' + R.esc(s.id) + '">' + R.esc(s.name) + '</option>';
    }).join('');
  }

  /** การแจ้งเตือนของโปรเจกต์นี้ — เปิดปิดได้ต่อคนต่อโปรเจกต์ */
  function projNotifyModal(projectId) {
    var p = S.project(projectId);
    if (!p) return '';
    var cur = S.projNotifyOf(projectId);
    var h = '<h2>' + L('การแจ้งเตือนของ {p}', { p: R.esc(p.name) }) + '</h2>' +
      '<p class="prj-note">' + L('ตั้งเฉพาะตัวคุณ คนอื่นในโปรเจกต์ไม่เปลี่ยนตาม') + '</p>';
    S.PROJ_NOTIFY.forEach(function (k) {
      h += setToggle('proj-notify', L(k.label), cur[k.id], L(k.desc),
        ' data-id="' + R.esc(projectId) + '" data-k="' + k.id + '"');
    });
    h += '<div class="modal-acts"><button class="btn btn-primary" data-act="close-modal">' + L('เสร็จแล้ว', { _ctx: 'done' }) + '</button></div>';
    return h;
  }

  /* แจ้งว่ามีรายการใหม่เข้ากล่องแจ้งเตือน (เช่นซิงก์มาจากเพื่อนร่วมทีม)
   * ห้ามรบกวนอยู่ = ไม่เด้ง ตัวเลขที่แถบซ้ายก็ถูกซ่อนไว้ด้วย */
  var lastUnread = { uid: null, n: 0 };
  function noticeNewInbox() {
    var who = S.db.currentUserId;
    var n = S.unreadCount(who);
    if (!lastUnread) lastUnread = { uid: null, n: 0 };
    if (lastUnread.uid === who && n > lastUnread.n && !S.isDnd() && state.route.type !== 'inbox') {
      toast(L('มีการแจ้งเตือนใหม่ {n} รายการ', { n: n - lastUnread.n }), L('เปิดดู'), 'go-inbox');
    }
    lastUnread = { uid: who, n: n };
  }

  /* ---- เลือกงานอีกชิ้น ใช้ทั้งรวมงานซ้ำและแปลงเป็นงานย่อย ---- */
  var PICK_TEXT = {
    merge:  ['รวม “{t}” เป็นงานซ้ำของงานไหน',
             'งานนี้จะถูกติ๊กเสร็จและเติม [ซ้ำ] หน้าชื่อ แท็ก ผู้ติดตาม และคนที่ถูกใจย้ายไปที่งานที่เลือก', 'รวม'],
    parent: ['ย้าย “{t}” ไปเป็นงานย่อยของงานไหน',
             'งานนี้จะออกจากโปรเจกต์เดิมและไปอยู่ใต้งานที่เลือก', 'เลือก']
  };
  function taskPickModal(taskId, mode) {
    var t = S.task(taskId), tx = PICK_TEXT[mode];
    return '<h2>' + R.esc(L(tx[0], { t: t.name })) + '</h2>' +
      '<p class="prj-note">' + L(tx[1]) + '</p>' +
      '<div class="field"><input id="pickSearch" data-id="' + R.esc(taskId) + '" data-mode="' + mode +
      '" placeholder="' + L('พิมพ์เพื่อค้นหางาน') + '"></div>' +
      '<div id="pickResults">' + pickResults(taskId, mode, '') + '</div>' +
      '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
  }
  function pickResults(taskId, mode, q) {
    var t = S.task(taskId);
    if (!t) return '';
    q = (q || '').trim().toLowerCase();
    /* เรียงงานในโปรเจกต์เดียวกันขึ้นก่อน งานซ้ำกับงานแม่มักอยู่ที่เดียวกัน */
    var mine = {};
    S.projectsOfTask(taskId).forEach(function (x) { mine[x.project.id] = true; });
    var list = S.db.tasks.filter(function (x) {
      if (x.id === taskId || x.id === t.parentId && mode === 'parent') return false;
      if (mode === 'merge' && x.completed) return false;
      if (q && x.name.toLowerCase().indexOf(q) < 0) return false;
      return S.canSeeTask(x.id) && S.can('write', x.id);
    });
    list.sort(function (a, b) {
      var sa = S.projectsOfTask(a.id).some(function (x) { return mine[x.project.id]; }) ? 0 : 1;
      var sb = S.projectsOfTask(b.id).some(function (x) { return mine[x.project.id]; }) ? 0 : 1;
      return sa - sb;
    });
    list = list.slice(0, 12);
    if (!list.length) return '<div style="color:var(--fg-faint)">' + L('ไม่พบงาน') + '</div>';
    return list.map(function (x) {
      var home = S.projectsOfTask(x.id)[0];
      var par = x.parentId ? S.task(x.parentId) : null;
      return '<div class="mini-row"><div class="grow"><div>' + R.esc(x.name) + '</div>' +
        '<div class="sub">' + R.esc(par ? L('งานย่อยของ') + ' ' + par.name : (home ? home.project.name : L('ไม่อยู่ในโปรเจกต์'))) +
        '</div></div><button class="btn btn-sm btn-primary" data-act="' +
        (mode === 'merge' ? 'do-merge' : 'do-make-subtask') + '" data-id="' + R.esc(taskId) +
        '" data-target="' + R.esc(x.id) + '">' + L(PICK_TEXT[mode][2]) + '</button></div>';
    }).join('');
  }

  /* ---- มอบสำเนาให้หลายคน ---- */
  function assignCopiesModal(taskId) {
    var t = S.task(taskId);
    var h = '<h2>' + L('มอบสำเนาให้หลายคน') + '</h2>' +
      '<p class="prj-note">' + (t.assigneeId
        ? L('ทุกคนที่เลือกจะได้งาน “{t}” เป็นของตัวเองคนละชิ้น งานเดิมยังอยู่กับผู้รับผิดชอบคนเดิม', { t: R.esc(t.name) })
        : L('คนแรกที่เลือกได้งานนี้ไป คนที่เหลือได้สำเนาคนละชิ้น')) + '</p><div class="dup-grid people">';
    S.orgPeople().forEach(function (u) {
      if (u.active === false || u.id === t.assigneeId) return;
      h += '<label class="chk"><input type="checkbox" class="ac-user" value="' + R.esc(u.id) + '"> ' +
        R.avatar(u, 'sm') + ' ' + R.esc(u.name) + '</label>';
    });
    h += '</div><div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-assign-copies" data-id="' + R.esc(taskId) + '">' +
      L('มอบหมาย') + '</button></div>';
    return h;
  }

  /* ---- รูปแบบฟิลด์ตัวเลข ---- */
  function numberFormatFields(fm) {
    fm = fm || {};
    var kind = fm.kind || 'number';
    var h = '<div class="prj-2col"><div class="field"><label>' + L('แสดงเป็น') + '</label>' +
      '<select id="nfKind" data-act="nf-kind">';
    S.NUMBER_FORMATS.forEach(function (x) {
      h += '<option value="' + x.id + '"' + (x.id === kind ? ' selected' : '') + '>' + R.esc(L(x.label)) + '</option>';
    });
    h += '</select></div><div class="field"><label>' + L('ทศนิยม') + '</label><select id="nfDec">' +
      '<option value="">' + L('อัตโนมัติ') + '</option>';
    for (var d = 0; d <= 4; d++) {
      h += '<option value="' + d + '"' + (fm.decimals === d ? ' selected' : '') + '>' + d + '</option>';
    }
    h += '</select></div></div>';
    h += '<div class="field" id="nfCurWrap"' + (kind === 'currency' ? '' : ' hidden') + '><label>' +
      L('สกุลเงิน') + '</label><select id="nfCur">';
    S.CURRENCIES.forEach(function (c) {
      h += '<option value="' + c + '"' + ((fm.currency || 'THB') === c ? ' selected' : '') + '>' + c + '</option>';
    });
    h += '</select></div>';
    h += '<div class="field" id="nfUnitWrap"' + (kind === 'unit' ? '' : ' hidden') + '><label>' +
      L('หน่วย') + '</label><input id="nfUnit" maxlength="12" value="' + R.esc(fm.unit || '') +
      '" placeholder="' + L('เช่น ชิ้น, กก., ชม.') + '"></div>';
    return h;
  }
  function readNumberFormat() {
    var k = document.getElementById('nfKind');
    if (!k) return null;
    return {
      kind: k.value,
      decimals: document.getElementById('nfDec').value,
      currency: document.getElementById('nfCur').value,
      unit: document.getElementById('nfUnit').value
    };
  }
  function fieldFormatModal(projectId, fieldId) {
    var f = (S.project(projectId).fields || []).filter(function (x) { return x.id === fieldId; })[0];
    if (!f) return '';
    return '<h2>' + L('รูปแบบตัวเลขของ “{f}”', { f: R.esc(f.name) }) + '</h2>' + numberFormatFields(f.format) +
      '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-field-format" data-project="' + R.esc(projectId) +
      '" data-field="' + R.esc(fieldId) + '">' + L('บันทึก') + '</button></div>';
  }

  /** เมนูเพิ่มและลดมุมมองของโปรเจกต์
   *
   * เมนูเดียวทำทั้งสองอย่าง เพราะคนที่กดปุ่มบวกมักไม่รู้ว่าเอาออกได้ที่ไหน
   * ถ้าแยกกันคนละที่ คนจะเพิ่มจนแท็บรกแล้วหาทางเอาออกไม่เจอ
   */
  /* เมนูข้างปุ่มเพิ่มงาน — รวมวิธีเพิ่มงานแบบอื่นที่เดิมกระจายอยู่ในเมนูโปรเจกต์
   * ปุ่มหลักยังทำสิ่งที่คนต้องการเก้าในสิบครั้ง คือเพิ่มงานเปล่าหนึ่งงาน
   * ส่วนที่นาน ๆ ใช้ทีอย่างเทมเพลตกับนำเข้าไฟล์ อยู่หลังลูกศรไม่ให้เกะกะ */
  function addMenu(projectId) {
    var h = '<button data-act="quick-add">' + I('plus', 15) +
      '<span class="grow">' + L('เพิ่มงาน') + '</span></button>';
    if (S.can('structure')) {
      h += '<button data-act="add-section">' + I('grid', 15) +
        '<span class="grow">' + L('เพิ่มเซกชัน') + '</span></button>';
    }
    h += '<button data-act="tb-add-type" data-v="milestone" data-id="' + R.esc(projectId) + '">' + I('diamond', 15) +
      '<span class="grow">' + L('เพิ่มหมุดหมาย') + '</span></button>';
    if (feat('approvals')) h += '<button data-act="tb-add-type" data-v="approval" data-id="' + R.esc(projectId) + '">' + I('checkCircle', 15) +
      '<span class="grow">' + L('เพิ่มงานขออนุมัติ') + '</span></button>';
    if (S.taskTemplatesFor(projectId).length || S.can('structure')) {
      h += '<button data-act="tt-pick">' + I('star', 15) +
        '<span class="grow">' + L('เพิ่มจากเทมเพลตงาน') + '</span></button>';
    }
    if (S.can('structure')) {
      h += '<button data-act="s4b-bulk-sec">' + I('plus', 15) + '<span class="grow">' + L('เพิ่มหลายเซกชัน…') + '</span></button>';
      h += '<div class="pop-sep"></div>';
      h += '<button data-act="import-csv" data-id="' + R.esc(projectId) + '">' +
        I('arrowUp', 15) + '<span class="grow">' + L('นำเข้า CSV/Excel') + '</span></button>' +
        '<button data-act="import-asana" data-id="' + R.esc(projectId) + '">' +
        I('arrowUp', 15) + '<span class="grow">' + L('นำเข้าจาก Asana') + '</span></button>';
    }
    return h;
  }

  /* ---------- ป๊อปโอเวอร์ของแถบเครื่องมือ: ตัวกรอง เรียง จัดกลุ่ม (แบบ Asana) ---------- */
  function tbItem(act, label, on, extra, icon) {
    return '<button class="tb-opt' + (on ? ' on' : '') + '" data-act="' + act + '"' + (extra || '') + '>' +
      (icon ? I(icon, 14) : '') + '<span class="grow">' + esc(label) + '</span>' + (on ? I('check', 14) : '') + '</button>';
  }

  function tbRepop() {
    var pp = document.querySelector('.pop.tb-pop');
    if (!pp || !pp.dataset.tb) return;
    pp.innerHTML = tbPop(pp.dataset.tb);
    tbPopFit(pp);
  }
  /** แผงกว้างขึ้นเมื่อมีแถวเงื่อนไข — จัดตำแหน่งใหม่ให้อยู่ในจอ */
  function tbPopFit(pp) {
    pp.classList.toggle('tbp', !!pp.querySelector('.tbp-head'));
    if (popAnchor && document.body.contains(popAnchor)) {
      var ar = popAnchor.getBoundingClientRect();
      pp.style.top = (ar.bottom + 5) + 'px';
      pp.style.left = ar.left + 'px';
      pp.style.maxHeight = '';
      keepInView(pp, ar);
    }
  }
  /* ธ.ค. 2026 — แผงแบบ Asana: หัว "ชื่อ · ล้าง" ตัวกรองด่วนเป็นชิป แถวเงื่อนไขแก้ในแผงได้เลย */
  function tbpHead(title, clearAct, extra) {
    return '<div class="tbp-head"><b>' + esc(title) + '</b>' +
      (clearAct ? '<button class="tbp-clear" data-act="' + clearAct + '"' + (extra || '') + '>' + L('ล้าง') + '</button>' : '') + '</div>';
  }
  function tbpChip(act, label, on, extra, icon) {
    return '<button class="flt-chip tbp-chip' + (on ? ' on' : '') + '" data-act="' + act + '"' + (extra || '') +
      ' aria-pressed="' + (on ? 'true' : 'false') + '">' + I(on ? 'check' : icon, 12) + '<span>' + esc(label) + '</span></button>';
  }
  function tbpAdd(act, label) {
    return '<button class="tbp-add" data-act="' + act + '">' + I('plus', 13) + '<span>' + esc(label) + '</span></button>';
  }

  function tbPop(kind) {
    var id = state.route.id, p = S.project(id);
    if (!p) return '';
    var v = viewFor(id), h = '';
    var noPrio = function (x) { return x[0] !== 'priority' || S.projectUsesPriority(p); };
    if (kind === 'filter') {
      /* Asana: หัว "ตัวกรอง · ล้าง" → ตัวกรองด่วน (ชิป กดซ้ำ = เอาออก) → ตัวกรองทั้งหมด (แถว) → + เพิ่มตัวกรอง */
      var cf = function (op, f) { return v.filters.some(function (c) { return c.f === (f || 'due') && c.op === op; }); };
      var st = !v.showCompleted ? 'open' : cf('yes', 'completed') ? 'done' : 'all';
      h += tbpHead(L('ตัวกรอง'), S.filterCount(v) ? 'flt-clear' : '');
      h += '<div class="tbp-lbl">' + L('ตัวกรองด่วน') + '</div><div class="tbp-chips">' +
        tbpChip('tb-flt-status', L('งานที่ยังไม่เสร็จ'), st === 'open', ' data-v="open"', 'clock') +
        tbpChip('tb-flt-status', L('งานที่เสร็จแล้ว'), st === 'done', ' data-v="done"', 'checkCircle') +
        tbpChip('flt-me', L('งานของฉัน'), v.filters.some(isMeFilter), '', 'users') +
        tbpChip('tb-flt-due', L('ครบกำหนดสัปดาห์นี้'), cf('thisweek'), ' data-v="thisweek"', 'calendar') +
        tbpChip('tb-flt-due', L('ครบกำหนดสัปดาห์หน้า'), cf('nextweek'), ' data-v="nextweek"', 'calendar') + '</div>';
      if (v.filters.length) h += '<div class="tbp-lbl">' + L('ตัวกรองทั้งหมด') + '</div><div class="tbp-rows">' + fltRowsHtml(id, v) + '</div>';
      h += tbpAdd('flt-add', L('เพิ่มตัวกรอง'));
    } else if (kind === 'sort') {
      var keys = sortKeys(p).filter(noPrio);
      if (!v.sorts.length) {
        /* ยังไม่ได้เรียง — Asana ขึ้นรายชื่อฟิลด์ให้กดเลือกเลย */
        h += '<div class="tbp-lbl tbp-lbl0">' + L('เรียงตาม') + '</div>';
        keys.forEach(function (x) { h += tbItem('tb-sort-set', x[1], false, ' data-k="' + esc(x[0]) + '"'); });
      } else {
        /* เรียงอยู่แล้ว — แผง "เรียงลำดับ · ล้าง" แถวละชั้น [ฟิลด์][น้อยไปมาก/มากไปน้อย] × และ + เพิ่มการเรียง */
        h += tbpHead(L('เรียงลำดับ'), 'tb-sort-set', ' data-k="manual"') + '<div class="tbp-rows">';
        v.sorts.forEach(function (s, i) {
          var sk = keys.some(function (x) { return x[0] === s.k; }) ? keys : keys.concat([[s.k, sortLabel(p, s.k)]]);
          h += '<div class="flt-line tbp-line">' +
            optSelect('srt-key', sk, s.k, ' data-i="' + i + '" aria-label="' + L('เรียงตาม') + '"') +
            optSelect('srt-dirsel', [['asc', L('น้อยไปมาก')], ['desc', L('มากไปน้อย')]], s.d === 'desc' ? 'desc' : 'asc',
              ' data-i="' + i + '" aria-label="' + L('ทิศทาง') + '"') +
            '<button class="flt-del" data-act="srt-del" data-i="' + i + '" title="' + L('เอาออก') + '" aria-label="' + L('เอาออก') + '">' +
            I('close', 13) + '</button></div>';
        });
        h += '</div>';
        if (v.sorts.length < 5) h += tbpAdd('srt-add', L('เพิ่มการเรียง'));
      }
    } else if (kind === 'group') {
      /* Asana: "จัดกลุ่ม · ล้าง" แถว [ฟิลด์] × · บอร์ด + เพิ่มกลุ่มย่อย (= แถว swimlane) · ซ่อนกลุ่มที่ว่าง */
      var board = state.route.view === 'board';
      var gc = (board ? boardGroupChoices(p, false) : listGroupChoices(p).filter(function (x) { return x[0] !== 'none'; })).filter(noPrio);
      var gcur = board ? v.bGroup : v.group;
      var lane = board && v.bSwim && v.bSwim !== 'none' ? v.bSwim : '';
      h += tbpHead(L('จัดกลุ่ม'), gcur !== 'section' || lane ? 'tb-group-reset' : '');
      h += '<div class="tbp-rows">';
      if (!board && gcur === 'none') {
        h += '<p class="tbp-note">' + L('ไม่ได้จัดกลุ่ม — งานเรียงเป็นรายการเดียว') + '</p>';
      } else {
        h += '<div class="flt-line tbp-line">' + optSelect(board ? 'b-group' : 'f-group', gc, gcur,
          ' aria-label="' + (board ? L('คอลัมน์ตาม') : L('จัดกลุ่มตาม')) + '"') +
          (board ? '' : '<button class="flt-del" data-act="tb-group-set" data-v="none" title="' + L('ไม่จัดกลุ่ม') +
            '" aria-label="' + L('ไม่จัดกลุ่ม') + '">' + I('close', 13) + '</button>') + '</div>';
      }
      if (lane) {
        h += '<div class="tbp-lbl">' + L('กลุ่มย่อย (แถว)') + '</div><div class="flt-line tbp-line">' +
          optSelect('b-swim', boardGroupChoices(p, true).filter(function (x) { return x[0] !== 'none' && x[0] !== v.bGroup; }).filter(noPrio), lane,
            ' aria-label="' + L('แถว (swimlane) ตาม') + '"') +
          '<button class="flt-del" data-act="tb-swim-off" title="' + L('เอากลุ่มย่อยออก') + '" aria-label="' + L('เอากลุ่มย่อยออก') + '">' +
          I('close', 13) + '</button></div>';
      }
      h += '</div>';
      if (!board && gcur === 'none') h += tbpAdd('tb-group-reset', L('จัดกลุ่มตามเซกชัน'));
      if (board && !lane) h += tbpAdd('tb-swim-add', L('เพิ่มกลุ่มย่อย'));
      h += '<div class="tbp-sep"></div><div class="tbp-tg"><span class="grow">' + L('ซ่อนกลุ่มที่ว่าง') + '</span>' +
        '<button class="switch' + (!v.showEmpty ? ' on' : '') + '" data-act="f-showempty" role="switch" aria-checked="' +
        (!v.showEmpty ? 'true' : 'false') + '" aria-label="' + L('ซ่อนกลุ่มที่ว่าง') + '"><i></i></button></div>';
    }
    return h;
  }

  /** เมนูเลือกแท็ก — ของเดิมที่มีอยู่แล้วขึ้นก่อน สร้างใหม่ได้ถ้าพิมพ์คำที่ยังไม่มี */
  function tagMenu(taskId, q) {
    var t = S.task(taskId);
    if (!t) return '';
    var term = (q || '').trim().toLowerCase();
    var all = S.allTags().filter(function (x) {
      return t.tags.indexOf(x) < 0 && (!term || x.toLowerCase().indexOf(term) >= 0);
    });

    var h = '<div class="tagpick">' +
      '<input id="tagQ" data-act="tag-search" data-id="' + R.esc(taskId) +
      '" placeholder="' + L('พิมพ์เพื่อค้นหาหรือสร้างใหม่') + '" value="' + R.esc(q || '') + '">';
    h += '<div class="tagpick-list">';
    all.slice(0, 40).forEach(function (x) {
      h += '<button data-act="pick-tag" data-id="' + R.esc(taskId) + '" data-tag="' +
        R.esc(x) + '"><span class="chip tag">' + R.esc(x) + '</span></button>';
    });
    if (!all.length && !term) {
      h += '<div class="pop-note">' + L('ยังไม่มีแท็กในระบบ พิมพ์เพื่อสร้างอันแรก') + '</div>';
    }
    h += '</div>';
    /* สร้างใหม่โผล่เฉพาะตอนที่พิมพ์คำที่ยังไม่มีจริง ๆ
     * ถ้าโชว์ตลอด คนจะเผลอกดสร้างซ้ำกับแท็กที่มีอยู่แล้วแต่สะกดต่างกัน */
    if (term && S.allTags().indexOf(q.trim()) < 0 && t.tags.indexOf(q.trim()) < 0) {
      h += '<div class="pop-sep"></div>' +
        '<button data-act="pick-tag" data-id="' + R.esc(taskId) + '" data-tag="' +
        R.esc(q.trim()) + '">' + I('plus', 14) +
        '<span class="grow">' + L('สร้างแท็ก “{t}”', { t: R.esc(q.trim()) }) + '</span></button>';
    }
    return h + '</div>';
  }

  /* ---------- Add tab — เมนู “+” (แบบ Asana: สองคอลัมน์ ไอคอนสี ชื่อหนา คำอธิบายเทา) ---------- */
  var ATI_B = '#3b6fd4', ATI_BL = '#9db9f2', ATI_G = '#2c9a6b', ATI_GL = '#8ed3b4';
  var ATI = {
    list: '<circle cx="5" cy="7" r="2.2" fill="' + ATI_B + '"/><rect x="10" y="5.8" width="11" height="2.4" rx="1.2" fill="' + ATI_B + '"/><circle cx="5" cy="17" r="2.2" fill="' + ATI_BL + '"/><rect x="10" y="15.8" width="11" height="2.4" rx="1.2" fill="' + ATI_BL + '"/><rect x="3" y="11.3" width="18" height="1.4" rx=".7" fill="' + ATI_BL + '"/>',
    page: '<rect x="5" y="3" width="14" height="18" rx="2.5" fill="none" stroke="' + ATI_B + '" stroke-width="1.8"/><rect x="8" y="3" width="2" height="18" fill="' + ATI_BL + '"/><rect x="12" y="8" width="4" height="1.8" rx=".9" fill="' + ATI_B + '"/><rect x="12" y="12" width="4" height="1.8" rx=".9" fill="' + ATI_BL + '"/>',
    gantt: '<rect x="3" y="5" width="12" height="4" rx="2" fill="' + ATI_B + '"/><rect x="9" y="10.5" width="12" height="4" rx="2" fill="' + ATI_BL + '"/><rect x="5" y="16" width="9" height="4" rx="2" fill="' + ATI_B + '"/>',
    board: '<rect x="3" y="4" width="5" height="15" rx="1.8" fill="none" stroke="' + ATI_B + '" stroke-width="1.8"/><rect x="10" y="4" width="5" height="9" rx="1.8" fill="' + ATI_B + '"/><rect x="17" y="4" width="4" height="12" rx="1.8" fill="' + ATI_BL + '"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3" fill="none" stroke="' + ATI_B + '" stroke-width="1.8"/><rect x="3.5" y="5" width="17" height="4.5" fill="' + ATI_BL + '"/><rect x="8" y="2.5" width="1.8" height="4" rx=".9" fill="' + ATI_B + '"/><rect x="14.2" y="2.5" width="1.8" height="4" rx=".9" fill="' + ATI_B + '"/>',
    timeline: '<rect x="3" y="4.5" width="10" height="4" rx="2" fill="' + ATI_B + '"/><rect x="11" y="10" width="10" height="4" rx="2" fill="' + ATI_BL + '"/><rect x="3" y="15.5" width="10" height="4" rx="2" fill="' + ATI_B + '"/><rect x="11.1" y="3" width="1.8" height="18" rx=".9" fill="' + ATI_B + '" opacity=".35"/>',
    workload: '<path d="M4.5 17a8.5 8.5 0 1 1 15 0" fill="none" stroke="' + ATI_G + '" stroke-width="1.8" stroke-linecap="round"/><path d="M12 15.2 15.6 9.6" stroke="' + ATI_G + '" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="15.4" r="1.9" fill="' + ATI_G + '"/><rect x="5" y="20" width="14" height="1.6" rx=".8" fill="' + ATI_GL + '"/>',
    dashboard: '<circle cx="6" cy="17.5" r="2.4" fill="' + ATI_G + '"/><circle cx="12" cy="9" r="2.4" fill="' + ATI_GL + '"/><circle cx="19" cy="5.5" r="2.4" fill="' + ATI_G + '"/><path d="M7.7 15.8 10.4 10.7M14.1 8 17 6.4" stroke="' + ATI_G + '" stroke-width="1.6" stroke-linecap="round"/>',
    knowledge: '<path d="M16.5 11.5 10.2 17.8a3 3 0 0 1-4.3-4.3l7-7a2 2 0 0 1 2.9 2.9l-6.7 6.7a1 1 0 0 1-1.5-1.5l5.8-5.8" fill="none" stroke="' + ATI_G + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" transform="rotate(-18 12 12)"/>',
    embed: '<circle cx="12" cy="12" r="8.7" fill="none" stroke="' + ATI_G + '" stroke-width="1.8"/><ellipse cx="12" cy="12" rx="3.7" ry="8.7" fill="none" stroke="' + ATI_GL + '" stroke-width="1.6"/><path d="M3.6 9.5h16.8M3.6 14.5h16.8" stroke="' + ATI_G + '" stroke-width="1.5"/>',
    timesheets: '<circle cx="12" cy="13.5" r="7.5" fill="none" stroke="' + ATI_G + '" stroke-width="1.8"/><path d="M12 9.5v4.3l2.8 1.6" stroke="' + ATI_G + '" stroke-width="1.8" stroke-linecap="round" fill="none"/><rect x="9.5" y="2" width="5" height="2" rx="1" fill="' + ATI_GL + '"/><path d="M12 4v2" stroke="' + ATI_G + '" stroke-width="1.8"/>'
  };
  var ADD_TAB_ITEMS = {
    popular: [
      ['list', 'รายการ', 'จัดงานในตารางที่ใช้ง่าย'], ['page', 'หน้า', 'เขียน แก้ และทำงานร่วมกัน'],
      ['gantt', 'แกนต์', 'ติดตามความเชื่อมโยงและแผนเดิม'], ['board', 'บอร์ด', 'ติดตามงานแบบคัมบัง'],
      ['calendar', 'ปฏิทิน', 'วางแผนรายสัปดาห์หรือรายเดือน']
    ],
    other: [
      ['workload', 'ภาระงาน', 'ดูว่าทีมยุ่งแค่ไหนจากงานและงานย่อย'], ['dashboard', 'สรุปผล', 'ดูตัวชี้วัดและภาพรวมของโปรเจกต์'],
      ['knowledge', 'ความรู้', 'ดูหน้าเอกสาร การประชุม และไฟล์แนบ'], ['embed', 'ฝังเนื้อหา', 'ฝังเนื้อหาภายนอกที่อัปเดตตลอด'],
      ['timesheets', 'ไทม์ชีต', 'ติดตามเวลาที่ใช้กับงานในโปรเจกต์นี้']
    ]
  };

  function viewMenu(projectId) {
    /* UX#4 — มุมมองที่เปิดเป็นแท็บอยู่แล้ว ติ๊ก ✓ “มีแล้ว” (หน้า/สื่อฝังเพิ่มได้หลายอัน ไม่ติ๊ก) */
    var open = S.shownViews(projectId) || [];
    var item = function (x) {
      var pgTab = ((S.project(projectId) || {}).pages || []).some(function (g) { return g.tab; });
      var has = x[0] === 'page' ? (pgTab || open.indexOf('pages') >= 0) : x[0] !== 'embed' && open.indexOf(x[0]) >= 0;   // UX ตรวจซ้ำ #3 — มีแท็บหน้าอยู่แล้วก็ติ๊ก
      return '<button class="at-item' + (has ? ' has' : '') + '" data-act="tab-add" data-id="' + R.esc(projectId) + '" data-kind="' + x[0] + '">' +
        '<svg class="at-ic" viewBox="0 0 24 24" width="30" height="30" aria-hidden="true">' + ATI[x[0]] + '</svg>' +
        '<span class="at-tx"><b>' + R.esc(L(x[1])) + (has ? ' <span class="at-has">✓ ' + R.esc(L('มีแล้ว')) + '</span>' : '') +
        '</b><em>' + R.esc(L(x[2])) + '</em></span></button>';
    };
    /* ฟีเจอร์ที่ซ่อนด้วยสวิตช์ใน flags.json ไม่ขึ้นในเมนูเพิ่มแท็บ */
    var shown = function (x) { return !S.viewHidden(x[0]); };
    return '<div class="at-hd">' + L('ยอดนิยม') + '</div><div class="at-grid">' + ADD_TAB_ITEMS.popular.filter(shown).map(item).join('') + '</div>' +
      '<div class="at-hd">' + (global.I18N.getLang() === 'en' ? 'Other' : 'อื่น ๆ') + '</div><div class="at-grid">' + ADD_TAB_ITEMS.other.filter(shown).map(item).join('') + '</div>';
  }

  /** เมนูเลือกสถานะ — แยกสถานะที่ยังเดินอยู่ออกจากสถานะที่จบแล้วด้วยเส้นคั่น */
  function statusMenu(projectId) {
    var p = S.project(projectId);
    var cur = p.status ? p.status.state : null;
    var h = '', sepDone = false;
    S.PROJECT_STATES.forEach(function (x) {
      if (x.done && !sepDone) { h += '<div class="pop-sep"></div>'; sepDone = true; }
      h += '<button class="st-opt' + (cur === x.id ? ' on' : '') +
        '" data-act="pick-status" data-id="' + R.esc(projectId) + '" data-v="' + x.id + '">' +
        '<i style="background:' + x.color + '"></i>' +
        '<span class="grow" style="color:' + x.color + '">' + R.esc(L(x.label)) + '</span>' +
        (cur === x.id ? R.ICON.check : '') + '</button>';
    });
    h += '<div class="pop-sep"></div>';
    h += '<button data-act="update-status" data-id="' + R.esc(projectId) + '">' +
      I('pencil', 14) + '<span class="grow">' + L('เขียนรายงานสถานะ') + '</span></button>';
    if (p.status) {
      h += '<button data-act="clear-status" data-id="' + R.esc(projectId) + '">' +
        I('close', 14) + '<span class="grow">' + L('ล้างสถานะ') + '</span></button>';
    }
    return h;
  }

  /* ======================================================================
   * 3b — รายงานสถานะแบบบล็อก ฟอร์ม ชนิดงาน เทมเพลตโปรเจกต์ และเทมเพลตงาน
   * ทุกตัวแก้เป็นสำเนาในหน้าจอ (state.sb / fe / te / tte) จนกว่าจะกดบันทึก
   * ช่องพิมพ์อัปเดตสำเนาตอนพิมพ์โดยไม่วาดใหม่ (syncDraft3b) ตัวเลือกวาดหน้าต่างใหม่ (refresh3b)
   * ====================================================================== */

  function refresh3b(html, wide) {
    if (!$mdBack.classList.contains('open')) { openModal(html, wide); return; }
    $modal.className = 'modal' + (wide ? ' wide' : '');
    repaintModal(html);
  }
  /** วาดเนื้อหาหน้าต่างที่เปิดอยู่ใหม่ (ตัวแก้ฟอร์ม/อัตโนมัติ) คงตำแหน่งเลื่อน และไม่ให้โฟกัสหลุดไป body
   *  กดปุ่มในหน้าต่างด้วยคีย์บอร์ด (+ เงื่อนไข เลื่อนขึ้น …) แล้วหน้าต่างวาดใหม่ — โฟกัสกลับที่ปุ่มเทียบเท่า (data-act/data-id …)
   *  หาไม่เจอ = โฟกัสที่ตัวหน้าต่าง (เดิมค้างที่ body แล้ว Enter ถัดมาไปกดปุ่มบันทึกของหน้าต่าง) */
  function repaintModal(html) {
    var ae = document.activeElement;
    var d = ae && ae !== $modal && $modal.contains(ae) ? global.A11y.describe(ae) : null;
    var top = $modal.scrollTop;
    $modal.innerHTML = html;
    $modal.scrollTop = top;
    labelModal();        // หัวเรื่องเดิมถูกวาดทับ — เดิม aria-labelledby ชี้ id ที่ไม่มีแล้ว (สลับขั้นสร้างโปรเจกต์แล้วหน้าต่างไม่มีชื่อ)
    if (!d) return;
    var el = global.A11y.locate(d);
    if (!(el && $modal.contains(el) && global.A11y.restore({ el: el }, true))) focusModal();
    $modal.scrollTop = top;
  }

  /* ---------- ตัวสร้างรายงานสถานะ ---------- */

  function openStatusBuilder(pid) {
    var p = S.project(pid);
    if (!p) return;
    var lay = S.statusLayoutOf(pid);
    state.sb = { pid: pid, state: (p.status && p.status.state) || 'on_track', title: '',
      blocks: lay.blocks.map(function (b) { return { k: b.k, title: b.title || '', text: '' }; }),
      hl: lay.hl.slice(), period: lay.period || 7 };
    openModal(statusBuilderHtml(), true);
  }

  function statusBuilderHtml() {
    var s = state.sb, p = S.project(s && s.pid);
    if (!p) return '';
    var canStruct = S.can('structure') && S.canInProject(p.id, 'edit');
    var h = '<h2>' + L('รายงานสถานะ') + ' — ' + esc(p.name) + '</h2><div class="sb-grid"><div class="sb-main">';
    h += '<div class="st-pick">';
    S.PROJECT_STATES.forEach(function (x) {
      h += '<button type="button" class="' + (s.state === x.id ? 'on' : '') + '" data-act="sb-state" data-v="' + x.id +
        '" style="--c:' + x.color + '"><i style="background:' + x.color + '"></i>' + esc(L(x.label)) + '</button>';
    });
    h += '</div>';
    h += '<input class="inp sb-title" data-act="sb-title" maxlength="120" value="' + esc(s.title) + '" placeholder="' +
      esc(L('หัวเรื่อง เช่น สรุปสัปดาห์ที่ 3')) + '">';
    s.blocks.forEach(function (b, i) {
      var d = ' data-i="' + i + '"';
      h += '<div class="sb-blk"><div class="sb-bh">' +
        (b.k === 'custom'
          ? '<input class="inp" data-act="sb-btitle"' + d + ' maxlength="80" value="' + esc(b.title) + '" placeholder="' + esc(L('ชื่อหัวข้อ')) + '">'
          : '<b>' + esc(R.blockLabel(b)) + '</b>') +
        (i > 0 ? '<button class="flt-del" data-act="sb-up"' + d + ' title="' + esc(L('ย้ายขึ้น')) + '">' + I('arrowUp', 13) + '</button>' : '') +
        '<button class="flt-del" data-act="sb-del"' + d + ' title="' + esc(L('เอาบล็อกนี้ออก')) + '">' + I('close', 13) + '</button></div>' +
        '<textarea class="inp" rows="3" data-act="sb-text"' + d + ' placeholder="' + esc(L('เขียนสั้น ๆ ขึ้นต้นด้วย - เพื่อทำหัวข้อย่อย')) + '">' +
        esc(b.text) + '</textarea></div>';
    });
    if (s.blocks.length < 10) {
      h += '<select class="opt-select sb-add" data-act="sb-add"><option value="">+ ' + L('เพิ่มบล็อก…') + '</option>' +
        S.STATUS_BLOCKS.map(function (b) { return '<option value="' + b.k + '">' + esc(L(b.label)) + '</option>'; }).join('') + '</select>';
    }
    if (s.hl.length) {
      h += '<label class="opt-lbl">' + L('ไฮไลต์ (ภาพ ณ ตอนนี้ จะเก็บไว้กับรายงาน)') + '</label>' +
        R.statusHlHtml(S.statusHighlights(p.id, s.hl, s.period), s.period);
    }
    h += '</div><aside class="sb-side">';
    h += '<h4>' + L('ไฮไลต์') + '</h4>';
    S.STATUS_HL.forEach(function (x) {
      h += '<label class="chk"><input type="checkbox" data-act="sb-hl" data-k="' + x.k + '"' +
        (s.hl.indexOf(x.k) >= 0 ? ' checked' : '') + '> ' + esc(L(x.label)) + '</label>';
    });
    h += '<label class="opt-lbl">' + L('ช่วงเวลา') + '</label><select class="opt-select" data-act="sb-period">' +
      S.STATUS_PERIODS.map(function (n) {
        return '<option value="' + n + '"' + (+s.period === n ? ' selected' : '') + '>' + esc(L('{n} วันที่ผ่านมา', { n: n })) + '</option>';
      }).join('') + '</select>';
    var tpls = S.statusTemplates();
    h += '<h4>' + L('เทมเพลตรายงาน') + '</h4>';
    if (tpls.length) {
      h += '<select class="opt-select" data-act="sb-tpl"><option value="">' + L('ใช้เทมเพลต…') + '</option>' +
        tpls.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>'; }).join('') + '</select>';
      h += '<div class="sb-tpls">' + tpls.map(function (t) {
        var mine = t.by === S.db.currentUserId || S.isAdmin();
        return '<span class="chip">' + esc(t.name) + (mine ? '<button data-act="sb-tpl-del" data-id="' + esc(t.id) +
          '" title="' + esc(L('ลบเทมเพลต')) + '">' + I('close', 11) + '</button>' : '') + '</span>';
      }).join('') + '</div>';
    }
    h += '<button class="btn btn-sm" data-act="sb-tpl-save">' + I('star', 13) + ' ' + L('บันทึกเลย์เอาต์นี้เป็นเทมเพลต') + '</button>';
    var owner = S.user(p.owner);
    h += '<h4>' + L('เตือนทุกสัปดาห์') + '</h4><label class="chk"><input type="checkbox" data-act="sb-remind"' +
      (p.statusRemind ? ' checked' : '') + (canStruct ? '' : ' disabled') + '> ' + L('สร้างงานเตือนเจ้าของโปรเจกต์ทุกวันศุกร์') + '</label>' +
      '<p class="opt-note">' + esc(owner ? L('เจ้าของโปรเจกต์: {n} · ถ้ารายงานในสัปดาห์นั้นแล้วจะไม่สร้าง งานเตือนปิดเองเมื่อรายงาน', { n: owner.name })
        : L('โปรเจกต์นี้ยังไม่มีเจ้าของ ตั้งได้ที่ตั้งค่าโปรเจกต์')) + '</p>';
    var log = S.statusLog(p.id, 3);
    if (log.length) {
      h += '<h4>' + L('รายงานก่อนหน้า') + '</h4><div class="st-log">';
      log.forEach(function (e) {
        var st = R.projectState(e.state), by = S.user(e.by);
        h += '<div class="st-log-row"><i style="background:' + st.color + '"></i><div><b style="color:' + st.color + '">' +
          esc(L(st.label)) + '</b>' + (e.title || e.text ? '<em>' + esc(e.title || S.plainText(e.text).slice(0, 120)) + '</em>' : '') +
          '<span>' + esc(by ? by.name : '?') + ' · ' + esc(R.fmtWhen(e.at)) + '</span></div></div>';
      });
      h += '</div>';
    }
    h += '</aside></div>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="save-status" data-id="' + esc(p.id) + '">' + L('โพสต์รายงาน') + '</button></div>';
    return h;
  }

  /* ---------- ฟอร์ม ---------- */

  function formUrl(id) { return appUrl() + '#/form/' + id; }

  function openForms(pid) {
    state.fe = null;
    openModal(formsModal(pid), true);
  }

  function formsModal(pid) {
    var p = S.project(pid);
    if (!p) return '';
    var canEdit = S.canEditForms(pid), list = p.forms || [];
    var d = ' data-project="' + esc(pid) + '"';
    var h = '<h2 class="au-h">' + I('note', 17) + ' ' + L('ฟอร์ม') + ' — ' + esc(p.name) + '</h2>';
    h += '<p class="opt-note" style="margin-top:0">' + L('คำตอบแต่ละครั้งกลายเป็นงานหนึ่งชิ้นในโปรเจกต์นี้ คำถามผูกกับฟิลด์ได้ และแตกแขนงตามคำตอบได้') + '</p>';
    if (!list.length) {
      h += '<p class="au-empty">' + (canEdit ? L('ยังไม่มีฟอร์ม กด “สร้างฟอร์ม” เพื่อเริ่ม') : L('ยังไม่มีฟอร์มในโปรเจกต์นี้')) + '</p>';
    }
    h += '<div class="au-list">';
    list.forEach(function (f) {
      var nq = f.items.filter(function (it) { return it.kind !== 'heading'; }).length;
      var fd = d + ' data-id="' + esc(f.id) + '"';
      h += '<div class="au-row' + (f.on ? '' : ' off') + '">' +
        '<button class="switch' + (f.on ? ' on' : '') + '" data-act="fm-toggle"' + fd + ' role="switch" aria-checked="' + (f.on ? 'true' : 'false') +
        '" title="' + esc(f.on ? L('ปิดรับคำตอบ') : L('เปิดรับคำตอบ')) + '"' + (canEdit ? '' : ' disabled') + '><i></i></button>' +
        '<div class="grow"><b>' + esc(f.name) + '</b><div class="sub">' +
        esc(L('{q} คำถาม · {n} คำตอบ', { q: nq, n: f.n || 0 })) + (f.last ? ' · ' + esc(L('ล่าสุด')) + ' ' + esc(R.fmtWhen(f.last)) : '') +
        '</div></div><span class="au-row-acts">' +
        '<button class="btn btn-sm btn-ghost" data-act="fm-go"' + fd + ' title="' + esc(L('เปิดหน้าส่งฟอร์ม')) + '" aria-label="' + esc(L('เปิดหน้าส่งฟอร์ม')) + '">' + I('arrowRight', 13) + '</button>' +
        '<button class="btn btn-sm btn-ghost" data-act="fm-link"' + fd + ' title="' + esc(L('คัดลอกลิงก์ฟอร์ม')) + '" aria-label="' + esc(L('คัดลอกลิงก์ฟอร์ม')) + '">' + I('link', 13) + '</button>' +
        (canEdit ? '<button class="btn btn-sm btn-ghost" data-act="fm-edit"' + fd + ' title="' + esc(L('แก้ไข')) + '" aria-label="' + esc(L('แก้ไข')) + '">' + I('pencil', 13) + '</button>' +
          '<button class="btn btn-sm btn-ghost" data-act="fm-dup"' + fd + ' title="' + esc(L('ทำสำเนา')) + '" aria-label="' + esc(L('ทำสำเนา')) + '">' + I('copy', 13) + '</button>' +
          '<button class="btn btn-sm btn-ghost btn-danger" data-act="fm-del"' + fd + ' title="' + esc(L('ลบ')) + '" aria-label="' + esc(L('ลบ')) + '">' + I('trash', 13) + '</button>' : '') +
        '</span></div>';
    });
    h += '</div>';
    if (canEdit && list.length < S.FORM_MAX) {
      h += '<div class="opt-acts"><button class="btn btn-sm btn-primary" data-act="fm-new"' + d + '>' + I('plus', 13) + ' ' + L('สร้างฟอร์ม') + '</button></div>';
    }
    h += '<p class="opt-note au-note">' + I('alert', 12) + ' ' + esc(L(FORM_PUBLIC_NOTE)) + '</p>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    return h;
  }

  /* Sprint 1A — เขียนเป็นภาษาคนใช้ (เดิมพูดถึงเซิร์ฟเวอร์และ "เฟส 5" ของทีมพัฒนา) */
  var FORM_PUBLIC_NOTE = 'ลิงก์ฟอร์มใช้ได้เฉพาะพนักงานที่ล็อกอิน Orbit แล้ว คนนอกองค์กรยังเปิดฟอร์มนี้ไม่ได้';

  function feNewItem(kind) {
    var opts = (kind === 'select' || kind === 'multi') ? [L('ตัวเลือก 1'), L('ตัวเลือก 2')] : [];
    return { id: S.uid('q'), kind: kind, label: '', help: '', req: false, opts: opts, map: '', cond: null };
  }

  function formEditModal() {
    var e = state.fe, f = e.f, pid = e.pid, p = S.project(pid);
    if (!p) return '';
    var h = '<h2 class="au-h">' + I('note', 17) + ' ' + (e.isNew ? L('สร้างฟอร์ม') : L('แก้ฟอร์ม')) + '</h2>';
    h += '<div class="field"><label>' + L('ชื่อฟอร์ม') + '</label><input class="opt-select" data-act="fe-set" data-k="name" maxlength="120" value="' +
      esc(f.name) + '"></div>';
    h += '<div class="field"><label>' + L('คำอธิบาย (ไม่บังคับ)') + '</label><textarea class="opt-select au-text" rows="2" data-act="fe-set" data-k="desc">' +
      esc(f.desc) + '</textarea></div>';
    var pos = {};
    f.items.forEach(function (it, i) { pos[it.id] = i; });
    f.items.forEach(function (it, i) {
      var d = ' data-i="' + i + '"';
      var kd = S.formKind(it.kind) || {};
      h += '<div class="au-block fe-q' + (it.cond ? ' fe-branch' : '') + '"' + (it.cond ? ' style="--depth:' + S.formDepth(f, it) + '"' : '') + '>' +
        '<div class="flt-line"><span class="au-n">' + (i + 1) + '</span>' +
        auSel('fe-q', S.FORM_KINDS.map(function (k) { return [k.id, L(k.label)]; }), it.kind, d + ' data-k="kind"') +
        (i > 0 ? '<button class="flt-del" data-act="fe-q-up"' + d + ' title="' + esc(L('ย้ายขึ้น')) + '" aria-label="' + esc(L('ย้ายขึ้น')) + '">' + I('arrowUp', 13) + '</button>' : '') +
        (i < f.items.length - 1 ? '<button class="flt-del" data-act="fe-q-down"' + d + ' title="' + esc(L('ย้ายลง')) + '" aria-label="' + esc(L('ย้ายลง')) + '">' + I('arrowDown', 13) + '</button>' : '') +
        '<button class="flt-del" data-act="fe-q-del"' + d + ' title="' + esc(L('ลบคำถามนี้')) + '" aria-label="' + esc(L('ลบคำถามนี้')) + '">' + I('close', 13) + '</button></div>' +
        '<div class="au-params">' +
        '<input class="opt-select" data-act="fe-q"' + d + ' data-k="label" maxlength="300" value="' + esc(it.label) + '" placeholder="' +
          esc(it.kind === 'heading' ? L('หัวข้อ') : L('คำถาม')) + '">' +
        '<input class="opt-select" data-act="fe-q"' + d + ' data-k="help" maxlength="1000" value="' + esc(it.help) + '" placeholder="' +
          esc(L('คำอธิบายใต้คำถาม (ไม่บังคับ)')) + '">';
      if (kd.opts) {
        h += '<label class="opt-lbl">' + L('ตัวเลือก (บรรทัดละหนึ่ง)') + '</label><textarea class="opt-select au-text" rows="3" data-act="fe-q"' + d +
          ' data-k="opts">' + esc(it.opts.join('\n')) + '</textarea>';
      }
      if (it.kind !== 'heading') {
        h += '<div class="flt-line"><label class="chk"><input type="checkbox" data-act="fe-q"' + d + ' data-k="req" data-t="check"' +
          (it.req ? ' checked' : '') + '> ' + L('ต้องตอบ') + '</label>';
        if (it.kind !== 'file') {
          h += '<span class="au-pre-l">' + L('ใส่ลงใน') + '</span>' +
            auSel('fe-q', S.formTargets(pid, it.kind).map(function (x) { return [x[0], x[0].indexOf('field:') === 0 ? x[1] : L(x[1])]; }), it.map, d + ' data-k="map"');
        } else {
          h += '<span class="au-pre-l">' + L('แนบเข้างานที่สร้าง (ไม่เกิน 2 MB ต่อไฟล์)') + '</span>';
        }
        h += '</div>';
      }
      /* แตกแขนง — แสดงคำถามนี้เมื่อคำถามตัวเลือกที่อยู่ก่อนหน้าตอบตรงค่าที่ติ๊ก */
      var srcs = f.items.slice(0, i).filter(function (x) {
        return (x.kind === 'select' || x.kind === 'multi') && S.formDepth(f, x) < S.FORM_DEPTH;
      });
      if (srcs.length) {
        var cq = it.cond && pos[it.cond.q] < i ? it.cond.q : '';
        h += '<div class="flt-line"><span class="au-pre-l">' + L('แสดง') + '</span>' +
          auSel('fe-q', [['', L('เสมอ')]].concat(srcs.map(function (x) {
            return [x.id, L('เมื่อ “{q}” ตอบ…', { q: x.label || ('#' + (pos[x.id] + 1)) })];
          })), cq, d + ' data-k="condq"') + '</div>';
        if (cq) {
          var src = f.items[pos[cq]];
          h += '<div class="flt-chips">' + src.opts.map(function (o) {
            var on = it.cond.v.indexOf(o) >= 0;
            return '<button class="flt-chip' + (on ? ' on' : '') + '" data-act="fe-cond-chip"' + d + ' data-v="' + esc(o) + '">' + esc(o) + '</button>';
          }).join('') + '</div>';
        }
      }
      h += '</div></div>';
    });
    h += '<div class="au-add">' + auSel('fe-q-add', [['', '+ ' + L('เพิ่มคำถาม…')]].concat(S.FORM_KINDS.map(function (k) { return [k.id, L(k.label)]; })), '', '') + '</div>';

    /* ตั้งค่า */
    var textQs = f.items.filter(function (it) { return it.kind === 'text' || it.kind === 'long'; });
    h += '<div class="au-block"><div class="au-bh">' + L('ตั้งค่า') + '</div><div class="au-params">' +
      '<label class="opt-lbl">' + L('งานใหม่ไปลงเซกชัน') + '</label>' + auSel('fe-set', p.sections.map(function (s) { return [s.id, s.name]; }), f.sec || p.sections[0].id, ' data-k="sec"') +
      '<label class="opt-lbl">' + L('ชื่องานมาจากคำถาม') + '</label>' +
      auSel('fe-set', [['', L('คำถามที่ผูกกับ “ชื่องาน” (หรือชื่อฟอร์ม + คนส่ง)')]].concat(textQs.map(function (it) { return [it.id, it.label || '?']; })), f.titleQ, ' data-k="titleQ"') +
      '<label class="opt-lbl">' + L('ผู้รับผิดชอบเริ่มต้น') + '</label>' +
      auSel('fe-set', [['', L('ยังไม่มอบหมาย')]].concat(auUsers()), f.assignee, ' data-k="assignee"') +
      /* เตือนตั้งแต่เลือก ไม่ต้องรอกดบันทึก — ผู้รับผิดชอบเริ่มต้นที่ไม่ได้เป็นสมาชิกโปรเจกต์ปิดจะเห็นทุกงานจากฟอร์ม */
      (f.assignee && S.outsidersOf(p.id, [f.assignee]).users.length
        ? '<p class="opt-note fe-warn">' + I('alert', 12) + ' ' +
          esc(L('{who} ไม่ได้เป็นสมาชิกของโปรเจกต์ปิดนี้ แต่จะเห็นทุกงานที่ฟอร์มสร้าง (รวมความเห็นและไฟล์แนบ)',
            { who: (S.user(f.assignee) || {}).name || '' })) + '</p>' : '') +
      '<label class="chk"><input type="checkbox" data-act="fe-set" data-k="copy" data-t="check"' + (f.copy ? ' checked' : '') + '> ' +
        L('คัดลอกคำตอบลงรายละเอียดงาน') + '</label>' +
      '<label class="chk"><input type="checkbox" data-act="fe-set" data-k="follow" data-t="check"' + (f.follow ? ' checked' : '') + '> ' +
        L('ให้คนส่งเป็นผู้ติดตามงาน') + '</label>' +
      '<label class="chk"><input type="checkbox" data-act="fe-set" data-k="again" data-t="check"' + (f.again ? ' checked' : '') + '> ' +
        L('แสดงปุ่ม “ส่งอีกครั้ง” หลังส่ง') + '</label>' +
      '<label class="chk"><input type="checkbox" data-act="fe-set" data-k="on" data-t="check"' + (f.on ? ' checked' : '') + '> ' +
        L('เปิดรับคำตอบ') + '</label>' +
      '<label class="opt-lbl">' + L('ข้อความหลังส่ง') + '</label><input class="opt-select" data-act="fe-set" data-k="confirm" maxlength="1000" value="' +
        esc(f.confirm) + '" placeholder="' + esc(L('ส่งเรียบร้อยแล้ว ขอบคุณ')) + '">' +
      '</div></div>';
    if (!e.isNew) {
      h += '<div class="au-block"><div class="au-bh">' + L('แชร์') + '</div><div class="flt-line"><input class="opt-select" readonly value="' +
        esc(formUrl(f.id)) + '"><button class="btn btn-sm" data-act="fm-link" data-id="' + esc(f.id) + '">' + I('link', 13) + ' ' + L('คัดลอก') + '</button></div>' +
        '<p class="opt-note">' + esc(L(FORM_PUBLIC_NOTE)) + '</p></div>';
    }
    h += '<p class="opt-note">' + L('แตกแขนงได้ลึกสุด {n} ชั้น คำถามที่ซ่อนอยู่ไม่ต้องตอบแม้ตั้งว่าต้องตอบ', { n: S.FORM_DEPTH }) + '</p>';
    h += '<div class="modal-acts"><button class="btn" data-act="fe-back">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="fe-save">' + L('บันทึก') + '</button></div>';
    return h;
  }

  /** อ่านไฟล์ที่เลือกในหน้าส่งฟอร์มเป็น data URI (ไม่เกิน 2 MB ต่อไฟล์) */
  function takeFormFiles(inputEl) {
    var qid = inputEl.dataset.q;
    var files = Array.prototype.slice.call(inputEl.files || []);
    inputEl.value = '';
    if (!state.ff || !files.length) return;
    var cur = [].concat(state.ff.ans[qid] || []);
    var room = S.FORM_FILES_MAX - cur.length;
    files.slice(0, Math.max(0, room)).forEach(function (f) {
      if (f.size > S.FORM_FILE_BYTES) {
        toast(L('ไฟล์นี้ {mb} MB เกิน {n} MB ที่แนบได้', { mb: (f.size / 1048576).toFixed(1), n: 2 }));
        return;
      }
      var fr = new FileReader();
      fr.onload = function () {
        if (!state.ff) return;
        var list = [].concat(state.ff.ans[qid] || []);
        list.push({ name: f.name, url: fr.result, size: f.size, mime: f.type });
        state.ff.ans[qid] = list;
        renderViewBody();
      };
      fr.onerror = function () { toast(L('อ่านไฟล์ไม่สำเร็จ')); };
      fr.readAsDataURL(f);
    });
  }

  /* ---------- ชนิดงานและสถานะ ---------- */

  function openTypes(pid) {
    state.te = { pid: pid, ty: null, isNew: false };
    openModal(typesModal(), true);
  }

  function typesModal() {
    var e = state.te, p = e && S.project(e.pid);
    if (!p) return '';
    if (e.ty) return typeEditModal();
    var canEdit = S.canEditTypes(p.id), list = p.types || [];
    var h = '<h2 class="au-h">' + I('diamond', 17) + ' ' + L('ชนิดงานและสถานะ') + ' — ' + esc(p.name) + '</h2>';
    h += '<p class="opt-note" style="margin-top:0">' + L('ชนิดงานกำหนดเองมีสถานะของตัวเอง (เช่น ใหม่ → กำลังทำ → เสร็จ) สถานะที่ “นับว่าเสร็จ” จะติ๊กงานเสร็จให้ จัดกลุ่ม กรอง และทำคอลัมน์บอร์ดตามสถานะได้') + '</p>';
    if (!list.length) h += '<p class="au-empty">' + L('ยังไม่มีชนิดงานกำหนดเอง') + '</p>';
    h += '<div class="au-list">';
    list.forEach(function (ty) {
      var d = ' data-id="' + esc(ty.id) + '"';
      h += '<div class="au-row"><span class="ty-big">' + esc(ty.icon) + '</span><div class="grow"><b>' + esc(ty.name) + '</b><div class="ty-sts">' +
        ty.statuses.map(function (s) {
          return '<span class="cst-pill" data-tint style="' + global.A11y.tintStyle(esc(s.color)) + '"><i style="background:' + esc(s.color) + '"></i>' +
            esc(s.name) + (s.done ? ' ✓' : '') + '</span>';
        }).join('') + '</div></div><span class="au-row-acts">' +
        (canEdit ? '<button class="btn btn-sm btn-ghost" data-act="ty-edit"' + d + ' title="' + esc(L('แก้ไข')) + '">' + I('pencil', 13) + '</button>' +
          '<button class="btn btn-sm btn-ghost btn-danger" data-act="ty-del"' + d + ' title="' + esc(L('ลบ')) + '">' + I('trash', 13) + '</button>' : '') +
        '</span></div>';
    });
    h += '</div>';
    h += '<label class="opt-lbl">' + L('ชนิดเริ่มต้นของงานใหม่ (“+ เพิ่มงาน” ทุกทาง ฟอร์ม)') + '</label>' +
      '<select class="opt-select" data-act="ty-default"' + (canEdit ? '' : ' disabled') + '>' +
      '<option value="">' + L('ไม่ระบุ (งานทั่วไป)') + '</option>' +
      S.typeChoices(p.id).map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (p.defaultType === c.id ? ' selected' : '') + '>' + esc(c.icon + ' ' + (c.custom ? c.label : L(c.label))) + '</option>';
      }).join('') + '</select>';
    if (canEdit && list.length < S.TYPE_MAX) {
      h += '<div class="opt-acts"><button class="btn btn-sm btn-primary" data-act="ty-new">' + I('plus', 13) + ' ' + L('สร้างชนิดงาน') + '</button></div>';
    }
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    return h;
  }

  function typeEditModal() {
    var e = state.te, ty = e.ty;
    var h = '<h2 class="au-h">' + I('diamond', 17) + ' ' + (e.isNew ? L('สร้างชนิดงาน') : L('แก้ชนิดงาน')) + '</h2>';
    h += '<div class="flt-line te-head"><input class="opt-select te-icon" data-act="te-set" data-k="icon" maxlength="4" value="' + esc(ty.icon) +
      '" title="' + esc(L('ไอคอน / อีโมจิ')) + '"><input class="opt-select" data-act="te-set" data-k="name" maxlength="60" value="' + esc(ty.name) +
      '" placeholder="' + esc(L('ชื่อชนิดงาน เช่น คำขอ บั๊ก คอนเทนต์')) + '"></div>';
    h += '<label class="opt-lbl">' + L('สถานะ (เรียงตามลำดับงาน)') + '</label><div class="te-sts">';
    ty.statuses.forEach(function (s, i) {
      var d = ' data-i="' + i + '"';
      h += '<div class="flt-line te-st"><button class="te-color" data-act="te-st-color"' + d + ' style="background:' + esc(s.color) +
        '" title="' + esc(L('เปลี่ยนสี')) + '"></button>' +
        '<input class="opt-select" data-act="te-st"' + d + ' data-k="name" maxlength="40" value="' + esc(s.name) + '">' +
        '<label class="chk"><input type="checkbox" data-act="te-st"' + d + ' data-k="done" data-t="check"' + (s.done ? ' checked' : '') + '> ' +
        L('นับว่าเสร็จ') + '</label>' +
        (i > 0 ? '<button class="flt-del" data-act="te-st-up"' + d + ' title="' + esc(L('ย้ายขึ้น')) + '">' + I('arrowUp', 13) + '</button>' : '') +
        (ty.statuses.length > 1 ? '<button class="flt-del" data-act="te-st-del"' + d + ' title="' + esc(L('ลบสถานะนี้')) + '">' + I('close', 13) + '</button>' : '') +
        '</div>';
    });
    h += '</div>';
    if (ty.statuses.length < S.STATUS_MAX) {
      h += '<div class="opt-acts"><button class="btn btn-sm btn-ghost" data-act="te-st-add">' + I('plus', 13) + ' ' + L('เพิ่มสถานะ') + '</button></div>';
    }
    h += '<p class="opt-note">' + L('งานที่อยู่ในสถานะที่ถูกลบจะย้ายไปสถานะแรก ติ๊กงานเสร็จ = ย้ายไปสถานะแรกที่ “นับว่าเสร็จ” เปิดงานใหม่ = กลับไปสถานะแรกที่ยังไม่เสร็จ') + '</p>';
    h += '<div class="modal-acts"><button class="btn" data-act="te-back">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="te-save">' + L('บันทึก') + '</button></div>';
    return h;
  }

  /** เมนูเลือกสถานะของงาน (ช่องสถานะในรายการ) — สถานะของชนิดในโปรเจกต์ที่เปิดอยู่ + ชนิดของงานเอง */
  function statusPop(taskId) {
    var t = S.task(taskId);
    if (!t) return '';
    var tys = [], seen = {};
    function add(ty) { if (ty && !seen[ty.id]) { seen[ty.id] = true; tys.push(ty); } }
    add(S.typeOf(t));
    if (state.route.type === 'project') S.projectTypes(state.route.id).forEach(add);
    if (!tys.length) return '<div class="pop-note">' + L('โปรเจกต์นี้ยังไม่มีชนิดงานกำหนดเอง') + '</div>';
    var h = '';
    tys.forEach(function (ty, i) {
      if (i) h += '<div class="pop-sep"></div>';
      h += '<div class="pop-note">' + esc(ty.icon + ' ' + ty.name) + '</div>';
      ty.statuses.forEach(function (s) {
        h += '<button data-act="set-cstatus" data-id="' + esc(t.id) + '" data-v="' + esc(s.id) + '">' + popCheck(t.cstatus === s.id) +
          '<span class="grp-dot" style="background:' + esc(s.color) + '"></span><span class="grow">' + esc(s.name) + '</span>' +
          (s.done ? I('check', 12) : '') + '</button>';
      });
    });
    return h;
  }

  /* ---------- เทมเพลตโปรเจกต์ ---------- */

  function ptCounts(x) {
    var d = x.data || {}, n = 0;
    var walk = function (list) { (list || []).forEach(function (t) { n++; walk(t.subs); }); };
    walk(d.tasks);
    var parts = [L('{n} เซกชัน', { n: (d.sections || []).length }), L('{n} งาน', { n: n })];
    if ((d.forms || []).length) parts.push(L('{n} ฟอร์ม', { n: d.forms.length }));
    if ((d.types || []).length) parts.push(L('{n} ชนิดงาน', { n: d.types.length }));
    if ((d.automations || []).length) parts.push(L('{n} อัตโนมัติ', { n: d.automations.length }));
    return parts.join(' · ');
  }

  function dateFull(iso) { var p = String(iso).split('-'); return (+p[2]) + ' ' + global.I18N.monthsShort()[+p[1] - 1] + ' ' + global.I18N.year(+p[0]); }
  /** ช่องวันที่ในหน้าต่าง: ปุ่มแสดงวันแบบของแอป (พ.ศ.) กดแล้วเปิดตัวเลือกวันที่ตัวเดียวกับงาน ค่าเก็บใน input ซ่อน id เดิม (YYYY-MM-DD) */
  function dateFieldHtml(id, iso) {
    return '<input type="hidden" id="' + esc(id) + '" value="' + esc(iso || '') + '">' +
      '<button type="button" class="inp dp-field" id="' + esc(id) + 'Btn" data-act="dp-field" data-for="' + esc(id) + '">' +
      I('calendar', 14) + '<span>' + esc(iso ? dateFull(iso) : L('เลือกวันที่')) + '</span></button>';
  }

  function ptSaveModal(pid) {
    var p = S.project(pid);
    if (!p) return '';
    var h = '<h2>' + L('บันทึกเป็นเทมเพลตโปรเจกต์') + '</h2>';
    h += '<p class="opt-note" style="margin-top:0">' + L('เก็บเซกชัน ฟิลด์ (ฟิลด์จากคลังเก็บเป็นตัวอ้างอิง) อัตโนมัติ ฟอร์ม ชนิดงาน เทมเพลตงาน และงานพร้อมวันแบบนับจากวันเริ่ม ผู้รับผิดชอบกลายเป็นบทบาทที่เลือกคนตอนใช้') + '</p>';
    h += '<div class="field"><label>' + L('ชื่อเทมเพลต') + '</label><input id="ptsName" maxlength="120" value="' + esc(p.name) + '"></div>';
    h += '<div class="field"><label>' + L('คำอธิบาย') + '</label><input id="ptsDesc" maxlength="1000" value="' + esc(S.plainText(p.description || '').slice(0, 200)) + '"></div>';
    h += '<label class="chk"><input type="checkbox" id="ptsTasks" checked> ' + L('รวมงานและงานย่อย (วันนับจากวันแรกของโปรเจกต์)') + '</label>';
    h += '<label class="chk"><input type="checkbox" id="ptsSkip" checked> ' + L('นับวันแบบข้ามเสาร์-อาทิตย์') + '</label>';
    h += '<label class="chk"><input type="checkbox" id="ptsOrg" checked> ' + L('ทุกคนในองค์กรใช้ได้ (แก้ได้เฉพาะคุณ เพิ่มคนแก้ได้ทีหลัง)') + '</label>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-pt-save" data-project="' + esc(pid) + '">' + L('บันทึกเทมเพลต') + '</button></div>';
    return h;
  }

  function ptShareModal(id) {
    var x = S.projectTemplate(id);
    if (!x) return '';
    var d = ' data-id="' + esc(id) + '"';
    var h = '<h2>' + L('ใครใช้หรือแก้เทมเพลตนี้ได้') + '</h2><div class="pa-name">' + esc(x.icon) + ' ' + esc(x.name) + '</div>';
    h += '<label class="chk"><input type="checkbox" data-act="pt-org"' + d + (x.org ? ' checked' : '') + '> ' +
      L('ทุกคนในองค์กรใช้ได้') + '</label>';
    h += '<p class="opt-note">' + L('“แก้ได้” = เปลี่ยนชื่อ แชร์ และลบได้  “ใช้ได้” = สร้างโปรเจกต์จากเทมเพลตได้อย่างเดียว ผู้ดูแลระบบแก้ได้ทุกเทมเพลต') + '</p>';
    h += '<div class="pa-list">';
    var people = (x.editors || []).map(function (u) { return [u, 'edit']; }).concat((x.users || []).map(function (u) { return [u, 'use']; }));
    people.forEach(function (pp) {
      var u = S.user(pp[0]);
      if (!u) return;
      h += '<div class="pa-row">' + R.avatar(u) + '<div class="grow"><b>' + esc(u.name) + '</b><em>' + esc(u.email || '') + '</em></div>' +
        '<select class="opt-select" data-act="pt-acc"' + d + ' data-user="' + esc(u.id) + '">' +
        [['edit', L('แก้ได้')], ['use', L('ใช้ได้')], ['', L('เอาออก')]].map(function (o) {
          return '<option value="' + o[0] + '"' + (o[0] === pp[1] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
        }).join('') + '</select></div>';
    });
    h += '</div>';
    var have = {};
    people.forEach(function (pp) { have[pp[0]] = true; });
    var rest = S.orgPeople().filter(function (u) { return u.active !== false && !have[u.id]; });
    if (rest.length) {
      h += '<div class="flt-line" style="margin-top:12px"><select class="opt-select" id="ptsUser">' +
        rest.map(function (u) { return '<option value="' + esc(u.id) + '">' + esc(u.name) + '</option>'; }).join('') + '</select>' +
        '<select class="opt-select" id="ptsLevel"><option value="use">' + L('ใช้ได้') + '</option><option value="edit">' + L('แก้ได้') + '</option></select>' +
        '<button class="btn btn-sm btn-primary" data-act="pt-acc-add"' + d + '>' + L('เพิ่ม') + '</button></div>';
    }
    h += '<div class="modal-acts"><button class="btn" data-act="np-step" data-v="gallery">' + L('กลับไปแกลเลอรี') + '</button>' +
      '<button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    return h;
  }

  /* ---------- เทมเพลตงาน ---------- */

  function relText(r) {
    if (!r) return '';
    return L(r.unit === 'workdays' ? '{n} วันทำงานหลังสร้าง' : '{n} วันหลังสร้าง', { n: r.n });
  }

  function templatesModal(secId) {
    state.ttSec = secId || null;
    var pid = state.route.type === 'project' ? state.route.id : null;
    var p = pid ? S.project(pid) : null;
    var list = S.taskTemplatesFor(pid);
    var canStruct = S.can('structure') && (!pid || S.canInProject(pid, 'edit'));
    var h = '<h2>' + L('เทมเพลตงาน') + '</h2>';
    if (secId && p && S.section(pid, secId)) h += '<p class="opt-note" style="margin-top:0">' + esc(L('เพิ่มลงเซกชัน “{s}”', { s: S.section(pid, secId).name })) + '</p>';
    if (!list.length) {
      h += '<div class="au-empty">' + L('ยังไม่มีเทมเพลต — เปิดงานที่ต้องการ กดปุ่ม ⋯ แล้วเลือก “บันทึกเป็นเทมเพลต”') + '</div>';
    }
    [[pid, L('เฉพาะโปรเจกต์นี้')], ['*', L('ใช้ได้ทุกโปรเจกต์')]].forEach(function (g) {
      var rows = list.filter(function (x) { return x.scope === g[0]; });
      if (!rows.length || !g[0]) return;
      h += '<label class="opt-lbl">' + esc(g[1]) + '</label>';
      rows.forEach(function (x) {
        var tt = x.tpl.t || {}, d = ' data-id="' + esc(x.tpl.id) + '"';
        var meta = [L('{n} งานย่อย', { n: (tt.subs || []).length })];
        if (tt.due) meta.push(L('ครบกำหนด') + ' ' + relText(tt.due));
        if (tt.assignee && tt.assignee.mode === 'creator') meta.push(L('มอบให้คนสร้าง'));
        else if (tt.assignee && tt.assignee.mode === 'user' && S.user(tt.assignee.user)) meta.push(S.user(tt.assignee.user).name);
        h += '<div class="mini-row"><div class="grow"><div>' + esc(x.tpl.name) + '</div><div class="sub">' + esc(meta.join(' · ')) + '</div></div>' +
          (p ? '<button class="btn btn-sm btn-primary" data-act="use-template"' + d + (secId ? ' data-section="' + esc(secId) + '"' : '') + '>' + L('ใช้') + '</button>' : '') +
          (canStruct ? '<button class="btn btn-sm" data-act="tt-edit"' + d + '>' + L('แก้') + '</button>' +
            '<button class="btn btn-sm btn-danger" data-act="delete-template"' + d + '>' + L('ลบ') + '</button>' : '') + '</div>';
      });
    });
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    return h;
  }

  function ttSaveModal(taskId) {
    var t = S.task(taskId);
    if (!t) return '';
    var home = S.projectsOfTask(S.rootOf(t).id)[0];
    var h = '<h2>' + L('บันทึกเป็นเทมเพลตงาน') + '</h2>';
    h += '<div class="field"><label>' + L('ชื่อเทมเพลต') + '</label><input id="ttName" maxlength="120" value="' + esc(t.name) + '"></div>';
    h += '<label class="opt-lbl">' + L('ใช้ได้ที่') + '</label>';
    if (home) {
      h += '<label class="chk"><input type="radio" name="ttScope" value="' + esc(home.project.id) + '" checked> ' +
        esc(L('เฉพาะโปรเจกต์ “{p}”', { p: home.project.name })) + '</label>';
    }
    h += '<label class="chk"><input type="radio" name="ttScope" value="*"' + (home ? '' : ' checked') + '> ' + L('ทุกโปรเจกต์') + '</label>';
    h += '<p class="opt-note">' + L('เก็บชื่อ รายละเอียด ชนิด ผู้รับผิดชอบ ผู้ติดตาม แท็ก ค่าฟิลด์ งานย่อย และลำดับก่อนหลังระหว่างงานย่อย วันเก็บเป็น “N วันหลังสร้างงาน” แก้ได้ในหน้าถัดไป') + '</p>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-tt-save" data-id="' + esc(taskId) + '">' + L('บันทึกแล้วแก้ต่อ') + '</button></div>';
    return h;
  }

  function relInputs(path, r) {
    var on = !!r;
    return '<div class="flt-line"><label class="chk"><input type="checkbox" data-act="tte-rel" data-k="' + path + '"' + (on ? ' checked' : '') + '></label>' +
      (on ? '<input type="number" min="0" max="3650" class="opt-select flt-n" data-act="tte" data-k="' + path + '.n" data-t="num" value="' + esc(r.n) + '">' +
        auSel('tte', [['days', L('วัน')], ['workdays', L('วันทำงาน')]], r.unit, ' data-k="' + path + '.unit"') +
        '<span class="au-pre-l">' + L('หลังสร้างงาน') + '</span>' : '<span class="au-pre-l">' + L('ไม่ตั้ง') + '</span>') + '</div>';
  }

  function ttEditModal() {
    var e = state.tte, t = e.t;
    var pid = e.scope !== '*' ? e.scope : (state.route.type === 'project' ? state.route.id : null);
    var p = pid ? S.project(pid) : null;
    var h = '<h2>' + L('แก้เทมเพลตงาน') + '</h2>';
    h += '<div class="field"><label>' + L('ชื่อเทมเพลต') + '</label><input class="opt-select" data-act="tte" data-k="name" maxlength="120" value="' + esc(e.name) + '"></div>';
    h += '<div class="au-block"><div class="au-bh">' + L('งาน') + '</div><div class="au-params">' +
      '<input class="opt-select" data-act="tte" data-k="t.name" maxlength="300" value="' + esc(t.name) + '" placeholder="' + esc(L('ชื่องาน')) + '">' +
      '<textarea class="opt-select au-text" rows="3" data-act="tte" data-k="t.notes" placeholder="' + esc(L('รายละเอียด')) + '">' + esc(t.notes) + '</textarea>' +
      '<label class="opt-lbl">' + L('ชนิดงาน') + '</label>' +
      auSel('tte', S.typeChoices(pid).map(function (c) { return [c.id, c.icon + ' ' + (c.custom ? c.label : L(c.label))]; }), t.ctype || t.type, ' data-k="type"') +
      '<label class="opt-lbl">' + L('ผู้รับผิดชอบ') + '</label><div class="flt-line">' +
      auSel('tte', [['none', L('ยังไม่มอบหมาย')], ['creator', L('คนที่ใช้เทมเพลต')], ['user', L('คนที่เลือก')]], t.assignee.mode, ' data-k="t.assignee.mode"') +
      (t.assignee.mode === 'user' ? auSel('tte', auUsers(), t.assignee.user, ' data-k="t.assignee.user"') : '') + '</div>' +
      '<label class="opt-lbl">' + L('กำหนดส่ง') + '</label>' + relInputs('t.due', t.due) +
      (t.type !== 'milestone' ? '<label class="opt-lbl">' + L('วันเริ่ม') + '</label>' + relInputs('t.start', t.start) : '') +
      '<label class="opt-lbl">' + L('แท็ก (คั่นด้วยจุลภาค)') + '</label><input class="opt-select" data-act="tte" data-k="tags" value="' + esc(t.tags.join(', ')) + '">' +
      '<label class="opt-lbl">' + L('ผู้ติดตาม') + '</label><div class="flt-chips">' +
      S.orgPeople().map(function (u) {
        return '<button class="flt-chip' + (t.followers.indexOf(u.id) >= 0 ? ' on' : '') + '" data-act="tte-fol" data-v="' + esc(u.id) + '">' + esc(u.name) + '</button>';
      }).join('') + '</div>';
    var fs = ((p && p.fields) || []).filter(function (f) { return ['select', 'text', 'number', 'person'].indexOf(f.type) >= 0; });
    if (fs.length) {
      h += '<label class="opt-lbl">' + L('ค่าฟิลด์') + '</label>';
      fs.forEach(function (f) {
        var v = t.fields[f.id], d = ' data-act="tte-field" data-f="' + esc(f.id) + '"';
        h += '<div class="flt-line"><span class="ptu-role">' + esc(f.name) + '</span>';
        if (f.type === 'select') {
          h += '<select class="opt-select"' + d + '><option value="">—</option>' + f.options.map(function (o) {
            return '<option value="' + esc(o.name) + '"' + (v === o.name ? ' selected' : '') + '>' + esc(o.name) + '</option>';
          }).join('') + '</select>';
        } else if (f.type === 'person') {
          h += '<select class="opt-select"' + d + '><option value="">—</option>' + auUsers().map(function (u) {
            return '<option value="' + esc(u[0]) + '"' + (v === u[0] ? ' selected' : '') + '>' + esc(u[1]) + '</option>';
          }).join('') + '</select>';
        } else {
          h += '<input class="opt-select"' + d + (f.type === 'number' ? ' type="number" step="any"' : '') + ' value="' + esc(v == null ? '' : v) + '">';
        }
        h += '</div>';
      });
    }
    h += '</div></div>';
    h += '<div class="au-block"><div class="au-bh">' + L('งานย่อย') + '</div>';
    t.subs.forEach(function (s, i) {
      var d = ' data-i="' + i + '"';
      h += '<div class="au-act"><div class="flt-line"><span class="au-n">' + (i + 1) + '</span>' +
        '<input class="opt-select" data-act="tte-sub"' + d + ' data-k="name" maxlength="300" value="' + esc(s.name) + '">' +
        '<button class="flt-del" data-act="tte-sub-del"' + d + ' title="' + esc(L('ลบ')) + '">' + I('close', 13) + '</button></div>' +
        '<div class="flt-line">' + auSel('tte-sub', [['', L('ยังไม่มอบหมาย')]].concat(auUsers()), s.assignee || '', d + ' data-k="assignee"') +
        '<input type="number" min="0" max="3650" class="opt-select flt-n" data-act="tte-sub"' + d + ' data-k="due" value="' + esc(s.due ? s.due.n : '') +
          '" placeholder="—" title="' + esc(L('ครบกำหนด N วันหลังสร้าง (เว้นว่าง = ไม่ตั้ง)')) + '"><span class="au-pre-l">' + L('วัน') + '</span>' +
        (i > 0 ? auSel('tte-sub', [['', L('ไม่ต้องรองานอื่น')]].concat(t.subs.slice(0, i).map(function (o, j) {
          return [o.k, L('รอ “{t}”', { t: o.name || ('#' + (j + 1)) })];
        })), s.deps[0] || '', d + ' data-k="dep"') : '') + '</div></div>';
    });
    h += '<div class="opt-acts"><button class="btn btn-sm btn-ghost" data-act="tte-sub-add">' + I('plus', 13) + ' ' + L('เพิ่มงานย่อย') + '</button></div></div>';
    h += '<div class="modal-acts"><button class="btn" data-act="tte-back">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="tte-save">' + L('บันทึก') + '</button></div>';
    return h;
  }

  /** ช่องพิมพ์ของตัวแก้ 3b — อัปเดตสำเนาในหน้าจอโดยไม่วาดใหม่ (คืน true ถ้ารับไว้แล้ว) */
  function syncDraft3b(el) {
    var act = el.dataset.act, i = +el.dataset.i;
    if (act === 'ff-ans' && state.ff && (el.tagName === 'TEXTAREA' || el.type === 'text' || el.type === 'number' || !el.type)) {
      state.ff.ans[el.dataset.q] = el.value;
      return true;
    }
    if (state.sb) {
      if (act === 'sb-title') { state.sb.title = el.value; return true; }
      if (act === 'sb-text' && state.sb.blocks[i]) { state.sb.blocks[i].text = el.value; return true; }
      if (act === 'sb-btitle' && state.sb.blocks[i]) { state.sb.blocks[i].title = el.value; return true; }
    }
    if (state.fe && (act === 'fe-set' || act === 'fe-q') && (el.tagName === 'TEXTAREA' || el.type === 'text' || el.type === '')) {
      var k = el.dataset.k;
      if (act === 'fe-set') { state.fe.f[k] = el.value; return true; }
      var it = state.fe.f.items[i];
      if (!it) return true;
      if (k === 'opts') {
        it.opts = el.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
        if (it.opts.length) return true;
      } else it[k] = el.value;
      return true;
    }
    if (state.te && state.te.ty && (act === 'te-set' || act === 'te-st') && el.type === 'text') {
      if (act === 'te-set') state.te.ty[el.dataset.k] = el.value;
      else if (state.te.ty.statuses[i]) state.te.ty.statuses[i].name = el.value;
      return true;
    }
    if (state.tte && (el.type === 'text' || el.tagName === 'TEXTAREA' || (el.type === 'number' && act !== 'tte-sub'))) {
      if (act === 'tte') {
        if (el.dataset.k === 'name') state.tte.name = el.value;
        else if (el.dataset.k === 'tags') state.tte.t.tags = el.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
        else auSet(state.tte, el.dataset.k, auVal(el));
        return true;
      }
      if (act === 'tte-sub' && state.tte.t.subs[i]) { state.tte.t.subs[i][el.dataset.k] = el.value; return true; }
      if (act === 'tte-field') { state.tte.t.fields[el.dataset.f] = el.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value; return true; }
    }
    return false;
  }

  /* ======================================================================
   * 3a — อัตโนมัติ
   *
   * รายการ (เปิด/ปิด ทำสำเนา ลบ) และประวัติการรันอยู่ในหน้าต่างเดียว ตัวแก้ไขเป็นสำเนาในหน้าจอ
   * (state.auto.edit) จนกว่าจะกดบันทึก ช่องเงื่อนไขใช้ fltValueHtml ชุดเดียวกับตัวกรองของโปรเจกต์
   * ทริกเกอร์/การกระทำใหม่ (3b) เพิ่มช่องตั้งค่าใน autoTrigParams / autoActParams / AUTO_ACT_DEFAULT
   * ====================================================================== */

  /** ทริกเกอร์ที่เลือกได้ — ของฟีเจอร์ที่ซ่อนด้วยสวิตช์ใน flags.json ไม่ขึ้น (กฎเดิมที่ใช้อยู่ยังทำงานตามปกติ) */
  function shownTriggers() {
    return S.AUTO_TRIGGERS.filter(function (x) {
      return !(x.id === 'timelog' && !feat('timesheets')) && !(x.id === 'form' && !feat('forms')) &&
        !(x.id === 'approval' && !feat('approvals'));
    });
  }
  function trigDefOf(id) { return S.AUTO_TRIGGERS.filter(function (x) { return x.id === id; })[0] || null; }
  function actDefOf(id) { return S.AUTO_ACTIONS.filter(function (x) { return x.id === id; })[0] || null; }
  function auSecName(pid, sid) { var s = S.section(pid, sid); return s ? s.name : L('(เซกชันถูกลบ)'); }
  function auUserName(id) { var u = S.user(id); return u ? u.name : L('(ไม่พบคน)'); }
  function auFieldOf(pid, fid) {
    var p = S.project(pid);
    return ((p && p.fields) || []).filter(function (f) { return f.id === fid; })[0] || null;
  }
  var AU_FREQ = [['daily', 'ทุกวัน'], ['weekly', 'ทุกสัปดาห์'], ['monthly', 'ทุกเดือน']];
  var AU_VARS_USER = [['creator', 'คนสร้างงาน'], ['triggerer', 'คนที่ทำให้อัตโนมัติทำงาน'], ['assignee', 'ผู้รับผิดชอบเดิม'], ['owner', 'เจ้าของโปรเจกต์'], ['manager', 'หัวหน้าของผู้รับผิดชอบ']];
  var AU_VAR_LABEL = { task: 'ชื่องาน', link: 'ลิงก์งาน', assignee: 'ผู้รับผิดชอบ', creator: 'คนสร้าง',
    triggerer: 'คนที่ทำให้ทำงาน', due: 'กำหนดส่ง', start: 'วันเริ่ม', created: 'วันที่สร้าง',
    project: 'โปรเจกต์', section: 'เซกชัน' };

  /** ทริกเกอร์เป็นประโยคเดียว */
  function trigText(pid, tr) {
    var dd = trigDefOf(tr.type);
    var x2 = global.Auto2 && global.Auto2.trigText(pid, tr);   // QA-B
    if (x2) return x2;
    switch (tr.type) {
      case 'moved': return tr.sec ? L('ย้ายเข้า “{s}”', { s: auSecName(pid, tr.sec) }) : L('ย้ายเซกชัน', { _ctx: 'rule' });
      case 'completed': return tr.v === false ? L('งานถูกเปิดใหม่') : L('งานทำเสร็จ');
      case 'assignee':
        return !tr.user ? L('ผู้รับผิดชอบเปลี่ยน') : tr.user === '@none' ? L('เอาผู้รับผิดชอบออก')
          : L('มอบหมายให้ {u}', { u: auUserName(tr.user) });
      case 'due': return tr.mode === 'set' ? L('ตั้งกำหนดส่ง') : tr.mode === 'cleared' ? L('ลบกำหนดส่ง') : L('กำหนดส่งเปลี่ยน');
      case 'start': return tr.mode === 'set' ? L('ตั้งวันเริ่ม') : tr.mode === 'cleared' ? L('ลบวันเริ่ม') : L('วันเริ่มเปลี่ยน');
      case 'field': {
        var f = auFieldOf(pid, tr.field);
        var fv = tr.val ? (f && f.type === 'person' ? auUserName(tr.val) : tr.val) : '';
        return f ? (fv ? L('{f} เป็น “{v}”', { f: f.name, v: fv }) : L('{f} เปลี่ยน', { f: f.name })) : L('(ฟิลด์ถูกลบ)');
      }
      case 'approval': {
        var st = S.APPROVAL_STATES.filter(function (x) { return x.id === tr.v; })[0];
        return st ? L('สถานะอนุมัติเป็น “{s}”', { s: L(st.label) }) : L('สถานะอนุมัติเปลี่ยน');
      }
      case 'approaching': return L('อีก {n} วันครบกำหนด', { n: tr.days == null ? 1 : tr.days });
      case 'overdue':
        return +tr.n ? L('เลยกำหนด {n} {u}', { n: tr.n, u: tr.unit === 'hours' ? L('ชั่วโมง') : L('วัน') }) : L('เลยกำหนด');
      case 'manual': return L('กดรันเอง') + (tr.label ? ': ' + tr.label : '');
      case 'timelog':
        return (+tr.min ? L('บันทึกเวลาอย่างน้อย {n} นาที', { n: +tr.min }) : L('บันทึกเวลา')) +
          (tr.bill === 'yes' ? ' · ' + L('เก็บเงินได้') : tr.bill === 'no' ? ' · ' + L('ไม่เก็บเงิน') : '');
      case 'form': {
        var tfm = tr.form ? S.formById(tr.form) : null;
        return tr.form ? L('ส่งฟอร์ม “{f}”', { f: tfm ? tfm.f.name : L('(ฟอร์มถูกลบ)') }) : L('มีคนส่งฟอร์ม');
      }
      case 'cstatus': {
        var tsd = tr.v ? S.statusDef(tr.v) : null, tty = tr.ctype ? S.typeDef(tr.ctype) : null;
        if (tr.v) return tsd ? L('สถานะเป็น “{s}”', { s: tsd.st.name }) : L('(สถานะถูกลบ)');
        return tty ? L('สถานะของ {t} เปลี่ยน', { t: tty.name }) : L('สถานะของชนิดงานเปลี่ยน');
      }
      case 'scheduled': {
        var fq = tr.freq || 'daily';
        if (fq === 'weekly') return L('ทุกวัน{d}', { d: global.I18N.dowFull()[+tr.day || 0] });
        if (fq === 'monthly') return L('ทุกวันที่ {d} ของเดือน', { d: tr.day || 1 });
        return L('ทุกวัน');
      }
    }
    return dd ? L(dd.label) : tr.type;
  }

  function dateSpecText(s) {
    var n = +s.n || 0;
    var u = s.unit === 'workdays' ? L('วันทำงาน') : L('วัน');
    var from = { trigger: L('วันที่ทำงาน'), created: L('วันที่สร้าง'), due: L('กำหนดส่ง'), start: L('วันเริ่ม') }[s.from || 'trigger'] || L('ฟิลด์วันที่');
    if (!n) return from;
    return L(s.dir === 'before' ? '{n} {u} ก่อน{f}' : '{n} {u} หลัง{f}', { n: n, u: u, f: from });
  }

  function userSpecText(s) {
    if (s.mode === 'none') return L('ไม่มีผู้รับผิดชอบ');
    if (s.mode === 'rr') return L('หมุนเวียน {n} คน', { n: (s.list || []).length });
    if (s.mode === 'var') {
      var v = (AU_VARS_USER.filter(function (x) { return x[0] === s['var']; })[0] || [])[1];
      return v ? L(v) : L('คนจากฟิลด์');
    }
    return auUserName(s.user);
  }

  /** การกระทำเป็นวลีสั้น */
  function actText(pid, a) {
    var x2 = global.Auto2 && global.Auto2.actText(pid, a);   // QA-B
    if (x2) return x2;
    switch (a.type) {
      case 'section': return a.sec ? L('ย้ายไป “{s}”', { s: auSecName(pid, a.sec) }) : L('ย้ายไปเซกชัน (ยังไม่เลือก)');
      case 'complete': return a.v === false ? L('เปิดงานใหม่') : L('ทำเครื่องหมายเสร็จ');
      case 'assign': return L('มอบหมายให้') + ' ' + userSpecText(a);
      case 'due': return a.mode === 'clear' ? L('ลบกำหนดส่ง') : L('กำหนดส่ง = {d}', { d: dateSpecText(a) });
      case 'start': return a.mode === 'clear' ? L('ลบวันเริ่ม') : L('วันเริ่ม = {d}', { d: dateSpecText(a) });
      case 'field': { var f = auFieldOf(pid, a.field); return L('ตั้ง {f}', { f: f ? f.name : '?' }); }
      case 'comment': return L('เพิ่มความเห็น');
      case 'followers': return L('เพิ่มผู้ติดตาม');
      case 'tag': return L('เพิ่มแท็ก {t}', { t: a.tag || '' });
      case 'untag': return L('เอาแท็ก {t} ออก', { t: a.tag || '' });
      case 'priority': return L('ความสำคัญ = {p}', { p: L(R.prio(a.v).label) });
      case 'create':
        return a.kind === 'task' ? L('สร้างงาน') : a.kind === 'approval' ? L('สร้างงานย่อยขออนุมัติ') : L('สร้างงานย่อย');
      case 'addproj': { var q = S.project(a.pid); return L('เพิ่มเข้า {p}', { p: q ? q.name : '?' }); }
      case 'setstatus': { var asd = S.statusDef(a.v); return asd ? L('ตั้งสถานะเป็น “{s}”', { s: asd.st.name }) : L('(สถานะถูกลบ)'); }
      case 'mtmove': { var ms = S.mtSection(a.sec); return L('ย้ายไป “{s}”', { s: ms ? (ms.id === S.MT_RECENT ? recentLabel() : L(ms.name)) : L('(เซกชันถูกลบ)') }); }
    }
    var d = actDefOf(a.type);
    return d ? L(d.label) : a.type;
  }

  function autoBad(pid, a) { return a.on !== false && pid !== '@me' ? S.autoIssue(pid, a) : null; }

  function autoTitle(pid, a) {
    if (a.name) return a.name;
    var acts = [];
    (a.paths || []).forEach(function (pt) { acts = acts.concat(pt.acts || []); });
    var first = acts[0] ? actText(pid, acts[0]) : L('ยังไม่มีการกระทำ');
    return trigText(pid, a.trigger) + ' → ' + first + (acts.length > 1 ? ' +' + (acts.length - 1) : '');
  }

  /* ---------- รายการ + ประวัติ ---------- */

  function openAuto(pid, opts) {
    if (flagOff('automations')) return;
    opts = opts || {};
    /* UX#13 — ยังไม่มีกฎ (และแก้ได้) = เปิดที่หน้า "เพิ่มอัตโนมัติ" ก่อน */
    var oaTab = opts.tab || (S.automations(pid).length || !S.canEditAutos(pid) ? 'list' : 'gallery');
    state.auto = { pid: pid, tab: oaTab, cat: 'rec', sec: opts.sec || null, edit: null };
    autoOpenModal();
  }

  function autoModalHtml() {
    var st = state.auto;
    if (!st || !st.pid) return '';
    if (st.pid === '@me') return mtAutoModal();
    return st.edit ? autoEditModal() : autoListModal();
  }

  /** โปรเจกต์ปลายทางของ "เพิ่มเข้าโปรเจกต์อื่น" ที่เปิดให้ทั้งองค์กร — เฉพาะเมื่อกฎอยู่ในโปรเจกต์ปิด */
  function autoOrgTargets(pid, a) {
    var p = S.project(pid);
    if (!p || p.visibility !== 'private') return [];
    var out = [];
    (a.paths || []).reduce(function (acc, pt) { return acc.concat(pt.acts || []); }, []).concat(a.els || [])
      .forEach(function (x) {
        var q = x && x.type === 'addproj' ? S.project(x.pid) : null;
        if (q && q.id !== pid && q.visibility !== 'private' && out.indexOf(q) < 0) out.push(q);
      });
    return out;
  }

  /** คนที่อัตโนมัตินี้จะมอบงาน สร้างงานให้ หรือเพิ่มเป็นผู้ติดตาม แบบระบุชื่อตายตัว (รวมรายการหมุนเวียน)
   *  ใช้เตือนตอนบันทึกถ้าคนเหล่านั้นไม่ได้เป็นสมาชิกโปรเจกต์ปิด — ตัวแปร (คนสร้างงาน ฯลฯ) รู้ตอนรันเท่านั้น */
  function autoPeople(a) {
    var out = [], acts = [];
    function spec(s) {
      if (!s) return;
      var m = s.mode || 'user';
      if (m === 'user' && s.user) out.push(s.user);
      else if (m === 'rr') out = out.concat(s.list || []);
    }
    (a.paths || []).forEach(function (pt) { acts = acts.concat(pt.acts || []); });
    acts.concat(a.els || []).forEach(function (x) {
      if (!x) return;
      if (x.type === 'assign') spec(x);
      else if (x.type === 'create') spec(x.assign);
      else if (x.type === 'followers') out = out.concat(x.users || []);
    });
    return out.filter(Boolean);
  }

  /** วาดหน้าต่างอัตโนมัติใหม่โดยไม่เลื่อนกลับขึ้นบน — โฟกัสอยู่ที่ปุ่มเดิม (ดู repaintModal) */
  function refreshAuto() {
    if (!state.auto || !$mdBack.classList.contains('open')) return;
    setModalFull(!!state.auto.edit && state.auto.pid !== '@me');
    repaintModal(autoModalHtml());
  }
  /** สลับหน้าต่างที่เปิดอยู่ระหว่างเต็มจอ (ตัวสร้าง) กับกว้างปกติ (รายการ) โดยไม่ต้องเปิดใหม่ */
  function setModalFull(on) {
    $modal.classList.toggle('full', on);
    $modal.classList.toggle('wide', !on);
    $mdBack.classList.toggle('full', on);
  }
  /** เปิดหน้าต่างอัตโนมัติใหม่ทั้งบาน — ตัวสร้างเต็มจอ รายการกว้างปกติ */
  function autoOpenModal() {
    openModal(autoModalHtml(), state.auto && state.auto.edit && state.auto.pid !== '@me' ? 'full' : true);
  }

  /* Sprint 1A — เขียนเป็นภาษาคนใช้ (เดิม "ไม่มีเซิร์ฟเวอร์คอยปลุก") */
  var AU_TIME_NOTE = 'อัตโนมัติตามเวลา (ใกล้ครบกำหนด เลยกำหนด ตามกำหนดเวลา) ทำงานเมื่อมีคนเปิด Orbit อยู่ ตรวจทุก 5 นาที ถ้าช่วงนั้นไม่มีใครเปิด จะทำตามหลังทันทีที่มีคนเปิด และแต่ละรอบทำครั้งเดียวแม้หลายคนเปิดพร้อมกัน';

  /** วันของการรันตามเวลาเครื่อง (at เป็น ISO แบบ UTC) — ใช้กับ "รันล่าสุด วันนี้/เมื่อวาน/3 ธ.ค." */
  function auRunDay(at) {
    var d = new Date(at);
    if (isNaN(d)) return '';
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    return R.fmtDate(d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()));
  }

  /* ธ.ค. 2026 — แบบ Asana (เจ้าของระบบ: "หน้า automation เรา too complex"):
   * รายการ = แถวละกฎ กดแถวเปิดตัวสร้าง · "+ เพิ่ม" = หน้า "เพิ่มอัตโนมัติ" (หมวดซ้าย การ์ดขวา) · ประวัติการรันอยู่ท้ายหน้าต่าง */
  function autoListModal() {
    var st = state.auto, pid = st.pid, p = S.project(pid);
    if (!p) return '';
    var canEdit = S.canEditAutos(pid);
    var all = S.automations(pid);
    var back = function (label) {
      return '<button class="ab-ic au-back" data-act="auto-tab" data-v="list" title="' + esc(label) + '" aria-label="' + esc(label) + '">' + I('arrowLeft', 16) + '</button>';
    };
    var foot = '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    if (st.tab === 'gallery' && canEdit) {
      var gSec = st.sec ? auSecName(pid, st.sec) : '';
      return '<div class="au-head"><h2 class="au-h">' + (all.length ? back(L('กลับไปรายการอัตโนมัติ')) : '') + L('เพิ่มอัตโนมัติ') + '</h2>' +
        (gSec ? '<span class="au-for">' + esc(L('สำหรับเซกชัน “{s}”', { s: gSec })) + '</span>' : '') + '</div>' +
        global.Auto2.galleryHtml(pid, st.cat || 'rec') + foot;
    }
    if (st.tab === 'runs') {
      return '<div class="au-head"><h2 class="au-h">' + back(L('กลับไปรายการอัตโนมัติ')) + L('ประวัติการรัน') + '</h2></div>' + autoRunsHtml(pid) + foot;
    }
    var h = '<div class="au-head"><h2 class="au-h">' + I('bolt', 17) + ' ' + L('ระบบอัตโนมัติ') + '</h2>' +
      (canEdit ? '<button class="btn btn-sm" data-act="auto-tab" data-v="gallery">' + I('plus', 13) + ' ' + L('เพิ่ม') + '</button>' : '') + '</div>';
    var list = st.sec ? all.filter(function (a) { return S.autoTouchesSection(a, st.sec); }) : all;
    h += '<div class="au-sub-h"><b>' + L('ในโปรเจกต์นี้') + '</b><span>' + L('ทำงานเมื่อมีความเคลื่อนไหวในโปรเจกต์นี้') + '</span></div>';
    if (st.sec) {
      h += '<div class="au-filter">' + I('filter', 12) + ' ' + L('เฉพาะอัตโนมัติที่เกี่ยวกับ “{s}”', { s: esc(auSecName(pid, st.sec)) }) +
        ' <button class="as-link" data-act="auto-sec-clear">' + L('ดูทั้งหมด') + '</button></div>';
    }
    if (!list.length) {
      h += '<p class="au-empty">' + (st.sec ? L('เซกชันนี้ยังไม่มีอัตโนมัติ') : canEdit ? L('ยังไม่มีอัตโนมัติ กด “+ เพิ่ม” เพื่อเริ่ม') : L('ยังไม่มีอัตโนมัติในโปรเจกต์นี้')) + '</p>';
    }
    var runs = S.autoRuns(pid);
    h += '<div class="au-list au-items">';
    list.forEach(function (a) {
      var last = runs.filter(function (r) { return r.a === a.id; })[0];   // S.autoRuns ล่าสุดอยู่หน้า
      var stTxt = (a.on ? L('เปิดใช้งาน') : L('ปิดอยู่')) + ' · ' + (last ? L('รันล่าสุด {t}', { t: auRunDay(last.at) }) : L('ยังไม่เคยรัน'));
      var bad = autoBad(pid, a), ttl = autoTitle(pid, a);
      var inner = '<span class="au-item-ic">' + I('checkCircle', 18) + '</span><span class="grow"><b>' + esc(ttl) + '</b>' +
        '<span class="au-st' + (a.on ? ' on' : '') + '">' + esc(stTxt) + '</span>' +
        (a.autoOff && !a.on ? '<span class="au-off-badge">' + esc(L(a.autoOff)) + '</span>' : '') +
        (bad ? '<span class="au-warn">' + I('alert', 12) + ' ' + esc(L('ต้องแก้: {m}', { m: L(bad) })) + '</span>' : '') + '</span>';
      /* ธ.ค. 2026 — แต่ละแถวมีสวิตช์เปิด/ปิด ปุ่มแก้ไข และปุ่มลบ ไม่ต้องเข้าตัวสร้างก่อน (กดที่ข้อความ = แก้ไขเหมือนเดิม) */
      var aid = esc(a.id);
      h += canEdit
        ? '<div class="au-item has-acts' + (a.on ? '' : ' off') + '">' +
          '<button class="au-item-main" data-act="auto-edit" data-auto="' + aid + '" title="' + esc(ttl) + '">' + inner + '</button>' +
          '<span class="au-item-acts">' +
          '<button class="switch' + (a.on ? ' on' : '') + '" data-act="auto-toggle" data-auto="' + aid + '" role="switch" aria-checked="' + (a.on ? 'true' : 'false') +
          '" title="' + esc(a.on ? L('ปิดใช้งาน') : L('เปิดใช้งาน')) + '" aria-label="' + esc(L('เปิดใช้งาน “{s}”', { s: ttl })) + '"><i></i></button>' +
          '<button class="ab-ic" data-act="auto-edit" data-auto="' + aid + '" title="' + esc(L('แก้ไข')) + '" aria-label="' + esc(L('แก้ไข “{s}”', { s: ttl })) + '">' + I('pencil', 15) + '</button>' +
          '<button class="ab-ic au-del" data-act="auto-del" data-auto="' + aid + '" title="' + esc(L('ลบ')) + '" aria-label="' + esc(L('ลบ “{s}”', { s: ttl })) + '">' + I('trash', 15) + '</button>' +
          '</span></div>'
        : '<div class="au-item' + (a.on ? '' : ' off') + '" title="' + esc(ttl) + '">' + inner + '</div>';
    });
    h += '</div>';
    if (!canEdit) {
      h += '<p class="opt-note">' + L('คุณดูได้อย่างเดียว คนที่แก้โปรเจกต์ได้เป็นคนสร้างและแก้อัตโนมัติ แต่สิ่งที่คุณทำกับงาน (เช่น แสดงความเห็น) ยังปลุกอัตโนมัติได้ และกดรันอัตโนมัติแบบ “กดรันเอง” ได้จากเมนูของงาน') + '</p>';
    }
    return h + '<div class="modal-acts">' + (runs.length ? '<button class="btn btn-ghost au-hist" data-act="auto-tab" data-v="runs">' + I('clock', 13) + ' ' + L('ประวัติการรัน') + '</button>' : '') +
      '<button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
  }

  function autoRunsHtml(pid, limit, only) {
    var runs = S.autoRuns(pid).filter(function (r) { return !only || r.a === only; }).slice(0, limit || 200);
    if (!runs.length) return '<p class="au-empty">' + L('ยังไม่มีการรัน') + '</p>';
    var LBL = { ok: ['สำเร็จ', 'ok'], err: ['ผิดพลาด', 'err'], loop: ['หยุดกันวน', 'warn'] };
    var h = '<div class="au-runs">';
    runs.forEach(function (r) {
      var a = pid === '@me' ? null : S.automation(pid, r.a);
      var nm = a ? autoTitle(pid, a) : (r.an || L('(อัตโนมัติถูกลบ)'));
      var lb = LBL[r.s] || LBL.ok;
      var by = S.user(r.by);
      var tk = r.t && S.task(r.t);
      h += '<div class="au-run"><span class="au-pill ' + lb[1] + '">' + L(lb[0], { _ctx: 'run' }) + '</span><div class="grow">' +
        '<div class="au-run-t"><b>' + esc(nm) + '</b>' +
        (r.t ? ' · ' + (tk ? '<button class="as-link" data-act="open-task" data-id="' + esc(r.t) + '">' + esc(tk.name) + '</button>'
          : '<span class="au-gone">' + esc(r.tn || '') + ' ' + L('(ลบแล้ว)') + '</span>') : '') + '</div>' +
        '<div class="sub">' + esc(R.fmtExact(r.at)) +
        (by ? ' · ' + esc(by.name) : '') + ' · ' + L('{n} การกระทำ', { n: r.n || 0 }) +
        (r.p === -1 ? ' · ' + L('เส้นทาง “อื่น ๆ”') : r.p > 0 ? ' · ' + L('เส้นทาง {n}', { n: r.p + 1 }) : '') + '</div>' +
        (global.Auto2 ? global.Auto2.runExtra(pid, r) : '') +
        (r.nt ? r.nt.map(function (n) { return '<div class="au-note">' + esc(L(n.k, n.p)) + '</div>'; }).join('') : '') +
        (r.e ? '<div class="au-err">' + esc(L(r.e, r.ep || undefined)) + '</div>' : '') +
        '</div></div>';
    });
    return h + '</div>';
  }

  /* ---------- ตัวแก้ไข ---------- */

  var AUTO_ACT_DEFAULT = {
    /* ไม่เดาเซกชันแรกให้เอง — ดู S.autoDefaultSection (ว่าง = ต้องเลือกก่อนเผยแพร่) */
    section:   function (pid) {
      var au = state.auto || {};
      return { sec: S.autoDefaultSection(pid, au.sec, au.edit && au.edit.a ? au.edit.a.trigger : null) };
    },
    complete:  function () { return { v: true }; },
    assign:    function () { return { mode: 'user', user: S.db.currentUserId }; },
    due:       function () { return { mode: 'rel', n: 3, unit: 'workdays', dir: 'after', from: 'trigger' }; },
    start:     function () { return { mode: 'rel', n: 0, unit: 'days', dir: 'after', from: 'trigger' }; },
    field:     function (pid) {
      var f = ((S.project(pid) || {}).fields || []).filter(function (x) { return x.type !== 'id'; })[0];
      return { field: f ? f.id : '', value: f && f.type === 'multi' ? [] : '' };
    },
    comment:   function () { return { text: '' }; },
    followers: function () { return { users: [], vars: [] }; },
    tag:       function () { return { tag: '' }; },
    untag:     function () { return { tag: '' }; },
    priority:  function () { return { v: 'high' }; },
    create:    function () {
      return { kind: 'subtask', name: '', notes: '', sec: '', assign: { mode: 'none' },
               due: { on: false, n: 1, unit: 'workdays', dir: 'after', from: 'trigger' } };
    },
    addproj:   function () { return { pid: '', sec: '' }; },
    mtmove:    function () { return { sec: 'today' }; },
    setstatus: function (pid) { var o = auStatusOpts(pid)[0]; return { v: o ? o[0] : '' }; }
  };

  function autoNewAct(pid, type) {
    var mk = AUTO_ACT_DEFAULT[type];
    var a = mk ? mk(pid) : (global.Auto2 && global.Auto2.newAct(pid, type)) || {};
    a.type = type;
    return a;
  }

  function autoNewTrig(pid, type, sec) {
    var tr = { type: type };
    if (type === 'moved') tr.sec = sec || '';
    if (type === 'completed') tr.v = true;
    if (type === 'approaching') tr.days = 1;
    if (type === 'overdue') { tr.n = 0; tr.unit = 'days'; }
    if (type === 'manual') tr.label = '';
    if (type === 'form') tr.form = '';
    if (type === 'cstatus') { tr.ctype = ''; tr.v = ''; }
    if (type === 'timelog') { tr.min = 0; tr.bill = ''; }
    if (type === 'scheduled') { tr.freq = 'weekly'; tr.day = 1; tr.scope = 'once'; }
    if (type === 'due' || type === 'start') tr.mode = 'any';
    if (type === 'field') {
      var f = ((S.project(pid) || {}).fields || []).filter(function (x) { return x.type !== 'id'; })[0];
      tr.field = f ? f.id : ''; tr.val = '';
    }
    return tr;
  }

  /* ธ.ค. 2026 — ตัวสร้างแบบ Asana: sel = การ์ดที่เลือก (แผงขวา) · next = เมนู "อะไรเกิดขึ้นต่อ?" ที่กางอยู่
   * br = แสดงเป็นทางแยก (มีเงื่อนไข/หลายเส้นทาง/อื่น ๆ) · tab = สร้าง | ความเคลื่อนไหว · zoom = ย่อขยายผัง */
  function autoEditStart(pid, a, isNew) {
    var c = S.clone(a);
    state.auto.edit = { pid: pid, a: c, isNew: !!isNew, sel: null, next: null, br: abBranchy(c), tab: 'build', zoom: 1 };
    refreshAuto();
  }

  function auSel(act, options, cur, d) { return optSelect(act, options, cur == null ? '' : String(cur), d); }
  function auUsers(withNone) {
    return S.orgPeople()
      .map(function (u) { return [u.id, u.name + (S.isAway(u.id) ? ' · ' + L('ไม่อยู่') : '')]; });
  }
  function auSecOpts(pid, anyLabel) {
    var p = S.project(pid);
    var out = anyLabel ? [['', anyLabel]] : [];
    return out.concat(((p && p.sections) || []).map(function (s) { return [s.id, s.name]; }));
  }
  /** สถานะของชนิดงานในโปรเจกต์ [[id, "ชนิด · สถานะ"]] (ระบุ ctype = เฉพาะชนิดนั้น) */
  function auStatusOpts(pid, ctype) {
    var out = [];
    S.projectTypes(pid).forEach(function (ty) {
      if (ctype && ty.id !== ctype) return;
      ty.statuses.forEach(function (s) { out.push([s.id, ty.name + ' · ' + s.name + (s.done ? ' ✓' : '')]); });
    });
    return out;
  }
  function auDateFields(pid) {
    var p = S.project(pid);
    return ((p && p.fields) || []).filter(function (f) { return f.type === 'date'; });
  }

  /* QA-B — ส่วนขยายตัวสร้างกฎ (app/autos2.js) ใช้ตัวช่วยชุดเดียวกับตัวแก้ไขเดิม */
  if (global.Auto2) {
    global.Auto2.init({
      L: L, esc: esc, auSel: auSel, auUsers: auUsers, auSecOpts: auSecOpts, auSecName: auSecName, auUserName: auUserName,
      auUserSpec: auUserSpec, auDateSpec: auDateSpec, auVarChips: auVarChips,
      trigText: trigText, actText: actText, trigDefOf: trigDefOf, actDefOf: actDefOf, I: I
    });
  }

  /** ช่องของทริกเกอร์ (data-act="ae-tp" data-k) */
  function autoTrigParams(pid, tr) {
    var d = function (k) { return ' data-k="' + k + '"'; };
    var p = S.project(pid);
    switch (tr.type) {
      case 'moved': return auSel('ae-tp', auSecOpts(pid, L('เซกชันใดก็ได้')), tr.sec, d('sec'));
      case 'completed': return auSel('ae-tp', [['1', L('ทำเสร็จ')], ['0', L('เปิดใหม่')]], tr.v === false ? '0' : '1', d('v') + ' data-t="bool"');
      case 'assignee':
        return auSel('ae-tp', [['', L('เปลี่ยนเป็นใครก็ได้')], ['@none', L('ไม่มีผู้รับผิดชอบ')]].concat(auUsers()), tr.user, d('user'));
      case 'due': case 'start':
        return auSel('ae-tp', [['any', L('เปลี่ยนแบบใดก็ได้')], ['set', L('ถูกตั้งหรือเลื่อน')], ['cleared', L('ถูกลบ')]], tr.mode || 'any', d('mode'));
      case 'field': {
        var fs = ((p && p.fields) || []).filter(function (f) { return f.type !== 'id'; });
        if (!fs.length) return '<div class="flt-none">' + L('โปรเจกต์นี้ยังไม่มีฟิลด์') + '</div>';
        var f = auFieldOf(pid, tr.field) || fs[0];
        var h = auSel('ae-tp', fs.map(function (x) { return [x.id, x.name]; }), f.id, d('field'));
        if (f.type === 'select' || f.type === 'multi') {
          /* UX ธ.ค. ข้อ 2 — เทมเพลตหาค่าที่ตรงไม่เจอ: ต้องเลือกค่าเอง ("ค่าใดก็ได้" จะทำให้กฎทำงานทุกครั้งที่ค่าเปลี่ยน) */
          var needV = !!(state.auto.edit && state.auto.edit.a && state.auto.edit.a._needVal && !tr.val);
          h += auSel('ae-tp', [['', needV ? L('— เลือกค่า —') : L('ค่าใดก็ได้')]].concat((f.options || []).map(function (o) { return [o.name, o.name]; })), tr.val, d('val') + (needV ? ' aria-invalid="true"' : ''));
          if (needV) h += '<div class="au-need">' + esc(L('เลือกค่าที่ทำให้กฎนี้ทำงาน (ฟิลด์นี้ไม่มีค่าที่แปลว่าอนุมัติ/ผ่าน)')) + '</div>';
        } else if (f.type === 'person') {
          h += auSel('ae-tp', [['', L('ใครก็ได้')]].concat(auUsers()), tr.val, d('val'));
        }
        return h;
      }
      case 'approval':
        return auSel('ae-tp', [['', L('สถานะใดก็ได้')]].concat(S.APPROVAL_STATES.map(function (x) { return [x.id, L(x.label)]; })), tr.v, d('v'));
      case 'approaching':
        return '<div class="flt-val">' + L('ก่อนครบกำหนด') + ' <input type="number" min="0" max="365" class="opt-select flt-n" data-act="ae-tp"' +
          d('days') + ' data-t="num" value="' + esc(tr.days == null ? 1 : tr.days) + '"> ' + L('วัน') + '</div>';
      case 'overdue':
        return '<div class="flt-val">' + L('เลยกำหนดไป') + ' <input type="number" min="0" max="8760" class="opt-select flt-n" data-act="ae-tp"' +
          d('n') + ' data-t="num" value="' + esc(tr.n || 0) + '">' +
          auSel('ae-tp', [['days', L('วัน')], ['hours', L('ชั่วโมง')]], tr.unit || 'days', d('unit')) + '</div>';
      case 'manual':
        return '<input class="opt-select" data-act="ae-tp"' + d('label') + ' maxlength="60" value="' + esc(tr.label || '') +
          '" placeholder="' + esc(L('ชื่อปุ่ม เช่น ส่งตรวจ')) + '">';
      /* 3b — ฟอร์ม และสถานะของชนิดงานกำหนดเอง */
      case 'timelog':
        return '<div class="flt-val">' + L('อย่างน้อย') + ' <input type="number" min="0" max="1440" class="opt-select flt-n" data-act="ae-tp"' +
          d('min') + ' data-t="num" value="' + esc(tr.min || 0) + '"> ' + L('นาที') + '</div>' +
          auSel('ae-tp', [['', L('เก็บเงินได้หรือไม่ก็ได้')], ['yes', L('เฉพาะเวลาที่เก็บเงินได้')], ['no', L('เฉพาะเวลาที่ไม่เก็บเงิน')]], tr.bill || '', d('bill'));
      case 'form':
        return auSel('ae-tp', [['', L('ฟอร์มใดก็ได้ของโปรเจกต์นี้')]].concat(((p && p.forms) || []).map(function (f) { return [f.id, f.name]; })), tr.form, d('form'));
      case 'cstatus': {
        var tys = S.projectTypes(pid);
        if (!tys.length) return '<div class="flt-none">' + L('โปรเจกต์นี้ยังไม่มีชนิดงานกำหนดเอง') + '</div>';
        return auSel('ae-tp', [['', L('ชนิดใดก็ได้')]].concat(tys.map(function (ty) { return [ty.id, ty.icon + ' ' + ty.name]; })), tr.ctype, d('ctype')) +
          auSel('ae-tp', [['', L('เปลี่ยนเป็นสถานะใดก็ได้')]].concat(auStatusOpts(pid, tr.ctype)), tr.v, d('v'));
      }
      case 'scheduled': {
        var h2 = auSel('ae-tp', AU_FREQ.map(function (x) { return [x[0], L(x[1])]; }), tr.freq || 'daily', d('freq'));
        if (tr.freq === 'weekly') {
          h2 += auSel('ae-tp', global.I18N.dowFull().map(function (n, i) { return [String(i), n]; }), String(+tr.day || 0), d('day') + ' data-t="num"');
        } else if (tr.freq === 'monthly') {
          var days = []; for (var i = 1; i <= 31; i++) days.push([String(i), L('วันที่ {d}', { d: i })]);
          h2 += auSel('ae-tp', days, String(+tr.day || 1), d('day') + ' data-t="num"');
        }
        h2 += auSel('ae-tp', [['once', L('ทำครั้งเดียว (เช่น สร้างงาน)')], ['tasks', L('ทำกับทุกงานที่ยังไม่เสร็จที่ตรงเงื่อนไข')]], tr.scope || 'once', d('scope'));
        return h2 + '<div class="opt-note au-hint">' + esc(L('ทำงานครั้งแรกที่มีคนเปิด Orbit ในวันนั้น (ยังตั้งเวลาเป็นชั่วโมงไม่ได้)')) + '</div>';
      }
    }
    return '';
  }

  /** ช่องคน: โหมด + คน/ตัวแปร/รายการหมุนเวียน  pre = คำนำหน้าคีย์ (เช่น 'assign.') */
  function auUserSpec(pid, s, d, pre, allowRR) {
    pre = pre || '';
    var modes = [['user', L('คนที่เลือก')], ['var', L('จากงาน')]];
    if (allowRR) modes.push(['rr', L('หมุนเวียนในรายชื่อ')]);
    modes.push(['none', L('ไม่มีผู้รับผิดชอบ')]);
    var mode = s.mode || 'user';
    var h = '<div class="flt-line">' + auSel('ae-ap', modes, mode, d + ' data-k="' + pre + 'mode"');
    if (mode === 'user') h += auSel('ae-ap', auUsers(), s.user, d + ' data-k="' + pre + 'user"');
    if (mode === 'var') {
      var vars = AU_VARS_USER.map(function (x) { return [x[0], L(x[1])]; });
      ((S.project(pid) || {}).fields || []).forEach(function (f) { if (f.type === 'person') vars.push(['field:' + f.id, f.name]); });
      h += auSel('ae-ap', vars, s['var'] || 'creator', d + ' data-k="' + pre + 'var"');
    }
    h += '</div>';
    if (mode === 'rr') {
      var cur = s.list || [];
      h += '<div class="flt-chips">' + S.orgPeople().map(function (u) {
        var on = cur.indexOf(u.id) >= 0;
        return '<button class="flt-chip' + (on ? ' on' : '') + '" data-act="ae-ap-chip"' + d + ' data-k="' + pre + 'list" data-v="' + esc(u.id) + '">' +
          esc(u.name) + (S.isAway(u.id) ? ' <em class="au-away">' + L('ไม่อยู่') + '</em>' : '') + '</button>';
      }).join('') + '</div><div class="opt-note au-hint">' + L('แจกงานวนไปตามลำดับ ข้ามคนที่ตั้งสถานะไม่อยู่ครอบวันนี้') + '</div>';
    }
    return h;
  }

  /** ช่องวันแบบสัมพัทธ์: N วัน/วันทำงาน ก่อน/หลัง วันตั้งต้น */
  function auDateSpec(pid, s, d, pre) {
    pre = pre || '';
    var froms = [['trigger', L('วันที่อัตโนมัติทำงาน')], ['created', L('วันที่สร้างงาน')], ['due', L('กำหนดส่ง')], ['start', L('วันเริ่ม')]];
    auDateFields(pid).forEach(function (f) { froms.push(['field:' + f.id, f.name]); });
    return '<div class="flt-val au-date"><input type="number" min="0" max="3650" class="opt-select flt-n" data-act="ae-ap"' + d +
      ' data-k="' + pre + 'n" data-t="num" value="' + esc(s.n || 0) + '">' +
      auSel('ae-ap', [['days', L('วัน')], ['workdays', L('วันทำงาน')]], s.unit || 'days', d + ' data-k="' + pre + 'unit"') +
      auSel('ae-ap', [['after', L('หลัง')], ['before', L('ก่อน')]], s.dir || 'after', d + ' data-k="' + pre + 'dir"') +
      auSel('ae-ap', froms, s.from || 'trigger', d + ' data-k="' + pre + 'from"') + '</div>';
  }

  /** ปุ่มแทรกตัวแปรลงช่องข้อความ */
  function auVarChips(pid, d, k) {
    var h = '<div class="au-vars"><span>' + L('ตัวแปร') + '</span>';
    S.AUTO_VARS.forEach(function (v) {
      h += '<button class="flt-chip" data-act="ae-var"' + d + ' data-k="' + k + '" data-v="{' + v + '}" title="{' + v + '}">' +
        esc(L(AU_VAR_LABEL[v] || v)) + '</button>';
    });
    ((S.project(pid) || {}).fields || []).forEach(function (f) {
      h += '<button class="flt-chip" data-act="ae-var"' + d + ' data-k="' + k + '" data-v="{field:' + esc(f.name) + '}">' + esc(f.name) + '</button>';
    });
    return h + '</div>';
  }

  /** ช่องของการกระทำ (data-act="ae-ap" data-k) */
  function autoActParams(pid, a, d) {
    var p = S.project(pid);
    var k = function (key) { return d + ' data-k="' + key + '"'; };
    switch (a.type) {
      /* UX ธ.ค. ข้อ 2 — ยังไม่ได้เลือกเซกชัน: ไม่แสดงเซกชันแรกเหมือนเลือกแล้ว (ค่าจริงว่าง บันทึกไปก็ย้ายไม่ได้) */
      case 'section': return auSel('ae-ap', (a.sec ? [] : [['', L('— เลือกเซกชัน —')]]).concat(auSecOpts(pid)), a.sec, k('sec') + (a.sec ? '' : ' aria-invalid="true"'));
      case 'complete': return auSel('ae-ap', [['1', L('ทำเครื่องหมายเสร็จ')], ['0', L('เปิดงานใหม่')]], a.v === false ? '0' : '1', k('v') + ' data-t="bool"');
      case 'assign': return auUserSpec(pid, a, d, '', true);
      case 'due': case 'start':
        return auSel('ae-ap', [['rel', L('นับจากวัน')], ['clear', L('ลบวันออก')]], a.mode || 'rel', k('mode')) +
          (a.mode === 'clear' ? '' : auDateSpec(pid, a, d, ''));
      case 'field': {
        var fs = ((p && p.fields) || []).filter(function (f) { return f.type !== 'id'; });
        if (!fs.length) return '<div class="flt-none">' + L('โปรเจกต์นี้ยังไม่มีฟิลด์') + '</div>';
        var f = auFieldOf(pid, a.field) || fs[0];
        var h = auSel('ae-ap', fs.map(function (x) { return [x.id, x.name]; }), f.id, k('field'));
        if (f.type === 'select') {
          h += auSel('ae-ap', [['', L('(ล้างค่า)')]].concat((f.options || []).map(function (o) { return [o.name, o.name]; })), a.value, k('value'));
        } else if (f.type === 'multi') {
          var cur = [].concat(a.value || []);
          h += '<div class="flt-chips">' + (f.options || []).map(function (o) {
            return '<button class="flt-chip' + (cur.indexOf(o.name) >= 0 ? ' on' : '') + '" data-act="ae-ap-chip"' + k('value') +
              ' data-v="' + esc(o.name) + '"><i class="flt-dot" style="background:' + esc(o.color || '#9ca0a8') + '"></i>' + esc(o.name) + '</button>';
          }).join('') + '</div>';
        } else if (f.type === 'person') {
          var pm = a.mode || 'user';
          h += '<div class="flt-line">' + auSel('ae-ap', [['user', L('คนที่เลือก')], ['var', L('จากงาน')], ['none', L('(ล้างค่า)')]], pm, k('mode'));
          if (pm === 'user') h += auSel('ae-ap', auUsers(), a.value, k('value'));
          if (pm === 'var') h += auSel('ae-ap', AU_VARS_USER.map(function (x) { return [x[0], L(x[1])]; }), a['var'] || 'creator', k('var'));
          h += '</div>';
        } else if (f.type === 'date') {
          h += auSel('ae-ap', [['rel', L('นับจากวัน')], ['clear', L('(ล้างค่า)')]], a.mode || 'rel', k('mode')) +
            (a.mode === 'clear' ? '' : auDateSpec(pid, a, d, ''));
        } else if (f.type === 'number') {
          h += '<input type="number" step="any" class="opt-select" data-act="ae-ap"' + k('value') + ' value="' + esc(a.value == null ? '' : a.value) + '">';
        } else {
          h += '<input class="opt-select" data-act="ae-ap"' + k('value') + ' value="' + esc(a.value || '') + '" placeholder="' +
            esc(L('ข้อความ ใส่ตัวแปรได้ เช่น {task}')) + '">' + auVarChips(pid, d, 'value');
        }
        return h;
      }
      case 'comment':
        return '<textarea class="opt-select au-text" rows="3" data-act="ae-ap"' + k('text') + ' placeholder="' +
          esc(L('เช่น {assignee} ช่วยตรวจ {task} ก่อน {due} ด้วยครับ')) + '">' + esc(a.text || '') + '</textarea>' + auVarChips(pid, d, 'text');
      case 'followers': {
        var us = a.users || [], vs = a.vars || [];
        return '<div class="flt-chips">' + AU_VARS_USER.map(function (x) {
          return '<button class="flt-chip' + (vs.indexOf(x[0]) >= 0 ? ' on' : '') + '" data-act="ae-ap-chip"' + k('vars') + ' data-v="' + x[0] + '">' + esc(L(x[1])) + '</button>';
        }).join('') + S.orgPeople().map(function (u) {
          return '<button class="flt-chip' + (us.indexOf(u.id) >= 0 ? ' on' : '') + '" data-act="ae-ap-chip"' + k('users') + ' data-v="' + esc(u.id) + '">' + esc(u.name) + '</button>';
        }).join('') + '</div>';
      }
      case 'tag': case 'untag':
        return '<input class="opt-select" list="auTags" data-act="ae-ap"' + k('tag') + ' maxlength="40" value="' + esc(a.tag || '') + '" placeholder="' + esc(L('ชื่อแท็ก')) + '">' +
          '<datalist id="auTags">' + S.allTags().map(function (t) { return '<option value="' + esc(t) + '">'; }).join('') + '</datalist>';
      case 'priority':
        return auSel('ae-ap', S.PRIORITIES.map(function (x) { return [x.id, L(x.label)]; }), a.v || 'high', k('v'));
      case 'create': {
        var kinds = [['subtask', L('งานย่อยของงานนี้')], ['approval', L('งานย่อยขออนุมัติ')], ['task', L('งานใหม่ในโปรเจกต์นี้')]]
          .filter(function (o) { return o[0] !== 'approval' || feat('approvals') || a.kind === 'approval'; });
        var h3 = auSel('ae-ap', kinds, a.kind || 'subtask', k('kind'));
        h3 += '<input class="opt-select au-gap" data-act="ae-ap"' + k('name') + ' maxlength="300" value="' + esc(a.name || '') + '" placeholder="' + esc(L('ชื่องาน เช่น ตรวจ {task}')) + '">' +
          auVarChips(pid, d, 'name');
        h3 += '<textarea class="opt-select au-text au-gap" rows="2" data-act="ae-ap"' + k('notes') + ' placeholder="' + esc(L('รายละเอียด (ไม่บังคับ) ใส่ {link} เพื่อลิงก์กลับ')) + '">' + esc(a.notes || '') + '</textarea>';
        if (a.kind === 'task') h3 += '<label class="opt-lbl">' + L('เซกชัน') + '</label>' + auSel('ae-ap', auSecOpts(pid, L('เซกชันเดียวกับงานที่ทำให้ทำงาน')), a.sec, k('sec'));
        h3 += '<label class="opt-lbl">' + L('ผู้รับผิดชอบ') + '</label>' + auUserSpec(pid, a.assign || { mode: 'none' }, d, 'assign.', true);
        var du = a.due || {};
        h3 += '<label class="chk au-gap"><input type="checkbox" data-act="ae-ap"' + k('due.on') + ' data-t="check"' + (du.on ? ' checked' : '') + '> ' + L('ตั้งกำหนดส่ง') + '</label>';
        if (du.on) h3 += auDateSpec(pid, du, d, 'due.');
        return h3;
      }
      case 'setstatus': {
        var sopts = auStatusOpts(pid);
        if (!sopts.length) return '<div class="flt-none">' + L('โปรเจกต์นี้ยังไม่มีชนิดงานกำหนดเอง') + '</div>';
        return auSel('ae-ap', sopts, a.v, k('v')) +
          '<div class="opt-note au-hint">' + L('งานที่เป็นชนิดอื่นจะถูกเปลี่ยนเป็นชนิดของสถานะนี้') + '</div>';
      }
      case 'addproj': {
        var projs = S.visibleProjects().filter(function (q) { return q.id !== pid && !q.archived && S.canInProject(q.id, 'edit'); });
        var h4 = auSel('ae-ap', [['', L('เลือกโปรเจกต์')]].concat(projs.map(function (q) { return [q.id, (q.icon || '') + ' ' + q.name]; })), a.pid, k('pid'));
        if (a.pid && S.project(a.pid)) h4 += auSel('ae-ap', auSecOpts(a.pid, L('เซกชันแรก')), a.sec, k('sec'));
        return h4;
      }
    }
    return global.Auto2 ? global.Auto2.actParams(pid, a, d) : '';
  }

  /* ======================================================================
   * ธ.ค. 2026 — ตัวสร้างอัตโนมัติแบบ Asana (Customize → Automations → + Add → Start from scratch)
   * ดูจากศูนย์ช่วยเหลือของ Asana (บทความ Automations / Conditions and branching อัปเดต พ.ย. 2026):
   *   แถบบน: ชื่อ "อัตโนมัติไม่มีชื่อ" · ฉบับร่าง/เปิดใช้งาน · สร้าง | ความเคลื่อนไหว · ยกเลิก · เผยแพร่ · ⋯ (ตั้งค่า ลบ …)
   *   กลาง: ผังขั้นตอนบนพื้นจุด — การ์ดทริกเกอร์ "งานใน [โปรเจกต์]" → การ์ดการกระทำเรียงลงมา → "+ อะไรเกิดขึ้นต่อ?"
   *         เลือก "เส้นทาง" = แยกเป็นการ์ด "ตรวจว่า" หลายคอลัมน์ + "เพิ่มทางแยก" + เส้นทาง "อื่น ๆ"
   *   ขวา: แผงตั้งค่าของการ์ดที่กด (รายการทริกเกอร์/การกระทำแบ่งกลุ่ม มีช่องค้นหา · ตั้งค่าขั้นตอน · ตั้งค่าเส้นทาง)
   * ข้อมูลเป็นสำเนา (state.auto.edit.a) จนกดเผยแพร่/บันทึก — ช่องตั้งค่าใช้ตัวเดิมทั้งหมด (autoTrigParams/autoActParams/fltValueHtml)
   * ====================================================================== */
  var AB_TRIG_GROUPS = [
    ['งานถูกย้าย', ['added', 'moved', 'movedout']],
    ['ค่าในงานเปลี่ยน', ['assignee', 'field', 'tagadd', 'tagdel', 'follower']],
    ['กำหนดส่ง', ['due', 'approaching', 'overdue']],
    ['วันเริ่ม', ['start']],
    ['สถานะเปลี่ยน', ['completed', 'subsdone', 'unblocked', 'approval', 'cstatus']],
    ['ความเห็นและไฟล์', ['comment', 'attachment', 'timelog']],
    ['ฟอร์มและเวลา', ['form', 'scheduled', 'manual']]
  ];
  var AB_ACT_GROUPS = [
    ['เปลี่ยนงาน', ['section', 'complete', 'assign', 'due', 'start', 'priority', 'field', 'setstatus']],
    ['คนและการสื่อสาร', ['comment', 'followers', 'notify', 'approvers']],
    ['แท็ก', ['tag', 'untag']],
    ['สร้างงาน', ['create', 'subtasks', 'followup', 'addproj']]
  ];
  var AB_ICON = { added: 'plus', moved: 'arrowRight', movedout: 'arrowLeft', assignee: 'users', field: 'hash', tagadd: 'bookmark',
    tagdel: 'bookmark', follower: 'userPlus', due: 'calendar', approaching: 'clock', overdue: 'alert', start: 'calendar',
    completed: 'checkCircle', subsdone: 'subtask', unblocked: 'blocked', approval: 'shield', cstatus: 'flag', comment: 'comment',
    attachment: 'paperclip', timelog: 'clock', form: 'note', scheduled: 'repeat', manual: 'bolt',
    section: 'arrowRight', complete: 'checkCircle', assign: 'users', priority: 'flag', setstatus: 'flag', followers: 'userPlus',
    notify: 'bell', approvers: 'shield', tag: 'bookmark', untag: 'bookmark', create: 'plus', subtasks: 'subtask',
    followup: 'repeat', addproj: 'copy' };

  function abIcon(id) { return AB_ICON[id] || 'bolt'; }
  /** แยกทริกเกอร์/การกระทำเป็นกลุ่มตามลำดับใน groups ที่ไม่อยู่กลุ่มไหนตกไป "อื่น ๆ" */
  function abGrouped(all, groups) {
    var seen = {}, out = [];
    groups.forEach(function (g) {
      var xs = all.filter(function (x) { return g[1].indexOf(x.id) >= 0; });
      xs.sort(function (a, b) { return g[1].indexOf(a.id) - g[1].indexOf(b.id); });
      xs.forEach(function (x) { seen[x.id] = 1; });
      if (xs.length) out.push([g[0], xs]);
    });
    var rest = all.filter(function (x) { return !seen[x.id]; });
    if (rest.length) out.push(['อื่น ๆ', rest]);
    return out;
  }
  function abBranchy(a) {
    return (a.paths || []).length > 1 || !!a.els || (a.paths || []).some(function (pt) { return (pt.conds || []).length; });
  }
  function abProjActs() { return S.AUTO_ACTIONS.filter(function (x) { return !x.personal; }); }
  /** การกระทำที่เลือกเพิ่มได้ — "ตั้งเป็นงานขออนุมัติ" ไม่ขึ้นเมื่อซ่อนการขออนุมัติ (cur = ของที่ตั้งไว้แล้วยังเห็น) */
  function abPickActs(cur) {
    return abProjActs().filter(function (x) { return x.id !== 'approvers' || feat('approvals') || x.id === cur; });
  }
  function abTrigReady(a) { return !!(a.trigger && a.trigger.type); }

  function autoEditModal() {
    var e = state.auto.edit, pid = e.pid, a = e.a;
    var seg = function (v, t) {
      return '<button role="tab" aria-selected="' + (e.tab === v ? 'true' : 'false') + '" class="' + (e.tab === v ? 'on' : '') +
        '" data-act="ae-tab" data-v="' + v + '">' + L(t) + '</button>';
    };
    var h = '<h2 class="sr-only">' + (e.isNew ? L('สร้างอัตโนมัติ') : L('แก้อัตโนมัติ')) + '</h2>';
    h += '<div class="ab-top"><div class="ab-tl"><span class="ab-bolt">' + I('bolt', 15) + '</span>' +
      '<input class="ab-name" data-act="ae-name" maxlength="100" aria-label="' + esc(L('ชื่ออัตโนมัติ')) + '" value="' + esc(a.name || '') +
      '" placeholder="' + esc(L('อัตโนมัติไม่มีชื่อ')) + '">';
    if (e.isNew) {
      h += '<span class="ab-state"><button class="switch" disabled aria-label="' + esc(L('ฉบับร่าง')) + '" role="switch" aria-checked="false"><i></i></button>' +
        L('ฉบับร่าง') + '</span>';
    } else {
      h += '<span class="ab-state' + (a.on ? ' on' : '') + '"><button class="switch' + (a.on ? ' on' : '') + '" data-act="ae-on" role="switch" aria-checked="' +
        (a.on ? 'true' : 'false') + '" aria-label="' + esc(L('เปิดใช้งาน')) + '"><i></i></button>' + (a.on ? L('เปิดใช้งาน') : L('ปิดอยู่')) + '</span>';
    }
    h += '</div><div class="ab-seg" role="tablist" aria-label="' + esc(L('มุมมองของตัวสร้าง')) + '">' + seg('build', 'สร้าง') + seg('activity', 'ความเคลื่อนไหว') + '</div>' +
      '<div class="ab-tr">' +
      (abTrigReady(a) && a.trigger.type !== 'scheduled' && global.Auto2
        ? '<button class="btn btn-sm btn-ghost" data-act="ae-pane" data-v="test">' + I('eye', 13) + ' ' + L('ทดลอง') + '</button>' : '') +
      '<button class="btn btn-sm" data-act="auto-back">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-sm btn-primary" data-act="ae-save">' + (e.isNew ? L('เผยแพร่') : L('บันทึก')) + '</button>' +
      '<button class="ab-ic" data-act="ae-more" title="' + esc(L('การกระทำเพิ่มเติม')) + '" aria-label="' + esc(L('การกระทำเพิ่มเติม')) + '">' + I('more', 16) + '</button>' +
      '</div></div>';
    h += '<div class="ab-body">';
    if (e.tab === 'activity') {
      h += '<div class="ab-activity">' + abActivity(pid, a, e) + '</div>';
    } else {
      h += '<div class="ab-canvas"><div class="ab-zoom" role="group" aria-label="' + esc(L('ย่อขยายผัง')) + '">' +
        '<button class="ab-ic" data-act="ae-zoom" data-v="fit" title="' + esc(L('พอดีจอ')) + '" aria-label="' + esc(L('พอดีจอ')) + '">' + I('expand', 14) + '</button>' +
        '<button class="ab-ic" data-act="ae-zoom" data-v="in" title="' + esc(L('ขยาย')) + '" aria-label="' + esc(L('ขยาย')) + '">' + I('plus', 14) + '</button>' +
        '<button class="ab-ic" data-act="ae-zoom" data-v="out" title="' + esc(L('ย่อ')) + '" aria-label="' + esc(L('ย่อ')) + '"><span class="ab-minus">−</span></button></div>' +
        '<div class="ab-flow" style="zoom:' + (+e.zoom || 1) + '">' + abFlow(pid, a, e) + '</div></div>';
      if (e.sel) h += '<aside class="ab-side" aria-label="' + esc(L('ตั้งค่าขั้นตอน')) + '">' + abSide(pid, a, e) + '</aside>';
    }
    return h + '</div>';
  }

  /** เมนูของการ์ดเริ่มต้น "อะไรเป็นตัวเริ่มเวิร์กโฟลว์นี้?" (Asana: Asana · Apps · Manual · Scheduled · Webhook) */
  function abStartMenu() {
    var mi = function (act, extra, ic, cls, t, d) {
      return '<button class="ab-mi" role="menuitem" data-act="' + act + '"' + extra + '><span class="ab-mic ' + cls + '">' + I(ic, 14) + '</span>' +
        '<span><b>' + esc(t) + '</b><em>' + esc(d) + '</em></span></button>';
    };
    var h = '<div class="ab-menu" role="menu">' + mi('ae-sel', ' data-k="trig-pick"', 'bolt', 'o', 'Orbit', L('มีบางอย่างเกิดขึ้นใน Orbit'));
    if (trigDefOf('manual')) h += mi('ae-pick-trig', ' data-v="manual"', 'bolt', 'g', L('กดรันเอง'), L('เริ่มเมื่อมีคนกดรันจากงาน'));
    if (trigDefOf('scheduled')) h += mi('ae-pick-trig', ' data-v="scheduled"', 'repeat', 'b', L('ตามกำหนดเวลา'), L('ถึงเวลาที่ตั้งไว้'));
    if (trigDefOf('form') && feat('forms')) h += mi('ae-pick-trig', ' data-v="form"', 'note', 'p', L('ฟอร์ม'), L('มีคนส่งฟอร์มของโปรเจกต์นี้'));
    return h + '</div>';
  }

  function abFlow(pid, a, e) {
    var p = S.project(pid) || {}, sel = e.sel || {}, cnt = { n: 1 };
    if (!abTrigReady(a)) {
      var so = e.next === 'start';
      return '<div class="ab-col"><div class="ab-nextwrap"><button class="ab-card ab-add ab-start' + (so ? ' open' : '') + '" data-act="ae-next" data-v="start" aria-expanded="' +
        (so ? 'true' : 'false') + '">' + I('plus', 14) + '<span>' + L('อะไรเป็นตัวเริ่มเวิร์กโฟลว์นี้?') + '</span></button>' + (so ? abStartMenu() : '') + '</div></div>';
    }
    var h = '<div class="ab-col"><div class="ab-card ab-trig' + (sel.k === 'trig' ? ' sel' : '') + '">' +
      '<div class="ab-ch">' + L('งานใน') + ' <span class="ab-pchip"><i style="background:' + esc(p.color || '#9ca0a8') + '"></i>' + esc(p.name || '') + '</span></div>' +
      '<button class="ab-cb" data-act="ae-sel" data-k="trig"><span class="ab-ico">' + I(abIcon(a.trigger.type), 15) + '</span><span class="ab-cbody">' +
      '<span class="ab-badge">' + I('bolt', 11) + ' ' + L('ทริกเกอร์') + '</span><b>' + (cnt.n++) + '. ' + esc(trigText(pid, a.trigger)) + '</b></span></button></div>';
    if (!e.br) {
      h += abActs(pid, a.paths[0].acts, 0, sel, cnt) + abNext(e, 0, a.paths[0].acts.length, true);
      return h + '</div>';
    }
    h += '<div class="ab-line"></div></div><div class="ab-branches">';
    a.paths.forEach(function (pt, pi) {
      h += '<div class="ab-bcol">' + abPathCard(pid, pt, pi, sel) + abActs(pid, pt.acts, pi, sel, cnt) + abNext(e, pi, pt.acts.length, false) + '</div>';
    });
    if (a.els) {
      h += '<div class="ab-bcol"><div class="ab-card ab-path ab-elsec' + (sel.k === 'else' ? ' sel' : '') + '">' +
        '<button class="ab-cb ab-pcb" data-act="ae-sel" data-k="else"><span class="ab-pn"><span class="ab-elsetag">' + L('อื่น ๆ') + '</span></span>' +
        '<span class="ab-conds"><em>' + L('เมื่อไม่ตรงเส้นทางไหนเลย') + '</em></span></button>' +
        '<button class="ab-more" data-act="ae-node" data-k="else" title="' + esc(L('ตัวเลือก')) + '" aria-label="' + esc(L('ตัวเลือกของเส้นทาง “อื่น ๆ”')) + '">' + I('more', 14) + '</button></div>' +
        abActs(pid, a.els, -1, sel, cnt) + abNext(e, -1, a.els.length, false) + '</div>';
    }
    if (a.paths.length < S.AUTO_MAX_PATHS || !a.els) {
      h += '<div class="ab-bcol ab-addbr"><button class="btn btn-sm" data-act="ae-path-add">' + I('plus', 13) + ' ' + L('เพิ่มทางแยก') + '</button></div>';
    }
    return h + '</div>';
  }

  function abPathCard(pid, pt, pi, sel) {
    var cs = pt.conds.map(function (cd) {
      var cp = global.Auto2 && global.Auto2.condParts ? global.Auto2.condParts(pid, cd) : [cd.f, cd.op, ''];
      return '<span class="ab-cond"><span class="ab-cf">' + esc(cp[0]) + '</span> ' + esc(cp[1]) + (cp[2] ? ' <span class="ab-cv">' + esc(cp[2]) + '</span>' : '') + '</span>';
    }).join('<span class="ab-and">' + L('และ') + '</span>');
    return '<div class="ab-card ab-path' + (sel.k === 'path' && sel.p === pi ? ' sel' : '') + '">' +
      '<button class="ab-cb ab-pcb" data-act="ae-sel" data-k="path" data-p="' + pi + '"><span class="ab-pn">' + I('filter', 11) + ' ' +
      esc(pt.name || L('เส้นทาง {n}', { n: pi + 1 })) + '</span><span class="ab-conds">' + (cs || '<em>' + L('ทุกครั้ง (ยังไม่มีเงื่อนไข)') + '</em>') + '</span></button>' +
      '<button class="ab-more" data-act="ae-node" data-k="path" data-p="' + pi + '" title="' + esc(L('ตัวเลือก')) + '" aria-label="' +
      esc(L('ตัวเลือกของ{p}', { p: pt.name || L('เส้นทาง {n}', { n: pi + 1 }) })) + '">' + I('more', 14) + '</button></div>';
  }

  function abActs(pid, acts, pi, sel, cnt) {
    return acts.map(function (x, ai) {
      var on = sel.k === 'act' && sel.p === pi && sel.i === ai;
      var d = ' data-p="' + pi + '" data-i="' + ai + '"';
      var bad = (x.type === 'section' && !x.sec) || (x.type === 'addproj' && !x.pid);
      var no = cnt.n++;
      return '<div class="ab-line"></div><div class="ab-card ab-actc' + (on ? ' sel' : '') + (bad ? ' bad' : '') + '">' +
        '<div class="ab-ch"><span class="ab-tag">' + I('checkCircle', 11) + ' ' + L('งาน') + '</span>' +
        (bad ? '<span class="ab-warn">' + I('alert', 11) + ' ' + L('ยังตั้งค่าไม่ครบ') + '</span>' : '') + '</div>' +
        '<button class="ab-cb" data-act="ae-sel" data-k="act"' + d + '><span class="ab-ico">' + I(abIcon(x.type), 15) + '</span>' +
        '<span class="ab-cbody"><b>' + no + '. ' + esc(actText(pid, x)) + '</b></span></button>' +
        '<button class="ab-more" data-act="ae-node" data-k="act"' + d + ' title="' + esc(L('ตัวเลือก')) + '" aria-label="' +
        esc(L('ตัวเลือกของขั้นตอนที่ {n}', { n: no })) + '">' + I('more', 14) + '</button></div>';
    }).join('');
  }

  /** "+ อะไรเกิดขึ้นต่อ?" (ผังเส้นตรง) / "+ เพิ่มขั้นตอน" (ในทางแยก) พร้อมเมนู การกระทำ · ตัวควบคุมลำดับ */
  function abNext(e, pi, n, linear) {
    if (n >= S.AUTO_MAX_ACTS) return '<div class="ab-line"></div><p class="ab-full">' + L('ครบ {n} ขั้นตอนแล้ว', { n: S.AUTO_MAX_ACTS }) + '</p>';
    var open = e.next === String(pi);
    var h = '<div class="ab-line"></div><div class="ab-nextwrap"><button class="ab-card ab-add' + (open ? ' open' : '') + '" data-act="ae-next" data-v="' + pi +
      '" aria-expanded="' + (open ? 'true' : 'false') + '">' + I('plus', 14) + '<span>' + (linear ? L('อะไรเกิดขึ้นต่อ?') : L('เพิ่มขั้นตอน')) + '</span></button>';
    if (open) {
      h += '<div class="ab-menu" role="menu"><div class="ab-mh">' + L('การกระทำ') + '</div>' +
        '<button class="ab-mi" role="menuitem" data-act="ae-sel" data-k="act-pick" data-p="' + pi + '"><span class="ab-mic o">' + I('bolt', 14) + '</span>' +
        '<span><b>Orbit</b><em>' + L('ทำบางอย่างใน Orbit') + '</em></span></button>';
      if (linear) {
        h += '<div class="ab-mh">' + L('ตัวควบคุมลำดับ') + '</div><button class="ab-mi" role="menuitem" data-act="ae-branch"><span class="ab-mic y">' + I('filter', 14) + '</span>' +
          '<span><b>' + L('เส้นทาง') + '</b><em>' + L('แยกทางตามเงื่อนไข') + '</em></span></button>';
      }
      h += '</div>';
    }
    return h + '</div>';
  }

  function abSearch(ph) {
    return '<div class="ab-qbox">' + I('search', 14) + '<input class="ab-q" type="search" autocomplete="off" placeholder="' + esc(ph) + '" aria-label="' + esc(ph) + '"></div>';
  }
  function abPickList(groups, act, extra, cur) {
    return '<div class="ab-plist">' + groups.map(function (g) {
      return '<div class="ab-pg"><div class="ab-gh">' + esc(L(g[0])) + '</div>' + g[1].map(function (x) {
        var lab = L(x.label);
        return '<button class="ab-item' + (x.id === cur ? ' on' : '') + '" data-act="' + act + '" data-v="' + esc(x.id) + '"' + extra +
          ' data-q="' + esc((lab + ' ' + x.label).toLowerCase()) + '"><span class="ab-iic">' + I(abIcon(x.id), 14) + '</span><span>' + esc(lab) + '</span></button>';
      }).join('') + '</div>';
    }).join('') + '<p class="ab-none" hidden>' + L('ไม่พบที่ตรงกับคำค้น') + '</p></div>';
  }

  function abSide(pid, a, e) {
    var s = e.sel;
    var head = function (ic, title, extra) {
      return '<div class="ab-sh"><span class="ab-sic">' + I(ic, 15) + '</span><b>' + esc(title) + '</b>' + (extra || '') +
        '<button class="ab-ic" data-act="ae-sel" data-k="" title="' + esc(L('ปิดแผง')) + '" aria-label="' + esc(L('ปิดแผง')) + '">' + I('panelClose', 16) + '</button></div>';
    };
    switch (s.k) {
      case 'trig-pick':
        return head('bolt', 'Orbit') + '<div class="ab-sb">' + abSearch(L('ค้นหาทริกเกอร์')) +
          abPickList(abGrouped(shownTriggers(), AB_TRIG_GROUPS), 'ae-pick-trig', '', a.trigger && a.trigger.type) + '</div>';
      case 'act-pick':
        return head('bolt', 'Orbit') + '<div class="ab-sb">' + abSearch(L('ค้นหาการกระทำ')) +
          abPickList(abGrouped(abPickActs(), AB_ACT_GROUPS), 'ae-pick-act', ' data-p="' + s.p + '"', '') + '</div>';
      case 'trig': {
        if (!abTrigReady(a)) return '';
        var td = trigDefOf(a.trigger.type) || {};
        return head(abIcon(a.trigger.type), trigText(pid, a.trigger)) + '<div class="ab-sb">' +
          /* เปลี่ยนทริกเกอร์จากรายการเดียว (เดิมมีทั้งดรอปดาวน์รุ่นเก่าและรายการ "ดูทริกเกอร์ทั้งหมด" ซ้อนกัน) */
          '<button class="as-link ab-swap" data-act="ae-sel" data-k="trig-pick">' + I('repeat', 12) + ' ' + L('เปลี่ยนทริกเกอร์') + '</button>' +
          '<label class="ab-lbl">' + L('ตั้งค่า') + '</label><div class="au-params">' + autoTrigParams(pid, a.trigger) +
          (global.Auto2 ? global.Auto2.trigParams(pid, a.trigger) : '') + '</div>' +
          (td.time ? '<p class="opt-note au-hint">' + I('alert', 12) + ' ' + L(AU_TIME_NOTE) + '</p>' : '') +
          (a.trigger.type === 'manual' ? '<p class="opt-note au-hint">' + L('กดรันได้จากเมนู ⋯ ของงาน หรือเลือกได้ถึง 50 งานแล้วกด “เพิ่มเติม → รันอัตโนมัติ”') + '</p>' : '') +
          '</div>';
      }
      case 'act': {
        var list = s.p === -1 ? (a.els || []) : ((a.paths[s.p] || {}).acts || []), x = list[s.i];
        if (!x) return '';
        var d = ' data-p="' + s.p + '" data-i="' + s.i + '"';
        return head(abIcon(x.type), actText(pid, x)) + '<div class="ab-sb">' +
          '<label class="ab-lbl">' + L('เลือกการกระทำ') + '</label>' +
          auSel('ae-act-type', abPickActs(x.type).map(function (y) { return [y.id, L(y.label)]; }), x.type, d + ' aria-label="' + esc(L('เลือกการกระทำ')) + '"') +
          '<label class="ab-lbl">' + L('ตั้งค่า') + '</label><div class="au-params">' + autoActParams(pid, x, d) + '</div>' +
          '<div class="ab-sfoot">' + (s.i > 0 ? '<button class="btn btn-sm btn-ghost" data-act="ae-act-up"' + d + '>' + I('arrowUp', 13) + ' ' + L('ย้ายขึ้น') + '</button>' : '') +
          '<button class="btn btn-sm btn-ghost btn-danger" data-act="ae-act-del"' + d + '>' + I('trash', 13) + ' ' + L('ลบขั้นตอนนี้') + '</button></div></div>';
      }
      case 'path': return abPathSide(pid, a, s.p, head);
      case 'else': {
        var wh = [['else', L('ไม่มีเส้นทางอื่นตรง')]];
        if (a.paths.length < S.AUTO_MAX_PATHS) wh.push(['all', L('ตรงเงื่อนไขทั้งหมดที่ตั้ง')]);
        return head('filter', L('อื่น ๆ')) + '<div class="ab-sb">' +
          '<label class="ab-lbl">' + L('ขอบเขต') + '</label><div class="ab-scope">' + I('checkCircle', 12) + ' ' + L('งาน') + '</div>' +
          '<label class="ab-lbl">' + L('ทำเส้นทางนี้เมื่อ') + '</label>' + auSel('ae-pwhen', wh, 'else', ' data-p="-1" aria-label="' + esc(L('ทำเส้นทางนี้เมื่อ')) + '"') +
          '<p class="ab-hint">' + L('เส้นทางนี้ทำเฉพาะเมื่อไม่มีเส้นทางอื่นตรงเงื่อนไข') + '</p></div>';
      }
      case 'settings': {
        var by = S.user(a.by || S.db.currentUserId);
        return head('settings', L('ตั้งค่า')) + '<div class="ab-sb"><div class="ab-stabs"><span class="on">' + L('ทั่วไป') + '</span></div>' +
          '<label class="ab-lbl">' + L('เจ้าของอัตโนมัติ') + '</label><div class="ab-owner">' + (by ? R.avatar(by, 'sm') + '<span>' + esc(by.name) + '</span>' : '—') + '</div>' +
          '<label class="ab-lbl" for="abNm">' + L('ชื่อ') + '</label><input id="abNm" class="opt-select" data-act="ae-name" maxlength="100" value="' + esc(a.name || '') +
          '" placeholder="' + esc(L('อัตโนมัติไม่มีชื่อ')) + '"><div class="ab-cnt">' + String(a.name || '').length + '/100</div>' +
          '<label class="ab-lbl" for="abDs">' + L('คำอธิบาย') + '</label><textarea id="abDs" class="opt-select au-text" rows="3" data-act="ae-desc" maxlength="200" placeholder="' +
          esc(L('อัตโนมัตินี้ทำอะไร (ไม่บังคับ)')) + '">' + esc(a.desc || '') + '</textarea><div class="ab-cnt">' + String(a.desc || '').length + '/200</div>' +
          '<div class="ab-sec-h">' + L('การควบคุม') + '</div>' +
          optToggle('ae-chain', L('ให้อัตโนมัติอื่นปลุกตัวนี้ได้'), a.chain,
            L('ปิดไว้ = ทำงานเฉพาะเมื่อคนทำ ถ้าเปิด การกระทำของอัตโนมัติอื่นก็ปลุกได้ ลึกได้ไม่เกิน {n} ชั้น และตัวเดิมรันกับงานเดิมได้ครั้งเดียวต่อหนึ่งการกด', { n: S.AUTO_MAX_DEPTH })) +
          '<p class="opt-note">' + L('ทำได้สูงสุด {a} การกระทำต่อเส้นทาง {p} เส้นทาง เส้นทางแรกที่ตรงเงื่อนไขครบได้ทำ การกระทำใช้ไม่ได้ (เช่น เซกชันถูกลบ) จะลงประวัติการรันเป็นผิดพลาด',
            { a: S.AUTO_MAX_ACTS, p: S.AUTO_MAX_PATHS }) + '</p>' +
          '<details class="au-limits"><summary>' + L('ข้อจำกัดของระบบอัตโนมัติ') + '</summary><p class="opt-note au-note">' + L(AU_TIME_NOTE) + '</p></details></div>';
      }
      case 'test':
        return head('eye', L('ทดลองกับงาน')) + '<div class="ab-sb">' +
          (global.Auto2 ? global.Auto2.previewHtml(pid, a) + (abTrigReady(a) && a.trigger.type !== 'scheduled' ? global.Auto2.dryBlock(pid, e) : '') : '') + '</div>';
    }
    return '';
  }

  /** แผงตั้งค่าเส้นทาง (Asana: Path name · Scope · Conditions · + Add condition · Follow this path when) */
  function abPathSide(pid, a, pi, head) {
    var pt = a.paths[pi];
    if (!pt) return '';
    var noTask = a.trigger.type === 'scheduled' && a.trigger.scope !== 'tasks';
    var ffs = S.filterFields('a:' + pid);
    var h = head('filter', pt.name || L('เส้นทาง {n}', { n: pi + 1 })) + '<div class="ab-sb">';
    h += '<label class="ab-lbl" for="abPn">' + L('ชื่อเส้นทาง') + '</label><input id="abPn" class="opt-select" data-act="ae-pname" data-p="' + pi +
      '" maxlength="60" value="' + esc(pt.name || '') + '" placeholder="' + esc(L('เส้นทาง {n}', { n: pi + 1 })) + '">';
    h += '<label class="ab-lbl">' + L('ขอบเขต') + '</label><div class="ab-scope">' + I('checkCircle', 12) + ' ' + L('งาน') + '</div>';
    if (!a.els && a.paths.length > 1) {
      h += '<label class="ab-lbl">' + L('ทำเส้นทางนี้เมื่อ') + '</label>' + auSel('ae-pwhen', [['all', L('ตรงเงื่อนไขทั้งหมดที่ตั้ง')], ['else', L('ไม่มีเส้นทางอื่นตรง')]], 'all',
        ' data-p="' + pi + '" aria-label="' + esc(L('ทำเส้นทางนี้เมื่อ')) + '"');
    }
    h += '<div class="ab-sec-h">' + L('เงื่อนไข') + '</div><p class="ab-hint">' + L('เพิ่มเงื่อนไขที่ต้องเป็นจริงทั้งหมด เส้นทางนี้จึงจะทำงาน') + '</p>';
    if (noTask && pt.conds.length) h += '<p class="opt-note au-hint">' + L('อัตโนมัติแบบทำครั้งเดียวไม่มีงานให้ตรวจเงื่อนไข เส้นทางที่มีเงื่อนไขจะถูกข้าม') + '</p>';
    if (!pt.conds.length) h += '<p class="au-always">' + L('ทุกครั้ง (ไม่มีเงื่อนไข)') + '</p>';
    pt.conds.forEach(function (c, ci) {
      var def = S.filterField('a:' + pid, c.f);
      var ops = def ? S.FILTER_OPS[def.kind] || [] : [];
      var di = ' data-i="' + pi + '.' + ci + '"';
      h += '<div class="flt-row">' + (ci ? '<span class="flt-and">' + L('และ') + '</span>' : '') +
        '<div class="flt-line">' +
        optSelect('aec-field', ffs.map(function (x) { return [x.id, x.custom ? x.label : (x.id === 'project' ? L('อยู่ในโปรเจกต์') : L(x.label))]; })
          .concat(def ? [] : [[c.f, L('(ฟิลด์ถูกลบแล้ว)')]]), c.f, di) +
        optSelect('aec-op', ops.map(function (o) { return [o[0], L(o[1])]; }), c.op, di) +
        '<button class="flt-del" data-act="aec-del"' + di + ' title="' + esc(L('เอาเงื่อนไขนี้ออก')) + '">' + I('trash', 13) + '</button></div>' +
        fltValueHtml('a:' + pid, c, pi + '.' + ci, 'aec') + '</div>';
    });
    if (pt.conds.length < S.AUTO_MAX_CONDS) {
      h += '<div class="opt-acts ab-left"><button class="btn btn-sm btn-ghost" data-act="aec-add" data-p="' + pi + '">' + I('plus', 13) + ' ' + L('เพิ่มเงื่อนไข') + '</button></div>';
    }
    return h + '</div>';
  }

  function abActivity(pid, a, e) {
    if (e.isNew || !a.id) return '<p class="au-empty">' + L('ยังไม่มีความเคลื่อนไหว เผยแพร่อัตโนมัตินี้ก่อน แล้วประวัติการรันจะขึ้นที่นี่') + '</p>';
    return '<h3 class="ab-h3">' + L('ประวัติการรันของอัตโนมัตินี้') + '</h3>' + autoRunsHtml(pid, 200, a.id);
  }

  /** เมนู ⋯ บนการ์ด (Asana: Rename · Move left · Move right · Duplicate branch · Delete) */
  function abNodeMenu(k, p, i) {
    var a = state.auto.edit.a, h = '<div class="ab-pop">';
    var b = function (act, extra, ic, t, cls) {
      return '<button data-act="' + act + '"' + extra + (cls ? ' class="' + cls + '"' : '') + '>' + I(ic, 14) + ' ' + esc(t) + '</button>';
    };
    if (k === 'act') {
      var list = p === -1 ? (a.els || []) : a.paths[p].acts, d = ' data-p="' + p + '" data-i="' + i + '"';
      h += b('ae-sel', ' data-k="act"' + d, 'pencil', L('แก้ไข'));
      if (i > 0) h += b('ae-act-up', d, 'arrowUp', L('ย้ายขึ้น'));
      if (i < list.length - 1) h += b('ae-act-down', d, 'arrowDown', L('ย้ายลง'));
      h += '<div class="pop-sep"></div>' + b('ae-act-del', d, 'trash', L('ลบ'), 'danger');
    } else if (k === 'path') {
      var dp = ' data-p="' + p + '"';
      h += b('ae-sel', ' data-k="path"' + dp, 'pencil', L('เปลี่ยนชื่อ'));
      if (p > 0) h += b('ae-path-mv', dp + ' data-v="-1"', 'arrowLeft', L('ย้ายไปซ้าย'));
      if (p < a.paths.length - 1) h += b('ae-path-mv', dp + ' data-v="1"', 'arrowRight', L('ย้ายไปขวา'));
      if (a.paths.length < S.AUTO_MAX_PATHS) h += b('ae-path-dup', dp, 'copy', L('ทำสำเนาทางแยก'));
      h += '<div class="pop-sep"></div>' + b('ae-path-del', dp, 'trash', a.paths.length > 1 ? L('ลบ') : L('เอาทางแยกออก'), 'danger');
    } else {
      h += b('ae-sel', ' data-k="else"', 'pencil', L('แก้ไข')) + '<div class="pop-sep"></div>' + b('ae-els', '', 'trash', L('ลบ'), 'danger');
    }
    return h + '</div>';
  }

  /** เมนู ⋯ ที่แถบบน (Asana: Settings · Copy automation link · Copy to project · Delete) */
  function abMoreMenu() {
    var e = state.auto.edit, a = e.a, h = '<div class="ab-pop">';
    h += '<button data-act="ae-pane" data-v="settings">' + I('settings', 14) + ' ' + L('ตั้งค่า') + '</button>';
    if (abTrigReady(a) && a.trigger.type !== 'scheduled' && global.Auto2) h += '<button data-act="ae-pane" data-v="test">' + I('eye', 14) + ' ' + L('ทดลองกับงาน') + '</button>';
    if (!e.isNew && a.id) {
      h += '<button data-act="ae-dup">' + I('copy', 14) + ' ' + L('ทำสำเนา') + '</button>' +
        '<button data-act="auto-lib-save" data-auto="' + esc(a.id) + '">' + I('star', 14) + ' ' + L('บันทึกเป็นกฎของทีม') + '</button>' +
        '<div class="pop-sep"></div><button class="danger" data-act="auto-del" data-auto="' + esc(a.id) + '">' + I('trash', 14) + ' ' + L('ลบ') + '</button>';
    }
    return h + '</div>';
  }

  /** Esc ในตัวสร้าง: ปิดเมนู "อะไรเกิดขึ้นต่อ?" ก่อน แล้วแผงขวา แล้วค่อยปิดหน้าต่าง */
  function abEsc() {
    var e = state.auto && state.auto.edit;
    if (!e || !$modal.classList.contains('full') || !$modal.querySelector('.ab-top')) return false;
    if (e.next) { e.next = null; refreshAuto(); return true; }
    if (e.sel) { e.sel = null; refreshAuto(); return true; }
    return false;
  }

  /** ตั้งค่าลึกด้วยคีย์แบบ 'assign.mode' */
  function auSet(obj, path, v) {
    var ks = path.split('.'), o = obj;
    for (var i = 0; i < ks.length - 1; i++) { if (!o[ks[i]] || typeof o[ks[i]] !== 'object') o[ks[i]] = {}; o = o[ks[i]]; }
    o[ks[ks.length - 1]] = v;
  }
  function auGet(obj, path) {
    return path.split('.').reduce(function (o, k) { return o && o[k]; }, obj);
  }

  /** รายการการกระทำของเส้นทาง p (-1 = อื่น ๆ) */
  function auActs(p) {
    var a = state.auto.edit.a;
    return +p === -1 ? (a.els = a.els || []) : a.paths[+p].acts;
  }

  function auVal(el) {
    var t = el.dataset.t;
    if (t === 'bool') return el.value === '1';
    if (t === 'num') return el.value === '' ? 0 : Number(el.value);
    if (t === 'check') return !!el.checked;
    if (el.type === 'number') return el.value === '' ? '' : Number(el.value);
    return el.value;
  }

  /* ---------- งานของฉัน ---------- */

  var MT_AUTO_PRESETS = [
    ['approaching', 'ใกล้ครบกำหนด → ย้ายไปเซกชัน'],
    ['overdue', 'เลยกำหนด → ย้ายไปเซกชัน'],
    ['completed', 'ทำเสร็จ → ย้ายไปเซกชัน']
  ];

  function mtSecOptions() {
    return S.personalOf().mt.secs.map(function (s) {
      return [s.id, s.id === S.MT_RECENT ? recentLabel() : L(s.name)];
    });
  }

  function mtAutoModal() {
    var list = S.automations('@me');
    var h = '<h2 class="au-h">' + I('bolt', 17) + ' ' + L('อัตโนมัติของงานของฉัน') + '</h2>';
    h += '<p class="opt-note" style="margin-top:0">' + L('จัดงานที่มอบหมายให้คุณเข้าเซกชันของคุณเองโดยอัตโนมัติ เห็นและแก้ได้แค่คุณ') + '</p>';
    h += '<div class="au-list">';
    if (!list.length) h += '<p class="au-empty">' + L('ยังไม่มี เลือกจากแบบสำเร็จรูปด้านล่าง') + '</p>';
    list.forEach(function (a) {
      var act = (a.paths[0] && a.paths[0].acts[0]) || {};
      h += '<div class="au-row' + (a.on ? '' : ' off') + '">' +
        '<button class="switch' + (a.on ? ' on' : '') + '" data-act="mt-auto-toggle" data-auto="' + esc(a.id) + '" role="switch"><i></i></button>' +
        '<div class="grow"><b>' + esc(trigText(null, a.trigger)) + ' → ' + esc(actText(null, act)) + '</b></div>' +
        '<button class="btn btn-sm btn-ghost btn-danger" data-act="mt-auto-del" data-auto="' + esc(a.id) + '" title="' + esc(L('ลบ')) + '">' + I('trash', 13) + '</button></div>';
    });
    h += '</div><label class="opt-lbl">' + L('เพิ่มจากแบบสำเร็จรูป') + '</label><div class="au-presets">';
    MT_AUTO_PRESETS.forEach(function (x) {
      h += '<div class="au-preset"><b>' + esc(L(x[1])) + '</b><div class="flt-line">';
      if (x[0] === 'approaching') {
        h += '<span class="au-pre-l">' + L('อีก') + '</span><input type="number" min="0" max="30" class="opt-select flt-n" id="mtaDays" value="1"><span class="au-pre-l">' + L('วัน') + '</span>';
      }
      if (x[0] === 'overdue') {
        h += '<span class="au-pre-l">' + L('เลยไป') + '</span><input type="number" min="0" max="30" class="opt-select flt-n" id="mtaOver" value="0"><span class="au-pre-l">' + L('วัน') + '</span>';
      }
      h += '<select class="opt-select" id="mtaSec-' + x[0] + '">' + mtSecOptions().map(function (o) {
        var def = x[0] === 'completed' ? 'later' : 'today';
        return '<option value="' + esc(o[0]) + '"' + (o[0] === def ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
      }).join('') + '</select>' +
        '<button class="btn btn-sm" data-act="mt-auto-add" data-k="' + x[0] + '">' + L('เพิ่ม') + '</button></div></div>';
    });
    h += '</div>';
    var runs = S.autoRuns('@me').slice(0, 10);
    if (runs.length) h += '<label class="opt-lbl">' + L('ประวัติการรันล่าสุด') + '</label>' + autoRunsHtml('@me', 10);
    h += '<p class="opt-note au-note">' + I('alert', 12) + ' ' + L('ทำงานเมื่อคุณเปิดแอปอยู่ ตรวจทุก 5 นาที งานที่เสร็จจากเครื่องอื่นจะย้ายตอนคุณเปิดแอปครั้งถัดไป') + '</p>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    return h;
  }

  /** เลือกอัตโนมัติแบบกดรันเองเพื่อรันกับงานที่ระบุ */
  function autoRunModal(taskIds, pid) {
    var opts = [];
    if (pid) {
      S.automations(pid).forEach(function (a) {
        if (a.on && a.trigger.type === 'manual') opts.push({ p: S.project(pid), a: a });
      });
    } else if (taskIds.length === 1) {
      opts = S.manualAutomationsFor(taskIds[0]);
    }
    var h = '<h2 class="au-h">' + I('bolt', 17) + ' ' + L('รันอัตโนมัติ') + '</h2>';
    h += '<p class="opt-note" style="margin-top:0">' + L('กับ {n} งาน', { n: taskIds.length }) +
      (taskIds.length > S.AUTO_MANUAL_MAX ? ' — ' + L('รันได้ครั้งละไม่เกิน {n} งาน', { n: S.AUTO_MANUAL_MAX }) : '') + '</p>';
    if (!opts.length) {
      h += '<p class="au-empty">' + L('ยังไม่มีอัตโนมัติแบบ “กดรันเอง” ในโปรเจกต์นี้') + '</p>';
    }
    h += '<div class="au-list">';
    opts.forEach(function (x) {
      h += '<button class="btn au-runbtn" data-act="auto-run" data-project="' + esc(x.p.id) + '" data-auto="' + esc(x.a.id) +
        '" data-ids="' + esc(taskIds.slice(0, S.AUTO_MANUAL_MAX).join(',')) + '">' + I('bolt', 14) + ' <span class="grow">' +
        esc(x.a.trigger.label || autoTitle(x.p.id, x.a)) + '</span><em>' + esc(x.p.name) + '</em></button>';
    });
    h += '</div><div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    return h;
  }

  /** เพิ่มรายชื่อไว้ล่วงหน้า ใช้ตอนอยากมอบหมายงานก่อนเจ้าตัวล็อกอินครั้งแรก */
  /* จัดการองค์กร (ข้อ 5) — ลำดับ อีเมล → ชื่อ → บทบาท → หัวหน้า (ไม่บังคับ) → ทีม (ไม่บังคับ) ปุ่ม "เพิ่มสมาชิก" / "ยกเลิก" */
  function addMemberModal() {
    var picker = canPickPeople();
    var h = '<h2>' + L('เพิ่มสมาชิก') + '</h2>';

    if (picker) {
      h += '<div class="field"><label for="uSearch">' + L('ค้นหาจากรายชื่อพนักงานบริษัท') + '</label>' +
        '<input id="uSearch" autocomplete="off" placeholder="' +
        L('พิมพ์ชื่อหรืออีเมล อย่างน้อย 2 ตัวอักษร') + '"></div>';
      h += '<div id="uResults" class="people"></div>';
      h += '<details class="manual"><summary>' + L('ไม่เจอชื่อ? กรอกเอง') + '</summary>' + manualFields() + '</details>';
    } else {
      h += manualFields();
    }

    h += '<div class="field"><label for="uRole">' + L('บทบาท') + '</label><select id="uRole">';
    S.ROLES.forEach(function (r) {
      h += '<option value="' + r.id + '"' + (r.id === 'member' ? ' selected' : '') + '>' +
        R.esc(L(r.label) + ' — ' + L(r.desc)) + '</option>';
    });
    h += '</select></div>';
    h += '<div class="prj-2col"><div class="field"><label for="uMgr">' + L('หัวหน้า (ไม่บังคับ)') + '</label><select id="uMgr"><option value="">' + L('— ไม่ระบุ —') + '</option>' +
      S.orgPeople().filter(function (x) { return x.active !== false && x.role !== 'viewer' && x.role !== 'guest'; }).map(function (x) {
        return '<option value="' + R.esc(x.id) + '">' + R.esc(x.name) + '</option>';
      }).join('') + '</select></div>';
    h += '<div class="field"><label for="uTeam">' + L('ทีม (ไม่บังคับ)') + '</label><select id="uTeam"><option value="">' + L('— ไม่ระบุ —') + '</option>' +
      S.teams().map(function (t) { return '<option value="' + R.esc(t.id) + '">' + R.esc(t.icon + ' ' + t.name) + '</option>'; }).join('') + '</select></div></div>';

    h += '<div class="modal-note">' +
      (picker ? L('อย่าลืมเพิ่มคนนี้เข้าไซต์ SharePoint ด้วย ไม่งั้นเขาจะล็อกอินเข้ามาแล้วเปิดข้อมูลไม่ได้')
              : L('กรอกอีเมลให้ตรงกับบัญชีบริษัท ไม่งั้นตอนเจ้าตัวล็อกอินจะกลายเป็นคนละรายการ')) +
      '</div>';

    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-add-user">' + L('เพิ่มสมาชิก') + '</button></div>';
    return h;
  }

  function manualFields() {
    return '<div class="field"><label for="uEmail">' + L('อีเมล') + '</label>' +
      '<input id="uEmail" type="email" autocomplete="off" placeholder="name@srichand.co.th"></div>' +
      '<div class="field"><label for="uName">' + L('ชื่อ') + '</label>' +
      '<input id="uName" autocomplete="off" placeholder="' + L('เช่น สมชาย ใจดี') + '"></div>';
  }
  /** หัวหน้า/ทีมที่เลือกในหน้าต่างเพิ่มสมาชิก ใส่ให้คนที่เพิ่งเพิ่ม (อยู่ใน batch เดียวกับการเพิ่ม) */
  function addMemberExtras(uid) {
    var mg = (document.getElementById('uMgr') || {}).value, tm = (document.getElementById('uTeam') || {}).value;
    if (mg && mg !== uid) S.setManager(uid, mg);
    if (tm && S.team(tm) && !S.isTeamMember(tm, uid)) S.addTeamMember(tm, uid, 'member');
  }

  /** เลือกคนจากสมุดรายชื่อบริษัทได้ไหม — ต้องล็อกอินอยู่และมี Graph ให้เรียก */
  function canPickPeople() {
    return !!(global.OrbitCloud && global.OrbitAuth &&
              global.OrbitAuth.isSignedIn && global.OrbitAuth.isSignedIn());
  }

  /** วาดผลการค้นหารายชื่อ */
  function renderPeople(list, note) {
    var box = document.getElementById('uResults');
    if (!box) return;
    if (note) { box.innerHTML = '<div class="people-note">' + R.esc(note) + '</div>'; return; }
    if (!list.length) {
      box.innerHTML = '<div class="people-note">' + L('ไม่พบชื่อนี้ในบริษัท') + '</div>';
      return;
    }
    box.innerHTML = list.map(function (p) {
      var already = !!S.user(global.OrbitAuth.orbitId(p.oid));
      return '<button class="person" data-act="pick-person" data-oid="' + R.esc(p.oid) +
        '" data-name="' + R.esc(p.name) + '" data-email="' + R.esc(p.email) + '"' +
        (already ? ' disabled' : '') + '>' +
        R.avatar({ name: p.name, color: '#8a8a92' }) +
        '<span><b>' + R.esc(p.name) + '</b><em>' + R.esc(p.email) +
        '</em></span>' +
        '<i>' + (already ? L('มีอยู่แล้ว') : L('เพิ่ม')) + '</i></button>';
    }).join('');
  }

  /* UX ธ.ค. ข้อ 22 — ตัวเลือกปลายทางแบบค้นหาได้ แยกตามโปรเจกต์ › เซกชัน (ใช้กับ "เพิ่มเข้าโปรเจกต์อื่น" และ "สร้างงานจากหน้าเอกสาร")
   * ค่าที่เลือกอยู่ใน input ซ่อน id ที่ให้มา รูป "pid|sid" (personal = ค่าว่าง "งานของฉัน") ตัวจัดการเดิมอ่านค่าจากช่องนั้นได้เหมือนเดิม */
  function destPickerHtml(id, projects, opts) {
    opts = opts || {};
    var cur = opts.value || '';
    var h = '<input type="hidden" id="' + R.esc(id) + '" value="' + R.esc(cur) + '">' +
      '<div class="dpk" data-for="' + R.esc(id) + '"><input class="dpk-q inp" type="search" autocomplete="off" placeholder="' +
      R.esc(L('ค้นหาโปรเจกต์หรือเซกชัน')) + '" aria-label="' + R.esc(L('ค้นหาโปรเจกต์หรือเซกชัน')) + '">' +
      '<div class="dpk-list" role="listbox" aria-label="' + R.esc(opts.label || L('ปลายทาง')) + '">';
    var opt = function (v, label, search, sub) {
      var on = v === cur;
      return '<button type="button" class="dpk-opt' + (sub ? ' sub' : '') + (on ? ' on' : '') + '" role="option" aria-selected="' + on + '" data-act="dpk-pick" data-v="' +
        R.esc(v) + '" data-s="' + R.esc(String(search).toLowerCase()) + '">' + label + (on ? '<span class="dpk-ck">' + I('check', 13) + '</span>' : '') + '</button>';
    };
    if (opts.personal) h += '<div class="dpk-grp">' + opt('', I('lock', 13) + ' <span class="grow">' + R.esc(opts.personal) + '</span>', opts.personal) + '</div>';
    projects.forEach(function (p) {
      h += '<div class="dpk-grp"><div class="dpk-h"><span class="swatch" style="background:' + R.esc(p.color) + '"></span>' + R.esc(p.name) + '</div>';
      (p.sections || []).forEach(function (s) {
        h += opt(p.id + '|' + s.id, '<span class="grow">' + R.esc(s.name) + '</span>', p.name + ' ' + s.name, true);
      });
      h += '</div>';
    });
    if (!projects.length && !opts.personal) h += '<div class="dpk-none">' + R.esc(L('ไม่มีโปรเจกต์ให้เลือก')) + '</div>';
    return h + '<div class="dpk-none" hidden>' + R.esc(L('ไม่พบโปรเจกต์หรือเซกชันที่ตรง')) + '</div></div></div>';
  }

  function addHomeModal(taskId) {
    var current = {};
    S.projectsOfTask(taskId).forEach(function (x) { current[x.project.id] = true; });
    var h = '<h2>' + L('เพิ่มงานนี้เข้าโปรเจกต์อื่น') + '</h2>';
    h += '<p style="font-size:13px;color:var(--fg-soft);margin:0 0 14px">' +
      L('งานชิ้นเดียวอยู่ได้หลายโปรเจกต์ แก้ที่ไหนก็อัปเดตทุกที่') + '</p>';
    var list = S.visibleProjects().filter(function (p) {
      return S.canInProject(p.id, 'edit') && !current[p.id];   // เพิ่มงานเข้าโปรเจกต์ที่แก้ไม่ได้ ไม่ควรทำได้
    });
    if (!list.length) h += '<div style="color:var(--fg-faint)">' + L('อยู่ครบทุกโปรเจกต์แล้ว') + '</div>';
    else h += destPickerHtml('ahTarget', list, { label: L('เลือกโปรเจกต์และเซกชัน') });
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button>' +
      (list.length ? '<button class="btn btn-primary" data-act="do-add-home" data-id="' + R.esc(taskId) + '">' + L('เพิ่ม') + '</button>' : '') + '</div>';
    return h;
  }

  /* ลำดับก่อนหลังของงาน — เปิดจากเมนู ⋯ ของแผงงาน (ส่วนนี้ไม่อยู่ในเนื้อแผงแล้ว) และจาก Gantt
   * บน: รายการที่มีอยู่ทั้งสองทาง (render.js depListHtml) · ล่าง: ค้นหางานเพื่อเพิ่มสิ่งที่งานนี้ต้องรอ (แก้งานนี้ได้เท่านั้น) */
  function dependencyModal(taskId) {
    var canW = S.can('write', taskId);
    var h = '<div class="dep-modal" data-id="' + R.esc(taskId) + '"><h2>' + L('ลำดับก่อนหลัง') + '</h2>';
    h += '<div class="dep-list">' + R.depListHtml(taskId) + '</div>';
    if (canW) {
      h += '<div class="dep-h">' + L('เพิ่มงานที่ต้องรอให้เสร็จก่อน') + '</div>';
      h += '<div class="field"><input id="depSearch" placeholder="' + L('พิมพ์เพื่อค้นหางาน') + '" ' +
        'data-act="dep-search"></div>';
      /* UX ธ.ค. ข้อ 7 — งานที่เสร็จแล้วซ่อนไว้ก่อน (ติ๊กเพื่อแสดง) */
      h += '<label class="chk dep-done-tg"><input type="checkbox" id="depDone"> ' + L('แสดงงานที่เสร็จแล้ว') + '</label>';
      h += '<div id="depResults">' + depResults(taskId, '') + '</div>';
    }
    h += '</div>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    return h;
  }

  /** วาดหน้าต่างลำดับก่อนหลังที่เปิดอยู่ใหม่ (หลังเพิ่ม/เอาออก) — ไม่ได้เปิดอยู่ก็ไม่ทำอะไร */
  function refreshDepModal() {
    var box = document.querySelector('#modal .dep-modal');
    if (!box) return;
    var tid = box.dataset.id;
    if (!S.task(tid)) { closeModal(); return; }
    var q = (document.getElementById('depSearch') || {}).value || '';
    var list = box.querySelector('.dep-list');
    if (list) list.innerHTML = R.depListHtml(tid);
    var res = document.getElementById('depResults');
    if (res) res.innerHTML = depResults(tid, q, !!(document.getElementById('depDone') || {}).checked);
  }

  /* UX ธ.ค. ข้อ 7 — งานในโปรเจกต์เดียวกันขึ้นก่อน บอกชื่อโปรเจกต์ทุกแถว และซ่อนงานที่เสร็จแล้ว (เดิมงานของโปรเจกต์อื่นขึ้นก่อน ไม่บอกว่ามาจากไหน) */
  function depResults(taskId, q, showDone) {
    var t = S.task(taskId);
    if (!t) return '';
    q = (q || '').toLowerCase();
    var mine = S.projectsOfTask(t.id).map(function (x) { return x.project.id; });
    var nDone = 0;
    var list = S.db.tasks.filter(function (x) {
      if (x.id === taskId || x.parentId) return false;
      if (t.dependsOn.filter(function (d) { return d.id === x.id; }).length) return false;
      if (q && x.name.toLowerCase().indexOf(q) < 0) return false;
      if (!S.canSeeTask(x.id)) return false;
      if (x.completed && !showDone) { nDone++; return false; }
      return true;
    }).map(function (x) {
      var ps = S.projectsOfTask(x.id).map(function (m) { return m.project; });
      var same = ps.some(function (p) { return mine.indexOf(p.id) >= 0; });
      return { x: x, ps: ps, same: same };
    });
    list.sort(function (a, b) {
      if (a.same !== b.same) return a.same ? -1 : 1;
      if (!!a.x.completed !== !!b.x.completed) return a.x.completed ? 1 : -1;
      return String(a.x.dueOn || '9999').localeCompare(String(b.x.dueOn || '9999'));
    });
    list = list.slice(0, 20);
    var more = nDone && !showDone ? '<div class="dep-hidden">' + R.esc(L('ซ่อนงานที่เสร็จแล้ว {n} งาน', { n: nDone })) + '</div>' : '';
    if (!list.length) return '<div style="color:var(--fg-faint)">' + L('ไม่พบงาน') + '</div>' + more;
    var h = '';
    list.forEach(function (it) {
      var x = it.x;
      var pj = it.ps.length ? it.ps.map(function (p) { return p.name; }).join(', ') : L('งานส่วนตัว');
      h += '<div class="mini-row"><div class="grow"><div>' + R.esc(x.name) + '</div>' +
        '<div class="sub">' + (it.ps[0] ? '<span class="swatch" style="background:' + R.esc(it.ps[0].color) + '"></span>' : '') +
        R.esc(pj) + (it.same ? ' · ' + R.esc(L('โปรเจกต์เดียวกัน')) : '') + ' · ' +
        (x.completed ? L('เสร็จแล้ว') : x.dueOn ? R.esc(L('ครบ {d}', { d: R.fmtDate(x.dueOn) })) : L('ยังไม่เสร็จ')) + '</div></div>' +
        '<button class="btn btn-sm btn-primary" data-act="do-add-dependency" data-id="' +
        R.esc(taskId) + '" data-blocker="' + R.esc(x.id) + '">' + L('เลือก') + '</button></div>';
    });
    return h + more;
  }

  /* ---- แนบไฟล์ ----
   *
   * เลือกไฟล์จากเครื่องอย่างเดียว ไม่มีทางวางลิงก์แล้ว
   * ไฟล์ถูกเก็บมาทั้งก้อนในตัวข้อมูล จึงเปิดและดาวน์โหลดกลับได้โดยไม่ต้องพึ่งที่อื่น
   *
   * แลกมาด้วยเพดานขนาด เพราะพื้นที่ทั้งหมดที่เบราว์เซอร์ให้มีราวสิบสองเมกะ
   * ถ้าไม่คุม ไฟล์ใหญ่ไฟล์เดียวก็กินหมดแล้วงานของทั้งทีมจะบันทึกไม่ลง
   * ตั้งไว้สองเมกะซึ่งครอบคลุมเอกสารและรูปที่ใช้กันจริงเกือบทั้งหมด
   * เกินกว่านั้นบอกไปตรง ๆ ว่าแนบไม่ได้ ดีกว่าปล่อยให้แนบแล้วพังเงียบ ๆ
   */
  var ATT_MAX_BYTES = 2 * 1024 * 1024;     // 2 MB ต่อไฟล์

  function attachmentModal(taskId) {
    return '<h2>' + L('แนบไฟล์') + '</h2>' +
      '<button class="att-drop" data-act="pick-file">' + I('paperclip', 22) +
      '<b>' + L('เลือกไฟล์จากเครื่อง') + '</b>' +
      '<em>' + L('ไฟล์ไม่เกิน {n} MB ต่อไฟล์ เก็บมาทั้งไฟล์และดาวน์โหลดกลับได้',
        { n: Math.round(ATT_MAX_BYTES / 1048576) }) + '</em></button>' +
      '<input type="file" id="atFile" data-act="att-file" data-id="' + R.esc(taskId) + '" hidden>' +
      '<div class="modal-acts"><button class="btn" data-act="close-modal">' +
      L('ยกเลิก') + '</button></div>';
  }

  function takeAttachment(inputEl) {
    var f = inputEl.files && inputEl.files[0];
    var tid = inputEl.dataset.id;
    inputEl.value = '';
    if (!f) return;
    if (f.size > ATT_MAX_BYTES) {
      toast(L('ไฟล์นี้ {mb} MB เกิน {n} MB ที่แนบได้',
        { mb: (f.size / 1048576).toFixed(1), n: Math.round(ATT_MAX_BYTES / 1048576) }));
      return;
    }
    var fr = new FileReader();
    fr.onload = function () {
      S.addAttachment(tid, f.name, fr.result, { size: f.size, mime: f.type });
      closeModal();
      renderAll();
      toast(L('แนบไฟล์แล้ว'), L('ย้อนกลับ'), 'undo');
    };
    fr.onerror = function () { toast(L('อ่านไฟล์ไม่สำเร็จ')); };
    fr.readAsDataURL(f);
  }

  function shortcutsModal() {
    var rows = [
      ['/', L('ไปที่ช่องค้นหา')],
      ['Esc', L('ปิดหน้าต่าง / แผงรายละเอียด')],
      ['Ctrl + Z', L('ย้อนกลับการกระทำล่าสุด')],
      ['Ctrl + Shift + Z', L('ทำซ้ำสิ่งที่เพิ่งย้อนกลับ')],
      ['Ctrl + Enter', L('ส่งความเห็น / ประกาศ (เมื่อเคอร์เซอร์อยู่ในช่องพิมพ์)')],
      ['? / Ctrl + /', L('เปิดหน้าคีย์ลัดนี้')],
      ['Tab + H', L('ไปหน้าแรก')],
      ['Tab + Z', L('ไปงานของฉัน')],
      ['Tab + I', L('ไปกล่องแจ้งเตือน')],
      ['Tab + Q', L('เพิ่มงานด่วน')],
      ['Tab + O', L('ซ่อน/แสดงแถบซ้าย')],
      ['Tab + Enter', L('เปิดรายละเอียดของงานที่เลือก')],
      ['↑ / ↓', L('เลือกงานก่อนหน้า / ถัดไป')],
      ['Tab + Y', L('ทำเครื่องหมายว่าเสร็จ / เปิดใหม่ (งานที่เปิดหรือเลือกอยู่)')],
      ['Tab + D', L('ตั้งกำหนดส่ง')],
      ['Tab + A', L('มอบหมายงาน')],
      ['Tab + M', L('มอบหมายงานที่เปิดอยู่ให้ตัวเอง')],
      ['Tab + T', L('เพิ่มแท็ก')],
      ['Tab + P', L('เพิ่มเข้าโปรเจกต์')],
      ['Tab + S', L('เพิ่มงานย่อย')],
      ['Tab + F', L('เพิ่มผู้ติดตาม')],
      ['Tab + J / Tab + L', L('ติดตาม / เลิกติดตามงาน')],
      (feat('taskExtras') ? ['Tab + K', L('ถูกใจงาน')] : null),
      ['Tab + R', L('แก้รายละเอียด')],
      ['Tab + C', L('ไปที่ช่องความเห็น')],
      ['Tab + Delete', L('ลบงานที่เลือก')],
      ['Tab + X', L('ขยายงานที่เปิดอยู่เต็มจอ (ไม่ได้เปิดงาน = สลับสว่าง/มืด)')],
      ['Shift + Tab + F', L('สร้างงานติดตามผลของงานที่เปิดอยู่')],
      ['Tab + N', L('เพิ่มเซกชันใหม่ในโปรเจกต์')],
      ['J / K', L('กล่องแจ้งเตือน: รายการถัดไป / ก่อนหน้า')],
      ['F / I / U', L('กล่องแจ้งเตือน: บุ๊กมาร์ก / เก็บ / อ่านแล้ว-ยังไม่อ่าน')],
      [L('แป้นภาษาไทย'), L('คีย์ลัดทุกตัวใช้ได้ทั้งแป้นอังกฤษและแป้นไทย (ดูตำแหน่งปุ่ม ไม่ใช่ตัวอักษร)')],
      ['Enter / Shift + Enter', L('เพิ่มงานใต้ / เหนือแถวที่เลือก (มุมมองรายการ)')],
      ['Ctrl + ↑ / ↓', L('เลื่อนงานขึ้น / ลงในเซกชัน')],
      ['Ctrl + Shift + ↑ / ↓', L('ย้ายงานไปเซกชันก่อนหน้า / ถัดไป')],
      ['Shift + Click / Ctrl + Click', L('เลือกหลายงานเป็นช่วง / ทีละงาน')],
      [L('วางหลายบรรทัด'), L('ในช่องเพิ่มงานหรืองานย่อย = สร้างหนึ่งงานต่อบรรทัด')],
      [L('ลากแถวไปวางกลางแถวอื่น'), L('แปลงเป็นงานย่อยของงานนั้น (มุมมองรายการ)')],
      ['Ctrl + B / I / U', L('ตัวหนา / ตัวเอียง / ขีดเส้นใต้ (ในรายละเอียดและความเห็น)')],
      ['Ctrl + Shift + X / M', L('ขีดฆ่า / โค้ด')],
      ['Ctrl + Shift + 8 / 7', L('หัวข้อย่อย / ลำดับเลข')],
      ['Ctrl + K', L('ใส่ลิงก์')],
      ['@', L('อ้างถึงคน งาน หรือโปรเจกต์ (พิมพ์รหัสงานเช่น @REQ-12 ได้)')],
      ['"…"  a | b  -a  a*  ( )', L('ตัวดำเนินการในช่องค้นหา: วลี หรือ ไม่เอา ขึ้นต้นด้วย จัดกลุ่ม')],
      [L('Enter ในช่องเพิ่มงาน'), L('บันทึกแล้วเปิดช่องต่อทันที')],
      ['Delete', L('ลบงานที่เลือกไว้')],
      [L('คลิกช่องสี่เหลี่ยม'), L('เลือกหลายงานเพื่อแก้พร้อมกัน')]
    ];
    rows = rows.filter(Boolean);      // แถวของฟีเจอร์ที่ซ่อนด้วยสวิตช์เป็น null
    if (global.OrbitTabs) rows = rows.concat(global.OrbitTabs.shortcutRows());     // แถบแท็บด้านบน (app/tabs.js)
    var h = '<h2>' + L('คีย์ลัด') + '</h2><div class="shortcuts">';
    rows.filter(function (r) { return r[1] !== 'Approval task' || feat('approvals'); }).forEach(function (r) {
      h += '<div class="sc"><kbd>' + R.esc(r[0]) + '</kbd><span class="d">' +
        R.esc(r[1]) + '</span></div>';
    });
    h += '</div><div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    return h;
  }

  /* Sprint 3 — ทัวร์แนะนำครั้งแรก: 4 หน้า ข้ามได้ทุกเมื่อ แสดงครั้งเดียวต่อคน (บันทึก tourDone ตั้งแต่ตอนแสดง
   * ไม่ใช่ตอนกดจบ — ปิดหน้าต่างทิ้งก็ไม่เด้งซ้ำ) เปิดดูอีกได้จากอภิธานศัพท์ */
  var TOUR = [
    ['ยินดีต้อนรับสู่ Orbit', 'Orbit รวมงานของทีมไว้ที่เดียว: โปรเจกต์ → เซกชัน → งาน เริ่มจากเปิดโปรเจกต์ในเมนูซ้าย'],
    ['เพิ่มงานให้เร็ว', 'ในช่องเพิ่มงานพิมพ์เช่น “ส่งใบเสนอราคา @สมชาย พรุ่งนี้” ระบบจะใส่ผู้รับผิดชอบและกำหนดส่งให้เอง'],
    ['กล่องแจ้งเตือน', 'เรื่องที่เกี่ยวกับคุณอยู่ที่นี่ทั้งหมด เช่น ถูกมอบหมายงาน ถูกพูดถึง มีคนขออนุมัติ'],
    ['หาของและทางลัด', 'กด / เพื่อค้นหางาน หน้า และข้อความ กด ? เพื่อดูคีย์ลัด ถ้าคำไหนไม่เข้าใจ เปิด “ศัพท์ที่ใช้ใน Orbit” จากเมนูซ้าย']
  ];
  function tourModal() {
    var i = Math.max(0, Math.min(TOUR.length - 1, state.tourStep || 0));
    var last = i === TOUR.length - 1;
    var h = '<h2>' + R.esc(L(TOUR[i][0])) + '</h2><p class="tour-body">' + R.esc(L(TOUR[i][1])) + '</p>' +
      '<p class="tour-step">' + L('ขั้นที่ {a} จาก {b}', { a: i + 1, b: TOUR.length }) + '</p><div class="modal-acts">';
    h += '<button class="btn btn-ghost" data-act="close-modal">' + L('ข้ามทัวร์') + '</button>';
    if (i > 0) h += '<button class="btn" data-act="tour-prev">' + L('← ก่อนหน้า') + '</button>';
    h += last ? '<button class="btn btn-primary" data-act="close-modal">' + L('เริ่มใช้งาน') + '</button>'
              : '<button class="btn btn-primary" data-act="tour-next">' + L('ถัดไป →') + '</button>';
    return h + '</div>';
  }
  function maybeTour() {
    setTimeout(function () {
      try {
        if (!S.isActive() || S.pref('tourDone') || ($gate && !$gate.hidden)) return;
        S.setPref('tourDone', true);
        state.tourStep = 0;
        openModal(tourModal());
      } catch (e) { /* ทัวร์ไม่ใช่ของจำเป็น พลาดก็ข้าม */ }
    }, 2500);
  }

  /* Sprint 3 — อภิธานศัพท์: คำที่ Orbit ใช้ อธิบายสั้น ๆ ให้คนใหม่ (และคนที่ย้ายมาจาก Asana) เปิดอ่านได้จากเมนูซ้าย */
  function glossaryModal() {
    var rows = [
      ['โปรเจกต์', 'Project', 'กลุ่มงานที่ทำเรื่องเดียวกัน มีเซกชัน สมาชิก และมุมมองของตัวเอง'],
      ['เซกชัน', 'Section', 'หมวดย่อยในโปรเจกต์ เช่น ค้างอยู่ / กำลังทำ / เสร็จแล้ว (บนบอร์ดเห็นเป็นแถบตั้ง)'],
      ['งาน / งานย่อย', 'Task / subtask', 'สิ่งที่ต้องทำหนึ่งอย่าง งานย่อยคือขั้นตอนเล็ก ๆ ข้างในงาน'],
      ['ผู้รับผิดชอบ', 'Assignee', 'คนที่ต้องทำงานนั้น มีได้คนเดียวต่องาน'],
      ['ผู้ติดตาม', 'Followers', 'คนที่ได้รับแจ้งเตือนเมื่องานเปลี่ยน แต่ไม่ได้เป็นคนทำ'],
      ['หมุดหมาย', 'Milestone', 'จุดสำคัญของโปรเจกต์ ไม่มีระยะเวลา เช่น วันเปิดตัว'],
      ['งานอนุมัติ', 'Approval task', 'งานที่รอให้ใครสักคนตัดสิน: อนุมัติ ขอให้แก้ไข หรือปฏิเสธ'],
      ['ฟิลด์', 'Field', 'ช่องข้อมูลเพิ่มเติมของงาน เช่น งบ ประเภท ลูกค้า'],
      ['ฟอร์ม', 'Form', 'แบบฟอร์มรับเรื่อง กรอกแล้วกลายเป็นงานในโปรเจกต์'],
      ['กฎอัตโนมัติ', 'Automation rule', 'ให้ระบบทำแทนเมื่อเกิดเหตุการณ์ เช่น ทำเสร็จแล้วย้ายไปเซกชันเสร็จแล้ว'],
      ['พอร์ตโฟลิโอ', 'Portfolio', 'รวมหลายโปรเจกต์ไว้ดูภาพรวมในที่เดียว'],
      ['กล่องแจ้งเตือน', 'Inbox', 'ที่รวมเรื่องที่เกี่ยวกับคุณ: มอบหมาย พูดถึง ขออนุมัติ ใกล้ครบกำหนด'],
      ['ผู้ดูแลโปรเจกต์', 'Project admin', 'จัดการสมาชิกและสิทธิ์ในโปรเจกต์นั้น (ลบโปรเจกต์ได้เฉพาะผู้ดูแลระบบ)'],
      ['ผู้ดูแลระบบ', 'Admin', 'ดูแลทั้งองค์กร: สมาชิก สิทธิ์ การลบโปรเจกต์ และบันทึกการทำงาน']
    ];
    var h = '<h2>' + L('ศัพท์ที่ใช้ใน Orbit') + '</h2><div class="shortcuts">';
    rows.filter(function (r) { return r[1] !== 'Approval task' || feat('approvals'); }).forEach(function (r) {
      h += '<div class="sc"><kbd>' + R.esc(global.I18N.getLang() === 'en' ? r[1] : r[0]) + '</kbd><span class="d">' + R.esc(L(r[2])) + '</span></div>';
    });
    h += '</div><div class="modal-acts"><button class="btn" data-act="show-tour">' + L('ดูทัวร์แนะนำอีกครั้ง') + '</button><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    return h;
  }

  /* ======================================================================
   * 2c — ค้นหาขั้นสูง ฟิลด์ นำเข้า CSV แก้หลายงาน และงานดูแลโปรเจกต์
   * ====================================================================== */

  /** เอาเงื่อนไขของการค้นหาที่บันทึกไว้มาใส่หน้าจอ */
  function loadSavedSearch(ss) {
    if (!ss) return;
    state.adv.conds = S.clone(ss.conds || []);
    state.adv.mode = ss.mode === 'calendar' ? 'calendar' : 'list';
    state.adv.open = !!state.adv.conds.length;
  }

  function goSavedSearch(id) {
    var ss = S.savedSearch(id);
    if (!ss) return;
    state.route = { type: 'search', q: ss.q, ss: ss.id };
    loadSavedSearch(ss);
    clearSel();
    renderAll();
  }

  /** การค้นหาที่บันทึกไว้ถูกแก้ค้างอยู่ (ยังไม่บันทึกทับ) */
  function advDirty() {
    var r = state.route;
    var ss = r.ss ? S.savedSearch(r.ss) : null;
    if (!ss) return false;
    return ss.q !== (r.q || '') || ss.mode !== state.adv.mode ||
      JSON.stringify(ss.conds || []) !== JSON.stringify(state.adv.conds);
  }

  /** เงื่อนไขค้นหาหนึ่งข้อเป็นข้อความสั้น ๆ สำหรับชิป เช่น "กำหนดส่ง เลยมาแล้ว" "ผู้รับผิดชอบ เป็น ฉัน" */
  function advCondText(c) {
    var def = S.filterField('*', c.f);
    if (!def) return L('(ฟิลด์ถูกลบแล้ว)');
    var name = def.custom ? def.label : L(def.label);
    var op = (S.FILTER_OPS[def.kind] || []).filter(function (o) { return o[0] === c.op; })[0];
    var opT = op ? L(op[1]) : '';
    if (def.kind === 'bool') return name + ': ' + opT;
    var v = '';
    if (Array.isArray(c.v) && c.v.length) {
      if (def.kind === 'person' || def.kind === 'select' || def.kind === 'multi') {
        var ch = S.filterChoices('*', c.f) || [];
        v = c.v.map(function (x) {
          if (x === S.ME) return L('ฉัน');
          var o = ch.filter(function (y) { return y[0] === x; })[0];
          return o ? (def.custom || def.kind === 'person' || c.f === 'project' || c.f === 'tags' ? o[1] : L(o[1])) : x;
        }).join(', ');
      } else v = c.v.filter(Boolean).map(function (x) { return R.fmtDate(x); }).join(' – ');
    } else if (c.v != null && c.v !== '' && typeof c.v !== 'object') {
      if (c.op === 'next') return name + ' ' + L('ภายใน {n} วันข้างหน้า', { n: c.v });
      if (c.op === 'last') return name + ' ' + L('ย้อนหลัง {n} วัน', { n: c.v });
      v = def.kind === 'date' && /^\d{4}-/.test(String(c.v)) ? R.fmtDate(c.v) : String(c.v);
    }
    return name + ' ' + opT + (v ? ' ' + v : '');
  }

  /** แถบบนของหน้าค้นหา — ตัวกรอง ทางลัด รายการ/ปฏิทิน บันทึก และแถวเงื่อนไข */
  function advPanelHtml() {
    var a = state.adv, r = state.route;
    var ss = r.ss ? S.savedSearch(r.ss) : null;
    var n = a.conds.length;
    var meOn = a.conds.some(isMeFilter);
    var openOn = a.conds.some(function (c) { return c.f === 'completed' && c.op === 'no'; });
    var h = '<div class="adv-panel"><div class="adv-bar">';
    h += '<button class="vtb-btn' + (n || a.open ? ' on' : '') + '" data-act="adv-toggle">' + I('filter', 14) +
      '<span>' + L('ตัวกรอง') + '</span>' + (n ? '<span class="vtb-n">' + n + '</span>' : '') + '</button>';
    h += '<button class="flt-chip' + (openOn ? ' on' : '') + '" data-act="as-quick" data-v="open">' +
      I('checkCircle', 12) + ' ' + L('ยังไม่เสร็จ') + '</button>';
    h += '<button class="flt-chip' + (meOn ? ' on' : '') + '" data-act="as-quick" data-v="me">' +
      I('users', 12) + ' ' + L('ผู้รับผิดชอบคือฉัน') + '</button>';
    h += '<span class="grow"></span>';
    h += '<div class="segmented adv-mode">' +
      '<button data-act="adv-mode" data-v="list" class="' + (a.mode !== 'calendar' ? 'on' : '') + '">' + L('รายการ') + '</button>' +
      '<button data-act="adv-mode" data-v="calendar" class="' + (a.mode === 'calendar' ? 'on' : '') + '">' + L('ปฏิทิน') + '</button></div>';
    h += '<button class="vtb-btn icon' + (a.help ? ' on' : '') + '" data-act="adv-help" title="' +
      L('วิธีใช้ตัวดำเนินการค้นหา') + '">?</button>';
    if (ss) {
      if (advDirty()) {
        h += '<button class="btn btn-sm btn-primary" data-act="ss-update" data-id="' + esc(ss.id) + '">' + L('บันทึกทับ') + '</button>';
      }
      h += '<button class="btn btn-sm btn-ghost" data-act="ss-rename" data-id="' + esc(ss.id) + '" title="' +
        L('เปลี่ยนชื่อ') + '">' + I('pencil', 13) + '</button>' +
        '<button class="btn btn-sm btn-ghost" data-act="ss-delete" data-id="' + esc(ss.id) + '" title="' +
        L('ลบการค้นหาที่บันทึกไว้') + '">' + I('trash', 13) + '</button>';
    } else if ((r.q || '').trim() || n) {
      h += '<button class="btn btn-sm" data-act="ss-save" title="' + L('บันทึกไว้ที่แถบซ้าย') + '">' +
        I('star', 13) + ' ' + L('บันทึกการค้นหา') + '</button>';
    }
    h += '</div>';
    if (a.help) h += R.searchHelp();
    /* UX ธ.ค. ข้อ 1/9 — ตัวกรองที่หุบไว้แสดงเป็นชิปบรรทัดเดียว ผลค้นหาจึงอยู่บนจอทันที (เดิมแถวเงื่อนไข 4 แถวดันผลลงไปใต้จอ)
     * และเห็นชัดว่ามีตัวกรองค้างอยู่ ล้างได้ในคลิกเดียว */
    if (!a.open && n) {
      h += '<div class="adv-chips" role="group" aria-label="' + esc(L('ตัวกรองที่ใช้อยู่')) + '">' +
        '<span class="adv-chips-l">' + esc(L('มีตัวกรอง {n} ข้อ', { n: n })) + '</span>';
      a.conds.forEach(function (c, i) {
        h += '<span class="adv-chip">' + esc(advCondText(c)) +
          '<button type="button" class="adv-chip-x" data-act="as-del" data-i="' + i + '" aria-label="' +
          esc(L('เอาเงื่อนไขนี้ออก')) + '" title="' + esc(L('เอาเงื่อนไขนี้ออก')) + '">' + I('close', 11) + '</button></span>';
      });
      h += '<button type="button" class="btn btn-sm btn-ghost" data-act="adv-toggle">' + I('pencil', 12) + ' ' + L('แก้ไขตัวกรอง') + '</button>' +
        '<button type="button" class="btn btn-sm btn-ghost" data-act="as-clear">' + L('ล้างตัวกรอง') + '</button></div>';
    }
    if (a.open) {
      var ffs = S.filterFields('*');
      h += '<div class="adv-conds">';
      a.conds.forEach(function (c, i) {
        var def = S.filterField('*', c.f);
        var ops = def ? S.FILTER_OPS[def.kind] || [] : [];
        h += '<div class="flt-row">' + (i ? '<span class="flt-and">' + L('และ') + '</span>' : '') +
          '<div class="flt-line">' +
          optSelect('as-field', ffs.map(function (x) { return [x.id, x.custom ? x.label : L(x.label)]; })
            .concat(def ? [] : [[c.f, L('(ฟิลด์ถูกลบแล้ว)')]]), c.f, ' data-i="' + i + '"') +
          optSelect('as-op', ops.map(function (o) { return [o[0], L(o[1])]; }), c.op, ' data-i="' + i + '"') +
          '<button class="flt-del" data-act="as-del" data-i="' + i + '" title="' + L('เอาเงื่อนไขนี้ออก') + '">' +
          I('close', 13) + '</button></div>' + fltValueHtml('*', c, i, 'as') + '</div>';
      });
      h += '<div class="opt-acts"><button class="btn btn-sm" data-act="as-add">' + I('plus', 13) + ' ' +
        L('เพิ่มตัวกรอง') + '</button>' +
        (n ? '<button class="btn btn-sm btn-ghost" data-act="as-clear">' + L('ล้างตัวกรอง') + '</button>' : '') + '</div>';
      h += '<p class="opt-note">' + L('ทุกเงื่อนไขต้องตรงพร้อมกัน ค้นได้ทุกโปรเจกต์ที่คุณเห็น งานส่วนตัวของคนอื่นไม่แสดง') + '</p>';
      h += '</div>';
    }
    return h + '</div>';
  }

  /** วาดหน้าค้นหาใหม่โดยไม่เสียโฟกัสช่องค้นหาด้านบน */
  function refreshSearch() {
    $sidebar.innerHTML = R.sidebar(state.route, state.navPick);
    renderViewBody();
    syncHash();
  }

  /* ---------- คีย์ลัดบนแป้นภาษาไทย ----------
   * Tab+D บนแป้นไทยได้ e.key = 'ก' จึงจับคู่ไม่เจอ — ดูตำแหน่งปุ่มจาก e.code (KeyD, Slash …) ก่อน */
  function keyOf(e) {
    var c = e.code || '';
    var m = c.match(/^Key([A-Z])$/);
    if (m) return m[1].toLowerCase();
    m = c.match(/^Digit(\d)$/);
    if (m) return m[1];
    if (c === 'Slash') return '/';
    return String(e.key || '').toLowerCase();
  }

  /** งานที่คีย์ลัดจะทำกับ — งานที่เปิดอยู่ ไม่มีก็แถวที่ถูกชี้ หรืองานที่เลือกไว้ชิ้นเดียว */
  function focusTaskId() {
    if (state.openTaskId && S.task(state.openTaskId)) return state.openTaskId;
    if (state.cursor && S.task(state.cursor)) return state.cursor;
    var ids = selectedIds();
    return ids.length === 1 ? ids[0] : null;
  }

  /** Sprint 1A — ติ๊กเสร็จ/เปิดใหม่ทางเดียวกันทุกที่ (ช่องติ๊กในรายการ งานของฉัน หัวแผงงาน Tab+Y)
   *  เดิมเฉพาะ Ctrl+Enter ที่ขึ้น "ทำเสร็จแล้ว · ย้อนกลับ" กดช่องติ๊กแล้วงานหายจากรายการเงียบ ๆ ไม่รู้จะเอาคืนยังไง */
  function toggleDone(id) {
    var t = S.task(id);
    if (!t) return;
    var was = t.completed;
    /* งานของฉันแบบ Asana — ติ๊กเสร็จแล้วการ์ด/แถวยังอยู่ที่เดิม (วงติ๊กเขียว) จนกว่าจะออกจากหน้า
     * เดิมตัวกรอง "งานที่ยังไม่เสร็จ" ซ่อนทันที งานจึงหายไปต่อหน้าเหมือนถูกลบ */
    if (!was && state.route.type === 'mytasks') state.mt.keep[id] = true;
    if (!was) state.doneTry = { id: id, at: Date.now() };       // UX ธ.ค. ข้อ 8 — ถ้าติดฟิลด์ที่ต้องกรอก จะได้รู้ว่างานไหน
    S.updateTask(id, { completed: !was });
    var now = S.task(id);
    if (now && now.completed !== was) {
      toast(now.completed ? L('ทำเสร็จแล้ว') : L('เปิดงานใหม่แล้ว'), L('เลิกทำ'), 'undo'); if (now.completed) armToast(5000);   // UX#2 — แบบ Asana 5 วิ
    }
  }

  /** เปิดแผงงาน (ถ้ายังไม่เปิด) แล้วทำต่อกับปุ่ม/ช่องในแผง */
  function withDrawer(fn) {
    var id = focusTaskId();
    if (!id) { toast(L('เลือกงานก่อน (คลิกแถว หรือใช้ลูกศรขึ้นลง)')); return; }
    if (state.openTaskId !== id) openTask(id);
    setTimeout(function () { fn(id); }, 0);
  }

  /** แถวงานที่เห็นบนหน้าจอตามลำดับ ใช้กับลูกศรขึ้นลง */
  function visibleTaskIds() {
    var out = [];
    Array.prototype.forEach.call($view.querySelectorAll('.tr[data-id], .row[data-id], .card[data-id]'), function (n) {
      var id = n.dataset.id;
      if (id && out.indexOf(id) < 0 && n.offsetParent !== null) out.push(id);
    });
    return out;
  }

  function moveSelection(delta) {
    var ids = visibleTaskIds();
    if (!ids.length) return false;
    var cur = state.cursor || state.openTaskId;
    var i = ids.indexOf(cur);
    var j = i < 0 ? (delta > 0 ? 0 : ids.length - 1) : Math.max(0, Math.min(ids.length - 1, i + delta));
    var id = ids[j];
    setCursor(id);
    state.selAnchor = id;
    if (state.openTaskId) openTask(id);
    var node = $view.querySelector('[data-id="' + id + '"].tr, [data-id="' + id + '"].row, [data-id="' + id + '"].card');
    if (node && node.scrollIntoView) node.scrollIntoView({ block: 'nearest' });
    /* โฟกัสคีย์บอร์ดอยู่ในแถวของรายการ — ย้ายโฟกัสตามเคอร์เซอร์ไปที่ชื่องานของแถวใหม่ */
    var fa = document.activeElement;
    if (node && fa && $view.contains(fa) && fa.closest && fa.closest('.tr[data-id]')) {
      var nb = node.querySelector('.nm-btn');
      if (nb) { try { nb.focus({ preventScroll: true }); } catch (er) { nb.focus(); } }
    }
    return true;
  }

  /** ไฮไลต์รายการที่เลือกด้วยแป้นพิมพ์ในกล่องแจ้งเตือน (J/K) */
  function markKbCursor() {
    if (state.cursor) {
      var cr = $view.querySelector('.row[data-id="' + state.cursor + '"], .card[data-id="' + state.cursor + '"]');
      if (cr) cr.classList.add('cursor');
    }
    if (state.route.type !== 'inbox' || !state.inbox.cur) return;
    var n = $view.querySelector('.nrow[data-id="' + state.inbox.cur + '"]');
    if (n) n.classList.add('kb-cur');
  }

  function inboxKey(k) {
    var rows = Array.prototype.slice.call($view.querySelectorAll('.nrow[data-id]'));
    if (!rows.length) return false;
    var ids = rows.map(function (r) { return r.dataset.id; });
    var i = ids.indexOf(state.inbox.cur);
    if (k === 'j' || k === 'k') {
      var j = i < 0 ? 0 : Math.max(0, Math.min(ids.length - 1, i + (k === 'j' ? 1 : -1)));
      state.inbox.cur = ids[j];
      rows.forEach(function (r) { r.classList.toggle('kb-cur', r.dataset.id === state.inbox.cur); });
      if (rows[j].scrollIntoView) rows[j].scrollIntoView({ block: 'nearest' });
      return true;
    }
    if (i < 0) { toast(L('กด J หรือ K เพื่อเลือกรายการก่อน')); return true; }
    var nid = ids[i], n = S.notification(nid);
    if (!n) return false;
    if (!S.isActive()) { denyToast(); return true; }
    /* Sprint 2B — แถวที่รวมหลายรายการ: I เก็บทั้งกลุ่ม U อ่าน/ยังไม่อ่านทั้งกลุ่ม (เหมือนปุ่มบนแถว) */
    var grpIds = rows[i].dataset.group ? rows[i].dataset.group.split(',') : null;
    if (grpIds && !n.archived && (k === 'i' || k === 'u')) {
      if (k === 'i') {
        state.inbox.cur = ids[i + 1] || ids[i - 1] || null;
        S.archiveNotifs(grpIds);
        toast(L('เก็บ {n} รายการแล้ว', { n: grpIds.length }), L('ย้อนกลับ'), 'undo');
      } else {
        S.setNotifsRead(grpIds, grpIds.some(function (x) { var q = S.notification(x); return q && !q.read; }));
      }
      return true;
    }
    if (k === 'f') {
      var bm = S.toggleBookmark(nid);
      toast(bm ? L('บุ๊กมาร์กไว้แล้ว ดูได้ที่แท็บบุ๊กมาร์ก') : L('เอาบุ๊กมาร์กออกแล้ว'));
    } else if (k === 'i') {
      /* เก็บแล้วเลื่อนไปรายการถัดไปเอง ไล่เก็บได้รวดเดียว */
      state.inbox.cur = ids[i + 1] || ids[i - 1] || null;
      if (n.archived) S.unarchiveNotification(nid); else S.archiveNotification(nid);
      toast(n.archived ? L('ย้ายกลับไปกิจกรรมแล้ว') : L('เก็บแล้ว'));
    } else if (k === 'u') {
      S.setNotifRead(nid, !n.read);
    } else if (k === 'enter') {
      var row = rows[i];
      if (row) row.click();
    } else return false;
    return true;
  }

  /* ---------- ฟิลด์ คลังฟิลด์ ---------- */

  function fieldTypeLabel(type) {
    var ft = S.FIELD_TYPES.filter(function (x) { return x.id === type; })[0];
    return ft ? L(ft.label) : type;
  }

  /** จัดการฟิลด์ของโปรเจกต์ — แก้ไข ยกขึ้นคลัง เอาออก เพิ่มใหม่ หรือหยิบจากคลัง */
  function fieldsModal(projectId) {
    var p = S.project(projectId);
    var h = '<h2>' + L('ฟิลด์ของ') + ' ' + R.esc(p.name) + '</h2>';
    /* ความสำคัญเป็นฟิลด์ของโปรเจกต์ (แบบ Asana) — เปิดแล้วโผล่ในบล็อกโปรเจกต์ของแผงงาน คอลัมน์รายการ และตัวกรอง */
    h += '<label class="chk fld-prio-opt"><input type="checkbox" data-act="proj-use-prio" data-id="' + R.esc(projectId) +
      '" data-project="' + R.esc(projectId) + '"' + (S.projectUsesPriority(p) ? ' checked' : '') + '> ' +
      L('ใช้ฟิลด์ความสำคัญในโปรเจกต์นี้') + '</label>';
    if (!p.fields.length) {
      h += '<div class="prj-note">' + L('ยังไม่มีฟิลด์') + '</div>';
    }
    p.fields.forEach(function (f) {
      h += '<div class="mini-row fld-row"><div class="grow"><div>' +
        (f.lib ? '<span class="lib-badge" title="' + L('ฟิลด์จากคลังขององค์กร') + '">' + I('building', 11) + '</span> ' : '') +
        R.esc(f.name) + '</div>' +
        '<div class="sub">' + R.esc(fieldTypeLabel(f.type)) +
        (f.type === 'id' ? ' · ' + R.esc(f.prefix + '-' + f.next) + ' ' + L('(เลขถัดไป)') : '') +
        (f.options && f.options.length ? ' · ' + R.esc(f.options.map(function (o) { return o.name; }).join(', ')) : '') +
        (f.notify ? ' · ' + L('แจ้งเมื่อค่าเปลี่ยน') : '') +
        (f.desc ? '<br>' + R.esc(f.desc) : '') + '</div></div>' +
        '<button class="btn btn-sm" data-act="field-edit" data-project="' + R.esc(projectId) + '" data-field="' +
        R.esc(f.id) + '">' + L('แก้ไข') + '</button>' +
        (!f.lib && f.type !== 'id' ? '<button class="btn btn-sm btn-ghost" data-act="field-promote" data-project="' +
          R.esc(projectId) + '" data-field="' + R.esc(f.id) + '" title="' + L('ให้ทุกโปรเจกต์ใช้ฟิลด์นี้ได้') + '">' +
          L('บันทึกลงคลัง') + '</button>' : '') +
        '<button class="btn btn-sm btn-danger" data-act="delete-field" data-project="' +
        R.esc(projectId) + '" data-field="' + R.esc(f.id) + '">' + (f.lib ? L('เอาออก') : L('ลบ')) + '</button></div>';
    });
    h += '<div class="modal-acts fld-acts">' +
      '<button class="btn" data-act="field-lib">' + I('building', 13) + ' ' + L('คลังฟิลด์ขององค์กร') + '</button>' +
      '<span class="grow"></span>' +
      '<button class="btn" data-act="field-lib-pick" data-project="' + R.esc(projectId) + '">' + L('+ จากคลังฟิลด์') + '</button>' +
      '<button class="btn btn-primary" data-act="pick-ftype" data-v="text">' + L('+ ฟิลด์ใหม่') + '</button></div>';
    return h;
  }

  /** เลือกฟิลด์จากคลังมาใช้ในโปรเจกต์ */
  function libPickModal(projectId) {
    var p = S.project(projectId);
    var have = {};
    p.fields.forEach(function (f) { have[f.id] = true; });
    var list = S.fieldLib().filter(function (f) { return !have[f.id]; });
    var h = '<h2>' + L('เพิ่มฟิลด์จากคลัง') + '</h2><p class="prj-note">' +
      L('ฟิลด์จากคลังเป็นฟิลด์เดียวกันทุกโปรเจกต์ แก้ชื่อหรือตัวเลือกที่ใดก็เปลี่ยนทุกที่ งานที่อยู่สองโปรเจกต์มีค่าเดียว') + '</p>';
    if (!list.length) h += '<div class="prj-note">' + L('ไม่มีฟิลด์ในคลังที่ยังไม่ได้ใช้') + '</div>';
    list.forEach(function (f) {
      h += '<div class="mini-row"><div class="grow"><div>' + R.esc(f.name) + '</div><div class="sub">' +
        R.esc(fieldTypeLabel(f.type)) + (f.desc ? ' · ' + R.esc(f.desc) : '') + '</div></div>' +
        '<button class="btn btn-sm btn-primary" data-act="field-lib-use" data-project="' + R.esc(projectId) +
        '" data-field="' + R.esc(f.id) + '">' + L('ใช้') + '</button></div>';
    });
    h += '<div class="modal-acts"><button class="btn" data-act="manage-fields" data-id="' + R.esc(projectId) + '">' +
      L('ย้อนกลับ', { _ctx: 'back' }) + '</button></div>';
    return h;
  }

  /** คลังฟิลด์ขององค์กร — สร้าง แก้ (เปลี่ยนตามทุกโปรเจกต์) เอาออกจากคลัง */
  function libModal() {
    var list = S.fieldLib();
    var h = '<h2>' + L('คลังฟิลด์ขององค์กร') + '</h2><p class="prj-note">' +
      L('ฟิลด์ที่ใช้ร่วมกันได้ทุกโปรเจกต์ แก้ที่นี่แล้วทุกโปรเจกต์ที่ใช้อยู่เปลี่ยนตาม') + '</p>';
    if (!list.length) h += '<div class="prj-note">' + L('ยังไม่มีฟิลด์ในคลัง') + '</div>';
    list.forEach(function (f) {
      var used = S.libUsage(f.id);
      h += '<div class="mini-row"><div class="grow"><div>' + R.esc(f.name) + '</div><div class="sub">' +
        R.esc(fieldTypeLabel(f.type)) + ' · ' + L('ใช้ใน {n} โปรเจกต์', { n: used.length }) +
        (f.desc ? '<br>' + R.esc(f.desc) : '') + '</div></div>' +
        '<button class="btn btn-sm" data-act="field-edit" data-field="' + R.esc(f.id) + '">' + L('แก้ไข') + '</button>' +
        '<button class="btn btn-sm btn-danger" data-act="lib-delete" data-field="' + R.esc(f.id) + '">' +
        L('เอาออกจากคลัง') + '</button></div>';
    });
    var back = state.route.type === 'project'
      ? '<button class="btn" data-act="manage-fields" data-id="' + R.esc(state.route.id) + '">' + L('ย้อนกลับ', { _ctx: 'back' }) + '</button>'
      : '<button class="btn" data-act="close-modal">' + L('ปิด') + '</button>';
    h += '<div class="modal-acts">' + back + '<span class="grow"></span>' +
      '<button class="btn btn-primary" data-act="lib-new">' + L('+ สร้างฟิลด์ในคลัง') + '</button></div>';
    return h;
  }

  /** แก้นิยามฟิลด์ (ของโปรเจกต์ หรือในคลังเมื่อไม่ส่ง projectId) */
  function fieldEditModal(projectId, fieldId) {
    var f = projectId ? (S.project(projectId).fields.filter(function (x) { return x.id === fieldId; })[0])
                      : S.libField(fieldId);
    if (!f) return '';
    var hasOpt = f.type === 'select' || f.type === 'multi';
    var h = '<h2>' + L('แก้ไขฟิลด์') + '</h2>';
    if (f.lib || !projectId) {
      h += '<p class="prj-note">' + I('building', 12) + ' ' +
        L('ฟิลด์จากคลัง — แก้แล้วเปลี่ยนตามทุกโปรเจกต์ที่ใช้ ({n} โปรเจกต์)', { n: S.libUsage(f.id).length }) + '</p>';
    }
    h += '<div class="field"><label>' + L('ชื่อฟิลด์') + ' *</label><input id="feName" value="' + R.esc(f.name) + '"></div>';
    h += '<div class="field"><label>' + L('คำอธิบาย') + '</label><textarea id="feDesc" rows="2" placeholder="' +
      L('บอกทีมว่าฟิลด์นี้ใช้กรอกอะไร') + '">' + R.esc(f.desc || '') + '</textarea></div>';
    h += '<div class="field"><label class="chk"><input type="checkbox" id="feImportant"' + (f.important ? ' checked' : '') + '> ' + L('สำคัญ — แสดงบนการ์ด') + '</label><div class="fld-hint">' + L('แสดงค่าของฟิลด์นี้บนการ์ดบอร์ดและขึ้นก่อนในรายการ แม้ไม่ได้เปิดคอลัมน์ไว้') + '</div></div>';
    if (f.type === 'id') {
      h += '<div class="field"><label>' + L('คำนำหน้ารหัส') + '</label><input id="fePrefix" value="' + R.esc(f.prefix) +
        '" maxlength="8"><div class="fld-hint">' + L('ตัวอักษรอังกฤษหรือตัวเลข เช่น REQ → REQ-12 เลขถัดไปคือ {n}', { n: f.next }) + '</div></div>';
    }
    if (hasOpt) {
      h += '<div class="field"><label>' + L('ตัวเลือก') + '</label><div id="nfOpts">';
      f.options.forEach(function (o) { h += optionRow(o.name, o.color).replace('class="opt-name"', 'class="opt-name" data-old="' + R.esc(o.name) + '"'); });
      h += '</div><button type="button" class="btn btn-sm btn-ghost" data-act="add-option">' + I('plus', 13) + ' ' +
        L('เพิ่มตัวเลือก') + '</button><div class="fld-hint">' + L('เปลี่ยนชื่อตัวเลือกแล้วค่าในงานเปลี่ยนตาม') + '</div></div>';
      h += '<label class="chk"><input type="checkbox" id="feNotify"' + (f.notify ? ' checked' : '') + '> ' +
        L('แจ้งผู้ติดตามงานเมื่อค่าในฟิลด์นี้เปลี่ยน') + '</label>';
    }
    if (f.type === 'formula') h += formulaFieldsHtml(projectId, S.formulaText(f), false, f.id);   // 3c
    if (f.type === 'number' || f.type === 'formula') h += numberFormatFields(f.format);
    h += '<div class="modal-acts"><button class="btn" data-act="' + (projectId ? 'manage-fields' : 'field-lib') +
      '" data-id="' + R.esc(projectId || '') + '">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-field-edit" data-project="' + R.esc(projectId || '') +
      '" data-field="' + R.esc(f.id) + '">' + L('บันทึก') + '</button></div>';
    return h;
  }

  /** ตัวเลือกที่กรอกในหน้าต่าง { name, color, old } */
  function readOptionRows() {
    var out = [];
    Array.prototype.forEach.call(document.querySelectorAll('#nfOpts .opt-row'), function (r) {
      var inp = r.querySelector('.opt-name');
      var v = inp.value.trim();
      if (v) out.push({ name: v, color: rgbToHex(r.querySelector('.opt-dot').style.background), old: inp.dataset.old || null });
    });
    return out;
  }

  /* ---------- นำเข้า CSV แบบจับคู่คอลัมน์ ---------- */

  function csvTargetOptions(pid, cur) {
    var p = S.project(pid);
    var opts = S.CSV_TARGETS.map(function (c) { return [c.id, L(c.label)]; });
    (p.fields || []).forEach(function (f) {
      if (f.type !== 'id') opts.push(['field:' + f.id, L('ฟิลด์: {f}', { f: f.name })]);
    });
    S.CSV_NEW_TYPES.forEach(function (t) {
      opts.push(['new:' + t, L('สร้างฟิลด์ใหม่ ({t})', { t: fieldTypeLabel(t) })]);
    });
    return opts.map(function (o) {
      return '<option value="' + R.esc(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + R.esc(o[1]) + '</option>';
    }).join('');
  }

  function csvMapModal() {
    var c = state.csv;
    var pv;
    try { pv = S.csvPreview(c.pid, c.text, c.preset); } catch (err) {
      return '<h2>' + L('นำเข้างานจาก CSV') + '</h2><p class="prj-note">' + R.esc(L(err.message)) + '</p>' +
        '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    }
    if (!c.map || c.map.length !== pv.head.length) c.map = pv.guess.slice();
    var h = '<h2>' + L('นำเข้างานจาก CSV') + '</h2>';
    h += '<div class="csv-top"><span>' + L('{n} แถว · {c} คอลัมน์', { n: pv.total, c: pv.head.length }) + '</span>' +
      '<label>' + L('การเข้ารหัสไฟล์') + ' <select id="csvEnc" data-act="csv-enc">' +
      '<option value="utf-8"' + (c.enc === 'utf-8' ? ' selected' : '') + '>UTF-8</option>' +
      '<option value="windows-874"' + (c.enc === 'windows-874' ? ' selected' : '') + '>Windows-874 (' + L('ภาษาไทยจาก Excel รุ่นเก่า') + ')</option>' +
      '</select></label></div>';
    h += '<p class="prj-note">' + L('เลือกว่าแต่ละคอลัมน์คืออะไร ถ้าภาษาไทยเป็นตัวประหลาด ให้เปลี่ยนการเข้ารหัส (Excel: บันทึกเป็น “CSV UTF-8” จะได้ผลดีที่สุด) ทุกแถวเป็นงานใหม่ งานหลักและลำดับก่อนหลังจับคู่จากชื่องาน') + '</p>';
    h += '<div class="csv-map">';
    pv.head.forEach(function (hd, k) {
      var samples = pv.sample.map(function (r) { return r[k] || ''; }).filter(Boolean).slice(0, 3);
      h += '<div class="csv-row"><div class="csv-col"><b>' + R.esc(hd || L('(ไม่มีชื่อ)')) + '</b><em>' +
        R.esc(samples.join(' · ').slice(0, 90) || '—') + '</em></div>' +
        '<select class="inp csv-sel" data-act="csv-map" data-k="' + k + '">' + csvTargetOptions(c.pid, c.map[k]) + '</select></div>';
    });
    h += '</div>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      /* คีย์ของปุ่มแยกจาก "นำเข้า {n} งาน" ที่ใช้ในบันทึกการทำงาน (ภาษาอังกฤษเป็นอดีตกาล "imported …") */
      '<button class="btn btn-primary" data-act="do-csv-import">' + L('นำเข้างาน {n} งาน', { n: pv.total }) + '</button></div>';
    return h;
  }

  function readCsvFile(enc) {
    var c = state.csv;
    if (!c || !c.file) return;
    var fr = new FileReader();
    fr.onload = function () {
      c.text = String(fr.result || '');
      c.enc = enc;
      c.map = null;
      openModal(csvMapModal(), true);
    };
    fr.onerror = function () { toast(L('อ่านไฟล์ไม่สำเร็จ')); };
    try { fr.readAsText(c.file, enc); } catch (e) { fr.readAsText(c.file); }
  }

  /* ---------- บทบาทในโปรเจกต์ ---------- */

  function rolesModal(projectId) {
    var p = S.project(projectId);
    var ids = [];
    function add(id) { if (id && ids.indexOf(id) < 0 && S.user(id) && S.user(id).active !== false) ids.push(id); }
    add(p.owner);
    S.projectMembers(projectId).forEach(function (m) { add(m.userId); });
    Object.keys(p.roles || {}).forEach(add);
    /* โปรเจกต์เปิดทั้งองค์กรไม่มีรายชื่อสมาชิก — ให้เลือกจากคนที่ถืองานในโปรเจกต์ แล้วค่อยทุกคน */
    S.tasksInProject(projectId).forEach(function (x) { add(x.task.assigneeId); });
    if (ids.length < 3) S.orgPeople().forEach(function (u) { add(u.id); });
    var h = '<h2>' + L('บทบาทในโปรเจกต์') + '</h2><p class="prj-note">' +
      L('พิมพ์บทบาทของแต่ละคน เช่น ผู้อนุมัติ ผู้ประสานงาน ฝ่ายออกแบบ แสดงที่หน้าภาพรวม ไม่เกี่ยวกับสิทธิ์') + '</p>';
    h += '<div class="roles-grid">';
    ids.forEach(function (id) {
      var u = S.user(id);
      h += '<label class="role-row">' + R.avatar(u, 'sm') + '<span class="nm">' + R.esc(u.name) + '</span>' +
        '<input class="inp role-in" data-user="' + R.esc(id) + '" maxlength="60" value="' +
        R.esc((p.roles || {})[id] || '') + '" placeholder="' + L('บทบาท') + '"></label>';
    });
    h += '</div><div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-roles" data-id="' + R.esc(projectId) + '">' + L('บันทึก') + '</button></div>';
    return h;
  }

  /* ---------- แก้หลายงานพร้อมกัน ---------- */

  function bulkMoreMenu() {
    var r = state.route;
    var h = '';
    function item(act, icon, label, extra) {
      return '<button data-act="' + act + '"' + (extra || '') + '>' + I(icon, 14) + '<span class="grow">' + label + '</span></button>';
    }
    /* QA-A — มือถือ: ปุ่มที่ซ่อนจากแถบหลัก (.bulk-desk) ย้ายมารวมในเมนูนี้ */
    h += '<div class="qa-mob-only">' + item('bulk-due', 'calendar', L('ตั้งกำหนดส่ง')) + item('bulk-reopen', 'repeat', L('เปิดใหม่')) +
      '<select data-act="bulk-assignee" aria-label="' + R.esc(L('มอบหมายให้…')) + '"><option value="">' + L('มอบหมายให้…') + '</option>' +
      S.orgPeople().map(function (u) { return '<option value="' + R.esc(u.id) + '">' + R.esc(u.name) + '</option>'; }).join('') + '</select>' +
      '<select data-act="bulk-priority" aria-label="' + R.esc(L('ความสำคัญ…')) + '"><option value="">' + L('ความสำคัญ…') + '</option>' +
      S.PRIORITIES.map(function (p) { return '<option value="' + p.id + '">' + R.esc(L(p.label)) + '</option>'; }).join('') + '</select>' +
      '<div class="pop-sep"></div></div>';
    if (r.type === 'project' && S.project(r.id)) h += item('bulk-section', 'grid', L('ย้ายไปเซกชัน…'));
    h += item('bulk-project', 'plus', L('เพิ่มเข้าโปรเจกต์…'));
    h += item('bulk-field', 'hash', L('ตั้งค่าฟิลด์…'));
    h += item('bulk-followers', 'users', L('เพิ่มผู้ติดตาม…'));
    h += item('bulk-tag', 'flag', L('เพิ่มแท็ก…'));
    h += '<div class="pop-sep"></div>';
    h += item('bulk-type', 'diamond', L('ทำเป็นหมุดหมาย'), ' data-v="milestone"');
    if (feat('approvals')) h += item('bulk-type', 'checkCircle', L('ทำเป็นงานขออนุมัติ'), ' data-v="approval"');
    h += item('bulk-type', 'check', L('ทำเป็นงานธรรมดา'), ' data-v="task"');
    h += '<div class="pop-sep"></div>';
    h += item('bulk-dep', 'blocked', L('ให้รองานอื่น…'));
    h += item('bulk-chain', 'subtask', L('ต่อลำดับก่อนหลังเป็นสายเดียว'));
    if (feat('taskExtras')) h += item('bulk-merge', 'copy', L('รวมเป็นงานซ้ำ…'));
    h += item('bulk-links', 'link', L('คัดลอกลิงก์'));
    if (r.type === 'project' && S.automations(r.id).some(function (a) { return a.on && a.trigger.type === 'manual'; })) {
      h += '<div class="pop-sep"></div>' + item('auto-bulk', 'bolt', L('รันอัตโนมัติ…'));
    }
    return h;
  }

  /** เลือกโปรเจกต์และคอลัมน์ (ใช้กับเพิ่มหลายงานเข้าโปรเจกต์) */
  function bulkProjectModal() {
    var projs = S.visibleProjects().filter(function (p) { return S.canInProject(p.id, 'edit'); });
    var first = projs[0];
    var h = '<h2>' + L('เพิ่ม {n} งานเข้าโปรเจกต์', { n: selCount() }) + '</h2>';
    h += '<div class="field"><label>' + L('โปรเจกต์') + '</label><select id="mpProject" data-act="mp-project">' +
      projs.map(function (p) { return '<option value="' + R.esc(p.id) + '">' + R.esc(p.icon + ' ' + p.name) + '</option>'; }).join('') +
      '</select></div>';
    h += '<div class="field"><label>' + L('เซกชัน') + '</label><select id="mpSection">' +
      (first ? sectionOptions(first.id) : '') + '</select></div>';
    h += '<p class="prj-note">' + L('งานยังอยู่ในโปรเจกต์เดิมด้วย (อยู่ได้หลายโปรเจกต์) งานย่อยไม่ถูกเพิ่ม') + '</p>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-bulk-project"' + (first ? '' : ' disabled') + '>' + L('เพิ่ม') + '</button></div>';
    return h;
  }

  /** ฟิลด์ที่ตั้งได้กับงานที่เลือก — ฟิลด์ของโปรเจกต์ที่งานเหล่านั้นอยู่ (ไม่รวมรหัสงาน) */
  function bulkFieldList() {
    var seen = {}, out = [];
    selectedIds().forEach(function (id) {
      var t = S.task(id);
      if (!t) return;
      S.projectsOfTask(S.rootOf(t).id).forEach(function (x) {
        (x.project.fields || []).forEach(function (f) {
          if (seen[f.id] || f.type === 'id') return;
          seen[f.id] = true;
          out.push({ f: f, p: x.project });
        });
      });
    });
    return out;
  }

  function bulkFieldValueInput(f) {
    if (!f) return '';
    if (f.type === 'select' || f.type === 'multi') {
      return '<div class="flt-chips" id="bfVal">' + f.options.map(function (o) {
        return '<button type="button" class="flt-chip" data-act="bf-opt" data-v="' + R.esc(o.name) + '"' +
          (f.type === 'select' ? ' data-single="1"' : '') + '><i class="flt-dot" style="background:' + R.esc(o.color) +
          '"></i>' + R.esc(o.name) + '</button>';
      }).join('') + '</div>';
    }
    if (f.type === 'person') {
      return '<select id="bfVal" class="inp"><option value="">—</option>' + S.orgPeople().filter(function (u) {
        return u.active !== false;
      }).map(function (u) { return '<option value="' + R.esc(u.id) + '">' + R.esc(u.name) + '</option>'; }).join('') + '</select>';
    }
    return '<input id="bfVal" class="inp" type="' + (f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text') +
      '"' + (f.type === 'number' ? ' step="any"' : '') + '>';
  }

  function bulkFieldModal(fid) {
    var list = bulkFieldList();
    var h = '<h2>' + L('ตั้งค่าฟิลด์ให้ {n} งาน', { n: selCount() }) + '</h2>';
    if (!list.length) {
      return h + '<p class="prj-note">' + L('งานที่เลือกไม่ได้อยู่ในโปรเจกต์ที่มีฟิลด์') + '</p>' +
        '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    }
    var cur = list.filter(function (x) { return x.f.id === fid; })[0] || list[0];
    h += '<div class="field"><label>' + L('ฟิลด์') + '</label><select id="bfField" data-act="bf-field">' +
      list.map(function (x) {
        return '<option value="' + R.esc(x.f.id) + '"' + (x === cur ? ' selected' : '') + '>' + R.esc(x.f.name + ' · ' + x.p.name) + '</option>';
      }).join('') + '</select></div>';
    h += '<div class="field"><label>' + L('ค่า') + '</label>' + bulkFieldValueInput(cur.f) + '</div>';
    h += '<p class="prj-note">' + L('เว้นว่าง = ล้างค่า') + '</p>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-bulk-field" data-field="' + R.esc(cur.f.id) + '">' + L('ตั้งค่า') + '</button></div>';
    return h;
  }

  function bulkFollowersModal() {
    var h = '<h2>' + L('เพิ่มผู้ติดตามให้ {n} งาน', { n: selCount() }) + '</h2><div class="dup-grid people">';
    S.orgPeople().forEach(function (u) {
      if (u.active === false) return;
      h += '<label class="chk"><input type="checkbox" class="bf-user" value="' + R.esc(u.id) + '"> ' +
        R.avatar(u, 'sm') + ' ' + R.esc(u.name) + '</label>';
    });
    h += '</div><div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-bulk-followers">' + L('เพิ่ม') + '</button></div>';
    return h;
  }

  function bulkDepModal() {
    return '<h2>' + L('ให้ {n} งานที่เลือกรองานไหน', { n: selCount() }) + '</h2>' +
      '<p class="prj-note">' + L('งานที่เลือกทั้งหมดจะรองานนี้ให้เสร็จก่อน (จบ → เริ่ม)') + '</p>' +
      '<div class="field"><input id="bdSearch" placeholder="' + L('พิมพ์เพื่อค้นหางาน') + '"></div>' +
      '<div id="bdResults">' + bulkDepResults('') + '</div>' +
      '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
  }

  function bulkDepResults(q) {
    var sel = state.sel;
    q = (q || '').trim();
    var list = q ? S.searchAdv({ q: q, limit: 40 }) : S.db.tasks.filter(function (t) {
      return !t.completed && S.canSeeTask(t.id);
    }).slice(0, 40);
    list = list.filter(function (t) { return !sel[t.id]; }).slice(0, 12);
    if (!list.length) return '<div class="prj-note">' + L('ไม่พบงาน') + '</div>';
    return list.map(function (x) {
      var home = S.projectsOfTask(S.rootOf(x).id)[0];
      return '<div class="mini-row"><div class="grow"><div>' + R.esc(x.name) + '</div><div class="sub">' +
        R.esc(home ? home.project.name : L('ไม่อยู่ในโปรเจกต์')) + '</div></div>' +
        '<button class="btn btn-sm btn-primary" data-act="do-bulk-dep" data-target="' + R.esc(x.id) + '">' +
        L('เลือก') + '</button></div>';
    }).join('');
  }

  function bulkMergeModal() {
    var ids = selectedIds();
    var h = '<h2>' + L('รวม {n} งานเป็นงานเดียว', { n: ids.length }) + '</h2><p class="prj-note">' +
      L('เลือกงานหลักที่จะเก็บไว้ งานที่เหลือจะถูกติ๊กเสร็จและเติม [ซ้ำ] หน้าชื่อ แท็ก ผู้ติดตาม และคนที่ถูกใจย้ายไปที่งานหลัก') + '</p>';
    ids.forEach(function (id) {
      var t = S.task(id);
      if (!t) return;
      h += '<div class="mini-row"><div class="grow"><div>' + R.esc(t.name) + '</div></div>' +
        '<button class="btn btn-sm btn-primary" data-act="do-bulk-merge" data-target="' + R.esc(id) + '">' +
        L('เก็บงานนี้') + '</button></div>';
    });
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button></div>';
    return h;
  }

  function appUrl() { return global.location.origin + global.location.pathname; }

  /* ---------- สลับบัญชีเพื่อดูมุมของคนอื่น ----------
   *
   * มีไว้ให้ลองดูว่าคนอื่นเห็นหน้าจอแบบไหน ตอนสาธิตและตอนตั้งค่าสิทธิ์
   * เดิมสลับไปเป็นใครก็ได้ รวมถึงบัญชีผู้ดูแล
   * สมาชิกธรรมดาจึงกดสองครั้งก็เข้าหน้าผู้ดูแลและโหลดข้อมูลทั้งก้อนออกไปได้
   * ซึ่งทำให้การซ่อนเมนูผู้ดูแลไม่มีความหมายอะไรเลย
   *
   * จึงให้สลับได้เฉพาะบัญชีที่สิทธิ์ไม่สูงกว่าตัวเอง — ดูลงได้ ไต่ขึ้นไม่ได้
   * แล้วจำต้นทางไว้ใน sessionStorage เพื่อให้มีทางกลับเสมอ
   * เก็บใน sessionStorage ไม่ใช่ในฐานข้อมูล เพราะเป็นเรื่องของแท็บนี้เท่านั้น
   * ไม่ควรติดไปกับข้อมูลที่ซิงก์ขึ้นส่วนกลาง
   *
   * นี่คือความเรียบร้อย ไม่ใช่กำแพงความปลอดภัย — ข้อมูลทั้งหมดอยู่ในเบราว์เซอร์
   * คนที่ตั้งใจจริงยังแก้ผ่านเครื่องมือนักพัฒนาได้อยู่ดี ตามที่หน้าผู้ดูแลบอกไว้
   * แต่การมีปุ่มให้กดสองทีกับการต้องตั้งใจงัด เป็นคนละเรื่องกัน
   */
  var ROLE_RANK = { admin: 3, member: 2, guest: 1, viewer: 0 };

  function rankOf(userId) {
    var u = S.user(userId);
    return ROLE_RANK[(u && u.role) || 'member'] || 0;
  }

  function viewAsOrigin() {
    try { return global.sessionStorage.getItem('orbit.viewAs') || null; }
    catch (e) { return null; }
  }
  function setViewAsOrigin(id) {
    try {
      if (id) global.sessionStorage.setItem('orbit.viewAs', id);
      else global.sessionStorage.removeItem('orbit.viewAs');
    } catch (e) { /* โหมดไม่ระบุตัวตนห้ามเขียน ก็แค่ไม่มีทางลัดกลับ */ }
  }

  function canSwitchTo(id) {
    if (id === viewAsOrigin()) return true;          // กลับบัญชีเดิมได้เสมอ
    return rankOf(id) <= rankOf(S.db.currentUserId);
  }

  function switchUserModal() {
    var origin = viewAsOrigin();
    var h = '<h2>' + L('สลับผู้ใช้') + '</h2>';
    h += '<p class="prj-note">' +
      L('ใช้ดูว่าคนอื่นเห็นหน้าจอแบบไหน สลับไปบัญชีที่สิทธิ์สูงกว่าตัวเองไม่ได้') + '</p>';

    if (origin && S.user(origin)) {
      h += '<div class="prj-warn">' + I('users', 15) + '<span>' +
        L('ตอนนี้กำลังดูในมุมของคนอื่นอยู่ ต้นทางคือ {name}',
          { name: S.user(origin).name }) + '</span></div>';
    }

    h += '<div style="display:flex;flex-direction:column;gap:6px">';
    S.db.users.forEach(function (u) {
      var now = u.id === S.db.currentUserId;
      var ok = canSwitchTo(u.id);
      h += '<button class="btn" style="justify-content:flex-start"' +
        (now || !ok ? ' disabled' : '') +
        ' data-act="do-switch-user" data-id="' + R.esc(u.id) + '"' +
        (!ok && !now ? ' title="' + L('บัญชีนี้มีสิทธิ์สูงกว่าคุณ') + '"' : '') + '>' +
        R.avatar(u) + ' <span class="grow" style="text-align:left">' + R.esc(u.name) +
        '</span><span style="font-size:12px;color:var(--fg-soft)">' +
        /* บัญชีที่ปิดไปแล้วบอกตรง ๆ — เดิมขึ้นบทบาท ("สมาชิก") เหมือนบัญชีที่ใช้งานได้ */
        (now ? L('ใช้อยู่') : (u.id === origin ? L('กลับบัญชีนี้')
          : u.active === false ? L('ปิดใช้งานแล้ว') : R.roleLabel(u.role))) + '</span></button>';
    });
    h += '</div><div class="modal-acts">' +
      '<button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    return h;
  }

  /* ---------- บันทึกลงเครื่องไม่สำเร็จ ----------
   *
   * บอกสามอย่างตามลำดับที่คนต้องรู้จริง ๆ
   * ตอนนี้เสียหายแค่ไหน ทำอะไรทันทีเพื่อไม่ให้งานหาย แล้วค่อยแก้ที่ต้นเหตุ
   * ปุ่มแรกคือดาวน์โหลดสำรอง เพราะเป็นอย่างเดียวที่กันงานหายได้เดี๋ยวนี้
   */
  function saveErrorModal() {
    var err = S.saveError();
    if (!err) return '<h2>' + L('บันทึกได้ตามปกติแล้ว') + '</h2>' +
      '<p class="prj-note">' + L('ลองบันทึกอีกครั้งแล้วผ่าน ไม่ต้องทำอะไรเพิ่ม') + '</p>' +
      '<div class="modal-acts"><button class="btn btn-primary" data-act="close-modal">' +
      L('ปิด') + '</button></div>';

    var h = '<h2>' + L('บันทึกลงเครื่องนี้ไม่สำเร็จ') + '</h2>';
    h += '<div class="prj-warn">' + I('alert', 15) + '<span>' +
      L('งานที่แก้หลังจากนี้ยังอยู่บนหน้าจอ แต่') + '<b>' +
      L('จะหายทันทีที่ปิดหรือรีเฟรชหน้า') + '</b></span></div>';

    h += '<p class="prj-note">' + (err.kind === 'full'
      ? L('พื้นที่เก็บข้อมูลของเบราว์เซอร์เต็ม ตอนนี้ข้อมูลมีขนาด {mb} MB',
          { mb: (err.bytes / 1048576).toFixed(1) })
      : L('เบราว์เซอร์นี้ไม่ยอมให้เก็บข้อมูล มักเกิดกับโหมดไม่ระบุตัวตนหรือเครื่องที่ตั้งค่าห้ามเก็บคุกกี้')) +
      '</p>';

    /* ปุ่มสำรองดึงฐานข้อมูลทั้งก้อนออกไป จึงเป็นของผู้ดูแลเท่านั้น
     * คนทั่วไปจึงต้องได้คำแนะนำคนละแบบ ไม่ใช่ปุ่มที่กดแล้วถูกปฏิเสธ */
    if (S.can('manage')) {
      h += '<div class="opt-acts"><button class="btn btn-primary" data-act="export">' +
        I('arrowDown', 14) + ' ' + L('ดาวน์โหลดสำรองเดี๋ยวนี้') + '</button></div>';
    } else {
      h += '<p class="prj-note"><b>' +
        L('สิ่งที่ควรทำตอนนี้ คัดลอกงานที่เพิ่งแก้ไปเก็บไว้ที่อื่นก่อน แล้วแจ้งผู้ดูแลระบบ') +
        '</b></p>';
    }

    if (err.kind === 'full') {
      var phB = S.photoTotalBytes();
      h += '<p class="prj-note">' + L('จากนั้นลดขนาดข้อมูลลง เช่น') + '</p><ul class="prj-list">';
      if (phB > 200000) {
        h += '<li>' + L('รูปประจำตัวรวมกัน {kb} KB — เอารูปที่ไม่จำเป็นออกได้ที่ตั้งค่า',
          { kb: Math.round(phB / 1024) }) + '</li>';
      }
      h += '<li>' + L('เก็บโปรเจกต์ที่จบแล้วเข้าคลัง') + '</li>';
      h += '<li>' + L('ล้างข้อมูลเบราว์เซอร์ของเว็บอื่นที่ไม่ได้ใช้') + '</li>';
      h += '</ul>';
    }

    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' +
      L('ปิด') + '</button></div>';
    return h;
  }

  /* ---------- ตั้งค่าของฉัน ----------
   *
   * รวมทุกอย่างที่เป็น "ของตัวฉัน" ไว้ที่เดียว โครงเดียวกับ Settings ของ Asana
   * แท็บซ้ายเหมือนหน้าตั้งค่าโปรเจกต์ ใช้ CSS ชุดเดียวกัน เพื่อให้สองที่นี้หน้าตาเหมือนกัน
   */
  var SET_TABS = [
    ['general',  'ทั่วไป'],
    ['profile',  'โปรไฟล์'],
    ['notify',   'การแจ้งเตือน'],
    ['account',  'บัญชี'],
    ['display',  'การแสดงผล']
  ];
  /* ข้อมูลและสำรอง (สำรอง/กู้คืน/บันทึกข้อผิดพลาด) อยู่ที่ จัดการองค์กร → ข้อมูลและสำรอง ที่เดียว
   * เดิมมีแท็บซ้ำในหน้าตั้งค่าที่มีแค่ลิงก์ไปหน้านั้น (ลบออก ธ.ค. 2026) */

  /* สวิตช์มีชื่อจากหัวข้อตัวหนา และคำอธิบายจากบรรทัดใต้ (aria-labelledby/-describedby) — เดิมโปรแกรมอ่านหน้าจออ่านแค่ "สวิตช์ ปิด" */
  var setToggleSeq = 0;
  function setToggle(act, label, on, desc, extra) {
    var tid = 'stg-' + (++setToggleSeq);
    return '<div class="opt-toggle"><div class="grow"><b id="' + tid + '">' + R.esc(label) + '</b>' +
      (desc ? '<em id="' + tid + '-d">' + R.esc(desc) + '</em>' : '') + '</div>' +
      '<button class="switch' + (on ? ' on' : '') + '" data-act="' + act + '"' +
      (extra || '') + ' role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-labelledby="' + tid + '"' +
      (desc ? ' aria-describedby="' + tid + '-d"' : '') + '><i></i></button></div>';
  }

  function segmented(act, options, current, label) {
    var h = '<div class="segmented" role="group"' + (label ? ' aria-label="' + R.esc(label) + '"' : '') + '>';
    options.forEach(function (o) {
      h += '<button data-act="' + act + '" data-v="' + R.esc(o[0]) + '" class="' +
        (current === o[0] ? 'on' : '') + '" aria-pressed="' + (current === o[0]) + '">' + R.esc(o[1]) + '</button>';
    });
    return h + '</div>';
  }

  function settingsModal(tab) {
    var me = S.me();
    tab = tab || 'general';

    var tabs = SET_TABS;
    if (!tabs.some(function (t) { return t[0] === tab; })) tab = 'general';

    var h = '<h2>' + L('ตั้งค่า') + '</h2>';
    h += '<div class="prj-set"><nav class="prj-tabs">';
    tabs.forEach(function (t) {
      h += '<button class="' + (tab === t[0] ? 'on' : '') +
        '" data-act="open-settings" data-tab="' + t[0] + '">' + L(t[1]) + '</button>';
    });
    h += '</nav><div class="prj-pane">';

    if (tab === 'general') {
      /* Sprint 3 — ภาษาอยู่แท็บ "ทั่วไป" (เดิมซ่อนอยู่ในแท็บแสดงผล) */
      h += '<div class="prj-2col">';
      h += '<div><label class="opt-lbl">' + L('ภาษา') + '</label>' +
        segmented('set-lang', [['th', 'ไทย'], ['en', 'English']], global.I18N.getLang()) + '</div>';
      h += '</div>';
      if (S.isAdmin()) {      // Sprint 3 — ภาษาเริ่มต้น/ความเป็นส่วนตัวของโปรเจกต์ใหม่ขององค์กร ย้ายไป จัดการองค์กร → สิทธิ์และความปลอดภัย
        h += '<p class="prj-note">' + I('shield', 14) + ' <button class="as-link" data-act="go-admin-security">' + L('ค่าเริ่มต้นขององค์กร (ภาษา ความเป็นส่วนตัวของโปรเจกต์ใหม่) อยู่ที่ จัดการองค์กร → สิทธิ์และความปลอดภัย') + '</button></p>';
        /* ตรวจเทคนิค B1 — วันหยุดราชการที่ใช้เลื่อนงานที่รออยู่และนับวันทำงาน ผู้ดูแลเพิ่มปีถัดไปเองได้ */
        h += '<label class="opt-lbl" for="setHolidays">' + L('วันหยุดราชการ') + '</label>' +
          '<p class="opt-note" style="margin-top:0">' + esc(L('บรรทัดละวัน เช่น 2028-01-03 ชดเชยวันขึ้นปีใหม่ (ปี พ.ศ. ได้) ใช้ข้ามวันตอนเลื่อนงานที่รออยู่ และนับวันทำงาน ลบทั้งหมดแล้วบันทึก = กลับไปใช้วันหยุดตั้งต้นปี 2026–2027')) + '</p>' +
          '<textarea id="setHolidays" class="inp" rows="6" style="width:100%;font-family:var(--mono, monospace)">' + esc(S.holidaysText()) + '</textarea>' +
          '<div class="modal-acts" style="justify-content:flex-start"><button class="btn btn-sm" data-act="save-holidays">' + L('บันทึกวันหยุด') + '</button></div>';
      }
      h += '<div class="opt-sep"></div>';
      h += '<label class="opt-lbl">' + L('หน้าที่เปิดเมื่อเข้าแอป') + '</label>' +
        segmented('set-landing', [['home', L('หน้าแรก')], ['mytasks', L('งานของฉัน')],
                                  ['inbox', L('กล่องแจ้งเตือน')]], S.pref('landing'));
      if (R.landingPicker) h += R.landingPicker(S.pref('landing'));    // Sprint 2C — หรือพอร์ตโฟลิโอ/รายงานที่เปิดดูทุกเช้า
      h += '<div class="opt-sep"></div>';
      h += setToggle('set-shortcuts', L('เปิดใช้คีย์ลัด'), !!S.pref('shortcuts'),
        L('กด Tab ค้างแล้วตามด้วยตัวอักษร เพื่อข้ามไปหน้าต่าง ๆ ปิดไว้ถ้าพิมพ์ไทยแล้วชนกัน'));
      h += setToggle('set-confirmdel', L('ถามยืนยันก่อนลบงาน'), !!S.pref('confirmDelete'),
        L('ปิดไว้ถ้าลบงานบ่อยและมั่นใจว่ากด Ctrl+Z ทัน'));
      h += '<div class="opt-acts"><button class="btn btn-sm" data-act="show-shortcuts">' +
        I('keyboard', 14) + ' ' + L('ดูคีย์ลัดทั้งหมด') + '</button>' +
        /* เทมเพลตงานเป็นเครื่องมือทำงานปกติ ไม่ใช่งานผู้ดูแล
         * เดิมอยู่ในแท็บสำรองข้อมูล พอซ่อนแท็บนั้นจากคนทั่วไปจึงต้องย้ายออกมา */
        '<button class="btn btn-sm" data-act="manage-templates">' +
        I('star', 14) + ' ' + L('เทมเพลตงาน') + '</button>' +
        '<button class="btn btn-sm" data-act="go-trash">' +
        I('trash', 14) + ' ' + L('ถังขยะ') + '</button></div>';
    }

    if (tab === 'profile') {
      /* --- รูปประจำตัว --- */
      h += '<label class="opt-lbl">' + L('รูปของคุณ') + '</label>';
      h += '<div class="photo-row">' + R.avatar(me, 'xl') + '<div class="grow">';
      h += '<div class="photo-acts">' +
        '<button class="as-link" data-act="pick-photo">' +
        (me && me.photo ? L('เปลี่ยนรูป') : L('อัปโหลดรูปใหม่')) + '</button>' +
        (me && me.photo
          ? '<span class="sep">·</span><button class="as-link danger" data-act="remove-photo">' +
            L('เอารูปออก') + '</button>' : '') + '</div>';
      h += '<em class="photo-note">' +
        L('รูปช่วยให้เพื่อนร่วมงานจำคุณได้เร็วกว่าตัวย่อชื่อ') +
        (me && me.photo
          ? ' · ' + L('ตอนนี้ {kb} KB', { kb: Math.round(S.photoBytes(me.photo) / 1024) })
          : '') + '</em>';
      /* input ซ่อนไว้ ปุ่มข้างบนเป็นตัวกด — ปุ่มเลือกไฟล์ของเบราว์เซอร์
       * จัดหน้าตาให้เข้ากับที่เหลือไม่ได้ และเขียนภาษาไทยไม่ได้ด้วย */
      h += '<input type="file" id="prPhoto" data-act="photo-file" accept="image/*" hidden>';
      h += '</div></div>';

      h += '<label class="opt-lbl">' + L('สีประจำตัว') + '</label>' +
        '<div class="swatch-pick" id="pColors">';
      S.PALETTE.forEach(function (c) {
        h += '<button type="button" data-color="' + c + '" class="' +
          (me && c === me.color ? 'on' : '') + '" style="background:' + c + '"></button>';
      });
      h += '</div><p class="prj-note" style="margin-top:6px">' +
        L('ใช้เป็นพื้นหลังตัวย่อชื่อ ตอนที่ยังไม่ได้ใส่รูป และเป็นสีของคุณบนไทม์ไลน์') + '</p>';

      h += '<div class="prj-2col" style="margin-top:8px">';
      h += '<div class="field"><label>' + L('ชื่อที่แสดง') + '</label>' +
        '<input id="prName" value="' + R.esc(me ? me.name : '') + '"></div>';
      h += '<div class="field"><label>' + L('คำสรรพนาม') + '</label>' +
        '<input id="prPron" value="' + R.esc((me && me.pronouns) || '') +
        '" placeholder="' + L('เช่น เขา/เธอ หรือ he/him') + '"></div>';
      h += '<div class="field"><label>' + L('ตำแหน่งงาน') + '</label>' +
        '<input id="prTitle" value="' + R.esc((me && me.title) || '') +
        '" placeholder="' + L('เช่น ผู้จัดการฝ่ายพัฒนาธุรกิจ') + '"></div>';
      h += '<div class="field"><label>' + L('ฝ่ายหรือทีม') + '</label>' +
        '<input id="prDept" value="' + R.esc((me && me.dept) || '') +
        '" placeholder="' + L('เช่น พัฒนาธุรกิจ') + '"></div>';
      h += '<div class="field"><label>' + L('อีเมล') + '</label>' +
        '<input value="' + R.esc(me ? me.email : '') + '" disabled></div>';
      h += '</div>';
      h += '<div class="field"><label>' + L('เกี่ยวกับฉัน') + '</label>' +
        '<textarea id="prAbout" rows="3" placeholder="' +
        L('ทำอะไรอยู่ ถนัดเรื่องไหน ติดต่อยังไงเร็วที่สุด') + '">' +
        R.esc((me && me.about) || '') + '</textarea></div>';
      h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
        '<button class="btn btn-primary" data-act="save-profile">' + L('บันทึก') + '</button></div>';
    }

    if (tab === 'notify') {
      h += '<p class="prj-note">' +
        L('เลือกว่าเรื่องไหนควรขึ้นในกล่องแจ้งเตือน ปิดเรื่องที่ไม่สำคัญออก กล่องแจ้งเตือนจะได้ยังน่าอ่าน') + '</p>';
      S.NOTIFY_KINDS.forEach(function (k) {
        if (k.id === 'timelog' && !feat('timesheets')) return;      // ซ่อนด้วยสวิตช์ใน flags.json
        if (k.id === 'approval' && !feat('approvals')) return;
        /* Sprint 2B — ค่าเริ่มต้นตามชนิด (บันทึกเวลาปิดไว้ก่อน) อ่านจากที่เดียวกับตอนส่งจริง */
        var on = me ? S.wantsNotify(me.id, k.id) : k.def !== false;
        h += setToggle('set-notify', L(k.label), on, k.desc ? L(k.desc) : '',
          ' data-kind="' + k.id + '"');
      });
      /* ห้ามรบกวนประจำวัน — พักแบบครั้งเดียวกดได้จากปุ่มพระจันทร์ในกล่องแจ้งเตือน */
      var dnd = S.dndOf();
      var sched = !!(dnd.from && dnd.to);
      h += '<label class="opt-lbl">' + L('ห้ามรบกวน') + '</label>';
      h += setToggle('dnd-sched', L('ห้ามรบกวนทุกวันตามช่วงเวลา'), sched,
        L('ในช่วงนี้ไม่ขึ้นตัวเลขแดงและไม่เด้งเตือน รายการยังเข้ากล่องแจ้งเตือนครบ'));
      if (sched) {
        h += '<div class="dnd-times">' + L('ตั้งแต่') +
          ' <input class="inp" type="time" data-act="dnd-from" value="' + R.esc(dnd.from) + '"> ' + L('ถึง') +
          ' <input class="inp" type="time" data-act="dnd-to" value="' + R.esc(dnd.to) + '"></div>';
      }
      if (dnd.until && Date.parse(dnd.until) > Date.now()) {
        var du = new Date(dnd.until);
        h += '<div class="dnd-now">' + I('moon', 14) + '<span class="grow">' +
          R.esc(L('ห้ามรบกวนถึง {t}', { t: R.fmtDate(S.iso(du)) + ' ' + R.fmtTime(du) })) + '</span>' +
          '<button class="btn btn-sm" data-act="dnd-off">' + L('เลิกพัก') + '</button></div>';
      }
      if (EXT.hooks.settingsNotify) h += EXT.hooks.settingsNotify();     // 4b — แจ้งเตือนของเบราว์เซอร์
      h += '<div class="prj-warn">' + I('alert', 15) + '<span>' +
        L('ยังไม่มีการแจ้งเตือนทางอีเมล ทุกอย่างจะเข้ากล่องแจ้งเตือนใน Orbit') +      // Sprint 1A — ไม่พูดถึงระบบหลังบ้าน
        '</span></div>';
      h += '<div class="modal-acts"><button class="btn btn-primary" data-act="close-modal">' + L('ปิด') + '</button></div>';
    }

    if (tab === 'account') {
      var team = global.OrbitSync && global.OrbitSync.state.mode === 'team';
      h += '<label class="opt-lbl">' + L('องค์กร') + '</label>' +
        '<div class="opt-base">' + I('building', 15) + '<span class="grow">' +
        R.esc((global.OrbitConfig && global.OrbitConfig.orgName) || 'Srichand') + '</span>' +
        '<span class="chip">' + (team ? L('โหมดทีม') : L('โหมดเครื่องเดียว')) + '</span></div>';

      h += '<label class="opt-lbl">' + L('เกี่ยวกับแอป') + '</label>' +
        '<div class="opt-base"><span class="grow">Orbit ' + R.esc(global.ORBIT_VERSION || '') + '</span>' +
        '<span class="chip" title="' + R.esc(L('ประวัติการเปลี่ยนแปลง: CHANGELOG.md')) + '">' + R.esc((global.OrbitConfig && global.OrbitConfig.orgName) || '') + '</span></div>';

      h += '<label class="opt-lbl">' + L('อีเมลที่ใช้เข้าระบบ') + '</label>' +
        '<div class="opt-base">' + I('signIn', 15) + '<span class="grow">' +
        R.esc(me ? me.email : '-') + '</span>' + R.authTag(me) + '</div>';

      h += '<label class="opt-lbl">' + L('บทบาทในองค์กร') + '</label>' +
        '<div class="opt-base">' + I('shield', 15) + '<span class="grow">' +
        R.esc(R.roleLabel(S.role())) + '</span>' +
        '<em style="font-style:normal;font-size:12.5px;color:var(--fg-faint)">' +
        L('ผู้ดูแลระบบเท่านั้นที่เปลี่ยนได้') + '</em></div>';

      if (team) h += '<div class="prj-warn">' + I('alert', 15) + '<span>' +
        L('เข้าระบบด้วยบัญชี Microsoft ของบริษัท เปลี่ยนรหัสผ่านหรือตั้งการยืนยันสองชั้นได้ที่บัญชี Microsoft ของคุณ') +   // Sprint 1A
        '</span></div>';

      if (team) {
        h += '<div class="opt-acts"><button class="btn btn-danger" data-act="sign-out">' +
          I('signOut', 14) + ' ' + L('ออกจากระบบ') + '</button></div>';
      }
    }

    if (tab === 'display') {
      h += '<div class="prj-2col">';
      h += '<div><label class="opt-lbl">' + L('ธีม') + '</label>' +
        segmented('set-theme', [['auto', L('ตามระบบ')], ['light', L('สว่าง')],
                                ['dark', L('มืด')]], S.pref('theme')) + '</div>';
      h += '</div>';
      h += '<label class="opt-lbl">' + L('วันแรกของสัปดาห์') + '</label>' +
        segmented('set-firstday', [['auto', L('อัตโนมัติ')], ['sun', L('อาทิตย์')],
                                   ['mon', L('จันทร์')]], S.pref('firstDay'));
      h += '<div class="opt-sep"></div>';
      h += setToggle('set-compact', L('โหมดแน่น'), !!S.pref('compact'),
        L('ลดระยะห่างของแถวในรายการ บอร์ด และแกนต์ เห็นงานได้มากขึ้นต่อหนึ่งหน้าจอ'));
      h += setToggle('set-rownum', L('แสดงเลขบรรทัด'), !!S.pref('rowNumbers'),
        L('ใส่เลขลำดับหน้าแถวในมุมมองรายการ ใช้อ้างอิงตอนคุยกันได้'));
      /* แถบแท็บของแอป (app/tabs.js) — จำต่อคนต่อเครื่อง ไม่แสดงบนจอมือถือ */
      if (global.OrbitTabs) h += setToggle('set-apptabs', L('แสดงแถบแท็บด้านบน'), global.OrbitTabs.isOn(),
        L('เปิดหลายหน้าไว้เป็นแท็บ สลับไปมาได้ในคลิกเดียว (จำไว้ในเครื่องนี้ ไม่แสดงบนจอมือถือ)'));
      h += '<div class="modal-acts"><button class="btn btn-primary" data-act="close-modal">' + L('ปิด') + '</button></div>';
    }

    h += '</div></div>';
    return h;
  }

  /** โอนงานที่ค้างอยู่ให้คนอื่น
   *
   * @param withDisable เปิดจากปุ่มปิดบัญชี จึงต้องปิดบัญชีต่อหลังโอนเสร็จในคราวเดียว
   *                    ถ้าแยกสองขั้น คนจะโอนแล้วลืมปิด หรือปิดแล้วลืมโอน
   */
  /**
   * @param opts.role  เปลี่ยนบทบาทเป็นค่านี้หลังโอนงาน (Sprint 1B — เปลี่ยนเป็นดูอย่างเดียว)
   */
  function handoverModal(userId, withDisable, opts) {
    opts = opts || {};
    var u = S.user(userId);
    if (!u) return '';
    var list = S.openTasksOf(userId);
    /* Sprint 1B — บุคคลภายนอก (เอเจนซี ฟรีแลนซ์) ไม่ใช่คนรับช่วงงานในองค์กร
     * เดิมอยู่ในรายชื่อปะปนกับพนักงาน เลือกผิดคนเดียวงานภายในทั้งหมดไปถึงคนนอกพร้อมความเห็นทุกอัน
     * จึงซ่อนไว้เป็นค่าเริ่มต้น ติ๊ก "แสดงบุคคลภายนอก" ก่อนถึงจะเลือกได้ และมีคำเตือนกำกับ */
    var others = S.orgPeople().filter(function (x) {
      return x.id !== userId && x.active !== false && x.role !== 'viewer';
    });
    var staff = others.filter(function (x) { return x.role !== 'guest'; });
    var guests = others.filter(function (x) { return x.role === 'guest'; });
    var showGuests = !!state.hoGuests;
    /* adm-share F — ทุกอย่างที่ผูกกับคนนี้ (งาน อนุมัติที่รออยู่ โปรเจกต์ ทีมที่เป็นผู้ดูแลคนเดียว พอร์ตโฟลิโอ เป้าหมาย ฟอร์ม กฎอัตโนมัติ)
     * เดิมโอนแค่งานกับโปรเจกต์ ที่เหลือค้างอยู่กับบัญชีที่ปิด/ลบแล้วโดยไม่มีใครรู้ — ตอนนี้เห็นครบและโอนให้คนเดียวในคลิกเดียว */
    var plan = S.handoverPlan(userId);
    var full = !!(withDisable || opts.role || opts.remove);
    var nm = function (o) { return o.name || (o.form && o.form.name) || (o.rule && o.rule.name) || ''; };
    var KINDS = [
      ['tasks', 'งานที่ยังไม่เสร็จ {n} งาน'], ['approvals', 'อนุมัติที่รออยู่ {n} งาน'],
      ['projects', 'เจ้าของ/ผู้ดูแลโปรเจกต์ {n} โปรเจกต์'], ['teams', 'ผู้ดูแลทีม {n} ทีม'],
      ['portfolios', 'เจ้าของพอร์ตโฟลิโอ {n} พอร์ต'], ['goals', 'เจ้าของเป้าหมาย {n} เป้าหมาย'],
      ['forms', 'ผู้รับเรื่องจากฟอร์ม {n} ฟอร์ม'], ['rules', 'กฎอัตโนมัติที่มอบงานให้ {n} กฎ']
    ];

    var rm = !!opts.remove;
    var h = '<h2>' + (rm ? R.esc(L('ลบ {name} ออกจากองค์กร', { name: u.name })) : withDisable ? L('ปิดบัญชีและโอนงานต่อ') : opts.role ? L('เปลี่ยนบทบาทและโอนงานต่อ') : L('โอนงานต่อ')) + '</h2>';
    h += '<div class="look-prev">' + R.avatar(u, 'lg') +
      '<div><b>' + R.esc(u.name) + '</b>' +
      '<div style="font-size:12.5px;color:var(--fg-soft)">' + R.esc(u.email || '') + '</div></div></div>';

    /* จัดการองค์กร (ข้อ 6) — ลบออก: บอกผลให้ครบก่อนกด และชี้ทางที่เบากว่า (ปิดบัญชี) */
    if (rm) {
      h += '<div class="prj-warn">' + I('alert', 15) + '<span>' + R.esc(list.length
        ? L('งานที่ยังไม่เสร็จ {n} งานจะโอนให้คนที่เลือกด้านล่าง ชื่อจะหายจากรายชื่อสมาชิก ทีม และโปรเจกต์ทั้งหมด', { n: list.length })
        : L('ไม่มีงานที่ยังไม่เสร็จ ชื่อจะหายจากรายชื่อสมาชิก ทีม และโปรเจกต์ทั้งหมด')) + '</span></div>';
      h += '<div class="ho-hint">' + I('note', 15) + '<span>' + R.esc(L('ถ้าแค่พักงานหรือลาออก แนะนำ ‘ปิดบัญชี’ แทน ประวัติและชื่อในความเห็นจะยังอยู่')) + '</span>' +
        (u.active !== false ? '<button class="btn btn-sm" data-act="disable-user" data-id="' + R.esc(userId) + '">' + L('ปิดบัญชีแทน') + '</button>' : '') + '</div>';
    }

    if (!rm) h += '<div class="prj-warn">' + I('alert', 15) + '<span>' + (!list.length
      ? L('{name} ยังรับผิดชอบอยู่ {n} รายการ โอนให้คนที่ยังใช้งานอยู่ ไม่งั้นคำขอสิทธิ์ การอนุมัติ และงานจากฟอร์มจะค้าง',
        { name: u.name, n: plan.total })
      : opts.role === 'viewer'
      ? L('มีงานที่ยังไม่เสร็จอยู่ {n} งาน บทบาทผู้ชมติ๊กเสร็จหรือแก้งานของตัวเองไม่ได้ งานจะค้างอยู่กับเขา', { n: list.length })
      : L('มีงานที่ยังไม่เสร็จอยู่ {n} งาน ถ้าปล่อยไว้กับบัญชีที่ปิดแล้ว จะไม่มีใครได้รับแจ้งและงานจะค้างเงียบ ๆ',
        { n: list.length })) + '</span></div>';

    var askTo = !rm || list.length || plan.total;
    if (askTo) {
    h += '<div class="field" style="margin-top:14px"><label for="hoTo">' + L('โอนให้ใคร') + '</label>' +
      '<select id="hoTo">';
    /* UX ธ.ค. ข้อ 17 — หัวหน้าของคนที่ออกขึ้นก่อนและเลือกไว้ให้ · บอกทีมกับอีเมลในรายชื่อ (ชื่อซ้ำกันแยกออก) */
    staff.sort(function (a, b) { return (b.id === u.managerId) - (a.id === u.managerId); });
    staff.forEach(function (x) {
      var tms = (S.teamsOfUser(x.id) || []).map(function (t) { return t.name; }).slice(0, 2).join(', ');
      var extra = [x.title, tms, x.email].filter(Boolean).join(' · ');
      h += '<option value="' + R.esc(x.id) + '"' + (x.id === u.managerId ? ' selected' : '') + '>' + R.esc(x.name) + (x.id === u.managerId ? ' (' + L('หัวหน้า') + ')' : '') +
        (extra ? ' — ' + R.esc(extra) : '') + '</option>';
    });
    if (showGuests && guests.length) {
      h += '<optgroup label="' + R.esc(L('บุคคลภายนอก — จะเห็นงานและความเห็นทั้งหมดที่โอนไป')) + '">';
      guests.forEach(function (x) {
        h += '<option value="' + R.esc(x.id) + '">⚠ ' + R.esc(x.name) + ' (' + R.esc(L('บุคคลภายนอก')) + ')</option>';
      });
      h += '</optgroup>';
    }
    h += '<option value="">' + L('ไม่โอน ปล่อยว่างไว้ (ต้องมีคนมาหยิบเอง)') + '</option>';
    h += '</select></div>';
    if (guests.length) {
      h += '<label class="ho-guests"><input type="checkbox" data-act="ho-guests" data-id="' + R.esc(userId) +
        '" data-off="' + (withDisable ? '1' : '0') + '" data-role="' + R.esc(opts.role || '') + '" data-rm="' + (rm ? '1' : '0') + '"' +
        (showGuests ? ' checked' : '') + '> ' +
        R.esc(L('แสดงบุคคลภายนอกในรายชื่อ ({n} คน) — ไม่แนะนำ', { n: guests.length })) + '</label>';
    }

    /* สิ่งที่จะโอน — ปิดบัญชี/ลบ/เปลี่ยนบทบาท ติ๊กไว้ทุกชนิด · ปุ่มโอนงานในแถว ติ๊กไว้แค่งานกับอนุมัติ
     * ช่องโปรเจกต์คง id="hoProjects" ไว้ให้ทางเดิม (หน้าต่างถามเรื่องคนนอกโปรเจกต์ → กลับมาหน้านี้) */
    if (plan.total) {
      h += '<label class="opt-lbl">' + L('สิ่งที่จะโอน') + '</label><div class="ho-kinds">';
      KINDS.forEach(function (k) {
        var items = plan[k[0]];
        if (!items.length) return;
        var on = full || k[0] === 'tasks' || k[0] === 'approvals';
        var names = items.slice(0, 3).map(nm).filter(Boolean);
        h += '<label class="ho-kind"><input type="checkbox" class="ho-k" data-k="' + k[0] + '"' +
          (k[0] === 'projects' ? ' id="hoProjects"' : '') + (on ? ' checked' : '') + '><span class="grow"><b>' +
          R.esc(L(k[1], { n: items.length })) + '</b>' +
          (names.length ? '<em>' + R.esc(names.join(', ') + (items.length > 3 ? ' …' : '')) + '</em>' : '') + '</span></label>';
      });
      h += '</div>';
    }

    }
    if (list.length) h += '<label class="opt-lbl">' + L('งานที่จะโอน') + '</label>';
    h += '<div class="ho-list">';
    list.slice(0, 12).forEach(function (t) {
      var pj = S.projectsOfTask(t.id)[0];
      h += '<div class="ho-row"><span class="nm">' + R.esc(t.name) + '</span>' +
        (pj ? '<span class="chip">' + R.esc(pj.project.name) + '</span>' : '') +
        (t.dueOn ? '<span class="due' + R.dueClass(t.dueOn, false) + '">' +
          R.fmtDate(t.dueOn) + '</span>' : '') + '</div>';
    });
    if (list.length > 12) {
      h += '<div class="ho-more">+' + (list.length - 12) + ' ' + L('อื่น ๆ') + '</div>';
    }
    h += '</div>';

    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn ' + (rm ? 'btn-danger' : 'btn-primary') + '" data-act="do-handover" data-id="' + R.esc(userId) +
      '" data-off="' + (withDisable ? '1' : '0') + '" data-role="' + R.esc(opts.role || '') + '"' + (rm ? ' data-remove="1"' : '') + '>' +
      (rm ? (list.length ? L('โอนงานแล้วลบออก') : L('ลบออกจากองค์กร')) : withDisable ? L('โอนงานแล้วปิดบัญชี') : opts.role ? L('โอนงานแล้วเปลี่ยนบทบาท') : L('โอนงาน')) + '</button></div>';
    return h;
  }

  function copyModal() {
    return '<h2>' + L('คัดลอกข้อมูลสำรอง') + '</h2>' +
      '<p style="font-size:13px;color:var(--fg-soft);margin:0 0 12px">' +
      L('เลือกทั้งหมดแล้วคัดลอกไปเก็บไว้ในไฟล์ .json หรือโน้ตของคุณ') + '</p>' +
      '<textarea id="dumpBox" readonly style="width:100%;height:220px;font-family:monospace;' +
      'font-size:11px;padding:10px;border:1px solid var(--line);border-radius:var(--radius)">' +
      R.esc(S.exportJSON()) + '</textarea>' +
      '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button>' +
      '<button class="btn btn-primary" data-act="copy-dump">' + L('คัดลอกทั้งหมด') + '</button></div>';
  }

  function pasteModal() {
    return '<h2>' + L('วางข้อมูลกู้คืน') + '</h2>' +
      '<p style="font-size:13px;color:var(--fg-soft);margin:0 0 12px">' +
      L('วางข้อมูล JSON ที่สำรองไว้ แล้วกดกู้คืน — ข้อมูลปัจจุบันจะถูกแทนที่ทั้งหมด') + '</p>' +
      '<textarea id="pasteBox" placeholder="' + L('วางข้อมูลที่นี่') + '" style="width:100%;height:200px;' +
      'font-family:monospace;font-size:11px;padding:10px;border:1px solid var(--line);' +
      'border-radius:var(--radius)"></textarea>' +
      '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="do-paste-import">' + L('กู้คืน') + '</button></div>';
  }

  /* ---------- export / import ---------- */

  function doExport() {
    var json = S.exportJSON();
    var filename = 'orbit-backup-' + S.today() + '.json';

    if (global.claude && typeof global.claude.use === 'function') {
      global.claude.use('downloads').then(function (downloads) {
        if (!downloads) { downloadDirect(json, filename); return; }
        return downloads.save({ filename: filename, data: json }).then(function () {
          toast(L('บันทึกไฟล์สำรองแล้ว'));
        }, function (err) {
          var code = err && err.code;
          if (code === 'declined') { toast(L('ยกเลิกการบันทึก')); return; }
          if (code === 'rate_limited') { toast(L('กำลังรอการยืนยันอยู่ ลองใหม่อีกครั้ง')); return; }
          toast(L('บันทึกไม่สำเร็จ — ใช้ “คัดลอกข้อมูล” แทนได้'));
        });
      }, function () { downloadDirect(json, filename); });
      return;
    }
    downloadDirect(json, filename);
  }

  /** ยิงไฟล์ให้เบราว์เซอร์ดาวน์โหลด ใช้ได้กับทุกชนิดข้อความ */
  function downloadText(text, filename, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /** ชื่อไฟล์ที่ Windows ยอมรับ — ตัดอักขระที่ใช้ในชื่อไฟล์ไม่ได้ทิ้ง */
  function safeFileName(name) {
    return String(name || 'orbit').replace(/[\\/:*?"<>|]/g, '-').trim().slice(0, 60) ||
           'orbit';
  }

  /** msg/mime ไม่ระบุ = ไฟล์สำรอง (JSON) — ส่งออก CSV บอกข้อความของตัวเอง ไม่ใช่ "ไฟล์สำรอง" */
  function downloadDirect(json, filename, msg, mime) {
    downloadText(json, filename, mime || 'application/json');
    toast(msg || L('ดาวน์โหลดไฟล์สำรองแล้ว'));
  }

  /** เลือกไฟล์ CSV แล้วนำเข้าเป็นงานใหม่ในโปรเจกต์ที่เปิดอยู่ */
  function pickCsvFile(projectId) {
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.csv,.xlsx,.xls,text/csv';          // Sprint 4c - รับ Excel ด้วย
    inp.addEventListener('change', function () {
      var f = inp.files[0];
      if (f) startCsvFile(projectId, f, null);
    });
    inp.click();
  }

  function startCsvFile(projectId, f, preset) {
    if (f.size > 5 * 1024 * 1024) { toast(L('ไฟล์ใหญ่เกิน 5 MB')); return; }
    /* 2c — ดูก่อนนำเข้า: จับคู่คอลัมน์ เลือกการเข้ารหัส แล้วค่อยกดนำเข้า */
    state.csv = { pid: projectId, file: f, text: '', enc: 'utf-8', map: null, preset: preset || null };
    if (/\.xlsx?$/i.test(f.name) && global.Orbit4c) {          // Sprint 4c - Excel: แปลงเป็น CSV แล้วใช้ตัวจับคู่คอลัมน์เดิม
      var xc = state.csv;
      toast(L('กำลังอ่านไฟล์ Excel…'));
      global.Orbit4c.xlsxToCsv(f, function (txt) { xc.text = txt; xc.map = null; openModal(csvMapModal(), true); },
        function () { state.csv = null; toast(L('อ่านไฟล์ Excel ไม่สำเร็จ ลองบันทึกเป็น CSV UTF-8 แทน')); });
      return;
    }
    readCsvFile('utf-8');
  }

  /** Autos+Import — ขั้นตอนส่งออกจาก Asana แล้วเลือกไฟล์ที่ได้ */
  function asanaGuideModal(pid) {
    return '<h2>' + L('นำเข้าจาก Asana') + '</h2>' +
      '<ol class="as-guide"><li>' + L('ใน Asana: เปิดโปรเจกต์ → ⋯ → Export/Print → CSV') + '</li>' +
      '<li>' + L('ดาวน์โหลดไฟล์ CSV ที่ได้') + '</li>' +
      '<li>' + L('เลือกไฟล์ที่นี่ — Orbit จะจับคู่หัวคอลัมน์ของ Asana ให้ ดูและแก้ได้ก่อนนำเข้า') + '</li></ol>' +
      '<p class="prj-note">' + L('ผู้รับผิดชอบจับคู่ด้วยอีเมลกับสมาชิกใน Orbit คนที่ไม่ตรงจะเก็บชื่อเดิมไว้ในรายละเอียดงาน คอลัมน์ที่เหลือจะสร้างเป็นฟิลด์ใหม่ นำเข้าแล้วย้อนกลับได้ในครั้งเดียว') + '</p>' +
      '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<label class="btn btn-primary as-file-btn">' + L('เลือกไฟล์ CSV…') +
      '<input type="file" id="asanaFile" accept=".csv,.xlsx,.xls,text/csv" data-act="asana-file" data-id="' + R.esc(pid) + '" hidden></label></div>';
  }

  /* ---------- รูปประจำตัว ----------
   *
   * รูปจากมือถือทุกวันนี้ใบละ 3–5 MB ส่วนพื้นที่ที่เบราว์เซอร์ให้เก็บมีราว 5 MB
   * ถ้าเก็บไฟล์ดิบ คนแรกที่อัปรูปก็ทำให้ข้อมูลของทั้งทีมบันทึกไม่ลงแล้ว
   * จึงย่อและครอปเป็นสี่เหลี่ยมจัตุรัสตั้งแต่ในเบราว์เซอร์ก่อนเก็บ
   * ไล่ลดคุณภาพลงทีละขั้นจนกว่าจะผ่านเพดาน แทนที่จะเดาค่าเดียวแล้วหวังว่าจะพอ
   */
  function shrinkPhoto(file, cb) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      URL.revokeObjectURL(url);
      var side = Math.min(img.width, img.height);      // ครอปกลางเป็นจัตุรัส
      var out = S.PHOTO_PX;
      var cv = document.createElement('canvas');
      cv.width = cv.height = out;
      var cx = cv.getContext('2d');
      cx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2,
                   side, side, 0, 0, out, out);

      var q = 0.86, data = cv.toDataURL('image/jpeg', q);
      while (S.photoBytes(data) > S.PHOTO_MAX_BYTES && q > 0.4) {
        q -= 0.12;
        data = cv.toDataURL('image/jpeg', q);
      }
      cb(null, data);
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      cb(new Error(L('เปิดไฟล์รูปนี้ไม่ได้')));
    };
    img.src = url;
  }

  function takePhoto(inputEl) {
    var f = inputEl.files && inputEl.files[0];
    inputEl.value = '';           // เลือกไฟล์เดิมซ้ำต้องยิง change อีกครั้ง
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { toast(L('ไฟล์ใหญ่เกิน 20 MB')); return; }
    shrinkPhoto(f, function (err, data) {
      if (err) { toast(err.message); return; }
      var res = S.setPhoto(data);
      if (!res.ok) { toast(L(res.reason)); return; }
      renderAll();
      openModal(settingsModal('profile'), true);
      toast(L('เปลี่ยนรูปแล้ว · {kb} KB', { kb: Math.round(res.bytes / 1024) }),
            L('ย้อนกลับ'), 'undo');
    });
  }

  function doImport() {
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.addEventListener('change', function () {
      var f = inp.files[0];
      if (!f) return;
      var fr = new FileReader();
      fr.onload = function () { confirmRestore(fr.result, L('ไฟล์ไม่ถูกต้อง:')); };
      fr.readAsText(f);
    });
    inp.click();
  }

  /* QA-1 — กู้คืนจากไฟล์/วางข้อความ: ตรวจก่อน (ต้องยังมีผู้ดูแล คนที่กดต้องยังเป็นผู้ดูแล ข้อมูลผ่านการตรวจ)
   * แล้วถามยืนยันพร้อมสรุปจำนวน เหมือนปุ่มล้างข้อมูล — เดิมกู้ทันทีโดยไม่ถาม */
  function confirmRestore(text, badPrefix) {
    var chk = S.previewImport(text);
    if (!chk.ok) { toast(badPrefix + ' ' + chk.errors.join(' · ')); return; }
    var sm = chk.summary;
    var body = L('จะแทนข้อมูลทั้งหมดในระบบด้วยข้อมูลชุดนี้: ผู้ใช้ {u} คน · โปรเจกต์ {p} · งาน {t} (ตอนนี้มี {cu} · {cp} · {ct}) แนะนำให้ดาวน์โหลดสำรองของตอนนี้ไว้ก่อน',
      { u: sm.users, p: sm.projects, t: sm.tasks, cu: sm.now.users, cp: sm.now.projects, ct: sm.now.tasks });
    if (sm.dropped) body += ' — ' + L('ข้ามรายการที่ว่างหรือเสีย {n} รายการ', { n: sm.dropped });
    if (chk.warnings.length) body += ' — ' + L('ข้อควรระวัง:') + ' ' + chk.warnings.join(', ');
    askConfirm(L('กู้คืนข้อมูลจากสำรองนี้?'), body, function () {
      try {
        S.importJSON(text);
        state.route = { type: 'home' };
        state.openTaskId = null;
        clearSel();
        renderAll();
        toast(L('กู้คืนข้อมูลสำเร็จ'));
      } catch (e) {
        toast(badPrefix + ' ' + e.message);
      }
    }, { ok: L('แทนข้อมูลทั้งหมด') });
  }

  function copyText(text, okMsg) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:-1000px;left:-1000px';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    if (ok) { toast(okMsg); return; }
    if (global.navigator && navigator.clipboard) {
      navigator.clipboard.writeText(text).then(function () { toast(okMsg); },
        function () { toast(L('คัดลอกอัตโนมัติไม่ได้ — กด Ctrl+C เอง')); });
    } else {
      toast(L('คัดลอกอัตโนมัติไม่ได้ — กด Ctrl+C เอง'));
    }
  }

  /* ---------- selection helpers ---------- */

  function selectedIds() { return Object.keys(state.sel); }

  function doUndo() {
    if (!S.canUndo()) { toast(L('ไม่มีอะไรให้ย้อนกลับ')); return; }
    clearSel();          // ก่อน undo — undo วาดหน้าใหม่ทันที ถ้าล้างทีหลังแถวยังขึ้นว่าเลือกอยู่
    S.undo();
    var u = S.undoLabel();
    if (state.openTaskId && !S.task(state.openTaskId)) state.openTaskId = null;
    toast(L('ย้อนกลับแล้ว:') + ' ' + L(u.label, u.params || undefined));
  }

  function doRedo() {
    if (!S.canRedo()) { toast(L('ไม่มีอะไรให้ทำซ้ำ')); return; }
    clearSel();
    S.redo();
    var u = S.undoLabel();
    if (state.openTaskId && !S.task(state.openTaskId)) state.openTaskId = null;
    toast(L('ทำซ้ำแล้ว:') + ' ' + L(u.label, u.params || undefined));
  }

  /* ---------- click delegation ---------- */

  // เวลาที่ลากแท่งไทม์ไลน์เสร็จล่าสุด
  /* ====================== 3c — ภาพรวม แดชบอร์ด ประกาศ เส้นทางวิกฤต ====================== */

  state.msgFiles = {};        // ไฟล์ที่รอส่งพร้อมประกาศ/คำตอบ { 'new' | 'r:<msgId>': [file] } อยู่แค่ในหน้าจอ
  state.msgFileKey = null;
  state.dashEdit = null;      // { pid, w, isNew } วิดเจ็ตที่กำลังแก้ (สำเนา บันทึกตอนกด "บันทึก")

  /** อ่านไฟล์ที่เลือกเป็น data URI — ไฟล์ที่เกินขนาดข้ามไป แล้วบอกจำนวนที่ข้าม */
  function readFiles(inputEl, max, cb) {
    /* 4b — โหมดทีมอัปขึ้น SharePoint/OneDrive แทน (ui4b2.js) แล้วคืนข้อมูลอ้างอิงรูปแบบเดียวกัน */
    if (EXT.hooks.readFiles && EXT.hooks.readFiles(inputEl, max, cb)) return;
    var files = Array.prototype.slice.call(inputEl.files || []);
    inputEl.value = '';
    if (!files.length) return;
    var out = [], left = files.length, skipped = 0;
    var done = function () { if (--left === 0) cb(out, skipped); };
    files.forEach(function (f) {
      if (f.size > max) { skipped++; done(); return; }
      var rd = new FileReader();
      rd.onload = function () {
        out.push({ id: S.uid('fa'), name: f.name, url: String(rd.result), size: f.size, mime: f.type || null });
        done();
      };
      rd.onerror = function () { skipped++; done(); };
      rd.readAsDataURL(f);
    });
  }
  function skippedToast(n, limit) {
    if (n) toast(L('ข้าม {n} ไฟล์ที่ใหญ่เกิน {m}', { n: n, m: limit }));
  }

  /* ---------- เปลี่ยนวันนอก Gantt/ไทม์ไลน์: เลื่อนงานที่รออยู่ตามให้เลย แล้วบอกในแถบแจ้ง ---------- */
  function setDates(taskId, patch, done) {
    /* QA-A — วันเริ่มต้องไม่เกินวันกำหนดส่ง: ถ้าชนกัน ปรับค่าที่เพิ่งแก้ให้เท่ากับอีกฝั่งแล้วบอกผู้ใช้ */
    var qt = S.task(taskId);
    if (qt) {
      var qs = 'startOn' in patch ? patch.startOn : qt.startOn, qd = 'dueOn' in patch ? patch.dueOn : qt.dueOn;
      if (qs && qd && qs > qd) {
        if ('startOn' in patch) patch.startOn = qd; else patch.dueOn = qs;
        toast(L('วันเริ่มต้องไม่เกินวันกำหนดส่ง — ปรับให้เป็นวันเดียวกันแล้ว'));
        setTimeout(renderAll, 0);
      }
    }
    var list = S.task(taskId) ? S.previewDates(taskId, patch) : [];
    if (!list.length) {
      S.updateTask(taskId, patch);
      if (done) done(0);
      return;
    }
    /* ผู้ใช้ขอ: ไม่ต้องถามก่อน — เลื่อนงานที่รออยู่ตามโหมดของโปรเจกต์ให้เลย (แบบ Asana) แล้วบอกในแถบแจ้ง กดย้อนกลับได้ */
    var nAuto = S.applyDates(taskId, patch, true);
    if (done) done(nAuto);
    toast(nAuto ? L('เปลี่ยนวันแล้ว และเลื่อนงานที่รออยู่ {n} งาน', { n: nAuto }) : L('เปลี่ยนวันแล้ว'), L('ย้อนกลับ'), 'undo');
  }

  /* ---------- Date+Grid — ตัวเลือกวันที่แบบ Asana (ช่วงวัน เริ่ม→กำหนดส่ง) ----------
   * ทุกเซลล์วันที่ (ตารางรายการ Gantt งานของฉัน ฟิลด์วันที่ ตั้งกำหนดส่งหลายงาน) เรียก openDatePicker ตัวเดียวกัน
   * cfg = { range, tid?, read() → {start,due}, apply({start?,due?}) } · งานจริงบันทึกผ่าน setDates (กฎวันเริ่มไม่เกินกำหนดส่ง + ย้อนกลับได้) */
  var dp = null;
  function dpIso(y, m, d) { return y + '-' + (m + 1 < 10 ? '0' : '') + (m + 1) + '-' + (d < 10 ? '0' : '') + d; }
  function dpParts(s) { var p = String(s).split('-'); return { y: +p[0], m: +p[1] - 1, d: +p[2] }; }
  function dpShow(s) { if (!s) return ''; var p = dpParts(s); return p.d + '/' + (p.m + 1) + '/' + global.I18N.year(p.y); }
  function dpParse(txt) {
    txt = (txt || '').trim();
    if (!txt) return '';
    var y, mo, d, m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/.exec(txt);
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else {
      m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/.exec(txt);
      if (!m) return null;
      d = +m[1]; mo = +m[2]; y = +m[3];
    }
    if (y >= 2400) y -= 543;
    var dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d || y < DATE_Y_MIN || y > DATE_Y_MAX) return null;
    return dpIso(y, mo - 1, d);
  }

  function openDatePicker(anchor, cfg, active) {
    if (!anchor) return;
    var pop = openPop(anchor, '');
    if (!pop) return;
    var v = cfg.read();
    var seed = (active === 'start' ? v.start : v.due) || v.due || v.start || S.today();
    var sp = dpParts(seed);
    dp = { pop: pop, anchor: anchor, cfg: cfg, y: sp.y, m: sp.m, active: cfg.range ? (active || 'due') : 'due', hover: null, focus: seed };
    pop.classList.add('dp-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('tabindex', '-1');
    pop.addEventListener('click', dpClick);
    pop.addEventListener('change', dpChange);
    /* คลิก/โฟกัสช่อง "วันเริ่ม" หรือ "กำหนดส่ง" = วันที่กดในปฏิทินครั้งถัดไปลงช่องนั้น (แบบ Asana)
     * เดิมจำช่องเฉพาะตอนพิมพ์หรือกด × ทำให้กดช่องวันเริ่มแล้วเลือกวัน กลายเป็นตั้งกำหนดส่ง */
    pop.addEventListener('focusin', function (ev) {
      var k = ev.target && ev.target.dataset ? ev.target.dataset.dpi : '';
      if (!dp || !k || (k === 'start' && !dp.cfg.range)) return;
      dp.active = k;
      dpMarkActive();
    });
    pop.addEventListener('change', dpRefresh);
    pop.addEventListener('click', dpRefresh);
    pop.addEventListener('keydown', dpKey);
    pop.addEventListener('mouseover', dpOver);
    pop.setAttribute('aria-label', cfg.range ? L('เลือกวันเริ่มและกำหนดส่ง') : L('เลือกวันที่'));
    dpRender(true);
    /* เปิดด้วยเมาส์ (UX ธ.ค. ข้อ 3) — โฟกัสช่องที่กำลังแก้ (วันเริ่ม/กำหนดส่ง) พิมพ์ได้ทันที เดิมโฟกัสอยู่ที่กรอบป๊อปอัป
     * ตัวอักษรที่พิมพ์จึงหายไป แล้ว Enter ไปเลือกวันที่ชี้อยู่ (วันนี้) และหลุดไปเปิดแถวเพิ่มงานในรายการ
     * เปิดด้วยคีย์บอร์ด (การเข้าถึง) — โฟกัสที่ปุ่มวันจริง (roving tabindex) โปรแกรมอ่านหน้าจออ่านวันที่ได้ ลูกศรเลือกวันได้ทันที
     * พิมพ์ตัวอักษรตอนอยู่ในปฏิทิน = กระโดดไปพิมพ์ในช่องที่กำลังแก้ (dpKey) จึงพิมพ์ "ศุกร์" ได้ทั้งสองทาง */
    var fd = global.A11y.viaKeyboard() ? pop.querySelector('.dp-d[tabindex="0"]') : null;
    if (fd) fd.focus(); else dpFocusInput();
  }
  /** โฟกัสและเลือกข้อความในช่องวันที่ที่กำลังแก้ ไม่มีช่องก็โฟกัสกรอบป๊อปอัป */
  function dpFocusInput() {
    if (!dp || !dp.pop) return;
    var inp = dp.pop.querySelector('.dp-i[data-dpi="' + dp.active + '"]');
    if (!inp) { dp.pop.focus(); return; }
    inp.focus();
    try { inp.select(); } catch (e) { /* บางเบราว์เซอร์เลือกข้อความไม่ได้ ไม่เป็นไร */ }
  }
  /** หลังเลือกวัน/กดวันนี้: คนใช้เมาส์ไปที่ช่องพิมพ์ (UX ธ.ค. ข้อ 3) · คนใช้คีย์บอร์ดที่อยู่บนปุ่มวัน/ปุ่มอื่นในกล่อง อยู่ที่เดิม */
  function dpFocusAfter() {
    if (!dp || !dp.pop) return;
    var ae = document.activeElement;
    if (global.A11y.viaKeyboard() && ae && ae !== dp.pop && dp.pop.contains(ae) && ae.tagName !== 'INPUT') return;
    dpFocusInput();
  }

  function dpRender(place) {
    if (!dp) return;
    var cfg = dp.cfg, v = cfg.read(), s = v.start || '', e = v.due || '', range = !!cfg.range;
    var mf = global.I18N.monthsFull(), ws = R.weekStart(), today = S.today();
    var inp = function (k, val, ph) {
      return '<label class="dp-f' + (dp.active === k ? ' on' : '') + '"><input class="dp-i" data-dpi="' + k + '" value="' + esc(dpShow(val)) +
        '" placeholder="' + esc(ph) + '" autocomplete="off" aria-label="' + esc(ph) + '" title="' + esc(L('พิมพ์ได้ เช่น พรุ่งนี้ ศุกร์ 15/12 หรือ 15 ธ.ค.')) + '">' +
        (val ? '<button type="button" class="dp-x" data-dpx="' + k + '" aria-label="' + esc(L('ล้าง')) + '">' + I('close', 11) + '</button>' : '') + '</label>';
    };
    var h = '<div class="dp-in">' + (range ? inp('start', s, L('วันเริ่ม')) : '') + inp('due', e, range ? L('กำหนดส่ง') : L('วันที่')) + '</div>';
    h += '<div class="dp-nav"><button type="button" class="dp-nb prev" data-dpn="-1" aria-label="' + esc(L('เดือนก่อน')) + '">' + I('chevronRight', 14) + '</button>' +
      '<span class="dp-title" id="dpTitle" aria-live="polite">' + esc(mf[dp.m] + ' ' + global.I18N.year(dp.y)) + '</span>' +
      '<button type="button" class="dp-nb" data-dpn="1" aria-label="' + esc(L('เดือนถัดไป')) + '">' + I('chevronRight', 14) + '</button></div>';
    /* หัววันในสัปดาห์เป็นแค่ภาพ — ปุ่มวันแต่ละปุ่มมีชื่อเต็ม ("วันจันทร์ 8 ธันวาคม 2569") แทนหัวคอลัมน์ */
    h += '<div class="dp-dow" aria-hidden="true">' + R.DOWR().map(function (d) { return '<span>' + esc(d) + '</span>'; }).join('') + '</div>' +
      '<div class="dp-grid" role="group" aria-labelledby="dpTitle">';
    var first = new Date(dp.y, dp.m, 1), lead = (first.getDay() - ws + 7) % 7;
    var dim = new Date(dp.y, dp.m + 1, 0).getDate(), cells = Math.ceil((lead + dim) / 7) * 7;
    var dowF = global.I18N.dowFull(), en = global.I18N.getLang() === 'en';
    var fp = dp.focus ? dpParts(dp.focus) : null;
    var inMonth = !!fp && fp.m === dp.m && fp.y === dp.y;
    for (var i = 0; i < cells; i++) {
      var dt = new Date(dp.y, dp.m, 1 - lead + i), key = dpIso(dt.getFullYear(), dt.getMonth(), dt.getDate());
      var full = en ? dowF[dt.getDay()] + ', ' + mf[dt.getMonth()] + ' ' + dt.getDate() + ', ' + dt.getFullYear()
        : L('วัน') + dowF[dt.getDay()] + ' ' + dt.getDate() + ' ' + mf[dt.getMonth()] + ' ' + global.I18N.year(dt.getFullYear());
      var rov = inMonth ? key === dp.focus : (dt.getMonth() === dp.m && dt.getDate() === 1);
      h += '<button type="button" class="dp-d' + (dt.getMonth() !== dp.m ? ' out' : '') + (key === today ? ' today' : '') +
        '" data-dpd="' + key + '" tabindex="' + (rov ? '0' : '-1') + '" aria-label="' + esc(full) + '"' +
        (key === today ? ' aria-current="date"' : '') + ' aria-pressed="false">' + dt.getDate() + '</button>';
    }
    h += '</div>';
    if (cfg.tid && dp.open && S.task(cfg.tid)) h += '<div class="dp-extra">' + R.dpExtraHtml(S.task(cfg.tid), dp.open) + '</div>';
    h += '<div class="dp-foot">';
    if (cfg.tid) {
      h += '<button type="button" class="dp-ic' + (dp.open === 'time' ? ' on' : '') + '" data-dpo="time" aria-pressed="' + (dp.open === 'time') + '" title="' + esc(L('เวลา')) + '" aria-label="' + esc(L('เวลา')) + '">' + I('clock', 15) + '</button>' +
        '<button type="button" class="dp-ic' + (dp.open === 'recur' ? ' on' : '') + '" data-dpo="recur" aria-pressed="' + (dp.open === 'recur') + '" title="' + esc(L('ทำซ้ำ')) + '" aria-label="' + esc(L('ทำซ้ำ')) + '">' + I('repeat', 15) + '</button>';
    }
    h += '<span class="grow"></span><button type="button" class="dp-tx" data-dpt="1">' + esc(L('วันนี้')) + '</button>' +
      '<button type="button" class="dp-tx" data-dpc="1">' + esc(L('ล้าง')) + '</button></div>';
    /* วาดใหม่ทั้งกล่อง = ตัวที่โฟกัสอยู่ถูกแทน — โฟกัสไม่หลุดออกไปที่ body (ไม่งั้นปุ่มที่กดต่อไปเข้าคีย์ลัดของรายการ)
     * ช่องพิมพ์วันที่ → ช่องเดิม (UX ธ.ค. ข้อ 3) · คีย์บอร์ดอยู่บนปุ่มวัน/เดือนก่อน-ถัดไป/วันนี้ … → ปุ่มเทียบเท่า (การเข้าถึง)
     * อย่างอื่น (เมาส์ ปุ่มที่หายไปแล้ว) → ช่องที่กำลังแก้ */
    var fae = document.activeElement, hadFocus = !!(fae && fae !== dp.pop && dp.pop.contains(fae)), fsel = null;
    if (hadFocus) {
      if (fae.dataset && fae.dataset.dpi) fsel = '.dp-i[data-dpi="' + fae.dataset.dpi + '"]';
      else if (fae.classList.contains('dp-d')) fsel = 'day';
      else ['data-dpn', 'data-dpo', 'data-dpt', 'data-dpc'].forEach(function (k) {
        if (!fsel && fae.hasAttribute(k)) fsel = '[' + k + '="' + fae.getAttribute(k) + '"]';
      });
    }
    dp.pop.innerHTML = h;
    dpPaint();
    if (place) keepInView(dp.pop, dp.anchor.getBoundingClientRect());
    if (hadFocus && !dp.pop.contains(document.activeElement)) {
      var kbF = global.A11y.viaKeyboard();
      var fb = fsel && fsel !== 'day' && (kbF || fsel.charAt(0) === '.') ? dp.pop.querySelector(fsel) : null;
      if (fsel === 'day' && kbF) dpFocusDay();
      else if (fb) fb.focus();
      else dpFocusInput();
    }
  }

  /** ระบายแถบช่วง/ปลายช่วง/วันโฟกัสลงปุ่มวันโดยไม่วาดใหม่ (ใช้ตอนเมาส์ผ่านด้วย) */
  function dpPaint() {
    if (!dp) return;
    var v = dp.cfg.read(), s = v.start || '', e = v.due || '', hv = dp.hover, a = s, b = e, pv = false;
    if (dp.cfg.range && s && !e && hv) { a = hv < s ? hv : s; b = hv < s ? s : hv; pv = true; }
    if (!dp.cfg.range) { a = ''; b = e; }
    Array.prototype.forEach.call(dp.pop.querySelectorAll('.dp-d'), function (x) {
      var k = x.dataset.dpd, inR = a && b && k >= a && k <= b;
      x.classList.toggle('in', !!inR && a !== b);
      x.classList.toggle('s', !!(dp.cfg.range && a && b && k === a && a !== b));
      x.classList.toggle('e', !!(b && k === b));
      x.classList.toggle('pv', !!inR && pv);
      x.classList.toggle('foc', k === dp.focus);
      /* วันที่ที่เลือกอยู่ (วันเริ่ม/กำหนดส่ง) = aria-pressed · วันนี้ = aria-current (ตั้งตอนวาด) · ปุ่มที่โฟกัส = tabindex 0 */
      x.setAttribute('aria-pressed', (k === e || (dp.cfg.range && k === s)) ? 'true' : 'false');
      x.setAttribute('tabindex', k === dp.focus ? '0' : '-1');
    });
    /* วันที่โฟกัสไม่อยู่ในเดือนที่แสดง (กดเดือนก่อน/ถัดไป) — วันที่ 1 ของเดือนเป็นจุดเข้าแทน */
    if (!dp.pop.querySelector('.dp-d[tabindex="0"]')) {
      var d1 = dp.pop.querySelector('.dp-d:not(.out)');
      if (d1) d1.setAttribute('tabindex', '0');
    }
  }

  function dpApply(patch) {
    if (!dp) return;
    dp.cfg.apply(patch);
    if (dp && dp.pop && document.body.contains(dp.pop)) dpRender();
  }
  function dpPick(key) {
    if (!dp) return;
    dp.focus = key;
    var cfg = dp.cfg;
    if (!cfg.range) { dpApply({ due: key }); closePops(); return; }
    /* แบบ Asana: กดวันไหนก็ต้องได้ช่วงที่ถูก ไม่โดนกฎ "วันเริ่มไม่เกินกำหนดส่ง" ตีกลับเงียบ ๆ
     * ส่งวันเริ่มและกำหนดส่งไปพร้อมกันเสมอเมื่อช่วงจะกลับด้าน */
    var v = cfg.read(), s = v.start || '', e = v.due || '';
    if (dp.active === 'start') {
      if (e && key > e) dpApply({ start: e, due: key });      // กดหลังกำหนดส่ง — ขยายช่วงไปถึงวันนั้น
      else dpApply({ start: key });
      if (dp) { dp.active = 'due'; dpMarkActive(); dpFocusAfter(); }
    } else if (s && key < s) {                                 // กดก่อนวันเริ่ม — วันนั้นเป็นวันเริ่มใหม่ ช่วงยาวถึงวันเริ่มเดิม/กำหนดส่งเดิม
      dpApply({ start: key, due: e && e > s ? e : s });
    } else dpApply({ due: key });
  }
  /** UX ธ.ค. ข้อ 3 — ปุ่ม "วันนี้" ตั้งวันนี้ลงช่องที่กำลังแก้ (เดิมผ่าน dpPick ซึ่งกดวันก่อนวันเริ่มจะกลายเป็นตั้งวันเริ่มเสมอ)
   *  ช่วงที่จะกลับด้าน (วันเริ่มหลังกำหนดส่ง) ย่อเหลือวันนี้วันเดียว ไม่ให้กฎวันเริ่ม ≤ กำหนดส่งตีกลับเงียบ ๆ */
  function dpToday(td) {
    if (!dp) return;
    dp.focus = td;
    if (!dp.cfg.range) { dpApply({ due: td }); closePops(); return; }
    var v = dp.cfg.read(), s = v.start || '', e = v.due || '';
    if (dp.active === 'start') dpApply(e && e < td ? { start: td, due: td } : { start: td });
    else dpApply(s && s > td ? { start: td, due: td } : { due: td });
    if (dp) dpFocusAfter();
  }
  /** เลือกวันด้วยคีย์บอร์ด (Enter/Space บนปุ่มวัน) — วันของเดือนข้างเคียง (ช่องจาง) พาปฏิทินไปเดือนนั้นแบบเดียวกับคลิก */
  function dpPickKey(key) {
    if (!dp || !key) return;
    var pk = dpParts(key);
    if (pk.m !== dp.m || pk.y !== dp.y) { dp.y = pk.y; dp.m = pk.m; }
    dpPick(key);
  }
  /** ข้อความในช่องวันที่ → 'YYYY-MM-DD' | '' (ว่าง) | null (อ่านไม่ออก)
   *  ตัวเลขแบบเดิม (4/12/2569, 2026-12-04) ก่อน แล้วตัวอ่านเดียวกับช่องเพิ่มงาน (ศุกร์ พรุ่งนี้ 15/12 15 ธ.ค.) */
  function dpParseAny(txt) {
    var v = dpParse(txt);
    if (v !== null) return v;
    v = S.parseDateText(txt);
    if (!v) return v === '' ? '' : null;
    var y = +v.slice(0, 4);
    return y < DATE_Y_MIN || y > DATE_Y_MAX ? null : v;
  }
  /** ไฮไลต์ช่องที่กำลังเลือก (วันเริ่ม/กำหนดส่ง) โดยไม่วาดใหม่ — ไม่ให้ช่องที่กำลังพิมพ์เสียโฟกัส */
  function dpMarkActive() {
    if (!dp || !dp.pop) return;
    Array.prototype.forEach.call(dp.pop.querySelectorAll('.dp-f'), function (f) {
      var i = f.querySelector('.dp-i');
      f.classList.toggle('on', !!i && i.dataset.dpi === dp.active);
    });
  }
  function dpGo(delta) {
    var t = new Date(dp.y, dp.m + delta, 1);
    dp.y = t.getFullYear(); dp.m = t.getMonth();
    dpRender();
  }
  /** แถวเวลา/ทำซ้ำในตัวเลือกวันที่ แก้แล้ววาดซ้ำหลังตัวจัดการกลางบันทึกเสร็จ (ช่องเลขรอบโผล่/หาย) */
  function dpRefresh(ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!dp || !dp.open || !a) return;
    setTimeout(function () { if (dp && dp.pop && document.body.contains(dp.pop)) dpRender(); }, 0);
  }
  function dpClick(ev) {
    ev.stopPropagation();
    /* คลิกในช่องวันเริ่ม/กำหนดส่ง = เลือกช่องนั้น (focusin ก็ทำแล้ว แต่บางเครื่องคลิกช่องที่โฟกัสอยู่แล้วจะไม่เกิด focusin) */
    var fi = ev.target && ev.target.dataset ? ev.target.dataset.dpi : '';
    if (dp && fi && (fi === 'due' || dp.cfg.range)) { dp.active = fi; dpMarkActive(); return; }
    var t = ev.target.closest ? ev.target.closest('button') : null;
    if (!t || !dp) return;
    var d = t.dataset;
    if (d.dpd) {
      var pp = dpParts(d.dpd);
      if (pp.m !== dp.m) { dp.y = pp.y; dp.m = pp.m; }
      dpPick(d.dpd);
    } else if (d.dpn) dpGo(+d.dpn);
    else if (d.dpx) { dp.active = d.dpx; dpApply(d.dpx === 'start' ? { start: null } : { due: null }); if (dp && !dp.cfg.range) closePops(); }
    else if (d.dpc) { var single = !dp.cfg.range; dpApply(single ? { due: null } : { start: null, due: null }); if (single) closePops(); }
    else if (d.dpt) { var td = S.today(), tp = dpParts(td); dp.y = tp.y; dp.m = tp.m; dpToday(td); }
    else if (d.dpo) {
      /* เวลา/ทำซ้ำเปิดเป็นแถวในตัวเลือกวันที่เอง (เหมือน Asana) ไม่ต้องกลับไปแผงงาน */
      if (dp.cfg.tid && state.openTaskId !== dp.cfg.tid) { var keep = dp; openTask(dp.cfg.tid); dp = keep; }   // ตัวจัดการเวลา/ทำซ้ำทำงานกับงานที่เปิดในแผง
      dp.open = dp.open === d.dpo ? null : d.dpo;
      dpRender(true);
    }
  }
  function dpChange(ev) {
    var el = ev.target;
    if (!dp || !el.dataset || !el.dataset.dpi) return;
    var k = el.dataset.dpi;
    var cur = dp.cfg.read()[k] || '';
    if (el.value.trim() === dpShow(cur)) return;                 // ไม่ได้แก้ข้อความ (แค่ออกจากช่อง) — ไม่ต้องทำอะไร
    var val = dpParseAny(el.value);
    if (val === null) {
      toast(L('อ่านวันที่ไม่ออก พิมพ์เช่น พรุ่งนี้ ศุกร์ 15/12 15/12/2569 หรือ 15 ธ.ค.'));
      dpRender(); dpFocusInput(); return;
    }
    var p = {}; p[k] = val || null;
    /* ช่วงที่จะกลับด้าน — วันเริ่มที่พิมพ์เลยกำหนดส่ง/กำหนดส่งก่อนวันเริ่ม ขยับอีกฝั่งตาม (แบบเดียวกับคลิกในปฏิทิน) */
    var v0 = dp.cfg.read();
    if (val && dp.cfg.range && k === 'start' && v0.due && val > v0.due) p.due = val;
    if (val && dp.cfg.range && k === 'due' && v0.start && val < v0.start) p.start = val;
    dp.active = k;
    if (val) { var q = dpParts(val); dp.y = q.y; dp.m = q.m; dp.focus = val; }
    dpApply(p);
    if (dp && !dp.cfg.range) closePops();
    else if (dp) {
      /* พิมพ์วันเริ่มเสร็จ → ไปช่องกำหนดส่งต่อ (แบบ Asana) */
      if (k === 'start') { dp.active = 'due'; dpMarkActive(); }
      dpFocusInput();
    }
  }
  function dpOver(ev) {
    var t = ev.target.closest ? ev.target.closest('.dp-d') : null;
    if (!dp || !t) return;
    if (dp.hover !== t.dataset.dpd) { dp.hover = t.dataset.dpd; dpPaint(); }
  }
  function dpKey(ev) {
    if (!dp) return;
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closePops(); return; }
    var inInput = ev.target && ev.target.tagName === 'INPUT' && ev.target.classList.contains('dp-i');
    var onDay = !!(ev.target && ev.target.classList && ev.target.classList.contains('dp-d'));
    /* UX ธ.ค. ข้อ 3 + การเข้าถึง — ปุ่มที่กดในตัวเลือกวันที่ไม่หลุดไปถึงคีย์ลัดของรายการ
     * (Enter เคยเปิดแถวเพิ่มงานในเซกชันอื่น แล้วโฟกัสกระโดดไป .tr-new-input) ปล่อยเฉพาะ Tab ให้ระบบโฟกัสจัดการตามปกติ */
    if (ev.key !== 'Tab') ev.stopPropagation();
    if (ev.key === 'Enter') {
      if (inInput) {
        /* Enter ในช่องพิมพ์ = ใช้ข้อความที่พิมพ์ (ศุกร์ พรุ่งนี้ 15/12 …) */
        ev.preventDefault();
        var cur = dp.cfg.read()[ev.target.dataset.dpi] || '';
        var same = ev.target.value.trim() === dpShow(cur);
        /* ไม่ได้พิมพ์อะไรใหม่แต่เลื่อนวันด้วยลูกศรขึ้น/ลง = เลือกวันที่ชี้อยู่ */
        if (same && dp.focus && dp.focus !== cur) dpPick(dp.focus);
        else if (same) { if (!dp.cfg.range) closePops(); }
        else dpChange({ target: ev.target });
      } else if (onDay || ev.target === dp.pop) {
        /* Enter บนปุ่มวัน = เลือกวันนั้น (บนกรอบกล่อง = วันที่ชี้อยู่) */
        ev.preventDefault();
        dpPickKey(onDay ? ev.target.dataset.dpd : dp.focus);
      }
      /* ปุ่มอื่น (เดือนก่อน/ถัดไป วันนี้ ล้าง เวลา…) และช่องในแถวเวลา/ทำซ้ำ ทำงานด้วยตัวจัดการของมันเอง */
      return;
    }
    if (ev.key === ' ' && onDay) { ev.preventDefault(); dpPickKey(ev.target.dataset.dpd); return; }
    if (inInput) {
      /* ขึ้น/ลง/PageUp/PageDown ในช่องพิมพ์ = เลื่อนวันในปฏิทิน (ซ้าย/ขวาไว้เลื่อนเคอร์เซอร์ในข้อความ) */
      if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
        ev.preventDefault();
        var fi = dpParts(dp.focus), ni = new Date(fi.y, fi.m, fi.d + (ev.key === 'ArrowUp' ? -7 : 7));
        dp.focus = dpIso(ni.getFullYear(), ni.getMonth(), ni.getDate());
        if (ni.getMonth() !== dp.m || ni.getFullYear() !== dp.y) { dp.y = ni.getFullYear(); dp.m = ni.getMonth(); dpRender(); dpFocusInput(); } else dpPaint();
      } else if (ev.key === 'PageUp' || ev.key === 'PageDown') { ev.preventDefault(); dpGo(ev.key === 'PageUp' ? -1 : 1); dpFocusInput(); }
      return;
    }
    var tg = ev.target && ev.target.tagName;
    if (tg === 'INPUT' || tg === 'SELECT' || tg === 'TEXTAREA') return;     // ช่องในแถวเวลา/ทำซ้ำ
    /* พิมพ์ตัวอักษรตอนอยู่ในปฏิทิน (เปิดด้วยคีย์บอร์ด) = พิมพ์ลงช่องที่กำลังแก้ — ตัวอักษรนี้ลงช่องนั้นเลย */
    if (ev.key && ev.key.length === 1 && ev.key !== ' ' && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.isComposing) {
      dpFocusInput();
      return;
    }
    var step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[ev.key];
    if (step) {
      ev.preventDefault();
      var f = dpParts(dp.focus), n = new Date(f.y, f.m, f.d + step);
      dp.focus = dpIso(n.getFullYear(), n.getMonth(), n.getDate());
      if (n.getMonth() !== dp.m || n.getFullYear() !== dp.y) { dp.y = n.getFullYear(); dp.m = n.getMonth(); dpRender(); } else dpPaint();
      dpFocusDay();
    } else if (ev.key === 'PageUp' || ev.key === 'PageDown') {
      ev.preventDefault();
      var pf = dpParts(dp.focus), pn = new Date(pf.y, pf.m + (ev.key === 'PageUp' ? -1 : 1), 1);
      var pd = Math.min(pf.d, new Date(pn.getFullYear(), pn.getMonth() + 1, 0).getDate());
      dp.focus = dpIso(pn.getFullYear(), pn.getMonth(), pd);
      dpGo(ev.key === 'PageUp' ? -1 : 1);
      dpFocusDay();
    } else if (ev.key === 'Home' || ev.key === 'End') {
      ev.preventDefault();
      var hf = dpParts(dp.focus), hd = new Date(hf.y, hf.m, hf.d), wsH = R.weekStart();
      var off = (hd.getDay() - wsH + 7) % 7;
      hd.setDate(hd.getDate() + (ev.key === 'Home' ? -off : 6 - off));
      dp.focus = dpIso(hd.getFullYear(), hd.getMonth(), hd.getDate());
      if (hd.getMonth() !== dp.m || hd.getFullYear() !== dp.y) { dp.y = hd.getFullYear(); dp.m = hd.getMonth(); dpRender(); } else dpPaint();
      dpFocusDay();
    }
  }
  /** ย้ายโฟกัสจริงไปที่ปุ่มของวันที่โฟกัสอยู่ (ตอนโฟกัสอยู่ในปฏิทิน ไม่แย่งจากช่องพิมพ์วันที่) */
  function dpFocusDay() {
    if (!dp || !dp.pop) return;
    var ae = document.activeElement;
    if (ae && ae.tagName === 'INPUT') return;
    var b = dp.pop.querySelector('.dp-d[data-dpd="' + dp.focus + '"]') || dp.pop.querySelector('.dp-d[tabindex="0"]');
    if (b) b.focus();
  }

  /** ตัวเลือกวันที่ของงาน — active = ช่องที่เซลล์นั้นแก้ ('start' | 'due') */
  function openTaskDatePicker(anchor, tid, active) {
    openDatePicker(anchor, {
      range: true, tid: tid,
      read: function () { var t = S.task(tid) || {}; return { start: t.startOn || '', due: t.dueOn || '' }; },
      apply: function (p) {
        var patch = {};
        if ('start' in p) patch.startOn = p.start;
        if ('due' in p) patch.dueOn = p.due;
        setDates(tid, patch);
      }
    }, active);
  }

  /* ---------- แดชบอร์ด ---------- */
  function widgetOf(pid, wid) {
    return S.dashWidgets(pid).filter(function (w) { return w.id === wid; })[0] || null;
  }
  function dashMenuHtml(pid, wid) {
    var w = widgetOf(pid, wid);
    if (!w) return '';
    var can = S.canEditDash(pid);
    var list = S.dashWidgets(pid), i = list.indexOf(w);
    var item = function (act, icon, label, extra) {
      return '<button data-act="' + act + '" data-w="' + esc(wid) + '"' + (extra || '') + '>' + I(icon, 14) + '<span class="grow">' + label + '</span></button>';
    };
    var h = '';
    if (can) {
      h += item('dash-edit', 'pencil', L('แก้ไขวิดเจ็ต…'));
      h += item('dash-dup', 'copy', L('ทำสำเนา'));
      h += item('dash-size', w.full ? 'shrink' : 'expand', w.full ? L('ครึ่งความกว้าง') : L('เต็มความกว้าง'));
      if (i > 0) h += item('dash-move', 'arrowLeft', L('ย้ายไปก่อนหน้า'), ' data-delta="-1"');
      if (i < list.length - 1) h += item('dash-move', 'arrowRight', L('ย้ายไปถัดไป'), ' data-delta="1"');
    }
    if (w.kind !== 'text') h += item('dash-png', 'image', L('ส่งออกเป็น PNG'));
    if (can) h += '<div class="pop-sep"></div>' + item('dash-del', 'trash', L('ลบวิดเจ็ต'));
    return h;
  }

  function dashSel(k, options, cur) {
    return '<select class="inp" data-act="dwe" data-k="' + k + '">' + options.map(function (o) {
      return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(cur) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('') + '</select>';
  }

  function dashEditHtml() {
    var de = state.dashEdit, w = de.w, pid = de.pid;
    var xs = S.DASH_X.map(function (x) { return [x[0], L(x[1])]; });
    S.dashFieldChoices(pid, false).forEach(function (f) { xs.push(['field:' + f.id, f.name]); });
    var ys = [['count', L('จำนวนงาน')]];
    S.dashFieldChoices(pid, true).forEach(function (f) {
      ys.push(['sum:' + f.id, L('ผลรวมของ {f}', { f: f.name })]);
      ys.push(['avg:' + f.id, L('ค่าเฉลี่ยของ {f}', { f: f.name })]);
    });
    (S.DASH_Y_EXTRA || []).forEach(function (y) { ys.push([y[0], L(y[1])]); });
    var k = w.kind;
    var axis = ['bar', 'stack', 'group', 'line', 'donut', 'lollipop'].indexOf(k) >= 0;
    var burn = k === 'burnup' || k === 'burndown';
    var h = '<h2>' + (de.isNew ? L('เพิ่มวิดเจ็ต') : L('แก้ไขวิดเจ็ต')) + '</h2><div class="dwe">';
    h += '<div class="dwe-kinds">' + S.DASH_KINDS.map(function (x) {
      return '<button class="dwe-kind' + (x[0] === k ? ' on' : '') + '" data-act="dwe-kind" data-v="' + x[0] + '">' + esc(L(x[1])) + '</button>';
    }).join('') + '</div>';
    h += '<div class="field"><label>' + L('ชื่อวิดเจ็ต') + '</label><input class="inp" data-act="dwe" data-k="title" value="' + esc(w.title ? L(w.title) : '') +
      '" placeholder="' + esc(L('ไม่ใส่ก็ได้')) + '"></div>';
    if (k === 'text') {
      h += '<div class="field"><label>' + L('ข้อความ') + '</label><div class="rte-wrap">' + global.RichText.toolbar('page', { image: false }) +
        '<div class="rte rte-doc dwe-text" contenteditable="true" data-blocks="1" data-key="dwt" data-placeholder="' +
        esc(L('เขียนบันทึก ลิงก์ หรือคำอธิบายของแดชบอร์ด')) + '">' + global.RichText.toHtml(w.text, { editable: true, blocks: true }) + '</div></div></div>';
    } else {
      h += '<div class="dwe-row">';
      if (axis) h += '<div class="field"><label>' + (k === 'donut' ? L('แบ่งชิ้นตาม') : L('แกน X')) + '</label>' + dashSel('x', xs, w.x) + '</div>';
      h += '<div class="field"><label>' + (k === 'number' ? L('ค่า') : L('แกน Y')) + '</label>' + dashSel('y', ys, w.y) + '</div>';
      if (k === 'stack' || k === 'group') {
        h += '<div class="field"><label>' + L('แยกชุดข้อมูลตาม') + '</label>' +
          dashSel('split', [['', L('ไม่แยก')]].concat(xs.filter(function (x) { return x[0] !== 'period'; })), w.split) + '</div>';
      }
      h += '</div>';
      if (burn || w.x === 'period') {
        h += '<div class="dwe-row"><div class="field"><label>' + L('ช่วงละ') + '</label>' +
          dashSel('unit', S.DASH_UNITS.map(function (x) { return [x[0], L(x[1])]; }), w.unit) + '</div>' +
          '<div class="field"><label>' + L('ย้อนหลัง (ช่วง)') + '</label><input class="inp" type="number" min="2" max="36" data-act="dwe" data-k="n" value="' + w.n + '"></div>' +
          (w.x === 'period' && !burn ? '<div class="field"><label>' + L('นับตามวันที่') + '</label>' +
            dashSel('date', S.DASH_DATES.map(function (x) { return [x[0], L(x[1])]; }), w.date) + '</div>' : '') + '</div>';
      }
      if (k === 'line' || k === 'bar') {
        h += '<div class="field"><label>' + L('เส้นเป้าหมาย (ไม่ใส่ก็ได้)') + '</label><input class="inp" type="number" step="any" data-act="dwe" data-k="bench" value="' +
          esc(w.bench == null ? '' : w.bench) + '"></div>';
      }
      /* ตัวกรอง — ชุดเดียวกับตัวกรองของมุมมอง */
      h += '<label class="opt-lbl">' + L('ตัวกรอง') + '</label>';
      var ffs = S.filterFields(pid);
      w.filters.forEach(function (c, i) {
        var def = S.filterField(pid, c.f);
        var ops = def ? S.FILTER_OPS[def.kind] || [] : [];
        h += '<div class="flt-row">' + (i ? '<span class="flt-and">' + L('และ') + '</span>' : '') + '<div class="flt-line">' +
          optSelect('dwf-field', ffs.map(function (x) { return [x.id, x.custom ? x.label : L(x.label)]; }), c.f, ' data-i="' + i + '"') +
          optSelect('dwf-op', ops.map(function (o) { return [o[0], L(o[1])]; }), c.op, ' data-i="' + i + '"') +
          '<button class="flt-del" data-act="dwf-del" data-i="' + i + '" title="' + L('เอาเงื่อนไขนี้ออก') + '">' + I('close', 13) + '</button></div>' +
          fltValueHtml(pid, c, i, 'dwf') + '</div>';
      });
      h += '<button class="btn btn-sm" data-act="dwf-add">' + I('plus', 13) + ' ' + L('เพิ่มตัวกรอง') + '</button>';
      h += '<div class="dwe-prev">' + global.Charts.svg(R.widgetSpec(pid, w)) + '</div>';
    }
    h += '</div><div class="modal-actions"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="dash-save">' + L('บันทึก') + '</button></div>';
    return h;
  }
  function refreshDashEdit() {
    var txt = $modal.querySelector('.dwe-text');
    if (txt && state.dashEdit) state.dashEdit.w.text = global.RichText.fromNode(txt, { blocks: true });
    openModal(dashEditHtml(), true);
  }

  function dashClickModal(pid, wid, cat, ser) {
    var w = widgetOf(pid, wid);
    if (!w) return;
    var list = S.dashClickTasks(pid, wid, cat, ser);
    var lab = '';
    if (cat) {
      var d = S.chartData(S.dashItems(pid, w), w, pid);
      var c = d.cats.filter(function (x) { return x.key === cat; })[0];
      var s = d.series.filter(function (x) { return x.key === ser && x.label; })[0];
      lab = (c ? c.label : cat) + (s ? ' · ' + s.label : '');
    }
    var h = '<h2>' + esc(w.title ? L(w.title) : L('วิดเจ็ต')) + (lab ? ' · ' + esc(lab) : '') + '</h2>' +
      '<p class="modal-sub">' + esc(L('{n} งาน', { n: list.length })) + '</p><div class="dash-tasks">';
    if (!list.length) h += '<div class="ovw-empty">' + L('ไม่มีงาน') + '</div>';
    list.slice(0, 200).forEach(function (t) { h += R.taskRow(t, {}); });
    h += '</div><div class="modal-actions"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
    openModal(h, true);
  }

  /** ช่องเขียนประกาศ/คำตอบ ร่างไม่หายตอนหน้าวาดใหม่ (เก็บแบบเดียวกับร่างความเห็น) */
  document.addEventListener('input', function (e) {
    var ed = e.target;
    if (ed && ed.classList && ed.classList.contains('rte-msg')) setDraft(ed.dataset.key, global.RichText.fromNode(ed));
    if (ed && ed.id === 'msgTitle') state.msgTitle = ed.value;
  });
  function restoreMsgDrafts() {
    var mti = document.getElementById('msgTitle');
    if (mti && state.msgTitle && !mti.value) mti.value = state.msgTitle;
    Array.prototype.forEach.call($view.querySelectorAll('.rte-msg'), function (ed) {
      var d = getDraft(ed.dataset.key);
      if (d && !ed.textContent) ed.innerHTML = global.RichText.toHtml(d, { editable: true });
    });
  }

  /* บรีฟโปรเจกต์ บันทึกตอนออกจากช่อง (หลังปล่อยเมาส์ ให้ปุ่มที่กดทำงานก่อน) */
  document.addEventListener('focusout', function (e) {
    var ed = e.target;
    if (!ed || !ed.classList || !ed.classList.contains('rte') || ed.dataset.save !== 'brief') return;
    var pid = ed.dataset.id, p = S.project(pid);
    if (!p) return;
    var md = global.RichText.fromNode(ed, { blocks: true });
    if (md === (p.brief || '')) return;
    if (!allowed('brief-save', ed)) return;
    afterClick(function () { if (S.setBrief(pid, md)) toast(L('บันทึกบรีฟแล้ว'), L('ย้อนกลับ'), 'undo'); });
  });

  /** คำสั่งคลิกของชิ้นงาน 3c — คืน true เมื่อจัดการแล้ว (ตรวจสิทธิ์ผ่าน allowed() มาก่อนแล้ว) */
  function act3c(act, el, e) {
    var id = el.dataset.id;
    var pid = state.route.type === 'project' ? state.route.id : null;
    switch (act) {
      /* --- เส้นทางวิกฤต / ต่อสาย / ดูงานที่ขยับตาม --- */
      case 'crit-toggle': {
        if (!pid) return true;
        var vc = viewFor(pid);
        vc.critical = !vc.critical;
        refreshView();
        refreshOpts();
        return true;
      }
      case 'bulk-chain': {
        var ids = selectedIds();
        if (ids.length < 2) { toast(L('เลือกอย่างน้อย 2 งาน')); return true; }
        closePops();
        var nc = S.bulkChain(ids);
        clearSel();
        renderAll();
        toast(nc ? L('ต่อลำดับก่อนหลังแล้ว {n} ช่วง', { n: nc })
                 : L('ไม่มีลำดับใหม่ (มีอยู่แล้ว หรือจะทำให้รอวนกัน)'), nc ? L('ย้อนกลับ') : null, nc ? 'undo' : null);
        return true;
      }

      /* --- ภาพรวม --- */
      case 'kr-link':
        askText(L('ลิงก์ (URL)'), 'https://', function (url) {
          if (!url || url === 'https://') return;
          askText(L('ชื่อที่แสดง'), '', function (name) {
            if (!S.addResource(id, { kind: 'link', url: url, name: name || '' })) toast(L('เพิ่มไม่ได้ — ตรวจลิงก์ หรือครบ {n} รายการแล้ว', { n: S.RES_MAX }));
          }, { note: L('เว้นว่างได้ จะใช้ลิงก์เป็นชื่อ') });
        }, { type: 'url', ok: L('ถัดไป') });
        return true;
      case 'kr-file': {
        var kf = document.getElementById('krFile');
        if (kf) kf.click();
        return true;
      }
      case 'kr-move': S.moveResource(id, el.dataset.r, +el.dataset.delta || 0); return true;
      case 'kr-del':
        if (S.removeResource(id, el.dataset.r)) toast(L('เอาออกแล้ว'), L('ย้อนกลับ'), 'undo');
        return true;
      case 'ms-show': S.setMsShow(id, el.dataset.v); return true;
      case 'ms-add':
        askText(L('ชื่อหมุดหมาย'), '', function (name) {
          if (!name) return;
          var t = S.addMilestone(id, name, null);
          if (t) toast(L('เพิ่มหมุดหมายแล้ว ตั้งวันได้จากแผงหมุดหมาย'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('เพิ่ม') });
        return true;

      /* --- แดชบอร์ด --- */
      case 'dash-add':
        state.dashEdit = { pid: pid, isNew: true, w: S.normalizeWidget({ id: '', kind: 'bar', x: 'assignee' }) };
        openModal(dashEditHtml(), true);
        return true;
      case 'dash-menu':
        if (popIsOpenFor(el)) { closePops(); return true; }
        openPop(el, dashMenuHtml(pid, el.dataset.w));
        return true;
      case 'dash-edit': {
        closePops();
        var we = widgetOf(pid, el.dataset.w);
        if (!we) return true;
        state.dashEdit = { pid: pid, isNew: false, w: S.normalizeWidget(S.clone(we)) };
        openModal(dashEditHtml(), true);
        return true;
      }
      case 'dwe-kind':
        state.dashEdit.w.kind = el.dataset.v;
        refreshDashEdit();
        return true;
      case 'dwf-add': {
        var fw = state.dashEdit.w, ff = S.filterFields(state.dashEdit.pid)[0];
        var fop = (S.FILTER_OPS[ff.kind] || [['is']])[0][0];
        fw.filters.push({ f: ff.id, op: fop, v: fltDefaultV(ff.kind, fop) });
        refreshDashEdit();
        return true;
      }
      case 'dwf-del':
        state.dashEdit.w.filters.splice(+el.dataset.i, 1);
        refreshDashEdit();
        return true;
      case 'dwf-opt': {
        var oc = state.dashEdit.w.filters[+el.dataset.i];
        if (!oc) return true;
        var ov = [].concat(oc.v || []), vv = el.dataset.v, at = ov.indexOf(vv);
        if (at >= 0) ov.splice(at, 1); else ov.push(vv);
        oc.v = ov;
        refreshDashEdit();
        return true;
      }
      case 'dash-save': {
        var de = state.dashEdit;
        if (!de) return true;
        var tx = $modal.querySelector('.dwe-text');
        if (tx) de.w.text = global.RichText.fromNode(tx, { blocks: true });
        if (!S.saveWidget(de.pid, de.w)) { toast(L('บันทึกไม่ได้ — วิดเจ็ตครบ {n} แล้ว', { n: S.DASH_MAX })); return true; }
        state.dashEdit = null;
        closeModal();
        toast(L('บันทึกวิดเจ็ตแล้ว'), L('ย้อนกลับ'), 'undo');
        return true;
      }
      case 'dash-dup': closePops(); S.duplicateWidget(pid, el.dataset.w); return true;
      case 'dash-size': {
        closePops();
        var ws = widgetOf(pid, el.dataset.w);
        if (ws) S.setWidgetFull(pid, ws.id, !ws.full);
        return true;
      }
      case 'dash-move': closePops(); S.moveWidget(pid, el.dataset.w, +el.dataset.delta || 0); return true;
      case 'dash-del':
        closePops();
        if (S.deleteWidget(pid, el.dataset.w)) toast(L('ลบวิดเจ็ตแล้ว'), L('ย้อนกลับ'), 'undo');
        return true;
      case 'dash-png': {
        closePops();
        var wp = widgetOf(pid, el.dataset.w);
        var svgEl = $view.querySelector('.dw[data-w="' + el.dataset.w + '"] svg.chart');
        if (!wp || !svgEl) return true;
        var tt = wp.title ? L(wp.title) : L('แผนภูมิ');
        global.Charts.toPng(svgEl, safeFileName((S.project(pid) || {}).name + ' - ' + tt), { title: tt,
          onError: function () { toast(L('ส่งออกรูปไม่สำเร็จ')); } });
        return true;
      }
      case 'dash-click':
        if (!pid) return true;
        dashClickModal(pid, el.dataset.w, el.dataset.cat || '', el.dataset.ser || '');
        return true;

      /* --- ประกาศ --- */
      case 'post-message': {
        var mb = $view.querySelector('.rte-msg[data-key="mn:' + id + '"]');
        var mt = document.getElementById('msgTitle');
        var md = mb ? global.RichText.fromNode(mb) : '';
        if (!md.trim()) { toast(L('เขียนเนื้อหาก่อน')); return true; }
        /* Sprint 1A — ล้างช่องและร่างก่อนบันทึก ช่องพิมพ์ยังโฟกัสอยู่ (ปุ่มส่งไม่แย่งโฟกัสแล้ว)
         * การวาดใหม่จะคืนเนื้อหาของช่องที่โฟกัสอยู่/ร่างกลับมา ถ้ายังไม่ล้าง ข้อความที่โพสต์แล้วจะค้างในช่อง */
        if (mb) mb.innerHTML = '';
        setDraft('mn:' + id, '');
        if (S.addProjectMessage(id, mt ? mt.value : '', md, state.msgFiles['new'] || [])) {
          state.msgFiles['new'] = [];
          state.msgTitle = '';
          renderAll();
          settleComposer($view.querySelector('.rte-msg[data-key="mn:' + id + '"]'));    // หุบทันที ไม่หุบทีหลังตอนคลิกช่องตอบ
          toast(L('ประกาศแล้ว'), L('ย้อนกลับ'), 'undo');
        } else {
          setDraft('mn:' + id, md);
          if (mb) mb.innerHTML = global.RichText.toHtml(md, { editable: true });
        }
        return true;
      }
      case 'msg-reply': {
        var msg = el.dataset.msg;
        var rb = $view.querySelector('.rte-msg[data-key="mr:' + msg + '"]');
        var rmd = rb ? global.RichText.fromNode(rb) : '';
        if (!rmd.trim()) { toast(L('พิมพ์ข้อความก่อน')); return true; }
        if (rb) rb.innerHTML = '';           // Sprint 1A — ล้างก่อนบันทึก (เหตุผลเดียวกับโพสต์ด้านบน)
        setDraft('mr:' + msg, '');
        if (S.addMessageReply(id, msg, rmd, state.msgFiles['r:' + msg] || [])) {
          state.msgFiles['r:' + msg] = [];
          renderAll();
          settleComposer($view.querySelector('.rte-msg[data-key="mr:' + msg + '"]'));
          toast(L('ส่งแล้ว'));      // Sprint 1A — บอกให้รู้ว่าคำตอบส่งไปแล้ว
        } else {
          setDraft('mr:' + msg, rmd);
          if (rb) rb.innerHTML = global.RichText.toHtml(rmd, { editable: true });
        }
        return true;
      }
      case 'msg-reply-del':
        if (S.deleteMessageReply(id, el.dataset.msg, el.dataset.r)) toast(L('ลบคำตอบแล้ว'), L('ย้อนกลับ'), 'undo');
        return true;
      case 'msg-join': {
        var on = S.toggleMessageFollow(id, el.dataset.msg);
        if (on !== null) toast(on ? L('เข้าร่วมแล้ว จะได้รับแจ้งเตือนเมื่อมีคนตอบ') : L('ออกจากการสนทนาแล้ว'));
        return true;
      }
      case 'msg-file': {
        state.msgFileKey = el.dataset.k;
        var mf = document.getElementById('msgFile');
        if (mf) mf.click();
        return true;
      }
      case 'msg-file-del': {
        var k = el.dataset.k;
        state.msgFiles[k] = (state.msgFiles[k] || []).filter(function (f) { return f.id !== el.dataset.f; });
        renderViewBody();
        return true;
      }
    }
    return false;
  }

  /** change ของชิ้นงาน 3c — คืน true เมื่อจัดการแล้ว */
  function change3c(act, el) {
    if (act === 'kr-file-pick') {
      var kpid = el.dataset.id;
      readFiles(el, S.FILE_BYTES, function (list, skipped) {
        list.forEach(function (f) { S.addResource(kpid, { kind: 'file', name: f.name, url: f.url, size: f.size, mime: f.mime,
          driveId: f.driveId, driveItemId: f.driveItemId, webUrl: f.webUrl }); });
        skippedToast(skipped, '2 MB');
      });
      return true;
    }
    if (act === 'msg-file-pick') {
      var key = state.msgFileKey || 'new';
      readFiles(el, S.FILE_BYTES, function (list, skipped) {
        var cur = state.msgFiles[key] || [];
        state.msgFiles[key] = cur.concat(list).slice(0, S.MSG_ATT_MAX);
        skippedToast(skipped, '2 MB');
        renderViewBody();
      });
      return true;
    }
    if (act === 'dwe' && state.dashEdit) {
      var w = state.dashEdit.w, k = el.dataset.k;
      w[k] = k === 'n' ? (parseInt(el.value, 10) || 8) : k === 'bench' ? (el.value === '' ? null : +el.value) : el.value;
      if (k === 'title') return true;            // ชื่อไม่เปลี่ยนตัวอย่าง ไม่ต้องวาดใหม่
      refreshDashEdit();
      return true;
    }
    if (/^dwf-/.test(act) && state.dashEdit) {
      var c = state.dashEdit.w.filters[+el.dataset.i];
      if (!c) return true;
      if (act === 'dwf-field') {
        var def = S.filterField(state.dashEdit.pid, el.value);
        c.f = el.value;
        c.op = def ? (S.FILTER_OPS[def.kind] || [['is']])[0][0] : 'is';
        c.v = def ? fltDefaultV(def.kind, c.op) : null;
      } else if (act === 'dwf-op') {
        var d2 = S.filterField(state.dashEdit.pid, c.f);
        c.op = el.value;
        c.v = d2 ? fltDefaultV(d2.kind, c.op) : null;
      } else if (act === 'dwf-val') {
        if (c.op === 'between') c.v = [el.value || '', (c.v && c.v[1]) || ''];
        else if (c.op === 'next' || c.op === 'last') c.v = Math.max(0, parseInt(el.value, 10) || 0);
        else if (el.type === 'number') c.v = el.value === '' ? '' : Number(el.value);
        else c.v = el.value;
      } else if (act === 'dwf-val2') c.v = [(c.v && c.v[0]) || '', el.value || ''];
      refreshDashEdit();
      return true;
    }
    return false;
  }

  /* ====================== 3c ส่วนที่ 2 — หน้าเอกสาร เวลา สูตร อ้างอิง ตรวจรูป ====================== */

  state.pgShowResolved = false;
  state.pageSel = null;            // ข้อความที่เลือกล่าสุดในตัวแก้หน้า { id, text, range }

  /** ช่องพิมพ์สูตร + ตัวช่วยกดแทรกฟิลด์/ฟังก์ชัน */
  function formulaFieldsHtml(pid, text, hidden, selfId) {
    var p = S.project(pid);
    var chips = S.FORMULA_BUILTIN.map(function (b) { return L(b[1]); });
    ((p && p.fields) || []).forEach(function (f) {
      if (f.id !== selfId && (f.type === 'number' || f.type === 'date' || f.type === 'formula')) chips.push(f.name);
    });
    return '<div class="field" id="nfFxWrap"' + (hidden ? ' hidden' : '') + '><label>' + L('สูตร') + ' *</label>' +
      '<textarea id="nfExpr" rows="2" class="fx-in" placeholder="' + esc(L('เช่น {งบ} - {ใช้ไป}  หรือ  DateAdd({กำหนดส่ง}, 7)')) + '">' + esc(text || '') + '</textarea>' +
      '<div class="fx-chips">' + chips.map(function (c) {
        return '<button type="button" class="fx-chip" data-act="fx-ins" data-v="{' + esc(c) + '}">{' + esc(c) + '}</button>';
      }).join('') + ['DateAdd(, )', 'DateSubtract(, )', 'Today()', 'Rollup(sum, )'].map(function (c) {
        return '<button type="button" class="fx-chip fn" data-act="fx-ins" data-v="' + esc(c) + '">' + esc(c.replace(/\(.*$/, '')) + '</button>';
      }).join('') + '</div><div class="fld-hint">' +
      L('ใช้ + − × ÷ และวงเล็บกับฟิลด์ตัวเลข/วันที่ วันที่ − วันที่ = จำนวนวัน · Rollup รวมค่าจากงานย่อย · ค่าคำนวณเองทุกครั้งที่เปิดดู แก้ด้วยมือไม่ได้') +
      '</div></div>';
  }

  /* ---------- หน้าเอกสาร ---------- */
  function pageUi() { return { showResolved: state.pgShowResolved }; }

  /** บันทึกตัวแก้หน้า (ออกจากช่อง หรือก่อนสร้างงาน/ความเห็น) */
  function savePageEditor(ed, quiet) {
    if (!ed || !ed.dataset || ed.dataset.save !== 'page') return false;
    var id = ed.dataset.id, l = S.pageLoc(id);
    if (!l) return false;
    var md = global.RichText.fromNode(ed, { blocks: true });
    if (md === l.page.body) return false;
    return S.savePage(id, { body: md });
  }
  document.addEventListener('focusout', function (e) {
    var ed = e.target;
    if (!ed || !ed.classList || !ed.classList.contains('rte') || ed.dataset.save !== 'page') return;
    afterClick(function () { savePageEditor(ed); });
  });
  /* ข้อความที่เลือกในหน้า — ปุ่ม "ความเห็น" / "สร้างงาน" ใช้ค่านี้ (กดปุ่มแล้วการเลือกอาจหายไป) */
  document.addEventListener('selectionchange', function () {
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return;
    var r = sel.getRangeAt(0);
    var host = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentNode;
    var pg = host && host.closest ? host.closest('.pg[data-page]') : null;
    if (!pg || !host.closest('.rte-page')) return;
    var txt = sel.toString().replace(/\s+/g, ' ').trim();
    /* Sprint 1C — เก็บข้อความดิบที่ยังมีตัวขึ้นบรรทัดไว้ด้วย "สร้างงาน" จะได้แยกหนึ่งบรรทัดหนึ่งงาน */
    if (txt) state.pageSel = { id: pg.dataset.page, text: txt.slice(0, 300), raw: sel.toString().slice(0, 8000), range: r.cloneRange() };
  });

  /** ไฮไลต์ข้อความที่มีความเห็นค้างอยู่ (ครั้งแรกที่เจอในหน้า) — <mark> ไม่ถูกเก็บลงเนื้อหา */
  function markPageAnchors() {
    Array.prototype.forEach.call($view.querySelectorAll('.pg[data-page]'), function (pgEl) {
      var l = S.pageLoc(pgEl.dataset.page);
      var body = pgEl.querySelector('.rte-page');
      if (!l || !body) return;
      l.page.comments.forEach(function (c) {
        if (c.resolved || !c.quote) return;
        var w = document.createTreeWalker(body, 4, null, false), n;
        while ((n = w.nextNode())) {
          var at = n.nodeValue.indexOf(c.quote);
          if (at < 0) continue;
          var r = document.createRange();
          r.setStart(n, at); r.setEnd(n, at + c.quote.length);
          var mk = document.createElement('mark');
          mk.className = 'pg-anc'; mk.dataset.c = c.id;
          try { r.surroundContents(mk); } catch (e) { /* ข้ามโหนด */ }
          break;
        }
      });
    });
  }

  /* Sprint 1C — ยืนยันก่อนสร้างงานจากหน้าเอกสาร: เห็นรายการงานที่จะได้ (ผู้รับผิดชอบจาก @ชื่อ)
   * และเลือกปลายทาง ค่าเริ่มต้น = โปรเจกต์ของหน้านั้น (คอลัมน์แรก) ถ้าเป็นหน้าเดี่ยว = งานส่วนตัวในงานของฉัน */
  function pageTaskModal(id, items) {
    var l = S.pageLoc(id), esc = R.esc;
    var defP = l && l.project && S.canInProject(l.project.id, 'edit') ? l.project : null;
    var h = '<h2>' + L('สร้างงานจากหน้าเอกสาร') + '</h2>';
    h += '<p class="modal-sub">' + esc(L('หนึ่งบรรทัดเป็นหนึ่งงาน · {n} งาน', { n: items.length })) + '</p>';
    h += '<div class="pgt-list">';
    items.forEach(function (x) {
      var u = x.assigneeId ? S.user(x.assigneeId) : null;
      h += '<div class="pgt-row">' + I('checkCircle', 14) + '<span class="grow" title="' + esc(x.name) + '">' + esc(x.name) + '</span>' +
        (u ? R.avatar(u, 'sm') + '<span>' + esc(u.name) + '</span>' : '') +
        (x.dueOn ? '<span class="pgt-due">' + esc(R.fmtDate(x.dueOn)) + '</span>' : '') + '</div>';
    });
    h += '</div>';
    /* UX ธ.ค. ข้อ 22 — ปลายทางค้นหาได้ แยกตามโปรเจกต์ › เซกชัน (เดิมรายการเลื่อนยาวทุกโปรเจกต์ทุกเซกชัน) */
    var pgtPs = S.activeProjects().filter(function (p) { return S.canInProject(p.id, 'edit'); });
    if (defP) pgtPs.sort(function (a, b) { return (b.id === defP.id) - (a.id === defP.id); });
    h += '<div class="field"><label>' + L('สร้างไว้ที่') + '</label>' +
      destPickerHtml('pgtTarget', pgtPs, { personal: L('งานของฉัน (ส่วนตัว)'), label: L('สร้างไว้ที่'),
        value: defP && defP.sections[0] ? defP.id + '|' + defP.sections[0].id : '' }) + '</div>';
    if (S.canEditPage(id)) {
      h += '<label class="chk"><input type="checkbox" id="pgtReplace" checked> ' +
        esc(L('แทนแต่ละบรรทัดในหน้าด้วยลิงก์ไปงานที่สร้าง')) + '</label>';
    }
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="pg-task-go" data-id="' + esc(id) + '">' +
      esc(items.length === 1 ? L('สร้างงาน') : L('สร้าง {n} งาน', { n: items.length })) + '</button></div>';
    return h;
  }

  function versionsModal(id) {
    var l = S.pageLoc(id);
    if (!l) return '';
    var vs = l.page.versions.map(function (v, i) { return { v: v, i: i }; }).reverse();
    var h = '<h2>' + L('ประวัติเวอร์ชัน') + '</h2><p class="modal-sub">' +
      esc(L('เก็บ {n} เวอร์ชันล่าสุด บันทึกเวอร์ชันเมื่อแก้ห่างกันเกิน 10 นาทีหรือคนแก้เปลี่ยน', { n: S.PAGE_VERSIONS })) + '</p><div class="pgver">';
    if (!vs.length) h += '<div class="ovw-empty">' + L('ยังไม่มีเวอร์ชันเก่า') + '</div>';
    var canEdit = S.canEditPage(id);
    vs.forEach(function (x) {
      var u = S.user(x.v.by);
      h += '<div class="pgver-row"><div class="grow"><b>' + esc(x.v.title || L('ไม่มีชื่อ')) + '</b><em>' + esc((u ? u.name : '—') + ' · ' + R.fmtExact(x.v.at)) +
        '</em><div class="pgver-txt">' + esc(S.plainText(x.v.body).replace(/\s+/g, ' ').slice(0, 220)) + '</div></div>' +
        (canEdit ? '<button class="btn btn-sm" data-act="pg-restore" data-id="' + esc(id) + '" data-i="' + x.i + '">' + L('กู้คืน') + '</button>' : '') + '</div>';
    });
    return h + '</div><div class="modal-actions"><button class="btn" data-act="close-modal">' + L('ปิด') + '</button></div>';
  }

  /* ตัวเลือกรูปของปุ่ม "แทรกรูป" — รูปเก็บที่หน้าเอกสาร (≤ 500 KB) ไม่ใช่ในเนื้อหา */
  var imgInput = null;
  global.RichText.pickImage = function (ed, cb) {
    var id = ed && ed.dataset.id;
    if (!id || !S.pageLoc(id)) { toast(L('แทรกรูปได้เฉพาะในหน้าเอกสาร')); return; }
    if (!imgInput) {
      imgInput = document.createElement('input');
      imgInput.type = 'file'; imgInput.accept = 'image/png,image/jpeg,image/gif,image/webp'; imgInput.hidden = true;
      document.body.appendChild(imgInput);
    }
    imgInput.onchange = function () {
      readFiles(imgInput, S.PAGE_IMG_BYTES, function (list, skipped) {
        skippedToast(skipped, '500 KB');
        list.forEach(function (f) {
          var im = S.addPageImage(id, f.name, f.url, f);
          if (im) cb(im.id, im.url, '');
          else toast(L('แทรกรูปไม่ได้ (ชนิดไฟล์ ขนาด หรือครบจำนวนแล้ว)'));
        });
      });
    };
    imgInput.click();
  };
  global.RichText.imgs = function (imgId) {
    var all = (S.db.pages || []).slice();
    S.db.projects.forEach(function (p) { all = all.concat(p.pages || []); });
    for (var i = 0; i < all.length; i++) {
      var hit = (all[i].imgs || []).filter(function (x) { return x.id === imgId; })[0];
      if (hit) return S.attImgSrc(hit);
    }
    return '';
  };

  /* ---------- นาฬิกาจับเวลาลอย ---------- */
  var $pill = document.createElement('div');
  $pill.id = 'timerPill';
  document.body.appendChild($pill);
  function renderPill() { $pill.innerHTML = S.isActive() ? R.timerPill() : ''; tickTimers(); }
  function tickTimers() {
    Array.prototype.forEach.call(document.querySelectorAll('.tt-live[data-start]'), function (x) {
      var s = Math.max(0, Math.floor((Date.now() - Date.parse(x.dataset.start)) / 1000));
      var hh = Math.floor(s / 3600), mm = Math.floor(s / 60) % 60, ss = s % 60;
      x.textContent = (hh ? hh + ':' : '') + (mm < 10 && hh ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss;
    });
  }
  setInterval(tickTimers, 1000);

  function timeAddModal(taskId) {
    return '<h2>' + L('บันทึกเวลา') + '</h2>' +
      '<div class="field"><label>' + L('วันที่') + '</label><input id="teDate" type="date" value="' + S.today() + '"></div>' +
      '<div class="field"><label>' + L('ระยะเวลา') + ' *</label><input id="teDur" placeholder="' + esc(L('เช่น 1h 30m, 1:30 หรือ 45m')) + '"></div>' +
      /* คีย์แยกจาก "บันทึก" (ปุ่มบันทึก = Save) ภาษาอังกฤษเดิมป้ายช่องนี้จึงขึ้นว่า "Save" */
      '<div class="field"><label>' + L('บันทึกสั้น ๆ') + '</label><input id="teNote" maxlength="500" placeholder="' + esc(L('ทำอะไรไป (ไม่บังคับ)')) + '"></div>' +
      /* 4b — ไทม์ชีต: เก็บเงินลูกค้าได้ไหม และหมวดของเวลา */
      '<div class="prj-2col"><div class="field"><label>' + L('หมวดเวลา') + '</label><select id="teCat"><option value="">' + L('ไม่ระบุ') + '</option>' +
      S.timeCats().map(function (c) { return '<option value="' + esc(c) + '">' + esc(L(c)) + '</option>'; }).join('') + '</select></div>' +
      '<label class="field te-bill"><input type="checkbox" id="teBill"> ' + L('เก็บเงินลูกค้าได้ (billable)') + '</label></div>' +
      '<div class="modal-actions"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="tt-save" data-id="' + esc(taskId) + '">' + L('บันทึก') + '</button></div>';
  }

  /* ---------- ฟิลด์อ้างอิง ---------- */
  function refPop(taskId, fid, q) {
    var f = S.fieldDef(fid);
    var cur = [].concat(S.fieldValue(taskId, fid) || []);
    var h = '<div class="ref-pop"><input class="inp" id="refQ" data-id="' + esc(taskId) + '" data-field="' + esc(fid) + '" value="' + esc(q || '') +
      '" placeholder="' + esc(L('ค้นหางาน โปรเจกต์ หรือพอร์ตโฟลิโอ')) + '"><div class="ref-res">';
    var list = S.refSearch(f, q);
    cur.forEach(function (id) { if (!list.some(function (x) { return x.id === id; })) { var it = S.refItem(id); if (it) list.unshift(it); } });
    if (!list.length) h += '<div class="ovw-empty">' + L('พิมพ์เพื่อค้นหางาน') + '</div>';
    list.forEach(function (x) {
      var on = cur.indexOf(x.id) >= 0;
      h += '<button data-act="ref-toggle" data-id="' + esc(taskId) + '" data-field="' + esc(fid) + '" data-ref="' + esc(x.id) + '">' +
        popCheck(on) + '<span class="grow">' + esc(x.name) + '</span><em>' + esc(L(({ task: 'งาน', project: 'โปรเจกต์', portfolio: 'พอร์ตโฟลิโอ', goal: 'เป้าหมาย' })[x.kind])) + '</em></button>';
    });
    return h + '</div></div>';
  }
  document.addEventListener('input', function (e) {
    if (!e.target || e.target.id !== 'refQ') return;
    var q = e.target.value, res = e.target.parentNode.querySelector('.ref-res');
    var tmp = document.createElement('div');
    tmp.innerHTML = refPop(e.target.dataset.id, e.target.dataset.field, q);
    if (res) res.innerHTML = tmp.querySelector('.ref-res').innerHTML;
  });

  function pageRoute(pid, pageId) {
    if (pid) state.route = { type: 'project', id: pid, view: 'pages', page: pageId || null };
    else state.route = { type: 'pages', page: pageId || null };
    renderAll();
  }

  /** หลังสร้างงานจากหน้าเอกสาร — แทนบรรทัดด้วยลิงก์งาน แล้วบอกผล
   *  แยกออกมาจาก pg-task-go เพราะตอนนี้อาจต้องรอหน้าต่างถามก่อนให้คนนอกโปรเจกต์ปิดเห็นงาน */
  function pgTaskDone(id, pk, made, repl) {
    if (!made.length) { toast(L('สร้างงานไม่ได้ในหน้านี้')); return; }
    /* แทนแต่ละบรรทัดด้วยป้ายอ้างถึงงานของบรรทัดนั้น (ครั้งแรกที่เจอในเนื้อหา) แล้วบันทึกหน้าครั้งเดียว */
    var pl2 = S.pageLoc(id);
    if (repl && pl2 && S.canEditPage(id)) {
      var nb = pl2.page.body;
      made.forEach(function (nt, i) {
        var src = pk.items[i] && pk.items[i].src, at2 = src ? nb.indexOf(src) : -1;
        if (at2 >= 0) nb = nb.slice(0, at2) + '@[' + nt.name.replace(/[\[\]\n]/g, ' ') + '](' + nt.id + ')' + nb.slice(at2 + src.length);
      });
      if (nb !== pl2.page.body) S.savePage(id, { body: nb });
    }
    state.pageSel = null;
    if (made.length === 1) toast(L('สร้างงาน “{t}” แล้ว', { t: made[0].name }), L('เปิดงาน'), 'open-task" data-id="' + made[0].id);
    else toast(L('สร้าง {n} งานแล้ว', { n: made.length }));
  }

  /** คำสั่งคลิกของ 3c ส่วนที่ 2 */
  function act3c2(act, el, e) {
    var id = el.dataset.id;
    switch (act) {
      /* --- หน้าเอกสาร --- */
      case 'pg-new': {
        /* UX ธ.ค. ข้อ 14 — เลือกแม่แบบได้ตอนสร้างหน้า: หน้าว่าง หรือบันทึกประชุม (วาระ · มติ · งานที่ต้องตามต่อ) */
        var npid = el.dataset.project || '';
        var tpl = function (v, icon, name, desc, on) {
          return '<label class="pg-tpl"><input type="radio" name="pgTpl" value="' + v + '"' + (on ? ' checked' : '') + '>' +
            '<span class="pg-tpl-ic" aria-hidden="true">' + icon + '</span><span class="grow"><b>' + esc(name) + '</b><em>' + esc(desc) + '</em></span></label>';
        };
        openModal('<h2>' + esc(L('หน้าใหม่')) + '</h2>' +
          '<div class="field"><label for="pgNewTitle">' + esc(L('ชื่อหน้า')) + '</label><input id="pgNewTitle" maxlength="200" placeholder="' + esc(L('ไม่ใส่ก็ได้')) + '"></div>' +
          '<div class="opt-lbl">' + esc(L('แม่แบบ')) + '</div><div class="pg-tpls" role="radiogroup" aria-label="' + esc(L('แม่แบบ')) + '">' +
          tpl('blank', '📄', L('หน้าว่าง'), L('เริ่มจากหน้าเปล่า'), true) +
          tpl('meeting', '🗓️', L('บันทึกประชุม'), L('หัวข้อ วาระ · มติ · งานที่ต้องตามต่อ — พิมพ์ @ชื่อ กับวันที่ในบรรทัดงาน แล้วแปลงเป็นงานได้'), false) + '</div>' +
          (npid ? '' : '<p class="prj-note">' + esc(L('หน้าใหม่ทุกคนในองค์กรเห็นได้ เปลี่ยนเป็นส่วนตัวได้จากปุ่มรูปกุญแจ')) + '</p>') +
          '<div class="modal-acts"><button class="btn" data-act="close-modal">' + esc(L('ยกเลิก')) + '</button>' +
          '<button class="btn btn-primary" data-act="pg-new-go" data-project="' + esc(npid) + '">' + esc(L('สร้าง')) + '</button></div>');
        return true;
      }
      case 'pg-new-go': {
        var ngPid = el.dataset.project || '';
        var ngTitle = (($modal.querySelector('#pgNewTitle') || {}).value || '').trim();
        var ngTpl = ($modal.querySelector('input[name="pgTpl"]:checked') || {}).value || 'blank';
        var ngO = { title: ngTitle, private: false };
        if (ngTpl === 'meeting') {
          var ngD = new Date();
          ngO.icon = '🗓️';
          ngO.title = ngTitle || L('บันทึกประชุม {d}', { d: ngD.getDate() + ' ' + global.I18N.monthsShort()[ngD.getMonth()] });
          ngO.body = '## ' + L('วาระ') + '\n- \n\n## ' + L('มติ') + '\n- \n\n## ' + L('งานที่ต้องตามต่อ') + '\n- ' + L('ส่งสไลด์ @ชื่อ ศุกร์') + '\n';
        }
        closeModal();
        var x = S.createPage(ngPid || null, ngO);
        if (!x) { toast(L('สร้างหน้าไม่ได้ (สิทธิ์หรือครบจำนวนแล้ว)')); return true; }
        pageRoute(ngPid, x.id);
        setTimeout(function () { var ed = $view.querySelector('.rte-page[contenteditable="true"]'); if (ed) ed.focus(); }, 50);
        return true;
      }
      /* Sprint 3 — ย้ายหน้าเดี่ยวเข้าโปรเจกต์ (ถามก่อน เพราะสมาชิกโปรเจกต์จะเห็นหน้านี้) */
      case 'pg-move': {
        var mvl = S.pageLoc(id);
        if (!mvl || mvl.project) return true;
        var mvProjects = S.activeProjects().filter(function (q) { return S.canInProject(q.id, 'edit'); }).slice(0, 12);
        if (!mvProjects.length) { toast(L('ไม่มีโปรเจกต์ที่คุณเพิ่มหน้าได้')); return true; }
        askChoice(L('ย้ายหน้าเข้าโปรเจกต์ไหน'),
          mvl.page.private ? L('หน้านี้เป็นหน้าส่วนตัว ย้ายแล้วสมาชิกโปรเจกต์จะเห็นหน้านี้') : L('สมาชิกโปรเจกต์จะเห็นหน้านี้'),
          mvProjects.map(function (q) {
            return { label: q.name, run: function () {
              if (S.movePageToProject(id, q.id)) { pageRoute(q.id, id); toast(L('ย้ายหน้าเข้า “{p}” แล้ว', { p: q.name }), L('ย้อนกลับ'), 'undo'); }
              else toast(L('ย้ายหน้าไม่ได้ (สิทธิ์หรือครบจำนวนแล้ว)'));
            } };
          }));
        return true;
      }
      case 'pg-open': pageRoute(el.dataset.project || '', id); return true;
      case 'pg-side-toggle': S.setPref('pgFull', !document.querySelector('.pg.nosd')); return true;      // Sprint 3 — ค่าส่วนตัว ไม่แก้ข้อมูลร่วม
      case 'pg-del':
        askConfirm(L('ลบหน้านี้?'), L('ความเห็นและประวัติเวอร์ชันของหน้านี้หายไปด้วย ย้อนกลับได้ทันทีหลังลบ'), function () {
          var l = S.pageLoc(id);
          var pid = l && l.project ? l.project.id : '';
          if (S.deletePage(id)) { pageRoute(pid, null); toast(L('ลบหน้าแล้ว'), L('ย้อนกลับ'), 'undo'); }
        }, { ok: L('ลบ'), danger: true });
        return true;
      case 'pg-private': {
        var pl = S.pageLoc(id);
        if (pl) S.setPagePrivate(id, !pl.page.private);
        return true;
      }
      case 'pg-versions': {
        var ed0 = $view.querySelector('.rte-page[data-id="' + id + '"]');
        if (ed0) savePageEditor(ed0);
        openModal(versionsModal(id), true);
        return true;
      }
      case 'pg-restore':
        if (S.restorePageVersion(id, +el.dataset.i)) { closeModal(); toast(L('กู้คืนเวอร์ชันแล้ว'), L('ย้อนกลับ'), 'undo'); }
        return true;
      case 'pg-show-resolved': state.pgShowResolved = !state.pgShowResolved; renderViewBody(); return true;
      case 'pg-comment': {
        var ps = state.pageSel;
        if (!ps || ps.id !== id) { toast(L('เลือกข้อความในหน้าก่อน แล้วกดอีกครั้ง')); return true; }
        var ed1 = $view.querySelector('.rte-page[data-id="' + id + '"]');
        if (ed1) savePageEditor(ed1);
        askText(L('ความเห็นต่อ “{q}”', { q: ps.text.length > 40 ? ps.text.slice(0, 39) + '…' : ps.text }), '', function (txt) {
          if (txt && S.addPageComment(id, ps.text, txt)) { state.pageSel = null; toast(L('แสดงความเห็นแล้ว'), L('ย้อนกลับ'), 'undo'); }
        }, { ok: L('ส่ง'), multiline: true });
        return true;
      }
      case 'pg-task': {
        var pt = state.pageSel;
        if (!pt || pt.id !== id) { toast(L('เลือกข้อความในหน้าก่อน แล้วกดอีกครั้ง')); return true; }
        var ed2 = $view.querySelector('.rte-page[contenteditable="true"][data-id="' + id + '"]');
        if (ed2) savePageEditor(ed2);                  // เนื้อหาล่าสุดลงที่เก็บก่อน
        /* Sprint 1C — หนึ่งบรรทัดหนึ่งงาน แล้วให้เลือกก่อนว่าจะลงโปรเจกต์/คอลัมน์ไหน */
        var pItems = S.pageTaskLines(pt.raw || pt.text);
        if (!pItems.length) { toast(L('เลือกข้อความในหน้าก่อน แล้วกดอีกครั้ง')); return true; }
        state.pgTask = { id: id, items: pItems };
        openModal(pageTaskModal(id, pItems));
        return true;
      }
      case 'pg-task-go': {
        var pk = state.pgTask;
        if (!pk || pk.id !== id) { closeModal(); return true; }
        var tgt = ((document.getElementById('pgtTarget') || {}).value || '').split('|');
        var repl = (document.getElementById('pgtReplace') || {}).checked;
        closeModal();
        state.pgTask = null;
        /* บรรทัดที่มี @ชื่อ = มอบงานให้คนนั้น ถ้าปลายทางเป็นโปรเจกต์ปิดที่เขาไม่ได้เป็นสมาชิก ถามก่อนสร้าง
         * งานยังไม่เกิดจึงถามจากสมาชิกของโปรเจกต์ปลายทาง (confirmRevealNew) ยกเลิก = ไม่สร้างสักงาน
         * ถ้าสร้างไม่ได้อยู่แล้ว (สิทธิ์) ไม่ต้องถาม ให้ tasksFromPage ปฏิเสธเหมือนเดิม */
        var pgWho = pk.items.map(function (x) { return x.assigneeId; }).filter(Boolean);
        var pgPid = tgt[0] && S.canCreateTask(tgt[0]) ? tgt[0] : null;
        confirmRevealNew(pgPid, pgWho, function () {
          var made = S.tasksFromPage(id, pk.items, tgt[0] || null, tgt[1] || null);
          pgTaskDone(id, pk, made, repl);
          return made;
        });
        return true;
      }
      case 'pg-reply': {
        var inp = $view.querySelector('.pgc-reply[data-c="' + el.dataset.c + '"]');
        if (!inp || !inp.value.trim()) { toast(L('พิมพ์ข้อความก่อน')); return true; }
        S.replyPageComment(id, el.dataset.c, inp.value);
        return true;
      }
      case 'pg-resolve': S.resolvePageComment(id, el.dataset.c, el.dataset.v === '1'); return true;
      case 'pg-cdel':
        if (S.deletePageComment(id, el.dataset.c)) toast(L('ลบความเห็นแล้ว'), L('ย้อนกลับ'), 'undo');
        return true;
      case 'pg-quote': {
        var mk = $view.querySelector('mark.pg-anc[data-c="' + el.dataset.c + '"]');
        if (!mk) { toast(L('ไม่พบข้อความนี้ในหน้าแล้ว')); return true; }
        mk.scrollIntoView({ block: 'center', behavior: global.A11y.scrollBehavior() });
        mk.classList.add('flash');
        setTimeout(function () { mk.classList.remove('flash'); }, 1600);
        return true;
      }
      case 'np-open':
        state.route = { type: 'mytasks' };
        S.mtSetView({ mode: 'notes' });
        renderAll();
        return true;

      /* --- เวลา --- */
      case 'timer-start':
        if (flagOff('timesheets')) return true;
        if (el.closest('#modal')) closeModal();      // จากเมนู ⋯ ของงาน
        S.startTimer(id);
        toast(L('เริ่มจับเวลาแล้ว'));
        return true;
      case 'timer-stop': {
        if (el.closest('#modal')) closeModal();
        var te = S.stopTimer();
        if (te) toast(L('บันทึกเวลา {v} แล้ว', { v: S.fmtMinutes(te.minutes) }), L('ย้อนกลับ'), 'undo');
        return true;
      }
      case 'timer-discard':
        askConfirm(L('ทิ้งเวลาที่จับอยู่?'), L('เวลาที่จับไว้จะไม่ถูกบันทึก'), function () { S.discardTimer(); }, { ok: L('ทิ้ง'), danger: true });
        return true;
      case 'tt-add': if (flagOff('timesheets')) return true; openModal(timeAddModal(id)); setTimeout(function () { var d = document.getElementById('teDur'); if (d) d.focus(); }, 30); return true;
      case 'tt-save': {
        var mins = S.parseDuration((document.getElementById('teDur') || {}).value);
        if (!mins) { toast(L('ใส่ระยะเวลาให้ถูกต้อง เช่น 1h 30m')); return true; }
        var teBill = document.getElementById('teBill');
        var teOk = S.addTimeEntry(id, { minutes: mins, date: (document.getElementById('teDate') || {}).value, note: (document.getElementById('teNote') || {}).value,
          billable: teBill && teBill.checked ? true : null, category: (document.getElementById('teCat') || {}).value || null });
        if (!teOk) { toast(L('สัปดาห์นี้ส่งไทม์ชีตหรืออนุมัติแล้ว ลงเวลาเพิ่มไม่ได้')); return true; }
        closeModal();
        toast(L('บันทึกเวลา {v} แล้ว', { v: S.fmtMinutes(mins) }), L('ย้อนกลับ'), 'undo');
        return true;
      }
      case 'tt-del':
        if (S.deleteTimeEntry(id, el.dataset.e)) toast(L('ลบรายการเวลาแล้ว'), L('ย้อนกลับ'), 'undo');
        return true;
      case 'time-csv': {
        closePops();
        var tp = S.project(id);
        if (tp) downloadText(S.projectTimeCsv(id), safeFileName(tp.name) + '-time.csv', 'text/csv;charset=utf-8');
        return true;
      }

      /* --- ฟิลด์สูตร / อ้างอิง --- */
      case 'fx-ins': {
        var ta = document.getElementById('nfExpr');
        if (!ta) return true;
        var a = ta.selectionStart || ta.value.length, b = ta.selectionEnd || a;
        ta.value = ta.value.slice(0, a) + el.dataset.v + ta.value.slice(b);
        ta.focus();
        var caret = a + el.dataset.v.length - (/\(.*\)$/.test(el.dataset.v) && el.dataset.v.slice(-2) !== '()' ? el.dataset.v.length - el.dataset.v.indexOf('(') - 1 : 0);
        try { ta.setSelectionRange(caret, caret); } catch (e3) {}
        return true;
      }
      case 'ref-pick': {
        if (popIsOpenFor(el)) { closePops(); return true; }
        openPop(el, refPop(id, el.dataset.field, ''));
        setTimeout(function () { var q = document.getElementById('refQ'); if (q) q.focus(); }, 20);
        return true;
      }
      case 'ref-toggle': {
        S.toggleRef(id, el.dataset.field, el.dataset.ref);
        var rq = document.getElementById('refQ');
        var pop = el.closest('.pop');
        if (pop) {
          var tmp = document.createElement('div');
          tmp.innerHTML = refPop(id, el.dataset.field, rq ? rq.value : '');
          pop.querySelector('.ref-res').innerHTML = tmp.querySelector('.ref-res').innerHTML;
        }
        return true;
      }

      /* --- ตรวจรูป --- */
      case 'proof-open': openModal(R.proofHtml(id, el.dataset.att), true); return true;
      case 'proof-pin': {
        if (!S.can('write', id)) return true;
        var img = el.querySelector('img');
        if (!img || (e.target.classList && e.target.classList.contains('proof-pin'))) return true;
        var rc = img.getBoundingClientRect(), ev = e;
        var px = (ev.clientX - rc.left) / rc.width, py = (ev.clientY - rc.top) / rc.height;
        if (px < 0 || px > 1 || py < 0 || py > 1) return true;
        var att = el.dataset.att;
        askText(L('ความเห็นของหมุดนี้'), '', function (txt) {
          if (!txt) { openModal(R.proofHtml(id, att), true); return; }
          var pin = S.addProofPin(id, att, px, py, txt);
          openModal(R.proofHtml(id, att), true);
          if (pin) toast(L('ปักหมุดที่ {n} แล้ว และสร้างงานย่อยให้', { n: pin.n }), L('ย้อนกลับ'), 'undo');
        }, { ok: L('ปักหมุด') });
        return true;
      }
      case 'proof-unpin':
        S.removeProofPin(id, el.dataset.att, +el.dataset.n);
        openModal(R.proofHtml(id, el.dataset.att), true);
        return true;
    }
    return false;
  }

  function change3c2(act, el) {
    if (act === 'pg-title') { S.savePage(el.dataset.id, { title: el.value }); return true; }
    if (act === 'tt-est') {
      var v = el.value.trim();
      var mins = v ? S.parseDuration(v) : null;
      if (v && mins == null) { toast(L('ใส่ระยะเวลาให้ถูกต้อง เช่น 1h 30m')); renderDrawer(); return true; }
      S.setEstimate(el.dataset.id, mins);
      return true;
    }
    return false;
  }

  /* ====================== 4a — ทีม พอร์ตโฟลิโอ (ส่วนที่ 1) ====================== */

  function goPortfolio(id) {
    var f = S.portfolio(id);
    if (!f) return;
    state.route = f.defaultTab && S.pfSavedView(id, f.defaultTab)
      ? { type: 'portfolio', id: id, view: 'list', sv: f.defaultTab } : { type: 'portfolio', id: id, view: 'list' };
    clearSel();
    renderAll();
  }
  function goTeam(id, view) {
    if (!S.team(id)) return;
    state.route = { type: 'team', id: id, view: view || 'overview' };
    clearSel();
    renderAll();
  }
  /** ลิงก์จากกล่องแจ้งเตือน 'team:<id>[:แท็บ]' 'portfolio:<id>[:แท็บ]' 'goal:<id>' */
  function openRoute4a(r) {
    if (EXT.openRoute && EXT.openRoute(r)) return true;          // 4b — ไทม์ชีต รายงาน
    var m = /^(team|portfolio|goal):([^:]+)(?::(\w+))?$/.exec(String(r || ''));
    if (!m) return false;
    if (m[1] === 'team') { if (S.team(m[2])) goTeam(m[2], m[3]); return true; }
    if (m[1] === 'portfolio') {
      if (!S.portfolio(m[2])) return true;
      state.route = { type: 'portfolio', id: m[2], view: m[3] || 'list' };
      renderAll();
      return true;
    }
    if (m[1] === 'goal' && typeof S.goal === 'function' && S.goal(m[2])) {
      state.route = { type: 'goal', id: m[2] };
      renderAll();
      return true;
    }
    return true;
  }
  /** โปรเจกต์ที่สร้างจากปุ่ม "โปรเจกต์ใหม่" ในพอร์ตโฟลิโอ ใส่เข้าพอร์ตโฟลิโอนั้นทันที */
  function npToPortfolio(p) {
    var pf = state.npPf;
    state.npPf = null;
    if (p && pf && S.portfolio(pf)) S.addToPortfolio(pf, p.id);
  }

  /* ---------- มุมมองของพอร์ตโฟลิโอ ---------- */
  function pfViewFor(id) {
    var r = state.route;
    state.pfWork = state.pfWork || {};
    if (r.type === 'portfolio' && r.id === id && r.sv) {
      var sv = S.pfSavedView(id, r.sv);
      if (sv) {
        if (!state.pfWork[r.sv]) state.pfWork[r.sv] = S.pfFillView(S.clone(sv.view));
        return state.pfWork[r.sv];
      }
    }
    if (!state.pfWork['@' + id]) state.pfWork['@' + id] = S.pfView(id);
    return state.pfWork['@' + id];
  }
  function pfDirty() {
    var r = state.route;
    if (r.type !== 'portfolio' || !r.sv || !state.pfWork || !state.pfWork[r.sv]) return false;
    var sv = S.pfSavedView(r.id, r.sv);
    return !!sv && JSON.stringify(S.pfFillView(S.clone(sv.view))) !== JSON.stringify(state.pfWork[r.sv]);
  }
  function pfViewChanged() {
    var r = state.route;
    if (r.type !== 'portfolio') return;
    if (!r.sv) S.setPfView(r.id, pfViewFor(r.id));
    renderViewBody();
    if (state.pfOptOpen) openModal(pfOptsHtml(), true);
  }

  function pfOptsHtml() {
    var id = state.route.id, f = S.portfolio(id);
    if (!f) return '';
    var v = pfViewFor(id), page = state.pfOptPage || 'filters', key = 'pf:' + id;
    var tabs = [['filters', L('ตัวกรอง')], ['sorts', L('เรียง')], ['group', L('จัดกลุ่ม')], ['cols', L('เซกชัน', { _ctx: 'plural' })]];
    var h = '<h2>' + L('ตัวเลือกมุมมองพอร์ตโฟลิโอ') + '</h2><div class="hcard-tabs pfo-tabs">';
    tabs.forEach(function (t) {
      h += '<button class="tb-tab' + (page === t[0] ? ' active' : '') + '" data-act="pfv-opts" data-page="' + t[0] + '">' + esc(t[1]) + '</button>';
    });
    h += '</div><div class="pfo-body">';
    if (page === 'filters') {
      var ffs = S.filterFields(key);
      if (!v.filters.length) h += '<p class="prj-note">' + L('ยังไม่มีตัวกรอง') + '</p>';
      v.filters.forEach(function (c, i) {
        var def = S.filterField(key, c.f);
        var ops = def ? S.FILTER_OPS[def.kind] || [] : [];
        h += '<div class="flt-row">' + (i ? '<span class="flt-and">' + L('และ') + '</span>' : '') + '<div class="flt-line">' +
          optSelect('pfq-field', ffs.map(function (x) { return [x.id, x.custom ? x.label : L(x.label)]; }), c.f, ' data-i="' + i + '"') +
          optSelect('pfq-op', ops.map(function (o) { return [o[0], L(o[1])]; }), c.op, ' data-i="' + i + '"') +
          '<button class="flt-del" data-act="pfq-del" data-i="' + i + '" title="' + L('เอาเงื่อนไขนี้ออก') + '">' + I('close', 13) + '</button></div>' +
          fltValueHtml(key, c, i, 'pfq') + '</div>';
      });
      h += '<button class="btn btn-sm" data-act="pfq-add">' + I('plus', 13) + ' ' + L('เพิ่มตัวกรอง') + '</button>';
    } else if (page === 'sorts') {
      var keys = S.filterFields(key).map(function (x) { return [x.id, x.custom ? x.label : L(x.label)]; });
      if (!v.sorts.length) h += '<p class="prj-note">' + L('เรียงตามลำดับที่เพิ่มเข้าพอร์ต') + '</p>';
      v.sorts.forEach(function (s, i) {
        h += '<div class="flt-line">' + optSelect('pfs-key', keys, s.k, ' data-i="' + i + '"') +
          '<button class="btn btn-sm" data-act="pfs-dir" data-i="' + i + '">' + (s.d === 'desc' ? L('มากไปน้อย') : L('น้อยไปมาก')) + '</button>' +
          '<button class="flt-del" data-act="pfs-del" data-i="' + i + '">' + I('close', 13) + '</button></div>';
      });
      if (v.sorts.length < 3) h += '<button class="btn btn-sm" data-act="pfs-add">' + I('plus', 13) + ' ' + L('เพิ่มการเรียง') + '</button>';
    } else if (page === 'group') {
      var gs = S.PF_GROUPS.map(function (g) { return [g[0], L(g[1])]; })
        .concat((f.fields || []).filter(function (x) { return x.type === 'select' || x.type === 'person'; })
          .map(function (x) { return ['pff:' + x.id, x.name]; }));
      h += '<div class="flt-chips">';
      gs.forEach(function (g) {
        h += '<button class="flt-chip' + ((v.group || 'none') === g[0] ? ' on' : '') + '" data-act="pfg-set" data-v="' + esc(g[0]) + '">' + esc(g[1]) + '</button>';
      });
      h += '</div>';
    } else {
      var cols = R.PF_COLS.filter(function (c) { return c[0] !== 'goals' || (feat('goals') && typeof S.goalsOfItem === 'function'); })
        .map(function (c) { return [c[0], L(c[1])]; })
        .concat((f.fields || []).map(function (x) { return ['pff:' + x.id, x.name]; }));
      cols.forEach(function (c) {
        var on = v.hide.indexOf(c[0]) < 0;
        h += '<label class="pfo-col"><input type="checkbox" data-act="pfc-toggle" data-v="' + esc(c[0]) + '"' + (on ? ' checked' : '') + '> ' + esc(c[1]) + '</label>';
      });
    }
    h += '</div><div class="modal-acts"><button class="btn btn-primary" data-act="pfo-close">' + L('เสร็จแล้ว', { _ctx: 'done' }) + '</button></div>';
    return h;
  }

  /* ---------- ฟิลด์ของพอร์ตโฟลิโอ ---------- */
  var PFF_TYPE_LABELS = { number: 'ตัวเลข', text: 'ข้อความ', select: 'ตัวเลือกเดียว', date: 'วันที่', person: 'บุคคล', rollup: 'รวมจากงาน (rollup)' };
  function pffManageHtml(pfId) {
    var f = S.portfolio(pfId);
    if (!f) return '';
    var h = '<h2>' + L('ฟิลด์ของพอร์ตโฟลิโอ') + '</h2><p class="prj-note">' +
      L('ฟิลด์กรอกค่าแยกต่อแถว (โปรเจกต์/พอร์ตโฟลิโอย่อย) ส่วน rollup รวมค่าฟิลด์ตัวเลขจากงานในโปรเจกต์ให้เอง') + '</p>';
    if (!f.fields.length) h += '<div class="ovw-empty">' + L('ยังไม่มีฟิลด์') + '</div>';
    f.fields.forEach(function (fd) {
      h += '<div class="pff-row">' + I(fd.type === 'rollup' ? 'bolt' : 'hash', 14) + '<span class="grow"><b>' + esc(fd.name) + '</b><em>' +
        esc(L(PFF_TYPE_LABELS[fd.type] || fd.type)) + (fd.type === 'rollup' ? ' · ' + esc(L(R.rollupFnLabel(fd.fn))) : '') + '</em></span>' +
        '<button class="icon-btn" data-act="pff-edit" data-id="' + esc(pfId) + '" data-f="' + esc(fd.id) + '" title="' + L('แก้ไข') + '">' + I('pencil', 13) + '</button>' +
        '<button class="icon-btn" data-act="pff-del" data-id="' + esc(pfId) + '" data-f="' + esc(fd.id) + '" title="' + L('ลบ') + '">' + I('trash', 13) + '</button></div>';
    });
    h += '<div class="modal-acts"><button class="btn" data-act="pff-new" data-id="' + esc(pfId) + '">' + I('plus', 13) + ' ' + L('เพิ่มฟิลด์') + '</button>' +
      '<button class="btn btn-primary" data-act="close-modal">' + L('เสร็จแล้ว', { _ctx: 'done' }) + '</button></div>';
    return h;
  }
  function pffEditHtml() {
    var e = state.pffEdit, d = e.def;
    var h = '<h2>' + (d.id ? L('แก้ฟิลด์') : L('เพิ่มฟิลด์')) + '</h2>';
    h += '<div class="field"><label>' + L('ชื่อฟิลด์') + '</label><input id="pffName" class="inp" maxlength="80" value="' + esc(d.name || '') + '"></div>';
    h += '<label class="opt-lbl">' + L('ชนิด') + '</label><div class="flt-chips">';
    S.PF_FIELD_TYPES.forEach(function (t) {
      h += '<button class="flt-chip' + (d.type === t ? ' on' : '') + '"' + (d.id ? ' disabled' : ' data-act="pff-type" data-v="' + t + '"') + '>' +
        esc(L(PFF_TYPE_LABELS[t])) + '</button>';
    });
    h += '</div>';
    if (d.type === 'select') {
      h += '<div class="field"><label>' + L('ตัวเลือก (คั่นด้วยจุลภาค)') + '</label><input id="pffOpts" class="inp" value="' +
        esc((d.options || []).map(function (o) { return o.name; }).join(', ')) + '"></div>';
    }
    if (d.type === 'rollup') {
      var srcs = S.pfRollupSources(e.pf);
      h += '<div class="field"><label>' + L('รวมค่าจากฟิลด์ตัวเลขของงาน') + '</label>';
      if (!srcs.length) h += '<p class="prj-note">' + L('ยังไม่มีฟิลด์ตัวเลขในโปรเจกต์ใต้พอร์ตโฟลิโอนี้') + '</p>';
      else h += '<select id="pffSrc" class="inp">' + srcs.map(function (s) {
        return '<option value="' + esc(s.id) + '"' + (d.src === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>';
      }).join('') + '</select>';
      h += '</div><div class="field"><label>' + L('วิธีรวม') + '</label><select id="pffFn" class="inp">' + S.ROLLUP_FNS.map(function (x) {
        return '<option value="' + x + '"' + (d.fn === x ? ' selected' : '') + '>' + esc(L(R.rollupFnLabel(x))) + '</option>';
      }).join('') + '</select></div>';
    }
    if (d.type === 'number' || d.type === 'rollup') {
      var fm = d.format || {};
      h += '<div class="field"><label>' + L('รูปแบบตัวเลข') + '</label><select id="pffFmt" class="inp">' +
        S.NUMBER_FORMATS.map(function (x) { return '<option value="' + x.id + '"' + ((fm.kind || 'number') === x.id ? ' selected' : '') + '>' + esc(L(x.label)) + '</option>'; }).join('') +
        '</select></div>';
    }
    h += '<div class="modal-acts"><button class="btn" data-act="pff-manage" data-id="' + esc(e.pf) + '">' + L('ยกเลิก') + '</button>' +
      '<button class="btn btn-primary" data-act="pff-save">' + L('บันทึก') + '</button></div>';
    return h;
  }

  /* ---------- ทีม: หน้าต่าง ---------- */
  function teamEditHtml(tid) {
    var t = tid ? S.team(tid) : null;
    var cur = t || { name: '', desc: '', privacy: 'public', color: S.PALETTE[S.teams().length % S.PALETTE.length], icon: '👥' };
    var h = '<h2>' + (t ? L('แก้ไขทีม') : L('สร้างทีม')) + '</h2>';
    h += '<div class="field"><label>' + L('ชื่อทีม') + '</label><input id="tmName" class="inp" maxlength="120" value="' + esc(cur.name) + '"></div>';
    h += '<div class="field"><label>' + L('คำอธิบาย') + '</label><textarea id="tmDesc" class="inp" rows="3">' + esc(cur.desc) + '</textarea></div>';
    h += '<label class="opt-lbl">' + L('ความเป็นส่วนตัว') + '</label>';
    S.TEAM_PRIVACY.forEach(function (p) {
      h += '<label class="tm-priv"><input type="radio" name="tmPriv" value="' + p.id + '"' + (cur.privacy === p.id ? ' checked' : '') + '>' +
        '<span><b>' + esc(L(p.label)) + '</b><em>' + esc(L(p.desc)) + '</em></span></label>';
    });
    h += '<label class="opt-lbl">' + L('สี') + '</label><div class="swatch-pick" id="pColors">';
    S.PALETTE.forEach(function (c) {
      h += '<button type="button" data-color="' + c + '" class="' + (c === cur.color ? 'on' : '') + '" style="background:' + c + '"></button>';
    });
    h += '</div><div class="field" style="max-width:170px;margin-top:12px"><label>' + L('ไอคอน (อีโมจิ)') + '</label><input id="tmIcon" class="inp" maxlength="4" value="' +
      esc(cur.icon) + '"></div>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button><button class="btn btn-primary" data-act="team-save"' +
      (t ? ' data-id="' + esc(t.id) + '"' : '') + '>' + (t ? L('บันทึก') : L('สร้างทีม')) + '</button></div>';
    return h;
  }
  function teamMenuHtml(tid) {
    var t = S.team(tid), h = '';
    if (!t) return '';
    var manage = S.canManageTeam(tid), mem = S.isTeamMember(tid);
    if (manage) {
      h += '<button data-act="team-edit" data-id="' + esc(tid) + '">' + I('pencil', 14) + '<span class="grow">' + L('แก้ไขทีม') + '</span></button>';
      h += '<button data-act="team-add-member" data-id="' + esc(tid) + '">' + I('users', 14) + '<span class="grow">' + L('เพิ่มสมาชิก') + '</span></button>';
    }
    h += '<button data-act="copy-link-team" data-id="' + esc(tid) + '">' + I('link', 14) + '<span class="grow">' + L('คัดลอกลิงก์ทีม') + '</span></button>';
    if (mem) {
      h += '<div class="pop-sep"></div><button data-act="team-remove" data-id="' + esc(tid) + '" data-u="' + esc(S.db.currentUserId) + '">' +
        I('signOut', 14) + '<span class="grow">' + L('ออกจากทีม') + '</span></button>';
    }
    if (manage) {
      h += '<button class="danger" data-act="team-delete" data-id="' + esc(tid) + '">' + I('trash', 14) + '<span class="grow">' + L('ลบทีม') + '</span></button>';
    }
    return h;
  }
  function teamAddMemberHtml(tid) {
    var t = S.team(tid);
    var h = '<h2>' + L('เพิ่มสมาชิกเข้า {t}', { t: R.esc(t.name) }) + '</h2><div class="pf-pick">';
    var rest = S.orgPeople().filter(function (u) { return u.active !== false && !t.members.some(function (m) { return m.u === u.id; }); });
    if (!rest.length) h += '<p class="prj-note">' + L('ทุกคนอยู่ในทีมนี้แล้ว') + '</p>';
    rest.forEach(function (u) {
      h += '<button class="pf-pick-row" data-act="team-add-pick" data-id="' + esc(tid) + '" data-u="' + esc(u.id) + '">' + R.avatar(u, 'sm') +
        '<span class="grow"><b>' + esc(u.name) + '</b><em>' + esc(u.email || '') + '</em></span>' + I('plus', 15) + '</button>';
    });
    return h + '</div><div class="modal-acts"><button class="btn btn-primary" data-act="close-modal">' + L('เสร็จแล้ว', { _ctx: 'done' }) + '</button></div>';
  }
  function teamPinHtml(tid) {
    var t = S.team(tid);
    var h = '<h2>' + L('ปักหมุดในทีม') + '</h2><div class="pf-pick">';
    S.visibleProjects().map(function (p) { return { o: p, k: 'project' }; })
      .concat(S.portfolios().map(function (f) { return { o: f, k: 'portfolio' }; })).forEach(function (x) {
        var on = t.pins.indexOf(x.o.id) >= 0;
        h += '<button class="pf-pick-row' + (on ? ' on' : '') + '" data-act="team-pin" data-id="' + esc(tid) + '" data-item="' + esc(x.o.id) + '" data-re="1">' +
          '<span class="hproj-ic" style="background:' + esc(x.o.color) + '22">' + esc(x.o.icon) + '</span><span class="grow"><b>' + esc(x.o.name) +
          '</b><em>' + esc(x.k === 'portfolio' ? L('พอร์ตโฟลิโอ') : L('โปรเจกต์')) + '</em></span>' + (on ? R.ICON.check : I('plus', 15)) + '</button>';
      });
    return h + '</div><div class="modal-acts"><button class="btn btn-primary" data-act="close-modal">' + L('เสร็จแล้ว', { _ctx: 'done' }) + '</button></div>';
  }
  function pfUpdateHtml(pfId) {
    var f = S.portfolio(pfId);
    var cur = state.pfUpd || (f.status ? f.status.state : 'on_track');
    var h = '<h2>' + L('อัปเดตสถานะพอร์ตโฟลิโอ') + '</h2><div class="flt-chips">';
    S.PROJECT_STATES.forEach(function (x) {
      h += '<button class="flt-chip' + (cur === x.id ? ' on' : '') + '" data-act="pf-update-state" data-id="' + esc(pfId) + '" data-v="' + x.id + '">' +
        '<i class="flt-dot" style="background:' + x.color + '"></i>' + esc(L(x.label)) + '</button>';
    });
    h += '</div>';
    var ru = S.pfRollup(pfId);
    if (ru && ru.rows.length) {
      var sg = ru.suggested ? S.PROJECT_STATES.filter(function (x) { return x.id === ru.suggested; })[0] : null;
      h += '<div class="pf-roll"><div class="pf-roll-h"><b>' + L('สถานะโปรเจกต์ในพอร์ต') + '</b><span class="grow"></span>' +
        (sg ? '<button class="as-link" data-act="pf-update-state" data-id="' + esc(pfId) + '" data-v="' + sg.id + '">' +
          L('ใช้สถานะที่แนะนำ: {s}', { s: L(sg.label) }) + '</button>' : '') +
        '<button class="as-link" data-act="pf-update-fill" data-id="' + esc(pfId) + '">' + L('เติมสรุปอัตโนมัติ') + '</button></div>';
      ru.rows.forEach(function (r) {
        var stt = r.state ? S.PROJECT_STATES.filter(function (x) { return x.id === r.state; })[0] : null;
        h += '<div class="pf-roll-r"><span class="grow">' + esc(r.p.icon) + ' ' + esc(r.p.name) + '</span>' +
          (stt ? '<span class="status-pill" data-tint style="' + global.A11y.tintStyle(stt.color) + '"><i style="background:' + stt.color + '"></i>' + esc(L(stt.label)) + '</span>' : '<span class="pf-none">' + L('ยังไม่รายงาน') + '</span>') +
          '<span class="pf-pct">' + r.percent + '%</span>' + (r.overdue ? '<span class="pf-bad">' + L('เลยกำหนด {n}', { n: r.overdue }) + '</span>' : '') +
          (r.chg ? '<span class="chip">' + L('เปลี่ยนตั้งแต่รอบก่อน') + '</span>' : '') + '</div>';
      });
      h += '</div>';
    }
    h += '<div class="field"><label>' + L('สรุปความคืบหน้า') + '</label><textarea id="pfUpdText" class="inp" rows="5" placeholder="' +
      esc(L('เกิดอะไรขึ้นบ้าง อะไรเสี่ยง ต้องการความช่วยเหลือเรื่องไหน')) + '">' + esc(state.pfUpdText || '') + '</textarea></div>';
    return h + '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button><button class="btn btn-primary" data-act="pf-update-post" data-id="' +
      esc(pfId) + '">' + L('โพสต์อัปเดต') + '</button></div>';
  }
  function pickedTeamColor(fb) {
    var on = $modal.querySelector('#pColors button.on');
    return on ? on.dataset.color : fb;
  }

  /** คำสั่งคลิกของชิ้นงาน 4a — คืน true เมื่อจัดการแล้ว */
  function act4a(act, el, e) {
    var id = el.dataset.id;
    var rid = state.route.id;
    switch (act) {
      /* --- ทีม --- */
      case 'go-team': closeSidebar(); closePops(); closeModal(); goTeam(id); return true;
      case 'team-tab':
        state.route.view = el.dataset.v;
        renderAll();
        return true;
      case 'team-tdone': state.teamDone = el.dataset.v === '1'; renderViewBody(); return true;
      case 'team-new': closePops(); openModal(teamEditHtml(null)); return true;
      case 'team-edit': closePops(); openModal(teamEditHtml(id)); return true;
      case 'team-save': {
        var tn = ($modal.querySelector('#tmName') || {}).value || '';
        if (!tn.trim()) { toast(L('ใส่ชื่อทีมก่อน')); return true; }
        var pr = $modal.querySelector('input[name="tmPriv"]:checked');
        var attrs = { name: tn.trim(), desc: ($modal.querySelector('#tmDesc') || {}).value || '', privacy: pr ? pr.value : 'public',
          color: pickedTeamColor(null), icon: (($modal.querySelector('#tmIcon') || {}).value || '').trim() || '👥' };
        if (id) {
          if (!attrs.color) delete attrs.color;
          if (S.updateTeam(id, attrs)) { closeModal(); toast(L('บันทึกทีมแล้ว'), L('ย้อนกลับ'), 'undo'); }
          else denyToast();
        } else {
          var nt = S.createTeam(attrs);
          closeModal();
          /* สร้างจาก จัดการองค์กร (แท็บทีม/เลือกหลายคน) = อยู่หน้าเดิม (#/admin/…) ไม่พาไปหน้าทีม */
          if (nt && state.route.type === 'admin') { renderAll(); toast(L('สร้างทีมแล้ว'), L('ย้อนกลับ'), 'undo'); }
          else if (nt) { goTeam(nt.id); toast(L('สร้างทีมแล้ว'), L('ย้อนกลับ'), 'undo'); } else denyToast();
        }
        return true;
      }
      case 'team-join': {
        e.stopPropagation();
        var jr = S.joinTeam(id);
        toast(jr === 'joined' ? L('เข้าร่วมทีมแล้ว') : jr === 'requested' ? L('ส่งคำขอเข้าร่วมแล้ว รอผู้ดูแลทีมอนุมัติ') : L('เข้าร่วมทีมนี้ไม่ได้'));
        renderAll();
        return true;
      }
      case 'team-menu':
        if (popIsOpenFor(el)) { closePops(); return true; }
        openPop(el, teamMenuHtml(id));
        return true;
      case 'copy-link-team':
        closePops();
        copyText(global.location.href.split('#')[0] + '#/team/' + id, L('คัดลอกลิงก์ทีมแล้ว'));
        return true;
      case 'team-privacy': {
        var tp = S.team(id);
        if (!tp) return true;
        var ph = '';
        S.TEAM_PRIVACY.forEach(function (p) {
          ph += '<button data-act="team-privacy-set" data-id="' + esc(id) + '" data-v="' + p.id + '"><span class="grow">' + esc(L(p.label)) + '</span>' +
            (tp.privacy === p.id ? R.ICON.check : '') + '</button>';
        });
        openPop(el, ph);
        return true;
      }
      case 'team-privacy-set':
        closePops();
        if (S.updateTeam(id, { privacy: el.dataset.v })) { renderAll(); toast(L('เปลี่ยนความเป็นส่วนตัวแล้ว'), L('ย้อนกลับ'), 'undo'); }
        return true;
      case 'team-delete': {
        closePops();
        var td = S.team(id);
        if (!td) return true;
        askConfirm(L('ลบทีม “{t}”?', { t: td.name }), L('โปรเจกต์ที่แชร์ให้ทีมยังอยู่ครบ แต่สมาชิกจะไม่ได้สิทธิ์ผ่านทีมนี้อีก'), function () {
          if (S.deleteTeam(id)) {
            if (state.route.type === 'team' && state.route.id === id) state.route = { type: 'teams' };
            renderAll();
            toast(L('ลบทีมแล้ว'), L('ย้อนกลับ'), 'undo');
          }
        }, { ok: L('ลบทีม') });
        return true;
      }
      case 'team-add-member': closePops(); openModal(teamAddMemberHtml(id)); return true;
      case 'team-add-pick':
        if (S.addTeamMember(id, el.dataset.u, 'member')) { openModal(teamAddMemberHtml(id)); renderAll(); } else denyToast();
        return true;
      case 'team-role': {
        var tr = S.team(id), mm = tr && tr.members.filter(function (m) { return m.u === el.dataset.u; })[0];
        if (!mm) return true;
        if (!S.setTeamRole(id, el.dataset.u, mm.role === 'admin' ? 'member' : 'admin')) toast(L('ต้องมีผู้ดูแลทีมอย่างน้อยหนึ่งคน'));
        else { renderAll(); toast(L('เปลี่ยนบทบาทแล้ว'), L('ย้อนกลับ'), 'undo'); }
        return true;
      }
      case 'team-remove': {
        closePops();
        var self = el.dataset.u === S.db.currentUserId, tu = el.dataset.u;
        askConfirm(self ? L('ออกจากทีมนี้?') : L('ถอดสมาชิกคนนี้ออกจากทีม?'), self ? L('สิทธิ์ที่ได้ผ่านทีมจะหายไปด้วย') : '', function () {
          if (S.removeTeamMember(id, tu)) { renderAll(); toast(self ? L('ออกจากทีมแล้ว') : L('ถอดออกแล้ว'), L('ย้อนกลับ'), 'undo'); }
          else toast(L('ต้องมีผู้ดูแลทีมอย่างน้อยหนึ่งคน'));
        }, { ok: self ? L('ออกจากทีม') : L('ถอดออก') });
        return true;
      }
      case 'team-req-ok':
      case 'team-req-no':
        if (S.answerTeamRequest(id, el.dataset.u, act === 'team-req-ok')) renderAll(); else denyToast();
        return true;
      case 'team-pin-pick': openModal(teamPinHtml(id)); return true;
      case 'team-pin': {
        e.stopPropagation();
        var pn = S.toggleTeamPin(id, el.dataset.item);
        if (pn === null) toast(L('ปักหมุดไม่ได้ (ครบ {n} รายการ หรือไม่มีสิทธิ์)', { n: S.TEAM_PIN_MAX }));
        if (el.dataset.re) openModal(teamPinHtml(id));
        renderAll();
        return true;
      }
      case 'team-res-add':
        askText(L('ลิงก์ (URL)'), 'https://', function (url) {
          if (!url || url === 'https://') return;
          askText(L('ชื่อที่แสดง'), '', function (name) {
            if (!S.addTeamResource(id, name, url)) toast(L('เพิ่มไม่ได้ — ตรวจลิงก์ หรือครบ {n} รายการแล้ว', { n: S.TEAM_RES_MAX }));
            else renderAll();
          }, { note: L('เว้นว่างได้ จะใช้ลิงก์เป็นชื่อ') });
        }, { type: 'url', ok: L('ถัดไป') });
        return true;
      case 'team-res-del':
        if (S.removeTeamResource(id, el.dataset.r)) { renderAll(); toast(L('เอาออกแล้ว'), L('ย้อนกลับ'), 'undo'); }
        return true;

      /* --- พอร์ตโฟลิโอ --- */
      case 'pf-open':
        if (el.dataset.kind === 'portfolio') goPortfolio(id); else goProject(id);
        return true;
      case 'pf-nest': {
        var nr = S.addPortfolioToPortfolio(el.dataset.pf, id);
        if (nr === 'cycle') toast(L('ใส่ไม่ได้ เพราะจะทำให้พอร์ตโฟลิโอวนซ้อนกันเอง'));
        else if (nr) { openModal(portfolioAddModal(el.dataset.pf)); renderAll(); }
        return true;
      }
      case 'pf-unnest':
        e.stopPropagation();
        if (S.removePortfolioFromPortfolio(el.dataset.pf, id)) {
          if ($mdBack.classList.contains('open') && $modal.querySelector('.pf-pick')) openModal(portfolioAddModal(el.dataset.pf));
          renderAll();
          toast(L('ถอดออกจากพอร์ตโฟลิโอแล้ว'), L('ย้อนกลับ'), 'undo');
        }
        return true;
      case 'pf-newproj':
        /* Portfolios 2 — พอร์ตที่ผูกเทมเพลตไว้ เปิดมาที่แท็บเทมเพลต (แสดงเฉพาะที่ผูก) */
        state.npPf = el.dataset.pf;                   // ปุ่มสร้าง/เทมเพลตจะใส่เข้าพอร์ตนี้
        npStart(S.portfolioTemplates(el.dataset.pf).length ? { step: 'gallery' } : null);   // ไม่ได้ผูกเทมเพลต = โปรเจกต์เปล่า
        return true;
      case 'pf-archive': case 'pf-restore': {
        closePops();
        var arId = el.dataset.id || state.route.id, doArch = act === 'pf-archive';
        if (doArch ? S.archivePortfolio(arId) : S.restorePortfolio(arId)) {
          renderAll();
          toast(L(doArch ? 'เก็บพอร์ตโฟลิโอแล้ว' : 'คืนค่าพอร์ตโฟลิโอแล้ว'), L('ย้อนกลับ'), 'undo');
        }
        return true;
      }
      case 'pf-tpls': {
        closePops();
        var tpf = S.portfolio(el.dataset.id || state.route.id);
        if (!tpf) return true;
        var th = '<h2>' + L('เทมเพลตโปรเจกต์ของพอร์ต') + '</h2><p class="opt-note" style="margin-top:0">' +
          L('เลือกเทมเพลตที่ใช้สร้างโปรเจกต์ใหม่ในพอร์ตนี้ โปรเจกต์ที่สร้างจะถูกเพิ่มเข้าพอร์ตอัตโนมัติ') + '</p><div class="pf-tpl-list">';
        S.projectTemplates().forEach(function (x) {
          th += '<label class="chk"><input type="checkbox" class="pf-tpl-chk" value="' + R.esc(x.id) + '"' +
            (tpf.templateIds.indexOf(x.id) >= 0 ? ' checked' : '') + '> ' + R.esc(x.icon) + ' ' + R.esc(x.name) + '</label>';
        });
        th += '</div><div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
          '<button class="btn btn-primary" data-act="pf-tpl-save" data-id="' + R.esc(tpf.id) + '">' + L('บันทึก') + '</button></div>';
        openModal(th);
        return true;
      }
      case 'pf-tpl-save': {
        var tids = [].slice.call(document.querySelectorAll('.pf-tpl-chk:checked')).map(function (c) { return c.value; });
        if (S.setPortfolioTemplates(el.dataset.id, tids)) { closeModal(); renderAll(); toast(L('บันทึกเทมเพลตของพอร์ตแล้ว'), L('ย้อนกลับ'), 'undo'); }
        return true;
      }
      case 'pf-prio': {
        e.stopPropagation();
        var ppj = S.project(el.dataset.id);
        if (!ppj) return true;
        askChoice(L('ความสำคัญ') + ' · ' + ppj.name, '', S.PRIORITIES.map(function (x) {
          return { label: L(x.label), primary: (ppj.priority || 'none') === x.id, run: function () {
            if (S.setProjectPriority(ppj.id, x.id)) { renderAll(); toast(L('บันทึกแล้ว'), L('ย้อนกลับ'), 'undo'); }
          } };
        }));
        return true;
      }
      case 'pftl-zoom': {
        var zs = ['week', 'month', 'quarter', 'year'];
        state.pfTl = state.pfTl || {};
        var zn = zs.indexOf(state.pfTl.zoom || 'month') + (+el.dataset.d);
        state.pfTl.zoom = zs[Math.max(0, Math.min(zs.length - 1, zn))];
        renderAll();
        return true;
      }
      case 'pfv-open': {
        var pvf = S.portfolio(rid), sv = S.pfSavedView(rid, id);
        if (!pvf || !sv) return true;
        state.route = { type: 'portfolio', id: rid, view: 'list', sv: id };
        renderAll();
        return true;
      }
      case 'pfv-menu': {
        e.stopPropagation();
        var mh = '<button data-act="pfv-rename" data-id="' + esc(id) + '">' + I('pencil', 14) + '<span class="grow">' + L('เปลี่ยนชื่อแท็บ') + '</span></button>' +
          '<button data-act="pfv-default" data-id="' + esc(id) + '">' + I('star', 14) + '<span class="grow">' + L('ตั้งเป็นแท็บเริ่มต้น') + '</span></button>' +
          '<div class="pop-sep"></div><button class="danger" data-act="pfv-delete" data-id="' + esc(id) + '">' + I('trash', 14) +
          '<span class="grow">' + L('ลบแท็บ') + '</span></button>';
        openPop(el, mh);
        return true;
      }
      case 'pfv-rename': {
        closePops();
        var rv = S.pfSavedView(rid, id);
        if (rv) askText(L('ชื่อแท็บ'), rv.name, function (v) { if (v && S.pfUpdateView(rid, id, { name: v })) renderAll(); });
        return true;
      }
      case 'pfv-default': closePops(); if (S.pfSetDefaultTab(rid, id)) { renderAll(); toast(L('ตั้งเป็นแท็บเริ่มต้นแล้ว'), L('ย้อนกลับ'), 'undo'); } return true;
      case 'pfv-delete':
        closePops();
        if (S.pfDeleteView(rid, id)) {
          state.route = { type: 'portfolio', id: rid, view: 'list' };
          renderAll();
          toast(L('ลบแท็บแล้ว'), L('ย้อนกลับ'), 'undo');
        }
        return true;
      case 'pf-ask-status': {
        /* UX ธ.ค. ข้อ 13 — ให้เห็นก่อนว่าจะส่งถึงใคร เรื่องโปรเจกต์ไหน แล้วค่อยกดส่ง (เดิมกดแล้วส่งทันที) */
        var askPf = el.dataset.pf || rid, askPlan = S.pfStatusRequestPlan(askPf);
        if (!askPlan.length) { toast(L('ไม่มีใครต้องขอ — ทุกโปรเจกต์รายงานแล้วใน 7 วัน หรือคุณเป็นเจ้าของเอง')); return true; }
        var askH = '<h2>' + esc(L('ขอรายงานสถานะ')) + '</h2><p class="modal-sub">' +
          esc(L('จะส่งแจ้งเตือนถึงเจ้าของโปรเจกต์ที่ยังไม่รายงานสถานะใน 7 วัน {n} คน', { n: askPlan.length })) + '</p><ul class="ask-plan">';
        askPlan.forEach(function (x) {
          askH += '<li>' + R.avatar(x.owner, 'sm') + '<span class="grow"><b>' + esc(x.owner.name) + '</b><em>' +
            esc(x.projects.map(function (p) { return p.name; }).join(', ')) + '</em></span></li>';
        });
        askH += '</ul><div class="modal-acts"><button class="btn" data-act="close-modal">' + esc(L('ยกเลิก')) + '</button>' +
          '<button class="btn btn-primary" data-act="pf-ask-status-go" data-pf="' + esc(askPf) + '">' + I('send', 13) + ' ' +
          esc(L('ส่งคำขอถึง {n} คน', { n: askPlan.length })) + '</button></div>';
        openModal(askH);
        return true;
      }
      case 'pf-ask-status-go': {
        closeModal();
        var askN = S.pfRequestStatus(el.dataset.pf || rid);
        toast(askN ? L('ส่งคำขอรายงานสถานะถึง {n} คนแล้ว', { n: askN }) : L('ไม่มีใครต้องขอ — ทุกโปรเจกต์รายงานแล้วใน 7 วัน หรือคุณเป็นเจ้าของเอง'));
        return true;
      }
      case 'pfv-save':
        askText(L('ชื่อแท็บมุมมอง'), L('มุมมองใหม่'), function (v) {
          if (!v) return;
          var nv = S.pfSaveView(rid, v, pfViewFor(rid));
          if (!nv) { toast(L('บันทึกไม่ได้')); return; }
          state.route = { type: 'portfolio', id: rid, view: 'list', sv: nv.id };
          renderAll();
          toast(L('บันทึกเป็นแท็บแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('บันทึก') });
        return true;
      case 'pfv-update':
        if (state.route.sv && S.pfUpdateView(rid, state.route.sv, { view: pfViewFor(rid) })) {
          delete state.pfWork[state.route.sv];
          renderAll();
          toast(L('บันทึกมุมมองแล้ว'), L('ย้อนกลับ'), 'undo');
        }
        return true;
      case 'pfv-discard':
        if (state.route.sv && state.pfWork) delete state.pfWork[state.route.sv];
        renderAll();
        return true;
      case 'pfv-opts':
        state.pfOptPage = el.dataset.page || 'filters';
        state.pfOptOpen = true;
        openModal(pfOptsHtml(), true);
        return true;
      case 'pfo-close': state.pfOptOpen = false; closeModal(); return true;
      case 'pfq-add': {
        var qv = pfViewFor(rid), ff = S.filterFields('pf:' + rid)[0];
        var fop = (S.FILTER_OPS[ff.kind] || [['is']])[0][0];
        qv.filters.push({ f: ff.id, op: fop, v: fltDefaultV(ff.kind, fop) });
        pfViewChanged();
        return true;
      }
      case 'pfq-del': pfViewFor(rid).filters.splice(+el.dataset.i, 1); pfViewChanged(); return true;
      case 'pfq-opt': {
        var oc = pfViewFor(rid).filters[+el.dataset.i];
        if (!oc) return true;
        var ov = [].concat(oc.v || []), vv = el.dataset.v, at = ov.indexOf(vv);
        if (at >= 0) ov.splice(at, 1); else ov.push(vv);
        oc.v = ov;
        pfViewChanged();
        return true;
      }
      case 'pfs-add': pfViewFor(rid).sorts.push({ k: 'name', d: 'asc' }); pfViewChanged(); return true;
      case 'pfs-del': pfViewFor(rid).sorts.splice(+el.dataset.i, 1); pfViewChanged(); return true;
      case 'pfs-dir': {
        var sd = pfViewFor(rid).sorts[+el.dataset.i];
        if (sd) sd.d = sd.d === 'desc' ? 'asc' : 'desc';
        pfViewChanged();
        return true;
      }
      case 'pfg-set': pfViewFor(rid).group = el.dataset.v; pfViewChanged(); return true;

      /* --- ฟิลด์ของพอร์ตโฟลิโอ --- */
      case 'pff-manage': closePops(); state.pffEdit = null; openModal(pffManageHtml(id || rid)); return true;
      case 'pff-new':
        state.pffEdit = { pf: id, def: { name: '', type: 'number', options: [], fn: 'sum', src: '', format: null } };
        openModal(pffEditHtml());
        return true;
      case 'pff-edit': {
        var ef = S.portfolio(id), efd = ef && S.pfField(ef, el.dataset.f);
        if (!efd) return true;
        state.pffEdit = { pf: id, def: S.clone(efd) };
        openModal(pffEditHtml());
        return true;
      }
      case 'pff-type': {
        var pe = state.pffEdit;
        if (!pe) return true;
        var nmI = $modal.querySelector('#pffName');
        if (nmI) pe.def.name = nmI.value;
        pe.def.type = el.dataset.v;
        openModal(pffEditHtml());
        return true;
      }
      case 'pff-save': {
        var ps = state.pffEdit;
        if (!ps) return true;
        var d = ps.def;
        d.name = (($modal.querySelector('#pffName') || {}).value || '').trim();
        if (!d.name) { toast(L('ใส่ชื่อฟิลด์ก่อน')); return true; }
        var oi = $modal.querySelector('#pffOpts');
        if (oi) d.options = oi.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean)
          .map(function (n, i) { return { name: n, color: S.OPTION_COLORS[i % S.OPTION_COLORS.length] }; });
        var si = $modal.querySelector('#pffSrc'), fi = $modal.querySelector('#pffFn'), mi = $modal.querySelector('#pffFmt');
        if (si) d.src = si.value;
        if (fi) d.fn = fi.value;
        if (mi) d.format = mi.value === 'number' ? null : { kind: mi.value, currency: mi.value === 'currency' ? 'THB' : null, decimals: null };
        if (d.type === 'rollup' && !d.src) { toast(L('เลือกฟิลด์ต้นทางก่อน')); return true; }
        if (!S.savePfField(ps.pf, d)) { toast(L('บันทึกไม่ได้ (ครบ {n} ฟิลด์แล้ว?)', { n: S.PF_FIELD_MAX })); return true; }
        state.pffEdit = null;
        openModal(pffManageHtml(ps.pf));
        renderAll();
        return true;
      }
      case 'pff-del': {
        var dpf = id, dfid = el.dataset.f;
        askConfirm(L('ลบฟิลด์นี้?'), L('ค่าที่กรอกไว้ในฟิลด์นี้จะหายไปด้วย'), function () {
          if (S.deletePfField(dpf, dfid)) { renderAll(); toast(L('ลบฟิลด์แล้ว'), L('ย้อนกลับ'), 'undo'); }
        }, { ok: L('ลบฟิลด์') });
        return true;
      }
      case 'pff-cell': {
        e.stopPropagation();
        var cf = S.portfolio(el.dataset.pf), cfd = cf && S.pfField(cf, el.dataset.f);
        if (!cfd) return true;
        var it = S.portfolioItems(cf.id).filter(function (x) { return x.id === el.dataset.item; })[0];
        if (!it) return true;
        var curV = S.pfFieldValue(cf, it, cfd.id);
        var setV = function (v) { if (S.setPfValue(cf.id, it.id, cfd.id, v)) { renderAll(); toast(L('บันทึกแล้ว'), L('ย้อนกลับ'), 'undo'); } };
        if (cfd.type === 'select' || cfd.type === 'person') {
          var ch = (cfd.type === 'select' ? cfd.options.map(function (o) { return { label: o.name, v: o.name }; })
            : S.orgPeople().map(function (u) { return { label: u.name, v: u.id }; }))
            .map(function (o) { return { label: o.label, primary: o.v === curV, run: function () { setV(o.v); } }; });
          ch.push({ label: L('ล้างค่า'), run: function () { setV(null); } });
          askChoice(cfd.name + ' · ' + it.o.name, '', ch);
        } else {
          askText(cfd.name + ' · ' + it.o.name, curV == null ? '' : curV, function (v) { setV(v === '' ? null : v); },
            { type: cfd.type === 'number' ? 'number' : cfd.type === 'date' ? 'date' : 'text' });
        }
        return true;
      }
      case 'pf-update':
        state.pfUpd = null; state.pfUpdText = '';
        openModal(pfUpdateHtml(id));
        return true;
      case 'pf-update-fill': {
        var rr = S.pfRollup(id);
        var ut0 = $modal.querySelector('#pfUpdText');
        state.pfUpdText = (ut0 && ut0.value ? ut0.value + '\n\n' : '') + (rr ? rr.text : '');
        openModal(pfUpdateHtml(id));
        return true;
      }
      case 'pf-update-state': {
        var ut = $modal.querySelector('#pfUpdText');
        state.pfUpdText = ut ? ut.value : '';
        state.pfUpd = el.dataset.v;
        openModal(pfUpdateHtml(id));
        return true;
      }
      case 'pf-update-post': {
        var upf = S.portfolio(id);
        var st = state.pfUpd || (upf && upf.status ? upf.status.state : 'on_track');
        var txt = ($modal.querySelector('#pfUpdText') || {}).value || '';
        if (S.postPortfolioUpdate(id, st, txt)) {
          closeModal();
          renderAll();
          toast(L('โพสต์อัปเดตสถานะแล้ว'), L('ย้อนกลับ'), 'undo');
        }
        return true;
      }
    }
    return act4a2 ? act4a2(act, el, e) : false;
  }
  var act4a2 = null;                    // ส่วนที่ 2 (เป้าหมาย) เสียบเพิ่ม

  /** change ของชิ้นงาน 4a */
  function change4a(act, el) {
    var rid = state.route.id;
    if (act === 'pftl-st' || act === 'pftl-ow' || act === 'pftl-cb') {
      state.pfTl = state.pfTl || {};
      state.pfTl[act === 'pftl-st' ? 'st' : act === 'pftl-ow' ? 'ow' : 'cb'] = el.value;
      renderAll();
      return true;
    }
    if (act === 'pf-show-arch') {
      R.pfShowArch = !!el.checked;
      renderAll();
      return true;
    }
    if (act === 'set-pf-admin') {
      if (S.setPfAdminOnly(!!el.checked)) toast(L('ตั้งค่าแล้ว'));
      renderAll();
      return true;
    }
    if (act === 'set-embed-any') {            // L4 — store ตรวจซ้ำ (adminOnly)
      if (S.setEmbedAnyHost(!!el.checked)) toast(L('ตั้งค่าแล้ว'));
      renderAll();
      return true;
    }
    if (/^pftk-/.test(act)) {
      state.pfTk = state.pfTk || { done: 'open' };
      state.pfTk[act.slice(5)] = el.value;
      renderAll();
      return true;
    }
    if (/^pfb-(status|owner|priority)$/.test(act)) {
      if (el.value && S.can('structure')) {
        var bop = act.slice(4), bv = el.value === '__clear' ? '' : el.value;
        var bn = S.pfBulk(state.route.id, state.pfSel || [], bop, bv);
        toast(L('แก้แล้ว {n} รายการ', { n: bn }), L('ย้อนกลับ'), 'undo');
      }
      renderAll();
      return true;
    }
    if (act === 'pfq-field' || act === 'pfq-op' || act === 'pfq-val' || act === 'pfq-val2') {
      var c = pfViewFor(rid).filters[+el.dataset.i];
      if (!c) return true;
      if (act === 'pfq-field') {
        var def = S.filterField('pf:' + rid, el.value);
        c.f = el.value;
        c.op = ((def && S.FILTER_OPS[def.kind]) || [['is']])[0][0];
        c.v = fltDefaultV(def ? def.kind : 'text', c.op);
      } else if (act === 'pfq-op') {
        var d2 = S.filterField('pf:' + rid, c.f);
        c.op = el.value;
        c.v = fltDefaultV(d2 ? d2.kind : 'text', c.op);
      } else if (act === 'pfq-val2') {
        c.v = [].concat(Array.isArray(c.v) ? c.v : ['', '']);
        c.v[1] = el.value;
      } else if (c.op === 'between') {
        c.v = [].concat(Array.isArray(c.v) ? c.v : ['', '']);
        c.v[0] = el.value;
      } else c.v = el.value;
      pfViewChanged();
      return true;
    }
    if (act === 'pfs-key') {
      var s = pfViewFor(rid).sorts[+el.dataset.i];
      if (s) s.k = el.value;
      pfViewChanged();
      return true;
    }
    if (act === 'pfc-toggle') {
      var v = pfViewFor(rid), k = el.dataset.v, at = v.hide.indexOf(k);
      if (el.checked && at >= 0) v.hide.splice(at, 1);
      if (!el.checked && at < 0) v.hide.push(k);
      pfViewChanged();
      return true;
    }
    if (act === 'set-create-policy') {       // adm-share E — ใครสร้างโปรเจกต์/ทีมได้
      if (S.setCreatePolicy(el.dataset.kind, el.value)) {
        renderAll();
        toast(L('บันทึกแล้ว'), L('ย้อนกลับ'), 'undo');
      } else renderAll();
      return true;
    }
    if (act === 'share-level') {        // adm-share A — จำระดับที่เลือกไว้ตอนเพิ่ม/เอาคนออกจากรายการเชิญ
      if (state.shareSel && state.shareSel.pid === el.dataset.id) state.shareSel.lvl = el.value;
      else state.shareSel = { pid: el.dataset.id, ids: [], lvl: el.value };
      return true;
    }
    if (act === 'team-share-set') {
      var tsReOpen = projectAccessModal;     // adm-share A — ตัวเลือกนี้อยู่ในหน้าต่างแชร์เท่านั้น
      if (S.shareProjectWithTeam(el.dataset.p, el.dataset.t, el.value || null)) {
        openModal(tsReOpen(el.dataset.p));
        renderAll();
        toast(el.value ? L('แชร์ให้ทีมแล้ว') : L('เลิกแชร์ให้ทีมแล้ว'), L('ย้อนกลับ'), 'undo');
      } else { denyToast(); openModal(tsReOpen(el.dataset.p)); }
      return true;
    }
    return change4a2 ? change4a2(act, el) : false;
  }
  var change4a2 = null;

  /** หน้าเป้าหมาย (ส่วนที่ 2) */
  function goalsBody(r) {
    return goalsBody2 ? goalsBody2(r) : '<div class="empty"><div class="big">🎯</div>' + L('ยังไม่มีหน้าเป้าหมาย') + '</div>';
  }
  var goalsBody2 = null;

  /* ====================== 4a ส่วนที่ 2 — เป้าหมาย แผนผังกลยุทธ์ ====================== */
  state.goalsUi = { closed: false, fy: 'all' };
  state.goalUi = { gtab: 'comments' };
  state.smap = { x: 0, y: 0, k: 1 };

  goalsBody2 = function (r) {
    if (r.type === 'goal') {
      if (!S.goal(r.id) || !S.canSeeGoal(r.id)) { state.route = { type: 'goals', view: 'company' }; return R.goalsView('company', goalsUiArg()); }
      return R.goalView(r.id, state.goalUi);
    }
    return R.goalsView(r.view || 'company', goalsUiArg());
  };
  function goalsUiArg() { return { closed: state.goalsUi.closed, fy: state.goalsUi.fy, map: state.smap }; }
  function goGoal(id) { state.route = { type: 'goal', id: id }; state.goalUi = { gtab: 'comments' }; clearSel(); renderAll(); }

  function userOpts(cur, blank) {
    return (blank ? '<option value="">' + esc(blank) + '</option>' : '') + S.orgPeople().map(function (u) {
      return '<option value="' + esc(u.id) + '"' + (u.id === cur ? ' selected' : '') + '>' + esc(u.name) + '</option>';
    }).join('');
  }

  function goalEditHtml(id, preset) {
    var g = id ? S.goal(id) : null;
    preset = preset || {};
    var cur = g || { name: '', owner: S.db.currentUserId, team: preset.team || null, period: { k: 'fy', fy: S.fyOf() }, privacy: 'public',
      members: [], parent: preset.parent || null, desc: '' };
    var bad = id ? S.goalDescendants(id) : {};
    var teamsOk = S.isAdmin() ? S.teams() : S.myTeams();
    var fyNow = S.fyOf(), per = cur.period || {};
    var h = '<h2>' + (g ? L('แก้ไขเป้าหมาย') : L('เป้าหมายใหม่')) + '</h2>';
    h += '<div class="field"><label>' + L('ชื่อเป้าหมาย') + '</label><input id="gName" class="inp" maxlength="200" value="' + esc(cur.name) + '"></div>';
    h += '<div class="g-grid"><div class="field"><label>' + L('เจ้าของ') + '</label><select id="gOwner" class="inp">' + userOpts(cur.owner) + '</select></div>';
    h += '<div class="field"><label>' + L('ระดับ') + '</label><select id="gTeam" class="inp"><option value="">' + L('บริษัท') + '</option>' +
      teamsOk.map(function (t) { return '<option value="' + esc(t.id) + '"' + (cur.team === t.id ? ' selected' : '') + '>' + esc(L('ทีม') + ' · ' + t.name) + '</option>'; }).join('') +
      '</select></div>';
    h += '<div class="field"><label>' + L('ช่วงเวลา') + '</label><select id="gPerK" class="inp">' + S.GOAL_PERIODS.map(function (p) {
      return '<option value="' + p[0] + '"' + ((per.k || 'fy') === p[0] ? ' selected' : '') + '>' + esc(L(p[1])) + '</option>'; }).join('') + '</select></div>';
    h += '<div class="field"><label>' + L('ปีงบ') + '</label><select id="gFy" class="inp">' + [fyNow - 1, fyNow, fyNow + 1, fyNow + 2].map(function (y) {
      return '<option value="' + y + '"' + ((+per.fy || fyNow) === y ? ' selected' : '') + '>FY' + String(y).slice(2) + '</option>'; }).join('') + '</select></div>';
    h += '<div class="field"><label>' + L('เริ่ม (กำหนดเอง)') + '</label><input id="gFrom" type="date" class="inp" value="' + esc(per.from || '') + '"></div>';
    h += '<div class="field"><label>' + L('สิ้นสุด (กำหนดเอง)') + '</label><input id="gTo" type="date" class="inp" value="' + esc(per.to || '') + '"></div>';
    h += '<div class="field"><label>' + L('ความเป็นส่วนตัว') + '</label><select id="gPriv" class="inp"><option value="public">' + L('สาธารณะ') + '</option><option value="private"' +
      (cur.privacy === 'private' ? ' selected' : '') + '>' + L('ส่วนตัว (เฉพาะสมาชิก)') + '</option></select></div>';
    h += '<div class="field"><label>' + L('เป้าหมายแม่') + '</label><select id="gParent" class="inp"><option value="">' + L('ไม่มี') + '</option>' +
      S.visibleGoals().filter(function (x) { return x.id !== id && !bad[x.id]; }).map(function (x) {
        return '<option value="' + esc(x.id) + '"' + (cur.parent === x.id ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></div></div>';
    h += '<label class="opt-lbl">' + L('สมาชิก') + '</label><div class="g-mem">' + S.orgPeople().map(function (u) {
      return '<label><input type="checkbox" class="gMem" value="' + esc(u.id) + '"' + (cur.members.indexOf(u.id) >= 0 ? ' checked' : '') + '> ' + esc(u.name) + '</label>'; }).join('') + '</div>';
    h += '<div class="field"><label>' + L('คำอธิบาย') + '</label><textarea id="gDesc" class="inp" rows="3">' + esc(cur.desc) + '</textarea></div>';
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button><button class="btn btn-primary" data-act="goal-save"' +
      (g ? ' data-id="' + esc(g.id) + '"' : '') + '>' + (g ? L('บันทึก') : L('สร้างเป้าหมาย')) + '</button></div>';
    return h;
  }
  function readGoalForm() {
    var v = function (s) { var e = $modal.querySelector(s); return e ? e.value : ''; };
    var k = v('#gPerK') || 'fy';
    return {
      name: v('#gName').trim(), owner: v('#gOwner') || S.db.currentUserId, team: v('#gTeam') || null,
      period: { k: k, fy: +v('#gFy') || S.fyOf(), from: k === 'custom' ? v('#gFrom') || null : null, to: k === 'custom' ? v('#gTo') || null : null },
      privacy: v('#gPriv') === 'private' ? 'private' : 'public', parent: v('#gParent') || null, desc: v('#gDesc'),
      members: Array.prototype.map.call($modal.querySelectorAll('.gMem:checked'), function (c) { return c.value; })
    };
  }

  /* ---------- ตั้งค่าความคืบหน้า ---------- */
  function goalMetricHtml() {
    var e = state.gm, g = S.goal(e.id), m = e.m;
    var h = '<h2>' + L('ตั้งค่าความคืบหน้า') + '</h2><div class="flt-chips">';
    S.GOAL_SRCS.forEach(function (s) {
      h += '<button class="flt-chip' + (m.src === s[0] ? ' on' : '') + '" data-act="gm-src" data-v="' + s[0] + '">' + esc(L(s[1], { _ctx: 'goal' })) + '</button>';
    });
    h += '</div><div class="g-grid">';
    h += '<div class="field"><label>' + L('หน่วย') + '</label><select id="gmUnit" class="inp">' + [['percent', L('เปอร์เซ็นต์')], ['number', L('ตัวเลข')], ['currency', L('เงิน')]]
      .map(function (u) { return '<option value="' + u[0] + '"' + (m.unit === u[0] ? ' selected' : '') + '>' + esc(u[1]) + '</option>'; }).join('') + '</select></div>';
    if (m.unit !== 'percent') {
      h += '<div class="field"><label>' + L('ค่าเริ่มต้น') + '</label><input id="gmStart" type="number" step="any" class="inp" value="' + esc(m.start) + '"></div>';
      h += '<div class="field"><label>' + L('ค่าเป้าหมาย') + '</label><input id="gmTarget" type="number" step="any" class="inp" value="' + esc(m.target) + '"></div>';
      if (m.unit === 'currency') h += '<div class="field"><label>' + L('สกุลเงิน') + '</label><select id="gmCur" class="inp">' + S.CURRENCIES.map(function (c) {
        var code = c.id || c; return '<option value="' + esc(code) + '"' + (m.currency === code ? ' selected' : '') + '>' + esc(code) + '</option>'; }).join('') + '</select></div>';
    }
    if (m.src === 'manual') h += '<div class="field"><label>' + L('ค่าปัจจุบัน') + '</label><input id="gmCurrent" type="number" step="any" class="inp" value="' + esc(m.current) + '"></div>';
    h += '</div>';
    if (m.src === 'subgoals') {
      var kids = S.subGoals(e.id);
      h += '<div class="field"><label>' + L('วิธีรวม') + '</label><select id="gmAgg" class="inp"><option value="avg">' + L('ค่าเฉลี่ยของความคืบหน้า (ใส่น้ำหนักได้)') +
        '</option><option value="sum"' + (m.agg === 'sum' ? ' selected' : '') + '>' + L('รวมค่าของเป้าหมายย่อย (หน่วยตัวเลข/เงิน)') + '</option></select></div>';
      if (!kids.length) h += '<p class="prj-note">' + L('ยังไม่มีเป้าหมายย่อย') + '</p>';
      else {
        h += '<label class="opt-lbl">' + L('น้ำหนัก (%) — เว้นว่างทั้งหมด = เท่ากัน รวมต้องได้ 100') + '</label>';
        kids.forEach(function (c) {
          var w = m.weights && m.weights[c.id] != null ? m.weights[c.id] : '';
          h += '<div class="pff-row"><span class="grow"><b>' + esc(c.name) + '</b><em>' + Math.round(S.goalProgress(c.id).pct) + '%</em></span>' +
            '<input type="number" min="0" max="100" class="inp gm-w" data-g="' + esc(c.id) + '" value="' + esc(w) + '" style="width:80px"></div>';
        });
      }
    }
    if (m.src === 'projects') {
      h += '<div class="field"><label>' + L('นับจาก') + '</label><select id="gmBy" class="inp"><option value="tasks">' + L('งานที่เสร็จ') + '</option><option value="milestones"' +
        (m.projBy === 'milestones' ? ' selected' : '') + '>' + L('หมุดหมายที่เสร็จ') + '</option></select></div><div class="pf-pick pf-pick-sm">';
      S.visibleProjects().forEach(function (p) {
        var on = m.projects.indexOf(p.id) >= 0;
        h += '<label class="pf-pick-row' + (on ? ' on' : '') + '"><input type="checkbox" class="gm-p" value="' + esc(p.id) + '"' + (on ? ' checked' : '') + '>' +
          '<span class="hproj-ic" style="background:' + esc(p.color) + '22">' + esc(p.icon) + '</span><span class="grow"><b>' + esc(p.name) + '</b></span></label>';
      });
      h += '</div>';
    }
    if (m.src === 'tasks') {
      h += '<div class="flt-line"><input id="gmTq" class="inp" placeholder="' + esc(L('ค้นหางาน…')) + '" value="' + esc(e.q || '') + '">' +
        '<button class="btn btn-sm" data-act="gm-tsearch">' + L('ค้นหา') + '</button></div><div class="pf-pick pf-pick-sm">';
      var ids = m.tasks.slice();
      (e.q ? S.searchAdv({ q: e.q, limit: 20 }).map(function (x) { return x.task || x; }) : []).forEach(function (t) { if (t && t.id && ids.indexOf(t.id) < 0) ids.push(t.id); });
      ids.forEach(function (tid) {
        var t = S.task(tid);
        if (!t) return;
        var on = m.tasks.indexOf(tid) >= 0;
        h += '<button class="pf-pick-row' + (on ? ' on' : '') + '" data-act="gm-task" data-id="' + esc(tid) + '">' + (t.completed ? '✓' : '○') +
          '<span class="grow"><b>' + esc(t.name) + '</b></span>' + (on ? R.ICON.check : I('plus', 14)) + '</button>';
      });
      h += '</div>';
    }
    h += '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button><button class="btn btn-primary" data-act="gm-save">' + L('บันทึก') + '</button></div>';
    void g;
    return h;
  }
  /** อ่านค่าจากหน้าต่างกลับเข้า state.gm ก่อนวาดใหม่ */
  function readMetric() {
    var m = state.gm.m, q = function (s) { return $modal.querySelector(s); };
    if (q('#gmUnit')) m.unit = q('#gmUnit').value;
    if (q('#gmStart')) m.start = +q('#gmStart').value || 0;
    if (q('#gmTarget')) m.target = q('#gmTarget').value === '' ? 100 : +q('#gmTarget').value;
    if (q('#gmCur')) m.currency = q('#gmCur').value;
    if (q('#gmCurrent')) m.current = +q('#gmCurrent').value || 0;
    if (q('#gmAgg')) m.agg = q('#gmAgg').value;
    if (q('#gmBy')) m.projBy = q('#gmBy').value;
    if (q('#gmTq')) state.gm.q = q('#gmTq').value;
    var ws = $modal.querySelectorAll('.gm-w');
    if (ws.length) {
      var w = {}, any = false;
      Array.prototype.forEach.call(ws, function (i) { if (i.value !== '') { w[i.dataset.g] = +i.value; any = true; } });
      m.weights = any ? w : null;
    }
    var ps = $modal.querySelectorAll('.gm-p');
    if (ps.length) m.projects = Array.prototype.filter.call(ps, function (c) { return c.checked; }).map(function (c) { return c.value; });
  }

  function goalStateHtml(id, kind) {
    var list = kind === 'close' ? S.GOAL_OUTCOMES : S.GOAL_STATES, cur = state.gst;
    var h = '<h2>' + (kind === 'close' ? L('ปิดเป้าหมาย') : L('อัปเดตสถานะเป้าหมาย')) + '</h2><div class="flt-chips">';
    list.forEach(function (x) {
      h += '<button class="flt-chip' + (cur === x.id ? ' on' : '') + '" data-act="gst-pick" data-id="' + esc(id) + '" data-k="' + kind + '" data-v="' + x.id + '">' +
        '<i class="flt-dot" style="background:' + x.color + '"></i>' + esc(L(x.label)) + '</button>';
    });
    h += '</div><div class="field"><label>' + (kind === 'close' ? L('หมายเหตุ') : L('สรุปความคืบหน้า')) + '</label><textarea id="gstText" class="inp" rows="4">' +
      esc(state.gstText || '') + '</textarea></div>';
    return h + '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button><button class="btn btn-primary" data-act="gst-save" data-id="' +
      esc(id) + '" data-k="' + kind + '">' + (kind === 'close' ? L('ปิดเป้าหมาย') : L('โพสต์อัปเดต')) + '</button></div>';
  }
  function goalRelHtml(id) {
    var g = S.goal(id), q = state.grq || '';
    var h = '<h2>' + L('เชื่อมงานกับเป้าหมาย') + '</h2><input id="grq" class="inp" placeholder="' + esc(L('ค้นหาโปรเจกต์ พอร์ตโฟลิโอ หรืองาน…')) + '" value="' + esc(q) + '">' +
      '<div class="pf-pick" id="grList">' + goalRelList(id, q) + '</div>';
    void g;
    return h + '<div class="modal-acts"><button class="btn btn-primary" data-act="close-modal">' + L('เสร็จแล้ว', { _ctx: 'done' }) + '</button></div>';
  }
  function goalRelList(id, q) {
    var g = S.goal(id);
    return S.refSearch({ kinds: ['project', 'portfolio', 'task'] }, q).map(function (x) {
      var on = g.rel.indexOf(x.id) >= 0;
      return '<button class="pf-pick-row' + (on ? ' on' : '') + '" data-act="goal-rel" data-id="' + esc(id) + '" data-item="' + esc(x.id) + '" data-re="1">' +
        '<span class="grow"><b>' + esc(x.name) + '</b><em>' + esc(L(({ task: 'งาน', project: 'โปรเจกต์', portfolio: 'พอร์ตโฟลิโอ' })[x.kind])) + '</em></span>' +
        (on ? R.ICON.check : I('plus', 14)) + '</button>';
    }).join('') || '<p class="prj-note">' + L('พิมพ์เพื่อค้นหางาน') + '</p>';
  }
  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'grq' && state.grGoal) {
      state.grq = e.target.value;
      var l = document.getElementById('grList');
      if (l) l.innerHTML = goalRelList(state.grGoal, state.grq);
    }
  });

  act4a2 = function (act, el, e) {
    var id = el.dataset.id;
    switch (act) {
      case 'go-goal': if (e) e.stopPropagation(); closePops(); closeSidebar(); goGoal(id); return true;
      case 'go-goals':
        state.route = { type: 'goals', view: el.dataset.v || 'company' };
        clearSel(); renderAll();
        return true;
      case 'goal-tab': state.goalUi.gtab = el.dataset.v; renderViewBody(); return true;
      case 'goal-new':
        openModal(goalEditHtml(null, { parent: el.dataset.parent || null,
          team: el.dataset.team ? ((S.myTeams()[0] || {}).id || null) : null }), true);
        return true;
      case 'goal-edit': openModal(goalEditHtml(id), true); return true;
      case 'goal-save': {
        var f = readGoalForm();
        if (!f.name) { toast(L('ใส่ชื่อเป้าหมายก่อน')); return true; }
        if (f.period.k === 'custom' && (!f.period.from || !f.period.to || f.period.to < f.period.from)) { toast(L('ตั้งวันเริ่มและวันสิ้นสุดให้ถูกต้อง')); return true; }
        if (id) {
          var r = S.updateGoal(id, f);
          if (r === 'cycle') { toast(L('เลือกเป้าหมายแม่นี้ไม่ได้ เพราะจะวนกัน')); return true; }
          if (!r) { denyToast(); return true; }
          closeModal(); renderAll(); toast(L('บันทึกเป้าหมายแล้ว'), L('ย้อนกลับ'), 'undo');
        } else {
          var ng = S.createGoal(f);
          if (!ng) { denyToast(); return true; }
          closeModal(); goGoal(ng.id); toast(L('สร้างเป้าหมายแล้ว'), L('ย้อนกลับ'), 'undo');
        }
        return true;
      }
      case 'goal-value': {
        var gv = S.goal(id);
        askText(L('ค่าปัจจุบันของ “{t}”', { t: gv.name }), gv.metric.current, function (v) {
          if (v === null || v === '') return;
          if (S.setGoalValue(id, v)) { renderAll(); toast(L('อัปเดตค่าแล้ว'), L('ย้อนกลับ'), 'undo'); } else toast(L('ใส่ตัวเลขให้ถูกต้อง'));
        }, { type: 'number', note: gv.metric.unit === 'percent' ? L('เปอร์เซ็นต์ 0–100') : L('เป้าหมาย {t}', { t: S.goalValueText(gv, gv.metric.target) }) });
        return true;
      }
      case 'goal-metric':
        state.gm = { id: id, m: S.clone(S.goal(id).metric), q: '' };
        openModal(goalMetricHtml(), true);
        return true;
      case 'gm-src': readMetric(); state.gm.m.src = el.dataset.v; openModal(goalMetricHtml(), true); return true;
      case 'gm-tsearch': readMetric(); openModal(goalMetricHtml(), true); return true;
      case 'gm-task': {
        readMetric();
        var ts = state.gm.m.tasks, at = ts.indexOf(id);
        if (at >= 0) ts.splice(at, 1); else ts.push(id);
        openModal(goalMetricHtml(), true);
        return true;
      }
      case 'gm-save': {
        readMetric();
        var mm = state.gm.m;
        if (mm.src === 'subgoals' && mm.weights) {
          var tot = 0;
          Object.keys(mm.weights).forEach(function (k) { tot += +mm.weights[k] || 0; });
          if (Math.abs(tot - 100) > 0.01) { toast(L('น้ำหนักรวมต้องได้ 100 (ตอนนี้ {n})', { n: tot })); return true; }
        }
        if (mm.unit !== 'percent' && mm.target === mm.start) { toast(L('ค่าเป้าหมายต้องต่างจากค่าเริ่มต้น')); return true; }
        if (S.updateGoal(state.gm.id, { metric: mm })) { closeModal(); renderAll(); toast(L('บันทึกวิธีวัดความคืบหน้าแล้ว'), L('ย้อนกลับ'), 'undo'); }
        else denyToast();
        return true;
      }
      case 'goal-update':
      case 'goal-close':
        state.gst = act === 'goal-close' ? 'achieved' : ((S.goal(id).status || {}).state || 'on_track');
        state.gstText = '';
        openModal(goalStateHtml(id, act === 'goal-close' ? 'close' : 'update'));
        return true;
      case 'gst-pick': {
        var gt = $modal.querySelector('#gstText');
        state.gstText = gt ? gt.value : '';
        state.gst = el.dataset.v;
        openModal(goalStateHtml(id, el.dataset.k));
        return true;
      }
      case 'gst-save': {
        var txt = ($modal.querySelector('#gstText') || {}).value || '';
        var ok = el.dataset.k === 'close' ? S.closeGoal(id, state.gst, txt) : S.postGoalUpdate(id, state.gst, txt);
        if (ok) { closeModal(); renderAll(); toast(el.dataset.k === 'close' ? L('ปิดเป้าหมายแล้ว') : L('โพสต์อัปเดตสถานะแล้ว'), L('ย้อนกลับ'), 'undo'); }
        else denyToast();
        return true;
      }
      case 'goal-reopen': if (S.reopenGoal(id)) { renderAll(); toast(L('เปิดเป้าหมายอีกครั้งแล้ว'), L('ย้อนกลับ'), 'undo'); } return true;
      case 'goal-delete': {
        var gd = S.goal(id);
        askConfirm(L('ลบเป้าหมาย “{t}”?', { t: gd.name }), L('เป้าหมายย่อยจะย้ายไปอยู่ใต้เป้าหมายแม่ของมันแทน'), function () {
          if (S.deleteGoal(id)) { state.route = { type: 'goals', view: 'company' }; renderAll(); toast(L('ลบเป้าหมายแล้ว'), L('ย้อนกลับ'), 'undo'); }
          else denyToast();
        }, { ok: L('ลบเป้าหมาย') });
        return true;
      }
      case 'goal-rel-pick': state.grGoal = id; state.grq = ''; openModal(goalRelHtml(id)); return true;
      case 'goal-rel': {
        if (e) e.stopPropagation();
        var on = S.toggleGoalRel(id, el.dataset.item);
        if (on === null) { denyToast(); return true; }
        if (el.dataset.re) { var l2 = document.getElementById('grList'); if (l2) l2.innerHTML = goalRelList(id, state.grq || ''); }
        renderViewBody();
        return true;
      }
      case 'goal-comment': {
        var ce = $view.querySelector('.rte-msg[data-key="gc:' + id + '"]');
        var md = ce ? global.RichText.fromNode(ce) : '';
        if (!md.trim()) { toast(L('พิมพ์ข้อความก่อน')); return true; }
        if (S.addGoalComment(id, md)) { setDraft('gc:' + id, ''); if (ce) ce.innerHTML = ''; renderAll(); }
        return true;
      }
      case 'goal-cdel': if (S.deleteGoalComment(id, el.dataset.c)) { renderAll(); toast(L('ลบความเห็นแล้ว'), L('ย้อนกลับ'), 'undo'); } return true;
      case 'goal-fv': {
        var gf = (S.db.goalFields || []).filter(function (x) { return x.id === el.dataset.f; })[0], gg = S.goal(id);
        if (!gf || !gg) return true;
        var setF = function (v) { if (S.setGoalField(id, gf.id, v)) renderAll(); };
        if (gf.type === 'select') {
          askChoice(gf.name, '', gf.options.map(function (o) { return { label: o.name, primary: gg.fv[gf.id] === o.name, run: function () { setF(o.name); } }; })
            .concat([{ label: L('ล้างค่า'), run: function () { setF(null); } }]));
        } else askText(gf.name, gg.fv[gf.id] == null ? '' : gg.fv[gf.id], function (v) { setF(v === '' ? null : v); }, { type: gf.type === 'number' ? 'number' : 'text' });
        return true;
      }
      case 'goal-csv':
        downloadText(S.goalsCsv(), 'orbit-goals-' + S.today() + '.csv', 'text/csv;charset=utf-8');
        return true;
      case 'goal-png': {
        var sv = $view.querySelector('.gv-chart svg.chart') || $view.querySelector('.gv-chart svg');
        var gp = S.goal(id);
        if (sv && gp) global.Charts.toPng(sv, safeFileName(gp.name), { title: gp.name, onError: function () { toast(L('ส่งออกรูปไม่สำเร็จ')); } });
        return true;
      }
      case 'goal-mission':
        if (!S.isAdmin()) { denyToast(); return true; }
        askText(L('พันธกิจขององค์กร'), (S.db.settings || {}).mission || '', function (v) {
          if (v === null) return;
          if (S.setGoalSettings({ mission: v })) { renderAll(); toast(L('บันทึกพันธกิจแล้ว'), L('ย้อนกลับ'), 'undo'); }
        }, { note: L('แสดงบนสุดของแผนผังกลยุทธ์ แก้ได้เฉพาะผู้ดูแลระบบ') });
        return true;
      case 'smap-zoom': {
        var d = +el.dataset.d;
        if (!d) state.smap = { x: 0, y: 0, k: 1 };
        else state.smap.k = Math.max(0.3, Math.min(2.5, state.smap.k * (d > 0 ? 1.2 : 1 / 1.2)));
        applySmap();
        return true;
      }
    }
    return false;
  };
  change4a2 = function (act, el) {
    if (act === 'goal-fyf') { state.goalsUi.fy = el.value; renderViewBody(); return true; }
    if (act === 'goal-closed') { state.goalsUi.closed = el.checked; renderViewBody(); return true; }
    if (act === 'goal-remind') { S.updateGoal(el.dataset.id, { remind: el.checked }); return true; }
    if (act === 'goal-fy') {
      if (S.setGoalSettings({ fyStart: +el.value })) toast(L('ตั้งเดือนเริ่มปีงบแล้ว'), L('ย้อนกลับ'), 'undo');
      return true;
    }
    return false;
  };

  /* ---------- แผนผังกลยุทธ์: ลากเลื่อน / ซูม ---------- */
  function applySmap() {
    var g = $view.querySelector('.smap-g');
    if (g) g.setAttribute('transform', 'translate(' + state.smap.x + ',' + state.smap.y + ') scale(' + state.smap.k + ')');
  }
  function smapScale(svg) {
    var vb = svg.viewBox.baseVal, r = svg.getBoundingClientRect();
    return vb && vb.width && r.width ? vb.width / r.width : 1;
  }
  var smapDrag = null;
  document.addEventListener('mousedown', function (e) {
    var vp = e.target.closest && e.target.closest('.smap-vp');
    if (!vp || e.button !== 0) return;
    var svg = vp.querySelector('svg');
    smapDrag = { x: e.clientX, y: e.clientY, ox: state.smap.x, oy: state.smap.y, s: svg ? smapScale(svg) : 1, moved: false };
    vp.classList.add('grabbing');
  });
  document.addEventListener('mousemove', function (e) {
    if (!smapDrag) return;
    var dx = e.clientX - smapDrag.x, dy = e.clientY - smapDrag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) smapDrag.moved = true;
    state.smap.x = smapDrag.ox + dx * smapDrag.s;
    state.smap.y = smapDrag.oy + dy * smapDrag.s;
    applySmap();
  });
  document.addEventListener('mouseup', function () {
    if (!smapDrag) return;
    if (smapDrag.moved) lastDragEnd = Date.now();     // ลากแล้วไม่นับเป็นคลิกบนกล่อง
    smapDrag = null;
    var vp = $view.querySelector('.smap-vp');
    if (vp) vp.classList.remove('grabbing');
  });
  document.addEventListener('wheel', function (e) {
    var vp = e.target.closest && e.target.closest('.smap-vp');
    if (!vp) return;
    e.preventDefault();
    var svg = vp.querySelector('svg'), s = svg ? smapScale(svg) : 1, r = svg.getBoundingClientRect();
    var px = (e.clientX - r.left) * s, py = (e.clientY - r.top) * s;
    var k0 = state.smap.k, k1 = Math.max(0.3, Math.min(2.5, k0 * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    /* ซูมรอบตำแหน่งเมาส์ */
    state.smap.x = px - (px - state.smap.x) * k1 / k0;
    state.smap.y = py - (py - state.smap.y) * k1 / k0;
    state.smap.k = k1;
    applySmap();
  }, { passive: false });


  /* ---------- ด่านตรวจสิทธิ์ ----------
   *
   * ทุกคำสั่งในแอปวิ่งผ่านตัวจัดการคลิกตัวเดียว จึงกันได้ที่จุดเดียวจบ
   * ถ้าเพิ่มคำสั่งใหม่ที่แก้ข้อมูล ต้องมาลงทะเบียนในตารางนี้ด้วย
   * ไม่มีในตาราง = ใครก็ทำได้ (พวกเปิดดู เปลี่ยนมุมมอง ตัวกรอง ดาวน์โหลดสำรอง)
   */
  var NEEDS = (function () {
    var map = {};
    function put(cap, list) { list.forEach(function (a) { map[a] = cap; }); }

    put('manage', [
      'manage-members', 'add-user', 'do-add-user', 'pick-person', 'remove-user', 'pick-role', 'set-role',
      'toggle-lock',
      'disable-user', 'enable-user', 'handover', 'do-handover', 'ho-guests',
      'delete-project', 'reset', 'import', 'paste-backup', 'do-paste-import',
      /* การสำรองข้อมูลคือการดึงฐานข้อมูลทั้งก้อนออกไปเป็นไฟล์
       * ในนั้นมีทุกโปรเจกต์ รวมถึงโปรเจกต์ปิดที่คนกดไม่มีสิทธิ์เห็น และอีเมลของทุกคน
       * ถ้าไม่กั้น ระบบสิทธิ์รายโปรเจกต์ทั้งหมดข้ามได้ด้วยปุ่มเดียว */
      'export', 'copy-backup', 'copy-dump',
      /* จัดการองค์กร — รายชื่อทั้งองค์กรออกไปเป็นไฟล์ และการแก้หลายคนพร้อมกัน */
      'members-csv', 'restore-user', 'set-manager', 'fix-user-name', 'adm-mgr-pick',
      'adm-bulk-mgr', 'adm-bulk-role', 'adm-bulk-role-set', 'adm-bulk-team', 'adm-bulk-team-pick', 'perm-alert-revert', 'perm-alert-dismiss'
    ]);
    put('structure', [
      'new-project', 'create-project', 'dup-project', 'dup-project-go',
      'toggle-archive', 'update-status', 'save-status',
      'add-section', 'rename-section', 'sec-rename-inline', 'delete-section', 'move-section',
      'manage-fields', 'add-field', 'delete-field', 'create-field', 'rename-field', 'proj-use-prio',
      'drop-field', 'add-field-picker', 'pick-ftype', 'add-option', 'remove-option',
      'opt-color', 'set-opt-color',
      'auto-new', 'auto-tpl', 'auto-lib-use', 'auto-lib-save', 'auto-lib-del', 'auto-edit', 'auto-toggle', 'auto-dup', 'auto-del', 'ae-save',
      'pick-status', 'clear-status', 'toggle-view',
      'new-portfolio', 'pf-rename', 'pf-desc', 'pf-look', 'save-pf-look', 'pf-delete',
      'pf-add', 'pf-pick', 'pf-pick-multi', 'pf-remove', 'pfb-remove', 'pf-pick-status', 'pf-clear-status',
      'pf-toggle-project', 'add-to-portfolio',
      'manage-templates', 'delete-template', 'save-template', 'use-template',
      'save-view', 'reset-cols',
      'g-set-baseline', 'g-clear-baseline',
      'save-project-details', 'set-depmode', 'set-depscope', 'set-workdays',
      'project-look', 'save-project-look', 'import-csv', 'import-asana',
      'field-format', 'do-field-format'
    ]);
    put('write', [
      'delete-task', 'dup-task', 'bulk-complete', 'bulk-reopen', 'bulk-due',
      'bulk-delete', 'add-home', 'do-add-home', 'unhome', 'undo',
      /* งานใหม่ที่เกิดจากงานเดิม — สำเนา งานติดตามผล และสำเนาที่มอบให้หลายคน */
      'do-dup', 'followup', 'do-followup', 'assign-copies', 'do-assign-copies',
      'merge-task', 'do-merge', 'make-subtask', 'do-make-subtask', 'promote-task',
      /* ถังขยะ — store ตรวจซ้ำว่าเป็นของที่ตัวเองลบ (ผู้ดูแลกู้ได้ทุกอย่าง) */
      'trash-restore', 'trash-purge'
    ]);
    put('create', ['quick-add', 'inline-add', 'inline-add-top', 'g-sec-add']);
    put('self', ['g-autosched']);
    put('write:task', [
      'toggle', 'g-sched',
      'edit-title', 'edit-notes', 'edit-due', 'edit-duetime', 'edit-starttime',
      'edit-type', 'toggle-milestone', 'edit-recur', 'edit-recur-n', 'recur-day', 'stop-recur', 'fit-parent-dates',
      'edit-field', 'edit-dep-type',
      'pick-assignee', 'set-assignee', 'pick-priority', 'set-priority', 'set-approval',
      'add-dependency', 'do-add-dependency', 'remove-dependency', 'g-dep-pop', 'g-dep-type',
      'add-attachment', 'remove-attachment',
      'add-tag', 'task-tags', 'sub-edit', 'pick-tag',   // M2 รอบสอง — เลือกแท็กแก้งาน (เดิมอยู่ระดับแสดงความเห็น)
      'edit-cell', 'dp-open', 'cell-set-assignee', 'cell-set-option', 'cell-toggle-option',
      'dw-field-multi', 'dw-clear-dates', 'card-rename'
    ]);
    put('comment', [
      'send-comment', 'toggle-follow',
      'toggle-like', 'react', 'react-menu',
      'pick-file', 'att-file', 'sub-dates', 'sub-assign', 'set-sub-assignee',
      /* ความเห็นแบบเธรด — แก้และลบได้เฉพาะของตัวเอง ตรวจซ้ำที่ store อีกชั้น */
      'send-reply', 'comment-reply', 'comment-edit', 'comment-save', 'comment-delete', 'comment-pin'
    ]);
    /* 2a — งานใหม่จากงานของฉัน / ปฏิทิน เป็นงานส่วนตัวของคนสร้าง */
    put('create', ['mt-add', 'mt-add-top', 'mt-col-add', 'mt-new-due', 'calx-add']);
    put('write', ['notif-followup']);
    put('write:task', ['make-public', 'do-make-public']);
    /* Sprint 1B — ส่งขออนุมัติใหม่หลังถูกขอแก้ (store ตรวจว่าเป็นคนขอหรือแก้งานได้ และไม่ใช่ผู้อนุมัติเอง)
     * ตัดสินอนุมัติเป็นหน้าที่ของผู้อนุมัติ ไม่ใช่สิทธิ์แก้งาน — ผู้อนุมัติที่มีสิทธิ์แค่แสดงความเห็นในโปรเจกต์
     * ก็ต้องกดได้ ไม่งั้นงานค้างตลอดไป จึงให้ canApprove ใน store เป็นคนตัดสินคนเดียว */
    put('write', ['approval-resubmit']);
    put('self', ['set-approval']);
    /* ของส่วนตัว — เซกชันงานของฉัน มุมมองที่จำไว้ หน้าแรก สมุดโน้ต บุ๊กมาร์ก อ่านแล้ว ห้ามรบกวน
     * การแจ้งเตือนรายโปรเจกต์ แก้ได้ทุกคนที่บัญชียังใช้งานได้ (รวมบทบาทดูอย่างเดียว)
     * เพราะไม่ได้แตะงานหรือโปรเจกต์ของใคร */
    put('self', [
      'mt-sec-add', 'mt-sec-rename', 'mt-sec-move', 'mt-sec-delete', 'mt-mode', 'mt-set',
      'mt-filter-clear', 'mt-sort-clear', 'calx-mode',
      'home-edit', 'home-exec', 'home-w-add', 'home-w-remove', 'home-w-move', 'home-w-size', 'home-w-reset', 'notepad',
      'open-notif', 'notif-bookmark', 'notif-read', 'archive-notif', 'unarchive-notif',
      'inbox-read-all', 'inbox-archive-all', 'inbox-sort-set', 'inbox-dense',
      'dnd-set', 'dnd-off', 'dnd-sched', 'dnd-from', 'dnd-to', 'proj-notify'
    ]);
    /* 2b — แท็บมุมมองที่บันทึกไว้เป็นของทั้งโปรเจกต์ (แก้ได้เฉพาะคนที่แก้โครงสร้างได้)
     * ส่วนตัวกรอง เรียง จัดกลุ่ม คอลัมน์ การ์ด และปฏิทินเป็นมุมมองของแต่ละคน จำลง db.personal */
    put('structure', ['sv-update', 'sv-save-base', 'tab-default',
      'tab-add', 'tab-embed-save', 'tab-rename', 'tab-dup', 'tab-move', 'tab-del',
      'dup-section', 'do-dup-section']);
    put('write', ['carry-over', 'slip-overdue', 'pg-move', 'set-next-meeting', 'new-meeting-page', 'carry-open', 'carry-open-go']);
    put('structure', ['required-fields', 'save-required-fields', 'stale-days']);
    put('manage', ['fix-user-name', 'set-manager']);        // Sprint 4 — เฉพาะผู้ดูแลระบบ        // Sprint 4
    put('manage', ['set-org-lang', 'set-org-privacy']);       // Sprint 3 — เฉพาะผู้ดูแลระบบ        // Sprint 3 — ย้ายงานระหว่างเซกชัน = แก้งาน ไม่ใช่แก้โครงสร้าง
    put('write:task', ['set-cover', 'clear-cover', 'cell-set-priority']);
    put('create', ['tb-add-type']);
    put('self', [
      'flt-add', 'flt-del', 'flt-opt', 'flt-me', 'flt-week', 'flt-clear', 'flt-field', 'flt-op', 'flt-val', 'flt-val2',
      'srt-add', 'srt-del', 'srt-dir', 'srt-key', 'tb-flt-status', 'tb-flt-due', 'tb-sort-set', 'tb-group-set', 'tb-group-reset', 'tb-swim-add', 'tb-swim-off', 'srt-dirsel', 'sort-col', 'clear-sort', 'f-completed', 'f-showempty', 'reset-view',
      'lcol-toggle', 'lcol-move', 'foot-set', 'sec-collapse', 'sec-collapse-all', 'sec-expand-all',
      'bcol-toggle', 'bcol-all', 'bcard', 'bsize', 'b-group', 'b-swim',
      'cal-weekends', 'cal-colorby', 'sv-discard'
    ]);
    /* 2c — แก้หลายงาน (เดิม bulk-assignee/bulk-priority ไม่ได้ลงทะเบียน ใครก็เปลี่ยนได้) */
    put('write', [
      'bulk-assignee', 'bulk-priority', 'bulk-more', 'bulk-section', 'bulk-section-pick',
      'bulk-project', 'do-bulk-project', 'bulk-field', 'do-bulk-field', 'bulk-followers', 'do-bulk-followers',
      'bulk-tag', 'bulk-type', 'bulk-dep', 'do-bulk-dep', 'bulk-merge', 'do-bulk-merge'
    ]);
    /* ฟิลด์ คลังฟิลด์ แท็กทั้งองค์กร บทบาท แปลงเป็นโปรเจกต์ นำเข้า = แก้โครงสร้าง */
    put('structure', [
      'create-field', 'field-edit', 'do-field-edit', 'field-promote', 'field-lib-use', 'field-lib-pick',
      'lib-new', 'lib-delete', 'tag-rename', 'tag-delete', 'project-roles', 'do-roles', 'to-project',
      'do-csv-import'
    ]);
    /* การค้นหาที่บันทึกไว้เป็นของตัวเอง ขอสิทธิ์/ตอบคำขอ (store ตรวจว่าเป็นเจ้าของหรือผู้ดูแลโปรเจกต์) */
    put('self', ['ss-save', 'ss-update', 'ss-rename', 'ss-delete', 'request-access', 'access-grant', 'access-deny']);
    /* 3a — สร้าง/แก้อัตโนมัติ = แก้โครงสร้าง (อยู่ในตารางด้านบน) ส่วนการกดรันอัตโนมัติแบบ "กดรันเอง"
     * ใครที่เห็นงานก็กดได้ รวมบทบาทดูอย่างเดียว — เป็นปุ่มที่คนแก้โปรเจกต์ตั้งไว้ให้ store ตรวจว่าเห็นงาน
     * อัตโนมัติของงานของฉันเป็นของตัวเอง ย้ายคอลัมน์จากแผงงานต้องแก้งานได้ */
    put('self', ['auto-run', 'auto-run-pick', 'auto-bulk', 'mt-auto-add', 'mt-auto-toggle', 'mt-auto-del']);
    put('write:task', ['dw-sec-pick']);
    /* 3b — ฟอร์ม ชนิดงาน เทมเพลต และรายงานสถานะ
     * สร้าง/แก้ = แก้โครงสร้าง (store ตรวจซ้ำว่าแก้โปรเจกต์นั้นได้) ส่งฟอร์ม = ทุกคนที่บัญชียังใช้งานได้
     * ใช้เทมเพลตโปรเจกต์/แชร์/ลบเทมเพลตตรวจที่ store (can('structure') / ptCanEdit) จึงไม่ผูกกับโปรเจกต์ที่เปิดอยู่
     * ใช้เทมเพลตงาน = เพิ่มงาน (ตรวจสิทธิ์แก้โปรเจกต์ในตัวจัดการอีกชั้น) */
    put('structure', ['fm-new', 'fm-edit', 'fm-toggle', 'fm-dup', 'fm-del', 'fe-save',
      'ty-new', 'ty-edit', 'ty-del', 'te-save', 'ty-default', 'pt-save', 'do-pt-save',
      'sb-remind', 'sb-tpl-save', 'tt-edit', 'tte-save', 'do-tt-save']);
    put('write:task', ['cell-status', 'set-cstatus', 'edit-cstatus']);
    put('create', ['use-template', 'tt-pick']);
    put('self', ['ff-submit', 'pt-use', 'pt-share', 'pt-org', 'pt-acc', 'pt-acc-add', 'pt-rename', 'pt-del', 'sb-tpl-del']);
    /* 3c — ภาพรวม (ทรัพยากร บรีฟ = แก้โครงสร้าง store ตรวจสิทธิ์แก้โปรเจกต์ซ้ำ) หมุดหมาย แดชบอร์ด ประกาศ เส้นทางวิกฤต
     * ms-show (แผงหมุดหมายแสดงอะไร) เก็บที่โปรเจกต์แต่ไม่ใช่ข้อมูลงาน จึงให้ทุกคนที่แก้โปรเจกต์ได้ */
    put('structure', ['kr-link', 'kr-file', 'kr-file-pick', 'kr-move', 'kr-del', 'brief-save', 'ms-show',
      'dash-add', 'dash-edit', 'dash-save', 'dash-del', 'dash-dup', 'dash-move', 'dash-size', 'dash-reset']);
    put('create', ['ms-add']);
    put('comment', ['msg-reply', 'msg-reply-del', 'msg-join', 'msg-file', 'msg-file-pick', 'msg-file-del', 'post-message']);
    put('self', ['crit-toggle']);
    /* Sprint 2B — เลื่อนเตือน ติดตามโปรเจกต์/พอร์ตโฟลิโอ เป็นของส่วนตัว
     * ตัดสินอนุมัติจากกล่องแจ้งเตือน/หน้าแรก ใช้กติกาเดียวกับ set-approval (store.canApprove ตัดสินคนเดียว) */
    put('self', ['notif-snooze', 'notif-snooze-set', 'notif-unsnooze', 'follow-toggle', 'apv-set']);
    put('write', ['bulk-chain']);
    /* 3c ส่วนที่ 2 — หน้าเอกสาร (store ตรวจสิทธิ์ของหน้า: หน้าของโปรเจกต์ = แก้โปรเจกต์ได้ หน้าเดี่ยว = เจ้าของ/ทุกคน)
     * เวลา: ประมาณ = แก้งานได้ บันทึกเวลา/จับเวลา = แสดงความเห็นได้ ตรวจรูป/อ้างอิง = แก้งานได้ */
    put('self', ['pg-new', 'pg-new-go', 'pg-del', 'pg-private', 'pg-restore', 'pg-comment', 'pg-reply', 'pg-resolve', 'pg-cdel', 'pg-title',
      'timer-stop', 'timer-discard']);
    put('create', ['pg-task', 'pg-task-go']);       // Sprint 1C — pg-task-go = ยืนยันสร้างหลายงาน
    put('write:task', ['tt-est', 'proof-pin', 'proof-unpin', 'ref-toggle']);
    put('comment', ['tt-add', 'tt-save', 'tt-del', 'timer-start']);
    /* 4a — ทีม: สร้าง/แชร์โปรเจกต์ให้ทีม = แก้โครงสร้าง; จัดการทีม (สมาชิก ความเป็นส่วนตัว ลบ ปักหมุด ทรัพยากร)
     * store ตรวจซ้ำว่าเป็นผู้ดูแลทีม/ผู้ดูแลระบบ/สมาชิก ส่วนเข้าร่วม/ออก/ขอเข้าร่วมเป็นเรื่องของตัวเอง
     * พอร์ตโฟลิโอ: ซ้อน ฟิลด์ ค่าในฟิลด์ แท็บมุมมอง โปรเจกต์ใหม่ อัปเดตสถานะ = แก้โครงสร้าง
     * ตัวกรอง/เรียง/จัดกลุ่ม/คอลัมน์ของพอร์ตโฟลิโอเป็นมุมมองของแต่ละคน */
    put('structure', ['team-new', 'team-share-set', 'pf-nest', 'pf-unnest', 'pf-newproj',
      'pfv-save', 'pfv-update', 'pfv-rename', 'pfv-default', 'pfv-delete', 'pff-new', 'pff-edit', 'pff-save', 'pff-del',
      'pff-cell', 'pf-update', 'pf-update-post', 'pf-update-fill']);
    put('self', ['team-save', 'team-edit', 'team-join', 'team-privacy-set', 'team-delete', 'team-add-member', 'team-add-pick',
      'team-role', 'team-remove', 'team-req-ok', 'team-req-no', 'team-pin', 'team-pin-pick', 'team-res-add', 'team-res-del',
      'pfq-add', 'pfq-del', 'pfq-opt', 'pfq-field', 'pfq-op', 'pfq-val', 'pfq-val2', 'pfs-add', 'pfs-del', 'pfs-dir', 'pfs-key',
      'pfg-set', 'pfc-toggle', 'pfv-discard']);
    /* 4a ส่วนที่ 2 — เป้าหมาย: สร้าง = ต้องเขียนได้ แก้/ปิด/อัปเดต/งานที่เกี่ยวข้อง store ตรวจว่าเป็นเจ้าของ สมาชิก
     * ผู้ดูแลทีมของเป้าหมายทีม หรือผู้ดูแลระบบ · ความเห็น = แสดงความเห็นได้
     * ปีงบ พันธกิจ ฟิลด์ของเป้าหมาย = ผู้ดูแลระบบเท่านั้น */
    put('create', ['goal-new']);
    put('self', ['goal-save', 'goal-edit', 'goal-value', 'goal-metric', 'gm-save', 'goal-update', 'goal-close', 'gst-save',
      'goal-reopen', 'goal-delete', 'goal-rel', 'goal-rel-pick', 'goal-fv', 'goal-remind', 'goal-cdel']);
    put('comment', ['goal-comment']);
    put('manage', ['goal-mission', 'goal-fy']);
    /* หน้าต่าง "ใครเข้าถึงโปรเจกต์นี้ได้" — เดิมอยู่ใน manage (ผู้ดูแลระบบเท่านั้น) ทั้งที่หน้าต่างโชว์ปุ่มให้
     * ผู้ดูแลโปรเจกต์ด้วย กดแล้วโดนปฏิเสธ ตอนนี้ใช้ S.canAddMembers ตัวเดียวกับหน้าต่าง ตัวเลือก
     * "เพิ่มเป็นสมาชิก" ตอนมอบงานให้คนนอก และชั้นข้อมูล (ผู้ดูแลระบบ หรือผู้ดูแลโปรเจกต์ที่ไม่ได้ล็อก)
     * ล็อกรายชื่อยังเป็นของผู้ดูแลระบบ (manage) ตามคำอธิบายของปุ่มล็อก */
    put('members', ['set-visibility', 'pick-access', 'set-access', 'drop-member', 'share-invite']);
    /* adm-share A — หน้าต่างแชร์: เลือกคน/ระดับเป็นแค่ร่างบนจอ · แชร์ให้ทีม = แก้โครงสร้าง (store ตรวจซ้ำ) */
    put('self', ['share-pick', 'share-unpick', 'share-level']);
    put('manage', ['org-domains-save', 'set-create-policy']);      // adm-share D+E — store ตรวจซ้ำ (adminOnly)
    put('manage', ['set-embed-any']);                               // L4 — แท็บลิงก์เว็บนอกรายการ (store ตรวจซ้ำ)
    put('structure', ['share-team-add', 'share-team-drop']);
    /* งานย่อยในแผงงาน — เดิมเป็น comment คนที่แสดงความเห็นได้จึงตั้งวัน/มอบงานย่อยได้ทั้งที่แก้งานไม่ได้
     * ปุ่มที่เปิดเมนู (sub-dates/sub-assign) ซ่อนในแผงงานแล้ว ตัวที่มอบงานย่อยต้องแก้งานย่อยนั้นได้ */
    put('write:task', ['set-sub-assignee']);
    /* ลบงาน — เดิมเป็น write (ตรวจแค่บทบาทองค์กร) คนที่แสดงความเห็นได้ในโปรเจกต์ปิดจึงลบงานจากเมนูงานได้จริง
     * ต้องแก้งานชิ้นนั้นได้ (data-id = รหัสงาน) store ตรวจซ้ำอีกชั้น */
    put('write:task', ['delete-task']);
    /* หัวแผงแบบ Asana — ผู้ร่วมงาน (= ผู้ติดตาม) อยู่ระดับแสดงความเห็นได้ (เหมือนปุ่มผู้ติดตามเดิมในเนื้อแผง)
     * แนบไฟล์ในความเห็นก็อยู่ระดับแสดงความเห็นได้ (แบบ Asana) ต่างจากปุ่ม "+ เพิ่ม" ในส่วนไฟล์แนบที่ต้องแก้งานได้
     * store ตรวจซ้ำใน addComment/addCommentWithFiles */
    put('comment', ['collab-add', 'collab-do-add', 'collab-remove', 'collab-follow', 'cf-pick', 'cf-remove']);
    put('write:task', ['est-open']);       // เวลาประมาณจากเมนู ⋯ (เดิม tt-est ในส่วนเวลา)
    return map;
  })();

  /** งานที่คำสั่งนี้กำลังจะแก้ ใช้ตรวจสิทธิ์ของโปรเจกต์ที่งานชิ้นนั้นอยู่ */
  function actTaskId(el) {
    var d = el.dataset.id;
    if (d && d.indexOf('t_') === 0) return d;
    return state.openTaskId || null;
  }

  /** บอกเหตุผลที่ถูกปฏิเสธให้ตรงจุด ไม่งั้นผู้ใช้ไปแก้ผิดที่
   *  ติดที่สิทธิ์โปรเจกต์กับติดที่บทบาทองค์กร แก้คนละที่กัน */
  function denyToast() {
    if (state.route.type === "project") {
      var acc = S.projectAccess(state.route.id);
      if (acc && !S.canInProject(state.route.id, "edit")) {
        toast(L("สิทธิ์ของคุณในโปรเจกต์นี้คือ “{acc}” จึงทำสิ่งนี้ไม่ได้",
          { acc: L(projectAccessLabel(acc)) }));
        return;
      }
    }
    toast(L("บทบาทของคุณคือ “{role}” จึงทำสิ่งนี้ไม่ได้",
      { role: R.roleLabel(S.role()) }));
  }

  function projectAccessLabel(id) {
    var a = S.PROJECT_ACCESS.filter(function (x) { return x.id === id; })[0];
    return a ? a.label : id;
  }

  /* Sprint 1B — ชั้นข้อมูลปฏิเสธเองได้แล้ว (ด่านสร้างงาน การอนุมัติ) ทางที่ไม่ผ่านตัวจัดการคลิก
   * เช่นกด Enter ในช่องเพิ่มงานหรือวางหลายบรรทัด ก็ได้ข้อความบอกเหตุผลเหมือนกัน
   * จำเวลาไว้ ข้อความ "ทำไม่ได้เพราะ…" อื่นที่ตามมาทันทีจะได้ไม่ทับเหตุผลจริง */
  var deniedAt = 0;
  function justDenied() { return Date.now() - deniedAt < 400; }
  S.onDeny(function (why) {
    deniedAt = Date.now();
    if (typeof why === 'string' && why.indexOf('required:') === 0) {      // Sprint 4 — ฟิลด์ที่ต้องกรอกก่อนทำเสร็จยังว่าง
      toast(L('กรอกให้ครบก่อนทำเสร็จ: {f}', { f: why.slice(9) }));
      /* UX ธ.ค. ข้อ 8 — งานที่เพิ่งกดเสร็จ (ชิ้นเดียว) เปิดแผงแล้วชี้ช่องที่ขาดให้เลย */
      var rt = state.doneTry;
      if (rt && Date.now() - rt.at < 1500) { state.doneTry = null; showReqMiss(rt.id); }
      return;
    }
    if (why === 'approval') {
      toast(L('งานขออนุมัติต้องให้ผู้อนุมัติตัดสิน — กดอนุมัติหรือปฏิเสธแล้วงานจะปิดให้เอง'));
      return;
    }
    /* adm-share E — ผู้ดูแลระบบจำกัดการสร้างไว้ */
    if (why === 'create-project' || why === 'create-team') {
      toast(why === 'create-team' ? L('ผู้ดูแลระบบตั้งให้เฉพาะผู้ดูแลระบบสร้างทีมได้') : L('ผู้ดูแลระบบตั้งให้เฉพาะผู้ดูแลระบบสร้างโปรเจกต์ได้'));
      return;
    }
    /* บทบาทเขียนได้อยู่แล้ว แต่ติดสิทธิ์ของโปรเจกต์/งาน — บอกให้ตรงจุด ไม่ใช่โทษบทบาท */
    if (state.route.type !== 'project' && S.can('write')) {
      toast(L('คุณไม่มีสิทธิ์แก้ไขในโปรเจกต์หรืองานนี้'));
      return;
    }
    denyToast();
  });

  /* Pre-pilot B — คำสั่งแก้โครงสร้างโปรเจกต์ ทำได้เฉพาะเจ้าของ/ผู้ดูแลโปรเจกต์/ผู้ดูแลระบบ (สมาชิกทั่วไปยังเพิ่ม/เปลี่ยนชื่อเซกชันได้) */
  var PSTRUCT = {};
  ['toggle-archive', 'manage-fields', 'add-field', 'delete-field', 'create-field', 'rename-field', 'proj-use-prio', 'drop-field',
    'add-field-picker', 'pick-ftype', 'auto-new', 'auto-tpl', 'auto-lib-use', 'auto-lib-save', 'auto-lib-del', 'auto-edit', 'auto-toggle', 'auto-dup', 'auto-del', 'ae-save',
    'save-project-details', 'set-depmode', 'set-depscope', 'set-workdays', 'import-csv', 'import-asana', 'field-format', 'do-field-format',
    'required-fields', 'save-required-fields', 'stale-days', 'project-settings', 'auto-open', 'types-open',
    /* M2 รอบสอง — ชื่อ สี ไอคอนของโปรเจกต์ store ตรวจด้วย canStructureProject แล้ว (updateProject) */
    'project-look', 'save-project-look'
  ].forEach(function (a) { PSTRUCT[a] = true; });

  /** ผ่านสิทธิ์ไหม ถ้าไม่ผ่านจะเตือนให้ผู้ใช้รู้ว่าทำไม ไม่เงียบหาย */
  function allowed(act, el) {
    var need = NEEDS[act];
    /* Portfolios 2 — แอดมินล็อกการปรับแต่งพอร์ตโฟลิโอ */
    if (/^(pf-(rename|desc|look|delete|archive|restore|tpls|tpl-save|nest|unnest|remove|add|pick|pick-multi)|save-pf-look|pfb-remove|pff-(new|edit|save|del|manage)|pfv-(save|update|rename|default|delete))$/.test(act) && !S.pfCan()) {
      denyToast(); return false;
    }
    if (PSTRUCT[act]) {
      var psPid = state.route.type === "project" ? state.route.id : el.dataset.id;
      if (psPid && psPid !== '@me' && S.project(psPid) && !S.canStructureProject(psPid)) { denyToast(); return false; }
    }
    if (!need) return true;
    var ok;
    if (need === "write:task") ok = S.can("write", actTaskId(el));
    /* Sprint 1B — สร้างงานในหน้าโปรเจกต์ = สร้างงานในโปรเจกต์นั้น ต้องแก้โปรเจกต์ได้ด้วย
     * (เดิมตรวจแค่บทบาทองค์กร คนที่แสดงความเห็นได้จึงเปิดช่อง + เพิ่มงานได้) */
    else if (need === "create") {
      var cPid = el.dataset.project || (state.route.type === "project" ? state.route.id : null);
      ok = cPid ? S.canCreateTask(cPid) : S.can("write");
    }
    else if (need === "self") ok = S.isActive();
    else if (need === "members") {
      ok = S.canAddMembers(el.dataset.id || (state.route.type === "project" ? state.route.id : null));
    }
    /* adm-share E — ใครสร้างโปรเจกต์/ทีมได้ ตามที่ผู้ดูแลระบบตั้ง (ทุกทาง: ปุ่ม + หน้าแรก คัดลอก เทมเพลต แปลงงาน) */
    else if (act === 'new-project' || act === 'create-project' || act === 'dup-project' || act === 'dup-project-go' ||
             act === 'to-project' || act === 'pf-newproj' || act === 'pt-use') {
      ok = S.canCreateProject();
      if (!ok && S.can('structure')) { toast(L('ผู้ดูแลระบบตั้งให้เฉพาะผู้ดูแลระบบสร้างโปรเจกต์ได้')); return false; }
    }
    else if (act === 'team-new') {
      ok = S.canCreateTeam();
      if (!ok && S.can('structure')) { toast(L('ผู้ดูแลระบบตั้งให้เฉพาะผู้ดูแลระบบสร้างทีมได้')); return false; }
    }   // Sprint 3 — โปรเจกต์ใหม่ไม่เกี่ยวกับสิทธิ์ในโปรเจกต์ที่เปิดอยู่ (เดิมคนดูอย่างเดียวในโปรเจกต์หนึ่งสร้างโปรเจกต์ใหม่ไม่ได้)
    else if (need === "structure") {
      /* การแก้โครงสร้างเกิดขึ้นในบริบทของโปรเจกต์ที่เปิดอยู่
       * จึงต้องผ่านสิทธิ์ของโปรเจกต์นั้นด้วย ไม่ใช่แค่บทบาทระดับองค์กร */
      ok = S.can("structure") &&
           (state.route.type !== "project" || S.canInProject(state.route.id, "edit"));
    }
    else ok = S.can(need);
    /* 2c — แก้หลายงาน: ทุกงานที่เลือกต้องแก้ได้ (เดิมตรวจแค่บทบาท งานในโปรเจกต์ที่ดูได้อย่างเดียวก็ถูกแก้ได้) */
    if (ok && /^(do-)?bulk-/.test(act) && act !== 'bulk-clear' && act !== 'bulk-links') {
      ok = selectedIds().every(function (tid) { return S.can('write', tid); });
    }
    if (!ok) denyToast();
    return ok;
  }

  // ใช้เวลาแทนธงบูลีน เพราะบางครั้งเบราว์เซอร์ไม่ยิง click ตามหลัง mouseup
  // (เช่นปล่อยเมาส์นอกตัวแท่ง) ธงจะค้างแล้วไปกลืนคลิกครั้งถัดไป
  var lastDragEnd = 0;

  /* Sprint 1A — คลิกนอกแผงงาน = ปิดแผง "และ" ทำสิ่งที่คลิกด้วย
   * เดิมฉากหลังรับคลิกแรกไว้ปิดแผงอย่างเดียว (กดอวาตาร์ เมนู รายการถัดไปในกล่องแจ้งเตือน แล้วไม่เกิดอะไร)
   * ตอนนี้ฉากหลังปล่อยคลิกทะลุ (CSS) ตรงนี้จำไว้ว่าคลิกมาจากนอกแผง แล้วปิดแผงหลังคำสั่งของคลิกนั้นทำงานเสร็จ
   * ถ้าคลิกนั้นเปิดงานอื่น (แถวงาน รายการในกล่องแจ้งเตือน) openTask จะล้างธงนี้ แผงแค่สลับไปงานใหม่ ไม่ปิด
   * ไม่นับ: กล่องแจ้งเตือน (ปุ่มย้อนกลับ) หน้าต่าง/เมนูลอยที่เปิดจากในแผง รายการ @ และการลากเลือกข้อความที่เริ่มในแผง */
  var outsideClose = null, downInDrawer = false;
  document.addEventListener('pointerdown', function (e) {
    downInDrawer = !!(e.target && e.target.closest && e.target.closest('#drawer'));
  }, true);
  document.addEventListener('click', function (e) {
    if (!state.openTaskId || !$drawer.classList.contains('open')) return;
    var t = e.target;
    if (!t || !t.closest || downInDrawer || $drawer.contains(t)) return;
    if (Date.now() - lastDragEnd < 250) return;
    if (t.closest('#toast, #modalBackdrop, .pop, .rte-mention, #optPanel, #optBackdrop, #gate, #appTabs')) return;   // แถบแท็บ: สลับแท็บเปลี่ยน hash เอง (ปิดแผงซ้อนจะเขียนหน้าเก่าทับ)
    if (!document.body.contains(t)) return;          // ปุ่มในเมนูที่เพิ่งถูกลบไป ไม่ใช่คลิกนอกแผง
    var was = outsideClose = state.openTaskId;
    setTimeout(function () {
      if (outsideClose === was && state.openTaskId === was) closeDrawer();
      outsideClose = null;
    }, 0);
  }, true);

  document.addEventListener('click', function (e) {
    if (Date.now() - lastDragEnd < 250) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    var el = e.target.closest ? e.target.closest('[data-act]') : null;

    if (!el || ['pick-assignee', 'pick-priority',
         'add-field-picker', 'field-menu', 'opt-color', 'edit-cell', 'dp-open', 'dp-field',
         'project-menu', 'status-menu', 'g-zoom-menu', 'g-views-menu', 'pf-menu', 'pf-status',
         'view-menu', 'toggle-view', 'tab-add', 'add-menu', 'react-menu', 'g-filter', 'g-sort', 'g-group',
         'add-tag', 'tag-search', 'sub-dates', 'sub-assign',
         'comment-menu', 'dw-field-multi',
         'mt-filter', 'mt-sort', 'mt-group', 'inbox-filter', 'inbox-sort', 'dnd-menu', 'notif-snooze',
         'sec-menu', 'foot-menu', 'tab-menu', 'col-menu', 'bulk-more', 'bulk-section', 'cell-status',
         'collab-open', 'collab-add', 'task-share', 'task-menu'].indexOf(el.dataset.act) < 0) {
      if (!e.target.closest || !e.target.closest('.pop')) closePops();
    }

    if ($scrim && e.target === $scrim) { closeSidebar(); return; }
    if (e.target === $mdBack) { if (!psGuardClose()) closeModal(); return; }     // Sprint 1C — ถามก่อนทิ้งร่างตั้งค่าโปรเจกต์
    if (e.target === $dwBack) { closeDrawer(); return; }
    if (e.target === $optBack) { closeOpts(); return; }
    if (!el) return;
    /* ปุ่มหลักของหน้าต่างที่มีช่องวันที่ซึ่งเพิ่งถูกปฏิเสธปี (ดู dgSettle) — ยังไม่บันทึกจนกว่าจะแก้ */
    if (el.classList && el.classList.contains('btn-primary') && $modal.contains(el) && dgBlocked($modal)) return;

    var act = el.dataset.act;
    var id = el.dataset.id;
    var sectionId = el.dataset.section;
    var projectId = el.dataset.project;
    if (!allowed(act, el)) return;
    if (act3c(act, el, e)) return;                // 3c
    if (act3c2(act, el, e)) return;
    if (act4a(act, el, e)) return;                // 4a
    if (act2b(act, el, e)) return;                // Sprint 2B — กล่องแจ้งเตือน ศูนย์อนุมัติ ติดตาม
    for (var xa = 0; xa < EXT.acts.length; xa++) if (EXT.acts[xa](act, el, e)) return;   // 4b

    switch (act) {

      /* --- navigation --- */
      case 'toggle-sidebar':
        /* จอกว้าง: ซ่อน/แสดงชั้นในของแถบซ้าย (ชั้นไอคอนยังอยู่) · จอแคบ: เลื่อนแถบเข้าออก */
        if (global.innerWidth > 860) { toggleSidebarCollapse(); break; }
        setSidebar(!document.getElementById('sidebar').classList.contains('open'));
        break;

      /* กดไอคอนหมวดที่ชั้นนอก — ดูรายการของหมวดนั้นโดยยังไม่เปลี่ยนหน้า
       * จำไว้คู่กับหน้าปัจจุบัน พอไปหน้าอื่นหมวดจะกลับไปตามหน้านั้นเอง */
      case 'nav-group':
        state.navPick = { g: el.dataset.g, key: R.routeKey(state.route) };
        if (global.innerWidth > 860 && document.body.classList.contains('sb-collapsed')) toggleSidebarCollapse(false);
        $sidebar.innerHTML = R.sidebar(state.route, state.navPick);
        break;

      case 'sb-page':
        closeSidebar();
        pageRoute('', id);
        break;

      case 'sb-sec-toggle': {
        /* พับ/กางหัวข้อในแถบข้าง (โปรเจกต์ พอร์ตโฟลิโอ ทีม คลัง …) จำไว้ในเบราว์เซอร์นี้ */
        var psec = el.closest('.sb-fold'), pc = {}, pk = 'sec:' + el.dataset.k;
        if (!psec) break;
        var pOff = !psec.classList.contains('closed');
        psec.classList.toggle('closed', pOff);
        el.setAttribute('aria-expanded', String(!pOff));
        el.title = pOff ? L('แสดงรายการ') : L('ซ่อนรายการ');
        try { pc = JSON.parse(global.localStorage.getItem('orbit.sbGrpClosed') || '{}') || {}; } catch (er) { pc = {}; }
        if (pOff) pc[pk] = 1; else delete pc[pk];
        try { global.localStorage.setItem('orbit.sbGrpClosed', JSON.stringify(pc)); } catch (er) { /* ไม่มีที่เก็บก็ไม่จำ */ }
        break;
      }
      case 'sb-grp-toggle': {
        /* UX#11 — พับ/กางหมวดในแถบข้าย (จำไว้ในเบราว์เซอร์นี้) ไม่วาดใหม่ทั้งแถบ */
        var grp = el.closest('.sb-grp'), gk = el.dataset.g, gc = {};
        if (!grp) break;
        var gOff = !grp.classList.contains('closed');
        grp.classList.toggle('closed', gOff);
        el.setAttribute('aria-expanded', String(!gOff));
        try { gc = JSON.parse(global.localStorage.getItem('orbit.sbGrpClosed') || '{}') || {}; } catch (er) { gc = {}; }
        if (gOff) gc[gk] = 1; else delete gc[gk];
        try { global.localStorage.setItem('orbit.sbGrpClosed', JSON.stringify(gc)); } catch (er) { /* ไม่มีที่เก็บก็ไม่จำ */ }
        break;
      }
      case 'go': {
        closeSidebar();
        state.navPick = null;     // Sprint 1A — เลือกหน้าแล้ว แถบซ้ายกลับไปตามหมวดของหน้านั้น (แม้เป็นหน้าเดิม)
        var rt = el.dataset.route;
        if (rt === 'project') { goProject(id); break; }
        if (rt === 'portfolio') { goPortfolio(id); break; }
        if (rt === 'goal' || rt === 'team') { state.route = rt === 'goal' ? { type: 'goal', id: id } : { type: 'team', id: id, view: 'overview' }; clearSel(); renderAll(); break; }
        if (rt === 'profile') { goProfile(id); break; }
        /* UX#16 — ชิปบนหน้าแรกพาไปงานของฉันที่กรองไว้แล้ว (เสร็จสัปดาห์นี้ / เลยกำหนด / ภายใน 7 วัน) */
        var mtf = el.dataset.mtf;
        if (rt === 'mytasks' && mtf) S.mtSetView(mtf === 'done' ? { show: 'done', due: 'any' } : { show: 'open', due: mtf });
        state.route = { type: rt };
        clearSel();
        renderAll();
        break;
      }
      case 'go-profile':
        closePops();
        closeSidebar();
        goProfile(id);
        break;
      /* แท็บบนหน้าแรกเปลี่ยนแค่สิ่งที่แสดง ไม่แตะข้อมูล จึงวาดเฉพาะเนื้อหน้า
       * ไม่ต้อง renderAll ให้แถบซ้ายกะพริบตาม */
      case 'home-tab':
        state.home[el.dataset.card] = el.dataset.tab;
        renderViewBody();
        break;

      case 'home-more-projects':
        state.home.allProjects = !state.home.allProjects;
        renderViewBody();
        break;

      case 'set-view':
        state.route.view = el.dataset.view;
        delete state.route.sv;
        state.ganttScroll = null;
        renderAll();
        break;

      case 'sort-col': {
        /* คลิก = เรียงชั้นแรก (กดซ้ำสลับทิศ ครั้งที่สามเลิกเรียง)  Shift+คลิก = เพิ่ม/สลับชั้นถัดไป */
        var key = el.dataset.key;
        var vw = viewFor(state.route.id);
        var cur = vw.sorts.slice();
        var at = -1;
        cur.forEach(function (s, i) { if (s.k === key) at = i; });
        if (e.shiftKey && cur.length) {
          if (at < 0) cur.push({ k: key, d: 'asc' });
          else if (cur[at].d === 'asc') cur[at] = { k: key, d: 'desc' };
          else cur.splice(at, 1);
        } else if (at !== 0) cur = [{ k: key, d: 'asc' }];
        else if (cur[0].d === 'asc') cur = [{ k: key, d: 'desc' }];
        else cur = [];                                   // กดครบรอบ กลับเป็นลำดับเดิม
        S.setSorts(vw, cur);
        refreshView();
        break;
      }

      /* --- ฟิลด์ในตาราง --- */
      case 'add-field-picker': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var fh = '<div class="ftype-list">';
        S.FIELD_TYPES.forEach(function (x) {
          fh += '<button class="ftype" data-act="pick-ftype" data-v="' + x.id + '">' +
            I(x.icon, 15) + '<span>' + L(x.label) + '</span></button>';
        });
        fh += '</div>';
        openPop(el, fh);
        focusPopFilter();
        break;
      }
      case 'pick-ftype':
        closePops();
        openModal(addFieldModal(el.dataset.v));
        break;
      case 'add-option': {
        var wrap = document.getElementById('nfOpts');
        var n = wrap.children.length;
        wrap.insertAdjacentHTML('beforeend',
          optionRow('', S.OPTION_COLORS[n % S.OPTION_COLORS.length]));
        break;
      }
      case 'remove-option': {
        var row = el.closest('.opt-row');
        if (row.parentNode.children.length > 1) row.remove();
        else toast(L('ต้องมีอย่างน้อย 1 ตัวเลือก'));
        break;
      }
      case 'opt-color': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var cur = el.style.background;
        var ch = '<div class="opt-swatches">';
        S.OPTION_COLORS.forEach(function (c) {
          ch += '<button type="button" data-act="set-opt-color" data-c="' + c +
            '" style="background:' + c + '"></button>';
        });
        ch += '</div>';
        openPop(el, ch);
        break;
      }
      case 'set-opt-color': {
        var dot = el.closest('.opt-row').querySelector('.opt-dot');
        dot.style.background = el.dataset.c;
        closePops();
        break;
      }
      case 'create-field': {
        var nm = document.getElementById('nfName').value.trim();
        if (!nm) { toast(L('ใส่ชื่อฟิลด์ก่อน')); break; }
        var ty = document.getElementById('nfType').value;
        var ftd = S.FIELD_TYPES.filter(function (x) { return x.id === ty; })[0];
        var opts = [];
        if (ftd && ftd.hasOptions) {
          Array.prototype.forEach.call(document.querySelectorAll('#nfOpts .opt-row'), function (r) {
            var v = r.querySelector('.opt-name').value.trim();
            if (v) opts.push({ name: v, color: rgbToHex(r.querySelector('.opt-dot').style.background) });
          });
          if (!opts.length) { toast(L('ใส่ตัวเลือกอย่างน้อย 1 รายการ')); return; }
        }
        var fdef = { name: nm, type: ty, options: opts,
          format: ty === 'number' || ty === 'formula' ? readNumberFormat() : null,
          desc: ((document.getElementById('nfDesc') || {}).value || '').trim(),
          notify: !!(document.getElementById('nfNotify') || {}).checked,
          prefix: (document.getElementById('nfPrefix') || {}).value };
        if (ty === 'formula') {          // 3c — ตรวจสูตรก่อนสร้าง (ชื่อฟิลด์ → รหัส)
          var cfx = S.compileFormula(state.route.id, (document.getElementById('nfExpr') || {}).value || '');
          if (cfx.error) { toast(L('สูตรไม่ถูกต้อง: {e}', { e: L(cfx.error, cfx.p) })); break; }
          fdef.expr = cfx.expr; fdef.out = cfx.out;
        }
        if (ty === 'ref') fdef.kinds = Array.prototype.map.call(document.querySelectorAll('.nf-refkind:checked'), function (x) { return x.value; });
        if (el.dataset.lib) {
          S.createLibField(fdef);
          openModal(libModal());
          toast(L('สร้างฟิลด์ในคลังแล้ว'), L('ย้อนกลับ'), 'undo');
          break;
        }
        var toLib = !!(document.getElementById('nfLib') || {}).checked && ty !== 'id' && ty !== 'formula' && ty !== 'ref';
        var cfPid = state.route.id;
        S.batch('เพิ่มฟิลด์', null, function () {
          var nfx = S.addField(cfPid, fdef);
          if (nfx && toLib) S.promoteFieldToLib(cfPid, nfx.id);
        });
        closeModal();
        toast(L('เพิ่มฟิลด์แล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      /* --- 2c: แก้ฟิลด์ คลังฟิลด์ --- */
      case 'field-edit':
        closePops();
        openModal(fieldEditModal(el.dataset.project || null, el.dataset.field));
        break;
      case 'do-field-edit': {
        var fePid = el.dataset.project || null;
        var feName = (document.getElementById('feName') || {}).value || '';
        if (!feName.trim()) { toast(L('ใส่ชื่อฟิลด์ก่อน')); break; }
        var fePatch = { name: feName, desc: (document.getElementById('feDesc') || {}).value || '' };
        if (document.getElementById('nfOpts')) {
          fePatch.options = readOptionRows();
          if (!fePatch.options.length) { toast(L('ใส่ตัวเลือกอย่างน้อย 1 รายการ')); break; }
          fePatch.notify = !!(document.getElementById('feNotify') || {}).checked;
        }
        if (document.getElementById('feImportant')) fePatch.important = document.getElementById('feImportant').checked;
        if (document.getElementById('fePrefix')) fePatch.prefix = document.getElementById('fePrefix').value;
        if (document.getElementById('nfKind')) fePatch.format = readNumberFormat();
        if (document.getElementById('nfExpr')) {          // 3c — สูตร
          var fex = S.compileFormula(fePid, document.getElementById('nfExpr').value, el.dataset.field);
          if (fex.error) { toast(L('สูตรไม่ถูกต้อง: {e}', { e: L(fex.error, fex.p) })); break; }
          fePatch.expr = fex.expr; fePatch.out = fex.out;
        }
        S.updateFieldDef(fePid, el.dataset.field, fePatch);
        openModal(fePid ? fieldsModal(fePid) : libModal());
        toast(L('บันทึกฟิลด์แล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'field-promote':
        if (S.promoteFieldToLib(el.dataset.project, el.dataset.field)) {
          openModal(fieldsModal(el.dataset.project));
          toast(L('บันทึกลงคลังฟิลด์แล้ว โปรเจกต์อื่นหยิบไปใช้ได้'), L('ย้อนกลับ'), 'undo');
        }
        break;
      case 'field-lib': openModal(libModal()); break;
      case 'field-lib-pick': openModal(libPickModal(el.dataset.project)); break;
      case 'field-lib-use':
        if (S.addLibFieldToProject(el.dataset.project, el.dataset.field)) {
          openModal(fieldsModal(el.dataset.project));
          toast(L('เพิ่มฟิลด์จากคลังแล้ว'), L('ย้อนกลับ'), 'undo');
        }
        break;
      case 'lib-new': openModal(addFieldModal('text', true)); break;
      case 'lib-delete': {
        var ldf = S.libField(el.dataset.field);
        if (!ldf) break;
        askConfirm(L('เอา “{f}” ออกจากคลัง?', { f: ldf.name }),
          L('โปรเจกต์ที่ใช้อยู่ยังมีฟิลด์และค่าเดิม แต่จะแก้แยกกันแล้ว'), function () {
            S.deleteLibField(ldf.id);
            openModal(libModal());
            toast(L('เอาออกจากคลังแล้ว'), L('ย้อนกลับ'), 'undo');
          }, { ok: L('เอาออก') });
        break;
      }
      case 'field-menu': {
        e.stopPropagation();
        if (popIsOpenFor(el)) { closePops(); break; }
        var fid = el.dataset.field;
        var fmObj = findField(fid);
        openPop(el,
          '<button data-act="field-edit" data-project="' + R.esc(state.route.id) + '" data-field="' + R.esc(fid) + '">' +
          I('settings', 14) + ' ' + L('แก้ไขฟิลด์…') + '</button>' +
          '<button data-act="rename-field" data-field="' + R.esc(fid) + '">' +
          I('pencil', 14) + ' ' + L('เปลี่ยนชื่อ') + '</button>' +
          (fmObj && fmObj.type === 'number'
            ? '<button data-act="field-format" data-field="' + R.esc(fid) + '">' +
              I('hash', 14) + ' ' + L('รูปแบบตัวเลข…') + '</button>' : '') +
          (S.isAdmin() ? '<button data-act="s4b-merge-field" data-field="' + R.esc(fid) + '">' + I('copy', 14) + ' ' + L('รวมกับฟิลด์อื่น…') + '</button>' : '') +
          '<button data-act="drop-field" data-field="' + R.esc(fid) + '">' +
          I('trash', 14) + ' ' + L('ลบ') + '</button>');
        break;
      }
      case 'rename-field': {
        closePops();
        var pf = S.project(state.route.id).fields
          .filter(function (x) { return x.id === el.dataset.field; })[0];
        var fid2 = el.dataset.field, pid2 = state.route.id;
        askText(L('เปลี่ยนชื่อฟิลด์'), pf ? pf.name : '', function (v) {
          if (v) S.renameField(pid2, fid2, v);
        });
        break;
      }
      case 'drop-field': {
        closePops();
        var dfPid = state.route.id, dfFid = el.dataset.field;
        askConfirm(L('ลบฟิลด์นี้?'), L('ฟิลด์และค่าที่กรอกไว้จะไปอยู่ในถังขยะ กู้คืนได้ภายใน {n} วัน', { n: S.TRASH_DAYS }), function () {
          S.deleteField(dfPid, dfFid);
          toast(L('ย้ายฟิลด์ไปถังขยะแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('ลบฟิลด์') });
        break;
      }

      /* --- แก้ค่าในเซลล์ --- */
      case 'asg-close': closePops(); break;
      case 'edit-cell':
        e.stopPropagation();
        editCell(el);
        break;
      case 'dp-open':             // Date+Grid — เซลล์วันที่ของ Gantt / งานของฉัน
        e.stopPropagation();
        openTaskDatePicker(el, el.dataset.id, el.dataset.f === 'start' ? 'start' : 'due');
        break;
      case 'dp-field': {          // UX ธ.ค. ข้อ 21 — ช่องวันที่ในหน้าต่าง (พ.ศ.) ใช้ตัวเลือกวันที่ตัวเดียวกับงาน
        e.stopPropagation();
        var dfIn = document.getElementById(el.dataset.for || '');
        if (!dfIn) break;
        if (popIsOpenFor(el)) { closePops(); break; }
        var dfBtn = el;
        openDatePicker(el, {
          range: false,
          read: function () { return { start: '', due: dfIn.value || '' }; },
          apply: function (p) {
            dfIn.value = p.due || '';
            var sp = dfBtn.querySelector('span');
            if (sp) sp.textContent = p.due ? dateFull(p.due) : L('เลือกวันที่');
            dfBtn.focus();
          }
        });
        break;
      }
      case 'cell-set-assignee': {
        closePops();
        var csaId = el.dataset.id, csaU = el.dataset.user || null;
        confirmReveal(csaId, [csaU], function () { S.updateTask(csaId, { assigneeId: csaU }); });   // Sprint 1B
        break;
      }
      case 'cell-set-priority':
        closePops();
        S.updateTask(el.dataset.id, { priority: el.dataset.v || 'none' });
        break;
      case 'cell-set-option':
        closePops();
        S.setFieldValue(el.dataset.id, el.dataset.field, el.dataset.v || null);
        break;
      case 'cell-toggle-option': {
        var tid2 = el.dataset.id, fid2 = el.dataset.field, ov = el.dataset.v;
        var curv = [].concat(S.fieldValue(tid2, fid2) || []);
        var at = curv.indexOf(ov);
        if (at >= 0) curv.splice(at, 1); else curv.push(ov);
        S.setFieldValue(tid2, fid2, curv.length ? curv : null);
        /* เมนูยังเปิดค้างไว้ให้ติ๊กต่อได้ แต่เครื่องหมายถูกต้องตรงกับค่าใหม่ด้วย
         * เดิมกดแล้วค่าเปลี่ยนแต่เมนูยังโชว์ของเก่า ดูเหมือนกดไม่ติด */
        var openPopEl = document.querySelector('.pop');
        var fobj = findField(fid2);
        if (openPopEl && fobj) openPopEl.innerHTML = optionMenu(tid2, fobj);
        break;
      }
      case 'dw-field-multi': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var mf = findField(el.dataset.field);
        if (mf) openPop(el, optionMenu(el.dataset.id, mf));
        break;
      }

      /* --- gantt --- */
      case 'g-zoom-step': {
        var ids = S.GANTT_ZOOMS.map(function (x) { return x.id; });
        var vz = viewFor(state.route.id);
        var at = ids.indexOf(vz.gZoom);
        var next = at + (parseInt(el.dataset.d, 10) || 0);
        if (next < 0 || next >= ids.length) break;
        ganttSetZoom(ids[next]);
        break;
      }
      case 'g-zoom-menu': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var vzm = viewFor(state.route.id);
        var zh = '';
        S.GANTT_ZOOMS.forEach(function (z) {
          zh += '<button data-act="g-zoom-pick" data-v="' + z.id + '">' +
            (vzm.gZoom === z.id ? R.ICON.check + ' ' : '<span class="pop-gap"></span>') +
            L(z.label) + '</button>';
        });
        openPop(el, zh);
        break;
      }
      case 'g-zoom-pick':
        closePops();
        ganttSetZoom(el.dataset.v);
        break;

      case 'g-today':
        state.ganttScroll = null;
        scrollGanttToToday();
        break;
      case 'g-pan': {
        var scp = $view.querySelector('.gantt-scroll');
        if (!scp) break;
        scp.scrollLeft += (parseInt(el.dataset.d, 10) || 1) * Math.round(scp.clientWidth * 0.7);
        state.ganttScroll = { x: scp.scrollLeft, y: scp.scrollTop };
        break;
      }

      /* ตัวกรอง เรียง จัดกลุ่ม เปิดเป็นหน้าย่อยของแผงเดียวกัน
       * ไม่แยกเป็นเมนูลอย เพราะสามอย่างนี้มักปรับต่อเนื่องกัน ถ้าเป็นเมนูลอยจะต้องเปิดปิดทีละอัน */
      case 'g-filter':
      case 'g-sort':
      case 'g-group': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var tbk = act.slice(2);
        var tbp = openPop(el, tbPop(tbk));
        if (tbp) { tbp.dataset.tb = tbk; tbp.classList.add('tb-pop'); tbPopFit(tbp); }
        break;
      }
      case 'tb-flt-status': {
        var vts = viewFor(state.route.id);
        var tsCur = !vts.showCompleted ? 'open' : vts.filters.some(function (c) { return c.f === 'completed' && c.op === 'yes'; }) ? 'done' : 'all';
        var tsV = el.dataset.v === tsCur ? 'all' : el.dataset.v;          // ชิปที่เปิดอยู่ กดซ้ำ = เอาออก (แบบ Asana)
        vts.filters = vts.filters.filter(function (c) { return !(c.f === 'completed'); });
        vts.showCompleted = tsV !== 'open';
        if (tsV === 'done') vts.filters.push({ f: 'completed', op: 'yes', v: null });
        refreshView(); tbRepop();
        break;
      }
      case 'tb-flt-due': {
        var vtd = viewFor(state.route.id), tdv = el.dataset.v;
        var hadD = vtd.filters.some(function (c) { return c.f === 'due' && c.op === tdv; });
        vtd.filters = vtd.filters.filter(function (c) { return !(c.f === 'due' && (c.op === 'thisweek' || c.op === 'nextweek')); });
        if (!hadD) vtd.filters.push({ f: 'due', op: tdv, v: null });
        refreshView(); tbRepop();
        break;
      }
      case 'tb-sort-set': {
        var vss = viewFor(state.route.id), skk = el.dataset.k;
        var sd0 = vss.sorts[0] ? vss.sorts[0].d : 'asc';
        S.setSorts(vss, skk === 'manual' ? [] : [{ k: skk, d: sd0 }]);
        refreshView(); tbRepop();
        break;
      }
      case 'tb-group-set': {
        var vgs = viewFor(state.route.id);
        if (state.route.view === 'board') {
          vgs.bGroup = el.dataset.v; vgs.bCollapsed = {};
          if (vgs.bSwim === el.dataset.v) vgs.bSwim = 'none';
        } else vgs.group = el.dataset.v;
        refreshView(); tbRepop();
        break;
      }
      case 'tb-group-reset': {
        var vgr = viewFor(state.route.id);
        if (state.route.view === 'board') { vgr.bGroup = 'section'; vgr.bSwim = 'none'; vgr.bCollapsed = {}; }
        else vgr.group = 'section';
        refreshView();
        break;
      }
      case 'tb-swim-add': {
        var vsw = viewFor(state.route.id), swp = S.project(state.route.id);
        var swc = boardGroupChoices(swp, true).filter(function (x) {
          return x[0] !== 'none' && x[0] !== vsw.bGroup && (x[0] !== 'priority' || S.projectUsesPriority(swp));
        })[0];
        if (swc) vsw.bSwim = swc[0];
        refreshView();
        break;
      }
      case 'tb-swim-off': viewFor(state.route.id).bSwim = 'none'; refreshView(); break;
      case 'tb-add-type': {
        var tap = S.project(id || state.route.id);
        if (!tap) break;
        closePops();
        var tatype = el.dataset.v;
        if (tatype === 'approval' && flagOff('approvals')) break;      // ซ่อนการขออนุมัติ (ธ.ค. 2026)
        askText(L(tatype === 'milestone' ? 'ชื่อหมุดหมายใหม่' : 'ชื่องานขออนุมัติใหม่'), '', function (nm) {
          if (!nm) return;
          var nt2 = S.createTask({ name: nm, type: tatype }, tap.id, tap.sections[0].id);
          if (nt2) openTask(nt2.id);
        }, { ok: L('เพิ่มงาน') });
        break;
      }
      case 'g-options': openOpts('root');    break;
      case 'g-opt-page':
        state.optPage = el.dataset.page || 'root';
        openOpts();
        break;
      case 'g-opt-close': closeOpts(); break;

      /* g-colorby / g-subtasks / g-zoom-set เป็น select จึงรับที่ตัวจัดการ change ไม่ใช่ที่นี่ */
      case 'g-col': {
        var vc = viewFor(state.route.id);
        var ck = el.dataset.col;
        vc.gCols[ck] = !vc.gCols[ck];
        renderViewBody();
        refreshOpts();
        break;
      }
      case 'g-basetoggle': {
        var vb = viewFor(state.route.id);
        var pb2 = S.project(state.route.id);
        if (!pb2.baseline && !vb.gShowBaseline) { toast(L('ยังไม่ได้บันทึกแผนเดิม')); break; }
        vb.gShowBaseline = !vb.gShowBaseline;
        renderViewBody();
        refreshOpts();
        break;
      }
      case 'g-set-baseline': {
        var pbs = S.project(state.route.id);
        var blPid = state.route.id;
        var doBaseline = function () {
          S.setBaseline(blPid);
          viewFor(blPid).gShowBaseline = true;
          renderViewBody();
          refreshOpts();
          toast(L('บันทึกแผนเดิมแล้ว'), L('ย้อนกลับ'), 'undo');
        };
        if (pbs.baseline) {
          askConfirm(L('บันทึกแผนเดิมใหม่?'), L('แผนเดิมที่บันทึกไว้จะถูกทับ'), doBaseline,
            { ok: L('ตั้งใหม่') });
        } else doBaseline();
        break;
      }
      case 'g-clear-baseline':
        var cbPid = state.route.id;
        askConfirm(L('ลบแผนเดิมที่บันทึกไว้?'), '', function () {
          S.clearBaseline(cbPid);
          viewFor(cbPid).gShowBaseline = false;
          renderViewBody();
          refreshOpts();
          toast(L('ลบแผนเดิมแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('ลบแผนเดิมนี้') });
        break;

      /* คำค้นเก็บอยู่ในมุมมอง ไม่ใช่ใน state ชั่วคราว
       * จึงติดไปกับมุมมองที่บันทึกไว้ และค้างอยู่ตอนสลับแท็บมุมมองด้วย
       * ซึ่งตรงกับที่คนคาด — ค้นแล้วสลับไปดูบอร์ด ก็ยังเห็นผลค้นชุดเดิม */
      case 'f-q-open': {
        var vq = viewFor(state.route.id);
        vq.q = ' ';            // ค่าที่ไม่ว่างเพื่อให้ช่องกางออก แล้วล้างทันทีตอนโฟกัส
        renderTopbar();
        var qi = document.getElementById('vQ');
        if (qi) { qi.value = ''; vq.q = ''; qi.focus(); }
        break;
      }
      case 'f-q-clear': {
        viewFor(state.route.id).q = '';
        renderAll();
        break;
      }
      case 'add-menu':
        if (popIsOpenFor(el)) { closePops(); break; }
        openPop(el, addMenu(id || state.route.id));
        break;
      case 'g-views-menu': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var pv = S.project(state.route.id);
        var vh = '';
        pv.savedViews.forEach(function (sv) {
          vh += '<button data-act="load-view" data-id="' + esc(sv.id) + '">' +
            esc(sv.icon || '📊') + ' ' + esc(sv.name) + '</button>';
        });
        openPop(el, vh);
        break;
      }
      case 'g-autosched': {
        var vas = viewFor(state.route.id);
        vas.gAutoSched = vas.gAutoSched === false;
        refreshOpts();
        break;
      }
      case 'g-sec-add': ganttAddInto(el.dataset.section); break;
      case 'g-sched': {
        /* คลิกในแถวของงานที่ยังไม่มีวัน = ได้วันตรงที่คลิก (ยาวเท่างานใหม่) */
        var gsT = S.task(id), gsc = el.closest('.gantt-scroll'), gsRows = el.closest('.g-rows');
        if (!gsT || gsT.startOn || gsT.dueOn || !gsc || !gsRows) break;
        var gsW = parseFloat(gsc.dataset.w) || 6;
        var gsDay = S.addDays(gsc.dataset.from, Math.max(0, Math.floor((e.clientX - gsRows.getBoundingClientRect().left) / gsW)));
        var gsP = S.project(state.route.id);
        setDates(id, ganttSpan(gsDay, ganttSchedLen(viewFor(state.route.id)), (gsP && gsP.workDays) || 'all'));
        break;
      }
      case 'g-toggle-sec': {
        var gk = el.dataset.key;
        if (state.ganttCollapsed[gk]) delete state.ganttCollapsed[gk];
        else state.ganttCollapsed[gk] = true;
        renderViewBody();
        break;
      }
      case 'g-collapse-all': {
        closePops();
        var gp = S.project(state.route.id);
        gp.sections.forEach(function (x) { state.ganttCollapsed[x.id] = true; });
        renderViewBody();
        break;
      }
      case 'g-expand-all':
        closePops();
        state.ganttCollapsed = {};
        renderViewBody();
        break;
      case 'g-dep-pop': {
        var dpA = S.task(id), dpB = S.task(el.dataset.blocker);
        if (!dpA || !dpB) break;
        var dpCur = (dpA.dependsOn.filter(function (x) { return x.id === dpB.id; })[0] || {}).type || 'FS';
        var DPL = { FS: 'เสร็จแล้วจึงเริ่ม', SS: 'เริ่มพร้อมกัน', FF: 'เสร็จพร้อมกัน', SF: 'เริ่มแล้วจึงเสร็จ' };
        var dph = '<div class="dep-pop-hd">' + esc(dpB.name) + ' → ' + esc(dpA.name) + '</div>' +
          S.DEP_TYPES.map(function (d) {
            return '<button data-act="g-dep-type" data-id="' + esc(id) + '" data-blocker="' + esc(dpB.id) + '" data-v="' + d.id + '">' +
              '<span class="dep-ck">' + (d.id === dpCur ? '✓' : '') + '</span>' + esc(L(DPL[d.id])) + ' · ' + d.id + '</button>';
          }).join('') +
          '<button class="dep-del" data-act="remove-dependency" data-id="' + esc(id) + '" data-blocker="' + esc(dpB.id) + '">' +
          esc(L('ลบความเชื่อมโยง')) + '<kbd>Bksp</kbd></button>';
        closePops();
        if (el.classList.contains('g-dep-hit')) {
          var ev0 = global.__depClick || { x: 0, y: 0 };
          R.depSel = { id: id, blocker: dpB.id };
          renderViewBody();
          var anch = { getBoundingClientRect: function () { return { left: ev0.x, right: ev0.x, top: ev0.y - 4, bottom: ev0.y + 4, width: 0, height: 8 }; } };
          var pp = openPop(anch, dph); if (pp) pp.classList.add('dep-pop');
        } else {
          var pp2 = openPop(el, dph); if (pp2) pp2.classList.add('dep-pop');
        }
        break;
      }
      case 'g-dep-type':
        closePops();
        S.setDependencyType(id, el.dataset.blocker, el.dataset.v);
        toast(L('เปลี่ยนชนิดเป็น') + ' ' + el.dataset.v, L('ย้อนกลับ'), 'undo');
        break;

      /* --- filters --- */
      case 'f-completed': {
        var v1 = viewFor(state.route.id);
        v1.showCompleted = !v1.showCompleted;
        refreshView();
        break;
      }
      case 'flt-clear': {
        var vfc = viewFor(state.route.id);
        vfc.filters = [];
        vfc.showCompleted = true;
        vfc.assignee = ''; vfc.priority = ''; vfc.tag = ''; vfc.due = 'any';
        refreshView();
        break;
      }
      case 'flt-add': {
        var vfa = viewFor(state.route.id);
        vfa.filters.push({ f: 'assignee', op: 'is', v: [] });
        refreshView();
        break;
      }
      case 'flt-del': {
        var vfd = viewFor(state.route.id);
        vfd.filters.splice(+el.dataset.i, 1);
        refreshView();
        break;
      }
      case 'flt-opt': {
        var vfo = viewFor(state.route.id);
        var fc = vfo.filters[+el.dataset.i];
        if (!fc) break;
        var fv = Array.isArray(fc.v) ? fc.v.slice() : [];
        var fat = fv.indexOf(el.dataset.v);
        if (fat >= 0) fv.splice(fat, 1); else fv.push(el.dataset.v);
        fc.v = fv;
        refreshView();
        break;
      }
      case 'flt-me': {
        /* ทางลัด "ผู้รับผิดชอบคือฉัน" — ค่าแบบไดนามิก ตีความตามคนที่เปิดดู */
        var vfm = viewFor(state.route.id);
        var had = vfm.filters.filter(function (c) { return isMeFilter(c); }).length;
        vfm.filters = vfm.filters.filter(function (c) { return !isMeFilter(c); });
        if (!had) vfm.filters.push({ f: 'assignee', op: 'is', v: [S.ME] });
        refreshView();
        break;
      }
      case 'flt-week': {
        var vfw = viewFor(state.route.id);
        var hadW = vfw.filters.some(function (c) { return c.f === 'due' && c.op === 'week'; });
        vfw.filters = vfw.filters.filter(function (c) { return !(c.f === 'due' && c.op === 'week'); });
        if (!hadW) vfw.filters.push({ f: 'due', op: 'week', v: null });
        refreshView();
        break;
      }
      case 'srt-add': {
        var vsa = viewFor(state.route.id);
        var used = vsa.sorts.map(function (s) { return s.k; });
        var nk = sortKeys(S.project(state.route.id)).filter(function (x) { return used.indexOf(x[0]) < 0; })[0];
        if (nk) S.setSorts(vsa, vsa.sorts.concat([{ k: nk[0], d: 'asc' }]));
        refreshView();
        break;
      }
      case 'srt-del': {
        var vsd = viewFor(state.route.id);
        var ls = vsd.sorts.slice();
        ls.splice(+el.dataset.i, 1);
        S.setSorts(vsd, ls);
        refreshView();
        break;
      }
      case 'srt-dir': {
        var vsr = viewFor(state.route.id);
        var lr = vsr.sorts.map(function (s) { return { k: s.k, d: s.d }; });
        var si = +el.dataset.i;
        if (lr[si]) lr[si].d = lr[si].d === 'desc' ? 'asc' : 'desc';
        S.setSorts(vsr, lr);
        refreshView();
        break;
      }
      case 'f-showempty': {
        var vse = viewFor(state.route.id);
        vse.showEmpty = !vse.showEmpty;
        refreshView();
        break;
      }
      case 'lcol-toggle': {
        var vlt = viewFor(state.route.id);
        var lcol = S.listColumns(state.route.id, vlt).filter(function (c) { return c.id === el.dataset.col; })[0];
        if (lcol) vlt.colShow[lcol.id] = !lcol.on;
        refreshView();
        var cmBtn = document.querySelector('[data-act="col-menu"]');
        if (document.querySelector('.pop .col-pop') && cmBtn) openPop(cmBtn, colMenu());
        break;
      }
      case 'lcol-move': {
        var vlm = viewFor(state.route.id);
        var order = S.listColumns(state.route.id, vlm).map(function (c) { return c.id; });
        var li = order.indexOf(el.dataset.col), lj = li + (+el.dataset.d);
        if (li < 0 || lj < 0 || lj >= order.length) break;
        order.splice(lj, 0, order.splice(li, 1)[0]);
        vlm.cols = order;
        refreshView();
        break;
      }
      case 'col-menu':
        if (popIsOpenFor(el)) { closePops(); break; }
        openPop(el, colMenu());
        break;
      case 'col-order':
        closePops();
        openOpts('lcols');
        break;
      case 'foot-menu': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var fcur = viewFor(state.route.id).foot[el.dataset.col] || 'sum';
        openPop(el, S.FOOT_FNS.map(function (x) {
          return '<button data-act="foot-set" data-col="' + esc(el.dataset.col) + '" data-fn="' + x[0] + '">' +
            popCheck(fcur === x[0]) + L(x[1]) + '</button>';
        }).join(''));
        break;
      }
      case 'foot-set':
        closePops();
        viewFor(state.route.id).foot[el.dataset.col] = el.dataset.fn;
        refreshView();
        break;
      case 'sec-collapse': {
        var vcol = viewFor(state.route.id);
        var ck2 = el.dataset.key;
        if (vcol.collapsed[ck2]) delete vcol.collapsed[ck2]; else vcol.collapsed[ck2] = true;
        refreshView();
        break;
      }
      case 'sec-collapse-all':
      case 'sec-expand-all': {
        closePops();
        var vca = viewFor(state.route.id);
        vca.collapsed = {};
        if (act === 'sec-collapse-all') {
          S.viewGroups(state.route.id, vca).forEach(function (g) { vca.collapsed[g.key || '_'] = true; });
        }
        refreshView();
        break;
      }
      case 'bcol-toggle': {
        var vbt = viewFor(state.route.id);
        var bk = el.dataset.key;
        if (vbt.bCollapsed[bk]) delete vbt.bCollapsed[bk]; else vbt.bCollapsed[bk] = true;
        closePops();
        refreshView();
        break;
      }
      case 'bcol-all': {
        var vba = viewFor(state.route.id);
        vba.bCollapsed = {};
        if (el.dataset.v === '1') {
          S.viewGroups(state.route.id, vba, { group: vba.bGroup }).forEach(function (g) { vba.bCollapsed[g.key || '_'] = true; });
        }
        closePops();
        refreshView();
        break;
      }
      case 'bcard': {
        var vbc = viewFor(state.route.id);
        vbc.bCard[el.dataset.k] = !S.cardShows(vbc, el.dataset.k);
        refreshView();
        break;
      }
      case 'bsize':
        viewFor(state.route.id).bSize = el.dataset.v;
        refreshView();
        break;
      case 'sub-toggle':
        e.stopPropagation();
        if (state.subOpen[id]) delete state.subOpen[id]; else state.subOpen[id] = true;
        renderViewBody();
        break;
      case 'cal-weekends': {
        var cws = calxScope(el) || (state.route.type === 'project' ? 'p:' + state.route.id : 'all');
        if (cws === 'all') S.setCalPrefs({ weekends: !S.calPrefs().weekends });
        else {
          var vcw = viewFor(state.route.id);
          vcw.cWeekends = vcw.cWeekends === false;
          refreshView();
        }
        break;
      }

      /* --- เมนูของกลุ่ม/คอลัมน์ (รายการและบอร์ด) --- */
      case 'sec-menu': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var smSec = el.dataset.section, smBoard = el.dataset.board === '1';
        var canSt = S.can('structure') && S.canInProject(state.route.id, 'edit');
        var smh = '';
        if (smBoard) {
          smh += '<button data-act="bcol-toggle" data-key="' + esc(el.dataset.key) + '">' + I('shrink', 14) + ' ' +
            L('ย่อคอลัมน์นี้') + '</button>' +
            '<button data-act="bcol-all" data-v="1">' + I('shrink', 14) + ' ' + L('ย่อทุกคอลัมน์') + '</button>' +
            '<button data-act="bcol-all" data-v="0">' + I('expand', 14) + ' ' + L('ขยายทุกคอลัมน์') + '</button>';
        } else if (el.dataset.gantt === '1') {
          smh += '<button data-act="g-collapse-all">' + I('shrink', 14) + ' ' + L('ย่อทุกกลุ่ม') + '</button>' +
            '<button data-act="g-expand-all">' + I('expand', 14) + ' ' + L('ขยายทุกกลุ่ม') + '</button>';
        } else {
          smh += '<button data-act="sec-collapse-all">' + I('shrink', 14) + ' ' + L('ย่อทุกกลุ่ม') + '</button>' +
            '<button data-act="sec-expand-all">' + I('expand', 14) + ' ' + L('ขยายทุกกลุ่ม') + '</button>';
        }
        if (smSec && canSt) {
          smh += '<div class="pop-sep"></div>' +
            '<button data-act="auto-sec" data-section="' + esc(smSec) + '">' + I('bolt', 14) + ' ' + L('เพิ่มกฎอัตโนมัติ') + '</button>' +
            '<button data-act="rename-section" data-section="' + esc(smSec) + '">' + I('pencil', 14) + ' ' + L('เปลี่ยนชื่อเซกชัน') + '</button>' +
            '<button data-act="move-section" data-delta="-1" data-section="' + esc(smSec) + '">' + I(smBoard ? 'arrowLeft' : 'arrowUp', 14) + ' ' + (smBoard ? L('ย้ายไปซ้าย') : L('เลื่อนขึ้น')) + '</button>' +
            '<button data-act="move-section" data-delta="1" data-section="' + esc(smSec) + '">' + I(smBoard ? 'arrowRight' : 'arrowDown', 14) + ' ' + (smBoard ? L('ย้ายไปขวา') : L('เลื่อนลง')) + '</button>' +
            '<button data-act="s4b-bulk-sec">' + I('plus', 14) + ' ' + L('เพิ่มหลายเซกชัน…') + '</button>' +
            '<button data-act="dup-section" data-section="' + esc(smSec) + '">' + I('copy', 14) + ' ' + L('ทำสำเนาเซกชัน…') + '</button>' +
            '<button data-act="delete-section" data-section="' + esc(smSec) + '">' + I('trash', 14) + ' ' + (smBoard ? L('ลบคอลัมน์') : L('ลบเซกชัน')) + '</button>';
        }
        if (smSec && S.can('write') && S.canInProject(state.route.id, 'edit')) {
          smh += '<div class="pop-sep"></div><button data-act="tt-pick" data-section="' + esc(smSec) + '">' + I('star', 14) + ' ' +
            L('เพิ่มงานจากเทมเพลต…') + '</button>' +
            '<button data-act="carry-over" data-section="' + esc(smSec) + '">' + I('arrowRight', 14) + ' ' + L('ยกงานค้างไปเซกชัน…') + '</button>';
        }
        openPop(el, smh);
        break;
      }
      /* Sprint 3 — เลื่อนงานที่เลยกำหนดไปวันเดียวกันรวดเดียว นับจำนวนครั้งที่เลื่อนต่องาน */
      case 'slip-overdue': {
        closePops();
        var spPid = state.route.id, spT = S.today();
        var spN = S.tasksInProject(spPid).filter(function (x) { return !x.task.completed && x.task.dueOn && x.task.dueOn < spT; }).length;
        if (!spN) { toast(L('ไม่มีงานที่เลยกำหนด')); break; }
        var spDow = new Date(spT + 'T00:00:00').getDay();
        var spMon = S.addDays(spT, ((8 - spDow) % 7) || 7);              // วันจันทร์ถัดไป
        var spNext = S.project(spPid).nextMeeting;      // วันประชุมถัดไปที่ตั้งไว้ (ถ้ายังไม่ถึง) มาเป็นตัวเลือกแรก
        askChoice(L('เลื่อนงานเลยกำหนดไปวันไหน'), L('{n} งานที่เลยกำหนดจะถูกเลื่อน และนับว่าเลื่อนแล้วหนึ่งครั้ง', { n: spN }),
          (spNext && spNext > spT ? [[L('วันประชุมครั้งถัดไป'), spNext]] : []).concat([
          [L('พรุ่งนี้'), S.addDays(spT, 1)], [L('วันจันทร์หน้า'), spMon], [L('อีก 7 วัน'), S.addDays(spT, 7)]
        ]).map(function (o) {
          return { label: o[0] + (R.fmtDate(o[1]) !== o[0] ? ' · ' + R.fmtDate(o[1]) : ''), run: function () {
            var moved = S.slipOverdue(spPid, o[1]);
            if (moved) toast(L('เลื่อน {n} งานแล้ว', { n: moved }), L('ย้อนกลับ'), 'undo');
          } };
        }));
        break;
      }
      /* Sprint 4 — เตือนงานไม่มีความเคลื่อนไหว: เลือกกี่วัน (ทำงานตอนมีคนเปิด Orbit เท่านั้น ยังไม่มีเซิร์ฟเวอร์รันให้ตลอด) */
      case 'stale-days': {
        closePops();
        var sdPid = state.route.id, sdCur = (S.project(sdPid) || {}).staleDays || 0;
        askChoice(L('เตือนงานไม่มีความเคลื่อนไหว'), L('แจ้งผู้รับผิดชอบเมื่องานไม่มีความเคลื่อนไหวเกินจำนวนวันที่ตั้ง (ตรวจตอนมีคนเปิด Orbit) ปัจจุบัน: {d}', { d: sdCur ? L('{n} วัน', { n: sdCur }) : L('ปิดการเตือน') }),
          [[0, L('ปิดการเตือน')], [7, L('7 วัน')], [14, L('14 วัน')], [30, L('30 วัน')]].map(function (o) {
            return { label: o[1], run: function () { if (S.setStaleDays(sdPid, o[0])) { toast(L('ตั้งเตือนงานไม่มีความเคลื่อนไหวแล้ว')); S.runStaleCheck(); } } };
          }).concat(R.s4bStaleMove ? [{ label: L('ย้ายงานไม่มีความเคลื่อนไหว 30 วันไปเซกชัน…'), run: function () { R.s4bStaleMove(sdPid); } }] : []));
        break;
      }
      case 'required-fields': closePops(); openModal(requiredFieldsModal(state.route.id)); break;
      case 'save-required-fields': {
        var rfIds = Array.prototype.map.call(document.querySelectorAll('.rf-cb:checked'), function (x) { return x.dataset.id; });
        if (S.setRequiredFields(state.route.id, rfIds)) { closeModal(); toast(L('บันทึกแล้ว')); }
        break;
      }
      case 'set-next-meeting': {
        closePops();
        var nmPid = state.route.id, nmCur = S.project(nmPid) && S.project(nmPid).nextMeeting;
        /* Pre-pilot A — ตัวเลือกวันที่จริง (ปฏิทินของเบราว์เซอร์) แทนช่องพิมพ์ ไม่ต้องเดาว่าอ่านวันที่แบบไหนได้ */
        askText(L('วันประชุมครั้งถัดไป'), nmCur || S.addDays(S.today(), 7), function (v) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '')) { toast(L('เลือกวันที่ก่อน')); return; }
          if (S.setNextMeeting(nmPid, v)) toast(L('ตั้งวันประชุมครั้งถัดไปเป็น {d} แล้ว', { d: R.fmtDate(v) }));
        }, { ok: L('บันทึก'), type: 'date' });
        break;
      }
      case 'new-meeting-page': {
        closePops();
        var nmpPid = state.route.id;
        var nmp = S.createMeetingPage(nmpPid);
        if (!nmp) { toast(L('สร้างหน้าไม่ได้ (สิทธิ์หรือครบจำนวนแล้ว)')); break; }
        pageRoute(nmpPid, nmp.id);
        toast(L('สร้าง “{t}” แล้ว', { t: nmp.title }), L('ย้อนกลับ'), 'undo');
        break;
      }
      /* Pre-pilot A — ยกงานที่ยังไม่เสร็จ (ทุกงาน ไม่ใช่แค่เลยกำหนด) จากเซกชันที่เลือกไปเซกชันยกยอด เห็นจำนวนก่อน */
      case 'carry-open': {
        closePops();
        var cpid = state.route.id, cpj = S.project(cpid);
        if (!cpj) break;
        var carrySec = L('ยกยอดไปครั้งหน้า');
        var cdest = (cpj.sections.filter(function (x) { return x.name === carrySec; })[0] || cpj.sections[cpj.sections.length - 1]).id;
        var chtml = '<h2>' + R.esc(L('ยกงานที่ยังไม่เสร็จไปประชุมครั้งหน้า')) + '</h2>' +
          '<p class="prj-note">' + R.esc(L('เลือกเซกชันที่จะยกงานที่ยังไม่เสร็จออกมา งานจะติดแท็ก “ยกมาจาก {d}” และย้อนกลับได้ในครั้งเดียว', { d: S.today() })) + '</p>' +
          '<div class="field" id="coSrc">' + cpj.sections.map(function (x) {
            return '<label class="apv4c-pick"><input type="checkbox" value="' + R.esc(x.id) + '"' + (x.id === cdest ? '' : ' checked') + '> <span>' + R.esc(x.name) + '</span></label>';
          }).join('') + '</div>' +
          '<div class="field"><label>' + R.esc(L('ยกไปที่เซกชัน')) + '</label><select id="coDest" class="inp">' + cpj.sections.map(function (x) {
            return '<option value="' + R.esc(x.id) + '"' + (x.id === cdest ? ' selected' : '') + '>' + R.esc(x.name) + '</option>';
          }).join('') + '</select></div><div class="modal-note" id="coCount"></div>' +
          '<div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
          '<button class="btn btn-primary" id="coGo" data-act="carry-open-go" data-id="' + R.esc(cpid) + '">' + L('ยกงาน') + '</button></div>';
        openModal(chtml);
        var coUpd = function () {
          var srcs = Array.prototype.map.call(document.querySelectorAll('#coSrc input:checked'), function (x) { return x.value; });
          var dst = document.getElementById('coDest').value;
          var n = S.openTasksInSections(cpid, srcs.filter(function (x) { return x !== dst; })).length;
          document.getElementById('coCount').textContent = n ? L('จะยกงาน {n} งาน', { n: n }) : L('ไม่มีงานที่ยังไม่เสร็จในเซกชันที่เลือก');
          document.getElementById('coGo').disabled = !n;
        };
        document.getElementById('coSrc').addEventListener('change', coUpd);
        document.getElementById('coDest').addEventListener('change', coUpd);
        coUpd();
        break;
      }
      case 'carry-open-go': {
        var cgSrcs = Array.prototype.map.call(document.querySelectorAll('#coSrc input:checked'), function (x) { return x.value; });
        var cgDest = document.getElementById('coDest').value;
        closeModal();
        var cgN = S.carryOpenToNext(id, cgSrcs, cgDest);
        if (cgN) toast(L('ยก {n} งานแล้ว', { n: cgN }), L('ย้อนกลับ'), 'undo');
        break;
      }
      /* Sprint 3 — ยกงานค้าง: ย้ายงานที่ยังไม่เสร็จในเซกชันนี้ไปเซกชันอื่นรวดเดียว (เช่น ประชุมครั้งก่อน → ครั้งนี้)
       * ย้อนกลับได้ในครั้งเดียว ใช้ตัวเดียวกับย้ายหลายงาน (bulkMoveSection) */
      case 'carry-over': {
        closePops();
        var coPid = state.route.id, coFrom = sectionId, coP = S.project(coPid);
        var coOpen = S.tasksInSection(coPid, coFrom).filter(function (x) { return !x.task.completed; })
          .map(function (x) { return x.task.id; });
        if (!coP) break;
        if (!coOpen.length) { toast(L('เซกชันนี้ไม่มีงานค้าง')); break; }
        askChoice(L('ยกงานค้างไปเซกชันไหน'), L('{n} งานที่ยังไม่เสร็จจะถูกย้ายไป', { n: coOpen.length }),
          coP.sections.filter(function (x) { return x.id !== coFrom; }).map(function (x) {
            return { label: x.name, run: function () {
              var moved = S.bulkMoveSection(coOpen, coPid, x.id);
              /* ติดแท็ก "ยกมาจาก <วันที่>" ให้รู้ว่างานนี้ค้างข้ามรอบมา (ประวัติการย้ายอยู่ในบันทึกงานตามเดิม) */
              var coTag = L('ยกมาจาก {d}', { d: S.today() });      // วันที่แบบ ISO ตายตัว (แท็กไม่ถูกแปลตามภาษา และ "วันนี้" จะไม่มีความหมายพรุ่งนี้)
              if (moved) S.batch('ติดแท็กงานที่ยกมา', null, function () {
                coOpen.forEach(function (tid) { var tk = S.task(tid); if (tk && (tk.tags || []).indexOf(coTag) < 0) S.updateTask(tid, { tags: (tk.tags || []).concat([coTag]) }, { quiet: true }); });
              });
              if (moved) toast(L('ย้าย {n} งานไป “{s}” แล้ว', { n: moved, s: x.name }), L('ย้อนกลับ'), 'undo');
            } };
          }));
        break;
      }
      case 'dup-section':
        closePops();
        openModal(dupSectionModal(state.route.id, sectionId));
        break;
      case 'do-dup-section': {
        var dsKeep = {};
        Array.prototype.forEach.call(document.querySelectorAll('.dsec-opt'), function (cb) { dsKeep[cb.dataset.k] = cb.checked; });
        var dsTo = (document.getElementById('dsecProject') || {}).value || state.route.id;
        var dsName = ((document.getElementById('dsecName') || {}).value || '').trim();
        if (dsTo !== state.route.id && !S.canInProject(dsTo, 'edit')) { denyToast(); break; }
        closeModal();
        var dres = S.duplicateSection(state.route.id, sectionId, { toProject: dsTo, name: dsName, keep: dsKeep });
        if (dres) {
          toast(dres.projectId === state.route.id
            ? L('ทำสำเนาเซกชันแล้ว ({n} งาน)', { n: dres.n })
            : L('ทำสำเนาไปที่ “{p}” แล้ว ({n} งาน)', { p: S.project(dres.projectId).name, n: dres.n }),
            L('ย้อนกลับ'), 'undo');
        }
        break;
      }

      /* --- แท็บมุมมองที่บันทึกไว้ --- */
      case 'open-sv': {
        closePops();
        var osv = S.savedView(state.route.id, id);
        if (!osv) break;
        state.route = { type: 'project', id: state.route.id, view: S.viewAlias(osv.kind || 'list'), sv: osv.id };
        state.ganttScroll = null;
        clearSel();
        renderAll();
        break;
      }
      case 'tab-menu': {
        e.stopPropagation();
        if (popIsOpenFor(el)) { closePops(); break; }
        openPop(el, tabMenu(state.route.id, el.dataset.key || null));
        break;
      }
      /* Add tab — เปิดหน้าของแท็บแบบหน้าเอกสาร / สื่อฝัง */
      case 'open-pgtab':
        state.route = { type: 'project', id: state.route.id, view: 'pages', page: id };
        clearSel();
        renderAll();
        break;
      case 'open-emtab':
        state.route = { type: 'project', id: state.route.id, view: 'embed', embed: id };
        clearSel();
        renderAll();
        break;
      case 'tab-add': {
        closePops();
        var taKind = el.dataset.kind, taPid = id || state.route.id;
        if (S.viewHidden(taKind)) { flagOff(taKind === 'embed' ? 'embeds' : taKind); break; }
        if (taKind === 'embed') {
          openModal('<h2>' + L('ฝังเนื้อหา') + '</h2><p class="prj-note">' +
            esc(L('วางลิงก์ https ของ YouTube, Google Docs/Sheets/Slides, Figma, Miro, Loom, Canva หรือ Microsoft 365 — ลิงก์แชร์ปกติจะถูกแปลงเป็นลิงก์ฝังให้เอง')) + '</p>' +
            '<div class="field"><label>' + L('ลิงก์') + ' *</label><input id="embUrl" placeholder="https://…"></div>' +
            '<div class="field"><label>' + L('ชื่อแท็บ') + '</label><input id="embName" maxlength="60" placeholder="' + esc(L('ไม่ใส่ = ใช้ชื่อเว็บไซต์')) + '"></div>' +
            '<div id="embErr"></div><div class="modal-acts"><button class="btn" data-act="close-modal">' + L('ยกเลิก') + '</button>' +
            '<button class="btn btn-primary" data-act="tab-embed-save" data-id="' + esc(taPid) + '">' + L('ฝัง') + '</button></div>');
          setTimeout(function () { var u = document.getElementById('embUrl'); if (u) u.focus(); }, 30);
          break;
        }
        var ta = S.addTab(taPid, taKind);
        if (!ta.ok) {
          toast(ta.reason === 'max' ? L('เพิ่มแท็บไม่ได้ เพราะครบจำนวนสูงสุดแล้ว') : L('เฉพาะคนที่แก้โครงสร้างโปรเจกต์ได้จึงเพิ่มแท็บได้'));
          break;
        }
        state.route = ta.how === 'saved' ? { type: 'project', id: taPid, view: ta.kind, sv: ta.key }
          : ta.how === 'page' ? { type: 'project', id: taPid, view: 'pages', page: ta.key }
          : { type: 'project', id: taPid, view: ta.key };
        state.ganttScroll = null;
        clearSel();
        renderAll();
        if (ta.how !== 'open') toast(L('เพิ่มแท็บแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'tab-embed-save': {
        if (flagOff('embeds')) break;
        var er = S.addEmbed(id, (document.getElementById('embName') || {}).value, (document.getElementById('embUrl') || {}).value);
        if (!er.ok) {
          var emsg = { https: L('ต้องเป็นลิงก์ https'), invalid: L('ลิงก์ไม่ถูกต้อง'), max: L('ครบจำนวนสื่อฝังแล้ว'), perm: L('คุณแก้โปรเจกต์นี้ไม่ได้'),
            host: L('ฝังได้เฉพาะ Google Docs/Sheets/Slides, Figma, Miro, Loom, YouTube, Canva และ Microsoft 365/SharePoint') }[er.reason] || L('ฝังไม่ได้');   // L4
          var ebox = document.getElementById('embErr');
          if (ebox) ebox.innerHTML = '<div class="att-err">' + I('alert', 14) + '<span>' + esc(emsg) + '</span></div>';
          break;
        }
        closeModal();
        state.route = { type: 'project', id: id, view: 'embed', embed: er.embed.id };
        renderAll();
        toast(L('เพิ่มแท็บแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'tab-rename': {
        closePops();
        var trPid = state.route.id, trKey = el.dataset.key;
        var trTab = S.projectTabs(trPid).filter(function (x) { return x.key === trKey; })[0];
        if (!trTab) break;
        askText(L('เปลี่ยนชื่อแท็บ'), trTab.custom ? trTab.label : L(trTab.label), function (nv) {
          if (nv && S.renameTab(trPid, trKey, nv)) renderAll();
        });
        break;
      }
      case 'tab-dup': {
        closePops();
        var tdc = S.duplicateTab(state.route.id, el.dataset.key);
        if (!tdc) { toast(L('ทำสำเนาแท็บไม่ได้')); break; }
        state.route = { type: 'project', id: state.route.id, view: tdc.kind || 'list', sv: tdc.id };
        renderAll();
        toast(L('ทำสำเนาแท็บแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'tab-move':
        closePops();
        S.moveTab(state.route.id, el.dataset.key, +el.dataset.d);
        break;
      case 'tab-del': {
        closePops();
        var tlPid = state.route.id, tlKey = el.dataset.key;
        var tlTab = S.projectTabs(tlPid).filter(function (x) { return x.key === tlKey; })[0];
        if (!tlTab) break;
        if (!S.removeTab(tlPid, tlKey)) { toast(L('ต้องเหลืออย่างน้อยหนึ่งแท็บ')); break; }
        delete state.svWork[tlKey];
        var tlLeft = S.projectTabs(tlPid);
        var tlHere = state.route.sv === tlKey || state.route.page === tlKey || state.route.embed === tlKey ||
          (tlTab.type === 'view' && state.route.view === tlKey && !state.route.sv);
        if (tlHere && tlLeft.length) {
          var tn = tlLeft[0];
          state.route = tn.type === 'sv' ? { type: 'project', id: tlPid, view: tn.kind || 'list', sv: tn.id }
            : tn.type === 'page' ? { type: 'project', id: tlPid, view: 'pages', page: tn.id }
            : tn.type === 'embed' ? { type: 'project', id: tlPid, view: 'embed', embed: tn.id }
            : { type: 'project', id: tlPid, view: tn.id };
        }
        renderAll();
        toast(L('ลบแท็บแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'tab-default': {
        closePops();
        S.setDefaultTab(state.route.id, el.dataset.tab);
        toast(L('ตั้งเป็นมุมมองเริ่มต้นของโปรเจกต์แล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'sv-menu': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var smCan = !!el.dataset.can, smBase = id === '__base';
        openPop(el,
          (smCan ? '<button data-act="' + (smBase ? 'sv-save-base' : 'sv-update') + '" data-id="' + R.esc(id) + '">' + I('users', 14) +
            '<span class="grow">' + L('บันทึกให้ทุกคนในโปรเจกต์') + '</span></button>' : '') +
          (S.can('structure') ? '<button data-act="save-view">' + I('plus', 14) + '<span class="grow">' + L('บันทึกเป็นแท็บใหม่') + '</span></button>' : '') +
          '<div class="pop-sep"></div><button data-act="' + (smBase ? 'reset-view' : 'sv-discard') + '" data-id="' + R.esc(id) + '">' +
          I('close', 14) + '<span class="grow">' + L('ล้างการเปลี่ยนแปลง') + '</span></button>');
        break;
      }
      case 'sv-save-base': {
        closePops();
        if (!S.canStructureProject(state.route.id)) { toast(L('บันทึกไม่ได้')); break; }
        S.setProjectViewDefault(state.route.id, state.route.view, viewFor(state.route.id));
        refreshView();
        toast(L('บันทึกแล้ว ทุกคนในโปรเจกต์จะเห็นแบบนี้'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'sv-update': {
        closePops();
        var usv = S.savedView(state.route.id, id);
        if (!usv || !state.svWork[id]) break;
        S.updateSavedView(state.route.id, id, state.svWork[id]);
        delete state.svWork[id];
        toast(L('บันทึกแท็บ “{n}” แล้ว ทุกคนจะเห็นแบบนี้', { n: usv.name }), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'sv-discard':
        closePops();
        delete state.svWork[id];
        refreshView();
        break;
      case 'reset-view':
        if (state.route.sv) delete state.svWork[state.route.sv];
        else state.views[state.route.id] = S.projectViewDefault(state.route.id, state.route.view);
        refreshView();
        break;
      case 'save-view': {
        /* บันทึกเป็นแท็บใหม่ของโปรเจกต์ ใช้ชื่อในแผงตัวเลือกถ้าเปิดอยู่ ไม่งั้นถาม */
        var svPid = state.route.id, svKind = state.route.view;
        var p0 = S.project(svPid);
        if (p0.savedViews.length >= S.SV_MAX) { toast(L('มีแท็บครบ {n} แท็บแล้ว ลบแท็บเก่าก่อน', { n: S.SV_MAX })); break; }
        var panelOpen = optOpen();
        var iEl = panelOpen ? document.getElementById('gvName') : null;
        var icEl = panelOpen ? document.getElementById('gvIcon') : null;
        var ic = (icEl && icEl.value.trim()) || state.viewIcon || '📊';
        var doSave = function (nm) {
          var sv = S.saveView(svPid, nm, viewFor(svPid), ic, svKind);
          if (!sv) { toast(L('บันทึกไม่ได้')); return; }
          state.viewIcon = ic;
          state.route = { type: 'project', id: svPid, view: sv.kind, sv: sv.id };
          delete state.svWork[sv.id];
          closeOpts();
          renderAll();
          toast(L('บันทึกเป็นแท็บ “{n}” แล้ว', { n: sv.name }), L('ย้อนกลับ'), 'undo');
        };
        var nm0 = iEl ? iEl.value.trim() : '';
        if (nm0) doSave(nm0);
        else askText(L('ตั้งชื่อแท็บใหม่'), '', function (v) {
          if (!v) { toast(L('ยังไม่ได้ตั้งชื่อมุมมอง')); return; }
          doSave(v);
        });
        break;
      }
      case 'load-view':
        /* ปุ่มรุ่นเก่า — ตอนนี้แท็บที่บันทึกไว้เปิดจากแถบแท็บ */
        closePops();
        if (S.savedView(state.route.id, id)) {
          state.route = { type: 'project', id: state.route.id, view: S.savedView(state.route.id, id).kind, sv: id };
          renderAll();
        }
        break;

      /* --- รูปปกของการ์ด --- */
      case 'set-cover':
      case 'clear-cover':
        if (S.setCover(id, act === 'set-cover' ? el.dataset.att : null)) {
          toast(act === 'set-cover' ? L('ตั้งเป็นรูปปกแล้ว') : L('เอารูปปกออกแล้ว'), L('ย้อนกลับ'), 'undo');
        }
        break;

      /* --- task basics --- */
      case 'toggle': toggleDone(id); break;
      case 'bcol-more': boardLoadMore(el); break;
      case 'card-rename': {        // บอร์ดแบบ Asana — ปุ่มดินสอมุมขวาบนของการ์ด = เปลี่ยนชื่อตรงนั้น (เหมือนดับเบิลคลิกชื่อ)
        e.stopPropagation();
        var crCard = el.closest('.card');
        var crNm = crCard && crCard.querySelector('[data-dbl="rename"]');
        if (crNm) cardRename(crNm);
        break;
      }
      case 'open-task': {
        /* Shift+คลิก = เลือกช่วงจากแถวที่เลือกล่าสุด  Ctrl/⌘+คลิก = เลือกทีละแถว (ไม่เปิดแผงงาน) */
        var rowEl = el.closest('.tr, .card, .row, .g-lrow.g-task, .g-bar, .g-ms');
        if (rowEl && (e.shiftKey || e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          if (e.shiftKey && state.selAnchor) selectRange(state.selAnchor, id);
          else {
            if (state.sel[id]) delete state.sel[id]; else state.sel[id] = true;
            state.selAnchor = id;
            updateSelectionUI(id);
          }
          setCursor(id);
          break;
        }
        if (rowEl) { state.selAnchor = id; setCursor(id); }
        openTask(id);
        break;
      }
      case 'close-drawer': closeDrawer(); break;
      case 'select-task':
        e.stopPropagation();
        if (e.shiftKey && state.selAnchor && state.selAnchor !== id) { selectRange(state.selAnchor, id); break; }
        if (state.sel[id]) delete state.sel[id];
        else state.sel[id] = true;
        state.selAnchor = id;
        setCursor(id);
        updateSelectionUI(id);
        break;
      case 'search-sel-all': {      // UX ธ.ค. ข้อ 9 — เลือกผลค้นหาทั้งหมด แล้วมอบหมายใหม่ทีเดียวจากแถบคำสั่ง
        var ssIds = Array.prototype.map.call($view.querySelectorAll('.list-wrap .row[data-id]'), function (n) { return n.dataset.id; })
          .filter(function (x, i, arr) { return x && arr.indexOf(x) === i; });
        var ssAll = ssIds.length && ssIds.every(function (x) { return state.sel[x]; });
        if (ssAll) clearSel(); else ssIds.forEach(function (x) { state.sel[x] = true; });
        renderViewBody();
        break;
      }
      case 'task-menu': openTaskMenu(el, id); break;
      case 'go-trash':
        closeModal();
        state.route = { type: 'trash' };
        clearSel();
        renderAll();
        break;
      case 'dup-task': openModal(dupModal(id)); break;
      case 'do-dup': {
        var dopt = { name: (document.getElementById('dupName') || {}).value };
        if (!dopt.name || !dopt.name.trim()) { toast(L('ใส่ชื่องานก่อน')); break; }
        dopt.name = dopt.name.trim();
        Array.prototype.forEach.call(document.querySelectorAll('.dup-opt'), function (cb) {
          dopt[cb.dataset.k] = cb.checked;
        });
        closeModal();
        var c = S.duplicateTask(id, dopt);
        if (c) { openTask(c.id); toast(L('คัดลอกงานแล้ว'), L('ย้อนกลับ'), 'undo'); }   // Sprint 1B — ถูกปฏิเสธ = ไม่บอกว่าสำเร็จ
        break;
      }
      case 'task-tags': {
        /* แท็กย้ายออกจากแผงงานมาอยู่ในเมนู ⋯ — ปิดเมนูแล้วเปิดตัวเลือกแท็กเดิมที่ปุ่มเมนูของแผง */
        closeModal();
        var tgAnchor = (state.openTaskId === id && $drawer && $drawer.querySelector('[data-act="task-menu"]')) ||
          document.querySelector('[data-act="task-menu"]') || document.body;
        openPop(tgAnchor, tagMenu(id, ''));
        var tqj = document.getElementById('tagQ');
        if (tqj) tqj.focus();
        break;
      }
      case 'followup': openModal(followUpModal(id)); break;
      case 'do-followup': {
        var fuName = ((document.getElementById('fuName') || {}).value || '').trim();
        var fuDue = (document.getElementById('fuDue') || {}).value || null;
        closeModal();
        var fu = S.createFollowUp(id, fuName, fuDue);
        if (fu) { openTask(fu.id); toast(L('สร้างงานติดตามผลแล้ว'), L('ย้อนกลับ'), 'undo'); }
        break;
      }
      case 'merge-task': if (flagOff('taskExtras')) break; openModal(taskPickModal(id, 'merge')); break;
      case 'make-subtask': openModal(taskPickModal(id, 'parent')); break;
      case 'do-merge': {
        var mt = el.dataset.target;
        closeModal();
        if (S.mergeDuplicate(id, mt)) {
          openTask(mt);
          toast(L('รวมงานซ้ำแล้ว'), L('ย้อนกลับ'), 'undo');
        } else if (!justDenied()) toast(L('รวมไม่ได้ — งานที่เลือกเป็นงานย่อยของงานนี้'));
        break;
      }
      case 'do-make-subtask': {
        var pt = el.dataset.target;
        closeModal();
        if (S.setParent(id, pt)) {
          renderAll();
          toast(L('ย้ายเป็นงานย่อยแล้ว'), L('ย้อนกลับ'), 'undo');
        } else if (!justDenied()) toast(L('ย้ายไม่ได้ — งานที่เลือกเป็นงานย่อยของงานนี้อยู่แล้ว'));
        break;
      }
      case 'promote-task':
        closeModal();
        if (S.promoteSubtask(id)) {
          renderAll();
          toast(L('ย้ายออกเป็นงานหลักแล้ว'), L('ย้อนกลับ'), 'undo');
        }
        break;
      case 'stop-recur':
        closeModal();
        S.updateTask(id, { recur: null });
        toast(L('หยุดทำซ้ำแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      case 'recur-day': {
        var rt0 = S.task(state.openTaskId);
        if (!rt0 || !rt0.recur) break;
        var rd = (rt0.recur.days || []).slice(), dnum = +el.dataset.d;
        var at0 = rd.indexOf(dnum);
        if (at0 >= 0) rd.splice(at0, 1); else rd.push(dnum);
        rd.sort();
        var rdp = { recur: { freq: 'weekly', interval: rt0.recur.interval || 1, days: rd } };
        if (!rt0.dueOn) rdp.dueOn = S.firstRecurDate(rdp.recur, rt0.startOn);     // Sprint 1C — รอบแรกขึ้นปฏิทิน
        S.updateTask(rt0.id, rdp);
        break;
      }
      case 'fit-parent-dates':
        if (S.fitParentDates(id)) toast(L('ขยายวันของงานนี้ให้ครอบงานย่อยแล้ว'), L('ย้อนกลับ'), 'undo');
        else toast(L('วันของงานนี้ครอบงานย่อยอยู่แล้ว'));
        break;
      case 'sub-mine':
        state.subView.mine = !state.subView.mine;
        renderDrawer();
        break;
      case 'sub-hide-done':
        state.subView.hideDone = !state.subView.hideDone;
        renderDrawer();
        break;
      case 'assign-copies':
        closePops();
        openModal(assignCopiesModal(id));
        break;
      case 'do-assign-copies': {
        var who = Array.prototype.map.call(
          document.querySelectorAll('.ac-user:checked'), function (cb) { return cb.value; });
        if (!who.length) { toast(L('เลือกอย่างน้อยหนึ่งคน')); break; }
        closeModal();
        var acId = id;
        /* Sprint 1B — สำเนาอยู่โปรเจกต์เดียวกับต้นฉบับ มอบให้คนนอกโปรเจกต์ปิด = ให้เขาเห็นงาน ถามก่อน */
        confirmReveal(acId, who, function () {
          var made = S.assignCopies(acId, who);
          if (made.length || !justDenied()) toast(L('มอบหมายแล้ว สร้างสำเนา {n} งาน', { n: made.length }), L('ย้อนกลับ'), 'undo');
        });
        break;
      }
      case 'trash-restore': {
        var rs = S.restoreTrash(id);
        if (!rs.ok) { toast(L(rs.reason)); break; }
        toast(L('กู้คืนแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'trash-purge': {
        var tpId = id;
        askConfirm(L('ลบถาวร?'), L('กู้คืนจากถังขยะไม่ได้อีก (ยังกด Ctrl+Z ได้ก่อนรีเฟรชหน้า)'), function () {
          if (S.purgeTrash(tpId)) toast(L('ลบถาวรแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('ลบถาวร') });
        break;
      }
      case 'field-format':
        closePops();
        openModal(fieldFormatModal(state.route.id, el.dataset.field));
        break;
      case 'do-field-format':
        S.setFieldFormat(projectId, el.dataset.field, readNumberFormat());
        closeModal();
        toast(L('ตั้งรูปแบบตัวเลขแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      case 'toggle-milestone': {
        closeModal();
        var tmT = S.task(id);
        if (!tmT) break;
        var tmMs = tmT.type !== 'milestone';
        if (S.setTaskType(id, tmMs ? 'milestone' : 'task')) toast(L('เปลี่ยนชนิดงานแล้ว'), L('ย้อนกลับ'), 'undo');   // ข้อความเดียวกับเมนูเลือกหลายงาน
        else denyToast();
        break;
      }
      case 'copy-link': {
        var base = global.location.href.split('#')[0];
        copyText(base + '#/task/' + id, L('คัดลอกลิงก์แล้ว'));
        closeModal();
        break;
      }
      case 'save-template': openModal(ttSaveModal(id)); break;
      case 'delete-task': {
        var tk2 = S.task(id);
        if (!tk2) break;
        /* ถามยืนยันตามที่ผู้ใช้ตั้งไว้ ปิดได้เพราะลบงานย้อนกลับได้ด้วย Ctrl+Z อยู่แล้ว
         * ใช้หน้าต่างของแอปเอง confirm() ของเบราว์เซอร์ถูกบล็อกเงียบในหน้าที่ถูก sandbox */
        var delId = id;
        var doDelete = function () {
          if (state.openTaskId === delId) state.openTaskId = null;
          closeModal();
          S.deleteTask(delId);
          toast(L('ย้ายงานไปถังขยะแล้ว'), L('ย้อนกลับ'), 'undo');
        };
        if (S.pref('confirmDelete')) {
          askConfirm(L('ลบงาน “{t}” ?', { t: tk2.name }),
            L('งานจะไปอยู่ในถังขยะ {n} วัน กู้คืนได้จากถังขยะ หรือกด “ย้อนกลับ” / Ctrl+Z ทันที',
            { n: S.TRASH_DAYS }), doDelete, { ok: L('ลบ') });
        } else doDelete();
        break;
      }
      case 'ask-ok': {
        var fn = pendingAsk;
        var val = (document.getElementById('askInput') || {}).value;
        pendingAsk = null;
        askBack = null;                 // ตกลงแล้ว ไม่ใช่การยกเลิก ไม่ต้องกลับหน้าต่างเดิม
        closeModal();
        if (fn) fn(val == null ? null : String(val).trim());
        break;
      }
      case 'ask-choice': {
        var cf = askChoiceFns[+el.dataset.i];
        askChoiceFns = [];
        askBack = null;                 // เลือกทางแล้ว ไม่ใช่การยกเลิก ไม่ต้องกลับหน้าต่างเดิม
        closeModal();
        if (cf) cf();
        break;
      }

      case 'quick-add': {
        var qp = S.project(state.route.id);
        if (!qp) break;
        if (addTop()) break;               // Inline add — พิมพ์ในรายการเลย; หน้าต่างถามชื่อเหลือไว้เป็นทางสำรอง
        var qaCtx = { projectId: qp.id, sectionId: qp.sections[0].id };
        askText(L('ชื่องานใหม่'), '', function (v) {
          if (!v) return;
          var qsel = document.getElementById('qaSec');
          var qpz = quickParse(v, qp.id);
          var qaSecId = qpz.sectionId || (qsel && qsel.value) || qaCtx.sectionId;
          var nt = S.createTask(ganttAutoDate(qpz.attrs, qp.id, qaSecId), qp.id, qaSecId);
          if (nt) openTask(nt.id);          // Sprint 1B — ถูกด่านสร้างงานปฏิเสธ = null (ขึ้นข้อความแล้ว)
        }, { ok: L('เพิ่มงาน'), pasteCtx: qaCtx,
             note: L('วางข้อความหลายบรรทัดเพื่อสร้างหลายงานพร้อมกัน') });
        quickHint(qp.id);
        /* Sprint 4b — เลือกเซกชันก่อนเพิ่ม (ค่าเริ่มต้น = เซกชันแรก) */
        var qaIn = document.getElementById('askInput');
        if (qaIn && qp.sections.length > 1) {
          var qaBox = document.createElement('div');
          qaBox.className = 'field';
          qaBox.innerHTML = '<label>' + L('เซกชัน') + '</label><select id="qaSec">' + qp.sections.map(function (s) {
            return '<option value="' + R.esc(s.id) + '">' + R.esc(s.name) + '</option>';
          }).join('') + '</select>';
          qaIn.parentNode.parentNode.insertBefore(qaBox, qaIn.parentNode.nextSibling);
          document.getElementById('qaSec').addEventListener('change', function (ev) { qaCtx.sectionId = ev.target.value; });
        }
        break;
      }
      case 'inline-add': inlineAdd(el, sectionId); break;
      case 'inline-add-top': inlineAddTop(el, sectionId); break;
      case 'sub-add-row': subAddRow(el); break;
      case 'sub-edit': {
        /* คลิกชื่องานย่อยแล้วแก้ในที่ — Enter/ออกจากช่อง = บันทึก, Esc = ยกเลิก, ว่าง = คงชื่อเดิม */
        if (el.tagName === 'INPUT') break;
        var seId = el.dataset.id, seOld = (S.task(seId) || {}).name || '';
        var seIn = document.createElement('input');
        seIn.className = 'sub-name-inp'; seIn.value = seOld; seIn.setAttribute('aria-label', L('ชื่องานย่อย'));
        el.replaceWith(seIn); seIn.focus(); seIn.select();
        var seDone = false;
        var seFin = function (save) {
          if (seDone) return; seDone = true;
          var nv = seIn.value.trim();
          if (save && nv && nv !== seOld) {
            var seA = subQuick(seId, nv);   // @ชื่อ วันที่ ในชื่อ
            S.updateTask(seId, seA);
          }
          renderAll();
        };
        seIn.addEventListener('keydown', function (ke) {
          if (ke.key === 'Enter') { ke.preventDefault(); ke.stopPropagation(); seFin(true); }
          else if (ke.key === 'Escape') { ke.preventDefault(); ke.stopPropagation(); seFin(false); }
        });
        seIn.addEventListener('blur', function () { seFin(true); });
        break;
      }

      /* --- pickers --- */
      case 'pick-assignee': {
        if (popIsOpenFor(el)) { closePops(); break; }
        /* งานเดียวกันที่ทุกคนต้องทำคนละชิ้น เช่น "ส่งรายงานประจำเดือน" — Asana เรียกว่ามอบสำเนา (อยู่ท้ายตัวเลือก) */
        openAssigneePop(el, state.openTaskId, 'set-assignee');
        break;
      }
      case 'set-assignee': {
        closePops();
        var saId = id, saU = el.dataset.user || null;
        confirmReveal(saId, [saU], function () { S.updateTask(saId, { assigneeId: saU }); });   // Sprint 1B
        break;
      }
      case 'pick-priority': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var qh = '';
        S.PRIORITIES.forEach(function (p) {
          qh += '<button data-act="set-priority" data-id="' + R.esc(state.openTaskId) +
            '" data-p="' + p.id + '"><span style="width:9px;height:9px;border-radius:50%;background:' +
            p.color + ';display:inline-block"></span> ' + p.label + '</button>';
        });
        openPop(el, qh);
        break;
      }
      case 'set-priority':
        closePops();
        S.updateTask(id, { priority: el.dataset.p });
        break;
      case 'set-approval': {
        /* Sprint 1B — กดได้เฉพาะผู้อนุมัติ (ผู้รับผิดชอบ) ปฏิเสธต้องถามก่อน เพราะงานปิดทันทีและแจ้งคนขอ */
        var apT = S.task(id);
        if (!apT) break;
        if (!S.canApprove(id)) {
          var apU = S.user(apT.assigneeId);
          toast(apU ? L('เฉพาะผู้อนุมัติ ({who}) ที่ตัดสินงานนี้ได้', { who: apU.name })
                    : L('เลือกผู้อนุมัติก่อน แล้วผู้อนุมัติจึงตัดสินได้'));
          break;
        }
        apvDecide(id, el.dataset.v);       // 4c - ผ่านตัวตัดสินกลาง (ลงประวัติ + หลายผู้อนุมัติ)
        break;
      }
      case 'approval-resubmit':
        if (S.resubmitApproval(id)) toast(L('ส่งขออนุมัติอีกครั้งแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      /* ส่วน "ผู้ติดตาม" ในเนื้อแผง (pick-follower / do-follow / remove-follower) เอาออกแล้ว (ธ.ค. 2026)
       * เพิ่ม/เอาออกผ่านหน้าต่างผู้ร่วมงานบนหัวแผง (collab-*) ซึ่งถามก่อนให้คนนอกโปรเจกต์ส่วนตัวเห็นงานเหมือนเดิม */
      case 'toggle-follow':
        if (el.closest('#modal')) closeModal();        // จากเมนู ⋯ — ป้ายในเมนูจะได้ไม่ค้างค่าเดิม
        S.toggleFollower(id, S.db.currentUserId);
        toast(S.task(id) && S.task(id).followers.indexOf(S.db.currentUserId) >= 0
          ? L('ติดตามงานนี้แล้ว') : L('เลิกติดตามงานนี้แล้ว'));
        break;

      /* --- หัวแผงแบบ Asana: ผู้ร่วมงาน แชร์ คัดลอกลิงก์ --- */
      case 'collab-open':
        /* กดรูปซ้ำ = ปิด (หน้าต่างยึดกับกลุ่มรูป ไม่ใช่ตัวปุ่ม จึงเช็กจากหน้าต่างที่เปิดอยู่) */
        if (el.closest('.dw-head') && document.querySelector('.pop.collab-pop:not(.share-pop)')) { closePops(); break; }
        openCollabPop(id, false);
        break;
      case 'collab-add': openCollabPop(id, true); break;
      case 'collab-do-add': {
        var caU = el.dataset.user, caId = id, caT = S.task(id);
        closePops();
        if (!caT || caT.followers.indexOf(caU) >= 0) { openCollabPop(caId, true); break; }
        /* เพิ่มผู้ร่วมงาน = ให้เห็นงาน ถามก่อนถ้าเป็นคนนอกโปรเจกต์ส่วนตัว (ทางเดียวกับผู้ติดตาม) */
        confirmReveal(caId, [caU], function () {
          S.toggleFollower(caId, caU);
          openCollabPop(caId, true);
        });
        break;
      }
      case 'collab-remove':
        S.toggleFollower(id, el.dataset.uid);
        openCollabPop(id, false);
        break;
      case 'collab-follow':
        S.toggleFollower(id, S.db.currentUserId);
        openCollabPop(id, false);
        break;
      case 'task-share': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var shAt = el;
        if (el.closest('#modal') || el.closest('.task-menu-pop')) {   // จากเมนู ⋯ — ยึดกับรูปผู้ร่วมงานบนหัวแผงแทน
          closeModal();
          shAt = $drawer.querySelector('.dw-collab') || $drawer.querySelector('.dw-head');
          if (!shAt) break;
        }
        var shPop = openPop(shAt, R.sharePop(id));
        if (shPop) {
          shPop.classList.add('collab-pop', 'share-pop');
          shPop.setAttribute('role', 'dialog');
          shPop.setAttribute('aria-label', L('แชร์งานนี้'));
          keepInView(shPop, shAt.getBoundingClientRect());      // กว้างขึ้นหลังใส่คลาส — ดันกลับเข้าจออีกรอบ
        }
        break;
      }
      case 'copy-task-link':
        closePops();
        copyText(global.location.href.split('#')[0] + '#/task/' + id, L('คัดลอกลิงก์แล้ว'));
        break;
      case 'toggle-like':
        if (flagOff('taskExtras')) break;
        if (el.closest('#modal')) closeModal();        // จากเมนู ⋯
        S.toggleLike(id);
        break;

      /* --- dependencies --- */
      case 'add-dependency': openModal(dependencyModal(id)); break;
      case 'do-add-dependency':
        if (S.addDependency(id, el.dataset.blocker)) {
          refreshDepModal(id);           // อยู่หน้าต่างเดิม เห็นรายการใหม่ทันที เพิ่มต่อได้
          toast(L('เพิ่มลำดับก่อนหลังแล้ว'), L('ย้อนกลับ'), 'undo');
        } else {
          toast(L('เพิ่มไม่ได้ — จะทำให้เกิดการรอวนกัน'));
        }
        break;
      case 'remove-dependency':
        closePops(); R.depSel = null;
        S.removeDependency(id, el.dataset.blocker);
        refreshDepModal();
        toast(L('ลบลำดับแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      case 'dep-open-task':
        closeModal();
        openTask(id);
        break;
      case 'dep-open': openModal(dependencyModal(id)); break;
      case 'est-open': {
        if (flagOff('timesheets')) break;
        var esT = S.task(id), esId = id;
        if (!esT) break;
        askText(L('เวลาประมาณ'), S.fmtMinutes(esT.estimate) || '', function (v) {
          var m = v ? S.parseDuration(v) : null;
          if (v && m == null) { toast(L('ใส่ระยะเวลาให้ถูกต้อง เช่น 1h 30m')); return; }
          if (S.setEstimate(esId, m)) toast(m ? L('ตั้งเวลาประมาณ {v} แล้ว', { v: S.fmtMinutes(m) }) : L('ล้างเวลาประมาณแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { placeholder: L('เช่น 2h 30m'), note: L('เว้นว่างแล้วกดตกลงเพื่อล้างเวลาประมาณ') });
        break;
      }

      /* --- attachments --- */
      case 'add-attachment': openModal(attachmentModal(id)); break;
      case 'pick-file': {
        var fi2 = document.getElementById('atFile');
        if (fi2) fi2.click();
        break;
      }
      case 'remove-attachment': S.removeAttachment(id, el.dataset.att); break;

      /* --- tags --- */
      /* ---- แท็ก ----
       *
       * เดิมเป็นกล่อง prompt ของเบราว์เซอร์ ต้องพิมพ์ชื่อใหม่ทุกครั้ง
       * สะกดต่างกันนิดเดียวก็กลายเป็นคนละแท็ก แล้วกรองไม่เจอ
       * เปลี่ยนเป็นเมนูที่เห็นแท็กที่มีอยู่แล้วทั้งหมด เลือกจากของเดิมได้เลย
       * และพิมพ์สร้างใหม่ได้ในช่องเดียวกันถ้ายังไม่มี */
      case 'add-tag':
        if (popIsOpenFor(el)) { closePops(); break; }
        openPop(el, tagMenu(id, ''));
        var tqi = document.getElementById('tagQ');
        if (tqi) tqi.focus();
        break;
      /* ตั้งวันของงานย่อยจากแถวนั้นเลย ไม่ต้องเปิดเข้าไปในงานย่อย
       * เปิดทั้งวันเริ่มและกำหนดส่งพร้อมกัน เพราะคนตั้งสองอย่างนี้พร้อมกันเสมอ */
      case 'sub-dates': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var sd = S.task(id);
        if (!sd) break;
        e.stopPropagation();
        openTaskDatePicker(el, id, 'due');      // ใช้ปฏิทินตัวเดียวกับตารางรายการ
        break;
      }
      case 'sub-assign': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var ah = '<button data-act="set-sub-assignee" data-id="' + R.esc(id) +
          '" data-user="">' + R.avatar(null) + ' ' + L('ยังไม่มอบหมาย') + '</button>';
        S.orgPeople().forEach(function (u) {
          ah += '<button data-act="set-sub-assignee" data-id="' + R.esc(id) +
            '" data-user="' + R.esc(u.id) + '">' + R.avatar(u, 'sm') + ' ' +
            R.esc(u.name) + '</button>';
        });
        openPop(el, ah);
        break;
      }
      case 'set-sub-assignee': {
        closePops();
        var ssaId = id, ssaU = el.dataset.user || null;
        confirmReveal(ssaId, [ssaU], function () {       // Sprint 1B
          S.updateTask(ssaId, { assigneeId: ssaU });
          renderAll();
        });
        break;
      }

      case 'pick-tag': {
        var pt = S.task(id);
        var nt = (el.dataset.tag || '').trim();
        if (pt && nt && pt.tags.indexOf(nt) < 0) {
          S.updateTask(id, { tags: pt.tags.concat([nt]) });
        }
        closePops();
        break;
      }

      /* --- multi-homing --- */
      case 'add-home': openModal(addHomeModal(id)); break;
      case 'dpk-pick': {          // UX ธ.ค. ข้อ 22 — เลือกปลายทางในตัวเลือกแบบค้นหาได้
        var dpkBox = el.closest('.dpk'), dpkIn = dpkBox && document.getElementById(dpkBox.dataset.for);
        if (!dpkIn) break;
        dpkIn.value = el.dataset.v || '';
        Array.prototype.forEach.call(dpkBox.querySelectorAll('.dpk-opt'), function (o) {
          var on = o === el;
          o.classList.toggle('on', on);
          o.setAttribute('aria-selected', String(on));
          var ck = o.querySelector('.dpk-ck');
          if (on && !ck) o.insertAdjacentHTML('beforeend', '<span class="dpk-ck">' + I('check', 13) + '</span>');
          else if (!on && ck) ck.remove();
        });
        break;
      }
      case 'do-add-home': {
        var ahV = projectId ? projectId + '|' : ((document.getElementById('ahTarget') || {}).value || '');
        if (!ahV) { toast(L('เลือกโปรเจกต์และเซกชันก่อน')); break; }
        closeModal();
        var ahId = id, ahP = ahV.split('|')[0], ahSec = ahV.split('|')[1] || null;
        /* ผู้รับผิดชอบ/ผู้ติดตามที่ไม่ได้เป็นสมาชิกโปรเจกต์ปลายทาง (ปิด) — ถามก่อนเพิ่ม (confirmJoin) */
        confirmJoin(ahP, [ahId], function () {
          /* Sprint 1B — ด่านสร้างงานของโปรเจกต์ปลายทางอาจปฏิเสธ (ขึ้นเหตุผลเองแล้ว) อย่าบอกว่าสำเร็จ */
          var ok = S.addTaskToProject(ahId, ahP, ahSec);
          if (ok) toast(L('เพิ่มเข้าโปรเจกต์แล้ว'), L('ย้อนกลับ'), 'undo');
          return !!ok;
        });
        break;
      }
      case 'unhome':
        if (!S.removeTaskFromProject(id, projectId)) toast(L('งานต้องอยู่อย่างน้อย 1 โปรเจกต์'));
        break;

      case 'toggle-star': {
        var onNow = S.toggleStar(id);
        renderAll();
        toast(onNow ? L('ปักหมุดไว้บนสุดแล้ว') : L('เอาหมุดออกแล้ว'));
        break;
      }

      /* แผงงานแบบ Asana — ล้างวันเริ่ม+กำหนดส่งพร้อมกัน / พับบล็อกโปรเจกต์ (ค่าส่วนตัว) / ฟิลด์เพิ่มเติม / ค้นหาฟิลด์ */
      case 'dw-clear-dates':
        setDates(id, { startOn: null, dueOn: null });
        renderAll();
        toast(L('ล้างวันที่แล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      case 'dw-pcollapse': {
        var dcm = {};
        var dco = S.pref('dwCollapsed') || {};
        Object.keys(dco).forEach(function (k) { if (dco[k]) dcm[k] = true; });
        if (dcm[projectId]) delete dcm[projectId]; else dcm[projectId] = true;
        S.setPref('dwCollapsed', dcm);
        renderDrawer();
        break;
      }
      case 'dw-fsearch': {
        state.dwFS = !state.dwFS;
        if (!state.dwFS) state.dwFQ = '';
        renderDrawer();
        var fqIn = document.getElementById('dwFQ');
        if (fqIn) fqIn.focus();
        break;
      }
      case 'proj-use-prio':
        S.setProjectUsePriority(projectId, !!el.checked);
        openModal(fieldsModal(projectId));
        renderAll();
        break;

      case 'dw-more-fields':
        S.setPref('dwAllFields', !S.pref('dwAllFields'));
        renderDrawer();
        break;

      case 'toggle-wide':
        state.dwWide = !state.dwWide;
        renderDrawer();
        break;

      case 'clear-sort': {
        var vs = viewFor(state.route.id);
        vs.sort = 'manual';
        vs.sortDir = 'asc';
        renderAll();
        refreshOpts();
        break;
      }

      case 'delete-message':
        if (S.deleteProjectMessage(id, el.dataset.msg)) {
          renderAll();
          toast(L('ลบประกาศแล้ว'), L('ย้อนกลับ'), 'undo');
        }
        break;

      case 'react':
        S.toggleReaction(el.dataset.story, el.dataset.emoji);
        closePops();
        renderDrawer();
        break;
      case 'react-menu': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var sid = el.dataset.story;
        var rh = '<div class="rx-pick">';
        S.REACTIONS.forEach(function (em) {
          rh += '<button data-act="react" data-story="' + R.esc(sid) +
            '" data-emoji="' + R.esc(em) + '">' + em + '</button>';
        });
        openPop(el, rh + '</div>');
        break;
      }

      case 'dw-act-tab':
        state.actTab = el.dataset.tab === 'all' ? 'all' : 'comments';
        state.actAll = false;          // เปลี่ยนแท็บแล้วเริ่มนับใหม่ว่าจะกางของเก่าไหม
        renderDrawer();
        break;
      case 'dw-act-sort':
        state.actSort = state.actSort === 'newest' ? 'oldest' : 'newest';
        renderDrawer();
        break;
      case 'dw-act-more':
        state.actAll = true;
        renderDrawer();
        break;

      /* --- comment --- */
      case 'send-comment': {
        var box = document.getElementById('commentInput');
        if (box) submitComposer(box);
        break;
      }
      case 'cf-pick': cfPick(el.dataset.key, id); break;
      case 'cf-remove': {
        var cfl = cfList(el.dataset.key);
        cfl.splice(+el.dataset.i, 1);
        if (!cfl.length) delete cfPending[draftId(el.dataset.key)];
        renderDrawer();
        break;
      }
      case 'send-reply': {
        var rbox = $drawer.querySelector('.rte[data-key="r:' + el.dataset.story + '"]');
        if (rbox) submitComposer(rbox);
        break;
      }
      case 'comment-save': {
        var ebox = $drawer.querySelector('.rte[data-key="e:' + el.dataset.story + '"]');
        if (ebox) submitComposer(ebox);
        break;
      }
      case 'comment-cancel':
        setDraft('e:' + el.dataset.story, '');
        state.editStory = null;
        renderDrawer();
        break;
      case 'comment-menu': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var cs = S.story(el.dataset.story);
        if (!cs) break;
        var mineC = cs.actorId === S.db.currentUserId;
        var mh = '';
        /* ปักหมุดอยู่ระดับแสดงความเห็นได้ (NEEDS) — คนดูอย่างเดียวเห็นแค่คัดลอกลิงก์ ไม่ต้องเห็นปุ่มที่กดแล้วโดนปฏิเสธ */
        if (!cs.parentId && S.can('comment', cs.taskId)) {
          mh += '<button data-act="comment-pin" data-story="' + R.esc(cs.id) + '">' + I('flag', 14) +
            (cs.pinned ? L('เลิกปักหมุด') : L('ปักหมุดไว้บนสุด')) + '</button>';
        }
        mh += '<button data-act="comment-link" data-story="' + R.esc(cs.id) + '">' + I('link', 14) +
          L('คัดลอกลิงก์ความเห็น') + '</button>';
        if (mineC) {
          mh += '<button data-act="comment-edit" data-story="' + R.esc(cs.id) + '">' + I('pencil', 14) +
            L('แก้ไขความเห็น') + '</button>' +
            '<button class="danger" data-act="comment-delete" data-story="' + R.esc(cs.id) + '">' +
            I('trash', 14) + L('ลบความเห็น') + '</button>';
        }
        openPop(el, mh);
        break;
      }
      case 'comment-pin': {
        closePops();
        var pinnedNow = S.togglePinComment(el.dataset.story);
        if (pinnedNow !== null) {
          toast(pinnedNow ? L('ปักหมุดความเห็นแล้ว') : L('เลิกปักหมุดแล้ว'), L('ย้อนกลับ'), 'undo');
        }
        break;
      }
      case 'comment-link': {
        closePops();
        var ls = S.story(el.dataset.story);
        if (!ls) break;
        copyText(global.location.href.split('#')[0] + '#/task/' + ls.taskId + '/c_' + ls.id,
          L('คัดลอกลิงก์ความเห็นแล้ว'));
        break;
      }
      case 'comment-edit': {
        closePops();
        var es = S.story(el.dataset.story);
        if (!es || es.actorId !== S.db.currentUserId) break;
        state.editStory = es.id;
        renderDrawer();
        global.RichText.focusEnd($drawer.querySelector('.rte[data-key="e:' + es.id + '"]'));
        break;
      }
      case 'comment-delete': {
        closePops();
        var dsid = el.dataset.story;
        var ds = S.story(dsid);
        if (!ds || ds.actorId !== S.db.currentUserId) break;
        /* Sprint 1B — ความเห็นที่ลบไปอยู่ในถังขยะ 30 วัน บอกไว้ตั้งแต่ตอนถาม จะได้ไม่ลังเลว่าหายถาวรไหม */
        askConfirm(L('ลบความเห็นนี้?'),
          (S.repliesOf(dsid).length ? L('ยังมีคนตอบอยู่ใต้ความเห็นนี้ คำตอบจะยังอยู่ และจะขึ้นว่า “ความเห็นนี้ถูกลบแล้ว” แทน') + ' ' : '') +
          L('ความเห็นจะไปอยู่ในถังขยะ {n} วัน กู้คืนได้', { n: S.TRASH_DAYS }),
          function () {
            if (state.editStory === dsid) state.editStory = null;
            if (S.deleteComment(dsid)) toast(L('ย้ายความเห็นไปถังขยะแล้ว'), L('ย้อนกลับ'), 'undo');
          }, { ok: L('ลบ') });
        break;
      }
      case 'comment-reply': {
        var rsid = el.dataset.story;
        state.openThreads[rsid] = true;
        renderDrawer();
        global.RichText.focusEnd($drawer.querySelector('.rte[data-key="r:' + rsid + '"]'));
        break;
      }
      case 'thread-toggle':
        if (state.openThreads[el.dataset.story]) delete state.openThreads[el.dataset.story];
        else state.openThreads[el.dataset.story] = true;
        renderDrawer();
        break;
      case 'jump-story':
        state.flashStory = el.dataset.story;
        renderDrawer();
        break;

      /* --- bulk --- */
      /* Sprint 1A — ล้างการเลือกทั้งสถานะและหน้าจอพร้อมกัน (clearSelUI) เดิม clearSel() ล้างแค่สถานะ
       * หลังบันทึกวาดจอไปแล้ว แถวจึงค้างไฮไลต์ทั้งที่ไม่ได้เลือกอะไร คำสั่งถัดไปเลยทำกับจำนวนที่ไม่ตรงกับจอ */
      case 'bulk-complete':
        S.bulkUpdate(selectedIds(), { completed: true });
        clearSelUI();
        toast(L('ทำเสร็จแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      case 'bulk-reopen': S.bulkUpdate(selectedIds(), { completed: false }); clearSelUI(); break;
      case 'bulk-due': {
        var bulkIds = selectedIds();
        openDatePicker(el, {
          range: false,
          read: function () { return { start: '', due: '' }; },
          apply: function (p) { S.bulkUpdate(bulkIds, { dueOn: p.due || null }); clearSel(); renderAll(); }
        });
        break;
      }
      case 'bulk-delete': {
        var ids = selectedIds();
        askConfirm(L('ลบ {n} งาน?', { n: ids.length }), '', function () {
          S.deleteTasks(ids);
          clearSel();
          renderAll();
          toast(L('ย้ายไปถังขยะแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('ลบ') });
        break;
      }
      case 'bulk-clear': clearSelUI(); break;

      /* --- 2c: แก้หลายงานพร้อมกัน (เมนูเพิ่มเติม) — ทุกคำสั่งย้อนกลับได้ในครั้งเดียว --- */
      case 'bulk-more':
        if (popIsOpenFor(el)) { closePops(); break; }
        openPop(el, bulkMoreMenu());
        break;
      case 'bulk-section': {
        var bsp = S.project(state.route.id);
        if (!bsp) break;
        /* เปลี่ยนเนื้อในเมนูเดิมเป็นรายชื่อคอลัมน์ (เปิดเมนูใหม่ที่ปุ่มเดิม = ปิดเมนู) */
        var bsHtml = bsp.sections.map(function (s) {
          return '<button data-act="bulk-section-pick" data-section="' + R.esc(s.id) + '">' + R.esc(s.name) + '</button>';
        }).join('');
        var bsPop = el.closest('.pop');
        if (bsPop) bsPop.innerHTML = bsHtml; else openPop(el, bsHtml);
        break;
      }
      case 'bulk-section-pick': {
        var bsn = S.bulkMoveSection(selectedIds(), state.route.id, sectionId);
        toast(bsn ? L('ย้าย {n} งานแล้ว', { n: bsn }) : L('งานที่เลือกไม่ได้อยู่ในโปรเจกต์นี้'), bsn ? L('ย้อนกลับ') : null, 'undo');
        break;
      }
      case 'bulk-project': openModal(bulkProjectModal()); break;
      case 'do-bulk-project': {
        var bpp = (document.getElementById('mpProject') || {}).value;
        var bps = (document.getElementById('mpSection') || {}).value;
        if (!bpp || !S.canInProject(bpp, 'edit')) { denyToast(); break; }
        var bpIds = selectedIds();
        closeModal();
        /* แก้หลายงาน → เพิ่มเข้าโปรเจกต์ปิด ถามก่อนแบบเดียวกับทีละงาน ยกเลิก = ไม่มีงานไหนถูกเพิ่ม */
        confirmJoin(bpp, bpIds, function () {
          var bpn = S.bulkAddToProject(bpIds, bpp, bps);
          if (bpn) toast(L('เพิ่ม {n} งานเข้าโปรเจกต์แล้ว', { n: bpn }), L('ย้อนกลับ'), 'undo');
          return bpn > 0;
        });
        break;
      }
      case 'bulk-field': openModal(bulkFieldModal()); break;
      case 'bf-opt': {
        if (el.dataset.single) {
          Array.prototype.forEach.call(document.querySelectorAll('#bfVal .flt-chip'), function (b) {
            if (b !== el) b.classList.remove('on');
          });
        }
        el.classList.toggle('on');
        break;
      }
      case 'do-bulk-field': {
        var bff = S.fieldDef(el.dataset.field);
        if (!bff) break;
        var bfv = null;
        if (bff.type === 'select' || bff.type === 'multi') {
          var picks = Array.prototype.map.call(document.querySelectorAll('#bfVal .flt-chip.on'), function (b) { return b.dataset.v; });
          bfv = bff.type === 'multi' ? picks : (picks[0] || null);
        } else {
          var bfi = document.getElementById('bfVal');
          bfv = bfi ? bfi.value : '';
          if (bff.type === 'number') bfv = bfv === '' ? null : Number(bfv);
        }
        var bfn = S.bulkSetField(selectedIds(), bff.id, bfv);
        closeModal();
        toast(L('ตั้ง {f} ให้ {n} งานแล้ว', { f: bff.name, n: bfn }), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'bulk-followers': openModal(bulkFollowersModal()); break;
      case 'do-bulk-followers': {
        var bfu = Array.prototype.map.call(document.querySelectorAll('.bf-user:checked'), function (c) { return c.value; });
        if (!bfu.length) { toast(L('เลือกอย่างน้อย 1 คน')); break; }
        closeModal();
        var bfIds = selectedIds();
        confirmReveal(bfIds, bfu, function () {           // Sprint 1B
          S.bulkAddFollowers(bfIds, bfu);
          toast(L('เพิ่มผู้ติดตามแล้ว'), L('ย้อนกลับ'), 'undo');
        });
        break;
      }
      case 'bulk-tag': {
        var btIds = selectedIds();
        askText(L('เพิ่มแท็กให้ {n} งาน', { n: btIds.length }), '', function (v) {
          if (!v || !v.trim()) return;
          S.bulkAddTag(btIds, v);
          toast(L('เพิ่มแท็กแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('เพิ่ม') });
        break;
      }
      case 'bulk-type':
        if (el.dataset.v === 'approval' && flagOff('approvals')) break;
        S.bulkUpdate(selectedIds(), { type: el.dataset.v });
        toast(L('เปลี่ยนชนิดงานแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      case 'bulk-dep': openModal(bulkDepModal()); break;
      case 'do-bulk-dep': {
        var bdn = S.bulkDependOn(selectedIds(), el.dataset.target);
        closeModal();
        toast(bdn ? L('ตั้งให้ {n} งานรองานนี้แล้ว', { n: bdn }) : L('ผูกไม่ได้ — จะทำให้รอกันเป็นวง'), bdn ? L('ย้อนกลับ') : null, 'undo');
        break;
      }
      case 'bulk-merge':
        if (flagOff('taskExtras')) break;
        if (selCount() < 2) { toast(L('เลือกอย่างน้อย 2 งาน')); break; }
        openModal(bulkMergeModal());
        break;
      case 'do-bulk-merge': {
        var bmn = S.bulkMerge(selectedIds(), el.dataset.target);
        closeModal();
        clearSel();
        renderAll();
        toast(L('รวม {n} งานเข้ากับงานหลักแล้ว', { n: bmn }), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'bulk-links': {
        var lines = selectedIds().map(function (x) {
          var lt = S.task(x);
          return lt ? lt.name + ' — ' + appUrl() + '#/task/' + x : '';
        }).filter(Boolean);
        copyText(lines.join('\n'), L('คัดลอกลิงก์ {n} งานแล้ว', { n: lines.length }));
        break;
      }

      /* --- 2c: แท็ก --- */
      case 'go-tag':
        e.stopPropagation();
        closeModal();
        closeSidebar();
        state.route = { type: 'tag', name: el.dataset.tag };
        clearSel();
        renderAll();
        break;
      case 'tag-rename': {
        var trOld = el.dataset.tag;
        askText(L('เปลี่ยนชื่อแท็ก “{t}”', { t: trOld }), trOld, function (v) {
          v = (v || '').trim();
          if (!v || v === trOld) return;
          var trn = S.renameTag(trOld, v);
          state.route = { type: 'tag', name: v.slice(0, 40) };
          renderAll();
          toast(L('เปลี่ยนชื่อแท็กใน {n} งานแล้ว', { n: trn }), L('ย้อนกลับ'), 'undo');
        }, { ok: L('เปลี่ยนชื่อ'), note: L('ถ้ามีแท็กชื่อนี้อยู่แล้ว สองแท็กจะรวมกัน') });
        break;
      }
      case 'tag-delete': {
        var tdName = el.dataset.tag;
        askConfirm(L('ลบแท็ก “{t}”?', { t: tdName }), L('แท็กจะถูกเอาออกจากทุกงาน (ตัวงานไม่ถูกลบ)'), function () {
          var tdn = S.deleteTag(tdName);
          state.route = { type: 'home' };
          renderAll();
          toast(L('ลบแท็กออกจาก {n} งานแล้ว', { n: tdn }), L('ย้อนกลับ'), 'undo');
        }, { ok: L('ลบแท็ก') });
        break;
      }

      /* --- 2c: ค้นหาขั้นสูงและการค้นหาที่บันทึกไว้ --- */
      case 'open-ss': closeSidebar(); goSavedSearch(id); break;
      case 'adv-open': {
        var aq = (document.getElementById('searchInput') || {}).value || '';
        state.route = { type: 'search', q: aq.trim() };
        state.adv.open = true;
        if (!state.adv.conds.length) state.adv.conds.push({ f: 'assignee', op: 'is', v: [] });
        clearSel();
        renderAll();
        break;
      }
      case 'adv-toggle':
        state.adv.open = !state.adv.open;
        if (state.adv.open && !state.adv.conds.length) state.adv.conds.push({ f: 'assignee', op: 'is', v: [] });
        refreshSearch();
        break;
      case 'adv-mode': state.adv.mode = el.dataset.v === 'calendar' ? 'calendar' : 'list'; refreshSearch(); break;
      case 'adv-help': state.adv.help = !state.adv.help; refreshSearch(); break;
      case 'as-add': state.adv.conds.push({ f: 'assignee', op: 'is', v: [] }); state.adv.open = true; refreshSearch(); break;
      case 'as-del': state.adv.conds.splice(+el.dataset.i, 1); refreshSearch(); break;
      case 'as-clear': state.adv.conds = []; refreshSearch(); break;
      case 'as-opt': {
        var ac = state.adv.conds[+el.dataset.i];
        if (!ac) break;
        var av = Array.isArray(ac.v) ? ac.v.slice() : [];
        var aat = av.indexOf(el.dataset.v);
        if (aat >= 0) av.splice(aat, 1); else av.push(el.dataset.v);
        ac.v = av;
        refreshSearch();
        break;
      }
      case 'as-quick': {
        var isQ = el.dataset.v === 'me' ? isMeFilter
          : function (c) { return c.f === 'completed' && c.op === 'no'; };
        var hadQ = state.adv.conds.some(isQ);
        state.adv.conds = state.adv.conds.filter(function (c) { return !isQ(c); });
        if (!hadQ) state.adv.conds.push(el.dataset.v === 'me' ? { f: 'assignee', op: 'is', v: [S.ME] }
                                                               : { f: 'completed', op: 'no', v: null });
        refreshSearch();
        break;
      }
      case 'ss-save': {
        var sq = state.route.q || '';
        askText(L('ตั้งชื่อการค้นหานี้'), sq || L('การค้นหาของฉัน'), function (v) {
          var ns = S.saveSearch({ name: v, q: sq, conds: state.adv.conds, mode: state.adv.mode });
          if (!ns) { toast(L('บันทึกไม่ได้ (สูงสุด 50 รายการ)')); return; }
          state.route = { type: 'search', q: ns.q, ss: ns.id };
          renderAll();
          toast(L('บันทึกไว้ที่แถบซ้ายแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('บันทึก') });
        break;
      }
      case 'ss-update':
        S.updateSavedSearch(id, { q: state.route.q || '', conds: state.adv.conds, mode: state.adv.mode });
        toast(L('บันทึกทับแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      case 'ss-rename': {
        var ssr = S.savedSearch(id);
        if (!ssr) break;
        askText(L('เปลี่ยนชื่อ'), ssr.name, function (v) { if (v) S.updateSavedSearch(id, { name: v }); }, { ok: L('บันทึก') });
        break;
      }
      case 'ss-delete': {
        var ssd = S.savedSearch(id);
        if (!ssd) break;
        askConfirm(L('ลบการค้นหา “{n}”?', { n: ssd.name }), '', function () {
          S.deleteSavedSearch(id);
          state.route = { type: 'search', q: state.route.q || '' };
          renderAll();
          toast(L('ลบแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('ลบ') });
        break;
      }

      /* --- 2c: รหัสงาน ขอสิทธิ์ บทบาท แปลงเป็นโปรเจกต์ ส่งออก พิมพ์ --- */
      case 'copy-code': copyText(el.dataset.v, L('คัดลอก {c} แล้ว', { c: el.dataset.v })); break;
      case 'request-access': {
        var rq = S.requestAccess(id, ((document.getElementById('reqNote') || {}).value || '').trim());
        if (!rq.ok) { toast(L(rq.reason)); renderViewBody(); break; }
        renderAll();
        toast(L('ส่งคำขอถึง {who} แล้ว', { who: rq.owner.name }));
        break;
      }
      case 'access-grant':
      case 'access-deny': {
        /* Sprint 1B — ตอบจากกล่องแจ้งเตือนได้ แต่ละแถวมีช่องเลือกสิทธิ์ของตัวเอง (data-sel) */
        var arAcc = (document.getElementById(el.dataset.sel || 'arAccess') || {}).value || 'edit';
        if (!S.answerAccess(id, el.dataset.user, act === 'access-grant', arAcc)) { denyToast(); break; }
        toast(act === 'access-grant' ? L('ให้สิทธิ์แล้ว') : L('ปฏิเสธคำขอแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'project-roles': openModal(rolesModal(id)); break;
      case 'do-roles': {
        var rPid = id;
        S.batch('ตั้งบทบาทในโปรเจกต์', null, function () {
          Array.prototype.forEach.call(document.querySelectorAll('.role-in'), function (inp) {
            S.setProjectRole(rPid, inp.dataset.user, inp.value);
          });
        });
        closeModal();
        toast(L('บันทึกบทบาทแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'to-project': {
        if (flagOff('taskExtras')) break;
        var tpT = S.task(id);
        if (!tpT || !S.can('write', id)) { denyToast(); break; }
        askConfirm(L('แปลง “{t}” เป็นโปรเจกต์?', { t: tpT.name }),
          L('ผู้รับผิดชอบเป็นเจ้าของ ผู้ติดตามเป็นสมาชิก งานย่อย {n} งานย้ายไปเป็นงานในโปรเจกต์ งานเดิมยังอยู่และลิงก์ไปหาโปรเจกต์ใหม่',
            { n: S.subtasks(id).length }), function () {
            var np = S.convertToProject(id);
            closeModal();
            state.openTaskId = null;
            if (np) goProject(np.id, 'list');
            toast(L('สร้างโปรเจกต์ “{p}” แล้ว', { p: np ? np.name : '' }), L('ย้อนกลับ'), 'undo');
          }, { ok: L('แปลงเป็นโปรเจกต์'), safe: true });
        break;
      }
      case 'export-json': {
        closePops();
        var pj = S.project(id);
        downloadText(S.projectJson(id), safeFileName(pj.name) + '.json', 'application/json');
        toast(L('ส่งออกไฟล์ JSON แล้ว'));
        break;
      }
      case 'export-ics': {
        closePops();
        var pi = S.project(id);
        var ics = S.projectIcs(id, appUrl());
        downloadText(ics.text, safeFileName(pi.name) + '.ics', 'text/calendar;charset=utf-8');
        toast(L('ส่งออกปฏิทิน {n} งานแล้ว', { n: ics.count }));
        break;
      }
      case 'mt-ics': {
        var mics = S.myTasksIcs(appUrl());
        downloadText(mics.text, 'orbit-my-tasks.ics', 'text/calendar;charset=utf-8');
        toast(L('ส่งออกปฏิทิน {n} งานแล้ว', { n: mics.count }));
        break;
      }
      case 'print-list': {
        closePops();
        if (state.route.type === 'project' && (state.route.view !== 'list' || state.route.sv)) goProject(state.route.id, 'list');
        setTimeout(function () { global.print(); }, 60);
        break;
      }
      case 'project-trash':
        closePops();
        state.route = { type: 'trash', pid: id };
        clearSel();
        renderAll();
        break;
      case 'do-csv-import': {
        var cv = state.csv;
        if (!cv) break;
        var csvRun = function () {
          try {
            var cres = S.importTasksCsvMapped(cv.pid, cv.text, cv.map, { asana: cv.preset === 'asana' });
            closeModal();
            state.csv = null;
            renderAll();
            var bits = [L('นำเข้า {n} งานแล้ว', { n: cres.tasks })];
            if (cres.sections) bits.push(L('เซกชันใหม่ {n}', { n: cres.sections }));
            if (cres.fields) bits.push(L('ฟิลด์ใหม่ {n}', { n: cres.fields }));
            if (cres.subtasks) bits.push(L('งานย่อย {n}', { n: cres.subtasks }));
            if (cres.deps) bits.push(L('ลำดับก่อนหลัง {n}', { n: cres.deps }));
            toast(bits.join(' · '), L('ย้อนกลับ'), 'undo');
            return (cres.ids || []).map(S.task);
          } catch (err) {
            toast(L('นำเข้าไม่สำเร็จ:') + ' ' + L(err.message));
            return [];
          }
        };
        /* ไฟล์ที่มีคอลัมน์ผู้รับผิดชอบ/ผู้ร่วมงาน = มอบงานให้คนในไฟล์ ถ้าเขาไม่ได้เป็นสมาชิกโปรเจกต์ปิดนี้ ถามก่อนนำเข้า
         * (ทางเดียวกับมอบงานทีละงาน) ยกเลิก = กลับไปหน้าต่างนำเข้าเดิม ไม่มีงานเกิดขึ้น */
        confirmRevealNew(S.canCreateTask(cv.pid) ? cv.pid : null, S.csvPeople(cv.text, cv.map), csvRun, function () {
          if (state.csv === cv) openModal(csvMapModal(), true);
        });
        break;
      }

      /* --- inbox --- */
      case 'inbox-tab':
        state.inbox.tab = el.dataset.tab || 'activity';
        state.inbox.snoozed = false;                       // Sprint 2B
        /* Sprint 2B — ปุ่ม "ดูทั้งหมด" ของวิดเจ็ตรออนุมัติบนหน้าแรก พาเข้ากล่องแจ้งเตือนที่แท็บนั้น */
        if (el.dataset.go && state.route.type !== 'inbox') {
          state.route = { type: 'inbox' }; clearSel(); renderAll(); break;
        }
        renderViewBody();
        break;
      case 'open-notif': {
        /* Sprint 2B — แถวที่รวมหลายรายการของงานเดียวกัน อ่านทั้งกลุ่ม */
        if (el.dataset.group) S.setNotifsRead(el.dataset.group.split(','), true);
        else S.markRead(id);
        var tid = el.dataset.task;
        if (tid && S.task(tid)) {
          openTask(tid);
          /* Sprint 2B — ความเห็น/การพูดถึง พาไปที่ความเห็นนั้นแล้วไฮไลต์ (ตัวเดียวกับลิงก์ความเห็นของ Sprint 1A) */
          if (el.dataset.story && state.openTaskId === tid) { focusStory(el.dataset.story); renderDrawer(); }
          break;
        }
        /* สรุปรายสัปดาห์ไม่ได้ชี้งานชิ้นเดียว พาไปหน้างานของฉัน */
        if (el.dataset.route === 'mytasks') {
          state.route = { type: 'mytasks' }; clearSel(); renderAll(); break;
        }
        if (el.dataset.route === 'admin' && S.isAdmin()) {     // adm-share D — คนนอกโดเมนเข้าระบบครั้งแรก
          state.route = { type: 'admin' }; clearSel(); renderAll(); break;
        }
        /* 4a — ทีม/พอร์ตโฟลิโอ/เป้าหมาย route = 'team:<id>[:แท็บ]' */
        if (openRoute4a(el.dataset.route)) break;
        /* ประกาศพาไปหน้าประกาศ การรายงานสถานะพาไปหน้าภาพรวมของโปรเจกต์ */
        var npid = el.dataset.project;
        if (npid && S.project(npid)) goProject(npid, el.dataset.route === 'p-overview' ? 'overview' : 'messages');
        break;
      }
      case 'archive-notif':
        e.stopPropagation();
        /* Sprint 2B — แถวรวมกลุ่ม เก็บทั้งกลุ่ม ย้อนกลับได้ */
        if (el.dataset.group) {
          var ag = S.archiveNotifs(el.dataset.group.split(','));
          if (ag) toast(L('เก็บ {n} รายการแล้ว', { n: ag }), L('ย้อนกลับ'), 'undo');
        } else S.archiveNotification(id);
        break;
      case 'unarchive-notif': e.stopPropagation(); S.unarchiveNotification(id); break;
      case 'notif-bookmark': {
        e.stopPropagation();
        var bm = S.toggleBookmark(id);
        if (bm !== null) toast(bm ? L('บุ๊กมาร์กไว้แล้ว ดูได้ที่แท็บบุ๊กมาร์ก') : L('เอาบุ๊กมาร์กออกแล้ว'));
        break;
      }
      case 'notif-read': {
        e.stopPropagation();
        if (el.dataset.group) {          // Sprint 2B — ทั้งกลุ่ม: มีอันไหนยังไม่อ่าน = ทำเป็นอ่านทั้งหมด
          var gids = el.dataset.group.split(',');
          var anyUnread = gids.some(function (x) { var q = S.notification(x); return q && !q.read; });
          S.setNotifsRead(gids, anyUnread);
          break;
        }
        var nr = S.notification(id);
        if (nr) S.setNotifRead(id, !nr.read);
        break;
      }
      case 'notif-followup':
        e.stopPropagation();
        if (S.task(id)) openModal(followUpModal(id));
        break;
      case 'inbox-read-all': {
        /* Sprint 2B — ไม่ถาม แต่ย้อนกลับได้จากกล่องแจ้งเตือนด้านล่าง (หรือ Ctrl+Z) */
        var nra = S.markAllRead(S.db.currentUserId);
        toast(nra ? L('ทำเป็นอ่านแล้ว {n} รายการ', { n: nra }) : L('อ่านครบทุกรายการแล้ว'),
          nra ? L('ย้อนกลับ') : null, nra ? 'undo' : null);
        break;
      }
      case 'inbox-archive-all': {
        if (state.inbox.tab === 'archive') { toast(L('รายการในแท็บนี้เก็บไว้แล้ว')); break; }
        /* Sprint 2B — แท็บรออนุมัติเป็นรายการงาน ไม่ใช่การแจ้งเตือน ไม่มีอะไรให้เก็บ */
        if (state.inbox.tab === 'approvals') { toast(L('ไม่มีรายการให้เก็บ')); break; }
        /* เก็บเฉพาะที่เห็นอยู่ตามแท็บและตัวกรอง ไม่ใช่ทุกอย่างที่ซ่อนอยู่หลังตัวกรอง */
        var allIds = S.inboxList(null, inboxOpts()).map(function (x) { return x.id; });
        if (!allIds.length) { toast(L('ไม่มีรายการให้เก็บ')); break; }
        S.archiveAll(S.db.currentUserId, allIds);
        toast(L('เก็บ {n} รายการแล้ว', { n: allIds.length }), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'inbox-filter': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var ifp = openPop(el, inboxFilterPop());
        if (ifp) ifp.classList.add('pop-tall');
        break;
      }
      case 'inbox-f': {
        var fk = el.dataset.k, fv = el.dataset.v;
        if (fk === 'from' || fk === 'project') state.inbox.f[fk] = state.inbox.f[fk] === fv ? '' : fv;
        else state.inbox.f[fk] = !state.inbox.f[fk];
        renderViewBody();
        var ipop = el.closest('.pop');
        if (ipop) ipop.innerHTML = inboxFilterPop();
        break;
      }
      case 'inbox-unfilter':
        state.inbox.f[el.dataset.k] = (el.dataset.k === 'from' || el.dataset.k === 'project') ? '' : false;
        renderViewBody();
        break;
      case 'inbox-filter-clear':
        e.stopPropagation();
        closePops();
        state.inbox.f = {};
        renderViewBody();
        break;
      case 'inbox-sort': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var cur = S.personalOf().inbox.sort === 'relevance' ? 'relevance' : 'new';
        openPop(el, [['new', L('ใหม่สุดก่อน')], ['relevance', L('เกี่ยวข้องที่สุด')]].map(function (x) {
          return '<button data-act="inbox-sort-set" data-v="' + x[0] + '"' + (cur === x[0] ? ' class="on"' : '') + '>' +
            '<span class="pop-check">' + (cur === x[0] ? I('check', 13) : '') + '</span>' +
            '<span class="grow">' + R.esc(x[1]) + '</span></button>';
        }).join('') + '<div class="pop-note">' +
          R.esc(L('เกี่ยวข้องที่สุด = ยังไม่อ่านก่อน แล้วเรียงตามความสำคัญ (พูดถึงฉัน มอบหมาย อนุมัติ ปลดล็อก กำหนดส่ง)')) + '</div>');
        break;
      }
      case 'inbox-sort-set': closePops(); S.setInboxPref('sort', el.dataset.v); break;
      case 'inbox-dense': S.setInboxPref('dense', el.dataset.v === '1'); break;
      case 'go-inbox':
        state.route = { type: 'inbox' }; clearSel(); renderAll();
        break;

      /* --- ห้ามรบกวน --- */
      case 'dnd-menu': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var dh = '<div class="pop-note strong">' + R.esc(L('หยุดการแจ้งเตือนชั่วคราว')) + '</div>';
        [['30', 'นาน 30 นาที'], ['60', 'นาน 1 ชั่วโมง'], ['120', 'นาน 2 ชั่วโมง'], ['240', 'นาน 4 ชั่วโมง'],
         ['480', 'นาน 8 ชั่วโมง'], ['tomorrow', 'ถึงพรุ่งนี้ 8 โมงเช้า']].forEach(function (x) {
          dh += '<button data-act="dnd-set" data-v="' + x[0] + '">' + I('moon', 14) +
            '<span class="grow">' + R.esc(L(x[1])) + '</span></button>';
        });
        var dcur = S.dndOf();
        if (dcur.until && Date.parse(dcur.until) > Date.now()) {
          dh += '<div class="pop-sep"></div><button data-act="dnd-off">' + I('bell', 14) +
            '<span class="grow">' + R.esc(L('เลิกพักตอนนี้')) + '</span></button>';
        }
        dh += '<div class="pop-sep"></div><button data-act="open-settings" data-tab="notify">' + I('settings', 14) +
          '<span class="grow">' + R.esc(L('ตั้งช่วงห้ามรบกวนประจำวัน…')) + '</span></button>';
        openPop(el, dh);
        break;
      }
      case 'dnd-set': {
        closePops();
        var dv = el.dataset.v, until;
        if (dv === 'tomorrow') {
          until = new Date();
          until.setDate(until.getDate() + 1);
          until.setHours(8, 0, 0, 0);
        } else until = new Date(Date.now() + (+dv) * 60000);
        S.setDnd({ until: until.toISOString() });
        toast(L('ห้ามรบกวนถึง {t}', { t: R.fmtDate(S.iso(until)) + ' ' + R.fmtTime(until) }));
        break;
      }
      case 'dnd-off':
        closePops();
        S.setDnd({ until: null });
        toast(S.isDnd() ? L('ยังอยู่ในช่วงห้ามรบกวนประจำวันที่ตั้งไว้') : L('เลิกพักการแจ้งเตือนแล้ว'));
        break;
      case 'dnd-sched': {
        var ds0 = S.dndOf();
        if (ds0.from && ds0.to) S.setDnd({ from: null, to: null });
        else S.setDnd({ from: '18:00', to: '08:00' });
        openModal(settingsModal('notify'), true);
        break;
      }

      /* --- การแจ้งเตือนรายโปรเจกต์ --- */
      case 'proj-notify-menu':
        closePops();
        openModal(projNotifyModal(id));
        break;
      case 'proj-notify': {
        var pn = S.projNotifyOf(id);
        S.setProjNotify(id, el.dataset.k, !pn[el.dataset.k]);
        openModal(projNotifyModal(id));
        break;
      }

      /* --- งานส่วนตัว → สาธารณะ --- */
      case 'make-public':
        openModal(makePublicModal(id));
        break;
      case 'do-make-public': {
        var mpP = (document.getElementById('mpProject') || {}).value;
        var mpS = (document.getElementById('mpSection') || {}).value;
        if (!mpP || !S.project(mpP)) { toast(L('เลือกโปรเจกต์ก่อน')); break; }
        if (!S.canInProject(mpP, 'edit')) { denyToast(); break; }
        closeModal();
        var mpId = id;
        /* งานส่วนตัวเข้าโปรเจกต์ปิด — คู่กรณีที่ไม่ได้เป็นสมาชิกจะเห็นสิ่งที่คุยกันในงานต่อ ถามก่อน (confirmJoin) */
        confirmJoin(mpP, [mpId], function () {
          var ok = S.addTaskToProject(mpId, mpP, mpS || null);
          if (ok) toast(L('งานนี้อยู่ใน {p} แล้ว ทุกคนที่เห็นโปรเจกต์เห็นงานนี้ด้วย', { p: S.project(mpP).name }),
            L('ย้อนกลับ'), 'undo');
          return !!ok;
        });
        break;
      }

      /* --- งานของฉัน --- */
      case 'mt-mode':
        clearSel();
        S.mtSetView({ mode: el.dataset.v });
        break;
      case 'mt-filter':
      case 'mt-sort':
      case 'mt-group': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var mkind = act.slice(3);
        var mpop = openPop(el, mtPop(mkind));
        if (mpop) { mpop.dataset.kind = mkind; mpop.classList.add('tb-pop'); if (mkind === 'filter') mpop.classList.add('pop-tall'); }
        break;
      }
      case 'mt-set': {
        var mk = el.dataset.k, mval = el.dataset.v;
        var mv0 = S.personalOf().mt.view;
        var mpatch = {};
        mpatch[mk] = mval;
        if (mk === 'sort') mpatch.dir = (mval === mv0.sort && mval !== 'manual' && mv0.dir === 'asc') ? 'desc' : 'asc';
        if (mk === 'appr' && String(mv0.appr || '') === mval) mpatch.appr = '';      // Sprint 2B — กดซ้ำ = เอาออก
        S.mtSetView(mpatch);
        var mp2 = el.closest('.pop');
        if (mp2 && mp2.dataset.kind) mp2.innerHTML = mtPop(mp2.dataset.kind);
        break;
      }
      case 'mt-filter-clear':
        e.stopPropagation();
        closePops();
        S.mtSetView({ show: 'open', due: 'any', project: '', appr: '' });
        break;
      case 'mt-sort-clear':
        e.stopPropagation();
        closePops();
        S.mtSetView({ sort: 'manual', dir: 'asc' });
        break;
      case 'mt-collapse':
        if (state.mt.collapsed[sectionId]) delete state.mt.collapsed[sectionId];
        else state.mt.collapsed[sectionId] = true;
        renderViewBody();
        break;
      case 'mt-sec-add':
        askText(L('ชื่อเซกชันใหม่'), '', function (v) { if (v) S.mtAddSection(v); },
          { ok: L('เพิ่มเซกชัน'), placeholder: L('เช่น ทำวันนี้ รอคนอื่น อ่านทีหลัง') });
        break;
      case 'mt-sec-rename': {
        var msec = S.mtSection(sectionId);
        if (!msec) break;
        var msid = sectionId;
        askText(L('เปลี่ยนชื่อเซกชัน'), msec.name ? L(msec.name) : L('เพิ่งได้รับมอบหมาย'), function (v) {
          if (v) S.mtRenameSection(msid, v);
        });
        break;
      }
      case 'mt-sec-move': S.mtMoveSection(sectionId, +el.dataset.delta); break;
      case 'mt-sec-delete': {
        var dsec = S.mtSection(sectionId);
        if (!dsec) break;
        var dsid = sectionId;
        askConfirm(L('ลบเซกชัน “{s}”?', { s: L(dsec.name) }),
          L('งานในเซกชันนี้จะกลับไปอยู่ “{r}” ไม่มีงานไหนถูกลบ', { r: recentLabel() }), function () {
            S.mtDeleteSection(dsid);
            toast(L('ลบเซกชันแล้ว'), L('ย้อนกลับ'), 'undo');
          }, { ok: L('ลบ') });
        break;
      }
      case 'mt-add': mtInlineAdd(el, sectionId); break;
      case 'mt-col-add': mtInlineAddTop(el, sectionId); break;
      case 'mt-new-due': { e.stopPropagation(); var mnd = el.closest('.mt-new-card'); if (mnd && mnd.mtPickDue) mnd.mtPickDue(); break; }
      case 'mt-add-top':
        askText(L('ชื่องานใหม่'), '', function (v) {
          if (!v) return;
          var mqz = quickParse(v, null);
          var mmade = S.mtCreateTasks([mqz.attrs.name], S.MT_RECENT, mqz.attrs.dueOn ? { dueOn: mqz.attrs.dueOn } : null);
          if (mmade[0]) openTask(mmade[0].id);
        }, { ok: L('เพิ่มงาน'), pasteCtx: { mtSection: S.MT_RECENT },
             note: L('งานที่สร้างจากงานของฉันเป็นงานส่วนตัว เห็นเฉพาะคุณจนกว่าจะเพิ่มเข้าโปรเจกต์') });
        quickHint(null);
        break;

      /* --- ปฏิทินสัปดาห์/เดือน (R.calBoard) ใช้ได้ทุกขอบเขต --- */
      case 'calx-nav': {
        var cxs = calxScope(el), cx = calxGet(cxs);
        var cd = +el.dataset.d;
        calxSet(cxs, { anchor: !cd ? S.today()
          : cx.mode === 'month' ? S.addMonths(cx.anchor, cd) : S.addDays(cx.anchor, 7 * cd) });
        break;
      }
      case 'calx-mode': calxSet(calxScope(el), { mode: el.dataset.v }); break;
      case 'calx-day': calxSet(calxScope(el), { mode: 'week', anchor: el.dataset.date }); break;
      case 'calx-add': {
        var cxa = calxScope(el), cdate = el.dataset.date;
        if (cxa === 'mt' || cxa === 'all') {
          /* งานของฉันและปฏิทินรวม — งานส่วนตัวของคนสร้าง ลง "เพิ่งได้รับมอบหมาย" */
          askText(L('งานใหม่ ครบกำหนด {d}', { d: R.fmtDate(cdate) }), '', function (v) {
            if (v) S.mtCreateTasks([v], S.MT_RECENT, { dueOn: cdate });
          }, { ok: L('เพิ่มงาน'), pasteCtx: { mtSection: S.MT_RECENT, extra: { dueOn: cdate } },
               note: cxa === 'all' ? L('งานที่สร้างจากปฏิทินรวมเป็นงานส่วนตัว เห็นเฉพาะคุณจนกว่าจะเพิ่มเข้าโปรเจกต์') : null });
          break;
        }
        if (cxa.indexOf('p:') === 0) {
          var cpid = cxa.slice(2), cp = S.project(cpid);
          if (!cp || !S.canInProject(cpid, 'edit')) { denyToast(); break; }
          askText(L('งานใหม่ ครบกำหนด {d}', { d: R.fmtDate(cdate) }), '', function (v) {
            if (v) S.createTask({ name: v, dueOn: cdate }, cpid, cp.sections[0].id);
          }, { ok: L('เพิ่มงาน') });
        }
        break;
      }

      /* --- หน้าแรก --- */
      case 'home-edit':
        state.home.edit = !state.home.edit;
        renderViewBody();
        break;
      case 'home-exec':
        state.home.edit = false;
        S.setPref('homeExec', !S.pref('homeExec'));
        renderViewBody();
        break;
      case 'home-w-add': {
        var hla = S.homeLayout();
        hla.push({ w: el.dataset.w, full: false });
        S.setHomeLayout(hla);
        break;
      }
      case 'home-w-remove': {
        var hlr = S.homeLayout();
        hlr.splice(+el.dataset.i, 1);
        S.setHomeLayout(hlr);
        toast(L('เอาวิดเจ็ตออกแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'home-w-move': {
        var hlm = S.homeLayout(), hi = +el.dataset.i, hj = hi + (+el.dataset.d);
        if (hj < 0 || hj >= hlm.length) break;
        var htmp = hlm[hi]; hlm[hi] = hlm[hj]; hlm[hj] = htmp;
        S.setHomeLayout(hlm);
        break;
      }
      case 'home-w-size': {
        var hls = S.homeLayout(), hk = +el.dataset.i;
        if (!hls[hk]) break;
        hls[hk].full = !hls[hk].full;
        S.setHomeLayout(hls);
        break;
      }
      case 'home-w-reset':
        S.setHomeLayout(null);
        toast(L('คืนหน้าแรกเป็นค่าเริ่มต้นแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      case 'go-project-view':
        closeSidebar();
        goProject(id, el.dataset.view);
        break;

      /* --- sections --- */
      case 'add-section': {
        var secPid = state.route.id;
        askText(L('ชื่อเซกชันใหม่'), '', function (v) {
          if (v) S.addSection(secPid, v);
        });
        break;
      }
      case 'sec-rename-inline': {
        /* ธ.ค. 2026 — แบบ Asana: กดชื่อคอลัมน์/เซกชันแล้วพิมพ์ชื่อใหม่ตรงนั้น Enter หรือคลิกออก = บันทึก Esc = ยกเลิก */
        var riPid = state.route.id, riSec = S.section(riPid, sectionId), riHost = el.parentNode;
        if (!riSec || !riHost) break;
        inlineInput(riHost, 'text', riSec.name, function (v) {
          v = (v || '').trim();
          if (v && v !== riSec.name) S.renameSection(riPid, riSec.id, v);
        });
        break;
      }
      case 'rename-section': {
        /* เมนู ⋯ → เปลี่ยนชื่อ: ชื่อบนหน้าแก้ได้ตรงนั้น = แก้ตรงนั้น ไม่งั้นถามในกล่อง */
        closePops();
        var rsBtn = $view.querySelector('[data-act="sec-rename-inline"][data-section="' + cssEsc(sectionId) + '"]');
        if (rsBtn) { rsBtn.click(); break; }
        var cur = S.section(state.route.id, sectionId);
        var rsPid = state.route.id, rsSec = sectionId;
        askText(L('เปลี่ยนชื่อเซกชัน'), cur ? cur.name : '', function (v) {
          if (v) S.renameSection(rsPid, rsSec, v);
        });
        break;
      }
      case 'delete-section': {
        var dsPid = state.route.id, dsSec = sectionId;
        askConfirm(L('ลบเซกชันนี้?'), L('งานข้างในจะย้ายไปเซกชันแรก'), function () {
          if (!S.deleteSection(dsPid, dsSec)) toast(L('ต้องเหลืออย่างน้อย 1 เซกชัน'));
          else renderAll();
        }, { ok: L('ลบเซกชันนี้') });
        break;
      }
      case 'move-section':
        S.moveSection(state.route.id, sectionId, parseInt(el.dataset.delta, 10));
        break;

      /* --- projects --- */
      case 'new-project': state.npPf = null; npStart(); break;   // ธ.ค. 2026 — เปิดที่โปรเจกต์เปล่า (เทมเพลต/นำเข้าอยู่แถบบน)
      /* หน้าโปรเจกต์ทั้งหมด — การ์ด/รายการ จำไว้กับผู้ใช้ */
      case 'pjx-sort': {      // เก็บตก 2 — ไม่เรียง → ด่วนก่อน → ด่วนทีหลัง → ไม่เรียง
        var psn = S.pref('projectsSort');
        S.setPref('projectsSort', psn === 'asc' ? 'desc' : psn === 'desc' ? '' : 'asc');
        renderAll();
        break;
      }
      case 'pjx-layout': S.setPref('projectsLayout', el.dataset.v === 'list' ? 'list' : 'grid'); renderAll(); break;
      case 'create-project': {
        /* ธ.ค. 2026 — ค่าจากหน้า "โปรเจกต์ใหม่" (state.np) ชื่อต้องมี (Asana กด "ดำเนินการต่อ" ไม่ได้จนกว่าจะใส่ชื่อ) */
        var cn = state.np;
        if (!cn) break;
        var cnIn = document.getElementById('pName');
        if (cnIn) cn.name = cnIn.value;
        var cnName = String(cn.name || '').trim();
        if (!cnName) {
          if (cn.step !== 'form') { cn.step = 'form'; repaintModal(npHtml()); }
          var cnF = document.getElementById('pName');
          if (cnF) { cnF.setAttribute('aria-invalid', 'true'); cnF.focus(); }
          toast(L('ใส่ชื่อโปรเจกต์ก่อน'));
          break;
        }
        var cnSecs = cn.secs.map(function (x) { return String(x || '').trim(); }).filter(Boolean);
        var np = S.createProject({ name: cnName, description: '', icon: '📁', color: cn.color, sections: cnSecs.length ? cnSecs : null });
        if (!np) { denyToast(); break; }
        if (cn.vis === 'private') S.setProjectVisibility(np.id, 'private');   // Sprint 3 — คนสร้างเป็นผู้ดูแลอัตโนมัติ (อยู่ใน setProjectVisibility)
        if (cn.team) S.shareProjectWithTeam(np.id, cn.team, 'edit');         // Sprint 3 — ถ้าไม่มีสิทธิ์แชร์ ฟังก์ชันคืน false เงียบ ๆ โปรเจกต์ยังถูกสร้าง
        var cnImp = cn.imp;
        state.np = null;
        closeModal();
        npToPortfolio(np); goProject(np.id);
        toast(L('สร้างโปรเจกต์แล้ว'));
        if (cnImp) pickCsvFile(np.id);                                         // "นำเข้า" ในแกลเลอรี — สร้างโปรเจกต์ก่อน แล้วเลือกไฟล์
        break;
      }
      /* ---- ธ.ค. 2026 — ขั้นตอนสร้างโปรเจกต์แบบ Asana (state.np) ---- */
      case 'np-cat': if (state.np) { state.np.cat = el.dataset.v; repaintModal(npHtml()); } break;
      case 'np-blank': case 'np-import': {
        if (!state.np) break;
        state.np.step = 'form'; state.np.imp = act === 'np-import';
        repaintModal(npHtml());
        var nbF = document.getElementById('pName');
        if (nbF) nbF.focus();
        break;
      }
      case 'np-step': {
        var nsV = el.dataset.v;
        if (!state.np || !$mdBack.classList.contains('open') || !$modal.querySelector('.np-top')) {   // มาจากหน้าต่างอื่น (แชร์เทมเพลต) — เปิดแกลเลอรีใหม่
          if (!state.np) npStart({ step: 'gallery' }); else { state.np.step = 'gallery'; npOpen(); }
          break;
        }
        var nsIn = document.getElementById('pName');
        if (nsIn) state.np.name = nsIn.value;
        state.np.step = nsV === 'secs' || nsV === 'form' ? nsV : 'gallery';
        if (state.np.step === 'gallery') state.np.tpl = null;
        repaintModal(npHtml());
        var nsF = $modal.querySelector(state.np.step === 'gallery' ? '.np-chips .on' : '.np-left input, .np-left select');
        if (nsF) nsF.focus();
        break;
      }
      case 'np-color': {
        var ncL = S.PALETTE, ncI = ncL.indexOf(state.np.color);
        state.np.color = ncL[(ncI + 1) % ncL.length];
        repaintModal(npHtml());
        break;
      }
      case 'np-sec-add': {
        if (state.np.secs.length >= 30) break;
        state.np.secs.push('');
        repaintModal(npHtml());
        var naIn = $modal.querySelectorAll('[data-act="np-sec"]');
        if (naIn.length) naIn[naIn.length - 1].focus();
        break;
      }
      case 'np-sec-del': {
        if (state.np.secs.length < 2) break;
        var ndI = +el.dataset.i;
        state.np.secs.splice(ndI, 1);
        repaintModal(npHtml());
        var ndIn = $modal.querySelectorAll('[data-act="np-sec"]');
        var ndF = ndIn[Math.min(ndI, ndIn.length - 1)];
        if (ndF) ndF.focus();
        break;
      }
      case 'project-menu': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var pmPop = openPop(el, projectMenu(id || state.route.id));
        if (pmPop) pmPop.classList.add('pm-pop');
        break;
      }
      case 'pm-sub': {                 // UX ธ.ค. ข้อ 11 — กาง/หุบเมนูย่อยในเมนู ⋯ ของโปรเจกต์ (เปิดได้ทีละอัน)
        var pmBox = el.closest('.pop');
        var pmList = pmBox && pmBox.querySelector('#pmsub-' + el.dataset.k);
        if (!pmList) break;
        var pmOpen = pmList.hidden;
        Array.prototype.forEach.call(pmBox.querySelectorAll('.pm-sub-list'), function (x) { x.hidden = true; });
        Array.prototype.forEach.call(pmBox.querySelectorAll('.pm-sub'), function (x) { x.setAttribute('aria-expanded', 'false'); });
        pmList.hidden = !pmOpen;
        el.setAttribute('aria-expanded', String(pmOpen));
        if (pmOpen) {
          var pmFirst = pmList.querySelector('button');
          if (pmFirst && e.detail === 0) pmFirst.focus();          // เปิดด้วยแป้นพิมพ์ — โฟกัสรายการแรก
          if (popAnchor) keepInView(pmBox, popAnchor.getBoundingClientRect());
          try { pmList.scrollIntoView({ block: 'nearest' }); } catch (er) { /* เบราว์เซอร์เก่า */ }
        }
        break;
      }

      /* --- พอร์ตโฟลิโอ --- */
      case 'new-portfolio': {
        askText(L('ชื่อพอร์ตโฟลิโอ'), L('พอร์ตโฟลิโอใหม่'), function (v) {
          if (!v) return;
          var nf = S.createPortfolio({ name: v });
          state.route = { type: 'portfolio', id: nf.id, view: 'list' };
          renderAll();
          toast(L('สร้างพอร์ตโฟลิโอแล้ว'));
        }, { ok: L('สร้างพอร์ตโฟลิโอ') });
        break;
      }
      case 'pf-menu':
        if (popIsOpenFor(el)) { closePops(); break; }
        openPop(el, portfolioMenu(id || state.route.id));
        break;
      case 'pf-rename': {
        closePops();
        var pf1 = S.portfolio(id);
        var pfRid = id;
        askText(L('ชื่อพอร์ตโฟลิโอ'), pf1 ? pf1.name : '', function (v) {
          if (v) { S.updatePortfolio(pfRid, { name: v }); renderAll(); }
        });
        break;
      }
      case 'pf-desc': {
        closePops();
        var pf2 = S.portfolio(id);
        var pfDid = id;
        askText(L('คำอธิบายพอร์ตโฟลิโอ'), pf2 ? pf2.description : '', function (v) {
          if (v === null) return;
          S.updatePortfolio(pfDid, { description: v });
          renderAll();
        });
        break;
      }
      case 'pf-look': closePops(); openModal(portfolioLookModal(id)); break;
      case 'save-pf-look': {
        var lf = S.portfolio(id);
        var ic2 = document.getElementById('pIcon');
        S.updatePortfolio(id, {
          color: pickedColor(lf.color),
          icon: (ic2 && ic2.value.trim()) || lf.icon
        });
        closeModal();
        renderAll();
        break;
      }
      case 'pf-delete': {
        closePops();
        var pf3 = S.portfolio(id);
        if (!pf3) break;
        var dpfId = id;
        askConfirm(L('ลบพอร์ตโฟลิโอ “{name}”?', { name: pf3.name }),
          L('โปรเจกต์ข้างในจะยังอยู่ครบ ลบแค่กล่องที่ใช้จัดกลุ่ม'), function () {
            S.deletePortfolio(dpfId);
            state.route = { type: 'home' };
            renderAll();
            toast(L('ลบพอร์ตโฟลิโอแล้ว'), L('ย้อนกลับ'), 'undo');
          }, { ok: L('ลบพอร์ตโฟลิโอ') });
        break;
      }
      case 'pf-add': closePops(); openModal(portfolioAddModal(el.dataset.pf || state.route.id)); break;
      case 'pf-pick-multi': {
        var pmIds = [].slice.call($modal.querySelectorAll('.pf-cb:checked')).map(function (x) { return x.value; });
        if (!pmIds.length) { toast(L('เลือกโปรเจกต์อย่างน้อยหนึ่งโปรเจกต์')); break; }
        var pmN = S.batch('เพิ่มโปรเจกต์เข้าพอร์ตโฟลิโอ', null, function () {
          var c = 0;
          pmIds.forEach(function (pid) { if (S.addToPortfolio(el.dataset.pf, pid)) c++; });
          return c;
        });
        openModal(portfolioAddModal(el.dataset.pf));
        renderAll();
        toast(L('เพิ่มแล้ว {n} โปรเจกต์', { n: pmN }), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'pf-pick': {
        S.addToPortfolio(el.dataset.pf, el.dataset.id);
        openModal(portfolioAddModal(el.dataset.pf));
        renderAll();
        break;
      }
      case 'pf-sel': {
        e.stopPropagation();
        var sl = state.pfSel = state.pfSel || [], si = sl.indexOf(id);
        if (si >= 0) sl.splice(si, 1); else sl.push(id);
        renderAll();
        break;
      }
      case 'pfb-clear': state.pfSel = []; renderAll(); break;
      case 'pfb-remove': {
        var rn = S.pfBulk(el.dataset.pf, state.pfSel || [], 'remove');
        state.pfSel = []; renderAll();
        toast(L('ถอดออกจากพอร์ตโฟลิโอแล้ว {n} รายการ', { n: rn }), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'pf-remove': {
        e.stopPropagation();
        S.removeFromPortfolio(el.dataset.pf, id);
        renderAll();
        toast(L('ถอดออกจากพอร์ตโฟลิโอแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'pf-status':
        if (popIsOpenFor(el)) { closePops(); break; }
        openPop(el, portfolioStatusMenu(id));
        break;
      case 'pf-pick-status':
        closePops();
        S.setPortfolioStatus(id, el.dataset.v, null);
        renderAll();
        toast(L('ตั้งสถานะเป็น “{s}” แล้ว', { s: L(R.projectState(el.dataset.v).label) }),
          L('ย้อนกลับ'), 'undo');
        break;
      case 'pf-clear-status':
        closePops();
        S.updatePortfolio(id, { status: null });
        renderAll();
        break;
      case 'add-to-portfolio': {
        closePops();
        openModal(addProjectToPortfolioModal(id || state.route.id));
        break;
      }
      case 'pf-toggle-project': {
        var pfid = el.dataset.pf, prid = el.dataset.id;
        var f4 = S.portfolio(pfid);
        if (f4 && f4.projectIds.indexOf(prid) >= 0) S.removeFromPortfolio(pfid, prid);
        else S.addToPortfolio(pfid, prid);
        openModal(addProjectToPortfolioModal(prid));
        renderAll();
        break;
      }

      case 'project-settings':
        closePops();
        /* Sprint 1C — สลับแท็บในหน้าต่างเดิม = เก็บร่างของแท็บรายละเอียดไว้ เปิดใหม่จากเมนู = เริ่มจากค่าจริง */
        if ($modal.contains(el) && $modal.querySelector('.prj-set')) psCapture();
        else psDraft = null;
        openModal(projectSettingsModal(id || state.route.id, el.dataset.tab), true);
        break;
      case 'save-project-details': {
        if (!psSave(id)) break;          // Sprint 1C — บันทึกจากร่าง (กดได้จากทุกแท็บ)
        closeModal();
        renderAll();
        toast(L('บันทึกการตั้งค่าแล้ว'));
        break;
      }
      case 'set-depmode': {
        var pm = S.project(id);
        S.updateProject(id, {
          depShift: { mode: el.value, scope: (pm.depShift && pm.depShift.scope) || 'downstream' }
        });
        openModal(projectSettingsModal(id, 'deps'), true);
        refreshOpts();
        break;
      }
      case 'set-depscope': {
        var pm2 = S.project(id);
        S.updateProject(id, {
          depShift: { mode: (pm2.depShift && pm2.depShift.mode) || 'maintain', scope: el.value }
        });
        openModal(projectSettingsModal(id, 'deps'), true);
        refreshOpts();
        break;
      }
      /* set-workdays เป็น select จึงรับที่ตัวจัดการ change ไม่ใช่ที่นี่ */

      case 'project-look':
        closePops();
        openModal(projectLookModal(id || state.route.id));
        break;
      case 'save-project-look': {
        var lp = S.project(id);
        var icoEl = document.getElementById('pIcon');
        S.updateProject(id, {
          color: pickedColor(lp.color),
          icon: (icoEl && icoEl.value.trim()) || lp.icon
        });
        closeModal();
        renderAll();
        break;
      }

      case 'copy-project-link': {
        closePops();
        var lp2 = S.project(id);
        copyText(global.location.origin + global.location.pathname +
          '#/project/' + id + '/' + S.viewAlias(lp2.defaultView || 'list'), L('คัดลอกลิงก์แล้ว'));
        break;
      }
      case 'export-csv': {
        closePops();
        var pe2 = S.project(id);
        downloadText(S.projectCsv(id), safeFileName(pe2.name) + '.csv', 'text/csv;charset=utf-8');
        toast(L('ส่งออกไฟล์ CSV แล้ว'));
        break;
      }
      case 'import-csv':
        closePops();
        pickCsvFile(id);
        break;
      case 'import-asana':   // Autos+Import — คำแนะนำสั้น ๆ แล้วเลือกไฟล์ → ตัวนำเข้า CSV เดิมพร้อมค่าตั้งต้นของ Asana
        closePops();
        if (flagOff('asanaImport')) break;
        openModal(asanaGuideModal(id || state.route.id));
        break;
      /* --- สิทธิ์รายโปรเจกต์ --- */
      /* ปิดเมนูโปรเจกต์ก่อน ไม่งั้นเมนูลอยค้างอยู่หลังหน้าต่าง (แบบเดียวกับฟอร์ม/เทมเพลตที่เปิดจากเมนูเดียวกัน) */
      case 'project-access': closePops(); openModal(projectAccessModal(id || state.route.id)); break;
      case 'set-visibility': {
        /* adm-share C — เดิมกดครั้งเดียวเปลี่ยนเป็นส่วนตัวทันที คนที่ทำงานอยู่ (ผู้รับผิดชอบ ผู้ติดตาม คนที่เพิ่งแก้) หลุดออก
         * ตอนนี้ถามก่อนและบอกว่าใครจะถูกเพิ่มเป็นสมาชิกให้ (ชั้นข้อมูลเพิ่มให้ในจุดย้อนกลับเดียวกับการเปลี่ยน) */
        var svPid = id, svV = el.dataset.v, svP = S.project(id);
        var svDo = function () {
          if (!S.setProjectVisibility(svPid, svV)) { denyToast(); return; }
          if (document.querySelector('.sh-modal')) openModal(projectAccessModal(svPid));
          renderAll();
          toast(svV === 'private' ? L('เปลี่ยนเป็นส่วนตัวแล้ว') : L('เปิดให้ทั้งองค์กรแล้ว'), L('ย้อนกลับ'), 'undo');
        };
        if (svV !== 'private' || !svP || svP.visibility === 'private') { svDo(); break; }
        var svPlan = S.privatizePlan(svPid);
        var svNames = svPlan.map(function (x) {
          return x.user.name + (x.why.indexOf('owner') >= 0 ? ' (' + L('เจ้าของ') + ')' : '');
        });
        askConfirm(L('เปลี่ยนเป็นส่วนตัว?'), svPlan.length
          ? L('คนที่ทำงานอยู่ {n} คน ({names}) จะถูกเพิ่มเป็นสมาชิกให้ คนอื่นในองค์กรจะมองไม่เห็นโปรเจกต์นี้',
              { n: svPlan.length, names: svNames.slice(0, 6).join(', ') + (svNames.length > 6 ? ' …' : '') })
          : L('คนอื่นในองค์กรจะมองไม่เห็นโปรเจกต์นี้'), svDo, { ok: L('เปลี่ยนเป็นส่วนตัว'), safe: true });
        askBack = function () { openModal(projectAccessModal(svPid)); };
        break;
      }
      /* adm-share A — เลือกคนที่จะเชิญได้หลายคน (ชิป) แล้วกด "เชิญ" ครั้งเดียว */
      case 'share-pick':
      case 'share-unpick': {
        var spSel = state.shareSel && state.shareSel.pid === id ? state.shareSel : { pid: id, ids: [], lvl: null };
        var spU = el.dataset.user;
        spSel.ids = spSel.ids.filter(function (x) { return x !== spU; });
        if (act === 'share-pick') spSel.ids.push(spU);
        state.shareSel = spSel;
        openModal(projectAccessModal(id));
        var spQ = document.getElementById('shQ');
        if (spQ) setTimeout(function () { spQ.focus(); }, 50);
        break;
      }
      case 'share-invite': {
        var siSel = state.shareSel && state.shareSel.pid === id ? state.shareSel.ids : [];
        var siLvl = (document.getElementById('shLevel') || {}).value || 'edit';
        if (!siSel.length) { toast(L('เลือกคนที่จะเชิญก่อน')); break; }
        var siRes = S.inviteToProject(id, siSel, siLvl);
        if (!siRes) break;
        state.shareSel = null;
        openModal(projectAccessModal(id));
        renderAll();
        toast(L('เชิญ {n} คนเข้าโปรเจกต์แล้ว', { n: siRes.added.length }) + (siRes.capped.length
          ? ' · ' + L('{n} คนได้สิทธิ์ตามบทบาทในองค์กร', { n: siRes.capped.length }) : ''), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'share-team-add': {
        var stT = (document.getElementById('shTeam') || {}).value, stL = (document.getElementById('shTeamLvl') || {}).value || 'edit';
        if (!stT) break;
        if (!S.shareProjectWithTeam(id, stT, stL)) { denyToast(); break; }
        openModal(projectAccessModal(id));
        renderAll();
        toast(L('แชร์ให้ทีมแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'org-domains-save': {       // adm-share D — โดเมนอีเมลของบริษัท
        var odEl = document.getElementById('orgDomains');
        var odRes = S.setOrgDomains(odEl ? odEl.value : '');
        if (!odRes.ok) {
          if (odRes.bad && odRes.bad.length) {
            toast(L('โดเมนไม่ถูกต้อง: {d}', { d: odRes.bad.join(', ') }));
            if (odEl) odEl.focus();
          }
          break;
        }
        renderAll();
        toast(odRes.domains.length ? L('บันทึกโดเมนแล้ว: {d}', { d: odRes.domains.join(', ') }) : L('ล้างโดเมนแล้ว ทุกคนที่เข้าครั้งแรกเป็นสมาชิก'),
          L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'share-team-drop':
        if (!S.shareProjectWithTeam(id, el.dataset.t, null)) { denyToast(); break; }
        openModal(projectAccessModal(id));
        renderAll();
        toast(L('เลิกแชร์ให้ทีมแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      case 'toggle-lock':
        S.setProjectLocked(id, el.checked);
        openModal(projectAccessModal(id));
        toast(el.checked ? L('ล็อกรายชื่อสมาชิกแล้ว') : L('ปลดล็อกแล้ว'));
        break;
      case 'pick-access': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var pid = id, uid2 = el.dataset.user;
        var ah2 = '';
        /* adm-share B — ระดับที่เกินเพดานของบทบาทในองค์กรเลือกไม่ได้ (ผู้ชมได้สูงสุดดูอย่างเดียว บุคคลภายนอกสูงสุดแก้ไขได้) */
        var paRank = { view: 1, comment: 2, edit: 3, admin: 4 };
        var paCeil = paRank[S.accessCap(uid2)] || 4, paU = S.user(uid2);
        var paGrant = paRank[S.accessGrantCap(pid)] || 0;       // H2 — ให้ได้ไม่เกินสิทธิ์ของคนให้
        var paCur = (S.memberAccessInfo(pid, uid2) || {}).granted;
        S.PROJECT_ACCESS.forEach(function (a) {
          var overMe = (paRank[a.id] || 0) > paGrant;
          var off = (paRank[a.id] || 0) > paCeil || overMe;
          ah2 += '<button class="role-opt' + (a.id === paCur ? ' on' : '') + '"' + (off
            ? ' disabled title="' + R.esc(overMe ? L('ให้สิทธิ์เกินระดับของคุณเองไม่ได้')
              : L('บทบาทในองค์กรของ {name} คือ ‘{role}’ จึงให้ระดับนี้ไม่ได้ เปลี่ยนบทบาทได้ที่ จัดการองค์กร',
                { name: paU ? paU.name : '', role: R.roleLabel(paU && paU.role) })) + '"'
            : ' data-act="set-access" data-id="' + R.esc(pid) + '" data-user="' + R.esc(uid2) + '" data-a="' + a.id + '"') + '>' +
            I(a.id === 'admin' ? 'shield' : a.id === 'view' ? 'search' : 'users') +
            '<span><b>' + L(a.label) + '</b><em>' + (off ? R.esc(overMe ? L('เกินสิทธิ์ของคุณ') : L('เกินบทบาทในองค์กร')) : L(a.desc)) + '</em></span></button>';
        });
        openPop(el, ah2);
        break;
      }
      case 'set-access':
        closePops();
        S.setProjectMember(id, el.dataset.user, el.dataset.a);
        openModal(projectAccessModal(id));
        renderAll();
        break;
      case 'drop-member': {
        var dm = S.user(el.dataset.user);
        var dmPid = id, dmUid = el.dataset.user;
        askConfirm(L('ถอด “{name}” ออกจากโปรเจกต์นี้?', { name: dm ? dm.name : '' }), '',
          function () {
            if (!S.removeProjectMember(dmPid, dmUid)) {
              toast(L('ต้องเหลือผู้ดูแลโปรเจกต์อย่างน้อยหนึ่งคน'));
              return;
            }
            openModal(projectAccessModal(dmPid));
            renderAll();
          }, { ok: L('ถอดออก') });
        break;
      }

      case 'view-menu':
        if (popIsOpenFor(el)) { closePops(); break; }
        var atPop = openPop(el, viewMenu(id || state.route.id));
        if (atPop) { atPop.classList.add('pop-addtab'); keepInView(atPop, el.getBoundingClientRect()); }
        break;
      case 'toggle-view': {
        var vw = el.dataset.view;
        if (!S.toggleProjectView(id, vw)) { toast(L('ต้องเหลืออย่างน้อยหนึ่งมุมมอง')); break; }
        /* ถ้าเพิ่งปิดมุมมองที่เปิดค้างอยู่ ต้องย้ายไปมุมมองที่ยังเหลือ ไม่ใช่ปล่อยหน้าว่าง */
        var left = S.shownViews(id);
        if (left.indexOf(state.route.view) < 0) state.route.view = left[0];
        renderAll();
        openPop(document.querySelector('[data-act="view-menu"]'), viewMenu(id));
        break;
      }

      case 'status-menu':
        if (popIsOpenFor(el)) { closePops(); break; }
        openPop(el, statusMenu(id || state.route.id));
        break;
      case 'pick-status': {
        closePops();
        /* ส่ง null เป็นข้อความ แปลว่าเปลี่ยนแค่สี ไม่ล้างรายงานที่คนเขียนไว้
         * คนเปลี่ยนสีเร็ว ๆ ระหว่างวันบ่อยกว่าเขียนรายงานใหม่ทุกครั้ง */
        S.setProjectStatus(id, el.dataset.v, null);
        renderAll();
        var stp = R.projectState(el.dataset.v);
        toast(L('ตั้งสถานะเป็น “{s}” แล้ว', { s: L(stp.label) }), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'clear-status':
        closePops();
        S.updateProject(id, { status: null });
        renderAll();
        toast(L('ล้างสถานะแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      case 'update-status':
        closePops();
        openStatusBuilder(id || state.route.id);
        break;
      case 'save-status': {
        /* 3b — ตัวสร้างรายงานแบบบล็อก (สำเนาอยู่ใน state.sb) */
        var sbx = state.sb;
        if (!sbx) break;
        if (!sbx.blocks.some(function (b) { return String(b.text || '').trim(); }) && !sbx.hl.length) {
          toast(L('เขียนอย่างน้อยหนึ่งบล็อก หรือเลือกไฮไลต์'));
          break;
        }
        var sbe = S.postStatusUpdate(sbx.pid, { state: sbx.state, title: sbx.title, blocks: sbx.blocks, hl: sbx.hl, period: sbx.period });
        if (!sbe) { denyToast(); break; }
        state.sb = null;
        closeModal();
        renderAll();
        toast(L('อัปเดตสถานะแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'sb-state': state.sb.state = el.dataset.v; refresh3b(statusBuilderHtml(), true); break;
      case 'sb-del': state.sb.blocks.splice(+el.dataset.i, 1); refresh3b(statusBuilderHtml(), true); break;
      case 'sb-up': {
        var sbl = state.sb.blocks, sbi = +el.dataset.i;
        if (sbi > 0) { var sbt = sbl[sbi - 1]; sbl[sbi - 1] = sbl[sbi]; sbl[sbi] = sbt; }
        refresh3b(statusBuilderHtml(), true);
        break;
      }
      case 'sb-hl': {
        var shl = state.sb.hl, shk = el.dataset.k;
        if (el.checked && shl.indexOf(shk) < 0) shl.push(shk);
        if (!el.checked) state.sb.hl = shl.filter(function (k) { return k !== shk; });
        refresh3b(statusBuilderHtml(), true);
        break;
      }
      case 'sb-remind': {
        S.setStatusRemind(state.sb.pid, el.checked);
        refresh3b(statusBuilderHtml(), true);
        toast(el.checked ? L('จะเตือนเจ้าของโปรเจกต์ทุกวันศุกร์') : L('ปิดการเตือนแล้ว'));
        break;
      }
      case 'sb-tpl-save': {
        var sbs = state.sb;
        askText(L('ชื่อเทมเพลตรายงาน'), '', function (v) {
          if (v) S.saveStatusTemplate(v, { blocks: sbs.blocks, hl: sbs.hl, period: sbs.period });
          state.sb = sbs;
          openModal(statusBuilderHtml(), true);
          if (v) toast(L('บันทึกเทมเพลตรายงานแล้ว'));
        }, { ok: L('บันทึก') });
        break;
      }
      case 'sb-tpl-del':
        if (S.deleteStatusTemplate(id)) refresh3b(statusBuilderHtml(), true);
        break;
      case 'toggle-archive': {
        var ap = S.project(id);
        S.archiveProject(id, !ap.archived);
        closeModal();
        toast(ap.archived ? L('เอากลับจากคลังแล้ว') : L('เก็บเข้าคลังแล้ว'));
        break;
      }
      case 'dup-project': {
        /* Sprint 1C — หน้าต่างเดียวตั้งชื่อ เลือกเอางาน (เฉพาะที่ยังไม่เสร็จได้) และเลื่อนวันทั้งโปรเจกต์ */
        closePops();
        if (S.project(id)) openModal(dupProjectModal(id));
        break;
      }
      case 'dup-sync': dupSync(); break;
      case 'dup-project-go': {
        var dTasks = document.getElementById('dupTasks'), dShift = document.getElementById('dupShift');
        var dStart = (document.getElementById('dupStart') || {}).value || '';
        if (dShift && dShift.checked && !/^\d{4}-\d\d-\d\d$/.test(dStart)) { toast(L('เลือกวันเริ่มใหม่ก่อน')); break; }
        var dp2 = S.duplicateProject(id, {
          name: (document.getElementById('dupName') || {}).value || '',
          tasks: !!(dTasks && dTasks.checked),
          openOnly: !!(dTasks && dTasks.checked && (document.getElementById('dupOpen') || {}).checked),
          shiftTo: dShift && dShift.checked ? dStart : null
        });
        closeModal();
        if (dp2) { goProject(dp2.id); toast(L('คัดลอกโปรเจกต์แล้ว')); }
        break;
      }
      case 'delete-project': {
        var dp = S.project(id), dpId = id;
        if (!dp) break;
        askConfirm(L('ลบโปรเจกต์ “{name}”?', { name: dp.name }),
          L('โปรเจกต์และงานที่อยู่เฉพาะในโปรเจกต์นี้จะไปอยู่ในถังขยะ กู้คืนได้ภายใน {n} วัน', { n: S.TRASH_DAYS }), function () {
            S.deleteProject(dpId);
            state.route = { type: 'home' };
            renderAll();
            toast(L('ย้ายโปรเจกต์ไปถังขยะแล้ว'), L('ย้อนกลับ'), 'undo');
          }, { ok: L('ลบโปรเจกต์') });
        break;
      }

      /* --- fields --- */
      case 'manage-fields': closePops(); openModal(fieldsModal(id)); break;     // เปิดจากเมนูโปรเจกต์ — ปิดเมนูก่อน
      case 'reset-cols':
        S.resetColWidths(id);
        closeModal();
        toast(L('คืนความกว้างคอลัมน์เดิมแล้ว'));
        break;
      case 'add-field': {
        var fn = document.getElementById('fName').value.trim();
        if (!fn) { toast(L('ใส่ชื่อฟิลด์ก่อน')); break; }
        var opts = document.getElementById('fOptions').value
          .split(',').map(function (x) { return x.trim(); })
          .filter(function (x) { return x; })
          /* ส่งเป็น { name, color } ตรงรูปแบบที่เก็บ ไม่พึ่งให้ store แปลงจากสตริงให้ */
          .map(function (x, i) { return { name: x, color: S.OPTION_COLORS[i % S.OPTION_COLORS.length] }; });
        var ftype = document.getElementById('fType').value;
        var ftDef = S.FIELD_TYPES.filter(function (x) { return x.id === ftype; })[0];
        S.addField(projectId, { name: fn, type: ftype, options: ftDef && ftDef.hasOptions ? opts : [] });
        openModal(fieldsModal(projectId));
        break;
      }
      case 'delete-field':
        S.deleteField(projectId, el.dataset.field);
        openModal(fieldsModal(projectId));
        toast(L('ย้ายฟิลด์ไปถังขยะแล้ว'), L('ย้อนกลับ'), 'undo');
        break;

      /* --- 3a อัตโนมัติ --- */
      case 'auto-open':
        closePops();
        if (optOpen()) closeOpts();
        openAuto(id || state.route.id);
        break;
      case 'auto-sec': {
        /* ธ.ค. 2026 — ไม่สร้างกฎให้เอง: มีกฎที่เกี่ยวกับคอลัมน์นี้ = เปิดรายการ ยังไม่มี = เปิด "เพิ่มอัตโนมัติ" (การ์ดที่เลือกใช้คอลัมน์นี้) */
        var asPid = state.route.id;
        var asHas = S.automations(asPid).some(function (a) { return S.autoTouchesSection(a, sectionId); });
        openAuto(asPid, { sec: sectionId, tab: asHas || !S.canEditAutos(asPid) ? 'list' : 'gallery' });
        break;
      }
      case 'auto-sec-clear': state.auto.sec = null; refreshAuto(); break;
      case 'auto-tab': state.auto.tab = el.dataset.v === 'runs' ? 'runs' : el.dataset.v === 'gallery' ? 'gallery' : 'list'; refreshAuto(); break;
      case 'auto-gal-cat': state.auto.cat = el.dataset.v; refreshAuto(); break;
      case 'auto-lib-save': {   // Autos+Import — บันทึกกฎเป็นกฎของทีม (เจ้าของ/ผู้ดูแลโปรเจกต์)
        var lsA = S.automation(state.auto.pid, el.dataset.auto);
        if (lsA && S.saveRuleToLibrary(state.auto.pid, lsA.id, autoTitle(state.auto.pid, lsA))) toast(L('บันทึกเป็นกฎของทีมแล้ว'), L('ย้อนกลับ'), 'undo');
        else denyToast();
        break;
      }
      case 'auto-lib-use': {
        var luR = S.libraryRuleFor(state.auto.pid, el.dataset.v);
        if (!luR) break;
        autoEditStart(state.auto.pid, luR.rule, true);
        if (luR.unmapped.length) toast(L('จับคู่ตามชื่อไม่ได้ เลือกเองในกฎ: {n}', { n: luR.unmapped.join(', ') }));
        break;
      }
      case 'auto-lib-del': {
        var ldId = el.dataset.v;
        askConfirm(L('ลบกฎนี้ออกจากคลังของทีม?'), L('กฎที่ถูกนำไปใช้ในโปรเจกต์แล้วไม่ได้รับผลกระทบ'), function () {
          if (S.deleteLibraryRule(ldId)) { refreshAuto(); toast(L('ลบออกจากคลังแล้ว'), L('ย้อนกลับ'), 'undo'); } else denyToast();
        }, { ok: L('ลบ') });
        break;
      }
      case 'auto-tpl': {   // QA-B — เริ่มกฎใหม่จากเทมเพลต (ยังไม่บันทึก ตรวจและแก้ก่อนได้)
        var tplA = global.Auto2.build(state.auto.pid, el.dataset.v, state.auto.sec);
        if (tplA) autoEditStart(state.auto.pid, tplA, true);
        break;
      }
      case 'auto-new': {
        /* ธ.ค. 2026 — "เริ่มจากศูนย์" แบบ Asana: ยังไม่มีทริกเกอร์ ผังขึ้นการ์ด "อะไรเป็นตัวเริ่มเวิร์กโฟลว์นี้?"
         * การ์ด "สร้างอัตโนมัติเอง" ในหน้าเพิ่มอัตโนมัติ */
        var anPid = state.auto.pid;
        autoEditStart(anPid, { name: '', on: true, chain: false,
          trigger: sectionId ? autoNewTrig(anPid, 'moved', sectionId) : { type: '' },
          paths: [{ conds: [], acts: [] }], els: null }, true);
        break;
      }
      case 'auto-edit': {
        var aeA = S.automation(state.auto.pid, el.dataset.auto);
        if (aeA) autoEditStart(state.auto.pid, aeA, false);
        break;
      }
      case 'auto-back': state.auto.edit = null; refreshAuto(); break;
      case 'auto-toggle': {
        /* สวิตช์ในแถวของรายการ — store แก้ a.on ในตัวเลย จึงจำค่าที่จะเปลี่ยนไปไว้ก่อน (เดิมข้อความแจ้งกลับด้าน)
         * กฎที่ยังต้องแก้ (เช่นเซกชันปลายทางถูกลบ) ไม่ให้เปิด บอกว่าต้องแก้อะไร */
        var atPid = state.auto.pid, atA = S.automation(atPid, el.dataset.auto);
        if (!atA) break;
        var atOn = !atA.on, atBad = atOn ? S.autoIssue(atPid, atA) : null;
        if (atBad) { toast(L('เปิดใช้งานไม่ได้ ต้องแก้: {m}', { m: L(atBad) })); break; }
        if (S.setAutomationOn(atPid, atA.id, atOn)) {
          refreshAuto();
          toast(atOn ? L('เปิดอัตโนมัติแล้ว') : L('ปิดอัตโนมัติแล้ว'), L('ย้อนกลับ'), 'undo');
        } else denyToast();
        break;
      }
      case 'ae-dup': {          // ⋯ ในตัวสร้าง → ทำสำเนา (ออกจากตัวสร้างไปที่รายการ เหมือนกด "ทำสำเนา" ในรายการ)
        closePops();
        var dupId = state.auto && state.auto.edit && state.auto.edit.a.id;
        if (!dupId) break;
        state.auto.edit = null;
        state.auto.tab = 'list';
        var dupA = S.automation(state.auto.pid, dupId);
        var dupOk = S.duplicateAutomation(state.auto.pid, dupId, dupA && !dupA.name ? autoTitle(state.auto.pid, dupA) : '');
        refreshAuto();
        toast(dupOk ? L('ทำสำเนาแล้ว (ปิดไว้ก่อน)') : L('ทำสำเนาไม่ได้ (สูงสุด 50 รายการต่อโปรเจกต์)'), dupOk ? L('ย้อนกลับ') : undefined, dupOk ? 'undo' : undefined);
        break;
      }
      case 'auto-dup':
        if (S.duplicateAutomation(state.auto.pid, el.dataset.auto, (function (da) { return da && !da.name ? autoTitle(state.auto.pid, da) : ''; })(S.automation(state.auto.pid, el.dataset.auto)))) {
          refreshAuto();
          toast(L('ทำสำเนาแล้ว (ปิดไว้ก่อน)'), L('ย้อนกลับ'), 'undo');
        } else toast(L('ทำสำเนาไม่ได้ (สูงสุด 50 รายการต่อโปรเจกต์)'));
        break;
      case 'auto-del': {
        closePops();
        var adPid = state.auto.pid, adId = el.dataset.auto, adA = S.automation(adPid, adId);
        if (!adA) break;
        var adGo = function () {
          S.deleteAutomation(adPid, adId);
          if (state.auto.edit && state.auto.edit.a.id === adId) { state.auto.edit = null; state.auto.tab = 'list'; }   // ลบจากเมนู ⋯ ของตัวสร้าง
          autoOpenModal();
          toast(L('ลบอัตโนมัติแล้ว'), L('ย้อนกลับ'), 'undo');
        };
        /* ลบจากในตัวสร้าง — ยกเลิกแล้วต้องกลับไปที่ตัวสร้างเดิม ไม่ใช่หายไปทั้งบาน */
        if (state.auto.edit) askChoice(L('ลบอัตโนมัตินี้?'), autoTitle(adPid, adA), [{ label: L('ลบ'), primary: true, run: adGo }], { back: autoOpenModal });
        else askConfirm(L('ลบอัตโนมัตินี้?'), autoTitle(adPid, adA), adGo, { ok: L('ลบ'), back: autoOpenModal });   // ยกเลิก = กลับไปที่รายการ
        break;
      }
      case 'ae-save': {
        var es = state.auto.edit;
        if (!es) break;
        /* ธ.ค. 2026 — ปัญหาที่ต้องแก้ก่อนเผยแพร่: เปิดการ์ด/แผงที่เกี่ยวให้เห็น แล้วโฟกัสช่องนั้น */
        var aeShow = function (sel, q) {
          es.sel = sel; es.next = null; es.tab = 'build';
          refreshAuto();
          var f = q && $modal.querySelector(q);
          if (f) f.focus();
        };
        if (!abTrigReady(es.a)) {
          toast(L('เลือกก่อนว่าอะไรเป็นตัวเริ่มอัตโนมัตินี้'));
          es.sel = null; es.next = 'start'; es.tab = 'build';
          refreshAuto();
          var stB = $modal.querySelector('.ab-menu .ab-mi');
          if (stB) stB.focus();
          break;
        }
        var hasAct = es.a.paths.some(function (pt) { return pt.acts.length; }) || (es.a.els && es.a.els.length);
        if (!hasAct) {
          toast(L('ใส่การกระทำอย่างน้อยหนึ่งอย่าง'));
          es.sel = null; es.next = '0'; es.tab = 'build';
          refreshAuto();
          var naB = $modal.querySelector('.ab-menu .ab-mi');
          if (naB) naB.focus();
          break;
        }
        if (es.a.trigger.type === 'field' && !es.a.trigger.field) { toast(L('เลือกฟิลด์ของทริกเกอร์ก่อน')); aeShow({ k: 'trig' }, '[data-act="ae-tp"][data-k="field"]'); break; }
        /* UX ธ.ค. ข้อ 2 — ค่าที่ต้องเลือกเอง (จากเทมเพลต) และเซกชันปลายทางที่ยังว่าง ต้องเลือกก่อนบันทึก */
        if (es.a._needVal && es.a.trigger.type === 'field' && !es.a.trigger.val) {
          toast(L('เลือกค่าของฟิลด์ที่ทำให้กฎทำงานก่อนบันทึก'));
          aeShow({ k: 'trig' }, '[data-act="ae-tp"][data-k="val"]');
          break;
        }
        var noSec = null;
        es.a.paths.map(function (pt, i) { return [i, pt.acts]; }).concat([[-1, es.a.els || []]]).forEach(function (pa) {
          pa[1].forEach(function (x, i) { if (!noSec && x.type === 'section' && !x.sec) noSec = { k: 'act', p: pa[0], i: i }; });
        });
        if (noSec) {
          toast(L('เลือกเซกชันปลายทางของ “ย้ายไปเซกชัน” ก่อนบันทึก'));
          aeShow(noSec, '.ab-side [data-act="ae-ap"][aria-invalid="true"]');
          break;
        }
        delete es.a._needVal;
        if (es.isNew) es.a.on = true;          // เผยแพร่ = เปิดใช้งาน (ฉบับร่างอยู่ในหน้าจอเท่านั้น)
        var aeSave = function () {
          var saved = S.saveAutomation(es.pid, es.a);
          if (!saved) { denyToast(); if (!$mdBack.classList.contains('open')) autoOpenModal(); return; }
          state.auto.edit = null;
          state.auto.tab = 'list';
          if (state.auto.sec && !S.autoTouchesSection(saved, state.auto.sec)) state.auto.sec = null;   // กฎใหม่ต้องเห็นในรายการหลังเผยแพร่
          if (!$mdBack.classList.contains('open')) autoOpenModal();
          else refreshAuto();
          toast(es.isNew ? L('เผยแพร่อัตโนมัติแล้ว') : L('บันทึกอัตโนมัติแล้ว'), L('ย้อนกลับ'), 'undo');
        };
        /* อัตโนมัติที่มอบงาน/เพิ่มผู้ติดตาม/สร้างงานให้คนที่ระบุชื่อไว้ ในโปรเจกต์ปิดที่คนนั้นไม่ได้เป็นสมาชิก
         * = เขาจะเห็นทุกงานที่อัตโนมัติไปแตะ เตือนตอนบันทึก (ยกเลิก = กลับไปหน้าแก้อัตโนมัติ ไม่บันทึก)
         * คนจากตัวแปร (คนสร้างงาน คนที่ทำให้ทำงาน) รู้ตอนรันเท่านั้น ตรวจล่วงหน้าไม่ได้ */
        var aeBack = function () { if (state.auto.edit === es) autoOpenModal(); };
        var aePeople = function () { confirmFutureReveal(es.pid, autoPeople(es.a), L('อัตโนมัตินี้'), aeSave, aeBack); };
        /* กฎในโปรเจกต์ปิดที่ "เพิ่มเข้าโปรเจกต์อื่น" ซึ่งเปิดให้ทั้งองค์กร = งาน (และความเห็นทุกอัน) ในโปรเจกต์ปิด
         * จะโผล่ให้ทุกคนเห็น เตือนก่อนบันทึก ยกเลิก = กลับไปหน้าแก้กฎ */
        var aeOrg = autoOrgTargets(es.pid, es.a);
        if (aeOrg.length) {
          askChoice(L('กฎนี้จะเอางานออกไปให้ทั้งองค์กรเห็น'),
            L('“{p}” เป็นโปรเจกต์ปิด แต่กฎนี้เพิ่มงานเข้า {q} ซึ่งเปิดให้ทุกคนในองค์กร งานที่ถูกเพิ่มรวมถึงความเห็นและไฟล์แนบจะเห็นได้ทั้งองค์กร',
              { p: (S.project(es.pid) || {}).name || '', q: aeOrg.map(function (q) { return '“' + q.name + '”'; }).join(', ') }),
            [{ label: L('บันทึกต่อ'), primary: true, run: aePeople }], { back: aeBack });
        } else aePeople();
        break;
      }

      /* ---- ธ.ค. 2026 — ตัวสร้างแบบ Asana: เลือกการ์ด เมนู "อะไรเกิดขึ้นต่อ?" รายการทริกเกอร์/การกระทำ ทางแยก ---- */
      case 'ae-sel': {
        var sE = state.auto && state.auto.edit;
        if (!sE) break;
        closePops();
        var sK = el.dataset.k;
        sE.next = null;
        sE.sel = sK ? { k: sK, p: el.dataset.p != null ? +el.dataset.p : undefined, i: el.dataset.i != null ? +el.dataset.i : undefined } : null;
        if (sK === 'trig-pick' && !abTrigReady(sE.a)) sE.sel.fresh = true;
        refreshAuto();
        /* รายการให้เลือก = โฟกัสช่องค้นหา (แบบ Asana) · คีย์บอร์ดกดการ์ด = เข้าแผงตั้งค่า */
        var sF = sK === 'trig-pick' || sK === 'act-pick' ? $modal.querySelector('.ab-side .ab-q')
          : sK && e.detail === 0 ? $modal.querySelector('.ab-side .ab-sb select, .ab-side .ab-sb input, .ab-side .ab-sb button') : null;
        if (sF) sF.focus();
        break;
      }
      case 'ae-next': {
        var nE = state.auto && state.auto.edit;
        if (!nE) break;
        nE.next = nE.next === el.dataset.v ? null : el.dataset.v;
        refreshAuto();
        if (nE.next) { var nF = $modal.querySelector('.ab-menu .ab-mi'); if (nF && e.detail === 0) nF.focus(); }
        break;
      }
      case 'ae-pick-trig': {
        var ptE = state.auto && state.auto.edit;
        if (!ptE) break;
        ptE.a.trigger = autoNewTrig(ptE.pid, el.dataset.v, ptE.a.trigger && ptE.a.trigger.sec);
        if (ptE.dry) ptE.dry.stale = true;
        ptE.next = null;
        ptE.sel = { k: 'trig' };
        refreshAuto();
        break;
      }
      case 'ae-pick-act': {
        var paE = state.auto && state.auto.edit;
        if (!paE) break;
        var paL = auActs(el.dataset.p);
        if (paL.length >= S.AUTO_MAX_ACTS) { toast(L('ครบ {n} ขั้นตอนแล้ว', { n: S.AUTO_MAX_ACTS })); break; }
        paL.push(autoNewAct(paE.pid, el.dataset.v));
        if (paE.dry) paE.dry.stale = true;
        paE.next = null;
        paE.sel = { k: 'act', p: +el.dataset.p, i: paL.length - 1 };
        refreshAuto();
        break;
      }
      case 'ae-branch': {          // "เส้นทาง — แยกทางตามเงื่อนไข" — การกระทำที่มีอยู่ไปอยู่ในเส้นทางแรก
        var bE = state.auto.edit;
        bE.br = true; bE.next = null;
        bE.sel = { k: 'path', p: 0 };
        refreshAuto();
        break;
      }
      case 'ae-node':              // ⋯ บนการ์ด
        if (popIsOpenFor(el)) { closePops(); break; }
        openPop(el, abNodeMenu(el.dataset.k, el.dataset.p != null ? +el.dataset.p : 0, el.dataset.i != null ? +el.dataset.i : 0));
        break;
      case 'ae-more':
        if (popIsOpenFor(el)) { closePops(); break; }
        openPop(el, abMoreMenu());
        break;
      case 'ae-pane': {
        closePops();
        var pnE = state.auto && state.auto.edit;
        if (!pnE) break;
        pnE.tab = 'build'; pnE.next = null;
        pnE.sel = { k: el.dataset.v === 'test' ? 'test' : 'settings' };
        refreshAuto();
        break;
      }
      case 'ae-tab': {
        var tbE = state.auto.edit;
        tbE.tab = el.dataset.v === 'activity' ? 'activity' : 'build';
        tbE.next = null;
        refreshAuto();
        break;
      }
      case 'ae-on': state.auto.edit.a.on = !state.auto.edit.a.on; refreshAuto(); break;
      case 'ae-zoom': {
        var zE = state.auto.edit, zv = el.dataset.v;
        zE.zoom = zv === 'fit' ? 1 : Math.round(Math.max(0.5, Math.min(1.5, (+zE.zoom || 1) + (zv === 'in' ? 0.1 : -0.1))) * 10) / 10;
        refreshAuto();
        break;
      }
      case 'ae-path-mv': {
        closePops();
        var mvL = state.auto.edit.a.paths, mvI = +el.dataset.p, mvJ = mvI + (+el.dataset.v);
        if (mvJ < 0 || mvJ >= mvL.length) break;
        var mvT = mvL[mvI]; mvL[mvI] = mvL[mvJ]; mvL[mvJ] = mvT;
        state.auto.edit.sel = null;
        refreshAuto();
        break;
      }
      case 'ae-path-dup': {
        closePops();
        var dpE = state.auto.edit, dpL = dpE.a.paths;
        if (dpL.length >= S.AUTO_MAX_PATHS) break;
        var dpC = S.clone(dpL[+el.dataset.p]);
        if (dpC.name) dpC.name = (dpC.name + ' ' + L('(สำเนา)')).slice(0, 60);
        dpL.splice(+el.dataset.p + 1, 0, dpC);
        dpE.sel = { k: 'path', p: +el.dataset.p + 1 };
        refreshAuto();
        break;
      }
      case 'ae-path-add': {
        var paddE = state.auto.edit;
        if (paddE.a.paths.length >= S.AUTO_MAX_PATHS) {   // ครบจำนวนเส้นทางแล้ว — เหลือเพิ่ม "อื่น ๆ" ได้อย่างเดียว
          if (!paddE.a.els) { paddE.a.els = []; paddE.sel = { k: 'else' }; refreshAuto(); }
          break;
        }
        paddE.a.paths.push({ conds: [{ f: 'assignee', op: 'is', v: [] }], acts: [] });
        paddE.br = true; paddE.next = null;
        paddE.sel = { k: 'path', p: paddE.a.paths.length - 1 };
        refreshAuto();
        break;
      }
      case 'ae-path-del': {
        closePops();
        var pdE = state.auto.edit, pdI = +el.dataset.p;
        if (pdE.a.paths.length > 1) pdE.a.paths.splice(pdI, 1);
        else { pdE.a.paths[0].conds = []; delete pdE.a.paths[0].name; pdE.a.els = null; pdE.br = false; }   // ทางแยกสุดท้าย = กลับเป็นผังเส้นตรง (การกระทำยังอยู่)
        pdE.sel = null;
        refreshAuto();
        break;
      }
      case 'ae-els': {
        closePops();
        var eA = state.auto.edit.a;
        eA.els = eA.els ? null : [];
        state.auto.edit.sel = eA.els ? { k: 'else' } : null;
        if (eA.els) state.auto.edit.br = true;
        refreshAuto();
        break;
      }
      case 'ae-chain': state.auto.edit.a.chain = !state.auto.edit.a.chain; refreshAuto(); break;
      case 'ae-act-del': {
        closePops();
        auActs(el.dataset.p).splice(+el.dataset.i, 1);
        state.auto.edit.sel = null;
        refreshAuto();
        break;
      }
      case 'ae-act-up': case 'ae-act-down': {
        closePops();
        var upL = auActs(el.dataset.p), upI = +el.dataset.i, upJ = upI + (act === 'ae-act-up' ? -1 : 1);
        if (upJ >= 0 && upJ < upL.length) {
          var upT = upL[upJ]; upL[upJ] = upL[upI]; upL[upI] = upT;
          var upS = state.auto.edit.sel;
          if (upS && upS.k === 'act' && upS.p === +el.dataset.p && upS.i === upI) upS.i = upJ;   // แผงขวาตามขั้นตอนที่ย้าย
        }
        refreshAuto();
        break;
      }
      case 'ae-ap-chip': {
        var chA = auActs(el.dataset.p)[+el.dataset.i];
        if (!chA) break;
        var chCur = [].concat(auGet(chA, el.dataset.k) || []);
        var chAt = chCur.indexOf(el.dataset.v);
        if (chAt >= 0) chCur.splice(chAt, 1); else chCur.push(el.dataset.v);
        auSet(chA, el.dataset.k, chCur);
        refreshAuto();
        break;
      }
      case 'ae-var': {
        /* แทรกตัวแปรที่ตำแหน่งเคอร์เซอร์ของช่องข้อความ (ไม่มีเคอร์เซอร์ = ต่อท้าย) */
        var vA = auActs(el.dataset.p)[+el.dataset.i];
        if (!vA) break;
        var vBox = el.closest('.au-params') && el.closest('.au-params').querySelector('[data-k="' + el.dataset.k + '"]');
        var vCur = String(auGet(vA, el.dataset.k) || '');
        var vAt = vBox && typeof vBox.selectionStart === 'number' && document.activeElement === vBox ? vBox.selectionStart : vCur.length;
        auSet(vA, el.dataset.k, vCur.slice(0, vAt) + el.dataset.v + vCur.slice(vAt));
        refreshAuto();
        break;
      }
      case 'aec-add': {
        state.auto.edit.a.paths[+el.dataset.p].conds.push({ f: 'assignee', op: 'is', v: [] });
        refreshAuto();
        break;
      }
      case 'aec-del': {
        var dpi = String(el.dataset.i).split('.');
        state.auto.edit.a.paths[+dpi[0]].conds.splice(+dpi[1], 1);
        refreshAuto();
        break;
      }
      case 'aec-opt': {
        var opi = String(el.dataset.i).split('.');
        var oc = state.auto.edit.a.paths[+opi[0]].conds[+opi[1]];
        if (!oc) break;
        var ov = Array.isArray(oc.v) ? oc.v.slice() : [];
        var oat = ov.indexOf(el.dataset.v);
        if (oat >= 0) ov.splice(oat, 1); else ov.push(el.dataset.v);
        oc.v = ov;
        refreshAuto();
        break;
      }
      /* รันเอง — จากเมนูงาน หรือหลายงานที่เลือก */
      case 'auto-run-pick': if (flagOff('automations')) break; openModal(autoRunModal([id])); break;
      case 'auto-bulk': closePops(); if (flagOff('automations')) break; openModal(autoRunModal(selectedIds(), state.route.type === 'project' ? state.route.id : null)); break;
      case 'auto-run': {
        if (flagOff('automations')) break;
        var arIds = String(el.dataset.ids || '').split(',').filter(Boolean);
        var arA = S.automation(projectId, el.dataset.auto);
        var arN = S.runAutomation(projectId, el.dataset.auto, arIds);
        closeModal();
        if (!arN) { toast(L('ไม่มีงานที่รันได้ (งานต้องอยู่ในโปรเจกต์ของอัตโนมัตินี้)')); break; }
        var arRun = S.autoRuns(projectId)[0];
        toast(arRun && arRun.s === 'err' && arN === 1
          ? L('รันแล้วแต่มีข้อผิดพลาด: {e}', { e: L(arRun.e, arRun.ep || undefined) })
          : L('รัน “{a}” กับ {n} งานแล้ว', { a: arA ? (arA.trigger.label || autoTitle(projectId, arA)) : '', n: arN }),
          L('ย้อนกลับ'), 'undo');
        break;
      }
      /* งานของฉัน */
      case 'mt-auto': openAuto('@me'); break;
      case 'mt-auto-add': {
        var mk = el.dataset.k;
        var msec = (document.getElementById('mtaSec-' + mk) || {}).value;
        var tr = { type: mk };
        if (mk === 'approaching') tr.days = Math.max(0, parseInt((document.getElementById('mtaDays') || {}).value, 10) || 0);
        if (mk === 'overdue') { tr.n = Math.max(0, parseInt((document.getElementById('mtaOver') || {}).value, 10) || 0); tr.unit = 'days'; }
        if (mk === 'completed') tr.v = true;
        S.saveAutomation('@me', { name: '', on: true, chain: false, trigger: tr,
          paths: [{ conds: [], acts: [{ type: 'mtmove', sec: msec }] }], els: null });
        refreshAuto();
        runAutoTick();
        toast(L('เพิ่มอัตโนมัติแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'mt-auto-toggle': {
        var mtA = S.automation('@me', el.dataset.auto);
        if (mtA) S.setAutomationOn('@me', mtA.id, !mtA.on);
        refreshAuto();
        break;
      }
      case 'mt-auto-del': S.deleteAutomation('@me', el.dataset.auto); refreshAuto(); toast(L('ลบอัตโนมัติแล้ว'), L('ย้อนกลับ'), 'undo'); break;
      /* ตัวเลือกคอลัมน์ในแผงงาน */
      case 'dw-sec': {
        var dsp = S.project(projectId);
        if (!dsp) break;
        var dsm = S.projectsOfTask(id).filter(function (x) { return x.project.id === projectId; })[0];
        openPop(el, dsp.sections.map(function (s) {
          return '<button data-act="dw-sec-pick" data-id="' + esc(id) + '" data-project="' + esc(projectId) + '" data-section="' + esc(s.id) + '">' +
            popCheck(dsm && dsm.membership.sectionId === s.id) + esc(s.name) + '</button>';
        }).join(''));
        break;
      }
      case 'dw-sec-pick':
        closePops();
        S.moveTask(id, projectId, sectionId);
        renderDrawer();
        toast(L('ย้ายไป “{s}” แล้ว', { s: auSecName(projectId, sectionId) }), L('ย้อนกลับ'), 'undo');
        break;

      /* --- templates --- */
      case 'manage-templates': closePops(); openModal(templatesModal(null)); break;
      case 'tt-pick': closePops(); openModal(templatesModal(sectionId)); break;
      case 'use-template': {
        var up = S.project(state.route.id);
        if (!up) break;
        if (!S.canInProject(up.id, 'edit')) { denyToast(); break; }
        var useSec = sectionId || state.ttSec;
        var useId = id;
        closeModal();
        /* เทมเพลตระบุคนไว้ล่วงหน้า (ผู้รับผิดชอบ ผู้ติดตาม คนรับงานย่อย) ใช้ในโปรเจกต์ปิดแล้วคนเหล่านั้น
         * ที่ไม่ได้เป็นสมาชิกจะเห็นงานทันที ถามก่อนสร้างแบบเดียวกับมอบงาน (ยกเลิก = ไม่สร้าง) */
        var useTpl = S.findTaskTemplate(useId), useWho = [];
        if (useTpl && useTpl.tpl.t) {
          var utt = useTpl.tpl.t;
          if (utt.assignee && utt.assignee.mode === 'user') useWho.push(utt.assignee.user);
          useWho = useWho.concat(utt.followers || [], (utt.subs || []).map(function (s) { return s.assignee; }));
        }
        confirmRevealNew(S.canCreateTask(up.id) ? up.id : null, useWho.filter(Boolean), function () {
          var made = S.applyTaskTemplate(useId, up.id, S.section(up.id, useSec) ? useSec : up.sections[0].id);
          if (made) {
            openTask(made.id);
            toast(L('สร้างงานจากเทมเพลตแล้ว'), L('ย้อนกลับ'), 'undo');
          }
          return made;
        });
        break;
      }
      case 'delete-template': {
        var dtt = id;
        askConfirm(L('ลบเทมเพลตงานนี้?'), '', function () {
          S.deleteTaskTemplate(dtt);
          openModal(templatesModal(state.ttSec));
          toast(L('ลบเทมเพลตแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('ลบ') });
        break;
      }
      case 'do-tt-save': {
        var ttScope = ($modal.querySelector('input[name="ttScope"]:checked') || {}).value || '*';
        var ttNew = S.saveTaskTemplate(id, (document.getElementById('ttName') || {}).value, ttScope);
        if (!ttNew) break;
        state.tte = { id: ttNew.id, name: ttNew.name, t: S.clone(ttNew.t), scope: ttScope };
        openModal(ttEditModal(), true);
        toast(L('บันทึกเป็นเทมเพลตแล้ว'));
        break;
      }
      case 'tt-edit': {
        var tfx = S.findTaskTemplate(id);
        if (!tfx) break;
        state.tte = { id: id, name: tfx.tpl.name, t: S.clone(tfx.tpl.t), scope: tfx.scope };
        openModal(ttEditModal(), true);
        break;
      }
      case 'tte-back': state.tte = null; openModal(templatesModal(state.ttSec)); break;
      case 'tte-save': {
        var tts = state.tte;
        if (!String(tts.t.name || '').trim()) { toast(L('ใส่ชื่องานก่อน')); break; }
        S.updateTaskTemplate(tts.id, { name: tts.name, t: tts.t });
        state.tte = null;
        openModal(templatesModal(state.ttSec));
        toast(L('บันทึกเทมเพลตแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'tte-rel': {
        var trk = el.dataset.k;
        auSet(state.tte, trk, el.checked ? { n: 1, unit: 'days' } : null);
        refresh3b(ttEditModal(), true);
        break;
      }
      case 'tte-fol': {
        var tfl = state.tte.t.followers, tfi = tfl.indexOf(el.dataset.v);
        if (tfi >= 0) tfl.splice(tfi, 1); else tfl.push(el.dataset.v);
        refresh3b(ttEditModal(), true);
        break;
      }
      case 'tte-sub-add':
        state.tte.t.subs.push({ k: 'k' + Date.now().toString(36), name: '', notes: '', assignee: null, due: null, deps: [] });
        refresh3b(ttEditModal(), true);
        break;
      case 'tte-sub-del': {
        var tsk = state.tte.t.subs[+el.dataset.i];
        state.tte.t.subs.splice(+el.dataset.i, 1);
        state.tte.t.subs.forEach(function (s) { s.deps = s.deps.filter(function (k) { return !tsk || k !== tsk.k; }); });
        refresh3b(ttEditModal(), true);
        break;
      }

      /* --- 3b ฟอร์ม --- */
      case 'forms-open': if (flagOff('forms')) break; closePops(); openForms(id || state.route.id); break;
      case 'go-form':
        closePops();
        closeModal();
        state.route = { type: 'form', id: id };
        state.ff = { id: id, ans: {} };
        state.openTaskId = null;
        clearSel();
        renderAll();
        break;
      case 'fm-go': {
        var fgo = id;
        closeModal();
        state.route = { type: 'form', id: fgo };
        state.ff = { id: fgo, ans: {} };
        state.openTaskId = null;
        clearSel();
        renderAll();
        break;
      }
      case 'fm-link': copyText(formUrl(id), L('คัดลอกลิงก์ฟอร์มแล้ว')); break;
      case 'fm-new': {
        var fnp = S.project(projectId);
        if (!fnp) break;
        var fq = feNewItem('text');
        fq.label = L('เรื่อง'); fq.req = true; fq.map = 'name';
        state.fe = { pid: projectId, isNew: true, f: { name: L('ฟอร์มใหม่'), desc: '', on: true, items: [fq, feNewItem('long')],
          sec: fnp.sections[0].id, titleQ: '', assignee: '', copy: true, follow: true, confirm: '', again: true } };
        state.fe.f.items[1].label = L('รายละเอียด');
        state.fe.f.items[1].map = 'notes';
        openModal(formEditModal(), true);
        break;
      }
      case 'fm-edit': {
        var fex = S.formById(id);
        if (!fex) break;
        state.fe = { pid: fex.p.id, isNew: false, f: S.clone(fex.f) };
        openModal(formEditModal(), true);
        break;
      }
      case 'fm-toggle': {
        var ftx = S.formById(id);
        if (ftx && S.setFormOn(ftx.p.id, id, !ftx.f.on)) {
          refresh3b(formsModal(ftx.p.id), true);
          toast(ftx.f.on ? L('เปิดรับคำตอบแล้ว') : L('ปิดรับคำตอบแล้ว'), L('ย้อนกลับ'), 'undo');
        } else denyToast();
        break;
      }
      case 'fm-dup': {
        var fdx = S.formById(id);
        if (fdx && S.duplicateForm(fdx.p.id, id)) {
          refresh3b(formsModal(fdx.p.id), true);
          toast(L('ทำสำเนาแล้ว (ปิดรับไว้ก่อน)'), L('ย้อนกลับ'), 'undo');
        } else toast(L('ทำสำเนาไม่ได้ (สูงสุด {n} ฟอร์มต่อโปรเจกต์)', { n: S.FORM_MAX }));
        break;
      }
      case 'fm-del': {
        var fdl = S.formById(id), fdlId = id;
        if (!fdl) break;
        askConfirm(L('ลบฟอร์ม “{f}”?', { f: fdl.f.name }), L('ลิงก์ของฟอร์มนี้จะใช้ไม่ได้ งานที่สร้างจากฟอร์มแล้วยังอยู่ครบ'), function () {
          S.deleteForm(fdl.p.id, fdlId);
          openForms(fdl.p.id);
          toast(L('ลบฟอร์มแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('ลบ') });
        break;
      }
      case 'fe-back': {
        var fbp = state.fe && state.fe.pid;
        state.fe = null;
        if (fbp && state.route.type === 'project') openForms(fbp); else closeModal();
        break;
      }
      case 'fe-save': {
        var fes = state.fe;
        if (!fes) break;
        if (!String(fes.f.name || '').trim()) { toast(L('ตั้งชื่อฟอร์มก่อน')); break; }
        if (!fes.f.items.some(function (it) { return it.kind !== 'heading'; })) { toast(L('เพิ่มคำถามอย่างน้อยหนึ่งข้อ')); break; }
        var fbad = fes.f.items.filter(function (it) { return it.kind !== 'heading' && !String(it.label || '').trim(); })[0];
        if (fbad) { toast(L('คำถามข้อ {n} ยังไม่มีข้อความ', { n: fes.f.items.indexOf(fbad) + 1 })); break; }
        var fopt = fes.f.items.filter(function (it) { return (it.kind === 'select' || it.kind === 'multi') && !it.opts.length; })[0];
        if (fopt) { toast(L('คำถามข้อ {n} ยังไม่มีตัวเลือก', { n: fes.f.items.indexOf(fopt) + 1 })); break; }
        var feSave = function () {
          var fsv = S.saveForm(fes.pid, fes.f);
          if (!fsv) {
            toast(L('บันทึกไม่ได้ (สิทธิ์ไม่พอ หรือครบ {n} ฟอร์มแล้ว)', { n: S.FORM_MAX }));
            if (!$mdBack.classList.contains('open')) openModal(formEditModal(), true);   // กลับไปแก้ต่อได้
            return;
          }
          state.fe = null;
          if (state.route.type === 'form') { closeModal(); renderAll(); }
          else openForms(fes.pid);
          toast(fes.isNew ? L('สร้างฟอร์มแล้ว') : L('บันทึกฟอร์มแล้ว'), L('ย้อนกลับ'), 'undo');
        };
        /* ผู้รับผิดชอบเริ่มต้นของฟอร์ม = ทุกเรื่องที่ส่งเข้ามาจะถูกมอบให้คนนี้ ถ้าเป็นโปรเจกต์ปิดที่เขาไม่ได้เป็นสมาชิก
         * เขาจะเห็นทุกงานที่ฟอร์มสร้าง เตือนตอนบันทึก (การส่งฟอร์มเปิดให้คนนอกโดยตั้งใจ จึงไม่ถามตอนส่ง)
         * ยกเลิก = ไม่บันทึก หน้าต่างแก้ฟอร์มกลับมาให้แก้ต่อ */
        var feWho = fes.f.assignee && S.user(fes.f.assignee) ? [fes.f.assignee] : [];
        confirmFutureReveal(fes.pid, feWho, L('ฟอร์มนี้'), feSave, function () {
          if (state.fe === fes) openModal(formEditModal(), true);
        });
        break;
      }
      case 'fe-q-del': state.fe.f.items.splice(+el.dataset.i, 1); refresh3b(formEditModal(), true); break;
      case 'fe-q-up': case 'fe-q-down': {
        var fql = state.fe.f.items, fqi = +el.dataset.i, fqj = fqi + (act === 'fe-q-up' ? -1 : 1);
        if (fqj >= 0 && fqj < fql.length) { var fqt = fql[fqi]; fql[fqi] = fql[fqj]; fql[fqj] = fqt; }
        /* เงื่อนไขที่ชี้ไปคำถามที่ตอนนี้อยู่ข้างล่างใช้ไม่ได้แล้ว */
        var fqpos = {};
        fql.forEach(function (x, k) { fqpos[x.id] = k; });
        fql.forEach(function (x, k) { if (x.cond && !(fqpos[x.cond.q] < k)) x.cond = null; });
        refresh3b(formEditModal(), true);
        break;
      }
      case 'fe-cond-chip': {
        var fci = state.fe.f.items[+el.dataset.i];
        if (!fci || !fci.cond) break;
        var fcv = fci.cond.v, fcat = fcv.indexOf(el.dataset.v);
        if (fcat >= 0) fcv.splice(fcat, 1); else fcv.push(el.dataset.v);
        refresh3b(formEditModal(), true);
        break;
      }
      case 'ff-submit': {
        var ffs = state.ff;
        if (!ffs) break;
        var fres = S.submitForm(id, ffs.ans);
        if (fres.err) {
          ffs.err = fres.err; ffs.params = fres.params || null; ffs.errQ = fres.q || null;
          renderViewBody();
          var errEl = $view.querySelector('.ffq.err, .ffp-err');
          if (errEl && errEl.scrollIntoView) errEl.scrollIntoView({ block: 'center' });
          break;
        }
        state.ff = { id: id, ans: {}, done: fres.task.id };
        renderAll();
        toast(L('ส่งฟอร์มแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'ff-again': state.ff = { id: state.route.id, ans: {} }; renderViewBody(); break;
      case 'ff-file-del': {
        var ffl = [].concat(state.ff.ans[el.dataset.q] || []);
        ffl.splice(+el.dataset.i, 1);
        state.ff.ans[el.dataset.q] = ffl;
        renderViewBody();
        break;
      }

      /* --- 3b ชนิดงานและสถานะ --- */
      case 'types-open': closePops(); openTypes(id || state.route.id); break;
      case 'ty-new':
        state.te.isNew = true;
        state.te.ty = { name: '', icon: '◇', statuses: [
          { name: L('ยังไม่เริ่ม'), color: '#9ca0a8', done: false },
          { name: L('กำลังทำ'), color: '#14aaf5', done: false },
          { name: L('เสร็จแล้ว'), color: '#37c5ab', done: true }] };
        refresh3b(typesModal(), true);
        break;
      case 'ty-edit': {
        var tye = S.typeDef(id);
        if (!tye) break;
        state.te.isNew = false;
        state.te.ty = S.clone(tye);
        refresh3b(typesModal(), true);
        break;
      }
      case 'ty-del': {
        var tyd = S.typeDef(id), tydPid = state.te.pid;
        if (!tyd) break;
        askConfirm(L('ลบชนิดงาน “{t}”?', { t: tyd.name }), L('งานที่เป็นชนิดนี้จะกลับเป็นงานทั่วไป และสถานะหายไป ย้อนกลับได้'), function () {
          S.deleteTaskType(tydPid, tyd.id);
          openTypes(tydPid);
          toast(L('ลบชนิดงานแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('ลบ') });
        break;
      }
      case 'te-back': state.te.ty = null; refresh3b(typesModal(), true); break;
      case 'te-save': {
        var tes = state.te;
        if (!String(tes.ty.name || '').trim()) { toast(L('ตั้งชื่อชนิดงานก่อน')); break; }
        if (!tes.ty.statuses.some(function (s) { return String(s.name || '').trim(); })) { toast(L('ต้องมีอย่างน้อยหนึ่งสถานะ')); break; }
        if (!S.saveTaskType(tes.pid, tes.ty)) { toast(L('บันทึกไม่ได้ (สิทธิ์ไม่พอ หรือครบ {n} ชนิดแล้ว)', { n: S.TYPE_MAX })); break; }
        tes.ty = null;
        refresh3b(typesModal(), true);
        renderAll();
        toast(tes.isNew ? L('สร้างชนิดงานแล้ว') : L('บันทึกชนิดงานแล้ว'), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'te-st-add':
        state.te.ty.statuses.push({ name: '', color: S.OPTION_COLORS[state.te.ty.statuses.length % S.OPTION_COLORS.length], done: false });
        refresh3b(typesModal(), true);
        break;
      case 'te-st-del': state.te.ty.statuses.splice(+el.dataset.i, 1); refresh3b(typesModal(), true); break;
      case 'te-st-up': {
        var tsl = state.te.ty.statuses, tsi = +el.dataset.i;
        if (tsi > 0) { var tst = tsl[tsi - 1]; tsl[tsi - 1] = tsl[tsi]; tsl[tsi] = tst; }
        refresh3b(typesModal(), true);
        break;
      }
      case 'te-st-color': {
        var tsc = state.te.ty.statuses[+el.dataset.i];
        var cols = S.OPTION_COLORS, ci = cols.indexOf(tsc.color);
        tsc.color = cols[(ci + 1) % cols.length];
        refresh3b(typesModal(), true);
        break;
      }
      case 'te-st': if (el.dataset.k === 'done') { state.te.ty.statuses[+el.dataset.i].done = el.checked; } break;
      case 'cell-status':
        if (popIsOpenFor(el)) { closePops(); break; }
        openPop(el, statusPop(id));
        break;
      case 'set-cstatus': {
        closePops();
        var scd = S.statusDef(el.dataset.v);
        if (S.setTaskStatus(id, el.dataset.v) && scd) {
          toast(L('ตั้งสถานะเป็น “{s}” แล้ว', { s: scd.st.name }), L('ย้อนกลับ'), 'undo');
        }
        break;
      }

      /* --- 3b เทมเพลตโปรเจกต์ --- */
      case 'pt-save': closePops(); openModal(ptSaveModal(id || state.route.id)); break;
      case 'do-pt-save': {
        var pts = S.saveProjectTemplate(projectId, {
          name: (document.getElementById('ptsName') || {}).value,
          desc: (document.getElementById('ptsDesc') || {}).value,
          withTasks: !!(document.getElementById('ptsTasks') || {}).checked,
          skipWeekends: !!(document.getElementById('ptsSkip') || {}).checked,
          org: !!(document.getElementById('ptsOrg') || {}).checked
        });
        closeModal();
        if (pts) toast(L('บันทึกเทมเพลต “{t}” แล้ว ใช้ได้จาก “สร้างโปรเจกต์ใหม่ → ใช้เทมเพลต”', { t: pts.name }), L('ย้อนกลับ'), 'undo');
        else denyToast();
        break;
      }
      case 'pt-pick': {     // ธ.ค. 2026 — หน้าเทมเพลต (ข้อมูล + ตัวอย่าง) ในหน้าเต็มจอเดียวกับแกลเลอรี
        if (!S.projectTemplate(id)) break;
        if (!state.np) npStart();
        state.np.step = 'tpl'; state.np.tpl = id;
        repaintModal(npHtml());
        var ppF = document.getElementById('ptuName');
        if (ppF) ppF.focus();
        break;
      }
      case 'pt-use': {
        var ptx = S.projectTemplate(id);
        if (!ptx) break;
        if (!S.can('structure')) { denyToast(); break; }
        var ptRoles = {};
        ((ptx.data && ptx.data.roles) || []).forEach(function (r) {
          var sel = document.getElementById('ptuRole-' + r.k);
          if (sel && sel.value) ptRoles[r.k] = sel.value;
        });
        var ptp = S.useProjectTemplate(id, {
          name: (document.getElementById('ptuName') || {}).value,
          start: (document.getElementById('ptuStart') || {}).value,
          skipWeekends: !!(document.getElementById('ptuSkip') || {}).checked,
          roles: ptRoles
        });
        closeModal();
        state.np = null;
        if (ptp) {
          npToPortfolio(ptp); goProject(ptp.id);
          toast(L('สร้างโปรเจกต์จากเทมเพลตแล้ว'), L('ย้อนกลับ'), 'undo');
        }
        break;
      }
      case 'pt-share': openModal(ptShareModal(id)); break;
      case 'pt-org':
        S.updateProjectTemplate(id, { org: el.checked });
        openModal(ptShareModal(id));
        break;
      case 'pt-acc-add': {
        var pau = document.getElementById('ptsUser'), pal = document.getElementById('ptsLevel');
        if (pau && pau.value) S.setTemplateAccess(id, pau.value, pal ? pal.value : 'use');
        openModal(ptShareModal(id));
        break;
      }
      case 'pt-rename': {
        var prn = S.projectTemplate(id), prnId = id;
        if (!prn) break;
        askText(L('ชื่อเทมเพลต'), prn.name, function (v) {
          if (v) S.updateProjectTemplate(prnId, { name: v });
          npReopen();
        });
        break;
      }
      case 'pt-del': {
        var pdl = S.projectTemplate(id), pdlId = id;
        if (!pdl) break;
        askConfirm(L('ลบเทมเพลต “{t}”?', { t: pdl.name }), L('โปรเจกต์ที่สร้างจากเทมเพลตนี้ไปแล้วยังอยู่ครบ'), function () {
          S.deleteProjectTemplate(pdlId);
          npReopen();
          toast(L('ลบเทมเพลตแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('ลบ') });
        break;
      }

      /* --- members --- */
      case 'manage-members': openModal(addMemberModal()); break;
      case 'add-user': openModal(addMemberModal()); break;
      case 'pick-person': {
        var pRole = document.getElementById('uRole').value;
        var pOid = global.OrbitAuth.orbitId(el.dataset.oid);
        /* Sprint 1B — อีเมลนี้อาจถูกกรอกเองไว้ก่อนแล้ว (คนละรหัส) เพิ่มซ้ำจะได้คนเดียวกันสองรายการ */
        var pProb = S.user(pOid) ? null : S.emailProblem(el.dataset.email, pOid);
        if (pProb) { toast(L(pProb.key, pProb.params || undefined)); break; }
        var added = S.batch('เพิ่มสมาชิก', null, function () {
          var a = S.addUser({ id: pOid, name: el.dataset.name, email: el.dataset.email, role: pRole });
          if (a) addMemberExtras(a.id);
          return a;
        });
        if (!added) break;
        el.disabled = true;
        el.querySelector('i').textContent = L('เพิ่มแล้ว');
        toast(L('เพิ่ม “{name}” เข้ารายชื่อแล้ว', { name: added.name }));
        break;
      }
      case 'do-add-user': {
        var uEm = document.getElementById('uEmail').value.trim();
        if (!uEm) { toast(L('ใส่อีเมลก่อน')); document.getElementById('uEmail').focus(); break; }
        var un = document.getElementById('uName').value.trim() || uEm.split('@')[0];
        /* Sprint 1B — ตรวจรูปแบบและอีเมลซ้ำ (ไม่สนตัวพิมพ์) ก่อนเพิ่ม หน้าต่างยังเปิดค้างให้แก้ต่อได้ */
        var uProb = S.emailProblem(uEm);
        if (uProb) {
          toast(L(uProb.key, uProb.params || undefined));
          var uEmEl = document.getElementById('uEmail');
          if (uEmEl) { uEmEl.focus(); uEmEl.select(); }
          break;
        }
        var unRole = document.getElementById('uRole').value;
        var unAdded = S.batch('เพิ่มสมาชิก', null, function () {
          var a = S.addUser({ name: un, email: uEm, role: unRole });
          if (a) addMemberExtras(a.id);
          return a;
        });
        if (!unAdded) break;
        closeModal();
        renderAll();
        toast(L('เพิ่ม “{name}” เข้ารายชื่อแล้ว', { name: un }));
        break;
      }
      /* QA-D — ล้างข้อมูลตัวอย่างจากตอนเริ่มระบบ (ผู้ดูแลเท่านั้น) */
      case 'clear-sample': {
        if (!S.isAdmin()) { toast(L('ต้องเป็นผู้ดูแลระบบ')); break; }
        var cs = S.sampleSummary();
        if (!cs.users.length && !cs.removable.length) { toast(L('ไม่มีข้อมูลตัวอย่างให้ล้าง')); break; }
        var csTasks = 0;
        cs.removable.forEach(function (p) { csTasks += S.tasksInProject(p.id).length; });
        var csBody = [];
        var csUsers = cs.users.filter(function (u) { return u.id !== S.db.currentUserId; });
        if (csUsers.length) csBody.push(L('ผู้ใช้ตัวอย่างที่จะลบ ({n} คน)', { n: csUsers.length }) + ': ' +
          csUsers.map(function (u) { return u.name; }).join(', '));
        if (cs.removable.length) csBody.push(L('โปรเจกต์ตัวอย่างที่จะลบ ({n} โปรเจกต์ พร้อมงานราว {t} งาน)', { n: cs.removable.length, t: csTasks }) + ': ' +
          cs.removable.map(function (p) { return p.name; }).join(', '));
        if (cs.skipped.length) csBody.push(L('มีงานจริงอยู่ ข้าม') + ': ' +
          cs.skipped.map(function (p) { return p.name; }).join(', ') + ' — ' + L('จะถอดเฉพาะผู้ใช้ตัวอย่างออกจากโปรเจกต์นี้'));
        csBody.push(L('ความเห็นและประวัติเก่าของผู้ใช้ตัวอย่างยังอ่านได้ (แสดงเป็น “ผู้ใช้ตัวอย่าง (ลบแล้ว)”) และย้อนกลับได้ทั้งชุด'));
        askConfirm(L('ล้างข้อมูลตัวอย่าง'), csBody.join('\n\n'), function () {
          var res = S.clearSampleData();
          if (!res) { toast(L('ไม่มีข้อมูลตัวอย่างให้ล้าง')); return; }
          renderAll();
          toast(L('ล้างข้อมูลตัวอย่างแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('ล้างข้อมูลตัวอย่าง') });
        break;
      }
      case 'remove-user': {
        /* จัดการองค์กร (ข้อ 6) — ลบใช้หน้าต่างโอนงานเดียวกับปิดบัญชี บอกจำนวนงานที่จะโอน และแนะนำ "ปิดบัญชี" แทนถ้าแค่พักงาน/ลาออก */
        closePops();
        if (!S.user(id)) break;
        state.hoGuests = false;
        openModal(handoverModal(id, false, { remove: true }));
        break;
      }
      /* --- จัดการบัญชีและบันทึกการทำงาน --- */
      case 'disable-user': {
        closePops();
        var du = S.user(id);
        if (!du) break;
        /* มีงานค้างอยู่ ต้องตัดสินใจเรื่องงานก่อน ไม่ใช่ปิดแล้วค่อยไปตามหาทีหลัง
         * งานที่ผูกกับบัญชีที่เข้าไม่ได้จะเงียบไปจนกว่าจะเลยกำหนด */
        /* Sprint 1B — เป็นเจ้าของ/ผู้ดูแลโปรเจกต์อยู่ก็ต้องโอนก่อนเหมือนงาน (คำขอสิทธิ์จะไปตกที่บัญชีที่ปิด) */
        state.hoGuests = false;
        if (S.handoverPlan(id).total) { openModal(handoverModal(id, true)); break; }     // adm-share F — ทุกอย่างที่ผูกกับเขา ไม่ใช่แค่งาน/โปรเจกต์
        var duId = id;
        askConfirm(L('ปิดใช้งานบัญชีของ “{name}”?', { name: du.name }),
          L('เขาจะเข้าระบบไม่ได้ทันที แต่งานที่มอบหมายไว้ยังอยู่ครบ'), function () {
            if (!S.setActive(duId, false)) { toast(L('ปิดบัญชีนี้ไม่ได้')); return; }
            renderAll();
            toast(L('ปิดใช้งานบัญชีแล้ว'), L('ย้อนกลับ'), 'undo');
          }, { ok: L('ปิดใช้งานบัญชี') });
        break;
      }
      case 'handover': closePops(); state.hoGuests = false; openModal(handoverModal(id, false)); break;
      case 'ho-guests':
        /* Sprint 1B — แสดง/ซ่อนบุคคลภายนอกในรายชื่อคนรับงาน วาดหน้าต่างใหม่โดยคงตัวเลือกเดิมไว้ */
        state.hoGuests = !!el.checked;
        openModal(handoverModal(id, el.dataset.off === '1', { role: el.dataset.role || null, remove: el.dataset.rm === '1' }));
        break;
      case 'do-handover': {
        var toSel = document.getElementById('hoTo');
        var to = toSel ? toSel.value : '';
        var alsoOff = el.dataset.off === '1';
        var alsoRm = el.dataset.remove === '1';        // จัดการองค์กร / adm-share — โอนงานแล้วลบออกจากองค์กร (removeUser อยู่ใน batch เดียวกัน)
        var rmName = alsoRm && S.user(id) ? S.user(id).name : '';
        var newRole = el.dataset.role || '';
        var withProj = !!(document.getElementById('hoProjects') || {}).checked;
        var hoFrom = id;
        var toU = to ? S.user(to) : null;
        /* adm-share F — ชนิดที่ติ๊กไว้ในรายการ "สิ่งที่จะโอน" (ไม่มีรายการ = ไม่มีอะไรต้องโอน) */
        var hoKinds = {};
        Array.prototype.forEach.call(document.querySelectorAll('.ho-k'), function (c) { hoKinds[c.dataset.k] = !!c.checked; });
        /* โปรเจกต์ปิดที่มีงานที่จะโอน แต่คนรับไม่ได้เป็นสมาชิก — เขาจะเห็นงานเหล่านั้นทั้งงานเพราะกลายเป็นผู้รับผิดชอบ */
        var hoOut = toU && (hoKinds.tasks || hoKinds.approvals) ? S.handoverOutsiders(hoFrom, to, withProj) : [];
        var doHo = function (access) {
          var moved = 0, projN = 0, otherN = 0, failed = false;
          /* Sprint 1B — โอนงาน โอนบทบาทในโปรเจกต์ และปิดบัญชี/เปลี่ยนบทบาท อยู่ในจุดย้อนกลับเดียว
           * (รวมการเพิ่มคนรับเป็นสมาชิกโปรเจกต์ปิด หรือบันทึก "ให้ … เห็นงานนี้" ตามที่เลือก) */
          S.batch('โอนงานต่อ', null, function () {
            if (access) hoOut.forEach(function (x) { S.revealTo([], [to], access, x.project.id); });
            /* adm-share F — โอนทุกชนิดที่ติ๊กไว้ให้คนเดียว (S.applyHandover บันทึกผู้ดูแลบรรทัดเดียวพร้อมจำนวน) */
            if (to) {
              var hoRes = S.applyHandover(hoFrom, to, hoKinds) || { tasks: 0, approvals: 0, projects: 0, total: 0 };
              moved = hoRes.tasks + hoRes.approvals;
              projN = hoRes.projects;
              otherN = hoRes.total - moved - projN;
            } else if (hoKinds.tasks || hoKinds.approvals) moved = S.handoverTasks(hoFrom, null);
            var hoLogged = {};             // งานที่อยู่หลายโปรเจกต์ปิด ลงประวัติครั้งเดียวพอ
            if (!access) hoOut.forEach(function (x) {
              var fresh = x.taskIds.filter(function (tid) { return !hoLogged[tid]; });
              fresh.forEach(function (tid) { hoLogged[tid] = true; });
              if (fresh.length) S.revealTo(fresh, [to], null, x.project.id);
            });
            if (alsoOff && !S.setActive(hoFrom, false)) failed = true;
            if (newRole && !S.setRole(hoFrom, newRole)) failed = true;
            if (alsoRm && !failed && !S.removeUser(hoFrom)) failed = true;
          });
          if (failed) { S.undo(); toast(alsoRm ? L('ลบคนนี้ไม่ได้') : alsoOff ? L('ปิดบัญชีนี้ไม่ได้') : L('ต้องมีผู้ดูแลอย่างน้อยหนึ่งคน')); return; }
          closeModal();
          renderAll();
          if (alsoRm) {
            toast(L('ลบ “{name}” ออกจากองค์กรแล้ว', { name: rmName }) + (moved ? ' · ' + (to ? L('โอนงาน {n} งาน', { n: moved }) : L('งาน {n} งานไม่มีผู้รับผิดชอบ', { n: moved })) : ''),
              L('ย้อนกลับ'), 'undo');
            return;
          }
          /* เลือก "ไม่โอน ปล่อยว่างไว้" ไม่ใช่การโอน — เดิมขึ้น "โอนงาน 11 งาน และปิดบัญชีแล้ว" ทั้งที่งานไม่มีเจ้าของ */
          var msg = !moved && (alsoOff || newRole)
            ? (alsoOff ? L('ปิดใช้งานบัญชีแล้ว') : L('เปลี่ยนบทบาทแล้ว'))
            : !to
            ? (alsoOff ? L('ปิดบัญชีแล้ว งาน {n} งานไม่มีผู้รับผิดชอบ', { n: moved })
              : newRole ? L('เปลี่ยนบทบาทแล้ว งาน {n} งานไม่มีผู้รับผิดชอบ', { n: moved })
              : L('ปล่อยงาน {n} งานไว้โดยไม่มีผู้รับผิดชอบ', { n: moved }))
            : alsoOff ? L('โอนงาน {n} งาน และปิดบัญชีแล้ว', { n: moved })
            : newRole ? L('โอนงาน {n} งาน และเปลี่ยนบทบาทแล้ว', { n: moved })
            : L('โอนงาน {n} งานแล้ว', { n: moved });
          if (projN) msg += ' · ' + L('โอนผู้ดูแล {n} โปรเจกต์', { n: projN });
          if (otherN) msg += ' · ' + L('โอนอื่น ๆ อีก {n} รายการ', { n: otherN });
          toast(msg, L('ย้อนกลับ'), 'undo');
        };
        /* คนรับไม่ได้เป็นสมาชิกโปรเจกต์ปิดที่มีงานที่จะโอน — เดิมโอนเงียบ ๆ ตอนนี้ให้เลือก
         * เพิ่มเป็นสมาชิกโปรเจกต์เหล่านั้น / โอนโดยให้เห็นเฉพาะงานที่โอน (ลงประวัติในงาน) / ยกเลิก (กลับไปหน้าต่างโอนงาน)
         * บุคคลภายนอกใช้หน้าต่างนี้แทนคำยืนยันเดิม (มีคำเตือนเรื่องบุคคลภายนอกต่อท้าย) */
        if (hoOut.length) {
          var hoNames = hoOut.map(function (x) { return x.project.name; });
          var hoTasks = {};
          hoOut.forEach(function (x) { x.taskIds.forEach(function (tid) { hoTasks[tid] = true; }); });
          var hoCanAdd = hoOut.every(function (x) { return S.canAddMembers(x.project.id); });
          var hoChoices = [];
          if (hoCanAdd) {
            hoChoices.push({ label: L('โอนและเพิ่มเป็นสมาชิกโปรเจกต์ (แสดงความเห็นได้)'), primary: true, run: function () { doHo('comment'); } });
            hoChoices.push({ label: L('โอนและเพิ่มเป็นสมาชิกโปรเจกต์ (แก้ไขได้)'), run: function () { doHo('edit'); } });
          }
          hoChoices.push({ label: L('โอนโดยให้เห็นเฉพาะงานที่โอน'), primary: !hoChoices.length, run: function () { doHo(null); } });
          var hoBack = function () {
            openModal(handoverModal(hoFrom, alsoOff, { role: newRole || null, remove: alsoRm }));
            var sel = document.getElementById('hoTo');
            if (sel) sel.value = to;
            var hp = document.getElementById('hoProjects');
            if (hp) hp.checked = withProj;
          };
          askChoice(L('{who} ไม่ได้เป็นสมาชิกของ {n} โปรเจกต์ปิดที่มีงานที่จะโอน', { who: toU.name, n: hoNames.length }),
            L('งาน {t} งานอยู่ใน {p} ถ้าโอนต่อ {who} จะเห็นงานเหล่านั้นทั้งงาน รวมถึงความเห็นและไฟล์แนบ แม้จะไม่ได้เป็นสมาชิกโปรเจกต์',
              { t: Object.keys(hoTasks).length, p: hoNames.slice(0, 4).join(', ') + (hoNames.length > 4 ? '…' : ''), who: toU.name }) +
            (toU.role === 'guest' ? ' ' + L('{name} เป็นบุคคลภายนอก ควรเพิ่มเป็นสมาชิกเฉพาะโปรเจกต์ที่ตั้งใจเชิญเท่านั้น', { name: toU.name }) : ''),
            hoChoices, { back: hoBack });
        } else if (toU && toU.role === 'guest') {
          /* เลือกบุคคลภายนอกต้องยืนยันอีกชั้น เพราะเขาจะเห็นงานภายในทั้งหมดที่โอนไป */
          askConfirm(L('โอนงานให้บุคคลภายนอก “{name}”?', { name: toU.name }),
            L('{name} เป็นบุคคลภายนอก จะเห็นงานทั้ง {n} งาน รวมความเห็นและไฟล์แนบ แม้งานจะอยู่ในโปรเจกต์ที่เขาไม่ได้ถูกเชิญ',
              { name: toU.name, n: S.openTasksOf(hoFrom).length }), doHo, { ok: L('โอนให้บุคคลภายนอก') });
        } else doHo();
        break;
      }
      case 'enable-user':
        closePops();
        if (S.setActive(id, true)) { renderAll(); toast(L('เปิดใช้งานบัญชีอีกครั้งแล้ว')); }
        break;

      /* กล่องกันพัง + บันทึกข้อผิดพลาด (errlog.js) */
      case 'err-retry': renderAll(); break;
      case 'err-copy': copyText(global.OrbitGuard.dump(5), L('คัดลอกรายละเอียดแล้ว ส่งให้ผู้ดูแลได้เลย')); break;
      case 'errlog-copy': copyText(global.OrbitGuard.dump(), L('คัดลอกบันทึกข้อผิดพลาดแล้ว')); break;
      case 'errlog-clear': global.OrbitGuard.clear(); renderAll(); toast(L('ล้างบันทึกข้อผิดพลาดแล้ว')); break;

      case 'audit-group':
        state.auditFilter.group = el.dataset.g || '';
        renderAll();
        break;
      case 'audit-csv': {
        var csv = S.auditCsv();
        downloadDirect(csv, 'orbit-audit-' + S.today() + '.csv', L('ดาวน์โหลดบันทึกการทำงาน (CSV) แล้ว'), 'text/csv;charset=utf-8');
        S.audit('system.export', null, L('ส่งออกบันทึกการทำงานเป็น CSV'));
        S.commit();                          // บันทึกผู้ดูแลต้องถูกเก็บ/ส่งขึ้นเหมือนการกระทำอื่น
        break;
      }

      /* --- บทบาทในหน้าผู้ดูแล --- */
      case 'set-manager': {        // Sprint 4 — ผู้ดูแลระบบตั้งหัวหน้าของสมาชิก
        /* จัดการองค์กร (ข้อ 4) — ตัวเลือกคนแบบเดียวกับผู้รับผิดชอบ (ค้นหาได้ มีรูป ✓ คนปัจจุบัน) แทนรายชื่อปุ่มยาว ๆ */
        if (!S.user(id)) break;
        var smAnchor = el.closest('.pop') ? (document.querySelector('.adm-mr[data-uid="' + cssEsc(id) + '"] .adm-mgr') || el) : el;
        managerPop(smAnchor, [id]);
        break;
      }
      case 'fix-user-name': {        // Sprint 4 — ผู้ดูแลระบบแก้ชื่อที่แสดง (ชื่อที่เป็นอีเมล) · จัดการองค์กร: แก้ชื่อใครก็ได้จากเมนู ⋯
        closePops();
        var fnU = S.user(id), fnId = id;
        if (!fnU) break;
        askText(L('ชื่อที่แสดงของ {e}', { e: fnU.email || fnU.name }), /@/.test(fnU.name || '') ? '' : fnU.name, function (v) {
          if (!v || /@/.test(v)) { toast(L('ใส่ชื่อ ไม่ใช่อีเมล')); return; }
          if (S.setUserName(fnId, v)) { renderAll(); toast(L('แก้ชื่อแล้ว'), L('ย้อนกลับ'), 'undo'); }
        }, { ok: L('บันทึก'), placeholder: L('เช่น สมชาย ใจดี') });
        break;
      }
      case 'adm-mgr-pick': {
        closePops();
        var mpIds = (el.dataset.ids || '').split(',').filter(Boolean), mpTo = el.dataset.user || null, mpN = 0;
        S.batch(mpIds.length > 1 ? 'ตั้งหัวหน้าหลายคน' : 'ตั้งหัวหน้า', null, function () {
          mpIds.forEach(function (x) { if (x !== mpTo && S.setManager(x, mpTo)) mpN++; });
        });
        if (mpIds.length > 1) state.adminUi.sel = {};          // UX ธ.ค. ข้อ 17 — ทำกับที่เลือกเสร็จแล้ว ล้างการเลือก
        renderAll();
        if (mpN) toast(mpIds.length > 1 ? L('ตั้งหัวหน้าให้ {n} คนแล้ว', { n: mpN }) : L('ตั้งหัวหน้าแล้ว'), L('ย้อนกลับ'), 'undo');
        else if (mpTo && mpIds.length) toast(L('ตั้งหัวหน้าไม่ได้ — สายหัวหน้าจะวนกลับมาที่คนเดิม'));
        break;
      }
      /* --- จัดการองค์กร: แท็บ เมนู ⋯ ของแถว เลือกหลายคน ส่งออก --- */
      case 'admin-tab':
        closePops();
        if ((el.dataset.v || 'members') !== (state.route.view || 'members')) state.adminUi.sel = {};   // UX ธ.ค. ข้อ 17 — ออกจากแท็บสมาชิกแล้วไม่ค้างการเลือก
        state.route = { type: 'admin', view: el.dataset.v || 'members' };
        renderAll();
        if (el.dataset.v === 'security' && el.closest('#view')) {
          var spSec = document.getElementById('admSp');
          if (spSec) spSec.scrollIntoView({ block: 'start' });
        }
        break;
      case 'go-admin-security':
        closeModal();
        state.route = { type: 'admin', view: 'security' };
        renderAll();
        break;
      case 'admin-member': {          // จากหน้าโปรไฟล์ — เปิดแท็บสมาชิกที่ค้นชื่อคนนี้ไว้แล้ว
        var amU = S.user(id);
        state.adminUi.q = amU ? (amU.email || amU.name) : '';
        state.adminUi.role = ''; state.adminUi.status = '';
        state.route = { type: 'admin', view: 'members' };
        renderAll();
        break;
      }
      case 'adm-row-menu': {
        var rmU = S.user(id);
        if (!rmU) break;
        var rmMe = rmU.id === S.db.currentUserId, rmLast = S.isLastActiveAdmin ? S.isLastActiveAdmin(id) : (rmU.role === 'admin' && S.adminCount() <= 1);
        var rmOpen = S.openTasksOf(id).length, rmE = R.esc(id);
        var mh = '<button data-act="fix-user-name" data-id="' + rmE + '">' + I('pencil', 14) + '<span class="grow">' + L('แก้ชื่อ') + '</span></button>' +
          '<button data-act="set-manager" data-id="' + rmE + '">' + I('users', 14) + '<span class="grow">' + L('ตั้งหัวหน้า') + '</span></button>';
        if (!rmMe) {
          if (rmOpen) mh += '<button data-act="handover" data-id="' + rmE + '">' + I('signOut', 14) + '<span class="grow">' + L('โอนงาน') + '</span><span class="pop-n">' + rmOpen + '</span></button>';
          if (rmU.active === false) mh += '<button data-act="enable-user" data-id="' + rmE + '">' + I('checkCircle', 14) + '<span class="grow">' + L('เปิดใช้งานอีกครั้ง') + '</span></button>';
          else if (!rmLast) mh += '<button data-act="disable-user" data-id="' + rmE + '">' + I('blocked', 14) + '<span class="grow">' + L('ปิดบัญชี') + '</span></button>';
          if (!rmLast) mh += '<div class="pop-sep"></div><button class="danger" data-act="remove-user" data-id="' + rmE + '">' + I('trash', 14) + '<span class="grow">' + L('ลบออกจากองค์กร') + '</span></button>';
        }
        var rmPop = openPop(el, mh);
        if (rmPop) rmPop.classList.add('adm-row-pop');
        break;
      }
      case 'adm-sel':
        if (el.checked) state.adminUi.sel[id] = true; else delete state.adminUi.sel[id];
        renderViewBody();
        break;
      case 'adm-sel-all': {
        var saList = S.filterMembers(state.adminUi);
        var saOn = !!el.checked;
        saList.forEach(function (u) { if (saOn) state.adminUi.sel[u.id] = true; else delete state.adminUi.sel[u.id]; });
        renderViewBody();
        break;
      }
      case 'adm-sel-none': state.adminUi.sel = {}; renderViewBody(); break;
      case 'adm-roles-toggle': state.adminUi.rolesClosed = !!(el.parentNode && el.parentNode.open); break;
      case 'adm-gone-toggle': state.adminUi.removedOpen = !(el.parentNode && el.parentNode.open); break;
      case 'adm-bulk-mgr': managerPop(el, admSelected()); break;
      case 'adm-bulk-role': {
        var brh = '';
        S.ROLES.forEach(function (r) {
          brh += '<button class="role-opt" data-act="adm-bulk-role-set" data-role="' + r.id + '">' +
            I({ admin: 'shield', guest: 'building', viewer: 'search' }[r.id] || 'users') +
            '<span><b>' + L(r.label) + '</b><em>' + L(r.desc) + '</em></span></button>';
        });
        openPop(el, brh);
        break;
      }
      case 'adm-bulk-role-set': {
        closePops();
        var brIds = admSelected().filter(function (x) { return x !== S.db.currentUserId; });
        var brSelf = admSelected().length !== brIds.length, brRole = el.dataset.role;
        var brRun = function (ids, after) {
          var brN = 0;
          S.batch('เปลี่ยนบทบาทหลายคน', null, function () {
            ids.forEach(function (x) { var u = S.user(x); if (u && u.role !== brRole && S.setRole(x, brRole)) brN++; });
          });
          state.adminUi.sel = {};                             // UX ธ.ค. ข้อ 17 — ล้างการเลือกหลังทำเสร็จ
          renderAll();
          toast(L('เปลี่ยนบทบาท {n} คนเป็น {r}', { n: brN, r: R.roleLabel(brRole) }) + (brSelf ? ' · ' + L('ข้ามบัญชีของคุณเอง') : '') +
            (after ? ' · ' + after : ''), brN ? L('ย้อนกลับ') : null, brN ? 'undo' : null);
        };
        /* เหมือนการเปลี่ยนทีละคน — เป็นผู้ชมทั้งที่ยังมีงานค้าง งานจะติดอยู่กับคนที่ติ๊กเสร็จไม่ได้ ถามครั้งเดียวรวมทุกคน */
        var brBusy = brRole !== 'viewer' ? [] : brIds.filter(function (x) {
          var u = S.user(x);
          return u && u.role !== 'viewer' && S.openTasksOf(x).length;
        });
        if (!brBusy.length) { brRun(brIds); break; }
        var brFree = brIds.filter(function (x) { return brBusy.indexOf(x) < 0; });
        var brTasks = brBusy.reduce(function (a, x) { return a + S.openTasksOf(x).length; }, 0);
        var brNames = brBusy.map(function (x) { return S.user(x).name; });
        var brCh = [];
        if (brBusy.length === 1) {
          brCh.push({ label: L('โอนงานของ {name} ก่อน แล้วเปลี่ยนบทบาท', { name: brNames[0] }), primary: true, run: function () {
            if (brFree.length) brRun(brFree);
            state.hoGuests = false;
            openModal(handoverModal(brBusy[0], false, { role: 'viewer' }));
          } });
        } else if (brFree.length) {
          brCh.push({ label: L('เปลี่ยนเฉพาะคนที่ไม่มีงานค้าง ({n} คน)', { n: brFree.length }), primary: true, run: function () {
            brRun(brFree, L('โอนงานของคนที่เหลือได้จากเมนู ⋯ ของแต่ละคน'));
          } });
        }
        brCh.push({ label: L('เปลี่ยนทั้งหมดโดยไม่โอนงาน'), primary: !brCh.length, run: function () { brRun(brIds); } });
        askChoice(L('เปลี่ยน {n} คนเป็นผู้ชม?', { n: brIds.length }),
          L('{names} มีงานที่ยังไม่เสร็จรวม {n} งาน บทบาทผู้ชมติ๊กเสร็จหรือแก้งานเหล่านี้ไม่ได้อีก',
            { names: brNames.slice(0, 6).join(', ') + (brNames.length > 6 ? ' …' : ''), n: brTasks }), brCh);
        break;
      }
      case 'adm-bulk-team': {
        var tms = S.teams();
        var bth = tms.length ? tms.map(function (t) {
          return '<button data-act="adm-bulk-team-pick" data-id="' + R.esc(t.id) + '"><span class="emoji">' + R.esc(t.icon) + '</span><span class="grow">' + R.esc(t.name) + '</span></button>';
        }).join('') : '<div class="pop-empty">' + L('ยังไม่มีทีม') + '</div>';
        bth += '<div class="pop-sep"></div><button data-act="team-new">' + I('plus', 14) + '<span class="grow">' + L('สร้างทีม') + '</span></button>';
        openPop(el, bth);
        break;
      }
      case 'adm-bulk-team-pick': {
        closePops();
        var btT = S.team(id), btN = 0;
        if (!btT) break;
        S.batch('เพิ่มเข้าทีม', null, function () {
          admSelected().forEach(function (x) { if (!S.isTeamMember(id, x) && S.addTeamMember(id, x, 'member')) btN++; });
        });
        state.adminUi.sel = {};                               // UX ธ.ค. ข้อ 17 — ล้างการเลือกหลังทำเสร็จ
        renderAll();
        toast(L('เพิ่ม {n} คนเข้าทีม {t} แล้ว', { n: btN, t: btT.name }), btN ? L('ย้อนกลับ') : null, btN ? 'undo' : null);
        break;
      }
      case 'members-csv': {
        var mcsv = S.membersCsv();
        if (!mcsv) break;
        downloadDirect(mcsv, 'orbit-members-' + S.today() + '.csv', L('ดาวน์โหลดรายชื่อสมาชิก (CSV) แล้ว'), 'text/csv;charset=utf-8');
        S.audit('system.export', null, L('ส่งออกรายชื่อสมาชิกเป็น CSV'));
        S.commit();                          // บันทึกผู้ดูแลต้องถูกเก็บ/ส่งขึ้นเหมือนการกระทำอื่น
        break;
      }
      case 'restore-user': {
        var rsU = S.restoreRemovedUser(id);
        if (!rsU) { toast(L('เพิ่มกลับไม่ได้ อีเมลนี้อาจมีอยู่แล้วในรายชื่อ')); break; }
        renderAll();
        toast(L('เพิ่ม “{name}” กลับเข้าองค์กรแล้ว (บทบาทสมาชิก)', { name: rsU.name }), L('ย้อนกลับ'), 'undo');
        break;
      }
      case 'perm-alert-revert':
        if (typeof S.revertPermAlert !== 'function') break;
        if (S.revertPermAlert(id)) { renderAll(); toast(L('ย้อนการเปลี่ยนสิทธิ์แล้ว'), L('ย้อนกลับ'), 'undo'); }
        else toast(L('ย้อนรายการนี้ไม่ได้ (ข้อมูลเปลี่ยนไปแล้ว) กด “ไม่ต้องทำอะไร” ถ้าตรวจแล้ว'));
        break;
      case 'perm-alert-dismiss':
        if (typeof S.dismissPermAlert === 'function' && S.dismissPermAlert(id)) { renderAll(); toast(L('รับทราบแล้ว'), L('ย้อนกลับ'), 'undo'); }
        break;
      case 'pick-role': {
        if (popIsOpenFor(el)) { closePops(); break; }
        var pu = S.user(id);
        var rh = '';
        S.ROLES.forEach(function (r) {
          rh += '<button class="role-opt' + (pu && pu.role === r.id ? ' on' : '') +
            '" data-act="set-role" data-id="' + R.esc(id) + '" data-role="' + r.id + '">' +
            I({ admin: 'shield', guest: 'building', viewer: 'search' }[r.id] || 'users') +
            '<span><b>' + L(r.label) + '</b><em>' + L(r.desc) + '</em></span></button>';
        });
        openPop(el, rh);
        break;
      }
      case 'set-role': {
        closePops();
        var srU = S.user(id), srRole = el.dataset.role, srId = id;
        var srOpen = S.openTasksOf(id).length;
        /* UX ธ.ค. ข้อ 17 — ผู้ดูแลคนสุดท้ายลดสิทธิ์ไม่ได้: บอกเหตุผลทันที ไม่ต้องให้กดยืนยันก่อนแล้วค่อยโดนปฏิเสธ */
        if (srU && srU.role === 'admin' && srRole !== 'admin' && S.isLastActiveAdmin && S.isLastActiveAdmin(srId)) {
          openModal('<h2>' + R.esc(srId === S.db.currentUserId ? L('ลดสิทธิ์ตัวเองไม่ได้') : L('เปลี่ยนบทบาทไม่ได้')) + '</h2>' +
            '<p class="ask-body">' + R.esc(L('{name} เป็นผู้ดูแลระบบคนสุดท้ายที่ยังใช้งานอยู่ องค์กรต้องมีผู้ดูแลระบบอย่างน้อยหนึ่งคน ตั้งคนอื่นเป็นผู้ดูแลระบบก่อน แล้วค่อยเปลี่ยนบทบาทของ {name}', { name: srU.name })) + '</p>' +
            '<div class="modal-acts"><button class="btn btn-primary" data-act="close-modal">' + L('เข้าใจแล้ว') + '</button></div>');
          break;
        }
        /* QA-3 — ผู้ดูแลลดสิทธิ์ตัวเอง เดิมเกิดทันทีและกลับมาเองไม่ได้ ถามก่อน */
        if (srU && srId === S.db.currentUserId && srU.role === 'admin' && srRole !== 'admin') {
          askConfirm(L('ลดสิทธิ์ผู้ดูแลของตัวเอง?'),
            L('คุณจะเสียสิทธิ์ผู้ดูแลระบบทันที (จัดการสมาชิก สิทธิ์ สำรองข้อมูล) และตั้งกลับเองไม่ได้ ต้องให้ผู้ดูแลคนอื่นตั้งให้ใหม่'), function () {
              if (!S.setRole(srId, srRole)) toast(L('ต้องมีผู้ดูแลอย่างน้อยหนึ่งคน'));
              renderAll();
            }, { ok: L('ลดสิทธิ์ตัวเอง') });
          break;
        }
        /* Sprint 1B — เปลี่ยนเป็นดูอย่างเดียวทั้งที่ยังมีงานค้าง = งานติดอยู่กับคนที่ติ๊กเสร็จไม่ได้แล้ว
         * ถามก่อน บอกจำนวนงาน และให้เลือกโอนงานไปพร้อมกันได้เลย */
        if (srU && srRole === 'viewer' && srU.role !== 'viewer' && srOpen) {
          askChoice(L('เปลี่ยน “{name}” เป็นผู้ชม?', { name: srU.name }),
            L('{name} มีงานที่ยังไม่เสร็จ {n} งาน บทบาทผู้ชมติ๊กเสร็จหรือแก้งานเหล่านี้ไม่ได้อีก', { name: srU.name, n: srOpen }), [
              { label: L('โอนงานก่อน แล้วเปลี่ยนบทบาท'), primary: true, run: function () {
                state.hoGuests = false;
                openModal(handoverModal(srId, false, { role: 'viewer' }));
              } },
              { label: L('เปลี่ยนบทบาทโดยไม่โอนงาน'), run: function () {
                if (!S.setRole(srId, 'viewer')) toast(L('ต้องมีผู้ดูแลอย่างน้อยหนึ่งคน'));
                renderAll();
              } }
            ]);
          break;
        }
        if (!S.setRole(id, srRole)) toast(L('ต้องมีผู้ดูแลอย่างน้อยหนึ่งคน'));
        renderAll();
        break;
      }

      /* --- บัญชีบริษัทและการซิงก์ --- */
      case 'gate-lang':                       // Sprint 3 — เปลี่ยนภาษาที่หน้าเข้าสู่ระบบ (ไม่แก้ข้อมูล จึงไม่อยู่ใน NEEDS)
        global.I18N.setLang(el.dataset.v);
        global.I18N.rememberGateLang(el.dataset.v);
        showGate();
        break;
      case 'show-gate':
        closePops();
        gate.error = null; gate.busy = false; gate.checking = false;
        showGate();
        break;
      case 'sign-in':
        gate.busy = true; gate.error = null;
        showGate();
        try {
          global.OrbitAuth.signIn().catch(function (err) {
            gate.busy = false;
            gate.error = (err && err.message) || L('เข้าสู่ระบบไม่สำเร็จ');
            showGate();
          });
        } catch (e3) {
          gate.busy = false;
          gate.error = (e3 && e3.message) || L('เข้าสู่ระบบไม่สำเร็จ');
          showGate();
        }
        break;
      case 'use-local':
        setLocalOnly(true);
        hideGate();
        renderAll();
        toast(L('ใช้งานแบบเครื่องเดียว ข้อมูลจะอยู่ในเบราว์เซอร์นี้เท่านั้น'));
        break;
      /* ออกจากระบบ: ต้องบันทึกงานที่ค้างให้เสร็จก่อน แล้วจึงล้างสำเนาในเครื่อง
       * ถ้าไม่ล้าง คนถัดไปที่เปิดแอปบนเครื่องเดียวกันจะเห็นงานทั้งทีมโดยไม่ต้องล็อกอิน
       * ถ้าบันทึกไม่สำเร็จ ห้ามล้างและห้ามออก ไม่งั้นงานที่เพิ่งพิมพ์หายไปเฉย ๆ */
      case 'sign-out': {
        closePops();
        /* Sprint 1B — โหมดเครื่องเดียว ข้อมูลในเบราว์เซอร์คือของจริงชุดเดียว ไม่ใช่แคชของส่วนกลาง
         * เดิมออกจากระบบ (เช่นจากหน้าจอบัญชีถูกปิด) แล้วล้างทิ้งกลับเป็นข้อมูลตัวอย่างทันทีโดยไม่เตือน
         * ตอนนี้ไม่ล้างเลย กลับไปหน้าเข้าสู่ระบบโดยเก็บข้อมูลไว้ และเสนอให้ดาวน์โหลดสำรองก่อน */
        if (!(global.OrbitSync && global.OrbitSync.state.mode === 'team')) {
          var leaveLocal = function () {
            setLocalOnly(false);
            if ($gate.dataset.kind === 'disabled') delete $gate.dataset.kind;
            gate.error = null; gate.busy = false; gate.checking = false;
            showGate();
            toast(L('ออกแล้ว ข้อมูลยังอยู่ในเบราว์เซอร์นี้ กด “ลองใช้แบบเครื่องเดียวก่อน” เพื่อกลับมาใช้ต่อ'));
          };
          askChoice(L('ออกจากโหมดเครื่องเดียว?'),
            L('ข้อมูลทั้งหมดอยู่ในเบราว์เซอร์นี้เท่านั้น ออกแล้วข้อมูลจะยังอยู่ ไม่ถูกลบ แต่ถ้าล้างข้อมูลเบราว์เซอร์จะหายถาวร ควรดาวน์โหลดไฟล์สำรองเก็บไว้'), [
              { label: L('ดาวน์โหลดสำรองก่อน'), primary: true, run: function () { doExport(); leaveLocal(); } },
              { label: L('ออกโดยเก็บข้อมูลไว้'), run: leaveLocal }
            ]);
          break;
        }
        var leave = function () {
          if (global.OrbitSync) global.OrbitSync.stop(true);     // ตรวจเทคนิค D6 — ล้างงานค้างส่งด้วย
          if (global.OrbitTabs && global.OrbitTabs.forget) global.OrbitTabs.forget();   // แท็บที่จำไว้ในเครื่อง (มีคำค้นหา/ชื่อหน้า)
          S.wipeLocal();
          if (global.OrbitPhotos) global.OrbitPhotos.clear();
          setTeamCache(null);
          setLocalOnly(false);
          renderAll();
          global.OrbitAuth.signOut();
        };
        if (global.OrbitSync && global.OrbitSync.state.mode === 'team' &&
            global.OrbitSync.state.dirty) {
          toast(L('กำลังบันทึกงานที่ค้างก่อนออกจากระบบ…'));
          global.OrbitSync.flush().then(function (ok) {
            if (ok) leave();
            else if (global.OrbitSync.state.status === 'conflict') toast(L('ข้อมูลชนกันอยู่ เลือกวิธีแก้ในเมนูซิงก์ก่อนออกจากระบบ'));
            else toast(L('บันทึกงานที่ค้างไม่สำเร็จ ยังไม่ออกจากระบบ ลองใหม่อีกครั้ง'));
          });
        } else {
          leave();
        }
        break;
      }
      case 'sync-menu':
        if (popIsOpenFor(el)) { closePops(); break; }
        openPop(el, R.syncMenu());
        break;
      case 'save-error':
        openModal(saveErrorModal());
        break;
      case 'account-menu':
        if (popIsOpenFor(el)) { closePops(); break; }
        openPop(el, R.accountMenu());
        break;
      case 'sync-now':
        closePops();
        /* มีงานค้างส่ง ต้องส่งก่อน ไม่งั้นดึงของกลางมาทับแล้วงานที่เพิ่งแก้หาย */
        (global.OrbitSync.state.dirty ? global.OrbitSync.flush() : Promise.resolve(true)).then(function (ok) {
          if (ok === false) { renderTopbar(); return; }
          return global.OrbitSync.pullNow().then(function () { renderAll(); });
        });
        break;
      /* การเข้าสู่ระบบหมดอายุ — พาไปหน้า Microsoft ด้วยบัญชีเดิม
       * งานในเครื่องบันทึกไว้แล้วและจดว่าค้างส่ง กลับมาแล้วตัวซิงก์ส่งต่อให้เอง */
      case 'reauth':
        closePops();
        try {
          global.OrbitAuth.reauth().catch(function (err) { toast((err && err.message) || L('เข้าสู่ระบบไม่สำเร็จ')); });
        } catch (e4) { toast((e4 && e4.message) || L('เข้าสู่ระบบไม่สำเร็จ')); }
        break;
      case 'sync-export-mine':
        doExport();
        break;
      case 'sync-keep-mine':
        closePops();
        global.OrbitSync.resolveKeepMine().then(function (ok) {
          if (ok) toast(L('เขียนทับข้อมูลส่วนกลางด้วยงานของคุณแล้ว'));
          renderAll();
        });
        break;
      case 'sync-take-theirs':
        closePops();
        global.OrbitSync.resolveTakeTheirs().then(function () {
          toast(L('ใช้ข้อมูลจากส่วนกลางแล้ว'));
          renderAll();
        });
        break;

      case 'switch-user':
        openModal(switchUserModal());
        break;
      case 'do-switch-user': {
        if (!canSwitchTo(id)) { toast(L('สลับไปบัญชีที่มีสิทธิ์สูงกว่าตัวเองไม่ได้')); break; }
        /* จำไว้ว่าเริ่มจากใคร จะได้มีทางกลับเสมอ
         * ไม่งั้นผู้ดูแลที่สลับลงไปดูมุมของสมาชิก จะติดอยู่ข้างล่างและกลับขึ้นมาไม่ได้ */
        var suNew = !viewAsOrigin();
        if (suNew) setViewAsOrigin(S.db.currentUserId);
        /* ชั้นข้อมูลอ่านต้นทางจาก sessionStorage หลังรีโหลด — ล้างต้นทางหลังสลับสำเร็จเท่านั้น
         * (เดิมล้างก่อน ชั้นข้อมูลจึงไม่รู้ว่ากำลังกลับบัญชีเดิม ปฏิเสธ แต่หน้าจอยังขึ้น "สลับเป็น … แล้ว") */
        /* มุมมองที่ทำงานอยู่เป็นของแต่ละคน — ล้างของคนเดิมทิ้งก่อน แล้วโหลดของคนใหม่ตอนวาด */
        state.views = {};
        state.svWork = {};
        state.cursor = null;
        if (!S.setCurrentUser(id)) {
          if (suNew) setViewAsOrigin(null);
          toast(L('สลับไปบัญชีที่มีสิทธิ์สูงกว่าตัวเองไม่ได้'));
          break;
        }
        if (id === viewAsOrigin()) setViewAsOrigin(null);
        closeModal();
        toast(L('สลับเป็น') + ' ' + S.user(id).name + ' ' + L('แล้ว'));
        break;
      }

      /* --- settings --- */
      case 'show-shortcuts': openModal(shortcutsModal(), true); break;
      case 'show-glossary': openModal(glossaryModal(), true); break;      // Sprint 3 — ไม่แก้ข้อมูล จึงไม่อยู่ใน NEEDS
      case 'show-tour': state.tourStep = 0; openModal(tourModal()); break;
      case 'tour-next': state.tourStep = (state.tourStep || 0) + 1; openModal(tourModal()); break;
      case 'tour-prev': state.tourStep = Math.max(0, (state.tourStep || 0) - 1); openModal(tourModal()); break;
      case 'open-settings':
        closePops();
        state.setTab = el.dataset.tab || state.setTab || 'general';
        openModal(settingsModal(state.setTab), true);
        break;
      /* จัดการองค์กร — ค่าเริ่มต้นขององค์กรย้ายมาแท็บสิทธิ์และความปลอดภัย (ถ้ายังเปิดจากหน้าต่างตั้งค่า วาดหน้าต่างใหม่) */
      case 'set-org-privacy':
        if (S.setOrgPrivacy(el.dataset.v)) { toast(L('ตั้งค่าเริ่มต้นแล้ว')); if ($modal.contains(el)) openModal(settingsModal(state.setTab), true); else renderAll(); }
        break;
      case 'set-org-lang':
        if (S.setOrgLang(el.dataset.v)) { toast(L('ตั้งภาษาเริ่มต้นขององค์กรแล้ว')); if ($modal.contains(el)) openModal(settingsModal(state.setTab), true); else renderAll(); }
        break;
      case 'save-holidays': {          // ตรวจเทคนิค B1
        var hol = S.setHolidays((document.getElementById('setHolidays') || {}).value || '');
        if (hol && hol.ok) { toast(L('บันทึกวันหยุดแล้ว {n} วัน', { n: hol.n })); openModal(settingsModal(state.setTab), true); }
        else if (hol && hol.bad && hol.bad.length) toast(L('อ่านบรรทัดนี้ไม่ออก: {l}', { l: hol.bad[0] }));
        break;
      }
      case 'set-lang':
        S.setPref('lang', el.dataset.v);
        global.I18N.setLang(el.dataset.v);
        renderAll();
        openModal(settingsModal(state.setTab), true);
        break;
      case 'set-theme':
        S.setPref('theme', el.dataset.v);
        applyTheme();
        openModal(settingsModal(state.setTab), true);
        break;

      /* --- ค่าที่ตั้งไว้ของแต่ละคน --- */
      case 'set-landing':   S.setPref('landing', el.dataset.v); openModal(settingsModal('general'), true); break;
      case 'set-firstday':  S.setPref('firstDay', el.dataset.v); renderAll(); openModal(settingsModal('display'), true); break;
      case 'set-shortcuts': S.setPref('shortcuts', !S.pref('shortcuts')); openModal(settingsModal('general'), true); break;
      case 'set-confirmdel': S.setPref('confirmDelete', !S.pref('confirmDelete')); openModal(settingsModal('general'), true); break;
      case 'set-compact':   S.setPref('compact', !S.pref('compact')); applyTheme(); renderAll(); refreshOpts(); openModal(settingsModal('display'), true); break;   // วาดใหม่ — ความสูงแถวแกนต์คำนวณใน gantt.js · ทางลัดในแผงตัวเลือกแกนต์บอก เปิด/ปิด ตามจริง
      case 'set-rownum':    S.setPref('rowNumbers', !S.pref('rowNumbers')); applyTheme(); renderAll(); openModal(settingsModal('display'), true); break;
      case 'set-notify': {
        var nk = el.dataset.kind;
        var meN = S.me();
        var was = S.wantsNotify(meN.id, nk);           // Sprint 2B — ค่าเริ่มต้นตามชนิด
        S.setNotifyPref(nk, !was);
        openModal(settingsModal('notify'), true);
        break;
      }
      /* --- รูปประจำตัว --- */
      case 'pick-photo': {
        var fi = document.getElementById('prPhoto');
        if (fi) fi.click();
        break;
      }
      case 'remove-photo':
        if (S.removePhoto()) {
          renderAll();
          openModal(settingsModal('profile'), true);
          toast(L('เอารูปออกแล้ว'), L('ย้อนกลับ'), 'undo');
        }
        break;

      case 'save-profile': {
        var nmP = document.getElementById('prName').value.trim();
        if (!nmP) { toast(L('ใส่ชื่อก่อน')); break; }
        S.updateProfile({
          name: nmP,
          pronouns: document.getElementById('prPron').value.trim(),
          title: document.getElementById('prTitle').value.trim(),
          dept: document.getElementById('prDept').value.trim(),
          about: document.getElementById('prAbout').value.trim(),
          color: pickedColor(S.me().color)
        });
        closeModal();
        renderAll();
        toast(L('บันทึกโปรไฟล์แล้ว'));
        break;
      }

      case 'export': doExport(); break;
      case 'import': doImport(); break;
      case 'copy-backup': openModal(copyModal()); break;
      case 'paste-backup': openModal(pasteModal()); break;
      case 'copy-dump': {
        var dump = document.getElementById('dumpBox');
        dump.select();
        copyText(dump.value, L('คัดลอกแล้ว'));
        break;
      }
      case 'do-paste-import': {
        var pb = document.getElementById('pasteBox');
        if (!pb.value.trim()) { toast(L('ยังไม่ได้วางข้อมูล')); break; }
        confirmRestore(pb.value, L('ข้อมูลไม่ถูกต้อง:'));
        break;
      }
      case 'reset':
        askConfirm(L('ล้างข้อมูลทั้งหมดและเริ่มใหม่?'),
          L('ทุกอย่างจะหายถาวร แนะนำให้ดาวน์โหลดสำรองก่อน'), function () {
            S.reset();
            state.route = { type: 'home' };
            state.openTaskId = null;
            clearSel();
            renderAll();
          }, { ok: L('ล้างทั้งหมด') });
        break;

      case 'undo': doUndo(); break;
      case 'close-modal': if (!psGuardClose()) closeModal(); break;     // Sprint 1C
    }
  });

  function pickedColor(fallback) {
    var b = $modal.querySelector('#pColors .on');
    return (b && b.dataset && b.dataset.color) || fallback || S.PALETTE[0];
  }

  /* ---------- swatch picker inside modal ---------- */

  $modal.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('#pColors button') : null;
    if (b) {
      Array.prototype.forEach.call($modal.querySelectorAll('#pColors button'), function (x) {
        x.classList.remove('on');
      });
      b.classList.add('on');
      var prevC = document.getElementById('lookPrev');
      if (prevC) prevC.style.background = b.dataset.color + '22';
      return;
    }
    var sp = e.target.closest ? e.target.closest('#stPick button') : null;
    if (sp) {
      Array.prototype.forEach.call($modal.querySelectorAll('#stPick button'), function (x) {
        x.classList.remove('on');
      });
      sp.classList.add('on');
      return;
    }
    /* ตารางไอคอน — กดแล้วเติมลงช่องพิมพ์เอง ให้ค่าที่จะบันทึกมีที่เดียว
     * ไม่งั้นเลือกจากตารางกับพิมพ์เองจะขัดกันว่าอันไหนชนะ */
    var ic = e.target.closest ? e.target.closest('#pIcons button') : null;
    if (ic) {
      Array.prototype.forEach.call($modal.querySelectorAll('#pIcons button'), function (x) {
        x.classList.remove('on');
      });
      ic.classList.add('on');
      var box = document.getElementById('pIcon');
      if (box) box.value = ic.dataset.icon;
      var prevI = document.getElementById('lookPrev');
      if (prevI) prevI.textContent = ic.dataset.icon;
    }
  });

  /* พอร์ตโฟลิโอ · ไทม์ไลน์: ลากแถบเลื่อนวัน / ลากขอบปรับช่วง (บันทึกที่ startOn/dueOn ของโปรเจกต์) */
  document.addEventListener('pointerdown', function (e) {
    var bar = e.target.closest ? e.target.closest('.pf-tl-bar.drag') : null;
    if (!bar || e.button) return;
    var root = bar.closest('.pf-tl'), track = bar.parentElement;
    var min = root.dataset.min, days = +root.dataset.days, px = track.getBoundingClientRect().width / days;
    var from0 = bar.dataset.from, to0 = bar.dataset.to, mode = (e.target.dataset && e.target.dataset.h) || 'm';
    var x0 = e.clientX, dd = 0, moved = false;
    function calc() {
      var f = from0, t = to0;
      if (mode === 'm') { f = S.addDays(from0, dd); t = S.addDays(to0, dd); }
      else if (mode === 'l') { f = S.addDays(from0, dd); if (f > t) f = t; }
      else { t = S.addDays(to0, dd); if (t < f) t = f; }
      return { f: f, t: t };
    }
    function move(ev) {
      dd = Math.round((ev.clientX - x0) / px);
      if (!moved && Math.abs(ev.clientX - x0) < 4) return;
      moved = true;
      bar.classList.add('dragging');
      var r = calc(), l = S.daysBetween(min, r.f) / days * 100, w = (S.daysBetween(r.f, r.t) + 1) / days * 100;
      bar.style.left = l + '%'; bar.style.width = Math.max(w, 1.2) + '%';
      bar.title = r.f + ' – ' + r.t;
    }
    function up() {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      if (!moved) return;
      var swallow = function (ev) { ev.stopPropagation(); ev.preventDefault(); };
      document.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(function () { document.removeEventListener('click', swallow, true); }, 0);
      var r = calc();
      if (dd && S.pfSetDates(bar.dataset.pid, r.f, r.t)) toast(L('เลื่อนวันโปรเจกต์แล้ว'), L('ย้อนกลับ'), 'undo');
      renderAll();
    }
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    e.preventDefault();
  });

  /* ---------- change events ---------- */

  document.addEventListener('change', function (e) {
    var el = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el) return;
    var act = el.dataset.act;
    if (!allowed(act, el)) { renderAll(); return; }   // วาดใหม่เพื่อคืนค่าเดิมให้ช่องกรอก
    if (change3c(act, el)) return;                // 3c
    if (change3c2(act, el)) return;
    if (change4a(act, el)) return;                // 4a
    for (var xc = 0; xc < EXT.changes.length; xc++) if (EXT.changes[xc](act, el, e)) return;   // 4b

    if (act === 'photo-file') { takePhoto(el); return; }
    if (act === 'adm-f-role' || act === 'adm-f-status') {           // จัดการองค์กร — ตัวกรองบทบาท/สถานะ
      state.adminUi[act === 'adm-f-role' ? 'role' : 'status'] = el.value || '';
      renderViewBody();
      return;
    }
    if (act === 'att-file') { takeAttachment(el); return; }

    /* 2a — เลือกโปรเจกต์ตอนทำงานส่วนตัวให้เป็นสาธารณะ แล้วเปลี่ยนรายการคอลัมน์ตาม */
    if (act === 'mp-project') {
      var mps = document.getElementById('mpSection');
      if (mps) mps.innerHTML = sectionOptions(el.value);
      return;
    }
    if (act === 'dnd-from' || act === 'dnd-to') {
      var dpatch = {};
      dpatch[act === 'dnd-from' ? 'from' : 'to'] = el.value || null;
      S.setDnd(dpatch);
      openModal(settingsModal('notify'), true);
      return;
    }
    if (act === 'notepad') { clearTimeout(noteTimer); S.setNotepad(el.value); return; }
    /* ธ.ค. 2026 — หน้า "โปรเจกต์ใหม่": การเข้าถึง/แชร์กับทีม เปลี่ยนข้อความอธิบายใต้ช่อง */
    if ((act === 'np-vis' || act === 'np-team') && state.np) {
      var nIn = document.getElementById('pName');
      if (nIn) state.np.name = nIn.value;
      state.np[act === 'np-vis' ? 'vis' : 'team'] = el.value;
      repaintModal(npHtml());
      return;
    }
    if (act === 'np-sec' && state.np) { state.np.secs[+el.dataset.i] = el.value; return; }


    /* 3a — ตัวแก้ไขอัตโนมัติ (สำเนาในหน้าจอ บันทึกจริงตอนกด "บันทึก") */
    if (/^(ae-|aec-)/.test(act) && state.auto && state.auto.edit) {
      var ea = state.auto.edit.a, epid = state.auto.edit.pid;
      if (act === 'ae-name') {                                      // ไม่ต้องวาดใหม่ — ชื่อมีสองช่อง (แถบบน + ตั้งค่า) ให้ตรงกัน
        ea.name = el.value;
        Array.prototype.forEach.call($modal.querySelectorAll('[data-act="ae-name"]'), function (x) { if (x !== el) x.value = el.value; });
        return;
      }
      if (act === 'ae-desc') { ea.desc = el.value; return; }
      if (act === 'ae-pname') {                                     // ชื่อเส้นทาง — วาดใหม่ให้การ์ดบนผังเปลี่ยนตาม
        if (ea.paths[+el.dataset.p]) ea.paths[+el.dataset.p].name = el.value.trim().slice(0, 60);
        refreshAuto();
        return;
      }
      if (act === 'ae-pwhen') {                                     // "ทำเส้นทางนี้เมื่อ" — ตรงเงื่อนไข ↔ ไม่มีเส้นทางอื่นตรง (อื่น ๆ)
        var pwP = +el.dataset.p;
        if (pwP === -1 && el.value === 'all' && ea.els && ea.paths.length < S.AUTO_MAX_PATHS) {
          ea.paths.push({ conds: [], acts: ea.els });
          ea.els = null;
          state.auto.edit.sel = { k: 'path', p: ea.paths.length - 1 };
        } else if (pwP >= 0 && el.value === 'else' && !ea.els && ea.paths.length > 1) {
          ea.els = ea.paths.splice(pwP, 1)[0].acts;
          state.auto.edit.sel = { k: 'else' };
        }
        refreshAuto();
        return;
      }
      if (act === 'ae-dry') {                                       // QA-B — ทดลองกับงานที่เลือก
        global.Auto2.runDry(epid, state.auto.edit, el.value);
        refreshAuto();
        return;
      }
      if (state.auto.edit.dry) state.auto.edit.dry.stale = true;
      if (act === 'ae-tp') {
        ea.trigger[el.dataset.k] = auVal(el);
        if (el.dataset.k === 'field') ea.trigger.val = '';
        if (el.dataset.k === 'ctype') ea.trigger.v = '';
        if (el.dataset.k === 'freq') ea.trigger.day = el.value === 'monthly' ? 1 : 1;
      } else if (act === 'ae-act-type') {
        auActs(el.dataset.p)[+el.dataset.i] = autoNewAct(epid, el.value);
      } else if (act === 'ae-ap') {
        var apA = auActs(el.dataset.p)[+el.dataset.i];
        if (!apA) return;
        var apK = el.dataset.k;
        auSet(apA, apK, auVal(el));
        /* เปลี่ยนฟิลด์/โปรเจกต์แล้ว ค่าที่เลือกไว้ของอันเดิมใช้ไม่ได้ */
        if (apA.type === 'field' && apK === 'field') {
          var nf = auFieldOf(epid, el.value);
          apA.value = nf && nf.type === 'multi' ? [] : '';
          delete apA.mode; delete apA['var'];
          if (nf && nf.type === 'date') { apA.mode = 'rel'; apA.n = 0; apA.unit = 'days'; apA.dir = 'after'; apA.from = 'trigger'; }
        }
        if (apA.type === 'addproj' && apK === 'pid') apA.sec = '';
        /* ช่องพิมพ์ข้อความไม่วาดใหม่ เคอร์เซอร์จะได้ไม่หลุด */
        if (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type === 'text') || (el.tagName === 'INPUT' && !el.type)) return;
        if (el.tagName === 'INPUT' && el.type === 'number') return;
      } else if (/^aec-(field|op|val|val2)$/.test(act)) {
        var cpi = String(el.dataset.i).split('.');
        var conds = ea.paths[+cpi[0]] ? ea.paths[+cpi[0]].conds : null;
        var cnd2 = conds && conds[+cpi[1]];
        if (!cnd2) return;
        if (act === 'aec-field') {
          var cdef = S.filterField('a:' + epid, el.value);
          var cop = cdef ? S.FILTER_OPS[cdef.kind][0][0] : 'is';
          conds[+cpi[1]] = { f: el.value, op: cop, v: cdef ? fltDefaultV(cdef.kind, cop) : [] };
        } else if (act === 'aec-op') {
          var codef = S.filterField('a:' + epid, cnd2.f);
          var cold = JSON.stringify(fltDefaultV(codef ? codef.kind : '', cnd2.op));
          cnd2.op = el.value;
          if (codef && JSON.stringify(fltDefaultV(codef.kind, el.value)) !== cold) cnd2.v = fltDefaultV(codef.kind, el.value);
        } else if (act === 'aec-val') {
          if (cnd2.op === 'between') cnd2.v = [el.value || '', (cnd2.v && cnd2.v[1]) || ''];
          else if (cnd2.op === 'next' || cnd2.op === 'last') cnd2.v = Math.max(0, parseInt(el.value, 10) || 0);
          else if (el.type === 'number') cnd2.v = el.value === '' ? '' : Number(el.value);
          else cnd2.v = el.value;
        } else {
          cnd2.v = [(cnd2.v && cnd2.v[0]) || '', el.value || ''];
        }
      }
      refreshAuto();
      return;
    }

    /* 3b — ตัวแก้ฟอร์ม ชนิดงาน เทมเพลตงาน รายงานสถานะ และหน้าส่งฟอร์ม (สำเนาในหน้าจอ) */
    if (syncDraft3b(el)) return;
    if (act === 'ff-file') { takeFormFiles(el); return; }
    if ((act === 'ff-ans' || act === 'ff-multi' || act === 'ff-range') && state.ff) {
      var ffq = el.dataset.q;
      if (act === 'ff-multi') {
        var ffm = [].concat(state.ff.ans[ffq] || []).filter(function (v) { return v !== el.value; });
        if (el.checked) ffm.push(el.value);
        state.ff.ans[ffq] = ffm;
      } else if (act === 'ff-range') {
        var ffr = (state.ff.ans[ffq] || ['', '']).slice();
        ffr[+el.dataset.part] = el.value;
        state.ff.ans[ffq] = ffr;
      } else state.ff.ans[ffq] = el.value;
      state.ff.err = null; state.ff.errQ = null;
      renderViewBody();
      return;
    }
    if (act === 'fe-q-add' && state.fe) {
      if (el.value) state.fe.f.items.push(feNewItem(el.value));
      refresh3b(formEditModal(), true);
      return;
    }
    if ((act === 'fe-set' || act === 'fe-q') && state.fe) {
      var fk = el.dataset.k, fv = el.dataset.t === 'check' ? el.checked : el.value;
      if (act === 'fe-set') state.fe.f[fk] = fv;
      else {
        var fit = state.fe.f.items[+el.dataset.i];
        if (!fit) return;
        if (fk === 'kind') {
          var nit = feNewItem(fv);
          nit.id = fit.id; nit.label = fit.label; nit.help = fit.help; nit.req = fit.req && fv !== 'heading';
          if (nit.opts.length && fit.opts.length) nit.opts = fit.opts;
          state.fe.f.items[+el.dataset.i] = nit;
          /* คำถามที่แตกแขนงจากข้อนี้ใช้ไม่ได้ถ้าไม่ใช่คำถามตัวเลือกแล้ว */
          if (!nit.opts.length) state.fe.f.items.forEach(function (x) { if (x.cond && x.cond.q === fit.id) x.cond = null; });
        } else if (fk === 'condq') {
          fit.cond = fv ? { q: fv, v: [] } : null;
        } else if (fk === 'map') {
          fit.map = fv;
          /* ผูกกับฟิลด์ตัวเลือก — ใช้ตัวเลือกของฟิลด์ คำตอบจะได้ลงฟิลด์ได้ทุกค่า */
          var mf = fv.indexOf('field:') === 0 ? (S.project(state.fe.pid).fields || []).filter(function (x) { return x.id === fv.slice(6); })[0] : null;
          if (mf && (mf.type === 'select' || mf.type === 'multi')) fit.opts = mf.options.map(function (o) { return o.name; });
        } else fit[fk] = fv;
      }
      refresh3b(formEditModal(), true);
      return;
    }
    if (act === 'ty-default' && state.te) {
      S.setDefaultType(state.te.pid, el.value);
      refresh3b(typesModal(), true);
      toast(L('ตั้งชนิดเริ่มต้นแล้ว'), L('ย้อนกลับ'), 'undo');
      return;
    }
    if (state.tte && /^tte/.test(act)) {
      var tk = el.dataset.k, tv = el.value;
      if (act === 'tte' && tk === 'type') {
        if (S.isBuiltinType(tv)) { state.tte.t.type = tv; state.tte.t.ctype = null; }
        else { state.tte.t.type = 'task'; state.tte.t.ctype = tv; }
        if (state.tte.t.type === 'milestone') state.tte.t.start = null;
      } else if (act === 'tte') auSet(state.tte, tk, auVal(el));
      else if (act === 'tte-sub') {
        var tsb = state.tte.t.subs[+el.dataset.i];
        if (!tsb) return;
        if (tk === 'assignee') tsb.assignee = tv || null;
        else if (tk === 'due') tsb.due = tv === '' ? null : { n: Math.max(0, parseInt(tv, 10) || 0), unit: 'days' };
        else if (tk === 'dep') tsb.deps = tv ? [tv] : [];
      } else if (act === 'tte-field') {
        state.tte.t.fields[el.dataset.f] = tv === '' ? null : tv;
      }
      refresh3b(ttEditModal(), true);
      return;
    }
    if (state.sb && (act === 'sb-add' || act === 'sb-period' || act === 'sb-tpl')) {
      if (act === 'sb-add' && el.value) state.sb.blocks.push({ k: el.value, title: '', text: '' });
      if (act === 'sb-period') state.sb.period = +el.value || 7;
      if (act === 'sb-tpl' && el.value) {
        var stp = S.statusTemplates().filter(function (x) { return x.id === el.value; })[0];
        if (stp) {
          var old = state.sb.blocks;
          state.sb.blocks = stp.blocks.map(function (b) {
            var same = old.filter(function (o) { return o.k === b.k && o.k !== 'custom'; })[0];
            return { k: b.k, title: b.title || '', text: same ? same.text : '' };
          });
          state.sb.hl = stp.hl.slice();
          state.sb.period = stp.period || 7;
        }
      }
      refresh3b(statusBuilderHtml(), true);
      return;
    }
    if (act === 'pt-acc') {
      if (!S.setTemplateAccess(el.dataset.id, el.dataset.user, el.value || null)) toast(L('ต้องมีคนแก้เทมเพลตได้อย่างน้อยหนึ่งคน'));
      openModal(ptShareModal(el.dataset.id));
      return;
    }
    if (act === 'te-st' && state.te && state.te.ty) {
      var tst2 = state.te.ty.statuses[+el.dataset.i];
      if (tst2 && el.dataset.k === 'done') tst2.done = el.checked;
      return;
    }

    /* 2c — เงื่อนไขของค้นหาขั้นสูง (อยู่ในหน้าจอ ไม่แตะข้อมูล) */
    if (/^as-(field|op|val|val2)$/.test(act)) {
      var ai = +el.dataset.i, acn = state.adv.conds[ai];
      if (!acn) return;
      if (act === 'as-field') {
        var adef = S.filterField('*', el.value);
        var aop = adef ? S.FILTER_OPS[adef.kind][0][0] : 'is';
        state.adv.conds[ai] = { f: el.value, op: aop, v: adef ? fltDefaultV(adef.kind, aop) : [] };
      } else if (act === 'as-op') {
        var aodef = S.filterField('*', acn.f);
        var aold = JSON.stringify(fltDefaultV(aodef ? aodef.kind : '', acn.op));
        acn.op = el.value;
        if (aodef && JSON.stringify(fltDefaultV(aodef.kind, el.value)) !== aold) acn.v = fltDefaultV(aodef.kind, el.value);
      } else if (act === 'as-val') {
        if (acn.op === 'between') acn.v = [el.value || '', (acn.v && acn.v[1]) || ''];
        else if (acn.op === 'next' || acn.op === 'last') acn.v = Math.max(0, parseInt(el.value, 10) || 0);
        else if (el.type === 'number') acn.v = el.value === '' ? '' : Number(el.value);
        else acn.v = el.value;
      } else {
        acn.v = [(acn.v && acn.v[0]) || '', el.value || ''];
      }
      refreshSearch();
      return;
    }
    if (act === 'csv-enc') { readCsvFile(el.value); return; }
    if (act === 'asana-file') {
      var asF = el.files && el.files[0], asPid = el.dataset.id;
      el.value = '';
      if (asF && !flagOff('asanaImport')) startCsvFile(asPid, asF, 'asana');
      return;
    }
    if (act === 'csv-map') {
      if (state.csv && state.csv.map) state.csv.map[+el.dataset.k] = el.value;
      return;
    }
    if (act === 'bf-field') { openModal(bulkFieldModal(el.value)); return; }

    /* 2b — ตัวสร้างตัวกรอง การเรียงหลายชั้น บอร์ด สี — ทุกอย่างอยู่ในมุมมอง ไม่แตะงาน */
    if (act === 'cal-colorby' && state.route.type === 'calendar') { S.setCalPrefs({ colorBy: el.value }); return; }
    if (state.route.type === 'project' && /^(flt-|srt-key$|srt-dirsel$|b-group$|b-swim$|cal-colorby$)/.test(act)) {
      var vv = viewFor(state.route.id);
      var fi = +el.dataset.i;
      var cnd = vv.filters[fi];
      if (act === 'flt-field' && cnd) {
        var fdef = S.filterField(state.route.id, el.value);
        var fop = fdef ? S.FILTER_OPS[fdef.kind][0][0] : 'is';
        vv.filters[fi] = { f: el.value, op: fop, v: fdef ? fltDefaultV(fdef.kind, fop) : [] };
      } else if (act === 'flt-op' && cnd) {
        var odef = S.filterField(state.route.id, cnd.f);
        var oldShape = JSON.stringify(fltDefaultV(odef ? odef.kind : '', cnd.op));
        cnd.op = el.value;
        if (odef && JSON.stringify(fltDefaultV(odef.kind, el.value)) !== oldShape) cnd.v = fltDefaultV(odef.kind, el.value);
      } else if (act === 'flt-val' && cnd) {
        if (cnd.op === 'between') cnd.v = [el.value || '', (cnd.v && cnd.v[1]) || ''];
        else if (cnd.op === 'next' || cnd.op === 'last') cnd.v = Math.max(0, parseInt(el.value, 10) || 0);
        else if (el.type === 'number') cnd.v = el.value === '' ? '' : Number(el.value);
        else cnd.v = el.value;
      } else if (act === 'flt-val2' && cnd) {
        cnd.v = [(cnd.v && cnd.v[0]) || '', el.value || ''];
      } else if (act === 'srt-key' || act === 'srt-dirsel') {
        var sl = vv.sorts.map(function (s) { return { k: s.k, d: s.d }; });
        if (sl[fi]) sl[fi][act === 'srt-key' ? 'k' : 'd'] = el.value;
        S.setSorts(vv, sl);
      } else if (act === 'b-group') {
        vv.bGroup = el.value;
        vv.bCollapsed = {};
        if (vv.bSwim === el.value) vv.bSwim = 'none';
      } else if (act === 'b-swim') {
        vv.bSwim = el.value === vv.bGroup ? 'none' : el.value;
      } else if (act === 'cal-colorby') vv.cColorBy = el.value;
      refreshView();
      return;
    }

    // ตัวกรอง
    if (act.indexOf('f-') === 0 && state.route.type === 'project') {
      var v = viewFor(state.route.id);
      if (act === 'f-group') v.group = el.value;
      renderAll();
      refreshOpts();
      tbRepop();
      return;
    }

    /* select ของ Gantt ยิง change ไม่ใช่ click จึงต้องรับที่นี่
     * ถ้าไปพึ่ง switch ของ click จะไม่มีวันถูกเรียก */
    if (state.route.type === 'project' && state.route.view === 'gantt') {
      var gv = viewFor(state.route.id);
      if (act === 'g-colorby')  { gv.gColorBy  = el.value; renderViewBody(); return; }
      if (act === 'g-subtasks') { gv.gSubtasks = el.value; renderViewBody(); return; }
      if (act === 'g-zoom-set') { ganttSetZoom(el.value); return; }
    }

    /* select ในหน้าต่างตั้งค่าโปรเจกต์ ก็ต้องรับที่นี่ด้วยเหตุผลเดียวกัน */
    if (act === 'set-workdays') {
      S.updateProject(el.dataset.id, { workDays: el.value });
      openModal(projectSettingsModal(el.dataset.id, 'scheduling'), true);
      renderViewBody();
      refreshOpts();
      return;
    }

    if (act === 'nf-type') {
      var ftx = S.FIELD_TYPES.filter(function (x) { return x.id === el.value; })[0];
      var wrapx = document.getElementById('nfOptWrap');
      if (wrapx) wrapx.style.display = (ftx && ftx.hasOptions) ? '' : 'none';
      var numx = document.getElementById('nfNumWrap');
      if (numx) numx.hidden = el.value !== 'number' && el.value !== 'formula';
      var fxw = document.getElementById('nfFxWrap'), rfw = document.getElementById('nfRefWrap');
      if (fxw) fxw.hidden = el.value !== 'formula';
      if (rfw) rfw.hidden = el.value !== 'ref';
      var idx2 = document.getElementById('nfIdWrap');
      if (idx2) idx2.hidden = el.value !== 'id';
      var libx = document.getElementById('nfLibWrap');
      if (libx) libx.hidden = el.value === 'id' || el.value === 'formula' || el.value === 'ref';
      return;
    }
    if (act === 'nf-kind') {
      var cw = document.getElementById('nfCurWrap'), uw = document.getElementById('nfUnitWrap');
      if (cw) cw.hidden = el.value !== 'currency';
      if (uw) uw.hidden = el.value !== 'unit';
      return;
    }
    if (act === 'sub-sort') {
      state.subView.sort = el.value;
      renderDrawer();
      return;
    }

    // แก้หลายงานพร้อมกัน
    /* Sprint 1A — clearSelUI ไม่ใช่ clearSel: บันทึกวาดจอไปแล้วตอนยังเลือกอยู่ ต้องล้างไฮไลต์บนจอด้วย */
    if (act === 'bulk-assignee' && el.value) {
      var baIds = selectedIds(), baU = el.value;
      /* คืนช่องเป็น "มอบหมายให้…" ทันที — ถ้ากดยกเลิกในหน้าต่างถาม ช่องเดิมค้างที่ชื่อคนนั้น
       * เลือกคนเดิมซ้ำจึงไม่เกิด change อะไรเลย (ยืนยันแล้วแถบวาดใหม่อยู่ดี) */
      el.value = '';
      confirmReveal(baIds, [baU], function () {          // Sprint 1B
        S.bulkUpdate(baIds, { assigneeId: baU });
        clearSelUI();
      });
      return;
    }
    if (act === 'bulk-priority' && el.value) {
      S.bulkUpdate(selectedIds(), { priority: el.value });
      clearSelUI();
      return;
    }

    if (!state.openTaskId) return;
    var id = state.openTaskId;
    var t = S.task(id);
    if (!t) return;

    switch (act) {
      case 'edit-title':
        if (el.value.trim()) S.updateTask(id, { name: el.value.trim() });
        break;
      case 'edit-due': setDates(id, { dueOn: el.value || null }); break;
      case 'edit-duetime': S.updateTask(id, { dueTime: el.value || null }); break;
      case 'edit-starttime': S.updateTask(id, { startTime: el.value || null }); break;
      case 'edit-type':                                                // 3b — รวมชนิดกำหนดเอง
        if (el.value === 'approval' && flagOff('approvals')) break;
        S.setTaskType(id, el.value); break;
      case 'edit-cstatus': S.setTaskStatus(id, el.value); break;
      case 'edit-recur': {
        /* ตั้งรายสัปดาห์ครั้งแรก ให้ติ๊กวันเดียวกับกำหนดส่งไว้ก่อน จะได้เห็นว่าเลือกวันได้ */
        var days0 = (t.recur && t.recur.days) || [];
        if (el.value === 'weekly' && !days0.length) {
          days0 = [new Date((t.dueOn || S.today()) + 'T00:00:00').getDay()];
        }
        var rpatch = {
          recur: el.value ? { freq: el.value, interval: (t.recur && t.recur.interval) || 1,
                              days: el.value === 'weekly' ? days0 : [] } : null
        };
        /* Sprint 1C — ยังไม่มีกำหนดส่ง = ตั้งรอบแรกให้เลย งานจะได้ขึ้นในรายการและปฏิทิน */
        if (rpatch.recur && !t.dueOn) rpatch.dueOn = S.firstRecurDate(rpatch.recur, t.startOn);
        S.updateTask(id, rpatch);
        if (rpatch.dueOn) toast(L('ตั้งกำหนดส่งรอบแรกเป็น {d} ให้แล้ว', { d: R.fmtDate(rpatch.dueOn) }));
        break;
      }
      case 'edit-recur-n': {
        var n = parseInt(el.value, 10);
        if (!n || n < 1) n = 1;
        if (t.recur) S.updateTask(id, { recur: { freq: t.recur.freq, interval: n, days: t.recur.days || [] } });
        break;
      }
      case 'edit-dep-type':
        S.setDependencyType(id, el.dataset.blocker, el.value);
        refreshDepModal();          // ป้ายชนิด (FS/SS…) ข้างตัวเลือกในหน้าต่างลำดับก่อนหลัง
        break;
      case 'edit-field': {
        var val = el.value;
        if (el.type === 'number') val = val === '' ? null : Number(val);
        S.setFieldValue(id, el.dataset.field, val);
        break;
      }
    }
  });

  /* 3b — ช่องพิมพ์ของตัวแก้ฟอร์ม ชนิดงาน เทมเพลตงาน รายงานสถานะ และหน้าส่งฟอร์ม เก็บลงสำเนาในหน้าจอทุกตัวอักษร */
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (el && el.dataset && el.dataset.act) syncDraft3b(el);
  });
  /* แผงงาน — ค้นหาฟิลด์: กรองแถวใน DOM ตรง ๆ ไม่วาดแผงใหม่ (ไม่งั้นช่องพิมพ์เสียโฟกัส) */
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || !el.dataset || el.dataset.act !== 'dw-fq') return;
    state.dwFQ = el.value;
    var q = el.value.trim().toLowerCase();
    $drawer.querySelectorAll('.dw-prow').forEach(function (r) {
      var hit = !q || (r.dataset.name || '').indexOf(q) >= 0;
      r.classList.toggle('dw-fhide', !hit);
      if (q && hit) r.classList.remove('dw-hide');
    });
  });
  /* สมุดโน้ตส่วนตัวบันทึกเองหลังหยุดพิมพ์ครู่หนึ่ง (และตอนออกจากช่องผ่าน change) */
  var noteTimer = null;
  global.addEventListener('beforeunload', function () {
    var n = document.querySelector('.hnote');
    if (n && noteTimer) { clearTimeout(noteTimer); noteTimer = null; S.setNotepad(n.value); }
  });

  document.addEventListener('input', function (e) {
    if (e.target.classList && e.target.classList.contains('dw-title')) autoGrow(e.target);

    if (e.target.classList && e.target.classList.contains('hnote')) {
      var noteEl = e.target;
      clearTimeout(noteTimer);
      noteTimer = setTimeout(function () {
        if (S.isActive()) S.setNotepad(noteEl.isConnected ? noteEl.value : (($view.querySelector('.hnote') || {}).value || ''));
      }, 900);
      return;
    }

    if (e.target.id === 'depSearch' || e.target.id === 'depDone') {
      var box = document.getElementById('depResults');
      var dm = $modal.querySelector('.dep-modal');
      var owner = dm ? dm.dataset.id : state.openTaskId;
      if (box && owner) box.innerHTML = depResults(owner, (document.getElementById('depSearch') || {}).value || '', !!(document.getElementById('depDone') || {}).checked);
      return;
    }
    if (e.target.classList && e.target.classList.contains('dpk-q')) {      // UX ธ.ค. ข้อ 22 — กรองตัวเลือกปลายทาง
      var dq = e.target.value.trim().toLowerCase(), dbox = e.target.closest('.dpk'), dAny = false;
      if (!dbox) return;
      Array.prototype.forEach.call(dbox.querySelectorAll('.dpk-grp'), function (g) {
        var vis = 0;
        Array.prototype.forEach.call(g.querySelectorAll('.dpk-opt'), function (o) {
          var hit = !dq || (o.dataset.s || '').indexOf(dq) >= 0;
          o.hidden = !hit;
          if (hit) vis++;
        });
        g.hidden = !vis;
        if (vis) dAny = true;
      });
      var dNone = dbox.querySelector('.dpk-none[hidden], .dpk-none');
      if (dNone) dNone.hidden = dAny;
      return;
    }
    if (e.target.id === 'pickSearch') {
      var pbox = document.getElementById('pickResults');
      if (pbox) pbox.innerHTML = pickResults(e.target.dataset.id, e.target.dataset.mode, e.target.value);
      return;
    }

    /* ค้นในโปรเจกต์ หน่วงไว้ไม่ให้วาดใหม่ทุกตัวอักษร
     * ใน Gantt คำค้นเป็นการเน้นแถว ไม่ใช่กรองออก เพราะถ้ากรองออกจะเห็นแท่งลอย ๆ
     * ไม่มีบริบทว่างานนั้นอยู่ช่วงไหนของแผน — ganttView จัดการส่วนนั้นเอง */
    /* ค้นแท็กในเมนู วาดเฉพาะรายการข้างใน ไม่ปิดเมนูและไม่เสียโฟกัส */
    if (e.target.id === 'tagQ') {
      var tqv = e.target.value;
      var pop = e.target.closest('.pop');
      if (pop) {
        pop.innerHTML = tagMenu(e.target.dataset.id, tqv);
        var again = document.getElementById('tagQ');
        if (again) { again.focus(); again.setSelectionRange(tqv.length, tqv.length); }
      }
      return;
    }

    if (e.target.id === 'vQ') {
      var gq = e.target.value;
      clearTimeout(gSearchTimer);
      gSearchTimer = setTimeout(function () {
        viewFor(state.route.id).q = gq;
        renderAll();
        var gi2 = document.getElementById('vQ');
        if (gi2) { gi2.focus(); gi2.setSelectionRange(gq.length, gq.length); }
      }, 180);
      return;
    }

    if (e.target.id === 'bdSearch') {
      var bdBox = document.getElementById('bdResults');
      if (bdBox) bdBox.innerHTML = bulkDepResults(e.target.value);
      return;
    }

    if (e.target.id === 'searchInput') {
      var q = e.target.value;
      clearTimeout(searchTimer);
      /* พิมพ์แล้วผลค้นหาเปลี่ยนตาม (หน่วง 200 ms) ทั้งจากหน้าอื่นและในหน้าค้นหาเอง · Enter = ค้นทันทีไม่ต้องรอ (ตัวจัดการคีย์) */
      searchTimer = setTimeout(function () { runSearch(q); }, 200);
    }
  });

  /** ค้นจากช่องค้นหาด้านบน — เรียกจากการพิมพ์ (หน่วงไว้) และ Enter (ทันที) */
  function runSearch(q) {
    clearTimeout(searchTimer);
    searchTimer = null;
    q = String(q || '');
    /* UX ธ.ค. ข้อ 1 — พิมพ์ค้นหาจากหน้าอื่น = เริ่มสะอาด ไม่เอาเงื่อนไขที่ค้างจากครั้งก่อน (เช่นการ์ด "งานเลยกำหนด") มากรองทิ้ง */
    if (state.route.type !== 'search' && q.trim()) state.adv = S.searchAdvNext(state.adv, state.route.type, 'search');
    /* อยู่ในหน้าค้นหาที่มีเงื่อนไขหรือเป็นการค้นหาที่บันทึกไว้ — ลบคำค้นหมดแล้วยังอยู่หน้าเดิม */
    var keep = state.route.type === 'search' && (state.adv.conds.length || state.route.ss);
    if (q.trim() || keep) {
      state.route = { type: 'search', q: q.trim(), ss: state.route.type === 'search' ? state.route.ss : null };
      refreshSearch();
    } else if (state.route.type === 'search') {
      state.route = { type: 'home' };
      renderAll();
      var si = document.getElementById('searchInput');
      if (si) si.focus();
    }
  }

  var searchTimer = null;
  var gSearchTimer = null;

  /* ---------- วางหลายบรรทัดลงช่องเพิ่มงาน ----------
   *
   * คนมักมีรายการงานอยู่แล้วในอีเมล โน้ต หรือ Excel วางทีเดียวได้งานครบทุกบรรทัด
   * ไม่ต้องพิมพ์ทีละงาน ถามยืนยันก่อนเสมอ เพราะวางผิดก้อนทีเดียวได้งานขยะเป็นสิบ
   * ตัดเครื่องหมายหัวข้อ (- * • 1.) ที่ติดมาจากรายการออกให้ด้วย */
  function pasteLines(text) {
    return String(text || '').split(/\r?\n/).map(function (s) {
      return s.replace(/^\s*(?:[-*•▪◦]|\d+[.)]|\[[ xX]?\])\s+/, '').trim();
    }).filter(Boolean);
  }

  document.addEventListener('paste', function (e) {
    var el = e.target;
    if (!el || el.tagName !== 'INPUT') return;
    var ctx = null;
    if (el.classList.contains('sub-new-inp')) ctx = { parentId: el.dataset.id };
    else if (el.classList.contains('inline-add-input')) {
      ctx = el.dataset.mtsec ? { mtSection: el.dataset.mtsec, mtTop: el.dataset.mttop === '1' }
        : { projectId: el.dataset.project, sectionId: el.dataset.section };
    } else if (el.id === 'askInput' && askPasteCtx) ctx = askPasteCtx;
    if (!ctx) return;
    var cd = e.clipboardData || global.clipboardData;
    var lines = pasteLines(cd ? cd.getData('text') : '');
    if (lines.length < 2) return;
    e.preventDefault();
    if (!S.can('write', ctx.parentId || null)) { denyToast(); return; }
    var preview = lines.slice(0, 5).join(' · ') + (lines.length > 5 ? ' · …' : '');
    var back = el.id === 'askInput' ? null : pasteBack(el);
    askConfirm(L('สร้าง {n} งานจากข้อความที่วาง?', { n: lines.length }), preview, function () {
      /* วางในงานของฉัน = งานส่วนตัวมอบให้ตัวเองทั้งชุด ลงเซกชันที่พิมพ์อยู่ */
      var made = ctx.mtSection
        ? S.mtCreateTasks(lines, ctx.mtSection, ctx.extra, ctx.mtTop ? { top: true } : null)
        : S.createTasks(lines, ctx.projectId || null, ctx.sectionId || null, ctx.parentId || null);
      toast(L('สร้าง {n} งานแล้ว', { n: made.length }), L('ย้อนกลับ'), 'undo');
    }, { ok: L('สร้าง {n} งาน', { n: lines.length }), safe: true });
    if (back && $mdBack.classList.contains('open')) modalOpener = { back: back };
  });
  /** ช่องเพิ่มงาน/งานย่อยในแถวหายไปตอนหน้าต่างถามเปิด (ออกจากช่อง = ปิดช่อง) — ตกลงหรือ Esc แล้วโฟกัสกลับปุ่ม "เพิ่มงาน"
   *  ของเซกชันนั้น (งานย่อย: ปุ่ม "+ เพิ่มงานย่อย" · ช่องเพิ่มใต้แถว: ชื่องานของแถวที่ชี้อยู่) ไม่ค้างที่ body */
  function pasteBack(el) {
    var sub = el.classList.contains('sub-new-inp') ? el.dataset.id : null;
    var mt = el.dataset.mtsec, sec = el.dataset.section;
    return function () {
      var b = sub ? $drawer.querySelector('[data-act="sub-add-row"][data-id="' + cssEsc(sub) + '"]')
        : mt ? $view.querySelector('[data-act="mt-add"][data-section="' + cssEsc(mt) + '"]')
        : sec ? $view.querySelector('[data-act="inline-add"][data-section="' + cssEsc(sec) + '"]') : null;
      if (!b && !sub && state.cursor) b = $view.querySelector('.tr[data-id="' + cssEsc(state.cursor) + '"] .nm-btn');
      return !!b && global.A11y.restore({ el: b });
    };
  }

  /* Add tab — คลิกขวาที่แท็บ = เมนูแท็บ · ลากแท็บสลับลำดับ (เก็บที่ project.tabOrder) */
  (function () {
    var dragKey = null;
    var tabOf = function (t) { return t && t.closest ? t.closest('.tb-tabs .tb-tab[data-key]') : null; };
    var clearMarks = function () {
      Array.prototype.forEach.call(document.querySelectorAll('.tb-tab.tb-drop-l, .tb-tab.tb-drop-r, .tb-tab.tb-dragging'),
        function (x) { x.classList.remove('tb-drop-l', 'tb-drop-r', 'tb-dragging'); });
    };
    /* ธ.ค. 2026 — คลิกขวาที่งานในรายการ/บอร์ด = เมนูงาน (แบบ Asana) · คลิกขวาในช่องพิมพ์/ลิงก์ ยังเป็นเมนูของเบราว์เซอร์ */
    document.addEventListener('contextmenu', function (e) {
      var tg = e.target;
      if (!tg || !tg.closest || state.route.type !== 'project' || tg.closest('input, textarea, a[href], [contenteditable="true"]')) return;
      var row = tg.closest('#view .tr[data-id][data-act="open-task"], #view .card[data-id][data-act="open-task"], ' +
        '#view .g-lrow.g-task[data-id][data-act="open-task"], #view .g-bar[data-id], #view .g-ms[data-id]');
      if (!row || !S.task(row.dataset.id)) return;
      e.preventDefault();
      closePops();
      setCursor(row.dataset.id);
      openTaskMenu(row.querySelector('.nm, .g-nm') || row, row.dataset.id);
    });
    /* ธ.ค. 2026 — แกนต์: กรอบประตามเมาส์ในแถวงานที่ยังไม่มีวัน ตรงกับวันที่จะได้ถ้าคลิก */
    document.addEventListener('mousemove', function (e) {
      var gs = e.target;
      if (!gs || !gs.classList || !gs.classList.contains('g-sched')) return;
      var gsc = gs.closest('.gantt-scroll'), gsr = gs.closest('.g-rows');
      if (!gsc || !gsr) return;
      var gw = parseFloat(gsc.dataset.w) || 6;
      gs.style.setProperty('--gx', Math.floor((e.clientX - gsr.getBoundingClientRect().left) / gw) * gw + 'px');
    });
    document.addEventListener('contextmenu', function (e) {
      var t = tabOf(e.target);
      if (!t || !t.closest('.tb-edit') || state.route.type !== 'project') return;
      e.preventDefault();
      closePops();
      openPop(t, tabMenu(state.route.id, t.dataset.key));
    });
    /* ดักตั้งแต่ capture: ปุ่มแท็บบางแบบมี data-id ซึ่งตัวลากงานจะเข้าใจผิดว่าเป็นงาน */
    document.addEventListener('dragstart', function (e) {
      var t = tabOf(e.target);
      if (!t || !t.getAttribute('draggable')) return;
      e.stopPropagation();
      dragKey = t.dataset.key;
      t.classList.add('tb-dragging');
      try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragKey); } catch (x) { /* ignore */ }
    }, true);
    document.addEventListener('dragover', function (e) {
      if (!dragKey) return;
      var t = tabOf(e.target);
      if (!t) { if (e.target.closest && e.target.closest('.tb-tabs')) e.preventDefault(); return; }
      e.preventDefault();
      var r = t.getBoundingClientRect(), left = e.clientX < r.left + r.width / 2;
      clearMarks();
      var d = document.querySelector('.tb-tab[data-key="' + dragKey + '"]');
      if (d) d.classList.add('tb-dragging');
      t.classList.add(left ? 'tb-drop-l' : 'tb-drop-r');
    });
    document.addEventListener('drop', function (e) {
      if (!dragKey) return;
      var key = dragKey, t = tabOf(e.target);
      dragKey = null;
      var inRow = e.target.closest && e.target.closest('.tb-tabs');
      clearMarks();
      if (!inRow) return;
      e.preventDefault();
      var before = null;
      if (t) {
        var r = t.getBoundingClientRect();
        if (e.clientX < r.left + r.width / 2) before = t.dataset.key;
        else { var nx = t.nextElementSibling; before = nx && nx.dataset && nx.dataset.key ? nx.dataset.key : null; }
      }
      if (S.reorderTab(state.route.id, key, before)) toast(L('ย้ายแท็บแล้ว'), L('ย้อนกลับ'), 'undo');
    });
    document.addEventListener('dragend', function () { dragKey = null; clearMarks(); });
  })();

  /* ลากจัดลำดับงานย่อยในแผงงาน (เฉพาะเรียงแบบ "ลำดับเดิม") */
  (function () {
    var dragSub = null;
    document.addEventListener('dragstart', function (e) {
      var r = e.target.closest && e.target.closest('.sub-row[data-subid]');
      if (!r) return;
      dragSub = r.dataset.subid; r.classList.add('dragging');
      try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragSub); } catch (x) { /* ignore */ }
    });
    document.addEventListener('dragover', function (e) {
      if (!dragSub) return;
      var r = e.target.closest && e.target.closest('.sub-row[data-subid]');
      if (r) { e.preventDefault(); r.classList.toggle('drop-above', e.offsetY < r.offsetHeight / 2); r.classList.toggle('drop-below', e.offsetY >= r.offsetHeight / 2); }
    });
    document.addEventListener('dragleave', function (e) {
      var r = e.target.closest && e.target.closest('.sub-row[data-subid]');
      if (r) r.classList.remove('drop-above', 'drop-below');
    });
    document.addEventListener('drop', function (e) {
      if (!dragSub) return;
      var r = e.target.closest && e.target.closest('.sub-row[data-subid]');
      if (!r) return;
      e.preventDefault();
      var above = e.offsetY < r.offsetHeight / 2, before = r.dataset.subid;
      if (!above) { var nx = r.nextElementSibling; before = nx && nx.dataset && nx.dataset.subid ? nx.dataset.subid : null; }
      var mv = dragSub; dragSub = null;
      if (S.reorderSubtask(mv, before)) toast(L('จัดลำดับงานย่อยแล้ว'), L('ย้อนกลับ'), 'undo');
      renderAll();
    });
    document.addEventListener('dragend', function () {
      dragSub = null;
      Array.prototype.forEach.call(document.querySelectorAll('.sub-row.dragging, .sub-row.drop-above, .sub-row.drop-below'),
        function (x) { x.classList.remove('dragging', 'drop-above', 'drop-below'); });
    });
  })();

  /* ---------- keyboard ---------- */

  /* คีย์ลัด Tab+ปุ่ม แบบ Asana — Tab ย้ายโฟกัสตามปกติเสมอ (WCAG 2.1.1) ดู A11y.chord */
  var chord = global.A11y.chord();
  /* ปุ่มที่ใช้เป็นคอร์ดได้ (ตรงกับรายการใน shortcutsModal) — ปุ่มอื่นระหว่างกด Tab ค้าง ไม่ใช่คอร์ด */
  var CHORD_KEYS = 'h o enter delete backspace d a t p s f j l k r y z i q n m c x'.split(' ');

  function focusSearch() {
    /* หน้าต่างเปิดอยู่ = ด้านหลังเป็น aria-hidden (ไม่ใส่ inert ที่ .app แล้ว) ห้ามย้ายโฟกัสไปช่องค้นหาด้านหลัง */
    if ($mdBack.classList.contains('open')) return;
    var si = document.getElementById('searchInput');
    if (si) si.focus();
  }



  /* จัดการองค์กร — ค้นหาสมาชิก (ชื่อ/อีเมล) หน่วงไว้ไม่ให้วาดใหม่ทุกตัวอักษร คงโฟกัสไว้ */
  var admQTimer = null;
  document.addEventListener('input', function (e) {
    if (!e.target || e.target.id !== 'admQ') return;
    var v = e.target.value;
    clearTimeout(admQTimer);
    admQTimer = setTimeout(function () {
      state.adminUi.q = v;
      renderViewBody();
      var box = document.getElementById('admQ');
      if (box) { box.focus(); box.setSelectionRange(v.length, v.length); }
    }, 200);
  });
  /* ค้นหาในบันทึกการทำงาน หน่วงไว้ไม่ให้วาดใหม่ทุกตัวอักษร */
  var auditQTimer = null;
  document.addEventListener('input', function (e) {
    if (!e.target || e.target.id !== 'auditQ') return;
    var v = e.target.value;
    clearTimeout(auditQTimer);
    auditQTimer = setTimeout(function () {
      state.auditFilter.q = v;
      renderAll();
      var box = document.getElementById('auditQ');
      if (box) { box.focus(); box.setSelectionRange(v.length, v.length); }
    }, 250);
  });
  /* ค้นหารายชื่อพนักงานแบบพิมพ์ไปหาไป หน่วงไว้กันยิงทุกตัวอักษร */
  var peopleTimer = null;
  var peopleSeq = 0;
  document.addEventListener('input', function (e) {
    if (!e.target || e.target.id !== 'uSearch') return;
    var q = e.target.value;
    clearTimeout(peopleTimer);
    if (q.trim().length < 2) { renderPeople([], ''); return; }
    renderPeople([], L('กำลังค้นหา…'));
    var seq = ++peopleSeq;
    peopleTimer = setTimeout(function () {
      global.OrbitCloud.searchPeople(q).then(function (list) {
        if (seq !== peopleSeq) return;          // มีการพิมพ์ต่อแล้ว ผลนี้เก่าไปแล้ว
        renderPeople(list);
      }, function (err) {
        if (seq !== peopleSeq) return;
        renderPeople([], err && err.status === 403
          ? L('บัญชีนี้ไม่มีสิทธิ์อ่านรายชื่อพนักงาน')
          : L('ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง'));
      });
    }, 300);
  });
  document.addEventListener('keyup', function (e) {
    if (e.key === 'Tab') chord.up();
  });
  global.addEventListener('blur', function () { chord.up(); });
  /* ลูกศร/Home/End ในแถบแท็บ (role=tablist) ที่ไม่ได้จัดการเอง — เช่นแท็บจัดการองค์กร */
  document.addEventListener('keydown', function (e) {
    if (!e.defaultPrevented && !global.A11y.tabKey(e)) global.A11y.toolbarKey(e);
  });

document.addEventListener('click', function (e) { global.__depClick = { x: e.clientX, y: e.clientY }; }, true);
  document.addEventListener('keydown', function (e) {
    /* ตัวแก้ไขแบบเห็นภาพเป็น div ไม่ใช่ช่องกรอก ต้องนับเป็น "กำลังพิมพ์" ด้วย
     * ไม่งั้น Ctrl+Z, / และ Tab+ปุ่ม จะถูกแอปแย่งไปขณะพิมพ์รายละเอียด */
    var typing = ['INPUT', 'TEXTAREA', 'SELECT'].indexOf(e.target.tagName) >= 0 ||
      !!e.target.isContentEditable;

    /* Deps — เส้นลำดับที่เลือกอยู่: Backspace/Delete ลบ, Esc เลิกเลือก */
    if (R.depSel && !typing) {
      if (e.key === 'Backspace' || e.key === 'Delete') {
        var dsel = R.depSel;
        e.preventDefault();
        closePops(); R.depSel = null;
        if (S.task(dsel.id) && S.can('write', dsel.id)) {
          S.removeDependency(dsel.id, dsel.blocker);
          toast(L('ลบลำดับแล้ว'), L('ย้อนกลับ'), 'undo');
        }
        return;
      }
      if (e.key === 'Escape') {
        closePops(); R.depSel = null; renderViewBody();
        return;
      }
    }

    /* เพิ่มงานย่อยด้วยการกด Enter แล้วช่องยังโฟกัสอยู่
     * พิมพ์รายการยาว ๆ ต่อได้รวดเดียวโดยไม่ต้องกดปุ่มใหม่ทุกครั้ง */
    /* กด Enter ในช่องของหน้าต่างถาม เท่ากับกดปุ่มตกลง */
    if (e.key === 'Enter' && e.target.id === 'askInput') {
      e.preventDefault();
      var okBtn = document.querySelector('[data-act="ask-ok"]');
      if (okBtn) okBtn.click();
      return;
    }
    /* ช่องค้นหาด้านบน: Enter = ค้นทันที (ปกติผลเปลี่ยนตามที่พิมพ์อยู่แล้ว หลังหยุดพิมพ์ 200 ms) */
    if (e.key === 'Enter' && e.target.id === 'searchInput' && !e.isComposing) {
      e.preventDefault();
      runSearch(e.target.value);
      return;
    }

    /* Sprint 1A — Enter ในช่องค้น/สร้างแท็ก: ตรงกับแท็กที่มีเป๊ะก็ใช้อันนั้น ไม่งั้นเอาตัวเลือกแรกในรายการ
     * (ไม่มีแท็กที่ใกล้เคียงเลย ตัวเลือกแรกคือ "สร้างแท็ก …") เดิมกด Enter แล้วไม่เกิดอะไร */
    if (e.key === 'Enter' && e.target.id === 'tagQ') {
      e.preventDefault();
      var tq = e.target.value.trim().toLowerCase();
      var tpop = e.target.closest('.pop');
      if (!tq || !tpop) return;
      var tbtns = Array.prototype.slice.call(tpop.querySelectorAll('[data-act="pick-tag"]'));
      var tpick = tbtns.filter(function (b) {
        return b.querySelector('.chip') && (b.dataset.tag || '').toLowerCase() === tq;   // .chip = แท็กที่มีอยู่แล้ว
      })[0] || tbtns[0];
      if (tpick) tpick.click();
      return;
    }

    if (e.key === 'Escape') {
      /* เมนูลอยที่เปิดจากในหน้าต่างอยู่บนหน้าต่าง (openModal ปิดเมนูเก่าหมดแล้ว) — Esc ปิดเมนูก่อน ไม่ปิดทั้งหน้าต่างทิ้งเมนูค้าง */
      if ($mdBack.classList.contains('open') && document.querySelector('.pop')) { closePops(); return; }
      if ($mdBack.classList.contains('open') && abEsc()) return;      // ธ.ค. 2026 — ตัวสร้างอัตโนมัติ: เมนู → แผงขวา → หน้าต่าง
      if ($mdBack.classList.contains('open')) { if (!psGuardClose()) closeModal(); return; }     // Sprint 1C
      if (document.querySelector('.pop')) { closePops(); return; }
      if (optOpen()) { closeOpts(); return; }
      if (document.getElementById('sidebar').classList.contains('open')) { closeSidebar(); return; }
      if (selCount()) { clearSelUI(); return; }
      if (state.openTaskId) closeDrawer();
      return;
    }

    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      var box = e.target.closest && e.target.closest('.rte-compose');
      var mbox = !box && e.target.closest && e.target.closest('.rte-msg');
      if (box) {
        e.preventDefault();
        submitComposer(box);
      } else if (mbox) {
        /* Sprint 1A — ช่องเขียนประกาศ/ตอบประกาศ ก็ส่งด้วย Ctrl+Enter ได้เหมือนช่องความเห็น */
        e.preventDefault();
        var mhost = mbox.closest('.msg-new, .msg-replybox');
        var mbtn = mhost && mhost.querySelector('[data-act="post-message"], [data-act="msg-reply"]');
        if (mbtn) mbtn.click();
      } else if (e.target.dataset && e.target.dataset.save === 'notes') {
        e.preventDefault();
        e.target.blur();          // Ctrl+Enter ในรายละเอียด = บันทึกแล้วออกจากช่อง
      } else if (!typing && !$mdBack.classList.contains('open') && focusTaskId()) {
        /* Sprint 1A — Ctrl+Enter นอกช่องพิมพ์ไม่ทำเครื่องหมายเสร็จอีกแล้ว
         * ผู้ทดสอบตั้งใจส่งความเห็นแต่ช่องไม่ได้โฟกัสอยู่ กดแล้วงาน (ที่รออนุมัติ) กลายเป็นเสร็จโดยไม่รู้ตัว
         * ทำเครื่องหมายเสร็จย้ายไป Tab+Y — ตรงนี้แค่บอกว่าต้องทำยังไง */
        e.preventDefault();
        toast(state.openTaskId ? L('คลิกช่องความเห็นก่อน แล้วกด Ctrl+Enter เพื่อส่ง · ทำเครื่องหมายว่าเสร็จใช้ Tab+Y')
                               : L('ทำเครื่องหมายว่าเสร็จใช้ Tab+Y'));
      }
      return;
    }

    /* แป้นภาษาไทย: ดูตำแหน่งปุ่ม (e.code) ไม่ใช่ตัวอักษรที่ได้ — Ctrl+Z / Ctrl+/ ด้วย */
    var kc = keyOf(e);
    if (e.ctrlKey && ((kc === 'z' && e.shiftKey) || kc === 'y') && !typing) {     // QA-A — ทำซ้ำ
      e.preventDefault();
      if (!S.can('write')) { denyToast(); return; }
      doRedo();
      return;
    }
    if (e.ctrlKey && kc === 'z' && !typing) {
      e.preventDefault();
      if (!S.can('write')) { denyToast(); return; }
      doUndo();
      return;
    }
    if (e.ctrlKey && (e.key === '/' || kc === '/')) {
      e.preventDefault();
      openModal(shortcutsModal(), true);
      return;
    }
    /* Sprint 1A — "?" (Shift+/) เปิดหน้าคีย์ลัดเหมือนแอปทั่วไป เฉพาะตอนไม่ได้พิมพ์อยู่
     * ดูตำแหน่งปุ่มด้วย แป้นไทย Shift+/ ไม่ได้ตัว "?" */
    if ((e.key === '?' || (kc === '/' && e.shiftKey)) && !typing && !e.ctrlKey && !e.metaKey && !e.altKey &&
        !chord.held() && !$mdBack.classList.contains('open')) {
      e.preventDefault();
      openModal(shortcutsModal(), true);
      return;
    }

    /* 2b — คีย์ลัดของมุมมองรายการ ใช้กับแถวที่ถูกชี้ (คลิกหรือเลือกล่าสุด)
     *   Enter / Shift+Enter       เพิ่มงานใต้ / เหนือแถวนั้น
     *   Ctrl+↑ / Ctrl+↓           เลื่อนงานขึ้นลงในคอลัมน์
     *   Ctrl+Shift+↑ / ↓          ย้ายงานไปคอลัมน์ก่อนหน้า / ถัดไป */
    var inList = state.route.type === 'project' && state.route.view === 'list' && !typing &&
      state.cursor && !$mdBack.classList.contains('open') && !chord.held() && !e.defaultPrevented &&
      !document.querySelector('.pop');     // Enter ในตัวเลือกวันที่/เมนูลอย ไม่ใช่ "เพิ่มงานใต้แถว"
    if (inList && e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey &&
        ['BUTTON', 'A'].indexOf(e.target.tagName) < 0) {
      if (!S.can('write') || !S.canInProject(state.route.id, 'edit')) { denyToast(); return; }
      if (addNear(state.cursor, e.shiftKey)) { e.preventDefault(); return; }
    }
    if (inList && (e.ctrlKey || e.metaKey) && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      if (!S.can('write', state.cursor)) { denyToast(); return; }
      moveCursorTask(e.key === 'ArrowUp' ? -1 : 1, e.shiftKey);
      return;
    }

    /* Tab + ปุ่ม แบบ Asana — ห้ามกัน Tab เอง (เดิม preventDefault ทุกครั้ง Tab จึงไม่เคยย้ายโฟกัส · WCAG 2.1.1)
     * จำแค่ว่ากด Tab ค้างจากที่ที่ไม่ได้พิมพ์ ถ้าปุ่มคอร์ดมาระหว่างนั้น: กันปุ่มนั้น คืนโฟกัสที่เดิม แล้วทำคำสั่ง */
    if (e.key === 'Tab') {
      chord.down(!typing && !!S.pref('shortcuts') && !$mdBack.classList.contains('open') &&
        !e.ctrlKey && !e.altKey && !e.metaKey, document.activeElement);
      return;
    }
    if (chord.held() && CHORD_KEYS.indexOf(kc) >= 0) {
      e.preventDefault();                    // ปุ่มที่สองไม่พิมพ์ลงช่องที่ Tab เพิ่งพาโฟกัสไป
      var cFrom = chord.origin(), cNow = document.activeElement;
      if (cFrom && cFrom !== document.body && cFrom.isConnected) {
        if (cFrom !== cNow) { try { cFrom.focus({ preventScroll: true }); } catch (er) { cFrom.focus(); } }
      } else if (cNow && cNow !== document.body && cNow.blur) cNow.blur();
      var k = kc;
      var handled = true;
      var ft = focusTaskId();
      if (k === 'h') { state.route = { type: 'home' }; clearSel(); renderAll(); }
      /* 2c — คีย์ลัดของงาน ใช้กับงานที่เปิดอยู่ ไม่มีก็แถวที่ถูกชี้/เลือกไว้ */
      else if (k === 'o') { toggleSidebarCollapse(); }
      else if (k === 'enter') {
        if (ft) openTask(ft); else toast(L('เลือกงานก่อน (คลิกแถว หรือใช้ลูกศรขึ้นลง)'));
      } else if ((k === 'delete' || k === 'backspace') && ft) {
        if (!S.can('write', ft)) { denyToast(); return; }
        var dT = S.task(ft);
        askConfirm(L('ลบงาน “{t}”?', { t: dT.name }), '', function () {
          if (state.openTaskId === ft) state.openTaskId = null;
          S.deleteTask(ft);
          delete state.sel[ft];
          if (state.cursor === ft) state.cursor = null;
          renderAll();
          toast(L('ย้ายไปถังขยะแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('ลบ') });
      } else if (k === 'd' && !e.shiftKey) {
        withDrawer(function () {
          var dd = $drawer.querySelector('[data-act="edit-due"]');
          if (!dd) return;
          dd.focus();
          try { if (dd.showPicker) dd.showPicker(); } catch (er) { /* บางเบราว์เซอร์ไม่ให้เปิดเอง */ }
        });
      } else if (k === 'a' && !e.shiftKey) {
        withDrawer(function (id) {
          if (!S.can('write', id)) { denyToast(); return; }
          var pa = $drawer.querySelector('[data-act="pick-assignee"]');
          if (pa) pa.click();
        });
      } else if (k === 't') {
        withDrawer(function (id) {
          if (!S.can('comment', id)) { denyToast(); return; }
          var at = $drawer.querySelector('[data-act="add-tag"]');
          if (at) at.click();
        });
      } else if (k === 'p' && ft) {
        if (!S.can('write', ft)) { denyToast(); return; }
        if (S.isPrivate(ft) && !S.task(ft).parentId) openModal(makePublicModal(ft));
        else openModal(addHomeModal(ft));
      } else if (k === 's' && !e.shiftKey) {
        withDrawer(function (id) {
          if (!S.can('write', id)) { denyToast(); return; }
          var sa = $drawer.querySelector('[data-act="sub-add-row"]');
          if (sa) { sa.scrollIntoView({ block: 'center' }); sa.click(); }
        });
      } else if (k === 'f' && !e.shiftKey) {
        withDrawer(function (id) {
          if (!S.can('comment', id)) { denyToast(); return; }
          openCollabPop(id, true);          // ผู้ร่วมงานบนหัวแผง (ส่วนผู้ติดตามในเนื้อแผงเอาออกแล้ว)
        });
      } else if ((k === 'j' || k === 'l') && ft) {
        if (!S.can('comment', ft)) { denyToast(); return; }
        var jt = S.task(ft), meId = S.db.currentUserId;
        var isF = jt.followers.indexOf(meId) >= 0;
        if ((k === 'j') !== isF) S.toggleFollower(ft, meId);
        toast(k === 'j' ? L('ติดตามงานนี้แล้ว') : L('เลิกติดตามงานนี้แล้ว'));
      } else if (k === 'k' && ft && feat('taskExtras')) {
        if (!S.can('comment', ft)) { denyToast(); return; }
        S.toggleLike(ft);
        toast(S.task(ft).likes.indexOf(S.db.currentUserId) >= 0 ? L('ถูกใจแล้ว') : L('เลิกถูกใจแล้ว'));
      } else if (k === 'r') {
        withDrawer(function (id) {
          if (!S.can('write', id)) { denyToast(); return; }
          var rn = $drawer.querySelector('.rte[data-save="notes"]');
          if (rn) { rn.scrollIntoView({ block: 'center' }); global.RichText.focusEnd(rn); }
        });
      }
      else if (k === 'y') {
        /* Sprint 1A — Tab+Y ทำเครื่องหมายว่าเสร็จ/เปิดใหม่ (แทน Ctrl+Enter นอกช่องพิมพ์ ที่ชนกับการส่งความเห็น) */
        if (!ft) toast(L('เลือกงานก่อน (คลิกแถว หรือใช้ลูกศรขึ้นลง)'));
        else if (!S.can('write', ft)) { denyToast(); return; }
        else toggleDone(ft);
      }
      else if (k === 'z') { state.route = { type: 'mytasks' }; clearSel(); renderAll(); }
      else if (k === 'i') { state.route = { type: 'inbox' }; clearSel(); renderAll(); }
      else if (k === 'q' && state.route.type === 'project') {
        var qp2 = S.project(state.route.id);
        if (!S.canCreateTask(qp2 && qp2.id)) { denyToast(); return; }     // Sprint 1B — สิทธิ์ของโปรเจกต์ด้วย
        askText(L('ชื่องานใหม่'), '', function (v) {
          var qt2 = v ? S.createTask({ name: v }, qp2.id, qp2.sections[0].id) : null;
          if (qt2) openTask(qt2.id);
        }, { ok: L('เพิ่มงาน'), pasteCtx: { projectId: qp2.id, sectionId: qp2.sections[0].id } });
      } else if (k === 'q' && state.route.type === 'mytasks') {
        /* Tab+Q ในงานของฉัน = งานส่วนตัวใหม่ ลง "เพิ่งได้รับมอบหมาย" */
        if (!S.can('write')) { denyToast(); return; }
        askText(L('ชื่องานใหม่'), '', function (v) {
          var mq = v ? S.mtCreateTasks([v], S.MT_RECENT) : [];
          if (mq[0]) openTask(mq[0].id);
        }, { ok: L('เพิ่มงาน'), pasteCtx: { mtSection: S.MT_RECENT } });
      } else if (k === 'n' && state.route.type === 'project') {
        /* Tab+N = เพิ่มคอลัมน์ (เซกชัน) ใหม่ในโปรเจกต์ */
        if (!S.can('structure') || !S.canInProject(state.route.id, 'edit')) { denyToast(); return; }
        var nPid = state.route.id;
        askText(L('ชื่อเซกชันใหม่'), '', function (v) { if (v) S.addSection(nPid, v); });
      } else if (k === 'm' && state.openTaskId) {
        if (!S.can('write', state.openTaskId)) { denyToast(); return; }
        S.updateTask(state.openTaskId, { assigneeId: S.db.currentUserId });
        toast(L('มอบหมายให้ตัวเองแล้ว'));
      } else if (k === 'f' && e.shiftKey && state.openTaskId) {
        /* Shift+Tab+F = สร้างงานติดตามผลของงานที่เปิดอยู่ แบบเดียวกับ Asana */
        if (!S.can('write')) { denyToast(); return; }
        openModal(followUpModal(state.openTaskId));
      } else if (k === 'c' && state.openTaskId) {
        global.RichText.focusEnd(document.getElementById('commentInput'));
      } else if (k === 'x' && state.openTaskId) {
        /* Asana ใช้ Tab+X ขยายงานเต็มจอ — เปิดงานอยู่ก็ทำแบบนั้น ไม่ได้เปิดงานค่อยสลับธีม */
        state.dwWide = !state.dwWide;
        renderDrawer();
      } else if (k === 'x') {
        /* ธีมเป็นค่าของแต่ละคน (prefs) เดิมเขียนลง db.settings ซึ่งถูกย้ายออกไปแล้ว
         * กดแล้วจึงไม่มีอะไรเปลี่ยน ทั้งที่ขึ้นข้อความว่าสลับแล้ว */
        var curT = S.pref('theme') || 'auto';
        if (curT === 'auto') {
          curT = global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        }
        S.setPref('theme', curT === 'dark' ? 'light' : 'dark');
        applyTheme();
        toast(L('สลับธีมแล้ว'));
      } else { handled = false; }
      if (handled) { e.preventDefault(); chord.take(); return; }
    }

    if ((e.key === '/' || (kc === '/' && !e.shiftKey)) && !typing && !e.ctrlKey && !e.metaKey &&
        !$mdBack.classList.contains('open')) {
      focusSearch(); e.preventDefault(); return;
    }

    var noMod = !e.ctrlKey && !e.metaKey && !e.altKey && !chord.held();
    var modalOpen = $mdBack.classList.contains('open') || !!document.querySelector('.pop');

    /* 2c — กล่องแจ้งเตือน J/K เลื่อน F บุ๊กมาร์ก I เก็บ U อ่านแล้ว/ยังไม่อ่าน (แป้นไทยใช้ได้ผ่าน e.code) */
    if (state.route.type === 'inbox' && !typing && noMod && !modalOpen && !e.shiftKey &&
        ['j', 'k', 'f', 'i', 'u'].indexOf(kc) >= 0) {
      if (inboxKey(kc)) { e.preventDefault(); return; }
    }
    if (state.route.type === 'inbox' && !typing && noMod && !modalOpen && e.key === 'Enter' && state.inbox.cur) {
      if (inboxKey('enter')) { e.preventDefault(); return; }
    }

    /* 2c — ↑/↓ เปลี่ยนงานที่เลือก (แผงงานเปิดอยู่ก็เปิดงานถัดไปตาม) */
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !typing && noMod && !e.shiftKey && !modalOpen &&
        state.route.type !== 'inbox') {
      if (moveSelection(e.key === 'ArrowUp' ? -1 : 1)) { e.preventDefault(); return; }
    }

    if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && selCount()) {
      e.preventDefault();
      var ids2 = selectedIds();
      /* ทุกงานที่เลือกต้องแก้ได้ (เดิมตรวจแค่บทบาท กด Delete ลบงานในโปรเจกต์ที่แสดงความเห็นได้อย่างเดียวได้) */
      if (!ids2.every(function (x) { return S.can('write', x); })) { denyToast(); return; }
      askConfirm(L('ลบ {n} งาน?', { n: ids2.length }), '', function () {
        S.deleteTasks(ids2);
        clearSel();
        renderAll();
        toast(L('ย้ายไปถังขยะแล้ว'), L('ย้อนกลับ'), 'undo');
      }, { ok: L('ลบ') });
    }
  });

  /* ---------- ลากแท่งบนไทม์ไลน์ ----------
   * ใช้ mouse event ตรง ๆ ไม่ใช้ HTML5 drag-and-drop เพราะอันนั้นถูกใช้กับการ์ดอยู่แล้ว
   * และเราต้องการ preview ที่ขยับตามเมาส์แบบทันที
   */

  var tlDrag = null;

  function tipEl() {
    var tip = document.getElementById('tlTip');
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'tlTip';
      tip.className = 'tl-tip';
      document.body.appendChild(tip);
    }
    return tip;
  }
  function hideTip() {
    var t = document.getElementById('tlTip');
    if (t) t.parentNode.removeChild(t);
  }

  /** วันเริ่ม/วันครบกำหนดที่จะได้ ถ้าปล่อยเมาส์ที่ระยะ d วัน
   * ใช้ที่เดียวทั้งตอนวาดตัวอย่างและตอนบันทึก ตัวอย่างจึงตรงกับผลจริงเสมอ
   * ลากขอบซ้ายเลยวันครบกำหนด = หยุดที่วันครบกำหนด (ขวาก็กลับกัน) */
  function dragDates(drag, d) {
    var s = drag.startOn, u = drag.dueOn;
    if (drag.role === 'move') {
      if (s) s = S.addDays(s, d);
      if (u) u = S.addDays(u, d);
    } else if (drag.role === 'start') {
      s = S.addDays(s || u, d);
      if (u && s > u) s = u;
    } else {
      u = S.addDays(u || s, d);
      if (s && u < s) u = s;
    }
    return { s: s, u: u };
  }

  /** วันที่ที่จะได้ ถ้าปล่อยเมาส์ตอนนี้ */
  function previewDates(d) {
    var r = dragDates(tlDrag, d), s = r.s, u = r.u;
    if (tlDrag.milestone) return R.fmtDate(u);
    return (s ? R.fmtDate(s) + ' → ' : '') + R.fmtDate(u);
  }

  var colDrag = null;   // สถานะระหว่างลากปรับความกว้างคอลัมน์

  var MIN_COL = 90;
  var MIN_GNAME = 120;   // ช่องชื่องานของแกนต์แคบสุด (ชื่อยาวถูกตัดด้วยจุดไข่ปลา)
  var MIN_GCOL = 60;     // คอลัมน์อื่นของแกนต์ (กำหนดส่ง ระยะเวลา ฯลฯ) แคบสุด

  /** อ่าน template ปัจจุบันออกมาเป็นตัวเลข px ทีละคอลัมน์ */
  function colSizes(tbl) {
    return getComputedStyle(tbl.querySelector('.tbl-head'))
      .gridTemplateColumns.split(' ').map(parseFloat);
  }

  var gLink = null;   // สถานะระหว่างลากเส้นสร้างลำดับก่อนหลัง

  document.addEventListener('mousedown', function (e) {
    if (e.button !== 0 || !e.target.closest) return;

    // ลากขอบหัวคอลัมน์เพื่อปรับความกว้าง (ใช้ได้ทั้งเมาส์และนิ้ว)
    var grip = e.target.closest('.col-resize, .g-left-grip');
    if (grip) {
      var pane = grip.closest('.g-left');
      if (pane) {
        e.preventDefault();
        e.stopPropagation();
        /* แกนต์ฝั่งซ้าย: เส้นแบ่งตารางกับผัง และเส้นขอบหัว "ชื่องาน" = ขยายช่องชื่อ (ตารางกว้างขึ้นเท่ากัน)
         * เส้นขอบหัวคอลัมน์อื่น (data-gcol = ลำดับคอลัมน์หลังชื่องาน) = ขยายเฉพาะคอลัมน์นั้น ตารางกว้างขึ้นเท่ากัน */
        var gcell = grip.dataset.gcol != null ? grip.parentNode : null;
        var paneW = pane.getBoundingClientRect().width;
        colDrag = {
          pane: pane, key: grip.dataset.col || 'gLeft',
          extra: parseInt(grip.dataset.extra, 10) || 0,   // คอลัมน์อื่นกว้างรวมเท่าไร
          startX: e.clientX,
          paneW0: paneW,
          w0: gcell ? gcell.getBoundingClientRect().width : paneW,
          gcol: gcell ? parseInt(grip.dataset.gcol, 10) : -1,
          tpl0: gcell ? pane.style.getPropertyValue('--gtpl').trim().split(/\s+/) : null
        };
        document.body.classList.add('col-resizing');
        return;
      }
      var tbl = grip.closest('.tbl');
      var th = grip.closest('.th');
      if (!tbl || !th) return;
      e.preventDefault();
      e.stopPropagation();
      var idx = Array.prototype.indexOf.call(th.parentNode.children, th);
      colDrag = {
        tbl: tbl, key: grip.dataset.col, idx: idx,
        startX: e.clientX,
        sizes: colSizes(tbl),
        w0: th.getBoundingClientRect().width
      };
      document.body.classList.add('col-resizing');
      return;
    }

    if (isTouch()) return;   // นิ้วเลื่อนจอ ไม่ใช่เจตนาลากแท่ง

    // ลากจากจุดวงกลมปลายแท่ง = สร้างลำดับ ต้องเช็คก่อนการลากแท่ง
    var dot = e.target.closest('.g-dot');
    if (dot) {
      if (!S.can('write', dot.dataset.tid)) return;   // ลากสร้างลำดับก่อนหลังก็คือการแก้งาน
      var rowsEl = dot.closest('.g-rows');
      if (!rowsEl) return;
      e.preventDefault();
      e.stopPropagation();
      var rb = rowsEl.getBoundingClientRect();
      var db = dot.getBoundingClientRect();
      gLink = {
        fromId: dot.dataset.tid,
        anchor: dot.dataset.anchor,
        rows: rowsEl,
        path: rowsEl.querySelector('.g-rubber-line'),
        x0: db.left + db.width / 2 - rb.left,
        y0: db.top + db.height / 2 - rb.top
      };
      dot.classList.add('on');
      rowsEl.classList.add('g-linking');
      return;
    }

    var bar = e.target.closest('.g-bar, .g-ms');
    if (!bar) return;
    var handle = e.target.closest('.g-h');
    var tid = (handle && handle.dataset.tid) || bar.dataset.tid;
    var t = S.task(tid);
    if (!t) return;
    if (!S.can('write', tid)) return;   // ลากแท่งในแกนต์ก็คือการแก้วันที่

    e.preventDefault();
    tlDrag = {
      el: bar,
      id: tid,
      role: handle ? handle.dataset.role : 'move',
      milestone: bar.classList.contains('g-ms'),
      movingClass: 'g-moving',
      startX: e.clientX,
      left0: parseFloat(bar.style.left) || 0,
      startOn: t.startOn,
      dueOn: t.dueOn,
      /* ความกว้างต่อวัน อ่านจาก data-w ที่ผังวาดไว้จริง ไม่ใช่ค่าที่เดาจาก state
       * ระดับซูมของ Gantt ย้ายไปอยู่ในมุมมองแล้ว ถ้าอ่านผิดที่
       * ลากหนึ่งวันจะกลายเป็นห้าวันโดยไม่มีอะไรฟ้อง */
      dayW: ganttDayW(),
      delta: 0,
      moved: false
    };
    if (tlDrag.milestone) tlDrag.role = 'move';
  });

  document.addEventListener('mousemove', function (e) {
    if (colDrag) {
      var w = Math.max(MIN_COL, colDrag.w0 + (e.clientX - colDrag.startX));
      colDrag.last = w;
      if (colDrag.pane) {
        var pw;
        if (colDrag.gcol >= 0) {
          /* คอลัมน์เดียว: แก้ช่องนั้นใน grid template ตรง ๆ แล้วขยาย/หดแผงเท่าส่วนต่าง ช่องอื่นอยู่ที่เดิม */
          w = Math.max(MIN_GCOL, colDrag.w0 + (e.clientX - colDrag.startX));
          colDrag.last = w;
          var tp = colDrag.tpl0.slice();
          tp[colDrag.gcol + 2] = w + 'px';      // 2 = ช่องลูกศรพับ + ช่องชื่องาน
          colDrag.pane.style.setProperty('--gtpl', tp.join(' '));
          pw = colDrag.paneW0 + (w - colDrag.w0);
        } else {
          /* ช่องชื่องานแคบสุดเท่าที่บันทึกได้จริง (ดู mouseup) ระหว่างลากจึงเห็นตรงกับผลหลังปล่อย */
          pw = w = Math.max(colDrag.extra + MIN_GNAME, w);
          colDrag.last = w;
        }
        colDrag.pane.style.width = pw + 'px';
        var body = colDrag.pane.parentNode;
        var right = body.querySelector('.g-right');
        if (right) body.style.width = (pw + right.getBoundingClientRect().width) + 'px';
        return;
      }
      var sizes = colDrag.sizes.slice();
      sizes[colDrag.idx] = w;
      colDrag.last = w;
      colDrag.tbl.style.setProperty('--tpl',
        sizes.map(function (x) { return x + 'px'; }).join(' '));
      return;
    }
    if (gLink) {
      var rb = gLink.rows.getBoundingClientRect();
      var x = e.clientX - rb.left, y = e.clientY - rb.top;
      if (gLink.path) {
        gLink.path.setAttribute('d', 'M' + gLink.x0 + ' ' + gLink.y0 +
          ' L' + x + ' ' + y);
      }
      return;
    }
    if (!tlDrag) return;
    var dx = e.clientX - tlDrag.startX;
    if (Math.abs(dx) > 3) tlDrag.moved = true;
    var d = Math.round(dx / tlDrag.dayW);
    tlDrag.delta = d;

    var el = tlDrag.el;
    el.classList.add(tlDrag.movingClass);
    var w = tlDrag.dayW;

    if (tlDrag.role === 'move') {
      el.style.left = (tlDrag.left0 + d * w) + 'px';
    } else {
      /* ยืด/หด: วาดจากวันที่ที่จะได้จริง (สูตรเดียวกับ gantt.js) ไม่ใช่บวกลบจากความกว้างเดิม
       * แท่งแคบถูกปัดขึ้นเป็น 6px ถ้าบวกลบจากความกว้างนั้น ซูมออกแล้วตัวอย่างจะยาวเพี้ยนจากผลจริง */
      var r = dragDates(tlDrag, d);
      var a0 = tlDrag.startOn || tlDrag.dueOn, b0 = tlDrag.dueOn || tlDrag.startOn;
      var a = r.s || r.u, b = r.u || r.s;
      if (b0 < a0) a0 = b0;
      if (b < a) { var sw = a; a = b; b = sw; }
      el.style.left = (tlDrag.left0 + S.daysBetween(a0, a) * w) + 'px';
      el.style.width = Math.max((S.daysBetween(a, b) + 1) * w, 6) + 'px';
    }

    var tip = tipEl();
    tip.textContent = previewDates(d);
    tip.style.left = (e.clientX + 14) + 'px';
    tip.style.top = (e.clientY - 32) + 'px';
  });

  document.addEventListener('mouseup', function (e) {
    if (colDrag) {
      var d = colDrag;
      colDrag = null;
      document.body.classList.remove('col-resizing');
      if (d.last && Math.abs(d.last - d.w0) > 1) {
        lastDragEnd = Date.now();
        /* ค่าที่เก็บคือความกว้างของช่องชื่อ ไม่ใช่ความกว้างรวมของแผงซ้าย
         * ต้องหักคอลัมน์อื่นออกก่อน ไม่งั้นพอเปิดคอลัมน์เพิ่มแผงจะโตซ้ำซ้อน
         * คอลัมน์อื่นของแกนต์ (gcol) เก็บความกว้างของคอลัมน์นั้นตรง ๆ */
        S.setColWidth(state.route.id, d.key, d.gcol >= 0 ? d.last : Math.max(MIN_GNAME, d.last - (d.extra || 0)));
      }
      return;
    }
    if (gLink) {
      var link = gLink;
      gLink = null;
      if (link.path) link.path.setAttribute('d', '');
      if (link.rows) link.rows.classList.remove('g-linking');
      Array.prototype.forEach.call(document.querySelectorAll('.g-dot.on'),
        function (d) { d.classList.remove('on'); });
      var over = document.elementFromPoint(e.clientX, e.clientY);
      var tbar = over && over.closest ? over.closest('.g-bar, .g-ms') : null;
      var tdot = over && over.closest ? over.closest('.g-dot') : null;
      if (tbar && tbar.dataset.tid && tbar.dataset.tid !== link.fromId) {
        var toAnchor = tdot ? tdot.dataset.anchor : 'start';
        var type = (link.anchor === 'end' ? 'F' : 'S') +
                   (toAnchor === 'end' ? 'F' : 'S');
        lastDragEnd = Date.now();
        if (S.addDependency(tbar.dataset.tid, link.fromId, type)) {
          toast(L('สร้างลำดับแบบ') + ' ' + type + ' ' + L('แล้ว'), L('ย้อนกลับ'), 'undo');
        } else {
          toast(L('สร้างไม่ได้ — ซ้ำเดิม หรือจะทำให้เกิดการรอวนกัน'));
        }
      }
      return;
    }
    if (!tlDrag) return;
    var drag2 = tlDrag;
    tlDrag = null;
    hideTip();
    drag2.el.classList.remove(drag2.movingClass);

    var d = drag2.delta;
    if (!drag2.moved || !d) return;
    lastDragEnd = Date.now();

    var patch = {}, got = dragDates(drag2, d);
    if (drag2.role === 'move') {
      if (drag2.startOn) patch.startOn = got.s;
      if (drag2.dueOn) patch.dueOn = got.u;
    } else if (drag2.role === 'start') {
      patch.startOn = got.s;
    } else {
      patch.dueOn = got.u;
    }
    S.updateTask(drag2.id, patch);

    /* งานที่พึ่งพากันต้องขยับตามโหมดที่โปรเจกต์ตั้งไว้
     * ทำหลัง updateTask เพื่อให้ snapshot ของ undo ครอบทั้งการเลื่อนต้นทางและปลายทาง
     * กด Ctrl+Z ครั้งเดียวจึงกลับมาทั้งชุด ไม่ใช่ต้องกดทีละงาน
     * ส่งเฉพาะระยะที่เลื่อนจริง ๆ (role move) เพราะการยืดหด ระยะเลื่อนคือศูนย์ */
    var chain = [];
    if (state.route.type === 'project') {
      var pd = S.project(state.route.id);
      var ds2 = (pd && pd.depShift) || { mode: 'consume', scope: 'downstream' };
      /* ยืดหดไม่ใช่การเลื่อน จึงไม่มีระยะให้รักษา ใช้กติกากินระยะห่างแทน
       * คือแก้เฉพาะจุดที่ชนกันจริง ไม่ลากงานอื่นไปทั้งสาย */
      var mode2 = (ds2.mode === 'maintain' && drag2.role !== 'move') ? 'consume' : ds2.mode;
      chain = S.autoSchedule(drag2.id, d, {
        mode: mode2, scope: ds2.scope, workDays: pd ? pd.workDays : 'all'
      });
    }
    renderViewBody();
    toast(chain.length
      ? L('เลื่อนวันแล้ว และดันงานที่รออยู่ต่ออีก {n} งาน', { n: chain.length })
      : L('เลื่อนวันแล้ว'), L('ย้อนกลับ'), 'undo');
  });

  /* ---------- drag & drop (การ์ดและแถว) ---------- */

  var drag = { id: null };

  document.addEventListener('dragstart', function (e) {
    if (isTouch()) return;
    var el = e.target.closest ? e.target.closest('[draggable="true"]') : null;
    if (!el || !el.dataset.id) return;
    if (!S.can('write', el.dataset.id)) return;   // ลากย้ายก็คือการแก้งาน
    drag.id = el.dataset.id;
    el.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', drag.id); } catch (err) { /* ie */ }
  });

  document.addEventListener('dragend', function () {
    drag.id = null;
    clearDragMarks();
  });

  function clearDragMarks() {
    Array.prototype.forEach.call(
      document.querySelectorAll('.dragging,.drop-before,.drag-over,.drop-into'),
      function (x) { x.classList.remove('dragging', 'drop-before', 'drag-over', 'drop-into'); }
    );
  }

  /** พื้นที่วางของรายการ/บอร์ด — คอลัมน์ของโปรเจกต์ (data-section) หรือกลุ่มตามฟิลด์ (data-gby) */
  function dropZone(target) {
    var zone = target.closest ? target.closest('.col-body, .sec-body') : null;
    return zone && (zone.dataset.section || zone.dataset.gby) ? zone : null;
  }

  document.addEventListener('dragover', function (e) {
    if (!drag.id) return;
    var zone = dropZone(e.target);
    if (!zone) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';

    Array.prototype.forEach.call(document.querySelectorAll('.drop-before'), function (x) {
      x.classList.remove('drop-before');
    });
    Array.prototype.forEach.call(document.querySelectorAll('.drag-over, .drop-into'), function (x) {
      x.classList.remove('drag-over', 'drop-into');
    });
    var col = zone.closest('.col');
    if (col) col.classList.add('drag-over');
    else zone.classList.add('drag-over');

    /* แถวในมุมมองรายการแบ่งเป็นสามแถบ — ขอบบนกับขอบล่างคือสลับลำดับ
     * ส่วนกลางแถวคือวางเป็นงานย่อยของแถวนั้น แบบเดียวกับลากไฟล์ลงโฟลเดอร์ */
    var over = e.target.closest('.card, .row, .tr');
    var moreBtn = !over && e.target.closest('.col-more');
    if (moreBtn) moreBtn.classList.add('drop-before');      // บอร์ดใหญ่ — วางตรงรอยต่อที่ยังไม่โหลด
    if (over && over.dataset.id !== drag.id && !over.classList.contains('sub')) {
      var r = over.getBoundingClientRect();
      var rel = (e.clientY - r.top) / r.height;
      if (over.classList.contains('tr') && rel > 0.28 && rel < 0.72) over.classList.add('drop-into');
      else if (rel < 0.5) over.classList.add('drop-before');
      else {
        var nx = over.nextElementSibling;
        while (nx && nx.classList.contains('sub')) nx = nx.nextElementSibling;
        if (nx) nx.classList.add('drop-before');
      }
    }
  });

  document.addEventListener('drop', function (e) {
    if (!drag.id) return;
    var zone = dropZone(e.target);
    if (!zone) return;
    e.preventDefault();

    var toSection = zone.dataset.section;
    var marker = document.querySelector('.drop-before');
    var beforeId = marker ? marker.dataset.id || marker.dataset.next || null : null;
    /* บอร์ดใหญ่ — วางต่อจากการ์ดใบสุดท้ายที่โหลดแล้ว: วาดเพิ่มให้เห็นใบที่วาง ไม่หายไปอยู่ในส่วนที่ยังไม่โหลด */
    var moreKey = marker && marker.classList.contains('col-more') ? marker.dataset.key : null;
    var moreHave = moreKey ? zone.querySelectorAll(':scope > .card[data-id]').length : 0;
    var into = document.querySelector('.drop-into');
    var intoId = into ? into.dataset.id : null;
    var movingId = drag.id;

    clearDragMarks();
    drag.id = null;

    if (intoId && intoId !== movingId) {
      if (S.setParent(movingId, intoId)) {
        toast(L('ย้ายเป็นงานย่อยของ “{t}” แล้ว', { t: S.task(intoId).name }), L('ย้อนกลับ'), 'undo');
      } else if (!justDenied()) toast(L('ย้ายไม่ได้ — งานที่เลือกเป็นงานย่อยของงานนี้อยู่แล้ว'));
      return;
    }
    /* งานของฉัน — ย้ายเข้าเซกชันส่วนตัว ไม่แตะคอลัมน์ของโปรเจกต์ */
    if (state.route.type === 'mytasks') {
      if (!toSection) return;
      if (S.mtMove(movingId, toSection, beforeId !== movingId ? beforeId : null)) {
        var msec = S.mtSection(toSection);
        toast(L('ย้ายไป “{s}” แล้ว', { s: msec && msec.name ? L(msec.name) : recentLabel() }),
          L('ย้อนกลับ'), 'undo');
      }
      return;
    }
    if (state.route.type !== 'project') return;
    var pid = state.route.id;
    /* ลากการ์ดที่เลือกไว้หลายใบ = ย้ายทั้งชุด */
    var ids = state.sel[movingId] && selCount() > 1 ? selectedIds() : [movingId];
    ids = ids.filter(function (x) { return S.can('write', x) && S.projectsOfTask(x).some(function (m) { return m.project.id === pid; }); });
    if (!ids.length) return;
    if (moreKey) boardKeep(pid, moreKey, moreHave + ids.length);
    var sets = [];
    if (zone.dataset.gby) sets.push({ by: zone.dataset.gby, key: zone.dataset.gkey || '' });
    else if (toSection) sets.push({ by: 'section', key: toSection });
    if (zone.dataset.lby) sets.push({ by: zone.dataset.lby, key: zone.dataset.lkey || '' });
    if (ids.length === 1 && sets.length === 1 && sets[0].by === 'section') {
      S.moveTask(movingId, pid, sets[0].key, beforeId);
      return;
    }
    var dropNow = function () {
      if (S.dropToGroups(ids, pid, sets, beforeId !== movingId ? beforeId : null) && ids.length > 1) {
        clearSel();
        renderAll();
        toast(L('ย้าย {n} งานแล้ว', { n: ids.length }), L('ย้อนกลับ'), 'undo');
      }
    };
    /* ลากลงคอลัมน์/แถวของผู้รับผิดชอบ (บอร์ดจัดกลุ่มตามผู้รับผิดชอบ) = มอบงานให้คนนั้น
     * เดิมมอบเงียบ ๆ แม้เขาไม่ได้เป็นสมาชิกโปรเจกต์ปิด ตอนนี้ถามก่อนแบบเดียวกับเลือกผู้รับผิดชอบในแผงงาน
     * การ์ดยังไม่ได้ขยับจริงจนกว่าข้อมูลเปลี่ยน กดยกเลิก = การ์ดอยู่ที่เดิม
     * ลากไม่ได้อยู่แล้ว (สิทธิ์ไม่พอ) ไม่ต้องถาม ให้ dropToGroups ปฏิเสธพร้อมเหตุผลเหมือนเดิม */
    var toUsers = sets.filter(function (s) { return s.by === 'assignee' && s.key; }).map(function (s) { return s.key; });
    if (toUsers.length && S.canArrangeIn(pid)) confirmReveal(ids, toUsers, dropNow);
    else dropNow();
  });


  /* ---------- ลากในปฏิทินสัปดาห์/เดือน (R.calBoard) ----------
   * ลากแถบหรือรายการ "ยังไม่มีวัน" ลงวัน — เลื่อนทั้งแท่งเท่ากับระยะที่ลาก (จับกลางแถบก็ไม่กระโดด)
   * ลากกลับไปแถบข้าง = เอาวันออก ทุกอย่างย้อนกลับได้ */
  var calDrag = null;

  document.addEventListener('dragstart', function (e) {
    if (isTouch()) return;
    var el = e.target.closest ? e.target.closest('.calx-drag') : null;
    if (!el) return;
    if (!S.can('write', el.dataset.id)) { e.preventDefault(); denyToast(); return; }
    var row = el.closest('.calx-row');
    calDrag = { id: el.dataset.id, grab: row ? calxDateAt(row, e.clientX) : null };
  });

  document.addEventListener('dragend', function () {
    calDrag = null;
    clearCalMarks();
  });

  function clearCalMarks() {
    Array.prototype.forEach.call(document.querySelectorAll('.calx-day.drop-day, .calx-side.drop-side'),
      function (x) { x.classList.remove('drop-day', 'drop-side'); });
  }

  document.addEventListener('dragover', function (e) {
    if (!calDrag) return;
    var row = e.target.closest ? e.target.closest('.calx-row') : null;
    var side = !row && e.target.closest ? e.target.closest('.calx-side') : null;
    if (!row && !side) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    clearCalMarks();
    if (side) { side.classList.add('drop-side'); return; }
    var col = calxDays(row).indexOf(calxDateAt(row, e.clientX));
    var cell = row.querySelectorAll('.calx-day')[col];
    if (cell) cell.classList.add('drop-day');
  });

  document.addEventListener('drop', function (e) {
    if (!calDrag) return;
    var row = e.target.closest ? e.target.closest('.calx-row') : null;
    var side = !row && e.target.closest ? e.target.closest('.calx-side') : null;
    if (!row && !side) return;
    e.preventDefault();
    var cdg = calDrag;
    calDrag = null;
    clearCalMarks();
    lastDragEnd = Date.now();
    var t = S.task(cdg.id);
    if (!t) return;
    if (side) {
      if (S.moveTaskDates(t.id, null)) toast(L('เอาวันออกแล้ว'), L('ย้อนกลับ'), 'undo');
      return;
    }
    var dropAt = calxDateAt(row, e.clientX);
    var end = t.dueOn || t.startOn;
    var nd = end && cdg.grab ? S.addDays(end, S.daysBetween(cdg.grab, dropAt)) : dropAt;
    var prevEnd = t.dueOn || t.startOn;
    var scopeD = calxScope(row);
    if (scopeD !== 'mt' && prevEnd && t.dueOn !== nd) {
      /* 3c — ลากในปฏิทินโปรเจกต์หรือปฏิทินรวม = เลื่อนวัน ถ้ามีงานที่รออยู่ต้องขยับตาม
       * เปิดหน้าต่างให้ดูรายการก่อน (setDates) ใช้แล้วย้อนกลับได้ในครั้งเดียว */
      var cpatch = { dueOn: nd };
      if (t.startOn) cpatch.startOn = S.addDays(t.startOn, S.daysBetween(prevEnd, nd));
      setDates(t.id, cpatch, function (n) {
        if (!n) toast(L('ครบกำหนด {d} แล้ว', { d: R.fmtDate(nd) }), L('ย้อนกลับ'), 'undo');
      });
      return;
    }
    if (S.moveTaskDates(t.id, nd)) {
      /* งานของฉันไม่ขยับงานของคนอื่น */
      toast(L('ครบกำหนด {d} แล้ว', { d: R.fmtDate(nd) }), L('ย้อนกลับ'), 'undo');
    }
  });

  /* ---------- ดับเบิลคลิกชื่อบนการ์ดบอร์ด = เปลี่ยนชื่อตรงนั้นเลย ---------- */
  document.addEventListener('dblclick', function (e) {
    var nm = e.target.closest ? e.target.closest('[data-dbl="rename"]') : null;
    if (!nm) return;
    e.preventDefault();
    cardRename(nm);
  });
  /** เปลี่ยนชื่องานบนการ์ดบอร์ด — ดับเบิลคลิกชื่อ หรือปุ่มดินสอบนการ์ด */
  function cardRename(nm) {
    if (nm.querySelector('input')) return;
    var tid = nm.dataset.id;
    var t = S.task(tid);
    if (!t) return;
    if (!S.can('write', tid)) { denyToast(); return; }
    var card = nm.closest('.card');
    if (card) card.setAttribute('draggable', 'false');
    inlineInput(nm, 'text', t.name, function (v) {
      v = (v || '').trim();
      if (card) card.setAttribute('draggable', 'true');
      if (v && v !== t.name) S.updateTask(tid, { name: v });
    });
  }

  /* ---------- ลากสลับวิดเจ็ตบนหน้าแรก (โหมดปรับแต่ง) ---------- */
  var homeDrag = null;

  document.addEventListener('dragstart', function (e) {
    var card = e.target.closest ? e.target.closest('.home-grid2.editing .hcard[data-w]') : null;
    if (!card) return;
    homeDrag = +card.dataset.i;
    card.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', card.dataset.w); } catch (err) { /* ie */ }
  });

  document.addEventListener('dragend', function () {
    homeDrag = null;
    Array.prototype.forEach.call(document.querySelectorAll('.hcard.dragging, .hcard.drop-at'),
      function (x) { x.classList.remove('dragging', 'drop-at'); });
  });

  document.addEventListener('dragover', function (e) {
    if (homeDrag === null) return;
    var card = e.target.closest ? e.target.closest('.home-grid2.editing .hcard[data-w]') : null;
    if (!card) return;
    e.preventDefault();
    Array.prototype.forEach.call(document.querySelectorAll('.hcard.drop-at'),
      function (x) { x.classList.remove('drop-at'); });
    if (+card.dataset.i !== homeDrag) card.classList.add('drop-at');
  });

  document.addEventListener('drop', function (e) {
    if (homeDrag === null) return;
    var card = e.target.closest ? e.target.closest('.home-grid2.editing .hcard[data-w]') : null;
    var from = homeDrag;
    homeDrag = null;
    if (!card) return;
    e.preventDefault();
    var to = +card.dataset.i;
    if (to === from || !S.isActive()) return;
    var hl = S.homeLayout();
    var moved = hl.splice(from, 1)[0];
    hl.splice(to, 0, moved);
    S.setHomeLayout(hl);
  });

  /* ---------- บัญชีบริษัท ---------- */

  var $gate = document.getElementById('gate');
  var gate = { busy: false, checking: false, error: null };
  var LOCAL_ONLY = 'orbit.localOnly';

  /** ผู้ใช้เคยเลือก "ใช้แบบเครื่องเดียว" ไว้ไหม */
  function localOnly() {
    try { return localStorage.getItem(LOCAL_ONLY) === '1'; } catch (e) { return false; }
  }
  function setLocalOnly(v) {
    try {
      if (v) localStorage.setItem(LOCAL_ONLY, '1');
      else localStorage.removeItem(LOCAL_ONLY);
    } catch (e) { /* โหมดส่วนตัวเขียนไม่ได้ ไม่เป็นไร */ }
  }

  /* ตรวจรอบ 2 (P5) — จดว่าสำเนาข้อมูลองค์กรในเครื่องนี้เป็นของใคร
   * ล็อกอินเป็นคนอื่น หรือไม่มีใครล็อกอินแล้ว = ล้างสำเนาของคนก่อนทิ้ง (เครื่องใช้ร่วมกัน ปิดแท็บโดยไม่ออกจากระบบ) */
  var TEAM_CACHE = 'orbit.teamCache';
  function teamCacheOwner() { try { return localStorage.getItem(TEAM_CACHE); } catch (e) { return null; } }
  function setTeamCache(id) {
    try { if (id) localStorage.setItem(TEAM_CACHE, id); else localStorage.removeItem(TEAM_CACHE); } catch (e) { /* ไม่มีที่เก็บ */ }
  }
  function hasPendingSync() { try { return !!localStorage.getItem('orbit.sync.pending'); } catch (e) { return false; } }
  function dropTeamCache() {
    S.wipeLocal();
    if (global.OrbitPhotos) global.OrbitPhotos.clear();
    setTeamCache(null);
  }
  /** โหมดทีมที่ยังไม่รู้ว่าใครล็อกอิน — ยังไม่วาดข้อมูลในแคช */
  function gatedBoot() {
    if (/^(localhost|127.0.0.1)$/.test(global.location.hostname) && /[?&]demo=1/.test(global.location.search)) return false;
    return !!R.teamReady() && !localOnly();
  }

  function showGate() {
    if (!$gate) return;
    delete $gate.dataset.kind;          // Sprint 1B — ตอนนี้เป็นหน้าเข้าสู่ระบบ ไม่ใช่หน้าบัญชีถูกปิดแล้ว
    $gate.innerHTML = R.gateScreen(gate);
    $gate.hidden = false;
    document.body.classList.add('gated');
  }
  function hideGate() {
    if (!$gate) return;
    $gate.hidden = true;
    $gate.innerHTML = '';
    document.body.classList.remove('gated');
    maybeTour();                         // Sprint 3 — ทัวร์ครั้งแรก (ครั้งเดียวต่อคน)
  }

  /** ตัดสินว่าจะเข้าโหมดทีมหรือเครื่องเดียว แล้ววาดหน้าจอให้ตรงกัน */
  function bootAccount() {
    /* ?demo=1 (เฉพาะ localhost) — เข้าโหมดเครื่องเดียวทันทีและข้ามทัวร์ ไว้ถ่ายภาพหน้าจอ/ทดสอบ */
    if (/^(localhost|127\.0\.0\.1)$/.test(global.location.hostname) && /[?&]demo=1\b/.test(global.location.search)) {
      try { setLocalOnly(true); S.setPref('tourDone', true); hideGate(); renderAll(); } catch (e) { /* ข้าม */ }
      return;
    }
    if (!R.teamReady()) return;      // ยังไม่ได้ตั้งค่า หรือโหลดไลบรารีไม่ได้ = ใช้แบบเดิม

    if (!localOnly()) { gate.checking = true; showGate(); }

    global.OrbitAuth.init().then(function (signedIn) {
      gate.checking = false;
      // MSAL อ่านแล้วแต่ไม่ได้ล้าง (เช่น state ไม่ตรง) ล้างเองไม่ให้ค้างจนเปลี่ยนหน้าไม่ได้
      if (authResponseInHash()) {
        global.history.replaceState(null, '', global.location.pathname + global.location.search);
      }

      if (!signedIn) {
        if (!localOnly() && teamCacheOwner() && !hasPendingSync()) dropTeamCache();   // P5 — ไม่มีใครล็อกอิน ล้างสำเนาของคนก่อน
        if (localOnly()) hideGate();
        else showGate();
        renderAll();
        return;
      }

      setLocalOnly(false);
      var meNow = global.OrbitAuth.profile();
      var cacheOwner = teamCacheOwner();
      if (cacheOwner && meNow && cacheOwner !== meNow.id && !hasPendingSync()) dropTeamCache();   // P5 — คนล็อกอินไม่ใช่เจ้าของสำเนา
      return global.OrbitSync.start().then(function () {
        setTeamCache(meNow ? meNow.id : null);
        hideGate();
        renderAll();
        toast(L('เชื่อมกับข้อมูลส่วนกลางของบริษัทแล้ว'));
        runReminders();
      }, function (err) {
        // ล็อกอินผ่านแต่แตะที่เก็บข้อมูลไม่ได้ — ต้องบอกให้ชัด ไม่ปล่อยให้เข้าใจว่าซิงก์อยู่
        gate.error = (err && err.message) || L('เข้าถึงที่เก็บข้อมูลส่วนกลางไม่ได้');
        showGate();
      });
    }, function (err) {
      gate.checking = false;
      gate.error = (err && err.message) || L('เริ่มระบบเข้าสู่ระบบไม่สำเร็จ');
      showGate();
    });
  }

  /* เปลี่ยนสถานะซิงก์แล้วขยับแค่ป้ายเดียว ไม่วาดใหม่ทั้งหน้า
   * ไม่งั้นทุก 15 วินาทีหน้าจะกระตุกและ scroll เด้ง */
  if (global.OrbitSync) {
    global.OrbitSync.onChange(function () {
      var chip = document.querySelector('.sync-chip');
      var html = R.syncChip();
      if (!chip || !html) { renderTopbar(); return; }
      var box = document.createElement('div');
      box.innerHTML = html;
      if (box.firstChild) chip.parentNode.replaceChild(box.firstChild, chip);
    });
  }

  /* รูปจาก Microsoft 365 มาถึงทีหลัง — ใส่รูปลงวงกลมที่วาดไว้แล้วตรง ๆ
   * ไม่วาดใหม่ทั้งหน้า คนที่กำลังพิมพ์ความเห็นอยู่จะได้ไม่โดนล้าง */
  if (global.OrbitPhotos) {
    global.OrbitPhotos.onChange(function () {
      document.querySelectorAll('.avatar[data-uid]:not(.has-photo)').forEach(function (el) {
        var u = S.user(el.getAttribute('data-uid'));
        var src = u && global.OrbitPhotos.url(u);
        if (!src) return;
        var img = document.createElement('img');
        img.src = src;
        img.alt = '';
        el.textContent = '';
        el.appendChild(img);
        el.classList.add('has-photo');
      });
    });
  }

  /* ข้อมูลถูกแทนทั้งก้อนจากส่วนกลาง — ต้องวาดใหม่ ไม่งั้นหน้าจอค้างที่ของเก่า */
  global.addEventListener('orbit:replaced', function () { renderAll(); noticeNewInbox(); });

  /* ปิดหน้าต่างระหว่างที่ยังส่งไม่เสร็จ = งานหาย ต้องรีบส่งก่อน */
  global.addEventListener('beforeunload', function (e) {
    if (!global.OrbitSync || global.OrbitSync.state.mode !== 'team') return;
    if (!global.OrbitSync.state.dirty) return;
    global.OrbitSync.flush();
    e.preventDefault();
    e.returnValue = '';
  });

  /* ---------- Sprint 2B — กล่องแจ้งเตือน ศูนย์อนุมัติ ติดตามโปรเจกต์ ----------
   * รวมคำสั่งใหม่ของชิ้นงานนี้ไว้ที่เดียว (เรียกจากตัวจัดการคลิกหลักก่อน switch) */
  function act2b(act, el, e) {
    var id = el.dataset.id;
    switch (act) {
      case 'notif-group': {
        /* แถวที่รวมหลายรายการของงานเดียวกัน — กาง/ยุบ (จำไว้ระหว่างเปิดหน้าอยู่ ไม่ลงข้อมูล) */
        var tk = el.dataset.task;
        if (state.inbox.open[tk]) delete state.inbox.open[tk];
        else state.inbox.open[tk] = true;
        renderViewBody();
        return true;
      }
      case 'notif-snooze': {
        if (popIsOpenFor(el)) { closePops(); return true; }
        var ids = el.dataset.group || id;
        var sh = '<div class="pop-note strong">' + R.esc(L('เตือนอีกครั้ง…')) + '</div>';
        S.snoozeChoices().forEach(function (c) {
          var d = new Date(c.at);
          /* Pre-pilot A — หนึ่งบรรทัดต่อหนึ่งตัวเลือก "อีก 1 ชั่วโมง · 15:35" (ไม่ซ้ำเวลา 9:00/09:00) */
          var sbase = String(L(c.label)).replace(/\s*\([^)]*\d{1,2}:\d{2}\)\s*$/, '').replace(/\s*\d{1,2}:\d{2}\s*$/, '').replace(/[,，\s]+$/, '');
          var sday = S.iso(d) === S.today() ? '' : (R.fmtDate(S.iso(d)) + ' ');
          sh += '<button data-act="notif-snooze-set" data-ids="' + R.esc(ids) + '" data-at="' + R.esc(c.at) + '">' +
            I('clock', 14) + '<span class="grow">' + R.esc(sbase + ' · ' + (c.id === 'week' ? sday : '') + R.fmtTime(d)) + '</span></button>';
        });
        sh += '<div class="pop-note">' + R.esc(L('รายการจะซ่อนไว้ แล้วกลับมาเป็นรายการใหม่ตามเวลาที่เลือก')) + '</div>';
        openPop(el, sh);
        return true;
      }
      case 'notif-snooze-set': {
        closePops();
        var at = el.dataset.at, d2 = new Date(at);
        if (S.snoozeNotifs(String(el.dataset.ids || '').split(','), at)) {
          toast(L('เลื่อนเตือนไปถึง {t}', { t: R.fmtDate(S.iso(d2)) + ' ' + R.fmtTime(d2) }), L('ย้อนกลับ'), 'undo');
        }
        return true;
      }
      case 'notif-unsnooze':
        if (S.unsnoozeNotifs([id])) toast(L('ย้ายกลับมาในกิจกรรมแล้ว'), L('ย้อนกลับ'), 'undo');
        return true;
      case 'inbox-snoozed':
        state.inbox.snoozed = !state.inbox.snoozed;
        renderViewBody();
        return true;
      case 'apv-set':
        apvDecide(id, el.dataset.v);
        return true;
      case 'follow-toggle': {
        closePops();                       // กดจากเมนู ⋯ (จอแคบ) ปิดเมนูด้วย
        var isPf = el.dataset.kind === 'portfolio';
        var on = isPf ? !S.pfFollowing(id) : !S.projFollowing(id);
        if (isPf ? S.setPfFollow(id, on) : S.setProjFollow(id, on)) {
          toast(!on ? L('เลิกติดตามแล้ว')
            : isPf ? L('ติดตามพอร์ตโฟลิโอนี้แล้ว — ได้แจ้งเตือนเมื่อมีอัปเดตสถานะ')
            : L('ติดตามโปรเจกต์นี้แล้ว — ได้แจ้งเตือนอัปเดตสถานะ งานใหม่ และหมุดหมายที่สำเร็จ'));
        }
        return true;
      }
    }
    return false;
  }

  /** ตัดสินงานขออนุมัติจากแถวในกล่องแจ้งเตือน/หน้าแรก — ใช้ฟังก์ชันของ store ชุดเดียวกับแผงงาน
   *  ปฏิเสธถามก่อน (งานปิดและแจ้งคนขอทันที) ขอแก้ไขถามว่าต้องแก้อะไร (ไม่บังคับ — ลงเป็นความเห็นในงาน) */
  function apvDecide(tid, v) {
    var t = S.task(tid);
    if (!t) return;
    if (!S.canApprove(tid)) {
      var au = S.user(t.assigneeId);
      toast(au ? L('เฉพาะผู้อนุมัติ ({who}) ที่ตัดสินงานนี้ได้', { who: au.name })
               : L('เลือกผู้อนุมัติก่อน แล้วผู้อนุมัติจึงตัดสินได้'));
      return;
    }
    var nm = t.name;
    var done = function (key) { toast(L(key, { t: nm }), L('ย้อนกลับ'), 'undo'); };
    if (v === 'rejected') {
      askConfirm(L('ปฏิเสธ “{t}”?', { t: nm }),
        L('งานจะถูกปิดเป็น “ไม่อนุมัติ” และแจ้งคนขอทันที ถ้าแค่อยากให้แก้บางจุด ใช้ “ขอแก้ไข” แทน'),
        function () { S.decideApproval(tid, 'rejected'); done('ปฏิเสธแล้ว: {t}'); }, { ok: L('ปฏิเสธ') });
      return;
    }
    if (v === 'changes') {
      askText(L('ขอแก้ไขงาน “{t}”', { t: nm }), '', function (note) {
        S.batch('ขอแก้ไข “{t}”', { t: nm.slice(0, 60) }, function () {
          S.decideApproval(tid, 'changes', note);
          if (note) S.addComment(tid, note);
        });
        done('ขอแก้ไขแล้ว: {t}');
      }, { ok: L('ส่งขอแก้ไข'), placeholder: L('ต้องแก้อะไร (ไม่บังคับ)'),
           note: L('ข้อความนี้จะลงเป็นความเห็นในงาน คนขอได้รับแจ้งพร้อมผลอนุมัติ') });
      return;
    }
    S.decideApproval(tid, v === 'pending' ? 'pending' : 'approved');
    done(v === 'pending' ? 'กลับไปรออนุมัติ: {t}' : 'อนุมัติแล้ว: {t}');
  }

  /* เลื่อนเตือน — ถึงเวลาแล้วกลับมาเป็นรายการใหม่ ตรวจตอนเปิดแอปและทุกนาทีที่เปิดค้างไว้ (ไม่มีเซิร์ฟเวอร์ปลุก) */
  function runSnoozeWake() {
    try { S.wakeSnoozed(); } catch (err) { console.error('ปลุกรายการที่เลื่อนเตือนไม่สำเร็จ', err); }
  }
  setTimeout(runSnoozeWake, 2000);
  /* Sprint 4 — เตือนงานไม่มีความเคลื่อนไหว ตรวจตอนเปิดแอปและทุกชั่วโมง (เฉพาะโปรเจกต์ที่ตั้งไว้) */
  function runStale() { try { S.runStaleCheck(); } catch (err) { console.error('ตรวจงานไม่มีความเคลื่อนไหวไม่สำเร็จ', err); } }
  setTimeout(runStale, 6000);
  /* Sprint 4c - เตือนฉันต่องาน */
  function runRemind() { try { S.runReminders(); } catch (err) { console.error('เตือนงานไม่สำเร็จ', err); } }
  setTimeout(runRemind, 3000);
  setInterval(runRemind, 30 * 1000);
  setInterval(runStale, 60 * 60 * 1000);
  setInterval(runSnoozeWake, 60 * 1000);

  /* ---------- 4b — ส่วนขยาย ----------
   * ไฟล์ที่โหลดก่อน main.js (ui4b.js) ใส่ฟังก์ชันเริ่มต้นไว้ใน window.OrbitExt
   * แล้วได้เครื่องมือชุดเดียวกับที่ main.js ใช้ (หน้าต่าง ถามผู้ใช้ ตารางสิทธิ์ เส้นทาง) ผ่าน api ด้านล่าง
   * main.js จึงไม่ต้องโตขึ้นอีกทุกครั้งที่มีหน้าใหม่ */
  var EXT_API = {
    state: state, S: S, R: R, L: L, I: I, esc: esc, viewFor: viewFor,
    renderAll: renderAll, renderViewBody: renderViewBody, renderTopbar: renderTopbar, refreshView: refreshView,
    openModal: openModal, closeModal: closeModal, toast: toast,
    quickParse: quickParse, quickHint: quickHint,
    askText: askText, askConfirm: askConfirm, askChoice: askChoice, openPop: openPop, closePops: closePops,
    denyToast: denyToast, downloadText: downloadText, safeFileName: safeFileName,
    confirmReveal: confirmReveal, confirmRevealNew: confirmRevealNew,     // ถามก่อนให้คนนอกโปรเจกต์ปิดเห็นงาน
    openTask: openTask, goProject: goProject, clearSel: clearSel, syncHash: syncHash, closeSidebar: closeSidebar,
    gatedBoot: gatedBoot,                 // แถบแท็บ: จะมีหน้าเข้าสู่ระบบตอนเปิดแอปไหม (ยังไม่รู้ว่าใครจะเข้า)
    settingsModal: settingsModal, readFiles: readFiles, skippedToast: skippedToast,
    markDragEnd: function () { lastDragEnd = Date.now(); },
    needs: function (cap, list) { list.forEach(function (a) { NEEDS[a] = cap; }); },
    act: function (fn) { EXT.acts.push(fn); },
    change: function (fn) { EXT.changes.push(fn); },
    route: function (type, def) { EXT.routes[type] = def; },
    projView: function (id, fn) { EXT.projViews[id] = fn; },
    pfView: function (id, fn) { EXT.pfViews[id] = fn; },
    after: function (fn) { EXT.after.push(fn); },
    openRoute: function (fn) { var prev = EXT.openRoute; EXT.openRoute = function (r) { return fn(r) || (prev ? prev(r) : false); }; },
    deep: function (type) { EXT.deep.push(type); },
    hook: function (name, fn) { EXT.hooks[name] = fn; }
  };
  (global.OrbitExt || []).forEach(function (init) {
    try { init(EXT_API); } catch (err) { console.error('เริ่มส่วนขยายไม่สำเร็จ', err); }
  });

  /* ---------- boot ---------- */

  global.Orbit = { toast: toast, state: state, render: renderAll };

  /* ---------- หน้าที่จะเปิดตอนเริ่มใช้งาน ----------
   *
   * แอปเขียน hash ลง URL ทุกครั้งที่เปลี่ยนหน้าอยู่แล้ว
   * พอเปิดแอปครั้งถัดไป hash ที่ค้างอยู่จึงเป็นหน้าสุดท้ายที่บังเอิญค้างไว้ตอนปิด
   * ไม่ใช่หน้าที่ตั้งใจจะไป ถ้าเชื่อ hash ตรง ๆ ค่าที่ตั้งไว้จะไม่มีวันได้ทำงาน
   * ซึ่งเป็นอาการเดิม คือตั้งค่าแล้วเหมือนปุ่มนั้นไม่ทำอะไรเลย
   *
   * แยกสามกรณีตามสิ่งที่คนตั้งใจจริง
   *   กดรีเฟรช     — อยู่หน้าเดิม เพราะกดเพื่อดูหน้านี้ใหม่ ไม่ใช่เพื่อย้ายหน้า
   *   ลิงก์เจาะจง  — โปรเจกต์ พอร์ตโฟลิโอ ผลค้นหา หรือลิงก์ที่ชี้ถึงตัวงาน ไปตามลิงก์
   *                  เพราะมีคนตั้งใจส่งมา หรือเจ้าตัวคั่นหน้าไว้เอง
   *   เปิดแอปเฉย ๆ — ไปหน้าที่ตั้งไว้ในหน้าตั้งค่า
   */
  function isReload() {
    try {
      var nav = (global.performance.getEntriesByType('navigation') || [])[0];
      if (nav) return nav.type === 'reload';
      /* เบราว์เซอร์เก่ายังไม่มี Navigation Timing แบบใหม่ */
      return !!(global.performance.navigation && global.performance.navigation.type === 1);
    } catch (e) { return false; }
  }

  /** hash นี้ชี้ไปที่ของชิ้นใดชิ้นหนึ่งโดยเฉพาะไหม หรือเป็นแค่ชื่อหน้ากว้าง ๆ */
  function isDeepLink(parsed) {
    /* ลิงก์ตรงไปที่งาน #/task/t_xxx อ่านด้วย readHash ไม่ได้ จึงต้องดูจาก hash ดิบ
     * เป็นรูปแบบที่คนคัดลอกส่งกันมากที่สุด ห้ามโดนค่าเริ่มต้นเบียดตก */
    if ((global.location.hash || '').indexOf('#/task/') === 0) return true;
    /* UX#15 — ลิงก์ที่ระบุหน้า (#/inbox #/mytasks …) = ไปหน้านั้นเสมอ หน้าเริ่มต้นใช้เฉพาะ URL ไม่มี hash หรือ #/home */
    var hh = (global.location.hash || '').replace(/[?].*$/, '');
    if (hh && hh !== '#' && hh !== '#/' && hh !== '#/home') return true;
    if (!parsed) return false;
    if (parsed.taskId) return true;
    return ['project', 'portfolio', 'search', 'profile', 'tag', 'form', 'team', 'goal'].concat(EXT.deep).indexOf(parsed.route.type) >= 0;
  }

  var boot = readHash();
  var land = S.pref('landing');
  var useLanding = land && !isReload() && !isDeepLink(boot);

  if (boot && !useLanding) {
    state.route = boot.route;
    loadSavedSearch(boot.ss);
    state.openTaskId = boot.taskId && S.task(boot.taskId) && S.canSeeTask(boot.taskId) ? boot.taskId : null;
    focusStory(boot.storyId);
    /* UX ธ.ค. ข้อ 24 — เปิดลิงก์แท็บที่ไม่มี: แก้ที่อยู่แบบแทนที่ (ไม่เพิ่มประวัติ) ก่อนแถบแท็บรับหน้าเข้าแท็บ */
    if (boot.fixHash) { try { global.history.replaceState(global.history.state, '', global.location.pathname + global.location.search + buildHash()); } catch (e) { /* ใช้ syncHash ตามปกติ */ } }
  } else if (useLanding && land !== 'home') {
    /* Sprint 2C — หน้าแรกเป็นพอร์ตโฟลิโอหรือรายงานที่เลือกไว้ได้ ('portfolio:<id>' / 'report:<id>')
     * ของที่ถูกลบหรือหมดสิทธิ์เห็นแล้ว ตกกลับไปหน้าแรกเงียบ ๆ ไม่ใช่เปิดมาเจอหน้าว่าง */
    var lm = /^(portfolio|report):(.+)$/.exec(String(land));
    if (!lm) state.route = { type: land };
    else if (lm[1] === 'portfolio' && S.portfolio(lm[2])) {
      var lpf = S.portfolio(lm[2]);
      state.route = lpf.defaultTab && S.pfSavedView(lpf.id, lpf.defaultTab)
        ? { type: 'portfolio', id: lpf.id, view: 'list', sv: lpf.defaultTab } : { type: 'portfolio', id: lpf.id, view: 'list' };
    } else if (lm[1] === 'report' && feat('reports') && S.report(lm[2]) && S.canSeeReport(lm[2])) {
      state.route = { type: 'report', id: lm[2] };
    }
    if (state.route && hiddenRouteFlag(state.route)) state.route = { type: 'home' };     // หน้าแรกที่เลือกไว้ถูกซ่อนด้วยสวิตช์
  }
  /* ตรวจรอบ 2 (P5) — โหมดทีมที่ยังไม่ได้ตรวจว่าใครล็อกอิน: ไม่วาดข้อมูลองค์กรจากแคชใต้ประตูล็อกอิน
   * (เดิมวาดก่อนแล้วค่อยปิดทับ ข้อมูลของคนก่อนหน้าจึงอยู่ใน DOM) bootAccount วาดเองเมื่อรู้ผลแล้ว */
  if (!gatedBoot()) { renderAll(); noticeNewInbox(); }   // จำจำนวนที่ยังไม่อ่านตอนเปิดแอปไว้เป็นฐาน ไม่เด้งของเก่า
  bootAccount();

  /* เตือนกำหนดส่ง — ตอนเปิดแอปและทุกชั่วโมงที่เปิดค้างไว้ (ไม่มีเซิร์ฟเวอร์คอยปลุก)
   * หน่วงไว้นิดหนึ่งให้โหมดทีมโหลดข้อมูลส่วนกลางก่อน จะได้ไม่สร้างจากข้อมูลเก่าในเครื่อง */
  function runReminders() {
    try { S.checkDueReminders(); } catch (err) { console.error('เตือนกำหนดส่งไม่สำเร็จ', err); }
    /* 3b — งานเตือนรายงานสถานะวันศุกร์ (ทดสอบวันอื่นได้ด้วย Store.checkStatusReminders({ today: 'YYYY-MM-DD' })) */
    try { S.checkStatusReminders(); } catch (err2) { console.error('เตือนรายงานสถานะไม่สำเร็จ', err2); }
    /* 4a — เตือนอัปเดตสถานะเป้าหมาย (สัปดาห์ละครั้ง) และจุดกราฟความคืบหน้าของวันนี้ */
    if (feat('goals')) try { S.checkGoalReminders(); } catch (err3) { console.error('เตือนเป้าหมายไม่สำเร็จ', err3); }
  }
  setTimeout(runReminders, 2500);
  setInterval(runReminders, 3600 * 1000);
  global.Orbit.reminders = runReminders;

  /* 3a — อัตโนมัติตามเวลา (ใกล้ครบกำหนด เลยกำหนด ตามกำหนดเวลา และงานของฉัน)
   * ไม่มีเซิร์ฟเวอร์ ตรวจตอนเปิดแอปและทุก 5 นาที โหมดทีมตรวจเฉพาะตอนข้อมูลตรงกับส่วนกลางแล้ว
   * (ไม่มีของค้างส่ง) แล้วส่งขึ้นทันที คีย์ที่รันแล้วอยู่ใน db.autoFired เครื่องอื่นได้ไปตอนซิงก์จึงไม่รันซ้ำ
   * หน่วงแบบสุ่มนิดหนึ่ง สองเครื่องที่เปิดพร้อมกันจะได้ไม่ตรวจชนกันพอดี */
  function runAutoTick() {
    var sync = global.OrbitSync && global.OrbitSync.state;
    if (sync && sync.mode === 'team' && (sync.dirty || sync.status !== 'synced')) return 0;
    var n = 0;
    try { n = S.autoTick(); } catch (err) { console.error('อัตโนมัติตามเวลาไม่สำเร็จ', err); }
    if (n && sync && sync.mode === 'team') global.OrbitSync.flush();
    return n;
  }
  setTimeout(runAutoTick, 3000 + Math.floor(Math.random() * 4000));
  setInterval(runAutoTick, 5 * 60 * 1000);
  global.addEventListener('orbit:replaced', function () {
    setTimeout(runAutoTick, 1500 + Math.floor(Math.random() * 3000));
  });
  global.Orbit.autoTick = runAutoTick;

  if (S.storageKind === 'memory') {
    setTimeout(function () {
      toast(L('โหมดทดลอง — ข้อมูลจะหายเมื่อรีเฟรช กด “ดาวน์โหลดสำรอง” เพื่อเก็บงานไว้'));
    }, 700);
  }

  /* ตรวจเทคนิค D16 — เปิด Orbit สองแท็บในเบราว์เซอร์เดียวกัน
   * ทั้งสองแท็บเขียนสำเนาในเครื่องชุดเดียวกันทับกัน และส่งขึ้นส่วนกลางแข่งกัน จึงเตือนทั้งสองแท็บให้ใช้แท็บเดียว
   * ใช้ BroadcastChannel (ไม่มี = เบราว์เซอร์เก่า ข้ามไป) ไม่ปิดแท็บให้เอง เพราะผู้ใช้อาจกำลังพิมพ์อยู่ */
  (function () {
    if (typeof global.BroadcastChannel !== 'function') return;
    var me = Math.random().toString(36).slice(2), ch, $w = null;
    try { ch = new global.BroadcastChannel('orbit-tabs'); } catch (e) { return; }
    function warn() {
      if ($w) return;
      $w = document.createElement('div');
      $w.className = 'tab-warn';
      $w.setAttribute('role', 'alert');
      /* มีแถบแท็บของ Orbit แล้ว แนะนำให้เปิดหลายหน้าในแถบนั้นแทน */
      var tabsOn = global.OrbitTabs && global.OrbitTabs.enabled();
      $w.innerHTML = '<span>' + esc(L('Orbit เปิดอยู่ในอีกแท็บหนึ่งด้วย ใช้แท็บเดียวเพื่อไม่ให้งานที่แก้ชนกัน')) +
        (tabsOn ? ' ' + esc(L('ใช้แท็บของ Orbit ด้านบนแทนการเปิดหลายแท็บในเบราว์เซอร์')) : '') + '</span>' +
        '<button class="btn btn-sm" type="button">' + esc(L('เข้าใจแล้ว')) + '</button>';
      $w.querySelector('button').addEventListener('click', function () { $w.hidden = true; });
      document.body.appendChild($w);
    }
    ch.onmessage = function (ev) {
      var m = ev && ev.data;
      if (!m || m.id === me) return;
      if (m.t === 'hello') ch.postMessage({ t: 'here', id: me });
      if (m.t === 'hello' || m.t === 'here') warn();
    };
    ch.postMessage({ t: 'hello', id: me });
  })();


  /* QA-A — ปุ่มไอคอนล้วนที่มี title แต่ไม่มี aria-label: คัดลอกข้อความ title เป็น aria-label ให้โปรแกรมอ่านจอ
   * (ทำครั้งเดียวทั้งหน้าและทุกครั้งที่ DOM เปลี่ยน — title ผ่าน L() มาแล้ว จึงเป็นข้อความเดียวกัน) */
  (function () {
    function label(root) {
      if (!root || root.nodeType !== 1) return;
      var list = root.matches && root.matches('button[title],[role=button][title],a[title],select[title]') ? [root] : [];
      Array.prototype.forEach.call(root.querySelectorAll('button[title],[role=button][title],a[title],select[title]'), function (b) { list.push(b); });
      list.forEach(function (b) {
        if (!b.hasAttribute('aria-label') && !(b.textContent || '').trim()) b.setAttribute('aria-label', b.getAttribute('title'));
      });
    }
    var pend = false;
    function run() { pend = false; label(document.body); }
    label(document.body);
    new MutationObserver(function () { if (!pend) { pend = true; setTimeout(run, 60); } })
      .observe(document.body, { childList: true, subtree: true });
  })();

})(window);
