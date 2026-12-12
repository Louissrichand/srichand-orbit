/* Orbit — Gantt
 *
 * ตารางงานฝั่งซ้าย + แผนภูมิฝั่งขวา อยู่ใน scroller เดียวกัน
 * ฝั่งซ้าย sticky ไว้ ทำให้เลื่อนแนวนอนแล้วคอลัมน์ชื่อยังอยู่
 * แถวทั้งสองฝั่งสร้างจาก array เดียวกัน บรรทัดจึงตรงกันเสมอ
 */
(function (global) {
  'use strict';

  var S = global.Store, R = global.Render, L = global.I18N.t, I = global.Icons.icon;

  var G_ZOOMS = {
    day:     { w: 30,   top: 'month',   bottom: 'day' },
    week:    { w: 14,   top: 'month',   bottom: 'week' },
    month:   { w: 6,    top: 'quarter', bottom: 'month' },
    quarter: { w: 2.4,  top: 'year',    bottom: 'quarter' },
    half:    { w: 1.4,  top: 'year',    bottom: 'quarter' },
    year:    { w: 0.62, top: 'year',    bottom: 'half' }
  };
  /* ความสูงแถว + ตำแหน่งของที่วาดในแถว (นับจากขอบบนของแถว)
   *
   * ปกติแถวสูงเท่า Asana · โหมดแน่น (ตั้งค่า → การแสดงผล ของแต่ละคน) แถวเตี้ยลง เห็นงานได้มากขึ้นต่อจอ
   * แบบ compact mode ของ Gantt ใน Asana ทุกค่าตั้งให้แท่ง เพชร ป้ายชื่อ อยู่กลางแถว
   * row ต้องเท่ากับความสูงของ .g-lrow / .g-rrow / .g-sched ใน styles.css (body.compact สำหรับโหมดแน่น)
   * ไม่เท่ากัน แท่งจะเลื่อนห่างจากชื่องานทีละแถว */
  var G_GEO = {
    normal:  { row: 36, bar: 8, ms: 9, label: 9, roll: 14, base: 28 },
    compact: { row: 28, bar: 6, ms: 6, label: 5, roll: 10, base: 22 }
  };
  function geo() { return G_GEO[S.pref && S.pref('compact') ? 'compact' : 'normal']; }

  /* ความกว้างของช่องชื่องานอย่างเดียว ไม่รวมคอลัมน์อื่น
   *
   * เก็บแยกจากความกว้างรวม เพราะถ้าเก็บเป็นความกว้างรวม พอเปิดคอลัมน์เพิ่ม
   * ช่องชื่อจะถูกบีบจนอ่านไม่ออก ทั้งที่ผู้ใช้แค่อยากเห็นข้อมูลเพิ่ม ไม่ได้อยากเห็นชื่อสั้นลง
   * ใช้คีย์ gName ไม่ใช่ gLeft เดิม ค่าที่เคยลากไว้แบบเก่าจึงไม่ถูกตีความผิด
   */
  function gLeft(projectId) {
    var fallback = (global.innerWidth < 860) ? 180 : 272;   // ตาราง Gantt กว้างใกล้ Asana
    return projectId ? S.colWidth(projectId, 'gName', fallback) : fallback;
  }

  /* ---------- สีของแท่ง ----------
   *
   * คืนสีเดียวต่องาน ตามเกณฑ์ที่ผู้ใช้เลือกในตัวเลือกมุมมอง
   * ถ้าเกณฑ์ไหนไม่มีค่าให้ใช้ ให้ตกกลับไปที่สีของโปรเจกต์เสมอ
   * จะได้ไม่มีแท่งไหนกลายเป็นสีโปร่งใสจนมองไม่เห็น
   */
  /* ซ่อนการขออนุมัติอยู่ แต่มุมมองเคยบันทึก "สีตามสถานะอนุมัติ" ไว้ = ใช้สีปกติ */
  function liveColorBy(colorBy) { return colorBy === 'approval' && !S.approvalsOn() ? 'blue' : colorBy; }

  function barColor(t, p, colorBy) {
    colorBy = liveColorBy(colorBy);
    var base = colorBy === 'theme' ? p.color : 'var(--accent)';   // ค่าเริ่มต้น = น้ำเงินของธีม (แบบ Asana)
    if (colorBy === 'priority') {
      return t.priority === 'none' ? base : R.prio(t.priority).color;
    }
    if (colorBy === 'assignee') {
      var u = S.user(t.assigneeId);
      return u ? u.color : 'var(--fg-faint)';
    }
    if (colorBy === 'type') {
      if (t.type === 'milestone') return 'var(--accent)';
      if (S.isApproval(t)) return R.approvalState(t.approval).color;
      return base;
    }
    if (colorBy === 'approval') {
      return S.isApproval(t) ? R.approvalState(t.approval).color : base;
    }
    if (colorBy === 'progress') {
      /* เขียว = เสร็จ, แดง = เลยกำหนด, เหลือง = ถูกบล็อก, เทา = ยังไม่ถึงคิว */
      if (t.completed) return 'var(--ok)';
      if (t.dueOn && t.dueOn < S.today()) return 'var(--danger)';
      if (S.isBlocked(t.id)) return 'var(--warn)';
      return base;
    }
    return base;
  }

  /** คำอธิบายสีใต้แถบเครื่องมือ ไม่มีคำอธิบายก็เดาสีไม่ออกว่าหมายถึงอะไร */
  function colorLegend(p, colorBy) {
    colorBy = liveColorBy(colorBy);
    var base = colorBy === 'theme' ? p.color : 'var(--accent)';
    var items = [];
    if (colorBy === 'priority') {
      S.PRIORITIES.forEach(function (x) {
        items.push([x.id === 'none' ? base : x.color, L(x.label)]);
      });
    } else if (colorBy === 'type') {
      items.push([base, L('งานทั่วไป')]);
      items.push(['var(--accent)', L('หมุดหมาย')]);
      if (S.approvalsOn()) items.push([R.approvalState('pending').color, L('ขออนุมัติ')]);
    } else if (colorBy === 'approval') {
      S.APPROVAL_STATES.forEach(function (a) { items.push([a.color, L(a.label)]); });
    } else if (colorBy === 'progress') {
      items.push(['var(--ok)', L('ทำเสร็จแล้ว')]);
      items.push(['var(--danger)', L('เลยกำหนด')]);
      items.push(['var(--warn)', L('ถูกบล็อก')]);
      items.push([base, L('ตามแผน')]);
    } else {
      return '';
    }
    var h = '<div class="g-legend">';
    items.forEach(function (x) {
      h += '<span class="g-lg"><i style="background:' + esc(x[0]) + '"></i>' + esc(x[1]) + '</span>';
    });
    return h + '</div>';
  }

  function esc(s) { return R.esc(s); }

  function depTypeHint(id) {
    var d = S.DEP_TYPES.filter(function (x) { return x.id === id; })[0];
    return d ? L(d.label) + ' — ' + L(d.hint) : id;
  }

  /** ช่วงวันของงาน คืน [start, end] เสมอ */
  function span(t) {
    var a = t.startOn || t.dueOn;
    var b = t.dueOn || t.startOn;
    if (!a) return null;
    if (b < a) { var tmp = a; a = b; b = tmp; }
    return [a, b];
  }

  /** หัวตารางเวลา แบ่งช่วงตามหน่วยที่ขอ */
  function bandCells(from, days, w, unit, withYear) {
    var h = '', i = 0;
    while (i < days) {
      var ds = S.addDays(from, i);
      var d = new Date(ds + 'T00:00:00');
      var label, len;

      if (unit === 'day') {
        label = d.getDate();
        len = 1;
      } else if (unit === 'week') {
        len = 7 - d.getDay();
        label = d.getDate() + ' ' + R.MON()[d.getMonth()];
      } else if (unit === 'month') {
        len = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate() + 1;
        label = R.MON()[d.getMonth()] + (withYear ? ' ' + R.YR(d.getFullYear()) : '');
      } else if (unit === 'quarter') {
        var q = Math.floor(d.getMonth() / 3);
        var qEnd = new Date(d.getFullYear(), q * 3 + 3, 0);
        len = S.daysBetween(ds, S.iso(qEnd)) + 1;
        label = 'Q' + (q + 1) + ' ' + R.YR(d.getFullYear());
      } else if (unit === 'half') {
        var hf = d.getMonth() < 6 ? 0 : 1;
        var hEnd = new Date(d.getFullYear(), hf * 6 + 6, 0);
        len = S.daysBetween(ds, S.iso(hEnd)) + 1;
        label = 'H' + (hf + 1) + ' ' + R.YR(d.getFullYear());
      } else {
        var yEnd = new Date(d.getFullYear(), 12, 0);
        len = S.daysBetween(ds, S.iso(yEnd)) + 1;
        label = R.YR(d.getFullYear());
      }

      len = Math.min(len, days - i);
      var cw = len * w;
      h += '<div class="g-band-cell" style="width:' + cw + 'px">' +
        (cw > 26 ? esc(label) : '') + '</div>';
      i += len;
    }
    return h;
  }

  /* fitW = ความกว้างของพื้นที่แกนต์ตอนวาด (px) ไม่ส่งมา = ช่วงวันตามงานอย่างเดียวแบบเดิม (เช่นตอนพิมพ์) */
  function ganttView(projectId, view, collapsed, search, sel, fitW) {
    var p = S.project(projectId);
    view = S.fillView(view);
    var zoom = view.gZoom || 'month';
    var Z = G_ZOOMS[zoom] || G_ZOOMS.month;
    var W = Z.w;
    var cols = view.gCols;
    var colorBy = view.gColorBy || 'theme';
    var showBase = !!view.gShowBaseline && !!(p && p.baseline);
    var crit = view.critical ? S.criticalPath(projectId) : null;     // 3c — เส้นทางวิกฤต
    var GE = geo(), G_ROW = GE.row;                                   // โหมดแน่นอ่านใหม่ทุกครั้งที่วาด
    var groups = S.viewGroups(projectId, view);
    collapsed = collapsed || {};
    sel = sel || {};
    var canAddG = S.canCreateTask(projectId);
    var schedLen = (zoom === 'half' || zoom === 'year') ? 5 : 1;   // ความยาวงานใหม่/งานที่คลิกใส่วัน (แบบ Asana)

    var q = (search || '').trim().toLowerCase();
    function hit(t) { return !q || t.name.toLowerCase().indexOf(q) >= 0; }

    /* --- สร้างรายการแถวครั้งเดียว ใช้ร่วมกันทั้งสองฝั่ง --- */
    var rows = [];
    groups.forEach(function (g) {
      var bounds = null;
      g.items.forEach(function (x) {
        var s = span(x.task);
        if (!s) return;
        if (!bounds) bounds = [s[0], s[1]];
        else {
          if (s[0] < bounds[0]) bounds[0] = s[0];
          if (s[1] > bounds[1]) bounds[1] = s[1];
        }
      });
      rows.push({ kind: 'section', key: g.key, label: g.label,
                  count: g.items.length, bounds: bounds, isSection: g.isSection });
      if (collapsed[g.key]) return;
      g.items.forEach(function (x) {
        rows.push({ kind: 'task', task: x.task, sectionKey: g.key, depth: 0 });
        /* งานย่อยไม่ได้ผูกกับโปรเจกต์เอง จึงไม่เคยโผล่ใน viewGroups
         * ต้องดึงมาต่อท้ายงานแม่เองเมื่อผู้ใช้เลือกให้กาง */
        if (view.gSubtasks === 'expanded') {
          S.subtasks(x.task.id).forEach(function (sub) {
            if (!S.matchesFilter(sub, view)) return;
            rows.push({ kind: 'task', task: sub, sectionKey: g.key, depth: 1 });
          });
        }
      });
      /* Sprint 1B — แถว + เพิ่มงานเฉพาะคนที่สร้างงานในโปรเจกต์นี้ได้ */
      if (g.isSection && S.canCreateTask(projectId)) rows.push({ kind: 'add', sectionKey: g.key });
    });

    /* --- ช่วงเวลาที่ต้องวาด --- */
    var td = S.today();
    var min = td, max = td;
    S.tasksInProject(projectId).forEach(function (x) {
      var s = span(x.task);
      if (!s) return;
      if (s[0] < min) min = s[0];
      if (s[1] > max) max = s[1];
    });
    var pad = zoom === 'day' ? 5 : (zoom === 'week' ? 10 : 31);
    var from = S.addDays(min, -pad);
    var to = S.addDays(max, pad);
    /* ผังยาวถึงขอบขวาของจอเสมอ ทุกระดับซูม (แบบ Asana)
     * เดิมช่วงวันมาจากวันของงาน ± ระยะเผื่อตายตัวอย่างเดียว โปรเจกต์ที่มีงานไม่กี่ชิ้นผังจึงสั้นกว่าจอ
     * หัวตาราง เส้นตาราง แถว หยุดกลางจอ เหลือที่ว่างขาวทางขวา และยิ่งซูมออก (วันแคบลง) ยิ่งสั้น
     * ให้มีวันเลยวันนี้ไปอย่างน้อยเต็มหนึ่งจอ: เลื่อนไปวันนี้ (กลางจอ) แล้วเต็มพอดี และยังเลื่อนขวาต่อได้อีกครึ่งจอ */
    if (fitW > 0) {
      var fillTo = S.addDays(td, Math.ceil(fitW / W));
      if (fillTo > to) to = fillTo;
    }
    var days = S.daysBetween(from, to) + 1;
    var chartW = Math.round(days * W);

    function xAt(d) { return S.daysBetween(from, d) * W; }
    function xEnd(d) { return (S.daysBetween(from, d) + 1) * W; }

    /* คอลัมน์ฝั่งซ้ายเปิดปิดได้ จึงต้องประกอบ grid template ตามที่เปิดอยู่จริง
     * ถ้าใช้ template ตายตัวแล้วซ่อนคอลัมน์ ช่องว่างจะค้างอยู่เป็นรูโหว่ */
    /* ความกว้างที่ลากไว้ (หัวคอลัมน์) จำที่โปรเจกต์ใน colWidths เหมือนคอลัมน์ของหน้ารายการ คีย์ขึ้นต้นด้วย g */
    var colDefs = [
      { id: 'due',       key: 'gDue',       w: 118, label: L('กำหนดส่ง') },
      { id: 'duration',  key: 'gDuration',  w: 84,  label: L('ระยะเวลา') },
      { id: 'blockedBy', key: 'gBlockedBy', w: 210, label: L('รออะไรอยู่') },
      { id: 'blocking',  key: 'gBlocking',  w: 170, label: L('บล็อกงานอะไร') }
    ].filter(function (c) { return cols[c.id]; });
    colDefs.forEach(function (c) { if (projectId) c.w = S.colWidth(projectId, c.key, c.w); });
    var tpl = '22px 1fr' + colDefs.map(function (c) { return ' ' + c.w + 'px'; }).join('');
    var extraW = colDefs.reduce(function (a, c) { return a + c.w + 6; }, 0);
    var leftW = gLeft(projectId) + extraW;
    /* ที่จับลากตรงเส้นขอบขวาของหัวคอลัมน์ (กลไกเดียวกับหน้ารายการ — colDrag ใน main.js)
     * ช่องชื่องานใช้คีย์ gName ตัวเดียวกับเส้นแบ่งตารางกับผัง · คอลัมน์อื่นบอกลำดับใน grid ด้วย data-gcol */
    function hGrip(key, gcol) {
      return '<span class="col-resize" data-act="col-resize" data-col="' + key + '"' +
        (gcol < 0 ? ' data-extra="' + extraW + '"' : ' data-gcol="' + gcol + '"') +
        ' title="' + L('ลากเพื่อปรับความกว้าง') + '"></span>';
    }

    var h = '<div class="gantt-scroll" data-from="' + from + '" data-w="' + W +
      '"><div class="gantt-body" style="width:' + (leftW + chartW) + 'px">';

    /* ---------------- ฝั่งซ้าย ---------------- */
    /* UX ธ.ค. ข้อ 5 — --gnw = ความกว้างช่องชื่ออย่างเดียว: เปิดแผงงานลอยทับ ตารางเหลือคอลัมน์ชื่อ แผนภูมิยังมีที่ให้เห็น */
    h += '<div class="g-left" style="width:' + leftW + 'px;--gtpl:' + tpl + ';--gnw:' + gLeft(projectId) + 'px">' +
      '<span class="g-left-grip" data-act="col-resize" data-col="gName" data-extra="' + extraW +
      '" title="' + L('ลากเพื่อปรับความกว้าง') + '"></span>';
    h += '<div class="g-lhead"><span class="g-caret"></span>' +
      '<span class="g-c-name"><span class="g-hnm">' + L('ชื่องาน') + '</span>' + hGrip('gName', -1) + '</span>';
    colDefs.forEach(function (c, i) {
      h += '<span class="g-c-' + c.id + '"><span class="g-hnm">' + c.label + '</span>' + hGrip(c.key, i) + '</span>';
    });
    h += '</div>';

    function depChips(list, showType, tid) {
      var out = '';
      /* UX#7 — คอลัมน์ "รออะไรอยู่": รอหลายงาน = ชิปเดียว "รอ N งาน" (รายชื่อในป้ายลอย) รองานเดียว = "รอ: ชื่อ"
       * ชนิดความเชื่อมโยงเป็นคำไทย และโชว์เฉพาะที่ไม่ใช่ จบ → เริ่ม (ค่าปกติ) */
      var typeTh = function (ty) { var d = S.DEP_TYPES.filter(function (z) { return z.id === ty; })[0]; return d ? L(d.label) : ty; };
      if (tid && list.length > 1) {
        var allDone = list.every(function (x) { return (x.task || x).completed; });
        return '<span class="g-depchip' + (allDone ? ' done' : '') + '" data-act="open-task" data-id="' + esc(tid) + '" title="' +
          esc(list.map(function (x) { var b = x.task || x; return (b.completed ? '✓ ' : '• ') + b.name + (x.type && x.type !== 'FS' ? ' (' + typeTh(x.type) + ')' : ''); }).join('\n')) +
          '">' + esc(L('รอ {n} งาน', { n: list.length })) + '</span>';
      }
      list.forEach(function (x) {
        var b = x.task || x;
        if (!b) return;
        out += '<span class="g-depchip' + (b.completed ? ' done' : '') + '" data-act="' + (tid ? 'g-dep-pop' : 'open-task') +
          '" data-id="' + esc(tid || b.id) + '"' + (tid ? ' data-blocker="' + esc(b.id) + '"' : '') +
          ' title="' + esc(b.name + (x.type ? ' · ' + depTypeHint(x.type) : '')) + '">' +
          (b.completed ? '✓ ' : '') + (tid ? esc(L('รอ:')) + ' ' : '') + '<span class="g-depnm">' + esc(b.name) + '</span>' +
          (showType && x.type && x.type !== 'FS' ? '<span class="g-deptag"> · ' + esc(typeTh(x.type)) + '</span>' : '') +
          '</span>';
      });
      return out;   // UX#8 — ช่องว่างปล่อยว่าง ไม่ใส่ "—"
    }

    /* ธ.ค. 2026 — หัวเซกชันในแกนต์มี + กับ ⋯ เหมือนรายการ (ชี้แล้วโผล่ จอสัมผัสเห็นตลอด) */
    function secActs(r) {
      var lb = L(r.label), out = '';
      if (r.isSection && canAddG) {
        out += '<button class="g-sec-btn" data-act="g-sec-add" data-section="' + esc(r.key) + '" title="' +
          esc(L('เพิ่มงานในเซกชันนี้')) + '" aria-label="' + esc(L('เพิ่มงานใน {s}', { s: lb })) + '">' + I('plus', 14) + '</button>';
      }
      out += '<button class="g-sec-btn" data-act="sec-menu" data-gantt="1" data-key="' + esc(r.key || '_') + '"' +
        (r.isSection ? ' data-section="' + esc(r.key) + '"' : '') + ' title="' + esc(L('ตัวเลือกเพิ่มเติม')) +
        '" aria-label="' + esc(L('ตัวเลือกของ {s}', { s: lb })) + '">' + I('more', 14) + '</button>';
      return '<span class="g-sec-acts">' + out + '</span>';
    }

    rows.forEach(function (r, i) {
      if (r.kind === 'section') {
        h += '<div class="g-lrow g-sec" data-row="' + i + '">' +
          '<button class="g-caret' + (collapsed[r.key] ? ' closed' : '') +
          '" data-act="g-toggle-sec" data-key="' + esc(r.key) + '" title="' + L('ย่อ/ขยาย') + '">▾' + '</button>' +
          '<span class="g-c-name"><strong>' + esc(L(r.label)) + '</strong>' +
          '<span class="g-n">' + r.count + '</span>' + secActs(r) + '</span>';
        colDefs.forEach(function (c) { h += '<span class="g-c-' + c.id + '"></span>'; });
        h += '</div>';
        return;
      }
      if (r.kind === 'add') {
        h += '<div class="g-lrow g-addrow" data-row="' + i + '">' +
          '<span class="g-caret"></span>' +
          '<button class="g-addbtn" data-act="inline-add" data-section="' +
          esc(r.sectionKey) + '">+ ' + L('เพิ่มงาน') + '</button></div>';
        return;
      }

      var t = r.task;
      var s = span(t);
      var due = s ? (s[0] === s[1] ? R.fmtDate(s[1])
                                   : R.fmtDate(s[0]) + ' – ' + R.fmtDate(s[1])) : '—';
      var dur = S.taskDuration(t);
      var wdur = R.s4bWorkDays && (t.startOn || t.dueOn) ? R.s4bWorkDays(t.startOn, t.dueOn) : null;   // 4b วันทำการ

      h += '<div class="g-lrow g-task' + (t.completed ? ' done' : '') +
        (r.depth ? ' g-sub' : '') + (q && !hit(t) ? ' g-dim' : '') +
        (q && hit(t) ? ' g-hit' : '') + (sel[t.id] ? ' sel' : '') +
        '" data-row="' + i + '" data-act="open-task" data-id="' + esc(t.id) + '">' +
        '<span class="g-caret"></span>' +
        '<span class="g-c-name"' + (r.depth ? ' style="padding-left:16px"' : '') + '>' +
        R.checkbox(t) +
        '<span class="g-nm">' + esc(t.name) + '</span>' +
        /* เจ้าของคำขอ — กดรูปผู้รับผิดชอบ = เลือกคน (แบบ Asana) ไม่ใช่เปิดงาน */
        '<span class="asg-cell" data-act="edit-cell" data-cell="assignee" data-id="' + esc(t.id) + '" title="' + esc(L('ผู้รับผิดชอบ')) + '">' + R.avatar(S.user(t.assigneeId), 'sm') + '</span></span>';

      colDefs.forEach(function (c) {
        if (c.id === 'due') {
          /* Date+Grid — กดช่องวันที่เปิดปฏิทินเลือกช่วงวันทันที (ไม่มีสิทธิ์แก้ = กดแล้วเปิดงานเหมือนเดิม) · ว่างไม่แสดงอะไร */
          var dEdit = S.can && S.can('write', t.id);
          h += '<span class="g-c-due' + R.dueClass(t.dueOn, t.completed) + (s ? '' : ' dp-empty') + (dEdit ? ' dp-cell' : '') + '"' +
            (dEdit ? ' data-act="dp-open" data-id="' + esc(t.id) + '" data-f="due" data-hint="+ ' + esc(L('เพิ่มวันที่')) + '"' : '') + '>' + (s ? due : '') + '</span>';
        } else if (c.id === 'duration') {
          h += '<span class="g-c-duration">' +
            (dur ? '<span title="' + esc(L('{n} วันตามปฏิทิน', { n: dur })) + '">' + L('{n} วันทำการ', { n: wdur == null ? dur : wdur }) + '</span>' : '<span class="g-muted">—</span>') + '</span>';
        } else if (c.id === 'blockedBy') {
          h += '<span class="g-c-blockedBy g-c-dep">' + depChips(t.dependsOn.map(function (dp) {
            return { task: S.task(dp.id), type: dp.type, id: dp.id };
          }).filter(function (x) { return x.task; }).map(function (x) {
            return { id: x.task.id, name: x.task.name, completed: x.task.completed, type: x.type };
          }), true, t.id) + (S.can('write') ? '<button class="g-dep-add" data-act="add-dependency" data-id="' + esc(t.id) + '" title="' + esc(L('เพิ่มงานที่ต้องรอ')) + '">+</button>' : '') + '</span>';
        } else {
          h += '<span class="g-c-blocking g-c-dep">' + depChips(S.blocking(t.id)) + '</span>';
        }
      });
      h += '</div>';
    });
    h += '</div>';

    /* ---------------- ฝั่งขวา ---------------- */
    h += '<div class="g-right" style="width:' + chartW + 'px">';
    h += '<div class="g-rhead">' +
      '<div class="g-band g-band-top">' + bandCells(from, days, W, Z.top, true) + '</div>' +
      '<div class="g-band g-band-bot">' + bandCells(from, days, W, Z.bottom) + '</div>' +
      '</div>';

    h += '<div class="g-rows" style="height:' + (rows.length * G_ROW) + 'px">';

    /* แถบเดือนสลับสีอ่อน แทนการใช้เส้นแบ่งอย่างเดียว
     *
     * เส้นบาง ๆ บอกได้แค่ว่า "ตรงนี้ขึ้นเดือนใหม่" แต่ไม่ช่วยตอนกวาดตาหาว่า
     * แท่งที่อยู่กลางจอเป็นของเดือนไหน เพราะต้องไล่สายตากลับไปอ่านหัวตารางทุกครั้ง
     * พื้นสลับสีทำให้เดือนเป็นช่องที่มองเห็นได้ทั้งความสูงของผัง
     */
    var gi = 0, mi = 0;
    while (gi < days) {
      var gd = new Date(S.addDays(from, gi) + 'T00:00:00');
      var glen = new Date(gd.getFullYear(), gd.getMonth() + 1, 0).getDate() - gd.getDate() + 1;
      glen = Math.min(glen, days - gi);
      if (mi % 2 === 1) {
        h += '<div class="g-mband" style="left:' + (gi * W) + 'px;width:' +
          (glen * W) + 'px"></div>';
      }
      h += '<div class="g-vline" style="left:' + (gi * W) + 'px"></div>';
      gi += glen;
      mi++;
    }

    if (R.s4bGanttBg) h += R.s4bGanttBg(from, days, W, p);   // Sprint 4b — วันหยุด + วันเริ่มโปรเจกต์

    rows.forEach(function (r, i) {
      var top = i * G_ROW;
      h += '<div class="g-rrow" style="top:' + top + 'px" data-row="' + i + '"></div>';

      if (r.kind === 'section') {
        if (!r.bounds) return;
        var sx = xAt(r.bounds[0]), sw = xEnd(r.bounds[1]) - sx;
        h += '<div class="g-rollup" style="left:' + sx + 'px;width:' + sw +
          'px;top:' + (top + GE.roll) + 'px;background:' + esc(colorBy === 'theme' ? p.color : 'var(--accent)') + '" title="' +
          esc(L(r.label)) + '"></div>';
        return;
      }
      if (r.kind !== 'task') return;

      var t = r.task;
      var s = span(t);
      if (!s) {
        /* แบบ Asana — งานที่ยังไม่มีวัน: ชี้ในแถวเห็นกรอบประตามเมาส์ คลิกตรงไหนได้วันนั้น */
        if (S.can && S.can('write', t.id)) {
          h += '<div class="g-sched" data-act="g-sched" data-id="' + esc(t.id) + '" style="top:' + top + 'px;--gw:' +
            Math.max(Math.round(W * schedLen), 14) + 'px" title="' + esc(L('คลิกเพื่อใส่วันที่ให้ “{t}”', { t: t.name })) + '"></div>';
        }
        return;
      }
      var blocked = !t.completed && S.isBlocked(t.id);
      var color = S.cssColor(barColor(t, p, colorBy));      // ตรวจเทคนิค S3
      var dim = q && !hit(t) ? ' g-dim' : '';
      var wdur = R.s4bWorkDays ? R.s4bWorkDays(s[0], s[1]) : null;   // 4b

      /* แผนเดิมวาดไว้ใต้แท่งจริง เห็นทั้งสองเส้นพร้อมกันจึงรู้ว่าเลื่อนไปกี่วัน */
      if (showBase) {
        var bl = p.baseline.tasks[t.id];
        if (bl && (bl.startOn || bl.dueOn)) {
          var ba = bl.startOn || bl.dueOn, bb = bl.dueOn || bl.startOn;
          if (bb < ba) { var sw2 = ba; ba = bb; bb = sw2; }
          var kx = xAt(ba), kw = Math.max(xEnd(bb) - kx, 4);
          var slip = S.daysBetween(bb, s[1]);
          h += '<div class="g-base" style="left:' + kx + 'px;width:' + kw +
            'px;top:' + (top + GE.base) + 'px" title="' +
            esc(L('แผนเดิม') + ' ' + R.fmtDate(ba) + ' – ' + R.fmtDate(bb) +
                (slip ? ' · ' + (slip > 0 ? L('ช้ากว่าแผน {n} วัน', { n: slip })
                                          : L('เร็วกว่าแผน {n} วัน', { n: -slip })) : '')) +
            '"></div>';
        }
      }

      if (t.type === 'milestone') {
        h += '<div class="g-ms' + dim + (sel[t.id] ? ' sel' : '') + (crit && crit.ids[t.id] ? ' crit' : '') + '" data-act="open-task" data-id="' + esc(t.id) +
          '" data-tid="' + esc(t.id) + '" data-role="move" title="' + esc(t.name) +
          '" style="left:' + (xAt(s[1]) + W / 2 - 8) + 'px;top:' + (top + GE.ms) +
          'px;background:' + color + '"></div>';
      } else {
        var bx = xAt(s[0]), bw = Math.max(xEnd(s[1]) - bx, 6);
        /* ที่จับขอบ (ลากเปลี่ยนวันเริ่ม/วันครบกำหนด) และจุดสร้างลำดับ มีเฉพาะคนที่แก้งานนี้ได้
         * แท่งแคบกว่า 24px (งานสั้นตอนซูมออก) ที่จับย้ายไปอยู่นอกแท่ง ตัวแท่งทั้งแท่งจึงยังลากย้ายได้ */
        var canW = !!(S.can && S.can('write', t.id));
        h += '<div class="g-bar' + (t.completed ? ' done' : '') + (blocked ? ' blocked' : '') + dim + (sel[t.id] ? ' sel' : '') + (crit && crit.ids[t.id] ? ' crit' : '') +
          (canW ? (bw < 24 ? ' g-narrow' : '') : ' g-ro') +
          '" data-act="open-task" data-id="' + esc(t.id) + '" data-tid="' + esc(t.id) +
          '" data-role="move" title="' + esc(t.name + (wdur ? ' · ' + L('{n} วันทำการ', { n: wdur }) : '')) +
          '" style="left:' + bx + 'px;width:' + bw + 'px;top:' + (top + GE.bar) +
          'px;background:' + color + '">' +
          (canW ? '<span class="g-h l" data-role="start" data-tid="' + esc(t.id) + '" title="' + esc(L('ลากเพื่อเปลี่ยนวันเริ่ม')) + '"></span>' : '') +
          '<span class="g-bar-mid"></span>' +
          (canW ? '<span class="g-h r" data-role="end" data-tid="' + esc(t.id) + '" title="' + esc(L('ลากเพื่อเปลี่ยนวันครบกำหนด')) + '"></span>' +
          '<span class="g-dot l" data-role="link" data-tid="' + esc(t.id) +
          '" data-anchor="start" title="' + L('ลากไปงานอื่นเพื่อสร้างลำดับ') + '">' + '</span>' +
          '<span class="g-dot r" data-role="link" data-tid="' + esc(t.id) +
          '" data-anchor="end" title="' + L('ลากไปงานอื่นเพื่อสร้างลำดับ') + '">' + '</span>' : '') +
          '</div>';
        /* ชื่องานอยู่ข้างแท่งเสมอ ไม่ยัดลงในแท่ง
         * เดิมใส่ไว้ทั้งสองที่ พอแท่งแคบกว่าชื่อ ในแท่งจะเหลือแค่ตัวเดียวกับจุดไข่ปลา
         * แล้วชื่อเต็มก็ยังโผล่ข้างแท่งอยู่ดี กลายเป็นเศษตัวอักษรเกะกะเต็มผัง
         * ที่เดียวอ่านง่ายกว่า และแท่งกลายเป็นแถบสีล้วนที่กวาดตาดูช่วงเวลาได้เร็วขึ้น */
        h += '<div class="g-barlabel" style="left:' + (bx + bw + 7) + 'px;top:' +
          (top + GE.label) + 'px">' + esc(t.name) + '</div>';
      }
    });

    /* --- เส้นลำดับก่อนหลัง วาดตามชนิดความสัมพันธ์ --- */
    var rowOf = {};
    rows.forEach(function (r, i) { if (r.kind === 'task') rowOf[r.task.id] = i; });

    function anchorX(t, which) {
      var sp = span(t);
      if (!sp) return null;
      if (t.type === 'milestone') return xAt(sp[1]) + W / 2;
      return which === 'start' ? xAt(sp[0]) : xEnd(sp[1]);
    }

    function elbow(x1, y1, x2, y2, backwards) {
      var st = 12;
      if (!backwards && x2 >= x1 + st * 2) {
        return 'M' + x1 + ' ' + y1 + ' H' + (x2 - st) + ' V' + y2 + ' H' + x2;
      }
      var my = (y1 < y2) ? (y1 + G_ROW / 2 + 4) : (y1 - G_ROW / 2 - 4);
      return 'M' + x1 + ' ' + y1 + ' H' + (x1 + st) + ' V' + my +
             ' H' + (x2 - st) + ' V' + y2 + ' H' + x2;
    }

    var paths = '', hits = '';
    rows.forEach(function (r) {
      if (r.kind !== 'task') return;
      var t = r.task;
      if (rowOf[t.id] === undefined) return;
      var ys = rowOf[t.id] * G_ROW + G_ROW / 2;

      t.dependsOn.forEach(function (dp) {
        if (rowOf[dp.id] === undefined) return;
        var b = S.task(dp.id);
        if (!b) return;
        var type = dp.type || 'FS';
        var fromWhich = (type === 'SS' || type === 'SF') ? 'start' : 'end';
        var toWhich   = (type === 'FF' || type === 'SF') ? 'end' : 'start';
        var x1 = anchorX(b, fromWhich), x2 = anchorX(t, toWhich);
        if (x1 === null || x2 === null) return;
        var y1 = rowOf[b.id] * G_ROW + G_ROW / 2;
        var d = elbow(x1, y1, x2, ys, x2 < x1);
        var ce = crit && crit.edges[b.id + '>' + t.id];
        var sel = R.depSel && R.depSel.id === t.id && R.depSel.blocker === b.id;
        var bad = S.depConflict(t.id, b.id, type);
        paths += '<path d="' + d + '" class="g-dep-line t-' + type + (ce ? ' crit' : '') + (bad ? ' conflict' : '') + (sel ? ' sel' : '') +
          '" marker-end="url(#' + (bad ? 'gArrowX' : ce ? 'gArrowC' : 'gArrow') + ')"/>';
        hits += '<path d="' + d + '" class="g-dep-hit" data-act="g-dep-pop" data-id="' +
          esc(t.id) + '" data-blocker="' + esc(b.id) + '"><title>' +
          esc(b.name + ' → ' + t.name + ' (' + type + ')' + (bad ? ' — ' + L('วันที่ขัดกับงานที่ต้องรอ') : '')) + '</title></path>';
      });
    });

    h += '<svg class="g-dep" width="' + chartW + '" height="' + (rows.length * G_ROW) + '">' +
      '<defs><marker id="gArrow" markerWidth="8" markerHeight="8" refX="7" refY="4" ' +
      'orient="auto"><path d="M0 0.5 L8 4 L0 7.5 z" fill="var(--fg-soft)"/></marker>' +
      '<marker id="gArrowX" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0.5 L8 4 L0 7.5 z" fill="var(--danger)"/></marker>' +
      '<marker id="gArrowC" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0.5 L8 4 L0 7.5 z" fill="var(--crit)"/></marker></defs>' +
      paths + hits + '</svg>';

    var tx = xAt(td) + W / 2;
    h += '<div class="g-today" style="left:' + tx + 'px"></div>';
    h += '<svg class="g-rubber" width="' + chartW + '" height="' + (rows.length * G_ROW) +
      '"><path class="g-rubber-line" d=""/></svg>';

    h += '</div></div></div></div>';
    return h;
  }

  R.ganttView = ganttView;
  R.ganttLegend = colorLegend;
  R.G_ZOOMS = G_ZOOMS;
  R.ganttGeo = geo;
  R.G_LEFT = gLeft;
  R.depTypeHint = depTypeHint;
  R.taskSpan = span;

})(window);
