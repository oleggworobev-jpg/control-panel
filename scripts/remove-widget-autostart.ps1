# Удаляет задачу автозапуска виджета «ControlPanelWidget».
$ErrorActionPreference = 'Stop'
$taskName = 'ControlPanelWidget'
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  Write-Output "Задача '$taskName' удалена."
} else {
  Write-Output "Задача '$taskName' не найдена."
}
