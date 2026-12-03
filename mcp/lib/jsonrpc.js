/* Orbit MCP — JSON-RPC 2.0 ผ่าน stdio (หนึ่งข้อความต่อหนึ่งบรรทัด) ตามสเปก MCP ไม่พึ่งไลบรารี
 *
 * รองรับสองยุคของโปรโตคอล (dual-era ตามหน้า Versioning ของสเปก 2026-07-28):
 *   - ยุคใหม่ (2026-07-28): ทุกคำขอพก _meta["io.modelcontextprotocol/protocolVersion"] ไม่มี initialize
 *     มี server/discover · ผลลัพธ์มี resultType: "complete" และ _meta serverInfo
 *   - ยุคเดิม (2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05): จับมือด้วย initialize แล้วค่อยเรียกเครื่องมือ
 * Claude Desktop / Claude Code รุ่นไหนก็คุยได้
 *
 * ชุดคำขอแบบอาร์เรย์ (JSON-RPC batch — มีในรุ่น 2025-03-26) รับได้ ตอบเป็นอาร์เรย์
 * notifications/cancelled: คำขอที่ถูกยกเลิกไม่ได้คำตอบ และตัวจัดการถามได้ว่าถูกยกเลิกหรือยัง (ctx.isCancelled) */
'use strict';

var log = require('./log');

var MODERN = ['2026-07-28'];
var LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
var META_VER = 'io.modelcontextprotocol/protocolVersion';
var META_CAPS = 'io.modelcontextprotocol/clientCapabilities';
var META_SERVER = 'io.modelcontextprotocol/serverInfo';

var E = { PARSE: -32700, INVALID: -32600, NO_METHOD: -32601, PARAMS: -32602, INTERNAL: -32603, VERSION: -32022 };

function RpcError(code, message, data) {
  var e = new Error(message);
  e.rpcCode = code;
  if (data !== undefined) e.rpcData = data;
  return e;
}

function own(o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); }

/**
 * @param opts.serverInfo { name, version }
 * @param opts.instructions ข้อความแนะนำให้โมเดล
 * @param opts.capabilities { tools: {} }
 * @param opts.handlers { 'tools/list': fn(params, ctx) → result|Promise, ... }
 * @param opts.write fn(line) — เขียนหนึ่งบรรทัดออก (ค่าเริ่มต้น stdout)
 */
function createServer(opts) {
  var write = opts.write || function (line) { process.stdout.write(line + '\n'); };
  var legacyVersion = null;          // ตั้งเมื่อมี initialize (ยุคเดิม ผูกกับ process นี้)
  var buf = '';
  var running = {};                  // รหัสคำขอที่กำลังทำ → { cancelled }

  function ok(id, result, modern) {
    if (modern) {
      result = Object.assign({ resultType: 'complete' }, result);
      result._meta = Object.assign({}, result._meta || {});
      result._meta[META_SERVER] = opts.serverInfo;
    }
    return { jsonrpc: '2.0', id: id, result: result };
  }
  function err(id, code, message, data) {
    var e = { code: code, message: message };
    if (data !== undefined) e.data = data;
    return { jsonrpc: '2.0', id: id === undefined ? null : id, error: e };
  }

  function discoverResult() {
    var r = { supportedVersions: MODERN.concat(LEGACY), capabilities: opts.capabilities };
    if (opts.instructions) r.instructions = opts.instructions;
    return r;
  }

  function key(id) { return typeof id + ':' + String(id); }

  /** จัดการหนึ่งข้อความ คืน Promise<คำตอบ | null> (null = ไม่ต้องตอบ) */
  function handle(msg) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      if (msg && typeof msg === 'object' && !Array.isArray(msg) && ('result' in msg || 'error' in msg)) return Promise.resolve(null);   // คำตอบจากฝั่ง client — เราไม่ได้ถามอะไร
      return Promise.resolve(err(msg && typeof msg === 'object' ? msg.id : null, E.INVALID, 'Invalid Request'));
    }
    var isNote = !('id' in msg);
    if (!isNote && (msg.id === null || (typeof msg.id !== 'string' && typeof msg.id !== 'number'))) {
      return Promise.resolve(err(null, E.INVALID, 'Invalid Request: id'));
    }
    var params = msg.params && typeof msg.params === 'object' ? msg.params : {};
    if (isNote) {
      if (msg.method === 'notifications/cancelled' && params.requestId != null) {
        var r = running[key(params.requestId)];
        if (r) { r.cancelled = true; log.info('client ยกเลิกคำขอ ' + String(params.requestId)); }
      }
      return Promise.resolve(null);   // notifications/initialized ฯลฯ ไม่ต้องตอบ
    }

    var meta = params._meta && typeof params._meta === 'object' ? params._meta : null;
    var ver = meta && meta[META_VER];
    var modern = !!ver;

    if (msg.method === 'initialize') {
      var want = String(params.protocolVersion || '');
      legacyVersion = LEGACY.indexOf(want) >= 0 ? want : LEGACY[0];
      return Promise.resolve(ok(msg.id, {
        protocolVersion: legacyVersion,
        capabilities: opts.capabilities,
        serverInfo: opts.serverInfo,
        instructions: opts.instructions
      }, false));
    }
    if (modern) {
      if (MODERN.indexOf(ver) < 0) return Promise.resolve(err(msg.id, E.VERSION, 'Unsupported protocol version', { supported: MODERN.concat(LEGACY), requested: ver }));
      if (!meta[META_CAPS] || typeof meta[META_CAPS] !== 'object') return Promise.resolve(err(msg.id, E.PARAMS, 'Missing _meta ' + META_CAPS));
    }
    if (msg.method === 'server/discover') return Promise.resolve(ok(msg.id, discoverResult(), true));
    if (msg.method === 'ping') return Promise.resolve(ok(msg.id, {}, modern));

    var h = own(opts.handlers, msg.method) ? opts.handlers[msg.method] : null;
    if (typeof h !== 'function') return Promise.resolve(err(msg.id, E.NO_METHOD, 'Method not found: ' + msg.method));
    var k = key(msg.id), state = { cancelled: false };
    running[k] = state;
    var ctx = { modern: modern, version: modern ? ver : legacyVersion, isCancelled: function () { return state.cancelled; },
      /* งานเริ่มมีผลแล้ว (เช่นส่งไฟล์ขึ้นแล้ว) — ยกเลิกที่มาทีหลังไม่ทำให้คำตอบหาย (สเปกอนุญาตให้ไม่สนการยกเลิกที่มาช้า) */
      pin: function () { state.pinned = true; } };
    return Promise.resolve().then(function () { return h(params, ctx); }).then(function (result) {
      return ok(msg.id, result || {}, modern);
    }, function (e) {
      if (e && e.rpcCode) return err(msg.id, e.rpcCode, e.message, e.rpcData);
      if (!(e && e.cancelled)) log.error('คำขอ ' + msg.method + ' ล้มเหลว', e && e.stack ? e.stack : e);
      return err(msg.id, E.INTERNAL, 'Internal error');
    }).then(function (res) {
      if (running[k] === state) delete running[k];
      return state.cancelled && !state.pinned ? null : res;      // ถูกยกเลิกก่อนมีผล = ไม่ตอบ (ตามสเปก cancellation)
    });
  }

  function dispatch(msg) {
    if (!Array.isArray(msg)) return handle(msg).then(function (res) { if (res) write(JSON.stringify(res)); });
    if (!msg.length) { write(JSON.stringify(err(null, E.INVALID, 'Invalid Request: empty batch'))); return Promise.resolve(); }
    return Promise.all(msg.map(handle)).then(function (list) {
      var out = list.filter(Boolean);
      if (out.length) write(JSON.stringify(out));
    });
  }

  /** รับข้อความดิบจาก stdin (เป็นท่อนได้) แยกบรรทัดแล้วจัดการทีละข้อความ คืน Promise ของทุกข้อความในท่อนนี้ */
  function feed(chunk) {
    buf += chunk;
    var jobs = [];
    var i;
    while ((i = buf.indexOf('\n')) >= 0) {
      var line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      var msg;
      try { msg = JSON.parse(line); } catch (e) { write(JSON.stringify(err(null, E.PARSE, 'Parse error'))); continue; }
      jobs.push(dispatch(msg));
    }
    return Promise.all(jobs);
  }

  return { feed: feed, handle: handle, _legacy: function () { return legacyVersion; } };
}

module.exports = { createServer: createServer, RpcError: RpcError, E: E, MODERN: MODERN, LEGACY: LEGACY, META_VER: META_VER, META_CAPS: META_CAPS };
