/* Orbit MCP — ข้อมูลทีมสมมติสำหรับเทสต์ (ไม่ใช่ข้อมูลจริง) สร้างผ่าน Store ของแอปเองเพื่อให้รูปร่างตรงกับไฟล์กลางจริง
 *
 * คน: ผู้ดูแล 1 · สมาชิก 2 · บุคคลภายนอก 1 · ผู้ชม 1 · ปิดบัญชี 1 · ถูกนำออก 1 · ผู้ดูแลเพิ่มอีเมลไว้แต่ยังไม่เคยเข้า 1
 * โปรเจกต์: เปิดทั้งองค์กร (มีฟิลด์ต้องกรอกก่อนเสร็จ) · ส่วนตัว (สมชายเป็นสมาชิก) · โปรเจกต์ที่เชิญบุคคลภายนอก */
'use strict';

var SEEN = '2026-11-01T02:00:00.000Z';
var USERS = {
  admin: { id: 'u_admin1', name: 'อนันต์ ผู้ดูแล', email: 'anan@orbit.test', role: 'admin' },
  member: { id: 'u_member1', name: 'มานี ใจดี', email: 'manee@orbit.test', role: 'member' },
  member2: { id: 'u_member2', name: 'สมชาย รักงาน', email: 'somchai@orbit.test', role: 'member' },
  guest: { id: 'u_guest1', name: 'แขก ภายนอก', email: 'guest@partner.test', role: 'guest' },
  viewer: { id: 'u_viewer1', name: 'ปิติ ดูอย่างเดียว', email: 'piti@orbit.test', role: 'viewer' },
  off: { id: 'u_off1', name: 'ปิด บัญชีแล้ว', email: 'off@orbit.test', role: 'member', active: false },
  removed: { id: 'u_gone1', name: 'ลาออก แล้ว', email: 'gone@orbit.test', role: 'member', removed: true },
  placeholder: { id: 'u_ph_random', name: 'คนใหม่', email: 'new@orbit.test', role: 'member', placeholder: true }
};

function iso(d) {
  var m = String(d.getMonth() + 1), day = String(d.getDate());
  return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (day.length < 2 ? '0' + day : day);
}
function plus(n) { var d = new Date(); d.setDate(d.getDate() + n); return iso(d); }

/** คืนข้อความ JSON ของไฟล์กลางสมมติ และ ids ของสิ่งที่สร้าง (ผ่าน build.ids) */
function build(S) {
  var doc = JSON.parse(JSON.stringify(S.emptyOrgDb()));
  doc.users = [];
  Object.keys(USERS).forEach(function (k) {
    var u = USERS[k];
    if (u.removed) return;
    var row = { id: u.id, name: u.name, email: u.email, color: '#796eff', role: u.role };
    if (!u.placeholder) { row.lastSeenAt = SEEN; row.authBy = 'microsoft'; }
    if (u.active === false) row.active = false;
    doc.users.push(row);
  });
  doc.removedUsers = [{ id: USERS.removed.id, kind: 'removed', name: USERS.removed.name, email: USERS.removed.email, at: SEEN, by: USERS.admin.id }];
  function proj(id, name, owner, vis, sections, fields) {
    return { id: id, name: name, color: '#14aaf5', icon: '', description: 'โปรเจกต์ทดสอบ ' + name, archived: false, defaultView: 'list',
      owner: owner, visibility: vis, views: ['overview', 'list', 'board'], sections: sections, fields: fields || [],
      status: null, automations: [], autoRuns: [], savedViews: [] };
  }
  doc.projects = [
    proj('p_org', 'เปิดตัวสินค้าใหม่', USERS.admin.id, 'org',
      [{ id: 's_todo', name: 'รอเริ่ม' }, { id: 's_doing', name: 'กำลังทำ' }, { id: 's_done', name: 'เสร็จแล้ว' }],
      [{ id: 'f_ch', name: 'ช่องทาง', type: 'select', options: ['Shopee', 'Lazada', 'TikTok'] },
       { id: 'f_budget', name: 'งบ (บาท)', type: 'number', options: [] },
       { id: 'f_tags', name: 'แพลตฟอร์ม', type: 'multi', options: ['Web', 'App'] },
       { id: 'f_owner', name: 'ผู้ดูแลงบ', type: 'person', options: [] },
       { id: 'f_go', name: 'วันเปิดขาย', type: 'date', options: [] }]),
    proj('p_priv', 'ลับ: ราคาปีหน้า', USERS.member2.id, 'private', [{ id: 's_p1', name: 'ร่าง' }, { id: 's_p2', name: 'อนุมัติ' }]),
    proj('p_guest', 'งานกับพาร์ทเนอร์', USERS.admin.id, 'org', [{ id: 's_g1', name: 'เตรียม' }])
  ];
  doc.projects[0].requiredFields = ['f_ch'];
  doc.projects[0].usePriority = true;
  doc.projectMembers = [
    { projectId: 'p_priv', userId: USERS.member2.id, access: 'admin' },
    { projectId: 'p_guest', userId: USERS.guest.id, access: 'edit' },
    { projectId: 'p_org', userId: USERS.viewer.id, access: 'edit' }
  ];
  doc.version = S.SCHEMA;

  /* สร้างงานผ่าน Store ในมุมของแต่ละคน (ได้ประวัติ ผู้ติดตาม การแจ้งเตือน เหมือนของจริง) */
  S.setIdentity(USERS.admin.id);
  S.replaceDb(doc);
  S.setIdentity(USERS.admin.id);
  var ids = {};
  ids.launch = S.createTask({ name: 'เตรียมหน้าร้าน Shopee', notes: 'ทำภาพปกและคำอธิบายสินค้า', assigneeId: USERS.member.id, dueOn: plus(-2) }, 'p_org', 's_todo').id;
  ids.banner = S.createTask({ name: 'ออกแบบแบนเนอร์', assigneeId: USERS.member.id, dueOn: plus(0) }, 'p_org', 's_doing').id;
  ids.press = S.createTask({ name: 'ข่าวประชาสัมพันธ์', assigneeId: USERS.member2.id, dueOn: plus(5) }, 'p_org', 's_todo').id;
  ids.sub = S.createTask({ name: 'ถ่ายรูปสินค้า', parentId: ids.launch, assigneeId: USERS.member.id }, undefined, undefined).id;
  ids.approval = S.createTask({ name: 'อนุมัติงบโฆษณา', type: 'approval', assigneeId: USERS.admin.id }, 'p_org', 's_todo').id;
  ids.guestTask = S.createTask({ name: 'ส่งไฟล์ให้พาร์ทเนอร์', assigneeId: USERS.guest.id, dueOn: plus(3) }, 'p_guest', 's_g1').id;
  S.setFieldValue(ids.banner, 'f_ch', 'Lazada');
  S.addComment(ids.launch, 'เริ่มทำภาพปกแล้ว');
  S.setIdentity(USERS.member2.id);
  S.replaceDb(JSON.parse(S.snapshotJSON()));
  S.setIdentity(USERS.member2.id);
  ids.secret = S.createTask({ name: 'ตั้งราคาใหม่ 2027', notes: 'ราคาลับ 199 บาท', dueOn: plus(1) }, 'p_priv', 's_p1').id;
  S.setIdentity(USERS.member.id);
  S.replaceDb(JSON.parse(S.snapshotJSON()));
  S.setIdentity(USERS.member.id);
  ids.personal = S.createTask({ name: 'งานส่วนตัวของมานี', assigneeId: USERS.member.id, dueOn: plus(10) }).id;
  build.ids = ids;
  return S.snapshotJSON();
}

module.exports = { build: build, USERS: USERS, plus: plus };
