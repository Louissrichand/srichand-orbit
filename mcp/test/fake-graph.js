/* Orbit MCP — Microsoft Graph + การเข้าสู่ระบบปลอม (เฉพาะชุดทดสอบ ไม่อยู่ในไฟล์ .mcpb)
 *
 * จำลองเฉพาะเส้นทางที่ lib/graph.js ใช้: หาไซต์ → ไดรฟ์ → ข้อมูลไฟล์ (eTag) → เนื้อไฟล์ → PUT If-Match (412 เมื่อ eTag ไม่ตรง)
 * และ upload session สำหรับไฟล์ใหญ่ · จดทุกคำขอไว้ใน log (ตัด Authorization ออก แต่จดว่ามี) */
'use strict';

function res(status, body, headers) {
  var text = body == null ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  var h = headers || {};
  return Promise.resolve({
    status: status, ok: status >= 200 && status < 300,
    headers: { get: function (k) { return h[k] != null ? String(h[k]) : (h[String(k).toLowerCase()] != null ? String(h[String(k).toLowerCase()]) : null); } },
    text: function () { return Promise.resolve(text); },
    json: function () { return Promise.resolve(JSON.parse(text)); }
  });
}

/**
 * @param o.settings ค่าตั้ง (siteHostname, sitePath, filePath)
 * @param o.text เนื้อไฟล์เริ่มต้น (null = ยังไม่มีไฟล์)
 * @param o.token โทเคนที่ถูกต้อง (คำขอที่ไม่มี/ผิด = 401)
 */
function createFakeGraph(o) {
  var s = o.settings;
  var st = { text: o.text == null ? null : o.text, eTag: o.text == null ? null : '"{E1},1"', ver: 1, itemId: 'item_db', puts: 0, sessions: {}, failNext: 0 };
  var log = [];
  var expectToken = o.token || 'fake-access-token';
  var sitePath = s.sitePath.charAt(0) === '/' ? s.sitePath : '/' + s.sitePath;
  var fileRoute = '/drives/drv1/root:/' + s.filePath.split('/').map(encodeURIComponent).join('/');

  function bump(text) {
    st.text = text;
    st.ver++;
    st.eTag = '"{E' + st.ver + '},' + st.ver + '"';
  }

  function fetch(url, opts) {
    opts = opts || {};
    var method = opts.method || 'GET';
    var headers = opts.headers || {};
    var path = String(url).replace('https://graph.microsoft.com/v1.0', '');
    log.push({ method: method, path: path.slice(0, 200), auth: !!headers.Authorization, ifMatch: headers['If-Match'] || null });
    if (st.failNext > 0) { st.failNext--; return res(503, { error: { code: 'serviceNotAvailable' } }, { 'Retry-After': '0' }); }

    var m = /^https:\/\/fake-upload\.test\/(.+)$/.exec(url);
    if (m) {
      var sess = st.sessions[m[1]];
      if (!sess) return res(404, 'no session');
      if (headers.Authorization) return res(400, 'upload URL must not carry Authorization');
      var r = /bytes (\d+)-(\d+)\/(\d+)/.exec(headers['Content-Range'] || '');
      if (!r || +r[1] !== sess.got) return res(416, 'bad range');
      sess.parts.push(Buffer.from(opts.body));
      sess.got = +r[2] + 1;
      if (sess.got < +r[3]) return res(202, { nextExpectedRanges: [sess.got + '-'] });
      delete st.sessions[m[1]];
      if (sess.ifMatch !== st.eTag) return res(412, 'changed during session');
      bump(Buffer.concat(sess.parts).toString('utf8'));
      st.puts++;
      return res(201, { id: st.itemId, eTag: st.eTag });
    }

    if (headers.Authorization !== 'Bearer ' + expectToken) return res(401, { error: { code: 'InvalidAuthenticationToken' } });
    if (method === 'GET' && path === '/sites/' + s.siteHostname + ':' + sitePath) return res(200, { id: 'site1' });
    if (method === 'GET' && path === '/sites/site1/drive') return res(200, { id: 'drv1' });
    if (method === 'GET' && path === '/me/drive') return res(200, { id: 'drv1' });
    if (method === 'GET' && path.indexOf(fileRoute + '?') === 0) {
      if (st.text == null) return res(404, { error: { code: 'itemNotFound' } });
      return res(200, { id: st.itemId, eTag: st.eTag, lastModifiedDateTime: new Date().toISOString(), lastModifiedBy: { user: { displayName: 'ทดสอบ' } }, size: st.text.length });
    }
    if (method === 'GET' && path === '/drives/drv1/items/' + st.itemId + '/content') {
      if (st.text == null) return res(404, 'none');
      return res(200, st.text);
    }
    if (method === 'PUT' && path === '/drives/drv1/items/' + st.itemId + '/content') {
      if (!headers['If-Match']) return res(400, 'test: PUT without If-Match is not allowed');
      if (headers['If-Match'] !== st.eTag) return res(412, { error: { code: 'resourceModified' } });
      bump(String(opts.body));
      st.puts++;
      return res(200, { id: st.itemId, eTag: st.eTag });
    }
    if (method === 'POST' && path === '/drives/drv1/items/' + st.itemId + '/createUploadSession') {
      if (headers['If-Match'] !== st.eTag) return res(412, { error: { code: 'resourceModified' } });
      var sid = 'up' + Object.keys(st.sessions).length + '_' + st.ver;
      st.sessions[sid] = { got: 0, parts: [], ifMatch: headers['If-Match'] };
      return res(200, { uploadUrl: 'https://fake-upload.test/' + sid });
    }
    if (method === 'PUT' && /:\/content/.test(path)) return res(400, 'test: MCP must never create the file');
    return res(400, 'fake graph: unhandled ' + method + ' ' + path);
  }

  return {
    fetch: fetch, log: log, state: st,
    /** เพื่อนร่วมทีมแก้ไฟล์ระหว่างทาง (ทำให้ eTag เปลี่ยน) */
    remoteEdit: function (fn) { var d = JSON.parse(st.text); fn(d); bump(JSON.stringify(d)); },
    doc: function () { return st.text == null ? null : JSON.parse(st.text); }
  };
}

/** การเข้าสู่ระบบปลอม — ผู้ใช้คงที่ ไม่ต่อ Microsoft */
function createFakeAuth(p, tokenValue) {
  var prof = p || null;
  var tok = tokenValue || 'fake-access-token';
  return {
    profile: function () { return prof; },
    token: function () {
      if (!prof) { var e = new Error('ยังไม่ได้เข้าสู่ระบบ — เรียก orbit_sign_in'); e.notSignedIn = true; return Promise.reject(e); }
      return Promise.resolve(tok);
    },
    signIn: function () { return Promise.resolve(prof ? { status: 'signed_in', user: { name: prof.name, email: prof.email } } : { status: 'pending', method: 'browser', sign_in_url: 'https://login.microsoftonline.com/fake' }); },
    signOut: function () { prof = null; return Promise.resolve(true); },
    status: function () { return { signedIn: !!prof, pending: null, lastError: null, persist: false }; },
    setProfile: function (x) { prof = x; }
  };
}

/** ใช้ผ่านตัวแปรสภาพแวดล้อม ORBIT_MCP_TEST_FAKE (เทสต์ end-to-end ที่ spawn server.js) */
function install(ctx) {
  var fixture = require('./fixture');
  var text = fixture.build(ctx.Store);
  var g = createFakeGraph({ settings: ctx.settings, text: text });
  var who = fixture.USERS[process.env.ORBIT_MCP_TEST_USER || 'member'];
  return {
    fetch: g.fetch,
    auth: createFakeAuth({ id: who.id, oid: who.id.slice(2), name: who.name, email: who.email }),
    flags: function () { return Promise.resolve({}); }
  };
}

module.exports = { createFakeGraph: createFakeGraph, createFakeAuth: createFakeAuth, install: install };
