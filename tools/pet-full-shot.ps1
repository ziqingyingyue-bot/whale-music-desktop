param([int]$Wait = 6)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$pet = [System.IO.Path]::GetFullPath((Join-Path $here '..\app\pet\pet.ps1'))
$p = Start-Process -FilePath 'powershell' -PassThru -WindowStyle Hidden -ArgumentList @(
  '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $pet, '-Demo', '-X', '600', '-Y', '400'
)
Start-Sleep -Seconds $Wait

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
Write-Output ("Bounds: {0}x{1} at {2},{3}" -f $b.Width, $b.Height, $b.X, $b.Y)

$bmp = New-Object System.Drawing.Bitmap($b.Width, $b.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.X, $b.Y, 0, 0, $bmp.Size)
$out = [System.IO.Path]::GetFullPath((Join-Path $here 'shots\pet-full.png'))
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
Write-Output "Saved: $out"
$g.Dispose()
$bmp.Dispose()

Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*pet.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
