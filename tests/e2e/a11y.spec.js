/* E2E การเข้าถึง (WCAG 2.2 AA) ด้วยคีย์บอร์ดจริงของ Playwright — โหมดสาธิตในเครื่อง (?demo=1) ไม่ต่อ Microsoft
 * Tab ย้ายโฟกัสได้ + คอร์ด Tab+ปุ่มยังใช้ได้ · หน้าต่างกักและคืนโฟกัส · ตัวเลือกวันที่ใช้คีย์บอร์ดได้และคืนโฟกัสให้เซลล์ */
'use strict';

const { test, expect } = require('@playwright/test');

const IGNORED = /Failed to load resource|net::ERR_|msal-browser|jsdelivr|^\[Orbit\]/i;

test.describe('a11y', () => {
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

  const active = (page) => page.evaluate(() => {
    const a = document.activeElement;
    return a ? (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 40) + '|' + a.className : '';
  });

  test('Tab เปล่า ๆ ย้ายโฟกัส · Tab+O ยังพับแถบข้าง และโฟกัสกลับที่เดิม', async ({ page }) => {
    await page.locator('.tb-tab.active').focus();
    const before = await active(page);
    await page.keyboard.press('Tab');
    expect(await active(page), 'Tab ต้องย้ายโฟกัสไปตัวถัดไป').not.toBe(before);

    await page.locator('.tb-tab.active').focus();
    const collapsed = () => page.evaluate(() => document.body.classList.contains('sb-collapsed'));
    const was = await collapsed();
    await page.keyboard.down('Tab');
    await page.keyboard.press('o');
    await page.keyboard.up('Tab');
    expect(await collapsed(), 'Tab+O พับ/กางแถบข้าง').toBe(!was);
    expect(await active(page), 'คอร์ดคืนโฟกัสที่เดิม').toBe(before);
    await page.keyboard.down('Tab');
    await page.keyboard.press('o');
    await page.keyboard.up('Tab');
    expect(await collapsed()).toBe(was);
  });

  test('หน้าต่าง: Tab วนอยู่ข้างใน มีชื่อจากหัวข้อ Esc ปิดแล้วโฟกัสกลับปุ่มเดิม', async ({ page }) => {
    await page.locator('.tb-tab.active').focus();
    const before = await active(page);
    await page.keyboard.press('Control+/');
    const modal = page.locator('#modal');
    await expect(page.locator('#modalBackdrop.open')).toBeVisible();
    await expect(modal).toHaveAttribute('aria-labelledby', /.+/);
    /* ด้านหลังซ่อนจากโปรแกรมอ่านหน้าจอด้วย aria-hidden — ไม่ใช่ inert ที่ .app (คำนวณสไตล์ใหม่ทั้งหน้า ~0.5 วินาทีที่ 2,000 งาน) */
    expect(await page.evaluate(() => document.querySelector('.app').getAttribute('aria-hidden'))).toBe('true');
    expect(await page.evaluate(() => document.querySelector('.app').hasAttribute('inert') || document.getElementById('view').hasAttribute('inert'))).toBe(false);
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.getElementById('modal').contains(document.activeElement))).toBe(true);
    }
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await page.evaluate(() => document.getElementById('modal').contains(document.activeElement))).toBe(true);
    }
    /* คีย์ลัด / (ไปช่องค้นหา) ต้องไม่ดึงโฟกัสออกไปช่องค้นหาด้านหลังที่ aria-hidden อยู่ */
    const hash = await page.evaluate(() => location.hash);
    await page.keyboard.press('/');
    expect(await page.evaluate(() => document.getElementById('modal').contains(document.activeElement)), '/ ตอนหน้าต่างเปิด โฟกัสต้องอยู่ในหน้าต่าง').toBe(true);
    expect(await page.evaluate(() => document.activeElement.id)).not.toBe('searchInput');
    expect(await page.evaluate(() => location.hash)).toBe(hash);
    await page.keyboard.press('Escape');
    await expect(page.locator('#modalBackdrop.open')).toHaveCount(0);
    expect(await page.evaluate(() => document.querySelector('.app').hasAttribute('aria-hidden'))).toBe(false);
    await expect.poll(() => active(page)).toBe(before);
  });

  test('เมนูลอยในหน้าต่าง: Esc คืนโฟกัสให้ปุ่มในหน้าต่าง · Enter ตอนโฟกัสอยู่ที่ body ไม่กดปุ่มหลัก (ใช้เทมเพลตไม่สร้างโปรเจกต์เอง)', async ({ page }) => {
    const count = () => page.evaluate(() => window.Store.db.projects.length);
    const before = await count();
    await page.evaluate(() => document.querySelector('[data-act="new-project"]').click());
    /* ธ.ค. 2026 — สร้างโปรเจกต์เปิดที่โปรเจกต์เปล่า เทมเพลตอยู่ที่ "ใช้เทมเพลต" บนแถบบน */
    await page.locator('#modal .np-modes [data-act="np-step"][data-v="gallery"]').click();
    await page.locator('#modal [data-act="pt-pick"]').first().click();
    const field = page.locator('#modal [data-act="dp-field"]');
    await expect(field).toBeVisible();
    await expect(page.locator('#ptuName')).toBeFocused();               // โฟกัสแรกของหน้าต่างมาถึงก่อน
    await field.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.dp-pop')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.dp-pop')).toHaveCount(0);
    await expect(page.locator('#modalBackdrop.open'), 'Esc ปิดแค่ตัวเลือกวันที่ ไม่ปิดหน้าต่าง').toBeVisible();
    await expect.poll(() => page.evaluate(() => document.activeElement.getAttribute('data-act'))).toBe('dp-field');
    await page.keyboard.press('Enter');                                  // ปุ่มช่องวันที่ = เปิดตัวเลือกวันที่อีกครั้ง ไม่ใช่ "สร้างโปรเจกต์"
    await expect(page.locator('.dp-pop')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.dp-pop')).toHaveCount(0);
    /* โฟกัสหลุดไป body (เช่นปุ่มที่เปิดเมนูถูกวาดใหม่) — Enter ต้องไม่ไปกดปุ่มหลักของหน้าต่าง */
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    await expect(page.locator('#modalBackdrop.open')).toBeVisible();
    expect(await count()).toBe(before);
    await page.keyboard.press('Escape');
    await expect(page.locator('#modalBackdrop.open')).toHaveCount(0);
  });

  test('เมนู ⋯ ของงาน → ลำดับก่อนหลัง… → Esc: โฟกัสกลับปุ่ม ⋯ ของแผงงาน (ทั้งคีย์บอร์ดและเมาส์)', async ({ page }) => {
    await page.locator('#view .tr[data-id] .nm-btn').first().focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#drawer.open')).toBeVisible();
    const menuBtn = page.locator('#drawer [data-act="task-menu"]');
    const act = () => page.evaluate(() => document.activeElement.getAttribute('data-act') || document.activeElement.tagName);
    /* คีย์บอร์ด */
    await menuBtn.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.task-menu-pop')).toBeVisible();
    await page.locator('.task-menu-pop [data-act="dep-open"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#modalBackdrop.open')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#modalBackdrop.open')).toHaveCount(0);
    await expect.poll(act).toBe('task-menu');
    /* เมาส์ */
    await menuBtn.click();
    await page.locator('.task-menu-pop [data-act="dep-open"]').click();
    await expect(page.locator('#modalBackdrop.open')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#modalBackdrop.open')).toHaveCount(0);
    await expect.poll(act).toBe('task-menu');
    await page.keyboard.press('Escape');                                 // ปิดแผงงาน
  });

  test('วางหลายบรรทัดในช่องเพิ่มงาน → หน้าต่างถาม → Esc: โฟกัสกลับปุ่ม "เพิ่มงาน" ของเซกชัน ไม่ค้างที่ body', async ({ page }) => {
    const add = page.locator('#view [data-act="inline-add"]').first();
    const sec = await add.getAttribute('data-section');
    await add.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#view .inline-add-input')).toBeFocused();
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData('text/plain', 'งานวาง 1\nงานวาง 2');
      document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await expect(page.locator('#modalBackdrop.open')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#modalBackdrop.open')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => {
      const a = document.activeElement;
      return (a.getAttribute('data-act') || a.tagName) + ':' + (a.getAttribute('data-section') || '');
    })).toBe('inline-add:' + sec);
  });

  test('ตั้งค่า: เปิดแล้วโฟกัสที่แท็บที่เปิดอยู่ ไม่ใช่ช่องวันหยุดที่ถูกเลือกข้อความทั้งหมด', async ({ page }) => {
    await page.locator('#sidebar [data-act="open-settings"]').first().focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#modalBackdrop.open')).toBeVisible();
    await expect.poll(() => page.evaluate(() => {
      const a = document.activeElement;
      return !!(a && a.matches('#modal .prj-tabs > button.on'));
    })).toBe(true);
    const sel = await page.evaluate(() => {
      const t = document.getElementById('setHolidays');
      return t ? { focused: document.activeElement === t, len: t.selectionEnd - t.selectionStart } : null;
    });
    if (sel) expect(sel).toEqual({ focused: false, len: 0 });
    await page.keyboard.press('Escape');
    await expect(page.locator('#modalBackdrop.open')).toHaveCount(0);
  });

  test('หน้าค้นหา: พิมพ์ในช่องค้นหาด้านบนแล้วผลเปลี่ยนตามโดยไม่ต้องกด Enter · ช่องค้นหาไม่ถูกสร้างใหม่ระหว่างพิมพ์', async ({ page }) => {
    await page.goto('/?demo=1#/search');
    const box = page.locator('#searchInput');
    await box.focus();
    await page.evaluate(() => { window.__si = document.getElementById('searchInput'); });
    await page.keyboard.type('ถ่าย', { delay: 60 });
    await expect.poll(() => page.evaluate(() => window.Orbit.state.route.q)).toBe('ถ่าย');
    await expect(page.locator('#view')).toContainText('ถ่าย');
    await page.keyboard.type('ภ', { delay: 60 });
    await expect.poll(() => page.evaluate(() => window.Orbit.state.route.q)).toBe('ถ่ายภ');
    expect(await page.evaluate(() => document.getElementById('searchInput') === window.__si && document.activeElement === window.__si)).toBe(true);
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');                                  // Enter = ค้นทันที
    expect(await page.evaluate(() => window.Orbit.state.route.q)).toBe('ถ่าย');
  });

  test('ตัวเลือกวันที่: เปิดด้วย Enter โฟกัสที่ปุ่มวัน ลูกศร+Enter เลือกวัน Esc คืนโฟกัสให้เซลล์ ไม่เปิดช่องเพิ่มงาน', async ({ page }) => {
    const row = page.locator('#view .tr[data-id]').nth(1);
    const id = await row.getAttribute('data-id');
    await row.locator('.nm-btn').focus();
    await expect(row).toHaveClass(/cursor/);                              // โฟกัสเข้าแถว = เคอร์เซอร์
    const cell = row.locator('[data-cell="due"]');
    await expect(cell).toHaveAttribute('tabindex', '0');
    await cell.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.dp-pop')).toBeVisible();
    expect(await page.evaluate(() => document.activeElement.classList.contains('dp-d'))).toBe(true);
    const before = await page.evaluate((tid) => window.Store.task(tid).dueOn, id);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate((tid) => window.Store.task(tid).dueOn, id)).not.toBe(before);
    await page.keyboard.press('Escape');
    await expect(page.locator('.dp-pop')).toHaveCount(0);
    await expect(page.locator('.tr-new-input')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (document.activeElement.getAttribute('data-cell') || ''))).toBe('due');
  });

  test('ชื่อและบทบาท: ช่องพิมพ์ในแผงงานมีชื่อ แท็บแอปผูกกับ #view ข้อความแจ้งเป็น live region', async ({ page }) => {
    await page.locator('#view .tr[data-id] .nm-btn').first().focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#drawer.open')).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.activeElement.classList.contains('dw-title'))).toBe(true);
    await expect(page.locator('#drawer .dw-title')).toHaveAttribute('aria-label', /.+/);
    await expect(page.locator('#commentInput')).toHaveAttribute('role', 'textbox');
    await expect(page.locator('#commentInput')).toHaveAttribute('aria-label', /.+/);
    await expect(page.locator('#drawer .rte-notes')).toHaveAttribute('aria-label', /.+/);
    await expect(page.locator('#view')).toHaveAttribute('role', 'tabpanel');
    await expect(page.locator('#toast')).toHaveAttribute('aria-live', /polite|assertive/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#drawer.open')).toHaveCount(0);
    /* closeDrawer คืนโฟกัสให้แถวใน setTimeout(0) — ต้องรอ ไม่ใช่เช็กครั้งเดียว (เดิมเช็กทันทีแล้วพังสุ่ม ~2 ใน 5 รอบ) */
    await expect.poll(() => page.evaluate(() => document.activeElement.classList.contains('nm-btn'))).toBe(true);
  });
});
