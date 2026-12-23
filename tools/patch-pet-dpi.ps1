# 给 pet.ps1 加 DPI 感知 + 位置钳制
$p = 'C:\Users\user\Desktop\whale-music-port\app\pet\pet.ps1'
$t = [System.IO.File]::ReadAllText($p, [System.Text.Encoding]::UTF8)

$old1 = "`$ErrorActionPreference = 'Stop'"
$new1 = @'
$ErrorActionPreference = 'Stop'

# 让进程按物理像素工作：否则 150% 缩放下窗口会被算到屏幕外
try {
  Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class DpiAware { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'
  [void][DpiAware]::SetProcessDPIAware()
} catch {}
'@
if ($t.Contains($old1)) {
  $t = $t.Replace($old1, $new1)
  Write-Output '已加 DPI 感知'
} else {
  Write-Output 'DPI 锚点未命中'
}

$old2 = @'
if ($px -lt 0 -or $py -lt 0) {
  $wa = [System.Windows.SystemParameters]::WorkArea
  $px = [int]($wa.Right - 340)
  $py = [int]($wa.Bottom - 200)
}
'@
$new2 = @'
if ($px -lt 0 -or $py -lt 0) {
  $wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  $px = [int]($wa.Right - 300)
  $py = [int]($wa.Bottom - 190)
}
# 无论来源如何都夹到屏幕内，避免跑到屏幕外看不见
$sb = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$px = [Math]::Max($sb.Left, [Math]::Min($px, $sb.Right - 320))
$py = [Math]::Max($sb.Top, [Math]::Min($py, $sb.Bottom - 180))
'@
if ($t.Contains($old2)) {
  $t = $t.Replace($old2, $new2)
  Write-Output '已加位置钳制'
} else {
  Write-Output '位置锚点未命中'
}

[System.IO.File]::WriteAllText($p, $t, (New-Object System.Text.UTF8Encoding($true)))
Write-Output '已写回（UTF-8 BOM）'
