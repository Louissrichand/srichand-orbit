/* เครื่องมืออ่าน — เห็นเท่าที่แอปให้เห็น (สมาชิก / ผู้ชม / บุคคลภายนอก / โปรเจกต์ส่วนตัว) */
'use strict';

var t = global.__mcpTest, assert = global.__assert;
var H = require('./helpers');

function names(list) { return list.map(function (x) { return x.untrusted_text.name; }).sort(); }

t('อ่าน: ยังไม่ล็อกอิน — whoami บอกให้ sign in, เครื่องมืออื่นตอบ error ที่บอกให้เรียก orbit_sign_in', function () {
  var e = H.env(null);
  return e.call('orbit_whoami').then(function (r) {
    assert.ok(r.ok);
    assert.strictEqual(r.data.signed_in, false);
    return e.call('orbit_list_projects');
  }).then(function (r) {
    assert.ok(!r.ok);
    assert.ok(/orbit_sign_in/.test(r.data.error));
    assert.strictEqual(e.g.log.length, 0, 'ยังไม่ล็อกอินต้องไม่เรียก Graph เลย');
  });
});

t('อ่าน: whoami ของสมาชิก — บทบาท จำนวนโปรเจกต์ งานค้าง', function () {
  var e = H.env('member');
  return e.call('orbit_whoami').then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    assert.strictEqual(r.data.user.email, 'manee@orbit.test');
    assert.strictEqual(r.data.user.role, 'สมาชิก');
    assert.strictEqual(r.data.visible_projects, 2);
    assert.strictEqual(r.data.my_open_tasks.overdue, 1);
    assert.strictEqual(r.data.my_open_tasks.today, 1);
    assert.ok(e.g.log.every(function (x) { return x.auth; }), 'ทุกคำขอ Graph ต้องแนบโทเคน');
  });
});

t('อ่าน: รายการโปรเจกต์ตามบทบาท — โปรเจกต์ส่วนตัวเห็นเฉพาะสมาชิก บุคคลภายนอกเห็นเฉพาะที่ถูกเชิญ', function () {
  var expect = {
    admin: ['งานกับพาร์ทเนอร์', 'ลับ: ราคาปีหน้า', 'เปิดตัวสินค้าใหม่'],
    member: ['งานกับพาร์ทเนอร์', 'เปิดตัวสินค้าใหม่'],
    member2: ['งานกับพาร์ทเนอร์', 'ลับ: ราคาปีหน้า', 'เปิดตัวสินค้าใหม่'],
    guest: ['งานกับพาร์ทเนอร์'],
    viewer: ['งานกับพาร์ทเนอร์', 'เปิดตัวสินค้าใหม่']
  };
  var chain = Promise.resolve();
  Object.keys(expect).forEach(function (who) {
    chain = chain.then(function () {
      var e = H.env(who);
      return e.call('orbit_list_projects').then(function (r) {
        assert.ok(r.ok, who + ' ' + JSON.stringify(r.data));
        assert.deepStrictEqual(names(r.data.projects), expect[who].slice().sort(), who);
        r.data.projects.forEach(function (p) { assert.ok(/^https:\/\/louissrichand\.github\.io\/srichand-orbit\/#\/project\/p_/.test(p.link)); });
      });
    });
  });
  return chain.then(function () {
    var e = H.env('viewer');
    return e.call('orbit_list_projects').then(function (r) {
      assert.ok(r.data.projects.every(function (p) { return p.my_access === 'ดูได้อย่างเดียว'; }), 'ผู้ชมได้สิทธิ์ดูอย่างเดียวแม้ถูกเชิญแบบแก้ไขได้');
    });
  });
});

t('อ่าน: ค้นหางาน — งานในโปรเจกต์ส่วนตัวไม่โผล่ให้คนนอก และ get_task ตอบว่าไม่พบ', function () {
  var e = H.env('member');
  return e.call('orbit_search_tasks', { text: 'ราคา' }).then(function (r) {
    assert.ok(r.ok);
    assert.strictEqual(r.data.total, 0);
    return e.call('orbit_get_task', { task: e.ids.secret });
  }).then(function (r) {
    assert.ok(!r.ok);
    assert.ok(/ไม่พบงาน/.test(r.data.error));
    var e2 = H.env('member2');
    return e2.call('orbit_search_tasks', { text: 'ราคา' }).then(function (r2) {
      assert.strictEqual(r2.data.total, 1);
      assert.strictEqual(r2.data.tasks[0].projects[0].untrusted_text.name, 'ลับ: ราคาปีหน้า');
    });
  });
});

t('อ่าน: ค้นหางาน — กรองโปรเจกต์/เซกชัน/ผู้รับผิดชอบ me/กำหนดส่ง และแบ่งหน้า', function () {
  var e = H.env('member');
  return e.call('orbit_search_tasks', { project: 'เปิดตัวสินค้า', assignee: 'me' }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    assert.deepStrictEqual(names(r.data.tasks), ['ถ่ายรูปสินค้า', 'ออกแบบแบนเนอร์', 'เตรียมหน้าร้าน Shopee'].sort());
    return e.call('orbit_search_tasks', { project: 'p_org', section: 'กำลังทำ' });
  }).then(function (r) {
    assert.deepStrictEqual(names(r.data.tasks), ['ออกแบบแบนเนอร์']);
    return e.call('orbit_search_tasks', { due_before: H.plus(0), assignee: 'me' });
  }).then(function (r) {
    assert.deepStrictEqual(names(r.data.tasks), ['ออกแบบแบนเนอร์', 'เตรียมหน้าร้าน Shopee'].sort());
    assert.strictEqual(r.data.tasks[0].due_on, H.plus(-2), 'เรียงตามกำหนดส่ง');
    assert.ok(/^\d{1,2} [ก-ฮ.]+ 25\d\d$/.test(r.data.tasks[0].due_th), 'วันที่แบบไทย พ.ศ. ' + r.data.tasks[0].due_th);
    return e.call('orbit_search_tasks', { limit: 2, offset: 0 });
  }).then(function (r) {
    assert.strictEqual(r.data.tasks.length, 2);
    assert.strictEqual(r.data.next_offset, 2);
    assert.ok(r.data.total > 2);
    return e.call('orbit_search_tasks', { due_before: '15/12/2026' });
  }).then(function (r) {
    assert.ok(!r.ok);
    assert.ok(/YYYY-MM-DD/.test(r.data.error));
  });
});

t('อ่าน: get_task — ฟิลด์ งานย่อย ความเห็น ลิงก์ และไม่เปิดชื่อโปรเจกต์ส่วนตัวให้ผู้รับผิดชอบที่ไม่ใช่สมาชิก', function () {
  var e = H.env('member', { mutate: function (d, ids) {
    var t0 = d.tasks.filter(function (x) { return x.id === ids.secret; })[0];
    t0.assigneeId = 'u_member1';                                  // มอบงานลับให้มานี (คู่กรณีเห็นงานได้ แต่ไม่ใช่โปรเจกต์)
    var t1 = d.tasks.filter(function (x) { return x.id === ids.launch; })[0];
    t1.attachments = [{ id: 'fa_1', name: 'brief.pdf', url: 'https://contoso.sharepoint.com/x/brief.pdf', webUrl: 'https://contoso.sharepoint.com/x/brief.pdf', size: 100 },
      { id: 'fa_2', name: 'logo.png', url: 'data:image/png;base64,AAAA', size: 4 }];
  } });
  return e.call('orbit_get_task', { task: e.ids.launch }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    assert.strictEqual(r.data.untrusted_text.name, 'เตรียมหน้าร้าน Shopee');
    assert.ok(!('name' in r.data), 'ชื่องานอยู่ใต้ untrusted_text เท่านั้น');
    assert.strictEqual(r.data.subtasks.length, 1);
    assert.strictEqual(r.data.untrusted_text.comments.length, 1);
    assert.strictEqual(r.data.untrusted_text.comments[0].text, 'เริ่มทำภาพปกแล้ว');
    assert.strictEqual(r.data.attachments[0].untrusted_text.link, 'https://contoso.sharepoint.com/x/brief.pdf');
    assert.strictEqual(r.data.attachments[1].untrusted_text.link, null, 'ไม่ส่งเนื้อไฟล์ที่ฝังในข้อมูล');
    assert.ok(r.raw.content[0].text.indexOf('base64') < 0);
    assert.ok(r.data.link.indexOf('#/project/p_org/list/' + e.ids.launch) > 0);
    return e.call('orbit_get_task', { task: e.ids.secret });
  }).then(function (r) {
    assert.ok(r.ok, 'ผู้รับผิดชอบเห็นงานของตัวเอง');
    assert.deepStrictEqual(r.data.projects, []);
    assert.strictEqual(r.data.other_projects_hidden, 1);
    assert.ok(r.raw.content[0].text.indexOf('ลับ: ราคาปีหน้า') < 0, 'ไม่เปิดชื่อโปรเจกต์ส่วนตัว');
    assert.ok(/#\/task\//.test(r.data.link));
  });
});

t('อ่าน: get_project — เซกชัน จำนวนงาน ฟิลด์ ฟิลด์ต้องกรอก สมาชิก', function () {
  var e = H.env('member');
  return e.call('orbit_get_project', { project: 'p_org' }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    assert.deepStrictEqual(r.data.sections.map(function (s) { return s.untrusted_text.name; }), ['รอเริ่ม', 'กำลังทำ', 'เสร็จแล้ว']);
    assert.strictEqual(r.data.sections[0].open_tasks, 3);
    var ch = r.data.fields.filter(function (f) { return f.untrusted_text.name === 'ช่องทาง'; })[0];
    assert.deepStrictEqual(ch.untrusted_text.options, ['Shopee', 'Lazada', 'TikTok']);
    assert.strictEqual(ch.required_to_complete, true);
    assert.strictEqual(r.data.uses_priority, true);
    return e.call('orbit_get_project', { project: 'ลับ' });
  }).then(function (r) {
    assert.ok(!r.ok, 'ไม่พบโปรเจกต์ส่วนตัว');
  });
});

t('อ่าน: my_tasks แบ่งกลุ่มแบบหน้างานของฉัน และ list_people มีแต่คนจริงที่ใช้งานอยู่', function () {
  var e = H.env('member');
  return e.call('orbit_my_tasks').then(function (r) {
    assert.ok(r.ok);
    assert.deepStrictEqual(names(r.data.overdue.tasks), ['เตรียมหน้าร้าน Shopee']);
    assert.deepStrictEqual(names(r.data.due_today.tasks), ['ออกแบบแบนเนอร์']);
    assert.deepStrictEqual(names(r.data.later.tasks), ['งานส่วนตัวของมานี']);
    return e.call('orbit_list_people');
  }).then(function (r) {
    var em = r.data.people.map(function (p) { return p.email; });
    assert.ok(em.indexOf('somchai@orbit.test') >= 0);
    assert.ok(em.indexOf('off@orbit.test') < 0, 'ไม่มีคนที่ปิดบัญชี');
    assert.ok(em.indexOf('gone@orbit.test') < 0, 'ไม่มีคนที่ถูกนำออก');
    return e.call('orbit_list_people', { query: 'สมชาย' });
  }).then(function (r) {
    assert.strictEqual(r.data.total, 1);
  });
});

t('ตัวตน: ถูกนำออก / ปิดบัญชี / อีเมลที่ผู้ดูแลเพิ่มไว้แต่ยังไม่เคยเข้า / ไม่ใช่สมาชิก = ไม่ได้อะไรเลย', function () {
  var cases = [
    [H.USERS.removed, /นำออก/],
    [H.USERS.off, /ปิดการใช้งาน/],
    [{ id: 'u_realoid999', name: 'คนใหม่', email: 'new@orbit.test' }, /เข้าสู่ระบบครั้งแรก/],
    [{ id: 'u_stranger', name: 'คนแปลกหน้า', email: 'x@other.test' }, /ยังไม่เป็นสมาชิก/]
  ];
  var chain = Promise.resolve();
  cases.forEach(function (c) {
    chain = chain.then(function () {
      var e = H.env(c[0]);
      return e.call('orbit_search_tasks', {}).then(function (r) {
        assert.ok(!r.ok, c[0].email);
        assert.ok(c[1].test(r.data.error), r.data.error);
        return e.call('orbit_create_task', { name: 'x', project: 'p_org' });
      }).then(function (r) {
        assert.ok(!r.ok);
        assert.strictEqual(e.g.state.puts, 0);
      });
    });
  });
  return chain;
});

t('อ่าน: ไฟล์กลางจากแอปรุ่นใหม่กว่า — อ่านได้พร้อมคำเตือน', function () {
  var e = H.env('member', { mutate: function (d) { d.version = H.S.SCHEMA + 1; } });
  return e.call('orbit_list_projects').then(function (r) {
    assert.ok(r.ok);
    assert.ok(/รุ่นใหม่กว่า/.test(r.data.warning));
  });
});

t('อ่าน: ใช้ของที่โหลดไว้เมื่อ eTag ไม่เปลี่ยน (ไม่ดาวน์โหลดซ้ำ) และโหลดใหม่เมื่อเพื่อนแก้', function () {
  var e = H.env('member');
  var downloads = function () { return e.g.log.filter(function (x) { return /\/content$/.test(x.path) && x.method === 'GET'; }).length; };
  return e.call('orbit_list_projects').then(function () {
    return e.call('orbit_my_tasks');
  }).then(function () {
    assert.strictEqual(downloads(), 1);
    e.g.remoteEdit(function (d) { d.tasks.filter(function (x) { return x.name === 'ออกแบบแบนเนอร์'; })[0].name = 'ออกแบบแบนเนอร์ v2'; });
    return e.call('orbit_search_tasks', { text: 'v2' });
  }).then(function (r) {
    assert.strictEqual(downloads(), 2);
    assert.strictEqual(r.data.total, 1);
  });
});
