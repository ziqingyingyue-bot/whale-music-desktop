# 把 768x768 鲸鱼头像裁成圆形透明 PNG（去掉方形背景）
Add-Type -AssemblyName System.Drawing

$src = Join-Path $PSScriptRoot '..\app\assets\whale_avatar.jpg'
$dst = Join-Path $PSScriptRoot '..\app\assets\whale_pet.png'
$src = [System.IO.Path]::GetFullPath($src)
$dst = [System.IO.Path]::GetFullPath($dst)

$img = [System.Drawing.Image]::FromFile($src)
$size = 384
$bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)

# 圆形裁剪路径
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$path.AddEllipse(0, 0, $size, $size)
$g.SetClip($path)

# 等比缩放绘制
$side = [Math]::Min($img.Width, $img.Height)
$srcRect = New-Object System.Drawing.Rectangle([int](($img.Width - $side) / 2), [int](($img.Height - $side) / 2), $side, $side)
$dstRect = New-Object System.Drawing.Rectangle(0, 0, $size, $size)
$g.DrawImage($img, $dstRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)

$g.Dispose()
$bmp.Save($dst, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
$img.Dispose()

Write-Output "生成: $dst"
