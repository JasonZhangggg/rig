#!/usr/bin/env bash
# Rig manual-lookup test: runs Rig's own manual-finding prompt for 30 parts through this machine's Claude Code,
# with the same flags the Rig app uses (web search and page reading only). It installs nothing and changes nothing
# outside ~/rig-lookups. Results land in ~/rig-lookups/summary.jsonl.
set -u
export PATH="$HOME/.local/bin:$HOME/.claude/local:$HOME/.npm-global/bin:/usr/local/bin:$PATH"
command -v claude >/dev/null || { echo "claude not found in WSL PATH"; exit 1; }
claude --version
D="$HOME/rig-lookups"; mkdir -p "$D/in" "$D/out"; cd "$D"
cat > system.txt <<'RIG_SYSTEM_END'
You find manuals for Rig, a PC helper app. Find the official English user manual PDF for the exact model you're given, on the maker's own website.

- Prefer the full user manual over a quick start guide, a spec sheet or a brochure. For a motherboard or a laptop, that's the one with the board layout and the connectors.
- The model has to match exactly, including suffixes like WIFI, II, Plus or the revision. A manual that covers a family of models is fine if this model is listed.
- Give the direct address of the PDF file itself (it usually ends in .pdf), not a download or support page. It has to be https and on the maker's own domain. Don't guess or build addresses; use one you saw.
- Search with WebSearch and read pages with WebFetch. When you're done, answer with found true, the PDF's address and the manual's title, or found false if you can't find it.
RIG_SYSTEM_END
SCHEMA='{"type":"object","properties":{"found":{"type":"boolean"},"url":{"type":"string"},"title":{"type":"string"}},"required":["found"]}'
cat > in/01.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: ASUS\nModel: ROG STRIX B650-A GAMING WIFI\nThe maker's site: asus.com (subdomains count)"}]}}
RIG_IN_END
cat > in/02.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: ASUS\nModel: TUF GAMING X670E-PLUS WIFI\nThe maker's site: asus.com (subdomains count)"}]}}
RIG_IN_END
cat > in/03.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: ASUS\nModel: PRIME Z790-P WIFI\nThe maker's site: asus.com (subdomains count)"}]}}
RIG_IN_END
cat > in/04.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: ASUS\nModel: ROG STRIX Z790-E GAMING WIFI\nThe maker's site: asus.com (subdomains count)"}]}}
RIG_IN_END
cat > in/05.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: MSI\nModel: MAG B650 TOMAHAWK WIFI (MS-7D75)\nThe maker's site: msi.com (subdomains count)"}]}}
RIG_IN_END
cat > in/06.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: MSI\nModel: PRO Z790-A WIFI (MS-7E07)\nThe maker's site: msi.com (subdomains count)"}]}}
RIG_IN_END
cat > in/07.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: MSI\nModel: MAG X870 TOMAHAWK WIFI (MS-7E51)\nThe maker's site: msi.com (subdomains count)"}]}}
RIG_IN_END
cat > in/08.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: MSI\nModel: MPG B550 GAMING PLUS (MS-7C56)\nThe maker's site: msi.com (subdomains count)"}]}}
RIG_IN_END
cat > in/09.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: Gigabyte\nModel: B650 AORUS ELITE AX\nThe maker's site: gigabyte.com (subdomains count)"}]}}
RIG_IN_END
cat > in/10.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: Gigabyte\nModel: X870E AORUS MASTER\nThe maker's site: gigabyte.com (subdomains count)"}]}}
RIG_IN_END
cat > in/11.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: Gigabyte\nModel: Z790 AORUS ELITE AX\nThe maker's site: gigabyte.com (subdomains count)"}]}}
RIG_IN_END
cat > in/12.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: Gigabyte\nModel: B550 AORUS ELITE V2\nThe maker's site: gigabyte.com (subdomains count)"}]}}
RIG_IN_END
cat > in/13.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: ASRock\nModel: B650 Pro RS\nThe maker's site: asrock.com (subdomains count)"}]}}
RIG_IN_END
cat > in/14.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: ASRock\nModel: Z790 Steel Legend WiFi\nThe maker's site: asrock.com (subdomains count)"}]}}
RIG_IN_END
cat > in/15.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: NZXT\nModel: N7 B650E\nThe maker's site: nzxt.com (subdomains count)"}]}}
RIG_IN_END
cat > in/16.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: Biostar\nModel: B650MT-E PRO\nUse the maker's own site."}]}}
RIG_IN_END
cat > in/17.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: ASUS\nModel: PRIME B650M-A AX II\nThe maker's site: asus.com (subdomains count)"}]}}
RIG_IN_END
cat > in/18.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: ASUS\nModel: TUF GAMING B650M-PLUS WIFI\nThe maker's site: asus.com (subdomains count)"}]}}
RIG_IN_END
cat > in/19.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: MSI\nModel: MAG B650M MORTAR WIFI (MS-7D76)\nThe maker's site: msi.com (subdomains count)"}]}}
RIG_IN_END
cat > in/20.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: MSI\nModel: PRO B650M-P (MS-7E27)\nThe maker's site: msi.com (subdomains count)"}]}}
RIG_IN_END
cat > in/21.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: Gigabyte\nModel: B650M AORUS ELITE AX\nThe maker's site: gigabyte.com (subdomains count)"}]}}
RIG_IN_END
cat > in/22.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: Gigabyte\nModel: B760M DS3H AX\nThe maker's site: gigabyte.com (subdomains count)"}]}}
RIG_IN_END
cat > in/23.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: Dell\nModel: 0K3CM7\nThe maker's site: dell.com (subdomains count)"}]}}
RIG_IN_END
cat > in/24.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: HP\nModel: 8C2C\nThe maker's site: hp.com (subdomains count)"}]}}
RIG_IN_END
cat > in/25.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Motherboard\nMaker: Lenovo\nModel: 3758\nThe maker's site: lenovo.com (subdomains count)"}]}}
RIG_IN_END
cat > in/26.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Laptop\nMaker: Dell\nModel: XPS 15 9530\nThe maker's site: dell.com (subdomains count)"}]}}
RIG_IN_END
cat > in/27.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Laptop\nMaker: Lenovo\nModel: 82WK\nThe maker's site: lenovo.com (subdomains count)"}]}}
RIG_IN_END
cat > in/28.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Laptop\nMaker: HP\nModel: HP Spectre x360 2-in-1 Laptop 14-eu0xxx\nThe maker's site: hp.com (subdomains count)"}]}}
RIG_IN_END
cat > in/29.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Laptop\nMaker: Framework\nModel: Laptop 16 (AMD Ryzen 7040 Series)\nThe maker's site: frame.work (subdomains count)"}]}}
RIG_IN_END
cat > in/30.jsonl <<'RIG_IN_END'
{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "Part: Laptop\nMaker: Microsoft\nModel: Surface Laptop 7th Edition\nThe maker's site: microsoft.com (subdomains count)"}]}}
RIG_IN_END

run() {
  n="$1"
  [ -s "out/$n.result.json" ] && return 0
  timeout 420 claude -p --verbose --output-format stream-json --input-format stream-json --no-session-persistence \
    --permission-mode dontAsk --tools WebSearch,WebFetch --system-prompt-file "$D/system.txt" --strict-mcp-config \
    --allowedTools WebSearch,WebFetch --json-schema "$SCHEMA" < "in/$n.jsonl" > "out/$n.jsonl" 2> "out/$n.err"
  echo "exit=$?" >> "out/$n.err"
  grep '"type":"result"' "out/$n.jsonl" | tail -1 > "out/$n.result.json"
  echo "done $n"
}
export -f run; export D SCHEMA
ls in | sed 's/.jsonl//' | xargs -P 3 -I{} bash -c 'run {}'
python3 - "$D" <<'PY'
import json, os, re, sys
d = sys.argv[1]; out = open(os.path.join(d, "summary.jsonl"), "w")
for f in sorted(os.listdir(os.path.join(d, "in"))):
    n = f[:2]; r = {}
    try: r = json.loads(open(os.path.join(d, "out", n + ".result.json")).read() or "{}")
    except Exception as e: r = {"parse_error": str(e)}
    urls = []
    for line in open(os.path.join(d, "out", n + ".jsonl"), errors="replace"):
        if '"tool_use"' in line:
            for m in re.finditer(r'"(?:url|query)":"([^"]{1,300})"', line): urls.append(m.group(1))
    err = open(os.path.join(d, "out", n + ".err"), errors="replace").read()[-300:]
    out.write(json.dumps({"n": n, "subtype": r.get("subtype"), "is_error": r.get("is_error"), "answer": r.get("structured_output"),
      "turns": r.get("num_turns"), "ms": r.get("duration_ms"), "usd": r.get("total_cost_usd"), "api_status": r.get("api_error_status"),
      "said": (r.get("result") or "")[:200], "tools": urls[:12], "err": err.strip()}) + "\n")
print(open(os.path.join(d, "summary.jsonl")).read())
PY
