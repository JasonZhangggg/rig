# Rig manual-lookup test for Windows: runs Rig's own manual-finding prompt for 30 parts through this PC's
# Claude Code (claude.exe), with the same flags the Rig app uses (web search and page reading only).
# It installs nothing and writes only inside %USERPROFILE%\rig-lookups. Results land in rig-lookups\summary.jsonl.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File run-lookups.ps1
$ErrorActionPreference = 'Stop'
# Claude Code refuses to start inside another Claude Code session when this is set.
Remove-Item Env:CLAUDECODE -ErrorAction SilentlyContinue
$claude = (Get-Command claude -ErrorAction SilentlyContinue).Source
if (-not $claude) {
  $c = Join-Path $env:USERPROFILE '.local\bin\claude.exe'
  if (Test-Path $c) { $claude = $c } else { throw 'claude.exe not found' }
}
& $claude --version
$D = Join-Path $env:USERPROFILE 'rig-lookups'
New-Item -ItemType Directory -Force -Path (Join-Path $D 'in'), (Join-Path $D 'out') | Out-Null
$data = @'
{
 "system": "You find manuals for Rig, a PC helper app. Find the official English user manual PDF for the exact model you're given, on the maker's own website.\n\n- Prefer the full user manual over a quick start guide, a spec sheet or a brochure. For a motherboard or a laptop, that's the one with the board layout and the connectors.\n- The model has to match exactly, including suffixes like WIFI, II, Plus or the revision. A manual that covers a family of models is fine if this model is listed.\n- Give the direct address of the PDF file itself (it usually ends in .pdf), not a download or support page. It has to be https and on the maker's own domain. Don't guess or build addresses; use one you saw.\n- Search with WebSearch and read pages with WebFetch. When you're done, answer with found true, the PDF's address and the manual's title, or found false if you can't find it.",
 "schema": "{\"type\":\"object\",\"properties\":{\"found\":{\"type\":\"boolean\"},\"url\":{\"type\":\"string\"},\"title\":{\"type\":\"string\"}},\"required\":[\"found\"]}",
 "parts": [
  {
   "n": "01",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: ASUS\\nModel: ROG STRIX B650-A GAMING WIFI\\nThe maker's site: asus.com (subdomains count)\"}]}}"
  },
  {
   "n": "02",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: ASUS\\nModel: TUF GAMING X670E-PLUS WIFI\\nThe maker's site: asus.com (subdomains count)\"}]}}"
  },
  {
   "n": "03",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: ASUS\\nModel: PRIME Z790-P WIFI\\nThe maker's site: asus.com (subdomains count)\"}]}}"
  },
  {
   "n": "04",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: ASUS\\nModel: ROG STRIX Z790-E GAMING WIFI\\nThe maker's site: asus.com (subdomains count)\"}]}}"
  },
  {
   "n": "05",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: MSI\\nModel: MAG B650 TOMAHAWK WIFI (MS-7D75)\\nThe maker's site: msi.com (subdomains count)\"}]}}"
  },
  {
   "n": "06",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: MSI\\nModel: PRO Z790-A WIFI (MS-7E07)\\nThe maker's site: msi.com (subdomains count)\"}]}}"
  },
  {
   "n": "07",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: MSI\\nModel: MAG X870 TOMAHAWK WIFI (MS-7E51)\\nThe maker's site: msi.com (subdomains count)\"}]}}"
  },
  {
   "n": "08",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: MSI\\nModel: MPG B550 GAMING PLUS (MS-7C56)\\nThe maker's site: msi.com (subdomains count)\"}]}}"
  },
  {
   "n": "09",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: Gigabyte\\nModel: B650 AORUS ELITE AX\\nThe maker's site: gigabyte.com (subdomains count)\"}]}}"
  },
  {
   "n": "10",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: Gigabyte\\nModel: X870E AORUS MASTER\\nThe maker's site: gigabyte.com (subdomains count)\"}]}}"
  },
  {
   "n": "11",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: Gigabyte\\nModel: Z790 AORUS ELITE AX\\nThe maker's site: gigabyte.com (subdomains count)\"}]}}"
  },
  {
   "n": "12",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: Gigabyte\\nModel: B550 AORUS ELITE V2\\nThe maker's site: gigabyte.com (subdomains count)\"}]}}"
  },
  {
   "n": "13",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: ASRock\\nModel: B650 Pro RS\\nThe maker's site: asrock.com (subdomains count)\"}]}}"
  },
  {
   "n": "14",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: ASRock\\nModel: Z790 Steel Legend WiFi\\nThe maker's site: asrock.com (subdomains count)\"}]}}"
  },
  {
   "n": "15",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: NZXT\\nModel: N7 B650E\\nThe maker's site: nzxt.com (subdomains count)\"}]}}"
  },
  {
   "n": "16",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: Biostar\\nModel: B650MT-E PRO\\nUse the maker's own site.\"}]}}"
  },
  {
   "n": "17",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: ASUS\\nModel: PRIME B650M-A AX II\\nThe maker's site: asus.com (subdomains count)\"}]}}"
  },
  {
   "n": "18",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: ASUS\\nModel: TUF GAMING B650M-PLUS WIFI\\nThe maker's site: asus.com (subdomains count)\"}]}}"
  },
  {
   "n": "19",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: MSI\\nModel: MAG B650M MORTAR WIFI (MS-7D76)\\nThe maker's site: msi.com (subdomains count)\"}]}}"
  },
  {
   "n": "20",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: MSI\\nModel: PRO B650M-P (MS-7E27)\\nThe maker's site: msi.com (subdomains count)\"}]}}"
  },
  {
   "n": "21",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: Gigabyte\\nModel: B650M AORUS ELITE AX\\nThe maker's site: gigabyte.com (subdomains count)\"}]}}"
  },
  {
   "n": "22",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: Gigabyte\\nModel: B760M DS3H AX\\nThe maker's site: gigabyte.com (subdomains count)\"}]}}"
  },
  {
   "n": "23",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: Dell\\nModel: 0K3CM7\\nThe maker's site: dell.com (subdomains count)\"}]}}"
  },
  {
   "n": "24",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: HP\\nModel: 8C2C\\nThe maker's site: hp.com (subdomains count)\"}]}}"
  },
  {
   "n": "25",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Motherboard\\nMaker: Lenovo\\nModel: 3758\\nThe maker's site: lenovo.com (subdomains count)\"}]}}"
  },
  {
   "n": "26",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Laptop\\nMaker: Dell\\nModel: XPS 15 9530\\nThe maker's site: dell.com (subdomains count)\"}]}}"
  },
  {
   "n": "27",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Laptop\\nMaker: Lenovo\\nModel: 82WK\\nThe maker's site: lenovo.com (subdomains count)\"}]}}"
  },
  {
   "n": "28",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Laptop\\nMaker: HP\\nModel: HP Spectre x360 2-in-1 Laptop 14-eu0xxx\\nThe maker's site: hp.com (subdomains count)\"}]}}"
  },
  {
   "n": "29",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Laptop\\nMaker: Framework\\nModel: Laptop 16 (AMD Ryzen 7040 Series)\\nThe maker's site: frame.work (subdomains count)\"}]}}"
  },
  {
   "n": "30",
   "input": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"text\", \"text\": \"Part: Laptop\\nMaker: Microsoft\\nModel: Surface Laptop 7th Edition\\nThe maker's site: microsoft.com (subdomains count)\"}]}}"
  }
 ]
}
'@ | ConvertFrom-Json
$utf8 = New-Object System.Text.UTF8Encoding($false)
$sys = Join-Path $D 'system.txt'
[IO.File]::WriteAllText($sys, $data.system, $utf8)
# Quotes one argument the way Windows programs split a command line.
function Quote([string]$s) { '"' + ($s -replace '"', '\"') + '"' }
$argv = @('-p', '--verbose', '--output-format', 'stream-json', '--input-format', 'stream-json', '--no-session-persistence',
  '--permission-mode', 'dontAsk', '--tools', 'WebSearch,WebFetch', '--system-prompt-file', $sys, '--strict-mcp-config',
  '--allowedTools', 'WebSearch,WebFetch', '--json-schema', $data.schema)
$cmdline = ($argv | ForEach-Object { Quote $_ }) -join ' '

$queue = New-Object System.Collections.Queue
foreach ($p in $data.parts) {
  [IO.File]::WriteAllText((Join-Path $D "in\$($p.n).jsonl"), $p.input + "`n", $utf8)
  $res = Join-Path $D "out\$($p.n).result.json"
  if (-not ((Test-Path $res) -and (Get-Item $res).Length -gt 0)) { $queue.Enqueue($p.n) }
}
$running = @{}
while ($queue.Count -gt 0 -or $running.Count -gt 0) {
  while ($queue.Count -gt 0 -and $running.Count -lt 3) {
    $n = $queue.Dequeue()
    $proc = Start-Process -FilePath $claude -ArgumentList $cmdline -NoNewWindow -PassThru `
      -RedirectStandardInput (Join-Path $D "in\$n.jsonl") -RedirectStandardOutput (Join-Path $D "out\$n.jsonl") `
      -RedirectStandardError (Join-Path $D "out\$n.err")
    $running[$n] = @{ proc = $proc; start = Get-Date }
  }
  Start-Sleep -Seconds 2
  foreach ($n in @($running.Keys)) {
    $r = $running[$n]
    $late = ((Get-Date) - $r.start).TotalSeconds -gt 420
    if ($r.proc.HasExited -or $late) {
      if (-not $r.proc.HasExited) { try { $r.proc.Kill() } catch {} ; Start-Sleep -Seconds 1; Add-Content (Join-Path $D "out\$n.err") 'timeout after 420s' }
      $out = Join-Path $D "out\$n.jsonl"
      $last = if (Test-Path $out) { Get-Content $out -Encoding UTF8 | Where-Object { $_ -like '*"type":"result"*' } | Select-Object -Last 1 } else { $null }
      [IO.File]::WriteAllText((Join-Path $D "out\$n.result.json"), [string]$last, $utf8)
      $running.Remove($n)
      Write-Host "done $n"
    }
  }
}

$lines = foreach ($p in $data.parts) {
  $n = $p.n
  $r = $null
  try { $t = Get-Content (Join-Path $D "out\$n.result.json") -Raw -Encoding UTF8; if ($t) { $r = $t | ConvertFrom-Json } } catch {}
  $tools = @()
  $out = Join-Path $D "out\$n.jsonl"
  if (Test-Path $out) {
    foreach ($l in (Get-Content $out -Encoding UTF8)) {
      if ($l -like '*"tool_use"*') { foreach ($m in [regex]::Matches($l, '"(?:url|query)":"([^"]{1,300})"')) { $tools += $m.Groups[1].Value } }
    }
  }
  $err = ''
  $ef = Join-Path $D "out\$n.err"
  if (Test-Path $ef) { $err = (Get-Content $ef -Raw -Encoding UTF8); if ($err -and $err.Length -gt 300) { $err = $err.Substring($err.Length - 300) } }
  $said = if ($r -and $r.result) { $s = [string]$r.result; $s.Substring(0, [Math]::Min(200, $s.Length)) } else { '' }
  [pscustomobject]@{ n = $n; subtype = $r.subtype; is_error = $r.is_error; answer = $r.structured_output; turns = $r.num_turns;
    ms = $r.duration_ms; usd = $r.total_cost_usd; api_status = $r.api_error_status; said = $said;
    tools = @($tools | Select-Object -First 12); err = ([string]$err).Trim() } | ConvertTo-Json -Compress -Depth 6
}
[IO.File]::WriteAllText((Join-Path $D 'summary.jsonl'), (($lines -join "`n") + "`n"), $utf8)
Get-Content (Join-Path $D 'summary.jsonl') -Encoding UTF8
