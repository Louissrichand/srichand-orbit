/* E2E: หน้าวาดใหม่เบื้องหลัง (ตัวเตือนที่ตั้งเวลาไว้ ข้อมูลซิงก์เข้า) ต้องไม่ทำลายช่องที่คนกำลังพิมพ์
 * โหมดสาธิตในเครื่อง (?demo=1) ไม่ต่อ Microsoft · Orbit.render() = วาดทั้งหน้าแบบเดียวกับที่ commit() เรียก */
'use strict';

const { test, expect } = require('@playwright/test');

const IGNORED = /Failed to load resource|net::ERR_|msal-browser|jsdelivr|^\[Orbit\]/i;

test.describe('วาดใหม่ระหว่างพิมพ์', () => {
  let problems;

  test.beforeEach(async ({ page }) => {
    problems = [];
    page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !IGNORED.test(m.text())) problems.push('console.error: ' + m.text());
    });
    await page.goto('/?demo=1#/project/p_launch/list');
    await expect(page.locator('#view .tr').first()).toBeVisible();
  });

  test.afterEach(async ({ page }) => {
    const logged = await page.evaluate(() => (window.OrbitGuard ? window.OrbitGuard.list() : []));
    expect(logged, 'บันทึกข้อผิดพลาดของแอปต้องว่าง').toEqual([]);
    expect(problems, 'ต้องไม่มี error ในคอนโซล').toEqual([]);
  });

  /* จำช่องที่โฟกัสอยู่ วาดใหม่ แล้วรายงานสภาพ — ทำในจังหวะเดียว ไม่ขึ้นกับความเร็วเครื่อง */
  const renderNow = (page) => page.evaluate(() => {
    const el = document.activeElement;
    window.Orbit.render();
    const now = document.activeElement;
    return { same: now === el && el.isConnected, value: now.value, a: now.selectionStart, b: now.selectionEnd };
  });

  test('ช่องค้นหาด้านบน: ช่องเดิม ข้อความ เคอร์เซอร์ โฟกัสอยู่ครบ · ส่วนอื่นของแถบบนยังวาดใหม่ · ย้อนกลับแล้วช่องว่าง', async ({ page }) => {
    const box = page.locator('#searchInput');
    await box.focus();
    expect(await renderNow(page)).toEqual({ same: true, value: '', a: 0, b: 0 });

    /* เพิ่งพิมพ์ ยังไม่ทันค้น (หน่วง 200 ms) แล้วหน้าวาดใหม่พอดี */
    const mid = await page.evaluate(() => {
      const si = document.getElementById('searchInput');
      si.value = 'ถ่ายภาพ';
      si.setSelectionRange(2, 4);
      si.dispatchEvent(new Event('input', { bubbles: true }));
      window.Orbit.render();
      return { same: document.activeElement === si && si.isConnected, value: si.value, a: si.selectionStart, b: si.selectionEnd };
    });
    expect(mid).toEqual({ same: true, value: 'ถ่ายภาพ', a: 2, b: 4 });

    /* ค้นแล้ว (อยู่หน้าค้นหา) วาดใหม่ซ้ำ — พิมพ์ต่อกลางคำได้ */
    await expect.poll(() => page.evaluate(() => window.Orbit.state.route.q)).toBe('ถ่ายภาพ');
    expect(await renderNow(page)).toEqual({ same: true, value: 'ถ่ายภาพ', a: 2, b: 4 });
    await page.keyboard.type('x');
    await expect(box).toHaveValue('ถ่xภาพ');                             // แทนที่ข้อความที่เลือกไว้ ณ ตำแหน่งเดิม

    await expect.poll(() => page.evaluate(() => window.Orbit.state.route.q)).toBe('ถ่xภาพ');   // ค้นเสร็จก่อนค่อยเปลี่ยนหน้า

    /* แถบบนยังเป็นของหน้าปัจจุบัน ไม่มีช่องค้นหาซ้ำ */
    await expect(page.locator('#topbar #searchInput')).toHaveCount(1);
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/board'; });
    await expect(page.locator('#topbar .tb-tabs')).toHaveCount(1);
    await expect(page.locator('#topbar #searchInput')).toHaveCount(1);
    await expect(box).toHaveValue('');                                  // เปลี่ยนหน้าแล้ว คำค้นเก่าไม่ค้างในช่อง
  });

  test('แถวเพิ่มงานย่อย: วาดใหม่แล้วแถว ข้อความ เคอร์เซอร์ วัน คน โฟกัสอยู่ครบ (รวมตอนปฏิทินเปิด) · Enter ได้งานเดียวค่าครบ · Esc ไม่สร้างงาน', async ({ page }) => {
    const pid = await page.evaluate(() => [...document.querySelectorAll('#view .tr[data-id]')]
      .map((r) => r.dataset.id).find((id) => window.Store.subtasks(id).length));
    await page.locator('#view .tr[data-id="' + pid + '"] .td-name').first().click();
    await page.locator('#drawer .sub-add-ph').click();
    const row = page.locator('#drawer .sub-new');
    const inp = row.locator('input');
    await expect(inp).toBeFocused();
    expect(await renderNow(page)).toEqual({ same: true, value: '', a: 0, b: 0 });      // เพิ่งเปิดแถว ยังไม่พิมพ์
    await expect(page.locator('#drawer .sub-add-ph')).toBeHidden();                    // ไม่มีแถวชวนเพิ่มซ้อน

    await inp.fill('งานย่อยค้างไว้');
    await page.evaluate(() => document.activeElement.setSelectionRange(3, 5));
    expect(await renderNow(page)).toEqual({ same: true, value: 'งานย่อยค้างไว้', a: 3, b: 5 });

    /* ปฏิทินเปิดค้างอยู่ตอนวาดใหม่ — เลือกวันต่อได้ และวันลงแถวเดิม */
    const [start, due] = await page.evaluate(() => [window.Store.addDays(window.Store.today(), 1), window.Store.addDays(window.Store.today(), 3)]);
    await row.locator('[data-act="sub-new-due"]').click();
    await page.evaluate(() => window.Orbit.render());
    await page.locator('.dp-pop input[data-dpi="start"]').click();
    await page.locator('.dp-pop [data-dpd="' + start + '"]').first().click();
    await page.locator('.dp-pop [data-dpd="' + due + '"]').first().click();
    await page.keyboard.press('Escape');
    await expect(inp).toBeFocused();
    await row.locator('[data-act="sub-new-who"]').click();
    await page.evaluate(() => window.Orbit.render());
    const pick = page.locator('.pop [data-act="sub-new-who-set"][data-user]:not([data-user=""])').first();
    const who = await pick.getAttribute('data-user');
    await pick.click();
    await expect(inp).toBeFocused();

    /* การแก้งานอื่นจริง ๆ (ทางเดียวกับข้อมูลซิงก์เข้า/ตัวเตือน) */
    await page.evaluate(([p]) => {
      const other = window.Store.db.tasks.find((t) => t.id !== p && !t.parentId && !t.completed);
      window.Store.updateTask(other.id, { name: other.name + ' ·' });
    }, [pid]);
    await expect(inp).toBeFocused();
    await expect(inp).toHaveValue('งานย่อยค้างไว้');
    await expect(row.locator('[data-act="sub-new-due"]')).toHaveClass(/\bon\b/);
    await expect(row.locator('[data-act="sub-new-who"]')).toHaveClass(/\bon\b/);

    await inp.press('Enter');
    const made = () => page.evaluate(([p]) => window.Store.subtasks(p).filter((x) => x.name === 'งานย่อยค้างไว้')
      .map((s) => [s.startOn, s.dueOn, s.assigneeId]), [pid]);
    await expect.poll(made).toEqual([[start, due, who]]);

    /* แถวใหม่ที่เปิดต่อเป็นแถวว่าง วาดใหม่แล้วยังอยู่ · Esc ปิดจริง ไม่ถูกเปิดคืนและไม่สร้างงาน */
    await expect(inp).toBeFocused();
    await expect(inp).toHaveValue('');
    const n = await page.evaluate(([p]) => window.Store.subtasks(p).length, [pid]);
    await inp.fill('ไม่เอาแล้ว');
    expect((await renderNow(page)).same).toBe(true);
    await page.keyboard.press('Escape');
    await expect(row).toHaveCount(0);
    await page.evaluate(() => window.Orbit.render());
    await expect(row).toHaveCount(0);
    await expect(page.locator('#drawer .sub-add-ph')).toBeVisible();
    expect(await page.evaluate(([p]) => window.Store.subtasks(p).length, [pid])).toBe(n);
  });
});
