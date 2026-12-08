/* ตรวจรอบ 2 — ความปลอดภัยฝั่งข้อมูล (S7 สื่อฝัง) */

test('S7: เว็บทั่วไปไม่ฝังเลย (L4) บริการในรายการได้ allow-same-origin', function () {
  /* L4 (ธ.ค. 2026) — เดิมเว็บทั่วไปฝังได้ใน sandbox ที่ไม่มี allow-same-origin ตอนนี้ไม่ฝังเลย (แม้ผู้ดูแลอนุญาตแท็บลิงก์) */
  eq(S.embedFrame('https://example.org/page'), null);
  S.db.settings.embedAnyHost = true;
  eq(S.embedFrame('https://example.org/page'), null, 'อนุญาตแท็บลิงก์แล้วก็ยังไม่ฝังในกรอบ');
  var yt = S.embedFrame('https://www.youtube.com/watch?v=abc123');
  ok(yt && yt.src.indexOf('https://www.youtube-nocookie.com/embed/abc123') === 0, 'แปลงเป็นลิงก์ฝัง');
  ok(yt.sandbox.indexOf('allow-same-origin') >= 0, 'YouTube ต้องมี allow-same-origin');
  var sp = S.embedFrame('https://contoso.sharepoint.com/:x:/r/sites/x/_layouts/15/Doc.aspx?sourcedoc=1');
  ok(sp && sp.sandbox.indexOf('allow-same-origin') >= 0 && /action=embedview/.test(sp.src));
});

test('S7: ตรวจซ้ำตอนแสดง — ไม่ใช่ https หรือชี้กลับโดเมนของแอป ไม่โหลด', function () {
  eq(S.embedFrame('javascript:alert(1)'), null);
  eq(S.embedFrame('http://example.org/'), null);
  eq(S.embedFrame('data:text/html,<b>x</b>'), null);
  var here = String(location.hostname || 'localhost');
  eq(S.embedFrame('https://' + here + '/login.html'), null, 'โดเมนเดียวกับแอป');
});
