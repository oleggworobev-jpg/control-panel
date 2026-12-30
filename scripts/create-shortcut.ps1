# Создаёт ярлык «Панель управления» на рабочем столе с бургунди-иконкой.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$desktop = [Environment]::GetFolderPath('Desktop')
$lnkPath = Join-Path $desktop 'Панель управления.lnk'

$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($lnkPath)
$sc.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
$sc.Arguments = '"' + (Join-Path $root 'launcher.vbs') + '"'
$sc.WorkingDirectory = $root
$sc.IconLocation = (Join-Path $root 'control-panel.ico') + ',0'
$sc.Description = 'Панель управления проектами'
$sc.Save()
Write-Output "Ярлык создан: $lnkPath"
