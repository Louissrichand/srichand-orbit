/* E2E: บั๊กจากรอบไล่หาบั๊กละเอียด (ธ.ค. 2026) — ตกกับโค้ดก่อนรอบนี้ทุกข้อ ยกเว้น "โปรไฟล์: ผู้ดูแลเปลี่ยนแผนก" ที่กันของเดิมไม่ให้พัง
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

  /* ข้อมูลของเพื่อนเข้ามาทั้งก้อน เหมือนตอนซิงก์ */
  const arrive = (page, fn, arg) => page.evaluate(([f, a]) => {
    const d = JSON.parse(window.Store.snapshotJSON());
    new Function('d', 'a', 'return (' + f + ')(d, a)')(d, a);
    window.Store.replaceDb(d);
  }, [String(fn), arg]);

  test('รายละเอียดงาน: เพื่อนแก้ระหว่างที่เคอร์เซอร์อยู่ในช่อง — ไม่ได้พิมพ์ไม่ทับ พิมพ์แล้วข้อความเพื่อนยังอยู่', async ({ page }) => {
    const id = await task1(page, 'งานที่สองคนเขียน');
    const notes = () => page.evaluate((x) => window.Store.task(x).notes || '', id);
    const ed = page.locator('#drawer .rte[data-save="notes"]');
    await row(page, id).locator('.nm-btn').click();
    await ed.click();
    await arrive(page, (d, a) => { d.tasks.find((t) => t.id === a).notes = 'ข้อความเพื่อน'; }, id);
    await expect(ed).toHaveText('ข้อความเพื่อน');
    await page.locator('#drawer .d-title, #drawer [data-act="toggle"]').first().focus();
    expect(await notes()).toBe('ข้อความเพื่อน');

    await ed.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' ต่อของเรา');
    await arrive(page, (d, a) => { d.tasks.find((t) => t.id === a).notes = 'เพื่อนแก้อีกรอบ'; }, id);
    await expect(ed).toHaveText('ข้อความเพื่อน ต่อของเรา');
    await page.keyboard.type(' จบ');
    await page.locator('#topbar').click({ position: { x: 5, y: 5 } });
    await expect.poll(notes).toBe('ข้อความเพื่อน ต่อของเรา จบ');
    expect(await page.evaluate((x) => window.Store.db.stories.filter((s) => s.taskId === x && s.params && s.params.v === 'เพื่อนแก้อีกรอบ').length, id)).toBe(1);
  });

  test('หน้าเอกสารและบรีฟ: เพื่อนแก้ระหว่างที่เคอร์เซอร์อยู่ในช่อง — ไม่ได้พิมพ์ไม่ทับ พิมพ์แล้วข้อความเพื่อนยังอยู่', async ({ page }) => {
    const off = () => page.locator('#topbar').click({ position: { x: 5, y: 5 } });
    const pg = await page.evaluate(() => window.Store.createPage(null, { title: 'หน้าร่วม', body: 'เริ่ม' }).id);
    await page.evaluate((x) => { window.location.hash = '#/pages/' + x; }, pg);
    const body = () => page.evaluate((x) => window.Store.pageLoc(x).page.body, pg);
    const ed = page.locator('#view .rte[data-save="page"]');
    await ed.click();
    await arrive(page, (d, a) => { d.pages.find((x) => x.id === a).body = 'เพื่อนหนึ่ง'; }, pg);
    await expect(ed).toHaveText('เพื่อนหนึ่ง');
    await off();
    expect(await body()).toBe('เพื่อนหนึ่ง');
    await ed.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' เรา');
    await arrive(page, (d, a) => { const x = d.pages.find((y) => y.id === a); x.body = 'เพื่อนสอง'; x.editedBy = 'u_nan'; }, pg);
    await page.keyboard.type(' ต่อ');
    await off();
    await expect.poll(body).toBe('เพื่อนหนึ่ง เรา ต่อ');
    expect(await page.evaluate((x) => window.Store.pageLoc(x).page.versions.some((v) => v.body === 'เพื่อนสอง'), pg)).toBe(true);

    await page.evaluate(() => { window.Store.setBrief('p_launch', 'บรีฟ'); window.location.hash = '#/project/p_launch/overview'; });
    const brief = () => page.evaluate(() => window.Store.project('p_launch').brief);
    const be = page.locator('#view .rte[data-save="brief"]');
    await page.locator('#view [data-act="brief-edit"]').click();
    await be.click();
    await arrive(page, (d) => { d.projects.find((p) => p.id === 'p_launch').brief = 'บรีฟเพื่อน'; });
    await expect(be).toHaveText('บรีฟเพื่อน');
    await off();
    expect(await brief()).toBe('บรีฟเพื่อน');
    await be.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' เรา');
    await arrive(page, (d) => { const p = d.projects.find((x) => x.id === 'p_launch'); p.brief = 'บรีฟเพื่อนสอง'; p.briefBy = 'u_nan'; });
    await off();
    await expect.poll(brief).toBe('บรีฟเพื่อน เรา');
    await expect(page.locator('#toast')).toContainText('ข้อความของเขาเก็บไว้');
    expect(await page.evaluate(() => window.Store.db.pages.filter((x) => x.private && x.owner === 'u_nan' && x.body === 'บรีฟเพื่อนสอง').length)).toBe(1);
  });

  test('แจ้งเตือนบรีฟที่ไม่ได้ใช้ กดแล้วเปิดหน้าส่วนตัวที่เก็บข้อความ', async ({ page }) => {
    await page.evaluate(() => {
      const S = window.Store;
      S.setBrief('p_launch', 'บรีฟของฉันก่อนหน้า');
      S.setBrief('p_launch', 'บรีฟใหม่', '');
      window.location.hash = '#/inbox';
    });
    await page.locator('#view .nrow').filter({ hasText: 'มีคนแก้บรีฟของ' }).click();
    await expect(page.locator('#view .rte[data-save="page"]')).toHaveText('บรีฟของฉันก่อนหน้า');

    /* หน้าของโปรเจกต์ที่ไม่ได้เปิดแท็บ "หน้า" ก็ต้องไปถึง */
    await page.evaluate(() => {
      const S = window.Store, x = S.createPage('p_launch', { title: 'สรุปประชุม', body: 'เนื้อหา' });
      S.db.notifications.push({ id: 'n_pg', userId: S.me().id, actorId: 'u_nan', actorName: 'สมชาย', projectId: 'p_launch', kind: 'mention', read: false, createdAt: new Date().toISOString(),
        route: 'page:' + x.id, key: 'พูดถึงคุณในหน้า “{t}”', params: { t: 'สรุปประชุม' } });
      window.location.hash = '#/inbox';
    });
    await page.locator('#view .nrow').filter({ hasText: 'สรุปประชุม' }).click();
    await expect(page.locator('#view .rte[data-save="page"]')).toHaveText('เนื้อหา');
  });

  test('รายการ: ข้อมูลของเพื่อนเข้ามาระหว่างลากงาน — ปล่อยแล้วหน้าจอยังวาดต่อ', async ({ page }) => {
    const ids = await page.$$eval('#view .tr[data-id]', (x) => x.slice(0, 3).map((e) => e.dataset.id));
    const a = await row(page, ids[0]).boundingBox(), c = await row(page, ids[2]).boundingBox();
    await page.mouse.move(a.x + 200, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + 210, a.y + a.height / 2 + 12, { steps: 3 });
    await page.mouse.move(c.x + 210, c.y + c.height - 3, { steps: 3 });
    await expect(page.locator('#view .dragging')).toHaveCount(1);
    await arrive(page, (d, x) => { d.tasks.find((t) => t.id === x).name = 'เพื่อนเปลี่ยนชื่อ'; }, ids[1]);
    await expect(page.locator('#view .dragging')).toHaveCount(1);
    await page.mouse.move(700, 20, { steps: 2 });
    await page.mouse.up();
    await expect(row(page, ids[1])).toContainText('เพื่อนเปลี่ยนชื่อ');
    await page.evaluate((x) => window.Store.updateTask(x, { name: 'แก้หลังลาก' }), ids[1]);
    await expect(row(page, ids[1])).toContainText('แก้หลังลาก');
  });

  test('เปลี่ยนชื่อการ์ดและคอลัมน์บนบอร์ด: ข้อมูลเข้ามาระหว่างพิมพ์ — ช่องยังเปิด พิมพ์ต่อได้ · Esc แล้วการ์ดลากได้', async ({ page }) => {
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/board'; });
    const card = page.locator('.board .card').nth(1), id = await card.getAttribute('data-id');
    const other = await page.locator('.board .card').nth(2).getAttribute('data-id');
    const change = (n) => arrive(page, (d, a) => { d.tasks.find((t) => t.id === a[0]).name = a[1]; }, [other, n]);
    await card.hover();
    await card.locator('.card-pen').click();
    const inp = page.locator('.board .card .nm input');
    await inp.fill('ชื่อ');
    await change('เพื่อนแก้ 1');
    await expect(page.locator('.board')).toContainText('เพื่อนแก้ 1');
    await expect(inp).toBeFocused();
    await page.keyboard.type('ใหม่');
    await expect(inp).toHaveValue('ชื่อใหม่');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate((x) => window.Store.task(x).name, id)).toBe('ชื่อใหม่');

    /* เปิดช่องแล้วไม่ได้พิมพ์ เพื่อนเปลี่ยนชื่องานเดียวกัน — ไม่เขียนชื่อเก่าทับ */
    await card.hover();
    await card.locator('.card-pen').click();
    await arrive(page, (d, a) => { d.tasks.find((t) => t.id === a).name = 'ชื่อจากเพื่อน'; }, id);
    await expect(inp).toBeFocused();
    await page.locator('#topbar').click({ position: { x: 5, y: 5 } });
    await expect(inp).toHaveCount(0);
    expect(await page.evaluate((x) => window.Store.task(x).name, id)).toBe('ชื่อจากเพื่อน');

    await card.hover();
    await card.locator('.card-pen').click();
    await inp.press('Escape');
    await expect(card).toHaveAttribute('draggable', 'true');

    await page.locator('#view .col-head [data-act="sec-rename-inline"][data-section="s_l2"]').click();
    const col = page.locator('#view .col-head .cell-input');
    await col.fill('คอลัมน์');
    await change('เพื่อนแก้ 2');
    await expect(page.locator('.board')).toContainText('เพื่อนแก้ 2');
    await expect(col).toBeFocused();
    await page.keyboard.type('ใหม่');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.Store.section('p_launch', 's_l2').name)).toBe('คอลัมน์ใหม่');
  });

  test('โปรไฟล์: ผู้ดูแลเปลี่ยนแผนกระหว่างที่หน้าต่างตั้งค่าเปิดอยู่ — บันทึกช่องอื่นไม่ทับแผนก', async ({ page }) => {
    const act = (a, tab) => page.evaluate(([x, t]) => { const b = document.createElement('button'); b.dataset.act = x; if (t) b.dataset.tab = t; document.body.appendChild(b); b.click(); b.remove(); }, [a, tab]);
    await act('open-settings', 'profile');
    await page.locator('#modal [data-act="open-settings"][data-tab="general"]').click();
    await page.locator('#modal [data-act="go-trash"]').click();
    await arrive(page, (d) => { d.users.find((u) => u.id === window.Store.db.currentUserId).dept = 'แผนกที่ผู้ดูแลตั้ง'; });
    await act('open-settings', 'profile');
    await page.locator('#prAbout').fill('แนะนำตัว');
    await page.locator('#modal [data-act="save-profile"]').click();
    await expect.poll(() => page.evaluate(() => [window.Store.me().dept, window.Store.me().about].join('|'))).toBe('แผนกที่ผู้ดูแลตั้ง|แนะนำตัว');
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

  test('หน้าต่างที่พิมพ์ค้าง: รายงานสถานะและโปรไฟล์ไม่หายตอนกด Esc คลิกนอกหน้าต่าง หรือสลับแท็บ', async ({ page }) => {
    const modal = page.locator('#modal');
    await page.locator('#topbar [data-act="status-menu"]').click();
    await page.locator('.pop [data-act="update-status"]').click();
    await modal.locator('textarea').first().fill('ใบเสนอราคามาแล้ว');
    await page.keyboard.press('Escape');
    await modal.getByRole('button', { name: 'กลับไปเขียนต่อ' }).click();
    await expect(modal.locator('textarea').first()).toHaveValue('ใบเสนอราคามาแล้ว');
    await page.mouse.click(5, 450);
    await expect(modal).toContainText('ยังไม่ได้ส่งรายงานสถานะ');
    await page.keyboard.press('Escape');                                        // ยกเลิกคำถาม = กลับไปเขียนต่อ ไม่ใช่ทิ้ง
    await expect(modal.locator('textarea').first()).toHaveValue('ใบเสนอราคามาแล้ว');
    await page.keyboard.press('Escape');
    await modal.getByRole('button', { name: 'ทิ้งรายงาน' }).click();
    await expect(page.locator('#modalBackdrop.open')).toHaveCount(0);

    const openProfile = () => page.evaluate(() => {
      const b = document.createElement('button'); b.dataset.act = 'open-settings'; b.dataset.tab = 'profile'; document.body.appendChild(b); b.click(); b.remove();
    });
    await openProfile();
    await modal.locator('#prAbout').fill('ติดต่อทาง Teams');
    await modal.locator('[data-tab="display"]').click();
    await modal.locator('[data-tab="profile"]').click();
    await expect(modal.locator('#prAbout')).toHaveValue('ติดต่อทาง Teams');
    await page.keyboard.press('Escape');
    await modal.getByRole('button', { name: 'บันทึก', exact: true }).click();
    expect(await page.evaluate(() => window.Store.me().about)).toBe('ติดต่อทาง Teams');
    await openProfile();
    await page.keyboard.press('Escape');                                        // ไม่ได้แก้อะไร = ปิดเลย ไม่ถาม
    await expect(page.locator('#modalBackdrop.open')).toHaveCount(0);
  });

  test('หน้าแรก: ชิป "งานเสร็จสัปดาห์นี้" กรองงานของฉันครั้งนั้นครั้งเดียว กลับมาใหม่เห็นงานที่ค้างเหมือนเดิม', async ({ page }) => {
    const saved = () => page.evaluate(() => window.Store.personalOf().mt.view.show);
    await page.evaluate(() => { window.location.hash = '#/home'; });
    await page.locator('#view [data-mtf="done"]').click();
    await expect(page).toHaveURL(/mytasks/);
    expect(await saved()).toBe('open');                                         // ที่ตั้งไว้ไม่ถูกเขียนทับ
    expect(await page.evaluate(() => window.Store.mtView().show)).toBe('done');
    await page.locator('#sidebar [data-act="go"][data-route="home"]:visible').first().click();
    await expect(page).toHaveURL(/home/);
    await page.locator('#sidebar [data-act="go"][data-route="mytasks"]:visible').first().click();
    await expect(page).toHaveURL(/mytasks/);
    expect(await page.evaluate(() => window.Store.mtView().show)).toBe('open');
  });

  test('หัวหน้าจอ: มือถือกดป้ายสถานะแล้วได้เมนูสถานะ ปุ่มไม่ทับกัน · แท็บเล็ตเห็นชื่อโปรเจกต์ครบ', async ({ page }) => {
    const pf = await page.evaluate(() => { const f = window.Store.createPortfolio({ name: 'พอร์ตทดสอบชื่อยาวหน่อย' }); return f.id; });
    /* กรณีของเยอะที่สุด: โปรเจกต์ปิด มีวันประชุมครั้งถัดไป และเก็บเข้าคลังแล้ว */
    await page.evaluate(() => { const S = window.Store, p = S.project('p_ops'); p.privacy = 'private'; p.nextMeeting = S.addDays(S.today(), 3); p.archived = true; });
    for (const width of [360, 375, 412, 701]) {
      await page.setViewportSize({ width, height: 812 });
      /* ย่อจอแล้วแถบข้างเลื่อนออกราว 0.1 วินาที ระหว่างนั้นบังหัวหน้าจอ */
      await page.evaluate(() => Promise.allSettled(document.getElementById('sidebar').getAnimations().map((a) => a.finished)));
      for (const hash of ['#/project/p_launch/overview', '#/project/p_launch/list', '#/project/p_ops/overview', '#/portfolio/' + pf]) {
        await page.evaluate((h) => { window.location.hash = h; }, hash);
        await expect(page.locator('#topbar .status-pill')).toBeVisible();
        const over = await page.evaluate(() => {
          const r = [...document.querySelectorAll('#topbar .tb-row button, #topbar .tb-row .search')].map((x) => [x, x.getBoundingClientRect()]).filter((x) => x[1].width && x[0].offsetParent);
          const bad = [], pill = document.querySelector('#topbar .status-pill'), b = pill.getBoundingClientRect();
          if (!pill.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))) bad.push(['กดป้ายสถานะไม่โดน']);
          r.forEach((a, i) => r.slice(i + 1).forEach((b) => { if (!a[0].contains(b[0]) && a[1].left < b[1].right - 1 && b[1].left < a[1].right - 1) bad.push([a[0].dataset.act || a[0].className, b[0].dataset.act || b[0].className]); }));
          return bad.concat(r.filter((x) => x[1].right > window.innerWidth).map((x) => ['ล้นจอ', x[0].dataset.act]));
        });
        expect(over, width + ' ' + hash).toEqual([]);
      }
    }
    await page.evaluate(() => { window.location.hash = '#/project/p_launch/overview'; });
    await page.locator('#topbar [data-act="status-menu"]').click();
    await expect(page.locator('.pop [data-act="update-status"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 820, height: 1000 });
    const nm = page.locator('#topbar .tb-title .nm');
    expect(await nm.evaluate((x) => x.scrollWidth - x.clientWidth)).toBeLessThanOrEqual(1);
  });

  test('กล่องแจ้งเตือน: กด I เก็บ/ย้ายกลับแล้วข้อความตรงกับที่ทำ · คำขอรายงานสถานะพาไปแท็บภาพรวม', async ({ page }) => {
    await page.evaluate(() => {
      const me = window.Store.me().id;
      window.Store.db.notifications.push({ id: 'n_old', userId: me, actorId: 'u_som', actorName: 'สมชาย', projectId: 'p_launch', kind: 'status', read: false, createdAt: new Date().toISOString(),
        route: { type: 'project', id: 'p_launch', view: 'overview' }, key: '{who} ขอรายงานสถานะโปรเจกต์ {p}', params: { who: 'สมชาย', p: 'เปิดตัว' } });
      window.location.hash = '#/inbox';
    });
    const row = page.locator('#view .nrow').filter({ hasText: 'ขอรายงานสถานะโปรเจกต์' });
    await expect(row).toHaveCount(1);
    expect((await row.innerText()).split('สมชาย').length - 1).toBe(1);           // ชื่อคนส่งครั้งเดียว (รายการที่ส่งก่อนแก้ก็ด้วย)
    await page.evaluate(() => { window.Orbit.state.inbox.cur = 'n_old'; });
    await page.keyboard.press('i');
    await expect(page.locator('#toast')).toContainText('เก็บแล้ว');
    expect(await page.evaluate(() => !!window.Store.notification('n_old').archived)).toBe(true);
    await page.locator('.inbox-tabs [data-tab="archive"]').first().click();
    await page.evaluate(() => { window.Orbit.state.inbox.cur = 'n_old'; });
    await page.keyboard.press('i');
    await expect(page.locator('#toast')).toContainText('ย้ายกลับไปกิจกรรมแล้ว');
    await page.locator('.inbox-tabs [data-tab="activity"]').first().click();
    await row.click();
    await expect(page).toHaveURL(/p_launch\/overview/);
  });
});
