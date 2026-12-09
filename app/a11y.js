/* Orbit — ตัวช่วยการเข้าถึง (WCAG 2.2 AA) ที่ใช้ร่วมกันทั้งแอป
 *
 * ส่วนบน (สี ความต่างสี คอร์ด Tab) เป็นตรรกะล้วน ไม่แตะ DOM — เทสต์ใน Node ได้ (tests/unit/a11y.test.js)
 * ส่วนล่าง (โฟกัส กับดักโฟกัสของหน้าต่าง เติม ARIA ที่ขาด) ใช้ DOM ทำงานเมื่อ main.js เรียก
 *
 * main.js เรียกจากจุดกลางจุดเดียว (openModal/closeModal/openPop/closePops/วาดหน้า) ทุกหน้าต่าง ทุกเมนูลอย
 * และทุกหน้าที่วาดผ่านจุดพวกนั้นจึงได้ผลเหมือนกันหมด ไม่ต้องไล่แก้ทีละคอมโพเนนต์ */
(function (global) {
  'use strict';

  /* ============================ สี ============================ */

  function clamp255(n) { return Math.max(0, Math.min(255, Math.round(n))); }

  /** อ่านสี #rgb #rgba #rrggbb #rrggbbaa rgb() rgba() → { r, g, b, a } หรือ null (เช่น var(--x)) */
  function parse(c) {
    if (c && typeof c === 'object' && 'r' in c) return c;
    if (typeof c !== 'string') return null;
    var s = c.trim().toLowerCase(), m = /^#([0-9a-f]+)$/.exec(s);
    if (m) {
      var h = m[1];
      if (h.length === 3 || h.length === 4) h = h.split('').map(function (x) { return x + x; }).join('');
      if (h.length !== 6 && h.length !== 8) return null;
      return {
        r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16),
        a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
      };
    }
    m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/.exec(s);
    if (m) {
      var a = m[4] === undefined ? 1 : +m[4] / (m[5] ? 100 : 1);
      return { r: clamp255(+m[1]), g: clamp255(+m[2]), b: clamp255(+m[3]), a: Math.max(0, Math.min(1, a)) };
    }
    return null;
  }

  function hex2(n) { var x = clamp255(n).toString(16); return x.length < 2 ? '0' + x : x; }
  function hex(c) { var o = parse(c); return o ? '#' + hex2(o.r) + hex2(o.g) + hex2(o.b) : null; }

  function chan(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }

  /** ความสว่างสัมพัทธ์ตามนิยาม WCAG 2.x */
  function luminance(c) {
    var o = parse(c);
    if (!o) return NaN;
    return 0.2126 * chan(o.r) + 0.7152 * chan(o.g) + 0.0722 * chan(o.b);
  }

  /** อัตราส่วนความต่างสี 1–21 */
  function contrast(a, b) {
    var la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  /** ผสมสี t = น้ำหนักของ b (0 = a ล้วน, 1 = b ล้วน) */
  function mix(a, b, t) {
    var x = parse(a), y = parse(b);
    return { r: x.r + (y.r - x.r) * t, g: x.g + (y.g - x.g) * t, b: x.b + (y.b - x.b) * t, a: 1 };
  }

  /** สีโปร่งแสงวางบนพื้นทึบ → สีทึบที่ตาเห็น */
  function over(fg, bg) {
    var f = parse(fg), b = parse(bg);
    return mix(b, f, f.a == null ? 1 : f.a);
  }

  /** เลื่อนสีเข้าหา toward (ดำหรือขาว) ทีละนิดจนตัดกับพื้น bg อย่างน้อย min — สียังเป็นโทนเดิมให้มากที่สุด */
  function readable(color, bg, min, toward) {
    var c = parse(color);
    if (!c) return null;
    var STEPS = 40;
    for (var i = 0; i <= STEPS; i++) {
      var x = mix(c, toward, i / STEPS);
      if (contrast(x, bg) >= min) return hex(x);
    }
    return hex(toward);
  }

  /* ป้าย/ชิปสีแบบ "พื้นสีจาง 13% (สี + '22') ตัวอักษรสีเดียวกัน" — ตัวอักษรสีสดบนพื้นจางมักได้แค่ 2.5–4:1
   * คำนวณสีตัวอักษรแยกสองธีม: ธีมสว่างเข้มขึ้น ธีมมืดสว่างขึ้น จนได้ 4.5:1 กับพื้นที่ป้ายนั้นวางอยู่
   * พื้นอ้างอิงใช้กรณีแย่สุดของแต่ละธีม (ธีมสว่าง = พื้นเทาที่เข้มที่สุด ธีมมืด = พื้นที่สว่างที่สุด) */
  var TINT_A = 0x22 / 255;
  var SURF = { light: '#e6e8eb', dark: '#2e3136' };
  var MIN_TEXT = 4.6;            // เผื่อปัดเศษจากเบราว์เซอร์เล็กน้อย
  var inkCache = {};

  /** สีตัวอักษรของป้ายสี color → { light, dark } (null ถ้าอ่านสีไม่ออก) */
  function tintInk(color) {
    var key = String(color);
    if (Object.prototype.hasOwnProperty.call(inkCache, key)) return inkCache[key];
    var c = parse(color), out = null;
    if (c) {
      var solid = { r: c.r, g: c.g, b: c.b, a: TINT_A };
      out = {
        light: readable(c, over(solid, SURF.light), MIN_TEXT, '#000000'),
        dark: readable(c, over(solid, SURF.dark), MIN_TEXT, '#ffffff')
      };
    }
    inkCache[key] = out;
    return out;
  }

  /** style ของป้ายสี (ใส่คู่กับ data-tint) — พื้นจางสีเดิม ตัวอักษรสีที่อ่านออก · ธีมมืดใช้ --ink-d (styles.css) */
  function tintStyle(color) {
    var ink = tintInk(color);
    var h = hex(color);
    if (!ink || !h) return 'background:var(--bg-inset);color:var(--fg-soft)';
    return 'background:' + h + '22;color:' + ink.light + ';--ink-d:' + ink.dark;
  }

  var INK_DARK = '#1e1f21', INK_LIGHT = '#ffffff';
  /** ตัวอักษรบนพื้นสีทึบ (อวาตาร์ ปุ่มสี) — ขาวหรือเข้ม แล้วแต่อันไหนตัดกับพื้นมากกว่า */
  function onColor(bg) {
    if (!parse(bg)) return INK_LIGHT;
    return contrast(INK_LIGHT, bg) >= contrast(INK_DARK, bg) ? INK_LIGHT : INK_DARK;
  }

  /** สีพื้น+ตัวอักษรของอวาตาร์ (ตัวย่อชื่อ) — สีกลาง ๆ ที่ทั้งขาวและเข้มได้ไม่ถึง 4.5:1 (เช่น #796eff)
   *  ทำพื้นให้เข้มขึ้นนิดเดียวพอให้ตัวขาวผ่าน สีส่วนใหญ่ไม่เปลี่ยน */
  function avatarColors(bg) {
    var c = parse(bg);
    if (!c) return { bg: null, fg: INK_LIGHT };
    var fg = onColor(c);
    if (contrast(fg, c) >= 4.5) return { bg: hex(c), fg: fg };
    return { bg: readable(c, INK_LIGHT, MIN_TEXT, '#000000'), fg: INK_LIGHT };
  }

  /* ============================ คอร์ด Tab + ปุ่ม (แบบ Asana) ============================
   * เดิม keydown ของ Tab ถูก preventDefault ทุกครั้ง (รอดูว่าจะมีปุ่มที่สองไหม) Tab เปล่า ๆ จึงไม่ย้ายโฟกัสเลย
   * ตอนนี้ Tab ย้ายโฟกัสตามปกติเสมอ จำแค่ว่า "กดค้างอยู่" กับ "ก่อนกดโฟกัสอยู่ที่ไหน"
   * ถ้าปุ่มที่สองมาถึงระหว่างที่ Tab ยังค้าง = คอร์ด: ผู้เรียกกันค่าเริ่มต้นของปุ่มที่สอง แล้วคืนโฟกัสกลับที่เดิม (take) */
  function chord() {
    var held = false, from = null;
    return {
      /** keydown ของ Tab · armed = เปิดคีย์ลัดอยู่และไม่ได้กำลังพิมพ์ · ไม่แตะ event (ห้าม preventDefault) */
      down: function (armed, active) {
        if (!armed) { held = false; from = null; return false; }
        if (!held) { held = true; from = active || null; }       // Tab ที่กดค้างแล้วเด้งซ้ำ ไม่เปลี่ยนจุดเริ่ม
        return true;
      },
      /** keyup ของ Tab / หน้าต่างเสียโฟกัส */
      up: function () { held = false; from = null; },
      held: function () { return held; },
      /** จุดที่โฟกัสอยู่ก่อนกด Tab — ไม่จบคอร์ด */
      origin: function () { return from; },
      /** ใช้คอร์ดแล้ว: คืนจุดเดิมและจบคอร์ด */
      take: function () { var f = from; held = false; from = null; return f; }
    };
  }

  /* ============================ DOM ============================ */

  var hasDom = typeof document !== 'undefined' && !!document.createElement;

  var FOCUSABLE = 'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
    'select:not([disabled]), textarea:not([disabled]), iframe, summary, [tabindex], [contenteditable="true"]';

  function cssEsc(v) {
    v = String(v);
    return global.CSS && global.CSS.escape ? global.CSS.escape(v) : v.replace(/["\\\]]/g, '\\$&');
  }

  function visible(el) {
    if (!el || !el.getClientRects || !el.getClientRects().length) return false;
    var cs = global.getComputedStyle ? global.getComputedStyle(el) : null;
    return !cs || cs.visibility !== 'hidden';
  }

  /** ตัวที่กด Tab ถึงได้ภายใน root เรียงตามลำดับเอกสาร */
  function focusables(root) {
    if (!root || !root.querySelectorAll) return [];
    return Array.prototype.filter.call(root.querySelectorAll(FOCUSABLE), function (el) {
      var ti = el.getAttribute('tabindex');
      if (ti !== null && +ti < 0) return false;
      if (el.getAttribute('contenteditable') === 'false' && ti === null) return false;
      if (el.closest && el.closest('[inert]')) return false;
      return visible(el);
    });
  }

  /** กับดักโฟกัส: Tab/Shift+Tab วนอยู่ใน root — คืน true ถ้าจัดการ event แล้ว */
  function trap(e, root) {
    if (!e || e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey || !root) return false;
    var list = focusables(root);
    var a = document.activeElement;
    if (!list.length) { e.preventDefault(); if (root.focus) root.focus(); return true; }
    var first = list[0], last = list[list.length - 1];
    if (!root.contains(a)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return true; }
    if (e.shiftKey && (a === first || a === root)) { e.preventDefault(); last.focus(); return true; }
    if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); return true; }
    return false;
  }

  function focusEl(el) {
    if (!el || !el.focus) return false;
    try { el.focus({ preventScroll: false }); } catch (er) { el.focus(); }
    return document.activeElement === el;
  }

  /** ย้ายโฟกัสเข้าไปใน root: [autofocus] > ช่องพิมพ์ (ช่องค้นหาของเมนู) > ตัวที่เลือกอยู่ > ตัวแรกที่กดได้ > ตัว root เอง */
  function focusInto(root, prefer) {
    if (!root) return false;
    var pick = function (sel) {
      if (!sel) return null;
      var c = Array.prototype.filter.call(root.querySelectorAll(sel), function (el) {
        var ti = el.getAttribute('tabindex');
        return !(el.disabled) && !(ti !== null && +ti < 0 && sel !== prefer) && visible(el);
      });
      return c[0] || null;
    };
    var el = pick(prefer) || pick('[autofocus]') ||
      pick('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="color"]), textarea') ||
      pick('[aria-selected="true"], [aria-checked="true"], [aria-pressed="true"]') ||
      focusables(root)[0];
    if (el && focusEl(el)) return true;
    if (!root.hasAttribute('tabindex')) root.setAttribute('tabindex', '-1');
    return focusEl(root);
  }

  /** โฟกัสหลุดไปไหนแล้วหรือยัง (ตัวที่โฟกัสถูกลบออกจากหน้า = เบราว์เซอร์ย้ายไป body) */
  function lost() {
    if (!hasDom) return true;
    var a = document.activeElement;
    return !a || a === document.body || a === document.documentElement || !a.isConnected;
  }

  /* data-k/data-i/data-p/data-for — ช่องในตัวแก้ฟอร์ม/อัตโนมัติและช่องวันที่ในหน้าต่าง (data-act เดียวกันหลายช่อง แยกด้วยคีย์/ลำดับ) */
  var ATTRS = ['data-act', 'data-id', 'data-cell', 'data-field', 'data-key', 'data-tab', 'data-v', 'data-view', 'data-section', 'data-uid',
    'data-k', 'data-i', 'data-p', 'data-for'];

  /** จำตัวที่เปิดหน้าต่าง/เมนู — ถ้าหน้าถูกวาดใหม่ระหว่างนั้น ยังหาตัวเทียบเท่า (data-act + data-id …) เจอ */
  function describe(el) {
    if (!el || el === document.body || el === document.documentElement || !el.getAttribute) return null;
    var d = { el: el, id: el.id || '', attrs: {} };
    ATTRS.forEach(function (k) { var v = el.getAttribute(k); if (v !== null) d.attrs[k] = v; });
    /* ปุ่มที่ไม่มี data-act ของตัวเอง (เช่นชื่องานในแถว) — จำแถวที่อยู่ (data-id) กับคลาสแรกไว้หาแทน */
    if (!d.attrs['data-act'] && el.classList && el.classList.length) {
      var host = el.parentNode && el.parentNode.closest ? el.parentNode.closest('[data-id]') : null;
      if (host) { d.ctx = host.getAttribute('data-id'); d.cls = el.classList[el.classList.length - 1]; }
    }
    /* ส่วนของหน้าที่ปุ่มอยู่ (แผงงาน/เนื้อหา/แถบข้าง …) — ปุ่ม data-act เดียวกันมีได้หลายที่ (ติ๊กเสร็จในแถวกับในแผงงาน) หาในส่วนเดิมก่อน */
    var sc = el.closest ? el.closest('#drawer, #view, #sidebar, #topbar, #modal, #optPanel, .pop') : null;
    if (sc && sc.id) d.scope = sc.id;
    return d;
  }

  function locate(d) {
    if (!d) return null;
    if (d.el && d.el.isConnected && visible(d.el)) return d.el;
    if (d.id && !/^(a11y|modal-h|sw-lbl)-\d+$/.test(d.id)) { var x = document.getElementById(d.id); if (x && visible(x)) return x; }
    var roots = [];
    if (d.scope && document.getElementById(d.scope)) roots.push(document.getElementById(d.scope));
    roots.push(document);
    var all, i, r;
    for (r = 0; r < roots.length; r++) {
      if (d.ctx && d.cls) {
        all = roots[r].querySelectorAll('[data-id="' + cssEsc(d.ctx) + '"] .' + cssEsc(d.cls));
        for (i = 0; i < all.length; i++) if (visible(all[i])) return all[i];
      }
      var keys = Object.keys(d.attrs || {});
      if (!keys.length || !d.attrs['data-act']) continue;
      var sel = keys.map(function (k) { return '[' + k + '="' + cssEsc(d.attrs[k]) + '"]'; }).join('');
      all = roots[r].querySelectorAll(sel);
      for (i = 0; i < all.length; i++) if (visible(all[i])) return all[i];
    }
    return null;
  }

  /** คืนโฟกัสให้ตัวที่จำไว้ (หรือตัวเทียบเท่าหลังวาดใหม่) — คืน true ถ้าสำเร็จ · noScroll: ไม่เลื่อนจอ (ตัวเดิมที่ถูกวาดใหม่ที่เดิม) */
  function restore(d, noScroll) {
    var el = locate(d);
    if (!el) return false;
    if (!noScroll) return focusEl(el);
    try { el.focus({ preventScroll: true }); } catch (er) { el.focus(); }
    return document.activeElement === el;
  }

  /* ---------- ช่องทางที่ผู้ใช้กำลังใช้ (คีย์บอร์ด/เมาส์) ----------
   * เมนูที่เปิดด้วยคีย์บอร์ดต้องพาโฟกัสเข้าไป · เปิดด้วยเมาส์ไม่ต้องย้าย (ไม่เปลี่ยนพฤติกรรมเดิมของคนใช้เมาส์) */
  var kbMode = false;
  if (hasDom) {
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Alt' && e.key !== 'Meta') kbMode = true;
    }, true);
    document.addEventListener('pointerdown', function () { kbMode = false; }, true);
  }
  function viaKeyboard() { return kbMode; }

  /* ---------- เติม ARIA ที่ขาด (เรียกหลังวาดหน้า/เปิดหน้าต่าง/เปิดเมนู) ----------
   * ทำซ้ำได้ไม่เสียหาย ไม่เปลี่ยนหน้าตา ใช้กับทุกคอมโพเนนต์ที่วาดผ่านจุดกลาง */
  var ctlSel = 'button, a[href], [role="button"], [role="option"], [role="menuitem"], [role="tab"], [role="link"], label';

  function textOutside(ctl, skipSel) {
    if (!document.createTreeWalker) return (ctl.textContent || '').trim();
    var w = document.createTreeWalker(ctl, 4 /* SHOW_TEXT */, null, false), t, out = '';
    while ((t = w.nextNode())) {
      var p = t.parentNode;
      if (p && p.closest && p.closest(skipSel) && ctl.contains(p.closest(skipSel))) continue;
      out += t.nodeValue;
      if (out.trim()) return out.trim();
    }
    return out.trim();
  }

  /** ข้อความที่ตาเห็นของ el ไม่นับส่วนที่ตรง skipSel (เช่นตัวย่อในอวาตาร์) — ช่องว่างยุบเป็นตัวเดียว */
  function textOf(el, skipSel) {
    if (!el) return '';
    if (!skipSel || !document.createTreeWalker) return (el.textContent || '').replace(/\s+/g, ' ').trim();
    var w = document.createTreeWalker(el, 4 /* SHOW_TEXT */, null, false), t, out = '';
    while ((t = w.nextNode())) {
      var p = t.parentNode;
      if (p && p.closest && p.closest(skipSel) && el.contains(p.closest(skipSel))) continue;
      out += t.nodeValue + ' ';
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  var uid = 0;
  function idOf(el, prefix) {
    if (!el.id) el.id = (prefix || 'a11y') + '-' + (++uid);
    return el.id;
  }

  function each(root, sel, fn) {
    var list = root.querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) fn(list[i]);
    if (root.matches && root.matches(sel)) fn(root);
  }

  function patch(root) {
    if (!hasDom || !root || !root.querySelectorAll) return;
    /* ตัวแก้ไขข้อความแบบ contenteditable (รายละเอียด ความเห็น บรีฟ เอกสาร ประกาศ) = ช่องพิมพ์หลายบรรทัดที่มีชื่อ */
    each(root, '[contenteditable="true"]:not([role])', function (el) {
      el.setAttribute('role', 'textbox');
      el.setAttribute('aria-multiline', 'true');
      if (!el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby')) {
        var ph = el.getAttribute('data-placeholder') || el.getAttribute('title');
        if (ph) el.setAttribute('aria-label', ph);
      }
    });
    /* อวาตาร์ในปุ่มที่มีชื่ออยู่แล้ว — ไม่ให้อ่านชื่อซ้ำ ("ปิติ ปิติ") */
    each(root, '.avatar:not([aria-hidden])', function (av) {
      var ctl = av.parentNode && av.parentNode.closest ? av.parentNode.closest(ctlSel) : null;
      if (!ctl) return;
      if (ctl.hasAttribute('aria-label') || ctl.hasAttribute('aria-labelledby') || textOutside(ctl, '.avatar')) {
        av.setAttribute('aria-hidden', 'true');
      }
    });
    /* ปุ่มกลุ่มเลือกทีละอัน (segmented) — บอกว่าอันไหนกดอยู่ */
    each(root, '.segmented > button', function (b) {
      b.setAttribute('aria-pressed', b.classList.contains('on') ? 'true' : 'false');
    });
    /* แท็บมุมมอง/แถบข้างที่เป็นลิงก์ไปหน้า (ไม่ใช่ role=tab) — หน้าที่เปิดอยู่ */
    each(root, '.tb-tab:not([role]), .sb-item', function (b) {
      if (b.classList.contains('active')) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    /* แท็บในหน้าต่าง (ตั้งค่า ตั้งค่าโปรเจกต์) และแท็บความเห็น/ความเคลื่อนไหวในแผงงาน — อันที่เปิดอยู่ */
    each(root, '.prj-tabs > button, .dw-acttab', function (b) {
      if (b.classList.contains('on') || b.classList.contains('active')) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    /* สวิตช์ที่ยังไม่มีชื่อ: ใช้หัวข้อตัวหนาของแถวเดียวกัน */
    each(root, '[role="switch"]:not([aria-label]):not([aria-labelledby])', function (sw) {
      var row = sw.closest('.opt-toggle, .field, label, li, .row');
      var b = row && row.querySelector('b, label, .lbl');
      if (b && b !== sw) sw.setAttribute('aria-labelledby', idOf(b, 'sw-lbl'));
    });
    /* แถบแท็บ (role=tablist) ที่ยังไม่ได้จัด tabindex เอง: roving tabindex — Tab เข้าแท็บที่เลือก ลูกศรย้ายในแถบ */
    each(root, '[role="tablist"]', function (tl) {
      if (tl.hasAttribute('data-own-keys')) return;
      var tabs = tl.querySelectorAll('[role="tab"]');
      if (!tabs.length) return;
      var any = false;
      Array.prototype.forEach.call(tabs, function (t) { if (t.getAttribute('aria-selected') === 'true') any = true; });
      Array.prototype.forEach.call(tabs, function (t, i) {
        var on = t.getAttribute('aria-selected') === 'true' || (!any && i === 0);
        t.setAttribute('tabindex', on ? '0' : '-1');
      });
    });
  }

  /** ลูกศรในแถบแท็บ (role=tablist) ย้ายโฟกัสระหว่างแท็บ Home/End ไปต้น/ท้าย — Enter/Space เปิดแท็บ (ปุ่มปกติ) */
  function tabKey(e) {
    var t = e.target;
    if (!t || !t.getAttribute || t.getAttribute('role') !== 'tab') return false;
    var tl = t.closest('[role="tablist"]');
    if (!tl || tl.hasAttribute('data-own-keys')) return false;
    var vert = tl.getAttribute('aria-orientation') === 'vertical';
    var prev = vert ? 'ArrowUp' : 'ArrowLeft', next = vert ? 'ArrowDown' : 'ArrowRight';
    if ([prev, next, 'Home', 'End'].indexOf(e.key) < 0) return false;
    var tabs = Array.prototype.filter.call(tl.querySelectorAll('[role="tab"]'), visible);
    var i = tabs.indexOf(t);
    if (i < 0) return false;
    var j = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 :
      (i + (e.key === next ? 1 : -1) + tabs.length) % tabs.length;
    e.preventDefault();
    tabs.forEach(function (x, k) { x.setAttribute('tabindex', k === j ? '0' : '-1'); });
    focusEl(tabs[j]);
    return true;
  }

  /** แถบเครื่องมือ (role=toolbar): ลูกศรซ้าย/ขวา Home/End ย้ายปุ่ม และจำปุ่มล่าสุดเป็นจุดที่ Tab เข้า (roving tabindex) */
  function toolbarKey(e) {
    var t = e.target;
    if (!t || !t.closest || e.ctrlKey || e.metaKey || e.altKey) return false;
    var tb = t.closest('[role="toolbar"]');
    if (!tb || t === tb || ['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(e.key) < 0) return false;
    var tag = t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable) return false;
    var items = Array.prototype.filter.call(tb.querySelectorAll('button:not([disabled]), [role="button"]'), visible);
    var i = items.indexOf(t);
    if (i < 0) return false;
    var j = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 :
      (i + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
    e.preventDefault();
    items.forEach(function (x, k) { x.setAttribute('tabindex', k === j ? '0' : '-1'); });
    focusEl(items[j]);
    return true;
  }

  /** ลูกศรขึ้น/ลงในเมนูลอย (.pop) ย้ายระหว่างตัวเลือก — ไม่ยุ่งกับช่องพิมพ์และตัวเลือกวันที่ (มีลูกศรของตัวเอง) */
  function popKey(e, pop) {
    if (!pop || ['ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(e.key) < 0) return false;
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    var t = e.target;
    if (!t || !pop.contains(t) || t === pop) {
      if (t !== pop) return false;
    }
    var tag = t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable) return false;
    var items = focusables(pop).filter(function (x) {
      return x.tagName === 'BUTTON' || x.tagName === 'A' || /^(menuitem|option|button|menuitemcheckbox|menuitemradio)$/.test(x.getAttribute('role') || '');
    });
    if (!items.length) return false;
    var i = items.indexOf(t);
    var j = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 :
      i < 0 ? (e.key === 'ArrowDown' ? 0 : items.length - 1) :
      (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    e.preventDefault();
    focusEl(items[j]);
    return true;
  }

  /** ชื่อสั้นของปุ่ม (ใช้ตั้งชื่อเมนูลอยตามปุ่มที่เปิด) */
  function nameOf(el) {
    if (!el || !el.getAttribute) return '';
    var n = el.getAttribute('aria-label') || '';
    if (!n && el.getAttribute('aria-labelledby')) {
      var lb = document.getElementById(el.getAttribute('aria-labelledby'));
      n = lb ? lb.textContent : '';
    }
    if (!n) n = el.getAttribute('title') || '';
    if (!n) n = el.textContent || '';
    return n.replace(/\s+/g, ' ').trim().slice(0, 80);
  }

  /* กล่องประกาศสำหรับโปรแกรมอ่านหน้าจอ (ข้อผิดพลาด = assertive) — สร้างครั้งแรกที่ใช้ */
  function announce(msg, assertive) {
    if (!hasDom || !document.body) return;
    var id = assertive ? 'srAlert' : 'srStatus';
    var box = document.getElementById(id);
    if (!box) {
      box = document.createElement('div');
      box.id = id;
      box.className = 'sr-only';
      box.setAttribute('role', assertive ? 'alert' : 'status');
      box.setAttribute('aria-live', assertive ? 'assertive' : 'polite');
      box.setAttribute('aria-atomic', 'true');
      document.body.appendChild(box);
    }
    box.textContent = '';
    setTimeout(function () { box.textContent = String(msg || ''); }, 30);
  }

  /** ผู้ใช้ขอลดการเคลื่อนไหวไหม (scrollIntoView แบบ smooth ต้องเคารพ) */
  function reducedMotion() {
    return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function scrollBehavior() { return reducedMotion() ? 'auto' : 'smooth'; }

  global.A11y = {
    /* สี */
    parse: parse, hex: hex, luminance: luminance, contrast: contrast, mix: mix, over: over, readable: readable,
    tintInk: tintInk, tintStyle: tintStyle, onColor: onColor, avatarColors: avatarColors, SURF: SURF,
    /* คีย์บอร์ด */
    chord: chord, viaKeyboard: viaKeyboard, tabKey: tabKey, toolbarKey: toolbarKey, popKey: popKey,
    /* โฟกัส */
    FOCUSABLE: FOCUSABLE, focusables: focusables, trap: trap, focusInto: focusInto, lost: lost,
    describe: describe, locate: locate, restore: restore,
    /* ARIA */
    patch: patch, nameOf: nameOf, idOf: idOf, textOf: textOf, announce: announce,
    reducedMotion: reducedMotion, scrollBehavior: scrollBehavior
  };
})(window);
