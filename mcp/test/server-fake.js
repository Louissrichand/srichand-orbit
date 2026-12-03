/* จุดเริ่มสำหรับชุดทดสอบเท่านั้น (ไม่อยู่ใน .mcpb): รัน server.js ตัวจริงด้วย Graph + การเข้าสู่ระบบปลอม
 * ผู้ใช้ปลอมเลือกด้วย ORBIT_MCP_TEST_USER (คีย์ใน fixture.USERS) — ตัวที่ติดตั้งใช้งานจริงไม่อ่านตัวแปรนี้ */
'use strict';

var fake = require('./fake-graph');

/** @param serverModule โมดูล server.js (ใน repo หรือที่แตกจาก .mcpb) */
function run(serverModule) {
  serverModule.main(function (ctx) { return fake.install(ctx); });
}

if (require.main === module) run(require('../server'));

module.exports = { run: run };
