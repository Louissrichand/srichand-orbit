/* Orbit MCP — เข้าสู่ระบบด้วยบัญชีบริษัท (Microsoft Entra ID) แบบแอปเดสก์ท็อป ไม่มี client secret
 *
 * วิธีหลัก (browser): Authorization Code + PKCE กับ redirect แบบ loopback http://localhost:<พอร์ตสุ่ม>/
 *   เปิดเบราว์เซอร์ให้ผู้ใช้เข้าสู่ระบบตามปกติ (MFA/Conditional Access ของบริษัททำงานเหมือนเดิม) แล้ว Microsoft ส่งรหัสกลับมาที่เครื่องนี้เอง
 *   IT ต้องเพิ่มแพลตฟอร์ม "Mobile and desktop applications" redirect URI `http://localhost` ให้ app registration เดิม
 * วิธีสำรอง (device): Device code flow — ได้รหัสไปพิมพ์ที่ microsoft.com/devicelogin
 *   ต้องเปิด "Allow public client flows" = Yes และหลายองค์กรบล็อกไว้ด้วย Conditional Access (เสี่ยงฟิชชิงด้วยรหัสอุปกรณ์) จึงไม่ใช่ค่าเริ่มต้น
 *
 * โทเคนอยู่ในหน่วยความจำเท่านั้น (ปิด Claude Desktop แล้วต้องเข้าสู่ระบบใหม่)
 * ยกเว้นผู้ใช้เปิด "จำการเข้าสู่ระบบ" เอง → เก็บ refresh token เข้ารหัสด้วย Windows DPAPI (dpapi.js)
 * ขอบเขตน้อยกว่าแอป: User.Read, Files.ReadWrite.All (+ openid/profile/offline_access มาตรฐานของการเข้าสู่ระบบ) ไม่ขอ User.ReadBasic.All */
'use strict';

var crypto = require('crypto');
var http = require('http');
var cp = require('child_process');
var log = require('./log');

function b64url(buf) { return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function rand(n) { return b64url(crypto.randomBytes(n || 32)); }

function decodeJwt(t) {
  try {
    var p = String(t).split('.')[1];
    return JSON.parse(Buffer.from(p.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch (e) { return null; }
}

/** รหัสผู้ใช้ใน Orbit มาจาก object id ของ Entra — สูตรเดียวกับ app/auth.js orbitId() */
function orbitId(oid) { return 'u_' + String(oid || '').replace(/[^a-z0-9]/gi, '').slice(0, 32); }

/* ข้อผิดพลาดจาก Entra ที่แก้ได้ด้วยการตั้งค่า app registration — บอกเป็นภาษาคน ไม่โชว์รหัสดิบอย่างเดียว */
var HINTS = [
  [/AADSTS50011|AADSTS500113/, 'Redirect URI ไม่ได้ลงทะเบียน — ฝ่าย IT ต้องเพิ่มแพลตฟอร์ม "Mobile and desktop applications" ที่อยู่ http://localhost ให้ app registration ของ Orbit (ดู docs/MCP.md)'],
  [/AADSTS7000218|AADSTS7000215/, 'แอปยังไม่เปิดให้เข้าสู่ระบบแบบแอปเดสก์ท็อป — ฝ่าย IT ต้องตั้ง "Allow public client flows" = Yes (สำหรับวิธีรหัสอุปกรณ์) หรือใช้วิธีเปิดเบราว์เซอร์ (ดู docs/MCP.md)'],
  [/AADSTS9002327/, 'app registration อนุญาตเฉพาะเว็บแบบ SPA — ฝ่าย IT ต้องเพิ่มแพลตฟอร์ม "Mobile and desktop applications" (ดู docs/MCP.md)'],
  [/AADSTS53003|AADSTS50105|AADSTS65001/, 'นโยบายขององค์กรไม่อนุญาตให้บัญชีนี้เข้าสู่ระบบด้วยวิธีนี้ หรือยังไม่ได้รับความยินยอมจากผู้ดูแล — ติดต่อฝ่าย IT'],
  [/authorization_pending/, 'ยังไม่ได้ยืนยันรหัส'],
  [/expired_token|code_expired/, 'รหัสหมดอายุแล้ว เรียก orbit_sign_in ใหม่'],
  [/invalid_grant/, 'การเข้าสู่ระบบหมดอายุ เรียก orbit_sign_in ใหม่']
];
function hint(s) {
  for (var i = 0; i < HINTS.length; i++) if (HINTS[i][0].test(s)) return HINTS[i][1];
  return '';
}

function openBrowserDefault(url) {
  try {
    var c;
    if (process.platform === 'win32') c = cp.spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore', windowsHide: true });
    else if (process.platform === 'darwin') c = cp.spawn('open', [url], { detached: true, stdio: 'ignore' });
    else c = cp.spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
    c.on('error', function () { /* เปิดเองไม่ได้ ผู้ใช้กดลิงก์เอง */ });
    c.unref();
    return true;
  } catch (e) { return false; }
}

var PAGE = function (ok, msg) {
  return '<!doctype html><html lang="th"><meta charset="utf-8"><title>Orbit</title>' +
    '<body style="font-family:system-ui,sans-serif;max-width:520px;margin:15vh auto;padding:0 16px;color:#1e1f21">' +
    '<h2>' + (ok ? 'เข้าสู่ระบบ Orbit สำเร็จ' : 'เข้าสู่ระบบไม่สำเร็จ') + '</h2><p>' + msg + '</p></body></html>';
};

/**
 * @param opts.settings ค่าตั้ง (tenantId, clientId, scopes, authority, signInMethod, persist)
 * @param opts.fetch (ไม่บังคับ) · opts.openBrowser (ไม่บังคับ) · opts.store (ไม่บังคับ) ที่เก็บแบบเข้ารหัส { save, read, clear }
 */
function create(opts) {
  var s = opts.settings;
  var doFetch = opts.fetch || function (u, o) { return fetch(u, o); };
  var openBrowser = opts.openBrowser || openBrowserDefault;
  var store = opts.store || null;
  var now = opts.now || function () { return Date.now(); };
  var base = s.authority + s.tenantId + '/oauth2/v2.0/';
  var scope = s.scopes.map(function (x) { return 'https://graph.microsoft.com/' + x; }).concat(['openid', 'profile', 'offline_access']).join(' ');

  var tok = null;          // { access, refresh, exp }
  var prof = null;         // { id, oid, name, email, tid }
  var pending = null;      // การเข้าสู่ระบบที่รออยู่
  var lastError = null;
  var restored = false;

  function form(o) {
    return Object.keys(o).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(o[k]); }).join('&');
  }
  function postToken(body) {
    return doFetch(base + 'token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form(body)
    }).then(function (res) {
      return res.text().then(function (t) {
        var j = null;
        try { j = JSON.parse(t); } catch (e) { j = null; }
        if (!res.ok || !j || !j.access_token) {
          var code = (j && j.error) || ('http ' + res.status);
          var desc = (j && j.error_description) ? String(j.error_description).split('\r\n')[0].slice(0, 200) : '';
          var err = new Error((hint(code + ' ' + desc) || 'เข้าสู่ระบบไม่สำเร็จ') + (desc ? ' [' + desc + ']' : ' [' + code + ']'));
          err.oauth = code;
          throw err;
        }
        return j;
      });
    });
  }

  /** ตรวจ id_token แบบไม่ยอมให้ผ่านเมื่อขาด: ต้องออกให้แอป Orbit (aud) ในองค์กรเดียวกัน (tid) และมีรหัสผู้ใช้ (oid)
   *  (ได้โทเคนตรงจาก token endpoint ผ่าน TLS จึงไม่ต้องตรวจลายเซ็น — ตามสเปก OIDC) */
  function claimsOf(j, required) {
    if (!j.id_token) {
      if (required) throw badToken('ไม่มี id_token ในการเข้าสู่ระบบ');
      return null;
    }
    var c = decodeJwt(j.id_token);
    if (!c) throw badToken('อ่าน id_token ไม่ได้');
    if (!c.aud || c.aud !== s.clientId) throw badToken('โทเคนไม่ได้ออกให้แอป Orbit');
    if (!c.tid || !s.tenantId || c.tid !== s.tenantId) throw badToken('บัญชีนี้ไม่ได้อยู่ในองค์กรเดียวกับ Orbit');
    if (!c.oid) throw badToken('ไม่พบรหัสผู้ใช้ในโทเคน');
    if (prof && prof.oid !== c.oid) throw badToken('บัญชีเปลี่ยนกลางคัน — ออกจากระบบแล้วเข้าใหม่');
    return { oid: c.oid, id: orbitId(c.oid), tid: c.tid, name: c.name || c.preferred_username || '', email: String(c.preferred_username || c.email || '').toLowerCase() };
  }
  function badToken(m) { var e = new Error(m); e.badToken = true; return e; }

  function keep(j, who) {
    prof = who || prof;
    tok = { access: j.access_token, refresh: j.refresh_token || (tok && tok.refresh) || null, exp: now() + (Number(j.expires_in) || 3600) * 1000 };
    lastError = null;
    if (s.persist && store && tok.refresh) {
      store.save({ refresh: tok.refresh, profile: prof, at: new Date(now()).toISOString() })
        .catch(function (e) { log.warn('จำการเข้าสู่ระบบไม่สำเร็จ', e.message); });
    }
    return prof;
  }

  /** เข้าสู่ระบบครั้งใหม่: ตรวจ id_token แล้วถาม Graph /me ซ้ำว่าโทเคนนี้เป็นของคนเดียวกันจริง (oid ตรง) ก่อนยอมรับ */
  function acceptNew(j) {
    var who = claimsOf(j, true);
    return doFetch(s.graph + '/me?$select=id', { method: 'GET', headers: { Authorization: 'Bearer ' + j.access_token } }).then(function (res) {
      if (!res.ok) throw badToken('ตรวจตัวตนกับ Microsoft Graph ไม่สำเร็จ (' + res.status + ')');
      return res.json();
    }, function () { throw badToken('ตรวจตัวตนกับ Microsoft Graph ไม่สำเร็จ (เครือข่าย)'); }).then(function (me) {
      if (!me || me.id !== who.oid) throw badToken('ตัวตนใน Microsoft Graph ไม่ตรงกับการเข้าสู่ระบบ');
      return keep(j, who);
    });
  }

  /* ต่ออายุไม่ได้เพราะการเข้าสู่ระบบใช้ไม่ได้แล้วจริง ๆ เท่านั้นจึงลบของที่จำไว้ — เน็ตหลุด/Microsoft ล่มชั่วคราวไม่ลบ */
  var DEAD = { invalid_grant: 1, interaction_required: 1, login_required: 1, consent_required: 1, invalid_client: 1, unauthorized_client: 1 };
  function refresh() {
    if (!tok || !tok.refresh) return Promise.reject(notSignedIn());
    return postToken({ client_id: s.clientId, grant_type: 'refresh_token', refresh_token: tok.refresh, scope: scope })
      .then(function (j) { return keep(j, claimsOf(j, false)); })
      .catch(function (e) {
        lastError = e.message;
        if (e.badToken || (e.oauth && DEAD[e.oauth])) {
          tok = null;
          if (store) store.clear();
          throw notSignedIn(e.message);
        }
        var t = new Error('ต่ออายุการเข้าสู่ระบบไม่สำเร็จชั่วคราว ลองใหม่อีกครั้ง (' + e.message + ')');
        t.transient = true;
        throw t;
      });
  }

  function notSignedIn(why) {
    var e = new Error('ยังไม่ได้เข้าสู่ระบบ — เรียก orbit_sign_in' + (why ? ' (' + why + ')' : ''));
    e.notSignedIn = true;
    return e;
  }

  /** ครั้งแรกที่ต้องใช้โทเคน: ลองกู้การเข้าสู่ระบบที่จำไว้ (เฉพาะเมื่อเปิดใช้) */
  function restore() {
    if (restored || !s.persist || !store) { restored = true; return Promise.resolve(); }
    restored = true;
    return store.read().then(function (saved) {
      if (!saved || !saved.refresh || !saved.profile) return;
      prof = saved.profile;
      tok = { access: null, refresh: saved.refresh, exp: 0 };
      return refresh().catch(function () { if (!tok) prof = null; });
    });
  }

  function token() {
    return restore().then(function () {
      if (tok && tok.access && tok.exp - now() > 120000) return tok.access;
      if (tok && tok.refresh) return refresh().then(function () { return tok.access; });
      throw notSignedIn();
    });
  }

  /* ---------- วิธีเปิดเบราว์เซอร์ (PKCE + loopback) ---------- */
  function startBrowser(loginHint) {
    var verifier = rand(48);
    var challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    var state = rand(24);
    var servers = [];
    var p = { kind: 'browser', state: state, done: false, expiresAt: now() + 10 * 60 * 1000 };

    function close() {
      servers.forEach(function (srv) { try { srv.close(); } catch (e) { /* ปิดแล้ว */ } });
      servers = [];
      clearTimeout(p.timer);
    }
    function onReq(req, res) {
      var u;
      try { u = new URL(req.url, 'http://localhost'); } catch (e) { res.writeHead(400); res.end(); return; }
      if (u.pathname !== '/') { res.writeHead(404); res.end(); return; }
      var send = function (ok, msg) { res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(PAGE(ok, msg)); };
      if (u.searchParams.get('state') !== state) { send(false, 'คำขอไม่ตรงกับการเข้าสู่ระบบที่เริ่มไว้ กรุณาเรียก orbit_sign_in ใหม่ใน Claude'); return; }
      var err = u.searchParams.get('error');
      if (err) {
        var d = String(u.searchParams.get('error_description') || '').split('\n')[0].slice(0, 200);
        lastError = (hint(err + ' ' + d) || 'Microsoft ปฏิเสธการเข้าสู่ระบบ') + ' [' + err + ']';
        p.done = true; pending = null; close();
        send(false, lastError.replace(/[<>&]/g, ''));
        return;
      }
      var code = u.searchParams.get('code');
      if (!code) { send(false, 'ไม่พบรหัสจาก Microsoft'); return; }
      p.done = true;
      postToken({ client_id: s.clientId, grant_type: 'authorization_code', code: code, redirect_uri: p.redirect, code_verifier: verifier, scope: scope })
        .then(acceptNew)
        .then(function (who) { pending = null; close(); send(true, 'เข้าสู่ระบบเป็น ' + String(who.email || who.name).replace(/[<>&]/g, '') + ' แล้ว ปิดหน้านี้แล้วกลับไปที่ Claude ได้เลย'); })
        .catch(function (e) { lastError = e.message; pending = null; close(); send(false, String(e.message).replace(/[<>&]/g, '')); });
    }
    function listen(host, port) {
      return new Promise(function (resolve, reject) {
        var srv = http.createServer(onReq);
        srv.once('error', reject);
        srv.listen(port, host, function () { servers.push(srv); resolve(srv.address().port); });
      });
    }
    /* ฟังทั้ง 127.0.0.1 และ ::1 พอร์ตเดียวกัน — บางเครื่อง "localhost" ชี้ไป IPv6 ก่อน · ไม่ฟังทุกอินเทอร์เฟซ (คนอื่นในเครือข่ายเข้าไม่ได้) */
    return listen('127.0.0.1', 0).then(function (port) {
      return listen('::1', port).catch(function () { /* เครื่องไม่มี IPv6 */ }).then(function () { return port; });
    }).then(function (port) {
      p.redirect = 'http://localhost:' + port + '/';
      var q = {
        client_id: s.clientId, response_type: 'code', redirect_uri: p.redirect, response_mode: 'query',
        scope: scope, state: state, code_challenge: challenge, code_challenge_method: 'S256'
      };
      if (loginHint) q.login_hint = loginHint; else q.prompt = 'select_account';
      p.url = base + 'authorize?' + form(q);
      p.timer = setTimeout(function () { if (pending === p) { pending = null; lastError = 'หมดเวลาเข้าสู่ระบบ (10 นาที)'; } close(); }, 10 * 60 * 1000);
      if (p.timer.unref) p.timer.unref();
      p.close = close;
      p.opened = openBrowser(p.url);
      pending = p;
      return p;
    });
  }

  /* ---------- วิธีรหัสอุปกรณ์ ---------- */
  function startDevice() {
    return doFetch(base + 'devicecode', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ client_id: s.clientId, scope: scope })
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (j) {
        if (!res.ok || !j || !j.device_code) {
          var code = (j && j.error) || ('http ' + res.status);
          throw new Error((hint(code + ' ' + ((j && j.error_description) || '')) || 'ขอรหัสอุปกรณ์ไม่สำเร็จ') + ' [' + code + ']');
        }
        var p = { kind: 'device', userCode: j.user_code, url: j.verification_uri, expiresAt: now() + (Number(j.expires_in) || 900) * 1000, done: false };
        var interval = Math.max(1, Number(j.interval) || 5) * 1000;
        (function poll() {
          p.timer = setTimeout(function () {
            if (pending !== p) return;
            if (now() > p.expiresAt) { pending = null; lastError = 'รหัสหมดอายุแล้ว เรียก orbit_sign_in ใหม่'; return; }
            postToken({ client_id: s.clientId, grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: j.device_code })
              .then(acceptNew).then(function () { p.done = true; pending = null; })
              .catch(function (e) {
                if (e.oauth === 'authorization_pending' || e.oauth === 'slow_down') { if (e.oauth === 'slow_down') interval += 5000; poll(); return; }
                lastError = e.message; pending = null;
              });
          }, interval);
          if (p.timer.unref) p.timer.unref();
        })();
        p.close = function () { clearTimeout(p.timer); };
        pending = p;
        return p;
      });
    });
  }

  function describePending(p) {
    if (p.kind === 'device') {
      return { status: 'pending', method: 'device', verification_url: p.url, user_code: p.userCode,
        expires_at: new Date(p.expiresAt).toISOString(),
        message: 'เปิด ' + p.url + ' แล้วพิมพ์รหัส ' + p.userCode + ' เข้าสู่ระบบด้วยบัญชีบริษัท เสร็จแล้วเรียก orbit_whoami เพื่อตรวจ' };
    }
    return { status: 'pending', method: 'browser', sign_in_url: p.url, browser_opened: !!p.opened,
      expires_at: new Date(p.expiresAt).toISOString(),
      message: (p.opened ? 'เปิดหน้าเข้าสู่ระบบในเบราว์เซอร์แล้ว' : 'เปิดลิงก์ sign_in_url ในเบราว์เซอร์บนเครื่องนี้') +
        ' เข้าสู่ระบบด้วยบัญชีบริษัท เมื่อหน้าเว็บขึ้นว่าสำเร็จแล้วเรียก orbit_whoami เพื่อตรวจ' };
  }

  /** เริ่ม (หรือคืนสถานะของ) การเข้าสู่ระบบ — ไม่รอผู้ใช้ */
  function signIn(o) {
    o = o || {};
    if (!s.clientId || !s.tenantId) return Promise.reject(new Error('ยังไม่ได้ตั้งค่า tenant/client id ของ Orbit'));
    /* รหัสอุปกรณ์ถูกใช้ทำฟิชชิงได้ — ใช้ได้เฉพาะเมื่อผู้ใช้เลือกเองในการตั้งค่าส่วนขยาย (user_config sign_in_method = device)
     * Claude (หรือข้อความแฝงคำสั่งที่ Claude อ่าน) ขอเปลี่ยนเป็นรหัสอุปกรณ์ผ่านอาร์กิวเมนต์ไม่ได้ · ขอ browser ได้เสมอ */
    if (o.method === 'device' && s.signInMethod !== 'device') {
      var off = new Error('วิธีรหัสอุปกรณ์ปิดอยู่ — ใช้ได้เฉพาะเมื่อผู้ใช้ตั้ง "วิธีเข้าสู่ระบบ" = device ในการตั้งค่าส่วนขยายเอง ให้ใช้วิธีเบราว์เซอร์ (เรียก orbit_sign_in โดยไม่ระบุ method)');
      off.toolError = true;
      return Promise.reject(off);
    }
    return restore().then(function () {
      if (prof && tok && !o.force) return { status: 'signed_in', user: { name: prof.name, email: prof.email } };
      if (pending && !pending.done && now() < pending.expiresAt && !o.force) return describePending(pending);
      if (pending && pending.close) pending.close();
      pending = null;
      var method = o.method || s.signInMethod;
      return (method === 'device' ? startDevice() : startBrowser(o.loginHint)).then(describePending);
    });
  }

  function signOut() {
    if (pending && pending.close) pending.close();
    pending = null; tok = null; prof = null; lastError = null;
    /* ลบการเข้าสู่ระบบที่จำไว้เสมอ แม้ตอนนี้ปิดการจำไว้ (เคยเปิดไว้ก่อนแล้วปิด ไฟล์อาจยังเหลือ) */
    var forget = opts.forget || (store ? store.clear : null);
    return forget ? Promise.resolve(forget()) : Promise.resolve(true);
  }

  return {
    signIn: signIn, signOut: signOut, token: token,
    profile: function () { return prof && tok ? prof : null; },
    status: function () {
      return { signedIn: !!(prof && tok), pending: pending ? pending.kind : null, lastError: lastError, persist: !!(s.persist && store) };
    },
    restore: restore,
    _pending: function () { return pending; }
  };
}

module.exports = { create: create, orbitId: orbitId, decodeJwt: decodeJwt };
