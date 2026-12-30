/* Orbit — data layer
 *
 * ทุกอย่างเก็บผ่าน adapter ตัวเดียว (hydrate / persist)
 * เวลาจะย้ายไป server จริง ให้แก้แค่ 2 ฟังก์ชันนั้น UI ไม่ต้องแตะเลย
 */
(function (global) {
  'use strict';

  var L = global.I18N.t;

  var KEY = 'orbit.db.v4';
  var LEGACY_KEYS = ['orbit.db.v3', 'orbit.db.v2', 'orbit.db.v1', 'taskflow.db.v1'];   // ชื่อ/เวอร์ชันเดิม
  /* Sprint 2 — 2B: การแจ้งเตือนรวมกลุ่ม (more) เลื่อนเตือน (snoozeUntil) ชี้ความเห็น (story)
   *            2C: คำตอบใต้รายงานสถานะ (statusLog[].replies) และตัวเลขเทียบรอบก่อน (snap/chg)
   * ทั้งสองเติมค่าเริ่มต้นใน migrate ทุกครั้งที่โหลด จึงใช้เลขรุ่นเดียวกันได้ */
  var SCHEMA = 19;

  /* 4b — ค่าคงที่ที่ migrate() ใช้ (ต้องประกาศก่อน hydrate() ทำงาน) */
  var TIME_CATS_DEFAULT = ['งานลูกค้า', 'งานภายใน', 'ประชุม', 'อบรม'];
  var TS_STATES = [
    { id: 'draft', label: 'ร่าง', color: '#9ca0a8' },
    { id: 'submitted', label: 'รอตรวจ', color: '#f5a623' },
    { id: 'approved', label: 'อนุมัติแล้ว', color: '#37c5ab' },
    { id: 'rejected', label: 'ตีกลับ', color: '#e8384f' }
  ];
  var CAP_DEFAULT = { count: 3, h: 8, pt: 5, pct: 100 };
  var REPORT_MAX = 100, REPORT_W_MAX = 20, AWAY_MAX = 40;
  var ISO_RE = /^\d{4}-\d\d-\d\d$/;

  /* ---------- utilities ---------- */

  function uid(prefix) {
    return (prefix || 'id') + '_' +
      Date.now().toString(36) + '_' +
      Math.random().toString(36).slice(2, 8);
  }

  function iso(d) {
    var m = String(d.getMonth() + 1);
    var day = String(d.getDate());
    if (m.length < 2) m = '0' + m;
    if (day.length < 2) day = '0' + day;
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function today() { return iso(new Date()); }

  /** วันที่ตามเวลาเครื่องของเวลาที่เก็บเป็น UTC (2026-12-30T23:30:00Z ในไทยคือ 31 ธ.ค.)
   *  เดิมตัดเอาตัวอักษรหน้า T ตรง ๆ งานที่ทำก่อน 7 โมงเช้าจึงขึ้นเป็นของเมื่อวาน */
  function dayOf(ts) {
    var s = String(ts == null ? '' : ts);
    if (s.length <= 10) return s;
    var d = new Date(s);
    return isNaN(d.getTime()) ? s.slice(0, 10) : iso(d);
  }

  function addDays(isoStr, n) {
    var d = new Date(isoStr + 'T00:00:00');
    d.setDate(d.getDate() + n);
    return iso(d);
  }

  function addMonths(isoStr, n) {
    var d = new Date(isoStr + 'T00:00:00');
    var day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + n);
    var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
    return iso(d);
  }

  function daysBetween(a, b) {
    return Math.round(
      (new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
  }

  /** วันที่จริงรูป YYYY-MM-DD (ไฟล์กลางแก้มือหรือนำเข้าได้ ค่าในช่องวันที่จึงไม่แน่ว่าเป็นวันที่) */
  function isDay(s) {
    return typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(new Date(s + 'T00:00:00').getTime());
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ตรวจเทคนิค S3 — ค่าสีถูกต่อเข้า style="…" ในหลายหน้าจอ (ไทม์ไลน์ Gantt แผนที่กลยุทธ์)
   * ถ้าเก็บอะไรก็ได้ คนที่แก้ไฟล์หรือเรียก Store ในคอนโซลจะฝังสคริปต์ให้ทุกคนที่เปิดหน้านั้นได้
   * จึงรับเฉพาะรูปแบบสีจริง ที่เหลือเปลี่ยนเป็นสีเทากลาง */
  var COLOR_FALLBACK = '#9ca0a8';
  var COLOR_RE = /^(#[0-9a-f]{3,8}|var\(--[a-z0-9-]+\)|(rgb|hsl)a?\([0-9.,%\s\/]+\)|[a-z]{3,24})$/i;
  function cssColor(c, fallback) {
    var s = typeof c === 'string' ? c.trim() : '';
    if (s && COLOR_RE.test(s)) return s;
    return fallback === undefined ? COLOR_FALLBACK : fallback;
  }
  /* ไล่ทุกช่องชื่อ color ในเอกสาร (โปรเจกต์ ตัวเลือกฟิลด์ คน ทีม พอร์ตโฟลิโอ สถานะ ฯลฯ)
   * ข้ามคอลเลกชันใหญ่ที่ไม่มีสี เพื่อไม่ให้ทุก commit ช้า */
  var COLOR_SKIP = { tasks: 1, stories: 1, memberships: 1, notifications: 1, fieldValues: 1, audit: 1, deletedIds: 1 };
  function fixColors(d) {
    var n = 0;
    function walk(o, depth) {
      if (!o || typeof o !== 'object' || depth > 12) return;
      if (Array.isArray(o)) { for (var i = 0; i < o.length; i++) walk(o[i], depth + 1); return; }
      for (var k in o) {
        if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
        var v = o[k];
        if (k === 'color' && v != null && v !== '') {
          var ok = cssColor(v, null);
          if (ok === null) { o[k] = COLOR_FALLBACK; n++; } else if (ok !== v) o[k] = ok;
        } else if (v && typeof v === 'object' && !(depth === 0 && COLOR_SKIP[k])) walk(v, depth + 1);
      }
    }
    walk(d, 0);
    return n;
  }

  /* ---------- constants ---------- */

  var PRIORITIES = [
    { id: 'urgent', label: 'ด่วนมาก', color: '#e8384f', rank: 0 },
    { id: 'high',   label: 'สูง',      color: '#fd612c', rank: 1 },
    { id: 'medium', label: 'กลาง',    color: '#f5a623', rank: 2 },
    { id: 'low',    label: 'ต่ำ',      color: '#4186e0', rank: 3 },
    { id: 'none',   label: 'ไม่ระบุ',  color: '#9ca0a8', rank: 4 }
  ];

  var TASK_TYPES = [
    { id: 'task',      label: 'งานทั่วไป', icon: '○' },
    { id: 'milestone', label: 'หมุดหมาย',  icon: '◆' },
    { id: 'approval',  label: 'ขออนุมัติ', icon: '✓' }
  ];

  /* ธ.ค. 2026 — ฟีเจอร์ขออนุมัติซ่อนได้ด้วยสวิตช์ approvals (ค่าเริ่มต้นปิด เพราะทีมยังไม่ได้ใช้) ข้อมูลเดิมอยู่ครบ
   * ปิดอยู่ = งานชนิดขออนุมัติที่มีอยู่ทำตัวเหมือนงานทั่วไป: ติ๊กเสร็จเองได้ ไม่มีป้ายสถานะ/ผู้อนุมัติ/กล่องรออนุมัติ
   *   และสร้างงานขออนุมัติใหม่ไม่ได้ (ไม่มีในตัวเลือกชนิดงาน)
   * เปิดคืน = กลับเป็นงานขออนุมัติตามเดิม สถานะอนุมัติที่เก็บไว้ยังอยู่
   * ส่วนขยาย Claude (mcp/) ไม่โหลด flags.js จึงอ่านจาก OrbitConfig.flags (mcp/lib/orbit.js ใส่ค่าจาก flags.json ให้) */
  function approvalsOn() {
    if (global.OrbitFlags) return global.OrbitFlags.on('approvals');
    var f = global.OrbitConfig && global.OrbitConfig.flags;
    return !(f && f.approvals === false);
  }
  /** งานนี้ทำงานแบบงานขออนุมัติอยู่ไหม (ชนิดขออนุมัติ และสวิตช์เปิด) */
  function isApproval(t) { return !!t && t.type === 'approval' && approvalsOn(); }
  /** ชนิดพื้นฐานที่ใช้แสดง/จัดกลุ่ม/กรอง — ซ่อนการขออนุมัติอยู่ งานขออนุมัติเดิมนับเป็นงานทั่วไป */
  function baseType(t) { return t.type === 'approval' && !approvalsOn() ? 'task' : (t.type || 'task'); }
  function builtinShown(x) { return x.id !== 'approval' || approvalsOn(); }

  var APPROVAL_STATES = [
    { id: 'pending',  label: 'รออนุมัติ',   color: '#f5a623' },
    { id: 'approved', label: 'อนุมัติแล้ว', color: '#37c5ab' },
    { id: 'changes',  label: 'ขอแก้ไข',     color: '#fd612c' },
    { id: 'rejected', label: 'ไม่อนุมัติ',  color: '#e8384f' }
  ];

  /* ข้อความแจ้งคนขออนุมัติ ต่อท้ายชื่อคนที่กด เช่น "สมชาย อนุมัติ “ป้ายราคา” แล้ว" */
  var APPROVAL_NOTICE = {
    approved: 'อนุมัติ “{t}” แล้ว',
    changes:  'ขอแก้ไข “{t}”',
    rejected: 'ปฏิเสธ “{t}”',
    pending:  'ส่ง “{t}” กลับไปรออนุมัติ'
  };

  /* สถานะโปรเจกต์ — ชุดเดียวกับที่ทีมใช้อยู่บน Asana
   *
   * สี่อันแรกบอกว่า "ตอนนี้เป็นยังไง" ส่วนสองอันท้ายบอกว่า "จบแล้ว" คนละความหมายกัน
   * done = true คือปิดจ๊อบไปแล้ว ไม่ต้องรายงานความคืบหน้าอีก
   * จึงแยกกลุ่มในเมนู ไม่ให้ปนกับสถานะที่ยังเดินอยู่
   */
  var PROJECT_STATES = [
    { id: 'on_track',  label: 'ตามแผน',      color: '#37c5ab' },
    { id: 'at_risk',   label: 'เสี่ยง',       color: '#f5a623' },
    { id: 'off_track', label: 'หลุดแผน',     color: '#e8384f' },
    { id: 'on_hold',   label: 'พักไว้ก่อน',   color: '#4186e0' },
    { id: 'complete',  label: 'เสร็จแล้ว', color: '#37c5ab', done: true },
    { id: 'dropped',   label: 'ยกเลิกแล้ว',   color: '#9ca0a8', done: true }
  ];

  var FIELD_TYPES = [
    { id: 'select', label: 'ตัวเลือกเดียว', icon: 'chevronDown', hasOptions: true },
    { id: 'multi',  label: 'หลายตัวเลือก', icon: 'subtask',      hasOptions: true },
    { id: 'date',   label: 'วันที่',        icon: 'calendar' },
    { id: 'person', label: 'บุคคล',         icon: 'users' },
    { id: 'text',   label: 'ข้อความ',       icon: 'text' },
    { id: 'number', label: 'ตัวเลข',        icon: 'hash' },
    /* 2c — รหัสงานแบบ REQ-12 เลขรันต่อโปรเจกต์ แก้ด้วยมือไม่ได้ ค้นหาและ @อ้างถึงได้ */
    { id: 'id',     label: 'รหัสงาน (ID)',  icon: 'hash', auto: true },
    /* 3c — สูตร (คำนวณเอง แก้ด้วยมือไม่ได้) และอ้างอิงงาน/โปรเจกต์/พอร์ตโฟลิโอ */
    { id: 'formula', label: 'สูตร',        icon: 'bolt', auto: true },
    { id: 'ref',    label: 'อ้างอิง',       icon: 'link' }
  ];

  /* สีของตัวเลือกในฟิลด์ — อ่อนพอที่ตัวอักษรเข้มยังอ่านออก */
  var OPTION_COLORS = ['#e8384f', '#fd612c', '#f5a623', '#37c5ab',
                       '#14aaf5', '#796eff', '#aa62e3', '#e362e3',
                       '#9ca0a8', '#4186e0'];

  /* การทำซ้ำ — after คือ "ทุก N วันหลังทำเสร็จ" นับจากวันที่ติ๊กเสร็จ ไม่ใช่จากกำหนดส่งเดิม
   * งานอย่างรดน้ำต้นไม้หรือเช็กสต็อก ถ้าทำช้าไปสองวัน รอบถัดไปก็ควรเลื่อนตามไปด้วย */
  var RECUR_FREQ = [
    { id: 'daily',   label: 'ทุกวัน' },
    { id: 'weekly',  label: 'ทุกสัปดาห์' },
    { id: 'monthly', label: 'ทุกเดือน' },
    { id: 'yearly',  label: 'ทุกปี' },
    { id: 'after',   label: 'หลังทำเสร็จ' }
  ];

  /* รูปแบบการแสดงฟิลด์ตัวเลข — เก็บค่าเป็นตัวเลขล้วนเสมอ รูปแบบมีผลแค่ตอนแสดง
   * เปลี่ยนรูปแบบทีหลังได้โดยไม่ต้องแปลงค่าที่กรอกไว้แล้ว */
  var NUMBER_FORMATS = [
    { id: 'number',   label: 'ตัวเลข' },
    { id: 'currency', label: 'สกุลเงิน' },
    { id: 'percent',  label: 'เปอร์เซ็นต์' },
    { id: 'unit',     label: 'หน่วยกำหนดเอง' }
  ];
  var CURRENCIES = ['THB', 'USD', 'EUR', 'JPY', 'CNY', 'SGD', 'GBP', 'HKD',
                    'MYR', 'VND', 'KRW', 'AUD', 'INR', 'IDR', 'PHP'];

  var TRASH_DAYS = 30;

  // ชนิดความสัมพันธ์ระหว่างงาน อ้างอิงมาตรฐานเดียวกับ Asana/MS Project
  var DEP_TYPES = [
    { id: "FS", label: "จบ → เริ่ม", hint: "งานก่อนต้องเสร็จ งานนี้จึงเริ่มได้" },
    { id: "SS", label: "เริ่ม → เริ่ม", hint: "เริ่มพร้อมกัน หรือหลังงานก่อนเริ่ม" },
    { id: "FF", label: "จบ → จบ", hint: "จบพร้อมกัน หรือหลังงานก่อนจบ" },
    { id: "SF", label: "เริ่ม → จบ", hint: "งานก่อนเริ่มแล้ว งานนี้จึงจบได้" }
  ];

  var PALETTE = ['#796eff', '#e8384f', '#fd612c', '#f5a623', '#14aaf5',
                 '#4186e0', '#37c5ab', '#aa62e3', '#e362e3', '#ec8d71'];

  /* ---------- schema helper ---------- */

  function blankTask(attrs) {
    attrs = attrs || {};
    return {
      id: attrs.id || uid('t'),
      name: attrs.name || 'งานใหม่',
      notes: attrs.notes || '',
      type: attrs.type || 'task',
      approval: attrs.type === 'approval' ? (attrs.approval || 'pending') : null,
      assigneeId: attrs.assigneeId || null,
      startOn: attrs.startOn || null,
      startTime: attrs.startTime || null,
      dueOn: attrs.dueOn || null,
      dueTime: attrs.dueTime || null,
      priority: attrs.priority || 'none',
      completed: !!attrs.completed,
      completedAt: attrs.completedAt || null,
      completedBy: attrs.completedBy || null,          // Sprint 3 — ใครกดทำเสร็จ (ข้อมูลเก่าเป็น null ไม่เดา)
      slips: attrs.slips || 0,                         // Sprint 3 — จำนวนครั้งที่เลื่อนกำหนดส่งรวดเดียว (ดู slipOverdue) 0 = ไม่เคยเลื่อน
      parentId: attrs.parentId || null,
      tags: attrs.tags || [],
      followers: attrs.followers || (attrs.assigneeId ? [attrs.assigneeId] : []),
      likes: attrs.likes || [],
      dependsOn: attrs.dependsOn || [],
      attachments: attrs.attachments || [],
      recur: attrs.recur || null,
      coverId: attrs.coverId || null,
      estimate: attrs.estimate == null ? null : attrs.estimate,   // 3c — นาทีที่ประมาณ
      time: [],                                                   // 3c — รายการเวลา (สำเนาไม่พาไปด้วย)
      /* 3b — ชนิดงานกำหนดเองของโปรเจกต์ (type ยังเป็นชนิดพื้นฐาน task) และสถานะของชนิดนั้น */
      ctype: attrs.ctype || null,
      cstatus: attrs.cstatus || null,
      createdBy: attrs.createdBy || 'u_me',
      createdAt: attrs.createdAt || today(),
      /* ได้รับมอบหมายเมื่อไร โดยใคร — ตัดสินว่างานไปลง "เพิ่งได้รับมอบหมาย" ในงานของฉัน
       * และควรมีจุดสีฟ้าไหม ทุกทางที่เปลี่ยนผู้รับผิดชอบต้องประทับสองช่องนี้ (ดู stampAssign) */
      assignedAt: attrs.assignedAt || (attrs.assigneeId ? new Date().toISOString() : null),
      assignedBy: attrs.assignedBy ||
        (attrs.assigneeId ? (attrs.createdBy || (db && db.currentUserId) || null) : null)
    };
  }

  /** ประทับเวลาและคนมอบหมาย ใช้ทุกครั้งที่ผู้รับผิดชอบของงานเปลี่ยน */
  function stampAssign(t) {
    t.assignedAt = t.assigneeId ? new Date().toISOString() : null;
    t.assignedBy = t.assigneeId ? db.currentUserId : null;
  }

  /** รองรับข้อมูลเก่าที่ dependsOn เก็บแค่ id */
  function normalizeDeps(list) {
    return (Array.isArray(list) ? list : []).map(function (d) {
      return (typeof d === "string") ? { id: d, type: "FS" } : d;
    }).filter(function (d) { return d && d.id; });
  }

  /** เดิมตัวเลือกเป็นข้อความล้วน ตอนนี้เก็บสีมาด้วย */
  function normalizeOptions(list) {
    return (Array.isArray(list) ? list : []).filter(Boolean).map(function (o, i) {
      if (typeof o === 'string') {
        return { name: o, color: OPTION_COLORS[i % OPTION_COLORS.length] };
      }
      return { name: o.name, color: o.color || OPTION_COLORS[i % OPTION_COLORS.length] };
    }).filter(function (o) { return o.name; });
  }

  /** คำนำหน้ารหัสงาน ตัวอักษรอังกฤษกับตัวเลขเท่านั้น (พิมพ์ @REQ-12 ได้จากทุกแป้นพิมพ์) */
  function cleanPrefix(s) {
    return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'ID';
  }

  /** เติมช่องที่ฟิลด์รุ่นก่อนไม่มี (2c) — คำอธิบาย แจ้งเตือนเมื่อเปลี่ยน คำนำหน้าและเลขถัดไปของรหัสงาน */
  function normalizeFieldDef(f) {
    f.options = normalizeOptions(f.options);
    if (typeof f.desc !== 'string') f.desc = '';
    f.notify = !!f.notify && (f.type === 'select' || f.type === 'multi');
    if (f.type === 'id') {
      f.prefix = cleanPrefix(f.prefix);
      f.next = Math.max(1, parseInt(f.next, 10) || 1);
    }
    if (f.lib !== true) delete f.lib;
    return f;
  }

  /* ---------- seed ---------- */

  /** QA-D — ฐานข้อมูลองค์กรเปล่า (ไม่มีคน/โปรเจกต์/งานตัวอย่าง) ใช้ตั้งต้นไฟล์กลางตอนยังไม่เคยมี */
  function emptyOrgDb() {
    return migrate({
      version: SCHEMA, currentUserId: null, settings: { theme: 'auto', lang: null },
      users: [], projects: [], tasks: [], memberships: [], stories: [], fieldValues: [],
      notifications: [], taskTemplates: []
    });
  }

  function seed() {
    var t = today();

    // ข้อมูลตัวอย่างทั้งหมดเป็นเรื่องสมมติ ไม่ใช่ข้อมูลจริงขององค์กรใด
    var users = [
      { id: 'u_me',   name: L('ฉัน'),    email: 'you@example.com',     color: '#796eff' },
      { id: 'u_nan',  name: L('สมชาย'),  email: 'somchai@example.com', color: '#14aaf5' },
      { id: 'u_ploy', name: L('มานี'),   email: 'manee@example.com',   color: '#37c5ab' },
      { id: 'u_tor',  name: L('ปิติ'),    email: 'piti@example.com',    color: '#f5a623' }
    ];

    var pLaunch = {
      id: 'p_launch', name: L('เปิดตัวสินค้าใหม่'), color: '#796eff', icon: '🚀',
      description: L('ตัวอย่างแผนเปิดตัวสินค้า ทั้งช่องทางออนไลน์และออฟไลน์'),
      archived: false, defaultView: 'list', owner: 'u_me', dueOn: addDays(today(), 21), views: ['overview', 'list', 'board', 'gantt', 'calendar'],   // UX ตรวจซ้ำ #3 — แท็บตั้งต้น 5 อันเหมือนโปรเจกต์ใหม่
      sections: [
        { id: 's_l1', name: 'รอเริ่ม' },
        { id: 's_l2', name: L('กำลังทำ') },
        { id: 's_l3', name: L('รอตรวจ') },
        { id: 's_l4', name: L('เสร็จแล้ว') }
      ],
      fields: [
        { id: 'f_channel', name: L('ช่องทาง'), type: 'select',
          options: ['Shopee', 'Lazada', 'TikTok', 'Facebook', L('ออฟไลน์')] },
        { id: 'f_budget', name: L('งบ (บาท)'), type: 'number', options: [] }
      ],
      status: {
        state: 'on_track',
        text: L('งานเตรียมเปิดตัวเดินตามแผน รอผลตรวจข้อความโฆษณารอบสุดท้าย'),
        by: 'u_me', at: new Date().toISOString()       // Sprint 1C — เวลาจริง ไม่ใช่แค่วันที่
      },
      /* Sprint 1C — ป้ายสถานะบนหัวกับประวัติในหน้าภาพรวมต้องพูดตรงกัน */
      statusLog: [{ id: 'ps_seed_launch', state: 'on_track', title: '',
        text: L('งานเตรียมเปิดตัวเดินตามแผน รอผลตรวจข้อความโฆษณารอบสุดท้าย'),
        by: 'u_me', at: new Date().toISOString() }],
      /* ย้ายเข้า "เสร็จแล้ว" = ทำเครื่องหมายเสร็จ (เดิมเป็นกฎแบบเก่า ตอนนี้เป็นอัตโนมัติ 3a) */
      automations: [
        { id: 'au_done', name: '', on: true, chain: false, by: 'u_me', at: t,
          trigger: { type: 'moved', sec: 's_l4' },
          paths: [{ conds: [], acts: [{ type: 'complete', v: true }] }], els: null }
      ],
      autoRuns: [],
      savedViews: []
    };

    var pContent = {
      id: 'p_content', name: 'Content Calendar', color: '#14aaf5', icon: '📅',
      description: L('คอนเทนต์รายเดือนทุกช่องทาง'),
      archived: false, defaultView: 'list', owner: 'u_ploy', dueOn: addDays(today(), 45), views: ['overview', 'list', 'board', 'gantt', 'calendar'],   // UX ตรวจซ้ำ #3 — แท็บตั้งต้น 5 อันเหมือนโปรเจกต์ใหม่
      sections: [
        { id: 's_c1', name: L('ไอเดีย') },
        { id: 's_c2', name: L('เขียนบท') },
        { id: 's_c3', name: L('ถ่าย/ผลิต') },
        { id: 's_c4', name: L('ลงแล้ว') }
      ],
      fields: [
        { id: 'f_format', name: L('รูปแบบ'), type: 'select',
          options: ['Reels', 'Static', 'Carousel', 'Live'] }
      ],
      status: null, automations: [], autoRuns: [], savedViews: []
    };

    var pOps = {
      id: 'p_ops', name: 'IT & Operations', color: '#37c5ab', icon: '⚙️',
      description: L('งานระบบภายใน'),
      archived: false, defaultView: 'list', owner: 'u_tor', dueOn: addDays(today(), 10), views: ['overview', 'list', 'board', 'gantt', 'calendar'],   // UX ตรวจซ้ำ #3 — แท็บตั้งต้น 5 อันเหมือนโปรเจกต์ใหม่
      sections: [
        { id: 's_o1', name: L('ค้างอยู่') },
        { id: 's_o2', name: L('กำลังทำ') },
        { id: 's_o3', name: L('เสร็จแล้ว') }
      ],
      fields: [], status: null, automations: [], autoRuns: [], savedViews: []
    };

    var projects = [pLaunch, pContent, pOps];
    /* QA-D — ทุกอย่างที่ seed() สร้างเป็นข้อมูลตัวอย่าง ไม่ใช่คนหรืองานจริงขององค์กร */
    users.forEach(function (u) { u.sample = true; });
    projects.forEach(function (p) { p.sample = true; });

    // [name, project, section, assignee, dueOffset, priority, notes, tags, type, startOffset]
    var raw = [
      [L('สรุปแนวทางแบรนด์ให้ทีมดีไซน์'), 'p_launch', 's_l2', 'u_nan', 1, 'high',
        L('ใช้เอกสารแนวทางแบรนด์เป็นตัวตั้ง'), ['branding'], 'task', -3],
      [L('เปิดร้านค้าออนไลน์อย่างเป็นทางการ'), 'p_launch', 's_l2', 'u_ploy', 3, 'urgent',
        L('เตรียมเอกสารจดทะเบียนให้ครบก่อน'), ['ecommerce'], 'task', -1],
      [L('ถ่ายภาพสินค้า 12 รายการ'), 'p_launch', 's_l1', 'u_tor', 7, 'medium', '', ['production'], 'task', 4],
      [L('ทำอาร์ตเวิร์กแพ็กเกจตัวจริง'), 'p_launch', 's_l1', 'u_nan', 10, 'high', '', ['branding'], 'task', 5],
      [L('ตรวจข้อความโฆษณากับฝ่ายกฎหมาย'), 'p_launch', 's_l3', 'u_me', 0, 'urgent',
        L('รอยืนยันรอบสุดท้ายก่อนใช้จริง'), ['legal'], 'approval', -5],
      [L('วางงบสื่อรายไตรมาส'), 'p_launch', 's_l1', 'u_me', 14, 'medium', '', [], 'task', 10],
      [L('สรุปราคาขายและโปรโมชันเปิดตัว'), 'p_launch', 's_l4', 'u_ploy', -3, 'high', '', [], 'task', -8],
      [L('วันเปิดตัวอย่างเป็นทางการ'), 'p_launch', 's_l1', 'u_me', 21, 'urgent', '', [], 'milestone', null],

      [L('คอนเทนต์ให้ความรู้ 8 ตอน'), 'p_content', 's_c2', 'u_nan', 5, 'medium', '', ['education'], 'task', 0],
      [L('สคริปต์คลิปรีวิวจากผู้ใช้จริง'), 'p_content', 's_c1', 'u_ploy', 9, 'low', '', [], 'task', 6],
      [L('ถ่ายคลิปสั้นชุดแรก 4 ตัว'), 'p_content', 's_c3', 'u_tor', 2, 'high', '', ['production'], 'task', 0],
      [L('ตารางลงคอนเทนต์เดือนหน้า'), 'p_content', 's_c1', 'u_me', 6, 'medium', '', [], 'task', 3],

      [L('ตั้งระบบจัดการงานภายใน'), 'p_ops', 's_o2', 'u_me', 0, 'high',
        L('ประเมินว่าทีมใช้งานได้จริงไหม'), ['system'], 'task', -7],
      [L('ต่อระบบล็อกอินขององค์กร'), 'p_ops', 's_o1', 'u_me', 21, 'medium', '', ['system'], 'task', 14],
      [L('สำรองข้อมูลอัตโนมัติรายวัน'), 'p_ops', 's_o1', 'u_tor', 12, 'low', '', ['system'], 'task', 10]
    ];

    var tasks = [], memberships = [], stories = [], fieldValues = [], notifications = [];
    var pos = {}, byName = {};

    raw.forEach(function (r) {
      var done = r[2] === 's_l4' || r[2] === 's_c4' || r[2] === 's_o3';
      var task = blankTask({
        name: r[0], notes: r[6], assigneeId: r[3],
        dueOn: addDays(t, r[4]),
        startOn: r[9] === null ? null : addDays(t, r[9]),
        priority: r[5], completed: done, completedAt: done ? t : null,
        tags: r[7], type: r[8], createdAt: t
      });
      if (task.type === 'milestone') task.startOn = null;
      tasks.push(task);
      byName[r[0]] = task;
      pos[r[2]] = (pos[r[2]] || 0) + 1;
      memberships.push({
        id: uid('m'), taskId: task.id, projectId: r[1],
        sectionId: r[2], position: pos[r[2]]
      });
    });

    // ตัวอย่างงานย่อย
    var parent = byName[L('ถ่ายภาพสินค้า 12 รายการ')];
    [L('จองสตูดิโอ'), L('เตรียม prop และฉาก'), L('รีทัชและส่งไฟล์')].forEach(function (n, i) {
      tasks.push(blankTask({
        name: n, assigneeId: 'u_tor', parentId: parent.id,
        dueOn: addDays(t, 5 + i), completed: i === 0,
        completedAt: i === 0 ? t : null, createdAt: t
      }));
    });

    // งานเดียวอยู่ 2 โปรเจกต์ (multi-homing)
    memberships.push({
      id: uid('m'), taskId: parent.id, projectId: 'p_content',
      sectionId: 's_c3', position: 99
    });

    // ตัวอย่างลำดับก่อนหลัง
    byName[L('ทำอาร์ตเวิร์กแพ็กเกจตัวจริง')].dependsOn = [byName[L('สรุปแนวทางแบรนด์ให้ทีมดีไซน์')].id];
    byName[L('วันเปิดตัวอย่างเป็นทางการ')].dependsOn = [
      byName[L('เปิดร้านค้าออนไลน์อย่างเป็นทางการ')].id,
      byName[L('ตรวจข้อความโฆษณากับฝ่ายกฎหมาย')].id
    ];
    parent.dependsOn = [byName[L('ทำอาร์ตเวิร์กแพ็กเกจตัวจริง')].id];

    // ตัวอย่างงานทำซ้ำ
    byName[L('ตารางลงคอนเทนต์เดือนหน้า')].recur = { freq: 'monthly', interval: 1 };
    byName[L('สำรองข้อมูลอัตโนมัติรายวัน')].recur = { freq: 'weekly', interval: 1 };

    // ตัวอย่างไฟล์แนบและผู้ติดตาม
    byName[L('สรุปแนวทางแบรนด์ให้ทีมดีไซน์')].attachments = [
      { id: uid('a'), name: 'brand-guideline.pdf', url: '' }
    ];
    byName[L('สรุปแนวทางแบรนด์ให้ทีมดีไซน์')].followers = ['u_nan', 'u_me'];
    byName[L('ตรวจข้อความโฆษณากับฝ่ายกฎหมาย')].followers = ['u_me', 'u_ploy'];

    var seedStory = uid('st');
    stories.push({
      id: seedStory, taskId: byName[L('สรุปแนวทางแบรนด์ให้ทีมดีไซน์')].id,
      actorId: 'u_nan', type: 'comment',
      text: L('ขอไฟล์โลโก้เวอร์ชัน vector ด้วยนะครับ @ฉัน'),
      createdAt: new Date().toISOString()
    });
    /* Sprint 2B — เก็บเป็นคีย์ + คนทำ + ความเห็น (เดิมเป็นประโยคสำเร็จรูปตามภาษาตอนสร้างข้อมูลตัวอย่าง
     * สลับเป็นไทยแล้วยังขึ้น "Somchai mentioned you in a comment") */
    notifications.push({
      id: uid('n'), userId: 'u_me',
      taskId: byName[L('สรุปแนวทางแบรนด์ให้ทีมดีไซน์')].id,
      text: L('สมชาย พูดถึงคุณในความเห็น'), key: 'พูดถึงคุณในความเห็น', params: null, kind: 'mention',
      actorId: 'u_nan', actorName: L('สมชาย'), story: seedStory,
      createdAt: new Date().toISOString(), read: false, archived: false
    });

    var shopTask = byName[L('เปิดร้านค้าออนไลน์อย่างเป็นทางการ')];
    fieldValues.push({ taskId: shopTask.id, fieldId: 'f_channel', value: 'Shopee' });
    fieldValues.push({ taskId: shopTask.id, fieldId: 'f_budget', value: 50000 });

    tasks.forEach(function (t) { t.dependsOn = normalizeDeps(t.dependsOn); });
    projects.forEach(function (p) {
      p.fields.forEach(function (f) { f.options = normalizeOptions(f.options); });
    });

    return {
      version: SCHEMA,
      currentUserId: 'u_me',
      settings: { theme: 'auto', lang: null },
      users: users, projects: projects, tasks: tasks,
      memberships: memberships, stories: stories, fieldValues: fieldValues,
      notifications: notifications, taskTemplates: [],
      /* UX#12 — พอร์ตโฟลิโอตัวอย่างสำหรับมุมมองผู้บริหาร */
      portfolios: [{ id: 'pf_bd_q', name: L('BD ไตรมาสนี้'), icon: '📊', color: '#4573d2', description: L('ตัวอย่างพอร์ตโฟลิโอ รวมโปรเจกต์ของทีม BD ไว้ดูสถานะในที่เดียว'),
        owner: 'u_me', projectIds: ['p_launch', 'p_content', 'p_ops'], status: null, statusLog: [], createdBy: 'u_me', createdAt: today() }]
    };
  }

  /* ---------- migration ---------- */

  /* ไฟล์กลางเป็น JSON ก้อนเดียวที่ทุกเครื่องโหลด ค่าชนิดผิดจุดเดียว (แก้มือ เขียนไม่ครบ นำเข้าจากที่อื่น)
   * เคยทำให้ migrate พัง แล้วทุกคนในทีมเปิดแอปไม่ได้จนกว่าจะมีคนแก้ไฟล์ — ทำรูปให้ถูกก่อนแตะข้อมูล
   * ช่องที่ต้องเป็นรายการแต่ไม่ใช่ = รายการว่าง · สมาชิกที่ไม่ใช่วัตถุ = ทิ้ง · ค่าที่ถูกอยู่แล้วไม่แตะ */
  function objList(v, key) {
    if (!Array.isArray(v)) return [];
    return v.every(function (x) { return plainObj(x) && (!key || x[key]); }) ? v
      : v.filter(function (x) { return plainObj(x) && (!key || x[key]); });
  }
  function fixList(o, k, key) { if (o[k] !== undefined && o[k] !== null) o[k] = objList(o[k], key); }
  function fixMap(o, k) { if (o[k] !== undefined && o[k] !== null && !plainObj(o[k])) o[k] = null; }
  function fixShapes(d) {
    ['projects', 'tasks', 'users'].forEach(function (c) { d[c] = objList(d[c], 'id'); });
    ['memberships', 'stories', 'fieldValues', 'notifications', 'taskTemplates', 'audit', 'projectMembers', 'portfolios',
      'trash', 'removedUsers', 'fieldLib', 'goals', 'teams', 'pages', 'reports', 'projectTemplates', 'autoRuns', 'permAlerts'
    ].forEach(function (c) { fixList(d, c); });
    fixMap(d, 'deletedIds');
    fixMap(d, 'personal');
    d.users.forEach(function (u) { fixMap(u, 'prefs'); fixMap(u, 'away'); });
    d.projects.forEach(function (p) {
      ['sections', 'fields', 'types', 'forms', 'taskTemplates', 'pages'].forEach(function (k) { fixList(p, k, 'id'); });
      ['savedViews', 'automations', 'autoRuns', 'statusLog', 'messages', 'resources', 'accessRequests', 'dash', 'teams']
        .forEach(function (k) { fixList(p, k); });
      ['status', 'depShift', 'colWidths', 'baseline', 'statusLayout', 'roles'].forEach(function (k) { fixMap(p, k); });
      (p.savedViews || []).forEach(function (v) { fixMap(v, 'view'); });
      (p.automations || []).forEach(function (a) { fixList(a, 'paths'); fixList(a, 'els'); });
    });
    d.tasks.forEach(function (t) {
      ['attachments', 'time'].forEach(function (k) { fixList(t, k); });
      fixMap(t, 'recur');
    });
    (d.portfolios || []).forEach(function (f) {
      fixList(f, 'statusLog');
      if (f.projectIds && !Array.isArray(f.projectIds)) f.projectIds = [];
    });
    (d.trash || []).forEach(function (x) { fixMap(x, 'data'); });
  }

  function migrate(d) {
    if (!d || !d.projects || !d.tasks) return seed();
    if (!d.version || d.version < 2) {
      d.settings = d.settings || { theme: 'auto', lang: null };
      d.notifications = d.notifications || [];
      d.taskTemplates = d.taskTemplates || [];
      d.projects.forEach(function (p) {
        if (!('status' in p)) p.status = null;
        p.savedViews = p.savedViews || [];
        p.colWidths = p.colWidths || {};
      });
      d.tasks.forEach(function (t) {
        if (!t.type) t.type = 'task';
        if (!('approval' in t)) t.approval = null;
        if (!('startOn' in t)) t.startOn = null;
        if (!('dueTime' in t)) t.dueTime = null;
        t.likes = t.likes || [];
        t.dependsOn = t.dependsOn || [];
        t.attachments = t.attachments || [];
        t.followers = t.followers || [];
        if (!('recur' in t)) t.recur = null;
      });
      d.version = 2;
    }
    /* ตรวจข้อมูล — ไฟล์ที่แก้ด้วยมือ นำเข้า หรือได้จากการรวมสองรุ่น อาจขาดช่องที่โค้ดถือว่ามีเสมอ
     * (เดิม version >= 2 แต่ไม่มี settings ทำให้ migrate พังทั้งแอป และ task.tags ไม่เคยถูกเติม) */
    if (!d.settings || typeof d.settings !== 'object' || Array.isArray(d.settings)) d.settings = { theme: 'auto', lang: null };
    if (!Array.isArray(d.projects)) d.projects = [];
    if (!Array.isArray(d.tasks)) d.tasks = [];
    ['users', 'memberships', 'stories', 'fieldValues', 'notifications', 'taskTemplates'].forEach(function (k) {
      if (!Array.isArray(d[k])) d[k] = [];
    });
    fixShapes(d);
    d.projects.forEach(function (p) {
      if (!Array.isArray(p.sections)) p.sections = [];
      if (!Array.isArray(p.fields)) p.fields = [];
      if (!Array.isArray(p.savedViews)) p.savedViews = [];
    });
    d.tasks.forEach(function (t) {
      ['tags', 'followers', 'likes', 'dependsOn', 'attachments', 'time'].forEach(function (k) {
        if (!Array.isArray(t[k])) t[k] = [];
      });
    });
    if (!('lang' in d.settings)) d.settings.lang = null;
    d.projects.forEach(function (p) { p.colWidths = p.colWidths || {}; });
    if (d.version < 4) {
      d.projects.forEach(function (p) {
        (p.fields || []).forEach(function (f) { f.options = normalizeOptions(f.options); });
      });
    }
    /* เดิม dependsOn เก็บแค่ id ตอนนี้เก็บชนิดความสัมพันธ์มาด้วย
     *
     * ทำทุกครั้งโดยไม่ดูเลขรุ่น เพราะไฟล์ที่คนส่งมาให้กู้คืนอาจมีเลขรุ่นใหม่
     * แต่ข้อมูลข้างในเก่า ถ้าข้ามขั้นนี้ ลำดับก่อนหลังจะเป็นสตริงเปล่าที่อ่าน .id ไม่ได้
     * แล้วทั้งระบบจะมองว่างานไม่มีลำดับเลย โดยไม่มีข้อความเตือนอะไร */
    d.tasks.forEach(function (t) { t.dependsOn = normalizeDeps(t.dependsOn); });
    /* v5 — บทบาทและเวลาเข้าใช้ล่าสุด สำหรับหน้าผู้ดูแล
     * ผู้ใช้ตัวอย่างจากข้อมูลตั้งต้นจะไม่มี lastSeenAt เลย
     * จึงใช้ฟิลด์นี้แยกคนที่ล็อกอินจริงออกจากคนสมมติได้ */
    d.users.forEach(function (u) {
      if (!u.role) u.role = 'member';
      if (!('lastSeenAt' in u)) u.lastSeenAt = null;
    });
    d.audit = d.audit || [];
    d.projectMembers = d.projectMembers || [];
    d.portfolios = d.portfolios || [];
    d.portfolios.forEach(function (f) {
      f.projectIds = f.projectIds || [];
      if (!('status' in f)) f.status = null;
      f.statusLog = f.statusLog || [];
    });
    d.projects.forEach(function (p) {
      if (!p.visibility) p.visibility = 'org';   // ของเดิมทุกโปรเจกต์เปิดให้ทุกคน
      if (!('locked' in p)) p.locked = false;
      if (!('baseline' in p)) p.baseline = null; // แผนเดิมของ Gantt ยังไม่เคยตั้ง
      if (!('owner' in p)) p.owner = null;
      if (!('dueOn' in p)) p.dueOn = null;
      if (!p.depShift) p.depShift = { mode: 'consume', scope: 'downstream' };
      if (!p.workDays) p.workDays = 'all';
      if (!('views' in p)) p.views = null;   // null = เปิดครบทุกมุมมอง
      if (!('startOn' in p)) p.startOn = null;   // Sprint 1C — วันเริ่มโปรเจกต์ (ไม่ต้องเพิ่มเลขรุ่น เติมทุกครั้งที่โหลด)
      p.statusLog = p.statusLog || [];
      /* Sprint 1C — มีสถานะ (ป้ายบนหัวขึ้น "ตามแผน") แต่ไม่มีประวัติเลย
       * หน้าภาพรวมกับวิดเจ็ตหน้าแรกอ่านจากประวัติ จึงบอกว่า "ยังไม่เคยรายงาน" ขัดกับป้ายบนหัว
       * ผู้บริหารเห็นสองที่พูดไม่ตรงกันแล้วเลิกเชื่อตัวเลขทั้งหน้า
       * เติมรายการแรกของประวัติจากสถานะที่ตั้งไว้ รหัสคงที่ สองเครื่องโหลดพร้อมกันจะได้ไม่ซ้ำกัน */
      if (p.status && p.status.state && !p.statusLog.length) {
        p.statusLog.push({ id: 'ps_mig_' + p.id, state: p.status.state, title: p.status.title || '',
          text: p.status.text || '', by: p.status.by || null, at: p.status.at || null });
      }
      p.messages = p.messages || [];         // ประกาศของโปรเจกต์ ไม่ผูกกับงานชิ้นไหน
      (p.savedViews || []).forEach(function (v) { v.view = fillView(v.view); });
    });
    d.users.forEach(function (u) {
      if (!('active' in u)) u.active = true;      // ปิดใช้งานได้โดยไม่ต้องลบทิ้ง
      if (!('authBy' in u)) u.authBy = null;      // microsoft | password | null (ยังไม่เคยเข้า)
      if (!('title' in u)) u.title = '';          // ตำแหน่งงาน คนกรอกเอง ไม่ได้ดึงจาก Graph
      if (!('dept' in u)) u.dept = '';
      if (!('about' in u)) u.about = '';
      if (!('pronouns' in u)) u.pronouns = '';    // คำสรรพนามที่เจ้าตัวอยากให้ใช้
      if (!('photo' in u)) u.photo = null;        // data URI ย่อแล้ว ดูหมายเหตุที่ setPhoto
      if (!('away' in u)) u.away = null;          // { until, note } ตอนไม่อยู่
      u.prefs = u.prefs || {};
    });
    /* ธีมกับภาษาเคยเก็บรวมไว้ที่ db.settings ซึ่งเป็นของทั้งฐานข้อมูล
     * พอเข้าโหมดทีม คนหนึ่งเปลี่ยนเป็นธีมมืดแล้วทุกคนมืดตาม
     * ย้ายมาเป็นของแต่ละคน แล้วยกค่าเดิมมาให้คนที่ใช้อยู่ตอนนี้ */
    if (d.settings && (d.settings.theme || d.settings.lang)) {
      var meNow = d.users.filter(function (u) { return u.id === d.currentUserId; })[0];
      if (meNow) {
        if (d.settings.theme && !meNow.prefs.theme) meNow.prefs.theme = d.settings.theme;
        if (d.settings.lang && !meNow.prefs.lang) meNow.prefs.lang = d.settings.lang;
      }
    }
    /* v7 — ความเห็นตอบกลับเป็นเธรด แก้ไข ลบ และปักหมุดได้
     *   parentId  ความเห็นแม่ (ตอบได้ชั้นเดียว)   editedAt  เวลาแก้ล่าสุด
     *   pinned    ปักไว้บนสุดของแท็บความเห็น      deleted   ลบแล้วแต่ยังมีคนตอบอยู่ใต้มัน
     * ใส่ค่าเริ่มต้นให้ความเห็นเก่าทุกอัน โค้ดหน้าจอจะได้ไม่ต้องเดาว่าช่องไหนมีหรือไม่มี */
    (d.stories || []).forEach(function (s) {
      if (s.type !== 'comment') return;
      if (!('parentId' in s)) s.parentId = null;
      if (!('editedAt' in s)) s.editedAt = null;
      if (!('pinned' in s)) s.pinned = false;
      if (!('deleted' in s)) s.deleted = false;
    });
    /* v8 — เวลาเริ่ม การทำซ้ำแบบใหม่ รูปแบบฟิลด์ตัวเลข และถังขยะ
     *   startTime  เวลาเริ่มคู่กับวันเริ่ม (HH:MM)       recur.days  วันในสัปดาห์ที่ทำซ้ำ (0 = อาทิตย์)
     *   field.format  { kind, currency, unit, decimals } ของฟิลด์ตัวเลข  null = ตัวเลขธรรมดา
     *   trash  ของที่ถูกลบ เก็บไว้กู้คืนได้ 30 วัน */
    d.tasks.forEach(function (t) {
      if (!('startTime' in t)) t.startTime = null;
      if (t.recur) {
        if (!t.recur.freq) t.recur = null;
        else {
          t.recur.interval = Math.max(1, parseInt(t.recur.interval, 10) || 1);
          t.recur.days = Array.isArray(t.recur.days) ? t.recur.days : [];
        }
      }
    });
    d.projects.forEach(function (p) {
      (p.fields || []).forEach(function (f) {
        if (f.type === 'number' && !('format' in f)) f.format = null;
      });
    });
    d.trash = purgeOldTrash(d.trash || []);
    /* v9 — งานของฉันแบบมีเซกชัน กล่องแจ้งเตือนแบบบุ๊กมาร์ก หน้าแรกที่จัดเองได้
     *   task.assignedAt / assignedBy   ได้รับมอบหมายเมื่อไร โดยใคร (งานเก่า = null ถือว่าเห็นแล้ว)
     *   notification.bookmarked / actorId
     *   personal[userId]  ของส่วนตัวแต่ละคน เก็บในข้อมูลกลางเพื่อให้ตามไปทุกเครื่อง
     *                     เก็บแต่รหัส ไม่คัดลอกตัวงาน ดู personalOf() */
    d.tasks.forEach(function (t) {
      if (!('assignedAt' in t)) t.assignedAt = null;
      if (!('assignedBy' in t)) t.assignedBy = null;
    });
    (d.notifications || []).forEach(function (n) {
      if (!('bookmarked' in n)) n.bookmarked = false;
      if (!('actorId' in n)) n.actorId = null;
    });
    d.personal = (d.personal && typeof d.personal === 'object' && !Array.isArray(d.personal))
      ? d.personal : {};
    /* v10 — มุมมองของโปรเจกต์ (ชิ้นงาน 2b)
     *   task.coverId        ไฟล์แนบรูปที่ตั้งเป็นรูปปกของการ์ดบอร์ด
     *   project.defaultTab  แท็บมุมมองที่บันทึกไว้ซึ่งเปิดเป็นค่าเริ่มต้น (null = project.defaultView)
     *   savedViews[]        { id, name, icon, kind, view } — kind ใหม่ (เดิมไม่รู้ว่าบันทึกจากมุมมองไหน
     *                       เดาจากค่าของ Gantt ที่ต่างจากค่าเริ่มต้น) และ view เก็บเฉพาะคีย์ที่ต่างจากค่าเริ่มต้น
     *                       ตัวกรองสี่ช่องแบบเดิมกลายเป็นเงื่อนไขของตัวสร้างตัวกรอง (fillView)
     *   personal.pv[pid]    มุมมองที่ทำงานอยู่ของแต่ละคน   personal.cal  ตั้งค่าปฏิทินรวม */
    d.tasks.forEach(function (t) {
      if (!('coverId' in t)) t.coverId = null;
      if (t.coverId && !(t.attachments || []).some(function (a) { return a.id === t.coverId; })) t.coverId = null;
    });
    d.projects.forEach(function (p) {
      if (!('defaultTab' in p)) p.defaultTab = null;
      p.savedViews = (p.savedViews || []).filter(function (v) { return v && v.id; }).map(function (v) {
        var full = fillView(v.view || {});
        if (SV_KINDS.indexOf(v.kind) < 0) {
          v.kind = (full.gZoom !== 'month' || full.gColorBy !== 'theme' || full.gShowBaseline ||
            full.gSubtasks === 'expanded') ? 'gantt' : 'list';
        }
        if (!v.name) v.name = 'มุมมอง';
        if (!v.icon) v.icon = '📊';
        v.view = viewDiff(full);
        return v;
      });
      if (p.defaultTab && /^v_/.test(p.defaultTab) && !p.savedViews.some(function (v) { return v.id === p.defaultTab; })) p.defaultTab = null;
    });
    /* v11 — ค้นหา ฟิลด์ และงานดูแลโปรเจกต์ (ชิ้นงาน 2c)
     *   fieldLib[]           ฟิลด์ขององค์กร { id, name, type, options, format, desc, notify }
     *                        โปรเจกต์ที่ใช้เก็บสำเนาในชื่อเดิม (id เดียวกัน) พร้อม lib: true
     *                        แก้ที่คลังแล้วสำเนาทุกโปรเจกต์เปลี่ยนตาม ค่าที่กรอกเป็นค่าเดียวกันทุกโปรเจกต์
     *   field.desc / notify  คำอธิบายฟิลด์ และแจ้งผู้ติดตามเมื่อค่าเปลี่ยน (ฟิลด์ตัวเลือก)
     *   field (type id)      prefix + next เลขถัดไปของโปรเจกต์นั้น ค่าในงานเป็นตัวเลขล้วน
     *   project.roles        { userId: 'บทบาทที่พิมพ์เอง' }
     *   project.accessRequests [{ userId, taskId, at }] คำขอเข้าโปรเจกต์ปิดที่ยังไม่ได้ตอบ
     *   personal.searches    การค้นหาที่บันทึกไว้ของแต่ละคน */
    d.fieldLib = Array.isArray(d.fieldLib) ? d.fieldLib.filter(function (f) { return f && f.id; }) : [];
    d.fieldLib.forEach(function (f) { normalizeFieldDef(f); delete f.lib; });
    d.projects.forEach(function (p) {
      (p.fields || []).forEach(function (f) { normalizeFieldDef(f); });
      if (!p.roles || typeof p.roles !== 'object' || Array.isArray(p.roles)) p.roles = {};
      p.accessRequests = Array.isArray(p.accessRequests) ? p.accessRequests : [];
    });
    /* v12 — อัตโนมัติ (ชิ้นงาน 3a) แทนกฎแบบเดิม
     *   project.automations [{ id, name, on, chain, by, at, trigger: { type, … },
     *                         paths: [{ conds: [{f, op, v}], acts: [{ type, … }] }], els: [acts] | null }]
     *   project.autoRuns    ประวัติการรัน 200 ครั้งล่าสุด [{ at, a, an, t, tn, s, n, e, ep, by }]
     *   personal.auto / autoRuns  อัตโนมัติของงานของฉัน (ย้ายเซกชันของตัวเอง)
     *   autoFired           { คีย์: วันที่ } กันอัตโนมัติตามเวลารันซ้ำ (รหัสอัตโนมัติ + งาน + วัน) เก็บ 60 วัน
     * กฎเดิม { whenSection, setCompleted, setAssignee, setPriority, addTag } กลายเป็น
     * อัตโนมัติ "ย้ายเข้าคอลัมน์" หนึ่งเส้นทางที่ไม่มีเงื่อนไข แล้วลบ p.rules ทิ้ง */
    d.projects.forEach(function (p) {
      p.automations = Array.isArray(p.automations) ? p.automations.filter(function (a) { return a && a.id; }) : [];
      (p.rules || []).forEach(function (r) {
        if (!r || !r.whenSection) return;
        var acts = [];
        if (r.setCompleted) acts.push({ type: 'complete', v: true });
        if (r.setAssignee) acts.push({ type: 'assign', mode: 'user', user: r.setAssignee });
        if (r.setPriority) acts.push({ type: 'priority', v: r.setPriority });
        if (r.addTag) acts.push({ type: 'tag', tag: r.addTag });
        if (!acts.length) return;
        p.automations.push({ id: r.id ? 'au_' + String(r.id).replace(/^r_/, '') : uid('au'), name: '', on: true,
          chain: false, by: null, at: null, trigger: { type: 'moved', sec: r.whenSection },
          paths: [{ conds: [], acts: acts }], els: null });
      });
      delete p.rules;
      p.automations.forEach(normalizeAuto);
      p.autoRuns = Array.isArray(p.autoRuns) ? p.autoRuns.slice(-AUTO_RUNS_MAX) : [];
    });
    d.autoFired = pruneFired(d.autoFired);
    /* v13 — ฟอร์ม ชนิดงานกำหนดเอง เทมเพลตโปรเจกต์ เทมเพลตงานรายโปรเจกต์ รายงานสถานะแบบบล็อก (ชิ้นงาน 3b)
     *   project.forms[]        { id, name, desc, on, items: [{ id, kind, label, help, req, opts, map, cond }],
     *                            sec, titleQ, assignee, copy, follow, confirm, again, n, last, by, at }
     *   project.types[]        { id, name, icon, base, statuses: [{ id, name, color, done }] }  defaultType
     *   task.ctype / cstatus   ชนิดงานกำหนดเองและสถานะ (type ยังเป็นชนิดพื้นฐาน)
     *   project.taskTemplates[] / db.taskTemplates[]  { id, name, by, at, t: { name, notes, type, ctype, prio,
     *                            assignee, followers, tags, fields, due, start, subs } } — แบบเดิม (payload) แปลงที่นี่
     *   db.projectTemplates[]  { id, name, desc, icon, color, by, at, editors, users, org, skipWeekends, data }
     *   project.statusLayout   บล็อกและไฮไลต์ที่ใช้ครั้งล่าสุด  statusRemind / remindKey / remindTask เตือนวันศุกร์
     *   statusLog[].title / blocks / hl   db.statusTemplates[] */
    d.tasks.forEach(function (t) {
      if (!('ctype' in t)) t.ctype = null;
      if (!('cstatus' in t)) t.cstatus = null;
    });
    d.taskTemplates = (Array.isArray(d.taskTemplates) ? d.taskTemplates : []).map(upgradeTaskTemplate).filter(Boolean);
    d.projectTemplates = Array.isArray(d.projectTemplates) ? d.projectTemplates.filter(function (x) { return x && x.id && x.data; }) : [];
    d.projectTemplates.forEach(function (x) {
      x.editors = Array.isArray(x.editors) ? x.editors : (x.by ? [x.by] : []);
      x.users = Array.isArray(x.users) ? x.users : [];
      x.org = x.org !== false;
      x.skipWeekends = !!x.skipWeekends;
    });
    d.statusTemplates = Array.isArray(d.statusTemplates) ? d.statusTemplates.filter(function (x) { return x && x.id; }) : [];
    d.projects.forEach(function (p) {
      p.forms = Array.isArray(p.forms) ? p.forms.filter(function (f) { return f && f.id; }) : [];
      p.forms.forEach(normalizeForm);
      p.types = Array.isArray(p.types) ? p.types.filter(function (x) { return x && x.id; }) : [];
      p.types.forEach(normalizeType);
      if (typeof p.defaultType !== 'string') p.defaultType = '';
      p.taskTemplates = (Array.isArray(p.taskTemplates) ? p.taskTemplates : []).map(upgradeTaskTemplate).filter(Boolean);
      if (!('statusLayout' in p)) p.statusLayout = null;
      p.statusRemind = !!p.statusRemind;
      if (!('remindKey' in p)) p.remindKey = null;
      if (!('remindTask' in p)) p.remindTask = null;
    });
    migrate3c(d);
    migrate4a(d);
    migrate4b(d);
    /* Sprint 1B (SCHEMA 18) — ถังขยะมีชนิด comment เพิ่ม และคำขอสิทธิ์เข้าโปรเจกต์ไม่ผูกกับงานแล้ว
     * ({ userId, at, note } — คำขอแบบเก่าที่มี taskId ยังใช้ได้เหมือนเดิม) */
    d.trash = (d.trash || []).filter(function (x) {
      return !!x && (x.kind !== 'comment' || !!(x.data && x.data.story && x.data.taskId));
    });
    d.projects.forEach(function (p) {
      p.accessRequests = (Array.isArray(p.accessRequests) ? p.accessRequests : []).filter(function (r) { return r && r.userId; });
      p.accessRequests.forEach(function (r) { if (!('note' in r)) r.note = null; });
    });
    migrate2b(d);
    prunePersonal(d);
    /* Sprint 2C (SCHEMA 19) — ผู้บริหารถาม/ตอบใต้รายงานสถานะได้ เก็บคำตอบติดไว้กับรายงานนั้นเลย
     * (replies: [{ id, by, at, body }]) ไม่แยกเป็นตารางใหม่ ข้อมูลกลางเป็นก้อนเดียวจึงต้องเล็ก
     * รายงานเก่าไม่มี snap/chg (ตัวเลข ณ ตอนรายงานและที่เปลี่ยนจากรอบก่อน) ปล่อยว่างไว้ หน้าจอบอกได้แค่สถานะที่เปลี่ยน */
    var fixReplies = function (host) {
      (host.statusLog || []).forEach(function (e) {
        if (!e) return;
        e.replies = Array.isArray(e.replies) ? e.replies.filter(function (r) { return r && r.id && r.by; }) : [];
      });
    };
    d.projects.forEach(fixReplies);
    (d.portfolios || []).forEach(fixReplies);
    /* Sprint 1C ตั้งกำหนดส่งรอบแรกให้ตอนตั้งทำซ้ำ (firstRecurDate) แต่งานทำซ้ำจากข้อมูลเก่าที่ไม่มีกำหนดส่ง
     * ยังไม่โผล่ในปฏิทินจนกว่าจะมีคนไปแก้ — ให้วันครบกำหนดรอบแรกตอนโหลด เฉพาะงานที่ยังไม่เสร็จ (ทำครั้งเดียว มีวันแล้วไม่แตะอีก) */
    d.tasks.forEach(function (t) {
      if (t && t.recur && t.recur.freq && !t.dueOn && !t.completed) {
        try { t.dueOn = firstRecurDate(t.recur, t.startOn); } catch (e) { /* รูปแบบทำซ้ำเพี้ยน ปล่อยไว้เหมือนเดิม */ }
      }
    });
    /* ตรวจความปลอดภัย L4 — ไฟล์ที่ไม่มีผู้ดูแลเลย เดิมยกคนแรก/คนในเครื่องเป็นผู้ดูแลเงียบ ๆ (รวมไฟล์กลางที่ทุกเครื่องรับ)
     * โหมดทีม (มีตัวตนจากบัญชี): ไม่ยกที่นี่ — adoptIdentity กู้ให้คนที่ล็อกอิน พร้อมบันทึกและการแจ้งเตือนสิทธิ์
     * โหมดเครื่องเดียว: ยกเหมือนเดิม (ข้อมูลตัวอย่าง/ไฟล์ในเครื่อง) แต่ถ้ามีผู้ใช้จริงในไฟล์ ลงบันทึก + การแจ้งเตือนไว้ */
    if (!d.users.some(function (u) { return u.role === 'admin'; }) && !(identity || isTeamMode())) {
      var firstUser = d.users.filter(function (u) { return u.id === d.currentUserId; })[0] || d.users[0];
      if (firstUser) {
        firstUser.role = 'admin';
        if (d.users.some(function (u) { return u.lastSeenAt || u.authBy; })) recordAdminRecovery(d, firstUser, 'migrate');
      }
    }
    /* QA-D — ไฟล์เก่าที่มาจาก seed() ยังไม่มีธง sample: จับจากรหัสตัวอย่าง และต้องไม่เคยล็อกอินจริง
     * (คนที่ล็อกอินแล้วไม่ถูกธงเด็ดขาด) ไม่เพิ่ม SCHEMA ธงเป็นช่องไม่บังคับ */
    var SEED_USERS = ['u_me', 'u_nan', 'u_ploy', 'u_tor'], SEED_PROJECTS = ['p_launch', 'p_content', 'p_ops'];
    d.users.forEach(function (u) {
      if (u && SEED_USERS.indexOf(u.id) >= 0 && !u.lastSeenAt && !u.authBy) u.sample = true;
    });
    d.projects.forEach(function (p) {
      if (p && SEED_PROJECTS.indexOf(p.id) >= 0) p.sample = true;
    });
    capLogs(d);                       // ข้อ 11 — เพดานการแจ้งเตือนและประวัติอัตโนมัติ
    fixColors(d);                     // ตรวจเทคนิค S3 — สีจากไฟล์ที่ถูกแก้ด้วยมือ
    repairIntegrity(d);               // ตรวจรอบ 2 D12 — รหัสซ้ำ อ้างอิงเสีย วงวน คนที่ถูกลบ
    d.version = SCHEMA;
    return d;
  }

  /* ---------- ข้อ 11 — เพดานของที่โตไม่หยุด ----------
   * วัดได้ว่าการแจ้งเตือนกินพื้นที่ ~20% ของไฟล์กลาง และไม่เคยถูกลบเลย ประวัติอัตโนมัติของงานก็สะสมไม่จำกัด
   * ทุกเครื่องใช้กติกาเดียวกันตอนโหลด (migrate) ผลจึงตรงกัน ไม่ทำให้รวมข้อมูลวนไปมา
   *   การแจ้งเตือน: ต่อคนเก็บ 500 รายการล่าสุด (ที่ติดบุ๊กมาร์กเก็บเพิ่มได้อีก 100) อ่าน/เก็บเข้าคลังแล้วเกิน 90 วันลบ
   *   ประวัติอัตโนมัติ (stories ชนิด log): ต่องานเก็บ 200 บรรทัดล่าสุด ความเห็นไม่ถูกแตะ */
  var NOTIF_KEEP = 500, NOTIF_KEEP_BOOKMARK = 100, NOTIF_OLD_DAYS = 90, LOG_KEEP_PER_TASK = 200;

  function notifTime(n) { var t = Date.parse(n && n.createdAt); return isNaN(t) ? 0 : t; }

  /** ตัดการแจ้งเตือนของคนหนึ่ง (หรือทุกคนถ้าไม่ระบุ) ให้อยู่ในเพดาน คืนจำนวนที่ตัด */
  function capNotifsFor(d, userId) {
    if (!d || !Array.isArray(d.notifications)) return 0;
    var by = {}, old = Date.now() - NOTIF_OLD_DAYS * 86400000, cut = 0;
    d.notifications.forEach(function (n) {
      if (!n || (userId && n.userId !== userId)) return;
      (by[n.userId] = by[n.userId] || []).push(n);
    });
    var drop = new Set();
    Object.keys(by).forEach(function (u) {
      var list = by[u];
      list.forEach(function (n) { if ((n.read || n.archived) && !n.bookmarked && notifTime(n) && notifTime(n) < old) drop.add(n); });
      var live = list.filter(function (n) { return !drop.has(n); });
      if (live.length <= NOTIF_KEEP) return;
      live.sort(function (a, b) { return notifTime(b) - notifTime(a); });
      var marks = 0;
      live.slice(NOTIF_KEEP).forEach(function (n) {
        if (n.bookmarked && marks < NOTIF_KEEP_BOOKMARK) { marks++; return; }
        drop.add(n);
      });
    });
    if (!drop.size) return 0;
    d.notifications = d.notifications.filter(function (n) { if (drop.has(n)) { cut++; return false; } return true; });
    return cut;
  }

  function capLogs(d) {
    var cut = capNotifsFor(d, null);
    if (Array.isArray(d.stories)) {
      var per = {};
      d.stories.forEach(function (s) { if (s && s.type === 'log') per[s.taskId] = (per[s.taskId] || 0) + 1; });
      var over = Object.keys(per).filter(function (k) { return per[k] > LOG_KEEP_PER_TASK; });
      if (over.length) {
        var skip = {};
        over.forEach(function (k) { skip[k] = per[k] - LOG_KEEP_PER_TASK; });   // ลบบรรทัดเก่าสุด (อยู่ต้นอาร์เรย์)
        d.stories = d.stories.filter(function (s) {
          if (!s || s.type !== 'log' || !skip[s.taskId]) return true;
          skip[s.taskId]--;
          cut++;
          return false;
        });
      }
    }
    return cut;
  }

  /* ---------- persistence adapter ---------- */

  var db = null;

  var storage = (function () {
    try {
      var probe = '__orbit_probe__';
      global.localStorage.setItem(probe, '1');
      global.localStorage.removeItem(probe);
      return {
        kind: 'local',
        get: function () { return global.localStorage.getItem(KEY); },
        set: function (v) { global.localStorage.setItem(KEY, v); }
      };
    } catch (e) {
      var mem = null;
      return {
        kind: 'memory',
        get: function () { return mem; },
        set: function (v) { mem = v; }
      };
    }
  })();

  function readLegacy() {
    if (storage.kind !== 'local') return null;
    for (var i = 0; i < LEGACY_KEYS.length; i++) {
      try {
        var v = global.localStorage.getItem(LEGACY_KEYS[i]);
        if (v) return v;
      } catch (e) { /* อ่านไม่ได้ก็ข้าม */ }
    }
    return null;
  }

  function hydrate() {
    try {
      var raw = storage.get() || readLegacy();
      if (raw) return migrate(JSON.parse(raw));
    } catch (e) {
      console.warn('อ่านข้อมูลเดิมไม่สำเร็จ ใช้ข้อมูลตั้งต้นแทน', e);
    }
    return migrate(seed());   // ให้ข้อมูลตั้งต้นผ่านตัวเติมค่าเริ่มต้นชุดเดียวกับข้อมูลเก่า
  }

  /* โหมดทีม: main จะเสียบฟังก์ชันส่งขึ้นส่วนกลางไว้ตรงนี้
   * localStorage ยังเขียนอยู่เสมอ ใช้เป็นสำเนากันเน็ตหลุด */
  var remoteSave = null;
  var suppressRemote = false;

  function setRemoteSave(fn) {
    remoteSave = fn;
    if (fn && !shadow) buildShadow();      // D4 — เริ่มจับว่ารายการไหนเปลี่ยน (ประทับ _m / ป้ายลบ)
    if (!fn) shadow = null;
  }

  /* D4 — งานเบื้องหลังส่วนตัว (เปิดดูแล้ว มุมมองที่จำไว้ เตือนที่ยิงแล้ว ปลุกรายการเลื่อนเตือน …)
   * เดิมทุกครั้งที่เกิดก็ส่งไฟล์ทั้งก้อนขึ้นไปทันที ทำให้ชนกันบ่อย (412) ทั้งที่ไม่มีใครแก้งานจริง
   * ตอนนี้บันทึกลงเครื่องทันที แต่บอกตัวซิงก์ว่าเป็นงานเบื้องหลัง ให้รวบไปส่งพร้อมการแก้จริงครั้งถัดไป
   * หรือส่งเองเมื่อค้างนาน ไฟล์กลางที่เข้ามาระหว่างนั้นจะถูกรวม ไม่ทับของเบื้องหลังทิ้ง */
  var bgDepth = 0;
  function bgWrap(fn) {
    return function () {
      bgDepth++;
      try { return fn.apply(this, arguments); } finally { bgDepth--; }
    };
  }

  /* ---------- ตัวตนของคนที่ใช้เครื่องนี้ (D1) ----------
   * เดิม currentUserId อยู่ในไฟล์กลาง ดึงไฟล์ลงมาทีไรแอปก็กลายเป็น "คนที่บันทึกล่าสุด"
   * ตอนนี้ตัวตนมาจากบัญชีที่ล็อกอิน (adoptIdentity / setIdentity) เก็บในหน่วยความจำของเครื่องนี้
   * db.currentUserId ยังอยู่ในหน่วยความจำให้หน้าจอใช้ แต่ไม่ถูกส่งขึ้น (snapshotJSON ตัดออก) และไม่ถูกรับจากไฟล์กลาง
   * โหมดเครื่องเดียว (ไม่มีบัญชี) ใช้ "ฉัน" ของเครื่องตามเดิม และสลับผู้ใช้ทดสอบได้ */
  var identity = null;

  function setIdentity(id) {
    identity = id || null;
    if (db && identity) db.currentUserId = identity;
  }

  /** คนที่ควรเป็น "ฉัน" หลังเปลี่ยนข้อมูลทั้งก้อน — บัญชีที่ล็อกอินก่อนเสมอ ไม่งั้นคนเดิมของเครื่อง */
  function chooseMe(d, prev, incoming) {
    if (identity) return identity;
    var has = function (id) { return !!id && (d.users || []).some(function (u) { return u.id === id; }); };
    if (has(prev)) return prev;
    if (has(incoming)) return incoming;
    return (d.users && d.users[0]) ? d.users[0].id : null;
  }

  /** ตัดช่องที่เป็นของเครื่องนี้ออกจากเอกสาร (ไม่แก้ก้อนต้นฉบับ) */
  function stripLocal(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    var o = {};
    Object.keys(obj).forEach(function (k) { if (k !== 'currentUserId') o[k] = obj[k]; });
    return o;
  }

  /** แทนข้อมูลทั้งก้อนด้วยของจากส่วนกลาง โดยไม่ส่งกลับขึ้นไปอีก */
  function replaceDb(obj) {
    autoQueue.length = 0;
    /* ตรวจเทคนิค D1 — ตัวตนเป็นของเครื่องนี้ ไม่ใช่ของไฟล์กลาง
     * ตัด currentUserId ก่อน migrate ด้วย (migrate ตั้งผู้ดูแลจาก currentUserId ถ้าไฟล์ไม่มีผู้ดูแล
     * ถ้าไม่ตัด เครื่องที่รับจะยกคนที่ส่งล่าสุดเป็นผู้ดูแล) */
    var me0 = db && db.currentUserId;
    var incoming = obj && obj.currentUserId;
    var next = migrate(stripLocal(obj));     // พังตรงนี้ได้ (ไฟล์เสีย) ต้องยังไม่แตะ db และธงข้างล่าง ไม่งั้นงานหลังจากนั้นไม่ถูกส่งขึ้นอีกเลย
    suppressRemote = true;
    db = next;
    db.currentUserId = chooseMe(db, me0, incoming);
    dropIndex();
    commit();
    suppressRemote = false;
    buildShadow();          // D4 — รุ่นที่รับมาคือจุดเริ่มเทียบใหม่
    /* ตรวจเทคนิค D3 — จุดย้อนกลับเป็นสำเนาทั้งก้อนของก่อนรับข้อมูลชุดนี้
     * กดย้อนกลับหลังจากนี้จะลบงานของเพื่อนที่เพิ่งเข้ามาทิ้งแล้วส่งทับขึ้นไป จึงล้างประวัติทิ้ง และบอกผู้ใช้ */
    dropUndoHistory();
    // บอกชั้นหน้าจอให้วาดใหม่ ไม่งั้นจอค้างอยู่ที่ข้อมูลชุดเก่า
    try { window.dispatchEvent(new CustomEvent('orbit:replaced')); } catch (e) {}
  }

  function dropUndoHistory() {
    var had = undoStack.length + redoStack.length;
    undoStack.length = 0;
    redoStack.length = 0;
    lastUndo = null;
    lastPieces = null;
    if (!had) return 0;
    try { global.dispatchEvent(new CustomEvent('orbit:undo-dropped', { detail: { n: had } })); } catch (e) { /* เบราว์เซอร์เก่า */ }
    setTimeout(function () {
      if (global.Orbit && global.Orbit.toast) global.Orbit.toast(L('รับงานล่าสุดจากเพื่อนร่วมทีมแล้ว ประวัติย้อนกลับก่อนหน้านี้ถูกล้าง'));
    }, 0);
    return had;
  }

  /** ข้อมูลรูปที่ส่งขึ้นส่วนกลาง — ไม่มีตัวตนของเครื่องนี้ติดไป (D1) */
  function snapshotJSON() { return JSON.stringify(stripLocal(db)); }

  /* ====================== D4 — รวมข้อมูลแบบสามทาง (three-way merge) ======================
   *
   * ไฟล์กลางเป็นเอกสารก้อนเดียว เมื่อสองคนแก้พร้อมกัน (412 หรือไฟล์ใหม่มาถึงตอนเรามีของค้างส่ง)
   * แอปรวม base (รุ่นที่ซิงก์ล่าสุด) + mine (ของในเครื่อง) + theirs (ไฟล์กลางล่าสุด) เองในระดับรายการ
   *   - อาร์เรย์ของรายการที่มีรหัส (tasks, projects, sections, users, stories, notifications, pages …) รวมตามรหัส
   *     ฝั่งไหนแก้ฝั่งเดียว เอาฝั่งนั้น · แก้ทั้งสองฝั่ง รวมทีละช่อง · ช่องเดียวกันชนกัน เอาฝั่งที่แก้ใหม่กว่า (_m)
   *     เพิ่มใหม่ เอาทั้งคู่ · ลบ เคารพการลบ ยกเว้นอีกฝั่งแก้รายการนั้นหลังเวลาที่ลบ (deletedIds)
   *   - อ็อบเจกต์ (settings, personal, autoFired …) รวมทีละคีย์ · รายการค่าธรรมดา (followers, tags) รวมแบบเซต
   *
   * ไม่ต้องแก้ทุกฟังก์ชันที่เขียนข้อมูล: ตอน commit ในโหมดทีม เทียบแต่ละรายการกับสำเนาเงา (shadow)
   * รายการที่เปลี่ยนได้ _m = เวลาตอนนี้ รายการที่หายไปได้ป้ายหลุมศพ deletedIds['ชุด/รหัส'] = เวลา
   * ทั้งสองช่องไม่บังคับ ข้อมูลเก่าที่ไม่มี = ถือว่าเก่ากว่า (ไม่ต้องเพิ่ม SCHEMA) */
  var TOMB_DAYS = 60, TOMB_MAX = 5000;
  var NO_TOMB = { audit: true, permAlerts: true };       // ตัดตามเพดานเป็นเรื่องปกติ ไม่ต้องจำว่าลบ (H3 — รวมแบบเพิ่มอย่างเดียว)
  var shadow = null;                   // { ชุด: { รหัส: JSON } } ของ commit ล่าสุด
  var lastEditAt = 0;                  // เวลาที่ผู้ใช้เครื่องนี้แก้ล่าสุด (ใช้ตัดสินเมื่อรายการไม่มี _m)

  function plainObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }

  /** รหัสของรายการในอาร์เรย์ — ไม่มีรหัส = null (รวมแบบเซต) */
  function entKey(e) {
    if (!plainObj(e)) return null;
    if (e.id != null && e.id !== '') return String(e.id);
    if (e.taskId && e.fieldId) return 'fv:' + e.taskId + '|' + e.fieldId;            // fieldValues
    if (e.projectId && e.userId && !e.taskId) return 'pm:' + e.projectId + '|' + e.userId;   // projectMembers
    return null;
  }
  function keyedArr(a) {
    if (!Array.isArray(a)) return false;
    for (var i = 0; i < a.length; i++) if (entKey(a[i]) == null) return false;
    return true;
  }
  function deq(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    var aa = Array.isArray(a);
    if (aa !== Array.isArray(b)) return false;
    if (aa) {
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) if (!deq(a[i], b[i])) return false;
      return true;
    }
    var ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (var j = 0; j < ka.length; j++) {
      if (!Object.prototype.hasOwnProperty.call(b, ka[j]) || !deq(a[ka[j]], b[ka[j]])) return false;
    }
    return true;
  }

  function trackedColls(d) {
    return Object.keys(d).filter(function (k) { return Array.isArray(d[k]); });
  }
  function buildShadow() {
    shadow = {};
    if (!db) return;
    trackedColls(db).forEach(function (c) {
      var m = shadow[c] = {};
      db[c].forEach(function (e) { var k = entKey(e); if (k != null) m[k] = JSON.stringify(e); });
    });
  }
  function pruneTombs(t) {
    var cut = Date.now() - TOMB_DAYS * 86400000;
    var keys = Object.keys(t).filter(function (k) {
      if (typeof t[k] !== 'number' || t[k] < cut) { delete t[k]; return false; }
      return true;
    });
    if (keys.length > TOMB_MAX) {
      keys.sort(function (a, b) { return t[a] - t[b]; });
      keys.slice(0, keys.length - TOMB_MAX).forEach(function (k) { delete t[k]; });
    }
    return t;
  }
  /** ประทับ _m ให้รายการที่เปลี่ยน และป้ายหลุมศพให้รายการที่หายไป ตั้งแต่ commit ก่อน */
  function stampChanges() {
    if (!shadow) { buildShadow(); return; }
    var now = Date.now();
    if (!plainObj(db.deletedIds)) db.deletedIds = {};
    var tomb = db.deletedIds;
    var colls = trackedColls(db);
    Object.keys(shadow).forEach(function (c) { if (colls.indexOf(c) < 0) colls.push(c); });
    colls.forEach(function (c) {
      var old = shadow[c] || {}, next = {};
      (Array.isArray(db[c]) ? db[c] : []).forEach(function (e) {
        var k = entKey(e);
        if (k == null) return;
        var s = JSON.stringify(e);
        if (old[k] !== s) {
          e._m = now;
          s = JSON.stringify(e);
          if (tomb[c + '/' + k]) delete tomb[c + '/' + k];      // กลับมาแล้ว (เช่นย้อนกลับการลบ)
        }
        next[k] = s;
      });
      if (!NO_TOMB[c]) Object.keys(old).forEach(function (k) { if (!(k in next)) tomb[c + '/' + k] = now; });
      shadow[c] = next;
    });
    pruneTombs(tomb);
  }

  /**
   * รวมสามทาง คืน { doc, conflicts: [path] } ไม่แตะเอกสารที่ส่งเข้ามา
   * base = null ได้ (ไม่รู้รุ่นตั้งต้น) — กลายเป็นรวมสองทาง ใช้ _m กับ deletedIds ตัดสิน
   * opts.mineAt / theirsAt — เวลาของทั้งเอกสาร ใช้เมื่อรายการไม่มี _m
   */
  function merge3(base, mine, theirs, opts) {
    opts = opts || {};
    base = base ? clone(base) : null;
    mine = clone(mine);
    theirs = clone(theirs);
    var conflicts = [];
    var tombM = plainObj(mine.deletedIds) ? mine.deletedIds : {};
    var tombT = plainObj(theirs.deletedIds) ? theirs.deletedIds : {};
    var root = { mT: opts.mineAt || 0, tT: opts.theirsAt || 0 };
    function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
    function ctxFor(m, t, ctx) {
      return {
        mT: plainObj(m) && typeof m._m === 'number' ? m._m : ctx.mT,
        tT: plainObj(t) && typeof t._m === 'number' ? t._m : ctx.tT
      };
    }
    function pick(m, t, ctx, path) {
      conflicts.push(path);
      return ctx.tT > ctx.mT ? t : m;
    }
    function val(b, m, t, ctx, path) {
      if (deq(m, t)) return m;
      if (b !== undefined) {
        if (deq(b, m)) return t;
        if (deq(b, t)) return m;
      }
      if (Array.isArray(m) && Array.isArray(t)) {
        var bb = Array.isArray(b) ? b : null;
        if (keyedArr(m) && keyedArr(t) && (m.length || t.length)) return byId(bb && keyedArr(bb) ? bb : null, m, t, ctx, path, null);
        return asSet(bb, m, t);
      }
      if (plainObj(m) && plainObj(t)) return obj(plainObj(b) ? b : null, m, t, ctx, path);
      return pick(m, t, ctx, path);
    }
    function obj(b, m, t, ctx, path) {
      var o = {}, c = ctxFor(m, t, ctx);
      var keys = Object.keys(m);
      Object.keys(t).forEach(function (k) { if (!has(m, k)) keys.push(k); });
      keys.forEach(function (k) {
        var inM = has(m, k), inT = has(t, k), inB = has(b, k);
        if (inM && inT) {
          if (k === '_m') { o[k] = Math.max(+m[k] || 0, +t[k] || 0); return; }
          o[k] = val(inB ? b[k] : undefined, m[k], t[k], c, path + '.' + k);
        } else if (inM) {
          if (inB && deq(b[k], m[k])) return;          // อีกฝั่งลบคีย์นี้ และเราไม่ได้แก้
          o[k] = m[k];
        } else {
          if (inB && deq(b[k], t[k])) return;
          o[k] = t[k];
        }
      });
      return o;
    }
    function asSet(b, m, t) {
      var key = function (x) { return x && typeof x === 'object' ? 'j' + JSON.stringify(x) : typeof x + ':' + String(x); };
      var B = null, M = {}, T = {}, out = [], seen = {};
      if (b) { B = {}; b.forEach(function (x) { B[key(x)] = true; }); }
      m.forEach(function (x) { M[key(x)] = true; });
      t.forEach(function (x) { T[key(x)] = true; });
      m.forEach(function (x) {
        var k = key(x);
        if (seen[k]) return;
        if (T[k] || !B || !B[k]) { out.push(x); seen[k] = true; }   // ทั้งคู่มี หรือเราเพิ่มเอง
      });
      t.forEach(function (x) {
        var k = key(x);
        if (seen[k] || M[k]) return;
        if (!B || !B[k]) { out.push(x); seen[k] = true; }            // อีกฝั่งเพิ่ม
      });
      return out;
    }
    function byId(b, m, t, ctx, path, coll) {
      var idx = function (a) { var o = {}; a.forEach(function (e) { o[entKey(e)] = e; }); return o; };
      var B = b ? idx(b) : null, M = idx(m), T = idx(t);
      var tm = coll ? tombM : {}, tt = coll ? tombT : {};
      var mk = m.map(entKey), tk = t.map(entKey);
      /* ลำดับ: ถ้าเราไม่ได้จัดลำดับใหม่ ใช้ลำดับของอีกฝั่ง (เขาอาจจัดใหม่) แล้วต่อท้ายด้วยของที่เราเพิ่ม */
      var reordered = true;
      if (B) {
        var bk = b.map(entKey).filter(function (k) { return k in M; });
        var mk2 = mk.filter(function (k) { return k in B; });
        reordered = bk.join('\u0001') !== mk2.join('\u0001');
      }
      var first = (B && !reordered) ? tk : mk, second = first === tk ? mk : tk;
      var keys = [], seen = {};
      first.concat(second).forEach(function (k) { if (!seen[k]) { seen[k] = true; keys.push(k); } });
      var out = [];
      keys.forEach(function (k) {
        var inM = k in M, inT = k in T, inB = !!B && (k in B);
        var tkey = coll ? coll + '/' + k : null;
        if (inM && inT) {
          out.push(val(inB ? B[k] : undefined, M[k], T[k], ctxFor(M[k], T[k], ctx), path + '[' + k + ']'));
          return;
        }
        var e = inM ? M[k] : T[k];
        var mineSide = inM;
        var otherTomb = mineSide ? (tkey && tt[tkey]) : (tkey && tm[tkey]);
        var myTime = plainObj(e) && typeof e._m === 'number' ? e._m : (mineSide ? ctx.mT : ctx.tT);
        if (inB) {
          /* อีกฝั่งลบไปแล้ว — ถ้าฝั่งนี้ไม่ได้แก้ เคารพการลบ ถ้าแก้หลังเวลาที่ลบ เก็บไว้ */
          if (deq(B[k], e)) return;
          var delAt = otherTomb || (mineSide ? ctx.tT : ctx.mT);
          if (myTime > delAt) { out.push(e); conflicts.push(path + '[' + k + '] kept-after-delete'); }
          else conflicts.push(path + '[' + k + '] delete-wins');
          return;
        }
        /* เพิ่มใหม่ฝั่งเดียว (หรือไม่รู้รุ่นตั้งต้น) — ทิ้งเฉพาะเมื่ออีกฝั่งมีป้ายลบที่ใหม่กว่า */
        if (otherTomb && otherTomb >= (plainObj(e) && typeof e._m === 'number' ? e._m : 0)) return;
        out.push(e);
      });
      return out;
    }

    var out = {};
    var keys = Object.keys(mine);
    Object.keys(theirs).forEach(function (k) { if (!has(mine, k)) keys.push(k); });
    keys.forEach(function (k) {
      if (k === 'currentUserId') return;
      if (k === 'deletedIds') return;
      var inM = has(mine, k), inT = has(theirs, k);
      if (!inT) { out[k] = mine[k]; return; }
      if (!inM) { out[k] = theirs[k]; return; }
      var b = base && has(base, k) ? base[k] : undefined;
      var m = mine[k], t = theirs[k];
      if (Array.isArray(m) && Array.isArray(t) && keyedArr(m) && keyedArr(t)) {
        if (deq(m, t)) { out[k] = m; return; }
        if (b !== undefined && deq(b, m)) { out[k] = t; return; }
        if (b !== undefined && deq(b, t)) { out[k] = m; return; }
        out[k] = byId(Array.isArray(b) && keyedArr(b) ? b : null, m, t, root, k, k);
        return;
      }
      out[k] = val(b, m, t, root, k);
    });
    /* H3 — บันทึกผู้ดูแลและการแจ้งเตือนสิทธิ์รวมแบบเพิ่มอย่างเดียว: อีกฝั่งลบทิ้งไม่ทำให้หาย (ตัดได้แค่ตามเพดาน) */
    if (Array.isArray(mine.audit) || Array.isArray(theirs.audit)) out.audit = auditUnion(mine.audit, theirs.audit);
    if (Array.isArray(mine.permAlerts) || Array.isArray(theirs.permAlerts)) out.permAlerts = alertUnion(mine.permAlerts, theirs.permAlerts);
    /* ป้ายลบ: รวมทั้งสองฝั่ง (เวลาล่าสุด) แล้วเอาป้ายของรายการที่ยังอยู่ออก */
    var tomb = {};
    [tombM, tombT].forEach(function (src) {
      Object.keys(src).forEach(function (k) { if (typeof src[k] === 'number') tomb[k] = Math.max(tomb[k] || 0, src[k]); });
    });
    Object.keys(tomb).forEach(function (k) {
      var i = k.indexOf('/'), c = k.slice(0, i), id = k.slice(i + 1);
      if (Array.isArray(out[c]) && out[c].some(function (e) { return entKey(e) === id; })) delete tomb[k];
    });
    out.deletedIds = pruneTombs(tomb);
    return { doc: out, conflicts: conflicts };
  }

  /* ====================== H3 — การเปลี่ยนสิทธิ์ที่มากับไฟล์กลาง ======================
   * ไฟล์กลางเป็นเอกสารก้อนเดียวที่ทุกคนที่มีสิทธิ์เขียนบน SharePoint แก้ได้ทั้งก้อน เครื่องหนึ่งจึงส่งการเปลี่ยนบทบาท
   * เพิ่มคนที่ถูกลบกลับมาเป็นผู้ดูแล ใส่ตัวเองในสมาชิกโปรเจกต์ หรือลบบันทึกผู้ดูแลทิ้งขึ้นไปได้ โดยไม่ผ่านด่านในแอปเลย
   * ฝั่งเครื่องกันไม่ได้ (Phase 5 ต้องมีเซิร์ฟเวอร์) ทำได้คือ "จับได้ และให้ผู้ดูแลย้อนกลับ":
   *   ทุกครั้งที่รับไฟล์กลาง เทียบกับรุ่นตั้งต้น (base) หาการเปลี่ยนที่เกี่ยวกับสิทธิ์ (บทบาท/ปิดบัญชี/คนใหม่/คนที่ถูกลบกลับมา
   *   สมาชิกโปรเจกต์ เจ้าของ/ล็อก/ความเป็นส่วนตัว/ทีมที่แชร์ บทบาทในทีม) ที่ไม่มีบันทึกผู้ดูแล (ใหม่ ไม่ใช่ของเก่า)
   *   จากคนที่เป็นผู้ดูแลที่ใช้งานอยู่ (หรือผู้ดูแลโปรเจกต์/ทีมสำหรับการเปลี่ยนระดับโปรเจกต์/ทีม) ในรุ่นตั้งต้นรองรับ
   *   → จดเป็น "การแจ้งเตือนสิทธิ์" ใน db.permAlerts (ช่องไม่บังคับ อยู่ในไฟล์กลาง ผู้ดูแลเครื่องไหนก็เห็น เพดาน 200)
   *   บันทึกผู้ดูแล (audit) รวมแบบเพิ่มอย่างเดียว: ไฟล์ที่ลบบันทึกทิ้งไม่ทำให้บันทึกในเครื่องอื่นหาย
   * ข้อจำกัด: บันทึกปลอม (ใส่ actorId เป็นผู้ดูแล) ยังหลอกตัวตรวจได้ — ต้องรอเซิร์ฟเวอร์ลงนามบันทึก */
  var PERM_ALERT_MAX = 200;

  function hashStr(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }
  function atMs(x) { var t = Date.parse(x); return isNaN(t) ? 0 : t; }

  /** บันทึกผู้ดูแลแบบเพิ่มอย่างเดียว — รวมตามรหัส (ฝั่งแรกชนะเมื่อรหัสซ้ำ) เรียงตามเวลา ตัดเหลือ AUDIT_MAX ล่าสุด */
  function auditUnion(a, b) {
    var seen = {}, out = [];
    [a || [], b || []].forEach(function (arr) {
      (Array.isArray(arr) ? arr : []).forEach(function (e) {
        if (!e || e.id == null || seen[e.id]) return;
        seen[e.id] = true;
        out.push(e);
      });
    });
    out = out.map(function (e, i) { return { e: e, i: i, t: atMs(e.at) }; })
      .sort(function (x, y) { return x.t - y.t || x.i - y.i; })
      .map(function (x) { return x.e; });
    return out.length > AUDIT_MAX ? out.slice(-AUDIT_MAX) : out;
  }
  /** การแจ้งเตือนสิทธิ์ — รวมตามรหัส ตัวที่ตัดสินแล้ว (ย้อนกลับ/รับทราบ) ชนะตัวที่ยังเปิด เพดาน: ที่ยังเปิดเก็บหมด ที่ตัดสินแล้วเก็บล่าสุด */
  function alertUnion(a, b) {
    var by = {}, order = [];
    [a || [], b || []].forEach(function (arr) {
      (Array.isArray(arr) ? arr : []).forEach(function (e) {
        if (!e || !e.id) return;
        var cur = by[e.id];
        if (!cur) { by[e.id] = e; order.push(e.id); return; }
        var curDone = cur.status && cur.status !== 'open', eDone = e.status && e.status !== 'open';
        if ((eDone && !curDone) || (eDone && curDone && atMs(e.resolvedAt) > atMs(cur.resolvedAt))) by[e.id] = e;
      });
    });
    var out = order.map(function (k) { return by[k]; });
    if (out.length > PERM_ALERT_MAX) {
      var open = out.filter(function (e) { return e.status === 'open'; });
      var done = out.filter(function (e) { return e.status !== 'open'; })
        .sort(function (x, y) { return atMs(x.at) - atMs(y.at); });
      done = done.slice(Math.max(0, done.length - Math.max(0, PERM_ALERT_MAX - open.length)));
      var keep = {};
      open.concat(done).forEach(function (e) { keep[e.id] = true; });
      out = out.filter(function (e) { return keep[e.id]; });
    }
    return out;
  }

  /** H2 รอบสอง — ไฟล์รุ่นนี้หน้าตาเหมือน "กู้คืนทั้งก้อน" ไหม: เนื้อหาของรายการหลัก (คน โปรเจกต์ งาน สมาชิกโปรเจกต์ ทีม)
   *  อย่างน้อยครึ่งหนึ่งต่างจากรุ่นตั้งต้น (เทียบโดยไม่นับ _m — ปั๊ม _m ทุกรายการไม่ทำให้ผ่าน ต้องแก้เนื้อหาจริงซึ่งทุกคนเห็น) */
  function wholeDocChanged(base, remote) {
    var COLLS = ['users', 'projects', 'tasks', 'projectMembers', 'teams'];
    var key = function (c, e) { return c === 'projectMembers' ? e.projectId + '|' + e.userId : e.id; };
    var strip = function (e) { var o = {}; Object.keys(e).forEach(function (k) { if (k !== '_m') o[k] = e[k]; }); return JSON.stringify(o); };
    var total = 0, diff = 0;
    COLLS.forEach(function (c) {
      var r = {};
      (Array.isArray(remote[c]) ? remote[c] : []).forEach(function (e) { if (e) r[key(c, e)] = strip(e); });
      (Array.isArray(base[c]) ? base[c] : []).forEach(function (e) {
        if (!e) return;
        total++;
        var k = key(c, e);
        if (!(k in r) || r[k] !== strip(e)) diff++;
      });
    });
    return total > 0 && diff * 2 >= total;
  }

  function permIndex(d) {
    var o = { users: {}, removed: {}, pm: {}, projects: {}, teams: {}, audit: {} };
    (d.users || []).forEach(function (u) { if (u && u.id) o.users[u.id] = u; });
    (d.removedUsers || []).forEach(function (r) { if (r && r.id && r.kind === 'removed') o.removed[r.id] = r; });
    (d.projectMembers || []).forEach(function (m) { if (m && m.projectId && m.userId) o.pm[m.projectId + '|' + m.userId] = m; });
    (d.projects || []).forEach(function (p) { if (p && p.id) o.projects[p.id] = p; });
    (d.teams || []).forEach(function (t) { if (t && t.id) o.teams[t.id] = t; });
    (d.audit || []).forEach(function (a) { if (a && a.id) o.audit[a.id] = a; });
    return o;
  }

  /**
   * หา "การเปลี่ยนสิทธิ์ที่ไม่มีบันทึกผู้ดูแลรองรับ" จาก base → remote (ไม่แตะ db)
   * @returns [alert] — { id, at, kind, ref, name, from, to, status:'open', by }
   */
  function detectPermChanges(base, remote, opts) {
    opts = opts || {};
    if (!base || !remote || !Array.isArray(base.users) || !Array.isArray(remote.users)) return [];
    var B = permIndex(base), R = permIndex(remote);
    var fresh = (remote.audit || []).filter(function (a) { return a && a.id && !B.audit[a.id]; });
    var nowIso = new Date().toISOString(), out = [];

    function bUser(id) { var u = B.users[id]; return u && u.active !== false ? u : null; }
    function bAdmin(id) { var u = bUser(id); return !!u && u.role === 'admin'; }
    function bStruct(id) { var u = bUser(id); return !!u && (u.role === 'admin' || u.role === 'member' || !u.role); }
    /* ผู้ดูแลโปรเจกต์ในรุ่นตั้งต้น — ตรงกับ computeAccess: เป็นสมาชิกระดับผู้ดูแล หรืออยู่ในทีมที่ได้รับแชร์ระดับผู้ดูแล
     * (ต้องมี 'structure' — บุคคลภายนอก/ผู้ชมไม่นับ) */
    function bProjAdmin(pid, id) {
      if (bAdmin(id)) return true;
      if (!bStruct(id)) return false;
      var m = B.pm[pid + '|' + id];
      if (m && m.access === 'admin') return true;
      var p = B.projects[pid];
      return !!p && (p.teams || []).some(function (s) {
        var t = s && s.access === 'admin' && B.teams[s.id];
        return !!t && (t.members || []).some(function (tm) { return tm && tm.u === id; });
      });
    }
    function bOwner(pid, id) { var p = B.projects[pid]; return !!p && p.owner === id && bStruct(id); }
    function bTeamAdmin(tid, id) {
      if (bAdmin(id)) return true;
      var t = B.teams[tid];
      return !!bUser(id) && !!t && (t.members || []).some(function (m) { return m && m.u === id && m.role === 'admin'; });
    }
    /* ตรวจความปลอดภัย H2 รอบสอง — บันทึกที่ "รองรับ" การเปลี่ยนสิทธิ์ต้อง
     *   (1) ใหม่ในไฟล์รุ่นนี้ (ไม่อยู่ในรุ่นตั้งต้น — fresh)  (2) คนทำมีสิทธิ์นั้นในรุ่นตั้งต้น (เช่นผู้ดูแลที่ใช้งานอยู่)
     *   (3) การกระทำ/ref/ค่าในบันทึกตรงกับสิ่งที่เปลี่ยนจริง (user.role → บทบาทเดียวกัน, enable/disable ทิศเดียวกัน, lock/unlock …)
     *   (4) SharePoint บอกว่าคนบันทึกไฟล์รุ่นนี้ (opts.by) คือคนที่ได้สิทธิ์เพิ่มเอง แต่บันทึกอ้างว่าคนอื่นทำ = ไม่เชื่อ (selfGrant)
     * ยกระดับความยากเท่านั้น แก้ให้หายขาดฝั่งเครื่องไม่ได้: actorId/ref ในบันทึกเป็นข้อความที่ใครแก้ไฟล์กลางได้ก็เขียนเองได้
     * (ปลอมเป็นผู้ดูแลได้ถ้ารู้รหัส) การบังคับสิทธิ์จริงต้องอยู่ฝั่งเซิร์ฟเวอร์/SharePoint — ดู SETUP-M365.md "ความปลอดภัย" */
    var saver = null;
    if (opts.by) {
      var byL = String(opts.by).toLowerCase().trim();
      var hits = Object.keys(B.users).map(function (k) { return B.users[k]; }).filter(function (u) {
        return String(u.email || '').toLowerCase().trim() === byL || String(u.name || '').toLowerCase().trim() === byL;
      });
      if (hits.length === 1) saver = hits[0];
    }
    function selfGrant(target, a) { return !!saver && saver.id === target && a.actorId !== saver.id; }

    /** มีบันทึกใหม่ที่ตรงการกระทำ + ตรงสิ่งที่ถูกกระทำ (ref หรือชื่อสำหรับบันทึกรุ่นเก่า) + คนทำมีสิทธิ์ในรุ่นตั้งต้นไหม
     *  match(a) (ไม่บังคับ) = ค่าในบันทึกตรงกับการเปลี่ยนจริงไหม */
    function backed(actions, refs, names, who, match) {
      return fresh.some(function (a) {
        if (actions.indexOf(a.action) < 0) return false;
        var hit = a.ref ? refs.indexOf(a.ref) >= 0 : (a.target != null && names.indexOf(a.target) >= 0);
        return hit && who(a.actorId, a) && (!match || match(a));
      });
    }
    function add(kind, ref, name, from, to, stamp) {
      out.push({
        id: 'pa_' + hashStr([kind, ref, JSON.stringify(from === undefined ? null : from), JSON.stringify(to === undefined ? null : to), stamp || ''].join('|')),
        at: nowIso, kind: kind, ref: ref, name: name || ref, from: from === undefined ? null : from, to: to === undefined ? null : to,
        status: 'open', by: opts.by || null
      });
    }
    var hasRealAdmin = Object.keys(B.users).some(function (k) { var u = B.users[k]; return u.role === 'admin' && u.lastSeenAt && u.active !== false; });
    /* กู้คืนทั้งก้อนโดยผู้ดูแล (นำเข้า/สำรองอัตโนมัติ) = ตั้งใจแทนทุกอย่าง ไม่แจ้งรายการย่อย (บันทึกที่หายยังถูกคืนด้วยการรวมแบบเพิ่มอย่างเดียว)
     * H2 รอบสอง — เดิมบันทึก system.import ปลอม (actorId = ผู้ดูแล) แถวเดียวทำให้ไม่แจ้งอะไรเลย ตอนนี้ยอมทั้งก้อนเฉพาะเมื่อ
     * ไฟล์เปลี่ยนแบบการกู้คืนจริง (เนื้อหาของรายการส่วนใหญ่ต่างจากรุ่นตั้งต้น ไม่นับ _m) และคนบันทึกไฟล์ (ถ้ารู้) เป็นผู้ดูแล
     * ไม่เข้าเงื่อนไข = บันทึกกู้คืนรองรับได้เฉพาะการ "ลด" สิทธิ์ (impOk) การเพิ่มสิทธิ์ยังต้องมีบันทึกของมันเอง */
    var importRow = fresh.filter(function (a) { return (a.action === 'system.import' || a.action === 'system.restore') && bAdmin(a.actorId); })[0];
    if (importRow && (!saver || bAdmin(saver.id)) && wholeDocChanged(base, remote)) return [];
    var impOk = !!importRow;
    /* D11 — คนที่เพิ่มไว้ล่วงหน้าล็อกอินครั้งแรก รหัสเปลี่ยน (user.merge 'เก่า → ใหม่' โดยเจ้าตัว) สิทธิ์ทุกที่ย้ายตามรหัส ไม่ใช่การยกสิทธิ์ */
    var rekey = {};
    fresh.forEach(function (a) {
      if (a.action !== 'user.merge' || !a.ref || a.actorId !== a.ref) return;
      var old = String(a.detail || '').split(' → ')[0];
      if (old && B.users[old] && !R.users[old]) rekey[a.ref] = old;
    });

    /* ---- ผู้ใช้ ---- */
    Object.keys(R.users).forEach(function (id) {
      var r = R.users[id], b = B.users[id], nm = [r.name, b && b.name];
      var role = r.role || 'member';
      if (!b) {
        if (r.sample) return;
        var rem = B.removed[id];
        if (rem) {
          var t0 = atMs(rem.at);
          var ok = fresh.some(function (a) {
            return (a.action === 'user.add' || a.action === 'perm.revert') && bAdmin(a.actorId) && a.actorId !== id &&
              atMs(a.at) >= t0 && (a.ref ? a.ref === id : a.target === r.name) && !selfGrant(id, a);
          });
          if (!ok) add('user.readd', id, r.name, rem, role, r._m);
          return;
        }
        var byAdmin = backed(['user.add', 'perm.revert'], [id], nm, bAdmin, function (a) { return role !== 'admin' || !selfGrant(id, a); });
        var selfLogin = fresh.some(function (a) {
          return (a.action === 'auth.first-login' || a.action === 'auth.login') && a.actorId === id;
        });
        var merged = fresh.filter(function (a) { return a.action === 'user.merge' && a.actorId === id && a.ref === id; })
          .map(function (a) { return B.users[String(a.detail || '').split(' → ')[0]]; })[0];
        var okNew = byAdmin ||
          (merged && (merged.role || 'member') === role) ||
          (selfLogin && (role !== 'admin' || !hasRealAdmin));
        if (!okNew) add('user.new', id, r.name, null, role, r._m);
        return;
      }
      var bRole = b.role || 'member', roleUp = (ROLE_RANK[role] || 0) > (ROLE_RANK[bRole] || 0);
      if (bRole !== role && !(impOk && !roleUp) &&
          !backed(['user.role', 'perm.revert'], [id], nm, bAdmin, function (a) {
            if (roleUp && selfGrant(id, a)) return false;
            /* บันทึก user.role ต้องบอกบทบาทใหม่ตรงกับที่เปลี่ยนจริง (เดิมบันทึก "→ ผู้ชม" รองรับการยกเป็นผู้ดูแลได้) */
            return a.action !== 'user.role' || !!(a.detailParams && a.detailParams.v === role);
          })) add('user.role', id, r.name, bRole, role, r._m);
      var nowOn = r.active !== false;
      if ((b.active !== false) !== nowOn && !(impOk && !nowOn) &&
          !backed(['user.enable', 'user.disable', 'perm.revert'], [id], nm, bAdmin, function (a) {
            if (a.action === 'user.enable') return nowOn && !selfGrant(id, a);
            if (a.action === 'user.disable') return !nowOn;
            return true;
          })) add('user.active', id, r.name, b.active !== false, nowOn, r._m);
    });
    Object.keys(B.users).forEach(function (id) {
      if (R.users[id] || B.users[id].sample) return;
      var b = B.users[id];
      var ok = impOk || backed(['user.remove', 'perm.revert'], [id], [b.name], bAdmin) ||
        fresh.some(function (a) { return a.action === 'user.merge' && String(a.detail || '').indexOf(id + ' → ') === 0; });
      if (!ok) add('user.remove', id, b.name, b, null, b._m);
    });
    Object.keys(B.removed).forEach(function (id) {
      if (R.removed[id] || R.users[id]) return;
      var r = B.removed[id], em = String(r.email || '').toLowerCase();
      var ok = fresh.some(function (a) {
        return (a.action === 'user.add' || a.action === 'perm.revert') && bAdmin(a.actorId) &&
          (a.ref === id || (em && a.detailParams && String(a.detailParams.email || '').toLowerCase() === em));
      });
      if (!ok) add('removed.clear', id, r.name, r, null, r.at);
    });

    /* ---- สมาชิกโปรเจกต์ (โปรเจกต์ที่มีทั้งสองรุ่น — สร้าง/ลบโปรเจกต์ไม่นับ) ---- */
    var pmKeys = {};
    Object.keys(B.pm).concat(Object.keys(R.pm)).forEach(function (k) { pmKeys[k] = true; });
    Object.keys(pmKeys).forEach(function (k) {
      var pid = k.split('|')[0], uid0 = k.slice(pid.length + 1);
      if (!B.projects[pid] || !R.projects[pid]) return;
      var b = B.pm[k], r = R.pm[k];
      if (b && r && b.access === r.access) return;
      if (b && !r && B.users[uid0] && !R.users[uid0]) return;           // ลบคนออกจากองค์กร (ตรวจที่ผู้ใช้แล้ว)
      if (!b && r && rekey[uid0] && B.pm[pid + '|' + rekey[uid0]] && B.pm[pid + '|' + rekey[uid0]].access === r.access) return;
      var pname = [R.projects[pid].name, B.projects[pid].name];
      var who = function (id) { return bProjAdmin(pid, id) || (bOwner(pid, id) && !B.projects[pid].locked); };
      var pmUp = !!r && (!b || (ACCESS_RANK[r.access] || 0) > (ACCESS_RANK[b.access] || 0));
      /* H2 รอบสอง — บันทึกต้องบอกการกระทำ/ระดับเดียวกับที่เปลี่ยนจริง: เพิ่ม/เปลี่ยน = project.member "… → ระดับ" · เอาออก = project.member-remove */
      var pmMatch = function (a) {
        if (a.action === 'project.member') {
          if (!r) return false;
          var d = String(a.detail || ''), at = d.lastIndexOf('→ ');
          if (at < 0) return false;
          var lvl = d.slice(at + 2).trim(), ru = R.users[uid0] || {};
          if (lvl !== r.access && !(lvl === 'edit' && r.access === 'admin' && ru.role === 'guest')) return false;   // บุคคลภายนอก: บันทึกเขียน edit (เพดาน)
          return !(pmUp && selfGrant(uid0, a));
        }
        if (a.action === 'project.member-remove') return !r;
        return true;
      };
      var ok = (impOk && !pmUp) || backed(['project.member', 'project.member-remove', 'perm.revert'], ['pm:' + k], pname, who, pmMatch) ||
        (r && !b && backed(['project.visibility'], [pid], pname, function (id) { return id === uid0 && who(id); })) ||
        backed(['user.handover'], [uid0], [], bAdmin);
      if (ok) return;
      var u = R.users[uid0] || B.users[uid0];
      var nm = (u ? u.name : uid0) + ' · ' + R.projects[pid].name;
      add(!b ? 'pm.add' : !r ? 'pm.remove' : 'pm.change', 'pm:' + k, nm, b ? b.access : null, r ? r.access : null, (r || b)._m);
    });

    /* ---- โปรเจกต์: เจ้าของ ล็อก ความเป็นส่วนตัว ทีมที่แชร์ ---- */
    Object.keys(R.projects).forEach(function (pid) {
      var r = R.projects[pid], b = B.projects[pid];
      if (!b) return;
      var pname = [r.name, b.name];
      var padm = function (id) { return bProjAdmin(pid, id); };
      if ((b.owner || null) !== (r.owner || null) && !(r.owner && rekey[r.owner] === b.owner) &&
          !backed(['project.owner', 'perm.revert'], [pid], pname, function (id) { return padm(id) || bOwner(pid, id); }) &&
          !backed(['user.handover', 'user.remove'], [r.owner, b.owner].filter(Boolean), [], bAdmin)) {
        add('project.owner', pid, r.name, b.owner || null, r.owner || null, r._m);
      }
      if (!!b.locked !== !!r.locked && !(impOk && r.locked) &&
          !backed(['project.lock', 'project.unlock', 'perm.revert'], [pid], pname, bAdmin, function (a) {
            return a.action === 'perm.revert' || (a.action === 'project.lock') === !!r.locked;     // H2 รอบสอง — ทิศเดียวกัน
          })) {
        add('project.locked', pid, r.name, !!b.locked, !!r.locked, r._m);
      }
      var toOrg = (r.visibility || 'org') !== 'private';
      if ((b.visibility || 'org') !== (r.visibility || 'org') && !(impOk && !toOrg) &&
          !backed(['project.visibility', 'perm.revert'], [pid], pname, function (id) { return bAdmin(id) || (padm(id) && !b.locked); }, function (a) {
            if (a.action !== 'project.visibility') return true;
            var d = String(a.detail || '');
            return toOrg ? d === 'เปลี่ยนเป็นเปิดให้ทั้งองค์กร' : /^เปลี่ยนเป็นโปรเจกต์ปิด/.test(d);       // H2 รอบสอง — ทิศเดียวกัน
          })) {
        add('project.visibility', pid, r.name, b.visibility || 'org', r.visibility || 'org', r._m);
      }
      var bt = {}, rt = {};
      (b.teams || []).forEach(function (s) { if (s && s.id) bt[s.id] = s.access; });
      (r.teams || []).forEach(function (s) { if (s && s.id) rt[s.id] = s.access; });
      Object.keys(Object.assign({}, bt, rt)).forEach(function (tid) {
        if ((bt[tid] || null) === (rt[tid] || null) || (tid in bt && tid in rt && bt[tid] === rt[tid])) return;
        if (tid in bt && !(tid in rt) && !R.teams[tid]) return;           // ลบทีมทิ้ง
        var lvl = rt[tid] || bt[tid];
        var tDown = !(tid in rt) || (ACCESS_RANK[rt[tid]] || 0) < (ACCESS_RANK[bt[tid]] || 0);
        var okT = (impOk && tDown) || backed(['project.team', 'perm.revert'], [pid + '|' + tid], pname, function (id) {
          if (bAdmin(id)) return true;
          if (lvl === 'admin' || b.locked) return false;
          return padm(id) || bOwner(pid, id);
        });
        if (!okT) {
          var tm = R.teams[tid] || B.teams[tid];
          add('project.teams', pid + '|' + tid, r.name + ' · ' + (tm ? tm.name : tid), bt[tid] || null, rt[tid] || null, r._m);
        }
      });
    });

    /* ---- สมาชิกทีม/บทบาทในทีม (ทีมที่มีทั้งสองรุ่น) ---- */
    Object.keys(R.teams).forEach(function (tid) {
      var r = R.teams[tid], b = B.teams[tid];
      if (!b) return;
      var bm = {}, rm = {};
      (b.members || []).forEach(function (m) { if (m && m.u) bm[m.u] = m.role || 'member'; });
      (r.members || []).forEach(function (m) { if (m && m.u) rm[m.u] = m.role || 'member'; });
      var tname = [r.name, b.name];
      Object.keys(Object.assign({}, bm, rm)).forEach(function (u) {
        if (bm[u] === rm[u]) return;
        if (u in bm && !(u in rm) && B.users[u] && !R.users[u]) return;   // ลบคนออกจากองค์กร
        if (!(u in bm) && rekey[u] && bm[rekey[u]] === rm[u]) return;      // D11 รหัสเปลี่ยน
        var ref = 'tm:' + tid + '|' + u, ta = function (id) { return bTeamAdmin(tid, id); };
        var noSelf = function (a) { return !selfGrant(u, a); };          // H2 รอบสอง — คนบันทึกไฟล์เพิ่มตัวเองโดยอ้างผู้ดูแลทีม
        var ok;
        if (!(u in bm)) {
          ok = backed(['team.member', 'team.request', 'perm.revert'], [ref], tname, ta, noSelf) ||
            (rm[u] === 'member' && b.privacy === 'public' && backed(['team.join'], [ref], tname, function (id) { return id === u && !!bUser(id); }));
        } else if (!(u in rm)) {
          ok = impOk || backed(['team.member-remove', 'perm.revert'], [ref], tname, function (id) { return id === u || ta(id); });
        } else {
          ok = (impOk && rm[u] !== 'admin') || backed(['team.role', 'team.member', 'perm.revert'], [ref], tname, ta, rm[u] === 'admin' ? noSelf : null);
        }
        if (ok) return;
        var usr = R.users[u] || B.users[u];
        add(!(u in bm) ? 'team.add' : !(u in rm) ? 'team.remove' : 'team.role', ref,
          (usr ? usr.name : u) + ' · ' + r.name, bm[u] || null, rm[u] || null, r._m);
      });
    });

    /* ---- บันทึกผู้ดูแลที่หายไป (ไม่นับที่ถูกตัดตามเพดานตามปกติ) ---- */
    var rAudit = remote.audit || [];
    var oldest = rAudit.length >= AUDIT_MAX ? rAudit.reduce(function (m, a) { return Math.min(m, atMs(a && a.at) || m); }, Infinity) : -Infinity;
    var gone = Object.keys(B.audit).filter(function (k) {
      return !R.audit[k] && atMs(B.audit[k].at) >= oldest;
    });
    if (gone.length) add('audit.delete', 'audit', String(gone.length), gone.length, null, gone.sort().join(','));
    return out;
  }

  /**
   * ก่อนใช้ไฟล์กลางที่รับมา (applyRemote/mergeRemote ใน sync.js): จับการเปลี่ยนสิทธิ์ คืนบันทึกที่ถูกลบ รวมการแจ้งเตือนสิทธิ์
   * remote ต้องผ่าน normalizeDoc แล้ว (ไม่แตะ db) · opts.by = ชื่อคนที่ส่งไฟล์รุ่นนี้ (จาก SharePoint)
   * @returns { doc, alerts: [ใหม่], changed: true ถ้าเอกสารต่างจากที่รับมา (ต้องส่งขึ้นเพื่อคืนบันทึก/จดการแจ้งเตือน) }
   */
  function guardRemote(base, remote, opts) {
    if (!remote || typeof remote !== 'object') return { doc: remote, alerts: [], changed: false };
    opts = opts || {};
    var doc = remote;
    var detected = detectPermChanges(base, doc, opts);
    /* รวมบันทึกผู้ดูแล/การแจ้งเตือนในเครื่องเข้าไฟล์กลาง เฉพาะเมื่อข้อมูลในเครื่องเป็นสำเนาของไฟล์องค์กรนี้
     * (มีรุ่นตั้งต้นจากการซิงก์ มีงานค้างส่ง หรือแคชทีมเป็นของคนที่ล็อกอินอยู่ — sync.js ส่ง opts.localIsOrg มา)
     * ข้อมูลตัวอย่าง/โหมดเครื่องเดียวที่เพิ่งเข้าโหมดทีมครั้งแรก ห้ามรวม ไม่งั้นบันทึกในเครื่องขึ้นไฟล์กลางแล้วลบไม่ได้อีก (เพิ่มอย่างเดียว) */
    var useLocal = !!db && (opts.localIsOrg != null ? !!opts.localIsOrg : !!base);
    var localAudit = useLocal && Array.isArray(db.audit) ? db.audit : null;
    var localAlerts = useLocal ? (db.permAlerts || []) : [];
    var known = {};
    (doc.permAlerts || []).concat(localAlerts).forEach(function (a) { if (a && a.id) known[a.id] = true; });
    var fresh = detected.filter(function (a) { return !known[a.id]; });
    var aBefore = JSON.stringify((doc.audit || []).map(function (a) { return a && a.id; }));
    if (localAudit) doc.audit = auditUnion(doc.audit, localAudit);
    var aAfter = JSON.stringify((doc.audit || []).map(function (a) { return a && a.id; }));
    var pBefore = (doc.permAlerts || []).length;
    var merged = alertUnion(doc.permAlerts, alertUnion(localAlerts, fresh));
    var changed = aBefore !== aAfter || fresh.length > 0 || merged.length !== pBefore;
    if (merged.length || doc.permAlerts) doc.permAlerts = merged;
    if (fresh.length) console.warn('Orbit: พบการเปลี่ยนสิทธิ์ที่ไม่มีบันทึกผู้ดูแลรองรับ', fresh.map(function (a) { return a.kind + ' ' + a.ref; }));
    return { doc: doc, alerts: fresh, changed: changed };
  }

  /** L4 — ยกคนเป็นผู้ดูแลเพราะไฟล์ไม่มีผู้ดูแลเหลือ: ลงบันทึก + การแจ้งเตือนสิทธิ์ (ไม่ทำเงียบ ๆ) — d อาจยังไม่ใช่ db (ตอน migrate) */
  function recordAdminRecovery(d, u, how, fromRole) {
    var now = new Date().toISOString();
    d.audit = Array.isArray(d.audit) ? d.audit : [];
    d.audit.push({ id: uid('a'), at: now, actorId: u.id, action: 'user.admin-recover', target: u.name || u.id,
      detail: 'ไม่มีผู้ดูแลที่ใช้งานอยู่ในข้อมูล — ตั้ง {who} เป็นผู้ดูแลเพื่อกู้ระบบ', detailParams: { who: u.name || u.id }, ref: u.id });
    d.permAlerts = alertUnion(d.permAlerts, [{ id: 'pa_rec_' + hashStr(u.id + '|' + now), at: now, kind: 'admin.recover', ref: u.id,
      name: u.name || u.id, from: fromRole || null, to: 'admin', status: 'open', by: null, how: how }]);
  }

  /** การแจ้งเตือนสิทธิ์ (ผู้ดูแลเท่านั้น) ใหม่สุดก่อน · opts.open = เฉพาะที่ยังไม่ตัดสิน */
  function permAlerts(opts) {
    if (!can('manage')) return [];
    var list = (db.permAlerts || []).slice().reverse();
    if (opts && opts.open) list = list.filter(function (a) { return a.status === 'open'; });
    return list;
  }

  /** ย้อนการเปลี่ยนสิทธิ์ตามการแจ้งเตือน (ผู้ดูแลเท่านั้น) — ทำตรงที่ชั้นข้อมูล ลงบันทึก perm.revert (เครื่องอื่นจะเห็นว่ามีบันทึกรองรับ) */
  function revertPermAlert(id) {
    if (!adminOnly()) return false;
    var a = (db.permAlerts || []).filter(function (x) { return x.id === id; })[0];
    if (!a || a.status !== 'open') return false;
    var ref = String(a.ref || ''), done = true;
    snapshot('ย้อนการเปลี่ยนสิทธิ์');
    var me0 = db.currentUserId;
    var pmParts = function () { var s = ref.slice(3), p = s.split('|')[0]; return { pid: p, uid: s.slice(p.length + 1) }; };
    switch (a.kind) {
      case 'user.role': {
        var u1 = user(ref);
        if (!u1 || !ROLE_CAPS[a.from] || (ref === me0 && a.from !== 'admin')) { done = false; break; }
        u1.role = a.from;
        break;
      }
      case 'user.active': {
        var u2 = user(ref);
        if (!u2 || ref === me0) { done = false; break; }
        u2.active = !!a.from;
        break;
      }
      case 'user.new': case 'user.readd': {
        var u3 = user(ref);
        if (ref === me0) { done = false; break; }
        if (u3) {
          var ids = {}; ids[ref] = true;
          scrubUserRefs(db, ids, me0);
          db.users = db.users.filter(function (x) { return x.id !== ref; });
        }
        if (a.kind === 'user.readd' && a.from && !(db.removedUsers || []).some(function (r) { return r && r.id === ref && r.kind === 'removed'; })) {
          db.removedUsers = (db.removedUsers || []).concat([{ id: ref, kind: 'removed', name: a.from.name || a.name || '', email: a.from.email || '',
            at: new Date().toISOString(), by: me0 }]);
        }
        break;
      }
      case 'user.remove': {
        if (!a.from || !a.from.id || user(a.from.id)) { done = false; break; }
        db.users.push(clone(a.from));
        if (db.removedUsers) db.removedUsers = db.removedUsers.filter(function (r) { return !(r && r.id === a.from.id); });
        break;
      }
      case 'removed.clear': {
        if (!a.from || (db.removedUsers || []).some(function (r) { return r && r.id === ref; })) { done = false; break; }
        db.removedUsers = (db.removedUsers || []).concat([clone(a.from)]);
        break;
      }
      case 'pm.add': case 'pm.change': case 'pm.remove': {
        var pm = pmParts();
        if (!project(pm.pid)) { done = false; break; }
        db.projectMembers = (db.projectMembers || []).filter(function (m) { return !(m.projectId === pm.pid && m.userId === pm.uid); });
        if (a.from && ACCESS_RANK[a.from] && user(pm.uid)) db.projectMembers.push({ projectId: pm.pid, userId: pm.uid, access: a.from });
        break;
      }
      case 'project.owner': case 'project.locked': case 'project.visibility': {
        var p1 = project(ref);
        if (!p1) { done = false; break; }
        if (a.kind === 'project.owner') p1.owner = a.from && user(a.from) ? a.from : null;
        else if (a.kind === 'project.locked') p1.locked = !!a.from;
        else p1.visibility = a.from === 'private' ? 'private' : 'org';
        break;
      }
      case 'project.teams': {
        var pid2 = ref.split('|')[0], tid2 = ref.slice(pid2.length + 1), p2 = project(pid2);
        if (!p2) { done = false; break; }
        p2.teams = (p2.teams || []).filter(function (s) { return s.id !== tid2; });
        if (a.from && ACCESS_RANK[a.from] && team(tid2)) p2.teams.push({ id: tid2, access: a.from });
        break;
      }
      case 'team.add': case 'team.remove': case 'team.role': {
        var s3 = ref.slice(3), tid3 = s3.split('|')[0], u4 = s3.slice(tid3.length + 1), t3 = team(tid3);
        if (!t3) { done = false; break; }
        t3.members = (t3.members || []).filter(function (m) { return m.u !== u4; });
        if (a.from && user(u4)) t3.members.push({ u: u4, role: a.from === 'admin' ? 'admin' : 'member' });
        if (!t3.members.some(function (m) { return m.role === 'admin'; })) t3.members.push({ u: me0, role: 'admin' });
        break;
      }
      default: done = false;          // audit.delete / admin.recover — ไม่มีอะไรให้ย้อน (บันทึกถูกคืนเองแล้ว) ใช้ "รับทราบ"
    }
    if (!done) { undoStack.pop(); return false; }
    a.status = 'reverted';
    a.resolvedBy = me0;
    a.resolvedAt = new Date().toISOString();
    dropIndex();
    audit('perm.revert', a.name, 'ย้อนการเปลี่ยนสิทธิ์ {k}', { k: a.kind }, ref);
    commit();
    return true;
  }

  /** รับทราบโดยไม่ย้อน (ผู้ดูแลเท่านั้น) */
  function dismissPermAlert(id) {
    if (!adminOnly()) return false;
    var a = (db.permAlerts || []).filter(function (x) { return x.id === id; })[0];
    if (!a || a.status !== 'open') return false;
    snapshot('รับทราบการแจ้งเตือนสิทธิ์');
    a.status = 'dismissed';
    a.resolvedBy = db.currentUserId;
    a.resolvedAt = new Date().toISOString();
    audit('perm.dismiss', a.name, 'รับทราบการเปลี่ยนสิทธิ์ {k}', { k: a.kind }, a.ref);
    commit();
    return true;
  }

  /* ---------- ที่เก็บเล็ก ๆ ใน IndexedDB (รุ่นตั้งต้นของการรวม และสำเนาสำรอง) ----------
   * localStorage เต็มง่าย (ข้อมูลหลักก็อยู่ที่นั่นแล้ว) จึงใช้ IndexedDB ถ้ามี ไม่มีก็ใช้หน่วยความจำ */
  var BACKUP_LS = 'orbit.backups';     // สำรองในเครื่องเมื่อไม่มี IndexedDB (ข้อ 10)
  var kv = (function () {
    var opening = null, mem = {};
    function open() {
      if (opening) return opening;
      opening = new Promise(function (res, rej) {
        if (!global.indexedDB) { rej(new Error('no indexedDB')); return; }
        var r;
        try { r = global.indexedDB.open('orbit-sync', 1); } catch (e) { rej(e); return; }
        r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      });
      opening.catch(function () { opening = null; });
      return opening;
    }
    function tx(mode, fn) {
      return open().then(function (d) {
        return new Promise(function (res, rej) {
          var q = fn(d.transaction('kv', mode).objectStore('kv'));
          q.onsuccess = function () { res(q.result); };
          q.onerror = function () { rej(q.error); };
        });
      });
    }
    return {
      available: function () { return !!global.indexedDB; },
      get: function (k) {
        return tx('readonly', function (s) { return s.get(k); }).catch(function () { return mem[k]; });
      },
      set: function (k, v) {
        return tx('readwrite', function (s) { return s.put(v, k); }).catch(function () { mem[k] = v; return false; });
      },
      del: function (k) {
        delete mem[k];
        return tx('readwrite', function (s) { return s.delete(k); }).catch(function () { return false; });
      }
    };
  })();

  /** รวมสามรุ่นของทั้งฐานข้อมูล คืนก้อนใหม่ (ไม่แตะข้อมูลปัจจุบัน) — API เดิมของ #42 ใช้ merge3 ข้างบน
   *  opts.mineAt / theirsAt เวลาของทั้งเอกสาร (ใช้เมื่อรายการไม่มี _m) · ผลการรวมล่าสุดอยู่ที่ lastMergeInfo */
  var lastMergeInfo = null;
  function mergeDocs(base, local, remote, opts) {
    var r = merge3(base, local, remote, opts || { mineAt: lastEditAt });
    lastMergeInfo = { at: Date.now(), conflicts: r.conflicts };
    if (r.conflicts.length) console.info('Orbit: รวมข้อมูลกับส่วนกลาง จุดที่แก้ชนกัน', r.conflicts);
    var out = r.doc;
    out.version = Math.max(local.version || 0, remote.version || 0);
    delete out.currentUserId;              // D1 — ตัวตนเป็นของเครื่อง replaceDb ใส่คืนเอง
    if (base) keepLostText(out, base, local, remote);
    dropTwins(out, remote);
    rescueTasks(out, base, local, remote);
    fixTwinCodes(out, local, remote);          // หลังงานที่ถูกลบกลับมา รหัสของงานนั้นอาจชนกับงานใหม่
    fixDateOrder(out, local, remote);
    lastMergeInfo.repaired = repairRefs(out);
    return out;
  }

  /* ---------- ของที่สองเครื่องสร้างซ้ำกันในรอบซิงก์เดียว ----------
   * task.once (ไม่บังคับ) = กุญแจของงานที่ระบบสร้างให้ (รอบถัดไปของงานทำซ้ำ กฎตามเวลา งานเตือนรายงานสถานะ)
   * สองเครื่องสร้างด้วยกุญแจเดียวกัน = งานเดียวกัน เก็บอันที่อยู่ในไฟล์กลางแล้ว
   * อันที่มีคนแก้ต่อหรือแสดงความเห็นไว้แล้วไม่ตัด (ซ้ำดีกว่างานหาย) */
  function dropTwins(d, theirs) {
    var by = {}, pub = {};
    (theirs.tasks || []).forEach(function (t) { if (t) pub[t.id] = true; });
    d.tasks.forEach(function (t) { if (t.once) (by[t.once] = by[t.once] || []).push(t); });
    var gone = {}, swap = {};
    /* ต่างกันได้แค่สิ่งที่ผูกกับเครื่องที่สร้าง ที่เหลือต่างเมื่อไหร่ = มีคนทำงานต่อในนั้นแล้ว */
    var OWN = { id: 1, parentId: 1, once: 1, createdAt: 1, createdBy: 1, assignedAt: 1, assignedBy: 1, followers: 1, _m: 1 };
    var sig = function (t, g, by) {
      return JSON.stringify([
        Object.keys(t).filter(function (k) {
          return !OWN[k] && t[k] && !(typeof t[k] === 'object' && !Object.keys(t[k]).length);
        }).sort().map(function (k) { return [k, t[k]]; }),
        (t.followers || []).filter(function (u) { return !by[u]; }).sort(),        // คนที่ติ๊กเสร็จเป็นผู้ติดตามเอง
        (d.memberships || []).filter(function (m) { return m && m.taskId === t.id; }).map(function (m) { return m.projectId + '|' + m.sectionId; }).sort(),
        (d.fieldValues || []).filter(function (v) { return v && v.taskId === t.id && !ids[v.fieldId]; })
          .map(function (v) { return v.fieldId + '=' + JSON.stringify(v.value); }).sort(),
        g > 8 ? [] : d.tasks.filter(function (x) { return x.parentId === t.id; }).map(function (x) { return sig(x, g + 1, by); }).sort()]);
    };
    /* มีความเห็นในงานหรืองานย่อย หรือมีงานอื่นรออยู่ */
    var used = function (t) {
      var set = {};
      (function add(id, g) { set[id] = true; if (g < 9) d.tasks.forEach(function (x) { if (x.parentId === id && !set[x.id]) add(x.id, g + 1); }); })(t.id, 0);
      return (d.stories || []).some(function (s) { return s && set[s.taskId] && s.type === 'comment'; }) ||
        d.tasks.some(function (x) { return !set[x.id] && (x.dependsOn || []).some(function (y) { return y && set[y.id]; }); });
    };
    var ids = {};                     // รหัสงานต่างกันได้ (ออกเลขคนละเครื่อง)
    d.projects.forEach(function (p) { (p.fields || []).forEach(function (f) { if (f && f.type === 'id') ids[f.id] = true; }); });
    Object.keys(by).forEach(function (k) {
      if (by[k].length < 2) return;
      var list = by[k].slice().sort(function (a, b) { return (pub[b.id] ? 1 : 0) - (pub[a.id] ? 1 : 0) || (a.id < b.id ? -1 : 1); });
      var keep = list[0];
      list.slice(1).forEach(function (t) {
        var by2 = {};
        by2[t.createdBy] = by2[keep.createdBy] = true;
        if (pub[t.id] || sig(t, 0, by2) !== sig(keep, 0, by2) || used(t)) return;
        gone[t.id] = true;
        swap[t.id] = keep.id;
      });
    });
    if (!Object.keys(gone).length) return;
    for (var grew = true; grew;) {
      grew = false;
      d.tasks.forEach(function (t) { if (t.parentId && gone[t.parentId] && !gone[t.id]) gone[t.id] = grew = true; });
    }
    if (!plainObj(d.deletedIds)) d.deletedIds = {};
    var now = Date.now();
    ['memberships', 'stories', 'fieldValues', 'notifications'].forEach(function (c) {
      d[c] = (d[c] || []).filter(function (r) {
        if (!r || !gone[r.taskId]) return true;
        d.deletedIds[c + '/' + entKey(r)] = now;
        return false;
      });
    });
    d.tasks = d.tasks.filter(function (t) { if (gone[t.id]) { d.deletedIds['tasks/' + t.id] = now; return false; } return true; });
    d.projects.forEach(function (p) { if (swap[p.remindTask]) p.remindTask = swap[p.remindTask]; });
  }

  /** คนหนึ่งเลื่อนวันเริ่ม อีกคนเลื่อนกำหนดส่ง รวมแล้ววันเริ่มเลยกำหนดส่ง — ยึดกำหนดส่ง */
  function fixDateOrder(d, a, b) {
    var bad = d.tasks.filter(function (t) { return t.startOn && t.dueOn && t.startOn > t.dueOn; });
    if (!bad.length) return;
    var old = {};
    [a, b].forEach(function (x) { (x.tasks || []).forEach(function (t) { if (t && t.startOn && t.dueOn && t.startOn > t.dueOn) old[t.id] = true; }); });
    bad.forEach(function (t) { if (!old[t.id]) t.startOn = t.dueOn; });
  }

  /** รหัสงาน (REQ-11) ออกเลขในเครื่องที่สร้างงาน สองคนสร้างพร้อมกันได้เลขเดียวกัน — งานที่ยังไม่อยู่ในไฟล์กลางได้เลขใหม่ */
  function fixTwinCodes(d, mine, theirs) {
    var pub = {}, past = {};                 // past = เลขที่ออกไปแล้ว รวมของงานในถังขยะ (กู้คืนแล้วต้องไม่ซ้ำ)
    var upTo = function (fid, n) { if (typeof n === 'number' && n > (past[fid] || 0)) past[fid] = n; };
    [mine, theirs].forEach(function (x) {
      (x.projects || []).forEach(function (p) { ((p && p.fields) || []).forEach(function (f) { if (f && f.type === 'id') upTo(f.id, (f.next || 1) - 1); }); });
    });
    (d.trash || []).forEach(function (x) {
      var b = x && x.data;
      [b, b && b.bundle].forEach(function (y) { ((y && y.fieldValues) || []).forEach(function (v) { if (v) upTo(v.fieldId, v.value); }); });
    });
    (theirs.fieldValues || []).forEach(function (v) { if (v && typeof v.value === 'number') pub[v.taskId + '|' + v.fieldId] = v.value; });
    d.projects.forEach(function (p) {
      (p.fields || []).forEach(function (f) {
        if (!f || f.type !== 'id') return;
        var rows = (d.fieldValues || []).filter(function (v) { return v && v.fieldId === f.id && typeof v.value === 'number'; });
        var top = rows.reduce(function (m, v) { return Math.max(m, v.value); }, 0), used = {};
        f.next = Math.max(f.next || 1, top + 1, (past[f.id] || 0) + 1);
        /* งานเดียวกันที่สองคนเพิ่มเข้าโปรเจกต์พร้อมกันได้คนละเลข — ใช้เลขที่ไฟล์กลางแจกไปแล้ว */
        rows.forEach(function (v) { var n = pub[v.taskId + '|' + v.fieldId]; if (n) used[v.value = n] = true; });
        rows.forEach(function (v) {
          if (pub[v.taskId + '|' + v.fieldId]) return;
          if (used[v.value]) {
            v.value = f.next++;
            (d.stories = d.stories || []).push({ id: uid('st'), taskId: v.taskId, actorId: null, type: 'log',
              text: 'เปลี่ยนรหัสงานเป็น {v} เพราะมีคนสร้างงานพร้อมกันแล้วได้เลขเดียวกัน', params: { v: (f.prefix || 'ID') + '-' + v.value },
              createdAt: new Date().toISOString() });
          }
          used[v.value] = true;
        });
      });
    });
  }

  /* ---------- ข้อความที่สองคนเขียนพร้อมกัน ----------
   * ช่องเดียวกันแก้สองฝั่ง การรวมเลือกฝั่งที่แก้ทีหลัง ชื่อหรือวันที่แก้ใหม่ได้ แต่ข้อความยาว (หน้าเอกสาร รายละเอียดงาน)
   * ที่พิมพ์มาครึ่งชั่วโมงหายไปโดยไม่มีใครรู้ — เก็บฝั่งที่ไม่ได้ใช้ไว้เสมอ แล้วแจ้งคนเขียน
   *   หน้าเอกสาร     เป็นเวอร์ชันหนึ่งในประวัติ (กู้คืนได้จากปุ่มเวอร์ชัน)
   *   รายละเอียดงาน  เป็นบันทึกในความเคลื่อนไหวของงาน (คัดลอกกลับได้) */
  var KEPT_NOTE = 'แก้รายละเอียดพร้อมกับคนอื่น ข้อความชุดนี้ไม่ได้ถูกใช้ เก็บไว้ให้คัดลอก:\n{v}';
  /* พิมพ์พร้อมกันต่อเนื่อง ซิงก์ทุกไม่กี่วินาที = ชนทุกรอบ — ข้อความรุ่นถัดไปของคนเดิมทับรุ่นก่อนที่แทบเหมือนกัน ไม่กองเป็นสิบ */
  function sameDraft(a, b, at) {
    if (!(Date.now() - Date.parse(at) < 60 * 60 * 1000)) return false;
    var n = Math.min(a.length, b.length), p = 0, s = 0;
    while (p < n && a[p] === b[p]) p++;
    while (s < n - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
    return p + s >= a.length * 0.9;
  }
  function tellLost(d, uid0, taskId, projectId, route, key, title) {
    if (!uid0 || !Array.isArray(d.notifications) || !(d.users || []).some(function (u) { return u && u.id === uid0; })) return;
    var same = d.notifications.filter(function (n) {
      return n && n.userId === uid0 && n.key === key && (n.taskId || null) === (taskId || null) && (n.route || null) === (route || null) && !n.read && !n.archived;
    })[0];
    if (same) return;                        // ยังไม่ได้อ่านอันก่อน
    d.notifications.push({
      id: uid('n'), userId: uid0, taskId: taskId || null, projectId: projectId || null, route: route || null,
      text: fill(key, { t: title }), kind: 'mention', key: key, params: { t: title },
      actorName: null, actorId: null, bookmarked: false,
      createdAt: new Date().toISOString(), read: false, archived: false, snoozeUntil: null
    });
  }
  /** เก็บรายละเอียดงานชุดที่ไม่ได้ใช้ไว้ในความเคลื่อนไหวของงาน แล้วแจ้งคนเขียน (by) */
  function keepNote(d, t, by, txt, tell) {
    var prev = d.stories.filter(function (s) {
      return s && s.taskId === t.id && s.text === KEPT_NOTE && s.actorId === by && s.params && sameDraft(String(s.params.v || ''), txt, s.createdAt);
    })[0];
    if (prev) prev.params = { v: txt };
    else d.stories.push({ id: uid('st'), taskId: t.id, actorId: by, type: 'log', text: KEPT_NOTE, params: { v: txt }, createdAt: new Date().toISOString() });
    if (tell !== false) tellLost(d, by, t.id, null, null, 'มีคนแก้รายละเอียดของ “{t}” พร้อมกับคุณ ข้อความของคุณเก็บไว้ในความเคลื่อนไหวของงาน', t.name || '');
  }
  /** บรีฟไม่มีประวัติ — ชุดที่ไม่ได้ใช้เก็บเป็นหน้าส่วนตัวของคนเขียน แล้วแจ้งพร้อมลิงก์ */
  function keepBrief(d, p, by, txt) {
    if (!by || !(d.users || []).some(function (u) { return u && u.id === by; })) return;
    var title = fill('บรีฟที่ไม่ได้ใช้: {p}', { p: p.name || '' }).slice(0, 200);
    d.pages = Array.isArray(d.pages) ? d.pages : [];
    var x = d.pages.filter(function (g) {
      return g && g.private && g.owner === by && g.title === title && sameDraft(String(g.body || ''), txt, g.at);
    })[0];
    if (x) x.body = txt;
    else {
      x = normalizePage({ id: uid('pg'), title: title, icon: '📄', body: txt, by: by, at: new Date().toISOString() });
      x.owner = by; x.private = true;
      d.pages.push(x);
    }
    tellLost(d, by, null, p.id, 'page:' + x.id, 'มีคนแก้บรีฟของ “{t}” พร้อมกับคุณ ข้อความของคุณเก็บไว้ในหน้าส่วนตัวของคุณ', p.name || '');
  }
  /** คนที่แก้รายละเอียดล่าสุดในรุ่นนั้น */
  function lastNoteBy(stories, taskId) {
    var hit = null;
    (stories || []).forEach(function (s) {
      if (s && s.taskId === taskId && s.type === 'log' && s.text === 'แก้ไขรายละเอียด' && (!hit || String(s.createdAt) >= String(hit.createdAt))) hit = s;
    });
    return hit && hit.actorId;
  }
  /** บันทึกรายละเอียดที่พิมพ์ในแผงงาน · was = ข้อความที่เก็บอยู่ตอนเริ่มพิมพ์ — มีคนแก้ระหว่างนั้น เก็บของเขาไว้
   *  @returns true เมื่อเก็บข้อความของคนอื่นไว้ */
  function saveNotes(id, md, was) {
    var t = task(id);
    if (!t || md === (t.notes || '')) return false;
    var other = t.notes || '', by = lastNoteBy(db.stories, id);
    var clash = was != null && other !== was && !!other.trim() && String(md).indexOf(other.trim()) < 0;
    updateTask(id, { notes: md });
    if (!clash || t.notes === other) return false;          // t.notes เท่าเดิม = ไม่มีสิทธิ์แก้
    keepNote(db, t, by, other, by !== db.currentUserId);
    dropIndex();
    commit();
    return true;
  }
  function keepLostText(d, base, mine, theirs) {
    function byId(list) { var o = {}; (Array.isArray(list) ? list : []).forEach(function (x) { if (x && x.id) o[x.id] = x; }); return o; }
    function lost(b, m, t, k) {          // ข้อความฝั่งที่ไม่ได้ใช้ (null = ไม่มีอะไรหาย)
      var bv = (b && b[k]) || '', mv = m[k] || '', tv = t[k] || '';
      if (mv === tv || bv === mv || bv === tv) return null;
      return { mine: mv, theirs: tv };
    }
    var B = byId(base.tasks), M = byId(mine.tasks), T = byId(theirs.tasks);
    d.tasks.forEach(function (t) {
      if (!M[t.id] || !T[t.id]) return;
      var x = lost(B[t.id], M[t.id], T[t.id], 'notes');
      if (!x) return;
      var side = t.notes === x.mine ? theirs : mine, txt = t.notes === x.mine ? x.theirs : x.mine;
      if (!txt.trim() || (t.notes || '').indexOf(txt.trim()) >= 0) return;
      var by = side === mine ? (mine.currentUserId || db && db.currentUserId || null) : null;
      keepNote(d, t, by || lastNoteBy(side.stories, t.id), txt);
    });
    function pages(list, bl, ml, tl, pid) {
      var b = byId(bl), m = byId(ml), t = byId(tl);
      (Array.isArray(list) ? list : []).forEach(function (pg) {
        if (!pg || !m[pg.id] || !t[pg.id]) return;
        var x = lost(b[pg.id], m[pg.id], t[pg.id], 'body');
        if (!x) return;
        var o = pg.body === x.mine ? t[pg.id] : m[pg.id];
        if (!(o.body || '').trim() || (pg.body || '').indexOf(o.body.trim()) >= 0) return;
        var who = o.editedBy || o.by || null, at = o.editedAt || o.at || new Date().toISOString();
        if ((pg.versions || []).some && pg.versions.some(function (v) { return v && v.body === o.body && v.by === who; })) return;      // อยู่ในประวัติแล้ว
        pg.versions = (Array.isArray(pg.versions) ? pg.versions : []).filter(function (v) {      // clash = เก็บจากการชน (ไม่บังคับ) ไม่ใช่เวอร์ชันที่คนบันทึก
          return !(v && v.clash && v.by === who && sameDraft(String(v.body || ''), o.body, v.at));
        }).concat([{ at: at, by: who, title: o.title || '', body: o.body, clash: true }]).slice(-PAGE_VERSIONS);
        tellLost(d, o.editedBy || o.by, null, pid, 'page:' + pg.id,
          'มีคนแก้หน้า “{t}” พร้อมกับคุณ ข้อความของคุณเก็บไว้ในประวัติเวอร์ชัน', pg.title || L('ไม่มีชื่อ'));
      });
    }
    pages(d.pages, base.pages, mine.pages, theirs.pages, null);
    var bp = byId(base.projects), mp = byId(mine.projects), tp = byId(theirs.projects);
    d.projects.forEach(function (p) {
      if (!mp[p.id] || !tp[p.id]) return;
      pages(p.pages, (bp[p.id] || {}).pages, mp[p.id].pages, tp[p.id].pages, p.id);
      var x = lost(bp[p.id], mp[p.id], tp[p.id], 'brief'), o = x && (p.brief === x.mine ? tp : mp)[p.id];
      if (o && (o.brief || '').trim() && (p.brief || '').indexOf(o.brief.trim()) < 0) keepBrief(d, p, o.briefBy, o.brief);
    });
  }

  /* ---------- งานที่การลบกับการแก้ชนกัน ----------
   * การรวมตัดสินทีละรายการ งานหนึ่งงานจึงอาจรอด (มีคนแก้หลังถูกลบ) โดยที่โปรเจกต์ ความเห็น ค่าฟิลด์ และงานแม่
   * ของมันหายไปกับการลบ เหลืองานที่ไม่อยู่ที่ไหนเลย ไม่มีใครหาเจอ และถังขยะก็ไม่ยอมกู้เพราะ "งานยังอยู่"
   * หลังรวมจึงตัดสินเป็นก้อน:
   *   ลบงาน แต่อีกฝั่งแก้งานนั้น/เพิ่มงานย่อยใต้มัน  → กลับมาทั้งก้อน (งานย่อย โปรเจกต์ ความเห็น ค่าฟิลด์ ลำดับก่อนหลัง)
   *   ลบโปรเจกต์ แต่อีกฝั่งเพิ่ม/แก้งานในนั้น          → เคารพการลบ งานรุ่นล่าสุดไปอยู่ในถังขยะกับโปรเจกต์ กู้คืนแล้วกลับมาครบ
   *   ต่างคนต่างเอาออกจนไม่เหลือโปรเจกต์             → ยกเลิกการเอาออกครั้งหลังสุด */
  function rescueTasks(d, base, mine, theirs) {
    if (!d || !Array.isArray(d.tasks) || !Array.isArray(d.projects) || !Array.isArray(d.memberships)) return;
    var ROWS = ['memberships', 'stories', 'fieldValues'];
    function idx(list) { var o = {}; (Array.isArray(list) ? list : []).forEach(function (x) { if (x && x.id) o[x.id] = x; }); return o; }
    function tombs(x) { return plainObj(x.deletedIds) ? x.deletedIds : {}; }
    if (!plainObj(d.deletedIds)) d.deletedIds = {};
    var sides = [{ doc: mine, T: idx(mine.tasks), cut: tombs(theirs), own: tombs(mine) },
      { doc: theirs, T: idx(theirs.tasks), cut: tombs(mine), own: tombs(theirs) }];
    var P = idx(d.projects), T = idx(d.tasks), BT = idx(base && base.tasks);
    var trash = Array.isArray(d.trash) ? d.trash : (d.trash = []);
    function bundleOf(x) { return !x || !x.data ? null : x.kind === 'project' ? x.data.bundle : x.kind === 'task' ? x.data : null; }
    function trashOf(taskId) {           // ห่อถังขยะที่มีงานนี้ (ใหม่สุด)
      var hit = null;
      trash.forEach(function (x) {
        var b = bundleOf(x);
        if (b && (b.tasks || []).some(function (t) { return t.id === taskId; }) && (!hit || x.deletedAt > hit.deletedAt)) hit = x;
      });
      return hit;
    }
    function upsert(list, row) {
      var k = entKey(row);
      for (var i = 0; i < list.length; i++) if (entKey(list[i]) === k) { list[i] = row; return; }
      list.push(row);
    }
    cutParentCycles(d.tasks);

    /* 1) งานที่รอดจากการลบ และงานแม่ที่หายไปของงานที่ยังอยู่ — เอากลับมาทั้งก้อนที่ถูกลบพร้อมกัน (ป้ายลบเวลาเดียวกัน) */
    var revived = {};
    function addTask(t) { t = clone(t); d.tasks.push(t); T[t.id] = t; delete d.deletedIds['tasks/' + t.id]; return t; }
    function revive(side, id, at) {
      if (revived[id]) return;
      revived[id] = true;
      ROWS.forEach(function (c) {
        if (!Array.isArray(d[c])) d[c] = [];
        var have = {};
        d[c].forEach(function (r) { have[entKey(r)] = true; });
        (side.doc[c] || []).forEach(function (r) {
          var k = r && r.taskId === id ? entKey(r) : null;
          /* ป้ายลบของแถวอาจใหม่กว่าของงาน: ความเห็นที่มาถึงหลังงานถูกลบ ถูกย้ายลงห่อถังขยะทีหลัง (ข้อ 3) */
          if (k == null || have[k] || !(side.cut[c + '/' + k] >= at)) return;
          if (c === 'memberships' && !P[r.projectId]) return;
          d[c].push(clone(r));
          delete d.deletedIds[c + '/' + k];
        });
      });
      (side.doc.tasks || []).forEach(function (s) {
        if (!s || s.parentId !== id || (T[s.id] && !side.cut['tasks/' + s.id])) return;
        if (!T[s.id]) { if (!(side.cut['tasks/' + s.id] >= at)) return; addTask(s); }
        revive(side, s.id, at);
      });
    }
    var roots = [];
    d.tasks.slice().forEach(function (t) {
      sides.forEach(function (side) {
        var at = side.cut['tasks/' + t.id];
        if (at && side.T[t.id] && !idxHas(side === sides[0] ? sides[1] : sides[0], t.id)) { revive(side, t.id, at); roots.push(t.id); }
      });
      for (var g = 0; t.parentId && !T[t.parentId] && g < 30; g++) {
        var pid = t.parentId, from = sides.filter(function (s) { return s.T[pid]; })[0];
        if (!from) break;
        var up = addTask(from.T[pid]);
        revive(from, pid, from.cut['tasks/' + pid]);
        roots.push(pid);
        t = up;
      }
    });
    function idxHas(side, id) { return !!side.T[id]; }
    /** เอาของในห่อถังขยะที่ยังไม่มีในข้อมูล กลับมาหางานที่ยังอยู่ (inn) — mem = รวมการอยู่ในโปรเจกต์ของงานนั้น
     *  ป้ายลบอยู่ฝั่งเดียว = หายไปเพราะห่อนี้ · ลบไว้ทั้งสองฝั่ง = ตั้งใจลบ ไม่เอากลับ */
    function unwrap(x, inn, mem) {
      var b = bundleOf(x), fresh = {};
      if (!b) return;
      function cuts(k) { return (tombs(mine)[k] ? 1 : 0) + (tombs(theirs)[k] ? 1 : 0); }
      function home0(t) { return x.kind === 'project' && (b.memberships || []).some(function (m) { return m && m.taskId === t.id && P[m.projectId]; }); }
      for (var more = true; more;) {
        more = false;
        (b.tasks || []).forEach(function (t) {
          if (!t || T[t.id] || cuts('tasks/' + t.id) !== 1 || !(t.parentId ? inn[t.parentId] || fresh[t.parentId] : home0(t))) return;
          addTask(t);
          fresh[t.id] = revived[t.id] = more = true;
        });
      }
      ROWS.forEach(function (c) {
        var have = {};
        (d[c] = d[c] || []).forEach(function (r) { have[entKey(r)] = true; });
        (b[c] || []).forEach(function (r) {
          if (!r || !(fresh[r.taskId] || inn[r.taskId])) return;
          var k = entKey(r), n = cuts(c + '/' + k);
          if (have[k] || n === 2 || (!n && !fresh[r.taskId])) return;
          if (c === 'memberships' && (!P[r.projectId] || !(mem || fresh[r.taskId]))) return;
          d[c].push(clone(r));
          delete d.deletedIds[c + '/' + k];
        });
      });
    }
    if (roots.length) {
      var told = {};
      d.trash = trash = trash.filter(function (x) {
        var b = x && x.kind === 'task' ? x.data : null;
        if (!b || !(b.tasks || []).some(function (t) { return revived[t.id]; })) return true;
        unwrap(x, revived, true);                    // ของที่คนลบมีแต่คนแก้ยังไม่เห็น (งานย่อยและความเห็นที่เพิ่งเพิ่มก่อนลบ)
        if (!b.tasks.every(function (t) { return T[t.id]; })) return true;
        (b.deps || []).forEach(function (r) {
          var w = T[r.taskId];
          if (w && r.dep && T[r.dep.id] && !(w.dependsOn || []).some(function (y) { return y.id === r.dep.id; })) (w.dependsOn = w.dependsOn || []).push(clone(r.dep));
        });
        var top = b.tasks.filter(function (t) { return !t.parentId || !b.tasks.some(function (y) { return y.id === t.parentId; }); })[0] || b.tasks[0];
        if (top && !told[top.id]) {
          told[top.id] = true;
          d.stories.push({ id: uid('st'), taskId: top.id, actorId: x.deletedBy || null, type: 'log',
            text: 'ลบงานนี้ แต่งานกลับมาเพราะมีคนแก้ต่อหลังจากนั้น', params: null, createdAt: new Date().toISOString() });
        }
        d.deletedIds['trash/' + x.id] = Date.now();
        return false;
      });
    }

    /* มีคนกู้คืนจากถังขยะไปแล้ว ระหว่างที่ความเห็นหรืองานที่อีกคนเพิ่งเพิ่มถูกเก็บลงห่อเดียวกัน (ข้อ 2-3) — ของนั้นตามออกมาด้วย */
    d.trash = trash = trash.filter(function (x) {
      var b = x && x.kind === 'task' ? x.data : null;
      if (!b || !(b.tasks || []).length || !b.tasks.every(function (t) { return T[t.id]; })) return true;
      unwrap(x, T, false);
      d.deletedIds['trash/' + x.id] = Date.now();
      return false;
    });
    var inBin = idx(trash);
    [mine, theirs].forEach(function (s) {
      (Array.isArray(s.trash) ? s.trash : []).forEach(function (x) { if (x && !inBin[x.id]) unwrap(x, T, false); });
    });

    /* 2) งานหลักที่ไม่เหลือโปรเจกต์ ทั้งที่ก่อนรวมมี */
    var home = {};
    d.memberships.forEach(function (m) { if (m && P[m.projectId]) home[m.taskId] = true; });
    d.tasks.slice().forEach(function (t) {
      if (t.parentId || home[t.id] || !T[t.id]) return;
      var had = [];
      sides.forEach(function (side) {
        (side.doc.memberships || []).forEach(function (m) {
          if (m && m.taskId === t.id) had.push({ m: m, at: side.cut['memberships/' + entKey(m)] || 0 });
        });
      });
      if (!had.length) return;                       // งานส่วนตัว ไม่เคยอยู่โปรเจกต์ไหน
      had.sort(function (a, b) { return b.at - a.at || (entKey(a.m) < entKey(b.m) ? -1 : 1); });
      var live = had.filter(function (x) { return P[x.m.projectId]; })[0];
      if (live) {
        /* ฝั่งที่ยังเห็นงานนี้เป็นงานหลักไม่มีโปรเจกต์และมีคนรับผิดชอบ = ตั้งใจให้เป็นงานส่วนตัว ไม่ยุ่ง */
        var priv = sides.some(function (side) {
          var s = side.T[t.id];
          return s && !s.parentId && s.assigneeId && !(side.doc.memberships || []).some(function (m) { return m && m.taskId === t.id; });
        });
        if (priv) return;
        d.memberships.push(clone(live.m));
        delete d.deletedIds['memberships/' + entKey(live.m)];
        home[t.id] = true;
        return;
      }
      var into = null, pm = null;
      had.forEach(function (x) {
        trash.forEach(function (z) {
          if (z && z.kind === 'project' && z.data && z.data.project && z.data.project.id === x.m.projectId && (!into || z.deletedAt > into.deletedAt)) { into = z; pm = x.m; }
        });
      });
      if (into) { moveToTrash(t.id, into, pm); return; }
      if (!t.assigneeId) {                           // โปรเจกต์ถูกลบถาวรแล้ว — อย่างน้อยอยู่ใน "งานของฉัน" ของคนสร้าง
        var u = (d.users || []).filter(function (x) { return x.id === t.createdBy && x.active !== false; })[0] ||
          (d.users || []).filter(function (x) { return x.role === 'admin' && x.active !== false; })[0];
        if (u) { t.assigneeId = u.id; t.assignedAt = new Date().toISOString(); t.assignedBy = null; }
      }
    });
    function moveToTrash(rootId, item, pm) {
      var b = item.data.bundle = item.data.bundle || {}, set = {}, grew = true;
      ['tasks', 'memberships', 'stories', 'fieldValues', 'deps'].forEach(function (k) { if (!Array.isArray(b[k])) b[k] = []; });
      set[rootId] = true;
      while (grew) {
        grew = false;
        d.tasks.forEach(function (t) { if (t.parentId && set[t.parentId] && !set[t.id]) { set[t.id] = grew = true; } });
      }
      var now = Date.now();
      d.tasks = d.tasks.filter(function (t) {
        if (!set[t.id]) return true;
        upsert(b.tasks, t);
        delete T[t.id];
        d.deletedIds['tasks/' + t.id] = Math.max(now, (t._m || 0) + 1);
        return false;
      });
      if (!b.memberships.some(function (m) { return m.taskId === rootId; })) b.memberships.push(clone(pm));
      ROWS.forEach(function (c) {
        d[c] = (d[c] || []).filter(function (r) {
          if (!r || !set[r.taskId]) return true;
          if (c !== 'memberships') upsert(b[c], r);
          d.deletedIds[c + '/' + entKey(r)] = Math.max(now, (r._m || 0) + 1);
          return false;
        });
      });
      d.tasks.forEach(function (t) {
        t.dependsOn = (t.dependsOn || []).filter(function (x) {
          if (!x || !set[x.id]) return true;
          b.deps.push({ taskId: t.id, dep: clone(x) });
          return false;
        });
      });
      item.deletedAt = new Date().toISOString();     // มีของใหม่เข้ามา นับ 30 วันใหม่
    }

    /* 3) งานที่ถูกลบจริง: สิ่งที่อีกฝั่งเพิ่ม/แก้ไว้ (ความเห็น ค่าฟิลด์ รายละเอียด) ตามไปอยู่ในห่อถังขยะ กู้คืนแล้วไม่หาย */
    ['stories', 'fieldValues'].forEach(function (c) {
      d[c] = (d[c] || []).filter(function (r) {
        if (!r || !r.taskId || T[r.taskId]) return true;
        var b = bundleOf(trashOf(r.taskId));
        if (!b && !d.deletedIds['tasks/' + r.taskId]) return true;
        if (b) upsert(b[c] = b[c] || [], r);         // ไม่มีห่อ = งานถูกลบถาวรแล้ว ไม่เหลือแถวค้างในไฟล์
        d.deletedIds[c + '/' + entKey(r)] = Math.max(Date.now(), (r._m || 0) + 1);
        return false;
      });
    });
    sides.forEach(function (side) {
      Object.keys(side.T).forEach(function (id) {
        var s = side.T[id], b0 = BT[id];
        if (T[id] || !b0 || !side.cut['tasks/' + id] || deq(b0, s)) return;
        var b = bundleOf(trashOf(id)), w = b && b.tasks.filter(function (t) { return t.id === id; })[0];
        if (w) Object.keys(s).forEach(function (k) { if (!deq(s[k], b0[k]) && deq(w[k], b0[k])) w[k] = clone(s[k]); });
      });
    });
  }

  /** งานแม่วนกัน: เดินขึ้นจากแต่ละงาน เจองานเดิมซ้ำ = วง ตัดที่งานรหัสน้อยสุดในวง คืนจำนวนที่ตัด */
  function cutParentCycles(tasks) {
    var byId = {}, n = 0;
    tasks.forEach(function (t) { byId[t.id] = t; });
    Object.keys(byId).sort().forEach(function (id) {
      var path = [], onPath = {}, cur = byId[id];
      while (cur && cur.parentId) {
        if (onPath[cur.id]) break;
        onPath[cur.id] = true;
        path.push(cur.id);
        cur = byId[cur.parentId];
      }
      if (!cur || !cur.parentId || !onPath[cur.id]) return;
      var ring = path.slice(path.indexOf(cur.id)).sort();
      byId[ring[0]].parentId = null;
      n++;
    });
    return n;
  }
  /** ผ่านตัวเติมค่าเริ่มต้นชุดเดียวกับตอนโหลด เพื่อให้สามรุ่นมีรูปเดียวกันก่อนเทียบ */
  function normalizeDoc(obj) { return migrate(stripLocal(clone(obj))); }

  /* ====================== ข้อ 10 — ตรวจก่อนส่งขึ้น และสำรองรุ่นที่ส่งแล้ว ======================
   *
   * ไฟล์กลางคือข้อมูลของทั้งองค์กรก้อนเดียว ส่งก้อนที่เสียขึ้นไปครั้งเดียวทุกเครื่องก็ได้ของเสียตาม
   * ก่อนส่งจึงตรวจแบบเร็ว: ชุดข้อมูลหลักครบ รหัสไม่ซ้ำ สมาชิกภาพของงานชี้โปรเจกต์/เซกชันที่มีอยู่จริง
   * ขนาดสมเหตุสมผล และไม่หดผิดปกติเมื่อเทียบกับรุ่นที่ซิงก์ล่าสุด (เช่นข้อมูลตัวอย่างกำลังจะทับข้อมูลจริง)
   * ปัญหาที่มีอยู่แล้วในรุ่นที่ซิงก์ล่าสุดไม่นับ (ข้อมูลเก่าอาจมีเศษค้าง ไม่ควรทำให้ทั้งทีมส่งงานไม่ได้)
   * ไม่ผ่าน = ไม่ส่ง เก็บของไว้ในเครื่อง ขึ้นข้อความ และจดลงบันทึกในเครื่อง (orbit.sync.log) */
  var REQ_COLLS = ['users', 'projects', 'tasks', 'memberships', 'stories', 'notifications'];
  var DOC_MAX_BYTES = 25 * 1024 * 1024;

  /** ซ่อมการอ้างอิงที่การรวมสองฝั่งอาจทิ้งไว้ (เช่นเราเพิ่มงานในเซกชันที่เพื่อนเพิ่งลบ) คืนจำนวนที่ซ่อม */
  function repairRefs(d) {
    var n = 0;
    if (!d || !Array.isArray(d.tasks) || !Array.isArray(d.projects)) return 0;
    var tasks = {}, projs = {};
    d.tasks.forEach(function (t) { tasks[t.id] = t; });
    d.projects.forEach(function (p) { projs[p.id] = p; });
    if (Array.isArray(d.memberships)) {
      d.memberships = d.memberships.filter(function (m) {
        if (!m || !tasks[m.taskId] || !projs[m.projectId]) { n++; return false; }
        var secs = projs[m.projectId].sections || [];
        if (m.sectionId && !secs.some(function (s) { return s.id === m.sectionId; })) {
          m.sectionId = secs.length ? secs[0].id : null;     // เซกชันถูกลบ — ไปเซกชันแรกของโปรเจกต์
          n++;
        }
        return true;
      });
    }
    d.tasks.forEach(function (t) {
      if (t.parentId && !tasks[t.parentId]) { t.parentId = null; n++; }
    });
    return n;
  }

  /* ====================== ตรวจรอบ 2 D12 — กวาดซ่อมข้อมูลตอนโหลด ======================
   * เดิมตรวจแค่ก่อนส่ง (validateUpload) ไฟล์ที่แก้มือ นำเข้า JSON หรือเกิดจากการรวม มีของเสียค้างได้ตลอด
   * migrate() เรียกตัวนี้ทุกครั้งที่โหลด/รับไฟล์กลาง — ทุกเครื่องใช้กติกาเดียวกันและผลแน่นอน (เรียงตามรหัส) จึงได้ผลตรงกัน ไม่รวมวนไปมา
   *   รหัสซ้ำ      เก็บรายการที่แก้ล่าสุด (_m มากสุด) ถ้าเท่ากันเก็บตัวแรก — tasks projects users memberships stories notifications …
   *   เซกชันซ้ำ    ในโปรเจกต์เดียวกัน · สมาชิกภาพซ้ำ (งาน+โปรเจกต์เดียวกัน) เก็บตัวแรก
   *   อ้างอิงเสีย  สมาชิกภาพชี้งาน/โปรเจกต์ที่ไม่มี · เซกชันที่ไม่มี (ย้ายไปเซกชันแรก) · งานแม่ที่ไม่มี (repairRefs)
   *   วงวน         งานย่อยที่เป็นแม่ของกันเอง (ตัดที่งานรหัสน้อยสุดในวง) · งานที่รอตัวเอง/รองานที่ไม่มี/รอกันเป็นวง (ตัดเส้นที่ปิดวง)
   *   คนที่ถูกลบ   ผู้รับผิดชอบ/ผู้ติดตามที่อยู่ใน removedUsers (ผู้ดูแลลบ) ถูกถอดออก
   * คืน { n, kinds } และจำครั้งล่าสุดไว้ที่ repairIntegrity.last (หน้าผู้ดูแล/คอนโซลใช้ Store.integrityReport()) */
  var DEDUPE_COLLS = ['tasks', 'projects', 'users', 'memberships', 'stories', 'notifications', 'portfolios', 'goals', 'teams', 'pages', 'trash', 'removedUsers', 'permAlerts', 'audit'];
  function repairIntegrity(d) {
    var kinds = {}, n = 0;
    function hit(k, c) { c = c || 1; kinds[k] = (kinds[k] || 0) + c; n += c; }
    if (!d || !Array.isArray(d.tasks) || !Array.isArray(d.projects)) return { n: 0, kinds: kinds };
    DEDUPE_COLLS.forEach(function (c) {
      if (!Array.isArray(d[c]) || d[c].length < 2) return;
      var at = {}, cut = 0;
      d[c].forEach(function (x, i) {
        if (!x || x.id == null) return;
        var j = at[x.id];
        if (j === undefined) { at[x.id] = i; return; }
        if ((x._m || 0) > (d[c][j]._m || 0)) at[x.id] = i;
      });
      d[c] = d[c].filter(function (x, i) {
        if (!x || x.id == null || at[x.id] === i) return true;
        cut++;
        return false;
      });
      if (cut) hit('dup:' + c, cut);
    });
    d.projects.forEach(function (p) {
      if (!Array.isArray(p.sections)) return;
      var seen = {}, before = p.sections.length;
      p.sections = p.sections.filter(function (s) {
        if (!s || !s.id || seen[s.id]) return false;
        seen[s.id] = true;
        return true;
      });
      if (p.sections.length !== before) hit('dup:sections', before - p.sections.length);
    });
    if (Array.isArray(d.memberships)) {
      var tp = {}, mb = d.memberships.length;
      d.memberships = d.memberships.filter(function (m) {
        if (!m) return false;
        var k = m.taskId + '|' + m.projectId;
        if (tp[k]) return false;
        tp[k] = true;
        return true;
      });
      if (d.memberships.length !== mb) hit('dup:membership-pair', mb - d.memberships.length);
    }
    var fixed = repairRefs(d);
    if (fixed) hit('orphan', fixed);
    var byId = {};
    d.tasks.forEach(function (t) { byId[t.id] = t; });
    var ids = Object.keys(byId).sort();
    var rings = cutParentCycles(d.tasks);
    if (rings) hit('cycle:parent', rings);
    /* ลำดับก่อนหลัง: ตัดรอตัวเอง รองานที่ไม่มี รอซ้ำ แล้วตัดเส้นที่ปิดวง (DFS เรียงตามรหัส ผลแน่นอน) */
    d.tasks.forEach(function (t) {
      if (!Array.isArray(t.dependsOn) || !t.dependsOn.length) return;
      var seen = {}, before = t.dependsOn.length;
      t.dependsOn = t.dependsOn.filter(function (x) {
        if (!x || !x.id || x.id === t.id || !byId[x.id] || seen[x.id]) return false;
        seen[x.id] = true;
        return true;
      });
      if (t.dependsOn.length !== before) hit('dep:invalid', before - t.dependsOn.length);
    });
    var state = {};       // 1 = อยู่บนทางเดิน 2 = เสร็จแล้ว
    ids.forEach(function (root) {
      if (state[root]) return;
      var stack = [{ id: root, i: 0 }];
      state[root] = 1;
      while (stack.length) {
        var top = stack[stack.length - 1], t = byId[top.id];
        var deps = (t.dependsOn || []).map(function (x) { return x.id; }).sort();
        if (top.i >= deps.length) { state[top.id] = 2; stack.pop(); continue; }
        var nx = deps[top.i++];
        if (state[nx] === 1) {
          t.dependsOn = t.dependsOn.filter(function (x) { return x.id !== nx; });
          top.i--;            // รายการเลื่อน ตำแหน่งเดิมคือตัวถัดไป
          hit('cycle:depends');
        } else if (!state[nx]) {
          state[nx] = 1;
          stack.push({ id: nx, i: 0 });
        }
      }
    });
    /* ไฟล์ในความเห็น (story.attIds ไม่บังคับ): ต้องเป็นอาร์เรย์ของรหัสข้อความ ไม่ซ้ำ ไม่เกิน 20
     * รหัสที่ชี้ไฟล์ที่ถูกเอาออกไปแล้วเก็บไว้ (ย้อนกลับ/รวมไฟล์กลางอาจคืนไฟล์มา) — ตัวแสดงผลข้ามรหัสที่หาไม่เจอเอง */
    if (Array.isArray(d.stories)) {
      d.stories.forEach(function (s) {
        if (!s || s.attIds === undefined) return;
        var ok = Array.isArray(s.attIds) ? s.attIds.filter(function (x, i, a) {
          return typeof x === 'string' && x && a.indexOf(x) === i;
        }).slice(0, 20) : [];
        if (Array.isArray(s.attIds) && ok.length === s.attIds.length) return;
        if (ok.length) s.attIds = ok; else delete s.attIds;
        hit('story:attIds');
      });
    }
    var gone = {};
    (d.removedUsers || []).forEach(function (r) { if (r && r.kind === 'removed') gone[r.id] = r; });
    if (Object.keys(gone).length) {
      /* H3 — อยู่ในรายชื่อผู้ใช้ยังไม่พอ ต้องมีบันทึก user.add จากผู้ดูแลหลังเวลาที่ถูกลบ (กันไฟล์กลางที่ใส่คนที่ถูกลบกลับมาเอง) */
      (d.users || []).forEach(function (u) { if (gone[u.id] && readdedByAdmin(d, gone[u.id])) delete gone[u.id]; });
      d.tasks.forEach(function (t) {
        if (gone[t.assigneeId]) { t.assigneeId = null; t.assignedAt = null; t.assignedBy = null; hit('removed-user'); }
        var f = (t.followers || []).filter(function (x) { return !gone[x]; });
        if (f.length !== (t.followers || []).length) { hit('removed-user', t.followers.length - f.length); t.followers = f; }
      });
    }
    /* H3 — การแจ้งเตือนสิทธิ์ (ช่องไม่บังคับ): ต้องเป็นอาร์เรย์ของรายการที่มีรหัส อยู่ในเพดาน */
    if (d.permAlerts !== undefined) {
      var pa0 = Array.isArray(d.permAlerts) ? d.permAlerts.length : -1;
      d.permAlerts = alertUnion(Array.isArray(d.permAlerts) ? d.permAlerts.filter(function (a) { return a && typeof a === 'object' && a.id && a.kind; }) : [], []);
      if (d.permAlerts.length !== pa0) hit('permAlerts', Math.max(1, pa0 - d.permAlerts.length));
    }
    repairIntegrity.last = { at: new Date().toISOString(), n: n, kinds: kinds };
    if (n && global.console) console.info('Orbit: ซ่อมข้อมูลตอนโหลด', kinds);
    return { n: n, kinds: kinds };
  }
  function integrityReport() { return repairIntegrity.last || { at: null, n: 0, kinds: {} }; }

  /** ปัญหาความถูกต้องของเอกสาร (รายการข้อความสั้น ๆ ไว้เทียบกับรุ่นตั้งต้น) */
  function integrityIssues(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return ['doc:not-object'];
    var out = [];
    REQ_COLLS.forEach(function (c) { if (!Array.isArray(d[c])) out.push('missing:' + c); });
    if (out.length) return out;
    function dups(name, arr) {
      var seen = {};
      arr.forEach(function (x) {
        var k = x && x.id;
        if (k == null) { out.push('noid:' + name); return; }
        if (seen[k]) out.push('dup:' + name + ':' + k);
        seen[k] = true;
      });
      return seen;
    }
    var users = dups('users', d.users), projs = dups('projects', d.projects), tasks = dups('tasks', d.tasks);
    dups('memberships', d.memberships);
    dups('stories', d.stories);
    /* ไฟล์ในความเห็น — ถ้ามีต้องเป็นอาร์เรย์ของรหัส (รหัสที่หาไฟล์ไม่เจอไม่นับเป็นปัญหา ตัวแสดงผลข้ามให้) */
    d.stories.forEach(function (s) {
      if (s && s.attIds !== undefined && (!Array.isArray(s.attIds) || s.attIds.some(function (x) { return typeof x !== 'string'; }))) {
        out.push('bad:attIds:' + s.id);
      }
    });
    var secOf = {};
    d.projects.forEach(function (p) {
      var s = {};
      (p.sections || []).forEach(function (x) {
        if (x && s[x.id]) out.push('dup:section:' + p.id + ':' + x.id);
        if (x) s[x.id] = true;
      });
      secOf[p.id] = s;
    });
    d.memberships.forEach(function (m) {
      if (!m) return;
      if (!tasks[m.taskId]) out.push('orphan:membership-task:' + m.id);
      if (!projs[m.projectId]) out.push('orphan:membership-project:' + m.id);
      else if (m.sectionId && !secOf[m.projectId][m.sectionId]) out.push('orphan:membership-section:' + m.id);
    });
    d.tasks.forEach(function (t) { if (t.parentId && !tasks[t.parentId]) out.push('orphan:parent:' + t.id); });
    if (!Object.keys(users).length && (d.tasks.length || d.projects.length)) out.push('empty:users');
    /* H3 — ช่องไม่บังคับ ถ้ามีต้องเป็นอาร์เรย์ (การแจ้งเตือนสิทธิ์ บันทึกผู้ดูแล) */
    ['permAlerts', 'audit'].forEach(function (c) { if (d[c] !== undefined && !Array.isArray(d[c])) out.push('bad:' + c); });
    if (Array.isArray(d.permAlerts)) dups('permAlerts', d.permAlerts);
    return out;
  }

  var goneHere = {};       // งานที่หายไปเพราะคนใช้เครื่องนี้กดย้อนกลับ/ทำซ้ำ หรือลบถาวร (ไม่มีในถังขยะให้เทียบ)
  function noteGone(prev) {
    var here = {};
    db.tasks.forEach(function (t) { here[t.id] = true; });
    (prev.tasks || []).forEach(function (t) { if (!here[t.id]) goneHere[t.id] = true; });
  }
  function trashedTaskIds(list) {
    var o = {};
    (Array.isArray(list) ? list : []).forEach(function (x) {
      var b = x && x.data && (x.kind === 'project' ? x.data.bundle : x.kind === 'task' ? x.data : null);
      ((b && b.tasks) || []).forEach(function (t) { if (t) o[t.id] = true; });
    });
    return o;
  }

  /**
   * ตรวจเอกสารที่จะส่งขึ้น เทียบกับรุ่นที่ซิงก์ล่าสุด (baseJson ไม่มีก็ได้)
   * คืน { ok, errors: [ข้อความสั้น], issues: [ปัญหาที่เพิ่งเกิดใหม่] }
   */
  function validateUpload(json, baseJson) {
    var errors = [], d, b = null;
    if (typeof json !== 'string' || !json.length) return { ok: false, errors: ['empty'], issues: [] };
    if (json.length > DOC_MAX_BYTES) errors.push('size:' + json.length);
    try { d = JSON.parse(json); } catch (e) { return { ok: false, errors: ['parse'], issues: [] }; }
    try { b = baseJson ? JSON.parse(baseJson) : null; } catch (e) { b = null; }
    var had = {};
    if (b) integrityIssues(b).forEach(function (x) { had[x] = true; });
    var issues = integrityIssues(d).filter(function (x) { return !had[x]; });
    issues.forEach(function (x) { if (errors.length < 20) errors.push(x); });
    if (b && Array.isArray(b.users) && Array.isArray(d.users) && Array.isArray(b.tasks) && Array.isArray(d.tasks)) {
      if (b.users.length && !d.users.length) errors.push('shrink:users');
      if (b.projects && b.projects.length && d.projects && !d.projects.length) errors.push('shrink:projects');
      /* งานที่คนลบเอง (อยู่ในถังขยะของก้อนที่จะส่ง) หรือหายเพราะกดย้อนกลับ/ลบถาวรในเครื่องนี้ ไม่ใช่ข้อมูลหดผิดปกติ
       * เดิมลบโปรเจกต์ที่มีงานเกือบทั้งหมดแล้วเครื่องนี้หยุดส่งและหยุดรับไปเลย กด "เก็บของฉัน" ก็ไม่ผ่าน */
      if (b.tasks.length >= 50 && d.tasks.length < b.tasks.length * 0.2) {
        var here = {}, binned = trashedTaskIds(d.trash);
        d.tasks.forEach(function (t) { if (t) here[t.id] = true; });
        var odd = b.tasks.filter(function (t) { return t && !here[t.id] && !binned[t.id] && !goneHere[t.id]; }).length;
        if (odd > b.tasks.length * 0.8) errors.push('shrink:tasks ' + b.tasks.length + '→' + d.tasks.length);
      }
      /* D6 — ข้อมูลตัวอย่างกำลังจะทับข้อมูลจริง: รุ่นที่ซิงก์มีคนจริง แต่ของที่จะส่งมีแต่คนตัวอย่าง */
      var real = function (u) { return u && !u.sample; };
      if (b.users.some(real) && d.users.length && !d.users.some(real)) errors.push('sample-data');
    }
    return { ok: !errors.length, errors: errors, issues: issues };
  }

  /** บันทึกในเครื่องเมื่อการตรวจไม่ผ่าน (ไม่ขึ้นไฟล์กลาง) เก็บ 30 รายการล่าสุด */
  var SYNC_LOG = 'orbit.sync.log';
  function logSyncProblem(kind, detail) {
    var row = { at: new Date().toISOString(), kind: kind, detail: detail };
    console.error('Orbit: ' + kind, detail);
    try {
      var list = JSON.parse(global.localStorage.getItem(SYNC_LOG) || '[]');
      list.push(row);
      global.localStorage.setItem(SYNC_LOG, JSON.stringify(list.slice(-30)));
    } catch (e) { /* ที่เก็บเต็ม — มีในคอนโซลแล้ว */ }
    return row;
  }
  function syncLog() {
    try { return JSON.parse(global.localStorage.getItem(SYNC_LOG) || '[]'); } catch (e) { return []; }
  }

  /* ---------- สำรองรุ่นที่ส่งขึ้นแล้ว 5 รุ่นล่าสุด (ในเครื่องนี้) ----------
   * IndexedDB: รายการย่อที่ 'backups' และเนื้อแต่ละรุ่นที่ 'bk:<id>' (ไม่ต้องเขียนทุกรุ่นซ้ำทุกครั้ง)
   * ไม่มี IndexedDB: localStorage คีย์เดียว จำกัดรวมไม่เกิน ~1.5 ล้านตัวอักษร (ที่เหลือเป็นของข้อมูลหลัก)
   * ส่งถี่ ๆ ภายใน 1 นาทีใช้ช่องเดิม (5 รุ่นจะได้ไม่ใช่ 5 วินาทีล่าสุด) */
  var BACKUP_KEEP = 5, BACKUP_LS_MAX = 1500000, BACKUP_GAP_MS = 60000;
  function backupMeta(json, tag) {
    var tasks = 0;
    try { tasks = db && Array.isArray(db.tasks) ? db.tasks.length : 0; } catch (e) { tasks = 0; }   // เอกสารที่ส่ง = db ตอนนี้
    return { id: uid('bk'), at: new Date().toISOString(), eTag: tag || null, bytes: json.length, tasks: tasks };
  }
  function readLsBackups() {
    try { var l = JSON.parse(global.localStorage.getItem(BACKUP_LS) || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; }
  }
  function saveBackup(json, tag, noCoalesce) {      // noCoalesce — ไม่รวมกับรุ่นที่ห่างไม่ถึง 1 นาที (ใช้ในชุดทดสอบ)
    if (typeof json !== 'string' || !json) return Promise.resolve(false);
    var rec = backupMeta(json, tag);
    if (!kv.available()) {
      var list = readLsBackups();
      if (!noCoalesce && list[0] && Date.now() - Date.parse(list[0].at) < BACKUP_GAP_MS) list.shift();
      rec.json = json;
      list.unshift(rec);
      list = list.slice(0, BACKUP_KEEP);
      var total = 0;
      list = list.filter(function (x) { total += x.json.length; return total <= BACKUP_LS_MAX; });
      try { global.localStorage.setItem(BACKUP_LS, JSON.stringify(list)); } catch (e) { return Promise.resolve(false); }
      return Promise.resolve(true);
    }
    return kv.get('backups').then(function (list) {
      list = Array.isArray(list) ? list : [];
      var drop = [];
      if (!noCoalesce && list[0] && Date.now() - Date.parse(list[0].at) < BACKUP_GAP_MS) drop.push(list.shift());
      list.unshift(rec);
      drop = drop.concat(list.slice(BACKUP_KEEP));
      list = list.slice(0, BACKUP_KEEP);
      return kv.set('bk:' + rec.id, json).then(function () {
        drop.forEach(function (x) { kv.del('bk:' + x.id); });
        return kv.set('backups', list);
      }).then(function () { return true; });
    }).catch(function () { return false; });
  }
  function clearBackups() {
    try { global.localStorage.removeItem(BACKUP_LS); } catch (e) { /* ไม่เป็นไร */ }
    return kv.get('backups').then(function (list) {
      (Array.isArray(list) ? list : []).forEach(function (x) { kv.del('bk:' + x.id); });
      return kv.del('backups');
    });
  }
  /** รายการสำรอง (ผู้ดูแลเท่านั้น) — ใหม่สุดก่อน [{ i, at, eTag, bytes, tasks }] */
  function listBackups() {
    if (!adminOnly()) return Promise.reject(new Error(L('เฉพาะผู้ดูแลระบบเท่านั้น')));
    var meta = function (l) {
      return l.map(function (x, i) { return { i: i, at: x.at, eTag: x.eTag, bytes: x.bytes, tasks: x.tasks }; });
    };
    if (!kv.available()) return Promise.resolve(meta(readLsBackups()));
    return kv.get('backups').then(function (l) { return meta(Array.isArray(l) ? l : []); });
  }
  /**
   * กู้คืนรุ่นที่ i (ผู้ดูแลเท่านั้น) — เป็นการแก้ในเครื่องหนึ่งครั้ง (ย้อนกลับได้) โหมดทีมจะส่งขึ้นตามปกติ
   * และผ่านการรวม/ตรวจก่อนส่งเหมือนการแก้อื่น ๆ คืน Promise<boolean>
   */
  function restoreBackup(i) {
    if (!adminOnly()) return Promise.reject(new Error(L('เฉพาะผู้ดูแลระบบเท่านั้น')));
    var get = !kv.available()
      ? Promise.resolve((readLsBackups()[i] || {}).json || null)
      : kv.get('backups').then(function (l) {
          var x = Array.isArray(l) ? l[i] : null;
          return x ? kv.get('bk:' + x.id) : null;
        });
    return get.then(function (json) {
      if (!json) return false;
      var parsed = JSON.parse(json);
      if (integrityIssues(parsed).some(function (x) { return /^(missing|doc):/.test(x); })) return false;
      if (!checkRestoreDoc(parsed).ok) return false;      // QA-1 — ต้องยังมีผู้ดูแล และคนที่กดยังเป็นผู้ดูแล
      snapshot('กู้คืนจากสำรองอัตโนมัติ');
      var meB = db.currentUserId;
      db = migrate(stripLocal(parsed));
      db.currentUserId = chooseMe(db, meB, null);
      dropIndex();
      audit('system.restore', null, 'กู้คืนจากสำรองอัตโนมัติ รุ่นที่ {n}', { n: i + 1 });
      commit();
      return true;
    });
  }

  /* ล้างสำเนาในเครื่องทิ้ง ใช้ตอนออกจากระบบในโหมดทีม
   *
   * ในโหมดทีม ของจริงอยู่ที่ส่วนกลางแล้ว สำเนาในเบราว์เซอร์เป็นแค่แคช
   * ถ้าไม่ลบ คนถัดไปที่เปิดแอปบนเครื่องเดียวกันจะเห็นงานทั้งทีมโดยไม่ต้องล็อกอิน
   * ประวัติย้อนกลับก็ถือข้อมูลชุดเดียวกันไว้ ต้องล้างด้วย */
  function wipeLocal() {
    undoStack.length = 0;
    redoStack.length = 0;
    identity = null;
    viewAsFrom = null;
    shadow = null;
    /* D6 — งานค้างส่งของบัญชีเดิมต้องไม่ติดอยู่กับข้อมูลตัวอย่างที่กำลังจะเขียนลงเครื่อง
     * (ไม่งั้นล็อกอินกลับมาแล้วข้อมูลตัวอย่างกลายเป็น "งานค้างของฉัน") และสำเนาไฟล์กลางในเครื่องเป็นข้อมูลองค์กร ต้องล้างด้วย */
    try { global.localStorage.removeItem('orbit.sync.pending'); } catch (e) { /* ไม่เป็นไร */ }
    kv.del('base');
    clearBackups();
    suppressRemote = true;
    db = migrate(seed());
    dropIndex();
    commit();
    suppressRemote = false;
  }

  /* ---------- สถานะการบันทึกลงเครื่อง ----------
   *
   * เดิมบันทึกไม่ลงแล้วขึ้นข้อความลอยแค่แวบเดียว
   * ซึ่งแย่กว่าไม่บอกเลย เพราะคนทำงานต่อไปเรื่อย ๆ โดยเชื่อว่างานถูกเก็บแล้ว
   * กว่าจะรู้ตัวคือตอนรีเฟรชหน้าแล้วงานหายทั้งวัน
   * จึงเก็บเป็นสถานะค้างไว้ ให้หน้าจอขึ้นป้ายเตือนจนกว่าจะบันทึกได้อีกครั้ง
   */
  var saveError = null;
  function saveError_() { return saveError; }

  /* ตรวจรอบ 2 (P4/P1) — เขียนลงเครื่องแบบรวบ: แก้รัว ๆ (พิมพ์ชื่อ ติ๊กหลายงาน) เดิมแปลงทั้งไฟล์เป็น JSON แล้วเขียน
   * localStorage ทุกครั้ง (1.6 MB ≈ 25–60 ms ต่อครั้ง) ตอนนี้รอ 300 ms แล้วเขียนครั้งเดียวด้วยข้อมูลล่าสุด
   * และบังคับเขียนทันทีเมื่อหน้ากำลังปิด/ซ่อน (pagehide, visibilitychange, beforeunload) งานจึงไม่หายตอนรีเฟรช
   * ส่วนการส่งขึ้นส่วนกลางและตัวจดงานค้างส่งไม่ถูกหน่วง */
  var PERSIST_DELAY = 300;
  var persistTimer = null, persistDirty = false;
  function writeLocal() {
    persistTimer = null;
    if (!persistDirty || !db) return;
    persistDirty = false;
    try {
      storage.set(JSON.stringify(db));
      saveError = null;
    } catch (e) {
      console.error('บันทึกไม่สำเร็จ', e);
      /* เต็มจริง ๆ กับพังด้วยเหตุอื่น ต้องบอกคนละอย่าง
       * เพราะทางแก้ต่างกัน อันหนึ่งต้องลดของ อีกอันต้องเปลี่ยนเบราว์เซอร์ */
      saveError = {
        kind: /quota|exceed/i.test(e.name + ' ' + e.message) ? 'full' : 'other',
        at: new Date().toISOString(),
        bytes: JSON.stringify(db).length
      };
    }
  }
  /** เขียนที่ค้างอยู่ลงเครื่องเดี๋ยวนี้ (ก่อนปิดหน้า/ก่อนอ่านจากที่เก็บ) */
  function flushPersist() {
    if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; }
    writeLocal();
  }
  try {
    if (global.addEventListener) {
      global.addEventListener('pagehide', flushPersist);
      global.addEventListener('beforeunload', flushPersist);
    }
    if (global.document && global.document.addEventListener) {
      global.document.addEventListener('visibilitychange', function () {
        if (global.document.visibilityState === 'hidden') flushPersist();
      });
    }
  } catch (e) { /* สภาพแวดล้อมจำลอง */ }

  function persist() {
    if (remoteSave && !suppressRemote && db) { stampChanges(); lastEditAt = Date.now(); }   // D4
    persistDirty = true;
    if (!persistTimer) persistTimer = setTimeout(writeLocal, PERSIST_DELAY);
    if (remoteSave && !suppressRemote) remoteSave(bgDepth > 0 ? { bg: true } : undefined);
  }

  var listeners = [];
  function onChange(fn) { listeners.push(fn); }

  /* ---------- ชุดคำสั่ง (2c) ----------
   * แก้หลายงานพร้อมกันผ่านฟังก์ชันเดิมที่ต่างคน snapshot/commit เอง
   * ครอบด้วย batch แล้วจะได้จุดย้อนกลับเดียว และบันทึก/วาดใหม่ครั้งเดียวตอนจบ */
  var batchDepth = 0;
  var autoQueue = [];          // 3a — เหตุการณ์ที่รอให้อัตโนมัติตรวจ (ดู autoFire / drainAuto)
  var autoDraining = false;
  var autoCtx = null;          // อัตโนมัติที่กำลังรันอยู่ { depth, a, p, t, ev } — null = คนกดเอง
  var internalDepth = 0;       // ตรวจความปลอดภัย M2 — ทางภายในที่ตรวจสิทธิ์ของตัวเองมาแล้ว (ไม่ใช่พารามิเตอร์ที่คอนโซลส่งเองได้)
  function batch(label, params, fn) {
    snapshot(label, params);
    batchDepth++;
    var out;
    try { out = fn(); } finally { batchDepth--; }
    commit();
    return out;
  }
  /** เหมือน batch แต่ไม่เก็บจุดย้อนกลับ — ใช้กับอัตโนมัติตามเวลาที่ไม่ได้เกิดจากการกดของใคร */
  function quietBatch(fn) {
    batchDepth++;
    var out;
    try { out = fn(); } finally { batchDepth--; }
    commit();
    return out;
  }
  function commit() {
    dropIndex();          // ข้อมูลเปลี่ยนแล้ว ดัชนีเก่าใช้ไม่ได้
    if (batchDepth) return;            // อยู่ในชุดคำสั่งเดียวกัน (batch) — บันทึกครั้งเดียวตอนจบ
    /* 3a — อัตโนมัติที่ถูกปลุกระหว่างการแก้ครั้งนี้รันตรงนี้ ก่อนบันทึก
     * การกระทำของอัตโนมัติจึงอยู่ในจุดย้อนกลับเดียวกับสิ่งที่ผู้ใช้ทำ และบันทึก/วาดใหม่ครั้งเดียว */
    if (autoQueue.length && !autoDraining && !suppressRemote) drainAuto();
    /* รหัสงานเลขรันให้งานใหม่ในโปรเจกต์ที่มีฟิลด์ ID ก่อนบันทึก — ทุกทางที่งานเข้าโปรเจกต์
     * (สร้าง นำเข้า ย้าย ทำซ้ำ คัดลอก) จึงได้เลขเองโดยไม่ต้องไล่แก้ทีละที่
     * ข้อมูลที่มาจากส่วนกลาง (replaceDb) ไม่แตะ เครื่องที่สร้างงานเป็นคนออกเลขเอง */
    if (db && !suppressRemote && assignIds()) dropIndex();
    /* Pre-pilot A — งานเสร็จแล้ว (ทำเสร็จเอง หรือผลอนุมัติปิดงาน) การแจ้ง "เลยกำหนดแล้ว" ของงานนั้นไม่ค้างในกล่องแจ้งเตือน */
    if (db && !suppressRemote && db.notifications) {
      /* ตรวจรอบ 2 (P7) — เดิม filter งานทั้งหมดต่อการแจ้งเตือนหนึ่งรายการ (O(แจ้งเตือน × งาน))
       * ตอนนี้ดัชนีสร้างครั้งเดียวต่อ commit และสร้างเฉพาะเมื่อมีการแจ้ง "เลยกำหนด" ที่ยังไม่อ่านจริง */
      var ixT = null;
      db.notifications.forEach(function (n) {
        if (n.kind === 'overdue' && !n.read && n.taskId) {
          if (!ixT) ixT = index().task;
          var ot = ixT[n.taskId];
          if (ot && ot.completed) n.read = true;
        }
      });
    }
    if (db) fixColors(db);            // ตรวจเทคนิค S3 — สีที่ไม่ใช่สีจริงไม่ถูกบันทึกหรือส่งขึ้น ไม่ว่าจะแก้ผ่านทางไหน
    persist();
    listeners.forEach(function (fn) { fn(); });
  }


  /* ---------- บันทึกการทำงาน ----------
   *
   * แยกเป็นสองชั้นโดยตั้งใจ เพราะตอบคำถามคนละแบบ
   *
   *   stories  — งานชิ้นนี้เปลี่ยนอะไรไปบ้าง อยู่ในหน้ารายละเอียดงาน
   *   audit    — ใครทำอะไรกับระบบ อยู่ในหน้าผู้ดูแล
   *
   * ที่ไม่เอาการแก้งานทุกครั้งมาลง audit เพราะจะท่วมจนหาของสำคัญไม่เจอ
   * audit เก็บเฉพาะเรื่องที่ต้องตอบได้ตอนมีคนถามย้อนหลัง
   * เช่น ใครเปลี่ยนสิทธิ์ใคร ใครลบโปรเจกต์ ใครถูกปิดบัญชีเมื่อไหร่
   */
  var AUDIT_MAX = 2000;    // เก็บเท่าที่จำเป็น ไม่ให้ไฟล์บวมไม่มีที่สิ้นสุด

  /**
   * @param detail       คีย์คำแปล ไม่ใช่ประโยคสำเร็จรูป จะได้อ่านได้ทั้งสองภาษา
   * @param detailParams ค่าแทนที่ในคีย์
   */
  function audit(action, target, detail, detailParams, ref) {
    if (!db.audit) db.audit = [];
    var row = {
      id: uid('a'),
      at: new Date().toISOString(),
      actorId: db.currentUserId,
      action: action,                       // เช่น user.role, project.delete
      target: target || null,               // ชื่อหรือรหัสของสิ่งที่ถูกกระทำ
      detail: detail || null,
      detailParams: detailParams || null
    };
    /* H3 — รหัสของสิ่งที่ถูกกระทำ (ช่องไม่บังคับ) ตัวตรวจการเปลี่ยนสิทธิ์จากไฟล์กลางใช้จับคู่กับการเปลี่ยนจริง
     * ผู้ใช้ = รหัสคน · โปรเจกต์ = รหัสโปรเจกต์ · สมาชิกโปรเจกต์ 'pm:โปรเจกต์|คน' · สมาชิกทีม 'tm:ทีม|คน' */
    if (ref) row.ref = String(ref);
    db.audit.push(row);
    if (db.audit.length > AUDIT_MAX) {
      db.audit = db.audit.slice(-AUDIT_MAX);
    }
  }

  /** รายการบันทึกล่าสุด กรองได้ตามหมวดและตามคน */
  function auditLog(opts) {
    opts = opts || {};
    var rows = (db.audit || []).slice().reverse();
    if (opts.group) {
      rows = rows.filter(function (r) { return r.action.split('.')[0] === opts.group; });
    }
    if (opts.actorId) {
      rows = rows.filter(function (r) { return r.actorId === opts.actorId; });
    }
    if (opts.q) {
      var q = String(opts.q).toLowerCase();
      rows = rows.filter(function (r) {
        return (r.target || '').toLowerCase().indexOf(q) >= 0 ||
               (r.detail || '').toLowerCase().indexOf(q) >= 0 ||
               r.action.toLowerCase().indexOf(q) >= 0;
      });
    }
    return rows.slice(0, opts.limit || 200);
  }

  function auditGroups() {
    var seen = {};
    (db.audit || []).forEach(function (r) { seen[r.action.split('.')[0]] = true; });
    return Object.keys(seen).sort();
  }

  /** ส่งออกเป็น CSV ให้ผู้ตรวจสอบเอาไปเปิดใน Excel ได้ */
  function auditCsv() {
    var head = ['เวลา', 'ผู้ทำ', 'อีเมล', 'การกระทำ', 'เป้าหมาย', 'รายละเอียด'];
    var lines = [head.join(',')];
    (db.audit || []).slice().reverse().forEach(function (r) {
      var u = user(r.actorId);
      lines.push([
        r.at, u ? u.name : '?', u ? u.email : '',
        r.action, r.target || '', r.detail || ''
      ].map(csvCell).join(','));
    });
    return '\uFEFF' + lines.join('\r\n');   // BOM เพื่อให้ Excel อ่านภาษาไทยถูก
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    /* ตรวจเทคนิค S9 — ข้อความที่ขึ้นต้นด้วย = + @ (หรือ - ที่ไม่ใช่ตัวเลขติดลบ) Excel จะรันเป็นสูตร เช่น =HYPERLINK(…)
     * ใส่ ' นำหน้าให้เป็นข้อความ ตัวเลขติดลบ (-5, -1.5) ไม่แตะ parseCsv ถอด ' ออกตอนนำเข้ากลับ */
    if (typeof v === 'string' && (/^[=+@\t\r]/.test(s) || /^-(?![\d.]+$)/.test(s))) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /* ---------- ส่งออก / นำเข้างานเป็น CSV ----------
   *
   * หัวคอลัมน์ใช้ชื่อเดียวกับที่ Asana ส่งออก คนที่ย้ายมาจึงเอาไฟล์จาก Asana
   * มาเข้าที่นี่ได้เลยโดยไม่ต้องแก้หัวตาราง และไฟล์ที่ออกจากที่นี่ก็กลับเข้า Asana ได้
   */
  var CSV_COLS = [
    'Task ID', 'Name', 'Section/Column', 'Assignee', 'Assignee Email',
    'Start Date', 'Due Date', 'Priority', 'Type', 'Completed At',
    'Tags', 'Blocked By', 'Notes', 'Parent task'
  ];

  function projectCsv(projectId) {
    var p = project(projectId);
    if (!p) return '';
    var secName = {};
    p.sections.forEach(function (s) { secName[s.id] = s.name; });

    /* ฟิลด์ที่สร้างเองต่อท้ายหัวตาราง ตัวเลขออกมาตามรูปแบบที่ตั้งไว้ (เช่น ฿1,250.00)
     * เพราะไฟล์นี้มีไว้ให้คนเปิดอ่านใน Excel ไม่ใช่ให้เครื่องคำนวณต่อ */
    var fields = p.fields || [];
    function cellText(t, f) { return fieldText(f, fieldValue(t.id, f.id)); }
    var lines = [CSV_COLS.concat(fields.map(function (f) { return f.name; }))
      .map(csvCell).join(',')];
    /* งานย่อยออกเป็นแถวของตัวเองต่อจากงานหลัก มีชื่องานหลักในคอลัมน์ Parent task (แบบไฟล์ของ Asana) — เดิมหายไปจากไฟล์ทั้งหมด */
    var row = function (t, sec, par, g) {
      var u = user(t.assigneeId);
      var blockers = (t.dependsOn || []).map(function (d) {
        var b = task(d.id);
        return b ? b.name + ' (' + (d.type || 'FS') + ')' : '';
      }).filter(Boolean).join(' · ');
      lines.push([
        t.id, t.name, sec,
        u ? u.name : '', u ? u.email : '',
        t.startOn || '', t.dueOn || '',
        t.priority === 'none' ? '' : t.priority,
        t.type, t.completedAt || '',
        (t.tags || []).join(' · '), blockers, plainText(t.notes), par
      ].concat(fields.map(function (f) { return cellText(t, f); })).map(csvCell).join(','));
      if (g < 8) subtasks(t.id).forEach(function (s) { row(s, '', t.name, g + 1); });
    };
    tasksInProject(projectId).forEach(function (x) { row(x.task, secName[x.membership.sectionId] || '', '', 0); });
    /* ลงบันทึกไว้ด้วย การเอางานทั้งโปรเจกต์ออกไปเป็นไฟล์คือการนำข้อมูลออกนอกระบบ
     * ผู้ดูแลต้องตอบได้ว่าใครเอาอะไรออกไปเมื่อไร */
    audit('project.export', p.name, 'ส่งออก {n} งานเป็น CSV', { n: lines.length - 1 });
    commit();
    return '﻿' + lines.join('\r\n');
  }

  /** แยกบรรทัด CSV ทีละเซลล์ รองรับเครื่องหมายคำพูดและจุลภาคในเนื้อความ */
  function parseCsv(text) {
    var rows = [], row = [], cell = '', q = false;
    text = String(text).replace(/^﻿/, '');
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; }
          else q = false;
        } else cell += c;
        continue;
      }
      if (c === '"') { q = true; continue; }
      if (c === ',') { row.push(cell); cell = ''; continue; }
      if (c === '\r') continue;
      if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
      cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    /* ตรวจเทคนิค S9 — ไฟล์ที่ส่งออกจาก Orbit ใส่ ' นำหน้าค่าที่ขึ้นต้นด้วย = + - @ กันเป็นสูตร Excel นำเข้ากลับแล้วถอดออก */
    rows.forEach(function (r) {
      for (var j = 0; j < r.length; j++) if (/^'[=+\-@]/.test(r[j])) r[j] = r[j].slice(1);
    });
    return rows.filter(function (r) { return r.some(function (v) { return v.trim() !== ''; }); });
  }

  /**
   * นำเข้างานจาก CSV เข้าโปรเจกต์ที่เปิดอยู่
   *
   * ไม่แตะงานเดิมเลย ทุกแถวสร้างเป็นงานใหม่เสมอ
   * เพราะการเดาว่าแถวไหนคืองานเดิมจากชื่ออย่างเดียวเสี่ยงเขียนทับของจริง
   * ถ้ามีชื่อคอลัมน์ Section/Column ที่ยังไม่มีในโปรเจกต์ จะสร้างคอลัมน์ให้ใหม่
   */
  function importTasksCsv(projectId, text) {
    /* 2c — นำเข้าตามการจับคู่ที่เดาจากหัวตาราง (หน้าต่างดูก่อนนำเข้าใช้ importTasksCsvMapped ตรง) */
    return importTasksCsvMapped(projectId, text, csvPreview(projectId, text).guess);
  }
  /* ---------- undo ---------- */

  var undoStack = [];   // อยู่ในหน่วยความจำเท่านั้น ไม่ persist

  /* label คือคีย์คำแปล ไม่ใช่ประโยคสำเร็จรูป — เก็บ params แยกไว้
   * เพื่อให้ข้อความ "ย้อนกลับแล้ว: …" แปลตามภาษาที่คนอ่านตั้งไว้ ไม่ใช่ภาษาตอนที่กด */
  /* ตรวจรอบ 2 (P1 หน่วยความจำ) — เดิมจุดย้อนกลับแต่ละจุดเป็นสตริง JSON ของทั้งก้อน 25 ชุด
   * (2,000 งาน ≈ 1.6 MB ต่อชุด) แก้ 30 ครั้งหน่วยความจำจึงพุ่ง 53 → 165 MB
   * ตอนนี้เก็บเป็นชิ้น: คีย์ระดับบนทีละคีย์ และอาร์เรย์ของวัตถุที่มี id (tasks, stories ฯลฯ) แยกเป็นสตริงต่อรายการ
   * รายการที่ไม่เปลี่ยนจากจุดก่อนหน้าใช้สตริงเดียวกันร่วมกัน จุดย้อนกลับหนึ่งจุดจึงกินเพิ่มเฉพาะส่วนที่ถูกแก้
   * ผลตอนย้อนกลับเหมือนเดิมทุกประการ (ต่อชิ้นกลับเป็น JSON ก้อนเดียวแล้ว parse) */
  var lastPieces = null;
  function encodeDb(d) {
    var prev = lastPieces, keys = Object.keys(d), vals = [], pm = {}, flat = {};
    keys.forEach(function (k) {
      var v = d[k];
      if (Array.isArray(v) && v.length > 20 && v.every(function (x) { return x && typeof x === 'object' && typeof x.id === 'string'; })) {
        var old = prev && prev.maps[k], m = {};
        vals.push(v.map(function (x) {
          var str = JSON.stringify(x), o = old && old[x.id];
          if (o === str) str = o;                 // เนื้อหาเท่าเดิม ใช้สตริงเดิมร่วมกัน
          m[x.id] = str;
          return str;
        }));
        pm[k] = m;
      } else {
        var sv = JSON.stringify(v);
        if (prev && prev.flat[k] === sv) sv = prev.flat[k];
        flat[k] = sv;
        vals.push(sv);
      }
    });
    lastPieces = { maps: pm, flat: flat };
    return { keys: keys, vals: vals };
  }
  function decodeDb(e) {
    return JSON.parse('{' + e.keys.map(function (k, i) {
      var v = e.vals[i];
      return JSON.stringify(k) + ':' + (typeof v === 'string' ? v : '[' + v.join(',') + ']');
    }).join(',') + '}');
  }
  var UNDO_MAX = 25;
  /* หน้าเอกสารพิมพ์แล้วบันทึกเอง ไม่มีจุดย้อนกลับ (ใช้ประวัติเวอร์ชันแทน) แต่จุดย้อนกลับเก็บข้อมูลทั้งก้อน
   * กด Ctrl+Z ย้อนการเปลี่ยนชื่องาน ข้อความที่พิมพ์ในหน้าหลังจากนั้นจึงหายไปด้วย ของทุกคน
   * จดลำดับการบันทึกหน้าไว้ แล้วพาหน้าที่บันทึกหลังจุดย้อนกลับข้ามไปด้วย */
  var editSeq = 0, pageSeq = {}, noteSeq = 0;
  /* ขั้นที่เปลี่ยนสถานะอ่านแล้วเอง — ย้อนแล้วต้องกลับเป็นยังไม่อ่าน */
  var READ_STEPS = { 'อ่านทั้งหมด': 1, 'เก็บการแจ้งเตือนทั้งหมด': 1, 'เก็บการแจ้งเตือน': 1 };
  function keepPagesAcross(prev, seq, label) {
    var pn = prev && isObj(prev.personal) ? prev.personal[db.currentUserId] : null;
    if (pn && noteSeq > (seq || 0) && pn.notepad !== personalOf().notepad) personalOf().notepad = pn.notepad;
    var read = {};
    if (!READ_STEPS[label]) ((prev && prev.notifications) || []).forEach(function (n) { if (n.read) read[n.id] = true; });
    (db.notifications || []).forEach(function (n) { if (read[n.id]) n.read = true; });
    var ids = Object.keys(pageSeq).filter(function (id) { return pageSeq[id] > (seq || 0); });
    if (!prev || !ids.length) return;
    function find(d, id) {
      var hit = null;
      [d].concat(d.projects || []).forEach(function (h) { (h.pages || []).forEach(function (x) { if (x && x.id === id) hit = x; }); });
      return hit;
    }
    ids.forEach(function (id) {
      var a = find(prev, id), b = find(db, id);
      if (!a || !b) return;
      ['title', 'body', 'versions', 'vAt', 'editedBy', 'editedAt', 'imgs'].forEach(function (k) { b[k] = a[k]; });
    });
  }
  function snapshot(label, params) {
    if (batchDepth) return;            // ชุดคำสั่งเดียวกันย้อนกลับได้ในครั้งเดียว
    undoStack.push({ label: label, params: params || null, data: encodeDb(db), seq: ++editSeq });
    while (undoStack.length > UNDO_MAX) undoStack.shift();
    redoStack.length = 0;              // QA-A — ทำอะไรใหม่หลังย้อนกลับ = ล้างประวัติทำซ้ำ
  }

  /* H3 — ย้อนกลับ/ทำซ้ำไม่ลบบันทึกผู้ดูแล (เพิ่มอย่างเดียว) และถ้าการย้อนกลับเปลี่ยนสิทธิ์ ลงบันทึก perm.revert ต่อรายการ
   * ไม่งั้นเครื่องอื่นเห็นสิทธิ์เปลี่ยนโดยไม่มีบันทึกรองรับ (และบันทึกเดิมหาย) แล้วขึ้นการแจ้งเตือนผิด ๆ */
  function permView(d) {
    return { users: d.users || [], removedUsers: d.removedUsers || [], projectMembers: d.projectMembers || [],
             projects: d.projects || [], teams: d.teams || [], audit: d.audit || [] };
  }
  function keepAuditAcross(prev) {
    if (!prev || !db) return;
    var nx = permView(db);
    nx.audit = prev.audit || [];
    var ch = [];
    try { ch = detectPermChanges(permView(prev), nx); } catch (e) { ch = []; }
    db.audit = auditUnion(db.audit, prev.audit);
    ch = ch.filter(function (c) { return c.kind !== 'audit.delete'; });
    if (ch.length > 20) {          // ย้อนการกู้คืนทั้งก้อน — บันทึกเดียวแทนหลายพันรายการ
      audit('system.restore', null, 'ย้อนกลับการเปลี่ยนสิทธิ์ {n} รายการ', { n: ch.length });
      return;
    }
    ch.forEach(function (c) {
      audit('perm.revert', c.name, 'ย้อนกลับการเปลี่ยนสิทธิ์ {k}', { k: c.kind }, c.ref);
    });
  }

  function undo() {
    var s = undoStack.pop();
    if (!s) return null;
    autoQueue.length = 0;
    redoStack.push({ label: s.label, params: s.params, data: encodeDb(db), seq: ++editSeq });   // QA-A
    var me0 = db.currentUserId;                // D1 — ย้อนกลับไม่เปลี่ยนตัวคน
    var prev = db;
    db = decodeDb(s.data);
    if (me0) db.currentUserId = me0;
    keepAuditAcross(prev);
    keepPagesAcross(prev, s.seq, s.label);
    noteGone(prev);
    dropIndex();
    commit();
    lastUndo = { label: s.label, params: s.params };
    return s.label;
  }

  /* QA-A — ทำซ้ำ (Ctrl+Shift+Z / Ctrl+Y): คืนสถานะก่อนที่จะกดย้อนกลับ */
  var redoStack = [];
  function redo() {
    var s = redoStack.pop();
    if (!s) return null;
    autoQueue.length = 0;
    undoStack.push({ label: s.label, params: s.params, data: encodeDb(db), seq: ++editSeq });
    var me0 = db.currentUserId;                // D1
    var prev = db;
    db = decodeDb(s.data);
    if (me0) db.currentUserId = me0;
    keepAuditAcross(prev);
    keepPagesAcross(prev, s.seq, s.label);
    noteGone(prev);
    dropIndex();
    commit();
    lastUndo = { label: s.label, params: s.params };
    return s.label;
  }
  function canRedo() { return redoStack.length > 0; }

  /* คีย์กับค่าแทนที่ของการย้อนกลับครั้งล่าสุด ให้ฝั่งหน้าจอเอาไปแปลเอง */
  var lastUndo = null;
  function undoLabel() { return lastUndo; }

  function canUndo() { return undoStack.length > 0; }
  /** หมายเลขของจุดย้อนกลับล่าสุด (0 = ไม่มี) — ข้อความแจ้งใช้รู้ว่ามีการแก้อื่นทำทีหลังแล้ว */
  function undoMark() { return undoStack.length ? undoStack[undoStack.length - 1].seq : 0; }

  /* ---------- selectors ---------- */

  /* ---------- ดัชนี ----------
   *
   * เดิมทุกการค้นหากวาดทั้งอาเรย์ พอข้อมูลโตถึงหลักพันงาน การวาดหน้าเดียว
   * กลายเป็นการกวาดหลายสิบล้านครั้ง หน้าแรกกับปฏิทินค้างเป็นวินาที
   * ที่แย่กว่านั้นคือมันโตแบบกำลังสอง ยิ่งใช้ไปยิ่งช้าลงเรื่อย ๆ
   *
   * สร้างดัชนีครั้งเดียวแล้วใช้ซ้ำ ทิ้งทุกครั้งที่ commit
   * และมีลายเซ็นความยาวอาเรย์เป็นตาข่ายกันพลาด เผื่อมีที่ไหนแก้ข้อมูลตรง ๆ
   * โดยไม่ผ่าน commit ดัชนีเก็บแต่การอ้างอิงวัตถุเดิม ค่าในฟิลด์จึงสดเสมอ
   */
  var idx = null;

  function dropIndex() { idx = null; }

  function indexSig() {
    return db.tasks.length + '/' + db.memberships.length + '/' + db.projects.length +
           '/' + db.users.length + '/' + db.stories.length +
           '/' + (db.fieldValues || []).length + '/' + (db.projectMembers || []).length +
           '/' + (db.removedUsers || []).length;
  }

  function index() {
    if (idx && idx.sig === indexSig()) return idx;
    var i = {
      sig: '', user: {}, project: {}, task: {},
      memByTask: {}, memByProject: {}, subsByParent: {},
      storyByTask: {}, fvByTask: {}, blockedByMe: {},
      pmByProject: {}, access: {}, types: {}, statuses: {}, teamMem: {}
    };
    db.users.forEach(function (u) { i.user[u.id] = u; });
    /* QA-D — ผู้ใช้ตัวอย่างที่ล้างออกแล้ว: ความเห็น/ประวัติเก่ายังอ่านออกว่าใครทำ */
    (db.removedUsers || []).forEach(function (r) {
      /* D10 — คนจริงที่ผู้ดูแลลบ: ชื่อเดิม + (ลบแล้ว) */
      if (!i.user[r.id]) i.user[r.id] = { id: r.id, name: r.kind === 'removed' && r.name ? r.name + ' ' + L('(ลบแล้ว)') : L('ผู้ใช้ตัวอย่าง (ลบแล้ว)'), email: '', color: '#9ca0a8',
        role: null, active: false, removed: true };
    });
    /* 4a — สมาชิกทีม { teamId: { userId: 'admin'|'member' } } ใช้คำนวณสิทธิ์ที่ได้ผ่านทีม */
    (db.teams || []).forEach(function (tm) {
      var mm = i.teamMem[tm.id] = {};
      (tm.members || []).forEach(function (m) { mm[m.u] = m.role; });
    });
    db.projects.forEach(function (p) {
      i.project[p.id] = p;
      /* 3b — ชนิดงานกำหนดเองและสถานะ รหัสไม่ซ้ำทั้งระบบ งานที่อยู่หลายโปรเจกต์จึงหาชนิดของตัวเองเจอเสมอ */
      (p.types || []).forEach(function (ty) {
        i.types[ty.id] = ty;
        (ty.statuses || []).forEach(function (s, k) { i.statuses[s.id] = { st: s, ty: ty, p: p, k: k }; });
      });
    });
    db.tasks.forEach(function (t) {
      i.task[t.id] = t;
      if (t.parentId) (i.subsByParent[t.parentId] = i.subsByParent[t.parentId] || []).push(t);
      (t.dependsOn || []).forEach(function (d) {
        if (d && d.id) (i.blockedByMe[d.id] = i.blockedByMe[d.id] || []).push(t);
      });
    });
    db.memberships.forEach(function (m) {
      (i.memByTask[m.taskId] = i.memByTask[m.taskId] || []).push(m);
      (i.memByProject[m.projectId] = i.memByProject[m.projectId] || []).push(m);
    });
    db.stories.forEach(function (s) {
      (i.storyByTask[s.taskId] = i.storyByTask[s.taskId] || []).push(s);
    });
    (db.fieldValues || []).forEach(function (v) {
      (i.fvByTask[v.taskId] = i.fvByTask[v.taskId] || {})[v.fieldId] = v;
    });
    (db.projectMembers || []).forEach(function (m) {
      (i.pmByProject[m.projectId] = i.pmByProject[m.projectId] || {})[m.userId] = m;
    });
    i.sig = indexSig();
    idx = i;
    return i;
  }

  function user(id) { return index().user[id] || null; }
  function me() { return user(db.currentUserId); }
  function project(id) { return index().project[id] || null; }
  function task(id) { return index().task[id] || null; }
  function section(projectId, sectionId) {
    var p = project(projectId);
    if (!p) return null;
    return p.sections.filter(function (s) { return s.id === sectionId; })[0] || null;
  }
  function activeProjects() {
    return db.projects.filter(function (p) { return !p.archived; });
  }

  function tasksInProject(projectId) {
    var i = index();
    return (i.memByProject[projectId] || [])
      .map(function (m) {
        var t = i.task[m.taskId];
        return t ? { task: t, membership: m } : null;
      })
      .filter(function (x) { return x && !x.task.parentId; })
      .sort(function (a, b) { return a.membership.position - b.membership.position; });
  }

  function tasksInSection(projectId, sectionId) {
    return tasksInProject(projectId).filter(function (x) {
      return x.membership.sectionId === sectionId;
    });
  }

  function subtasks(taskId) {
    return index().subsByParent[taskId] || [];
  }

  function projectsOfTask(taskId) {
    var i = index();
    return (i.memByTask[taskId] || [])
      .map(function (m) { return { project: i.project[m.projectId], membership: m }; })
      .filter(function (x) { return x.project; });
  }

  /* ความสำคัญเป็นฟิลด์ของโปรเจกต์ ไม่ใช่ฟิลด์ตั้งต้นของงาน (แบบ Asana)
   * ใช้เมื่อ p.usePriority === true หรือยังไม่เคยตั้ง (undefined) และมีงานในโปรเจกต์ที่ตั้งความสำคัญไว้แล้ว
   * ค่าที่เก็บไว้ในงานไม่ถูกลบเมื่อปิดใช้ */
  function projectUsesPriority(p) {
    if (typeof p === 'string') p = project(p);
    if (!p) return false;
    if (p.usePriority === true) return true;
    if (p.usePriority === false) return false;
    var ms = index().memByProject[p.id] || [];
    for (var k = 0; k < ms.length; k++) {
      var t = task(ms[k].taskId);
      if (t && t.priority && t.priority !== 'none') return true;
    }
    return false;
  }

  /** แสดงป้ายความสำคัญของงานนี้ไหม (แถว/การ์ด) — งานนอกโปรเจกต์แสดงเมื่อมีค่า */
  function taskShowsPriority(t) {
    if (!t || !t.priority || t.priority === 'none') return false;
    var hs = projectsOfTask(t.id);
    if (!hs.length) return true;
    return hs.some(function (x) { return x.project.usePriority !== false; });
  }

  function setProjectUsePriority(projectId, on) {
    var p = project(projectId);
    if (!p || !canStructureProject(projectId)) return false;
    snapshot('ตั้งค่าฟิลด์ความสำคัญของโปรเจกต์');
    p.usePriority = !!on;
    commit();
    return true;
  }

  function storiesOfTask(taskId) {
    return (index().storyByTask[taskId] || []).slice()
      .sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; });
  }

  /** จำนวนความเห็น (รวมคำตอบ ไม่นับที่ลบแล้ว) — ตัวนับบนการ์ดบอร์ด ไม่ต้องคัดลอก/เรียงทั้งรายการ */
  function commentCount(taskId) {
    var list = index().storyByTask[taskId] || [], n = 0;
    for (var i = 0; i < list.length; i++) if (list[i].type === 'comment' && !list[i].deleted) n++;
    return n;
  }

  function fieldValue(taskId, fieldId) {
    var fi3 = formulaDefs();          // 3c — ฟิลด์สูตรคำนวณตอนอ่าน
    if (fi3.formulas[fieldId]) { var ft3 = task(taskId); return ft3 ? evalFormula(fi3.formulas[fieldId], ft3, 0) : null; }
    var row = index().fvByTask[taskId];
    var fv = row && row[fieldId];
    return fv ? fv.value : null;
  }

  /** งานที่บล็อกงานนี้อยู่ (ยังไม่เสร็จ) */
  function blockers(taskId) {
    var t = task(taskId);
    if (!t) return [];
    return t.dependsOn
      .map(function (d) { return task(d.id); })
      .filter(function (x) { return x && !x.completed; });
  }

  function isBlocked(taskId) { return blockers(taskId).length > 0; }

  /** งานที่รองานนี้อยู่ */
  function blocking(taskId) {
    return index().blockedByMe[taskId] || [];
  }

  /** จำนวนวันของงาน นับทั้งวันเริ่มและวันจบ งานวันเดียวจึงเท่ากับ 1 ไม่ใช่ 0 */
  function taskDuration(t) {
    if (!t) return null;
    if (!t.startOn && !t.dueOn) return null;
    if (!t.startOn || !t.dueOn) return 1;
    return Math.abs(daysBetween(t.startOn, t.dueOn)) + 1;
  }

  /* ---------- แผนเดิม (baseline) ----------
   *
   * เก็บวันที่ของทุกงานไว้ ณ วันที่กดตั้ง ไว้เทียบว่าตอนนี้หลุดจากแผนเดิมไปเท่าไร
   * เก็บที่ตัวโปรเจกต์ ไม่ใช่ที่มุมมอง เพราะเป็นข้อเท็จจริงร่วมของทีม
   * ไม่ใช่ความชอบส่วนตัวของคนดู
   */
  function setBaseline(projectId) {
    var p = project(projectId);
    if (!p || !mayEditProject(projectId)) return false;
    snapshot('บันทึกแผนเดิม');
    var map = {};
    tasksInProject(projectId).forEach(function (x) {
      var t = x.task;
      if (!t.startOn && !t.dueOn) return;
      map[t.id] = { startOn: t.startOn, dueOn: t.dueOn };
    });
    p.baseline = { at: new Date().toISOString(), tasks: map };
    audit('project.baseline', p.name, 'จำนวนงานที่บันทึก {n}', { n: Object.keys(map).length });
    commit();
    return true;
  }

  function clearBaseline(projectId) {
    var p = project(projectId);
    if (!p || !p.baseline || !mayEditProject(projectId)) return false;
    snapshot('ลบแผนเดิม');
    p.baseline = null;
    audit('project.baselineClear', p.name);
    commit();
    return true;
  }

  /* ---------- จัดตารางอัตโนมัติ ----------
   *
   * มีสามโหมด ตรงกับที่ Asana ให้เลือก เพราะสามแบบนี้ตอบคนละคำถาม
   *
   *   consume  — กินระยะห่าง ขยับเฉพาะตอนที่ชนกันจริง
   *              ระยะที่เว้นไว้ทำหน้าที่เป็นกันชน ถูกกินไปก่อนจนหมดค่อยดันงานถัดไป
   *   maintain — รักษาระยะห่าง ขยับงานที่พึ่งพากันด้วยระยะเท่ากับที่ต้นทางขยับ
   *              ระยะห่างเดิมคงอยู่เป๊ะ ใช้เมื่อระยะนั้นมีความหมาย เช่นรอผลแล็บ 7 วัน
   *   none     — ไม่ขยับอะไรเลย
   *
   * โหมด maintain เลือกได้อีกว่าจะขยับเฉพาะงานที่รออยู่ข้างหน้า
   * หรือขยับงานที่อยู่ข้างหลังด้วย (ดึงงานต้นน้ำตามไปด้วย)
   *
   * ทุกโหมดคงระยะเวลาเดิมของแต่ละงานไว้ คือเลื่อนทั้งแท่ง ไม่ใช่ยืดหรือหด
   * และไม่แตะงานที่ทำเสร็จแล้ว เพราะวันที่ของมันคือสิ่งที่เกิดขึ้นจริงไปแล้ว
   */

  var WORK_DAYS = [
    { id: 'all',     label: 'ทุกวัน (ไม่มีวันหยุด)' },
    { id: 'mon-fri', label: 'จันทร์ – ศุกร์' },
    { id: 'mon-sat', label: 'จันทร์ – เสาร์' }
  ];

  var DEP_SHIFT = [
    { id: 'consume',  label: 'ขยับเฉพาะเมื่อวันชนกัน',
      desc: 'ขยับงานที่รออยู่เฉพาะตอนที่วันชนกันจริง ระยะห่างที่เว้นไว้ทำหน้าที่เป็นกันชน' },
    { id: 'maintain', label: 'รักษาระยะห่าง',
      desc: 'ขยับงานที่พึ่งพากันด้วยระยะเท่ากับที่งานต้นทางขยับ ระยะห่างเดิมคงอยู่เท่าเดิม' },
    { id: 'none',     label: 'ไม่ขยับ',
      desc: 'ปล่อยให้วันของงานอื่นอยู่ที่เดิม แม้จะทับซ้อนกับงานที่เพิ่งเลื่อน' }
  ];

  /* ตรวจเทคนิค B1 — วันหยุดราชการอยู่ที่เดียว ใช้ทั้งการเลื่อนงานที่รออยู่ วันทำงาน และหน้าภาระงาน
   * เดิมตารางนี้อยู่ใน sprint4b.js ใช้แค่หน้าภาระงาน ตัวเลื่อนวันจึงข้ามแค่เสาร์อาทิตย์
   * ค่าเริ่มต้นคือวันหยุดไทยปี 2026–2027 (รวมวันชดเชย) ผู้ดูแลแก้/เพิ่มปีถัดไปได้ที่ ตั้งค่า → ทั่วไป
   * เก็บใน db.settings.holidays { 'YYYY-MM-DD': ชื่อ } — ไม่มีช่องนี้ = ใช้ค่าเริ่มต้น, {} = ไม่ใช้วันหยุด */
  var TH_HOLIDAYS = {
    '2026-01-01': 'วันขึ้นปีใหม่', '2026-01-02': 'วันหยุดพิเศษ', '2026-03-03': 'วันมาฆบูชา', '2026-04-06': 'วันจักรี',
    '2026-04-13': 'วันสงกรานต์', '2026-04-14': 'วันสงกรานต์', '2026-04-15': 'วันสงกรานต์', '2026-05-01': 'วันแรงงาน',
    '2026-05-04': 'วันฉัตรมงคล', '2026-06-01': 'ชดเชยวันวิสาขบูชา', '2026-06-03': 'วันเฉลิมฯ สมเด็จพระราชินี',
    '2026-07-28': 'วันเฉลิมฯ ร.10', '2026-07-29': 'วันอาสาฬหบูชา', '2026-07-30': 'วันเข้าพรรษา', '2026-08-12': 'วันแม่แห่งชาติ',
    '2026-10-13': 'วันคล้ายวันสวรรคต ร.9', '2026-10-23': 'วันปิยมหาราช', '2026-12-07': 'ชดเชยวันพ่อแห่งชาติ',
    '2026-12-10': 'วันรัฐธรรมนูญ', '2026-12-31': 'วันสิ้นปี',
    '2027-01-01': 'วันขึ้นปีใหม่', '2027-02-22': 'ชดเชยวันมาฆบูชา', '2027-04-06': 'วันจักรี', '2027-04-13': 'วันสงกรานต์',
    '2027-04-14': 'วันสงกรานต์', '2027-04-15': 'วันสงกรานต์', '2027-05-03': 'ชดเชยวันแรงงาน', '2027-05-04': 'วันฉัตรมงคล',
    '2027-05-20': 'วันวิสาขบูชา', '2027-06-03': 'วันเฉลิมฯ สมเด็จพระราชินี', '2027-07-19': 'วันอาสาฬหบูชา',
    '2027-07-20': 'วันเข้าพรรษา', '2027-07-28': 'วันเฉลิมฯ ร.10', '2027-08-12': 'วันแม่แห่งชาติ',
    '2027-10-13': 'วันคล้ายวันสวรรคต ร.9', '2027-10-25': 'ชดเชยวันปิยมหาราช', '2027-12-06': 'ชดเชยวันพ่อแห่งชาติ',
    '2027-12-10': 'วันรัฐธรรมนูญ', '2027-12-31': 'วันสิ้นปี'
  };
  function holidayMap() {
    var h = db && db.settings && db.settings.holidays;
    return h && typeof h === 'object' && !Array.isArray(h) ? h : TH_HOLIDAYS;
  }
  /** ชื่อวันหยุดของวันนั้น หรือ '' ถ้าไม่ใช่วันหยุด */
  function holidayName(iso) {
    var h = holidayMap();
    return Object.prototype.hasOwnProperty.call(h, iso) ? String(h[iso] || L('วันหยุด')) : '';
  }
  /** วันหยุดทั้งหมดเป็นข้อความ บรรทัดละ "YYYY-MM-DD ชื่อ" เรียงตามวัน (ใช้ในช่องแก้ของผู้ดูแล) */
  function holidaysText() {
    var h = holidayMap();
    return Object.keys(h).sort().map(function (k) { return k + ' ' + h[k]; }).join('\n');
  }
  /** ผู้ดูแลตั้งวันหยุดจากข้อความ บรรทัดละ "YYYY-MM-DD ชื่อ" (ปี พ.ศ. ได้) ว่างทั้งหมด = กลับไปใช้ค่าเริ่มต้น
   *  คืน { ok, n, bad: [บรรทัดที่อ่านไม่ออก] } */
  function setHolidays(text) {
    if (!isAdmin()) return denied('admin');
    var out = {}, bad = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var s = line.trim();
      if (!s) return;
      var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})\s*(.*)$/);
      var y = m ? +m[1] : 0;
      if (y > 2400) y -= 543;
      var d = m ? new Date(y, +m[2] - 1, +m[3]) : null;
      if (!d || d.getFullYear() !== y || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) { bad.push(s.slice(0, 60)); return; }
      out[iso(d)] = String(m[4] || '').trim().slice(0, 60) || 'วันหยุด';
    });
    if (bad.length) return { ok: false, n: 0, bad: bad };
    snapshot('ตั้งวันหยุด');
    db.settings = db.settings || {};
    if (Object.keys(out).length) db.settings.holidays = out;
    else delete db.settings.holidays;
    audit('settings.holidays', null, String(Object.keys(out).length));
    commit();
    return { ok: true, n: Object.keys(out).length, bad: [] };
  }

  function isWorkday(iso, mode) {
    if (!mode || mode === 'all') return true;
    var d = new Date(iso + 'T00:00:00').getDay();       // 0 = อาทิตย์
    if (mode === 'mon-fri' && !(d >= 1 && d <= 5)) return false;
    if (mode === 'mon-sat' && !(d >= 1 && d <= 6)) return false;
    return !holidayName(iso);                             // B1 — วันหยุดราชการไม่ใช่วันทำงาน
  }

  /** เลื่อนไปวันทำงานถัดไป ถ้าวันที่ให้มาเป็นวันหยุด */
  function nextWorkday(iso, mode) {
    var d = iso, guard = 0;
    while (!isWorkday(d, mode) && guard++ < 14) d = addDays(d, 1);
    return d;
  }

  function requiredShift(pred, succ, type) {
    var ps = pred.startOn || pred.dueOn;
    var pe = pred.dueOn || pred.startOn;
    var ss = succ.startOn || succ.dueOn;
    var se = succ.dueOn || succ.startOn;
    if (!ps || !ss) return 0;
    if (type === 'SS') return daysBetween(ss, ps);              // เริ่มพร้อมกันหรือหลัง
    if (type === 'FF') return daysBetween(se, pe);              // จบพร้อมกันหรือหลัง
    if (type === 'SF') return daysBetween(se, ps);              // จบหลังงานก่อนเริ่ม
    return daysBetween(ss, addDays(pe, 1));                     // FS: เริ่มหลังงานก่อนจบ
  }

  /** เลื่อนงานทั้งแท่งไปกี่วัน แล้วหลบวันหยุดถ้าโปรเจกต์กำหนดวันทำงานไว้ */
  function slide(t, days, work) {
    if (!days) return false;
    var s = t.startOn ? addDays(t.startOn, days) : null;
    var d = t.dueOn ? addDays(t.dueOn, days) : null;
    if (work && work !== 'all') {
      /* หลบทั้งแท่งไปพร้อมกัน ไม่ยืดงาน ถ้าเลื่อนแค่ปลายด้านเดียวระยะเวลาจะเพี้ยน */
      var anchor = s || d;
      var moved = daysBetween(anchor, nextWorkday(anchor, work));
      if (moved) {
        if (s) s = addDays(s, moved);
        if (d) d = addDays(d, moved);
      }
    }
    t.startOn = s;
    t.dueOn = d;
    return true;
  }

  /**
   * @param startId  งานที่ผู้ใช้เพิ่งเลื่อน
   * @param delta    เลื่อนไปกี่วัน (บวก = ไปข้างหน้า) ใช้เฉพาะโหมด maintain
   * @param opts     { mode, scope, workDays }
   * @returns        รายชื่อ id ของงานที่ถูกขยับตาม
   */
  /* โหมดกินระยะห่าง: ไล่จากต้นสายไปปลายสาย งานหนึ่งดันตัวที่ตามหลังมันหลังจากทุกงานที่มันรอนิ่งแล้ว จึงผ่านงานละครั้งเดียว
   * (งานที่รอสองสาย ได้วันตามสายที่ยาวกว่า) เส้นที่ย้อนกลับไปหางานที่ผ่านไปแล้ว = ลำดับวน ข้าม ไม่งั้นดันกันเองไม่จบ */
  function pushChain(startId, work, writable, moved) {
    var waits = {};
    db.tasks.forEach(function (t) {
      if (t.completed || t.id === startId) return;
      var had = {};
      (t.dependsOn || []).forEach(function (d) {
        if (had[d.id]) return;
        had[d.id] = true;
        (waits[d.id] = waits[d.id] || []).push({ t: t, type: d.type || 'FS' });
      });
    });
    var order = [], met = {}, path = [{ id: startId, i: 0 }];
    met[startId] = true;
    while (path.length) {
      var top = path[path.length - 1], nx = (waits[top.id] || [])[top.i++];
      if (!nx) { order.push(path.pop().id); continue; }
      if (!met[nx.t.id]) { met[nx.t.id] = true; path.push({ id: nx.t.id, i: 0 }); }
    }
    var past = {};
    order.reverse().forEach(function (id) {
      past[id] = true;
      var cur = (id === startId || moved[id]) && task(id);
      if (!cur) return;
      (waits[id] || []).forEach(function (w) {
        if (past[w.t.id] || !writable(w.t)) return;
        var by = requiredShift(cur, w.t, w.type);
        if (by > 0 && slide(w.t, by, work)) moved[w.t.id] = true;
      });
    });
  }

  function autoSchedule(startId, delta, opts) {
    opts = opts || {};
    var mode = opts.mode || 'consume';
    if (mode === 'none') return [];
    var scope = opts.scope || 'downstream';
    var work = opts.workDays || 'all';
    /* ตรวจความปลอดภัย M2 รอบสอง — ต้องแก้งานต้นทางได้ และงานที่ถูกดันตามต้องเป็นงานที่แก้ได้ด้วย
     * (เดิมดันวันของงานในโปรเจกต์ที่ดูได้อย่างเดียวหรือมองไม่เห็นได้) ไม่เด้งข้อความ — การลากงานต้นทางแจ้งไปแล้ว */
    var free = trusted();
    if (!free && !can('write', startId)) return [];
    var writable = function (t) { return free || can('write', t.id); };

    var moved = {}, guard = 0;
    var queue = mode === 'consume' ? [] : [startId];
    var seen = {};
    seen[startId] = true;
    if (mode === 'consume') pushChain(startId, work, writable, moved);

    while (queue.length && guard++ < 20000) {
      var id = queue.shift();
      var cur = task(id);
      if (!cur) continue;

      /* eslint-disable no-loop-func */
      /* งานที่รอ id นี้อยู่ = อยู่ข้างหน้า */
      db.tasks.forEach(function (t) {
        if (t.completed || t.id === startId || !writable(t)) return;
        var dep = (t.dependsOn || []).filter(function (d) { return d.id === id; })[0];
        if (!dep) return;
        /* โหมดรักษาระยะห่างขยับด้วยระยะคงที่ ถ้างานหนึ่งรอสองงานที่อยู่ในสายเดียวกัน
         * แล้วขยับซ้ำ มันจะเลื่อนไปไกลเป็นสองเท่า จึงต้องขยับได้ครั้งเดียวต่อรอบ */
        if (moved[t.id] || !delta) return;
        if (slide(t, delta, work)) moved[t.id] = true;
        if (!seen[t.id]) { seen[t.id] = true; queue.push(t.id); }
      });

      /* งานที่ id นี้รออยู่ = อยู่ข้างหลัง ขยับเฉพาะโหมดรักษาระยะห่างแบบทั้งสองทาง */
      if (scope === 'all') {
        (cur.dependsOn || []).forEach(function (d) {
          var b = task(d.id);
          if (!b || b.completed || b.id === startId || moved[b.id] || !writable(b)) return;
          if (slide(b, delta, work)) { moved[b.id] = true; }
          if (!seen[b.id]) { seen[b.id] = true; queue.push(b.id); }
        });
      }
      /* eslint-enable no-loop-func */
    }

    var list = Object.keys(moved);
    if (list.length) commit();
    return list;
  }

  /** เห็นงานนี้ได้ไหม
   *
   * กติกาเดียวกับ can() คือถ้างานอยู่หลายโปรเจกต์ เห็นได้โปรเจกต์เดียวก็พอ
   * งานที่ไม่ได้อยู่โปรเจกต์ไหนเลยถือว่าเห็นได้ ส่วนงานย่อยไม่ได้ผูกกับโปรเจกต์เอง
   * จึงต้องยึดตามงานแม่ ไม่งั้นงานย่อยของโปรเจกต์ปิดจะโผล่ในค้นหาและปฏิทิน
   */
  /** เป็นคู่กรณีของงานนี้ไหม — ถูกมอบหมาย เป็นคนสร้าง หรือเป็นผู้ติดตาม */
  function isTaskParticipant(taskId, userId) {
    var uid2 = userId || db.currentUserId;
    var t = task(taskId);
    if (!t) return false;
    return t.assigneeId === uid2 || t.createdBy === uid2 ||
           (t.followers || []).indexOf(uid2) >= 0;
  }

  function canSeeTask(taskId, depth) {
    /* คู่กรณีของงานเห็นงานของตัวเองได้เสมอ แม้งานจะอยู่ในโปรเจกต์ปิดที่ตัวเองไม่ได้เป็นสมาชิก
     * เป็นกติกาเดียวกับ Asana ถ้าซ่อนจะเกิดงานผี คือถูกสั่งงานแต่เปิดไม่ได้
     * และไม่มีใครรู้ว่าทำไมงานไม่เดิน — เห็นได้เฉพาะตัวงาน ไม่ได้เห็นทั้งโปรเจกต์
     * กดเข้าโปรเจกต์ยังโดนเด้งออกเหมือนเดิม */
    if (isTaskParticipant(taskId)) return true;

    var ms = index().memByTask[taskId];
    if (ms && ms.length) {
      return ms.some(function (m) { return !!projectAccess(m.projectId); });
    }
    var t = task(taskId);
    if (t && t.parentId && (depth || 0) < 8) return canSeeTask(t.parentId, (depth || 0) + 1);
    /* ไม่อยู่โปรเจกต์ไหนเลย = งานส่วนตัว เห็นเฉพาะคู่กรณี ซึ่งตรวจไปแล้วข้างบน
     * เดิมคืน true ทำให้งานที่สร้างจากงานของฉันโผล่ในค้นหาและปฏิทินของทุกคน */
    return false;
  }

  function myTasks(userId) {
    var t = today();
    var buckets = { overdue: [], today: [], upcoming: [], later: [], nodate: [] };
    db.tasks.forEach(function (item) {
      if (item.assigneeId !== userId || item.completed) return;
      if (!canSeeTask(item.id)) return;
      if (!item.dueOn) { buckets.nodate.push(item); return; }
      if (item.dueOn < t) buckets.overdue.push(item);
      else if (item.dueOn === t) buckets.today.push(item);
      else if (item.dueOn <= addDays(t, 7)) buckets.upcoming.push(item);
      else buckets.later.push(item);
    });
    Object.keys(buckets).forEach(function (k) {
      buckets[k].sort(function (a, b) {
        return (a.dueOn || '9999') < (b.dueOn || '9999') ? -1 : 1;
      });
    });
    return buckets;
  }

  /* ค้นหา
   *
   * เดิมดูแค่ชื่อกับรายละเอียด ซึ่งพอมีงานหลายพันแล้วหาไม่เจอ
   * เพราะคนจำชื่องานเป๊ะ ๆ ไม่ได้ แต่จำได้ว่า "งานของคุณมานี" หรือ "อยู่ในโปรเจกต์สบู่"
   *
   * ให้คะแนนแทนการกรองล้วน ๆ ชื่อที่ตรงเป๊ะต้องมาก่อนงานที่บังเอิญมีคำนั้นในรายละเอียด
   * และงานที่ทำเสร็จแล้วถูกลดคะแนนให้ไปอยู่ท้าย เพราะคนค้นหามักหาสิ่งที่ยังทำอยู่
   */
  /* Sprint 3 — ค้นในหน้าเอกสารและข้อความโปรเจกต์ (นอกจากงาน)
   * เห็นเฉพาะของโปรเจกต์ที่คนค้นเข้าถึงได้ (visibleProjects) กับหน้าเดี่ยวที่ตัวเองเห็น (myPages)
   * ค้นแบบข้อความตรง ๆ ไม่รองรับตัวดำเนินการเหมือนค้นงาน */
  function searchDocs(q) {
    var needle = String(q || '').trim().toLowerCase();
    if (!needle) return [];
    function hit(s) { return plainText(s, true).toLowerCase().indexOf(needle) >= 0; }
    /* ข้อความตัวอย่างรอบคำที่ค้นเจอ (ไม่มี = ค้นเจอที่ชื่ออย่างเดียว) */
    function snip(text) {
      var p = plainText(text, true).replace(/\s+/g, ' '), i = p.toLowerCase().indexOf(needle);
      if (i < 0) return '';
      var a = Math.max(0, i - 30), e = Math.min(p.length, i + needle.length + 60);
      return (a ? '…' : '') + p.slice(a, e) + (e < p.length ? '…' : '');
    }
    var out = [];
    visibleProjects().forEach(function (p) {
      (p.pages || []).forEach(function (pg) {
        if (hit(pg.title) || hit(pg.body)) out.push({ kind: 'page', id: pg.id, title: pg.title || '', project: p, snip: snip(pg.body) });
      });
      (p.statusLog || []).slice().reverse().forEach(function (s) {       // Sprint 4c - ค้นเจอจากรายงานสถานะของโปรเจกต์
        var body = (s.blocks || []).map(function (b) { return (b.title || '') + ' ' + (b.text || ''); }).join(' ') || s.text || '';
        if (hit(s.title) || hit(body)) out.push({ kind: "status", id: s.id, title: s.title || "", project: p, snip: snip(body), at: s.at });
      });
      (p.messages || []).forEach(function (m) {
        if (hit(m.title) || hit(m.body)) out.push({ kind: 'message', id: m.id, title: m.title || String(m.body || '').split('\n')[0].slice(0, 60), project: p, snip: snip(m.body) });
      });
    });
    myPages().forEach(function (pg) {
      if (hit(pg.title) || hit(pg.body)) out.push({ kind: 'page', id: pg.id, title: pg.title || '', project: null, snip: snip(pg.body) });
    });
    return out.slice(0, 30);
  }

  function search(q) {
    /* 2c — ตัวค้นหาตัวเดียวกับค้นหาขั้นสูง (searchAdv) รองรับ "วลี" a | b -คำ คำ* ( ) และรหัสงาน */
    return searchAdv({ q: q, limit: 60 });
  }

  /* ---------- หน้าแรก ---------- */

  /** งานที่ฉันมอบหมายให้คนอื่น
   *
   * นับเฉพาะงานที่เราเป็นคนสร้างและมอบให้คนอื่น งานที่มอบให้ตัวเองอยู่ใน
   * "งานของฉัน" อยู่แล้ว ถ้านับซ้ำหน้าแรกจะอ่านแล้วสับสนว่าตกลงมีกี่งาน
   */
  function assignedByMe(userId) {
    var uid2 = userId || db.currentUserId;
    var t = today();
    var soon = addDays(t, 7);
    var b = { week: [], upcoming: [], overdue: [], completed: [] };

    db.tasks.forEach(function (x) {
      if (x.createdBy !== uid2) return;
      if (!x.assigneeId || x.assigneeId === uid2) return;
      if (!canSeeTask(x.id)) return;
      if (x.completed) { b.completed.push(x); return; }
      if (x.dueOn && x.dueOn < t) b.overdue.push(x);
      else if (x.dueOn && x.dueOn <= soon) b.week.push(x);
      else b.upcoming.push(x);
    });

    ['week', 'upcoming', 'overdue'].forEach(function (k) {
      b[k].sort(function (a, c) { return (a.dueOn || '9999') < (c.dueOn || '9999') ? -1 : 1; });
    });
    b.completed.sort(function (a, c) {
      return (a.completedAt || '') < (c.completedAt || '') ? 1 : -1;
    });
    return b;
  }

  /** งานของฉันที่เพิ่งทำเสร็จ เรียงใหม่สุดก่อน */
  function myCompleted(userId, limit) {
    return db.tasks
      .filter(function (x) {
        return x.completed && x.assigneeId === userId && canSeeTask(x.id);
      })
      .sort(function (a, c) { return (a.completedAt || '') < (c.completedAt || '') ? 1 : -1; })
      .slice(0, limit || 12);
  }

  /** จำนวนงานที่ยังไม่เสร็จและใกล้ครบกำหนด (วันนี้ถึง 7 วันข้างหน้า) ในโปรเจกต์ ใช้บนการ์ดหน้าแรก
   *  Sprint 1C — ไม่นับงานเลยกำหนดแล้ว เดิมรวมกันจนโปรเจกต์ที่เลยกำหนด 6 จาก 7 งานขึ้นว่า "ใกล้ครบกำหนด 7"
   *  งานเลยกำหนดนับแยกที่ overdueCount */
  function overdueCount(projectId) {
    var td = today(), n = 0;
    tasksInProject(projectId).forEach(function (x) {
      if (!x.task.completed && x.task.dueOn && x.task.dueOn < td) n++;
    });
    return n;
  }
  function dueSoonCount(projectId) {
    var lim = addDays(today(), 7), td = today(), n = 0;
    tasksInProject(projectId).forEach(function (x) {
      if (!x.task.completed && x.task.dueOn && x.task.dueOn >= td && x.task.dueOn <= lim) n++;
    });
    return n;
  }

  /** ตัวเลขสรุปบนหัวหน้าแรก นับเฉพาะงานที่เห็นได้ */
  function homeStats(userId) {
    var uid2 = userId || db.currentUserId;
    var t = today();
    var weekAgo = addDays(t, -6);
    var soon = addDays(t, 7);
    var doneWeek = 0, overdue = 0, dueWeek = 0;

    db.tasks.forEach(function (x) {
      if (x.assigneeId !== uid2) return;
      if (!canSeeTask(x.id)) return;
      if (x.completed) {
        if (x.completedAt && x.completedAt >= weekAgo) doneWeek++;
        return;
      }
      if (!x.dueOn) return;
      if (x.dueOn < t) overdue++;
      else if (x.dueOn <= soon) dueWeek++;
    });

    /* เพื่อนร่วมงาน = คนที่ถืองานอยู่ในโปรเจกต์ที่เราเข้าถึงได้
     * ไม่ใช่จำนวนคนทั้งบริษัท ไม่งั้นตัวเลขนี้จะเท่ากันทุกคนและไม่มีความหมาย */
    var mates = {};
    var projs = visibleProjects(uid2);
    projs.forEach(function (p) {
      tasksInProject(p.id).forEach(function (x) {
        var a = x.task.assigneeId;
        if (a && a !== uid2 && user(a)) mates[a] = 1;
      });
    });

    return {
      doneWeek: doneWeek, overdue: overdue, dueWeek: dueWeek,
      collaborators: Object.keys(mates).length,
      projects: projs.length
    };
  }

  /* ---------- งานส่วนตัว (ไม่อยู่ในโปรเจกต์ไหน) ----------
   *
   * งานที่สร้างจากงานของฉันโดยไม่ใส่โปรเจกต์ เห็นได้เฉพาะคนสร้าง ผู้รับผิดชอบ และผู้ติดตาม
   * แบบเดียวกับ Asana — ตัดสินที่งานต้นทาง (root) เพราะงานย่อยไม่ได้ผูกกับโปรเจกต์เอง
   * "ทำให้เป็นสาธารณะ" = เพิ่มเข้าโปรเจกต์ (addTaskToProject) ไม่มีธงแยกให้หลุดกันได้ */
  function rootOf(t) {
    var cur = t, guard = 0;
    while (cur && cur.parentId && guard++ < 20) {
      var up = task(cur.parentId);
      if (!up) break;
      cur = up;
    }
    return cur;
  }

  function isPrivate(taskId) {
    var t = task(taskId);
    if (!t) return false;
    var r = rootOf(t);
    return !(index().memByTask[r.id] || []).length;
  }

  /* ======================================================================
   * ของส่วนตัวของแต่ละคน (ชิ้นงาน 2a)
   *
   * งานของฉัน (เซกชัน ลำดับ มุมมอง) หน้าแรก (วิดเจ็ต) กล่องแจ้งเตือน (เรียง ความหนาแน่น)
   * และสมุดโน้ต เก็บใน db.personal[userId] ไม่ใช่ localStorage
   * เพราะในโหมดทีมคนเดียวกันเปิดจากหลายเครื่อง ของที่จัดไว้ต้องตามไปด้วย
   * เก็บแต่รหัสกับตัวเลข ไม่คัดลอกตัวงาน ไฟล์กลางจึงโตตามจำนวนงานที่จัดเท่านั้น
   *
   *   mt.secs   [{ id, name }]  ลำดับเซกชัน — 'recent' คือ "เพิ่งได้รับมอบหมาย" ลบไม่ได้
   *             name ว่าง = ใช้ชื่อมาตรฐานตามภาษา
   *   mt.place  { taskId: [sectionId, position, ms] }  งานที่จัดลงเซกชันแล้ว
   *             ใช้ได้เฉพาะเมื่อ ms >= เวลาที่งานถูกมอบหมายครั้งล่าสุด (task.assignedAt)
   *             งานที่ถูกมอบหมายใหม่จึงกลับไป "เพิ่งได้รับมอบหมาย" เองไม่ว่าจะมาทางไหน
   *             (แผงงาน แก้หลายงาน กฎ มอบสำเนา งานติดตามผล งานทำซ้ำ โอนงาน นำเข้า)
   *   mt.seen   { taskId: ms }  เปิดดูแล้วหลังได้รับมอบหมาย — ไม่มีจุดสีฟ้า
   *   mt.view   มุมมอง ตัวกรอง เรียง จัดกลุ่ม บันทึกเองทุกครั้งที่เปลี่ยน
   *   home      [{ w, full }]  วิดเจ็ตหน้าแรกตามลำดับ  null = ค่าเริ่มต้น
   *   inbox     { sort, dense }
   *   notepad   ข้อความในสมุดโน้ตส่วนตัว
   *   pv        { projectId: มุมมองที่ทำงานอยู่ (เฉพาะคีย์ที่ต่างจากค่าเริ่มต้น) }  (2b)
   *   cal       { mode, weekends, colorBy } ของปฏิทินรวม  null = ค่าเริ่มต้น  (2b)
   * ====================================================================== */
  var MT_RECENT = 'recent';
  var NOTEPAD_MAX = 20000;

  function defaultMtView() {
    return { mode: 'list', group: 'sections', sort: 'manual', dir: 'asc',
             show: 'open', due: 'any', project: '', cal: 'week', appr: '' };    // appr — Sprint 2B
  }

  function blankPersonal() {
    return {
      mt: {
        /* รหัสคงที่ ไม่สุ่ม — สองเครื่องสร้างพร้อมกันในโหมดทีมแล้วยังได้เซกชันชุดเดียวกัน */
        secs: [
          { id: MT_RECENT, name: '' },
          { id: 'today', name: 'ทำวันนี้' },
          { id: 'next', name: 'ทำสัปดาห์หน้า' },
          { id: 'later', name: 'ทำทีหลัง' }
        ],
        place: {}, seen: {}, view: defaultMtView()
      },
      home: null,
      inbox: { sort: 'new', dense: false },
      notepad: '', pv: {}, cal: null, searches: [],
      auto: [], autoRuns: []           // 3a — อัตโนมัติของงานของฉัน
    };
  }

  function isObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }

  function normalizePersonal(p) {
    var b = blankPersonal();
    if (!isObj(p)) return b;
    if (!isObj(p.mt)) p.mt = b.mt;
    var mt = p.mt;
    mt.secs = Array.isArray(mt.secs)
      ? mt.secs.filter(function (s, i, a) {
          return s && s.id && a.map(function (x) { return x && x.id; }).indexOf(s.id) === i;
        })
      : b.mt.secs;
    if (!mt.secs.some(function (s) { return s.id === MT_RECENT; })) mt.secs.unshift({ id: MT_RECENT, name: '' });
    mt.secs.forEach(function (s) { if (typeof s.name !== 'string') s.name = ''; });
    if (!isObj(mt.place)) mt.place = {};
    if (!isObj(mt.seen)) mt.seen = {};
    if (!isObj(mt.view)) mt.view = {};
    var dv = defaultMtView();
    Object.keys(dv).forEach(function (k) { if (!(k in mt.view)) mt.view[k] = dv[k]; });
    if (!Array.isArray(p.home)) p.home = null;
    if (!isObj(p.inbox)) p.inbox = b.inbox;
    if (typeof p.notepad !== 'string') p.notepad = '';
    if (!isObj(p.pv)) p.pv = {};
    if (!isObj(p.cal)) p.cal = null;
    p.searches = Array.isArray(p.searches) ? p.searches.filter(function (s) { return isObj(s) && s.id; }) : [];
    p.searches.forEach(function (s) {
      if (typeof s.name !== 'string' || !s.name) s.name = 'การค้นหา';
      if (typeof s.q !== 'string') s.q = '';
      if (!Array.isArray(s.conds)) s.conds = [];
      if (s.mode !== 'calendar') s.mode = 'list';
    });
    p.auto = Array.isArray(p.auto) ? p.auto.filter(function (a) { return isObj(a) && a.id; }) : [];
    p.auto.forEach(normalizeAuto);
    p.autoRuns = Array.isArray(p.autoRuns) ? p.autoRuns.slice(-50) : [];
    return p;
  }

  /** ล้างรหัสที่ไม่มีความหมายแล้ว (งานถูกลบ ไม่ได้เป็นของคนนี้แล้ว เซกชันถูกลบ) ทำตอนโหลด */
  function prunePersonal(d) {
    var tasks = {}, users = {}, projs = {};
    d.projects.forEach(function (p) { projs[p.id] = true; });
    d.tasks.forEach(function (t) { tasks[t.id] = t; });
    d.users.forEach(function (u) { users[u.id] = true; });
    Object.keys(d.personal).forEach(function (who) {
      if (!users[who]) { delete d.personal[who]; return; }
      var p = d.personal[who] = normalizePersonal(d.personal[who]);
      var secIds = {};
      p.mt.secs.forEach(function (s) { secIds[s.id] = true; });
      Object.keys(p.mt.place).forEach(function (tid) {
        var t = tasks[tid], e = p.mt.place[tid];
        if (!t || t.assigneeId !== who || !Array.isArray(e) || !secIds[e[0]]) delete p.mt.place[tid];
      });
      Object.keys(p.mt.seen).forEach(function (tid) {
        var t = tasks[tid];
        if (!t || t.assigneeId !== who || t.completed) delete p.mt.seen[tid];
      });
      Object.keys(p.pv).forEach(function (pid) { if (!projs[pid]) delete p.pv[pid]; });
    });
  }

  /** ของส่วนตัวของคนหนึ่ง สร้างให้ถ้ายังไม่มี (ยังไม่ commit — ผู้เรียกที่แก้ข้อมูลจะ commit เอง) */
  function personalOf(userId) {
    var who = userId || db.currentUserId;
    if (!who || !user(who)) return blankPersonal();
    if (!isObj(db.personal)) db.personal = {};
    if (!db.personal[who]) db.personal[who] = blankPersonal();
    return db.personal[who];
  }

  function assignedMs(t) {
    var n = t && t.assignedAt ? Date.parse(t.assignedAt) : 0;
    return isNaN(n) ? 0 : n;
  }

  /** ที่ที่จัดไว้ยังใช้ได้ไหม — ถูกมอบหมายใหม่หลังจัด ถือว่าเป็นงานเข้าใหม่ */
  function validPlace(st, t) {
    var e = st.mt.place[t.id];
    if (!Array.isArray(e)) return null;
    if ((e[2] || 0) < assignedMs(t)) return null;
    if (!st.mt.secs.some(function (s) { return s.id === e[0]; })) return null;
    return e;
  }

  function mtSectionOf(t, userId) {
    var e = validPlace(personalOf(userId), t);
    return e ? e[0] : MT_RECENT;
  }

  /** จุดสีฟ้า — งานที่คนอื่นเพิ่งมอบให้ และยังไม่เคยเปิดดูหรือจัดเข้าเซกชันเอง */
  function mtIsNew(taskId, userId) {
    var who = userId || db.currentUserId;
    var t = task(taskId);
    if (!t || t.assigneeId !== who || t.completed) return false;
    if (!t.assignedAt || !t.assignedBy || t.assignedBy === who) return false;
    var st = personalOf(who);
    if ((st.mt.seen[t.id] || 0) >= assignedMs(t)) return false;
    var e = validPlace(st, t);
    return !e || e[0] === MT_RECENT;
  }

  /** เปิดงานแล้ว จุดสีฟ้าหาย — ไม่ snapshot เพราะไม่ใช่สิ่งที่คนอยากกดย้อนกลับ */
  function mtMarkSeen(taskId) {
    if (!mtIsNew(taskId)) return false;
    personalOf().mt.seen[taskId] = Date.now();
    commit();
    return true;
  }

  /** ลืมที่ที่จัดไว้ของคนเดิม ตอนงานเปลี่ยนมือ — กันรหัสค้างในไฟล์กลาง */
  function mtForget(taskId, userId) {
    var st = userId && db.personal && db.personal[userId];
    if (!st || !st.mt) return;
    delete st.mt.place[taskId];
    delete st.mt.seen[taskId];
  }

  /** รอบใหม่ของงานทำซ้ำไปอยู่เซกชันเดียวกับรอบก่อน ไม่เด้งกลับไป "เพิ่งได้รับมอบหมาย" ทุกรอบ */
  function mtCopyPlace(fromTask, toTask) {
    var who = toTask.assigneeId;
    var st = who && db.personal && db.personal[who];
    if (!st || !st.mt || fromTask.assigneeId !== who) return;
    var e = validPlace(st, fromTask);
    var now = Date.now();
    if (e) st.mt.place[toTask.id] = [e[0], e[1] + 0.5, now];
    st.mt.seen[toTask.id] = now;
  }

  /** งานทั้งหมดที่มอบให้คนนี้และคนที่เปิดดูเห็นได้ (รวมงานที่เสร็จแล้ว) */
  function mtTasks(userId) {
    var who = userId || db.currentUserId;
    return db.tasks.filter(function (t) { return t.assigneeId === who && canSeeTask(t.id); });
  }

  function mtFilter(t, v) {
    if (v.show === 'open' && t.completed && !(v.keep && v.keep[t.id])) return false;   // keep = เพิ่งติ๊กเสร็จในหน้านี้
    if (v.show === 'done' && !t.completed) return false;
    if (v.project) {
      if (v.project === '__private') {
        if (!isPrivate(t.id)) return false;
      } else if (!(index().memByTask[rootOf(t).id] || []).some(function (m) {
        return m.projectId === v.project;
      })) return false;
    }
    if (v.due && v.due !== 'any' && !matchesFilter(t, { due: v.due, showCompleted: true })) return false;
    /* Sprint 2B — "รออนุมัติจากฉัน" งานขออนุมัติที่ยังไม่ได้ตัดสิน (ขอแก้ไขแล้วไม่นับ รอคนขอส่งกลับ) */
    if (v.appr && approvalsOn() && !(isApproval(t) && !t.completed && (t.approval || 'pending') === 'pending')) return false;
    return true;
  }

  /** ลำดับแบบจัดเอง — งานเข้าใหม่ที่ยังไม่ถูกจัดขึ้นบนสุด ใหม่สุดก่อน แล้วตามด้วยที่จัดไว้ */
  function mtOrdered(list, st) {
    var fresh = [], placed = [];
    list.forEach(function (t) {
      var e = validPlace(st, t);
      if (e) placed.push([t, e[1]]); else fresh.push(t);
    });
    fresh.sort(function (a, b) {
      return (assignedMs(b) - assignedMs(a)) || (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0);
    });
    placed.sort(function (a, b) { return a[1] - b[1]; });
    return fresh.concat(placed.map(function (x) { return x[0]; }));
  }

  var MT_GROUPS = [
    { id: 'sections', label: 'เซกชันของฉัน' },
    { id: 'due',      label: 'วันครบกำหนด' },
    { id: 'project',  label: 'โปรเจกต์' },
    { id: 'none',     label: 'ไม่จัดกลุ่ม' }
  ];
  var MT_SORTS = ['manual', 'due', 'priority', 'name', 'created'];

  /** งานของฉันแบ่งกลุ่มตามมุมมองที่เลือก คืน [{ key, label, isSection, items: [task] }] */
  function mtGroups(userId, view) {
    var who = userId || db.currentUserId;
    var st = personalOf(who);
    var v = view || (who === db.currentUserId ? mtView() : st.mt.view);
    var all = mtTasks(who).filter(function (t) { return mtFilter(t, v); });
    function sorted(list) {
      if (!v.sort || v.sort === 'manual') return list;
      return sortItems(list.map(function (t) { return { task: t }; }), v.sort, v.dir)
        .map(function (x) { return x.task; });
    }
    var out = [];
    if (v.group === 'due') {
      var td = today(), wk = addDays(td, 7);
      [
        ['overdue', 'เลยกำหนด', function (t) { return t.dueOn && t.dueOn < td && !t.completed; }],
        ['past', 'ก่อนหน้านี้', function (t) { return t.dueOn && t.dueOn < td && t.completed; }],
        ['today', 'วันนี้', function (t) { return t.dueOn === td; }],
        ['week', 'ภายใน 7 วัน', function (t) { return t.dueOn && t.dueOn > td && t.dueOn <= wk; }],
        ['later', 'หลังจากนั้น', function (t) { return t.dueOn && t.dueOn > wk; }],
        ['none', 'ไม่มีกำหนด', function (t) { return !t.dueOn; }]
      ].forEach(function (d) {
        var sub = all.filter(d[2]);
        if (!sub.length) return;
        if (!v.sort || v.sort === 'manual') {
          sub.sort(function (a, b) { return (a.dueOn || '9999') < (b.dueOn || '9999') ? -1 : 1; });
        }
        out.push({ key: d[0], label: d[1], items: sorted(sub) });
      });
    } else if (v.group === 'project') {
      var byP = {}, order = [];
      all.forEach(function (t) {
        var m = (index().memByTask[rootOf(t).id] || []).filter(function (x) {
          return !!projectAccess(x.projectId);
        })[0];
        var k = m ? m.projectId : '__private';
        if (!byP[k]) { byP[k] = []; order.push(k); }
        byP[k].push(t);
      });
      order.sort(function (a, b) {
        if (a === '__private') return -1;
        if (b === '__private') return 1;
        return project(a).name.localeCompare(project(b).name, 'th');
      });
      order.forEach(function (k) {
        var p = k === '__private' ? null : project(k);
        out.push({ key: k, label: p ? p.name : 'ส่วนตัว (ไม่อยู่ในโปรเจกต์)',
                   color: p ? p.color : null, items: sorted(mtOrdered(byP[k], st)) });
      });
    } else if (v.group === 'none') {
      out.push({ key: 'all', label: 'ทั้งหมด', items: sorted(mtOrdered(all, st)) });
    } else {
      var bySec = {};
      all.forEach(function (t) {
        var s = mtSectionOf(t, who);
        (bySec[s] = bySec[s] || []).push(t);
      });
      st.mt.secs.forEach(function (s) {
        out.push({ key: s.id, label: s.name, isSection: true, special: s.id === MT_RECENT,
                   items: sorted(mtOrdered(bySec[s.id] || [], st)) });
      });
    }
    return out;
  }

  /** ตัวกรอง เรียง จัดกลุ่ม มุมมอง — บันทึกเองต่อคน ไม่ต้องกดบันทึก */
  /* ตัวกรองชั่วคราวจากชิปหน้าแรก ("งานเสร็จสัปดาห์นี้" ฯลฯ) อยู่ในหน่วยความจำ ใช้จนกว่าจะออกจากงานของฉัน
   * เดิมชิปเขียนทับตัวกรองที่บันทึกไว้ กดครั้งเดียวแล้วงานที่ค้างหายจากหน้างานของฉันไปตลอด */
  var mtPeekV = null;
  function mtPeek(patch) { mtPeekV = patch || null; }
  function mtView() {
    var v = personalOf().mt.view;
    if (!mtPeekV) return v;
    var out = {};
    [v, mtPeekV].forEach(function (o) { Object.keys(o).forEach(function (k) { out[k] = o[k]; }); });
    return out;
  }
  function mtSetView(patch) {
    var v = personalOf().mt.view;
    Object.keys(patch || {}).forEach(function (k) {
      v[k] = patch[k];
      if (mtPeekV) delete mtPeekV[k];             // ที่ผู้ใช้เลือกเองชนะตัวกรองชั่วคราว
    });
    commit();
    return v;
  }

  function mtSection(id) {
    return personalOf().mt.secs.filter(function (s) { return s.id === id; })[0] || null;
  }

  function mtAddSection(name) {
    var nm = String(name || '').trim().slice(0, 120);
    if (!nm) return null;
    snapshot('เพิ่มเซกชันในงานของฉัน');
    var s = { id: uid('ms'), name: nm };
    personalOf().mt.secs.push(s);
    commit();
    return s;
  }

  function mtRenameSection(id, name) {
    var s = mtSection(id);
    var nm = String(name || '').trim().slice(0, 120);
    if (!s || !nm || s.name === nm) return false;
    snapshot('เปลี่ยนชื่อเซกชัน');
    s.name = nm;
    commit();
    return true;
  }

  function mtMoveSection(id, delta) {
    var secs = personalOf().mt.secs;
    var i = secs.map(function (s) { return s.id; }).indexOf(id);
    var j = i + delta;
    if (i < 0 || j < 0 || j >= secs.length) return false;
    snapshot('ย้ายเซกชัน');
    var tmp = secs[i]; secs[i] = secs[j]; secs[j] = tmp;
    commit();
    return true;
  }

  /** ลบเซกชัน — งานข้างในกลับไปอยู่ท้าย "เพิ่งได้รับมอบหมาย" โดยไม่ขึ้นจุดสีฟ้าใหม่ */
  function mtDeleteSection(id) {
    if (id === MT_RECENT) return false;
    var st = personalOf();
    var i = st.mt.secs.map(function (s) { return s.id; }).indexOf(id);
    if (i < 0) return false;
    snapshot('ลบเซกชันในงานของฉัน');
    var base = 0;
    Object.keys(st.mt.place).forEach(function (k) {
      var e = st.mt.place[k];
      if (e[0] === MT_RECENT && e[1] > base) base = e[1];
    });
    Object.keys(st.mt.place).forEach(function (k) {
      var e = st.mt.place[k];
      if (e[0] === id) { e[0] = MT_RECENT; e[1] = ++base; }
    });
    st.mt.secs.splice(i, 1);
    commit();
    return true;
  }

  /** ย้ายงานไปเซกชันของฉัน วางก่อนงาน beforeId (ไม่ส่ง = ท้ายเซกชัน)
   *  ไม่ลงประวัติของงาน — การจัดงานของฉันเป็นเรื่องส่วนตัว คนอื่นไม่ต้องเห็น */
  function mtMove(taskId, secId, beforeId) {
    var t = task(taskId);
    var st = personalOf();
    if (!t || t.assigneeId !== db.currentUserId) return false;
    if (!st.mt.secs.some(function (s) { return s.id === secId; })) return false;
    snapshot('ย้ายงานในงานของฉัน');
    var now = Date.now();
    var list = mtOrdered(mtTasks().filter(function (x) {
      return x.id !== taskId && mtSectionOf(x) === secId;
    }), st);
    var at = beforeId ? list.map(function (x) { return x.id; }).indexOf(beforeId) : -1;
    if (at < 0) at = list.length;
    list.splice(at, 0, t);
    /* ตีเลขลำดับใหม่ทั้งเซกชัน งานเข้าใหม่ที่ยังไม่ถูกจัดก็ได้ตำแหน่งตามที่เห็นอยู่
     * แต่จุดสีฟ้ายังอยู่ เพราะจุดดูจาก seen ไม่ใช่จากตำแหน่ง */
    list.forEach(function (x, i) {
      var e = validPlace(st, x);
      st.mt.place[x.id] = [secId, i + 1, e ? e[2] : now];
    });
    st.mt.place[taskId][2] = now;
    st.mt.seen[taskId] = now;
    commit();
    return true;
  }

  /** สร้างงานจากงานของฉัน — มอบให้ตัวเอง ไม่อยู่โปรเจกต์ไหน (ส่วนตัว) วางท้ายเซกชันที่เลือก
   *  pos (ไม่บังคับ): { top: true } = วางบนสุดของเซกชัน · { after: taskId } = วางต่อใต้งานนั้น
   *  (ปุ่ม + บนหัวคอลัมน์บอร์ดงานของฉัน — งานแรกขึ้นบนสุด งานถัดไปต่อใต้งานที่เพิ่งสร้าง) */
  function mtCreateTasks(names, secId, extra, pos) {
    var list = [].concat(names || []).map(function (s) { return String(s).trim(); }).filter(Boolean);
    if (!list.length) return [];
    if (!canCreateTask(null, extra && extra.parentId)) { denied('create'); return []; }   // Sprint 1B
    snapshot(list.length > 1 ? 'สร้าง {n} งาน' : 'สร้างงาน', { n: list.length });
    var st = personalOf();
    var sid = st.mt.secs.some(function (s) { return s.id === secId; }) ? secId : MT_RECENT;
    var max = 0;
    Object.keys(st.mt.place).forEach(function (k) {
      var e = st.mt.place[k];
      if (e[0] === sid && e[1] > max) max = e[1];
    });
    var now = Date.now();
    var out = list.map(function (nm) {
      var attrs = { name: nm, assigneeId: db.currentUserId };
      Object.keys(extra || {}).forEach(function (k) { attrs[k] = extra[k]; });
      var t = createTaskRaw(attrs, null, null);
      /* เวลาที่จัดต้องไม่ก่อนเวลามอบหมาย (assignedAt ตั้งหลัง now ได้ 1 ms) — ไม่งั้นงานเด้งกลับ "เพิ่งได้รับมอบหมาย" */
      st.mt.place[t.id] = [sid, ++max, Math.max(now, assignedMs(t))];
      return t;
    });
    if (pos && (pos.top || pos.after)) {
      /* ตีเลขลำดับใหม่ทั้งเซกชันแบบเดียวกับ mtMove — งานใหม่แทรกตรงที่ขอ */
      var rest = mtOrdered(mtTasks().filter(function (x) {
        return out.indexOf(x) < 0 && mtSectionOf(x) === sid;
      }), st);
      var at = pos.after ? rest.map(function (x) { return x.id; }).indexOf(pos.after) + 1 : 0;
      Array.prototype.splice.apply(rest, [at, 0].concat(out));
      rest.forEach(function (x, i) {
        var e = out.indexOf(x) >= 0 ? st.mt.place[x.id] : validPlace(st, x);
        st.mt.place[x.id] = [sid, i + 1, e ? e[2] : now];
      });
    }
    commit();
    return out;
  }

  /* ---------- ไฟล์ของงานชุดหนึ่ง (แท็บไฟล์ในงานของฉัน) ---------- */
  function filesOfTasks(list) {
    var out = [];
    (list || []).forEach(function (t) {
      if (!canSeeTask(t.id)) return;
      (t.attachments || []).forEach(function (a) { out.push({ att: a, task: t }); });
    });
    return out.sort(function (a, b) {
      var ka = a.att.addedAt || a.task.createdAt || '';
      var kb = b.att.addedAt || b.task.createdAt || '';
      return ka < kb ? 1 : -1;
    });
  }

  /** ลากงานในปฏิทินไปวันใหม่ — เลื่อนทั้งแท่ง (วันเริ่มตามไปด้วย) ระยะเวลาเท่าเดิม
   *  due = null คือเอาวันออกทั้งหมด (ลากกลับไปช่อง "ยังไม่มีวัน") */
  function moveTaskDates(taskId, due) {
    var t = task(taskId);
    if (!t) return false;
    if (!due) {
      if (!t.dueOn && !t.startOn) return false;
      updateTask(taskId, { startOn: null, dueOn: null, startTime: null, dueTime: null });
      return true;
    }
    var cur = t.dueOn || t.startOn;
    if (t.dueOn && cur === due) return false;
    var patch = { dueOn: due };
    if (t.startOn) patch.startOn = addDays(t.startOn, cur ? daysBetween(cur, due) : 0);
    updateTask(taskId, patch);
    return true;
  }

  /* ---------- หน้าแรก ---------- */
  var HOME_WIDGETS = [
    { id: 'exec',     label: 'ภาพรวมผู้บริหาร',     icon: 'gauge' },     // Sprint 2C — ตอบ "ตอนนี้อะไรถึงไหน" ในการ์ดเดียว
    { id: 'mine',     label: 'งานของฉัน',          icon: 'checkCircle' },
    { id: 'assigned', label: 'งานที่ฉันมอบหมาย',   icon: 'users' },
    { id: 'projects', label: 'โปรเจกต์ล่าสุด',     icon: 'grid' },
    { id: 'people',   label: 'คนที่ทำงานด้วย',      icon: 'users' },
    { id: 'status',   label: 'อัปเดตสถานะ',        icon: 'flag' },
    { id: 'notepad',  label: 'สมุดโน้ตส่วนตัว',     icon: 'note' },
    { id: 'drafts',   label: 'ร่างความเห็น',        icon: 'pencil' },
    { id: 'stats',    label: 'สถิติงานเสร็จ',       icon: 'chart' },
    { id: 'activity', label: 'กิจกรรมล่าสุด',       icon: 'bell' },
    { id: 'forms',    label: 'ฟอร์ม',              icon: 'note' },      // 3b — ฟอร์มที่ส่งได้
    { id: 'goals',    label: 'เป้าหมาย',           icon: 'flag' }       // 4a — เป้าหมายของฉัน
  ];
  var HOME_DEFAULT = [
    { w: 'mine', full: false }, { w: 'projects', full: false },
    { w: 'assigned', full: false }, { w: 'activity', full: false }
  ];
  /* Sprint 2B — วิดเจ็ต "รออนุมัติจากฉัน" (ปุ่มอนุมัติ/ขอแก้ไข/ปฏิเสธในแถว) เพิ่มแยกบรรทัด ไม่แตะรายการเดิม */
  HOME_WIDGETS.push({ id: 'approvals', label: 'รออนุมัติจากฉัน', icon: 'check' });
  HOME_DEFAULT.push({ w: 'approvals', full: false });   // คนที่ยังไม่เคยจัดหน้าแรกเห็นเลย (ผลทดสอบ: หางานรออนุมัติไม่เจอ)

  function cleanHome(list) {
    var ok = {}, seen = {};
    HOME_WIDGETS.forEach(function (w) { ok[w.id] = true; });
    return (list || []).filter(function (x) {
      if (!x || !ok[x.w] || seen[x.w]) return false;
      seen[x.w] = true;
      return true;
    }).map(function (x) { return { w: x.w, full: !!x.full }; });
  }

  /* วิดเจ็ตของฟีเจอร์ที่ซ่อนด้วยสวิตช์ใน flags.json ไม่ขึ้นบนหน้าแรกและในรายการเพิ่มวิดเจ็ต */
  var WIDGET_FLAG = { goals: 'goals', forms: 'forms', approvals: 'approvals' };
  function widgetHidden(id) {
    var fl = WIDGET_FLAG[id];
    return !!(fl && global.OrbitFlags && !global.OrbitFlags.on(fl));
  }

  function homeLayout(userId) {
    var p = personalOf(userId);
    return cleanHome(p.home || HOME_DEFAULT).filter(function (x) { return !widgetHidden(x.w); });
  }

  function setHomeLayout(list) {
    var clean = list ? cleanHome(list) : null;
    snapshot('ปรับหน้าแรก');
    personalOf().home = clean;
    commit();
    return clean;
  }

  function setNotepad(text) {
    var p = personalOf();
    var v = String(text || '').slice(0, NOTEPAD_MAX);
    if (p.notepad === v) return false;
    p.notepad = v;
    noteSeq = ++editSeq;
    commit();
    return true;
  }

  /** โปรเจกต์ที่มีความเคลื่อนไหวล่าสุด (จากบันทึกของงานในโปรเจกต์) */
  function recentProjects() {
    var i = index(), last = {};
    db.stories.forEach(function (s) {
      var t = i.task[s.taskId];
      if (!t) return;
      (i.memByTask[rootOf(t).id] || []).forEach(function (m) {
        if (!last[m.projectId] || last[m.projectId] < s.createdAt) last[m.projectId] = s.createdAt;
      });
    });
    return visibleProjects().slice().sort(function (a, b) {
      var x = last[a.id] || '', y = last[b.id] || '';
      return x < y ? 1 : x > y ? -1 : 0;
    });
  }

  /** รายงานสถานะล่าสุดจากทุกโปรเจกต์ที่เห็นได้ ใหม่สุดก่อน */
  function statusFeed(limit) {
    var out = [];
    visibleProjects().forEach(function (p) {
      (p.statusLog || []).forEach(function (e) { out.push({ project: p, entry: e }); });
    });
    return out.sort(function (a, b) { return a.entry.at < b.entry.at ? 1 : -1; })
      .slice(0, limit || 6);
  }

  /** จำนวนงานที่ทำเสร็จรายวัน ย้อนหลัง N วัน พร้อมยอดสัปดาห์นี้ สัปดาห์ก่อน และ 30 วัน */
  function completedStats(userId, days) {
    var who = userId || db.currentUserId;
    var n = days || 14, td = today(), per = {};
    var week = 0, prev = 0, month = 0;
    db.tasks.forEach(function (t) {
      if (t.assigneeId !== who || !t.completed || !t.completedAt || !canSeeTask(t.id)) return;
      var d = dayOf(t.completedAt);
      per[d] = (per[d] || 0) + 1;
      var ago = daysBetween(d, td);
      if (ago >= 0 && ago < 7) week++;
      else if (ago >= 7 && ago < 14) prev++;
      if (ago >= 0 && ago < 30) month++;
    });
    var list = [];
    for (var k = n - 1; k >= 0; k--) {
      var day = addDays(td, -k);
      list.push({ d: day, n: per[day] || 0 });
    }
    return { days: list, week: week, prevWeek: prev, month: month };
  }

  /* ---------- กล่องแจ้งเตือน ---------- */

  /** การแจ้งเตือนของงานที่เห็นไม่ได้แล้ว (งานส่วนตัวของคนอื่น โปรเจกต์ปิดที่ถูกเอาออก) ไม่แสดง */
  function notifVisible(n) {
    if (!n.taskId || !task(n.taskId)) return true;
    return n.userId !== db.currentUserId || canSeeTask(n.taskId);
  }

  function inbox(userId, showArchived) {
    return db.notifications
      .filter(function (n) {
        return n.userId === userId && (showArchived ? n.archived : !n.archived) && notifVisible(n) && !isSnoozed(n);
      })
      .sort(function (a, b) { return notifAt(a) < notifAt(b) ? 1 : -1; });
  }

  function unreadCount(userId) {
    /* Sprint 2B — รายการที่เลื่อนเตือนไว้ไม่นับ จนกว่าจะถึงเวลาที่เลือก */
    return db.notifications.filter(function (n) {
      return n.userId === userId && !n.archived && !n.read && notifVisible(n) && !isSnoozed(n);
    }).length;
  }

  function notification(id) {
    var n = db.notifications.filter(function (x) { return x.id === id; })[0];
    /* แก้ได้เฉพาะของตัวเอง ในโหมดทีมทุกคนเขียนไฟล์เดียวกัน */
    return n && n.userId === db.currentUserId ? n : null;
  }

  /** โปรเจกต์ที่การแจ้งเตือนนี้เกี่ยวข้อง (ประกาศ/สถานะ หรือโปรเจกต์ของงาน) */
  function notifProjects(n) {
    var out = n.projectId ? [n.projectId] : [];
    var t = n.taskId ? task(n.taskId) : null;
    if (t) (index().memByTask[rootOf(t).id] || []).forEach(function (m) { out.push(m.projectId); });
    return out;
  }

  var INBOX_RANK = { mention: 50, assigned: 45, access: 45, approval: 40, unblock: 35, overdue: 30, due: 28,
                     comment: 20, message: 15, status: 15, newtask: 10, activity: 0 };

  /**
   * รายการในกล่องแจ้งเตือน
   * @param opts { tab: activity|bookmarks|archive, from, project, mention, toMe, byMe, unread,
   *               sort: new|relevance }
   */
  function inboxList(userId, opts) {
    var who = userId || db.currentUserId;
    opts = opts || {};
    var tab = opts.tab || 'activity';
    var fromU = opts.from ? user(opts.from) : null;
    var list = db.notifications.filter(function (n) {
      if (n.userId !== who || !notifVisible(n)) return false;
      /* Sprint 2B — เลื่อนเตือนอยู่ = ซ่อนจากทุกแท็บ ยกเว้นตอนขอดูรายการที่เลื่อนไว้ (opts.snoozed) */
      if (!!opts.snoozed !== isSnoozed(n)) return false;
      if (tab === 'bookmarks') { if (!n.bookmarked) return false; }
      else if (tab === 'archive') { if (!n.archived) return false; }
      else if (n.archived) return false;
      if (opts.unread && n.read) return false;
      /* Sprint 2B — รายการที่รวมกลุ่มแล้วมีหลายชนิด ตัวกรองดูทุกส่วน ไม่ใช่แค่ส่วนแรก */
      var ks = notifKinds(n);
      if (opts.mention && ks.indexOf('mention') < 0) return false;
      if (opts.toMe && ks.indexOf('assigned') < 0) return false;
      if (opts.byMe) {
        var t = n.taskId ? task(n.taskId) : null;
        if (!t || !t.assigneeId || t.assigneeId === who) return false;
        if (!(t.assignedBy === who || (!t.assignedBy && t.createdBy === who))) return false;
      }
      if (opts.from) {
        if (!(n.actorId === opts.from || (!n.actorId && fromU && n.actorName === fromU.name))) return false;
      }
      if (opts.project && notifProjects(n).indexOf(opts.project) < 0) return false;
      return true;
    });
    if (opts.sort === 'relevance') {
      var score = function (n) {
        return (n.read ? 0 : 1000) + (INBOX_RANK[n.kind] || 0) + (n.bookmarked ? 5 : 0);
      };
      return list.sort(function (a, b) {
        return (score(b) - score(a)) || (notifAt(a) < notifAt(b) ? 1 : -1);
      });
    }
    /* Sprint 2B — รายการที่เพิ่งกลับมาจากการเลื่อนเตือน (wokeAt) ขึ้นบนสุดเหมือนเพิ่งเข้ามา */
    return list.sort(function (a, b) { return notifAt(a) < notifAt(b) ? 1 : -1; });
  }

  /** คนที่เคยทำให้เกิดการแจ้งเตือนถึงฉัน — ตัวเลือกของตัวกรอง "จากใคร" */
  function inboxPeople(userId) {
    var who = userId || db.currentUserId, seen = {}, out = [];
    db.notifications.forEach(function (n) {
      if (n.userId !== who) return;
      var u = n.actorId ? user(n.actorId)
        : db.users.filter(function (x) { return n.actorName && x.name === n.actorName; })[0];
      if (u && !seen[u.id]) { seen[u.id] = true; out.push(u); }
    });
    return out;
  }

  function setNotifRead(id, read) {
    var n = notification(id);
    if (!n || n.read === !!read) return false;
    n.read = !!read;
    commit();
    return true;
  }

  function toggleBookmark(id) {
    var n = notification(id);
    if (!n) return null;
    n.bookmarked = !n.bookmarked;
    commit();
    return n.bookmarked;
  }

  function unarchiveNotification(id) {
    var n = notification(id);
    if (!n || !n.archived) return false;
    n.archived = false;
    commit();
    return true;
  }

  function setInboxPref(key, value) {
    personalOf().inbox[key] = value;
    commit();
  }

  /* ---------- ห้ามรบกวน ----------
   * prefs.dnd = { until: ISO|null, from: 'HH:MM'|null, to: 'HH:MM'|null }
   * ยังสร้างการแจ้งเตือนตามปกติ แค่ไม่ขึ้นตัวเลขแดงที่แถบซ้ายและไม่เด้งข้อความ
   * เปิดกล่องแจ้งเตือนดูเองเมื่อไรก็เห็นครบ ไม่มีอะไรหาย */
  function dndOf(userId) {
    var u = user(userId || db.currentUserId);
    var d = u && u.prefs && u.prefs.dnd;
    return { until: (d && d.until) || null, from: (d && d.from) || null, to: (d && d.to) || null };
  }

  function isDnd(userId, now) {
    var d = dndOf(userId);
    var t = now || new Date();
    if (d.until && Date.parse(d.until) > t.getTime()) return true;
    if (d.from && d.to && d.from !== d.to) {
      var hm = (t.getHours() < 10 ? '0' : '') + t.getHours() + ':' +
               (t.getMinutes() < 10 ? '0' : '') + t.getMinutes();
      return d.from < d.to ? (hm >= d.from && hm < d.to) : (hm >= d.from || hm < d.to);
    }
    return false;
  }

  function setDnd(patch) {
    var u = me();
    if (!u) return;
    u.prefs = u.prefs || {};
    var cur = dndOf(u.id);
    Object.keys(patch || {}).forEach(function (k) { cur[k] = patch[k] || null; });
    u.prefs.dnd = cur;
    commit();
  }

  /* ---------- การแจ้งเตือนรายโปรเจกต์ ----------
   * prefs.projNotify[projectId] = { status, messages, newTasks }
   * ไม่เคยตั้ง: สมาชิก (และเจ้าของ) ได้สถานะกับประกาศ คนอื่นไม่ได้ งานใหม่ปิดไว้สำหรับทุกคน */
  var PROJ_NOTIFY = [
    { id: 'status',   label: 'อัปเดตสถานะของโปรเจกต์', desc: 'เมื่อมีคนรายงานสถานะ ตามแผน เสี่ยง หรือหลุดแผน' },
    { id: 'messages', label: 'ประกาศใหม่',          desc: 'เรื่องของทั้งโปรเจกต์ที่ไม่ได้ผูกกับงานชิ้นไหน' },
    { id: 'newTasks', label: 'งานใหม่ในโปรเจกต์',    desc: 'ทุกครั้งที่มีงานถูกเพิ่มเข้าโปรเจกต์นี้' },
    /* Sprint 2B — ส่วนหนึ่งของปุ่ม "ติดตาม" บนหัวโปรเจกต์ (สถานะ + งานใหม่ + หมุดหมาย) */
    { id: 'milestones', label: 'หมุดหมายสำเร็จ',     desc: 'เมื่อมีคนทำหมุดหมายของโปรเจกต์นี้เสร็จ' }
  ];

  function projNotifyOf(projectId, userId) {
    var u = user(userId || db.currentUserId);
    var all = u && u.prefs && u.prefs.projNotify;
    var p = (all && all[projectId]) || {};
    var pr = project(projectId);
    var member = !!u && ((pr && pr.owner === u.id) ||
      projectMembers(projectId).some(function (m) { return m.userId === u.id; }));
    return {
      status: 'status' in p ? !!p.status : member,
      messages: 'messages' in p ? !!p.messages : member,
      newTasks: !!p.newTasks,
      milestones: !!p.milestones           // Sprint 2B — ไม่เคยตั้ง = ปิด เหมือนงานใหม่
    };
  }

  function setProjNotify(projectId, key, on) {
    var u = me();
    if (!u || !project(projectId)) return;
    u.prefs = u.prefs || {};
    u.prefs.projNotify = u.prefs.projNotify || {};
    var cur = u.prefs.projNotify[projectId] || {};
    cur[key] = !!on;
    u.prefs.projNotify[projectId] = cur;
    commit();
  }

  /** คนที่ควรได้ยินเรื่องนี้ของโปรเจกต์ — ต้องเห็นโปรเจกต์ได้และเปิดหัวข้อนี้ไว้ */
  function projectWatchers(projectId, key) {
    /* คนทำเป็นบุคคลภายนอก: orgPeople เหลือเฉพาะคนที่เขามองเห็น คนในองค์กรที่ขอแจ้งเตือนไว้จึงไม่เคยได้รับ */
    return activePeople().filter(function (u) {
      return u.id !== db.currentUserId &&
        !!projectAccess(projectId, u.id) && projNotifyOf(projectId, u.id)[key];
    }).map(function (u) { return u.id; });
  }

  function notifyNewTask(t, projectId) {
    var p = project(projectId);
    if (!p || !t || t.parentId) return;
    autoFire('added', t.id, { projectId: projectId });   // 3a — งานเข้าโปรเจกต์ (สร้างใหม่หรือเพิ่มเข้ามา)
    var w = projectWatchers(projectId, 'newTasks');
    /* Sprint 2B — ข้อความต่อท้ายชื่อคนได้ ("สมชาย เพิ่มงาน … ใน …") เดิม "สมชาย งานใหม่ …" อ่านไม่เป็นประโยค */
    if (w.length) notifyOnly(t.id, w, 'เพิ่มงาน “{t}” ใน {p}', 'newtask', { t: t.name, p: p.name });
  }

  /* ---------- filter / sort / group ---------- */

  var DUE_FILTERS = [
    { id: 'any',     label: 'ทุกกำหนด' },
    { id: 'overdue', label: 'เลยกำหนด' },
    { id: 'today',   label: 'ครบวันนี้' },
    { id: 'week',    label: 'ภายใน 7 วัน' },
    { id: 'thisweek', label: 'ครบกำหนดสัปดาห์นี้' },
    { id: 'nextweek', label: 'ครบกำหนดสัปดาห์หน้า' },
    { id: 'none',   label: 'ไม่มีกำหนด' }
  ];

  var SORTS = [
    { id: 'manual',   label: 'ลำดับที่จัดเอง' },
    { id: 'due',      label: 'กำหนดส่ง' },
    { id: 'priority', label: 'ความสำคัญ' },
    { id: 'name',     label: 'ชื่อ ก-ฮ' },
    { id: 'assignee', label: 'ผู้รับผิดชอบ' },
    { id: 'created',  label: 'วันที่สร้าง' }
  ];

  var GROUPS = [
    { id: 'section',  label: 'เซกชัน' },
    { id: 'assignee', label: 'ผู้รับผิดชอบ' },
    { id: 'priority', label: 'ความสำคัญ' },
    { id: 'due',      label: 'ช่วงกำหนดส่ง' },
    { id: 'none',     label: 'ไม่จัดกลุ่ม' }
  ];

  /* ---------- มุมมองที่โปรเจกต์เปิดใช้ ----------
   *
   * เก็บเป็นรายโปรเจกต์เหมือน Asana เพราะแต่ละงานใช้มุมมองไม่เหมือนกัน
   * ปฏิทินคอนเทนต์แทบไม่ได้ใช้ Gantt ส่วนแผนเปิดตัวสินค้าแทบไม่ได้ใช้บอร์ด
   * แท็บที่ไม่มีใครกดคือสิ่งรบกวนสายตาที่กินตำแหน่งดีที่สุดของหน้าจอไปเปล่า ๆ
   */
  var PROJECT_VIEWS = [
    { id: 'overview',  label: 'ภาพรวม',   icon: 'home',       desc: 'คำอธิบาย สมาชิก และประวัติการรายงานสถานะ' },
    { id: 'list',      label: 'รายการ',   icon: 'menu',       desc: 'ตารางงาน จัดกลุ่มและลากสลับลำดับได้' },
    { id: 'board',     label: 'บอร์ด',    icon: 'grid',       desc: 'คัมบัง ลากงานข้ามคอลัมน์' },
    { id: 'timeline',  label: 'ไทม์ไลน์', icon: 'bars',       desc: 'วางแผนงานตามช่วงเวลา' },
    { id: 'gantt',     label: 'แกนต์',    icon: 'subtask',    desc: 'ลำดับก่อนหลังและแผนเดิม' },
    { id: 'calendar',  label: 'ปฏิทิน',   icon: 'calendar',   desc: 'ดูตามกำหนดส่งรายเดือน' },
    { id: 'dashboard', label: 'สรุปผล',   icon: 'chart',      desc: 'ตัวเลขรวมและความคืบหน้า' },
    { id: 'messages',  label: 'ประกาศ',    icon: 'send',       desc: 'เรื่องของทั้งโปรเจกต์ที่ไม่ได้ผูกกับงานชิ้นไหน' },
    { id: 'pages',     label: 'หน้า',      icon: 'note',       desc: 'เอกสารของโปรเจกต์ บรีฟ สรุปประชุม คู่มือ' },
    { id: 'files',     label: 'ไฟล์',     icon: 'paperclip',  desc: 'ไฟล์แนบทุกชิ้นในโปรเจกต์รวมไว้ที่เดียว' },
    /* 4b — ภาระงานของคนในโปรเจกต์ และสื่อฝัง (เปิดเองเมื่อต้องการ ไม่ขึ้นเป็นแท็บให้โปรเจกต์ที่ยังไม่เคยเลือกมุมมอง) */
    { id: 'workload',  label: 'ภาระงาน',  icon: 'users',      desc: 'ใครรับงานเท่าไรในแต่ละวัน/สัปดาห์ เทียบกับความจุ' },
    { id: 'timesheets', label: 'ไทม์ชีต',  icon: 'clock',      desc: 'เวลาที่ทีมบันทึกกับงานในโปรเจกต์นี้', optIn: true },
    { id: 'embed',     label: 'สื่อฝัง',    icon: 'link',      desc: 'ฝัง Google Docs/Sheets/Slides, Figma, Miro, Loom, YouTube หรือไฟล์ Microsoft 365', optIn: true }
  ];

  /* ---------- ประกาศของโปรเจกต์ ----------
   *
   * ความเห็นต้องเกาะอยู่กับงานเสมอ แต่บางเรื่องไม่ได้เป็นของงานชิ้นไหนเลย
   * เช่น สรุปประชุมประจำสัปดาห์ หรือประกาศเลื่อนกำหนดทั้งโปรเจกต์
   * เดิมของพวกนี้ต้องไปแปะไว้ในงานสักชิ้นแบบฝืน ๆ แล้วก็หาไม่เจอในภายหลัง
   */
  function projectMessages(projectId) {
    var p = msgHost(projectId);
    return ((p && p.messages) || []).slice().reverse();   // ใหม่สุดก่อน
  }

  function addProjectMessage(projectId, title, body, atts) {
    var p = msgHost(projectId);
    if (!p || !body || !body.trim()) return null;
    if (!canInProject(projectId, 'comment')) return null;
    snapshot('ประกาศในโปรเจกต์');
    p.messages = p.messages || [];
    var m = {
      id: uid('pm'), title: (title || '').trim(), body: body.trim(),
      by: db.currentUserId, at: new Date().toISOString(),
      /* 3c — คำตอบ คนที่เข้าร่วม (ได้แจ้งเตือนเมื่อมีคนตอบ) และไฟล์แนบ */
      replies: [], followers: [db.currentUserId],
      atts: (atts || []).map(cleanFile).filter(Boolean).slice(0, MSG_ATT_MAX)
    };
    p.messages.push(m);
    var men = parseMentions(m.body);
    men.forEach(function (u) { if (m.followers.indexOf(u) < 0) m.followers.push(u); });
    if (men.length) notifyOnly(null, men, 'พูดถึงคุณในประกาศของ {p}', 'mention', { p: p.name }, false, msgNotifExtra(projectId));

    /* แจ้งเตือนสมาชิกที่ระบุตัวได้ (เปิดไว้เป็นค่าเริ่มต้น) กับคนที่เปิดรับประกาศของโปรเจกต์นี้เอง
     * โปรเจกต์ที่เปิดให้ทั้งองค์กรไม่มีรายชื่อ ถ้ายิงหาทุกคนจะกลายเป็นสแปมทั้งบริษัท
     * สมาชิกที่ปิดไว้ในการแจ้งเตือนของโปรเจกต์จะไม่ได้รับ */
    var mem = hostWatchers(projectId).filter(function (u) { return men.indexOf(u) < 0; });
    if (mem.length) {
      notifyOnly(null, mem, 'ประกาศใหม่ใน {p}', 'message', { p: p.name }, false,
        msgNotifExtra(projectId));
    }
    audit('project.message', p.name, m.title || m.body.slice(0, 40));
    commit();
    return m;
  }

  function deleteProjectMessage(projectId, msgId) {
    var p = msgHost(projectId);
    if (!p) return false;
    var dm = (p.messages || []).filter(function (m) { return m.id === msgId; })[0];
    if (!dm || (dm.by !== db.currentUserId && !can('manage'))) return false;
    var before = (p.messages || []).length;
    snapshot('ลบประกาศ');
    p.messages = (p.messages || []).filter(function (m) { return m.id !== msgId; });
    commit();
    return p.messages.length < before;
  }

  /** ไฟล์แนบทุกชิ้นในโปรเจกต์ พร้อมงานที่มันอยู่ ใหม่สุดก่อน */
  function filesOfProject(projectId) {
    var out = [];
    tasksInProject(projectId).forEach(function (x) {
      if (!canSeeTask(x.task.id)) return;
      (x.task.attachments || []).forEach(function (a) {
        out.push({ att: a, task: x.task });
      });
    });
    /* ไฟล์เก่าไม่มีวันที่เก็บไว้ จึงเรียงตามวันที่งานถูกสร้างแทน
     * ดีกว่าเรียงมั่ว ๆ และไม่ต้องแปลงข้อมูลเก่าย้อนหลัง */
    return out.sort(function (a, b) {
      var ka = a.att.addedAt || a.task.createdAt || '';
      var kb = b.att.addedAt || b.task.createdAt || '';
      return ka < kb ? 1 : -1;
    });
  }

  /** มุมมองที่โปรเจกต์นี้เปิดอยู่ ไม่เคยตั้ง = เปิดครบทุกมุมมอง */
  function projectViews(projectId) {
    var p = project(projectId);
    var ids = p && p.views;
    if (!ids || !ids.length) return PROJECT_VIEWS.filter(function (v) { return !v.optIn; }).map(function (v) { return v.id; });
    /* เรียงตามลำดับมาตรฐานเสมอ ไม่ใช่ตามลำดับที่กดเปิด
     * ไม่งั้นแท็บจะสลับที่ทุกครั้งที่เพิ่มมุมมอง แล้วคนกดผิดเพราะจำตำแหน่งเดิมไว้ */
    return PROJECT_VIEWS.map(function (v) { return v.id; })
      .filter(function (id) { return ids.indexOf(id) >= 0; });
  }

  /* มุมมองของฟีเจอร์ที่ซ่อนได้ด้วยสวิตช์ใน flags.json — ปิดสวิตช์แล้วแท็บหาย แต่ p.views ยังจำไว้ เปิดคืนแล้วกลับมาเหมือนเดิม */
  var VIEW_FLAG = { workload: 'workload', timesheets: 'timesheets', embed: 'embeds' };
  function viewHidden(id) {
    var fl = VIEW_FLAG[id];
    return !!(fl && global.OrbitFlags && !global.OrbitFlags.on(fl));
  }

  /** ธ.ค. 2026 — ไทม์ไลน์รวมเข้าแกนต์ (แกนต์ทำได้ครบกว่า) ข้อมูลเดิมที่จำว่า 'timeline' ไม่ต้องแปลง แสดงเป็นแกนต์แทน */
  function viewAlias(id) { return id === 'timeline' ? 'gantt' : id; }

  /** มุมมองที่แสดงจริง = มุมมองที่เปิดไว้ (ไทม์ไลน์ → แกนต์) ลบอันที่ฟีเจอร์ถูกซ่อน (ใช้กับแท็บและการพาไปหน้า ไม่ใช้ตอนแก้ p.views) */
  function shownViews(projectId) {
    var out = [];
    projectViews(projectId).forEach(function (id) {
      id = viewAlias(id);
      if (!viewHidden(id) && out.indexOf(id) < 0) out.push(id);
    });
    return out.length ? out : ['list'];
  }

  /** เปิดหรือปิดมุมมอง คืน false ถ้าปิดไม่ได้เพราะจะไม่เหลือมุมมองเลย */
  function toggleProjectView(projectId, viewId) {
    var p = project(projectId);
    if (!p || !mayEditProject(projectId)) return false;
    var cur = projectViews(projectId);
    /* แท็บแกนต์อาจมาจาก 'timeline' เดิม — ปิดแกนต์ = เอาออกทั้งคู่ */
    var ids = viewId === 'gantt' ? ['gantt', 'timeline'] : [viewId];
    var on = cur.some(function (x) { return ids.indexOf(x) >= 0; });
    var after = cur.filter(function (x) { return ids.indexOf(x) < 0; });
    if (on && !after.some(function (x) { return !viewHidden(viewAlias(x)); })) return false;      // ต้องเหลืออย่างน้อยหนึ่งมุมมองที่เห็น
    snapshot(on ? 'ปิดมุมมอง' : 'เปิดมุมมอง');
    p.views = on ? after : cur.concat([viewId]);
    /* มุมมองเริ่มต้นต้องเป็นอันที่ยังเปิดอยู่ ไม่งั้นเปิดโปรเจกต์มาแล้วเจอหน้าว่าง */
    var left = projectViews(projectId);
    if (left.indexOf(p.defaultView) < 0) p.defaultView = left[0];
    /* เก็บชื่อมุมมองเป็นคีย์คำแปล ไม่ใช่ id ดิบ บันทึกจะได้อ่านออกทั้งสองภาษา */
    var vdef = PROJECT_VIEWS.filter(function (v) { return v.id === viewId; })[0];
    audit(on ? 'project.viewOff' : 'project.viewOn', p.name, vdef ? vdef.label : viewId);
    commit();
    return true;
  }

  /* ---------- ตัวเลือกเฉพาะของ Gantt ---------- */

  var GANTT_ZOOMS = [
    { id: 'day',     label: 'วัน' },
    { id: 'week',    label: 'สัปดาห์' },
    { id: 'month',   label: 'เดือน' },
    { id: 'quarter', label: 'ไตรมาส' },
    { id: 'half',    label: 'ครึ่งปี' },
    { id: 'year',    label: 'ปี' }
  ];

  var COLOR_BYS = [
    { id: 'blue',     label: 'น้ำเงิน (ค่าเริ่มต้น)' },   // แท่งสีน้ำเงินของธีมแบบ Asana
    { id: 'theme',    label: 'สีของโปรเจกต์' },
    { id: 'priority', label: 'ความสำคัญ' },
    { id: 'assignee', label: 'ผู้รับผิดชอบ' },
    { id: 'type',     label: 'ชนิดงาน' },
    { id: 'approval', label: 'สถานะอนุมัติ' },
    { id: 'progress', label: 'ความคืบหน้า' }
  ];

  var GANTT_COLS = [
    { id: 'due',       label: 'กำหนดส่ง' },
    { id: 'blockedBy', label: 'รออะไรอยู่' },
    { id: 'duration',  label: 'ระยะเวลา' },
    { id: 'blocking',  label: 'บล็อกงานอะไร' }
  ];

  /* ---------- 2b — มุมมองของโปรเจกต์ ----------
   *
   * มุมมองหนึ่งชุด (ตัวกรอง เรียง จัดกลุ่ม คอลัมน์ บอร์ด ปฏิทิน ไทม์ไลน์ Gantt) เป็นอ็อบเจ็กต์เดียว
   * ใช้ทั้งเป็นมุมมองที่ทำงานอยู่ของแต่ละคน (personal.pv[projectId]) และเป็นแท็บที่บันทึกไว้ (project.savedViews)
   * ทั้งสองที่เก็บเฉพาะคีย์ที่ต่างจากค่าเริ่มต้น (viewDiff) แล้วเติมกลับตอนอ่าน (fillView) ไฟล์ข้อมูลกลางจึงไม่บวม
   *
   *   filters  [{ f, op, v }]   f = 'assignee' | 'createdBy' | 'section' | 'priority' | 'type' | 'tags'
   *                                 | 'due' | 'start' | 'created' | 'completedOn' | 'modified'
   *                                 | 'completed' | 'blocked' | 'name' | 'field:<id>'
   *                             op ตามชนิด (FILTER_OPS)  v = อาร์เรย์ค่า (คน/ตัวเลือก) ตัวเลข วันที่ หรือ [a, b]
   *                             คนใช้ '@me' แทน "ฉัน" — ตีความตอนกรอง แท็บเดียวกันจึงเห็นงานของใครของมัน
   *   sorts    [{ k, d }]       เรียงหลายชั้น k = คีย์ใน SORTS หรือ 'field:<id>'  d = 'asc' | 'desc'
   *                             sort / sortDir ยังอยู่เป็นสำเนาของชั้นแรก ให้โค้ดเก่าที่อ่านสองคีย์นี้ใช้ต่อได้
   *   group    'section' | 'assignee' | 'priority' | 'due' | 'none' | 'field:<id>' (select/person/date)
   *   showEmpty แสดงกลุ่มที่ไม่มีงาน
   *   cols / colShow / foot   ลำดับคอลัมน์ในรายการ เปิดปิดคอลัมน์ และสรุปท้ายคอลัมน์ตัวเลข
   *   collapsed { groupKey: true } กลุ่มที่ยุบในรายการ
   *   bGroup / bSwim / bSize / bCard / bCollapsed   บอร์ด: คอลัมน์ตาม แถวตาม ขนาดการ์ด ฟิลด์บนการ์ด คอลัมน์ที่ยุบ
   *   cMode / cWeekends / cColorBy   ปฏิทิน      tColorBy   ไทม์ไลน์
   */
  function defaultView() {
    return {
      assignee: '', priority: '', tag: '', due: 'any', q: '',
      showCompleted: true, sort: 'manual', sortDir: 'asc', group: 'section',
      filters: [], sorts: [], showEmpty: false,
      cols: [], colShow: {}, foot: {}, collapsed: {},
      bGroup: 'section', bSwim: 'none', bSize: 'm', bCard: {}, bCollapsed: {},
      cMode: 'month', cWeekends: true, cColorBy: 'project',
      tColorBy: 'priority',
      critical: false,          // 3c — ไฮไลต์เส้นทางวิกฤต (Gantt และไทม์ไลน์)

      /* --- Gantt --- */
      gZoom: 'month',
      gColorBy: 'blue',
      gCols: { due: true, blockedBy: true, duration: false, blocking: false },
      gSubtasks: 'collapsed',
      gAutoSched: true,        // ธ.ค. 2026 — งานใหม่ที่เพิ่มในแกนต์ได้วันต่อจากงานก่อนหน้าเอง (แบบ Asana)
      gShowBaseline: false
    };
  }

  var LEGACY_DUE = { overdue: 'overdue', today: 'today', week: 'week', none: 'empty' };

  /** เติมคีย์ที่ยังไม่มีให้มุมมองเก่า และแปลงตัวกรองแบบเดิมเป็นเงื่อนไขของตัวสร้างตัวกรอง
   *
   * มุมมองที่ผู้ใช้บันทึกไว้ก่อนมีตัวเลือก Gantt จะขาดคีย์ใหม่ทั้งหมด
   * ถ้าไม่เติม พอโหลดมุมมองนั้นแล้ว Gantt จะอ่านค่า undefined แล้วหน้าพัง
   *
   * ตัวกรองสี่ช่องแบบเดิม (ผู้รับผิดชอบ ความสำคัญ แท็ก กำหนดส่ง) กลายเป็นเงื่อนไขหนึ่งแถวต่อช่อง
   * แล้วล้างช่องเดิมทิ้ง ไม่งั้นจะกรองซ้ำสองชั้นและลบออกจากตัวสร้างไม่ได้
   * ส่วน sort/sortDir ถ้ามีโค้ดตั้งตรง ๆ (คลิกหัวคอลัมน์) จะถูกยกเป็นชั้นแรกของ sorts ที่นี่
   */
  function fillView(v) {
    var base = defaultView();
    if (!v) return base;
    Object.keys(base).forEach(function (k) {
      if (!(k in v) || v[k] === null || v[k] === undefined) v[k] = base[k];
    });
    v.gCols = v.gCols || base.gCols;
    Object.keys(base.gCols).forEach(function (k) {
      if (!(k in v.gCols)) v.gCols[k] = base.gCols[k];
    });
    ['filters', 'sorts', 'cols'].forEach(function (k) { if (!Array.isArray(v[k])) v[k] = []; });
    ['colShow', 'foot', 'collapsed', 'bCard', 'bCollapsed'].forEach(function (k) {
      if (!v[k] || typeof v[k] !== 'object' || Array.isArray(v[k])) v[k] = {};
    });
    if (v.assignee) { v.filters.push({ f: 'assignee', op: 'is', v: [v.assignee] }); v.assignee = ''; }
    if (v.priority) { v.filters.push({ f: 'priority', op: 'is', v: [v.priority] }); v.priority = ''; }
    if (v.tag) { v.filters.push({ f: 'tags', op: 'any', v: [v.tag] }); v.tag = ''; }
    if (v.due && v.due !== 'any') {
      if (LEGACY_DUE[v.due]) v.filters.push({ f: 'due', op: LEGACY_DUE[v.due], v: null });
      v.due = 'any';
    }
    /* ชั้นแรกของการเรียงกับ sort/sortDir ต้องตรงกันเสมอ */
    if (!v.sort || v.sort === 'manual') v.sorts = [];
    else if (!v.sorts.length || v.sorts[0].k !== v.sort || v.sorts[0].d !== v.sortDir) {
      var rest = v.sorts.filter(function (s) { return s && s.k !== v.sort; });
      v.sorts = [{ k: v.sort, d: v.sortDir === 'desc' ? 'desc' : 'asc' }].concat(rest);
    }
    return v;
  }

  /** ตั้งการเรียงหลายชั้นทีเดียว แล้วคัดลอกชั้นแรกไปไว้ที่ sort/sortDir */
  function setSorts(v, list) {
    var seen = {};
    v.sorts = (list || []).filter(function (s) {
      if (!s || !s.k || s.k === 'manual' || seen[s.k]) return false;
      seen[s.k] = true;
      return true;
    }).slice(0, 5);
    v.sort = v.sorts.length ? v.sorts[0].k : 'manual';
    v.sortDir = v.sorts.length ? v.sorts[0].d : 'asc';
    return v;
  }

  /** เก็บเฉพาะคีย์ที่ต่างจากค่าเริ่มต้น — ใช้ตอนบันทึกลงข้อมูลกลาง */
  function viewDiff(v) {
    var base = defaultView(), out = {};
    fillView(v);
    Object.keys(v).forEach(function (k) {
      if (!(k in base)) return;
      if (JSON.stringify(v[k]) !== JSON.stringify(base[k])) out[k] = clone(v[k]);
    });
    return out;
  }

  /* ---------- ตัวสร้างตัวกรอง ---------- */

  var ME = '@me';

  var FILTER_BUILTIN = [
    { id: 'assignee',    label: 'ผู้รับผิดชอบ',  kind: 'person' },
    { id: 'createdBy',   label: 'สร้างโดย',      kind: 'person' },
    { id: 'section',     label: 'เซกชัน',       kind: 'select' },
    { id: 'priority',    label: 'ความสำคัญ',    kind: 'select' },
    { id: 'type',        label: 'ชนิดงาน',      kind: 'select' },
    { id: 'cstatus',     label: 'สถานะ (ชนิดงาน)', kind: 'select' },
    { id: 'tags',        label: 'แท็ก',         kind: 'multi' },
    { id: 'due',         label: 'กำหนดส่ง',     kind: 'date' },
    { id: 'start',       label: 'วันเริ่ม',      kind: 'date' },
    { id: 'created',     label: 'วันที่สร้าง',   kind: 'date' },
    { id: 'completedOn', label: 'วันที่ทำเสร็จ', kind: 'date' },
    { id: 'modified',    label: 'แก้ไขล่าสุด',   kind: 'date' },
    { id: 'completed',   label: 'ทำเสร็จแล้ว',  kind: 'bool' },
    { id: 'blocked',     label: 'ถูกบล็อกอยู่',  kind: 'bool' },
    { id: 'name',        label: 'ชื่องาน',      kind: 'text' },
    { id: 'estimate',    label: 'เวลาประมาณ (ชม.)', kind: 'number' },
    { id: 'actual',      label: 'เวลาจริง (ชม.)',   kind: 'number' }
  ];

  var FILTER_OPS = {
    person: [['is', 'เป็น'], ['not', 'ไม่เป็น'], ['empty', 'ว่าง'], ['notempty', 'ไม่ว่าง']],
    select: [['is', 'เป็น'], ['not', 'ไม่เป็น'], ['empty', 'ว่าง'], ['notempty', 'ไม่ว่าง']],
    multi:  [['any', 'มีอย่างใดอย่างหนึ่ง'], ['all', 'มีครบทุกค่า'], ['none', 'ไม่มี'],
             ['empty', 'ว่าง'], ['notempty', 'ไม่ว่าง']],
    date:   [['overdue', 'เลยมาแล้ว'], ['today', 'วันนี้'], ['week', 'ภายใน 7 วันข้างหน้า'],
             ['thisweek', 'สัปดาห์นี้'], ['nextweek', 'สัปดาห์หน้า'],
             ['next', 'ภายใน N วันข้างหน้า'], ['last', 'ย้อนหลัง N วัน'],
             ['before', 'ก่อนวันที่'], ['after', 'หลังวันที่'], ['on', 'ตรงวันที่'], ['between', 'ระหว่าง'],
             ['empty', 'ว่าง'], ['notempty', 'ไม่ว่าง']],
    number: [['eq', '='], ['ne', '≠'], ['gt', '>'], ['gte', '≥'], ['lt', '<'], ['lte', '≤'],
             ['empty', 'ว่าง'], ['notempty', 'ไม่ว่าง']],
    text:   [['contains', 'มีคำว่า'], ['notcontains', 'ไม่มีคำว่า'], ['empty', 'ว่าง'], ['notempty', 'ไม่ว่าง']],
    bool:   [['yes', 'ใช่'], ['no', 'ไม่ใช่']]
  };

  /* ค้นหาขั้นสูง (2c) — เงื่อนไขชุดเดียวกับตัวกรองของโปรเจกต์ บวกของที่มีความหมายเมื่อค้นข้ามโปรเจกต์
   * ใช้ projectId = '*' กับ filterFields / filterField / filterChoices */
  var SEARCH_BUILTIN = [
    { id: 'project',    label: 'โปรเจกต์',          kind: 'multi' },
    { id: 'psection',   label: 'เซกชัน',   kind: 'multi' },
    { id: 'assignedBy', label: 'มอบหมายโดย',        kind: 'person' },
    { id: 'followers',  label: 'ผู้ติดตาม',          kind: 'multi' },
    { id: 'attachment', label: 'มีไฟล์แนบ',         kind: 'bool' },
    { id: 'blocking',   label: 'กำลังบล็อกงานอื่น',  kind: 'bool' },
    { id: 'subtask',    label: 'เป็นงานย่อย',        kind: 'bool' }
  ];

  /** ฟิลด์ที่สร้างเองทุกอันที่คนนี้เห็น (โปรเจกต์ที่เข้าได้ + คลังฟิลด์) ไม่ซ้ำรหัส */
  function visibleFieldDefs() {
    var out = [], seen = {};
    (db.fieldLib || []).forEach(function (f) { seen[f.id] = true; out.push({ f: f, lib: true }); });
    visibleProjects().forEach(function (p) {
      (p.fields || []).forEach(function (f) {
        if (seen[f.id]) return;
        seen[f.id] = true;
        out.push({ f: f, p: p });
      });
    });
    return out;
  }

  /** ฟิลด์ที่กรองได้ในโปรเจกต์นี้ — ของในตัวก่อน ตามด้วยฟิลด์ที่สร้างเอง  ('*' = ค้นหาขั้นสูง) */
  function filterFields(projectId) {
    if (String(projectId || '').indexOf('pf:') === 0) return pfFilterFields(projectId.slice(3));   // 4a — แถวของพอร์ตโฟลิโอ
    if (projectId === '*') {
      var all = FILTER_BUILTIN.filter(function (x) { return x.id !== 'section'; }).concat(SEARCH_BUILTIN);
      visibleFieldDefs().forEach(function (x) {
        all.push({ id: 'field:' + x.f.id, label: x.f.name + (x.p ? ' · ' + x.p.name : ''),
          kind: fieldKind(x.f), field: x.f, custom: true });
      });
      return all;
    }
    /* 3a — เงื่อนไขของอัตโนมัติ 'a:<pid>' = ของโปรเจกต์นั้น + "อยู่ในโปรเจกต์ใดก็ได้" */
    if (String(projectId || '').indexOf('a:') === 0) {
      return filterFields(projectId.slice(2)).concat([SEARCH_BUILTIN[0]]);
    }
    var p = project(projectId);
    var out = FILTER_BUILTIN.filter(function (x) { return x.id !== 'priority' || !p || projectUsesPriority(p); });
    ((p && p.fields) || []).forEach(function (f) {
      out.push({ id: 'field:' + f.id, label: f.name, kind: fieldKind(f), field: f, custom: true });
    });
    return out;
  }

  function filterField(projectId, fid) {
    return filterFields(projectId).filter(function (x) { return x.id === fid; })[0] || null;
  }

  /** ตัวเลือกให้ติ๊กของเงื่อนไขชนิดคน/ตัวเลือก [[ค่า, ป้าย, สี]] */
  function filterChoices(projectId, fid) {
    if (String(projectId || '').indexOf('pf:') === 0) return pfFilterChoices(projectId.slice(3), fid);
    var def = filterField(projectId, fid);
    if (String(projectId || '').indexOf('a:') === 0) projectId = projectId.slice(2);
    var p = project(projectId);
    if (!def) return [];
    if (def.kind === 'person' || fid === 'followers') {
      return [[ME, 'ฉัน', null]].concat(orgPeople()
        .map(function (u) { return [u.id, u.name, u.color]; }));
    }
    if (fid === 'project') {
      return visibleProjects().map(function (x) { return [x.id, x.name, x.color]; });
    }
    if (fid === 'psection') {
      var secs = [];
      visibleProjects().forEach(function (x) {
        x.sections.forEach(function (s) { secs.push([s.id, x.name + ' › ' + s.name, x.color]); });
      });
      return secs;
    }
    if (fid === 'section') return (p ? p.sections : []).map(function (s) { return [s.id, s.name, null]; });
    if (fid === 'priority') return PRIORITIES.filter(function (x) { return x.id !== 'none'; })
      .map(function (x) { return [x.id, x.label, x.color]; });
    if (fid === 'type') return typeChoices(projectId).map(function (x) { return [x.id, (x.custom ? x.icon + ' ' : '') + x.label, null]; });
    if (fid === 'cstatus') return statusChoices(projectId);
    if (fid === 'tags') return allTags().map(function (x) { return [x, x, null]; });
    if (def.field && def.field.options) {
      return def.field.options.map(function (o) { return [o.name, o.name, o.color]; });
    }
    return [];
  }

  /** วันที่แก้ไขล่าสุดของงาน — บรรทัดล่าสุดในประวัติ ไม่มีก็ใช้วันที่สร้าง */
  function lastModified(taskId) {
    var st = index().storyByTask[taskId] || [];
    var best = '';
    st.forEach(function (s) { if ((s.createdAt || '') > best) best = s.createdAt; });
    if (best) return dayOf(best);
    var t = task(taskId);
    return t && t.createdAt ? dayOf(t.createdAt) : null;
  }

  /** ค่าดิบของงานในฟิลด์หนึ่ง ใช้ทั้งกรอง เรียง จัดกลุ่ม และสรุปท้ายคอลัมน์ */
  function taskValue(t, fid, m) {
    switch (fid) {
      case 'assignee':    return t.assigneeId || null;
      case 'createdBy':   return t.createdBy || null;
      case 'section':     return m ? m.sectionId : null;
      case 'priority':    return t.priority && t.priority !== 'none' ? t.priority : null;
      case 'type':        return t.ctype || baseType(t);     // 3b — ชนิดกำหนดเองแทนชนิดพื้นฐาน
      case 'cstatus':     return t.cstatus || null;
      case 'tags':        return t.tags || [];
      case 'due':         return t.dueOn || null;
      case 'start':       return t.startOn || null;
      case 'created':     return t.createdAt ? dayOf(t.createdAt) : null;
      case 'completedOn': return t.completedAt ? dayOf(t.completedAt) : null;
      case 'modified':    return lastModified(t.id);
      case 'completed':   return !!t.completed;
      case 'blocked':     return !t.completed && isBlocked(t.id);
      case 'name':        return t.name;
      /* 2c — ค้นหาขั้นสูง โปรเจกต์/คอลัมน์ของงานย่อยยึดงานต้นทาง */
      case 'assignedBy':  return t.assigneeId ? (t.assignedBy || null) : null;
      case 'followers':   return t.followers || [];
      case 'attachment':  return !!(t.attachments && t.attachments.length);
      case 'blocking':    return blocking(t.id).some(function (x) { return !x.completed; });
      case 'subtask':     return !!t.parentId;
      case 'estimate':    var re3 = timeRollup(t); return re3.hasEst ? Math.round(re3.est / 0.6) / 100 : null;   // 3c — ชั่วโมง
      case 'actual':      var ra3 = timeRollup(t).act; return ra3 ? Math.round(ra3 / 0.6) / 100 : null;
      case 'project':
      case 'psection':
        return (index().memByTask[rootOf(t).id] || []).map(function (x) {
          return fid === 'project' ? x.projectId : x.sectionId;
        });
    }
    if (fid && fid.indexOf('field:') === 0) {
      var v = fieldValue(t.id, fid.slice(6));
      if (v !== null && v !== undefined) {
        var fd = fieldDef(fid.slice(6));
        if (fd && fd.type === 'id') return fieldText(fd, v);   // กรองรหัสงานด้วยข้อความ REQ-12
        if (fd && fd.type === 'ref') return refNames(v) || null;   // 3c — กรองฟิลด์อ้างอิงด้วยชื่อ
      }
      return v === undefined ? null : v;
    }
    return null;
  }

  function meIs(list) {
    return [].concat(list || []).map(function (x) { return x === ME ? db.currentUserId : x; });
  }

  function condKind(fid) {
    var b = FILTER_BUILTIN.concat(SEARCH_BUILTIN).filter(function (x) { return x.id === fid; })[0];
    if (b) return b.kind;
    if (fid && fid.indexOf('field:') === 0) {
      var f = fieldDef(fid.slice(6));
      return f ? fieldKind(f) : null;
    }
    return null;
  }

  /** ตรงเงื่อนไขหนึ่งแถวไหม — เงื่อนไขที่ยังกรอกไม่ครบถือว่าผ่าน ไม่ซ่อนงานทั้งหมดตอนกำลังเลือกค่า */
  function matchCond(t, c, m) {
    if (!c || !c.f) return true;
    var kind = condKind(c.f);
    if (!kind) return true;                         // ฟิลด์ถูกลบไปแล้ว
    return matchValue(kind, taskValue(t, c.f, m), c, c.f === 'due' && t.completed);
  }

  /** ตรงเงื่อนไขไหม เมื่อรู้ชนิดและค่าแล้ว — ใช้ร่วมกับแถวของพอร์ตโฟลิโอ (4a)
   *  doneSkipOverdue = ค่านี้เป็นกำหนดส่งของของที่เสร็จแล้ว จึงไม่นับว่าเลยกำหนด */
  function matchValue(kind, val, c, doneSkipOverdue) {
    var empty = val === null || val === undefined || val === '' || (Array.isArray(val) && !val.length);
    var op = c.op;
    if (op === 'empty') return kind === 'bool' ? !val : empty;
    if (op === 'notempty') return kind === 'bool' ? !!val : !empty;
    var td = today();
    if (kind === 'person' || kind === 'select') {
      var want = meIs(c.v);
      if (!want.length) return true;
      var hit = !empty && want.indexOf(val) >= 0;
      return op === 'not' ? !hit : hit;
    }
    if (kind === 'multi') {
      var w = meIs(c.v);
      if (!w.length) return true;
      var arr = empty ? [] : [].concat(val);
      var has = function (x) { return arr.indexOf(x) >= 0; };
      if (op === 'all') return w.every(has);
      if (op === 'none') return !w.some(has);
      return w.some(has);
    }
    if (kind === 'bool') return op === 'no' ? !val : !!val;
    if (kind === 'text') {
      if (!c.v) return true;
      var hay = String(val || '').toLowerCase(), q = String(c.v).toLowerCase();
      return op === 'notcontains' ? hay.indexOf(q) < 0 : hay.indexOf(q) >= 0;
    }
    if (kind === 'number') {
      if (c.v === '' || c.v === null || c.v === undefined || isNaN(+c.v)) return true;
      if (empty) return false;
      var n = +val, x = +c.v;
      return op === 'ne' ? n !== x : op === 'gt' ? n > x : op === 'gte' ? n >= x
        : op === 'lt' ? n < x : op === 'lte' ? n <= x : n === x;
    }
    if (kind === 'date') {
      var d = empty ? null : String(val).slice(0, 10);
      if (op === 'overdue') return !!d && d < td && !doneSkipOverdue;
      if (op === 'today') return d === td;
      if (op === 'week') return !!d && d >= td && d <= addDays(td, 7);
      if (op === 'thisweek' || op === 'nextweek') {
        /* สัปดาห์ปฏิทิน จันทร์–อาทิตย์ */
        var wk0 = addDays(td, -((new Date(td + 'T00:00:00').getDay() + 6) % 7) + (op === 'nextweek' ? 7 : 0));
        return !!d && d >= wk0 && d <= addDays(wk0, 6);
      }
      var N = Math.max(0, parseInt(c.v, 10) || 0);
      if (op === 'next') return !!d && d >= td && d <= addDays(td, N);
      if (op === 'last') return !!d && d <= td && d >= addDays(td, -N);
      if (op === 'between') {
        var a = c.v && c.v[0], b = c.v && c.v[1];
        if (!a && !b) return true;
        return !!d && (!a || d >= a) && (!b || d <= b);
      }
      if (!c.v) return true;
      if (op === 'before') return !!d && d < c.v;
      if (op === 'after') return !!d && d > c.v;
      if (op === 'on') return d === c.v;
    }
    return true;
  }

  function matchesFilter(t, f, m) {
    if (f.assignee && t.assigneeId !== f.assignee) return false;
    if (f.priority && t.priority !== f.priority) return false;
    if (f.tag && t.tags.indexOf(f.tag) < 0) return false;
    if (!f.showCompleted && t.completed) return false;
    /* ค้นในชื่อ รายละเอียด แท็ก และชื่อผู้รับผิดชอบ
     * ที่รวมชื่อคนด้วยเพราะ "งานของสมชายในโปรเจกต์นี้" เป็นสิ่งที่คนพิมพ์หากันจริง
     * โดยไม่ต้องไปเปิดตัวกรองผู้รับผิดชอบอีกที */
    if (f.q) {
      var q = f.q.trim().toLowerCase();
      if (q) {
        var au = user(t.assigneeId);
        var hay = (t.name + ' ' + plainText(t.notes, true) + ' ' + (t.tags || []).join(' ') +
                   ' ' + (au ? au.name : '')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
    }
    if (f.due && f.due !== 'any') {
      var td = today();
      if (f.due === 'none' && t.dueOn) return false;
      if (f.due === 'overdue' && !(t.dueOn && t.dueOn < td && !t.completed)) return false;
      if (f.due === 'today' && t.dueOn !== td) return false;
      if (f.due === 'week' && !(t.dueOn && t.dueOn >= td && t.dueOn <= addDays(td, 7))) return false;
      if (f.due === 'thisweek' || f.due === 'nextweek') {      // เก็บตก 2 — สัปดาห์ปฏิทิน จันทร์–อาทิตย์
        var lw0 = addDays(td, -((new Date(td + 'T00:00:00').getDay() + 6) % 7) + (f.due === 'nextweek' ? 7 : 0));
        if (!(t.dueOn && t.dueOn >= lw0 && t.dueOn <= addDays(lw0, 6))) return false;
      }
    }
    var conds = f.filters || [];
    for (var i = 0; i < conds.length; i++) {
      if (!matchCond(t, conds[i], m)) return false;
    }
    return true;
  }

  /** จำนวนเงื่อนไขที่ใช้อยู่ (ไว้ติดบนปุ่มตัวกรอง) */
  function filterCount(v) {
    var n = (v.filters || []).length;
    if (v.assignee) n++;
    if (v.priority) n++;
    if (v.tag) n++;
    if (v.due && v.due !== 'any') n++;
    if (!v.showCompleted) n++;
    return n;
  }

  function prioRank(id) {
    var p = PRIORITIES.filter(function (x) { return x.id === id; })[0];
    return p ? p.rank : 9;
  }

  /** ค่าที่ใช้เทียบของฟิลด์ที่สร้างเอง แปลงให้เทียบกันได้ตามชนิด */
  function fieldSortKey(t, fieldId) {
    var rd3 = fieldDef(fieldId);
    if (rd3 && rd3.type === 'ref') return refNames(fieldValue(t.id, fieldId)) || null;
    var v = fieldValue(t.id, fieldId);
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return v;
    if (v.length && typeof v !== 'string') return v.join(', ');   // multi-select
    var u = user(v);
    return u ? u.name : String(v);
  }

  /** เทียบสองงานด้วยคีย์เดียว ช่องว่างไปอยู่ท้ายเสมอไม่ว่าจะเรียงทางไหน */
  function cmpBy(ta, tb, sort, sign) {
    var fieldId = (sort.indexOf('field:') === 0) ? sort.slice(6) : null;
    var va, vb;
    if (fieldId) { va = fieldSortKey(ta, fieldId); vb = fieldSortKey(tb, fieldId); }
    else if (sort === 'priority') {
      va = ta.priority === 'none' ? null : prioRank(ta.priority);
      vb = tb.priority === 'none' ? null : prioRank(tb.priority);
    } else if (sort === 'name') { va = ta.name; vb = tb.name; }
    else if (sort === 'cstatus') { va = statusRank(ta); vb = statusRank(tb); }      // 3b — ตามลำดับสถานะ
    else if (sort === 'type') { va = L(typeName(ta)); vb = L(typeName(tb)); }
    else if (sort === 'assignee' || sort === 'createdBy') {
      var ua = user(sort === 'assignee' ? ta.assigneeId : ta.createdBy);
      var ub = user(sort === 'assignee' ? tb.assigneeId : tb.createdBy);
      va = ua ? ua.name : null; vb = ub ? ub.name : null;
    } else if (sort === 'created') {
      /* วันที่สร้างแบบ "น้อยไปมาก" เดิมคือใหม่สุดก่อน คงไว้ คนที่ใช้อยู่จะไม่เห็นลำดับกลับหัว */
      va = ta.createdAt || null; vb = tb.createdAt || null;
      if (va && vb && va !== vb) return sign * (va < vb ? 1 : -1);
    } else {
      va = taskValue(ta, sort); vb = taskValue(tb, sort);
    }
    if ((va === null || va === undefined) && (vb === null || vb === undefined)) return 0;
    if (va === null || va === undefined) return 1;
    if (vb === null || vb === undefined) return -1;
    if (typeof va === 'number' && typeof vb === 'number') return sign * (va - vb);
    return sign * String(va).localeCompare(String(vb), 'th');
  }

  /** เรียง [{task}] — รับได้ทั้ง (items, 'key', 'asc') แบบเดิม และ (items, [{k, d}, …]) แบบหลายชั้น */
  function sortItems(items, sort, dir) {
    var keys = Array.isArray(sort) ? sort
      : (!sort || sort === 'manual') ? [] : [{ k: sort, d: dir }];
    keys = keys.filter(function (s) { return s && s.k && s.k !== 'manual'; });
    if (!keys.length) return items;
    var copy = items.slice();
    copy.sort(function (a, b) {
      for (var i = 0; i < keys.length; i++) {
        var r = cmpBy(a.task, b.task, keys[i].k, keys[i].d === 'desc' ? -1 : 1);
        if (r) return r;
      }
      return 0;
    });
    return copy;
  }

  /** คนที่ควรมีกลุ่มเมื่อ "แสดงกลุ่มว่าง" — สมาชิกโปรเจกต์ ไม่มีรายชื่อก็ทุกคนที่ใช้งานอยู่ */
  function groupPeople(projectId) {
    var mem = projectMembers(projectId).map(function (m) { return m.userId; });
    var p = project(projectId);
    if (p && p.owner && mem.indexOf(p.owner) < 0) mem.push(p.owner);
    return orgPeople().filter(function (u) {
      return (!mem.length || mem.indexOf(u.id) >= 0);
    });
  }

  /** คืน [{key, label, items, set}] ตามการจัดกลุ่มที่เลือก
   *  set = { by, key } ค่าที่ต้องตั้งให้งานที่ถูกลากมาวางในกลุ่มนี้ (null = วางไม่ได้)
   *  opts.showEmpty  แสดงกลุ่มที่ว่าง (ตัวเลือกที่ยังไม่มีงาน คนที่ยังไม่มีงาน) */
  function groupItems(projectId, items, group, opts) {
    opts = opts || {};
    var showEmpty = !!opts.showEmpty;
    var out = [];
    function push(g) { if (showEmpty || g.items.length) out.push(g); }
    var fieldId = group && group.indexOf('field:') === 0 ? group.slice(6) : null;
    var f = fieldId ? ((project(projectId) || {}).fields || []).filter(function (x) { return x.id === fieldId; })[0] : null;
    if (fieldId && !f) group = 'section';           // ฟิลด์ถูกลบไปแล้ว กลับไปจัดตามคอลัมน์

    if (group === 'assignee' || (f && f.type === 'person')) {
      var val = function (x) { return f ? (fieldValue(x.task.id, f.id) || '') : (x.task.assigneeId || ''); };
      var by = f ? group : 'assignee';
      var seen = {};
      items.forEach(function (x) { seen[val(x)] = true; });
      var people = showEmpty ? groupPeople(projectId) : [];
      db.users.forEach(function (u) {
        if (!seen[u.id] && people.indexOf(u) < 0) return;
        out.push({
          key: u.id, label: u.name, user: u, set: { by: by, key: u.id },
          items: items.filter(function (x) { return val(x) === u.id; })
        });
      });
      push({ key: '', label: f ? 'ไม่ระบุ' : 'ยังไม่มอบหมาย', set: { by: by, key: '' },
        items: items.filter(function (x) { return !val(x) || !user(val(x)); }) });      // คนที่ถูกลบไปแล้วก็นับเป็นไม่ระบุ งานไม่หายจากหน้า
    } else if (f && (f.type === 'select' || f.type === 'multi')) {
      (f.options || []).forEach(function (o) {
        push({
          key: o.name, label: o.name, color: o.color, set: f.type === 'select' ? { by: group, key: o.name } : null,
          items: items.filter(function (x) {
            var v = fieldValue(x.task.id, f.id);
            return f.type === 'multi' ? [].concat(v || []).indexOf(o.name) >= 0 : v === o.name;
          })
        });
      });
      /* ค่าที่ไม่อยู่ในตัวเลือกแล้ว (ตัวเลือกถูกลบ) งานยังเก็บค่าเดิมไว้ — โชว์เป็นกลุ่มของตัวเอง เดิมงานหายจากหน้าทั้งที่ยังอยู่ */
      var optNames = (f.options || []).map(function (o) { return o.name; }), lost = [];
      items.forEach(function (x) {
        var vs = [].concat(fieldValue(x.task.id, f.id) || []);
        if (vs.some(function (v) { return optNames.indexOf(v) >= 0; })) return;
        vs.forEach(function (v) { if (typeof v === 'string' && v && lost.indexOf(v) < 0) lost.push(v); });
      });
      lost.sort().forEach(function (v) {
        push({ key: v, label: v, note: 'ตัวเลือกที่ลบแล้ว', set: null, items: items.filter(function (x) {
          return [].concat(fieldValue(x.task.id, f.id) || []).filter(function (z) { return lost.indexOf(z) >= 0; })[0] === v &&
            ![].concat(fieldValue(x.task.id, f.id) || []).some(function (z) { return optNames.indexOf(z) >= 0; });
        }) });
      });
      push({ key: '', label: 'ไม่มีค่า', set: f.type === 'select' ? { by: group, key: '' } : null,
        items: items.filter(function (x) {
          var v = fieldValue(x.task.id, f.id);
          return v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
        }) });
    } else if (f && f.type === 'date') {
      /* ฟิลด์วันที่จัดเป็นรายเดือน เรียงตามเวลา งานที่ไม่มีวันอยู่ท้าย */
      var months = {};
      items.forEach(function (x) {
        var v = fieldValue(x.task.id, f.id);
        if (v) months[String(v).slice(0, 7)] = true;
      });
      Object.keys(months).sort().forEach(function (mk) {
        out.push({ key: mk, label: mk, month: mk, set: null,
          items: items.filter(function (x) { return String(fieldValue(x.task.id, f.id) || '').slice(0, 7) === mk; }) });
      });
      push({ key: '', label: 'ไม่มีวันที่', set: { by: group, key: '' },
        items: items.filter(function (x) { return !fieldValue(x.task.id, f.id); }) });
    } else if (f) {
      out.push({ key: 'all', label: 'ทั้งหมด', items: items, set: null });
    } else if (group === 'cstatus') {
      /* 3b — คอลัมน์ตามสถานะของชนิดงานกำหนดเอง ลากลง = ตั้งสถานะ (เปลี่ยนชนิดให้ถ้ายังไม่ใช่ชนิดนั้น) */
      var tys = projectTypes(projectId), known = {};
      tys.forEach(function (ty) {
        ty.statuses.forEach(function (s) {
          known[s.id] = true;
          push({ key: s.id, label: tys.length > 1 ? ty.name + ' · ' + s.name : s.name, color: s.color,
            set: { by: 'cstatus', key: s.id },
            items: items.filter(function (x) { return x.task.cstatus === s.id; }) });
        });
      });
      push({ key: '', label: 'ไม่มีสถานะ', set: null,
        items: items.filter(function (x) { return !known[x.task.cstatus]; }) });
    } else if (group === 'type') {
      var seenTy = {};
      typeChoices(projectId).forEach(function (c) {
        seenTy[c.id] = true;
        push({ key: c.id, label: c.label, set: { by: 'type', key: c.id },
          items: items.filter(function (x) { return (x.task.ctype || baseType(x.task)) === c.id; }) });
      });
      push({ key: '_other', label: 'ชนิดของโปรเจกต์อื่น', set: null,
        items: items.filter(function (x) { return !seenTy[x.task.ctype || baseType(x.task)]; }) });
    } else if (group === 'priority') {
      PRIORITIES.forEach(function (p) {
        push({ key: p.id, label: p.label, color: p.id === 'none' ? null : p.color,
          set: { by: 'priority', key: p.id },
          items: items.filter(function (x) { return (x.task.priority || 'none') === p.id; }) });
      });
    } else if (group === 'due') {
      var td = today();
      var defs = [
        ['overdue', 'เลยกำหนด', function (t) { return t.dueOn && t.dueOn < td && !t.completed; }],
        ['today', 'วันนี้', function (t) { return t.dueOn === td; }],
        ['week', 'ภายใน 7 วัน', function (t) { return t.dueOn && t.dueOn > td && t.dueOn <= addDays(td, 7); }],
        ['later', 'หลังจากนั้น', function (t) { return t.dueOn && t.dueOn > addDays(td, 7); }],
        ['none', 'ไม่มีกำหนด', function (t) { return !t.dueOn; }],
        ['past', 'ผ่านมาแล้ว', function (t) { return t.dueOn && t.dueOn < td && t.completed; }]
      ];
      defs.forEach(function (d) {
        var sub = items.filter(function (x) { return d[2](x.task); });
        push({ key: d[0], label: d[1], items: sub, set: null });
      });
    } else if (group === 'none') {
      out.push({ key: 'all', label: 'ทั้งหมด', items: items, set: null });
    } else {
      var p = project(projectId);
      p.sections.forEach(function (s) {
        out.push({
          key: s.id, label: s.name, isSection: true, set: { by: 'section', key: s.id },
          items: items.filter(function (x) { return x.membership.sectionId === s.id; })
        });
      });
    }
    return out;
  }

  /** filter + sort + group รวบเป็นก้อนเดียวให้ view เรียกใช้
   *  opts.group ใช้แทน view.group (บอร์ดจัดคอลัมน์ด้วย bGroup)  opts.showEmpty แทน view.showEmpty */
  function viewGroups(projectId, view, opts) {
    opts = opts || {};
    var items = viewItems(projectId, view);
    var groups = groupItems(projectId, items, opts.group || view.group,
      { showEmpty: 'showEmpty' in opts ? opts.showEmpty : view.showEmpty });
    var keys = view.sorts && view.sorts.length ? view.sorts : view.sort;
    groups.forEach(function (g) { g.items = sortItems(g.items, keys, view.sortDir); });
    return groups;
  }

  /** งานในโปรเจกต์ที่ผ่านตัวกรอง (ยังไม่จัดกลุ่ม ไม่เรียง) */
  function viewItems(projectId, view) {
    return tasksInProject(projectId).filter(function (x) {
      return matchesFilter(x.task, view, x.membership);
    });
  }

  /* ---------- คอลัมน์ของรายการ ----------
   * ของในตัวที่เปิดไว้ตั้งแต่ต้นคือผู้รับผิดชอบกับกำหนดส่ง ที่เหลือซ่อนไว้ให้เปิดเอง
   * ฟิลด์ที่สร้างเองแสดงเป็นค่าเริ่มต้น (สร้างมาก็เพราะอยากเห็น) */
  var LIST_COLS = [
    { id: 'assignee',    label: 'ผู้รับผิดชอบ',  w: 170, on: true,  sort: 'assignee' },
    { id: 'due',         label: 'กำหนดส่ง',     w: 148, on: true,  sort: 'due' },
    { id: 'start',       label: 'วันเริ่ม',      w: 130, on: false, sort: 'start' },
    { id: 'priority',    label: 'ความสำคัญ',    w: 130, on: false, sort: 'priority' },
    { id: 'tags',        label: 'แท็ก',         w: 170, on: false },
    { id: 'created',     label: 'วันที่สร้าง',   w: 130, on: false, sort: 'created' },
    { id: 'createdBy',   label: 'สร้างโดย',      w: 160, on: false, sort: 'createdBy' },
    { id: 'completedOn', label: 'วันที่ทำเสร็จ', w: 140, on: false, sort: 'completedOn' },
    { id: 'modified',    label: 'แก้ไขล่าสุด',   w: 140, on: false, sort: 'modified' },
    { id: 'blockedBy',   label: 'ถูกบล็อกโดย',   w: 190, on: false },
    { id: 'blocking',    label: 'กำลังบล็อก',    w: 190, on: false },
    { id: 'cstatus',     label: 'สถานะ',        w: 150, on: false, sort: 'cstatus' },
    { id: 'estimate',    label: 'เวลาประมาณ',   w: 120, on: false, sort: 'estimate' },
    { id: 'actual',      label: 'เวลาจริง',     w: 120, on: false, sort: 'actual' }
  ];

  /** ทุกคอลัมน์ตามลำดับที่ผู้ใช้จัด พร้อมสถานะเปิด/ปิด */
  function listColumns(projectId, v) {
    var p = project(projectId);
    var hasTypes = !!(p && p.types && p.types.length);
    var usesPrio = projectUsesPriority(p);
    var all = LIST_COLS.filter(function (c) { return c.id !== 'priority' || usesPrio; }).map(function (c) {
      /* 3b — คอลัมน์สถานะเปิดเองเมื่อโปรเจกต์มีชนิดงานกำหนดเอง */
      var dflt = c.id === 'cstatus' ? hasTypes : c.on;
      return { id: c.id, label: c.label, w: c.w, sort: c.sort || null, builtin: true,
        on: v.colShow && (c.id in v.colShow) ? !!v.colShow[c.id] : dflt, wkey: c.id };
    });
    ((p && p.fields) || []).forEach(function (f) {
      var id = 'field:' + f.id;
      all.push({ id: id, label: f.name, w: 158, sort: id, field: f, wkey: f.id,
        on: v.colShow && (id in v.colShow) ? !!v.colShow[id] : true });
    });
    var order = (v.cols || []);
    all.sort(function (a, b) {
      var ia = order.indexOf(a.id), ib = order.indexOf(b.id);
      if (ia < 0 && ib < 0) return a.field && b.field ? (b.field.important ? 1 : 0) - (a.field.important ? 1 : 0) : 0;   // 4b ฟิลด์สำคัญขึ้นก่อน
      if (ia < 0) return 1;
      if (ib < 0) return -1;
      return ia - ib;
    });
    return all;
  }

  var FOOT_FNS = [
    ['none', 'ไม่แสดง'], ['sum', 'ผลรวม'], ['avg', 'ค่าเฉลี่ย'], ['min', 'ต่ำสุด'],
    ['max', 'สูงสุด'], ['count', 'จำนวนที่กรอก']
  ];

  /** สรุปท้ายคอลัมน์ตัวเลขของงานชุดหนึ่ง คืนตัวเลข (หรือ null ถ้าไม่มีอะไรให้สรุป) */
  function footValue(tasks, fieldId, fn) {
    if (fieldId === 'estimate' || fieldId === 'actual') {      // 3c — ชั่วโมง (รวมงานย่อย)
      var hv = tasks.map(function (t) { return taskValue(t, fieldId); }).filter(function (v) { return v !== null; });
      if (fn === 'count') return hv.length;
      if (!hv.length) return null;
      if (fn === 'avg') return hv.reduce(function (a, b) { return a + b; }, 0) / hv.length;
      if (fn === 'min') return Math.min.apply(null, hv);
      if (fn === 'max') return Math.max.apply(null, hv);
      return hv.reduce(function (a, b) { return a + b; }, 0);
    }
    var nums = [];
    tasks.forEach(function (t) {
      var v = fieldValue(t.id, fieldId);
      if (typeof v === 'number' && !isNaN(v)) nums.push(v);
      else if (v !== null && v !== undefined && v !== '' && !isNaN(+v)) nums.push(+v);
    });
    if (fn === 'count') return nums.length;
    if (!nums.length) return null;
    if (fn === 'avg') return nums.reduce(function (a, b) { return a + b; }, 0) / nums.length;
    if (fn === 'min') return Math.min.apply(null, nums);
    if (fn === 'max') return Math.max.apply(null, nums);
    return nums.reduce(function (a, b) { return a + b; }, 0);
  }

  /* ---------- การ์ดบอร์ด ---------- */
  var CARD_PARTS = [
    { id: 'cover',    label: 'รูปปก',        on: true },
    { id: 'assignee', label: 'ผู้รับผิดชอบ',  on: true },
    { id: 'due',      label: 'กำหนดส่ง',     on: true },
    { id: 'priority', label: 'ความสำคัญ',    on: true },
    { id: 'subtasks', label: 'จำนวนงานย่อย', on: true },
    { id: 'counts',   label: 'ความเห็น ไฟล์แนบ และถูกใจ', on: true },   // บอร์ดแบบ Asana — ตัวนับท้ายการ์ด
    { id: 'tags',     label: 'แท็ก',         on: false }
  ];

  /** การ์ดแสดงส่วนนี้ไหม — ส่วนในตัวมีค่าเริ่มต้น ฟิลด์ที่สร้างเองซ่อนไว้จนกว่าจะเลือก */
  function cardShows(v, key) {
    var o = v.bCard || {};
    if (key in o) return !!o[key];
    var c = CARD_PARTS.filter(function (x) { return x.id === key; })[0];
    return c ? c.on : false;
  }

  /** ตั้งค่าของกลุ่มให้งานที่ถูกลากมาวาง ยังไม่ commit (ผู้เรียก snapshot/commit เอง) */
  function applyGroupValue(taskId, projectId, by, key, beforeId) {
    var t = task(taskId);
    if (!t || !by) return;
    if (by === 'section') {
      var m = db.memberships.filter(function (x) { return x.taskId === taskId && x.projectId === projectId; })[0];
      if (!m || !section(projectId, key)) return;
      var list = tasksInSection(projectId, key).filter(function (x) { return x.task.id !== taskId; });
      var at = -1;
      if (beforeId) list.forEach(function (x, i) { if (x.task.id === beforeId) at = i; });
      setSectionRaw(m, key, slotPos(list, at));
      return;
    }
    if (by === 'assignee') {
      if ((t.assigneeId || '') !== (key || '')) updateTask(taskId, { assigneeId: key || null }, { quiet: true });
      return;
    }
    if (by === 'priority') {
      if ((t.priority || 'none') !== (key || 'none')) updateTask(taskId, { priority: key || 'none' }, { quiet: true });
      return;
    }
    if (by === 'cstatus') { if (key) setStatusRaw(t, key); return; }       // 3b
    if (by === 'type') { if (key) setTypeRaw(t, key); return; }
    if (by.indexOf('field:') === 0) {
      var fid = by.slice(6);
      var cur = fieldValue(taskId, fid);
      if ((cur || '') === (key || '')) return;
      setFieldRaw(taskId, fid, key || null, { log: true });
    }
  }

  /** ลากงาน (หนึ่งหรือหลายชิ้น) ลงกลุ่มบนบอร์ดหรือในรายการ — ย้อนกลับได้ในครั้งเดียว
   *  sets = [{ by, key }] เช่น คอลัมน์ + แถว (swimlane) */
  function dropToGroups(ids, projectId, sets, beforeId) {
    ids = (ids || []).filter(function (id) { return !!task(id); });
    sets = (sets || []).filter(function (s) { return s && s.by; });
    if (!ids.length || !sets.length) return false;
    /* Sprint 1B — ลากลงกลุ่มคือการแก้งาน (คอลัมน์ ผู้รับผิดชอบ ความสำคัญ ฟิลด์) ต้องแก้ได้ทุกงานที่ลาก */
    if (!canArrangeIn(projectId) || !ids.every(function (id) { return can('write', id); })) {
      denied('write'); return false;
    }
    /* batch — ค่าที่ต้องผ่าน updateTask (ผู้รับผิดชอบ ความสำคัญ สถานะ) ไม่บันทึกกลางทาง */
    batch(ids.length > 1 ? 'ย้าย {n} งาน' : 'ย้ายงาน', { n: ids.length }, function () {
      ids.forEach(function (id) {
        sets.forEach(function (s) { applyGroupValue(id, projectId, s.by, s.key, ids.length === 1 ? beforeId : null); });
      });
    });
    return true;
  }

  /* Sprint 3 — บันทึกค่าเก่า→ใหม่ของฟิลด์กำหนดเอง
   * ลงเฉพาะตอน "แก้ค่าที่มีอยู่" (ตั้งค่าครั้งแรกตอนสร้างงานไม่ลง ไม่งั้นงานใหม่ทุกชิ้นมีบรรทัดรกเต็ม)
   * และไม่แจ้งเตือนใคร (logQuiet) ต่างจากฟิลด์ที่เปิด "แจ้งเมื่อค่าเปลี่ยน" ซึ่งยังแจ้งเหมือนเดิม */
  function fvShown(def, val) {
    return val == null ? '' : [].concat(val).map(function (x) {
      var who = def && def.type === 'person' ? user(x) : null;
      return who ? who.name : x;
    }).join(', ');
  }
  function logQuiet(taskId, key, params) {
    var st = { id: uid('st'), taskId: taskId, actorId: db.currentUserId, type: 'log', text: key, params: params || null,
               createdAt: new Date().toISOString() };
    if (autoCtx) { st.auto = 1; if (autoCtx.a && autoCtx.a.name) st.rule = String(autoCtx.a.name).slice(0, 60); }
    db.stories.push(st);
  }

  /** ใส่ค่าฟิลด์โดยไม่ snapshot/commit — ทางเดียวที่ค่าฟิลด์เปลี่ยน (ช่องในรายการ แผงงาน แก้หลายงาน
   *  ลากลงกลุ่ม อัตโนมัติ) ลงประวัติเมื่อฟิลด์เปิด "แจ้งเมื่อค่าเปลี่ยน" หรือ opts.log แล้วปลุกอัตโนมัติ
   *  @returns true ถ้าค่าเปลี่ยนจริง */
  function setFieldRaw(taskId, fieldId, value, opts) {
    var fd3 = fieldDef(fieldId);
    if (fd3 && fd3.type === 'formula') return false;   // 3c — สูตรไม่เก็บค่าในงาน
    var empty = (value === null || value === undefined || value === '' ||
                 (value && value.length === 0 && typeof value !== 'number'));
    var fv = db.fieldValues.filter(function (v) {
      return v.taskId === taskId && v.fieldId === fieldId;
    })[0];
    var before = JSON.stringify(fv ? fv.value : null), after = JSON.stringify(empty ? null : value);
    if (before === after) return false;
    var def = fieldDef(fieldId);
    /* ฟิลด์ที่เปิด "แจ้งเมื่อค่าเปลี่ยน" — ลงประวัติ แล้ว log() แจ้งผู้ติดตาม (ผู้รับผิดชอบเป็นผู้ติดตามอยู่แล้ว)
     * เดิมการลากลงกลุ่ม (2b) ข้ามขั้นนี้ ตอนนี้ทุกทางผ่านตรงนี้ */
    if (def && (def.notify || (opts && opts.log))) {
      var shown = empty ? '' : [].concat(value).map(function (x) {
        var who = def.type === 'person' ? user(x) : null;
        return who ? who.name : x;
      }).join(', ');
      if (fv && !empty) log(taskId, 'เปลี่ยน {f} จาก {a} เป็น {b}', { f: def.name, a: fvShown(def, fv.value), b: shown });
      else log(taskId, empty ? 'ล้างค่า {f}' : 'ตั้ง {f} เป็น {v}', { f: def.name, v: shown });
    } else if (def && fv && !(opts && opts.noLog)) {
      if (empty) logQuiet(taskId, 'ล้างค่า {f} (เดิม {a})', { f: def.name, a: fvShown(def, fv.value) });
      else logQuiet(taskId, 'เปลี่ยน {f} จาก {a} เป็น {b}', { f: def.name, a: fvShown(def, fv.value), b: fvShown(def, value) });
    }
    var prevV = fv ? fv.value : null;   // QA-B — ค่าเดิม ไว้ให้ทริกเกอร์ "จาก → เป็น"
    if (fv) {
      if (empty) db.fieldValues = db.fieldValues.filter(function (v) { return v !== fv; });
      else fv.value = value;
    } else if (!empty) {
      db.fieldValues.push({ taskId: taskId, fieldId: fieldId, value: value });
    }
    autoFire('field', taskId, { field: fieldId, value: empty ? null : value, old: prevV === undefined ? null : prevV });
    return true;
  }

  /* ---------- สีตามฟิลด์ (ปฏิทินและไทม์ไลน์) ---------- */
  function colorChoices(projectId) {
    var out = [['project', 'สีของโปรเจกต์'], ['priority', 'ความสำคัญ'], ['assignee', 'ผู้รับผิดชอบ'],
               ['progress', 'ความคืบหน้า']];
    var p = projectId ? project(projectId) : null;
    ((p && p.fields) || []).forEach(function (f) {
      if (f.type === 'select' || f.type === 'person') out.push(['field:' + f.id, f.name]);
    });
    return out;
  }

  /* ---------- มุมมองที่ทำงานอยู่ของแต่ละคน ---------- */

  /* View save — ค่าเริ่มต้นของโปรเจกต์ต่อชนิดมุมมอง p.viewDefaults = { [kind]: viewDiff }
   * มุมมองส่วนตัว (pv[pid]) เป็นก้อนเดียวต่อโปรเจกต์ ทุกชนิดใช้คีย์ร่วมกัน (gCols ของ Gantt, bGroup ของบอร์ด …)
   * ค่าเริ่มต้นจึงเก็บเฉพาะคีย์ของชนิดนั้น + คีย์ที่ใช้ร่วมกัน (ตัวกรอง การเรียง) */
  var VIEW_SHARED_KEYS = ['filters', 'sorts', 'sort', 'sortDir', 'showCompleted', 'showEmpty'];
  var VIEW_KIND_KEYS = {
    list: ['group', 'cols', 'colShow', 'foot', 'collapsed'],
    board: ['bGroup', 'bSwim', 'bSize', 'bCard', 'bCollapsed'],
    timeline: ['tColorBy', 'critical'],
    gantt: ['gZoom', 'gColorBy', 'gCols', 'gSubtasks', 'gAutoSched', 'gShowBaseline', 'critical'],
    calendar: ['cMode', 'cWeekends', 'cColorBy']
  };

  function pickViewKind(diff, kind) {
    var keys = (VIEW_KIND_KEYS[kind] || []).concat(VIEW_SHARED_KEYS), out = {};
    keys.forEach(function (k) { if (k in diff) out[k] = clone(diff[k]); });
    return out;
  }

  /** ค่าเริ่มต้นของโปรเจกต์สำหรับชนิดมุมมองนี้ (ไม่รวมของส่วนตัว) */
  function projectViewDefault(projectId, kind) {
    var p = project(projectId);
    return fillView(clone((p && p.viewDefaults && p.viewDefaults[kind]) || {}));
  }

  /** มุมมองล่าสุดที่คนนี้ใช้ในโปรเจกต์นี้ (เติมค่าเริ่มต้นแล้ว)
   *  คีย์ที่คนนี้ไม่เคยตั้ง ใช้ค่าเริ่มต้นของโปรเจกต์ตามชนิดมุมมอง (kind) แทนค่าในตัว */
  function projView(projectId, kind) {
    var pv = personalOf().pv || {};
    var p = project(projectId);
    var d = (kind && p && p.viewDefaults && p.viewDefaults[kind]) ? clone(p.viewDefaults[kind]) : {};
    var mine = pv[projectId] || {};
    Object.keys(mine).forEach(function (k) { d[k] = clone(mine[k]); });
    return fillView(d);
  }

  /** ตั้งมุมมองนี้เป็นค่าเริ่มต้นของทุกคนในโปรเจกต์ (เฉพาะคนที่แก้โครงสร้างโปรเจกต์ได้) */
  function setProjectViewDefault(projectId, kind, view) {
    var p = project(projectId);
    if (!p || !canStructureProject(projectId) || !VIEW_KIND_KEYS[kind]) return false;
    snapshot('ตั้งค่าเริ่มต้นของมุมมอง');
    var d = pickViewKind(viewDiff(clone(view)), kind);
    if (!p.viewDefaults || typeof p.viewDefaults !== 'object') p.viewDefaults = {};
    if (Object.keys(d).length) p.viewDefaults[kind] = d; else delete p.viewDefaults[kind];
    audit('project.view', p.name, kind);
    commit();
    return true;
  }

  /** จำมุมมองที่ทำงานอยู่ — ไม่มี snapshot ไม่วาดใหม่ เขียนลงที่เก็บเฉย ๆ
   *  คืน true ถ้ามีอะไรเปลี่ยน */
  function setProjView(projectId, view) {
    if (!project(projectId) || !me()) return false;
    var st = personalOf();
    if (!st.pv || typeof st.pv !== 'object') st.pv = {};
    var d = viewDiff(view);
    var empty = !Object.keys(d).length;
    if (JSON.stringify(st.pv[projectId] || {}) === JSON.stringify(d)) return false;
    if (empty) delete st.pv[projectId];
    else st.pv[projectId] = d;
    persist();
    return true;
  }

  /** ปฏิทินรวม — โหมด วันหยุด และสีที่จำไว้ต่อคน */
  function calPrefs() {
    var c = personalOf().cal;
    return {
      mode: c && c.mode === 'week' ? 'week' : 'month',
      weekends: !(c && c.weekends === false),
      colorBy: (c && c.colorBy) || 'project'
    };
  }

  function setCalPrefs(patch) {
    var st = personalOf();
    var c = calPrefs();
    Object.keys(patch || {}).forEach(function (k) { c[k] = patch[k]; });
    st.cal = c;
    commit();
    return c;
  }

  /* ---------- แท็บมุมมองที่บันทึกไว้ ----------
   * { id, name, icon, kind: list|board|timeline|gantt|calendar, view } เรียงตามลำดับในอาร์เรย์
   * project.defaultTab = id ของแท็บที่เปิดเป็นค่าเริ่มต้น (null = ใช้ project.defaultView ซึ่งเป็นมุมมองในตัว) */
  var SV_MAX = 50;
  var SV_KINDS = ['list', 'board', 'timeline', 'gantt', 'calendar'];

  function savedView(projectId, id) {
    var p = project(projectId);
    return p ? (p.savedViews || []).filter(function (v) { return v.id === id; })[0] || null : null;
  }

  function updateSavedView(projectId, id, view) {
    var sv = savedView(projectId, id);
    if (!sv || !mayEditProject(projectId)) return false;
    snapshot('บันทึกมุมมอง “{n}”', { n: sv.name });
    sv.view = viewDiff(clone(view));
    commit();
    return true;
  }

  function renameSavedView(projectId, id, name, icon) {
    var sv = savedView(projectId, id);
    var nm = String(name || '').trim().slice(0, 60);
    if (!sv || !nm || !mayEditProject(projectId)) return false;
    snapshot('เปลี่ยนชื่อมุมมอง');
    sv.name = nm;
    if (icon) sv.icon = String(icon).slice(0, 4);
    commit();
    return true;
  }

  /** เก็บตก 2 — แท็บเริ่มต้นที่ยังมีอยู่จริง: มุมมองที่บันทึก · หน้าที่ปักเป็นแท็บ · สื่อฝัง (ไม่มี = null) */
  function defaultTabTarget(projectId) {
    var p = project(projectId), k = p && p.defaultTab;
    if (!k) return null;
    if (savedView(projectId, k)) return { type: 'sv', key: k };
    if ((p.pages || []).some(function (x) { return x.id === k && x.tab; })) return { type: 'page', key: k };
    if ((p.embeds || []).some(function (x) { return x.id === k; })) return { type: 'embed', key: k };
    return null;
  }

  /** ตั้งแท็บเริ่มต้นของโปรเจกต์ — รับได้ทั้งมุมมองในตัว ('list') และแท็บที่บันทึกไว้ ('v_…') */
  function setDefaultTab(projectId, tab) {
    var p = project(projectId);
    if (!p || !mayEditProject(projectId)) return false;
    snapshot('ตั้งมุมมองเริ่มต้น');
    var pgT = (p.pages || []).some(function (x) { return x.id === tab && x.tab; }), emT = (p.embeds || []).some(function (x) { return x.id === tab; });
    if (savedView(projectId, tab) || pgT || emT) p.defaultTab = tab;
    else { p.defaultTab = null; p.defaultView = tab; }
    commit();
    return true;
  }

  function allTags() {
    var seen = {};
    db.tasks.forEach(function (t) {
      if (!canSeeTask(t.id)) return;        // แท็กของงานส่วนตัวคนอื่นไม่หลุดมาในรายการ
      t.tags.forEach(function (tg) { seen[tg] = true; });
    });
    return Object.keys(seen).sort();
  }

  /* ---------- notifications ---------- */

  /* ชนิดของการแจ้งเตือน ผู้ใช้ปิดเป็นรายชนิดได้จากหน้าตั้งค่า
   *
   * ที่ต้องแยกชนิด เพราะคนที่ติดตามงานเยอะจะโดนถล่มด้วยรายการเล็ก ๆ น้อย ๆ
   * จนเลิกอ่านกล่องแจ้งเตือนไปเลย ซึ่งแย่กว่าไม่มีกล่องแจ้งเตือนตั้งแต่แรก
   */
  var NOTIFY_KINDS = [
    { id: 'assigned', label: 'มีคนมอบหมายงานให้ฉัน',
      desc: 'ได้รับงานใหม่ หรือถูกเปลี่ยนตัวผู้รับผิดชอบ' },
    { id: 'mention',  label: 'มีคนพูดถึงฉันในความเห็น',
      desc: 'มีคนพิมพ์ @ชื่อ ของคุณไว้' },
    { id: 'comment',  label: 'มีความเห็นใหม่ในงานที่ฉันติดตาม',
      desc: 'ความเห็นที่ไม่ได้พูดถึงคุณโดยตรง' },
    { id: 'unblock',  label: 'งานที่รออยู่พร้อมทำต่อแล้ว',
      desc: 'งานที่บล็อกงานของคุณอยู่ถูกทำเสร็จ' },
    { id: 'activity', label: 'ความเคลื่อนไหวอื่นในงานที่ฉันติดตาม',
      desc: 'เปลี่ยนวัน เปลี่ยนความสำคัญ ติ๊กว่าเสร็จ และอื่น ๆ' },
    { id: 'message',  label: 'ประกาศใหม่ในโปรเจกต์ที่ฉันอยู่',
      desc: 'เรื่องที่ไม่ได้ผูกกับงานชิ้นไหน เช่น สรุปประชุมหรือเลื่อนกำหนด' },
    { id: 'approval', label: 'ผลการอนุมัติงานที่ฉันขอหรือติดตาม',
      desc: 'อนุมัติแล้ว ขอแก้ไข หรือปฏิเสธ' },
    { id: 'due',      label: 'งานของฉันใกล้ครบกำหนด',
      desc: 'เตือนวันก่อนครบกำหนด และเช้าวันที่ครบกำหนด' },
    { id: 'overdue',  label: 'งานของฉันเลยกำหนด',
      desc: 'เตือนครั้งเดียวต่องาน และสรุปงานที่เลยกำหนดทุกวันจันทร์' },
    { id: 'status',   label: 'อัปเดตสถานะของโปรเจกต์',
      desc: 'โปรเจกต์ที่เปิดรับไว้ในเมนูโปรเจกต์ → การแจ้งเตือนของโปรเจกต์นี้' },
    { id: 'newtask',  label: 'งานใหม่ในโปรเจกต์ที่ติดตาม',
      desc: 'เฉพาะโปรเจกต์ที่เปิด “งานใหม่ในโปรเจกต์” ไว้' },
    /* Sprint 2B — หมุดหมายสำเร็จของโปรเจกต์ที่กด “ติดตาม” ไว้ */
    { id: 'milestone', label: 'หมุดหมายสำเร็จในโปรเจกต์ที่ติดตาม',
      desc: 'เมื่อมีคนทำหมุดหมายของโปรเจกต์ที่ติดตามเสร็จ' },
    /* Sprint 2B — บันทึกเวลา/ตั้งเวลาประมาณ ปิดไว้เป็นค่าเริ่มต้น (def: false)
     * ผลทดสอบกับผู้ใช้: ผู้ติดตามได้ "ลงเวลา 1m" "ตั้งเวลาประมาณ 4h" ทั้งวันจนกล่องแจ้งเตือนไม่มีใครอ่าน
     * คนที่อยากรู้จริง (หัวหน้าที่ดูชั่วโมงงาน) เปิดเองได้ที่ตั้งค่า */
    { id: 'timelog',  label: 'บันทึกเวลาและเวลาประมาณ',
      desc: 'มีคนลงเวลาหรือเปลี่ยนเวลาประมาณในงานที่ติดตาม (ปิดไว้เป็นค่าเริ่มต้น)', def: false }
  ];

  /* ---------- เตือนกำหนดส่ง ----------
   *
   * ไม่มีเซิร์ฟเวอร์คอยตั้งเวลา จึงสร้างการเตือนตอนเปิดแอปและทุกชั่วโมงที่เปิดค้างไว้
   * สร้างเฉพาะของคนที่เปิดแอปอยู่ ไม่สร้างแทนคนอื่น — ในโหมดทีมทุกเครื่องเขียนไฟล์เดียวกัน
   * ถ้าทุกเครื่องสร้างให้ทุกคน จะชนกันและเปลืองการซิงก์ ทั้งที่เจ้าตัวเห็นตอนเปิดแอปเองอยู่ดี
   *
   * กันซ้ำด้วยรหัสในช่อง dedupe — ครบพรุ่งนี้/วันนี้ ต่องานต่อวันครบกำหนด
   * เลยกำหนดเตือนครั้งเดียวต่อวันครบกำหนด (ไม่เด้งทุกวันจนเลิกอ่าน)
   * สรุปรายสัปดาห์หนึ่งครั้งต่อวันจันทร์
   *
   * @param opts.weekday  ใช้แทนวันในสัปดาห์จริง (ทดสอบสรุปวันจันทร์ในวันอื่น)
   * @returns จำนวนการแจ้งเตือนที่เพิ่งสร้าง
   */
  function checkDueReminders(opts) {
    var u = me();
    if (!u || !isActive()) return 0;
    var uidMe = u.id, td = today(), tm = addDays(td, 1), added = 0;
    var have = {};
    db.notifications.forEach(function (n) {
      if (n.dedupe && n.userId === uidMe) have[n.dedupe] = true;
    });
    function push(taskId, key, kind, params, dedupe, route) {
      if (have[dedupe] || !wantsNotify(uidMe, kind)) return;
      have[dedupe] = true;
      pushNotif({                                   // Sprint 2B — ทางเดียวกับการแจ้งเตือนอื่น (มี snoozeUntil)
        userId: uidMe, taskId: taskId, projectId: null,
        text: fill(key, params), kind: kind, key: key, params: params || null,
        dedupe: dedupe, route: route || null
      });
      added++;
    }
    var overdue = 0;
    db.tasks.forEach(function (t) {
      if (t.completed || t.assigneeId !== uidMe || !t.dueOn) return;
      if (t.dueOn > tm) return;
      if (!canSeeTask(t.id)) return;
      var p = { t: t.name };
      if (t.dueOn === tm) push(t.id, 'งาน “{t}” ครบกำหนดพรุ่งนี้', 'due', p, 'due1:' + t.id + ':' + t.dueOn);
      else if (t.dueOn === td) push(t.id, 'งาน “{t}” ครบกำหนดวันนี้', 'due', p, 'due0:' + t.id + ':' + t.dueOn);
      else {
        overdue++;
        push(t.id, 'งาน “{t}” เลยกำหนดแล้ว', 'overdue', p, 'over:' + t.id + ':' + t.dueOn);
      }
    });
    var wd = opts && opts.weekday != null ? opts.weekday : new Date().getDay();
    if (wd === 1 && overdue) {
      push(null, 'สรุปประจำสัปดาห์: มีงานเลยกำหนด {n} งาน', 'overdue', { n: overdue },
        'week:' + uidMe + ':' + td, 'mytasks');
    }
    if (added) commit();
    return added;
  }

  function wantsNotify(userId, kind) {
    var u = user(userId);
    if (!u) return false;
    if (!kind) return true;
    var n = u.prefs && u.prefs.notify;
    /* ไม่เคยตั้งค่า = เปิด ยกเว้นชนิดที่ตั้ง def: false ไว้ (Sprint 2B — บันทึกเวลา) */
    if (!n || !(kind in n)) return kindDefault(kind);
    return !!n[kind];
  }

  /**
   * @param extra { story, ref } — Sprint 2B ความเห็นที่ทำให้เกิดการแจ้งเตือน (กล่องแจ้งเตือนโชว์เนื้อหาและพาไปที่ความเห็นนั้น)
   */
  function notify(taskId, text, exceptUserId, extraUserIds, kind, excludeIds,
                  key, params, actor, extra) {
    var t = task(taskId);
    if (!t) return;
    var targets = {};
    (t.followers || []).forEach(function (u) { targets[u] = true; });
    (extraUserIds || []).forEach(function (u) { targets[u] = true; });
    (excludeIds || []).forEach(function (u) { delete targets[u]; });
    delete targets[exceptUserId];
    Object.keys(targets).forEach(function (target) {
      if (!user(target)) return;
      if (!wantsNotify(target, kind)) return;
      /* Sprint 2B — ผ่านตัวรวมกลุ่ม (pushNotif) ทุกครั้ง ไม่ push ตรง */
      pushNotif({
        userId: target, taskId: taskId, text: text,
        /* เก็บคีย์ไว้ด้วยเมื่อมี กล่องแจ้งเตือนจะได้แปลตอนอ่าน
         * ไม่ใช่ค้างภาษาของคนที่ทำให้เกิดการแจ้งเตือน */
        key: key || null, params: params || null,
        actorName: actor ? actor.name : null, actorId: actor ? actor.id : null,
        kind: kind || null, story: extra && extra.story, ref: extra && extra.ref
      });
    });
  }

  /** หา @ชื่อ ในข้อความ แล้วคืน id ของคนที่ถูกพูดถึง */
  function parseMentions(text) {
    var found = [];
    orgPeople().forEach(function (u) {
      if (text.indexOf('@' + u.name) >= 0) found.push(u.id);
    });
    return found;
  }

  /** แจ้งเฉพาะคนที่ระบุ ไม่กระจายไปหาผู้ติดตาม
   *
   * ใช้กับข้อความที่พูดกับคนคนเดียว เช่น "มอบหมายงานนี้ให้คุณ" หรือ "พูดถึงคุณ"
   * ถ้าส่งผ่าน notify() ปกติ ผู้ติดตามทุกคนจะได้ข้อความที่ขึ้นต้นว่า "ให้คุณ"
   * ทั้งที่ไม่ได้เกี่ยวกับเขา
   */
  /**
   * @param noActor ข้อความบางแบบพูดถึงตัวงาน ไม่ใช่การกระทำของใคร
   *                เช่น "งาน X พร้อมทำต่อแล้ว" เติมชื่อคนข้างหน้าแล้วอ่านไม่รู้เรื่อง
   */
  function notifyOnly(taskId, userIds, key, kind, params, noActor, extra) {
    var actor = noActor ? null : me();
    var seen = {};
    (userIds || []).forEach(function (target) {
      if (!target || target === db.currentUserId || seen[target]) return;
      seen[target] = true;                 // Sprint 2B — รายชื่อซ้ำ (ผู้สร้างที่เป็นผู้ติดตามด้วย) ได้รายการเดียว
      if (!user(target)) return;
      if (!wantsNotify(target, kind)) return;
      pushNotif({
        userId: target, taskId: taskId,
        /* ประกาศของโปรเจกต์ไม่มีงานให้ชี้ เก็บรหัสโปรเจกต์ไว้แทน
         * กล่องแจ้งเตือนจะได้พาไปที่หน้าประกาศ ไม่ใช่ขึ้นว่างานถูกลบแล้ว */
        projectId: (extra && extra.projectId) || null,
        route: (extra && extra.route) || null,
        text: fill(key, params), kind: kind || null,
        key: key, params: params || null,
        actorName: actor ? actor.name : null, actorId: actor ? actor.id : null,
        story: extra && extra.story, ref: extra && extra.ref
      });
    });
  }

  /** @param exclude รายชื่อคนที่ไม่ต้องแจ้ง เพราะได้รับแจ้งแบบเจาะจงกว่านี้ไปแล้ว */
  /**
   * บันทึกความเคลื่อนไหวของงาน
   *
   * เก็บเป็น "คีย์ + ค่าแทนที่" ไม่ใช่ประโยคสำเร็จรูป
   * ประโยคที่ประกอบเสร็จแล้วจะติดภาษาของคนที่ทำตอนนั้นไปตลอด
   * ทีมสองภาษาเปิดงานเดียวกันแล้วเห็นประวัติคนละภาษากัน ซึ่งอ่านไม่รู้เรื่องทั้งคู่
   * เก็บเป็นคีย์แล้วแปลตอนแสดง ทุกคนจึงอ่านประวัติเดียวกันในภาษาของตัวเอง
   *
   * ข้อมูลเก่าที่เก็บเป็นประโยคไว้แล้วยังแสดงได้ เพราะ L() คืนค่าเดิมเมื่อไม่เจอคีย์
   */
  function log(taskId, key, params, exclude) {
    var st = {
      id: uid('st'), taskId: taskId, actorId: db.currentUserId,
      type: 'log', text: key, params: params || null,
      createdAt: new Date().toISOString()
    };
    if (autoCtx) { st.auto = 1; if (autoCtx.a && autoCtx.a.name) st.rule = String(autoCtx.a.name).slice(0, 60); }         // 3a — ทำโดยอัตโนมัติ (ประวัติขึ้น ⚡)
    db.stories.push(st);
    var actor = me();
    /* ข้อความแจ้งเตือนก็ต้องแปลตอนอ่านเหมือนกัน จึงส่งคีย์กับค่าไปด้วย
     * Sprint 2B — บันทึกบางชนิด (ลงเวลา ตั้งเวลาประมาณ) แยกชนิดออกมา ปิดได้โดยไม่ต้องปิดความเคลื่อนไหวทั้งหมด */
    notify(taskId, (actor ? actor.name : 'มีคน') + ' ' + fill(key, params),
      db.currentUserId, null, logKind(key), exclude, key, params, actor);
  }

  /* ---------- ข้อความมีรูปแบบ (รายละเอียดงานและความเห็น) ----------
   *
   * เก็บเป็นมาร์กดาวน์ย่อชุดเดียวกับที่ความเห็นใช้มาตั้งแต่แรก ไม่ใช่ HTML
   *   **หนา**  *เอียง*  ++ขีดเส้นใต้++  ~~ขีดฆ่า~~  `โค้ด`  [ข้อความ](https://…)
   *   - หัวข้อย่อย / 1. ลำดับเลข (เว้นสองช่องต่อหนึ่งชั้น)   # หัวข้อ
   *   @ชื่อคน   @[ชื่องาน](t_…)   @[ชื่อโปรเจกต์](p_…)
   *
   * เหตุผลที่ไม่เก็บ HTML: ข้อความเก่าทั้งหมดใช้ต่อได้โดยไม่ต้องแปลง ค้นหาเจอ
   * ส่งออก CSV แล้วยังอ่านรู้เรื่อง ไฟล์ข้อมูลกลางไม่บวม และไม่มีทางที่ HTML
   * ของใครจะหลุดไปรันในเครื่องคนอื่น เพราะตอนแสดงผลทุกอย่างผ่านตัวกันอักขระก่อนเสมอ
   * ตัวแก้ไขแบบเห็นภาพ (app/richtext.js) แปลงไปกลับระหว่างรูปแบบนี้กับหน้าจอเอง */
  var REF_RE = /@\[([^\]\n]{1,200})\]\(([tp]_[A-Za-z0-9_]+)\)/g;

  /** งานกับโปรเจกต์ที่ข้อความนี้อ้างถึง */
  function textRefs(text) {
    var out = { tasks: [], projects: [] };
    String(text || '').replace(REF_RE, function (m, label, id) {
      var list = id.charAt(0) === 't' ? out.tasks : out.projects;
      if (list.indexOf(id) < 0) list.push(id);
      return m;
    });
    return out;
  }

  /** ตัดเครื่องหมายจัดรูปแบบออก ใช้กับการค้นหาและไฟล์ CSV
   *  @param forSearch ลิงก์เหลือแค่ข้อความ แล้วต่อที่อยู่ไว้ท้ายบรรทัด
   *                   ไม่งั้นค้นวลีที่คร่อมลิงก์ ("registration documents") จะไม่เจอ */
  function plainText(text, forSearch) {
    return String(text || '').split('\n').map(function (line) {
      var urls = [];
      var out = line
        .replace(/^(\s*)#{1,3}\s+/, '$1')
        /* 3c — บล็อกของหน้าเอกสาร: รูปเหลือคำอธิบาย รายการติ๊กเหลือหัวข้อย่อยธรรมดา */
        .replace(/^!\[([^\]\n]*)\]\((?:img:[A-Za-z0-9_]+|https:[^)\s]+)\)$/, function (m, a) { return a || '[' + L('รูปภาพ') + ']'; })
        .replace(/^(\s*[-*•]\s+)\[( |x|X)\]\s+/, '$1')
        .replace(REF_RE, function (m, label) { return '@' + label; })
        .replace(/\[([^\]\n]+)\]\(((?:https?:|mailto:)[^\s)]+)\)/g, function (m, t, u) {
          if (!forSearch) return t + ' (' + u + ')';
          urls.push(u);
          return t;
        })
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/~~([^~]+)~~/g, '$1')
        .replace(/\+\+([^+]+)\+\+/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1$2');
      return urls.length ? out + ' ' + urls.join(' ') : out;
    }).join('\n');
  }

  /** งานใหม่ที่ถูกอ้างถึง ลงบรรทัด "งานที่เกี่ยวข้อง" ไว้ที่งานปลายทาง
   *  คนที่เปิดงานปลายทางจะรู้ว่ามีงานอื่นพูดถึงมันอยู่ โดยไม่ต้องไล่ค้นเอง */
  function logConnected(fromTaskId, before, after) {
    var src = task(fromTaskId);
    if (!src) return;
    var was = textRefs(before).tasks;
    textRefs(after).tasks.forEach(function (tid) {
      if (tid === fromTaskId || was.indexOf(tid) >= 0 || !task(tid)) return;
      log(tid, 'อ้างถึงงานนี้ใน “{t}”', { t: src.name });
    });
  }

  /** แทนค่าในคีย์แบบเดียวกับ I18N.t แต่ไม่แปล ใช้กับข้อความสำรองตอนยังไม่รู้ภาษา */
  function fill(s, p) {
    var out = String(s);
    if (p) {
      Object.keys(p).forEach(function (k) {
        out = out.split('{' + k + '}').join(p[k]);
      });
    }
    return out;
  }

  /* ---------- task mutations ---------- */

  function nextPosition(projectId, sectionId) {
    var list = tasksInSection(projectId, sectionId);
    if (!list.length) return 1;
    return list[list.length - 1].membership.position + 1;
  }

  /** ตำแหน่งสำหรับแทรกก่อนตัวที่ at ของคอลัมน์ (at เกินหรือติดลบ = ต่อท้าย) เรียกหลัง snapshot
   *  ตัวข้างเคียงเลขเท่ากัน (ข้อมูลเก่าจากการลบเซกชัน สองคนเพิ่มพร้อมกัน) ไม่มีที่ให้แทรก จัดเลขทั้งคอลัมน์ใหม่ก่อน */
  function slotPos(list, at) {
    var P = function (i) { return list[i].membership.position; };
    if (!list.length) return 1;
    if (!(at >= 0 && at < list.length)) return P(list.length - 1) + 1;
    var v = at ? (P(at - 1) + P(at)) / 2 : P(0) > 0 ? P(0) / 2 : P(0) - 1;
    if (v < P(at) && (!at || v > P(at - 1))) return v;
    list.forEach(function (x, i) { x.membership.position = i + 1; });
    return at + 0.5;
  }

  /** สร้างงานหนึ่งชิ้นโดยไม่ snapshot และไม่ commit — ให้ผู้เรียกครอบเป็นก้อนเดียว */
  function createTaskRaw(attrs, projectId, sectionId) {
    attrs = applyDefaultType(attrs || {}, projectId);
    var t = blankTask(attrs);
    if (t.followers.indexOf(db.currentUserId) < 0) t.followers.push(db.currentUserId);
    t.createdBy = db.currentUserId;
    db.tasks.push(t);
    /* บรรทัดแรกของประวัติ ตอบว่าใครสร้างงานนี้เมื่อไหร่
     * ต้องบันทึกหลัง push แล้ว ไม่งั้น log หาตัวงานไม่เจอ */
    log(t.id, 'สร้างงานนี้');
    if (projectId && !t.parentId) {
      db.memberships.push({
        id: uid('m'), taskId: t.id, projectId: projectId,
        sectionId: sectionId, position: nextPosition(projectId, sectionId)
      });
      notifyNewTask(t, projectId);
    }
    return t;
  }

  /* ---------- Sprint 3 — พิมพ์เร็ว: "@ชื่อ" กับวันที่แบบไทยในชื่องาน ----------
   * พิมพ์ "ส่งใบเสนอราคา @สมชาย พรุ่งนี้" ในช่องเพิ่มงาน → ชื่องาน "ส่งใบเสนอราคา" มอบให้สมชาย กำหนดส่งพรุ่งนี้
   * ตั้งใจให้ระวังไว้ก่อน: @ชื่อ ต้องตรงกับคนเดียวที่เข้าโปรเจกต์ได้เท่านั้น (ไม่ตรงหรือซ้ำ = คงข้อความเดิม ไม่เดา)
   * และถ้าตัดแล้วชื่องานว่าง ก็ไม่แยกอะไรเลย ชื่องานเดิมจึงไม่มีทางหายไป
   * วันที่รู้จัก: วันนี้ พรุ่งนี้ มะรืน สัปดาห์หน้า วันจันทร์…วันอาทิตย์ 15 ธ.ค. / 15 ธันวาคม / 15/12
   * (ปีไม่ได้พิมพ์ = ครั้งถัดไปที่ยังไม่ผ่าน) */
  var QA_DOW = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  var QA_MON_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
                     'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  var QA_MON_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  function quickAdd(text, projectId, noSection) {
    var orig = String(text == null ? '' : text).trim();
    var out = { name: orig };
    if (!orig) return out;
    var rest = ' ' + orig + ' ';
    var assignee = null, due = null, secId = null, t0 = today();
    var am = rest.match(/\s@(\S+)/);
    if (am) {
      var q = am[1].toLowerCase();
      var hits = orgPeople().filter(function (u) {
        return u && u.name && u.name.toLowerCase().indexOf(q) === 0 &&
          (!projectId || !!projectAccess(projectId, u.id));
      });
      if (hits.length === 1) { assignee = hits[0].id; rest = rest.replace(am[0], ' '); }
    }
    /* "#เซกชัน" ในบรรทัด = ใส่งานในเซกชันนั้น (ชื่อขึ้นต้นตรงและมีอันเดียวเท่านั้น) ไม่เจอ = คงข้อความเดิม */
    var pj = projectId && !noSection ? project(projectId) : null;
    var sm = pj ? rest.match(/\s#(\S+)/) : null;
    if (sm) {
      var sq = sm[1].toLowerCase();
      var secHits = (pj.sections || []).filter(function (x) { return String(x.name).toLowerCase().indexOf(sq) === 0; });
      if (secHits.length === 1) { secId = secHits[0].id; rest = rest.replace(sm[0], ' '); }
    }
    function take(re, fn) {
      if (due) return;
      var x = rest.match(re);
      if (!x) return;
      if (/(ทุก|\bevery)\s*$/i.test(rest.slice(0, x.index))) return;      // "ทุกวันจันทร์" "ทุกวันนี้" ไม่ใช่กำหนดส่งครั้งเดียว — คงข้อความไว้ทั้งก้อน
      var v = fn(x);
      if (v) { due = v; rest = rest.replace(x[0], ' '); }
    }
    take(/มะรืน(?:นี้)?/, function () { return addDays(t0, 2); });
    take(/พรุ่งนี้|\btomorrow\b/i, function () { return addDays(t0, 1); });
    take(/วันนี้|\btoday\b/i, function () { return t0; });
    take(/วันอาทิตย์หน้า/, function () { return dowDate(0, true); });      // ก่อน "อาทิตย์หน้า" (= สัปดาห์หน้า) ไม่งั้นเหลือ "วัน" ค้างในชื่อ
    take(/สัปดาห์หน้า|อาทิตย์หน้า|\bnext week\b/i, function () { return addDays(t0, 7); });
    /* วันในสัปดาห์: "วันศุกร์" / "ศุกร์นี้" / "ศุกร์หน้า" (ไม่มี "วัน" ต้องมี นี้/หน้า กำกับ ไม่งั้น "พระจันทร์" ฯลฯ โดนตัด)
     * "หน้า" = สัปดาห์ถัดไป นอกนั้นคือวันนั้นที่จะถึงก่อน (ชื่อวันตรงกับวันนี้ = สัปดาห์หน้า วันนี้ใช้คำว่า "วันนี้") */
    var dowAlt = QA_DOW.join('|').replace('พฤหัสบดี', 'พฤหัสบดี|พฤหัส');
    function dowDate(idx, nextWeek) {
      var dow0 = new Date(t0 + 'T00:00:00').getDay();
      if (nextWeek) return addDays(addDays(t0, ((8 - dow0) % 7) || 7), (idx + 6) % 7);
      var diff = (idx - dow0 + 7) % 7;
      return addDays(t0, diff === 0 ? 7 : diff);
    }
    function thDowIdx(nm) { return QA_DOW.indexOf(nm === 'พฤหัส' ? 'พฤหัสบดี' : nm); }
    take(new RegExp('วัน(' + dowAlt + ')(หน้า|นี้)?|(' + dowAlt + ')(หน้า|นี้)'), function (x) {
      return dowDate(thDowIdx(x[1] || x[3]), (x[2] || x[4]) === 'หน้า');
    });
    /* ชื่อวันเดี่ยว ๆ ("ศุกร์") = วันนั้นที่จะถึงก่อน ไม่นับวันนี้ — ต้องมีช่องว่างคั่นสองข้าง กัน "พระจันทร์" โดนตัด (Pre-pilot A) */
    take(new RegExp('(?:^|\\s)(' + dowAlt + ')(?=\\s|$)'), function (x) {
      return dowDate(thDowIdx(x[1]), false);
    });
    /* อังกฤษ: ชื่อเต็ม หรือย่อ 3 ตัว (ยกเว้น Sun/Sat ที่ชนกับชื่อคน/บริษัทบ่อย ต้องเขียนเต็ม) */
    var EN_DOW = { sunday: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3, thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5, saturday: 6 };
    /* ตรวจเทคนิค B3 — ชื่อเต็มใช้ได้ทุกตำแหน่ง แต่ชื่อย่อ 3–5 ตัว (mon, wed, fri…) ต้องอยู่ท้ายบรรทัดเท่านั้น
     * เดิม "ติดต่อ Mon Ami ร้านอาหาร" โดนตัด Mon ไปเป็นวันจันทร์ */
    take(/\b(?:(next)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i, function (x) {
      return dowDate(EN_DOW[x[2].toLowerCase()], !!x[1]);
    });
    take(/\b(?:(next)\s+)?(mon|tues|tue|wed|thurs|thur|thu|fri)\.?(?=\s*$)/i, function (x) {
      return dowDate(EN_DOW[x[2].toLowerCase()], !!x[1]);
    });
    var monAlt = QA_MON_FULL.concat(QA_MON_SHORT).map(function (s) { return s.split('.').join('[.]'); }).join('|');
    function mkDate(d, mo, yr) {
      d = +d; mo = +mo;
      if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
      var given = yr ? +yr : 0;
      if (given && given < 100) given += 2500;                // 70 = พ.ศ. 2570
      if (given > 2400) given -= 543;                         // B3 — ปี พ.ศ.
      var y = given || new Date(t0 + 'T00:00:00').getFullYear();
      var c = new Date(y, mo - 1, d);
      if (c.getMonth() !== mo - 1) return null;              // 31 ก.พ. ฯลฯ — ไม่มีวันนี้จริง
      if (!given && iso(c) < t0) c = new Date(y + 1, mo - 1, d);
      return c.getMonth() === mo - 1 ? iso(c) : null;
    }
    /* B3 — ปีที่พิมพ์ตามหลังเดือน (3 มีนาคม 2571 หรือ 2028) ถูกอ่านด้วย และไม่เหลือค้างในชื่องาน */
    /* ปีสองหลัก (5 ม.ค. 70) รับเฉพาะปี พ.ศ. ใกล้ ๆ ปีนี้ และต้องอยู่ท้ายบรรทัด — "5 ม.ค. 70 ชิ้น" เป็นจำนวนของ */
    var be = (+t0.slice(0, 4) + 543) % 100, yy2 = [-1, 0, 1, 2, 3, 4, 5].map(function (n) { return ('0' + ((be + n + 100) % 100)).slice(-2); }).join('|');
    take(new RegExp('([0-9]{1,2}) *(' + monAlt + ')(?: *([0-9]{4})(?![0-9])| *(' + yy2 + ')(?=\\s*$))?'), function (x) {
      var mi = QA_MON_FULL.indexOf(x[2]); if (mi < 0) mi = QA_MON_SHORT.indexOf(x[2]);
      return mkDate(x[1], mi + 1, x[3] || x[4]);
    });
    /* B3 — ตัวเลข d/m ที่ตามหลังคำอย่าง "เวอร์ชัน" "ข้อ" "หน้า" "ครั้งที่" เป็นเลขลำดับ/เศษส่วน ไม่ใช่วันที่ */
    var NOT_DATE_BEFORE = /(เวอร์ชั่?น|ver\.?|v|ข้อ(ที่)?|หน้า(ที่)?|ครั้งที่|ชุดที่|ฉบับ(ที่)?|ห้อง|ชั้น|เลขที่|ซอย|หมู่(ที่)?|ตอนที่|บทที่|no\.?)\s*$/i;
    take(new RegExp('\\s(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|' + yy2 + '))?(?![\\d/])'), function (x) {
      if (NOT_DATE_BEFORE.test(rest.slice(0, x.index))) return null;
      return mkDate(x[1], x[2], x[3]);
    });
    var name = rest.replace(/\s{2,}/g, ' ').trim();
    if (!name || (!assignee && !due && !secId)) return out;               // ไม่เจออะไร หรือเหลือชื่อว่าง = ไม่แตะ
    out.name = name;
    if (assignee) out.assigneeId = assignee;
    if (due) out.dueOn = due;
    if (secId) out.sectionId = secId;
    return out;
  }

  function createTask(attrs, projectId, sectionId) {
    /* Sprint 1B — ด่านกลาง (canCreateTask) ไม่ผ่าน = ไม่สร้าง คืน null ให้ผู้เรียกเช็ก */
    if (!canCreateTask(projectId, attrs && attrs.parentId)) return denied('create');
    snapshot('สร้างงาน');
    var t = createTaskRaw(attrs, projectId, sectionId);
    commit();
    return t;
  }

  /** วางหลายบรรทัดลงช่องเพิ่มงาน — หนึ่งบรรทัดหนึ่งงาน ย้อนกลับได้ในครั้งเดียว */
  function createTasks(names, projectId, sectionId, parentId) {
    var list = (names || []).map(function (s) { return String(s).trim(); })
      .filter(Boolean);
    if (!list.length) return [];
    if (!canCreateTask(projectId, parentId)) { denied('create'); return []; }
    snapshot('สร้าง {n} งาน', { n: list.length });
    var out = list.map(function (n) {
      /* Sprint 3 — วางหลายบรรทัด: แต่ละบรรทัดแยก @ชื่อ/วันที่ให้เหมือนพิมพ์ทีละงาน */
      var attrs = quickAdd(n, projectId, !!parentId);
      attrs.parentId = parentId || null;
      return createTaskRaw(attrs, projectId, attrs.sectionId || sectionId);
    });
    commit();
    return out;
  }

  /* ---------- การทำซ้ำ ----------
   *
   * รอบถัดไปคำนวณจากกำหนดส่งเดิม ยกเว้นแบบ "หลังทำเสร็จ" ที่นับจากวันที่ติ๊กเสร็จจริง
   * รายสัปดาห์เลือกได้หลายวัน เช่น ทุกจันทร์กับพฤหัส — วันถัดไปในสัปดาห์เดียวกันก่อน
   * หมดสัปดาห์แล้วค่อยกระโดดไป N สัปดาห์ แล้วเริ่มที่วันแรกที่เลือกไว้
   */
  /** B2 — วันของเดือนที่งานทำซ้ำรายเดือน/รายปียึดไว้
   *  ใช้ anchorDay ที่จำไว้เฉพาะเมื่อวันของรอบนี้ยังเป็นค่าที่ถูกตัดมาจาก anchor (เช่น 28 ก.พ. จาก 31)
   *  ถ้ามีคนย้ายวันครบกำหนดเองเป็นวันอื่น ก็ยึดวันใหม่นั้นแทน */
  function recurAnchor(r, base) {
    var b = new Date(base + 'T00:00:00'), bd = b.getDate();
    var lastB = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate();
    var a = parseInt(r && r.anchorDay, 10);
    return a >= 1 && a <= 31 && bd === Math.min(a, lastB) ? a : bd;
  }

  function nextRecurDate(r, base) {
    var n = Math.max(1, parseInt(r.interval, 10) || 1);
    if (r.freq === 'daily') return addDays(base, n);
    if (r.freq === 'after') return addDays(today(), n);
    if (r.freq === 'monthly' || r.freq === 'yearly') {
      /* ตรวจเทคนิค B2 — ยึดวันที่ตั้งต้น (anchorDay) ไม่ใช่วันของรอบก่อน
       * เดิม 31 ม.ค. → 28 ก.พ. → 28 มี.ค. → … ติด 28 ไปตลอด ตอนนี้ 31 ม.ค. → 28 ก.พ. → 31 มี.ค. → 30 เม.ย. */
      var out = addMonths(base, r.freq === 'monthly' ? n : 12 * n);
      var a = recurAnchor(r, base);
      var od = new Date(out + 'T00:00:00');
      var last = new Date(od.getFullYear(), od.getMonth() + 1, 0).getDate();
      od.setDate(Math.min(a, last));
      return iso(od);
    }
    var days = (r.days || []).map(Number).filter(function (x) { return x >= 0 && x <= 6; })
      .sort(function (a, b) { return a - b; });
    if (!days.length) return addDays(base, 7 * n);
    var dow = new Date(base + 'T00:00:00').getDay();
    for (var i = 0; i < days.length; i++) {
      if (days[i] > dow) return addDays(base, days[i] - dow);
    }
    return addDays(base, 7 * n - dow + days[0]);
  }

  /** วันครบกำหนดของรอบถัดไป ใช้โชว์ในแผงงานก่อนติ๊กเสร็จ */
  function nextOccurrence(t) {
    if (!t || !t.recur) return null;
    return nextRecurDate(t.recur, t.dueOn || t.startOn || today());
  }

  /** Sprint 1C — วันครบกำหนดของรอบแรก ใช้ตอนตั้งทำซ้ำให้งานที่ยังไม่มีกำหนดส่ง
   *  เดิมแผงงานบอก "รอบถัดไปครบกำหนด 4 ธ.ค." แต่ช่องกำหนดส่งในรายการ/ปฏิทินยังเป็น "—"
   *  งานทำซ้ำจึงไม่โผล่ในปฏิทินเลยจนกว่าจะมีคนไปตั้งวันเอง
   *  รายสัปดาห์ = วันแรกที่ตรงวันในสัปดาห์ที่เลือก (นับวันนี้ด้วย) แบบอื่น = วันนี้ (หรือวันเริ่มถ้าเริ่มทีหลัง) */
  function firstRecurDate(r, startOn) {
    var from = startOn && startOn > today() ? startOn : today();
    var days = r && r.freq === 'weekly' ? (r.days || []).map(Number).filter(function (x) { return x >= 0 && x <= 6; }) : [];
    for (var i = 0; days.length && i < 7; i++) {
      var d = addDays(from, i);
      if (days.indexOf(new Date(d + 'T00:00:00').getDay()) >= 0) return d;
    }
    return from;
  }

  /** ตัวเลือกการคัดลอก — ไม่ส่งอะไรมา = คัดลอกทุกอย่าง (ตรงกับพฤติกรรมเดิม) */
  var DUP_KEYS = ['assignee', 'notes', 'subtasks', 'attachments', 'tags', 'followers',
                  'projects', 'deps', 'dates', 'fields'];
  function dupOpts(o) {
    var out = {};
    DUP_KEYS.forEach(function (k) { out[k] = !o || !(k in o) ? true : !!o[k]; });
    return out;
  }

  /**
   * สร้างสำเนาของงานหนึ่งชิ้นพร้อมงานย่อยทุกชั้น (ไม่รวมความเห็น)
   * @param shift  เลื่อนวันทั้งชุดกี่วัน ใช้กับงานทำซ้ำ
   * @returns งานใหม่ (push แล้ว แต่ยังไม่ commit)
   */
  function copyTaskTree(src, o, parentId, shift, made) {
    var top = !made;
    made = made || {};                 // รหัสเดิม → สำเนา ทั้งต้นไม้
    var mv = function (d) { return d && shift ? addDays(d, shift) : d; };
    var c = blankTask({
      name: src.name, type: src.type, priority: src.priority,
      notes: o.notes ? src.notes : '',
      assigneeId: o.assignee ? src.assigneeId : null,
      startOn: o.dates ? mv(src.startOn) : null,
      startTime: o.dates ? src.startTime : null,
      dueOn: o.dates ? mv(src.dueOn) : null,
      dueTime: o.dates ? src.dueTime : null,
      tags: o.tags ? (src.tags || []).slice() : [],
      followers: o.followers ? (src.followers || []).slice() : [],
      dependsOn: o.deps ? clone(src.dependsOn || []) : [],
      attachments: o.attachments ? clone(src.attachments || []).map(function (a) {
        a.id = uid('a'); return a;
      }) : [],
      recur: o.dates && src.recur ? clone(src.recur) : null,
      parentId: parentId || null,
      createdBy: db.currentUserId
    });
    if (c.type === 'approval') c.approval = 'pending';
    /* 3b — ชนิดงานกำหนดเองไปด้วย สถานะที่ "นับว่าเสร็จ" กลับไปสถานะแรกที่ยังไม่เสร็จ (สำเนายังไม่เสร็จ) */
    var sty = src.ctype ? typeDef(src.ctype) : null;
    if (sty) {
      var ssd = statusDef(src.cstatus);
      c.ctype = sty.id;
      c.cstatus = ssd && !ssd.st.done ? ssd.st.id : ((firstStatus(sty, false) || {}).id || null);
    }
    if (c.followers.indexOf(db.currentUserId) < 0) c.followers.push(db.currentUserId);
    if (c.assigneeId && c.followers.indexOf(c.assigneeId) < 0) c.followers.push(c.assigneeId);
    /* เก็บรายชื่องานย่อยก่อน push เพราะดัชนีจะถูกสร้างใหม่ทันทีที่ความยาวอาเรย์เปลี่ยน */
    var kids = o.subtasks ? db.tasks.filter(function (x) { return x.parentId === src.id; }) : [];
    db.tasks.push(c);
    if (o.fields) {
      /* รหัสงาน (ID) ไม่คัดลอก — สำเนาได้เลขใหม่ของตัวเองตอน commit ไม่งั้นสองงานจะมีรหัสเดียวกัน */
      var idf = idFieldSet();
      db.fieldValues.filter(function (v) { return v.taskId === src.id && !idf[v.fieldId]; }).forEach(function (v) {
        db.fieldValues.push({ taskId: c.id, fieldId: v.fieldId, value: clone(v.value) });
      });
    }
    made[src.id] = c;
    kids.forEach(function (k) { copyTaskTree(k, o, c.id, shift, made); });
    /* งานที่รอกันเองในชุดเดียวกัน (งานย่อย ข รองานย่อย ก) สำเนารอสำเนา ไม่ใช่รองานเดิม */
    if (top) {
      Object.keys(made).forEach(function (k) {
        made[k].dependsOn.forEach(function (d) { if (made[d.id]) d.id = made[d.id].id; });
      });
    }
    return c;
  }

  /** ใส่สำเนาเข้าโปรเจกต์และคอลัมน์เดียวกับต้นฉบับ วางต่อท้ายคอลัมน์ */
  function copyMemberships(fromId, toId) {
    db.memberships.filter(function (m) { return m.taskId === fromId; }).forEach(function (m) {
      db.memberships.push({
        id: uid('m'), taskId: toId, projectId: m.projectId, sectionId: m.sectionId,
        position: nextPosition(m.projectId, m.sectionId)
      });
      /* 3b — สำเนา รอบถัดไปของงานทำซ้ำ งานติดตามผล และงานย่อยที่ย้ายออกมา = งานเข้าโปรเจกต์ (อัตโนมัติ "added") */
      notifyNewTask(task(toId), m.projectId);
    });
  }

  /** สร้างรอบถัดไปของงานที่ตั้งให้ทำซ้ำ
   *
   * คัดลอกทุกอย่างของงาน รวมงานย่อย ค่าฟิลด์ ผู้ติดตาม แท็ก และโปรเจกต์
   * ยกเว้นความเห็น ไฟล์แนบ และลำดับก่อนหลัง ซึ่งเป็นเรื่องของรอบนั้น ๆ
   * แล้วย้ายการทำซ้ำไปไว้ที่รอบใหม่ งานที่เสร็จแล้วจึงไม่ปั๊มซ้ำอีกถ้ามีคนเปิดแล้วติ๊กใหม่ */
  function spawnRecurrence(t) {
    if (!t.recur) return null;
    var base = t.dueOn || t.startOn || today();
    var next = nextRecurDate(t.recur, base);
    var shift = daysBetween(base, next);
    var o = dupOpts({ attachments: false, deps: false });
    var copy = copyTaskTree(t, o, t.parentId, shift);
    if (!t.dueOn && !t.startOn) copy.dueOn = next;
    copy.once = 'rec:' + t.id;               // สองคนติ๊กเสร็จพร้อมกันได้รอบถัดไปคนละงาน — การรวมเหลืออันเดียว (dropTwins)
    copy.recur = clone(t.recur);
    /* B2 — จำวันตั้งต้นของเดือนไว้กับรอบใหม่ (31 ม.ค. → รอบ 28 ก.พ. ยังจำ 31 ไว้ รอบถัดไปจึงกลับเป็น 31 มี.ค.) */
    if (copy.recur && (copy.recur.freq === 'monthly' || copy.recur.freq === 'yearly')) copy.recur.anchorDay = recurAnchor(t.recur, base);
    copyMemberships(t.id, copy.id);
    mtCopyPlace(t, copy);
    t.recur = null;
    log(copy.id, 'สร้างจากรอบก่อนของงานทำซ้ำ');
    log(t.id, 'สร้างรอบถัดไปแล้ว ครบกำหนด {d}', { d: copy.dueOn || next });
    return copy;
  }

  function undoKeyOf(patch) {
    if ('approval' in patch) return 'เปลี่ยนผลอนุมัติของ “{t}”';     // ก่อน completed — ผลอนุมัติพาสถานะเสร็จมาด้วย
    if ('completed' in patch) return patch.completed ? 'ทำ “{t}” เสร็จ' : 'เปิด “{t}” ใหม่';
    if ('assigneeId' in patch) return 'เปลี่ยนผู้รับผิดชอบของ “{t}”';
    if ('name' in patch) return 'เปลี่ยนชื่องาน “{t}”';
    if ('dueOn' in patch || 'startOn' in patch || 'dueTime' in patch || 'startTime' in patch) return 'เปลี่ยนวันของ “{t}”';
    if ('priority' in patch) return 'เปลี่ยนความสำคัญของ “{t}”';
    if ('tags' in patch) return 'เปลี่ยนแท็กของ “{t}”';
    if ('notes' in patch) return 'แก้รายละเอียดของ “{t}”';
    return 'แก้ไขงาน “{t}”';
  }

  /* Sprint 4 — ฟิลด์ที่โปรเจกต์กำหนดว่า "ต้องกรอกก่อนทำเสร็จ" (เช่น Actual Finish Date) ที่งานนี้ยังว่างอยู่ คืนรายชื่อฟิลด์ที่ขาด
   * ระบบอัตโนมัติไม่โดนกั้น (กฎตั้งค่าและปิดงานเองเป็นเจตนาของคนตั้งกฎ) งานอนุมัติปิดด้วยผลอนุมัติเสมอ */
  /* Sprint 4 — ความคืบหน้างานย่อยแบบนับทุกชั้น (งานย่อยของงานย่อย) {done, total} ไม่นับตัวงานเอง */
  function subRollup(taskId) {
    var done = 0, total = 0;
    (function walk(id, depth) {
      if (depth > 8) return;
      (subtasks(id) || []).forEach(function (s) { total++; if (s.completed) done++; walk(s.id, depth + 1); });
    })(taskId, 0);
    return { done: done, total: total };
  }

  function missingRequiredFields(taskId) {
    var t = task(taskId);
    if (!t || t.parentId) return []; /* เฉพาะงานหลัก ไม่รวมงานย่อย */
    var out = [];
    (index().memByTask[rootOf(t).id] || []).forEach(function (m) {
      var p = project(m.projectId);
      ((p && p.requiredFields) || []).forEach(function (fid) {
        if (!(p.fields || []).some(function (f) { return f.id === fid; })) return;     // เอาฟิลด์ออกจากโปรเจกต์แล้ว ไม่มีช่องให้กรอก
        var def = fieldDef(fid), fv = db.fieldValues.filter(function (v) { return v.taskId === taskId && v.fieldId === fid; })[0];
        var empty = !fv || fv.value === null || fv.value === '' || (fv.value && fv.value.length === 0 && typeof fv.value !== 'number');
        if (def && empty && out.indexOf(def.name) < 0) out.push(def.name);
      });
    });
    return out;
  }
  function setRequiredFields(projectId, ids) {
    var p = project(projectId);
    if (!p || !canStructureProject(projectId)) return false;
    var valid = (ids || []).filter(function (fid) { var d = (p.fields || []).filter(function (f) { return f.id === fid; })[0]; return d && d.type !== 'id' && d.type !== 'formula'; });
    snapshot('ตั้งฟิลด์ที่ต้องกรอกก่อนทำเสร็จ');
    p.requiredFields = valid;
    commit();
    return true;
  }

  function updateTask(id, patch, opts) {
    var t = task(id);
    if (!t) return null;
    /* ตรวจความปลอดภัย M2 — เดิมแก้งานในโปรเจกต์ปิดที่ตัวเองมองไม่เห็นได้ (เช่นเปลี่ยนชื่อจากคอนโซล)
     * อัตโนมัติ (autoCtx) และทางภายในที่ตรวจสิทธิ์มาแล้ว (internalDepth) ไม่ผ่านด่านนี้ */
    if (!autoCtx && !internalDepth && (!isActive() || !canSeeTask(id))) { denied('write'); return null; }
    /* ตรวจความปลอดภัย M2 รอบสอง — เห็นงานได้ไม่ได้แปลว่าแก้ได้ (ผู้ชม คนที่แสดงความเห็นได้) ต้องแก้งานนี้ได้ (NEEDS write:task)
     * ยกเว้นผลอนุมัติอย่างเดียว ซึ่ง canApprove ตัดสินข้างล่าง (ผู้อนุมัติที่แสดงความเห็นได้ก็ต้องกดได้) */
    var pkeys = Object.keys(patch || {});
    var apvOnly = isApproval(t) && pkeys.length > 0 && pkeys.every(function (k) { return k === 'approval' || k === 'completed'; });
    if (!autoCtx && !internalDepth && !can('write', id) && !(apvOnly && canApprove(id))) { denied('write'); return null; }
    if (patch && patch.completed && !t.completed && !autoCtx && !isApproval(t)) {
      var reqMiss = missingRequiredFields(id);
      if (reqMiss.length) { denied('required:' + reqMiss.join(', ')); return null; }
    }

    /* Sprint 1B — งานขออนุมัติ ผลอนุมัติเป็นตัวเปิด/ปิดงาน แบบเดียวกับ Asana
     *   อนุมัติ / ปฏิเสธ  = ตัดสินแล้ว งานเสร็จเอง (เดิมอนุมัติแล้วงานยังค้าง นับเป็นงานไม่เสร็จ)
     *   ขอแก้ไข / รออนุมัติ = งานยังเปิด รอคนขอแก้แล้วส่งใหม่
     * คนขอติ๊กเสร็จเองไม่ได้ (เดิมติ๊กปิดงานที่ยังไม่มีใครอนุมัติได้) ปุ่มอนุมัติคือทางปิดงานทางเดียว
     * ผู้อนุมัติเปิดงานที่ตัดสินแล้วกลับมาได้ = ถอนผลแล้วกลับไปรออนุมัติ
     * ระบบอัตโนมัติก็อยู่ใต้กติกานี้ แต่ไม่เด้งข้อความ (ไม่มีคนกดให้บอก) */
    if (isApproval(t) && !('type' in patch && patch.type !== 'approval')) {
      if ('approval' in patch && patch.approval !== t.approval) {
        if (!autoCtx && !canApprove(id)) {
          delete patch.approval;
          denied('approval');
        } else if (approvalDecided(patch.approval) !== !!t.completed) {
          patch.completed = approvalDecided(patch.approval);
        }
      } else if ('completed' in patch && !!patch.completed !== !!t.completed) {
        if (patch.completed && !approvalDecided(t.approval)) {
          delete patch.completed;
          if (!autoCtx) denied('approval');
        } else if (!patch.completed && approvalDecided(t.approval)) {
          if (autoCtx || canApprove(id)) patch.approval = 'pending';
          else { delete patch.completed; denied('approval'); }
        }
      }
      if (!Object.keys(patch).length) return t;      // ไม่เหลืออะไรให้แก้ ไม่ต้องมีจุดย้อนกลับเปล่า ๆ
    }
    /* วันเริ่มต้องไม่เลยกำหนดส่ง — ตั้งกำหนดส่งหลายงานพร้อมกัน อัตโนมัติ และการลากวาง แก้ทีละฝั่งได้ ฝั่งที่ไม่ได้แก้เลื่อนตาม */
    if ('dueOn' in patch || 'startOn' in patch) {
      var ns = 'startOn' in patch ? patch.startOn : t.startOn, nd = 'dueOn' in patch ? patch.dueOn : t.dueOn;
      if (ns && nd && ns > nd) { if ('dueOn' in patch) patch.startOn = nd; else patch.dueOn = ns; }
    }
    /* ป้ายจุดย้อนกลับบอกว่าแก้อะไรของงานไหน — ข้อความหลังกดย้อนกลับเดิมขึ้นแค่ "ย้อนกลับแล้ว: แก้ไขงาน"
     * ไม่รู้ว่าอะไรถูกคืนค่า (เลือกจากช่องที่แก้ ช่องที่คนสังเกตก่อน) */
    if (!opts || !opts.quiet) snapshot(undoKeyOf(patch), { t: String(t.name || '').slice(0, 60) });

    /* 3b — เปลี่ยนเป็นชนิดในตัวแล้ว ชนิดกำหนดเองหลุดออก (ยกเว้นตอน setTypeRaw ตั้งชนิดพื้นฐานให้เอง) */
    if ('type' in patch && t.ctype && !(opts && opts.keepCtype)) { patch.ctype = null; patch.cstatus = null; }
    if ('completed' in patch && patch.completed !== t.completed) {
      patch.completedAt = patch.completed ? today() : null;
      patch.completedBy = patch.completed ? (db.currentUserId || null) : null;   // Sprint 3 — ระบบอัตโนมัติ/ไล่ตามคนที่ปลุกกฎ ซึ่งเป็นคนที่เห็นในบันทึกเดียวกัน
      log(id, patch.completed ? 'ทำงานนี้เสร็จแล้ว' : 'เปิดงานนี้อีกครั้ง');
      autoFire('completed', id, { v: !!patch.completed });
      /* QA-B — งานย่อยตัวสุดท้ายเสร็จ → ปลุก "งานย่อยครบทุกอัน" ของงานหลัก */
      if (patch.completed && t.parentId && task(t.parentId) &&
          (subtasks(t.parentId) || []).every(function (x) { return x.id === t.id || x.completed; })) {
        autoFire('subsdone', t.parentId, {});
      }
      /* Sprint 4 — งานย่อยตัวสุดท้ายของงานหลักเสร็จ → แจ้งผู้รับผิดชอบงานหลักว่าปิดงานหลักได้ (แจ้งครั้งเดียวต่องานหลัก) */
      if (patch.completed && t.parentId) {
        var par = task(t.parentId);
        if (par && !par.completed && !par.subsDoneNotified && par.assigneeId &&
            (subtasks(par.id) || []).every(function (x) { return x.id === t.id || x.completed; })) {
          par.subsDoneNotified = true;
          notifyOnly(par.id, [par.assigneeId], 'งานย่อยครบแล้ว — ปิดงานหลัก “{t}” ได้', 'activity', { t: par.name });
        }
      }

      /* 3b — ติ๊กเสร็จ/เปิดใหม่ของงานที่มีชนิดกำหนดเอง ย้ายไปสถานะแรกที่ "นับว่าเสร็จ" (หรือไม่นับ) ให้ตรงกัน */
      if (t.ctype && !(opts && opts.keepStatus)) {
        var cty = typeDef(t.ctype), cur = statusDef(t.cstatus);
        if (cty && (!cur || !!cur.st.done !== !!patch.completed)) {
          var nst = firstStatus(cty, patch.completed);
          if (nst) {
            patch.cstatus = nst.id;
            log(id, 'ตั้งสถานะเป็น “{s}”', { s: nst.name });
            autoFire('cstatus', id, { type: cty.id, v: nst.id, old: t.cstatus || null });
          }
        }
      }
      if (patch.completed) {
        if (('type' in patch ? patch.type : t.type) === 'milestone') notifyMilestone(t);   // Sprint 2B
        spawnRecurrence(t);
        // ปลดล็อกงานที่รออยู่ แล้วแจ้งผู้รับผิดชอบ
        blocking(id).forEach(function (b) {
          if (b.completed) return;
          var others = blockers(b.id).filter(function (x) { return x.id !== id; });
          if (!others.length) {
            /* เก็บตก 2 — แจ้งครั้งเดียวต่อชุดตัวบล็อก (ติ๊ก/ยกเลิกซ้ำไม่แจ้งซ้ำ) */
            var ukey = (b.dependsOn || []).map(function (d) { return d && d.id ? d.id : d; }).sort().join(',');
            if (b.unlockKey !== ukey) {
              b.unlockKey = ukey;
              notifyOnly(b.id, b.assigneeId ? [b.assigneeId] : [],
                'งานที่รออยู่ปลดล็อกแล้ว: {t}', 'unblock', { t: b.name }, true);
            }
            autoFire('unblocked', b.id, { by: id });
          }
        });
      }
    }
    if ('assigneeId' in patch && patch.assigneeId !== t.assigneeId) {
      /* ประทับเวลามอบหมาย งานจึงไปลง "เพิ่งได้รับมอบหมาย" ของคนใหม่ (ดู validPlace) */
      mtForget(id, t.assigneeId);
      patch.assignedAt = patch.assigneeId ? new Date().toISOString() : null;
      patch.assignedBy = patch.assigneeId ? db.currentUserId : null;
      var u = user(patch.assigneeId);
      /* Sprint 1B — งานขออนุมัติ ผู้รับผิดชอบคือผู้อนุมัติ ข้อความต้องบอกว่า "ขออนุมัติจากคุณ"
       * ไม่ใช่ "มอบหมายงาน" เฉย ๆ ไม่งั้นผู้อนุมัติไม่รู้ว่ามีเรื่องรอให้ตัดสิน */
      var asAppr = ('type' in patch ? patch.type : t.type) === 'approval' && approvalsOn();
      /* คนที่เพิ่งได้รับงานไม่ต้องได้บรรทัด "มอบหมายให้ X" ซ้ำอีก
       * เพราะจะได้บรรทัดเจาะจงว่า "มอบหมายงาน … ให้คุณ" อยู่แล้ว
       * ถ้าไม่กัน คนที่เคยติดตามงานนี้อยู่แล้วจะเห็นสองบรรทัดสำหรับเรื่องเดียวกัน */
      /* Sprint 3 — เปลี่ยนมือบันทึกค่าเก่า→ใหม่ ("จาก สมชาย เป็น มานี") ไม่ใช่แค่ "มอบหมายให้ มานี" */
      var prevU = t.assigneeId ? user(t.assigneeId) : null;
      if (u && prevU && !asAppr) {
        log(id, 'เปลี่ยนผู้รับผิดชอบจาก {a} เป็น {b}', { a: prevU.name, b: u.name }, patch.assigneeId ? [patch.assigneeId] : null);
      } else {
        log(id, u ? (asAppr ? 'ขออนุมัติจาก {who}' : 'มอบหมายให้ {who}') : 'ยกเลิกผู้รับผิดชอบ', u ? { who: u.name } : null,
          patch.assigneeId ? [patch.assigneeId] : null);
      }
      if (patch.assigneeId && t.followers.indexOf(patch.assigneeId) < 0) {
        t.followers.push(patch.assigneeId);
      }
      /* แจ้งคนที่เพิ่งได้รับงานเป็นการเฉพาะ แยกจากความเคลื่อนไหวทั่วไป
       * เพราะ "มีงานเข้า" เป็นเรื่องที่คนอยากรู้ทันที ต่างจาก "มีคนเปลี่ยนวัน" */
      if (patch.assigneeId) {
        notifyOnly(id, [patch.assigneeId], assignKey(asAppr), 'assigned', { t: t.name });
      }
      autoFire('assignee', id, { user: patch.assigneeId || null, old: t.assigneeId || null });
    } else if (approvalsOn() && 'type' in patch && patch.type === 'approval' && t.type !== 'approval' &&
               t.assigneeId && t.assigneeId !== db.currentUserId) {
      /* Sprint 1B — เปลี่ยนงานที่มีผู้รับผิดชอบอยู่แล้วเป็นงานขออนุมัติ = ขอให้คนนั้นอนุมัติ ต้องบอกเขา */
      notifyOnly(id, [t.assigneeId], assignKey(true), 'assigned', { t: t.name });
    }
    /* ---- บันทึกการเปลี่ยนแปลงให้ครบทุกช่อง ----
     *
     * เดิมบันทึกแค่สี่อย่าง คือทำเสร็จ ผู้รับผิดชอบ กำหนดส่ง และสถานะอนุมัติ
     * แท็บความเคลื่อนไหวทั้งหมดจึงแทบไม่ต่างจากแท็บความเห็น
     * ทั้งที่คำถามที่คนเปิดมาดูคือ "ใครเลื่อนวัน และเลื่อนจากเดิมเป็นอะไร"
     *
     * เก็บค่าเดิมไว้ด้วย ไม่ใช่แค่ค่าใหม่ เพราะ "เลื่อนจาก 3 ก.ย. เป็น 10 ก.ย."
     * ตอบได้ในบรรทัดเดียว ส่วน "ตั้งกำหนดส่ง 10 ก.ย." ต้องไล่อ่านย้อนเองว่าเดิมคือวันไหน
     */
    if ('dueOn' in patch && patch.dueOn !== t.dueOn) {
      if (patch.dueOn && t.dueOn) {
        log(id, 'เลื่อนกำหนดส่งจาก {a} เป็น {b}', { a: t.dueOn, b: patch.dueOn });
      } else {
        log(id, patch.dueOn ? 'ตั้งกำหนดส่ง {d}' : 'ลบกำหนดส่ง',
          patch.dueOn ? { d: patch.dueOn } : null);
      }
      autoFire('due', id, { old: t.dueOn || null, now: patch.dueOn || null });
    }
    if ('startOn' in patch && patch.startOn !== t.startOn) {
      if (patch.startOn && t.startOn) {
        log(id, 'เลื่อนวันเริ่มจาก {a} เป็น {b}', { a: t.startOn, b: patch.startOn });
      } else {
        log(id, patch.startOn ? 'ตั้งวันเริ่ม {d}' : 'ลบวันเริ่ม',
          patch.startOn ? { d: patch.startOn } : null);
      }
      autoFire('start', id, { old: t.startOn || null, now: patch.startOn || null });
    }
    if ('dueTime' in patch && patch.dueTime !== t.dueTime) {
      log(id, patch.dueTime ? 'ตั้งเวลาส่ง {d}' : 'ลบเวลาส่ง',
        patch.dueTime ? { d: patch.dueTime } : null);
    }
    if ('startTime' in patch && patch.startTime !== t.startTime) {
      log(id, patch.startTime ? 'ตั้งเวลาเริ่ม {d}' : 'ลบเวลาเริ่ม',
        patch.startTime ? { d: patch.startTime } : null);
    }
    if ('name' in patch && patch.name !== t.name) {
      log(id, 'เปลี่ยนชื่องานจาก “{a}”', { a: t.name });
    }
    if ('priority' in patch && patch.priority !== t.priority) {
      var pn = PRIORITIES.filter(function (x) { return x.id === patch.priority; })[0];
      /* Sprint 3 — บันทึกค่าเก่า→ใหม่ ("จาก สูง เป็น ด่วน") เดิมเห็นแค่ค่าใหม่ ไม่รู้ว่าเปลี่ยนจากอะไร ข้อมูลเก่ายังใช้คีย์เดิมอ่านได้ */
      var po = PRIORITIES.filter(function (x) { return x.id === t.priority; })[0];
      if (po && t.priority && t.priority !== 'none') log(id, 'เปลี่ยนความสำคัญจาก {a} เป็น {b}', { a: po.label, b: pn ? pn.label : patch.priority });
      else log(id, 'ตั้งความสำคัญเป็น {p}', { p: pn ? pn.label : patch.priority });
    }
    if ('type' in patch && (patch.type !== t.type || (t.ctype && patch.ctype === null)) && !(opts && opts.noTypeLog)) {
      var tn = TASK_TYPES.filter(function (x) { return x.id === patch.type; })[0];
      log(id, 'เปลี่ยนชนิดงานเป็น {p}', { p: tn ? tn.label : patch.type });
    }
    if ('notes' in patch && (patch.notes || '') !== (t.notes || '')) {
      log(id, (patch.notes || '').trim() ? 'แก้ไขรายละเอียด' : 'ลบรายละเอียด');
      logConnected(id, t.notes, patch.notes);
    }
    if ('tags' in patch) {
      var was = t.tags || [], now = patch.tags || [];
      now.filter(function (x) { return was.indexOf(x) < 0; })
        .forEach(function (x) { log(id, 'เพิ่มแท็ก {t}', { t: x }); autoFire('tagadd', id, { tag: x }); });
      was.filter(function (x) { return now.indexOf(x) < 0; })
        .forEach(function (x) { log(id, 'เอาแท็ก {t} ออก', { t: x }); autoFire('tagdel', id, { tag: x }); });
    }
    if ('recur' in patch) {
      var rw = t.recur && t.recur.freq, rn2 = patch.recur && patch.recur.freq;
      if (patch.recur) {
        patch.recur.interval = Math.max(1, parseInt(patch.recur.interval, 10) || 1);
        patch.recur.days = Array.isArray(patch.recur.days) ? patch.recur.days : [];
      }
      if (rw !== rn2) {
        var rf = RECUR_FREQ.filter(function (x) { return x.id === rn2; })[0];
        log(id, rn2 ? 'ตั้งให้ทำซ้ำ {f}' : 'เลิกทำซ้ำ', rn2 ? { f: rf ? rf.label : rn2 } : null);
      }
    }
    if ('approval' in patch && patch.approval !== t.approval) {
      var st = APPROVAL_STATES.filter(function (x) { return x.id === patch.approval; })[0];
      if (st) {
        /* ผลการอนุมัติต้องถึงคนขอ (คนสร้างงาน) และผู้ติดตามเป็นการเฉพาะ
         * แยกชนิดออกมาจากความเคลื่อนไหวทั่วไป คนที่ปิดความเคลื่อนไหวไว้ยังได้รู้ผลอนุมัติ */
        var askers = [t.createdBy].concat(t.followers || []).filter(function (u, i, a) {
          return u && u !== db.currentUserId && a.indexOf(u) === i;
        });
        log(id, 'เปลี่ยนสถานะอนุมัติเป็น “{s}”', { s: st.label }, askers);
        var akey = APPROVAL_NOTICE[patch.approval];
        if (akey) notifyOnly(id, askers, akey, 'approval', { t: t.name });
        autoFire('approval', id, { v: patch.approval });
      }
    }

    if ('assigneeId' in patch && !('approvers' in patch) && t.approvers) patch.approvers = null;    // 4c - เปลี่ยนผู้อนุมัติทางช่องเดี่ยว = กลับเป็นคนเดียว
    if (patch.approval === 'pending') t.approvalVotes = {};
    Object.keys(patch).forEach(function (k) { t[k] = patch[k]; });
    if (t.type !== 'approval') t.approval = null;
    else if (!t.approval) t.approval = 'pending';

    commit();
    return t;
  }

  /* ---------- ถังขยะ ----------
   *
   * ลบงาน โปรเจกต์ หรือฟิลด์ แล้วไม่หายทันที แต่ย้ายมาพักไว้ที่ db.trash 30 วัน
   * Ctrl+Z ช่วยได้แค่ในหน้าต่างเดิมก่อนรีเฟรช ถังขยะช่วยได้แม้ผ่านไปหลายวัน
   * หรือคนอื่นในทีมเป็นคนลบ — แต่ละรายการเก็บของทุกชิ้นที่ต้องใช้กู้คืนไว้ครบในตัว
   *
   *   { id, kind: task|project|field, name, projectId, deletedAt, deletedBy, data }
   *
   * ความเห็นและค่าฟิลด์ของงานกลับมาด้วย แต่การแจ้งเตือนที่เคยชี้ไปหางานนั้นไม่กลับมา
   */
  function purgeOldTrash(list) {
    var limit = Date.now() - TRASH_DAYS * 86400000;
    return (list || []).filter(function (x) {
      var at = Date.parse(x.deletedAt);
      return !at || at >= limit;
    });
  }

  /** รหัสของงานนี้และงานย่อยทุกชั้นใต้มัน */
  function treeIds(id, out) {
    out = out || {};
    if (out[id]) return out;
    out[id] = true;
    db.tasks.forEach(function (t) { if (t.parentId === id) treeIds(t.id, out); });
    return out;
  }

  /** ตัดงาน (พร้อมงานย่อย) ออกจากข้อมูล แล้วคืนทุกอย่างที่ต้องใช้กู้คืน — ไม่ commit */
  function cutTasks(ids) {
    var set = {};
    ids.forEach(function (id) { treeIds(id, set); });
    var b = {
      tasks: clone(db.tasks.filter(function (t) { return set[t.id]; })),
      memberships: clone(db.memberships.filter(function (m) { return set[m.taskId]; })),
      stories: clone(db.stories.filter(function (s) { return set[s.taskId]; })),
      fieldValues: clone(db.fieldValues.filter(function (v) { return set[v.taskId]; })),
      deps: []
    };
    db.tasks.forEach(function (t) {
      if (set[t.id]) return;
      var keep = [];
      (t.dependsOn || []).forEach(function (d) {
        if (set[d.id]) b.deps.push({ taskId: t.id, dep: clone(d) });
        else keep.push(d);
      });
      t.dependsOn = keep;
    });
    db.tasks = db.tasks.filter(function (t) { return !set[t.id]; });
    db.memberships = db.memberships.filter(function (m) { return !set[m.taskId]; });
    db.stories = db.stories.filter(function (s) { return !set[s.taskId]; });
    db.fieldValues = db.fieldValues.filter(function (v) { return !set[v.taskId]; });
    db.notifications = db.notifications.filter(function (n) { return !n.taskId || !set[n.taskId]; });
    b.links = unlinkRefs(set);      // ตรวจรอบ 2 D13 — ฟิลด์อ้างอิง/เป้าหมายที่ชี้งานพวกนี้ (กู้คืนแล้วใส่กลับ)
    return b;
  }

  /* ---------- ตรวจรอบ 2 D13 — การอ้างอิงที่ค้างหลังลบ ----------
   * ลบงาน/โปรเจกต์แล้ว รหัสยังค้างในค่าฟิลด์อ้างอิง (ref) ของงานอื่น ในเป้าหมาย (rel / ตัวชี้วัดจากโปรเจกต์)
   * ในหมุดของทีม (นับรวมในเพดาน 20 หมุด) และในขอบเขตของรายงาน — ถอดออกแล้วจดไว้ในห่อถังขยะ กู้คืนแล้วใส่กลับ */
  function unlinkRefs(set) {
    var out = { refs: [], goalRel: [], goalMetric: [], pins: [], reports: [] };
    var refF = {};
    db.projects.forEach(function (p) { (p.fields || []).forEach(function (f) { if (f.type === 'ref') refF[f.id] = true; }); });
    (db.fieldLib || []).forEach(function (f) { if (f.type === 'ref') refF[f.id] = true; });
    (db.fieldValues || []).forEach(function (v) {
      if (!refF[v.fieldId] || set[v.taskId]) return;
      var arr = [].concat(v.value || []);
      var keep = arr.filter(function (x) { if (set[x]) { out.refs.push({ taskId: v.taskId, fieldId: v.fieldId, id: x }); return false; } return true; });
      if (keep.length !== arr.length) v.value = Array.isArray(v.value) ? keep : (keep[0] || null);
    });
    (db.goals || []).forEach(function (g) {
      if (Array.isArray(g.rel)) g.rel = g.rel.filter(function (x) { if (set[x]) { out.goalRel.push({ g: g.id, id: x }); return false; } return true; });
      if (g.metric && Array.isArray(g.metric.projects)) {
        g.metric.projects = g.metric.projects.filter(function (x) { if (set[x]) { out.goalMetric.push({ g: g.id, id: x }); return false; } return true; });
      }
    });
    (db.teams || []).forEach(function (tm) {
      if (Array.isArray(tm.pins)) tm.pins = tm.pins.filter(function (x) { if (set[x]) { out.pins.push({ t: tm.id, id: x }); return false; } return true; });
    });
    (db.reports || []).forEach(function (r) {
      if (r.scope && Array.isArray(r.scope.ids)) r.scope.ids = r.scope.ids.filter(function (x) { if (set[x]) { out.reports.push({ r: r.id, id: x }); return false; } return true; });
    });
    return out;
  }
  /** ใส่การอ้างอิงที่ unlinkRefs ถอดไว้กลับ เฉพาะที่ปลายทางยังอยู่ */
  function relinkRefs(l) {
    if (!l) return;
    var byId = function (list, id) { return (list || []).filter(function (x) { return x.id === id; })[0]; };
    (l.refs || []).forEach(function (x) {
      var v = (db.fieldValues || []).filter(function (y) { return y.taskId === x.taskId && y.fieldId === x.fieldId; })[0];
      if (!v) { if (task(x.taskId)) db.fieldValues.push({ taskId: x.taskId, fieldId: x.fieldId, value: [x.id] }); return; }
      var arr = [].concat(v.value || []);
      if (arr.indexOf(x.id) < 0) { arr.push(x.id); v.value = arr; }
    });
    (l.goalRel || []).forEach(function (x) { var g = byId(db.goals, x.g); if (g && Array.isArray(g.rel) && g.rel.indexOf(x.id) < 0) g.rel.push(x.id); });
    (l.goalMetric || []).forEach(function (x) {
      var g = byId(db.goals, x.g);
      if (g && g.metric && Array.isArray(g.metric.projects) && g.metric.projects.indexOf(x.id) < 0) g.metric.projects.push(x.id);
    });
    (l.pins || []).forEach(function (x) { var t = byId(db.teams, x.t); if (t && Array.isArray(t.pins) && t.pins.indexOf(x.id) < 0) t.pins.push(x.id); });
    (l.reports || []).forEach(function (x) { var r = byId(db.reports, x.r); if (r && r.scope && Array.isArray(r.scope.ids) && r.scope.ids.indexOf(x.id) < 0) r.scope.ids.push(x.id); });
  }

  /** เอาของในห่อกลับเข้าข้อมูล — ข้ามส่วนที่ที่อยู่เดิมไม่มีแล้ว */
  function pasteTasks(b) {
    var have = {};
    db.tasks.forEach(function (t) { have[t.id] = true; });
    var back = {}, placed = {}, haveS = {}, haveV = {};
    db.memberships.forEach(function (m) { placed[m.taskId] = true; });
    b.tasks.forEach(function (t) {
      if (have[t.id]) {
        /* งานยังอยู่แต่ไม่เหลือโปรเจกต์ (ลบชนกับการแก้ของอีกคนก่อนที่การรวมจะตามเก็บให้) — คืนส่วนที่หายไป ไม่แตะตัวงาน */
        var cur = task(t.id);
        if (cur && !cur.parentId && !placed[t.id] && b.memberships.some(function (m) { return m.taskId === t.id; })) back[t.id] = true;
        return;
      }
      db.tasks.push(t);
      back[t.id] = true;
    });
    db.stories.forEach(function (s) { haveS[s.id] = true; });
    db.fieldValues.forEach(function (v) { haveV[v.taskId + '|' + v.fieldId] = true; });
    b.tasks.forEach(function (t) {
      // งานแม่ถูกลบไปแล้วถาวร — งานย่อยที่กู้คืนกลายเป็นงานหลัก
      if (back[t.id] && t.parentId && !back[t.parentId] && !have[t.parentId]) t.parentId = null;
    });
    b.memberships.forEach(function (m) {
      if (!back[m.taskId]) return;
      var p = db.projects.filter(function (x) { return x.id === m.projectId; })[0];
      if (!p || !p.sections.length) return;
      if (!p.sections.some(function (s) { return s.id === m.sectionId; })) m.sectionId = p.sections[0].id;
      db.memberships.push(m);
    });
    var any = Object.keys(back).length > 0;        // กู้งานย่อยแล้วความเห็นของงานหลักที่ยังอยู่ไม่หายไปกับห่อ
    b.stories.forEach(function (s) { if ((back[s.taskId] || any && have[s.taskId]) && !haveS[s.id]) db.stories.push(s); });
    b.fieldValues.forEach(function (v) { if (back[v.taskId] && !haveV[v.taskId + '|' + v.fieldId]) db.fieldValues.push(v); });
    dropIndex();
    b.deps.forEach(function (x) {
      var t = task(x.taskId);
      /* ระหว่างที่งานอยู่ในถังขยะ มีคนผูกลำดับกลับทางไว้แล้ว ใส่เส้นเดิมคืนจะวน — ยึดเส้นที่ผูกทีหลัง */
      if (t && !t.dependsOn.some(function (d) { return d.id === x.dep.id; }) && !dependsOnDeep(x.dep.id, t.id)) t.dependsOn.push(x.dep);
    });
    relinkRefs(b.links);            // D13
    /* ตรวจรอบ 2 D14 — ของที่กู้กลับมาอาจชี้ไปหาสิ่งที่ไม่มีแล้ว (คนถูกลบ งานที่ต้องรอถูกลบถาวร)
     * และงานที่โปรเจกต์ถูกลบถาวรจะไม่อยู่ที่ไหนเลย — ไม่มีใครหาเจอ ให้ไปลง "งานของฉัน" ของคนที่กู้ */
    var liveU = {}, liveT = {}, inProj = {};
    db.users.forEach(function (u) { liveU[u.id] = true; });
    db.tasks.forEach(function (t) { liveT[t.id] = true; });
    db.memberships.forEach(function (m) { inProj[m.taskId] = true; });
    db.tasks.forEach(function (t) {
      if (!back[t.id]) return;
      if (t.assigneeId && !liveU[t.assigneeId]) { t.assigneeId = null; t.assignedAt = null; t.assignedBy = null; }
      t.followers = (t.followers || []).filter(function (u) { return liveU[u]; });
      t.likes = (t.likes || []).filter(function (u) { return liveU[u]; });
      if (t.approvers) { t.approvers = t.approvers.filter(function (u) { return liveU[u]; }); if (t.approvers.length < 2) t.approvers = null; }
      t.dependsOn = (t.dependsOn || []).filter(function (x) { return x && liveT[x.id] && x.id !== t.id; });
      if (!t.parentId && !inProj[t.id] && !t.assigneeId && db.currentUserId) {
        t.assigneeId = db.currentUserId;
        stampAssign(t);
      }
    });
    return back;
  }

  function trashPush(kind, name, projectId, data) {
    db.trash = db.trash || [];
    var item = {
      id: uid('tr'), kind: kind, name: name, projectId: projectId || null,
      deletedAt: new Date().toISOString(), deletedBy: db.currentUserId, data: data
    };
    db.trash.push(item);
    return item;
  }

  /** ย้ายงานไปถังขยะ แยกรายการต่องานหลัก งานย่อยที่ถูกเลือกมาพร้อมแม่ไปอยู่ในห่อของแม่ */
  function trashTasks(ids) {
    var all = {};
    ids.forEach(function (id) { all[id] = true; });
    var roots = ids.filter(function (id) {
      var t = task(id), d = 0;
      while (t && t.parentId && d++ < 20) {
        if (all[t.parentId]) return false;
        t = task(t.parentId);
      }
      return !!task(id);
    });
    roots.forEach(function (id) {
      var t = task(id);
      var home = (index().memByTask[id] || [])[0];
      var name = t.name;
      trashPush('task', name, home ? home.projectId : null, cutTasks([id]));
    });
    return roots.length;
  }

  /* ลบ = แก้งาน ต้องผ่าน can('write', id) ที่ชั้นข้อมูลด้วย (เดิมไม่ตรวจเลย ด่านหน้าจอดูแค่บทบาทองค์กร
   * คนที่แสดงความเห็นได้ในโปรเจกต์ปิดจึงลบงานจากเมนูงานหรือปุ่ม Delete ได้) */
  function deleteTask(id) {
    if (!task(id)) return false;
    if (!can('write', id)) { denied('write'); return false; }
    snapshot('ลบงาน');
    trashTasks([id]);
    commit();
    return true;
  }

  function deleteTasks(ids) {
    if (!(ids || []).every(function (id) { return !task(id) || can('write', id); })) { denied('write'); return false; }
    snapshot('ลบ {n} งาน', { n: ids.length });
    trashTasks(ids);
    commit();
  }

  /** ของในถังที่คนนี้เห็น — ของที่ตัวเองลบ ผู้ดูแลเห็นของทุกคน ใหม่สุดก่อน */
  function trashItems(projectId) {
    var mine = db.currentUserId, admin = isAdmin();
    return (db.trash || []).filter(function (x) {
      if (projectId && x.projectId !== projectId) return false;   // 2c — ถังขยะของโปรเจกต์เดียว
      return admin || x.deletedBy === mine;
    }).slice().sort(function (a, b) { return a.deletedAt < b.deletedAt ? 1 : -1; });
  }

  function trashItem(id) {
    return (db.trash || []).filter(function (x) { return x.id === id; })[0] || null;
  }

  /** วันที่จะถูกลบถาวรเองถ้าไม่มีใครกู้คืน */
  function trashExpires(item) {
    var d = new Date(Date.parse(item.deletedAt) + TRASH_DAYS * 86400000);
    return iso(d);
  }

  /**
   * กู้คืนจากถังขยะ
   * @returns {{ok:boolean, reason?:string, taskId?:string, projectId?:string}}
   */
  function restoreTrash(id) {
    var it = trashItem(id);
    if (!it) return { ok: false, reason: 'ไม่พบรายการนี้ในถังขยะ' };
    if (!isAdmin() && it.deletedBy !== db.currentUserId) return { ok: false, reason: 'กู้คืนได้เฉพาะของที่ตัวเองลบ' };
    var out = { ok: true };
    if (it.kind === 'field') {
      var fp = db.projects.filter(function (p) { return p.id === it.projectId; })[0];
      if (!fp) return { ok: false, reason: 'โปรเจกต์ของฟิลด์นี้ถูกลบไปแล้ว' };
      if (fp.fields.some(function (f) { return f.id === it.data.field.id; })) {
        return { ok: false, reason: 'ฟิลด์นี้กลับมาอยู่แล้ว' };
      }
      snapshot('กู้คืนจากถังขยะ');
      fp.fields.splice(Math.min(it.data.index || 0, fp.fields.length), 0, it.data.field);
      it.data.values.forEach(function (v) { db.fieldValues.push(v); });
      out.projectId = fp.id;
    } else if (it.kind === 'project') {
      var pid = it.data.project.id;
      if (db.projects.some(function (p) { return p.id === pid; })) return { ok: false, reason: 'โปรเจกต์นี้กลับมาอยู่แล้ว' };
      snapshot('กู้คืนจากถังขยะ');
      db.projects.push(it.data.project);
      pasteTasks(it.data.bundle);
      var haveT = {};
      db.tasks.forEach(function (t) { haveT[t.id] = true; });
      it.data.memberships.forEach(function (m) {
        if (haveT[m.taskId] && !db.memberships.some(function (x) {
          return x.taskId === m.taskId && x.projectId === m.projectId;
        })) db.memberships.push(m);
      });
      (it.data.portfolios || []).forEach(function (fid) {
        var f = (db.portfolios || []).filter(function (x) { return x.id === fid; })[0];
        if (f && f.projectIds.indexOf(pid) < 0) f.projectIds.push(pid);
      });
      dropIndex();
      relinkRefs(it.data.links);    // D13
      audit('project.restore', it.data.project.name, 'กู้คืนจากถังขยะ');
      out.projectId = pid;
    } else if (it.kind === 'comment') {
      /* Sprint 1B — ความเห็นกลับไปที่งานเดิม ถ้าตอนลบเหลือป้าย "ถูกลบแล้ว" (มีคนตอบอยู่) ก็เติมข้อความกลับ
       * ถ้าความเห็นแม่หายไปแล้วทั้งก้อน คำตอบกลับมาเป็นความเห็นปกติ ไม่ลอยอยู่ใต้แม่ที่ไม่มีตัว */
      var cs = it.data.story;
      if (!task(it.data.taskId)) return { ok: false, reason: 'งานของความเห็นนี้ถูกลบไปแล้ว กู้งานคืนก่อน' };
      var curS = story(cs.id);
      if (curS && !curS.deleted) return { ok: false, reason: 'ความเห็นนี้กลับมาอยู่แล้ว' };
      snapshot('กู้คืนจากถังขยะ');
      if (curS) {
        Object.keys(cs).forEach(function (k) { curS[k] = cs[k]; });
      } else {
        if (it.data.parent && !story(it.data.parent.id)) db.stories.push(it.data.parent);
        if (cs.parentId && !story(cs.parentId)) cs.parentId = null;
        db.stories.push(cs);
      }
      /* ไฟล์ที่ถูกเอาออกพร้อมความเห็น (deleteComment) กลับมาที่งานด้วย — ที่ยังอยู่แล้วไม่ใส่ซ้ำ */
      var ctk = task(it.data.taskId);
      (it.data.atts || []).forEach(function (a) {
        if (a && a.id && !ctk.attachments.some(function (x) { return x.id === a.id; })) ctk.attachments.push(a);
      });
      dropIndex();
      log(it.data.taskId, 'กู้คืนความเห็นจากถังขยะ');
      out.taskId = it.data.taskId;
    } else {
      snapshot('กู้คืนจากถังขยะ');
      var back = pasteTasks(it.data);
      var root = it.data.tasks.filter(function (t) { return back[t.id]; })[0];
      if (!root) return { ok: false, reason: 'งานนี้กลับมาอยู่แล้ว' };
      dropIndex();
      log(root.id, 'กู้คืนจากถังขยะ');
      out.taskId = root.id;
    }
    db.trash = db.trash.filter(function (x) { return x.id !== id; });
    commit();
    return out;
  }

  /** ลบถาวร — ย้อนกลับได้ด้วย Ctrl+Z ในหน้าต่างเดิมเท่านั้น */
  function purgeTrash(id) {
    var it = trashItem(id);
    if (!it) return false;
    if (!isAdmin() && it.deletedBy !== db.currentUserId) return false;
    snapshot('ลบถาวร');
    Object.keys(trashedTaskIds([it])).forEach(function (k) { goneHere[k] = true; });
    db.trash = db.trash.filter(function (x) { return x.id !== id; });
    if (it.kind === 'project') audit('project.purge', it.name, 'ลบออกจากถังขยะถาวร');
    commit();
    return true;
  }

  /* ---------- คัดลอก รวมงานซ้ำ และมอบสำเนา ---------- */

  /**
   * คัดลอกงาน
   * @param o  { name, assignee, notes, subtasks, attachments, tags, followers,
   *             projects, deps, dates, fields } — ไม่ส่ง = คัดลอกทุกอย่าง
   *           assigneeId บังคับผู้รับผิดชอบของสำเนา, quiet ไม่ snapshot/commit
   */
  /** Sprint 1B — สำเนาจะไปเกิดที่ไหน ต้องสร้างงานที่นั่นได้ทุกที่
   *  งานย่อย = แก้งานแม่ได้ · เอาโปรเจกต์ไปด้วย = แก้ทุกโปรเจกต์ของงานนั้นได้ · ไม่เอา = งานส่วนตัว */
  function canCopyTask(t, opt) {
    if (t.parentId) return canCreateTask(null, t.parentId);
    if (opt.projects) {
      var ms = index().memByTask[t.id] || [];
      if (ms.length) return ms.every(function (m) { return canCreateTask(m.projectId); });
    }
    return canCreateTask(null);
  }

  function duplicateTask(id, o) {
    var t = task(id);
    if (!t) return null;
    var raw = o || {};
    var opt = dupOpts(raw);
    if (!canCopyTask(t, opt)) return denied('create');
    /* M2 รอบสอง — คัดลอกงานที่ตัวเองมองไม่เห็น (โปรเจกต์ปิด) มาเป็นงานส่วนตัวไม่ได้ เดิมได้ทั้งชื่อ รายละเอียด และงานย่อย */
    if (!trusted() && !canSeeTask(id)) return denied('create');
    if (!raw.quiet) snapshot('คัดลอกงาน');
    var copy = copyTaskTree(t, opt, t.parentId, 0);
    copy.name = raw.name || (t.name + ' ' + L('(สำเนา)'));
    if ('assigneeId' in raw) {
      copy.assigneeId = raw.assigneeId || null;
      if (copy.assigneeId && copy.followers.indexOf(copy.assigneeId) < 0) copy.followers.push(copy.assigneeId);
      stampAssign(copy);
    }
    if (opt.projects) copyMemberships(id, copy.id);
    /* ไม่เอาโปรเจกต์มาด้วยและไม่มีผู้รับผิดชอบ สำเนาจะไม่อยู่ที่ไหนเลยให้หาเจอ
     * จึงมอบให้คนที่กดคัดลอก อย่างน้อยยังโผล่ในงานของฉัน */
    if (!t.parentId && !opt.projects && !copy.assigneeId) {
      copy.assigneeId = db.currentUserId;
      stampAssign(copy);
    }
    log(copy.id, 'คัดลอกมาจาก “{t}”', { t: t.name });
    if (!raw.quiet) commit();
    return copy;
  }

  /**
   * มอบสำเนาให้หลายคน — หนึ่งคนหนึ่งงาน ชื่อเดิม รายละเอียดเดิม
   * งานต้นฉบับที่ยังไม่มีใครรับ ให้คนแรกที่เลือกรับตัวจริงไป คนที่เหลือได้สำเนา
   */
  function assignCopies(taskId, userIds) {
    var t = task(taskId);
    var people = (userIds || []).filter(function (u, i, a) { return user(u) && a.indexOf(u) === i; });
    if (!t || !people.length) return [];
    /* Sprint 1B — แก้งานต้นฉบับ (ผู้รับผิดชอบ) และสร้างสำเนาในที่เดียวกัน ต้องผ่านทั้งสองอย่าง */
    if (!can('write', taskId) || !canCopyTask(t, dupOpts(null))) { denied('create'); return []; }
    snapshot('มอบสำเนาให้ {n} คน', { n: people.length });
    var made = [];
    if (!t.assigneeId) {
      var first = people.shift();
      t.assigneeId = first;
      stampAssign(t);
      if (t.followers.indexOf(first) < 0) t.followers.push(first);
      log(taskId, 'มอบหมายให้ {who}', { who: user(first).name }, [first]);
      notifyOnly(taskId, [first], assignKey(isApproval(t)), 'assigned', { t: t.name });
    }
    people.forEach(function (u) {
      if (u === t.assigneeId) return;
      var c = duplicateTask(taskId, { quiet: true, name: t.name, assigneeId: u });
      if (!c) return;
      notifyOnly(c.id, [u], assignKey(isApproval(c)), 'assigned', { t: c.name });
      made.push(c);
    });
    commit();
    return made;
  }

  /**
   * รวมงานซ้ำเข้ากับงานหลัก
   * แท็ก ผู้ติดตาม และคนที่กดถูกใจย้ายไปอยู่ที่งานหลัก
   * งานซ้ำถูกติ๊กเสร็จและเติม [ซ้ำ] หน้าชื่อ ไม่ได้ลบทิ้ง ประวัติและความเห็นจึงยังตามอ่านได้
   */
  function mergeDuplicate(dupId, masterId) {
    var d = task(dupId), m = task(masterId);
    if (!d || !m || dupId === masterId) return false;
    if (!can('write', dupId) || !can('write', masterId)) { denied('write'); return false; }   // Sprint 1B
    if (treeIds(dupId)[masterId]) return false;   // รวมเข้ากับงานย่อยของตัวเองไม่ได้
    snapshot('รวมงานซ้ำ');
    function union(a, b) {
      (b || []).forEach(function (x) { if (a.indexOf(x) < 0) a.push(x); });
      return a;
    }
    var addedTags = (d.tags || []).filter(function (x) { return m.tags.indexOf(x) < 0; });
    union(m.tags, d.tags);
    union(m.followers, d.followers);
    if (d.assigneeId && m.followers.indexOf(d.assigneeId) < 0) m.followers.push(d.assigneeId);
    union(m.likes, d.likes);
    var watchers = union([d.assigneeId, d.createdBy].filter(Boolean), d.followers);
    var prefix = L('[ซ้ำ]') + ' ';
    if (d.name.indexOf(prefix) !== 0) d.name = prefix + d.name;
    var wasOpen = !d.completed;
    d.completed = true;
    d.completedAt = today();
    d.completedBy = db.currentUserId || null;
    log(dupId, 'ปิดเป็นงานซ้ำของ “{t}”', { t: m.name }, watchers);
    log(masterId, 'รวมงานซ้ำ “{t}” เข้ามา', { t: d.name });
    addedTags.forEach(function (x) { log(masterId, 'เพิ่มแท็ก {t}', { t: x }); });
    notifyOnly(dupId, watchers, 'ปิด “{t}” เป็นงานซ้ำของ “{m}”', 'activity', { t: d.name, m: m.name });
    if (wasOpen) {
      blocking(dupId).forEach(function (b) {
        if (!b.dependsOn.some(function (x) { return x.id === masterId; }) && b.id !== masterId &&
            !dependsOnDeep(masterId, b.id)) {
          b.dependsOn.push({ id: masterId, type: 'FS' });
        }
      });
    }
    commit();
    return true;
  }

  /* ---------- งานติดตามผล ----------
   *
   * "ติดตาม: ชื่องาน" มอบให้ตัวเอง อยู่โปรเจกต์และคอลัมน์เดียวกับงานต้นทาง
   * รายละเอียดมีลิงก์กลับไปที่งานเดิม เปิดงานติดตามแล้วกดกลับไปดูบริบทได้ทันที */
  function refLabel(s) { return String(s || '').replace(/[\[\]\n]/g, ' ').slice(0, 180); }

  function createFollowUp(srcId, name, dueOn) {
    var src = task(srcId);
    if (!src) return null;
    if (!canCreateTask(null) || !canSeeTask(srcId)) return denied('create');
    snapshot('สร้างงานติดตามผล');
    var t = createTaskRaw({
      name: name || (L('ติดตาม:') + ' ' + src.name),
      assigneeId: db.currentUserId,
      dueOn: dueOn || null,
      notes: L('ติดตามผลจาก') + ' @[' + refLabel(src.name) + '](' + src.id + ')'
    }, null, null);
    /* Sprint 1B — ตามไปอยู่เฉพาะโปรเจกต์ที่เราสร้างงานได้
     * คนที่แสดงความเห็นได้อย่างเดียวยังสร้างงานติดตามผลของตัวเองได้ แต่งานจะอยู่ในงานของฉัน (ส่วนตัว)
     * ไม่ไปโผล่ในโปรเจกต์ที่เขาไม่มีสิทธิ์เพิ่มงาน */
    db.memberships.filter(function (m) { return m.taskId === srcId && canCreateTask(m.projectId); })
      .forEach(function (m) {
        db.memberships.push({ id: uid('m'), taskId: t.id, projectId: m.projectId, sectionId: m.sectionId,
          position: nextPosition(m.projectId, m.sectionId) });
        notifyNewTask(t, m.projectId);
      });
    log(srcId, 'สร้างงานติดตามผล “{t}”', { t: t.name });
    commit();
    return t;
  }

  /* ---------- งานย่อย ---------- */

  /** แปลงงานเป็นงานย่อยของอีกงาน — ออกจากโปรเจกต์เดิม ไปอยู่ใต้งานแม่แทน */
  function setParent(taskId, parentId) {
    var t = task(taskId), p = task(parentId);
    if (!t || !p || taskId === parentId) return false;
    if (treeIds(taskId)[parentId]) return false;     // แม่เป็นลูกหลานของมันเองไม่ได้
    if (t.parentId === parentId) return false;
    if (!can('write', taskId) || !canCreateTask(null, parentId)) { denied('write'); return false; }   // Sprint 1B
    snapshot('แปลงเป็นงานย่อย');
    t.parentId = parentId;
    db.memberships = db.memberships.filter(function (m) { return m.taskId !== taskId; });
    log(taskId, 'แปลงเป็นงานย่อยของ “{t}”', { t: p.name });
    log(parentId, 'เพิ่มงานย่อย “{t}”', { t: t.name });
    commit();
    return true;
  }

  /** ย้ายงานย่อยออกมาเป็นงานหลัก วางในโปรเจกต์และคอลัมน์เดียวกับงานแม่ */
  function promoteSubtask(taskId) {
    var t = task(taskId);
    if (!t || !t.parentId) return false;
    var p = task(t.parentId);
    var root = p, d = 0;
    while (root && root.parentId && d++ < 20) root = task(root.parentId);
    /* Sprint 1B — ออกมาเป็นงานหลักในโปรเจกต์ของงานต้นทาง = สร้างงานในโปรเจกต์นั้น */
    var rootMs = root ? (index().memByTask[root.id] || []) : [];
    if (!can('write', taskId) || !rootMs.every(function (m) { return canCreateTask(m.projectId); })) {
      denied('create'); return false;
    }
    snapshot('ย้ายออกเป็นงานหลัก');
    t.parentId = null;
    if (root) copyMemberships(root.id, taskId);
    log(taskId, 'ย้ายออกจาก “{t}” เป็นงานหลัก', { t: p ? p.name : '?' });
    commit();
    return true;
  }

  /** ช่วงวันของงาน [เริ่ม, จบ] — มีวันเดียวก็ใช้วันนั้นทั้งสองฝั่ง */
  function spanOf(t) {
    var a = t.startOn || t.dueOn, b = t.dueOn || t.startOn;
    return a ? [a, b] : null;
  }

  /** งานย่อยที่วันหลุดออกนอกช่วงวันของงานแม่ */
  function subtasksOutside(parentId) {
    var p = task(parentId);
    var ps = p && spanOf(p);
    if (!ps) return [];
    return subtasks(parentId).filter(function (s) {
      var ss = spanOf(s);
      return ss && !s.completed && (ss[0] < ps[0] || ss[1] > ps[1]);
    });
  }

  /** ขยายวันของงานแม่ให้ครอบงานย่อยทุกชิ้น — ขยายอย่างเดียว ไม่หดช่วงที่ตั้งไว้ */
  function fitParentDates(parentId) {
    var p = task(parentId);
    if (!p || !mayWriteTask(parentId)) return false;
    var lo = null, hi = null;
    subtasks(parentId).forEach(function (s) {
      var ss = spanOf(s);
      if (!ss) return;
      if (!lo || ss[0] < lo) lo = ss[0];
      if (!hi || ss[1] > hi) hi = ss[1];
    });
    if (!lo) return false;
    var ps = spanOf(p);
    var start = ps ? (lo < ps[0] ? lo : ps[0]) : lo;
    var due = ps ? (hi > ps[1] ? hi : ps[1]) : hi;
    var patch = {};
    if (due !== p.dueOn) patch.dueOn = due;
    if ((start !== due || p.startOn) && start !== p.startOn) patch.startOn = start;
    if (!Object.keys(patch).length) return false;
    updateTask(parentId, patch);
    return true;
  }

  /** จัดลำดับงานย่อยใหม่ในงานหลักเดียวกัน — วางไว้ก่อน beforeId (ว่าง = ท้ายสุด); ย้อนกลับได้ */
  function reorderSubtask(id, beforeId) {
    var t = task(id);
    if (!t || !t.parentId || id === beforeId) return false;
    if (!can('write', t.id)) { denied('write'); return false; }
    var b = beforeId ? task(beforeId) : null;
    if (b && b.parentId !== t.parentId) return false;
    snapshot('จัดลำดับงานย่อย');
    db.tasks.splice(db.tasks.indexOf(t), 1);
    var at = b ? db.tasks.indexOf(b) : -1;
    if (at < 0) {
      var last = -1;
      db.tasks.forEach(function (x, i) { if (x.parentId === t.parentId) last = i; });
      at = last < 0 ? db.tasks.length : last + 1;
    }
    db.tasks.splice(at, 0, t);
    commit();
    return true;
  }

  function moveTask(taskId, projectId, toSectionId, beforeTaskId) {
    var m = db.memberships.filter(function (x) {
      return x.taskId === taskId && x.projectId === projectId;
    })[0];
    if (!m) return;
    if (!canArrangeIn(projectId)) { denied('write'); return; }   // Sprint 1B — ลากย้ายในโปรเจกต์ที่แก้ไม่ได้
    snapshot('ย้ายงาน');

    var list = tasksInSection(projectId, toSectionId)
      .filter(function (x) { return x.task.id !== taskId; });

    var idx = -1;
    if (beforeTaskId) list.forEach(function (x, i) { if (x.task.id === beforeTaskId) idx = i; });
    setSectionRaw(m, toSectionId, slotPos(list, idx));
    commit();
  }

  /** ย้ายคอลัมน์ของ membership หนึ่งอัน — ทางเดียวที่งานเปลี่ยนคอลัมน์ในโปรเจกต์ (ลาก ย้ายหลายงาน
   *  ลากลงกลุ่ม ตัวเลือกคอลัมน์ในแผงงาน และอัตโนมัติ) ไม่ snapshot/commit
   *  ลงประวัติและปลุกอัตโนมัติ "ย้ายเข้าคอลัมน์" เมื่อคอลัมน์เปลี่ยนจริง */
  function setSectionRaw(m, sectionId, position) {
    var moved = m.sectionId !== sectionId;
    var from = m.sectionId;
    if (moved) {
      var s = section(m.projectId, sectionId);
      /* Sprint 3 — บันทึกค่าเก่า→ใหม่ พร้อมชื่อโปรเจกต์ (งานอยู่ได้หลายโปรเจกต์ "ย้ายไป X" เฉย ๆ ไม่รู้ว่าโปรเจกต์ไหน) */
      var fromSec = from ? section(m.projectId, from) : null, secProj = project(m.projectId);
      if (s && fromSec && secProj) log(m.taskId, 'ย้ายจากเซกชัน {a} ไป {c} (โปรเจกต์ {p})', { a: fromSec.name, c: s.name, p: secProj.name });
      else if (s) log(m.taskId, 'ย้ายไปเซกชัน {c}', { c: s.name });
    }
    m.sectionId = sectionId;
    if (position != null) m.position = position;
    if (moved) autoFire('moved', m.taskId, { projectId: m.projectId, sec: sectionId, from: from });
    if (moved && from) autoFire('movedout', m.taskId, { projectId: m.projectId, sec: from, to: sectionId });   // QA-B
    return moved;
  }

  function addTaskToProject(taskId, projectId, sectionId) {
    var exists = db.memberships.filter(function (m) {
      return m.taskId === taskId && m.projectId === projectId;
    })[0];
    if (exists) return exists;
    /* Sprint 1B — เอางานเข้าโปรเจกต์ = สร้างงานในโปรเจกต์ปลายทาง และต้องแก้งานนั้นได้อยู่แล้ว
     * (เดิมแค่เห็นก็พอ ผู้ชมของโปรเจกต์ปิดจึงเอางานไปใส่โปรเจกต์ที่ทุกคนเห็นได้)
     * ยกเว้นตอนระบบอัตโนมัติทำ (กฎที่คนแก้โปรเจกต์ตั้งไว้ ไม่ใช่การกดของคนที่บังเอิญปลุกกฎ) */
    if (!autoCtx && (!canCreateTask(projectId) || !can('write', taskId))) return denied('create');
    snapshot('เพิ่มเข้าโปรเจกต์');
    var p = project(projectId);
    var sid = sectionId || (p.sections[0] && p.sections[0].id);
    var m = {
      id: uid('m'), taskId: taskId, projectId: projectId,
      sectionId: sid, position: nextPosition(projectId, sid)
    };
    db.memberships.push(m);
    log(taskId, 'เพิ่มเข้าโปรเจกต์ {p}', { p: p.name });
    notifyNewTask(task(taskId), projectId);
    commit();
    return m;
  }

  function removeTaskFromProject(taskId, projectId) {
    var all = db.memberships.filter(function (m) { return m.taskId === taskId; });
    if (all.length <= 1) return false;
    if (!mayWriteTask(taskId)) return false;            // M2 รอบสอง — NEEDS 'unhome' (write)
    snapshot('เอาออกจากโปรเจกต์');
    db.memberships = db.memberships.filter(function (m) {
      return !(m.taskId === taskId && m.projectId === projectId);
    });
    var rp = project(projectId);
    if (rp) log(taskId, 'เอาออกจากโปรเจกต์ {p}', { p: rp.name });
    commit();
    return true;
  }

  /* ---------- dependencies ---------- */

  function dependsOnDeep(fromId, targetId, seen) {
    seen = seen || {};
    if (seen[fromId]) return false;
    seen[fromId] = true;
    var t = task(fromId);
    if (!t) return false;
    for (var i = 0; i < t.dependsOn.length; i++) {
      if (t.dependsOn[i].id === targetId) return true;
      if (dependsOnDeep(t.dependsOn[i].id, targetId, seen)) return true;
    }
    return false;
  }

  function addDependency(taskId, blockerId, type) {
    if (taskId === blockerId) return false;
    var t = task(taskId);
    if (!t) return false;
    if (t.dependsOn.filter(function (d) { return d.id === blockerId; }).length) return false;
    // กันวนลูป: ตัวที่จะมาบล็อก ต้องไม่ขึ้นกับงานนี้ ไม่ว่าทางตรงหรือทางอ้อม
    if (!task(blockerId) || dependsOnDeep(blockerId, taskId)) return false;
    /* M2 รอบสอง — ต้องแก้งานนี้ได้ และต้องเห็นงานที่จะรอ (เดิมผูกกับงานในโปรเจกต์ปิดได้ ชื่อเลยโผล่ในประวัติ) */
    if (!mayWriteTask(taskId) || !gate(canSeeTask(blockerId), 'write')) return false;
    snapshot('เพิ่มลำดับก่อนหลัง');
    t.dependsOn.push({ id: blockerId, type: type || 'FS' });
    log(taskId, 'รอ “{t}” ให้เสร็จก่อน', { t: task(blockerId).name });
    commit();
    return true;
  }

  function setDependencyType(taskId, blockerId, type) {
    var t = task(taskId);
    if (!t) return;
    var dp = t.dependsOn.filter(function (d) { return d.id === blockerId; })[0];
    if (!dp || dp.type === type || !mayWriteTask(taskId)) return;
    snapshot('เปลี่ยนชนิดลำดับก่อนหลัง');
    dp.type = type;
    log(taskId, 'เปลี่ยนชนิดการรอ “{t}” เป็น {y}', { t: task(blockerId) ? task(blockerId).name : '', y: type });
    commit();
  }

  /* ขัดกันไหม: งานที่รอเริ่ม/จบก่อนที่ตัวบล็อกยอมให้ (เทียบวันที่ ไม่เลื่อนอะไร) */
  function depConflict(taskId, blockerId, type) {
    var t = task(taskId), b = task(blockerId);
    if (!t || !b || b.completed) return false;
    var bs = b.startOn || b.dueOn, be = b.dueOn || b.startOn;
    var ts = t.startOn || t.dueOn, te = t.dueOn || t.startOn;
    type = type || 'FS';
    if (type === 'FS') return !!(be && ts && ts < be);
    if (type === 'SS') return !!(bs && ts && ts < bs);
    if (type === 'FF') return !!(be && te && te < be);
    return !!(bs && te && te < bs);
  }

  function removeDependency(taskId, blockerId) {
    var t = task(taskId);
    if (!t || !mayWriteTask(taskId)) return;
    snapshot('ลบลำดับก่อนหลัง');
    var rb = task(blockerId);
    t.dependsOn = t.dependsOn.filter(function (d) { return d.id !== blockerId; });
    log(taskId, 'เลิกรอ “{t}”', { t: rb ? rb.name : '' });
    commit();
  }

  /* ---------- followers / likes / attachments / comments ---------- */

  function toggleFollower(taskId, userId) {
    var t = task(taskId);
    if (!t) return;
    var i = t.followers.indexOf(userId);
    /* M2 รอบสอง — ผู้ร่วมงานอยู่ระดับแสดงความเห็นได้ (NEEDS collab-* / toggle-follow)
     * เลิกติดตามตัวเองทำได้เสมอ (บัญชียังใช้งานได้) — ผู้ชมที่ถูกเพิ่มเป็นผู้ติดตามต้องออกเองได้ */
    var selfLeave = i >= 0 && userId === db.currentUserId && isActive();
    if (!selfLeave && !mayCommentTask(taskId)) return;
    if (i < 0 && !user(userId)) return;
    snapshot('เปลี่ยนผู้ติดตาม');
    if (i >= 0) t.followers.splice(i, 1);
    else {
      t.followers.push(userId);
      autoFire('follower', taskId, { user: userId });
    }
    commit();
  }

  function toggleLike(taskId) {
    var t = task(taskId);
    if (!t || !mayCommentTask(taskId)) return;          // M2 รอบสอง — NEEDS toggle-like (comment)
    var i = t.likes.indexOf(db.currentUserId);
    if (i >= 0) t.likes.splice(i, 1);
    else {
      t.likes.push(db.currentUserId);
      /* Sprint 2B — เก็บเป็นคีย์ เดิมเป็นประโยคไทยสำเร็จรูป คนใช้ภาษาอังกฤษเห็น "Somchai ถูกใจงานนี้" */
      notify(taskId, (me() ? me().name : 'มีคน') + ' ถูกใจงานนี้', db.currentUserId, null, 'activity',
        null, 'ถูกใจงานนี้', null, me());
    }
    commit();
  }

  /** คืนรหัสไฟล์แนบใหม่ (null = แนบไม่ได้) — ความเห็นที่มีไฟล์ใช้รหัสนี้ชี้กลับมา (story.attIds) */
  var attQuiet = 0;        // แนบผ่านความเห็น: ลงประวัติ "แนบ …" แต่ไม่แจ้งผู้ติดตามซ้ำ (ความเห็นแจ้งไปแล้วหนึ่งครั้ง)
  function addAttachment(taskId, name, url, meta) {
    var t = task(taskId);
    if (!t || !name) return null;
    /* M2 รอบสอง — แนบไฟล์ที่ตัวงาน = แก้งานได้ (NEEDS add-attachment) · แนบในความเห็นและส่งฟอร์มผ่าน internalDepth */
    if (!mayWriteTask(taskId)) return null;
    snapshot('แนบไฟล์');
    /* เก็บคนแนบและเวลาไว้ด้วย หน้ารวมไฟล์ต้องตอบได้ว่าใครเอามาลงเมื่อไหร่
     * ไฟล์เก่าที่ไม่มีสองค่านี้ยังแสดงได้ แค่ไม่มีบรรทัดที่มา
     * ส่วน size กับ mime มีเฉพาะไฟล์ที่เลือกมาจากเครื่อง ลิงก์เปล่าไม่มี */
    var a = withRemote({
      id: uid('a'), name: name, url: url || '',
      size: (meta && meta.size) || null,
      mime: (meta && meta.mime) || null,
      addedBy: db.currentUserId, addedAt: new Date().toISOString()
    }, meta);
    t.attachments.push(a);
    log(taskId, 'แนบ “{f}”', { f: name }, attQuiet ? (t.followers || []).slice() : null);
    autoFire('attachment', taskId, { name: name });
    commit();
    return a.id;
  }

  function removeAttachment(taskId, attId) {
    var t = task(taskId);
    if (!t || !mayWriteTask(taskId)) return;            // M2 รอบสอง — NEEDS remove-attachment (write:task)
    snapshot('ลบไฟล์แนบ');
    t.attachments = t.attachments.filter(function (a) { return a.id !== attId; });
    if (t.coverId === attId) t.coverId = null;
    commit();
  }

  /* ---------- อีโมจิตอบรับความเห็น ----------
   *
   * ตอบรับสั้น ๆ ว่าอ่านแล้วหรือเห็นด้วย โดยไม่ต้องพิมพ์ตอบ
   * ในกลุ่มยี่สิบคน ถ้าทุกคนพิมพ์ "รับทราบ" เธรดจะยาวจนหาเนื้อหาจริงไม่เจอ
   * เก็บเป็น { อีโมจิ: [รหัสผู้ใช้] } นับจำนวนได้และรู้ด้วยว่าใครกดบ้าง
   */
  var REACTIONS = ['👍', '✅', '🎉', '❤️', '👀', '🙏'];

  function toggleReaction(storyId, emoji) {
    var s = null;
    for (var i = 0; i < db.stories.length; i++) {
      if (db.stories[i].id === storyId) { s = db.stories[i]; break; }
    }
    if (!s || REACTIONS.indexOf(emoji) < 0) return false;
    if (!mayCommentTask(s.taskId)) return false;        // M2 รอบสอง — NEEDS react (comment)
    s.reactions = s.reactions || {};
    var who = (s.reactions[emoji] || []).slice();
    var j = who.indexOf(db.currentUserId);
    if (j >= 0) who.splice(j, 1); else who.push(db.currentUserId);
    if (who.length) s.reactions[emoji] = who; else delete s.reactions[emoji];
    commit();
    return j < 0;
  }

  function story(id) {
    for (var i = 0; i < db.stories.length; i++) {
      if (db.stories[i].id === id) return db.stories[i];
    }
    return null;
  }

  function repliesOf(storyId) {
    return db.stories.filter(function (s) {
      return s.type === 'comment' && s.parentId === storyId;
    }).sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; });
  }

  /**
   * @param parentId ตอบกลับความเห็นไหน — ตอบได้ชั้นเดียวแบบ Asana
   *                 ถ้าส่งรหัสของคำตอบมา จะเกาะไปที่ความเห็นแม่ของมันแทน
   */
  /* @param attIds  (ไม่บังคับ) รหัสไฟล์แนบของงานนี้ที่แนบมากับความเห็น — แสดงใต้ข้อความ (render.js commentHtml)
   *                 รหัสที่ไม่ใช่ไฟล์ของงานนี้ถูกตัดทิ้ง · มีไฟล์แล้วข้อความว่างได้ (แนบไฟล์อย่างเดียวแบบ Asana)
   *                 ความเห็นที่มีไฟล์ต้องแสดงความเห็นในงานนี้ได้ (can('comment', งาน)) — ไม่ต้องแก้งานได้
   *                 (แบบ Asana: คนที่แสดงความเห็นได้แนบไฟล์ในความเห็นได้ ส่วนปุ่ม "+ เพิ่ม" ในไฟล์แนบยังต้องแก้งานได้) */
  function addComment(taskId, text, parentId, attIds) {
    var t = task(taskId);
    if (!t) return null;
    var aset = {};
    (t.attachments || []).forEach(function (a) { aset[a.id] = true; });
    var ids = [];
    (Array.isArray(attIds) ? attIds : []).forEach(function (x) {
      if (typeof x === 'string' && aset[x] && ids.indexOf(x) < 0) ids.push(x);
    });
    var clean = String(text || '').trim();
    if (!clean && !ids.length) return null;
    /* M2 รอบสอง — เดิมตรวจเฉพาะความเห็นที่มีไฟล์ ความเห็นข้อความล้วนผู้ชมเรียกจากคอนโซลได้ */
    if (!autoCtx && !internalDepth && !can('comment', taskId)) return denied('comment');
    var parent = parentId ? story(parentId) : null;
    if (parent && parent.parentId) parent = story(parent.parentId);
    if (parent && (parent.type !== 'comment' || parent.taskId !== taskId)) parent = null;

    snapshot('เพิ่มความเห็น');          // 3a — ย้อนกลับได้ (รวมสิ่งที่อัตโนมัติทำตามความเห็นนี้)
    var s = {
      id: uid('st'), taskId: taskId, actorId: db.currentUserId,
      type: 'comment', text: clean, createdAt: new Date().toISOString(),
      parentId: parent ? parent.id : null, editedAt: null, pinned: false, deleted: false
    };
    if (ids.length) s.attIds = ids;
    db.stories.push(s);
    var mentioned = parseMentions(clean);
    mentioned.forEach(function (u) {
      if (t.followers.indexOf(u) < 0) t.followers.push(u);
    });
    var actor = me();
    /* คนที่ถูกพูดถึงกับคนที่แค่ติดตาม ต้องแยกชนิดกัน
     * เพราะคนปิด "ความเห็นใหม่" ทิ้งได้ แต่ไม่มีใครอยากพลาดตอนถูกเรียกชื่อ */
    /* Sprint 2B — ทุกการแจ้งเตือนของความเห็นจำรหัสความเห็นไว้ (story)
     * กล่องแจ้งเตือนจะโชว์เนื้อความสองบรรทัดแรก และกดแล้วพาไปที่ความเห็นนั้นพร้อมไฮไลต์ */
    var sx = { story: s.id };
    if (mentioned.length) {
      notifyOnly(taskId, mentioned, 'พูดถึงคุณในความเห็น', 'mention', null, false, sx);
    }
    if (parent) {
      /* คำตอบในเธรดแจ้งเฉพาะคนที่อยู่ในบทสนทนานั้น ไม่กระจายไปหาผู้ติดตามทั้งงาน
       * งานที่มีคนติดตามยี่สิบคน ถ้าทุกคำตอบสั้น ๆ เด้งหาทุกคน กล่องแจ้งเตือนจะไม่มีใครอ่าน */
      var inThread = [parent.actorId];
      repliesOf(parent.id).forEach(function (r) {
        if (inThread.indexOf(r.actorId) < 0) inThread.push(r.actorId);
      });
      notifyOnly(taskId, inThread.filter(function (u) { return mentioned.indexOf(u) < 0; }),
        'ตอบกลับความเห็นในงาน “{t}”', 'comment', { t: t.name }, false, sx);
    } else {
      /* Sprint 2B — คีย์ใหม่มีชื่องาน เดิม "แสดงความเห็น" อย่างเดียว ภาษาอังกฤษจึงค้างเป็น "commented on" */
      /* แนบไฟล์อย่างเดียว (ไม่มีข้อความ) — บอกชื่อไฟล์แทน ไม่งั้นกล่องแจ้งเตือนขึ้นความเห็นว่าง ๆ */
      var nk = clean ? 'แสดงความเห็นในงาน “{t}”' : 'แนบไฟล์ {f} ในงาน “{t}”';
      var np = { t: t.name };
      if (!clean) {
        np.f = ids.map(function (x) {
          var a = (t.attachments || []).filter(function (y) { return y.id === x; })[0];
          return a ? a.name : '';
        }).filter(Boolean).join(', ');
      }
      notify(taskId, (actor ? actor.name : 'มีคน') + ' ' + fill(nk, np),
        db.currentUserId, [], 'comment', mentioned, nk, np, actor, sx);
    }
    logConnected(taskId, '', clean);
    if (autoCtx) { s.auto = 1; if (autoCtx.a && autoCtx.a.name) s.rule = String(autoCtx.a.name).slice(0, 60); }           // 3a — ความเห็นที่อัตโนมัติเขียน
    autoFire('comment', taskId, { story: s.id });
    commit();
    return s;
  }

  /**
   * ความเห็นพร้อมไฟล์แนบ (แนบในช่องความเห็นแบบ Asana) — จุดย้อนกลับเดียว: ย้อนกลับแล้วทั้งไฟล์และความเห็นหายพร้อมกัน
   * @param files [{ name, url (data URL หรือลิงก์), size, mime }] — แต่ละไฟล์กลายเป็นไฟล์แนบของงาน (เห็นในส่วนไฟล์แนบ/แท็บไฟล์ด้วย)
   * สิทธิ์: แสดงความเห็นในงานนี้ได้ก็พอ (ไม่ต้องแก้งานได้) — ตรวจที่นี่ก่อนแนบอะไรเลย ปฏิเสธแล้วไม่มีไฟล์ค้าง
   */
  var CMT_FILES_MAX = 10;        // ไฟล์ต่อความเห็น (หน้าจอใช้ค่าเดียวกัน)
  /** ไฟล์ที่รับได้ในความเห็น — กติกาเดียวกับ cleanFile: ไฟล์บนไดรฟ์ (driveItemId) เก็บแค่ข้อมูลอ้างอิง
   *  ไฟล์ฝัง (data:) ไม่เกิน 2 MB (base64 ≈ ×1.37) — กันไฟล์ใหญ่หลุดเข้าไฟล์กลางของทีมจนเกินเพดานเอกสาร */
  function cmtFileOk(f) {
    if (!f || !f.name) return false;
    if (f.driveItemId) return true;
    var url = String(f.url || '');
    return /^data:/.test(url) && url.length <= FILE_BYTES * 1.4;
  }
  function addCommentWithFiles(taskId, text, parentId, files) {
    var given = (Array.isArray(files) ? files : []).filter(function (f) { return f && f.name; });
    var list = given.filter(cmtFileOk).slice(0, CMT_FILES_MAX);
    if (given.length && !list.length && !String(text || '').trim()) return null;      // ไฟล์ใช้ไม่ได้ทั้งหมด และไม่มีข้อความ
    if (!list.length) return addComment(taskId, text, parentId);
    var t = task(taskId);
    if (!t) return null;
    if (!autoCtx && !can('comment', taskId)) return denied('comment');
    var s = null;
    batch('เพิ่มความเห็น', null, function () {
      internalDepth++;
      try {
        var ids;
        attQuiet++;
        try {
          ids = list.map(function (f) {
            /* ส่งข้อมูลไฟล์ทั้งก้อน — ไฟล์ที่อัปขึ้นไดรฟ์แล้ว (โหมดทีม) withRemote เก็บ driveId/driveItemId/webUrl ไว้ */
            return addAttachment(taskId, String(f.name).slice(0, 200), f.url || f.webUrl || '', {
              size: f.size || null, mime: f.mime || null,
              driveId: f.driveId, driveItemId: f.driveItemId, webUrl: f.webUrl, url: f.url, linked: f.linked
            });
          }).filter(Boolean);
        } finally { attQuiet--; }
        s = addComment(taskId, text, parentId, ids);
      } finally { internalDepth--; }
    });
    return s;
  }

  /** แก้ความเห็นของตัวเองเท่านั้น — ข้อความของคนอื่นไม่ควรมีใครเปลี่ยนคำพูดแทนได้ */
  function editComment(storyId, text) {
    var s = story(storyId);
    if (!s || s.type !== 'comment' || s.deleted) return false;
    if (s.actorId !== db.currentUserId) return false;
    if (!mayCommentTask(s.taskId)) return false;       // M2 รอบสอง — NEEDS comment-save (comment)
    var clean = (text || '').trim();
    if (!clean || clean === s.text) return false;
    snapshot('แก้ไขความเห็น');
    var before = s.text;
    var wasMentioned = parseMentions(before);
    s.text = clean;
    s.editedAt = new Date().toISOString();
    var fresh = parseMentions(clean).filter(function (u) { return wasMentioned.indexOf(u) < 0; });
    var t = task(s.taskId);
    if (t) {
      fresh.forEach(function (u) { if (t.followers.indexOf(u) < 0) t.followers.push(u); });
      if (fresh.length) notifyOnly(s.taskId, fresh, 'พูดถึงคุณในความเห็น', 'mention', null, false, { story: s.id });
      logConnected(s.taskId, before, clean);
    }
    commit();
    return true;
  }

  /**
   * ลบความเห็นของตัวเอง
   *
   * ถ้ามีคนตอบอยู่ใต้มันแล้ว เก็บตัวความเห็นไว้เป็นป้าย "ความเห็นนี้ถูกลบแล้ว"
   * ไม่งั้นคำตอบทั้งเธรดจะลอยอยู่โดยไม่รู้ว่าตอบเรื่องอะไร
   * พอคำตอบสุดท้ายถูกลบ ป้ายนั้นก็หายตามไปเอง
   */
  function deleteComment(storyId) {
    var s = story(storyId);
    if (!s || s.type !== 'comment' || s.deleted) return false;
    if (s.actorId !== db.currentUserId) return false;
    if (!mayCommentTask(s.taskId)) return false;       // M2 รอบสอง — NEEDS comment-delete (comment)
    snapshot('ลบความเห็น');
    /* Sprint 1B — ความเห็นที่ลบไปพักในถังขยะ 30 วันเหมือนงานและโปรเจกต์
     * เดิมมีแค่ปุ่มย้อนกลับไม่กี่วินาที พ้นจากนั้นข้อความ (ซึ่งมักเป็นข้อตกลงหรือตัวเลข) หายถาวร
     * เก็บสำเนาก่อนแก้ไว้ทั้งก้อน รวมป้าย "ถูกลบแล้ว" ของความเห็นแม่ที่จะหายตามไปด้วย */
    var tk = task(s.taskId);
    var home = tk ? (index().memByTask[rootOf(tk).id] || [])[0] : null;
    var tparent = s.parentId ? story(s.parentId) : null;
    var dropsParent = !!(tparent && tparent.deleted && !repliesOf(s.id).length &&
      repliesOf(tparent.id).length === 1);
    /* ไฟล์ที่แนบมากับความเห็นนี้และคนลบเป็นคนแนบเอง เอาออกพร้อมกัน (จุดย้อนกลับเดียว)
     * ไม่งั้นคนที่แสดงความเห็นได้ (แก้งานไม่ได้) แนบไฟล์แล้วลบความเห็น ไฟล์ค้างอยู่ในงานโดยไม่มีใครในระดับเดียวกันเอาออกได้
     * เก็บไฟล์ไว้ในถังขยะกับความเห็น — กู้คืนความเห็นแล้วไฟล์กลับมาด้วย · ไฟล์ของคนอื่นไม่แตะ */
    var gone = [];
    if (tk && s.attIds && s.attIds.length) {
      gone = (tk.attachments || []).filter(function (a) { return s.attIds.indexOf(a.id) >= 0 && a.addedBy === db.currentUserId; });
      if (gone.length) {
        tk.attachments = tk.attachments.filter(function (a) { return gone.indexOf(a) < 0; });
        if (gone.some(function (a) { return a.id === tk.coverId; })) tk.coverId = null;
      }
    }
    var snip = plainText(s.text).replace(/\s+/g, ' ').slice(0, 80) ||
      ('📎 ' + gone.map(function (a) { return a.name; }).join(', ')).slice(0, 80);
    trashPush('comment', snip, home ? home.projectId : null, {
      taskId: s.taskId, story: clone(s), parent: dropsParent ? clone(tparent) : null,
      atts: gone.length ? clone(gone) : null
    });
    /* ลงประวัติของงานโดยไม่เด้งแจ้งผู้ติดตาม (ไม่ใช่ข่าวที่ทุกคนต้องรู้) และลงบันทึกการทำงานของผู้ดูแล
     * บันทึกการทำงานไม่เก็บเนื้อความ — คนลบอาจลบเพราะพิมพ์ข้อมูลลับ ของในถังหมดอายุใน 30 วัน
     * แต่บันทึกการทำงานอยู่นานกว่านั้น ถ้าเก็บเนื้อความไว้ก็เท่ากับลบไม่ออก */
    log(s.taskId, 'ลบความเห็นหนึ่งรายการ', null, tk ? (tk.followers || []).slice() : null);
    audit('comment.delete', tk ? tk.name : s.taskId, 'ลบความเห็นในงานนี้ (กู้คืนได้จากถังขยะ)');
    if (repliesOf(s.id).length) {
      s.deleted = true;
      s.text = '';
      s.pinned = false;
      delete s.reactions;
    } else {
      db.stories = db.stories.filter(function (x) { return x !== s; });
      var p = s.parentId ? story(s.parentId) : null;
      if (p && p.deleted && !repliesOf(p.id).length) {
        db.stories = db.stories.filter(function (x) { return x !== p; });
      }
    }
    commit();
    return true;
  }

  /** ปักหมุดความเห็นที่เป็นข้อสรุปไว้บนสุด คนที่มาทีหลังไม่ต้องไล่อ่านทั้งเธรด */
  function togglePinComment(storyId) {
    var s = story(storyId);
    if (!s || s.type !== 'comment' || s.deleted || s.parentId) return null;
    if (!mayCommentTask(s.taskId)) return null;        // M2 รอบสอง — NEEDS comment-pin (comment) เดิมไม่มีด่านเลย
    snapshot(s.pinned ? 'เลิกปักหมุดความเห็น' : 'ปักหมุดความเห็น');
    s.pinned = !s.pinned;
    commit();
    return s.pinned;
  }

  function setFieldValue(taskId, fieldId, value) {
    var def = fieldDef(fieldId);
    if (def && (def.type === 'id' || def.type === 'formula')) return;   // รหัสงานออกเลขเอง สูตรคำนวณเอง แก้ด้วยมือไม่ได้
    if (!mayWriteTask(taskId)) return;                   // M2 รอบสอง — NEEDS edit-field/edit-cell (write:task)
    var fv = db.fieldValues.filter(function (v) { return v.taskId === taskId && v.fieldId === fieldId; })[0];
    var empty = (value === null || value === '' ||
                 (value && value.length === 0 && typeof value !== 'number'));
    if (JSON.stringify(fv ? fv.value : null) === JSON.stringify(empty ? null : value)) return;
    /* 3a — ค่าฟิลด์ย้อนกลับได้แล้ว (เดิมไม่มีจุดย้อนกลับ) และอัตโนมัติที่ตามมาอยู่ในจุดเดียวกัน */
    snapshot('แก้ค่าฟิลด์');
    setFieldRaw(taskId, fieldId, value);
    commit();
  }

  /* ---------- bulk ---------- */

  function bulkUpdate(ids, patch) {
    ids = writableIds(ids);                                // M2 รอบสอง — ทุกงานต้องแก้ได้ (แจ้งครั้งเดียว)
    if (!ids.length) return;
    snapshot('แก้ {n} งานพร้อมกัน', { n: ids.length });
    ids.forEach(function (id) { updateTask(id, clone(patch), { quiet: true }); });
    commit();
  }

  /* ---------- notification mutations ---------- */

  function markRead(id) {
    var n = notification(id);
    if (n && !n.read) { n.read = true; commit(); }
  }
  /** @returns จำนวนรายการที่เพิ่งทำเป็นอ่านแล้ว
   *  Sprint 2B — ไม่ถามก่อน แต่ย้อนกลับได้ (snapshot) กดพลาดแล้วไม่เสียรายการที่ยังไม่ได้อ่าน
   *  รายการที่เลื่อนเตือนไว้ไม่แตะ กลับมาตามเวลาแล้วต้องยังเป็นรายการใหม่ */
  function markAllRead(userId) {
    if (userId !== db.currentUserId) return 0;          // M2 รอบสอง — การแจ้งเตือนของคนอื่นไม่ใช่ของเรา (เดิมส่ง id คนอื่นมาได้)
    var list = db.notifications.filter(function (n) {
      return n.userId === userId && !n.read && !isSnoozed(n);
    });
    if (!list.length) return 0;
    snapshot('อ่านทั้งหมด');
    list.forEach(function (n) { n.read = true; });
    commit();
    return list.length;
  }
  function archiveNotification(id) {
    var n = notification(id);
    if (n) { n.archived = true; n.read = true; commit(); }
  }
  /** @param ids  เก็บเฉพาะรายการเหล่านี้ (ที่ผ่านตัวกรองอยู่) ไม่ส่ง = ทั้งหมด */
  function archiveAll(userId, ids) {
    if (userId !== db.currentUserId) return;            // M2 รอบสอง — เหมือน markAllRead
    var only = null;
    if (ids) { only = {}; ids.forEach(function (x) { only[x] = true; }); }
    snapshot('เก็บการแจ้งเตือนทั้งหมด');
    db.notifications.forEach(function (n) {
      if (n.userId === userId && (!only || only[n.id])) { n.archived = true; n.read = true; }
    });
    commit();
  }

  /* ---------- พอร์ตโฟลิโอ ----------
   *
   * กล่องรวมโปรเจกต์ไว้ดูภาพรวมทีเดียว เช่น "สินค้าใหม่ปี 2027" หรือ "งานฝ่ายการตลาด"
   * ไม่ใช่ชั้นสิทธิ์ใหม่ เป็นแค่มุมมองรวม
   *
   * สิทธิ์ยังยึดตามโปรเจกต์เหมือนเดิม พอร์ตโฟลิโอที่มีโปรเจกต์ปิดอยู่ข้างใน
   * คนที่ไม่ได้เป็นสมาชิกโปรเจกต์นั้นจะไม่เห็นทั้งแถวและไม่ถูกนับในตัวเลขสรุป
   * ถ้าไม่กันตรงนี้ พอร์ตโฟลิโอจะกลายเป็นช่องทางอ้อมไปดูว่ามีโปรเจกต์ลับอะไรอยู่บ้าง
   */
  function portfolios() { return db.portfolios || []; }

  function portfolio(id) {
    return (db.portfolios || []).filter(function (f) { return f.id === id; })[0] || null;
  }

  /** โปรเจกต์ในพอร์ตโฟลิโอที่คนปัจจุบันมีสิทธิ์เห็น เรียงตามลำดับที่จัดไว้ */
  function portfolioProjects(portfolioId) {
    var f = portfolio(portfolioId);
    if (!f) return [];
    return f.projectIds
      .map(function (pid) { return project(pid); })
      .filter(function (p) { return p && projectAccess(p.id); });
  }

  /** จำนวนโปรเจกต์ที่ถูกซ่อนเพราะไม่มีสิทธิ์ ไว้บอกตรง ๆ ว่ายังมีของที่มองไม่เห็น */
  function portfolioHidden(portfolioId) {
    var f = portfolio(portfolioId);
    if (!f) return 0;
    return f.projectIds.filter(function (pid) {
      var p = project(pid);
      return p && !projectAccess(pid);
    }).length;
  }

  function createPortfolio(attrs) {
    attrs = attrs || {};
    if (!gate(can('structure'), 'structure')) return null;     // M2 รอบสอง — NEEDS new-portfolio (structure)
    attrs.projectIds = (Array.isArray(attrs.projectIds) ? attrs.projectIds : []).filter(function (pid) { return !!projectAccess(pid); });
    snapshot('สร้างพอร์ตโฟลิโอ');
    var f = {
      id: uid('pf'),
      name: attrs.name || 'พอร์ตโฟลิโอใหม่',
      icon: attrs.icon || '🗂',
      color: attrs.color || PALETTE[(db.portfolios || []).length % PALETTE.length],
      description: attrs.description || '',
      owner: db.currentUserId,
      projectIds: attrs.projectIds || [],
      status: null,
      statusLog: [],
      createdBy: db.currentUserId,
      createdAt: today()
    };
    db.portfolios = db.portfolios || [];
    normalizePortfolio(f);                    // 4a — ฟิลด์ มุมมอง ประกาศ พอร์ตโฟลิโอย่อย
    db.portfolios.push(f);
    audit('portfolio.create', f.name);
    commit();
    return f;
  }

  /** UX#12 — "ขอรายงานสถานะ": แจ้งเจ้าของโปรเจกต์ในพอร์ตที่ยังไม่รายงานใน 7 วัน คืนจำนวนคนที่ได้รับแจ้ง
   *  (แค่ส่งแจ้งเตือน ไม่แตะการคำนวณสรุปของพอร์ต) */
  function pfRequestStatus(pfId) {
    if (!maySelf()) return 0;
    var me = user(db.currentUserId), cutoff = addDays(today(), -7), sent = {};
    portfolioProjects(pfId).forEach(function (p) {
      if (!p || !p.owner || p.owner === db.currentUserId) return;
      var lg = p.statusLog || [], last = lg[lg.length - 1], at = last && dayOf(last.at || last.createdAt);
      if (p.status && at && at >= cutoff) return;
      var n = pushNotif({ userId: p.owner, actorId: db.currentUserId, actorName: me ? me.name : null, projectId: p.id,
        route: 'p-overview', kind: 'status',        // หน้ากล่องแจ้งเตือนใส่ชื่อคนส่งให้เอง และรู้จักปลายทางเป็นข้อความเท่านั้น
        key: 'ขอรายงานสถานะโปรเจกต์ {p}', params: { p: p.name }, dedupe: 'stq:' + p.id + ':' + today() });
      if (n) sent[p.owner] = 1;
    });
    var k = Object.keys(sent).length;
    if (k) commit();
    return k;
  }

  function updatePortfolio(id, patch) {
    var f = portfolio(id);
    if (!f || !gate(can('structure'), 'structure')) return null;      // ล้างสถานะ = สิทธิ์เดียวกับตั้งสถานะ
    if (Object.keys(patch).some(function (k) { return k !== 'status'; }) && !pfCan()) return null;
    snapshot('แก้พอร์ตโฟลิโอ');
    Object.keys(patch).forEach(function (k) { f[k] = patch[k]; });
    commit();
    return f;
  }

  function deletePortfolio(id) {
    var f = portfolio(id);
    if (!f || !pfCan()) return false;
    snapshot('ลบพอร์ตโฟลิโอ');
    db.portfolios = db.portfolios.filter(function (x) { return x.id !== id; });
    /* 4a — ถอดออกจากพอร์ตโฟลิโอแม่ ทีมที่ปักหมุดไว้ และเป้าหมายที่ผูกไว้ด้วย */
    db.portfolios.forEach(function (x) { x.portfolioIds = (x.portfolioIds || []).filter(function (c) { return c !== id; }); });
    (db.teams || []).forEach(function (tm) { tm.pins = (tm.pins || []).filter(function (c) { return c !== id; }); });
    /* ลบกล่องไม่ได้ลบของข้างใน โปรเจกต์ทุกอันยังอยู่ครบ
     * ถ้าลบตามไปด้วยจะเป็นการทำลายงานจริงเพราะแค่จัดกลุ่มผิด */
    audit('portfolio.delete', f.name, 'มีโปรเจกต์อยู่ {n} โปรเจกต์ ซึ่งยังอยู่ครบ', { n: f.projectIds.length });
    commit();
    return true;
  }

  function addToPortfolio(portfolioId, projectId) {
    var f = portfolio(portfolioId);
    var p = project(projectId);
    if (!f || !p || !pfCan()) return false;
    if (f.projectIds.indexOf(projectId) >= 0) return false;
    snapshot('เพิ่มโปรเจกต์เข้าพอร์ตโฟลิโอ');
    f.projectIds.push(projectId);
    audit('portfolio.add', f.name, p.name);
    commit();
    return true;
  }

  function removeFromPortfolio(portfolioId, projectId) {
    var f = portfolio(portfolioId);
    if (!f || !pfCan()) return false;
    var p = project(projectId);
    snapshot('ถอดออกจากพอร์ตโฟลิโอ');
    f.projectIds = f.projectIds.filter(function (x) { return x !== projectId; });
    audit('portfolio.remove', f.name, p ? p.name : projectId);
    commit();
    return true;
  }

  /** พอร์ตโฟลิโอที่โปรเจกต์นี้อยู่ */
  function portfoliosOfProject(projectId) {
    return (db.portfolios || []).filter(function (f) {
      return f.projectIds.indexOf(projectId) >= 0;
    });
  }

  /** ช่วงวันของโปรเจกต์ = วันแรกสุดถึงวันท้ายสุดของงานในนั้น ใช้วาดไทม์ไลน์รวม */
  function projectDates(projectId) {
    var min = null, max = null;
    tasksInProject(projectId).forEach(function (x) {
      var t = x.task;
      var a = t.startOn || t.dueOn;
      var b = t.dueOn || t.startOn;
      if (!a) return;
      if (!min || a < min) min = a;
      if (!max || b > max) max = b;
    });
    var p = project(projectId);
    if (p && p.dueOn && (!max || p.dueOn > max)) max = p.dueOn;
    return min ? { from: min, to: max || min } : null;
  }

  /** ตัวเลขรวมของทั้งพอร์ตโฟลิโอ นับเฉพาะโปรเจกต์ที่คนดูมีสิทธิ์เห็น */
  function portfolioStats(portfolioId) {
    /* 4a — นับรวมโปรเจกต์ในพอร์ตโฟลิโอย่อยทุกชั้นด้วย (ไม่นับซ้ำ) */
    var list = allProjectsUnder(portfolioId);
    var s = {
      projects: list.length, hidden: hiddenUnder(portfolioId), children: (portfolio(portfolioId) || {}).portfolioIds ? portfolio(portfolioId).portfolioIds.length : 0,
      total: 0, done: 0, overdue: 0, dueWeek: 0,
      byStatus: {}, noStatus: 0, percent: 0, atRisk: 0
    };
    list.forEach(function (p) {
      var st = projectStats(p.id);
      s.total += st.total;
      s.done += st.done;
      s.overdue += st.overdue;
      s.dueWeek += st.dueWeek;
      var key = p.status ? p.status.state : null;
      if (key) s.byStatus[key] = (s.byStatus[key] || 0) + 1;
      else s.noStatus++;
      if (needsWatch(p, st)) s.atRisk++;          // Sprint 1C — นิยามเดียวกับรายการ "ต้องจับตา"
    });
    s.percent = s.total ? Math.round(s.done * 100 / s.total) : 0;
    return s;
  }

  /* Sprint 1C — "ต้องจับตา" มีนิยามเดียวทั้งแอป: สถานะเสี่ยง/ไม่ตามแผน หรือมีงานเลยกำหนด
   * เดิมตัวเลขบนแถบสรุปนับแค่สถานะ แต่รายการในแท็บสรุปผลนับงานเลยกำหนดด้วย
   * ผู้บริหารเห็น "ต้องจับตา 2" แล้วเลื่อนลงไปเจอ 3 โปรเจกต์ เลยไม่เชื่อตัวเลขไหนเลย */
  function needsWatch(p, st) {
    if (!p) return false;
    if (p.status && (p.status.state === 'at_risk' || p.status.state === 'off_track')) return true;
    return (st || projectStats(p.id)).overdue > 0;
  }

  /** เวลาที่รายงานสถานะล่าสุดจริง ๆ (ประวัติเก็บเวลาเต็ม สถานะรุ่นเก่าเก็บแค่วันที่) */
  function statusAt(p) {
    var log = (p && p.statusLog) || [];
    var last = log[log.length - 1];
    return (last && last.at) || (p && p.status && p.status.at) || null;
  }

  /** ตั้งสถานะของพอร์ตโฟลิโอ กติกาเดียวกับสถานะโปรเจกต์ */
  function setPortfolioStatus(id, state, text) {
    var f = portfolio(id);
    if (!f || !gate(can('structure'), 'structure')) return;      // M2 รอบสอง — NEEDS pf-pick-status (structure)
    snapshot('อัปเดตสถานะพอร์ตโฟลิโอ');
    var keep = text === null || text === undefined;
    f.status = {
      state: state,
      text: keep ? ((f.status && f.status.text) || '') : text,
      by: db.currentUserId, at: new Date().toISOString()   // Sprint 1C — เวลาจริง (เดิมแค่วันที่ → "5 ชม.ที่แล้ว")
    };
    f.statusLog = f.statusLog || [];
    var fsId = uid('ps');                                   // Sprint 2B — การแจ้งเตือนชี้กลับมาที่รายการนี้
    f.statusLog.push(stampStatus(f.statusLog, {          // Sprint 2C — ตัวเลข ณ ตอนนี้ + ที่เปลี่ยนจากรอบก่อน
      id: fsId, state: state, text: f.status.text,
      by: db.currentUserId, at: new Date().toISOString()
    }, statusSnapOf(id)));
    if (f.statusLog.length > 30) f.statusLog = f.statusLog.slice(-30);
    /* Sprint 2B — แจ้งคนที่ติดตามพอร์ตโฟลิโอ (เจ้าของติดตามเป็นค่าเริ่มต้น) ทั้งจากเมนูสถานะและแท็บความคืบหน้า
     * เดิมแจ้งเฉพาะเจ้าของ และเฉพาะตอนเขียนจากแท็บความคืบหน้า */
    var pw = pfWatchers(id);
    if (pw.length) {
      notifyOnly(null, pw, 'อัปเดตสถานะพอร์ตโฟลิโอ {p}', 'status', { p: f.name }, false,
        { route: 'portfolio:' + id + ':progress', ref: fsId });
    }
    commit();
  }

  /* ---------- projects ---------- */

  function createProject(attrs) {
    /* adm-share E — ผู้ดูแลระบบจำกัดได้ว่าใครสร้างโปรเจกต์ได้ ปฏิเสธที่ชั้นข้อมูลด้วย ไม่พึ่งปุ่มที่ซ่อนอย่างเดียว */
    if (!canCreateProject()) { denied('create-project'); return null; }
    snapshot('สร้างโปรเจกต์');
    var p = createProjectRaw(attrs);
    audit("project.create", p.name);
    commit();
    return p;
  }

  /** สร้างโปรเจกต์โดยไม่ snapshot/commit/audit — ให้ผู้เรียกครอบเอง (แปลงงานเป็นโปรเจกต์) */
  function createProjectRaw(attrs) {
    var p = {
      id: uid('p'),
      name: attrs.name || 'โปรเจกต์ใหม่',
      color: attrs.color || PALETTE[db.projects.length % PALETTE.length],
      icon: attrs.icon || '📁',
      description: attrs.description || '',
      archived: false,
      defaultView: attrs.defaultView || 'list',
      sections: (attrs.sections || ['ค้างอยู่', 'กำลังทำ', 'เสร็จแล้ว'])
        .map(function (n) { return { id: uid('s'), name: n }; }),
      owner: attrs.owner || db.currentUserId,
      startOn: attrs.startOn || null,          // Sprint 1C — วันเริ่มโปรเจกต์
      dueOn: attrs.dueOn || null,
      depShift: { mode: 'consume', scope: 'downstream' },
      workDays: 'all',
      baseline: null,
      fields: [], status: null, automations: [], autoRuns: [], savedViews: [], colWidths: {},
      visibility: 'org', locked: false, views: ['overview', 'list', 'board', 'gantt', 'calendar'],   /* UX#4 — แท็บตั้งต้น 5 อันแบบ Asana */ statusLog: [], messages: [],
      defaultTab: null, roles: {}, accessRequests: [],
      forms: [], types: [], defaultType: '', taskTemplates: [],
      statusLayout: null, statusRemind: false, remindKey: null, remindTask: null,
      resources: [], brief: '', dash: null, msShow: 'open'
    };
    db.projects.push(p);
    return p;
  }

  /* ตรวจความปลอดภัย M2 — เดิมรับทุกช่อง (visibility locked owner teams …) โดยไม่ตรวจสิทธิ์เลย
   * ตอนนี้รับเฉพาะช่องรายละเอียดทั่วไป ต้องแก้โครงสร้าง (structure) และแก้โปรเจกต์นั้นได้
   * ช่องสิทธิ์ส่งต่อไปฟังก์ชันที่มีด่านของมันเอง ช่องอื่นไม่รับ */
  var PROJECT_PATCH_KEYS = ['name', 'description', 'icon', 'color', 'startOn', 'dueOn', 'defaultView', 'depShift', 'workDays', 'status'];
  function updateProject(id, patch) {
    var p = project(id);
    if (!p || !patch) return null;
    var plain = {}, any = false;
    PROJECT_PATCH_KEYS.forEach(function (k) {
      if (k in patch && !deq(p[k], patch[k])) { plain[k] = patch[k]; any = true; }
    });
    if (any) {
      if (!can('structure') || !canInProject(id, 'edit')) { denied('structure'); return null; }
      /* M2 รอบสอง — ชื่อ สี ไอคอน คำอธิบาย วัน มุมมองเริ่มต้น การเลื่อนวันตาม วันทำงาน = แก้โครงสร้างโปรเจกต์
       * (เจ้าของ/ผู้ดูแลโปรเจกต์/ผู้ดูแลระบบ เหมือนหน้าต่างตั้งค่าโปรเจกต์) สมาชิก "แก้ไขได้" ล้างสถานะได้อย่างเดียว */
      if (Object.keys(plain).some(function (k) { return k !== 'status'; }) && !canStructureProject(id)) { denied('structure'); return null; }
      snapshot('แก้โปรเจกต์');
      Object.keys(plain).forEach(function (k) { p[k] = plain[k]; });
      commit();
    }
    if ('owner' in patch && (patch.owner || null) !== (p.owner || null)) setProjectOwner(id, patch.owner);
    if ('visibility' in patch && patch.visibility !== p.visibility) setProjectVisibility(id, patch.visibility);
    if ('locked' in patch && !!patch.locked !== !!p.locked) setProjectLocked(id, patch.locked);
    /* teams ต้องผ่าน shareProjectWithTeam ทีละทีม (ตรวจระดับสิทธิ์ที่ให้) — ไม่รับทั้งก้อนจากที่นี่ */
    return p;
  }

  /** H2 — เปลี่ยนเจ้าของโปรเจกต์: เจ้าของได้สิทธิ์แก้โครงสร้างและตอบคำขอสิทธิ์ จึงต้องแก้โครงสร้างโปรเจกต์ได้ (หรือเป็นผู้ดูแลระบบ) และลงบันทึก
   *  ตั้งใจ (QA สิทธิ์ ธ.ค. 2026): โปรเจกต์ที่ "ล็อกรายชื่อ" ผู้ดูแลโปรเจกต์ยังเปลี่ยนเจ้าของได้ — การล็อกกันการเพิ่มคน/ยกสิทธิ์
   *  ไม่ได้กันการโอนความเป็นเจ้าของ · บนโปรเจกต์ที่ล็อก เจ้าของคนใหม่ก็ยังเพิ่มคนหรือตอบคำขอสิทธิ์ไม่ได้
   *  (canAddMembers/canAnswerAccess = ผู้ดูแลระบบเท่านั้น) และทุกครั้งลงบันทึกผู้ดูแล project.owner */
  function setProjectOwner(id, ownerId, quiet) {
    var p = project(id);
    ownerId = ownerId || null;
    if (!p || (ownerId && !user(ownerId))) return false;
    if (!can('manage') && !canStructureProject(id)) { denied('structure'); return false; }
    if ((p.owner || null) === ownerId) return true;
    if (!quiet) snapshot('เปลี่ยนเจ้าของโปรเจกต์');
    var from = p.owner ? user(p.owner) : null, to = ownerId ? user(ownerId) : null;
    p.owner = ownerId;
    audit('project.owner', p.name, '{from} → {to}', { from: from ? from.name : '—', to: to ? to.name : '—' }, id);
    if (!quiet) commit();
    return true;
  }

  /**
   * ตั้งสถานะโปรเจกต์
   *
   * เก็บย้อนหลังไว้ด้วย ไม่ใช่ทับของเดิมอย่างเดียว เพราะคำถามที่ผู้บริหารถามบ่อยที่สุด
   * ไม่ใช่ "ตอนนี้สีอะไร" แต่เป็น "มันเปลี่ยนเป็นสีแดงตั้งแต่เมื่อไร"
   * ถ้าทับทุกครั้งจะตอบไม่ได้เลย
   *
   * @param text  ส่ง null มาแปลว่าเปลี่ยนแค่สถานะ ให้เก็บข้อความเดิมไว้
   */
  function setProjectStatus(id, state, text) {
    var p = project(id);
    if (!p) return;
    /* สถานะที่ไม่รู้จักเคยถูกเก็บลงไปเงียบ ๆ แล้วหน้าจอตกไปแสดงสถานะแรกของรายการ
     * อ่านแล้วเหมือนโปรเจกต์ตามแผน ทั้งที่ค่าข้างในเป็นขยะ ปฏิเสธไปตรง ๆ ดีกว่า */
    if (!PROJECT_STATES.some(function (x) { return x.id === state; })) return;
    if (!mayEditProject(id)) return;                     // M2 รอบสอง — NEEDS pick-status/update-status (structure)
    snapshot('อัปเดตสถานะโปรเจกต์');
    var keep = text === null || text === undefined;
    p.status = {
      state: state,
      text: keep ? ((p.status && p.status.text) || '') : text,
      by: db.currentUserId,
      at: new Date().toISOString()     // Sprint 1C — เวลาจริง เดิมเก็บแค่วันที่ พอร์ตโฟลิโอจึงขึ้น "5 ชม.ที่แล้ว" ทั้งที่เพิ่งรายงาน
    };
    p.statusLog = p.statusLog || [];
    var psId = uid('ps');                                   // Sprint 2B
    p.statusLog.push(stampStatus(p.statusLog, {          // Sprint 2C
      id: psId, state: state, text: p.status.text,
      by: db.currentUserId, at: new Date().toISOString()
    }, statusSnapOf(id)));
    if (p.statusLog.length > 30) p.statusLog = p.statusLog.slice(-30);
    var watchers = projectWatchers(id, 'status');
    if (watchers.length) {
      /* Sprint 2B — ref = รายการในประวัติสถานะ กล่องแจ้งเตือนโชว์สถานะกับบรรทัดแรกได้โดยไม่ต้องเปิดโปรเจกต์ */
      notifyOnly(null, watchers, 'อัปเดตสถานะของ {p}', 'status', { p: p.name }, false,
        { projectId: id, route: 'p-overview', ref: psId });
    }
    closeRemindTask(p);       // 3b — รายงานแล้ว งานเตือนวันศุกร์ปิดเอง
    commit();
  }

  /** ประวัติการรายงานสถานะ ใหม่สุดก่อน */
  function statusLog(projectId, limit) {
    var p = project(projectId);
    if (!p || !p.statusLog) return [];
    return p.statusLog.slice().reverse().slice(0, limit || 10);
  }

  function archiveProject(id, archived) {
    var p = project(id);
    if (!p || !canStructureProject(id) || !!p.archived === !!archived) return;
    snapshot(archived ? 'เก็บโปรเจกต์เข้าคลัง' : 'เอากลับจากคลัง');
    p.archived = !!archived;
    commit();
  }

  /** Sprint 1C — วันแรกสุดของโปรเจกต์: วันเริ่มโปรเจกต์ หรือวันเริ่ม/กำหนดส่งที่เร็วที่สุดของงานทุกชั้น
   *  ใช้เป็นจุดตั้งต้นตอนคัดลอกแล้วเลื่อนวัน (openOnly = ไม่นับงานที่เสร็จแล้ว) */
  function projectFirstDate(id, openOnly) {
    var p = project(id);
    if (!p) return null;
    var first = p.startOn || null;
    var look = function (t, g) {
      if (openOnly && t.completed) return;
      [t.startOn, t.dueOn].forEach(function (d) { if (d && (!first || d < first)) first = d; });
      if (g < 8) subtasks(t.id).forEach(function (s) { look(s, g + 1); });
    };
    tasksInProject(id).forEach(function (x) { look(x.task, 0); });
    return first;
  }

  /**
   * คัดลอกทั้งโปรเจกต์ (ใช้เป็นเทมเพลตได้)
   *
   * opts = true/false (รุ่นเก่า: เอางานไปด้วยไหม) หรือ { tasks, openOnly, name, shiftTo }
   *   tasks     เอางานไปด้วย
   *   openOnly  เฉพาะงานที่ยังไม่เสร็จ — คนจัดประชุมใช้ยกเรื่องค้างไปประชุมครั้งหน้า
   *   name      ชื่อโปรเจกต์ใหม่ (ไม่ใส่ = "<ชื่อเดิม> (สำเนา)")
   *   shiftTo   วันเริ่มใหม่ ISO — เลื่อนทุกวันในสำเนาเท่ากันหมด ให้วันแรกสุดของโปรเจกต์ตรงวันนี้
   *
   * Sprint 1C — รุ่นก่อนเอาไปแค่งานชั้นบนสุด งานย่อยหาย (0/3 กลายเป็น 0/0) ลำดับก่อนหลังถูกล้างทิ้ง
   * และคอลัมน์ที่เปิดไว้ (วันเริ่ม ความสำคัญ) กลับเป็นค่าเริ่มต้น คนเปิดสำเนาแล้วนึกว่าข้อมูลหาย
   * ตอนนี้งานย่อยไปครบทุกชั้น ลำดับก่อนหลังชี้ไปงานในสำเนา ค่าฟิลด์ วันเริ่ม/กำหนดส่ง
   * มุมมองที่บันทึกไว้ และมุมมองที่คนกดคัดลอกใช้อยู่ ไปด้วยทั้งหมด (รหัสคอลัมน์/ฟิลด์ชี้ไปของในสำเนา)
   */
  function duplicateProject(id, opts) {
    if (!opts || typeof opts !== 'object') opts = { tasks: !!opts };
    var src = project(id);
    if (!src || !projectAccess(id)) return null;
    if (!canCreateProject()) { denied('create-project'); return null; }     // adm-share E
    snapshot('คัดลอกโปรเจกต์');
    var p = clone(src);
    p.id = uid('p');
    p.name = String(opts.name || '').trim().slice(0, 200) || (src.name + ' (สำเนา)');
    p.status = null;
    p.statusLog = [];              // ประวัติสถานะเป็นของโปรเจกต์เดิม สำเนาเริ่มนับใหม่
    p.archived = false;

    var sectionMap = {};
    p.sections.forEach(function (s) {
      var old = s.id;
      s.id = uid('s');
      sectionMap[old] = s.id;
    });
    var fieldMap = {}, fieldType = {};
    p.fields.forEach(function (f) {
      var old = f.id;
      /* ฟิลด์จากคลังใช้รหัสเดิม (ฟิลด์เดียวกันทั้งองค์กร) รหัสงานเริ่มนับใหม่ในโปรเจกต์สำเนา */
      if (!f.lib) f.id = uid('f');
      if (f.type === 'id') { f.next = 1; return; }
      fieldMap[old] = f.id;
      fieldType[f.id] = f.type;
    });
    p.roles = {};
    p.accessRequests = [];
    /* อัตโนมัติไปด้วย รหัสคอลัมน์และฟิลด์ในทริกเกอร์ เงื่อนไข และการกระทำชี้ไปของในสำเนา */
    var idMap = {};
    Object.keys(sectionMap).forEach(function (k) { idMap[k] = sectionMap[k]; });
    Object.keys(fieldMap).forEach(function (k) { idMap[k] = fieldMap[k]; });
    /* 3b — ชนิดงาน สถานะ ฟอร์ม และเทมเพลตงานได้รหัสใหม่ แล้วทุกที่ที่อ้างถึงชี้ไปของในสำเนา */
    renewStructIds(p, idMap);
    remapStruct(p, idMap);
    p.automations = (p.automations || []).map(function (a) { return remapAuto(a, idMap); });
    p.autoRuns = [];
    /* Sprint 1C — มุมมองที่บันทึกไว้เป็นแท็บไปด้วย (รหัสใหม่ ตัวกรอง/คอลัมน์ชี้ฟิลด์ในสำเนา) */
    p.defaultTab = null;
    p.savedViews = (src.savedViews || []).map(function (v) {
      var c = remapJson(v, idMap);
      c.id = uid('v');
      if (src.defaultTab === v.id) p.defaultTab = c.id;
      return c;
    });
    p.colWidths = remapJson(src.colWidths || {}, idMap);
    p.remindKey = null;
    p.remindTask = null;
    /* ฟิลด์ที่ต้องกรอกก่อนทำเสร็จ ชี้ไปฟิลด์ของสำเนา — เดิมชี้ฟิลด์ของต้นฉบับ งานในสำเนาจึงติ๊กเสร็จไม่ได้ทั้งที่กรอกครบ */
    p.requiredFields = (src.requiredFields || []).map(function (f) { return fieldMap[f]; }).filter(Boolean);

    /* เลื่อนวัน: วันแรกสุดของโปรเจกต์เดิม (วันเริ่มโปรเจกต์ หรือวันแรกของงานทุกชิ้น) → วันเริ่มใหม่ */
    var srcTop = opts.tasks ? tasksInProject(id) : [];
    var keep = function (t) { return !(opts.openOnly && t.completed); };
    var delta = 0;
    if (opts.shiftTo && ISO_RE.test(opts.shiftTo)) {
      var first = projectFirstDate(id, false);
      delta = first ? daysBetween(first, opts.shiftTo) : 0;
      p.startOn = opts.shiftTo;
    }
    var mv = function (d) { return d && delta ? addDays(d, delta) : d; };
    if (delta) p.dueOn = mv(p.dueOn);
    if (!('startOn' in p)) p.startOn = null;

    db.projects.push(p);
    dropIndex();
    audit("project.duplicate", p.name, "คัดลอกจากโปรเจกต์เดิม");
    /* รายชื่อสมาชิกไม่ไปกับสำเนา — โปรเจกต์ปิดที่คนคัดลอกไม่ใช่เจ้าของ เดิมกดคัดลอกแล้วเปิดสำเนาของตัวเองไม่ได้ */
    var mine = user(db.currentUserId);
    if (mine && !projectAccess(p.id)) {
      setMemberRaw(p.id, mine.id, 'admin');
      audit('project.member', p.name, mine.name + ' → ' + (mine.role === 'guest' ? 'edit' : 'admin'), null, 'pm:' + p.id + '|' + mine.id);
    }

    var taskMap = {}, pairs = [];
    var copyTask = function (t, parentNew, g) {
      if (!keep(t)) return;
      var copy = blankTask(clone(t));
      copy.id = uid('t');
      taskMap[t.id] = copy.id;
      copy.parentId = parentNew || null;
      copy.completed = false;
      copy.completedAt = null;
      copy.completedBy = null;
      /* งานขออนุมัติ ผลอนุมัติเป็นตัวเปิด/ปิดงาน (Sprint 1B) — สำเนาเริ่มใหม่ยังไม่เสร็จ ต้องกลับไปรออนุมัติด้วย
       * เดิมคงผลเดิมไว้ สำเนาจึงโชว์ ✕ "ไม่อนุมัติ" / ✓ "อนุมัติแล้ว" บนงานที่ยังไม่เสร็จ */
      if (copy.type === 'approval') copy.approval = 'pending';
      copy.likes = [];
      copy.dependsOn = [];
      copy.startOn = mv(copy.startOn);
      copy.dueOn = mv(copy.dueOn);
      copy.createdBy = db.currentUserId;
      copy.createdAt = today();
      if (copy.ctype && idMap[copy.ctype]) {
        var cty = typeDef(idMap[copy.ctype]);
        var cst = cty && cty.statuses.filter(function (s) { return s.id === idMap[t.cstatus]; })[0];
        copy.ctype = cty ? cty.id : null;
        copy.cstatus = cst && !cst.done ? cst.id : ((cty && firstStatus(cty, false)) || {}).id || null;
      }
      db.tasks.push(copy);
      pairs.push([t, copy]);
      db.fieldValues.filter(function (v) { return v.taskId === t.id; })
        .forEach(function (v) {
          if (!fieldMap[v.fieldId]) return;
          var nf = fieldMap[v.fieldId];
          var val = fieldType[nf] === 'date' && typeof v.value === 'string' && ISO_RE.test(v.value) ? mv(v.value) : clone(v.value);
          db.fieldValues.push({ taskId: copy.id, fieldId: nf, value: val });
        });
      if (g < 8) subtasks(t.id).forEach(function (s) { copyTask(s, copy.id, g + 1); });
      return copy;
    };
    srcTop.forEach(function (x) {
      var copy = copyTask(x.task, null, 0);
      if (!copy) return;
      db.memberships.push({
        id: uid('m'), taskId: copy.id, projectId: p.id,
        sectionId: sectionMap[x.membership.sectionId] || p.sections[0].id,
        position: x.membership.position
      });
    });
    /* ลำดับก่อนหลังชี้ไปงานในสำเนา — งานต้นทางที่ไม่ได้มาด้วย (นอกโปรเจกต์ หรือเสร็จแล้วตอนเลือกเฉพาะที่ค้าง) ตัดทิ้ง */
    pairs.forEach(function (pr) {
      pr[1].dependsOn = normalizeDeps(pr[0].dependsOn).filter(function (d) { return taskMap[d.id]; })
        .map(function (d) { var c = clone(d); c.id = taskMap[d.id]; return c; });
    });

    /* คอลัมน์และมุมมองที่คนกดคัดลอกใช้อยู่ — เปิดสำเนาแล้วหน้าตาเหมือนต้นฉบับ */
    var st = personalOf();
    if (st && st.pv && st.pv[id]) st.pv[p.id] = remapJson(st.pv[id], idMap);
    dropIndex();
    commit();
    return p;
  }

  function deleteProject(id) {
    if (!adminOnly()) return false;      // ข้อ 9 — ลบโปรเจกต์เป็นสิทธิ์ manage (เหมือน NEEDS ใน main.js)
    var _dp = project(id);
    if (!_dp) return;
    snapshot('ลบโปรเจกต์');
    audit("project.delete", _dp.name, "ย้ายไปถังขยะ พร้อมงานที่อยู่เฉพาะโปรเจกต์นี้");
    /* งานที่อยู่โปรเจกต์นี้ที่เดียวไปถังขยะพร้อมโปรเจกต์ ส่วนงานที่อยู่หลายโปรเจกต์
     * แค่หลุดออกจากโปรเจกต์นี้ แล้วกลับเข้ามาเองตอนกู้คืน */
    var ms = db.memberships.filter(function (m) { return m.projectId === id; });
    var onlyHere = ms.filter(function (m) {
      return !db.memberships.some(function (x) { return x.taskId === m.taskId && x.projectId !== id; });
    }).map(function (m) { return m.taskId; });
    var bundle = cutTasks(onlyHere);
    var shared = clone(db.memberships.filter(function (m) { return m.projectId === id; }));
    var inPf = (db.portfolios || []).filter(function (f) {
      return f.projectIds.indexOf(id) >= 0;
    }).map(function (f) { return f.id; });
    var pset = {}; pset[id] = true;
    trashPush('project', _dp.name, id, {
      project: clone(_dp), bundle: bundle, memberships: shared, portfolios: inPf,
      links: unlinkRefs(pset)       // ตรวจรอบ 2 D13 — หมุดของทีม เป้าหมาย รายงาน ฟิลด์อ้างอิง
    });
    db.memberships = db.memberships.filter(function (m) { return m.projectId !== id; });
    db.projects = db.projects.filter(function (p) { return p.id !== id; });
    /* ถอดออกจากพอร์ตโฟลิโอด้วย ไม่งั้นรหัสของโปรเจกต์ที่ลบไปแล้วจะค้างอยู่ตลอดไป
     * ตอนนี้ยังไม่เห็นผลเพราะการวาดกรองตัวที่หาไม่เจอออก
     * แต่ข้อมูลที่ชี้ไปหาของที่ไม่มีอยู่จริงคือระเบิดเวลาของบั๊กที่หาสาเหตุยาก */
    (db.portfolios || []).forEach(function (f) {
      f.projectIds = f.projectIds.filter(function (pid) { return pid !== id; });
    });
    commit();
  }

  function addSection(projectId, name) {
    var p = project(projectId);
    if (!p || !mayEditProject(projectId)) return null;    // M2 รอบสอง — NEEDS add-section (structure)
    snapshot('เพิ่มเซกชัน');           // 2c — เดิมเพิ่มแล้วย้อนกลับไม่ได้
    var s = { id: uid('s'), name: name || 'คอลัมน์ใหม่' };
    p.sections.push(s);
    commit();
    return s;
  }

  function renameSection(projectId, sectionId, name) {
    var s = section(projectId, sectionId);
    if (s && s.name !== name && mayEditProject(projectId)) { snapshot('เปลี่ยนชื่อเซกชัน'); s.name = name; commit(); }
  }

  function deleteSection(projectId, sectionId) {
    var p = project(projectId);
    /* ตรวจรอบ 2 D13 — เดิมไม่กันโปรเจกต์ที่ไม่มี (พังที่ p.sections) และไม่ตรวจสิทธิ์ */
    if (!p || !section(projectId, sectionId)) return false;
    if (!can('structure') || !canInProject(projectId, 'edit')) { denied('structure'); return false; }
    if (p.sections.length <= 1) return false;
    snapshot('ลบเซกชัน');
    var fallback = p.sections.filter(function (s) { return s.id !== sectionId; })[0];
    /* ต่อท้ายเซกชันที่รับไป เรียงตามเดิม — เดิมพกเลขตำแหน่งเดิมไป เลขชนกันแล้วลากการ์ดไม่อยู่ */
    var end = nextPosition(projectId, fallback.id);
    db.memberships.filter(function (m) { return m.projectId === projectId && m.sectionId === sectionId; })
      .sort(function (a, b) { return a.position - b.position; })
      .forEach(function (m, i) { m.sectionId = fallback.id; m.position = end + i; });
    p.sections = p.sections.filter(function (s) { return s.id !== sectionId; });
    /* D13 — อัตโนมัติที่ใช้เซกชันนี้ (ทริกเกอร์ “ย้ายเข้า/ออก” หรือการกระทำ “ย้ายไปเซกชัน”) ปิดทันทีพร้อมบอกเหตุ
     * เดิมปล่อยให้ error ซ้ำ 5 ครั้งจนถูกปิดเองโดยเจ้าของไม่รู้สาเหตุ */
    (p.automations || []).forEach(function (a) {
      var tr = a.trigger || {};
      var uses = ((tr.type === 'moved' || tr.type === 'movedout') && tr.sec === sectionId) ||
        (a.paths || []).map(function (x) { return x.acts || []; }).concat([a.els || []]).some(function (acts) {
          return acts.some(function (x) { return x && x.type === 'section' && x.sec === sectionId; });
        });
      if (uses && a.on) { a.on = false; a.autoOff = 'ปิดอัตโนมัติ: เซกชันที่ใช้ถูกลบ'; }
    });
    commit();
    return true;
  }

  function moveSection(projectId, sectionId, delta) {
    var p = project(projectId);
    if (!p || !mayEditProject(projectId)) return;        // M2 รอบสอง — NEEDS move-section (structure)
    var i = -1;
    p.sections.forEach(function (s, idx) { if (s.id === sectionId) i = idx; });
    var j = i + delta;
    if (i < 0 || j < 0 || j >= p.sections.length) return;
    snapshot('ย้ายลำดับเซกชัน');
    var tmp = p.sections[i];
    p.sections[i] = p.sections[j];
    p.sections[j] = tmp;
    commit();
  }



  /* Sprint 4b — เพิ่มหลายเซกชันรวดเดียว (ย้อนกลับครั้งเดียว) และย้ายไปตำแหน่งที่ลากไปวาง */
  function addSections(projectId, names) {
    var p = project(projectId);
    names = (names || []).map(function (x) { return String(x).trim(); }).filter(Boolean).slice(0, 100);
    if (!p || !names.length || !mayEditProject(projectId)) return [];
    snapshot('เพิ่มหลายเซกชัน');
    var out = names.map(function (n) { var s = { id: uid('s'), name: n.slice(0, 120) }; p.sections.push(s); return s; });
    commit();
    return out;
  }
  function reorderSection(projectId, sectionId, toIndex) {
    var p = project(projectId);
    if (!p || !mayEditProject(projectId)) return false;
    var i = -1;
    p.sections.forEach(function (s, idx) { if (s.id === sectionId) i = idx; });
    toIndex = Math.max(0, Math.min(p.sections.length - 1, toIndex));
    if (i < 0 || i === toIndex) return false;
    snapshot('ย้ายลำดับเซกชัน');
    p.sections.splice(toIndex, 0, p.sections.splice(i, 1)[0]);
    commit();
    return true;
  }
  /* Customize — ย้ายลำดับฟิลด์ของโปรเจกต์ (เฉพาะคนแก้โครงสร้างได้ ย้อนกลับได้) */
  function reorderField(projectId, fieldId, toIndex) {
    var p = project(projectId);
    if (!p || !canStructureProject(projectId)) return false;
    var i = -1;
    (p.fields || []).forEach(function (f, idx) { if (f.id === fieldId) i = idx; });
    toIndex = Math.max(0, Math.min(p.fields.length - 1, toIndex));
    if (i < 0 || i === toIndex) return false;
    snapshot('ย้ายลำดับฟิลด์');
    p.fields.splice(toIndex, 0, p.fields.splice(i, 1)[0]);
    commit();
    return true;
  }
  /* ---------- 2b — ทำสำเนาคอลัมน์ รูปปก และเพิ่มงานต่อจากแถว ---------- */

  var SEC_DUP_KEYS = ['assignee', 'dates', 'notes', 'subtasks', 'tags', 'followers', 'attachments', 'fields'];

  /** ทำสำเนาคอลัมน์พร้อมงานข้างใน ลงโปรเจกต์เดิมหรือโปรเจกต์อื่น
   *  o = { toProject, name, keep: { assignee, dates, notes, subtasks, tags, followers, attachments, fields } }
   *  ค่าฟิลด์ที่สร้างเองคัดลอกได้เฉพาะในโปรเจกต์เดิม (ฟิลด์เป็นของแต่ละโปรเจกต์)
   *  คืน { projectId, sectionId, n } หรือ null */
  function duplicateSection(projectId, sectionId, o) {
    o = o || {};
    var src = section(projectId, sectionId);
    var toPid = o.toProject && project(o.toProject) ? o.toProject : projectId;
    var dest = project(toPid);
    if (!src || !dest) return null;
    if (!canCreateTask(toPid) || !canInProject(projectId, 'edit')) return denied('create');   // Sprint 1B
    var keep = {};
    SEC_DUP_KEYS.forEach(function (k) { keep[k] = !o.keep || !(k in o.keep) ? true : !!o.keep[k]; });
    if (toPid !== projectId) keep.fields = false;
    var opt = { assignee: keep.assignee, notes: keep.notes, subtasks: keep.subtasks,
      attachments: keep.attachments, tags: keep.tags, followers: keep.followers,
      projects: false, deps: false, dates: keep.dates, fields: keep.fields };
    var name = String(o.name || '').trim().slice(0, 120) || (src.name + ' ' + L('(สำเนา)'));
    var roots = tasksInSection(projectId, sectionId).map(function (x) { return x.task; });
    snapshot('ทำสำเนาเซกชัน “{s}”', { s: src.name });
    var ns = { id: uid('s'), name: name };
    /* ในโปรเจกต์เดิมวางต่อจากคอลัมน์ต้นฉบับ โปรเจกต์อื่นวางท้ายสุด */
    var at = toPid === projectId ? dest.sections.indexOf(src) + 1 : dest.sections.length;
    dest.sections.splice(at, 0, ns);
    var pos = 1;
    roots.forEach(function (t) {
      var c = copyTaskTree(t, opt, null, 0);
      c.name = t.name;
      if (!keep.assignee) { c.assigneeId = null; c.assignedAt = null; c.assignedBy = null; }
      db.memberships.push({ id: uid('m'), taskId: c.id, projectId: toPid, sectionId: ns.id, position: pos++ });
      log(c.id, 'คัดลอกมาจาก “{t}”', { t: t.name });
      notifyNewTask(c, toPid);     // 3b — สำเนาในคอลัมน์ใหม่ = งานเข้าโปรเจกต์
    });
    audit('section.duplicate', dest.name, '{s} → {d}', { s: src.name, d: name });
    commit();
    return { projectId: toPid, sectionId: ns.id, n: roots.length };
  }

  /* ตรวจความปลอดภัย L3 — รูปจากลิงก์ https ทั่วไปเป็น "พิกเซลติดตาม" ได้ (เจ้าของเว็บรู้ว่าใครเปิดงานเมื่อไหร่ จาก IP/เวลา)
   * แสดงเป็นรูปในหน้าได้เฉพาะ data: / blob: / ไฟล์บน SharePoint/OneDrive ของบริษัท (โฮสต์จาก OrbitConfig.siteHostname)
   * ที่เหลือแสดงเป็นลิงก์ให้กดเปิดเอง · ต้องตรงกับ img-src ใน CSP ของ index.html */
  function tenantHosts() {
    var c = global.OrbitConfig || {}, h = String(c.siteHostname || '').toLowerCase().trim();
    if (!h) return [];
    var m = /^([a-z0-9-]+)\.sharepoint\.com$/.exec(h);
    return m ? [h, m[1] + '-my.sharepoint.com'] : [h];
  }
  function safeImgUrl(u) {
    u = String(u || '');
    if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]/i.test(u)) return true;
    if (/^blob:/i.test(u)) return true;
    var m = /^https:\/\/([^/?#:@]+)(?:[/?#]|$)/i.exec(u);
    return !!m && tenantHosts().indexOf(m[1].toLowerCase()) >= 0;
  }
  function isImageAtt(a) {
    if (!a) return false;
    var looks = (a.mime && /^image\//.test(a.mime)) || /^data:image\//.test(a.url || '') ||
      /\.(png|jpe?g|gif|webp|svg)(\?|#|$)/i.test(a.url || a.name || '');
    if (!looks) return false;
    if (a.remote && a.driveItemId) return true;          // ไฟล์บนไดรฟ์ โหลดผ่าน Graph เป็น blob:
    return !a.url || safeImgUrl(a.url);                  // L3 — ลิงก์รูปภายนอก = ไฟล์ธรรมดา (แสดงเป็นลิงก์)
  }

  /** ตั้งรูปปกของการ์ดจากไฟล์แนบที่เป็นรูป  attId = null คือเอารูปปกออก */
  function setCover(taskId, attId) {
    var t = task(taskId);
    if (!t) return false;
    if (attId && !isImageAtt((t.attachments || []).filter(function (a) { return a.id === attId; })[0])) return false;
    if ((t.coverId || null) === (attId || null)) return false;
    if (!mayWriteTask(taskId)) return false;             // M2 รอบสอง — NEEDS set-cover (write:task)
    snapshot(attId ? 'ตั้งรูปปก' : 'เอารูปปกออก');
    t.coverId = attId || null;
    log(taskId, attId ? 'ตั้งรูปปกของการ์ด' : 'เอารูปปกของการ์ดออก');
    commit();
    return true;
  }

  function coverOf(t) {
    if (!t || !t.coverId) return null;
    var a = (t.attachments || []).filter(function (x) { return x.id === t.coverId; })[0];
    return a && isImageAtt(a) && a.url ? a : null;
  }

  /** เพิ่มงานใหม่เหนือหรือใต้งานที่ระบุ ในคอลัมน์เดียวกัน (Enter / Shift+Enter ในรายการ) */
  function createTaskNear(attrs, projectId, refId, above) {
    var m = db.memberships.filter(function (x) { return x.taskId === refId && x.projectId === projectId; })[0];
    var p = project(projectId);
    if (!p) return null;
    if (!canCreateTask(projectId, attrs && attrs.parentId)) return denied('create');   // Sprint 1B — Enter / Shift+Enter
    var secId = m ? m.sectionId : p.sections[0].id;
    var list = tasksInSection(projectId, secId);
    var i = -1;
    list.forEach(function (x, k) { if (x.task.id === refId) i = k; });
    snapshot('สร้างงาน');
    var pos = slotPos(list, i < 0 ? -1 : above ? i : i + 1);
    var t = createTaskRaw(attrs, projectId, secId);
    var nm = db.memberships.filter(function (x) { return x.taskId === t.id && x.projectId === projectId; })[0];
    if (nm) nm.position = pos;
    commit();
    return t;
  }

  /** ความกว้างคอลัมน์ที่ผู้ใช้ลากไว้ จำแยกตามโปรเจกต์ */
  function colWidth(projectId, key, fallback) {
    var p = project(projectId);
    if (!p || !p.colWidths) return fallback;
    return p.colWidths[key] || fallback;
  }

  function setColWidth(projectId, key, px) {
    var p = project(projectId);
    /* M2 รอบสอง — ความกว้างคอลัมน์เก็บที่โปรเจกต์ (ทุกคนเห็นเหมือนกัน) = คนที่แก้โปรเจกต์ได้
     * ไม่เด้งข้อความ (มาจากการลากขอบคอลัมน์ ผู้ชมลากแล้วคอลัมน์แค่กลับที่เดิม) */
    if (!p || !(trusted() || canEditProject(projectId))) return;
    p.colWidths = p.colWidths || {};
    p.colWidths[key] = Math.round(px);
    commit();
  }

  function resetColWidths(projectId) {
    var p = project(projectId);
    if (!p || !mayEditProject(projectId)) return;        // M2 รอบสอง — NEEDS reset-cols (structure)
    p.colWidths = {};
    commit();
  }

  function addField(projectId, field) {
    var p = project(projectId);
    if (!p || !canStructureProject(projectId)) return null;
    snapshot('เพิ่มฟิลด์');
    var nf = normalizeFieldDef({
      id: uid('f'), name: String(field.name || 'ฟิลด์ใหม่').slice(0, 80),
      type: field.type || 'text', options: field.options, desc: field.desc || '',
      notify: !!field.notify, prefix: field.prefix
    });
    if (nf.type === 'number') nf.format = normalizeFormat(field.format);
    if (nf.type === 'formula') { nf.expr = String(field.expr || ''); nf.out = field.out === 'date' ? 'date' : 'number'; nf.format = normalizeFormat(field.format); }
    if (nf.type === 'ref') nf.kinds = (field.kinds || ['task', 'project', 'portfolio', 'goal']).filter(function (k) { return ['task', 'project', 'portfolio', 'goal'].indexOf(k) >= 0; });
    p.fields.push(nf);
    commit();
    return nf;
  }

  function renameField(projectId, fieldId, name) {
    var p = project(projectId);
    var f = p.fields.filter(function (x) { return x.id === fieldId; })[0];
    if (f && name) updateFieldDef(projectId, fieldId, { name: name });
  }

  /** ลบฟิลด์ — ตัวฟิลด์กับค่าที่กรอกไว้ทั้งหมดไปพักในถังขยะ
   *  ฟิลด์จากคลัง (หรือรหัสที่ยังใช้อยู่ในโปรเจกต์อื่น) = เอาออกจากโปรเจกต์นี้เท่านั้น
   *  ค่าของงานที่ยังอยู่ในโปรเจกต์อื่นที่ใช้ฟิลด์เดียวกันไม่ถูกลบ */
  function deleteField(projectId, fieldId) {
    var p = project(projectId);
    if (!p || !canStructureProject(projectId)) return;
    var at = -1;
    p.fields.forEach(function (f, i) { if (f.id === fieldId) at = i; });
    if (at < 0) return;
    snapshot('ลบฟิลด์');
    var f = p.fields[at];
    var keepTask = {};
    db.projects.forEach(function (op) {
      if (op.id === projectId || !(op.fields || []).some(function (x) { return x.id === fieldId; })) return;
      db.memberships.forEach(function (m) { if (m.projectId === op.id) keepTask[m.taskId] = true; });
    });
    var goes = function (v) {
      if (v.fieldId !== fieldId) return false;
      var t = task(v.taskId);
      return !keepTask[(t ? rootOf(t) : { id: v.taskId }).id];
    };
    trashPush('field', f.name, projectId, {
      field: clone(f), index: at,
      values: clone(db.fieldValues.filter(goes))
    });
    p.fields = p.fields.filter(function (x) { return x.id !== fieldId; });
    db.fieldValues = db.fieldValues.filter(function (v) { return !goes(v); });
    commit();
  }

  /* Sprint 4b — รวมฟิลด์ซ้ำ: ย้ายค่าของ A ไป B เฉพาะงานที่ B ยังว่าง แล้วลบ A (เฉพาะผู้ดูแล, ชนิดเดียวกัน, ไม่ใช่ฟิลด์คลัง) */
  /** Pre-pilot B — ดูก่อนรวมฟิลด์: ค่าที่จะย้าย กับค่าที่จะหายเพราะฟิลด์ปลายทางมีค่าอยู่แล้ว (ไม่เปลี่ยนข้อมูล) */
  function mergeFieldsPreview(projectId, fromId, intoId) {
    var isEmpty = function (v) { return v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length); };
    var out = { move: 0, drop: 0, dropNames: [] };
    db.fieldValues.forEach(function (v) {
      if (v.fieldId !== fromId || isEmpty(v.value)) return;
      var tgt = db.fieldValues.filter(function (x) { return x.taskId === v.taskId && x.fieldId === intoId; })[0];
      if (!tgt || isEmpty(tgt.value)) { out.move++; return; }
      out.drop++;
      var t = task(v.taskId);
      if (t && out.dropNames.length < 5) out.dropNames.push(t.name);
    });
    return out;
  }

  function mergeFields(projectId, fromId, intoId) {
    var p = project(projectId);
    if (!p || !isAdmin(db.currentUserId) || fromId === intoId) return false;
    var a = (p.fields || []).filter(function (f) { return f.id === fromId; })[0];
    var b = (p.fields || []).filter(function (f) { return f.id === intoId; })[0];
    if (!a || !b || a.type !== b.type || a.lib || b.lib) return false;
    if (a.type === 'id' || a.type === 'formula') return false;
    snapshot('รวมฟิลด์ “{a}” เข้า “{b}”', { a: a.name, b: b.name });
    var isEmpty = function (v) { return v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length); };
    var moved = 0;
    if ((a.type === 'select' || a.type === 'multi') && a.options) {
      b.options = b.options || [];
      a.options.forEach(function (o) {
        if (!b.options.some(function (x) { return x.name === o.name; })) b.options.push(clone(o));
      });
    }
    db.fieldValues.slice().forEach(function (v) {
      if (v.fieldId !== fromId) return;
      var tgt = db.fieldValues.filter(function (x) { return x.taskId === v.taskId && x.fieldId === intoId; })[0];
      if (!tgt) { v.fieldId = intoId; moved++; }
      else if (isEmpty(tgt.value)) { tgt.value = v.value; moved++; }
    });
    db.fieldValues = db.fieldValues.filter(function (v) { return v.fieldId !== fromId; });
    p.fields = p.fields.filter(function (f) { return f.id !== fromId; });
    audit('field.merge', p.name, 'รวมฟิลด์ “{a}” เข้า “{b}” ย้ายค่า {n} รายการ', { a: a.name, b: b.name, n: moved });
    commit();
    return moved;
  }

  /** รูปแบบการแสดงของฟิลด์ตัวเลข — ค่าที่กรอกไว้ไม่เปลี่ยน เปลี่ยนแค่หน้าตา */
  function setFieldFormat(projectId, fieldId, format) {
    var p = project(projectId);
    var f = p && p.fields.filter(function (x) { return x.id === fieldId; })[0];
    if (!f || f.type !== 'number' || !mayStructure(projectId)) return false;   // M2 รอบสอง — field-format (PSTRUCT)
    snapshot('ตั้งรูปแบบตัวเลข');
    f.format = normalizeFormat(format);
    propagateField(f);
    commit();
    return true;
  }

  function normalizeFormat(fm) {
    if (!fm || !fm.kind || NUMBER_FORMATS.every(function (x) { return x.id !== fm.kind; })) return null;
    var dec = fm.decimals === '' || fm.decimals == null ? null
      : Math.max(0, Math.min(4, parseInt(fm.decimals, 10) || 0));
    if (fm.kind === 'number' && dec == null) return null;     // ตัวเลขธรรมดา ไม่ต้องเก็บอะไร
    return {
      kind: fm.kind,
      currency: fm.kind === 'currency' ? (CURRENCIES.indexOf(fm.currency) >= 0 ? fm.currency : 'THB') : null,
      unit: fm.kind === 'unit' ? String(fm.unit || '').trim().slice(0, 12) : '',
      decimals: dec
    };
  }

  /**
   * ตัวเลขของฟิลด์ในรูปแบบที่ตั้งไว้ ใช้ทั้งตาราง แผงงาน และไฟล์ CSV
   * ใช้ toLocaleString ของเบราว์เซอร์ จึงได้คั่นหลักพันและสัญลักษณ์เงินตามภาษาที่เลือก
   */
  function formatNumber(f, v) {
    if (v === null || v === undefined || v === '' || isNaN(Number(v))) return '';
    var n = Number(v), fm = (f && f.format) || {};
    var loc = global.I18N.getLang() === 'en' ? 'en-US' : 'th-TH';
    var dec = fm.decimals == null ? null : fm.decimals;
    var o = dec == null ? { maximumFractionDigits: 4 }
                        : { minimumFractionDigits: dec, maximumFractionDigits: dec };
    try {
      if (fm.kind === 'currency') {
        var co = { style: 'currency', currency: fm.currency || 'THB' };
        if (dec != null) { co.minimumFractionDigits = dec; co.maximumFractionDigits = dec; }
        return n.toLocaleString(loc, co);
      }
      var s = n.toLocaleString(loc, o);
      if (fm.kind === 'percent') return s + '%';
      if (fm.kind === 'unit' && fm.unit) return s + ' ' + fm.unit;
      return s;
    } catch (e) {
      return String(n);
    }
  }

  /* ---------- saved views ---------- */

  function saveView(projectId, name, view, icon, kind) {
    var p = project(projectId);
    var nm = String(name || '').trim().slice(0, 60);
    if (!p || !nm || !mayEditProject(projectId)) return null;   // M2 รอบสอง — NEEDS save-view (structure)
    var k = SV_KINDS.indexOf(kind) >= 0 ? kind : 'list';
    /* ชื่อซ้ำ (ชนิดเดียวกัน) ให้ทับของเดิม ไม่งั้นกดบันทึกสองครั้งจะได้มุมมองชื่อเดียวกันสองอัน
     * แล้วผู้ใช้จะแยกไม่ออกว่าอันไหนใหม่ */
    var old = p.savedViews.filter(function (v) { return v.name === nm && (v.kind || 'list') === k; })[0];
    if (!old && p.savedViews.length >= SV_MAX) return null;
    snapshot('บันทึกมุมมอง “{n}”', { n: nm });
    if (old) {
      old.view = viewDiff(clone(view));
      if (icon) old.icon = icon;
    } else {
      old = { id: uid('v'), name: nm, icon: icon || '📊', kind: k, view: viewDiff(clone(view)) };
      p.savedViews.push(old);
    }
    audit('project.view', p.name, nm);
    commit();
    return old;
  }

  function deleteSavedView(projectId, viewId) {
    var p = project(projectId);
    if (!p || !savedView(projectId, viewId) || !mayEditProject(projectId)) return false;
    snapshot('ลบแท็บมุมมอง');
    p.savedViews = p.savedViews.filter(function (v) { return v.id !== viewId; });
    if (p.defaultTab === viewId) p.defaultTab = null;
    commit();
    return true;
  }

  /* ---------- reporting ---------- */

  function projectStats(projectId) {
    var items = tasksInProject(projectId);
    var td = today();
    var total = items.length;
    var done = 0, overdue = 0, blocked = 0, dueWeek = 0;
    var byAssignee = {}, byPriority = {}, bySection = {};

    items.forEach(function (x) {
      var t = x.task;
      if (t.completed) done++;
      else {
        if (t.dueOn && t.dueOn < td) overdue++;
        if (t.dueOn && t.dueOn >= td && t.dueOn <= addDays(td, 7)) dueWeek++;
        if (isBlocked(t.id)) blocked++;
      }
      var a = t.assigneeId || '';
      byAssignee[a] = byAssignee[a] || { total: 0, done: 0 };
      byAssignee[a].total++;
      if (t.completed) byAssignee[a].done++;

      byPriority[t.priority] = (byPriority[t.priority] || 0) + 1;
      bySection[x.membership.sectionId] = (bySection[x.membership.sectionId] || 0) + 1;
    });

    return {
      total: total, done: done, open: total - done,
      overdue: overdue, blocked: blocked, dueWeek: dueWeek,
      percent: total ? Math.round(done * 100 / total) : 0,
      byAssignee: byAssignee, byPriority: byPriority, bySection: bySection
    };
  }

  /* ---------- users / settings ---------- */

  /** เพิ่มรายชื่อไว้ล่วงหน้า เพื่อมอบหมายงานได้ก่อนเจ้าตัวล็อกอินครั้งแรก
   *
   *  ถ้าส่ง id มาด้วย (ได้จากสมุดรายชื่อ Microsoft) รายการนี้จะเชื่อมกับ
   *  ตอนเจ้าตัวล็อกอินจริงโดยอัตโนมัติ ไม่เกิดรายการซ้ำ
   *  หมายเหตุ: การเพิ่มที่นี่ไม่ได้ให้สิทธิ์เข้าถึงข้อมูล ต้องเพิ่มเข้าไซต์ SharePoint ด้วย */
  /* Sprint 1B — อีเมลคือตัวที่ใช้จับคู่ตอนเจ้าตัวล็อกอินจริง ซ้ำกันเมื่อไหร่จะได้สองรายการของคนเดียว
   * งานกระจายไปคนละรายการ และไม่รู้ว่ารายการไหนคือตัวจริง จึงต้องไม่ซ้ำ (ไม่สนตัวพิมพ์เล็กใหญ่) */
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  /** ปัญหาของอีเมลนี้ คืน null ถ้าใช้ได้ หรือ { key, params } ให้หน้าจอแปลเอง (ว่าง = ไม่บังคับ) */
  function emailProblem(email, exceptId) {
    var e = String(email || '').trim().toLowerCase();
    if (!e) return null;
    if (!EMAIL_RE.test(e)) return { key: 'รูปแบบอีเมลไม่ถูกต้อง', params: null };
    var dup = db.users.filter(function (u) {
      return u.id !== exceptId && String(u.email || '').trim().toLowerCase() === e;
    })[0];
    return dup ? { key: 'อีเมลนี้มีอยู่แล้วในรายชื่อ ({name})', params: { name: dup.name } } : null;
  }

  function addUser(attrs) {
    if (!adminOnly()) return null;
    var id = attrs.id || uid('u');
    var existing = user(id);
    if (existing && !existing.removed) return existing;          // เลือกคนเดิมซ้ำ ไม่ต้องเพิ่มอีก
    if (emailProblem(attrs.email, id)) return null;   // Sprint 1B — ด่านสุดท้าย หน้าจอเตือนก่อนแล้ว
    attrs.email = String(attrs.email || '').trim();
    var u = {
      id: id, name: attrs.name, email: attrs.email || '',
      color: PALETTE[db.users.length % PALETTE.length],
      role: ROLE_CAPS[attrs.role] ? attrs.role : 'member',
      lastSeenAt: null
    };
    snapshot('เพิ่มสมาชิก');
    /* D10 — ผู้ดูแลเพิ่มคนที่เคยลบกลับมา (รหัสเดิมหรืออีเมลเดิม) = ยกเลิกการห้ามเข้า */
    var em = attrs.email.toLowerCase();
    if (db.removedUsers) db.removedUsers = db.removedUsers.filter(function (r) {
      return !(r && r.kind === 'removed' && (r.id === id || (em && String(r.email || '').toLowerCase() === em)));
    });
    db.users.push(u);
    audit("user.add", u.name, '{email} · บทบาท {role}', { email: u.email, role: u.role }, u.id);
    commit();
    return u;
  }

  function removeUser(id) {
    if (!adminOnly()) return false;
    if (id === db.currentUserId) return false;
    var u = user(id);
    if (!u) return false;
    if (lastActiveAdmin(u)) return false;   // ต้องเหลือผู้ดูแลไว้เสมอ
    snapshot('ลบสมาชิก');
    /* ตรวจรอบ 2 D10 — เดิมล้างแค่ผู้รับผิดชอบ ผู้ติดตาม ไลก์ การแจ้งเตือน และข้อมูลส่วนตัว
     * สิทธิ์ในโปรเจกต์ (projectMembers) สมาชิกทีม ผู้อนุมัติ เจ้าของ ฯลฯ ยังค้าง และล็อกอินกลับมาด้วยรหัสเดิม (u_+oid) ได้สิทธิ์คืนทันที
     * ตอนนี้ล้างทุกที่ (scrubUserRefs) และจดลง removedUsers — ตัวซิงก์ไม่ยอมให้รหัสนี้เข้าอีกจนกว่าผู้ดูแลจะเพิ่มกลับ */
    scrubUserRefs(db, (function () { var o = {}; o[id] = true; return o; })(), db.currentUserId);
    db.removedUsers = (db.removedUsers || []).filter(function (r) { return r && r.id !== id; });
    db.removedUsers.push({ id: id, kind: 'removed', name: u.name || '', email: u.email || '', at: new Date().toISOString(), by: db.currentUserId });
    db.users = db.users.filter(function (x) { return x.id !== id; });
    audit("user.remove", u.name, u.email, null, id);
    commit();
    return true;
  }

  /* สลับผู้ใช้ (ทดสอบ) — ใช้ได้เฉพาะโหมดเครื่องเดียว
   * โหมดทีมตัวตนมาจากบัญชีที่ล็อกอินเท่านั้น (D1) จะสลับเป็นคนอื่นจากคอนโซลไม่ได้ */
  /* ตรวจความปลอดภัย M2 — ใช้ได้เฉพาะโหมดเครื่องเดียว/เดโม: ไม่มีตัวตนจากบัญชี ไม่ใช่โหมดทีม และไม่ได้ล็อกอินค้างอยู่
   * (ช่วงก่อนตัวซิงก์เริ่มก็ยังนับว่าล็อกอินแล้ว) และตามกติกา "ดูในมุมของคนอื่น" เดียวกับหน้าจอ:
   * สลับไปบัญชีที่บทบาทสูงกว่าตัวเองไม่ได้ ยกเว้นกลับบัญชีต้นทาง (จำไว้ในหน่วยความจำ + sessionStorage ที่หน้าจอใช้) */
  var ROLE_RANK = { viewer: 1, guest: 2, member: 3, admin: 4 };
  var viewAsFrom = null;
  function viewAsOrigin() {
    if (viewAsFrom) return viewAsFrom;
    try { return global.sessionStorage ? global.sessionStorage.getItem('orbit.viewAs') : null; } catch (e) { return null; }
  }
  function signedIn() {
    try { return !!(global.OrbitAuth && global.OrbitAuth.profile && global.OrbitAuth.profile()); } catch (e) { return false; }
  }
  function setCurrentUser(id) {
    if (identity || isTeamMode() || signedIn()) return false;
    if (!user(id)) return false;
    var cur = db.currentUserId, origin = viewAsOrigin();
    var rk = function (u) { var x = user(u); return x && x.active !== false ? (ROLE_RANK[x.role || 'member'] || 0) : 0; };
    if (id !== origin && rk(id) > rk(cur)) return false;
    if (!viewAsFrom) viewAsFrom = origin || cur;
    if (id === viewAsFrom) viewAsFrom = null;
    db.currentUserId = id;
    commit();
    return true;
  }

  /** รับตัวตนจากบัญชีบริษัท เพิ่มถ้ายังไม่มี แล้วตั้งเป็นผู้ใช้ปัจจุบัน */
  /* ตรวจเทคนิค D11 — ย้ายทุกการอ้างอิงจากรหัสคนเก่าไปรหัสใหม่ทั้งเอกสาร (ผู้รับผิดชอบ ผู้ติดตาม สมาชิกโปรเจกต์/ทีม
   * ผู้อนุมัติ เจ้าของ หัวหน้า ค่าฟิลด์คน การกล่าวถึงในข้อความ ข้อมูลส่วนตัว ฯลฯ) แล้วรวมรายชื่อที่ซ้ำเหลือคนเดียว
   * รหัสแบบ uid() ยาวและสุ่ม แทนแบบสตริงย่อยได้ปลอดภัย (ครอบคลุม @[ชื่อ](u_…) ในข้อความ) รหัสสั้นแทนเฉพาะที่ตรงทั้งค่า */
  function rekeyUser(oldId, newId) {
    if (!oldId || !newId || oldId === newId) return false;
    var s = JSON.stringify(db);
    s = /^u_[a-z0-9]+_[a-z0-9]{4,}$/i.test(oldId) ? s.split(oldId).join(newId)
      : s.split('"' + oldId + '"').join('"' + newId + '"');
    var next = JSON.parse(s), keep = null, out = [];
    next.users.forEach(function (x) {
      if (!x || x.id !== newId) { out.push(x); return; }
      if (!keep) { keep = x; out.push(x); return; }
      /* มีทั้งตัวจริง (เคยล็อกอิน) และตัวที่เพิ่มไว้ล่วงหน้า — เก็บตัวที่เคยล็อกอิน เติมช่องที่ขาดจากอีกตัว */
      var real = keep.lastSeenAt ? keep : x, other = real === keep ? x : keep;
      Object.keys(other).forEach(function (k) { if (real[k] == null || real[k] === '') real[k] = other[k]; });
      out[out.indexOf(keep)] = real;
      keep = real;
    });
    next.users = out;
    db = next;
    dropIndex();
    return true;
  }

  function adoptIdentity(p) {
    if (!p || !p.id) return null;
    /* D11 — คนที่ผู้ดูแลเพิ่มไว้ล่วงหน้าด้วยอีเมล (รหัสสุ่ม ยังไม่เคยล็อกอิน) พอเจ้าตัวล็อกอินด้วย Microsoft
     * ต้องเป็นคนเดียวกัน ไม่ใช่สร้างคนใหม่ที่อีเมลซ้ำ ไม่งั้นงานที่มอบไว้ล่วงหน้าไม่โผล่ใน "งานของฉัน" */
    var em = String(p.email || '').trim().toLowerCase();
    var placeholders = em ? db.users.filter(function (x) {
      return x && x.id !== p.id && !x.lastSeenAt && !x.authBy && !x.sample && String(x.email || '').trim().toLowerCase() === em;
    }) : [];
    placeholders.forEach(function (ph) {
      rekeyUser(ph.id, p.id);
      audit('user.merge', p.name || p.email, ph.id + ' → ' + p.id, null, p.id);
    });
    var u = user(p.id);
    if (!u) {
      u = { id: p.id, name: p.name || p.email, email: p.email || '',
            color: PALETTE[db.users.length % PALETTE.length], role: null, lastSeenAt: null };
      db.users.push(u);
    } else {
      if (p.name) u.name = p.name;
      if (p.email) u.email = p.email;
    }
    var _outside = false;
    if (!u.role) {
      /* คนแรกที่ล็อกอินจริงได้เป็นผู้ดูแล ตรงกับขั้นตอนที่ให้ฝ่าย IT เข้าก่อน
       * นับเฉพาะคนที่เคยล็อกอิน (มี lastSeenAt) ผู้ใช้ตัวอย่างไม่นับ */
      var hasRealAdmin = db.users.some(function (x) {
        return x.id !== u.id && x.role === 'admin' && x.lastSeenAt;
      });
      /* adm-share D — ตั้งโดเมนอีเมลของบริษัทไว้ คนนอกโดเมนได้บทบาทบุคคลภายนอก (ไม่ตั้ง = สมาชิกเหมือนเดิม) */
      u.role = hasRealAdmin ? firstLoginRole(u.email) : 'admin';
      _outside = hasRealAdmin && u.role === 'guest';
    }
    /* L4 — ไฟล์กลางไม่มีผู้ดูแลที่ใช้งานอยู่เลย (เช่นถูกลด/ปิดหมด): ทางกู้คือยกคนที่ล็อกอินอยู่ตอนนี้
     * แต่ไม่ทำเงียบ ๆ — ลงบันทึก user.admin-recover และการแจ้งเตือนสิทธิ์ให้ผู้ดูแลเห็น */
    if (u.active !== false && u.role !== 'admin' &&
        !db.users.some(function (x) { return x.role === 'admin' && x.active !== false; })) {
      var fromRole = u.role || 'member';
      u.role = 'admin';
      recordAdminRecovery(db, u, !u.lastSeenAt ? 'first-login' : 'login', fromRole);
    }
    var _first = !u.lastSeenAt;
    u.lastSeenAt = new Date().toISOString();
    identity = u.id;                   // D1 — ตัวตนของเครื่องนี้ ไม่ถูกไฟล์กลางเขียนทับ
    db.currentUserId = u.id;
    u.authBy = "microsoft";
    /* ผู้ทำกับเป้าหมายเป็นคนเดียวกัน จึงไม่ต้องใส่ชื่อซ้ำ */
    if (_outside) {
      audit('auth.first-login', null, '{email} · อีเมลไม่อยู่ในโดเมนของบริษัท จึงเป็นบุคคลภายนอก', { email: u.email }, u.id);
      notifyOnly(null, db.users.filter(function (x) { return x.id !== u.id && x.role === 'admin' && x.active !== false; })
        .map(function (x) { return x.id; }),
        '{name} ({email}) เข้าระบบครั้งแรกเป็นบุคคลภายนอก เพราะอีเมลไม่อยู่ในโดเมนของบริษัท', 'access',
        { name: u.name, email: u.email }, false, { route: 'admin' });
    } else audit(_first ? "auth.first-login" : "auth.login", null, u.email, null, u.id);
    commit();
    return u;
  }


  /* ---------- สิทธิ์รายโปรเจกต์ ----------
   *
   * เจตนาเดียวกับที่ Asana ทำ คือแยกสองชั้น
   *   บทบาทระดับองค์กร  คุมว่าเข้าหน้าผู้ดูแลได้ไหม สร้างโปรเจกต์ได้ไหม
   *   สิทธิ์รายโปรเจกต์  คุมว่าเห็นโปรเจกต์ไหน และทำอะไรกับมันได้
   *
   * visibility = org      พนักงานทุกคนเห็น (ค่าเริ่มต้น)
   *            = private  เห็นเฉพาะคนที่อยู่ในรายชื่อสมาชิกโปรเจกต์
   * locked = true         สมาชิกเชิญคนเพิ่มเองไม่ได้ ต้องให้ผู้ดูแลระบบทำ
   *
   * ย้ำอีกครั้ง: ในเวอร์ชันที่ทำงานในเบราว์เซอร์ นี่คือการจัดระเบียบหน้าจอ
   * ไม่ใช่การบังคับสิทธิ์จริง ของจริงจะบังคับที่ API เมื่อย้ายไปฐานข้อมูลแล้ว
   */
  var PROJECT_ACCESS = [
    { id: 'admin',   label: 'ผู้ดูแลโปรเจกต์', /* ลบโปรเจกต์เป็นสิทธิ์ 'manage' ของผู้ดูแลระบบเท่านั้น (NEEDS ใน main.js) ผู้ดูแลโปรเจกต์ลบไม่ได้ คำอธิบายต้องไม่สัญญาเกินจริง */
      desc: 'จัดการสมาชิกและสิทธิ์ในโปรเจกต์ได้ (การลบโปรเจกต์เป็นของผู้ดูแลระบบ)' },
    { id: 'edit',    label: 'แก้ไขได้',        desc: 'สร้างและแก้งาน จัดโครงสร้างโปรเจกต์ได้' },
    { id: 'comment', label: 'แสดงความเห็นได้', desc: 'ดูและแสดงความเห็นได้ แต่แก้งานไม่ได้' },
    { id: 'view',    label: 'ดูได้อย่างเดียว',    desc: 'เปิดดูได้ แก้งานและแสดงความเห็นไม่ได้' }
  ];
  var ACCESS_RANK = { view: 1, comment: 2, edit: 3, admin: 4 };

  function projectMembers(projectId) {
    return (db.projectMembers || []).filter(function (m) { return m.projectId === projectId; });
  }

  /** สิทธิ์ของคนหนึ่งในโปรเจกต์หนึ่ง คืน null ถ้าไม่มีสิทธิ์เห็นเลย */
  function projectAccess(projectId, userId) {
    var uid = userId || db.currentUserId;
    /* จำคำตอบไว้ในดัชนี ฟังก์ชันนี้ถูกเรียกหนึ่งครั้งต่อหนึ่งงานเวลากรองสิทธิ์
     * ทั้งที่คำตอบขึ้นกับแค่คู่ (คน, โปรเจกต์) ซึ่งมีไม่กี่ร้อยคู่ */
    var i = index();
    var key = uid + '|' + projectId;
    if (key in i.access) return i.access[key];
    var v = computeAccess(projectId, uid, i);
    i.access[key] = v;
    return v;
  }

  function computeAccess(projectId, uid, i) {
    var u = i.user[uid];
    if (!u || u.active === false) return null;

    var p = i.project[projectId];
    if (!p) return null;

    if (u.role === 'admin') return 'admin';        // ผู้ดูแลระบบเห็นทุกโปรเจกต์

    var byProj = i.pmByProject[projectId];
    var m = byProj && byProj[uid];
    /* 4a — โปรเจกต์ที่แชร์ให้ทีม: สมาชิกทีมได้สิทธิ์ตามที่ตั้งไว้ บวกเพิ่มจากสิทธิ์เดิม (เอาระดับสูงสุด แบบ Asana) */
    var ta = null;
    (p.teams || []).forEach(function (s) {
      var tm = i.teamMem[s.id];
      if (tm && tm[uid] && (!ta || (ACCESS_RANK[s.access] || 0) > (ACCESS_RANK[ta] || 0))) ta = s.access;
    });

    /* ด่านแรก เห็นโปรเจกต์นี้ไหม
     * โปรเจกต์ปิดต้องเป็นสมาชิกเท่านั้น ส่วนบุคคลภายนอกต้องถูกเชิญเป็นรายโปรเจกต์เสมอ
     * แม้เป็นโปรเจกต์ที่เปิดให้ทั้งองค์กรก็ยังไม่เห็น (ถูกเชิญเข้าทีมที่ได้รับแชร์ = ถูกเชิญ) */
    if (!m && !ta && (p.visibility === 'private' || u.role === 'guest')) return null;

    /* ด่านสอง เห็นแล้วทำอะไรได้
     * "ดูอย่างเดียว" เป็นเพดาน ไม่ใช่ค่าเริ่มต้น ถูกเชิญมาด้วยสิทธิ์ edit ก็ยังแก้ไม่ได้
     * ตรงกับ ROLE_CAPS ที่ can() ใช้ และกับ fn_VisibleProjects ฝั่งฐานข้อมูล */
    if (u.role === 'viewer') return 'view';

    var best = m ? m.access : ((p.visibility === 'private' || u.role === 'guest') ? null : 'edit');
    if (ta && (!best || (ACCESS_RANK[ta] || 0) > (ACCESS_RANK[best] || 0))) best = ta;
    /* ตรวจความปลอดภัย M1 — บุคคลภายนอกไม่มี 'structure' จึงเป็นผู้ดูแลโปรเจกต์ไม่ได้ เพดานคือ "แก้ไขได้"
     * เดิมถูกตั้งเป็นผู้ดูแลโปรเจกต์แล้วเปิดโปรเจกต์ปิดให้ทั้งองค์กร/เพิ่มคน/ตอบคำขอสิทธิ์ได้ */
    if (u.role === 'guest' && best === 'admin') best = 'edit';
    return best;
  }

  /** เพดานสิทธิ์รายโปรเจกต์ตามบทบาทองค์กร (หน้าจอใช้ซ่อนระดับที่ให้ไม่ได้) */
  function accessCap(userId) {
    var r = role(userId);
    return r === 'viewer' ? 'view' : r === 'guest' ? 'edit' : 'admin';
  }

  /** โปรเจกต์ที่คนนี้เห็นได้ ใช้แทน activeProjects ทุกที่ที่แสดงรายการ */
  function visibleProjects(userId) {
    return db.projects.filter(function (p) {
      return !p.archived && projectAccess(p.id, userId);
    });
  }

  /** มีสิทธิ์ระดับที่ต้องการในโปรเจกต์นี้ไหม */
  function canInProject(projectId, needed) {
    /* 4a — ประกาศของพอร์ตโฟลิโอ/ทีมใช้ตัววาดเดียวกับโปรเจกต์ จึงตอบสิทธิ์ของ "เจ้าของประกาศ" ตรงนี้ */
    if (/^(pf|tm)_/.test(String(projectId || ''))) return hostCan(projectId, needed);
    var a = projectAccess(projectId);
    if (!a) return false;
    return (ACCESS_RANK[a] || 0) >= (ACCESS_RANK[needed] || 0);
  }

  function setProjectVisibility(projectId, visibility) {
    var p = project(projectId);
    /* ด่านเดียวกับปุ่มในหน้าต่างสมาชิก (ผู้ดูแลระบบ/ผู้ดูแลโปรเจกต์) — เปิดโปรเจกต์ปิดให้ทั้งองค์กร
     * ก็คือการให้ทุกคนเห็น จึงต้องผ่านด่านเดียวกับการเพิ่มสมาชิก */
    if (!p || !canAddMembers(projectId)) return false;
    /* adm-share C — เดิมกดครั้งเดียวคนที่ทำงานอยู่ (ผู้รับผิดชอบ ผู้ติดตาม คนที่เพิ่งแก้) หลุดออกจากโปรเจกต์ทันที
     * ตอนนี้เพิ่มเขาเป็นสมาชิก "แก้ไขได้" (ไม่เกินเพดานของบทบาท) ในจุดย้อนกลับเดียวกับการเปลี่ยน หน้าจอถามยืนยันก่อน */
    var keep = visibility === 'private' && p.visibility !== 'private' ? privatizePlan(projectId) : [];
    snapshot('เปลี่ยนความเป็นส่วนตัว');
    p.visibility = visibility === 'private' ? 'private' : 'org';
    /* แต่ละคนลงบันทึก project.member (ref pm:โปรเจกต์|คน) — เครื่องอื่นจะเห็นว่ามีบันทึกรองรับ ไม่ขึ้นการแจ้งเตือนสิทธิ์ */
    keep.forEach(function (x) {
      setMemberRaw(projectId, x.user.id, x.access);
      audit('project.member', p.name, x.user.name + ' → ' + x.access, null, 'pm:' + projectId + '|' + x.user.id);
    });
    /* ปิดโปรเจกต์แล้วต้องมีผู้ดูแลโปรเจกต์อย่างน้อยหนึ่งคน (เดิมดูแค่ว่ามีสมาชิกไหม — มีแต่คนทำงานระดับแก้ไขได้ก็ไม่มีใครจัดการสมาชิกได้)
     * ไม่มี = เพิ่มคนกดเป็นผู้ดูแล ลงบันทึก project.member ให้เครื่องอื่นเห็นว่ามีบันทึกรองรับ */
    if (p.visibility === 'private' && !projectMembers(projectId).some(function (m) {
      var mu = user(m.userId);
      return m.access === 'admin' && mu && mu.active !== false && mu.role !== 'guest' && mu.role !== 'viewer';
    })) {
      var meU = user(db.currentUserId);
      setMemberRaw(projectId, db.currentUserId, 'admin');
      if (meU) audit('project.member', p.name, meU.name + ' → admin', null, 'pm:' + projectId + '|' + db.currentUserId);
    }
    audit('project.visibility', p.name,
      p.visibility !== 'private' ? 'เปลี่ยนเป็นเปิดให้ทั้งองค์กร'
        : keep.length ? 'เปลี่ยนเป็นโปรเจกต์ปิด · เพิ่มคนที่ทำงานอยู่ {n} คนเป็นสมาชิก' : 'เปลี่ยนเป็นโปรเจกต์ปิด',
      keep.length ? { n: keep.length } : null, projectId);
    commit();
    return true;
  }

  /* Sprint 3 — ภาษาเริ่มต้นขององค์กร (ผู้ดูแลระบบตั้ง) ใช้กับคนที่ยังไม่เคยเลือกภาษาเอง ค่าของแต่ละคนยังชนะเสมอ */
  function setOrgLang(lang) {
    if (!isAdmin() || (lang !== 'th' && lang !== 'en')) return false;
    snapshot('ตั้งภาษาเริ่มต้น');
    db.settings = db.settings || {};
    db.settings.orgLang = lang;
    audit('settings.orgLang', lang === 'en' ? 'English' : 'ไทย');
    commit();
    return true;
  }

  /* Sprint 3 — ค่าเริ่มต้นความเป็นส่วนตัวของโปรเจกต์ใหม่ทั้งองค์กร (ผู้ดูแลระบบตั้ง) 'private' = ช่อง "ใครเห็น" ในหน้าสร้างโปรเจกต์เริ่มที่ปิด
   * คนสร้างยังเลือกเองได้ทุกครั้ง ไม่แตะโปรเจกต์ที่มีอยู่แล้ว */
  function setOrgPrivacy(v) {
    if (!isAdmin() || (v !== 'org' && v !== 'private')) return false;
    snapshot('ตั้งความเป็นส่วนตัวเริ่มต้น');
    db.settings = db.settings || {};
    db.settings.orgPrivacy = v;
    audit('settings.orgPrivacy', v === 'private' ? 'ปิด' : 'เปิดให้ทั้งองค์กร');
    commit();
    return true;
  }

  function setProjectLocked(projectId, locked) {
    var p = project(projectId);
    if (!p) return false;
    /* ตรวจความปลอดภัย M2 — เดิมไม่มีด่านเลย ใครเรียกจากคอนโซลก็ปลดล็อกได้ (ตรงกับ NEEDS 'toggle-lock' = manage) */
    if (!adminOnly()) return false;
    snapshot(locked ? 'ล็อกโปรเจกต์' : 'ปลดล็อกโปรเจกต์');
    p.locked = !!locked;
    audit(locked ? 'project.lock' : 'project.unlock', p.name, null, null, projectId);
    commit();
    return true;
  }

  /* ทางภายในที่ตรวจสิทธิ์ของตัวเองมาแล้ว (ตอบคำขอ ถามก่อนมอบงาน โอนงาน สร้างโปรเจกต์) — ไม่ snapshot/commit/audit
   * ตรวจความปลอดภัย M2 — เดิมเป็นพารามิเตอร์ quiet ของ Store.setProjectMember ที่ส่งออกไป เรียกจากคอนโซลข้ามด่านได้ */
  function setMemberRaw(projectId, userId, access) {
    if (!ACCESS_RANK[access]) return false;
    if (access === 'admin' && role(userId) === 'guest') access = 'edit';     // M1 — เพดานของบุคคลภายนอก
    db.projectMembers = db.projectMembers || [];
    var m = db.projectMembers.filter(function (x) {
      return x.projectId === projectId && x.userId === userId;
    })[0];
    if (m) m.access = access;
    else db.projectMembers.push({ projectId: projectId, userId: userId, access: access });
    dropIndex();
    return true;
  }

  /** ผู้ดูแลโปรเจกต์คนสุดท้ายของโปรเจกต์ปิด — ถอด/ลดสิทธิ์แล้วจะไม่มีใครจัดการสมาชิกได้ */
  function lastProjectAdmin(projectId, userId) {
    var p = project(projectId);
    if (!p || p.visibility !== 'private') return false;
    var list = projectMembers(projectId);
    var me0 = list.filter(function (m) { return m.userId === userId; })[0];
    if (!me0 || me0.access !== 'admin') return false;
    return !list.some(function (m) { return m.userId !== userId && m.access === 'admin'; });
  }

  /** ตั้งสิทธิ์ในโปรเจกต์จากหน้าต่างสมาชิก — ต้องผ่านด่าน canAddMembers ที่ชั้นข้อมูล ไม่พึ่งปุ่มบนจออย่างเดียว */
  function setProjectMember(projectId, userId, access) {
    if (!ACCESS_RANK[access] || !user(userId)) return false;
    if (!canAddMembers(projectId)) return false;
    if (access !== 'admin' && lastProjectAdmin(projectId, userId)) return false;     // L3
    var p = project(projectId), u = user(userId);
    snapshot('ตั้งสิทธิ์ในโปรเจกต์');
    setMemberRaw(projectId, userId, access);
    audit('project.member', (p ? p.name : projectId),
      (u ? u.name : userId) + ' → ' + (u.role === 'guest' && access === 'admin' ? 'edit' : access), null, 'pm:' + projectId + '|' + userId);
    commit();
    return true;
  }

  /** ถอดคนออกจากโปรเจกต์ — ห้ามเหลือศูนย์ผู้ดูแลโปรเจกต์ในโปรเจกต์ปิด */
  function removeProjectMember(projectId, userId) {
    var p = project(projectId);
    var list = projectMembers(projectId);
    var target = list.filter(function (m) { return m.userId === userId; })[0];
    if (!target || !canAddMembers(projectId)) return false;
    if (lastProjectAdmin(projectId, userId)) return false;
    snapshot('ถอดสมาชิกออกจากโปรเจกต์');
    db.projectMembers = db.projectMembers.filter(function (m) {
      return !(m.projectId === projectId && m.userId === userId);
    });
    /* ถอดแล้วเข้าโปรเจกต์ไม่ได้อีก (โปรเจกต์ปิด/บุคคลภายนอก) — บทบาทในโปรเจกต์ของเขาไม่มีความหมายแล้ว
     * เดิมภาพรวมยังโชว์ "Piti – ทีมขาย" เหมือนยังอยู่ ลบในจุดย้อนกลับเดียวกัน (ย้อนกลับแล้วบทบาทกลับมา) */
    dropIndex();
    if (p && p.roles && p.roles[userId] && !projectAccess(projectId, userId)) delete p.roles[userId];
    var u = user(userId);
    audit('project.member-remove', (p ? p.name : projectId), u ? u.name : userId, null, 'pm:' + projectId + '|' + userId);
    commit();
    return true;
  }
  /* ---------- สิทธิ์ ----------
   *
   * ย้ำให้ชัด: นี่คือการจัดระเบียบในหน้าจอ ไม่ใช่การบังคับสิทธิ์จริง
   * แอปทำงานในเบราว์เซอร์ ใครเปิดเครื่องมือพัฒนาก็แก้บทบาทตัวเองได้
   * สิ่งที่บังคับได้จริงคือสิทธิ์บนไซต์ SharePoint (Edit เทียบกับ Read)
   * ซึ่ง Microsoft เป็นคนตรวจให้ ไม่ใช่โค้ดชุดนี้
   */
  var ROLES = [
    /* จัดการองค์กร — ชื่อและคำอธิบายตามที่เจ้าของระบบเลือก (บทบาทในองค์กร = เพดาน สิทธิ์ในโปรเจกต์ไม่เกินนี้) */
    { id: 'admin',   label: 'ผู้ดูแลระบบ',
      desc: 'จัดการสมาชิก ทีม และเห็นทุกโปรเจกต์ รวมโปรเจกต์ส่วนตัว' },
    { id: 'member',  label: 'สมาชิก',
      desc: 'สร้างโปรเจกต์ได้ ทำงานได้ตามสิทธิ์ที่ได้ในแต่ละโปรเจกต์' },
    { id: 'guest',   label: 'บุคคลภายนอก',
      desc: 'เห็นเฉพาะโปรเจกต์ที่ถูกเชิญ สร้างโปรเจกต์ไม่ได้' },
    { id: 'viewer',  label: 'ผู้ชม',
      desc: 'เปิดดูโปรเจกต์ที่เข้าถึงได้ แก้และแสดงความเห็นไม่ได้ แม้ถูกเชิญด้วยสิทธิ์แก้ไข' }
  ];

  /* บทบาทองค์กรเป็น "เพดาน" ไม่ใช่ค่าเริ่มต้น สิทธิ์รายโปรเจกต์ยกให้เกินเพดานไม่ได้
   * guest  ทำงานได้เท่า member แต่ไม่มี structure จึงสร้างหรือแก้โครงสร้างโปรเจกต์ไม่ได้
   *        และเห็นเฉพาะโปรเจกต์ที่ถูกเชิญ ดูที่ projectAccess
   * viewer ไม่มี cap ใดเลย จึงแก้ไม่ได้แม้ถูกเชิญเข้าโปรเจกต์ด้วยสิทธิ์ edit
   *
   * ชุดนี้ต้องตรงกับ ck_users_role ใน db/schema.sql เสมอ */
  var ROLE_CAPS = {
    admin:   ['manage', 'structure', 'write', 'comment'],
    member:  ['structure', 'write', 'comment'],
    guest:   ['write', 'comment'],
    viewer:  []
  };

  function role(userId) {
    var u = user(userId || db.currentUserId);
    return (u && u.role) || 'member';
  }

  /**
   * cap: 'manage' | 'structure' | 'write' | 'comment'
   * taskId: ใส่มาเมื่อเป็นการแก้งานชิ้นใดชิ้นหนึ่ง
   *
   * ต้องผ่านสองด่าน — บทบาทระดับองค์กร แล้วจึงสิทธิ์ของโปรเจกต์ที่งานนั้นอยู่
   * ถ้างานอยู่หลายโปรเจกต์ ผ่านโปรเจกต์ใดโปรเจกต์หนึ่งก็พอ
   * เป็นกติกาเดียวกับที่ Asana ใช้ คือได้สิทธิ์สูงสุดเท่าที่มีทางใดทางหนึ่ง
   */
  function can(cap, taskId) {
    if (!isActive()) return false;
    var caps = ROLE_CAPS[role()] || [];
    if (caps.indexOf(cap) < 0) return false;

    if (taskId && (cap === 'write' || cap === 'comment')) {
      var need = cap === 'comment' ? 'comment' : 'edit';
      /* งานย่อยไม่ได้ผูกกับโปรเจกต์เอง ใช้สิทธิ์ของงานต้นทาง (เดิมงานย่อยทุกชิ้นแก้ได้หมด
       * แม้อยู่ในโปรเจกต์ที่เราดูได้อย่างเดียว) งานต้นทางไม่อยู่โปรเจกต์ไหน = งานส่วนตัว
       * แก้ได้เฉพาะคู่กรณีของงานนั้นหรือของงานต้นทาง */
      var tk = task(taskId);
      var root = tk ? rootOf(tk) : null;
      var ms = root ? (index().memByTask[root.id] || []) : [];
      if (!ms.length) {
        return isTaskParticipant(taskId) || (!!root && root.id !== taskId && isTaskParticipant(root.id));
      }

      var reachable = ms.filter(function (m) { return !!projectAccess(m.projectId); });
      /* ไม่ได้เป็นสมาชิกโปรเจกต์ไหนเลย แต่ถูกมอบหมายงานนี้มาโดยตรง
       * ให้แก้งานของตัวเองได้ ไม่งั้นจะเห็นงานแต่ติ๊กว่าเสร็จไม่ได้ (คู่กับ canSeeTask)
       * ถ้าเป็นสมาชิกโปรเจกต์อยู่แล้ว ให้ยึดระดับสิทธิ์ในโปรเจกต์เป็นหลัก
       * ไม่งั้นคนระดับ "ดูอย่างเดียว" จะแก้ได้ทันทีที่ถูกมอบหมายงาน */
      if (!reachable.length) return isTaskParticipant(taskId);
      return reachable.some(function (m) { return canInProject(m.projectId, need); });
    }
    return true;
  }

  /** กดอนุมัติ/ขอแก้/ปฏิเสธได้ไหม
   *
   * Sprint 1B — ผู้อนุมัติคือผู้รับผิดชอบงานคนเดียวเท่านั้น แบบเดียวกับ Asana
   * เดิมให้ทุกคนที่แก้โปรเจกต์ได้กดแทนได้ ผลคือสมาชิกธรรมดากด "อนุมัติ" งานที่ขอให้คนอื่นอนุมัติ
   * โดยไม่มีอะไรเตือน การอนุมัติจึงไม่มีความหมาย ถ้าผู้อนุมัติไม่อยู่ ให้เปลี่ยนผู้อนุมัติ (ผู้รับผิดชอบ)
   * ซึ่งทิ้งร่องรอยในประวัติ แทนการกดแทนกันเงียบ ๆ
   * ยังไม่มีผู้อนุมัติ = ยังไม่มีใครกดได้ ต้องเลือกผู้อนุมัติก่อน (กันคนขออนุมัติให้ตัวเอง) */
  function canApprove(taskId) {
    var t = task(taskId);
    if (!isApproval(t)) return false;
    if (!can('write')) return false;                   // ดูอย่างเดียว/ปิดบัญชี กดอะไรไม่ได้เลย
    return approverIds(t).indexOf(db.currentUserId) >= 0;     // Sprint 4c - ผู้อนุมัติหลายคน
  }

  /** Sprint 4c - ผู้อนุมัติของงาน: หลายคนเก็บใน t.approvers (คนแรก = ผู้รับผิดชอบ) งานเก่าไม่มีฟิลด์นี้ = ผู้รับผิดชอบคนเดียว */
  function approverIds(t) {
    if (!t) return [];
    var a = (t.approvers || []).filter(function (u) { return user(u); });
    return a.length ? a : (t.assigneeId ? [t.assigneeId] : []);
  }

  /** ข้อความแจ้งคนที่เพิ่งได้รับงาน — งานขออนุมัติบอกว่า "ขออนุมัติจากคุณ" */
  function assignKey(isApproval) {
    return isApproval ? 'ขออนุมัติ “{t}” จากคุณ' : 'มอบหมายงาน “{t}” ให้คุณ';
  }

  /** ผลอนุมัติที่ถือว่า "ตัดสินแล้ว" — งานปิดเองเหมือน Asana (ขอแก้ไขยังเปิดอยู่ รอส่งใหม่) */
  function approvalDecided(v) { return v === 'approved' || v === 'rejected'; }

  /** ส่งขออนุมัติอีกครั้งได้ไหม — คนขอ (คนสร้างงาน) หรือคนที่แก้งานนี้ได้ แต่ไม่ใช่ผู้อนุมัติเอง
   *  ใช้หลังผู้อนุมัติ "ขอแก้ไข" เดิมคนขอไม่มีทางส่งกลับไปให้ดูใหม่เลย ต้องไปตามกันนอกระบบ */
  function canResubmit(taskId) {
    var t = task(taskId);
    if (!isApproval(t) || t.approval !== 'changes') return false;
    if (!can('write')) return false;
    if (t.assigneeId === db.currentUserId) return false;
    return t.createdBy === db.currentUserId || can('write', taskId);
  }

  function resubmitApproval(taskId) {
    if (!canResubmit(taskId)) return denied('approval');
    var t = task(taskId);
    snapshot('ส่งขออนุมัติอีกครั้ง');
    /* ไม่ผ่าน updateTask เพราะข้อความแจ้งต้องถึงผู้อนุมัติ ("ขออนุมัติจากคุณ")
     * ไม่ใช่ถึงคนขอแบบผลอนุมัติทั่วไป */
    t.approval = 'pending'; t.approvalVotes = {};
    if (t.completed) { t.completed = false; t.completedAt = null; t.completedBy = null; }
    var apvIds = approverIds(t);
    log(taskId, 'ส่งงานนี้ขออนุมัติอีกครั้ง', null, apvIds);
    if (apvIds.length) notifyOnly(taskId, apvIds, 'ส่ง “{t}” ขออนุมัติจากคุณอีกครั้ง', 'assigned', { t: t.name });
    autoFire('approval', taskId, { v: 'pending' });
    commit();
    return t;
  }

  /* ---------- ด่านสร้างงาน (Sprint 1B) ----------
   *
   * เดิมแต่ละปุ่มตรวจสิทธิ์เอง และหลายทางลืมตรวจสิทธิ์รายโปรเจกต์ (ตรวจแค่บทบาทองค์กร)
   * คนที่มีสิทธิ์ "แสดงความเห็นได้" จึงพิมพ์ในช่อง + เพิ่มงาน แล้วกด Enter สร้างงานในโปรเจกต์ปิดได้
   * ย้ายมาตรวจที่ชั้นข้อมูลจุดเดียว ทุกทางที่ทำให้เกิดงานใหม่หรือเอางานเข้าโปรเจกต์
   * (เพิ่มในแถว Enter/วางหลายบรรทัด เพิ่มด่วน นำเข้า CSV สำเนา เทมเพลต ย้าย/เพิ่มเข้าโปรเจกต์)
   * ผ่านด่านนี้หมด ทางใหม่ที่เพิ่มทีหลังก็ใช้ฟังก์ชันเดียวกัน
   *
   * ยกเว้นโดยตั้งใจ: ส่งฟอร์ม (ฟอร์มเปิดให้คนนอกโปรเจกต์ส่งเรื่องเข้ามา) และระบบอัตโนมัติ
   * (กฎที่คนแก้โปรเจกต์ได้ตั้งไว้เอง) */
  function canCreateTask(projectId, parentId) {
    if (!can('write')) return false;
    if (parentId) return !!task(parentId) && can('write', parentId);
    if (projectId) return !!project(projectId) && canInProject(projectId, 'edit');
    return true;                                       // งานส่วนตัวในงานของฉัน
  }

  /** แก้ลำดับ/คอลัมน์ของงานในโปรเจกต์นี้ได้ไหม (ลากย้าย ย้ายหลายงาน) */
  function canArrangeIn(projectId) {
    return can('write') && canInProject(projectId, 'edit');
  }

  /* ---------- คนนอกโปรเจกต์ที่จะได้เห็นงาน (Sprint 1B) ----------
   *
   * คู่กรณีของงาน (ผู้รับผิดชอบ ผู้ติดตาม คนที่ถูก @ชื่อ ซึ่งกลายเป็นผู้ติดตาม) เห็นงานได้เสมอ
   * แม้ไม่ได้เป็นสมาชิกโปรเจกต์ (ดู canSeeTask) — เป็นกติกาที่ถูกต้อง แต่เดิมเกิดขึ้นเงียบ ๆ
   * มอบงานในโปรเจกต์ปิดให้คนนอกแล้วเขาเห็นทั้งงานและความเห็นทุกอัน (รวมราคาลับ)
   * โดยคนมอบไม่รู้ตัว จึงหาให้ก่อนว่าใครจะได้เห็นเพราะการกระทำนี้ ให้หน้าจอถามก่อนทำ
   *
   * @param taskIds งานเดียวหรือหลายงาน
   * @returns { users: [คนที่จะเห็นงานเพราะการกระทำนี้], projects: [โปรเจกต์ของงาน] } */
  function revealOutsiders(taskIds, userIds) {
    var out = { users: [], projects: [] }, seenU = {}, seenP = {};
    [].concat(taskIds || []).forEach(function (taskId) {
      var t = task(taskId);
      if (!t) return;
      var root = rootOf(t);
      var ms = index().memByTask[root.id] || [];
      if (!ms.length) return;              // งานส่วนตัว — มอบให้ใครก็ตั้งใจให้คนนั้นเห็นอยู่แล้ว
      (userIds || []).forEach(function (u) {
        if (!u || seenU[u] || u === db.currentUserId) return;
        var x = user(u);
        if (!x || x.active === false) return;
        if (isTaskParticipant(taskId, u) || isTaskParticipant(root.id, u)) return;   // เห็นอยู่แล้ว
        if (ms.some(function (m) { return !!projectAccess(m.projectId, u); })) return;
        seenU[u] = true;
        out.users.push(x);
      });
      ms.forEach(function (m) {
        var p = project(m.projectId);
        if (p && !seenP[p.id]) { seenP[p.id] = true; out.projects.push(p); }
      });
    });
    return out;
  }

  /* งานที่ยังไม่เกิด (สร้างจากภาระงาน หน้าเอกสาร เทมเพลต) หรือค่าที่จะมอบงานในอนาคต (ฟอร์ม อัตโนมัติ)
   * revealOutsiders ดูจากงานที่มีอยู่แล้ว ใช้ไม่ได้ ตัวนี้ดูจากโปรเจกต์ปลายทางตรง ๆ แทน
   * ใครที่ยังไม่มีสิทธิ์เห็นโปรเจกต์นั้น = จะได้เห็นงานเพราะถูกมอบ/ถูกตามงาน (คู่กรณีเห็นงานได้เสมอ)
   * โปรเจกต์เปิดทั้งองค์กรจึงมักไม่มีใครติด ยกเว้นบุคคลภายนอกที่ยังไม่ถูกเชิญ */
  function outsidersOf(projectId, userIds) {
    var out = { users: [], projects: [] }, seen = {};
    var p = projectId ? project(projectId) : null;
    if (!p) return out;
    out.projects.push(p);
    [].concat(userIds || []).forEach(function (u) {
      if (!u || seen[u] || u === db.currentUserId) return;
      var x = user(u);
      if (!x || x.active === false) return;
      if (projectAccess(p.id, u)) return;
      seen[u] = true;
      out.users.push(x);
    });
    return out;
  }

  /* เอางานที่มีอยู่แล้วเข้าโปรเจกต์ (ปิด) อีกโปรเจกต์ (เพิ่มเข้าโปรเจกต์ ทำให้เป็นสาธารณะ แก้หลายงาน อัตโนมัติ)
   * คู่กรณีของงาน (ผู้รับผิดชอบ คนสร้าง ผู้ติดตาม รวมงานย่อยทุกชั้น) เห็นงานได้เสมอ งานเข้าโปรเจกต์ปิดแล้ว
   * เขาจะเห็นทุกอย่างที่สมาชิกโปรเจกต์นั้นคุยกันในงานต่อจากนี้ทั้งที่ไม่ได้เป็นสมาชิก จึงต้องถามก่อน
   * ไม่นับคนที่เห็นงานนี้ผ่านโปรเจกต์อื่นที่ตัวเองเข้าได้อยู่แล้ว (เช่นงานอยู่โปรเจกต์เปิดด้วย = ทั้งองค์กรเห็นอยู่แล้ว)
   * @returns { users, projects: [โปรเจกต์ปลายทาง] } รูปเดียวกับ revealOutsiders/outsidersOf */
  function joinOutsiders(taskIds, projectId) {
    var out = { users: [], projects: [] }, seen = {};
    var p = projectId ? project(projectId) : null;
    if (!p) return out;
    out.projects.push(p);
    [].concat(taskIds || []).forEach(function (id) {
      var t = task(id);
      if (!t) return;
      var root = rootOf(t);
      var other = (index().memByTask[root.id] || []).filter(function (m) { return m.projectId !== p.id; });
      Object.keys(treeIds(id)).forEach(function (tid) {
        var x = task(tid);
        if (!x) return;
        [x.assigneeId, x.createdBy].concat(x.followers || []).forEach(function (u) {
          if (!u || seen[u] || u === db.currentUserId) return;
          var usr = user(u);
          if (!usr || usr.active === false) return;
          if (projectAccess(p.id, u)) return;
          if (other.some(function (m) { return !!projectAccess(m.projectId, u); })) return;
          seen[u] = true;
          out.users.push(usr);
        });
      });
    });
    return out;
  }

  /** ก่อนโอนงาน (ผู้ดูแลระบบ) — โปรเจกต์ที่งานที่จะโอนอยู่ แต่คนรับเข้าไม่ได้ เขาจะเห็นงานเพราะกลายเป็นผู้รับผิดชอบ
   *  งานที่เขาเห็นผ่านโปรเจกต์อื่นอยู่แล้วไม่นับ · withProj = โอนบทบาทผู้ดูแลไปด้วย โปรเจกต์ที่การโอน (applyHandover)
   *  จะเพิ่มเขาเป็นผู้ดูแลอยู่แล้ว (เคยเป็นผู้ดูแล หรือเป็นโปรเจกต์ปิด) ไม่ต้องนับ
   *  @returns [{ project, taskIds }] */
  function handoverOutsiders(fromId, toId, withProj) {
    if (!adminOnly()) return [];
    if (!user(fromId) || !user(toId)) return [];
    var covered = {};
    if (withProj) projectRolesOf(fromId).forEach(function (p) {
      var wasAdmin = projectMembers(p.id).some(function (m) { return m.userId === fromId && m.access === 'admin'; });
      if (wasAdmin || p.visibility === 'private') covered[p.id] = true;
    });
    var byP = {}, out = [];
    openTasksOf(fromId).forEach(function (t) {
      var ms = index().memByTask[rootOf(t).id] || [];
      if (!ms.length) return;                       // งานส่วนตัว — คนรับเป็นคู่กรณีก็ตั้งใจให้เห็นอยู่แล้ว
      if (isTaskParticipant(t.id, toId)) return;      // เห็นงานนี้อยู่แล้ว
      if (ms.some(function (m) { return covered[m.projectId] || !!projectAccess(m.projectId, toId); })) return;
      ms.forEach(function (m) {
        var p = project(m.projectId);
        if (!p) return;
        if (!byP[p.id]) { byP[p.id] = { project: p, taskIds: [] }; out.push(byP[p.id]); }
        if (byP[p.id].taskIds.indexOf(t.id) < 0) byP[p.id].taskIds.push(t.id);
      });
    });
    return out;
  }

  /** Pre-pilot B — แก้โครงสร้างโปรเจกต์ (ตั้งค่า ฟิลด์ ฟิลด์ที่ต้องกรอก อัตโนมัติ นำเข้า เก็บเข้าคลัง)
   *  = เจ้าของโปรเจกต์ ผู้ดูแลโปรเจกต์ หรือผู้ดูแลระบบ · สมาชิกทั่วไปยังเพิ่ม/แก้งาน คอมเมนต์ และเพิ่ม/เปลี่ยนชื่อเซกชันได้ */
  function canStructureProject(projectId) {
    var p = project(projectId);
    if (!p || !isActive() || !can('structure')) return false;
    return can('manage') || p.owner === db.currentUserId || canInProject(projectId, 'admin');
  }

  /** เพิ่มคนเป็นสมาชิกโปรเจกต์ได้ไหม (หน้าต่างสมาชิก และตัวเลือก "เพิ่มเป็นสมาชิก" ในหน้าต่างถามก่อนมอบงาน)
   *
   * เดิมให้เฉพาะผู้ดูแลระบบ ทั้งที่คำอธิบายสิทธิ์ "ผู้ดูแลโปรเจกต์" บอกว่าจัดการสมาชิกได้ หน้าต่างก็โชว์ปุ่มให้
   * แต่กดแล้วโดนปฏิเสธ ตอนนี้ผู้ดูแลระบบ หรือคนที่มีสิทธิ์ผู้ดูแลในโปรเจกต์นั้น (ตามคำอธิบาย)
   * โปรเจกต์ที่ล็อกรายชื่อไว้ = ผู้ดูแลระบบเท่านั้น (ตามคำอธิบายของปุ่มล็อก)
   * สมาชิกทั่วไปเพิ่มคน (รวมตัวเอง) หรือยกสิทธิ์ตัวเองไม่ได้ เพราะไม่ผ่านด่าน admin ของโปรเจกต์ */
  function canAddMembers(projectId) {
    var p = project(projectId);
    if (!p || !isActive()) return false;
    if (can('manage')) return true;
    if (p.locked) return false;
    return can('write') && canInProject(projectId, 'admin');
  }

  /** ทำตามที่เลือกในหน้าต่างถาม — ไม่ snapshot/commit ให้ผู้เรียกครอบด้วย batch กับการกระทำจริง
   *  access = 'comment' | 'edit' เพิ่มเป็นสมาชิกโปรเจกต์แรกของงาน · null = ให้เห็นเฉพาะงานนี้ (ลงประวัติไว้)
   *  projectId — งานเพิ่งสร้าง (หรือยังไม่มีงาน) คนที่ถูกมอบเป็นคู่กรณีไปแล้ว revealOutsiders จะไม่เจอเขา
   *  จึงนับคนนอกจากสมาชิกของโปรเจกต์นี้แทน และลงประวัติเฉพาะงานที่คนนั้นเกี่ยวข้องจริง */
  function revealTo(taskIds, userIds, access, projectId) {
    var r = projectId ? outsidersOf(projectId, userIds) : revealOutsiders(taskIds, userIds);
    if (!r.users.length) return true;
    if (access) {
      var p = r.projects[0];
      if (!p || !canAddMembers(p.id) || !ACCESS_RANK[access]) return false;
      r.users.forEach(function (u) {
        setMemberRaw(p.id, u.id, access);
        audit('project.member', p.name, u.name + ' → ' + access, null, 'pm:' + p.id + '|' + u.id);
      });
      return true;
    }
    /* เลือกให้เห็นเฉพาะงาน — ทิ้งร่องรอยไว้ในประวัติของงาน คนที่มาดูทีหลังจะรู้ว่าใครเปิดให้คนนอกเห็น */
    var ids = [].concat(taskIds || []).filter(function (tid) { return !!task(tid); });
    r.users.forEach(function (u) {
      var where = !projectId ? ids : ids.filter(function (tid) {
        return isTaskParticipant(tid, u.id) || subtasks(tid).some(function (s) { return isTaskParticipant(s.id, u.id); });
      });
      if (projectId && !where.length) where = ids.slice(0, 1);
      where.forEach(function (tid) {
        log(tid, 'ให้ {who} เห็นงานนี้ (ไม่ได้เป็นสมาชิกโปรเจกต์)', { who: u.name });
      });
    });
    return true;
  }

  /* ชั้นหน้าจอลงทะเบียนไว้ ถูกปฏิเสธที่ชั้นข้อมูลเมื่อไหร่จะได้ขึ้นข้อความบอกเหตุผล
   * ไม่ใช่กดแล้วเงียบ (ทางที่ไม่ผ่านตัวจัดการคลิก เช่นกด Enter หรือวางข้อความ) */
  var denyFns = [];
  function onDeny(fn) { denyFns.push(fn); }
  function denied(why) {
    denyFns.forEach(function (fn) { try { fn(why || 'create'); } catch (e) { /* หน้าจอพังไม่ควรลากชั้นข้อมูลพังตาม */ } });
    return null;
  }
  /* ข้อ 9 — ด่านสิทธิ์ในชั้นข้อมูล (กติกาเดียวกับ NEEDS ใน main.js: manage = ผู้ดูแลระบบที่ยังใช้งานอยู่)
   * เดิมงานผู้ดูแล (ลบสมาชิก เปลี่ยนบทบาท ลบโปรเจกต์ โอนงาน นำเข้า/ล้างข้อมูล) กันไว้แค่ที่ปุ่ม
   * สมาชิกธรรมดาเปิดคอนโซลแล้วเรียก Store.setRole(ตัวเอง, "admin") ได้เลย
   * ยังไม่ใช่การบังคับสิทธิ์จริง (ไฟล์กลางแก้ตรงได้) แต่ปิดทางที่ง่ายที่สุด และหน้าจอขึ้นข้อความปฏิเสธเหมือนกัน */
  function adminOnly() {
    if (can('manage')) return true;
    denied('manage');
    return false;
  }

  /* ตรวจความปลอดภัย M2 รอบสอง (ธ.ค. 2026) — ทุกฟังก์ชันที่แก้ข้อมูลมีด่านในชั้นข้อมูลตรงกับ NEEDS ใน main.js
   * เดิมหลายฟังก์ชันพึ่งด่านที่ปุ่มอย่างเดียว ผู้ชม/บุคคลภายนอก/คนที่แสดงความเห็นได้เปิดคอนโซลแล้วเรียก
   * Store.updateTask / setFieldValue / removeAttachment / renameTag / setSetting … ได้ และการแก้นั้นซิงก์ขึ้นไฟล์กลางจริง
   *   write:task → mayWriteTask(id)    comment → mayCommentTask(id)    self → maySelf()
   *   structure (ในโปรเจกต์) → mayEditProject(pid)    แก้โครงสร้างโปรเจกต์ (PSTRUCT) → mayStructure(pid)
   * ระบบอัตโนมัติ (autoCtx) และทางภายในที่ตรวจสิทธิ์ของตัวเองมาแล้ว (internalDepth เช่นส่งฟอร์ม แนบไฟล์ในความเห็น)
   * ผ่านได้ — สองตัวนี้เป็นตัวแปรภายใน ไม่ใช่พารามิเตอร์ที่คอนโซลส่งเองได้
   * ยังไม่ใช่การบังคับสิทธิ์จริง: แก้ Store.db ตรง ๆ แล้ว Store.commit() หรือแก้ไฟล์กลางบน SharePoint ก็ข้ามด่านนี้ได้
   * (เครื่องอื่นจับการเปลี่ยนสิทธิ์แบบนั้นได้บางส่วนด้วย guardRemote) — ปิดทางที่ง่ายที่สุดและกันพลาดเท่านั้น */
  function trusted() { return !!autoCtx || internalDepth > 0; }
  function gate(ok, why) {
    if (ok || trusted()) return true;
    denied(why || 'write');
    return false;
  }
  function mayWriteTask(id) { return gate(!!task(id) && can('write', id), 'write'); }
  function mayCommentTask(id) { return gate(!!task(id) && can('comment', id), 'comment'); }
  function canEditProject(pid) { return !!project(pid) && can('structure') && canInProject(pid, 'edit'); }
  function mayEditProject(pid) { return gate(canEditProject(pid), 'structure'); }
  function mayStructure(pid) { return gate(canStructureProject(pid), 'structure'); }
  function maySelf() { return gate(isActive(), 'self'); }
  /** งานที่แก้ได้จากรายการ (แก้หลายงาน) — ไม่ผ่านเลยสักงานแจ้งครั้งเดียว */
  function writableIds(ids) {
    var all = [].concat(ids || []);
    if (trusted()) return all;
    var ok = all.filter(function (id) { return !!task(id) && can('write', id); });
    if (all.length && ok.length < all.length) denied('write');
    return ok;
  }

  /* ตรวจความปลอดภัย L1 — ผู้ดูแลที่ถูกปิดบัญชีต้องไม่ผ่านด่านผู้ดูแล (เดิมดูแค่บทบาท เรียกจากคอนโซลได้) */
  function isAdmin(userId) { return role(userId) === 'admin' && isActive(userId); }

  function adminCount() {
    return db.users.filter(function (u) { return u.role === "admin" && u.active !== false; }).length;
  }
  /** L2 — คนนี้เป็นผู้ดูแลที่ใช้งานอยู่คนสุดท้ายไหม (ผู้ดูแลที่ปิดบัญชีแล้วไม่นับ ลด/ลบได้เสมอ) */
  function lastActiveAdmin(u) {
    return !!u && u.role === 'admin' && u.active !== false && adminCount() <= 1;
  }

  /** เปลี่ยนบทบาท — ห้ามเหลือศูนย์ผู้ดูแล ไม่งั้นไม่มีใครเข้าหน้าผู้ดูแลได้อีก */
  /* Sprint 4 — แก้ชื่อที่แสดงของสมาชิก (ผู้ดูแลระบบ) ใช้กับชื่อที่เป็นอีเมลซึ่งขึ้นเต็มตามงาน/ความเห็นทุกที่ */
  /* Sprint 4 — หัวหน้าของสมาชิก (ผู้ดูแลระบบตั้ง) ใช้เลือกผู้รับโอนงานให้อัตโนมัติตอนปิดบัญชี */
  /* Sprint 4 — เตือนงานไม่มีความเคลื่อนไหว (ทำงานฝั่งเครื่อง เฉพาะตอนมีคนเปิด Orbit อยู่ — ยังไม่มีเซิร์ฟเวอร์รันให้ตลอดเวลา)
   * โปรเจกต์ที่ตั้ง staleDays = N: งานที่ยังไม่เสร็จและไม่มีความเคลื่อนไหวจากคนเกิน N วัน → แจ้งผู้รับผิดชอบให้อัปเดตสถานะ
   * เกิน 2N วัน → เพิ่มเจ้าของโปรเจกต์เป็นผู้ติดตามด้วย แต่ละขั้นทำครั้งเดียว (t.stale) งานกลับมาเคลื่อนไหวแล้วเริ่มนับใหม่
   * บันทึกของระบบเองมี sys:1 ไม่นับเป็นความเคลื่อนไหว (ไม่งั้นเตือนแล้วงานกลายเป็น "ไม่เงียบ" ทันที) */
  function lastActivityMs(t) {
    var last = Date.parse(String(t.createdAt || '').length === 10 ? t.createdAt + 'T00:00:00' : t.createdAt) || 0;
    (index().storyByTask[t.id] || []).forEach(function (st) {
      if (st.sys) return;
      var ms = Date.parse(st.createdAt) || 0;
      if (ms > last) last = ms;
    });
    return last;
  }
  /** Sprint 4b — เซกชันที่งานไม่มีความเคลื่อนไหวเกิน 30 วันจะถูกย้ายไป (null = ไม่ย้าย) */
  function setStaleMoveTo(projectId, sectionId) {
    var p = project(projectId);
    if (!p || !canStructureProject(projectId)) return false;
    if (sectionId && !section(projectId, sectionId)) return false;
    snapshot('ตั้งเตือนงานไม่มีความเคลื่อนไหว');
    p.staleMoveTo = sectionId || null;
    commit();
    return true;
  }
  function setStaleDays(projectId, days) {
    var p = project(projectId);
    if (!p || !canStructureProject(projectId)) return false;
    snapshot('ตั้งเตือนงานไม่มีความเคลื่อนไหว');
    p.staleDays = Math.max(0, Math.min(365, parseInt(days, 10) || 0));
    commit();
    return true;
  }
  function runStaleCheck() {
    var now = Date.now(), changed = 0;
    db.projects.forEach(function (p) {
      var N = +p.staleDays || 0;
      if (!N || p.archived) return;
      tasksInProject(p.id).forEach(function (x) {
        var t = x.task;
        if (t.completed || !t.assigneeId) return;
        var days = (now - lastActivityMs(t)) / 86400000;
        if (days < N) {
          if (t.stale) { t.stale = null; changed++; }          // กลับมาเคลื่อนไหวแล้ว เริ่มนับใหม่
          return;
        }
        t.stale = t.stale || {};
        function sys(key, params) {
          db.stories.push({ id: uid('st'), taskId: t.id, actorId: null, type: 'log', text: key, params: params, createdAt: new Date().toISOString(), sys: 1 });
        }
        if (!t.stale.a) {
          t.stale.a = new Date().toISOString();
          sys('เงียบมา {n} วันแล้ว — ขอให้ผู้รับผิดชอบอัปเดตสถานะ', { n: Math.floor(days) });
          notifyOnly(t.id, [t.assigneeId], 'งาน “{t}” เงียบมา {n} วันแล้ว อัปเดตสถานะหน่อย', 'activity', { t: t.name, n: Math.floor(days) }, true);
          changed++;
        }
        /* Sprint 4b — เงียบครบ 30 วัน ย้ายไปเซกชันที่โปรเจกต์ตั้งไว้ (ถ้าตั้ง) ครั้งเดียวต่องาน */
        if (days >= 30 && p.staleMoveTo && !t.stale.c && section(p.id, p.staleMoveTo)) {
          t.stale.c = new Date().toISOString();
          var sm = db.memberships.filter(function (mm) { return mm.taskId === t.id && mm.projectId === p.id; })[0];
          if (sm && sm.sectionId !== p.staleMoveTo) {
            setSectionRaw(sm, p.staleMoveTo, nextPosition(p.id, p.staleMoveTo));
            sys('เงียบนานกว่า 30 วัน — ย้ายไปเซกชัน “{s}” อัตโนมัติ', { s: section(p.id, p.staleMoveTo).name });
          }
          changed++;
        }
        if (days >= 2 * N && !t.stale.b && p.owner) {
          t.stale.b = new Date().toISOString();
          if (t.followers.indexOf(p.owner) < 0) t.followers.push(p.owner);
          sys('เงียบนานกว่า {n} วัน — เพิ่มเจ้าของโปรเจกต์เป็นผู้ติดตาม', { n: 2 * N });
          changed++;
        }
      });
    });
    if (changed) commit();
    return changed;
  }

  /** เป็นหัวหน้าได้ไหม — กติกาเดียวกับตัวเลือกบนจอ (managerPop): ใช้งานอยู่ ไม่ใช่ผู้ชม/บุคคลภายนอก */
  function canBeManager(m) {
    return !!m && !m.removed && m.active !== false && m.role !== 'viewer' && m.role !== 'guest';
  }

  /** QA สิทธิ์ — ตั้ง m เป็นหัวหน้าของ userId แล้วจะวนกลับมาไหม (A→B แล้ว B→A หรือยาวกว่านั้น)
   *  สายหัวหน้าวนทำให้การโอนงานตอนปิดบัญชี (เลือกหัวหน้าให้อัตโนมัติ) และผังองค์กรวนไม่จบ */
  function managerCycle(userId, managerId) {
    var seen = {}, cur = managerId, n = 0;
    while (cur && n++ < 500) {
      if (cur === userId) return true;
      if (seen[cur]) return false;
      seen[cur] = true;
      var x = user(cur);
      cur = x ? x.managerId : null;
    }
    return false;
  }

  function setManager(userId, managerId) {
    var u = user(userId), m = managerId ? user(managerId) : null;
    if (!u || !isAdmin() || (managerId && !m) || managerId === userId) return false;
    if (m && !canBeManager(m)) return false;
    if (m && managerCycle(userId, m.id)) return false;
    snapshot('ตั้งหัวหน้า');
    u.managerId = m ? m.id : null;
    audit('user.manager', u.name, m ? m.name : '—');
    commit();
    return true;
  }

  function setUserName(userId, name) {
    var u = user(userId), nm = String(name || '').trim().slice(0, 80);
    if (!u || !isAdmin() || !nm || nm === u.name) return false;
    snapshot('แก้ชื่อที่แสดง');
    audit('user.rename', nm, u.name);
    u.name = nm;
    commit();
    return true;
  }

  function setRole(userId, newRole) {
    if (!adminOnly()) return false;      // ข้อ 9 — เดิมสมาชิกเรียกจากคอนโซลตั้งตัวเองเป็นผู้ดูแลได้
    var u = user(userId);
    if (!u || !ROLE_CAPS[newRole]) return false;
    if (newRole !== 'admin' && lastActiveAdmin(u)) return false;   // L2
    snapshot('เปลี่ยนบทบาท');
    u.role = newRole;
    audit("user.role", u.name, 'เปลี่ยนเป็น {v}', { v: newRole }, u.id);
    commit();
    return true;
  }


  /** ปิดหรือเปิดการใช้งานบัญชี
   *  ตัดสิทธิ์ได้ทันทีโดยไม่ต้องลบคนออก งานที่มอบหมายไว้จึงไม่หลุดหาย
   *  และเปิดกลับได้ถ้าเป็นการปิดชั่วคราว */
  function setActive(userId, active) {
    if (!adminOnly()) return false;
    var u = user(userId);
    if (!u) return false;
    if (userId === db.currentUserId) return false;                     // ห้ามปิดตัวเอง
    if (!active && lastActiveAdmin(u)) return false;
    snapshot(active ? 'เปิดใช้งานบัญชี' : 'ปิดใช้งานบัญชี');
    u.active = !!active;
    audit(active ? 'user.enable' : 'user.disable', u.name, u.email, null, u.id);
    commit();
    return true;
  }

  /* ---------- โอนงานต่อ ----------
   *
   * ปิดบัญชีเฉย ๆ ไม่พอ งานที่ค้างอยู่กับคนนั้นยังผูกกับบัญชีที่เข้าไม่ได้
   * ไม่มีใครได้รับแจ้ง งานจะเงียบหายไปจนกว่าจะมีคนไปตามหาเอง
   * ซึ่งมักเป็นตอนที่เลยกำหนดไปแล้ว
   */
  function openTasksOf(userId) {
    return db.tasks.filter(function (t) {
      return t.assigneeId === userId && !t.completed;
    });
  }

  /**
   * โอนงานที่ยังไม่เสร็จทั้งหมดของคนหนึ่งไปให้อีกคน
   * @param toUserId  null = ปล่อยว่าง ต้องเป็นการเลือกอย่างจงใจ ไม่ใช่ผลข้างเคียง
   * @returns จำนวนงานที่โอน
   */
  function handoverTasks(fromId, toUserId) {
    if (!adminOnly()) return 0;
    var from = user(fromId);
    if (!from) return 0;
    var list = openTasksOf(fromId);
    if (!list.length) return 0;
    var to = toUserId ? user(toUserId) : null;
    if (toUserId && !to) return 0;

    snapshot('โอนงานต่อ');
    list.forEach(function (t) {
      mtForget(t.id, t.assigneeId);
      t.assigneeId = to ? to.id : null;
      stampAssign(t);
      if (to && (t.followers || []).indexOf(to.id) < 0) t.followers.push(to.id);
      db.stories.push({
        id: uid('st'), taskId: t.id, actorId: db.currentUserId, type: 'log',
        text: to ? 'รับช่วงงานต่อจาก {who}' : 'ยกเลิกผู้รับผิดชอบ เดิมเป็นของ {who}',
        params: { who: from.name },
        createdAt: new Date().toISOString()
      });
    });

    /* แจ้งครั้งเดียวสำหรับทั้งชุด ไม่ใช่ยิงทีละงาน
     * คนที่รับช่วงงานสามสิบงานไม่ควรเจอสามสิบแถวในกล่องแจ้งเตือน */
    if (to) {
      notifyOnly(list[0].id, [to.id],
        'โอนงานที่ยังไม่เสร็จ {n} งาน จาก {who} มาให้คุณ', 'assigned',
        { n: list.length, who: from.name });
    }
    audit('user.handover', from.name,
      to ? 'โอนให้ {who} จำนวน {n} งาน' : 'ปล่อยว่างไว้ จำนวน {n} งาน',
      to ? { who: to.name, n: list.length } : { n: list.length });
    commit();
    return list.length;
  }

  /* Sprint 1B — โปรเจกต์ที่คนนี้เป็นเจ้าของหรือผู้ดูแลโปรเจกต์อยู่
   * ปิดบัญชีแล้วโปรเจกต์ปิดอาจเหลือแต่ผู้ดูแลที่เข้าไม่ได้ คำขอสิทธิ์ก็ไปตกที่บัญชีที่ปิดแล้ว
   * จึงให้โอนบทบาทเหล่านี้ไปพร้อมกับงานได้ในหน้าต่างเดียว */
  function projectRolesOf(userId) {
    return db.projects.filter(function (p) {
      return p.owner === userId || projectMembers(p.id).some(function (m) {
        return m.userId === userId && m.access === 'admin';
      });
    });
  }

  /** บัญชีนี้ใช้งานได้อยู่ไหม — ปิดแล้วต้องทำอะไรไม่ได้เลย */
  function isActive(userId) {
    var u = user(userId || db.currentUserId);
    return !!u && u.active !== false;
  }

  /* ---------- QA-D · ผู้ใช้จริงเท่านั้น ----------
   * โหมดทีม (ล็อกอินแล้ว): ตัวเลือกคนทุกที่ต้องมีแต่สมาชิกจริงขององค์กร ไม่มีคน/งานตัวอย่างหรืออีเมลทดสอบ
   * โหมดบนเครื่อง ("ลองบนเครื่องนี้"): เห็นคนตัวอย่างตามเดิม เดโมยังใช้ได้ */
  function isTeamMode() {
    return !!(global.OrbitSync && global.OrbitSync.state && global.OrbitSync.state.mode === 'team');
  }
  var TEST_MAIL_RE = /@example\.(com|org)\s*$/i;
  /** สมาชิกจริง: ใช้งานอยู่ ไม่ถูกปิด ไม่ใช่ตัวอย่าง อีเมลไม่ใช่โดเมนทดสอบ
   *  และล็อกอินด้วย Microsoft แล้ว หรือผู้ดูแลเพิ่มไว้พร้อมอีเมล */
  function isRealMember(u) {
    if (!u || u.active === false || u.disabled || u.sample || u.removed) return false;
    var em = String(u.email || '').trim();
    if (TEST_MAIL_RE.test(em)) return false;
    return u.authBy === 'microsoft' || !!u.lastSeenAt || !!em;
  }
  /** ทุกคนที่ใช้งานอยู่ ไม่กรองตามคนดู — ใช้หาผู้รับแจ้งเตือน ห้ามใช้แสดงบนจอ (ใช้ orgPeople) */
  function activePeople() {
    return db.users.filter(isTeamMode() ? isRealMember : function (u) { return u.active !== false && !u.disabled; });
  }
  /** รายชื่อที่ใช้ในตัวเลือกคนทุกจุด (ผู้รับผิดชอบ ผู้อนุมัติ ผู้ติดตาม @ ฯลฯ) */
  function orgPeople() {
    var list = activePeople();
    /* QA สิทธิ์ — บุคคลภายนอกเห็นสมุดรายชื่อทั้งองค์กรพร้อมอีเมล (หน้าต่างผู้ร่วมงาน ผู้รับผิดชอบ @ชื่อ)
     * ตอนนี้เห็นเฉพาะคนที่อยู่โปรเจกต์/ทีมเดียวกัน (ซ่อนบนจอเท่านั้น ข้อมูลยังอยู่ในไฟล์กลาง ดู SETUP-M365.md) */
    if (role() === 'guest') {
      var ok = guestCircle(db.currentUserId);
      list = list.filter(function (u) { return ok[u.id]; });
    }
    return list;
  }
  /** เปิดดูโปรไฟล์คนนี้ได้ไหม — บุคคลภายนอกได้เฉพาะตัวเองกับคนที่อยู่ด้วยกัน (รวมคนที่ปิดบัญชีไปแล้ว) คนอื่นได้ทุกคน */
  function canSeePerson(userId) {
    return !!user(userId) && (role() !== 'guest' || !!guestCircle(db.currentUserId)[userId]);
  }
  /** คนที่บุคคลภายนอกคนนี้ "อยู่ด้วยกัน": เจ้าของ/สมาชิกในรายชื่อของโปรเจกต์ที่เขาเข้าได้ คู่กรณีของงานในโปรเจกต์นั้น
   *  (ผู้รับผิดชอบ คนสร้าง ผู้ติดตาม) และของงานที่เขาเป็นคู่กรณีเอง สมาชิกทีมที่ได้รับแชร์โปรเจกต์ และทีมที่เขาอยู่
   *  โปรเจกต์เปิดทั้งองค์กรไม่นับทุกคนในองค์กร — นับเฉพาะคนที่อยู่ในรายชื่อสมาชิกหรือทำงานในโปรเจกต์นั้นจริง */
  function guestCircle(uid0) {
    var ok = {}, ix = index(), inP = {};
    ok[uid0] = true;
    var addTeam = function (tid) {
      var t = team(tid);
      (t && t.members || []).forEach(function (m) { if (m && m.u) ok[m.u] = true; });
    };
    var addTask = function (t) {
      if (!t) return;
      [t.assigneeId, t.createdBy].concat(t.followers || []).forEach(function (u) { if (u) ok[u] = true; });
    };
    db.projects.forEach(function (p) {
      if (!projectAccess(p.id, uid0)) return;
      inP[p.id] = true;
      if (p.owner) ok[p.owner] = true;
      Object.keys(ix.pmByProject[p.id] || {}).forEach(function (u) { ok[u] = true; });
      (p.teams || []).forEach(function (s) { if (s && s.id) addTeam(s.id); });
    });
    db.memberships.forEach(function (m) { if (inP[m.projectId]) addTask(ix.task[m.taskId]); });
    db.tasks.forEach(function (t) { if (isTaskParticipant(t.id, uid0)) addTask(t); });
    (db.teams || []).forEach(function (t) { if (isTeamMember(t.id, uid0)) addTeam(t.id); });
    return ok;
  }

  /** ข้อมูลตัวอย่างที่ยังค้างอยู่ และแยกว่าอันไหนล้างได้/ข้าม (มีงานจริงอยู่) */
  function realUserIds() {
    var m = {};
    db.users.forEach(function (u) { if (!u.sample) m[u.id] = true; });
    return m;
  }
  function sampleSummary() {
    var real = realUserIds();
    var users = db.users.filter(function (u) { return u.sample; });
    var removable = [], skipped = [];
    db.projects.filter(function (p) { return p.sample; }).forEach(function (p) {
      var tids = {};
      db.memberships.forEach(function (m) { if (m.projectId === p.id) tids[m.taskId] = true; });
      var hasReal = db.tasks.some(function (t) {
        if (!tids[t.id] && !(t.parentId && tids[t.parentId])) return false;
        return real[t.createdBy] || real[t.assigneeId] || real[t.assignedBy];
      }) || db.stories.some(function (s) { return tids[s.taskId] && real[s.actorId]; });
      (hasReal ? skipped : removable).push(p);
    });
    return { users: users, removable: removable, skipped: skipped,
             any: !!(users.length || removable.length || skipped.length) };
  }

  /** ล้างข้อมูลตัวอย่างจากตอนเริ่มระบบ (ผู้ดูแลเท่านั้น · ย้อนกลับครั้งเดียว · มีบันทึกผู้ดูแล) */
  /* ตรวจรอบ 2 D10 — ถอดคนออกจากทุกที่ที่อ้างถึงด้วยรหัส ใช้ร่วมกันระหว่างลบสมาชิกกับล้างข้อมูลตัวอย่าง
   * ids = { userId: true } · heir = คนที่รับเป็นเจ้าของแทน (โปรเจกต์ พอร์ตโฟลิโอ เป้าหมาย)
   * ไม่แตะประวัติ (stories.actorId, audit, timeEntries) — ยังต้องอ่านออกว่าใครทำ (index ใส่ชื่อจาก removedUsers)
   * ไม่แตะอัตโนมัติ — ตัวตรวจ (autoProblem) ขึ้นป้าย "คนที่เลือกไม่อยู่แล้ว" ให้เจ้าของแก้เอง ดีกว่าแก้เงียบ ๆ
   * คืนจำนวนจุดที่แก้ */
  function scrubUserRefs(d, ids, heir) {
    var n = 0;
    function not(id) { return !ids[id]; }
    function keep(list, pick) {
      if (!Array.isArray(list)) return list;
      var out = list.filter(function (x) { return not(pick ? pick(x) : x); });
      n += list.length - out.length;
      return out;
    }
    var personF = {};
    (d.projects || []).forEach(function (p) { (p.fields || []).forEach(function (f) { if (f.type === 'person') personF[f.id] = true; }); });
    (d.fieldLib || []).forEach(function (f) { if (f.type === 'person') personF[f.id] = true; });
    (d.tasks || []).forEach(function (t) {
      if (ids[t.assigneeId]) { t.assigneeId = null; t.assignedAt = null; t.assignedBy = null; n++; }
      if (ids[t.assignedBy]) { t.assignedBy = null; n++; }
      t.followers = keep(t.followers || []);
      t.likes = keep(t.likes || []);
      if (t.approvers) {
        t.approvers = keep(t.approvers);
        if (t.approvers.length < 2) t.approvers = null;
      }
      if (t.approvalVotes) Object.keys(t.approvalVotes).forEach(function (k) { if (ids[k]) { delete t.approvalVotes[k]; n++; } });
    });
    d.fieldValues = keep(d.fieldValues || [], function (v) { return personF[v.fieldId] && typeof v.value === 'string' ? v.value : null; });
    (d.fieldValues || []).forEach(function (v) { if (personF[v.fieldId] && Array.isArray(v.value)) v.value = keep(v.value); });
    d.projectMembers = keep(d.projectMembers || [], function (m) { return m.userId; });
    (d.projects || []).forEach(function (p) {
      if (ids[p.owner]) { p.owner = heir || null; n++; }
      if (p.roles && typeof p.roles === 'object') Object.keys(p.roles).forEach(function (k) { if (ids[k]) { delete p.roles[k]; n++; } });
      p.accessRequests = keep(p.accessRequests || [], function (r) { return r.userId; });
      (p.forms || []).forEach(function (f) { if (ids[f.assignee]) { f.assignee = null; n++; } });
    });
    (d.portfolios || []).forEach(function (f) {
      if (ids[f.owner]) { f.owner = heir || null; n++; }
      if (f.members) f.members = keep(f.members, function (m) { return m && (m.u || m.userId) || m; });
    });
    (d.teams || []).forEach(function (t) { t.members = keep(t.members || [], function (m) { return m.u; }); });
    (d.goals || []).forEach(function (g) {
      if (ids[g.owner]) { g.owner = heir || null; n++; }
      if (Array.isArray(g.members)) g.members = keep(g.members);
    });
    (d.projectTemplates || []).forEach(function (x) {
      if (Array.isArray(x.editors)) x.editors = keep(x.editors);
      if (Array.isArray(x.users)) x.users = keep(x.users);
    });
    (d.users || []).forEach(function (u) { if (ids[u.managerId]) { u.managerId = null; n++; } });
    d.notifications = keep(d.notifications || [], function (x) { return x.userId; });
    if (d.personal) Object.keys(ids).forEach(function (id) { if (d.personal[id]) { delete d.personal[id]; n++; } });
    return n;
  }

  /** D10 — คนที่ผู้ดูแลลบออกแล้ว (ไม่ใช่ผู้ใช้ตัวอย่าง) ล็อกอินกลับเข้ามาเองไม่ได้ ผู้ดูแลต้องเพิ่มกลับ (addUser ด้วยอีเมลเดิม) */
  function isRemovedUser(id) {
    if (!id || !db) return false;
    var r = (db.removedUsers || []).filter(function (x) { return x && x.id === id && x.kind === 'removed'; })[0];
    if (!r) return false;
    /* H3 — อยู่ในรายชื่อผู้ใช้อีกครั้งนับว่า "เพิ่มกลับ" เฉพาะเมื่อมีบันทึก user.add จากผู้ดูแลหลังเวลาที่ถูกลบ */
    if ((db.users || []).some(function (u) { return u.id === id; })) return !readdedByAdmin(db, r);
    return true;
  }
  /** มีบันทึก user.add (หรือย้อนการเปลี่ยนสิทธิ์) จากผู้ดูแลหลังเวลาที่คนนี้ถูกลบไหม */
  function readdedByAdmin(d, r) {
    var adm = {};
    (d.users || []).forEach(function (u) { if (u && u.role === 'admin' && u.id !== r.id) adm[u.id] = true; });
    var t0 = atMs(r.at), em = String(r.email || '').toLowerCase();
    return (d.audit || []).some(function (a) {
      if (!a || (a.action !== 'user.add' && a.action !== 'perm.revert') || !adm[a.actorId] || atMs(a.at) < t0) return false;
      if (a.ref) return a.ref === r.id;
      return (em && a.detailParams && String(a.detailParams.email || '').toLowerCase() === em) || (!!r.name && a.target === r.name);
    });
  }

  function clearSampleData() {
    if (!isAdmin()) { denied('manage'); return null; }
    var sum = sampleSummary();
    if (!sum.users.length && !sum.removable.length) return null;
    var userIds = {}, projIds = {};
    sum.users.forEach(function (u) { if (u.id !== db.currentUserId) userIds[u.id] = u; });
    sum.removable.forEach(function (p) { projIds[p.id] = p; });
    var nTasks = 0;
    batch('ล้างข้อมูลตัวอย่าง', null, function () {
      /* งาน: ที่อยู่เฉพาะโปรเจกต์ตัวอย่างลบทิ้งพร้อมงานย่อย ที่อยู่โปรเจกต์อื่นด้วยแค่หลุดออก */
      var gone = {};
      db.tasks.forEach(function (t) {
        var ms = db.memberships.filter(function (m) { return m.taskId === t.id; });
        if (ms.length && ms.every(function (m) { return projIds[m.projectId]; })) gone[t.id] = true;
      });
      var more = true;
      while (more) {
        more = false;
        db.tasks.forEach(function (t) {
          if (!gone[t.id] && t.parentId && gone[t.parentId]) { gone[t.id] = true; more = true; }
        });
      }
      nTasks = Object.keys(gone).length;
      db.tasks = db.tasks.filter(function (t) { return !gone[t.id]; });
      db.memberships = db.memberships.filter(function (m) { return !gone[m.taskId] && !projIds[m.projectId]; });
      db.stories = db.stories.filter(function (s) { return !gone[s.taskId]; });
      db.fieldValues = (db.fieldValues || []).filter(function (v) { return !gone[v.taskId]; });
      db.notifications = (db.notifications || []).filter(function (n) { return !gone[n.taskId]; });
      db.tasks.forEach(function (t) {
        t.dependsOn = (t.dependsOn || []).filter(function (d) { return !gone[d.id]; });
      });
      db.projects = db.projects.filter(function (p) { return !projIds[p.id]; });
      db.projectMembers = (db.projectMembers || []).filter(function (m) { return !projIds[m.projectId]; });
      (db.portfolios || []).forEach(function (f) {
        f.projectIds = (f.projectIds || []).filter(function (id) { return !projIds[id]; });
      });
      /* คน: ถอดออกจากทุกที่ที่อ้างถึง (ใช้ร่วมกับ removeUser — D10) */
      scrubUserRefs(db, userIds, db.currentUserId);
      db.removedUsers = db.removedUsers || [];
      Object.keys(userIds).forEach(function (id) {
        db.removedUsers.push({ id: id });
        db.users = db.users.filter(function (u) { return u.id !== id; });
      });
      audit('sample.clear', null, 'ล้างข้อมูลตัวอย่าง: ผู้ใช้ {u} คน, โปรเจกต์ {p} โปรเจกต์, งาน {t} งาน',
        { u: Object.keys(userIds).length, p: Object.keys(projIds).length, t: nTasks });
    });
    return { users: Object.keys(userIds).length, projects: Object.keys(projIds).length, tasks: nTasks,
             skipped: sum.skipped.length };
  }

  function setSetting(key, value) {
    /* M2 รอบสอง — ค่าตั้งขององค์กร (โดเมนบริษัท ใครสร้างโปรเจกต์ได้ ภาษา ปีงบ …) = ผู้ดูแลระบบเท่านั้น
     * เดิมไม่มีด่าน สมาชิกเรียก Store.setSetting('orgDomains', …) แล้วคนนอกเข้าระบบเป็นสมาชิกได้ */
    if (!adminOnly()) return false;
    db.settings = db.settings || {};
    db.settings[key] = value;
    commit();
  }

  /* ---------- ค่าที่ตั้งไว้ของแต่ละคน ----------
   *
   * เก็บที่ตัวผู้ใช้ ไม่ใช่ที่ db.settings เพราะพอเข้าโหมดทีมแล้วฐานข้อมูลเป็นก้อนเดียว
   * ถ้าเก็บรวม คนหนึ่งเปลี่ยนธีมเป็นมืด ทุกคนจะมืดตาม
   */
  var PREF_DEFAULTS = {
    theme: 'auto',
    lang: null,               // null = เดาจากเบราว์เซอร์
    landing: 'home',          // home | mytasks | inbox
    firstDay: 'auto',         // auto | sun | mon
    compact: false,
    rowNumbers: false,
    shortcuts: true,
    confirmDelete: true
  };

  function pref(key) {
    var u = me();
    if (u && u.prefs && key in u.prefs && u.prefs[key] !== undefined) return u.prefs[key];
    if (db.settings && key in db.settings) return db.settings[key];   // ข้อมูลเก่า
    return PREF_DEFAULTS[key];
  }

  function setPref(key, value) {
    var u = me();
    if (!u) return;
    u.prefs = u.prefs || {};
    u.prefs[key] = value;
    commit();
  }

  function setNotifyPref(kind, on) {
    var u = me();
    if (!u) return;
    u.prefs = u.prefs || {};
    u.prefs.notify = u.prefs.notify || {};
    u.prefs.notify[kind] = !!on;
    commit();
  }

  /** แก้โปรไฟล์ของตัวเอง ชื่อว่างไม่ได้ เพราะชื่อคือสิ่งที่คนอื่นใช้เรียกในระบบ */
  /* ---------- โปรเจกต์ที่ปักหมุดไว้ ----------
   *
   * เก็บที่ตัวคน ไม่ใช่ที่โปรเจกต์ เพราะคนละคนทำงานกับโปรเจกต์คนละชุด
   * ถ้าเก็บที่โปรเจกต์ พอใครปักหมุด แถบข้างของทุกคนจะเปลี่ยนตาม
   *
   * พอมีโปรเจกต์หลายสิบ แถบข้างจะยาวจนต้องเลื่อนหาทุกครั้ง
   * ปักหมุดคือทางลัดไปที่ห้าหกอันที่เปิดจริงทุกวัน
   */
  function starred() {
    var u = me();
    var ids = (u && u.prefs && u.prefs.starred) || [];
    /* กรองโปรเจกต์ที่ถูกลบหรือหมดสิทธิ์เห็นออก ไม่งั้นจะมีหมุดค้างชี้ไปที่ว่าง */
    return ids.filter(function (id) { return !!project(id) && !!projectAccess(id); });
  }

  function isStarred(projectId) { return starred().indexOf(projectId) >= 0; }

  function toggleStar(projectId) {
    var u = me();
    if (!u || !project(projectId)) return false;
    u.prefs = u.prefs || {};
    var cur = (u.prefs.starred || []).slice();
    var i = cur.indexOf(projectId);
    if (i >= 0) cur.splice(i, 1); else cur.push(projectId);
    u.prefs.starred = cur;
    commit();
    return i < 0;                 // true = เพิ่งปักหมุด
  }

  /** โปรเจกต์ที่ปักหมุด เรียงตามลำดับที่ปัก */
  function starredProjects() {
    return starred().map(function (id) { return project(id); })
      .filter(function (p) { return p && !p.archived; });
  }

  function updateProfile(patch) {
    var u = me();
    if (!u) return null;
    ['name', 'title', 'dept', 'about', 'pronouns', 'color'].forEach(function (k) {
      if (k in patch && patch[k] !== undefined) u[k] = patch[k];
    });
    if (!u.name || !u.name.trim()) u.name = 'ผู้ใช้';
    commit();
    return u;
  }

  /* ---------- รูปโปรไฟล์ ----------
   *
   * เก็บเป็น data URI ในตัวฐานข้อมูลเลย ไม่มีที่เก็บไฟล์แยกให้ใช้ในเวอร์ชันนี้
   * แลกมาด้วยข้อจำกัดที่ต้องคุมเอง — พื้นที่ในเบราว์เซอร์มีราว 5 MB
   * ถ้าปล่อยให้อัปรูปจากมือถือดิบ ๆ รูปเดียวก็กินไปสองสามเมกะแล้ว
   * ฝั่งหน้าจอจึงย่อรูปก่อนส่งมา และที่นี่กันอีกชั้นไม่ให้เกินเพดาน
   * ต่อให้มีใครเรียกฟังก์ชันนี้ตรง ๆ ก็ยังผ่านด่านเดียวกัน
   */
  var PHOTO_PX = 240;          // ด้านยาวสุดหลังย่อ พอสำหรับรูปใหญ่ในหน้าโปรไฟล์
  var PHOTO_MAX_BYTES = 32000; /* วัดโควตาจริงของ Chrome ได้ราว 12 MB ต่อโดเมน
     * ข้อมูลงานของ 200 คนกินไปแล้วราว 1.4 MB
     * ตั้งเพดานไว้ 32 KB ต่อคน กรณีแย่ที่สุดคือทุกคนใส่รูปเต็มเพดาน
     * รวมแล้วราว 6.5 MB ยังเหลือที่ให้งานโตต่อได้อีกเท่าตัว
     * ที่ 240px คุณภาพระดับนี้ยังคมพอสำหรับรูปใหญ่ในหน้าโปรไฟล์ */

  function photoBytes(dataUri) {
    if (!dataUri) return 0;
    var i = dataUri.indexOf(',');
    return i < 0 ? dataUri.length : Math.round((dataUri.length - i - 1) * 3 / 4);
  }

  /** รวมขนาดรูปโปรไฟล์ทุกคน ใช้โชว์ในหน้าข้อมูลและสำรอง */
  function photoTotalBytes() {
    return db.users.reduce(function (n, u) { return n + photoBytes(u.photo); }, 0);
  }

  /**
   * ตั้งรูปโปรไฟล์ของตัวเอง
   * @returns {{ok:boolean, reason?:string, bytes?:number}}
   */
  function setPhoto(dataUri) {
    var u = me();
    if (!u) return { ok: false, reason: 'ไม่พบผู้ใช้' };
    if (!/^data:image\/(png|jpeg|webp);base64,/.test(dataUri || '')) {
      return { ok: false, reason: 'ไฟล์นี้ไม่ใช่รูปภาพที่รองรับ' };
    }
    var bytes = photoBytes(dataUri);
    if (bytes > PHOTO_MAX_BYTES) return { ok: false, reason: 'รูปใหญ่เกินไป', bytes: bytes };
    snapshot('เปลี่ยนรูปโปรไฟล์');
    u.photo = dataUri;
    audit('user.photo', u.name);
    commit();
    return { ok: true, bytes: bytes };
  }

  function removePhoto() {
    var u = me();
    if (!u || !u.photo) return false;
    snapshot('ลบรูปโปรไฟล์');
    u.photo = null;
    audit('user.photoClear', u.name);
    commit();
    return true;
  }

  /* ---------- คนที่ทำงานด้วยบ่อย ----------
   *
   * นับจากการอยู่ในงานเดียวกันจริง ไม่ใช่จากการอยู่โปรเจกต์เดียวกัน
   * โปรเจกต์ใหญ่ ๆ มีคนเป็นสิบที่ไม่เคยแตะงานเดียวกันเลย ถ้านับจากโปรเจกต์
   * รายชื่อจะกลายเป็นทะเบียนพนักงาน ไม่ใช่คนที่คุยด้วยจริง
   */
  function frequentCollaborators(userId, limit) {
    var uid = userId || (me() && me().id);
    if (!uid) return [];
    var i = index(), count = {};

    function bump(id) {
      if (!id || id === uid) return;
      count[id] = (count[id] || 0) + 1;
    }

    db.tasks.forEach(function (t) {
      var people = [t.assigneeId].concat(t.followers || []);
      (i.storyByTask[t.id] || []).forEach(function (s) { people.push(s.actorId); });
      if (people.indexOf(uid) < 0) return;
      /* กรองด้วยสายตาของคนที่กำลังเปิดดู ไม่ใช่ของเจ้าของโปรไฟล์
       * เปิดโปรไฟล์คนอื่นแล้วเห็นรายชื่อจากงานลับที่ตัวเองเข้าไม่ถึงไม่ได้ */
      if (!canSeeTask(t.id)) return;
      people.forEach(bump);
    });

    var circle = role() === 'guest' ? guestCircle(db.currentUserId) : null;
    return Object.keys(count)
      .filter(function (id) { return !circle || circle[id]; })
      .map(function (id) { return { user: user(id), n: count[id] }; })
      .filter(function (x) { return x.user && x.user.active !== false; })
      .sort(function (a, b) { return b.n - a.n || a.user.name.localeCompare(b.user.name); })
      .slice(0, limit || 5);
  }

  /** 4b — ไม่อยู่ในวันนั้นไหม (ไม่ระบุ = วันนี้) ดูทุกช่วงใน awayRanges — ใช้ทั้งป้าย การมอบหมายแบบวนรอบ และภาระงาน */
  function isAway(userId, date) {
    return !!awayOn(userId, date);
  }

  /* ======================================================================
   * 2c — ค้นหา ฟิลด์ (รหัสงาน คลังฟิลด์) แท็ก นำเข้า/ส่งออก และงานดูแลโปรเจกต์
   * ====================================================================== */

  /* ---------- นิยามฟิลด์ ---------- */

  /** นิยามของฟิลด์จากรหัส — คลังก่อน แล้วไล่ทุกโปรเจกต์ */
  function fieldDef(fieldId) {
    if (!fieldId) return null;
    var lib = (db.fieldLib || []).filter(function (f) { return f.id === fieldId; })[0];
    if (lib) return lib;
    for (var i = 0; i < db.projects.length; i++) {
      var f = (db.projects[i].fields || []).filter(function (x) { return x.id === fieldId; })[0];
      if (f) return f;
    }
    return null;
  }

  /** { fieldId: true } ของฟิลด์รหัสงานทุกอัน */
  function idFieldSet() {
    var out = {};
    db.projects.forEach(function (p) {
      (p.fields || []).forEach(function (f) { if (f.type === 'id') out[f.id] = true; });
    });
    return out;
  }

  /** ค่าฟิลด์เป็นข้อความอ่านได้ — ใช้ใน CSV ค้นหา และที่ไม่ได้วาดเป็นป้ายสี */
  function fieldText(f, v) {
    if (v === null || v === undefined || v === '') return '';
    if (!f) return String(v);
    if (f.type === 'id') return (f.prefix || 'ID') + '-' + v;
    if (f.type === 'formula') return f.out === 'date' ? String(v) : formatNumber(f, v);
    if (f.type === 'ref') return refNames(v);
    if (f.type === 'number') return formatNumber(f, v);
    if (f.type === 'multi') return [].concat(v).join(' · ');
    if (f.type === 'person') { var pu = user(v); return pu ? pu.name : ''; }
    return String(v);
  }

  /** ออกเลขรหัสงานให้งานในโปรเจกต์ที่ยังไม่มี เรียงตามคอลัมน์แล้วตามลำดับในคอลัมน์
   *  ไม่ commit (commit เรียกเอง) คืน true ถ้ามีอะไรเปลี่ยน */
  function assignIds() {
    var changed = false;
    db.projects.forEach(function (p) {
      var idfs = (p.fields || []).filter(function (f) { return f.type === 'id'; });
      if (!idfs.length) return;
      var secOrder = {};
      p.sections.forEach(function (s, k) { secOrder[s.id] = k; });
      var list = tasksInProject(p.id).slice().sort(function (a, b) {
        return ((secOrder[a.membership.sectionId] || 0) - (secOrder[b.membership.sectionId] || 0)) ||
          (a.membership.position - b.membership.position);
      }).map(function (x) { return x.task.id; });
      idfs.forEach(function (f) {
        var have = {};
        db.fieldValues.forEach(function (v) { if (v.fieldId === f.id) have[v.taskId] = true; });
        list.forEach(function (tid) {
          if (have[tid]) return;
          db.fieldValues.push({ taskId: tid, fieldId: f.id, value: f.next });
          f.next = (f.next || 1) + 1;
          changed = true;
        });
      });
    });
    return changed;
  }

  /** รหัสงานทั้งหมดของงานหนึ่ง เช่น ['REQ-12'] */
  function taskCodes(t) {
    var out = [];
    var row = index().fvByTask[t.id] || {};
    Object.keys(row).forEach(function (fid) {
      var f = fieldDef(fid);
      if (f && f.type === 'id') out.push(fieldText(f, row[fid].value));
    });
    return out;
  }

  /** หางานจากรหัส (REQ-12) — เฉพาะงานที่คนนี้เห็น ใช้กับการ @อ้างถึงและค้นหา */
  function findByCode(code) {
    var m = String(code || '').trim().toUpperCase().match(/^([A-Z0-9]+)-(\d+)$/);
    if (!m) return [];
    var out = [];
    db.projects.forEach(function (p) {
      (p.fields || []).forEach(function (f) {
        if (f.type !== 'id' || f.prefix !== m[1]) return;
        db.fieldValues.forEach(function (v) {
          if (v.fieldId === f.id && String(v.value) === String(+m[2])) {
            var t = task(v.taskId);
            if (t && canSeeTask(t.id) && out.indexOf(t) < 0) out.push(t);
          }
        });
      });
    });
    return out;
  }

  /* ---------- คลังฟิลด์ขององค์กร ---------- */

  var LIB_KEYS = ['name', 'type', 'options', 'format', 'desc', 'notify'];

  function fieldLib() { return db.fieldLib || []; }
  function libField(id) { return fieldLib().filter(function (f) { return f.id === id; })[0] || null; }

  /** โปรเจกต์ที่ใช้ฟิลด์จากคลังนี้อยู่ */
  function libUsage(libId) {
    return db.projects.filter(function (p) {
      return (p.fields || []).some(function (f) { return f.id === libId && f.lib; });
    });
  }

  /** ฟิลด์จากคลัง — คัดลอกนิยามจากตัวที่เพิ่งแก้ไปให้คลังและทุกโปรเจกต์ที่ใช้ (ไม่ commit) */
  function propagateField(src) {
    if (!src) return;
    var lib = libField(src.id);
    if (!lib) return;
    var targets = [lib];
    db.projects.forEach(function (p) {
      (p.fields || []).forEach(function (f) { if (f.id === src.id && f.lib) targets.push(f); });
    });
    targets.forEach(function (f) {
      if (f === src) return;
      LIB_KEYS.forEach(function (k) { f[k] = clone(src[k] === undefined ? null : src[k]); });
      if (f.format === null && f.type !== 'number') delete f.format;
    });
  }

  /**
   * แก้นิยามฟิลด์ — ชื่อ คำอธิบาย ตัวเลือก (เปลี่ยนชื่อตัวเลือกแล้วค่าที่กรอกไว้เปลี่ยนตาม)
   * แจ้งเตือนเมื่อเปลี่ยน คำนำหน้ารหัสงาน รูปแบบตัวเลข
   * @param projectId  null = แก้ที่คลังฟิลด์โดยตรง
   * @param patch      { name, desc, notify, options: [{name, color, old}], prefix, format }
   */
  function updateFieldDef(projectId, fieldId, patch) {
    var f = projectId
      ? ((project(projectId) || {}).fields || []).filter(function (x) { return x.id === fieldId; })[0]
      : libField(fieldId);
    if (!f) return false;
    /* M2 รอบสอง — ฟิลด์ของโปรเจกต์ = แก้โครงสร้างโปรเจกต์ได้ (เหมือน addField/deleteField) · ฟิลด์ในคลัง = structure (NEEDS field-edit) */
    if (!(projectId ? mayStructure(projectId) : gate(can('structure'), 'structure'))) return false;
    snapshot('แก้ไขฟิลด์ “{f}”', { f: f.name });
    if (typeof patch.name === 'string' && patch.name.trim()) f.name = patch.name.trim().slice(0, 80);
    if (typeof patch.desc === 'string') f.desc = patch.desc.trim().slice(0, 300);
    if ('important' in patch) f.important = !!patch.important;   // Sprint 4b — แสดงบนการ์ด
    if ('notify' in patch) f.notify = !!patch.notify && (f.type === 'select' || f.type === 'multi');
    if (f.type === 'id' && patch.prefix) f.prefix = cleanPrefix(patch.prefix);
    if ((f.type === 'number' || f.type === 'formula') && 'format' in patch) f.format = normalizeFormat(patch.format);
    if (f.type === 'formula' && typeof patch.expr === 'string' && patch.expr) { f.expr = patch.expr; f.out = patch.out === 'date' ? 'date' : 'number'; }
    if (f.type === 'ref' && Array.isArray(patch.kinds) && patch.kinds.length) f.kinds = patch.kinds.slice(0, 3);
    if (Array.isArray(patch.options) && (f.type === 'select' || f.type === 'multi')) {
      var ren = {};
      patch.options.forEach(function (o) {
        if (o && o.old && o.name && o.old !== o.name) ren[o.old] = o.name;
      });
      f.options = normalizeOptions(patch.options.map(function (o) { return { name: String(o.name || '').trim(), color: o.color }; }));
      if (Object.keys(ren).length) {
        db.fieldValues.forEach(function (v) {
          if (v.fieldId !== f.id) return;
          if (Array.isArray(v.value)) v.value = v.value.map(function (x) { return ren[x] || x; });
          else if (ren[v.value]) v.value = ren[v.value];
        });
      }
    }
    propagateField(f);
    commit();
    return true;
  }

  /** สร้างฟิลด์ใหม่ในคลัง (รหัสงานเป็นของแต่ละโปรเจกต์ จึงอยู่ในคลังไม่ได้) */
  function createLibField(def) {
    if (!def || !def.name || def.type === 'id') return null;
    if (!gate(can('structure'), 'structure')) return null;       // M2 รอบสอง — NEEDS lib-new (structure)
    snapshot('สร้างฟิลด์ในคลัง');
    var f = normalizeFieldDef({
      id: uid('f'), name: String(def.name).trim().slice(0, 80), type: def.type || 'text',
      options: def.options, desc: def.desc || '', notify: !!def.notify
    });
    if (f.type === 'number') f.format = normalizeFormat(def.format);
    db.fieldLib = db.fieldLib || [];
    db.fieldLib.push(f);
    audit('field.lib-create', f.name);
    commit();
    return f;
  }

  /** ใช้ฟิลด์จากคลังในโปรเจกต์ — ค่าเดียวกันทุกโปรเจกต์ที่ใช้ (งานที่อยู่สองโปรเจกต์เห็นค่าเดียว) */
  function addLibFieldToProject(projectId, libId) {
    var p = project(projectId), lf = libField(libId);
    if (!p || !lf) return false;
    if (p.fields.some(function (f) { return f.id === libId; })) return false;
    if (!mayStructure(projectId)) return false;          // M2 รอบสอง — เพิ่มฟิลด์ในโปรเจกต์ (เหมือน addField)
    snapshot('เพิ่มฟิลด์จากคลัง');
    var c = clone(lf);
    c.lib = true;
    p.fields.push(c);
    commit();
    return true;
  }

  /** ยกฟิลด์ของโปรเจกต์ขึ้นคลัง ใช้รหัสเดิม ค่าที่กรอกไว้จึงตามไปด้วย */
  function promoteFieldToLib(projectId, fieldId) {
    var p = project(projectId);
    var f = p && p.fields.filter(function (x) { return x.id === fieldId; })[0];
    if (!f || f.lib || f.type === 'id' || libField(fieldId)) return false;
    if (!mayStructure(projectId)) return false;          // M2 รอบสอง — NEEDS field-promote
    snapshot('บันทึกฟิลด์ลงคลัง');
    var c = clone(f);
    delete c.lib;
    db.fieldLib = db.fieldLib || [];
    db.fieldLib.push(c);
    f.lib = true;
    audit('field.lib-create', f.name, 'จากโปรเจกต์ {p}', { p: p.name });
    commit();
    return true;
  }

  /** เอาออกจากคลัง — โปรเจกต์ที่ใช้อยู่ยังมีฟิลด์และค่าเดิม แต่แก้แยกกันได้แล้ว */
  function deleteLibField(libId) {
    var lf = libField(libId);
    if (!lf || !gate(can('structure'), 'structure')) return false;   // M2 รอบสอง — NEEDS lib-delete
    snapshot('ลบฟิลด์ออกจากคลัง');
    db.fieldLib = db.fieldLib.filter(function (f) { return f.id !== libId; });
    db.projects.forEach(function (p) {
      (p.fields || []).forEach(function (f) { if (f.id === libId) delete f.lib; });
    });
    audit('field.lib-delete', lf.name);
    commit();
    return true;
  }

  /* ---------- ค้นหาแบบมีตัวดำเนินการ ----------
   *   "วลีตรงตัว"   a | b (หรือ a OR b)   -ไม่เอาคำนี้   คำนำ*   ( จัดกลุ่ม )
   * ช่องว่าง = และ  คำธรรมดาค้นแบบมีอยู่ในข้อความ (ภาษาไทยไม่มีช่องว่างคั่นคำ)
   * คำนำ* = ต้องขึ้นต้นคำ (ต้นข้อความหรือหลังช่องว่าง/เครื่องหมาย) */
  function hasOperators(q) {
    return /["|()]|\*(\s|$)|(^|\s)-\S|\sOR\s/.test(String(q || ''));
  }

  function parseQuery(q) {
    var s = String(q || ''), toks = [], i = 0;
    while (i < s.length) {
      var c = s.charAt(i);
      if (/\s/.test(c)) { i++; continue; }
      if (c === '(' || c === ')' || c === '|') { toks.push({ k: c }); i++; continue; }
      var neg = false;
      if (c === '-' && i + 1 < s.length && !/\s/.test(s.charAt(i + 1))) { neg = true; i++; c = s.charAt(i); }
      if (c === '(') { if (neg) toks.push({ k: 'neg' }); continue; }
      if (c === '"') {
        var j = s.indexOf('"', i + 1);
        if (j < 0) j = s.length;
        var ph = s.slice(i + 1, j).trim().toLowerCase();
        i = j + 1;
        if (ph) toks.push({ k: 'w', v: ph, phrase: true, neg: neg });
        continue;
      }
      var j2 = i;
      while (j2 < s.length && !/[\s()|"]/.test(s.charAt(j2))) j2++;
      var w = s.slice(i, j2);
      i = j2;
      if (!neg && w === 'OR') { toks.push({ k: '|' }); continue; }
      w = w.toLowerCase();
      var pre = w.length > 1 && w.charAt(w.length - 1) === '*';
      if (pre) w = w.replace(/\*+$/, '');
      if (w) toks.push({ k: 'w', v: w, prefix: pre, neg: neg });
    }
    var pos = 0;
    function peek() { return toks[pos]; }
    function orE() {
      var c2 = [andE()];
      while (peek() && peek().k === '|') { pos++; c2.push(andE()); }
      return c2.length === 1 ? c2[0] : { t: 'or', c: c2 };
    }
    function andE() {
      var c3 = [];
      while (peek() && peek().k !== ')' && peek().k !== '|') { var u = unary(); if (u) c3.push(u); }
      return c3.length === 1 ? c3[0] : { t: 'and', c: c3 };
    }
    function unary() {
      var tk = toks[pos++];
      if (!tk) return null;
      if (tk.k === 'neg') { var n = unary(); return n ? { t: 'not', c: n } : null; }
      if (tk.k === '(') { var e = orE(); if (peek() && peek().k === ')') pos++; return e; }
      if (tk.k === 'w') {
        var node = { t: 'w', v: tk.v, prefix: !!tk.prefix, phrase: !!tk.phrase };
        return tk.neg ? { t: 'not', c: node } : node;
      }
      return null;
    }
    var out = [];
    while (pos < toks.length) {
      var e2 = orE();
      if (e2 && !(e2.t === 'and' && !e2.c.length)) out.push(e2);
      if (peek() && peek().k === ')') pos++;
    }
    return out.length === 1 ? out[0] : { t: 'and', c: out };
  }

  function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  function evalQuery(n, hay) {
    if (!n) return true;
    if (n.t === 'and') return n.c.every(function (x) { return evalQuery(x, hay); });
    if (n.t === 'or') return n.c.some(function (x) { return evalQuery(x, hay); });
    if (n.t === 'not') return !evalQuery(n.c, hay);
    if (n.prefix) {
      if (!n.re) n.re = new RegExp('(^|[\\s.,;:!?()\\[\\]{}"\'/\\\\|@#_\\-·])' + escRe(n.v));
      return n.re.test(hay);
    }
    return hay.indexOf(n.v) >= 0;
  }

  /** คำที่ต้องมี (ไม่นับคำที่ขึ้นต้นด้วย -) ใช้ให้คะแนนว่าตรงที่ชื่องานไหม */
  function queryTerms(n, out) {
    out = out || [];
    if (!n || n.t === 'not') return out;
    if (n.t === 'w') out.push(n.v);
    else (n.c || []).forEach(function (x) { queryTerms(x, out); });
    return out;
  }

  /** ข้อความทั้งหมดของงานที่ค้นได้ — ชื่อ รายละเอียด แท็ก คน โปรเจกต์ รหัสงาน และค่าฟิลด์ข้อความ/ตัวเลือก */
  function searchHay(t, i) {
    var parts = [t.name, plainText(t.notes, true), (t.tags || []).join(' ')];
    var u = i.user[t.assigneeId];
    if (u) parts.push(u.name);
    /* Sprint 3 — ค้นเจอจากข้อความในความเห็นด้วย (คนมักจำว่า "มีคนพูดเรื่องนี้ในงานไหน" มากกว่าชื่องาน) */
    (i.storyByTask[t.id] || []).forEach(function (s) {
      if (s.type === 'comment' && s.text) parts.push(plainText(s.text, true));
    });
    (i.memByTask[rootOf(t).id] || []).forEach(function (m) {
      var p = i.project[m.projectId];
      if (p) parts.push(p.name);
    });
    var row = i.fvByTask[t.id] || {};
    Object.keys(row).forEach(function (fid) {
      var f = fieldDef(fid);
      if (!f || f.type === 'person' || f.type === 'date') return;
      parts.push(fieldText(f, row[fid].value));
    });
    return parts.join(' \n ').toLowerCase();
  }

  /**
   * ค้นหาขั้นสูง
   * @param o { q, conds: [{f, op, v}], limit }
   *   q      ข้อความค้นหา รองรับตัวดำเนินการ (hasOperators) — ไม่มีตัวดำเนินการ = ให้คะแนนแบบเดิม
   *   conds  เงื่อนไขชุดเดียวกับตัวกรองของโปรเจกต์ (filterFields('*'))
   * เห็นเฉพาะงานที่ canSeeTask — งานส่วนตัวของคนอื่นไม่หลุดมา
   */
  function searchAdv(o) {
    o = o || {};
    var q = String(o.q || '').trim();
    var conds = (o.conds || []).filter(function (c) { return c && c.f; });
    if (!q && !conds.length) return [];
    var i = index();
    var ops = q && hasOperators(q);
    var ast = ops ? parseQuery(q) : null;
    var ql = q.toLowerCase();
    var terms = ast ? queryTerms(ast) : [ql];
    var codeHits = {};
    if (q && /^[A-Za-z0-9]+-\d+$/.test(q)) findByCode(q).forEach(function (t) { codeHits[t.id] = true; });
    var hits = [];
    db.tasks.forEach(function (t) {
      var score = 1;
      if (q) {
        if (ast) {
          if (!evalQuery(ast, searchHay(t, i))) return;
          var nm = t.name.toLowerCase();
          score = terms.some(function (w) { return nm.indexOf(w) >= 0; }) ? 60 : 30;
        } else {
          var name = t.name.toLowerCase();
          score = 0;
          if (codeHits[t.id]) score = 95;
          else if (name === ql) score = 100;
          else if (name.indexOf(ql) === 0) score = 80;
          else if (name.indexOf(ql) >= 0) score = 60;
          if (!score && plainText(t.notes, true).toLowerCase().indexOf(ql) >= 0) score = 30;
          if (!score) {
            var u = i.user[t.assigneeId];
            if (u && u.name.toLowerCase().indexOf(ql) >= 0) score = 25;
          }
          if (!score && (t.tags || []).some(function (g) {
            return String(g).toLowerCase().indexOf(ql) >= 0;
          })) score = 22;
          if (!score && (i.memByTask[rootOf(t).id] || []).some(function (m) {
            var p = i.project[m.projectId];
            return p && p.name.toLowerCase().indexOf(ql) >= 0;
          })) score = 15;
          if (!score && searchHay(t, i).indexOf(ql) >= 0) score = 12;   // ค่าฟิลด์ รหัสงาน
          if (!score) return;
        }
      }
      for (var k = 0; k < conds.length; k++) {
        if (!matchCond(t, conds[k], null)) return;
      }
      if (!canSeeTask(t.id)) return;
      if (t.completed) score -= 40;
      hits.push({ t: t, s: score });
    });
    return hits
      .sort(function (a, b) {
        if (b.s !== a.s) return b.s - a.s;
        return (a.t.dueOn || '9999') < (b.t.dueOn || '9999') ? -1 : 1;
      })
      .slice(0, o.limit || 300)
      .map(function (x) { return x.t; });
  }

  /* ---------- การค้นหาที่บันทึกไว้ (ของแต่ละคน ใน db.personal) ---------- */

  function savedSearches() { return personalOf().searches || []; }
  function savedSearch(id) { return savedSearches().filter(function (s) { return s.id === id; })[0] || null; }

  function saveSearch(o) {
    if (!me()) return null;
    var st = personalOf();
    st.searches = st.searches || [];
    if (st.searches.length >= 50) return null;
    snapshot('บันทึกการค้นหา');
    var s = {
      id: uid('ss'), name: String(o.name || '').trim().slice(0, 60) || 'การค้นหา',
      q: String(o.q || '').slice(0, 300), conds: clone(o.conds || []),
      mode: o.mode === 'calendar' ? 'calendar' : 'list'
    };
    st.searches.push(s);
    commit();
    return s;
  }

  function updateSavedSearch(id, patch) {
    var s = savedSearch(id);
    if (!s) return false;
    snapshot('แก้การค้นหาที่บันทึกไว้');
    if (typeof patch.name === 'string' && patch.name.trim()) s.name = patch.name.trim().slice(0, 60);
    if (typeof patch.q === 'string') s.q = patch.q.slice(0, 300);
    if (Array.isArray(patch.conds)) s.conds = clone(patch.conds);
    if (patch.mode) s.mode = patch.mode === 'calendar' ? 'calendar' : 'list';
    commit();
    return true;
  }

  function deleteSavedSearch(id) {
    var st = personalOf();
    if (!savedSearch(id)) return false;
    snapshot('ลบการค้นหาที่บันทึกไว้');
    st.searches = st.searches.filter(function (s) { return s.id !== id; });
    commit();
    return true;
  }

  /* ---------- แท็ก ---------- */

  /** งานที่มีแท็กนี้และคนนี้เห็นได้ */
  function tagTasks(name) {
    return db.tasks.filter(function (t) {
      return (t.tags || []).indexOf(name) >= 0 && canSeeTask(t.id);
    });
  }

  /** เปลี่ยนชื่อแท็กทั้งองค์กร (รวมกฎอัตโนมัติที่เติมแท็กนี้) — ชื่อใหม่ที่มีอยู่แล้ว = รวมแท็ก */
  /* M2 รอบสอง — แก้/ลบแท็กทั้งองค์กร = structure (NEEDS tag-rename/tag-delete) และไม่ใช่ผู้ดูแลระบบ
   * แตะได้เฉพาะงานที่ตัวเองแก้ได้ กับกฎอัตโนมัติของโปรเจกต์ที่ตัวเองแก้โครงสร้างได้
   * (เดิมสมาชิกเปลี่ยน/ลบแท็กในงานของโปรเจกต์ปิดที่มองไม่เห็นได้ด้วย) */
  function tagScope() {
    var all = trusted() || can('manage');
    return {
      task: function (t) { return all || can('write', t.id); },
      acts: function (fn) {
        db.projects.forEach(function (p) {
          if (!all && !canStructureProject(p.id)) return;
          (p.automations || []).forEach(function (a) {
            (a.paths || []).forEach(function (pt) { (pt.acts || []).forEach(fn); });
            (a.els || []).forEach(fn);
          });
        });
      }
    };
  }
  function renameTag(oldName, newName) {
    var nw = String(newName || '').trim().slice(0, 40);
    if (!oldName || !nw || nw === oldName) return 0;
    if (!gate(can('structure'), 'structure')) return 0;
    var sc = tagScope();
    snapshot('เปลี่ยนชื่อแท็ก');
    var n = 0;
    db.tasks.forEach(function (t) {
      var k = (t.tags || []).indexOf(oldName);
      if (k < 0 || !sc.task(t)) return;
      t.tags.splice(k, 1);
      if (t.tags.indexOf(nw) < 0) t.tags.push(nw);
      n++;
    });
    sc.acts(function (a) { if ((a.type === 'tag' || a.type === 'untag') && a.tag === oldName) a.tag = nw; });
    audit('tag.rename', oldName, '→ {t} ({n})', { t: nw, n: n });
    commit();
    return n;
  }

  function deleteTag(name) {
    if (!name) return 0;
    if (!gate(can('structure'), 'structure')) return 0;
    var sc = tagScope();
    snapshot('ลบแท็ก');
    var n = 0;
    db.tasks.forEach(function (t) {
      var k = (t.tags || []).indexOf(name);
      if (k >= 0 && sc.task(t)) { t.tags.splice(k, 1); n++; }
    });
    sc.acts(function (a) { if ((a.type === 'tag' || a.type === 'untag') && a.tag === name) a.tag = ''; });
    audit('tag.delete', name, '{n} งาน', { n: n });
    commit();
    return n;
  }

  /* ---------- นำเข้า CSV แบบจับคู่คอลัมน์ ---------- */

  var CSV_TARGETS = [
    { id: 'ignore',        label: 'ไม่นำเข้า' },
    { id: 'name',          label: 'ชื่องาน',               names: ['Name', 'Task Name', 'Task', 'ชื่องาน', 'ชื่อ', 'งาน', 'หัวข้อ', 'ชื่อเรื่อง'] },
    { id: 'notes',         label: 'รายละเอียด',            names: ['Notes', 'Description', 'รายละเอียด', 'หมายเหตุ', 'คำอธิบาย'] },
    { id: 'section',       label: 'เซกชัน',       names: ['Section/Column', 'Section', 'Column', 'เซกชัน', 'คอลัมน์', 'หมวด', 'สถานะ'] },
    { id: 'assignee',      label: 'ผู้รับผิดชอบ',           names: ['Assignee', 'ผู้รับผิดชอบ', 'ผู้รับงาน'] },
    { id: 'assigneeEmail', label: 'อีเมลผู้รับผิดชอบ',       names: ['Assignee Email', 'อีเมลผู้รับผิดชอบ'] },
    { id: 'collaborators', label: 'ผู้ร่วมงาน (ผู้ติดตาม)', names: ['Collaborators', 'Followers', 'ผู้ติดตาม', 'ผู้ร่วมงาน'] },
    { id: 'start',         label: 'วันเริ่ม',               names: ['Start Date', 'วันเริ่ม', 'เริ่ม', 'วันที่เริ่ม'] },
    { id: 'due',           label: 'กำหนดส่ง',              names: ['Due Date', 'กำหนดส่ง', 'วันครบกำหนด', 'วันที่ส่ง', 'ครบกำหนด'] },
    { id: 'priority',      label: 'ความสำคัญ',             names: ['Priority', 'ความสำคัญ'] },
    { id: 'type',          label: 'ชนิดงาน',               names: ['Type', 'ชนิดงาน'] },
    { id: 'tags',          label: 'แท็ก',                  names: ['Tags', 'แท็ก'] },
    { id: 'blockedBy',     label: 'รองาน (ถูกบล็อกโดย)',     names: ['Blocked By', 'Blocked By (Dependencies)', 'Dependencies', 'รองาน', 'ถูกบล็อกโดย'] },
    { id: 'dependents',    label: 'งานที่รองานนี้ (กำลังบล็อก)', names: ['Blocking (Dependents)', 'Dependents', 'Blocking', 'กำลังบล็อก'] },
    { id: 'parent',        label: 'เป็นงานย่อยของ',         names: ['Parent task', 'Parent Task', 'Parent', 'งานหลัก'] },
    { id: 'completed',     label: 'ทำเสร็จเมื่อ',            names: ['Completed At', 'ทำเสร็จเมื่อ'] }
  ];
  var CSV_NEW_TYPES = ['text', 'number', 'select', 'date'];

  /** ดูไฟล์ก่อนนำเข้า — หัวตาราง ตัวอย่างห้าแถว และการจับคู่ที่เดาให้ */
  function csvPreview(projectId, text, preset) {
    var rows = parseCsv(text);
    if (!rows.length) throw new Error('ไฟล์ว่างหรือไม่มีบรรทัดข้อมูล');
    var head = rows[0];
    var p = project(projectId);
    var used = {};
    var guess = head.map(function (h) {
      var hl = String(h || '').trim().toLowerCase();
      if (!hl || hl === 'task id' || hl === 'รหัสงาน') return 'ignore';
      /* ฟิลด์ที่ชื่อตรงเป๊ะ (ภาษาไทย) ชนะคำพ้องของคอลัมน์มาตรฐาน เช่น ฟิลด์ "สถานะ" */
      var fx = /[฀-๿]/.test(hl) ? ((p && p.fields) || []).filter(function (x) {
        return x.type !== 'id' && x.name.trim().toLowerCase() === hl;
      })[0] : null;
      if (fx) return 'field:' + fx.id;
      for (var k = 0; k < CSV_TARGETS.length; k++) {
        var c = CSV_TARGETS[k];
        if (c.names && !used[c.id] && c.names.some(function (n) { return n.toLowerCase() === hl; })) {
          used[c.id] = true;
          return c.id;
        }
      }
      var f = ((p && p.fields) || []).filter(function (x) {
        return x.type !== 'id' && x.name.trim().toLowerCase() === hl;
      })[0];
      return f ? 'field:' + f.id : 'ignore';
    });
    /* นำเข้าจาก Asana — คอลัมน์ที่เหลือ (ฟิลด์กำหนดเอง) สร้างเป็นฟิลด์ใหม่พร้อมเดาชนิดจากค่าในไฟล์ */
    if (preset === 'asana') {
      var SKIP = /^(task id|created at|created by|last modified|projects|section\/column)$/i;
      guess = guess.map(function (g, k) {
        if (g !== 'ignore' || SKIP.test(String(head[k] || '').trim())) return g;
        var vals = rows.slice(1).map(function (r) { return String(r[k] == null ? '' : r[k]).trim(); }).filter(Boolean);
        if (!vals.length) return 'ignore';
        if (vals.every(function (v) { return csvDate(v); })) return 'new:date';
        if (vals.every(function (v) { return /^-?\d+(\.\d+)?$/.test(v.replace(/,/g, '')); })) return 'new:number';
        var dist = {};
        vals.forEach(function (v) { dist[v] = 1; });
        return Object.keys(dist).length <= 20 ? 'new:select' : 'new:text';
      });
    }
    return { head: head, sample: rows.slice(1, 6), total: rows.length - 1, guess: guess };
  }

  /** วันที่จากไฟล์ — 2026-11-25, 2026/11/25, 25/11/2026 หรือ 25/11/2569 (พ.ศ.) */
  function csvDate(v) {
    var s = String(v || '').replace(/[๐-๙]/g, function (c) { return c.charCodeAt(0) - 0x0E50; })
      .replace(/^วันที่\s*/, '').replace(/[\sT,]+\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:น\.?|am|pm)?$/i, '').trim();      // "5/1/2570 14:30" ใช้แค่วันที่
    /* ตรวจเทคนิค B4 — คืนเฉพาะวันที่มีอยู่จริง (31/02 = ไม่มีวัน ไม่ใช่ 3 มี.ค.)
     * แบบ วัน/เดือน/ปี เป็นค่าเริ่มต้น ถ้าตัวที่สองเกิน 12 แปลว่าไฟล์เป็นแบบอเมริกา (เดือน/วัน/ปี) เช่นไฟล์ Asana ภาษาอังกฤษ */
    function mk(y, mo, d) {
      y = +y; mo = +mo; d = +d;
      if (y < 100) {                       // ปีสองหลัก (27 หรือ 70) — ค.ศ. หรือ พ.ศ. อันที่ใกล้ปีนี้กว่า ห่างเกิน 10 ปีถือว่าอ่านไม่ออก
        var cy = new Date().getFullYear(), ad = 2000 + y, be = 1957 + y;
        y = Math.abs(ad - cy) <= Math.abs(be - cy) ? ad : be;
        if (Math.abs(y - cy) > 10) return null;
      }
      if (y > 2400) y -= 543;
      var dt = new Date(y, mo - 1, d);
      return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d ? iso(dt) : null;
    }
    if (/^\d{4}-\d\d-\d\dT.*Z$/.test(String(v || '').trim())) return dayOf(String(v).trim());      // เวลาเต็มจากไฟล์ที่ Orbit ส่งออกเอง
    var m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (m) return mk(m[1], m[2], m[3]);
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/);
    if (m) {
      if (+m[2] > 12 && +m[1] <= 12) return mk(m[3], m[1], m[2]);     // 11/25/2026
      return mk(m[3], m[2], m[1]);                                     // 25/11/2026 หรือ 25/11/2569
    }
    /* ชื่อเดือน: 6 ม.ค. 2570 · 6 มกราคม พ.ศ. 2570 · 6-Jan-27 (Excel อังกฤษ) · January 6, 2027 — ไม่มีปี = ไม่เดา */
    m = s.match(/^(\d{1,2})[\s\-/.]*([ก-๙][ก-๙.]*|[a-z]+)[\s\-/.,]*(?:พ\.?ศ\.?\s*)?(\d{4}|\d{2})$/i);
    if (m && csvMonth(m[2])) return mk(m[3], csvMonth(m[2]), m[1]);
    m = s.match(/^([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/i);
    if (m && csvMonth(m[1])) return mk(m[3], csvMonth(m[1]), m[2]);
    return null;
  }
  var EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  /** เลขเดือน 1–12 จากชื่อเต็มหรือย่อ ไทย/อังกฤษ (จุดมีหรือไม่มีก็ได้) ไม่ใช่ชื่อเดือน = 0 */
  function csvMonth(w) {
    var k = String(w).toLowerCase().replace(/\./g, ''), i = QA_MON_FULL.indexOf(k);
    if (i < 0) i = QA_MON_SHORT.map(function (x) { return x.replace(/\./g, ''); }).indexOf(k);
    if (i < 0 && /^[a-z]{3,}$/.test(k)) i = EN_MONTHS.map(function (x) { return x.indexOf(k) === 0; }).indexOf(true);
    return i + 1;
  }
  /** ความสำคัญ/ชนิดงานจากไฟล์ — รับทั้งรหัส (high) และคำที่แอปแสดง (สูง) ว่าง = '' อ่านไม่ออก = null */
  var CSV_PRIO = { 'ด่วน': 'urgent', 'ด่วนที่สุด': 'urgent', 'ปานกลาง': 'medium', normal: 'medium', 'ปกติ': 'medium', '-': 'none', 'ไม่มี': 'none' };
  function csvPick(list, v, more) {
    var k = String(v || '').trim().toLowerCase();
    if (!k) return '';
    var hit = list.filter(function (x) { return x.id === k || x.label === k; })[0];
    return hit ? hit.id : (more && Object.prototype.hasOwnProperty.call(more, k) ? more[k] : null);
  }

  /** อ่านตัวเลขจากช่องในไฟล์ — คืน null เมื่อไม่แน่ใจว่าเป็นเลขอะไร (ผู้เรียกเก็บข้อความเดิมไว้ให้คนดู)
   *  เดิมลบทุกตัวที่ไม่ใช่ตัวเลขทิ้ง (500) จึงกลายเป็น 500, 1e3 เป็น 13, "5 m2" เป็น 52, "1.234,50" เป็น 1.2345 */
  function csvNumber(raw) {
    var s = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim(), neg = false;
    var m = s.match(/^\((.*)\)$/);                                   // (500) = ติดลบแบบบัญชี
    if (m) { neg = true; s = m[1].trim(); }
    m = s.match(/^([^\d]*?)(\d{1,3}(?: \d{3})+(?!\d)(?:[.,]\d+)?|\d[\d.,]*|\.\d+)(.*)$/);
    if (!m) return null;
    var pre = m[1].trim(), num = m[2].replace(/ /g, '').replace(/[.,]+$/, ''), rest = m[3];
    var sign = (pre.match(/[-−]/g) || []).length;
    if (sign > 1 || (sign && neg)) return null;
    if (sign) { neg = true; pre = pre.replace(/[-−]/, '').trim(); }
    /* ตัวอักษรติดกับเลข (Q3, v2) ไม่ใช่จำนวน ยกเว้นหน่วยเงิน */
    if (/[A-Za-zก-ฺเ-๙]$/.test(m[1]) && !/^(thb|usd|eur|gbp|jpy|cny|rmb|sgd|บาท)$/i.test(pre)) return null;
    var ex = rest.match(/^e([+-]?\d{1,2})(?![\w.])/i);
    if (ex) rest = rest.slice(ex[0].length);
    if (/(^|[\s\-−–—~\/:x×*])\d/i.test(rest)) return null;            // 10-20, 3 x 4, 12/5, 10:30
    var c = num.lastIndexOf(','), d = num.lastIndexOf('.');
    if (c >= 0 && d >= 0) {
      var dec = c > d ? ',' : '.', th = c > d ? '.' : ',';             // ตัวท้ายสุดคือจุดทศนิยม
      if (num.split(dec).length > 2) return null;
      num = num.split(th).join('').replace(dec, '.');
    } else if (c >= 0) {
      if (/^\d+,\d{1,2}$/.test(num)) num = num.replace(',', '.');      // 12,5 แบบยุโรป
      else if (/^\d{1,3}(,\d{2,3})*,\d{3}$/.test(num)) num = num.replace(/,/g, '');
      else return null;
    } else if (num.split('.').length > 2) {
      if (!/^\d{1,3}(\.\d{3})+$/.test(num)) return null;
      num = num.replace(/\./g, '');
    }
    var n = Number(num + (ex ? 'e' + ex[1] : ''));
    return isFinite(n) ? (neg ? -n : n) : null;
  }

  function csvList(v) {
    return String(v || '').split(/\s*[·,;]\s*/).map(function (x) {
      return x.replace(/\s*\((FS|SS|FF|SF)\)\s*$/, '').trim();
    }).filter(Boolean);
  }

  /**
   * นำเข้างานตามการจับคู่คอลัมน์
   * @param map  อาร์เรย์ยาวเท่าหัวตาราง ค่า = id ใน CSV_TARGETS | 'field:<id>' | 'new:<text|number|select|date>'
   * ทุกแถวเป็นงานใหม่ ไม่แตะงานเดิม งานหลัก/ลำดับก่อนหลังจับคู่จากชื่องาน (ในไฟล์ก่อน แล้วในโปรเจกต์)
   */
  function importTasksCsvMapped(projectId, text, map, opts) {
    var p = project(projectId);
    if (!p) throw new Error('ไม่พบโปรเจกต์');
    /* Sprint 1B — นำเข้า = สร้างงานหลายงานในโปรเจกต์ ต้องผ่านด่านเดียวกับการเพิ่มงาน */
    if (!canStructureProject(projectId)) throw new Error('การนำเข้าไฟล์ทำได้เฉพาะเจ้าของหรือผู้ดูแลโปรเจกต์');
    if (!canCreateTask(projectId)) throw new Error('คุณไม่มีสิทธิ์เพิ่มงานในโปรเจกต์นี้');
    var rows = parseCsv(text);
    if (rows.length < 2) throw new Error('ไฟล์ว่างหรือไม่มีบรรทัดข้อมูล');
    var head = rows[0];
    map = map || [];
    var col = {};
    map.forEach(function (tgt, k) { if (tgt && tgt !== 'ignore' && !(tgt in col)) col[tgt] = k; });
    if (!('name' in col)) throw new Error('ต้องเลือกคอลัมน์ที่เป็นชื่องาน');
    var res = { tasks: 0, sections: 0, fields: 0, subtasks: 0, deps: 0, kept: 0 };

    batch('นำเข้างานจาก CSV', null, function () {
      var byName = {}, byMail = {};
      db.users.forEach(function (u) {
        byName[u.name.trim().toLowerCase()] = u.id;
        if (u.email) byMail[u.email.trim().toLowerCase()] = u.id;
      });
      function who(v) {
        var k = String(v || '').trim().toLowerCase();
        return k ? (byMail[k] || byName[k] || null) : null;
      }
      var secByName = {};
      p.sections.forEach(function (s) { secByName[s.name.trim().toLowerCase()] = s.id; });
      function cell(r, k) { return k >= 0 && r[k] != null ? String(r[k]).trim() : ''; }

      /* ฟิลด์ใหม่จากคอลัมน์ที่เลือก "สร้างฟิลด์ใหม่" — ตัวเลือกเดียวได้ตัวเลือกจากค่าที่ไม่ซ้ำในไฟล์ */
      var fieldCols = [];
      map.forEach(function (tgt, k) {
        if (!tgt) return;
        if (tgt.indexOf('new:') === 0) {
          var ty = tgt.slice(4);
          if (CSV_NEW_TYPES.indexOf(ty) < 0) ty = 'text';
          var opts = [];
          if (ty === 'select') {
            rows.slice(1).forEach(function (r) {
              var v = cell(r, k);
              if (v && opts.indexOf(v) < 0 && opts.length < 50) opts.push(v);
            });
          }
          var nf = normalizeFieldDef({ id: uid('f'), name: String(head[k] || 'ฟิลด์').trim().slice(0, 80) || 'ฟิลด์',
            type: ty, options: opts });
          if (ty === 'number') nf.format = null;
          p.fields.push(nf);
          res.fields++;
          fieldCols.push({ k: k, f: nf });
        } else if (tgt.indexOf('field:') === 0) {
          var ef = p.fields.filter(function (x) { return 'field:' + x.id === tgt; })[0];
          if (ef && ef.type !== 'id') fieldCols.push({ k: k, f: ef });
        }
      });

      var made = [], posAt = {};        // ถามตำแหน่งท้ายคอลัมน์ครั้งเดียวต่อเซกชัน — เดิมถามทุกแถว ไฟล์ 4,000 แถวใช้เวลาเกือบนาที
      for (var r = 1; r < rows.length; r++) {
        var row = rows[r];
        var name = cell(row, col.name);
        if (!name) continue;
        var secId = p.sections[0].id;
        var secLabel = cell(row, col.section);
        if (secLabel) {
          var key = secLabel.toLowerCase();
          if (!secByName[key]) {
            var ns = { id: uid('s'), name: secLabel.slice(0, 120) };
            p.sections.push(ns);
            secByName[key] = ns.id;
            res.sections++;
          }
          secId = secByName[key];
        }
        /* ค่าที่อ่านไม่ออกหรือไม่ตรงกับอะไรในแอป เก็บข้อความเดิมไว้ในรายละเอียดของงาน (เหมือนฟิลด์ตัวเลข/วันที่) — เดิมทิ้งเงียบ ๆ */
        var lost = [];
        var keep = function (tgt) { lost.push(String(head[col[tgt]] || '').trim() + ': ' + cell(row, col[tgt]).slice(0, 200)); };
        var dateOf = function (tgt) {
          var raw = cell(row, col[tgt]), d = csvDate(raw);
          if (raw && !d) keep(tgt);
          return d;
        };
        var prio = csvPick(PRIORITIES, cell(row, col.priority), CSV_PRIO);
        if (prio === null) keep('priority');
        prio = prio || 'none';
        var type = csvPick(TASK_TYPES, cell(row, col.type));
        if (type === null) keep('type');
        type = type || 'task';
        var assignee = who(cell(row, col.assigneeEmail)) || who(cell(row, col.assignee));
        var noteTxt = cell(row, col.notes);
        if (opts && opts.asana && !assignee) {            // Asana — คนที่ไม่ตรงกับสมาชิกองค์กร เก็บชื่อไว้ในรายละเอียด
          var orig = cell(row, col.assignee) || cell(row, col.assigneeEmail);
          if (orig) noteTxt = (noteTxt ? noteTxt + '\n\n' : '') + 'ผู้รับผิดชอบเดิมใน Asana: ' + orig;
        } else if (!assignee) {
          if (cell(row, col.assignee)) keep('assignee');
          else if (cell(row, col.assigneeEmail)) keep('assigneeEmail');
        }
        var folIn = csvList(cell(row, col.collaborators)), fol = folIn.map(who).filter(Boolean);
        if (fol.length < folIn.length) keep('collaborators');
        var doneAt = dateOf('completed'), startAt = dateOf('start'), dueAt = dateOf('due');
        if (startAt && dueAt && startAt > dueAt) { keep('start'); startAt = dueAt; }      // เริ่มหลังกำหนดส่ง — กฎเดียวกับสร้างงานในแอป
        if (lost.length) {
          noteTxt = (noteTxt ? noteTxt + '\n\n' : '') + lost.join('\n');
          res.kept += lost.length;
        }
        var t = blankTask({
          name: name.slice(0, 500), notes: noteTxt,
          assigneeId: assignee,
          startOn: startAt, dueOn: dueAt,
          priority: prio, type: type,
          tags: csvList(cell(row, col.tags)),
          createdBy: db.currentUserId
        });
        fol.forEach(function (u) { if (t.followers.indexOf(u) < 0) t.followers.push(u); });
        if (doneAt) { t.completed = true; t.completedAt = doneAt; }
        posAt[secId] = secId in posAt ? posAt[secId] + 1 : nextPosition(projectId, secId);
        db.tasks.push(t);
        db.memberships.push({ id: uid('m'), taskId: t.id, projectId: projectId, sectionId: secId, position: posAt[secId] });
        fieldCols.forEach(function (fc) {
          var raw = cell(row, fc.k);
          if (!raw) return;
          var f = fc.f, val = null;
          if (f.type === 'number' || f.type === 'date') {
            val = f.type === 'number' ? csvNumber(raw) : csvDate(raw);
            if (val === null) {                   // อ่านไม่ออก — เก็บข้อความเดิมไว้ในรายละเอียด ไม่เดาแล้วใส่เลขผิด
              t.notes = (t.notes ? t.notes + '\n\n' : '') + f.name + ': ' + raw.slice(0, 200);
              res.kept++;
            }
          }
          else if (f.type === 'person') val = who(raw);
          else if (f.type === 'select' || f.type === 'multi') {
            var picks = f.type === 'multi' ? csvList(raw) : [raw];
            picks = picks.map(function (x) {
              var o = f.options.filter(function (y) { return y.name.toLowerCase() === x.toLowerCase(); })[0];
              if (!o && f.options.length < 100) {
                o = { name: x.slice(0, 60), color: OPTION_COLORS[f.options.length % OPTION_COLORS.length] };
                f.options.push(o);
                propagateField(f);
              }
              return o ? o.name : null;
            }).filter(Boolean);
            val = f.type === 'multi' ? picks : (picks[0] || null);
          } else val = raw.slice(0, 1000);
          if (val !== null && !(Array.isArray(val) && !val.length)) {
            db.fieldValues.push({ taskId: t.id, fieldId: f.id, value: val });
          }
        });
        made.push({ t: t, row: row });
        res.tasks++;
      }

      /* งานหลักและลำดับก่อนหลัง — หาจากชื่อในไฟล์ก่อน ไม่เจอค่อยหาในโปรเจกต์ */
      var nameMap = {};
      tasksInProject(projectId).forEach(function (x) {
        var k2 = x.task.name.trim().toLowerCase();
        if (!nameMap[k2]) nameMap[k2] = x.task;
      });
      /* ชื่องานซ้ำในไฟล์: ใช้งานที่อยู่ก่อนหน้าแถวนี้ใกล้ที่สุด (Asana ส่งงานหลักก่อนงานย่อย) ไม่มีค่อยใช้ตัวแรกที่ตามมา */
      var madeBy = {};
      made.forEach(function (x, ix) { x.ix = ix; var k3 = x.t.name.trim().toLowerCase(); (madeBy[k3] = madeBy[k3] || []).push(x); });
      var curIx = 0;
      function byTaskName(n) {
        var k4 = String(n || '').trim().toLowerCase(), l = madeBy[k4];
        if (l) {
          var best = null;
          l.forEach(function (y) { if (y.ix < curIx) best = y; });
          return (best || l.filter(function (y) { return y.ix !== curIx; })[0] || l[0]).t;
        }
        return nameMap[k4] || null;
      }
      /* รายชื่องานในช่องเดียว — ชื่องานมีเครื่องหมายจุลภาคได้ ("ถ่ายรูป, ตัดต่อ") จับชื่อที่ยาวที่สุดที่มีอยู่จริงก่อน
       * แล้วค่อยตัดที่จุลภาค  "(SS)" ท้ายชื่อ = ชนิดความสัมพันธ์จากไฟล์ที่ส่งออกจากแอปนี้ */
      var seps = 0;            // ชื่องานที่มีจุลภาคมากที่สุดมีกี่ตัว — ต่อชื่อยาวกว่านั้นไม่มีทางเจอ
      Object.keys(nameMap).concat(Object.keys(madeBy)).forEach(function (k) { seps = Math.max(seps, (k.match(/[,;]/g) || []).length); });
      function linkList(v) {
        var out = [];
        String(v || '').split(/\s*·\s*/).forEach(function (part) {
          var bits = part.split(/([,;])/);           // [ชื่อ, ตัวคั่น, ชื่อ, …]
          for (var i = 0; i < bits.length; i += 2) {
            for (var j = Math.min(bits.length - 1, i + 2 * seps); j >= i; j -= 2) {
              var s = bits.slice(i, j + 1).join('').trim(), ty = s.match(/\s*\((FS|SS|FF|SF)\)$/);
              var b = s && (byTaskName(s) || (ty && byTaskName(s.slice(0, -ty[0].length))));
              if (b) { out.push({ t: b, type: ty ? ty[1] : 'FS' }); i = j; break; }
            }
          }
        });
        return out;
      }
      made.forEach(function (x) {
        curIx = x.ix;
        var par = byTaskName(cell(x.row, col.parent));
        if (par && par.id !== x.t.id && !treeIds(x.t.id)[par.id]) {
          x.t.parentId = par.id;
          db.memberships = db.memberships.filter(function (m) { return m.taskId !== x.t.id; });
          res.subtasks++;
        }
        linkList(cell(x.row, col.blockedBy)).forEach(function (n) {
          var b = n.t;
          if (b.id !== x.t.id && !x.t.dependsOn.some(function (d) { return d.id === b.id; }) &&
              !dependsOnDeep(b.id, x.t.id)) {
            x.t.dependsOn.push({ id: b.id, type: n.type });
            res.deps++;
          }
        });
        linkList(cell(x.row, col.dependents)).forEach(function (n) {
          var d = n.t;
          if (d.id !== x.t.id && !d.dependsOn.some(function (y) { return y.id === x.t.id; }) &&
              !dependsOnDeep(x.t.id, d.id)) {
            d.dependsOn.push({ id: x.t.id, type: n.type });
            res.deps++;
          }
        });
      });
      /* 3b — งานหลักที่นำเข้า = งานเข้าโปรเจกต์ (อัตโนมัติ "added" รันตอน commit หลังใส่ค่าฟิลด์และงานหลักครบ) */
      made.forEach(function (x) { if (!x.t.parentId) notifyNewTask(x.t, projectId); });
      audit('project.import', p.name, 'นำเข้า {n} งาน', { n: res.tasks });
      res.ids = made.map(function (x) { return x.t.id; });       // ให้หน้าจอลงประวัติ "ให้ … เห็นงานนี้" ได้
    });
    return res;
  }

  /** คนที่ไฟล์ CSV จะมอบงานให้หรือใส่เป็นผู้ติดตาม (คอลัมน์ผู้รับผิดชอบ อีเมล ผู้ร่วมงาน)
   *  จับคู่ชื่อ/อีเมลแบบเดียวกับตอนนำเข้า — ใช้ถามก่อนนำเข้าโปรเจกต์ปิด ว่าใครจะได้เห็นงานทั้งที่ไม่ได้เป็นสมาชิก */
  function csvPeople(text, map) {
    var rows = parseCsv(text || ''), col = {}, out = [];
    (map || []).forEach(function (tgt, k) { if (tgt && tgt !== 'ignore' && !(tgt in col)) col[tgt] = k; });
    var byName = {}, byMail = {};
    db.users.forEach(function (u) {
      byName[u.name.trim().toLowerCase()] = u.id;
      if (u.email) byMail[u.email.trim().toLowerCase()] = u.id;
    });
    function who(v) {
      var k = String(v || '').trim().toLowerCase();
      return k ? (byMail[k] || byName[k] || null) : null;
    }
    rows.slice(1).forEach(function (r) {
      var cell = function (k) { return k >= 0 && r[k] != null ? String(r[k]).trim() : ''; };
      var a = who(cell(col.assigneeEmail)) || who(cell(col.assignee));
      if (a) out.push(a);
      csvList(cell(col.collaborators)).forEach(function (x) { var u = who(x); if (u) out.push(u); });
    });
    return out;
  }

  /* ---------- ส่งออกโปรเจกต์เป็น JSON และปฏิทิน .ics ---------- */

  /** โปรเจกต์เดียวพร้อมงาน งานย่อย ค่าฟิลด์ และความเห็น — ไม่รวมข้อมูลของโปรเจกต์อื่นหรือของส่วนตัว */
  function projectJson(projectId) {
    var p = project(projectId);
    if (!p) return '';
    var set = {};
    tasksInProject(projectId).forEach(function (x) { treeIds(x.task.id, set); });
    var tasks = db.tasks.filter(function (t) { return set[t.id]; });
    var people = {};
    tasks.forEach(function (t) {
      [t.assigneeId, t.createdBy].concat(t.followers || []).forEach(function (u) { if (u) people[u] = true; });
    });
    var pc = clone(p);
    delete pc.accessRequests;
    var out = {
      orbit: 'project', schema: SCHEMA, exportedAt: new Date().toISOString(),
      project: pc,
      memberships: clone(db.memberships.filter(function (m) { return m.projectId === projectId; })),
      tasks: clone(tasks),
      fieldValues: clone(db.fieldValues.filter(function (v) { return set[v.taskId]; })),
      comments: clone(db.stories.filter(function (s) { return set[s.taskId] && s.type === 'comment' && !s.deleted; })),
      users: Object.keys(people).map(function (id) {
        var u = user(id);
        return u ? { id: u.id, name: u.name, email: u.email || '' } : null;
      }).filter(Boolean)
    };
    audit('project.export', p.name, 'ส่งออก {n} งานเป็น JSON', { n: tasks.length });
    commit();
    return JSON.stringify(out, null, 2);
  }

  function icsEsc(s) {
    return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }

  /** ตัดบรรทัดที่ 75 ไบต์ตามมาตรฐาน RFC 5545 (นับไบต์ UTF-8 ภาษาไทยตัวละ 3 ไบต์) */
  function icsFold(line) {
    var out = '', bytes = 0;
    for (var k = 0; k < line.length; k++) {
      var ch = line.charAt(k);
      var code = line.charCodeAt(k);
      if (code >= 0xD800 && code <= 0xDBFF && k + 1 < line.length) { ch += line.charAt(++k); }
      var b = ch.length > 1 ? 4 : code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
      if (bytes + b > 73) { out += '\r\n '; bytes = 1; }
      out += ch;
      bytes += b;
    }
    return out;
  }

  /** ปฏิทิน .ics — งานที่ยังไม่เสร็จและมีวัน เป็นกิจกรรมทั้งวัน (วันเริ่มถึงกำหนดส่ง) */
  function icsText(tasks, calName, baseUrl) {
    var stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    var L2 = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Orbit//Tasks//TH', 'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH', 'X-WR-CALNAME:' + icsEsc(calName)];
    var n = 0;
    tasks.forEach(function (t) {
      if (t.completed || (!t.dueOn && !t.startOn) || !canSeeTask(t.id)) return;
      var a = t.startOn || t.dueOn, b = t.dueOn || t.startOn;
      if (b < a) { var tmp = a; a = b; b = tmp; }
      var desc = plainText(t.notes).slice(0, 800);
      if (baseUrl) desc = (desc ? desc + '\n\n' : '') + baseUrl + '#/task/' + t.id;
      L2.push('BEGIN:VEVENT', 'UID:' + t.id + '@orbit', 'DTSTAMP:' + stamp,
        'DTSTART;VALUE=DATE:' + a.replace(/-/g, ''),
        'DTEND;VALUE=DATE:' + addDays(b, 1).replace(/-/g, ''),
        'SUMMARY:' + icsEsc(t.name));
      if (desc) L2.push('DESCRIPTION:' + icsEsc(desc));
      if (baseUrl) L2.push('URL:' + baseUrl + '#/task/' + t.id);
      L2.push('END:VEVENT');
      n++;
    });
    L2.push('END:VCALENDAR');
    return { text: L2.map(icsFold).join('\r\n') + '\r\n', count: n };
  }

  function myTasksIcs(baseUrl) {
    var list = db.tasks.filter(function (t) { return t.assigneeId === db.currentUserId; });
    return icsText(list, L('งานของฉัน') + ' · Orbit', baseUrl);
  }

  function projectIcs(projectId, baseUrl) {
    var p = project(projectId);
    if (!p) return { text: '', count: 0 };
    var set = {};
    tasksInProject(projectId).forEach(function (x) { treeIds(x.task.id, set); });
    var res = icsText(db.tasks.filter(function (t) { return set[t.id]; }), p.name + ' · Orbit', baseUrl);
    audit('project.export', p.name, 'ส่งออกปฏิทิน .ics {n} งาน', { n: res.count });
    commit();
    return res;
  }

  /* ---------- บทบาทในโปรเจกต์ (ข้อความอิสระ ไม่ใช่สิทธิ์) ---------- */

  function projectRoles(projectId) {
    var p = project(projectId);
    if (!p || !p.roles) return [];
    return Object.keys(p.roles).map(function (id) { return { user: user(id), role: p.roles[id] }; })
      .filter(function (x) { return x.user && x.role; })
      .sort(function (a, b) { return a.user.name.localeCompare(b.user.name, 'th'); });
  }

  function setProjectRole(projectId, userId, text) {
    var p = project(projectId);
    if (!p || !user(userId)) return false;
    var r = String(text || '').trim().slice(0, 60);
    if ((p.roles[userId] || '') === r) return false;
    if (!mayEditProject(projectId)) return false;        // M2 รอบสอง — NEEDS project-roles/do-roles (structure)
    snapshot('ตั้งบทบาทในโปรเจกต์');
    if (r) p.roles[userId] = r; else delete p.roles[userId];
    commit();
    return true;
  }

  /* ---------- ขอสิทธิ์เข้าโปรเจกต์ปิด ----------
   * คนที่ได้ลิงก์โปรเจกต์ปิดมาแต่ไม่ได้เป็นสมาชิก กดขอสิทธิ์ได้ → เกิดงานมอบหมายให้เจ้าของโปรเจกต์
   * (ไม่มีเจ้าของ = ผู้ดูแลโปรเจกต์คนแรก แล้วค่อยผู้ดูแลระบบ) งานนี้เป็นงานส่วนตัว เห็นเฉพาะสองฝั่ง */
  function accessOwner(p) {
    var ok = function (id) { var u = user(id); return u && u.active !== false ? u : null; };
    if (p.owner && ok(p.owner)) return ok(p.owner);
    var adm = projectMembers(p.id).filter(function (m) { return m.access === 'admin' && ok(m.userId); })[0];
    if (adm) return ok(adm.userId);
    return db.users.filter(function (u) { return u.role === 'admin' && u.active !== false; })[0] || null;
  }

  /** คำขอที่ยังรอตอบของคนนี้ — คำขอแบบเก่า (เป็นงาน) ที่งานถูกลบไปแล้วถือว่าหมดอายุ ขอใหม่ได้ */
  function pendingRequest(projectId, userId) {
    var p = project(projectId);
    var r = p ? (p.accessRequests || []).filter(function (x) { return x.userId === (userId || db.currentUserId); })[0] || null : null;
    return r && (!r.taskId || task(r.taskId)) ? r : null;
  }

  /* Sprint 1B — คำขอสิทธิ์เป็นรายการในกล่องแจ้งเตือนของเจ้าของ (มีปุ่มให้สิทธิ์/ปฏิเสธในแถวนั้นเลย)
   * เดิมสร้างเป็นงานมอบหมายให้เจ้าของ ได้สองรายการในกล่องแจ้งเตือน (มอบหมาย + สร้างงาน)
   * ชื่องานติดภาษาของคนขอ และค้างอยู่ในงานของฉันของผู้ดูแล ปนกับงานจริง
   * ตอนนี้เก็บแค่ { userId, at, note } ที่โปรเจกต์ ข้อความแจ้งเก็บเป็นคีย์ แปลตามภาษาคนอ่าน */
  function requestAccess(projectId, note) {
    var p = project(projectId), u = me();
    if (!p || !u) return { ok: false, reason: 'ไม่พบโปรเจกต์' };
    if (projectAccess(projectId)) return { ok: false, reason: 'คุณเข้าโปรเจกต์นี้ได้อยู่แล้ว' };
    if (pendingRequest(projectId)) return { ok: false, reason: 'ส่งคำขอไปแล้ว รอเจ้าของโปรเจกต์ตอบ' };
    var owner = accessOwner(p);
    if (!owner) return { ok: false, reason: 'โปรเจกต์นี้ไม่มีเจ้าของให้ส่งคำขอ' };
    batch('ขอสิทธิ์เข้าโปรเจกต์', null, function () {
      var msg = String(note || '').trim().slice(0, 1000);
      p.accessRequests = (p.accessRequests || []).filter(function (r) { return r.userId !== u.id; });
      p.accessRequests.push({ userId: u.id, at: new Date().toISOString(), note: msg || null });
      /* แจ้งครั้งเดียว ชนิด access — ไม่ใช่ "มอบหมายงาน" จึงไม่ไปปนในตัวกรอง "มอบหมายให้ฉัน" */
      notifyOnly(null, [owner.id], 'ขอสิทธิ์เข้าโปรเจกต์ {p}', 'access', { p: p.name }, false,
        { projectId: p.id, route: 'p-overview' });
      audit('project.access-request', p.name, u.name);
    });
    return { ok: true, owner: owner };
  }

  /** คำขอจากรายการในกล่องแจ้งเตือน — ยังรอตอบอยู่และคนที่เปิดดูตอบได้ไหม */
  function accessRequestFor(n) {
    if (!n || n.kind !== 'access' || !n.projectId || !n.actorId) return null;
    var r = pendingRequest(n.projectId, n.actorId);
    var p = project(n.projectId);
    return r && p ? { project: p, userId: n.actorId, note: r.note || '', canAnswer: canAnswerAccess(p.id) } : null;
  }

  /** งานนี้เป็นคำขอเข้าโปรเจกต์ที่ยังไม่ได้ตอบไหม คืน { project, userId } */
  function accessRequestOf(taskId) {
    for (var k = 0; k < db.projects.length; k++) {
      var r = (db.projects[k].accessRequests || []).filter(function (x) { return x.taskId === taskId; })[0];
      if (r) return { project: db.projects[k], userId: r.userId };
    }
    return null;
  }

  /* ตรวจความปลอดภัย H2 — เดิมเจ้าของตอบได้เสมอ แม้บัญชีถูกปิดหรือโปรเจกต์ถูกล็อก (ล็อก = ผู้ดูแลระบบเท่านั้นที่เพิ่มคนได้)
   * ตอนนี้: ผู้ดูแลระบบ · หรือคนที่ยังใช้งานอยู่ มีบทบาทที่แก้โครงสร้างได้ เป็นผู้ดูแลโปรเจกต์หรือเจ้าของ และโปรเจกต์ไม่ได้ล็อก */
  function canAnswerAccess(projectId) {
    var p = project(projectId);
    if (!p || !isActive()) return false;
    if (can('manage')) return true;
    if (p.locked || !can('structure')) return false;
    return canInProject(projectId, 'admin') || p.owner === db.currentUserId;
  }
  /** ระดับสูงสุดที่คนตอบคำขอให้ได้ — ผู้ดูแลระบบ/ผู้ดูแลโปรเจกต์ให้ได้ทุกระดับ เจ้าของที่ไม่ใช่ผู้ดูแลโปรเจกต์ให้ได้ไม่เกินสิทธิ์ของตัวเอง */
  function grantCap(projectId) {
    if (can('manage') || canInProject(projectId, 'admin')) return 'admin';
    var a = projectAccess(projectId);
    return a === 'admin' ? 'admin' : (a || 'view');
  }

  /** ตอบคำขอ — grant = เพิ่มเป็นสมาชิกสิทธิ์ access (ค่าเริ่มต้นแก้ไขได้) แล้วปิดงานคำขอ */
  function answerAccess(projectId, userId, grant, access) {
    var p = project(projectId);
    var r = pendingRequest(projectId, userId);
    if (!p || !r || !canAnswerAccess(projectId)) return false;
    if (grant && (ACCESS_RANK[ACCESS_RANK[access] ? access : 'edit'] || 0) > (ACCESS_RANK[grantCap(projectId)] || 0)) return false;   // H2
    batch(grant ? 'ให้สิทธิ์เข้าโปรเจกต์' : 'ปฏิเสธคำขอเข้าโปรเจกต์', null, function () {
      if (grant) {
        setMemberRaw(projectId, userId, ACCESS_RANK[access] ? access : 'edit');
        audit('project.member', p.name, (user(userId) || {}).name + ' → ' + (access || 'edit'), null, 'pm:' + projectId + '|' + userId);
      }
      p.accessRequests = p.accessRequests.filter(function (x) { return x !== r; });
      var t = task(r.taskId);
      if (t && !t.completed) { internalDepth++; try { updateTask(t.id, { completed: true }, { quiet: true }); } finally { internalDepth--; } }
      if (t) log(t.id, grant ? 'ให้สิทธิ์เข้าโปรเจกต์แล้ว' : 'ปฏิเสธคำขอเข้าโปรเจกต์');
      /* Sprint 2B — ข้อความต่อท้ายชื่อคนตอบ ("สมชาย ให้สิทธิ์คุณเข้าโปรเจกต์ X แล้ว")
       * เดิม "สมชาย คุณได้รับสิทธิ์เข้าโปรเจกต์ X" มีประธานสองตัว อ่านแล้วงงว่าใครทำอะไร */
      notifyOnly(null, [userId], grant ? 'ให้สิทธิ์คุณเข้าโปรเจกต์ {p} แล้ว' : 'ปฏิเสธคำขอเข้าโปรเจกต์ {p} ของคุณ',
        'activity', { p: p.name }, false, grant ? { projectId: projectId, route: 'p-overview' } : null);
    });
    return true;
  }

  /* ---------- แปลงงานเป็นโปรเจกต์ ----------
   * ชื่องาน → ชื่อโปรเจกต์  ผู้รับผิดชอบ → เจ้าของ  ผู้ติดตาม → สมาชิก  งานย่อย → งานในโปรเจกต์
   * รายละเอียดของงานเป็นคำอธิบายโปรเจกต์ และสองฝั่งลิงก์หากัน งานเดิมยังอยู่ (ไม่ลบ) */
  function convertToProject(taskId) {
    var t = task(taskId);
    if (!t) return null;
    if (!canCreateProject()) { denied('create-project'); return null; }     // adm-share E
    if (!mayWriteTask(taskId)) return null;              // M2 รอบสอง — แปลงงานที่แก้ไม่ได้ (หรือมองไม่เห็น) ไม่ได้
    var homes = projectsOfTask(rootOf(t).id).map(function (x) { return x.project; });
    var secret = !homes.length || homes.some(function (h) { return h.visibility === 'private'; });
    return batch('แปลงงานเป็นโปรเจกต์', null, function () {
      var owner = t.assigneeId && user(t.assigneeId) ? t.assigneeId : db.currentUserId;
      var p = createProjectRaw({
        name: t.name, owner: owner, dueOn: t.dueOn || null,
        description: (t.notes ? t.notes + '\n\n' : '') +
          L('แปลงมาจากงาน') + ' @[' + refLabel(t.name) + '](' + t.id + ')'
      });
      p.visibility = secret ? 'private' : 'org';
      var people = [owner, db.currentUserId].concat(t.followers || []);
      people.forEach(function (u, k) {
        if (!user(u) || people.indexOf(u) !== k) return;
        setMemberRaw(p.id, u, u === owner || u === db.currentUserId ? 'admin' : 'edit');
      });
      var pos = 1;
      subtasks(taskId).slice().forEach(function (s) {
        s.parentId = null;
        db.memberships.push({ id: uid('m'), taskId: s.id, projectId: p.id, sectionId: p.sections[0].id, position: pos++ });
        log(s.id, 'ย้ายมาอยู่ในโปรเจกต์ {p}', { p: p.name });
      });
      t.notes = (t.notes ? t.notes + '\n\n' : '') + L('แปลงเป็นโปรเจกต์') + ' @[' + refLabel(p.name) + '](' + p.id + ')';
      log(taskId, 'แปลงเป็นโปรเจกต์ {p}', { p: p.name });
      audit('project.create', p.name, 'แปลงจากงาน “{t}”', { t: t.name });
      return p;
    });
  }

  /* ---------- แก้หลายงานพร้อมกัน (ย้อนกลับได้ครั้งเดียว) ---------- */

  function rootsOnly(ids) {
    return (ids || []).filter(function (id) { var t = task(id); return t && !t.parentId; });
  }

  function bulkAddToProject(ids, projectId, sectionId) {
    var list = rootsOnly(ids);
    if (!project(projectId) || !list.length) return 0;
    var may = canCreateTask(projectId) ? list.filter(function (id) { return can('write', id); }) : [];
    if (!may.length) { denied('create'); return 0; }   // Sprint 1B — บอกครั้งเดียว ไม่ใช่ทีละงาน
    list = may;                                         // งานที่ดูได้อย่างเดียวไม่เข้า และไม่ถูกนับ
    return batch('เพิ่ม {n} งานเข้าโปรเจกต์', { n: list.length }, function () {
      list.forEach(function (id) { addTaskToProject(id, projectId, sectionId); });
      return list.length;
    });
  }

  /* Sprint 3 — เลื่อนงานที่เลยกำหนดไปวันเดียวกันรวดเดียว (ประชุมรอบหน้า) และนับ "เลื่อนมาแล้ว N ครั้ง" ต่องาน
   * คนเห็นว่างานไหนถูกเลื่อนซ้ำ ๆ (≥3 ครั้งไฮไลต์) เรื่องที่ค้างเพราะไม่มีใครทำจริงจะไม่หายเงียบ ๆ
   * ย้อนกลับครั้งเดียว วันที่เปลี่ยนผ่าน updateTask จึงลงบันทึกของแต่ละงานตามปกติ */
  /** วันประชุมถัดไปของโปรเจกต์ (ISO หรือ null) ใช้เป็นตัวเลือกแรกตอนเลื่อนงานเลยกำหนด */
  function setNextMeeting(projectId, isoDate) {
    var p = project(projectId);
    if (!p || !can('write') || !canInProject(projectId, 'edit')) return false;
    if (isoDate && !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(isoDate)) return false;
    snapshot('ตั้งวันประชุมครั้งถัดไป');
    p.nextMeeting = isoDate || null;
    commit();
    return true;
  }

  /* Pre-pilot A — บันทึกประชุมแบบมีวันที่: ใช้ทั้งตอนสร้างโปรเจกต์จากเทมเพลตประชุมและเมนู "บันทึกประชุมครั้งใหม่"
   * เนื้อหามีหัวข้อวาระ/มติ/งานที่ต้องตามต่อ พร้อมตัวอย่างบรรทัดงาน ให้ใช้ "สร้างงานจากบรรทัด" ได้ทันที */
  function meetingPageTitle(iso) {
    var d = new Date((iso || today()) + 'T00:00:00');
    return L('บันทึกประชุม {d}', { d: d.getDate() + ' ' + global.I18N.monthsShort()[d.getMonth()] });
  }
  function meetingPageRaw(p, iso) {
    p.pages = p.pages || [];
    var x = normalizePage({ id: uid('pg'), title: meetingPageTitle(iso), icon: '🗓️',
      body: '## ' + L('วาระ') + '\n- \n\n## ' + L('มติ') + '\n- \n\n## ' + L('งานที่ต้องตามต่อ') + '\n- ' + L('ส่งสไลด์ @ชื่อ ศุกร์') + '\n',
      by: db.currentUserId, at: new Date().toISOString() });
    p.pages.push(x);
    return x;
  }
  function createMeetingPage(projectId) {
    var p = project(projectId);
    if (!p || !can('write') || !canInProject(projectId, 'edit') || (p.pages || []).length >= PAGE_MAX) return null;
    snapshot('สร้างหน้า');
    var x = meetingPageRaw(p, p.nextMeeting && p.nextMeeting >= today() ? p.nextMeeting : today());
    commit();
    return x;
  }

  /** งานที่ยังไม่เสร็จในเซกชันที่เลือก (ชั้นบนสุด) */
  function openTasksInSections(projectId, secIds) {
    return tasksInProject(projectId).filter(function (x) {
      return !x.task.completed && !x.task.parentId && secIds.indexOf(x.membership.sectionId) >= 0;
    }).map(function (x) { return x.task.id; });
  }
  /** ยกงานที่ยังไม่เสร็จทั้งหมดจากเซกชันที่เลือกไปเซกชันปลายทาง + แท็ก "ยกมาจาก {วัน}" — จุดย้อนกลับเดียว */
  function carryOpenToNext(projectId, fromSecIds, toSecId) {
    if (!project(projectId) || !can('write') || !canInProject(projectId, 'edit') || !section(projectId, toSecId)) return 0;
    var ids = openTasksInSections(projectId, (fromSecIds || []).filter(function (s) { return s !== toSecId; }));
    if (!ids.length) return 0;
    var tag = L('ยกมาจาก {d}', { d: today() });
    return batch('ยกงานที่ยังไม่เสร็จไปประชุมครั้งหน้า', null, function () {
      var moved = bulkMoveSection(ids, projectId, toSecId);
      ids.forEach(function (tid) {
        var tk = task(tid);
        if (tk && (tk.tags || []).indexOf(tag) < 0) updateTask(tid, { tags: (tk.tags || []).concat([tag]) }, { quiet: true });
      });
      return moved;
    });
  }

  function slipOverdue(projectId, newDate) {
    if (!project(projectId) || !newDate || !can('write') || !canInProject(projectId, 'edit')) return 0;
    var t0 = today();
    var ids = tasksInProject(projectId).filter(function (x) {
      return !x.task.completed && x.task.dueOn && x.task.dueOn < t0;
    }).map(function (x) { return x.task.id; });
    if (!ids.length) return 0;
    return batch('เลื่อนงานเลยกำหนดไปรอบถัดไป', null, function () {
      ids.forEach(function (id) { updateTask(id, { dueOn: newDate, slips: (task(id).slips || 0) + 1 }); });
      return ids.length;
    });
  }

  function bulkMoveSection(ids, projectId, sectionId) {
    var s = section(projectId, sectionId);
    if (!s) return 0;
    var list = rootsOnly(ids).filter(function (id) {
      return db.memberships.some(function (m) { return m.taskId === id && m.projectId === projectId; });
    });
    list = writableIds(list);                            // M2 รอบสอง — NEEDS bulk-section (ทุกงานต้องแก้ได้)
    if (!list.length) return 0;
    return batch('ย้าย {n} งาน', { n: list.length }, function () {
      list.forEach(function (id) { applyGroupValue(id, projectId, 'section', sectionId, null); });
      return list.length;
    });
  }

  function bulkSetField(ids, fieldId, value) {
    var f = fieldDef(fieldId);
    if (!f || f.type === 'id' || !ids.length) return 0;
    ids = writableIds(ids);
    if (!ids.length) return 0;
    return batch('ตั้ง {f} ให้ {n} งาน', { f: f.name, n: ids.length }, function () {
      ids.forEach(function (id) { setFieldValue(id, fieldId, clone(value)); });
      return ids.length;
    });
  }

  function bulkAddFollowers(ids, userIds) {
    var people = (userIds || []).filter(function (u) { return !!user(u); });
    if (!people.length || !ids.length) return 0;
    ids = writableIds(ids);                              // M2 รอบสอง — NEEDS bulk-followers (write) เดิมไม่มีด่านเลย
    if (!ids.length) return 0;
    return batch('เพิ่มผู้ติดตามให้ {n} งาน', { n: ids.length }, function () {
      ids.forEach(function (id) {
        var t = task(id);
        if (!t) return;
        people.forEach(function (u) {
          if (t.followers.indexOf(u) >= 0) return;
          t.followers.push(u);
          autoFire('follower', id, { user: u });
        });
      });
      return ids.length;
    });
  }

  function bulkAddTag(ids, tag) {
    var tg = String(tag || '').trim().slice(0, 40);
    if (!tg || !ids.length) return 0;
    ids = writableIds(ids);                              // M2 รอบสอง — NEEDS bulk-tag (write)
    if (!ids.length) return 0;
    return batch('เพิ่มแท็กให้ {n} งาน', { n: ids.length }, function () {
      ids.forEach(function (id) {
        var t = task(id);
        if (t && t.tags.indexOf(tg) < 0) updateTask(id, { tags: t.tags.concat([tg]) }, { quiet: true });
      });
      return ids.length;
    });
  }

  /** ทุกงานที่เลือกรองานนี้ — คืนจำนวนที่ผูกได้ (ข้ามที่จะวนลูป) */
  function bulkDependOn(ids, blockerId) {
    if (!task(blockerId)) return 0;
    ids = writableIds(ids);
    if (!ids.length) return 0;
    var n = 0;
    batch('ตั้งให้ {n} งานรองานอื่น', { n: ids.length }, function () {
      ids.forEach(function (id) { if (addDependency(id, blockerId, 'FS')) n++; });
    });
    return n;
  }

  /** รวมงานที่เลือกเข้ากับงานหลักหนึ่งชิ้น */
  function bulkMerge(ids, masterId) {
    ids = writableIds(ids);
    if (!ids.length) return 0;
    var n = 0;
    batch('รวมงานซ้ำ', null, function () {
      ids.forEach(function (id) { if (id !== masterId && mergeDuplicate(id, masterId)) n++; });
    });
    return n;
  }

  /* ======================================================================
   * 3a — อัตโนมัติ (Automations)
   *
   * อัตโนมัติหนึ่งตัว = ทริกเกอร์หนึ่งอัน + เส้นทางหลายเส้น (เงื่อนไข AND → การกระทำ) + เส้นทาง "อื่น ๆ"
   * เส้นทางแรกที่เงื่อนไขตรงครบได้ทำ ไม่ตรงสักเส้นและมี "อื่น ๆ" ก็ทำ "อื่น ๆ"
   *
   * ทุกจุดที่ข้อมูลเปลี่ยน (updateTask, setSectionRaw, setFieldRaw, notifyNewTask, addComment …)
   * เรียก autoFire() ใส่คิวไว้เฉย ๆ แล้ว commit() เป็นคนรันคิวก่อนบันทึก (drainAuto)
   * สิ่งที่คนกดกับสิ่งที่อัตโนมัติทำตามจึงย้อนกลับได้ครั้งเดียวและบันทึกครั้งเดียว
   *
   * กันวนไม่รู้จบ — การกระทำของอัตโนมัติปลุกอัตโนมัติอื่นได้เฉพาะตัวที่เปิด chain ไว้
   * ลึกได้ไม่เกิน 3 ชั้น และอัตโนมัติตัวเดิมรันกับงานเดิมได้ครั้งเดียวต่อหนึ่งการกด
   *
   * ทริกเกอร์ตามเวลา (ใกล้ครบกำหนด เลยกำหนด ตามกำหนดเวลา) ไม่มีเซิร์ฟเวอร์คอยปลุก
   * ตรวจเฉพาะตอนมีคนเปิดแอปอยู่ (autoTick จาก main.js) และจดคีย์ที่รันแล้วไว้ใน db.autoFired
   * ซึ่งซิงก์ไปทุกเครื่อง เครื่องอื่นที่ได้ข้อมูลชุดนั้นแล้วจะไม่รันซ้ำ
   *
   * เพิ่มทริกเกอร์/การกระทำใหม่ (เช่น 3b ฟอร์ม สถานะของชนิดงาน):
   *   S.autoRegister('trigger', { id, label, match(tr, ev, t) })  แล้วเรียก S.autoFire(id, taskId, info)
   *   S.autoRegister('action',  { id, label, task: true, run(act, ctx) })
   *   และเพิ่มช่องตั้งค่าใน autoTrigParams / autoActParams ของ main.js
   * ====================================================================== */

  var AUTO_ERR_LIMIT = 5, AUTO_RUNS_MAX = 200, AUTO_MAX_DEPTH = 3, AUTO_MAX_ACTS = 20, AUTO_MAX_PATHS = 5,
      AUTO_MAX_CONDS = 10, AUTO_MAX = 50, AUTO_MANUAL_MAX = 50, AUTO_TIME_CAP = 50, AUTO_FIRED_DAYS = 60;

  function dateIs(tr, ev) {
    var m = tr.mode || 'any';
    return m === 'any' || (m === 'set' ? !!ev.info.now : !ev.info.now);
  }
  function always() { return true; }

  /* time: ตรวจตามเวลา  manual: กดรันเอง  personal: ใช้ในงานของฉันได้ */
  var AUTO_TRIGGERS = [
    { id: 'added',       label: 'งานถูกเพิ่มเข้าโปรเจกต์', match: always },
    { id: 'moved',       label: 'งานถูกย้ายเข้าเซกชัน',
      match: function (tr, ev) { return !tr.sec || ev.info.sec === tr.sec; } },
    { id: 'completed',   label: 'งานทำเสร็จ / เปิดใหม่', personal: true,
      match: function (tr, ev) { return (tr.v !== false) === !!ev.info.v; } },
    { id: 'assignee',    label: 'ผู้รับผิดชอบเปลี่ยน',
      match: function (tr, ev) {
        if (tr.from && (tr.from === '@none' ? ev.info.old : ev.info.old !== tr.from)) return false;   // QA-B — จากคนนี้
        return !tr.user || (tr.user === '@none' ? !ev.info.user : ev.info.user === tr.user);
      } },
    { id: 'due',         label: 'กำหนดส่งเปลี่ยน', match: dateIs },
    { id: 'start',       label: 'วันเริ่มเปลี่ยน', match: dateIs },
    { id: 'field',       label: 'ค่าฟิลด์เปลี่ยน',
      match: function (tr, ev) {
        if (!tr.field || ev.info.field !== tr.field) return false;
        /* QA-B — "จากค่านี้" (tr.from) เป็นค่าเดิมก่อนเปลี่ยน */
        if (tr.from != null && tr.from !== '') {
          var ov = ev.info.old;
          if (!(Array.isArray(ov) ? ov.indexOf(tr.from) >= 0 : String(ov) === String(tr.from))) return false;
        }
        if (tr.val == null || tr.val === '') return true;
        var v = ev.info.value;
        return Array.isArray(v) ? v.indexOf(tr.val) >= 0 : String(v) === String(tr.val);
      } },
    { id: 'comment',     label: 'มีความเห็นใหม่',
      match: function (tr, ev) {   // QA-B — เฉพาะความเห็นที่มีข้อความนี้
        if (!tr.text) return true;
        var s = story(ev.info.story);
        return !!s && String(s.text || '').toLowerCase().indexOf(String(tr.text).toLowerCase()) >= 0;
      } },
    { id: 'tagadd',      label: 'มีแท็กถูกเพิ่ม',
      match: function (tr, ev) { return !tr.tag || ev.info.tag === tr.tag; } },
    { id: 'tagdel',      label: 'มีแท็กถูกเอาออก',
      match: function (tr, ev) { return !tr.tag || ev.info.tag === tr.tag; } },
    { id: 'subsdone',    label: 'งานย่อยเสร็จครบทุกอัน', match: always },
    { id: 'movedout',    label: 'งานถูกย้ายออกจากเซกชัน',
      match: function (tr, ev) { return !tr.sec || ev.info.sec === tr.sec; } },
    { id: 'attachment',  label: 'มีไฟล์แนบใหม่', match: always },
    { id: 'follower',    label: 'มีผู้ติดตามเพิ่ม', match: always },
    { id: 'unblocked',   label: 'งานไม่ถูกบล็อกแล้ว', match: always },
    { id: 'approval',    label: 'สถานะอนุมัติเปลี่ยน',
      match: function (tr, ev) { return !tr.v || ev.info.v === tr.v; } },
    { id: 'approaching', label: 'ใกล้ครบกำหนด', time: true, personal: true },
    { id: 'overdue',     label: 'เลยกำหนด', time: true, personal: true },
    { id: 'manual',      label: 'กดรันเอง', manual: true },
    { id: 'scheduled',   label: 'ตามกำหนดเวลา', time: true }
  ];

  function trigDef(id) { return AUTO_TRIGGERS.filter(function (x) { return x.id === id; })[0] || null; }
  function actDef(id) { return AUTO_ACTIONS.filter(function (x) { return x.id === id; })[0] || null; }

  /** ข้อผิดพลาดที่แปลได้ — เก็บเป็นคีย์ภาษาไทย + ค่า ลงประวัติการรัน */
  function autoErr(key, params) {
    var e = new Error(fill(key, params));
    e.autoKey = key;
    e.params = params || null;
    return e;
  }

  /** ลิงก์ตรงไปที่งาน (ใช้ในตัวแปร {link}) */
  function taskUrl(id) {
    try { return global.location.origin + global.location.pathname + '#/task/' + id; }
    catch (e) { return '#/task/' + id; }
  }

  /** เลื่อนวันแบบนับวันปฏิทินหรือวันทำงาน (วันทำงาน = ตามโปรเจกต์ ถ้าโปรเจกต์ไม่มีวันหยุดใช้ จ.–ศ.) */
  function shiftDate(base, n, unit, mode) {
    if (unit !== 'workdays') return addDays(base, n);
    var m = mode && mode !== 'all' ? mode : 'mon-fri';
    if (!n) return nextWorkday(base, m);
    var d = base, step = n < 0 ? -1 : 1, left = Math.abs(n), guard = 0;
    while (left > 0 && guard++ < 10000) {
      d = addDays(d, step);
      if (isWorkday(d, m)) left--;
    }
    return d;
  }

  /* ตัวแปรในข้อความ — {task} {link} {assignee} {creator} {triggerer} {due} {start} {created}
   * {project} {section} {field:ชื่อฟิลด์} แทนค่าตอนรัน แล้วเก็บเป็นข้อความธรรมดา */
  var AUTO_VARS = ['task', 'link', 'assignee', 'creator', 'triggerer', 'due', 'start', 'created',
                   'project', 'section'];

  function autoVars(text, ctx, md) {
    var t = ctx.t, p = ctx.p;
    function nm(id) { var u = user(id); return u ? u.name : ''; }
    return String(text || '').replace(/\{([a-z]+)(?::([^{}\n]{1,80}))?\}/g, function (all, k, arg) {
      switch (k) {
        case 'task':      return t ? t.name : '';
        case 'link':      return !t ? '' : md ? '@[' + refLabel(t.name) + '](' + t.id + ')' : taskUrl(t.id);
        case 'assignee':  return t ? nm(t.assigneeId) : '';
        case 'creator':   return t ? nm(t.createdBy) : '';
        case 'triggerer': return nm(ctx.ev && ctx.ev.by);
        case 'due':       return (t && t.dueOn) || '';
        case 'start':     return (t && t.startOn) || '';
        case 'created':   return t && t.createdAt ? dayOf(t.createdAt) : '';
        case 'project':   return p ? p.name : '';
        case 'section': {
          var s = p && ctx.m ? section(p.id, ctx.m.sectionId) : null;
          return s ? s.name : '';
        }
        case 'field': {
          if (!t || !arg) return '';
          var want = arg.trim().toLowerCase();
          var f = ((p && p.fields) || []).filter(function (x) {
            return x.id === arg.trim() || String(x.name).toLowerCase() === want;
          })[0];
          if (!f) return '';
          var v = fieldValue(t.id, f.id);
          if (v === null || v === undefined || v === '') return '';
          if (f.type === 'person') return nm(v);
          if (f.type === 'number') return formatNumber(f, v);
          if (f.type === 'id') return fieldText(f, v);
          return [].concat(v).join(', ');
        }
      }
      return all;
    });
  }

  /** วันจากสเปกแบบสัมพัทธ์ { n, unit: days|workdays, dir: after|before, from } */
  function autoDate(spec, ctx) {
    var t = ctx.t, from = spec.from || 'trigger', base = null;
    if (from === 'trigger') base = today();
    else if (from === 'created') base = t && t.createdAt ? dayOf(t.createdAt) : null;
    else if (from === 'due') base = t && t.dueOn;
    else if (from === 'start') base = t && t.startOn;
    else if (from.indexOf('field:') === 0 && t) {
      var fv = fieldValue(t.id, from.slice(6));
      base = typeof fv === 'string' && /^\d{4}-\d\d-\d\d/.test(fv) ? fv.slice(0, 10) : null;
    }
    if (!base) throw autoErr('ไม่มีวันตั้งต้นให้นับ');
    var n = Math.max(0, Math.min(3650, parseInt(spec.n, 10) || 0)) * (spec.dir === 'before' ? -1 : 1);
    return shiftDate(base, n, spec.unit, ctx.p && ctx.p.workDays);
  }

  /** หมุนเวียนรายชื่อ — ข้ามคนที่ปิดบัญชีหรือตั้งสถานะไม่อยู่ครอบวันนี้ จำตำแหน่งไว้ที่ act.ptr */
  function roundRobin(act) {
    var list = (act.list || []).filter(function (u) { var x = user(u); return x && x.active !== false; });
    if (!list.length) throw autoErr('ยังไม่ได้เลือกคนในรายการหมุนเวียน');
    var start = (parseInt(act.ptr, 10) || 0) % list.length;
    for (var k = 0; k < list.length; k++) {
      var i = (start + k) % list.length;
      if (!isAway(list[i])) { act.ptr = i + 1; return list[i]; }
    }
    throw autoErr('ทุกคนในรายการหมุนเวียนไม่อยู่');
  }

  /** คนจากสเปก { mode: user|var|rr|none, user, var, list } */
  /** Autos+Import — หัวหน้าของผู้รับผิดชอบ (ตั้งที่หน้าผู้ดูแล) ไม่มีหัวหน้า → เจ้าของโปรเจกต์ + บันทึกหมายเหตุในประวัติการรัน */
  function autoManagerId(ctx) {
    var t = ctx.t, as = t && t.assigneeId ? user(t.assigneeId) : null;
    var mg = as && as.managerId ? user(as.managerId) : null;
    if (mg && mg.active !== false) return mg.id;
    var ow = ctx.p && ctx.p.owner && user(ctx.p.owner);
    if (!ow || ow.active === false) return null;
    if ((ctx.notes || []).length) return ow.id;
    (ctx.notes = ctx.notes || []).push({ k: as ? 'ไม่พบหัวหน้าของ {who} — ใช้เจ้าของโปรเจกต์ {owner} แทน' : 'งานนี้ไม่มีผู้รับผิดชอบ — ใช้เจ้าของโปรเจกต์ {owner} แทนหัวหน้า',
      p: { who: as ? as.name : '', owner: ow.name } });
    return ow.id;
  }

  function autoUser(spec, ctx) {
    var mode = spec.mode || 'user', t = ctx.t;
    if (mode === 'none') return null;
    if (mode === 'rr') return roundRobin(spec);
    var id = null;
    if (mode === 'var') {
      var v = spec['var'] || '';
      if (v === 'creator') id = t && t.createdBy;
      else if (v === 'triggerer') id = ctx.ev && ctx.ev.by;
      else if (v === 'assignee') id = t && t.assigneeId;
      else if (v === 'manager') {
        id = autoManagerId(ctx);
        if (!id) throw autoErr('ไม่พบหัวหน้าของผู้รับผิดชอบ และโปรเจกต์ยังไม่ได้ตั้งเจ้าของ');
      }
      else if (v === 'owner') {                             // QA-B — เจ้าของโปรเจกต์
        id = ctx.p && ctx.p.owner;
        if (!id) throw autoErr('โปรเจกต์นี้ยังไม่ได้ตั้งเจ้าของ');
      }
      else if (v.indexOf('field:') === 0 && t) id = fieldValue(t.id, v.slice(6));
    } else id = spec.user;
    var u = id ? user(id) : null;
    if (!u || u.active === false) throw autoErr('ไม่พบคนที่จะมอบหมาย');
    return u.id;
  }

  function needTask(ctx) { if (!ctx.t || !task(ctx.t.id)) throw autoErr('ไม่มีงานให้ทำ'); return ctx.t; }

  /* คนจาก "ตัวแปร" (คนสร้างงาน คนที่ทำให้ทำงาน ผู้รับผิดชอบเดิม ฟิลด์คน) รู้ตัวตอนรันเท่านั้น คนตั้งกฎไม่เคยถูกถาม
   * (ต่างจากคนที่ระบุชื่อ ซึ่งถามไปแล้วตอนบันทึกกฎ) ถ้าเขาจะได้เห็นงานในโปรเจกต์ (ปิด) ที่ไม่ได้เป็นสมาชิก
   * ห้ามเปิดให้เห็นเงียบ ๆ — โยนข้อผิดพลาดที่แปลได้ autoRun จะข้ามการกระทำนี้ ลงเหตุผลในประวัติการรัน
   * แล้วทำการกระทำที่เหลือในกฎต่อตามปกติ */
  function autoGuard(taskIds, who, key) {
    var r = revealOutsiders(taskIds, [who]);
    if (r.users.length) throw autoErr(key, { who: r.users[0].name, p: r.projects[0] ? r.projects[0].name : '' });
  }

  var AUTO_ACTIONS = [
    { id: 'section', label: 'ย้ายไปเซกชัน', task: true, run: function (a, ctx) {
      var t = needTask(ctx), p = ctx.p;
      var m = p && db.memberships.filter(function (x) { return x.taskId === t.id && x.projectId === p.id; })[0];
      if (!m) throw autoErr('งานไม่ได้อยู่ในโปรเจกต์นี้');
      if (!section(p.id, a.sec)) throw autoErr('เซกชันปลายทางถูกลบไปแล้ว');
      if (m.sectionId !== a.sec) setSectionRaw(m, a.sec, nextPosition(p.id, a.sec));
    } },
    { id: 'complete', label: 'ทำเครื่องหมายเสร็จ / เปิดใหม่', task: true, run: function (a, ctx) {
      var t = needTask(ctx), v = a.v !== false;
      if (!!t.completed !== v) updateTask(t.id, { completed: v }, { quiet: true });
    } },
    { id: 'assign', label: 'มอบหมายให้', task: true, run: function (a, ctx) {
      var t = needTask(ctx), who = autoUser(a, ctx);
      if (who && (a.mode || 'user') === 'var') autoGuard([t.id], who, 'ข้ามการมอบงาน: {who} ไม่ได้เป็นสมาชิกของ “{p}” จึงไม่เปิดให้เห็นงานนี้');
      if ((t.assigneeId || null) !== who) updateTask(t.id, { assigneeId: who }, { quiet: true });
    } },
    { id: 'due', label: 'ตั้งกำหนดส่ง', task: true, run: function (a, ctx) {
      var t = needTask(ctx), d = a.mode === 'clear' ? null : autoDate(a, ctx);
      if ((t.dueOn || null) !== d) updateTask(t.id, { dueOn: d }, { quiet: true });
    } },
    { id: 'start', label: 'ตั้งวันเริ่ม', task: true, run: function (a, ctx) {
      var t = needTask(ctx), d = a.mode === 'clear' ? null : autoDate(a, ctx);
      if ((t.startOn || null) !== d) updateTask(t.id, { startOn: d }, { quiet: true });
    } },
    { id: 'field', label: 'ตั้งค่าฟิลด์', task: true, run: function (a, ctx) {
      var t = needTask(ctx), p = ctx.p;
      var f = p && (p.fields || []).filter(function (x) { return x.id === a.field; })[0];
      if (!f || f.type === 'id') throw autoErr('ฟิลด์นี้ถูกลบไปแล้ว');
      var v = a.value;
      if (f.type === 'text') v = autoVars(v, ctx).slice(0, 2000);
      else if (f.type === 'number') {
        v = v === '' || v === null || v === undefined ? null : Number(v);
        if (v !== null && isNaN(v)) throw autoErr('ค่าตัวเลขไม่ถูกต้อง');
      } else if (f.type === 'select') {
        if (v && !(f.options || []).some(function (o) { return o.name === v; })) {
          throw autoErr('ตัวเลือก “{v}” ถูกลบไปแล้ว', { v: v });
        }
        v = v || null;
      } else if (f.type === 'multi') {
        v = [].concat(v || []).filter(function (x) {
          return (f.options || []).some(function (o) { return o.name === x; });
        });
      } else if (f.type === 'person') {
        v = a.mode === 'none' ? null : autoUser({ mode: a.mode || 'user', user: v, 'var': a['var'] }, ctx);
      } else if (f.type === 'date') {
        v = a.mode === 'clear' ? null : autoDate(a, ctx);
      }
      setFieldRaw(t.id, f.id, v);
    } },
    { id: 'comment', label: 'เพิ่มความเห็น', task: true, run: function (a, ctx) {
      var t = needTask(ctx), txt = autoVars(a.text, ctx, true).trim();
      if (!txt) throw autoErr('ข้อความว่าง');
      addComment(t.id, txt.slice(0, 5000));
    } },
    { id: 'followers', label: 'เพิ่มผู้ติดตาม', task: true, run: function (a, ctx) {
      var t = needTask(ctx), people = (a.users || []).slice(), skipped = null;
      (a.vars || []).forEach(function (v) {
        var id = v === 'creator' ? t.createdBy : v === 'triggerer' ? ctx.ev.by : v === 'assignee' ? t.assigneeId
          : v === 'owner' ? (ctx.p && ctx.p.owner) : v === 'manager' ? autoManagerId(ctx) : null;
        if (!id) return;
        /* คนจากตัวแปรที่ไม่ได้เป็นสมาชิกโปรเจกต์ (ปิด) — ไม่เพิ่ม คนอื่นยังเพิ่มตามปกติ แล้วบอกในประวัติการรัน */
        var r = revealOutsiders([t.id], [id]);
        if (r.users.length) { skipped = skipped || r; return; }
        people.push(id);
      });
      people.forEach(function (u) {
        if (!user(u) || t.followers.indexOf(u) >= 0) return;
        t.followers.push(u);
        autoFire('follower', t.id, { user: u });
      });
      if (skipped) throw autoErr('ไม่ได้เพิ่ม {who} เป็นผู้ติดตาม: ไม่ได้เป็นสมาชิกของ “{p}”',
        { who: skipped.users[0].name, p: skipped.projects[0] ? skipped.projects[0].name : '' });
    } },
    { id: 'tag', label: 'เพิ่มแท็ก', task: true, run: function (a, ctx) {
      var t = needTask(ctx), tg = String(a.tag || '').trim().slice(0, 40);
      if (!tg) throw autoErr('ยังไม่ได้ใส่แท็ก');
      if (t.tags.indexOf(tg) < 0) updateTask(t.id, { tags: t.tags.concat([tg]) }, { quiet: true });
    } },
    { id: 'untag', label: 'เอาแท็กออก', task: true, run: function (a, ctx) {
      var t = needTask(ctx), tg = String(a.tag || '').trim();
      if (t.tags.indexOf(tg) >= 0) updateTask(t.id, { tags: t.tags.filter(function (x) { return x !== tg; }) }, { quiet: true });
    } },
    { id: 'priority', label: 'ตั้งความสำคัญ', task: true, run: function (a, ctx) {
      var t = needTask(ctx), v = PRIORITIES.some(function (x) { return x.id === a.v; }) ? a.v : 'none';
      if (t.priority !== v) updateTask(t.id, { priority: v }, { quiet: true });
    } },
    { id: 'create', label: 'สร้างงาน / งานย่อย / ขออนุมัติ', task: false, run: function (a, ctx) {
      var kind = a.kind || 'task', t = ctx.t, p = ctx.p;
      var name = autoVars(a.name, ctx).replace(/\s+/g, ' ').trim().slice(0, 300) || 'งานใหม่';
      var attrs = { name: name, notes: autoVars(a.notes || '', ctx, true).slice(0, 20000),
                    type: kind === 'approval' && approvalsOn() ? 'approval' : 'task' };   // ซ่อนการขออนุมัติอยู่ = สร้างงานธรรมดา
      if (a.assign && a.assign.mode && a.assign.mode !== 'none') attrs.assigneeId = autoUser(a.assign, ctx);
      if (a.due && a.due.on) attrs.dueOn = autoDate(a.due, ctx);
      /* ผู้รับผิดชอบจากตัวแปรที่ไม่ได้เป็นสมาชิกโปรเจกต์ (ปิด) — สร้างงานต่อแต่ไม่มอบให้เขา แล้วบอกในประวัติการรัน */
      var hidden = null;
      if (attrs.assigneeId && a.assign.mode === 'var') {
        var hr = kind === 'task' ? outsidersOf(p && p.id, [attrs.assigneeId]) : (t ? revealOutsiders([t.id], [attrs.assigneeId]) : null);
        if (hr && hr.users.length) { hidden = hr; attrs.assigneeId = null; }
      }
      var c;
      if (kind === 'task') {
        if (!p) throw autoErr('ไม่มีโปรเจกต์ให้สร้างงาน');
        var sec = section(p.id, a.sec) ? a.sec : (ctx.m && section(p.id, ctx.m.sectionId) ? ctx.m.sectionId : p.sections[0].id);
        c = createTaskRaw(attrs, p.id, sec);
      } else {
        needTask(ctx);
        attrs.parentId = t.id;
        c = createTaskRaw(attrs, null, null);
      }
      if (attrs.assigneeId && c.followers.indexOf(attrs.assigneeId) < 0) c.followers.push(attrs.assigneeId);
      /* กฎตามเวลารันในเครื่องของทุกคนที่เปิดแอปอยู่ — ก่อนซิงก์ถึงกันอาจสร้างคนละงาน (dropTwins ตัดให้เหลืออันเดียวตอนรวม) */
      if (ctx.ev && /^(scheduled|approaching|overdue)$/.test(ctx.ev.type)) {
        var ok0 = 'auto:' + ctx.a.id + ':' + (t ? t.id : '') + ':' + today() + ':' + name, okN = ok0;
        for (var oi = 2; db.tasks.some(function (y) { return y.once === okN; }); oi++) okN = ok0 + '#' + oi;
        c.once = okN;
      }
      if (hidden) throw autoErr('สร้างงานแล้วแต่ไม่ได้มอบให้ {who}: ไม่ได้เป็นสมาชิกของ “{p}”',
        { who: hidden.users[0].name, p: hidden.projects[0] ? hidden.projects[0].name : '' });
    } },
    { id: 'addproj', label: 'เพิ่มเข้าโปรเจกต์อื่น', task: true, run: function (a, ctx) {
      var t = needTask(ctx), q = project(a.pid);
      if (!q || q.archived) throw autoErr('โปรเจกต์ปลายทางถูกลบหรือเก็บเข้าคลังแล้ว');
      if (t.parentId) throw autoErr('งานย่อยเพิ่มเข้าโปรเจกต์ไม่ได้');
      var have = db.memberships.filter(function (m) { return m.taskId === t.id && m.projectId === q.id; })[0];
      if (have) {
        if (a.sec && section(q.id, a.sec) && have.sectionId !== a.sec) setSectionRaw(have, a.sec, nextPosition(q.id, a.sec));
        return;
      }
      /* คู่กรณีของงานที่ไม่ได้เป็นสมาชิกโปรเจกต์ปลายทาง (ปิด) จะเห็นทุกอย่างที่คุยกันในงานนั้นต่อ — ไม่มีคนกดให้ถาม
       * จึงไม่เพิ่ม แล้วบอกเหตุผลในประวัติการรัน (คนตั้งกฎเพิ่มเขาเป็นสมาชิกก่อน แล้วกฎจะทำงานรอบถัดไป) */
      var jr = joinOutsiders([t.id], q.id);
      if (jr.users.length) throw autoErr('ไม่ได้เพิ่มเข้า “{p}”: {who} (ผู้รับผิดชอบ/ผู้ติดตามของงาน) ไม่ได้เป็นสมาชิกของโปรเจกต์นี้',
        { p: q.name, who: jr.users.map(function (u) { return u.name; }).join(', ') });
      addTaskToProject(t.id, q.id, section(q.id, a.sec) ? a.sec : null);
    } },
    /* เฉพาะงานของฉัน — ย้ายเซกชันส่วนตัวของเจ้าของ ไม่แตะจุดสีฟ้า */
    { id: 'mtmove', label: 'ย้ายไปเซกชันในงานของฉัน', task: true, personal: true, run: function (a, ctx) {
      var t = needTask(ctx);
      if (t.assigneeId !== db.currentUserId) throw autoErr('งานนี้ไม่ได้มอบหมายให้คุณแล้ว');
      var st = personalOf(), seen = st.mt.seen[t.id];
      if (mtSectionOf(t) === a.sec) return;
      if (!mtMove(t.id, a.sec)) throw autoErr('เซกชันปลายทางถูกลบไปแล้ว');
      if (seen === undefined) delete st.mt.seen[t.id]; else st.mt.seen[t.id] = seen;
    } }
  ];

  /* QA-B — การกระทำเพิ่ม: แจ้งเตือนเฉพาะคน, สร้างงานย่อยหลายอัน, งานติดตามผลจากเทมเพลต, ตั้งผู้อนุมัติ */
  function autoPeopleList(a, ctx) {
    var t = ctx.t, out = (a.users || []).slice();
    (a.vars || []).forEach(function (v) {
      var id = v === 'creator' ? t && t.createdBy : v === 'triggerer' ? ctx.ev && ctx.ev.by
        : v === 'assignee' ? t && t.assigneeId : v === 'owner' ? ctx.p && ctx.p.owner
        : v === 'manager' ? autoManagerId(ctx) : null;
      if (id) out.push(id);
    });
    return out.filter(function (u, i) { return u && user(u) && user(u).active !== false && out.indexOf(u) === i; });
  }
  AUTO_ACTIONS.push(
    { id: 'notify', label: 'แจ้งเตือนคนที่ระบุ', task: true, run: function (a, ctx) {
      var t = needTask(ctx), ids = autoPeopleList(a, ctx);
      if (!ids.length) throw autoErr('ยังไม่ได้เลือกคนที่จะแจ้ง');
      var txt = autoVars(a.text, ctx).replace(/\s+/g, ' ').trim().slice(0, 300) ||
        fill('งาน “{t}” ต้องการความสนใจจากคุณ', { t: t.name });
      /* คนที่ไม่ได้เป็นสมาชิกโปรเจกต์ปิดจะไม่ได้รับ (ไม่เปิดให้เห็นงานเงียบ ๆ) */
      var r = revealOutsiders([t.id], ids), skip = r.users.map(function (u) { return u.id; });
      var ok = ids.filter(function (u) { return skip.indexOf(u) < 0; });
      if (ok.length) notifyOnly(t.id, ok, '{m}', 'activity', { m: txt }, true);
      if (skip.length) throw autoErr('ไม่ได้แจ้ง {who}: ไม่ได้เป็นสมาชิกของ “{p}”',
        { who: r.users[0].name, p: r.projects[0] ? r.projects[0].name : '' });
    } },
    { id: 'subtasks', label: 'สร้างงานย่อยหลายอัน (เช็กลิสต์)', task: true, run: function (a, ctx) {
      var t = needTask(ctx);
      var lines = String(a.lines || '').split(/\r?\n/).map(function (x) { return x.replace(/^\s*[-*•\d.)]+\s*/, '').trim(); })
        .filter(Boolean).slice(0, 30);
      if (!lines.length) throw autoErr('ยังไม่ได้ใส่รายการงานย่อย');
      var who = a.assign && a.assign.mode && a.assign.mode !== 'none' ? autoUser(a.assign, ctx) : null;
      var due = a.due && a.due.on ? autoDate(a.due, ctx) : null;
      lines.forEach(function (ln) {
        var c = createTaskRaw({ name: autoVars(ln, ctx).slice(0, 300), parentId: t.id, assigneeId: who, dueOn: due }, null, null);
        if (who && c.followers.indexOf(who) < 0) c.followers.push(who);
      });
    } },
    { id: 'followup', label: 'สร้างงานติดตามผลจากเทมเพลตงาน', task: false, run: function (a, ctx) {
      var p = ctx.p;
      if (!p) throw autoErr('ไม่มีโปรเจกต์ให้สร้างงาน');
      if (!a.tpl || !findTaskTemplate(a.tpl)) throw autoErr('เทมเพลตงานถูกลบไปแล้ว');
      var sec = section(p.id, a.sec) ? a.sec : (ctx.m && section(p.id, ctx.m.sectionId) ? ctx.m.sectionId : null);
      if (!applyTaskTemplate(a.tpl, p.id, sec)) throw autoErr('สร้างงานจากเทมเพลตไม่ได้');
    } },
    { id: 'approvers', label: 'ตั้งเป็นงานขออนุมัติ + ผู้อนุมัติ', task: true, run: function (a, ctx) {
      if (!approvalsOn()) return;                    // ซ่อนการขออนุมัติอยู่ (flags.json: approvals) = กฎเดิมข้ามขั้นนี้ ไม่แปลงงาน
      var t = needTask(ctx), ids = autoPeopleList(a, ctx);
      if (!ids.length) throw autoErr('ยังไม่ได้เลือกผู้อนุมัติ');
      if (t.type !== 'approval') updateTask(t.id, { type: 'approval' }, { quiet: true });
      if (!setApprovers(t.id, ids, a.mode === 'any' ? 'any' : 'all')) throw autoErr('ตั้งผู้อนุมัติไม่ได้');
    } }
  );

  /** ลงทะเบียนทริกเกอร์หรือการกระทำใหม่ (ชิ้นงานถัดไป) — id ซ้ำ = แทนของเดิม */
  function autoRegister(kind, def) {
    var list = kind === 'action' ? AUTO_ACTIONS : AUTO_TRIGGERS;
    if (!def || !def.id) return false;
    for (var i = 0; i < list.length; i++) if (list[i].id === def.id) { list[i] = def; return true; }
    list.push(def);
    return true;
  }

  /** ปลุกอัตโนมัติ — ใส่คิวไว้ commit() เป็นคนรัน (info.projectId จำกัดโปรเจกต์ info.only จำกัดตัวอัตโนมัติ) */
  function autoFire(type, taskId, info) {
    if (!db) return;
    info = info || {};
    autoQueue.push({
      type: type, taskId: taskId || null, info: info, projectId: info.projectId || null,
      only: info.only || null, personal: !!info.personal,
      depth: autoCtx ? autoCtx.depth + 1 : 0, by: db.currentUserId
    });
  }

  function drainAuto() {
    autoDraining = true;
    batchDepth++;
    var ran = {}, guard = 0;
    try {
      while (autoQueue.length && guard++ < 1000) {
        var ev = autoQueue.shift();
        try { autoProcess(ev, ran); } catch (e) { console.error('อัตโนมัติทำงานผิดพลาด', e); }
      }
      autoQueue.length = 0;
    } finally {
      autoCtx = null;
      batchDepth--;
      autoDraining = false;
      dropIndex();
    }
  }

  function autoProcess(ev, ran) {
    var t = ev.taskId ? task(ev.taskId) : null;
    if (ev.taskId && !t) return;
    if (ev.personal) {
      var pa = (personalOf().auto || []).filter(function (a) { return a.id === ev.only; })[0];
      if (pa) autoConsider(pa, null, t, ev, ran);
      return;
    }
    var pids = ev.projectId ? [ev.projectId]
      : t ? (index().memByTask[t.id] || []).map(function (m) { return m.projectId; }) : [];
    pids.forEach(function (pid) {
      var p = project(pid);
      if (!p || p.archived) return;
      (p.automations || []).slice().forEach(function (a) { autoConsider(a, p, t, ev, ran); });
    });
    /* งานของฉัน "ทำเสร็จ → ย้าย" ของเจ้าของงานที่กำลังเปิดแอป (เครื่องอื่นตามทันตอน autoTick) */
    if (ev.type === 'completed' && ev.info.v && t && t.assigneeId === db.currentUserId && !ev.only) {
      (personalOf().auto || []).forEach(function (a) {
        if (!a.on || a.trigger.type !== 'completed') return;
        var key = 'mtc:' + a.id + ':' + t.id;
        if (db.autoFired && db.autoFired[key]) return;
        if (!db.autoFired) db.autoFired = {};
        db.autoFired[key] = today();
        autoConsider(a, null, t, { type: 'completed', taskId: t.id, info: ev.info, only: a.id,
          depth: ev.depth, by: ev.by, personal: true }, ran);
      });
    }
  }

  function autoConsider(a, p, t, ev, ran) {
    if (!a || !a.on || !a.trigger) return;
    if (ev.only) {
      if (a.id !== ev.only) return;
    } else {
      var def = trigDef(a.trigger.type);
      if (!def || def.time || def.manual || a.trigger.type !== ev.type) return;
      if (def.match && !def.match(a.trigger, ev, t)) return;
      if (ev.depth > 0 && !a.chain) return;           // การกระทำของอัตโนมัติอื่นปลุกได้เฉพาะตัวที่ยอม
    }
    var key = a.id + ':' + (t ? t.id : '');
    if (ev.depth >= AUTO_MAX_DEPTH || (ev.depth > 0 && ran[key])) {
      autoLog(p, a, t, ev, 'loop', 0, autoErr('หยุดไว้เพื่อกันการวนไม่รู้จบ'), null);
      return;
    }
    ran[key] = true;
    autoRun(a, p, t, ev);
  }

  /** เลือกเส้นทาง แล้วทำการกระทำทีละอัน — อันไหนพังลงประวัติ อันที่เหลือยังทำต่อ */
  function autoRun(a, p, t, ev) {
    var m = t && p ? db.memberships.filter(function (x) { return x.taskId === t.id && x.projectId === p.id; })[0] : null;
    var acts = null, pathIdx = null;
    var paths = a.paths || [];
    for (var i = 0; i < paths.length; i++) {
      var conds = paths[i].conds || [];
      if (!t && conds.length) continue;
      if (conds.every(function (c) { return matchCond(t, c, m); })) { acts = paths[i].acts || []; pathIdx = i; break; }
    }
    if (!acts && a.els) { acts = a.els; pathIdx = -1; }
    if (!acts || !acts.length) return false;     // ไม่ตรงเงื่อนไข หรือเส้นทางนั้นไม่มีการกระทำ ไม่ถือเป็นการรัน (Auto QA)
    var prev = autoCtx;
    autoCtx = { depth: ev.depth, a: a, p: p, t: t, m: m, ev: ev, notes: [] };
    var done = 0, err = null, trace = [];
    acts.slice(0, AUTO_MAX_ACTS).forEach(function (act) {
      try {
        var def = actDef(act.type);
        if (!def) throw autoErr('การกระทำนี้ใช้ไม่ได้แล้ว');
        if (def.task && !t) throw autoErr('ไม่มีงานให้ทำ');
        if (!p && !def.personal) throw autoErr('การกระทำนี้ใช้ในงานของฉันไม่ได้');
        def.run(act, autoCtx);
        done++;
        trace.push(act.type);
      } catch (e) {
        trace.push(act.type + '!');
        if (!err) err = e && e.autoKey ? e : autoErr('ทำไม่สำเร็จ: {m}', { m: String((e && e.message) || e).slice(0, 80) });
        if (!(e && e.autoKey)) console.error('อัตโนมัติทำไม่สำเร็จ', e);
      }
    });
    var notes = autoCtx.notes;
    autoCtx = prev;
    autoLog(p, a, t, ev, err ? 'err' : 'ok', done, err, pathIdx, trace, notes);
    return true;
  }

  /* QA-B — ทดลองรันกับงานที่เลือกโดยไม่บันทึก: รันจริงบนข้อมูลแล้วคืนข้อมูลกลับ สรุปสิ่งที่จะเปลี่ยน */
  function autoDryRun(pid, input, taskId) {
    var p = project(pid), t = task(taskId);
    if (!p || !t || !input) return null;
    var a = normalizeAuto(clone(input));
    a.on = true;
    var before = JSON.stringify(db), res = { matched: false, path: null, acts: [], tasks: [], created: [], counts: {} };
    var oldTasks = {};
    db.tasks.forEach(function (x) { oldTasks[x.id] = JSON.stringify(x); });
    var oldCounts = {};
    Object.keys(db).forEach(function (k) { if (Array.isArray(db[k])) oldCounts[k] = db[k].length; });
    var oldQueue = autoQueue.slice(), oldMem = {}, oldFv = {};
    db.memberships.forEach(function (x) { oldMem[x.taskId + '|' + x.projectId] = x.sectionId; });
    db.fieldValues.forEach(function (x) { oldFv[x.taskId + '|' + x.fieldId] = JSON.stringify(x.value); });
    res.moves = []; res.fvs = [];
    batchDepth++;
    try {
      var ev = { type: a.trigger.type, taskId: t.id, info: {}, depth: 0, by: db.currentUserId };
      res.matched = !!autoRun(a, p, t, ev);
      var last = (p.autoRuns || [])[(p.autoRuns || []).length - 1];
      if (res.matched && last) { res.path = last.p; res.acts = (last.ac || []).slice(); res.err = last.e ? fill(last.e, last.ep || undefined) : null; res.notes = (last.nt || []).map(function (n) { return fill(n.k, n.p); }); }
      db.tasks.forEach(function (x) {
        if (!(x.id in oldTasks)) { res.created.push({ id: x.id, name: x.name, type: x.type, sub: !!x.parentId }); return; }
        var o = JSON.parse(oldTasks[x.id]), keys = [];
        Object.keys(x).forEach(function (k) { if (JSON.stringify(x[k]) !== JSON.stringify(o[k])) keys.push(k); });
        if (keys.length) res.tasks.push({ id: x.id, name: x.name, keys: keys, from: o, to: JSON.parse(JSON.stringify(x)) });
      });
      Object.keys(db).forEach(function (k) {
        if (Array.isArray(db[k]) && oldCounts[k] !== undefined && db[k].length !== oldCounts[k]) res.counts[k] = db[k].length - oldCounts[k];
      });
      db.memberships.forEach(function (x) {
        var k = x.taskId + '|' + x.projectId;
        if (!(k in oldMem)) res.moves.push({ t: x.taskId, p: x.projectId, to: x.sectionId, added: true });
        else if (oldMem[k] !== x.sectionId) res.moves.push({ t: x.taskId, p: x.projectId, from: oldMem[k], to: x.sectionId });
      });
      var seenFv = {};
      db.fieldValues.forEach(function (x) {
        var k = x.taskId + '|' + x.fieldId; seenFv[k] = 1;
        var nv = JSON.stringify(x.value);
        if (oldFv[k] !== nv) res.fvs.push({ t: x.taskId, f: x.fieldId, from: oldFv[k] === undefined ? null : JSON.parse(oldFv[k]), to: x.value });
      });
      Object.keys(oldFv).forEach(function (k) {
        if (!seenFv[k]) res.fvs.push({ t: k.split('|')[0], f: k.split('|')[1], from: JSON.parse(oldFv[k]), to: null });
      });
    } finally {
      batchDepth--;
      autoCtx = null;
      db = JSON.parse(before);
      autoQueue.length = 0;
      oldQueue.forEach(function (q) { autoQueue.push(q); });
      dropIndex();
    }
    return res;
  }

  /** ประวัติการรัน — สั้นที่สุดเท่าที่อ่านรู้เรื่อง เก็บ 200 ครั้งล่าสุดต่อโปรเจกต์ (งานของฉัน 50) */
  /* Auto QA — กฎที่อ้างถึงเซกชัน/ฟิลด์/คนที่ไม่มีแล้ว: คืนข้อความสั้น ๆ ไว้ขึ้นป้ายเตือนในรายการ (ไม่มีปัญหาคืน null) */
  function autoIssue(pid, a) {
    var p = project(pid);
    if (!p || !a) return null;
    var tr = a.trigger || {};
    var hasF = function (id) { return (p.fields || []).some(function (f) { return f.id === id; }); };
    var okU = function (id) { if (!id || id === '@none' || id === ME) return true; var u = user(id); return !!u && u.active !== false; };
    if ((tr.type === 'moved' || tr.type === 'movedout') && tr.sec && !section(pid, tr.sec)) return 'เซกชันถูกลบ';
    if (tr.type === 'field' && tr.field && !hasF(tr.field)) return 'ฟิลด์ถูกลบ';
    var bad = null;
    (a.paths || []).map(function (x) { return x.acts || []; }).concat([a.els || []]).forEach(function (acts) {
      acts.forEach(function (x) {
        if (bad) return;
        if (x.type === 'section' && x.sec && !section(pid, x.sec)) bad = 'เซกชันถูกลบ';
        else if (x.type === 'field' && x.field && !hasF(x.field)) bad = 'ฟิลด์ถูกลบ';
        else if (x.type === 'assign' && (x.mode || 'user') === 'user' && x.user && !okU(x.user)) bad = 'คนที่เลือกไม่อยู่แล้ว';
        else if (x.type === 'assign' && x.mode === 'rr' && (x.list || []).length && !(x.list || []).some(function (u) { return okU(u); })) bad = 'คนที่เลือกไม่อยู่แล้ว';
      });
    });
    return bad;
  }

  function autoLog(p, a, t, ev, s, n, err, path, trace, notes) {
    var list = p ? (p.autoRuns = p.autoRuns || []) : personalOf().autoRuns;
    list.push({
      ac: trace || [],   // QA-B — การกระทำที่ทำ (type) ต่อท้าย ! = ทำไม่สำเร็จ
      at: new Date().toISOString(), a: a.id, an: (a.name || '').slice(0, 60),
      t: t ? t.id : null, tn: t ? String(t.name).slice(0, 60) : null,
      s: s, n: n, e: err ? err.autoKey : null, ep: err ? err.params : null,
      by: ev.by || null, tr: ev.type, p: path, nt: notes && notes.length ? notes.slice(0, 5) : undefined
    });
    var max = p ? AUTO_RUNS_MAX : 50;
    if (list.length > max) list.splice(0, list.length - max);
    /* Autos+Import — ผิดพลาดติดกัน 5 ครั้ง → ปิดเอง + แจ้งคนตั้งกฎ/เจ้าของโปรเจกต์ครั้งเดียว (เปิดใหม่ = เริ่มนับใหม่) */
    if (s === 'err') {
      a.errN = (a.errN || 0) + 1;
      if (a.errN >= AUTO_ERR_LIMIT && a.on) {
        a.on = false;
        a.autoOff = 'ปิดอัตโนมัติ: ผิดพลาดซ้ำ 5 ครั้ง';
        var who = [a.by, p && p.owner].filter(function (u, i, arr) { return u && user(u) && arr.indexOf(u) === i; });
        if (who.length) notifyOnly(null, who, 'อัตโนมัติ “{a}” ถูกปิดเองเพราะผิดพลาดซ้ำ 5 ครั้ง', 'activity',
          { a: a.name || a.trigger.type }, true, { projectId: p ? p.id : null, route: 'p-overview' });
      }
    } else if (s === 'ok' && a.errN) a.errN = 0;
  }

  /* ---------- อัตโนมัติตามเวลา ---------- */

  function timeHit(tr, t, now, td) {
    if (tr.type === 'approaching') {
      var days = Math.max(0, Math.min(365, parseInt(tr.days, 10)));
      if (isNaN(days)) days = 1;
      return t.dueOn >= td && t.dueOn <= addDays(td, days);
    }
    if (tr.type === 'overdue') {
      var n = Math.max(0, Math.min(8760, parseInt(tr.n, 10) || 0));
      var unit = tr.unit === 'hours' ? 3600000 : 86400000;
      var dueMs = new Date(t.dueOn + 'T' + (t.dueTime || '23:59') + ':59').getTime();
      return now >= dueMs + n * unit;
    }
    return false;
  }

  /** คีย์ของรอบตามกำหนดเวลาที่ถึงแล้ว (null = ยังไม่ถึง) — วันที่พลาดไปเพราะไม่มีใครเปิดแอปจะรันตามหลังในรอบเดียวกัน */
  function schedKey(a, td) {
    var tr = a.trigger, created = a.at ? dayOf(a.at) : '0000-00-00', fire, period;
    if (tr.freq === 'weekly') {
      var dow = new Date(td + 'T00:00:00').getDay(), mi = (dow + 6) % 7;
      var want = ((parseInt(tr.day, 10) || 0) + 6) % 7;
      period = addDays(td, -mi);
      fire = addDays(period, want);
    } else if (tr.freq === 'monthly') {
      var y = +td.slice(0, 4), mo = +td.slice(5, 7);
      var last = new Date(y, mo, 0).getDate();
      var dd = Math.min(Math.max(1, parseInt(tr.day, 10) || 1), last);
      period = td.slice(0, 7);
      fire = period + '-' + (dd < 10 ? '0' : '') + dd;
    } else {
      period = fire = td;
    }
    if (td < fire || fire < created) return null;
    return 'sch:' + a.id + ':' + period;
  }

  /**
   * ตรวจอัตโนมัติตามเวลา — main.js เรียกตอนเปิดแอป ทุก 5 นาที และหลังรับข้อมูลจากส่วนกลาง
   * @param opts.now  มิลลิวินาทีแทนเวลาจริง (ทดสอบ "เลยกำหนด N ชั่วโมง")
   * @returns จำนวนการรันที่ปลุก
   */
  function autoTick(opts) {
    if (!db || !isActive()) return 0;
    var now = (opts && opts.now) || Date.now(), td = today();
    var fired = db.autoFired || {};
    var out = [];
    db.projects.forEach(function (p) {
      if (p.archived) return;
      (p.automations || []).forEach(function (a) {
        if (!a.on || !a.trigger) return;
        var ty = a.trigger.type;
        if (ty === 'approaching' || ty === 'overdue') {
          var n = 0;
          tasksInProject(p.id).forEach(function (x) {
            var t = x.task;
            if (n >= AUTO_TIME_CAP || t.completed || !t.dueOn || !timeHit(a.trigger, t, now, td)) return;
            var key = (ty === 'approaching' ? 'apr:' : 'ovd:') + a.id + ':' + t.id + ':' + t.dueOn;
            if (fired[key]) return;
            n++;
            out.push({ key: key, type: ty, taskId: t.id, info: { projectId: p.id, only: a.id } });
          });
        } else if (ty === 'scheduled') {
          var sk = schedKey(a, td);
          if (!sk || fired[sk]) return;
          if (a.trigger.scope === 'tasks') {
            out.push({ key: sk });
            tasksInProject(p.id).filter(function (x) { return !x.task.completed; }).slice(0, 200)
              .forEach(function (x) {
                out.push({ type: 'scheduled', taskId: x.task.id, info: { projectId: p.id, only: a.id } });
              });
          } else {
            out.push({ key: sk, type: 'scheduled', taskId: null, info: { projectId: p.id, only: a.id } });
          }
        }
      });
    });
    /* งานของฉัน — เฉพาะของคนที่เปิดแอปอยู่ (ย้ายเซกชันส่วนตัวของคนอื่นไม่ได้) */
    var mine = db.personal && db.personal[db.currentUserId];
    ((mine && mine.auto) || []).forEach(function (a) {
      if (!a.on || !a.trigger) return;
      var ty = a.trigger.type, created = a.at ? dayOf(a.at) : '';
      mtTasks().forEach(function (t) {
        var key;
        if (ty === 'completed') {
          if (!t.completed || !t.completedAt || dayOf(t.completedAt) < created) return;
          key = 'mtc:' + a.id + ':' + t.id;
        } else if (ty === 'approaching' || ty === 'overdue') {
          if (t.completed || !t.dueOn || !timeHit(a.trigger, t, now, td)) return;
          key = (ty === 'approaching' ? 'mta:' : 'mto:') + a.id + ':' + t.id + ':' + t.dueOn;
        } else return;
        if (fired[key]) return;
        out.push({ key: key, type: ty, taskId: t.id, info: { only: a.id, personal: true } });
      });
    });
    if (!out.length) return 0;
    quietBatch(function () {
      if (!db.autoFired) db.autoFired = {};
      out.forEach(function (x) {
        if (x.key) db.autoFired[x.key] = td;
        if (x.type) autoFire(x.type, x.taskId, x.info);
      });
    });
    return out.filter(function (x) { return x.type; }).length;
  }

  function pruneFired(obj) {
    var out = {}, lim = addDays(today(), -AUTO_FIRED_DAYS);
    if (isObj(obj)) Object.keys(obj).forEach(function (k) { if (String(obj[k]) >= lim) out[k] = obj[k]; });
    return out;
  }

  /* ---------- จัดการอัตโนมัติ ---------- */

  function normalizeAuto(a) {
    if (typeof a.name !== 'string') a.name = '';
    a.on = a.on !== false;
    a.chain = !!a.chain;
    if (!isObj(a.trigger) || !a.trigger.type) a.trigger = { type: 'manual' };
    a.paths = Array.isArray(a.paths) && a.paths.length ? a.paths : [{ conds: [], acts: [] }];
    a.paths.forEach(function (pt) {
      if (!Array.isArray(pt.conds)) pt.conds = [];
      if (!Array.isArray(pt.acts)) pt.acts = [];
    });
    if (!Array.isArray(a.els)) a.els = null;
    if (!('by' in a)) a.by = null;
    if (!('at' in a)) a.at = null;
    return a;
  }

  /* ไล่ทุกการกระทำของทุกอัตโนมัติ (เปลี่ยนชื่อ/ลบแท็ก) ย้ายไปอยู่ใน tagScope() — กรองตามโปรเจกต์ที่แก้โครงสร้างได้ */

  /** สำเนาอัตโนมัติที่ชี้ไปหาคอลัมน์/ฟิลด์ชุดใหม่ (คัดลอกโปรเจกต์) */
  function remapAuto(a, idMap) {
    var s = JSON.stringify(a);
    Object.keys(idMap).forEach(function (k) {
      if (!k || k === idMap[k]) return;
      s = s.replace(new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9_])', 'g'), idMap[k]);
    });
    var c = JSON.parse(s);
    c.id = uid('au');
    (c.paths || []).forEach(function (pt) { (pt.acts || []).forEach(function (x) { delete x.ptr; }); });
    return c;
  }

  /* ---------- Autos+Import — คลังกฎของทีม (db.settings.ruleLibrary, ไม่ bump SCHEMA) ----------
   * เก็บกฎแบบพกพา: id เซกชัน/ฟิลด์ของโปรเจกต์ → โทเค็น @sec:ชื่อ / @fld:ชื่อ ตอนใช้ในโปรเจกต์อื่นจับคู่ตามชื่อ
   * ที่จับคู่ไม่ได้ปล่อยว่างแล้วคืนรายชื่อให้ตัวสร้างกฎถามผู้ใช้ */
  var RULELIB_MAX = 50;
  function ruleLibrary() { return ((db.settings && db.settings.ruleLibrary) || []).slice(); }

  function saveRuleToLibrary(pid, autoId, title) {
    var p = project(pid), a = pid !== '@me' && automation(pid, autoId);
    if (!p || !a || !canEditAutos(pid)) return null;
    var lib = ruleLibrary();
    if (lib.length >= RULELIB_MAX) return null;
    var s = JSON.stringify(a);
    function swap(id, tok) {
      if (!id) return;
      s = s.replace(new RegExp('"' + String(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"', 'g'), JSON.stringify(tok));
    }
    (p.sections || []).forEach(function (x) { swap(x.id, '@sec:' + x.name); });
    (p.fields || []).forEach(function (x) { swap(x.id, '@fld:' + x.name); });
    var r = JSON.parse(s);
    ['id', 'by', 'at', 'errN', 'autoOff'].forEach(function (k) { delete r[k]; });
    (r.paths || []).forEach(function (pt) { (pt.acts || []).forEach(function (x) {
      delete x.ptr;
      if (x.type === 'addproj') x.pid = '';
      if (x.type === 'followup') x.tpl = '';
    }); });
    snapshot('บันทึกกฎเป็นกฎของทีม');
    db.settings = db.settings || {};
    var rec = { id: uid('rl'), name: String(title || a.name || 'กฎ').slice(0, 120), by: db.currentUserId,
      at: new Date().toISOString(), from: p.name, rule: r };
    db.settings.ruleLibrary = lib.concat([rec]);
    commit();
    return rec;
  }

  /** ลบจากคลัง — ผู้ดูแลระบบเท่านั้น */
  function deleteLibraryRule(id) {
    if (!isAdmin()) return false;
    var lib = ruleLibrary(), n = lib.filter(function (x) { return x.id !== id; });
    if (n.length === lib.length) return false;
    snapshot('ลบกฎของทีม');
    db.settings.ruleLibrary = n;
    commit();
    return true;
  }

  /** แปลงกฎในคลังเป็นกฎของโปรเจกต์นี้ (ยังไม่บันทึก) → { rule, unmapped: [ชื่อที่จับคู่ไม่ได้] } */
  function libraryRuleFor(pid, id) {
    var p = project(pid), rec = ruleLibrary().filter(function (x) { return x.id === id; })[0];
    if (!p || !rec) return null;
    var unmapped = [];
    var s = JSON.stringify(rec.rule).replace(/"@(sec|fld):((?:[^"\\]|\\.)*)"/g, function (all, kind, nm) {
      var name = JSON.parse('"' + nm + '"'), low = name.toLowerCase();
      var list = kind === 'sec' ? (p.sections || []) : (p.fields || []);
      var hit = list.filter(function (x) { return String(x.name).toLowerCase() === low; })[0];
      if (hit) return JSON.stringify(hit.id);
      if (unmapped.indexOf(name) < 0) unmapped.push(name);
      return '""';
    });
    var r = JSON.parse(s);
    r.on = true; r.chain = !!r.chain;
    return { rule: r, unmapped: unmapped, name: rec.name };
  }

  /** '@me' = อัตโนมัติของงานของฉัน */
  function autoList(pid) {
    if (pid === '@me') return personalOf().auto;
    var p = project(pid);
    return p ? (p.automations = p.automations || []) : [];
  }
  function automations(pid) { return autoList(pid).slice(); }
  function automation(pid, id) { return autoList(pid).filter(function (a) { return a.id === id; })[0] || null; }

  /** แก้อัตโนมัติของโปรเจกต์ได้ไหม — คนที่แก้โครงสร้างโปรเจกต์นั้นได้ (งานของฉัน = ตัวเอง) */
  function canEditAutos(pid) {
    if (pid === '@me') return isActive();
    return canStructureProject(pid);
  }

  /** สร้างหรือแก้ (มี id อยู่แล้ว = แทนของเดิม) คืนตัวที่บันทึก หรือ null */
  function saveAutomation(pid, input) {
    if (!canEditAutos(pid) || !input) return null;
    var list = autoList(pid);
    var a = normalizeAuto(clone(input));
    a.name = String(a.name || '').trim().slice(0, 120);
    /* ธ.ค. 2026 — ตัวสร้างแบบ Asana: คำอธิบายของอัตโนมัติ (200 ตัว) และชื่อเส้นทาง (60 ตัว) ไม่บังคับ ว่าง = ไม่เก็บ */
    var desc = String(a.desc || '').trim().slice(0, 200);
    if (desc) a.desc = desc; else delete a.desc;
    a.paths = a.paths.slice(0, AUTO_MAX_PATHS).map(function (pt) {
      var o = { conds: pt.conds.slice(0, AUTO_MAX_CONDS), acts: pt.acts.slice(0, AUTO_MAX_ACTS) };
      var pn = String(pt.name || '').trim().slice(0, 60);
      if (pn) o.name = pn;
      return o;
    });
    if (a.els) a.els = a.els.slice(0, AUTO_MAX_ACTS);
    var old = a.id ? list.filter(function (x) { return x.id === a.id; })[0] : null;
    if (old) {
      snapshot('แก้อัตโนมัติ');
      a.by = old.by; a.at = old.at;
      list[list.indexOf(old)] = a;
    } else {
      if (list.length >= AUTO_MAX) return null;
      snapshot('สร้างอัตโนมัติ');
      a.id = uid('au');
      a.by = db.currentUserId;
      a.at = new Date().toISOString();
      list.push(a);
    }
    commit();
    return a;
  }

  function setAutomationOn(pid, id, on) {
    var a = automation(pid, id);
    if (!a || !canEditAutos(pid)) return false;
    snapshot(on ? 'เปิดอัตโนมัติ' : 'ปิดอัตโนมัติ');
    a.on = !!on;
    if (on) { delete a.errN; delete a.autoOff; } else if (a.autoOff) delete a.autoOff;
    commit();
    return true;
  }

  function duplicateAutomation(pid, id, title) {
    var a = automation(pid, id), list = autoList(pid);
    if (!a || !canEditAutos(pid) || list.length >= AUTO_MAX) return null;
    snapshot('ทำสำเนาอัตโนมัติ');
    var c = remapAuto(a, {});
    c.name = ((a.name || title) ? (a.name || title).slice(0, 100) + ' ' : '') + '(สำเนา)';
    c.on = false;                       // สำเนาเริ่มแบบปิด ไม่ให้ทำงานซ้อนกับตัวเดิมทันที
    c.by = db.currentUserId;
    c.at = new Date().toISOString();
    list.splice(list.indexOf(a) + 1, 0, c);
    commit();
    return c;
  }

  function deleteAutomation(pid, id) {
    var a = automation(pid, id), list = autoList(pid);
    if (!a || !canEditAutos(pid)) return false;
    snapshot('ลบอัตโนมัติ');
    list.splice(list.indexOf(a), 1);
    commit();
    return true;
  }

  /** อัตโนมัติแบบกดรันเองที่ใช้กับงานนี้ได้ [{ p, a }] */
  function manualAutomationsFor(taskId) {
    var out = [];
    projectsOfTask(taskId).forEach(function (x) {
      (x.project.automations || []).forEach(function (a) {
        if (a.on && a.trigger && a.trigger.type === 'manual') out.push({ p: x.project, a: a });
      });
    });
    return out;
  }

  /** รันอัตโนมัติแบบกดเองกับงานที่เลือก (สูงสุด 50) — ย้อนกลับได้ครั้งเดียว
   *  คนที่เห็นงานกดได้ทุกคน (รวมดูอย่างเดียว) การกระทำทำในนามอัตโนมัติที่คนแก้โปรเจกต์ตั้งไว้ */
  function runAutomation(pid, id, taskIds) {
    var a = automation(pid, id);
    if (!a || !a.on || !a.trigger || a.trigger.type !== 'manual' || !isActive()) return 0;
    var ids = (taskIds || []).filter(function (tid, i, arr) {
      return arr.indexOf(tid) === i && task(tid) && canSeeTask(tid) &&
        db.memberships.some(function (m) { return m.taskId === tid && m.projectId === pid; });
    }).slice(0, AUTO_MANUAL_MAX);
    if (!ids.length) return 0;
    batch('รันอัตโนมัติ “{a}”', { a: a.name || a.trigger.label || '' }, function () {
      ids.forEach(function (tid) { autoFire('manual', tid, { projectId: pid, only: a.id }); });
    });
    return ids.length;
  }

  /** ประวัติการรัน ใหม่สุดก่อน */
  function autoRuns(pid) {
    var list = pid === '@me' ? personalOf().autoRuns : ((project(pid) || {}).autoRuns || []);
    return list.slice().reverse();
  }

  /** อัตโนมัตินี้เกี่ยวกับเซกชันนี้ไหม = ทำงานเมื่อย้ายเข้าเซกชันนี้ หรือมีขั้นตอน "ย้ายไป" เซกชันนี้
   *  (ธ.ค. 2026 — เดิมนับแค่แบบแรก กฎ "งานทำเสร็จ → ย้ายไปเสร็จแล้ว" ที่เพิ่งเผยแพร่จาก ⚡ ของคอลัมน์
   *  จึงไม่ขึ้นในรายการของคอลัมน์นั้นและไม่นับบนไอคอน ดูเหมือนไม่ได้บันทึก) */
  function autoTouchesSection(a, secId) {
    if (!a || !secId) return false;
    if (a.trigger && a.trigger.type === 'moved' && a.trigger.sec === secId) return true;
    var moveHere = function (x) { return !!x && x.type === 'section' && x.sec === secId; };
    return (a.paths || []).some(function (pt) { return (pt.acts || []).some(moveHere); }) || (a.els || []).some(moveHere);
  }

  /** อัตโนมัติที่เปิดอยู่และเกี่ยวกับคอลัมน์นี้ (ไอคอนสายฟ้าบนหัวคอลัมน์) */
  function autoForSection(pid, secId) {
    return autoList(pid).filter(function (a) { return a.on && autoTouchesSection(a, secId); });
  }

  /** เซกชันปลายทางตั้งต้นของการกระทำ "ย้ายไปเซกชัน" ในตัวสร้าง (ธ.ค. 2026)
   * เดิมใส่เซกชันแรกให้เอง กฎ "ทำเสร็จ → ย้ายไปเซกชัน" ที่ไม่ได้สังเกตช่องนี้จึงย้ายงานไปเซกชันแรก (Backlog)
   * แทนคอลัมน์ที่ตั้งใจ — งานที่อยู่เซกชันแรกอยู่แล้วเลยดูเหมือนกฎไม่ทำงาน
   * ตอนนี้: เปิดตัวสร้างจาก ⚡ ของคอลัมน์ไหน = คอลัมน์นั้น (แบบ Asana "ทำเสร็จ → ย้ายมาคอลัมน์นี้")
   * นอกนั้นคืนค่าว่าง ตัวสร้างแสดง "— เลือกเซกชัน —" และไม่ให้เผยแพร่จนกว่าจะเลือก
   * ทริกเกอร์คือ "ย้ายเข้าคอลัมน์นั้น" เอง = ว่าง (ย้ายเข้าแล้วย้ายไปที่เดิมไม่มีความหมาย)
   * @param fromSec เซกชันที่เปิดตัวสร้างมา (⚡ บนหัวคอลัมน์) หรือ null */
  function autoDefaultSection(pid, fromSec, trigger) {
    if (!fromSec || !section(pid, fromSec)) return '';
    if (trigger && trigger.type === 'moved' && trigger.sec === fromSec) return '';
    return fromSec;
  }

  /* ======================================================================
   * 3b — ชนิดงานกำหนดเอง ฟอร์ม เทมเพลตงาน เทมเพลตโปรเจกต์ และรายงานสถานะ
   * ====================================================================== */

  /* ---------- ชนิดงานกำหนดเอง ----------
   * ของโปรเจกต์ (project.types) งานเก็บ ctype + cstatus ส่วน type ยังเป็นชนิดพื้นฐาน (task)
   * จึงอยู่ร่วมกับหมุดหมาย/ขออนุมัติได้ และโค้ดเดิมที่อ่าน t.type ยังถูกต้อง
   * สถานะที่ "นับว่าเสร็จ" ผูกกับการติ๊กเสร็จทั้งสองทาง (setStatusRaw / updateTask) */
  var TYPE_MAX = 20, STATUS_MAX = 12;

  function isBuiltinType(id) { return TASK_TYPES.some(function (x) { return x.id === id; }); }
  function typeDef(id) { return id ? (index().types[id] || null) : null; }
  /** { st, ty, p, k } ของสถานะ */
  function statusDef(sid) { return sid ? (index().statuses[sid] || null) : null; }
  function typeOf(t) { return t && t.ctype ? typeDef(t.ctype) : null; }
  function projectTypes(pid) { var p = project(pid); return (p && p.types) || []; }
  function visibleTypes() {
    var out = [];
    visibleProjects().forEach(function (p) { (p.types || []).forEach(function (ty) { out.push(ty); }); });
    return out;
  }

  /** ชนิดที่เลือกได้ [{ id, label, icon, custom, ty }] — pid '*' = ทุกโปรเจกต์ที่เห็น  null = ในตัวอย่างเดียว */
  function typeChoices(pid) {
    var out = TASK_TYPES.filter(builtinShown).map(function (x) { return { id: x.id, label: x.label, icon: x.icon, custom: false }; });
    if (!pid) return out;
    (pid === '*' ? visibleTypes() : projectTypes(pid)).forEach(function (ty) {
      out.push({ id: ty.id, label: ty.name, icon: ty.icon || '◇', custom: true, ty: ty });
    });
    return out;
  }

  /** ชนิดที่ตั้งให้งานนี้ได้ — ของในตัว + ชนิดของทุกโปรเจกต์ที่งานต้นทางอยู่ */
  function typeChoicesFor(taskId) {
    var t = task(taskId);
    if (!t) return [];
    var out = typeChoices(null), seen = {};
    (index().memByTask[rootOf(t).id] || []).forEach(function (m) {
      projectTypes(m.projectId).forEach(function (ty) {
        if (seen[ty.id]) return;
        seen[ty.id] = true;
        out.push({ id: ty.id, label: ty.name, icon: ty.icon || '◇', custom: true, ty: ty });
      });
    });
    var own = typeOf(t);
    if (own && !seen[own.id]) out.push({ id: own.id, label: own.name, icon: own.icon || '◇', custom: true, ty: own });
    return out;
  }

  /** ชื่อชนิดของงาน (ชนิดในตัวคืนคีย์คำแปล ให้หน้าจอแปลเอง) */
  function typeName(t) {
    var ty = typeOf(t);
    if (ty) return ty.name;
    var b = TASK_TYPES.filter(function (x) { return x.id === baseType(t); })[0];
    return b ? b.label : '';
  }

  /** ตัวเลือกสถานะสำหรับตัวกรอง [[id, ป้าย, สี]] */
  function statusChoices(pid) {
    var tys = pid === '*' ? visibleTypes() : projectTypes(pid), out = [];
    tys.forEach(function (ty) {
      ty.statuses.forEach(function (s) {
        out.push([s.id, (tys.length > 1 ? ty.name + ' · ' : '') + s.name, s.color]);
      });
    });
    return out;
  }

  function statusRank(t) {
    var sd = statusDef(t.cstatus);
    if (!sd) return null;
    return (sd.p.types || []).indexOf(sd.ty) * 100 + sd.k;
  }

  /** สถานะแรกที่นับว่าเสร็จ (done) หรือยังไม่เสร็จ */
  function firstStatus(ty, done) {
    var list = (ty && ty.statuses) || [];
    return list.filter(function (s) { return !!s.done === !!done; })[0] || (done ? null : list[0]) || null;
  }

  function normalizeType(ty) {
    ty.name = String(ty.name || '').trim().slice(0, 60) || 'ชนิดงาน';
    ty.icon = String(ty.icon || '').trim().slice(0, 4) || '◇';
    ty.base = 'task';
    var seen = {};
    ty.statuses = (Array.isArray(ty.statuses) ? ty.statuses : []).filter(function (s) {
      return s && String(s.name || '').trim();
    }).slice(0, STATUS_MAX).map(function (s, i) {
      var id = s.id && !seen[s.id] ? s.id : uid('cs');
      seen[id] = true;
      return { id: id, name: String(s.name).trim().slice(0, 40),
        color: s.color || OPTION_COLORS[i % OPTION_COLORS.length], done: !!s.done };
    });
    if (!ty.statuses.length) {
      ty.statuses = [
        { id: uid('cs'), name: L('ยังไม่เริ่ม'), color: '#9ca0a8', done: false },
        { id: uid('cs'), name: L('กำลังทำ'), color: '#14aaf5', done: false },
        { id: uid('cs'), name: L('เสร็จแล้ว'), color: '#37c5ab', done: true }
      ];
    }
    return ty;
  }

  function canEditTypes(pid) { return !!project(pid) && can('structure') && canInProject(pid, 'edit'); }

  /** สร้าง/แก้ชนิดงาน (มี id = แก้) งานที่สถานะถูกลบไปย้ายไปสถานะแรกที่เหมาะ */
  function saveTaskType(pid, input) {
    var p = project(pid);
    if (!p || !input || !canEditTypes(pid)) return null;
    p.types = p.types || [];
    var ty = normalizeType(clone(input));
    var old = ty.id ? p.types.filter(function (x) { return x.id === ty.id; })[0] : null;
    if (!old && p.types.length >= TYPE_MAX) return null;
    snapshot(old ? 'แก้ชนิดงาน' : 'สร้างชนิดงาน');
    if (old) {
      var keep = {};
      ty.statuses.forEach(function (s) { keep[s.id] = s; });
      db.tasks.forEach(function (t) {
        if (t.ctype !== ty.id || keep[t.cstatus]) return;
        var ns = firstStatus(ty, t.completed);
        t.cstatus = ns ? ns.id : null;
      });
      p.types[p.types.indexOf(old)] = ty;
    } else {
      ty.id = uid('ty');
      p.types.push(ty);
    }
    audit('project.type', p.name, ty.name);
    commit();
    return ty;
  }

  function deleteTaskType(pid, id) {
    var p = project(pid);
    if (!p || !canEditTypes(pid) || !(p.types || []).some(function (x) { return x.id === id; })) return false;
    snapshot('ลบชนิดงาน');
    db.tasks.forEach(function (t) { if (t.ctype === id) { t.ctype = null; t.cstatus = null; } });
    p.types = p.types.filter(function (x) { return x.id !== id; });
    if (p.defaultType === id) p.defaultType = '';
    commit();
    return true;
  }

  function setDefaultType(pid, id) {
    var p = project(pid);
    if (!p || !canEditTypes(pid)) return false;
    if (id && !isBuiltinType(id) && !projectTypes(pid).some(function (x) { return x.id === id; })) return false;
    snapshot('ตั้งชนิดงานเริ่มต้น');
    p.defaultType = id || '';
    commit();
    return true;
  }

  /** ชนิดเริ่มต้นของโปรเจกต์สำหรับงานใหม่ที่ไม่ได้ระบุชนิด ("+ เพิ่ม…" ทุกทาง ฟอร์ม เทมเพลต) */
  function applyDefaultType(attrs, pid) {
    if (!pid || attrs.parentId || attrs.type !== undefined || attrs.ctype) return attrs;
    var p = project(pid), dt = p && p.defaultType;
    if (!dt) return attrs;
    var a = {};
    Object.keys(attrs).forEach(function (k) { a[k] = attrs[k]; });
    if (isBuiltinType(dt)) {
      if (dt === 'approval' && !approvalsOn()) return attrs;     // ชนิดเริ่มต้นเคยตั้งเป็นขออนุมัติ แต่ซ่อนอยู่ = งานทั่วไป
      a.type = dt; return a;
    }
    var ty = (p.types || []).filter(function (x) { return x.id === dt; })[0];
    if (!ty) return attrs;
    a.type = ty.base === 'approval' && !approvalsOn() ? 'task' : (ty.base || 'task');
    a.ctype = ty.id;
    a.cstatus = (firstStatus(ty, !!a.completed) || {}).id || null;
    return a;
  }

  /** ตั้งชนิดงานโดยไม่ snapshot/commit (ใช้ใน batch) */
  function setTypeRaw(t, typeId) {
    if (!t || !typeId) return false;
    if (isBuiltinType(typeId)) {
      if (!t.ctype && t.type === typeId) return false;
      if (t.type !== typeId) { updateTask(t.id, { type: typeId }, { quiet: true }); return true; }
      t.ctype = null;
      t.cstatus = null;
      var bl = TASK_TYPES.filter(function (x) { return x.id === typeId; })[0];
      log(t.id, 'เปลี่ยนชนิดงานเป็น {p}', { p: bl ? bl.label : typeId });
      return true;
    }
    var ty = typeDef(typeId);
    if (!ty || t.ctype === typeId) return false;
    if (t.type !== ty.base) updateTask(t.id, { type: ty.base }, { quiet: true, keepCtype: true, noTypeLog: true });
    t.ctype = ty.id;
    var ns = firstStatus(ty, t.completed);
    t.cstatus = ns ? ns.id : null;
    log(t.id, 'เปลี่ยนชนิดงานเป็น {p}', { p: ty.name });
    return true;
  }

  function setTaskType(taskId, typeId) {
    var t = task(taskId);
    if (!t || !mayWriteTask(taskId)) return false;      // M2 รอบสอง — NEEDS edit-type (write:task)
    var ok = false;
    batch('เปลี่ยนชนิดงาน', null, function () { ok = setTypeRaw(t, typeId); });
    return ok;
  }

  /** ตั้งสถานะโดยไม่ snapshot/commit — ทางเดียวที่สถานะเปลี่ยน (แผงงาน รายการ ลากลงคอลัมน์ อัตโนมัติ)
   *  สถานะของชนิดอื่น = เปลี่ยนชนิดให้ด้วย  สถานะ "นับว่าเสร็จ" ติ๊กเสร็จให้ ไม่นับ = เปิดใหม่ */
  function setStatusRaw(t, sid) {
    var sd = statusDef(sid);
    if (!t || !sd) return false;
    if (t.ctype !== sd.ty.id) setTypeRaw(t, sd.ty.id);
    if (t.cstatus === sid) return false;
    var old = t.cstatus;
    t.cstatus = sid;
    log(t.id, 'ตั้งสถานะเป็น “{s}”', { s: sd.st.name });
    autoFire('cstatus', t.id, { type: sd.ty.id, v: sid, old: old || null });
    if (!!sd.st.done !== !!t.completed) updateTask(t.id, { completed: !!sd.st.done }, { quiet: true, keepStatus: true });
    return true;
  }

  function setTaskStatus(taskId, sid) {
    var t = task(taskId);
    if (!t || !statusDef(sid) || !mayWriteTask(taskId)) return false;   // M2 รอบสอง — NEEDS set-cstatus (write:task)
    var ok = false;
    batch('เปลี่ยนสถานะ', null, function () { ok = setStatusRaw(t, sid); });
    return ok;
  }

  /* ---------- รหัสใหม่ของโครงโปรเจกต์ (คัดลอกโปรเจกต์ / ใช้เทมเพลต) ---------- */

  /** แทนรหัสเก่าด้วยรหัสใหม่ทั้งก้อน (แบบเดียวกับ remapAuto) */
  function remapJson(obj, idMap) {
    var s = JSON.stringify(obj);
    Object.keys(idMap).forEach(function (k) {
      if (!k || k === idMap[k]) return;
      s = s.replace(new RegExp(escRe(k) + '(?![A-Za-z0-9_])', 'g'), idMap[k]);
    });
    return JSON.parse(s);
  }

  /** ชนิดงาน สถานะ ฟอร์ม และเทมเพลตงานได้รหัสใหม่ — เก็บคู่เก่า→ใหม่ไว้ใน idMap */
  function renewStructIds(p, idMap) {
    (p.types || []).forEach(function (ty) {
      var o = ty.id; ty.id = uid('ty'); idMap[o] = ty.id;
      (ty.statuses || []).forEach(function (s) { var os = s.id; s.id = uid('cs'); idMap[os] = s.id; });
    });
    (p.forms || []).forEach(function (f) {
      var o = f.id; f.id = uid('fm'); idMap[o] = f.id;
      f.n = 0; f.last = null; f.by = db.currentUserId; f.at = new Date().toISOString();
    });
    (p.taskTemplates || []).forEach(function (x) { var o = x.id; x.id = uid('tt'); idMap[o] = x.id; });
    /* 3c — วิดเจ็ตแดชบอร์ดและทรัพยากรสำคัญได้รหัสใหม่ (ส่วนที่ 2 เพิ่มหน้าเอกสาร) */
    if (p.dash) p.dash.forEach(function (w) { var o = w.id; w.id = uid('dw'); idMap[o] = w.id; });
    (p.resources || []).forEach(function (r) { r.id = uid('kr'); r.by = db.currentUserId; r.at = new Date().toISOString(); });
    if (renewHook) renewHook(p, idMap);
  }

  /** ฟอร์ม เทมเพลตงาน และชนิดเริ่มต้นชี้ไปคอลัมน์/ฟิลด์/ชนิดชุดใหม่ */
  function remapStruct(p, idMap) {
    p.forms = remapJson(p.forms || [], idMap);
    p.taskTemplates = remapJson(p.taskTemplates || [], idMap);
    if (p.defaultType && idMap[p.defaultType]) p.defaultType = idMap[p.defaultType];
    if (p.dash) p.dash = remapJson(p.dash, idMap).map(normalizeWidget);
    if (remapHook) remapHook(p, idMap);
  }

  /* ---------- ฟอร์ม ----------
   * คำถามเรียงเป็นแถวเดียว การแตกแขนงคือ cond = { q: คำถามตัวเลือกที่อยู่ก่อนหน้า, v: [ตัวเลือก] }
   * คำถามโผล่เมื่อคำถามต้นทางโผล่และคำตอบตรง ซ้อนได้ไม่เกิน 5 ชั้น
   * ส่งได้ทุกคนที่ล็อกอิน (หรือโหมดเครื่องเดียว) ฟอร์มสาธารณะสำหรับคนนอกรอเฟส 5 (ต้องมีเซิร์ฟเวอร์) */
  var FORM_MAX = 20, FORM_ITEMS_MAX = 60, FORM_DEPTH = 5, FORM_FILES_MAX = 5, FORM_FILE_BYTES = 2 * 1024 * 1024;
  var FORM_KINDS = [
    { id: 'heading', label: 'หัวข้อ / คำอธิบาย', icon: 'text' },
    { id: 'text',    label: 'ข้อความสั้น',      icon: 'text' },
    { id: 'long',    label: 'ข้อความยาว',      icon: 'note' },
    { id: 'select',  label: 'ตัวเลือกเดียว',    icon: 'chevronDown', opts: true },
    { id: 'multi',   label: 'หลายตัวเลือก',    icon: 'subtask', opts: true },
    { id: 'number',  label: 'ตัวเลข',          icon: 'hash' },
    { id: 'date',    label: 'วันที่',           icon: 'calendar' },
    { id: 'range',   label: 'ช่วงวันที่',        icon: 'calendar' },
    { id: 'person',  label: 'บุคคล',           icon: 'users' },
    { id: 'file',    label: 'ไฟล์แนบ',         icon: 'paperclip' }
  ];
  function formKind(id) { return FORM_KINDS.filter(function (x) { return x.id === id; })[0] || null; }

  function normalizeForm(f) {
    f.name = String(f.name || '').trim().slice(0, 120) || 'ฟอร์ม';
    f.desc = String(f.desc || '').slice(0, 4000);
    f.on = f.on !== false;
    var ids = {};
    f.items = (Array.isArray(f.items) ? f.items : []).filter(function (it) {
      if (!it || !formKind(it.kind)) return false;
      if (!it.id || ids[it.id]) it.id = uid('q');
      ids[it.id] = true;
      return true;
    }).slice(0, FORM_ITEMS_MAX);
    f.items.forEach(function (it) {
      it.label = String(it.label || '').slice(0, 300);
      it.help = String(it.help || '').slice(0, 1000);
      it.req = !!it.req && it.kind !== 'heading';
      var seen = {};
      it.opts = formKind(it.kind).opts ? (Array.isArray(it.opts) ? it.opts : []).map(function (s) {
        return String(s).trim().slice(0, 80);
      }).filter(function (s) { if (!s || seen[s]) return false; seen[s] = true; return true; }).slice(0, 50) : [];
      if (typeof it.map !== 'string' || it.kind === 'heading' || it.kind === 'file') it.map = '';
      it.cond = it.cond && it.cond.q ? { q: String(it.cond.q), v: [].concat(it.cond.v || []).map(String) } : null;
    });
    var pos = {};
    f.items.forEach(function (it, i) { pos[it.id] = i; });
    f.items.forEach(function (it, i) {
      if (!it.cond) return;
      var src = f.items[pos[it.cond.q]];
      if (!src || pos[it.cond.q] >= i || !formKind(src.kind).opts) it.cond = null;
      else it.cond.v = it.cond.v.filter(function (v) { return src.opts.indexOf(v) >= 0; });
    });
    f.items.forEach(function (it) { if (it.cond && formDepth(f, it) > FORM_DEPTH) it.cond = null; });
    ['sec', 'titleQ', 'assignee', 'confirm'].forEach(function (k) { f[k] = typeof f[k] === 'string' ? f[k] : ''; });
    f.confirm = f.confirm.slice(0, 1000);
    if (f.titleQ && !f.items.some(function (it) { return it.id === f.titleQ && (it.kind === 'text' || it.kind === 'long'); })) f.titleQ = '';
    f.copy = f.copy !== false;
    f.follow = f.follow !== false;
    f.again = f.again !== false;
    f.n = Math.max(0, parseInt(f.n, 10) || 0);
    if (!('last' in f)) f.last = null;
    if (!('by' in f)) f.by = null;
    if (!('at' in f)) f.at = null;
    return f;
  }

  /** ความลึกของการแตกแขนง (คำถามที่ไม่มีเงื่อนไข = 0) */
  function formDepth(f, it) {
    var d = 0, cur = it, guard = 0;
    while (cur && cur.cond && guard++ < 50) {
      d++;
      var q = cur.cond.q;
      cur = f.items.filter(function (x) { return x.id === q; })[0];
    }
    return d;
  }

  /** คำถามที่โผล่ตามคำตอบตอนนี้ { qid: true } */
  function formVisible(f, ans) {
    var vis = {};
    (f.items || []).forEach(function (it) {
      if (!it.cond) { vis[it.id] = true; return; }
      var a = ans ? ans[it.cond.q] : null;
      var pick = a === null || a === undefined || a === '' ? [] : [].concat(a);
      vis[it.id] = !!vis[it.cond.q] && (it.cond.v.length
        ? it.cond.v.some(function (v) { return pick.indexOf(v) >= 0; }) : pick.length > 0);
    });
    return vis;
  }

  function formById(id) {
    for (var i = 0; i < db.projects.length; i++) {
      var p = db.projects[i];
      var f = (p.forms || []).filter(function (x) { return x.id === id; })[0];
      if (f) return { p: p, f: f };
    }
    return null;
  }

  function canEditForms(pid) { return !!project(pid) && can('structure') && canInProject(pid, 'edit'); }

  /** ช่องในงานที่คำถามชนิดนี้ผูกได้ [[ค่า, ป้าย]] — ป้ายเป็นคีย์คำแปล (ชื่อฟิลด์ผ่านไปตามเดิม) */
  function formTargets(pid, kind) {
    var p = project(pid), out = [['', 'ไม่ผูกกับช่องไหน']];
    var fl = ((p && p.fields) || []);
    function add(types) {
      fl.forEach(function (f) { if (types.indexOf(f.type) >= 0) out.push(['field:' + f.id, f.name]); });
    }
    if (kind === 'text') { out.push(['name', 'ชื่องาน']); add(['text']); }
    else if (kind === 'long') { out.push(['notes', 'รายละเอียดงาน']); add(['text']); }
    else if (kind === 'select') add(['select']);
    else if (kind === 'multi') { out.push(['tags', 'แท็ก']); add(['multi']); }
    else if (kind === 'number') add(['number']);
    else if (kind === 'date') { out.push(['due', 'กำหนดส่ง'], ['start', 'วันเริ่ม']); add(['date']); }
    else if (kind === 'range') out.push(['dates', 'วันเริ่ม – กำหนดส่ง']);
    else if (kind === 'person') { out.push(['assignee', 'ผู้รับผิดชอบ'], ['followers', 'ผู้ติดตาม']); add(['person']); }
    else return [['', 'ไม่ผูกกับช่องไหน']];
    return out;
  }

  function saveForm(pid, input) {
    var p = project(pid);
    if (!p || !input || !canEditForms(pid)) return null;
    p.forms = p.forms || [];
    var f = normalizeForm(clone(input));
    var old = f.id ? p.forms.filter(function (x) { return x.id === f.id; })[0] : null;
    if (!old && p.forms.length >= FORM_MAX) return null;
    snapshot(old ? 'แก้ฟอร์ม' : 'สร้างฟอร์ม');
    if (old) {
      f.n = old.n; f.last = old.last; f.by = old.by; f.at = old.at;
      p.forms[p.forms.indexOf(old)] = f;
    } else {
      f.id = uid('fm'); f.n = 0; f.last = null; f.by = db.currentUserId; f.at = new Date().toISOString();
      p.forms.push(f);
    }
    audit('project.form', p.name, f.name);
    commit();
    return f;
  }

  function setFormOn(pid, id, on) {
    var x = formById(id);
    if (!x || x.p.id !== pid || !canEditForms(pid)) return false;
    snapshot(on ? 'เปิดรับฟอร์ม' : 'ปิดรับฟอร์ม');
    x.f.on = !!on;
    commit();
    return true;
  }

  function duplicateForm(pid, id) {
    var x = formById(id);
    if (!x || x.p.id !== pid || !canEditForms(pid) || x.p.forms.length >= FORM_MAX) return null;
    snapshot('ทำสำเนาฟอร์ม');
    var c = clone(x.f);
    c.id = uid('fm'); c.name = (c.name + ' ' + L('(สำเนา)')).slice(0, 120); c.on = false;
    c.n = 0; c.last = null; c.by = db.currentUserId; c.at = new Date().toISOString();
    x.p.forms.splice(x.p.forms.indexOf(x.f) + 1, 0, c);
    commit();
    return c;
  }

  function deleteForm(pid, id) {
    var x = formById(id);
    if (!x || x.p.id !== pid || !canEditForms(pid)) return false;
    snapshot('ลบฟอร์ม');
    x.p.forms = x.p.forms.filter(function (f) { return f.id !== id; });
    commit();
    return true;
  }

  /** คำตอบที่ใช้ได้ของคำถามหนึ่ง หรือ null (= ไม่ได้ตอบ) */
  function cleanAnswer(it, v) {
    if (v === undefined || v === null) return null;
    switch (it.kind) {
      case 'text': case 'long': {
        var s = String(v).replace(/\r\n/g, '\n').trim().slice(0, it.kind === 'text' ? 500 : 20000);
        return s || null;
      }
      case 'select': return it.opts.indexOf(String(v)) >= 0 ? String(v) : null;
      case 'multi': {
        var arr = [].concat(v).map(String).filter(function (x, i, a) { return it.opts.indexOf(x) >= 0 && a.indexOf(x) === i; });
        return arr.length ? arr : null;
      }
      case 'number': {
        if (v === '' || isNaN(Number(v))) return null;
        return Number(v);
      }
      case 'date': return /^\d{4}-\d\d-\d\d$/.test(String(v)) ? String(v) : null;
      case 'range': {
        var a = /^\d{4}-\d\d-\d\d$/.test(String((v || [])[0] || '')) ? v[0] : '';
        var b = /^\d{4}-\d\d-\d\d$/.test(String((v || [])[1] || '')) ? v[1] : '';
        if (!a && !b) return null;
        if (a && b && a > b) { var tmp = a; a = b; b = tmp; }
        return [a, b];
      }
      case 'person': { var u = user(v); return u && u.active !== false ? u.id : null; }
      case 'file': {
        var files = [].concat(v).filter(function (x) {
          return x && x.name && typeof x.url === 'string' && /^(data:|https?:)/.test(x.url) &&
            (!x.size || x.size <= FORM_FILE_BYTES);
        }).slice(0, FORM_FILES_MAX);
        return files.length ? files : null;
      }
    }
    return null;
  }

  function answerText(it, v) {
    if (it.kind === 'multi') return v.join(', ');
    if (it.kind === 'range') return (v[0] || '…') + ' – ' + (v[1] || '…');
    if (it.kind === 'person') { var u = user(v); return u ? u.name : ''; }
    if (it.kind === 'file') return v.map(function (x) { return x.name; }).join(', ');
    return String(v);
  }

  /** ค่าฟิลด์จากคำตอบ (ตัวเลือกต้องยังอยู่ในฟิลด์) หรือ null */
  function answerFieldValue(fd, v) {
    if (fd.type === 'select') return (fd.options || []).some(function (o) { return o.name === v; }) ? v : null;
    if (fd.type === 'multi') {
      var arr = [].concat(v).filter(function (x) { return (fd.options || []).some(function (o) { return o.name === x; }); });
      return arr.length ? arr : null;
    }
    if (fd.type === 'number') return typeof v === 'number' ? v : (isNaN(Number(v)) ? null : Number(v));
    if (fd.type === 'person') return user(v) ? v : null;
    if (fd.type === 'date') return /^\d{4}-\d\d-\d\d$/.test(String(v)) ? v : null;
    if (fd.type === 'text') return String(v).slice(0, 2000);
    return null;
  }

  /**
   * ส่งฟอร์ม — สร้างงานหนึ่งชิ้นในคอลัมน์ที่ตั้งไว้ ย้อนกลับได้ครั้งเดียว
   * @param ans { qid: คำตอบ }  text/long สตริง  select สตริง  multi อาร์เรย์  number  date 'YYYY-MM-DD'
   *            range [a, b]  person userId  file [{ name, url (data URI), size, mime }]
   * @returns { task } หรือ { err, params, q }
   */
  function submitForm(formId, ans) {
    var x = formById(formId);
    /* Sprint 1B — ไม่ผ่าน canCreateTask โดยตั้งใจ ฟอร์มมีไว้ให้คนที่แก้โปรเจกต์ไม่ได้ (รวมคนแสดงความเห็นได้)
     * ส่งเรื่องเข้ามาเป็นงาน คนแก้โปรเจกต์เป็นคนเปิดรับฟอร์มเอง ปิดฟอร์มได้ตลอด */
    if (!x || !isActive()) return { err: 'ไม่พบฟอร์มนี้' };
    var p = x.p, f = x.f;
    if (!f.on || p.archived) return { err: 'ฟอร์มนี้ปิดรับคำตอบแล้ว' };
    ans = ans || {};
    var vis = formVisible(f, ans), clean = {};
    for (var i = 0; i < f.items.length; i++) {
      var it = f.items[i];
      if (it.kind === 'heading' || !vis[it.id]) continue;
      var v = cleanAnswer(it, ans[it.id]);
      if (v === null) {
        if (it.req) return { err: 'กรอก “{q}” ก่อนส่ง', params: { q: it.label || '?' }, q: it.id };
        continue;
      }
      clean[it.id] = v;
    }
    var who = me();
    var attrs = { name: '', notes: '' }, fieldSets = [], tags = [], followers = [], files = [], lines = [];
    f.items.forEach(function (it) {
      if (!(it.id in clean)) return;
      var v = clean[it.id], m = it.map || '';
      if (m === 'name') { if (!attrs.name) attrs.name = String(v); }
      else if (m === 'notes') attrs.notes = (attrs.notes ? attrs.notes + '\n\n' : '') + String(v);
      else if (m === 'due') attrs.dueOn = v;
      else if (m === 'start') attrs.startOn = v;
      else if (m === 'dates') { attrs.startOn = v[0] || null; attrs.dueOn = v[1] || null; }
      else if (m === 'assignee') attrs.assigneeId = v;
      else if (m === 'followers') followers.push(v);
      else if (m === 'tags') tags = tags.concat(v);
      else if (m.indexOf('field:') === 0) fieldSets.push([m.slice(6), v]);
      if (it.kind === 'file') files = files.concat(v);
      if (f.copy && m !== 'name' && m !== 'notes') {
        lines.push('**' + String(it.label || '?').replace(/[*_`~\[\]]/g, '') + '**\n' + answerText(it, v));
      }
    });
    if (f.titleQ && typeof clean[f.titleQ] === 'string') attrs.name = clean[f.titleQ];
    attrs.name = String(attrs.name || '').replace(/\s+/g, ' ').trim().slice(0, 300) ||
      (f.name + ' — ' + (who ? who.name : ''));
    if (lines.length) attrs.notes = (attrs.notes ? attrs.notes + '\n\n' : '') + lines.join('\n\n');
    if (attrs.startOn && attrs.dueOn && attrs.startOn > attrs.dueOn) attrs.startOn = attrs.dueOn;
    if (!attrs.assigneeId && f.assignee) {
      var du = user(f.assignee);
      if (du && du.active !== false) attrs.assigneeId = du.id;
    }
    var sec = section(p.id, f.sec) ? f.sec : p.sections[0].id;
    var out = null;
    batch('ส่งฟอร์ม “{f}”', { f: f.name }, function () {
      var t = createTaskRaw(attrs, p.id, sec);
      function follow(u) { if (u && user(u) && t.followers.indexOf(u) < 0) t.followers.push(u); }
      follow(t.assigneeId);
      followers.forEach(follow);
      if (!f.follow && who && t.assigneeId !== who.id && followers.indexOf(who.id) < 0) {
        t.followers = t.followers.filter(function (u) { return u !== who.id; });
      }
      tags.forEach(function (tg) {
        var s = String(tg).trim().slice(0, 40);
        if (s && t.tags.indexOf(s) < 0) t.tags.push(s);
      });
      fieldSets.forEach(function (fs) {
        var fd = (p.fields || []).filter(function (y) { return y.id === fs[0]; })[0];
        if (!fd || fd.type === 'id') return;
        var fv = answerFieldValue(fd, fs[1]);
        if (fv !== null) setFieldRaw(t.id, fd.id, fv);
      });
      /* คนส่งฟอร์มมักแก้โปรเจกต์ไม่ได้ (ตั้งใจ) — ไฟล์ของงานที่เพิ่งสร้างจากฟอร์มจึงแนบผ่านทางภายใน */
      internalDepth++;
      try { files.forEach(function (a) { addAttachment(t.id, String(a.name).slice(0, 200), a.url, a); }); } finally { internalDepth--; }
      log(t.id, 'ส่งผ่านฟอร์ม “{f}”', { f: f.name });
      if (t.assigneeId) notifyOnly(t.id, [t.assigneeId], assignKey(isApproval(t)), 'assigned', { t: t.name });
      f.n = (f.n || 0) + 1;
      f.last = new Date().toISOString();
      autoFire('form', t.id, { projectId: p.id, form: f.id });
      out = t;
    });
    return { task: out };
  }

  /** ฟอร์มที่เปิดรับอยู่ในโปรเจกต์ที่เห็นได้ ใหม่สุดก่อน (วิดเจ็ตหน้าแรก) [{ p, f }] */
  function formsForHome() {
    var out = [];
    visibleProjects().forEach(function (p) {
      (p.forms || []).forEach(function (f) { if (f.on) out.push({ p: p, f: f }); });
    });
    return out.sort(function (a, b) {
      var x = a.f.last || a.f.at || '', y = b.f.last || b.f.at || '';
      return x < y ? 1 : x > y ? -1 : 0;
    });
  }

  /* ---------- เทมเพลตงาน (รายโปรเจกต์ + ของทั้งองค์กร) ----------
   * { id, name, by, at, t: { name, notes, type, ctype, prio, assignee: { mode: none|creator|user, user },
   *   followers, tags, fields: { fieldId: ค่า }, due / start: { n, unit: days|workdays } นับจากวันที่สร้างงาน,
   *   subs: [{ k, name, notes, assignee, due, deps: [k] }] } } */
  function relSpec(x) {
    if (!x || x.n === null || x.n === undefined || x.n === '') return null;
    return { n: Math.max(0, Math.min(3650, parseInt(x.n, 10) || 0)), unit: x.unit === 'workdays' ? 'workdays' : 'days' };
  }

  function normTT(t) {
    t = t || {};
    var ks = {};
    var subs = (Array.isArray(t.subs) ? t.subs : []).filter(function (s) { return s && String(s.name || '').trim(); })
      .slice(0, 50).map(function (s, i) {
        var k = s.k && !ks[s.k] ? String(s.k) : 'k' + i + '_' + Math.random().toString(36).slice(2, 5);
        ks[k] = true;
        return { k: k, name: String(s.name).trim().slice(0, 300), notes: String(s.notes || '').slice(0, 5000),
          assignee: s.assignee || null, due: relSpec(s.due), deps: [] , _deps: s.deps };
      });
    subs.forEach(function (s) {
      s.deps = [].concat(s._deps || []).filter(function (k) { return ks[k] && k !== s.k; });
      delete s._deps;
    });
    var am = t.assignee && t.assignee.mode;
    return {
      name: String(t.name || '').slice(0, 300), notes: String(t.notes || '').slice(0, 20000),
      type: isBuiltinType(t.type) ? t.type : 'task', ctype: t.ctype || null,
      prio: PRIORITIES.some(function (x) { return x.id === t.prio; }) ? t.prio : 'none',
      assignee: { mode: am === 'creator' || am === 'user' ? am : 'none', user: am === 'user' ? (t.assignee.user || null) : null },
      followers: Array.isArray(t.followers) ? t.followers.slice(0, 50) : [],
      tags: Array.isArray(t.tags) ? t.tags.map(String).slice(0, 30) : [],
      fields: isObj(t.fields) ? t.fields : {},
      due: relSpec(t.due), start: relSpec(t.start), subs: subs
    };
  }

  /** แบบเดิม { payload: { name, notes, type, priority, assigneeId, tags, subtaskNames } } → แบบใหม่ */
  function upgradeTaskTemplate(x) {
    if (!x || !x.id) return null;
    if (x.t) { x.t = normTT(x.t); x.name = String(x.name || x.t.name || 'เทมเพลต'); return x; }
    var pl = x.payload || {};
    return { id: x.id, name: String(x.name || pl.name || 'เทมเพลต'), by: x.by || null, at: x.at || null,
      t: normTT({ name: pl.name, notes: pl.notes, type: pl.type, prio: pl.priority,
        assignee: pl.assigneeId ? { mode: 'user', user: pl.assigneeId } : { mode: 'none' },
        tags: pl.tags, subs: (pl.subtaskNames || []).map(function (n, i) { return { k: 'k' + i, name: n }; }) }) };
  }

  /** เทมเพลตที่ใช้ในโปรเจกต์นี้ได้ [{ tpl, scope: pid | '*' }] — ของโปรเจกต์ก่อน */
  function taskTemplatesFor(pid) {
    var p = pid ? project(pid) : null, out = [];
    ((p && p.taskTemplates) || []).forEach(function (x) { out.push({ tpl: x, scope: p.id }); });
    (db.taskTemplates || []).forEach(function (x) { out.push({ tpl: x, scope: '*' }); });
    return out;
  }

  function findTaskTemplate(id) {
    var g = (db.taskTemplates || []).filter(function (x) { return x.id === id; })[0];
    if (g) return { tpl: g, list: db.taskTemplates, scope: '*' };
    for (var i = 0; i < db.projects.length; i++) {
      var p = db.projects[i];
      var h = (p.taskTemplates || []).filter(function (x) { return x.id === id; })[0];
      if (h) return { tpl: h, list: p.taskTemplates, scope: p.id };
    }
    return null;
  }

  /** ถอดแบบงานเป็นเทมเพลต วันนับจากวันนี้ ฟิลด์เฉพาะของโปรเจกต์ที่งานอยู่ */
  function captureTaskTemplate(taskId) {
    var t = task(taskId);
    if (!t) return null;
    var td = today();
    var rel = function (d) { return d ? { n: Math.max(0, daysBetween(td, d)), unit: 'days' } : null; };
    var fids = {};
    projectsOfTask(rootOf(t).id).forEach(function (x) {
      (x.project.fields || []).forEach(function (f) { if (f.type !== 'id') fids[f.id] = true; });
    });
    var fields = {};
    Object.keys(index().fvByTask[t.id] || {}).forEach(function (fid) {
      if (fids[fid]) fields[fid] = clone(index().fvByTask[t.id][fid].value);
    });
    var subs = subtasks(t.id), kOf = {};
    subs.forEach(function (s, i) { kOf[s.id] = 'k' + i; });
    return normTT({
      name: t.name, notes: t.notes, type: t.type, ctype: t.ctype, prio: t.priority,
      assignee: t.assigneeId ? { mode: 'user', user: t.assigneeId } : { mode: 'none' },
      followers: (t.followers || []).filter(function (u) { return u !== db.currentUserId && u !== t.assigneeId; }),
      tags: (t.tags || []).slice(), fields: fields,
      due: rel(t.dueOn), start: t.type === 'milestone' ? null : rel(t.startOn),
      subs: subs.map(function (s) {
        return { k: kOf[s.id], name: s.name, notes: s.notes, assignee: s.assigneeId, due: rel(s.dueOn),
          deps: (s.dependsOn || []).map(function (d) { return kOf[d.id]; }).filter(Boolean) };
      })
    });
  }

  /** บันทึกงานเป็นเทมเพลต  scope = รหัสโปรเจกต์ (เฉพาะโปรเจกต์นั้น) หรือ '*' (ทุกโปรเจกต์) */
  function saveTaskTemplate(taskId, name, scope) {
    var t = task(taskId);
    var tt = captureTaskTemplate(taskId);
    if (!t || !tt) return null;
    var p = scope && scope !== '*' ? project(scope) : null;
    /* M2 รอบสอง — NEEDS save-template (structure) · เทมเพลตของโปรเจกต์ต้องแก้โปรเจกต์นั้นได้
     * และต้องเห็นงานต้นแบบ (เดิมถอดงานในโปรเจกต์ปิดเป็นเทมเพลตทั้งองค์กรได้ ชื่อ/รายละเอียดหลุดออกมา) */
    if (!gate(can('structure') && canSeeTask(taskId) && (!p || canEditProject(p.id)), 'structure')) return null;
    var list = p ? (p.taskTemplates = p.taskTemplates || []) : (db.taskTemplates = db.taskTemplates || []);
    snapshot('บันทึกเทมเพลตงาน');
    var x = { id: uid('tt'), name: String(name || t.name).trim().slice(0, 120) || t.name, by: db.currentUserId,
              at: new Date().toISOString(), t: tt };
    list.push(x);
    commit();
    return x;
  }

  function updateTaskTemplate(id, input) {
    var x = findTaskTemplate(id);
    if (!x || !input) return null;
    if (!gate(can('structure') && (x.scope === '*' || canEditProject(x.scope)), 'structure')) return null;   // M2 รอบสอง — tte-save
    snapshot('แก้เทมเพลตงาน');
    x.tpl.name = String(input.name || x.tpl.name).trim().slice(0, 120) || x.tpl.name;
    x.tpl.t = normTT(input.t || x.tpl.t);
    commit();
    return x.tpl;
  }

  function deleteTaskTemplate(id) {
    var x = findTaskTemplate(id);
    if (!x) return false;
    if (!gate(can('structure') && (x.scope === '*' || canEditProject(x.scope)), 'structure')) return false;  // M2 รอบสอง — delete-template
    snapshot('ลบเทมเพลตงาน');
    x.list.splice(x.list.indexOf(x.tpl), 1);
    commit();
    return true;
  }

  /** สร้างงานจากเทมเพลตในคอลัมน์ที่ระบุ — วันนับจากวันนี้ (วันทำงานตามโปรเจกต์) ย้อนกลับได้ครั้งเดียว */
  function applyTaskTemplate(id, pid, secId) {
    var x = findTaskTemplate(id), p = project(pid);
    if (!x || !p) return null;
    if (!canCreateTask(pid)) return denied('create');   // Sprint 1B
    var tt = normTT(x.tpl.t), td = today();
    var day = function (r) { return r ? shiftDate(td, r.n, r.unit, p.workDays) : null; };
    var out = null;
    batch('สร้างงานจากเทมเพลต “{t}”', { t: x.tpl.name }, function () {
      var who = tt.assignee.mode === 'creator' ? db.currentUserId
        : tt.assignee.mode === 'user' && user(tt.assignee.user) && user(tt.assignee.user).active !== false ? tt.assignee.user : null;
      var attrs = { name: tt.name || x.tpl.name, notes: tt.notes, priority: tt.prio, tags: tt.tags.slice(),
        assigneeId: who, dueOn: day(tt.due), startOn: tt.type === 'milestone' ? null : day(tt.start) };
      if (attrs.startOn && attrs.dueOn && attrs.startOn > attrs.dueOn) attrs.startOn = attrs.dueOn;
      var ty = tt.ctype ? typeDef(tt.ctype) : null;
      if (ty) { attrs.type = ty.base; attrs.ctype = ty.id; attrs.cstatus = (firstStatus(ty, false) || {}).id || null; }
      else attrs.type = tt.type;
      var t = createTaskRaw(attrs, pid, section(pid, secId) ? secId : p.sections[0].id);
      [who].concat(tt.followers).forEach(function (u) { if (u && user(u) && t.followers.indexOf(u) < 0) t.followers.push(u); });
      Object.keys(tt.fields).forEach(function (fid) {
        var fd = (p.fields || []).filter(function (f) { return f.id === fid; })[0];
        if (fd && fd.type !== 'id') setFieldRaw(t.id, fid, clone(tt.fields[fid]));
      });
      var kMap = {};
      tt.subs.forEach(function (s) {
        var sa = s.assignee && user(s.assignee) ? s.assignee : null;
        var c = createTaskRaw({ name: s.name, notes: s.notes, assigneeId: sa, dueOn: day(s.due), parentId: t.id }, null, null);
        if (sa && c.followers.indexOf(sa) < 0) c.followers.push(sa);
        kMap[s.k] = c;
      });
      tt.subs.forEach(function (s) {
        s.deps.forEach(function (k) {
          var a = kMap[s.k], b = kMap[k];
          if (a && b && a !== b && !dependsOnDeep(b.id, a.id)) a.dependsOn.push({ id: b.id, type: 'FS' });
        });
      });
      log(t.id, 'สร้างจากเทมเพลต “{t}”', { t: x.tpl.name });
      if (who) notifyOnly(t.id, [who], assignKey(isApproval(t)), 'assigned', { t: t.name });
      out = t;
    });
    return out;
  }

  /* ---------- เทมเพลตโปรเจกต์ ----------
   * data = { description, workDays, defaultView, views, depShift, sections: [{ id, name }],
   *          fields (ฟิลด์จากคลังเก็บแค่ { id, lib: true }), automations, forms, types, defaultType,
   *          taskTemplates, roles: [{ k, name, user }], anchor,
   *          tasks: [{ k, name, notes, type, ctype, cstatus, prio, sec, role, s, d, st, dt, tags, fields, deps, subs }] }
   * วันเก็บเป็นระยะห่างจากวันเริ่มโปรเจกต์ (s, d) — skipWeekends = นับเฉพาะ จ.–ศ.
   * ผู้รับผิดชอบเก็บเป็นบทบาท (r0, r1 …) ตอนใช้เลือกคนให้แต่ละบทบาท
   * สิทธิ์ editors = แก้/ลบ/แชร์ได้  org = ทุกคนใช้ได้  users = ใช้ได้เฉพาะคนที่ระบุ */
  function workdaysBetween(a, b) {
    if (!a || !b || a === b) return 0;
    var step = b > a ? 1 : -1, d = a, n = 0, guard = 0;
    while (d !== b && guard++ < 4000) {
      d = addDays(d, step);
      if (isWorkday(d, 'mon-fri')) n += step;
    }
    return n;
  }

  function ptCanEdit(x) {
    if (!x || x.builtin || !isActive()) return false;
    return isAdmin() || (x.editors || []).indexOf(db.currentUserId) >= 0;
  }
  function ptCanUse(x) {
    if (!x || !isActive()) return false;
    if (x.builtin) return true;
    return ptCanEdit(x) || !!x.org || (x.users || []).indexOf(db.currentUserId) >= 0;
  }

  /* --- เทมเพลตตั้งต้นภาษาไทย (สร้างใหม่ทุกครั้งที่เรียก ชื่อจึงแปลตามภาษาที่เลือก) --- */
  function btBuild(o) {
    var id = o.id, data = {
      description: o.desc, workDays: 'mon-fri', defaultView: o.view || 'list', views: null, depShift: null,
      sections: o.secs.map(function (n, i) { return { id: 'bs_' + id + '_' + i, name: n }; }),
      fields: (o.fields || []).map(function (f, i) {
        return normalizeFieldDef({ id: 'bf_' + id + '_' + i, name: f[0], type: f[1],
          options: f[2] || [], format: f[3] || null, desc: f[4] || '' });
      }),
      roles: (o.roles || []).map(function (n, i) { return { k: 'r' + i, name: n, user: null, text: true }; }),
      types: (o.types || []).map(function (ty, i) {
        return { id: 'bty_' + id + '_' + i, name: ty[0], icon: ty[1], base: 'task',
          statuses: ty[2].map(function (s, j) { return { id: 'bcs_' + id + '_' + i + '_' + j, name: s[0], color: s[1], done: !!s[2] }; }) };
      }),
      defaultType: o.defType != null ? 'bty_' + id + '_' + o.defType : '',
      forms: (o.forms || []).map(function (fm, i) {
        return normalizeForm({ id: 'bfm_' + id + '_' + i, name: fm.name, desc: fm.desc || '', on: true,
          sec: 'bs_' + id + '_0', assignee: fm.role != null ? 'role:r' + fm.role : '', copy: true, follow: true,
          confirm: fm.confirm || '', again: true, titleQ: '',
          items: fm.items.map(function (q, j) {
            return { id: 'bq' + j, kind: q[0], label: q[1], req: !!q[2], opts: q[3] || [],
              map: q[4] ? String(q[4]).replace('#', 'bf_' + id + '_') : '',
              cond: q[5] ? { q: 'bq' + q[5][0], v: q[5][1] } : null, help: q[6] || '' };
          }) });
      }),
      automations: (o.autos || []).map(function (a, i) {
        return normalizeAuto({ id: 'bau_' + id + '_' + i, name: '', on: true, chain: false, by: null, at: null,
          trigger: a.trigger, paths: [{ conds: [], acts: a.acts }], els: null });
      }),
      taskTemplates: [], anchor: null, tasks: []
    };
    var n = 0;
    function mk(x) {
      var k = 'k' + (n++);
      var out = { k: k, name: x[0], notes: '', type: x[5] || 'task', ctype: null, cstatus: null, prio: x[6] || 'none',
        sec: 'bs_' + id + '_' + x[1], role: x[2] == null ? null : 'r' + x[2], s: x[3], d: x[4],
        st: null, dt: null, tags: [], fields: {}, deps: [], subs: (x[7] || []).map(function (s) { return mk([s, x[1], x[2], null, x[4]]); }) };
      return out;
    }
    data.tasks = (o.tasks || []).map(mk);
    (o.deps || []).forEach(function (d) {
      var a = data.tasks[d[0]], b = data.tasks[d[1]];
      if (a && b) a.deps.push({ k: b.k, type: 'FS' });
    });
    return { id: 'bt_' + id, builtin: true, name: o.name, desc: o.desc, icon: o.icon, color: o.color,
             skipWeekends: true, org: true, editors: [], users: [], data: data };
  }

  function builtinTemplates() {
    var list = [
      { id: 'launch', icon: '🚀', color: '#796eff', name: L('แผนเปิดตัวสินค้าใหม่'),
        desc: L('เตรียมสินค้า การตลาด และช่องทางขาย ไล่ไปจนถึงวันเปิดตัว'),
        secs: [L('เตรียมงาน'), L('การตลาด'), L('ช่องทางขาย'), L('วันเปิดตัว')],
        fields: [[L('ช่องทาง'), 'select', [L('ออนไลน์'), L('หน้าร้าน'), L('โซเชียล')]],
                 [L('งบประมาณ'), 'number', [], { kind: 'currency', currency: 'THB', unit: '', decimals: 0 }]],
        roles: [L('ผู้จัดการผลิตภัณฑ์'), L('ทีมการตลาด'), L('ทีมขาย')],
        tasks: [
          [L('สรุปกลุ่มเป้าหมายและจุดขาย'), 0, 0, 0, 2, null, 'high'],
          [L('ยืนยันราคาและโปรโมชันเปิดตัว'), 0, 0, 2, 5, null, 'high'],
          [L('ทำอาร์ตเวิร์กและภาพสินค้า'), 1, 1, 3, 10, null, null, [L('ถ่ายภาพสินค้า'), L('ออกแบบโพสต์เปิดตัว')]],
          [L('วางแผนคอนเทนต์ก่อนเปิดตัว'), 1, 1, 5, 12],
          [L('เตรียมหน้าร้านออนไลน์'), 2, 2, 6, 14],
          [L('อบรมทีมขาย'), 2, 2, 10, 15],
          [L('วันเปิดตัว'), 3, 0, null, 20, 'milestone', 'urgent']
        ], deps: [[6, 4], [6, 5], [4, 2]] },
      /* Sprint 3 — เทมเพลตประชุม: วาระ → งานที่ต้องตามต่อ → ยกยอดไปครั้งหน้า → เสร็จแล้ว
       * งานที่ยังค้างย้ายไป "ยกยอดไปครั้งหน้า" ด้วยการย้ายเซกชัน แล้วคัดลอกโปรเจกต์/สร้างรอบใหม่จากเทมเพลตต่อได้ */
      { id: 'meeting', icon: '🗓️', color: '#14aaf5', name: L('ประชุมประจำสัปดาห์'),
        desc: L('วาระ มติ และงานที่ต้องตามต่อ — เขียนงานแบบ “ส่งสไลด์ @ชื่อ ศุกร์” ได้เลย'),
        secs: [L('วาระ'), L('งานที่ต้องตามต่อ'), L('ยกยอดไปครั้งหน้า'), L('เสร็จแล้ว')], view: 'board',
        fields: [],
        roles: [L('ประธาน'), L('เลขา')],
        tasks: [
          [L('ทบทวนงานค้างจากครั้งที่แล้ว'), 0, null, 0, 0],
          [L('อัปเดตความคืบหน้าแต่ละฝ่าย'), 0, null, 0, 0],
          [L('สรุปมติและมอบหมายงาน'), 0, null, 0, 0]
        ] },
      { id: 'design', icon: '🎨', color: '#e362e3', name: L('คำขอฝ่ายออกแบบ'),
        desc: L('รับคำของานออกแบบจากทุกฝ่ายผ่านฟอร์มเดียว แล้วติดตามจนส่งมอบ'),
        secs: [L('คำขอใหม่'), L('กำลังออกแบบ'), L('รอตรวจ'), L('ส่งมอบแล้ว')], view: 'board',
        fields: [[L('ประเภทงาน'), 'select', [L('โพสต์โซเชียล'), L('แบนเนอร์'), L('บรรจุภัณฑ์'), L('อื่น ๆ')]],
                 [L('ขนาด / สเปก'), 'text']],
        roles: [L('หัวหน้าทีมออกแบบ')],
        forms: [{ name: L('ขอรับงานออกแบบ'), desc: L('กรอกให้ครบ ทีมออกแบบจะติดต่อกลับภายใน 1 วันทำงาน'), role: 0,
          confirm: L('ได้รับคำขอแล้ว ทีมออกแบบจะติดต่อกลับ'),
          items: [['text', L('ชื่องาน'), true, null, 'name'],
                  ['select', L('ประเภทงาน'), true, [L('โพสต์โซเชียล'), L('แบนเนอร์'), L('บรรจุภัณฑ์'), L('อื่น ๆ')], 'field:#0'],
                  ['text', L('ขนาด / สเปก'), false, null, 'field:#1', [1, [L('แบนเนอร์'), L('บรรจุภัณฑ์')]]],
                  ['long', L('รายละเอียดและข้อความที่ต้องใส่'), true, null, 'notes'],
                  ['date', L('ต้องการใช้งานวันที่'), true, null, 'due'],
                  ['file', L('ไฟล์อ้างอิง'), false]] }],
        tasks: [[L('ตัวอย่าง: แบนเนอร์โปรโมชันเดือนหน้า'), 0, null, null, 5]] },
      { id: 'content', icon: '📅', color: '#14aaf5', name: L('ปฏิทินคอนเทนต์'),
        desc: L('วางแผนและผลิตคอนเทนต์รายเดือนทุกช่องทาง'),
        secs: [L('ไอเดีย'), L('เขียนบท'), L('ผลิต'), L('ลงแล้ว')], view: 'calendar',
        fields: [[L('ช่องทาง'), 'select', ['Facebook', 'Instagram', 'TikTok', 'YouTube']],
                 [L('รูปแบบ'), 'select', [L('วิดีโอสั้น'), L('ภาพนิ่ง'), L('บทความ')]]],
        roles: [L('ผู้วางแผนคอนเทนต์'), L('ครีเอทีฟ')],
        types: [[L('คอนเทนต์'), '📝', [[L('ไอเดีย'), '#9ca0a8'], [L('กำลังผลิต'), '#14aaf5'], [L('รอตรวจ'), '#f5a623'], [L('เผยแพร่แล้ว'), '#37c5ab', true]]]],
        defType: 0,
        tasks: [
          [L('วางธีมคอนเทนต์ประจำเดือน'), 0, 0, 0, 1],
          [L('คอนเทนต์สัปดาห์ที่ 1'), 1, 1, 1, 4],
          [L('คอนเทนต์สัปดาห์ที่ 2'), 1, 1, 5, 9],
          [L('คอนเทนต์สัปดาห์ที่ 3'), 1, 1, 10, 14],
          [L('คอนเทนต์สัปดาห์ที่ 4'), 1, 1, 15, 19],
          [L('สรุปผลประจำเดือน'), 0, 0, 20, 21]
        ] },
      { id: 'event', icon: '🎪', color: '#fd612c', name: L('แผนงานอีเวนต์'),
        desc: L('วางแผน ประสานงาน วันงาน และสรุปผลหลังงาน'),
        secs: [L('วางแผน'), L('ประสานงาน'), L('วันงาน'), L('หลังงาน')], view: 'gantt',
        fields: [[L('งบประมาณ'), 'number', [], { kind: 'currency', currency: 'THB', unit: '', decimals: 0 }]],
        roles: [L('ผู้จัดงาน'), L('ฝ่ายประสานงาน')],
        tasks: [
          [L('กำหนดวัตถุประสงค์และงบประมาณ'), 0, 0, 0, 2, null, 'high'],
          [L('จองสถานที่'), 0, 1, 2, 5],
          [L('เชิญแขกและผู้ร่วมงาน'), 1, 1, 5, 12],
          [L('เตรียมป้ายและของที่ระลึก'), 1, 1, 6, 14],
          [L('ซ้อมใหญ่'), 2, 0, 17, 17],
          [L('วันงาน'), 2, 0, null, 18, 'milestone', 'urgent'],
          [L('สรุปผลและค่าใช้จ่าย'), 3, 0, 19, 22]
        ], deps: [[2, 1], [4, 3], [5, 4], [6, 5]] },
      { id: 'it', icon: '🛠️', color: '#37c5ab', name: L('รับเรื่อง IT'),
        desc: L('รับแจ้งปัญหาไอทีผ่านฟอร์ม ติดตามด้วยสถานะ'),
        secs: [L('เรื่องใหม่'), L('กำลังดำเนินการ'), L('รอผู้แจ้ง'), L('ปิดแล้ว')], view: 'board',
        fields: [[L('หมวด'), 'select', [L('ฮาร์ดแวร์'), L('ซอฟต์แวร์'), L('บัญชีผู้ใช้'), L('เครือข่าย')]],
                 [L('ความเร่งด่วน'), 'select', [L('ด่วน'), L('ปกติ'), L('ไม่ด่วน')]],
                 [L('เลขครุภัณฑ์'), 'text']],
        roles: [L('เจ้าหน้าที่ IT')],
        types: [[L('คำขอ IT'), '🎫', [[L('ใหม่'), '#9ca0a8'], [L('กำลังดำเนินการ'), '#14aaf5'], [L('รอผู้แจ้ง'), '#f5a623'], [L('แก้ไขแล้ว'), '#37c5ab', true]]]],
        defType: 0,
        forms: [{ name: L('แจ้งปัญหา IT'), desc: L('บอกอาการให้ละเอียด แนบภาพหน้าจอได้'), role: 0,
          confirm: L('ได้รับเรื่องแล้ว เจ้าหน้าที่ IT จะติดต่อกลับ'),
          items: [['text', L('เรื่องที่แจ้ง'), true, null, 'name'],
                  ['select', L('หมวด'), true, [L('ฮาร์ดแวร์'), L('ซอฟต์แวร์'), L('บัญชีผู้ใช้'), L('เครือข่าย')], 'field:#0'],
                  ['text', L('เลขครุภัณฑ์'), false, null, 'field:#2', [1, [L('ฮาร์ดแวร์')]]],
                  ['select', L('ความเร่งด่วน'), true, [L('ด่วน'), L('ปกติ'), L('ไม่ด่วน')], 'field:#1'],
                  ['long', L('อาการที่พบ'), true, null, 'notes'],
                  ['file', L('ภาพหน้าจอ'), false]] }],
        tasks: [] },
      { id: 'onboard', icon: '👋', color: '#f5a623', name: L('Onboarding พนักงานใหม่'),
        desc: L('เตรียมความพร้อมก่อนวันเริ่มงาน จนถึงประเมินผลทดลองงาน'),
        secs: [L('ก่อนวันเริ่มงาน'), L('สัปดาห์แรก'), L('เดือนแรก'), L('ครบทดลองงาน')],
        roles: [L('หัวหน้างาน'), L('ฝ่ายบุคคล'), L('ฝ่าย IT'), L('พนักงานใหม่')],
        tasks: [
          [L('เตรียมสัญญาและเอกสารพนักงาน'), 0, 1, 0, 2],
          [L('เตรียมคอมพิวเตอร์และบัญชีผู้ใช้'), 0, 2, 0, 3],
          [L('แนะนำทีมและพาชมสำนักงาน'), 1, 0, 5, 5],
          [L('อบรมระบบงานภายใน'), 1, 1, 5, 7, null, null, [L('นโยบายบริษัท'), L('ระบบลางานและสวัสดิการ')]],
          [L('ตั้งเป้าหมาย 30 วันแรก'), 1, 3, 6, 9],
          [L('ทบทวนงานเดือนแรก'), 2, 0, null, 25],
          [L('ประเมินผลทดลองงาน'), 3, 0, null, 64, 'approval', 'high']
        ], deps: [[2, 1], [6, 5]] },
      /* Sprint 4 — เทมเพลตพัฒนาสินค้าใหม่ (เครื่องสำอาง) ของศรีจันทร์: 8 ขั้นตอน มีจุดอนุมัติ 4 จุด (Gate 1–4) และงานตั้งต้นพร้อมระยะเวลา/ลำดับก่อนหลัง
       * ตัวเลขวันนับจากวันเริ่มโปรเจกต์ (ค่าประมาณ ปรับได้ตอนใช้เทมเพลต) */
      { id: 'npd', icon: '🧴', color: '#e8384f', name: L('พัฒนาสินค้าใหม่ (เครื่องสำอาง)'),
        desc: L('ตั้งแต่ไอเดียถึงวันเปิดตัว: พัฒนาสูตร ทดสอบ จดแจ้ง อย. บรรจุภัณฑ์ และผลิตล็อตแรก พร้อมจุดอนุมัติ 4 จุด'),
        secs: [L('ไอเดียและคอนเซ็ปต์'), L('พัฒนาสูตร'), L('ทดสอบความคงตัว (Stability)'), L('SPF และความปลอดภัย'), L('บรรจุภัณฑ์และอาร์ตเวิร์ก'), L('จดแจ้ง อย.'), L('ผลิตล็อตแรก'), L('วันเปิดตัว')],
        fields: [['SKU', 'text', [], null, L('รหัสสินค้า (Stock Keeping Unit) ใช้อ้างอิงสินค้าตัวนี้ในคลังและยอดขาย')],
                 [L('ต้นทุนต่อชิ้น (บาท)'), 'number', [], { kind: 'currency', currency: 'THB', unit: '', decimals: 2 }, L('ต้นทุนผลิตโดยประมาณต่อหนึ่งชิ้น ไม่รวมค่าการตลาดและค่าขนส่ง')],
                 [L('สถานะ อย.'), 'select', [L('ยังไม่ยื่น'), L('ยื่นแล้ว'), L('อนุมัติแล้ว (ได้รับเลขจดแจ้ง)')], null, L('ความคืบหน้าการจดแจ้งเครื่องสำอางกับ อย.')],
                 [L('วันเริ่มจริง'), 'date', [], null, L('วันที่เริ่มทำงานจริง ใช้เทียบกับแผน')], [L('วันเสร็จจริง'), 'date', [], null, L('วันที่ทำงานเสร็จจริง ใช้เทียบกับแผน')]],
        roles: [L('R&D'), L('QA'), L('Regulatory'), L('Packaging'), L('ทีมการตลาด')],
        tasks: [
          [L('สรุปคอนเซ็ปต์และกลุ่มเป้าหมาย'), 0, 4, 0, 7],
          [L('อนุมัติคอนเซ็ปต์ (Gate 1)'), 0, 4, null, 10, 'approval', 'high'],
          [L('ร่างสูตรต้นแบบ'), 1, 0, 10, 30],
          [L('ปรับสูตรรอบที่ 2'), 1, 0, 30, 45],
          [L('อนุมัติสูตร (Gate 2)'), 1, 0, null, 47, 'approval', 'high'],
          [L('ทดสอบ Stability 3 เดือน'), 2, 1, 47, 140, null, null, [L('Stability อุณหภูมิห้อง'), L('Stability เร่ง 40°C')]],
          [L('ทดสอบ SPF และความปลอดภัย'), 3, 1, 47, 90, null, 'high'],
          [L('ออกแบบบรรจุภัณฑ์และอาร์ตเวิร์ก'), 4, 3, 47, 80],
          [L('ตรวจข้อความบนฉลากกับฝ่ายกฎหมาย'), 4, 2, 80, 90],
          [L('อนุมัติอาร์ตเวิร์ก (Gate 3)'), 4, 4, null, 92, 'approval', 'high'],
          [L('ยื่นจดแจ้ง อย.'), 5, 2, 90, 120, null, 'urgent'],
          [L('ผลิตล็อตแรก'), 6, 0, 120, 150],
          [L('ตรวจคุณภาพล็อตแรก (QC)'), 6, 1, 150, 155, null, 'high'],
          [L('อนุมัติปล่อยสินค้า (Gate 4)'), 6, 1, null, 157, 'approval', 'urgent'],
          [L('วันเปิดตัวสินค้า'), 7, 4, null, 180, 'milestone', 'urgent']
        ], deps: [[1, 0], [2, 1], [3, 2], [4, 3], [5, 4], [6, 4], [7, 4], [8, 7], [9, 8], [10, 6], [10, 9], [11, 10], [12, 11], [13, 12], [14, 13]] }

    ];
    return list.map(btBuild);
  }

  function projectTemplates() {
    return builtinTemplates().concat((db.projectTemplates || []).filter(ptCanUse));
  }
  function projectTemplate(id) {
    if (String(id || '').indexOf('bt_') === 0) return builtinTemplates().filter(function (x) { return x.id === id; })[0] || null;
    return (db.projectTemplates || []).filter(function (x) { return x.id === id; })[0] || null;
  }

  /** ถอดแบบโครงโปรเจกต์ (และงานถ้า withTasks) เป็น data ของเทมเพลต */
  function captureProject(pid, withTasks, skipWE) {
    var p = project(pid);
    var data = {
      description: p.description || '', workDays: p.workDays, defaultView: p.defaultView,
      views: p.views ? p.views.slice() : null, depShift: p.depShift ? clone(p.depShift) : null,
      sections: p.sections.map(function (s) { return { id: s.id, name: s.name }; }),
      fields: (p.fields || []).map(function (f) {
        if (f.lib) return { id: f.id, lib: true, name: f.name, type: f.type };
        var c = clone(f);
        if (c.type === 'id') c.next = 1;
        return c;
      }),
      types: clone(p.types || []), defaultType: p.defaultType || '',
      forms: (p.forms || []).map(function (f) { var c = clone(f); c.n = 0; c.last = null; return c; }),
      automations: (p.automations || []).map(function (a) {
        var c = clone(a);
        (c.paths || []).forEach(function (pt) { (pt.acts || []).forEach(function (x) { delete x.ptr; }); });
        return c;
      }),
      taskTemplates: clone(p.taskTemplates || []), roles: [], anchor: null, tasks: [],
      resources: clone(p.resources || []), brief: p.brief || '', dash: p.dash ? clone(p.dash) : null, msShow: p.msShow || 'open'
    };
    if (captureHook) captureHook.capture(p, data);
    var roleOf = {};
    function role(u) {
      if (!u || !user(u)) return null;
      if (!roleOf[u]) {
        roleOf[u] = 'r' + data.roles.length;
        /* text = ชื่อบทบาทจริงของโปรเจกต์ (ไม่ใช่ชื่อคน) ตอนใช้จึงใส่เป็นบทบาทในโปรเจกต์ใหม่ */
        var rt = p.roles && p.roles[u];
        data.roles.push({ k: roleOf[u], name: rt || user(u).name, user: u, text: !!rt });
      }
      return roleOf[u];
    }
    data.forms.forEach(function (f) { if (f.assignee) { var r = role(f.assignee); f.assignee = r ? 'role:' + r : ''; } });
    if (withTasks) {
      var all = [], anchor = null;
      var walk = function (t) { all.push(t); subtasks(t.id).forEach(walk); };
      tasksInProject(pid).forEach(function (x) { walk(x.task); });
      all.forEach(function (t) {
        [t.startOn, t.dueOn].forEach(function (d) { if (d && (!anchor || d < anchor)) anchor = d; });
      });
      anchor = anchor || today();
      data.anchor = anchor;
      data.wd = !!skipWE;            // ระยะห่างที่เก็บนับแบบไหน — ตัวเลือก "ข้ามเสาร์-อาทิตย์" ตอนใช้เปลี่ยนได้
      var kOf = {};
      all.forEach(function (t, i) { kOf[t.id] = 'k' + i; });
      var fids = {};
      (p.fields || []).forEach(function (f) { if (f.type !== 'id') fids[f.id] = true; });
      var off = function (d) { return !d ? null : skipWE ? workdaysBetween(anchor, d) : daysBetween(anchor, d); };
      var snap = function (t, m) {
        var fv = {}, have = index().fvByTask[t.id] || {};
        Object.keys(have).forEach(function (fid) { if (fids[fid]) fv[fid] = clone(have[fid].value); });
        var cst = statusDef(t.cstatus);
        return { k: kOf[t.id], name: t.name, notes: t.notes || '', type: t.type, ctype: t.ctype || null,
          cstatus: cst && !cst.st.done ? t.cstatus : null, prio: t.priority, sec: m ? m.sectionId : null,
          role: role(t.assigneeId), s: off(t.startOn), d: off(t.dueOn), st: t.startTime, dt: t.dueTime,
          tags: (t.tags || []).slice(), fields: fv,
          deps: (t.dependsOn || []).filter(function (d) { return kOf[d.id]; }).map(function (d) { return { k: kOf[d.id], type: d.type || 'FS' }; }),
          subs: subtasks(t.id).map(function (s) { return snap(s, null); }) };
      };
      data.tasks = tasksInProject(pid).map(function (x) { return snap(x.task, x.membership); });
    }
    return data;
  }

  function canSaveTemplate(pid) { return !!project(pid) && can('structure') && canInProject(pid, 'edit'); }

  /** o = { name, desc, withTasks, skipWeekends, org } */
  function saveProjectTemplate(pid, o) {
    var p = project(pid);
    if (!p || !canSaveTemplate(pid)) return null;
    o = o || {};
    snapshot('บันทึกเป็นเทมเพลตโปรเจกต์');
    var x = {
      id: uid('pt'), name: String(o.name || p.name).trim().slice(0, 120) || p.name,
      desc: String(o.desc || '').slice(0, 1000), icon: p.icon, color: p.color,
      by: db.currentUserId, at: new Date().toISOString(),
      editors: [db.currentUserId], users: [], org: o.org !== false, skipWeekends: !!o.skipWeekends,
      data: captureProject(pid, !!o.withTasks, !!o.skipWeekends)
    };
    db.projectTemplates = db.projectTemplates || [];
    db.projectTemplates.push(x);
    audit('template.save', x.name, 'จากโปรเจกต์ {p}', { p: p.name });
    commit();
    return x;
  }

  /** แก้ชื่อ คำอธิบาย การแชร์ — patch = { name, desc, org, skipWeekends } */
  function updateProjectTemplate(id, patch) {
    var x = projectTemplate(id);
    if (!x || !ptCanEdit(x) || !patch) return false;
    snapshot('แก้เทมเพลตโปรเจกต์');
    if ('name' in patch) x.name = String(patch.name || '').trim().slice(0, 120) || x.name;
    if ('desc' in patch) x.desc = String(patch.desc || '').slice(0, 1000);
    if ('org' in patch) x.org = !!patch.org;
    if ('skipWeekends' in patch) {
      if (x.data && x.data.anchor && !('wd' in x.data)) x.data.wd = !!x.skipWeekends;    // เทมเพลตเก่า: จำวิธีนับเดิมไว้ก่อนเปลี่ยน
      x.skipWeekends = !!patch.skipWeekends;
    }
    commit();
    return true;
  }

  /** สิทธิ์ของคนหนึ่งในเทมเพลต — 'edit' แก้ได้  'use' ใช้ได้  null เอาออก (ผู้แก้ต้องเหลืออย่างน้อยหนึ่งคน) */
  function setTemplateAccess(id, userId, level) {
    var x = projectTemplate(id);
    if (!x || !ptCanEdit(x) || !user(userId)) return false;
    var ed = (x.editors || []).filter(function (u) { return u !== userId; });
    var us = (x.users || []).filter(function (u) { return u !== userId; });
    if (level === 'edit') ed.push(userId);
    else if (level === 'use') us.push(userId);
    if (!ed.length) return false;
    snapshot('แชร์เทมเพลตโปรเจกต์');
    x.editors = ed;
    x.users = us;
    commit();
    return true;
  }

  function deleteProjectTemplate(id) {
    var x = projectTemplate(id);
    if (!x || !ptCanEdit(x)) return false;
    snapshot('ลบเทมเพลตโปรเจกต์');
    db.projectTemplates = db.projectTemplates.filter(function (y) { return y.id !== id; });
    audit('template.delete', x.name);
    commit();
    return true;
  }

  /**
   * สร้างโปรเจกต์จากเทมเพลต — o = { name, start: 'YYYY-MM-DD', roles: { r0: userId }, skipWeekends, icon, color }
   * งานจากเทมเพลตไม่ปลุกอัตโนมัติ "งานถูกเพิ่ม" (แบบเดียวกับ Asana) ฟิลด์จากคลังใช้ตัวเดิม ฟิลด์อื่นได้รหัสใหม่
   */
  function useProjectTemplate(id, o) {
    var tpl = projectTemplate(id);
    if (!tpl || !ptCanUse(tpl) || !can('structure')) return null;
    if (!canCreateProject()) { denied('create-project'); return null; }     // adm-share E
    o = o || {};
    var d = clone(tpl.data || {});
    var start = /^\d{4}-\d\d-\d\d$/.test(o.start || '') ? o.start : today();
    var skip = 'skipWeekends' in o ? !!o.skipWeekends : !!tpl.skipWeekends;
    var roles = o.roles || {};
    var who = function (k) { var u = user(roles[k]); return u && u.active !== false ? u.id : null; };
    /* ระยะห่างในเทมเพลตนับแบบที่เลือกตอนบันทึก (d.wd) — เลือกอีกแบบตอนใช้ต้องแปลงก่อน
     * เดิมเอา "20 วันทำงาน" มานับเป็น 20 วันปฏิทิน (หรือกลับกัน) วันจึงเพี้ยนไปเป็นสัปดาห์ */
    var anchor = isDay(d.anchor) ? d.anchor : null, wd = 'wd' in d ? !!d.wd : !!tpl.skipWeekends;
    var day = function (n) {
      if (n === null || n === undefined) return null;
      if (!anchor || skip === wd) return skip ? shiftDate(start, n, 'workdays', 'mon-fri') : addDays(start, n);
      if (skip) return nextWorkday(addDays(start, n), 'mon-fri');
      return addDays(start, daysBetween(anchor, shiftDate(anchor, n, 'workdays', 'mon-fri')));
    };
    /* ฟิลด์วันที่เก็บเป็นวันจริงของโปรเจกต์ต้นแบบ — เลื่อนตามวันเริ่มเหมือนกำหนดส่ง */
    var fday = function (v) { return anchor && isDay(v) ? day(wd ? workdaysBetween(anchor, v) : daysBetween(anchor, v)) : v; };
    var out = null;
    batch('สร้างโปรเจกต์จากเทมเพลต “{t}”', { t: tpl.name }, function () {
      var secs = (d.sections && d.sections.length ? d.sections : [{ id: '_s', name: 'ค้างอยู่' }]);
      var p = createProjectRaw({ name: String(o.name || tpl.name).trim().slice(0, 120) || tpl.name,
        color: o.color || tpl.color, icon: o.icon || tpl.icon, description: d.description || tpl.desc || '',
        defaultView: d.defaultView, sections: secs.map(function (s) { return s.name; }),
        startOn: start });     // Sprint 1C — วันเริ่มที่เลือกตอนใช้เทมเพลตเห็นได้ในตั้งค่าโปรเจกต์ภายหลัง
      var idMap = {};
      secs.forEach(function (s, i) { idMap[s.id] = p.sections[i].id; });
      (d.fields || []).forEach(function (f) {
        if (f.lib) {
          var lf = libField(f.id);
          if (!lf) return;
          var lc = clone(lf);
          lc.lib = true;
          p.fields.push(normalizeFieldDef(lc));
          idMap[f.id] = f.id;
          return;
        }
        var nf = clone(f), old = nf.id;
        nf.id = uid('f');
        delete nf.lib;
        normalizeFieldDef(nf);
        if (nf.type === 'id') nf.next = 1;
        p.fields.push(nf);
        idMap[old] = nf.id;
      });
      p.workDays = d.workDays || 'all';
      p.views = d.views || null;
      if (d.depShift) p.depShift = clone(d.depShift);
      p.types = (d.types || []).map(function (ty) { return normalizeType(clone(ty)); });
      p.forms = (d.forms || []).map(function (f) { return normalizeForm(clone(f)); });
      p.taskTemplates = (d.taskTemplates || []).map(upgradeTaskTemplate).filter(Boolean);
      p.defaultType = d.defaultType || '';
      p.resources = clone(d.resources || []); p.brief = d.brief || ''; p.dash = d.dash ? clone(d.dash) : null; p.msShow = d.msShow || 'open';
      if (captureHook) captureHook.use(p, d);
      renewStructIds(p, idMap);
      p.forms.forEach(function (f) {
        if (String(f.assignee || '').indexOf('role:') === 0) f.assignee = who(f.assignee.slice(5)) || '';
      });
      remapStruct(p, idMap);
      p.automations = (d.automations || []).map(function (a) {
        var c = remapAuto(normalizeAuto(a), idMap);
        c.by = db.currentUserId;
        c.at = new Date().toISOString();
        return c;
      });
      (d.roles || []).forEach(function (r) { var u = who(r.k); if (u && r.text && !p.roles[u]) p.roles[u] = String(r.name).slice(0, 80); });
      dropIndex();
      var kMap = {}, pending = [], pos = {};
      var make = function (x, parentId) {
        var ty = x.ctype && idMap[x.ctype] ? typeDef(idMap[x.ctype]) : null;
        var a = x.role ? who(x.role) : null;
        var t = blankTask({ name: String(x.name || '').slice(0, 500) || 'งานใหม่', notes: x.notes || '',
          type: ty ? ty.base : (isBuiltinType(x.type) ? x.type : 'task'), priority: x.prio || 'none',
          assigneeId: a, startOn: x.type === 'milestone' ? null : day(x.s), dueOn: day(x.d),
          startTime: x.st || null, dueTime: x.dt || null, tags: (x.tags || []).slice(),
          parentId: parentId, createdBy: db.currentUserId, followers: a ? [a] : [] });
        if (!ty && !parentId && p.defaultType && !x.type) { /* ไม่มีชนิดในเทมเพลต ใช้ของเดิม */ }
        if (ty) {
          var cs = x.cstatus && idMap[x.cstatus];
          t.ctype = ty.id;
          t.cstatus = ty.statuses.some(function (s) { return s.id === cs; }) ? cs : ((firstStatus(ty, false) || {}).id || null);
        }
        if (t.followers.indexOf(db.currentUserId) < 0) t.followers.push(db.currentUserId);
        if (t.startOn && t.dueOn && t.startOn > t.dueOn) t.startOn = t.dueOn;
        db.tasks.push(t);
        kMap[x.k] = t.id;
        if (!parentId) {
          var sid = idMap[x.sec] || p.sections[0].id;
          pos[sid] = (pos[sid] || 0) + 1;
          db.memberships.push({ id: uid('m'), taskId: t.id, projectId: p.id, sectionId: sid, position: pos[sid] });
        }
        Object.keys(x.fields || {}).forEach(function (fid) {
          var nf = idMap[fid];
          var nfd = nf && p.fields.filter(function (f) { return f.id === nf && f.type !== 'id'; })[0];
          if (!nfd) return;
          db.fieldValues.push({ taskId: t.id, fieldId: nf, value: nfd.type === 'date' ? fday(x.fields[fid]) : clone(x.fields[fid]) });
        });
        log(t.id, 'สร้างจากเทมเพลต “{t}”', { t: tpl.name });
        pending.push([t, x.deps || []]);
        (x.subs || []).forEach(function (s) { make(s, t.id); });
      };
      (d.tasks || []).forEach(function (x) { make(x, null); });
      pending.forEach(function (pr) {
        pr[1].forEach(function (dp) {
          var b = kMap[dp.k];
          if (b && b !== pr[0].id && !pr[0].dependsOn.some(function (y) { return y.id === b; })) {
            pr[0].dependsOn.push({ id: b, type: dp.type || 'FS' });
          }
        });
      });
      /* Pre-pilot A — เทมเพลตประชุม: สร้างหน้า "บันทึกประชุม {วัน}" ให้เลย สร้างงานจากบรรทัดได้ทันที */
      if (d.sections && d.sections[0] && String(d.sections[0].id).indexOf('bs_meeting_') === 0) meetingPageRaw(p, start);
      audit('project.create', p.name, 'จากเทมเพลต {t}', { t: tpl.name });
      out = p;
    });
    return out;
  }

  /* ---------- ตัวสร้างแผน NPD (app/npd.js) ----------
   * db.settings.npd (ช่องไม่บังคับ SCHEMA คงเดิม) = { launch, comps: [comp], types: [{ id, n, d, est }], people: { PIC: userId },
   *   brands: [ชื่อ], starter: [{ n, d, p, a }] (งานตั้งต้นของ component ใหม่), by, at }
   * comp = { id, n, req, on, typed, gate, s: [งาน], f: [งาน] | ไม่มี }   s = แบบกระชับ · f = แบบละเอียด (ไม่มี = ใช้ s ทั้งสองแบบ)
   * งาน  = { id, n, d (วัน), p (PIC), a: [รหัสงานที่ต้องเสร็จก่อน], g (ต้องเสร็จก่อนงานนี้), off, pt (วันตามประเภทแพ็กเกจ), est }
   * รูปแบบงานจริงของบริษัทอยู่ในข้อมูลทีมเท่านั้น — ห้ามใส่ค่าตั้งต้นในโค้ด (repo เป็นสาธารณะ) */
  var NPD_ID = /^[A-Za-z0-9][\w.-]{0,59}$/;
  function npdClean(raw) {
    var err = function (m) { return { ok: false, err: m }; };
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.comps) || !raw.comps.length) return err('ไฟล์นี้ไม่ใช่รูปแบบงาน NPD');
    if (raw.comps.length > 60) return err('มี component มากเกินไป');
    var str = function (v, n) { return String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n); };
    var days = function (v) { v = Math.round(+v); return v >= 1 ? Math.min(999, v) : 1; };
    var bad = '', comps = [], cids = Object.create(null);
    var list = function (rows) {
      return (Array.isArray(rows) ? rows : []).slice(0, 200).map(function (t) {
        var o = { id: String((t && t.id) || ''), n: str(t && t.n, 200) || 'งานใหม่', d: days(t && t.d), p: str(t && t.p, 40),
          a: (t && Array.isArray(t.a) ? t.a : []).map(String).filter(function (x, i, l) { return NPD_ID.test(x) && l.indexOf(x) === i; }) };
        if (!NPD_ID.test(o.id)) bad = bad || o.n;
        if (t && NPD_ID.test(String(t.g || ''))) o.g = String(t.g);
        ['off', 'pt', 'est'].forEach(function (k) { if (t && t[k]) o[k] = 1; });
        return o;
      });
    };
    raw.comps.forEach(function (c) {
      var o = { id: String((c && c.id) || ''), n: str(c && c.n, 120) || 'Component', gate: String((c && c.gate) || ''), s: list(c && c.s) };
      if (!NPD_ID.test(o.id) || cids[o.id]) bad = bad || o.n;
      cids[o.id] = true;
      ['req', 'on', 'typed'].forEach(function (k) { if (c && c[k]) o[k] = 1; });
      if (c && Array.isArray(c.f)) o.f = list(c.f);
      comps.push(o);
    });
    if (bad) return err('รหัสงานไม่ถูกต้องหรือซ้ำ');
    var launch = String(raw.launch || ''), all = Object.create(null);
    /* แต่ละแบบ (กระชับ/ละเอียด) รหัสงานห้ามซ้ำ และต้องมีงานวันเปิดตัวใน component ที่มีทุกโปรเจกต์ */
    var okAll = ['s', 'f'].every(function (m) {
      var seen = Object.create(null), found = false, uniq = true;
      comps.forEach(function (c) {
        ((m === 'f' && c.f) || c.s).forEach(function (t) {
          if (seen[t.id]) uniq = false;
          seen[t.id] = all[t.id] = true;
          if (t.id === launch && c.req) { found = true; delete t.off; delete t.pt; }
        });
      });
      if (!uniq) bad = 'รหัสงานไม่ถูกต้องหรือซ้ำ';
      else if (!found) bad = 'ไม่พบงานวันเปิดตัวสินค้าในรูปแบบนี้';
      return uniq && found;
    });
    if (!okAll) return err(bad);
    comps.forEach(function (c) {
      if (!all[c.gate]) c.gate = launch;
      [c.s, c.f || []].forEach(function (l) {
        l.forEach(function (t) {
          t.a = t.a.filter(function (x) { return all[x] && x !== t.id; });
          if (t.g && (!all[t.g] || t.g === t.id)) delete t.g;
        });
      });
    });
    var tn = Object.create(null);
    var types = (Array.isArray(raw.types) ? raw.types : []).slice(0, 60).map(function (t, i) {
      var id = String((t && t.id) || '');
      var o = { id: NPD_ID.test(id) && !tn[id] ? id : 'ty' + i + Math.random().toString(36).slice(2, 7), n: str(t && t.n, 60), d: days(t && t.d) };
      tn[o.id] = true;
      if (t && t.est) o.est = 1;
      return o;
    }).filter(function (t) { return t.n; });
    if (!types.length) types = [{ id: 'ty0', n: 'ทั่วไป', d: 30, est: 1 }];
    return { ok: true, fmt: {
      launch: launch, comps: comps, types: types,
      brands: (Array.isArray(raw.brands) ? raw.brands : []).map(function (x) { return str(x, 60); }).filter(Boolean).slice(0, 40),
      starter: (Array.isArray(raw.starter) ? raw.starter : []).slice(0, 20).map(function (x) { return { n: str(x && x.n, 200) || 'งานใหม่', d: days(x && x.d), p: str(x && x.p, 40), a: (x && Array.isArray(x.a) ? x.a : []).map(String).filter(function (y) { return all[y] && y !== launch; }) }; })
    } };
  }
  function npdFormat() {
    var f = db && db.settings && db.settings.npd;
    return f && typeof f === 'object' && Array.isArray(f.comps) && f.comps.length ? f : null;
  }
  /** บันทึกรูปแบบงาน (ผู้ดูแลระบบ) — ไม่แตะการจับคู่ PIC เดิม · คืน { ok, err } */
  function saveNpdFormat(raw) {
    if (!adminOnly()) return { ok: false, err: '' };
    var r = npdClean(raw);
    if (!r.ok) return r;
    snapshot('บันทึกรูปแบบงาน NPD');
    db.settings = db.settings || {};
    var old = npdFormat();
    r.fmt.people = old && old.people ? old.people : {};
    r.fmt.by = db.currentUserId;
    r.fmt.at = new Date().toISOString();
    db.settings.npd = r.fmt;
    audit('settings.npd', null, String(r.fmt.comps.length));
    commit();
    return { ok: true };
  }
  /** จับคู่ PIC → คน (ผู้ดูแลระบบ) */
  function saveNpdPeople(map) {
    var f = npdFormat();
    if (!f || !adminOnly()) return false;
    var out = {};
    Object.keys(map || {}).forEach(function (k) {
      var u = map[k] && user(map[k]), key = String(k).slice(0, 40);
      if (u && u.active !== false && key && key !== '__proto__') out[key] = u.id;
    });
    if (deq(out, f.people || {})) return true;
    snapshot('บันทึกผู้รับผิดชอบตาม PIC');
    f.people = out;
    audit('settings.npdPeople', null, String(Object.keys(out).length));
    commit();
    return true;
  }

  /**
   * สร้างโปรเจกต์จากแผนที่คำนวณวันไว้แล้ว (ตัวสร้างแผน NPD)
   * o = { name, icon, description, start, due, visibility, workDays,
   *       sections: [{ name, tasks: [{ k, name, notes, start, due, ms, who, pre: [k] }] }] }
   * ทั้งหมดเป็นจุดย้อนกลับเดียว · คนที่ได้รับมอบหมายได้แจ้งเตือนคนละหนึ่งรายการ ไม่ใช่งานละรายการ
   */
  function createPlannedProject(o) {
    if (!canCreateProject()) { denied('create-project'); return null; }
    var DAY = /^\d{4}-\d\d-\d\d$/;
    var day = function (x) { return DAY.test(x || '') ? x : null; };
    var secs = ((o && o.sections) || []).filter(function (s) { return s && (s.tasks || []).length; });
    var name = String((o && o.name) || '').trim().slice(0, 120);
    if (!name || !secs.length) return null;
    var out = null;
    batch('สร้างโปรเจกต์ “{p}” จากแผน NPD', { p: name }, function () {
      var p = createProjectRaw({ name: name, icon: o.icon || '🧴', description: String(o.description || ''),
        sections: secs.map(function (s) { return String(s.name || '').trim().slice(0, 120) || 'ค้างอยู่'; }),
        startOn: day(o.start), dueOn: day(o.due) });
      if (o.workDays === 'mon-fri') p.workDays = 'mon-fri';
      if (o.visibility === 'private') {
        p.visibility = 'private';
        setMemberRaw(p.id, db.currentUserId, 'admin');
      }
      var ids = Object.create(null), made = [], given = Object.create(null);
      secs.forEach(function (s, si) {
        s.tasks.forEach(function (x, i) {
          var u = x.who ? user(x.who) : null, due = day(x.due), st = day(x.start);
          var who = u && u.active !== false ? u.id : null;
          var t = blankTask({ name: String(x.name || '').trim().slice(0, 500) || 'งานใหม่', notes: String(x.notes || ''),
            type: x.ms ? 'milestone' : 'task', assigneeId: who, startOn: x.ms || !due || !st || st >= due ? null : st, dueOn: due,
            createdBy: db.currentUserId, followers: who && who !== db.currentUserId ? [who, db.currentUserId] : [db.currentUserId] });
          db.tasks.push(t);
          db.memberships.push({ id: uid('m'), taskId: t.id, projectId: p.id, sectionId: p.sections[si].id, position: i + 1 });
          ids[x.k] = t.id;
          made.push([t, x.pre || []]);
          if (who) given[who] = (given[who] || 0) + 1;
        });
      });
      made.forEach(function (m) {
        m[1].forEach(function (k) {
          if (ids[k] && ids[k] !== m[0].id) m[0].dependsOn.push({ id: ids[k], type: 'FS' });
        });
      });
      /* โปรเจกต์ปิด: คนที่ได้รับมอบหมายต้องเปิดโปรเจกต์ได้ (ไม่เกินเพดานของบทบาท) */
      if (p.visibility === 'private') Object.keys(given).forEach(function (u) {
        if (u !== db.currentUserId) setMemberRaw(p.id, u, accessCap(u) === 'view' ? 'view' : 'edit');
      });
      dropIndex();
      made.forEach(function (m) { log(m[0].id, 'สร้างจากแผน NPD', null, m[0].followers); });
      Object.keys(given).forEach(function (u) {
        notifyOnly(null, [u], 'มอบหมาย {n} งานให้คุณใน {p}', 'assigned', { n: given[u], p: p.name }, false, { projectId: p.id, route: 'p-overview' });
      });
      audit('project.create', p.name, 'จากแผน NPD');
      out = p;
    });
    return out;
  }

  /* ---------- รายงานสถานะแบบบล็อก ----------
   * statusLog[] = { id, state, title, text (สรุป), blocks: [{ k, title, text }], hl: [{ k, … ภาพ ณ ตอนรายงาน }], period, by, at }
   * ไฮไลต์เก็บเป็นภาพนิ่งตอนรายงาน (ตัวเลขไม่เปลี่ยนตามงานทีหลัง) project.statusLayout จำบล็อก/ไฮไลต์ล่าสุด */
  var STATUS_BLOCKS = [
    { k: 'summary', label: 'สรุป' },
    { k: 'done',    label: 'สิ่งที่ทำได้' },
    { k: 'blocked', label: 'สิ่งที่ติดขัด' },
    { k: 'next',    label: 'ขั้นต่อไป' },
    { k: 'custom',  label: 'หัวข้อกำหนดเอง' }
  ];
  var STATUS_HL = [
    { k: 'milestones', label: 'หมุดหมายที่เสร็จแล้ว' },
    { k: 'overdue',    label: 'งานที่เลยกำหนด' },
    { k: 'completed',  label: 'งานที่เสร็จในช่วงนี้' },
    { k: 'chart',      label: 'ภาพรวมความคืบหน้า' }
  ];
  var STATUS_PERIODS = [7, 14, 30];

  function defaultStatusLayout() {
    return { blocks: [{ k: 'summary', title: '' }, { k: 'done', title: '' }, { k: 'blocked', title: '' }, { k: 'next', title: '' }],
             hl: ['completed', 'overdue'], period: 7 };
  }
  function statusLayoutOf(pid) {
    var p = project(pid);
    return p && p.statusLayout ? clone(p.statusLayout) : defaultStatusLayout();
  }

  /** ภาพนิ่งของไฮไลต์ที่เลือก (ใช้ทั้งตัวอย่างในตัวสร้างและตอนบันทึก) */
  function statusHighlights(pid, keys, days) {
    var td = today(), since = addDays(td, -(days || 7));
    var items = tasksInProject(pid).map(function (x) { return x.task; });
    var brief = function (t) { return { id: t.id, name: t.name, d: t.dueOn || null, a: t.assigneeId || null }; };
    var done = function (t) { return t.completed && t.completedAt && dayOf(t.completedAt) >= since; };
    return (keys || []).filter(function (k) { return STATUS_HL.some(function (x) { return x.k === k; }); }).map(function (k) {
      if (k === 'milestones') {
        var ms = items.filter(function (t) { return t.type === 'milestone' && done(t); });
        return { k: k, n: ms.length, items: ms.slice(0, 8).map(brief) };
      }
      if (k === 'overdue') {
        var od = items.filter(function (t) { return !t.completed && t.dueOn && t.dueOn < td; })
          .sort(function (a, b) { return a.dueOn < b.dueOn ? -1 : 1; });
        return { k: k, n: od.length, items: od.slice(0, 8).map(brief) };
      }
      if (k === 'completed') {
        var cd = items.filter(done);
        return { k: k, n: cd.length, items: cd.slice(0, 8).map(brief) };
      }
      var st = projectStats(pid), p = project(pid);
      return { k: 'chart', total: st.total, done: st.done, pct: st.percent, overdue: st.overdue,
        secs: p.sections.map(function (s) {
          var inS = tasksInSection(pid, s.id).map(function (x) { return x.task; });
          return { name: s.name, total: inS.length, done: inS.filter(function (t) { return t.completed; }).length };
        }) };
    });
  }

  /**
   * รายงานสถานะจากตัวสร้าง — o = { state, title, blocks: [{ k, title, text }], hl: [keys], period }
   * จำบล็อกทั้งหมด (รวมที่ว่าง) เป็นเลย์เอาต์ครั้งหน้า เก็บเฉพาะบล็อกที่มีข้อความลงรายงาน
   */
  function postStatusUpdate(pid, o) {
    var p = project(pid);
    if (!p || !o || !PROJECT_STATES.some(function (x) { return x.id === o.state; })) return null;
    var period = STATUS_PERIODS.indexOf(+o.period) >= 0 ? +o.period : 7;
    var all = (o.blocks || []).filter(function (b) { return b && STATUS_BLOCKS.some(function (x) { return x.k === b.k; }); })
      .slice(0, 10).map(function (b) {
        return { k: b.k, title: b.k === 'custom' ? String(b.title || '').trim().slice(0, 80) : '',
                 text: String(b.text || '').replace(/\r\n/g, '\n').trim().slice(0, 5000) };
      });
    var hl = (o.hl || []).filter(function (k, i, a) { return a.indexOf(k) === i && STATUS_HL.some(function (x) { return x.k === k; }); });
    var blocks = all.filter(function (b) { return b.text; });
    var summary = (blocks.filter(function (b) { return b.k === 'summary'; })[0] || blocks[0] || {}).text || '';
    if (!mayEditProject(pid)) return null;               // M2 รอบสอง — NEEDS save-status (structure)
    snapshot('อัปเดตสถานะโปรเจกต์');
    var entry = { id: uid('ps'), state: o.state, title: String(o.title || '').trim().slice(0, 120), text: summary,
      blocks: blocks, hl: statusHighlights(pid, hl, period), period: period,
      by: db.currentUserId, at: new Date().toISOString() };
    p.status = { state: o.state, text: summary, title: entry.title, by: db.currentUserId, at: entry.at };   // Sprint 1C — เวลาเดียวกับรายการในประวัติ
    p.statusLog = p.statusLog || [];
    p.statusLog.push(stampStatus(p.statusLog, entry, statusSnapOf(pid)));   // Sprint 2C — ก่อน push จะได้เทียบกับรอบก่อนจริง
    if (p.statusLog.length > 30) p.statusLog = p.statusLog.slice(-30);
    p.statusLayout ={ blocks: all.map(function (b) { return { k: b.k, title: b.title }; }), hl: hl, period: period };
    var watchers = projectWatchers(pid, 'status');
    if (watchers.length) {
      notifyOnly(null, watchers, 'อัปเดตสถานะของ {p}', 'status', { p: p.name }, false,
        { projectId: pid, route: 'p-overview', ref: entry.id });      // Sprint 2B — โชว์สถานะ+บรรทัดแรกในกล่องแจ้งเตือน
    }
    closeRemindTask(p);
    commit();
    return entry;
  }

  function statusTemplates() { return (db.statusTemplates || []).slice(); }

  function saveStatusTemplate(name, layout) {
    var nm = String(name || '').trim().slice(0, 80);
    if (!nm || !layout) return null;
    if (!gate(can('structure'), 'structure')) return null;      // M2 รอบสอง — NEEDS sb-tpl-save (structure)
    snapshot('บันทึกเทมเพลตรายงานสถานะ');
    var x = { id: uid('sx'), name: nm, by: db.currentUserId,
      blocks: (layout.blocks || []).slice(0, 10).map(function (b) { return { k: b.k, title: String(b.title || '').slice(0, 80) }; }),
      hl: (layout.hl || []).slice(), period: STATUS_PERIODS.indexOf(+layout.period) >= 0 ? +layout.period : 7 };
    db.statusTemplates = db.statusTemplates || [];
    db.statusTemplates.push(x);
    commit();
    return x;
  }

  function deleteStatusTemplate(id) {
    var x = (db.statusTemplates || []).filter(function (y) { return y.id === id; })[0];
    if (!x || !(x.by === db.currentUserId || isAdmin())) return false;
    snapshot('ลบเทมเพลตรายงานสถานะ');
    db.statusTemplates = db.statusTemplates.filter(function (y) { return y.id !== id; });
    commit();
    return true;
  }

  function setStatusRemind(pid, on) {
    var p = project(pid);
    if (!p || !mayEditProject(pid)) return false;        // M2 รอบสอง — NEEDS sb-remind (structure)
    snapshot(on ? 'เปิดเตือนรายงานสถานะ' : 'ปิดเตือนรายงานสถานะ');
    p.statusRemind = !!on;
    commit();
    return true;
  }

  /** รายงานแล้ว — งานเตือนของสัปดาห์นี้ติ๊กเสร็จเอง (ไม่ commit) */
  function closeRemindTask(p) {
    var t = p && p.remindTask ? task(p.remindTask) : null;
    if (!t || t.completed) return;
    t.completed = true;
    t.completedAt = today();
    log(t.id, 'ทำงานนี้เสร็จแล้ว');
  }

  /**
   * เตือนรายงานสถานะทุกวันศุกร์ — งานส่วนตัวมอบให้เจ้าของโปรเจกต์ที่เปิด "เตือนทุกวันศุกร์" ไว้
   * สร้างตอนมีคนเปิดแอปวันศุกร์ (ไม่มีเซิร์ฟเวอร์) ข้ามถ้ารายงานสัปดาห์นี้แล้ว กันซ้ำด้วย project.remindKey
   * @param opts.today  ใช้แทนวันนี้ (ทดสอบวันศุกร์ในวันอื่น)
   */
  function checkStatusReminders(opts) {
    if (!db || !isActive()) return 0;
    var td = (opts && opts.today) || today();
    if (new Date(td + 'T00:00:00').getDay() !== 5) return 0;
    var list = db.projects.filter(function (p) {
      var o = user(p.owner);
      return !p.archived && p.statusRemind && p.remindKey !== td && o && o.active !== false;
    });
    if (!list.length) return 0;
    var mon = addDays(td, -4), n = 0;
    quietBatch(function () {
      list.forEach(function (p) {
        p.remindKey = td;
        var last = (p.statusLog || [])[(p.statusLog || []).length - 1];
        if (last && dayOf(last.at) >= mon) return;
        var t = blankTask({ name: L('อัปเดตสถานะโปรเจกต์ {p}', { p: p.name }),
          notes: L('ถึงเวลารายงานสถานะประจำสัปดาห์ของ') + ' @[' + refLabel(p.name) + '](' + p.id + ')',
          assigneeId: p.owner, dueOn: td, createdBy: p.owner, followers: [p.owner] });
        t.once = 'status:' + p.id + ':' + td;
        db.tasks.push(t);
        log(t.id, 'สร้างงานเตือนรายงานสถานะประจำสัปดาห์', null, [p.owner]);
        notifyOnly(t.id, [p.owner], 'มอบหมายงาน “{t}” ให้คุณ', 'assigned', { t: t.name });
        p.remindTask = t.id;
        n++;
      });
    });
    return n;
  }

  /* ---------- อัตโนมัติของ 3b ---------- */
  autoRegister('trigger', { id: 'form', label: 'มีคนส่งฟอร์ม',
    match: function (tr, ev) { return !tr.form || ev.info.form === tr.form; } });
  autoRegister('trigger', { id: 'cstatus', label: 'สถานะของชนิดงานเปลี่ยน',
    match: function (tr, ev) { return (!tr.ctype || ev.info.type === tr.ctype) && (!tr.v || ev.info.v === tr.v); } });
  autoRegister('action', { id: 'setstatus', label: 'ตั้งสถานะของชนิดงาน', task: true, run: function (a, ctx) {
    var t = needTask(ctx), sd = statusDef(a.v);
    if (!sd) throw autoErr('สถานะนี้ถูกลบไปแล้ว');
    setStatusRaw(t, sd.st.id);
  } });

  /* ---------- backup ---------- */

  /* สำรองทั้งก้อนสำหรับผู้ดูแล — สมุดโน้ตส่วนตัวของคนอื่นไม่ออกไปกับไฟล์ (2c)
   * สมุดโน้ตเป็นของเจ้าตัวคนเดียว ผู้ดูแลมีสิทธิ์สำรองระบบ ไม่ได้มีสิทธิ์อ่านโน้ตของใคร
   * ของตัวเองยังอยู่ในไฟล์ เพราะคนกดคือเจ้าของ */
  function exportJSON() {
    var out = JSON.parse(JSON.stringify(db));
    Object.keys(out.personal || {}).forEach(function (who) {
      if (who !== db.currentUserId && out.personal[who]) delete out.personal[who].notepad;
    });
    /* 3c — หน้าส่วนตัว (รวมสมุดโน้ต) ของคนอื่นไม่ออกไปกับไฟล์สำรอง */
    out.pages = (out.pages || []).filter(function (x) { return !x.private || x.owner === db.currentUserId; });
    return JSON.stringify(out, null, 2);
  }

  /* ตรวจ QA-1 — เดิมวาง {"users":[],"projects":[],"tasks":[]} แล้วกู้คืนได้ทันที ผู้ใช้เหลือศูนย์ ผู้ดูแลถูกล็อกออกจากระบบ
   * ตรวจก่อนแทนข้อมูลทั้งก้อน: รูปแบบ ชุดข้อมูลหลัก ต้องมีผู้ดูแลที่ใช้งานอยู่ คนที่กดต้องยังอยู่และยังเป็นผู้ดูแล
   * แล้วตรวจแบบเดียวกับก่อนส่งขึ้นไฟล์กลาง (validateUpload) ปัญหาโครงสร้าง = ไม่ให้กู้ · หดลงมาก/ข้อมูลตัวอย่าง = เตือนในหน้ายืนยัน
   * คืน { ok, errors: [ข้อความ], warnings: [ข้อความ], summary: { users, projects, tasks, now: {…} } } */
  function checkRestoreDoc(parsed) {
    var out = { ok: false, errors: [], warnings: [], summary: null };
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      out.errors.push(L('ไฟล์ไม่ถูกรูปแบบ'));
      return out;
    }
    ['users', 'projects', 'tasks'].forEach(function (k) {
      /* UX ธ.ค. ข้อ 18 — บอกเป็นคำ ไม่ใช่ชื่อคีย์ในไฟล์ (users/projects/tasks) */
      var kTh = { users: 'สมาชิก', projects: 'โปรเจกต์', tasks: 'งาน' }[k];
      if (!Array.isArray(parsed[k])) out.errors.push(L('ไม่มีรายการ{k}ในข้อมูลนี้ (ไฟล์นี้อาจไม่ใช่ไฟล์สำรองของ Orbit)', { k: L(kTh) }));
    });
    if (out.errors.length) return out;
    var users = parsed.users.filter(function (u) { return u && typeof u === 'object' && u.id; });
    if (!users.some(function (u) { return u.role === 'admin' && u.active !== false; })) {
      out.errors.push(L('ข้อมูลนี้ไม่มีผู้ดูแลระบบที่ใช้งานอยู่ กู้คืนแล้วจะไม่มีใครจัดการระบบได้'));
    }
    var meId = identity || db.currentUserId;
    var mine = users.filter(function (u) { return u.id === meId; })[0];
    if (!mine) out.errors.push(L('ข้อมูลนี้ไม่มีบัญชีของคุณ กู้คืนแล้วคุณจะเข้าระบบไม่ได้'));
    else if (mine.role !== 'admin' || mine.active === false) out.errors.push(L('บัญชีของคุณในข้อมูลนี้ไม่ใช่ผู้ดูแลระบบที่ใช้งานอยู่ กู้คืนแล้วคุณจะเสียสิทธิ์ผู้ดูแล'));
    if (out.errors.length) return out;
    var v, norm;
    try { norm = migrate(stripLocal(clone(parsed))); v = validateUpload(JSON.stringify(norm), snapshotJSON()); }
    catch (e) { out.errors.push(L('ไฟล์ไม่ถูกรูปแบบ')); return out; }
    v.errors.forEach(function (x) {
      if (/^(shrink:|sample-data)/.test(x)) out.warnings.push(x);
      else out.errors.push(L('ข้อมูลไม่ผ่านการตรวจความถูกต้อง') + ' (' + x + ')');
    });
    /* นับหลังทำความสะอาด (ตัวเดียวกับที่ importJSON ใช้จริง) — เดิมนับจากข้อความดิบ บอก งาน 5 แล้วกู้ได้ 3 (แถวว่าง/เสียถูกตัด) */
    var cnt = function (d, k) { return Array.isArray(d[k]) ? d[k].length : 0; };
    out.summary = {
      users: cnt(norm, 'users'), projects: cnt(norm, 'projects'), tasks: cnt(norm, 'tasks'),
      dropped: Math.max(0, parsed.users.length - cnt(norm, 'users')) + Math.max(0, parsed.projects.length - cnt(norm, 'projects')) +
        Math.max(0, parsed.tasks.length - cnt(norm, 'tasks')),
      now: { users: db.users.length, projects: db.projects.length, tasks: db.tasks.length }
    };
    out.ok = !out.errors.length;
    return out;
  }
  /** ตรวจข้อความสำรองก่อนกู้คืน (ไม่แก้ข้อมูล) — หน้าจอใช้สรุปในหน้ายืนยัน */
  function previewImport(text) {
    if (!can('manage')) return { ok: false, errors: [L('เฉพาะผู้ดูแลระบบเท่านั้น')], warnings: [], summary: null };
    var parsed;
    try { parsed = JSON.parse(text); } catch (e) {
      return { ok: false, errors: [L('อ่านข้อมูลไม่ได้ — ไม่ใช่ JSON')], warnings: [], summary: null };
    }
    return checkRestoreDoc(parsed);
  }

  function importJSON(text) {
    if (!adminOnly()) throw new Error(L('เฉพาะผู้ดูแลระบบเท่านั้น'));   // ข้อ 9 — แทนข้อมูลทั้งองค์กร
    var chk = previewImport(text);
    if (!chk.ok) throw new Error(chk.errors.join(' · '));
    var parsed = JSON.parse(text);
    snapshot('กู้คืนข้อมูล');
    /* ไฟล์สำรองไม่มีสมุดโน้ตของคนอื่น (ดู exportJSON) — กู้คืนแล้วต้องไม่ล้างโน้ตที่มีอยู่ทิ้ง */
    if (!parsed.personal || typeof parsed.personal !== 'object' || Array.isArray(parsed.personal)) parsed.personal = {};
    Object.keys(db.personal || {}).forEach(function (who) {
      var cur = db.personal[who];
      if (!cur || !cur.notepad) return;
      var inc = parsed.personal[who];
      if (!inc || typeof inc !== 'object') parsed.personal[who] = inc = {};
      if (typeof inc.notepad !== 'string') inc.notepad = cur.notepad;
    });
    /* 3c — หน้าส่วนตัวของคนอื่นไม่อยู่ในไฟล์สำรอง เก็บของที่มีอยู่ไว้ */
    var incPages = Array.isArray(parsed.pages) ? parsed.pages : [];
    (db.pages || []).forEach(function (x) {
      if (x.private && x.owner !== db.currentUserId && !incPages.some(function (y) { return y.id === x.id; })) incPages.push(x);
    });
    parsed.pages = incPages;
    var meI = db.currentUserId;
    db = migrate(stripLocal(parsed));
    db.currentUserId = chooseMe(db, meI, parsed.currentUserId);   // D1 — ไฟล์ที่นำเข้าไม่เปลี่ยนว่าเราเป็นใคร
    dropIndex();
    /* L5 — กู้คืนทั้งก้อนเป็นเหตุการณ์ที่ต้องตอบได้ย้อนหลัง (เดิมไม่มีบันทึกเลย) */
    audit('system.import', null, 'กู้คืนข้อมูลจากสำรอง — ผู้ใช้ {u} · โปรเจกต์ {p} · งาน {t}',
      { u: chk.summary.users, p: chk.summary.projects, t: chk.summary.tasks });
    commit();
  }

  function reset() {
    if (!adminOnly()) return false;
    /* D6 — โหมดทีม: ล้างแล้วได้ข้อมูลตัวอย่าง ซึ่งจะถูกส่งทับไฟล์ขององค์กรทั้งก้อน ห้ามทำจากในแอป */
    if (identity || isTeamMode()) { denied('team-reset'); return false; }
    snapshot('ล้างข้อมูล');
    db = migrate(seed());
    dropIndex();
    audit("system.reset", null, "ล้างข้อมูลทั้งหมดและเริ่มใหม่");
    commit();
  }

  /* ---------- init ---------- */

  global.I18N.setLang(global.I18N.detect());
  /* ====================== 3c — ภาพรวม แดชบอร์ด ประกาศ เส้นทางวิกฤต ======================
   *   project.resources[]  { id, kind: link|file, name, url, size, mime, by, at }  ทรัพยากรสำคัญ (ไฟล์ ≤ 2 MB data URI)
   *   project.brief        บรีฟโปรเจกต์ มาร์กดาวน์ย่อแบบบล็อก (หัวข้อ ตาราง @อ้างถึง)  briefBy / briefAt
   *   project.msShow       'open' | 'all'  แผงหมุดหมายบนภาพรวม
   *   project.dash         null = แดชบอร์ดตั้งต้น | [widget] (≤ 20) ดู normalizeWidget
   *   message.replies[] { id, by, at, body, atts }  message.followers[]  message.atts[] { id, name, url, size, mime } */
  var RES_MAX = 30, FILE_BYTES = 2 * 1024 * 1024, DASH_MAX = 20, MSG_ATT_MAX = 5;
  var renewHook = null, remapHook = null, captureHook = null;   // ส่วนที่ 2 (หน้าเอกสาร) เสียบเพิ่ม

  function migrate3c(d) {
    d.projects.forEach(function (p) {
      p.resources = Array.isArray(p.resources) ? p.resources.filter(function (r) { return r && r.id; }) : [];
      if (typeof p.brief !== 'string') p.brief = '';
      p.dash = Array.isArray(p.dash) ? p.dash.filter(function (w) { return w && w.id; }).map(normalizeWidget) : null;
      if (p.msShow !== 'all') p.msShow = 'open';
      (p.messages || []).forEach(function (m) {
        m.replies = Array.isArray(m.replies) ? m.replies.filter(function (r) { return r && r.id; }) : [];
        m.followers = Array.isArray(m.followers) ? m.followers : (m.by ? [m.by] : []);
        m.atts = Array.isArray(m.atts) ? m.atts : [];
      });
    });
    if (typeof migrate3cPart2 === 'function') migrate3cPart2(d);
  }

  function canEditOverview(pid) { return !!project(pid) && can('structure') && canInProject(pid, 'edit'); }

  function cleanFile(f) {
    if (!f || !f.name) return null;
    /* 4b — ไฟล์ที่อัปขึ้น SharePoint/OneDrive แล้ว เก็บแค่ข้อมูลอ้างอิง */
    if (f.driveItemId) return withRemote({ id: uid('fa'), name: String(f.name).slice(0, 200), size: f.size || null, mime: f.mime || null }, f);
    var url = String(f.url || '');
    if (!/^data:/.test(url) || url.length > FILE_BYTES * 1.4) return null;
    return { id: uid('fa'), name: String(f.name).slice(0, 200), url: url, size: f.size || null, mime: f.mime || null };
  }

  /* ---------- ทรัพยากรสำคัญ ---------- */
  function addResource(pid, r) {
    var p = project(pid);
    if (!p || !canEditOverview(pid) || !r) return null;
    if (p.resources.length >= RES_MAX) return null;
    var x;
    if (r.kind === 'file') {
      var f = cleanFile(r);
      if (!f) return null;
      x = withRemote({ id: uid('kr'), kind: 'file', name: f.name, url: f.url, size: f.size, mime: f.mime }, f);
    } else {
      var u = String(r.url || '').trim();
      if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
      if (!/^https?:\/\/[^\s]+\.[^\s]+/i.test(u)) return null;
      x = { id: uid('kr'), kind: 'link', name: String(r.name || u).trim().slice(0, 200) || u, url: u.slice(0, 2000) };
    }
    x.by = db.currentUserId; x.at = new Date().toISOString();
    snapshot('เพิ่มทรัพยากรสำคัญ');
    p.resources.push(x);
    commit();
    return x;
  }
  function removeResource(pid, id) {
    var p = project(pid);
    if (!p || !canEditOverview(pid)) return false;
    var n = p.resources.length;
    snapshot('ลบทรัพยากรสำคัญ');
    p.resources = p.resources.filter(function (r) { return r.id !== id; });
    commit();
    return p.resources.length < n;
  }
  function moveResource(pid, id, delta) {
    var p = project(pid);
    if (!p || !canEditOverview(pid)) return false;
    var i = p.resources.map(function (r) { return r.id; }).indexOf(id), j = i + delta;
    if (i < 0 || j < 0 || j >= p.resources.length) return false;
    snapshot('จัดลำดับทรัพยากรสำคัญ');
    var x = p.resources.splice(i, 1)[0];
    p.resources.splice(j, 0, x);
    commit();
    return true;
  }

  /* ---------- บรีฟโปรเจกต์ ---------- */
  /** was = บรีฟตอนเริ่มพิมพ์ — มีคนแก้ระหว่างนั้น เก็บของเขาไว้ */
  function setBrief(pid, md, was) {
    var p = project(pid);
    if (!p || !canEditOverview(pid)) return false;
    md = String(md || '').slice(0, 60000);
    if (md === p.brief) return false;
    var before = p.brief;
    snapshot('แก้บรีฟโปรเจกต์');
    if (was != null && before !== was && (before || '').trim() && md.indexOf(before.trim()) < 0) keepBrief(db, p, p.briefBy, before);
    p.brief = md;
    p.briefBy = db.currentUserId;
    p.briefAt = new Date().toISOString();
    var had = parseMentions(before);
    var now = parseMentions(md).filter(function (u) { return had.indexOf(u) < 0; });
    if (now.length) notifyOnly(null, now, 'พูดถึงคุณในบรีฟของ {p}', 'mention', { p: p.name }, false,
      { projectId: pid, route: 'p-overview' });
    commit();
    return true;
  }

  /* ---------- หมุดหมายบนภาพรวม ---------- */
  function projectMilestones(pid, all) {
    var out = [];
    tasksInProject(pid).forEach(function (x) {
      var walk = function (t) {
        if (t.type === 'milestone' && canSeeTask(t.id) && (all || !t.completed)) out.push(t);
        subtasks(t.id).forEach(walk);
      };
      walk(x.task);
    });
    return out.sort(function (a, b) {
      var da = a.dueOn || '9999', dbb = b.dueOn || '9999';
      return da < dbb ? -1 : da > dbb ? 1 : a.name.localeCompare(b.name);
    });
  }
  function addMilestone(pid, name, due) {
    var p = project(pid);
    if (!p || !String(name || '').trim()) return null;
    return createTask({ name: String(name).trim().slice(0, 300), type: 'milestone', dueOn: due || null,
      createdBy: db.currentUserId }, pid, p.sections[0].id);
  }
  function setMsShow(pid, v) {
    var p = project(pid);
    if (!p || !mayEditProject(pid)) return;              // M2 รอบสอง — NEEDS ms-show (structure)
    p.msShow = v === 'all' ? 'all' : 'open';
    commit();
  }

  /* ---------- แดชบอร์ดของโปรเจกต์ ----------
   * widget = { id:'dw_…', kind, title, x, y, split, filters:[{f,op,v}], full, text, bench, unit, n, date }
   *   kind   bar | stack | group | line | burnup | burndown | donut | number | lollipop | text
   *   x      assignee | section | priority | type | cstatus | completed | period | field:<id> (select/person/multi)
   *   y      count | sum:<fieldId> | avg:<fieldId> | est | actual (ชั่วโมง ตามเวลาที่ประมาณ/บันทึก)
   *   split  ชุดข้อมูลของแท่งซ้อน/แท่งกลุ่ม (ค่าเดียวกับ x ยกเว้น period)
   *   unit/n ช่วงเวลา day|week|month ย้อนหลัง n ช่วง (x = period, เบิร์นอัพ/เบิร์นดาวน์)
   *   date   วันที่ที่ใช้จัดลงช่วงเวลา created | completedOn | due
   * chartData(items, w, pid) คืน { cats, series, values, number, bench } ส่งต่อให้ Charts.svg ได้เลย (4b ใช้ซ้ำ) */
  var DASH_KINDS = [
    ['bar', 'แท่ง'], ['stack', 'แท่งซ้อน'], ['group', 'แท่งกลุ่ม'], ['line', 'เส้น'], ['burnup', 'เบิร์นอัพ'],
    ['burndown', 'เบิร์นดาวน์'], ['donut', 'โดนัท'], ['number', 'ตัวเลข'], ['lollipop', 'อมยิ้ม'], ['text', 'ข้อความ']
  ];
  var DASH_X = [['assignee', 'ผู้รับผิดชอบ'], ['section', 'เซกชัน'], ['priority', 'ความสำคัญ'], ['type', 'ชนิดงาน'],
    ['cstatus', 'สถานะ (ชนิดงาน)'], ['completed', 'เสร็จ/ยังไม่เสร็จ'], ['period', 'ช่วงเวลา']];
  var DASH_UNITS = [['day', 'วัน'], ['week', 'สัปดาห์'], ['month', 'เดือน']];
  var DASH_DATES = [['completedOn', 'วันที่ทำเสร็จ'], ['created', 'วันที่สร้าง'], ['due', 'กำหนดส่ง']];

  function normalizeWidget(w) {
    var k = DASH_KINDS.map(function (x) { return x[0]; });
    if (k.indexOf(w.kind) < 0) w.kind = 'bar';
    w.title = String(w.title || '').slice(0, 120);
    if (typeof w.x !== 'string' || !w.x) w.x = 'section';
    if (typeof w.y !== 'string' || !w.y) w.y = 'count';
    if (typeof w.split !== 'string') w.split = '';
    w.filters = Array.isArray(w.filters) ? w.filters.filter(function (c) { return c && c.f; }).slice(0, 10) : [];
    w.full = !!w.full;
    w.text = String(w.text || '').slice(0, 20000);
    w.bench = w.bench === '' || w.bench == null || isNaN(+w.bench) ? null : +w.bench;
    if (['day', 'week', 'month'].indexOf(w.unit) < 0) w.unit = 'week';
    w.n = Math.max(2, Math.min(36, parseInt(w.n, 10) || 8));
    if (['created', 'completedOn', 'due'].indexOf(w.date) < 0) w.date = 'completedOn';
    return w;
  }

  function defaultDash() {
    return [
      { id: 'dw_d1', kind: 'number', title: 'งานทั้งหมด', y: 'count' },
      { id: 'dw_d2', kind: 'number', title: 'เสร็จแล้ว', y: 'count', filters: [{ f: 'completed', op: 'yes', v: null }] },
      { id: 'dw_d3', kind: 'number', title: 'เลยกำหนด', y: 'count', filters: [{ f: 'due', op: 'overdue', v: null }, { f: 'completed', op: 'no', v: null }] },
      { id: 'dw_d4', kind: 'donut', title: 'ความคืบหน้ารวม', x: 'completed' },
      { id: 'dw_d5', kind: 'stack', title: 'งานตามผู้รับผิดชอบ', x: 'assignee', split: 'completed' },
      { id: 'dw_d6', kind: 'bar', title: 'งานตามเซกชัน', x: 'section' },
      { id: 'dw_d7', kind: 'burnup', title: 'เบิร์นอัพ', unit: 'week', n: 8, full: true }
    ].map(normalizeWidget);
  }

  function dashWidgets(pid) {
    var p = project(pid);
    if (!p) return [];
    return p.dash ? p.dash : defaultDash();
  }
  function canEditDash(pid) { return canEditOverview(pid); }
  function dashEdit(pid, label, fn) {
    var p = project(pid);
    if (!p || !canEditDash(pid)) return false;
    snapshot(label);
    if (!p.dash) p.dash = defaultDash();
    var out = fn(p.dash, p);
    commit();
    return out === undefined ? true : out;
  }
  function saveWidget(pid, w) {
    return dashEdit(pid, 'แก้แดชบอร์ด', function (list) {
      var c = normalizeWidget(clone(w));
      var at = list.map(function (x) { return x.id; }).indexOf(c.id);
      if (at >= 0) { list[at] = c; return c; }
      if (list.length >= DASH_MAX) return null;
      c.id = uid('dw');
      list.push(c);
      return c;
    });
  }
  function deleteWidget(pid, id) {
    return dashEdit(pid, 'ลบวิดเจ็ต', function (list, p) {
      p.dash = list.filter(function (x) { return x.id !== id; });
    });
  }
  function duplicateWidget(pid, id) {
    return dashEdit(pid, 'ทำสำเนาวิดเจ็ต', function (list) {
      var at = list.map(function (x) { return x.id; }).indexOf(id);
      if (at < 0 || list.length >= DASH_MAX) return null;
      var c = clone(list[at]);
      c.id = uid('dw');
      list.splice(at + 1, 0, c);
      return c;
    });
  }
  function moveWidget(pid, id, delta) {
    return dashEdit(pid, 'จัดลำดับวิดเจ็ต', function (list) {
      var i = list.map(function (x) { return x.id; }).indexOf(id), j = i + delta;
      if (i < 0 || j < 0 || j >= list.length) return false;
      var x = list.splice(i, 1)[0];
      list.splice(j, 0, x);
    });
  }
  function setWidgetFull(pid, id, full) {
    return dashEdit(pid, 'ปรับขนาดวิดเจ็ต', function (list) {
      list.forEach(function (x) { if (x.id === id) x.full = !!full; });
    });
  }

  /** ฟิลด์ที่ใช้เป็นแกน X / ชุดข้อมูล (ตัวเลือก คน หลายตัวเลือก) และแกน Y (ตัวเลข) ของโปรเจกต์ */
  function dashFieldChoices(pid, numeric) {
    var p = project(pid);
    return ((p && p.fields) || []).filter(function (f) {
      var k = fieldKind(f);
      return numeric ? k === 'number' : (k === 'select' || k === 'person' || k === 'multi');
    });
  }
  /** ชนิดของค่าฟิลด์ตอนกรอง/เรียง/สรุป (สูตรและฟิลด์อ้างอิงต่อยอดในส่วนที่ 2) */
  function fieldKind(f) {
    if (!f) return null;
    if (f.type === 'id') return 'text';
    if (fieldKindHook) { var k = fieldKindHook(f); if (k) return k; }
    return f.type;
  }
  var fieldKindHook = null;

  /** ค่า Y ของงานหนึ่งชิ้น */
  function yOf(t, y) {
    if (!y || y === 'count') return 1;
    if (yHook) { var hv = yHook(t, y); if (hv !== undefined) return hv; }
    var m = y.match(/^(sum|avg):(.+)$/);
    if (m) {
      var v = fieldValue(t.id, m[2]);
      return v === null || v === undefined || v === '' || isNaN(+v) ? null : +v;
    }
    return 1;
  }
  var yHook = null;

  function aggregate(vals, y) {
    var nums = vals.filter(function (v) { return v !== null && v !== undefined && isFinite(v); });
    if (/^avg:/.test(y || '')) return nums.length ? nums.reduce(function (a, b) { return a + b; }, 0) / nums.length : 0;
    return nums.reduce(function (a, b) { return a + b; }, 0);
  }

  /** หมวดของงานตามมิติ — คืนอาร์เรย์คีย์ (หลายตัวเลือกได้หลายหมวด) */
  function catKeys(t, m, by) {
    switch (by) {
      case 'assignee': return [t.assigneeId || ''];
      case 'section': return [m ? m.sectionId : ''];
      case 'priority': return [t.priority && t.priority !== 'none' ? t.priority : ''];
      case 'type': return [t.ctype || baseType(t)];
      case 'cstatus': return [t.cstatus || ''];
      case 'completed': return [t.completed ? 'done' : 'open'];
      case 'project': return [m ? m.projectId : ''];         // 4b — รายงานข้ามโปรเจกต์
    }
    if (by && by.indexOf('field:') === 0) {
      var v = fieldValue(t.id, by.slice(6));
      if (Array.isArray(v)) return v.length ? v.slice() : [''];
      return [v === null || v === undefined ? '' : String(v)];
    }
    return [''];
  }

  /** ป้าย สี และลำดับของหมวดทั้งหมดของมิติหนึ่ง */
  function catDefs(pid, by, seen) {
    var p = project(pid), out = [];
    var none = { key: '', label: L('ไม่ระบุ'), color: 'var(--fg-faint)' };
    if (by === 'completed') return [{ key: 'open', label: L('ยังไม่เสร็จ'), color: 'var(--chart-1)' },
      { key: 'done', label: L('เสร็จแล้ว'), color: 'var(--ok)' }];
    if (by === 'section') out = ((p && p.sections) || []).map(function (s) { return { key: s.id, label: s.name }; });
    else if (by === 'project') out = Object.keys(seen).filter(function (k) { return k && project(k); })
      .map(function (k) { var pp = project(k); return { key: k, label: pp.name, color: pp.color }; });
    else if (by === 'priority') out = PRIORITIES.filter(function (x) { return x.id !== 'none'; })
      .map(function (x) { return { key: x.id, label: L(x.label), color: x.color }; });
    else if (by === 'assignee' || (by.indexOf('field:') === 0 && (fieldDef(by.slice(6)) || {}).type === 'person')) {
      out = Object.keys(seen).filter(function (k) { return k && user(k); }).map(function (k) {
        var u = user(k); return { key: k, label: u.name, color: u.color };
      }).sort(function (a, b) { return a.label.localeCompare(b.label); });
    } else if (by === 'type') {
      out = typeChoices(pid).map(function (x) { return { key: x.id, label: (x.custom ? x.icon + ' ' : '') + L(x.label) }; });
    } else if (by === 'cstatus') {
      out = statusChoices(pid).map(function (x) { return { key: x[0], label: x[1], color: x[2] }; });
    } else if (by.indexOf('field:') === 0) {
      var f = fieldDef(by.slice(6));
      out = ((f && f.options) || []).map(function (o) { return { key: o.name, label: o.name, color: o.color }; });
    }
    var known = {};
    out.forEach(function (c) { known[c.key] = true; });
    Object.keys(seen).forEach(function (k) { if (k && !known[k]) out.push({ key: k, label: k }); });
    if (seen['']) out.push(none);
    return out.filter(function (c) { return seen[c.key]; });
  }

  /** จุดเริ่มของช่วงเวลาที่วันนี้อยู่ */
  function periodStart(d, unit) {
    if (unit === 'day') return d;
    if (unit === 'month') return d.slice(0, 8) + '01';
    var dt = new Date(d + 'T00:00:00');
    var dow = (dt.getDay() + 6) % 7;
    return addDays(d, -dow);
  }
  function periodNext(d, unit) {
    return unit === 'day' ? addDays(d, 1) : unit === 'month' ? addMonths(d, 1) : addDays(d, 7);
  }
  function periodCats(w) {
    var td = today(), cur = periodStart(td, w.unit), list = [cur];
    for (var i = 1; i < w.n; i++) {
      cur = w.unit === 'day' ? addDays(cur, -1) : w.unit === 'month' ? addMonths(cur, -1) : addDays(cur, -7);
      list.unshift(cur);
    }
    return list.map(function (s) { return { key: s, label: periodLabelOf(s, w.unit), end: periodNext(s, w.unit) }; });
  }
  /* Sprint 1C — ป้ายแกนของกราฟตามช่วงเวลา เดิมเป็น "10/05" (เดือน/วัน) ซึ่งคนไทยอ่านเป็นวันที่ 10 พ.ค.
   * ใช้ วัน + ชื่อเดือนย่อตามภาษา ("5 ต.ค." / "5 Oct") ช่วงรายเดือนใช้ เดือน + ปี ("ต.ค. 69" / "Oct 2026") */
  function periodLabelOf(s, unit) {
    var p = s.split('-'), mon = global.I18N.monthsShort()[parseInt(p[1], 10) - 1];
    if (unit === 'month') {
      var y = parseInt(p[0], 10);
      return mon + ' ' + (global.I18N.getLang() === 'en' ? y : global.I18N.yearShort(y));
    }
    return parseInt(p[2], 10) + ' ' + mon;
  }
  function dateOfTask(t, which) {
    if (which === 'created') return t.createdAt ? dayOf(t.createdAt) : null;
    if (which === 'due') return t.dueOn || null;
    return t.completedAt ? dayOf(t.completedAt) : null;
  }

  /** งานของโปรเจกต์ที่ผ่านตัวกรองของวิดเจ็ต [{ task, membership }] */
  function dashItems(pid, w) {
    return tasksInProject(pid).filter(function (x) {
      if (!canSeeTask(x.task.id)) return false;
      return (w.filters || []).every(function (c) { return matchCond(x.task, c, x.membership); });
    });
  }

  function chartData(items, w, pid) {
    w = normalizeWidget(clone(w));
    var out = { cats: [], series: [], values: [], number: null, bench: w.bench };
    if (w.kind === 'number') {
      out.number = { value: aggregate(items.map(function (x) { return yOf(x.task, w.y); }), w.y) };
      return out;
    }
    if (w.kind === 'burnup' || w.kind === 'burndown') {
      var cats = periodCats(w);
      out.cats = cats.map(function (c) { return { key: c.key, label: c.label }; });
      var scope = [], done = [];
      cats.forEach(function (c) {
        var s = 0, d = 0;
        items.forEach(function (x) {
          var t = x.task, cr = dateOfTask(t, 'created') || '0000', co = t.completed ? (dateOfTask(t, 'completedOn') || cr) : null;
          if (cr < c.end) { s += yOf(t, w.y) || 0; if (co && co < c.end) d += yOf(t, w.y) || 0; }
        });
        scope.push(s); done.push(d);
      });
      if (w.kind === 'burnup') {
        out.series = [{ key: 'scope', label: L('งานทั้งหมด'), color: 'var(--fg-faint)' }, { key: 'done', label: L('เสร็จแล้ว'), color: 'var(--ok)' }];
        out.values = cats.map(function (c, i) { return [scope[i], done[i]]; });
      } else {
        var rem = cats.map(function (c, i) { return scope[i] - done[i]; });
        var first = rem[0] || 0, n = Math.max(1, cats.length - 1);
        out.series = [{ key: 'left', label: L('คงเหลือ'), color: 'var(--chart-1)' }, { key: 'ideal', label: L('เส้นอุดมคติ'), color: 'var(--fg-faint)', dash: true }];
        out.values = cats.map(function (c, i) { return [rem[i], Math.max(0, first - first * i / n)]; });
      }
      return out;
    }
    var byPeriod = w.x === 'period';
    var split = (w.kind === 'stack' || w.kind === 'group') && w.split && w.split !== w.x && w.split !== 'period' ? w.split : '';
    var bucket = {}, seenX = {}, seenS = {}, pcats = byPeriod ? periodCats(w) : null;
    items.forEach(function (x) {
      var t = x.task, xs;
      if (byPeriod) {
        var d = dateOfTask(t, w.date);
        if (!d) return;
        var hit = pcats.filter(function (c) { return d >= c.key && d < c.end; })[0];
        if (!hit) return;
        xs = [hit.key];
      } else xs = catKeys(t, x.membership, w.x);
      var ss = split ? catKeys(t, x.membership, split) : ['v'];
      var yv = yOf(t, w.y);
      xs.forEach(function (xk) {
        seenX[xk] = true;
        ss.forEach(function (sk) {
          seenS[sk] = true;
          var key = xk + '\u0001' + sk;
          (bucket[key] = bucket[key] || []).push(yv);
        });
      });
    });
    out.cats = byPeriod ? pcats.map(function (c) { return { key: c.key, label: c.label }; }) : catDefs(pid, w.x, seenX);
    out.series = split ? catDefs(pid, split, seenS) : [{ key: 'v', label: '' }];
    out.values = out.cats.map(function (c) {
      return out.series.map(function (s) {
        var b = bucket[c.key + '\u0001' + s.key];
        return b ? aggregate(b, w.y) : 0;
      });
    });
    return out;
  }

  /** งานที่อยู่ในแท่ง/ชิ้นที่ถูกคลิก */
  function dashClickTasks(pid, wid, cat, ser) {
    var w = dashWidgets(pid).filter(function (x) { return x.id === wid; })[0];
    if (!w) return [];
    var items = dashItems(pid, w);
    if (w.kind === 'number' || cat === '' && w.kind !== 'donut') return items.map(function (x) { return x.task; });
    var unitW = normalizeWidget(clone(w));
    return items.filter(function (x) {
      var t = x.task;
      if (w.kind === 'burnup' || w.kind === 'burndown' || w.x === 'period') {
        var d = w.x === 'period' ? dateOfTask(t, unitW.date) : (dateOfTask(t, 'completedOn') || dateOfTask(t, 'created'));
        return !!d && d >= cat && d < periodNext(cat, unitW.unit);
      }
      if (catKeys(t, x.membership, w.x).indexOf(cat) < 0) return false;
      if (ser && ser !== 'v' && w.split) return catKeys(t, x.membership, w.split).indexOf(ser) >= 0;
      return true;
    }).map(function (x) { return x.task; });
  }

  /* ---------- ประกาศ: คำตอบ เข้าร่วม/ออก ไฟล์แนบ ---------- */
  function findMessage(pid, msgId) {
    var p = msgHost(pid);
    return p ? (p.messages || []).filter(function (m) { return m.id === msgId; })[0] || null : null;
  }
  function addMessageReply(pid, msgId, body, atts) {
    var p = msgHost(pid), m = findMessage(pid, msgId);
    if (!m || !String(body || '').trim() || !canInProject(pid, 'comment')) return null;
    snapshot('ตอบประกาศ');
    var r = { id: uid('pr'), by: db.currentUserId, at: new Date().toISOString(), body: String(body).trim().slice(0, 20000),
      atts: (atts || []).map(cleanFile).filter(Boolean).slice(0, MSG_ATT_MAX) };
    m.replies.push(r);
    if (m.followers.indexOf(db.currentUserId) < 0) m.followers.push(db.currentUserId);
    var men = parseMentions(r.body);
    men.forEach(function (u) { if (m.followers.indexOf(u) < 0) m.followers.push(u); });
    if (men.length) notifyOnly(null, men, 'พูดถึงคุณในประกาศของ {p}', 'mention', { p: p.name }, false, msgNotifExtra(pid));
    notifyOnly(null, m.followers.filter(function (u) { return men.indexOf(u) < 0; }), 'ตอบประกาศ “{t}” ใน {p}', 'message',
      { t: m.title || S_short(m.body), p: p.name }, false, msgNotifExtra(pid));
    commit();
    return r;
  }
  function S_short(s) { s = plainText(s || '').replace(/\s+/g, ' ').trim(); return s.length > 40 ? s.slice(0, 39) + '…' : s; }
  function deleteMessageReply(pid, msgId, replyId) {
    var m = findMessage(pid, msgId);
    if (!m) return false;
    var r = m.replies.filter(function (x) { return x.id === replyId; })[0];
    if (!r || (r.by !== db.currentUserId && !can('manage'))) return false;
    snapshot('ลบคำตอบ');
    m.replies = m.replies.filter(function (x) { return x !== r; });
    commit();
    return true;
  }
  function toggleMessageFollow(pid, msgId) {
    var m = findMessage(pid, msgId);
    if (!m) return null;
    var i = m.followers.indexOf(db.currentUserId);
    /* M2 รอบสอง — เข้าร่วม = แสดงความเห็นได้ (NEEDS msg-join) · ออกเองได้เสมอถ้าบัญชียังใช้งานได้ */
    if (!gate(i >= 0 ? isActive() : canInProject(pid, 'comment'), 'comment')) return null;
    snapshot('ติดตามประกาศ');
    if (i >= 0) m.followers.splice(i, 1); else m.followers.push(db.currentUserId);
    commit();
    return i < 0;
  }

  /* ---------- เส้นทางวิกฤต ----------
   * สายงานที่ต่อกันด้วยลำดับก่อนหลัง (ทุกชนิด FS SS FF SF) ที่กินเวลาตามปฏิทินยาวที่สุด
   * นับจากวันเริ่มของงานแรกในสายถึงวันจบของงานสุดท้าย — งานในสายนี้เลื่อนเมื่อไรโปรเจกต์เลื่อนตาม
   * คืน { ids: {taskId: true}, edges: {'pred>succ': true}, days } (ว่างเมื่อไม่มีสายที่ยาวกว่าหนึ่งงาน) */
  function criticalPath(pid) {
    var inProj = {}, list = [];
    tasksInProject(pid).forEach(function (x) {
      var walk = function (t) {
        if (inProj[t.id]) return;
        if (t.startOn || t.dueOn) { inProj[t.id] = true; list.push(t); }
        subtasks(t.id).forEach(walk);
      };
      walk(x.task);
    });
    var memo = {}, guard = {};
    function st(t) { var a = t.startOn || t.dueOn, b = t.dueOn || t.startOn; return a < b ? a : b; }
    function en(t) { var a = t.startOn || t.dueOn, b = t.dueOn || t.startOn; return a > b ? a : b; }
    function best(t) {
      if (memo[t.id]) return memo[t.id];
      if (guard[t.id]) return { start: st(t), pred: null, len: 1 };
      guard[t.id] = true;
      var r = { start: st(t), pred: null, len: 1 };
      (t.dependsOn || []).forEach(function (d) {
        var b = task(d.id);
        if (!b || !inProj[b.id]) return;
        var bb = best(b);
        if (bb.start < r.start || (bb.start === r.start && bb.len + 1 > r.len)) r = { start: bb.start, pred: b.id, len: bb.len + 1 };
      });
      memo[t.id] = r;
      return r;
    }
    var top = null, topDays = -1;
    list.forEach(function (t) {
      var b = best(t);
      if (!b.pred) return;
      var days = daysBetween(b.start, en(t)) + 1;
      if (days > topDays || (days === topDays && b.len > memo[top].len)) { top = t.id; topDays = days; }
    });
    var out = { ids: {}, edges: {}, days: 0 };
    if (!top) return out;
    out.days = topDays;
    var cur = top, n = 0;
    while (cur && n++ < 500) {
      out.ids[cur] = true;
      var pr = memo[cur] && memo[cur].pred;
      if (pr) out.edges[pr + '>' + cur] = true;
      cur = pr;
    }
    return out;
  }

  /** ต่อลำดับก่อนหลังให้งานที่เลือกเป็นสายเดียว เรียงตามวันเริ่ม (ไม่มีวันใช้ลำดับที่เลือก) ย้อนกลับได้ครั้งเดียว */
  function bulkChain(ids) {
    var list = writableIds(ids).map(function (id, i) { return { t: task(id), i: i }; }).filter(function (x) { return x.t; });
    if (list.length < 2) return 0;
    list.sort(function (a, b) {
      var da = a.t.startOn || a.t.dueOn || '9999', dbb = b.t.startOn || b.t.dueOn || '9999';
      return da < dbb ? -1 : da > dbb ? 1 : a.i - b.i;
    });
    var n = 0;
    batch('ต่อลำดับก่อนหลัง {n} งาน', { n: list.length }, function () {
      for (var i = 1; i < list.length; i++) if (addDependency(list[i].t.id, list[i - 1].t.id, 'FS')) n++;
    });
    return n;
  }

  /* ---------- เลื่อนวันแล้วงานที่รออยู่ขยับตาม: ดูก่อนแล้วค่อยใช้ ----------
   * previewDates จำลองบนข้อมูลจริงแล้วคืนค่าเดิมทุกงาน (ไม่บันทึก) applyDates ทำจริงในจุดย้อนกลับเดียว */
  function depShiftOf(taskId) {
    var t = task(taskId);
    var hp = t ? projectsOfTask(rootOf(t).id)[0] : null;
    var pd = hp ? hp.project : null;
    var ds = (pd && pd.depShift) || { mode: 'consume', scope: 'downstream' };
    return { mode: ds.mode, scope: ds.scope, workDays: pd ? pd.workDays : 'all' };
  }
  function shiftDelta(t, patch) {
    var prevEnd = t.dueOn || t.startOn;
    var ns = 'startOn' in patch ? patch.startOn : t.startOn, nd = 'dueOn' in patch ? patch.dueOn : t.dueOn;
    var newEnd = nd || ns;
    return prevEnd && newEnd ? daysBetween(prevEnd, newEnd) : 0;
  }
  function previewDates(taskId, patch) {
    var t = task(taskId);
    if (!t) return [];
    var opts = depShiftOf(taskId);
    if (opts.mode === 'none') return [];
    if (!blocking(taskId).length && !(opts.mode === 'maintain' && opts.scope === 'all' && t.dependsOn.length)) return [];
    var saved = db.tasks.map(function (x) { return [x, x.startOn, x.dueOn]; });
    var delta = shiftDelta(t, patch);
    var out = [];
    batchDepth++;
    try {
      if ('startOn' in patch) t.startOn = patch.startOn;
      if ('dueOn' in patch) t.dueOn = patch.dueOn;
      autoSchedule(taskId, delta, opts);
      saved.forEach(function (s) {
        var x = s[0];
        if (x === t || (x.startOn === s[1] && x.dueOn === s[2])) return;
        out.push({ id: x.id, name: x.name, from: [s[1], s[2]], to: [x.startOn, x.dueOn] });
      });
    } finally {
      saved.forEach(function (s) { s[0].startOn = s[1]; s[0].dueOn = s[2]; });
      batchDepth--;
      dropIndex();
    }
    return out;
  }
  function applyDates(taskId, patch, shift) {
    var t = task(taskId);
    if (!t || !mayWriteTask(taskId)) return 0;          // M2 รอบสอง — เดิมงานถูกปฏิเสธแต่งานที่รออยู่ยังถูกดันตาม
    var opts = depShiftOf(taskId), delta = shiftDelta(t, patch), n = 0;
    batch('เปลี่ยนวัน', null, function () {
      updateTask(taskId, patch);
      if (shift) n = autoSchedule(taskId, delta, opts).length;
    });
    return n;
  }

  /* ====================== 3c ส่วนที่ 2 — หน้าเอกสาร เวลา สูตร อ้างอิง ตรวจรูป ======================
   *   page = { id:'pg_…', title, icon, body (มาร์กดาวน์ย่อแบบบล็อก), imgs:[{ id:'im_…', name, url, bytes }],
   *            comments:[{ id, quote, text, by, at, resolved, replies:[{ id, by, at, text }] }],
   *            versions:[{ at, by, title, body }] (≤ 20 ล่าสุด), by, at, editedBy, editedAt, vAt }
   *   project.pages[]  หน้าของโปรเจกต์ (≤ 50)     db.pages[]  หน้าเดี่ยว + { owner, private, notepad }
   *   สมุดโน้ตส่วนตัว = หน้า private ของเจ้าของ notepad: true (ย้ายจาก personal.notepad ตอนโหลด)
   *   task.estimate  นาทีที่ประมาณ | null   task.time[]  { id, userId, date, minutes, note, billable: null, category: null }
   *   db.timers      { userId: { taskId, start } } นาฬิกาจับเวลาที่เดินอยู่ คนละหนึ่งตัว
   *   field.type 'formula' { expr (รหัสฟิลด์ใน {…}), out: number|date, format }  คำนวณตอนอ่าน ไม่เก็บค่าในงาน
   *   field.type 'ref'     { kinds: [task, project, portfolio] }  ค่า = [รหัส t_/p_/pf_ (g_ สำรองให้เป้าหมาย 4a)]
   *   attachment.pins[]    { n, x, y (0..1), text, taskId (งานย่อย), by, at } */
  var PAGE_MAX = 50, PAGE_VERSIONS = 20, PAGE_IMG_BYTES = 500 * 1024, PAGE_IMGS = 20, VERSION_GAP_MS = 10 * 60 * 1000;

  function migrate3cPart2(d) {
    d.pages = Array.isArray(d.pages) ? d.pages.filter(function (x) { return x && x.id; }) : [];
    d.pages.forEach(normalizePage);
    d.projects.forEach(function (p) {
      p.pages = Array.isArray(p.pages) ? p.pages.filter(function (x) { return x && x.id; }) : [];
      p.pages.forEach(normalizePage);
    });
    d.timers = isObj(d.timers) ? d.timers : {};
    d.tasks.forEach(function (t) {
      if (!('estimate' in t)) t.estimate = null;
      t.time = Array.isArray(t.time) ? t.time.filter(function (e) { return e && e.id; }) : [];
      (t.attachments || []).forEach(function (a) { if (a.pins && !Array.isArray(a.pins)) a.pins = []; });
    });
    /* สมุดโน้ตข้อความล้วนแบบเดิม (2a) กลายเป็นหน้าเอกสารส่วนตัวของเจ้าของ ทำครั้งเดียว แล้วล้างข้อความเดิม */
    Object.keys(d.personal || {}).forEach(function (uid0) {
      var per = d.personal[uid0];
      if (!per || typeof per.notepad !== 'string' || !per.notepad.trim()) return;
      var has = d.pages.filter(function (x) { return x.notepad && x.owner === uid0; })[0];
      if (has) { if (!has.body) has.body = per.notepad; }
      else d.pages.push(normalizePage({ id: 'pg_np_' + uid0, title: 'สมุดโน้ตส่วนตัว', body: per.notepad,
        owner: uid0, private: true, notepad: true, by: uid0, at: new Date().toISOString() }));
      per.notepad = '';
    });
  }

  function normalizePage(x) {
    x.title = String(x.title || '').slice(0, 200);
    x.icon = String(x.icon || '📄').slice(0, 4);
    x.body = String(x.body || '');
    /* ตรวจเทคนิค D8 — รูปที่อัปขึ้น SharePoint แล้วมี driveItemId (url เป็นลิงก์ไดรฟ์ ไม่ใช่ data:) ต้องเก็บไว้ด้วย
     * เดิมกรองเหลือแค่ data: รูปในหน้าเอกสารจึงหายทุกครั้งที่โหลดในโหมดทีม */
    x.imgs = Array.isArray(x.imgs) ? x.imgs.filter(function (i) {
      return i && i.id && (!!i.driveItemId || /^data:image\//.test(i.url || ''));
    }) : [];
    x.comments = Array.isArray(x.comments) ? x.comments.filter(function (c) { return c && c.id; }) : [];
    x.comments.forEach(function (c) { c.replies = Array.isArray(c.replies) ? c.replies : []; c.resolved = !!c.resolved; });
    x.versions = Array.isArray(x.versions) ? x.versions.slice(-PAGE_VERSIONS) : [];
    return x;
  }

  /* ---------- หน้าเอกสาร ---------- */
  function pageLoc(id) {
    var i = (db.pages || []).filter(function (x) { return x.id === id; })[0];
    if (i) return { page: i, project: null };
    for (var k = 0; k < db.projects.length; k++) {
      var pg = (db.projects[k].pages || []).filter(function (x) { return x.id === id; })[0];
      if (pg) return { page: pg, project: db.projects[k] };
    }
    return null;
  }
  function canSeePage(id) {
    var l = pageLoc(id);
    if (!l) return false;
    if (l.project) return !!projectAccess(l.project.id);
    return orgPageSeen(l.page);
  }
  /* หน้าเดี่ยวที่แชร์ทั้งองค์กร: บุคคลภายนอกไม่ใช่คนในองค์กร เห็นเฉพาะหน้าที่ตัวเองสร้าง (docs/ASANA-PARITY.md — เห็นเฉพาะที่ถูกเชิญ)
   * เดิมอ่าน แก้ และลบหน้านโยบายขององค์กรได้ ทั้งที่ไม่ได้อยู่โปรเจกต์ไหนเลย */
  function orgPageSeen(x) { return x.owner === db.currentUserId || (!x.private && role() !== 'guest'); }
  function canEditPage(id) {
    var l = pageLoc(id);
    if (!l || !canSeePage(id) || !isActive()) return false;
    if (l.project) return can('write') && canInProject(l.project.id, 'edit');
    if (l.page.private) return l.page.owner === db.currentUserId;
    return can('write');
  }
  function canCommentPage(id) {
    var l = pageLoc(id);
    if (!l || !canSeePage(id) || !isActive()) return false;
    return l.project ? canInProject(l.project.id, 'comment') : (l.page.private ? l.page.owner === db.currentUserId : true);
  }
  function projectPages(pid) { var p = project(pid); return ((p && p.pages) || []).slice(); }
  /** หน้าเดี่ยวที่คนนี้เห็น (ไม่รวมสมุดโน้ต) */
  function myPages() {
    return (db.pages || []).filter(function (x) { return !x.notepad && orgPageSeen(x); });
  }
  /* Sprint 3 — หน้าของโปรเจกต์ที่คนนี้เห็นทั้งหมด (ไว้แสดงในรายการหน้ารวม พร้อมป้ายโปรเจกต์) */
  function visibleProjectPages() {
    var out = [];
    visibleProjects().forEach(function (p) { (p.pages || []).forEach(function (pg) { out.push(pg); }); });
    return out;
  }
  /** ย้ายหน้าเดี่ยวเข้าโปรเจกต์ (หน้าที่เคยเป็นส่วนตัวกลายเป็นของโปรเจกต์ ต้องผ่านด่านสิทธิ์แก้ทั้งหน้าและโปรเจกต์) */
  function movePageToProject(id, projectId) {
    var l = pageLoc(id), p = project(projectId);
    if (!l || l.project || l.page.notepad || !p) return false;
    if (!canEditPage(id) || !can('write') || !canInProject(projectId, 'edit')) return false;
    if ((p.pages || []).length >= PAGE_MAX) return false;
    snapshot('ย้ายหน้าเข้าโปรเจกต์');
    db.pages = db.pages.filter(function (x) { return x !== l.page; });
    delete l.page.owner;
    l.page.private = false;
    p.pages = p.pages || [];
    p.pages.push(l.page);
    audit('page.move', l.page.title || '—', p.name);
    commit();
    return true;
  }

  function notepadPage(userId) {
    userId = userId || db.currentUserId;
    return (db.pages || []).filter(function (x) { return x.notepad && x.owner === userId; })[0] || null;
  }
  /** สร้างหน้าสมุดโน้ตของคนนี้ถ้ายังไม่มี (ไม่ลงจุดย้อนกลับ) */
  function ensureNotepadPage() {
    var me0 = db.currentUserId;
    if (!me0 || !user(me0) || notepadPage(me0)) return notepadPage(me0);
    db.pages = db.pages || [];
    var x = normalizePage({ id: 'pg_np_' + me0, title: 'สมุดโน้ตส่วนตัว', owner: me0, private: true, notepad: true,
      by: me0, at: new Date().toISOString() });
    db.pages.push(x);
    commit();
    return x;
  }

  function createPage(pid, o) {
    o = o || {};
    var p = pid ? project(pid) : null;
    if (pid && (!p || !can('write') || !canInProject(pid, 'edit'))) return null;
    if (!pid && !isActive()) return null;
    var list = p ? (p.pages = p.pages || []) : (db.pages = db.pages || []);
    if (list.filter(function (x) { return !x.notepad; }).length >= PAGE_MAX * (p ? 1 : 4)) return null;
    snapshot('สร้างหน้า');
    var x = normalizePage({ id: uid('pg'), title: String(o.title || '').trim().slice(0, 200), icon: o.icon || '📄',
      body: o.body || '', by: db.currentUserId, at: new Date().toISOString() });
    if (!p) { x.owner = db.currentUserId; x.private = !!o.private; }
    list.push(x);
    commit();
    return x;
  }

  /** บันทึกเนื้อหา — ไม่ลงจุดย้อนกลับทุกครั้งที่พิมพ์ ใช้ประวัติเวอร์ชันแทน
   *  เก็บเวอร์ชันเดิมเมื่อห่างจากครั้งก่อนเกิน 10 นาทีหรือคนแก้เปลี่ยน */
  function savePage(id, patch) {
    var l = pageLoc(id);
    if (!l || !canEditPage(id)) return false;
    var x = l.page;
    var title = 'title' in patch ? String(patch.title || '').slice(0, 200) : x.title;
    var body = 'body' in patch ? String(patch.body || '').slice(0, 200000) : x.body;
    if (title === x.title && body === x.body) return false;
    var now = Date.now();
    var by = x.editedBy || x.by;
    if (x.body !== body && (x.body || x.title) && (!x.vAt || now - Date.parse(x.vAt) > VERSION_GAP_MS || by !== db.currentUserId)) {
      x.versions.push({ at: x.editedAt || x.at, by: by, title: x.title, body: x.body });
      if (x.versions.length > PAGE_VERSIONS) x.versions = x.versions.slice(-PAGE_VERSIONS);
      x.vAt = new Date(now).toISOString();
    }
    var was = parseMentions(x.body);
    var now2 = parseMentions(body).filter(function (u) { return was.indexOf(u) < 0; });
    x.title = title; x.body = body;
    x.editedBy = db.currentUserId; x.editedAt = new Date(now).toISOString();
    pageSeq[id] = ++editSeq;
    if (now2.length && !x.private) notifyOnly(null, now2, 'พูดถึงคุณในหน้า “{t}”', 'mention', { t: title || L('ไม่มีชื่อ') }, false,
      { projectId: l.project ? l.project.id : null, route: 'page:' + id });
    commit();
    return true;
  }
  function restorePageVersion(id, idx) {
    var l = pageLoc(id);
    if (!l || !canEditPage(id)) return false;
    var x = l.page, v = x.versions[idx];
    if (!v) return false;
    snapshot('กู้คืนเวอร์ชันของหน้า');
    x.versions.push({ at: x.editedAt || x.at, by: x.editedBy || x.by, title: x.title, body: x.body });
    if (x.versions.length > PAGE_VERSIONS) x.versions = x.versions.slice(-PAGE_VERSIONS);
    x.title = v.title; x.body = v.body;
    x.editedBy = db.currentUserId; x.editedAt = new Date().toISOString(); x.vAt = x.editedAt;
    commit();
    return true;
  }
  function deletePage(id) {
    var l = pageLoc(id);
    if (!l || !canEditPage(id) || l.page.notepad) return false;
    snapshot('ลบหน้า');
    if (l.project) l.project.pages = l.project.pages.filter(function (x) { return x.id !== id; });
    else db.pages = db.pages.filter(function (x) { return x.id !== id; });
    commit();
    return true;
  }
  function setPagePrivate(id, on) {
    var l = pageLoc(id);
    if (!l || l.project || l.page.notepad || l.page.owner !== db.currentUserId) return false;
    snapshot(on ? 'ทำหน้าเป็นส่วนตัว' : 'แชร์หน้าให้ทั้งองค์กร');
    l.page.private = !!on;
    commit();
    return true;
  }
  /** เก็บรูปลงหน้า ไม่ commit — ตัวแก้ไขแทรกรูปแล้วบันทึกพร้อมเนื้อหาเอง (ไม่งั้นหน้าวาดใหม่กลางการแทรก) */
  function addPageImage(id, name, dataUri, meta) {
    var l = pageLoc(id);
    if (!l || !canEditPage(id)) return null;
    if (meta && meta.driveItemId) {           // 4b — รูปที่อัปขึ้น SharePoint/OneDrive แล้ว
      if (l.page.imgs.length >= PAGE_IMGS) return null;
      var rim = withRemote({ id: uid('im'), name: String(name || '').slice(0, 120), bytes: meta.size || null, mime: meta.mime || null }, meta);
      l.page.imgs.push(rim);
      return { id: rim.id, url: attImgSrc(rim) };
    }
    if (!/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(dataUri || '')) return null;
    var bytes = Math.round((dataUri.length - dataUri.indexOf(',') - 1) * 0.75);
    if (bytes > PAGE_IMG_BYTES || l.page.imgs.length >= PAGE_IMGS) return null;
    var im = { id: uid('im'), name: String(name || '').slice(0, 120), url: dataUri, bytes: bytes };
    l.page.imgs.push(im);
    return im;
  }
  function pageImgMap(id) {
    var l = pageLoc(id), out = {};
    if (l) l.page.imgs.forEach(function (i) { out[i.id] = attImgSrc(i); });
    return out;
  }

  /* ความเห็นบนข้อความในหน้า */
  function pageComment(id, cid) {
    var l = pageLoc(id);
    return l ? l.page.comments.filter(function (c) { return c.id === cid; })[0] || null : null;
  }
  function pageNotify(l, c, key, extra) {
    var who = [l.page.by].concat(c ? [c.by] : []).concat(c ? c.replies.map(function (r) { return r.by; }) : []).concat(extra || []);
    var uniq = who.filter(function (u, i) { return u && who.indexOf(u) === i; });
    notifyOnly(null, uniq, key, 'comment', { t: l.page.title || L('ไม่มีชื่อ') }, false,
      { projectId: l.project ? l.project.id : null, route: 'page:' + l.page.id });
  }
  function addPageComment(id, quote, text) {
    var l = pageLoc(id);
    if (!l || !canCommentPage(id) || !String(text || '').trim()) return null;
    snapshot('แสดงความเห็นในหน้า');
    var c = { id: uid('pc'), quote: String(quote || '').replace(/\s+/g, ' ').trim().slice(0, 300), text: String(text).trim().slice(0, 5000),
      by: db.currentUserId, at: new Date().toISOString(), resolved: false, replies: [] };
    l.page.comments.push(c);
    pageNotify(l, null, 'แสดงความเห็นในหน้า “{t}”', parseMentions(c.text));
    commit();
    return c;
  }
  function replyPageComment(id, cid, text) {
    var l = pageLoc(id), c = pageComment(id, cid);
    if (!c || !canCommentPage(id) || !String(text || '').trim()) return null;
    snapshot('ตอบความเห็นในหน้า');
    var r = { id: uid('pr'), by: db.currentUserId, at: new Date().toISOString(), text: String(text).trim().slice(0, 5000) };
    c.replies.push(r);
    pageNotify(l, c, 'ตอบความเห็นในหน้า “{t}”', parseMentions(r.text));
    commit();
    return r;
  }
  function resolvePageComment(id, cid, on) {
    var c = pageComment(id, cid);
    if (!c || !canCommentPage(id)) return false;
    snapshot(on ? 'ปิดความเห็นในหน้า' : 'เปิดความเห็นในหน้าอีกครั้ง');
    c.resolved = !!on;
    c.resolvedBy = on ? db.currentUserId : null;
    commit();
    return true;
  }
  function deletePageComment(id, cid) {
    var l = pageLoc(id), c = pageComment(id, cid);
    if (!c || (c.by !== db.currentUserId && !canEditPage(id))) return false;
    snapshot('ลบความเห็นในหน้า');
    l.page.comments = l.page.comments.filter(function (x) { return x !== c; });
    commit();
    return true;
  }

  /* Sprint 1C — เลือกหลายบรรทัดในหน้าเอกสารแล้วกด "สร้างงาน"
   * เดิมรวมทุกบรรทัดเป็นชื่องานเดียว (action item 3 ข้อกลายเป็นงานเดียวยาวเหยียด) แถมเป็นงานส่วนตัวในงานของฉัน
   * ตอนนี้หนึ่งบรรทัดหนึ่งงาน ตัดสัญลักษณ์หัวข้อ/เลขข้อ/ช่องติ๊กออก
   * และถ้าบรรทัดมี @ชื่อ ที่ตรงกับคนในระบบ มอบงานนั้นให้คนนั้นเลย (เอา @ชื่อ ออกจากชื่องาน) */
  var PG_BULLET = /^(?:[-*•·▪◦‣–—+]\s+|\d{1,3}[.)]\s+|\[[ xX✓]?\]\s*|[☐☑✅]\s*)+/;
  function pageTaskLines(raw) {
    var people = orgPeople().filter(function (u) { return u.name; })
      .sort(function (a, b) { return b.name.length - a.name.length; });     // ชื่อยาวก่อน "@มานี" ไม่โดน "@มา" แย่ง
    return String(raw || '').split(/\r?\n/).map(function (line) {
      var src = line.trim();
      var s = src.replace(PG_BULLET, ''), who = null;
      people.some(function (u) {
        var tag = '@' + u.name, at = s.indexOf(tag);
        if (at < 0) return false;
        who = u.id;
        s = s.slice(0, at) + s.slice(at + tag.length);
        return true;
      });
      /* Sprint 3 — บรรทัดจากบันทึกประชุมอย่าง "ส่งสไลด์ @สมชาย ศุกร์" เก็บวันที่ไทยและ @ชื่อสั้นด้วย (ตัวเดียวกับช่องเพิ่มงาน) */
      var qa = quickAdd(s.replace(/\s+/g, ' ').trim(), null);
      return { name: qa.name.slice(0, 300), assigneeId: who || qa.assigneeId || null, dueOn: qa.dueOn || null, src: src };
    }).filter(function (x) { return x.name; }).slice(0, 100);
  }
  /** สร้างงานหลายชิ้นจากหน้าเอกสารในครั้งเดียว (ย้อนกลับได้ทีเดียว) — projectId ว่าง = งานส่วนตัวในงานของฉัน
   *  คืนอาร์เรย์งานเรียงตาม items */
  function tasksFromPage(id, items, projectId, sectionId) {
    var l = pageLoc(id);
    if (!l || !canSeePage(id) || !can('write')) return [];
    var p = projectId ? project(projectId) : null;
    if (projectId && (!p || !canInProject(projectId, 'edit'))) return [];
    var sec = p ? (section(projectId, sectionId) || p.sections[0]) : null;
    if (p && !sec) return [];
    var list = (items || []).filter(function (x) { return x && String(x.name || '').trim(); }).slice(0, 100);
    if (!list.length) return [];
    var url = (global.location ? global.location.origin + global.location.pathname : '') + '#/page/' + id;
    var notes = L('จากหน้า') + ' [' + (l.page.title || L('ไม่มีชื่อ')).replace(/[\[\]]/g, '') + '](' + url + ')';
    snapshot('สร้าง {n} งาน', { n: list.length });
    var out = list.map(function (x) {
      /* งานในโปรเจกต์ที่ไม่มี @ชื่อ ปล่อยว่างไว้ให้ทีมรับ งานส่วนตัวต้องเป็นของเรา ไม่งั้นหาไม่เจอในงานของฉัน */
      var who = x.assigneeId && user(x.assigneeId) ? x.assigneeId : (p ? null : db.currentUserId);
      /* ใส่ผู้รับผิดชอบเป็นผู้ติดตามหลังสร้าง ไม่งั้นเขาได้ทั้ง "สร้างงานนี้" และ "มอบหมายให้คุณ" ซ้ำสองข้อความ */
      var t = createTaskRaw({ name: String(x.name).trim().slice(0, 300), notes: notes, assigneeId: who, dueOn: x.dueOn || null, followers: [] },
        p ? p.id : null, sec ? sec.id : null);
      if (who && t.followers.indexOf(who) < 0) t.followers.push(who);
      if (who && who !== db.currentUserId) notifyOnly(t.id, [who], 'มอบหมายงาน “{t}” ให้คุณ', 'assigned', { t: t.name });
      return t;
    });
    commit();
    return out;
  }

  /* ---------- เวลา ----------
   * รูปแบบรายการเวลา { id, userId, date, minutes, note, billable: null, category: null } — billable/category
   * สำรองให้ไทม์ชีต (4b) นาฬิกาจับเวลาเก็บเวลาเริ่มใน db.timers จึงอยู่รอดหลังรีโหลดและเห็นจากเครื่องอื่น */
  function parseDuration(s) {
    s = String(s == null ? '' : s).trim().toLowerCase();
    if (!s) return null;
    var m = s.match(/^(\d+):(\d{1,2})$/);
    if (m) return +m[1] * 60 + +m[2];
    var h = s.match(/(\d+(?:\.\d+)?)\s*(h|ชม|ชั่วโมง)/), mi = s.match(/(\d+)\s*(m|น|นาที)/);
    if (h || mi) return Math.round((h ? +h[1] * 60 : 0) + (mi ? +mi[1] : 0));
    if (/^\d+(\.\d+)?$/.test(s)) return Math.round(+s * 60);      // ตัวเลขเปล่า = ชั่วโมง
    return null;
  }
  function fmtMinutes(n) {
    if (n === null || n === undefined || isNaN(n)) return '';
    n = Math.round(n);
    var h = Math.floor(n / 60), m = n % 60;
    return h && m ? h + 'h ' + m + 'm' : h ? h + 'h' : m + 'm';
  }
  function taskActualMinutes(t) { return (t.time || []).reduce(function (a, e) { return a + (+e.minutes || 0); }, 0); }
  /** ประมาณ/จริงรวมงานย่อยทุกชั้น { est, act, ownEst, ownAct } (นาที) */
  function timeRollup(t) {
    var out = { est: 0, act: 0, ownEst: t.estimate || 0, ownAct: taskActualMinutes(t), hasEst: t.estimate != null };
    var walk = function (x, guard) {
      out.est += x.estimate || 0;
      out.act += taskActualMinutes(x);
      if (x.estimate != null) out.hasEst = true;
      if (guard < 6) subtasks(x.id).forEach(function (s) { walk(s, guard + 1); });
    };
    walk(t, 0);
    return out;
  }
  function setEstimate(taskId, minutes) {
    var t = task(taskId);
    if (!t) return false;
    var v = minutes === null || minutes === '' || isNaN(minutes) ? null : Math.max(0, Math.round(minutes));
    if (v === (t.estimate == null ? null : t.estimate)) return false;
    if (!mayWriteTask(taskId)) return false;             // M2 รอบสอง — NEEDS tt-est/est-open (write:task)
    snapshot('ตั้งเวลาประมาณ');
    t.estimate = v;
    log(taskId, v == null ? 'ล้างเวลาประมาณ' : 'ตั้งเวลาประมาณเป็น {v}', { v: fmtMinutes(v) });
    commit();
    return true;
  }
  function addTimeEntry(taskId, e) {
    var t = task(taskId);
    var mins = Math.round(+(e && e.minutes) || 0);
    if (!t || mins <= 0) return null;
    /* M2 รอบสอง — บันทึกเวลา = แสดงความเห็นได้ (NEEDS tt-save) · ลงเวลาแทนคนอื่นได้เฉพาะผู้ดูแลระบบ */
    if (!mayCommentTask(taskId)) return null;
    var who0 = (e.userId && user(e.userId) && (e.userId === db.currentUserId || trusted() || isAdmin())) ? e.userId : db.currentUserId;
    var day0 = /^\d{4}-\d\d-\d\d$/.test(e.date || '') ? e.date : today();
    if (tsLocked(who0, day0)) return null;           // 4b — สัปดาห์ที่ส่ง/อนุมัติไทม์ชีตแล้วถูกล็อก
    snapshot('บันทึกเวลา');
    var x = { id: uid('te'), userId: who0, date: day0, minutes: Math.min(mins, 24 * 60 * 7),
      note: String(e.note || '').slice(0, 500), billable: e.billable == null ? null : !!e.billable,
      category: e.category ? String(e.category).slice(0, 60) : null };
    t.time = t.time || [];
    t.time.push(x);
    log(taskId, 'บันทึกเวลา {v}', { v: fmtMinutes(x.minutes) });
    autoFire('timelog', taskId, { minutes: x.minutes, billable: x.billable });
    commit();
    return x;
  }
  function deleteTimeEntry(taskId, entryId) {
    var t = task(taskId);
    var e = t && (t.time || []).filter(function (x) { return x.id === entryId; })[0];
    if (!e || (e.userId !== db.currentUserId && !can('write', taskId))) return false;
    if (tsLocked(e.userId, e.date)) return false;
    snapshot('ลบรายการเวลา');
    t.time = t.time.filter(function (x) { return x !== e; });
    commit();
    return true;
  }
  function runningTimer(userId) {
    var x = (db.timers || {})[userId || db.currentUserId];
    return x && task(x.taskId) ? x : null;
  }
  function startTimer(taskId) {
    if (!task(taskId) || !mayCommentTask(taskId)) return false;   // M2 รอบสอง — NEEDS timer-start (comment)
    var cur = runningTimer();
    if (cur && cur.taskId === taskId) return false;
    batch('เริ่มจับเวลา', null, function () {
      if (cur) stopTimerRaw();
      db.timers = db.timers || {};
      db.timers[db.currentUserId] = { taskId: taskId, start: new Date().toISOString() };
    });
    return true;
  }
  function stopTimerRaw() {
    var cur = runningTimer();
    delete db.timers[db.currentUserId];
    if (!cur) return null;
    var mins = Math.max(1, Math.round((Date.now() - Date.parse(cur.start)) / 60000));
    return addTimeEntry(cur.taskId, { minutes: mins, date: String(cur.start).slice(0, 10) === today() ? today() : today(), note: '' });
  }
  function stopTimer() {
    if (!runningTimer() && !(db.timers || {})[db.currentUserId]) return null;
    var out = null;
    batch('หยุดจับเวลา', null, function () { out = stopTimerRaw(); });
    return out;
  }
  function discardTimer() {
    if (!(db.timers || {})[db.currentUserId]) return false;
    snapshot('ทิ้งเวลาที่จับ');
    delete db.timers[db.currentUserId];
    commit();
    return true;
  }
  /** รายการเวลาทั้งโปรเจกต์ (รวมงานย่อย) เป็น CSV */
  function projectTimeCsv(pid) {
    var p = project(pid);
    if (!p) return '';
    var rows = [['date', 'user', 'task', 'task_id', 'minutes', 'hours', 'note', 'billable', 'category', 'project'].join(',')];
    var walk = function (t) {
      if (!canSeeTask(t.id)) return;
      (t.time || []).forEach(function (e) {
        var u = user(e.userId);
        rows.push([e.date, u ? u.name : e.userId, t.name, t.id, e.minutes, (e.minutes / 60).toFixed(2), e.note || '',
          e.billable == null ? '' : e.billable, e.category || '', p.name].map(csvCell).join(','));
      });
      subtasks(t.id).forEach(walk);
    };
    tasksInProject(pid).forEach(function (x) { walk(x.task); });
    return '﻿' + rows.join('\r\n');
  }

  /* ---------- ฟิลด์สูตร ----------
   * ไวยากรณ์: ตัวเลข  + − × ÷ ( )  {ฟิลด์}  ฟังก์ชัน DateAdd(วันที่, n) DateSubtract(วันที่, n) Today()
   *          Rollup(sum|avg|min|max|count, {ฟิลด์}) (งานย่อยชั้นเดียว)  วันที่ − วันที่ = จำนวนวัน
   * เก็บเป็นรหัส {f_…} หรือคีย์ในตัว {due} {start} {created} {completed} {estimate} {actual} แสดงเป็นชื่อตอนแก้
   * คำนวณตอนอ่าน (fieldValue) ไม่เก็บค่าในงาน แคชผลไว้ในดัชนีจนกว่าข้อมูลจะเปลี่ยน */
  var FORMULA_BUILTIN = [['due', 'กำหนดส่ง', 'date'], ['start', 'วันเริ่ม', 'date'], ['created', 'วันที่สร้าง', 'date'],
    ['completed', 'วันที่ทำเสร็จ', 'date'], ['estimate', 'เวลาประมาณ', 'number'], ['actual', 'เวลาจริง', 'number']];
  var FORMULA_FNS = ['DateAdd', 'DateSubtract', 'Today', 'Rollup'];

  function fErr(key, x) { var e = new Error(key); e.p = { x: x }; return e; }
  function fTokens(s) {
    var out = [], i = 0;
    while (i < s.length) {
      var c = s.charAt(i);
      if (/\s/.test(c)) { i++; continue; }
      if (c === '{') {
        var j = s.indexOf('}', i);
        if (j < 0) throw new Error('ปีกกาไม่ครบ');
        out.push({ t: 'ref', v: s.slice(i + 1, j).trim() }); i = j + 1; continue;
      }
      var n = s.slice(i).match(/^\d+(\.\d+)?/);
      if (n) { out.push({ t: 'num', v: +n[0] }); i += n[0].length; continue; }
      var w = s.slice(i).match(/^[A-Za-z]+/);
      if (w) { out.push({ t: 'id', v: w[0] }); i += w[0].length; continue; }
      if ('+-*/(),×÷−'.indexOf(c) >= 0) { out.push({ t: 'op', v: c === '×' ? '*' : c === '÷' ? '/' : c === '−' ? '-' : c }); i++; continue; }
      throw fErr('อ่านไม่ออกตรง “{x}”', c);
    }
    return out;
  }
  function fParse(tokens) {
    var k = 0;
    function peek() { return tokens[k]; }
    function eat(v) { var x = tokens[k]; if (!x || (v && x.v !== v)) throw new Error('ไวยากรณ์ไม่ถูกต้อง'); k++; return x; }
    function expr() {
      var a = term();
      while (peek() && (peek().v === '+' || peek().v === '-')) { var op = eat().v; a = { op: op, a: a, b: term() }; }
      return a;
    }
    function term() {
      var a = factor();
      while (peek() && (peek().v === '*' || peek().v === '/')) { var op = eat().v; a = { op: op, a: a, b: factor() }; }
      return a;
    }
    function factor() {
      var x = peek();
      if (!x) throw new Error('สูตรไม่ครบ');
      if (x.v === '-') { eat(); return { op: 'neg', a: factor() }; }
      if (x.v === '(') { eat('('); var e = expr(); eat(')'); return e; }
      if (x.t === 'num') { eat(); return { num: x.v }; }
      if (x.t === 'ref') { eat(); return { ref: x.v }; }
      if (x.t === 'id') {
        eat();
        var fn = FORMULA_FNS.filter(function (f) { return f.toLowerCase() === x.v.toLowerCase(); })[0];
        if (!fn) throw fErr('ไม่รู้จักฟังก์ชัน {x}', x.v);
        eat('(');
        var args = [];
        if (peek() && peek().v !== ')') {
          if (fn === 'Rollup') { var agg = eat(); if (agg.t !== 'id') throw new Error('Rollup ต้องระบุ sum avg min max หรือ count'); args.push({ word: agg.v.toLowerCase() }); }
          else args.push(expr());
          while (peek() && peek().v === ',') { eat(','); args.push(expr()); }
        }
        eat(')');
        return { fn: fn, args: args };
      }
      throw new Error('ไวยากรณ์ไม่ถูกต้อง');
    }
    var root = expr();
    if (k < tokens.length) throw new Error('มีส่วนเกินท้ายสูตร');
    return root;
  }
  /** ชนิดผลลัพธ์ number | date (ตรวจตอนบันทึก) */
  function fType(n, refType) {
    if ('num' in n) return 'number';
    if (n.ref) return refType(n.ref);
    if (n.op === 'neg') return 'number';
    if (n.op) {
      var a = fType(n.a, refType), b = fType(n.b, refType);
      if (n.op === '-' && a === 'date' && b === 'date') return 'number';
      if ((n.op === '+' || n.op === '-') && a === 'date' && b === 'number') return 'date';
      if (n.op === '+' && a === 'number' && b === 'date') return 'date';
      if (a === 'date' || b === 'date') throw new Error('ใช้วันที่กับ × ÷ ไม่ได้');
      return 'number';
    }
    if (n.fn === 'Today' || n.fn === 'DateAdd' || n.fn === 'DateSubtract') {
      if (n.fn !== 'Today' && (n.args.length !== 2 || fType(n.args[0], refType) !== 'date')) throw fErr('{x}(วันที่, จำนวนวัน)', n.fn);
      return 'date';
    }
    if (n.fn === 'Rollup') {
      if (n.args.length !== 2 || ['sum', 'avg', 'min', 'max', 'count'].indexOf(n.args[0].word) < 0) throw new Error('Rollup(sum|avg|min|max|count, {ฟิลด์})');
      return 'number';
    }
    return 'number';
  }

  /** แปลงสูตรที่ผู้ใช้พิมพ์ (ชื่อฟิลด์) เป็นสูตรที่เก็บ (รหัส) และตรวจ — คืน { expr, out } หรือ { error } */
  function compileFormula(pid, text, selfId) {
    var p = project(pid);
    var fields = ((p && p.fields) || []);
    var byName = function (nm) {
      var key = String(nm).trim().toLowerCase();
      var b = FORMULA_BUILTIN.filter(function (x) { return x[0] === key || L(x[1]).toLowerCase() === key || x[1] === nm.trim(); })[0];
      if (b) return { id: b[0], type: b[2] };
      var f = fields.filter(function (x) { return x.id === nm.trim() || x.name.trim().toLowerCase() === key; })[0];
      if (!f) return null;
      return { id: f.id, type: f.type === 'date' ? 'date' : f.type === 'formula' ? (f.out || 'number') : 'number', f: f };
    };
    try {
      var toks = fTokens(String(text || ''));
      if (!toks.length) return { error: 'ยังไม่ได้พิมพ์สูตร' };
      toks.forEach(function (tk) {
        if (tk.t !== 'ref') return;
        var r = byName(tk.v);
        if (!r) throw fErr('ไม่พบฟิลด์ {x}', '{' + tk.v + '}');
        if (r.id === selfId) throw new Error('สูตรอ้างถึงตัวเองไม่ได้');
        if (r.f && r.f.type !== 'number' && r.f.type !== 'date' && r.f.type !== 'formula') throw fErr('{x} ไม่ใช่ตัวเลขหรือวันที่', '{' + tk.v + '}');
        tk.v = r.id;
      });
      var tree = fParse(toks);
      var out = fType(tree, function (id) {
        var b = FORMULA_BUILTIN.filter(function (x) { return x[0] === id; })[0];
        if (b) return b[2];
        var f = fields.filter(function (x) { return x.id === id; })[0];
        return f && (f.type === 'date' || (f.type === 'formula' && f.out === 'date')) ? 'date' : 'number';
      });
      var expr = toks.map(function (tk) { return tk.t === 'ref' ? '{' + tk.v + '}' : String(tk.v); }).join(' ')
        .replace(/ \( /g, '(').replace(/ \)/g, ')').replace(/ ,/g, ',').replace(/([A-Za-z]) \(/g, '$1(');
      return { expr: expr, out: out };
    } catch (e) { return { error: e.message, p: e.p || null }; }
  }
  /** สูตรที่เก็บ → ข้อความที่แสดงในช่องแก้ (รหัส → ชื่อ) */
  function formulaText(f) {
    return String((f && f.expr) || '').replace(/\{([^}]+)\}/g, function (m, id) {
      var b = FORMULA_BUILTIN.filter(function (x) { return x[0] === id; })[0];
      if (b) return '{' + L(b[1]) + '}';
      var d = fieldDef(id);
      return '{' + (d ? d.name : id) + '}';
    });
  }

  function formulaDefs() {
    var i = index();
    if (!i.formulas) {
      i.formulas = {}; i.fcache = {}; i.refFields = {};
      db.projects.forEach(function (p) {
        (p.fields || []).forEach(function (f) {
          if (f.type === 'formula') i.formulas[f.id] = f;
          if (f.type === 'ref') i.refFields[f.id] = f;
        });
      });
    }
    return i;
  }
  function fRefValue(t, id, depth) {
    switch (id) {
      case 'due': return t.dueOn || null;
      case 'start': return t.startOn || null;
      case 'created': return t.createdAt ? dayOf(t.createdAt) : null;
      case 'completed': return t.completedAt ? dayOf(t.completedAt) : null;
      case 'estimate': var tr = timeRollup(t); return tr.hasEst ? Math.round(tr.est / 6) / 10 : null;
      case 'actual': return Math.round(timeRollup(t).act / 6) / 10;
    }
    var fi = formulaDefs();
    if (fi.formulas[id]) return depth > 4 ? null : evalFormula(fi.formulas[id], t, depth + 1);
    var row = index().fvByTask[t.id], fv = row && row[id];
    var v = fv ? fv.value : null;
    return v === '' ? null : v;
  }
  function fEval(n, t, depth) {
    if ('num' in n) return n.num;
    if (n.ref) return fRefValue(t, n.ref, depth);
    if (n.op === 'neg') { var x = fEval(n.a, t, depth); return x == null ? null : -x; }
    if (n.op) {
      var a = fEval(n.a, t, depth), b = fEval(n.b, t, depth);
      if (a == null || b == null) return null;
      var da = typeof a === 'string', dbb = typeof b === 'string';
      if (n.op === '-' && da && dbb) return daysBetween(b, a);
      if ((n.op === '+' || n.op === '-') && da && !dbb) return addDays(a, Math.round(n.op === '+' ? +b : -b));
      if (n.op === '+' && !da && dbb) return addDays(b, Math.round(+a));
      a = +a; b = +b;
      if (n.op === '+') return a + b;
      if (n.op === '-') return a - b;
      if (n.op === '*') return a * b;
      if (n.op === '/') return b === 0 ? null : a / b;
    }
    if (n.fn === 'Today') return today();
    if (n.fn === 'DateAdd' || n.fn === 'DateSubtract') {
      var d = fEval(n.args[0], t, depth), k = fEval(n.args[1], t, depth);
      if (d == null || k == null) return null;
      return addDays(d, Math.round(n.fn === 'DateAdd' ? +k : -k));
    }
    if (n.fn === 'Rollup') {
      var vals = subtasks(t.id).map(function (s) { return fEval(n.args[1], s, depth); })
        .filter(function (v) { return v !== null && v !== undefined && !isNaN(+v); }).map(Number);
      var w = n.args[0].word;
      if (w === 'count') return vals.length;
      if (!vals.length) return null;
      if (w === 'avg') return vals.reduce(function (p, q) { return p + q; }, 0) / vals.length;
      if (w === 'min') return Math.min.apply(null, vals);
      if (w === 'max') return Math.max.apply(null, vals);
      return vals.reduce(function (p, q) { return p + q; }, 0);
    }
    return null;
  }
  function evalFormula(f, t, depth) {
    var fi = formulaDefs();
    var key = t.id + '|' + f.id;
    if (key in fi.fcache) return fi.fcache[key];
    fi.fcache[key] = null;          // กันวนระหว่างคำนวณ
    var v = null;
    try {
      if (!f._tree || f._src !== f.expr) {
        Object.defineProperty(f, '_tree', { value: fParse(fTokens(f.expr || '')), writable: true, enumerable: false, configurable: true });
        Object.defineProperty(f, '_src', { value: f.expr, writable: true, enumerable: false, configurable: true });
      }
      v = fEval(f._tree, t, depth || 0);
    } catch (e) { v = null; }
    if (typeof v === 'number') v = isFinite(v) ? Math.round(v * 10000) / 10000 : null;
    fi.fcache[key] = v;
    return v;
  }

  /* ---------- ฟิลด์อ้างอิง ---------- */
  var REF_KINDS = [['task', 'งาน'], ['project', 'โปรเจกต์'], ['portfolio', 'พอร์ตโฟลิโอ'], ['goal', 'เป้าหมาย']];
  function refItem(id) {
    if (/^t_/.test(id)) { var t = task(id); return t && canSeeTask(id) ? { id: id, kind: 'task', name: t.name, done: t.completed } : null; }
    if (/^p_/.test(id)) { var p = project(id); return p && projectAccess(id) ? { id: id, kind: 'project', name: p.name, color: p.color } : null; }
    if (/^pf_/.test(id)) { var f = portfolio(id); return f ? { id: id, kind: 'portfolio', name: f.name, color: f.color } : null; }
    if (/^g_/.test(id)) { var g = goal(id); return g && canSeeGoal(id) ? { id: id, kind: 'goal', name: g.name, color: '#37c5ab' } : null; }
    return null;
  }
  function refNames(v) {
    return [].concat(v || []).map(refItem).filter(Boolean).map(function (x) { return x.name; }).join(', ');
  }
  function refSearch(f, q) {
    var ql = String(q || '').toLowerCase().trim(), kinds = (f && f.kinds && f.kinds.length) ? f.kinds : ['task', 'project', 'portfolio', 'goal'];
    var out = [];
    /* 4a — เป้าหมายขึ้นก่อน (มีไม่มาก) */
    if (kinds.indexOf('goal') >= 0) visibleGoals().forEach(function (g) {
      if (!ql || g.name.toLowerCase().indexOf(ql) >= 0) out.push({ id: g.id, kind: 'goal', name: g.name, color: '#37c5ab' });
    });
    if (kinds.indexOf('project') >= 0) visibleProjects().forEach(function (p) {
      if (!ql || p.name.toLowerCase().indexOf(ql) >= 0) out.push({ id: p.id, kind: 'project', name: p.name, color: p.color });
    });
    if (kinds.indexOf('portfolio') >= 0) portfolios().forEach(function (pf) {
      if (!ql || pf.name.toLowerCase().indexOf(ql) >= 0) out.push({ id: pf.id, kind: 'portfolio', name: pf.name, color: pf.color });
    });
    if (kinds.indexOf('task') >= 0 && ql) {
      for (var i = 0; i < db.tasks.length && out.length < 40; i++) {
        var t = db.tasks[i];
        if (t.name.toLowerCase().indexOf(ql) >= 0 && canSeeTask(t.id)) out.push({ id: t.id, kind: 'task', name: t.name, done: t.completed });
      }
    }
    return out.slice(0, 30);
  }
  function toggleRef(taskId, fieldId, refId) {
    var cur = [].concat(fieldValue(taskId, fieldId) || []);
    var at = cur.indexOf(refId);
    if (at >= 0) cur.splice(at, 1); else cur.push(refId);
    setFieldValue(taskId, fieldId, cur.length ? cur : null);
  }

  /* ---------- ตรวจรูป (หมุดบนรูป → งานย่อย) ---------- */
  function attOf(taskId, attId) {
    var t = task(taskId);
    return t ? (t.attachments || []).filter(function (a) { return a.id === attId; })[0] || null : null;
  }
  function addProofPin(taskId, attId, x, y, text) {
    var a = attOf(taskId, attId);
    text = String(text || '').trim();
    if (!a || !text || !isImageAtt(a)) return null;
    if (!canCreateTask(null, taskId)) return denied('create');   // Sprint 1B — หมุดบนรูปเป็นงานย่อย
    var pin = null;
    batch('ปักหมุดบนรูป', null, function () {
      a.pins = a.pins || [];
      var n = a.pins.reduce(function (m, p) { return Math.max(m, p.n); }, 0) + 1;
      var sub = createTaskRaw({ name: '📍' + n + ' ' + text.slice(0, 200), parentId: taskId,
        notes: L('หมุดที่ {n} บนรูป “{f}”', { n: n, f: a.name }), createdBy: db.currentUserId }, null, null);
      pin = { n: n, x: Math.max(0, Math.min(1, +x || 0)), y: Math.max(0, Math.min(1, +y || 0)), text: text.slice(0, 1000),
        taskId: sub.id, by: db.currentUserId, at: new Date().toISOString() };
      a.pins.push(pin);
      log(taskId, 'ปักหมุดที่ {n} บนรูป “{f}”', { n: n, f: a.name });
    });
    return pin;
  }
  function removeProofPin(taskId, attId, n) {
    var a = attOf(taskId, attId);
    if (!a || !a.pins || !mayWriteTask(taskId)) return false;   // M2 รอบสอง — NEEDS proof-unpin (write:task)
    snapshot('เอาหมุดบนรูปออก');
    a.pins = a.pins.filter(function (p) { return p.n !== n; });
    commit();
    return true;
  }

  /* ---------- เสียบเข้าส่วนที่ 1 (แดชบอร์ด ชนิดฟิลด์ สำเนา/เทมเพลต) ---------- */
  var DASH_Y_EXTRA = [['est', 'เวลาประมาณ (ชม.)'], ['actual', 'เวลาจริง (ชม.)']];
  fieldKindHook = function (f) {
    if (f.type === 'formula') return f.out === 'date' ? 'date' : 'number';
    if (f.type === 'ref') return 'text';
    return null;
  };
  yHook = function (t, y) {
    if (y === 'est') return timeRollup(t).est / 60;
    if (y === 'actual') return timeRollup(t).act / 60;
    return undefined;
  };
  renewHook = function (p) {
    (p.pages || []).forEach(function (pg) {
      pg.id = uid('pg'); pg.comments = []; pg.versions = []; pg.vAt = null;
      pg.by = db.currentUserId; pg.at = new Date().toISOString(); pg.editedBy = null; pg.editedAt = null;
    });
  };
  remapHook = function (p, idMap) {
    (p.fields || []).forEach(function (f) { if (f.type === 'formula' && f.expr) f.expr = remapJson(f.expr, idMap); });
  };
  captureHook = {
    capture: function (p, data) {
      data.pages = (p.pages || []).map(function (pg) {
        return { id: pg.id, title: pg.title, icon: pg.icon, body: pg.body, imgs: clone(pg.imgs || []) };
      });
    },
    use: function (p, d) { p.pages = (d.pages || []).map(function (pg) { return normalizePage(clone(pg)); }); }
  };

  /* ====================== 4a — ทีม พอร์ตโฟลิโอแบบซ้อน (ส่วนที่ 1) ======================
   *   db.teams[]  { id:'tm_…', name, desc, color, icon, privacy: public|request|private,
   *                 members: [{u, role: admin|member}], requests: [{u, at}], pins: [p_…|pf_…],
   *                 resources: [{id, name, url, by, at}], messages: [ประกาศแบบเดียวกับโปรเจกต์], by, at }
   *   project.teams[]  [{ id: teamId, access: admin|edit|comment|view }] — สมาชิกทีมได้สิทธิ์นี้ (บวกเพิ่ม)
   *   portfolio.portfolioIds[]  พอร์ตโฟลิโอย่อย (ห้ามวน)   fields[] { id:'pff_…', name, type, options, format, src, fn }
   *   portfolio.values { itemId: { fieldId: ค่า } }  views[] { id:'pv_…', name, view }  defaultTab  messages[]
   *   personal.pfv { pfId: view }  มุมมองที่ทำงานอยู่ของแต่ละคน */
  var TEAM_PRIVACY = [
    { id: 'public',  label: 'สาธารณะ',        desc: 'ทุกคนในองค์กรเห็นและเข้าร่วมได้เอง' },
    { id: 'request', label: 'ต้องขอเข้าร่วม',  desc: 'ทุกคนเห็นทีม แต่ต้องให้ผู้ดูแลทีมอนุมัติก่อน' },
    { id: 'private', label: 'ส่วนตัว',         desc: 'เห็นเฉพาะสมาชิก เข้าได้เมื่อถูกเชิญเท่านั้น' }
  ];
  var TEAM_RES_MAX = 30, TEAM_PIN_MAX = 20;

  function normalizeMsgs(list) {
    return (Array.isArray(list) ? list : []).filter(function (m) { return m && m.id; }).map(function (m) {
      m.replies = Array.isArray(m.replies) ? m.replies.filter(function (r) { return r && r.id; }) : [];
      m.followers = Array.isArray(m.followers) ? m.followers : (m.by ? [m.by] : []);
      m.atts = Array.isArray(m.atts) ? m.atts : [];
      return m;
    });
  }
  function normalizeTeam(t) {
    t.name = String(t.name || 'ทีม');
    t.desc = typeof t.desc === 'string' ? t.desc : '';
    t.color = t.color || PALETTE[0];
    t.icon = t.icon || '👥';
    if (['public', 'request', 'private'].indexOf(t.privacy) < 0) t.privacy = 'public';
    var seen = {};
    t.members = (Array.isArray(t.members) ? t.members : []).filter(function (m) {
      if (!m || !m.u || seen[m.u]) return false;
      seen[m.u] = true;
      if (m.role !== 'admin') m.role = 'member';
      return true;
    });
    t.requests = (Array.isArray(t.requests) ? t.requests : []).filter(function (r) { return r && r.u && !seen[r.u]; });
    t.pins = Array.isArray(t.pins) ? t.pins.filter(function (x) { return typeof x === 'string'; }) : [];
    t.resources = Array.isArray(t.resources) ? t.resources.filter(function (r) { return r && r.id; }) : [];
    t.messages = normalizeMsgs(t.messages);
    return t;
  }
  function normalizePortfolio(f) {
    f.projectIds = Array.isArray(f.projectIds) ? f.projectIds : [];
    f.portfolioIds = Array.isArray(f.portfolioIds) ? f.portfolioIds.filter(function (x) { return x !== f.id; }) : [];
    f.fields = Array.isArray(f.fields) ? f.fields.filter(function (x) { return x && x.id; }) : [];
    f.fields.forEach(function (x) {
      if (PF_FIELD_TYPES.indexOf(x.type) < 0) x.type = 'text';
      if (x.type === 'select') x.options = normalizeOptions(x.options || []);
      if (x.type === 'rollup' && ROLLUP_FNS.indexOf(x.fn) < 0) x.fn = 'sum';
      if (!('format' in x)) x.format = null;
    });
    f.values = isObj(f.values) ? f.values : {};
    f.views = Array.isArray(f.views) ? f.views.filter(function (v) { return v && v.id; }) : [];
    f.views.forEach(function (v) { v.view = pfFillView(v.view); if (!v.name) v.name = 'มุมมอง'; });
    if (!('defaultTab' in f) || (f.defaultTab && !f.views.some(function (v) { return v.id === f.defaultTab; }))) f.defaultTab = null;
    f.messages = normalizeMsgs(f.messages);
    f.templateIds = Array.isArray(f.templateIds) ? f.templateIds.filter(function (x) { return typeof x === 'string'; }) : [];
    if (f.archived && !f.archived.at) f.archived = { at: today(), by: null };
    if (!('status' in f)) f.status = null;
    f.statusLog = f.statusLog || [];
    return f;
  }
  function migrate4a(d) {
    d.teams = Array.isArray(d.teams) ? d.teams.filter(function (t) { return t && t.id; }) : [];
    d.teams.forEach(normalizeTeam);
    var tids = {};
    d.teams.forEach(function (t) { tids[t.id] = true; });
    d.projects.forEach(function (p) {
      p.teams = Array.isArray(p.teams) ? p.teams.filter(function (s) { return s && tids[s.id] && ACCESS_RANK[s.access]; }) : [];
    });
    var pfIds = {};
    (d.portfolios || []).forEach(function (f) { pfIds[f.id] = true; });
    (d.portfolios || []).forEach(function (f) {
      normalizePortfolio(f);
      f.portfolioIds = f.portfolioIds.filter(function (x) { return pfIds[x]; });
    });
    if (typeof migrate4aGoals === 'function') migrate4aGoals(d);
  }

  /* ---------- ทีม ---------- */
  function teams() { return db.teams || []; }
  function team(id) { return (db.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function teamRole(tid, userId) {
    var mm = index().teamMem[tid];
    return (mm && mm[userId || db.currentUserId]) || null;
  }
  function isTeamMember(tid, userId) { return !!teamRole(tid, userId); }
  function canSeeTeam(tid) {
    var t = team(tid);
    if (!t || !isActive()) return false;
    if (isAdmin() || isTeamMember(tid)) return true;
    if (role() === 'guest') return false;          // บุคคลภายนอกเห็นเฉพาะทีมที่ถูกเชิญ
    return t.privacy !== 'private';
  }
  function canManageTeam(tid) {
    return !!team(tid) && isActive() && (isAdmin() || teamRole(tid) === 'admin');
  }
  function visibleTeams() { return teams().filter(function (t) { return canSeeTeam(t.id); }); }
  function myTeams(userId) { return teams().filter(function (t) { return isTeamMember(t.id, userId); }); }
  function teamsOfUser(userId) { return myTeams(userId); }

  function createTeam(attrs) {
    attrs = attrs || {};
    if (!can('structure')) return null;
    if (!canCreateTeam()) { denied('create-team'); return null; }     // adm-share E — ค่าเริ่มต้น: เฉพาะผู้ดูแลระบบ
    var name = String(attrs.name || '').trim();
    if (!name) return null;
    snapshot('สร้างทีม');
    db.teams = db.teams || [];
    var t = normalizeTeam({
      id: uid('tm'), name: name.slice(0, 120), desc: String(attrs.desc || '').slice(0, 5000),
      color: attrs.color || PALETTE[db.teams.length % PALETTE.length], icon: attrs.icon || '👥',
      privacy: attrs.privacy, members: [{ u: db.currentUserId, role: 'admin' }],
      by: db.currentUserId, at: new Date().toISOString()
    });
    db.teams.push(t);
    audit('team.create', t.name);
    commit();
    return t;
  }
  function updateTeam(tid, patch) {
    var t = team(tid);
    if (!t || !canManageTeam(tid)) return false;
    snapshot('แก้ทีม');
    ['name', 'desc', 'color', 'icon', 'privacy'].forEach(function (k) {
      if (k in patch && patch[k] !== null && patch[k] !== undefined) t[k] = patch[k];
    });
    normalizeTeam(t);
    if ('privacy' in patch) audit('team.privacy', t.name, patch.privacy);
    commit();
    return true;
  }
  function deleteTeam(tid) {
    var t = team(tid);
    if (!t || !canManageTeam(tid)) return false;
    snapshot('ลบทีม');
    db.teams = db.teams.filter(function (x) { return x.id !== tid; });
    db.projects.forEach(function (p) { p.teams = (p.teams || []).filter(function (s) { return s.id !== tid; }); });
    (db.goals || []).forEach(function (g) { if (g.team === tid) g.team = null; });
    audit('team.delete', t.name);
    commit();
    return true;
  }
  function teamAdminsOf(t) { return t.members.filter(function (m) { return m.role === 'admin'; }).map(function (m) { return m.u; }); }
  /* ตรวจความปลอดภัย H1 — เพิ่มคนเข้าทีม = ให้สิทธิ์ทุกโปรเจกต์ที่แชร์ให้ทีมนั้น
   * โปรเจกต์ปิด/ล็อกที่แชร์ให้ทีม (หรือแชร์ด้วยสิทธิ์ผู้ดูแล) ผู้ดูแลทีมเพิ่มคนได้เฉพาะเมื่อเพิ่มสมาชิกโปรเจกต์นั้นเองได้
   * คืนรายการโปรเจกต์ที่กันไว้ (ว่าง = เพิ่มได้) หน้าจอใช้บอกเหตุผล */
  function teamAddBlockers(tid) {
    if (can('manage')) return [];
    var out = [];
    db.projects.forEach(function (p) {
      var s = (p.teams || []).filter(function (x) { return x.id === tid; })[0];
      if (!s) return;
      var gated = p.visibility === 'private' || p.locked || s.access === 'admin';
      if (gated && (s.access === 'admin' || !canAddMembers(p.id))) out.push(p);
    });
    return out;
  }
  function addTeamMember(tid, userId, roleId) {
    var t = team(tid);
    if (!t || !user(userId) || !canManageTeam(tid)) return false;
    var m = t.members.filter(function (x) { return x.u === userId; })[0];
    if (!m && teamAddBlockers(tid).length) { denied('manage'); return false; }
    snapshot('เพิ่มสมาชิกทีม');
    if (m) m.role = roleId === 'admin' ? 'admin' : 'member';
    else t.members.push({ u: userId, role: roleId === 'admin' ? 'admin' : 'member' });
    t.requests = t.requests.filter(function (r) { return r.u !== userId; });
    notifyOnly(null, [userId], 'เพิ่มคุณเข้าทีม {p}', 'activity', { p: t.name }, false, { route: 'team:' + tid });
    audit('team.member', t.name, (user(userId) || {}).name, null, 'tm:' + tid + '|' + userId);
    commit();
    return true;
  }
  /** เปลี่ยนบทบาทในทีม — ต้องเหลือผู้ดูแลทีมอย่างน้อยหนึ่งคนเสมอ */
  function setTeamRole(tid, userId, roleId) {
    var t = team(tid);
    if (!t || !canManageTeam(tid)) return false;
    var m = t.members.filter(function (x) { return x.u === userId; })[0];
    if (!m) return false;
    if (m.role === 'admin' && roleId !== 'admin' && teamAdminsOf(t).length <= 1) return false;
    snapshot('เปลี่ยนบทบาทในทีม');
    m.role = roleId === 'admin' ? 'admin' : 'member';
    audit('team.role', t.name, '{who} → {v}', { who: (user(userId) || {}).name || userId, v: m.role }, 'tm:' + tid + '|' + userId);   // L5
    commit();
    return true;
  }
  function removeTeamMember(tid, userId) {
    var t = team(tid);
    if (!t) return false;
    var self = userId === db.currentUserId;
    if (!self && !canManageTeam(tid)) return false;
    var m = t.members.filter(function (x) { return x.u === userId; })[0];
    if (!m) return false;
    if (m.role === 'admin' && teamAdminsOf(t).length <= 1) return false;
    snapshot(self ? 'ออกจากทีม' : 'ถอดสมาชิกออกจากทีม');
    t.members = t.members.filter(function (x) { return x.u !== userId; });
    audit('team.member-remove', t.name, (user(userId) || {}).name, null, 'tm:' + tid + '|' + userId);
    commit();
    return true;
  }
  /** เข้าร่วมทีม — สาธารณะเข้าได้เลย ต้องขอ = ส่งคำขอให้ผู้ดูแลทีม ส่วนตัว = ไม่ได้ (ต้องถูกเชิญ)
   *  คืน 'joined' | 'requested' | null */
  function joinTeam(tid) {
    var t = team(tid);
    if (!t || !isActive() || isTeamMember(tid) || role() === 'guest') return null;
    if (t.privacy === 'public') {
      snapshot('เข้าร่วมทีม');
      t.members.push({ u: db.currentUserId, role: 'member' });
      audit('team.join', t.name, null, null, 'tm:' + tid + '|' + db.currentUserId);
      commit();
      return 'joined';
    }
    if (t.privacy === 'request') {
      if (t.requests.some(function (r) { return r.u === db.currentUserId; })) return 'requested';
      snapshot('ขอเข้าร่วมทีม');
      t.requests.push({ u: db.currentUserId, at: new Date().toISOString() });
      notifyOnly(null, teamAdminsOf(t), 'ขอเข้าร่วมทีม {p}', 'activity', { p: t.name }, false, { route: 'team:' + tid });
      commit();
      return 'requested';
    }
    return null;
  }
  function answerTeamRequest(tid, userId, ok) {
    var t = team(tid);
    if (!t || !canManageTeam(tid)) return false;
    if (!t.requests.some(function (r) { return r.u === userId; })) return false;
    if (ok && !t.members.some(function (m) { return m.u === userId; }) && teamAddBlockers(tid).length) { denied('manage'); return false; }   // H1
    snapshot(ok ? 'อนุมัติเข้าทีม' : 'ปฏิเสธคำขอเข้าทีม');
    t.requests = t.requests.filter(function (r) { return r.u !== userId; });
    if (ok && !t.members.some(function (m) { return m.u === userId; })) t.members.push({ u: userId, role: 'member' });
    audit('team.request', t.name, ok ? 'อนุมัติให้ {who} เข้าทีม' : 'ปฏิเสธคำขอของ {who}', { who: (user(userId) || {}).name || userId }, 'tm:' + tid + '|' + userId);   // L5
    notifyOnly(null, [userId], ok ? 'อนุมัติให้คุณเข้าทีม {p}' : 'ปฏิเสธคำขอเข้าทีม {p}', 'activity', { p: t.name }, false, { route: 'team:' + tid });
    commit();
    return true;
  }
  function toggleTeamPin(tid, itemId) {
    var t = team(tid);
    if (!t || !(canManageTeam(tid) || isTeamMember(tid))) return null;
    var at = t.pins.indexOf(itemId);
    if (at < 0 && t.pins.length >= TEAM_PIN_MAX) return null;
    snapshot(at >= 0 ? 'เอาหมุดออกจากทีม' : 'ปักหมุดในทีม');
    if (at >= 0) t.pins.splice(at, 1); else t.pins.push(itemId);
    commit();
    return at < 0;
  }
  function addTeamResource(tid, name, url) {
    var t = team(tid);
    if (!t || !isTeamMember(tid) && !canManageTeam(tid)) return null;
    var u = String(url || '').trim();
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    if (!/^https?:\/\/[^\s]+\.[^\s]+/i.test(u) || t.resources.length >= TEAM_RES_MAX) return null;
    snapshot('เพิ่มทรัพยากรของทีม');
    var r = { id: uid('kr'), name: String(name || u).trim().slice(0, 200) || u, url: u.slice(0, 2000),
      by: db.currentUserId, at: new Date().toISOString() };
    t.resources.push(r);
    commit();
    return r;
  }
  function removeTeamResource(tid, rid) {
    var t = team(tid);
    if (!t || !isTeamMember(tid) && !canManageTeam(tid)) return false;
    snapshot('ลบทรัพยากรของทีม');
    t.resources = t.resources.filter(function (r) { return r.id !== rid; });
    commit();
    return true;
  }
  /** แชร์โปรเจกต์ให้ทีม (access = null ถอดออก) — ต้องแก้โครงสร้างโปรเจกต์นั้นได้ */
  /* ตรวจความปลอดภัย H1 — เดิมแค่ "แก้ไขได้" ก็แชร์ได้ สมาชิกสร้างทีมของตัวเอง แชร์โปรเจกต์ปิดที่ล็อกให้ทีมด้วยสิทธิ์ admin
   * ได้เป็นผู้ดูแลโปรเจกต์แล้วเพิ่มใครก็ได้ ตอนนี้: ต้องเพิ่มสมาชิกโปรเจกต์นั้นได้ (เคารพการล็อก) และให้ "ผู้ดูแล" ผ่านทีมได้เฉพาะผู้ดูแลระบบ
   * (ผู้ดูแลโปรเจกต์ให้ได้ถึง "แก้ไขได้") ทีมที่ได้ admin อยู่แล้วถอด/ลดได้เฉพาะผู้ดูแลระบบเช่นกัน */
  function canShareWithTeam(pid, access) {
    var p = project(pid);
    if (!p || !can('structure')) return false;
    if (can('manage')) return true;
    if (access && (ACCESS_RANK[access] || 0) >= ACCESS_RANK.admin) return false;
    if (canAddMembers(pid)) return true;
    /* เจ้าของโปรเจกต์ (เช่นตอนสร้างโปรเจกต์แล้วเลือกทีม) แชร์ได้ไม่เกินสิทธิ์ของตัวเอง และโปรเจกต์ต้องไม่ล็อก */
    return !p.locked && p.owner === db.currentUserId &&
      (!access || (ACCESS_RANK[access] || 0) <= (ACCESS_RANK[projectAccess(pid)] || 0));
  }
  function shareProjectWithTeam(pid, tid, access) {
    var p = project(pid), t = team(tid);
    if (!p || !t) return false;
    if (access && !ACCESS_RANK[access]) return false;
    if (!canShareWithTeam(pid, access)) return false;
    var cur = (p.teams || []).filter(function (s) { return s.id === tid; })[0];
    if (cur && cur.access === 'admin' && !can('manage')) return false;
    snapshot(access ? 'แชร์โปรเจกต์ให้ทีม' : 'เลิกแชร์โปรเจกต์ให้ทีม');
    p.teams = (p.teams || []).filter(function (s) { return s.id !== tid; });
    if (access) p.teams.push({ id: tid, access: access });
    audit('project.team', p.name, t.name + ' → ' + (access || '—'), null, pid + '|' + tid);
    if (access) {
      notifyOnly(null, t.members.map(function (m) { return m.u; }), 'แชร์โปรเจกต์ {p} ให้ทีมของคุณ', 'activity',
        { p: p.name }, false, { projectId: pid, route: 'p-overview' });
    }
    commit();
    return true;
  }
  function teamsOfProject(pid) {
    var p = project(pid);
    return ((p && p.teams) || []).map(function (s) { return { team: team(s.id), access: s.access }; })
      .filter(function (x) { return x.team; });
  }
  /** โปรเจกต์ที่แชร์ให้ทีมนี้และคนดูเห็นได้ */
  function teamProjects(tid) {
    return db.projects.filter(function (p) {
      return !p.archived && (p.teams || []).some(function (s) { return s.id === tid; }) && projectAccess(p.id);
    });
  }
  /** งานต้นทางทั้งหมดในโปรเจกต์ของทีม (ไม่ซ้ำ) */
  function teamTasks(tid) {
    var seen = {}, out = [];
    teamProjects(tid).forEach(function (p) {
      tasksInProject(p.id).forEach(function (x) {
        if (seen[x.task.id] || !canSeeTask(x.task.id)) return;
        seen[x.task.id] = true;
        out.push(x.task);
      });
    });
    return out;
  }

  /* ---------- ประกาศของโปรเจกต์ / พอร์ตโฟลิโอ / ทีม ---------- */
  function msgHost(id) {
    id = String(id || '');
    if (/^pf_/.test(id)) return portfolio(id);
    if (/^tm_/.test(id)) return team(id);
    return project(id);
  }
  function hostCan(id, need) {
    if (!isActive()) return false;
    if (/^pf_/.test(id)) return !!portfolio(id) && (need === 'view' || can(need === 'comment' ? 'comment' : 'structure'));
    if (/^tm_/.test(id)) {
      if (!team(id) || !canSeeTeam(id)) return false;
      if (need === 'view') return true;
      return can('comment') && (isTeamMember(id) || isAdmin());
    }
    return false;
  }
  function hostWatchers(id) {
    if (/^tm_/.test(id)) {
      var t = team(id);
      return t ? t.members.map(function (m) { return m.u; }).filter(function (u) { return u !== db.currentUserId; }) : [];
    }
    if (/^pf_/.test(id)) {
      var f = portfolio(id);
      return f && f.owner && f.owner !== db.currentUserId ? [f.owner] : [];
    }
    return projectWatchers(id, 'messages');
  }
  function msgNotifExtra(id) {
    if (/^tm_/.test(id)) return { route: 'team:' + id + ':messages' };
    if (/^pf_/.test(id)) return { route: 'portfolio:' + id + ':messages' };
    return { projectId: id };
  }
  /** ชื่อของปลายทางในกล่องแจ้งเตือน (route ของ 4a) */
  function routeLabel(r) {
    var m = /^(team|portfolio|goal):([^:]+)/.exec(String(r || ''));
    if (!m) return null;
    var o = m[1] === 'team' ? team(m[2]) : m[1] === 'portfolio' ? portfolio(m[2]) : (typeof goal === 'function' ? goal(m[2]) : null);
    return o ? o.name : null;
  }

  /* ---------- พอร์ตโฟลิโอซ้อน ---------- */
  var PF_FIELD_TYPES = ['number', 'text', 'select', 'date', 'person', 'rollup'];
  var ROLLUP_FNS = ['sum', 'avg', 'min', 'max', 'count'];
  var PF_FIELD_MAX = 30;

  /** พอร์ตโฟลิโอทั้งหมดที่อยู่ใต้ id (ทุกชั้น ไม่รวมตัวเอง) — กันวนด้วยชุดที่เคยเห็น */
  function pfDescendants(id) {
    var out = {}, stack = [id];
    while (stack.length) {
      var f = portfolio(stack.pop());
      (f ? f.portfolioIds || [] : []).forEach(function (c) {
        if (!out[c] && c !== id) { out[c] = true; stack.push(c); }
      });
    }
    return out;
  }
  function canNestPortfolio(parentId, childId) {
    if (!portfolio(parentId) || !portfolio(childId) || parentId === childId) return false;
    return !pfDescendants(childId)[parentId];        // ลูกต้องไม่ใช่บรรพบุรุษของแม่
  }
  /** ใส่พอร์ตโฟลิโอย่อย — คืน 'cycle' ถ้าจะทำให้วน */
  function addPortfolioToPortfolio(parentId, childId) {
    var f = portfolio(parentId), c = portfolio(childId);
    if (!f || !c || !pfCan()) return false;
    if (!canNestPortfolio(parentId, childId)) return 'cycle';
    if (f.portfolioIds.indexOf(childId) >= 0) return false;
    snapshot('ใส่พอร์ตโฟลิโอย่อย');
    f.portfolioIds.push(childId);
    audit('portfolio.nest', f.name, c.name);
    commit();
    return true;
  }
  function removePortfolioFromPortfolio(parentId, childId) {
    var f = portfolio(parentId);
    if (!f || !pfCan() || f.portfolioIds.indexOf(childId) < 0) return false;
    snapshot('ถอดพอร์ตโฟลิโอย่อย');
    f.portfolioIds = f.portfolioIds.filter(function (x) { return x !== childId; });
    commit();
    return true;
  }
  /** โปรเจกต์ที่เห็นได้ทั้งหมดใต้พอร์ตโฟลิโอนี้ ทุกชั้น ไม่ซ้ำ (4b ใช้เป็นขอบเขตของ workload/รายงาน) */
  function allProjectsUnder(id) {
    var ids = [id].concat(Object.keys(pfDescendants(id))), seen = {}, out = [];
    ids.forEach(function (fid) {
      portfolioProjects(fid).forEach(function (p) { if (!seen[p.id]) { seen[p.id] = true; out.push(p); } });
    });
    return out;
  }
  function hiddenUnder(id) {
    var ids = [id].concat(Object.keys(pfDescendants(id))), seen = {}, n = 0;
    ids.forEach(function (fid) {
      var f = portfolio(fid);
      (f ? f.projectIds : []).forEach(function (pid) {
        if (seen[pid] || !project(pid)) return;
        seen[pid] = true;
        if (!projectAccess(pid)) n++;
      });
    });
    return n;
  }
  /** แถวของพอร์ตโฟลิโอ = โปรเจกต์ที่เห็นได้ + พอร์ตโฟลิโอย่อย  [{ kind, id, o }] */
  function portfolioItems(id) {
    var f = portfolio(id);
    if (!f) return [];
    return portfolioProjects(id).map(function (p) { return { kind: 'project', id: p.id, o: p }; })
      .concat((f.portfolioIds || []).map(portfolio).filter(Boolean).map(function (c) { return { kind: 'portfolio', id: c.id, o: c }; }));
  }
  /** ตัวเลขของหนึ่งแถว — พอร์ตโฟลิโอย่อยรวมจากโปรเจกต์ทุกชั้นข้างใต้ */
  function pfItemInfo(it) {
    var projs = it.kind === 'project' ? [it.o] : allProjectsUnder(it.id);
    var s = { total: 0, done: 0, overdue: 0, msTotal: 0, msDone: 0, due: null, projects: projs.length };
    projs.forEach(function (p) {
      var st = projectStats(p.id);
      s.total += st.total; s.done += st.done; s.overdue += st.overdue;
      var ms = projectMilestones(p.id, true);
      s.msTotal += ms.length;
      s.msDone += ms.filter(function (t) { return t.completed; }).length;
      var d = it.kind === 'project' ? p.dueOn : (p.dueOn || (projectDates(p.id) || {}).to);
      if (d && (!s.due || d > s.due)) s.due = d;
    });
    s.percent = s.total ? Math.round(s.done * 100 / s.total) : 0;
    s.msPercent = s.msTotal ? Math.round(s.msDone * 100 / s.msTotal) : 0;
    s.status = it.o.status ? it.o.status.state : null;
    s.owner = it.o.owner || null;
    s.priority = it.o.priority || null;
    return s;
  }

  /* ---------- ฟิลด์ของพอร์ตโฟลิโอ + rollup ---------- */
  function pfField(f, fid) { return (f.fields || []).filter(function (x) { return x.id === fid; })[0] || null; }
  function savePfField(pfId, def) {
    var f = portfolio(pfId);
    if (!f || !pfCan() || !def || !String(def.name || '').trim()) return null;
    if (PF_FIELD_TYPES.indexOf(def.type) < 0) return null;
    var cur = def.id ? pfField(f, def.id) : null;
    if (!cur && f.fields.length >= PF_FIELD_MAX) return null;
    snapshot(cur ? 'แก้ฟิลด์พอร์ตโฟลิโอ' : 'เพิ่มฟิลด์พอร์ตโฟลิโอ');
    var x = cur || { id: uid('pff') };
    x.name = String(def.name).trim().slice(0, 80);
    x.type = cur ? cur.type : def.type;
    x.options = x.type === 'select' ? normalizeOptions(def.options || []) : [];
    x.format = (x.type === 'number' || x.type === 'rollup') ? (def.format || null) : null;
    if (x.type === 'rollup') { x.src = def.src || ''; x.fn = ROLLUP_FNS.indexOf(def.fn) >= 0 ? def.fn : 'sum'; }
    if (!cur) f.fields.push(x);
    commit();
    return x;
  }
  function deletePfField(pfId, fid) {
    var f = portfolio(pfId);
    if (!f || !pfField(f, fid) || !pfCan()) return false;
    snapshot('ลบฟิลด์พอร์ตโฟลิโอ');
    f.fields = f.fields.filter(function (x) { return x.id !== fid; });
    Object.keys(f.values).forEach(function (k) { delete f.values[k][fid]; });
    commit();
    return true;
  }
  function setPfValue(pfId, itemId, fid, v) {
    var f = portfolio(pfId), fd = f ? pfField(f, fid) : null;
    if (!fd || fd.type === 'rollup' || !pfCan()) return false;
    if (fd.type === 'number') v = (v === '' || v === null || v === undefined || isNaN(+v)) ? null : +v;
    if (v === '' || v === undefined) v = null;
    snapshot('แก้ค่าในพอร์ตโฟลิโอ');
    f.values[itemId] = f.values[itemId] || {};
    if (v === null) delete f.values[itemId][fid]; else f.values[itemId][fid] = v;
    if (!Object.keys(f.values[itemId]).length) delete f.values[itemId];
    commit();
    return true;
  }
  /** ฟิลด์ตัวเลขของงานที่ใช้เป็นต้นทางของ rollup ได้ — ฟิลด์ตัวเลข/สูตรตัวเลขในโปรเจกต์ใต้พอร์ตโฟลิโอ + คลังฟิลด์ */
  function pfRollupSources(pfId) {
    var out = [], seen = {};
    var add = function (fd, where) {
      if (seen[fd.id] || !(fd.type === 'number' || (fd.type === 'formula' && fd.out !== 'date'))) return;
      seen[fd.id] = true;
      out.push({ id: fd.id, name: fd.name + (where ? ' · ' + where : '') });
    };
    (db.fieldLib || []).forEach(function (fd) { add(fd, ''); });
    allProjectsUnder(pfId).forEach(function (p) { (p.fields || []).forEach(function (fd) { add(fd, p.name); }); });
    return out;
  }
  function rollupValue(it, fd) {
    var projs = it.kind === 'project' ? [it.o] : allProjectsUnder(it.id);
    var vals = [], seen = {};
    projs.forEach(function (p) {
      tasksInProject(p.id).forEach(function (x) {
        if (seen[x.task.id] || !canSeeTask(x.task.id)) return;
        seen[x.task.id] = true;
        var v = fieldValue(x.task.id, fd.src);
        if (typeof v === 'number' && isFinite(v)) vals.push(v);
      });
    });
    if (fd.fn === 'count') return vals.length;
    if (!vals.length) return null;
    var sum = vals.reduce(function (a, b) { return a + b; }, 0);
    if (fd.fn === 'avg') return Math.round(sum / vals.length * 100) / 100;
    if (fd.fn === 'min') return Math.min.apply(null, vals);
    if (fd.fn === 'max') return Math.max.apply(null, vals);
    return Math.round(sum * 10000) / 10000;
  }
  function pfFieldValue(f, it, fid) {
    var fd = pfField(f, fid);
    if (!fd) return null;
    if (fd.type === 'rollup') return rollupValue(it, fd);
    var v = f.values[it.id] && f.values[it.id][fid];
    return v === undefined ? null : v;
  }

  /* ---------- มุมมองของพอร์ตโฟลิโอ (ตัวกรอง เรียง จัดกลุ่ม แท็บที่บันทึก) ---------- */
  var PF_BUILTIN = [
    { id: 'name',     label: 'ชื่อ',              kind: 'text' },
    { id: 'kind',     label: 'ชนิด',              kind: 'select' },
    { id: 'status',   label: 'สถานะ',             kind: 'select' },
    { id: 'owner',    label: 'เจ้าของ',            kind: 'person' },
    { id: 'priority', label: 'ความสำคัญ',          kind: 'select' },
    { id: 'due',      label: 'กำหนดส่ง',           kind: 'date' },
    { id: 'progress', label: 'ความคืบหน้า (%)',     kind: 'number' },
    { id: 'msprog',   label: 'หมุดหมายที่เสร็จ (%)', kind: 'number' },
    { id: 'overdue',  label: 'งานเลยกำหนด',        kind: 'number' }
  ];
  var PF_GROUPS = [['none', 'ไม่จัดกลุ่ม'], ['status', 'สถานะ'], ['owner', 'เจ้าของ'], ['kind', 'ชนิด']];
  function pfDefaultView() { return { filters: [], sorts: [], group: 'none', hide: ['msprog', 'priority', 'goals'] }; }   // UX#12 — ค่าตั้งต้น: สถานะ · ความคืบหน้า · เจ้าของ · กำหนดส่ง · เลยกำหนด
  function pfFillView(v) {
    var d = pfDefaultView();
    v = isObj(v) ? v : {};
    Object.keys(d).forEach(function (k) { if (!(k in v)) v[k] = clone(d[k]); });
    v.filters = Array.isArray(v.filters) ? v.filters.filter(function (c) { return c && c.f; }) : [];
    v.sorts = Array.isArray(v.sorts) ? v.sorts.filter(function (s) { return s && s.k; }).slice(0, 3) : [];
    v.hide = Array.isArray(v.hide) ? v.hide : [];
    return v;
  }
  function pfFilterFields(pfId) {
    var f = portfolio(pfId);
    var out = PF_BUILTIN.slice();
    ((f && f.fields) || []).forEach(function (fd) {
      var kind = fd.type === 'rollup' ? 'number' : fd.type;
      out.push({ id: 'pff:' + fd.id, label: fd.name, kind: kind, field: fd, custom: true });
    });
    return out;
  }
  function pfFilterChoices(pfId, fid) {
    var f = portfolio(pfId);
    if (fid === 'status') return PROJECT_STATES.map(function (x) { return [x.id, x.label, x.color]; });
    if (fid === 'priority') return PRIORITIES.filter(function (x) { return x.id !== 'none'; }).map(function (x) { return [x.id, x.label, x.color]; });
    if (fid === 'kind') return [['project', 'โปรเจกต์', null], ['portfolio', 'พอร์ตโฟลิโอ', null]];
    if (fid === 'owner') return [[ME, 'ฉัน', null]].concat(orgPeople()
      .map(function (u) { return [u.id, u.name, u.color]; }));
    var fd = f && fid.indexOf('pff:') === 0 ? pfField(f, fid.slice(4)) : null;
    if (fd && fd.type === 'person') return [[ME, 'ฉัน', null]].concat(orgPeople().map(function (u) { return [u.id, u.name, u.color]; }));
    if (fd && fd.type === 'select') return fd.options.map(function (o) { return [o.name, o.name, o.color]; });
    return [];
  }
  function pfItemValue(f, it, fid, info) {
    info = info || pfItemInfo(it);
    switch (fid) {
      case 'name': return it.o.name;
      case 'kind': return it.kind;
      case 'status': return info.status;
      case 'owner': return info.owner;
      case 'priority': return info.priority;
      case 'due': return info.due;
      case 'progress': return info.percent;
      case 'msprog': return info.msTotal ? info.msPercent : null;
      case 'overdue': return info.overdue;
    }
    if (fid.indexOf('pff:') === 0) return pfFieldValue(f, it, fid.slice(4));
    return null;
  }
  /** แถวที่ผ่านตัวกรองและเรียงแล้ว [{ it, info }] */
  function pfViewItems(pfId, view) {
    var f = portfolio(pfId);
    if (!f) return [];
    view = pfFillView(view);
    var defs = {};
    pfFilterFields(pfId).forEach(function (d) { defs[d.id] = d; });
    var rows = portfolioItems(pfId).map(function (it) { return { it: it, info: pfItemInfo(it) }; });
    rows = rows.filter(function (r) {
      return view.filters.every(function (c) {
        var d = defs[c.f];
        if (!d) return true;
        var val = pfItemValue(f, r.it, c.f, r.info);
        return matchValue(d.kind, val, c, c.f === 'due' && r.info.status && projectStateDone(r.info.status));
      });
    });
    if (view.sorts.length) {
      var rank = {};
      PROJECT_STATES.forEach(function (x, i) { rank[x.id] = i; });
      rows.sort(function (a, b) {
        for (var i = 0; i < view.sorts.length; i++) {
          var s = view.sorts[i];
          var va = pfItemValue(f, a.it, s.k, a.info), vb = pfItemValue(f, b.it, s.k, b.info);
          if (s.k === 'status') { va = va ? rank[va] : null; vb = vb ? rank[vb] : null; }
          if (s.k === 'priority') { va = va ? priRank(va) : null; vb = vb ? priRank(vb) : null; }
          if (s.k === 'owner') { va = va ? (user(va) || {}).name : null; vb = vb ? (user(vb) || {}).name : null; }
          var ea = va === null || va === undefined || va === '', eb = vb === null || vb === undefined || vb === '';
          if (ea && eb) continue;
          if (ea) return 1;                // ว่างไว้ท้ายเสมอ
          if (eb) return -1;
          var c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
          if (c) return s.d === 'desc' ? -c : c;
        }
        return 0;
      });
    }
    return rows;
  }
  function priRank(id) { var x = PRIORITIES.filter(function (y) { return y.id === id; })[0]; return x ? x.rank : 9; }
  function projectStateDone(id) {
    var s = PROJECT_STATES.filter(function (x) { return x.id === id; })[0];
    return !!(s && s.done);
  }
  /** จัดกลุ่ม [{ key, label, color, rows }] */
  function pfViewGroups(pfId, view) {
    view = pfFillView(view);
    var rows = pfViewItems(pfId, view), f = portfolio(pfId);
    var g = view.group;
    if (!g || g === 'none') return [{ key: '', label: '', rows: rows }];
    var map = {}, order = [];
    rows.forEach(function (r) {
      var k = g === 'kind' ? r.it.kind : g === 'status' ? (r.info.status || '') : g === 'owner' ? (r.info.owner || '')
        : String(pfItemValue(f, r.it, g, r.info) || '');
      if (!map[k]) { map[k] = []; order.push(k); }
      map[k].push(r);
    });
    if (g === 'status') {
      var pos = {};
      PROJECT_STATES.forEach(function (x, i) { pos[x.id] = i; });
      order.sort(function (a, b) { return (a ? pos[a] : 99) - (b ? pos[b] : 99); });
    }
    return order.map(function (k) {
      var label = k, color = null;
      if (g === 'status') { var st = PROJECT_STATES.filter(function (x) { return x.id === k; })[0]; label = st ? st.label : 'ยังไม่รายงาน'; color = st ? st.color : null; }
      else if (g === 'owner') { var u = user(k); label = u ? u.name : 'ยังไม่ระบุ'; color = u ? u.color : null; }
      else if (g === 'kind') label = k === 'portfolio' ? 'พอร์ตโฟลิโอ' : 'โปรเจกต์';
      else if (!k) label = 'ว่าง';
      return { key: k, label: label, color: color, rows: map[k] };
    });
  }
  function pfView(pfId) {
    var st = personalOf();
    return pfFillView(clone((st.pfv && st.pfv[pfId]) || {}));
  }
  /** มุมมองที่ทำงานอยู่ของแต่ละคน บันทึกเงียบ ๆ ไม่เป็นจุดย้อนกลับ (แบบ setProjView) */
  function setPfView(pfId, view) {
    if (!portfolio(pfId) || !me()) return false;
    var st = personalOf();
    if (!isObj(st.pfv)) st.pfv = {};
    st.pfv[pfId] = pfFillView(clone(view));
    persist();
    return true;
  }
  function pfSavedView(pfId, vid) {
    var f = portfolio(pfId);
    return f ? f.views.filter(function (v) { return v.id === vid; })[0] || null : null;
  }
  function pfSaveView(pfId, name, view) {
    var f = portfolio(pfId);
    if (!f || !pfCan() || !String(name || '').trim() || f.views.length >= SV_MAX) return null;
    snapshot('บันทึกมุมมองพอร์ตโฟลิโอ');
    var v = { id: uid('pv'), name: String(name).trim().slice(0, 60), view: pfFillView(clone(view)) };
    f.views.push(v);
    commit();
    return v;
  }
  function pfUpdateView(pfId, vid, patch) {
    var v = pfSavedView(pfId, vid);
    if (!v || !pfCan()) return false;
    snapshot('แก้มุมมองพอร์ตโฟลิโอ');
    if (patch.name) v.name = String(patch.name).trim().slice(0, 60);
    if (patch.view) v.view = pfFillView(clone(patch.view));
    commit();
    return true;
  }
  function pfDeleteView(pfId, vid) {
    var f = portfolio(pfId);
    if (!f || !pfSavedView(pfId, vid) || !pfCan()) return false;
    snapshot('ลบมุมมองพอร์ตโฟลิโอ');
    f.views = f.views.filter(function (v) { return v.id !== vid; });
    if (f.defaultTab === vid) f.defaultTab = null;
    commit();
    return true;
  }
  function pfSetDefaultTab(pfId, vid) {
    var f = portfolio(pfId);
    if (!f || !pfCan()) return false;
    snapshot('ตั้งแท็บเริ่มต้นของพอร์ตโฟลิโอ');
    f.defaultTab = vid && pfSavedView(pfId, vid) ? vid : null;
    commit();
    return true;
  }
  /** อัปเดตสถานะพอร์ตโฟลิโอพร้อมข้อความ (แท็บความคืบหน้า) */
  /** Asana-style roll-up ของพอร์ตโฟลิโอ: สถานะล่าสุดของแต่ละโปรเจกต์ + ที่เปลี่ยนตั้งแต่รอบก่อน + สถานะที่แนะนำ (แย่สุดของลูก) */
  function pfRollup(pfId) {
    var f = portfolio(pfId);
    if (!f) return null;
    var since = (f.status && f.status.at) || '';
    var rank = { on_track: 0, on_hold: 0, complete: 0, dropped: 0, at_risk: 1, off_track: 2 };
    var worst = null, rows = [];
    allProjectsUnder(pfId).forEach(function (p) {
      var st = projectStats(p.id), log = p.statusLog || [], state = p.status ? p.status.state : null;
      var chg = null;
      for (var i = log.length - 1; i >= 0; i--) {
        if (since && log[i].at && log[i].at > since) { chg = { from: i > 0 ? log[i - 1].state : null, to: log[i].state }; }
        else break;
      }
      if (chg && chg.from === chg.to) chg = null;
      if (state && rank[state] !== undefined && (worst === null || rank[state] > rank[worst])) worst = state;
      rows.push({ p: p, state: state, percent: st.percent, overdue: st.overdue, done: st.done, total: st.total, chg: chg });
    });
    var lbl = function (id) { var x = PROJECT_STATES.filter(function (y) { return y.id === id; })[0]; return x ? x.label : id; };
    var tot = rows.reduce(function (a, r) { a.t += r.total; a.d += r.done; a.o += r.overdue; return a; }, { t: 0, d: 0, o: 0 });
    var lines = ['ภาพรวม: ' + rows.length + ' โปรเจกต์ · เสร็จ ' + (tot.t ? Math.round(tot.d * 100 / tot.t) : 0) + '% · เลยกำหนด ' + tot.o + ' งาน'];
    rows.forEach(function (r) {
      lines.push('- ' + r.p.name + ': ' + (r.state ? lbl(r.state) : 'ยังไม่รายงาน') + ' (' + r.percent + '%' + (r.overdue ? ', เลยกำหนด ' + r.overdue : '') + ')' +
        (r.chg ? ' [เปลี่ยนจาก ' + (r.chg.from ? lbl(r.chg.from) : 'ไม่มี') + ' เป็น ' + lbl(r.chg.to) + ']' : ''));
    });
    return { suggested: worst, rows: rows, text: lines.join('\n'), since: since };
  }

  /** Portfolio timeline: ลากแถบเพื่อเปลี่ยนวันเริ่ม/กำหนดส่งของโปรเจกต์ (startOn/dueOn) */
  function pfSetDates(pid, from, to) {
    var p = project(pid);
    if (!p || !can('structure') || !canInProject(pid, 'edit')) return false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return false;
    if (to < from) { var x = from; from = to; to = x; }
    snapshot('เลื่อนวันโปรเจกต์จากไทม์ไลน์พอร์ตโฟลิโอ');
    p.startOn = from; p.dueOn = to;
    commit();
    return true;
  }
  /** ทำพร้อมกันหลายรายการในรายการพอร์ตโฟลิโอ: status / owner / priority / remove (ids = id ของโปรเจกต์หรือพอร์ตย่อย) */
  function pfBulk(pfId, ids, op, val) {
    var f = portfolio(pfId);
    if (!f || !can('structure') || !ids || !ids.length || (op === 'remove' && !pfCan())) return 0;
    snapshot('แก้หลายรายการในพอร์ตโฟลิโอ');
    var n = 0;
    ids.forEach(function (id) {
      var isPf = /^pf_/.test(id), o = isPf ? portfolio(id) : project(id);
      if (!o) return;
      if (op === 'remove') {
        if (isPf) { if (f.portfolioIds) f.portfolioIds = f.portfolioIds.filter(function (x) { return x !== id; }); }
        else f.projectIds = f.projectIds.filter(function (x) { return x !== id; });
      } else if (op === 'owner') {
        /* PF QA: ผู้ดูอย่างเดียวห้ามเปลี่ยนเจ้าของ/ความสำคัญผ่านแถบทำพร้อมกัน
         * ตรวจความปลอดภัย H2 — เจ้าของโปรเจกต์ได้สิทธิ์แก้โครงสร้างและตอบคำขอสิทธิ์ เดิมแค่ "แก้ไขได้" ก็ตั้งตัวเองเป็นเจ้าของได้
         * ตอนนี้ผ่าน setProjectOwner (ต้องแก้โครงสร้างโปรเจกต์ได้ หรือเป็นผู้ดูแลระบบ + ลงบันทึก) */
        if (isPf) o.owner = val || null;
        else if (!setProjectOwner(id, val || null, true)) return;
      }
      else if (op === 'priority') { if (!isPf && !canInProject(id, 'edit')) return; o.priority = PRIORITIES.some(function (x) { return x.id === val; }) && val !== 'none' ? val : null; }
      else if (op === 'status') {
        if (!PROJECT_STATES.some(function (x) { return x.id === val; })) return;
        if (isPf) { o.status = { state: val, text: (o.status && o.status.text) || '', by: db.currentUserId, at: new Date().toISOString() }; }
        else {
          if (!canInProject(id, 'edit')) return;
          o.status = { state: val, text: (o.status && o.status.text) || '', by: db.currentUserId, at: new Date().toISOString() };
          o.statusLog = (o.statusLog || []).concat([{ id: uid('ps'), state: val, text: '', by: db.currentUserId, at: o.status.at, replies: [] }]).slice(-30);
        }
      } else return;
      n++;
    });
    commit();
    return n;
  }
  /** งานทั้งหมดในพอร์ต (รวมพอร์ตย่อย) เฉพาะที่มองเห็น พร้อมตัวกรอง { assignee, due: overdue|week|none|any, done: open|done|all, project } */
  function pfAllTasks(pfId, flt) {
    flt = flt || {};
    var td = today(), wk = addDays(td, 7), seen = {}, out = [];
    allProjectsUnder(pfId).forEach(function (p) {
      if (flt.project && flt.project !== p.id) return;
      tasksInProject(p.id).forEach(function (x) {
        var t = x.task;
        if (seen[t.id] || !canSeeTask(t.id)) return;
        seen[t.id] = true;
        if (flt.done === 'done' ? !t.completed : flt.done !== 'all' && t.completed) return;
        if (flt.assignee === '__none') { if (t.assigneeId) return; }
        else if (flt.assignee && t.assigneeId !== flt.assignee) return;
        if (flt.due === 'overdue' ? !(t.dueOn && t.dueOn < td && !t.completed) : flt.due === 'week' ? !(t.dueOn && t.dueOn >= td && t.dueOn <= wk) : flt.due === 'none' ? !!t.dueOn : false) return;
        out.push({ task: t, project: p });
      });
    });
    out.sort(function (a, b) { var da = a.task.dueOn || '9999', db2 = b.task.dueOn || '9999'; return da < db2 ? -1 : da > db2 ? 1 : 0; });
    return out;
  }

  function postPortfolioUpdate(pfId, state, text) {
    if (!portfolio(pfId) || !can('structure') || !PROJECT_STATES.some(function (x) { return x.id === state; })) return false;
    /* Sprint 2B — แจ้งผู้ติดตามอยู่ใน setPortfolioStatus แล้ว (เดิมแจ้งเจ้าของซ้ำที่นี่) */
    setPortfolioStatus(pfId, state, String(text || '').slice(0, 20000));
    return true;
  }

  /* ====================== 4a ส่วนที่ 2 — เป้าหมาย แผนผังกลยุทธ์ ======================
   *   db.goals[]  { id:'g_…', name, owner, team: null(บริษัท)|teamId, period: { k: fy|h1|h2|q1..q4|custom, fy, from, to },
   *                 privacy: public|private, members: [uid], parent: gid|null, desc, fv: { gf_…: ค่า },
   *                 metric: { src: manual|subgoals|projects|tasks, unit: percent|number|currency, start, target, current,
   *                           currency, agg: avg|sum, weights: { gid: w } | null, projects: [pid], projBy: tasks|milestones, tasks: [tid] },
   *                 status: { state, at, by } | null, updates: [{ id, state, text, pct, by, at }] (≤ 60),
   *                 hist: [[YYYY-MM-DD, pct]] (≤ 180), closed: { outcome: achieved|partial|missed|dropped, note, by, at } | null,
   *                 rel: [p_…|pf_…|t_…] งานที่เกี่ยวข้อง, comments: [{ id, by, at, body }], act: [{ at, by, k, p }] (≤ 100),
   *                 remind: bool, by, at }
   *   db.goalFields[] { id:'gf_…', name, type: text|number|select, options }  ฟิลด์ของเป้าหมาย (ทั้งองค์กร)
   *   db.settings.fyStart (1–12)  mission / missionBy / missionAt */
  var GOAL_STATES = [
    { id: 'on_track',  label: 'ตามแผน',  color: '#37c5ab' },
    { id: 'at_risk',   label: 'เสี่ยง',   color: '#f5a623' },
    { id: 'off_track', label: 'หลุดแผน', color: '#e8384f' }
  ];
  var GOAL_OUTCOMES = [
    { id: 'achieved', label: 'สำเร็จ',          color: '#37c5ab' },
    { id: 'partial',  label: 'สำเร็จบางส่วน',   color: '#f5a623' },
    { id: 'missed',   label: 'ไม่สำเร็จ',        color: '#e8384f' },
    { id: 'dropped',  label: 'ยกเลิก',          color: '#9ca0a8' }
  ];
  var GOAL_PERIODS = [['fy', 'ทั้งปีงบ'], ['h1', 'ครึ่งปีแรก'], ['h2', 'ครึ่งปีหลัง'], ['q1', 'ไตรมาส 1'], ['q2', 'ไตรมาส 2'],
                      ['q3', 'ไตรมาส 3'], ['q4', 'ไตรมาส 4'], ['custom', 'กำหนดเอง']];
  var GOAL_SRCS = [['manual', 'กรอกเอง'], ['subgoals', 'จากเป้าหมายย่อย'], ['projects', 'จากโปรเจกต์'], ['tasks', 'จากงาน']];

  function fyStart() { var m = parseInt(((db && db.settings) || {}).fyStart, 10); return m >= 1 && m <= 12 ? m : 1; }
  /** ปีงบตั้งชื่อตามปีที่สิ้นสุด (เริ่ม ต.ค. 2025 → FY2026) เริ่มมกราคม = ปีปฏิทิน */
  function fyOf(dateIso) {
    var d = new Date((dateIso || today()) + 'T00:00:00'), m = fyStart();
    return m === 1 ? d.getFullYear() : (d.getMonth() + 1 >= m ? d.getFullYear() + 1 : d.getFullYear());
  }
  function monthStart(y, m0) { return iso(new Date(y, m0, 1)); }
  function periodRange(p) {
    p = p || {};
    if (p.k === 'custom') return { from: p.from || today(), to: p.to || p.from || today() };
    var fy = parseInt(p.fy, 10) || fyOf(), m = fyStart();
    var y0 = m === 1 ? fy : fy - 1, m0 = m - 1;            // วันแรกของปีงบ
    var off = { fy: [0, 12], h1: [0, 6], h2: [6, 6], q1: [0, 3], q2: [3, 3], q3: [6, 3], q4: [9, 3] }[p.k] || [0, 12];
    var from = monthStart(y0, m0 + off[0]);
    var to = addDays(monthStart(y0, m0 + off[0] + off[1]), -1);
    return { from: from, to: to };
  }
  function periodLabel(p) {
    p = p || {};
    if (p.k === 'custom') { var r = periodRange(p); return r.from + ' – ' + r.to; }
    var fy = 'FY' + String(parseInt(p.fy, 10) || fyOf()).slice(2);
    return p.k === 'fy' || !p.k ? fy : p.k.toUpperCase() + ' ' + fy;
  }

  function normalizeGoal(g) {
    g.name = String(g.name || 'เป้าหมาย').slice(0, 200);
    if (!g.owner) g.owner = null;
    if (!('team' in g)) g.team = null;
    g.period = isObj(g.period) ? g.period : { k: 'fy', fy: fyOf() };
    if (g.privacy !== 'private') g.privacy = 'public';
    g.members = Array.isArray(g.members) ? g.members : [];
    if (!('parent' in g)) g.parent = null;
    if (typeof g.desc !== 'string') g.desc = '';
    g.fv = isObj(g.fv) ? g.fv : {};
    var m = g.metric = isObj(g.metric) ? g.metric : {};
    if (['manual', 'subgoals', 'projects', 'tasks'].indexOf(m.src) < 0) m.src = 'manual';
    if (['percent', 'number', 'currency'].indexOf(m.unit) < 0) m.unit = 'percent';
    m.start = isFinite(+m.start) ? +m.start : 0;
    m.target = isFinite(+m.target) && m.target !== null && m.target !== '' ? +m.target : 100;
    m.current = isFinite(+m.current) ? +m.current : m.start;
    m.currency = m.currency || 'THB';
    if (m.agg !== 'sum') m.agg = 'avg';
    m.weights = isObj(m.weights) ? m.weights : null;
    m.projects = Array.isArray(m.projects) ? m.projects : [];
    if (m.projBy !== 'milestones') m.projBy = 'tasks';
    m.tasks = Array.isArray(m.tasks) ? m.tasks : [];
    if (!('status' in g)) g.status = null;
    g.updates = Array.isArray(g.updates) ? g.updates : [];
    g.hist = Array.isArray(g.hist) ? g.hist.filter(function (h) { return Array.isArray(h) && h.length === 2; }) : [];
    if (!('closed' in g)) g.closed = null;
    g.rel = Array.isArray(g.rel) ? g.rel : [];
    g.comments = Array.isArray(g.comments) ? g.comments : [];
    g.act = Array.isArray(g.act) ? g.act : [];
    g.remind = g.remind !== false;
    return g;
  }
  function migrate4aGoals(d) {
    d.goals = Array.isArray(d.goals) ? d.goals.filter(function (g) { return g && g.id; }) : [];
    d.goals.forEach(normalizeGoal);
    var ids = {};
    d.goals.forEach(function (g) { ids[g.id] = true; });
    d.goals.forEach(function (g) { if (g.parent && !ids[g.parent]) g.parent = null; });
    d.goalFields = Array.isArray(d.goalFields) ? d.goalFields.filter(function (f) { return f && f.id; }) : [];
    d.settings = d.settings || {};
    if (typeof d.settings.mission !== 'string') d.settings.mission = '';
  }

  /* ---------- สิทธิ์ ---------- */
  function goals() { return db.goals || []; }
  function goal(id) { return (db.goals || []).filter(function (g) { return g.id === id; })[0] || null; }
  function canSeeGoal(id) {
    var g = goal(id), me0 = db.currentUserId;
    if (!g || !isActive()) return false;
    if (isAdmin() || g.owner === me0 || g.members.indexOf(me0) >= 0) return true;
    if (g.privacy === 'private') return !!(g.team && isTeamMember(g.team));
    if (role() === 'guest') return !!(g.team && isTeamMember(g.team));
    return !g.team || canSeeTeam(g.team);
  }
  function canEditGoal(id) {
    var g = goal(id), me0 = db.currentUserId;
    if (!g || !can('write')) return false;
    return isAdmin() || g.owner === me0 || g.members.indexOf(me0) >= 0 || (!!g.team && canManageTeam(g.team));
  }
  function visibleGoals() { return goals().filter(function (g) { return canSeeGoal(g.id); }); }
  function subGoals(id) { return goals().filter(function (g) { return g.parent === id; }); }
  function goalAncestors(id) {
    var out = {}, g = goal(id), guard = 0;
    while (g && g.parent && guard++ < 50) { out[g.parent] = true; g = goal(g.parent); }
    return out;
  }
  function goalDescendants(id) {
    var out = {}, stack = [id];
    while (stack.length) subGoals(stack.pop()).forEach(function (c) { if (!out[c.id]) { out[c.id] = true; stack.push(c.id); } });
    return out;
  }
  function gAct(g, k, p) {
    g.act.push({ at: new Date().toISOString(), by: db.currentUserId, k: k, p: p || null });
    if (g.act.length > 100) g.act = g.act.slice(-100);
  }
  function goalPeople(g) {
    var out = [];
    [g.owner].concat(g.members).forEach(function (u) { if (u && out.indexOf(u) < 0 && user(u)) out.push(u); });
    return out;
  }

  /* ---------- ความคืบหน้า ---------- */
  function taskDone(t) {
    if (t.completed) return true;
    var sd = t.cstatus ? statusDef(t.cstatus) : null;
    return !!(sd && sd.st.done);                   // 3b — สถานะของชนิดงานที่นับว่าเสร็จ
  }
  /** { pct (0–100), value, start, target, unit, src, detail } — กันวนด้วย seen */
  function goalProgress(id, seen) {
    var g = goal(id);
    if (!g) return { pct: 0, value: 0 };
    seen = seen || {};
    if (seen[id]) return { pct: 0, value: 0 };
    seen[id] = true;
    var m = g.metric, out = { unit: m.unit, start: m.start, target: m.target, src: m.src, detail: '' };
    var fromValue = function (v) {
      if (m.unit === 'percent') return Math.max(0, Math.min(100, v));
      var span = m.target - m.start;
      return span ? Math.max(0, Math.min(100, (v - m.start) / span * 100)) : (v >= m.target ? 100 : 0);
    };
    if (m.src === 'subgoals') {
      var kids = subGoals(id).filter(function (c) { return !c.closed || c.closed.outcome !== 'dropped'; });
      if (!kids.length) { out.value = m.unit === 'percent' ? 0 : m.start; out.pct = 0; }
      else if (m.agg === 'sum' && m.unit !== 'percent') {
        var sum = 0;
        kids.forEach(function (c) { sum += goalProgress(c.id, seen).value || 0; });
        out.value = sum; out.pct = fromValue(sum);
      } else {
        var w = m.weights, tw = 0, acc = 0;
        kids.forEach(function (c) {
          var wt = w && isFinite(+w[c.id]) ? +w[c.id] : (w ? 0 : 1);
          tw += wt; acc += goalProgress(c.id, seen).pct * wt;
        });
        out.pct = tw ? acc / tw : 0;
        out.value = m.unit === 'percent' ? out.pct : m.start + (m.target - m.start) * out.pct / 100;
      }
      out.detail = kids.length;
    } else if (m.src === 'projects') {
      var done = 0, total = 0;
      m.projects.forEach(function (pid) {
        if (!project(pid)) return;
        if (m.projBy === 'milestones') {
          projectMilestones(pid, true).forEach(function (t) { total++; if (taskDone(t)) done++; });
        } else {
          tasksInProject(pid).forEach(function (x) { total++; if (taskDone(x.task)) done++; });
        }
      });
      out.pct = total ? done * 100 / total : 0; out.done = done; out.total = total;
      out.value = m.unit === 'percent' ? out.pct : m.start + (m.target - m.start) * out.pct / 100;
    } else if (m.src === 'tasks') {
      var d2 = 0, t2 = 0;
      m.tasks.forEach(function (tid) { var t = task(tid); if (!t) return; t2++; if (taskDone(t)) d2++; });
      out.pct = t2 ? d2 * 100 / t2 : 0; out.done = d2; out.total = t2;
      out.value = m.unit === 'percent' ? out.pct : m.start + (m.target - m.start) * out.pct / 100;
    } else {
      out.value = m.current;
      out.pct = fromValue(m.current);
    }
    out.pct = Math.round(out.pct * 10) / 10;
    out.value = Math.round(out.value * 100) / 100;
    return out;
  }
  function goalValueText(g, v) {
    var m = g.metric;
    if (m.unit === 'percent') return (Math.round(v * 10) / 10) + '%';
    if (m.unit === 'currency') return formatNumber({ format: { kind: 'currency', currency: m.currency } }, v);
    return formatNumber(null, v);
  }
  /** บันทึกจุดของกราฟวันนี้ (แทนจุดเดิมของวันเดียวกัน) — คืน true เมื่อเปลี่ยน */
  function stampHist(g) {
    var p = goalProgress(g.id).pct, td = today(), last = g.hist[g.hist.length - 1];
    if (last && last[0] === td) { if (last[1] === p) return false; last[1] = p; return true; }
    if (last && last[1] === p && g.hist.length > 1) return false;
    g.hist.push([td, p]);
    if (g.hist.length > 180) g.hist = g.hist.slice(-180);
    return true;
  }

  /* ---------- สร้าง แก้ ลบ ---------- */
  function createGoal(attrs) {
    attrs = attrs || {};
    if (!can('write') || !String(attrs.name || '').trim()) return null;
    if (attrs.team && !(isTeamMember(attrs.team) || isAdmin())) return null;
    snapshot('สร้างเป้าหมาย');
    db.goals = db.goals || [];
    var g = normalizeGoal({
      id: uid('g'), name: String(attrs.name).trim(), owner: attrs.owner || db.currentUserId, team: attrs.team || null,
      period: attrs.period, privacy: attrs.privacy, members: attrs.members || [], parent: attrs.parent && goal(attrs.parent) ? attrs.parent : null,
      desc: attrs.desc || '', metric: attrs.metric || {}, by: db.currentUserId, at: new Date().toISOString()
    });
    gAct(g, 'สร้างเป้าหมายนี้');
    db.goals.push(g);
    stampHist(g);
    if (g.parent) { var pg = goal(g.parent); stampHist(pg); }
    if (g.owner !== db.currentUserId) notifyOnly(null, [g.owner], 'ตั้งให้คุณเป็นเจ้าของเป้าหมาย “{t}”', 'assigned', { t: g.name }, false, { route: 'goal:' + g.id });
    audit('goal.create', g.name);
    commit();
    return g;
  }
  function updateGoal(id, patch) {
    var g = goal(id);
    if (!g || !canEditGoal(id)) return false;
    if ('parent' in patch && patch.parent && (patch.parent === id || goalDescendants(id)[patch.parent] || !goal(patch.parent))) return 'cycle';
    snapshot('แก้เป้าหมาย');
    var oldParent = g.parent;
    ['name', 'owner', 'team', 'period', 'privacy', 'members', 'parent', 'desc', 'remind'].forEach(function (k) {
      if (k in patch) g[k] = patch[k];
    });
    if (patch.metric) {
      Object.keys(patch.metric).forEach(function (k) { g.metric[k] = patch.metric[k]; });
      gAct(g, 'เปลี่ยนวิธีวัดความคืบหน้า');
    }
    normalizeGoal(g);
    if ('name' in patch || 'period' in patch || 'owner' in patch) gAct(g, 'แก้รายละเอียดเป้าหมาย');
    if ('parent' in patch && patch.parent !== oldParent) gAct(g, 'ย้ายไปอยู่ใต้ “{t}”', { t: g.parent ? goal(g.parent).name : '—' });
    [g.id, oldParent, g.parent].forEach(function (x) { var gg = x && goal(x); if (gg) stampHist(gg); });
    commit();
    return true;
  }
  function setGoalValue(id, v) {
    var g = goal(id);
    if (!g || !canEditGoal(id) || g.metric.src !== 'manual' || !isFinite(+v)) return false;
    snapshot('อัปเดตค่าเป้าหมาย');
    var before = g.metric.current;
    g.metric.current = +v;
    gAct(g, 'อัปเดตค่าจาก {a} เป็น {b}', { a: goalValueText(g, before), b: goalValueText(g, +v) });
    stampHist(g);
    var a = goalAncestors(id);
    Object.keys(a).forEach(function (x) { stampHist(goal(x)); });
    commit();
    return true;
  }
  function deleteGoal(id) {
    var g = goal(id);
    if (!g || !(isAdmin() || g.owner === db.currentUserId)) return false;
    snapshot('ลบเป้าหมาย');
    db.goals = db.goals.filter(function (x) { return x.id !== id; });
    db.goals.forEach(function (x) {
      if (x.parent === id) x.parent = g.parent;               // ลูกขึ้นไปอยู่ใต้แม่ของตัวที่ถูกลบ
      if (x.metric.weights) delete x.metric.weights[id];
    });
    audit('goal.delete', g.name);
    commit();
    return true;
  }
  function postGoalUpdate(id, state, text) {
    var g = goal(id);
    if (!g || !canEditGoal(id) || !GOAL_STATES.some(function (s) { return s.id === state; })) return null;
    snapshot('อัปเดตสถานะเป้าหมาย');
    var pct = goalProgress(id).pct;
    var u = { id: uid('gu'), state: state, text: String(text || '').slice(0, 20000), pct: pct, by: db.currentUserId, at: new Date().toISOString() };
    g.updates.push(u);
    if (g.updates.length > 60) g.updates = g.updates.slice(-60);
    g.status = { state: state, at: u.at, by: u.by };
    gAct(g, 'อัปเดตสถานะเป็น “{s}”', { s: (GOAL_STATES.filter(function (s) { return s.id === state; })[0] || {}).label });
    stampHist(g);
    notifyOnly(null, goalPeople(g), 'อัปเดตสถานะเป้าหมาย “{t}”', 'status', { t: g.name }, false, { route: 'goal:' + id });
    commit();
    return u;
  }
  function closeGoal(id, outcome, note) {
    var g = goal(id);
    if (!g || !canEditGoal(id) || !GOAL_OUTCOMES.some(function (o) { return o.id === outcome; })) return false;
    snapshot('ปิดเป้าหมาย');
    g.closed = { outcome: outcome, note: String(note || '').slice(0, 2000), by: db.currentUserId, at: new Date().toISOString() };
    stampHist(g);
    gAct(g, 'ปิดเป้าหมาย: {o}', { o: (GOAL_OUTCOMES.filter(function (o) { return o.id === outcome; })[0] || {}).label });
    notifyOnly(null, goalPeople(g), 'ปิดเป้าหมาย “{t}”', 'status', { t: g.name }, false, { route: 'goal:' + id });
    audit('goal.close', g.name, outcome);
    commit();
    return true;
  }
  function reopenGoal(id) {
    var g = goal(id);
    if (!g || !g.closed || !canEditGoal(id)) return false;
    snapshot('เปิดเป้าหมายอีกครั้ง');
    g.closed = null;
    gAct(g, 'เปิดเป้าหมายอีกครั้ง');
    commit();
    return true;
  }
  function addGoalComment(id, body) {
    var g = goal(id);
    body = String(body || '').trim();
    if (!g || !body || !canSeeGoal(id) || !can('comment')) return null;
    snapshot('แสดงความเห็นในเป้าหมาย');
    var c = { id: uid('gc'), by: db.currentUserId, at: new Date().toISOString(), body: body.slice(0, 20000) };
    g.comments.push(c);
    var men = parseMentions(body);
    if (men.length) notifyOnly(null, men, 'พูดถึงคุณในเป้าหมาย “{t}”', 'mention', { t: g.name }, false, { route: 'goal:' + id });
    notifyOnly(null, goalPeople(g).filter(function (u) { return men.indexOf(u) < 0; }), 'แสดงความเห็นในเป้าหมาย “{t}”', 'comment',
      { t: g.name }, false, { route: 'goal:' + id });
    commit();
    return c;
  }
  function deleteGoalComment(id, cid) {
    var g = goal(id), c = g && g.comments.filter(function (x) { return x.id === cid; })[0];
    if (!c || (c.by !== db.currentUserId && !can('manage'))) return false;
    snapshot('ลบความเห็น');
    g.comments = g.comments.filter(function (x) { return x.id !== cid; });
    commit();
    return true;
  }
  function toggleGoalRel(id, itemId) {
    var g = goal(id);
    if (!g || !canEditGoal(id) || !/^(p|pf|t)_/.test(itemId)) return null;
    var at = g.rel.indexOf(itemId);
    snapshot(at >= 0 ? 'เอางานที่เกี่ยวข้องออก' : 'เพิ่มงานที่เกี่ยวข้อง');
    if (at >= 0) g.rel.splice(at, 1); else g.rel.push(itemId);
    commit();
    return at < 0;
  }
  function setGoalField(id, fid, v) {
    var g = goal(id), fd = (db.goalFields || []).filter(function (f) { return f.id === fid; })[0];
    if (!g || !fd || !canEditGoal(id)) return false;
    if (fd.type === 'number') v = v === '' || v === null || !isFinite(+v) ? null : +v;
    snapshot('แก้ฟิลด์ของเป้าหมาย');
    if (v === null || v === '') delete g.fv[fid]; else g.fv[fid] = v;
    commit();
    return true;
  }
  function setGoalSettings(patch) {
    if (!isAdmin()) return false;
    snapshot('ตั้งค่าเป้าหมาย');
    db.settings = db.settings || {};
    if ('fyStart' in patch) db.settings.fyStart = Math.max(1, Math.min(12, parseInt(patch.fyStart, 10) || 1));
    if ('mission' in patch) {
      db.settings.mission = String(patch.mission || '').slice(0, 2000);
      db.settings.missionBy = db.currentUserId;
      db.settings.missionAt = new Date().toISOString();
    }
    audit('settings.goals', null, 'fyStart' in patch ? 'ปีงบเริ่มเดือน {v}' : 'แก้พันธกิจ', { v: db.settings.fyStart });
    commit();
    return true;
  }

  /* ---------- ใช้ร่วมกับพอร์ตโฟลิโอ หน้าแรก อ้างอิง CSV ---------- */
  /** เป้าหมายที่ผูกกับโปรเจกต์/พอร์ตโฟลิโอนี้ (วัดผลจาก หรืออยู่ในงานที่เกี่ยวข้อง) */
  function goalsOfItem(itemId) {
    return visibleGoals().filter(function (g) { return (g.metric.src === 'projects' && g.metric.projects.indexOf(itemId) >= 0) || g.rel.indexOf(itemId) >= 0; });
  }
  function myGoals() {
    var me0 = db.currentUserId;
    return visibleGoals().filter(function (g) { return g.owner === me0 || g.members.indexOf(me0) >= 0; });
  }
  function goalsCsv(list) {
    /* ตรวจความปลอดภัย L2 — เดิมใส่แค่เครื่องหมายคำพูด ชื่อเป้าหมายที่ขึ้นต้นด้วย = + @ - ถูก Excel รันเป็นสูตร (เช่น =HYPERLINK)
     * ใช้ csvCell ตัวเดียวกับ CSV อื่นทุกไฟล์ */
    var q = csvCell;
    var fields = db.goalFields || [];
    var rows = [['name', 'owner', 'team', 'period', 'from', 'to', 'progress_pct', 'current', 'start', 'target', 'unit', 'source',
      'status', 'closed', 'parent'].concat(fields.map(function (f) { return f.name; }))];
    (list || visibleGoals()).forEach(function (g) {
      var p = goalProgress(g.id), r = periodRange(g.period);
      rows.push([g.name, (user(g.owner) || {}).name || '', g.team ? (team(g.team) || {}).name || '' : 'บริษัท', periodLabel(g.period),
        r.from, r.to, p.pct, p.value, g.metric.start, g.metric.target, g.metric.unit, g.metric.src,
        g.status ? g.status.state : '', g.closed ? g.closed.outcome : '', g.parent ? (goal(g.parent) || {}).name || '' : '']
        .concat(fields.map(function (f) { return g.fv[f.id] == null ? '' : g.fv[f.id]; })));
    });
    return '﻿' + rows.map(function (r) { return r.map(q).join(','); }).join('\r\n');
  }
  /** เตือนเจ้าของเป้าหมายที่ยังเปิดอยู่ให้อัปเดตสถานะ — ไม่ได้อัปเดตเกิน 7 วัน เตือนสัปดาห์ละครั้ง (dedupe ในกล่องแจ้งเตือน)
   *  และบันทึกจุดกราฟความคืบหน้าของวันนี้ (เงียบ ๆ ไม่เป็นจุดย้อนกลับ) */
  function checkGoalReminders(opts) {
    if (!db || !isActive() || !(db.goals || []).length) return 0;
    var td = (opts && opts.today) || today(), me0 = db.currentUserId, n = 0, changed = false;
    var d = new Date(td + 'T00:00:00');
    var wk = addDays(td, -((d.getDay() + 6) % 7));            // วันจันทร์ของสัปดาห์นี้
    var have = {};
    db.notifications.forEach(function (x) { if (x.dedupe && x.userId === me0) have[x.dedupe] = true; });
    db.goals.forEach(function (g) {
      if (g.closed) return;
      if (stampHist(g)) changed = true;
      if (g.owner !== me0 || !g.remind) return;
      var last = g.updates.length ? dayOf(g.updates[g.updates.length - 1].at) : dayOf(g.at);
      if (last && last > addDays(td, -7)) return;
      var key = 'goal:' + g.id + ':' + wk;
      if (have[key]) return;
      have[key] = true;
      db.notifications.push({ id: uid('n'), userId: me0, taskId: null, projectId: null, route: 'goal:' + g.id,
        text: fill('ถึงเวลาอัปเดตสถานะเป้าหมาย “{t}”', { t: g.name }), key: 'ถึงเวลาอัปเดตสถานะเป้าหมาย “{t}”', params: { t: g.name },
        kind: 'status', actorName: null, actorId: null, bookmarked: false, dedupe: key,
        createdAt: new Date().toISOString(), read: false, archived: false });
      n++; changed = true;
    });
    if (changed) { dropIndex(); persist(); listeners.forEach(function (fn) { fn(); }); }
    return n;
  }

  db = hydrate();

  global.Store = {
    PRIORITIES: PRIORITIES, TASK_TYPES: TASK_TYPES, approvalsOn: approvalsOn, isApproval: isApproval, baseType: baseType,
    APPROVAL_STATES: APPROVAL_STATES, PROJECT_STATES: PROJECT_STATES,
    FIELD_TYPES: FIELD_TYPES, OPTION_COLORS: OPTION_COLORS,
    RECUR_FREQ: RECUR_FREQ, DEP_TYPES: DEP_TYPES,
    PALETTE: PALETTE,
    DUE_FILTERS: DUE_FILTERS, SORTS: SORTS, GROUPS: GROUPS,
    GANTT_ZOOMS: GANTT_ZOOMS, COLOR_BYS: COLOR_BYS, GANTT_COLS: GANTT_COLS,
    PROJECT_VIEWS: PROJECT_VIEWS, projectViews: projectViews, shownViews: shownViews, viewHidden: viewHidden, viewAlias: viewAlias,
    toggleProjectView: toggleProjectView,
    WORK_DAYS: WORK_DAYS, DEP_SHIFT: DEP_SHIFT,
    projectCsv: projectCsv, importTasksCsv: importTasksCsv,
    isWorkday: isWorkday, nextWorkday: nextWorkday,
    holidayName: holidayName, holidaysText: holidaysText, setHolidays: setHolidays,
    cssColor: cssColor,

    get db() { return db; },
    storageKind: storage.kind,
    setRemoteSave: setRemoteSave, replaceDb: replaceDb, snapshotJSON: snapshotJSON,
    SCHEMA: SCHEMA, mergeDocs: mergeDocs, normalizeDoc: normalizeDoc,
    setIdentity: setIdentity, identity: function () { return identity; }, merge3: merge3, kv: kv,
    guardRemote: guardRemote, detectPermChanges: detectPermChanges, permAlerts: permAlerts,
    revertPermAlert: revertPermAlert, dismissPermAlert: dismissPermAlert,
    lastEditAt: function () { return lastEditAt; }, lastMerge: function () { return lastMergeInfo; },
    bgCall: function (fn) { return bgWrap(fn)(); },
    validateUpload: validateUpload, integrityIssues: integrityIssues, repairRefs: repairRefs,
    repairIntegrity: repairIntegrity, integrityReport: integrityReport,
    saveBackup: saveBackup, listBackups: listBackups, restoreBackup: restoreBackup,
    logSyncProblem: logSyncProblem, syncLog: syncLog,
    wipeLocal: wipeLocal,
    onChange: onChange, commit: commit,
    snapshot: snapshot, undo: undo, canUndo: canUndo, undoMark: undoMark, parseNumber: csvNumber, redo: redo, canRedo: canRedo, undoLabel: undoLabel,
    saveError: saveError_,
    flushPersist: flushPersist,

    uid: uid, today: today, dayOf: dayOf, addDays: addDays, addMonths: addMonths,
    iso: iso, clone: clone, daysBetween: daysBetween,

    user: user, me: me, project: project, task: task, section: section,
    activeProjects: activeProjects,
    tasksInProject: tasksInProject, tasksInSection: tasksInSection,
    subtasks: subtasks, projectsOfTask: projectsOfTask,
    storiesOfTask: storiesOfTask, commentCount: commentCount, fieldValue: fieldValue,
    blockers: blockers, isBlocked: isBlocked, blocking: blocking,
    myTasks: myTasks, search: search, allTags: allTags,
    canSeeTask: canSeeTask, isTaskParticipant: isTaskParticipant,
    assignedByMe: assignedByMe, myCompleted: myCompleted,
    dueSoonCount: dueSoonCount, homeStats: homeStats,
    overdueCount: overdueCount, needsWatch: needsWatch, statusAt: statusAt,          // Sprint 1C
    inbox: inbox, unreadCount: unreadCount,
    defaultView: defaultView, fillView: fillView,
    viewGroups: viewGroups, matchesFilter: matchesFilter,
    taskDuration: taskDuration, autoSchedule: autoSchedule,
    setBaseline: setBaseline, clearBaseline: clearBaseline,
    sortItems: sortItems, projectStats: projectStats,

    quickAdd: quickAdd, searchDocs: searchDocs, createTask: createTask, createTasks: createTasks, updateTask: updateTask, saveNotes: saveNotes, deleteTask: deleteTask,
    deleteTasks: deleteTasks, duplicateTask: duplicateTask, moveTask: moveTask, reorderSubtask: reorderSubtask,
    DUP_KEYS: DUP_KEYS, assignCopies: assignCopies, mergeDuplicate: mergeDuplicate,
    createFollowUp: createFollowUp, setParent: setParent, promoteSubtask: promoteSubtask,
    fitParentDates: fitParentDates, subtasksOutside: subtasksOutside,
    nextOccurrence: nextOccurrence, canApprove: canApprove, firstRecurDate: firstRecurDate,
    /* Sprint 1B — สิทธิ์สร้างงาน การอนุมัติ และการเห็นงานของคนนอกโปรเจกต์ปิด */
    canCreateTask: canCreateTask, canArrangeIn: canArrangeIn, onDeny: onDeny,
    approvalDecided: approvalDecided, canResubmit: canResubmit, resubmitApproval: resubmitApproval,
    revealOutsiders: revealOutsiders, revealTo: revealTo, canAddMembers: canAddMembers,
    outsidersOf: outsidersOf,                                   // งานที่ยังไม่เกิด — ดูจากโปรเจกต์ปลายทาง
    joinOutsiders: joinOutsiders, handoverOutsiders: handoverOutsiders,   // เอางานเดิมเข้าโปรเจกต์ปิด / โอนงาน
    mentionedIn: function (text) { return parseMentions(String(text || '')); },
    TRASH_DAYS: TRASH_DAYS, trashItems: trashItems, trashExpires: trashExpires,
    restoreTrash: restoreTrash, purgeTrash: purgeTrash,
    checkDueReminders: checkDueReminders,
    NUMBER_FORMATS: NUMBER_FORMATS, CURRENCIES: CURRENCIES,
    formatNumber: formatNumber, setFieldFormat: setFieldFormat,
    addTaskToProject: addTaskToProject, removeTaskFromProject: removeTaskFromProject,
    addDependency: addDependency, removeDependency: removeDependency, depConflict: depConflict,
    setDependencyType: setDependencyType,
    toggleFollower: toggleFollower, toggleLike: toggleLike,
    addAttachment: addAttachment, removeAttachment: removeAttachment,
    addComment: addComment, addCommentWithFiles: addCommentWithFiles, CMT_FILES_MAX: CMT_FILES_MAX, setFieldValue: setFieldValue,
    story: story, repliesOf: repliesOf, editComment: editComment,
    deleteComment: deleteComment, togglePinComment: togglePinComment,
    textRefs: textRefs, plainText: plainText,
    bulkUpdate: bulkUpdate,

    markRead: markRead, markAllRead: markAllRead,
    archiveNotification: archiveNotification, archiveAll: archiveAll,

    /* 2a — งานส่วนตัว งานของฉัน กล่องแจ้งเตือน หน้าแรก */
    rootOf: rootOf, isPrivate: isPrivate,
    MT_RECENT: MT_RECENT, MT_GROUPS: MT_GROUPS, MT_SORTS: MT_SORTS, NOTEPAD_MAX: NOTEPAD_MAX,
    personalOf: personalOf, mtTasks: mtTasks, mtGroups: mtGroups, mtSectionOf: mtSectionOf,
    mtIsNew: mtIsNew, mtMarkSeen: mtMarkSeen, mtSetView: mtSetView, mtView: mtView, mtPeek: mtPeek, mtSection: mtSection,
    mtAddSection: mtAddSection, mtRenameSection: mtRenameSection,
    mtMoveSection: mtMoveSection, mtDeleteSection: mtDeleteSection,
    mtMove: mtMove, mtCreateTasks: mtCreateTasks,
    filesOfTasks: filesOfTasks, moveTaskDates: moveTaskDates,
    HOME_WIDGETS: HOME_WIDGETS, widgetHidden: widgetHidden, homeLayout: homeLayout, setHomeLayout: setHomeLayout,
    setNotepad: setNotepad, recentProjects: recentProjects, statusFeed: statusFeed,
    completedStats: completedStats,
    inboxList: inboxList, inboxPeople: inboxPeople, notification: notification,
    setNotifRead: setNotifRead, toggleBookmark: toggleBookmark,
    unarchiveNotification: unarchiveNotification, setInboxPref: setInboxPref,
    dndOf: dndOf, isDnd: isDnd, setDnd: setDnd,
    PROJ_NOTIFY: PROJ_NOTIFY, projNotifyOf: projNotifyOf, setProjNotify: setProjNotify,

    portfolios: portfolios, portfolio: portfolio, portfolioProjects: portfolioProjects, pfRequestStatus: pfRequestStatus,
    portfolioHidden: portfolioHidden, portfoliosOfProject: portfoliosOfProject,
    createPortfolio: createPortfolio, updatePortfolio: updatePortfolio,
    deletePortfolio: deletePortfolio, addToPortfolio: addToPortfolio,
    removeFromPortfolio: removeFromPortfolio, portfolioStats: portfolioStats,
    setPortfolioStatus: setPortfolioStatus, projectDates: projectDates,

    createProject: createProject, updateProject: updateProject,
    deleteProject: deleteProject, duplicateProject: duplicateProject, projectFirstDate: projectFirstDate,
    setProjectStatus: setProjectStatus, statusLog: statusLog, archiveProject: archiveProject,
    addSection: addSection, renameSection: renameSection,
    setStaleMoveTo: setStaleMoveTo, mergeFields: mergeFields, mergeFieldsPreview: mergeFieldsPreview, deleteSection: deleteSection, moveSection: moveSection, addSections: addSections, reorderSection: reorderSection, reorderField: reorderField,
    projectUsesPriority: projectUsesPriority, taskShowsPriority: taskShowsPriority, setProjectUsePriority: setProjectUsePriority,
    addField: addField, renameField: renameField, deleteField: deleteField,
    colWidth: colWidth, setColWidth: setColWidth, resetColWidths: resetColWidths,
    saveView: saveView, deleteSavedView: deleteSavedView,
    /* 2b — มุมมองของโปรเจกต์ */
    SV_MAX: SV_MAX, SV_KINDS: SV_KINDS, savedView: savedView, updateSavedView: updateSavedView,
    renameSavedView: renameSavedView, setDefaultTab: setDefaultTab, defaultTabTarget: defaultTabTarget,
    ME: ME, FILTER_OPS: FILTER_OPS, filterFields: filterFields, filterField: filterField,
    filterChoices: filterChoices, filterCount: filterCount, matchCond: matchCond, taskValue: taskValue,
    lastModified: lastModified, setSorts: setSorts, viewDiff: viewDiff, groupItems: groupItems,
    viewItems: viewItems, LIST_COLS: LIST_COLS, listColumns: listColumns, FOOT_FNS: FOOT_FNS,
    footValue: footValue, CARD_PARTS: CARD_PARTS, cardShows: cardShows, dropToGroups: dropToGroups,
    colorChoices: colorChoices, projView: projView, projectViewDefault: projectViewDefault, setProjectViewDefault: setProjectViewDefault, setProjView: setProjView,
    calPrefs: calPrefs, setCalPrefs: setCalPrefs, SEC_DUP_KEYS: SEC_DUP_KEYS,
    duplicateSection: duplicateSection, isImageAtt: isImageAtt, setCover: setCover, coverOf: coverOf,
    createTaskNear: createTaskNear,
    saveTaskTemplate: saveTaskTemplate, applyTaskTemplate: applyTaskTemplate,
    deleteTaskTemplate: deleteTaskTemplate,

    addUser: addUser, removeUser: removeUser, isRemovedUser: isRemovedUser, setCurrentUser: setCurrentUser,
    adoptIdentity: adoptIdentity, ROLES: ROLES, ROLE_CAPS: ROLE_CAPS,
    PROJECT_ACCESS: PROJECT_ACCESS, projectMembers: projectMembers, projectAccess: projectAccess,
    visibleProjects: visibleProjects, canInProject: canInProject,
    setProjectVisibility: setProjectVisibility, setProjectLocked: setProjectLocked,
    setProjectMember: setProjectMember, removeProjectMember: removeProjectMember,
    isAdmin: isAdmin, setRole: setRole, can: can, role: role, adminCount: adminCount,
    isLastActiveAdmin: function (id) { return lastActiveAdmin(user(id)); }, reindex: dropIndex,
    accessCap: accessCap, accessGrantCap: grantCap, setProjectOwner: function (id, o) { return setProjectOwner(id, o); },
    canShareWithTeam: canShareWithTeam, teamAddBlockers: teamAddBlockers, isLastProjectAdmin: lastProjectAdmin,
    openTasksOf: openTasksOf, handoverTasks: handoverTasks,
    projectRolesOf: projectRolesOf, emailProblem: emailProblem,   // Sprint 1B
    NOTIFY_KINDS: NOTIFY_KINDS, pref: pref, setPref: setPref, setNotifyPref: setNotifyPref,
    updateProfile: updateProfile, isAway: isAway,
    setPhoto: setPhoto, removePhoto: removePhoto,
    isStarred: isStarred, toggleStar: toggleStar, starredProjects: starredProjects,
    filesOfProject: filesOfProject,
    projectMessages: projectMessages, addProjectMessage: addProjectMessage,
    deleteProjectMessage: deleteProjectMessage,
    REACTIONS: REACTIONS, toggleReaction: toggleReaction,
    photoBytes: photoBytes, photoTotalBytes: photoTotalBytes,
    PHOTO_PX: PHOTO_PX, PHOTO_MAX_BYTES: PHOTO_MAX_BYTES,
    frequentCollaborators: frequentCollaborators,
    setActive: setActive, isActive: isActive,
    audit: audit, auditLog: auditLog, auditGroups: auditGroups, auditCsv: auditCsv,
   
    emptyOrgDb: emptyOrgDb, isTeamMode: isTeamMode, isRealMember: isRealMember, orgPeople: orgPeople, canSeePerson: canSeePerson,
    sampleSummary: sampleSummary, clearSampleData: clearSampleData,
    setSetting: setSetting,

    /* 2c — ค้นหา ฟิลด์ แท็ก นำเข้า/ส่งออก และงานดูแลโปรเจกต์ */
    batch: batch, searchAdv: searchAdv, parseQuery: parseQuery, hasOperators: hasOperators,
    SEARCH_BUILTIN: SEARCH_BUILTIN,
    savedSearches: savedSearches, savedSearch: savedSearch, saveSearch: saveSearch,
    updateSavedSearch: updateSavedSearch, deleteSavedSearch: deleteSavedSearch,
    fieldDef: fieldDef, fieldText: fieldText, taskCodes: taskCodes, findByCode: findByCode,
    fieldLib: fieldLib, libField: libField, libUsage: libUsage, updateFieldDef: updateFieldDef,
    createLibField: createLibField, addLibFieldToProject: addLibFieldToProject,
    promoteFieldToLib: promoteFieldToLib, deleteLibField: deleteLibField,
    tagTasks: tagTasks, renameTag: renameTag, deleteTag: deleteTag,
    CSV_TARGETS: CSV_TARGETS, CSV_NEW_TYPES: CSV_NEW_TYPES, csvPreview: csvPreview,
    importTasksCsvMapped: importTasksCsvMapped, csvPeople: csvPeople,
    projectJson: projectJson, myTasksIcs: myTasksIcs, projectIcs: projectIcs,
    projectRoles: projectRoles, setProjectRole: setProjectRole,
    requestAccess: requestAccess, pendingRequest: pendingRequest, accessRequestOf: accessRequestOf,
    accessRequestFor: accessRequestFor,
    canAnswerAccess: canAnswerAccess, answerAccess: answerAccess, accessOwner: accessOwner,
    convertToProject: convertToProject,
    setStaleDays: setStaleDays, runStaleCheck: runStaleCheck, setManager: setManager, canBeManager: canBeManager, setUserName: setUserName, subRollup: subRollup, missingRequiredFields: missingRequiredFields, setRequiredFields: setRequiredFields, setNextMeeting: setNextMeeting, setOrgLang: setOrgLang, setOrgPrivacy: setOrgPrivacy, slipOverdue: slipOverdue, createMeetingPage: createMeetingPage, openTasksInSections: openTasksInSections, carryOpenToNext: carryOpenToNext, bulkAddToProject: bulkAddToProject, bulkMoveSection: bulkMoveSection, bulkSetField: bulkSetField,
    bulkAddFollowers: bulkAddFollowers, bulkAddTag: bulkAddTag, bulkDependOn: bulkDependOn,
    bulkMerge: bulkMerge,

    /* 3a — อัตโนมัติ */
    AUTO_TRIGGERS: AUTO_TRIGGERS, AUTO_ACTIONS: AUTO_ACTIONS, AUTO_VARS: AUTO_VARS,
    AUTO_MAX_ACTS: AUTO_MAX_ACTS, AUTO_MAX_PATHS: AUTO_MAX_PATHS, AUTO_MAX_CONDS: AUTO_MAX_CONDS,
    AUTO_MANUAL_MAX: AUTO_MANUAL_MAX, AUTO_MAX_DEPTH: AUTO_MAX_DEPTH,
    automations: automations, automation: automation, canEditAutos: canEditAutos,
    saveAutomation: saveAutomation, setAutomationOn: setAutomationOn,
    ruleLibrary: ruleLibrary, saveRuleToLibrary: saveRuleToLibrary, deleteLibraryRule: deleteLibraryRule, libraryRuleFor: libraryRuleFor,
    duplicateAutomation: duplicateAutomation, deleteAutomation: deleteAutomation,
    manualAutomationsFor: manualAutomationsFor, runAutomation: runAutomation,
    autoRuns: autoRuns, autoForSection: autoForSection, autoTouchesSection: autoTouchesSection, autoDefaultSection: autoDefaultSection, autoTick: autoTick, autoDryRun: autoDryRun, autoIssue: autoIssue,
    autoFire: autoFire, autoRegister: autoRegister, shiftDate: shiftDate, quietBatch: quietBatch,

    /* 3b — ชนิดงาน ฟอร์ม เทมเพลต รายงานสถานะ */
    TYPE_MAX: TYPE_MAX, STATUS_MAX: STATUS_MAX, isBuiltinType: isBuiltinType, typeDef: typeDef, statusDef: statusDef,
    typeOf: typeOf, projectTypes: projectTypes, typeChoices: typeChoices, typeChoicesFor: typeChoicesFor,
    typeName: typeName, statusChoices: statusChoices, firstStatus: firstStatus, canEditTypes: canEditTypes,
    saveTaskType: saveTaskType, deleteTaskType: deleteTaskType, setDefaultType: setDefaultType,
    setTaskType: setTaskType, setTaskStatus: setTaskStatus,
    FORM_MAX: FORM_MAX, FORM_KINDS: FORM_KINDS, FORM_DEPTH: FORM_DEPTH, FORM_FILES_MAX: FORM_FILES_MAX,
    FORM_FILE_BYTES: FORM_FILE_BYTES, formKind: formKind, formById: formById, formVisible: formVisible,
    formDepth: formDepth, formTargets: formTargets, canEditForms: canEditForms, saveForm: saveForm,
    setFormOn: setFormOn, duplicateForm: duplicateForm, deleteForm: deleteForm, submitForm: submitForm,
    formsForHome: formsForHome, normalizeForm: normalizeForm,
    taskTemplatesFor: taskTemplatesFor, findTaskTemplate: findTaskTemplate, captureTaskTemplate: captureTaskTemplate,
    updateTaskTemplate: updateTaskTemplate, normTT: normTT,
    projectTemplates: projectTemplates, projectTemplate: projectTemplate, ptCanUse: ptCanUse, ptCanEdit: ptCanEdit,
    canSaveTemplate: canSaveTemplate, saveProjectTemplate: saveProjectTemplate,
    updateProjectTemplate: updateProjectTemplate, setTemplateAccess: setTemplateAccess,
    deleteProjectTemplate: deleteProjectTemplate, useProjectTemplate: useProjectTemplate,
    npdFormat: npdFormat, npdClean: npdClean, saveNpdFormat: saveNpdFormat, saveNpdPeople: saveNpdPeople, createPlannedProject: createPlannedProject,
    workdaysBetween: workdaysBetween,
    STATUS_BLOCKS: STATUS_BLOCKS, STATUS_HL: STATUS_HL, STATUS_PERIODS: STATUS_PERIODS,
    statusLayoutOf: statusLayoutOf, statusHighlights: statusHighlights, postStatusUpdate: postStatusUpdate,
    statusTemplates: statusTemplates, saveStatusTemplate: saveStatusTemplate,
    deleteStatusTemplate: deleteStatusTemplate, setStatusRemind: setStatusRemind,
    checkStatusReminders: checkStatusReminders,

    exportJSON: exportJSON, importJSON: importJSON, previewImport: previewImport, reset: reset
  };

  /* 3c — ภาพรวม แดชบอร์ด ประกาศ เส้นทางวิกฤต */
  var X3C = {
    RES_MAX: RES_MAX, FILE_BYTES: FILE_BYTES, DASH_MAX: DASH_MAX, MSG_ATT_MAX: MSG_ATT_MAX,
    canEditOverview: canEditOverview, addResource: addResource, removeResource: removeResource,
    moveResource: moveResource, setBrief: setBrief, projectMilestones: projectMilestones,
    addMilestone: addMilestone, setMsShow: setMsShow,
    DASH_KINDS: DASH_KINDS, DASH_X: DASH_X, DASH_UNITS: DASH_UNITS, DASH_DATES: DASH_DATES,
    normalizeWidget: normalizeWidget, dashWidgets: dashWidgets, canEditDash: canEditDash,
    saveWidget: saveWidget, deleteWidget: deleteWidget, duplicateWidget: duplicateWidget,
    moveWidget: moveWidget, setWidgetFull: setWidgetFull,
    dashFieldChoices: dashFieldChoices, fieldKind: fieldKind, dashItems: dashItems,
    chartData: chartData, dashClickTasks: dashClickTasks, catDefs: catDefs,
    findMessage: findMessage, addMessageReply: addMessageReply, deleteMessageReply: deleteMessageReply,
    toggleMessageFollow: toggleMessageFollow,
    criticalPath: criticalPath, bulkChain: bulkChain, previewDates: previewDates, applyDates: applyDates
  };
  Object.keys(X3C).forEach(function (k) { global.Store[k] = X3C[k]; });
  /* 3c ส่วนที่ 2 — หน้าเอกสาร เวลา สูตร อ้างอิง ตรวจรูป */
  var X3C2 = {
    PAGE_MAX: PAGE_MAX, PAGE_VERSIONS: PAGE_VERSIONS, PAGE_IMG_BYTES: PAGE_IMG_BYTES,
    pageLoc: pageLoc, canSeePage: canSeePage, canEditPage: canEditPage, canCommentPage: canCommentPage,
    projectPages: projectPages, myPages: myPages, visibleProjectPages: visibleProjectPages, movePageToProject: movePageToProject, notepadPage: notepadPage, ensureNotepadPage: ensureNotepadPage,
    createPage: createPage, savePage: savePage, restorePageVersion: restorePageVersion, deletePage: deletePage,
    setPagePrivate: setPagePrivate, addPageImage: addPageImage, pageImgMap: pageImgMap,
    addPageComment: addPageComment, replyPageComment: replyPageComment, resolvePageComment: resolvePageComment,
    deletePageComment: deletePageComment,
    pageTaskLines: pageTaskLines, tasksFromPage: tasksFromPage,          // Sprint 1C
    parseDuration: parseDuration, fmtMinutes: fmtMinutes, timeRollup: timeRollup, setEstimate: setEstimate,
    addTimeEntry: addTimeEntry, deleteTimeEntry: deleteTimeEntry, runningTimer: runningTimer,
    startTimer: startTimer, stopTimer: stopTimer, discardTimer: discardTimer, projectTimeCsv: projectTimeCsv,
    FORMULA_BUILTIN: FORMULA_BUILTIN, compileFormula: compileFormula, formulaText: formulaText,
    REF_KINDS: REF_KINDS, refItem: refItem, refNames: refNames, refSearch: refSearch, toggleRef: toggleRef,
    addProofPin: addProofPin, removeProofPin: removeProofPin, DASH_Y_EXTRA: DASH_Y_EXTRA
  };
  Object.keys(X3C2).forEach(function (k) { global.Store[k] = X3C2[k]; });
  /* 4a ส่วนที่ 1 — ทีม พอร์ตโฟลิโอแบบซ้อน ฟิลด์ rollup มุมมอง ประกาศของพอร์ตโฟลิโอ/ทีม */
  var X4A = {
    TEAM_PRIVACY: TEAM_PRIVACY, TEAM_RES_MAX: TEAM_RES_MAX, TEAM_PIN_MAX: TEAM_PIN_MAX,
    teams: teams, team: team, teamRole: teamRole, isTeamMember: isTeamMember, canSeeTeam: canSeeTeam,
    canStructureProject: canStructureProject, canManageTeam: canManageTeam, visibleTeams: visibleTeams, myTeams: myTeams, teamsOfUser: teamsOfUser,
    createTeam: createTeam, updateTeam: updateTeam, deleteTeam: deleteTeam, addTeamMember: addTeamMember,
    setTeamRole: setTeamRole, removeTeamMember: removeTeamMember, joinTeam: joinTeam,
    answerTeamRequest: answerTeamRequest, toggleTeamPin: toggleTeamPin, addTeamResource: addTeamResource,
    removeTeamResource: removeTeamResource, shareProjectWithTeam: shareProjectWithTeam,
    teamsOfProject: teamsOfProject, teamProjects: teamProjects, teamTasks: teamTasks,
    msgHost: msgHost, hostCan: hostCan, routeLabel: routeLabel, matchValue: matchValue,
    PF_FIELD_TYPES: PF_FIELD_TYPES, ROLLUP_FNS: ROLLUP_FNS, PF_FIELD_MAX: PF_FIELD_MAX, PF_GROUPS: PF_GROUPS,
    pfDescendants: pfDescendants, canNestPortfolio: canNestPortfolio, addPortfolioToPortfolio: addPortfolioToPortfolio,
    removePortfolioFromPortfolio: removePortfolioFromPortfolio,
    allProjectsUnder: allProjectsUnder, portfolioItems: portfolioItems, pfItemInfo: pfItemInfo,
    pfField: pfField, savePfField: savePfField, deletePfField: deletePfField, setPfValue: setPfValue,
    pfRollupSources: pfRollupSources, pfFieldValue: pfFieldValue,
    pfDefaultView: pfDefaultView, pfFillView: pfFillView, pfFilterFields: pfFilterFields, pfItemValue: pfItemValue,
    pfViewItems: pfViewItems, pfViewGroups: pfViewGroups, pfView: pfView, setPfView: setPfView,
    pfSavedView: pfSavedView, pfSaveView: pfSaveView, pfUpdateView: pfUpdateView, pfDeleteView: pfDeleteView,
    pfSetDefaultTab: pfSetDefaultTab, postPortfolioUpdate: postPortfolioUpdate, pfRollup: pfRollup, pfSetDates: pfSetDates, pfBulk: pfBulk, pfAllTasks: pfAllTasks
  };
  Object.keys(X4A).forEach(function (k) { global.Store[k] = X4A[k]; });

  /* ======================================================================
   * Portfolios 2 — เก็บพอร์ต เทมเพลตประจำพอร์ต ล็อกให้แอดมินปรับแต่ง ความสำคัญรายโปรเจกต์
   * f.archived { at, by } | null · f.templateIds[] · settings.pfAdminOnly
   * ====================================================================== */
  function pfAdminOnly() { return !!(db.settings && db.settings.pfAdminOnly); }
  /** แก้ฟิลด์/ค่าฟิลด์/คอลัมน์/แชร์/สมาชิก/เก็บพอร์ต — ปกติ = can('structure'); เปิดล็อกแล้วต้องเป็นแอดมิน */
  function pfCan() { return can('structure') && (!pfAdminOnly() || isAdmin()); }
  function setPfAdminOnly(v) {
    if (!isAdmin()) return false;
    snapshot('ตั้งสิทธิ์ปรับแต่งพอร์ตโฟลิโอ');
    db.settings = db.settings || {};
    db.settings.pfAdminOnly = !!v;
    audit('settings.pfAdminOnly', v ? 'เฉพาะผู้ดูแลระบบ' : 'ทุกคนที่แก้โครงสร้างได้');
    commit();
    return true;
  }
  function archivePortfolio(id) {
    var f = portfolio(id);
    if (!f || !pfCan() || f.archived) return false;
    snapshot('เก็บพอร์ตโฟลิโอ');
    f.archived = { at: today(), by: db.currentUserId };
    audit('portfolio.archive', f.name);
    commit();
    return true;
  }
  function restorePortfolio(id) {
    var f = portfolio(id);
    if (!f || !pfCan() || !f.archived) return false;
    snapshot('คืนค่าพอร์ตโฟลิโอ');
    f.archived = null;
    audit('portfolio.restore', f.name);
    commit();
    return true;
  }
  function setPortfolioTemplates(id, ids) {
    var f = portfolio(id);
    if (!f || !pfCan()) return false;
    var ok = {};
    projectTemplates().forEach(function (t) { ok[t.id] = true; });
    snapshot('ตั้งเทมเพลตของพอร์ตโฟลิโอ');
    f.templateIds = (ids || []).filter(function (x, i, a) { return ok[x] && a.indexOf(x) === i; });
    audit('portfolio.templates', f.name, '{n} เทมเพลต', { n: f.templateIds.length });
    commit();
    return true;
  }
  /** เทมเพลตที่ผูกกับพอร์ต (เฉพาะที่ยังใช้ได้) */
  function portfolioTemplates(id) {
    var f = portfolio(id);
    if (!f) return [];
    var all = projectTemplates();
    return (f.templateIds || []).map(function (t) { return all.filter(function (x) { return x.id === t; })[0]; }).filter(Boolean);
  }
  function setProjectPriority(pid, val) {
    var p = project(pid);
    if (!p || !can('structure') || !canInProject(pid, 'edit') || !PRIORITIES.some(function (x) { return x.id === val; })) return false;
    var nv = val === 'none' ? null : val;
    if ((p.priority || null) === nv) return false;
    snapshot('ตั้งความสำคัญโปรเจกต์');
    p.priority = nv;
    audit('project.priority', p.name, nv || 'none');
    commit();
    return true;
  }
  var X_PF2 = { pfCan: pfCan, pfAdminOnly: pfAdminOnly, setPfAdminOnly: setPfAdminOnly, archivePortfolio: archivePortfolio,
    restorePortfolio: restorePortfolio, setPortfolioTemplates: setPortfolioTemplates, portfolioTemplates: portfolioTemplates,
    setProjectPriority: setProjectPriority, priRank: priRank };
  Object.keys(X_PF2).forEach(function (k) { global.Store[k] = X_PF2[k]; });
  /* 4a ส่วนที่ 2 — เป้าหมาย */
  var X4B = {
    GOAL_STATES: GOAL_STATES, GOAL_OUTCOMES: GOAL_OUTCOMES, GOAL_PERIODS: GOAL_PERIODS, GOAL_SRCS: GOAL_SRCS,
    fyStart: fyStart, fyOf: fyOf, periodRange: periodRange, periodLabel: periodLabel,
    goals: goals, goal: goal, canSeeGoal: canSeeGoal, canEditGoal: canEditGoal, visibleGoals: visibleGoals,
    subGoals: subGoals, goalAncestors: goalAncestors, goalDescendants: goalDescendants, goalProgress: goalProgress,
    goalValueText: goalValueText, createGoal: createGoal, updateGoal: updateGoal, setGoalValue: setGoalValue,
    deleteGoal: deleteGoal, postGoalUpdate: postGoalUpdate, closeGoal: closeGoal, reopenGoal: reopenGoal,
    addGoalComment: addGoalComment, deleteGoalComment: deleteGoalComment, toggleGoalRel: toggleGoalRel,
    setGoalField: setGoalField,
    setGoalSettings: setGoalSettings, goalsOfItem: goalsOfItem, myGoals: myGoals, goalsCsv: goalsCsv,
    checkGoalReminders: checkGoalReminders, taskDone: taskDone
  };
  Object.keys(X4B).forEach(function (k) { global.Store[k] = X4B[k]; });

  /* ======================================================================
   * 4b — ภาระงาน (workload) ช่วงไม่อยู่หลายช่วง ความจุ ไทม์ชีต รายงานรวม
   * ====================================================================== */

  /* ค่าคงที่ของ 4b อยู่บนสุดของไฟล์ (ใกล้ SCHEMA) เพราะ migrate() ถูกเรียกตอนโหลดก่อนถึงบรรทัดนี้ */
  function migrate4b(d) {
    d.users.forEach(function (u) {
      if (!Array.isArray(u.awayRanges)) {
        u.awayRanges = [];
        /* สถานะไม่อยู่แบบเดิมมีแค่ "ถึงวันไหน" — กลายเป็นช่วงที่ไม่มีวันเริ่ม (นับว่าเริ่มไปแล้ว) */
        if (u.away && u.away.until) u.awayRanges.push({ id: 'aw_' + String(u.id).slice(-8) + '_0', from: null, to: u.away.until, note: u.away.note || '' });
      }
      u.awayRanges = u.awayRanges.filter(function (r) { return r && r.id && ISO_RE.test(r.to || ''); });
      u.awayRanges.forEach(function (r) { if (r.from && !ISO_RE.test(r.from)) r.from = null; r.note = String(r.note || ''); });
      u.away = awayMirror(u);
    });
    d.timesheets = Array.isArray(d.timesheets) ? d.timesheets.filter(function (x) { return x && x.id && x.userId && ISO_RE.test(x.week || ''); }) : [];
    d.timesheets.forEach(function (x) {
      if (!TS_STATES.some(function (s) { return s.id === x.status; })) x.status = 'draft';
      x.hist = Array.isArray(x.hist) ? x.hist.slice(-30) : [];
    });
    d.reports = Array.isArray(d.reports) ? d.reports.filter(function (r) { return r && r.id; }) : [];
    d.reports.forEach(normalizeReport);
    d.settings = d.settings || {};
    if (!Array.isArray(d.settings.timeCats)) d.settings.timeCats = TIME_CATS_DEFAULT.slice();
    if (!Array.isArray(d.settings.tsReviewers)) d.settings.tsReviewers = [];
    d.projects.forEach(function (p) {
      p.embeds = Array.isArray(p.embeds) ? p.embeds.filter(function (e) { return e && e.id && e.url; }) : [];
    });
  }

  /* ---------- ช่วงไม่อยู่ (หลายช่วง) ----------
   * user.awayRanges = [{ id, from (null = เริ่มไปแล้ว), to, note }]
   * user.away ยังเก็บไว้เป็นสำเนาของช่วงที่ครอบวันนี้ ({ until, note }) ให้ข้อมูล/โค้ดเดิมอ่านได้ */
  function awayMirror(u, onDay) {
    var d = onDay || today();
    var r = (u.awayRanges || []).filter(function (x) { return (!x.from || x.from <= d) && x.to >= d; })[0];
    return r ? { until: r.to, note: r.note || '' } : null;
  }
  function awayRanges(userId) {
    var u = user(userId || db.currentUserId);
    return u && Array.isArray(u.awayRanges) ? u.awayRanges : [];
  }
  /** ช่วงที่ครอบวันนั้น (ไม่ระบุ = วันนี้) หรือ null */
  function awayOn(userId, date) {
    var d = date || today(), rs = awayRanges(userId);
    for (var i = 0; i < rs.length; i++) if ((!rs[i].from || rs[i].from <= d) && rs[i].to >= d) return rs[i];
    return null;
  }
  /** สำหรับป้าย "ไม่อยู่ถึง …" { until, note, from } หรือ null */
  function awayNow(userId) {
    var r = awayOn(userId);
    return r ? { until: r.to, note: r.note || '', from: r.from } : null;
  }
  function canEditPerson(userId) { return isActive() && !!user(userId) && (userId === db.currentUserId || isAdmin()); }
  function addAwayRange(userId, from, to, note) {
    var u = user(userId);
    if (!u || !canEditPerson(userId) || !ISO_RE.test(to || '') || (from && !ISO_RE.test(from))) return null;
    if (from && from > to) { var x = from; from = to; to = x; }
    snapshot('ตั้งช่วงไม่อยู่');
    var r = { id: uid('aw'), from: from || null, to: to, note: String(note || '').trim().slice(0, 140) };
    var td = today();
    /* ช่วงที่จบไปนานแล้วตัดทิ้งเมื่อเกินจำนวน เก็บที่ยังไม่จบไว้ก่อนเสมอ */
    u.awayRanges = (u.awayRanges || []).concat([r]).sort(function (a, b) { return (a.from || '') < (b.from || '') ? -1 : 1; });
    while (u.awayRanges.length > AWAY_MAX) {
      var old = u.awayRanges.filter(function (y) { return y.to < td; })[0];
      if (!old) break;
      u.awayRanges = u.awayRanges.filter(function (y) { return y !== old; });
    }
    u.away = awayMirror(u);
    audit('user.away', userId === db.currentUserId ? null : u.name, (r.from || '…') + ' – ' + r.to);
    commit();
    return r;
  }
  function removeAwayRange(userId, id) {
    var u = user(userId);
    if (!u || !canEditPerson(userId) || !(u.awayRanges || []).some(function (r) { return r.id === id; })) return false;
    snapshot('ลบช่วงไม่อยู่');
    u.awayRanges = u.awayRanges.filter(function (r) { return r.id !== id; });
    u.away = awayMirror(u);
    audit('user.back', userId === db.currentUserId ? null : u.name, null);
    commit();
    return true;
  }
  /** วันในช่วง [from, to] ที่ไม่อยู่ { iso: true } */
  function awayDays(userId, from, to) {
    var out = {};
    awayRanges(userId).forEach(function (r) {
      var a = r.from && r.from > from ? r.from : from, b = r.to < to ? r.to : to;
      for (var d = a, g = 0; d <= b && g < 800; d = addDays(d, 1), g++) out[d] = true;
    });
    return out;
  }

  /* ---------- ความจุงานต่อวัน ----------
   * user.prefs.capacity = { count, h, pt, pct } — จำนวนงาน / ชั่วโมง / พอยต์ / เปอร์เซ็นต์ ต่อวันทำงาน
   * เจ้าตัวกับผู้ดูแลระบบแก้ได้ */
  function capacityOf(userId) {
    var u = user(userId), c = (u && u.prefs && u.prefs.capacity) || {};
    var out = {};
    Object.keys(CAP_DEFAULT).forEach(function (k) {
      var v = +c[k];
      out[k] = isFinite(v) && v >= 0 && c[k] !== null && c[k] !== '' && c[k] !== undefined ? v : CAP_DEFAULT[k];
    });
    return out;
  }
  function setCapacity(userId, patch) {
    var u = user(userId);
    if (!u || !canEditPerson(userId) || !patch) return false;
    var cur = capacityOf(userId), next = {};
    Object.keys(CAP_DEFAULT).forEach(function (k) {
      var v = k in patch ? +patch[k] : cur[k];
      next[k] = isFinite(v) ? Math.max(0, Math.min(1000, Math.round(v * 100) / 100)) : cur[k];
    });
    if (JSON.stringify(next) === JSON.stringify(cur)) return false;
    snapshot('ตั้งความจุงาน');
    u.prefs = u.prefs || {};
    u.prefs.capacity = next;
    audit('user.capacity', u.name, '{h} ชม./วัน · {c} งาน/วัน', { h: next.h, c: next.count });
    commit();
    return true;
  }

  /* ---------- ภาระงาน ----------
   * scope = { kind: 'project', id } | { kind: 'portfolio', id } | { kind: 'all', team: '' | teamId }
   * cfg   = { measure: 'count' | 'effort', src: 'estimate' | 'field:<id>', unit: 'h' | 'pt' | 'pct', zoom: 'day' | 'week' | 'month', anchor }
   * งานที่ยังไม่เสร็จ มีผู้รับผิดชอบ และมีวัน — นับต่อวัน แล้วรวมเป็นช่องตามระดับซูม
   * แบบนับงาน: งานหนึ่งชิ้นนับ 1 ทุกวันทำงานในช่วงของมัน
   * แบบแรงงาน: ชั่วโมง/พอยต์กระจายเท่า ๆ กันบนวันทำงานในช่วง ส่วน % คือสัดส่วนต่อวัน (ไม่กระจาย) */
  var WL_ZOOMS = ['day', 'week', 'month'];
  function wlDefaultCfg() { return { measure: 'count', src: 'estimate', unit: 'h', zoom: 'week', anchor: null }; }
  function wlScopeKey(scope) { return scope.kind === 'all' ? 'all' : scope.kind + ':' + scope.id; }
  /** ตั้งค่าที่จำไว้ต่อคนต่อขอบเขต (เงียบ ๆ ไม่มีจุดย้อนกลับ) */
  function wlCfg(scope) {
    var st = personalOf(), c = (st.wl && st.wl[wlScopeKey(scope)]) || {};
    var out = wlDefaultCfg();
    if (c.measure === 'effort') out.measure = 'effort';
    if (typeof c.src === 'string' && (c.src === 'estimate' || c.src.indexOf('field:') === 0)) out.src = c.src;
    if (['h', 'pt', 'pct'].indexOf(c.unit) >= 0) out.unit = c.unit;
    if (WL_ZOOMS.indexOf(c.zoom) >= 0) out.zoom = c.zoom;
    if (typeof c.team === 'string') out.team = c.team;
    return out;
  }
  function setWlCfg(scope, patch) {
    if (!me()) return false;
    var st = personalOf();
    if (!isObj(st.wl)) st.wl = {};
    var k = wlScopeKey(scope), cur = st.wl[k] || {};
    Object.keys(patch || {}).forEach(function (x) { if (x !== 'anchor') cur[x] = patch[x]; });
    st.wl[k] = cur;
    persist();
    return true;
  }
  function wlProjects(scope) {
    if (scope.kind === 'project') return project(scope.id) && projectAccess(scope.id) ? [project(scope.id)] : [];
    if (scope.kind === 'portfolio') return portfolio(scope.id) ? allProjectsUnder(scope.id) : [];
    if (scope.kind === 'team' || (scope.kind === 'all' && scope.team)) return teamProjects(scope.team || scope.id);
    return visibleProjects();
  }
  function taskWorkMode(t) {
    var root = rootOf(t), ms = root ? (index().memByTask[root.id] || []) : [];
    var p = ms.length ? project(ms[0].projectId) : null;
    var m = p && p.workDays;
    return !m || m === 'all' ? 'mon-fri' : m;
  }
  /** วันทำงานในช่วงของงาน (ไม่มีวันทำงานเลย = ใช้ทุกวันในช่วง) */
  function taskDays(t) {
    var s = isDay(t.startOn) ? t.startOn : t.dueOn, e = isDay(t.dueOn) ? t.dueOn : t.startOn;
    if (!isDay(s) || !isDay(e)) return [];         // วันที่เสีย (ไฟล์แก้มือ/นำเข้า) — addDays คืนค่าเดิมวนไม่จบ หน้าค้างทั้งแท็บ
    if (s > e) { var x = s; s = e; e = x; }
    if (daysBetween(s, e) > 400) s = addDays(e, -400);
    var mode = taskWorkMode(t), days = [], all = [];
    for (var d = s; d <= e; d = addDays(d, 1)) { all.push(d); if (isWorkday(d, mode)) days.push(d); }
    return days.length ? days : all;
  }
  /** ค่าแรงงานของงานหนึ่งชิ้น — null = ไม่มีค่า (ไม่นับในแบบแรงงาน) */
  function effortOf(t, cfg) {
    if (cfg.measure !== 'effort') return 1;
    if (cfg.src === 'estimate') return t.estimate == null ? null : t.estimate / 60;
    var fid = String(cfg.src || '').slice(6);
    var v = fid ? fieldValue(t.id, fid) : null;
    return v === null || v === undefined || v === '' || isNaN(+v) ? null : +v;
  }
  /** ฟิลด์ตัวเลขที่ใช้เป็นแรงงานได้ (ของโปรเจกต์ในขอบเขต + คลังฟิลด์) */
  function wlEffortFields(scope) {
    var seen = {}, out = [];
    var add = function (f, p) {
      if (!f || seen[f.id] || fieldKind(f) !== 'number') return;
      seen[f.id] = true;
      var lib = (db.fieldLib || []).some(function (x) { return x.id === f.id; });
      out.push({ id: f.id, name: f.name + (!lib && p && scope.kind !== 'project' ? ' (' + p.name + ')' : ''), lib: lib });
    };
    (db.fieldLib || []).forEach(function (f) { add(f, null); });
    /* ภาระงานรวมทั้งองค์กรใช้ได้เฉพาะคลังฟิลด์ — ฟิลด์ของโปรเจกต์เดียวมีค่าแค่ในโปรเจกต์นั้น */
    if (scope.kind !== 'all' || scope.team) {
      wlProjects(scope).forEach(function (p) { (p.fields || []).forEach(function (f) { add(fieldDef(f.id) || f, p); }); });
    }
    return out;
  }
  function wlCols(zoom, anchor) {
    var a = anchor && ISO_RE.test(anchor) ? anchor : today(), cols = [], i, s;
    var mon = function (d) { return addDays(d, -((new Date(d + 'T00:00:00').getDay() + 6) % 7)); };
    if (zoom === 'day') {
      s = mon(a);
      for (i = 0; i < 21; i++) { var dd = addDays(s, i); cols.push({ key: dd, from: dd, to: dd }); }
    } else if (zoom === 'month') {
      s = a.slice(0, 8) + '01';
      for (i = 0; i < 6; i++) { var m0 = addMonths(s, i); cols.push({ key: m0, from: m0, to: addDays(addMonths(m0, 1), -1) }); }
    } else {
      s = mon(a);
      for (i = 0; i < 12; i++) { var w0 = addDays(s, i * 7); cols.push({ key: w0, from: w0, to: addDays(w0, 6) }); }
    }
    return cols;
  }
  function wlStep(zoom, anchor, dir) {
    var a = anchor && ISO_RE.test(anchor) ? anchor : today();
    if (!dir) return today();
    if (zoom === 'day') return addDays(a, 7 * dir);
    if (zoom === 'month') return addMonths(a, 3 * dir);
    return addDays(a, 28 * dir);
  }
  /** งานในขอบเขต (ยังไม่เสร็จ มีผู้รับผิดชอบ มีวัน เห็นได้) รวมงานย่อยทุกชั้น ไม่ซ้ำ */
  function wlTasks(scope) {
    var out = [], seen = {};
    var walk = function (t, g) {
      if (seen[t.id]) return;
      seen[t.id] = true;
      if (!t.completed && t.assigneeId && (t.dueOn || t.startOn) && canSeeTask(t.id)) out.push(t);
      if (g < 6) subtasks(t.id).forEach(function (s) { walk(s, g + 1); });
    };
    if (scope.kind === 'all' && !scope.team) {
      db.tasks.forEach(function (t) {
        if (seen[t.id]) return;
        seen[t.id] = true;
        if (!t.completed && t.assigneeId && (t.dueOn || t.startOn) && canSeeTask(t.id)) out.push(t);
      });
      return out;
    }
    wlProjects(scope).forEach(function (p) { tasksInProject(p.id).forEach(function (x) { walk(x.task, 0); }); });
    return out;
  }
  /** คนที่แสดงเป็นแถว — ผู้รับผิดชอบงานในขอบเขต + สมาชิก (โปรเจกต์ที่มีรายชื่อ / ทีม) */
  function wlPeople(scope, tasks) {
    var seen = {}, out = [];
    var add = function (u) { if (u && !seen[u] && user(u) && user(u).active !== false && (!isTeamMode() || isRealMember(user(u)))) { seen[u] = true; out.push(u); } };
    if (scope.kind === 'project') projectMembers(scope.id).forEach(function (m) { add(m.userId); });
    var tid = scope.kind === 'all' ? scope.team : null;
    if (tid && team(tid)) team(tid).members.forEach(function (m) { add(m.u); });
    tasks.forEach(function (t) { if (!tid || isTeamMember(tid, t.assigneeId)) add(t.assigneeId); });
    if (scope.kind === 'all' && !tid) add(db.currentUserId);
    return out.sort(function (a, b) {
      if (a === db.currentUserId) return -1;
      if (b === db.currentUserId) return 1;
      return user(a).name.localeCompare(user(b).name);
    });
  }
  function workload(scope, cfg) {
    cfg = cfg || wlDefaultCfg();
    var cols = wlCols(cfg.zoom, cfg.anchor);
    var from = cols[0].from, to = cols[cols.length - 1].to;
    var tasks = wlTasks(scope);
    var people = wlPeople(scope, tasks);
    var capKey = cfg.measure === 'effort' ? cfg.unit : 'count';
    var noEffort = 0;
    /* Sprint 1C — งานเลยกำหนดที่ยังไม่เสร็จเดิมหลุดจากตารางเพราะวันของมันอยู่ก่อนช่วงที่แสดง
     * คนที่ค้าง 6 งานจึงดูว่างอยู่ (5/15) และไม่มีใครเกินความจุ ทั้งที่งานค้างยังต้องทำอยู่ดี
     * นับงานค้างไว้ที่ "วันนี้" (เมื่อวันนี้อยู่ในช่วงที่แสดง) และนับจำนวนค้างของแต่ละคนไว้ขึ้นป้ายเตือน */
    var td = today(), nowIn = td >= from && td <= to;
    var rows = people.map(function (u) {
      var cap = capacityOf(u)[capKey], away = awayDays(u, from, to);
      var daily = {}, list = [], warn = [], lateN = 0;
      tasks.forEach(function (t) {
        if (t.assigneeId !== u) return;
        var days = taskDays(t);
        var late = !!(t.dueOn && t.dueOn < td);
        if (late) { lateN++; if (nowIn) days = [td]; }
        if (!days.length || days[days.length - 1] < from || days[0] > to) return;
        var e = effortOf(t, cfg);
        if (late && nowIn) {
          if (e === null) { noEffort++; list.push({ t: t, s: td, e: td, v: null, late: true }); return; }
          daily[td] = (daily[td] || 0) + e;
          list.push({ t: t, s: td, e: td, v: e, late: true });
          if (away[td]) warn.push(t.id);
          return;
        }
        if (e === null) { noEffort++; list.push({ t: t, s: t.startOn || t.dueOn, e: t.dueOn || t.startOn, v: null }); return; }
        var per = cfg.measure === 'effort' && cfg.unit !== 'pct' ? e / days.length : e;
        var hitAway = false;
        days.forEach(function (d) {
          if (d < from || d > to) return;
          daily[d] = (daily[d] || 0) + per;
          if (away[d]) hitAway = true;
        });
        var s0 = t.startOn || t.dueOn, e0 = t.dueOn || t.startOn;
        list.push({ t: t, s: s0 < e0 ? s0 : e0, e: s0 < e0 ? e0 : s0, v: e });
        if (hitAway) warn.push(t.id);
      });
      var cells = cols.map(function (c) {
        var v = 0, capC = 0, awayN = 0, n = 0;
        for (var d = c.from; d <= c.to; d = addDays(d, 1)) {
          n++;
          v += daily[d] || 0;
          var wd = isWorkday(d, 'mon-fri');
          if (away[d]) awayN++;
          else if (wd) capC += cap;
        }
        v = Math.round(v * 100) / 100;
        return { v: v, cap: Math.round(capC * 100) / 100, away: awayN, days: n, over: v > capC + 1e-9 && v > 0 };
      });
      list.sort(function (a, b) { return a.s < b.s ? -1 : a.s > b.s ? 1 : 0; });
      return { uid: u, cells: cells, tasks: list, warn: warn, cap: cap, late: lateN,
        over: cells.some(function (c) { return c.over; }) };
    });
    return { cols: cols, rows: rows, from: from, to: to, cfg: cfg, capKey: capKey, noEffort: noEffort };
  }
  /** ลากในภาระงาน — เลื่อนวัน (คงความยาวช่วง) และ/หรือเปลี่ยนผู้รับผิดชอบ ย้อนกลับได้ในครั้งเดียว */
  function wlMove(taskId, delta, toUser) {
    var t = task(taskId);
    if (!t || !can('write', taskId)) return false;
    delta = parseInt(delta, 10) || 0;
    var reassign = toUser && toUser !== t.assigneeId && user(toUser);
    if (!delta && !reassign) return false;
    batch('ย้ายงานในภาระงาน', null, function () {
      var patch = {};
      if (delta) {
        if (t.startOn) patch.startOn = addDays(t.startOn, delta);
        if (t.dueOn) patch.dueOn = addDays(t.dueOn, delta);
      }
      if (reassign) patch.assigneeId = toUser;
      updateTask(taskId, patch);
    });
    return true;
  }

  /* ---------- ไทม์ชีต ----------
   * db.timesheets = [{ id, userId, week (วันจันทร์), status: draft|submitted|approved|rejected, submittedAt, minutes,
   *                    reviewedBy, reviewedAt, note, hist: [{ s, by, at, note }] }]
   * ส่งแล้วหรืออนุมัติแล้ว = ล็อก รายการเวลาของคนนั้นในสัปดาห์นั้นแก้/เพิ่ม/ลบไม่ได้ (ดึงกลับได้ก่อนมีคนตรวจ)
   * ผู้ตรวจ = ผู้ดูแลระบบ + รายชื่อผู้ตรวจที่ตั้งไว้ + ผู้ดูแลโปรเจกต์ของงานที่ลงเวลาไว้ในสัปดาห์นั้น */
  function weekOf(d) {
    d = d && ISO_RE.test(d) ? d : today();
    return addDays(d, -((new Date(d + 'T00:00:00').getDay() + 6) % 7));
  }
  function tsFind(userId, week) {
    return (db.timesheets || []).filter(function (x) { return x.userId === userId && x.week === week; })[0] || null;
  }
  function tsById(id) { return (db.timesheets || []).filter(function (x) { return x.id === id; })[0] || null; }
  function tsStatus(userId, week) { var x = tsFind(userId, week); return x ? x.status : 'draft'; }
  function tsLocked(userId, date) {
    if (!date || !ISO_RE.test(date)) return false;
    var x = tsFind(userId, weekOf(date));
    return !!x && (x.status === 'submitted' || x.status === 'approved');
  }
  function weekEntries(userId, week) {
    var end = addDays(week, 6), out = [];
    db.tasks.forEach(function (t) {
      (t.time || []).forEach(function (e) {
        if (e.userId === userId && e.date >= week && e.date <= end) out.push({ t: t, e: e });
      });
    });
    return out;
  }
  function taskProjectName(t) {
    var r = rootOf(t), ms = r ? (index().memByTask[r.id] || []) : [];
    var p = ms.length ? project(ms[0].projectId) : null;
    return p ? p.name : '';
  }
  /** ตารางรายสัปดาห์ { days[7], rows[{ t, see, project, cells[7], total, billable: true|false|null|'mixed', category }], col[7], total, billable, ts } */
  function timesheetGrid(userId, week, extraIds) {
    week = weekOf(week);
    var days = [];
    for (var i = 0; i < 7; i++) days.push(addDays(week, i));
    var rows = {}, order = [];
    var row = function (t) {
      if (!rows[t.id]) {
        rows[t.id] = { t: t, see: canSeeTask(t.id), project: taskProjectName(t), cells: [0, 0, 0, 0, 0, 0, 0], total: 0,
          billable: undefined, category: undefined, n: 0 };
        order.push(t.id);
      }
      return rows[t.id];
    };
    weekEntries(userId, week).forEach(function (x) {
      var r = row(x.t), k = daysBetween(week, x.e.date);
      r.cells[k] += +x.e.minutes || 0;
      r.total += +x.e.minutes || 0;
      r.n++;
      var b = x.e.billable == null ? null : !!x.e.billable;
      r.billable = r.billable === undefined ? b : (r.billable === b ? b : 'mixed');
      var c = x.e.category || '';
      r.category = r.category === undefined ? c : (r.category === c ? c : '*');
    });
    (extraIds || []).forEach(function (id) { var t = task(id); if (t && !rows[id]) row(t); });
    var col = [0, 0, 0, 0, 0, 0, 0], total = 0, bill = 0;
    var list = order.map(function (id) {
      var r = rows[id];
      if (r.billable === undefined) r.billable = null;
      if (r.category === undefined) r.category = '';
      r.cells.forEach(function (m, k) { col[k] += m; });
      total += r.total;
      if (r.billable === true) bill += r.total;
      return r;
    });
    weekEntries(userId, week).forEach(function (x) { if (x.e.billable === true && rows[x.t.id] && rows[x.t.id].billable === 'mixed') bill += +x.e.minutes || 0; });
    return { userId: userId, week: week, days: days, rows: list, col: col, total: total, billable: bill,
      ts: tsFind(userId, week), status: tsStatus(userId, week), locked: tsLocked(userId, week) };
  }
  /** ตั้งเวลารวมของช่องตาราง (งาน × วัน) ของตัวเอง — ปรับรายการล่าสุด เพิ่มใหม่ หรือลบเมื่อเป็น 0 */
  function setTimeCell(taskId, date, minutes, meta) {
    var t = task(taskId), me0 = db.currentUserId;
    if (!t || !ISO_RE.test(date || '') || !can('comment', taskId) || tsLocked(me0, date)) return false;
    minutes = Math.max(0, Math.min(24 * 60, Math.round(+minutes || 0)));
    t.time = t.time || [];
    var mine = t.time.filter(function (e) { return e.userId === me0 && e.date === date; });
    var cur = mine.reduce(function (a, e) { return a + (+e.minutes || 0); }, 0);
    if (cur === minutes) return false;
    snapshot('แก้ไทม์ชีต');
    if (!minutes) t.time = t.time.filter(function (e) { return mine.indexOf(e) < 0; });
    else if (!mine.length) {
      var x = { id: uid('te'), userId: me0, date: date, minutes: minutes, note: '',
        billable: meta && meta.billable != null ? !!meta.billable : null, category: (meta && meta.category) || null };
      t.time.push(x);
      log(taskId, 'บันทึกเวลา {v}', { v: fmtMinutes(minutes) });
      autoFire('timelog', taskId, { minutes: minutes, billable: x.billable });
    } else {
      var diff = minutes - cur, last = mine[mine.length - 1];
      if ((+last.minutes || 0) + diff > 0) last.minutes = (+last.minutes || 0) + diff;
      else {
        mine[0].minutes = minutes;
        t.time = t.time.filter(function (e) { return mine.indexOf(e) <= 0; });
      }
    }
    commit();
    return true;
  }
  /** ตั้งเก็บเงินได้/หมวดให้รายการของตัวเองทั้งแถว (งานเดียวในสัปดาห์นั้น) */
  function setTimeRowMeta(taskId, week, patch) {
    var t = task(taskId), me0 = db.currentUserId;
    week = weekOf(week);
    if (!t || !patch || tsLocked(me0, week)) return false;
    var end = addDays(week, 6);
    var list = (t.time || []).filter(function (e) { return e.userId === me0 && e.date >= week && e.date <= end; });
    if (!list.length) return false;
    snapshot('แก้ไทม์ชีต');
    list.forEach(function (e) {
      if ('billable' in patch) e.billable = patch.billable === null ? null : !!patch.billable;
      if ('category' in patch) e.category = patch.category || null;
    });
    commit();
    return true;
  }
  function tsReviewersFor(x) {
    var out = {};
    db.users.forEach(function (u) { if (u.role === 'admin' && u.active !== false) out[u.id] = true; });
    ((db.settings || {}).tsReviewers || []).forEach(function (u) { if (user(u)) out[u] = true; });
    var projs = {};
    weekEntries(x.userId, x.week).forEach(function (y) {
      var r = rootOf(y.t);
      (index().memByTask[r ? r.id : y.t.id] || []).forEach(function (m) { projs[m.projectId] = true; });
    });
    Object.keys(projs).forEach(function (pid) {
      db.users.forEach(function (u) { if (u.active !== false && projectAccess(pid, u.id) === 'admin') out[u.id] = true; });
    });
    delete out[x.userId];
    return Object.keys(out);
  }
  function canReviewTimesheet(x) {
    if (typeof x === 'string') x = tsById(x);
    if (!x || !isActive()) return false;
    if (x.userId === db.currentUserId) return false;
    return isAdmin() || tsReviewersFor(x).indexOf(db.currentUserId) >= 0;
  }
  function submitTimesheet(week) {
    var me0 = db.currentUserId;
    week = weekOf(week);
    if (!isActive()) return null;
    var x = tsFind(me0, week);
    if (x && (x.status === 'submitted' || x.status === 'approved')) return null;
    var list = weekEntries(me0, week);
    if (!list.length) return 'empty';
    snapshot('ส่งไทม์ชีต');
    var now = new Date().toISOString();
    if (!x) { x = { id: uid('ts'), userId: me0, week: week, status: 'draft', hist: [] }; db.timesheets = db.timesheets || []; db.timesheets.push(x); }
    x.status = 'submitted';
    x.submittedAt = now;
    x.minutes = list.reduce(function (a, y) { return a + (+y.e.minutes || 0); }, 0);
    x.reviewedBy = null; x.reviewedAt = null; x.note = '';
    x.hist.push({ s: 'submitted', by: me0, at: now });
    notifyOnly(null, tsReviewersFor(x), 'ส่งไทม์ชีตสัปดาห์ {w} รอตรวจ ({h})', 'timesheet', { w: week, h: fmtMinutes(x.minutes) }, false, { route: 'ts:' + x.id });
    audit('time.submit', null, week);
    commit();
    return x;
  }
  function recallTimesheet(week) {
    var x = tsFind(db.currentUserId, weekOf(week));
    if (!x || x.status !== 'submitted') return false;
    snapshot('ดึงไทม์ชีตกลับ');
    x.status = 'draft';
    x.hist.push({ s: 'recalled', by: db.currentUserId, at: new Date().toISOString() });
    audit('time.recall', null, x.week);
    commit();
    return true;
  }
  function reviewTimesheet(id, approve, note) {
    var x = tsById(id);
    if (!x || x.status !== 'submitted' || !canReviewTimesheet(x)) return false;
    snapshot(approve ? 'อนุมัติไทม์ชีต' : 'ตีกลับไทม์ชีต');
    var now = new Date().toISOString();
    x.status = approve ? 'approved' : 'rejected';
    x.reviewedBy = db.currentUserId;
    x.reviewedAt = now;
    x.note = String(note || '').slice(0, 500);
    x.hist.push({ s: x.status, by: db.currentUserId, at: now, note: x.note });
    if (x.hist.length > 30) x.hist = x.hist.slice(-30);
    notifyOnly(null, [x.userId], approve ? 'อนุมัติไทม์ชีตสัปดาห์ {w} แล้ว' : 'ตีกลับไทม์ชีตสัปดาห์ {w}', 'timesheet', { w: x.week }, false, { route: 'ts:' + x.id });
    var u = user(x.userId);
    audit(approve ? 'time.approve' : 'time.reject', u ? u.name : x.userId, x.week);
    commit();
    return true;
  }
  /** ปลดล็อกไทม์ชีตที่อนุมัติแล้ว (ผู้ดูแลระบบ) — กลับเป็นร่างให้เจ้าของแก้แล้วส่งใหม่ */
  function reopenTimesheet(id) {
    var x = tsById(id);
    if (!x || x.status !== 'approved' || !isAdmin()) return false;
    snapshot('ปลดล็อกไทม์ชีต');
    x.status = 'draft';
    x.hist.push({ s: 'reopened', by: db.currentUserId, at: new Date().toISOString() });
    var u = user(x.userId);
    audit('time.reopen', u ? u.name : x.userId, x.week);
    commit();
    return true;
  }
  /** คิวที่ฉันตรวจได้ (รอตรวจก่อน แล้วที่ตรวจล่าสุด) */
  function tsReviewQueue() {
    return (db.timesheets || []).filter(function (x) { return x.status !== 'draft' && canReviewTimesheet(x); })
      .sort(function (a, b) {
        var pa = a.status === 'submitted' ? 0 : 1, pb = b.status === 'submitted' ? 0 : 1;
        return pa - pb || (a.week < b.week ? 1 : a.week > b.week ? -1 : 0);
      }).slice(0, 200);
  }
  function myTimesheets() {
    return (db.timesheets || []).filter(function (x) { return x.userId === db.currentUserId; })
      .sort(function (a, b) { return a.week < b.week ? 1 : -1; });
  }
  function timeCats() { return ((db.settings || {}).timeCats || TIME_CATS_DEFAULT).slice(); }
  /** CSV ของรายการเวลา — userId/week ระบุ = ไทม์ชีตสัปดาห์เดียว; ไม่ระบุ = ทุกคนในช่วง from–to (ผู้ดูแล/ผู้ตรวจ) */
  function timesheetCsv(opts) {
    opts = opts || {};
    var rows = [['date', 'user', 'email', 'project', 'task', 'task_id', 'minutes', 'hours', 'billable', 'category', 'note', 'week', 'status'].join(',')];
    var from = opts.week ? weekOf(opts.week) : (opts.from || '0000-00-00');
    var to = opts.week ? addDays(weekOf(opts.week), 6) : (opts.to || '9999-12-31');
    var n = 0;
    db.tasks.forEach(function (t) {
      (t.time || []).forEach(function (e) {
        if (e.date < from || e.date > to) return;
        if (opts.userId && e.userId !== opts.userId) return;
        var wk = weekOf(e.date), x = tsFind(e.userId, wk);
        if (!opts.userId && e.userId !== db.currentUserId && !isAdmin() && !(x && canReviewTimesheet(x))) return;
        var u = user(e.userId), see = canSeeTask(t.id) || e.userId === db.currentUserId || (x && canReviewTimesheet(x));
        rows.push([e.date, u ? u.name : e.userId, u ? u.email || '' : '', see ? taskProjectName(t) : '', see ? t.name : '—', t.id, e.minutes,
          ((+e.minutes || 0) / 60).toFixed(2), e.billable == null ? '' : (e.billable ? 'yes' : 'no'), e.category || '', see ? e.note || '' : '',
          wk, x ? x.status : 'draft'].map(csvCell).join(','));
        n++;
      });
    });
    audit('time.export', null, 'ส่งออก {n} รายการเวลา', { n: n });
    commit();
    return '﻿' + rows.join('\r\n');
  }
  /* 3a — ทริกเกอร์ "บันทึกเวลา" (store ปลุก autoFire('timelog') ทุกครั้งที่มีรายการเวลาใหม่)
   *   tr.min  อย่างน้อยกี่นาที (0 = ทุกครั้ง)   tr.bill  '' | 'yes' | 'no' */
  autoRegister('trigger', { id: 'timelog', label: 'บันทึกเวลา', match: function (tr, ev) {
    if (+tr.min && (+ev.info.minutes || 0) < +tr.min) return false;
    if (tr.bill === 'yes' && ev.info.billable !== true) return false;
    if (tr.bill === 'no' && ev.info.billable === true) return false;
    return true;
  } });

  /* ---------- รายงานรวม (แดชบอร์ดข้ามโปรเจกต์) ----------
   * report = { id:'rp_…', name, owner, scope: { k: org|team|portfolio|projects, id, ids[] },
   *            share: { org: bool, users[], teams[] }, widgets: [widget + src: tasks|projects|goals|portfolios], by, at }
   * ข้อมูลในกราฟคิดตามสิทธิ์ของคนที่เปิดดูเสมอ แชร์รายงานจึงไม่ทำให้ใครเห็นงานที่ตัวเองไม่มีสิทธิ์ */
  var REPORT_SRCS = [['tasks', 'งาน'], ['projects', 'โปรเจกต์'], ['portfolios', 'พอร์ตโฟลิโอ'], ['goals', 'เป้าหมาย']];
  var REPORT_SCOPES = [['org', 'ทั้งองค์กร'], ['team', 'ทีม'], ['portfolio', 'พอร์ตโฟลิโอ'], ['projects', 'เลือกโปรเจกต์']];
  function normalizeReport(r) {
    r.name = String(r.name || 'รายงาน').slice(0, 120);
    r.scope = isObj(r.scope) ? r.scope : { k: 'org' };
    if (['org', 'team', 'portfolio', 'projects'].indexOf(r.scope.k) < 0) r.scope.k = 'org';
    r.scope.ids = Array.isArray(r.scope.ids) ? r.scope.ids : [];
    if (!('id' in r.scope)) r.scope.id = null;
    r.share = isObj(r.share) ? r.share : {};
    r.share.org = !!r.share.org;
    r.share.users = Array.isArray(r.share.users) ? r.share.users : [];
    r.share.teams = Array.isArray(r.share.teams) ? r.share.teams : [];
    r.widgets = Array.isArray(r.widgets) ? r.widgets.filter(function (w) { return w && w.id; }).map(normalizeRWidget).slice(0, REPORT_W_MAX) : [];
    return r;
  }
  function normalizeRWidget(w) {
    normalizeWidget(w);
    if (['tasks', 'projects', 'portfolios', 'goals'].indexOf(w.src) < 0) w.src = 'tasks';
    if (typeof w.q !== 'string') w.q = 'all';       // ตัวกรองด่วน all | open | done | overdue
    return w;
  }
  function reports() { return db.reports || []; }
  function report(id) { return reports().filter(function (r) { return r.id === id; })[0] || null; }
  function canSeeReport(id) {
    var r = typeof id === 'string' ? report(id) : id, me0 = db.currentUserId;
    if (!r || !isActive()) return false;
    if (r.owner === me0 || r.share.users.indexOf(me0) >= 0) return true;
    if (r.share.teams.some(function (t) { return isTeamMember(t, me0); })) return true;
    return r.share.org && role() !== 'guest';
  }
  function canEditReport(id) {
    var r = typeof id === 'string' ? report(id) : id;
    return !!r && can('write') && (r.owner === db.currentUserId || r.share.editors === true && canSeeReport(r));
  }
  function visibleReports() { return reports().filter(function (r) { return canSeeReport(r); }); }
  function createReport(attrs) {
    attrs = attrs || {};
    if (!can('write') || reports().length >= REPORT_MAX * 10) return null;
    var name = String(attrs.name || '').trim();
    if (!name) return null;
    snapshot('สร้างรายงาน');
    db.reports = db.reports || [];
    var ws = (attrs.widgets || defaultReportWidgets()).map(function (w) { w = clone(w); w.id = uid('rw'); return w; });
    var r = normalizeReport({ id: uid('rp'), name: name, owner: db.currentUserId, scope: attrs.scope || { k: 'org' },
      share: attrs.share || {}, widgets: ws, by: db.currentUserId, at: new Date().toISOString() });
    db.reports.push(r);
    audit('report.create', r.name, null);
    commit();
    return r;
  }
  function defaultReportWidgets() {
    return [
      { kind: 'number', title: 'งานที่ยังไม่เสร็จ', src: 'tasks', y: 'count', q: 'open' },
      { kind: 'number', title: 'เลยกำหนด', src: 'tasks', y: 'count', q: 'overdue' },
      { kind: 'stack', title: 'งานตามโปรเจกต์', src: 'tasks', x: 'project', split: 'completed', full: true },
      { kind: 'donut', title: 'สถานะโปรเจกต์', src: 'projects', x: 'status' },
      { kind: 'bar', title: 'ความคืบหน้าเป้าหมาย', src: 'goals', x: 'owner', y: 'avg:progress' }
    ].map(normalizeRWidget);
  }
  function updateReport(id, patch) {
    var r = report(id);
    if (!r || !canEditReport(r) || !patch) return false;
    snapshot('แก้รายงาน');
    if ('name' in patch && String(patch.name || '').trim()) r.name = String(patch.name).trim().slice(0, 120);
    if (patch.scope) r.scope = patch.scope;
    if (patch.share && r.owner === db.currentUserId) r.share = patch.share;
    normalizeReport(r);
    if (patch.share) audit('report.share', r.name, null);
    commit();
    return true;
  }
  function deleteReport(id) {
    var r = report(id);
    if (!r || (r.owner !== db.currentUserId && !isAdmin())) return false;
    snapshot('ลบรายงาน');
    db.reports = reports().filter(function (x) { return x !== r; });
    audit('report.delete', r.name, null);
    commit();
    return true;
  }
  function saveReportWidget(id, w) {
    var r = report(id);
    if (!r || !canEditReport(r) || !w) return null;
    var c = normalizeRWidget(clone(w)), at = r.widgets.map(function (x) { return x.id; }).indexOf(c.id);
    if (at < 0 && r.widgets.length >= REPORT_W_MAX) return null;
    snapshot('แก้รายงาน');
    if (at >= 0) r.widgets[at] = c;
    else { c.id = uid('rw'); r.widgets.push(c); }
    commit();
    return c;
  }
  function deleteReportWidget(id, wid) {
    var r = report(id);
    if (!r || !canEditReport(r)) return false;
    snapshot('ลบวิดเจ็ต');
    r.widgets = r.widgets.filter(function (x) { return x.id !== wid; });
    commit();
    return true;
  }
  function moveReportWidget(id, wid, delta) {
    var r = report(id);
    if (!r || !canEditReport(r)) return false;
    var i = r.widgets.map(function (x) { return x.id; }).indexOf(wid), j = i + delta;
    if (i < 0 || j < 0 || j >= r.widgets.length) return false;
    snapshot('จัดลำดับวิดเจ็ต');
    var x = r.widgets.splice(i, 1)[0];
    r.widgets.splice(j, 0, x);
    commit();
    return true;
  }
  /** โปรเจกต์ในขอบเขตของรายงาน (เฉพาะที่คนเปิดดูเห็นได้) */
  function reportProjects(r) {
    var s = r.scope;
    if (s.k === 'team') return s.id && team(s.id) ? teamProjects(s.id) : [];
    if (s.k === 'portfolio') return s.id && portfolio(s.id) ? allProjectsUnder(s.id) : [];
    if (s.k === 'projects') return s.ids.map(project).filter(function (p) { return p && projectAccess(p.id); });
    return visibleProjects();
  }
  var REPORT_Q = {
    all: [], open: [{ f: 'completed', op: 'no', v: null }], done: [{ f: 'completed', op: 'yes', v: null }],
    overdue: [{ f: 'due', op: 'overdue', v: null }, { f: 'completed', op: 'no', v: null }]
  };
  /** งานในขอบเขต [{ task, membership }] ไม่ซ้ำ ผ่านตัวกรองด่วน + ตัวกรองของวิดเจ็ต */
  function reportTaskItems(r, w) {
    var seen = {}, out = [], conds = (REPORT_Q[w.q] || []).concat(w.filters || []);
    reportProjects(r).forEach(function (p) {
      tasksInProject(p.id).forEach(function (x) {
        if (seen[x.task.id] || !canSeeTask(x.task.id)) return;
        seen[x.task.id] = true;
        if (conds.every(function (c) { return matchCond(x.task, c, x.membership); })) out.push(x);
      });
    });
    return out;
  }
  /** แถวของแหล่งข้อมูลที่ไม่ใช่งาน [{ kind, id, name, keys: { status, owner, team, period }, y: { count, progress, open, overdue } }] */
  function reportRows(r, src) {
    var out = [];
    if (src === 'projects') {
      reportProjects(r).forEach(function (p) {
        var st = projectStats(p.id);
        out.push({ kind: 'project', id: p.id, name: p.name, color: p.color,
          keys: { status: p.status ? p.status.state : '', owner: p.owner || '' },
          y: { count: 1, progress: st.percent || 0, open: Math.max(0, (st.total || 0) - (st.done || 0)), overdue: st.overdue || 0 } });
      });
    } else if (src === 'portfolios') {
      var ids = null;
      if (r.scope.k === 'portfolio' && r.scope.id) { ids = pfDescendants(r.scope.id); ids[r.scope.id] = true; }
      portfolios().forEach(function (f) {
        if (ids && !ids[f.id]) return;
        if (portfolioHidden && portfolioHidden(f.id)) return;
        var st = portfolioStats(f.id);
        out.push({ kind: 'portfolio', id: f.id, name: f.name, color: f.color,
          keys: { status: f.status ? f.status.state : '', owner: f.owner || f.createdBy || '' },
          y: { count: 1, progress: st.percent || 0, open: Math.max(0, st.total - st.done), overdue: st.overdue || 0 } });
      });
    } else if (src === 'goals') {
      var pids = null;
      if (r.scope.k === 'portfolio' || r.scope.k === 'projects') {
        pids = {};
        reportProjects(r).forEach(function (p) { pids[p.id] = true; });
      }
      visibleGoals().forEach(function (g) {
        if (r.scope.k === 'team' && g.team !== r.scope.id) return;
        if (pids && !g.metric.projects.concat(g.rel).some(function (x) { return pids[x]; })) return;
        var pr = goalProgress(g.id);
        out.push({ kind: 'goal', id: g.id, name: g.name,
          keys: { status: g.closed ? g.closed.outcome : (g.status ? g.status.state : ''), owner: g.owner || '', team: g.team || '',
            period: periodLabel ? periodLabel(g.period) : '' },
          y: { count: 1, progress: Math.round(pr.pct || 0), open: g.closed ? 0 : 1, overdue: 0 } });
      });
    }
    return out;
  }
  function reportCatDefs(src, by, seen) {
    var out = [];
    if (by === 'status') {
      var states = PROJECT_STATES.concat(src === 'goals' ? (GOAL_STATES || []).concat(GOAL_OUTCOMES || []) : []);
      states.forEach(function (s) { if (seen[s.id] && !out.some(function (o) { return o.key === s.id; })) out.push({ key: s.id, label: L(s.label), color: s.color }); });
    } else if (by === 'owner') {
      Object.keys(seen).forEach(function (k) { var u = user(k); if (u) out.push({ key: k, label: u.name, color: u.color }); });
    } else if (by === 'team') {
      Object.keys(seen).forEach(function (k) { var t = team(k); if (t) out.push({ key: k, label: t.name, color: t.color }); });
    }
    var known = {};
    out.forEach(function (c) { known[c.key] = true; });
    Object.keys(seen).forEach(function (k) { if (k && !known[k]) out.push({ key: k, label: k }); });
    if (seen['']) out.push({ key: '', label: by === 'team' ? L('ระดับบริษัท') : L('ไม่ระบุ'), color: 'var(--fg-faint)' });
    return out;
  }
  /** ข้อมูลกราฟของวิดเจ็ตในรายงาน { cats, series, values, number } */
  function reportData(id, w) {
    var r = typeof id === 'string' ? report(id) : id;
    w = normalizeRWidget(clone(w));
    if (!r) return { cats: [], series: [], values: [], number: null };
    if (w.src === 'tasks') {
      var items = reportTaskItems(r, w);
      return chartData(items, w, null);
    }
    var rows = reportRows(r, w.src);
    var ym = /^(avg|sum):(\w+)$/.exec(w.y || '');
    var yk = ym ? ym[2] : 'count', agg = ym ? ym[1] : 'sum';
    var yv = function (x) { return x.y[yk] == null ? 0 : x.y[yk]; };
    var calc = function (list) {
      if (!list.length) return 0;
      var s = list.reduce(function (a, x) { return a + yv(x); }, 0);
      return agg === 'avg' ? Math.round(s / list.length * 10) / 10 : s;
    };
    if (w.kind === 'number') return { cats: [], series: [], values: [], number: { value: calc(rows) } };
    var by = ['status', 'owner', 'team', 'period'].indexOf(w.x) >= 0 ? w.x : 'status';
    var split = (w.kind === 'stack' || w.kind === 'group') && ['status', 'owner', 'team'].indexOf(w.split) >= 0 && w.split !== by ? w.split : '';
    var bucket = {}, seenX = {}, seenS = {};
    rows.forEach(function (x) {
      var xk = x.keys[by] || '', sk = split ? (x.keys[split] || '') : 'v';
      seenX[xk] = true; seenS[sk] = true;
      (bucket[xk + '\u0001' + sk] = bucket[xk + '\u0001' + sk] || []).push(x);
    });
    var cats = by === 'period' ? Object.keys(seenX).sort().map(function (k) { return { key: k, label: k || L('ไม่ระบุ') }; }) : reportCatDefs(w.src, by, seenX);
    var series = split ? reportCatDefs(w.src, split, seenS) : [{ key: 'v', label: '' }];
    return { cats: cats, series: series, number: null, bench: w.bench,
      values: cats.map(function (c) { return series.map(function (s) { return calc(bucket[c.key + '\u0001' + s.key] || []); }); }) };
  }
  /** ของที่อยู่ในแท่ง/ชิ้นที่คลิก [{ kind: task|project|portfolio|goal, id, name }] */
  function reportClick(id, wid, cat, ser) {
    var r = report(id), w = r && r.widgets.filter(function (x) { return x.id === wid; })[0];
    if (!r || !w) return [];
    if (w.src === 'tasks') {
      var items = reportTaskItems(r, w);
      return items.filter(function (x) {
        if (w.kind === 'number' || cat === undefined || cat === null) return true;
        if (w.kind === 'burnup' || w.kind === 'burndown' || w.x === 'period') return true;
        if (catKeys(x.task, x.membership, w.x).indexOf(cat) < 0) return false;
        if (ser && ser !== 'v' && w.split) return catKeys(x.task, x.membership, w.split).indexOf(ser) >= 0;
        return true;
      }).slice(0, 200).map(function (x) { return { kind: 'task', id: x.task.id, name: x.task.name }; });
    }
    var by = w.x || 'status';
    return reportRows(r, w.src).filter(function (x) {
      if (w.kind === 'number' || cat === undefined || cat === null) return true;
      if ((x.keys[by] || '') !== cat) return false;
      if (ser && ser !== 'v' && w.split) return (x.keys[w.split] || '') === ser;
      return true;
    }).map(function (x) { return { kind: x.kind, id: x.id, name: x.name }; });
  }

  var X4B2 = {
    TIME_CATS_DEFAULT: TIME_CATS_DEFAULT, TS_STATES: TS_STATES, CAP_DEFAULT: CAP_DEFAULT,
    awayRanges: awayRanges, awayOn: awayOn, awayNow: awayNow, addAwayRange: addAwayRange, removeAwayRange: removeAwayRange,
    awayDays: awayDays, canEditPerson: canEditPerson, capacityOf: capacityOf, setCapacity: setCapacity,
    WL_ZOOMS: WL_ZOOMS, wlCfg: wlCfg, setWlCfg: setWlCfg, wlEffortFields: wlEffortFields, wlCols: wlCols, wlStep: wlStep,
    wlTasks: wlTasks, wlProjects: wlProjects, taskDays: taskDays, effortOf: effortOf, workload: workload, wlMove: wlMove,
    weekOf: weekOf, tsFind: tsFind, tsById: tsById, tsStatus: tsStatus, tsLocked: tsLocked, weekEntries: weekEntries,
    timesheetGrid: timesheetGrid, setTimeCell: setTimeCell, setTimeRowMeta: setTimeRowMeta,
    tsReviewersFor: tsReviewersFor, canReviewTimesheet: canReviewTimesheet, submitTimesheet: submitTimesheet,
    recallTimesheet: recallTimesheet, reviewTimesheet: reviewTimesheet, reopenTimesheet: reopenTimesheet,
    tsReviewQueue: tsReviewQueue, myTimesheets: myTimesheets, timeCats: timeCats,
    timesheetCsv: timesheetCsv, taskProjectName: taskProjectName,
    REPORT_SRCS: REPORT_SRCS, REPORT_SCOPES: REPORT_SCOPES, REPORT_W_MAX: REPORT_W_MAX,
    reports: reports, report: report, visibleReports: visibleReports, canSeeReport: canSeeReport, canEditReport: canEditReport,
    createReport: createReport, updateReport: updateReport, deleteReport: deleteReport, saveReportWidget: saveReportWidget,
    deleteReportWidget: deleteReportWidget, moveReportWidget: moveReportWidget, reportProjects: reportProjects,
    reportData: reportData, reportClick: reportClick, normalizeRWidget: normalizeRWidget
  };
  Object.keys(X4B2).forEach(function (k) { global.Store[k] = X4B2[k]; });

  /* ======================================================================
   * Sprint 2C — มุมมองผู้บริหาร
   * ผู้บริหารถาม "ตอนนี้ทำอะไรถึงไหนแล้ว?" แล้วต้องได้คำตอบโดยไม่ต้องคลิกไล่ทีละโปรเจกต์
   * ทุกตัวเลขในนี้คิดจากสายตาของคนที่เปิดดู (โปรเจกต์/งานที่เห็นได้เท่านั้น)
   * ====================================================================== */

  /* ตัวเลข ณ ตอนรายงาน — t งานทั้งหมด d เสร็จแล้ว o เลยกำหนด (เก็บสั้น ๆ เพราะทุกรายงานพกไปด้วย) */
  function statusSnapOf(hostId) {
    if (/^pf_/.test(String(hostId || ''))) {
      var ps = portfolioStats(hostId);
      return { t: ps.total, d: ps.done, o: ps.overdue };
    }
    var st = projectStats(hostId);
    return { t: st.total, d: st.done, o: st.overdue };
  }
  /** ตัวเลขของรายงานเก่าที่ยังไม่มี snap — ไฮไลต์ "ภาพรวมความคืบหน้า" (3b) เก็บตัวเลขชุดเดียวกันไว้ */
  function snapOfEntry(e) {
    if (!e) return null;
    if (e.snap) return e.snap;
    var c = (e.hl || []).filter(function (x) { return x && x.k === 'chart'; })[0];
    return c ? { t: c.total, d: c.done, o: c.overdue } : null;
  }
  /** ติดตัวเลขและ "อะไรเปลี่ยนจากรอบก่อน" ให้รายงานใหม่ คิดตอนรายงานแล้วเก็บไว้เลย
   *  เปิดดูย้อนหลังเมื่อไรก็ได้ตัวเลขเดิม ไม่ใช่คิดใหม่จากงานวันนี้ซึ่งเปลี่ยนไปแล้ว */
  function stampStatus(log, entry, snap) {
    var prev = log && log.length ? log[log.length - 1] : null;
    var ps = snapOfEntry(prev);
    entry.replies = entry.replies || [];
    entry.snap = snap;
    entry.chg = prev ? {
      from: prev.state || null, since: prev.at || null,
      d: ps && snap ? snap.d - ps.d : null, o: ps && snap ? snap.o - ps.o : null
    } : null;
    return entry;
  }
  /** ที่เปลี่ยนจากรอบก่อนของรายงานหนึ่ง — รายงานเก่าที่ไม่ได้เก็บไว้ บอกได้แค่สถานะที่เปลี่ยน (ดูจากรายงานก่อนหน้าในประวัติ) */
  function statusChange(host, e) {
    if (!host || !e) return null;
    if (e.chg !== undefined) return e.chg;
    var log = host.statusLog || [], i = log.indexOf(e);
    if (i <= 0) return null;
    return { from: log[i - 1].state || null, since: log[i - 1].at || null, d: null, o: null };
  }

  /* ---------- คำตอบใต้รายงานสถานะ ---------- */
  var STATUS_REPLY_MAX = 100;
  function statusHost(id) { return /^pf_/.test(String(id || '')) ? portfolio(id) : project(id); }
  function statusEntry(hostId, entryId) {
    var h = statusHost(hostId);
    return h ? (h.statusLog || []).filter(function (e) { return e && e.id === entryId; })[0] || null : null;
  }
  /** ถาม/ตอบได้ = แสดงความเห็นในโปรเจกต์นั้นได้ (พอร์ตโฟลิโอ = แสดงความเห็นได้ในองค์กร) */
  function canReplyStatus(hostId) {
    return isActive() && !!statusHost(hostId) && canInProject(hostId, 'comment');
  }
  /** ปลายทางของการแจ้งเตือน — โปรเจกต์ไปหน้าภาพรวม พอร์ตโฟลิโอไปแท็บความคืบหน้า */
  function statusNotifExtra(hostId) {
    return /^pf_/.test(hostId) ? { route: 'portfolio:' + hostId + ':progress' } : { projectId: hostId, route: 'p-overview' };
  }
  function addStatusReply(hostId, entryId, body) {
    var h = statusHost(hostId), e = statusEntry(hostId, entryId);
    var text = String(body || '').replace(/\r\n/g, '\n').trim();
    if (!h || !e || !text || !canReplyStatus(hostId)) return null;
    e.replies = Array.isArray(e.replies) ? e.replies : [];
    if (e.replies.length >= STATUS_REPLY_MAX) return null;
    snapshot('ตอบรายงานสถานะ');
    var r = { id: uid('sr'), by: db.currentUserId, at: new Date().toISOString(), body: text.slice(0, 5000) };
    e.replies.push(r);
    var isPf = /^pf_/.test(hostId);
    /* แจ้งเฉพาะคนที่ยังเห็นที่นี่ได้ (โปรเจกต์ปิดที่ถูกถอดออกแล้วไม่ต้องได้) */
    var sees = function (u) { return isPf || !!projectAccess(hostId, u); };
    var men = parseMentions(text).filter(sees);
    /* คนที่ต้องรู้: คนเขียนรายงาน เจ้าของ และคนที่เคยถาม/ตอบในเธรดนี้แล้ว (คนที่ถูก @ ได้ข้อความแบบเจาะจงแยกไป) */
    var who = [e.by, h.owner].concat(e.replies.map(function (x) { return x.by; }))
      .filter(function (u, i, a) { return u && a.indexOf(u) === i && men.indexOf(u) < 0 && sees(u); });
    var extra = statusNotifExtra(hostId);
    if (men.length) notifyOnly(null, men, 'พูดถึงคุณในรายงานสถานะของ {p}', 'mention', { p: h.name }, false, extra);
    if (who.length) notifyOnly(null, who, 'ตอบรายงานสถานะของ {p}', 'status', { p: h.name }, false, extra);
    commit();
    return r;
  }
  function deleteStatusReply(hostId, entryId, replyId) {
    var e = statusEntry(hostId, entryId);
    var r = e && (e.replies || []).filter(function (x) { return x.id === replyId; })[0];
    if (!r || (r.by !== db.currentUserId && !can('manage'))) return false;
    snapshot('ลบคำตอบ');
    e.replies = e.replies.filter(function (x) { return x !== r; });
    commit();
    return true;
  }

  /* ---------- การ์ดภาพรวมผู้บริหารบนหน้าแรก ---------- */
  /* เงื่อนไขค้นหาขั้นสูงที่ตรงกับตัวเลขบนการ์ด — กดตัวเลขแล้วรายการที่เปิดต้องนับได้เท่ากันพอดี
   * (งานหลักที่อยู่ในโปรเจกต์ ยังไม่เสร็จ ไม่นับงานย่อยและงานส่วนตัว เหมือน projectStats) */
  function execConds(kind) {
    return [{ f: 'due', op: kind === 'week' ? 'week' : 'overdue', v: null }, { f: 'completed', op: 'no', v: null },
            { f: 'project', op: 'notempty', v: null }, { f: 'subtask', op: 'no', v: null }];
  }
  function execOverview() {
    var td = today(), risk = [], silent = [];
    visibleProjects().forEach(function (p) {
      var st = projectStats(p.id);
      var s = p.status ? p.status.state : null;
      var at = statusAt(p);
      var age = at ? daysBetween(dayOf(at), td) : null;
      var row = { p: p, state: s, overdue: st.overdue, percent: st.percent, total: st.total, at: at, age: age };
      if (s === 'off_track' || s === 'at_risk') risk.push(row);
      /* "เงียบ" = ไม่ได้รายงานเกิน 7 วัน (หรือไม่เคย) แต่มีงานเลยกำหนด — โปรเจกต์ที่ปิดไปแล้วไม่นับ */
      else if (st.overdue > 0 && (age === null || age >= 7) && !(s && projectStateDone(s))) silent.push(row);
    });
    risk.sort(function (a, b) {
      if (a.state !== b.state) return a.state === 'off_track' ? -1 : 1;
      return b.overdue - a.overdue;
    });
    silent.sort(function (a, b) { return b.overdue - a.overdue; });
    /* คนที่งานล้นหรือค้างเยอะ — ใช้ตัวคำนวณเดียวกับหน้าภาระงาน (นับงานค้างไว้ที่วันนี้ ตาม Sprint 1C) */
    var people = [];
    try {
      workload({ kind: 'all' }, wlDefaultCfg()).rows.forEach(function (r) {
        var now = r.cells[0] || {}, next = r.cells[1] || {};
        var score = r.late * 10 + (now.over ? 5 : 0) + (next.over ? 2 : 0);
        if (!score) return;
        people.push({ uid: r.uid, late: r.late, over: !!now.over, overNext: !!next.over,
          v: now.v || 0, cap: now.cap || 0, score: score });
      });
    } catch (err) { people = []; }
    people.sort(function (a, b) { return b.score - a.score; });
    return {
      risk: risk, silent: silent, people: people,
      offTrack: risk.filter(function (x) { return x.state === 'off_track'; }).length,
      atRisk: risk.filter(function (x) { return x.state === 'at_risk'; }).length,
      overdue: searchAdv({ conds: execConds('overdue'), limit: 1e6 }).length,
      dueWeek: searchAdv({ conds: execConds('week'), limit: 1e6 }).length,
      projects: visibleProjects().length
    };
  }

  /* ---------- กิจกรรมล่าสุดบนหน้าแรก ----------
   * เดิมหนึ่งบรรทัดต่อหนึ่งความเคลื่อนไหว คนเดียวแก้งานเดียวห้าครั้งก็กินห้าบรรทัด เรื่องสำคัญหลุดจากการ์ดไปหมด
   * ตอนนี้รวมเป็นบรรทัดเดียวต่อ "คน + งาน + วัน" และรายงานสถานะขึ้นในฟีดเดียวกัน
   * mode 'decisions' = เฉพาะรายงานสถานะ การอนุมัติ และหมุดหมายที่เสร็จ (เรื่องที่ผู้บริหารต้องรู้) */
  var DECISION_KEYS = ['เปลี่ยนสถานะอนุมัติเป็น “{s}”', 'ส่งงานนี้ขออนุมัติอีกครั้ง'];
  function isDecisionStory(s, t) {
    if (s.type !== 'log') return false;
    if (DECISION_KEYS.indexOf(s.text) >= 0) return true;
    return s.text === 'ทำงานนี้เสร็จแล้ว' && !!t && t.type === 'milestone';
  }
  function activityFeed(limit, mode) {
    var n = limit || 6, decisions = mode === 'decisions';
    var out = [];
    visibleProjects().forEach(function (p) {
      (p.statusLog || []).forEach(function (e) {
        if (e && e.at) out.push({ kind: 'status', at: String(e.at), actorId: e.by, host: p, entry: e });
      });
    });
    if (role() !== 'guest') {
      (db.portfolios || []).forEach(function (f) {
        (f.statusLog || []).forEach(function (e) {
          if (e && e.at) out.push({ kind: 'pfstatus', at: String(e.at), actorId: e.by, host: f, entry: e });
        });
      });
    }
    var list = db.stories.slice().sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
    var seeCache = {}, groups = {}, gl = [];
    for (var i = 0; i < list.length && i < 4000 && gl.length < n * 3; i++) {
      var s = list[i];
      if (!(s.taskId in seeCache)) seeCache[s.taskId] = canSeeTask(s.taskId);
      if (!seeCache[s.taskId]) continue;
      var t = task(s.taskId);
      if (decisions && !isDecisionStory(s, t)) continue;
      var key = (s.actorId || '') + '|' + s.taskId + '|' + dayOf(s.createdAt);
      var g = groups[key];
      if (!g) {
        g = groups[key] = { kind: 'task', at: String(s.createdAt), actorId: s.actorId, taskId: s.taskId,
          taskName: t ? t.name : null, milestone: !!t && t.type === 'milestone', stories: [] };
        gl.push(g);
      }
      g.stories.push(s);
    }
    out = out.concat(gl);
    out.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });
    return out.slice(0, n).map(function (x) { x.actor = user(x.actorId); return x; });
  }

  var X2C = {
    statusChange: statusChange, statusEntry: statusEntry, canReplyStatus: canReplyStatus,
    addStatusReply: addStatusReply, deleteStatusReply: deleteStatusReply, STATUS_REPLY_MAX: STATUS_REPLY_MAX,
    execOverview: execOverview, execConds: execConds, activityFeed: activityFeed, isDecisionStory: isDecisionStory
  };
  Object.keys(X2C).forEach(function (k) { global.Store[k] = X2C[k]; });

  /* ======================================================================
   * 4b ส่วนที่ 2 — ไฟล์แนบบน SharePoint/OneDrive และสื่อฝัง
   * ====================================================================== */

  /* ไฟล์ที่อยู่บนไดรฟ์แล้วเก็บแค่ข้อมูลอ้างอิง { driveId, driveItemId, webUrl, remote: true } (url = webUrl ไว้เปิดดู) */
  function withRemote(x, meta) {
    if (!meta || !meta.driveItemId) return x;
    x.driveId = String(meta.driveId || '').slice(0, 200) || null;
    x.driveItemId = String(meta.driveItemId).slice(0, 200);
    x.webUrl = String(meta.webUrl || meta.url || '').slice(0, 2000);
    x.url = x.webUrl;
    x.remote = true;
    if (meta.linked) x.linked = true;          // แนบจากไฟล์ที่มีอยู่แล้วในไดรฟ์ (ไม่ได้อัปใหม่)
    if (!x.size && meta.size) x.size = meta.size;
    if (!x.mime && meta.mime) x.mime = meta.mime;
    return x;
  }
  var PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  /** src ของรูปจากไฟล์แนบ — ไฟล์บนไดรฟ์ใช้รูปที่โหลดผ่าน Graph แล้ว ไม่งั้นพิกเซลใสพร้อมรหัสให้ files.js มาเติม */
  function attImgSrc(a) {
    if (!a) return '';
    if (!a.remote || !a.driveItemId) return safeImgUrl(a.url) ? a.url : '';     // L3 — ไม่โหลดรูปจากเว็บภายนอก
    var F = global.OrbitFiles, hit = F && F.cachedUrl ? F.cachedUrl(a) : null;
    return hit || PIXEL + '#gfile=' + encodeURIComponent((a.driveId || '') + '|' + a.driveItemId);
  }
  /** ไฟล์ที่ยังฝังเป็น data URI อยู่ในข้อมูลทุกที่ (งาน ทรัพยากร ประกาศ คำตอบ รูปในหน้าเอกสาร ฟอร์ม ถังขยะ)
   *  คืน [{ path, name, url, size, mime, entity }] — path คือเส้นทางคีย์จาก db ใช้ชี้กลับตอนแทนที่ */
  function inlineBlobs() {
    var out = [];
    var walk = function (o, path, entity, depth) {
      if (!o || typeof o !== 'object' || depth > 14) return;
      if (Array.isArray(o)) { o.forEach(function (x, i) { walk(x, path.concat([i]), entity, depth + 1); }); return; }
      if (typeof o.url === 'string' && o.url.indexOf('data:') === 0 && (o.name || o.id)) {
        var b64 = o.url.indexOf(',') >= 0 ? o.url.length - o.url.indexOf(',') - 1 : o.url.length;
        out.push({ path: path, name: o.name || (o.id + ''), url: o.url, size: o.size || o.bytes || Math.round(b64 * 0.75),
          mime: o.mime || (/^data:([^;,]+)/.exec(o.url) || [])[1] || null, entity: entity || 'misc' });
        return;
      }
      var ent = typeof o.id === 'string' && /^(t|p|pg|tm|pf|tr|g|rp|fm|m|pm|msg)_/.test(o.id) ? o.id : entity;
      Object.keys(o).forEach(function (k) {
        if (k === 'personal' && depth === 0) return;
        walk(o[k], path.concat([k]), ent, depth + 1);
      });
    };
    walk(db, [], null, 0);
    return out;
  }
  function objAt(path) {
    var o = db;
    for (var i = 0; i < path.length && o; i++) o = o[path[i]];
    return o || null;
  }
  /** แทน data URI ด้วยข้อมูลอ้างอิงบนไดรฟ์ (ผู้ดูแลระบบ) — [{ path, url (เดิม), meta }] ย้อนกลับได้ในครั้งเดียว
   *  คืน { n, before, after } ขนาดไฟล์ข้อมูลก่อน/หลัง (ไบต์ของ JSON) */
  function replaceInlineBlobs(list) {
    if (!isAdmin() || !list || !list.length) return null;
    var before = JSON.stringify(db).length, n = 0;
    batch('ย้ายไฟล์แนบออกจากไฟล์ข้อมูล', null, function () {
      list.forEach(function (x) {
        var o = objAt(x.path);
        if (!o || o.url !== x.url || !x.meta || !x.meta.driveItemId) return;   // ถูกแก้ระหว่างอัป — ข้าม
        withRemote(o, x.meta);
        if (!o.size && x.meta.size) o.size = x.meta.size;
        n++;
      });
      var mid = JSON.stringify(db).length;
      audit('files.migrate', null, 'ย้าย {n} ไฟล์ ลดขนาดไฟล์ข้อมูล {kb} KB', { n: n, kb: Math.round((before - mid) / 1024) });
    });
    return { n: n, before: before, after: JSON.stringify(db).length };
  }

  /* ---------- สื่อฝัง ----------
   * project.embeds = [{ id, name, url (ลิงก์ที่ผู้ใช้วาง), src (ลิงก์ฝังที่แปลงแล้ว), host, by, at }] ≤ 20
   * ฝังได้เฉพาะโฮสต์ในรายการ แปลงลิงก์แชร์ปกติเป็นลิงก์ฝังให้เมื่อรู้รูปแบบ */
  var EMBED_HOSTS = [
    { id: 'gdocs', label: 'Google Docs/Sheets/Slides', re: /^https:\/\/docs\.google\.com\// },
    { id: 'gdrive', label: 'Google Drive', re: /^https:\/\/drive\.google\.com\// },
    { id: 'figma', label: 'Figma', re: /^https:\/\/(www\.)?figma\.com\// },
    { id: 'miro', label: 'Miro', re: /^https:\/\/miro\.com\// },
    { id: 'loom', label: 'Loom', re: /^https:\/\/(www\.)?loom\.com\// },
    { id: 'youtube', label: 'YouTube', re: /^https:\/\/(www\.)?(youtube\.com|youtube-nocookie\.com|youtu\.be)\// },
    { id: 'm365', label: 'Microsoft 365 / SharePoint', re: /^https:\/\/([a-z0-9-]+\.sharepoint\.com|[a-z0-9-]+-my\.sharepoint\.com|onedrive\.live\.com|1drv\.ms|[a-z0-9-]+\.officeapps\.live\.com|forms\.office\.com|view\.officeapps\.live\.com)\// },
    { id: 'canva', label: 'Canva', re: /^https:\/\/(www\.)?canva\.com\// }
  ];
  /* ตรวจความปลอดภัย L4 — เดิมฝังเว็บ https อะไรก็ได้ (หน้าเลียนแบบหน้าเข้าสู่ระบบ Microsoft ในแท็บโปรเจกต์ก็ได้)
   * ตอนนี้ฝังได้เฉพาะบริการในรายการ (ต้องตรงกับ frame-src ใน CSP ของ index.html)
   * ผู้ดูแลระบบเปิด "อนุญาตเว็บอื่น" ได้ — เว็บนอกรายการเป็นแท็บลิงก์ (เปิดในแท็บใหม่) ไม่ฝังในหน้า เพราะ CSP ไม่ให้ฝังอยู่แล้ว */
  function embedAnyHost() { return !!(db.settings && db.settings.embedAnyHost); }
  function setEmbedAnyHost(on) {
    if (!adminOnly()) return false;
    snapshot(on ? 'อนุญาตแท็บลิงก์เว็บอื่น' : 'ปิดแท็บลิงก์เว็บอื่น');
    db.settings = db.settings || {};
    db.settings.embedAnyHost = !!on;
    audit('settings.embedAnyHost', on ? 'เปิด' : 'ปิด');
    commit();
    return true;
  }
  var EMBED_MAX = 20;
  /** { ok, src, host } หรือ { ok: false, reason } — reason: invalid | https | host */
  function embedSrc(raw) {
    var u = String(raw || '').trim();
    var m = /<iframe[^>]+src=["']([^"']+)["']/i.exec(u);       // วางโค้ด <iframe> มาทั้งก้อนก็ได้
    if (m) u = m[1].replace(/&amp;/g, '&');
    if (!/^[a-z]+:\/\//i.test(u)) u = 'https://' + u;
    var url;
    try { url = new URL(u); } catch (e) { return { ok: false, reason: 'invalid' }; }
    if (url.protocol !== 'https:') return { ok: false, reason: 'https' };
    var s = url.href;
    /* L4 — โฮสต์นอกรายการ: ปฏิเสธ (reason host) เว้นแต่ผู้ดูแลระบบอนุญาต — ถึงอนุญาตก็เป็นแท็บลิงก์ ไม่ฝัง (embedFrame คืน null) */
    var host = EMBED_HOSTS.filter(function (h) { return h.re.test(s); })[0] || { id: 'web', label: url.hostname };
    if (host.id === 'web' && !embedAnyHost()) return { ok: false, reason: 'host', domain: url.hostname };
    var g;
    if (host.id === 'youtube') {
      var vid = url.hostname === 'youtu.be' ? url.pathname.slice(1) : (url.searchParams.get('v') || ((/\/(embed|shorts|live)\/([\w-]+)/.exec(url.pathname) || [])[2]));
      if (!vid) return { ok: false, reason: 'invalid' };
      s = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(vid.replace(/[^\w-]/g, ''));
    } else if (host.id === 'loom') {
      s = s.replace('/share/', '/embed/');
    } else if (host.id === 'figma') {
      if (url.hostname !== 'www.figma.com' || url.pathname.indexOf('/embed') !== 0) s = 'https://www.figma.com/embed?embed_host=orbit&url=' + encodeURIComponent(url.href);
    } else if (host.id === 'miro') {
      g = /\/app\/board\/([^/?#]+)/.exec(url.pathname);
      if (g) s = 'https://miro.com/app/live-embed/' + g[1] + '/';
    } else if (host.id === 'gdocs') {
      g = /^\/(document|spreadsheets|presentation|forms)\/d\/(e\/)?([\w-]+)/.exec(url.pathname);
      if (g && !/\/(preview|embed|pubhtml|viewform)/.test(url.pathname)) {
        s = g[1] === 'presentation' ? 'https://docs.google.com/presentation/d/' + (g[2] || '') + g[3] + '/embed'
          : g[1] === 'forms' ? 'https://docs.google.com/forms/d/' + (g[2] || '') + g[3] + '/viewform?embedded=true'
          : 'https://docs.google.com/' + g[1] + '/d/' + (g[2] || '') + g[3] + '/preview';
      }
    } else if (host.id === 'gdrive') {
      g = /\/file\/d\/([\w-]+)/.exec(url.pathname);
      if (g) s = 'https://drive.google.com/file/d/' + g[1] + '/preview';
    } else if (host.id === 'm365') {
      /* ลิงก์แชร์ของ SharePoint/OneDrive แบบ Doc.aspx เปิดฝังได้ด้วย action=embedview */
      if (/\/_layouts\/15\/(Doc|WopiFrame)\.aspx/i.test(url.pathname)) {
        url.searchParams.set('action', 'embedview');
        s = url.href;
      }
    } else if (host.id === 'canva') {
      /* ลิงก์ดูของ Canva (/design/<id>/view) ฝังได้ด้วย ?embed */
      if (/^\/design\//.test(url.pathname) && !url.searchParams.has('embed')) { url.searchParams.set('embed', ''); s = url.href; }
    }
    var dom = url.hostname;
    try { dom = new URL(s).hostname; } catch (x) { /* ใช้โดเมนของลิงก์ที่วาง */ }
    return { ok: true, src: s, host: host.id, hostLabel: host.label, domain: dom };
  }
  /* ตรวจรอบ 2 S7 — ตรวจ src ซ้ำตอนแสดงผล (ค่าในไฟล์กลางถูกแก้มือได้) และให้สิทธิ์ sandbox ตามโฮสต์
   * allow-same-origin ให้เฉพาะบริการในรายการที่ต้องใช้คุกกี้/ที่เก็บของตัวเองจริง (ล็อกอิน Google/Microsoft, ตัวเล่น YouTube, Figma …)
   * ลิงก์เว็บทั่วไปไม่ได้ allow-same-origin — หน้าในกรอบเป็น origin ทึบ อ่านคุกกี้/ที่เก็บของใครไม่ได้
   * ลิงก์ที่ชี้กลับมาโดเมนของแอปเอง (หรือ github.io เดียวกัน) ไม่ฝังเลย ไม่งั้นได้สิทธิ์เต็มของ Orbit */
  var EMBED_SANDBOX_BASE = 'allow-scripts allow-popups allow-forms';
  var EMBED_SAME_ORIGIN = { gdocs: 1, gdrive: 1, figma: 1, miro: 1, loom: 1, youtube: 1, m365: 1, canva: 1 };
  /** { src, sandbox, allow, host, domain } สำหรับวาด iframe หรือ null ถ้าไม่ควรโหลด
   *  L4 — เว็บนอกรายการ (host 'web') ไม่ฝังเลย แม้ผู้ดูแลระบบอนุญาตแท็บลิงก์ไว้ (หน้าจอแสดงโดเมน + ปุ่มเปิดในแท็บใหม่) */
  function embedFrame(src) {
    var e = embedSrc(src);
    if (!e.ok || !/^https:\/\//i.test(e.src) || e.host === 'web') return null;
    var h;
    try { h = new URL(e.src).hostname.toLowerCase(); } catch (x) { return null; }
    var here = String((global.location && global.location.hostname) || '').toLowerCase();
    if (h === here) return null;
    var same = !!EMBED_SAME_ORIGIN[e.host];
    return {
      src: e.src, host: e.host, domain: h,
      sandbox: EMBED_SANDBOX_BASE + (same ? ' allow-same-origin' : ''),
      allow: same ? 'fullscreen; clipboard-write; encrypted-media; picture-in-picture' : 'fullscreen'
    };
  }
  function projectEmbeds(pid) { var p = project(pid); return p ? (p.embeds || []) : []; }
  function addEmbed(pid, name, raw) {
    var p = project(pid);
    if (!p || !can('structure') || !canInProject(pid, 'edit')) return { ok: false, reason: 'perm' };
    var e = embedSrc(raw);
    if (!e.ok) return e;
    if ((p.embeds || []).length >= EMBED_MAX) return { ok: false, reason: 'max' };
    snapshot('เพิ่มสื่อฝัง');
    p.embeds = p.embeds || [];
    var x = { id: uid('em'), name: String(name || '').trim().slice(0, 120) || e.hostLabel, url: String(raw).trim().slice(0, 2000), src: e.src.slice(0, 2000),
      host: e.host, by: db.currentUserId, at: new Date().toISOString() };
    p.embeds.push(x);
    commit();
    return { ok: true, embed: x };
  }
  function removeEmbed(pid, id) {
    var p = project(pid);
    if (!p || !can('structure') || !canInProject(pid, 'edit')) return false;
    if (!(p.embeds || []).some(function (x) { return x.id === id; })) return false;
    snapshot('ลบสื่อฝัง');
    p.embeds = p.embeds.filter(function (x) { return x.id !== id; });
    commit();
    return true;
  }
  function renameEmbed(pid, id, name) {
    var p = project(pid), x = p && (p.embeds || []).filter(function (y) { return y.id === id; })[0];
    if (!x || !can('structure') || !canInProject(pid, 'edit') || !String(name || '').trim()) return false;
    snapshot('แก้สื่อฝัง');
    x.name = String(name).trim().slice(0, 120);
    commit();
    return true;
  }

  var X4B3 = {
    withRemote: withRemote, attImgSrc: attImgSrc, inlineBlobs: inlineBlobs, replaceInlineBlobs: replaceInlineBlobs,
    EMBED_HOSTS: EMBED_HOSTS, EMBED_MAX: EMBED_MAX, embedSrc: embedSrc, embedFrame: embedFrame, projectEmbeds: projectEmbeds,
    addEmbed: addEmbed, removeEmbed: removeEmbed, renameEmbed: renameEmbed,
    embedAnyHost: embedAnyHost, setEmbedAnyHost: setEmbedAnyHost,          // L4
    safeImgUrl: safeImgUrl, tenantHosts: tenantHosts                       // L3
  };
  Object.keys(X4B3).forEach(function (k) { global.Store[k] = X4B3[k]; });

  /* ====================== Add tab — เมนู “+” ของแท็บโปรเจกต์ (แบบ Asana) ======================
   *
   * แท็บในแถวเดียวกันมีสี่แบบ: มุมมองในตัว (view) · แท็บที่บันทึกไว้ (sv) · หน้าเอกสารที่ปักเป็นแท็บ (page) · สื่อฝัง (embed)
   * ฟิลด์ใหม่ไม่บังคับ ไม่มี = เหมือนเดิม (ไม่ขึ้น SCHEMA):
   *   project.tabOrder  [key] ลำดับแท็บที่ลากสลับ key = id มุมมอง | id แท็บที่บันทึก | id หน้า | id สื่อฝัง
   *   project.tabNames  { viewId: ชื่อที่ตั้งเอง } เปลี่ยนชื่อแท็บในตัว
   *   page.tab          true = หน้านี้เป็นแท็บของตัวเอง */
  var TAB_KIND_ICON = { list: '☰', board: '▦', timeline: '≡', gantt: '▤', calendar: '▣' };

  function viewLabel(id) {
    var v = PROJECT_VIEWS.filter(function (x) { return x.id === id; })[0];
    return v ? v.label : id;
  }

  /** แท็บทั้งหมดของโปรเจกต์ตามลำดับที่แสดง [{ key, type, id, label, custom }] */
  function projectTabs(pid) {
    var p = project(pid);
    if (!p) return [];
    var names = p.tabNames || {}, list = [];
    shownViews(pid).forEach(function (id) {
      list.push({ key: id, type: 'view', id: id, label: names[id] || viewLabel(id), custom: !!names[id] });
    });
    (p.savedViews || []).forEach(function (v) {
      list.push({ key: v.id, type: 'sv', id: v.id, label: v.name, custom: true, icon: v.icon, kind: viewAlias(v.kind || 'list') });
    });
    (p.pages || []).forEach(function (g) {
      if (g.tab) list.push({ key: g.id, type: 'page', id: g.id, label: g.title || 'หน้าใหม่', custom: !g.title, icon: g.icon });
    });
    if (!viewHidden('embed')) (p.embeds || []).forEach(function (e) {
      list.push({ key: e.id, type: 'embed', id: e.id, label: e.name, custom: true });
    });
    var ord = Array.isArray(p.tabOrder) ? p.tabOrder : null;
    if (!ord || !ord.length) return list;
    var idx = function (t) {
      var i = ord.indexOf(t.key);
      if (i < 0 && t.key === 'gantt') i = ord.indexOf('timeline');      // ตำแหน่งเดิมของแท็บไทม์ไลน์
      return i < 0 ? 1e6 : i;
    };
    return list.map(function (t, i) { return { t: t, i: i }; })
      .sort(function (a, b) { return (idx(a.t) - idx(b.t)) || (a.i - b.i); })
      .map(function (x) { return x.t; });
  }
  function tabByKey(pid, key) { return projectTabs(pid).filter(function (t) { return t.key === key; })[0] || null; }

  function freezeTabOrder(p) { p.tabOrder = projectTabs(p.id).map(function (t) { return t.key; }); }

  /** ชื่อแท็บที่บันทึกใหม่ไม่ซ้ำ เช่น “รายการ 2” */
  function uniqueTabName(p, base) {
    var taken = {};
    (p.savedViews || []).forEach(function (v) { taken[v.name] = true; });
    projectViews(p.id).forEach(function (id) { taken[(p.tabNames || {})[id] || viewLabel(id)] = true; });
    var n = 2;
    while (taken[base + ' ' + n]) n++;
    return base + ' ' + n;
  }

  /** เพิ่มแท็บจากเมนู “+”  คืน { ok, how: 'open'|'enabled'|'saved'|'page', key, kind?, reason? } */
  function addTab(pid, kind) {
    var p = project(pid);
    if (!p || !canStructureProject(pid)) return { ok: false, reason: 'perm' };
    var view = viewAlias(kind === 'knowledge' ? 'files' : kind);      // ไทม์ไลน์ → แกนต์
    if (kind === 'page') {
      if ((p.pages || []).length >= PAGE_MAX) return { ok: false, reason: 'max' };
      snapshot('เพิ่มแท็บ');
      freezeTabOrder(p);
      var pg = normalizePage({ id: uid('pg'), title: '', icon: '📄', body: '', tab: true,
        by: db.currentUserId, at: new Date().toISOString() });
      p.pages = p.pages || [];
      p.pages.push(pg);
      audit('project.viewOn', p.name, 'หน้า');
      commit();
      return { ok: true, how: 'page', key: pg.id };
    }
    var vdef = PROJECT_VIEWS.filter(function (v) { return v.id === view; })[0];
    if (!vdef) return { ok: false, reason: 'kind' };
    var on = shownViews(pid).indexOf(view) >= 0;
    if (!on) {
      snapshot('เพิ่มแท็บ');
      freezeTabOrder(p);
      p.views = projectViews(pid).concat([view]);
      audit('project.viewOn', p.name, vdef.label);
      commit();
      return { ok: true, how: 'enabled', key: view };
    }
    if (SV_KINDS.indexOf(view) < 0) return { ok: true, how: 'open', key: view };
    /* มีอยู่แล้ว = แท็บที่บันทึกไว้ใหม่ของชนิดเดียวกัน มีตั้งค่าของตัวเอง */
    if ((p.savedViews || []).length >= SV_MAX) return { ok: false, reason: 'max' };
    snapshot('เพิ่มแท็บ');
    freezeTabOrder(p);
    var sv = { id: uid('v'), name: uniqueTabName(p, vdef.label), icon: TAB_KIND_ICON[view] || '📊', kind: view,
      view: viewDiff(defaultView()) };
    p.savedViews = p.savedViews || [];
    p.savedViews.push(sv);
    audit('project.view', p.name, sv.name);
    commit();
    return { ok: true, how: 'saved', key: sv.id, kind: view };
  }

  function renameTab(pid, key, name) {
    var p = project(pid), t = tabByKey(pid, key), nm = String(name || '').trim().slice(0, 60);
    if (!p || !t || !canStructureProject(pid) || !nm) return false;
    if (t.type === 'sv') return renameSavedView(pid, key, nm);
    if (t.type === 'embed') return renameEmbed(pid, key, nm);
    if (t.type === 'page') return savePage(key, { title: nm });
    snapshot('เปลี่ยนชื่อแท็บ');
    p.tabNames = p.tabNames || {};
    if (nm === viewLabel(key)) delete p.tabNames[key]; else p.tabNames[key] = nm;
    commit();
    return true;
  }

  /** ลบแท็บ: ในตัว = ซ่อน · ที่บันทึก/หน้า/สื่อฝัง = ลบ (ย้อนกลับได้) */
  function removeTab(pid, key) {
    var t = tabByKey(pid, key);
    if (!t || !canStructureProject(pid)) return false;
    if (t.type === 'sv') return deleteSavedView(pid, key);
    if (t.type === 'embed') return removeEmbed(pid, key);
    if (t.type === 'page') {                 // เอาออกจากแท็บเท่านั้น ไม่ลบหน้าเอกสาร (หน้ายังอยู่ในแท็บ "หน้า")
      var loc = pageLoc(key), pg = loc && loc.page;
      if (!pg) return false;
      snapshot('เอาหน้าออกจากแท็บ'); pg.tab = false; commit(); return true;
    }
    return toggleProjectView(pid, key);
  }

  function duplicateTab(pid, key) {
    var p = project(pid), sv = savedView(pid, key);
    if (!p || !sv || !canStructureProject(pid) || p.savedViews.length >= SV_MAX) return null;
    snapshot('ทำสำเนาแท็บ');
    freezeTabOrder(p);
    var c = { id: uid('v'), name: (sv.name + ' (สำเนา)').slice(0, 60), icon: sv.icon, kind: sv.kind, view: clone(sv.view || {}) };
    p.savedViews.push(c);
    var i = p.tabOrder.indexOf(key);
    p.tabOrder = p.tabOrder.filter(function (k) { return k !== c.id; });
    p.tabOrder.splice(i + 1, 0, c.id);
    commit();
    return c;
  }

  /** ย้ายแท็บ key ไปไว้หน้าแท็บ beforeKey (null = ท้ายสุด) */
  function reorderTab(pid, key, beforeKey) {
    var p = project(pid);
    if (!p || !canStructureProject(pid) || key === beforeKey) return false;
    var keys = projectTabs(pid).map(function (t) { return t.key; });
    if (keys.indexOf(key) < 0) return false;
    var out = keys.filter(function (k) { return k !== key; });
    var at = beforeKey ? out.indexOf(beforeKey) : -1;
    if (at < 0) out.push(key); else out.splice(at, 0, key);
    if (JSON.stringify(out) === JSON.stringify(keys)) return false;
    snapshot('ย้ายแท็บ');
    p.tabOrder = out;
    commit();
    return true;
  }
  function moveTab(pid, key, delta) {
    var keys = projectTabs(pid).map(function (t) { return t.key; });
    var i = keys.indexOf(key), j = i + delta;
    if (i < 0 || j < 0 || j >= keys.length) return false;
    return reorderTab(pid, key, delta < 0 ? keys[j] : (keys[j + 1] || null));
  }

  /** สรุปเวลาที่บันทึกกับงานของโปรเจกต์ (แท็บไทม์ชีต) */
  function projectTimeSummary(pid) {
    var wk = weekOf(today()), byUser = {}, byTask = [], total = 0, week = 0;
    tasksInProject(pid).forEach(function (x) {
      if (!canSeeTask(x.task.id)) return;
      var sum = 0, sumWk = 0;
      (x.task.time || []).forEach(function (e) {
        var m = +e.minutes || 0;
        sum += m;
        var u = byUser[e.userId] = byUser[e.userId] || { userId: e.userId, total: 0, week: 0 };
        u.total += m;
        if (weekOf(e.date) === wk) { u.week += m; sumWk += m; }
      });
      if (sum) byTask.push({ task: x.task, total: sum, week: sumWk });
      total += sum; week += sumWk;
    });
    var users = Object.keys(byUser).map(function (k) { return byUser[k]; }).sort(function (a, b) { return b.total - a.total; });
    byTask.sort(function (a, b) { return b.total - a.total; });
    return { users: users, tasks: byTask.slice(0, 15), total: total, week: week };
  }

  var XADDTAB = {
    projectTabs: projectTabs, addTab: addTab, renameTab: renameTab, removeTab: removeTab, duplicateTab: duplicateTab,
    reorderTab: reorderTab, moveTab: moveTab, projectTimeSummary: projectTimeSummary
  };
  Object.keys(XADDTAB).forEach(function (k) { global.Store[k] = XADDTAB[k]; });

  /* ====================== Sprint 2B — การแจ้งเตือน ศูนย์อนุมัติ การติดตามโปรเจกต์ ======================
   *
   * ผลทดสอบกับผู้ใช้: กล่องแจ้งเตือน "เสียงดังแต่อ่านไม่รู้เรื่อง" และหางานรออนุมัติไม่เจอ
   * การกระทำเดียวได้หลายรายการ (มอบหมาย + ตั้งวัน + แก้รายละเอียด = 3, ส่งฟอร์ม = 3, ขออนุมัติ = 5)
   *
   * รูปข้อมูลที่เพิ่ม (SCHEMA 19) ทุกช่องไม่บังคับ ไม่มี = แบบเดิม
   *   notification.more        [{ key, params, kind, story?, ref?, x? }] ส่วนที่รวมเข้ามาในรายการเดียวกัน
   *                             (คนเดียวกัน งานเดียวกัน ภายใน 10 นาที ยังไม่ได้อ่าน) ส่วนแรกคือ key/params/kind เดิม
   *   notification.x           ส่วนแรกเกิดซ้ำกี่ครั้ง (แสดงความเห็นสองครั้ง = 2)
   *   notification.story       ความเห็นที่ทำให้เกิดรายการนี้ — โชว์เนื้อหาและพาไปที่ความเห็น
   *   notification.ref         รายการในประวัติสถานะ (ps_…) — โชว์สถานะกับบรรทัดแรก
   *   notification.snoozeUntil ISO|null เลื่อนเตือน ซ่อนจนถึงเวลานั้น (migrate เติม null)
   *   notification.wokeAt      เวลาที่กลับมาจากการเลื่อน ใช้เรียงขึ้นบนสุด
   *   user.prefs.projNotify[pid].milestones  หมุดหมายสำเร็จ (ส่วนหนึ่งของ "ติดตามโปรเจกต์")
   *   user.prefs.pfFollow[pfId]  ติดตามพอร์ตโฟลิโอ (ไม่เคยตั้ง = เจ้าของติดตาม คนอื่นไม่)
   *
   * ทุกอย่างในบล็อกนี้เป็น function declaration เพราะ hydrate() (ซึ่งเรียก migrate/seed) รันก่อนถึงบรรทัดนี้ */

  function migrate2b(d) {
    d.notifications = (d.notifications || []).filter(function (n) { return !!n && typeof n === 'object'; });
    d.notifications.forEach(function (n) {
      if (!('snoozeUntil' in n)) n.snoozeUntil = null;
      if ('more' in n && !Array.isArray(n.more)) delete n.more;
      /* รายการ "พูดถึงคุณในความเห็น" ของข้อมูลตัวอย่างรุ่นเก่าเก็บเป็นประโยคตามภาษาตอนสร้าง (ไทยหรืออังกฤษ)
       * แปลงเป็นคีย์ + คนทำ จะได้แปลตามภาษาคนอ่าน (ไม่ขึ้น "Somchai mentioned you in a comment" ในหน้าภาษาไทย) */
      var m = !n.key && /^(.+?) (พูดถึงคุณในความเห็น|mentioned you in a comment)$/.exec(String(n.text || ''));
      var who = m && (d.users || []).filter(function (u) { return u && u.name === m[1]; })[0];
      if (who) {
        n.key = 'พูดถึงคุณในความเห็น'; n.params = null; n.kind = n.kind || 'mention';
        n.actorId = who.id; n.actorName = who.name;
        var cm = (d.stories || []).filter(function (s) {
          return s && s.type === 'comment' && s.taskId === n.taskId && s.actorId === who.id;
        })[0];
        if (cm && !n.story) n.story = cm.id;
      }
    });
  }

  /** ค่าเริ่มต้นของชนิดการแจ้งเตือนเมื่อผู้ใช้ไม่เคยตั้ง — ชนิดที่ def: false ปิดไว้ก่อน */
  function kindDefault(kind) {
    for (var i = 0; i < NOTIFY_KINDS.length; i++) {
      if (NOTIFY_KINDS[i].id === kind) return NOTIFY_KINDS[i].def !== false;
    }
    return true;
  }

  /** บันทึกความเคลื่อนไหวบางคีย์แจ้งเป็นชนิดของตัวเอง (ปิดแยกได้) ที่เหลือเป็น activity */
  function logKind(key) {
    return ({ 'บันทึกเวลา {v}': 'timelog', 'ตั้งเวลาประมาณเป็น {v}': 'timelog', 'ล้างเวลาประมาณ': 'timelog' })[key] || 'activity';
  }

  function isSnoozed(n, now) {
    return !!(n && n.snoozeUntil && Date.parse(n.snoozeUntil) > (now || Date.now()));
  }

  /** เวลาที่ใช้เรียง — รายการที่เพิ่งกลับจากการเลื่อนเตือนนับเป็นของใหม่ */
  function notifAt(n) {
    return n.wokeAt && n.wokeAt > n.createdAt ? n.wokeAt : n.createdAt;
  }

  /** ทุกส่วนของรายการ (ส่วนแรก = ช่องเดิมของรายการ ตามด้วย more) */
  function notifParts(n) {
    var head = { key: n.key || null, params: n.params || null, kind: n.kind || null };
    if (!n.key) head.text = n.text;            // ข้อมูลเก่าที่เก็บเป็นประโยค
    if (n.story) head.story = n.story;
    if (n.ref) head.ref = n.ref;
    if (n.x > 1) head.x = n.x;
    return [head].concat(Array.isArray(n.more) ? n.more : []);
  }

  function notifKinds(n) {
    return notifParts(n).map(function (p) { return p.kind; });
  }

  /**
   * ทางเดียวที่การแจ้งเตือนเข้า db.notifications (notify / notifyOnly / เตือนกำหนดส่ง)
   *
   * ไม่แจ้งคนที่เป็นคนทำเอง และรวมเข้ากับรายการเดิมเมื่อ "คนเดียวกันทำกับงานเดียวกันภายใน 10 นาที"
   * และผู้รับยังไม่ได้อ่าน — สมชายมอบหมาย ตั้งวัน แก้รายละเอียด ได้บรรทัดเดียว
   * "สมชาย มอบหมายงาน … ให้คุณ · ตั้งกำหนดส่ง 4 ธ.ค. · แก้ไขรายละเอียด"
   * อ่านไปแล้ว/เก็บไปแล้ว = เริ่มรายการใหม่ ไม่ปลุกของที่เคลียร์แล้วให้กลับมาพร้อมของเก่า
   */
  function pushNotif(rec) {
    if (!rec || !rec.userId) return null;
    if (rec.actorId && rec.actorId === rec.userId) return null;
    var now = new Date().toISOString();
    var part = { key: rec.key || null, params: rec.params || null, kind: rec.kind || null };
    if (rec.story) part.story = rec.story;
    if (rec.ref) part.ref = rec.ref;
    var g = (rec.taskId && rec.actorId && part.key && !rec.dedupe && rec.kind !== 'access')
      ? notifGroupTarget(rec, now) : null;
    if (g) { mergeNotif(g, part, now); return g; }
    var n = {
      id: uid('n'), userId: rec.userId, taskId: rec.taskId || null, projectId: rec.projectId || null,
      route: rec.route || null, text: rec.text != null ? rec.text : fill(part.key || '', part.params),
      kind: part.kind, key: part.key, params: part.params,
      actorName: rec.actorName || null, actorId: rec.actorId || null, bookmarked: false,
      createdAt: now, read: false, archived: false, snoozeUntil: null
    };
    if (rec.dedupe) n.dedupe = rec.dedupe;
    if (part.story) n.story = part.story;
    if (part.ref) n.ref = part.ref;
    db.notifications.push(n);
    capNotifsFor(db, n.userId);          // ข้อ 11 — ไม่ให้กล่องแจ้งเตือนของใครโตไม่มีที่สิ้นสุด
    return n;
  }

  /** รายการเดิมที่ควรรวมด้วย — ไล่จากท้าย (ใหม่สุด) ไม่เกิน 400 รายการ */
  function notifGroupTarget(rec, nowIso) {
    var cutoff = Date.parse(nowIso) - 10 * 60000;
    var list = db.notifications;
    for (var i = list.length - 1, k = 0; i >= 0 && k < 400; i--, k++) {
      var n = list[i];
      if (!n || n.userId !== rec.userId || n.taskId !== rec.taskId || n.actorId !== rec.actorId) continue;
      if (n.read || n.archived || n.dedupe || n.snoozeUntil || !n.key || n.kind === 'access') continue;
      if ((n.more || []).length >= 11) continue;          // ยาวเกินอ่านในบรรทัดเดียว เริ่มรายการใหม่
      if (Date.parse(n.createdAt) < cutoff) continue;
      return n;
    }
    return null;
  }

  function mergeNotif(n, part, nowIso) {
    var same = JSON.stringify(part.params || null);
    var parts = [], prev = null;
    notifParts(n).forEach(function (p) {
      /* ข้อความเดียวกันค่าเดียวกัน (แสดงความเห็นอีกครั้ง แก้รายละเอียดอีกรอบ) = นับเพิ่ม เก็บอันล่าสุด
       * ความเห็นอันล่าสุดจะเป็นอันที่โชว์และพาไป */
      if (p.key === part.key && JSON.stringify(p.params || null) === same) prev = p;
      else parts.push(p);
    });
    if (prev) part.x = (prev.x || 1) + 1;
    parts.push(part);
    /* ได้รับมอบหมายแล้ว ไม่ต้องบอกอีกว่า "สร้างงานนี้" (เรื่องเดียวกัน คนรับงานสนใจแค่ว่ามีงานเข้า) */
    if (parts.some(function (p) { return p.kind === 'assigned'; })) {
      parts = parts.filter(function (p) { return p.key !== 'สร้างงานนี้'; });
    }
    /* ส่วนที่สำคัญที่สุดขึ้นหน้า (พูดถึง > มอบหมาย/ขออนุมัติ > ผลอนุมัติ > ความเห็น > ความเคลื่อนไหว)
     * เท่ากันคงลำดับเวลา — ตัวกรอง "มอบหมายให้ฉัน" "@พูดถึงฉัน" ดูทุกส่วนอยู่แล้ว (notifKinds) */
    parts = parts.map(function (p, i) { return { p: p, i: i }; }).sort(function (a, b) {
      return ((INBOX_RANK[b.p.kind] || 0) - (INBOX_RANK[a.p.kind] || 0)) || (a.i - b.i);
    }).map(function (x) { return x.p; });
    var head = parts[0];
    n.key = head.key; n.params = head.params || null; n.kind = head.kind || null;
    n.text = fill(head.key || '', head.params);
    if (head.story) n.story = head.story; else delete n.story;
    if (head.ref) n.ref = head.ref; else delete n.ref;
    if (head.x > 1) n.x = head.x; else delete n.x;
    var rest = parts.slice(1).map(function (p) {
      var o = { key: p.key, params: p.params || null, kind: p.kind || null };
      if (p.story) o.story = p.story;
      if (p.ref) o.ref = p.ref;
      if (p.x > 1) o.x = p.x;
      return o;
    });
    if (rest.length) n.more = rest; else delete n.more;
    n.createdAt = nowIso;                      // ขึ้นบนสุดอีกครั้ง
    n.read = false;
  }

  /** หมุดหมายสำเร็จ — แจ้งคนที่ติดตามโปรเจกต์ (เปิด "หมุดหมายสำเร็จ") ไม่ commit */
  function notifyMilestone(t) {
    (index().memByTask[t.id] || []).forEach(function (m) {
      var p = project(m.projectId);
      if (!p) return;
      var w = projectWatchers(p.id, 'milestones');
      if (w.length) notifyOnly(t.id, w, 'ทำหมุดหมาย “{t}” ของ {p} สำเร็จ', 'milestone', { t: t.name, p: p.name });
    });
  }

  /* ---------- อ่าน/เก็บทีละกลุ่ม (แถวที่รวมหลายรายการของงานเดียวกัน) ---------- */

  function setNotifsRead(ids, read) {
    var list = (ids || []).map(notification).filter(function (n) { return n && n.read !== !!read; });
    if (!list.length) return 0;
    list.forEach(function (n) { n.read = !!read; });
    commit();
    return list.length;
  }

  function archiveNotifs(ids) {
    var list = (ids || []).map(notification).filter(function (n) { return n && !n.archived; });
    if (!list.length) return 0;
    snapshot('เก็บการแจ้งเตือน');
    list.forEach(function (n) { n.archived = true; n.read = true; });
    commit();
    return list.length;
  }

  /* ---------- เลื่อนเตือน ----------
   * ไม่มีเซิร์ฟเวอร์ตั้งเวลา — main.js เรียก wakeSnoozed() ตอนเปิดแอปและทุกนาทีที่เปิดค้างไว้
   * ระหว่างนั้นรายการถูกซ่อนด้วยเวลาอยู่แล้ว (isSnoozed) ถึงเวลาแล้วยังไม่ถูกปลุกก็โผล่ตามปกติ */

  /** เวลาที่เลือกได้ — 1 ชม. / พรุ่งนี้ 9:00 / สัปดาห์หน้า (จันทร์ 9:00) */
  function snoozeChoices(from) {
    var now = from ? new Date(from) : new Date();
    var hour = new Date(now.getTime() + 3600000);
    var tm = new Date(now); tm.setDate(tm.getDate() + 1); tm.setHours(9, 0, 0, 0);
    var wk = new Date(now); wk.setDate(wk.getDate() + (((8 - wk.getDay()) % 7) || 7)); wk.setHours(9, 0, 0, 0);
    return [
      { id: 'hour', label: 'อีก 1 ชั่วโมง', at: hour.toISOString() },
      { id: 'tomorrow', label: 'พรุ่งนี้ 9:00', at: tm.toISOString() },
      { id: 'week', label: 'สัปดาห์หน้า (จันทร์ 9:00)', at: wk.toISOString() }
    ];
  }

  function snoozeNotifs(ids, untilIso) {
    var at = Date.parse(untilIso);
    var list = (ids || []).map(notification).filter(Boolean);
    if (!list.length || !(at > Date.now())) return 0;
    snapshot('เลื่อนเตือน');
    list.forEach(function (n) { n.snoozeUntil = new Date(at).toISOString(); });
    commit();
    return list.length;
  }

  function unsnoozeNotifs(ids) {
    var list = (ids || []).map(notification).filter(function (n) { return n && n.snoozeUntil; });
    if (!list.length) return 0;
    snapshot('เลิกเลื่อนเตือน');
    var now = new Date().toISOString();
    list.forEach(function (n) { n.snoozeUntil = null; n.wokeAt = now; });
    commit();
    return list.length;
  }

  /** รายการของฉันที่ถึงเวลาแล้ว กลับมาเป็นยังไม่อ่านและขึ้นบนสุด @returns จำนวน */
  function wakeSnoozed() {
    var me0 = db && db.currentUserId;
    if (!me0) return 0;
    var now = Date.now(), iso = new Date(now).toISOString(), n = 0;
    db.notifications.forEach(function (x) {
      if (x.userId !== me0 || !x.snoozeUntil || Date.parse(x.snoozeUntil) > now) return;
      x.snoozeUntil = null; x.read = false; x.wokeAt = iso; n++;
    });
    if (n) commit();
    return n;
  }

  function snoozedCount(userId) {
    var who = userId || db.currentUserId;
    return db.notifications.filter(function (n) {
      return n.userId === who && !n.archived && isSnoozed(n) && notifVisible(n);
    }).length;
  }

  /* ---------- ศูนย์อนุมัติ "รออนุมัติจากฉัน" ----------
   * งานขออนุมัติที่ฉันเป็นผู้อนุมัติ (ผู้รับผิดชอบ) ยังรออนุมัติ — ขอแก้ไขแล้วไม่นับ เพราะรอคนขอส่งกลับมา
   * ครบกำหนดก่อนขึ้นก่อน ไม่มีกำหนดตามลำดับที่ขอเข้ามา */
  function approvalsWaiting(userId) {
    var who = userId || db.currentUserId;
    return db.tasks.filter(function (t) {
      return isApproval(t) && !t.completed && approverIds(t).indexOf(who) >= 0 &&
        !(t.approvalVotes && t.approvalVotes[who]) &&
        (t.approval || 'pending') === 'pending' && canSeeTask(t.id);
    }).sort(function (a, b) {
      var x = a.dueOn || '9999-99-99', y = b.dueOn || '9999-99-99';
      if (x !== y) return x < y ? -1 : 1;
      var p = String(a.assignedAt || a.createdAt || ''), q = String(b.assignedAt || b.createdAt || '');
      return p < q ? -1 : p > q ? 1 : 0;
    });
  }

  /** คนขออนุมัติ = คนที่มอบงานให้ผู้อนุมัติ (ไม่รู้ = คนสร้างงาน) */
  function approvalRequester(t) {
    return user(t.assignedBy) || user(t.createdBy) || null;
  }

  /* ---------- ติดตามโปรเจกต์ / พอร์ตโฟลิโอ ----------
   * ติดตามโปรเจกต์ = เปิดสามหัวข้อในการแจ้งเตือนของโปรเจกต์พร้อมกัน (อัปเดตสถานะ งานใหม่ หมุดหมายสำเร็จ)
   * ใช้ค่าชุดเดิม (prefs.projNotify) ไม่มีที่เก็บใหม่ ปรับละเอียดทีละหัวข้อได้ที่ ⋯ → การแจ้งเตือนของโปรเจกต์นี้ */
  function projFollowing(projectId, userId) {
    var x = projNotifyOf(projectId, userId);
    return !!(x.status && x.newTasks && x.milestones);
  }

  function setProjFollow(projectId, on) {
    var u = me();
    if (!u || !project(projectId) || !projectAccess(projectId)) return false;
    u.prefs = u.prefs || {};
    u.prefs.projNotify = u.prefs.projNotify || {};
    var cur = u.prefs.projNotify[projectId] || {};
    cur.status = !!on; cur.newTasks = !!on; cur.milestones = !!on;
    u.prefs.projNotify[projectId] = cur;
    commit();
    return true;
  }

  function projFollowers(projectId) {
    return orgPeople().filter(function (u) {
      return !!projectAccess(projectId, u.id) && projFollowing(projectId, u.id);
    });
  }

  function pfFollowing(pfId, userId) {
    var u = user(userId || db.currentUserId), f = portfolio(pfId);
    if (!u || !f) return false;
    var m = u.prefs && u.prefs.pfFollow;
    if (m && Object.prototype.hasOwnProperty.call(m, pfId)) return !!m[pfId];
    return f.owner === u.id;          // เดิมแจ้งเจ้าของอยู่แล้ว คงพฤติกรรมนั้นเป็นค่าเริ่มต้น
  }

  function setPfFollow(pfId, on) {
    var u = me();
    if (!u || !portfolio(pfId) || !isActive()) return false;
    u.prefs = u.prefs || {};
    u.prefs.pfFollow = u.prefs.pfFollow || {};
    u.prefs.pfFollow[pfId] = !!on;
    commit();
    return true;
  }

  function pfFollowers(pfId) {
    return orgPeople().filter(function (u) {
      return u.role !== 'guest' && pfFollowing(pfId, u.id);
    });
  }

  /** คนที่ต้องได้ยินเรื่องสถานะของพอร์ตโฟลิโอ (ไม่รวมคนที่ทำเอง) */
  function pfWatchers(pfId) {
    return pfFollowers(pfId).map(function (u) { return u.id; })
      .filter(function (id) { return id !== db.currentUserId; });
  }

  var X2B = {
    notifParts: notifParts, notifKinds: notifKinds, isSnoozed: isSnoozed, notifAt: notifAt,
    setNotifsRead: setNotifsRead, archiveNotifs: archiveNotifs,
    snoozeChoices: snoozeChoices, snoozeNotifs: snoozeNotifs, unsnoozeNotifs: unsnoozeNotifs,
    wakeSnoozed: wakeSnoozed, snoozedCount: snoozedCount, wantsNotify: wantsNotify,
    approvalsWaiting: approvalsWaiting, approvalRequester: approvalRequester,
    projFollowing: projFollowing, setProjFollow: setProjFollow, projFollowers: projFollowers,
    pfFollowing: pfFollowing, setPfFollow: setPfFollow, pfFollowers: pfFollowers
  };
  Object.keys(X2B).forEach(function (k) { global.Store[k] = X2B[k]; });

  /* ---------- Sprint 4c — ผู้อนุมัติหลายคน + ประวัติการอนุมัติ ----------
   * t.approvers [userId] · t.approvalMode 'all'|'any' · t.approvalVotes {userId: decision รอบนี้} · t.approvalTrail [{u,d,at,note}]
   * ไม่มีฟิลด์เหล่านี้ = ผู้อนุมัติคนเดียว (ผู้รับผิดชอบ) ทำงานเหมือนเดิมทุกอย่าง ไม่ต้องเพิ่ม SCHEMA */
  function approvalMode(t) { return t && t.approvalMode === 'any' ? 'any' : 'all'; }

  function setApprovers(taskId, ids, mode) {
    var t = task(taskId);
    if (!t || t.type !== 'approval' || !can('write', taskId)) return denied('approval');
    ids = (ids || []).filter(function (u, i, a) { return user(u) && a.indexOf(u) === i; });
    if (!ids.length) return false;
    var before = approverIds(t);
    snapshot('เปลี่ยนผู้อนุมัติ');
    t.approvers = ids.length > 1 ? ids : null;
    t.approvalMode = mode === 'any' ? 'any' : 'all';
    /* Pre-pilot A — หลายคน: ไม่แตะผู้รับผิดชอบเดิม (รายชื่ออยู่ใน t.approvers) · คนเดียว = แบบเดิม ผู้อนุมัติคือผู้รับผิดชอบ */
    if (ids.length === 1) {
      t.assigneeId = ids[0];
      if (!t.assignedAt || before[0] !== ids[0]) t.assignedAt = new Date().toISOString();
      t.assignedBy = db.currentUserId;
    }
    t.approvalVotes = {};
    var fresh = ids.filter(function (u) { return before.indexOf(u) < 0; });
    log(taskId, 'ตั้งผู้อนุมัติ {n} คน', { n: ids.length });
    if (fresh.length) notifyOnly(taskId, fresh, 'ขออนุมัติ “{t}” จากคุณ', 'assigned', { t: t.name });
    commit();
    return t;
  }

  /** ตัดสินงานขออนุมัติ — ลงประวัติ แล้วสรุปผลรวมตามโหมด (ทุกคน / คนใดคนหนึ่ง) */
  function decideApproval(taskId, v, note) {
    var t = task(taskId);
    if (!t || !canApprove(taskId)) return denied('approval');
    if (v === 'pending') { updateTask(taskId, { approval: 'pending' }); return t; }
    if (['approved', 'changes', 'rejected'].indexOf(v) < 0) return false;
    var me0 = db.currentUserId, ids = approverIds(t);
    snapshot('เปลี่ยนผลอนุมัติของ “{t}”', { t: String(t.name || '').slice(0, 60) });
    t.approvalVotes = t.approvalVotes || {};
    t.approvalVotes[me0] = v;
    t.approvalTrail = (t.approvalTrail || []).concat([{ u: me0, d: v, at: new Date().toISOString(), note: String(note || '').slice(0, 500) }]).slice(-100);
    var all = approvalMode(t) === 'all' && ids.length > 1, res = v;
    if (all && v === 'approved') {
      res = ids.every(function (u) { return t.approvalVotes[u] === 'approved'; }) ? 'approved' : 'pending';
    }
    if (res === 'pending') {
      var st = APPROVAL_STATES.filter(function (x) { return x.id === v; })[0];
      var askers = [t.createdBy].concat(t.followers || []).filter(function (u, i, a) { return u && u !== me0 && a.indexOf(u) === i; });
      log(taskId, 'ลงมติ “{s}” ในการอนุมัติ ({k}/{n})', {
        s: st.label, k: ids.filter(function (u) { return t.approvalVotes[u] === 'approved'; }).length, n: ids.length }, askers);
      commit();
      return t;
    }
    if (res === t.approval) { commit(); return t; }
    updateTask(taskId, { approval: res }, { quiet: true });
    return t;
  }

  /* ---------- Sprint 4c — เตือนฉันต่องาน ----------
   * t.reminders [{id,u,at,done}] ทุกคนเห็นเฉพาะของตัวเอง ถึงเวลาแล้ว (ตอนเปิดแอปอยู่) แจ้งคนตั้ง */
  function myReminders(taskId) {
    var t = task(taskId);
    return ((t && t.reminders) || []).filter(function (r) { return r.u === db.currentUserId && !r.done; });
  }
  function reminderChoices(taskId) {
    var t = task(taskId), now = new Date();
    var out = [{ id: 'hour', label: 'อีก 1 ชั่วโมง', at: new Date(now.getTime() + 3600000).toISOString() }];
    var tm = new Date(now); tm.setDate(tm.getDate() + 1); tm.setHours(9, 0, 0, 0);
    out.push({ id: 'tomorrow', label: 'พรุ่งนี้ 9:00', at: tm.toISOString() });
    if (t && t.dueOn) {
      var d = new Date(t.dueOn + 'T09:00:00'); d.setDate(d.getDate() - 1);
      if (d.getTime() > now.getTime()) out.push({ id: 'before', label: 'วันก่อนครบกำหนด 9:00', at: d.toISOString() });
    }
    return out;
  }
  function addReminder(taskId, atIso) {
    var t = task(taskId), at = Date.parse(atIso);
    if (!t || !isActive() || !canSeeTask(taskId) || !(at > Date.now())) return false;
    snapshot('ตั้งเตือนงาน');
    t.reminders = (t.reminders || []).filter(function (r) { return !r.done; });
    t.reminders.push({ id: uid('rm'), u: db.currentUserId, at: new Date(at).toISOString(), done: false });
    commit();
    return true;
  }
  function removeReminder(taskId, rid) {
    var t = task(taskId);
    if (!t || !t.reminders) return false;
    snapshot('ลบการเตือน');
    t.reminders = t.reminders.filter(function (r) { return !(r.id === rid && r.u === db.currentUserId); });
    commit();
    return true;
  }
  /** เรียกตอนเปิดแอปและทุกนาที — แจ้งเตือนของฉันที่ถึงเวลา */
  function runReminders() {
    var now = Date.now(), n = 0, me0 = db && db.currentUserId;
    if (!me0) return 0;
    db.tasks.forEach(function (t) {
      (t.reminders || []).forEach(function (r) {
        if (r.done || r.u !== me0 || Date.parse(r.at) > now) return;
        r.done = true; n++;
        if (canSeeTask(t.id)) pushNotif({ userId: me0, taskId: t.id, key: 'เตือนตามที่ตั้งไว้: “{t}”', params: { t: t.name }, kind: 'due', dedupe: 'rm:' + r.id });
      });
    });
    if (n) commit();
    return n;
  }

  /* ---------- Sprint 4c - เพิ่มสมาชิกหลายคนพร้อมกัน (อีเมลทีละบรรทัด / CSV) ----------
   * rows [{email, name, team}] -> { added:[], dup:[], bad:[] } ใช้ addUser/emailProblem ชุดเดิม ย้อนกลับได้ทีเดียว */
  function bulkAddUsers(rows, role) {
    var out = { added: [], dup: [], bad: [], teamsCreated: [], managers: 0, managerMissing: [], managerSkipped: [] };
    if (!isAdmin()) { denied('members'); return out; }
    var seen = {}, wantMgr = [];
    batch('เพิ่มสมาชิกหลายคน', null, function () {
      (rows || []).forEach(function (r) {
        /* UX ธ.ค. ข้อ 17 — เก็บอีเมลเป็นตัวพิมพ์เล็ก (ล็อกอินด้วยบัญชีบริษัทเทียบแบบไม่สนตัวพิมพ์อยู่แล้ว ไม่ให้ได้ "Somchai@" กับ "somchai@" ปนกัน) */
        var em = String(r.email || '').trim().toLowerCase(), key = em;
        if (!em) return;
        var prob = emailProblem(em);
        if (prob) { (prob.key.indexOf('มีอยู่แล้ว') >= 0 ? out.dup : out.bad).push(em); return; }
        if (seen[key]) { out.dup.push(em); return; }
        seen[key] = 1;
        var nm = String(r.name || '').trim() || em.split('@')[0];
        /* จัดการองค์กร — แต่ละบรรทัดระบุบทบาท/อีเมลหัวหน้าเองได้ (ไม่ระบุ = บทบาทที่เลือกในหน้าต่าง) */
        var u = addUser({ name: nm, email: em, role: (r.role && ROLE_CAPS[r.role] ? r.role : null) || role || 'member' });
        if (!u) { out.bad.push(em); return; }
        out.added.push(u);
        if (r.managerEmail) wantMgr.push({ u: u, em: String(r.managerEmail).trim().toLowerCase() });
        var tn = String(r.team || '').trim().toLowerCase();
        if (tn) {
          var tm = (db.teams || []).filter(function (x) { return String(x.name || '').trim().toLowerCase() === tn; })[0];
          if (!tm) {
            tm = createTeam({ name: String(r.team).trim() });
            /* UX ธ.ค. ข้อ 17 — ทีมที่สร้างจากไฟล์นำเข้าไม่ต้องมีผู้ดูแลที่กดนำเข้าเป็นสมาชิก (ผู้ดูแลระบบจัดการทีมได้ทุกทีมอยู่แล้ว) */
            if (tm) { tm.members = (tm.members || []).filter(function (m) { return m.u !== db.currentUserId; }); out.teamsCreated.push(tm.name); }
          }
          if (tm) addTeamMember(tm.id, u.id, 'member');
        }
      });
      /* หัวหน้าหาหลังเพิ่มครบ หัวหน้าที่อยู่ในไฟล์เดียวกันจึงใช้ได้ */
      wantMgr.forEach(function (x) {
        var m = db.users.filter(function (y) { return String(y.email || '').trim().toLowerCase() === x.em; })[0];
        if (!m || m.id === x.u.id) { out.managerMissing.push(x.em); return; }
        /* ผู้ชม/บุคคลภายนอก/บัญชีที่ปิด เป็นหัวหน้าไม่ได้ (เหมือน setManager) — บอกในสรุป */
        if (!canBeManager(m) || managerCycle(x.u.id, m.id)) { out.managerSkipped.push(x.em); return; }
        x.u.managerId = m.id;
        audit('user.manager', x.u.name, m.name);
        out.managers++;
      });
    });
    return out;
  }

  var X4C = {
    parseCsv: parseCsv, bulkAddUsers: bulkAddUsers, approverIds: approverIds, approvalMode: approvalMode, setApprovers: setApprovers, decideApproval: decideApproval,
    myReminders: myReminders, reminderChoices: reminderChoices, addReminder: addReminder, removeReminder: removeReminder,
    runReminders: runReminders
  };
  Object.keys(X4C).forEach(function (k) { global.Store[k] = X4C[k]; });

  /* ---------- จัดการองค์กร (หน้าผู้ดูแลระบบ) — ตัวช่วยของแท็บสมาชิก/ข้อมูล ----------
   * อ่านอย่างเดียวหรือเรียกฟังก์ชันเดิม (addUser, csvCell) ไม่แตะด่านสิทธิ์ */

  /** ตัวย่อชื่อบนวงกลม — ตัดสัญลักษณ์ทิ้ง (ชื่อขึ้นต้นด้วย < เคยขึ้น "<S") ชื่อสองคำ = ตัวแรกของคำแรก+คำสุดท้าย
   *  คำเดียว = สองตัวแรก ตัวแรกใหญ่ ตัวที่สองเล็ก (So) ภาษาไทยข้ามสระหน้า (เ แ โ ใ ไ) ไปใช้พยัญชนะ */
  var INIT_LEAD = /^[เ-ไ]/;
  var INIT_HEAD = /^(\p{L}\p{M}*|\p{N})/u;
  function initials(name) {
    var n = String(name == null ? '' : name).trim();
    if (n.indexOf('@') > 0 && !/\s/.test(n)) n = n.split('@')[0];          // ชื่อที่เป็นอีเมล ใช้ส่วนหน้า @
    var parts = n.replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    var head = function (p) {
      var q = p.replace(INIT_LEAD, '') || p;
      return (INIT_HEAD.exec(q) || [q.charAt(0)])[0];
    };
    if (parts.length > 1) return (head(parts[0]) + head(parts[parts.length - 1])).toUpperCase();
    var q = parts[0].replace(INIT_LEAD, '') || parts[0];
    var a = head(q), b = (INIT_HEAD.exec(q.slice(a.length)) || [''])[0];
    return a.toUpperCase() + b.toLowerCase();
  }

  /** ป้ายบทบาท (ไทย) จากรหัส — ใช้ใน CSV และบันทึกการทำงาน */
  function roleLabelOf(id) {
    var r = ROLES.filter(function (x) { return x.id === id; })[0];
    return r ? r.label : String(id || '');
  }
  /** อ่านบทบาทจากข้อความที่คนพิมพ์ (ไทยหรืออังกฤษ ชื่อเก่าก็รับ) ไม่รู้จัก = null */
  var ROLE_WORDS = {
    admin: 'admin', administrator: 'admin', 'ผู้ดูแลระบบ': 'admin', 'ผู้ดูแล': 'admin', 'แอดมิน': 'admin',
    member: 'member', 'สมาชิก': 'member',
    guest: 'guest', external: 'guest', 'บุคคลภายนอก': 'guest',
    viewer: 'viewer', 'read-only': 'viewer', readonly: 'viewer', 'ผู้ชม': 'viewer', 'ดูอย่างเดียว': 'viewer', 'ดูได้อย่างเดียว': 'viewer'
  };
  function roleFromText(s) {
    var k = String(s == null ? '' : s).trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(ROLE_WORDS, k) ? ROLE_WORDS[k] : null;
  }

  /** สถานะของสมาชิก: off = ปิดบัญชีแล้ว · never = ยังไม่เคยเข้าใช้ · active = ใช้งาน */
  function memberStatus(u) {
    u = typeof u === 'string' ? user(u) : u;
    if (!u) return null;
    if (u.active === false) return 'off';
    return u.lastSeenAt ? 'active' : 'never';
  }
  /** กรองรายชื่อในแท็บสมาชิก f = { q, role, status } (status active = ยังไม่ปิด รวมคนที่ยังไม่เคยเข้าใช้) */
  function filterMembers(f) {
    f = f || {};
    var q = String(f.q || '').trim().toLowerCase();
    return db.users.filter(function (u) {
      if (q && (String(u.name || '') + ' ' + String(u.email || '')).toLowerCase().indexOf(q) < 0) return false;
      if (f.role && u.role !== f.role) return false;
      var st = memberStatus(u);
      if (f.status === 'active' && st === 'off') return false;
      if (f.status === 'off' && st !== 'off') return false;
      if (f.status === 'never' && st !== 'never') return false;
      return true;
    });
  }

  /** ส่งออกรายชื่อสมาชิกเป็น CSV (ผู้ดูแลระบบเท่านั้น) — BOM ให้ Excel อ่านไทยถูก, กันสูตร Excel ด้วย csvCell */
  function membersCsv() {
    if (!adminOnly()) return '';
    var T = global.I18N && global.I18N.t ? global.I18N.t : function (s) { return s; };
    var lines = [['ชื่อ', 'อีเมล', 'บทบาท', 'หัวหน้า', 'ทีม', 'เข้าใช้ล่าสุด', 'สถานะ'].map(function (x) { return csvCell(T(x)); }).join(',')];
    var ST = { off: 'ปิดแล้ว', never: 'ยังไม่เคยเข้าใช้', active: 'ใช้งาน' };
    db.users.forEach(function (u) {
      var m = u.managerId ? user(u.managerId) : null;
      lines.push([
        u.name || '', u.email || '', T(roleLabelOf(u.role || 'member')), m ? m.name || '' : '',
        myTeams(u.id).map(function (t) { return t.name; }).join('; '),
        u.lastSeenAt || '', T(ST[memberStatus(u)])
      ].map(csvCell).join(','));
    });
    return '﻿' + lines.join('\r\n');
  }

  /** อ่านข้อความเพิ่มหลายคน: บรรทัดละคน "อีเมล, ชื่อ, ทีม, บทบาท, อีเมลหัวหน้า" (คั่นด้วย , ; หรือแท็บ)
   *  isCsv = มาจากไฟล์ CSV (รองรับเครื่องหมายคำพูด) · คืน { rows, badRole:[{line,text}], newTeams:[ชื่อ] } */
  function parseBulkMembers(text, defRole, isCsv) {
    var out = { rows: [], badRole: [], newTeams: [] };
    var raw = isCsv ? parseCsv(String(text || '')) : String(text || '').split(/\r?\n/).map(function (l) { return l.split(/[,\t;]/); });
    var have = {}, seenNew = {};
    (db.teams || []).forEach(function (t) { have[String(t.name || '').trim().toLowerCase()] = true; });
    raw.forEach(function (r, i) {
      var c = (r || []).map(function (x) { return String(x == null ? '' : x).trim(); });
      if (!c[0]) return;
      if (c[0].indexOf('@') < 0 && /^(e-?mail|อีเมล)$/i.test(c[0])) return;        // แถวหัวตาราง
      var role = defRole || 'member';
      if (c[3]) {
        var rr = roleFromText(c[3]);
        if (rr) role = rr; else out.badRole.push({ line: i + 1, text: c[3] });
      }
      out.rows.push({ email: c[0].toLowerCase(), name: c[1] || '', team: c[2] || '', role: role, managerEmail: (c[4] || '').toLowerCase() });
      var tk = (c[2] || '').toLowerCase();
      if (tk && !have[tk] && !seenNew[tk]) { seenNew[tk] = true; out.newTeams.push(c[2]); }
    });
    return out;
  }

  /** คนที่ผู้ดูแลลบออกจากองค์กร (ใหม่สุดก่อน) */
  function removedMembers() {
    return (db.removedUsers || []).filter(function (r) { return r && r.kind === 'removed'; }).slice()
      .sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
  }
  /** เพิ่มคนที่ถูกลบกลับ (รหัสเดิม — ประวัติและชื่อในความเห็นกลับมาเชื่อมกัน) บทบาทสมาชิก */
  function restoreRemovedUser(id) {
    var r = removedMembers().filter(function (x) { return x.id === id; })[0];
    if (!r) return null;
    return addUser({ id: r.id, name: r.name || String(r.email || '').split('@')[0] || '?', email: r.email || '', role: 'member' });
  }

  /** นับไฟล์แนบในงาน แยกที่ฝังอยู่ในไฟล์ข้อมูล (data:) กับที่เป็นลิงก์/อยู่บนไดรฟ์ — ตัวเลขเดียวที่หน้าข้อมูลและสำรองใช้ */
  function fileStats() {
    var o = { total: 0, embedded: 0, linked: 0, embeddedBytes: 0 };
    db.tasks.forEach(function (t) {
      (t.attachments || []).forEach(function (a) {
        o.total++;
        if (a && typeof a.url === 'string' && a.url.indexOf('data:') === 0) { o.embedded++; o.embeddedBytes += a.size || photoBytes(a.url); }
        else o.linked++;
      });
    });
    return o;
  }

  var XADM = {
    initials: initials, roleLabelOf: roleLabelOf, roleFromText: roleFromText, memberStatus: memberStatus, filterMembers: filterMembers,
    membersCsv: membersCsv, parseBulkMembers: parseBulkMembers, removedMembers: removedMembers, restoreRemovedUser: restoreRemovedUser,
    fileStats: fileStats
  };
  Object.keys(XADM).forEach(function (k) { global.Store[k] = XADM[k]; });

  /* ---------- แชร์และสิทธิ์ (adm-share) ----------
   * B  เพดานตามบทบาทองค์กร — สิทธิ์ในโปรเจกต์ที่ให้ไว้เกินเพดานไม่มีผลจริง (ผู้ชมแก้ไม่ได้แม้ให้ "แก้ไขได้")
   * C  เปลี่ยนเป็นส่วนตัวแล้วคนที่ทำงานอยู่ไม่หลุด (เพิ่มเป็นสมาชิกให้ในจุดย้อนกลับเดียวกัน)
   * D  โดเมนอีเมลของบริษัท — ล็อกอินครั้งแรกนอกโดเมน = บุคคลภายนอก
   * E  ใครสร้างโปรเจกต์/ทีมได้
   * F  รายการสิ่งที่ต้องโอนตอนปิดบัญชี/ลบ และโอนทั้งหมดในครั้งเดียว */

  /* ---- B เพดาน ---- ใช้ accessCap ตัวเดียวกับด่านสิทธิ์ (guest สูงสุด "แก้ไขได้" viewer ดูอย่างเดียว) — บัญชีที่ปิด = ไม่มีเพดาน (null) */
  function accessCeiling(userId) {
    var u = user(userId);
    if (!u || u.active === false) return null;
    return accessCap(userId);
  }
  function capAccess(userId, access) {
    var c = accessCeiling(userId);
    if (!c || !ACCESS_RANK[access]) return access;
    return (ACCESS_RANK[access] || 0) > (ACCESS_RANK[c] || 0) ? c : access;
  }
  /** สิทธิ์ที่ให้ไว้ในรายชื่อ เทียบกับสิทธิ์ที่ใช้ได้จริง { granted, ceiling, effective, capped } */
  function memberAccessInfo(projectId, userId) {
    var m = projectMembers(projectId).filter(function (x) { return x.userId === userId; })[0];
    var granted = m ? m.access : null, ceiling = accessCeiling(userId);
    var effective = granted ? capAccess(userId, granted) : null;
    return { granted: granted, ceiling: ceiling, effective: effective, capped: !!granted && effective !== granted };
  }

  /** เชิญหลายคนเข้าโปรเจกต์ในครั้งเดียว — แต่ละคนได้ไม่เกินเพดานของตัวเอง ย้อนกลับได้ครั้งเดียว
   *  @returns { added: [user], capped: [{ user, access }] } หรือ null ถ้าไม่มีสิทธิ์ */
  function inviteToProject(projectId, userIds, access) {
    var p = project(projectId);
    if (!p || !ACCESS_RANK[access]) return null;
    if (!canAddMembers(projectId)) { denied('members'); return null; }
    /* H2 — ให้ได้ไม่เกินสิทธิ์ของคนเชิญเอง (grantCap) */
    if ((ACCESS_RANK[access] || 0) > (ACCESS_RANK[grantCap(projectId)] || 0)) { denied('members'); return null; }
    var out = { added: [], capped: [] }, seen = {};
    var list = [].concat(userIds || []).filter(function (id) {
      var u = user(id);
      if (!u || u.active === false || seen[id]) return false;
      seen[id] = true;
      return true;
    });
    if (!list.length) return out;
    batch('เชิญเข้าโปรเจกต์', null, function () {
      list.forEach(function (id) {
        var u = user(id), a = capAccess(id, access);
        setMemberRaw(projectId, id, a);
        audit('project.member', p.name, u.name + ' → ' + a, null, 'pm:' + projectId + '|' + id);
        out.added.push(u);
        if (a !== access) out.capped.push({ user: u, access: a });
      });
      notifyOnly(null, list, 'เชิญคุณเข้าโปรเจกต์ {p}', 'activity', { p: p.name }, false, { projectId: projectId, route: 'p-overview' });
    });
    return out;
  }

  /* ---- C ก่อนเปลี่ยนเป็นส่วนตัว ----
   * คนที่จะหลุดคือคนที่ตอนนี้เห็นโปรเจกต์เพราะเปิดทั้งองค์กรอย่างเดียว (ไม่ใช่สมาชิก ไม่ใช่ผู้ดูแลระบบ ไม่ได้สิทธิ์ผ่านทีม)
   * และกำลังทำงานอยู่: ถูกมอบงานที่ยังไม่เสร็จ ติดตามโปรเจกต์ หรือแก้/คอมเมนต์ในโปรเจกต์ใน 30 วันที่ผ่านมา
   * @returns [{ user, access, why: ['assignee'|'follower'|'editor'] }] */
  var RECENT_EDIT_DAYS = 30;
  function privatizePlan(projectId) {
    var p = project(projectId);
    if (!p || p.visibility === 'private') return [];
    var why = {}, order = [];
    var add = function (uid0, k) {
      if (!uid0) return;
      if (!why[uid0]) { why[uid0] = []; order.push(uid0); }
      if (why[uid0].indexOf(k) < 0) why[uid0].push(k);
    };
    /* เจ้าของโปรเจกต์ที่เปิดทั้งองค์กรมักไม่ได้อยู่ในรายชื่อสมาชิก (createProjectRaw ไม่ได้เพิ่ม) — เปลี่ยนเป็นส่วนตัวแล้วเจ้าของต้องไม่หลุด
     * เพิ่มเป็น "ผู้ดูแล" (ไม่เกินเพดานของบทบาท) · บุคคลภายนอก/ผู้ชมที่เป็นเจ้าของไม่นับเป็นเจ้าของตรงนี้ */
    var ownerU = p.owner ? user(p.owner) : null;
    var ownerId = ownerU && ownerU.active !== false && ownerU.role !== 'guest' && ownerU.role !== 'viewer' ? ownerU.id : null;
    if (ownerId) add(ownerId, 'owner');
    var ids = {};
    tasksInProject(projectId).forEach(function (x) { treeIds(x.task.id, ids); });
    Object.keys(ids).forEach(function (tid) {
      var t = task(tid);
      if (t && !t.completed) add(t.assigneeId, 'assignee');
    });
    orgPeople().forEach(function (u) { if (projFollowing(projectId, u.id)) add(u.id, 'follower'); });
    var since = Date.now() - RECENT_EDIT_DAYS * 86400000;
    db.stories.forEach(function (s) {
      if (ids[s.taskId] && s.actorId && !s.sys && (Date.parse(s.createdAt) || 0) >= since) add(s.actorId, 'editor');
    });
    (p.statusLog || []).forEach(function (s) { if ((Date.parse(s.at) || 0) >= since) add(s.by, 'editor'); });
    var members = {};
    projectMembers(projectId).forEach(function (m) { members[m.userId] = true; });
    var viaTeam = function (uid0) {
      return (p.teams || []).some(function (s) { return isTeamMember(s.id, uid0); });
    };
    return order.map(function (uid0) {
      var u = user(uid0);
      if (!u || u.active === false || u.role === 'admin' || u.role === 'guest') return null;
      if (members[uid0]) return null;
      if (uid0 === ownerId) {
        /* เจ้าของได้สิทธิ์ผ่านทีมระดับผู้ดูแลอยู่แล้ว = ไม่ต้องเพิ่ม */
        if ((p.teams || []).some(function (s) { return s.access === 'admin' && isTeamMember(s.id, uid0); })) return null;
        return { user: u, access: capAccess(uid0, 'admin'), why: why[uid0] };
      }
      if (viaTeam(uid0)) return null;
      return { user: u, access: capAccess(uid0, 'edit'), why: why[uid0] };
    }).filter(Boolean);
  }

  /* ---- D โดเมนอีเมลของบริษัท ---- */
  var DOMAIN_RE = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
  function normDomain(s) { return String(s || '').trim().toLowerCase().replace(/^\*?@/, '').replace(/^\*\./, '').replace(/\.$/, ''); }
  function orgDomains() {
    var l = db.settings && db.settings.orgDomains;
    return Array.isArray(l) ? l.filter(function (d) { return typeof d === 'string' && DOMAIN_RE.test(d); }) : [];
  }
  /** แยกข้อความ (คั่นด้วยจุลภาค เว้นวรรค หรือขึ้นบรรทัด) เป็นโดเมน { ok: [...], bad: [...] } */
  function parseDomains(input) {
    var raw = Array.isArray(input) ? input : String(input || '').split(/[\s,;]+/);
    var ok = [], bad = [];
    raw.forEach(function (x) {
      var d = normDomain(x);
      if (!d) return;
      if (!DOMAIN_RE.test(d)) { if (bad.indexOf(String(x).trim()) < 0) bad.push(String(x).trim()); return; }
      if (ok.indexOf(d) < 0) ok.push(d);
    });
    return { ok: ok, bad: bad };
  }
  /** ผู้ดูแลระบบตั้งรายชื่อโดเมน (ว่าง = ทุกโดเมนเป็นสมาชิกเหมือนเดิม) — มีโดเมนที่ผิดรูปแบบ = ไม่บันทึกเลย */
  function setOrgDomains(input) {
    if (!adminOnly()) return { ok: false, bad: [] };
    var r = parseDomains(input);
    if (r.bad.length) return { ok: false, bad: r.bad };
    snapshot('ตั้งโดเมนอีเมลของบริษัท');
    db.settings = db.settings || {};
    db.settings.orgDomains = r.ok;
    audit('settings.orgDomains', r.ok.join(', ') || '—');
    commit();
    return { ok: true, domains: r.ok, bad: [] };
  }
  function emailInOrg(email) {
    var ds = orgDomains();
    if (!ds.length) return true;
    var dom = String(email || '').trim().toLowerCase().split('@')[1] || '';
    return ds.some(function (d) { return dom === d || (dom.length > d.length && dom.slice(-d.length - 1) === '.' + d); });
  }
  /** บทบาทของคนที่ล็อกอินครั้งแรก (ไม่ใช่คนแรกของระบบ และผู้ดูแลไม่ได้เพิ่มไว้ล่วงหน้า) */
  function firstLoginRole(email) { return emailInOrg(email) ? 'member' : 'guest'; }

  /* ---- E ใครสร้างโปรเจกต์/ทีมได้ ---- ค่าเริ่มต้นตามเจ้าของระบบ: โปรเจกต์ = สมาชิกทุกคน ทีม = เฉพาะผู้ดูแลระบบ */
  var CREATE_DEFAULT = { project: 'members', team: 'admins' };
  function createPolicy(kind) {
    var v = db.settings && db.settings[kind === 'team' ? 'createTeam' : 'createProject'];
    return v === 'members' || v === 'admins' ? v : CREATE_DEFAULT[kind === 'team' ? 'team' : 'project'];
  }
  function canCreateProject() { return can('structure') && (createPolicy('project') !== 'admins' || isAdmin()); }
  function canCreateTeam() { return can('structure') && (createPolicy('team') !== 'admins' || isAdmin()); }
  function setCreatePolicy(kind, v) {
    if (!adminOnly()) return false;
    if ((kind !== 'project' && kind !== 'team') || (v !== 'members' && v !== 'admins')) return false;
    var key = kind === 'team' ? 'createTeam' : 'createProject';
    snapshot(kind === 'team' ? 'ตั้งสิทธิ์สร้างทีม' : 'ตั้งสิทธิ์สร้างโปรเจกต์');
    db.settings = db.settings || {};
    db.settings[key] = v;
    audit('settings.' + key, v === 'admins' ? 'เฉพาะผู้ดูแลระบบ' : 'สมาชิกทุกคน');
    commit();
    return true;
  }

  /* ---- F รายการสิ่งที่ผูกกับคนหนึ่ง (ก่อนปิดบัญชี/ลบ) ----
   * tasks      งานที่ยังไม่เสร็จที่เขารับผิดชอบ (ไม่รวมงานขออนุมัติที่รอเขาตัดสิน — อยู่ใน approvals)
   * approvals  งานขออนุมัติที่รอเขาตัดสินอยู่
   * projects   โปรเจกต์ที่เป็นเจ้าของหรือผู้ดูแลโปรเจกต์
   * teams      ทีมที่เขาเป็นผู้ดูแลทีมคนเดียว
   * portfolios / goals  ที่เป็นเจ้าของ (เป้าหมายที่ปิดแล้วไม่นับ)
   * forms      ฟอร์มที่ส่งเรื่องมาให้เขา · rules  กฎอัตโนมัติที่มอบงานให้เขา */
  var HANDOVER_KINDS = ['tasks', 'approvals', 'projects', 'teams', 'portfolios', 'goals', 'forms', 'rules'];
  function waitingOn(t, uid0) {
    return isApproval(t) && !t.completed && (t.approval || 'pending') === 'pending' &&
      approverIds(t).indexOf(uid0) >= 0 && !(t.approvalVotes && t.approvalVotes[uid0]);
  }
  function ruleActs(a) {
    var out = [];
    (a.paths || []).forEach(function (x) { (x.acts || []).forEach(function (y) { out.push(y); }); });
    (a.els || []).forEach(function (y) { out.push(y); });
    (a.acts || []).forEach(function (y) { out.push(y); });
    return out;
  }
  function ruleAssignsTo(a, uid0) {
    return ruleActs(a).some(function (x) {
      return x && x.type === 'assign' && (x.user === uid0 || (x.list || []).indexOf(uid0) >= 0);
    });
  }
  function handoverPlan(userId) {
    var plan = { tasks: [], approvals: [], projects: [], teams: [], portfolios: [], goals: [], forms: [], rules: [], total: 0 };
    if (!user(userId)) return plan;
    db.tasks.forEach(function (t) {
      if (waitingOn(t, userId)) plan.approvals.push(t);
      else if (t.assigneeId === userId && !t.completed) plan.tasks.push(t);
    });
    plan.projects = projectRolesOf(userId);
    plan.teams = teams().filter(function (t) {
      var ad = teamAdminsOf(t);
      return ad.length === 1 && ad[0] === userId;
    });
    plan.portfolios = (db.portfolios || []).filter(function (f) { return f.owner === userId; });
    plan.goals = (db.goals || []).filter(function (g) { return g.owner === userId && !g.closed; });
    db.projects.forEach(function (p) {
      (p.forms || []).forEach(function (f) {
        if (f.assignee === userId) plan.forms.push({ id: p.id + ':' + f.id, project: p, form: f });
      });
      (p.automations || []).forEach(function (a) {
        if (ruleAssignsTo(a, userId)) plan.rules.push({ id: p.id + ':' + a.id, project: p, rule: a });
      });
    });
    HANDOVER_KINDS.forEach(function (k) { plan.total += plan[k].length; });
    return plan;
  }
  function swapId(list, from, to) {
    var out = [];
    (list || []).forEach(function (x) { var y = x === from ? to : x; if (out.indexOf(y) < 0) out.push(y); });
    return out;
  }
  /**
   * โอนทุกอย่างในรายการให้คนเดียวในครั้งเดียว (ย้อนกลับได้ครั้งเดียว บันทึกผู้ดูแลบรรทัดเดียวพร้อมจำนวน)
   * @param plan  ไม่ส่ง = ทั้งหมด · { kind: true|false|[รายการที่เลือก] } = เฉพาะที่เลือก (ตรวจกับรายการล่าสุดอีกครั้ง)
   * @returns { tasks, approvals, projects, teams, portfolios, goals, forms, rules, total } หรือ null
   */
  function applyHandover(fromId, toId, plan) {
    if (!adminOnly()) return null;
    var from = user(fromId), to = user(toId);
    if (!from || !to || fromId === toId || to.active === false) return null;
    var fresh = handoverPlan(fromId);
    var pick = function (k) {
      if (!plan) return fresh[k];
      var want = plan[k];
      if (want === true) return fresh[k];
      if (!Array.isArray(want)) return [];
      var ids = {};
      want.forEach(function (x) { ids[x && x.id ? x.id : x] = true; });
      return fresh[k].filter(function (x) { return ids[x.id]; });
    };
    var n = { total: 0 };
    HANDOVER_KINDS.forEach(function (k) { n[k] = 0; });
    var nowIso = new Date().toISOString();
    var logTo = function (t, key) {
      db.stories.push({ id: uid('st'), taskId: t.id, actorId: db.currentUserId, type: 'log', text: key,
        params: { who: from.name }, createdAt: nowIso });
    };
    batch('โอนงานต่อ', null, function () {
      pick('tasks').forEach(function (t) {
        mtForget(t.id, t.assigneeId);
        t.assigneeId = to.id;
        stampAssign(t);
        t.followers = t.followers || [];
        if (t.followers.indexOf(to.id) < 0) t.followers.push(to.id);
        logTo(t, 'รับช่วงงานต่อจาก {who}');
        n.tasks++;
      });
      pick('approvals').forEach(function (t) {
        if (t.assigneeId === fromId) { mtForget(t.id, t.assigneeId); t.assigneeId = to.id; stampAssign(t); }
        if (t.approvers) t.approvers = swapId(t.approvers, fromId, to.id);
        t.followers = t.followers || [];
        if (t.followers.indexOf(to.id) < 0) t.followers.push(to.id);
        logTo(t, 'รับช่วงการอนุมัติต่อจาก {who}');
        n.approvals++;
      });
      /* ทุกการเปลี่ยนสิทธิ์ลงบันทึกผู้ดูแลพร้อม ref ที่ตัวตรวจไฟล์กลางใช้ (เครื่องอื่นจะไม่ขึ้นการแจ้งเตือนสิทธิ์) */
      pick('projects').forEach(function (p) {
        if (p.owner === fromId) setProjectOwner(p.id, to.id, true);
        var wasAdmin = projectMembers(p.id).some(function (m) { return m.userId === fromId && m.access === 'admin'; });
        if (wasAdmin || p.visibility === 'private') {
          var lvl = capAccess(to.id, 'admin');
          setMemberRaw(p.id, to.id, lvl);
          audit('project.member', p.name, to.name + ' → ' + lvl, null, 'pm:' + p.id + '|' + to.id);
        }
        n.projects++;
      });
      pick('teams').forEach(function (t) {
        var m = t.members.filter(function (x) { return x.u === to.id; })[0];
        if (m) m.role = 'admin'; else t.members.push({ u: to.id, role: 'admin' });
        audit(m ? 'team.role' : 'team.member', t.name, m ? '{who} → {v}' : to.name, m ? { who: to.name, v: 'admin' } : null, 'tm:' + t.id + '|' + to.id);
        n.teams++;
      });
      pick('portfolios').forEach(function (f) { f.owner = to.id; n.portfolios++; });
      pick('goals').forEach(function (g) {
        g.owner = to.id;
        if (Array.isArray(g.members) && g.members.indexOf(to.id) < 0) g.members.push(to.id);
        n.goals++;
      });
      pick('forms').forEach(function (x) { x.form.assignee = to.id; n.forms++; });
      pick('rules').forEach(function (x) {
        ruleActs(x.rule).forEach(function (a) {
          if (!a || a.type !== 'assign') return;
          if (a.user === fromId) a.user = to.id;
          if (Array.isArray(a.list)) a.list = swapId(a.list, fromId, to.id);
        });
        n.rules++;
      });
      HANDOVER_KINDS.forEach(function (k) { n.total += n[k]; });
      if (!n.total) return;
      var work = n.tasks + n.approvals;
      var first = pick('tasks')[0] || pick('approvals')[0];
      if (work) notifyOnly(first ? first.id : null, [to.id], 'โอนงานที่ยังไม่เสร็จ {n} งาน จาก {who} มาให้คุณ', 'assigned', { n: work, who: from.name });
      if (n.total > work) notifyOnly(null, [to.id], 'โอนความรับผิดชอบ {n} รายการ จาก {who} มาให้คุณ', 'activity',
        { n: n.total - work, who: from.name }, false, { route: 'mytasks' });
      audit('user.handover', from.name,
        'โอนให้ {who}: งาน {t} · อนุมัติ {a} · โปรเจกต์ {p} · ทีม {tm} · พอร์ตโฟลิโอ {pf} · เป้าหมาย {g} · ฟอร์ม {f} · กฎอัตโนมัติ {r}',
        { who: to.name, t: n.tasks, a: n.approvals, p: n.projects, tm: n.teams, pf: n.portfolios, g: n.goals, f: n.forms, r: n.rules }, to.id);
    });
    return n;
  }

  var X_SHARE = {
    accessCeiling: accessCeiling, capAccess: capAccess, memberAccessInfo: memberAccessInfo, inviteToProject: inviteToProject,
    privatizePlan: privatizePlan,
    orgDomains: orgDomains, parseDomains: parseDomains, setOrgDomains: setOrgDomains, emailInOrg: emailInOrg, firstLoginRole: firstLoginRole,
    createPolicy: createPolicy, canCreateProject: canCreateProject, canCreateTeam: canCreateTeam, setCreatePolicy: setCreatePolicy,
    handoverPlan: handoverPlan, applyHandover: applyHandover, HANDOVER_KINDS: HANDOVER_KINDS
  };
  Object.keys(X_SHARE).forEach(function (k) { global.Store[k] = X_SHARE[k]; });

  /* ---------- UX ธ.ค. — ตัวช่วยล้วน (ไม่แตะข้อมูล) ที่หน้าจอใช้ และเทสต์หน่วยเรียกตรงได้ ---------- */

  /** สถานะค้นหาขั้นสูงเมื่อเปลี่ยนหน้า
   *  - เริ่มค้นหาด่วนจากหน้าอื่น = เริ่มสะอาด (เดิมเงื่อนไขที่ค้างจากการ์ด "งานเลยกำหนด" ทำให้ค้นงานที่มีอยู่จริงแล้ว "ไม่พบงาน")
   *  - ตัวกรองชั่วคราว (temp: เปิดจากการ์ดตัวเลข) หายเมื่อออกจากหน้าค้นหา
   *  คืนออบเจกต์ใหม่เมื่อต้องรีเซ็ต ไม่งั้นคืนตัวเดิม */
  function searchAdvNext(adv, fromType, toType) {
    var blank = { conds: [], mode: 'list', open: false, help: !!(adv && adv.help), temp: false };
    if (!adv) return blank;
    if (toType !== 'search') return adv.temp ? blank : adv;
    if (fromType !== 'search') return blank;
    return adv;
  }

  /** วันที่ที่พิมพ์ในช่องวันที่ — ตัวอ่านเดียวกับช่องเพิ่มงาน (quickAdd): วันนี้ พรุ่งนี้ มะรืน ศุกร์ วันจันทร์หน้า friday
   *  15/12 15/12/2569 15 ธ.ค. 15 ธันวาคม 2569 และ 2026-12-15
   *  คืน 'YYYY-MM-DD' · ข้อความว่าง = '' · อ่านไม่ออก = null (มีคำอื่นปนอยู่ก็ถือว่าอ่านไม่ออก ไม่เดา) */
  function parseDateText(text) {
    var s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!s) return '';
    var m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/.exec(s);
    if (m) {
      var y = +m[1]; if (y > 2400) y -= 543;
      var d0 = new Date(y, +m[2] - 1, +m[3]);
      return d0.getFullYear() === y && d0.getMonth() === +m[2] - 1 && d0.getDate() === +m[3] ? iso(d0) : null;
    }
    s = s.replace(/^(\d{1,2})[-.](\d{1,2})(?:[-.](\d{4}))?$/, function (a, d, mo, yr) { return d + '/' + mo + (yr ? '/' + yr : ''); });
    var probe = 'ก ' + s;                       // ชื่องานหลอกหนึ่งตัวอักษร — quickAdd ไม่แยกอะไรถ้าชื่องานจะว่าง
    var r = quickAdd(probe, null, true);
    return r && r.dueOn && r.name === 'ก' ? r.dueOn : null;
  }

  /** เทมเพลตกฎ "สถานะ อย. = อนุมัติแล้ว → ไปเซกชันถัดไป"
   *  ฟิลด์: ตัวเลือกที่ชื่อมี อย./FDA/สถานะ (ไม่มีก็ฟิลด์ตัวเลือกแรก)
   *  ค่า: ตัวเลือกที่มี อนุมัติ / ได้รับ / ผ่าน — ไม่มี = ว่าง (คนต้องเลือกเองก่อนบันทึก เดิมหยิบตัวเลือกแรก "ยังไม่ยื่น")
   *  เซกชัน: เซกชันที่อยู่ถัดจากเซกชัน อย. จริง ๆ — ไม่มีเซกชัน อย. หรือเป็นเซกชันสุดท้าย = ว่าง (ให้เลือกเอง) */
  function autoTplFda(p) {
    var out = { field: null, val: '', sec: '' };
    if (!p) return out;
    var fs = (p.fields || []).filter(function (f) { return f.type === 'select'; });
    var f = fs.filter(function (x) { return /อย\.?|fda/i.test(x.name); })[0] ||
            fs.filter(function (x) { return /สถานะ/.test(x.name); })[0] || fs[0] || null;
    out.field = f;
    if (f) {
      var opt = (f.options || []).filter(function (o) { return /อนุมัติ|ได้รับ|ผ่าน|approv/i.test(o.name) && !/ไม่|ยัง/.test(o.name); })[0];
      out.val = opt ? opt.name : '';
    }
    var arr = p.sections || [], at = -1;
    arr.forEach(function (s, i) { if (at < 0 && /อย\.?|fda|จดแจ้ง/i.test(s.name)) at = i; });
    if (at >= 0 && arr[at + 1]) out.sec = arr[at + 1].id;
    return out;
  }

  /** UX ธ.ค. ข้อ 13 — ใครจะได้รับ "ขอรายงานสถานะ" (ชุดเดียวกับที่ pfRequestStatus ส่งจริง) ไว้ให้ดูก่อนกดส่ง
   *  คืน [{ owner: user, projects: [project] }] เรียงตามชื่อ */
  function pfStatusRequestPlan(pfId) {
    var cutoff = addDays(today(), -7), by = {}, out = [];
    portfolioProjects(pfId).forEach(function (p) {
      if (!p || !p.owner || p.owner === db.currentUserId || !user(p.owner)) return;
      var lg = p.statusLog || [], last = lg[lg.length - 1], at = last && dayOf(last.at || last.createdAt);
      if (p.status && at && at >= cutoff) return;
      if (!by[p.owner]) { by[p.owner] = { owner: user(p.owner), projects: [] }; out.push(by[p.owner]); }
      by[p.owner].projects.push(p);
    });
    return out.sort(function (a, b) { return String(a.owner.name).localeCompare(String(b.owner.name), 'th'); });
  }

  var X_UXDEC = { searchAdvNext: searchAdvNext, parseDateText: parseDateText, autoTplFda: autoTplFda, pfStatusRequestPlan: pfStatusRequestPlan };
  Object.keys(X_UXDEC).forEach(function (k) { global.Store[k] = X_UXDEC[k]; });


  /* ---------- D4 — งานเบื้องหลังส่วนตัวไม่ส่งไฟล์ขึ้นทันที (ดู bgWrap) ----------
   * ห่อเฉพาะทางเข้าจากหน้าจอ/ตัวจับเวลา ฟังก์ชันภายในที่เรียกกันเองไม่เปลี่ยน */
  ['mtMarkSeen', 'mtSetView', 'setProjView', 'setPfView', 'setCalPrefs', 'wakeSnoozed', 'runReminders',
   'runStaleCheck', 'checkDueReminders', 'checkStatusReminders', 'checkGoalReminders'].forEach(function (k) {
    if (typeof global.Store[k] === 'function') global.Store[k] = bgWrap(global.Store[k]);
  });

})(window);
