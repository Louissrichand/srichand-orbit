/* E2E: บั๊กจากรอบไล่หาบั๊กละเอียด (ธ.ค. 2026) — ทุกเทสต์ตกกับโค้ดก่อนแก้
 * โหมดสาธิตในเครื่อง (?demo=1) ไม่ต่อ Microsoft */
'use strict';

const { test, expect } = require('@playwright/test');

const IGNORED = /Failed to load resource|net::ERR_|msal-browser|jsdelivr|^\[Orbit\]/i;

test.describe('ไล่บั๊กละเอียด', () => {
  let problems;

  test.beforeEach(async ({ page }) => {
    problems = [];
    page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !IGNORED.test(m.text())) problems.push('console.error: ' + m.text());
    });
    /* ตัวเตือน 2.5 วินาทีหลังเปิดแอปไม่วิ่งเอง — เทสต์สั่งวาดใหม่ตรงจังหวะที่ต้องการ ไม่ขึ้นกับความเร็วเครื่อง */
    await page.addInitScript(() => {
      const st = window.setTimeout;
      window.setTimeout = function (fn, ms, ...rest) { return ms === 2500 ? 0 : st.call(window, fn, ms, ...rest); };
    });
    await page.goto('/?demo=1#/project/p_launch/list');
    await expect(page.locator('#view .tr').first()).toBeVisible();
  });

  test.afterEach(async ({ page }) => {
    const logged = await page.evaluate(() => (window.OrbitGuard ? window.OrbitGuard.list() : []));
    expect(logged, 'บันทึกข้อผิดพลาดของแอปต้องว่าง').toEqual([]);
    expect(problems, 'ต้องไม่มี error ในคอนโซล').toEqual([]);
  });

  test('งานของฉัน บอร์ด: หน้าวาดใหม่ระหว่างเลือกวันของการ์ดใหม่ — การ์ดไม่หาย วันที่ไม่หาย โฟกัสกลับช่องชื่อ', async ({ page }) => {
    await page.evaluate(() => { window.Store.mtSetView({ mode: 'board' }); window.location.hash = '#/mytasks'; });
    const col = page.locator('.mt-board .col[data-section="today"]');
    const [start, due] = await page.evaluate(() => [window.Store.addDays(window.Store.today(), 1), window.Store.addDays(window.Store.today(), 3)]);
    const redraw = () => page.evaluate(() => window.Orbit.render());
    for (const top of [false, true]) {
      const name = top ? 'งานจากหัวคอลัมน์' : 'งานท้ายคอลัมน์';
      if (top) { await col.hover(); await col.locator('[data-act="mt-col-add"]').click(); } else await col.locator('.col-body > .col-add').click();
      const card = page.locator('.mt-new-card');
      await card.locator('[data-act="mt-new-due"]').click();        // เลือกวันก่อนพิมพ์ชื่อ (ช่องชื่อยังว่าง)
      await redraw();
      await page.locator('.dp-pop input[data-dpi="start"]').click();
      await page.locator('.dp-pop [data-dpd="' + start + '"]').first().click();
      await redraw();
      await page.locator('.dp-pop [data-dpd="' + due + '"]').first().click();
      await redraw();
      await page.keyboard.press('Escape');
      await expect(card).toHaveCount(1);
      await expect(card.locator('input')).toBeFocused();
      await page.keyboard.type(name);
      await page.keyboard.press('Enter');
      expect(await page.evaluate((n) => window.Store.db.tasks.filter((t) => t.name === n).map((t) => [t.startOn, t.dueOn]), name)).toEqual([[start, due]]);
      await expect(card).toHaveCount(1);                            // การ์ดว่างใบถัดไป ใบเดียว
      await page.keyboard.press('Escape');
      await expect(card).toHaveCount(0);
    }
  });

  test('ปุ่มย้อนกลับของเบราว์เซอร์ตรงจังหวะที่หน้าวาดใหม่: ไปหน้าก่อนหน้าจริง ไม่ถูกเขียนที่อยู่กลับ', async ({ page }) => {
    await page.locator('[data-act="set-view"][data-view="board"]').first().click();
    await expect(page).toHaveURL(/#\/project\/p_launch\/board$/);
    /* วาดใหม่คั่นระหว่างที่อยู่เปลี่ยน (popstate) กับ hashchange */
    await page.evaluate(() => window.addEventListener('popstate', () => window.Orbit.render()));
    const view = () => page.evaluate(() => window.Orbit.state.route.view + ' ' + window.location.hash);
    await page.goBack();
    await expect.poll(view).toBe('list #/project/p_launch/list');
    await page.goForward();
    await expect.poll(view).toBe('board #/project/p_launch/board');
  });

  test('ตัวเลือกวันที่: ปุ่ม × ล้างวันอยู่ในช่องของมัน และกดแล้วล้างเฉพาะช่องนั้น', async ({ page }) => {
    const id = await page.evaluate(() => {
      const S = window.Store, p = S.project('p_launch');
      return S.createTask({ name: 'งานมีช่วงวัน', startOn: S.today(), dueOn: S.addDays(S.today(), 2) }, p.id, p.sections[0].id).id;
    });
    await page.locator('#view .tr[data-id="' + id + '"] .td-name').first().click();
    await page.locator('#drawer.open [data-act="dp-open"]').first().click();
    await expect(page.locator('.dp-pop .dp-x')).toHaveCount(2);
    expect(await page.locator('.dp-pop .dp-f').evaluateAll((l) => l.map((f) => {
      const i = f.querySelector('.dp-i').getBoundingClientRect(), x = f.querySelector('.dp-x').getBoundingClientRect();
      return x.top >= i.top && x.bottom <= i.bottom && x.left >= i.left && x.right <= i.right;
    }))).toEqual([true, true]);
    await page.locator('.dp-pop .dp-x[data-dpx="start"]').click();
    expect(await page.evaluate((x) => { const t = window.Store.task(x); return [t.startOn || null, !!t.dueOn]; }, id)).toEqual([null, true]);
  });

  const task1 = (page, name, more) => page.evaluate(([n, m]) => {
    const p = window.Store.project('p_launch');
    return window.Store.createTask({ name: n, ...m }, p.id, p.sections[0].id).id;
  }, [name, more || {}]);
  const row = (page, id) => page.locator('#view .tr[data-id="' + id + '"]');

  test('สมุดโน้ต: มีการแก้จากที่อื่นเข้ามาระหว่างพิมพ์ — ข้อความอยู่ครบ พิมพ์ต่อได้', async ({ page }) => {
    await page.locator('#sidebar').getByText('สมุดโน้ตส่วนตัว').click();
    const ed = page.locator('#view .rte-page');
    await ed.click();
    await page.keyboard.type('ครึ่งแรก ');
    await page.evaluate(() => { const t = window.Store.db.tasks.find((x) => !x.completed); window.Store.updateTask(t.id, { priority: t.priority === 'high' ? 'low' : 'high' }); });
    await expect(ed).toBeFocused();
    await page.keyboard.type('ครึ่งหลัง');
    await expect(ed).toHaveText('ครึ่งแรก ครึ่งหลัง');
    await page.evaluate(() => { window.location.hash = '#/home'; });        // ไปหน้าอื่นโดยไม่ได้คลิกออกจากช่อง
    await expect.poll(() => page.evaluate(() => window.Store.db.pages.filter((x) => x.notepad).map((x) => x.body).join())).toContain('ครึ่งแรก ครึ่งหลัง');
  });

  test('รายละเอียดงาน: รีเฟรชทั้งที่เคอร์เซอร์ยังอยู่ในช่อง — ข้อความไม่หาย', async ({ page }) => {
    const id = await task1(page, 'งานเขียนรายละเอียด');
    await row(page, id).locator('.nm-btn').click();
    await page.locator('#drawer .rte[data-save="notes"]').click();
    await page.keyboard.type('พิมพ์ค้างไว้');
    await page.reload();
    await expect(page.locator('#view .tr').first()).toBeVisible();
    expect(await page.evaluate((x) => (window.Store.task(x) || {}).notes, id)).toBe('พิมพ์ค้างไว้');
  });

  test('ช่องวันที่และตัวเลขในตาราง: พิมพ์วันแล้วบันทึกครั้งเดียว · ตัวเลขที่อ่านไม่ออกคงค่าเดิม', async ({ page }) => {
    const id = await task1(page, 'งานฟิลด์');
    const fid = await page.evaluate(() => window.Store.addField('p_launch', { name: 'วันถ่ายทำ', type: 'date' }).id);
    await row(page, id).locator('[data-field="' + fid + '"]').first().click();
    await page.locator('.dp-pop .dp-i').fill('5/1');
    await page.keyboard.press('Enter');
    const val = (f) => page.evaluate(([t, x]) => window.Store.fieldValue(t, x), [id, f]);
    expect(await val(fid)).toMatch(/-01-05$/);
    await page.evaluate(() => window.Store.undo());
    expect(await val(fid) || null).toBe(null);
    const num = row(page, id).locator('[data-field="f_budget"]').first();
    for (const [typed, want] of [['2,500', 2500], ['15-20', 2500], ['1.500.000', 1500000], ['', null]]) {
      await num.click();
      await page.locator('.cell-input').fill(typed);
      await page.keyboard.press('Enter');
      expect(await val('f_budget') ?? null, typed).toBe(want);
    }
  });

  test('รายการ: ลากงานลงเซกชันว่างและเซกชันที่ยุบได้ · เรียงอยู่ = ไม่สลับลำดับเงียบ ๆ', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1400 });      // ทุกเซกชันอยู่บนจอ ไม่ต้องเลื่อนระหว่างลาก
    const id = await task1(page, 'งานลาก');
    const [empty, shut] = await page.evaluate(() => ['ว่าง', 'ยุบ'].map((n) => window.Store.addSection('p_launch', n)).map((s) => s.id || s));
    await page.evaluate((k) => { window.Orbit.state.views.p_launch.collapsed[k] = true; window.Orbit.render(); }, shut);
    const at = () => page.evaluate((x) => window.Store.db.memberships.find((m) => m.taskId === x).sectionId, id);
    await row(page, id).dragTo(page.locator('#view .tbl-sec[data-section="' + empty + '"]'));
    expect(await at()).toBe(empty);
    await row(page, id).dragTo(page.locator('#view .tbl-sec[data-section="' + shut + '"]'));
    expect(await at()).toBe(shut);
    /* มีการแก้จากที่อื่นเข้ามากลางการลาก — การลากไม่หลุด */
    await page.evaluate((x) => window.Store.moveTask(x, 'p_launch', window.Store.project('p_launch').sections[0].id), id);
    const from = await row(page, id).boundingBox(), to = await page.locator('#view .tbl-sec[data-section="' + empty + '"]').boundingBox();
    await page.mouse.move(from.x + 300, from.y + 18);
    await page.mouse.down();
    await page.mouse.move(from.x + 300, from.y + 30, { steps: 3 });
    await page.evaluate(() => { const t = window.Store.db.tasks.find((x) => !x.completed); window.Store.updateTask(t.id, { name: 'ชื่อจากอีกเครื่อง' }); });
    await page.mouse.move(to.x + 200, to.y + 20, { steps: 4 });
    await page.mouse.up();
    expect(await at()).toBe(empty);
    await expect(page.locator('#view')).toContainText('ชื่อจากอีกเครื่อง');
    const order = () => page.evaluate(() => window.Store.tasksInSection('p_launch', window.Store.project('p_launch').sections[0].id).map((x) => x.task.id));
    const was = await order();
    await page.locator('#view .tbl-head .th-sortable[data-key="name"]').click({ position: { x: 20, y: 10 } });
    const ids = await page.locator('#view .sec-body').first().locator('.tr[data-id]').evaluateAll((l) => l.map((x) => x.dataset.id));
    await row(page, ids[ids.length - 1]).dragTo(row(page, ids[0]), { targetPosition: { x: 60, y: 2 } });
    expect(await order()).toEqual(was);
    await expect(page.locator('#toast')).toContainText('เลิกเรียงก่อน');
  });

  test('คีย์ลัด Tab+D เปิดปฏิทิน Tab+T เปิดแท็ก · ปุ่มย้อนกลับในข้อความหายเมื่อแก้อย่างอื่นต่อ', async ({ page }) => {
    const id = await task1(page, 'งานคีย์ลัด');
    await row(page, id).locator('.nm-btn').click();
    await expect(page.locator('#drawer.open')).toBeVisible();
    const chord = async (k) => {
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await page.keyboard.down('Tab'); await page.keyboard.press(k); await page.keyboard.up('Tab');
    };
    await chord('d');
    await expect(page.locator('.dp-pop')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.dp-pop')).toHaveCount(0);
    await chord('t');
    await expect(page.locator('#tagQ')).toBeFocused();
    await expect(page.locator('#tagQ')).toHaveValue('');
    await page.keyboard.press('Escape');
    await page.evaluate((x) => window.Orbit.toast('ย้ายไปถังขยะแล้ว', 'ย้อนกลับ', 'undo') || x, id);
    await expect(page.locator('#toast [data-act="undo"]')).toBeVisible();
    await page.evaluate((x) => window.Store.updateTask(x, { name: 'แก้ชื่อทีหลัง' }), id);
    await expect(page.locator('#toast [data-act="undo"]')).toHaveCount(0);
  });

  test('ชื่อเซกชันที่มีเครื่องหมายคำพูดหรือแท็ก HTML แสดงเป็นข้อความ ทั้งรายการและบอร์ด', async ({ page }) => {
    const nasty = 'ขนาด 5" "><i data-zq="1">x</i>';
    await page.evaluate((n) => { const p = window.Store.project('p_launch'); window.Store.renameSection('p_launch', p.sections[0].id, n); }, nasty);
    for (const view of ['list', 'board']) {
      await page.evaluate((v) => { window.location.hash = '#/project/p_launch/' + v; }, view);
      await expect(page.locator('#view')).toContainText(nasty);
      await expect(page.locator('[data-zq]')).toHaveCount(0);
      await expect(page.locator('#view button[aria-label="เพิ่มงานใน ' + nasty.replace(/"/g, '\\"') + '"]').first()).toBeAttached();
    }
  });
});
