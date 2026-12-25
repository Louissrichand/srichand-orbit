/* Orbit — NPD Project Builder (ธ.ค. 2026)
 * ใส่ชื่อสินค้า เลือกประเภทแพ็กเกจและ component ตั้งวันเปิดตัว แล้วนับวันทุกงานย้อนหลังให้ ก่อนสร้างเป็นโปรเจกต์
 *
 * 1) ตัวคำนวณแผน (OrbitNpd.plan) — ฟังก์ชันล้วน ไม่แตะหน้าจอหรือข้อมูล มีเทสต์ใน tests/unit/npd.test.js
 * 2) หน้าจอ 3 แท็บในหน้าต่างเต็มจอ: สร้างแผน · รูปแบบงาน · ผู้รับผิดชอบ
 *
 * รูปแบบงาน (ขั้นตอน lead time PIC) เป็นข้อมูลภายในบริษัท เก็บที่ db.settings.npd เท่านั้น
 * repo นี้เป็นสาธารณะ — ห้ามใส่รูปแบบงานจริงไว้ในไฟล์นี้หรือในเทสต์
 */
(function (global) {
  'use strict';

  /* ====================== ตัวคำนวณแผน ====================== */

  /* วันเป็นเลขจำนวนเต็ม (UTC) จะได้ไม่เพี้ยนตามเขตเวลา */
  function toDay(s) { var p = String(s).split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]) / 864e5; }
  function toISO(n) { return new Date(n * 864e5).toISOString().slice(0, 10); }
  function dow(n) { return new Date(n * 864e5).getUTCDay(); }
  /** งานของ component ตามความละเอียด: 'f' = ละเอียด (ถ้ามี) นอกนั้นแบบกระชับ */
  function rowsOf(c, mode) { return (mode === 'f' && c.f) || c.s; }

  /**
   * นับวันย้อนหลังจากวันเปิดตัว
   * o = { mode, picked: { compId: bool }, tick: { taskId: bool }, days: { taskId: n }, typeDays, launch, work, holiday(iso) }
   * คืน { secs: [{ c, rows }], act, first, launch, total } หรือ { loop: ชื่องาน, secs, act: [] } เมื่องานรอกันเป็นวงกลม
   * งานที่ติ๊กออก = ลำดับทะลุไปถึงงานก่อนหน้า · งานที่ไม่มีใครรอ = ต้องเสร็จก่อนงาน g / gate
   */
  function plan(fmt, o) {
    var LAUNCH = fmt.launch, all = new Map(), secs = [], act = [];
    var picked = o.picked || {}, tick = o.tick || {}, days = o.days || {};
    var off = function (n) { var w = dow(n); return w === 0 || w === 6 || !!(o.work && o.holiday && o.holiday(toISO(n))); };
    var back = function (n) { while (off(n)) n--; return n; };
    var startOf = function (end, d) {
      if (!o.work) return back(end - (d - 1));
      var n = end;
      for (var k = d - 1; k > 0;) { n--; if (!off(n)) k--; }
      return n;
    };
    fmt.comps.forEach(function (c) {
      var inc = !!(c.req || picked[c.id]);
      var rows = rowsOf(c, o.mode).map(function (t) {
        var own = days[t.id], tk = tick[t.id];
        var r = { id: t.id, n: t.n, p: t.p, a: t.a, pt: t.pt, est: t.est, comp: c.id, gate: t.g || c.gate,
          days: Math.max(1, own === undefined ? (t.pt ? o.typeDays || t.d : t.d) : own),
          on: inc && (t.id === LAUNCH || (tk === undefined ? !t.off : !!tk)) };
        all.set(t.id, r);
        if (r.on) act.push(r);
        return r;
      });
      if (inc) secs.push({ c: c, rows: rows });
    });
    var real = function (ids, seen) {
      var out = [];
      ids.forEach(function (id) {
        var t = all.get(id);
        if (!t || seen.has(id)) return;
        if (t.on) out.push(id);
        else { seen.add(id); out = out.concat(real(t.a, seen)); }
      });
      return out;
    };
    act.forEach(function (t) {
      t.pre = real(t.a, new Set([t.id])).filter(function (x, i, l) { return l.indexOf(x) === i; });
      t.next = [];
    });
    act.forEach(function (t) { t.pre.forEach(function (p) { all.get(p).next.push(t.id); }); });
    act.forEach(function (t) {
      if (t.next.length || t.id === LAUNCH) return;
      var g = all.get(t.gate);
      if (!g || !g.on || g === t) g = all.get(LAUNCH);
      t.next.push(g.id);
      if (g.pre.indexOf(t.id) < 0) g.pre.push(t.id);
    });
    var L = toDay(o.launch), st = new Map(), loop = null;
    var go = function (t) {
      if (st.get(t.id) === 2) return;
      if (st.get(t.id) === 1) { loop = loop || t.n; return; }
      st.set(t.id, 1);
      if (t.id === LAUNCH) {
        t.start = t.end = L;
        if (t.next.length) loop = loop || t.n;          // มีงานรอวันเปิดตัว = นับย้อนหลังไม่ได้
      } else {
        var e = Infinity;
        t.next.forEach(function (id) { var n = all.get(id); go(n); if (n.start < e) e = n.start; });
        t.end = back((isFinite(e) ? e : L) - 1);
        t.start = startOf(t.end, t.days);
      }
      st.set(t.id, 2);
    };
    act.forEach(go);
    if (loop) return { loop: loop, secs: secs, act: [] };
    var first = act.reduce(function (m, t) { return t.start < m.start ? t : m; }, act[0]);
    /* สายงานที่กำหนดความยาวโปรเจกต์ */
    for (var t = first; t;) {
      t.crit = true;
      t = t.next.map(function (i) { return all.get(i); }).sort(function (a, b) { return a.start - b.start; })[0];
    }
    /* ในแต่ละเซกชันเรียงตามวัน งานที่ติ๊กออกอยู่ท้าย */
    secs.forEach(function (s) {
      s.rows.sort(function (a, b) { return (b.on - a.on) || (a.on ? a.start - b.start || a.end - b.end : 0); });
    });
    return { secs: secs, act: act, first: first.start, launch: L, total: L - first.start + 1 };
  }

  /** วันเปิดตัวที่เร็วที่สุดที่ทำทันถ้าเริ่มวันนี้ */
  function earliest(fmt, o, todayIso) {
    var T = toDay(todayIso);
    var at = function (n) { return plan(fmt, Object.assign({}, o, { launch: toISO(n) })); };
    var r = at(T + 400);
    if (r.loop) return toISO(T + 300);
    var n = T + r.total - 1, lo = Math.max(T, n - 30);
    while (n > lo && at(n - 1).first >= T) n--;                  // วันหยุดที่คร่อมต่างกัน อาจเร็วกว่าที่กะไว้ได้
    for (var k = 0; k < 120 && at(n).first < T; k++) n++;
    return toISO(n);
  }

  /** งานที่รอกันเป็นวงกลม (ตรวจทั้งสองแบบ เปิดทุกงาน) คืนชื่องาน หรือ '' */
  function findLoop(fmt) {
    var bad = '';
    ['s', 'f'].forEach(function (m) {
      var picked = {}, tick = {};
      fmt.comps.forEach(function (c) { picked[c.id] = true; rowsOf(c, m).forEach(function (t) { tick[t.id] = true; }); });
      bad = bad || plan(fmt, { mode: m, picked: picked, tick: tick, typeDays: 30, launch: '2030-01-02' }).loop || '';
    });
    return bad;
  }

  /** งานที่ลบไม่ได้: วันเปิดตัว และงานที่ component อื่นต้องเสร็จก่อน */
  function guarded(fmt) {
    var out = Object.create(null);
    out[fmt.launch] = true;
    fmt.comps.forEach(function (c) {
      out[c.gate] = true;
      [c.s, c.f || []].forEach(function (l) { l.forEach(function (t) { if (t.g) out[t.g] = true; }); });
    });
    return out;
  }

  /** ลบงานออกจากรูปแบบ — งานที่รองานนี้ไปรองานก่อนหน้าของมันแทน ลำดับจึงไม่ขาด */
  function dropTask(fmt, c, mode, id) {
    var list = rowsOf(c, mode), at = -1;
    list.forEach(function (t, i) { if (t.id === id) at = i; });
    if (at < 0) return false;
    var gone = list.splice(at, 1)[0];
    var has = function (m) { return fmt.comps.some(function (x) { return rowsOf(x, m).some(function (t) { return t.id === id; }); }); };
    var hs = has('s'), hf = has('f');
    fmt.comps.forEach(function (x) {
      var fix = function (l) {
        l.forEach(function (t) {
          if (t.a.indexOf(id) < 0) return;
          t.a = t.a.filter(function (y) { return y !== id; });
          gone.a.forEach(function (y) { if (y !== t.id && t.a.indexOf(y) < 0) t.a.push(y); });
        });
      };
      if (!hs && (x.f || !hf)) fix(x.s);
      if (x.f && !hf) fix(x.f);
    });
    return true;
  }

  global.OrbitNpd = { plan: plan, earliest: earliest, findLoop: findLoop, guarded: guarded, dropTask: dropTask, rowsOf: rowsOf, toDay: toDay, toISO: toISO };

  /* ====================== หน้าจอ ====================== */

  global.OrbitExt = global.OrbitExt || [];
  global.OrbitExt.push(function (api) {
    var S = api.S, L = api.L, I = api.I, esc = api.esc, toast = api.toast;
    var N = null;                 // ร่างของหน้านี้ อยู่ในหน่วยความจำจนกว่าจะรีเฟรช ปิดหน้าต่างแล้วเปิดใหม่ยังอยู่
    var $ = function (id) { return document.getElementById(id); };
    var clone = function (x) { return JSON.parse(JSON.stringify(x)); };

    function draft() {
      if (!N) {
        N = { tab: 'build', yy: '', yyAuto: true, brand: '', prod: '', sku: '', oem: '', type: '', launch: '', mode: 's',
          picked: {}, tick: {}, days: {}, work: false, assign: false, dep: true,
          vis: S.db.settings && S.db.settings.orgPrivacy === 'private' ? 'private' : 'org',
          auto: true, sig: '', edit: null, base: '', fmode: 's', open: {}, pre: '', err: '', seq: 0, who: null };
      }
      return N;
    }
    function isOpen() { return !!document.querySelector('#modalBackdrop.open #npdBody'); }

    /* ---------- ข้อมูลของแผน ---------- */
    function typeOf(f) { return f.types.filter(function (t) { return t.id === N.type; })[0] || f.types[0]; }
    function isOn(c) { return !!(c.req || (N.picked[c.id] === undefined ? c.on : N.picked[c.id])); }
    function opts(f) {
      var picked = {};
      f.comps.forEach(function (c) { picked[c.id] = isOn(c); });
      return { mode: N.mode, picked: picked, tick: N.tick, days: N.days, typeDays: typeOf(f).d, launch: N.launch, work: N.work,
        holiday: function (iso) { return !!S.holidayName(iso); } };
    }
    function secName(f, c) { return c.typed ? c.n + ' (' + typeOf(f).n + ')' : c.n; }
    function pname() { return [N.yy, N.brand, N.prod, N.sku, N.oem].map(function (x) { return x.trim(); }).filter(Boolean).join('_').slice(0, 120); }
    function ready(f) {
      if (!f.types.some(function (t) { return t.id === N.type; })) N.type = f.types[0].id;
      if (!N.launch) N.launch = earliest(f, opts(f), S.today());
      if (N.yyAuto) N.yy = N.launch.slice(2, 4);
    }
    function dS(n) { var p = toISO(n).split('-'); return (+p[2]) + ' ' + global.I18N.monthsShort()[+p[1] - 1]; }
    function dM(n) { return dS(n) + ' ' + global.I18N.yearShort(+toISO(n).slice(0, 4)); }
    function dL(n) { return dS(n) + ' ' + global.I18N.year(+toISO(n).slice(0, 4)); }
    function person(f, pic) {
      var id = f.people && Object.prototype.hasOwnProperty.call(f.people, pic) ? f.people[pic] : '';
      var u = id && S.user(id);
      return u && u.active !== false ? u : null;
    }

    /* ---------- โครงหน้า ---------- */
    function shell() {
      var tab = function (k, label) {
        return '<button type="button" id="npdTab-' + k + '" data-act="npd-tab" data-v="' + k + '" aria-pressed="' + (N.tab === k) + '"' + (N.tab === k ? ' class="on"' : '') + '>' + esc(label) + '</button>';
      };
      var x = esc(L('ปิด')), b = esc(L('กลับไปหน้าโปรเจกต์ใหม่'));
      return '<div class="np-top npd-top"><button class="ab-ic" id="npdBack" data-act="npd-exit" title="' + b + '" aria-label="' + b + '">' + I('arrowLeft', 16) + '</button>' +
        '<div class="segmented np-modes" role="group" aria-label="NPD Project Builder">' + tab('build', L('สร้างแผน')) + tab('format', L('รูปแบบงาน')) + tab('people', L('ผู้รับผิดชอบ')) + '</div>' +
        '<button class="ab-ic" data-act="close-modal" title="' + x + '" aria-label="' + x + '">' + I('close', 16) + '</button></div>' +
        '<div class="npd-body" id="npdBody">' + body() + '</div>';
    }
    function sigOf(f) { return f ? f.at + JSON.stringify(f.people || {}) : ''; }
    function body() {
      var f = S.npdFormat();
      N.sig = sigOf(f);
      if (!f) return emptyHtml();
      return N.tab === 'format' ? formatHtml(N.edit || f) : N.tab === 'people' ? peopleHtml(f) : buildHtml(f);
    }
    function emptyHtml() {
      var adm = S.isAdmin();
      return '<div class="npd-empty"><h2>NPD Project Builder</h2><p>' +
        esc(adm ? L('ยังไม่มีรูปแบบงาน NPD ของทีม นำเข้าไฟล์รูปแบบงานหนึ่งครั้ง แล้วทุกคนในทีมจะใช้ได้ทันที')
          : L('ยังไม่มีรูปแบบงาน NPD ของทีม ให้ผู้ดูแลระบบนำเข้าไฟล์รูปแบบงานก่อน')) + '</p>' +
        (adm ? '<button class="btn btn-primary" id="npdImport" data-act="npd-import">' + I('upload', 14) + ' ' + L('นำเข้าไฟล์รูปแบบงาน') + '</button>' : '') + '</div>';
    }

    /* ---------- แท็บสร้างแผน ---------- */
    function inp(k, label, ph, extra) {
      return '<div class="field"><label for="npd-' + k + '">' + esc(label) + '</label><input id="npd-' + k + '" data-act="npd-i" data-k="' + k + '" autocomplete="off" value="' +
        esc(N[k]) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + (extra || ' maxlength="60"') + '></div>';
    }
    function modeSeg(id, act, cur) {
      return '<div class="segmented npd-seg" role="group" aria-label="' + esc(L('ความละเอียดของงาน')) + '">' + [['s', L('กระชับ')], ['f', L('ละเอียด')]].map(function (m) {
        return '<button type="button" id="' + id + m[0] + '" data-act="' + act + '" data-v="' + m[0] + '" aria-pressed="' + (cur === m[0]) + '"' + (cur === m[0] ? ' class="on"' : '') + '>' + esc(m[1]) + '</button>';
      }).join('') + '</div>';
    }
    function buildHtml(f) {
      ready(f);
      var h = '<div class="npd-split"><div class="npd-form" id="npdForm">' + formHtml(f) + '</div><div class="npd-plan" id="npdPlan">' + planHtml(f) + '</div></div>';
      return h + '<div class="npd-bar" id="npdBar">' + barHtml(f) + '</div>';
    }
    function formHtml(f) {
      var h = '<div class="npd-two">' + inp('yy', L('ปี (นำหน้าชื่อ)'), '', ' maxlength="4" inputmode="numeric"') + inp('brand', L('แบรนด์'), '', ' maxlength="60" list="npdBrands"') + '</div>' +
        '<datalist id="npdBrands">' + (f.brands || []).map(function (b) { return '<option value="' + esc(b) + '">'; }).join('') + '</datalist>' +
        inp('prod', L('ชื่อสินค้า'), L('เช่น ครีมกันแดดสูตรใหม่')) +
        '<div class="npd-two">' + inp('sku', L('จำนวน SKU'), L('เช่น 2SKU')) + inp('oem', 'OEM', '') + '</div>';
      h += '<div class="field"><label for="npd-type">' + L('ประเภทแพ็กเกจหลัก') + '</label><select id="npd-type" data-act="npd-i" data-k="type">' + f.types.map(function (t) {
        return '<option value="' + esc(t.id) + '"' + (t.id === N.type ? ' selected' : '') + '>' + esc(L('{t} (ผลิต {n} วัน)', { t: t.n, n: t.d })) + '</option>';
      }).join('') + '</select></div>';
      h += '<div class="field"><label for="npd-launchBtn">' + L('วันเปิดตัวสินค้า (Campaign Launch)') + '</label>' + api.dateFieldHtml('npd-launch', N.launch, 'npd-launch') + '</div>';
      h += '<div class="field"><label>' + L('ความละเอียดของงาน') + '</label>' + modeSeg('npdMode-', 'npd-mode', N.mode) + '</div>';
      h += '<fieldset class="npd-cmps"><legend>Component</legend>' + f.comps.map(function (c) {
        return '<label class="npd-cmp"><input type="checkbox" id="npdC-' + esc(c.id) + '" data-act="npd-c" data-v="' + esc(c.id) + '"' + (isOn(c) ? ' checked' : '') + (c.req ? ' disabled' : '') + '><span>' + esc(secName(f, c)) + '</span><em>' +
          esc(c.req ? L('มีทุกโปรเจกต์') : L('{n} งาน', { n: rowsOf(c, N.mode).filter(function (t) { return !t.off; }).length })) + '</em></label>';
      }).join('') + '</fieldset>';
      if (S.isAdmin()) h += '<button type="button" class="as-link npd-gofmt" id="npdGoFmt" data-act="npd-tab" data-v="format">' + I('plus', 13) + ' ' + L('เพิ่มหรือแก้ component') + '</button>';
      var chk = function (k, label, dis) {
        return '<label class="chk"><input type="checkbox" id="npd-' + k + '" data-act="npd-i" data-k="' + k + '"' + (N[k] && !dis ? ' checked' : '') + (dis ? ' disabled' : '') + '> ' + esc(label) + '</label>';
      };
      h += chk('work', L('นับเฉพาะวันทำการ (ข้ามเสาร์-อาทิตย์และวันหยุดราชการ)'));
      h += '<h3 class="npd-h3">' + L('ตอนสร้างโปรเจกต์') + '</h3>';
      var pics = usedPics(f), have = pics.filter(function (p) { return person(f, p); }).length;
      h += chk('assign', have ? L('มอบหมายงานตาม PIC ({n} จาก {m} PIC มีชื่อแล้ว)', { n: have, m: pics.length }) : L('มอบหมายงานตาม PIC (ผู้ดูแลระบบต้องตั้งชื่อในแท็บผู้รับผิดชอบก่อน)'), !have);
      h += chk('dep', L('ผูกลำดับงานที่ต้องรอกัน'));
      h += '<div class="field"><label for="npd-vis">' + L('การเข้าถึงโปรเจกต์') + '</label><select id="npd-vis" data-act="npd-i" data-k="vis">' +
        '<option value="org"' + (N.vis === 'org' ? ' selected' : '') + '>' + L('ทั้งองค์กร') + '</option>' +
        '<option value="private"' + (N.vis === 'private' ? ' selected' : '') + '>' + L('ส่วนตัว — เห็นเฉพาะคนที่เชิญ') + '</option></select></div>';
      return h;
    }
    function usedPics(f) {
      var out = [];
      f.comps.forEach(function (c) { if (isOn(c)) rowsOf(c, N.mode).forEach(function (t) { if (t.p && out.indexOf(t.p) < 0) out.push(t.p); }); });
      return out;
    }
    function titleText() { return N.prod.trim() ? pname() : L('ใส่ชื่อสินค้าเพื่อเริ่มโปรเจกต์ใหม่'); }
    function dupName() {
      var nm = pname().toLowerCase();
      return !!N.prod.trim() && S.visibleProjects().some(function (p) { return String(p.name).trim().toLowerCase() === nm; });
    }
    function dupHtml() { return dupName() ? '<p class="npd-warn">' + I('alert', 14) + ' ' + esc(L('มีโปรเจกต์ชื่อนี้อยู่แล้ว ถ้าสร้างต่อจะได้อีกโปรเจกต์ที่ชื่อเหมือนกัน')) + '</p>' : ''; }

    function planHtml(f) {
      var r = plan(f, opts(f)), T = toDay(S.today());
      var h = '<h2 id="npdName">' + esc(titleText()) + '</h2><div id="npdDup">' + dupHtml() + '</div>';
      if (r.loop) return h + '<p class="npd-warn">' + I('alert', 14) + ' ' + esc(L('มีงานที่รอกันเป็นวงกลม เริ่มจาก “{t}” ให้ผู้ดูแลระบบแก้ลำดับในแท็บรูปแบบงานก่อน', { t: r.loop })) + '</p>';
      h += '<div class="npd-keys"><div class="npd-k"><small>' + L('ต้องเริ่มภายใน') + '</small><b id="npdStart">' + esc(dL(r.first)) + '</b></div>' +
        '<div><small>' + L('ใช้เวลารวม') + '</small><b>' + esc(L('{n} วัน', { n: r.total })) + '</b></div><div><small>' + L('งานทั้งหมด') + '</small><b id="npdCount">' + r.act.length + '</b></div></div>';
      var late = T - r.first, n = r.act.filter(function (t) { return t.start < T; }).length;
      if (late > 0) {
        h += '<div class="npd-warn"><span>' + I('alert', 14) + ' ' + esc(L('ถ้าเริ่มวันนี้จะไม่ทันวันเปิดตัว ขาดอีก {d} วัน และมี {n} งานที่ควรเริ่มไปแล้ว ติ๊กงานที่ทำเสร็จแล้วออก ลดจำนวนวัน หรือ', { d: late, n: n })) + '</span> ' +
          '<button type="button" class="as-link" id="npdFit" data-act="npd-fit">' + L('เลื่อนวันเปิดตัวเป็นวันที่เร็วที่สุดที่ทำทัน') + '</button></div>';
      }
      h += '<div class="npd-kinds"><span class="k1">' + L('กำหนดความยาวโปรเจกต์ เลื่อนแล้ววันเปิดตัวเลื่อน') + '</span><span class="k2">' + L('พอขยับได้') + '</span><span class="k3">' + L('วันเปิดตัว') + '</span></div>';
      var span = r.launch - r.first + 1, pc = function (x) { return Math.round((x - r.first) / span * 1e4) / 100; }, ms = [];
      var d = new Date(r.first * 864e5), step = Math.ceil(span / 180);
      d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
      for (var k = 0; d / 864e5 < r.launch; k++, d.setUTCMonth(d.getUTCMonth() + 1)) {
        if (k % step === 0 && pc(d / 864e5) < 92) ms.push('<span style="left:' + pc(d / 864e5) + '%">' + esc(global.I18N.monthsShort()[d.getUTCMonth()]) + '</span>');
      }
      h += '<div class="npd-ax" aria-hidden="true"><i></i><span>' + L('งานและ PIC') + '</span><span>' + L('วัน') + '</span><span>' + L('เริ่ม – จบ') + '</span><div class="npd-m">' + ms.join('') + '</div></div>';
      r.secs.forEach(function (s) {
        h += '<section class="npd-sec"><h3>' + esc(secName(f, s.c)) + '<small>' + esc(L('{n} งาน', { n: s.rows.filter(function (t) { return t.on; }).length })) + '</small></h3>' + s.rows.map(function (t) {
          var id = esc(t.id), last = t.id === f.launch;
          return '<div class="npd-t' + (t.on ? '' : ' off') + (t.crit ? ' crit' : '') + (t.on && t.start < T ? ' late' : '') + '" data-task="' + id + '">' +
            '<input type="checkbox" id="npdK-' + id + '" data-act="npd-k" data-v="' + id + '" aria-label="' + esc(L('ใช้งาน “{t}”', { t: t.n })) + '"' + (t.on ? ' checked' : '') + (last ? ' disabled' : '') + '>' +
            '<span class="nm">' + esc(t.n) + (t.p ? '<em>' + esc(t.p) + '</em>' : '') + '</span>' +
            '<input type="number" min="1" max="999" id="npdD-' + id + '" data-act="npd-d" data-v="' + id + '" value="' + t.days + '" aria-label="' + esc(L('จำนวนวันของ “{t}”', { t: t.n })) + '"' + (t.on && !last ? '' : ' disabled') + '>' +
            '<time>' + esc(!t.on ? L('ไม่สร้าง') : t.start === t.end ? dM(t.end) : dS(t.start) + ' – ' + dM(t.end)) + '</time>' +
            '<div class="tr" aria-hidden="true">' + (t.on ? '<s style="left:' + pc(t.start) + '%;width:' + Math.round((t.end - t.start + 1) / span * 1e4) / 100 + '%"></s>' : '') + '<u></u></div></div>';
        }).join('') + '</section>';
      });
      return h;
    }
    function barHtml(f) {
      var r = plan(f, opts(f)), okGo = !r.loop && !!N.prod.trim() && S.canCreateProject();
      return '<span>' + esc(r.loop ? '' : L('{n} งาน ใน {s} เซกชัน · เปิดตัว {d}', { n: r.act.length, s: r.secs.filter(function (s) { return s.rows.some(function (t) { return t.on; }); }).length, d: dL(r.launch) })) + '</span>' +
        '<button type="button" class="btn" id="npdCopy" data-act="npd-copy"' + (r.loop ? ' disabled' : '') + '>' + I('copy', 13) + ' ' + L('คัดลอกตาราง') + '</button>' +
        '<button type="button" class="btn btn-primary" id="npdMake" data-act="npd-make"' + (okGo ? '' : ' disabled') + '>' + L('สร้างโปรเจกต์') + '</button>';
    }

    /* ---------- แท็บรูปแบบงาน ---------- */
    function picsOf(f) {
      var out = [];
      f.comps.forEach(function (c) { [c.s, c.f || []].forEach(function (l) { l.forEach(function (t) { if (t.p && out.indexOf(t.p) < 0) out.push(t.p); }); }); });
      return out;
    }
    function names(f) { var m = Object.create(null); f.comps.forEach(function (c) { rowsOf(c, N.fmode).forEach(function (t) { m[t.id] = t.n; }); }); return m; }
    function formatHtml(f) {
      var adm = S.isAdmin(), nm = names(f), keep = guarded(f);
      var h = '<div class="npd-page" id="npdPlan"><h2>' + L('รูปแบบงานมาตรฐาน') + '</h2><p class="npd-lead">' +
        L('แต่ละ component มีงานอะไร ใช้กี่วัน และต้องรองานไหน โปรเจกต์ใหม่ใช้ค่าจากที่นี่ โปรเจกต์ที่สร้างไปแล้วไม่เปลี่ยนตาม ช่องวันที่มีกรอบเหลืองเป็นค่าประมาณที่ควรยืนยันกับทีม') +
        (adm ? '' : ' ' + L('เฉพาะผู้ดูแลระบบแก้ได้')) + '</p>';
      h += '<div class="npd-tools">' + modeSeg('npdFmode-', 'npd-fmode', N.fmode) + '<i class="grow"></i>' +
        '<button type="button" class="btn btn-sm" id="npdExport" data-act="npd-export">' + I('download', 13) + ' ' + L('ส่งออกไฟล์') + '</button>' +
        (adm ? '<button type="button" class="btn btn-sm" id="npdImport" data-act="npd-import">' + I('upload', 13) + ' ' + L('นำเข้าไฟล์') + '</button>' : '') + '</div>';
      h += '<datalist id="npdPics">' + picsOf(f).map(function (p) { return '<option value="' + esc(p) + '">'; }).join('') + '</datalist>';
      f.comps.forEach(function (c) { h += compHtml(f, c, nm, keep, adm); });
      if (adm) {
        var gates = [];
        f.comps.forEach(function (c) { if (gates.indexOf(c.gate) < 0) gates.push(c.gate); });
        h += '<div class="npd-new"><div class="field"><label for="npdNewN">' + L('เพิ่ม component') + '</label><input id="npdNewN" maxlength="120" placeholder="' + esc(L('ชื่อเซกชันในโปรเจกต์')) + '"></div>' +
          '<div class="field"><label for="npdNewG">' + L('ต้องเสร็จก่อน') + '</label><select id="npdNewG">' + gates.map(function (g) { return '<option value="' + esc(g) + '">' + esc(nm[g] || g) + '</option>'; }).join('') + '</select></div>' +
          '<button type="button" class="btn" id="npdNewB" data-act="npd-f" data-v="addcomp">' + I('plus', 13) + ' ' + L('เพิ่ม') + '</button></div>';
      }
      h += '<section class="npd-types"><h3>' + L('เวลาผลิตแพ็กเกจหลักตามประเภท (วัน)') + '</h3>' + f.types.map(function (t, i) {
        return '<div class="npd-ty"><input id="npdTn-' + i + '" data-act="npd-ty" data-k="n" data-i="' + i + '" maxlength="60" value="' + esc(t.n) + '" aria-label="' + esc(L('ชื่อประเภท')) + '"' + (adm ? '' : ' disabled') + '>' +
          '<input type="number" min="1" max="999" id="npdTd-' + i + '" data-act="npd-ty" data-k="d" data-i="' + i + '" value="' + t.d + '" aria-label="' + esc(L('วันผลิตของ {t}', { t: t.n })) + '"' + (t.est ? ' class="est"' : '') + (adm ? '' : ' disabled') + '>' +
          (adm ? '<button type="button" class="ab-ic" id="npdTx-' + i + '" data-act="npd-f" data-v="rmtype" data-i="' + i + '"' + (f.types.length > 1 ? '' : ' disabled') + ' title="' + esc(L('ลบ')) + '" aria-label="' + esc(L('ลบประเภท {t}', { t: t.n })) + '">' + I('trash', 14) + '</button>' : '') + '</div>';
      }).join('') + (adm ? '<button type="button" class="as-link" id="npdTa" data-act="npd-f" data-v="addtype">' + I('plus', 13) + ' ' + L('เพิ่มประเภท') + '</button>' : '') + '</section></div>';
      if (adm) {
        h += '<div class="npd-bar" id="npdBar"><span' + (N.err ? ' class="bad" role="alert"' : '') + '>' + esc(N.err || (N.edit ? L('มีการแก้ที่ยังไม่บันทึก') : L('บันทึกแล้ว'))) + '</span>' +
          '<button type="button" class="btn" id="npdUndo" data-act="npd-f" data-v="undo"' + (N.edit ? '' : ' disabled') + '>' + L('ยกเลิกที่แก้') + '</button>' +
          '<button type="button" class="btn btn-primary" id="npdSave" data-act="npd-f" data-v="save"' + (N.edit ? '' : ' disabled') + '>' + L('บันทึกรูปแบบงาน') + '</button></div>';
      }
      return h;
    }
    function compHtml(f, c, nm, keep, adm) {
      var id = esc(c.id), rows = rowsOf(c, N.fmode), dis = adm ? '' : ' disabled';
      var held = rowsOf(c, 's').concat(c.f || []).some(function (t) { return keep[t.id]; });
      var h = '<details class="npd-fc" data-comp="' + id + '"' + (N.open[c.id] ? ' open' : '') + '><summary><span>' + esc(c.n) + '</span><small>' + esc(L('{n} งาน', { n: rows.length })) + ' · ' + esc(c.req ? L('มีทุกโปรเจกต์') : L('เลือกได้')) + '</small></summary><div class="npd-fb">';
      if (adm) h += '<div class="field npd-cn"><label for="npdCn-' + id + '">' + L('ชื่อ component') + '</label><input id="npdCn-' + id + '" data-act="npd-cn" data-c="' + id + '" maxlength="120" value="' + esc(c.n) + '"></div>';
      if (!c.f) h += '<p class="npd-note">' + L('ใช้รายการเดียวกันทั้งแบบกระชับและละเอียด') + '</p>';
      h += '<div class="npd-e hd" aria-hidden="true"><span>' + L('งาน') + '</span><span>' + L('วัน') + '</span><span>PIC</span><span>' + L('เริ่มได้หลังจาก') + '</span><span>' + L('ใช้ปกติ') + '</span><span></span></div>';
      rows.forEach(function (t, i) {
        var ti = esc(t.id), d = ' data-c="' + id + '" data-t="' + ti + '"', last = t.id === f.launch;
        var btn = function (v, ic, label, off) {
          return '<button type="button" class="ab-ic" id="npdB-' + v + '-' + ti + '" data-act="npd-f" data-v="' + v + '"' + d + (off ? ' disabled' : '') + ' title="' + esc(label) + '" aria-label="' + esc(label + ': ' + t.n) + '">' + I(ic, 14) + '</button>';
        };
        h += '<div class="npd-e"><input id="npdN-' + ti + '" data-act="npd-ft" data-k="n"' + d + ' maxlength="200" value="' + esc(t.n) + '" aria-label="' + esc(L('ชื่องาน')) + '"' + dis + '>' +
          (t.pt ? '<small>' + L('ตามประเภท') + '</small>' : '<input type="number" min="1" max="999" id="npdQ-' + ti + '" data-act="npd-ft" data-k="d"' + d + ' value="' + t.d + '" aria-label="' + esc(L('จำนวนวันของ “{t}”', { t: t.n })) + '"' + (t.est ? ' class="est"' : '') + (last ? ' disabled' : dis) + '>') +
          '<input id="npdP-' + ti + '" data-act="npd-ft" data-k="p"' + d + ' list="npdPics" maxlength="40" value="' + esc(t.p) + '" aria-label="' + esc(L('PIC ของ “{t}”', { t: t.n })) + '"' + dis + '>' +
          '<button type="button" class="npd-pre" id="npdB-pre-' + ti + '" data-act="npd-f" data-v="pre"' + d + dis + ' aria-expanded="' + (N.pre === t.id) + '" aria-label="' + esc(L('งานที่ต้องเสร็จก่อน “{t}”', { t: t.n })) + '">' +
          esc(t.a.map(function (a) { return nm[a]; }).filter(Boolean).join(', ') || L('เลือกงาน')) + '</button>' +
          '<input type="checkbox" id="npdO-' + ti + '" data-act="npd-ft" data-k="off"' + d + ' aria-label="' + esc(L('ใช้ “{t}” ตามปกติ', { t: t.n })) + '"' + (t.off ? '' : ' checked') + (last ? ' disabled' : dis) + '>' +
          '<span class="npd-ib">' + (adm ? btn('up', 'arrowUp', L('เลื่อนขึ้น'), !i) + btn('dn', 'arrowDown', L('เลื่อนลง'), i === rows.length - 1) + btn('rm', 'trash', L('ลบงาน'), !!keep[t.id]) : '') + '</span></div>';
        if (adm && N.pre === t.id) h += preHtml(f, t);
      });
      if (adm) {
        h += '<div class="npd-fa"><button type="button" class="as-link" id="npdA-' + id + '" data-act="npd-f" data-v="add" data-c="' + id + '">' + I('plus', 13) + ' ' + L('เพิ่มงาน') + '</button>' +
          (c.req || held ? '' : '<button type="button" class="as-link npd-del" id="npdX-' + id + '" data-act="npd-f" data-v="delcomp" data-c="' + id + '">' + L('ลบ component') + '</button>') + '</div>';
      }
      return h + '</div></details>';
    }
    function preHtml(f, t) {
      return '<div class="npd-prebox" role="group" aria-label="' + esc(L('งานที่ต้องเสร็จก่อน “{t}”', { t: t.n })) + '"><div class="npd-prelist">' + f.comps.map(function (c) {
        var rows = rowsOf(c, N.fmode).filter(function (x) { return x.id !== t.id && x.id !== f.launch; });
        return rows.length ? '<b>' + esc(c.n) + '</b>' + rows.map(function (x) {
          return '<label class="chk"><input type="checkbox" id="npdR-' + esc(x.id) + '" data-act="npd-pre" data-v="' + esc(x.id) + '"' + (t.a.indexOf(x.id) >= 0 ? ' checked' : '') + '> ' + esc(x.n) + '</label>';
        }).join('') : '';
      }).join('') + '</div><button type="button" class="btn btn-sm" id="npdPreOk" data-act="npd-f" data-v="preok">' + L('เสร็จ') + '</button></div>';
    }

    /* ---------- แท็บผู้รับผิดชอบ ---------- */
    function peopleHtml(f) {
      var adm = S.isAdmin(), us = S.orgPeople();
      var h = '<div class="npd-page npd-narrow" id="npdPlan"><h2>' + L('ผู้รับผิดชอบตาม PIC') + '</h2><p class="npd-lead">' +
        L('จับคู่ PIC กับคนใน Orbit ไว้ครั้งเดียว ตอนสร้างโปรเจกต์ค่อยเลือกว่าจะมอบหมายให้เลยหรือไม่ เว้นว่างได้') + (adm ? '' : ' ' + L('เฉพาะผู้ดูแลระบบแก้ได้')) + '</p>';
      var map = N.who || f.people || {};
      picsOf(f).forEach(function (p, i) {
        var cur = Object.prototype.hasOwnProperty.call(map, p) ? map[p] : '';
        h += '<div class="npd-pp"><label for="npdW-' + i + '">' + esc(p) + '</label><select id="npdW-' + i + '" data-act="npd-who" data-v="' + esc(p) + '"' + (adm ? '' : ' disabled') + '><option value="">' + L('ยังไม่มอบหมาย') + '</option>' +
          us.map(function (u) { return '<option value="' + esc(u.id) + '"' + (u.id === cur ? ' selected' : '') + '>' + esc(u.name) + '</option>'; }).join('') + '</select></div>';
      });
      h += '</div>';
      if (adm) h += '<div class="npd-bar" id="npdBar"><span>' + esc(N.who ? L('มีการแก้ที่ยังไม่บันทึก') : L('บันทึกแล้ว')) + '</span><button type="button" class="btn btn-primary" id="npdWsave" data-act="npd-wsave"' + (N.who ? '' : ' disabled') + '>' + L('บันทึกผู้รับผิดชอบ') + '</button></div>';
      return h;
    }

    /* ---------- วาดใหม่ ----------
     * ช่องกรอกเกิด change ตอนโฟกัสย้ายออก ถ้าวาดใหม่ทันที ปุ่มที่กำลังจะถูกกดหายไปก่อนได้คลิก
     * จึงรอให้ปล่อยเมาส์และคลิกเสร็จก่อน แล้วคืนโฟกัสกับตำแหน่งเลื่อนเดิม */
    var down = false, queued = '';
    function settle() { down = false; setTimeout(flush, 0); }
    document.addEventListener('pointerdown', function (e) { down = !!(e.target && e.target.closest && e.target.closest('#npdBody')); }, true);
    ['pointerup', 'pointercancel', 'dragend'].forEach(function (k) { document.addEventListener(k, settle, true); });
    global.addEventListener('blur', settle);
    function later(what) { queued = queued === 'all' ? 'all' : what; if (!down) setTimeout(flush, 0); }
    function flush() {
      if (!queued || down) return;
      var w = queued;
      queued = '';
      if (isOpen()) paint(w);
    }
    function setHtml(el, html) { var top = el.scrollTop; el.innerHTML = html; el.scrollTop = top; }
    /** what: 'plan' = แผนกับแถบล่าง · 'all' = ทั้งแท็บ */
    function paint(what, focusId) {
      var f = S.npdFormat(), ae = document.activeElement, fid = focusId || (ae && ae.id) || '';
      /* ย้ายช่องด้วย Tab = ทั้งช่องถูกเลือกอยู่ วาดใหม่แล้วต้องยังเลือกอยู่ ไม่งั้นพิมพ์เลขใหม่ไปต่อท้ายเลขเดิม */
      var typed = ae && ae.tagName === 'INPUT' && !focusId && /^(text|number)$/.test(ae.type), val = typed ? ae.value : '';
      var sel = typed && ae.type === 'text' ? [ae.selectionStart, ae.selectionEnd] : null;
      if (what === 'all' || queued === what) queued = '';          // วาดไปแล้ว ไม่ต้องวาดซ้ำทับโฟกัสใหม่
      var form = $('npdForm'), pl = $('npdPlan'), bar = $('npdBar');
      if (what === 'plan' && f && form && pl && bar) {
        ready(f);
        setHtml(pl, planHtml(f));
        bar.innerHTML = barHtml(f);
        if ($('npd-yy') && $('npd-yy') !== document.activeElement) $('npd-yy').value = N.yy;
      } else {
        var t1 = form ? form.scrollTop : 0, t2 = pl ? pl.scrollTop : 0, pre = document.querySelector('.npd-prelist'), t3 = pre ? pre.scrollTop : 0;
        $('npdBody').innerHTML = body();
        if ($('npdForm')) $('npdForm').scrollTop = t1;
        if ($('npdPlan')) $('npdPlan').scrollTop = t2;
        pre = document.querySelector('.npd-prelist');
        if (pre) pre.scrollTop = t3;
      }
      var el = fid && $(fid);
      if (el && el !== document.activeElement && !el.disabled) {
        el.focus({ preventScroll: !focusId });
        if (typed && el.value === val) { if (sel) el.setSelectionRange(sel[0], sel[1]); else el.select(); }
      }
    }
    function openIt() { draft(); api.openModal(shell(), 'full'); }
    function goTab(v) {
      N.tab = v;
      Array.prototype.forEach.call(document.querySelectorAll('.npd-top [data-act="npd-tab"]'), function (b) {
        var on = b.dataset.v === v;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      $('npdBody').innerHTML = body();
      var t = $('npdTab-' + v);
      if (t) t.focus();
      api.labelModal();
    }

    /* ---------- แก้รูปแบบงาน (สำเนา จนกว่าจะกดบันทึก) ---------- */
    function dirty() {
      if (!N.edit) { N.base = JSON.stringify(S.npdFormat()); N.edit = clone(S.npdFormat()); }
      N.err = '';
      return N.edit;
    }
    function find(f, cid, tid) {
      var c = f.comps.filter(function (x) { return x.id === cid; })[0], l = c ? rowsOf(c, N.fmode) : [], at = -1;
      l.forEach(function (t, i) { if (t.id === tid) at = i; });
      return { c: c, list: l, at: at, t: l[at] };
    }
    /** งานที่ component ส่วนใหญ่ต้องเสร็จก่อน (งานผลิต) */
    function commonGate(f) {
      var n = {}, best = f.launch;
      f.comps.forEach(function (c) { n[c.gate] = (n[c.gate] || 0) + 1; if (n[c.gate] > (n[best] || 0)) best = c.gate; });
      return best;
    }
    function newId(cid) { N.seq++; return cid.slice(0, 30) + '.x' + Date.now().toString(36) + N.seq; }
    function saveFormat() {
      var bad = findLoop(N.edit);
      if (bad) { N.err = L('“{t}” รอกันเป็นวงกลม แก้ช่อง “เริ่มได้หลังจาก” ก่อน', { t: bad }); paint('all', 'npdSave'); return; }
      var run = function () {
        var r = S.saveNpdFormat(N.edit);
        if (!r.ok) { N.err = r.err ? L(r.err) : ''; return false; }
        N.edit = null; N.err = ''; N.pre = '';
        return true;
      };
      if (JSON.stringify(S.npdFormat()) !== N.base) {
        api.askConfirm(L('มีคนแก้รูปแบบงานระหว่างที่คุณแก้อยู่'), L('ถ้าบันทึกต่อ ค่าของคุณจะทับของที่เขาเพิ่งบันทึก ถ้าไม่แน่ใจให้ยกเลิก แล้วกด “ยกเลิกที่แก้” เพื่อดูของล่าสุด'), function () {
          var ok = run();
          openIt();
          if (ok) toast(L('บันทึกรูปแบบงานแล้ว'), L('ย้อนกลับ'), 'undo');
        }, { ok: L('บันทึกทับ'), back: openIt });
        return;
      }
      if (run()) toast(L('บันทึกรูปแบบงานแล้ว'), L('ย้อนกลับ'), 'undo');
      paint('all', N.edit ? 'npdSave' : 'npdTab-format');
    }
    function formatAct(el) {
      var v = el.dataset.v, cid = el.dataset.c, tid = el.dataset.t;
      if (v === 'undo') { N.edit = null; N.err = ''; N.pre = ''; paint('all', 'npdTab-format'); return; }
      if (v === 'save') { if (N.edit) saveFormat(); else paint('all', 'npdTab-format'); return; }
      if (v === 'preok') { var was = N.pre; N.pre = ''; paint('all', 'npdB-pre-' + was); return; }
      if (v === 'pre') { N.pre = N.pre === tid ? '' : tid; paint('all', el.id); return; }
      if (v === 'addcomp') {
        var nn = $('npdNewN').value.trim(), ng = $('npdNewG').value;
        if (!nn) { toast(L('ใส่ชื่อ component ก่อน')); $('npdNewN').focus(); return; }
        var f0 = dirty(), id = newId('c').replace('.', ''), rows = (f0.starter && f0.starter.length ? f0.starter : [{ n: L('งานใหม่'), d: 7, p: '' }]).map(function (x, i) {
          return { id: id + '.' + i, n: x.n, d: x.d, p: x.p, a: i ? [id + '.' + (i - 1)] : (x.a || []).slice(), est: 1 };
        });
        /* ก่อน component สุดท้าย (งานผลิตและส่งมอบ) เหมือนลำดับเซกชันเดิม */
        f0.comps.splice(Math.max(0, f0.comps.length - 1), 0, { id: id, n: nn.slice(0, 120), gate: ng, s: rows });
        N.open[id] = true;
        paint('all', 'npdCn-' + id);
        return;
      }
      if (v === 'addtype') { var ft = dirty(); ft.types.push({ id: newId('ty'), n: L('ประเภทใหม่'), d: 30, est: 1 }); paint('all', 'npdTn-' + (ft.types.length - 1)); return; }
      if (v === 'rmtype') { var fr = dirty(); if (fr.types.length > 1) fr.types.splice(+el.dataset.i, 1); paint('all', 'npdTa'); return; }
      var f = dirty(), x = find(f, cid, tid);
      if (!x.c) return;
      if (v === 'delcomp') {
        ['s', 'f'].forEach(function (m) { rowsOf(x.c, m).slice().forEach(function (t) { dropTask(f, x.c, m, t.id); }); });
        f.comps.splice(f.comps.indexOf(x.c), 1);
        paint('all', 'npdNewN');
        return;
      }
      if (v === 'add') {
        var prev = x.list[x.list.length - 1], n = { id: newId(cid), n: L('งานใหม่'), d: 7, p: '', a: [], est: 1 };
        /* ต่อท้ายงานสุดท้าย · เซกชันที่มีวันเปิดตัวต้องแทรกก่อน ไม่งั้นงานใหม่จะรอวันเปิดตัว */
        if (x.list.some(function (t) { return t.id === f.launch; })) {
          var g = commonGate(f);
          if (g !== f.launch) n.g = g;
          x.list.unshift(n);
        }
        else { if (prev) n.a = [prev.id]; x.list.push(n); }
        paint('all', 'npdN-' + n.id);
        if ($('npdN-' + n.id)) $('npdN-' + n.id).select();
        return;
      }
      if (x.at < 0) return;
      if (v === 'up' && x.at > 0) x.list.splice(x.at - 1, 0, x.list.splice(x.at, 1)[0]);
      if (v === 'dn' && x.at < x.list.length - 1) x.list.splice(x.at + 1, 0, x.list.splice(x.at, 1)[0]);
      if (v === 'rm' && !guarded(f)[tid]) { dropTask(f, x.c, N.fmode, tid); if (N.pre === tid) N.pre = ''; paint('all', 'npdA-' + cid); return; }
      paint('all', el.id);
    }

    /* ---------- ไฟล์รูปแบบงาน ---------- */
    function importFile() {
      var i = document.createElement('input');
      i.type = 'file';
      i.accept = '.json,application/json';
      i.addEventListener('change', function () {
        var file = i.files[0];
        if (!file) return;
        if (file.size > 2 * 1024 * 1024) { toast(L('ไฟล์นี้ไม่ใช่รูปแบบงาน NPD')); return; }
        file.text().then(function (tx) { takeImport(tx); }, function () { toast(L('อ่านไฟล์ไม่ได้')); });
      });
      i.click();
    }
    function takeImport(tx) {
      var raw = null;
      try { raw = JSON.parse(String(tx).replace(/^\uFEFF/, '')); } catch (e) { /* แจ้งด้านล่าง */ }
      var r = S.npdClean(raw);
      if (!r.ok) { toast(L(r.err)); return; }
      var bad = findLoop(r.fmt);
      if (bad) { toast(L('“{t}” รอกันเป็นวงกลม แก้ช่อง “เริ่มได้หลังจาก” ก่อน', { t: bad })); return; }
      var run = function () {
        if (!S.saveNpdFormat(raw).ok) return;
        N.edit = null; N.err = ''; N.pre = ''; N.tick = {}; N.days = {}; N.picked = {};
        openIt();
        toast(L('นำเข้ารูปแบบงานแล้ว {n} component', { n: r.fmt.comps.length }), L('ย้อนกลับ'), 'undo');
      };
      if (!S.npdFormat()) { run(); return; }
      api.askConfirm(L('แทนที่รูปแบบงานเดิม?'), L('รูปแบบงานที่บันทึกไว้จะถูกแทนที่สำหรับทุกคน โปรเจกต์ที่สร้างไปแล้วไม่เปลี่ยน'), run, { ok: L('แทนที่'), back: openIt });
    }
    function exportFile() {
      var f = clone(S.npdFormat());
      ['people', 'by', 'at'].forEach(function (k) { delete f[k]; });
      api.downloadText(JSON.stringify(f, null, 1), 'orbit-npd-format.json', 'application/json');
    }

    /* ---------- สร้างโปรเจกต์ ---------- */
    function make() {
      var f = S.npdFormat();
      if (!f) return;
      if (!S.canCreateProject()) { api.denyToast(); return; }
      if (!N.prod.trim()) { toast(L('ใส่ชื่อสินค้าก่อน')); if ($('npd-prod')) $('npd-prod').focus(); return; }
      ready(f);
      var r = plan(f, opts(f));
      if (r.loop) return;
      var unit = N.work ? '{n} วันทำการ' : '{n} วัน';
      var p = S.createPlannedProject({
        name: pname(), start: toISO(r.first), due: toISO(r.launch), visibility: N.vis, workDays: N.work ? 'mon-fri' : 'all',
        description: [L('วันเปิดตัวสินค้า: {d}', { d: dL(r.launch) }), L('ต้องเริ่มภายใน: {d}', { d: dL(r.first) }), L('ประเภทแพ็กเกจหลัก: {t}', { t: typeOf(f).n }), L('สร้างจาก NPD Project Builder')].join('\n'),
        sections: r.secs.map(function (s) {
          return { name: secName(f, s.c), tasks: s.rows.filter(function (t) { return t.on; }).map(function (t) {
            var u = N.assign ? person(f, t.p) : null, last = t.id === f.launch;
            return { k: t.id, name: t.n, start: toISO(t.start), due: toISO(t.end), ms: last, who: u ? u.id : null, pre: N.dep ? t.pre : [],
              notes: (t.p ? 'PIC: ' + t.p + '\n' : '') + (last ? '' : 'Lead time: ' + L(unit, { n: t.days })) };
          }) };
        })
      });
      if (!p) { api.denyToast(); return; }
      N.prod = N.sku = N.oem = '';
      N.tick = {}; N.days = {}; N.picked = {}; N.launch = ''; N.auto = true;
      api.closeModal();
      api.npToPortfolio(p);
      api.goProject(p.id);
      toast(L('สร้างโปรเจกต์แล้ว {n} งาน', { n: r.act.length }), L('ย้อนกลับ'), 'undo');
    }
    function copyTable() {
      var f = S.npdFormat(), r = plan(f, opts(f));
      if (r.loop) return;
      var rows = [[L('เซกชัน'), L('งาน'), 'PIC', L('วัน'), L('เริ่ม'), L('กำหนดส่ง')]];
      r.secs.forEach(function (s) { s.rows.forEach(function (t) { if (t.on) rows.push([secName(f, s.c), t.n, t.p, t.days, toISO(t.start), toISO(t.end)]); }); });
      /* กันช่องที่ขึ้นต้นด้วย = + - @ กลายเป็นสูตรตอนวางใน Excel */
      var tx = rows.map(function (x) { return x.map(function (v) { v = String(v).replace(/[\t\r\n]+/g, ' '); return /^[=+\-@]/.test(v) ? "'" + v : v; }).join('\t'); }).join('\n');
      var no = function () { toast(L('คัดลอกไม่ได้')); };
      if (!global.navigator.clipboard) { no(); return; }
      global.navigator.clipboard.writeText(tx).then(function () { toast(L('คัดลอกตารางแล้ว วางใน Excel ได้เลย')); }, no);
    }

    /* ---------- เหตุการณ์ ---------- */
    /* ข้อมูลเปลี่ยนจากที่อื่นขณะเปิดหน้าต่างอยู่ (ย้อนกลับ หรือเพื่อนร่วมทีมบันทึก) = วาดใหม่ */
    api.after(function () { if (N && isOpen() && sigOf(S.npdFormat()) !== N.sig) later('all'); });
    api.needs('self', ['npd-open', 'npd-make']);
    api.needs('manage', ['npd-import', 'npd-f', 'npd-wsave']);
    api.act(function (act, el) {
      if (act.indexOf('npd-') !== 0) return false;
      if (act === 'npd-open') {
        var pn = $('pName');
        if (pn && api.state.np) api.state.np.name = pn.value;          // กลับไปหน้าโปรเจกต์ใหม่แล้วชื่อที่พิมพ์ไว้ยังอยู่
        if (S.canCreateProject()) {
          draft().tab = 'build';
          if (N.auto) N.launch = '';          // ยังไม่ได้เลือกวันเปิดตัวเอง = เสนอวันใหม่ตามวันนี้
          openIt();
        } else api.denyToast();
        return true;
      }
      if (!N) return true;
      switch (act) {
        case 'npd-exit': api.npBlank(); break;
        case 'npd-tab': goTab(el.dataset.v); break;
        case 'npd-mode': if (N.mode !== el.dataset.v) { N.mode = el.dataset.v; N.tick = {}; N.days = {}; paint('all', el.id); } break;
        case 'npd-fmode': if (N.fmode !== el.dataset.v) { N.fmode = el.dataset.v; N.pre = ''; paint('all', el.id); } break;
        case 'npd-fit': { var f = S.npdFormat(); N.launch = earliest(f, opts(f), S.today()); paint('all', 'npd-launchBtn'); break; }
        case 'npd-copy': copyTable(); break;
        case 'npd-make': make(); break;
        case 'npd-import': importFile(); break;
        case 'npd-export': exportFile(); break;
        case 'npd-f': formatAct(el); break;
        case 'npd-wsave': if (N.who && S.saveNpdPeople(N.who)) { N.who = null; paint('all', 'npdTab-people'); toast(L('บันทึกผู้รับผิดชอบแล้ว'), L('ย้อนกลับ'), 'undo'); } break;
      }
      return true;
    });
    api.change(function (act, el) {
      if (act.indexOf('npd-') !== 0 || !N) return false;
      var v = el.dataset.v, k = el.dataset.k, n;
      switch (act) {
        case 'npd-i':
          if (el.type === 'checkbox') N[k] = el.checked;
          else if (el.tagName === 'SELECT') N[k] = el.value;
          if (k === 'type') later('all'); else if (k === 'work') later('plan');
          else if (k === 'yy') { N.yyAuto = !el.value.trim(); later('plan'); }
          break;
        case 'npd-c': N.picked[v] = el.checked; later('all'); break;
        case 'npd-k': N.tick[v] = el.checked; later('plan'); break;
        case 'npd-d':
          n = Math.round(+el.value);
          if (el.value.trim() && n > 0) N.days[v] = Math.min(999, n); else delete N.days[v];
          later('plan');
          break;
        case 'npd-launch': if (/^\d{4}-\d\d-\d\d$/.test(el.value)) { N.launch = el.value; N.auto = false; } later('all'); break;
        case 'npd-who': if (S.isAdmin()) { N.who = N.who || clone(S.npdFormat().people || {}); if (el.value) N.who[v] = el.value; else delete N.who[v]; later('all'); } break;
        case 'npd-cn': case 'npd-ft': case 'npd-ty': case 'npd-pre': if (S.isAdmin()) formatChange(act, el, k, v); break;
      }
      return true;
    });
    function formatChange(act, el, k, v) {
      var f = dirty(), val = String(el.value).trim(), n = Math.min(999, Math.max(1, Math.round(+el.value) || 1));
      if (act === 'npd-ty') {
        var ty = f.types[+el.dataset.i];
        if (ty && k === 'd') { ty.d = n; delete ty.est; } else if (ty && val) ty.n = val.slice(0, 60);
      } else if (act === 'npd-pre') {
        f.comps.forEach(function (c) {
          rowsOf(c, N.fmode).forEach(function (t) {
            if (t.id !== N.pre) return;
            t.a = t.a.filter(function (x) { return x !== v; });
            if (el.checked) t.a.push(v);
          });
        });
      } else {
        var x = find(f, el.dataset.c, el.dataset.t);
        if (act === 'npd-cn') { if (x.c && val) x.c.n = val.slice(0, 120); }
        else if (x.t && k === 'd') { x.t.d = n; delete x.t.est; }
        else if (x.t && k === 'off') { if (el.checked) delete x.t.off; else x.t.off = 1; }
        else if (x.t && k === 'n') { if (val) x.t.n = val.slice(0, 200); }
        else if (x.t && k === 'p') x.t.p = val.slice(0, 40);
      }
      later('all');
    }
    /* พิมพ์ชื่อ: เปลี่ยนแค่หัวแผนกับปุ่มสร้าง ไม่วาดช่องที่กำลังพิมพ์ใหม่ */
    document.addEventListener('input', function (e) {
      var el = e.target;
      /* แท็บรูปแบบงาน: พิมพ์แล้วปุ่มบันทึกกดได้เลย ไม่ต้องคลิกที่อื่นก่อน (ค่าเข้าร่างตอนโฟกัสย้ายไปที่ปุ่ม) */
      if (N && el && el.dataset && /^npd-(ft|cn|ty)$/.test(el.dataset.act || '')) {
        ['npdUndo', 'npdSave'].forEach(function (k) { if ($(k)) $(k).disabled = false; });
        return;
      }
      if (!N || !el || !el.dataset || el.dataset.act !== 'npd-i' || el.type === 'checkbox' || el.tagName === 'SELECT') return;
      N[el.dataset.k] = el.value;
      if (el.dataset.k === 'yy') N.yyAuto = !el.value.trim();
      if (el.dataset.k === 'prod' || N.prod.trim()) {
        if ($('npdName')) $('npdName').textContent = titleText();
        if ($('npdDup')) $('npdDup').innerHTML = dupHtml();
        if ($('npdBar') && S.npdFormat()) $('npdBar').innerHTML = barHtml(S.npdFormat());
      }
    });
    document.addEventListener('toggle', function (e) {
      var c = N && e.target && e.target.dataset && e.target.dataset.comp;
      if (c) N.open[c] = e.target.open;
    }, true);
  });
})(window);
