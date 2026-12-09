/* Orbit MCP — ค่าตั้ง: มาจาก app/config.js ตัวเดียวกับแอป (tenant, client id, ไซต์ SharePoint, ที่อยู่ไฟล์)
 * แล้วทับได้ด้วยตัวแปรสภาพแวดล้อม (Claude Desktop ส่งมาจาก user_config ของส่วนขยาย — ค่าว่าง = ใช้ค่าเดิม) */
'use strict';

function env(name) {
  var v = process.env[name];
  if (v == null) return '';
  v = String(v).trim();
  /* Claude Desktop แทน ${user_config.x} ที่ไม่ได้กรอกด้วยข้อความว่าง (บางรุ่นทิ้งข้อความเดิมไว้) */
  if (/^\$\{user_config\./.test(v)) return '';
  return v;
}

function bool(name) { return /^(1|true|yes|on)$/i.test(env(name)); }

function build(appConfig) {
  var c = appConfig || {};
  var s = {
    tenantId: c.tenantId || '',
    clientId: c.clientId || '',
    siteHostname: env('ORBIT_SITE_HOSTNAME') || c.siteHostname || '',
    sitePath: env('ORBIT_SITE_PATH') || c.sitePath || '',
    filePath: env('ORBIT_FILE_PATH') || c.filePath || 'Orbit/orbit-db.json',
    appUrl: (env('ORBIT_APP_URL') || 'https://louissrichand.github.io/srichand-orbit/').replace(/\/?$/, '/'),
    flagsUrl: env('ORBIT_FLAGS_URL') || '',
    signInMethod: /^device$/i.test(env('ORBIT_SIGNIN_METHOD')) ? 'device' : 'browser',
    persist: bool('ORBIT_MCP_PERSIST'),
    /* ขอเท่าที่ส่วนขยายใช้จริง (น้อยกว่าแอป): User.Read = /me ตรวจตัวตนหลังเข้าสู่ระบบ · Files.ReadWrite.All = อ่าน/เขียนไฟล์ข้อมูลกลาง
     * ไม่ขอ User.ReadBasic.All (แอปใช้ดึงชื่อ/รูปคนอื่น ส่วนขยายไม่ได้ใช้) — openid/profile/offline_access เป็นขอบเขตมาตรฐานของการเข้าสู่ระบบ */
    scopes: ['User.Read', 'Files.ReadWrite.All'],
    authority: 'https://login.microsoftonline.com/',
    graph: 'https://graph.microsoft.com/v1.0'
  };
  if (!s.flagsUrl) s.flagsUrl = s.appUrl + 'flags.json';
  return s;
}

module.exports = { build: build, env: env, bool: bool };
