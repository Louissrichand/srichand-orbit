/* Orbit — แผงปรับแต่งโปรเจกต์ (แบบ Asana)
 * ปุ่ม "ปรับแต่ง" บนหัวโปรเจกต์เปิดแผงด้านขวา รวมที่ตั้งค่าโครงสร้างไว้ที่เดียว:
 * ฟิลด์ · เซกชัน · กฎอัตโนมัติ · แบบฟอร์ม · เทมเพลตงาน · การแจ้งเตือนของโปรเจกต์
 * ทุกรายการเรียกหน้าต่าง/ตัวจัดการเดิม (data-act เดิม) ไม่ซ้ำตรรกะ — คนที่แก้โครงสร้างไม่ได้ (S.canStructureProject) เห็นแบบอ่านอย่างเดียว
 * บนจอแคบเป็นแผ่นเต็มจอ (ใช้คลาส .drawer เดิม) ไม่เพิ่ม SCHEMA
 */
(function (global) {
  'use strict';

  global.OrbitExt = global.OrbitExt || [];
  global.OrbitExt.push(function (api) {
    var S = api.S, L = api.L, I = api.I, esc = api.esc, state = api.state, toast = api.toast;
    var open = false, pid = null, drag = null, $panel = null, $back = null;

    function ensure() {
      if ($panel) return;
      $back = document.createElement('div');
      $back.className = 'drawer-backdrop cz-back'; $back.id = 'czBackdrop';
      $panel = document.createElement('aside');
      $panel.className = 'drawer opt-panel cz-panel'; $panel.id = 'czPanel';
      $panel.setAttribute('role', 'dialog'); $panel.setAttribute('aria-modal', 'false');
      $panel.setAttribute('aria-hidden', 'true');
      document.body.appendChild($back); document.body.appendChild($panel);
      $panel.addEventListener('dragstart', onDragStart);
      $panel.addEventListener('dragover', onDragOver);
      $panel.addEventListener('drop', onDrop);
      $panel.addEventListener('dragend', function () { drag = null; clearMarks(); });
    }

    function typeIcon(f) {
      var ft = S.FIELD_TYPES.filter(function (x) { return x.id === f.type; })[0];
      return I(ft && ft.icon ? ft.icon : 'text', 14);
    }
    function typeLabel(f) {
      var ft = S.FIELD_TYPES.filter(function (x) { return x.id === f.type; })[0];
      return ft ? L(ft.label) : f.type;
    }

    function eye(col, on, label) {
      return '<button class="cz-ico' + (on ? ' on' : '') + '" data-act="lcol-toggle" data-col="' + esc(col) + '" title="' +
        esc(on ? L('ซ่อนคอลัมน์นี้ในรายการ') : L('แสดงคอลัมน์นี้ในรายการ')) + '" aria-pressed="' + (on ? 'true' : 'false') +
        '" aria-label="' + esc(label) + '">' + I('eye', 14) + '</button>';
    }
    function mv(kind, id, d, dis) {
      return '<button class="cz-ico" data-act="cz-move" data-kind="' + kind + '" data-key="' + esc(id) + '" data-d="' + d + '"' +
        (dis ? ' disabled' : '') + ' title="' + esc(d < 0 ? L('เลื่อนขึ้น') : L('เลื่อนลง')) + '" aria-label="' +
        esc(d < 0 ? L('เลื่อนขึ้น') : L('เลื่อนลง')) + '">' + I(d < 0 ? 'arrowUp' : 'arrowDown', 13) + '</button>';
    }
    function link(act, icon, label, value, extra) {
      return '<button class="opt-row cz-link" data-act="' + act + '"' + (extra || '') + '>' + I(icon, 15) +
        '<span class="grow">' + esc(label) + '</span>' + (value ? '<span class="val">' + esc(value) + '</span>' : '') +
        I('chevronRight', 13) + '</button>';
    }
    function info(icon, label, value) {
      return '<div class="opt-row cz-info">' + I(icon, 15) + '<span class="grow">' + esc(label) + '</span>' +
        (value ? '<span class="val">' + esc(value) + '</span>' : '') + '</div>';
    }
    function sec(title, body, id) {
      return '<section class="cz-sec" aria-labelledby="cz-h-' + id + '"><h3 id="cz-h-' + id + '">' + esc(title) + '</h3>' + body + '</section>';
    }

    function fieldsHtml(p, can) {
      var h = '', v = api.viewFor(pid), cols = S.listColumns(pid, v);
      /* ความสำคัญ — ฟิลด์ระดับโปรเจกต์ */
      var usesPrio = S.projectUsesPriority(p);
      h += '<div class="cz-row cz-prio">' + I('flag', 14) + '<span class="grow"><b>' + esc(L('ใช้ฟิลด์ความสำคัญ')) + '</b><em>' +
        esc(L('โผล่ในแผงงาน คอลัมน์รายการ และตัวกรองของโปรเจกต์นี้')) + '</em></span>';
      if (can) h += '<button class="switch' + (usesPrio ? ' on' : '') + '" data-act="cz-prio" role="switch" aria-checked="' +
        (usesPrio ? 'true' : 'false') + '" aria-label="' + esc(L('ใช้ฟิลด์ความสำคัญ')) + '"><i></i></button>';
      else h += '<span class="val">' + esc(usesPrio ? L('เปิด') : L('ปิด', { _ctx: 'state' })) + '</span>';
      h += '</div>';
      /* ฟิลด์ที่สร้างเอง — ลากเรียง ซ่อน/แสดง แก้ */
      var fs = p.fields || [];
      if (!fs.length) h += '<p class="opt-note" style="margin:6px 0">' + esc(L('ยังไม่มีฟิลด์')) + '</p>';
      fs.forEach(function (f, i) {
        var col = cols.filter(function (c) { return c.id === 'field:' + f.id; })[0];
        h += '<div class="cz-row cz-item" data-kind="field" data-key="' + esc(f.id) + '"' + (can ? ' draggable="true"' : '') + '>' +
          (can ? '<span class="cz-grip" title="' + esc(L('ลากเพื่อเรียงลำดับ')) + '">' + I('grip', 14) + '</span>' : '') +
          '<span class="cz-ty" title="' + esc(typeLabel(f)) + '">' + typeIcon(f) + '</span>' +
          '<span class="grow"><b>' + esc(f.name) + '</b><em>' + esc(typeLabel(f)) + (f.lib ? ' · ' + esc(L('จากคลัง')) : '') + '</em></span>' +
          (can ? mv('field', f.id, -1, i === 0) + mv('field', f.id, 1, i === fs.length - 1) : '') +
          eye('field:' + f.id, col ? col.on : true, f.name) +
          (can ? '<button class="cz-ico" data-act="field-edit" data-project="' + esc(pid) + '" data-field="' + esc(f.id) +
            '" title="' + esc(L('แก้ไข')) + '" aria-label="' + esc(L('แก้ไข') + ' ' + f.name) + '">' + I('pencil', 13) + '</button>' : '') +
          '</div>';
      });
      /* คอลัมน์ในตัว — ซ่อน/แสดงอย่างเดียว (เป็นของมุมมองส่วนตัว) */
      var builtin = cols.filter(function (c) { return c.builtin; });
      if (builtin.length) {
        h += '<details class="cz-more"><summary>' + esc(L('คอลัมน์ในตัว ({n})', { n: builtin.length })) + '</summary>';
        builtin.forEach(function (c) {
          h += '<div class="cz-row"><span class="cz-ty">' + I('rows', 13) + '</span><span class="grow"><b>' + esc(L(c.label)) + '</b></span>' +
            eye(c.id, c.on, L(c.label)) + '</div>';
        });
        h += '</details>';
      }
      h += '<p class="opt-note" style="margin:6px 0 0">' + esc(can
        ? L('ลำดับฟิลด์เป็นของโปรเจกต์ (ทุกคนเห็นตรงกัน) ส่วนตา = แสดง/ซ่อนคอลัมน์ในมุมมองรายการของคุณเอง')
        : L('ตา = แสดง/ซ่อนคอลัมน์ในมุมมองรายการของคุณเอง การแก้ฟิลด์ทำได้เฉพาะเจ้าของ/ผู้ดูแลโปรเจกต์')) + '</p>';
      if (can) {
        var nReq = (p.requiredFields || []).length;
        h += '<div class="opt-acts"><button class="btn btn-sm btn-primary" data-act="pick-ftype" data-v="text">' + I('plus', 13) + ' ' + esc(L('เพิ่มฟิลด์')) + '</button>' +
          '<button class="btn btn-sm" data-act="field-lib-pick" data-project="' + esc(pid) + '">' + esc(L('+ จากคลังฟิลด์')) + '</button>' +
          '<button class="btn btn-sm btn-ghost" data-act="manage-fields" data-id="' + esc(pid) + '">' + esc(L('จัดการฟิลด์')) + '</button></div>';
        h += link('required-fields', 'check', L('ฟิลด์ที่ต้องกรอกก่อนทำเสร็จ…'), nReq ? L('{n} ฟิลด์', { n: nReq }) : L('ไม่มี'));
      } else {
        h += info('check', L('ฟิลด์ที่ต้องกรอกก่อนทำเสร็จ…').replace(/…$/, ''), (p.requiredFields || []).length ? L('{n} ฟิลด์', { n: p.requiredFields.length }) : L('ไม่มี'));
      }
      return h;
    }

    function sectionsHtml(p, can) {
      var h = '', ss = p.sections || [];
      ss.forEach(function (s, i) {
        h += '<div class="cz-row cz-item" data-kind="section" data-key="' + esc(s.id) + '"' + (can ? ' draggable="true"' : '') + '>' +
          (can ? '<span class="cz-grip" title="' + esc(L('ลากเพื่อเรียงลำดับ')) + '">' + I('grip', 14) + '</span>' : '') +
          '<span class="grow"><b>' + esc(s.name) + '</b></span>' +
          (can ? mv('section', s.id, -1, i === 0) + mv('section', s.id, 1, i === ss.length - 1) +
            '<button class="cz-ico" data-act="rename-section" data-section="' + esc(s.id) + '" title="' + esc(L('เปลี่ยนชื่อ')) +
            '" aria-label="' + esc(L('เปลี่ยนชื่อ') + ' ' + s.name) + '">' + I('pencil', 13) + '</button>' : '') + '</div>';
      });
      if (can) h += '<div class="opt-acts"><button class="btn btn-sm btn-primary" data-act="add-section">' + I('plus', 13) + ' ' + esc(L('เพิ่มเซกชัน')) + '</button>' +
        '<button class="btn btn-sm" data-act="s4b-bulk-sec">' + esc(L('เพิ่มหลายเซกชัน…')) + '</button></div>';
      return h;
    }

    function html() {
      var p = S.project(pid);
      if (!p) return '';
      var can = S.canStructureProject(pid);
      var h = '<div class="opt-head"><h2>' + esc(L('ปรับแต่งโปรเจกต์')) + '</h2><button class="opt-close" data-act="cz-close" title="' +
        esc(L('ปิด')) + '" aria-label="' + esc(L('ปิด')) + '">' + I('close', 16) + '</button></div><div class="opt-body">';
      if (!can) h += '<p class="cz-ro">' + I('lock', 13) + ' ' + esc(L('ดูได้อย่างเดียว — เฉพาะเจ้าของ/ผู้ดูแลโปรเจกต์ที่แก้โครงสร้างได้')) + '</p>';
      h += sec(L('ฟิลด์', { _ctx: 'plural' }), fieldsHtml(p, can), 'f');
      h += sec(L('เซกชัน', { _ctx: 'plural' }), sectionsHtml(p, can), 's');
      var rules = S.automations(pid), nOn = rules.filter(function (a) { return a.on; }).length;
      h += sec(L('กฎอัตโนมัติ'), can
        ? link('auto-open', 'bolt', rules.length ? L('จัดการกฎและเทมเพลต') : L('เลือกเทมเพลตกฎ'),
            L('เปิดอยู่ {n}/{t}', { n: nOn, t: rules.length }), ' data-id="' + esc(pid) + '"')
        : info('bolt', L('กฎที่เปิดอยู่'), L('เปิดอยู่ {n}/{t}', { n: nOn, t: rules.length })), 'a');
      var nForms = (p.forms || []).length;
      if (global.OrbitFlags.on('forms')) h += sec(L('แบบฟอร์ม'), link('forms-open', 'note', can ? L('จัดการแบบฟอร์ม') : L('ดูแบบฟอร์ม'),
        nForms ? L('{n} ฟอร์ม', { n: nForms }) : L('ไม่มี'), ' data-id="' + esc(pid) + '"'), 'm');
      if (can) h += sec(L('เทมเพลตงาน'), link('manage-templates', 'star', L('เทมเพลตงาน')), 't');
      var sd = +p.staleDays || 0;
      h += sec(L('การแจ้งเตือนของโปรเจกต์'),
        (can ? link('stale-days', 'bell', L('เตือนงานไม่มีความเคลื่อนไหว…'), sd ? L('{n} วัน', { n: sd }) : L('ปิดการเตือน'))
             : info('bell', L('เตือนงานไม่มีความเคลื่อนไหว'), sd ? L('{n} วัน', { n: sd }) : L('ปิดการเตือน'))) +
        (S.isActive() ? link('proj-notify-menu', 'bell', L('การแจ้งเตือนของโปรเจกต์นี้'), '', ' data-id="' + esc(pid) + '"') : ''), 'n');
      return h + '</div>';
    }

    function paint() {
      if (!open || !$panel) return;
      if (!S.project(pid) || state.route.type !== 'project' || state.route.id !== pid) { close(); return; }
      if (drag) return;
      var body = $panel.querySelector('.opt-body'), top = body ? body.scrollTop : 0;
      var det = $panel.querySelector('.cz-more'), detOpen = det && det.open;
      $panel.innerHTML = html();
      var nb = $panel.querySelector('.opt-body'); if (nb) nb.scrollTop = top;
      var nd = $panel.querySelector('.cz-more'); if (nd && detOpen) nd.open = true;
    }

    function openPanel(id) {
      ensure(); pid = id; open = true;
      $panel.innerHTML = html();
      $panel.classList.add('open'); $panel.setAttribute('aria-hidden', 'false'); $back.classList.add('open');
      var c = $panel.querySelector('.opt-close'); if (c) setTimeout(function () { try { c.focus({ preventScroll: true }); } catch (e) { /* ไม่มีโฟกัส */ } }, 60);
    }
    function close() {
      if (!$panel) return;
      open = false; drag = null;
      $panel.classList.remove('open'); $panel.setAttribute('aria-hidden', 'true'); $back.classList.remove('open');
      setTimeout(function () { if (!open) $panel.innerHTML = ''; }, 220);
    }

    /* ---------- ลากเรียง (ฟิลด์ / เซกชัน) ---------- */
    function rowOf(t) { return t && t.closest ? t.closest('.cz-item') : null; }
    function clearMarks() {
      Array.prototype.forEach.call($panel.querySelectorAll('.cz-drop-before,.cz-drop-after,.cz-dragging'), function (r) {
        r.classList.remove('cz-drop-before', 'cz-drop-after', 'cz-dragging');
      });
    }
    function onDragStart(e) {
      var r = rowOf(e.target);
      if (!r || !S.canStructureProject(pid)) return;
      drag = { kind: r.dataset.kind, key: r.dataset.key };
      r.classList.add('cz-dragging');
      try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', drag.key); } catch (er) { /* บางเบราว์เซอร์ไม่ให้ตั้งค่า */ }
    }
    function onDragOver(e) {
      var r = rowOf(e.target);
      if (!drag || !r || r.dataset.kind !== drag.kind) return;
      e.preventDefault();
      var box = r.getBoundingClientRect(), after = e.clientY > box.top + box.height / 2;
      Array.prototype.forEach.call($panel.querySelectorAll('.cz-drop-before,.cz-drop-after'), function (x) { x.classList.remove('cz-drop-before', 'cz-drop-after'); });
      r.classList.add(after ? 'cz-drop-after' : 'cz-drop-before');
    }
    function onDrop(e) {
      var r = rowOf(e.target);
      if (!drag || !r || r.dataset.kind !== drag.kind) return;
      e.preventDefault();
      var d = drag; drag = null;
      var box = r.getBoundingClientRect(), after = e.clientY > box.top + box.height / 2;
      var list = d.kind === 'field' ? S.project(pid).fields : S.project(pid).sections;
      var from = -1, to = -1;
      list.forEach(function (x, i) { if (x.id === d.key) from = i; if (x.id === r.dataset.key) to = i; });
      if (from < 0 || to < 0) { paint(); return; }
      var idx = to + (after ? 1 : 0); if (from < idx) idx--;
      doMove(d.kind, d.key, idx);
      paint();
    }
    function doMove(kind, key, idx) {
      var ok = kind === 'field' ? S.reorderField(pid, key, idx) : S.reorderSection(pid, key, idx);
      if (ok) toast(kind === 'field' ? L('ย้ายลำดับฟิลด์แล้ว') : L('ย้ายลำดับเซกชันแล้ว'), L('ย้อนกลับ'), 'undo');
    }

    /* ---------- คำสั่ง ---------- */
    api.act(function (act, el) {
      switch (act) {
        case 'cz-open': openPanel(el.dataset.id || state.route.id); return true;
        case 'cz-close': close(); return true;
        case 'cz-prio':
          if (!S.canStructureProject(pid)) { api.denyToast(); return true; }
          S.setProjectUsePriority(pid, !S.projectUsesPriority(pid));
          toast(S.projectUsesPriority(pid) ? L('เปิดฟิลด์ความสำคัญแล้ว') : L('ปิดฟิลด์ความสำคัญแล้ว'), L('ย้อนกลับ'), 'undo');
          return true;
        case 'cz-move': {
          if (!S.canStructureProject(pid)) { api.denyToast(); return true; }
          var p = S.project(pid), list = el.dataset.kind === 'field' ? p.fields : p.sections, at = -1;
          list.forEach(function (x, i) { if (x.id === el.dataset.key) at = i; });
          if (at >= 0) doMove(el.dataset.kind, el.dataset.key, at + parseInt(el.dataset.d, 10));
          return true;
        }
      }
      return false;
    });

    /* Esc ปิดแผง (ถ้ามีหน้าต่าง/เมนูลอยเปิดทับอยู่ ปล่อยให้มันปิดก่อน) */
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !open) return;
      if (document.querySelector('#modalBackdrop.open, .pop, #drawer.open')) return;
      e.preventDefault(); close();
    }, true);
    /* วาดใหม่ทุกครั้งที่ข้อมูล/มุมมองเปลี่ยน */
    api.after(function () { paint(); });
    S.onChange(function () { setTimeout(paint, 0); });
  });
})(window);
