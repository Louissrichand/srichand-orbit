/* Orbit - Sprint 4c
 * ผู้อนุมัติหลายคน + ประวัติการอนุมัติ (ส่วนหน้าจอ) / เตือนฉันต่องาน / Excel (.xlsx) / เพิ่มสมาชิกหลายคนด้วยอีเมลหรือ CSV
 * ตรรกะข้อมูลอยู่ท้าย store.js (บล็อก Sprint 4c) ที่นี่มีแต่หน้าจอ โหลดก่อน main.js
 * ไม่เพิ่ม SCHEMA: ฟิลด์ใหม่ (approvers, approvalMode, approvalVotes, approvalTrail, reminders) ถ้าไม่มี = ค่าเริ่มต้น
 */
(function (global) {
  'use strict';

  var S = global.Store, R = global.Render, L = global.I18N.t;
  function esc(x) { return R.esc(x); }
  function I(n, s) { return global.Icons ? global.Icons.icon(n, s) : ''; }
  var API = null;

  var DEC = { approved: ['อนุมัติ', '#37c5ab'], changes: ['ขอให้แก้ไข', '#fd612c'], rejected: ['ปฏิเสธ', '#e8384f'], pending: ['รอ', '#f5a623'] };
  function pill(k) {
    var d = DEC[k] || DEC.pending;
    return '<span class="approval-pill" data-tint style="' + global.A11y.tintStyle(d[1]) + '">' + esc(L(d[0])) + '</span>';
  }

  /* ====================== ผู้อนุมัติหลายคน + ประวัติ ====================== */
  global.Orbit4c = {
    approvalPanel: function (t) {
      var ids = S.approverIds(t), multi = ids.length > 1, h = '<div class="apv4c">';
      if (multi) {
        h += '<div class="apv4c-mode">' + esc(S.approvalMode(t) === 'all' ? L('ทุกคนต้องอนุมัติ') : L('คนใดคนหนึ่งอนุมัติก็พอ')) + '</div><div class="apv4c-list">';
        ids.forEach(function (id) {
          var u = S.user(id), v = t.approvalVotes && t.approvalVotes[id];
          h += '<div class="apv4c-p">' + R.avatar(u, 'sm') + '<span class="grow">' + esc(u ? u.name : '?') + '</span>' + pill(v || 'pending') + '</div>';
        });
        h += '</div>';
      }
      if (S.can('write', t.id)) {
        h += '<button class="as-link" data-act="apv-people" data-id="' + esc(t.id) + '">' + I('users', 12) + ' ' +
          esc(multi ? L('แก้ผู้อนุมัติ') : L('ให้หลายคนอนุมัติ')) + '</button>';
      }
      var tr = t.approvalTrail || [];
      if (tr.length) {
        h += '<div class="apv4c-trail"><b>' + esc(L('ประวัติการอนุมัติ')) + '</b>';
        tr.slice().reverse().forEach(function (e) {
          var u = S.user(e.u);
          h += '<div class="apv4c-t">' + R.avatar(u, 'sm') + '<div class="grow"><span>' + esc(u ? u.name : '?') + '</span> ' + pill(e.d) +
            ' ' + R.whenTag(e.at, 'apv-when') + (e.note ? '<div class="apv4c-note">' + esc(e.note) + '</div>' : '') + '</div></div>';
        });
        h += '</div>';
      }
      return h + '</div>';
    },

    reminderRow: function (t) {
      if (!S.isActive()) return '';
      var mine = S.myReminders(t.id);
      var h = '<div class="fld"><label>' + L('เตือนฉัน') + '</label><div class="val"><div class="fld-inline rm4c">';
      mine.forEach(function (r) {
        h += '<span class="chip rm4c-chip">' + I('bell', 11) + ' ' + esc(R.fmtExact(r.at)) +
          ' <button class="rm4c-x" data-act="rm-del" data-id="' + esc(t.id) + '" data-rid="' + esc(r.id) + '" title="' + esc(L('ลบการเตือน')) + '">' + I('close', 10) + '</button></span>';
      });
      h += '<button class="btn btn-sm btn-ghost" data-act="rm-open" data-id="' + esc(t.id) + '">' + I('bell', 12) + ' ' + esc(L('ตั้งเตือน…')) + '</button>';
      return h + '</div></div></div>';
    }
  };

  /* ====================== Excel (SheetJS โหลดเมื่อกดใช้) ====================== */
  /* ตรวจรอบ 2 S6 — 0.18.5 (cdnjs/npm รุ่นสุดท้าย) มี CVE-2023-30533 (prototype pollution ตอนอ่านไฟล์) และ CVE-2024-22363 (ReDoS)
   * SheetJS เลิกส่งรุ่นใหม่ขึ้น npm/cdnjs แล้ว จึงโหลดรุ่นที่ยังดูแลอยู่จาก CDN ของผู้ผลิตเอง ล็อกเวอร์ชัน + SRI (CSP อนุญาต cdn.sheetjs.com) */
  var XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
  function loadXlsx(ok, fail) {
    if (global.XLSX) { ok(global.XLSX); return; }
    var s = document.createElement('script');
    s.src = XLSX_URL; s.async = true;
    s.integrity = 'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT'; s.crossOrigin = 'anonymous';
    s.onload = function () { global.XLSX ? ok(global.XLSX) : fail(); };
    s.onerror = function () { s.remove(); fail(); };
    document.head.appendChild(s);
  }
  /** อ่านไฟล์ .xlsx/.xls แผ่นแรก -> ข้อความ CSV ให้ตัวจับคู่คอลัมน์เดิมใช้ต่อ */
  global.Orbit4c.xlsxToCsv = function (file, ok, fail) {
    loadXlsx(function (X) {
      var fr = new FileReader();
      fr.onload = function () {
        try {
          var wb = X.read(fr.result, { type: 'array', cellDates: true });
          var ws = wb.Sheets[wb.SheetNames[0]];
          ok('﻿' + X.utils.sheet_to_csv(ws, { dateNF: 'yyyy-mm-dd', blankrows: false }));
        } catch (e) { fail(); }
      };
      fr.onerror = fail;
      fr.readAsArrayBuffer(file);
    }, fail);
  };

  /* ====================== ส่วนขยาย (ปุ่มกด) ====================== */
  global.OrbitExt = global.OrbitExt || [];
  global.OrbitExt.push(function (api) {
    API = api;
    var toast = api.toast;
    api.needs('write:task', ['apv-people', 'apv-people-save']);
    api.needs('self', ['rm-open', 'rm-pick', 'rm-custom', 'rm-custom-ok', 'rm-del']);
    api.needs('manage', ['bulk-invite', 'bulk-invite-go', 'bulk-invite-back', 'bulk-invite-confirm']);

    function reminderSet(tid, iso) {
      if (S.addReminder(tid, iso)) { api.closeModal(); api.renderAll(); toast(L('ตั้งเตือนแล้ว {t}', { t: R.fmtExact(iso) }), L('ย้อนกลับ'), 'undo'); }
      else toast(L('เลือกเวลาในอนาคต'));
    }

    function approverModal(t) {
      var cur = S.approverIds(t);
      var h = '<h2>' + esc(L('ผู้อนุมัติ')) + '</h2><p class="prj-note">' + esc(L('เลือกได้หลายคน ผู้อนุมัติแต่ละคนตัดสินแยกกัน และเห็นประวัติในแผงงาน')) + '</p><div class="apv4c-picks">';
      S.orgPeople().filter(function (u) { return u.active !== false && u.role !== 'guest'; }).forEach(function (u) {
        h += '<label class="apv4c-pick"><input type="checkbox" value="' + esc(u.id) + '"' + (cur.indexOf(u.id) >= 0 ? ' checked' : '') + '> ' +
          R.avatar(u, 'sm') + '<span>' + esc(u.name) + '</span></label>';
      });
      h += '</div><div class="field" style="margin-top:12px"><label>' + esc(L('เกณฑ์ตัดสิน')) + '</label><select id="apvMode" class="inp">' +
        '<option value="all"' + (S.approvalMode(t) === 'all' ? ' selected' : '') + '>' + esc(L('ทุกคนต้องอนุมัติ')) + '</option>' +
        '<option value="any"' + (S.approvalMode(t) === 'any' ? ' selected' : '') + '>' + esc(L('คนใดคนหนึ่งอนุมัติก็พอ')) + '</option></select></div>' +
        '<div class="modal-acts"><button class="btn" data-act="close-modal">' + esc(L('ยกเลิก')) + '</button>' +
        '<button class="btn btn-primary" data-act="apv-people-save" data-id="' + esc(t.id) + '">' + esc(L('บันทึก')) + '</button></div>';
      return h;
    }

    /* ---------- เพิ่มสมาชิกหลายคน ----------
     * จัดการองค์กร (ข้อ 5) — บรรทัดละคน "อีเมล, ชื่อ, ทีม, บทบาท, อีเมลหัวหน้า" (บทบาท/หัวหน้าไม่บังคับ บทบาทพิมพ์ไทยหรืออังกฤษได้)
     * เลือกบทบาทเริ่มต้นพร้อมคำอธิบาย แล้วดูตัวอย่างก่อนยืนยัน (จะสร้างทีมใหม่อะไรบ้าง บทบาทที่อ่านไม่ออก คนที่ข้าม) */
    var biDraft = null;           // { text, role, rows, badRole, newTeams } ไว้กด "แก้ไข" กลับมาแล้วข้อความไม่หาย
    function inviteModal() {
      var d = biDraft || { text: '', role: 'member' };
      var h = '<h2>' + esc(L('เพิ่มสมาชิกหลายคน')) + '</h2>' +
        '<div class="field"><label for="biText">' + esc(L('อีเมล (หนึ่งบรรทัดต่อหนึ่งคน)')) + '</label>' +
        /* UX ธ.ค. ข้อ 18 — ตัวอย่างในช่องแปลตามภาษาด้วย (เดิมภาษาอังกฤษยังเห็นตัวอย่างไทย) */
        '<textarea id="biText" class="inp" rows="6" placeholder="' + esc(L('somchai@example.com, สมชาย ใจดี, ฝ่ายขาย, สมาชิก, boss@example.com')) + '&#10;' +
          esc(L('somying@example.com, สมหญิง, ฝ่ายออกแบบ')) + '">' + esc(d.text) + '</textarea>' +
        '<div class="fld-hint">' + esc(L('รูปแบบ: อีเมล, ชื่อ, ทีม, บทบาท, อีเมลหัวหน้า — บทบาทและหัวหน้าไม่บังคับ บทบาทพิมพ์ไทยหรืออังกฤษได้ (เช่น สมาชิก / member)')) + '</div></div>' +
        /* UX ธ.ค. ข้อ 17 — ปุ่มเลือกไฟล์เป็นภาษาของแอป (เดิมปุ่มของเบราว์เซอร์ "Choose File") */
        '<div class="field"><span class="fld-lbl" id="biFileLbl">' + esc(L('หรืออัปโหลดไฟล์ CSV (คอลัมน์เดียวกัน)')) + '</span>' +
        '<div class="bi-file"><label class="btn btn-sm" for="biFile">' + I('upload', 13) + ' ' + esc(L('เลือกไฟล์')) + '</label>' +
        '<input id="biFile" class="sr-only" type="file" accept=".csv,text/csv" aria-labelledby="biFileLbl">' +
        '<span id="biFileName" class="bi-file-nm">' + esc(L('ยังไม่ได้เลือกไฟล์')) + '</span></div></div>' +
        '<div class="field"><label id="biRoleLbl">' + esc(L('บทบาทเริ่มต้น (ใช้กับบรรทัดที่ไม่ได้ระบุบทบาท)')) + '</label><div class="bi-roles" role="radiogroup" aria-labelledby="biRoleLbl">';
      S.ROLES.forEach(function (r) {
        h += '<label class="bi-role"><input type="radio" name="biRole" value="' + r.id + '"' + (r.id === d.role ? ' checked' : '') + '>' +
          '<span><b>' + esc(L(r.label)) + '</b><em>' + esc(L(r.desc)) + '</em></span></label>';
      });
      return h + '</div></div><div class="modal-note">' + esc(L('กรอกอีเมลให้ตรงกับบัญชีบริษัท ไม่งั้นตอนเจ้าตัวล็อกอินจะกลายเป็นคนละรายการ')) + '</div>' +
        '<div class="modal-acts"><button class="btn" data-act="close-modal">' + esc(L('ยกเลิก')) + '</button>' +
        '<button class="btn btn-primary" data-act="bulk-invite-go">' + esc(L('ตรวจก่อนเพิ่ม')) + '</button></div>';
    }
    function pickedRole() {
      var r = document.querySelector('input[name="biRole"]:checked');
      return r ? r.value : 'member';
    }
    /** หน้าตรวจก่อนเพิ่ม */
    /** แถวที่จะถูกข้าม: มีอยู่แล้ว/อีเมลผิด หรืออีเมลซ้ำกับบรรทัดก่อนหน้าในไฟล์เดียวกัน (ตรงกับที่ Store.bulkAddUsers ข้ามจริง) */
    function skipRows(rows) {
      var seen = {}, out = [];
      rows.forEach(function (r) {
        var k = String(r.email || '').trim().toLowerCase();
        if (S.emailProblem(r.email)) out.push(r);
        else if (seen[k]) out.push(r);
        else seen[k] = true;
      });
      return out;
    }
    /** เหตุผลที่ข้ามแถวนี้ (ตรงกับ skipRows) */
    function skipWhy(rows, r) {
      var p = S.emailProblem(r.email);
      if (p) return p.key && p.key.indexOf('มีอยู่แล้ว') >= 0 ? L('มีอยู่แล้ว') : L('อีเมลไม่ถูกต้อง');
      return L('ซ้ำในรายการ');
    }
    /** UX ธ.ค. ข้อ 17 — อีเมลหัวหน้าที่หาไม่เจอ หรือเป็นหัวหน้าไม่ได้ (ผู้ชม บุคคลภายนอก บัญชีที่ปิด) บอกตั้งแต่หน้าตรวจ */
    function mgrProblem(rows, skip, r) {
      var em = String(r.managerEmail || '').trim().toLowerCase();
      if (!em) return '';
      if (em === String(r.email || '').trim().toLowerCase()) return L('เป็นหัวหน้าตัวเองไม่ได้');
      var u = S.db.users.filter(function (y) { return String(y.email || '').trim().toLowerCase() === em; })[0];
      if (u) return S.canBeManager(u) ? '' : L('เป็นหัวหน้าไม่ได้');
      var inFile = rows.filter(function (x) { return skip.indexOf(x) < 0 && String(x.email || '').trim().toLowerCase() === em; })[0];
      if (inFile) return inFile.role === 'viewer' || inFile.role === 'guest' ? L('เป็นหัวหน้าไม่ได้') : '';
      return L('ไม่พบอีเมลนี้');
    }
    function previewModal(d) {
      var skip = skipRows(d.rows);
      var addN = d.rows.length - skip.length;
      var mgrBad = d.rows.filter(function (r) { return skip.indexOf(r) < 0 && mgrProblem(d.rows, skip, r); });
      var h = '<h2>' + esc(L('ตรวจก่อนเพิ่มสมาชิก')) + '</h2><ul class="bi-sum">' +
        '<li><b>' + esc(L('จะเพิ่ม {n} คน', { n: addN })) + '</b></li>' +
        (d.newTeams.length ? '<li>' + esc(L('จะสร้างทีมใหม่: {t}', { t: d.newTeams.join(', ') })) + '</li>' : '') +
        (d.badRole.length ? '<li class="warn">' + esc(L('อ่านบทบาทไม่ออก {n} บรรทัด ใช้บทบาทเริ่มต้นแทน', { n: d.badRole.length })) + ': <em>' +
          esc(d.badRole.slice(0, 5).map(function (x) { return L('บรรทัด {l} “{t}”', { l: x.line, t: x.text }); }).join(', ')) + '</em></li>' : '') +
        (skip.length ? '<li>' + esc(L('ข้าม (มีอยู่แล้ว ซ้ำในรายการ หรืออีเมลไม่ถูกต้อง) {n} รายการ', { n: skip.length })) + ': <em>' + esc(skip.slice(0, 6).map(function (r) { return r.email; }).join(', ')) + '</em></li>' : '') +
        (mgrBad.length ? '<li class="warn">' + esc(L('อีเมลหัวหน้าใช้ไม่ได้ {n} บรรทัด จะเพิ่มคนแต่ไม่ตั้งหัวหน้าให้', { n: mgrBad.length })) + '</li>' : '') +
        '</ul>';
      if (d.rows.length) {
        h += '<div class="bi-prev"><table><thead><tr><th>' + esc(L('อีเมล')) + '</th><th>' + esc(L('ชื่อ')) + '</th><th>' + esc(L('บทบาท')) + '</th><th>' +
          esc(L('ทีม')) + '</th><th>' + esc(L('หัวหน้า')) + '</th></tr></thead><tbody>';
        d.rows.slice(0, 20).forEach(function (r) {
          var sk = skip.indexOf(r) >= 0, mp = sk ? '' : mgrProblem(d.rows, skip, r);
          h += '<tr' + (sk ? ' class="is-skip"' : '') + '><td><span class="bi-em">' + esc(r.email) + '</span>' +
            (sk ? ' <span class="bi-skip">' + esc(L('ข้าม')) + ' · ' + esc(skipWhy(d.rows, r)) + '</span>' : '') + '</td><td>' + esc(r.name || r.email.split('@')[0]) + '</td><td>' +
            esc(R.roleLabel(r.role)) + '</td><td>' + esc(r.team || '—') + '</td><td' + (mp ? ' class="bi-mgr-bad"' : '') + '>' + esc(r.managerEmail || '—') +
            (mp ? ' <span class="bi-warn">' + I('alert', 11) + ' ' + esc(mp) + '</span>' : '') + '</td></tr>';
        });
        h += '</tbody></table>' + (d.rows.length > 20 ? '<div class="ho-more">+' + (d.rows.length - 20) + ' ' + esc(L('อื่น ๆ')) + '</div>' : '') + '</div>';
      }
      return h + '<div class="modal-acts"><button class="btn" data-act="bulk-invite-back">' + esc(L('แก้ไข')) + '</button>' +
        '<button class="btn btn-primary" data-act="bulk-invite-confirm"' + (addN ? '' : ' disabled') + '>' + esc(L('เพิ่มสมาชิก {n} คน', { n: addN })) + '</button></div>';
    }
    function invitePreview(text, role, fileText) {
      var p = S.parseBulkMembers(text, role, false);
      if (fileText) {
        var q = S.parseBulkMembers(fileText, role, true);
        p.rows = p.rows.concat(q.rows);
        p.badRole = p.badRole.concat(q.badRole);
        q.newTeams.forEach(function (t) {
          if (!p.newTeams.some(function (x) { return x.toLowerCase() === t.toLowerCase(); })) p.newTeams.push(t);
        });
      }
      biDraft = { text: text, role: role, rows: p.rows, badRole: p.badRole, newTeams: p.newTeams };
      if (!p.rows.length) { toast(L('ยังไม่มีอีเมลให้เพิ่ม')); return; }
      api.openModal(previewModal(biDraft), true);        // UX ธ.ค. ข้อ 17 — หน้าต่างกว้าง เห็นคอลัมน์หัวหน้าโดยไม่ต้องเลื่อนแนวนอน
    }
    function inviteRun(rows, role) {
      if (!rows.length) { toast(L('ยังไม่มีอีเมลให้เพิ่ม')); return; }
      var res = S.bulkAddUsers(rows, role);
      biDraft = null;
      api.renderAll();
      var h = '<h2>' + esc(L('สรุปการเพิ่มสมาชิก')) + '</h2><ul class="bi-sum">' +
        '<li>' + esc(L('เพิ่มแล้ว {n} คน', { n: res.added.length })) + '</li>' +
        (res.teamsCreated.length ? '<li>' + esc(L('สร้างทีมใหม่ {n} ทีม', { n: res.teamsCreated.length })) + ': <em>' + esc(res.teamsCreated.slice(0, 8).join(', ')) + '</em></li>' : '') +
        (res.managers ? '<li>' + esc(L('ตั้งหัวหน้า {n} คน', { n: res.managers })) + '</li>' : '') +
        (res.managerMissing && res.managerMissing.length ? '<li>' + esc(L('ไม่พบอีเมลหัวหน้า {n} รายการ', { n: res.managerMissing.length })) + ': <em>' + esc(res.managerMissing.slice(0, 6).join(', ')) + '</em></li>' : '') +
        (res.managerSkipped && res.managerSkipped.length ? '<li class="warn">' + esc(L('ไม่ได้ตั้งหัวหน้า {n} รายการ — ผู้ชม บุคคลภายนอก หรือบัญชีที่ปิดเป็นหัวหน้าไม่ได้', { n: res.managerSkipped.length })) + ': <em>' + esc(res.managerSkipped.slice(0, 6).join(', ')) + '</em></li>' : '') +
        '<li>' + esc(L('ข้าม (มีอยู่แล้วหรือซ้ำ) {n} รายการ', { n: res.dup.length })) + (res.dup.length ? ': <em>' + esc(res.dup.slice(0, 8).join(', ')) + '</em>' : '') + '</li>' +
        '<li>' + esc(L('อีเมลไม่ถูกต้อง {n} รายการ', { n: res.bad.length })) + (res.bad.length ? ': <em>' + esc(res.bad.slice(0, 8).join(', ')) + '</em>' : '') + '</li></ul>' +
        '<div class="modal-acts"><button class="btn btn-primary" data-act="close-modal">' + esc(L('ปิด')) + '</button></div>';
      api.openModal(h);
    }

    /* ชื่อไฟล์ที่เลือก (ช่องเลือกไฟล์จริงซ่อนไว้ ปุ่มเป็นภาษาของแอป) */
    document.addEventListener('change', function (e) {
      if (!e.target || e.target.id !== 'biFile') return;
      var nm = document.getElementById('biFileName'), f = e.target.files && e.target.files[0];
      if (nm) nm.textContent = f ? f.name : L('ยังไม่ได้เลือกไฟล์');
    });

    api.act(function (act, el) {
      var id = el.dataset.id;
      switch (act) {
        case 'apv-people': { var t = S.task(id); if (t) api.openModal(approverModal(t)); return true; }
        case 'apv-people-save': {
          var ids = [].slice.call(document.querySelectorAll('.apv4c-pick input:checked')).map(function (x) { return x.value; });
          if (!ids.length) { toast(L('เลือกผู้อนุมัติอย่างน้อยหนึ่งคน')); return true; }
          if (S.setApprovers(id, ids, document.getElementById('apvMode').value)) {
            api.closeModal(); api.renderAll(); toast(L('บันทึกผู้อนุมัติแล้ว'), L('ย้อนกลับ'), 'undo');
          }
          return true;
        }
        case 'rm-open': {
          var choices = S.reminderChoices(id).map(function (c) { return { label: L(c.label), run: function () { reminderSet(id, c.at); } }; });
          choices.push({ label: L('กำหนดเอง…'), run: function () {
            var d = new Date(Date.now() + 3600000), p = function (n) { return (n < 10 ? '0' : '') + n; };
            var v = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':00';
            api.openModal('<h2>' + esc(L('เตือนฉันเมื่อ')) + '</h2><div class="field"><input id="rmAt" type="datetime-local" class="inp" value="' + v + '"></div>' +
              '<div class="modal-acts"><button class="btn" data-act="close-modal">' + esc(L('ยกเลิก')) + '</button>' +
              '<button class="btn btn-primary" data-act="rm-custom-ok" data-id="' + esc(id) + '">' + esc(L('ตั้งเตือน')) + '</button></div>');
          } });
          api.askChoice(L('เตือนฉันเกี่ยวกับงานนี้'), L('ระบบจะส่งการแจ้งเตือนให้คุณเมื่อถึงเวลา (ขณะเปิดแอปอยู่)'), choices);
          return true;
        }
        case 'rm-custom-ok': {
          var v2 = document.getElementById('rmAt').value;
          reminderSet(id, v2 ? new Date(v2).toISOString() : '');
          return true;
        }
        case 'rm-del':
          if (S.removeReminder(id, el.dataset.rid)) { api.renderAll(); toast(L('ลบการเตือนแล้ว'), L('ย้อนกลับ'), 'undo'); }
          return true;
        case 'export-xlsx': {
          api.closePops();
          var p = S.project(id);
          if (!p) return true;
          toast(L('กำลังเตรียมไฟล์ Excel…'));
          loadXlsx(function (X) {
            var ws = X.utils.aoa_to_sheet(S.parseCsv(S.projectCsv(id)));
            var wb = X.utils.book_new();
            X.utils.book_append_sheet(wb, ws, String(p.name || 'Tasks').replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31) || 'Tasks');
            X.writeFile(wb, api.safeFileName(p.name) + '.xlsx');
            toast(L('ส่งออกไฟล์ Excel แล้ว'));
          }, function () { toast(L('โหลดตัวอ่าน Excel ไม่สำเร็จ ลองใช้ CSV แทน หรือตรวจการเชื่อมต่ออินเทอร์เน็ต')); });
          return true;
        }
        case 'bulk-invite': biDraft = null; api.openModal(inviteModal()); return true;
        case 'bulk-invite-back': api.openModal(inviteModal()); return true;
        case 'bulk-invite-go': {
          var txt = document.getElementById('biText').value, f = document.getElementById('biFile').files[0], brole = pickedRole();
          if (!f) { invitePreview(txt, brole, ''); return true; }
          var fr = new FileReader();
          fr.onload = function () { invitePreview(txt, brole, String(fr.result || '')); };
          fr.onerror = function () { toast(L('อ่านไฟล์ไม่สำเร็จ')); };
          fr.readAsText(f, 'utf-8');
          return true;
        }
        case 'bulk-invite-confirm':
          if (biDraft) inviteRun(biDraft.rows, biDraft.role);
          return true;
      }
      return false;
    });
  });
})(window);
