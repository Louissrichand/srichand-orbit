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
    dirty: false
  };

  var listeners = [];
  var pushTimer = null;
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
  }
  /** ใช้ไฟล์กลางที่โหลดมาแทนข้อมูลในเครื่อง แล้วจำรุ่นนั้นไว้เป็นฐาน คืน false ถ้าไฟล์มาจากแอปรุ่นใหม่กว่า */
  function applyRemote(res) {
    if (tooNew(res.db)) { markOutdated(); return false; }
    S.replaceDb(res.db);
    C.useETag(res.meta && res.meta.eTag);
    base = S.snapshotJSON();
    return true;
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

  /** เริ่มโหมดทีม: ดึงของกลางมาก่อน ถ้ายังไม่มีไฟล์ก็สร้างจากของในเครื่อง */
  function start() {
    state.mode = 'team';
    set('loading');
    var pend = readPending();
    var me = A.profile();
    // งานค้างของคนอื่นในเครื่องเดียวกัน (สลับบัญชี) ไม่เอามาปน
    if (pend && me && pend.who && pend.who !== me.id) { clearPending(); pend = null; }
    var conflictAtStart = false;

    return C.load().then(function (res) {
      if (res && res.db) {
        if (tooNew(res.db)) { conflictAtStart = 'outdated'; return null; }
        if (pend) {
          /* มีงานค้างส่งจากรอบก่อน (เช่น เข้าสู่ระบบหมดอายุกลางคัน)
           * ไฟล์กลางยังเป็นรุ่นเดิม = ไม่มีใครแก้ระหว่างนั้น ส่งของเราขึ้นได้เลย
           * มีคนแก้แล้ว = ไม่ตัดสินใจแทน เก็บของเราไว้ในเครื่อง แล้วให้เลือกแบบข้อมูลชนกัน */
          C.useETag(res.meta.eTag);
          if (pend.base && res.meta.eTag === pend.base) {
            var pj = S.snapshotJSON();
            return C.push(pj).then(function () { base = pj; clearPending(); });
          }
          conflictAtStart = true;
          return null;
        }
        applyRemote(res);
        return null;
      }
      /* ยังไม่เคยมีไฟล์กลาง — ตั้งต้นด้วยฐานข้อมูลองค์กรเปล่า ไม่ยกข้อมูลตัวอย่างในเครื่องขึ้นไป
       * (เดิมยกของในเครื่องขึ้นไป ทำให้คน/โปรเจกต์ตัวอย่างไปปนอยู่ในรายชื่อจริงของทีม)
       * ใส่เฉพาะคนที่ล็อกอินอยู่ตอนนี้ แล้วค่อยส่งขึ้นไป */
      S.replaceDb(S.emptyOrgDb());
      if (me) S.adoptIdentity(me);
      var ej = S.snapshotJSON();
      return C.push(ej).then(function () { base = ej; clearPending(); });
    }).then(function () {
      var p = A.profile();
      if (p) S.adoptIdentity(p);        // ทำให้คนที่ล็อกอินเป็นสมาชิกจริง
      S.setRemoteSave(schedulePush);
      if (conflictAtStart === 'outdated') {
        state.dirty = !!pend;
        markOutdated();
        return true;
      }
      if (conflictAtStart) {
        state.dirty = true;
        set('conflict', { error: null });
        startPolling();
        return true;
      }
      state.dirty = false;
      set('synced', { lastSync: Date.now(), error: null });
      startPolling();
      return true;
    }).catch(function (e) {
      // เข้าที่เก็บกลางไม่ได้ ต้องไม่ทำเหมือนกำลังซิงก์อยู่ ไม่งั้นผู้ใช้เข้าใจผิดว่างานถูกเก็บแล้ว
      var msg = describe(e);
      state.mode = 'local';
      S.setRemoteSave(null);
      set('error', { error: msg });
      // ส่งต่อเป็นข้อความที่คนอ่านรู้เรื่อง ไม่ใช่ 'Graph 403'
      var wrapped = new Error(msg);
      wrapped.cause = e;
      wrapped.authExpired = !!(e && e.authExpired);
      throw wrapped;
    });
  }

  function describe(e) {
    if (!e) return 'ไม่ทราบสาเหตุ';
    if (e.authExpired) return 'การเข้าสู่ระบบหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง';
    if (e.status === 403) return 'บัญชีนี้ไม่มีสิทธิ์เข้าถึงที่เก็บข้อมูล';
    if (e.status === 404) return 'ไม่พบไซต์หรือโฟลเดอร์ที่ตั้งค่าไว้';
    if (e.status === 401) return 'สิทธิ์หมดอายุ ลองเข้าสู่ระบบใหม่';
    return e.message || String(e);
  }

  /** หน่วงไว้ก่อนส่ง เพื่อไม่ให้พิมพ์ทีละตัวแล้วยิงขึ้นทุกครั้ง */
  function schedulePush() {
    if (state.mode !== 'team') return;
    rev++;
    state.dirty = true;
    markPending();
    if (state.outdated) { emit(); return; }               // D5 — ไม่ส่งจนกว่าจะโหลดแอปรุ่นใหม่
    if (state.status === 'expired') { emit(); return; }   // รอเข้าสู่ระบบใหม่ งานเก็บในเครื่องไว้แล้ว
    if (state.status !== 'conflict') set('syncing');
    clearTimeout(pushTimer);
    pushTimer = setTimeout(doPush, cfg.pushDelayMs || 1500);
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

    var sent = rev, json = S.snapshotJSON();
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
    base = json;
    if (rev === sent) {
      state.dirty = false;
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

  function pushFailed(e) {
    pushing = false;
    if (e && e.conflict) {
      set('conflict');
    } else if (e && e.authExpired) {
      /* หมดอายุ: งานยังอยู่ในเครื่องและจดไว้แล้วว่าค้างส่ง กดเข้าสู่ระบบใหม่แล้วจะส่งต่อเอง */
      set('expired', { error: describe(e) });
    } else if (!global.navigator.onLine) {
      set('offline', { error: null });
    } else {
      set('error', { error: describe(e) });
    }
    return false;
  }

  /* ตรวจเทคนิค D4 — ได้ 412 = มีเพื่อนส่งขึ้นไปก่อน ไม่ถามผู้ใช้ให้เลือกทิ้งงานของใคร
   * โหลดรุ่นล่าสุด รวมกับงานในเครื่องทีละรายการ (Store.mergeDocs) แล้วส่งใหม่ ลองได้ MERGE_TRIES ครั้ง
   * ไม่มีฐานให้เทียบ หรือชนซ้ำเกินจำนวนครั้ง จึงค่อยกลับไปถามแบบเดิม */
  function mergeAndPush(tries) {
    if (!base || tries >= MERGE_TRIES) return pushFailed({ conflict: true });
    return C.load().then(function (res) {
      if (!res || !res.db) return pushFailed(new Error('ไม่พบไฟล์ข้อมูลกลาง'));
      if (tooNew(res.db)) { pushing = false; markOutdated(); return false; }
      var remote = S.normalizeDoc(res.db);
      var merged = S.mergeDocs(JSON.parse(base), JSON.parse(S.snapshotJSON()), remote);
      S.replaceDb(merged);
      C.useETag(res.meta.eTag);
      base = JSON.stringify(remote);
      state.lastMerge = Date.now();
      var sent = rev, json = S.snapshotJSON();
      return C.push(json).then(function () {
        return pushed(sent, json);
      }, function (e) {
        if (e && e.conflict) return mergeAndPush(tries + 1);
        return pushFailed(e);
      });
    }).catch(pushFailed);
  }

  function startPolling() {
    clearInterval(pollTimer);
    pollTimer = setInterval(function () {
      if (state.mode !== 'team' || state.outdated) return;
      if (state.dirty || pushing || state.status === 'conflict' || state.status === 'expired') return;
      var r0 = rev;
      C.remoteChanged().then(function (changed) {
        if (!changed) return;
        return C.load().then(function (res) {
          /* D2 — ใช้ข้อมูลชุดนี้เฉพาะเมื่อไม่มีใครแก้อะไรในเครื่องระหว่างโหลด ไม่งั้นรอรอบหน้า (eTag เดิมยังอยู่ จึงจะเจอ 412 แล้วรวมงานให้) */
          if (res && res.db && !state.dirty && !pushing && rev === r0) {
            if (applyRemote(res)) set('synced', { lastSync: Date.now() });
          }
        });
      }).catch(function (e) {
        // หมดอายุต้องบอก ไม่งั้นคนนึกว่ายังเห็นงานล่าสุดของเพื่อนอยู่ อย่างอื่นรอรอบหน้า
        if (e && e.authExpired) set('expired', { error: describe(e) });
      });
    }, cfg.pollMs || 15000);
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
    return C.forcePush(json).then(function () {
      base = json;
      state.dirty = false;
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
      clearPending();
      set('synced', { lastSync: Date.now(), error: null });
    }).catch(function (e) { set('error', { error: describe(e) }); });
  }

  /** ดึงของกลางเดี๋ยวนี้ (ปุ่มซิงก์เอง) */
  function pullNow() {
    if (state.mode !== 'team') return Promise.resolve();
    set('loading');
    return C.load().then(function (res) {
      if (res && res.db && !applyRemote(res)) return;
      state.dirty = false;
      clearPending();
      set('synced', { lastSync: Date.now(), error: null });
    }).catch(function (e) { set('error', { error: describe(e) }); });
  }

  /** หยุดซิงก์ — forget = ออกจากระบบ ล้างงานค้างส่งและฐานทิ้งด้วย (D6) */
  function stop(forget) {
    clearTimeout(pushTimer);
    clearInterval(pollTimer);
    S.setRemoteSave(null);
    state.mode = 'local';
    state.outdated = false;
    if (forget) { clearPending(); base = null; state.dirty = false; }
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
    pullNow: pullNow,
    resolveKeepMine: resolveKeepMine, resolveTakeTheirs: resolveTakeTheirs,
    flush: function () { clearTimeout(pushTimer); return doPush(); }
  };

})(window);
