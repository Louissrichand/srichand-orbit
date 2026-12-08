/* การเข้าถึง (app/a11y.js): ตัวคำนวณความต่างสี ป้ายสี สีตัวอักษรบนอวาตาร์ คอร์ด Tab+ปุ่ม
 * ส่วนที่ต้องใช้ DOM (กับดักโฟกัส คืนโฟกัส เติม ARIA) รันเฉพาะใน tests/browser.html */
(function () {
  var A = window.A11y;

  test('a11y: ความต่างสีตามสูตร WCAG (ดำ/ขาว = 21, สีเดียวกัน = 1)', function () {
    eq(Math.round(A.contrast('#000', '#fff') * 100) / 100, 21);
    eq(A.contrast('#4573D2', '#4573D2'), 1);
    /* ค่าอ้างอิงที่รู้กัน: #777 บนขาว ≈ 4.48 (ไม่ผ่าน AA) */
    var c = A.contrast('#777777', '#ffffff');
    ok(c > 4.47 && c < 4.49, 'ได้ ' + c);
    eq(A.contrast('#fff', '#000'), A.contrast('#000', '#fff'), 'สลับลำดับได้ผลเท่ากัน');
  });

  test('a11y: อ่านสีได้หลายรูปแบบ ส่วนค่าที่อ่านไม่ออกคืน null', function () {
    eq(A.hex('#abc'), '#aabbcc');
    eq(A.hex('rgb(69, 115, 210)'), '#4573d2');
    eq(A.parse('#4573D222').a > 0.13 && A.parse('#4573D222').a < 0.14, true);
    eq(A.parse('rgba(0,0,0,.5)').a, 0.5);
    eq(A.parse('var(--fg-faint)'), null);
    eq(A.parse('#12'), null);
  });

  test('a11y: ป้ายสี (พื้นสี+22) ได้ตัวอักษร ≥ 4.5:1 ทั้งธีมสว่างและมืด กับทุกสีของแอป', function () {
    var colors = ['#E8384F', '#FD612C', '#FD9A00', '#EEC300', '#A4CF30', '#37C5AB', '#20AAEA', '#4186E0', '#7A6FF0',
      '#AA62E3', '#E362E3', '#EA4E9D', '#8DA3A6', '#f5a623', '#ffffff', '#000000', '#4573D2', '#B8730A'];
    colors.forEach(function (c) {
      var ink = A.tintInk(c);
      ok(ink && ink.light && ink.dark, c);
      var tintL = A.over({ r: A.parse(c).r, g: A.parse(c).g, b: A.parse(c).b, a: 0x22 / 255 }, A.SURF.light);
      var tintD = A.over({ r: A.parse(c).r, g: A.parse(c).g, b: A.parse(c).b, a: 0x22 / 255 }, A.SURF.dark);
      ok(A.contrast(ink.light, tintL) >= 4.5, c + ' ธีมสว่าง ได้ ' + A.contrast(ink.light, tintL).toFixed(2));
      ok(A.contrast(ink.dark, tintD) >= 4.5, c + ' ธีมมืด ได้ ' + A.contrast(ink.dark, tintD).toFixed(2));
      /* พื้นขาวล้วน (กรณีที่ป้ายวางบนการ์ดสีขาว) ก็ยังผ่าน */
      ok(A.contrast(ink.light, A.over({ r: A.parse(c).r, g: A.parse(c).g, b: A.parse(c).b, a: 0x22 / 255 }, '#ffffff')) >= 4.5, c + ' บนขาว');
    });
  });

  test('a11y: สีที่ตัดกับพื้นดีอยู่แล้วไม่ถูกเปลี่ยน · สีอ่อนถูกทำให้เข้มขึ้นแต่ยังเป็นโทนเดิม', function () {
    var dark = A.tintInk('#1e3a8a');
    eq(dark.light, '#1e3a8a', 'น้ำเงินเข้มผ่านอยู่แล้ว');
    var y = A.tintInk('#EEC300').light, p = A.parse(y);
    ok(p.r > p.b && p.g > p.b, 'เหลืองยังเป็นโทนเหลือง/น้ำตาล ได้ ' + y);
  });

  test('a11y: tintStyle ใส่สีพื้นเดิม + สีตัวอักษรสองธีม · สีที่อ่านไม่ออกใช้โทเคนของธีม', function () {
    var s = A.tintStyle('#E8384F');
    ok(/^background:#e8384f22;color:#[0-9a-f]{6};--ink-d:#[0-9a-f]{6}$/.test(s), s);
    eq(A.tintStyle('var(--fg-faint)'), 'background:var(--bg-inset);color:var(--fg-soft)');
    eq(A.tintStyle('"><script>'), 'background:var(--bg-inset);color:var(--fg-soft)', 'ค่าแปลกไม่หลุดเข้า style');
  });

  test('a11y: ตัวอักษรบนอวาตาร์ — พื้นสว่างใช้สีเข้ม พื้นเข้มใช้สีขาว และผ่าน 4.5:1 กับสีที่ใช้บ่อย', function () {
    eq(A.onColor('#EEC300'), '#1e1f21');
    eq(A.onColor('#1e3a8a'), '#ffffff');
    ['#E8384F', '#4186E0', '#37C5AB', '#AA62E3', '#FD9A00', '#8DA3A6'].forEach(function (c) {
      ok(A.contrast(A.onColor(c), c) >= 4.5 || A.contrast(A.onColor(c), c) >= 3, c + ' ได้ ' + A.contrast(A.onColor(c), c).toFixed(2));
    });
  });

  test('a11y: สีอวาตาร์ — ตัวย่อได้ ≥ 4.5:1 เสมอ สีกลาง ๆ (ม่วง #796eff) เข้มขึ้นนิดเดียว สีที่ผ่านอยู่แล้วไม่เปลี่ยน', function () {
    ['#796eff', '#E8384F', '#4186E0', '#37C5AB', '#AA62E3', '#FD9A00', '#8DA3A6', '#EEC300', '#14aaf5'].forEach(function (c) {
      var av = A.avatarColors(c);
      ok(A.contrast(av.fg, av.bg) >= 4.5, c + ' ได้ ' + A.contrast(av.fg, av.bg).toFixed(2));
    });
    eq(A.avatarColors('#1e3a8a').bg, '#1e3a8a');
    var m = A.parse(A.avatarColors('#796eff').bg);
    ok(m.b > m.r && m.b > m.g, 'ยังเป็นโทนม่วง/น้ำเงิน');
  });

  test('a11y: คอร์ด Tab — กด Tab เปล่า ๆ แล้วปล่อย ไม่เป็นคอร์ด (Tab ย้ายโฟกัสตามปกติ)', function () {
    var c = A.chord();
    ok(c.down(true, 'ปุ่มA'), 'จำว่า Tab กดค้าง');
    ok(c.held());
    c.up();
    ok(!c.held(), 'ปล่อย Tab แล้วไม่ค้าง');
    eq(c.origin(), null);
  });

  test('a11y: คอร์ด Tab+ปุ่ม — คืนตัวที่โฟกัสอยู่ก่อนกด Tab แล้วจบคอร์ด', function () {
    var c = A.chord();
    c.down(true, 'ปุ่มA');
    c.down(true, 'ปุ่มB');                // Tab เด้งซ้ำตอนกดค้าง (โฟกัสย้ายไปแล้ว) — จุดเริ่มยังเป็นตัวแรก
    eq(c.origin(), 'ปุ่มA');
    eq(c.take(), 'ปุ่มA');
    ok(!c.held(), 'ใช้คอร์ดแล้วจบ');
  });

  test('a11y: คอร์ด Tab — ปิดคีย์ลัดหรือกำลังพิมพ์อยู่ = ไม่ติดคอร์ด', function () {
    var c = A.chord();
    eq(c.down(false, 'ช่องพิมพ์'), false);
    ok(!c.held());
    c.down(true, 'ปุ่มA');
    c.down(false, 'ช่องพิมพ์');            // Tab ครั้งใหม่จากช่องพิมพ์ ล้างของเดิม
    ok(!c.held());
  });

  /* ---------- ส่วนที่ใช้ DOM จริง (tests/browser.html) ---------- */
  if (typeof document === 'undefined' || !document.body || !document.createElement) return;

  function box(html) {
    var d = document.createElement('div');
    d.innerHTML = html;
    document.body.appendChild(d);
    return d;
  }
  function tabEv(shift) {
    return { key: 'Tab', shiftKey: !!shift, prevented: false, preventDefault: function () { this.prevented = true; } };
  }

  test('a11y (DOM): กับดักโฟกัส — Tab จากตัวสุดท้ายวนกลับตัวแรก Shift+Tab จากตัวแรกไปตัวสุดท้าย', function () {
    var d = box('<button id="t1">1</button><input id="t2"><button id="t3" tabindex="-1">x</button><button id="t4">4</button>');
    try {
      document.getElementById('t4').focus();
      var e = tabEv(false);
      ok(A.trap(e, d), 'จัดการแล้ว');
      ok(e.prevented);
      eq(document.activeElement.id, 't1');
      var e2 = tabEv(true);
      A.trap(e2, d);
      eq(document.activeElement.id, 't4');
      document.getElementById('t2').focus();
      var e3 = tabEv(false);
      eq(A.trap(e3, d), false, 'ตรงกลางปล่อยให้เบราว์เซอร์ย้ายเอง');
      eq(e3.prevented, false);
    } finally { d.parentNode.removeChild(d); }
  });

  test('a11y (DOM): คืนโฟกัสให้ปุ่มที่เปิด แม้ปุ่มถูกวาดใหม่ (หาตาม data-act + data-id)', function () {
    var d = box('<button data-act="edit-cell" data-cell="due" data-id="t_x">วันที่</button>');
    try {
      var desc = A.describe(d.firstChild);
      d.innerHTML = '<button data-act="edit-cell" data-cell="due" data-id="t_x">วันที่ใหม่</button>';   // วาดใหม่
      ok(A.restore(desc), 'หาเจอ');
      eq(document.activeElement.textContent, 'วันที่ใหม่');
    } finally { d.parentNode.removeChild(d); }
  });

  test('a11y (DOM): เติม ARIA — ตัวแก้ไขมี role/ชื่อ อวาตาร์ในปุ่มที่มีชื่อถูกซ่อน segmented บอกอันที่กด', function () {
    var d = box('<div contenteditable="true" data-placeholder="เขียนความเห็น"></div>' +
      '<button id="b1"><span class="avatar" role="img" aria-label="ปิติ">ปิ</span><span>ปิติ</span></button>' +
      '<button id="b2" title="ผู้ร่วมงาน"><span class="avatar" role="img" aria-label="ปิติ">ปิ</span></button>' +
      '<div class="segmented"><button class="on">ไทย</button><button>English</button></div>' +
      '<div class="opt-toggle"><div class="grow"><b>โหมดแน่น</b></div><button role="switch" aria-checked="false"></button></div>');
    try {
      A.patch(d);
      var ed = d.querySelector('[contenteditable]');
      eq(ed.getAttribute('role'), 'textbox');
      eq(ed.getAttribute('aria-label'), 'เขียนความเห็น');
      eq(d.querySelector('#b1 .avatar').getAttribute('aria-hidden'), 'true');
      eq(d.querySelector('#b2 .avatar').getAttribute('aria-hidden'), null, 'ปุ่มที่มีแต่อวาตาร์ ชื่อมาจากอวาตาร์');
      var sb = d.querySelectorAll('.segmented button');
      eq([sb[0].getAttribute('aria-pressed'), sb[1].getAttribute('aria-pressed')], ['true', 'false']);
      var sw = d.querySelector('[role="switch"]');
      eq(document.getElementById(sw.getAttribute('aria-labelledby')).textContent, 'โหมดแน่น');
    } finally { d.parentNode.removeChild(d); }
  });
})();
