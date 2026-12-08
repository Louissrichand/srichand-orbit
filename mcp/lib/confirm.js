/* Orbit MCP — ให้ผู้ใช้กดยืนยันทุกการเขียนผ่านหน้าต่างของ Claude (MCP elicitation) ก่อนบันทึกจริง
 *
 * กันข้อความแฝงคำสั่ง (prompt injection) ที่พาให้ Claude เรียกเครื่องมือเขียนเอง: ผู้ใช้เห็นสรุปสั้น ๆ จากส่วนขยาย (ไม่ใช่จากโมเดล)
 * แล้วกดยืนยัน/ปฏิเสธเอง — ใช้เฉพาะเมื่อ client ประกาศ capability "elicitation" (แบบฟอร์ม) ไม่ประกาศ = ทำแบบเดิม (Claude ถามในแชต)
 *
 * สองยุคของโปรโตคอล:
 *   - ยุคเดิม (initialize, 2025-06-18/2025-11-25): ส่งคำขอ elicitation/create ไปหา client ระหว่างทำ tools/call แล้วรอคำตอบ
 *   - ยุคใหม่ (2026-07-28): ตอบ tools/call ด้วย InputRequiredResult (resultType "input_required") ที่มี inputRequests + requestState
 *     client ถามผู้ใช้แล้วเรียก tools/call ใหม่พร้อม inputResponses และ requestState เดิม (Multi Round-Trip Requests)
 *     requestState ลงลายมือ HMAC-SHA256 ด้วยกุญแจสุ่มของ process นี้ ผูกกับผู้ใช้ที่ล็อกอิน + ชื่อเครื่องมือ + อาร์กิวเมนต์ (digest)
 *     มีอายุ 10 นาที และใช้ได้ครั้งเดียว (จำ nonce ที่ใช้แล้ว) — ปลอม/แก้/ใช้กับคำขออื่น/ใช้ซ้ำ = ปฏิเสธ ไม่เขียน
 *
 * ก่อนถาม ซ้อมการเขียนก่อน (orbit.dryRun) — ทำไม่ได้อยู่แล้ว (สิทธิ์ ข้อมูลผิด) ตอบ error ทันทีโดยไม่ต้องถามผู้ใช้
 * ผู้ใช้ปฏิเสธ/ปิดหน้าต่าง/หมดเวลา = ไม่เขียน และตอบผลปกติ (ไม่ใช่ error) บอกโมเดลว่าอย่าเรียกซ้ำเอง */
'use strict';

var crypto = require('crypto');
var ToolError = require('./orbit').ToolError;

var KEY = 'orbit_confirm_write';
var TTL_MS = 10 * 60 * 1000;
var WAIT_MS = 10 * 60 * 1000;

function b64u(buf) { return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64u(s) { return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64'); }
function own(o, k) { return !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k); }

/** JSON ที่เรียงคีย์เสมอ — digest ของอาร์กิวเมนต์ชุดเดียวกันได้ค่าเดียวกันไม่ว่าลำดับคีย์ */
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}

/** client รับแบบฟอร์มยืนยันได้ไหม — { elicitation: {} } = แบบฟอร์ม (เข้ากันได้ย้อนหลัง) · { elicitation: { url: {} } } อย่างเดียว = ไม่ได้ */
function supportsForm(caps) {
  var el = caps && typeof caps === 'object' ? caps.elicitation : null;
  if (!el || typeof el !== 'object' || Array.isArray(el)) return false;
  if (!own(el, 'form') && !own(el, 'url')) return true;
  return own(el, 'form');
}

/**
 * @param opts.secret (ไม่บังคับ) กุญแจ HMAC · opts.now (ไม่บังคับ) นาฬิกา · opts.ttlMs / opts.waitMs (ไม่บังคับ)
 */
function create(opts) {
  opts = opts || {};
  var secret = opts.secret || crypto.randomBytes(32);
  var now = opts.now || function () { return Date.now(); };
  var ttl = opts.ttlMs || TTL_MS, wait = opts.waitMs || WAIT_MS;
  var used = {};                          // nonce ที่ใช้แล้ว → หมดอายุเมื่อ

  function mac(body) { return b64u(crypto.createHmac('sha256', secret).update(body).digest()); }
  function sign(payload) { var body = b64u(JSON.stringify(payload)); return body + '.' + mac(body); }
  function verify(state) {
    if (typeof state !== 'string' || state.length > 2000) return null;
    var i = state.indexOf('.');
    if (i < 1) return null;
    var body = state.slice(0, i), sig = state.slice(i + 1);
    var want = Buffer.from(mac(body)), got = Buffer.from(sig);
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
    try { return JSON.parse(unb64u(body).toString('utf8')); } catch (e) { return null; }
  }
  function digest(tool, args) { return b64u(crypto.createHash('sha256').update(tool + '\n' + stable(args || {})).digest()); }
  function prune() { var t = now(); Object.keys(used).forEach(function (k) { if (used[k] < t) delete used[k]; }); }

  /** ยุคเดิม: ถามระหว่างคำขอได้ · ยุคใหม่: InputRequiredResult · ไม่รองรับ = null (ทำแบบเดิม) */
  function mode(ctx) {
    if (!ctx || !supportsForm(ctx.clientCaps)) return null;
    if (ctx.modern) return 'mrtr';
    if (typeof ctx.request === 'function' && ctx.version !== '2024-11-05' && ctx.version !== '2025-03-26') return 'request';
    return null;
  }

  function elicitParams(message, ctx) {
    var p = { message: message, requestedSchema: { type: 'object', properties: {} } };
    /* mode มีตั้งแต่ 2025-11-25 — รุ่น 2025-06-18 ไม่ส่ง (ไม่ระบุ = แบบฟอร์มอยู่แล้ว) */
    if (ctx.modern || ctx.version === '2025-11-25') p = { mode: 'form', message: p.message, requestedSchema: p.requestedSchema };
    return p;
  }

  function declined(action) {
    return {
      performed: false, confirmed: false, action: action,
      message: action === 'timeout' ? 'ไม่ได้รับการยืนยันจากผู้ใช้ภายในเวลา จึงไม่ได้บันทึกอะไร'
        : 'ผู้ใช้ไม่ยืนยัน จึงไม่ได้บันทึกอะไร — อย่าเรียกซ้ำเว้นแต่ผู้ใช้สั่งใหม่ในแชต'
    };
  }

  /**
   * @param o.ctx บริบทของคำขอ (จาก jsonrpc + inputResponses/requestState ของยุคใหม่)
   * @param o.tool ชื่อเครื่องมือ · o.args อาร์กิวเมนต์ (ใช้ทำ digest)
   * @param o.principal () → รหัสผู้ใช้ที่ล็อกอิน
   * @param o.summarize () → Promise<ข้อความสรุป | null> (ซ้อมเขียน · null = ไม่มีอะไรเปลี่ยน ไม่ต้องถาม)
   * @param o.perform () → Promise<ผลจริง>
   * @returns Promise<ผล | { performed:false… } | { inputRequired: true, inputRequests, requestState }>
   */
  function run(o) {
    var ctx = o.ctx || {}, m = mode(ctx);
    if (!m) return o.perform();
    var dig = digest(o.tool, o.args);

    if (m === 'mrtr') {
      var responses = ctx.inputResponses && typeof ctx.inputResponses === 'object' ? ctx.inputResponses : null;
      var resp = own(responses, KEY) ? responses[KEY] : null;
      if (ctx.requestState != null || resp) {
        var st = verify(ctx.requestState);
        if (!st || st.k !== KEY) return Promise.reject(ToolError('การยืนยันไม่ถูกต้อง (requestState ถูกแก้หรือไม่ได้มาจากส่วนขยายนี้) จึงไม่ได้บันทึก — เรียกเครื่องมือใหม่อีกครั้ง'));
        if (st.sub !== o.principal() || st.dig !== dig) return Promise.reject(ToolError('การยืนยันนี้ไม่ตรงกับคำขอหรือผู้ใช้ปัจจุบัน จึงไม่ได้บันทึก — เรียกเครื่องมือใหม่อีกครั้ง'));
        prune();
        if (own(used, st.n)) return Promise.reject(ToolError('การยืนยันนี้ใช้ไปแล้ว จึงไม่บันทึกซ้ำ — ถ้าต้องการทำอีกครั้ง ให้เรียกเครื่องมือใหม่'));
        if (st.exp >= now() && resp && typeof resp === 'object') {
          used[st.n] = st.exp;
          if (resp.action === 'accept') return o.perform();
          return Promise.resolve(declined(resp.action === 'decline' ? 'decline' : 'cancel'));
        }
        /* หมดอายุ หรือ client ไม่ได้ส่งคำตอบมา = ถามใหม่ (ตามสเปก MRTR) */
      }
      return o.summarize().then(function (msg) {
        if (!msg) return o.perform();
        var req = {};
        req[KEY] = { method: 'elicitation/create', params: elicitParams(msg, ctx) };
        return { inputRequired: true, inputRequests: req,
          requestState: sign({ k: KEY, sub: o.principal(), dig: dig, exp: now() + ttl, n: b64u(crypto.randomBytes(12)) }) };
      });
    }

    return o.summarize().then(function (msg) {
      if (!msg) return o.perform();
      return ctx.request('elicitation/create', elicitParams(msg, ctx), { timeoutMs: wait }).then(function (res) {
        if (res && res.action === 'accept') return o.perform();
        return declined(res && res.action === 'decline' ? 'decline' : 'cancel');
      }, function (e) {
        if (e && e.cancelled) throw e;                       // คำขอถูกยกเลิก/ปิดท่อ — ไม่เขียน ไม่ตอบ
        if (e && e.timeout) return declined('timeout');
        /* client ประกาศว่ารองรับแต่ถามไม่สำเร็จ — ไม่เขียนโดยไม่มีการยืนยัน */
        throw ToolError('ขอให้ผู้ใช้ยืนยันผ่านหน้าต่างของ Claude ไม่สำเร็จ จึงไม่ได้บันทึก (' + String(e && e.message || e).slice(0, 120) + ')');
      });
    });
  }

  return { run: run, mode: mode, _sign: sign, _verify: verify, _digest: digest };
}

module.exports = { create: create, KEY: KEY, supportsForm: supportsForm, stable: stable };
