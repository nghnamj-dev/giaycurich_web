@echo off
setlocal
title GCR
set "GCR_BAT=%~f0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:GCR_BAT,[Text.Encoding]::UTF8); $m='#==='+'CAI DAT==='; & ([scriptblock]::Create($t.Substring($t.IndexOf($m))))"
if not defined GCR_KHONG_DUNG pause
exit /b
#===CAI DAT===
# Cài cho riêng tài khoản Windows đang dùng, không cần quyền quản trị.
# Tạo link riêng "gcrcopy:" để nút "Copy ảnh rời" trên web gọi được chương trình copy ảnh.
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
$dir = Join-Path $env:LOCALAPPDATA 'GCRCopy'
$key = 'HKCU:\Software\Classes\gcrcopy'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$main = @'
# Nhận link gcrcopy:MA/anh.jpg,MA/anh.jpg từ trang web, tải ảnh về và đưa vào bộ nhớ copy dưới dạng FILE,
# giống như bấm Ctrl+C trên nhiều file trong thư mục.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, System.Net.Http
$base = 'https://kfchwybikwebtmpjpadl.supabase.co/storage/v1/object/public/products/'
$root = Join-Path $env:LOCALAPPDATA 'GCRCopy\anh'

function ConvertTo-Jpeg([byte[]]$bytes) {
  Add-Type -AssemblyName PresentationCore, WindowsBase
  $in = New-Object IO.MemoryStream (, $bytes)
  $out = New-Object IO.MemoryStream
  $frame = [Windows.Media.Imaging.BitmapFrame]::Create($in, 'None', 'OnLoad')
  $enc = New-Object Windows.Media.Imaging.JpegBitmapEncoder
  $enc.QualityLevel = 92
  $enc.Frames.Add($frame)
  $enc.Save($out)
  return , $out.ToArray()
}

try {
  # Trang web nào cũng gọi được link này, nên chỉ nhận đúng dạng tên ảnh và chỉ tải từ kho ảnh của shop.
  $list = ([string]$args[0] -replace '^gcrcopy:/*', '').TrimEnd('/').Split(',')
  if ($list.Count -lt 1 -or $list.Count -gt 60) { throw 'Số ảnh không hợp lệ.' }
  foreach ($p in $list) {
    if ($p -notmatch '\A[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*\.(jpg|jpeg|png|webp)\z') { throw 'Link ảnh không hợp lệ.' }
  }

  # Dọn ảnh tạm của những lần copy trước (quá 1 ngày)
  if (Test-Path -LiteralPath $root) {
    Get-ChildItem -LiteralPath $root -Directory | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-1) } |
      Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
  }
  $dir = Join-Path $root (Get-Date -Format 'yyyyMMdd-HHmmss-fff')
  New-Item -ItemType Directory -Force -Path $dir | Out-Null

  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  [Net.ServicePointManager]::DefaultConnectionLimit = 8
  $http = New-Object Net.Http.HttpClient
  $http.Timeout = [TimeSpan]::FromSeconds(40)
  $tasks = @(foreach ($p in $list) { $http.GetByteArrayAsync($base + $p) })

  $files = New-Object Collections.Specialized.StringCollection
  for ($i = 0; $i -lt $list.Count; $i++) {
    $bytes = $tasks[$i].GetAwaiter().GetResult()
    $code, $name = $list[$i].Split('/')
    $ext = [IO.Path]::GetExtension($name).ToLower()
    if ($ext -eq '.webp') {
      # nhiều ứng dụng chat không nhận WebP; máy thiếu bộ đọc WebP thì giữ nguyên file
      try { $bytes = ConvertTo-Jpeg $bytes; $ext = '.jpg' } catch {}
    }
    $path = Join-Path $dir ('{0:00}-{1}{2}' -f ($i + 1), $code, $ext)
    [IO.File]::WriteAllBytes($path, $bytes)
    [void]$files.Add($path)
  }

  $data = New-Object Windows.Forms.DataObject
  $data.SetFileDropList($files)
  [Windows.Forms.Clipboard]::SetDataObject($data, $true, 20, 100)

  $tip = New-Object Windows.Forms.NotifyIcon
  $tip.Icon = [Drawing.SystemIcons]::Information
  $tip.Visible = $true
  $tip.ShowBalloonTip(4000, 'Giày Cũ Rích', "Đã copy $($files.Count) ảnh. Sang Zalo hoặc ứng dụng khác bấm Ctrl+V.", 'Info')
  Start-Sleep -Seconds 5
  $tip.Dispose()
} catch {
  [void][Windows.Forms.MessageBox]::Show("Chưa copy được ảnh: $($_.Exception.Message)", 'Giày Cũ Rích')
  exit 1
}
'@
$file = Join-Path $dir 'copy.ps1'
[IO.File]::WriteAllText($file, $main, (New-Object Text.UTF8Encoding $true))
New-Item -Force -Path "$key\shell\open\command" | Out-Null
Set-Item -Path $key -Value 'URL:GCR copy anh'
New-ItemProperty -Force -Path $key -Name 'URL Protocol' -Value '' | Out-Null
# Gọi thẳng powershell.exe thì Windows hiện một bảng đen mỗi lần copy, nên đi qua wscript.exe
# (không có cửa sổ) để mở nó ẩn ngay từ đầu.
$start = @'
var link = WScript.Arguments.length ? WScript.Arguments(0) : '';
// Chi chuyen tiep link toan ky tu an toan; link la thanh link rong de copy.ps1 bao loi.
if (!/^gcrcopy:[A-Za-z0-9._\/,-]+$/.test(link)) link = 'gcrcopy:';
var shell = new ActiveXObject('WScript.Shell');
var dir = WScript.ScriptFullName.replace(/[^\\]+$/, '');
var ps = shell.ExpandEnvironmentStrings('%SystemRoot%') + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
shell.Run('"' + ps + '" -NoProfile -Sta -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + dir + 'copy.ps1" "' + link + '"', 0, false);
'@
$startFile = Join-Path $dir 'chay-an.js'
[IO.File]::WriteAllText($startFile, $start, [Text.Encoding]::ASCII)
$ws = Join-Path $env:SystemRoot 'System32\wscript.exe'
Set-Item -Path "$key\shell\open\command" -Value ('"{0}" //E:JScript //Nologo "{1}" "%1"' -f $ws, $startFile)
Write-Host ''
Write-Host 'Đã cài xong. Quay lại trang web, bấm "Copy ảnh rời", rồi sang Zalo bấm Ctrl+V.'
