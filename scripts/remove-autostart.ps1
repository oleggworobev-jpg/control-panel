# Удаляет задачу автозапуска «ControlPanel» из планировщика Windows.
$ErrorActionPreference = 'Stop'
$taskName = 'ControlPanel'
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  Write-Output "Задача '$taskName' удалена."
} else {
  Write-Output "Задача '$taskName' не найдена."
}
& (Join-Path $PSScriptRoot 'remove-widget-autostart.ps1')
