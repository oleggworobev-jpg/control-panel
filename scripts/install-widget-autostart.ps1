# Регистрирует автозапуск виджета панели управления (задача «ControlPanelWidget»).
# Виджет запускается при входе пользователя в Windows (интерактивная сессия).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$user = "$env:USERDOMAIN\$env:USERNAME"
$taskName = 'ControlPanelWidget'

$electron = Join-Path $root 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path $electron)) { throw "Electron не установлен: $electron (выполните npm install и node node_modules\electron\install.js)" }

$action = New-ScheduledTaskAction -Execute $electron -Argument 'widget\main.cjs' -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -MultipleInstances IgnoreNew `
  -Hidden
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Виджет панели управления проектами на рабочем столе' -Force | Out-Null
Write-Output "Задача '$taskName' зарегистрирована (запуск при входе пользователя)."
