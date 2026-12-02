# Рисует иконку игры: icon.png (256x256) и icon.ico (PNG внутри ICO).
param([string]$OutDir = (Join-Path $PSScriptRoot '..'))
Add-Type -AssemblyName System.Drawing
$size = 256
$bmp = New-Object System.Drawing.Bitmap $size, $size
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$g.TextRenderingHint = 'AntiAliasGridFit'
$g.Clear([System.Drawing.Color]::Transparent)

# скруглённый квадрат с полосами газона
$r = 52
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$path.AddArc(8, 8, $r, $r, 180, 90); $path.AddArc($size - 8 - $r, 8, $r, $r, 270, 90)
$path.AddArc($size - 8 - $r, $size - 8 - $r, $r, $r, 0, 90); $path.AddArc(8, $size - 8 - $r, $r, $r, 90, 90)
$path.CloseFigure()
$g.SetClip($path)
$c1 = [System.Drawing.Color]::FromArgb(255, 92, 156, 67); $c2 = [System.Drawing.Color]::FromArgb(255, 102, 167, 76)
for ($i = 0; $i -lt 8; $i++) {
  $b = New-Object System.Drawing.SolidBrush ($(if ($i % 2) { $c1 } else { $c2 }))
  $g.FillRectangle($b, $i * 32, 0, 32, $size); $b.Dispose()
}
$pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(230, 255, 255, 255)), 6
$g.DrawLine($pen, 128, 0, 128, 256)
$g.DrawEllipse($pen, 78, 78, 100, 100)
$g.ResetClip()

# конь
$font = New-Object System.Drawing.Font 'Segoe UI Symbol', 150, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
$sf = New-Object System.Drawing.StringFormat
$sf.Alignment = 'Center'; $sf.LineAlignment = 'Center'
$shadow = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(110, 0, 0, 0))
$g.DrawString([string][char]0x265E, $font, $shadow, (New-Object System.Drawing.RectangleF 6, 10, 240, 240), $sf)
$white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
$g.DrawString([string][char]0x265E, $font, $white, (New-Object System.Drawing.RectangleF 0, 2, 240, 240), $sf)

# мяч
$bx = 168; $by = 168; $bd = 68
$g.FillEllipse($white, $bx, $by, $bd, $bd)
$dark = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 25, 25, 25))
$g.DrawEllipse((New-Object System.Drawing.Pen $dark, 4), $bx, $by, $bd, $bd)
$cx = $bx + $bd / 2; $cy = $by + $bd / 2
$pts = @()
for ($k = 0; $k -lt 5; $k++) { $a = -[Math]::PI / 2 + $k * 2 * [Math]::PI / 5; $pts += New-Object System.Drawing.PointF ($cx + [Math]::Cos($a) * 13), ($cy + [Math]::Sin($a) * 13) }
$g.FillPolygon($dark, [System.Drawing.PointF[]]$pts)
for ($k = 0; $k -lt 5; $k++) { $a = -[Math]::PI / 2 + $k * 2 * [Math]::PI / 5; $g.FillEllipse($dark, $cx + [Math]::Cos($a) * 30 - 7, $cy + [Math]::Sin($a) * 30 - 7, 14, 14) }
$g.Dispose()

$png = Join-Path $OutDir 'icon.png'
$bmp.Save($png, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()

# ICO с PNG внутри (поддерживается Windows Vista+)
$data = [System.IO.File]::ReadAllBytes($png)
$ms = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter $ms
$w.Write([UInt16]0); $w.Write([UInt16]1); $w.Write([UInt16]1)
$w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0)
$w.Write([UInt16]1); $w.Write([UInt16]32); $w.Write([UInt32]$data.Length); $w.Write([UInt32]22)
$w.Write($data)
[System.IO.File]::WriteAllBytes((Join-Path $OutDir 'icon.ico'), $ms.ToArray())
Write-Output "icon ok: $png"
