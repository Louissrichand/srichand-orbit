/* ตัวช่วยเทสต์: ตั้ง Store + Graph ปลอม + ผู้ใช้ที่ล็อกอิน แล้วเรียกเครื่องมือแบบเดียวกับ server.js */
'use strict';

var loader = require('../lib/store-loader');
var settingsLib = require('../lib/settings');
var graphLib = require('../lib/graph');
var orbitLib = require('../lib/orbit');
var toolsLib = require('../lib/tools');
var server = require('../server');
var fake = require('./fake-graph');
var fixture = require('./fixture');

var current = { profile: null };
var L = loader.load({ profile: function () { return current.profile; } });
var S = L.Store;
var settings = settingsLib.build(L.config);

/**
 * @param who คีย์ใน fixture.USERS หรือ null (ยังไม่ล็อกอิน) หรือโปรไฟล์ { id, email, name }
 * @param o.text เนื้อไฟล์กลาง (ไม่ใส่ = ข้อมูลสมมติจาก fixture) · o.flags · o.graphOpts
 */
function env(who, o) {
  o = o || {};
  var text = o.text !== undefined ? o.text : fixture.build(S);
  var ids = fixture.build.ids;
  if (o.mutate && text) { var d = JSON.parse(text); o.mutate(d, ids); text = JSON.stringify(d); }
  var g = fake.createFakeGraph({ settings: settings, text: text });
  var u = typeof who === 'string' ? fixture.USERS[who] : who;
  var prof = u ? { id: u.id, oid: u.id.slice(2), name: u.name, email: u.email } : null;
  var auth = fake.createFakeAuth(prof);
  current.profile = prof;
  var fetchFn = o.fetchWrap ? o.fetchWrap(g.fetch, g) : g.fetch;
  var graph = graphLib.create(Object.assign({ settings: settings, token: auth.token, fetch: fetchFn, sleep: function () { return Promise.resolve(); } }, o.graphOpts || {}));
  var orbit = orbitLib.create({ Store: S, settings: settings, graph: graph, auth: auth,
    flags: o.flags ? function () { return Promise.resolve(o.flags); } : function () { return Promise.resolve({}); } });
  var tools = toolsLib.create({ Store: S, orbit: orbit, auth: auth, settings: settings });
  var deps = { tools: tools, auth: auth, orbit: orbit };
  var h = server.handlers(deps);
  return {
    S: S, g: g, ids: ids, orbit: orbit, auth: auth, settings: settings,
    /** เรียกเครื่องมือผ่านตัวจัดการ tools/call จริง คืน { ok, data, raw } */
    call: function (name, args) {
      return Promise.resolve(h['tools/call']({ name: name, arguments: args || {} })).then(function (r) {
        return { ok: !r.isError, data: r.structuredContent, raw: r };
      });
    },
    /** เรียก tools/call พร้อมบริบทของคำขอ (capabilities, request ของยุคเดิม, inputResponses ของยุคใหม่) คืนผลดิบ */
    callWith: function (ctx, name, args, extraParams) {
      return Promise.resolve(h['tools/call'](Object.assign({ name: name, arguments: args || {} }, extraParams || {}), ctx));
    },
    doc: function () { return g.doc(); },
    task: function (id) { return g.doc().tasks.filter(function (x) { return x.id === id; })[0]; }
  };
}

module.exports = { env: env, S: S, settings: settings, USERS: fixture.USERS, plus: fixture.plus };
