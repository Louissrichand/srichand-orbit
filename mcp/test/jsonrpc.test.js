/* JSON-RPC / MCP framing — ยุคเดิม (initialize) และยุคใหม่ (_meta ต่อคำขอ 2026-07-28) */
'use strict';

var t = global.__mcpTest, assert = global.__assert;
var rpc = require('../lib/jsonrpc');

function server(extra) {
  var lines = [];
  var srv = rpc.createServer(Object.assign({
    serverInfo: { name: 'orbit', version: '0.0.0' },
    capabilities: { tools: { listChanged: false } },
    instructions: 'ทดสอบ',
    handlers: {
      'tools/list': function () { return { tools: [{ name: 'x' }] }; },
      'boom': function () { throw new Error('secret Bearer abc.def'); },
      'bad': function () { throw rpc.RpcError(rpc.E.PARAMS, 'Unknown tool: y'); }
    },
    write: function (l) { lines.push(l); }
  }, extra || {}));
  return { srv: srv, lines: lines, msgs: function () { return lines.map(function (l) { return JSON.parse(l); }); } };
}
function modernMeta(ver) {
  var m = {};
  m[rpc.META_VER] = ver || '2026-07-28';
  m[rpc.META_CAPS] = {};
  return m;
}

t('jsonrpc: แยกข้อความตามบรรทัด รับท่อนครึ่ง ๆ และ CRLF', function () {
  var s = server();
  return s.srv.feed('{"jsonrpc":"2.0","id":1,"method":"pi').then(function () {
    assert.strictEqual(s.lines.length, 0);
    return s.srv.feed('ng"}\r\n{"jsonrpc":"2.0","id":2,"method":"ping"}\n\n');
  }).then(function () {
    var m = s.msgs();
    assert.deepStrictEqual(m.map(function (x) { return x.id; }), [1, 2]);
    s.lines.forEach(function (l) { assert.ok(l.indexOf('\n') < 0, 'หนึ่งข้อความต้องอยู่บรรทัดเดียว'); });
  });
});

t('jsonrpc: initialize ยุคเดิม — ตอบรุ่นที่ client ขอถ้ารองรับ ไม่รู้จักตอบรุ่นล่าสุดของยุคเดิม', function () {
  var s = server();
  return s.srv.feed('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"c","version":"1"}}}\n' +
    '{"jsonrpc":"2.0","method":"notifications/initialized"}\n' +
    '{"jsonrpc":"2.0","id":2,"method":"initialize","params":{"protocolVersion":"1999-01-01"}}\n' +
    '{"jsonrpc":"2.0","id":3,"method":"tools/list","params":{}}\n').then(function () {
    var m = s.msgs();
    assert.strictEqual(m.length, 3, 'notification ต้องไม่มีคำตอบ');
    assert.strictEqual(m[0].result.protocolVersion, '2025-06-18');
    assert.deepStrictEqual(m[0].result.capabilities, { tools: { listChanged: false } });
    assert.strictEqual(m[0].result.serverInfo.name, 'orbit');
    assert.strictEqual(m[1].result.protocolVersion, '2025-11-25');
    assert.deepStrictEqual(m[2].result, { tools: [{ name: 'x' }] });
    assert.ok(!('resultType' in m[2].result), 'ยุคเดิมไม่มี resultType');
  });
});

t('jsonrpc: ยุคใหม่ — _meta ต่อคำขอ ผลมี resultType complete และ serverInfo ใน _meta', function () {
  var s = server();
  var req = { jsonrpc: '2.0', id: 'a', method: 'tools/list', params: { _meta: modernMeta() } };
  var disc = { jsonrpc: '2.0', id: 'd', method: 'server/discover', params: { _meta: modernMeta() } };
  return s.srv.feed(JSON.stringify(req) + '\n' + JSON.stringify(disc) + '\n').then(function () {
    var all = s.msgs(), by = function (id) { return all.filter(function (x) { return x.id === id; })[0]; };
    var m = [by('a'), by('d')];
    assert.strictEqual(m[0].result.resultType, 'complete');
    assert.strictEqual(m[0].result._meta['io.modelcontextprotocol/serverInfo'].name, 'orbit');
    assert.ok(m[1].result.supportedVersions.indexOf('2026-07-28') >= 0);
    assert.ok(m[1].result.supportedVersions.indexOf('2025-11-25') >= 0);
    assert.deepStrictEqual(m[1].result.capabilities, { tools: { listChanged: false } });
    assert.strictEqual(m[1].result.instructions, 'ทดสอบ');
  });
});

t('jsonrpc: รุ่นที่ไม่รองรับ = -32022 พร้อมรายการรุ่น · ขาด clientCapabilities = -32602', function () {
  var s = server();
  var bad = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: modernMeta('2030-01-01') } };
  var meta = {}; meta[rpc.META_VER] = '2026-07-28';
  var noCaps = { jsonrpc: '2.0', id: 2, method: 'tools/list', params: { _meta: meta } };
  return s.srv.feed(JSON.stringify(bad) + '\n' + JSON.stringify(noCaps) + '\n').then(function () {
    var m = s.msgs();
    assert.strictEqual(m[0].error.code, -32022);
    assert.strictEqual(m[0].error.data.requested, '2030-01-01');
    assert.ok(m[0].error.data.supported.indexOf('2026-07-28') >= 0);
    assert.strictEqual(m[1].error.code, -32602);
  });
});

t('jsonrpc: parse error / id null / ไม่รู้จักเมธอด / error ภายในไม่รั่วรายละเอียด', function () {
  var s = server();
  return s.srv.feed('{oops\n{"jsonrpc":"2.0","id":null,"method":"ping"}\n{"jsonrpc":"2.0","id":5,"method":"nope"}\n' +
    '{"jsonrpc":"2.0","id":6,"method":"boom"}\n{"jsonrpc":"2.0","id":7,"method":"bad"}\n{"jsonrpc":"2.0","id":8,"result":{}}\n').then(function () {
    var m = s.msgs();
    assert.strictEqual(m[0].error.code, -32700);
    assert.strictEqual(m[1].error.code, -32600);
    assert.strictEqual(m[2].error.code, -32601);
    assert.strictEqual(m[3].error.code, -32603);
    assert.strictEqual(m[3].error.message, 'Internal error');
    assert.strictEqual(m[4].error.code, -32602);
    assert.strictEqual(m.length, 5, 'คำตอบที่ client ส่งมาเองต้องไม่ได้คำตอบกลับ');
  });
});
