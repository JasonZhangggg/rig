param($arm)
$probe = "$PWD/bin/probe.exe"
$root = npm root -g
$real = (Get-ChildItem "$root/@anthropic-ai/claude-code" -Recurse -Filter claude.exe | Sort-Object Length -Descending | Select-Object -First 1).FullName
"claude.exe: $real $((Get-Item $real).Length)"; Get-Command claude -All | Format-Table Source
$bin = "$env:USERPROFILE\.local\bin"; New-Item -ItemType Directory -Force $bin | Out-Null
$exe = "$bin\claude.exe"; Copy-Item $real $exe
function Reads { $d = Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk -Filter "Name='_Total'"; [pscustomobject]@{ bytes = [double]$d.DiskReadBytesPersec; ops = [double]$d.DiskReadsPersec } }
function Cost($name, $block) { $a = Reads; & $block; $b = Reads; "$name read {0:n1} MB in {1} reads" -f (($b.bytes - $a.bytes) / 1MB), ($b.ops - $a.ops) }
Get-CimInstance Win32_Processor | Select-Object Name, NumberOfLogicalProcessors | Format-List
if ($arm -eq "stuckcheck") {
  # The check hangs, as on the PC in the report; Claude Code itself is fine.
  $d = "$env:RUNNER_TEMP\stuck"; New-Item -ItemType Directory -Force $d | Out-Null
  Set-Content "$d\claude.cmd" "@if `"%1`"==`"-p`" goto run`r`n@if `"%1`"==`"--version`" ping -n 300 127.0.0.1 >nul`r`n:run`r`n@`"$exe`" %*"
  $env:PATH = "$d;$env:PATH"; & $probe info 1; & $probe run 1; exit 0
}
if ($arm -eq "signedout") { $env:PATH = "$bin;$env:PATH"; & $probe raw; exit 0 }
if ($arm -eq "hang") {
  $d = "$env:RUNNER_TEMP\stuck"; New-Item -ItemType Directory -Force $d | Out-Null
  Set-Content "$d\claude.cmd" "@ping -n 300 127.0.0.1 >nul"
  $env:PATH = "$d;$env:PATH"; & $probe run 1; "left running: $(@(Get-Process ping -ErrorAction SilentlyContinue).Count)"; exit 0
}
if ($arm -eq "scan") {
  (Get-MpPreference).ExclusionPath | ForEach-Object { Remove-MpPreference -ExclusionPath $_ }
  Set-MpPreference -DisableRealtimeMonitoring $false -DisableIOAVProtection $false -DisableBehaviorMonitoring $false
  Start-Sleep 15
  foreach ($i in 1..2) { $c = "$bin\s$i\claude.exe"; New-Item -ItemType Directory -Force (Split-Path $c) | Out-Null; Copy-Item $real $c; $old = $env:PATH; $env:PATH = "$bin\s$i;$old"; if ($i -eq 1) { & $probe info 1 } else { & $probe run 1 }; $env:PATH = $old }
  exit 0
}
if ($arm -like "busy*") {
  (Get-MpPreference).ExclusionPath | ForEach-Object { Remove-MpPreference -ExclusionPath $_ }
  Set-MpPreference -DisableRealtimeMonitoring $false -DisableIOAVProtection $false -DisableBehaviorMonitoring $false
  Start-Sleep 15
  Get-MpComputerStatus | Select-Object RealTimeProtectionEnabled, OnAccessProtectionEnabled | Format-List
  $n = if ($arm -eq "busydisk") { 4 } else { [int]$arm.Substring(4) }
  $jobs = 1..$n | ForEach-Object { Start-Process pwsh -ArgumentList "-NoProfile", "-Command", "while (`$true) {}" -PassThru }
  if ($arm -eq "busydisk") { $jobs += Start-Process pwsh -ArgumentList "-NoProfile", "-Command", "while (`$true) { Get-ChildItem C:\Windows\System32 -File | ForEach-Object { [IO.File]::ReadAllBytes(`$_.FullName) | Out-Null } }" -PassThru }
  Start-Sleep 5
  foreach ($i in 1..4) {
    $c = "$bin\u$i\claude.exe"; New-Item -ItemType Directory -Force (Split-Path $c) | Out-Null; Copy-Item $real $c; $old = $env:PATH; $env:PATH = "$bin\u$i;$old"
    "=== just updated $i"
    if ($i % 2) { & $probe info 2 } else { & $probe split $c 2 --version }
    $env:PATH = $old
  }
  $jobs | Stop-Process -Force; exit 0
}
switch ($arm) {
  "baseline" {
    & $probe split $exe 50 --version | Measure-Object | Out-Null
    & $probe split $exe 30 --version
    & $probe split $exe 5 auth status --json
    & $probe info 3
    & $probe conc 8
    & $probe run 2
    "--- processor full"; $jobs = 1..8 | ForEach-Object { Start-Job { while ($true) { } } }
    & $probe info 5; & $probe run 1; $jobs | Stop-Job
  }
  "cold" {
    foreach ($i in 1..4) { & $probe purge; Cost "--version cold $i" { & $probe split $exe 1 --version } }
    & $probe split $exe 2 --version
    foreach ($i in 1..2) { & $probe purge; Cost "auth cold $i" { & $probe split $exe 1 auth status --json } }
    foreach ($i in 1..2) { & $probe purge; Cost "run cold $i" { & $probe run 1 } }
  }
  "defender" {
    Get-MpComputerStatus | Select-Object AMRunningMode, RealTimeProtectionEnabled, OnAccessProtectionEnabled, IoavProtectionEnabled, AntivirusSignatureVersion | Format-List
    Get-MpPreference | Select-Object DisableRealtimeMonitoring, ExclusionPath, ExclusionProcess | Format-List
    "before"; & $probe split $exe 2 --version
    Get-Service WinDefend | Format-List Status, StartType
    (Get-MpPreference).ExclusionPath | ForEach-Object { Remove-MpPreference -ExclusionPath $_ }
    Set-MpPreference -DisableRealtimeMonitoring $false -DisableIOAVProtection $false -DisableBehaviorMonitoring $false
    Start-Sleep 20
    Get-MpComputerStatus | Select-Object AMRunningMode, RealTimeProtectionEnabled, OnAccessProtectionEnabled, AntivirusSignatureLastUpdated | Format-List
    foreach ($i in 1..3) { $c = "$bin\c$i\claude.exe"; New-Item -ItemType Directory -Force (Split-Path $c) | Out-Null; $t = Measure-Command { Copy-Item $real $c }; "copy $i took $($t.TotalMilliseconds) ms"; & $probe split $c 3 --version; & $probe split $c 1 auth status --json }
    "--- new definitions"; Update-MpSignature -ErrorAction Continue; & $probe split "$bin\c1\claude.exe" 3 --version
    "--- cold and scanned"; & $probe purge; & $probe split "$bin\c2\claude.exe" 2 --version
    $env:PATH = "$bin\c3;$env:PATH"; & $probe run 2
  }
  "alias" {
    Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WindowsApps" -Recurse -ErrorAction SilentlyContinue | Format-Table Name, Length, Attributes
    [Environment]::GetEnvironmentVariable("Path", "User")
    $apps = "$env:RUNNER_TEMP\Microsoft\WindowsApps"; New-Item -ItemType Directory -Force $apps | Out-Null
    & $probe alias "$apps\claude.exe" "C:\Program Files\WindowsApps\Claude_1.0.0.0_x64__pzs8sxrjxfjjc\app\Claude.exe"
    fsutil reparsepoint query "$apps\claude.exe" | Select-Object -First 8
    & $probe stat "$apps\claude.exe"
    $env:PATH = "$apps;$bin;$env:PATH"; & $probe info 1
  }
  "pipe" {
    # A command that ends at once but leaves something running with its output still open.
    $d = "$env:RUNNER_TEMP\left"; New-Item -ItemType Directory -Force $d | Out-Null
    Set-Content "$d\claude.cmd" "@echo 2.1.358 (Claude Code)`r`n@start /b ping -n 60 127.0.0.1 >nul 2>&1`r`n@start /b powershell -NoProfile -Command Start-Sleep 60"
    $env:PATH = "$d;$env:SystemRoot\System32;$env:SystemRoot\System32\WindowsPowerShell\v1.0"; & $probe info 1
  }
}
exit 0
