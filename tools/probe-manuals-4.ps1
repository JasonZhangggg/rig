# Rig manual-source check, round 4. Read-only, plain requests, no redirects followed, writes only to
# %USERPROFILE%\rig-lookups\probe4. Three parts:
#  A. ASUS: reads ASUS's manual list for 15 boards as JSON (folders with spaces count) and picks the English user's
#     manual the way Rig's server now does, then checks up to 3 files.
#  B. Files a web search finds on the makers' own download hosts (what Rig's AI search now looks for): one HEAD each.
#  C. Whether the makers' other official sites answer plain requests where their main sites don't: robots.txt first,
#     and a page only where robots.txt doesn't rule it out. One request each, no retries.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File probe-manuals-4.ps1
$ErrorActionPreference = 'Stop'
$D = Join-Path $env:USERPROFILE 'rig-lookups\probe4'
New-Item -ItemType Directory -Force -Path $D | Out-Null
$refused = @{}; $sent = 0

function Ask([string]$url, [string]$method = 'HEAD') {
  $script:sent++
  $h = ([Uri]$url).Host
  if ($refused.ContainsKey($h)) { return @{ status = 'skip'; type = ''; body = '' } }
  try {
    $r = [Net.HttpWebRequest]::Create($url)
    $r.Method = $method; $r.AllowAutoRedirect = $false; $r.Timeout = 15000; $r.ReadWriteTimeout = 15000
    $r.UserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Rig'
    $resp = $r.GetResponse(); $s = [int]$resp.StatusCode; $t = "$($resp.ContentType)"; $l = "$($resp.Headers['Location'])"; $body = ''
    if ($method -eq 'GET') { $sr = New-Object IO.StreamReader($resp.GetResponseStream()); $body = $sr.ReadToEnd(); $sr.Close() }
    $resp.Close()
    return @{ status = $s; type = $t; loc = $l; body = $body }
  } catch [Net.WebException] {
    $resp = $_.Exception.Response
    if (-not $resp) { return @{ status = 'error'; type = "$($_.Exception.Message)"; body = '' } }
    $s = [int]$resp.StatusCode; $t = "$($resp.ContentType)"; $hd = $resp.Headers; $resp.Close()
    if ($s -eq 403 -or $s -eq 429 -or $hd['cf-mitigated'] -or $hd['X-Iinfo']) { $refused[$h] = $s }
    return @{ status = $s; type = $t; body = '' }
  }
}
function IsPdf($a) { ($a.status -eq 200 -or $a.status -eq 206) -and $a.type -match 'pdf|octet' }

# ----- A. ASUS -----
function Walk($v, [string[]]$around, $out) {
  if ($null -eq $v) { return }
  if ($v -is [string]) {
    $s = $v.Trim()
    if ($s -match '^(https?:)?//dlcdnets\.asus\.com/[^"<>\\]+\.pdf([?#].*)?$') {
      $u = [Uri]($(if ($s.StartsWith('//')) { "https:$s" } else { $s }))
      $clean = "https://dlcdnets.asus.com$($u.AbsolutePath)"
      if (-not $out.Contains($clean)) { $out[$clean] = ($around -join ' ') }
    }
    return
  }
  if ($v -is [array]) { foreach ($x in $v) { Walk $x $around $out }; return }
  if ($v -is [pscustomobject]) {
    $words = ($v.PSObject.Properties | Where-Object { $_.Value -is [string] -and $_.Value -notmatch '^(https?:)?//' } | ForEach-Object { $_.Value }) -join ' '
    $here = @($words) + $around | Select-Object -First 3
    foreach ($p in $v.PSObject.Properties) { Walk $p.Value $here $out }
  }
}
function Score([string]$url, [string]$about) {
  $name = [Uri]::UnescapeDataString(($url -split '/')[-1]); $english = $about -match '\benglish\b'
  $score = 0
  if ($name -match '^[A-Z]\d{3,6}_.*_UM(_[A-Z0-9]+)*\.pdf$' -and ($name -match '^E' -or $english)) { $score = 10 }
  if ("$about $name" -match "user'?s?\s*(manual|guide)" -or $name -match '_UM(_[A-Z0-9]+)*\.pdf$') { $score += 4 }
  if ($name -match '_UM(_V\d+)?_WEB\.pdf$') { $score += 1 }
  if ($english) { $score += 2 }
  if ($name -match '^E\d{3,6}_') { $score += 2 }
  if (-not $english -and ($about -match '(?i)\b(chinese|simplified|traditional|japanese|korean|french|german|spanish|italian|russian)\b|[\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]' -or $name -match '^[A-DFH-Z]\d{3,6}_')) { $score -= 6 }
  if (-not $english -and $name -match '^G\d{3,6}_') { $score -= 1 }
  if ("$about $name" -match '(?i)quick\s*(start|installation)|\bq[si]g\b|bios\s*(manual|guide)|declaration|compliance') { $score -= 3 }
  return $score
}
$asus = 'ROG STRIX B550-F GAMING', 'TUF GAMING B650-PLUS WIFI', 'PRIME B550M-A', 'ROG STRIX Z690-A GAMING WIFI D4', 'PRIME X670-P',
  'TUF GAMING Z790-PLUS WIFI', 'ROG STRIX X870E-E GAMING WIFI', 'PRIME B760M-A WIFI', 'ROG STRIX B450-F GAMING', 'PRIME Z390-A',
  'TUF GAMING X570-PLUS', 'PRIME H610M-E D4', 'ROG CROSSHAIR X670E HERO', 'PRIME B650-PLUS', 'ROG STRIX B760-I GAMING WIFI'
$rows = @()
'A. ASUS'
foreach ($m in $asus) {
  $list = "https://www.asus.com/support/api/product.asmx/GetPDManual?website=global&model=$([Uri]::EscapeDataString($m))&pdhashedid=&systemCode=asus"
  $a = Ask $list 'GET'; $hit = $null; $files = [ordered]@{}
  if ($a.status -eq 200) { try { Walk ($a.body | ConvertFrom-Json) @() $files } catch { } }
  $ranked = @($files.Keys | ForEach-Object { [pscustomobject]@{ url = $_; about = $files[$_]; score = (Score $_ $files[$_]) } } | Where-Object score -gt 0 | Sort-Object score -Descending)
  foreach ($f in $ranked | Select-Object -First 3) { $h = Ask $f.url; if (IsPdf $h) { $hit = $f.url; break } }
  $rows += [pscustomobject]@{ part = 'A'; maker = 'ASUS'; model = $m; found = [bool]$hit; url = $hit }
  '{0,-30} list {1}, {2} files  {3}' -f $m, $a.status, $files.Count, $(if ($hit) { $hit } else { 'none' })
  if (-not $hit) { foreach ($k in $files.Keys) { '      {0}  [{1}]  score {2}' -f (($k -split '/')[-1]), ($files[$k] -replace '\s+', ' ').Substring(0, [Math]::Min(90, ($files[$k]).Length)), (Score $k $files[$k]) } }
}

# ----- B. Files a search finds on the makers' download hosts -----
''
'B. Files found by a web search'
$found = @(
  'Gigabyte|Z790 UD AX|https://download.gigabyte.com/FileList/Manual/mb_manual_z790-ud-series_1206_e.pdf',
  'Gigabyte|B550 GAMING X V2|https://download.gigabyte.com/FileList/Manual/mb_manual_b550-gaming-x-v2_1401_e_231211.pdf',
  'Gigabyte|X570S AORUS ELITE AX|https://download.gigabyte.com/FileList/Manual/mb_manual_x570s-aorus-elite-ax_e_1101_n.pdf',
  'Gigabyte|B450M DS3H|https://download.gigabyte.com/FileList/Manual/mb_manual_b450m-ds3h_e_1101.pdf',
  'Gigabyte|B850 AORUS ELITE WIFI7|https://download.gigabyte.com/FileList/Manual/mb_manual_b850-aorus-elite-wf7_1103_e.pdf',
  'Gigabyte|H610M S2H|https://download.gigabyte.com/FileList/Manual/mb_manual_h610m-s2h_h_s2_v2_1003_e.pdf',
  'Gigabyte|B650 GAMING X AX|https://download.gigabyte.com/FileList/Manual/mb_manual_b650-gaming-x-series_1501_e.pdf',
  'MSI|MAG B760M MORTAR WIFI|https://download-2.msi.com/archive/mnu_exe/mb/B760MMORTAR_WIFI_MAXWIFI.pdf',
  'MSI|B350 TOMAHAWK|https://download-2.msi.com/archive/mnu_exe/mb/E7A34v2.1.pdf',
  'ASUS|PRIME X670-P|https://dlcdnets.asus.com/pub/ASUS/mb/Socket%20AM5/PRIME%20X670-P/G20186_PRIME_X670-P_UM_WEB.pdf'
)
foreach ($f in $found) {
  $maker, $model, $url = $f -split '\|'
  $h = Ask $url
  $rows += [pscustomobject]@{ part = 'B'; maker = $maker; model = $model; found = (IsPdf $h); url = $url }
  '{0,-9} {1,-24} {2} {3}  {4}' -f $maker, $model, $h.status, $h.type, (($url -split '/')[-1])
}

# ----- C. The makers' other official sites -----
''
'C. Other official sites (robots.txt, then one page if allowed)'
$sites = @(
  @{ host = 'www.msi.cn'; page = '/Motherboard/Z370-A-PRO/support' },
  @{ host = 'www.gigabyte.cn'; page = '/Motherboard/B650-GAMING-X-AX-rev-10/support' },
  @{ host = 'www.aorus.com'; page = '/en-us/motherboards/b850-aorus-elite-wifi7/support/manual' }
)
foreach ($s in $sites) {
  $robots = Ask "https://$($s.host)/robots.txt" 'GET'
  $blocked = $false
  if ($robots.status -eq 200) {
    $agentAll = $false
    foreach ($line in ($robots.body -split "`n")) {
      $l = $line.Trim()
      if ($l -match '^(?i)user-agent:\s*(.+)$') { $agentAll = $matches[1].Trim() -eq '*' }
      elseif ($agentAll -and $l -match '^(?i)disallow:\s*(\S+)') { $rule = $matches[1]; if ($s.page.StartsWith($rule) -or $rule -eq '/') { $blocked = $true } }
    }
  }
  "{0}: robots.txt {1}{2}" -f $s.host, $robots.status, $(if ($blocked) { ', page disallowed, not asked' } else { '' })
  if ($robots.status -ne 200 -and $robots.status -ne 404) { continue }
  if (-not $blocked) {
    $p = Ask "https://$($s.host)$($s.page)" 'GET'
    $pdfs = @([regex]::Matches($p.body, 'https?:(?:\\?/){2}[^"''\s<>]+?\.pdf') | ForEach-Object { $_.Value -replace '\\/', '/' } | Select-Object -Unique)
    "    page {0} {1}, {2} bytes, {3} PDF links{4}" -f $p.status, $p.type, $p.body.Length, $pdfs.Count, $(if ($p.loc) { ", redirect to $($p.loc)" } else { '' })
    $pdfs | Select-Object -First 8 | ForEach-Object { "      $_" }
  }
}

[IO.File]::WriteAllText((Join-Path $D 'probe4.json'), ($rows | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding($false)))
''
'Hits:'
$rows | Group-Object part, maker | ForEach-Object { '{0,-14} {1} of {2}' -f $_.Name, @($_.Group | Where-Object found).Count, $_.Count }
"Requests sent: $sent. Hosts that refused: $(($refused.GetEnumerator() | ForEach-Object { "$($_.Key) $($_.Value)" }) -join ', ')"
