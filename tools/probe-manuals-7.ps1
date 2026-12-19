# Rig manual-source check, round 7. Read-only, plain requests, writes only to %USERPROFILE%\rig-lookups\probe7.
# Measures the lookups Rig's server now makes, the way the server makes them, with the User-Agent it now sends:
#  0. Whether each host still answers with Rig's User-Agent, and what www.msi.cn's robots.txt says about /api/.
#  A. MSI: MSI's own list of the board's manuals on www.msi.cn (one request), the English file picked the way the
#     server picks it, one HEAD on download-2.msi.com, then the file itself: a PDF, or a zip with the PDF inside.
#  B. ASUS: ASUS's list, the user's manual picked the way the server now picks it (shared RAID guides passed over),
#     one HEAD per file tried.
#  C. Gigabyte: the Internet Archive's index of Gigabyte's manual folders for the board's chipset, with Rig's
#     User-Agent (round 6's index requests had none and got 400), then the maker's host or the Archive's copy.
# One second between requests to the Archive. Stops asking a host that refuses (403, 429 or a bot check).
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File probe-manuals-7.ps1 -Boards validate-boards.json
param([Parameter(Mandatory = $true)][string]$Boards)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
$D = Join-Path $env:USERPROFILE 'rig-lookups\probe7'
New-Item -ItemType Directory -Force -Path $D | Out-Null
$AGENT = 'Rig/1.0 (+https://rigpc.app)'
$refused = @{}; $sent = 0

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
function Starts([byte[]]$b, [int[]]$magic) { if (-not $b -or $b.Length -lt $magic.Length) { return $false }; for ($i = 0; $i -lt $magic.Length; $i++) { if ($b[$i] -ne $magic[$i]) { return $false } }; return $true }
$PDF = @(0x25, 0x50, 0x44, 0x46); $ZIP = @(0x50, 0x4B, 0x03, 0x04)
# The PDF in a file: the file itself, or the biggest .pdf in a zip. Returns its size, or a reason.
function PdfIn([byte[]]$b) {
  if (Starts $b $PDF) { return @{ ok = $true; bytes = $b.Length; inner = '' } }
  if (-not (Starts $b $ZIP)) { return @{ ok = $false; why = 'neither a PDF nor a zip' } }
  $zip = New-Object IO.Compression.ZipArchive((New-Object IO.MemoryStream(, $b)), [IO.Compression.ZipArchiveMode]::Read)
  $e = @($zip.Entries | Where-Object { $_.FullName -match '(?i)\.pdf$' -and $_.FullName -notmatch '__MACOSX/' } | Sort-Object Length -Descending) | Select-Object -First 1
  if (-not $e) { return @{ ok = $false; why = "zip with no PDF: $(@($zip.Entries | ForEach-Object { $_.FullName }) -join ', ')" } }
  $s = $e.Open(); $ms = New-Object IO.MemoryStream; $s.CopyTo($ms); $s.Close(); $pdf = $ms.ToArray()
  if (-not (Starts $pdf $PDF)) { return @{ ok = $false; why = "$($e.FullName) isn't a PDF" } }
  return @{ ok = $true; bytes = $pdf.Length; inner = $e.FullName }
}
# Each object in a JSON text that holds an address matching $re, with the object's text as "about" (the server walks
# the parsed JSON; the object around the address is the same words).
function FilesIn([string]$text, [string]$re) {
  $plain = $text -replace '\\/', '/'
  $out = @(); $seen = @{}
  foreach ($m in [regex]::Matches($plain, $re)) {
    $u = $m.Value -replace '^//', 'https://'
    if ($seen.ContainsKey($u)) { continue }; $seen[$u] = 1
    $open = $plain.LastIndexOf('{', $m.Index); $close = $plain.IndexOf('}', $m.Index)
    $about = if ($open -ge 0 -and $close -gt $open) { $plain.Substring($open, $close - $open + 1) } else { '' }
    $out += @{ url = $u; about = ($about -replace '"[a-z_]*url"\s*:\s*"[^"]*"', '') }
  }
  return $out
}
function Alnum([string]$s) { ($s.ToUpperInvariant() -replace '[^A-Z0-9]', '') }

# ----- 0. Hosts with Rig's User-Agent, and www.msi.cn's robots.txt -----
'0. Hosts with Rig''s User-Agent ({0})' -f $AGENT
foreach ($u in @(
  'https://download-2.msi.com/archive/mnu_exe/mb/B760MMORTAR_WIFI_MAXWIFI.pdf',
  'https://download.gigabyte.com/FileList/Manual/mb_manual_z790-ud-series_1206_e.pdf',
  'https://dlcdnets.asus.com/pub/ASUS/mb/LGA1700/PRIME_B760M-A_WIFI/E21693_PRIME_B760M-A_WIFI_UM_WEB.pdf',
  'https://download.asrock.com/Manual/B650M%20PG%20Riptide.pdf',
  'https://web.archive.org/robots.txt'
)) { $a = Ask $u; '{0,-5} {1,-40} {2}' -f $a.status, $a.type, $u }
$robots = Ask 'https://www.msi.cn/robots.txt' 'GET'
'www.msi.cn robots.txt {0}:' -f $robots.status
$group = $false
foreach ($line in ($robots.body -split "`n")) {
  $l = $line.Trim()
  if ($l -match '^(?i)user-agent:\s*(.+)$') { $group = $matches[1].Trim() -eq '*'; continue }
  if ($group -and $l -match '^(?i)(dis)?allow:') { "    $l" }
}

# ----- A. MSI's own list -----
''
'A. MSI: MSI''s list on www.msi.cn, the file picked, download-2.msi.com'
function MsiScore($f) {
  $name = ($f.url -split '/')[-1]
  $english = ($f.about -match '(?i)\benglish\b') -or ($name -match '(?i)_(english|en)\.(pdf|zip)$')
  $other = (-not $english) -and (($f.about -match '(?i)\b(asia|europe|euro|chinese|simplified|traditional|japanese|korean|french|german|spanish|italian|russian|polish|portuguese|turkish|czech|dutch|arabic|thai|vietnamese|indonesian|hungarian|ukrainian)\b') -or ($name -match '(?i)_(asia|euro|eu|sc|tc|cn|tw|jp|kr|ru|de|fr|es|it|pl|pt|tr)\b') -or ($name -match '(?i)^M[0-9A-Z]{4,5}v'))
  $s = 4
  if ($english) { $s += 4 }
  if ($name -match '(?i)^E[0-9A-Z]{4,5}v\d') { $s += 2 }
  if ($other) { $s -= 6 }
  if ("$($f.about) $name" -match '(?i)quick|\bqig\b|bios|driver|raid|declaration|release\s*note') { $s -= 3 }
  return $s
}
function MsiVersion($f) {
  if ($f.url -match '(?i)v(\d+)\.(\d+)') { return [int]$matches[1] * 100 + [int]$matches[2] }
  if ($f.about -match '"download_version"\s*:\s*"(\d{1,2})\.(\d{1,2})"') { return [int]$matches[1] * 100 + [int]$matches[2] }
  return 0
}
$raw = Get-Content $Boards -Raw | ConvertFrom-Json
$msi = @($raw | Where-Object { $_.maker -eq 'MSI' } | ForEach-Object { $_.model }) + @(
  'B350 TOMAHAWK', 'Z390-A PRO', 'B450 TOMAHAWK', 'X470 GAMING PLUS', 'H310M PRO-VDH', 'B360M MORTAR', 'Z270 GAMING PRO CARBON')
$out = @(); $hitsA = 0
foreach ($model in $msi) {
  $sw = [Diagnostics.Stopwatch]::StartNew(); $asked = 0
  $slug = ($model -replace '^(?i)msi\s+', '') -replace '[^A-Za-z0-9+]+', '-' -replace '^-+|-+$', ''
  $list = "https://www.msi.cn/api/v1/product/support/panel?product=$([Uri]::EscapeDataString($slug))&type=manual"
  $a = Ask $list 'GET' 8000 'application/json'; $asked++
  $note = "list $($a.status)"; $got = ''; $file = ''
  if ($a.status -eq 200) {
    $files = @(FilesIn $a.body '(https?:)?//download(-2)?\.msi\.(cn|com)/archive/mnu_exe/([a-z0-9_-]+/)?[A-Za-z0-9._+-]+\.(pdf|zip)')
    $ranked = @($files | ForEach-Object { @{ f = $_; s = (MsiScore $_); v = (MsiVersion $_) } } | Where-Object { $_.s -gt 0 } |
      Sort-Object @{ e = { $_.s }; Descending = $true }, @{ e = { $_.v }; Descending = $true } | Select-Object -First 2)
    $note += ", $($files.Count) files"
    foreach ($r in $ranked) {
      $path = ($r.f.url -replace '^https?://[^/]+/archive/mnu_exe/', '')
      $at = "https://download-2.msi.com/archive/mnu_exe/$path"; $file = $path
      $h = Ask $at 'HEAD' 4000 'application/pdf, application/zip'; $asked++
      $note += ", $path HEAD $($h.status) $($h.type)"
      if ($h.status -eq 200 -and $h.type -match '(?i)pdf|zip') {
        $g = Ask $at 'GET' 60000 'application/pdf, application/zip' -Bytes; $asked++
        $p = PdfIn $g.body
        if ($p.ok) { $got = $at; $note += $(if ($p.inner) { ", zip holds $($p.inner) ($($p.bytes) bytes)" } else { ", PDF $($p.bytes) bytes" }) } else { $note += ", $($p.why)" }
        break
      }
    }
    if (-not $ranked.Count) { $note += ', no English manual in the list' }
  }
  if ($got) { $hitsA++ }
  $out += [pscustomobject]@{ part = 'A'; maker = 'MSI'; model = $model; url = $got; file = $file; requests = $asked; ms = $sw.ElapsedMilliseconds; note = $note }
  '{0,-28} {1,-5} {2,5} ms, {3} requests  {4}' -f $model, $(if ($got) { 'HIT' } else { 'miss' }), $sw.ElapsedMilliseconds, $asked, $note
}
$a = Ask 'https://www.msi.cn/api/v1/product/support/panel?product=Z370-A-PRO&type=manual' 'GET' 8000 'application/json'
$a.body | Set-Content (Join-Path $D 'msi-list-Z370-A-PRO.json') -Encoding UTF8

# ----- B. ASUS's list -----
''
'B. ASUS: ASUS''s list, the user''s manual picked the way the server now picks it'
function AsusScore($f, [string]$model) {
  $name = [Uri]::UnescapeDataString(($f.url -split '/')[-1])
  $words = "$($f.about) $($name -replace '[_-]', ' ')"
  $english = $f.about -match '(?i)\benglish\b'
  $manual = $name -match '(?i)_[UE]M(_[A-Z0-9]+)*\.pdf$'
  $shared = "$words $($f.url)" -match '(?i)raid|configuration\s*guide|/13MANUAL/'
  $lettered = ($name -match '(?i)^[A-Z]\d{3,6}_') -and $manual -and -not $shared
  $s = 0
  if ($lettered -and (($name -match '(?i)^E') -or $english)) { $s = 10 }
  if (($words -match "(?i)user'?s?\s*(manual|guide)|\bum\b") -or $manual) { $s += 4 }
  if ($name -match '(?i)_[UE]M(_V\d+)?_WEB\.pdf$') { $s += 1 }
  if ($english) { $s += 2 }
  if ($name -match '(?i)^E\d{3,6}_') { $s += 2 }
  $foreign = (-not $english) -and (($f.about -match '(?i)\b(chinese|simplified|traditional|japanese|korean|french|german|spanish|italian|russian|polish|portuguese|turkish|czech|dutch|arabic|thai|vietnamese|indonesian|hungarian|ukrainian|swedish)\b') -or ($name -match '(?i)_(cn|sc|tc|tw|jp|ja|kr|ko|fr|de|es|it|ru|pl|pt|tr|cz|nl|ar|th|vn|id|hu|ua)(_|\.pdf$)') -or ($name -match '(?i)^[A-DFH-Z]\d{3,6}_'))
  $bare = ($model -replace '^(?i)asus(tek)?\s+', '') -replace '\s*\([^)]*\)\s*$', ''
  if ((-not $foreign) -and (Alnum $name).Contains((Alnum $bare))) { $s += 3 }
  if ($foreign) { $s -= 6 }
  if (-not $english -and $name -match '(?i)^G\d{3,6}_') { $s -= 1 }
  if ($words -match '(?i)quick\s*(start|installation)|\bq[si]g\b|bios\s*(manual|guide)|declaration|compliance|release\s*note|ce\s*doc') { $s -= 3 }
  if ($shared) { $s -= 12 }
  return $s
}
$hitsB = 0
foreach ($model in @($raw | Where-Object { $_.maker -eq 'ASUS' } | ForEach-Object { $_.model })) {
  $sw = [Diagnostics.Stopwatch]::StartNew(); $asked = 0
  $list = "https://www.asus.com/support/api/product.asmx/GetPDManual?website=global&model=$([Uri]::EscapeDataString($model))&pdhashedid=&systemCode=asus"
  $a = Ask $list 'GET' 8000 'application/json'; $asked++
  $note = "list $($a.status)"; $got = ''
  if ($a.status -eq 200) {
    $files = @(FilesIn $a.body '(https?:)?//dlcdnets\.asus\.com/pub/[^"''<>\\?]+?\.pdf')
    $ranked = @($files | ForEach-Object { @{ f = $_; s = (AsusScore $_ $model) } } | Where-Object { $_.s -gt 0 } | Sort-Object @{ e = { $_.s }; Descending = $true } | Select-Object -First 3)
    $note += ", $($files.Count) files"
    foreach ($r in $ranked) {
      $u = 'https://dlcdnets.asus.com' + ([Uri]$r.f.url).AbsolutePath
      $h = Ask $u 'HEAD' 4000 'application/pdf'; $asked++
      if ($h.status -eq 200 -and $h.type -match '(?i)pdf') { $got = $u; break }
      $note += ", $(($u -split '/')[-1]) $($h.status)"
    }
    if (-not $ranked.Count) { $note += ', no user''s manual in the list' }
  }
  if ($got) { $hitsB++; $note += ", $(($got -split '/')[-1])" }
  $out += [pscustomobject]@{ part = 'B'; maker = 'ASUS'; model = $model; url = $got; file = ''; requests = $asked; ms = $sw.ElapsedMilliseconds; note = $note }
  '{0,-32} {1,-5} {2,5} ms, {3} requests  {4}' -f $model, $(if ($got) { 'HIT' } else { 'miss' }), $sw.ElapsedMilliseconds, $asked, $note
}

# ----- C. Gigabyte by the Archive's index, with Rig's User-Agent -----
''
'C. Gigabyte: the Archive''s index of the board''s chipset, then the maker''s host or the Archive''s copy'
function GbShort([string]$s) { ($s -replace 'wifi7', 'wf7' -replace 'wifi', 'wf' -replace 'gaming-x', 'gx') }
$hitsC = 0
foreach ($model in @($raw | Where-Object { $_.maker -eq 'Gigabyte' } | ForEach-Object { $_.model })) {
  $sw = [Diagnostics.Stopwatch]::StartNew(); $asked = 0
  $slug = ($model -replace '\(\s*rev[^)]*\)', ' ').ToLowerInvariant().Trim() -replace '[^a-z0-9]+', '-' -replace '^-+|-+$', ''
  $chip = ($slug -split '-')[0]
  $best = $null; $note = ''
  foreach ($prefix in @("download.gigabyte.com/FileList/Manual/mb_manual_$chip", "download1.gigabyte.com/Files/Manual/mb_manual_$chip")) {
    $q = "https://web.archive.org/cdx/search/cdx?url=$([Uri]::EscapeDataString($prefix))&matchType=prefix&fl=original,timestamp&filter=statuscode:200&collapse=urlkey&limit=5000"
    $a = Ask $q 'GET' 8000 'text/plain'; $asked++
    $rows = 0
    if ($a.status -eq 200) {
      foreach ($line in ($a.body -split "`n")) {
        $r = @($line.Trim() -split ' '); if ($r.Count -lt 2) { continue }; $rows++
        $orig = ($r[0] -replace '^http:', 'https:' -replace ':80/', '/' -replace ':443/', '/'); $ts = $r[1]
        $name = [Uri]::UnescapeDataString((($orig -split '\?')[0] -split '/')[-1])
        if ($name -notmatch '^(?i)mb_manual_(.+)\.pdf$') { continue }
        $tokens = @($matches[1].ToLowerInvariant() -split '_'); if ($tokens -notcontains 'e') { continue }
        $first = $tokens[0]; $score = 0
        if ($first -eq $slug) { $score = 4 } elseif ((GbShort $first) -eq (GbShort $slug)) { $score = 3 }
        elseif ($first -match '^(.+)-series$' -and ($slug -eq $matches[1] -or $slug.StartsWith("$($matches[1])-"))) { $score = 2 }
        else {
          $extra = @($tokens | Select-Object -Skip 1 | Where-Object { $_ -notmatch '^(\d+|e|n|c|sc|tc|j|k)$' })
          for ($i = 0; $i -lt $extra.Count -and -not $score; $i++) { if ("$chip-$($extra[$i])" -eq $slug -or ("$chip-" + ((@($extra | Select-Object -Skip $i)) -join '-')) -eq $slug) { $score = 1 } }
        }
        if (-not $score) { continue }
        $revTok = @($tokens | Where-Object { $_ -match '^\d{4}$' }) | Select-Object -First 1; $rev = if ($revTok) { [int]$revTok } else { 0 }
        if (-not $best -or $score -gt $best.score -or ($score -eq $best.score -and ($rev -gt $best.rev -or ($rev -eq $best.rev -and $ts -gt $best.ts)))) { $best = @{ score = $score; rev = $rev; name = $name; ts = $ts; orig = ($orig -split '\?')[0] } }
      }
    }
    $note += "index $($a.status) $rows rows; "
  }
  $got = ''; $where = ''
  if ($best) {
    $live = Ask $best.orig 'HEAD' 4000 'application/pdf'; $asked++
    if (($live.status -eq 301 -or $live.status -eq 302) -and $live.loc -match '^https://download1?\.gigabyte\.com/') { $live = Ask $live.loc 'HEAD' 4000 'application/pdf'; $asked++ }
    if ($live.status -eq 200 -and $live.type -match '(?i)pdf') { $got = $best.orig; $where = 'maker' }
    else {
      $copy = "https://web.archive.org/web/$($best.ts)id_/$($best.orig)"
      $arch = Ask $copy 'HEAD' 8000 'application/pdf'; $asked++
      if (($arch.status -eq 301 -or $arch.status -eq 302) -and $arch.loc -match '^https://web\.archive\.org/web/\d+id_/') { $arch = Ask $arch.loc 'HEAD' 8000 'application/pdf'; $asked++ }
      if ($arch.status -eq 200 -and $arch.type -match '(?i)pdf') { $got = $copy; $where = 'archive' }
      $note += "maker $($live.status), archive $($arch.status); "
    }
    $note += $best.name
  } else { $note += 'no file for the board' }
  if ($got) { $hitsC++ }
  $out += [pscustomobject]@{ part = 'C'; maker = 'Gigabyte'; model = $model; url = $got; file = $best.name; requests = $asked; ms = $sw.ElapsedMilliseconds; note = $note }
  '{0,-26} {1,-7} {2,5} ms, {3} requests  {4}' -f $model, $(if ($where) { $where } else { 'miss' }), $sw.ElapsedMilliseconds, $asked, $note
}

$out | Export-Csv (Join-Path $D 'results.csv') -NoTypeInformation -Encoding UTF8
''
'Hits: A, MSI list {0} of {1}; B, ASUS {2} of {3}; C, Gigabyte by the Archive''s index {4} of {5}' -f $hitsA, $msi.Count, $hitsB, @($raw | Where-Object { $_.maker -eq 'ASUS' }).Count, $hitsC, @($raw | Where-Object { $_.maker -eq 'Gigabyte' }).Count
'Requests sent: {0}. Hosts that refused: {1}' -f $sent, $(if ($refused.Count) { ($refused.GetEnumerator() | ForEach-Object { "$($_.Key) $($_.Value)" }) -join ', ' } else { 'none' })
