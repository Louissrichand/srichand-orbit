/* Orbit — ตัวจัดการซิงก์กับส่วนกลาง
 *
 * นโยบายที่ใช้:
 *  - แก้อะไรก็เห็นผลทันทีในเครื่อง แล้วค่อยส่งขึ้นหลังหยุดพิมพ์
 *  - ถามหางานใหม่จากเพื่อนร่วมทีมเป็นระยะ ถ้าเราไม่มีของค้างส่งจึงดึงมาทับ
 *  - ถ้าชนกัน (412) โหลดรุ่นล่าสุดแล้วรวมงานของสองฝั่งทีละรายการ (Store.mergeDocs) แล้วส่งใหม่
 *  - รวมไม่ได้ (ไม่มีฐานให้เทียบ หรือชนซ้ำหลายรอบ) จึงหยุดแล้วถามผู้ใช้ ไม่ตัดสินใจแทน
 */
(function (global) {
  'use strict';

  var S = global.Store;
  var C = global.OrbitCloud;
  var A = global.OrbitAuth;
  var cfg = global.OrbitConfig || {};

  var state = {
    mode: 'local',      // local | team
    status: 'idle',     // idle | loading | syncing | synced | offline | conflict | error
    lastSync: null,
    error: null,
    dirty: false,
    bgDirty: false     // D4 — มีแค่งานเบื้องหลังส่วนตัวค้าง (ส่งแบบรวบ)
  };

  var listeners = [];
  var pushTimer = null;
  var bgTimer = null;        // D4 — ส่งงานเบื้องหลังที่ค้างนาน
  var pollTimer = null;
  var pushing = false;
  var queued = false;
  var inflight = null;
  /* ตรวจเทคนิค D7 — นับจำนวนครั้งที่แก้ ส่งเสร็จแล้วจะถือว่า "บันทึกครบ" เฉพาะเมื่อไม่มีการแก้ใหม่ระหว่างส่ง */
  var rev = 0;
  /* ตรวจเทคนิค D4 — ไฟล์กลางรุ่นที่ข้อมูลในเครื่องต่อยอดมา (ข้อความ JSON) ใช้เป็นฐานตอนรวมงานเมื่อชนกัน */
  var base = null;
  var MERGE_TRIES = 3;

  /* ตรวจเทคนิค D5 — ไฟล์กลางมาจากแอปรุ่นใหม่กว่าเครื่องนี้
   * ถ้ารับมาใช้ ตัวเติมค่าของรุ่นเก่าจะตัดช่องที่ไม่รู้จักทิ้งแล้วส่งทับขึ้นไป จึงหยุดส่งจนกว่าจะโหลดหน้าใหม่ */
  var OUTDATED_MSG = 'มี Orbit รุ่นใหม่กว่าที่เครื่องนี้เปิดอยู่ กรุณาโหลดหน้าใหม่ (F5) ก่อนทำงานต่อ งานของคุณยังเก็บอยู่ในเครื่อง';
  function tooNew(doc) { return !!(doc && doc.version && S.SCHEMA && doc.version > S.SCHEMA); }
  function markOutdated() {
    state.outdated = true;
    set('error', { error: OUTDATED_MSG });
    showOutdatedBanner();
  }
  /* D5 — ป้ายค้างบนสุดของหน้า (ป้ายซิงก์บอกแค่ "ซิงก์ไม่สำเร็จ" คนมักไม่กดดู) พร้อมปุ่มโหลดหน้าใหม่
   * สร้างด้วย DOM ตรง ๆ (ไม่ใช้ innerHTML/สไตล์ในบรรทัด) ใช้คลาสปุ่มเดิมของแอป */
  function showOutdatedBanner() {
    var doc = global.document;
    if (!doc || !doc.body || doc.getElementById('orbit-outdated')) return;
    var L = global.I18N ? global.I18N.t : function (s) { return s; };
    var bar = doc.createElement('div');
    bar.id = 'orbit-outdated';
    bar.className = 'orbit-outdated';
    bar.setAttribute('role', 'alert');
    var txt = doc.createElement('span');
    txt.textContent = L('มีเวอร์ชันใหม่ กรุณารีเฟรช') + ' — ' + L(OUTDATED_MSG);
    var btn = doc.createElement('button');
    btn.className = 'btn btn-sm btn-primary';
    btn.textContent = L('โหลดหน้าใหม่');
    btn.addEventListener('click', function () { global.location.reload(); });
    bar.appendChild(txt);
    bar.appendChild(btn);
    var s = bar.style;
    s.position = 'fixed'; s.top = '0'; s.left = '0'; s.right = '0'; s.zIndex = '9999';
    s.display = 'flex'; s.gap = '12px'; s.alignItems = 'center'; s.justifyContent = 'center';
    s.padding = '8px 16px'; s.background = '#fff4d6'; s.color = '#5c4300'; s.borderBottom = '1px solid #e6c766';
    s.fontSize = '14px';
    doc.body.appendChild(bar);
  }
  /** ใช้ไฟล์กลางที่โหลดมาแทนข้อมูลในเครื่อง แล้วจำรุ่นนั้นไว้เป็นฐาน คืน false ถ้าไฟล์มาจากแอปรุ่นใหม่กว่า */
  function applyRemote(res) {
    if (tooNew(res.db)) { markOutdated(); return false; }
    var g = guard(res);
    S.replaceDb(g ? g.doc : res.db);
    C.useETag(res.meta && res.meta.eTag);
    if (g && g.changed) {
      /* H3 — คืนบันทึกผู้ดูแลที่ไฟล์กลางลบทิ้ง/จดการแจ้งเตือนสิทธิ์: ฐานคือไฟล์ที่รับมาจริง แล้วส่งของเราขึ้นไป */
      setBase(g.remoteJson, res.meta && res.meta.eTag);
      schedulePush();
    } else {
      setBase(S.snapshotJSON(), res.meta && res.meta.eTag);
    }
    return true;
  }

  /* H3 — ตรวจการเปลี่ยนสิทธิ์ในไฟล์กลางเทียบกับรุ่นตั้งต้น (Store.guardRemote) ก่อนใช้
   * ไม่มีรุ่นตั้งต้น (เปิดครั้งแรกในเครื่องนี้) = เทียบไม่ได้
   * บันทึกผู้ดูแล/การแจ้งเตือนในเครื่องรวมเข้าไฟล์กลางเฉพาะเมื่อข้อมูลในเครื่องเป็นสำเนาของไฟล์นี้ (localIsOrgCopy) */
  function localIsOrgCopy() {
    if (base || readPending()) return true;
    var me = A && A.profile ? A.profile() : null;
    var owner = null;
    try { owner = global.localStorage.getItem('orbit.teamCache'); } catch (e) { owner = null; }
    return !!(me && owner && owner === me.id);
  }
  function guard(res, normalized) {
    if (!S.guardRemote || !res || !res.db) return null;
    try {
      var remote = normalized || S.normalizeDoc(res.db);
      var rj = JSON.stringify(remote);
      var by = res.meta && res.meta.lastModifiedBy && res.meta.lastModifiedBy.user;
      var g = S.guardRemote(baseDoc(), remote, { by: by ? (by.displayName || by.email || null) : null, localIsOrg: localIsOrgCopy() });
      g.remoteJson = rj;
      /* ผู้ดูแลที่เปิดอยู่เห็นทันที (รายการเต็มอยู่ที่ Store.permAlerts() ในแท็บสิทธิ์และความปลอดภัย) */
      if (g.alerts.length && S.isAdmin && S.isAdmin() && global.Orbit && global.Orbit.toast) {
        var L = global.I18N ? global.I18N.t : function (s) { return s; };
        var n = g.alerts.length;
        setTimeout(function () {
          global.Orbit.toast(L('พบการเปลี่ยนสิทธิ์ในไฟล์กลางที่ไม่มีบันทึกผู้ดูแลรองรับ {n} รายการ — ตรวจและย้อนกลับได้ที่ จัดการองค์กร → สิทธิ์และความปลอดภัย', { n: n }));
        }, 0);
      }
      return g;
    } catch (e) {
      console.error('Orbit: ตรวจการเปลี่ยนสิทธิ์ไม่สำเร็จ', e);
      return null;
    }
  }

  /* ฐานของการรวมเก็บใน IndexedDB ด้วย รีโหลดกลางคัน (เช่นเข้าสู่ระบบหมดอายุ) แล้วยังรวมแบบสามทางได้
   * ไม่มีฐาน = รวมสองทางด้วยเวลาแก้ไขรายรายการ (_m) และป้ายลบ (deletedIds) แทนการถามผู้ใช้ */
  function setBase(json, tag) {
    base = json;
    if (S.kv) S.kv.set('base', { eTag: tag || null, json: json });
  }
  function baseDoc() { try { return base ? JSON.parse(base) : null; } catch (e) { return null; } }

  /** รวมไฟล์กลางรุ่นนี้เข้ากับของในเครื่อง (ยังต้องส่งขึ้นต่อ) แล้วรับ eTag ในจังหวะเดียวกัน */
  function mergeRemote(res) {
    var remote = S.normalizeDoc(res.db);
    var rj = JSON.stringify(remote);
    var at = res.meta && Date.parse(res.meta.lastModifiedDateTime);
    var g = guard(res, JSON.parse(rj));                  // H3 — ตรวจก่อนรวม (ใช้ฐานเดียวกับการรวม)
    if (g) remote = g.doc;
    if (g && g.changed && !pushing) schedulePush();
    var merged = S.mergeDocs(baseDoc(), JSON.parse(S.snapshotJSON()), remote,
      { mineAt: S.lastEditAt ? S.lastEditAt() : 0, theirsAt: at || 0 });
    S.replaceDb(merged);
    C.useETag(res.meta && res.meta.eTag);
    setBase(rj, res.meta && res.meta.eTag);
    state.lastMerge = Date.now();
  }

  function onChange(fn) { listeners.push(fn); }
  function emit() { listeners.forEach(function (f) { f(state); }); }
  function set(status, extra) {
    state.status = status;
    if (extra) Object.keys(extra).forEach(function (k) { state[k] = extra[k]; });
    emit();
  }

  /* ---------- งานที่ค้างส่ง ต้องรอดข้ามการรีโหลด ----------
   * ข้อมูลในเครื่องบันทึกลง localStorage ทุกครั้งอยู่แล้ว แต่ "ยังไม่ได้ส่งขึ้น" อยู่แค่ในหน่วยความจำ
   * ถ้าการเข้าสู่ระบบหมดอายุแล้วต้องไปหน้า Microsoft แอปจะโหลดใหม่ เปิดมาแล้วดึงของกลางทับ งานที่ค้างหาย
   * จึงจดไว้ในเครื่องว่ามีงานค้างส่ง พร้อมรุ่นของไฟล์กลาง (eTag) ที่งานนั้นต่อยอดมา และเป็นของใคร */
  var PENDING = 'orbit.sync.pending';

  function readPending() {
    try { return JSON.parse(global.localStorage.getItem(PENDING) || 'null'); } catch (e) { return null; }
  }
  function markPending() {
    if (readPending()) return;                 // จดรุ่นตั้งต้นไว้ครั้งแรกเท่านั้น
    var p = A.profile();
    try {
      global.localStorage.setItem(PENDING, JSON.stringify({ base: C.eTag || null, who: p ? p.id : null, at: Date.now() }));
    } catch (e) { /* ที่เก็บเต็มหรือโหมดส่วนตัว ทำได้แค่ในหน่วยความจำ */ }
  }
  function clearPending() {
    try { global.localStorage.removeItem(PENDING); } catch (e) { /* ไม่เป็นไร */ }
  }

  /** เริ่มโหมดทีม: ดึงของกลางมาก่อน ถ้ายังไม่มีไฟล์ก็สร้างฐานข้อมูลองค์กรเปล่า */
  function start() {
    state.mode = 'team';
    state.dirty = false;                // ของค้างจริงจดไว้ใน PENDING (รอดข้ามการรีโหลด)
    state.bgDirty = false;
    base = null;
    set('loading');
    var pend = readPending();
    var me = A.profile();
    // งานค้างของคนอื่นในเครื่องเดียวกัน (สลับบัญชี) ไม่เอามาปน
    if (pend && me && pend.who && pend.who !== me.id) { clearPending(); pend = null; }
    /* D1 — ตัวตนมาจากบัญชีที่ล็อกอิน ตั้งไว้ก่อนรับไฟล์กลาง ไฟล์กลางจะได้ไม่มีทางเปลี่ยนว่าเราเป็นใคร */
    if (me && S.setIdentity) S.setIdentity(me.id);
    var conflictAtStart = false, pushAfter = false;

    return (S.kv ? S.kv.get('base') : Promise.resolve(null)).then(function (saved) {
      return C.load().then(function (res) {
        if (res && res.db) {
          if (tooNew(res.db)) { conflictAtStart = 'outdated'; return null; }
          if (pend) {
            /* มีงานค้างส่งจากรอบก่อน (เช่น เข้าสู่ระบบหมดอายุกลางคัน)
             * ไฟล์กลางยังเป็นรุ่นเดิม = ไม่มีใครแก้ระหว่างนั้น ส่งของเราขึ้นได้เลย
             * มีคนแก้แล้ว = รวมกับของเราแบบสามทาง (ฐานจาก IndexedDB ถ้าตรงกับรุ่นที่จดไว้ ไม่งั้นรวมสองทาง) แล้วส่ง
             * เดิมกรณีหลังขึ้นหน้าต่างข้อมูลชนกันทุกครั้ง ทั้งที่ส่วนใหญ่รวมกันได้ */
            state.dirty = true;
            pushAfter = true;
            if (saved && saved.json && saved.eTag && saved.eTag === pend.base) base = saved.json;
            if (pend.base && res.meta.eTag === pend.base) {
              C.useETag(res.meta.eTag);
              if (!base) base = JSON.stringify(S.normalizeDoc(res.db));
              return null;
            }
            mergeRemote(res);
            return null;
          }
          /* H3 — ฐานที่จำไว้จากรอบก่อน (IndexedDB) ใช้เทียบหาการเปลี่ยนสิทธิ์ที่เกิดระหว่างที่เครื่องนี้ไม่ได้เปิด */
          if (!base && saved && saved.json) base = saved.json;
          applyRemote(res);
          return null;
        }
        /* ยังไม่เคยมีไฟล์กลาง — ตั้งต้นด้วยฐานข้อมูลองค์กรเปล่า ไม่ยกข้อมูลตัวอย่างในเครื่องขึ้นไป
         * (เดิมยกของในเครื่องขึ้นไป ทำให้คน/โปรเจกต์ตัวอย่างไปปนอยู่ในรายชื่อจริงของทีม)
         * ใส่เฉพาะคนที่ล็อกอินอยู่ตอนนี้ แล้วค่อยส่งขึ้นไป */
        S.replaceDb(S.emptyOrgDb());
        if (me) S.adoptIdentity(me);
        var ej = S.snapshotJSON();
        return C.push(ej).then(function () { setBase(ej, C.eTag); clearPending(); });
      });
    }).then(function () {
      /* ตรวจรอบ 2 D10 — ผู้ดูแลลบบัญชีนี้ออกจาก Orbit แล้ว: ไม่สร้างกลับ ไม่ส่งอะไรขึ้น ล้างสำเนาองค์กรในเครื่อง */
      var gone = A.profile();
      if (gone && S.isRemovedUser && S.isRemovedUser(gone.id)) {
        clearPending(); base = null;
        if (S.kv) S.kv.del('base');
        S.wipeLocal();
        throw new Error(REMOVED_MSG);
      }
      S.setRemoteSave(schedulePush);
      var p = A.profile();
      if (p) {
        /* ทำให้คนที่ล็อกอินเป็นสมาชิกจริง — ต้องเสียบตัวส่งก่อน (เดิมเรียกก่อน คนใหม่จึงไม่ถูกส่งขึ้นจนกว่าจะแก้อะไรสักอย่าง
         * ระหว่างนั้นรับไฟล์กลางมาทับแล้วตัวเองหายจากรายชื่อ) คนเดิมแค่ประทับเวลาเข้าใช้ รวบไปกับการส่งครั้งถัดไป */
        if (S.user(p.id) && S.bgCall) S.bgCall(function () { S.adoptIdentity(p); });
        else S.adoptIdentity(p);
      }
      if (conflictAtStart === 'outdated') {
        state.dirty = !!pend;
        markOutdated();
        return true;
      }
      startPolling();
      if (pushAfter) {
        clearTimeout(pushTimer);
        return doPush().then(function () { return true; });
      }
      if (!state.dirty) set('synced', { lastSync: Date.now(), error: null });
      return true;
    }).catch(function (e) {
      // เข้าที่เก็บกลางไม่ได้ ต้องไม่ทำเหมือนกำลังซิงก์อยู่ ไม่งั้นผู้ใช้เข้าใจผิดว่างานถูกเก็บแล้ว
      var msg = describe(e);
      state.mode = 'local';
      S.setRemoteSave(null);
      clearInterval(pollTimer);
      set('error', { error: msg });
      // ส่งต่อเป็นข้อความที่คนอ่านรู้เรื่อง ไม่ใช่ 'Graph 403'
      var wrapped = new Error(msg);
      wrapped.cause = e;
      wrapped.authExpired = !!(e && e.authExpired);
      throw wrapped;
    });
  }

  var REMOVED_MSG = 'บัญชีนี้ถูกผู้ดูแลระบบนำออกจาก Orbit แล้ว ถ้าต้องใช้งานต่อ กรุณาติดต่อผู้ดูแลระบบให้เพิ่มกลับ';

  function describe(e) {
    if (!e) return 'ไม่ทราบสาเหตุ';
    if (e.authExpired) return 'การเข้าสู่ระบบหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง';
    if (e.status === 403) return 'บัญชีนี้ไม่มีสิทธิ์เข้าถึงที่เก็บข้อมูล';
    if (e.status === 404) return 'ไม่พบไซต์หรือโฟลเดอร์ที่ตั้งค่าไว้';
    if (e.status === 401) return 'สิทธิ์หมดอายุ ลองเข้าสู่ระบบใหม่';
    return e.message || String(e);
  }

  /** หน่วงไว้ก่อนส่ง เพื่อไม่ให้พิมพ์ทีละตัวแล้วยิงขึ้นทุกครั้ง
   *  opts.bg = งานเบื้องหลังส่วนตัว (D4) — ไม่ส่งทันที รวบไปกับการแก้จริงครั้งถัดไป หรือส่งเองเมื่อค้างนาน
   *  (เดิมเปิดดูงาน เปลี่ยนมุมมอง หรือตัวจับเวลาเตือนทำงาน ก็ส่งไฟล์ทั้งก้อน ทำให้เกิด 412 ตลอดเวลาเมื่อใช้หลายคน) */
  function schedulePush(opts) {
    if (state.mode !== 'team') return;
    rev++;
    markPending();
    if (opts && opts.bg) {
      state.bgDirty = true;
      if (!bgTimer && !pushTimer) {
        bgTimer = setTimeout(function () {
          bgTimer = null;
          if (state.mode === 'team' && !pushTimer && (state.status === 'synced' || state.status === 'syncing')) doPush();
        }, cfg.bgPushMs || 120000);
      }
      return;
    }
    state.dirty = true;
    if (state.outdated) { emit(); return; }               // D5 — ไม่ส่งจนกว่าจะโหลดแอปรุ่นใหม่
    if (state.status === 'expired') { emit(); return; }   // รอเข้าสู่ระบบใหม่ งานเก็บในเครื่องไว้แล้ว
    if (state.status !== 'conflict') set('syncing');
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { pushTimer = null; doPush(); }, cfg.pushDelayMs || 1500);
  }

  /* ส่งขึ้นจริง คืนสัญญาที่ได้ true เมื่อสำเร็จ false เมื่อไม่สำเร็จ
   * ไม่โยน error ออกไป เพราะถูกเรียกจากตัวจับเวลาด้วย
   * แต่ต้องบอกผลได้ เพราะตอนออกจากระบบต้องรู้ว่าบันทึกทันหรือยัง */
  function doPush() {
    if (state.mode !== 'team') return Promise.resolve(true);
    /* ตรวจเทคนิค D6 — ระหว่างข้อมูลชนกัน (หรือแอปเก่ากว่าไฟล์กลาง) งานยังไม่ได้ส่ง ต้องตอบว่า "ไม่สำเร็จ"
     * เดิมตอบ true ทำให้ออกจากระบบต่อไปได้ ล้างเครื่องเป็นข้อมูลตัวอย่าง แล้วข้อมูลตัวอย่างนั้นอาจถูกส่งทับของกลาง */
    if (state.status === 'conflict' || state.outdated) return Promise.resolve(false);
    if (pushing) { queued = true; return inflight || Promise.resolve(true); }
    pushing = true;
    clearTimeout(bgTimer); bgTimer = null;

    var sent = rev, json = S.snapshotJSON();
    if (!checkUpload(json)) { pushing = false; set('error', { error: INVALID_MSG }); return Promise.resolve(false); }
    inflight = C.push(json).then(function () {
      return pushed(sent, json);
    }, function (e) {
      if (e && e.conflict) return mergeAndPush(0);
      return pushFailed(e);
    });
    return inflight;
  }

  /** ส่งสำเร็จ — json คือสิ่งที่อยู่บนไฟล์กลางตอนนี้ */
  function pushed(sent, json) {
    pushing = false;
    retryDone();                 // D19
    setBase(json, C.eTag);
    if (S.saveBackup) S.saveBackup(json, C.eTag);      // ข้อ 10 — เก็บรุ่นที่ส่งแล้วไว้ในเครื่อง 5 รุ่น
    if (rev === sent) {
      state.dirty = false;
      state.bgDirty = false;
      clearPending();
      set('synced', { lastSync: Date.now(), error: null });
    } else {
      /* D7 — มีการแก้ใหม่ระหว่างส่ง ยังไม่ถือว่าบันทึกครบ ตัวจับเวลาของการแก้ครั้งนั้นจะส่งต่อเอง
       * จดฐานของงานค้างใหม่เป็นรุ่นที่เพิ่งส่ง ไม่งั้นรีโหลดแล้วจะเห็นเป็นข้อมูลชนกันทั้งที่ไม่มีใครแก้ */
      clearPending();
      markPending();
    }
    if (queued) { queued = false; return doPush(); }
    return true;
  }

  /* ข้อ 10 — ตรวจเอกสารก่อนส่งขึ้น ไม่ผ่าน = ไม่ส่ง งานยังอยู่ในเครื่อง ขึ้นข้อความ และจดลงบันทึกในเครื่อง */
  var INVALID_MSG = 'ข้อมูลในเครื่องไม่ผ่านการตรวจความถูกต้อง จึงยังไม่ส่งขึ้นส่วนกลาง งานยังอยู่ในเครื่องนี้ กรุณาแจ้งผู้ดูแลระบบ';
  function checkUpload(json) {
    if (!S.validateUpload) return true;
    var v = S.validateUpload(json, base);
    if (v.ok) { state.invalid = null; return true; }
    state.invalid = v.errors;
    S.logSyncProblem('upload-blocked', v.errors);
    return false;
  }

  function pushFailed(e) {
    pushing = false;
    if (e && e.conflict) {
      set('conflict');
    } else if (e && e.authExpired) {
      /* หมดอายุ: งานยังอยู่ในเครื่องและจดไว้แล้วว่าค้างส่ง กดเข้าสู่ระบบใหม่แล้วจะส่งต่อเอง */
      set('expired', { error: describe(e) });
    } else if (!global.navigator.onLine) {
      set('offline', { error: null });
      scheduleRetry(e);
    } else {
      set('error', { error: describe(e) });
      scheduleRetry(e);
    }
    return false;
  }

  /* ตรวจรอบ 2 D19 — ส่งไม่สำเร็จ (429/503/เน็ตหลุด/เซิร์ฟเวอร์ล่ม) ลองใหม่เองแบบเว้นห่างขึ้นเรื่อย ๆ
   * เคารพ Retry-After ที่ Graph ส่งมา (cloud.js แนบไว้ที่ e.retryAfterMs) และไม่เกิน 5 นาทีต่อรอบ
   * เดิมค้าง error จนกว่าจะมีการแก้ครั้งถัดไป ระหว่างนั้น dirty = true ทำให้หยุดดึงงานของเพื่อนด้วย
   * ไม่ลองใหม่: ชนกัน (ถามผู้ใช้แล้ว) หมดอายุ (รอเข้าสู่ระบบ) แอปเก่ากว่าไฟล์ และข้อมูลไม่ผ่านการตรวจ (ส่งซ้ำก็ไม่ผ่าน) */
  var retryTimer = null, retryN = 0;
  function scheduleRetry(e) {
    if (state.mode !== 'team' || state.outdated || state.invalid) return;
    clearTimeout(retryTimer);
    var base = cfg.retryBaseMs || 5000;
    var ms = Math.min(base * Math.pow(2, retryN), cfg.retryMaxMs || 300000);
    if (e && e.retryAfterMs > ms) ms = e.retryAfterMs;
    retryN++;
    state.retryAt = Date.now() + ms;
    retryTimer = setTimeout(function () {
      retryTimer = null;
      if (state.mode !== 'team' || pushing) return;
      if (state.status === 'error' || state.status === 'offline') doPush();
    }, ms);
  }
  function retryDone() { clearTimeout(retryTimer); retryTimer = null; retryN = 0; state.retryAt = null; }

  /* ตรวจเทคนิค D4 — ได้ 412 = มีเพื่อนส่งขึ้นไปก่อน ไม่ถามผู้ใช้ให้เลือกทิ้งงานของใคร
   * โหลดรุ่นล่าสุด รวมกับงานในเครื่องทีละรายการ (Store.mergeDocs) แล้วส่งใหม่ ลองได้ MERGE_TRIES ครั้ง
   * ไม่มีฐาน (เช่นรีโหลดแล้ว IndexedDB ใช้ไม่ได้) ก็ยังรวมได้แบบสองทางด้วย _m/deletedIds
   * ชนซ้ำเกินจำนวนครั้งจึงค่อยกลับไปถามแบบเดิม */
  function mergeAndPush(tries) {
    if (tries >= MERGE_TRIES) return pushFailed({ conflict: true });
    return C.load().then(function (res) {
      if (!res || !res.db) return pushFailed(new Error('ไม่พบไฟล์ข้อมูลกลาง'));
      if (tooNew(res.db)) { pushing = false; markOutdated(); return false; }
      mergeRemote(res);
      var sent = rev, json = S.snapshotJSON();
      if (!checkUpload(json)) { pushing = false; set('error', { error: INVALID_MSG }); return false; }
      return C.push(json).then(function () {
        return pushed(sent, json);
      }, function (e) {
        if (e && e.conflict) return mergeAndPush(tries + 1);
        return pushFailed(e);
      });
    }).catch(function (e) {
      console.error('Orbit: รวมข้อมูลไม่สำเร็จ', e);
      return pushFailed(e && e.conflict ? e : { conflict: true });
    });
  }

  function startPolling() {
    clearInterval(pollTimer);
    pollTimer = setInterval(pollOnce, cfg.pollMs || 15000);
  }

  /** ถามหางานใหม่หนึ่งรอบ (ตัวจับเวลาเรียก และชุดทดสอบเรียกตรงได้) */
  function pollOnce() {
    if (state.mode !== 'team' || state.outdated) return Promise.resolve();
    /* D19 — ค้าง error/offline พร้อมงานค้าง และไม่มีตัวลองใหม่รออยู่: ลองส่งอีกรอบ (ได้ 412 ก็รวมงานของเพื่อนให้) */
    if (state.dirty && !pushing && !retryTimer && !state.invalid && (state.status === 'error' || state.status === 'offline')) return doPush().then(function () {});
    if (state.dirty || pushing || state.status === 'conflict' || state.status === 'expired') return Promise.resolve();
    var r0 = rev;
    return C.remoteChanged().then(function (changed) {
      if (!changed) return;
      return C.load().then(function (res) {
        if (!res || !res.db || pushing) return;
        if (tooNew(res.db)) { markOutdated(); return; }
        /* D2 — แก้งานระหว่างโหลด: ไม่ใช้ข้อมูลชุดนี้ รอรอบหน้า (eTag เดิมยังอยู่ จึงจะเจอ 412 แล้วรวมงานให้) */
        if (state.dirty || rev !== r0) return;
        /* D4 — มีงานเบื้องหลังส่วนตัวค้าง (ยังไม่ได้ส่ง) รวมแทนการทับ ไม่งั้นของพวกนั้นหาย */
        if (state.bgDirty) mergeRemote(res);
        else applyRemote(res);
        set('synced', { lastSync: Date.now() });
      });
    }).catch(function (e) {
      // หมดอายุต้องบอก ไม่งั้นคนนึกว่ายังเห็นงานล่าสุดของเพื่อนอยู่ อย่างอื่นรอรอบหน้า
      if (e && e.authExpired) set('expired', { error: describe(e) });
    });
  }

  /* ---------- ทางออกเมื่อข้อมูลชนกัน ---------- */

  var SAMPLE_MSG = 'ข้อมูลในเครื่องนี้เป็นข้อมูลตัวอย่าง จึงไม่เขียนทับข้อมูลส่วนกลาง เลือก “ใช้ข้อมูลส่วนกลาง ทิ้งของฉัน” แทน';

  /** เก็บของเรา เขียนทับของกลาง — คืน true เมื่อสำเร็จ */
  function resolveKeepMine() {
    /* D6 — กันข้อมูลตัวอย่าง (เช่น หลังออกจากระบบแล้วล้างเครื่อง) ไม่ให้ไปทับไฟล์ขององค์กร */
    var me = S.me && S.me();
    if (!me || me.sample) { set('conflict', { error: SAMPLE_MSG }); return Promise.resolve(false); }
    set('syncing');
    var json = S.snapshotJSON();
    if (!checkUpload(json)) { set('conflict', { error: INVALID_MSG }); return Promise.resolve(false); }
    return C.forcePush(json).then(function () {
      setBase(json, C.eTag);
      if (S.saveBackup) S.saveBackup(json, C.eTag);
      state.dirty = false;
      state.bgDirty = false;
      clearPending();
      set('synced', { lastSync: Date.now(), error: null });
      return true;
    }).catch(function (e) { set('error', { error: describe(e) }); return false; });
  }

  /** ทิ้งของเรา เอาของกลางมาแทน */
  function resolveTakeTheirs() {
    set('loading');
    return C.load().then(function (res) {
      if (res && res.db && !applyRemote(res)) return;
      state.dirty = false;
      state.bgDirty = false;
      clearPending();
      set('synced', { lastSync: Date.now(), error: null });
    }).catch(function (e) { set('error', { error: describe(e) }); });
  }

  /** ดึงของกลางเดี๋ยวนี้ (ปุ่มซิงก์เอง)
   *  เดิมรับทับแล้วตั้ง dirty = false เสมอ — ถ้าผู้ใช้แก้อะไรระหว่างดาวน์โหลด งานนั้นหายเงียบ ๆ
   *  ตอนนี้ถ้ามีของค้าง (แก้ระหว่างดึง หรืองานเบื้องหลัง) รวมแล้วส่งต่อ */
  function pullNow() {
    if (state.mode !== 'team') return Promise.resolve();
    var r0 = rev;
    set('loading');
    return C.load().then(function (res) {
      if (!res || !res.db) { set('synced', { lastSync: Date.now(), error: null }); return; }
      if (tooNew(res.db)) { markOutdated(); return; }
      if (state.dirty || state.bgDirty || rev !== r0) {
        state.dirty = true;
        mergeRemote(res);
        set('syncing');
        return doPush();
      }
      applyRemote(res);
      clearPending();
      set('synced', { lastSync: Date.now(), error: null });
    }).catch(function (e) { set('error', { error: describe(e) }); });
  }

  /** หยุดซิงก์ — forget = ออกจากระบบ ล้างงานค้างส่งและฐานทิ้งด้วย (D6) */
  function stop(forget) {
    clearTimeout(pushTimer); pushTimer = null;
    clearTimeout(bgTimer); bgTimer = null;
    clearInterval(pollTimer);
    retryDone();
    S.setRemoteSave(null);
    state.mode = 'local';
    state.outdated = false;
    if (forget) {
      clearPending(); base = null; state.dirty = false; state.bgDirty = false;
      if (S.kv) S.kv.del('base');
    }
    set('idle');
  }

  global.addEventListener('online', function () {
    if (state.mode === 'team' && state.status === 'offline') schedulePush();
  });
  global.addEventListener('offline', function () {
    if (state.mode === 'team') set('offline');
  });

  global.OrbitSync = {
    state: state, onChange: onChange, start: start, stop: stop,
    pullNow: pullNow, pollOnce: pollOnce,
    resolveKeepMine: resolveKeepMine, resolveTakeTheirs: resolveTakeTheirs,
    flush: function () { clearTimeout(pushTimer); pushTimer = null; return doPush(); },
    _busy: function () { return pushing || !!pushTimer; },      // ชุดทดสอบ dev/sync-tests.js
    _base: function () { return base; }
  };


  /* ---------- ข้อ 10 — หน้าผู้ดูแล: รายการสำรองอัตโนมัติ (5 รุ่นที่ส่งขึ้นล่าสุดในเครื่องนี้) ----------
   * เสียบผ่าน OrbitExt (แบบเดียวกับ ui4b.js) ไม่ต้องแก้ main.js/render.js
   * ปุ่มเพิ่มต่อท้ายแถวปุ่มของหัวข้อ "ที่เก็บข้อมูล" เฉพาะผู้ดูแล */
  global.OrbitExt = global.OrbitExt || [];
  global.OrbitExt.push(function (api) {
    var L = global.I18N.t, esc = api.esc;
    api.needs('manage', ['backup-list', 'backup-restore']);
    function kb(n) { return n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
    function when(iso) {
      try { return new Date(iso).toLocaleString(global.I18N.getLang() === 'en' ? 'en-GB' : 'th-TH'); } catch (e) { return iso; }
    }
    api.after(function ($view) {
      if (!$view || !S.isAdmin()) return;
      var acts = $view.querySelector('.admin .admin-sec .admin-acts');
      if (!acts || acts.querySelector('[data-act="backup-list"]')) return;
      var b = document.createElement('button');
      b.className = 'btn';
      b.setAttribute('data-act', 'backup-list');
      b.textContent = L('สำรองอัตโนมัติในเครื่องนี้');
      acts.appendChild(b);
    });
    function listHtml(list) {
      var h = '<h2>' + esc(L('สำรองอัตโนมัติในเครื่องนี้')) + '</h2><p class="prj-note">' +
        esc(L('เก็บข้อมูลที่ส่งขึ้นส่วนกลางสำเร็จ 5 รุ่นล่าสุด (ห่างกันอย่างน้อย 1 นาที) ไว้ในเบราว์เซอร์นี้เท่านั้น ' +
          'กู้คืนแล้วเป็นการแก้ครั้งหนึ่ง กดย้อนกลับได้ และจะส่งขึ้นส่วนกลางตามปกติ')) + '</p>';
      if (!list.length) h += '<div class="ovw-empty">' + esc(L('ยังไม่มีสำรอง จะเริ่มเก็บหลังส่งข้อมูลขึ้นส่วนกลางครั้งแรก')) + '</div>';
      list.forEach(function (x) {
        h += '<div class="admin-row bk-row">' +
          '<span class="grow">' + esc(when(x.at)) + ' · ' + esc(kb(x.bytes)) + ' · ' +
          esc(L('{n} งาน', { n: x.tasks })) + '</span>' +
          '<button class="btn btn-sm" data-act="backup-restore" data-v="' + x.i + '">' + esc(L('กู้คืนรุ่นนี้')) + '</button></div>';
      });
      /* ตรวจรอบ 2 D12 — ผลการกวาดซ่อมข้อมูลครั้งล่าสุด (migrate ทำทุกครั้งที่โหลด/รับไฟล์กลาง) */
      var rep = S.integrityReport ? S.integrityReport() : null;
      if (rep && rep.n) {
        h += '<p class="prj-note">' + esc(L('ซ่อมข้อมูลอัตโนมัติตอนโหลดล่าสุด {n} จุด', { n: rep.n })) + ' · ' +
          esc(Object.keys(rep.kinds).map(function (k) { return k + ' ' + rep.kinds[k]; }).join(', ')) + '</p>';
      }
      var log = S.syncLog ? S.syncLog() : [];
      if (log.length) {
        h += '<p class="prj-note">' + esc(L('บันทึกการส่งที่ถูกระงับในเครื่องนี้')) + '</p><ul class="prj-note">';
        log.slice(-5).reverse().forEach(function (r) {
          h += '<li>' + esc(when(r.at)) + ' · ' + esc(r.kind) + ' · ' + esc(JSON.stringify(r.detail).slice(0, 160)) + '</li>';
        });
        h += '</ul>';
      }
      return h + '<div class="modal-acts"><button class="btn" data-act="close-modal">' + esc(L('ปิด')) + '</button></div>';
    }
    api.act(function (act, el) {
      if (act === 'backup-list') {
        S.listBackups().then(function (list) { api.openModal(listHtml(list)); },
          function (e) { api.toast((e && e.message) || L('เปิดรายการสำรองไม่สำเร็จ')); });
        return true;
      }
      if (act === 'backup-restore') {
        var i = parseInt(el.dataset.v, 10);
        api.askConfirm(L('กู้คืนข้อมูลจากสำรองรุ่นนี้?'),
          L('ข้อมูลทั้งองค์กรจะกลับไปเป็นรุ่นนั้น งานที่ทำหลังจากนั้นจะหายไปจากไฟล์กลาง (กดย้อนกลับได้ก่อนรับข้อมูลใหม่จากเพื่อนร่วมทีม)'),
          function () {
            S.restoreBackup(i).then(function (ok) {
              api.closeModal();
              api.renderAll();
              api.toast(ok ? L('กู้คืนจากสำรองแล้ว') : L('กู้คืนไม่สำเร็จ สำรองรุ่นนี้อ่านไม่ได้'));
            }, function (e) { api.toast((e && e.message) || L('กู้คืนไม่สำเร็จ')); });
          }, { ok: L('กู้คืน') });
        return true;
      }
      return false;
    });
  });

})(window);
