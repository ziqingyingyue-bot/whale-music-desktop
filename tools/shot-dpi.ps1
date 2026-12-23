param([string]$Out = '')

$ErrorActionPreference = 'Stop'
try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ShotDpi {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
"@
  [void][ShotDpi]::SetProcessDPIAware()
} catch {}

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Out) { $Out = [System.IO.Path]::GetFullPath((Join-Path $here 'shots\pet-shot.png')) }

$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
Write-Output ("Bounds: {0}x{1}" -f $b.Width, $b.Height)

$bmp = New-Object System.Drawing.Bitmap($b.Width, $b.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen(0, 0, 0, 0, $bmp.Size)

# 右下角 520x320 单独存一份，方便看桌宠
$w = [Math]::Min(520, $b.Width)
$h = [Math]::Min(320, $b.Height)
$rect = New-Object System.Drawing.Rectangle(([int]($b.Width - $w)), ([int]($b.Height - $h)), $w, $h)
$crop = $bmp.Clone($rect, $bmp.PixelFormat)
$corner = $Out -replace '\.png$', '-corner.png'
$crop.Save($corner, [System.Drawing.Imaging.ImageFormat]::Png)
$crop.Dispose()

$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
Write-Output "Saved: $Out"
Write-Output "Corner: $corner"
