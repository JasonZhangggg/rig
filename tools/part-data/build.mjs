// Builds the part data in packages/core/src/data from tables/ (facts read from the pages README.md lists) and the
// device id lists below, which it downloads.
//   node tools/part-data/build.mjs            downloads the lists and writes the files
//   node tools/part-data/build.mjs <dir>      uses the lists in <dir>, and saves there any it lacks
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cpuKey, gpuKey } from "../../packages/core/src/partNames.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, "../../packages/core/src/data");
const cache = process.argv[2] ? path.resolve(process.argv[2]) : fs.mkdtempSync(path.join(os.tmpdir(), "part-data-"));
const FETCHED = "2026-12-24";

const LISTS = {
  "pci.ids": "https://raw.githubusercontent.com/pciutils/pciids/master/pci.ids",
  "nvidia-README.md": "https://raw.githubusercontent.com/NVIDIA/open-gpu-kernel-modules/main/README.md",
  "device_info.cpp": "https://raw.githubusercontent.com/GPUOpen-Tools/device_info/master/device_info.cpp",
  "pciids.h": "https://raw.githubusercontent.com/torvalds/linux/master/include/drm/intel/pciids.h",
  "devices_base.inl": "https://raw.githubusercontent.com/intel/compute-runtime/master/shared/source/dll/devices/devices_base.inl",
  "jep106.json": "https://raw.githubusercontent.com/Yatekii/jep106/master/src/codes.json",
  "amdgpu.ids": "https://gitlab.freedesktop.org/mesa/drm/-/raw/main/data/amdgpu.ids",
};
// Where the site above can't be reached, a Linux PC's own copy of the same file does (package libdrm-common).
const LOCAL = { "amdgpu.ids": "/usr/share/libdrm/amdgpu.ids" };

async function list(name) {
  const at = path.join(cache, name);
  if (!fs.existsSync(at)) {
    const text = await fetch(LISTS[name]).then((r) => (r.ok ? r.text() : null), () => null);
    const local = LOCAL[name];
    if (text === null && !(local && fs.existsSync(local))) throw new Error(`could not get ${LISTS[name]}`);
    fs.writeFileSync(at, text ?? fs.readFileSync(local, "utf8"));
  }
  return fs.readFileSync(at, "utf8");
}

const WIKI = "CC BY-SA 4.0";
const wikiPage = (page) => ({ name: `Wikipedia: ${decodeURIComponent(page).replaceAll("_", " ")}`, url: `https://en.wikipedia.org/wiki/${page.replace("+", "%2B")}`, licence: WIKI });
const table = (name) => fs.readFileSync(path.join(here, "tables", name), "utf8").split("\n").filter((l) => l && !l.startsWith("#"));
const num = (s) => (s === undefined || s === "" ? undefined : Number(s));
/** "80-125" is a range, as makers give for laptops. */
const span = (s) => (s && s.includes("-") ? s.split("-").map(Number) : num(s));
/** Leaves out what has no figure, so the files hold nothing empty. */
const lean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length)));
const fail = (why) => { throw new Error(why); };

// Chips -----------------------------------------------------------------------------------------------------------

const chipSources = [];
const chips = {};
for (const line of table("chips.txt")) {
  const [code, maker, architecture, nm, process, die, transistors, pages] = line.split(";");
  if (chips[code]) fail(`two rows for chip ${code}`);
  const from = pages.split(" ").map((p) => {
    const at = chipSources.indexOf(p);
    return at >= 0 ? at : chipSources.push(p) - 1;
  });
  chips[code] = lean({ maker, architecture, processNm: num(nm), process, dieMm2: num(die), transistorsM: num(transistors), from });
}

// Cards -----------------------------------------------------------------------------------------------------------

/** What each memory pin moves, from the card's published bandwidth: 448 GB/s over 256 bits is 14 Gbit/s. */
function pinRate(gbs, bus) {
  if (!gbs || !bus) return undefined;
  const rate = (gbs * 8) / bus;
  const round = Math.round(rate * 10) / 10;
  return Math.abs(rate - round) / rate < 0.0025 ? round : Math.round(rate * 100) / 100;
}

const cardPages = [];
function cardRows(file, maker) {
  const rows = [];
  let kind = "", page = "", game = false;
  for (const line of table(file)) {
    const [word, rest] = [line.slice(0, line.indexOf(" ")), line.slice(line.indexOf(" ") + 1)];
    if (word === "kind" && !line.includes(";")) { kind = rest; continue; }
    if (word === "page" && !line.includes(";")) { page = rest; if (!cardPages.includes(page)) cardPages.push(page); continue; }
    if (word === "clock" && !line.includes(";")) { game = rest === "game"; continue; }
    const [name, chip, released, config = "", base, boost, gbs, type, bus, watts, pcie, gb, announced] = line.split(";");
    if (!chips[chip]) fail(`${name} names a chip without a row: ${chip}`);
    const [shaders, tmus, rops, fourth, fifth] = config.split(":").map(num);
    rows.push({
      maker, gb: num(gb), key: gpuKey(name), oem: / OEM$/.test(name),
      spec: lean({
        name: name.replace(/ OEM$/, " (OEM)"), chip, kind, released, announced, shaders, tmus, rops,
        rtCores: fourth, aiCores: fifth, [game ? "gameMhz" : "baseMhz"]: span(base), boostMhz: span(boost),
        memoryType: type, busBits: num(bus), memoryGbps: pinRate(num(gbs), num(bus)), tdpW: span(watts), pcie, from: cardPages.indexOf(page),
      }),
    });
  }
  return rows;
}
const rows = [...cardRows("nvidia.txt", "nvidia"), ...cardRows("amd.txt", "amd"), ...cardRows("intel-gpu.txt", "intel")];

const specs = [];
const specAt = new Map();
function spec(s) {
  const as = JSON.stringify(s);
  if (!specAt.has(as)) specAt.set(as, specs.push(s) - 1);
  return specAt.get(as);
}
const cards = {};
/** An id with one card holds its place in the list, an id several cards share holds all of theirs. */
function put(id, list) {
  const at = [...new Set(list.map(spec))];
  if (at.length) cards[id] = at.length === 1 ? at[0] : at;
}

/** pci.ids' devices for one vendor: id to [chip words, name in brackets]. */
function pciDevices(text, vendor) {
  const found = [];
  let on = false;
  for (const line of text.split("\n")) {
    if (/^[0-9a-f]{4} /.test(line)) on = line.startsWith(vendor);
    else if (/^C /.test(line)) on = false;
    else if (on && /^\t[0-9a-f]{4} /.test(line)) {
      const m = /^\t([0-9a-f]{4}) {2}([^[]*)(?:\[(.*)\])?/.exec(line);
      found.push({ id: m[1], chip: m[2].trim(), name: (m[3] ?? "").trim() });
    }
  }
  return found;
}

/** Where a name's model number starts: at "290X" in "Radeon R9 290X", never at a size like "1024SP" or "8GB". */
const modelAt = (name) => [...name.matchAll(/\S*\d\S*/g)].filter((m) => !/^\d+(SP|GB)$/i.test(m[0])).at(-1)?.index ?? -1;

/** "Radeon RX 6700/6700 XT" is two names, and the second borrows the words before the first one's number. */
function splitNames(raw) {
  const names = [];
  let lead = "";
  for (const part of raw.split("/").map((p) => p.trim()).filter(Boolean)) {
    const at = modelAt(part);
    if (at < 0) { names.push(part); continue; }
    const own = part.slice(0, at);
    if (own) {
      // "R7 370" after "Radeon HD 7970" is still a Radeon.
      const brand = /^(GeForce|Radeon|Arc)\b/.exec(lead)?.[1];
      lead = brand && !new RegExp(`^(${brand}|FirePro|Pro\\b|Barco|Quadro)`, "i").test(own) ? `${brand} ${own}` : own;
      names.push(lead + part.slice(at));
    } else names.push(/^[RM]\d/.test(part) && /^Radeon/.test(lead) ? `Radeon ${part}` : lead + part);
  }
  return names;
}

const pci = await list("pci.ids");

// NVIDIA: pci.ids says which chip an id is, NVIDIA's own driver readme says what the card is called.
const official = {};
for (const line of (await list("nvidia-README.md")).split("\n")) {
  const m = /^\| (?:NVIDIA )?(.+?)\s+\| ([0-9A-F]{4})\s+\|$/.exec(line);
  if (m) official[m[2].toLowerCase()] ??= m[1];
}
const nvidiaRows = rows.filter((r) => r.maker === "nvidia");
for (const d of pciDevices(pci, "10de")) {
  const code = /^(G[A-Z]\d{3}|TU\d{3}|AD\d{3}|GB\d{3})(B?M?)/.exec(d.chip);
  if (!code || !d.name || !chips[code[1]] || /audio|usb|usm/i.test(`${d.chip} ${d.name}`) || /Reserved|Engineering|FAKE|Dev ID/i.test(d.name)) continue;
  const chip = code[1];
  const known = official[d.id] ?? "";
  const raw = d.name.replace(/Geforce/g, "GeForce");
  const laptop = /M$/.test(code[2]) || /Mobile|Laptop|Max-Q/.test(raw) || /\d{3}MX?\b/.test(raw);
  const size = num(/(\d+) ?GB/.exec(raw)?.[1]);
  const oem = /OEM/.test(raw);
  const clean = (s) => s.replace(/ (Lite Hash Rate|Rev\. \w+|Mac Edition|Refresh|OEM)\b/g, "").replace(/ \d+ ?GB(\/\d+ ?GB)?\b/g, "").replace(/ (Mobile|Laptop GPU|Laptop|Max-Q)\b/g, "").trim();
  const found = [];
  for (const one of splitNames(raw.replace(/ \/ GN\S+/, "")).filter((n) => !/^(Max-Q|Mobile|Laptop)/.test(n))) {
    const key = gpuKey(clean(one));
    const wants = (inLaptop) => (r) => {
      const plain = gpuKey(clean(r.spec.name.replace(" (OEM)", "")));
      return plain === key && r.spec.chip === chip && r.oem === oem && (r.spec.kind === "laptop") === inLaptop;
    };
    let hits = nvidiaRows.filter(wants(laptop));
    // The RTX 2050 only ever went into laptops, though pci.ids doesn't say so.
    if (!hits.length && !laptop) hits = nvidiaRows.filter(wants(true));
    if (size) hits = hits.filter((r) => !r.gb || r.gb === size);
    else if (hits.some((r) => !/\dGB/.test(r.spec.name))) hits = hits.filter((r) => !/\dGB/.test(r.spec.name));
    // Thin laptops use the same ids as full-power ones, unless pci.ids knows the id only as "Max-Q". The name says which.
    const full = /Mobile|Laptop/.test(raw) || !/Max-Q/.test(raw);
    if (hits.some((r) => /Max-Q/.test(r.spec.name))) hits = hits.filter((r) => full || /Max-Q/.test(r.spec.name));
    found.push(...hits.map((r) => r.spec));
  }
  if (!found.length) {
    const kind = /GeForce|TITAN|Titan/.test(raw) ? (laptop ? "laptop" : "desktop") : "workstation";
    const name = (known || splitNames(raw)[0]).replace(/ (Lite Hash Rate|Rev\. \w+)\b/g, "");
    found.push({ name, chip, kind });
  }
  put(`10de:${d.id}`, found);
}

// AMD: one device id covers a whole family, and the revision says which card it is.
const AMD_CHIPS = [
  [/Cape Verde|Heathrow|Chelsea|Venus|Tropo/, "Cape Verde"], [/Oland|Mars|Opal|Litho/, "Oland"], [/^Sun|^Jet|Exo/, "Exo"],
  [/Topaz|Weston|Meso/, "Weston"], [/Bonaire|Saturn|Tobago|Strato/, "Bonaire"], [/Pitcairn|Curacao|Trinidad|Wimbledon|Neptune/, "Pitcairn"],
  [/Tahiti|Malta/, "Tahiti"], [/Hawaii|Grenada|Vesuvius/, "Hawaii"], [/Tonga|Amethyst|Antigua/, "Tonga"], [/Fiji/, "Fiji"],
  [/Ellesmere/, "Polaris 10"], [/Polaris 20/, "Polaris 20"], [/Baffin/, "Polaris 11"], [/Lexa/, "Polaris 12"],
  [/Vega 10/, "Vega 10"], [/Vega 12/, "Vega 12"], [/Vega 20/, "Vega 20"], [/Kaveri/, "Kaveri"], [/Kabini|Temash/, "Kabini"], [/Wani|Carrizo/, "Carrizo"],
  [/Stoney/, "Stoney"], [/Picasso/, "Picasso"], [/Raven Ridge/, "Raven Ridge"], [/Renoir/, "Renoir"], [/Cezanne/, "Cezanne"], [/Rembrandt/, "Rembrandt"],
  [/Mendocino/, "Mendocino"], [/Raphael/, "Raphael"], [/Granite Ridge/, "Granite Ridge"], [/Phoenix2|HawkPoint2/, "Phoenix 2"], [/Phoenix1/, "Phoenix"],
  [/HawkPoint1/, "Hawk Point"], [/Strix Halo/, "Strix Halo"], [/^Strix/, "Strix Point"], [/Krackan/, "Krackan Point"],
  [/^Thames|^Turks/, "Turks"], [/^Caicos/, "Caicos"], [/^Cedar/, "Cedar"], [/^(Navi \d\d)/, null],
];
const APUS = ["Kaveri", "Kabini", "Carrizo", "Stoney", "Raven Ridge", "Picasso", "Renoir", "Cezanne", "Rembrandt", "Mendocino", "Raphael", "Granite Ridge", "Phoenix", "Phoenix 2", "Hawk Point", "Strix Point", "Strix Halo", "Krackan Point"];
/** Ellesmere went out as Polaris 10, 20 and 30: the card's name says which. */
const SAME_CHIP = { "Polaris 10": ["Polaris 10", "Polaris 20", "Polaris 30"], "Hawk Point": ["Hawk Point", "Phoenix"] };
const amdRows = rows.filter((r) => r.maker === "amd");
function amdMatch(name, chip) {
  let key = gpuKey(name);
  if (chip === "Polaris 11" && key === "rx 550") key = "rx 550 640sp";
  const hits = amdRows.filter((r) => r.key === key && (SAME_CHIP[chip] ?? [chip]).includes(r.spec.chip));
  return hits.map((r) => (r.spec.chip === "Phoenix" && chip === "Hawk Point" ? { ...r.spec, chip, released: undefined } : r.spec)).map(lean);
}
/** Names that say a family, not a card. */
const VAGUE = /^$|^(rx|r[579]|hd|pro|vega|rx vega|r[579] (m?200x?|fury)|hd \d[0-9]00m?|\d00|custom.*)$|\/|^[0-9a-f]{4}:|^\d+$/;
const amdName = (raw) => raw.replace(/\((TM|R)\)/gi, "").replace(/^(AMD|ATI) /, "").replace(/ (Series|Graphics|GPU)\b/gi, "").replace(/\s+/g, " ").trim();
const amdKind = (name, chip) => (APUS.includes(chip) ? "integrated" : /Pro\b|FirePro|Embedded|Instinct|\bE\d{4}/i.test(name) ? "workstation" : /\d+(M|S)X?\b|\bM\d{3}|Mobile|M XT/.test(name) ? "laptop" : "desktop");
/** Cards pci.ids leaves out of an id's name. */
const ALSO = { "7300": ["Radeon R9 FURY", "Radeon R9 FURY X", "Radeon R9 Nano"], "6798": ["Radeon HD 7970 GHz Edition"], "679a": ["Radeon HD 7950 Boost"] };
const revisions = {};
for (const line of (await list("device_info.cpp")).split("\n")) {
  const m = /\{k\w+, 0x([0-9A-F]{4}), 0x([0-9A-F]+), k\w+, \w+, "[^"]*", "([^"]*)"\}/.exec(line);
  if (m) revisions[`${m[1]}:${m[2].padStart(2, "0")}`.toLowerCase()] = m[3];
}
for (const line of (await list("amdgpu.ids")).split("\n")) {
  const m = /^([0-9A-F]{4}),\s*([0-9A-F]+),\s*(.+)$/.exec(line);
  if (m) revisions[`${m[1]}:${m[2]}`.toLowerCase()] = m[3];
}
for (const d of pciDevices(pci, "1002")) {
  const hit = AMD_CHIPS.find(([re]) => re.test(d.chip));
  if (!hit || !d.name || /audio|usb/i.test(d.chip)) continue;
  const chip = hit[1] ?? hit[0].exec(d.chip)[1];
  if (!chips[chip]) continue;
  const all = [];
  for (const [id, raw] of Object.entries(revisions)) {
    if (!id.startsWith(`${d.id}:`)) continue;
    const name = amdName(raw);
    if (VAGUE.test(gpuKey(name))) continue;
    const found = amdMatch(name, chip);
    put(`1002:${id}`, found.length ? found : [{ name, chip, kind: amdKind(name, chip) }]);
    all.push(...found);
  }
  const named = splitNames(d.name).map(amdName);
  if (/^(Polaris ?\d+|Radeon)$/.test(named[0]) && !all.length) continue;
  const listed = [...named, ...(ALSO[d.id] ?? [])].flatMap((n) => amdMatch(n, chip));
  const family = [...listed, ...all];
  if (family.length) put(`1002:${d.id}`, family);
  else put(`1002:${d.id}`, [{ name: APUS.includes(chip) && VAGUE.test(gpuKey(named[0])) ? "Radeon Graphics" : named[0], chip, kind: amdKind(named[0], chip) }]);
}

// Intel: the kernel's id lists say which processor family or chip an id is, pci.ids and Intel's own runtime name it.
const INTEL_CHIPS = [
  [/^SKL/, "Skylake"], [/^BXT/, "Apollo Lake"], [/^GLK/, "Gemini Lake"], [/^(KBL|AML)/, "Kaby Lake"], [/^CFL/, "Coffee Lake"], [/^WHL/, "Whiskey Lake"],
  [/^CML/, "Comet Lake"], [/^ICL/, "Ice Lake"], [/^EHL/, "Elkhart Lake"], [/^JSL/, "Jasper Lake"], [/^TGL/, "Tiger Lake"], [/^RKL/, "Rocket Lake"], [/^DG1/, "DG1"],
  [/^ADLN/, "Alder Lake-N"], [/^ADL/, "Alder Lake"], [/^RPL/, "Raptor Lake"], [/^(DG2_G10|ATS_M150)/, "ACM-G10"], [/^(DG2_G11|ATS_M75)/, "ACM-G11"], [/^DG2_G12/, "ACM-G12"],
  [/^MTL/, "Meteor Lake"], [/^ARL/, "Arrow Lake"], [/^LNL/, "Lunar Lake"], [/^BMG_G21/, "BMG-G21"], [/^BMG/, "BMG-G31"], [/^PTL/, "Panther Lake"], [/^WCL/, "Wildcat Lake"],
];
const intelChip = {};
let group = "";
for (const line of (await list("pciids.h")).split("\n")) {
  const g = /^#define INTEL_(\w+?)_IDS\(/.exec(line);
  if (g) group = g[1];
  const chip = INTEL_CHIPS.find(([re]) => re.test(group))?.[1];
  for (const m of line.matchAll(/MACRO__\(0x([0-9A-F]{4}),/g)) if (chip) intelChip[m[1].toLowerCase()] ??= chip;
}
const intelName = {};
for (const m of (await list("devices_base.inl")).matchAll(/NAMEDDEVICE\(0x([0-9A-F]{4}), \w+, "([^"]+)"\)/g)) intelName[m[1].toLowerCase()] = m[2].replace(/\((TM|R)\)/g, "").replace(/^Intel /, "").replace(/ GPU$/, "").replace(/^Graphics$/, "Intel Graphics").trim();
const intelRows = rows.filter((r) => r.maker === "intel");
const pciNames = Object.fromEntries(pciDevices(pci, "8086").map((d) => [d.id, d.name || d.chip]));
for (const [id, chip] of Object.entries(intelChip)) {
  let raw = (pciNames[id] ?? "").replace(/ \(.*\)$/, "").replace(/^(Intel )(Arc|Xe)/, "$2");
  if (!/Graphics|Arc/.test(raw) || /Integrated Graphics Controller|^Intel (Xe )?Graphics|^Xe Graphics|Arc Xe/.test(raw)) raw = intelName[id] ?? (/^(ACM|BMG)/.test(chip) ? "Arc Graphics" : "Intel Graphics");
  const found = splitNames(raw).flatMap((n) => intelRows.filter((r) => r.key === gpuKey(n) && r.spec.chip === chip).map((r) => r.spec));
  const kind = /^(ACM|BMG)/.test(chip) ? (/Pro/.test(raw) ? "workstation" : /M$/.test(raw) ? "laptop" : "desktop") : "integrated";
  put(`8086:${id}`, found.length ? found : [{ name: raw, chip, kind }]);
}

// Cards no id above leads to are still found by name.
for (const r of rows) spec(r.spec);

// Processors ------------------------------------------------------------------------------------------------------

const cpuPages = [], groups = [], cpus = {};
for (const file of ["cpus-intel.txt", "cpus-amd.txt"]) {
  const maker = file.includes("intel") ? "intel" : "amd";
  let page = 0;
  for (const line of table(file)) {
    if (line.startsWith("page ")) { const p = line.slice(5); if (!cpuPages.includes(p)) cpuPages.push(p); page = cpuPages.indexOf(p); continue; }
    if (line.startsWith("tile ")) {
      const m = /^tile (.+?) ([\d.]+)(?: (\d+))?$/.exec(line);
      (groups.at(-1).dies ??= []).push(lean({ part: m[1], mm2: Number(m[2]), transistorsM: num(m[3]) }));
      continue;
    }
    if (line.startsWith("group ")) {
      const [codeName, socket, nm, process, memory, pcie, models, die, transistors] = line.slice(6).split(";");
      const link = /^(\d\.\d) x(\d+)$/.exec(pcie ?? "");
      const cpuid = (models ?? "").match(/\d+(\/\d+)?(\([\d,]+\))?/g)?.map((m) => {
        const [, family, model, steppings] = /^(\d+)(?:\/(\d+))?(?:\(([\d,]+)\))?$/.exec(m);
        return lean({ family: Number(family), model: num(model), steppings: steppings?.split(",").map(Number) });
      });
      groups.push(lean({ maker, codeName, socket, processNm: num(nm), process, memory, pcieGen: num(link?.[1]), pcieLanes: num(link?.[2]), cpuid, dieMm2: num(die), transistorsM: num(transistors), from: page }));
      continue;
    }
    const [name, base, turbo, watts, most, released] = line.split(";");
    const full = maker === "intel" && /^[im]\d-/.test(name) ? `Core ${name}` : name;
    const key = cpuKey(full);
    if (cpus[key]) fail(`two rows for ${full}`);
    const mhz = (ghz) => (ghz ? Math.round(Number(ghz) * 1000) : null);
    const row = [groups.length - 1, mhz(base), mhz(turbo), span(watts) ?? null, num(most) ?? null, released || null];
    while (row.at(-1) === null) row.pop();
    cpus[key] = row;
  }
}

// Memory makers ---------------------------------------------------------------------------------------------------

/** The registry's name for each maker seen in PC memory, and the name people know. */
const MEMORY = {
  "Micron Technology": "Micron", "SK Hynix": "SK hynix", Samsung: "Samsung", "Infineon (Siemens)": "Infineon", "Winbond Electronic": "Winbond", "ProMos/Mosel Vitelic": "ProMOS",
  "Smart Modular": "SMART Modular", Kingston: "Kingston", "Mushkin Enhanced Memory": "Mushkin", Mushkin: "Mushkin", "PNY Technologies Inc": "PNY", "Viking Components": "Viking",
  "Transcend Information": "Transcend", Goldenram: "Goldenram", "Apacer Technology": "Apacer", Corsair: "Corsair", "SpecTek Incorporated": "SpecTek", Elpida: "Elpida",
  "Nanya Technology": "Nanya", "Golden Empire": "GeIL", Netlist: "Netlist", "Kingmax Semiconductor": "Kingmax", Swissbit: "Swissbit", OCZ: "OCZ", "Ramaxel Technology": "Ramaxel",
  "A-DATA Technology": "ADATA", "G Skill Intl": "G.Skill", "Team Group Inc": "TeamGroup", "Patriot Memory (PDP Systems)": "Patriot", "Crucial Technology": "Crucial",
  "Virtium Technology Inc": "Virtium", Qimonda: "Qimonda", "Avexir Technologies Corporation": "Avexir", "ASint Technology": "ASint", "Lexar Media": "Lexar", "Lexar Co Limited": "Lexar",
  "ATP Electronics Inc": "ATP", "V-Color Technology Inc": "V-Color", "InnoDisk Corporation": "Innodisk", "Gloway International (HK)": "Gloway", "Gloway International Co Ltd": "Gloway",
  "Wilk Elektronik S.A.": "GOODRAM", "Panram International Corporation": "Panram", "Galaxy Microsystems Ltd": "GALAX", "Essencore Limited": "KLEVV", Essencore: "KLEVV", Lenovo: "Lenovo",
  Asgard: "Asgard", JUHOR: "JUHOR", "ShenZhen Juhor Precision Tech Co Ltd": "JUHOR", "Neo Forza": "Neo Forza", "Shenzhen Longsys Electronics Co Ltd": "Longsys", "Kimtigo Semiconductor (HK) Limited": "Kimtigo",
  CXMT: "CXMT", "Changxin Memory Technology (Shanghai)": "CXMT", "Biwin Semiconductor (HK) Co Ltd": "Biwin", "Biwin Storage Technology Co Ltd": "Biwin", "Thermaltake Technology Co Ltd": "Thermaltake",
  "Kingbank Technology Co Ltd": "KingBank", "PoweV Electronic Technology Co Ltd": "POWEV", "OLOy Technology": "OLOy",
};
/** JEDEC sends each byte with a parity bit on top that makes its count of ones odd. */
const parity = (n) => (n.toString(2).replaceAll("0", "").length % 2 ? n : n | 0x80).toString(16).toUpperCase().padStart(2, "0");
const makers = {};
const seen = new Set();
JSON.parse(await list("jep106.json")).manufacturers.forEach((name, at) => {
  if (!name || !MEMORY[name]) return;
  seen.add(name);
  makers[parity(at >> 8) + parity(at & 0x7f)] = MEMORY[name];
});
for (const name of Object.keys(MEMORY)) if (!seen.has(name)) fail(`the maker list no longer has ${name}`);

// Files -----------------------------------------------------------------------------------------------------------

const sources = (pages) => pages.map(wikiPage);
const PCI = { name: "pci.ids", url: "https://pci-ids.ucw.cz", licence: "BSD-3-Clause" };
const NVIDIA = { name: "NVIDIA open-gpu-kernel-modules README", url: "https://github.com/NVIDIA/open-gpu-kernel-modules", licence: "MIT" };
const AMD = [
  { name: "AMD device_info", url: "https://github.com/GPUOpen-Tools/device_info", licence: "MIT" },
  { name: "libdrm amdgpu.ids", url: "https://gitlab.freedesktop.org/mesa/drm", licence: "MIT" },
];
const INTEL = [
  { name: "Linux include/drm/intel/pciids.h", url: "https://github.com/torvalds/linux/blob/master/include/drm/intel/pciids.h", licence: "MIT" },
  { name: "Intel compute-runtime device names", url: "https://github.com/intel/compute-runtime", licence: "MIT" },
];
const ARK = { name: "Intel product specifications", url: "https://www.intel.com/content/www/us/en/ark.html", licence: "single facts from the maker's own pages" };
const UCODE = { name: "Intel microcode release notes (family, model and stepping)", url: "https://github.com/intel/Intel-Linux-Processor-Microcode-Data-Files", licence: "single facts from the maker's own notes" };
const NVNEWS = { name: "NVIDIA newsroom and GeForce comparison page (RTX 30 announcement, RTX 40 and 50 clocks)", url: "https://www.nvidia.com/en-us/geforce/graphics-cards/compare/", licence: "single facts from the maker's own pages" };
const AMDNEWS = { name: "AMD newsroom (RX 6000M game clocks, R7 and R9 200 release date)", url: "https://ir.amd.com/news-events/press-releases", licence: "single facts from the maker's own pages" };
const dated = (list) => list.map((s) => ({ ...s, fetched: FETCHED }));

fs.mkdirSync(out, { recursive: true });
/** One record a line: small, and a change shows as the lines it touches. */
function write(file, head, parts) {
  const body = parts.map(([key, value]) => {
    const lines = Array.isArray(value) ? value.map((v) => JSON.stringify(v)) : Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`);
    return `${JSON.stringify(key)}:${Array.isArray(value) ? "[" : "{"}\n${lines.join(",\n")}\n${Array.isArray(value) ? "]" : "}"}`;
  });
  const text = `{"licence":${JSON.stringify(head)},\n${body.join(",\n")}\n}\n`;
  JSON.parse(text);
  fs.writeFileSync(path.join(out, file), text);
  console.log(`${file}: ${text.length} bytes`);
}
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
const SHARE = "CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/ . Adapted from the sources below. This file is shared under the same licence.";
write("gpuChips.json", SHARE, [["source", dated(sources(chipSources))], ["chips", chips]]);
write("gpuCards.json", SHARE, [["source", dated([...sources(cardPages), PCI, NVIDIA, ...AMD, ...INTEL, NVNEWS, AMDNEWS])], ["specs", specs], ["cards", sorted(cards)]]);
write("cpus.json", SHARE, [["source", dated([...sources(cpuPages), ARK, UCODE])], ["groups", groups], ["cpus", cpus]]);
write("jedec.json", "MIT, Copyright (c) 2023 Noah Hüsser and Dominik Böhi. Maker names shortened.", [["source", dated([{ name: "jep106 (JEP106BL, February 2025)", url: "https://github.com/Yatekii/jep106", licence: "MIT OR Apache-2.0" }])], ["makers", sorted(makers)]]);
console.log(`${Object.keys(chips).length} chips, ${specs.length} cards, ${Object.keys(cards).length} ids, ${Object.keys(cpus).length} processors, ${Object.keys(makers).length} memory makers`);
