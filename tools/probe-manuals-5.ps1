# Rig manual-source check, round 5. Read-only, plain requests, writes only to %USERPROFILE%\rig-lookups\probe5.
# Asks whether the Internet Archive's saved copies of the makers' own download folders can stand in where the makers'
# sites can't be asked for a list:
#  A. Reads the Archive's index of every file it has saved from MSI's and Gigabyte's manual folders (one request per
#     folder, after checking web.archive.org's robots.txt allows it).
#  B. For each board in validate-boards.json (and older MSI boards), picks the English manual from that index the way
#     Rig would, then asks the maker's own host whether the file is still there (one HEAD), and only when it isn't,
#     whether the Archive's copy is (one HEAD).
#  C. For older MSI boards whose manuals are named by board code, reads the Archive's saved copy of MSI's own support
#     list for that board and checks the manual it names the same way.
# One second between requests to the Archive. Stops asking a host that refuses (403, 429 or a bot check).
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File probe-manuals-5.ps1 -Boards validate-boards.json
param([Parameter(Mandatory = $true)][string]$Boards)
$ErrorActionPreference = 'Stop'
$D = Join-Path $env:USERPROFILE 'rig-lookups\probe5'
New-Item -ItemType Directory -Force -Path $D | Out-Null
$refused = @{}; $sent = 0

function Ask([string]$url, [string]$method = 'HEAD', [int]$timeout = 20000) {
  $script:sent++
  $h = ([Uri]$url).Host
  if ($refused.ContainsKey($h)) { return @{ status = 'skip'; type = ''; body = '' } }
  if ($h -eq 'web.archive.org') { Start-Sleep -Milliseconds 1000 }
  try {
    $r = [Net.HttpWebRequest]::Create($url)
    $r.Method = $method; $r.AllowAutoRedirect = $false; $r.Timeout = $timeout; $r.ReadWriteTimeout = $timeout
    $r.UserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Rig'
    $resp = $r.GetResponse(); $s = [int]$resp.StatusCode; $t = "$($resp.ContentType)"; $l = "$($resp.Headers['Location'])"; $body = ''
    if ($method -eq 'GET') { $sr = New-Object IO.StreamReader($resp.GetResponseStream()); $body = $sr.ReadToEnd(); $sr.Close() }
    $resp.Close()
    return @{ status = $s; type = $t; loc = $l; body = $body }
  } catch [Net.WebException] {
    $resp = $_.Exception.Response
    if (-not $resp) { return @{ status = 'error'; type = "$($_.Exception.Message)"; body = '' } }
    $s = [int]$resp.StatusCode; $t = "$($resp.ContentType)"; $l = "$($resp.Headers['Location'])"; $hd = $resp.Headers; $resp.Close()
    if ($s -eq 403 -or $s -eq 429 -or $hd['cf-mitigated'] -or $hd['X-Iinfo']) { $refused[$h] = $s }
    return @{ status = $s; type = $t; loc = $l; body = '' }
  }
}
function IsPdf($a) { ($a.status -eq 200 -or $a.status -eq 206) -and $a.type -match 'pdf|octet' }

# ----- robots.txt for the Archive -----
$robots = Ask 'https://web.archive.org/robots.txt' 'GET'
$disallowed = @()
if ($robots.status -eq 200) {
  $all = $false
  foreach ($line in ($robots.body -split "`n")) {
    $l = $line.Trim()
    if ($l -match '^(?i)user-agent:\s*(.+)$') { $all = $matches[1].Trim() -eq '*' }
    elseif ($all -and $l -match '^(?i)disallow:\s*(\S+)') { $disallowed += $matches[1] }
  }
}
"web.archive.org robots.txt {0}; disallowed for everyone: {1}" -f $robots.status, ($(if ($disallowed) { $disallowed -join ' ' } else { 'nothing' }))
if (($disallowed | Where-Object { '/cdx/search/cdx'.StartsWith($_) -or '/web/'.StartsWith($_) })) { 'The Archive asks robots not to use its index or copies. Stopping.'; exit 0 }

# ----- A. The Archive's index of each folder -----
''
'A. Files the Archive has saved from each folder'
$folders = @(
  @{ maker = 'MSI'; prefix = 'download-2.msi.com/archive/mnu_exe/mb/' },
  @{ maker = 'MSI'; prefix = 'download.msi.com/archive/mnu_exe/mb/' },
  @{ maker = 'Gigabyte'; prefix = 'download.gigabyte.com/FileList/Manual/mb_manual_' },
  @{ maker = 'Gigabyte'; prefix = 'download1.gigabyte.com/FileList/Manual/mb_manual_' }
)
$index = @{ MSI = @{}; Gigabyte = @{} }
foreach ($f in $folders) {
  $q = "https://web.archive.org/cdx/search/cdx?url=$([Uri]::EscapeDataString($f.prefix))&matchType=prefix&fl=original,timestamp&filter=statuscode:200"
  $a = Ask $q 'GET' 180000
  $n = 0
  if ($a.status -eq 200 -and $a.body) {
    foreach ($line in ($a.body -split "`n")) {
      $r = @($line.Trim() -split ' ')
      if ($r.Count -lt 2) { continue }
      $orig = $r[0]; $ts = $r[1]
      $name = [Uri]::UnescapeDataString((($orig -split '\?')[0] -split '/')[-1])
      if ($name -notmatch '\.pdf$') { continue }
      $key = $name.ToLowerInvariant()
      $old = $index[$f.maker][$key]
      if (-not $old -or $ts -gt $old.ts) { $index[$f.maker][$key] = @{ name = $name; ts = $ts; orig = ($orig -replace '^http:', 'https:' -replace ':80/', '/') } }
      $n++
    }
  }
  '{0,-9} {1,-52} {2} {3} saved copies' -f $f.maker, $f.prefix, $a.status, $n
}
'Distinct PDF names: MSI {0}, Gigabyte {1}' -f $index.MSI.Count, $index.Gigabyte.Count
$index.MSI.Values | ForEach-Object { $_.name } | Sort-Object | Set-Content (Join-Path $D 'msi-names.txt') -Encoding UTF8
$index.Gigabyte.Values | ForEach-Object { $_.name } | Sort-Object | Set-Content (Join-Path $D 'gigabyte-names.txt') -Encoding UTF8

# ----- Picking a board's file from a list of names -----
function Alnum([string]$s) { ($s.ToUpperInvariant() -replace '[^A-Z0-9]', '') }
function MsiPick([string]$model, [string]$code) {
  $full = Alnum $model
  $keys = @($full, (Alnum ($model -replace '^(?i)(MAG|MPG|MEG)\s+', ''))) | Select-Object -Unique
  $best = $null
  foreach ($e in $index.MSI.Values) {
    $base = ($e.name -replace '(?i)\.pdf$', '') -replace '(?i)_(English|ENG|EN)(_.*)?$', ''
    $score = 0
    if ($code -and $base -match "^(?i)E$code(v[\d.]+)?$") { $score = 3 }
    else {
      $tokens = @($base -split '_' | Where-Object { $_ })
      $forms = @(Alnum $base) + @(Alnum $tokens[0]) + @($tokens | Select-Object -Skip 1 | ForEach-Object { (Alnum $tokens[0]) + (Alnum $_) })
      if ($forms | Where-Object { $keys -contains $_ }) { $score = if ((Alnum $base) -eq $full) { 3 } else { 2 } }
    }
    if ($score -and $e.name -match '(?i)_(chinese|japanese|korean|cht|chs|jp|kr|sc|tc)\b') { $score = 0 }
    if ($score -and (-not $best -or $score -gt $best.score -or ($score -eq $best.score -and $e.ts -gt $best.ts))) { $best = @{ score = $score; name = $e.name; ts = $e.ts; orig = $e.orig } }
  }
  return $best
}
function GbShort([string]$s) { ($s -replace 'wifi7', 'wf7' -replace 'wifi', 'wf' -replace 'gaming-x', 'gx') }
function GbPick([string]$model) {
  $slug = ($model -replace '\(\s*rev[^)]*\)', ' ').ToLowerInvariant().Trim() -replace '[^a-z0-9]+', '-' -replace '^-+|-+$', ''
  $best = $null
  foreach ($e in $index.Gigabyte.Values) {
    if ($e.name -notmatch '^(?i)mb_manual_(.+)\.pdf$') { continue }
    $tokens = @($matches[1].ToLowerInvariant() -split '_')
    if ($tokens -notcontains 'e') { continue }
    $first = $tokens[0]; $score = 0
    if ($first -eq $slug) { $score = 4 }
    elseif ((GbShort $first) -eq (GbShort $slug)) { $score = 3 }
    elseif ($first -match '^(.+)-series$' -and ($slug -eq $matches[1] -or $slug.StartsWith("$($matches[1])-"))) { $score = 2 }
    else {
      # Combined manuals: mb_manual_h610m-s2h_h_s2_v2_1003_e.pdf also covers H610M H and H610M S2 V2.
      $chip = ($first -split '-')[0]
      $extra = @($tokens | Select-Object -Skip 1 | Where-Object { $_ -notmatch '^(\d+|e|n|c|sc|tc|j|k)$' })
      for ($i = 0; $i -lt $extra.Count -and -not $score; $i++) {
        $one = "$chip-$($extra[$i])"
        $rest = "$chip-" + ((@($extra | Select-Object -Skip $i)) -join '-')
        if ($one -eq $slug -or $rest -eq $slug) { $score = 1 }
      }
    }
    if (-not $score) { continue }
    $revTok = @($tokens | Where-Object { $_ -match '^\d{4}$' }) | Select-Object -First 1
    $rev = if ($revTok) { [int]$revTok } else { 0 }
    if (-not $best -or $score -gt $best.score -or ($score -eq $best.score -and ($rev -gt $best.rev -or ($rev -eq $best.rev -and $e.ts -gt $best.ts)))) {
      $best = @{ score = $score; rev = $rev; name = $e.name; ts = $e.ts; orig = $e.orig }
    }
  }
  return $best
}
function Check($pick) {
  $live = Ask $pick.orig
  if ($live.status -eq 301 -or $live.status -eq 302) { if ($live.loc -match '^https://download1?\.gigabyte\.com/') { $live = Ask $live.loc } }
  if (IsPdf $live) { return @{ where = 'maker'; url = $pick.orig; status = $live.status } }
  $copy = "https://web.archive.org/web/$($pick.ts)id_/$($pick.orig)"
  $arch = Ask $copy
  if (($arch.status -eq 301 -or $arch.status -eq 302) -and $arch.loc -match '^https://web\.archive\.org/web/\d+id_/') { $arch = Ask $arch.loc }
  if (IsPdf $arch) { return @{ where = 'archive'; url = $copy; status = "maker $($live.status)" } }
  return @{ where = ''; url = ''; status = "maker $($live.status), archive $($arch.status)" }
}

# ----- B. Each board -----
''
'B. Each board: the file the index points to, and where it can be fetched now'
$raw = Get-Content $Boards -Raw | ConvertFrom-Json
$list = @($raw | Where-Object { $_.maker -in 'MSI', 'Gigabyte' })
$older = @(
  @{ maker = 'MSI'; model = 'Z370-A PRO'; code = '7B48'; slug = 'Z370-A-PRO' },
  @{ maker = 'MSI'; model = 'B350 TOMAHAWK'; code = '7A34'; slug = 'B350-TOMAHAWK' },
  @{ maker = 'MSI'; model = 'Z390-A PRO'; code = ''; slug = 'Z390-A-PRO' },
  @{ maker = 'MSI'; model = 'B450 TOMAHAWK'; code = ''; slug = 'B450-TOMAHAWK' },
  @{ maker = 'MSI'; model = 'X470 GAMING PLUS'; code = ''; slug = 'X470-GAMING-PLUS' },
  @{ maker = 'MSI'; model = 'H310M PRO-VDH'; code = ''; slug = 'H310M-PRO-VDH' },
  @{ maker = 'MSI'; model = 'B360M MORTAR'; code = ''; slug = 'B360M-MORTAR' },
  @{ maker = 'MSI'; model = 'Z270 GAMING PRO CARBON'; code = ''; slug = 'Z270-GAMING-PRO-CARBON' }
)
$all = @($list | ForEach-Object { @{ maker = $_.maker; model = $_.model; code = ''; slug = '' } }) + $older
$out = @()
foreach ($b in $all) {
  $pick = if ($b.maker -eq 'MSI') { MsiPick $b.model $b.code } else { GbPick $b.model }
  $res = if ($pick) { Check $pick } else { @{ where = ''; url = ''; status = 'not in index' } }
  $out += [pscustomobject]@{ part = 'B'; maker = $b.maker; model = $b.model; file = $pick.name; where = $res.where; url = $res.url; note = $res.status }
  '{0,-9} {1,-28} {2,-8} {3}  {4}' -f $b.maker, $b.model, $(if ($res.where) { $res.where } else { 'none' }), $(if ($pick) { $pick.name } else { '-' }), $res.status
}

# ----- C. Older MSI boards: the Archive's copy of MSI's own support list -----
''
'C. Older MSI boards: saved copies of MSI support lists'
foreach ($b in $older) {
  $want = "www.msi.com/api/v1/product/support/panel?product=$($b.slug)&type=manual"
  $q = "https://web.archive.org/cdx/search/cdx?url=$([Uri]::EscapeDataString($want))&fl=original,timestamp&filter=statuscode:200&limit=-1"
  $a = Ask $q 'GET' 60000
  $snap = $null
  if ($a.status -eq 200 -and $a.body.Trim()) { $snap = @(($a.body.Trim() -split "`n")[-1].Trim() -split ' ') }
  if (-not $snap) {
    $want = "www.msi.com/Motherboard/$($b.slug)/support"
    $q = "https://web.archive.org/cdx/search/cdx?url=$([Uri]::EscapeDataString($want))&fl=original,timestamp&filter=statuscode:200&limit=-1"
    $a = Ask $q 'GET' 60000
    if ($a.status -eq 200 -and $a.body.Trim()) { $snap = @(($a.body.Trim() -split "`n")[-1].Trim() -split ' ') }
  }
  if (-not $snap) { '{0,-24} no saved support list' -f $b.model; $out += [pscustomobject]@{ part = 'C'; maker = 'MSI'; model = $b.model; where = ''; note = 'no saved list' }; continue }
  $page = Ask "https://web.archive.org/web/$($snap[1])id_/$($snap[0])" 'GET' 60000
  $pdfs = @([regex]::Matches($page.body, '(?:https?:)?(?:\\?/){2}download[-\w]*\.msi\.com(?:\\?/)[^"''\s<>]+?\.pdf') | ForEach-Object { ($_.Value -replace '\\/', '/') -replace '^//', 'https://' } | Select-Object -Unique)
  $manual = $pdfs | Where-Object { $_ -match '/mnu_exe/' } | Select-Object -First 1
  $res = if ($manual) {
    $name = ($manual -split '/')[-1]
    $hit = $index.MSI[$name.ToLowerInvariant()]
    Check (@{ orig = ($manual -replace '^http:', 'https:'); ts = $(if ($hit) { $hit.ts } else { $snap[1] }) })
  } else { @{ where = ''; status = "saved $($snap[1]), $($pdfs.Count) PDF links, no manual" } }
  $out += [pscustomobject]@{ part = 'C'; maker = 'MSI'; model = $b.model; file = $manual; where = $res.where; url = $res.url; note = $res.status }
  '{0,-24} saved {1}, {2} PDF links: {3} {4}  {5}' -f $b.model, $snap[1], $pdfs.Count, $(if ($res.where) { $res.where } else { 'none' }), $manual, $res.status
}

[IO.File]::WriteAllText((Join-Path $D 'probe5.json'), ($out | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding($false)))
''
'Hits (maker = on the maker''s own host now, archive = only the Archive''s copy):'
$out | Group-Object part, maker | ForEach-Object {
  $g = $_.Group
  '{0,-14} maker {1}, archive {2}, none {3} of {4}' -f $_.Name, @($g | Where-Object where -eq 'maker').Count, @($g | Where-Object where -eq 'archive').Count, @($g | Where-Object { -not $_.where }).Count, $g.Count
}
"Requests sent: $sent. Hosts that refused: $(($refused.GetEnumerator() | ForEach-Object { "$($_.Key) $($_.Value)" }) -join ', ')"
