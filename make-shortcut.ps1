$ws = New-Object -ComObject WScript.Shell
$root = $PSScriptRoot
$desktop = [Environment]::GetFolderPath('Desktop')
$lnk = $ws.CreateShortcut("$desktop\桌面待办.lnk")
$lnk.TargetPath = Join-Path $root 'node_modules\electron\dist\electron.exe'
$lnk.Arguments = '.'
$lnk.WorkingDirectory = $root
$lnk.Description = '桌面待办标识'
$lnk.IconLocation = Join-Path $root 'assets\icon.ico'
$lnk.Save()
Write-Output 'shortcut created'
