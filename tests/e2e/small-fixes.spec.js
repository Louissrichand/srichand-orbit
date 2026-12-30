/* E2E: บั๊กเล็กที่เจอระหว่างแก้ช่องพิมพ์ — ปุ่มย้อนกลับถูกข้อความแจ้งเตือนทับ · เลือกวันของงานทำซ้ำรายสัปดาห์ · ปิดแผงด้วยปุ่มย้อนกลับแล้วชื่อที่พิมพ์ค้างหาย
 * โหมดสาธิตในเครื่อง (?demo=1) ไม่ต่อ Microsoft */
'use strict';

const { test, expect } = require('@playwright/test');

const IGNORED = /Failed to load resource|net::ERR_|msal-browser|jsdelivr|^\[Orbit\]/i;

test.describe('บั๊กเล็ก: ปุ่มย้อนกลับ ทำซ้ำรายสัปดาห์ ปิดแผงงาน', () => {
  let problems;

  test.beforeEach(async ({ page }) => {
    problems = [];
    page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !IGNORED.test(m.text())) problems.push('console.error: ' + m.text());
    });
    /* ตัวเตือน 2.5 วินาทีหลังเปิดแอปไม่วิ่งเอง — เทสต์สั่ง Orbit.reminders() ตรงจังหวะที่ต้องการ ไม่ขึ้นกับความเร็วเครื่อง */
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

  /* งานใหม่ของฉันในโปรเจกต์ คืนรหัสงาน */
  const newTask = (page, name, more) => page.evaluate(([n, m]) => {
    const S = window.Store, p = S.project('p_launch');
    return S.createTask(Object.assign({ name: n, assigneeId: S.me().id }, m || {}), p.id, p.sections[0].id).id;
  }, [name, more]);
  const task = (page, id) => page.evaluate((x) => {
    const t = window.Store.task(x);
    return { name: t.name, completed: t.completed, dueOn: t.dueOn || null, recur: t.recur || null };
  }, id);

  /* ติ๊กงานเสร็จ (มีปุ่มย้อนกลับ) แล้วตัวเตือนสร้างแจ้งเตือนใหม่ทันที คืนรหัสงานที่ติ๊ก */
  const doneThenNotice = async (page) => {
    await page.evaluate(() => window.Orbit.reminders());                     // เตือนของข้อมูลตัวอย่างให้หมดก่อน
    const id = await newTask(page, 'งานที่จะติ๊กเสร็จ');
    await newTask(page, 'งานครบกำหนดพรุ่งนี้', { dueOn: await page.evaluate(() => window.Store.addDays(window.Store.today(), 1)) });
    await page.locator('#view .tr[data-id="' + id + '"] .td-name').first().click();
    await page.locator('#drawer.open .dw-done-btn').click();
    await expect(page.locator('#toast.show [data-act="undo"]')).toBeVisible();
    const added = await page.evaluate(() => {
      const n = window.Store.unreadCount(window.Store.me().id);
      window.Orbit.reminders();
      return window.Store.unreadCount(window.Store.me().id) - n;
    });
    expect(added, 'ตัวเตือนต้องสร้างรายการใหม่จริง').toBeGreaterThan(0);
    await expect(page.locator('#toast.show [data-act="undo"]')).toBeVisible();
    return id;
  };

  test('แจ้งเตือนใหม่เข้ามาระหว่างที่ปุ่มย้อนกลับยังอยู่: ปุ่มไม่ถูกทับ กดแล้วย้อนได้', async ({ page }) => {
    const id = await doneThenNotice(page);
    await page.locator('#toast.show [data-act="undo"]').click();
    await expect.poll(async () => (await task(page, id)).completed).toBe(false);
  });

  test('แจ้งเตือนใหม่ที่รอปุ่มย้อนกลับอยู่ไม่หาย: ขึ้นเองหลังข้อความเดิมปิด', async ({ page }) => {
    const id = await doneThenNotice(page);
    await expect(page.locator('#toast.show [data-act="go-inbox"]')).toBeVisible({ timeout: 15000 });     // ข้อความเดิมค้าง 9 วินาที
    expect((await task(page, id)).completed).toBe(true);
  });

  test('แจ้งเตือนใหม่ตอนไม่มีข้อความค้างอยู่: ขึ้นทันทีเหมือนเดิม', async ({ page }) => {
    await page.evaluate(() => window.Orbit.reminders());
    await expect(page.locator('#toast.show')).toHaveCount(0, { timeout: 15000 });
    await newTask(page, 'งานครบกำหนดพรุ่งนี้', { dueOn: await page.evaluate(() => window.Store.addDays(window.Store.today(), 1)) });
    await page.evaluate(() => window.Orbit.reminders());
    await expect(page.locator('#toast.show [data-act="go-inbox"]')).toBeVisible({ timeout: 1000 });
  });

  test('ทำซ้ำรายสัปดาห์ในตัวเลือกวันที่: กดเลือก/เลิกเลือกวันได้หลายวัน ตัวเลือกไม่ปิด · หยุดทำซ้ำได้', async ({ page }) => {
    const id = await newTask(page, 'ประชุมประจำ', { dueOn: '2027-01-04' });   // วันจันทร์
    await page.locator('#view .tr[data-id="' + id + '"] .td-name').first().click();
    await page.locator('#drawer.open [data-act="dp-open"]').first().click();
    const pop = page.locator('.dp-pop');
    await pop.locator('[data-dpo="recur"]').click();
    await pop.locator('[data-act="edit-recur"]').selectOption('weekly');
    const day = (n) => pop.locator('[data-act="recur-day"][data-d="' + n + '"]');
    await expect(day(3)).toHaveAttribute('aria-pressed', 'false');
    const days = async () => ((await task(page, id)).recur.days || []).slice().sort();
    const start = await days();

    await day(3).click();
    await expect(day(3)).toHaveAttribute('aria-pressed', 'true');
    await day(5).click();
    await expect(day(5)).toHaveAttribute('aria-pressed', 'true');
    expect(await days()).toEqual(start.concat([3, 5]).sort());
    await day(3).click();
    await expect(day(3)).toHaveAttribute('aria-pressed', 'false');
    expect(await days()).toEqual(start.concat([5]).sort());

    /* เรียงแถวเดียว 7 วัน อ่านออกทั้งวันที่เลือกและไม่เลือก กล่องไม่ตกขอบจอ */
    const look = await pop.evaluate((el) => {
      const b = Array.prototype.slice.call(el.querySelectorAll('.recur-day')), r = el.getBoundingClientRect();
      return { n: b.length, rows: new Set(b.map((x) => Math.round(x.getBoundingClientRect().top))).size,
        unreadable: b.filter((x) => { const c = getComputedStyle(x); return c.color === c.backgroundColor; }).length,
        inView: r.top >= 0 && r.bottom <= window.innerHeight };
    });
    expect(look).toEqual({ n: 7, rows: 1, unreadable: 0, inView: true });

    /* คีย์บอร์ด: โฟกัสอยู่ที่ปุ่มวันเดิมหลังวาดใหม่ กดซ้ำได้ */
    await day(5).focus();
    await page.keyboard.press('Space');
    await expect(day(5)).toHaveAttribute('aria-pressed', 'false');
    await expect(day(5)).toBeFocused();
    await expect(page.locator('#drawer.open')).toBeVisible();

    await pop.locator('[data-act="stop-recur"]').click();
    await expect(pop.locator('.recur-days')).toHaveCount(0);
    expect((await task(page, id)).recur).toBeNull();
    expect((await task(page, id)).dueOn).toBe('2027-01-04');
  });

  test('พิมพ์ชื่องานค้างแล้วแผงปิด (ย้อนกลับของเบราว์เซอร์ / Esc): ชื่อถูกบันทึกลงงานนั้น งานอื่นไม่เปลี่ยน อยู่หน้าเดิมที่ย้อนไป', async ({ page }) => {
    const a = await newTask(page, 'งานหนึ่ง'), b = await newTask(page, 'งานสอง');
    const names = () => page.evaluate(() => window.Store.db.tasks.map((t) => t.id + '|' + t.name));
    const base = await names();
    const row = (id) => page.locator('#view .tr[data-id="' + id + '"] .td-name').first();
    const title = page.locator('#drawer.open .dw-title');

    await row(a).click();
    await title.fill('งานหนึ่ง แก้แล้ว');
    await page.goBack();
    await expect(page.locator('#drawer.open')).toHaveCount(0);
    expect((await task(page, a)).name).toBe('งานหนึ่ง แก้แล้ว');
    expect(await page.evaluate(() => [window.location.hash, window.Orbit.state.openTaskId])).toEqual(['#/project/p_launch/list', null]);
    await page.goForward();                                                    // ประวัติไม่ถูกเขียนทับ
    await expect(title).toHaveValue('งานหนึ่ง แก้แล้ว');
    await page.goBack();

    await row(b).click();
    await title.fill('งานสอง แก้แล้ว');
    await page.keyboard.press('Escape');
    await expect(page.locator('#drawer.open')).toHaveCount(0);
    expect((await task(page, b)).name).toBe('งานสอง แก้แล้ว');

    /* ลบจนว่าง = คงชื่อเดิม */
    await row(b).click();
    await title.fill('  ');
    await page.goBack();
    await expect(page.locator('#drawer.open')).toHaveCount(0);
    expect(await names()).toEqual(base.map((x) => x === a + '|งานหนึ่ง' ? x + ' แก้แล้ว' : x === b + '|งานสอง' ? x + ' แก้แล้ว' : x));
  });
  test('บุคคลภายนอก: ลิงก์โปรไฟล์ของคนที่ไม่ได้อยู่ด้วยกันไม่เปิด และช่องเลือกคนมีเฉพาะคนในโปรเจกต์', async ({ page }) => {
    await page.evaluate(() => {
      const S = window.Store, db = S.db;
      db.users.push({ id: 'u_hid', name: 'พนักงานฝ่ายอื่น', email: 'hidden.staff@example.test', role: 'member', active: true, color: '#888888', title: 'ตำแหน่งลับ', prefs: {} });
      db.users.find((u) => u.id === 'u_nan').role = 'guest';
      db.projectMembers = db.projectMembers.filter((m) => m.userId !== 'u_nan').concat([{ projectId: 'p_ops', userId: 'u_nan', access: 'edit' }]);
      db.currentUserId = 'u_nan';
      S.reindex();
      window.location.hash = '#/profile/u_hid';
      window.Orbit.render();
    });
    await page.waitForFunction(() => window.location.hash === '#/home');
    const html = () => page.evaluate(() => document.body.innerHTML);
    expect(await html()).not.toMatch(/hidden\.staff|พนักงานฝ่ายอื่น|ตำแหน่งลับ/);

    const owner = await page.evaluate(() => { const o = window.Store.project('p_ops').owner; window.location.hash = '#/profile/' + o; return window.Store.user(o).email; });
    await expect(page.locator('#view .prof-meta')).toContainText(owner);      // คนในโปรเจกต์เดียวกันเปิดได้

    await page.evaluate(() => { window.location.hash = '#/project/p_ops/list/' + window.Store.tasksInProject('p_ops')[0].task.id; });
    await page.locator('#drawer [data-act="pick-assignee"]').first().click();
    await expect(page.locator('.asg-list')).toBeVisible();
    expect(await html()).not.toMatch(/hidden\.staff|พนักงานฝ่ายอื่น/);
  });

});
