# Processo auxiliar do OpenSkydive: le pedidos JSON (uma linha cada) e responde em JSON.
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$stdout = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf8)
$stdout.AutoFlush = $true
$stdout = [System.IO.TextWriter]::Synchronized($stdout) # as chamadas avisam de outra linha de execucao

Add-Type -AssemblyName System.Speech
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$winrt = $true
try {
  [void][Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media, ContentType = WindowsRuntime]
  [void][Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
      $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
} catch { $winrt = $false }

Add-Type -Namespace Sky -Name Keys -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, System.UIntPtr extra);'

$windowsReady = $false
function Use-Windows { if (-not $script:windowsReady) { Add-Type -Path (Join-Path $PSScriptRoot 'windows.cs'); $script:windowsReady = $true } }

function Use-Pc { if (-not ('Sky.Pc' -as [type])) { Add-Type -Path (Join-Path $PSScriptRoot 'pc.cs') } }

function Wait-WinRt($op, [Type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  $task.Wait()
  $task.Result
}

function Get-VoiceList {
  $list = @()
  if ($winrt) {
    foreach ($v in [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices) {
      $list += @{ id = "winrt:$($v.Id)"; name = $v.DisplayName; lang = $v.Language }
    }
  }
  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
  foreach ($v in $s.GetInstalledVoices()) {
    if ($v.Enabled) { $list += @{ id = "sapi:$($v.VoiceInfo.Name)"; name = $v.VoiceInfo.Name; lang = $v.VoiceInfo.Culture.Name } }
  }
  $s.Dispose()
  , $list
}

function ConvertTo-SpeechWav($text, $voiceId, $rate) {
  if ($voiceId.StartsWith('winrt:')) {
    $s = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
    $id = $voiceId.Substring(6)
    $s.Voice = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object { $_.Id -eq $id } | Select-Object -First 1
    try { $s.Options.SpeakingRate = $rate } catch {}
    $stream = Wait-WinRt ($s.SynthesizeTextToStreamAsync($text)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
    $net = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
    $ms = New-Object System.IO.MemoryStream
    $net.CopyTo($ms)
    $net.Dispose(); $s.Dispose()
    return [Convert]::ToBase64String($ms.ToArray())
  }
  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $s.SelectVoice($voiceId.Substring(5))
  $s.Rate = [int][Math]::Round(($rate - 1) * 10)
  $ms = New-Object System.IO.MemoryStream
  $s.SetOutputToWaveStream($ms)
  $s.Speak($text)
  $s.SetOutputToNull(); $s.Dispose()
  [Convert]::ToBase64String($ms.ToArray())
}

while ($null -ne ($line = $stdin.ReadLine())) {
  $id = $null
  try {
    $req = $line | ConvertFrom-Json
    $id = $req.id
    switch ($req.op) {
      'calls' { if (-not ('Sky.Calls' -as [type])) { Add-Type -Path (Join-Path $PSScriptRoot 'calls.cs') }; $data = [Sky.Calls]::Watch([bool]$req.on, [int]$req.self, $stdout) }
      'voices' { $data = Get-VoiceList }
      'tts' { $data = ConvertTo-SpeechWav $req.text $req.voice ([double]$req.rate) }
      'apps' { $data = @(Get-StartApps | ForEach-Object { @{ name = $_.Name; id = $_.AppID } }) }
      'browse' {
        $exe = @{ chrome = 'chrome.exe'; edge = 'msedge.exe'; firefox = 'firefox.exe'; brave = 'brave.exe' }[$req.browser]
        if (-not $exe -or $req.url -notmatch '^https?://[^\s"]+$') { throw 'pedido invalido' }
        try { Start-Process -FilePath $exe -ArgumentList $req.url } catch { throw "$($req.browser) is not installed" }
        $data = $true
      }
      'key' {
        for ($i = 0; $i -lt [int]$req.times; $i++) {
          [Sky.Keys]::keybd_event([byte]$req.vk, 0, 1, [UIntPtr]::Zero)
          [Sky.Keys]::keybd_event([byte]$req.vk, 0, 3, [UIntPtr]::Zero)
        }
        $data = $true
      }
      'windows' { Use-Windows; $data = @([Sky.Windows]::List()) }
      'window' { Use-Windows; $data = [Sky.Windows]::Act([long]$req.hwnd, [int]$req.pid, $req.action) }
      'open-minimized' { Use-Windows; $data = [Sky.Windows]::OpenMinimized("shell:AppsFolder\$($req.app)") }
      'open-admin' {
        # Pedido normal do Windows: quem aprova e a pessoa, na janela do Controlo de Conta de Utilizador.
        $item = (New-Object -ComObject Shell.Application).Namespace('shell:AppsFolder').ParseName($req.app)
        $target = if ($item) { "$($item.ExtendedProperty('System.Link.TargetParsingPath'))" } else { '' }
        $arguments = if ($item) { "$($item.ExtendedProperty('System.Link.Arguments'))" } else { '' }
        if ($target -notmatch '\.exe$' -or -not (Test-Path -LiteralPath $target)) { $data = 'unsupported' }
        elseif ($req.dry) { $data = $target }
        else {
          $start = New-Object System.Diagnostics.ProcessStartInfo $target, $arguments
          $start.UseShellExecute = $true; $start.Verb = 'runas'
          try { [void][System.Diagnostics.Process]::Start($start); $data = 'opened' }
          catch {
            $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }
            if ($e.NativeErrorCode -eq 1223) { $data = 'declined' } else { throw }
          }
        }
      }
      'volume' { Use-Pc; $data = [Sky.Pc]::Volume([int]$req.level, [int]$req.change, [int]$req.mute) }
      'app-volume' { Use-Pc; $data = [Sky.Pc]::AppVolume([string[]]@($req.names), [int]$req.level, [int]$req.change, [int]$req.mute) }
      'brightness' {
        # Portateis: pelo Windows. Monitores externos: pelo proprio monitor, se ele deixar.
        $screen = Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightness -ErrorAction SilentlyContinue | Where-Object { $_.Active } | Select-Object -First 1
        if ($screen) {
          $data = [int]$screen.CurrentBrightness
          if ([int]$req.level -ge 0) { $data = [int]$req.level } else { $data = [Math]::Max(0, [Math]::Min(100, $data + [int]$req.change)) }
          if ([int]$req.level -ge 0 -or [int]$req.change -ne 0) { Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightnessMethods | Where-Object { $_.Active } | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]0; Brightness = [byte]$data } | Out-Null }
        } else { Use-Pc; $data = [Sky.Pc]::Brightness([int]$req.level, [int]$req.change) }
      }
      'status' { if (-not ('Sky.Status' -as [type])) { Add-Type -Path (Join-Path $PSScriptRoot 'status.cs') -ReferencedAssemblies System, System.Core }; $data = [Sky.Status]::Measure([Math]::Max(300, [Math]::Min(3000, [int]$req.ms))) }
      'game' {
        if (-not ('Sky.Game' -as [type])) { Add-Type -Path (Join-Path $PSScriptRoot 'game.cs') }
        $data = if ($req.what -eq 'known') { ,@([Sky.Game]::Known()) } elseif ($req.what -eq 'mine') { [Sky.Game]::Mine([int]$req.root) } else { [Sky.Game]::Front() }
      }
      'lock' { Use-Pc; $data = [Sky.Pc]::Lock() }
      'power' {
        # Sem /f: os programas com trabalho por guardar podem travar o encerramento.
        if ($req.action -eq 'sleep') { Use-Pc; $data = [Sky.Pc]::Suspend() }
        elseif ($req.action -eq 'shutdown') { & "$env:SystemRoot\System32\shutdown.exe" /s /t 0; $data = $true }
        elseif ($req.action -eq 'restart') { & "$env:SystemRoot\System32\shutdown.exe" /r /t 0; $data = $true }
        else { throw 'pedido invalido' }
      }
      'kill' { Stop-Process -Id ([int]$req.pid) -Force; $data = $true }
      'gpus' {
        $data = @(Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\0*' -ErrorAction SilentlyContinue | Where-Object { $_.DriverDesc } | ForEach-Object {
          @{ name = "$($_.DriverDesc)"; memory = [double]$(if ($_.'HardwareInformation.qwMemorySize') { $_.'HardwareInformation.qwMemorySize' } else { 0 }) } })
      }
      default { throw "op desconhecida: $($req.op)" }
    }
    $stdout.WriteLine((@{ id = $id; ok = $true; data = $data } | ConvertTo-Json -Compress -Depth 5))
  } catch {
    $stdout.WriteLine((@{ id = $id; ok = $false; error = "$($_.Exception.Message)" } | ConvertTo-Json -Compress))
  }
}
