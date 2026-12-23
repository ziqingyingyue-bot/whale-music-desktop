# 截取左下/右下区域，确认桌宠真的画出来了
param([int]$Wait = 5)

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$pet = [System.IO.Path]::GetFullPath((Join-Path $here '..\app\pet\pet.ps1'))
$p = Start-Process -FilePath 'powershell' -PassThru -WindowStyle Hidden -ArgumentList @(
  '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $pet, '-Demo'
)
Start-Sleep -Seconds $Wait

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap($b.Width, $b.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen(0, 0, 0, 0, $bmp.Size)

# 右下角一块（桌宠默认位置）
$rect = New-Object System.Drawing.Rectangle(([int]($b.Width - 460)), ([int]($b.Height - 300)), 460, 300)
$crop = $bmp.Clone($rect, $bmp.PixelFormat)
$out = [System.IO.Path]::GetFullPath((Join-Path $here 'shots\pet-corner.png'))
$crop.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$crop.Dispose(); $g.Dispose(); $bmp.Dispose()

Write-Output "截图: $out"
Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*pet.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
