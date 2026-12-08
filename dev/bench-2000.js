/* สคริปต์วัดประสิทธิภาพ Orbit ที่ ~2,000 งานในโปรเจกต์เดียว (ตรวจรอบ 2: P1, P7, หน่วยความจำ undo)
 *
 * ใช้เฉพาะโหมดตัวอย่างบนเครื่อง:  http://localhost:8262/?demo=1
 * วาง/โหลดในคอนโซล:
 *   fetch('/dev/bench-2000.js').then(r => r.text()).then(eval)
 *   __gen()        // สร้างงานเพิ่ม 2,000 งานใน p_launch (ครั้งเดียวต่อหน้าที่โหลดใหม่ล้างข้อมูล)
 *   __bench()      // คืน JSON: เวลาเป็น ms นับรวมการจัดเลย์เอาต์ (บังคับอ่านขนาดหลังแก้)
 * ล้างข้อมูลตัวอย่างก่อนเริ่มรอบใหม่: localStorage.clear() แล้วรีโหลด */
(function () {
  /* ตรวจความปลอดภัย L1 — สร้างงาน 2,000 ชิ้นลงข้อมูล รันเฉพาะ localhost ในโหมดตัวอย่าง (ไฟล์ถูกเผยแพร่บน GitHub Pages ด้วย) */
  if (!/^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.localhost)$/i.test(location.hostname) || !/[?&]demo=1\b/.test(location.search)) {
    console.warn('dev/bench-2000.js รันได้เฉพาะ http://localhost:<port>/?demo=1 — ไม่รันบนเว็บจริง');
    return;
  }
  var S = window.Store, O = window.Orbit;
  function t(fn) {
    var a = performance.now();
    fn();
    document.body.getBoundingClientRect();     // บังคับให้คำนวณเลย์เอาต์ ไม่งั้นนับแค่เวลา JS
    return Math.round(performance.now() - a);
  }
  function mem() { return performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null; }

  window.__gen = function () {
    var names = [];
    for (var i = 0; i < 2000; i++) names.push('งานทดสอบ ' + i);
    var p = S.project('p_launch');
    var sec = (p.sections[0] || {}).id;
    return t(function () { S.createTasks(names, 'p_launch', sec); });
  };

  window.__bench = function () {
    var r = {}, a = [], i;
    O.state.route = { type: 'project', id: 'p_launch', view: 'list' };
    r.renderList = t(function () { O.render(); });
    r.renderList2 = t(function () { O.render(); });
    var tasks = S.tasksInProject('p_launch');
    var tk = tasks[tasks.length - 5].task;
    for (i = 0; i < 3; i++) a.push(t(function () { S.updateTask(tk.id, { name: 'rename ' + i }); }));
    r.rename = a; a = [];
    for (i = 0; i < 3; i++) a.push(t(function () { S.updateTask(tk.id, { completed: i % 2 === 0 }); }));
    r.complete = a; a = [];
    for (i = 0; i < 3; i++) a.push(t(function () { S.updateTask(tk.id, { dueOn: '2026-12-1' + i }); }));
    r.dueDate = a;
    var v = O.state.views.p_launch;
    r.filterOn = t(function () { v.q = 'ทดสอบ 19'; O.render(); });
    r.filterOff = t(function () { v.q = ''; O.render(); });
    r.rows = document.querySelectorAll('.tr').length;
    r.els = document.getElementsByTagName('*').length;
    r.mem0 = mem();
    for (i = 0; i < 30; i++) S.updateTask(tk.id, { name: 'edit ' + i });
    r.mem30 = mem();
    r.jsonKB = Math.round(JSON.stringify(S.db).length / 1024);
    S.undo();
    r.nameAfterUndo = S.task(tk.id).name;           // ต้องเป็น 'edit 28'
    return JSON.stringify(r);
  };
})();
