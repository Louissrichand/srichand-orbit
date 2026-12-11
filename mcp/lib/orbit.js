/* Orbit MCP — เซสชันข้อมูล: โหลดไฟล์กลางเข้า Store ในมุมของผู้ใช้ที่ล็อกอิน แล้วอ่าน/เขียนผ่านกติกาของแอป
 *
 * อ่าน:  stat → eTag เดิม = ใช้ของที่โหลดไว้ · เปลี่ยน = ดาวน์โหลดใหม่ → Store.replaceDb (migrate ชุดเดียวกับแอป)
 * เขียน: โหลดรุ่นล่าสุด + eTag → ตั้งตัวตน = ผู้ใช้ที่ล็อกอิน → ทำการเปลี่ยนผ่านฟังก์ชันของ Store
 *        (ด่านสิทธิ์ ประวัติ แจ้งเตือน อัตโนมัติ ตัวประทับ _m ทำงานครบ) → ติดป้าย "ผ่าน Claude" ในประวัติ
 *        → validateUpload → ตรวจว่าไม่มีการเปลี่ยนสิทธิ์ที่จะทำให้ผู้ดูแลได้แจ้งเตือนเท็จ → PUT If-Match
 *        → ได้ 412 โหลดใหม่แล้วทำซ้ำ (ไม่เกิน 3 รอบ) → รายงานผล
 * ไม่เคย: สร้างไฟล์ใหม่ ส่งข้อมูลตัวอย่าง เขียนเมื่อไฟล์กลางมาจากแอปรุ่นใหม่กว่า (D5) เรียก adoptIdentity (ไม่เพิ่มคน ไม่เปลี่ยนบทบาท)
 * ทุกคำขอเข้าคิวทีละงาน — Store เป็นตัวเดียวในโปรเซส */
'use strict';

var log = require('./log');

var MAX_TRIES = 3;

function ToolError(message, data) {
  var e = new Error(message);
  e.toolError = true;
  if (data) e.data = data;
  return e;
}

/**
 * @param opts.Store · opts.settings · opts.graph · opts.auth
 * @param opts.flags (ไม่บังคับ) () → Promise<{ mcpWrites?: bool }> สวิตช์ปิดการเขียน (flags.json ของเว็บแอป)
 */
function create(opts) {
  var S = opts.Store, graph = opts.graph, auth = opts.auth, settings = opts.settings;
  var loadFlags = opts.flags || defaultFlags(settings, opts.fetch);

  var cache = { text: null, eTag: null, itemId: null, lastBy: null };
  var storeTag = null;        // eTag ของข้อมูลที่อยู่ใน Store ตอนนี้ (null = ยังไม่โหลด/ถูกแก้ระหว่างทำงานแล้วไม่ได้ส่ง)
  var baseJson = null;        // เอกสารรุ่นที่โหลดมา (ผ่าน migrate แล้ว) ใช้เทียบตอนตรวจก่อนส่ง
  var queue = Promise.resolve();
  var denies = [];

  S.onDeny(function (why) { denies.push(String(why || '')); });
  /* เปิดตัวประทับ _m / ป้ายลบ (D4) เหมือนแอปในโหมดทีม — การส่งจริงทำเองใน write() */
  S.setRemoteSave(function () {});

  function serial(fn) {
    var run = queue.then(fn, fn);
    queue = run.catch(function () {});
    return run;
  }

  function profileOrThrow() {
    var p = auth.profile();
    if (!p) throw ToolError('ยังไม่ได้เข้าสู่ระบบ — เรียก orbit_sign_in');
    return p;
  }

  function fetchDoc(force) {
    var p = force || !cache.eTag ? graph.load() : graph.stat().then(function (meta) {
      if (meta && meta.eTag === cache.eTag) return { same: true, meta: meta };
      return graph.load();
    });
    return p.then(function (res) {
      if (!res) throw ToolError('ไม่พบไฟล์ข้อมูลกลางของ Orbit บน SharePoint — ต้องเปิดใช้โหมดทีมในแอปก่อน (MCP ไม่สร้างไฟล์ใหม่)');
      if (res.same) return;
      var doc;
      try { doc = JSON.parse(res.text); } catch (e) { throw ToolError('ไฟล์ข้อมูลกลางเสียหาย อ่านไม่ออก'); }
      if (!doc || typeof doc !== 'object' || !Array.isArray(doc.users)) throw ToolError('ไฟล์ข้อมูลกลางไม่ใช่ข้อมูลของ Orbit');
      cache = { text: res.text, eTag: res.meta.eTag, itemId: res.meta.id,
        lastBy: res.meta.lastModifiedBy && res.meta.lastModifiedBy.user ? (res.meta.lastModifiedBy.user.displayName || null) : null };
      storeTag = null;
    });
  }

  /** ให้ Store ถือไฟล์รุ่นล่าสุดในมุมของผู้ใช้ที่ล็อกอิน */
  function ensure(force) {
    var p = profileOrThrow();
    return fetchDoc(force).then(function () {
      if (storeTag === cache.eTag && S.identity() === p.id) return;
      S.setIdentity(p.id);                       // D1 — ตัวตนมาจากบัญชีที่ล็อกอินเท่านั้น ไม่ใช่จากไฟล์
      S.replaceDb(JSON.parse(cache.text));
      S.setIdentity(p.id);
      baseJson = S.snapshotJSON();
      storeTag = cache.eTag;
    });
  }

  function tooNew() {
    var v = 0;
    try { v = JSON.parse(cache.text).version || 0; } catch (e) { v = 0; }
    return v > S.SCHEMA ? v : 0;
  }

  /** ผู้ใช้ Orbit ของบัญชีที่ล็อกอิน — ไม่มี/ถูกนำออก/ปิดบัญชี = ไม่ได้อะไรเลย */
  function me() {
    var p = profileOrThrow();
    if (S.isRemovedUser(p.id)) throw ToolError('บัญชีนี้ถูกผู้ดูแลระบบนำออกจาก Orbit แล้ว ติดต่อผู้ดูแลระบบหากต้องใช้งาน');
    var u = S.user(p.id);
    if (!u) {
      var em = String(p.email || '').toLowerCase();
      var ph = em && S.db.users.filter(function (x) { return String(x.email || '').toLowerCase() === em && !x.lastSeenAt; })[0];
      if (ph) throw ToolError('ผู้ดูแลเพิ่มอีเมลนี้ไว้แล้ว แต่ยังไม่เคยเข้าใช้ — เปิดแอป Orbit แล้วเข้าสู่ระบบครั้งแรกก่อน จากนั้นค่อยใช้ผ่าน Claude');
      throw ToolError('บัญชี ' + (p.email || p.name) + ' ยังไม่เป็นสมาชิก Orbit — เปิดแอป Orbit แล้วเข้าสู่ระบบครั้งแรก หรือให้ผู้ดูแลเพิ่มให้');
    }
    if (u.active === false) throw ToolError('บัญชีนี้ถูกปิดการใช้งานใน Orbit');
    if (u.sample) throw ToolError('บัญชีนี้เป็นผู้ใช้ตัวอย่าง ไม่ใช่ผู้ใช้จริง');
    return u;
  }

  /** อ่าน: fn(me) ทำงานบน Store ที่โหลดไฟล์ล่าสุดแล้ว */
  function read(fn) {
    return serial(function () {
      return loadFlags().then(applyFlags).then(function () { return ensure(false); }).then(function () {
        var u = me();
        var out = fn(u);
        var nv = tooNew();
        if (nv && out && typeof out === 'object' && !Array.isArray(out)) out.warning = 'ไฟล์กลางมาจาก Orbit รุ่นใหม่กว่าที่ส่วนขยายนี้รู้จัก (รุ่น ' + nv + ') ข้อมูลบางส่วนอาจแสดงไม่ครบ — อัปเดตส่วนขยาย';
        return out;
      });
    });
  }

  function markVia(before, uid) {
    var n = 0;
    S.db.stories.forEach(function (st) {
      if (!before[st.id] && st.actorId === uid && !st.auto && st.via !== 'claude') { st.via = 'claude'; n++; }
    });
    if (n) S.commit();
  }

  /* ธ.ค. 2026 — สวิตช์ approvals ของเว็บแอปใช้กับ Claude ด้วย (ปิด = งานขออนุมัติเดิมเป็นงานทั่วไป ติ๊กเสร็จได้)
   * store.js อ่านจาก OrbitConfig.flags เพราะส่วนขยายไม่โหลด flags.js · flags.json ไม่ระบุ = ค่าใน config.js */
  function applyFlags(f) {
    var cf = global.OrbitConfig && global.OrbitConfig.flags;
    if (!cf) return f;
    if (!apvBase) apvBase = { v: cf.approvals };           // จำค่าใน config.js ก่อนถูกทับครั้งแรก
    var src = f && typeof f.flags === 'object' && f.flags ? f.flags : f;
    cf.approvals = src && typeof src.approvals === 'boolean' ? src.approvals : apvBase.v;
    return f;
  }

  /** สวิตช์ปิดการเขียน — รับทั้ง { mcpWrites: false } และ { flags: { mcpWrites: false } } แบบเดียวกับ clean() ใน app/flags.js */
  function writesOff(f) {
    var src = f && typeof f.flags === 'object' && f.flags ? f.flags : f;
    return !!src && src.mcpWrites === false;
  }

  /* ---------- ตรวจว่าการเขียนรอบก่อน "ลงไฟล์ไปแล้ว" หรือยัง (กันงาน/ความเห็นซ้ำ) ----------
   * Graph ตอบ 502/504/เน็ตหลุด หลัง PUT = ไม่รู้ว่าบันทึกหรือยัง · 412 หลัง PUT ที่จริงสำเร็จไปแล้ว (ลองซ้ำจากชั้นเครือข่าย) ก็เหมือนกัน
   * จำสิ่งที่รอบนั้นสร้าง (รหัสงาน ประวัติ/ความเห็น สมาชิกภาพ — สุ่มจึงไม่ชนกับของคนอื่น) และช่องที่แก้ในรายการเดิม
   * โหลดไฟล์ใหม่แล้วเจอของพวกนี้ = บันทึกไปแล้ว ตอบผลเดิม ไม่ทำซ้ำ */
  var INTENT_COLLS = ['tasks', 'stories', 'memberships'];
  function fvKey(v) { return v.taskId + '|' + v.fieldId; }
  function intentOf(beforeJson, afterJson) {
    var b = JSON.parse(beforeJson), a = JSON.parse(afterJson);
    var created = [], modified = [], fv = [];
    INTENT_COLLS.forEach(function (c) {
      var old = {};
      (b[c] || []).forEach(function (e) { if (e && e.id) old[e.id] = e; });
      (a[c] || []).forEach(function (e) {
        if (!e || !e.id) return;
        var o = old[e.id];
        if (!o) { created.push({ c: c, id: e.id, comment: c === 'stories' && e.type === 'comment' }); return; }
        var fields = {};
        Object.keys(e).forEach(function (k) { if (k !== '_m' && JSON.stringify(e[k]) !== JSON.stringify(o[k])) fields[k] = e[k]; });
        Object.keys(o).forEach(function (k) { if (k !== '_m' && !(k in e)) fields[k] = undefined; });
        if (Object.keys(fields).length) modified.push({ c: c, id: e.id, fields: fields });
      });
    });
    /* ค่าฟิลด์ไม่มีรหัสของตัวเอง (คู่ งาน|ฟิลด์) และการใส่ค่าครั้งแรกโดยไม่เปิดแจ้งเตือนไม่สร้างประวัติ — จำค่าที่ตั้งใจ (undefined = ล้างค่า) */
    var bf = {}, af = {};
    (b.fieldValues || []).forEach(function (v) { if (v) bf[fvKey(v)] = v.value; });
    (a.fieldValues || []).forEach(function (v) { if (v) af[fvKey(v)] = v.value; });
    Object.keys(af).forEach(function (k) { if (JSON.stringify(af[k]) !== JSON.stringify(bf[k])) fv.push({ k: k, v: af[k] }); });
    Object.keys(bf).forEach(function (k) { if (!(k in af)) fv.push({ k: k, v: undefined }); });
    return { created: created, modified: modified, fv: fv };
  }
  /** ค่าที่ตั้งใจแก้ (ช่องในรายการเดิม + ค่าฟิลด์) ตรงกับไฟล์ที่โหลดอยู่ตอนนี้ทุกตัวไหม */
  function valuesMatch(intent) {
    var d = S.db;
    if (!intent.modified.length && !intent.fv.length) return false;
    var cur = {};
    (d.fieldValues || []).forEach(function (v) { if (v) cur[fvKey(v)] = v.value; });
    return intent.modified.every(function (x) {
      var e = (d[x.c] || []).filter(function (y) { return y && y.id === x.id; })[0];
      return !!e && Object.keys(x.fields).every(function (k) { return JSON.stringify(e[k]) === JSON.stringify(x.fields[k]); });
    }) && intent.fv.every(function (x) { return JSON.stringify(cur[x.k]) === JSON.stringify(x.v); });
  }
  function applied(intent) {
    if (!intent) return false;
    var d = S.db;
    var has = function (c, id) { return (d[c] || []).some(function (e) { return e && e.id === id; }); };
    if (intent.created.length) return intent.created.some(function (x) { return has(x.c, x.id); });
    return valuesMatch(intent);
  }
  /** สร้างของที่ต้องมีจริง (งาน สมาชิกภาพ ความเห็น) — ประวัติแบบบันทึกเหตุการณ์ไม่นับ */
  function createsSomething(intent) { return intent.created.some(function (x) { return x.c !== 'stories' || x.comment; }); }
  /** PUT ล้มแบบที่อาจบันทึกไปแล้ว: เน็ตหลุด / 5xx (4xx อื่นนอกจาก 412 = ถูกปฏิเสธแน่นอน) */
  function maybeApplied(e) { return !!e && !e.conflict && (!e.status || e.status >= 500); }

  function cancelledErr() { var e = new Error('ยกเลิกแล้ว'); e.cancelled = true; return e; }

  /**
   * เขียน: fn(me) เปลี่ยนข้อมูลผ่าน Store แล้วคืนผลลัพธ์ (โยน ToolError เพื่อยกเลิกโดยไม่ส่งอะไรขึ้น)
   * @param opts.isCancelled () → bool — client ส่ง notifications/cancelled มาแล้ว: ไม่เริ่ม ไม่ส่งขึ้น
   * @param opts.pin () — เรียกเมื่อเริ่ม PUT แล้ว: ชั้น JSON-RPC ต้องส่งคำตอบแม้ถูกยกเลิกทีหลัง
   */
  function write(fn, opts) {
    var asked = opts && typeof opts.isCancelled === 'function' ? opts.isCancelled : function () { return false; };
    var sent = false;                    // เริ่มส่งขึ้นแล้ว = ยกเลิกไม่ได้ ทำให้จบและตอบผลเสมอ (ไม่งั้นผู้ใช้ลองใหม่แล้วได้ของซ้ำ)
    var isCancelled = function () { return !sent && asked(); };
    return serial(function () {
      if (isCancelled()) return Promise.reject(cancelledErr());
      return loadFlags().then(function (f) {
        applyFlags(f);
        if (writesOff(f)) throw ToolError('ผู้ดูแลปิดการแก้ไขผ่าน Claude ไว้ชั่วคราว (flags.json: mcpWrites) — ยังอ่านข้อมูลได้ตามปกติ');
        return attempt(0, null);
      });
    });

    function attempt(n, prev) {
      return ensure(n > 0).then(function () {
        if (prev && applied(prev.intent)) {
          log.info('การบันทึกรอบก่อนลงไฟล์กลางแล้ว ไม่ทำซ้ำ');
          return prev.out;
        }
        if (n >= MAX_TRIES) throw ToolError('มีคนแก้ข้อมูลกลางพร้อมกันหลายครั้ง บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง');
        if (isCancelled()) throw cancelledErr();
        var nv = tooNew();
        if (nv) throw ToolError('ไฟล์กลางมาจาก Orbit รุ่นใหม่กว่า (รุ่น ' + nv + ' > ' + S.SCHEMA + ') จึงไม่เขียนทับ — อัปเดตส่วนขยาย Orbit ก่อน');
        var u = me();
        if (S.db.users.every(function (x) { return x.sample; })) throw ToolError('ข้อมูลที่โหลดมาเป็นข้อมูลตัวอย่าง ไม่เขียนทับข้อมูลกลาง');
        var before = {};
        S.db.stories.forEach(function (st) { before[st.id] = true; });
        denies.length = 0;
        storeTag = null;                         // ระหว่างนี้ Store ไม่ตรงกับไฟล์แล้ว (ยกเลิกกลางทาง = โหลดใหม่ครั้งหน้า)
        var out = fn(u, { denies: denies });
        var json = S.snapshotJSON();
        if (json === baseJson) { storeTag = cache.eTag; return out; }      // ไม่มีอะไรเปลี่ยน ไม่ต้องส่ง
        markVia(before, u.id);
        json = S.snapshotJSON();
        var v = S.validateUpload(json, baseJson);
        if (!v.ok) {
          log.warn('ไม่ส่งขึ้น: ข้อมูลไม่ผ่านการตรวจ', v.errors);
          throw ToolError('ข้อมูลหลังแก้ไม่ผ่านการตรวจความถูกต้อง จึงไม่บันทึก (' + v.errors.slice(0, 3).join(', ') + ')');
        }
        var perm = S.detectPermChanges(JSON.parse(baseJson), JSON.parse(json), {});
        if (perm.length) {
          log.warn('ไม่ส่งขึ้น: มีการเปลี่ยนสิทธิ์', perm.map(function (a) { return a.kind; }));
          throw ToolError('การแก้นี้จะเปลี่ยนสิทธิ์/สมาชิก ซึ่งทำผ่าน Claude ไม่ได้ — ทำในแอป Orbit แทน');
        }
        var mine = { intent: intentOf(baseJson, json), out: out };
        if (isCancelled()) throw cancelledErr();
        if (!sent) { sent = true; if (opts && typeof opts.pin === 'function') opts.pin(); }
        return graph.put(cache.itemId, json, cache.eTag).then(function (r) {
          cache = { text: json, eTag: r.eTag, itemId: r.id || cache.itemId, lastBy: null };
          baseJson = json;
          storeTag = r.eTag;
          return out;
        }, function (e) {
          if (e && e.conflict) {
            if (n + 1 < MAX_TRIES) log.info('ข้อมูลกลางเปลี่ยนระหว่างบันทึก (412) โหลดใหม่แล้วทำซ้ำ รอบที่ ' + (n + 2));
            return attempt(n + 1, mine);
          }
          if (maybeApplied(e)) {
            log.warn('ไม่แน่ใจว่าบันทึกสำเร็จ (' + (e.status || 'เครือข่าย') + ') โหลดไฟล์มาตรวจ');
            return ensure(true).then(function () {
              if (applied(mine.intent)) return out;
              /* ไม่ได้บันทึกของเรา แต่มีคนตั้งค่าเดียวกันไว้แล้ว — ผลลัพธ์ที่ผู้ใช้ต้องการเป็นจริงอยู่แล้ว ไม่ต้องบันทึกซ้ำ */
              if (!createsSomething(mine.intent) && valuesMatch(mine.intent)) {
                if (out && typeof out === 'object') out.note = 'การบันทึกครั้งนี้ไม่ผ่าน (Microsoft Graph ' + (e.status || 'เครือข่าย') + ') แต่ค่าในไฟล์กลางตอนนี้ตรงกับที่ขออยู่แล้ว (มีคนตั้งค่าเดียวกันไว้) จึงไม่ต้องทำซ้ำ';
                return out;
              }
              throw ToolError('บันทึกไม่สำเร็จ (Microsoft Graph ' + (e.status || 'เครือข่าย') + ') ตรวจไฟล์กลางแล้วยังไม่มีการเปลี่ยนแปลง ลองใหม่อีกครั้ง');
            });
          }
          throw e;
        });
      });
    }
  }

  /**
   * ซ้อมการเขียน (ไม่ส่งอะไรขึ้น): ตรวจสวิตช์/รุ่น/ตัวตน แล้วทำ fn บน Store ที่โหลดไฟล์ล่าสุด รวมการตรวจก่อนส่ง (validateUpload / สิทธิ์)
   * คืนผลของ fn เพื่อสรุปให้ผู้ใช้ยืนยันก่อนเขียนจริง — Store ถูกคืนเป็นไฟล์เดิมเสมอ (โหลดใหม่จากไฟล์ที่จำไว้ในครั้งถัดไป)
   * ผิดตรงไหน (ToolError) = ผู้ใช้ไม่ต้องถูกถามเรื่องที่ทำไม่ได้อยู่แล้ว · คิวเดียวกับอ่าน/เขียน แต่ไม่ถือคิวระหว่างรอผู้ใช้กดยืนยัน
   */
  function dryRun(fn) {
    return serial(function () {
      return loadFlags().then(function (f) {
        applyFlags(f);
        if (writesOff(f)) throw ToolError('ผู้ดูแลปิดการแก้ไขผ่าน Claude ไว้ชั่วคราว (flags.json: mcpWrites) — ยังอ่านข้อมูลได้ตามปกติ');
        return ensure(false);
      }).then(function () {
        var nv = tooNew();
        if (nv) throw ToolError('ไฟล์กลางมาจาก Orbit รุ่นใหม่กว่า (รุ่น ' + nv + ' > ' + S.SCHEMA + ') จึงไม่เขียนทับ — อัปเดตส่วนขยาย Orbit ก่อน');
        var u = me();
        if (S.db.users.every(function (x) { return x.sample; })) throw ToolError('ข้อมูลที่โหลดมาเป็นข้อมูลตัวอย่าง ไม่เขียนทับข้อมูลกลาง');
        denies.length = 0;
        storeTag = null;                       // Store จะถูกแก้ระหว่างซ้อม — ครั้งหน้าโหลดจากไฟล์ที่จำไว้ใหม่เสมอ
        try {
          var out = fn(u, { denies: denies, dryRun: true });
          var json = S.snapshotJSON();
          if (json !== baseJson) {
            var v = S.validateUpload(json, baseJson);
            if (!v.ok) throw ToolError('ข้อมูลหลังแก้ไม่ผ่านการตรวจความถูกต้อง จึงไม่บันทึก (' + v.errors.slice(0, 3).join(', ') + ')');
            if (S.detectPermChanges(JSON.parse(baseJson), JSON.parse(json), {}).length) throw ToolError('การแก้นี้จะเปลี่ยนสิทธิ์/สมาชิก ซึ่งทำผ่าน Claude ไม่ได้ — ทำในแอป Orbit แทน');
          }
          return out;
        } finally {
          storeTag = null;
        }
      });
    });
  }

  return {
    read: read, write: write, dryRun: dryRun, me: me, ensure: ensure,
    reset: function () { cache = { text: null, eTag: null, itemId: null }; storeTag = null; baseJson = null; },
    _cache: function () { return cache; }
  };
}

var apvBase = null;     // ค่า approvals ใน config.js (ร่วมทุกตัวที่ create เพราะ OrbitConfig เป็นของกลาง)

/* สวิตช์ปิดการเขียนผ่าน Claude: flags.json ที่รากของเว็บแอป (ไฟล์เดียวกับสวิตช์ปิดฟีเจอร์อื่น)
 * จำผลไว้ 60 วินาที · ดึงไม่ได้ (ออฟไลน์) = ใช้ค่าล่าสุด ไม่เคยได้เลย = เปิด (แบบเดียวกับแอป) */
function defaultFlags(settings, fetchImpl) {
  var last = null, at = 0;
  var doFetch = fetchImpl || function (u, o) { return fetch(u, o); };
  return function () {
    if (last && Date.now() - at < 60000) return Promise.resolve(last);
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 5000) : null;
    return doFetch(settings.flagsUrl + '?_=' + Date.now(), { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && typeof j === 'object') { last = j; at = Date.now(); } return last || {}; })
      .catch(function () { return last || {}; })
      .then(function (v) { if (timer) clearTimeout(timer); return v; });
  };
}

module.exports = { create: create, ToolError: ToolError };
