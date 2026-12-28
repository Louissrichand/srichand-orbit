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

  /* แก้งานอื่น / มีคนเพิ่มงาน จากที่อื่น — ทางเดียวกับข้อมูลซิงก์เข้า (commit → วาดทั้งหน้า) แล้วรายงานสภาพช่องที่โฟกัส */
  const fromElsewhere = (page, how) => page.evaluate((how) => {
    const S = window.Store, el = document.activeElement, open = window.Orbit.state.openTaskId;
    if (how === 'add') S.createTask({ name: 'งานจากคนอื่น' }, 'p_launch', S.project('p_launch').sections[1].id);
    else {
      const other = S.db.tasks.find((t) => t.id !== open && !t.parentId && !t.completed && S.projectsOfTask(t.id).some((x) => x.project.id === 'p_launch'));
      S.updateTask(other.id, { name: other.name + ' ·' });
    }
    const now = document.activeElement;
    return { same: now === el && el.isConnected, value: now.value, a: now.selectionStart, b: now.selectionEnd };
  }, how);
  const named = (page, name) => page.evaluate((n) => window.Store.db.tasks.filter((t) => t.name === n).length, name);
  const caret = (page, a, b) => page.evaluate(([a, b]) => document.activeElement.setSelectionRange(a, b), [a, b]);
  const goView = async (page, view, ready) => {
    await page.evaluate((v) => { window.location.hash = '#/project/p_launch/' + v; }, view);
    await expect(page.locator(ready).first()).toBeVisible();
  };
  const secIds = (page) => page.evaluate(() => window.Store.project('p_launch').sections.map((s) => s.id));
  const inSec = (page, sec) => page.evaluate((s) => window.Store.tasksInSection('p_launch', s).map((x) => x.task.name), sec);

  test('บอร์ด "+ เพิ่มงาน" ท้ายคอลัมน์: วาดใหม่แล้วช่องเดิม ข้อความ เคอร์เซอร์ โฟกัสอยู่ครบ ไม่สร้างงานเอง · ออกจากช่อง/Enter ได้งานเดียว · Esc ไม่สร้าง', async ({ page }) => {
    await goView(page, 'board', '.board .card');
    const [sec] = await secIds(page);
    const btn = page.locator('.board [data-act="inline-add"][data-section="' + sec + '"]');
    const inp = page.locator('.board .inline-add-input');
    await btn.click();
    expect(await renderNow(page)).toEqual({ same: true, value: '', a: 0, b: 0 });           // เพิ่งเปิดช่อง ยังไม่พิมพ์
    await page.keyboard.type('งานค้าง พรุ่งนี้');
    await caret(page, 2, 4);
    const kept = { same: true, value: 'งานค้าง พรุ่งนี้', a: 2, b: 4 };
    expect(await renderNow(page)).toEqual(kept);
    expect(await fromElsewhere(page)).toEqual(kept);
    expect(await fromElsewhere(page, 'add')).toEqual(kept);
    await expect(inp).toHaveCount(1);
    await expect(btn).toBeHidden();                                                          // ปุ่มไม่โผล่ซ้อนช่องพิมพ์
    await expect(page.locator('.board .inline-add-hint')).toBeVisible();                     // ตัวอย่าง "ส่งวันไหน" ยังอยู่
    expect(await named(page, 'งานค้าง')).toBe(0);

    /* ออกจากช่อง = บันทึกตามเดิม งานเดียว ลงท้ายคอลัมน์เดิม */
    await page.evaluate(() => document.activeElement.blur());
    expect(await named(page, 'งานค้าง')).toBe(1);
    expect((await inSec(page, sec)).pop()).toBe('งานค้าง');
    await expect(inp).toHaveCount(0);
    await expect(btn).toBeVisible();

    /* Enter หลังวาดใหม่ = งานเดียว แล้วช่องว่างเปิดต่อช่องเดียว · Esc ปิดจริง */
    await btn.click();
    await page.keyboard.type('งานสอง');
    expect((await renderNow(page)).same).toBe(true);
    await page.keyboard.press('Enter');
    await expect(inp).toHaveCount(1);
    await expect(inp).toBeFocused();
    await expect(inp).toHaveValue('');
    expect(await named(page, 'งานสอง')).toBe(1);
    await page.keyboard.type('ไม่เอาแล้ว');
    expect((await renderNow(page)).same).toBe(true);
    await page.keyboard.press('Escape');
    await expect(inp).toHaveCount(0);
    await expect(btn).toBeFocused();
    await page.evaluate(() => window.Orbit.render());
    await expect(inp).toHaveCount(0);
    expect(await named(page, 'ไม่เอาแล้ว')).toBe(0);
  });

  test('บอร์ด + บนหัวคอลัมน์: วาดใหม่แล้วช่องเดิม ข้อความ เคอร์เซอร์ โฟกัสอยู่ครบ · ข้อความค้างที่ไม่ได้โฟกัสก็ไม่หาย · Enter ขึ้นบนสุดตามลำดับ', async ({ page }) => {
    await goView(page, 'board', '.board .card');
    const [sec] = await secIds(page);
    const btn = page.locator('.board [data-act="inline-add-top"][data-section="' + sec + '"]');
    const box = page.locator('.board .top-add');
    const inp = box.locator('input');
    await btn.click();
    expect(await renderNow(page)).toEqual({ same: true, value: '', a: 0, b: 0 });
    await page.keyboard.type('หัวคอลัมน์');
    await caret(page, 1, 3);
    const kept = { same: true, value: 'หัวคอลัมน์', a: 1, b: 3 };
    expect(await renderNow(page)).toEqual(kept);
    expect(await fromElsewhere(page)).toEqual(kept);
    expect(await fromElsewhere(page, 'add')).toEqual(kept);
    await expect(box).toHaveCount(1);
    expect(await page.evaluate(() => document.querySelector('.board .top-add').previousElementSibling)).toBeNull();   // ยังอยู่บนสุดของคอลัมน์

    /* ออกจากช่องทั้งที่มีข้อความ = ช่องยังเปิดค้าง (พฤติกรรมเดิม) วาดใหม่แล้วไม่หายและไม่แย่งโฟกัส */
    await page.evaluate(() => { document.activeElement.blur(); window.Orbit.render(); });
    await expect(inp).toHaveValue('หัวคอลัมน์');
    await expect(inp).not.toBeFocused();
    expect(await named(page, 'หัวคอลัมน์')).toBe(0);

    /* พิมพ์ต่อสองงาน มีวาดใหม่คั่น — งานที่สองอยู่ใต้งานแรก */
    await inp.focus();
    await page.keyboard.press('Enter');
    await expect(inp).toHaveCount(1);
    await expect(inp).toBeFocused();
    await page.keyboard.type('งานถัดไป');
    expect((await renderNow(page)).same).toBe(true);
    await page.keyboard.press('Enter');
    expect((await inSec(page, sec)).slice(0, 2)).toEqual(['หัวคอลัมน์', 'งานถัดไป']);
    await expect(inp).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    await page.evaluate(() => window.Orbit.render());
    await expect(box).toHaveCount(0);
  });

  test('ช่องเพิ่มงานในรายการและแกนต์: มีคนเพิ่มงานจากที่อื่น (จำนวนแถวเปลี่ยน = วาดใหม่ทั้งหน้า) ช่องยังอยู่ครบ ไม่สร้างงานเอง', async ({ page }) => {
    const [sec] = await secIds(page);
    for (const [view, act] of [['list', 'inline-add'], ['list', 'inline-add-top'], ['gantt', 'inline-add']]) {
      await goView(page, view, view === 'list' ? '#view .tr' : '#view .g-addbtn');
      await page.locator('#view [data-act="' + act + '"][data-section="' + sec + '"]').first().click();
      await page.keyboard.type('พิมพ์ค้าง');
      await caret(page, 2, 5);
      const kept = { same: true, value: 'พิมพ์ค้าง', a: 2, b: 5 };
      expect(await fromElsewhere(page, 'add'), view + ' ' + act).toEqual(kept);
      expect(await fromElsewhere(page), view + ' ' + act).toEqual(kept);
      await expect(page.locator('#view .inline-add-input')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(page.locator('#view .inline-add-input')).toHaveCount(0);
      expect(await named(page, 'พิมพ์ค้าง')).toBe(0);
    }
  });

  test('ชื่องานในแผงงาน: วาดใหม่แล้วช่องเดิม ข้อความ เคอร์เซอร์ โฟกัสอยู่ครบ ยังไม่บันทึกจนออกจากช่อง · ส่วนอื่นของแผงวาดใหม่ตามปกติ', async ({ page }) => {
    await page.locator('#view .tr[data-id] .td-name').first().click();
    const ti = page.locator('#drawer .dw-title');
    await expect(ti).toBeVisible();
    const id = await page.evaluate(() => window.Orbit.state.openTaskId);
    const nameOf = () => page.evaluate((i) => window.Store.task(i).name, id);
    const old = await nameOf();

    /* โฟกัสอยู่แต่ยังไม่แก้ แล้วคนอื่นเปลี่ยนชื่อ = เห็นชื่อใหม่ */
    await ti.focus();
    await page.evaluate((i) => window.Store.updateTask(i, { name: 'ชื่อจากคนอื่น' }), id);
    await expect(ti).toBeFocused();
    await expect(ti).toHaveValue('ชื่อจากคนอื่น');

    await page.keyboard.press('Control+a');
    await page.keyboard.type('ชื่อที่กำลังพิมพ์');
    await caret(page, 4, 7);
    const kept = { same: true, value: 'ชื่อที่กำลังพิมพ์', a: 4, b: 7 };
    expect(await renderNow(page)).toEqual(kept);
    expect(await fromElsewhere(page)).toEqual(kept);
    expect(await nameOf()).toBe('ชื่อจากคนอื่น');                         // ยังไม่ออกจากช่อง = ยังไม่บันทึก

    /* ส่วนอื่นของแผงยังวาดใหม่ · คนอื่นแก้งานเดียวกันระหว่างพิมพ์ ข้อความที่พิมพ์ไม่ถูกทับ */
    await page.evaluate(([i, n]) => window.Store.updateTask(i, { name: n }), [id, old]);
    await expect(page.locator('#drawer .dw-mini-name')).toHaveText(old);
    await expect(page.locator('#drawer .dw-title')).toHaveCount(1);
    await expect(page.locator('#drawer .dw-head')).toHaveCount(1);
    await expect(page.locator('#drawer .dw-foot')).toHaveCount(1);
    await expect(ti).toBeFocused();
    await expect(ti).toHaveValue('ชื่อที่กำลังพิมพ์');

    /* พิมพ์ต่อตรงที่ค้าง แล้วออกจากช่อง = บันทึกข้อความเต็ม */
    await page.keyboard.type('x');
    await expect(ti).toHaveValue('ชื่อxกำลังพิมพ์');
    await page.evaluate(() => document.activeElement.blur());
    await expect.poll(nameOf).toBe('ชื่อxกำลังพิมพ์');
    await expect(ti).toHaveValue('ชื่อxกำลังพิมพ์');

    /* เปิดงานอื่น = ช่องของงานใหม่ ไม่มีข้อความเก่าติดไป */
    await ti.focus();
    const other = await page.evaluate((i) => [...document.querySelectorAll('#view .tr[data-id]')].map((r) => r.dataset.id).find((x) => x !== i), id);
    await page.locator('#view .tr[data-id="' + other + '"] .td-name').first().click();
    await expect(ti).toHaveValue(await page.evaluate((i) => window.Store.task(i).name, other));
  });

  /* เปิดงานจากแถวในรายการทีละงาน (ประวัติเบราว์เซอร์: งานแรก → งานที่สอง) */
  const openInTurn = async (page, ids) => {
    for (const id of ids) {
      await page.locator('#view .tr[data-id="' + id + '"] .td-name').first().click();
      await expect.poll(() => page.evaluate(() => window.Orbit.state.openTaskId)).toBe(id);
      await expect(page.locator('#drawer')).toHaveAttribute('data-task', id);
    }
  };
  const rowIds = (page, n) => page.evaluate((n) => [...document.querySelectorAll('#view .tr[data-id]:not(.sub)')].map((r) => r.dataset.id).slice(0, n), n);
  const backTo = async (page, id) => {
    await page.goBack();
    await expect.poll(() => page.evaluate(() => window.Orbit.state.openTaskId)).toBe(id);
  };

  test('แผงงาน: พิมพ์ชื่องาน B แล้วกดย้อนกลับไปงาน A — ชื่อลงงาน B ไม่ทับงาน A · ช่องฟิลด์ก็เหมือนกัน', async ({ page }) => {
    const [a, b] = await rowIds(page, 2);
    const names = () => page.evaluate((x) => x.map((i) => window.Store.task(i).name), [a, b]);
    const [aName] = await names();
    const ti = page.locator('#drawer .dw-title');

    await openInTurn(page, [a, b]);
    await ti.focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('ชื่อใหม่ของบี');
    await backTo(page, a);
    await expect(ti).toHaveValue(aName);
    expect(await names()).toEqual([aName, 'ชื่อใหม่ของบี']);
    await page.evaluate(() => { document.activeElement.blur(); window.Orbit.render(); });
    expect(await names()).toEqual([aName, 'ชื่อใหม่ของบี']);

    /* ฟิลด์ตัวเลขของงาน — ผ่านตัวจัดการ change เดียวกัน */
    const budget = () => page.evaluate((x) => x.map((i) => window.Store.fieldValue(i, 'f_budget')), [a, b]);
    const [aBudget] = await budget();
    await openInTurn(page, [b]);
    const more = page.locator('#drawer [data-act="dw-more-fields"]');
    if (await more.count()) await more.first().click();
    const num = page.locator('#drawer [data-act="edit-field"][data-field="f_budget"]');
    await num.fill('98765');
    await backTo(page, a);
    expect(await budget()).toEqual([aBudget, 98765]);

    /* ย้อนกลับจนแผงปิด แล้วเปิดงานอื่น — ข้อความที่ค้างในแผงที่ปิดไปต้องไม่ไปลงงานที่เปิดทีหลัง */
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/list'; });
    await expect.poll(() => page.evaluate(() => window.Orbit.state.openTaskId)).toBeNull();
    await openInTurn(page, [b]);
    await ti.focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('ค้างในแผงที่ปิด');
    await page.goBack();
    await expect.poll(() => page.evaluate(() => window.Orbit.state.openTaskId)).toBeNull();
    await page.evaluate((i) => { window.location.hash = '#/project/p_launch/list/' + i; }, a);
    await expect.poll(() => page.evaluate(() => window.Orbit.state.openTaskId)).toBe(a);
    expect((await names())[0]).toBe(aName);
    await expect(ti).toHaveValue(aName);
  });

  test('ตัวเลือกวันที่และหน้าต่างลำดับก่อนหลังของงาน B: แก้แล้วลงงาน B แม้แผงงานเปิดงาน A อยู่', async ({ page }) => {
    const [a, b] = await rowIds(page, 2);
    await page.evaluate((x) => x.forEach((i) => window.Store.updateTask(i, { recur: { freq: 'daily', interval: 1, days: [] } })), [a, b]);
    const recur = () => page.evaluate((x) => x.map((i) => window.Store.task(i).recur.interval), [a, b]);

    /* ทำซ้ำทุกกี่รอบ — พิมพ์ในตัวเลือกวันที่ของ B แล้วกดย้อนกลับ ตัวเลือกยังเปิดอยู่ */
    await openInTurn(page, [a, b]);
    await page.locator('#drawer [data-act="dp-open"]').first().click();
    await page.locator('.dp-pop [data-dpo="recur"]').click();
    await page.locator('.dp-pop [data-act="edit-recur-n"]').fill('5');
    await backTo(page, a);
    await page.evaluate(() => document.activeElement.blur());
    expect(await recur()).toEqual([1, 5]);
    await page.keyboard.press('Escape');

    /* ลำดับก่อนหลังของ B เปิดจากเมนูของแถว ขณะแผงงานเปิดงาน A */
    const [owner, blocker, other] = await page.evaluate(() => {
      const S = window.Store;
      const ids = [...document.querySelectorAll('#view .tr[data-id]:not(.sub)')].map((r) => r.dataset.id);
      const own = ids.find((i) => (S.task(i).dependsOn || []).length);
      return [own, S.task(own).dependsOn[0].id, ids.find((i) => i !== own && !(S.task(i).dependsOn || []).length)];
    });
    const types = () => page.evaluate((x) => x.map((i) => (window.Store.task(i).dependsOn || []).map((d) => [d.id, d.type])), [owner, other]);
    const before = await types();
    await openInTurn(page, [other]);
    await page.locator('#view .tr[data-id="' + owner + '"] .td-name').first().click({ button: 'right' });
    await page.locator('.pop [data-act="dep-open"]').click();
    await page.locator('#modal .dep-sel[data-id="' + owner + '"][data-blocker="' + blocker + '"]').selectOption('SS');
    expect(await types()).toEqual([before[0].map((d) => (d[0] === blocker ? [blocker, 'SS'] : d)), before[1]]);
  });

  test('ปุ่ม "+ เพิ่มงาน" บนแถบเครื่องมือ (รายการ/บอร์ด): วาดใหม่แล้วแถวเดิม ข้อความ เคอร์เซอร์ โฟกัสอยู่ครบ ไม่สร้างงานเอง · Enter/ออกจากช่องได้งานเดียวบนสุด · Esc ไม่สร้าง', async ({ page }) => {
    const [sec] = await secIds(page);
    for (const view of ['list', 'board']) {
      const typed = 'พิมพ์ค้างใน ' + view;
      await goView(page, view, view === 'list' ? '#view .tr' : '.board .card');
      const row = page.locator('#view .tr-new');
      const inp = row.locator('input');
      const above = () => page.evaluate(() => { const n = document.querySelector('#view .tr-new').nextElementSibling; return n && n.dataset.id; });
      await page.locator('[data-act="quick-add"]').first().click();
      await expect(inp).toBeFocused();
      const first = await above();
      expect(await renderNow(page), view).toEqual({ same: true, value: '', a: 0, b: 0 });
      await page.keyboard.type(typed);
      await caret(page, 2, 5);
      const kept = { same: true, value: typed, a: 2, b: 5 };
      expect(await renderNow(page), view).toEqual(kept);
      expect(await fromElsewhere(page), view).toEqual(kept);
      expect(await fromElsewhere(page, 'add'), view).toEqual(kept);
      await expect(row).toHaveCount(1);
      expect(await above(), view).toBe(first);                               // ยังอยู่เหนืองานเดิม
      expect(await named(page, typed)).toBe(0);

      /* Enter = งานเดียวบนสุดของเซกชัน แล้วแถวว่างเปิดต่อใต้งานนั้น */
      await page.keyboard.press('Enter');
      expect(await named(page, typed)).toBe(1);
      expect((await inSec(page, sec))[0]).toBe(typed);
      await expect(row).toHaveCount(1);
      await expect(inp).toBeFocused();
      await expect(inp).toHaveValue('');

      /* แถวที่เปิดต่อ (ใต้งานล่าสุด) ก็อยู่ครบ · ออกจากช่อง = บันทึกตามเดิม งานเดียว ลำดับเดิม */
      await page.keyboard.type(typed + ' สอง');
      expect((await fromElsewhere(page)).same, view).toBe(true);
      await page.evaluate(() => document.activeElement.blur());
      expect(await named(page, typed + ' สอง')).toBe(1);
      expect((await inSec(page, sec)).slice(0, 2)).toEqual([typed, typed + ' สอง']);
      await expect(row).toHaveCount(0);

      /* Esc หลังวาดใหม่ = ปิดจริง ไม่ถูกเปิดคืน ไม่สร้างงาน */
      await page.locator('[data-act="quick-add"]').first().click();
      await page.keyboard.type('ไม่เอาแล้ว');
      expect((await renderNow(page)).same, view).toBe(true);
      await page.keyboard.press('Escape');
      await expect(row).toHaveCount(0);
      await page.evaluate(() => window.Orbit.render());
      await expect(row).toHaveCount(0);
      expect(await named(page, 'ไม่เอาแล้ว')).toBe(0);
    }
  });

  test('แถวเพิ่มงานบนแถบเครื่องมือ: งานที่อ้างถูกลบหรือย้ายเซกชันระหว่างพิมพ์ — แถวกับข้อความยังอยู่ งานลงเซกชันเดิมบนสุด', async ({ page }) => {
    const [sec, sec2] = await secIds(page);
    for (const how of ['ลบ', 'ย้าย']) {
      await goView(page, 'list', '#view .tr');
      await page.locator('[data-act="quick-add"]').first().click();
      await page.keyboard.type('งานหลัง' + how);
      const same = await page.evaluate(([how, sec2]) => {
        const S = window.Store, el = document.activeElement;
        const ref = document.querySelector('#view .tr-new').nextElementSibling.dataset.id;
        if (how === 'ลบ') S.deleteTask(ref); else S.moveTask(ref, 'p_launch', sec2, null);
        return document.activeElement === el && el.isConnected && el.value;
      }, [how, sec2]);
      expect(same).toBe('งานหลัง' + how);
      await page.keyboard.press('Enter');
      expect((await inSec(page, sec))[0]).toBe('งานหลัง' + how);
      await page.keyboard.press('Escape');
    }
  });

  test('งานของฉันแบบรายการ "+ เพิ่มงาน": วาดใหม่แล้วช่องเดิม ข้อความ เคอร์เซอร์ โฟกัสอยู่ครบ ไม่สร้างงานเอง · Enter/ออกจากช่องได้งานเดียว · Esc ไม่สร้าง', async ({ page }) => {
    await page.evaluate(() => { window.Store.mtSetView({ mode: 'list', group: 'sections' }); window.location.hash = '#/mytasks'; });
    const btn = page.locator('.mt-list [data-act="mt-add"]').first();
    await expect(btn).toBeVisible();
    const inp = page.locator('.mt-list .inline-add-input');
    await btn.click();
    expect(await renderNow(page)).toEqual({ same: true, value: '', a: 0, b: 0 });
    await page.keyboard.type('งานของฉันค้าง');
    await caret(page, 3, 6);
    const kept = { same: true, value: 'งานของฉันค้าง', a: 3, b: 6 };
    expect(await renderNow(page)).toEqual(kept);
    expect(await fromElsewhere(page)).toEqual(kept);
    expect(await fromElsewhere(page, 'add')).toEqual(kept);
    await expect(inp).toHaveCount(1);
    await expect(btn).toBeHidden();                                          // ปุ่มไม่โผล่ซ้อนช่องพิมพ์
    expect(await named(page, 'งานของฉันค้าง')).toBe(0);

    /* Enter = งานเดียว แล้วช่องว่างเปิดต่อช่องเดียว */
    await page.keyboard.press('Enter');
    expect(await named(page, 'งานของฉันค้าง')).toBe(1);
    await expect(inp).toHaveCount(1);
    await expect(inp).toBeFocused();
    await expect(inp).toHaveValue('');

    /* ออกจากช่อง = บันทึกตามเดิม งานเดียว */
    await page.keyboard.type('งานที่สอง');
    expect((await renderNow(page)).same).toBe(true);
    await page.evaluate(() => document.activeElement.blur());
    expect(await named(page, 'งานที่สอง')).toBe(1);
    await expect(inp).toHaveCount(0);
    await expect(btn).toBeVisible();

    await btn.click();
    await page.keyboard.type('ไม่เอาแล้ว');
    expect((await renderNow(page)).same).toBe(true);
    await page.keyboard.press('Escape');
    await expect(inp).toHaveCount(0);
    await expect(btn).toBeFocused();
    await page.evaluate(() => window.Orbit.render());
    await expect(inp).toHaveCount(0);
    expect(await named(page, 'ไม่เอาแล้ว')).toBe(0);
  });
});
