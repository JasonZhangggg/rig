// The one fact about each part that the parts list says beside its name: how much of it there is.
import { spaceText, type PC, type Part } from "@rig/core";
import { capacityOf } from "./battery/capacity";
import { totalOf } from "./drives/StorageMap";

const spec = (p: Part, k: string) => p.specs.find(([n]) => n === k)?.[1];

/** "8 cores", "8 GB", "32 GB at 2933", "2.3 TB". Undefined where Rig doesn't know. `watts`: on the power supply's label. */
export function partFact(id: string, part: Part, pc: Pick<PC, "drives">, watts?: number): string | undefined {
  switch (id) {
    case "cpu": return /^\d+ cores?/.exec(spec(part, "Cores") ?? "")?.[0];
    case "gpu": return spec(part, "Memory");
    case "ram": { const total = spec(part, "Total"), mts = /^\d+/.exec(spec(part, "Speed") ?? "")?.[0]; return total && (mts ? `${total} at ${mts}` : total); }
    case "ssd": { const all = (pc.drives ?? []).reduce((n, d) => n + totalOf(d), 0); return all > 0 ? spaceText(all) : spec(part, "Size"); }
    case "motherboard": case "board": { const bios = spec(part, "BIOS")?.replace(/ \(.*\)$/, ""); return bios && `BIOS ${bios}`; }
    case "fans": { const n = part.specs.filter(([, v]) => / rpm$/.test(v)).length; return n ? `${n} ${n === 1 ? "fan" : "fans"}` : undefined; }
    case "battery": { const c = capacityOf(part); return c ? `Holds ${c.share}%` : undefined; }
    case "psu": return watts ? `${watts} W` : undefined;
    default: return undefined;
  }
}
