// The demo's new drive: with `newDrive`, Atlas has a second NVMe SSD fitted but not set up yet, the way Windows shows a
// drive straight out of its box. Setting it up answers the way the helper would (DiskSetup.cs): the same checks on the
// drive's number, serial number and emptiness, the same one-line reads, and afterwards the drive has its letter, its name
// and its free space on the storage map.

import { checkStep, type ApplyReply, type HelperStep, type NativeUndo, type PreviewReply, type Refused } from "../change";
import { bytesGb, canonicalDiskSetup, FS_NAME, type DiskSetupOp } from "../diskSetup";
import { rulesVersion } from "../check";
import type { Disk, Inventory } from "../telemetry";

/** The drive Atlas gets: a Samsung 990 EVO Plus, in its second M.2 slot, as it comes. */
export const DEMO_NEW_DRIVE: Disk = {
  model: "Samsung SSD 990 EVO Plus 1TB", sizeGb: 1000, media: "nvme", healthPercent: 100, writtenTb: 0, status: "healthy", number: 2, powerOnHours: 1,
  link: { lanes: 4, maxLanes: 4, gen: 4, maxGen: 4 },
  blank: { serial: "S7U4NJ0X402183R", bytes: 1_000_204_886_016, style: "raw" },
};

const refused = (refused: string): Refused => ({ status: "refused", why: "refused", refused, commands: [], rulesVersion });
const gb = (bytes: number) => (Math.round(bytesGb(bytes) * 10) / 10).toFixed(1);

/** The helper's line on a disk: "Disk 2 (Samsung SSD 990 EVO Plus 1TB): not set up; 1000204886016 bytes; serial S7U4…". */
export function demoDiskLine(inv: Inventory, disk: Disk): string {
  const bytes = disk.blank?.bytes ?? disk.sizeGb * 1e9;
  const serial = disk.blank?.serial ?? DEMO_NEW_DRIVE.blank!.serial;
  const vol = inv.volumes.find((v) => v.disk === disk.number);
  const state = disk.blank ? (disk.blank.style === "raw" ? "not set up" : `set up as ${disk.blank.style.toUpperCase()}, no partitions`)
    : vol ? `${vol.letter.replace(":", "")}: "${vol.label ?? ""}", ${vol.fs ?? "NTFS"}, ${vol.freeGb.toFixed(1)} GB free of ${vol.sizeGb.toFixed(1)} GB` : "has partitions";
  return `Disk ${disk.number} (${disk.model}): ${state}; ${bytes} bytes; serial ${serial}`;
}

/** Why the helper would refuse this op on this PC now, or null. The same rules as DiskSetup.cs Refusal. */
function demoRefusal(inv: Inventory, op: DiskSetupOp): string | null {
  const disk = inv.disks.find((d) => d.number === op.disk);
  if (!disk) return `Windows doesn't show a Disk ${op.disk} now. Check the drive is plugged in, then look again.`;
  if (inv.volumes.some((v) => v.disk === op.disk && v.letter.toUpperCase() === "C:")) return `Disk ${op.disk} is the drive Windows starts from. Rig never sets it up again.`;
  if (!disk.blank) return `Disk ${op.disk} already has partitions, so it may hold files. Rig only sets up an empty drive.`;
  if (disk.blank.serial !== op.serial) return `Disk ${op.disk} isn't the drive you picked any more: its serial number is different. Nothing ran. Look again.`;
  if (op.letter && inv.volumes.some((v) => v.letter.toUpperCase() === `${op.letter}:`)) return `${op.letter}: is already used by another drive. Pick another letter.`;
  return null;
}

let reads = 0;

/** What the helper would answer when it previews setting up a drive on a demo PC. `op` is kept for the apply. */
export function demoDiskPreview(inv: Inventory, step: HelperStep & { kind: "native" }, tainted: boolean, keep: (nonce: string, op: DiskSetupOp) => void): PreviewReply {
  const verdict = checkStep(step, { tainted });
  if (verdict.status === "refused") return { outcome: "refused", verdict };
  const op = canonicalDiskSetup(step.op as unknown as Record<string, unknown>) as DiskSetupOp;
  const no = demoRefusal(inv, op);
  if (no) return { outcome: "refused", verdict: refused(no) };
  const nonce = `demo-disk-${++reads}`;
  keep(nonce, op);
  return { outcome: "ready", nonce, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), verdict, read: demoDiskLine(inv, inv.disks.find((d) => d.number === op.disk)!), touches: [] };
}

/** Sets the drive up on the demo PC, as the helper would, and answers the same way. */
export function demoDiskApply(inv: Inventory, op: DiskSetupOp): ApplyReply {
  const no = demoRefusal(inv, op);
  if (no) return { outcome: "refused", verdict: refused(no) };
  const disk = inv.disks.find((d) => d.number === op.disk)!;
  const before = demoDiskLine(inv, disk);
  const used = new Set(inv.volumes.map((v) => v.letter[0].toUpperCase()));
  const letter = op.letter ?? "DEFGHIJKLMNOPQRSTUVWXYZ".split("").find((l) => !used.has(l))!;
  const size = Number(gb(disk.blank!.bytes)) - 0.1;
  inv.volumes.push({ letter: `${letter}:`, ...(op.label ? { label: op.label } : {}), sizeGb: size, freeGb: Math.round((size - (op.fs === "ntfs" ? 0.1 : 0)) * 10) / 10, disk: op.disk, fs: FS_NAME[op.fs] });
  delete disk.blank;
  const after = demoDiskLine(inv, disk);
  const undo: NativeUndo = { kind: "native", id: `undo-disk-${op.disk}-${reads}`, outside: [], fingerprint: `demo-disk-${op.disk}`, restorePoint: { seq: 41, name: `Rig: before "Set up Disk ${op.disk}"`, at: new Date().toISOString() } };
  return { outcome: "applied", result: { before, after, touches: [], output: "", alsoChanged: [] }, undo };
}
