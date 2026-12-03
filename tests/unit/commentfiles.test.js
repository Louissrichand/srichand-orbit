/* แนบไฟล์ในความเห็นแบบ Asana — addComment(…, attIds) / addCommentWithFiles / สิทธิ์ / ย้อนกลับ / ซ่อมข้อมูล */

function cfTask() {
  /* งานที่อยู่โปรเจกต์เดียว (p_launch) สิทธิ์จะได้มาจากโปรเจกต์นี้อย่างเดียว */
  return S.tasksInProject('p_launch').map(function (x) { return x.task; })
    .filter(function (t) { return !t.parentId && S.projectsOfTask(t.id).length === 1; })[0];
}
var CF_FILES = [
  { name: 'moodboard.png', url: 'data:image/png;base64,iVBORw0KGgo=', size: 1200, mime: 'image/png' },
  { name: 'brief.pdf', url: 'data:application/pdf;base64,JVBERi0=', size: 3400, mime: 'application/pdf' }
];

test('ไฟล์แนบ: addAttachment คืนรหัสไฟล์ใหม่', function () {
  var t = cfTask();
  var id = S.addAttachment(t.id, 'a.txt', 'data:text/plain;base64,YQ==', { size: 1, mime: 'text/plain' });
  ok(typeof id === 'string' && id, 'ได้รหัส');
  eq(S.task(t.id).attachments.filter(function (a) { return a.id === id; }).length, 1);
  eq(S.addAttachment(t.id, '', 'x'), null, 'ไม่มีชื่อ = แนบไม่ได้');
});

test('ความเห็น: attIds เก็บเฉพาะรหัสไฟล์ของงานนี้ ไม่ซ้ำ', function () {
  var t = cfTask();
  var a = S.addAttachment(t.id, 'a.txt', 'data:text/plain;base64,YQ==');
  var s = S.addComment(t.id, 'ดูไฟล์นี้', null, [a, 'a_ไม่มีจริง', a, 42]);
  eq(s.attIds, [a]);
  var plain = S.addComment(t.id, 'ไม่มีไฟล์');
  eq('attIds' in plain, false, 'ความเห็นธรรมดาไม่มีช่อง attIds');
});

test('ความเห็น: ข้อความว่างส่งได้เฉพาะเมื่อมีไฟล์', function () {
  var t = cfTask();
  var a = S.addAttachment(t.id, 'a.txt', 'data:text/plain;base64,YQ==');
  eq(S.addComment(t.id, '   '), null, 'ว่างล้วน');
  eq(S.addComment(t.id, '', null, ['a_ไม่มีจริง']), null, 'รหัสไฟล์ใช้ไม่ได้ = ว่าง');
  var s = S.addComment(t.id, '', null, [a]);
  ok(s, 'แนบไฟล์อย่างเดียวได้');
  eq([s.text, s.attIds], ['', [a]]);
});

test('addCommentWithFiles: ไฟล์เป็นไฟล์แนบของงาน + ความเห็นชี้ไฟล์ · ย้อนกลับครั้งเดียวหายทั้งคู่', function () {
  var t = cfTask();
  var nA = S.task(t.id).attachments.length, nS = S.db.stories.length;
  var s = S.addCommentWithFiles(t.id, 'แนบไฟล์ประกอบ', null, CF_FILES);
  ok(s && s.attIds.length === 2, 'ความเห็นมีไฟล์ 2 ไฟล์');
  var atts = S.task(t.id).attachments;
  eq(atts.length, nA + 2);
  eq(s.attIds.map(function (x) { return atts.filter(function (a) { return a.id === x; })[0].name; }), ['moodboard.png', 'brief.pdf']);
  ok(S.db.stories.length > nS, 'มีความเห็น (และประวัติการแนบ)');
  S.undo();
  eq(S.task(t.id).attachments.length, nA, 'ไฟล์หาย');
  eq(S.story(s.id), null, 'ความเห็นหาย');
  eq(S.db.stories.length, nS, 'ประวัติการแนบหายด้วย');
});

test('addCommentWithFiles: ไม่ส่งไฟล์ = ความเห็นธรรมดา · ข้อความว่างไม่มีไฟล์ = ไม่สร้าง', function () {
  var t = cfTask();
  var s = S.addCommentWithFiles(t.id, 'ข้อความอย่างเดียว', null, []);
  ok(s && !s.attIds, 'ความเห็นธรรมดา');
  eq(S.addCommentWithFiles(t.id, '', null, []), null);
});

test('addCommentWithFiles: ตอบกลับในเธรดพร้อมไฟล์', function () {
  var t = cfTask();
  var p = S.addComment(t.id, 'ความเห็นแม่');
  var r = S.addCommentWithFiles(t.id, '', p.id, [CF_FILES[1]]);
  eq([r.parentId, r.attIds.length, r.text], [p.id, 1, '']);
});

test('สิทธิ์: คนที่แสดงความเห็นได้ (แก้งานไม่ได้) แนบไฟล์ในความเห็นได้ · ผู้ชมไม่ได้และไม่มีไฟล์ค้าง', function () {
  var t = cfTask();
  S.setProjectMember('p_launch', 'u_me', 'comment');
  asRole('member');
  eq([S.can('write', t.id), S.can('comment', t.id)], [false, true], 'ตั้งสิทธิ์แสดงความเห็นได้');
  var s = S.addCommentWithFiles(t.id, 'ไฟล์จากคนแสดงความเห็น', null, [CF_FILES[0]]);
  ok(s && s.attIds.length === 1, 'แนบผ่านความเห็นได้');
  asRole('viewer');
  var nA = S.task(t.id).attachments.length, nS = S.db.stories.length;
  eq(S.addCommentWithFiles(t.id, 'ผู้ชม', null, CF_FILES), null, 'ผู้ชมถูกปฏิเสธ');
  eq([S.task(t.id).attachments.length, S.db.stories.length], [nA, nS], 'ไม่มีไฟล์หรือความเห็นค้าง');
  var a = S.task(t.id).attachments[0].id;
  eq(S.addComment(t.id, 'ชี้ไฟล์', null, [a]), null, 'ผู้ชมใส่ attIds เองก็ไม่ได้');
});

test('แจ้งเตือน: แนบไฟล์อย่างเดียวบอกชื่อไฟล์ ไม่ใช่ความเห็นว่าง', function () {
  var t = cfTask();
  if (t.followers.indexOf('u_nan') < 0) t.followers.push('u_nan');
  S.addCommentWithFiles(t.id, '', null, [CF_FILES[1]]);
  var n = S.db.notifications.filter(function (x) { return x.userId === 'u_nan' && x.taskId === t.id; });
  var last = n[n.length - 1];
  eq(last.key, 'แนบไฟล์ {f} ในงาน “{t}”');
  eq(last.params.f, 'brief.pdf');
  eq(n.filter(function (x) { return x.key === 'แนบ “{f}”'; }).length, 0, 'ไม่แจ้ง "แนบ…" ซ้ำอีกรายการ');
});

test('ซ่อมข้อมูล: attIds ที่ชี้ไฟล์ที่ไม่มีแล้วเก็บไว้ (หน้าจอข้ามเอง) · ค่าเสียถูกล้าง', function () {
  var d = JSON.parse(JSON.stringify(S.db));
  var tid = d.tasks[0].id;
  d.stories.push({ id: 'st_cf1', taskId: tid, actorId: 'u_me', type: 'comment', text: '', createdAt: '2026-12-01T00:00:00Z', attIds: ['a_gone'] });
  d.stories.push({ id: 'st_cf2', taskId: tid, actorId: 'u_me', type: 'comment', text: 'x', createdAt: '2026-12-01T00:00:00Z', attIds: 'a_bad' });
  d.stories.push({ id: 'st_cf3', taskId: tid, actorId: 'u_me', type: 'comment', text: 'x', createdAt: '2026-12-01T00:00:00Z', attIds: ['a_1', 7, 'a_1'] });
  ok(S.integrityIssues(d).indexOf('bad:attIds:st_cf2') >= 0, 'ตรวจก่อนส่งเห็นค่าเสีย');
  var r = S.repairIntegrity(d);
  var by = function (id) { return d.stories.filter(function (s) { return s.id === id; })[0]; };
  eq(by('st_cf1').attIds, ['a_gone'], 'รหัสที่หาไฟล์ไม่เจอเก็บไว้');
  eq('attIds' in by('st_cf2'), false, 'ไม่ใช่อาร์เรย์ = ล้างทิ้ง');
  eq(by('st_cf3').attIds, ['a_1'], 'ตัดค่าที่ไม่ใช่ข้อความและตัวซ้ำ');
  eq(r.kinds['story:attIds'], 2);
  eq(S.integrityIssues(d).filter(function (x) { return /attIds/.test(x); }), [], 'ซ่อมแล้วตรวจผ่าน');
});

test('ตรวจก่อนส่ง/รวมไฟล์กลาง: attIds เป็นช่องไม่บังคับ ผ่าน validateUpload และรวมสองฝั่งได้', function () {
  var t = cfTask();
  var base = JSON.parse(JSON.stringify(S.db));
  var s = S.addCommentWithFiles(t.id, 'ไฟล์', null, [CF_FILES[0]]);
  var mine = JSON.parse(JSON.stringify(S.db));
  ok(S.validateUpload(JSON.stringify(mine), JSON.stringify(base)).ok, 'ส่งขึ้นได้');
  var theirs = JSON.parse(JSON.stringify(base));
  theirs.stories.push({ id: 'st_other', taskId: t.id, actorId: 'u_nan', type: 'comment', text: 'อีกฝั่ง', createdAt: '2026-12-02T00:00:00Z' });
  var m = S.merge3(base, mine, theirs).doc;
  var got = m.stories.filter(function (x) { return x.id === s.id; })[0];
  eq(got.attIds, s.attIds, 'attIds อยู่ครบหลังรวม');
  ok(m.stories.some(function (x) { return x.id === 'st_other'; }), 'ของอีกฝั่งก็อยู่');
  var mt = m.tasks.filter(function (x) { return x.id === t.id; })[0];
  ok(mt.attachments.some(function (a) { return a.id === s.attIds[0]; }), 'ไฟล์แนบของงานอยู่ด้วย');
});

/* ---- รอบแก้หลังรีวิว PR #51 ---- */

test('เพดานในชั้นข้อมูล: ไม่เกิน 10 ไฟล์ต่อความเห็น · ไฟล์ฝังเกิน 2 MB ถูกปัด · ส่งมาแต่ไฟล์ใช้ไม่ได้ = ไม่สร้าง', function () {
  var t = cfTask();
  eq(S.CMT_FILES_MAX, 10);
  var many = [];
  for (var i = 0; i < 12; i++) many.push({ name: 'f' + i + '.txt', url: 'data:text/plain;base64,YQ==', size: 1 });
  var nA = S.task(t.id).attachments.length;
  var s = S.addCommentWithFiles(t.id, 'หลายไฟล์', null, many);
  eq(s.attIds.length, 10);
  eq(S.task(t.id).attachments.length, nA + 10);
  var big = 'data:image/png;base64,' + new Array(Math.ceil(2 * 1024 * 1024 * 1.4) + 10).join('A');
  var nB = S.task(t.id).attachments.length;
  var s2 = S.addCommentWithFiles(t.id, 'ไฟล์ใหญ่ + ไฟล์เล็ก', null, [
    { name: 'big.png', url: big, size: 3000000, mime: 'image/png' }, CF_FILES[1],
    { name: 'link.txt', url: 'https://example.com/x', size: 1 }]);
  eq(s2.attIds.length, 1, 'เหลือแต่ไฟล์ที่ใช้ได้');
  eq(S.task(t.id).attachments.length, nB + 1);
  var nS = S.db.stories.length;
  eq(S.addCommentWithFiles(t.id, '', null, [{ name: 'big.png', url: big, size: 3000000 }]), null, 'ไม่มีข้อความและไฟล์ใช้ไม่ได้');
  eq(S.db.stories.length, nS);
});

test('โหมดทีม: ไฟล์ที่อัปขึ้นไดรฟ์แล้วเก็บแค่ข้อมูลอ้างอิง (driveId/driveItemId/webUrl) ไม่ฝัง data:', function () {
  var t = cfTask();
  var s = S.addCommentWithFiles(t.id, 'รูปจากมือถือ', null, [{
    name: 'IMG_0001.jpg', size: 1900000, mime: 'image/jpeg', url: 'https://contoso.sharepoint.com/x/IMG_0001.jpg',
    driveId: 'b!drive', driveItemId: '01ITEM', webUrl: 'https://contoso.sharepoint.com/x/IMG_0001.jpg', remote: true
  }]);
  var a = S.task(t.id).attachments.filter(function (x) { return x.id === s.attIds[0]; })[0];
  eq([a.remote, a.driveId, a.driveItemId, a.webUrl, a.size], [true, 'b!drive', '01ITEM', 'https://contoso.sharepoint.com/x/IMG_0001.jpg', 1900000]);
  ok(!/^data:/.test(a.url), 'ไม่มีเนื้อไฟล์ในข้อมูลกลาง');
});

test('ลบความเห็น: ไฟล์ที่ตัวเองแนบมากับความเห็นหายด้วย (ย้อนกลับครั้งเดียว) · กู้จากถังขยะได้ไฟล์คืน', function () {
  var t = cfTask();
  S.setProjectMember('p_launch', 'u_me', 'comment');
  asRole('member');                                   // แสดงความเห็นได้ แก้งาน (เอาไฟล์แนบออก) ไม่ได้
  var nA = S.task(t.id).attachments.length;
  var s = S.addCommentWithFiles(t.id, '', null, CF_FILES);
  eq(S.task(t.id).attachments.length, nA + 2);
  ok(S.deleteComment(s.id), 'ลบความเห็นของตัวเองได้');
  eq(S.task(t.id).attachments.length, nA, 'ไฟล์ไม่ค้างในงาน');
  S.undo();
  eq(S.task(t.id).attachments.length, nA + 2, 'ย้อนกลับครั้งเดียวคืนทั้งความเห็นและไฟล์');
  ok(S.story(s.id), 'ความเห็นกลับมา');
  S.deleteComment(s.id);
  var tr = S.trashItems().filter(function (x) { return x.kind === 'comment'; })[0];
  ok(tr && /brief\.pdf/.test(tr.name), 'ถังขยะบอกชื่อไฟล์แทนข้อความว่าง: ' + (tr && tr.name));
  ok(S.restoreTrash(tr.id).ok, 'กู้คืนได้');
  eq(S.task(t.id).attachments.length, nA + 2, 'ไฟล์กลับมาพร้อมความเห็น');
  eq(S.story(s.id).attIds.length, 2);
});

test('ลบความเห็น: ไฟล์ที่คนอื่นแนบไม่ถูกแตะ', function () {
  var t = cfTask();
  var s = S.addCommentWithFiles(t.id, 'ไฟล์ของฉัน', null, [CF_FILES[0]]);
  var a = S.task(t.id).attachments.filter(function (x) { return x.id === s.attIds[0]; })[0];
  a.addedBy = 'u_nan';                                // สมมติว่าคนอื่นเป็นคนแนบ
  S.deleteComment(s.id);
  ok(S.task(t.id).attachments.some(function (x) { return x.id === a.id; }), 'ไฟล์ของคนอื่นยังอยู่');
});