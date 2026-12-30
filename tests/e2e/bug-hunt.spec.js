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
