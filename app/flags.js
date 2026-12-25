/* Orbit — สวิตช์ปิดฟีเจอร์ (kill switch) และเลขรุ่น
 *
 * โหลดเป็นไฟล์แรกสุด ไม่พึ่งไฟล์อื่น (อ่าน OrbitConfig ตอนเรียกใช้ ไม่ใช่ตอนโหลด)
 *
 * ลำดับความสำคัญของค่า:  flags.json ที่ราก repo (ดึงสดทุกครั้งที่เปิดแอป)
 *                        > config.js (OrbitConfig.flags) > ค่าเริ่มต้นในไฟล์นี้ (DEFAULTS)
 *
 * ถ้าฟีเจอร์ไหนพังหลัง deploy เจ้าของแก้ flags.json บน GitHub บรรทัดเดียว เช่น  "gantt": false
 * ผู้ใช้เปิดแอปครั้งถัดไปจะเห็น "ปิดใช้งานชั่วคราว" แทนฟีเจอร์นั้น โดยไม่ต้องแก้โค้ด */
(function (global) {
  'use strict';

  /* ต้องตรงกับ VERSION ใน sw.js (มีเทสต์เช็กให้) */
  var VERSION = 'v10';

  var DEFAULTS = { automations: true, gantt: true, portfolios: true, asanaImport: true, mcpWrites: true,
    /* ฟีเจอร์ที่ซ่อนไว้เพราะทีมยังไม่ได้ใช้ (ธ.ค. 2026) — ไม่ขึ้นในเมนู แถบข้าง หรือแท็บเลย ข้อมูลเดิมยังอยู่ครบ
     * เปิดคืนได้โดยตั้งค่าเป็น true ใน flags.json */
    embeds: false, timesheets: false, workload: false, goals: false, reports: false, teams: false, forms: false,
    taskExtras: false, approvals: false, taskTypes: false };
  /* สวิตช์ที่ปิดเพราะเลือกซ่อน ไม่ใช่เพราะพัง — ข้อความบอกผู้ใช้ต่างกัน */
  var HIDDEN = ['embeds', 'timesheets', 'workload', 'goals', 'reports', 'teams', 'forms', 'taskExtras', 'approvals', 'taskTypes'];
  var LABELS = {
    automations: ['อัตโนมัติ', 'Automations'], gantt: ['Gantt', 'Gantt'], portfolios: ['พอร์ตโฟลิโอ', 'Portfolios'],
    asanaImport: ['นำเข้าจาก Asana', 'Asana import'], embeds: ['สื่อฝัง', 'Embeds'],
    /* ส่วนขยาย Claude (mcp/) อ่าน flags.json เองก่อนเขียนทุกครั้ง — false = Claude อ่านได้อย่างเดียว (ดู docs/MCP.md) */
    mcpWrites: ['Claude แก้ข้อมูล (MCP)', 'Claude edits (MCP)'],
    timesheets: ['ไทม์ชีตและการบันทึกเวลา', 'Timesheets and time tracking'], workload: ['ภาระงาน', 'Workload'],
    goals: ['เป้าหมาย', 'Goals'], reports: ['รายงาน', 'Reports'], teams: ['หน้าทีม', 'Team pages'],
    forms: ['ฟอร์ม', 'Forms'], taskExtras: ['ถูกใจ · รวมงานซ้ำ · แปลงเป็นโปรเจกต์', 'Likes · merge duplicates · convert to project'],
    /* ปิด = งานขออนุมัติเดิมทำตัวเหมือนงานทั่วไป (ดู approvalsOn ใน store.js) */
    approvals: ['งานขออนุมัติ', 'Approvals'],
    /* ปิด = ไม่มีตัวเลือกชนิดงานในแผงงาน และไม่มี "ชนิดงานและสถานะ" ในเมนูโปรเจกต์ (หมุดหมายยังใช้ได้จากเมนู ⋯ ของงาน) */
    taskTypes: ['ชนิดงาน (ตัวเลือกชนิดในแผงงาน · ชนิดกำหนดเอง)', 'Task types (type picker · custom types)']
  };
  var KEY = 'orbit.flags';
  var remote = null;

  function clean(o) {
    var out = {};
    if (!o || typeof o !== 'object') return out;
    var src = o.flags && typeof o.flags === 'object' ? o.flags : o;
    Object.keys(src).forEach(function (k) { if (typeof src[k] === 'boolean') out[k] = src[k]; });
    return out;
  }

  function cfg() { return (global.OrbitConfig && global.OrbitConfig.flags) || {}; }

  function on(name) {
    if (remote && typeof remote[name] === 'boolean') return remote[name];
    var c = cfg();
    if (typeof c[name] === 'boolean') return c[name];
    return DEFAULTS[name] !== false;          // ไม่รู้จักชื่อ = เปิด ไม่ปิดของที่ไม่ได้ตั้งใจปิด
  }

  function all() {
    var o = {};
    Object.keys(DEFAULTS).forEach(function (k) { o[k] = on(k); });
    return o;
  }

  function lang() {
    try { return global.I18N && global.I18N.getLang && global.I18N.getLang() === 'en' ? 1 : 0; } catch (e) { return 0; }
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function label(name) { var l = LABELS[name]; return l ? l[lang()] : name; }

  function hiddenByChoice(name) { return HIDDEN.indexOf(name) >= 0; }

  /** กล่องแทนฟีเจอร์ที่ถูกปิด */
  function offCard(name) {
    var en = lang();
    if (hiddenByChoice(name)) {
      return '<div class="err-card off" role="status"><div class="err-ic">&#9208;</div><div class="err-body"><b>' +
        esc(label(name)) + ' — ' + (en ? 'hidden' : 'ซ่อนอยู่') + '</b><p>' +
        (en ? 'The team does not use this feature yet, so it is hidden to keep Orbit simple. Existing data is kept, and an admin can turn it back on.'
            : 'ทีมยังไม่ได้ใช้ฟีเจอร์นี้ จึงซ่อนไว้ให้แอปดูง่ายขึ้น ข้อมูลเดิมยังอยู่ครบ และผู้ดูแลเปิดคืนได้') + '</p></div></div>';
    }
    return '<div class="err-card off" role="status"><div class="err-ic">&#9208;</div><div class="err-body"><b>' +
      esc(label(name)) + ' — ' + (en ? 'temporarily unavailable' : 'ปิดใช้งานชั่วคราว') + '</b><p>' +
      (en ? 'The admin turned this feature off while it is being fixed. Everything else works as usual.'
          : 'ผู้ดูแลปิดฟีเจอร์นี้ไว้ระหว่างแก้ไข ส่วนอื่นของแอปใช้งานได้ตามปกติ') + '</p></div></div>';
  }

  /** ปิดอยู่หรือไม่ ถ้าปิดจะเรียก notify(ข้อความ) ให้ (ใช้กับปุ่ม/เมนูที่ไม่มีหน้าให้โชว์กล่อง) */
  function blocked(name, notify) {
    if (on(name)) return false;
    if (notify) {
      notify(label(name) + ' — ' + (hiddenByChoice(name) ? (lang() ? 'hidden' : 'ซ่อนอยู่')
        : (lang() ? 'temporarily unavailable' : 'ปิดใช้งานชั่วคราว')));
    }
    return true;
  }

  function store(v) { try { global.localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* ไม่เป็นไร */ } }

  function apply(next) {
    var a = JSON.stringify(all());
    remote = next;
    if (JSON.stringify(all()) !== a) {
      try { global.dispatchEvent(new CustomEvent('orbit:flags')); } catch (e) { /* เบราว์เซอร์เก่า */ }
    }
  }

  function load() {
    /* ค่าที่ดึงได้ครั้งก่อน ใช้ต่อได้ถ้าออฟไลน์ */
    try { remote = clean(JSON.parse(global.localStorage.getItem(KEY))); } catch (e) { remote = null; }
    var loc = global.location;
    if (typeof global.fetch !== 'function' || !loc || !/^https?:$/.test(loc.protocol)) return;
    global.fetch('flags.json?_=' + Date.now(), { cache: 'no-store', credentials: 'same-origin' }).then(function (r) {
      if (r.status === 404) { try { global.localStorage.removeItem(KEY); } catch (e) { /* ไม่เป็นไร */ } apply(null); return null; }
      return r.ok ? r.json() : null;
    }).then(function (j) {
      if (!j || typeof j !== 'object') return;
      var c = clean(j);
      store(c);
      apply(c);
    }).catch(function () { /* ออฟไลน์/ไฟล์เสีย — ใช้ค่าเดิม */ });
  }

  global.ORBIT_VERSION = VERSION;
  global.OrbitFlags = { on: on, all: all, offCard: offCard, blocked: blocked, label: label, load: load, version: VERSION,
    _clean: clean };
  load();
})(window);
