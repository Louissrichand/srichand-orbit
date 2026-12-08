/* เข้าสู่ระบบ — PKCE + loopback, รหัสอุปกรณ์, ต่ออายุ, ตรวจองค์กร/แอป, ไม่มีโทเคนในบันทึก (ไม่ต่อ Microsoft จริง) */
'use strict';

var t = global.__mcpTest, assert = global.__assert;
var crypto = require('crypto');
var http = require('http');
var authLib = require('../lib/auth');
var log = require('../lib/log');
var H = require('./helpers');

var TENANT = H.settings.tenantId, CLIENT = H.settings.clientId;

function b64u(o) { return Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function jwt(claims) { return b64u({ alg: 'none' }) + '.' + b64u(claims) + '.sig'; }
function idToken(extra) {
  return jwt(Object.assign({ aud: CLIENT, tid: TENANT, oid: 'member1', name: 'มานี ใจดี', preferred_username: 'Manee@orbit.test' }, extra || {}));
}
function reply(status, obj) {
  return Promise.resolve({ ok: status >= 200 && status < 300, status: status,
    text: function () { return Promise.resolve(JSON.stringify(obj)); }, json: function () { return Promise.resolve(obj); } });
}
function parseForm(body) {
  var o = {};
  String(body).split('&').forEach(function (kv) { var p = kv.split('='); o[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); });
  return o;
}
function get(url) {
  return new Promise(function (resolve, reject) {
    http.get(url, function (res) { var b = ''; res.on('data', function (d) { b += d; }); res.on('end', function () { resolve({ status: res.statusCode, body: b }); }); }).on('error', reject);
  });
}
function settings(extra) { return Object.assign({}, H.settings, extra || {}); }
/** ตอบ Graph /me (ตรวจตัวตนหลังเข้าสู่ระบบ) ด้วย id ที่กำหนด ที่เหลือส่งต่อ */
function withMe(fn, id) {
  return function (url, o) {
    if (String(url).indexOf('https://graph.microsoft.com/v1.0/me?') === 0) return reply(200, { id: id || 'member1' });
    return fn(url, o);
  };
}

t('auth: วิธีเบราว์เซอร์ — PKCE S256 + state + redirect localhost · state ผิดถูกปฏิเสธ · รหัสถูกแลกเป็นโทเคน', function () {
  var calls = [];
  var opened = null;
  var a = authLib.create({ settings: settings(), openBrowser: function (u) { opened = u; return true; },
    fetch: withMe(function (url, o) {
      calls.push({ url: url, form: parseForm(o.body) });
      return reply(200, { access_token: 'AT-1', refresh_token: 'RT-1', expires_in: 3600, id_token: idToken() });
    }) });
  var info, q;
  return a.signIn({}).then(function (r) {
    info = r;
    assert.strictEqual(r.status, 'pending');
    assert.strictEqual(r.method, 'browser');
    assert.strictEqual(opened, r.sign_in_url);
    q = new URL(r.sign_in_url).searchParams;
    assert.ok(r.sign_in_url.indexOf('https://login.microsoftonline.com/' + TENANT + '/oauth2/v2.0/authorize?') === 0);
    assert.strictEqual(q.get('client_id'), CLIENT);
    assert.strictEqual(q.get('code_challenge_method'), 'S256');
    assert.ok(/^http:\/\/localhost:\d+\/$/.test(q.get('redirect_uri')));
    ['User.Read', 'Files.ReadWrite.All'].forEach(function (s) { assert.ok(q.get('scope').indexOf('https://graph.microsoft.com/' + s) >= 0); });
    assert.ok(q.get('scope').indexOf('User.ReadBasic.All') < 0, 'ไม่ขอ User.ReadBasic.All (ส่วนขยายไม่ได้ใช้)');
    assert.ok(!/Sites\.|Mail|Calendars/.test(q.get('scope')), 'ไม่ขอสิทธิ์เพิ่มจากแอป');
    return get(q.get('redirect_uri') + '?code=abc&state=wrong');
  }).then(function (res) {
    assert.strictEqual(res.status, 400);
    assert.strictEqual(calls.length, 0);
    return get(q.get('redirect_uri').replace('localhost', '127.0.0.1') + '?code=abc&state=' + encodeURIComponent(q.get('state')));
  }).then(function (res) {
    assert.strictEqual(res.status, 200);
    assert.ok(/สำเร็จ/.test(res.body));
    var f = calls[0].form;
    assert.strictEqual(f.grant_type, 'authorization_code');
    assert.strictEqual(f.code, 'abc');
    var ch = crypto.createHash('sha256').update(f.code_verifier).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    assert.strictEqual(ch, q.get('code_challenge'), 'code_verifier ตรงกับ challenge');
    var p = a.profile();
    assert.strictEqual(p.id, 'u_member1', 'รหัสผู้ใช้ Orbit มาจาก oid สูตรเดียวกับแอป');
    assert.strictEqual(p.email, 'manee@orbit.test');
    return a.token();
  }).then(function (tok) {
    assert.strictEqual(tok, 'AT-1');
    void info;
  });
});

t('auth: โทเคนใกล้หมดอายุ → ต่ออายุด้วย refresh token · ต่อไม่ได้ → ต้องเข้าสู่ระบบใหม่', function () {
  var clock = 1000000;
  var n = 0;
  var a = authLib.create({ settings: settings({ signInMethod: 'device' }), now: function () { return clock; },
    fetch: withMe(function (url, o) {
      var f = parseForm(o.body);
      if (/devicecode$/.test(url)) return reply(200, { device_code: 'DC', user_code: 'ABCD-EFGH', verification_uri: 'https://microsoft.com/devicelogin', expires_in: 900, interval: 1 });
      if (f.grant_type === 'refresh_token') { n++; return n === 1 ? reply(200, { access_token: 'AT-2', refresh_token: 'RT-2', expires_in: 3600, id_token: idToken() }) : reply(400, { error: 'invalid_grant', error_description: 'AADSTS70043: expired' }); }
      return reply(200, { access_token: 'AT-1', refresh_token: 'RT-1', expires_in: 3600, id_token: idToken() });
    }) });
  return a.signIn({}).then(function (r) {
    assert.strictEqual(r.method, 'device');
    assert.strictEqual(r.user_code, 'ABCD-EFGH');
    return new Promise(function (res) { setTimeout(res, 1300); });
  }).then(function () {
    assert.ok(a.profile(), 'ยืนยันรหัสแล้วเข้าสู่ระบบ');
    clock += 3590 * 1000;
    return a.token();
  }).then(function (tok) {
    assert.strictEqual(tok, 'AT-2');
    clock += 3590 * 1000;
    return a.token().then(function () { throw new Error('ควรต้องเข้าใหม่'); }, function (e) {
      assert.ok(e.notSignedIn);
      assert.ok(/orbit_sign_in/.test(e.message));
      assert.strictEqual(a.profile(), null);
    });
  });
});

t('auth: โทเคนของ tenant อื่น หรือออกให้แอปอื่น = ไม่ยอมรับ', function () {
  function tryWith(claims, meId) {
    var a = authLib.create({ settings: settings({ signInMethod: 'device' }),
      fetch: withMe(function (url) {
        if (/devicecode$/.test(url)) return reply(200, { device_code: 'DC', user_code: 'X', verification_uri: 'https://microsoft.com/devicelogin', expires_in: 900, interval: 1 });
        return reply(200, { access_token: 'AT', refresh_token: 'RT', expires_in: 3600, id_token: idToken(claims) });
      }, meId) });
    return a.signIn({}).then(function () { return new Promise(function (r) { setTimeout(r, 1200); }); }).then(function () { return a; });
  }
  return tryWith({ tid: 'other-tenant' }).then(function (a) {
    assert.strictEqual(a.profile(), null);
    assert.ok(/องค์กร/.test(a.status().lastError));
    return tryWith({ aud: 'some-other-app' });
  }).then(function (a) {
    assert.strictEqual(a.profile(), null);
    return tryWith({ aud: undefined });
  }).then(function (a) {
    assert.strictEqual(a.profile(), null, 'ไม่มี aud = ไม่ยอมรับ');
    return tryWith({ tid: undefined });
  }).then(function (a) {
    assert.strictEqual(a.profile(), null, 'ไม่มี tid = ไม่ยอมรับ');
    return tryWith({}, 'someone-else');
  }).then(function (a) {
    assert.strictEqual(a.profile(), null, 'Graph /me ตอบคนละ oid = ไม่ยอมรับ');
    assert.ok(/ไม่ตรง/.test(a.status().lastError));
  });
});

t('auth: ข้อผิดพลาดจาก Entra แปลเป็นสิ่งที่ IT ต้องแก้ (redirect URI / public client)', function () {
  var a = authLib.create({ settings: settings({ signInMethod: 'device' }),
    fetch: function () { return reply(400, { error: 'invalid_client', error_description: "AADSTS7000218: The request body must contain the following parameter: 'client_assertion' or 'client_secret'." }); } });
  return a.signIn({}).then(function () { throw new Error('ควรล้ม'); }, function (e) {
    assert.ok(/Allow public client flows/.test(e.message), e.message);
  });
});

t('บันทึก: ไม่มีโทเคน/รหัสหลุดลงบันทึก (redact) รวมทั้งตอนเครื่องมือล้มเหลว', function () {
  var lines = [];
  var old = log.setSink(function (l) { lines.push(l); });
  try {
    log.error('Bearer eyJhbGciOiJub25lIn0.eyJvaWQiOiJ4In0.sig refresh_token=RT-SECRET&code=CODE123 access_token":"AT-SECRET"');
    log.warn(new Error('https://login/x?code=SECRETCODE&state=S1'));
  } finally { log.setSink(old); }
  var all = lines.join('\n');
  ['eyJhbGciOiJub25lIn0', 'RT-SECRET', 'CODE123', 'AT-SECRET', 'SECRETCODE'].forEach(function (s) { assert.ok(all.indexOf(s) < 0, 'รั่ว: ' + s + ' ใน ' + all); });
  /* ทั้งเส้นทาง: อ่าน เขียน ล้มเหลว — บันทึกต้องไม่มีโทเคนของ Graph ปลอม */
  var cap = [];
  old = log.setSink(function (l) { cap.push(l); });
  var e = H.env('member', { graphOpts: {} });
  return e.call('orbit_create_task', { name: 'x', project: 'p_org' }).then(function () {
    return e.call('orbit_update_task', { task: 'nope', name: 'y' });
  }).then(function () {
    log.setSink(old);
    var txt = cap.join('\n');
    assert.ok(txt.indexOf('fake-access-token') < 0);
  }, function (err) { log.setSink(old); throw err; });
});

t('auth: ต่ออายุล้มเพราะเน็ต/Microsoft ล่ม = ไม่ลบการเข้าสู่ระบบที่จำไว้ · invalid_grant = ลบ · ออกจากระบบลบไฟล์ที่จำไว้เสมอ', function () {
  var clock = 1000000, mode = 'ok', cleared = 0, saved = null;
  var store = { save: function (x) { saved = x; return Promise.resolve(true); }, read: function () { return Promise.resolve(saved); }, clear: function () { cleared++; saved = null; return Promise.resolve(true); } };
  var a = authLib.create({ settings: settings({ signInMethod: 'device', persist: true }), store: store, now: function () { return clock; },
    fetch: withMe(function (url, o) {
      var f = parseForm(o.body);
      if (/devicecode$/.test(url)) return reply(200, { device_code: 'DC', user_code: 'X', verification_uri: 'https://microsoft.com/devicelogin', expires_in: 900, interval: 1 });
      if (f.grant_type === 'refresh_token') {
        if (mode === 'down') return Promise.reject(new TypeError('fetch failed'));
        if (mode === 'dead') return reply(400, { error: 'invalid_grant', error_description: 'AADSTS50173: revoked' });
      }
      return reply(200, { access_token: 'AT', refresh_token: 'RT', expires_in: 3600, id_token: idToken() });
    }) });
  return a.signIn({}).then(function () { return new Promise(function (r) { setTimeout(r, 1300); }); }).then(function () {
    assert.ok(a.profile());
    assert.ok(saved && saved.refresh === 'RT', 'เปิดจำไว้ = เก็บ (เข้ารหัส) ไว้');
    clock += 3590 * 1000; mode = 'down';
    return a.token().then(function () { throw new Error('ควรล้ม'); }, function (e) {
      assert.ok(e.transient, e.message);
      assert.strictEqual(cleared, 0, 'ล่มชั่วคราวไม่ลบ');
      assert.ok(a.profile(), 'ยังเข้าสู่ระบบอยู่');
    });
  }).then(function () {
    mode = 'dead';
    return a.token().then(function () { throw new Error('ควรล้ม'); }, function (e) {
      assert.ok(e.notSignedIn);
      assert.strictEqual(cleared, 1);
    });
  }).then(function () {
    var forgot = 0;
    var b = authLib.create({ settings: settings({ persist: false }), store: null, forget: function () { forgot++; return Promise.resolve(true); } });
    return b.signOut().then(function () { assert.strictEqual(forgot, 1, 'ปิดการจำไว้ก็ยังลบไฟล์ที่เหลืออยู่ตอนออกจากระบบ'); });
  });
});
