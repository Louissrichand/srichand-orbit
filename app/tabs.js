/* Orbit — แถบแท็บของแอป (แบบแอป Asana บนเดสก์ท็อป)
 *
 * แถบบาง ๆ บนสุดของหน้าจอ แต่ละแท็บถือหน้า (hash) ของตัวเอง เช่น #/project/p_x/list หรือ #/my-tasks
 * hash ใน URL ยังเป็นตัวจริงตัวเดียว: เปลี่ยนหน้าในแอป = เปลี่ยนหน้าของแท็บที่เปิดอยู่ · กดแท็บ = ตั้ง hash ของแท็บนั้น
 * แล้วให้ตัวรับ hashchange เดิมของ main.js วาดหน้าเหมือนวางลิงก์
 * ปุ่มย้อนกลับ/ไปข้างหน้าของเบราว์เซอร์: แต่ละแท็บมีประวัติของตัวเอง (histBack/histFwd ในหน่วยความจำ + ป้ายใน history.state)
 * ย้อนจนสุดประวัติของแท็บแล้วจะอยู่หน้าเดิม ไม่ข้ามไปหน้าของแท็บอื่น — ประวัติต่อแท็บหายเมื่อรีโหลดหน้า
 *
 * เก็บใน localStorage ของเครื่องนี้แยกต่อคน (orbit.apptabs.<รหัสผู้ใช้>) ไม่ใส่ในข้อมูลกลางของทีม — เป็นความสะดวกส่วนตัว
 * จอแคบ (≤600px) ไม่แสดงแถบและไม่จำหน้า ใช้แบบหน้าเดียวเหมือนเดิม · ปิดได้ที่ ตั้งค่า → การแสดงผล
 *
 * ส่วนบน (OrbitTabs.model) เป็นตรรกะล้วน ไม่แตะ DOM — เทสต์ใน Node ได้ (tests/unit/apptabs.test.js)
 * ส่วนล่าง (OrbitExt) เป็นหน้าจอ ทำงานเมื่อ main.js เรียกส่วนขยาย
 */
(function (global) {
  'use strict';

  var MAX = 15;
  var KEY = 'orbit.apptabs.';
  var HOME = '#/home';
  var seq = 0;

  function L(s, v) { return global.I18N ? global.I18N.t(s, v) : s; }

  /* ====================== โมเดล (ไม่แตะ DOM) ====================== */

  function newId() {
    seq++;
    return 'tb_' + Date.now().toString(36) + seq.toString(36) + Math.random().toString(36).slice(2, 5);
  }

  /** hash ที่ใช้ได้ต้องเป็นเส้นทางของแอป (#/…) ไม่ใช่ผลล็อกอินของ Microsoft (#code=…) หรือค่าแปลก ๆ
   *  ' ยอมให้มี: encodeURIComponent ไม่แปลง ' (ค้นหา "Q4's report" ได้ #/search/Q4's%20report) — hash ไม่เคยถูกใส่ลง HTML ตรง ๆ */
  function okHash(h) {
    return typeof h === 'string' && h.length < 2000 && /^#\/[^\s<>"`\\]*$/.test(h) &&
      !/(?:^|[&/])(?:code|error)=/.test(h);
  }
  function norm(h) {
    if (!okHash(h)) return HOME;
    return h === '#/' ? HOME : h;
  }

  /** หน้าเดียวกันไหม ไม่นับงานที่เปิดแผงค้างไว้ (/t_…) และความเห็น (/c_…) */
  function pageKey(h) {
    var seg = norm(h).replace(/^#\/?/, '').replace(/[?].*$/, '').split('/').filter(function (s) { return s !== ''; });
    while (seg.length && /^(t_|c_)/.test(seg[seg.length - 1])) seg.pop();
    return '#/' + (seg.length ? seg.join('/') : 'home');
  }

  function fresh(hash) {
    var t = { id: newId(), hash: norm(hash || HOME) };
    touch(t);
    return { v: 1, on: true, tabs: [t], active: t.id };
  }

  /** ข้อมูลที่อ่านจากเครื่องอาจเสีย/เก่า/ถูกแก้มือ — กรองให้เหลือเฉพาะที่ใช้ได้ เกินเพดานตัดทิ้ง */
  function sanitize(raw) {
    var m = fresh();
    if (!raw || typeof raw !== 'object') return m;
    var seen = {};
    var tabs = (Array.isArray(raw.tabs) ? raw.tabs : []).filter(function (t) {
      if (!t || typeof t.id !== 'string' || !/^[\w-]{1,40}$/.test(t.id) || seen[t.id] || !okHash(t.hash)) return false;
      seen[t.id] = true;
      return true;
    }).slice(0, MAX).map(function (t) { var o = { id: t.id, hash: norm(t.hash) }; if (typeof t.u === 'number' && isFinite(t.u)) o.u = t.u; return o; });
    if (tabs.length) {
      m.tabs = tabs;
      m.active = seen[raw.active] && tabs.some(function (t) { return t.id === raw.active; }) ? raw.active : tabs[0].id;
    }
    m.on = raw.on !== false;
    return m;
  }

  function idx(m, id) {
    for (var i = 0; i < m.tabs.length; i++) if (m.tabs[i].id === id) return i;
    return -1;
  }
  function get(m, id) { var i = idx(m, id); return i < 0 ? null : m.tabs[i]; }
  function active(m) { return get(m, m.active) || m.tabs[0]; }

  /** เปิดแท็บใหม่ — opts.at: 'end' (ปุ่ม +) | 'next' (ค่าเริ่มต้น: ต่อจากแท็บที่เปิดอยู่ เรียงตามลำดับที่เปิดจากแท็บเดียวกัน)
   *  opts.background = ไม่สลับไป · เต็มเพดานแล้วคืน null */
  function open(m, hash, opts) {
    opts = opts || {};
    if (m.tabs.length >= MAX) return null;
    var t = { id: newId(), hash: norm(hash) };
    var at;
    if (opts.at === 'end') at = m.tabs.length;
    else {
      var from = idx(m, m.active);
      var chain = m._chain && m._chain.from === m.active ? idx(m, m._chain.last) : -1;
      at = (chain > from ? chain : from) + 1;
      m._chain = { from: m.active, last: t.id };
    }
    m.tabs.splice(at, 0, t);
    touch(t);
    if (!opts.background) { m.active = t.id; m._chain = null; }
    return t;
  }

  /** ปิดแท็บ คืนรหัสแท็บที่เปิดอยู่หลังปิด — ปิดแท็บสุดท้ายแล้วเหลือแท็บหน้าแรกหนึ่งแท็บ */
  function close(m, id) {
    var i = idx(m, id);
    if (i < 0) return m.active;
    m.tabs.splice(i, 1);
    if (m._hist) delete m._hist[id];
    if (!m.tabs.length) {
      var h = { id: newId(), hash: HOME };
      m.tabs.push(h);
      m.active = h.id;
    } else if (m.active === id) {
      m.active = m.tabs[Math.min(i, m.tabs.length - 1)].id;    // แท็บทางขวา ไม่มีก็ทางซ้าย (แบบเบราว์เซอร์)
    }
    m._chain = null;
    return m.active;
  }

  function closeOthers(m, id) {
    var t = get(m, id);
    if (!t) return m.active;
    m.tabs = [t];
    m.active = t.id;
    m._chain = null;
    return m.active;
  }

  function closeRight(m, id) {
    var i = idx(m, id);
    if (i < 0) return m.active;
    var gone = m.tabs.slice(i + 1).some(function (t) { return t.id === m.active; });
    m.tabs = m.tabs.slice(0, i + 1);
    if (gone) m.active = id;
    m._chain = null;
    return m.active;
  }

  /** ทำซ้ำแท็บ วางไว้ข้างขวาแล้วสลับไปแท็บใหม่ (แบบเบราว์เซอร์) */
  function duplicate(m, id) {
    var i = idx(m, id);
    if (i < 0 || m.tabs.length >= MAX) return null;
    var t = { id: newId(), hash: m.tabs[i].hash };
    m.tabs.splice(i + 1, 0, t);
    m.active = t.id;
    m._chain = null;
    return t;
  }

  /** ย้ายแท็บไปตำแหน่ง to (นับหลังเอาตัวเองออกแล้ว) */
  function move(m, id, to) {
    var i = idx(m, id);
    if (i < 0) return false;
    var t = m.tabs.splice(i, 1)[0];
    to = Math.max(0, Math.min(m.tabs.length, to | 0));
    m.tabs.splice(to, 0, t);
    return i !== to;
  }

  function activate(m, id) {
    if (!get(m, id)) return false;
    if (m.active !== id) m._chain = null;
    m.active = id;
    touch(get(m, id));
    return true;
  }

  /** หน้าที่แท็บที่เปิดอยู่ไปถึง (เปลี่ยนหน้าในแอป) */
  function record(m, hash) {
    if (!okHash(hash)) return false;
    var a = active(m);
    if (!a || a.hash === hash) return false;
    a.hash = hash;
    touch(a);
    return true;
  }

  /* ---------- ประวัติย้อนกลับ/ไปข้างหน้าของแต่ละแท็บ (ในหน่วยความจำ ไม่จำลงเครื่อง) ----------
   * ประวัติของเบราว์เซอร์เป็นของทั้งหน้าต่าง กดย้อนกลับหลังสลับแท็บจะไปโดนหน้าของแท็บอื่น
   * แต่ละแท็บจึงจำหน้าที่เคยผ่านเอง: back = หน้าก่อน ๆ (ล่าสุดอยู่ท้าย) fwd = หน้าที่ย้อนออกมา */
  var HIST_MAX = 50;
  function hist(m, id) {
    m._hist = m._hist || {};
    return m._hist[id] || (m._hist[id] = { back: [], fwd: [] });
  }
  /** ไปหน้าใหม่ในแท็บนี้ (ไม่ใช่ย้อน/ไปข้างหน้า): หน้าเดิมเข้า back และล้าง fwd แบบเบราว์เซอร์ */
  function histPush(m, id, prev) {
    var h = hist(m, id);
    if (okHash(prev) && h.back[h.back.length - 1] !== prev) {
      h.back.push(prev);
      if (h.back.length > HIST_MAX) h.back.shift();
    }
    h.fwd = [];
  }
  /** ย้อนกลับในแท็บนี้: คืนหน้าที่จะไป (null = ต้นประวัติของแท็บแล้ว อยู่หน้าเดิม) */
  function histBack(m, id, cur) {
    var h = hist(m, id);
    if (!h.back.length) return null;
    if (okHash(cur)) h.fwd.push(cur);
    return h.back.pop();
  }
  function histFwd(m, id, cur) {
    var h = hist(m, id);
    if (!h.fwd.length) return null;
    if (okHash(cur)) h.back.push(cur);
    return h.fwd.pop();
  }

  /** แท็บที่อยู่หน้าเดียวกัน (ไม่นับงานที่เปิดแผงค้าง) — ให้แท็บที่เปิดอยู่ก่อน */
  function find(m, hash) {
    var k = pageKey(hash), a = active(m);
    if (a && pageKey(a.hash) === k) return a;
    return m.tabs.filter(function (t) { return pageKey(t.hash) === k; })[0] || null;
  }

  /* ---------- UX ธ.ค. ข้อ 10 — ลิงก์ที่เปิดเข้ามาใช้แท็บเดิม และแท็บเต็มปิดแท็บที่ไม่ได้ใช้นานที่สุด ----------
   * เดิมลิงก์งาน/โปรเจกต์ที่เปิดจากอีเมลหรือแชตเปิดแท็บใหม่ทุกครั้งที่มุมมองต่างจากแท็บที่มีอยู่ แท็บจึงงอกจนเต็ม 15 */
  var ENTITY = { project: 1, portfolio: 1, team: 1, goal: 1, profile: 1, saved: 1, tag: 1, form: 1 };
  /** "สิ่งเดียวกัน" ของหน้า เช่น #/project/p_x/board/t_1 → #/project/p_x (หน้าที่ไม่ผูกกับสิ่งใด = null) */
  function entityKey(h) {
    var seg = pageKey(h).replace(/^#\//, '').split('/');
    return ENTITY[seg[0]] && seg[1] ? '#/' + seg[0] + '/' + seg[1] : null;
  }
  /** แท็บที่อยู่หน้าเดียวกัน ไม่มีก็แท็บที่เปิดสิ่งเดียวกัน (โปรเจกต์เดียวกันคนละมุมมอง) — ให้แท็บที่เปิดอยู่ก่อน */
  function findSame(m, hash) {
    var hit = find(m, hash);
    if (hit) return hit;
    var ek = entityKey(hash), a = active(m);
    if (!ek) return null;
    if (a && entityKey(a.hash) === ek) return a;
    return m.tabs.filter(function (t) { return entityKey(t.hash) === ek; })[0] || null;
  }
  var lastUse = 0;
  /** ประทับเวลาใช้ล่าสุดของแท็บ (เพิ่มขึ้นเสมอ แม้เรียกติดกันในมิลลิวินาทีเดียว) */
  function touch(t) {
    if (!t) return;
    lastUse = Math.max(Date.now(), lastUse + 1);
    t.u = lastUse;
  }
  /** แท็บที่ไม่ได้ใช้นานที่สุด (ไม่นับแท็บที่เปิดอยู่) */
  function lru(m) {
    var c = m.tabs.filter(function (t) { return t.id !== m.active; });
    c.sort(function (a, b) { return (a.u || 0) - (b.u || 0); });
    return c[0] || null;
  }
  /** เปิดหน้าจากลิงก์: มีแท็บหน้าเดียวกัน/สิ่งเดียวกันอยู่แล้ว = สลับไปแท็บนั้นแล้วไปหน้าที่ลิงก์ชี้
   *  ไม่มี = เปิดแท็บใหม่ เต็มเพดานแล้วปิดแท็บที่ไม่ได้ใช้นานที่สุดก่อน
   *  คืน { tab, reused, closed } (closed = รหัสแท็บที่ถูกปิดเพื่อให้มีที่) */
  function openOrReuse(m, hash, opts) {
    var h = norm(hash), hit = findSame(m, h);
    if (hit) {
      if (m.active !== hit.id) m._chain = null;
      m.active = hit.id;
      hit.hash = h;
      touch(hit);
      return { tab: hit, reused: true, closed: null };
    }
    var closed = null;
    if (m.tabs.length >= MAX) {
      var old = lru(m);
      if (old) { closed = old.id; close(m, old.id); }
    }
    var t = open(m, h, opts);
    return { tab: t, reused: false, closed: closed };
  }

  function storageKey(userId) { return KEY + (userId || 'anon'); }

  function load(storage, userId) {
    try {
      var s = storage && storage.getItem(storageKey(userId));
      if (!s) { var m0 = fresh(); m0._new = true; return m0; }       // ยังไม่เคยใช้บนเครื่องนี้ — หน้าแรกที่เปิดกลายเป็นแท็บแรก
      return sanitize(JSON.parse(s));
    } catch (e) { return fresh(); }
  }

  function save(storage, userId, m) {
    if (forgotten) return false;        // ออกจากระบบแล้ว — ไม่เขียนแท็บกลับลงเครื่องจนกว่าจะโหลดหน้าใหม่
    try {
      storage.setItem(storageKey(userId), JSON.stringify({
        v: 1, on: m.on !== false, active: m.active,
        tabs: m.tabs.map(function (t) { return t.u ? { id: t.id, hash: t.hash, u: t.u } : { id: t.id, hash: t.hash }; })
      }));
      return true;
    } catch (e) { return false; }      // โหมดส่วนตัว/ที่เก็บเต็ม — ใช้ได้ต่อแค่ไม่จำ
  }

  /* ---------- ออกจากระบบ: ลืมแท็บในเครื่องจนกว่าจะโหลดหน้าใหม่ ----------
   * main.js ล้างข้อมูลแล้ววาดหน้าใหม่ก่อนพาไปหน้าออกจากระบบของ Microsoft (async) — ระหว่างนั้นห้ามเขียนแท็บกลับลงเครื่อง */
  var forgotten = false;
  function forget(storage) {
    forgotten = true;
    try {
      var ks = [];
      for (var i = 0; storage && i < storage.length; i++) { var k = storage.key(i); if (k && k.indexOf(KEY) === 0) ks.push(k); }
      ks.forEach(function (k) { storage.removeItem(k); });
    } catch (e) { /* ที่เก็บใช้ไม่ได้ — ไม่มีอะไรให้ลบ */ }
  }
  function isForgotten() { return forgotten; }

  /** ผลล็อกอินของ Microsoft ใน hash (#code=…&state=… / #error=… / #state=…) — แบบเดียวกับ authResponseInHash ใน main.js */
  function authHash(h) {
    h = h || '';
    return (/^#\/?(?:.*&)?(?:code|error)=/.test(h) && h.indexOf('state=') !== -1) || /^#\/?state=/.test(h);
  }

  /** เปิดแอป "เฉย ๆ" ไหม (ควรกลับไปแท็บที่ค้างไว้): ไม่มี hash · #/home ของแอปที่ติดตั้งที่ไม่ใช่รีเฟรช
   *  · กลับมาจากหน้าเข้าสู่ระบบของ Microsoft (#code=…) เพราะ hash เดิมหายไประหว่างทางแล้ว */
  function bareBoot(h, standaloneMode, navType) {
    h = h || '';
    if (authHash(h)) return true;
    if (!h || h === '#' || h === '#/') return true;
    return h === HOME && !!standaloneMode && navType !== 'reload';
  }

  /* ---------- ชื่อและไอคอนของแท็บจาก hash ---------- */

  var SIMPLE = {
    home: ['หน้าแรก', 'home'], mytasks: ['งานของฉัน', 'checkCircle'], inbox: ['กล่องแจ้งเตือน', 'bell'],
    calendar: ['ปฏิทินรวม', 'calendar'], projects: ['โปรเจกต์', 'grid'], portfolios: ['พอร์ตโฟลิโอ', 'grid'],
    teams: ['ทีม', 'users'], goals: ['เป้าหมาย', 'flag'], trash: ['ถังขยะ', 'trash'], workload: ['ภาระงาน', 'users'],
    timesheets: ['ไทม์ชีต', 'clock'], reports: ['รายงาน', 'chart'], pages: ['หน้า', 'note'], search: ['ค้นหา', 'search'],
    notfound: ['ไม่พบหน้านี้', 'alert']
  };

  function tabLabel(list, key) {
    var hit = (list || []).filter(function (x) { return x[0] === key; })[0];
    return hit ? (global.I18N && global.I18N.getLang() === 'en' && hit[2] ? hit[2] : L(hit[1])) : '';
  }
  function dec(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
  function gone() { return { title: L('ไม่พบหน้านี้'), icon: 'alert', gone: true }; }

  /** { title, icon, color, gone, noaccess } — S = Store, R = Render (ไม่มีก็ได้ ใช้ชื่อแท็บย่อยไม่ได้เท่านั้น)
   *  หน้าที่ถูกลบหรือหมดสิทธิ์: ชื่อกลาง ๆ ไม่บอกชื่อของที่มองไม่เห็น */
  function describe(hash, S, R) {
    var seg = norm(hash).replace(/^#\/?/, '').replace(/[?].*$/, '').split('/').filter(function (s) { return s !== ''; });
    while (seg.length && /^c_/.test(seg[seg.length - 1])) seg.pop();
    var taskId = seg.length && /^t_/.test(seg[seg.length - 1]) ? seg.pop() : null;
    var type = seg[0] || (taskId ? 'task' : 'home');
    R = R || {};
    try {
      if (type === 'task') {
        var tk = taskId && S.task(taskId);
        if (!tk || (S.canSeeTask && !S.canSeeTask(taskId))) return gone();
        return { title: tk.name || L('งาน'), icon: 'checkCircle' };
      }
      if (type === 'project' && seg[1]) {
        var p = S.project(seg[1]);
        if (!p) return gone();
        if (!S.projectAccess(p.id)) {
          return p.visibility === 'private' && (!S.isActive || S.isActive())
            ? { title: L('ไม่มีสิทธิ์เข้าถึง'), icon: 'lock', noaccess: true } : gone();
        }
        var key = seg[2] === 'pages' || seg[2] === 'embed' ? (seg[3] || seg[2]) : seg[2];
        if (!key) key = p.defaultTab || (S.viewAlias ? S.viewAlias(p.defaultView) : p.defaultView) || (S.shownViews ? S.shownViews(p.id)[0] : 'list');
        var tabs = S.projectTabs ? S.projectTabs(p.id) : [];
        var hit = tabs.filter(function (x) { return x.key === key; })[0];
        var sub = hit ? (hit.custom ? hit.label : L(hit.label)) : (key === 'pages' ? L('หน้า') : '');
        return { title: p.name + (sub ? ' - ' + sub : ''), color: p.color || '#4573D2', project: true };
      }
      if (type === 'portfolio' && seg[1]) {
        var pf = S.portfolio(seg[1]);
        if (!pf) return gone();
        var psv = seg[2] && seg[2].indexOf('pv_') === 0 && S.pfSavedView ? S.pfSavedView(pf.id, seg[2]) : null;
        var pl = psv ? psv.name : tabLabel(R.PF_TABS, seg[2] || 'list');
        return { title: pf.name + (pl ? ' - ' + pl : ''), color: pf.color || '#796eff', icon: 'grid' };
      }
      if (type === 'team' && seg[1]) {
        var tm = S.team(seg[1]);
        if (!tm || (S.canSeeTeam && !S.canSeeTeam(tm.id))) return gone();
        var tl = tabLabel(R.TEAM_TABS, seg[2] || 'overview');
        return { title: tm.name + (tl ? ' - ' + tl : ''), icon: 'users' };
      }
      if (type === 'goal' && seg[1]) {
        var g = S.goal(seg[1]);
        if (!g || (S.canSeeGoal && !S.canSeeGoal(g.id))) return gone();
        return { title: g.name || L('เป้าหมาย'), icon: 'flag' };
      }
      if (type === 'saved' && seg[1]) {
        var ss = S.savedSearch && S.savedSearch(seg[1]);
        return ss ? { title: ss.name, icon: 'search' } : gone();
      }
      if (type === 'search') {
        var q = seg[1] ? dec(seg[1]) : '';
        return { title: q ? L('ค้นหา: {q}', { q: q }) : L('ค้นหา'), icon: 'search' };
      }
      if (type === 'tag' && seg[1]) return { title: '#' + dec(seg[1]), icon: 'hash' };
      if (type === 'profile') {
        var u = seg[1] ? S.user(seg[1]) : (S.me && S.me());
        return u && (!S.canSeePerson || S.canSeePerson(u.id)) ? { title: u.name, icon: 'users' } : gone();
      }
      if ((type === 'pages' || type === 'page') && seg[1]) {
        var loc = S.pageLoc && S.pageLoc(seg[1]);
        if (!loc) return type === 'page' ? gone() : { title: L('หน้า'), icon: 'note' };
        /* หน้าส่วนตัวของคนอื่น (page.private) หรือหน้าในโปรเจกต์ที่เข้าไม่ได้ — ชื่อกลาง ๆ ไม่บอกชื่อเอกสาร */
        if (!S.canSeePage || !S.canSeePage(seg[1])) return gone();
        return { title: loc.page.title || L('หน้าใหม่'), icon: 'note' };
      }
      if (type === 'form' && seg[1]) {
        var fm = null;
        (S.db.projects || []).some(function (pp) {
          fm = (pp.forms || []).filter(function (f) { return f.id === seg[1]; })[0] || null;
          return !!fm;
        });
        return fm ? { title: fm.name || L('ฟอร์ม'), icon: 'text' } : gone();
      }
      if (type === 'report' && seg[1]) {
        var rp = S.report && S.report(seg[1]);
        if (!rp || (S.canSeeReport && !S.canSeeReport(rp.id))) return gone();
        return { title: rp.name || L('รายงาน'), icon: 'chart' };
      }
      if (type === 'admin') {
        var al = tabLabel(R.ADMIN_TABS, seg[1] || 'members');
        return { title: L('จัดการองค์กร') + (al ? ' - ' + al : ''), icon: 'shield' };
      }
      if (type === 'goals') return { title: L('เป้าหมาย'), icon: 'flag' };
      if (SIMPLE[type]) return { title: L(SIMPLE[type][0]), icon: SIMPLE[type][1], gone: type === 'notfound' };
    } catch (e) { /* ข้อมูลไม่ครบระหว่างโหลด — ใช้ชื่อกลาง ๆ */ }
    return { title: 'Orbit', icon: 'home' };
  }

  var model = {
    MAX: MAX, HOME: HOME, fresh: fresh, sanitize: sanitize, open: open, close: close, closeOthers: closeOthers,
    closeRight: closeRight, duplicate: duplicate, move: move, activate: activate, record: record, find: find,
    findSame: findSame, entityKey: entityKey, openOrReuse: openOrReuse, lru: lru,
    active: active, get: get, index: idx, pageKey: pageKey, okHash: okHash, load: load, save: save,
    storageKey: storageKey, describe: describe, hist: hist, histPush: histPush, histBack: histBack, histFwd: histFwd,
    forget: forget, isForgotten: isForgotten, authHash: authHash, bareBoot: bareBoot,
    _unforgetForTests: function () { forgotten = false; }
  };

  global.OrbitTabs = { model: model, enabled: function () { return false; }, isOn: function () { return true; },
    shortcutRows: function () { return []; } };

  /* ====================== หน้าจอ (ส่วนขยายของ main.js) ====================== */

  if (typeof document === 'undefined') return;

  global.OrbitExt = global.OrbitExt || [];
  global.OrbitExt.push(function (api) {
    var S = api.S, R = api.R, I = api.I, esc = api.esc;
    var m = null, uid = null, $bar = null, $menu = null, drag = null, booted = false;
    var scrolls = {};                     // ตำแหน่งเลื่อนของแต่ละแท็บ (ในหน่วยความจำ)
    var pendingScroll = null;
    var narrow = global.matchMedia ? global.matchMedia('(max-width: 600px)') : null;
    var store = (function () { try { return global.localStorage; } catch (e) { return null; } })();

    function userId() { return (S.db && S.db.currentUserId) || 'anon'; }
    function ensureModel() {
      var u = userId();
      if (m && uid === u) return m;
      uid = u;
      m = load(store, u);
      return m;
    }
    function persist() { if (m && !forgotten) save(store, uid, m); }
    function isOn() { return ensureModel().on !== false; }
    function enabled() {
      if (forgotten) return false;         // ออกจากระบบแล้ว: ไม่มีแถบ ไม่รับหน้า ไม่จำ (ตัวตั้งเวลาที่ค้างอยู่กลายเป็นไม่ทำอะไร)
      return isOn() && !(narrow && narrow.matches) && !document.body.classList.contains('gated');
    }
    function standalone() {
      try {
        return global.matchMedia('(display-mode: standalone)').matches ||
          global.matchMedia('(display-mode: window-controls-overlay)').matches || global.navigator.standalone === true;
      } catch (e) { return false; }
    }

    /* ---------- นำทาง ---------- */

    function viewEl() { return document.getElementById('view'); }
    function keepScroll() {
      var a = m && active(m), v = viewEl();
      if (!a || !v) return;
      var tw = v.querySelector('.tbl-wrap');
      scrolls[a.id] = { key: pageKey(a.hash), v: v.scrollTop, t: tw ? tw.scrollTop : 0 };
    }
    function applyScroll() {
      var p = pendingScroll;
      pendingScroll = null;
      var a = m && active(m), v = viewEl();
      if (!p || !a || p.id !== a.id || !v || p.key !== pageKey(location.hash)) return;
      var run = function () {
        v.scrollTop = p.v;
        var tw = v.querySelector('.tbl-wrap');
        if (tw) tw.scrollTop = p.t;
      };
      run();
      if (global.requestAnimationFrame) global.requestAnimationFrame(run);
    }

    /** ไปหน้าของแท็บที่เปิดอยู่ — ใช้ location.replace จะได้ไม่เป็นขั้น "ย้อนกลับ" เพิ่ม
     *  ตัวรับ hashchange ของ main.js อ่านแล้ววาดหน้าเหมือนเปิดลิงก์ */
    function navigateActive() {
      var a = active(m);
      var d = describe(a.hash, S, R);
      var target = d.gone ? '#/notfound' : a.hash;
      var sc = scrolls[a.id];
      pendingScroll = sc && sc.key === pageKey(a.hash) ? { id: a.id, key: sc.key, v: sc.v, t: sc.t } : null;
      api.closePops();
      closeMenu();
      if (location.hash === target) { stamp(curN || nextN()); render(); applyScroll(); return; }
      navKind = { kind: 'switch' };            // แทนที่รายการประวัติเดิม ตำแหน่งเดิม (ไม่เป็นขั้นย้อนกลับเพิ่ม)
      try { location.replace(target); } catch (e) { location.hash = target; }
    }

    /* ---------- ประวัติของเบราว์เซอร์ต่อแท็บ ----------
     * ทุกรายการในประวัติของเบราว์เซอร์ถูกติดป้าย { orbitTab, orbitN } (history.state) ว่าเป็นของแท็บไหน ลำดับที่เท่าไร
     * กดย้อนกลับ/ไปข้างหน้าแล้วไปโดนรายการของแท็บอื่น = ข้ามขอบแท็บ: ใช้ประวัติของแท็บที่เปิดอยู่เองแทน (histBack/histFwd)
     * ไม่มีหน้าก่อนหน้าในแท็บนี้แล้ว = อยู่หน้าเดิม */
    var curN = 0, navKind = null;
    function nextN() { var n = Date.now(); return n <= curN ? curN + 1 : n; }
    function stamp(n) {
      try {
        var st = global.history.state && typeof global.history.state === 'object' ? Object.assign({}, global.history.state) : {};
        st.orbitTab = m.active;
        st.orbitN = n;
        global.history.replaceState(st, '');
        curN = n;
      } catch (e) { /* เบราว์เซอร์ไม่ให้แก้ประวัติ — ใช้แบบเดิม */ }
    }
    global.addEventListener('popstate', function (e) {
      if (!enabled() || !booted) return;
      var s = e.state;
      if (!s || !s.orbitTab || typeof s.orbitN !== 'number') return;     // ไปหน้าใหม่ หรือรายการเก่าก่อนมีแท็บ
      ensureModel();
      var dir = s.orbitN < curN ? -1 : 1;
      if (s.orbitTab === m.active) { navKind = { kind: 'trav', dir: dir, n: s.orbitN }; return; }
      var a = active(m);
      var target = dir < 0 ? histBack(m, a.id, a.hash) : histFwd(m, a.id, a.hash);
      navKind = { kind: 'cross', n: s.orbitN };
      var to = target || a.hash;
      if (describe(to, S, R).gone) to = '#/notfound';
      if (location.hash === to) { stamp(s.orbitN); navKind = null; return; }
      try { location.replace(to); } catch (er) { location.hash = to; }
    });

    /** hashchange ของหน้าที่เพิ่งไปยังไม่มาถึง (กดเร็ว ๆ) — บันทึกเข้าแท็บที่เปิดอยู่ก่อนสลับ/เปิด/ปิดแท็บ
     *  ไม่งั้นเหตุการณ์ที่มาทีหลังจะไปลงแท็บใหม่แทน */
    function catchUp() {
      if (!adopted || !m || !enabled()) return;
      var a = active(m), h = location.hash;
      if (!okHash(h) || h === a.hash || h === '#/notfound') return;
      histPush(m, a.id, a.hash);
      record(m, h);
      stamp(nextN());
      persist();
    }

    function switchTo(id) {
      ensureModel();
      catchUp();
      if (id === m.active) { render(); return; }
      keepScroll();
      activate(m, id);
      persist();
      render();
      navigateActive();
    }

    function full() { api.toast(L('เปิดแท็บได้สูงสุด {n} แท็บ ปิดแท็บที่ไม่ใช้ก่อน', { n: MAX })); }

    function newTab(hash, background, at) {
      ensureModel();
      catchUp();
      if (!background) keepScroll();
      var t = open(m, hash || HOME, { background: !!background, at: at });
      if (!t) { full(); return null; }
      persist();
      render();
      if (!background) navigateActive();
      else flash(t.id);
      return t;
    }

    function closeTab(id) {
      ensureModel();
      catchUp();
      var wasActive = id === m.active;
      var onlyHome = m.tabs.length === 1;
      delete scrolls[id];
      close(m, id);
      persist();
      render();
      if (wasActive || onlyHome) navigateActive();
    }

    function flash(id) {
      var el = $bar && $bar.querySelector('[data-tab="' + id + '"]');
      if (!el) return;
      el.classList.add('at-flash');
      setTimeout(function () { el.classList.remove('at-flash'); }, 700);
    }

    /* ---------- วาดแถบ ---------- */

    function ensureBar() {
      if ($bar) return $bar;
      $bar = document.createElement('div');
      $bar.className = 'apptabs';
      $bar.id = 'appTabs';
      var app = document.querySelector('.app');
      document.body.insertBefore($bar, app || document.body.firstChild);
      $bar.addEventListener('click', onBarClick);
      $bar.addEventListener('auxclick', onBarAux);
      $bar.addEventListener('mousedown', function (e) { if (e.button === 1) e.preventDefault(); });   // ไม่ให้ปุ่มกลางเป็นโหมดเลื่อนอัตโนมัติ
      $bar.addEventListener('contextmenu', onBarMenu);
      $bar.addEventListener('keydown', onBarKey);
      $bar.addEventListener('pointerdown', onDragStart);
      /* แท็บมีความกว้างขั้นต่ำแล้ว (ไม่หดจนอ่านไม่ออก) — แท็บเกินแถบ = เลื่อนแนวนอน ล้อเมาส์แนวตั้งก็เลื่อนได้ */
      $bar.addEventListener('wheel', function (e) {
        var list = $bar.querySelector('.at-list');
        if (!list || list.scrollWidth <= list.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
        list.scrollLeft += e.deltaY;
        e.preventDefault();
      }, { passive: false });
      $bar.addEventListener('dblclick', function (e) {
        if (e.target === $bar || e.target.classList.contains('at-list')) newTab(HOME, false, 'end');     // ดับเบิลคลิกที่ว่าง = แท็บใหม่
      });
      return $bar;
    }

    var lastHtml = '';
    function render() {
      ensureModel();
      var on = enabled();
      document.body.classList.toggle('has-apptabs', on);
      if (!on) { if ($bar) { $bar.hidden = true; lastHtml = ''; } closeMenu(); return; }
      ensureBar();
      $bar.hidden = false;
      if (drag && drag.moving) return;          // กำลังลากอยู่ ไม่วาดทับ
      var h = '<div class="at-list" role="tablist" aria-label="' + esc(L('แท็บที่เปิดอยู่')) + '">';
      m.tabs.forEach(function (t) {
        var d = describe(t.hash, S, R), on1 = t.id === m.active;
        var mark = d.project
          ? '<span class="at-dot" style="background:' + esc(d.color) + '"></span>'
          : '<span class="at-ic">' + I(d.icon || 'home', 13) + '</span>';
        h += '<div class="at-item' + (on1 ? ' on' : '') + (d.gone || d.noaccess ? ' at-gone' : '') + '" data-tab="' + esc(t.id) + '" role="presentation">' +
          '<div class="at-tab" role="tab" id="at-' + esc(t.id) + '" aria-selected="' + on1 + '" tabindex="' + (on1 ? '0' : '-1') + '"' +
          (on1 ? ' aria-controls="view"' : '') + ' title="' + esc(d.title) + '">' + mark +
          '<span class="at-tt">' + esc(d.title) + '</span></div>' +
          '<button class="at-x" type="button" tabindex="-1" aria-label="' + esc(L('ปิดแท็บ {name}', { name: d.title })) + '" title="' +
          esc(L('ปิดแท็บ')) + ' (Alt+W)">' + I('close', 11) + '</button></div>';
      });
      h += '</div><button class="at-new" type="button" aria-label="' + esc(L('เปิดแท็บใหม่')) + '" title="' +
        esc(L('แท็บใหม่')) + ' (Alt+T)">' + I('plus', 14) + '</button>';
      if (h === lastHtml) return;
      var focusId = document.activeElement && $bar.contains(document.activeElement) && document.activeElement.closest('.at-item')
        ? document.activeElement.closest('.at-item').dataset.tab : null;
      $bar.innerHTML = h;
      lastHtml = h;
      if (focusId) {
        var f = $bar.querySelector('[data-tab="' + focusId + '"] .at-tab') || $bar.querySelector('.at-item.on .at-tab');
        if (f) f.focus();
      }
      var onEl = $bar.querySelector('.at-item.on');
      if (onEl && onEl.scrollIntoView) { try { onEl.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* เบราว์เซอร์เก่า */ } }
    }

    /* ---------- เมาส์บนแถบ ---------- */

    function itemOf(t) { var it = t && t.closest ? t.closest('.at-item') : null; return it && $bar.contains(it) ? it : null; }

    function onBarClick(e) {
      if (drag && drag.justMoved) { drag = null; return; }
      if (e.target.closest('.at-new')) { newTab(HOME, false, 'end'); return; }
      var it = itemOf(e.target);
      if (!it) return;
      if (e.target.closest('.at-x')) { e.stopPropagation(); closeTab(it.dataset.tab); return; }
      switchTo(it.dataset.tab);
    }
    function onBarAux(e) {
      if (e.button !== 1) return;
      var it = itemOf(e.target);
      if (!it) return;
      e.preventDefault();
      closeTab(it.dataset.tab);                 // ปุ่มกลางบนแท็บ = ปิด (แบบเบราว์เซอร์)
    }

    /* ---------- ลากสลับลำดับ (pointer events ใช้ได้ทั้งเมาส์และปากกา) ---------- */

    function onDragStart(e) {
      if (e.button !== 0 || e.target.closest('.at-x, .at-new')) return;
      var it = itemOf(e.target);
      if (!it) return;
      drag = { id: it.dataset.tab, x0: e.clientX, moving: false, el: it, pid: e.pointerId };
      document.addEventListener('pointermove', onDragMove);
      document.addEventListener('pointerup', onDragEnd);
      document.addEventListener('pointercancel', onDragEnd);
    }
    function onDragMove(e) {
      if (!drag) return;
      if (!drag.moving) {
        if (Math.abs(e.clientX - drag.x0) < 6) return;
        drag.moving = true;
        drag.el.classList.add('at-drag');
        $bar.classList.add('at-dragging');
      }
      var items = Array.prototype.slice.call($bar.querySelectorAll('.at-item')).filter(function (x) { return x !== drag.el; });
      var before = null;
      for (var i = 0; i < items.length; i++) {
        var r = items[i].getBoundingClientRect();
        if (e.clientX < r.left + r.width / 2) { before = items[i]; break; }
      }
      var list = $bar.querySelector('.at-list');
      if (before) { if (drag.el.nextSibling !== before) list.insertBefore(drag.el, before); }
      else if (list.lastChild !== drag.el) list.appendChild(drag.el);
    }
    function onDragEnd() {
      document.removeEventListener('pointermove', onDragMove);
      document.removeEventListener('pointerup', onDragEnd);
      document.removeEventListener('pointercancel', onDragEnd);
      if (!drag) return;
      if (!drag.moving) { drag = null; return; }
      var order = Array.prototype.map.call($bar.querySelectorAll('.at-item'), function (x) { return x.dataset.tab; });
      move(m, drag.id, order.indexOf(drag.id));
      persist();
      drag.el.classList.remove('at-drag');
      $bar.classList.remove('at-dragging');
      drag = { justMoved: true };              // คลิกที่ตามมาหลังปล่อยเมาส์ไม่นับเป็นการสลับแท็บ
      setTimeout(function () { if (drag && drag.justMoved) drag = null; }, 0);
      lastHtml = '';
      render();
    }

    /* ---------- เมนูคลิกขวา ---------- */

    function closeMenu() {
      if ($menu) { $menu.remove(); $menu = null; }
    }
    function openMenu(id, x, y) {
      closeMenu();
      api.closePops();
      var i = idx(m, id);
      var items = [['close', 'ปิด'], ['others', 'ปิดแท็บอื่น', m.tabs.length < 2], ['right', 'ปิดแท็บทางขวา', i >= m.tabs.length - 1],
        ['dup', 'ทำซ้ำแท็บ', m.tabs.length >= MAX]];
      $menu = document.createElement('div');
      $menu.className = 'pop at-menu';
      $menu.setAttribute('role', 'menu');
      $menu.innerHTML = items.map(function (it) {
        return '<button type="button" role="menuitem" class="at-mi" data-k="' + it[0] + '"' + (it[2] ? ' disabled' : '') + '>' +
          esc(L(it[1])) + '</button>';
      }).join('');
      $menu.dataset.tab = id;
      document.body.appendChild($menu);
      var w = $menu.offsetWidth, h = $menu.offsetHeight;
      $menu.style.left = Math.max(4, Math.min(x, global.innerWidth - w - 4)) + 'px';
      $menu.style.top = Math.max(4, Math.min(y, global.innerHeight - h - 4)) + 'px';
      $menu.addEventListener('click', onMenuClick);
      $menu.addEventListener('keydown', function (e) {
        var bs = Array.prototype.slice.call($menu.querySelectorAll('.at-mi:not([disabled])'));
        var k = bs.indexOf(document.activeElement);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          bs[(k + (e.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length].focus();
        } else if (e.key === 'Escape' || e.key === 'Tab') {
          e.preventDefault();
          closeMenu();
          var t = $bar && $bar.querySelector('[data-tab="' + id + '"] .at-tab');
          if (t) t.focus();
        }
      });
      var first = $menu.querySelector('.at-mi:not([disabled])');
      if (first) first.focus();
    }
    function onMenuClick(e) {
      var b = e.target.closest('.at-mi');
      if (!b || b.disabled) return;
      var id = $menu.dataset.tab, k = b.dataset.k;
      closeMenu();
      ensureModel();
      if (k === 'close') { closeTab(id); return; }
      var before = m.active;
      if (k === 'others') closeOthers(m, id);
      else if (k === 'right') closeRight(m, id);
      else if (k === 'dup') { keepScroll(); if (!duplicate(m, id)) { full(); return; } }
      persist();
      render();
      if (m.active !== before || k === 'dup') navigateActive();
    }
    function onBarMenu(e) {
      var it = itemOf(e.target);
      if (!it) return;
      e.preventDefault();
      openMenu(it.dataset.tab, e.clientX, e.clientY);
    }
    document.addEventListener('mousedown', function (e) {
      if ($menu && !$menu.contains(e.target)) closeMenu();
    }, true);
    global.addEventListener('resize', closeMenu);
    global.addEventListener('blur', closeMenu);

    /* ---------- คีย์บอร์ดในแถบ (ลูกศรเลื่อนโฟกัส Enter/Space เปิด Delete ปิด) ---------- */

    function onBarKey(e) {
      var it = itemOf(e.target);
      if (!it || !e.target.classList.contains('at-tab')) return;
      var tabs = Array.prototype.slice.call($bar.querySelectorAll('.at-tab'));
      var k = tabs.indexOf(e.target), to = -1;
      if (e.key === 'ArrowRight') to = (k + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') to = (k - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') to = 0;
      else if (e.key === 'End') to = tabs.length - 1;
      if (to >= 0) {
        e.preventDefault();
        tabs.forEach(function (t, i) { t.setAttribute('tabindex', i === to ? '0' : '-1'); });
        tabs[to].focus();
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); switchTo(it.dataset.tab); return; }
      if (e.key === 'Delete') { e.preventDefault(); closeTab(it.dataset.tab); return; }
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault();
        var r = e.target.getBoundingClientRect();
        openMenu(it.dataset.tab, r.left, r.bottom + 2);
      }
    }

    /* ---------- คีย์ลัดทั้งแอป ----------
     * Alt+T / Alt+W ใช้ได้ทุกที่ · Ctrl+T/W/Tab เป็นของเบราว์เซอร์ จึงใช้เฉพาะตอนเปิดเป็นแอปที่ติดตั้ง (display-mode: standalone) */
    function cycle(dir) {
      ensureModel();
      var i = idx(m, m.active);
      switchTo(m.tabs[(i + dir + m.tabs.length) % m.tabs.length].id);
    }
    global.addEventListener('keydown', function (e) {
      if (!enabled() || e.defaultPrevented) return;
      if (document.getElementById('gate') && !document.getElementById('gate').hidden) return;
      /* หน้าต่างเปิดอยู่ = ไม่สลับ/ปิดแท็บใต้หน้าต่าง · กำลังพิมพ์ = ไม่แย่ง Alt+T/W (บน Mac Option+T/W คือพิมพ์ † ∑) */
      var bk = document.getElementById('modalBackdrop');
      if (bk && bk.classList.contains('open')) return;
      var tg = e.target || {};
      var typing = ['INPUT', 'TEXTAREA', 'SELECT'].indexOf(tg.tagName) >= 0 || !!tg.isContentEditable;
      var code = e.code || '';
      var alt = e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
      var ctl = (e.ctrlKey || e.metaKey) && !e.altKey;
      var keys = S.pref ? S.pref('shortcuts') !== false : true;
      if (alt && keys && !typing && code === 'KeyT') { e.preventDefault(); newTab(HOME, false, 'end'); return; }
      if (alt && keys && !typing && code === 'KeyW') { e.preventDefault(); closeTab(m.active); return; }
      if (!standalone() || !ctl) return;
      if (code === 'KeyT' && !e.shiftKey) { e.preventDefault(); newTab(HOME, false, 'end'); return; }
      if (code === 'KeyW' && !e.shiftKey) { e.preventDefault(); closeTab(m.active); return; }
      if (code === 'Tab' || code === 'PageDown' || code === 'PageUp') {
        e.preventDefault();
        cycle(code === 'PageUp' || (code === 'Tab' && e.shiftKey) ? -1 : 1);
      }
    }, true);

    /* ---------- Ctrl/⌘+คลิก หรือคลิกปุ่มกลาง ที่ลิงก์ในแอป = เปิดในแท็บใหม่เบื้องหลัง ---------- */

    function curPage() { return pageKey(location.hash || HOME); }
    function navHash(target, middle) {
      if (!target || !target.closest) return null;
      if (target.closest('#appTabs, .at-menu')) return null;
      var a = target.closest('a[href^="#/"]');
      if (a) return a.getAttribute('href');
      var el = target.closest('[data-act]');
      if (!el) return null;
      var d = el.dataset, id = d.id, enc = encodeURIComponent;
      switch (d.act) {
        case 'go': {
          var rt = d.route;
          if (!rt || d.mtf) return null;      // ชิปบนหน้าแรกที่ตั้งตัวกรองงานของฉัน (data-mtf) — เปิดหน้าเดิมตามปกติ
          if (['project', 'portfolio', 'goal', 'team', 'profile'].indexOf(rt) >= 0) return id ? '#/' + rt + '/' + id : null;
          return /^[a-z]+$/.test(rt) ? '#/' + rt : null;
        }
        case 'go-project-view': return id ? '#/project/' + id + (d.view ? '/' + d.view : '') : null;
        case 'pf-open': return id ? (d.kind === 'portfolio' ? '#/portfolio/' : '#/project/') + id : null;
        case 'go-team': return id ? '#/team/' + id : null;
        case 'go-goal': return id ? '#/goal/' + id : null;
        case 'go-goals': return '#/goals/' + (d.v || 'company');
        case 'go-profile': return id ? '#/profile/' + id : null;
        case 'go-tag': return d.tag ? '#/tag/' + enc(d.tag) : null;
        case 'open-ss': return id ? '#/saved/' + id : null;
        case 'sb-page': return id ? '#/page/' + id : null;
        case 'go-trash': return '#/trash';
        case 'go-inbox': return '#/inbox';
        case 'go-form': return id ? '#/form/' + id : null;
        case 'open-task':
          /* Ctrl+คลิกแถวงาน = เลือกทีละแถวอยู่แล้ว (ไม่แย่ง) ปุ่มกลางเปิดแท็บใหม่ได้ทุกที่ */
          if (!middle && el.closest('.tr, .card, .row, .g-lrow.g-task, .g-bar, .g-ms')) return null;   // ธ.ค. 2026 — แถว/แท่งในแกนต์ก็เลือกหลายงานได้
          return id && /^t_/.test(id) ? curPage() + '/' + id : null;
        default: return null;
      }
    }
    function interceptOpen(e, middle) {
      if (!enabled()) return;
      var h = navHash(e.target, middle);
      if (!h || !okHash(h)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      newTab(h, true);
    }
    /* ฟังที่ window ช่วง capture จะได้มาก่อนตัวรับคลิกของ main.js (ซึ่งจะเปลี่ยนหน้า/ปิดแผงงาน) */
    global.addEventListener('click', function (e) {
      if (e.button === 0 && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) interceptOpen(e, false);
    }, true);
    global.addEventListener('auxclick', function (e) {
      if (e.button === 1) interceptOpen(e, true);
    }, true);
    global.addEventListener('mousedown', function (e) {
      if (e.button === 1 && enabled() && navHash(e.target, true)) e.preventDefault();   // ไม่ให้ปุ่มกลางเข้าโหมดเลื่อนอัตโนมัติ
    }, true);

    /* ---------- ตามหน้าที่เปลี่ยน ---------- */

    var adopted = false;                  // รู้แล้วว่าหน้าที่เปิดอยู่เป็นของแท็บไหน (ตอนเปิดแอป / หลังเข้าสู่ระบบ / หลังสลับผู้ใช้)
    function onHash() {
      var k = navKind;
      navKind = null;
      if (!enabled() || !booted) return;
      ensureModel();
      if (!adopted) { render(); return; }  // ยังไม่ได้รับหน้าเข้าแท็บ (เช่นเพิ่งพ้นหน้าเข้าสู่ระบบ) — adoptOnce ทำต่อ
      var a = active(m), h = location.hash;
      if (!okHash(h)) { render(); return; }
      if (k && k.kind === 'trav') {                     // ย้อน/ไปข้างหน้าในแท็บเดียวกัน
        if (h !== a.hash) { if (k.dir < 0) histBack(m, a.id, a.hash); else histFwd(m, a.id, a.hash); }
        curN = k.n;
      } else if (k && (k.kind === 'cross' || k.kind === 'switch')) {
        stamp(k.kind === 'cross' ? k.n : (curN || nextN()));
      } else if (h !== a.hash) {                        // ไปหน้าใหม่ในแท็บนี้
        histPush(m, a.id, a.hash);
        stamp(nextN());
      }
      if (record(m, h)) persist();
      render();
      applyScroll();
    }
    global.addEventListener('hashchange', onHash);

    /** hash ปัจจุบัน (ลิงก์ที่เปิดมา หน้าเริ่มต้น หรือหน้าที่รีเฟรช) อยู่แท็บไหน ไม่มีก็เปิดแท็บใหม่ */
    function adopt() {
      var h = location.hash;
      if (!okHash(h)) return;
      if (m._new) { delete m._new; record(m, h); }
      /* UX ธ.ค. ข้อ 10 — ลิงก์เดิม/โปรเจกต์เดิมใช้แท็บเดิม · เต็มเพดานปิดแท็บที่ไม่ได้ใช้นานที่สุด */
      else if (!openOrReuse(m, h, { at: 'next' }).tab) record(m, h);
      persist();
    }

    /* ---------- เปิดแอปเฉย ๆ: กลับไปแท็บที่เปิดค้างไว้ ----------
     * "เฉย ๆ" = ไม่มี hash เลย หรือ #/home เฉพาะแอปที่ติดตั้ง (start_url) และไม่ใช่รีเฟรช
     * ในเบราว์เซอร์ #/home ที่พิมพ์/คั่นไว้เอง = ตั้งใจไปหน้าแรก (เช่นรันชุดทดสอบซิงก์จาก #/home)
     * ตั้งหน้าเริ่มต้นเป็นหน้าอื่นไว้เอง (ตั้งค่า → ทั่วไป) = หน้านั้นเปิดในแท็บของมัน
     * โหมดทีม (มีหน้าเข้าสู่ระบบ): ยังไม่รู้ว่าใครจะเข้า ไม่ใช้แท็บของคนที่ค้างในเครื่อง — รอเข้าสู่ระบบแล้วใช้แท็บของคนที่เข้าจริง */
    var bootHash = location.hash || '';
    var willGate = !!(api.gatedBoot && api.gatedBoot());
    var bootBare = (function () {
      var nt = null;
      try {
        var nav = global.performance && global.performance.getEntriesByType ? (global.performance.getEntriesByType('navigation') || [])[0] : null;
        nt = nav ? nav.type : null;
      } catch (e) { /* เบราว์เซอร์เก่า */ }
      return bareBoot(bootHash, standalone(), nt);
    })();
    var pendingRestore = willGate && bootBare;

    /** แท็บที่เปิดค้างไว้ของคนที่ใช้อยู่ ถ้าควรกลับไป (ไม่ใช่หน้าแรก ยังเปิดได้ ไม่ได้ตั้งหน้าเริ่มต้นอื่น) */
    function restorable() {
      ensureModel();
      if (m._new) return null;
      var land = S.pref ? S.pref('landing') : null;
      if (land && land !== 'home') return null;
      var a = active(m);
      if (!a || a.hash === HOME || !okHash(a.hash) || describe(a.hash, S, R).gone) return null;
      return a;
    }

    /* ใช้ replaceState: ไม่ยิง hashchange ก่อนแอปพร้อม */
    (function restoreAtBoot() {
      try {
        if (willGate || !bootBare || authHash(bootHash) || !enabled()) return;   // ผลล็อกอินใน hash: ปล่อยให้ MSAL อ่านก่อน
        var a = restorable();
        if (a) global.history.replaceState(global.history.state, '', location.pathname + location.search + a.hash);
      } catch (e) { /* ใช้หน้าเริ่มต้นตามปกติ */ }
    })();

    /** รับหน้าที่เปิดอยู่เข้าแท็บครั้งเดียว — เรียกตอนเปิดแอป และเมื่อหน้าเข้าสู่ระบบหาย/เปลี่ยนผู้ใช้ (หลัง main.js เขียน hash แล้ว) */
    function adoptOnce() {
      if (adopted || !booted || !enabled()) return;
      adopted = true;
      ensureModel();
      if (pendingRestore) {
        pendingRestore = false;
        if (restorable()) { navigateActive(); render(); return; }
      }
      adopt();
      stamp(nextN());
      render();
    }

    setTimeout(function () {
      booted = true;
      adoptOnce();
      render();
    }, 0);

    /* หลังวาดหน้า: ชื่อแท็บอาจเปลี่ยน (เปลี่ยนชื่อโปรเจกต์ ลบ หมดสิทธิ์) และอาจเปลี่ยนผู้ใช้ (สลับผู้ใช้ทดสอบ/ล็อกอิน)
     * ตอนนี้ hash ยังเป็นของเดิม (main.js เขียน hash หลังวาด) จึงรอรอบถัดไปก่อนรับหน้าเข้าแท็บ */
    api.after(function () {
      if (!booted) return;
      var before = uid;
      ensureModel();
      if (before && before !== uid) adopted = false;
      if (!adopted) setTimeout(adoptOnce, 0);
      render();
    });
    if (narrow) {
      var onNarrow = function () {
        closeMenu();
        render();
        if (enabled() && booted && adopted) { ensureModel(); if (record(m, location.hash)) persist(); render(); }
        else setTimeout(adoptOnce, 0);
      };
      if (narrow.addEventListener) narrow.addEventListener('change', onNarrow); else if (narrow.addListener) narrow.addListener(onNarrow);
    }
    /* หน้าเข้าสู่ระบบขึ้น/หาย — body.gated เปลี่ยน · หายแล้ว (เข้าสู่ระบบสำเร็จ) รับหน้าเข้าแท็บของคนที่เข้าจริง */
    if (global.MutationObserver) {
      var wasGated = document.body.classList.contains('gated');
      new MutationObserver(function () {
        var g = document.body.classList.contains('gated');
        if (g === wasGated) return;
        wasGated = g;
        if (g) adopted = false;
        render();
        if (!g) setTimeout(adoptOnce, 0);
      }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }

    /* ---------- หน้า "ไม่พบหน้านี้" (แท็บของหน้าที่ถูกลบหรือหมดสิทธิ์เข้าถึง) ---------- */
    api.route('notfound', {
      parse: function () { return { type: 'notfound' }; },
      hash: function () { return ['notfound']; },
      body: function () {
        return '<div class="empty noaccess at-notfound"><div class="big">' + I('alert', 28) + '</div>' +
          '<p><b>' + esc(L('ไม่พบหน้านี้')) + '</b></p><p>' +
          esc(L('หน้านี้อาจถูกลบไปแล้ว หรือคุณไม่มีสิทธิ์เข้าถึงแล้ว')) + '</p>' +
          '<button class="btn" data-act="go" data-route="home">' + esc(L('ไปหน้าแรก')) + '</button></div>';
      }
    });

    /* ---------- ตั้งค่า → การแสดงผล ---------- */
    api.act(function (act) {
      if (act !== 'set-apptabs') return false;
      ensureModel();
      m.on = !isOn();
      persist();
      adopted = false;
      if (enabled()) { booted = true; adoptOnce(); }
      render();
      api.openModal(api.settingsModal('display'), true);
      return true;
    });

    global.OrbitTabs.enabled = enabled;
    global.OrbitTabs.isOn = isOn;
    global.OrbitTabs.standalone = standalone;
    global.OrbitTabs.open = function (h, bg) { return newTab(h, bg); };
    global.OrbitTabs.close = function (id) { closeTab(id || ensureModel().active); };
    global.OrbitTabs.state = function () { return ensureModel(); };
    /** ออกจากระบบ (โหมดทีม): ลบแท็บที่จำไว้ในเครื่องทั้งหมด — มีคำค้นหา/แท็ก/ชื่อหน้าอยู่ในนั้น */
    global.OrbitTabs.forget = function () {
      forget(store);                       // ลบ orbit.apptabs.* และห้ามเขียนกลับจนกว่าจะโหลดหน้าใหม่
      m = null; uid = null; scrolls = {}; adopted = false; pendingRestore = false; pendingScroll = null; navKind = null;
      closeMenu();
      document.body.classList.remove('has-apptabs');
      if ($bar) { $bar.hidden = true; $bar.innerHTML = ''; lastHtml = ''; }
    };
    global.OrbitTabs.shortcutRows = function () {
      if (!enabled()) return [];
      return [
        ['Alt + T', L('เปิดแท็บใหม่ (แถบแท็บด้านบน)')],
        ['Alt + W', L('ปิดแท็บที่เปิดอยู่')],
        ['Ctrl + ' + L('คลิก') + ' / ' + L('คลิกปุ่มกลาง'), L('เปิดโปรเจกต์ งาน หรือหน้าในแท็บใหม่เบื้องหลัง')],
        ['← / →', L('เลื่อนระหว่างแท็บ (เมื่อโฟกัสอยู่ที่แถบแท็บ) Enter เปิด Delete ปิด')],
        ['Ctrl + T / Ctrl + W', L('แท็บใหม่ / ปิดแท็บ (เฉพาะแอปที่ติดตั้ง)')],
        ['Ctrl + Tab / Ctrl + Shift + Tab', L('แท็บถัดไป / ก่อนหน้า (เฉพาะแอปที่ติดตั้ง)')]
      ];
    };
  });
})(window);
