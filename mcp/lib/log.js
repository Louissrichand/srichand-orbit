/* Orbit MCP — บันทึกการทำงานลง stderr เท่านั้น (stdout เป็นช่องโปรโตคอล MCP ห้ามมีอย่างอื่นปน)
 *
 * ทุกข้อความผ่าน redact() ก่อนเสมอ: โทเคน (JWT eyJ…), "Bearer …", code/refresh_token/access_token ในข้อความ
 * ไม่มีทางหลุดลงบันทึกของ Claude Desktop แม้ error จากเครือข่ายจะพกมาด้วย */
'use strict';

var sink = function (line) { process.stderr.write(line + '\n'); };

var PATTERNS = [
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\.?[A-Za-z0-9_-]*/g, '[token]'],
  [/(Bearer\s+)[^\s"']+/gi, '$1[token]'],
  [/((?:access_token|refresh_token|id_token|code|code_verifier|device_code|client_secret)["']?\s*[:=]\s*["']?)[^\s"'&,}]+/gi, '$1[redacted]'],
  [/([?&](?:code|state|code_verifier)=)[^&\s"']+/gi, '$1[redacted]']
];

function redact(s) {
  var out = String(s == null ? '' : s);
  PATTERNS.forEach(function (p) { out = out.replace(p[0], p[1]); });
  return out;
}

function fmt(args) {
  return Array.prototype.map.call(args, function (a) {
    if (a instanceof Error) return a.message;
    if (a && typeof a === 'object') { try { return JSON.stringify(a); } catch (e) { return String(a); } }
    return String(a);
  }).join(' ');
}

function write(level, args) {
  try { sink('[orbit-mcp] ' + level + ' ' + redact(fmt(args))); } catch (e) { /* ปิด stderr แล้ว */ }
}

module.exports = {
  info: function () { write('info', arguments); },
  warn: function () { write('warn', arguments); },
  error: function () { write('error', arguments); },
  redact: redact,
  /** เทสต์ใช้ดักข้อความ */
  setSink: function (fn) { var old = sink; sink = fn; return old; }
};
