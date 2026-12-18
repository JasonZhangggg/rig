# Rig manual-source check, round 13. Read-only, plain requests, writes only to %USERPROFILE%\rig-lookups\probe13.
#  1. The Archive's index for Gigabyte's x670 and z890 manuals, to see what the two missing boards' files are called.
#  2. Gigabyte's download host for six boards, by the exact names the Rig server works out, in the server's order. A
#     name the host redirects to download1.gigabyte.com is followed there only for the older kind of name the server
#     follows. Stops a board at its first hit, and gives its place in the list and the time it took.
# Gigabyte's main sites aren't asked: www.gigabyte.com turns Rig away. Stops asking any host that refuses.
# One second between requests to the Archive, a quarter second between requests to Gigabyte's download host.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File probe-manuals-13.ps1
$ErrorActionPreference = 'Stop'
$D = Join-Path $env:USERPROFILE 'rig-lookups\probe13'
New-Item -ItemType Directory -Force -Path $D | Out-Null
$AGENT = 'Rig/1.0 (+https://rigpc.app)'
$refused = @{}; $sent = 0; $total = [Diagnostics.Stopwatch]::StartNew()

# One request, no redirects followed. GET reads the body as text, or as bytes with -Bytes.
function Ask([string]$url, [string]$method = 'HEAD', [int]$timeout = 20000, [string]$accept = '', [switch]$Bytes) {
  $script:sent++
  $h = ([Uri]$url).Host
  if ($refused.ContainsKey($h)) { return @{ status = 'skip'; type = ''; body = ''; ms = 0 } }
  if ($h -eq 'web.archive.org') { Start-Sleep -Milliseconds 1000 }
  $sw = [Diagnostics.Stopwatch]::StartNew()
  try {
    $r = [Net.HttpWebRequest]::Create($url)
    $r.Method = $method; $r.AllowAutoRedirect = $false; $r.Timeout = $timeout; $r.ReadWriteTimeout = $timeout
    $r.UserAgent = $AGENT
    if ($accept) { $r.Accept = $accept }
    $resp = $r.GetResponse(); $s = [int]$resp.StatusCode; $t = "$($resp.ContentType)"; $l = "$($resp.Headers['Location'])"; $body = ''; $len = $resp.ContentLength
    if ($method -eq 'GET') {
      $st = $resp.GetResponseStream()
      if ($Bytes) { $ms = New-Object IO.MemoryStream; $st.CopyTo($ms); $body = $ms.ToArray() }
      else { $sr = New-Object IO.StreamReader($st); $body = $sr.ReadToEnd(); $sr.Close() }
    }
    $resp.Close()
    return @{ status = $s; type = $t; loc = $l; body = $body; len = $len; ms = $sw.ElapsedMilliseconds }
  } catch [Net.WebException] {
    $resp = $_.Exception.Response
    if (-not $resp) { return @{ status = 'error'; type = "$($_.Exception.Message)"; body = ''; ms = $sw.ElapsedMilliseconds } }
    $s = [int]$resp.StatusCode; $t = "$($resp.ContentType)"; $l = "$($resp.Headers['Location'])"; $hd = $resp.Headers; $resp.Close()
    if ($s -eq 403 -or $s -eq 429 -or $hd['cf-mitigated'] -or $hd['X-Iinfo']) { $refused[$h] = $s }
    return @{ status = $s; type = $t; loc = $l; body = ''; ms = $sw.ElapsedMilliseconds }
  }
}
function Query([string]$prefix) { "https://web.archive.org/cdx/search/cdx?url=$([Uri]::EscapeDataString($prefix))&matchType=prefix&fl=original,timestamp&filter=statuscode:200&collapse=urlkey&limit=5000" }
function ReadIndex([string]$prefix) {
  Start-Sleep -Milliseconds 4000
  $a = Ask (Query $prefix) 'GET' 60000 'text/plain'; $tries = 1
  if ($a.status -ne 200 -and $a.ms -lt 10000) { Start-Sleep -Milliseconds 2000; $a = Ask (Query $prefix) 'GET' 60000 'text/plain'; $tries = 2 }
  $names = @()
  if ($a.status -eq 200) {
    $a.body | Set-Content (Join-Path $D ("index-" + ($prefix -replace '[^A-Za-z0-9]+', '_') + '.txt')) -Encoding UTF8
    foreach ($line in ($a.body -split "`n")) { $r = @($line.Trim() -split ' '); if ($r.Count -ge 2 -and $r[0] -notmatch '\?') { $names += ($r[0] -split '/')[-1] } }
  }
  Write-Host ('  {0,-56} {1} in {2,6} ms, try {3}, {4} files' -f $prefix, $a.status, $a.ms, $tries, $names.Count)
  return , $names
}
$out = @()

'1. The Archive''s index for Gigabyte''s x670 and z890 manuals'
foreach ($p in @('x670', 'z890')) {
  $names = ReadIndex "download.gigabyte.com/FileList/Manual/mb_manual_$p"
  $elite = @($names | Where-Object { $_ -match '(?i)elite' })
  '  Files with "elite": {0}' -f $(if ($elite.Count) { $elite -join ', ' } else { 'none' })
  $out += [pscustomobject]@{ part = 'archive'; board = $p; found = ($elite -join ' '); note = "$($names.Count) files" }
}

# The server's names, board|file|1 when the server follows download1 for it. Made by manualCandidatesFor at this commit.
$LIST = @'
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1003_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1103_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1204_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1302_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1304_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1306_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1504_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_e.pdf|1
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-series_1003_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-series_1103_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-series_1204_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-series_1302_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-series_1304_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-series_1306_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-series_1504_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1004_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1002_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1001_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1104_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1102_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1101_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1203_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1202_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1201_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1303_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_1301_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_e_v1.pdf|1
X670 AORUS ELITE AX|mb_manual_x670-aorus-elite-ax_e_v2.pdf|1
X670 AORUS ELITE AX|mb_manual_x670-aorus-series_1003_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-series_1103_e.pdf|
X670 AORUS ELITE AX|mb_manual_x670-aorus-series_1204_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1003_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1103_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1204_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1302_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1304_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1306_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1504_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_e.pdf|1
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-series_1003_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-series_1103_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-series_1204_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-series_1302_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-series_1304_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-series_1306_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-series_1504_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1004_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1002_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1001_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1104_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1102_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1101_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1203_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1202_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1201_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1303_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_1301_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_e_v1.pdf|1
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-elite-wifi7_e_v2.pdf|1
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-series_1003_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-series_1103_e.pdf|
Z890 AORUS ELITE WIFI7|mb_manual_z890-aorus-series_1204_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1003_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1103_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1204_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1302_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1304_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1306_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1504_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_e.pdf|1
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-series_1003_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-series_1103_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-series_1204_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-series_1302_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-series_1304_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-series_1306_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-series_1504_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1004_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1002_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1001_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1104_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1102_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1101_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1203_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1202_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1201_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1303_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_1301_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_e_v1.pdf|1
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-elite-wifi7_e_v2.pdf|1
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-series_1003_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-series_1103_e.pdf|
X870 AORUS ELITE WIFI7|mb_manual_x870-aorus-series_1204_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1003_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1103_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1204_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1302_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1304_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1306_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1504_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_e.pdf|1
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-series_1003_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-series_1103_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-series_1204_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-series_1302_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-series_1304_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-series_1306_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-series_1504_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1004_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1002_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1001_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1104_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1102_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1101_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1203_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1202_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1201_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1303_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_1301_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_e_v1.pdf|1
Z790 AORUS ELITE AX|mb_manual_z790-aorus-elite-ax_e_v2.pdf|1
Z790 AORUS ELITE AX|mb_manual_z790-aorus-series_1003_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-series_1103_e.pdf|
Z790 AORUS ELITE AX|mb_manual_z790-aorus-series_1204_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1003_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1103_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1204_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1302_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1304_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1306_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1504_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_e.pdf|1
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-series_1003_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-series_1103_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-series_1204_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-series_1302_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-series_1304_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-series_1306_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-series_1504_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1004_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1002_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1001_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1104_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1102_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1101_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1203_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1202_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1201_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1303_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_1301_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_e_v1.pdf|1
B650 AORUS ELITE AX|mb_manual_b650-aorus-elite-ax_e_v2.pdf|1
B650 AORUS ELITE AX|mb_manual_b650-aorus-series_1003_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-series_1103_e.pdf|
B650 AORUS ELITE AX|mb_manual_b650-aorus-series_1204_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1003_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1103_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1204_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1302_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1304_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1306_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1504_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_e.pdf|1
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-series_1003_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-series_1103_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-series_1204_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-series_1302_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-series_1304_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-series_1306_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-series_1504_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1004_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1002_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1001_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1104_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1102_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1101_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1203_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1202_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1201_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1303_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_1301_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_e_v1.pdf|1
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-ax-v2_e_v2.pdf|1
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-series_1003_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-series_1103_e.pdf|
B550 AORUS ELITE AX V2|mb_manual_b550-aorus-elite-series_1204_e.pdf|
'@
$boards = [ordered]@{}
foreach ($line in ($LIST -split "`r?`n")) { $f = $line.Split('|'); if ($f.Count -ge 2) { if (-not $boards.Contains($f[0])) { $boards[$f[0]] = @() }; $boards[$f[0]] += , @($f[1], $f[2]) } }

''
'2. Gigabyte''s download host, the server''s names in its order'
foreach ($b in $boards.Keys) {
  $sw = [Diagnostics.Stopwatch]::StartNew(); $asked = 0; $hit = ''; $at = 0; $place = 0
  foreach ($n in $boards[$b]) {
    $place++
    Start-Sleep -Milliseconds 250
    $a = Ask "https://download.gigabyte.com/FileList/Manual/$($n[0])" 'HEAD' 8000 'application/pdf'; $asked++
    if ("$($a.status)" -eq 'skip') { break }
    if ($a.status -eq 200 -and $a.type -match '(?i)pdf') { $hit = $n[0]; $at = $place; break }
    if ("$($a.status)" -match '^30' -and $n[1] -eq '1' -and $a.loc -match '^https://download1\.gigabyte\.com/Files/Manual/') {
      Start-Sleep -Milliseconds 250
      $a = Ask "https://download1.gigabyte.com/Files/Manual/$($n[0])" 'HEAD' 8000 'application/pdf'; $asked++
      if ($a.status -eq 200 -and $a.type -match '(?i)pdf') { $hit = "download1: $($n[0])"; $at = $place; break }
    }
  }
  '  {0,-26} {1} after {2} requests (name {3} of {4}), {5} ms' -f $b, $(if ($hit) { $hit } else { 'miss' }), $asked, $at, $boards[$b].Count, $sw.ElapsedMilliseconds
  $out += [pscustomobject]@{ part = 'names'; board = $b; found = $hit; note = "$asked requests, place $at, $($sw.ElapsedMilliseconds) ms" }
}

''
'Refused hosts: {0}' -f $(if ($refused.Count) { ($refused.Keys | ForEach-Object { "$_ ($($refused[$_]))" }) -join ', ' } else { 'none' })
'{0} requests in {1:N0} s' -f $sent, $total.Elapsed.TotalSeconds
$out | Export-Csv (Join-Path $D 'results.csv') -NoTypeInformation -Encoding UTF8
"Results saved to $D\results.csv"
