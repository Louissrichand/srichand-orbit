/* Orbit — ตั้งค่าเชื่อมบัญชีบริษัท
 *
 * ไฟล์นี้เป็นไฟล์เดียวที่ต้องแก้เพื่อเปิดโหมดทีม
 * ถ้า clientId ว่างไว้ ระบบจะทำงานแบบเดิมทุกอย่าง (เก็บข้อมูลในเบราว์เซอร์เครื่องเดียว)
 * จึงปลอดภัยที่จะ deploy ไฟล์นี้แบบว่างไว้ก่อน
 *
 * วิธีกรอก ดูขั้นตอนใน SETUP-M365.md
 */
window.OrbitConfig = {

  // ชื่อองค์กรที่แสดงในหน้าตั้งค่า ไม่มีผลกับการเชื่อมต่อ
  orgName: 'Srichand',

  /* ---- Microsoft Entra ID ---- */

  // Directory (tenant) ID จากหน้า App registration
  tenantId: 'b5af7bf9-3490-448d-ac86-56fd1a5d5fe9',

  // Application (client) ID จากหน้าเดียวกัน
  // เว้นว่าง = ปิดโหมดทีม ใช้งานแบบเครื่องเดียวเหมือนเดิม
  clientId: '2465b722-4b8e-4462-a9f9-6508cb372b96',

  /* ---- ที่เก็บข้อมูลกลาง (SharePoint ของบริษัท) ---- */

  // โดเมน SharePoint เช่น 'srichand.sharepoint.com'
  siteHostname: 'srichand.sharepoint.com',

  // เส้นทางไซต์ที่จะเก็บไฟล์ เช่น '/sites/Orbit'
  // ถ้าเว้นว่างจะใช้ OneDrive ของผู้ใช้แทน (ไม่แชร์กับทีม เหมาะกับการทดสอบ)
  sitePath: '/sites/business-development',

  // ที่อยู่ไฟล์ในไลบรารีเอกสาร
  filePath: 'Orbit Project/orbit-db.json',

  /* ---- สวิตช์ปิดฟีเจอร์ ----
   * ไฟล์ flags.json ที่รากของเว็บ (ถ้ามี) ชนะค่าตรงนี้
   * ปิดฟีเจอร์ที่พังได้ทันทีโดยแก้ flags.json บรรทัดเดียว ไม่ต้องแก้โค้ด
   * ค่า false แถวที่สอง = ฟีเจอร์ที่ซ่อนไว้เพราะทีมยังไม่ได้ใช้ (ธ.ค. 2026) ตั้ง true เพื่อเปิดคืน */
  flags: { automations: true, gantt: true, portfolios: true, asanaImport: true, mcpWrites: true,
    embeds: false, timesheets: false, workload: false, goals: false, reports: false, teams: false, forms: false, taskExtras: false,
    approvals: false, taskTypes: false },

  /* ---- พฤติกรรมการซิงก์ ---- */

  // หน่วงก่อนส่งขึ้น หลังหยุดแก้ (มิลลิวินาที)
  pushDelayMs: 1500,

  // ระยะเวลาถามหางานใหม่จากเพื่อนร่วมทีม (มิลลิวินาที)
  pollMs: 15000
};
