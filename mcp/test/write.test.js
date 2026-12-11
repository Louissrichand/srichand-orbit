/* เครื่องมือเขียน — ผ่านด่านของ Store, ติดป้าย "ผ่าน Claude", If-Match/412, ตรวจก่อนส่ง, รุ่นใหม่กว่า, สวิตช์ปิด */
'use strict';

var t = global.__mcpTest, assert = global.__assert;
var H = require('./helpers');

function storiesOf(doc, taskId) { return doc.stories.filter(function (s) { return s.taskId === taskId; }); }

t('เขียน: สร้างงานในเซกชัน มอบให้คนอื่น — ส่งด้วย If-Match ประวัติติดป้ายผ่าน Claude มี _m และแจ้งเตือนผู้รับ', function () {
  var e = H.env('member');
  return e.call('orbit_create_task', { name: 'ทำวิดีโอรีวิว', project: 'เปิดตัวสินค้าใหม่', section: 'กำลังทำ', assignee: 'สมชาย',
    due_on: '2026-12-15', description: 'ยาว 30 วินาที' }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    assert.strictEqual(r.data.task.assignee.email, 'somchai@orbit.test');
    assert.strictEqual(r.data.task.due_th, '15 ธ.ค. 2569');
    assert.strictEqual(r.data.task.projects[0].untrusted_text.section, 'กำลังทำ');
    assert.strictEqual(e.g.state.puts, 1);
    var put = e.g.log.filter(function (x) { return x.method === 'PUT'; })[0];
    assert.ok(put.ifMatch, 'PUT ต้องมี If-Match');
    var d = e.doc();
    var nt = d.tasks.filter(function (x) { return x.name === 'ทำวิดีโอรีวิว'; })[0];
    assert.ok(nt && nt._m, 'มีตัวประทับ _m ให้การรวมสามทาง');
    assert.strictEqual(nt.createdBy, 'u_member1');
    assert.strictEqual(nt.notes, 'ยาว 30 วินาที');
    var st = storiesOf(d, nt.id);
    assert.ok(st.length && st.every(function (s) { return s.via === 'claude' && s.actorId === 'u_member1'; }));
    assert.ok(d.notifications.some(function (n) { return n.userId === 'u_member2' && n.taskId === nt.id && n.kind === 'assigned'; }));
    assert.ok(!('currentUserId' in d), 'ไม่ส่งตัวตนของเครื่องขึ้นไฟล์กลาง');
  });
});

t('เขียน: งานย่อย และงานส่วนตัว (ไม่มีโปรเจกต์)', function () {
  var e = H.env('member');
  return e.call('orbit_create_task', { name: 'ตัดต่อรูป', parent_task: e.ids.launch, assignee: 'me' }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    assert.strictEqual(r.data.task.parent.id, e.ids.launch);
    return e.call('orbit_create_task', { name: 'โทรหาลูกค้า', due_on: H.plus(1) });
  }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    assert.deepStrictEqual(r.data.task.projects, []);
    assert.strictEqual(e.g.state.puts, 2);
  });
});

t('สิทธิ์: ผู้ชมสร้าง/แก้/ทำเสร็จไม่ได้ · ความเห็นก็ไม่ได้ · ไม่มีการส่งขึ้นเลย', function () {
  var e = H.env('viewer');
  return e.call('orbit_create_task', { name: 'x', project: 'p_org' }).then(function (r) {
    assert.ok(!r.ok);
    return e.call('orbit_update_task', { task: e.ids.banner, name: 'y' });
  }).then(function (r) {
    assert.ok(!r.ok);
    return e.call('orbit_complete_task', { task: e.ids.banner });
  }).then(function (r) {
    assert.ok(!r.ok);
    return e.call('orbit_add_comment', { task: e.ids.banner, text: 'hi' });
  }).then(function (r) {
    assert.ok(!r.ok);
    assert.strictEqual(e.g.state.puts, 0);
  });
});

t('สิทธิ์: บุคคลภายนอกแก้งานในโปรเจกต์ที่ถูกเชิญได้ แต่มองไม่เห็นโปรเจกต์อื่น · สมาชิกสร้างในโปรเจกต์ส่วนตัวที่ไม่ได้อยู่ไม่ได้', function () {
  var e = H.env('guest');
  return e.call('orbit_update_task', { task: e.ids.guestTask, due_on: H.plus(4) }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    return e.call('orbit_create_task', { name: 'x', project: 'p_org' });
  }).then(function (r) {
    assert.ok(!r.ok);
    assert.ok(/ไม่พบโปรเจกต์/.test(r.data.error));
    var e2 = H.env('member');
    return e2.call('orbit_create_task', { name: 'x', project: 'ลับ: ราคาปีหน้า' }).then(function (r2) {
      assert.ok(!r2.ok);
      assert.strictEqual(e2.g.state.puts, 0);
    });
  });
});

t('สิทธิ์: มอบงานในโปรเจกต์ให้คนที่มองไม่เห็นโปรเจกต์นั้น = ปฏิเสธ (ให้ไปทำในแอปที่ถามยืนยัน)', function () {
  var e = H.env('member2');
  return e.call('orbit_create_task', { name: 'ตรวจราคา', project: 'p_priv', assignee: 'มานี' }).then(function (r) {
    assert.ok(!r.ok);
    assert.ok(/ไม่ได้เป็นสมาชิก/.test(r.data.error));
    return e.call('orbit_create_task', { name: 'แจ้งพาร์ทเนอร์', project: 'p_org', assignee: 'guest@partner.test' });
  }).then(function (r) {
    assert.ok(!r.ok, 'บุคคลภายนอกไม่เห็นโปรเจกต์ที่ไม่ได้ถูกเชิญ');
    assert.strictEqual(e.g.state.puts, 0);
  });
});

t('เขียน: แก้งาน — วัน ผู้รับผิดชอบ ย้ายเซกชัน ค่าฟิลด์ตามชื่อ ความสำคัญ (ทั้งหมดในการส่งครั้งเดียว)', function () {
  var e = H.env('member');
  return e.call('orbit_update_task', { task: e.ids.launch, due_on: '2026-12-20', assignee: null, section: 'กำลังทำ',
    fields: { 'ช่องทาง': 'shopee', 'งบ (บาท)': '12,500', 'แพลตฟอร์ม': 'web, App', 'ผู้ดูแลงบ': 'สมชาย', 'วันเปิดขาย': '2027-01-05' }, priority: 'สูง' }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    assert.strictEqual(e.g.state.puts, 1);
    var d = e.doc();
    var tk = d.tasks.filter(function (x) { return x.id === e.ids.launch; })[0];
    assert.strictEqual(tk.dueOn, '2026-12-20');
    assert.strictEqual(tk.assigneeId, null);
    assert.strictEqual(tk.priority, 'high');
    var m = d.memberships.filter(function (x) { return x.taskId === e.ids.launch; })[0];
    assert.strictEqual(m.sectionId, 's_doing');
    var fv = function (fid) { var x = d.fieldValues.filter(function (v) { return v.taskId === e.ids.launch && v.fieldId === fid; })[0]; return x && x.value; };
    assert.strictEqual(fv('f_ch'), 'Shopee');
    assert.strictEqual(fv('f_budget'), 12500);
    assert.deepStrictEqual(fv('f_tags'), ['Web', 'App']);
    assert.strictEqual(fv('f_owner'), 'u_member2');
    assert.strictEqual(fv('f_go'), '2027-01-05');
    assert.ok(storiesOf(d, e.ids.launch).some(function (s) { return s.via === 'claude' && /เลื่อนกำหนดส่ง/.test(s.text); }));
  });
});

t('เขียน: แก้งานผิดหนึ่งช่อง = ไม่แก้อะไรเลย (ตัวเลือกไม่มีจริง / ฟิลด์ไม่มี / วันที่ผิด)', function () {
  var e = H.env('member');
  return e.call('orbit_update_task', { task: e.ids.launch, name: 'ชื่อใหม่', fields: { 'ช่องทาง': 'Amazon' } }).then(function (r) {
    assert.ok(!r.ok);
    assert.deepStrictEqual(r.data.detail.options, ['Shopee', 'Lazada', 'TikTok']);
    return e.call('orbit_update_task', { task: e.ids.launch, fields: { 'ไม่มีฟิลด์นี้': 1 } });
  }).then(function (r) {
    assert.ok(!r.ok);
    return e.call('orbit_update_task', { task: e.ids.launch, due_on: '2026-02-30' });
  }).then(function (r) {
    assert.ok(!r.ok);
    assert.strictEqual(e.g.state.puts, 0);
    return e.call('orbit_get_task', { task: e.ids.launch });
  }).then(function (r) {
    assert.strictEqual(r.data.untrusted_text.name, 'เตรียมหน้าร้าน Shopee', 'ของในหน่วยความจำต้องถูกโหลดใหม่ ไม่ค้างค่าที่ยกเลิก');
  });
});

t('ทำเสร็จ: ฟิลด์ที่ต้องกรอกก่อนเสร็จ → บอกชื่อฟิลด์ · กรอกแล้วทำเสร็จได้ · reopen ได้', function () {
  var e = H.env('member');
  return e.call('orbit_complete_task', { task: e.ids.launch }).then(function (r) {
    assert.ok(!r.ok);
    assert.deepStrictEqual(r.data.detail.missing_fields, ['ช่องทาง']);
    assert.strictEqual(e.g.state.puts, 0);
    return e.call('orbit_update_task', { task: e.ids.launch, fields: { 'ช่องทาง': 'TikTok' } });
  }).then(function () {
    return e.call('orbit_complete_task', { task: e.ids.launch });
  }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    var tk = e.task(e.ids.launch);
    assert.strictEqual(tk.completed, true);
    assert.strictEqual(tk.completedBy, 'u_member1');
    return e.call('orbit_complete_task', { task: e.ids.launch });
  }).then(function (r) {
    assert.ok(r.ok);
    assert.strictEqual(r.data.changed, false);
    return e.call('orbit_complete_task', { task: e.ids.launch, reopen: true });
  }).then(function (r) {
    assert.ok(r.ok);
    assert.strictEqual(e.task(e.ids.launch).completed, false);
    assert.strictEqual(e.g.state.puts, 3);
  });
});

t('ทำเสร็จ: งานขออนุมัติปิดด้วยปุ่มอนุมัติในแอปเท่านั้น (flags.json เปิด approvals)', function () {
  var e = H.env('admin', { flags: { approvals: true } });
  return e.call('orbit_complete_task', { task: e.ids.approval }).then(function (r) {
    assert.ok(!r.ok);
    assert.ok(/อนุมัติ/.test(r.data.error));
    assert.strictEqual(e.g.state.puts, 0);
  });
});

t('ซ่อนการขออนุมัติ (ค่าเริ่มต้น): งานขออนุมัติเดิมทำเสร็จได้เหมือนงานทั่วไป ข้อมูลอนุมัติไม่ถูกแตะ', function () {
  var e = H.env('admin');
  return e.call('orbit_get_task', { task: e.ids.approval }).then(function (r) {
    assert.ok(r.ok);
    assert.strictEqual(r.data.approval, undefined);
    assert.strictEqual(r.data.type, undefined);
    return e.call('orbit_complete_task', { task: e.ids.approval });
  }).then(function (r) {
    /* เหมือนงานทั่วไป: ต้องกรอกฟิลด์บังคับของโปรเจกต์ก่อน (งานขออนุมัติเคยข้ามด่านนี้) */
    assert.ok(!r.ok);
    assert.deepStrictEqual(r.data.detail.missing_fields, ['ช่องทาง']);
    return e.call('orbit_update_task', { task: e.ids.approval, fields: { 'ช่องทาง': 'TikTok' } });
  }).then(function () {
    return e.call('orbit_complete_task', { task: e.ids.approval });
  }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    var t = e.task(e.ids.approval);
    assert.strictEqual(t.completed, true);
    assert.strictEqual(t.type, 'approval');
  });
});

t('ความเห็น: @กล่าวถึงด้วยชื่อ → ใส่ @ชื่อเต็มในข้อความ คนที่ถูกกล่าวถึงได้แจ้งเตือน และเป็นผู้ติดตาม · ตอบกลับได้', function () {
  var e = H.env('member');
  var cid;
  return e.call('orbit_add_comment', { task: e.ids.banner, text: 'ช่วยตรวจขนาดไฟล์ด้วย', mention: ['สมชาย'] }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    assert.strictEqual(r.data.comment.untrusted_text.text, '@สมชาย รักงาน ช่วยตรวจขนาดไฟล์ด้วย');
    assert.deepStrictEqual(r.data.untrusted_text.mentioned, ['สมชาย รักงาน']);
    cid = r.data.comment.id;
    var d = e.doc();
    assert.ok(d.notifications.some(function (n) { return n.userId === 'u_member2' && n.kind === 'mention'; }));
    var tk = d.tasks.filter(function (x) { return x.id === e.ids.banner; })[0];
    assert.ok(tk.followers.indexOf('u_member2') >= 0);
    assert.strictEqual(d.stories.filter(function (s) { return s.id === cid; })[0].via, 'claude');
    return e.call('orbit_add_comment', { task: e.ids.banner, text: 'ขอบคุณ', reply_to: cid });
  }).then(function (r) {
    assert.ok(r.ok);
    var d = e.doc();
    assert.strictEqual(d.stories.filter(function (s) { return s.id === r.data.comment.id; })[0].parentId, cid);
    return e.call('orbit_add_comment', { task: e.ids.banner, text: 'x', reply_to: 'st_nope' });
  }).then(function (r) {
    assert.ok(!r.ok);
  });
});

t('412: เพื่อนแก้ไฟล์ระหว่างบันทึก → โหลดใหม่ ทำซ้ำ งานของทั้งสองฝั่งอยู่ครบ', function () {
  var raced = false;
  var e = H.env('member', { fetchWrap: function (f, g) {
    return function (url, o) {
      if (!raced && o && o.method === 'PUT') {
        raced = true;
        g.remoteEdit(function (d) { d.tasks.filter(function (x) { return x.name === 'ข่าวประชาสัมพันธ์'; })[0].name = 'ข่าว PR (เพื่อนแก้)'; });
      }
      return f(url, o);
    };
  } });
  return e.call('orbit_create_task', { name: 'งานจาก Claude', project: 'p_org' }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    var puts = e.g.log.filter(function (x) { return x.method === 'PUT'; });
    assert.strictEqual(puts.length, 2, 'ครั้งแรกได้ 412 ครั้งที่สองสำเร็จ');
    var names = e.doc().tasks.map(function (x) { return x.name; });
    assert.ok(names.indexOf('ข่าว PR (เพื่อนแก้)') >= 0, 'งานของเพื่อนไม่หาย');
    assert.strictEqual(names.filter(function (n) { return n === 'งานจาก Claude'; }).length, 1, 'ไม่สร้างซ้ำ');
  });
});

t('412: ชนซ้ำทุกครั้ง → หยุดหลัง 3 รอบ ไม่เขียน และบอกผู้ใช้', function () {
  var e = H.env('member', { fetchWrap: function (f, g) {
    return function (url, o) {
      if (o && o.method === 'PUT') g.remoteEdit(function (d) { d.settings = d.settings || {}; d.settings.touch = (d.settings.touch || 0) + 1; });
      return f(url, o);
    };
  } });
  return e.call('orbit_create_task', { name: 'ชนตลอด', project: 'p_org' }).then(function (r) {
    assert.ok(!r.ok);
    assert.ok(/พร้อมกัน/.test(r.data.error));
    assert.strictEqual(e.g.state.puts, 0);
    assert.strictEqual(e.g.log.filter(function (x) { return x.method === 'PUT'; }).length, 3);
  });
});

t('ตรวจก่อนส่ง: validateUpload ไม่ผ่าน = ไม่ส่ง · การเปลี่ยนสิทธิ์ผ่าน MCP = ไม่ส่ง', function () {
  var e = H.env('admin');
  var ToolError = require('../lib/orbit').ToolError;
  return e.orbit.write(function () {
    H.S.db.memberships.push({ id: 'm_bad', taskId: 't_ghost', projectId: 'p_nope', sectionId: 's_x', position: 1 });
    H.S.commit();
    return { done: true };
  }).then(function () { throw new Error('ควรถูกปฏิเสธ'); }, function (err) {
    assert.ok(err.toolError, String(err));
    assert.ok(/ไม่ผ่านการตรวจ/.test(err.message));
    assert.strictEqual(e.g.state.puts, 0);
    return e.orbit.write(function () {
      H.S.db.users.filter(function (u) { return u.id === 'u_member1'; })[0].role = 'admin';
      H.S.commit();
      return {};
    });
  }).then(function () { throw new Error('ควรถูกปฏิเสธ'); }, function (err) {
    assert.ok(/สิทธิ์/.test(err.message), err.message);
    assert.strictEqual(e.g.state.puts, 0);
    void ToolError;
  });
});

t('D5: ไฟล์กลางมาจากแอปรุ่นใหม่กว่า → ไม่เขียน', function () {
  var e = H.env('member', { mutate: function (d) { d.version = H.S.SCHEMA + 1; } });
  return e.call('orbit_create_task', { name: 'x', project: 'p_org' }).then(function (r) {
    assert.ok(!r.ok);
    assert.ok(/รุ่นใหม่กว่า/.test(r.data.error));
    assert.strictEqual(e.g.state.puts, 0);
  });
});

t('สวิตช์ปิด: flags.json mcpWrites=false → เขียนไม่ได้ อ่านได้', function () {
  var e = H.env('member', { flags: { mcpWrites: false } });
  return e.call('orbit_create_task', { name: 'x', project: 'p_org' }).then(function (r) {
    assert.ok(!r.ok);
    assert.ok(/mcpWrites/.test(r.data.error));
    return e.call('orbit_my_tasks');
  }).then(function (r) {
    assert.ok(r.ok);
    assert.strictEqual(e.g.state.puts, 0);
  });
});

t('ไม่มีไฟล์ข้อมูลกลาง → บอกให้ตั้งในแอป ไม่สร้างไฟล์เอง', function () {
  var e = H.env('member', { text: null });
  return e.call('orbit_create_task', { name: 'x' }).then(function (r) {
    assert.ok(!r.ok);
    assert.ok(/ไม่พบไฟล์ข้อมูลกลาง/.test(r.data.error));
    assert.ok(e.g.log.every(function (x) { return x.method === 'GET'; }), 'ไม่มีการเขียนใด ๆ');
  });
});

t('Graph: 503 ลองใหม่เอง · ไฟล์ใหญ่ส่งผ่าน upload session (ไม่แนบ Authorization ที่ URL ของ session)', function () {
  var e = H.env('member', { graphOpts: { uploadSessionBytes: 1000, chunkBytes: 4096 } });
  e.g.state.failNext = 1;
  return e.call('orbit_create_task', { name: 'ไฟล์ใหญ่', project: 'p_org' }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    assert.ok(e.g.log.some(function (x) { return /createUploadSession$/.test(x.path); }));
    var chunks = e.g.log.filter(function (x) { return /fake-upload\.test/.test(x.path); });
    assert.ok(chunks.length > 1);
    assert.ok(chunks.every(function (x) { return !x.auth; }));
    assert.ok(e.doc().tasks.some(function (x) { return x.name === 'ไฟล์ใหญ่'; }));
  });
});

t('ไม่มีเครื่องมือลบ/จัดการสมาชิก และการเขียนไม่เปลี่ยนรายชื่อผู้ใช้/บทบาท/lastSeenAt', function () {
  var e = H.env('member');
  var before;
  return e.call('orbit_whoami').then(function () {
    before = JSON.stringify(e.doc().users);
    return e.call('orbit_create_task', { name: 'ทดสอบ', project: 'p_org' });
  }).then(function (r) {
    assert.ok(r.ok);
    assert.strictEqual(JSON.stringify(e.doc().users.map(function (u) { var c = Object.assign({}, u); delete c._m; return c; })),
      JSON.stringify(JSON.parse(before).map(function (u) { var c = Object.assign({}, u); delete c._m; return c; })));
    assert.ok(!e.doc().audit.some(function (a) { return /^auth\./.test(a.action); }), 'ไม่ลงบันทึกเข้าสู่ระบบแทนแอป');
  });
});
