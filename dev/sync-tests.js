/* Orbit — ชุดทดสอบการซิงก์และความถูกต้องของข้อมูล (เฉพาะตอนพัฒนา ไม่ได้อยู่ใน index.html หรือไฟล์ build)
 *
 * จำลองที่เก็บกลางบน SharePoint ด้วย fetch ปลอม (ไม่มีคำขอใดออกไปนอกเครื่อง ไม่ล็อกอิน Microsoft)
 * แล้วจำลอง "เพื่อนร่วมทีม" ที่แก้ไฟล์กลางตรง ๆ ระหว่างที่แอปในแท็บนี้ทำงานอยู่
 *
 *   เปิด http://localhost:<port>/?demo=1 แล้วในคอนโซลพิมพ์
 *     var s = document.createElement('script'); s.src = 'dev/sync-tests.js'; document.head.appendChild(s);
 *   แล้ว  await SyncTests.run()          (ทุกข้อ)   หรือ  await SyncTests.run(['D2', 'D4'])
 *   ผลอยู่ใน SyncTests.results  ทุกข้อเริ่มจากสถานะสะอาดเอง (ล้าง localStorage ของหน้านี้)
 */
(function (global) {
  'use strict';

  /* ตรวจความปลอดภัย L1 — สคริปต์นี้ล้างข้อมูลในเครื่อง (wipeLocal) ไฟล์ถูกเผยแพร่บน GitHub Pages ด้วย
   * จึงรันเฉพาะบน localhost ในโหมดตัวอย่าง (?demo=1) — บนเว็บจริงไม่ทำอะไรเลย */
  if (!/^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.localhost)$/i.test(global.location.hostname) || !/[?&]demo=1\b/.test(global.location.search)) {
    global.console.warn('dev/sync-tests.js รันได้เฉพาะ http://localhost:<port>/?demo=1 — ไม่รันบนเว็บจริง');
    if (global.alert) global.alert('dev/sync-tests.js รันได้เฉพาะ localhost ในโหมดตัวอย่าง (?demo=1)');
    return;
  }

  var S = global.Store, Y = global.OrbitSync, C = global.OrbitCloud, A = global.OrbitAuth, cfg = global.OrbitConfig;
  var realFetch = global.fetch;

  /* ---------- Graph ปลอม: ไฟล์เดียว มี eTag และตอบ 412 เมื่อ If-Match ไม่ตรง ---------- */
  var FC = {
    item: null,            // { id, eTag, text, at }
    n: 0,
    log: [],
    onContent: null,       // เรียกก่อนส่งเนื้อไฟล์ (จำลองการแก้ระหว่างดาวน์โหลด)
    onPut: null,           // เรียกก่อนรับไฟล์ที่ส่งขึ้น (จำลองเพื่อนบันทึกตัดหน้า)
    reset: function () { FC.item = null; FC.n = 0; FC.log = []; FC.onContent = null; FC.onPut = null; FC.failPut = []; },
    seed: function (doc) {
      FC.n++;
      FC.item = { id: 'item_db', eTag: '"e' + FC.n + '"', text: JSON.stringify(doc), at: new Date().toISOString() };
    },
    doc: function () { return FC.item ? JSON.parse(FC.item.text) : null; },
    /** เพื่อนร่วมทีมแก้ไฟล์กลาง (อ่าน แก้ เขียนกลับ รุ่นใหม่) */
    remoteEdit: function (fn) {
      var d = FC.doc();
      fn(d);
      FC.n++;
      FC.item.text = JSON.stringify(d);
      FC.item.eTag = '"e' + FC.n + '"';
      FC.item.at = new Date().toISOString();
      return FC.item.eTag;
    }
  };

  function resp(status, body, hdrs) {
    var txt = typeof body === 'string' ? body : JSON.stringify(body == null ? {} : body);
    hdrs = hdrs || {};
    return Promise.resolve({
      ok: status >= 200 && status < 300, status: status,
      headers: { get: function (k) { return Object.prototype.hasOwnProperty.call(hdrs, k) ? hdrs[k] : null; } },
      json: function () { return Promise.resolve(JSON.parse(txt)); },
      text: function () { return Promise.resolve(txt); }
    });
  }

  function fakeFetch(url, opts) {
    url = String(url);
    opts = opts || {};
    /* ตรวจรอบ 2 D21 — ปลายทางของ upload session (ยืนยันตัวตนใน URL — ต้องไม่มี Authorization) */
    if (url.indexOf('https://fake-upload.sharepoint.com/') === 0) {
      var sh = opts.headers || {};
      if (sh.Authorization) FC.authLeak = true;
      var cr = /bytes (\d+)-(\d+)\/(\d+)/.exec(sh['Content-Range'] || '');
      if (!cr || !FC.sess) return resp(400, 'bad range');
      FC.log.push('CHUNK ' + cr[1] + '-' + cr[2]);
      FC.sess.parts.push(opts.body);
      if (+cr[2] + 1 < +cr[3]) return resp(202, { nextExpectedRanges: [(+cr[2] + 1) + '-'] });
      var all = new Uint8Array(+cr[3]), off = 0;
      FC.sess.parts.forEach(function (p) { all.set(p, off); off += p.length; });
      FC.sess = null;
      if (FC.sessIfMatch && FC.sessIfMatch !== FC.item.eTag) return resp(412, { error: 'precondition failed' });
      FC.n++;
      FC.item.text = new TextDecoder().decode(all);
      FC.item.eTag = '"e' + FC.n + '"';
      FC.item.at = new Date().toISOString();
      return resp(201, { id: FC.item.id, eTag: FC.item.eTag });
    }
    if (url.indexOf('https://graph.microsoft.com/') !== 0) {
      if (url.indexOf(global.location.origin) === 0 || url.charAt(0) === '/' || !/^https?:/.test(url)) return realFetch.apply(global, arguments);
      return Promise.reject(new Error('SyncTests: blocked external request ' + url));
    }
    var path = url.replace('https://graph.microsoft.com/v1.0', '');
    var method = opts.method || 'GET';
    FC.log.push(method + ' ' + path.slice(0, 120));
    var m;
    if (method === 'GET' && /^\/sites\/[^/]+:/.test(path)) return resp(200, { id: 'site1' });
    if (method === 'GET' && (path === '/sites/site1/drive' || path === '/me/drive')) return resp(200, { id: 'drv1' });
    if (method === 'GET' && /^\/drives\/drv1\/root:/.test(path)) {
      if (!FC.item) return resp(404, { error: 'not found' });
      return resp(200, { id: FC.item.id, eTag: FC.item.eTag, lastModifiedDateTime: FC.item.at,
        lastModifiedBy: { user: { displayName: 'เพื่อนร่วมทีม' } } });
    }
    if (method === 'GET' && (m = /^\/drives\/drv1\/items\/([^/]+)\/content$/.exec(path))) {
      if (!FC.item) return resp(404, 'gone');
      var snap = FC.item.text;
      var hook = FC.onContent; FC.onContent = null;
      if (hook) hook();
      return resp(200, snap);
    }
    if (method === 'PUT' && /^\/drives\/drv1\/items\/[^/]+\/content$/.test(path)) {
      if (FC.failPut && FC.failPut.length) { var fp = FC.failPut.shift(); FC.log.push('FAIL ' + fp.status); return resp(fp.status, 'throttled', fp.headers); }   // D19
      var ph = FC.onPut; FC.onPut = null;
      if (ph) ph();
      var im = (opts.headers || {})['If-Match'];
      if (!FC.item) return resp(404, 'gone');
      if (im && im !== FC.item.eTag) return resp(412, { error: 'precondition failed' });
      FC.n++;
      FC.item.text = opts.body;
      FC.item.eTag = '"e' + FC.n + '"';
      FC.item.at = new Date().toISOString();
      return resp(200, { id: FC.item.id, eTag: FC.item.eTag });
    }
    if (method === 'POST' && /^\/drives\/drv1\/items\/[^/]+\/createUploadSession$/.test(path)) {   // D21
      var sim = (opts.headers || {})['If-Match'];
      if (!FC.item) return resp(404, 'gone');
      var sph = FC.onPut; FC.onPut = null;
      if (sph) sph();
      if (sim && sim !== FC.item.eTag) return resp(412, { error: 'precondition failed' });
      FC.sess = { parts: [] };
      FC.sessIfMatch = sim || null;
      return resp(200, { uploadUrl: 'https://fake-upload.sharepoint.com/s/' + FC.n, expirationDateTime: new Date(Date.now() + 3600000).toISOString() });
    }
    if (method === 'PUT' && /^\/drives\/drv1\/root:\/.+:\/content/.test(path)) {
      FC.n++;
      FC.item = { id: 'item_db', eTag: '"e' + FC.n + '"', text: opts.body, at: new Date().toISOString() };
      return resp(201, { id: FC.item.id, eTag: FC.item.eTag });
    }
    return resp(400, 'SyncTests: unhandled ' + method + ' ' + path);
  }

  var ME = { id: 'u_me', name: 'ฉัน', email: 'you@example.com', oid: 'me' };
  var saved = null;          // ของจริงก่อนเปลี่ยนเป็นตัวปลอม — คืนตอนจบชุด (uninstall)
  var CFG_KEYS = ['pushDelayMs', 'retryBaseMs', 'retryMaxWaitMs', 'pollMs', 'uploadSessionBytes', 'uploadChunkBytes'];
  function install() {
    if (!saved) {
      saved = { fetch: global.fetch, token: A.token, profile: A.profile, cfg: {} };
      CFG_KEYS.forEach(function (k) { saved.cfg[k] = { has: Object.prototype.hasOwnProperty.call(cfg, k), v: cfg[k] }; });
    }
    global.fetch = fakeFetch;
    A.token = function () { return Promise.resolve('fake-token'); };
    A.profile = function () { return ME; };
    cfg.pushDelayMs = 30;
    cfg.retryBaseMs = 60; cfg.retryMaxWaitMs = 200;   // D19 — ลองใหม่เร็ว ๆ ในชุดทดสอบ
    cfg.pollMs = 3600 * 1000;     // ทดสอบเรียก pollOnce เอง
  }

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  /** รอให้การส่งที่ตั้งเวลาไว้จบ */
  async function settle() {
    for (var i = 0; i < 60; i++) {
      await wait(40);
      var st = Y.state;
      if (st.status !== 'syncing' && st.status !== 'loading' && !Y._busy()) return;
    }
  }

  /** เอกสารองค์กรตั้งต้นสำหรับไฟล์กลาง (ข้อมูลตัวอย่าง + ฉันเป็นผู้ดูแลที่ล็อกอินจริง) */
  function orgDoc() {
    var d = JSON.parse(JSON.stringify(S.db));
    delete d.currentUserId;
    d.users.forEach(function (u) { delete u.sample; if (u.id === 'u_me') { u.lastSeenAt = new Date().toISOString(); u.authBy = 'microsoft'; } });
    return d;
  }

  async function fresh(opts) {
    opts = opts || {};
    Y.stop();
    try { global.localStorage.removeItem('orbit.sync.pending'); } catch (e) {}
    S.wipeLocal();
    FC.reset();
    install();
    if (!opts.noFile) FC.seed(opts.doc || orgDoc());
    if (opts.before) opts.before();
    await Y.start();
    await settle();
  }

  var results = [];
  function check(name, cond, detail) {
    results.push({ test: cur, check: name, pass: !!cond, detail: detail === undefined ? '' : detail });
    if (!cond) console.warn('FAIL', cur, name, detail);
  }
  var cur = '';
  var tests = {};
  var order = [];
  function add(id, fn) { tests[id] = fn; order.push(id); }

  function taskIn(doc, id) { return (doc.tasks || []).filter(function (t) { return t.id === id; })[0]; }

  /* ---------- D1 ตัวตนไม่มาจากไฟล์กลาง ---------- */
  add('D1', async function () {
    await fresh();
    check('me after start = signed-in user', S.me() && S.me().id === 'u_me');
    FC.remoteEdit(function (d) { d.currentUserId = 'u_nan'; d.tasks[0].name = 'เพื่อนแก้'; });
    await Y.pollOnce();
    check('poll applied remote change', S.db.tasks[0].name === 'เพื่อนแก้');
    check('me unchanged after poll', S.me().id === 'u_me', S.me() && S.me().id);
    S.updateTask(S.db.tasks[1].id, { name: 'ฉันแก้' });
    await settle();
    check('uploaded doc has no currentUserId', !('currentUserId' in FC.doc()));
    check('test switch refused in team mode', S.setCurrentUser('u_nan') === false && S.me().id === 'u_me');
  });

  /* ---------- D2 eTag ไม่ถูกรับก่อนใช้ข้อมูล ---------- */
  add('D2', async function () {
    await fresh();
    var t0 = S.db.tasks[0].id;
    // เพื่อนเพิ่มงาน แล้วระหว่างที่เราดาวน์โหลด เราแก้งานอีกชิ้น
    FC.remoteEdit(function (d) { d.tasks.push(Object.assign({}, d.tasks[0], { id: 't_friend', name: 'งานของเพื่อน' })); });
    FC.onContent = function () { S.updateTask(t0, { name: 'แก้ระหว่างดาวน์โหลด' }); };
    await Y.pollOnce();
    await settle();
    await wait(100); await settle();
    var doc = FC.doc();
    check('friend task survives on server', !!taskIn(doc, 't_friend'));
    check('no silent overwrite (my edit merged or conflict raised)',
      (taskIn(doc, t0) && taskIn(doc, t0).name === 'แก้ระหว่างดาวน์โหลด') || Y.state.status === 'conflict', Y.state.status);
  });

  /* ---------- D3 ย้อนกลับไม่ลบงานเพื่อน ---------- */
  add('D3', async function () {
    await fresh();
    var t0 = S.db.tasks[0].id;
    S.updateTask(t0, { name: 'ชื่อใหม่ของฉัน' });
    await settle();
    check('undo available before remote apply', S.canUndo());
    var dropped = 0;
    var h = function (e) { dropped = e.detail.n; };
    global.addEventListener('orbit:undo-dropped', h);
    FC.remoteEdit(function (d) { d.tasks.push(Object.assign({}, d.tasks[1], { id: 't_friend3', name: 'งานใหม่ของเพื่อน' })); });
    await Y.pollOnce();
    global.removeEventListener('orbit:undo-dropped', h);
    check('friend task applied', !!S.task('t_friend3'));
    check('undo stack cleared on remote apply', !S.canUndo() && !S.canRedo());
    check('user told undo was discarded (event)', dropped > 0, dropped);
    check('undo now does nothing', S.undo() === null && !!S.task('t_friend3'));
  });

  /* ---------- D4 รวมสามทาง: ฟังก์ชันล้วน ---------- */
  function mkDoc() {
    var now = 1000;
    return {
      version: 19, settings: { theme: 'auto', a: 1 },
      users: [{ id: 'u1', name: 'A' }, { id: 'u2', name: 'B' }],
      projects: [{ id: 'p1', name: 'P', sections: [{ id: 's1', name: 'S1' }], _m: now }],
      tasks: [
        { id: 'tA', name: 'A', notes: '', priority: 'none', followers: ['u1'], _m: now },
        { id: 'tB', name: 'B', notes: '', priority: 'none', followers: [], _m: now },
        { id: 'tC', name: 'C', notes: '', priority: 'none', followers: [], _m: now }
      ],
      memberships: [{ id: 'm1', taskId: 'tA', projectId: 'p1', sectionId: 's1', position: 0 }],
      fieldValues: [{ taskId: 'tA', fieldId: 'f1', value: 1 }],
      notifications: [], stories: [], personal: { u1: { pv: { p1: { a: 1 } } } }, deletedIds: {}
    };
  }
  function cl(o) { return JSON.parse(JSON.stringify(o)); }
  function T(d, id) { return d.tasks.filter(function (t) { return t.id === id; })[0]; }

  add('D4-merge', async function () {
    var base = mkDoc(), mine = cl(base), theirs = cl(base), r;
    // a/b — คนละงาน และงานเดียวกันคนละช่อง
    T(mine, 'tA').name = 'A-mine'; T(mine, 'tA')._m = 2000;
    T(theirs, 'tB').name = 'B-theirs'; T(theirs, 'tB')._m = 2100;
    T(theirs, 'tA').priority = 'high'; T(theirs, 'tA')._m = 2200;
    // c — ช่องเดียวกัน ใหม่กว่าชนะ
    T(mine, 'tC').name = 'C-mine-old'; T(mine, 'tC')._m = 3000;
    T(theirs, 'tC').name = 'C-theirs-new'; T(theirs, 'tC')._m = 4000;
    // d — เพิ่มทั้งสองฝั่ง
    mine.tasks.push({ id: 'tM', name: 'mine new', _m: 2500 });
    theirs.tasks.push({ id: 'tT', name: 'theirs new', _m: 2600 });
    // f — ซ้อน: เราเพิ่มเซกชัน เขาเปลี่ยนชื่อโปรเจกต์
    mine.projects[0].sections.push({ id: 's2', name: 'S2' }); mine.projects[0]._m = 2000;
    theirs.projects[0].name = 'P renamed'; theirs.projects[0]._m = 2100;
    // g — เซตผู้ติดตาม
    T(mine, 'tA').followers = ['u1', 'u2'];
    T(theirs, 'tA').followers = ['u1', 'u3'];
    // คีย์ส่วนตัว
    mine.personal.u1.pv.p1 = { a: 2 };
    theirs.personal.u2 = { pv: {} };
    theirs.settings.b = 2;
    r = S.merge3(base, mine, theirs, {}).doc;
    check('a: mine edit kept', T(r, 'tA').name === 'A-mine');
    check('a: theirs edit kept', T(r, 'tB').name === 'B-theirs');
    check('b: field-level merge on same task', T(r, 'tA').priority === 'high' && T(r, 'tA').name === 'A-mine');
    check('c: same field → newer _m wins', T(r, 'tC').name === 'C-theirs-new', T(r, 'tC').name);
    check('d: both adds kept', !!T(r, 'tM') && !!T(r, 'tT'));
    check('f: nested section add + project rename', r.projects[0].name === 'P renamed' && r.projects[0].sections.length === 2);
    check('g: follower set union', JSON.stringify(T(r, 'tA').followers.slice().sort()) === '["u1","u2","u3"]', T(r, 'tA').followers);
    check('objects merged per key', r.personal.u1.pv.p1.a === 2 && !!r.personal.u2 && r.settings.b === 2);

    // e — ลบ: เขาลบ tB เราไม่ได้แก้ → หาย / เขาลบ tC แต่เราแก้หลังเวลาที่ลบ → อยู่
    base = mkDoc(); mine = cl(base); theirs = cl(base);
    theirs.tasks = theirs.tasks.filter(function (t) { return t.id !== 'tB' && t.id !== 'tC'; });
    var N = Date.now(); theirs.deletedIds = { 'tasks/tB': N, 'tasks/tC': N };
    T(mine, 'tC').name = 'edited after delete'; T(mine, 'tC')._m = N + 1000;
    r = S.merge3(base, mine, theirs, {}).doc;
    check('e: delete respected when untouched', !T(r, 'tB'));
    check('e: edit after delete survives', !!T(r, 'tC') && T(r, 'tC').name === 'edited after delete');
    check('e: tombstone of survivor removed', !r.deletedIds['tasks/tC'] && !!r.deletedIds['tasks/tB']);
    // เราลบ แต่เขาแก้ก่อนเวลาที่เราลบ → ลบ
    base = mkDoc(); mine = cl(base); theirs = cl(base);
    mine.tasks = mine.tasks.filter(function (t) { return t.id !== 'tA'; });
    mine.deletedIds = { 'tasks/tA': 9000 };
    T(theirs, 'tA').notes = 'old edit'; T(theirs, 'tA')._m = 8000;
    r = S.merge3(base, mine, theirs, {}).doc;
    check('e: my delete beats older remote edit', !T(r, 'tA'));

    // h — ไม่มีรุ่นตั้งต้น (สองทาง) ใช้ป้ายลบ
    mine = mkDoc(); theirs = mkDoc();
    theirs.tasks = theirs.tasks.filter(function (t) { return t.id !== 'tB'; });
    theirs.deletedIds = { 'tasks/tB': 5000 };
    mine.tasks.push({ id: 'tNew', name: 'offline add', _m: 7000 });
    r = S.merge3(null, mine, theirs, {}).doc;
    check('h: two-way — tombstoned task dropped', !T(r, 'tB'));
    check('h: two-way — my offline add kept', !!T(r, 'tNew'));

    // i — membership ย้ายเซกชันฝั่งเดียว / fieldValues คีย์ผสม
    base = mkDoc(); mine = cl(base); theirs = cl(base);
    mine.memberships[0].sectionId = 's9';
    theirs.fieldValues[0].value = 42;
    theirs.fieldValues.push({ taskId: 'tB', fieldId: 'f1', value: 7 });
    r = S.merge3(base, mine, theirs, {}).doc;
    check('i: membership move kept, no duplicate', r.memberships.length === 1 && r.memberships[0].sectionId === 's9');
    check('i: fieldValues merged by task|field', r.fieldValues.length === 2 && r.fieldValues[0].value === 42);
    check('inputs not mutated', T(base, 'tA').name === 'A' && base.memberships[0].sectionId === 's1');

    /* บั๊กที่พบใน #42 (mergeDocs เดิม): projectMembers ไม่มี id → เครื่องนี้ชนะทั้งอาร์เรย์ สิทธิ์ที่เพื่อนเพิ่มหาย
     * และอาร์เรย์บันทึกที่ไม่มี id (autoRuns) ของอีกฝั่งหาย — ทดสอบผ่าน API เดิม S.mergeDocs */
    base = mkDoc(); base.projectMembers = [{ projectId: 'p1', userId: 'u1', access: 'edit' }];
    base.projects[0].autoRuns = [{ at: 1, a: 'x' }];
    mine = cl(base); theirs = cl(base);
    mine.projectMembers[0].access = 'admin';
    theirs.projectMembers.push({ projectId: 'p1', userId: 'u2', access: 'edit' });
    mine.projects[0].autoRuns.push({ at: 2, a: 'm' });
    theirs.projects[0].autoRuns.push({ at: 3, a: 't' });
    r = S.mergeDocs(base, mine, theirs);
    check('#42 fix: projectMembers add by friend kept', r.projectMembers.length === 2, r.projectMembers);
    check('#42 fix: my projectMembers edit kept', r.projectMembers.filter(function (x) { return x.userId === 'u1'; })[0].access === 'admin');
    check('#42 fix: unkeyed run logs from both sides kept', r.projects[0].autoRuns.length === 3, r.projects[0].autoRuns.length);
    check('mergeDocs drops currentUserId', !('currentUserId' in r));
  });

  /* ---------- migrate ทนข้อมูลขาดช่อง (รายงานจาก h-ci) ---------- */
  add('migrate', async function () {
    var d = { version: 19, projects: [{ id: 'p1', name: 'P' }], tasks: [{ id: 't1', name: 'x' }], users: [{ id: 'u1', name: 'A' }] };
    var out = null, err = null;
    try { out = S.normalizeDoc(d); } catch (e) { err = e; }
    check('no settings + version>=2 does not throw', !err, err && String(err));
    check('task.tags defaulted to []', out && Array.isArray(out.tasks[0].tags) && Array.isArray(out.tasks[0].followers));
    check('project.sections/fields defaulted', out && Array.isArray(out.projects[0].sections) && Array.isArray(out.projects[0].fields));
  });

  /* ---------- D4 ประทับ _m / ป้ายลบ ตอนแก้ในโหมดทีม ---------- */
  add('D4-stamp', async function () {
    await fresh();
    var t0 = S.db.tasks[0].id, t1 = S.db.tasks[1].id;
    var before = Date.now();
    S.updateTask(t0, { name: 'stamp me' });
    check('_m stamped on edited task', (S.task(t0)._m || 0) >= before);
    check('untouched task not stamped', !S.task(t1)._m || S.task(t1)._m < before);
    S.deleteTask ? S.deleteTask(t1) : null;
    check('tombstone recorded for deleted task', !S.deleteTask || !!(S.db.deletedIds && S.db.deletedIds['tasks/' + t1]));
    await settle();
  });

  /* ---------- D4 412 → รวม → ส่งใหม่ ---------- */
  add('D4-412', async function () {
    await fresh();
    var t0 = S.db.tasks[0].id;
    FC.onPut = function () {   // เพื่อนบันทึกตัดหน้าก่อนการส่งของเราไปถึง
      FC.remoteEdit(function (d) {
        d.tasks.push(Object.assign({}, d.tasks[2], { id: 't_race', name: 'เพื่อนบันทึกตัดหน้า' }));
        d.tasks[1].notes = 'เพื่อนแก้รายละเอียด';
      });
    };
    S.updateTask(t0, { name: 'ของฉันระหว่างชน' });
    await settle(); await wait(50); await settle();
    var doc = FC.doc();
    check('412 merged, not conflict', Y.state.status === 'synced', Y.state.status);
    check('server has my edit', taskIn(doc, t0).name === 'ของฉันระหว่างชน');
    check('server kept friend add', !!taskIn(doc, 't_race'));
    check('server kept friend field edit', doc.tasks[1].notes === 'เพื่อนแก้รายละเอียด');
    check('local has friend work too', !!S.task('t_race'));
  });

  /* ---------- D4 งานเบื้องหลังส่วนตัวไม่ส่งทันที และไม่หายเมื่อไฟล์ใหม่เข้ามา ---------- */
  add('D4-bg', async function () {
    await fresh();
    var puts0 = FC.log.filter(function (l) { return l.indexOf('PUT') === 0; }).length;
    var pid = S.db.projects[0].id;
    S.setProjView(pid, { group: 'priority' });
    await settle();
    var puts1 = FC.log.filter(function (l) { return l.indexOf('PUT') === 0; }).length;
    check('bg write did not push immediately', puts1 === puts0, puts1 - puts0);
    check('bgDirty set, status stays synced', Y.state.bgDirty && !Y.state.dirty && Y.state.status === 'synced');
    FC.remoteEdit(function (d) { d.tasks[0].name = 'เพื่อนแก้ตอนเรามีงานเบื้องหลัง'; });
    await Y.pollOnce();
    var pv = S.db.personal && S.db.personal.u_me && S.db.personal.u_me.pv && S.db.personal.u_me.pv[pid];
    check('poll merged remote change', S.db.tasks[0].name === 'เพื่อนแก้ตอนเรามีงานเบื้องหลัง');
    check('bg view pref survived the poll', !!pv && JSON.stringify(pv).indexOf('priority') >= 0, pv);
    S.updateTask(S.db.tasks[1].id, { name: 'แก้จริง' });
    await settle();
    var srv = FC.doc().personal.u_me.pv[pid];
    check('next real push carries bg change', !!srv && JSON.stringify(srv).indexOf('priority') >= 0);
    check('flags cleared after push', !Y.state.dirty && !Y.state.bgDirty);
  });

  /* ---------- D4 เริ่มใหม่พร้อมงานค้าง ไฟล์กลางเปลี่ยนแล้ว → รวม ไม่ถามชนกัน ---------- */
  add('D4-pending', async function () {
    await fresh();
    var t0 = S.db.tasks[0].id;
    // ทำเหมือนหมดอายุ: แก้ในเครื่อง ยังไม่ได้ส่ง
    Y.stop();
    S.updateTask(t0, { name: 'ค้างส่งก่อนรีโหลด' });
    global.localStorage.setItem('orbit.sync.pending', JSON.stringify({ base: FC.item.eTag, who: 'u_me', at: Date.now() }));
    FC.remoteEdit(function (d) { d.tasks.push(Object.assign({}, d.tasks[2], { id: 't_while_away', name: 'ระหว่างที่หายไป' })); });
    await Y.start(); await settle();
    var doc = FC.doc();
    check('start merged pending work', Y.state.status === 'synced', Y.state.status);
    check('server has my pending edit', taskIn(doc, t0).name === 'ค้างส่งก่อนรีโหลด');
    check('server kept friend task', !!taskIn(doc, 't_while_away'));
  });

  /* ---------- ข้อ 9 ด่านสิทธิ์ในชั้นข้อมูล (โหมดเครื่องเดียว สลับเป็นสมาชิกธรรมดา) ---------- */
  add('guards', async function () {
    Y.stop();
    S.wipeLocal();                       // ข้อมูลตัวอย่าง ฉัน (u_me) เป็นผู้ดูแล
    var adminId = S.me().id;
    var member = S.db.users.filter(function (u) { return u.id !== adminId && u.role !== 'admin'; })[0];
    var other = S.db.users.filter(function (u) { return u.id !== adminId && u.id !== member.id; })[0];
    var pid = S.db.projects[0].id, nUsers = S.db.users.length, nProj = S.db.projects.filter(function (p) { return !p.trashed; }).length;
    /* M2 — ยังล็อกอินบัญชีบริษัทค้างอยู่ (มี profile) สลับผู้ใช้ทดสอบไม่ได้ แม้ตัวซิงก์หยุดแล้ว · โหมดเครื่องเดียวจริงไม่มี profile */
    check('signed in: test switch refused', S.setCurrentUser(member.id) === false);
    var realProfile = A.profile;
    A.profile = function () { return null; };
    check('local test switch works', S.setCurrentUser(member.id) === true && S.me().id === member.id);
    check('member: setRole(self, admin) refused', !S.setRole(member.id, 'admin') && S.user(member.id).role !== 'admin');
    check('member: removeUser refused', !S.removeUser(other.id) && S.db.users.length === nUsers);
    check('member: setActive refused', !S.setActive(other.id, false) && S.user(other.id).active !== false);
    check('member: addUser refused', !S.addUser({ name: 'แฮกเกอร์', email: 'x@example.org', role: 'admin' }) && S.db.users.length === nUsers);
    check('member: deleteProject refused', S.deleteProject(pid) === false && !!S.project(pid));
    check('member: handover refused', !S.handoverTasks(adminId, member.id));
    var threw = false; try { S.importJSON(JSON.stringify(S.db)); } catch (e) { threw = true; }
    check('member: importJSON refused', threw);
    check('member: reset refused', S.reset() === false && !!S.project(pid));
    check('back to origin admin', S.setCurrentUser(adminId) === true);    // กลับบัญชีต้นทางได้เสมอ
    A.profile = realProfile;
    check('admin: setRole allowed', S.setRole(member.id, 'guest') === true && S.user(member.id).role === 'guest');
    S.setRole(member.id, 'member');
    // โหมดทีม: ล้างข้อมูล (เป็นข้อมูลตัวอย่าง) ไม่ได้ แม้เป็นผู้ดูแล
    await fresh();
    check('team mode: reset refused even for admin', S.reset() === false);
    check('team mode: test switch refused', S.setCurrentUser('u_nan') === false);
  });

  /* ---------- ข้อ 10 ตรวจก่อนส่ง ---------- */
  add('validate', async function () {
    await fresh();
    var before = FC.item.text;
    // รหัสงานซ้ำ
    var dupe = JSON.parse(JSON.stringify(S.db.tasks[0]));
    S.db.tasks.push(dupe);
    S.updateTask(S.db.tasks[1].id, { name: 'แก้ตอนข้อมูลเสีย' });
    await settle();
    check('corrupt doc (dup id) not pushed', FC.item.text === before);
    check('status error + reason kept', Y.state.status === 'error' && (Y.state.invalid || []).some(function (x) { return /^dup:tasks:/.test(x); }), Y.state.invalid);
    check('problem logged locally', S.syncLog().some(function (r) { return r.kind === 'upload-blocked'; }));
    check('local work kept', S.db.tasks[1].name === 'แก้ตอนข้อมูลเสีย');
    // แก้ข้อมูลให้ถูกแล้วส่งได้
    S.db.tasks.pop();
    S.updateTask(S.db.tasks[1].id, { name: 'ข้อมูลกลับมาถูก' });
    await settle();
    check('fixed doc pushes again', taskIn(FC.doc(), S.db.tasks[1].id).name === 'ข้อมูลกลับมาถูก' && Y.state.status === 'synced', Y.state.status);
    // สมาชิกภาพชี้โปรเจกต์ที่ไม่มี
    S.db.memberships.push({ id: 'm_bad', taskId: S.db.tasks[0].id, projectId: 'p_nope', sectionId: null, position: 0 });
    S.updateTask(S.db.tasks[2].id, { name: 'อ้างอิงเสีย' });
    await settle();
    check('orphan membership blocked', !taskIn(FC.doc(), S.db.tasks[2].id) || taskIn(FC.doc(), S.db.tasks[2].id).name !== 'อ้างอิงเสีย');
    S.db.memberships.pop();
    // ข้อมูลตัวอย่างจะทับข้อมูลจริง
    S.db.users.forEach(function (u) { u.sample = true; });
    S.updateTask(S.db.tasks[2].id, { name: 'ตัวอย่างทับ' });
    await settle();
    check('sample data over real org blocked', (Y.state.invalid || []).indexOf('sample-data') >= 0, Y.state.invalid);
  });

  add('validate-legacy', async function () {
    // ไฟล์กลางมีเศษเก่าอยู่แล้ว (สมาชิกภาพชี้เซกชันที่ถูกลบ) — ต้องไม่ทำให้ส่งไม่ได้
    var d = orgDoc();
    d.memberships[0].sectionId = 's_deleted_long_ago';
    await fresh({ doc: d });
    S.updateTask(S.db.tasks[3].id, { name: 'ส่งได้แม้มีเศษเก่า' });
    await settle();
    check('pre-existing issue does not block', Y.state.status === 'synced' && taskIn(FC.doc(), S.db.tasks[3].id).name === 'ส่งได้แม้มีเศษเก่า', Y.state.invalid);
  });

  add('merge-repair', async function () {
    // เราเพิ่มงานในเซกชันที่เพื่อนเพิ่งลบ → รวมแล้วงานย้ายไปเซกชันแรก ไม่ค้างอ้างอิงเสีย และส่งผ่านการตรวจ
    await fresh();
    var p = S.db.projects[0], s2 = p.sections[1].id;
    var t = S.createTask({ name: 'งานในเซกชันที่ถูกลบ' }, p.id, s2);
    FC.onPut = function () {
      FC.remoteEdit(function (d) {
        var pp = d.projects.filter(function (x) { return x.id === p.id; })[0];
        pp.sections = pp.sections.filter(function (s) { return s.id !== s2; });
        d.memberships = d.memberships.filter(function (m) { return m.sectionId !== s2; });
      });
    };
    await settle(); await wait(50); await settle();
    var doc = FC.doc();
    var m = doc.memberships.filter(function (x) { return x.taskId === t.id; })[0];
    check('merged + pushed', Y.state.status === 'synced', Y.state.status + ' ' + JSON.stringify(Y.state.invalid));
    check('my task kept, moved to an existing section', !!m && doc.projects[0].sections.some(function (s) { return s.id === m.sectionId; }));
  });

  /* ---------- ข้อ 10 สำรอง 5 รุ่นล่าสุด + กู้คืน (ผู้ดูแล) ---------- */
  add('backups', async function () {
    await fresh();
    var t0 = S.db.tasks[0].id;
    for (var i = 1; i <= 7; i++) await S.saveBackup(JSON.stringify(Object.assign(S.localDoc ? S.localDoc() : JSON.parse(S.snapshotJSON()), { mark: i })), '"bk' + i + '"', true);
    var list = await S.listBackups();
    check('keeps last 5', list.length === 5, list.length);
    check('newest first', list[0].eTag === '"bk7"' && list[4].eTag === '"bk3"');
    S.updateTask(t0, { name: 'หลังสำรอง' });
    await settle();
    var list2 = await S.listBackups();
    check('push within 1 min coalesces into newest slot', list2.length === 5);
    // กู้คืนรุ่นก่อนแก้ (รุ่นที่ 2 ในรายการ = bk7 ก่อนการแก้)
    var ok = await S.restoreBackup(1);
    check('restore ok', ok === true);
    check('restored content', S.task(t0).name !== 'หลังสำรอง');
    await settle();
    check('restore pushed to cloud (team mode)', taskIn(FC.doc(), t0).name !== 'หลังสำรอง' && Y.state.status === 'synced', Y.state.status);
    check('restore undoable', S.canUndo());
    // สมาชิกธรรมดาดู/กู้ไม่ได้
    var meU = S.db.users.filter(function (u) { return u.id === 'u_me'; })[0];
    meU.role = 'member';
    var rej = 0;
    try { await S.listBackups(); } catch (e) { rej++; }
    try { await S.restoreBackup(0); } catch (e) { rej++; }
    check('member cannot list/restore', rej === 2);
    meU.role = 'admin';
    // ออกจากระบบล้างสำรอง — หยุดซิงก์ก่อนเหมือนตอนออกจากระบบจริง และรอการเขียนสำรองของการส่งครั้งก่อน (IndexedDB) ให้จบ
    // เดิมการเขียนที่ค้างจบหลัง wipeLocal แล้วสร้างรายการสำรองกลับมา ผ่านบ้างไม่ผ่านบ้าง
    Y.stop();
    await wait(300);
    S.wipeLocal();
    var raw = null;
    /* IndexedDB ลบช้าในรอบแรกของหน้า (เดิมรอ 50ms ตายตัว ผ่านบ้างไม่ผ่านบ้าง) — รอจนว่าง ไม่เกิน 2 วินาที */
    for (var bw = 0; bw < 40; bw++) { await wait(50); raw = await S.kv.get('backups'); if (!raw || !raw.length) break; }
    check('sign-out wipes backups', !raw || !raw.length);
  });

  /* ---------- ข้อ 11 เพดานการแจ้งเตือน/ประวัติ ---------- */
  add('caps', async function () {
    var d = { version: 19, settings: {}, users: [{ id: 'u1', name: 'A' }, { id: 'u2', name: 'B' }],
      projects: [{ id: 'p1', name: 'P', sections: [] }], tasks: [{ id: 't1', name: 'x' }], memberships: [], fieldValues: [],
      notifications: [], stories: [] };
    var now = Date.now();
    for (var i = 0; i < 700; i++) {
      d.notifications.push({ id: 'n' + i, userId: 'u1', taskId: 't1', text: 'x', createdAt: new Date(now - (700 - i) * 60000).toISOString(),
        read: false, archived: false, bookmarked: i === 3 });
    }
    for (i = 0; i < 20; i++) d.notifications.push({ id: 'm' + i, userId: 'u2', createdAt: new Date(now).toISOString(), read: false });
    d.notifications.push({ id: 'old_read', userId: 'u2', createdAt: new Date(now - 200 * 86400000).toISOString(), read: true });
    for (i = 0; i < 260; i++) d.stories.push({ id: 'st' + i, taskId: 't1', type: 'log', text: 'k', createdAt: new Date(now - (260 - i) * 1000).toISOString() });
    for (i = 0; i < 5; i++) d.stories.push({ id: 'c' + i, taskId: 't1', type: 'comment', text: 'hi', createdAt: new Date(now).toISOString() });
    var out = S.normalizeDoc(d);
    var u1 = out.notifications.filter(function (n) { return n.userId === 'u1'; });
    check('u1 notifications capped at 500 (+ bookmarked)', u1.length === 501, u1.length);
    check('newest kept, oldest dropped', u1.some(function (n) { return n.id === 'n699'; }) && !u1.some(function (n) { return n.id === 'n0'; }));
    check('old bookmarked kept', u1.some(function (n) { return n.id === 'n3'; }));
    check('other users untouched (except old read)', out.notifications.filter(function (n) { return n.userId === 'u2'; }).length === 20);
    var logs = out.stories.filter(function (s) { return s.type === 'log'; });
    check('task log capped at 200, newest kept', logs.length === 200 && logs[logs.length - 1].id === 'st259' && logs[0].id === 'st60');
    check('comments never pruned', out.stories.filter(function (s) { return s.type === 'comment'; }).length === 5);
  });

  /* ---------- D5 ไฟล์จากแอปรุ่นใหม่กว่า → ไม่รับ ไม่ส่ง ขึ้นป้าย ---------- */
  add('D5', async function () {
    await fresh();
    var localName = S.db.tasks[0].name;
    FC.remoteEdit(function (d) { d.version = 999; d.tasks[0].name = 'จากแอปรุ่นใหม่'; d.futureField = { x: 1 }; });
    var srv = FC.item.text;
    await Y.pollOnce();
    check('newer doc not applied/migrated', S.db.tasks[0].name === localName && !('futureField' in S.db));
    check('outdated state + message', Y.state.outdated === true && /รุ่นใหม่/.test(Y.state.error || ''));
    check('banner shown', !!document.getElementById('orbit-outdated'));
    S.updateTask(S.db.tasks[1].id, { name: 'แก้ตอนแอปเก่า' });
    await wait(150);
    var ok = await Y.flush();
    check('push refused while outdated', ok === false && FC.item.text === srv);
    var b = document.getElementById('orbit-outdated'); if (b) b.remove();
  });

  /* ---------- D6 ออกจากระบบระหว่างชนกัน ---------- */
  add('D6', async function () {
    await fresh();
    S.updateTask(S.db.tasks[0].id, { name: 'ค้าง' });
    Y.state.status = 'conflict';                 // จำลองว่าชนกันจนต้องถามผู้ใช้
    var ok = await Y.flush();
    check('flush during conflict returns false (sign-out blocked)', ok === false);
    Y.state.status = 'synced';
    Y.stop(true); S.wipeLocal();                // ทางออกจากระบบ
    check('pending cleared on sign-out', !global.localStorage.getItem('orbit.sync.pending'));
    // ล็อกอินกลับมา: ข้อมูลตัวอย่างในเครื่องต้องไม่ขึ้นไปทับไฟล์องค์กร
    var srv = FC.item.text;
    await Y.start(); await settle();
    check('demo data never pushed after re-login', FC.item.text === srv || taskIn(FC.doc(), S.db.tasks[0].id) !== undefined);
    check('org doc intact', JSON.parse(srv).users.length === FC.doc().users.length && Y.state.status === 'synced');
  });

  /* ---------- D7 แก้ระหว่างส่ง ไม่ถูกนับว่าส่งแล้ว ---------- */
  add('D7', async function () {
    await fresh();
    var t0 = S.db.tasks[0].id, t1 = S.db.tasks[1].id;
    FC.onPut = function () { S.updateTask(t1, { name: 'แก้ระหว่างกำลังส่ง' }); };
    S.updateTask(t0, { name: 'รอบแรก' });
    await wait(60);
    check('still dirty after first push (newer edit pending)', Y.state.dirty === true || taskIn(FC.doc(), t1).name === 'แก้ระหว่างกำลังส่ง');
    await settle(); await wait(60); await settle();
    check('second push carries the newer edit', taskIn(FC.doc(), t1).name === 'แก้ระหว่างกำลังส่ง' && !Y.state.dirty);
  });

  /* ---------- D8 รูปบน SharePoint ในหน้าเอกสารไม่หาย ---------- */
  add('D8', async function () {
    var d = orgDoc();
    d.pages = [{ id: 'pg1', title: 'บันทึกประชุม', body: 'img:im1', imgs: [
      { id: 'im1', url: 'https://contoso.sharepoint.com/sites/x/a.png', driveItemId: 'it1', driveId: 'drv1', remote: true },
      { id: 'im2', url: 'data:image/png;base64,AAAA' },
      { id: 'im3', url: 'https://evil.example/x.png' }] }];
    var out = S.normalizeDoc(d);
    var ids = out.pages[0].imgs.map(function (i) { return i.id; });
    check('SharePoint image kept', ids.indexOf('im1') >= 0);
    check('data: image kept', ids.indexOf('im2') >= 0);
    check('arbitrary external image dropped', ids.indexOf('im3') < 0);
  });

  /* ---------- ตรวจรอบ 2 D10 คนที่ผู้ดูแลลบ ล็อกอินกลับมาเองไม่ได้ ---------- */
  add('D10', async function () {
    var d = orgDoc();
    d.users = d.users.filter(function (u) { return u.id !== 'u_me'; });
    d.users[0].role = 'admin';
    d.removedUsers = [{ id: 'u_me', kind: 'removed', name: 'ฉัน', email: 'you@example.com', at: new Date().toISOString(), by: d.users[0].id }];
    var err = null;
    Y.stop();
    S.wipeLocal();
    FC.reset(); install(); FC.seed(d);
    var srv = FC.item.text;
    try { await Y.start(); } catch (e) { err = e; }
    await settle();
    check('start refused for removed account', !!err && /นำออกจาก Orbit/.test(err.message), err && err.message);
    check('not recreated on server', FC.item.text === srv);
    check('back to local mode', Y.state.mode === 'local');
    check('org copy wiped locally', !S.db.users.some(function (u) { return u.id === d.users[0].id && !u.sample; }));
  });

  /* ---------- ตรวจรอบ 2 D12 ไฟล์กลางมีของเสีย (รหัสซ้ำ วงวน) → ซ่อมตอนรับ และส่งต่อได้ ---------- */
  add('D12', async function () {
    await fresh();
    var a = S.db.tasks[4].id, b = S.db.tasks[5].id;
    FC.remoteEdit(function (d) {
      var ta = d.tasks.filter(function (t) { return t.id === a; })[0], tb = d.tasks.filter(function (t) { return t.id === b; })[0];
      ta.parentId = b; tb.parentId = a;                         // งานย่อยวนกัน
      ta.dependsOn = [{ id: a, type: 'FS' }];                   // รอตัวเอง
      d.tasks.push(JSON.parse(JSON.stringify(d.tasks[0])));     // รหัสซ้ำ
    });
    await Y.pollOnce();
    var dupes = S.db.tasks.length - new Set(S.db.tasks.map(function (t) { return t.id; })).size;
    check('remote dup id repaired on receive', dupes === 0, dupes);
    check('parent cycle broken', !(S.task(a).parentId === b && S.task(b).parentId === a));
    check('self dependency dropped', !S.task(a).dependsOn.some(function (x) { return x.id === a; }));
    S.updateTask(S.db.tasks[1].id, { name: 'หลังซ่อม' });
    await settle();
    check('repaired doc pushes (not blocked)', Y.state.status === 'synced' && taskIn(FC.doc(), S.db.tasks[1].id).name === 'หลังซ่อม', Y.state.status + ' ' + JSON.stringify(Y.state.invalid));
    check('report available', S.integrityReport().n >= 0);
  });

  /* ---------- H3 ไฟล์กลางถูกแก้ตรง ๆ: ยกบทบาท + ลบบันทึกผู้ดูแล → จับได้ คืนบันทึก ผู้ดูแลย้อนกลับได้ ---------- */
  add('H3-perm', async function () {
    await fresh();
    S.setOrgLang('en'); S.setOrgLang('th');          // ให้มีบันทึกผู้ดูแลในไฟล์กลาง
    await settle();
    var nAudit = (FC.doc().audit || []).length;
    check('audit on server', nAudit >= 2, nAudit);
    FC.remoteEdit(function (d) {
      d.users.filter(function (u) { return u.id === 'u_nan'; })[0].role = 'admin';
      d.projectMembers = (d.projectMembers || []).concat([{ projectId: d.projects[0].id, userId: 'u_tor', access: 'admin' }]);
      d.audit = [];
    });
    await Y.pollOnce();
    await settle();
    var al = S.permAlerts({ open: true });
    var kinds = al.map(function (a) { return a.kind; }).sort().join(',');
    check('alerts recorded', kinds === 'audit.delete,pm.add,user.role', kinds);
    check('audit restored locally', (S.db.audit || []).length >= nAudit, (S.db.audit || []).length);
    check('restored audit + alerts pushed', (FC.doc().audit || []).length >= nAudit && (FC.doc().permAlerts || []).length === 3 && Y.state.status === 'synced', Y.state.status);
    var role = al.filter(function (a) { return a.kind === 'user.role'; })[0];
    check('admin revert', S.revertPermAlert(role.id) === true && S.role('u_nan') === 'member');
    await settle();
    check('revert pushed', FC.doc().users.filter(function (u) { return u.id === 'u_nan'; })[0].role === 'member');
    /* เครื่องนี้รับไฟล์เดิมซ้ำ ไม่จดซ้ำ */
    FC.remoteEdit(function (d) { d.tasks[0].name = 'แก้งานธรรมดา'; });
    await Y.pollOnce();
    check('no duplicate alerts', (S.db.permAlerts || []).length === 3, (S.db.permAlerts || []).length);
    check('ordinary edit no alert', S.permAlerts({ open: true }).length === 2);
  });

  /* ---------- H3 ซิงก์ครั้งแรกจากข้อมูลตัวอย่าง: บันทึกผู้ดูแล/การแจ้งเตือนในเครื่องห้ามขึ้นไฟล์กลาง · ซิงก์รอบถัดไปยังเพิ่มอย่างเดียว ---------- */
  add('H3-first', async function () {
    var org = orgDoc();
    org.audit = [{ id: 'a_org_only', at: new Date().toISOString(), actorId: 'u_me', action: 'org.lang', target: 'th' }];
    org.permAlerts = [];
    var owner0 = null;
    try { owner0 = global.localStorage.getItem('orbit.teamCache'); global.localStorage.removeItem('orbit.teamCache'); } catch (e) {}
    try {
      await fresh({ doc: org, before: function () {
        S.db.audit = (S.db.audit || []).concat([{ id: 'a_demo_local', at: new Date().toISOString(), actorId: 'u_me', action: 'user.role', target: 'demo', ref: 'u_nan' }]);
        S.db.permAlerts = [{ id: 'pa_demo_local', at: new Date().toISOString(), kind: 'user.role', ref: 'u_nan', name: 'demo', from: 'member', to: 'admin', status: 'open', by: null }];
      } });
      var ids = function (d) { return (d.audit || []).map(function (a) { return a.id; }); };
      check('demo audit not in local copy', ids(S.db).indexOf('a_demo_local') < 0, ids(S.db).join(','));
      check('demo audit not pushed', ids(FC.doc()).indexOf('a_demo_local') < 0, ids(FC.doc()).join(','));
      check('demo alert not pushed', !(FC.doc().permAlerts || []).some(function (a) { return a.id === 'pa_demo_local'; }));
      check('org audit kept', ids(S.db).indexOf('a_org_only') >= 0);
      /* รอบถัดไป: บันทึกที่เกิดในทีมแล้วถูกลบจากไฟล์กลาง ยังถูกคืน (เพิ่มอย่างเดียว) */
      S.setOrgLang('en'); S.setOrgLang('th');
      await settle();
      var mine = ids(FC.doc()).filter(function (k) { return k !== 'a_org_only'; });
      check('team audit pushed', mine.length >= 2, mine.length);
      FC.remoteEdit(function (d) { d.audit = (d.audit || []).filter(function (a) { return a.id === 'a_org_only'; }); });
      await Y.pollOnce();
      await settle();
      var back = ids(FC.doc());
      check('second sync restores team audit (append-only)', mine.every(function (k) { return back.indexOf(k) >= 0; }), back.join(','));
    } finally {
      try { if (owner0) global.localStorage.setItem('orbit.teamCache', owner0); } catch (e) {}
    }
  });

  /* ---------- adm-share: เปลี่ยนเป็นส่วนตัว (เพิ่มคนทำงาน) เชิญหลายคน และโอนงานทั้งหมด → ไฟล์กลางมีบันทึกรองรับ ไม่มีการแจ้งเตือนสิทธิ์ ---------- */
  add('share-perm', async function () {
    await fresh();
    var base = S.normalizeDoc(JSON.parse(JSON.stringify(FC.doc())));
    var pid = S.db.projects[0].id, pid2 = S.db.projects[1].id;
    var open = S.tasksInProject(pid).map(function (x) { return x.task; }).filter(function (t) { return !t.completed; });
    S.updateTask(open[0].id, { assigneeId: 'u_tor' });
    check('privatize ok', S.setProjectVisibility(pid, 'private') === true);
    check('worker auto-added', S.projectMembers(pid).some(function (m) { return m.userId === 'u_tor'; }));
    check('invite ok', !!S.inviteToProject(pid, ['u_ploy'], 'comment'));
    S.setProjectVisibility(pid2, 'private');
    S.setProjectOwner(pid2, 'u_nan');
    S.setProjectMember(pid2, 'u_nan', 'admin');
    var ho = S.applyHandover('u_nan', 'u_ploy');
    check('handover ok', !!ho && ho.total > 0, JSON.stringify(ho));
    await settle();
    var remote = S.normalizeDoc(JSON.parse(JSON.stringify(FC.doc())));
    var al = S.detectPermChanges(base, remote).map(function (a) { return a.kind + ' ' + a.ref; });
    check('pushed doc raises no permission alert', al.length === 0, al.join(', '));
    check('no local alerts', S.permAlerts({ open: true }).length === 0);
  });

  /* ---------- ตรวจรอบ 2 D19 429/503 → รอตาม Retry-After แล้วลองใหม่เอง ---------- */
  add('D19', async function () {
    await fresh();
    var t0 = S.db.tasks[0].id, t1 = S.db.tasks[1].id;
    // 429 ครั้งเดียว: ตัวเรียก Graph รอตาม Retry-After แล้วส่งซ้ำเองในคำขอเดียวกัน
    FC.failPut = [{ status: 429, headers: { 'Retry-After': '0' } }];
    S.updateTask(t0, { name: 'หลังโดนจำกัดอัตรา' });
    await settle(); await wait(50); await settle();
    check('429 retried transparently (Retry-After)', taskIn(FC.doc(), t0).name === 'หลังโดนจำกัดอัตรา' && Y.state.status === 'synced', Y.state.status);
    check('429 actually happened', FC.log.some(function (l) { return l === 'FAIL 429'; }));
    // 503 เกินจำนวนที่ตัวเรียกลองให้: ตัวซิงก์ค้าง error แล้วลองใหม่เองตามตัวจับเวลา (ไม่ต้องรอการแก้ครั้งถัดไป)
    FC.failPut = [{ status: 503 }, { status: 503 }, { status: 503 }];
    S.updateTask(t1, { name: 'ส่งหลังเซิร์ฟเวอร์กลับมา' });
    await wait(100);

    for (var i = 0; i < 20 && Y.state.status !== 'synced'; i++) await wait(100);
    await settle();
    check('503 x3 seen, then error state retried', FC.log.filter(function (l) { return l === 'FAIL 503'; }).length === 3);
    check('auto retry pushed without new edit', taskIn(FC.doc(), t1).name === 'ส่งหลังเซิร์ฟเวอร์กลับมา' && Y.state.status === 'synced' && !Y.state.dirty, Y.state.status);
  });

  /* ---------- ตรวจรอบ 2 D21 ไฟล์ใหญ่ส่งผ่าน upload session (เพดานลดลงในชุดทดสอบ) + 412 ยังรวมงานได้ ---------- */
  add('D21', async function () {
    await fresh();
    cfg.uploadSessionBytes = 20 * 1024; cfg.uploadChunkBytes = 16 * 1024;   // ให้ไฟล์ตัวอย่างถือว่าใหญ่ และแบ่งหลายท่อน
    FC.authLeak = false;
    try {
      var t0 = S.db.tasks[0].id;
      S.updateTask(t0, { name: 'ส่งเป็นท่อน ๆ ภาษาไทย' });
      await settle(); await wait(50); await settle();
      var chunks = FC.log.filter(function (l) { return l.indexOf('CHUNK') === 0; }).length;
      check('used upload session (multi-chunk)', chunks >= 2 && FC.log.some(function (l) { return /createUploadSession/.test(l); }), chunks);
      check('server has edit (UTF-8 intact)', taskIn(FC.doc(), t0).name === 'ส่งเป็นท่อน ๆ ภาษาไทย' && Y.state.status === 'synced', Y.state.status);
      check('no Authorization header sent to upload URL', FC.authLeak === false);
      // เพื่อนบันทึกตัดหน้า → createUploadSession ได้ 412 → รวม → ส่งใหม่
      FC.onPut = function () { FC.remoteEdit(function (d) { d.tasks[1].notes = 'เพื่อนแก้ระหว่างส่งไฟล์ใหญ่'; }); };
      S.updateTask(t0, { name: 'รอบสองของไฟล์ใหญ่' });
      await settle(); await wait(50); await settle();
      var doc = FC.doc();
      check('412 on session → merged & pushed', Y.state.status === 'synced' && taskIn(doc, t0).name === 'รอบสองของไฟล์ใหญ่' && doc.tasks[1].notes === 'เพื่อนแก้ระหว่างส่งไฟล์ใหญ่', Y.state.status);
    } finally { cfg.uploadSessionBytes = 0; cfg.uploadChunkBytes = 0; }
  });

  /** คืนของจริงทั้งหมด (fetch, OrbitAuth.token/profile, ค่าตั้งเวลา) แล้วล้างข้อมูลกลับเป็นตัวอย่าง
   *  เดิมจบชุดแล้ว OrbitAuth.profile() ปลอมยังค้าง และ u_me ยังมี authBy: microsoft จากไฟล์กลางจำลอง */
  function uninstall() {
    Y.stop(true);
    if (saved) {
      global.fetch = saved.fetch;
      A.token = saved.token;
      A.profile = saved.profile;
      CFG_KEYS.forEach(function (k) { if (saved.cfg[k].has) cfg[k] = saved.cfg[k].v; else delete cfg[k]; });
      saved = null;
    }
    S.wipeLocal();
  }

  async function run(ids) {
    results.length = 0;
    ids = ids || order;
    for (var i = 0; i < ids.length; i++) {
      cur = ids[i];
      try { await tests[cur](); }
      catch (e) { check('threw', false, String(e && e.stack || e)); }
    }
    uninstall();
    var fails = results.filter(function (r) { return !r.pass; });
    return { total: results.length, failed: fails.length, fails: fails };
  }

  global.SyncTests = { run: run, results: results, FC: FC, install: install, uninstall: uninstall, fresh: fresh, settle: settle, wait: wait, add: add, check: check };
})(window);
