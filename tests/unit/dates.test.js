/* ตัวช่วยวันที่ / วันทำงาน
 * หมายเหตุ: Orbit ยังไม่มีปฏิทินวันหยุดนักขัตฤกษ์ไทย — "วันทำงาน" มี 3 โหมด: all, mon-fri, mon-sat
 * (2026-12-04 = ศุกร์, 12-05 = เสาร์, 12-06 = อาทิตย์, 12-07 = จันทร์) */

test('addDays ข้ามเดือน/ปี/ปีอธิกสุรทิน และเลื่อนถอยหลัง', function () {
  eq(S.addDays('2026-12-31', 1), '2027-01-01');
  eq(S.addDays('2028-02-28', 1), '2028-02-29');
  eq(S.addDays('2027-02-28', 1), '2027-03-01');
  eq(S.addDays('2026-03-01', -1), '2026-02-28');
  eq(S.addDays('2026-12-01', 0), '2026-12-01');
});

test('addMonths ตัดวันที่ให้พอดีสิ้นเดือน', function () {
  eq(S.addMonths('2026-01-31', 1), '2026-02-28');
  eq(S.addMonths('2028-01-31', 1), '2028-02-29');
  eq(S.addMonths('2026-11-30', 3), '2027-02-28');
  eq(S.addMonths('2026-12-15', 1), '2027-01-15');
  eq(S.addMonths('2026-03-31', -1), '2026-02-28');
});

test('iso เติมศูนย์ และ daysBetween นับวันปฏิทิน', function () {
  eq(S.iso(new Date(2026, 0, 5)), '2026-01-05');
  eq(S.daysBetween('2026-12-01', '2026-12-25'), 24);
  eq(S.daysBetween('2026-12-25', '2026-12-01'), -24);
  eq(S.daysBetween('2026-12-31', '2027-01-01'), 1);
  eq(S.daysBetween('2026-12-01', '2026-12-01'), 0);
});

test('isWorkday ตามโหมดของโปรเจกต์', function () {
  eq(S.isWorkday('2026-12-04', 'mon-fri'), true);
  eq(S.isWorkday('2026-12-05', 'mon-fri'), false);
  eq(S.isWorkday('2026-12-06', 'mon-fri'), false);
  eq(S.isWorkday('2026-12-05', 'mon-sat'), true);
  eq(S.isWorkday('2026-12-06', 'mon-sat'), false);
  eq(S.isWorkday('2026-12-06', 'all'), true);
  eq(S.isWorkday('2026-12-06'), true);
});

test('nextWorkday ข้ามเสาร์-อาทิตย์', function () {
  eq(S.nextWorkday('2026-12-05', 'mon-fri'), '2026-12-07');
  eq(S.nextWorkday('2026-12-06', 'mon-fri'), '2026-12-07');
  eq(S.nextWorkday('2026-12-04', 'mon-fri'), '2026-12-04');
  eq(S.nextWorkday('2026-12-05', 'mon-sat'), '2026-12-05');
  eq(S.nextWorkday('2026-12-06', 'mon-sat'), '2026-12-07');
  eq(S.nextWorkday('2026-12-05', 'all'), '2026-12-05');
});

test('shiftDate นับวันทำงานข้ามสุดสัปดาห์ และวันปฏิทินปกติ', function () {
  eq(S.shiftDate('2026-12-04', 1, 'workdays', 'mon-fri'), '2026-12-07');
  eq(S.shiftDate('2026-12-04', 5, 'workdays', 'mon-fri'), '2026-12-11');
  eq(S.shiftDate('2026-12-07', -1, 'workdays', 'mon-fri'), '2026-12-04');
  eq(S.shiftDate('2026-12-05', 0, 'workdays', 'mon-fri'), '2026-12-07');
  eq(S.shiftDate('2026-12-04', 3, 'days', 'mon-fri'), '2026-12-07');
  eq(S.shiftDate('2026-12-04', 2, 'workdays', 'all'), '2026-12-08');      // โหมด all ในวันทำงาน = ใช้ จ.–ศ.
});

test('workdaysBetween นับเฉพาะ จ.–ศ.', function () {
  eq(S.workdaysBetween('2026-12-04', '2026-12-07'), 1);
  eq(S.workdaysBetween('2026-12-07', '2026-12-04'), -1);
  eq(S.workdaysBetween('2026-12-07', '2026-12-11'), 4);
  eq(S.workdaysBetween('2026-12-07', '2026-12-07'), 0);
});
