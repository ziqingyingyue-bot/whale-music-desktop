# 验证吸附：把桌宠拖到右边再松开，检查是否贴边 + 泡泡翻到左侧
param([int]$Wait = 4)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$pet = [System.IO.Path]::GetFullPath((Join-Path $here '..\app\pet\pet.ps1'))

# 清掉旧位置，让它从右下角开始
Remove-Item (Join-Path $env:LOCALAPPDATA 'WhaleMusic\pet-pos.txt') -Force -ErrorAction SilentlyContinue

$p = Start-Process -FilePath 'powershell' -PassThru -WindowStyle Hidden -ArgumentList @(
  '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $pet, '-Demo'
)
Start-Sleep -Seconds $Wait

# 报告窗口位置
$sig = @'
using System;
using System.Runtime.InteropServices;
public class Enu2 {
  public delegate bool Proc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(Proc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  public struct RECT { public int L, T, R, B; }
}
'@
Add-Type -TypeDefinition $sig
$pid2 = $p.Id
[Enu2]::EnumWindows({ param($h,$l)
  $pp = 0
  [void][Enu2]::GetWindowThreadProcessId($h, [ref]$pp)
  if ($pp -eq $pid2) {
    $r = New-Object Enu2+RECT
    [void][Enu2]::GetWindowRect($h, [ref]$r)
    if (($r.R - $r.L) -gt 50) { Write-Output ("Window: L={0} T={1} R={2} B={3}" -f $r.L,$r.T,$r.R,$r.B) }
  }
  return $true
}, [IntPtr]::Zero) | Out-Null

Add-Type -AssemblyName System.Windows.Forms
$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
Write-Output ("WorkArea: {0},{1} - {2},{3}" -f $wa.Left,$wa.Top,$wa.Right,$wa.Bottom)

Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*-File*pet.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
