# Rig manual-source check, round 11. Read-only, plain requests, writes only to %USERPROFILE%\rig-lookups\probe11.
# Looks for the boards round 10 still missed:
#  1. MSI: the folder read by the chipset alone (B760M...), for boards whose file leaves out the line (MAG).
#  2. Gigabyte, for boards the Archive lacks or wouldn't answer for:
#     a. the Archive's index once more for b650, b450 and b660 (asking once more after 2 s if it turns the read away);
#     b. Gigabyte's own host, asked by the names its manuals follow (mb_manual_<board>_<revision>_e.pdf), the board's
#        name as is and shortened the way Gigabyte shortens it (wifi7 to wf7), revisions 1001 to 1301;
#     c. Gigabyte's China site's support page for the board, one GET each, to see whether it lists the manual.
#        Stops at the first refusal (403, 429 or a bot check) and asks that host nothing more.
# One second between requests to the Archive, a quarter second between requests to Gigabyte's download host.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File probe-manuals-11.ps1
$ErrorActionPreference = 'Stop'
$D = Join-Path $env:USERPROFILE 'rig-lookups\probe11'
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

'1. MSI: the folder read by the chipset alone'
$names = ReadIndex 'download-2.msi.com/archive/mnu_exe/mb/B760M'
$m = @($names | Where-Object { $_ -match '^(?i)B760MMORTAR' })
'  MAG B760M MORTAR WIFI: {0}' -f $(if ($m.Count) { $m -join ', ' } else { 'no B760MMORTAR file' })
$out += [pscustomobject]@{ part = 'msi'; board = 'MAG B760M MORTAR WIFI'; found = ($m -join ' '); note = "$($names.Count) files under mb/B760M" }

''
'2a. Gigabyte: the Archive''s index once more for the chipsets it wouldn''t answer for'
foreach ($c in @('b650', 'b450', 'b660')) {
  $names = ReadIndex "download.gigabyte.com/FileList/Manual/mb_manual_$c"
  $out += [pscustomobject]@{ part = 'archive'; board = $c; found = "$($names.Count) files"; note = (@($names | Where-Object { $_ -match '(?i)gaming-x-ax|ds3h' }) -join ' ') }
}

function GbSlug([string]$model) { ($model.ToLowerInvariant().Trim() -replace '[^a-z0-9]+', '-' -replace '^-+|-+$', '') }
function GbShort([string]$s) { ($s -replace 'wifi7', 'wf7' -replace 'wifi', 'wf' -replace 'gaming-x', 'gx') }
$boards = @('X670 AORUS ELITE AX', 'X870 AORUS ELITE WIFI7', 'Z890 AORUS ELITE WIFI7', 'B650 GAMING X AX', 'B650M DS3H', 'B450M DS3H', 'B660M DS3H DDR4')
$revs = @('1001', '1002', '1003', '1101', '1102', '1103', '1201', '1202', '1301')

''
'2b. Gigabyte''s own host, by the names its manuals follow'
foreach ($b in $boards) {
  $sw = [Diagnostics.Stopwatch]::StartNew(); $asked = 0; $hit = ''
  $slugs = @(GbSlug $b); if ((GbShort $slugs[0]) -ne $slugs[0]) { $slugs += (GbShort $slugs[0]) }
  :board foreach ($s in $slugs) {
    foreach ($r in $revs) {
      Start-Sleep -Milliseconds 250
      $u = "https://download.gigabyte.com/FileList/Manual/mb_manual_${s}_${r}_e.pdf"
      $a = Ask $u 'HEAD' 8000 'application/pdf'; $asked++
      if ("$($a.status)" -eq 'skip') { break board }
      if ($a.status -eq 200 -and $a.type -match '(?i)pdf') { $hit = $u; break board }
    }
  }
  '  {0,-24} {1,-6} {2,6} ms, {3,2} requests  {4}' -f $b, $(if ($hit) { 'hit' } else { 'miss' }), $sw.ElapsedMilliseconds, $asked, $hit
  $out += [pscustomobject]@{ part = 'guess'; board = $b; found = $hit; note = "$asked requests, $($sw.ElapsedMilliseconds) ms" }
}

''
'2c. Gigabyte''s China site: the board''s support page'
foreach ($b in $boards) {
  $page = 'https://www.gigabyte.cn/Motherboard/' + (($b.ToUpperInvariant() -replace '[^A-Z0-9]+', '-').Trim('-')) + '-rev-10/support'
  $a = Ask $page 'GET' 15000 'text/html'
  $files = @()
  if ($a.status -eq 200) { $files = @([regex]::Matches("$($a.body)", '(?i)mb_manual_[a-z0-9_.\-]+?\.pdf') | ForEach-Object { $_.Value.ToLowerInvariant() } | Select-Object -Unique) }
  '  {0,-24} {1} in {2,6} ms, {3} manual names{4}' -f $b, $a.status, $a.ms, $files.Count, $(if ($files.Count) { ': ' + (($files | Select-Object -First 4) -join ', ') } else { '' })
  $out += [pscustomobject]@{ part = 'cn-page'; board = $b; found = ($files -join ' '); note = "$($a.status) in $($a.ms) ms, $page" }
  if ("$($a.status)" -eq 'skip') { break }
}

$out | Export-Csv (Join-Path $D 'results.csv') -NoTypeInformation -Encoding UTF8
''
'Requests sent: {0}. Hosts that refused: {1}. Time: {2} s' -f $sent, $(if ($refused.Count) { ($refused.GetEnumerator() | ForEach-Object { "$($_.Key) $($_.Value)" }) -join ', ' } else { 'none' }), [int]$total.Elapsed.TotalSeconds
