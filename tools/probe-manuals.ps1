# Rig manual-source probe for Windows. For boards from each maker, it asks the maker's own download hosts for the
# manual PDF under that maker's file naming, with plain requests (no browser headers), and counts hits per maker.
# It only reads: HEAD requests (or a 1-byte GET when a host refuses HEAD), never follows redirects, stops trying a host
# that answers 403 or a bot challenge, and writes only to %USERPROFILE%\rig-lookups\probe.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File probe-manuals.ps1
$ErrorActionPreference = 'Stop'
$D = Join-Path $env:USERPROFILE 'rig-lookups\probe'
New-Item -ItemType Directory -Force -Path $D | Out-Null
$blocked = @{}   # host -> reason, once a host refuses plain requests
$asked = 0

function Ask([string]$url) {
  $h = ([Uri]$url).Host
  if ($blocked.ContainsKey($h)) { return @{ status = 'skip'; type = ''; why = $blocked[$h] } }
  foreach ($method in 'HEAD', 'GET') {
    $script:asked++
    try {
      $r = [Net.HttpWebRequest]::Create($url)
      $r.Method = $method; $r.AllowAutoRedirect = $false; $r.Timeout = 10000; $r.ReadWriteTimeout = 10000
      if ($method -eq 'GET') { $r.AddRange(0, 0) }
      $resp = $r.GetResponse()
      $s = [int]$resp.StatusCode; $t = "$($resp.ContentType)"; $loc = "$($resp.Headers['Location'])"; $resp.Close()
      return @{ status = $s; type = $t; why = $loc }
    } catch [Net.WebException] {
      $resp = $_.Exception.Response
      if (-not $resp) { return @{ status = 'error'; type = ''; why = $_.Exception.Message } }
      $s = [int]$resp.StatusCode; $t = "$($resp.ContentType)"; $hdr = $resp.Headers; $resp.Close()
      if ($method -eq 'HEAD' -and ($s -eq 405 -or $s -eq 501)) { continue }
      if ($s -eq 403 -or $hdr['cf-mitigated'] -or $hdr['X-Iinfo']) { $blocked[$h] = "refused ($s)"; return @{ status = $s; type = $t; why = 'blocked' } }
      return @{ status = $s; type = $t; why = '' }
    }
  }
}
function IsPdf($a) { return ($a.status -eq 200 -or $a.status -eq 206) -and $a.type -match 'pdf|octet-stream' }

function MsiNames($model, $code) {
  $m = ($model -replace '\s*\(MS-\w+\)', '').Trim().ToUpper()
  $keepDash = $m -replace '\s+', ''; $bare = $keepDash -replace '-', ''
  $names = @()
  foreach ($n in @($keepDash, $bare) | Select-Object -Unique) { $names += "$n.pdf", "${n}_English.pdf", "${n}_EN.pdf" }
  if ($code) {
    $c = $code -replace '^MS-', ''
    foreach ($maj in 1..3) { foreach ($min in 0..9) { $names += "E${c}v$maj.$min.pdf" } }
  }
  $out = @()
  foreach ($h in 'download.msi.com', 'download-2.msi.com') { foreach ($n in $names) { $out += "https://$h/archive/mnu_exe/mb/$n" } }
  return $out
}
function GigabyteNames($model) {
  $m = ($model -replace '\s*\(rev\.?\s*[\d.]+\)', '').Trim().ToLower() -replace '\s+', '-'
  $names = @("mb_manual_${m}_e.pdf", "mb_manual_${m}_e_v1.pdf", "mb_manual_${m}_e_v2.pdf")
  foreach ($rev in 10..13) { foreach ($v in 1..6) { $names += ('mb_manual_{0}_{1}{2:D2}_e.pdf' -f $m, $rev, $v) } }
  return $names | ForEach-Object { "https://download.gigabyte.com/FileList/Manual/$_" }
}
function AsrockNames($model) {
  $m = $model.Trim()
  $forms = @($m, ($m -replace '-', ' '), ($m -replace ' ', '-')) | Select-Object -Unique
  return $forms | ForEach-Object { 'https://download.asrock.com/Manual/' + [Uri]::EscapeDataString($_) + '.pdf' }
}

$boards = @(
  @{ maker = 'MSI'; model = 'Z370-A PRO'; code = 'MS-7B48' },
  @{ maker = 'MSI'; model = 'Z390-A PRO'; code = 'MS-7B98' },
  @{ maker = 'MSI'; model = 'X470 GAMING PLUS'; code = 'MS-7B79' },
  @{ maker = 'MSI'; model = 'B450 TOMAHAWK MAX'; code = 'MS-7C02' },
  @{ maker = 'MSI'; model = 'B450 GAMING PLUS'; code = 'MS-7B86' },
  @{ maker = 'MSI'; model = 'MPG B550 GAMING PLUS'; code = 'MS-7C56' },
  @{ maker = 'MSI'; model = 'MAG B550 TOMAHAWK'; code = 'MS-7C91' },
  @{ maker = 'MSI'; model = 'PRO B650M-P'; code = 'MS-7E27' },
  @{ maker = 'MSI'; model = 'MAG B650 TOMAHAWK WIFI'; code = 'MS-7D75' },
  @{ maker = 'MSI'; model = 'MAG B650M MORTAR WIFI'; code = 'MS-7D76' },
  @{ maker = 'MSI'; model = 'PRO Z790-A WIFI'; code = 'MS-7E07' },
  @{ maker = 'MSI'; model = 'MAG X870 TOMAHAWK WIFI'; code = 'MS-7E51' },
  @{ maker = 'Gigabyte'; model = 'B650 AORUS ELITE AX' },
  @{ maker = 'Gigabyte'; model = 'X870E AORUS MASTER' },
  @{ maker = 'Gigabyte'; model = 'Z790 AORUS ELITE AX' },
  @{ maker = 'Gigabyte'; model = 'B760M DS3H AX' },
  @{ maker = 'Gigabyte'; model = 'B550 AORUS ELITE V2' },
  @{ maker = 'Gigabyte'; model = 'B550M DS3H' },
  @{ maker = 'Gigabyte'; model = 'X570 AORUS ELITE' },
  @{ maker = 'Gigabyte'; model = 'B450 AORUS ELITE' },
  @{ maker = 'Gigabyte'; model = 'Z390 AORUS PRO' },
  @{ maker = 'Gigabyte'; model = 'Z370 AORUS Gaming 5' },
  @{ maker = 'Gigabyte'; model = 'A520M S2H' },
  @{ maker = 'Gigabyte'; model = 'H310M S2H' },
  @{ maker = 'ASRock'; model = 'B650 Pro RS' },
  @{ maker = 'ASRock'; model = 'Z790 Steel Legend WiFi' },
  @{ maker = 'ASRock'; model = 'X670E Taichi' },
  @{ maker = 'ASRock'; model = 'B660M Pro RS' },
  @{ maker = 'ASRock'; model = 'H610M-HDV' },
  @{ maker = 'ASRock'; model = 'B550M Pro4' },
  @{ maker = 'ASRock'; model = 'A520M-HDV' },
  @{ maker = 'ASRock'; model = 'X570 Phantom Gaming 4' },
  @{ maker = 'ASRock'; model = 'B450M Pro4' },
  @{ maker = 'ASRock'; model = 'Z390 Phantom Gaming 4' },
  @{ maker = 'ASRock'; model = 'B365M Pro4' },
  @{ maker = 'ASRock'; model = 'Z370 Extreme4' }
)
$asus = @('ROG STRIX B650-A GAMING WIFI', 'TUF GAMING X670E-PLUS WIFI', 'PRIME Z790-P WIFI', 'PRIME B650M-A AX II',
  'TUF GAMING B550-PLUS', 'PRIME B450M-A', 'ROG STRIX Z390-E GAMING', 'PRIME Z370-A')

$rows = @()
foreach ($b in $boards) {
  $urls = switch ($b.maker) { 'MSI' { MsiNames $b.model $b.code } 'Gigabyte' { GigabyteNames $b.model } 'ASRock' { AsrockNames $b.model } }
  $hit = $null; $note = ''
  foreach ($u in $urls) {
    $a = Ask $u
    if (IsPdf $a) { $hit = $u; break }
    if ($a.why -eq 'blocked' -or $a.status -eq 'skip') { $note = "host $(([Uri]$u).Host) refused plain requests"; if ($a.status -eq 'skip') { continue } }
    if ($a.status -eq 301 -or $a.status -eq 302) { $note = "redirect to $($a.why)" }
  }
  $rows += [pscustomobject]@{ maker = $b.maker; model = $b.model; found = [bool]$hit; url = $hit; note = $note }
  Write-Host ('{0,-9} {1,-28} {2}' -f $b.maker, $b.model, $(if ($hit) { $hit } else { "none $note" }))
}

# ASUS: the PDFs sit on dlcdnets.asus.com under a document number nobody can guess, so see what ASUS's own
# support page (which answers plain requests) gives: any manual PDF links or the data address the page reads them from.
foreach ($m in $asus) {
  $slug = ($m.ToLower() -replace '\s+', '-')
  $page = "https://www.asus.com/supportonly/$slug/helpdesk_manual/"
  $status = ''; $pdfs = @(); $apis = @()
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri $page -TimeoutSec 30 -MaximumRedirection 0 -ErrorAction Stop
    $status = $r.StatusCode
    $pdfs = [regex]::Matches($r.Content, 'https?://dlcdnets\.asus\.com/[^"''\s<>]+?\.pdf') | ForEach-Object { $_.Value } | Select-Object -Unique
    $apis = [regex]::Matches($r.Content, '(?:https?://[a-z.]*asus\.com)?/support/(?:webapi|api)/[^"''\s<>]+') | ForEach-Object { $_.Value } | Select-Object -Unique -First 8
  } catch { $status = "$($_.Exception.Message)".Substring(0, [Math]::Min(80, "$($_.Exception.Message)".Length)) }
  $rows += [pscustomobject]@{ maker = 'ASUS'; model = $m; found = ($pdfs.Count -gt 0); url = ($pdfs | Select-Object -First 1); note = "page $status; $($pdfs.Count) pdf links; apis: $($apis -join ' ')" }
  Write-Host ('ASUS      {0,-28} page {1}, {2} pdf links, apis: {3}' -f $m, $status, $pdfs.Count, ($apis -join ' '))
}

$utf8 = New-Object Text.UTF8Encoding($false)
[IO.File]::WriteAllText((Join-Path $D 'probe.json'), ($rows | ConvertTo-Json -Depth 4), $utf8)
''
'Hits per maker:'
$rows | Group-Object maker | ForEach-Object { '{0,-9} {1} of {2}' -f $_.Name, @($_.Group | Where-Object found).Count, $_.Count }
"Requests sent: $asked. Hosts that refused plain requests: $(($blocked.GetEnumerator() | ForEach-Object { "$($_.Key) $($_.Value)" }) -join ', ')"
