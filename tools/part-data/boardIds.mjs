// Builds the two small id lists the processor and motherboard sheets read: packages/core/src/data/boardChips.json, which
// chipset and processor side a PCI id is, and cpuSteppings.json, what Intel calls each stepping and the newest microcode
// it has published for it.
//
//   node tools/part-data/boardIds.mjs            downloads both lists
//   node tools/part-data/boardIds.mjs some-dir   uses pci.ids and releasenote.md in some-dir
//
// pci.ids is BSD-3-Clause (it offers the GPL too). Intel's release notes are read for single facts.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PCI = "https://raw.githubusercontent.com/pciutils/pciids/master/pci.ids";
const NOTES = "https://raw.githubusercontent.com/intel/Intel-Linux-Processor-Microcode-Data-Files/main/releasenote.md";
const dir = process.argv[2];
const get = async (url, file) => (dir ? readFileSync(join(dir, file), "utf8") : (await fetch(url)).text());
const out = (file) => fileURLToPath(new URL(`../../packages/core/src/data/${file}`, import.meta.url));

// ----- Chipsets and host bridges, from pci.ids -----

const chipsets = {}, hosts = {};
let vendor = "";
for (const line of (await get(PCI, "pci.ids")).split("\n")) {
  const v = /^([0-9a-f]{4}) {2}/.exec(line), d = /^\t([0-9a-f]{4}) {2}(.+)$/.exec(line);
  if (v) vendor = v[1];
  if (!d) continue;
  const [, id, name] = d, key = `${vendor}:${id}`;
  if (vendor === "8086" && /LPC|eSPI/.test(name) && !/^(828|EP|631x|DH8|LPC\/|Bay|Atom)/.test(name)) {
    const short = name
      .replace(/\s*\[?\(?(Direct )?(LPC\/eSPI|LPC or eSPI|LPC|eSPI)\b.*$/, "")
      .replace(/ (Full Featured ES|Premium|Mainstream\/Base U|Prem-U|U Full Featured ES|U Premium|Y Full Featured ES|Y Premium)$/g, "")
      .replace(/^(Upgraded|Mobile SFF) /, "").replace(/ Express$/, "").replace(/ Express (Chipset)/, " $1")
      .replace(/ series chipset$/, "")
      .replace(/ (Series )?(\([A-Z][a-z]+\) )?Chipsets?\b.*$/, (_, series) => (series && !/^C\d/.test(name) ? " Series" : "")).replace(/ On-Package.*$/, "").replace(/ Processors?$/, "").trim();
    if (short) chipsets[key] = `Intel ${short}`;
  }
  // AMD's chipsets show by their switch, USB and SATA parts. X570 is made of the processor's own I/O die.
  if (vendor === "1022" && id.startsWith("43")) {
    const m = /^((?:[ABX]\d{3}|\d{3} Series))\b/.exec(name);
    if (m) chipsets[key] = `AMD ${m[1]}`;
  }
  if (vendor === "1022" && /^Matisse Switch/.test(name)) chipsets[key] = "AMD X570";
  if (vendor === "8086" && /Host Bridge/.test(name) && /Core|Xeon|Pentium|Celeron|Lake|Alder|Atom/.test(name)) {
    const inside = /\[([^\]]*(?:Lake|Bridge|Haswell|Broadwell)[^\]]*)\]/.exec(name);
    hosts[key] = `Intel ${(inside ? inside[1] : name.replace(/\s*(-\s*)?(Host Bridge|Processor Host Bridge).*$/, "")).trim()}`;
  }
  if (vendor === "1022" && / Root Complex$/.test(name)) hosts[key] = `AMD ${name.replace(/ (Processor )?Root Complex$/, "")}`;
}
const fetched = new Date().toISOString().slice(0, 10);
const table = (o) => `{\n${Object.entries(o).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n}`;
writeFileSync(out("boardChips.json"), `{"source":${JSON.stringify({ name: "The PCI ID Repository", url: "https://pci-ids.ucw.cz", licence: "BSD-3-Clause", fetched })},\n"chipsets":${table(chipsets)},\n"hosts":${table(hosts)}}\n`);

// ----- Intel's steppings and microcode, from its release notes, newest first -----

const steps = {};
let dated = "";
for (const line of (await get(NOTES, "releasenote.md")).split("\n")) {
  const h = /^## \[microcode-(\d{8})/.exec(line);
  if (h) dated = h[1];
  // | CFL-S | P0 | 06-9e-0c/22 | 000000f6 | 000000f8 | Core Gen9 Desktop
  const c = line.split("|").map((x) => x.trim());
  const id = /^([0-9a-f]{2})-([0-9a-f]{2})-([0-9a-f]{2})\/([0-9a-f]{2})$/i.exec(c[3] ?? "");
  if (!id || !/^[0-9a-f]{8}$/i.test(c[5] ?? "")) continue;
  const key = `${id[1]}-${id[2]}-${id[3]}`.toLowerCase(), platforms = parseInt(id[4], 16), v = parseInt(c[5], 16);
  const s = (steps[key] ??= { names: new Set(), named: "", latest: [] });
  // A few were renamed: what the newest note that names it says.
  if (/^[A-Z]\d$/.test(c[2]) && (!s.named || s.named === dated)) { s.names.add(c[2]); s.named = dated; }
  // One stepping can have a different microcode for each kind of platform: the newest for the ones it hasn't met yet.
  if (!s.latest.some((x) => x.platforms & platforms)) s.latest.push({ platforms, v, dated });
}
const steppings = {};
for (const [key, s] of Object.entries(steps).sort(([a], [b]) => (a < b ? -1 : 1))) {
  const name = s.names.size === 1 ? [...s.names][0] : undefined;
  const newest = new Set(s.latest.map((x) => x.v)).size === 1 ? s.latest[0] : undefined;
  if (name || newest) steppings[key] = [name ?? null, newest?.v ?? null, newest ? `${newest.dated.slice(0, 4)}-${newest.dated.slice(4, 6)}-${newest.dated.slice(6)}` : null];
}
writeFileSync(out("cpuSteppings.json"), `{"source":${JSON.stringify({ name: "Intel: processor microcode release notes", url: "https://github.com/intel/Intel-Linux-Processor-Microcode-Data-Files", licence: "facts only", fetched })},\n"steppings":${table(steppings)}}\n`);
console.log(Object.keys(chipsets).length, "chipset ids,", Object.keys(hosts).length, "host bridges,", Object.keys(steppings).length, "steppings");
