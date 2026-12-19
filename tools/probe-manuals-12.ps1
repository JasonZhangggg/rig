# Rig manual-source check, round 12. Read-only, plain requests, writes only to %USERPROFILE%\rig-lookups\probe12.
#  1. The Archive's index once more for Gigabyte's b660 (it turned the last three reads away).
#  2. Gigabyte's download host for the three newest boards nothing has found yet, by both orders Gigabyte uses in its
#     manual names (mb_manual_<board>_<revision>_e.pdf and mb_manual_<board>_e_<revision>.pdf), the board's name as is
#     and shortened (wifi7 to wf7), revisions 1001 to 1503. Stops a board at its first hit.
# Gigabyte's main sites aren't asked: www.gigabyte.com turns Rig away. Stops asking any host that refuses.
# One second between requests to the Archive, a quarter second between requests to Gigabyte's download host.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File probe-manuals-12.ps1
$ErrorActionPreference = 'Stop'
$D = Join-Path $env:USERPROFILE 'rig-lookups\probe12'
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

'1. The Archive''s index for Gigabyte''s b660'
$names = ReadIndex 'download.gigabyte.com/FileList/Manual/mb_manual_b660'
$ds3h = @($names | Where-Object { $_ -match '(?i)ds3h.*_e[_.]' })
'  English DS3H files: {0}' -f $(if ($ds3h.Count) { $ds3h -join ', ' } else { 'none' })
$out += [pscustomobject]@{ part = 'archive'; board = 'b660'; found = ($ds3h -join ' '); note = "$($names.Count) files" }

function GbSlug([string]$model) { ($model.ToLowerInvariant().Trim() -replace '[^a-z0-9]+', '-' -replace '^-+|-+$', '') }
function GbShort([string]$s) { ($s -replace 'wifi7', 'wf7' -replace 'wifi', 'wf' -replace 'gaming-x', 'gx') }
$revs = @(); foreach ($major in 10..15) { foreach ($minor in 1..3) { $revs += ('{0}0{1}' -f $major, $minor) } }

''
'2. Gigabyte''s download host, both name orders, revisions 1001 to 1503'
foreach ($b in @('X670 AORUS ELITE AX', 'X870 AORUS ELITE WIFI7', 'Z890 AORUS ELITE WIFI7')) {
  $sw = [Diagnostics.Stopwatch]::StartNew(); $asked = 0; $hit = ''
  $slugs = @(GbSlug $b); if ((GbShort $slugs[0]) -ne $slugs[0]) { $slugs += (GbShort $slugs[0]) }
  :board foreach ($s in $slugs) {
    foreach ($r in $revs) {
      foreach ($name in @("mb_manual_${s}_${r}_e.pdf", "mb_manual_${s}_e_${r}.pdf")) {
        Start-Sleep -Milliseconds 250
        $a = Ask "https://download.gigabyte.com/FileList/Manual/$name" 'HEAD' 8000 'application/pdf'; $asked++
        if ("$($a.status)" -eq 'skip') { break board }
        if ($a.status -eq 200 -and $a.type -match '(?i)pdf') { $hit = $name; break board }
      }
    }
  }
  '  {0,-24} {1,-6} {2,6} ms, {3,3} requests  {4}' -f $b, $(if ($hit) { 'hit' } else { 'miss' }), $sw.ElapsedMilliseconds, $asked, $hit
  $out += [pscustomobject]@{ part = 'guess'; board = $b; found = $hit; note = "$asked requests, $($sw.ElapsedMilliseconds) ms" }
}

$out | Export-Csv (Join-Path $D 'results.csv') -NoTypeInformation -Encoding UTF8
''
'Requests sent: {0}. Hosts that refused: {1}. Time: {2} s' -f $sent, $(if ($refused.Count) { ($refused.GetEnumerator() | ForEach-Object { "$($_.Key) $($_.Value)" }) -join ', ' } else { 'none' }), [int]$total.Elapsed.TotalSeconds
