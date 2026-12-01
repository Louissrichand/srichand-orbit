/* ความสอดคล้องของไฟล์: ทุกสคริปต์ของแอปต้องอยู่ครบใน index.html, sw.js (SHELL) และสคริปต์ build ตามลำดับเดียวกัน
 * พลาดบ่อยตอนเพิ่มไฟล์ใหม่ (ออฟไลน์/ไฟล์เดียวจบจะขาดไฟล์เงียบ ๆ) — ทำงานเฉพาะใน Node (ต้องอ่านไฟล์) */
if (typeof require === 'function' && typeof process !== 'undefined') {
  (function () {
    var fs = require('fs');
    var path = require('path');
    var root = path.resolve(__dirname, '..', '..');
    function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }

    var indexJs = (read('index.html').match(/<script src="(app\/[^"]+\.js)"><\/script>/g) || []).map(function (s) {
      return s.match(/src="([^"]+)"/)[1];
    });

    test('index.html: สคริปต์ของแอปมีอยู่จริง และ errlog/flags โหลดก่อน config', function () {
      ok(indexJs.length > 20, 'อ่านรายการสคริปต์ไม่ได้');
      indexJs.forEach(function (f) { ok(fs.existsSync(path.join(root, f)), 'ไม่มีไฟล์ ' + f); });
      eq(indexJs.slice(0, 3), ['app/errlog.js', 'app/flags.js', 'app/config.js']);
      eq(indexJs[indexJs.length - 1], 'app/main.js');
    });

    test('ทุกไฟล์ใน app/ ถูกลงทะเบียนใน index.html', function () {
      fs.readdirSync(path.join(root, 'app')).filter(function (f) { return /\.js$/.test(f); }).forEach(function (f) {
        ok(indexJs.indexOf('app/' + f) >= 0, 'app/' + f + ' ไม่อยู่ใน index.html');
      });
    });

    test('sw.js: SHELL มีครบทุกสคริปต์ และ VERSION ตรงกับเลขรุ่นของแอป', function () {
      var sw = read('sw.js');
      indexJs.forEach(function (f) { ok(sw.indexOf("'" + f + "'") >= 0, f + ' ไม่อยู่ใน SHELL ของ sw.js'); });
      var v = sw.match(/var VERSION = '([^']+)'/);
      ok(v, 'ไม่พบ VERSION ใน sw.js');
      ok(v[1].slice(-ORBIT_VERSION.length) === ORBIT_VERSION && /-v\d+$/.test(v[1]),
        'VERSION ใน sw.js (' + v[1] + ') ต้องลงท้ายด้วย ' + ORBIT_VERSION + ' (แก้ app/flags.js ให้ตรงกัน)');
    });

    ['build-artifact.ps1', 'build-standalone.ps1'].forEach(function (script) {
      test(script + ': รายชื่อไฟล์เรียงตรงกับ index.html', function () {
        var src = read(script);
        var m = src.match(/\$files = @\(([\s\S]*?)\)/);
        ok(m, 'ไม่พบ $files');
        var list = (m[1].match(/'([^']+\.js)'/g) || []).map(function (s) { return 'app/' + s.slice(1, -1); });
        eq(list, indexJs);
      });
    });

    test('ทุกไฟล์ app/*.js ผ่านการตรวจไวยากรณ์', function () {
      var vm = require('vm');
      indexJs.forEach(function (f) {
        try { new vm.Script(read(f), { filename: f }); } catch (e) { throw new Error(f + ': ' + e.message); }
      });
    });

    test('flags.json: JSON ถูกต้อง ใช้เฉพาะชื่อสวิตช์ที่มี และเป็น true/false', function () {
      var j = JSON.parse(read('flags.json'));
      var names = Object.keys(OrbitFlags.all());
      Object.keys(j).filter(function (k) { return k.charAt(0) !== '_'; }).forEach(function (k) {
        ok(names.indexOf(k) >= 0, 'สวิตช์ที่ไม่รู้จัก: ' + k);
        eq(typeof j[k], 'boolean', k);
      });
      names.forEach(function (k) { ok(k in j, 'flags.json ขาดสวิตช์ ' + k); });
    });

    test('CHANGELOG.md มีหัวข้อรุ่นปัจจุบัน', function () {
      ok(read('CHANGELOG.md').indexOf(ORBIT_VERSION) >= 0, 'CHANGELOG.md ต้องกล่าวถึง ' + ORBIT_VERSION);
    });
  })();
}
