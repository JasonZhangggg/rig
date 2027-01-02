# Installs a finished Rig Setup over the last released Rig while that one is open, with one thing after another that
# doesn't answer, as on a PC where setup once stood still for minutes with a window that couldn't be closed. Each has to
# end by itself or by closing the window. Takes about three minutes. Leaves nothing installed.
param([Parameter(Mandatory)][string]$Older, [Parameter(Mandatory)][string]$Setup)
$ErrorActionPreference = "Stop"
Add-Type -Namespace Win -Name Nt -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr process);'
$dir = Join-Path $env:LOCALAPPDATA "Rig"
$ours = Join-Path $env:LOCALAPPDATA "app.rig.desktop\logs\Setup.log"
$helpers = "$env:ProgramData\Rig\Recorder\setup.log"
$Setup = (Resolve-Path $Setup).Path; $Older = (Resolve-Path $Older).Path

function Fail($why) { Logs; throw $why }
function Logs { foreach ($l in $ours, $helpers) { "--- $(Split-Path $l -Leaf)"; Get-Content $l -Tail 40 -ErrorAction SilentlyContinue | ForEach-Object { $_.Replace($env:USERPROFILE, "~") } } }
function Freeze($process) { if ([Win.Nt]::NtSuspendProcess($process.Handle) -ne 0) { throw "Couldn't freeze $($process.Name)" }; "Froze $($process.Name) $($process.Id)" }
function Tail($path) { (Get-Content $path -ErrorAction SilentlyContinue | Out-String) }
function Fresh { Remove-Item $ours -ErrorAction SilentlyContinue }

# Runs Rig Setup as CI does (it presses its own button), and answers its exit code and how long it took.
function Run([int]$most, [scriptblock]$while) {
  Fresh
  $clock = [Diagnostics.Stopwatch]::StartNew()
  $p = Start-Process $Setup -PassThru
  $null = $p.Handle
  while (-not $p.HasExited) {
    if ($while) { & $while $p }
    if ($clock.Elapsed.TotalSeconds -gt $most) { Get-Process | Where-Object Name -match "^(rig|pawnio|consent)" | Format-Table Id, Name | Out-String; Fail "Setup was still going after $most s" }
    Start-Sleep -Milliseconds 100
  }
  @{ Code = $p.ExitCode; Seconds = [math]::Round($clock.Elapsed.TotalSeconds) }
}
# Freezes the helper setup starts for the part with admin rights, once.
$script:frozen = $null
$freezeHelper = { if (-not $script:frozen) { $h = Get-CimInstance Win32_Process -Filter "Name='RigHelper.exe'" | Where-Object CommandLine -match "--install-recorder" | Select-Object -First 1; if ($h) { $script:frozen = Get-Process -Id $h.ProcessId; Freeze $script:frozen | Out-Host } } }
function Thaw { if ($script:frozen) { Stop-Process -Id $script:frozen.Id -Force; $script:frozen = $null } }

$p = Start-Process $Older -ArgumentList "/S" -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "The last release didn't install: $($p.ExitCode)" }
$was = (Get-FileHash "$dir\RigHelper.exe").Hash
$env:RIG_SETUP_AUTO = "1"

"== The older recorder doesn't stop"
Start-Process "$dir\Rig.exe" -WorkingDirectory $dir
Start-Sleep 20
Freeze (Get-Process RigRecorder)
$r = Run 120
if ($r.Code -ne 0) { Fail "Setup ended with $($r.Code)" }
if ((Get-FileHash "$dir\RigHelper.exe").Hash -eq $was) { Fail "The older Rig is still there" }
if ((Get-Service RigRecorder).Status -ne "Running") { Fail "The recorder isn't running" }
if ((Get-FileHash "$env:ProgramFiles\Rig\Recorder\RigRecorder.exe").Hash -ne (Get-FileHash "$dir\RigHelper.exe").Hash) { Fail "The recorder is still the older one" }
if ((Tail $helpers) -notmatch "didn't stop, so it's ended") { Fail "The helper's log doesn't say that it ended the recorder" }
"Finished in $($r.Seconds) s, and the new recorder runs"

"== The helper never finishes"
$env:RIG_SETUP_LIMIT = "20"
$r = Run 90 $freezeHelper
Thaw
if ($r.Code -ne 0) { Fail "Rig was in place, but setup ended with $($r.Code)" }
if ((Tail $ours) -notmatch "gave up after \d+ s at Recorder") { Fail "Setup's log doesn't say where it gave up" }
"Gave up by itself after $($r.Seconds) s, with Rig in place"

"== The helper never finishes, and the window is closed"
Remove-Item Env:RIG_SETUP_LIMIT
$script:closed = $null
$r = Run 90 { param($p) & $freezeHelper; if ($script:frozen -and -not $script:closed) { Start-Sleep 2; $p.Refresh(); if ($p.CloseMainWindow()) { $script:closed = Get-Date } } }
Thaw
if (-not $script:closed) { Fail "The window was never there to close" }
$took = ((Get-Date) - $script:closed).TotalSeconds
if ($took -gt 12) { Fail "The window took $took s to close" }
if ((Tail $ours) -notmatch "closed by the person") { Fail "Setup ended, but not because its window was closed" }
"Closed"

"== The Rig that's open doesn't close"
$env:RIG_SETUP_LIMIT = "12"
$app = Start-Process "$dir\Rig.exe" -WorkingDirectory $dir -PassThru
Start-Sleep 10
Freeze $app
$r = Run 60
if ($r.Code -ne 1) { Fail "Setup ended with $($r.Code)" }
if ((Tail $ours) -notmatch "gave up after \d+ s at Closing") { Fail "Setup's log doesn't say that it waited for Rig to close" }
if (Get-Process | Where-Object Name -like "Rig_*setup") { Fail "The installer was left running" }
"Gave up by itself after $($r.Seconds) s"
Stop-Process -Id $app.Id -Force -ErrorAction SilentlyContinue
Get-Process Rig, RigHelper -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

"== And then it works"
Remove-Item Env:RIG_SETUP_LIMIT
$r = Run 90
if ($r.Code -ne 0) { Fail "Setup ended with $($r.Code)" }
if ((Get-Service RigRecorder).Status -ne "Running") { Fail "The recorder isn't running" }
"Finished in $($r.Seconds) s"
Logs
Remove-Item Env:RIG_SETUP_AUTO
$p = Start-Process "$dir\uninstall.exe" -ArgumentList "/S", "_?=$dir" -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "Uninstall failed: $($p.ExitCode)" }
