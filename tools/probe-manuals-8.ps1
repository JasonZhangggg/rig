# Rig manual-source check, round 8. Read-only, plain requests, writes only to %USERPROFILE%\rig-lookups\probe8.
# Finds out why round 7 missed, with Rig's honest User-Agent and no detours around a refusal:
#  M. MSI: the two boards whose list came back empty. Saves each raw list answer and prints every file address
#     in it, whatever its host, so we can see whether the board name or the file names were the problem.
#  G. Gigabyte: Gigabyte's own support pages on www.gigabyte.com. Reads robots.txt first and asks nothing it
#     disallows. For each board: the page's status, where it redirects, and the manual files it names. For the
#     first page that answers, also the site's own scripts, to find the address the Manual tab loads its list from.
#  H. The Internet Archive's index: one request with a long wait, to tell a slow day from a broken lookup.
# Stops asking a host that refuses (403, 429 or a bot check). One second between requests to each host.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File probe-manuals-8.ps1 -Boards validate-boards.json
param([Parameter(Mandatory = $true)][string]$Boards)
$ErrorActionPreference = 'Stop'
$D = Join-Path $env:USERPROFILE 'rig-lookups\probe8'
New-Item -ItemType Directory -Force -Path $D | Out-Null
$AGENT = 'Rig/1.0 (+https://rigpc.app)'
$refused = @{}; $sent = 0; $last = @{}

function Ask([string]$url, [string]$method = 'GET', [int]$timeout = 15000, [string]$accept = '') {
  $script:sent++
  $h = ([Uri]$url).Host
  if ($refused.ContainsKey($h)) { return @{ status = 'skip'; type = ''; body = ''; loc = ''; ms = 0 } }
  if ($last.ContainsKey($h)) { $wait = 1000 - ([DateTime]::UtcNow - $last[$h]).TotalMilliseconds; if ($wait -gt 0) { Start-Sleep -Milliseconds ([int]$wait) } }
  $last[$h] = [DateTime]::UtcNow
  $sw = [Diagnostics.Stopwatch]::StartNew()
  try {
    $r = [Net.HttpWebRequest]::Create($url)
    $r.Method = $method; $r.AllowAutoRedirect = $false; $r.Timeout = $timeout; $r.ReadWriteTimeout = $timeout
    $r.UserAgent = $AGENT
    if ($accept) { $r.Accept = $accept }
    $resp = $r.GetResponse(); $s = [int]$resp.StatusCode; $t = "$($resp.ContentType)"; $l = "$($resp.Headers['Location'])"; $body = ''
    if ($method -eq 'GET') { $sr = New-Object IO.StreamReader($resp.GetResponseStream()); $body = $sr.ReadToEnd(); $sr.Close() }
    $resp.Close()
    return @{ status = $s; type = $t; loc = $l; body = $body; ms = $sw.ElapsedMilliseconds }
  } catch [Net.WebException] {
    $resp = $_.Exception.Response
    if (-not $resp) { return @{ status = 'error'; type = "$($_.Exception.Status): $($_.Exception.Message)"; body = ''; loc = ''; ms = $sw.ElapsedMilliseconds } }
    $s = [int]$resp.StatusCode; $t = "$($resp.ContentType)"; $l = "$($resp.Headers['Location'])"; $hd = $resp.Headers; $resp.Close()
    if ($s -eq 403 -or $s -eq 429 -or $hd['cf-mitigated'] -or $hd['X-Iinfo']) { $refused[$h] = $s }
    return @{ status = $s; type = $t; loc = $l; body = ''; ms = $sw.ElapsedMilliseconds }
  }
}
# robots.txt rules for User-agent: * (or Rig), as a list of @{allow; path}.
function Rules([string]$text) {
  $rules = @(); $mine = $false
  foreach ($line in ($text -split "`n")) {
    $l = ($line -replace '#.*$', '').Trim(); if (-not $l) { continue }
    if ($l -match '^(?i)user-agent\s*:\s*(.+)$') { $ua = $matches[1].Trim(); $mine = ($ua -eq '*' -or $ua -match '(?i)^rig'); continue }
    if ($mine -and $l -match '^(?i)(allow|disallow)\s*:\s*(.*)$') { if ($matches[2].Trim()) { $rules += @{ allow = ($matches[1] -match '(?i)^allow'); path = $matches[2].Trim() } } }
  }
  return $rules
}
function Allowed($rules, [string]$path) {
  $best = $null
  foreach ($r in $rules) {
    $re = '^' + ([regex]::Escape($r.path) -replace '\\\*', '.*' -replace '\\\$$', '$')
    if ($path -match $re -and (-not $best -or $r.path.Length -gt $best.path.Length -or ($r.path.Length -eq $best.path.Length -and $r.allow))) { $best = $r }
  }
  return (-not $best) -or $best.allow
}
function Cut([string]$s, [int]$n) { if ($s.Length -le $n) { $s } else { $s.Substring(0, $n) + '...' } }
$raw = Get-Content $Boards -Raw | ConvertFrom-Json

# ----- M. MSI's list for the two boards it missed -----
'M. MSI: the raw list for the boards round 7 missed'
foreach ($slug in @('MAG-Z790-TOMAHAWK-WIFI', 'MAG-Z790-TOMAHAWK-WIFI-DDR4', 'PRO-B550M-VC-WIFI', 'PRO-B550M-VC-WIFI-ProSeries', 'Z370-A-PRO')) {
  $a = Ask "https://www.msi.cn/api/v1/product/support/panel?product=$([Uri]::EscapeDataString($slug))&type=manual" 'GET' 10000 'application/json'
  $a.body | Set-Content (Join-Path $D "msi-$slug.json") -Encoding UTF8
  $plain = "$($a.body)" -replace '\\/', '/'
  $code = if ($plain -match '"status"\s*:\s*\{\s*"code"\s*:\s*(\d+)') { $matches[1] } else { '?' }
  $title = if ($plain -match '"title"\s*:\s*"([^"]*)"') { $matches[1] } else { '' }
  $urls = @([regex]::Matches($plain, '"download_url"\s*:\s*"([^"]*)"') | ForEach-Object { $_.Groups[1].Value })
  $langs = @([regex]::Matches($plain, '"language_title"\s*:\s*"([^"]*)"') | ForEach-Object { $_.Groups[1].Value })
  '{0,-30} HTTP {1}, code {2}, title "{3}", {4} bytes, {5} files' -f $slug, $a.status, $code, $title, "$($a.body)".Length, $urls.Count
  for ($i = 0; $i -lt $urls.Count; $i++) { '    {0}  [{1}]' -f $urls[$i], $(if ($i -lt $langs.Count) { $langs[$i] } else { '' }) }
  if (-not $urls.Count) { '    body starts: ' + (Cut ($plain -replace '\s+', ' ') 300) }
}

# ----- G. Gigabyte's own support pages -----
''
'G. Gigabyte: www.gigabyte.com support pages'
$rb = Ask 'https://www.gigabyte.com/robots.txt' 'GET' 15000 'text/plain'
"robots.txt $($rb.status)"
$rules = @()
if ($rb.status -eq 200) { $rules = Rules $rb.body; $rules | ForEach-Object { '    {0}: {1}' -f $(if ($_.allow) { 'Allow' } else { 'Disallow' }), $_.path }; $rb.body | Set-Content (Join-Path $D 'gigabyte-robots.txt') -Encoding UTF8 }
$firstPage = ''
if ($rb.status -eq 200 -or $rb.status -eq 404) {
  foreach ($model in @($raw | Where-Object { $_.maker -eq 'Gigabyte' } | ForEach-Object { $_.model })) {
    $base = ($model -replace '\(\s*rev[^)]*\)', ' ').Trim() -replace '[^A-Za-z0-9]+', '-' -replace '^-+|-+$', ''
    $line = ''; $found = $false
    foreach ($slug in @($base, "$base-rev-10", "$base-rev-1x")) {
      $path = "/Motherboard/$slug/support"
      if (-not (Allowed $rules $path)) { $line += "$slug disallowed by robots; "; continue }
      $p = Ask "https://www.gigabyte.com$path" 'GET' 15000 'text/html'
      $line += "$slug $($p.status)"
      if ($p.loc) { $line += " -> $($p.loc)" }
      if ($p.status -eq 200) {
        $plain = $p.body -replace '\\/', '/'
        $manuals = @([regex]::Matches($plain, '(https?:)?//download1?\.gigabyte\.com/File(List|s)/Manual/[^"''<>\s?]+') | ForEach-Object { $_.Value } | Select-Object -Unique)
        $line += ", $($p.body.Length) chars, $($manuals.Count) manual files"
        foreach ($m in $manuals) { $line += "`n      $m" }
        if (-not $firstPage) { $firstPage = $p.body; $p.body | Set-Content (Join-Path $D "gigabyte-$slug.html") -Encoding UTF8 }
        $found = $true; break
      }
      $line += '; '
      if ('skip' -eq "$($p.status)") { break }
    }
    '{0,-24} {1}' -f $model, $line
  }
}
if ($firstPage) {
  ''
  'Where the Manual tab gets its list (from the first page that answered and its own scripts):'
  $plain = $firstPage -replace '\\/', '/'
  $hints = @([regex]::Matches($plain, '["''](/[A-Za-z]*(Ajax|api|Api|API|Support|support)[A-Za-z0-9/_\-]*)["'']') | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique)
  '  in the page: ' + $(if ($hints.Count) { ($hints | Select-Object -First 30) -join ' ' } else { 'none' })
  $scripts = @([regex]::Matches($firstPage, '<script[^>]+src=["'']([^"'']+)["'']') | ForEach-Object { $_.Groups[1].Value } |
    Where-Object { $_ -match '^/(?!/)' -or $_ -match '^https://(www|static)\.gigabyte\.com/' } | Select-Object -Unique)
  '  scripts on the site: ' + $scripts.Count
  $n = 0
  foreach ($s in $scripts) {
    if ($n -ge 8) { break }
    $u = if ($s -match '^/') { "https://www.gigabyte.com$s" } else { $s }
    $pathOnly = ([Uri]$u).AbsolutePath
    if (([Uri]$u).Host -eq 'www.gigabyte.com' -and -not (Allowed $rules $pathOnly)) { "  $u disallowed by robots"; continue }
    $j = Ask $u 'GET' 15000 '*/*'; $n++
    $text = "$($j.body)"
    $hits = @([regex]::Matches($text, '.{0,90}(Manual|manual).{0,90}') | ForEach-Object { $_.Value } | Where-Object { $_ -match '(?i)ajax|api|url|fetch|get|post|/Support' } | Select-Object -First 6)
    '  {0} {1}, {2} chars, {3} lines that name a manual and an address' -f $u, $j.status, $text.Length, $hits.Count
    foreach ($h in $hits) { '      ' + ($h -replace '\s+', ' ') }
  }
}

# ----- H. The Internet Archive's index, once, with a long wait -----
''
'H. The Archive''s index, one request, 60 s wait'
$q = 'https://web.archive.org/cdx/search/cdx?url=download.gigabyte.com/FileList/Manual/mb_manual_b650&matchType=prefix&fl=original,timestamp&filter=statuscode:200&collapse=urlkey&limit=50'
$a = Ask $q 'GET' 60000 'text/plain'
'{0} in {1} ms, {2}, {3} rows' -f $a.status, $a.ms, $a.type, @("$($a.body)" -split "`n" | Where-Object { $_.Trim() }).Count
@("$($a.body)" -split "`n" | Where-Object { $_.Trim() } | Select-Object -First 8) | ForEach-Object { '    ' + $_ }

''
'Requests sent: {0}. Hosts that refused: {1}' -f $sent, $(if ($refused.Count) { ($refused.GetEnumerator() | ForEach-Object { "$($_.Key) $($_.Value)" }) -join ', ' } else { 'none' })
