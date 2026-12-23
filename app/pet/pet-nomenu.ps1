# ============================================================
#  鲸鱼音乐 · 桌宠（WPF 独立置顶窗口）
#  - 自由拖动，松手吸附到屏幕边缘；贴右边时泡泡翻到左侧
#  - 右键菜单：上一首 / 播放暂停 / 下一首 / 切音源 / 切音质 / 置顶 / 退出
# ============================================================
param(
  [int]$Port = 17631,
  [switch]$Demo,
  [switch]$SelfTest,
  [int]$X = -1,
  [int]$Y = -1
)

$ErrorActionPreference = 'Stop'

# DPI 感知：否则 150% 缩放下坐标错位、窗口跑到屏幕外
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

Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase

$script:ApiBase = "http://127.0.0.1:$Port"
$script:DownPoint = New-Object System.Windows.Point 0, 0
$script:ClickTimer = $null
$script:Playing = $false
$script:LastTitle = ''
$script:Phase = 0.0
$script:BaseTop = 0.0
$script:BaseLeft = 0.0
$script:BubbleVisible = $true
$script:FlashUntil = [DateTime]::MinValue
$script:Dragging = $false
$script:DragMoved = $false
$script:PetSize = 118
$script:SnapDist = 32
$script:BubbleRight = $true
$script:Hwnd = [IntPtr]::Zero

# ---------- 素材 ----------
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$imgPath = Join-Path $here '..\assets\whale_pet.png'
if (-not (Test-Path $imgPath)) { $imgPath = Join-Path $here '..\assets\whale_avatar.jpg' }
$imgPath = [System.IO.Path]::GetFullPath($imgPath)

# ---------- 界面 ----------
$sz = $script:PetSize
[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent"
        Topmost="True" ShowInTaskbar="False" ResizeMode="NoResize"
        SizeToContent="WidthAndHeight" WindowStartupLocation="Manual">
  <Grid Margin="6">
    <StackPanel x:Name="Row" Orientation="Horizontal" VerticalAlignment="Bottom">
      <Grid Width="$sz" Height="$sz" x:Name="PetBox">
        <Ellipse Width="$sz" Height="$sz" Fill="#143F6CE0" />
        <Image x:Name="PetImg" Width="$sz" Height="$sz" Stretch="UniformToFill">
          <Image.RenderTransform>
            <RotateTransform x:Name="PetRotate" CenterX="$($sz/2)" CenterY="$($sz/2)" />
          </Image.RenderTransform>
        </Image>
      </Grid>

      <Border x:Name="Bubble" Margin="6,0,0,48" MaxWidth="232" CornerRadius="13"
              Background="#F7FFFFFF" BorderBrush="#223F6CE0" BorderThickness="1"
              VerticalAlignment="Center" Padding="11,7">
        <Border.Effect>
          <DropShadowEffect BlurRadius="12" ShadowDepth="2" Opacity="0.18"/>
        </Border.Effect>
        <StackPanel>
          <TextBlock x:Name="BubbleTitle" FontSize="11.5" FontWeight="SemiBold"
                     Foreground="#2A3556" TextWrapping="Wrap" Text="鲸鱼音乐"/>
          <TextBlock x:Name="BubbleText" FontSize="11.5" Margin="0,3,0,0"
                     Foreground="#5B6B93" TextWrapping="Wrap" Text="点我播放音乐 ~"/>
        </StackPanel>
      </Border>
    </StackPanel>
  </Grid>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader $xaml
$win = [Windows.Markup.XamlReader]::Load($reader)
$row = $win.FindName('Row')
$petImg = $win.FindName('PetImg')
$petBox = $win.FindName('PetBox')
$petRotate = $win.FindName('PetRotate')
$bubble = $win.FindName('Bubble')
$bubbleTitle = $win.FindName('BubbleTitle')
$bubbleText = $win.FindName('BubbleText')

$bmp = New-Object System.Windows.Media.Imaging.BitmapImage
$bmp.BeginInit()
$bmp.CacheOption = 'OnLoad'
$bmp.UriSource = New-Object System.Uri($imgPath)
$bmp.EndInit()
$petImg.Source = $bmp

$clip = New-Object System.Windows.Media.EllipseGeometry
$clip.Center = New-Object System.Windows.Point(($sz / 2), ($sz / 2))
$clip.RadiusX = $sz / 2
$clip.RadiusY = $sz / 2
$petImg.Clip = $clip

# ---------- 位置与吸附 ----------
$posDir = Join-Path $env:LOCALAPPDATA 'WhaleMusic'
$posFile = Join-Path $posDir 'pet-pos.txt'

function Get-WorkArea { return [System.Windows.SystemParameters]::WorkArea }

function Set-Position([double]$x, [double]$y) {
  $wa = Get-WorkArea
  $w = if ($win.ActualWidth -gt 0) { $win.ActualWidth } else { 380 }
  $h = if ($win.ActualHeight -gt 0) { $win.ActualHeight } else { 150 }
  $x = [Math]::Max($wa.Left, [Math]::Min($x, $wa.Right - $w))
  $y = [Math]::Max($wa.Top, [Math]::Min($y, $wa.Bottom - $h))
  $win.Left = $x
  $win.Top = $y
  $script:BaseLeft = $x
  $script:BaseTop = $y
  Update-BubbleSide
}

function Save-Pos {
  try {
    if (-not (Test-Path $posDir)) { New-Item -ItemType Directory -Path $posDir -Force | Out-Null }
    [System.IO.File]::WriteAllText($posFile, "$([int]$win.Left),$([int]$win.Top)")
  } catch {}
}

function Snap-ToEdge {
  $wa = Get-WorkArea
  $w = $win.ActualWidth
  $h = $win.ActualHeight
  $x = $win.Left
  $y = $win.Top
  $d = $script:SnapDist
  $hit = $false

  if ([Math]::Abs($x - $wa.Left) -le $d) { $x = $wa.Left; $hit = $true }
  elseif ([Math]::Abs(($wa.Right - $w) - $x) -le $d) { $x = $wa.Right - $w; $hit = $true }

  if ([Math]::Abs($y - $wa.Top) -le $d) { $y = $wa.Top; $hit = $true }
  elseif ([Math]::Abs(($wa.Bottom - $h) - $y) -le $d) { $y = $wa.Bottom - $h; $hit = $true }

  Set-Position $x $y
  if ($hit) { Save-Pos }
  return $hit
}

function Update-BubbleSide {
  if (-not $win.ActualWidth) { return }
  $wa = Get-WorkArea
  $nearRight = ($win.Left + $win.ActualWidth) -ge ($wa.Right - 6)
  $wantRight = -not $nearRight
  if ($wantRight -eq $script:BubbleRight) { return }
  $script:BubbleRight = $wantRight

  $row.Children.Clear()
  if ($wantRight) {
    $bubble.Margin = '6,0,0,48'
    [void]$row.Children.Add($petBox)
    [void]$row.Children.Add($bubble)
  } else {
    $bubble.Margin = '0,0,6,48'
    [void]$row.Children.Add($bubble)
    [void]$row.Children.Add($petBox)
  }
}

$px = $X; $py = $Y
if ($px -lt 0 -or $py -lt 0) {
  if (Test-Path $posFile) {
    try {
      $parts = (Get-Content $posFile -Raw).Trim().Split(',')
      $px = [int]$parts[0]; $py = [int]$parts[1]
    } catch { $px = -1; $py = -1 }
  }
}
$wa0 = Get-WorkArea
if ($px -lt 0 -or $py -lt 0) {
  $px = [int]($wa0.Right - 300)
  $py = [int]($wa0.Bottom - 170)
}
$win.Left = $px
$win.Top = $py
$script:BaseLeft = $px
$script:BaseTop = $py

# ---------- 通信 ----------
function Send-Command([string]$cmd) {
  if ($Demo) {
    $bubbleTitle.Text = '演示'
    $bubbleText.Text = "指令：$cmd"
    return
  }
  try {
    $body = @{ cmd = $cmd } | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri "$($script:ApiBase)/api/now/command" -Method Post -Body $body -ContentType 'application/json' -TimeoutSec 2 | Out-Null
  } catch {}
}

function Fetch-State {
  if ($Demo) { return $null }
  try { return Invoke-RestMethod -Uri "$($script:ApiBase)/api/now" -Method Get -TimeoutSec 2 } catch { return $null }
}

# ---------- 拖动 / 单击 / 双击 ----------
function Attach-Drag([System.Windows.FrameworkElement]$el) {
  $el.Add_MouseLeftButtonDown({
    param($s, $e)
    $script:Dragging = $true
    $script:DragMoved = $false
    $script:DownPoint = $e.GetPosition($win)
    try { $win.DragMove() } catch {}
    $script:Dragging = $false
    $moved = [Math]::Abs($win.Left - $script:BaseLeft) -gt 2 -or [Math]::Abs($win.Top - $script:BaseTop) -gt 2
    $script:DragMoved = $moved
    if ($moved) {
      [void](Snap-ToEdge)
      Save-Pos
    }
  })

  $el.Add_MouseLeftButtonUp({
    param($s, $e)
    if ($script:DragMoved) { $script:DragMoved = $false; return }

    if ($e.ClickCount -ge 2) {
      if ($script:ClickTimer) { $script:ClickTimer.Stop(); $script:ClickTimer = $null }
      Send-Command 'show'
      return
    }
    if ($script:ClickTimer) { $script:ClickTimer.Stop() }
    $script:ClickTimer = New-Object System.Windows.Threading.DispatcherTimer
    $script:ClickTimer.Interval = [TimeSpan]::FromMilliseconds(260)
    $script:ClickTimer.Add_Tick({
      $script:ClickTimer.Stop()
      $script:ClickTimer = $null
      Send-Command 'toggle'
    })
    $script:ClickTimer.Start()
  })
}

Attach-Drag $petBox
Attach-Drag $bubble

# ---------- 自检 ----------
if ($SelfTest) {
  $wa = Get-WorkArea
  $w = 380.0
  $h = 150.0
  $d = $script:SnapDist
  Write-Output ("WorkArea={0},{1}-{2},{3} snap={4}" -f $wa.Left, $wa.Top, $wa.Right, $wa.Bottom, $d)
  $cases = @(
    @{ n = '左边'; x = $wa.Left + 10; y = 400 },
    @{ n = '右边'; x = $wa.Right - $w - 10; y = 400 },
    @{ n = '上边'; x = 600; y = $wa.Top + 10 },
    @{ n = '下边'; x = 600; y = $wa.Bottom - $h - 10 },
    @{ n = '中央'; x = 600; y = 400 }
  )
  foreach ($c in $cases) {
    $x = [double]$c.x; $y = [double]$c.y
    $sx = $x; $sy = $y; $hit = $false
    if ([Math]::Abs($x - $wa.Left) -le $d) { $sx = $wa.Left; $hit = $true }
    elseif ([Math]::Abs(($wa.Right - $w) - $x) -le $d) { $sx = $wa.Right - $w; $hit = $true }
    if ([Math]::Abs($y - $wa.Top) -le $d) { $sy = $wa.Top; $hit = $true }
    elseif ([Math]::Abs(($wa.Bottom - $h) - $y) -le $d) { $sy = $wa.Bottom - $h; $hit = $true }
    Write-Output ("{0}: ({1},{2}) -> ({3},{4}) snapped={5}" -f $c.n, [int]$x, [int]$y, [int]$sx, [int]$sy, $hit)
  }
  $win.Close()
  return
}

function Assert-Topmost {
  if ($script:Hwnd -eq [IntPtr]::Zero) { return }
  if (-not $win.Topmost) { return }
  try {
    [void][PetWin]::SetWindowPos($script:Hwnd, [PetWin]::HWND_TOPMOST, 0, 0, 0, 0,
      [PetWin]::SWP_NOMOVE -bor [PetWin]::SWP_NOSIZE -bor [PetWin]::SWP_NOACTIVATE)
  } catch {}
}

# ---------- 动画 + 状态刷新 ----------
$script:Tick = 0
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(100)
$timer.Add_Tick({
  $script:Tick++

  if (-not $script:Dragging) {
    $script:Phase += 0.09
    $amp = if ($script:Playing) { 4.0 } else { 2.0 }
    $win.Top = $script:BaseTop + [Math]::Sin($script:Phase) * $amp
    $petRotate.Angle = [Math]::Sin($script:Phase * 0.8) * $(if ($script:Playing) { 6.0 } else { 2.0 })
  }

  if ($script:Tick % 20 -eq 0) { Assert-Topmost }

  if ($script:Tick % 4 -eq 0) {
    $st = Fetch-State
    if ($null -ne $st) {
      $title = [string]$st.title
      $artist = [string]$st.artist
      $lyric = [string]$st.lyric
      $paused = [bool]$st.paused
      $src = [string]$st.source
      $q = [string]$st.quality
      $script:Playing = -not $paused

      $suffix = ''
      if ($src -or $q) { $suffix = '  ·  ' + ($src) + ' / ' + ($q) }

      if ([string]::IsNullOrWhiteSpace($title)) {
        $bubbleTitle.Text = '鲸鱼音乐'
        $bubbleText.Text = '右键我可以切歌、换音源 ~'
        $script:LastTitle = ''
      } else {
        if ($title -ne $script:LastTitle) {
          $script:LastTitle = $title
          $script:FlashUntil = (Get-Date).AddSeconds(4)
        }
        if ((Get-Date) -lt $script:FlashUntil) {
          $bubbleTitle.Text = if ($paused) { '已暂停' } else { '正在播放' }
          $bubbleText.Text = ($(if ($artist) { "$title - $artist" } else { $title })) + $suffix
        } elseif ($paused) {
          $bubbleTitle.Text = '已暂停'
          $bubbleText.Text = $title + $suffix
        } elseif (-not [string]::IsNullOrWhiteSpace($lyric)) {
          $bubbleTitle.Text = $title
          $bubbleText.Text = $lyric
        } else {
          $bubbleTitle.Text = $title
          $bubbleText.Text = ($(if ($artist) { $artist } else { '正在播放' })) + $suffix
        }
      }
    } elseif ($script:Tick -gt 60) {
      $bubbleTitle.Text = '鲸鱼音乐'
      $bubbleText.Text = '主程序好像关掉了'
    }
  }
})
$timer.Start()

$win.Add_SourceInitialized({
  $script:Hwnd = (New-Object System.Windows.Interop.WindowInteropHelper($win)).Handle
})

$win.Add_Loaded({
  Assert-Topmost
  $dt = New-Object System.Windows.Threading.DispatcherTimer
  $dt.Interval = [TimeSpan]::FromMilliseconds(250)
  $dt.Add_Tick({ $dt.Stop(); Update-BubbleSide })
  $dt.Start()
})

$win.Add_Closed({ $timer.Stop() })
[void]$win.ShowDialog()
