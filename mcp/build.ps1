# Orbit MCP — สร้างไฟล์ส่วนขยาย Claude Desktop (.mcpb) บน Windows
#
#   powershell -ExecutionPolicy Bypass -File mcp\build.ps1 [-OutDir <โฟลเดอร์>] [-SkipTests]
#
# ใช้ Node ที่มีอยู่ (node บน PATH หรือ Node ที่มากับ Adobe Creative Cloud บนเครื่องนี้) ไม่ต้องติดตั้ง npm
# รันเทสต์ของ MCP ก่อน ไม่ผ่าน = ไม่สร้างไฟล์ · ไม่ใช้ Compress-Archive (PowerShell 5.1 ใส่ \ ในชื่อไฟล์ใน zip ทำให้ macOS/Claude อ่านผิด)
param(
  [string]$OutDir = "",
  [switch]$SkipTests
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

$node = $null
$cmd = Get-Command node -ErrorAction SilentlyContinue
if ($cmd) { $node = $cmd.Source }
if (-not $node) {
  $adobe = 'C:\Program Files\Adobe\Adobe Creative Cloud Experience\libs\node.exe'
  if (Test-Path $adobe) { $node = $adobe }
}
if (-not $node) { throw 'ไม่พบ Node.js (ต้องการรุ่น 18 ขึ้นไป)' }

if (-not $SkipTests) {
  & $node (Join-Path $here 'test\run.js')
  if ($LASTEXITCODE -ne 0) { throw 'เทสต์ของ MCP ไม่ผ่าน จึงไม่สร้างไฟล์ .mcpb' }
}

$buildArgs = @((Join-Path $here 'build.js'))
if ($OutDir) { $buildArgs += $OutDir }
& $node @buildArgs
if ($LASTEXITCODE -ne 0) { throw 'สร้างไฟล์ .mcpb ไม่สำเร็จ' }
