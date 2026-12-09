# Orbit MCP — ให้ Claude อ่านและจัดการงานใน Orbit

ส่วนขยายนี้ให้ Claude Desktop และ Claude Code ค้นหางาน ดูงานของฉัน สร้าง/แก้งาน ทำงานเสร็จ และแสดงความเห็นใน Orbit
ด้วยบัญชี Microsoft ของบริษัท ในสิทธิ์ของผู้ใช้คนนั้นเอง (เห็นและแก้ได้เท่าที่แอป Orbit อนุญาต)

- คู่มือสำหรับทีมและสิ่งที่ฝ่าย IT ต้องตั้งค่า: [`docs/MCP.md`](../docs/MCP.md)
- ติดตั้งใน Claude Desktop: Settings → Extensions → ติดตั้งไฟล์ `orbit-<รุ่น>.mcpb`
- ใช้กับ Claude Code: `claude mcp add orbit -- node <ที่อยู่ repo>/mcp/server.js`

## สำหรับนักพัฒนา

| ไฟล์ | หน้าที่ |
| --- | --- |
| `server.js` | จุดเริ่ม (stdio) ต่อทุกส่วนเข้าด้วยกัน |
| `lib/jsonrpc.js` | JSON-RPC 2.0 / MCP ทั้งยุค `initialize` (2025-xx) และยุค `_meta` ต่อคำขอ (2026-07-28) |
| `lib/auth.js` | เข้าสู่ระบบ Entra ID: PKCE + loopback (ค่าเริ่มต้น) หรือรหัสอุปกรณ์ โทเคนในหน่วยความจำ |
| `lib/dpapi.js` | (ไม่บังคับ) จำการเข้าสู่ระบบแบบเข้ารหัส Windows DPAPI |
| `lib/graph.js` | อ่าน/เขียนไฟล์ข้อมูลกลางบน SharePoint ด้วย eTag / If-Match |
| `lib/store-loader.js` | โหลด `app/store.js` ตัวจริงใน Node (กติกาเดียวกับแอป) |
| `lib/orbit.js` | ลำดับการอ่าน/เขียนอย่างปลอดภัย (ตรวจก่อนส่ง, 412, รุ่นใหม่กว่า, สวิตช์ปิด) |
| `lib/tools.js` | เครื่องมือ `orbit_*` |
| `lib/confirm.js` | หน้าต่างยืนยันทุกการเขียน (MCP elicitation: คำขอจากเซิร์ฟเวอร์ยุคเดิม / InputRequiredResult ยุค 2026-07-28) |
| `build.js` / `build.ps1` | สร้างไฟล์ `.mcpb` (zip) ไม่พึ่ง npm |
| `test/` | เทสต์: `node mcp/test/run.js` (Graph ปลอม ไม่ต่อ Microsoft) |

ไม่มี npm dependency — Claude Desktop รันส่วนขยายด้วย Node ที่มากับตัวโปรแกรม
