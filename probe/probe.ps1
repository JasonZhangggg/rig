Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class J {
  [DllImport("netapi32.dll", CharSet = CharSet.Unicode)] public static extern int NetGetJoinInformation(string s, out IntPtr name, out int status);
  [DllImport("netapi32.dll", CharSet = CharSet.Unicode)] public static extern int NetGetAadJoinInformation(string t, out IntPtr info);
  [DllImport("netapi32.dll", CharSet = CharSet.Unicode)] public static extern int DsRoleGetPrimaryDomainInformation(string s, int level, out IntPtr info);
}
'@
function Ask($t) {
  $n = [IntPtr]::Zero; $st = -1; $r = [J]::NetGetJoinInformation($null, [ref]$n, [ref]$st)
  $i = [IntPtr]::Zero; $a = [J]::NetGetAadJoinInformation($null, [ref]$i)
  $d = [IntPtr]::Zero; $x = [J]::DsRoleGetPrimaryDomainInformation($null, 1, [ref]$d); $role = if ($x -eq 0) { [Runtime.InteropServices.Marshal]::ReadInt32($d) } else { 'none' }
  $c = try { (Get-CimInstance Win32_ComputerSystem).PartOfDomain } catch { $_.Exception.Message }
  "$t | NetGetJoin: $r status $st | Aad: 0x$('{0:x8}' -f $a) info $i | DsRole: $x role $role | CIM PartOfDomain: $c"
}
Ask 'as it came'
Stop-Service LanmanWorkstation -Force; Set-Service LanmanWorkstation -StartupType Disabled; (Get-Service LanmanWorkstation).Status
Ask 'Workstation service off'
"as a standard account:"
$pw = ConvertTo-SecureString ('Aa1!' + [guid]::NewGuid()) -AsPlainText -Force; New-LocalUser probe -Password $pw | Out-Null
$acl = Get-ChildItem HKLM:\SOFTWARE\Microsoft\Enrollments | ForEach-Object { $k = $_; $ok = (Get-Acl $k.PSPath).Access | Where-Object { $_.IdentityReference -match 'Users|Everyone|ALL APP' } ; if (-not $ok) { "not readable by Users: $($k.PSChildName)" } }
if ($acl) { $acl } else { 'every Enrollments entry is readable by Users' }
exit 0
