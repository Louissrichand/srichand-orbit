/* สิทธิ์: can / canStructureProject / pfCan ตามบทบาท (ตั้งบทบาทของ "ฉัน" ด้วย asRole) */


test('can: ตารางสิทธิ์ตามบทบาท', function () {
  asRole('member');
  eq([S.can('manage'), S.can('structure'), S.can('write'), S.can('comment')], [false, true, true, true]);
  asRole('admin');
  eq([S.can('manage'), S.can('structure'), S.can('write'), S.can('comment')], [true, true, true, true]);
  asRole('guest');
  eq([S.can('manage'), S.can('structure'), S.can('write'), S.can('comment')], [false, false, true, true]);
  asRole('viewer');
  eq([S.can('manage'), S.can('structure'), S.can('write'), S.can('comment')], [false, false, false, false]);
});

test('can: บัญชีที่ถูกปิดใช้งานทำอะไรไม่ได้เลย', function () {
  asRole('admin');
  S.db.users.filter(function (u) { return u.id === 'u_me'; })[0].active = false;
  eq([S.can('manage'), S.can('write'), S.can('comment')], [false, false, false]);
});

test('can(write, งาน): ผู้ดูอย่างเดียวแก้งานไม่ได้ สมาชิกแก้ได้', function () {
  var t = taskNamed('ถ่ายภาพสินค้า 12 รายการ');
  asRole('member');
  eq(S.can('write', t.id), true);
  asRole('viewer');
  eq(S.can('write', t.id), false);
});

test('canStructureProject: ผู้ดูแลระบบ/เจ้าของโปรเจกต์ผ่าน สมาชิกทั่วไปที่ไม่ใช่เจ้าของไม่ผ่าน', function () {
  asRole('member');
  S.project('p_launch').owner = 'u_nan';
  eq(S.canStructureProject('p_launch'), false);
  S.project('p_launch').owner = 'u_me';
  eq(S.canStructureProject('p_launch'), true);
  S.project('p_launch').owner = 'u_nan';
  asRole('admin');
  eq(S.canStructureProject('p_launch'), true);
  eq(S.canStructureProject('p_ไม่มี'), false);
  asRole('viewer');
  eq(S.canStructureProject('p_launch'), false);
});

test('pfCan: ปกติใครแก้โครงสร้างได้ก็ปรับพอร์ตโฟลิโอได้ ล็อกแล้วเฉพาะแอดมิน', function () {
  asRole('member');
  eq(S.pfCan(), true);
  S.db.settings.pfAdminOnly = true;
  eq(S.pfCan(), false);
  asRole('admin');
  eq(S.pfCan(), true);
  asRole('viewer');
  eq(S.pfCan(), false);
});

test('setPfAdminOnly: เฉพาะผู้ดูแลระบบเปลี่ยนได้', function () {
  asRole('member');
  eq(S.setPfAdminOnly(true), false);
  eq(S.pfAdminOnly(), false);
  asRole('admin');
  eq(S.setPfAdminOnly(true), true);
  eq(S.pfAdminOnly(), true);
});

test('setRole: ห้ามลดสิทธิ์ผู้ดูแลระบบคนสุดท้าย', function () {
  asRole('admin');
  eq(S.adminCount(), 1);
  eq(S.setRole('u_me', 'member'), false);
  eq(S.role('u_me'), 'admin');
  eq(S.setRole('u_nan', 'admin'), true);
  eq(S.setRole('u_me', 'member'), true);
});
