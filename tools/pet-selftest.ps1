# 桌宠自检：启动（隐藏控制台）→ 全屏截图 → 关闭
param(
  [int]$X = -1,
  [int]$Y = -1,
  [string]$Out = ''
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$pet = [System.IO.Path]::GetFullPath((Join-Path $here '..\app\pet\pet.ps1'))

$args = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', $pet, '-Demo')
if ($X -ge 0) { $args += @('-X', $X) }
if ($Y -ge 0) { $args += @('-Y', $Y) }

$ps = Start-Process -FilePath 'powershell' -PassThru -WindowStyle Hidden -ArgumentList $args
Start-Sleep -Seconds 3

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$rect = New-Object System.Drawing.Rectangle(0, 0, $bounds.Width, $bounds.Height)
$bmp = New-Object System.Drawing.Bitmap($rect.Width, $rect.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
try {
  $g.CopyFromScreen(0, 0, 0, 0, $bmp.Size)
  if (-not $Out) { $Out = Join-Path $here 'shots\pet-screen.png' }
  $Out = [System.IO.Path]::GetFullPath($Out)
  $dir = Split-Path -Parent $Out
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  $bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
  Write-Output "截图: $Out"
} finally {
  $g.Dispose(); $bmp.Dispose()
}

Start-Sleep -Milliseconds 300
Stop-Process -Id $ps.Id -Force -ErrorAction SilentlyContinue
Write-Output '完成'
