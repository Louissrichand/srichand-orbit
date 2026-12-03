/* Orbit MCP — JSON-RPC 2.0 ผ่าน stdio (หนึ่งข้อความต่อหนึ่งบรรทัด) ตามสเปก MCP ไม่พึ่งไลบรารี
 *
 * รองรับสองยุคของโปรโตคอล (dual-era ตามหน้า Versioning ของสเปก 2026-07-28):
 *   - ยุคใหม่ (2026-07-28): ทุกคำขอพก _meta["io.modelcontextprotocol/protocolVersion"] ไม่มี initialize
 *     มี server/discover · ผลลัพธ์มี resultType: "complete" และ _meta serverInfo
 *   - ยุคเดิม (2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05): จับมือด้วย initialize แล้วค่อยเรียกเครื่องมือ
 * Claude Desktop / Claude Code รุ่นไหนก็คุยได้ */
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

  function send(msg) { write(JSON.stringify(msg)); }

  function reply(id, result, modern) {
    if (modern) {
      result = Object.assign({ resultType: 'complete' }, result);
      result._meta = Object.assign({}, result._meta || {});
      result._meta[META_SERVER] = opts.serverInfo;
    }
    send({ jsonrpc: '2.0', id: id, result: result });
  }
  function fail(id, code, message, data) {
    var err = { code: code, message: message };
    if (data !== undefined) err.data = data;
    send({ jsonrpc: '2.0', id: id === undefined ? null : id, error: err });
  }

  function discoverResult() {
    var r = { supportedVersions: MODERN.concat(LEGACY), capabilities: opts.capabilities };
    if (opts.instructions) r.instructions = opts.instructions;
    return r;
  }

  function handle(msg) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      if (msg && typeof msg === 'object' && !Array.isArray(msg) && ('result' in msg || 'error' in msg)) return Promise.resolve();   // คำตอบจากฝั่ง client — เราไม่ได้ถามอะไร ทิ้ง
      fail(msg && msg.id, E.INVALID, 'Invalid Request');
      return Promise.resolve();
    }
    var isNote = !('id' in msg);
    if (!isNote && (msg.id === null || (typeof msg.id !== 'string' && typeof msg.id !== 'number'))) {
      fail(null, E.INVALID, 'Invalid Request: id');
      return Promise.resolve();
    }
    var params = msg.params && typeof msg.params === 'object' ? msg.params : {};
    if (isNote) return Promise.resolve();         // notifications/initialized, notifications/cancelled … ไม่ต้องตอบ

    var meta = params._meta && typeof params._meta === 'object' ? params._meta : null;
    var ver = meta && meta[META_VER];
    var modern = !!ver;

    if (msg.method === 'initialize') {
      var want = String(params.protocolVersion || '');
      legacyVersion = LEGACY.indexOf(want) >= 0 ? want : LEGACY[0];
      reply(msg.id, {
        protocolVersion: legacyVersion,
        capabilities: opts.capabilities,
        serverInfo: opts.serverInfo,
        instructions: opts.instructions
      }, false);
      return Promise.resolve();
    }
    if (modern) {
      if (MODERN.indexOf(ver) < 0) {
        fail(msg.id, E.VERSION, 'Unsupported protocol version', { supported: MODERN.concat(LEGACY), requested: ver });
        return Promise.resolve();
      }
      if (!meta[META_CAPS] || typeof meta[META_CAPS] !== 'object') {
        fail(msg.id, E.PARAMS, 'Missing _meta ' + META_CAPS);
        return Promise.resolve();
      }
    }
    if (msg.method === 'server/discover') { reply(msg.id, discoverResult(), true); return Promise.resolve(); }
    if (msg.method === 'ping') { reply(msg.id, {}, modern); return Promise.resolve(); }

    var h = opts.handlers[msg.method];
    if (!h) { fail(msg.id, E.NO_METHOD, 'Method not found: ' + msg.method); return Promise.resolve(); }
    var ctx = { modern: modern, version: modern ? ver : legacyVersion };
    return Promise.resolve().then(function () { return h(params, ctx); }).then(function (result) {
      reply(msg.id, result || {}, modern);
    }, function (e) {
      if (e && e.rpcCode) { fail(msg.id, e.rpcCode, e.message, e.rpcData); return; }
      log.error('คำขอ ' + msg.method + ' ล้มเหลว', e && e.stack ? e.stack : e);
      fail(msg.id, E.INTERNAL, 'Internal error');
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
      try { msg = JSON.parse(line); } catch (e) { fail(null, E.PARSE, 'Parse error'); continue; }
      jobs.push(handle(msg));
    }
    return Promise.all(jobs);
  }

  return { feed: feed, handle: handle, _legacy: function () { return legacyVersion; } };
}

module.exports = { createServer: createServer, RpcError: RpcError, E: E, MODERN: MODERN, LEGACY: LEGACY, META_VER: META_VER, META_CAPS: META_CAPS };
