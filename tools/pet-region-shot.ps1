param([int]$X = 1367, [int]$Y = 819, [int]$W = 340, [int]$H = 150, [string]$Out = '')

Add-Type -AssemblyName System.Drawing
if (-not $Out) { $Out = 'C:\Users\user\Desktop\whale-music-port\shots\pet-region.png' }

$bmp = New-Object System.Drawing.Bitmap($W, $H)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($X, $Y, 0, 0, $bmp.Size)
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
Write-Output "Saved: $Out"
