# Rig manual-source check, round 10. Read-only, plain requests, writes only to %USERPROFILE%\rig-lookups\probe10.
# Measures the lookup Rig's server now makes for MSI and Gigabyte boards whose file names it can't work out:
#  1. Reads each Internet Archive index answer the boards need once, with up to 60 s to answer, 5 s apart, and asks
#     once more after 2 s when the Archive turns a read away within 10 s, as the server now does. Smaller reads than
#     round 9: MSI's folder by the start of the board's name (MAGZ790...) and its code (E7B48...), Gigabyte's by chipset
#     on download.gigabyte.com only. Keeps each in memory, as the server keeps a copy in its database, and saves it.
#  2. For each board: picks the file from the kept answer the way the server picks it, then one HEAD on the maker's
#     host, or on the Archive's copy when the maker's host has it no more. That's the time a search now takes.
# Five seconds between index reads, one second between other requests to the Archive. Stops asking a host that refuses (403, 429 or a bot check).
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File probe-manuals-10.ps1 -Boards validate-boards.json
param([Parameter(Mandatory = $true)][string]$Boards)
$ErrorActionPreference = 'Stop'
$D = Join-Path $env:USERPROFILE 'rig-lookups\probe10'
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
function Alnum([string]$s) { ($s.ToUpperInvariant() -replace '[^A-Z0-9]', '') }
function GbShort([string]$s) { ($s -replace 'wifi7', 'wf7' -replace 'wifi', 'wf' -replace 'gaming-x', 'gx') }
function GbChipOnly([string]$s) { ($s -replace '^([a-z]?\d{3,4})[a-z]+(?=-|$)', '$1') }
function InSeries([string]$series, [string]$slug) { ($slug -eq $series -or $slug.StartsWith("$series-")) }
function GbSlug([string]$model) { (($model -replace '^(?i)gigabyte\s+', '') -replace '\(\s*rev[^)]*\)', ' ').ToLowerInvariant().Trim() -replace '[^a-z0-9]+', '-' -replace '^-+|-+$', '' }
function GbScore([string]$name, [string]$model) {
  if ($name -notmatch '^(?i)mb_manual_(.+)\.pdf$') { return 0 }
  $tokens = @($matches[1].ToLowerInvariant() -split '_'); if ($tokens -notcontains 'e') { return 0 }
  $slug = GbSlug $model; $first = $tokens[0]
  if (-not $slug) { return 0 }
  if ($first -eq $slug) { return 4 }
  if ((GbShort $first) -eq (GbShort $slug)) { return 3 }
  if ($first -match '^(.+)-series$') {
    $series = $matches[1]
    if ((InSeries $series $slug) -or (InSeries (GbShort $series) (GbShort $slug))) { return 2 }
    if (InSeries (GbShort $series) (GbChipOnly (GbShort $slug))) { return 1.5 }
  }
  $chip = ($first -split '-')[0]
  $extra = @($tokens | Select-Object -Skip 1 | Where-Object { $_ -notmatch '^(\d+|e|n|c|sc|tc|j|k)$' })
  for ($i = 0; $i -lt $extra.Count; $i++) { if ("$chip-$($extra[$i])" -eq $slug -or ("$chip-" + ((@($extra | Select-Object -Skip $i)) -join '-')) -eq $slug) { return 1 } }
  return 0
}
function MsiScore([string]$name, [string]$model, [string]$code) {
  if ($name -match '(?i)_(chinese|japanese|korean|cht|chs|jp|kr|sc|tc)(_|\.pdf$)') { return 0 }
  $base = ($name -replace '(?i)\.pdf$', '') -replace '(?i)_(English|ENG|EN)(_.*)?$', ''
  if ($code -match '^(?i)MS-([0-9A-Z]{4,5})$' -and $base -match ('^(?i)E' + $matches[1] + '(v[\d.]+)?$')) { return 3 }
  $plain = (($model -replace '\s+', ' ').Trim() -replace '^(?i)msi\s+', '') -replace '\s*\(\s*MS-[0-9A-Z]{4,5}\s*\)\s*$', ''
  $full = Alnum $plain; if (-not $full) { return 0 }
  $keys = @($full, (Alnum ($plain -replace '^(?i)(MAG|MPG|MEG|PRO)\s+', '')))
  if ((Alnum $base) -eq $full) { return 3 }
  $tokens = @($base -split '_' | Where-Object { $_ }); $head = Alnum $tokens[0]
  $forms = @((Alnum $base), $head) + @($tokens | Select-Object -Skip 1 | ForEach-Object { $head + (Alnum $_) })
  foreach ($f in $forms) { if ($keys -contains $f) { return 2 } }
  return 0
}
function Rev([string]$maker, [string]$name) {
  if ($maker -eq 'Gigabyte') { if ($name -match '_(\d{4})(_|\.pdf$)') { return [int]$matches[1] }; return 0 }
  if ($name -match '(?i)v(\d+)\.(\d+)\.pdf$') { return [int]$matches[1] * 100 + [int]$matches[2] }; return 0
}
function Query([string]$prefix) { "https://web.archive.org/cdx/search/cdx?url=$([Uri]::EscapeDataString($prefix))&matchType=prefix&fl=original,timestamp&filter=statuscode:200&collapse=urlkey&limit=5000" }
$kept = @{}
# One kept answer: the files in it, read once with a long wait.
function Kept([string]$label, [string]$prefix) {
  if ($kept.ContainsKey($prefix)) { return $kept[$prefix] }
  Start-Sleep -Milliseconds 4000
  $a = Ask (Query $prefix) 'GET' 60000 'text/plain'; $tries = 1
  if ($a.status -ne 200 -and $a.ms -lt 10000) { Start-Sleep -Milliseconds 2000; $a = Ask (Query $prefix) 'GET' 60000 'text/plain'; $tries = 2 }
  $files = @()
  if ($a.status -eq 200) {
    foreach ($line in ($a.body -split "`n")) {
      $r = @($line.Trim() -split ' '); if ($r.Count -lt 2 -or $r[1] -notmatch '^\d{14}$') { continue }
      if ($r[0] -match '\?') { continue }
      $orig = ($r[0] -replace '^http:', 'https:' -replace ':80/', '/' -replace ':443/', '/')
      $files += @{ orig = $orig; ts = $r[1]; name = [Uri]::UnescapeDataString(($orig -split '/')[-1]) }
    }
    $a.body | Set-Content (Join-Path $D ("index-" + ($prefix -replace '[^A-Za-z0-9]+', '_') + '.txt')) -Encoding UTF8
  }
  $k = @{ files = $files; status = $a.status; ms = $a.ms; lines = @($a.body -split "`n" | Where-Object { $_.Trim() }).Count }
  Write-Host ('  {0,-56} {1} in {2,6} ms, try {3}, {4} lines, {5} files kept' -f $prefix, $a.status, $a.ms, $tries, $k.lines, $files.Count)
  $kept[$prefix] = $k
  return $k
}
# Each board's index prefixes are worked out when the board is added, so nothing is added to a hashtable later.
function MsiStem([string]$model) {
  $w = @(((($model -replace '^(?i)msi\s+', '') -replace '\s*\(\s*MS-[0-9A-Z]{4,5}\s*\)\s*$', '').Trim()) -split '\s+')
  $stem = ''
  if ($w[0] -match '^(?i)(MAG|MPG|MEG|PRO)$' -and $w.Count -gt 1) { if ($w[1] -match '^([A-Za-z0-9]+)') { $stem = $w[0] + $matches[1] } }
  elseif ($w[0] -match '^([A-Za-z0-9]+)') { $stem = $matches[1] }
  if ($stem.Length -lt 4) { return '' }
  return $stem.ToUpperInvariant()
}
function Prefixes([string]$maker, [string]$model, [string]$code) {
  if ($maker -eq 'MSI') {
    $p = @(); $stem = MsiStem $model
    if ($stem) { $p += "download-2.msi.com/archive/mnu_exe/mb/$stem"; $p += "download.msi.com/archive/mnu_exe/mb/$stem" }
    if ($code -match '^(?i)MS-([0-9A-Z]{4,5})$') { $p += "download-2.msi.com/archive/mnu_exe/mb/E$($matches[1].ToUpperInvariant())" }
    return $p
  }
  $chip = ''; if ((GbSlug $model) -match '^([a-z]?\d{3,4})[a-z]*(-|$)') { $chip = $matches[1] }
  return @("download.gigabyte.com/FileList/Manual/mb_manual_$chip")
}
$raw = ConvertFrom-Json (Get-Content $Boards -Raw)
$list = New-Object System.Collections.ArrayList
foreach ($r in @($raw)) {
  if ("$($r.maker)" -ne 'Gigabyte') { continue }
  $null = $list.Add(@{ maker = 'Gigabyte'; model = "$($r.model)"; code = ''; prefixes = (Prefixes 'Gigabyte' "$($r.model)" '') })
}
# MSI boards: the two MSI's own list doesn't have, others it does, and one older board named for its code.
foreach ($m in @(@('MAG Z790 TOMAHAWK WIFI', ''), @('PRO B550M-VC WIFI', 'MS-7C95'), @('MAG B760M MORTAR WIFI', ''), @('MPG Z790 EDGE WIFI', ''), @('B450 TOMAHAWK MAX', 'MS-7C02'), @('Z370-A PRO', 'MS-7B48'))) {
  $null = $list.Add(@{ maker = 'MSI'; model = $m[0]; code = $m[1]; prefixes = (Prefixes 'MSI' $m[0] $m[1]) })
}
$need = @($list | ForEach-Object { $_['prefixes'] } | Select-Object -Unique)

'1. The Archive''s index answers the boards need, each read once (the server keeps these, refreshed hourly)'
"   $($list.Count) boards, $($need.Count) index answers to read"
foreach ($b in $list) { foreach ($p in $b['prefixes']) { $null = Kept $b['maker'] $p } }

''
'2. Each board: the file picked from the kept answers, then one HEAD on the maker''s host or the Archive''s copy'
$out = @(); $hits = @{ MSI = 0; Gigabyte = 0 }; $count = @{ MSI = 0; Gigabyte = 0 }
foreach ($b in $list) {
  $count[$b.maker]++
  $sw = [Diagnostics.Stopwatch]::StartNew(); $asked = 0
  $best = $null
  foreach ($p in $b.prefixes) {
    foreach ($f in $kept[$p].files) {
      $s = if ($b.maker -eq 'MSI') { MsiScore $f.name $b.model $b.code } else { GbScore $f.name $b.model }
      if (-not $s) { continue }
      $rev = Rev $b.maker $f.name
      if (-not $best -or $s -gt $best.score -or ($s -eq $best.score -and ($rev -gt $best.rev -or ($rev -eq $best.rev -and $f.ts -gt $best.ts)))) { $best = @{ score = $s; rev = $rev; name = $f.name; ts = $f.ts; orig = $f.orig } }
    }
  }
  $got = ''; $where = ''; $note = ''
  if ($best) {
    $main = $best.orig -replace '^https://download\.msi\.com/', 'https://download-2.msi.com/' -replace '^https://download1\.gigabyte\.com/Files/', 'https://download.gigabyte.com/FileList/'
    $live = Ask $main 'HEAD' 4000 'application/pdf'; $asked++
    if (($live.status -eq 301 -or $live.status -eq 302) -and $live.loc -match '^https://(download1?\.gigabyte\.com|download-2\.msi\.com)/') { $live = Ask $live.loc 'HEAD' 4000 'application/pdf'; $asked++ }
    if ($live.status -eq 200 -and $live.type -match '(?i)pdf') { $got = $main; $where = 'maker' }
    else {
      $copy = "https://web.archive.org/web/$($best.ts)id_/$($best.orig)"
      $arch = Ask $copy 'HEAD' 15000 'application/pdf'; $asked++
      if (($arch.status -eq 301 -or $arch.status -eq 302) -and $arch.loc -match '^https://web\.archive\.org/web/\d+id_/') { $arch = Ask $arch.loc 'HEAD' 15000 'application/pdf'; $asked++ }
      if ($arch.status -eq 200 -and $arch.type -match '(?i)pdf') { $got = $copy; $where = 'archive' }
      $note = "maker $($live.status), archive $($arch.status); "
    }
    $note += "$($best.name) (fit $($best.score))"
  } else { $note = 'no file for the board in the kept answers' }
  if ($got) { $hits[$b.maker]++ }
  $out += [pscustomobject]@{ maker = $b.maker; model = $b.model; where = $where; url = $got; requests = $asked; ms = $sw.ElapsedMilliseconds; note = $note }
  '{0,-9} {1,-26} {2,-7} {3,5} ms, {4} requests  {5}' -f $b.maker, $b.model, $(if ($where) { $where } else { 'miss' }), $sw.ElapsedMilliseconds, $asked, $note
}
$out | Export-Csv (Join-Path $D 'results.csv') -NoTypeInformation -Encoding UTF8
''
'Hits: Gigabyte {0} of {1}; MSI {2} of {3}' -f $hits.Gigabyte, $count.Gigabyte, $hits.MSI, $count.MSI
'Requests sent: {0}. Hosts that refused: {1}. Time: {2} s'  -f $sent, $(if ($refused.Count) { ($refused.GetEnumerator() | ForEach-Object { "$($_.Key) $($_.Value)" }) -join ', ' } else { 'none' }), [int]$total.Elapsed.TotalSeconds
