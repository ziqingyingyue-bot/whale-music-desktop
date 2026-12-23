# ============================================================
#  鲸鱼音乐 · 桌宠（WPF 独立置顶窗口）
#  - 自由拖动，松手吸附到屏幕边缘；贴右边时泡泡翻到左侧
#  - 右键菜单：上一首 / 播放暂停 / 下一首 / 切音源 / 切音质 / 置顶 / 退出
# ============================================================
param(
  [int]$Port = 17631,
  [switch]$Demo,
  [switch]$SelfTest,
  [switch]$MenuTest,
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

# ---- 与主程序一致的色板（对应 app.css 的 CSS 变量） ----
$C_INK    = '#17224D'   # --ink
$C_INK2   = '#3A4770'   # --ink-2
$C_MUTED  = '#8593B8'   # --muted
$C_ACCENT = '#3F6CE0'   # --blue-600
$C_SOFT   = '#F6F9FF'   # --card-soft
$C_CARD   = '#FDFFFFFF' # --card（浮窗留一点点透明）
$C_LINE   = '#264F7DF3' # rgba(79,125,243,0.15)
$C_SHADOW = '#2E274080' # 阴影基色
$RADIUS   = 16          # --radius
$script:SnapDist = 36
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
        <!-- 与主程序 .avatar 一致：圆形 + 3px 白环 + 柔和投影 -->
        <Border Width="$sz" Height="$sz" CornerRadius="999" Background="#E8F0FF"
                BorderBrush="#FFFFFF" BorderThickness="3">
          <Border.Effect>
            <DropShadowEffect BlurRadius="18" ShadowDepth="4" Opacity="0.22" Color="#274080"/>
          </Border.Effect>
          <Image x:Name="PetImg" Stretch="UniformToFill">
            <Image.RenderTransform>
              <RotateTransform x:Name="PetRotate" CenterX="$($sz/2)" CenterY="$($sz/2)" />
            </Image.RenderTransform>
          </Image>
        </Border>
      </Grid>

      <Border x:Name="Bubble" Margin="6,0,0,48" MaxWidth="232" CornerRadius="$RADIUS"
              Background="$C_CARD" BorderBrush="$C_LINE" BorderThickness="1"
              VerticalAlignment="Center" Padding="11,7">
        <Border.Effect>
          <DropShadowEffect BlurRadius="12" ShadowDepth="2" Opacity="0.18"/>
        </Border.Effect>
        <StackPanel>
          <TextBlock x:Name="BubbleTitle" FontSize="11.5" FontWeight="SemiBold"
                     Foreground="$C_INK" TextWrapping="Wrap" Text="鲸鱼音乐"/>
          <TextBlock x:Name="BubbleText" FontSize="11.5" Margin="0,3,0,0"
                     Foreground="$C_MUTED" TextWrapping="Wrap" Text="点我播放音乐 ~"/>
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

$hbFile = Join-Path $posDir 'pet.hb'
$pidFile = Join-Path $posDir 'pet.pid'

# 每秒写一次心跳，主程序据此判断桌宠是否还活着
function Write-Heartbeat {
  try {
    if (-not (Test-Path $posDir)) { New-Item -ItemType Directory -Path $posDir -Force | Out-Null }
    [System.IO.File]::WriteAllText($hbFile, (Get-Date).ToString('o'))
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
  # 默认就靠在右下角（宽度未知，先给个估值，加载后再贴一次边）
  $px = [int]($wa0.Right - 320)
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

# ---------- 右键菜单样式 ----------
$menuXaml = @"
<ResourceDictionary xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
                    xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">
  <Style x:Key="PetMenuStyle" TargetType="ContextMenu">
    <Setter Property="Background" Value="Transparent"/>
    <Setter Property="BorderThickness" Value="0"/>
    <Setter Property="Padding" Value="0"/>
    <Setter Property="Template">
      <Setter.Value>
        <ControlTemplate TargetType="ContextMenu">
          <Border Margin="8" CornerRadius="$RADIUS" Background="$C_CARD"
                  BorderBrush="$C_LINE" BorderThickness="1" Padding="6"
                  MinWidth="176">
            <Border.Effect>
              <DropShadowEffect BlurRadius="18" ShadowDepth="3" Opacity="0.22"/>
            </Border.Effect>
            <StackPanel IsItemsHost="True"/>
          </Border>
        </ControlTemplate>
      </Setter.Value>
    </Setter>
  </Style>

  <Style x:Key="PetItemStyle" TargetType="MenuItem">
    <Setter Property="Foreground" Value="$C_INK"/>
    <Setter Property="FontSize" Value="12.5"/>
    <Setter Property="Padding" Value="10,8"/>
    <Setter Property="Template">
      <Setter.Value>
        <ControlTemplate TargetType="MenuItem">
          <Border x:Name="Bd" CornerRadius="9" Background="Transparent" Padding="{TemplateBinding Padding}">
            <ContentPresenter ContentSource="Header" VerticalAlignment="Center"/>
          </Border>
          <ControlTemplate.Triggers>
            <Trigger Property="IsHighlighted" Value="True">
              <Setter TargetName="Bd" Property="Background" Value="$C_SOFT"/>
              <Setter Property="Foreground" Value="$C_ACCENT"/>
            </Trigger>
            <Trigger Property="IsEnabled" Value="False">
              <Setter Property="Foreground" Value="$C_MUTED"/>
            </Trigger>
          </ControlTemplate.Triggers>
        </ControlTemplate>
      </Setter.Value>
    </Setter>
  </Style>

  <Style x:Key="PetSepStyle" TargetType="Separator">
    <Setter Property="Height" Value="1"/>
    <Setter Property="Margin" Value="8,5"/>
    <Setter Property="Background" Value="$C_LINE"/>
    <Setter Property="Template">
      <Setter.Value>
        <ControlTemplate TargetType="Separator">
          <Border Height="1" Background="$C_LINE"/>
        </ControlTemplate>
      </Setter.Value>
    </Setter>
  </Style>
</ResourceDictionary>
"@

$menuDict = [System.Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader ([xml]$menuXaml)))
$script:MenuStyle = $menuDict["PetMenuStyle"]
$script:ItemStyle = $menuDict["PetItemStyle"]
$script:SepStyle = $menuDict["PetSepStyle"]

# ---------- 右键菜单（桌宠的全部控制入口） ----------
$menu = New-Object System.Windows.Controls.ContextMenu
$menu.Style = $script:MenuStyle

function New-MenuItem([string]$text, [scriptblock]$action) {
  $mi = New-Object System.Windows.Controls.MenuItem
  if ($script:ItemStyle) { $mi.Style = $script:ItemStyle }
  $mi.Header = $text
  $mi.Add_Click($action)
  return $mi
}

function New-Sep {
  $sep = New-Object System.Windows.Controls.Separator
  if ($script:SepStyle) { $sep.Style = $script:SepStyle }
  return $sep
}

$miInfo = New-Object System.Windows.Controls.MenuItem
if ($script:ItemStyle) { $miInfo.Style = $script:ItemStyle }
$miInfo.Header = '鲸鱼音乐 · 桌宠'
$miInfo.IsEnabled = $false
[void]$menu.Items.Add($miInfo)
[void]$menu.Items.Add((New-Sep))
[void]$menu.Items.Add((New-MenuItem '上一首' { Send-Command 'prev' }))
[void]$menu.Items.Add((New-MenuItem '播放 / 暂停' { Send-Command 'toggle' }))
[void]$menu.Items.Add((New-MenuItem '下一首' { Send-Command 'next' }))
[void]$menu.Items.Add((New-MenuItem '和鲸鱼聊天' { Send-Command 'aiChat' }))
[void]$menu.Items.Add((New-Sep))
[void]$menu.Items.Add((New-Sep))
[void]$menu.Items.Add((New-MenuItem '切换音源' { Send-Command 'cycleSource' }))
[void]$menu.Items.Add((New-MenuItem '切换音质' { Send-Command 'cycleQuality' }))
[void]$menu.Items.Add((New-Sep))
[void]$menu.Items.Add((New-MenuItem '贴到边缘' { [void](Snap-ToEdge); Save-Pos }))
[void]$menu.Items.Add((New-MenuItem '回到右下角' {
  $wa = Get-WorkArea
  Set-Position ([int]($wa.Right - 300)) ([int]($wa.Bottom - 170))
  Save-Pos
}))

$miBubble = New-MenuItem '隐藏泡泡' {
  $script:BubbleVisible = -not $script:BubbleVisible
  $bubble.Visibility = if ($script:BubbleVisible) { 'Visible' } else { 'Collapsed' }
  $miBubble.Header = if ($script:BubbleVisible) { '隐藏泡泡' } else { '显示泡泡' }
}
[void]$menu.Items.Add($miBubble)

$miTop = New-MenuItem '置顶：开' {
  $win.Topmost = -not $win.Topmost
  $miTop.IsCheckable = $true
  $miTop.IsChecked = $win.Topmost
  $miTop.Header = if ($win.Topmost) { '取消置顶' } else { '窗口置顶' }
}
$miTop.IsCheckable = $true
$miTop.IsChecked = $true
[void]$menu.Items.Add($miTop)

[void]$menu.Items.Add((New-Sep))
[void]$menu.Items.Add((New-MenuItem '退出桌宠' { Save-Pos; $win.Close() }))

$petBox.ContextMenu = $menu
$bubble.ContextMenu = $menu

# ---------- 拖动 / 单击 / 双击 ----------
function Attach-Drag([System.Windows.FrameworkElement]$el) {
  $el.Add_MouseLeftButtonDown({
    param($s, $e)

    # 双击：打开主窗口，不进入拖动
    if ($e.ClickCount -ge 2) {
      Send-Command 'show'
      return
    }

    $startL = $win.Left
    $startT = $win.Top
    $script:Dragging = $true
    try { $win.DragMove() } catch {}
    $script:Dragging = $false

    # DragMove 会吞掉 MouseUp，所以「点击 vs 拖动」只能靠位移判断
    $moved = ([Math]::Abs($win.Left - $startL) -gt 2) -or ([Math]::Abs($win.Top - $startT) -gt 2)

    if ($moved) {
      $hit = Snap-ToEdge
      Save-Pos
      if ($hit) {
        $bubbleTitle.Text = '已贴边'
        $script:FlashUntil = (Get-Date).AddSeconds(1.2)
      }
    } else {
      Send-Command 'toggle'
    }
  })
}

Attach-Drag $petBox
Attach-Drag $bubble

# ---------- 自检 ----------
if ($SelfTest) {
  # 真窗口验证：摆到指定位置 -> 调真实贴边函数 -> 读回窗口坐标
  $win.Show()
  Start-Sleep -Milliseconds 400
  $win.UpdateLayout()

  $wa = Get-WorkArea
  $w = $win.ActualWidth
  $h = $win.ActualHeight
  Write-Output ("WorkArea={0},{1}-{2},{3} | window={4}x{5} snap={6}" -f [int]$wa.Left, [int]$wa.Top, [int]$wa.Right, [int]$wa.Bottom, [int]$w, [int]$h, $script:SnapDist)

  $cases = @(
    @{ n = '左边缘'; x = $wa.Left + 12; y = 400; edge = 'left' },
    @{ n = '右边缘'; x = $wa.Right - $w - 12; y = 400; edge = 'right' },
    @{ n = '上边缘'; x = 600; y = $wa.Top + 12; edge = 'top' },
    @{ n = '下边缘'; x = 600; y = $wa.Bottom - $h - 12; edge = 'bottom' },
    @{ n = '屏幕中间'; x = 600; y = 400; edge = 'none' }
  )

  foreach ($c in $cases) {
    $win.Left = [double]$c.x
    $win.Top = [double]$c.y
    $l0 = $win.Left; $t0 = $win.Top
    $hit = Snap-ToEdge
    $l1 = $win.Left; $t1 = $win.Top

    $flush = $false
    if ($c.edge -eq 'left')   { $flush = [Math]::Abs($l1 - $wa.Left) -lt 1 }
    if ($c.edge -eq 'right')  { $flush = [Math]::Abs(($l1 + $w) - $wa.Right) -lt 1 }
    if ($c.edge -eq 'top')    { $flush = [Math]::Abs($t1 - $wa.Top) -lt 1 }
    if ($c.edge -eq 'bottom') { $flush = [Math]::Abs(($t1 + $h) - $wa.Bottom) -lt 1 }
    if ($c.edge -eq 'none')   { $flush = ($l1 -eq $l0) -and ($t1 -eq $t0) }

    Write-Output ("{0}: ({1},{2}) -> ({3},{4}) snapped={5} flush={6}" -f $c.n, [int]$l0, [int]$t0, [int]$l1, [int]$t1, $hit, $flush)
  }
  $win.Close()
  return
}

try {
  if (-not (Test-Path $posDir)) { New-Item -ItemType Directory -Path $posDir -Force | Out-Null }
  [System.IO.File]::WriteAllText($pidFile, "$PID")
} catch {}
Write-Heartbeat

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
    $waTick = Get-WorkArea
    $ty = $script:BaseTop + [Math]::Sin($script:Phase) * $amp
    # 贴到上下边时不要漂出屏幕
    $ty = [Math]::Max($waTick.Top, [Math]::Min($ty, $waTick.Bottom - $win.ActualHeight))
    $win.Top = $ty
    $petRotate.Angle = [Math]::Sin($script:Phase * 0.8) * $(if ($script:Playing) { 6.0 } else { 2.0 })
  }

  if ($script:Tick % 10 -eq 0) { Write-Heartbeat }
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
      if ($miInfo) {
        $miInfo.Header = if ($src -or $q) { '♪  ' + $src + ' · ' + $q } else { '鲸鱼音乐 · 桌宠' }
      }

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
  # 用 script 作用域保存，否则回调触发时局部变量已失效（会变成 null）
  $script:BubbleTimer = New-Object System.Windows.Threading.DispatcherTimer
  $script:BubbleTimer.Interval = [TimeSpan]::FromMilliseconds(200)
  $script:BubbleTimer.Add_Tick({
    $script:BubbleTimer.Stop()
    # 首次显示：如果本来就是贴边的，按真实宽度再贴一次，避免露半个屏幕外
    $waL = Get-WorkArea
    if (-not $script:HadSaved) {
      # 第一次出现：直接贴右下角（用真实宽度算，才贴得严丝合缝）
      Set-Position ($waL.Right - $win.ActualWidth) ($waL.Bottom - $win.ActualHeight)
      Save-Pos
    } else {
      $nearR = [Math]::Abs(($waL.Right - $win.ActualWidth) - $win.Left) -le $script:SnapDist
      $nearB = [Math]::Abs(($waL.Bottom - $win.ActualHeight) - $win.Top) -le $script:SnapDist
      if ($nearR -or $nearB) {
        [void](Snap-ToEdge)
        Save-Pos
      }
    }
    Update-BubbleSide
  })
  $script:BubbleTimer.Start()
})

$win.Add_Closed({
  $timer.Stop()
  try { Remove-Item $hbFile -Force -ErrorAction SilentlyContinue } catch {}
  try { Remove-Item $pidFile -Force -ErrorAction SilentlyContinue } catch {}
})

if ($MenuTest) {
  # 自动弹出右键菜单，方便截图检查样式
  $mt = New-Object System.Windows.Threading.DispatcherTimer
  $mt.Interval = [TimeSpan]::FromMilliseconds(900)
  $mt.Add_Tick({
    $mt.Stop()
    $menu.PlacementTarget = $petBox
    $menu.Placement = [System.Windows.Controls.Primitives.PlacementMode]::MousePoint
    $menu.IsOpen = $true
  })
  $mt.Start()
}
[void]$win.ShowDialog()
