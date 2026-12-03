// Screenshots only: the demo PC as a PC like the one in the report, two NVMe drives and a hard drive on an ASRock H670M Pro RS.
import { readFileSync, writeFileSync } from "node:fs";
const p = "packages/core/src/demo/fixtures/atlas.inventory.json";
const inv = JSON.parse(readFileSync(p, "utf8"));
inv.board = { ...inv.board, manufacturer: "ASRock", product: "H670M Pro RS" };
const [nvme, hdd] = inv.disks;
inv.disks = [nvme, { model: "WD_BLACK SN770 1TB", sizeGb: 1000, media: "nvme", healthPercent: 100, writtenTb: 3.1, status: "healthy", number: 1, powerOnHours: 2100 }, { ...hdd, number: 2 }];
const [c, d] = inv.volumes;
inv.volumes = [c, { letter: "E:", label: "Projects", sizeGb: 931, freeGb: 402, disk: 1 }, { ...d, disk: 2 }];
writeFileSync(p, JSON.stringify(inv, null, 2));
