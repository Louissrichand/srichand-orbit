/* Orbit MCP — เก็บการเข้าสู่ระบบข้ามการเปิด Claude ใหม่ (ไม่บังคับ ต้องเปิดเองใน user_config และใช้ได้เฉพาะ Windows)
 *
 * เข้ารหัส refresh token ด้วย Windows DPAPI ขอบเขตผู้ใช้ (CurrentUser) ผ่าน PowerShell ลูก
 *
 * ป้องกันได้: ไฟล์ที่ถูกคัดลอกไปเครื่องอื่นหรือบัญชี Windows อื่น (ถอดไม่ได้) · ไม่มีโทเคนแบบข้อความล้วนลงดิสก์
 *            ข้อมูลส่งผ่าน stdin ของ PowerShell แบบ base64 (ไม่อยู่ในบรรทัดคำสั่ง ไม่โผล่ในรายการโปรเซส ไม่เพี้ยนตาม code page)
 * ป้องกันไม่ได้ (บอกตรง ๆ): โปรแกรมใดก็ตามที่รันในบัญชี Windows เดียวกัน (รวมมัลแวร์) ถอดไฟล์นี้ได้ — DPAPI CurrentUser
 *            ผูกกับบัญชี ไม่ได้ผูกกับโปรแกรม · และการออกจากระบบแค่ลบไฟล์ในเครื่อง ไม่ได้เพิกถอนโทเคนที่ Microsoft (ดู docs/MCP.md ข้อ 3)
 *
 * entropy (ค่าผสมเพิ่มของ DPAPI) สุ่มต่อที่ติดตั้ง เก็บข้างไฟล์ (signin-<รหัส>.key) แทนค่าคงที่ในซอร์สโค้ด
 * ช่วยแค่กันเครื่องมือดึง DPAPI แบบทั่วไปที่รู้ค่าคงที่จาก repo สาธารณะ — โปรแกรมในบัญชีเดียวกันยังอ่านไฟล์ .key ได้ ไม่ได้กันมัลแวร์
 * ไฟล์รุ่นเก่า (ค่าคงที่ ไม่มี .key) อ่านไม่ได้ = ถือว่าไม่ได้จำไว้ ผู้ใช้เข้าสู่ระบบใหม่หนึ่งครั้ง */
'use strict';

var fs = require('fs');
var path = require('path');
var os = require('os');
var cp = require('child_process');
var crypto = require('crypto');

/* ไฟล์แยกตามที่ติดตั้ง (โฟลเดอร์ของส่วนขยายนี้) — ส่วนขยายใน Claude Desktop กับ Claude Code (mcp/server.js ใน repo) บนเครื่องเดียวกัน
 * จึงไม่ลบการเข้าสู่ระบบที่จำไว้ของกันและกันตอนเริ่ม/ออกจากระบบ */
function installTag(dir) {
  return crypto.createHash('sha256').update(String(dir || path.resolve(__dirname, '..')).toLowerCase()).digest('hex').slice(0, 12);
}
function base() { return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'OrbitMCP'); }
function file(dir) { return path.join(base(), 'signin-' + installTag(dir) + '.dpapi'); }
function keyFile(dir) { return path.join(base(), 'signin-' + installTag(dir) + '.key'); }

function available() { return process.platform === 'win32'; }

function ps(script, input) {
  return new Promise(function (resolve, reject) {
    var exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    var child = cp.spawn(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    var out = '', err = '';
    child.stdout.on('data', function (d) { out += d; });
    child.stderr.on('data', function (d) { err += d; });
    child.on('error', reject);
    child.on('close', function (code) {
      if (code !== 0) return reject(new Error('DPAPI ไม่สำเร็จ (' + code + ')' + (err ? ': ' + err.slice(0, 120) : '')));
      resolve(out.trim());
    });
    child.stdin.end(input || '');
  });
}

/* stdin = บรรทัดแรก entropy (base64) · บรรทัดที่สอง ข้อมูล (base64) — ทั้งเข้าและออกเป็น base64 ล้วน ไม่ขึ้นกับ code page ของคอนโซล */
var READ_IN = "Add-Type -AssemblyName System.Security; $all=[Console]::In.ReadToEnd(); $i=$all.IndexOf([char]10); " +
  "$e=[Convert]::FromBase64String($all.Substring(0,$i).Trim()); $d=[Convert]::FromBase64String($all.Substring($i+1).Trim()); ";
var PROTECT = READ_IN + "[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($d,$e,[Security.Cryptography.DataProtectionScope]::CurrentUser))";
var UNPROTECT = READ_IN + "[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($d,$e,[Security.Cryptography.DataProtectionScope]::CurrentUser))";

/** entropy ของที่ติดตั้งนี้ — create = สร้างใหม่ถ้ายังไม่มี (ตอนบันทึก) */
function entropy(create) {
  try {
    var k = fs.readFileSync(keyFile(), 'utf8').trim();
    if (/^[A-Za-z0-9+/]{40,}={0,2}$/.test(k)) return k;
  } catch (e) { /* ยังไม่มี */ }
  if (!create) return null;
  var fresh = crypto.randomBytes(32).toString('base64');
  fs.mkdirSync(base(), { recursive: true });
  fs.writeFileSync(keyFile(), fresh, { encoding: 'utf8', mode: 384 });
  return fresh;
}

function save(obj) {
  if (!available()) return Promise.resolve(false);
  var ent = entropy(true);
  return ps(PROTECT, ent + '\n' + Buffer.from(JSON.stringify(obj), 'utf8').toString('base64')).then(function (b64) {
    fs.mkdirSync(base(), { recursive: true });
    fs.writeFileSync(file(), b64, { encoding: 'utf8', mode: 384 });
    return true;
  });
}

function read() {
  if (!available() || !fs.existsSync(file())) return Promise.resolve(null);
  var ent = entropy(false);
  if (!ent) return Promise.resolve(null);              // ไฟล์รุ่นเก่า (ไม่มี .key) — ให้เข้าสู่ระบบใหม่
  return ps(UNPROTECT, ent + '\n' + fs.readFileSync(file(), 'utf8').trim()).then(function (b64) {
    try { return JSON.parse(Buffer.from(b64, 'base64').toString('utf8')); } catch (e) { return null; }
  }).catch(function () { return null; });
}

/** ลบทั้งไฟล์ที่เข้ารหัสและ entropy ของที่ติดตั้งนี้ (ไม่เพิกถอนโทเคนที่ Microsoft — ดู docs/MCP.md) */
function clear() {
  [file(), keyFile()].forEach(function (f) { try { fs.unlinkSync(f); } catch (e) { /* ไม่มีไฟล์ */ } });
  return Promise.resolve(true);
}

module.exports = { save: save, read: read, clear: clear, available: available, file: file, keyFile: keyFile };
