// Upgrade ideas worked out from the parts list. No prices yet: those need a
// shop feed, and a made-up price is worse than none.

import { transferRate } from "./diagnose";
import { ratingByPart } from "./memorySpeed";
import { spaceText } from "./space";
import { batteryHolds } from "./battery";
import type { Upgrade } from "./model";
import { builtInWords, hardwareFacts, solderedMemory } from "./shop";
import type { Inventory } from "./telemetry";
import { BATTERY_REPLACE } from "./health";
import { windowsDrive } from "./limits";
import { driveName } from "./driveName";

export function suggestUpgrades(inv: Inventory): Upgrade[] {
  const out: Upgrade[] = [];
  const laptop = inv.machine.kind === "laptop";
  const m = inv.memory;
  const gb = (mb: number) => Math.round(mb / 1024);

  // Memory. Soldered memory takes no sticks, whatever slot count Windows reports.
  const soldered = solderedMemory(inv);
  if (soldered === "likely") {
    // The same fact Upgrades gives (builtInWords), so the two never disagree.
    out.push({ part: "Memory", fit: "check", title: `Memory is ${builtInWords("likely")}`, detail: "Most thin laptops take no memory sticks. Its manual says for sure.", gain: "", price: "" });
  } else if (!soldered && m.slotsTotal && m.modules.length < m.slotsTotal) {
    const first = m.modules[0];
    // What to buy is what the kit was sold as, not what it's been set to run at.
    const speed = ratingByPart(m.modules.map((x) => x.partNumber))?.mts ?? (first?.speedMhz && transferRate(first.speedMhz, first.partNumber));
    const free = m.slotsTotal - m.modules.length;
    out.push({
      part: "Memory", fit: "fits",
      title: `Add ${free} × ${gb(first?.capacityMb ?? 8192)} GB${speed ? ` at ${speed} MT/s` : ""}`,
      detail: `${free} of ${m.slotsTotal} slots are free.${first?.partNumber ? ` Matching your current kit (${first.partNumber}) keeps it stable.` : ""}`,
      gain: gb(m.totalMb) < 32 ? "Helps with heavy multitasking and newer games" : "Only worth it for big projects or virtual machines",
      price: "",
    });
  }

  // Storage
  const total = inv.volumes.reduce((n, v) => n + v.sizeGb, 0);
  const free = inv.volumes.reduce((n, v) => n + v.freeGb, 0);
  const sys = windowsDrive(inv);
  if (total > 0 && sys?.media === "hdd" && !sys.external) {
    // Room isn't what this PC needs most: Windows is on a hard drive.
    const inside = inv.disks.find((d) => d !== sys && !d.external && (d.media === "nvme" || d.media === "ssd") && d.sizeGb >= 200);
    out.push({
      part: "Storage", fit: "check", title: "Move Windows to an SSD", gain: "The biggest difference you can feel", price: "",
      detail: inside ? `Windows runs from a hard drive, and ${driveName(inside)} is already inside. Back up first, then copy Windows to it.` : "Windows runs from a hard drive. Copy it to an SSD with the maker's own tool. Back up first.",
    });
  } else if (total > 0) {
    const gain = free / total < 0.25 ? `Only ${spaceText(free)} free now` : "More room for games and files";
    // Another NVMe drive fits only where Rig knows of a free M.2 slot, the same count Upgrades and the board use.
    const f = hardwareFacts(inv);
    const freeM2 = f.board.m2Slots != null ? f.board.m2Slots - f.storage.nvme : undefined;
    // A drive on a SATA port means the board has SATA ports, so a 2.5-inch SSD is the sure way to add one.
    const sata = inv.disks.some((d) => !d.external && d.media !== "nvme");
    const full = freeM2 != null && freeM2 <= 0 ? "Every M.2 slot is in use. " : "";
    out.push(laptop
      ? { part: "Storage", fit: "check", title: "Swap to a bigger NVMe SSD", detail: "Most laptops have one M.2 slot, so this is a swap. Back up first; Rig can walk you through cloning.", gain, price: "" }
      : freeM2 != null && freeM2 > 0
        ? { part: "Storage", fit: "fits", title: "Add another NVMe SSD", detail: `${freeM2 === 1 ? "One M.2 slot is" : `${freeM2} M.2 slots are`} free on your board.`, gain, price: "" }
        : sata
          ? { part: "Storage", fit: "check", title: "Add a 2.5-inch SATA SSD", detail: `${full}This PC already has a SATA drive, so its board has SATA ports. It needs a free 2.5-inch bay, a SATA cable and a power cable from the power supply.`, gain, price: "" }
          : full
            ? { part: "Storage", fit: "check", title: "Swap to a bigger NVMe SSD", detail: `${full}A bigger drive in place of one you have, or an adapter card, adds room. Back up first; Rig can walk you through cloning.`, gain, price: "" }
            : { part: "Storage", fit: "check", title: "Add another NVMe SSD", detail: "Check your board's manual for a free M.2 slot. Rig can look it up for you.", gain, price: "" });
  }

  // Battery
  const b = inv.battery;
  const wear = batteryHolds(b);
  if (wear != null) {
    out.push(wear < BATTERY_REPLACE
      ? { part: "Battery", fit: "fits", title: "Replace the battery", detail: `It holds ${wear}% of its original charge.`, gain: "Back to full battery life", price: "" }
      : { part: "Battery", fit: "later", title: "Battery replacement", detail: `Most people replace it below ${BATTERY_REPLACE}%.`, gain: "", price: "" });
  }

  // Cooling for towers with a warm GPU is suggested by the health check, not here.
  if (!laptop) out.push({ part: "Cooling", fit: "check", title: "Another case fan", detail: "More intake usually cools the graphics card by a few degrees. Rig can check your case for a free mount and your board for a free fan header.", gain: "A few degrees cooler while gaming", price: "" });

  return out;
}
