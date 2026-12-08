/* ตรวจความปลอดภัย M1/L3/L4 — CSP ใน index.html กับ staticwebapp.config.json ต้องตรงกัน และแคบตามที่ตั้งใจ
 * ทำงานเฉพาะใน Node (ต้องอ่านไฟล์) — ในเบราว์เซอร์ข้ามไปเฉย ๆ */
if (typeof require === 'function' && typeof process !== 'undefined') {
  (function () {
    var fs = require('fs');
    var path = require('path');
    var root = path.resolve(__dirname, '..', '..');
    function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }
    function parse(csp) {
      var out = {};
      String(csp || '').split(';').forEach(function (d) {
        var p = d.trim().split(/\s+/).filter(Boolean);
        if (p.length) out[p[0]] = p.slice(1);
      });
      return out;
    }
    var html = read('index.html');
    var meta = (html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/) || [])[1];
    var csp = parse(meta);
    var swa = JSON.parse(read('staticwebapp.config.json'));
    var hdr = parse(swa.globalHeaders && swa.globalHeaders['Content-Security-Policy']);

    test('CSP: script-src เป็นไฟล์ที่ระบุเต็มเส้นทาง ไม่ใช่ทั้งโดเมน CDN (M1)', function () {
      ok(meta, 'ไม่พบ CSP ใน index.html');
      var s = csp['script-src'];
      eq(s.indexOf("'unsafe-inline'"), -1);
      eq(s.indexOf("'unsafe-eval'"), -1);
      s.filter(function (x) { return x !== "'self'"; }).forEach(function (x) {
        ok(/^https:\/\/[^/]+\/.+\.js$/.test(x), 'script-src ต้องเป็นไฟล์ .js เต็มเส้นทาง: ' + x);
      });
      /* ไฟล์ CDN ที่ index.html/ตัวโหลด Excel ใช้จริงต้องอยู่ในรายการ และมี SRI */
      var cdn = (html.match(/<script src="(https:[^"]+)" integrity="sha384-[^"]+"/g) || []).map(function (t) { return t.match(/src="([^"]+)"/)[1]; });
      ok(cdn.length >= 1, 'สคริปต์ CDN ต้องมี integrity');
      cdn.forEach(function (u) { ok(s.indexOf(u) >= 0, u + ' ไม่อยู่ใน script-src'); });
      var x4c = read('app/sprint4c.js');
      var xl = (x4c.match(/XLSX_URL = '([^']+)'/) || [])[1];
      ok(xl && s.indexOf(xl) >= 0, 'ไฟล์ SheetJS ต้องอยู่ใน script-src');
      ok(/s\.integrity = 'sha384-/.test(x4c), 'ตัวโหลด SheetJS ต้องใส่ SRI');
    });

    test('CSP: object-src none, base-uri self, form-action self (M1)', function () {
      eq(csp['object-src'], ["'none'"]);
      eq(csp['base-uri'], ["'self'"]);
      eq(csp['form-action'], ["'self'"]);
    });

    test('CSP: connect-src/img-src ไม่มี https: ทั้งหมด และมีโฮสต์ SharePoint ของบริษัทตาม config (L3)', function () {
      ['connect-src', 'img-src'].forEach(function (k) {
        ok(csp[k].indexOf('https:') < 0, k + ' ห้ามเป็น https: ทั้งหมด');
        ok(csp[k].indexOf('https://*.sharepoint.com') < 0, k + ' ห้ามเป็น *.sharepoint.com ทั้งหมด');
        S.tenantHosts().forEach(function (h) { ok(csp[k].indexOf('https://' + h) >= 0, k + ' ขาด ' + h + ' (siteHostname ใน app/config.js)'); });
      });
    });

    test('CSP: frame-src ไม่ใช่ https: ทั้งหมด และครอบทุกโฮสต์ในรายการสื่อฝัง + login (L4)', function () {
      var f = csp['frame-src'];
      ok(f.indexOf('https:') < 0, 'frame-src ห้ามเป็น https: ทั้งหมด');
      ok(f.indexOf('https://login.microsoftonline.com') >= 0, 'MSAL ต่ออายุผ่าน iframe');
      /* ลิงก์ตัวอย่างของแต่ละบริการ → src ที่ฝังจริงต้องอยู่ใน frame-src */
      var samples = ['https://docs.google.com/document/d/abc/edit', 'https://drive.google.com/file/d/abc/view', 'https://www.figma.com/file/abc/x',
        'https://miro.com/app/board/abc=/', 'https://www.loom.com/share/abc', 'https://youtu.be/abc', 'https://srichand.sharepoint.com/:w:/r/sites/x/_layouts/15/Doc.aspx?id=1',
        'https://forms.office.com/r/abc', 'https://www.canva.com/design/abc/view'];
      samples.forEach(function (u) {
        var fr = S.embedFrame(u);
        ok(fr, 'ฝังไม่ได้: ' + u);
        var h = new URL(fr.src).hostname;
        ok(f.some(function (src) {
          var m = /^https:\/\/(\*\.)?(.+)$/.exec(src);
          return m && (m[1] ? h.slice(-(m[2].length + 1)) === '.' + m[2] : h === m[2]);
        }), h + ' ไม่อยู่ใน frame-src');
      });
    });

    test('staticwebapp.config.json: CSP เดียวกับ index.html + frame-ancestors none + HSTS', function () {
      var a = JSON.parse(JSON.stringify(hdr));
      eq(a['frame-ancestors'], ["'none'"]);
      delete a['frame-ancestors'];
      eq(a, csp);
      ok(/max-age=\d{7,}/.test(swa.globalHeaders['Strict-Transport-Security'] || ''), 'ต้องมี HSTS');
      eq(swa.globalHeaders['X-Frame-Options'], 'DENY');
    });
  })();
}
