# Rato e teclado do OpenSkydive: le pedidos JSON (uma linha cada) e responde em JSON. Processo a parte, para poder ser parado de imediato.
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$raw = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf8)
$raw.AutoFlush = $true
$stdout = [System.IO.TextWriter]::Synchronized($raw)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Drawing
Add-Type -Path (Join-Path $PSScriptRoot 'windows.cs'), (Join-Path $PSScriptRoot 'control.cs') -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase, System.Drawing, System.Core
function Get-Target($t) { New-Object Sky.Target -Property @{ hwnd = [long]$t.hwnd; pid = [int]$t.pid; x = [int]$t.x; y = [int]$t.y; w = [int]$t.w; h = [int]$t.h } }
while ($null -ne ($line = $stdin.ReadLine())) {
  $id = $null
  try {
    $r = $line | ConvertFrom-Json
    $id = $r.id; $data = $true
    [Sky.Control]::Dpi()
    switch ($r.op) {
      'begin' { [Sky.Control]::Begin($stdout, [bool]$r.mouse, [int]$r.key) }
      'end' { [Sky.Control]::End() }
      'front' { $data = [Sky.Control]::Front([int[]]@($r.own), [int]$r.only, [long]$r.hwnd, [bool]$r.activate) }
      'elements' { $data = @([Sky.Control]::Elements([long]$r.hwnd, [bool]$r.all)) }
      'wake' { $data = [Sky.Control]::Wake([long]$r.hwnd, [int]$r.way) }
      'peek' { $data = [Sky.Control]::Peek([long]$r.hwnd, [bool]$r.on) }
      'invoke' { $data = [Sky.Control]::Invoke([int]$r.i, [string]$r.name, [bool]$r.twice) }
      'field' { $data = [Sky.Control]::Field([int]$r.pid) }
      'forget' { [Sky.Control]::Forget() }
      'focus-field' { [Sky.Control]::FocusField() }
      'write' { $data = [Sky.Control]::Write([string]$r.text) }
      'edit' { $data = @([Sky.Control]::Edit([string]$r.what)) }
      'scroll-ui' { $data = [Sky.Control]::ScrollUi([long]$r.hwnd, $r.direction, $r.amount) }
      'hold' { $data = [Sky.Control]::Hold([int]$r.pid, [int]$r.ms) }
      'release' { [Sky.Control]::Release() }
      'last-tab' { $data = [Sky.Control]::LastTab([int]$r.pid) }
      'focus' { $data = [Sky.Control]::Focused() }
      'at' { $data = [Sky.Control]::At() }
      'click' { [Sky.Control]::Click([int]$r.x, [int]$r.y, [bool]$r.move, $r.button, [int]$r.count, [long]$r.hwnd, [int]$r.pid) }
      'move' { [Sky.Control]::Move([int]$r.dx, [int]$r.dy) }
      'scroll' { [Sky.Control]::Scroll([int]$r.notches, [bool]$r.sideways, (Get-Target $r.target)) }
      'type' { [Sky.Control]::Type([string]$r.text, [long]$r.hwnd, [int]$r.pid) }
      'press' { [Sky.Control]::Press([int[]]@($r.keys), [int]$r.times, [long]$r.hwnd, [int]$r.pid) }
      'shot' { $data = [Sky.Control]::Shot((Get-Target $r.target)) }
      default { throw "op desconhecida: $($r.op)" }
    }
    $stdout.WriteLine((@{ id = $id; ok = $true; data = $data } | ConvertTo-Json -Compress -Depth 5))
  } catch {
    $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }
    $stdout.WriteLine((@{ id = $id; ok = $false; error = "$($e.Message)" } | ConvertTo-Json -Compress))
  }
}
