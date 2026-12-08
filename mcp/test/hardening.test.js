/* เทสต์จากรีวิวความปลอดภัยทั้งแอป (main 87155f7) ส่วนส่วนขยาย Claude:
 * M5 มอบงานให้คนนอกโปรเจกต์ปิด · M4 prompt injection · L7 สิทธิ์/ขนาดอาร์กิวเมนต์/โทเคน · M6 ไฟล์ .mcpb ที่ตรวจสอบได้ */
'use strict';

var t = global.__mcpTest, assert = global.__assert;
var H = require('./helpers');

/** งานลับในโปรเจกต์ส่วนตัว มอบให้มานี (ไม่ได้เป็นสมาชิก) — มานีเห็นงานเพราะเป็นผู้รับผิดชอบเท่านั้น */
function secretAssignedToManee(d, ids) {
  var t0 = d.tasks.filter(function (x) { return x.id === ids.secret; })[0];
  t0.assigneeId = 'u_member1';
  S_comment(d, ids.secret, 'u_member2', 'ราคาทุนจริง 120 บาท ห้ามบอกพาร์ทเนอร์');
}
function S_comment(d, taskId, actor, text) {
  d.stories.push({ id: 'st_secret_c1', taskId: taskId, type: 'comment', actorId: actor, text: text, createdAt: '2026-12-01T03:00:00.000Z' });
}
function taskIn(e, id) { return e.doc().tasks.filter(function (x) { return x.id === id; })[0]; }

t('M5: ผู้รับผิดชอบที่ไม่ได้เป็นสมาชิกโปรเจกต์ปิด มอบงานต่อให้บุคคลภายนอกไม่ได้ (เดิมผ่านเพราะตรวจแค่โปรเจกต์ที่ตัวเองเห็น)', function () {
  var e = H.env('member', { mutate: secretAssignedToManee });
  return e.call('orbit_get_task', { task: e.ids.secret }).then(function (r) {
    assert.ok(r.ok, 'มานีเห็นงานเพราะเป็นผู้รับผิดชอบ ' + JSON.stringify(r.data));
    return e.call('orbit_update_task', { task: e.ids.secret, assignee: 'guest@partner.test' });
  }).then(function (r) {
    assert.ok(!r.ok, 'ต้องปฏิเสธ ' + JSON.stringify(r.data));
    assert.ok(/ต้องทำในแอป/.test(r.data.error), r.data.error);
    assert.ok(/ไม่ได้เป็นสมาชิก/.test(r.data.error));
    assert.deepStrictEqual(r.data.detail.outsiders, ['แขก ภายนอก']);
    assert.ok(r.raw.content[0].text.indexOf('ลับ: ราคาปีหน้า') < 0, 'ไม่บอกชื่อโปรเจกต์ปิดที่ผู้ใช้ไม่เห็น');
    assert.strictEqual(e.g.state.puts, 0);
    var tk = taskIn(e, e.ids.secret);
    assert.strictEqual(tk.assigneeId, 'u_member1');
    assert.ok((tk.followers || []).indexOf('u_guest1') < 0, 'บุคคลภายนอกไม่ได้เป็นผู้ติดตาม');
    /* มอบให้คนที่เป็นสมาชิกโปรเจกต์นั้น (สมชาย ผู้ดูแลโปรเจกต์) = ได้ */
    return e.call('orbit_update_task', { task: e.ids.secret, assignee: 'สมชาย' });
  }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
    assert.strictEqual(taskIn(e, e.ids.secret).assigneeId, 'u_member2');
  });
});

t('M5: บุคคลภายนอกยังเห็นงานลับไม่ได้หลังถูกปฏิเสธ (ตรวจจากมุมของบุคคลภายนอก)', function () {
  var e = H.env('member', { mutate: secretAssignedToManee });
  return e.call('orbit_update_task', { task: e.ids.secret, assignee: 'guest@partner.test' }).then(function (r) {
    assert.ok(!r.ok);
    var g = H.env('guest', { text: JSON.stringify(e.doc()) });
    return g.call('orbit_get_task', { task: e.ids.secret });
  }).then(function (r) {
    assert.ok(!r.ok, 'บุคคลภายนอกต้องไม่เห็นงานลับ');
    assert.ok(/ไม่พบงาน/.test(r.data.error));
  });
});

t('M5: สร้างงานย่อยใต้งานลับแล้วมอบให้คนนอก = ปฏิเสธ · มอบให้สมาชิกโปรเจกต์ = ได้', function () {
  var e = H.env('member', { mutate: secretAssignedToManee });
  return e.call('orbit_create_task', { name: 'เช็กราคาคู่แข่ง', parent_task: e.ids.secret, assignee: 'guest@partner.test' }).then(function (r) {
    assert.ok(!r.ok, JSON.stringify(r.data));
    assert.ok(/ต้องทำในแอป/.test(r.data.error), r.data.error);
    assert.strictEqual(e.g.state.puts, 0);
    return e.call('orbit_create_task', { name: 'เช็กราคาคู่แข่ง', parent_task: e.ids.secret, assignee: 'มานี' });
  }).then(function (r) {
    assert.ok(r.ok, 'มอบให้ตัวเองได้ ' + JSON.stringify(r.data));
    return e.call('orbit_create_task', { name: 'สรุปราคา', parent_task: e.ids.secret, assignee: 'somchai@orbit.test' });
  }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
  });
});

t('M5: งานในโปรเจกต์เปิด — มอบให้บุคคลภายนอกที่ไม่ได้ถูกเชิญ = ปฏิเสธ (ทั้งแก้และสร้าง) · ผู้ชมในองค์กร = ได้', function () {
  var e = H.env('member');
  return e.call('orbit_update_task', { task: e.ids.banner, assignee: 'แขก ภายนอก' }).then(function (r) {
    assert.ok(!r.ok);
    assert.ok(/ต้องทำในแอป/.test(r.data.error), r.data.error);
    return e.call('orbit_create_task', { name: 'ส่งไฟล์', project: 'p_org', assignee: 'guest@partner.test' });
  }).then(function (r) {
    assert.ok(!r.ok);
    assert.strictEqual(e.g.state.puts, 0);
    return e.call('orbit_update_task', { task: e.ids.banner, assignee: 'piti@orbit.test' });
  }).then(function (r) {
    assert.ok(r.ok, JSON.stringify(r.data));
  });
});

module.exports = { secretAssignedToManee: secretAssignedToManee };

/* ---------- L7 ---------- */

t('L7: แนบ Bearer เฉพาะ https://graph.microsoft.com/ — URL อื่น (รวมโดเมนหน้าตาคล้าย) ไม่ได้โทเคน และไม่ขอโทเคนด้วย', function () {
  var graphLib = require('../lib/graph');
  var seen = [], asked = 0;
  var g = graphLib.create({ settings: H.settings, token: function () { asked++; return Promise.resolve('TOKEN-X'); },
    fetch: function (u, o) { seen.push({ u: u, auth: (o.headers || {}).Authorization || null }); return Promise.resolve({ status: 200, ok: true, headers: { get: function () { return null; } } }); } });
  var bad = ['https://evil.test/x', 'https://graph.microsoft.com.evil.test/v1.0/me', 'https://graph.microsoft.com@evil.test/v1.0/me',
    'http://graph.microsoft.com/v1.0/me', 'https://graph.microsoft.com:8443/v1.0/me', 'https://fake-upload.test/session'];
  var chain = Promise.resolve();
  bad.forEach(function (u) { chain = chain.then(function () { return g.call(u, { headers: { Authorization: 'Bearer smuggled' } }); }); });
  return chain.then(function () {
    assert.strictEqual(asked, 0, 'ไม่ขอโทเคนสำหรับ URL ที่ไม่ใช่ Graph');
    seen.forEach(function (x) { assert.strictEqual(x.auth, null, 'ไม่มี Authorization: ' + x.u); });
    return g.call('/me/drive').then(function () { return g.call('https://graph.microsoft.com/v1.0/me'); });
  }).then(function () {
    assert.strictEqual(seen[seen.length - 2].u, 'https://graph.microsoft.com/v1.0/me/drive');
    assert.strictEqual(seen[seen.length - 2].auth, 'Bearer TOKEN-X');
    assert.strictEqual(seen[seen.length - 1].auth, 'Bearer TOKEN-X');
    assert.strictEqual(asked, 2);
    assert.ok(graphLib.isGraphUrl('https://graph.microsoft.com/v1.0/sites/x'));
    assert.ok(!graphLib.isGraphUrl('https://GRAPH.microsoft.com.evil.test/'));
  });
});

t('L7: Claude เลือกวิธีรหัสอุปกรณ์เองไม่ได้ — ใช้ได้เฉพาะเมื่อผู้ใช้ตั้ง sign_in_method = device', function () {
  var authLib = require('../lib/auth');
  var calls = [];
  var mk = function (method) {
    return authLib.create({ settings: Object.assign({}, H.settings, { signInMethod: method }), openBrowser: function () { return true; },
      fetch: function (u) {
        calls.push(u);
        return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve({ device_code: 'DC', user_code: 'ABCD', verification_uri: 'https://microsoft.com/devicelogin', expires_in: 900, interval: 60 }); } });
      } });
  };
  var a = mk('browser');
  return a.signIn({ method: 'device' }).then(function () { throw new Error('ควรถูกปฏิเสธ'); }, function (e) {
    assert.ok(/รหัสอุปกรณ์ปิดอยู่/.test(e.message), e.message);
    assert.strictEqual(calls.length, 0, 'ไม่ขอรหัสอุปกรณ์จาก Microsoft เลย');
    assert.strictEqual(a._pending(), null);
    var b = mk('device');
    return b.signIn({ method: 'device' }).then(function (r) {
      assert.strictEqual(r.method, 'device', 'ผู้ใช้เปิดเองแล้ว = ใช้ได้');
      b._pending().close();
      return b.signIn({ method: 'browser', force: true });
    }).then(function (r) {
      assert.strictEqual(r.method, 'browser', 'ขอเบราว์เซอร์ได้เสมอ');
      b._pending().close();
    });
  });
});
