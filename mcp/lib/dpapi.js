/* Orbit MCP — เก็บการเข้าสู่ระบบข้ามการเปิด Claude ใหม่ (ไม่บังคับ ต้องเปิดเองใน user_config และใช้ได้เฉพาะ Windows)
 *
 * เข้ารหัสด้วย Windows DPAPI ขอบเขตผู้ใช้ (CurrentUser) ผ่าน PowerShell ลูก:
 * ถอดได้เฉพาะบัญชี Windows เดียวกันบนเครื่องเดียวกันเท่านั้น ไฟล์ที่ถูกคัดลอกไปเครื่องอื่นหรือบัญชีอื่นเปิดไม่ได้
 * ข้อมูลส่งผ่าน stdin ของ PowerShell (ไม่อยู่ในบรรทัดคำสั่ง ไม่โผล่ในรายการโปรเซส) และไม่มีโทเคนแบบข้อความล้วนลงดิสก์ */
'use strict';

var fs = require('fs');
var path = require('path');
var os = require('os');
var cp = require('child_process');
var crypto = require('crypto');

var ENTROPY = 'orbit-mcp-v1';

/* ไฟล์แยกตามที่ติดตั้ง (โฟลเดอร์ของส่วนขยายนี้) — ส่วนขยายใน Claude Desktop กับ Claude Code (mcp/server.js ใน repo) บนเครื่องเดียวกัน
 * จึงไม่ลบการเข้าสู่ระบบที่จำไว้ของกันและกันตอนเริ่ม/ออกจากระบบ */
function installTag(dir) {
  return crypto.createHash('sha256').update(String(dir || path.resolve(__dirname, '..')).toLowerCase()).digest('hex').slice(0, 12);
}
function file(dir) {
  var base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(base, 'OrbitMCP', 'signin-' + installTag(dir) + '.dpapi');
}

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

var PROTECT = "Add-Type -AssemblyName System.Security; $in=[Console]::In.ReadToEnd(); " +
  "$b=[Text.Encoding]::UTF8.GetBytes($in); $e=[Text.Encoding]::UTF8.GetBytes('" + ENTROPY + "'); " +
  "[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$e,[Security.Cryptography.DataProtectionScope]::CurrentUser))";
var UNPROTECT = "Add-Type -AssemblyName System.Security; $in=[Console]::In.ReadToEnd().Trim(); " +
  "$e=[Text.Encoding]::UTF8.GetBytes('" + ENTROPY + "'); " +
  "[Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($in),$e,[Security.Cryptography.DataProtectionScope]::CurrentUser))";

function save(obj) {
  if (!available()) return Promise.resolve(false);
  return ps(PROTECT, JSON.stringify(obj)).then(function (b64) {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), b64, { encoding: 'utf8', mode: 384 });
    return true;
  });
}

function read() {
  if (!available() || !fs.existsSync(file())) return Promise.resolve(null);
  return ps(UNPROTECT, fs.readFileSync(file(), 'utf8')).then(function (txt) {
    try { return JSON.parse(txt); } catch (e) { return null; }
  }).catch(function () { return null; });
}

function clear() {
  try { fs.unlinkSync(file()); } catch (e) { /* ไม่มีไฟล์ */ }
  return Promise.resolve(true);
}

module.exports = { save: save, read: read, clear: clear, available: available, file: file };
