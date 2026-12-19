# Rig manual-source check, round 3: tries exactly what Rig's server will try for 61 boards it has never been tested on
# (tools/validate-candidates.json at the same commit), the same way, and counts hits per maker. Read-only, plain
# requests, no redirects followed except Gigabyte's own fallback, writes only to %USERPROFILE%\rig-lookups\probe3.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File probe-manuals-3.ps1 -Candidates <path to validate-candidates.json>
param([Parameter(Mandatory = $true)][string]$Candidates)
$ErrorActionPreference = 'Stop'
$D = Join-Path $env:USERPROFILE 'rig-lookups\probe3'
New-Item -ItemType Directory -Force -Path $D | Out-Null
$refused = @{}

function Ask([string]$url) {
  $h = ([Uri]$url).Host
  if ($refused.ContainsKey($h)) { return @{ status = 'skip'; type = ''; n = 0 } }
  $n = 0
  foreach ($method in 'HEAD', 'GET') {
    $n++
    try {
      $r = [Net.HttpWebRequest]::Create($url)
      $r.Method = $method; $r.AllowAutoRedirect = $false; $r.Timeout = 10000; $r.ReadWriteTimeout = 10000
      if ($method -eq 'GET') { $r.AddRange(0, 0) }
      $resp = $r.GetResponse(); $s = [int]$resp.StatusCode; $t = "$($resp.ContentType)"; $l = "$($resp.Headers['Location'])"; $resp.Close()
      return @{ status = $s; type = $t; loc = $l; n = $n }
    } catch [Net.WebException] {
      $resp = $_.Exception.Response
      if (-not $resp) { return @{ status = 'error'; type = "$($_.Exception.Message)"; n = $n } }
      $s = [int]$resp.StatusCode; $t = "$($resp.ContentType)"; $hd = $resp.Headers; $resp.Close()
      if ($method -eq 'HEAD' -and ($s -eq 405 -or $s -eq 501)) { continue }
      if ($s -eq 403 -or $s -eq 429 -or $hd['cf-mitigated'] -or $hd['X-Iinfo']) { $refused[$h] = $s }
      return @{ status = $s; type = $t; n = $n }
    }
  }
}
function IsPdf($a) { ($a.status -eq 200 -or $a.status -eq 206) -and $a.type -match 'pdf' }

$boards = Get-Content $Candidates -Raw -Encoding UTF8 | ConvertFrom-Json
$rows = @()
foreach ($b in $boards) {
  $hit = $null; $used = 0; $note = ''
  if ($b.kind -eq 'asus') {
    $used++
    try {
      $r = Invoke-WebRequest -UseBasicParsing -Uri $b.listUrl -TimeoutSec 30 -MaximumRedirection 0 -ErrorAction Stop
      $files = [regex]::Matches($r.Content, 'https?:(?:\\?/){2}dlcdnets\.asus\.com[^"\s]+?\.pdf') | ForEach-Object { $_.Value -replace '\\/', '/' } | Select-Object -Unique
      $ranked = @($files | Where-Object { ($_ -split '/')[-1] -match '^E\d+_.*_UM_' }) + @($files | Where-Object { ($_ -split '/')[-1] -notmatch '^E\d+_.*_UM_' -and $_ -match '_UM' })
      $note = "$(@($files).Count) files listed"
      foreach ($f in $ranked | Select-Object -First 3) { $a = Ask $f; $used += $a.n; if (IsPdf $a) { $hit = $f; break } }
    } catch { $note = "list: $($_.Exception.Message)" }
  } else {
    foreach ($t in $b.tries) {
      if ($used -ge $b.budget - 1) { $note = 'budget reached'; break }
      $a = Ask $t.url; $used += $a.n
      if (IsPdf $a) { $hit = $t.url; break }
      if ($t.fallback -and ($a.status -eq 301 -or $a.status -eq 302) -and $a.loc -eq $t.fallback) {
        $f = Ask $t.fallback; $used += $f.n
        if (IsPdf $f) { $hit = $t.fallback; break }
      }
    }
  }
  $rows += [pscustomobject]@{ maker = $b.maker; model = $b.model; found = [bool]$hit; url = $hit; requests = $used; note = $note }
  Write-Host ('{0,-9} {1,-30} {2,3} req  {3}' -f $b.maker, $b.model, $used, $(if ($hit) { $hit } else { "none $note" }))
}
[IO.File]::WriteAllText((Join-Path $D 'probe3.json'), ($rows | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding($false)))
''
'Hits per maker:'
$rows | Group-Object maker | ForEach-Object { '{0,-9} {1} of {2}' -f $_.Name, @($_.Group | Where-Object found).Count, $_.Count }
"Most requests for one board: $(($rows | Measure-Object requests -Maximum).Maximum). Hosts that refused: $(($refused.GetEnumerator() | ForEach-Object { "$($_.Key) $($_.Value)" }) -join ', ')"
