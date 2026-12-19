# Rig manual-source probe, round 2 (read-only, plain requests, no redirects followed, writes only to
# %USERPROFILE%\rig-lookups\probe2). Checks: (A) more MSI file names for older boards, (B) Gigabyte manuals asked of
# download1.gigabyte.com directly, including "-series" names, (C) ASUS's public manual list for a model.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File probe-manuals-2.ps1
$ErrorActionPreference = 'Stop'
$D = Join-Path $env:USERPROFILE 'rig-lookups\probe2'
New-Item -ItemType Directory -Force -Path $D | Out-Null
$asked = 0; $refused = @{}

function Ask([string]$url) {
  $h = ([Uri]$url).Host
  if ($refused.ContainsKey($h)) { return @{ status = 'skip'; type = '' } }
  foreach ($method in 'HEAD', 'GET') {
    $script:asked++
    try {
      $r = [Net.HttpWebRequest]::Create($url)
      $r.Method = $method; $r.AllowAutoRedirect = $false; $r.Timeout = 10000; $r.ReadWriteTimeout = 10000
      if ($method -eq 'GET') { $r.AddRange(0, 0) }
      $resp = $r.GetResponse(); $s = [int]$resp.StatusCode; $t = "$($resp.ContentType)"; $l = "$($resp.Headers['Location'])"; $resp.Close()
      return @{ status = $s; type = $t; loc = $l }
    } catch [Net.WebException] {
      $resp = $_.Exception.Response
      if (-not $resp) { return @{ status = 'error'; type = "$($_.Exception.Message)" } }
      $s = [int]$resp.StatusCode; $t = "$($resp.ContentType)"; $hd = $resp.Headers; $resp.Close()
      if ($method -eq 'HEAD' -and ($s -eq 405 -or $s -eq 501)) { continue }
      if ($s -eq 403 -or $s -eq 429 -or $hd['cf-mitigated'] -or $hd['X-Iinfo']) { $refused[$h] = $s }
      return @{ status = $s; type = $t }
    }
  }
}
function IsPdf($a) { ($a.status -eq 200 -or $a.status -eq 206) -and $a.type -match 'pdf|octet-stream|zip' }
function FirstHit($urls) { foreach ($u in $urls) { $a = Ask $u; if (IsPdf $a) { return "$u ($($a.type))" } }; return $null }
$rows = @()

# (A) MSI, older boards: zip files, language suffixes and the folder above /mb/.
$msi = @(@{ m = 'Z370-A PRO'; c = '7B48' }, @{ m = 'Z370 GAMING PLUS'; c = '7B61' }, @{ m = 'B360M MORTAR'; c = '7B23' },
  @{ m = 'H310M PRO-VDH'; c = '7C09' }, @{ m = 'B350 TOMAHAWK'; c = '7A34' }, @{ m = 'Z270 GAMING PRO CARBON'; c = '7A63' })
foreach ($b in $msi) {
  $k = $b.m.ToUpper() -replace '\s+', ''; $u = @()
  foreach ($n in "$k.pdf", "${k}_English.pdf", "${k}_EN.pdf", "$($k -replace '-','').pdf", "$($k -replace '-','')_English.pdf", "$k.zip") { $u += "https://download-2.msi.com/archive/mnu_exe/mb/$n" }
  foreach ($maj in 1..3) { foreach ($min in 0..9) {
    $v = "E$($b.c)v$maj.$min"
    $u += "https://download-2.msi.com/archive/mnu_exe/mb/$v.pdf", "https://download-2.msi.com/archive/mnu_exe/mb/$v.zip", "https://download-2.msi.com/archive/mnu_exe/mb/${v}_English.pdf"
  } }
  $hit = FirstHit $u
  $rows += [pscustomobject]@{ maker = 'MSI'; model = $b.m; found = [bool]$hit; url = $hit }
  Write-Host ('MSI       {0,-26} {1}' -f $b.m, $(if ($hit) { $hit } else { 'none' }))
}

# (B) Gigabyte, asked of download1.gigabyte.com (where download.gigabyte.com sends every request).
$gb = 'B650 AORUS ELITE AX', 'X870E AORUS MASTER', 'Z790 AORUS ELITE AX', 'B760M DS3H AX', 'B550 AORUS ELITE V2', 'B550M DS3H',
  'X570 AORUS ELITE', 'B450 AORUS ELITE', 'Z390 AORUS PRO', 'Z370 AORUS Gaming 5', 'A520M S2H', 'H310M S2H'
foreach ($m in $gb) {
  $slug = $m.ToLower() -replace '\s+', '-'; $t = $slug -split '-'
  $names = @($slug)
  if ($t.Count -gt 2) { $names += (($t[0..($t.Count - 2)]) -join '-') + '-series' }
  if ($t.Count -gt 3) { $names += (($t[0..($t.Count - 3)]) -join '-') + '-series' }
  $names += "$slug-series"
  $u = @()
  foreach ($n in $names | Select-Object -Unique) {
    $u += "https://download1.gigabyte.com/Files/Manual/mb_manual_${n}_e.pdf", "https://download1.gigabyte.com/Files/Manual/mb_manual_${n}_e_v1.pdf"
    foreach ($rev in 10..13) { foreach ($v in 1..6) { $u += ('https://download1.gigabyte.com/Files/Manual/mb_manual_{0}_{1}{2:D2}_e.pdf' -f $n, $rev, $v) } }
  }
  $hit = FirstHit $u
  $rows += [pscustomobject]@{ maker = 'Gigabyte'; model = $m; found = [bool]$hit; url = $hit }
  Write-Host ('Gigabyte  {0,-26} {1}' -f $m, $(if ($hit) { $hit } else { 'none' }))
}

# (C) ASUS's manual list, the address ASUS's own support page reads.
$asus = 'ROG STRIX B650-A GAMING WIFI', 'TUF GAMING X670E-PLUS WIFI', 'PRIME Z790-P WIFI', 'PRIME B650M-A AX II',
  'TUF GAMING B550-PLUS', 'PRIME B450M-A', 'ROG STRIX Z390-E GAMING', 'PRIME Z370-A'
$first = $true
foreach ($m in $asus) {
  $slug = $m.ToLower() -replace '\s+', '-'
  $api = "https://www.asus.com/support/webapi/ProductV2/GetPDManual?website=global&model=$slug&pdhashedid=&pdid=99999&region=&country=&siteID=www&sitelang="
  $status = ''; $pdfs = @(); $script:asked++
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri $api -TimeoutSec 30 -MaximumRedirection 0 -ErrorAction Stop
    $status = "$($r.StatusCode) $($r.Headers['Content-Type'])"
    if ($first) { [IO.File]::WriteAllText((Join-Path $D 'asus-sample.json'), $r.Content); $first = $false }
    $pdfs = [regex]::Matches($r.Content, 'https?:(?:\\?/){2}dlcdnets\.asus\.com[^"\s]+?\.(?:pdf|zip)') | ForEach-Object { $_.Value -replace '\\/', '/' } | Select-Object -Unique
  } catch { $status = "$($_.Exception.Message)" }
  $hit = $null
  foreach ($p in $pdfs) { $a = Ask $p; if (IsPdf $a) { $hit = "$p ($($a.type))"; break } }
  $rows += [pscustomobject]@{ maker = 'ASUS'; model = $m; found = [bool]$hit; url = $hit; note = "api $status; $($pdfs.Count) files listed" }
  Write-Host ('ASUS      {0,-26} api {1}; {2} files listed; first that answers: {3}' -f $m, $status, $pdfs.Count, $(if ($hit) { $hit } else { 'none' }))
}

[IO.File]::WriteAllText((Join-Path $D 'probe2.json'), ($rows | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding($false)))
''
'Hits per maker:'
$rows | Group-Object maker | ForEach-Object { '{0,-9} {1} of {2}' -f $_.Name, @($_.Group | Where-Object found).Count, $_.Count }
"Requests sent: $asked. Hosts that refused: $(($refused.GetEnumerator() | ForEach-Object { "$($_.Key) $($_.Value)" }) -join ', ')"
