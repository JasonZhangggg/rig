// A real PC whose memory was once shown wrong: four older Crucial sticks of two part numbers, sold as DDR4-2400 and set
// to 2933 by hand, on a processor made for DDR4-2666. Only what's known of it is here. The board writes 2933 as the
// sticks' own speed too, and their chips weren't read.
import { buildPC, type Inventory, type UnitFacts } from "../../src";

export const PARTS = ["BLS8G4D240FSC.16FARG", "BLS8G4D240FSC.16FARG", "BLS8G4D240FSC.16FBD", "BLS8G4D240FSC.16FBD"];

export const inventory: Inventory = {
  machine: { id: "z370", hostname: "", manufacturer: "", model: "", kind: "tower", os: { name: "", version: "", build: "" } },
  cpu: { name: "Intel Core i7-9700", cores: 8, threads: 8 },
  gpus: [{ name: "NVIDIA GeForce RTX 3070", vendor: "nvidia", integrated: false }],
  board: { manufacturer: "MSI", product: "Z370-A PRO", biosVersion: "" },
  memory: { totalMb: 32768, slotsTotal: 4, modules: PARTS.map((partNumber) => ({ manufacturer: "859B", partNumber, capacityMb: 8192, speedMhz: 2933, smbiosType: 26 })) },
  disks: [], volumes: [], displays: [],
};

const unread = { why: "failed" } as const;
export const units: UnitFacts[] = [
  { part: "cpu", id: "0", name: "Intel Core i7-9700", main: true, facts: { "cpu.brand": "Intel Core i7-9700", "cpu.cores": 8, "cpu.threads": 8 } },
  { part: "gpu", id: "0", name: "NVIDIA GeForce RTX 3070", main: true, facts: { "gpu.name": "NVIDIA GeForce RTX 3070" } },
  { part: "motherboard", id: "0", name: "Z370-A PRO", main: true, facts: { "motherboard.model": "Z370-A PRO" } },
  { part: "ram", id: "all", name: "Memory", main: true, kind: "all", facts: { "ram.total": 32768, "ram.type": "DDR4", "ram.sticks": "4 × 8 GB", "ram.slots": "4 of 4", "ram.speed": 2933, "ram.alike": false, "ram.profile": unread, "ram.timings": unread, "ram.voltage": unread } },
  ...PARTS.map((part, i): UnitFacts => ({ part: "ram", id: `stick ${i + 1}`, name: `Crucial ${part}`, kind: "stick", facts: { "ram.part": part, "ram.maker": "Crucial", "ram.size": 8192, "ram.kind": "DDR4", "ram.now": 2933, "ram.profiles": unread, "ram.jedec": unread } })),
];

export const z370 = { ...buildPC(inventory, null, null), units };
