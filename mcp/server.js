#!/usr/bin/env node
/* Orbit MCP server — ให้ Claude (Claude Desktop / Claude Code) อ่านและจัดการงานใน Orbit ได้แบบเดียวกับ connector ของ Asana
 *
 * รันในเครื่องของผู้ใช้เอง (stdio) ไม่มีเซิร์ฟเวอร์กลาง ไม่มี npm dependency
 * ข้อมูลทีมอ่าน/เขียนตรงกับไฟล์กลางบน SharePoint ผ่าน Microsoft Graph ด้วยบัญชีของผู้ใช้เอง
 * กติกาสิทธิ์และการตรวจข้อมูลทั้งหมดมาจาก app/store.js ตัวเดียวกับแอป
 *
 * ใช้กับ Claude Code:  claude mcp add orbit -- node <ที่อยู่ repo>/mcp/server.js
 * รายละเอียด: docs/MCP.md */
'use strict';

var VERSION = '0.1.0';

var log = require('./lib/log');
var settingsLib = require('./lib/settings');
var loader = require('./lib/store-loader');
var jsonrpc = require('./lib/jsonrpc');
var authLib = require('./lib/auth');
var graphLib = require('./lib/graph');
var orbitLib = require('./lib/orbit');
var toolsLib = require('./lib/tools');
var dpapi = require('./lib/dpapi');

var INSTRUCTIONS = [
  'Orbit คือแอปจัดการงานของทีม BD ศรีจันทร์ (คล้าย Asana) เครื่องมือ orbit_* อ่านและแก้งานในมุมของผู้ใช้ที่เข้าสู่ระบบ — เห็นและแก้ได้เท่าที่แอปอนุญาต',
  'ถ้าเครื่องมือตอบว่ายังไม่ได้เข้าสู่ระบบ ให้เรียก orbit_sign_in แล้วบอกผู้ใช้ให้ทำตามข้อความ จากนั้นเรียก orbit_whoami',
  'วันที่ส่งเป็น YYYY-MM-DD แบบ ค.ศ. (ปี พ.ศ. ลบ 543) วันนี้ดูได้จาก orbit_whoami หรือ orbit_my_tasks',
  'ก่อนสร้าง/แก้งานจากคำขอที่กำกวม (โปรเจกต์/คนชื่อซ้ำ) ให้ถามผู้ใช้หรือใช้ orbit_list_projects / orbit_list_people ก่อน',
  'ส่งลิงก์ (link) ของงานกลับให้ผู้ใช้เสมอหลังสร้างหรือแก้งาน ทำไม่ได้: ลบงาน จัดการสมาชิก/สิทธิ์ แก้โครงโปรเจกต์ แนบไฟล์'
].join('\n');

function makeDeps() {
  var L = loader.load({ profile: function () { return deps.auth ? deps.auth.profile() : null; } });
  var settings = settingsLib.build(L.config);
  var deps = { Store: L.Store, settings: settings };

  /* เฉพาะชุดทดสอบ: ใส่ Graph/การเข้าสู่ระบบปลอมจากไฟล์ (ต้องตั้งสองตัวแปรพร้อมกัน ใช้งานจริงไม่มีทางตั้ง) */
  var fake = null;
  if (process.env.ORBIT_MCP_TEST === '1' && process.env.ORBIT_MCP_TEST_FAKE) {
    log.warn('โหมดทดสอบ: ใช้ Graph ปลอม (ไม่ต่อ Microsoft)');
    fake = require(require('path').resolve(process.env.ORBIT_MCP_TEST_FAKE)).install({ settings: settings, Store: L.Store });
  }

  deps.auth = fake && fake.auth ? fake.auth : authLib.create({ settings: settings, store: settings.persist && dpapi.available() ? dpapi : null });
  deps.graph = graphLib.create({ settings: settings, token: deps.auth.token, fetch: fake && fake.fetch });
  deps.orbit = orbitLib.create({ Store: L.Store, settings: settings, graph: deps.graph, auth: deps.auth,
    flags: fake && fake.flags, fetch: fake && fake.fetch });
  deps.tools = toolsLib.create({ Store: L.Store, orbit: deps.orbit, auth: deps.auth, settings: settings });
  return deps;
}

function toolResult(obj, isError) {
  var r = { content: [{ type: 'text', text: JSON.stringify(obj, null, 1) }], structuredContent: obj };
  if (isError) r.isError = true;
  return r;
}

function handlers(deps) {
  return {
    'tools/list': function () { return { tools: deps.tools.defs }; },
    'tools/call': function (params) {
      var name = params && params.name;
      if (typeof name !== 'string' || !deps.tools.has(name)) throw jsonrpc.RpcError(jsonrpc.E.PARAMS, 'Unknown tool: ' + String(name));
      var args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments) ? params.arguments : {};
      return deps.tools.call(name, args).then(function (out) {
        return toolResult(out, false);
      }, function (e) {
        var o = { error: log.redact(e && e.message ? e.message : String(e)) };
        if (e && e.data) o.detail = e.data;
        if (!e || (!e.toolError && !e.notSignedIn)) log.warn('เครื่องมือ ' + name + ' ล้มเหลว', e && e.message);
        return toolResult(o, true);
      });
    }
  };
}

function main() {
  var deps = makeDeps();
  var srv = jsonrpc.createServer({
    serverInfo: { name: 'orbit', title: 'Orbit (Srichand)', version: VERSION },
    capabilities: { tools: { listChanged: false } },
    instructions: INSTRUCTIONS,
    handlers: handlers(deps)
  });
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', function (chunk) { srv.feed(chunk); });
  process.stdin.on('end', function () { process.exit(0); });
  process.on('uncaughtException', function (e) { log.error('ข้อผิดพลาดที่ไม่ได้จับ', e && e.stack ? e.stack : e); });
  process.on('unhandledRejection', function (e) { log.error('Promise ที่ไม่ได้จับ', e && e.stack ? e.stack : e); });
  log.info('เริ่ม Orbit MCP ' + VERSION + ' (Node ' + process.version + ')');
}

if (require.main === module) main();

module.exports = { VERSION: VERSION, makeDeps: makeDeps, handlers: handlers, toolResult: toolResult, INSTRUCTIONS: INSTRUCTIONS };
