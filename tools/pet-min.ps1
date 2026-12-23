# 最小复现：只显示「圆形鲸鱼 + 气泡」窗口，验证渲染
param([int]$X = 600, [int]$Y = 400, [string]$Mode = 'plain')

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase

$img = 'C:\Users\user\Desktop\whale-music-port\app\assets\whale_pet.png'

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent"
        Topmost="True" ShowInTaskbar="False" ResizeMode="NoResize"
        SizeToContent="WidthAndHeight" WindowStartupLocation="Manual">
  <StackPanel Orientation="Horizontal" Margin="6">
    <Image x:Name="Img" Width="118" Height="118">
      <Image.Clip>
        <EllipseGeometry Center="59,59" RadiusX="59" RadiusY="59" />
      </Image.Clip>
    </Image>
    <Border Background="#F7FFFFFF" CornerRadius="13" Padding="11,7" Margin="6,0,0,40" VerticalAlignment="Center">
      <TextBlock Text="鲸鱼音乐 · 测试" Foreground="#2A3556" FontSize="12"/>
    </Border>
  </StackPanel>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader $xaml
$win = [Windows.Markup.XamlReader]::Load($reader)
$win.Left = $X
$win.Top = $Y

$bmp = New-Object System.Windows.Media.Imaging.BitmapImage
$bmp.BeginInit()
$bmp.CacheOption = 'OnLoad'
$bmp.UriSource = New-Object System.Uri($img)
$bmp.EndInit()
$win.FindName('Img').Source = $bmp

if ($Mode -eq 'topmost') {
  $win.Add_SourceInitialized({
    $h = (New-Object System.Windows.Interop.WindowInteropHelper($win)).Handle
    Write-Output "hwnd=$h"
  })
}

$win.Add_Loaded({
  Write-Output ("loaded: {0}x{1} at {2},{3}" -f $win.ActualWidth, $win.ActualHeight, $win.Left, $win.Top)
})

[void]$win.ShowDialog()
