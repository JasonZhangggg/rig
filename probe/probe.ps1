$E = 'HKLM:\SOFTWARE\Microsoft\Enrollments'
function Title($t) { "`n===== $t" }
Title 'Windows'
Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, BuildNumber | Format-List
Title 'Enrollments as Windows came'
Get-ChildItem $E -ErrorAction SilentlyContinue | ForEach-Object { $k = $_; "[$($k.PSChildName)] sub: $($k.GetSubKeyNames() -join ', ')"; foreach ($v in $k.GetValueNames()) { "   $v = $($k.GetValue($v))" } }
Title 'dsregcmd'
dsregcmd.exe /status | Select-String 'Joined|MdmUrl|TenantName'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class Mdm {
  [DllImport("mdmregistration.dll", CharSet = CharSet.Unicode)] public static extern int IsDeviceRegisteredWithManagement(out bool on, int cch, StringBuilder upn);
  [DllImport("mdmregistration.dll", CharSet = CharSet.Unicode)] public static extern int IsManagementRegistrationAllowed(out bool on);
}
'@
function Ask($t) {
  $on = $false; $sb = New-Object Text.StringBuilder 256
  $hr = [Mdm]::IsDeviceRegisteredWithManagement([ref]$on, 256, $sb)
  $g = (powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\guard.ps1" 2>&1 | Out-String)
  "{0,-58} Windows API: {1} (0x{2:x8}) upn='{3}'   Rig guard: {4}" -f $t, $on, $hr, $sb, $(if ($g -match 'GUARD PASSED') { 'passes' } else { 'REFUSES' })
}
Title 'Windows API against Rig guard'
Ask 'as it came'
$id = '{0A1B2C3D-1111-4222-8333-444455556666}'
function Fake($t, $vals) {
  New-Item "$E\$id" -Force | Out-Null
  foreach ($k in $vals.Keys) { $v = $vals[$k]; New-ItemProperty "$E\$id" -Name $k -Value $v -PropertyType $(if ($v -is [int]) { 'DWord' } else { 'String' }) -Force | Out-Null }
  Ask $t
  Remove-Item "$E\$id" -Recurse -Force
}
foreach ($p in 'MS DM Server', 'MMPC', 'WMI_Bridge_Server', 'Local_Management', 'AnyVendor') {
  Fake "state 1, provider $p, no type" @{ EnrollmentState = 1; ProviderID = $p }
}
foreach ($ty in 0..30) { Fake "state 1, MS DM Server, type $ty" @{ EnrollmentState = 1; ProviderID = 'MS DM Server'; EnrollmentType = $ty; UPN = 'a@b.c' } }
foreach ($st in 0, 2, 3, 4) { Fake "state $st, MS DM Server, type 6" @{ EnrollmentState = $st; ProviderID = 'MS DM Server'; EnrollmentType = 6; UPN = 'a@b.c' } }
Fake 'state 1, type 6, no provider' @{ EnrollmentState = 1; EnrollmentType = 6; UPN = 'a@b.c' }
Title 'What the refusal prints in Windows PowerShell'
New-Item "$E\$id" -Force | Out-Null; New-ItemProperty "$E\$id" -Name EnrollmentState -Value 1 -PropertyType DWord | Out-Null; New-ItemProperty "$E\$id" -Name ProviderID -Value 'x' | Out-Null
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\guard.ps1" 2>&1 | Out-String
Remove-Item "$E\$id" -Recurse -Force
Title 'Game Bar'
Get-AppxPackage -AllUsers *Gaming* | Select-Object Name, Version | Format-Table
'ms-gamingoverlay in HKCR: ' + (Test-Path 'Registry::HKEY_CLASSES_ROOT\ms-gamingoverlay')
Get-ItemProperty 'HKCU:\System\GameConfigStore' -ErrorAction SilentlyContinue
Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\GameDVR' -ErrorAction SilentlyContinue
exit 0
