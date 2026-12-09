/* ตรวจความปลอดภัย L3 (รูปจากเว็บภายนอก = พิกเซลติดตาม) และ L4 (สื่อฝังเฉพาะบริการในรายการ) */

test('L3: safeImgUrl — data:/blob:/SharePoint ของบริษัทผ่าน เว็บอื่นไม่ผ่าน', function () {
  eq(S.safeImgUrl('data:image/png;base64,AAAA'), true);
  eq(S.safeImgUrl('blob:http://localhost/abc'), true);
  eq(S.safeImgUrl('https://srichand.sharepoint.com/sites/x/a.png'), true);
  eq(S.safeImgUrl('https://srichand-my.sharepoint.com/personal/x/a.png'), true);
  eq(S.safeImgUrl('https://evil.example/pixel.png'), false);
  eq(S.safeImgUrl('https://srichand.sharepoint.com.evil.example/a.png'), false);
  eq(S.safeImgUrl('https://user@srichand.sharepoint.com/a.png'), false);
  eq(S.safeImgUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  eq(S.safeImgUrl('javascript:alert(1)'), false);
});

test('L3: ไฟล์แนบรูปจากเว็บภายนอกไม่ถือเป็นรูป (แสดงเป็นลิงก์) และ attImgSrc คืนค่าว่าง', function () {
  var ext = { id: 'a1', name: 'x.png', url: 'https://evil.example/x.png' };
  eq(S.isImageAtt(ext), false);
  eq(S.attImgSrc(ext), '');
  var inl = { id: 'a2', name: 'y.png', url: 'data:image/png;base64,AA', mime: 'image/png' };
  eq(S.isImageAtt(inl), true);
  eq(S.attImgSrc(inl), inl.url);
  var drv = { id: 'a3', name: 'z.png', url: 'https://srichand.sharepoint.com/z.png', remote: true, driveId: 'd', driveItemId: 'i', mime: 'image/png' };
  eq(S.isImageAtt(drv), true);
});

test('L4: สื่อฝังรับเฉพาะบริการในรายการ — เว็บอื่นถูกปฏิเสธ (reason host)', function () {
  var r = S.embedSrc('https://evil.example/login');
  eq([r.ok, r.reason, r.domain], [false, 'host', 'evil.example']);
  eq(S.embedFrame('https://evil.example/login'), null);
  eq(S.addEmbed('p_launch', 'x', 'https://evil.example/login').ok, false);
  var g = S.embedSrc('https://docs.google.com/document/d/abc/edit');
  eq([g.ok, g.host, g.domain], [true, 'gdocs', 'docs.google.com']);
  var c = S.embedSrc('https://www.canva.com/design/DAF1/view');
  eq([c.ok, c.host], [true, 'canva']);
  ok(/[?&]embed/.test(c.src), 'ลิงก์ Canva ต้องแปลงเป็นลิงก์ฝัง');
  eq(S.embedFrame('https://docs.google.com/document/d/abc/edit').domain, 'docs.google.com');
});

test('L4: ผู้ดูแลระบบอนุญาตแท็บลิงก์เว็บอื่นได้ (ไม่ฝังในกรอบ) — สมาชิกเปิดสวิตช์ไม่ได้', function () {
  asRole('member');
  eq(S.setEmbedAnyHost(true), false);
  eq(S.embedAnyHost(), false);
  asRole('admin');
  eq(S.setEmbedAnyHost(true), true);
  var r = S.addEmbed('p_launch', '', 'https://example.org/report');
  eq(r.ok, true, 'เปิดสวิตช์แล้วเพิ่มลิงก์เว็บอื่นได้');
  eq(r.embed.host, 'web');
  eq(S.embedFrame(r.embed.src), null, 'แต่ไม่ฝังในกรอบ (CSP frame-src ไม่อนุญาตอยู่แล้ว)');
});
