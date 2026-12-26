$ws = New-Object -ComObject WScript.Shell
$root = $PSScriptRoot
$desktop = [Environment]::GetFolderPath('Desktop')
$lnk = $ws.CreateShortcut("$desktop\桌面待办.lnk")
$packaged = Join-Path $root 'release\桌面待办-win32-x64\桌面待办.exe'
if (Test-Path $packaged) {
  $lnk.TargetPath = $packaged
  $lnk.Arguments = ''
  $lnk.WorkingDirectory = Split-Path $packaged -Parent
  $lnk.IconLocation = "$packaged,0"
} else {
  $lnk.TargetPath = Join-Path $root 'node_modules\electron\dist\electron.exe'
  $lnk.Arguments = '.'
  $lnk.WorkingDirectory = $root
  $lnk.IconLocation = Join-Path $root 'assets\icon.ico'
}
$lnk.Description = '桌面待办标识'
$lnk.Save()
Write-Output 'shortcut created'
