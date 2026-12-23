# 给 pet.ps1 加 -SelfTest：验证吸附计算（不显示窗口）
$p = 'C:\Users\user\Desktop\whale-music-port\app\pet\pet.ps1'
$t = [System.IO.File]::ReadAllText($p, [System.Text.Encoding]::UTF8)

# 1) 参数里加 -SelfTest
$old = @'
  [switch]$Demo,
  [int]$X = -1,
  [int]$Y = -1
)
'@
$new = @'
  [switch]$Demo,
  [switch]$SelfTest,
  [int]$X = -1,
  [int]$Y = -1
)
'@
if (-not $t.Contains($old)) { throw 'param 锚点未命中' }
$t = $t.Replace($old, $new)

# 2) 在 ShowDialog 之前插入自检逻辑
$old2 = '[void]$win.ShowDialog()'
$new2 = @'
# ---------- 自检：只验证吸附数学，不显示窗口 ----------
if ($SelfTest) {
  $wa = Get-WorkArea
  $w = 380.0
  $h = 150.0
  $d = $script:SnapDist
  $cases = @(
    @{ name = '贴近左边'; x = $wa.Left + 10; y = 400 },
    @{ name = '贴近右边'; x = $wa.Right - $w - 10; y = 400 },
    @{ name = '贴近上边'; x = 600; y = $wa.Top + 10 },
    @{ name = '贴近下边'; x = 600; y = $wa.Bottom - $h - 10 },
    @{ name = '屏幕中央'; x = 600; y = 400 }
  )
  Write-Output ("WorkArea={0},{1}-{2},{3} snap={4}" -f $wa.Left, $wa.Top, $wa.Right, $wa.Bottom, $d)
  foreach ($c in $cases) {
    $x = [double]$c.x; $y = [double]$c.y
    $sx = $x; $sy = $y; $hit = $false
    if ([Math]::Abs($x - $wa.Left) -le $d) { $sx = $wa.Left; $hit = $true }
    elseif ([Math]::Abs(($wa.Right - $w) - $x) -le $d) { $sx = $wa.Right - $w; $hit = $true }
    if ([Math]::Abs($y - $wa.Top) -le $d) { $sy = $wa.Top; $hit = $true }
    elseif ([Math]::Abs(($wa.Bottom - $h) - $y) -le $d) { $sy = $wa.Bottom - $h; $hit = $true }
    Write-Output ("{0}: ({1},{2}) -> ({3},{4}) snapped={5}" -f $c.name, [int]$x, [int]$y, [int]$sx, [int]$sy, $hit)
  }
  $win.Close()
  return
}

[void]$win.ShowDialog()
'@
if (-not $t.Contains($old2)) { throw 'ShowDialog 锚点未命中' }
$t = $t.Replace($old2, $new2)

[System.IO.File]::WriteAllText($p, $t, (New-Object System.Text.UTF8Encoding($true)))
Write-Output '自检模式已加入'
