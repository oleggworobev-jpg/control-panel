# Регистрирует автозапуск панели управления: задача «ControlPanel» в планировщике Windows.
# Запускается при загрузке компьютера и при входе пользователя, без окна консоли и без браузера.
# Перезапуск: npm run autostart   Удалить: npm run autostart:remove
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$user = "$env:USERDOMAIN\$env:USERNAME"
$taskName = 'ControlPanel'

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$nodeExe = if ($nodeCmd) { $nodeCmd.Source } else { 'C:\Program Files\nodejs\node.exe' }
if (-not (Test-Path $nodeExe)) { throw "node.exe не найден: $nodeExe" }

$action = New-ScheduledTaskAction -Execute $nodeExe -Argument 'server\index.js' -WorkingDirectory $root

$tStartup = New-ScheduledTaskTrigger -AtStartup
$tLogon = New-ScheduledTaskTrigger -AtLogOn -User $user

$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew `
  -Hidden

# S4U: запуск от имени пользователя без хранения пароля и без входа в систему.
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($tStartup, $tLogon) -Settings $settings -Principal $principal -Description 'Панель управления проектами (control-panel): автозапуск при загрузке, http://localhost:4400' -Force | Out-Null
Write-Output "Задача '$taskName' зарегистрирована для $user (при загрузке и при входе)."

# Виджет на рабочем столе (при входе пользователя)
& (Join-Path $PSScriptRoot 'install-widget-autostart.ps1')
