/* Orbit MCP — อ่าน/เขียนไฟล์ข้อมูลกลางบน SharePoint ผ่าน Microsoft Graph (แบบเดียวกับ app/cloud.js)
 *
 * - หาไดรฟ์ของไซต์ → ข้อมูลไฟล์ (eTag) → เนื้อไฟล์
 * - เขียนด้วย If-Match: eTag เสมอ มีคนแก้ก่อนได้ 412 → โยน conflict ให้ชั้นบนโหลดใหม่แล้วทำซ้ำ
 * - ไม่สร้างไฟล์ใหม่เด็ดขาด (ไม่มีไฟล์ = ยังไม่ได้ตั้งโหมดทีม ให้ไปเปิดแอปก่อน)
 * - 429/502/503/504 ลองใหม่ตาม Retry-After (สูงสุด 2 ครั้ง ไม่เกิน 20 วินาที)
 * - ไฟล์ใหญ่กว่า 4 MB ส่งผ่าน upload session เป็นท่อน (If-Match เหมือนกัน)
 * - แนบโทเคนเฉพาะ URL ของ https://graph.microsoft.com/ เท่านั้น (URL ของ upload session ยืนยันตัวตนในตัว ส่งโดยไม่มีโทเคน) */
'use strict';

var RETRY = { 429: true, 502: true, 503: true, 504: true };
var SESSION_BYTES = 4 * 1024 * 1024;
var CHUNK = 320 * 1024 * 12;

function enc(p) { return String(p).split('/').map(encodeURIComponent).join('/'); }

/** แนบโทเคนได้เฉพาะ https://graph.microsoft.com/ เท่านั้น (ไม่ใช่ทุก URL ที่ขึ้นต้นด้วย https://)
 *  กันโทเคนหลุดไปโดเมนอื่น เช่น URL ที่มาจากคำตอบของเซิร์ฟเวอร์ หรือ graph.microsoft.com.evil.test / graph.microsoft.com@evil.test */
function isGraphUrl(u) {
  var x;
  try { x = new URL(String(u)); } catch (e) { return false; }
  return x.protocol === 'https:' && x.hostname === 'graph.microsoft.com' && !x.port && !x.username && !x.password;
}

function GraphError(message, status) {
  var e = new Error(message);
  e.status = status || 0;
  return e;
}

/**
 * @param opts.settings ค่าตั้ง (siteHostname, sitePath, filePath, graph)
 * @param opts.token () → Promise<string> โทเคน Graph
 * @param opts.fetch (ไม่บังคับ) ใช้แทน global fetch (เทสต์)
 * @param opts.sleep (ไม่บังคับ) ฟังก์ชันรอ (เทสต์)
 */
function create(opts) {
  var s = opts.settings;
  var doFetch = opts.fetch || function (u, o) { return fetch(u, o); };
  var sleep = opts.sleep || function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var uploadSessionBytes = opts.uploadSessionBytes || SESSION_BYTES;
  var chunkBytes = opts.chunkBytes || CHUNK;
  var driveId = null;

  function call(p, o) {
    o = o || {};
    var attempt = 0, method = String(o.method || 'GET').toUpperCase();
    var url = /^[a-z][a-z0-9+.-]*:/i.test(p) ? String(p) : s.graph + p;
    var auth = isGraphUrl(url);
    function once() {
      return (auth ? opts.token() : Promise.resolve(null)).then(function (tok) {
        var headers = Object.assign({}, o.headers || {});
        delete headers.Authorization;
        if (auth) headers.Authorization = 'Bearer ' + tok;
        return doFetch(url, { method: o.method || 'GET', headers: headers, body: o.body });
      }).then(function (res) {
        if (!RETRY[res.status] || attempt >= 2) return res;
        var raw = res.headers && res.headers.get ? res.headers.get('Retry-After') : null;
        var ra = raw != null && raw !== '' ? Number(raw) : NaN;
        /* คำขอที่เขียน (PUT/POST/PATCH) ลองซ้ำเองเฉพาะเมื่อแน่ใจว่าไม่ถูกทำ: 429/503 ที่มี Retry-After (ถูกปัดทิ้งก่อนทำงาน)
         * 502/504 = ไม่รู้ว่าบันทึกไปแล้วหรือยัง ห้ามยิงซ้ำ ส่งกลับให้ orbit.write() โหลดไฟล์มาดูเองว่าบันทึกแล้วไหม (กันงาน/ความเห็นซ้ำ) */
        if (method !== 'GET' && !((res.status === 429 || res.status === 503) && !isNaN(ra))) return res;
        var ms = !isNaN(ra) && ra >= 0 ? ra * 1000 : 1000 * Math.pow(2, attempt);
        attempt++;
        return sleep(Math.min(ms, 20000)).then(once);
      });
    }
    return once();
  }

  function asJson(res, what) {
    if (res.ok) return res.json();
    return res.text().then(function (t) {
      var msg = (what || 'Graph') + ' ' + res.status;
      if (res.status === 401) msg = 'การเข้าสู่ระบบหมดอายุหรือไม่ถูกต้อง (401)';
      else if (res.status === 403) msg = 'บัญชีนี้ไม่มีสิทธิ์เข้าถึงไฟล์ข้อมูลกลางของ Orbit (403)';
      else if (res.status === 404) msg = 'ไม่พบไซต์หรือโฟลเดอร์ที่ตั้งค่าไว้ (404)';
      else msg += ': ' + String(t || '').slice(0, 160);
      throw new GraphError(msg, res.status);
    });
  }

  function resolveDrive() {
    if (driveId) return Promise.resolve(driveId);
    if (s.siteHostname && s.sitePath) {
      var sp = s.sitePath.charAt(0) === '/' ? s.sitePath : '/' + s.sitePath;
      return call('/sites/' + s.siteHostname + ':' + sp).then(function (r) { return asJson(r, 'หาไซต์'); })
        .then(function (site) { return call('/sites/' + site.id + '/drive'); })
        .then(function (r) { return asJson(r, 'หาไดรฟ์'); })
        .then(function (d) { driveId = d.id; return driveId; });
    }
    return call('/me/drive').then(function (r) { return asJson(r, 'หาไดรฟ์'); }).then(function (d) { driveId = d.id; return driveId; });
  }

  /** ข้อมูลไฟล์ (id, eTag, lastModified…) หรือ null ถ้าไม่มีไฟล์ */
  function stat() {
    return resolveDrive().then(function (id) {
      return call('/drives/' + id + '/root:/' + enc(s.filePath) + '?select=id,eTag,lastModifiedDateTime,lastModifiedBy,size');
    }).then(function (res) {
      if (res.status === 404) return null;
      return asJson(res, 'อ่านข้อมูลไฟล์');
    });
  }

  /** { text, meta } หรือ null ถ้าไม่มีไฟล์ */
  function load() {
    return stat().then(function (meta) {
      if (!meta) return null;
      return call('/drives/' + driveId + '/items/' + meta.id + '/content').then(function (res) {
        if (!res.ok) throw new GraphError('อ่านไฟล์ข้อมูลกลางไม่สำเร็จ (' + res.status + ')', res.status);
        return res.text();
      }).then(function (text) { return { text: text, meta: meta }; });
    });
  }

  function conflict() { var e = new GraphError('มีคนแก้ข้อมูลกลางก่อนหน้านี้ (412)', 412); e.conflict = true; return e; }

  function uploadLarge(itemId, buf, eTag) {
    return call('/drives/' + driveId + '/items/' + itemId + '/createUploadSession', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'If-Match': eTag },
      body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } })
    }).then(function (res) {
      if (res.status === 412 || res.status === 409) throw conflict();
      return asJson(res, 'เปิดช่องอัปโหลด');
    }).then(function (sess) {
      if (!sess || !/^https:\/\//.test(sess.uploadUrl || '')) throw new GraphError('เปิดช่องอัปโหลดไฟล์ใหญ่ไม่สำเร็จ');
      var total = buf.length;
      function part(start) {
        var end = Math.min(start + chunkBytes, total);
        /* URL ของ session ยืนยันตัวตนในตัว ห้ามแนบ Authorization */
        return doFetch(sess.uploadUrl, {
          method: 'PUT', headers: { 'Content-Range': 'bytes ' + start + '-' + (end - 1) + '/' + total },
          body: buf.slice(start, end)
        }).then(function (r) {
          if (r.status === 412 || r.status === 409) throw conflict();
          if (end < total) {
            if (r.status !== 202 && !r.ok) return asJson(r, 'อัปโหลดท่อน');
            return part(end);
          }
          return asJson(r, 'อัปโหลดท่อนสุดท้าย');
        });
      }
      return part(0);
    });
  }

  /** เขียนทับด้วย eTag ที่อ่านมา คืน { eTag } — ชนได้ error.conflict */
  function put(itemId, json, eTag) {
    if (!itemId || !eTag) return Promise.reject(new GraphError('ไม่มี eTag ของไฟล์ ไม่เขียนแบบไม่ตรวจ'));
    var buf = Buffer.from(json, 'utf8');
    var go = buf.length > uploadSessionBytes ? uploadLarge(itemId, buf, eTag)
      : call('/drives/' + driveId + '/items/' + itemId + '/content', {
        method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': eTag }, body: json
      }).then(function (res) {
        if (res.status === 412 || res.status === 409) throw conflict();
        return asJson(res, 'บันทึกไฟล์ข้อมูลกลาง');
      });
    return go.then(function (item) { return { eTag: item && item.eTag, id: item && item.id }; });
  }

  return { stat: stat, load: load, put: put, call: call, reset: function () { driveId = null; } };
}

module.exports = { create: create, isGraphUrl: isGraphUrl };
