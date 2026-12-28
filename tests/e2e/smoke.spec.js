/* Smoke E2E: เปิดแอปโหมดสาธิต (?demo=1 ใช้ได้เฉพาะ localhost — เครื่องเดียว ไม่ต้องล็อกอิน)
 * แล้วเดินผ่านหน้าหลักทุกหน้า + เพิ่มงาน + เปิดแผงงาน + ติ๊กเสร็จ/ย้อนกลับ
 * ล้มเหลวเมื่อ: มี error ในคอนโซล, มี exception ที่ไม่ถูกดัก, หรือมีส่วนไหนขึ้นกล่อง "ส่วนนี้มีปัญหา" */
'use strict';

const { test, expect } = require('@playwright/test');

const ROUTES = [
  ['รายการ', '#/project/p_launch/list'],
  ['บอร์ด', '#/project/p_launch/board'],
  ['Gantt', '#/project/p_launch/gantt'],
  ['ปฏิทิน', '#/project/p_launch/calendar'],
  ['งานของฉัน', '#/mytasks'],
  ['กล่องแจ้งเตือน', '#/inbox'],
  ['พอร์ตโฟลิโอ', '#/portfolios'],
  ['จัดการองค์กร: สมาชิก', '#/admin/members'],
  ['จัดการองค์กร: ทีม', '#/admin/teams'],
  ['จัดการองค์กร: สิทธิ์และความปลอดภัย', '#/admin/security'],
  ['จัดการองค์กร: ข้อมูลและสำรอง', '#/admin/data'],
  ['จัดการองค์กร: บันทึกการทำงาน', '#/admin/audit']
];

/* ข้อผิดพลาดโหลดทรัพยากรภายนอก (CDN ของ MSAL, ฟอนต์) ไม่ใช่บั๊กของแอป */
const IGNORED = /Failed to load resource|net::ERR_|msal-browser|jsdelivr|^\[Orbit\]/i;   // [Orbit] = กล่องกันพังจดไว้เอง (เทสต์กล่องพังตั้งใจให้เกิด)

test.describe('smoke', () => {
  let problems;

  test.beforeEach(async ({ page }) => {
    problems = [];
    page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !IGNORED.test(m.text())) problems.push('console.error: ' + m.text());
    });
    await page.goto('/?demo=1#/project/p_launch/list');
    await expect(page.locator('#sidebar')).not.toBeEmpty();
    await expect(page.locator('#view .tr').first()).toBeVisible();
  });

  test.afterEach(async ({ page }) => {
    const logged = await page.evaluate(() => (window.OrbitGuard ? window.OrbitGuard.list() : []));
    expect(logged, 'บันทึกข้อผิดพลาดของแอปต้องว่าง').toEqual([]);
    expect(problems, 'ต้องไม่มี error ในคอนโซล').toEqual([]);
  });

  test('เปิดทุกมุมมอง/หน้าหลักได้โดยไม่มีส่วนไหนพัง', async ({ page }) => {
    for (const [name, hash] of ROUTES) {
      await page.evaluate((h) => { window.location.hash = h; }, hash);
      await page.waitForFunction((h) => window.location.hash.indexOf(h) === 0, hash);
      /* รอให้เนื้อหาหน้านั้นวาดเสร็จ: ในหน้าต้องมีข้อความและไม่มีการ์ดพัง */
      await page.waitForFunction(() => document.getElementById('view').innerText.trim().length > 10);
      await expect(page.locator('#view .err-card'), name).toHaveCount(0);
      await expect(page.locator('#sidebar .err-card'), name + ' (แถบข้าง)').toHaveCount(0);
    }
  });

  test('บอร์ดแบบ Asana: คอลัมน์สูงเต็ม การ์ดมีแถวล่าง ชี้แล้วมีดินสอ กดแล้วเปลี่ยนชื่อได้โดยไม่เปิดแผงงาน', async ({ page }) => {
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/board'; });
    const card = page.locator('.board .card').nth(1);
    await expect(card).toBeVisible();
    await expect(page.locator('.board .card .card-meta').first()).toBeVisible();
    /* คอลัมน์ยืดเต็มความสูงของบอร์ด (เลื่อนการ์ดในคอลัมน์ของตัวเอง) */
    const h = await page.evaluate(() => [document.querySelector('.board').clientHeight, document.querySelector('.board .col').getBoundingClientRect().height]);
    expect(h[1]).toBeGreaterThan(h[0] - 40);
    const id = await card.getAttribute('data-id');
    const pen = card.locator('.card-pen');
    await expect(pen).toHaveCSS('opacity', '0');
    await card.hover();
    await expect(pen).toHaveCSS('opacity', '1');
    await pen.click();
    const input = card.locator('.nm input');
    await expect(input).toBeFocused();
    await input.fill('เปลี่ยนชื่อจากดินสอ');
    await input.press('Enter');
    await expect.poll(() => page.evaluate((x) => window.Store.task(x).name, id)).toBe('เปลี่ยนชื่อจากดินสอ');
    await expect(page.locator('#drawer.open')).toHaveCount(0);
  });

  /* ธ.ค. 2026 — แบบ Asana: กดชื่อคอลัมน์แล้วแก้ชื่อตรงนั้น Enter = บันทึก Esc = ยกเลิก · เมนู ⋯ → เปลี่ยนชื่อ ก็แก้ตรงชื่อ */
  test('บอร์ด: กดชื่อคอลัมน์แล้วแก้ชื่อได้ทันที Enter บันทึก Esc ยกเลิก และเมนู ⋯ เปลี่ยนชื่อแก้ตรงหัวคอลัมน์', async ({ page }) => {
    const secName = (id) => page.evaluate((x) => window.Store.section('p_launch', x).name, id);
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/board'; });
    const nm = page.locator('#view .col-head [data-act="sec-rename-inline"][data-section="s_l2"]');
    await nm.click();
    const inp = page.locator('#view .col-head .cell-input');
    await expect(inp).toBeFocused();
    await expect(inp).toHaveValue('กำลังทำ');
    await inp.fill('กำลังทำสัปดาห์นี้');
    await inp.press('Enter');
    await expect.poll(() => secName('s_l2')).toBe('กำลังทำสัปดาห์นี้');
    await expect(nm).toHaveText('กำลังทำสัปดาห์นี้');

    await nm.click();
    await inp.fill('ไม่บันทึก');
    await inp.press('Escape');
    await expect(inp).toHaveCount(0);
    expect(await secName('s_l2')).toBe('กำลังทำสัปดาห์นี้');

    await page.locator('#view .col-head [data-act="sec-menu"][data-section="s_l3"]').click();
    await page.locator('[data-act="rename-section"][data-section="s_l3"]').click();
    await expect(inp).toBeFocused();
    await inp.fill('ตรวจงาน');
    await inp.press('Enter');
    await expect.poll(() => secName('s_l3')).toBe('ตรวจงาน');
  });

  test('บอร์ดใหญ่: คอลัมน์ละ 50 การ์ด เลื่อนลงแล้วโหลดเพิ่ม แก้งานแล้วตำแหน่งเลื่อนไม่เด้ง โฟกัสคีย์บอร์ดไม่หลุดจากคอลัมน์', async ({ page }) => {
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/board'; });
    const body = page.locator('.col-body[data-ckey="s_l4"]');
    await expect(body).toBeVisible();
    const cards = body.locator(':scope > .card[data-id]');
    const base = await cards.count();
    await page.evaluate(() => {
      const names = [];
      for (let i = 0; i < 300; i++) names.push('งานบอร์ดใหญ่ ' + i);
      window.Store.createTasks(names, 'p_launch', 's_l4');
    });
    /* วาด 50 ใบแรก + ปุ่ม "แสดงอีก" · หัวคอลัมน์ยังบอกจำนวนจริงทั้งหมด */
    await expect(cards).toHaveCount(50);
    await expect(body.locator(':scope > .col-more')).toHaveCount(1);
    await expect(page.locator('.board .col[data-section="s_l4"] .col-head .n')).toHaveText(String(base + 300));

    /* เลื่อนลงใกล้ท้ายคอลัมน์ = โหลดชุดถัดไปเอง */
    await body.evaluate((b) => { b.scrollTop = b.scrollHeight; });
    await expect(cards).toHaveCount(100);

    /* แก้งาน (วาดบอร์ดใหม่ทั้งก้อน) — คอลัมน์ไม่เด้งกลับบนสุด และไม่หดกลับเหลือ 50 */
    const y = await body.evaluate((b) => { b.scrollTop = 1500; return b.scrollTop; });
    await page.evaluate(() => {
      const c = document.querySelector('.col-body[data-ckey="s_l4"] > .card[data-id]');
      window.Store.updateTask(c.dataset.id, { name: 'แก้แล้วตำแหน่งไม่เด้ง' });
    });
    await expect(body.locator(':scope > .card[data-id]', { hasText: 'แก้แล้วตำแหน่งไม่เด้ง' })).toHaveCount(1);
    expect(await body.evaluate((b) => b.scrollTop)).toBe(y);
    await expect(cards).toHaveCount(100);

    /* Tab มาถึงปุ่ม = เลื่อนมาเห็นแล้วโหลดเอง — ปุ่มหายไป โฟกัสต้องย้ายไปการ์ดใบแรกที่เพิ่งโหลด ไม่หลุดไป body */
    const inColumn = () => page.evaluate(() => {
      const b = document.querySelector('.col-body[data-ckey="s_l4"]');
      return !!b && b.contains(document.activeElement);
    });
    await body.locator(':scope > .col-more').focus();
    await expect(cards).toHaveCount(150);
    await expect.poll(inColumn).toBe(true);

    /* ไม่มี IntersectionObserver (หรือกดเอง) — Enter ที่ปุ่มโหลดชุดถัดไป โฟกัสอยู่ที่ช่องติ๊กของการ์ดใบแรกที่เพิ่งโหลด และไม่ได้ติ๊กงานไหนเสร็จ */
    await page.evaluate(() => { window.IntersectionObserver = undefined; window.Orbit.render(); });
    await body.locator(':scope > .col-more').focus();
    await page.keyboard.press('Enter');
    await expect(cards).toHaveCount(200);
    await expect.poll(inColumn).toBe(true);
    const focused = await page.evaluate(() => {
      const a = document.activeElement, c = a.closest('.card');
      return { cls: a.className, pressed: a.getAttribute('aria-pressed'), idx: Array.prototype.indexOf.call(document.querySelectorAll('.col-body[data-ckey="s_l4"] > .card[data-id]'), c) };
    });
    expect(focused.cls).toContain('check');
    expect(focused.pressed).toBe('false');
    expect(focused.idx).toBe(150);
  });

  test('ที่อยู่ของแท็บที่โปรเจกต์ไม่มี -> ไปมุมมองเริ่มต้น แก้ที่อยู่ให้ตรง และแท็บนั้นถูกเลือกอยู่', async ({ page }) => {
    await page.evaluate(() => { window.location.hash = '#/project/p_ops/dashboard'; });
    await page.waitForFunction(() => window.location.hash.indexOf('#/project/p_ops/') === 0 && window.location.hash.indexOf('/dashboard') < 0);
    await expect(page.locator('.tb-tabs .tb-tab.active')).toHaveCount(1);
    await expect(page.locator('#view .err-card')).toHaveCount(0);
  });

  test('ไทม์ไลน์รวมเข้าแกนต์: ลิงก์เก่า #/…/timeline เปิดแท็บแกนต์ และเมนูเพิ่มแท็บไม่มีไทม์ไลน์', async ({ page }) => {
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/timeline'; });
    await page.waitForFunction(() => window.location.hash.indexOf('#/project/p_launch/gantt') === 0);
    await expect(page.locator('.tb-tabs .tb-tab.active')).toContainText('แกนต์');
    await expect(page.locator('#view .err-card')).toHaveCount(0);
    await page.locator('[data-act="view-menu"]').click();
    await expect(page.locator('.pop [data-act="tab-add"][data-kind="timeline"]')).toHaveCount(0);
  });

  test('แกนต์โหมดแน่น: ทางลัดในตัวเลือกเปิดตั้งค่า → การแสดงผล · แถวซ้ายขวาเตี้ยลงเท่ากัน แท่งอยู่ในแถวของชื่องานทุกแถว', async ({ page }) => {
    /* งานมีวันที่ 20 งาน แถวเกิน 15 — แถวสองฝั่งสูงไม่เท่ากันแม้ 1px แท่งท้าย ๆ จะหลุดไปอยู่แถวอื่น */
    await page.evaluate(() => {
      const names = [];
      for (let i = 0; i < 20; i++) names.push('งานแน่น ' + i);
      const td = window.Store.today();
      window.Store.createTasks(names, 'p_launch', 's_l1').forEach((t, i) => {
        if (i % 5 !== 4) window.Store.updateTask(t.id, { startOn: window.Store.addDays(td, i), dueOn: window.Store.addDays(td, i + 2) });
      });
      window.location.hash = '#/project/p_launch/gantt';
    });
    await expect(page.locator('#view .g-bar').first()).toBeVisible();
    const rows = () => page.evaluate(() => {
      const L = [...document.querySelectorAll('#view .g-lrow')], R = [...document.querySelectorAll('#view .g-rrow')];
      const off = L.filter((l, i) => {
        const a = l.getBoundingClientRect(), b = R[i] && R[i].getBoundingClientRect();
        return !b || Math.abs(a.top - b.top) > 0.6 || Math.abs(a.height - b.height) > 0.6;
      }).length;
      const astray = [...document.querySelectorAll('#view .g-bar[data-tid], #view .g-ms[data-tid]')].filter((b) => {
        const l = document.querySelector('#view .g-lrow.g-task[data-id="' + b.dataset.tid + '"]');
        if (!l) return false;
        const lb = l.getBoundingClientRect(), bb = b.getBoundingClientRect(), m = bb.top + bb.height / 2;
        return m < lb.top || m > lb.bottom;
      }).length;
      return { n: L.length, same: L.length === R.length, off, astray, h: Math.round(R[0].getBoundingClientRect().height) };
    });
    const normal = await rows();
    expect(normal.n).toBeGreaterThan(20);
    expect(normal).toMatchObject({ same: true, off: 0, astray: 0, h: 36 });

    await page.locator('[data-act="g-options"]').click();
    const shortcut = page.locator('#optPanel [data-act="open-settings"][data-tab="display"]');
    await expect(shortcut.locator('.val')).toHaveText('ปิด');   // ตรงทั้งคำ — "เปิด" มี "ปิด" อยู่ข้างใน
    await shortcut.click();
    await page.locator('#modal [data-act="set-compact"]').click();
    await expect(page.locator('body')).toHaveClass(/\bcompact\b/);
    await expect(shortcut.locator('.val')).toHaveText('เปิด');
    expect(await rows()).toMatchObject({ n: normal.n, same: true, off: 0, astray: 0, h: 28 });
  });

  test('แกนต์: ลากเส้นแบ่งตรงหัวคอลัมน์ฝั่งซ้ายขยาย/หดทีละคอลัมน์ได้ จำไว้หลังวาดใหม่ มีความกว้างขั้นต่ำ · เส้นแบ่งตารางกับผังยังใช้ได้', async ({ page }) => {
    /* เจ้าของ (ธ.ค. 2026) ชี้เส้นแบ่งระหว่างหัวคอลัมน์ ชื่องาน | กำหนดส่ง | รออะไรอยู่: "ตรงนี้ควรลากขยาย หุบขนาด column ได้ ลากตรงหัว column"
     * เดิมลากได้แค่เส้นแบ่งตารางกับผัง (ขยายช่องชื่องานอย่างเดียว) */
    const pid = await page.evaluate(() => {
      const S = window.Store, td = S.today();
      const p = S.createProject({ name: 'คอลัมน์แกนต์ ' + Date.now() });
      const made = S.createTasks(['งานชื่อยาวมากสำหรับดูว่าชื่อถูกตัดด้วยจุดไข่ปลาเมื่อหดคอลัมน์ชื่องานจนแคบ', 'งานสอง'], p.id, p.sections[0].id);
      S.updateTask(made[0].id, { dueOn: td });
      S.updateTask(made[1].id, { startOn: S.addDays(td, 1), dueOn: S.addDays(td, 3) });
      window.location.hash = '#/project/' + p.id + '/gantt';
      return p.id;
    });
    await expect(page.locator('#view .g-lhead .g-c-blockedBy')).toBeVisible();

    const W = (sel) => page.evaluate((s) => Math.round(document.querySelector('#view ' + s).getBoundingClientRect().width), sel);
    const widths = async () => ({
      name: await W('.g-lhead .g-c-name'), due: await W('.g-lhead .g-c-due'),
      dep: await W('.g-lhead .g-c-blockedBy'), pane: await W('.g-left'),
      rowDue: await W('.g-lrow.g-task .g-c-due')
    });
    /* เส้นขอบขวาของหัวคอลัมน์ (กลางความสูงหัวตาราง) = ที่ที่เจ้าของลาก */
    const border = (sel) => page.evaluate((s) => {
      const r = document.querySelector('#view .g-lhead ' + s).getBoundingClientRect();
      return { x: Math.round(r.right), y: Math.round(r.top + r.height / 2) };
    }, sel);
    const cursorAt = (p) => page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).cursor, [p.x, p.y]);
    const dragFrom = async (p, dx) => {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await page.mouse.move(p.x + Math.round(dx / 2), p.y, { steps: 3 });
      await page.mouse.move(p.x + dx, p.y, { steps: 3 });
      await page.mouse.up();
    };
    const near = (a, b) => expect(Math.abs(a - b), a + ' ≈ ' + b).toBeLessThanOrEqual(2);

    const w0 = await widths();
    for (const s of ['.g-c-name', '.g-c-due', '.g-c-blockedBy']) {
      expect(await cursorAt(await border(s)), 'เคอร์เซอร์ที่เส้นขอบขวาของหัว ' + s).toBe('col-resize');
    }

    /* ขยาย "กำหนดส่ง" 60px: ตัวมันกว้างขึ้น แถวงานกว้างตาม ช่องอื่นเท่าเดิม ตารางทั้งแผงกว้างขึ้นเท่ากัน */
    await dragFrom(await border('.g-c-due'), 60);
    let w = await widths();
    near(w.due, w0.due + 60); near(w.rowDue, w0.rowDue + 60);
    near(w.name, w0.name); near(w.dep, w0.dep); near(w.pane, w0.pane + 60);

    /* หด "ชื่องาน" 80px · หด "รออะไรอยู่" (คอลัมน์สุดท้าย) 50px */
    await dragFrom(await border('.g-c-name'), -80);
    await dragFrom(await border('.g-c-blockedBy'), -50);
    w = await widths();
    near(w.name, w0.name - 80); near(w.due, w0.due + 60); near(w.dep, w0.dep - 50);
    near(w.pane, w0.pane + 60 - 80 - 50);
    const kept = w;

    /* จำไว้ที่โปรเจกต์ — ไปหน้ารายการแล้วกลับมา (วาดใหม่ทั้งหมด) ต้องได้ความกว้างเดิม */
    await page.evaluate((id) => { window.location.hash = '#/project/' + id + '/list'; }, pid);
    await expect(page.locator('#view .g-lhead')).toHaveCount(0);
    await page.evaluate((id) => { window.location.hash = '#/project/' + id + '/gantt'; }, pid);
    await expect(page.locator('#view .g-lhead .g-c-due')).toBeVisible();
    w = await widths();
    near(w.name, kept.name); near(w.due, kept.due); near(w.dep, kept.dep); near(w.pane, kept.pane);

    /* ขั้นต่ำ: หดจนสุดแล้วคอลัมน์ไม่หายไป · ชื่องานยาวถูกตัดด้วยจุดไข่ปลา */
    await dragFrom(await border('.g-c-due'), -400);
    await dragFrom(await border('.g-c-name'), -400);
    w = await widths();
    near(w.due, 60);
    expect(w.name).toBeGreaterThanOrEqual(100);
    expect(await page.evaluate((id) => {
      const c = window.Store.project(id).colWidths;
      return { gName: c.gName, gDue: c.gDue, gBlockedBy: c.gBlockedBy };
    }, pid), 'ความกว้างที่จำไว้ที่โปรเจกต์ (ขั้นต่ำ: ชื่องาน 120 · คอลัมน์อื่น 60)').toEqual({ gName: 120, gDue: 60, gBlockedBy: kept.dep });
    const nm = await page.locator('#view .g-lrow.g-task .g-nm').first().evaluate((el) => ({
      cut: el.scrollWidth > el.clientWidth, style: getComputedStyle(el).textOverflow
    }));
    expect(nm).toEqual({ cut: true, style: 'ellipsis' });

    /* เส้นแบ่งตารางกับผัง (ใต้หัวตาราง) ยังลากขยายตารางได้เหมือนเดิม — ช่องชื่องานรับส่วนที่เพิ่ม */
    const before = await widths();
    const row = await page.locator('#view .g-lrow.g-task').first().boundingBox();
    const edge = await page.evaluate(() => Math.round(document.querySelector('#view .g-left').getBoundingClientRect().right));
    await dragFrom({ x: edge - 1, y: Math.round(row.y + row.height / 2) }, 70);
    w = await widths();
    near(w.pane, before.pane + 70); near(w.name, before.name + 70); near(w.due, before.due);
  });

  test('แกนต์เต็มความกว้างทุกระดับซูม: โปรเจกต์งานน้อย หัวตาราง แถว และพื้นผัง ยาวถึงขอบขวา · ขยายจอแล้วยังเต็ม', async ({ page }) => {
    /* เจ้าของเจอ (ธ.ค. 2026): โปรเจกต์มีงาน 2 ชิ้นรอบวันนี้ ผังยาวแค่วันนี้ ± 1 เดือน จอกว้างเหลือที่ว่างขาวทางขวา ซูมออกยิ่งสั้น */
    await page.evaluate(() => {
      const S = window.Store, td = S.today();
      const p = S.createProject({ name: 'แกนต์เต็มจอ ' + Date.now() });
      const made = S.createTasks(['งานวันนี้', 'งานยังไม่มีวัน'], p.id, p.sections[0].id);
      S.updateTask(made[0].id, { dueOn: td });
      window.location.hash = '#/project/' + p.id + '/gantt';
    });
    await expect(page.locator('#view .g-bar').first()).toBeVisible();

    /* เลื่อนไปขวาสุด แล้ววัดว่าขอบขวาของผัง หัวตารางสองแถว และแถวงาน ห่างจากขอบขวาของพื้นที่ที่มองเห็นกี่ px (ต้องเป็น 0)
     * padding ขวา = ที่ใต้แผงงานลอย (มองไม่เห็น) จึงไม่นับ */
    const gapAtRight = () => page.evaluate(() => {
      const sc = document.querySelector('#view .gantt-scroll');
      sc.scrollLeft = sc.scrollWidth;
      const edge = sc.getBoundingClientRect().left + sc.clientWidth - (parseFloat(getComputedStyle(sc).paddingRight) || 0);
      const parts = ['.g-right', '.g-band-top', '.g-band-bot', '.g-rrow'].map((s) => sc.querySelector(s).getBoundingClientRect().right);
      return Math.max(0, Math.round(edge - Math.min.apply(null, parts)));
    });
    const pickZoom = async (id) => {
      await page.locator('[data-act="g-zoom-menu"]').click();
      await page.locator('.pop [data-act="g-zoom-pick"][data-v="' + id + '"]').click();
      await page.waitForFunction((w) => document.querySelector('#view .gantt-scroll').dataset.w === String(w),
        await page.evaluate((z) => window.Render.G_ZOOMS[z].w, id));
    };

    const zooms = await page.evaluate(() => window.Store.GANTT_ZOOMS.map((z) => z.id));
    expect(zooms.length).toBe(6);
    for (const id of zooms) {
      await pickZoom(id);
      expect(await gapAtRight(), 'ซูม ' + id + ' ที่จอ 1440').toBe(0);
    }

    /* จอกว้างขึ้นหลังวาดแล้ว (ขยายหน้าต่าง) ผังต้องวาดใหม่ให้เต็มเอง — ซูมปีคือกรณีที่สั้นที่สุด */
    await page.setViewportSize({ width: 2200, height: 900 });
    await expect.poll(gapAtRight, { message: 'ซูมปีหลังขยายจอเป็น 2200' }).toBe(0);
    await pickZoom('month');
    expect(await gapAtRight(), 'ซูมเดือนที่จอ 2200').toBe(0);
    await page.setViewportSize({ width: 1100, height: 900 });
    await pickZoom('quarter');
    expect(await gapAtRight(), 'ซูมไตรมาสที่จอ 1100').toBe(0);

    /* เปิดแผงงานลอยทับผัง: ตารางหดเหลือคอลัมน์ชื่อ ผังต้องยังยาวถึงขอบแผงงาน */
    await page.setViewportSize({ width: 1440, height: 900 });
    await pickZoom('year');
    await page.locator('#view .g-lrow.g-task .g-nm').first().click();
    await expect(page.locator('body')).toHaveClass(/\bdw-over\b/);
    expect(await gapAtRight(), 'ซูมปี เปิดแผงงานลอยอยู่').toBe(0);
  });

  test('แกนต์ซูมแล้วกลับไปที่วันนี้ (ไม่ค้างพิกัดเดิม) และแถวที่เลื่อนลงไว้ยังอยู่ที่เดิม', async ({ page }) => {
    /* ผังยาวเต็มจอแล้ว เลื่อนได้ทุกโปรเจกต์ — ถ้าซูมแล้วคืนตำแหน่ง px เดิม วันนี้จะหลุดจอ (px เดิมเป็นคนละวันกันแล้ว) */
    await page.evaluate(() => {
      const S = window.Store, td = S.today();
      const p = S.createProject({ name: 'แกนต์ซูม ' + Date.now() });
      const names = [];
      for (let i = 0; i < 40; i++) names.push('งานซูม ' + i);
      S.createTasks(names, p.id, p.sections[0].id).forEach((t, i) => S.updateTask(t.id, { dueOn: S.addDays(td, i % 5) }));
      window.location.hash = '#/project/' + p.id + '/gantt';
    });
    await expect(page.locator('#view .g-bar').first()).toBeVisible();
    const todayShown = () => page.evaluate(() => {
      const sc = document.querySelector('#view .gantt-scroll');
      const x = document.querySelector('#view .g-today').getBoundingClientRect().left;
      const lo = sc.querySelector('.g-left').getBoundingClientRect().right, hi = sc.getBoundingClientRect().left + sc.clientWidth;
      return x > lo && x < hi;
    });
    expect(await todayShown(), 'เปิดผังครั้งแรก').toBe(true);
    const farAway = () => page.evaluate(() => {
      const sc = document.querySelector('#view .gantt-scroll');
      sc.scrollLeft = sc.scrollWidth;
      sc.scrollTop = 300;
      return sc.scrollTop;
    });
    const top = () => page.evaluate(() => document.querySelector('#view .gantt-scroll').scrollTop);

    let y = await farAway();
    expect(y).toBeGreaterThan(0);
    await page.locator('[data-act="g-zoom-step"][data-d="1"]').click();               // − ซูมออก
    await page.waitForFunction(() => document.querySelector('#view .gantt-scroll').dataset.w !== '6');
    expect(await todayShown(), 'หลังกด −').toBe(true);
    expect(await top(), 'แถวที่เลื่อนลงไว้หลังกด −').toBe(y);

    y = await farAway();
    await page.locator('[data-act="g-zoom-menu"]').click();
    await page.locator('.pop [data-act="g-zoom-pick"][data-v="week"]').click();
    await page.waitForFunction(() => document.querySelector('#view .gantt-scroll').dataset.w === '14');
    expect(await todayShown(), 'หลังเลือกซูมสัปดาห์จากเมนู').toBe(true);
    expect(await top(), 'แถวที่เลื่อนลงไว้หลังเลือกซูมจากเมนู').toBe(y);

    /* แก้งาน (วาดใหม่) ไม่ใช่การซูม — ตำแหน่งที่เลื่อนไว้ต้องอยู่ที่เดิมทั้งสองแกน */
    const at = await page.evaluate(() => {
      const sc = document.querySelector('#view .gantt-scroll');
      sc.scrollLeft = 200;
      sc.scrollTop = 120;
      return { x: sc.scrollLeft, y: sc.scrollTop };
    });
    await page.evaluate(() => {
      const t = window.Store.tasksInProject(window.location.hash.split('/')[2])[0].task;
      window.Store.updateTask(t.id, { name: t.name + ' (แก้)' });
    });
    await expect(page.locator('#view .g-nm', { hasText: '(แก้)' })).toHaveCount(1);
    expect(await page.evaluate(() => {
      const sc = document.querySelector('#view .gantt-scroll');
      return { x: sc.scrollLeft, y: sc.scrollTop };
    })).toEqual(at);
  });

  test('แกนต์: ลากขอบซ้าย/ขวาของแท่งเปลี่ยนวันเริ่ม/วันครบกำหนดได้ทุกระดับซูม แม้แท่งงานวันเดียว · ลากกลางแท่งยังย้ายทั้งแท่ง · ย้อนกลับได้', async ({ page }) => {
    /* เจ้าของเจอ (ธ.ค. 2026): ชี้ขอบซ้ายของแท่งงานวันเดียวแล้วลากยืดไม่ได้
     * สาเหตุ: จุดสร้างลำดับก่อนหลัง (มองไม่เห็นแต่ยังรับเมาส์) ทับที่จับขอบ กดตรงขอบจึงกลายเป็นลากเส้นลำดับ
     * และแท่งแคบ 6px ที่จับสองข้างล้นจนกินทั้งแท่ง ลากย้ายหรือลากขอบขวาไม่ได้เลย */
    const ids = await page.evaluate(() => {
      const S = window.Store, td = S.today();
      const p = S.createProject({ name: 'ลากขอบแท่ง ' + Date.now() });
      const made = S.createTasks(['งานวันเดียว', 'งานสามวัน'], p.id, p.sections[0].id);
      S.updateTask(made[0].id, { startOn: S.addDays(td, 3), dueOn: S.addDays(td, 3) });
      S.updateTask(made[1].id, { startOn: S.addDays(td, 6), dueOn: S.addDays(td, 8) });
      window.location.hash = '#/project/' + p.id + '/gantt';
      return made.map((t) => t.id);
    });
    const one = ids[0], three = ids[1];
    const bar = (id) => page.locator('#view .g-bar[data-tid="' + id + '"]');
    await expect(bar(one)).toBeVisible();

    const dates = (id) => page.evaluate((i) => { const t = window.Store.task(i); return [t.startOn, t.dueOn]; }, id);
    const plus = (d, n) => page.evaluate(([a, b]) => window.Store.addDays(a, b), [d, n]);
    const pickZoom = async (id) => {
      /* แอปไม่นับคลิกที่ตามมาภายใน 250ms หลังปล่อยการลาก (กันลากแล้วเปิดแผงงาน) — กดเมนูซ้ำจนกว่าจะเปิด */
      const pick = page.locator('.pop [data-act="g-zoom-pick"][data-v="' + id + '"]');
      await expect(async () => {
        if (!(await pick.isVisible())) await page.locator('[data-act="g-zoom-menu"]').click();
        await expect(pick).toBeVisible({ timeout: 500 });
      }).toPass();
      await pick.click();
      await page.waitForFunction((w) => document.querySelector('#view .gantt-scroll').dataset.w === String(w),
        await page.evaluate((z) => window.Render.G_ZOOMS[z].w, id));
    };
    /* อะไรอยู่บนสุดที่จุดนั้น — เมาส์จริงกดโดนตัวนี้ */
    const hitAt = (x, y) => page.evaluate(([a, c]) => {
      const el = document.elementFromPoint(a, c);
      const k = el && el.closest('.g-h, .g-dot, .g-bar');
      if (!k) return 'none';
      return k.classList.contains('g-h') ? 'h:' + k.dataset.role : k.classList.contains('g-dot') ? 'dot' : 'bar';
    }, [x, y]);
    /* จุดที่จะกด: ชี้แท่งก่อน (ที่จับขึ้นตอนชี้) แล้วเอากลางที่จับซ้าย/ขวา หรือกลางแท่ง */
    const spot = async (id, side) => {
      await page.mouse.move(5, 5);
      const b = await bar(id).boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      if (side === 'mid') return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2), b };
      const h = await bar(id).locator('.g-h.' + side).boundingBox();
      return { x: Math.round(h.x + h.width / 2), y: Math.round(h.y + h.height / 2), b };
    };
    const dragBy = async (p, dx) => {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await page.mouse.move(p.x + Math.round(dx / 2), p.y, { steps: 3 });
      await page.mouse.move(p.x + dx, p.y, { steps: 3 });
      await page.mouse.up();
    };
    const undo = async (id, want) => {
      await page.keyboard.press('Control+z');
      await expect.poll(() => dates(id)).toEqual(want);
    };

    const d0 = await dates(one);
    const zooms = await page.evaluate(() => window.Store.GANTT_ZOOMS.map((z) => z.id));
    for (const z of zooms) {
      await pickZoom(z);
      const w = await page.evaluate(() => parseFloat(document.querySelector('#view .gantt-scroll').dataset.w));
      /* ลากอย่างน้อย ~12px (ต่ำกว่า 4px แอปถือว่าคลิก) แล้วคิดวันที่ควรได้จากระยะจริง ปัดเป็นวันเต็มแบบเดียวกับแอป */
      const dx = Math.round(Math.max(2, Math.ceil(12 / w)) * w), n = Math.round(dx / w);
      const at = 'ซูม ' + z + ' (แท่งกว้าง ' + (await bar(one).boundingBox()).width + 'px)';

      const pl = await spot(one, 'l'), pr = await spot(one, 'r'), pm = await spot(one, 'mid');
      expect(await hitAt(pl.x, pl.y), at + ' กลางที่จับซ้าย').toBe('h:start');
      expect(await hitAt(pr.x, pr.y), at + ' กลางที่จับขวา').toBe('h:end');
      expect(await hitAt(pm.x, pm.y), at + ' กลางแท่ง').toBe('bar');
      expect(Math.abs(pl.x - pl.b.x), at + ' ที่จับซ้ายอยู่ชิดขอบซ้าย').toBeLessThanOrEqual(10);
      expect(Math.abs(pr.x - (pr.b.x + pr.b.width)), at + ' ที่จับขวาอยู่ชิดขอบขวา').toBeLessThanOrEqual(10);

      await dragBy(pr, dx);                                       // ขอบขวา → วันครบกำหนดเลื่อน วันเริ่มอยู่ที่เดิม
      await expect.poll(() => dates(one), { message: at + ' ลากขอบขวา' }).toEqual([d0[0], await plus(d0[1], n)]);
      await undo(one, d0);

      await dragBy(await spot(one, 'l'), -dx);                    // ขอบซ้าย → วันเริ่มเลื่อน วันครบกำหนดอยู่ที่เดิม
      await expect.poll(() => dates(one), { message: at + ' ลากขอบซ้าย' }).toEqual([await plus(d0[0], -n), d0[1]]);
      await undo(one, d0);

      await dragBy(await spot(one, 'mid'), dx);                   // กลางแท่ง → ย้ายทั้งแท่ง
      await expect.poll(() => dates(one), { message: at + ' ลากกลางแท่ง' }).toEqual([await plus(d0[0], n), await plus(d0[1], n)]);
      await undo(one, d0);

      await dragBy(await spot(one, 'l'), dx);                     // ขอบซ้ายเลยวันครบกำหนด → หยุดที่วันครบกำหนด
      expect(await dates(one), at + ' วันเริ่มเลยวันครบกำหนดไม่ได้').toEqual(d0);
    }

    /* งานหลายวัน ซูมวัน: หดขอบซ้ายเข้ามาหนึ่งวัน */
    await pickZoom('day');
    const t0 = await dates(three);
    await dragBy(await spot(three, 'l'), 30);
    await expect.poll(() => dates(three)).toEqual([await plus(t0[0], 1), t0[1]]);

    /* ชี้แท่งแล้วเห็นที่จับ (เคอร์เซอร์ลูกศรซ้ายขวา + ขีดจับ) ทั้งแท่งกว้างและแท่งแคบ */
    for (const z of ['day', 'year']) {
      await pickZoom(z);
      await spot(one, 'mid');
      const grip = bar(one).locator('.g-h.r');
      expect(await grip.evaluate((h) => getComputedStyle(h).cursor), 'ซูม ' + z).toBe('ew-resize');
      await expect.poll(() => grip.evaluate((h) => parseFloat(getComputedStyle(h, '::after').opacity)),
        { message: 'ซูม ' + z + ' ขีดจับต้องโผล่ตอนชี้แท่ง' }).toBeGreaterThan(0.5);
    }

    /* คนที่แก้งานนี้ไม่ได้: ไม่มีที่จับ ลากแล้ววันไม่เปลี่ยน */
    await page.evaluate((id) => {
      const S = window.Store, can = S.can;
      S.can = (c, t) => (t === id && c === 'write' ? false : can(c, t));
    }, one);
    await pickZoom('day');
    await expect(bar(one).locator('.g-h, .g-dot')).toHaveCount(0);
    const before = await dates(one);
    await dragBy(await spot(one, 'mid'), 60);
    expect(await dates(one)).toEqual(before);
  });

  test('แกนต์ซูมแล้วป้ายระดับซูมกับปุ่ม −/+ บนแถบเครื่องมือตรงกับผังทันที (ปุ่ม เมนู แผงตัวเลือก คีย์บอร์ด)', async ({ page }) => {
    /* บั๊ก (ธ.ค. 2026): กด −/+ หรือเลือกจากเมนูแล้ววาดแค่ผัง ป้ายบนแถบยังเป็นระดับเก่า ("วัน")
     * ปุ่ม + ที่ซูมวันกดไม่ได้ ค้างกดไม่ได้ต่อหลังกด − จนกว่าจะมีอย่างอื่นวาดแถบใหม่ */
    await page.evaluate(() => {
      const S = window.Store, td = S.today();
      const p = S.createProject({ name: 'แกนต์ป้ายซูม ' + Date.now() });
      S.updateTask(S.createTasks(['งานป้ายซูม'], p.id, p.sections[0].id)[0].id, { dueOn: td });
      window.location.hash = '#/project/' + p.id + '/gantt';
    });
    await expect(page.locator('#view .g-bar').first()).toBeVisible();
    const lbl = page.locator('#topbar .g-zoomctl [data-act="g-zoom-menu"]');
    const minus = page.locator('#topbar [data-act="g-zoom-step"][data-d="1"]');
    const plus = page.locator('#topbar [data-act="g-zoom-step"][data-d="-1"]');
    /* ระดับซูมจริงอ่านจาก data-w ของผังที่วาดอยู่ แล้วเทียบกับสิ่งที่แถบเครื่องมือแสดง */
    const bar = () => page.evaluate(() => {
      const w = +document.querySelector('#view .gantt-scroll').dataset.w;
      const zs = window.Store.GANTT_ZOOMS;
      const i = zs.findIndex((z) => window.Render.G_ZOOMS[z.id].w === w);
      const q = (s) => document.querySelector('#topbar ' + s);
      return {
        at: zs[i].id,
        want: { label: window.I18N.t(zs[i].label), minusOff: i === zs.length - 1, plusOff: i === 0 },
        got: {
          label: q('.g-zoomctl [data-act="g-zoom-menu"]').textContent.trim(),
          minusOff: q('[data-act="g-zoom-step"][data-d="1"]').disabled,
          plusOff: q('[data-act="g-zoom-step"][data-d="-1"]').disabled
        }
      };
    });
    const expectBarMatches = async (zoom, msg) => {
      await page.waitForFunction((w) => document.querySelector('#view .gantt-scroll').dataset.w === String(w),
        await page.evaluate((z) => window.Render.G_ZOOMS[z].w, zoom));
      const b = await bar();
      expect(b.at, msg).toBe(zoom);
      expect(b.got, msg).toEqual(b.want);
    };
    const pick = async (zoom) => {
      await lbl.click();
      await page.locator('.pop [data-act="g-zoom-pick"][data-v="' + zoom + '"]').click();
    };

    /* ซูมวัน = ละเอียดสุด ปุ่ม + กดไม่ได้ · กด − แล้วป้ายต้องเป็นสัปดาห์และ + กดได้ทันที */
    await pick('day');
    await expectBarMatches('day', 'เลือกวันจากเมนู');
    await expect(plus).toBeDisabled();
    await minus.click();
    await expectBarMatches('week', 'กด − จากซูมวัน');
    await expect(lbl).toHaveText('สัปดาห์');
    await expect(plus).toBeEnabled();
    await plus.click();
    await expectBarMatches('day', 'กด + กลับไปซูมวัน');

    /* เลือกจากเมนูไปปลายอีกด้าน (ปี) — ปุ่ม − กดไม่ได้ · เลือกกลับมาเดือน ทั้งสองปุ่มกดได้ */
    await pick('year');
    await expectBarMatches('year', 'เลือกปีจากเมนู');
    await expect(minus).toBeDisabled();
    await pick('month');
    await expectBarMatches('month', 'เลือกเดือนจากเมนู');

    /* ช่องเลือก "ระดับการซูม" ในแผงตัวเลือกก็ต้องอัปเดตแถบด้วย */
    await page.locator('[data-act="g-options"]').click();
    await page.locator('#optPanel select[data-act="g-zoom-set"]').selectOption('quarter');
    await expectBarMatches('quarter', 'เลือกไตรมาสจากแผงตัวเลือก');
    await expect(page.locator('#optPanel select[data-act="g-zoom-set"]')).toHaveValue('quarter');
    await page.keyboard.press('Escape');

    /* คีย์บอร์ด: แถบถูกวาดใหม่แล้วโฟกัสต้องอยู่ที่ปุ่มเดิม (ไม่หลุดไป body)
     * ปุ่มที่เพิ่งกดไม่ได้ (ถึงปลายสุด) ส่งโฟกัสไปที่ป้ายระดับซูมแทน */
    await pick('week');
    await expectBarMatches('week', 'เลือกสัปดาห์จากเมนู');
    await minus.focus();
    await page.keyboard.press('Enter');
    await expectBarMatches('month', 'กด − ด้วยคีย์บอร์ด');
    await expect(minus).toBeFocused();
    /* − กับ + ใช้ data-act เดียวกัน — โฟกัสต้องกลับมาที่ + ไม่ใช่ตัวแรกที่เจอ (−) ไม่งั้น Enter ถัดไปซูมกลับทาง */
    await plus.focus();
    await page.keyboard.press('Enter');
    await expectBarMatches('week', 'กด + ด้วยคีย์บอร์ด');
    await expect(plus).toBeFocused();
    await page.keyboard.press('Enter');
    await expectBarMatches('day', 'กด + อีกครั้งด้วยคีย์บอร์ดจนถึงซูมวัน');
    await expect(plus).toBeDisabled();
    await expect(lbl).toBeFocused();
  });

  test('สร้างโปรเจกต์: ปุ่ม + เปิดโปรเจกต์เปล่าเป็นค่าเริ่มต้น (ไม่บังคับเทมเพลต) Enter แล้วได้โปรเจกต์เปล่า · เทมเพลต/นำเข้าอยู่แถบบน', async ({ page }) => {
    const name = 'โปรเจกต์เปล่าทดสอบ ' + Date.now();
    const modal = page.locator('#modal');
    const modes = modal.locator('.np-modes');
    await page.locator('#sidebar [data-act="new-project"]').click();
    /* เปิดที่ฟอร์มโปรเจกต์เปล่า ไม่ใช่แกลเลอรี — ช่องชื่อได้โฟกัส ตัวเลือก "โปรเจกต์เปล่า" ถูกเลือกไว้และอยู่ก่อน */
    await expect(page.locator('#pName')).toBeFocused();
    await expect(modal.locator('.np-card')).toHaveCount(0);
    await expect(modes.locator('button').first()).toHaveAttribute('data-act', 'np-blank');
    await expect(modes.locator('[data-act="np-blank"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(modes.locator('[data-act="np-step"][data-v="gallery"]')).toHaveAttribute('aria-pressed', 'false');
    await expect(modes.locator('[data-act="np-import"]')).toBeVisible();          // ผู้ใช้สาธิตเป็นผู้ดูแลระบบ
    /* เทมเพลตอยู่ห่างคลิกเดียว และกลับมาโปรเจกต์เปล่าได้โดยชื่อที่พิมพ์ไว้ไม่หาย */
    await page.locator('#pName').fill(name);
    await modes.locator('[data-act="np-step"][data-v="gallery"]').click();
    await expect(modal.locator('.np-card').first()).toBeVisible();
    await expect(modes.locator('[data-act="np-step"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(modal).toHaveAccessibleName('แกลเลอรีเทมเพลต');                  // ชื่อหน้าต่างตามขั้นที่เปิดอยู่
    await modes.locator('[data-act="np-blank"]').click();
    await expect(page.locator('#pName')).toHaveValue(name);
    await expect(page.locator('#pName')).toBeFocused();
    await expect(modal).toHaveAccessibleName('โปรเจกต์ใหม่');
    /* Enter = ดำเนินการต่อ → โปรเจกต์เปล่า: ไม่มีงาน ไม่มีฟิลด์ เปิดโปรเจกต์ใหม่ให้เลย */
    const before = await page.evaluate(() => window.Store.db.projects.length);
    await page.locator('#pName').press('Enter');
    await expect(page.locator('#modalBackdrop.open')).toHaveCount(0);
    const made = await page.evaluate((n) => {
      const S = window.Store, p = S.db.projects.filter((x) => x.name === n)[0];
      return p && { count: S.db.projects.length, tasks: S.tasksInProject(p.id).length, fields: p.fields.length,
        sections: p.sections.length, opened: window.location.hash.indexOf('#/project/' + p.id) === 0 };
    }, name);
    expect(made).toEqual({ count: before + 1, tasks: 0, fields: 0, sections: 4, opened: true });
  });

  test('สร้างโปรเจกต์ที่จอ 375px: แถบเริ่มจากไม่ล้นจอ ปุ่มสูงพอแตะ', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => document.querySelector('[data-act="new-project"]').click());
    await expect(page.locator('#pName')).toBeFocused();
    const box = await page.evaluate(() => {
      const t = document.querySelector('#modal .np-top');
      const m = t.querySelector('.np-modes').getBoundingClientRect(), c = t.querySelector('[data-act="close-modal"]').getBoundingClientRect();
      const hs = Array.prototype.map.call(t.querySelectorAll('.np-modes button, [data-act="close-modal"]'), (b) => b.getBoundingClientRect().height);
      return { over: t.scrollWidth - t.clientWidth, gap: c.left - m.right, right: c.right, minH: Math.min.apply(null, hs) };
    });
    expect(box.over).toBeLessThanOrEqual(0);
    expect(box.gap).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(375);
    expect(box.minH).toBeGreaterThanOrEqual(44);
  });

  test('แกนต์: เลื่อนดูโปรเจกต์ยาว ชื่องานข้างแท่งไม่ลอยทับช่องชื่องานด้านซ้าย', async ({ page }) => {
    await page.evaluate(() => {
      const S = window.Store, d = (n) => { const t = new Date(S.today() + 'T00:00:00'); t.setDate(t.getDate() + n); return S.iso(t); };
      const tasks = Array.from({ length: 12 }, (_, i) => ({ k: 'k' + i, name: 'งานชื่อยาวเพื่อดูการทับกัน ' + i, start: d(-200 + i * 20), due: d(-190 + i * 20) }));
      const p = S.createPlannedProject({ name: 'แกนต์ยาว', sections: [{ name: 'ก', tasks }] });
      window.location.hash = '#/project/' + p.id + '/gantt';
    });
    await expect(page.locator('.g-barlabel', { hasText: 'การทับกัน 0' })).toHaveCount(1);
    const over = await page.evaluate(() => {
      let s = document.querySelector('.gantt-body');
      while (s && s.scrollWidth <= s.clientWidth + 20) s = s.parentElement;
      const labels = Array.prototype.slice.call(document.querySelectorAll('.g-barlabel'));
      labels.forEach((e) => { e.style.pointerEvents = 'auto'; });              // ให้ elementFromPoint เห็นชื่องาน
      let bad = 0, behind = 0;
      for (let x = 0; x <= s.scrollWidth - s.clientWidth; x += 60) {
        s.scrollLeft = x;
        const edge = document.querySelector('.g-left').getBoundingClientRect().right;
        labels.forEach((e) => {
          const r = e.getBoundingClientRect();
          if (r.left > edge - 10 || r.right < edge - 60) return;
          behind++;
          if (document.elementFromPoint(Math.max(r.left, edge - 40) + 4, r.top + r.height / 2) === e) bad++;
        });
      }
      return { bad, checked: behind > 0 };
    });
    expect(over).toEqual({ bad: 0, checked: true });
  });

  /* ---------- NPD Project Builder ---------- (รูปแบบงานแต่งขึ้น ไม่ใช่ขั้นตอนจริง) */
  const NPD_FMT = {
    launch: 'z.go', brands: ['แบรนด์ก'], types: [{ id: 'a', n: 'หลอด', d: 10 }, { id: 'b', n: 'กระปุก', d: 40 }],
    comps: [
      { id: 'x', n: 'สูตร', req: 1, gate: 'z.make', s: [
        { id: 'x.1', n: 'คิดสูตร', d: 5, p: 'AA', a: [] }, { id: 'x.2', n: 'ทดสอบสูตร', d: 3, p: 'BB', a: ['x.1'] }] },
      { id: 'p', n: 'แพ็กเกจ', req: 1, typed: 1, gate: 'z.make', s: [{ id: 'p.1', n: 'ผลิตแพ็กเกจ', d: 1, p: 'CC', a: [], pt: 1 }] },
      { id: 'o', n: 'กล่อง', gate: 'z.make', s: [{ id: 'o.1', n: 'ทำกล่อง', d: 30, p: 'CC', a: [] }] },
      { id: 'z', n: 'ผลิตและเปิดตัว', req: 1, gate: 'z.go', s: [
        { id: 'z.make', n: 'ผลิต', d: 4, p: 'DD', a: ['x.2'] }, { id: 'z.go', n: 'เปิดตัว', d: 1, p: 'DD', a: ['z.make'] }] }
    ]
  };
  const npdOpen = async (page) => {
    await page.locator('#sidebar [data-act="new-project"]').click();
    await page.locator('#modal [data-act="npd-open"]').click();
  };
  const npdSeed = async (page) => {
    await page.evaluate((f) => window.Store.saveNpdFormat(f), NPD_FMT);
    await npdOpen(page);
    await expect(page.locator('#npdForm')).toBeVisible();
  };

  test('NPD Project Builder: นำเข้ารูปแบบงานครั้งแรก กรอกข้อมูล เห็นวันทันที แล้วสร้างเป็นโปรเจกต์ ย้อนกลับได้', async ({ page }) => {
    await npdOpen(page);
    await expect(page.locator('#npdForm')).toHaveCount(0);                     // ยังไม่มีรูปแบบงานในข้อมูลทีม
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#npdImport').click()]);
    await chooser.setFiles({ name: 'f.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(NPD_FMT)) });
    await expect(page.locator('#npdForm')).toBeVisible();
    await expect(page.locator('#npdMake')).toBeDisabled();                     // ยังไม่ใส่ชื่อสินค้า
    await page.locator('#npd-prod').fill('ครีมทดสอบ');
    await page.locator('#npd-sku').fill('2SKU');
    await expect(page.locator('#npdName')).toHaveText(/^\d\d_ครีมทดสอบ_2SKU$/);
    await expect(page.locator('#npdCount')).toHaveText('5');
    /* ค่าเริ่มต้น = วันเปิดตัวเร็วที่สุดที่ทำทัน จึงไม่มีคำเตือน · เปลี่ยนประเภทให้นานขึ้น = เตือน กดเลื่อนแล้วหาย */
    await expect(page.locator('#npdFit')).toHaveCount(0);
    await page.locator('#npd-type').selectOption('b');
    await expect(page.locator('#npdPlan')).toContainText('แพ็กเกจ (กระปุก)');
    await page.locator('#npdFit').click();
    await expect(page.locator('#npdFit')).toHaveCount(0);
    /* พิมพ์จำนวนวันแล้วกดติ๊กงานอื่นต่อทันที ทั้งสองอย่างต้องติด (วาดใหม่ต้องไม่กลืนคลิก) */
    await page.locator('[id="npdD-x.1"]').fill('9');
    await page.locator('[id="npdK-x.2"]').click();
    await expect(page.locator('[id="npdD-x.1"]')).toHaveValue('9');
    await expect(page.locator('[id="npdK-x.2"]')).not.toBeChecked();
    await expect(page.locator('#npdCount')).toHaveText('4');
    /* Tab ไปช่องวันถัดไปแล้วพิมพ์ = แทนเลขเดิม ไม่ใช่ต่อท้าย */
    await page.locator('[id="npdD-x.1"]').fill('8');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.locator('[id="npdK-p.1"]')).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.type('41');
    await page.keyboard.press('Tab');
    await expect(page.locator('[id="npdD-p.1"]')).toHaveValue('41');
    await page.locator('#npdC-o').check();
    await expect(page.locator('#npdCount')).toHaveText('5');
    /* 41 วันยาวกว่าที่เลื่อนไว้ 1 วัน — บางวันของสัปดาห์จึงไม่ทัน (จันทร์ พฤหัส เสาร์ อาทิตย์) เลื่อนวันเปิดตัวตามก่อน */
    if (await page.locator('#npdFit').count()) await page.locator('#npdFit').click();
    await expect(page.locator('#npdFit')).toHaveCount(0);
    /* พิมพ์ชื่อแล้วกดสร้างเลย */
    await page.locator('#npd-oem').fill('OEM1');
    await page.locator('#npdMake').click();
    await expect(page.locator('#modalBackdrop.open')).toHaveCount(0);
    const made = await page.evaluate(() => {
      const S = window.Store, p = S.db.projects[S.db.projects.length - 1], t = S.tasksInProject(p.id).map((x) => x.task);
      const by = (n) => t.filter((x) => x.name === n)[0];
      return { name: p.name.slice(2), secs: p.sections.map((s) => s.name), n: t.length, ms: by('เปิดตัว').type,
        wait: by('ผลิต').dependsOn.map((d) => S.task(d.id).name).sort(), opened: window.location.hash.indexOf('#/project/' + p.id) === 0,
        late: t.filter((x) => (x.startOn || x.dueOn) < S.today()).length };
    });
    expect(made).toEqual({ name: '_ครีมทดสอบ_2SKU_OEM1', secs: ['สูตร', 'แพ็กเกจ (กระปุก)', 'กล่อง', 'ผลิตและเปิดตัว'], n: 5, ms: 'milestone',
      wait: ['คิดสูตร', 'ผลิตแพ็กเกจ', 'ทำกล่อง'].sort(), opened: true, late: 0 });
    await page.keyboard.press('Control+z');                                    // ปุ่มในข้อความแจ้งอาจถูกข้อความอื่นแทน
    expect(await page.evaluate(() => window.Store.db.projects.filter((p) => /ครีมทดสอบ/.test(p.name)).length)).toBe(0);
  });

  test('NPD Project Builder: เลือกวันเปิดตัวจากปฏิทินแล้วแผนเปลี่ยนตาม · ผู้รับผิดชอบตาม PIC · จอ 375px ไม่ล้น', async ({ page }) => {
    await npdSeed(page);
    const before = await page.locator('#npdStart').textContent();
    await page.locator('#npd-launchBtn').click();
    await page.locator('.dp-pop input').first().fill('15/3/2571');
    await page.keyboard.press('Enter');
    await expect(page.locator('#npd-launch')).toHaveValue('2028-03-15');
    await expect(page.locator('#npdStart')).not.toHaveText(before);
    await expect(page.locator('#npd-yy')).toHaveValue('28');
    await page.locator('#npdTab-people').click();
    const who = await page.evaluate(() => window.Store.orgPeople()[1].id);
    await page.locator('#npdW-0').selectOption(who);
    await page.locator('#npdWsave').click();
    await page.locator('#npdTab-build').click();
    await page.locator('#npd-assign').check();
    await page.locator('#npd-prod').fill('มอบหมาย');
    await page.setViewportSize({ width: 375, height: 812 });
    for (const tab of ['build', 'format', 'people']) {
      await page.locator('#npdTab-' + tab).click();
      const over = await page.evaluate(() => Array.prototype.filter.call(document.querySelectorAll('#modal *'),
        (e) => e.offsetParent && e.getBoundingClientRect().right > 376).map((e) => e.id || e.className));
      expect(over, tab).toEqual([]);
    }
    await page.locator('#npdTab-build').click();
    await page.locator('#npdMake').click();
    await expect(page.locator('#modalBackdrop.open')).toHaveCount(0);
    const got = await page.evaluate(() => {
      const S = window.Store, p = S.db.projects[S.db.projects.length - 1];
      return S.tasksInProject(p.id).filter((x) => x.task.assigneeId).map((x) => [x.task.name, x.task.assigneeId]);
    });
    expect(got).toEqual([['คิดสูตร', who]]);
  });

  test('NPD Project Builder: แก้รูปแบบงาน เพิ่มงาน เลือกงานที่ต้องรอ กันวงกลม บันทึกแล้วแผนใช้ค่าใหม่ · สมาชิกแก้ไม่ได้', async ({ page }) => {
    await npdSeed(page);
    await page.locator('#npdTab-format').click();
    await expect(page.locator('#npdSave')).toBeDisabled();
    await page.locator('.npd-fc[data-comp="x"] summary').click();
    await page.locator('[id="npdQ-x.1"]').fill('12');
    await page.locator('#npdA-x').click();                                      // กดเพิ่มงานทันทีหลังพิมพ์
    await expect(page.locator('[id="npdQ-x.1"]')).toHaveValue('12');
    await page.keyboard.type('งานเพิ่ม');
    await page.keyboard.press('Tab');
    await expect(page.locator('.npd-fc[data-comp="x"] .npd-e:not(.hd)')).toHaveCount(3);
    /* x.1 รอ x.2 ทั้งที่ x.2 รอ x.1 = วงกลม บันทึกไม่ได้ */
    await page.locator('[id="npdB-pre-x.1"]').click();
    await page.locator('[id="npdR-x.2"]').check();
    await page.locator('#npdSave').click();
    await expect(page.locator('#npdBar .bad')).toContainText('วงกลม');
    await page.locator('[id="npdR-x.2"]').uncheck();
    await page.locator('#npdPreOk').click();
    await page.locator('#npdSave').click();
    await expect(page.locator('#npdSave')).toBeDisabled();
    const saved = await page.evaluate(() => window.Store.npdFormat().comps[0].s.map((t) => [t.n, t.d]));
    expect(saved).toEqual([['คิดสูตร', 12], ['ทดสอบสูตร', 3], ['งานเพิ่ม', 7]]);
    /* ย้อนกลับขณะหน้าต่างเปิดอยู่ = เห็นค่าเดิมทันที · ทำซ้ำได้ */
    await page.keyboard.press('Control+z');
    await expect(page.locator('[id="npdQ-x.1"]')).toHaveValue('5');
    await page.locator('[id="npdQ-x.1"]').fill('12');
    await page.locator('#npdSave').click();
    await page.locator('#npdTab-build').click();
    await expect(page.locator('[id="npdD-x.1"]')).toHaveValue('12');
    await page.evaluate(() => { const S = window.Store; S.db.users.filter((u) => u.id === S.db.currentUserId)[0].role = 'member'; });
    await page.locator('#npdTab-format').click();
    await expect(page.locator('#npdSave')).toHaveCount(0);
    await expect(page.locator('[id="npdQ-x.1"]')).toBeDisabled();
  });

  test('เพิ่มงานในแถวเพิ่ม -> เปิดแผงงาน -> ติ๊กเสร็จ -> ย้อนกลับ', async ({ page }) => {
    const title = 'งานทดสอบ smoke ' + Date.now();
    await page.locator('#view .add-row[data-act="inline-add"]').first().click();
    const input = page.locator('.inline-add-input');
    await expect(input).toBeVisible();
    await input.fill(title);
    await input.press('Enter');

    const row = page.locator('#view .tr', { hasText: title });
    await expect(row).toHaveCount(1);
    const id = await row.getAttribute('data-id');

    await row.locator('.td-name').first().click();
    await expect(page.locator('#drawer.open')).toBeVisible();
    await expect(page.locator('#drawer .err-card')).toHaveCount(0);

    const completed = () => page.evaluate((tid) => window.Store.task(tid).completed, id);
    expect(await completed()).toBe(false);

    await page.locator('#drawer .dw-done-btn').click();
    await expect.poll(completed).toBe(true);

    await page.locator('#toast [data-act="undo"]').click();
    await expect.poll(completed).toBe(false);
  });

  /* ธ.ค. 2026 — ผู้ใช้ตั้ง "งานทำเสร็จ → ย้ายไปเซกชัน" แล้วงานไม่ย้ายไปคอลัมน์เสร็จ:
   * ตัวสร้างเคยใส่เซกชันแรก (รอเริ่ม) ให้เอง ตอนนี้เปิดจาก ⚡ ของคอลัมน์ไหน = คอลัมน์นั้น ไม่งั้นว่างและต้องเลือกก่อนเผยแพร่ */
  test('อัตโนมัติ: ⚡ คอลัมน์เสร็จแล้ว → เริ่มจากศูนย์ → งานทำเสร็จ → ย้ายไปเซกชัน = คอลัมน์นั้น และติ๊กเสร็จแล้วงานย้ายไปจริง', async ({ page }) => {
    const secSel = page.locator('.ab-side [data-act="ae-ap"][data-k="sec"]');
    const buildCompleteThenMove = async () => {
      await page.locator('[data-act="auto-tab"][data-v="gallery"]').first().click();   // ปุ่ม "+ เพิ่ม" (แท็บแกลเลอรีก็ data-v เดียวกัน)
      await page.locator('[data-act="auto-new"]').click();
      await page.locator('[data-act="ae-next"][data-v="start"]').click();
      await page.locator('[data-act="ae-sel"][data-k="trig-pick"]', { hasText: 'Orbit' }).click();
      await page.locator('[data-act="ae-pick-trig"][data-v="completed"]').click();
      await page.locator('[data-act="ae-next"][data-v="0"]').click();
      await page.locator('[data-act="ae-sel"][data-k="act-pick"]').click();
      await page.locator('[data-act="ae-pick-act"][data-v="section"]').click();
    };
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/board'; });
    await page.locator('#view [data-act="auto-sec"][data-section="s_l4"]').click();
    await expect(page.locator('.au-filter')).toContainText('เสร็จแล้ว');

    /* ไม่ได้เปิดจากคอลัมน์ (ดูทั้งหมด) = ว่าง ไม่ใช่ "รอเริ่ม" และเผยแพร่ไม่ได้จนกว่าจะเลือก */
    await page.locator('[data-act="auto-sec-clear"]').click();
    await buildCompleteThenMove();
    await expect(secSel).toHaveValue('');
    await page.locator('[data-act="ae-save"]').click();
    await expect(page.locator('#toast')).toContainText('เลือกเซกชันปลายทาง');
    await expect(page.locator('[data-act="ae-save"]')).toBeVisible();
    await page.locator('[data-act="auto-back"]').click();                     // ยกเลิก = กลับรายการ ไม่บันทึก
    await page.locator('[data-act="close-modal"]').first().click();

    /* เปิดจาก ⚡ ของคอลัมน์เสร็จแล้ว = ปลายทางเป็นคอลัมน์นั้น */
    await page.locator('#view [data-act="auto-sec"][data-section="s_l4"]').click();
    await buildCompleteThenMove();
    await expect(secSel).toHaveValue('s_l4');
    await page.locator('[data-act="ae-save"]').click();
    await expect.poll(() => page.evaluate(() => window.Store.automations('p_launch')
      .filter((a) => a.trigger.type === 'completed' && a.paths[0].acts[0].sec === 's_l4').length)).toBe(1);
    /* กฎใหม่ต้องขึ้นในรายการของคอลัมน์ทันที (เดิมกรองแค่ "ย้ายเข้า" เลยดูเหมือนไม่ได้บันทึก) */
    await expect(page.locator('.au-list')).toContainText('งานทำเสร็จ → ย้ายไป');
    await page.locator('[data-act="close-modal"]').first().click();

    /* งานในคอลัมน์รอเริ่ม ติ๊กเสร็จจากการ์ด → ย้ายไปคอลัมน์เสร็จแล้ว */
    const name = 'วางงบสื่อรายไตรมาส';
    const secOf = () => page.evaluate((n) => {
      const t = window.Store.db.tasks.find((x) => x.name === n);
      return window.Store.db.memberships.find((m) => m.taskId === t.id && m.projectId === 'p_launch').sectionId;
    }, name);
    expect(await secOf()).toBe('s_l1');
    await page.getByRole('button', { name: 'ทำเสร็จ: ' + name }).click();
    await expect.poll(secOf).toBe('s_l4');
  });

  /* ธ.ค. 2026 — หน้าอัตโนมัติแบบ Asana: ⚡ ของคอลัมน์ที่ยังไม่มีกฎเปิด "เพิ่มอัตโนมัติ" (หมวดซ้าย การ์ดขวา)
   * กดการ์ดแล้วตัวสร้างใช้คอลัมน์นั้น เผยแพร่แล้วกฎขึ้นเป็นแถวเดียวในรายการ · ยกเลิกกลับมาหมวดเดิม ไม่บันทึก */
  test('อัตโนมัติ: ⚡ คอลัมน์ที่ยังไม่มีกฎ → การ์ด “งานทำเสร็จ → ย้ายไปเซกชัน” ใช้คอลัมน์นั้น และขึ้นในรายการหลังเผยแพร่', async ({ page }) => {
    const rules = () => page.evaluate(() => window.Store.automations('p_launch')
      .filter((a) => a.trigger.type === 'completed' && a.paths[0].acts[0].sec === 's_l3').length);
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/board'; });
    await page.locator('#view [data-act="auto-sec"][data-section="s_l3"]').click();
    await expect(page.locator('.au-gal')).toBeVisible();
    await expect(page.locator('.modal .au-for')).toContainText('รอตรวจ');
    await expect(page.locator('.au-gal-nav button.on')).toHaveText('แนะนำ');

    /* ยกเลิกจากตัวสร้าง = กลับหน้าเพิ่มอัตโนมัติหมวดเดิม ไม่มีอะไรบันทึก */
    await page.locator('.au-gal-nav [data-v="route"]').click();
    await page.locator('.au-card[data-act="auto-tpl"]', { hasText: 'มอบหมายให้' }).click();
    await expect(page.locator('.ab-flow')).toContainText('ย้ายเข้า “รอตรวจ”');
    await page.locator('[data-act="auto-back"]').click();
    await expect(page.locator('.au-gal-nav button.on')).toHaveText('ย้ายและมอบหมายงาน');

    await page.locator('.au-gal-nav [data-v="rec"]').click();
    await page.locator('.au-card[data-act="auto-tpl"]', { hasText: 'งานทำเสร็จ → ย้ายไปเซกชัน' }).click();
    await expect(page.locator('.ab-flow')).toContainText('ย้ายไป “รอตรวจ”');
    expect(await rules()).toBe(0);
    await page.locator('[data-act="ae-save"]').click();
    await expect.poll(rules).toBe(1);
    await expect(page.locator('.au-items .au-item', { hasText: 'งานทำเสร็จ → ย้ายไป “รอตรวจ”' })).toContainText('เปิดใช้งาน');
  });

  /* ธ.ค. 2026 — เจ้าของระบบ: หน้ารายการอัตโนมัติให้มีเปิด/ปิด ลบ และแก้ไข ของแต่ละกฎ */
  test('อัตโนมัติ: แต่ละแถวในรายการมีสวิตช์เปิด/ปิด ปุ่มแก้ไข และปุ่มลบ (ยกเลิกลบแล้วกลับมาที่รายการ)', async ({ page }) => {
    const rule = () => page.evaluate(() => window.Store.automations('p_launch')
      .find((a) => a.trigger.type === 'completed' && a.paths[0].acts[0].sec === 's_l2') || null);
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/board'; });
    await page.locator('#view [data-act="auto-sec"][data-section="s_l2"]').click();
    await page.locator('.au-card[data-act="auto-tpl"]', { hasText: 'งานทำเสร็จ → ย้ายไปเซกชัน' }).click();
    await page.locator('[data-act="ae-save"]').click();
    const row = page.locator('.au-items .au-item', { hasText: 'งานทำเสร็จ → ย้ายไป “กำลังทำ”' });
    const sw = row.locator('[data-act="auto-toggle"]');

    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect(row).toHaveClass(/\boff\b/);
    await expect(sw).toBeFocused();
    expect((await rule()).on).toBe(false);
    await sw.click();
    await expect.poll(async () => (await rule()).on).toBe(true);

    await row.locator('.ab-ic[data-act="auto-edit"]').click();
    await expect(page.locator('.ab-flow')).toContainText('ย้ายไป “กำลังทำ”');
    await page.locator('[data-act="auto-back"]').click();

    await row.locator('[data-act="auto-del"]').click();
    await page.locator('.modal .modal-acts [data-act="close-modal"]').click();
    await expect(row).toBeVisible();
    expect(await rule()).not.toBeNull();
    await row.locator('[data-act="auto-del"]').click();
    await page.locator('.modal [data-act="ask-ok"]').click();
    await expect(row).toHaveCount(0);
    expect(await rule()).toBeNull();
  });

  test('งานของฉัน บอร์ด: + บนหัวคอลัมน์ขึ้นเมื่อชี้เมาส์ · พิมพ์งานบนสุดของคอลัมน์ได้ทันที เรียงตามที่พิมพ์ (แบบ Asana)', async ({ page }) => {
    await page.locator('#sidebar [data-act="go"][data-route="mytasks"]').first().click();
    await page.evaluate(() => window.Store.mtSetView({ mode: 'board' }));
    await expect(page.locator('.mt-board')).toBeVisible();
    const col = (id) => page.locator('.mt-board .col[data-section="' + id + '"]');
    const names = (id) => col(id).locator('.col-body .card[data-id]').evaluateAll((cs) =>
      cs.map((c) => c.innerText.split('\n').filter(Boolean)[0]));
    const acts = col('today').locator('.col-head .acts');
    await expect(acts).toHaveCSS('opacity', '0');
    await col('today').hover();
    await expect(acts).toHaveCSS('opacity', '1');

    await col('today').locator('[data-act="mt-col-add"]').click();
    const box = col('today').locator('.top-add input');
    await expect(box).toBeFocused();
    for (const n of ['งานบนหัว 1', 'งานบนหัว 2']) { await box.fill(n); await box.press('Enter'); }
    await expect.poll(() => names('today')).toEqual(['งานบนหัว 1', 'งานบนหัว 2']);
    await expect(col('today').locator('.top-add input')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(col('today').locator('.top-add')).toHaveCount(0);

    /* คอลัมน์ที่มีงานอยู่แล้ว — งานใหม่ขึ้นบนสุด */
    const before = await names('recent');
    await col('recent').hover();
    await col('recent').locator('[data-act="mt-col-add"]').click();
    await col('recent').locator('.top-add input').fill('งานบนสุดของเพิ่งได้รับ');
    await col('recent').locator('.top-add input').press('Enter');
    await expect.poll(() => names('recent')).toEqual(['งานบนสุดของเพิ่งได้รับ'].concat(before));
  });

  test('งานของฉัน บอร์ด: "+ เพิ่มงาน" เป็นการ์ดเทาต่อจากการ์ดใบสุดท้าย · คอลัมน์ว่างอยู่บนสุดและเห็นตลอด (แบบ Asana)', async ({ page }) => {
    await page.locator('#sidebar [data-act="go"][data-route="mytasks"]').first().click();
    await page.evaluate(() => window.Store.mtSetView({ mode: 'board' }));
    const col = (id) => page.locator('.mt-board .col[data-section="' + id + '"]');
    const add = (id) => col(id).locator('.col-body > .col-add[data-act="mt-add"]');
    await page.mouse.move(1, 1);

    /* คอลัมน์ว่าง: การ์ดเพิ่มงานอยู่บนสุดของช่องการ์ด เห็นโดยไม่ต้องชี้เมาส์ */
    await expect(add('next')).toHaveCSS('opacity', '1');
    const [bodyTop, addTop] = await Promise.all([
      col('next').locator('.col-body').evaluate((e) => e.getBoundingClientRect().top),
      add('next').evaluate((e) => e.getBoundingClientRect().top)]);
    expect(addTop - bodyTop).toBeLessThan(16);

    /* คอลัมน์ที่มีงาน: อยู่ต่อจากการ์ดใบสุดท้าย ขึ้นเมื่อชี้เมาส์ */
    await expect(add('recent')).toHaveCSS('opacity', '0');
    await col('recent').hover();
    await expect(add('recent')).toHaveCSS('opacity', '1');
    expect(await col('recent').locator('.col-body').evaluate((b) => b.lastElementChild.dataset.act)).toBe('mt-add');

    await add('next').click();
    const box = col('next').locator('.col-body > .mt-new-card input.inline-add-input');
    await expect(box).toBeFocused();
    await expect(add('next')).toBeVisible();          // การ์ดว่างขึ้นเหนือปุ่ม ปุ่มยังอยู่ (แบบ Asana)
    await box.fill('การ์ดเพิ่มงาน 1');
    await box.press('Enter');
    await expect(col('next').locator('.card[data-id]')).toHaveCount(1);
    await expect(col('next').locator('.col-body > .mt-new-card input.inline-add-input')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(col('next').locator('.mt-new-card')).toHaveCount(0);
    await expect(add('next')).toBeFocused();
  });

  test('งานของฉัน บอร์ด: การ์ดว่างใส่กำหนดส่งได้ก่อนกด Enter · ติ๊กเสร็จแล้วการ์ดยังอยู่จนกว่าจะออกจากหน้า (แบบ Asana)', async ({ page }) => {
    await page.locator('#sidebar [data-act="go"][data-route="mytasks"]').first().click();
    await page.evaluate(() => window.Store.mtSetView({ mode: 'board' }));
    const col = (id) => page.locator('.mt-board .col[data-section="' + id + '"]');
    await col('today').locator('.col-body > .col-add').click();
    const card = col('today').locator('.mt-new-card');
    await card.locator('input').fill('งานมีกำหนดส่ง');
    await card.locator('[data-act="mt-new-due"]').click();
    await expect(page.locator('.dp-pop')).toBeVisible();
    await expect(card).toHaveCount(1);                   // เปิดปฏิทินแล้วการ์ดไม่ปิด ข้อความยังอยู่
    await expect(card.locator('input')).toHaveValue('งานมีกำหนดส่ง');
    /* ตัวเลือกวันแบบเดียวกับช่อง "กำหนดส่ง" ในแผงงาน — มีทั้งวันเริ่มและกำหนดส่ง */
    await expect(page.locator('.dp-pop input[data-dpi="start"]')).toHaveCount(1);
    const [start, due] = await page.evaluate(() => [window.Store.addDays(window.Store.today(), 1), window.Store.addDays(window.Store.today(), 3)]);
    await page.locator('.dp-pop input[data-dpi="start"]').click();
    await page.locator('.dp-pop [data-dpd="' + start + '"]').first().click();
    await page.locator('.dp-pop [data-dpd="' + due + '"]').first().click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.dp-pop')).toHaveCount(0);
    await expect(card.locator('input')).toBeFocused();           // ปิดปฏิทินแล้วพิมพ์ต่อได้เลย
    await expect(card.locator('[data-act="mt-new-due"]')).toHaveClass(/\bon\b/);
    await expect(card.locator('.mt-new-due-t')).toContainText('–');
    /* หน้าวาดใหม่จากเรื่องอื่นระหว่างพิมพ์ (เช่นเช็กเตือนกำหนดส่ง) — การ์ด ข้อความ และวันที่ต้องอยู่ครบ */
    await page.evaluate(() => {
      const o = window.Store.mtTasks().find((x) => x.name !== 'งานมีกำหนดส่ง');
      window.Store.updateTask(o.id, { name: o.name + ' ' });
    });
    await expect(card).toHaveCount(1);
    await expect(card.locator('input')).toBeFocused();
    await expect(card.locator('input')).toHaveValue('งานมีกำหนดส่ง');
    await expect(card.locator('[data-act="mt-new-due"]')).toHaveClass(/\bon\b/);
    await card.locator('input').press('Enter');
    await expect.poll(() => page.evaluate(() => {
      const t = window.Store.mtTasks().find((x) => x.name === 'งานมีกำหนดส่ง');
      return t ? [t.startOn, t.dueOn, window.Store.mtSectionOf(t)] : null;
    })).toEqual([start, due, 'today']);
    await page.keyboard.press('Escape');

    /* ติ๊กเสร็จ — การ์ดยังอยู่ (วงติ๊กเขียว) ไม่หายทันทีตามตัวกรอง "งานที่ยังไม่เสร็จ" */
    const done = col('today').locator('.card[data-id]', { hasText: 'งานมีกำหนดส่ง' });
    await done.locator('[data-act="toggle"]').click();
    await expect(done).toHaveClass(/\bdone\b/);
    await expect(done.locator('.check.on')).toHaveCount(1);
    /* ออกจากหน้าแล้วกลับมา — ค่อยหายตามตัวกรอง */
    await page.locator('#sidebar [data-act="go"][data-route="home"]:visible').first().click();
    await page.locator('#sidebar [data-act="go"][data-route="mytasks"]:visible').first().click();
    await expect(col('today').locator('.card[data-id]', { hasText: 'งานมีกำหนดส่ง' })).toHaveCount(0);
  });

  test('สวิตช์ปิดฟีเจอร์: ปิดพอร์ตโฟลิโอใน flags แล้วขึ้น "ปิดใช้งานชั่วคราว" ส่วนอื่นใช้ได้', async ({ page }) => {
    await page.route('**/flags.json*', (route) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify({ portfolios: false }) }));
    await page.goto('/?demo=1&flags=off#/portfolios');
    await expect(page.locator('#view .err-card.off')).toContainText('ปิดใช้งานชั่วคราว');
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/board'; });
    await expect(page.locator('#view .err-card')).toHaveCount(0);
    await expect(page.locator('#view')).not.toBeEmpty();
  });

  test('งานของฉัน บอร์ด: หน้าพอดีจอ ไม่ต้องเลื่อนหน้าลงไปหาแถบเลื่อนแนวนอน · การ์ดเลื่อนในคอลัมน์ (แบบ Asana)', async ({ page }) => {
    await page.locator('#sidebar [data-act="go"][data-route="mytasks"]:visible').first().click();
    await page.evaluate(() => {
      window.Store.mtSetView({ mode: 'board' });
      const n = [];
      for (let i = 0; i < 20; i++) n.push('งานยาว ' + i);
      window.Store.mtCreateTasks(n, 'recent');
    });
    await expect(page.locator('.mt-board .col[data-section="recent"] .card[data-id]', { hasText: 'งานยาว 19' })).toHaveCount(1);
    const m = await page.evaluate(() => {
      const v = document.getElementById('view'), b = v.querySelector('.mt-board');
      const body = b.querySelector('.col[data-section="recent"] .col-body');
      return { over: v.scrollHeight - v.clientHeight, gap: Math.round(v.getBoundingClientRect().bottom - b.getBoundingClientRect().bottom),
        colScroll: body.scrollHeight > body.clientHeight };
    });
    expect(m.over, '#view ต้องไม่ล้นจอ (เดิมล้นเท่าความสูงแถบเครื่องมือ)').toBeLessThanOrEqual(0);
    expect(m.gap, 'บอร์ดยาวถึงล่างจอพอดี').toBe(0);
    expect(m.colScroll, 'การ์ดเยอะ เลื่อนในคอลัมน์แทน').toBe(true);
  });

  test('งานย่อยแบบ Asana: แถวเพิ่มงานย่อยใส่วันเริ่ม–กำหนดส่งและผู้รับผิดชอบก่อน Enter · เมนูกรอง/เรียงเปิดค้างได้', async ({ page }) => {
    const pid = await page.evaluate(() => [...document.querySelectorAll('#view .tr[data-id]')]
      .map((r) => r.dataset.id).find((id) => window.Store.subtasks(id).length));
    await page.locator('#view .tr[data-id="' + pid + '"] .td-name').first().click();
    await expect(page.locator('#drawer.open')).toBeVisible();
    const head = page.locator('#drawer .sub-head');
    await expect(head.locator('[data-act="sub-add-row"]')).toHaveCount(1);      // + บนหัวงานย่อย
    await expect(head.locator('[data-act="sub-view"]')).toHaveCount(1);         // ปุ่มกรอง/เรียง

    /* แถวเพิ่มงานย่อยเห็นตลอด มีวงประปฏิทินกับคน */
    const ph = page.locator('#drawer .sub-add-ph');
    await expect(ph.locator('.sub-new-btn')).toHaveCount(2);
    await ph.click();
    const row = page.locator('#drawer .sub-new');
    await expect(row.locator('input')).toBeFocused();
    await expect(ph).toBeHidden();
    await row.locator('input').fill('งานย่อยมีวันและคน');
    await row.locator('[data-act="sub-new-due"]').click();
    await expect(page.locator('.dp-pop input[data-dpi="start"]')).toHaveCount(1);   // ปฏิทินแบบเดียวกับช่องกำหนดส่ง
    const [start, due] = await page.evaluate(() => [window.Store.addDays(window.Store.today(), 1), window.Store.addDays(window.Store.today(), 3)]);
    await page.locator('.dp-pop input[data-dpi="start"]').click();
    await page.locator('.dp-pop [data-dpd="' + start + '"]').first().click();
    await page.locator('.dp-pop [data-dpd="' + due + '"]').first().click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.dp-pop')).toHaveCount(0);
    await expect(row.locator('input')).toBeFocused();                // ปิดปฏิทินแล้วพิมพ์ต่อได้ แถวไม่ปิด
    await expect(row.locator('input')).toHaveValue('งานย่อยมีวันและคน');
    await row.locator('[data-act="sub-new-who"]').click();
    const who = await page.locator('.pop [data-act="sub-new-who-set"][data-user]:not([data-user=""])').first().getAttribute('data-user');
    await page.locator('.pop [data-act="sub-new-who-set"][data-user="' + who + '"]').click();
    await expect(row.locator('input')).toBeFocused();
    await row.locator('input').press('Enter');
    await expect.poll(() => page.evaluate(([p]) => {
      const s = window.Store.subtasks(p).find((x) => x.name === 'งานย่อยมีวันและคน');
      return s ? [s.startOn, s.dueOn, s.assigneeId] : null;
    }, [pid])).toEqual([start, due, who]);
    await expect(page.locator('#drawer .sub-new input')).toBeFocused();   // เปิดแถวใหม่ให้พิมพ์ต่อ
    await expect(page.locator('#drawer .sub-new [data-act="sub-new-due"]')).not.toHaveClass(/\bon\b/);
    await page.keyboard.press('Escape');

    /* เมนูกรอง/เรียง: ติ๊กซ่อนที่เสร็จแล้ว เมนูยังเปิดอยู่ งานย่อยที่เสร็จหายจากรายการ */
    await page.evaluate(([p]) => { window.Store.updateTask(window.Store.subtasks(p)[0].id, { completed: true }); }, [pid]);
    const doneName = await page.evaluate(([p]) => window.Store.subtasks(p).find((x) => x.completed).name, [pid]);
    await expect(page.locator('#drawer .sub-row[data-subid]', { hasText: doneName })).toHaveCount(1);
    await head.locator('[data-act="sub-view"]').click();
    await page.locator('.pop [data-act="sub-hide-done"]').click();
    await expect(page.locator('.pop [data-act="sub-hide-done"]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#drawer .sub-row[data-subid]', { hasText: doneName })).toHaveCount(0);
    await expect(page.locator('#drawer [data-act="sub-view"]')).toHaveClass(/\bon\b/);
    await page.locator('.pop [data-act="sub-hide-done"]').click();        // คืนค่า (ค่านี้จำในหน่วยความจำของแท็บ)
    await page.keyboard.press('Escape');
  });

  test('ช่องเขียนความเห็นแบบ Asana: เริ่ม 3 บรรทัด ยืดตามที่พิมพ์ ถึง 10 บรรทัดแล้วค่อยมีแถบเลื่อน', async ({ page }) => {
    await page.locator('#view .tr[data-id] .td-name').first().click();
    await expect(page.locator('#drawer.open')).toBeVisible();
    const ed = page.locator('#drawer .comment-box .rte-compose');
    const lines = () => ed.evaluate((el) => {
      const lh = parseFloat(getComputedStyle(el).lineHeight);
      return { lines: Math.round((el.getBoundingClientRect().height - 16) / lh), scroll: el.scrollHeight > el.clientHeight + 1 };
    });
    expect(await lines()).toEqual({ lines: 3, scroll: false });        // ว่าง = สูง 3 บรรทัด
    await ed.click();
    for (let i = 1; i <= 5; i++) { await page.keyboard.type('บรรทัด ' + i); if (i < 5) await page.keyboard.press('Shift+Enter'); }
    expect(await lines()).toEqual({ lines: 5, scroll: false });        // ยืดตามที่พิมพ์
    for (let i = 6; i <= 15; i++) { await page.keyboard.press('Shift+Enter'); await page.keyboard.type('บรรทัด ' + i); }
    expect(await lines()).toEqual({ lines: 10, scroll: true });        // เกิน 10 บรรทัดแล้วค่อยเลื่อน
  });

  test('บอร์ดโปรเจกต์แบบ Asana: การ์ดที่ยังไม่มีคน/วันมีวงประ กดใส่ผู้รับผิดชอบและวันเริ่ม–กำหนดส่งได้จากการ์ด', async ({ page }) => {
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/board'; });
    const id = await page.locator('#view .card[data-id]').first().getAttribute('data-id');
    await page.evaluate(([i]) => { window.Store.updateTask(i, { assigneeId: null, startOn: null, dueOn: null }); }, [id]);
    const card = page.locator('#view .card[data-id="' + id + '"]');
    await expect(card.locator('.card-ph')).toHaveCount(2);                  // วงประคน + ปฏิทิน

    const [start, due] = await page.evaluate(() => [window.Store.addDays(window.Store.today(), 2), window.Store.addDays(window.Store.today(), 5)]);
    await card.locator('.card-ph[data-cell="due"]').click();
    await expect(page.locator('.dp-pop input[data-dpi="start"]')).toHaveCount(1);   // ปฏิทินช่วงวันแบบแผงงาน
    await page.locator('.dp-pop input[data-dpi="start"]').click();
    await page.locator('.dp-pop [data-dpd="' + start + '"]').first().click();
    await page.locator('.dp-pop [data-dpd="' + due + '"]').first().click();
    await page.keyboard.press('Escape');
    await expect.poll(() => page.evaluate(([i]) => [window.Store.task(i).startOn, window.Store.task(i).dueOn], [id])).toEqual([start, due]);
    await expect(card.locator('.card-due')).toContainText('–');

    await card.locator('.card-ph[data-cell="assignee"]').click();
    const who = await page.locator('.pop [data-act="cell-set-assignee"][data-user]:not([data-user=""])').first().getAttribute('data-user');
    await page.locator('.pop [data-act="cell-set-assignee"][data-user="' + who + '"]').click();
    await expect.poll(() => page.evaluate(([i]) => window.Store.task(i).assigneeId, [id])).toBe(who);
    await expect(card.locator('.card-ph')).toHaveCount(0);                  // ใส่ครบแล้ววงประหายไป
    await expect(page.locator('#drawer.open')).toHaveCount(0);               // กดวงประไม่เปิดแผงงาน
  });

  /* ธ.ค. 2026 — การขออนุมัติซ่อนด้วยสวิตช์ approvals (ค่าเริ่มต้นปิด) ข้อมูลเดิมอยู่ครบ */
  test('ซ่อนการขออนุมัติ: ไม่มีในเมนู/กล่องแจ้งเตือน งานขออนุมัติเดิมเป็นงานทั่วไปที่ติ๊กเสร็จได้ และเปิดคืนได้จาก flags.json', async ({ page }) => {
    await page.locator('#topbar [data-act="add-menu"]').click();
    await expect(page.locator('[data-act="tb-add-type"][data-v="milestone"]')).toHaveCount(1);
    await expect(page.locator('[data-act="tb-add-type"][data-v="approval"]')).toHaveCount(0);
    await page.keyboard.press('Escape');

    const id = await page.evaluate(() => window.Store.db.tasks.filter((t) => t.type === 'approval')[0].id);
    await page.evaluate((tid) => { window.location.hash = '#/project/p_launch/list/' + tid; }, id);
    await expect(page.locator('#drawer select[data-act="edit-type"]')).toHaveCount(0);      // ตัวเลือกชนิดงานซ่อนอยู่ (สวิตช์ taskTypes)
    await expect(page.locator('#drawer .approval-pill')).toHaveCount(0);
    await page.locator('#drawer .dw-done-btn').click();
    await expect.poll(() => page.evaluate((tid) => {
      const t = window.Store.task(tid);
      return [t.completed, t.type, t.approval].join('|');
    }, id)).toBe('true|approval|pending');

    await page.evaluate(() => { window.location.hash = '#/inbox'; });
    await expect(page.locator('[data-act="inbox-tab"][data-tab="activity"]')).toHaveCount(1);
    await expect(page.locator('[data-act="inbox-tab"][data-tab="approvals"]')).toHaveCount(0);

    await page.route('**/flags.json*', (route) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify({ approvals: true }) }));
    await page.goto('/?demo=1&apv=on#/inbox');
    await expect(page.locator('[data-act="inbox-tab"][data-tab="approvals"]')).toHaveCount(1);
  });

  /* ธ.ค. 2026 — เจ้าของระบบ: ตัวเลือกชนิดงานในแผงงาน "ไม่ต้องมีก็ได้" ซ่อนด้วยสวิตช์ taskTypes (ค่าเริ่มต้นปิด) */
  test('ซ่อนชนิดงาน: แผงงานไม่มีตัวเลือกชนิด · เมนู ⋯ ทำเป็นหมุดหมาย/ทำเป็นงานธรรมดา · เปิดคืนได้จาก flags.json', async ({ page }) => {
    const id = await page.evaluate(() => window.Store.tasksInProject('p_launch').map((x) => x.task)
      .filter((t) => !t.parentId && (t.type || 'task') === 'task' && !t.ctype)[0].id);
    const type = () => page.evaluate((tid) => window.Store.task(tid).type || 'task', id);
    await page.evaluate((tid) => { window.location.hash = '#/project/p_launch/list/' + tid; }, id);
    await expect(page.locator('#drawer .dw-title, #drawer [data-act="task-menu"]').first()).toBeVisible();
    await expect(page.locator('#drawer .dw-type-chip')).toHaveCount(0);

    await page.locator('#drawer [data-act="task-menu"]').click();
    await page.locator('[data-act="toggle-milestone"]').click();
    await expect.poll(type).toBe('milestone');
    await page.locator('#drawer [data-act="task-menu"]').click();
    await expect(page.locator('[data-act="toggle-milestone"]')).toContainText('ทำเป็นงานธรรมดา');
    await page.locator('[data-act="toggle-milestone"]').click();
    await expect.poll(type).toBe('task');

    await page.evaluate(() => { window.location.hash = '#/project/p_launch/list'; });
    await page.locator('[data-act="project-menu"]').first().click();
    await expect(page.locator('[data-act="project-look"]')).toHaveCount(1);       // เมนูเปิดแล้วจริง
    await expect(page.locator('[data-act="types-open"]')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.route('**/flags.json*', (route) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify({ taskTypes: true }) }));
    await page.goto('/?demo=1&types=on#/project/p_launch/list/' + id);
    await expect(page.locator('#drawer select[data-act="edit-type"]')).toHaveValue('task');
    await page.locator('#drawer [data-act="task-menu"]').click();
    await expect(page.locator('[data-act="toggle-milestone"]')).toHaveCount(0);
  });

  test('ฟีเจอร์ที่ซ่อนด้วยสวิตช์: ไม่ขึ้นในแถบข้าง/เมนู ลิงก์เก่าเจอ "ซ่อนอยู่" และเปิดคืนได้จาก flags.json', async ({ page }) => {
    await expect(page.locator('#sidebar [data-route="goals"]')).toHaveCount(0);
    await expect(page.locator('#sidebar [data-route="workload"]')).toHaveCount(0);
    await page.evaluate(() => { window.location.hash = '#/goals'; });
    await expect(page.locator('#view .err-card.off')).toContainText('ซ่อนอยู่');
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/list'; });
    await page.locator('[data-act="view-menu"]').click();
    await expect(page.locator('.pop [data-act="tab-add"][data-kind="timesheets"]')).toHaveCount(0);

    await page.route('**/flags.json*', (route) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify({ goals: true, workload: true }) }));
    /* เปลี่ยน query ด้วย ไม่งั้นเปลี่ยนแค่ # แล้วเบราว์เซอร์ไม่โหลดหน้าใหม่ flags.json ไม่ถูกอ่านซ้ำ */
    await page.goto('/?demo=1&flags=on#/goals');
    await expect(page.locator('#sidebar [data-route="goals"]')).toHaveCount(1);
    await expect(page.locator('#sidebar [data-route="workload"]')).toHaveCount(1);
    await expect(page.locator('#view .err-card')).toHaveCount(0);
  });

  test('กล่องกันพัง: วาดมุมมองพัง -> ขึ้นการ์ด + จดบันทึก + ลองใหม่แล้วกลับมาปกติ', async ({ page }) => {
    await page.evaluate(() => {
      window.__listView = window.Render.listView;
      window.Render.listView = () => { throw new Error('smoke: จำลองมุมมองพัง'); };
      window.location.hash = '#/project/p_launch/board';
    });
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/list'; });
    await expect(page.locator('#view .err-card')).toContainText('ส่วนนี้มีปัญหา');
    await expect(page.locator('#sidebar')).not.toBeEmpty();      // ส่วนอื่นของแอปยังอยู่

    await page.evaluate(() => { window.Render.listView = window.__listView; });
    await page.locator('#view [data-act="err-retry"]').click();
    await expect(page.locator('#view .err-card')).toHaveCount(0);
    await expect(page.locator('#view .tr').first()).toBeVisible();

    /* ข้อผิดพลาดถูกจดและขึ้นในหน้า จัดการองค์กร → ข้อมูลและสำรอง แล้วล้างให้เทสต์จบสะอาด */
    await page.evaluate(() => { window.location.hash = '#/admin/data'; });
    await expect(page.locator('#errlogSec .errlog li').first()).toContainText('จำลองมุมมองพัง');
    await page.locator('[data-act="errlog-clear"]').click();
    await expect(page.locator('#errlogSec .errlog li')).toHaveCount(0);
  });

  test('แถบแท็บ: + เปิดแท็บหน้าแรก -> Ctrl+คลิกโปรเจกต์เปิดเบื้องหลัง -> สลับ -> ปิด', async ({ page }) => {
    const tabs = page.locator('#appTabs [role="tab"]');
    await expect(tabs).toHaveCount(1);
    await expect(tabs.first()).toContainText('เปิดตัวสินค้าใหม่ - รายการ');

    await page.locator('#appTabs .at-new').click();
    await expect(tabs).toHaveCount(2);
    await page.waitForFunction(() => window.location.hash === '#/home');
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');

    await page.locator('#sidebar [data-act="go"][data-route="project"][data-id="p_content"]').first().click({ modifiers: ['Control'] });
    await expect(tabs).toHaveCount(3);
    expect(await page.evaluate(() => window.location.hash)).toBe('#/home');     // เปิดเบื้องหลัง ยังอยู่หน้าเดิม

    await tabs.nth(2).click();
    await page.waitForFunction(() => window.location.hash.indexOf('#/project/p_content') === 0);
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');

    await page.locator('#appTabs .at-item.on .at-x').click();
    await expect(tabs).toHaveCount(2);
    await page.waitForFunction(() => window.location.hash === '#/home');       // ปิดแท็บขวาสุด → ไปแท็บทางซ้าย

    /* จำไว้ในเครื่อง ไม่อยู่ในข้อมูลกลาง */
    const saved = await page.evaluate(() => {
      const k = Object.keys(localStorage).filter((x) => x.indexOf('orbit.apptabs.') === 0)[0];
      return { tabs: k ? JSON.parse(localStorage.getItem(k)).tabs.length : 0, inDb: JSON.stringify(window.Store.db).indexOf('apptabs') >= 0 };
    });
    expect(saved).toEqual({ tabs: 2, inDb: false });
  });

  test('แถบแท็บ: หน้าที่เปิดระหว่างหน้าเข้าสู่ระบบ ถูกรับเข้าแท็บของมันเมื่อเข้าสู่ระบบแล้ว (จำลอง body.gated)', async ({ page }) => {
    const tabs = page.locator('#appTabs [role="tab"]');
    await expect(tabs).toHaveCount(1);
    await page.evaluate(() => document.body.classList.add('gated'));     // หน้าเข้าสู่ระบบขึ้น (แบบโหมดทีม)
    await expect(page.locator('#appTabs')).toBeHidden();
    await page.evaluate(() => { window.location.hash = '#/inbox'; });     // ลิงก์ที่เปิดมา/คั่นไว้ ระหว่างยังไม่เข้า
    await page.waitForFunction(() => window.location.hash === '#/inbox');
    await page.evaluate(() => document.body.classList.remove('gated'));  // เข้าสู่ระบบสำเร็จ
    await expect(tabs).toHaveCount(2);
    await expect(page.locator('#appTabs .at-item.on')).toContainText('กล่องแจ้งเตือน');
    await expect(tabs.first()).toContainText('เปิดตัวสินค้าใหม่ - รายการ');   // แท็บเดิมไม่ถูกเขียนทับ
  });

  test('แถบแท็บ: ปุ่มย้อนกลับเดินในแท็บที่เปิดอยู่ ไม่ข้ามไปหน้าของแท็บอื่น', async ({ page }) => {
    const tabs = page.locator('#appTabs [role="tab"]');
    const hashIs = (h) => page.waitForFunction((x) => window.location.hash === x, h);
    await page.locator('#sidebar [data-act="go"][data-route="mytasks"]').first().click();
    await hashIs('#/mytasks');
    await page.locator('#appTabs .at-new').click();                       // แท็บ B ที่หน้าแรก
    await hashIs('#/home');
    await page.locator('#sidebar [data-act="go"][data-route="inbox"]').first().click();
    await hashIs('#/inbox');
    await page.evaluate(() => history.back());                            // ในแท็บ B: กลับหน้าแรก
    await hashIs('#/home');
    await page.evaluate(() => history.back());                            // สุดประวัติของแท็บ B — ไม่ไปงานของฉัน (แท็บ A)
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => window.location.hash)).toBe('#/home');
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.first()).toContainText('งานของฉัน');
    await page.evaluate(() => history.forward());
    await page.evaluate(() => history.forward());
    await hashIs('#/inbox');
    await expect(tabs.nth(1)).toContainText('กล่องแจ้งเตือน');
  });
});
