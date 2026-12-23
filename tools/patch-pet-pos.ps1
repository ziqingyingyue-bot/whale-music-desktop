# 位置改用 WPF 自己的 WorkArea（DIP 单位，和 Left/Top 一致），并夹紧
$p = 'C:\Users\user\Desktop\whale-music-port\app\pet\pet.ps1'
$t = [System.IO.File]::ReadAllText($p, [System.Text.Encoding]::UTF8)

$old = @'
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

$new = @'
# 所有坐标都用 WPF 的 DIP 单位（与 Window.Left/Top 同一坐标系），避免 DPI 换算错位
$wa = [System.Windows.SystemParameters]::WorkArea
if ($px -lt 0 -or $py -lt 0) {
  $px = [int]($wa.Right - 300)
  $py = [int]($wa.Bottom - 180)
}
# 夹到工作区内，保证一定看得见
$px = [Math]::Max($wa.Left, [Math]::Min($px, $wa.Right - 320))
$py = [Math]::Max($wa.Top, [Math]::Min($py, $wa.Bottom - 170))
'@

if ($t.Contains($old)) {
  $t = $t.Replace($old, $new)
  Write-Output '位置计算已改为 WPF DIP 坐标'
} else {
  Write-Output '位置锚点未命中'
}

[System.IO.File]::WriteAllText($p, $t, (New-Object System.Text.UTF8Encoding($true)))
Write-Output '已写回'
