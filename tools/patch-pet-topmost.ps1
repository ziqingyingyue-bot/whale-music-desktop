# 给桌宠加"定期重新置顶"：有些窗口也置顶时会压住桌宠
$p = 'C:\Users\user\Desktop\whale-music-port\app\pet\pet.ps1'
$t = [System.IO.File]::ReadAllText($p, [System.Text.Encoding]::UTF8)

# 1) 增加 SetWindowPos 的 P/Invoke
$oldDpi = @'
try {
  Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class DpiAware { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'
  [void][DpiAware]::SetProcessDPIAware()
} catch {}
'@
$newDpi = @'
try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class PetWin {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
  public const uint SWP_NOMOVE = 0x0002;
  public const uint SWP_NOSIZE = 0x0001;
  public const uint SWP_NOACTIVATE = 0x0010;
}
"@
  [void][PetWin]::SetProcessDPIAware()
} catch {}
'@
if ($t.Contains($oldDpi)) {
  $t = $t.Replace($oldDpi, $newDpi)
  Write-Output 'P/Invoke 已加'
} else {
  Write-Output 'P/Invoke 锚点未命中'
}

# 2) 窗口句柄 + 强制置顶函数（放在 ShowDialog 之前）
$oldShow = '[void]$win.ShowDialog()'
$newShow = @'
# 句柄到手后用于强制置顶
$win.Add_SourceInitialized({
  $script:Hwnd = (New-Object System.Windows.Interop.WindowInteropHelper($win)).Handle
})

function Assert-Topmost {
  if (-not $script:Hwnd) { return }
  if (-not $win.Topmost) { return }
  try {
    [void][PetWin]::SetWindowPos($script:Hwnd, [PetWin]::HWND_TOPMOST, 0, 0, 0, 0,
      [PetWin]::SWP_NOMOVE -bor [PetWin]::SWP_NOSIZE -bor [PetWin]::SWP_NOACTIVATE)
  } catch {}
}

[void]$win.ShowDialog()
'@
if ($t.Contains($oldShow)) {
  $t = $t.Replace($oldShow, $newShow)
  Write-Output '强制置顶函数已加'
} else {
  Write-Output 'ShowDialog 锚点未命中'
}

# 3) 动画定时器里每 2 秒重申一次置顶
$oldTick = '  $petRotate.Angle = [Math]::Sin($script:Phase * 0.8) * $(if ($script:Playing) { 6.0 } else { 2.0 })'
$newTick = @'
  $petRotate.Angle = [Math]::Sin($script:Phase * 0.8) * $(if ($script:Playing) { 6.0 } else { 2.0 })

  # 每 2 秒重申置顶：别的置顶窗口会把桌宠压住
  if ($script:Tick % 20 -eq 0) { Assert-Topmost }
'@
if ($t.Contains($oldTick)) {
  $t = $t.Replace($oldTick, $newTick)
  Write-Output '定时置顶已加'
} else {
  Write-Output '定时器锚点未命中'
}

[System.IO.File]::WriteAllText($p, $t, (New-Object System.Text.UTF8Encoding($true)))
Write-Output '已写回'
