param()
$ErrorActionPreference = 'Stop'
try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class Spi {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
"@
  [void][Spi]::SetProcessDPIAware()
} catch {}

Add-Type -AssemblyName System.Windows.Forms
$add = @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class Enu {
  public delegate bool Proc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(Proc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  public struct RECT { public int L, T, R, B; }
}
'@
Add-Type -TypeDefinition $add

$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$all = [System.Windows.Forms.Screen]::AllScreens
Write-Output ("Primary: {0}x{1} at {2},{3}" -f $b.Width, $b.Height, $b.X, $b.Y)
foreach ($s in $all) {
  Write-Output ("Monitor: {0}x{1} at {2},{3} primary={4}" -f $s.Bounds.Width, $s.Bounds.Height, $s.Bounds.X, $s.Bounds.Y, $s.Primary)
}

$pids = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*-File*pet.ps1*' } | Select-Object -ExpandProperty ProcessId)
Write-Output ("Pet PIDs: " + ($pids -join ','))

$rows = New-Object System.Collections.ArrayList
[Enu]::EnumWindows({ param($h, $l)
  $pp = 0
  [void][Enu]::GetWindowThreadProcessId($h, [ref]$pp)
  if ($pids -contains $pp) {
    $r = New-Object Enu+RECT
    [void][Enu]::GetWindowRect($h, [ref]$r)
    if (($r.R - $r.L) -gt 50) {
      [void]$rows.Add(("L={0} T={1} R={2} B={3} vis={4}" -f $r.L, $r.T, $r.R, $r.B, [Enu]::IsWindowVisible($h)))
    }
  }
  return $true
}, [IntPtr]::Zero) | Out-Null
$rows | ForEach-Object { Write-Output $_ }
