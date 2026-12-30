' Панель управления проектами — запуск одним кликом, без окна консоли.
' Если панель уже работает, просто открывает её в браузере.
Option Explicit

Dim shell, fso, base, url, http, running
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

base = fso.GetParentFolderName(WScript.ScriptFullName)
url = "http://localhost:4400"
running = False

On Error Resume Next
Set http = CreateObject("MSXML2.XMLHTTP")
http.Open "GET", url & "/api/me", False
http.Send
If Err.Number = 0 Then
  If http.Status = 200 Then running = True
End If
Err.Clear
On Error GoTo 0

If Not running Then
  shell.CurrentDirectory = base
  ' 0 — скрытое окно, False — не ждать завершения
  shell.Run "node server\index.js", 0, False
  WScript.Sleep 2500
End If

shell.Run url, 1, False
