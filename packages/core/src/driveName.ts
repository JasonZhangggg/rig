// What a drive is called on screen.
import type { Disk } from "./telemetry";

const kindName: Record<Disk["media"], string> = { nvme: "NVMe SSD", ssd: "SATA SSD", hdd: "Hard drive", unknown: "Drive" };

/**
 * The maker of an NVMe drive by its controller's PCI vendor id (Disk.pciVendor), for drive makers that use their own id.
 * Controller makers whose ids many brands share (Phison 1987, Silicon Motion 126F, MAXIO 1E4B and the like) are left
 * out, as their id doesn't say whose drive it is, and so is Intel's 8086, which its RAID and VMD controllers carry too.
 */
const nvmeMakers: Record<string, string> = {
  "144d": "Samsung",
  "1bb1": "Seagate",
  "15b7": "SanDisk",
  "1c5c": "SK hynix",
  "1344": "Micron",
  "2646": "Kingston",
  "1e0f": "KIOXIA",
  "1179": "Toshiba",
  "1cc1": "ADATA",
};

/**
 * A drive's name as people read it. Some drives tell Windows a serial-like string in place of their model
 * (a long run of hex digits, such as "0X3311...25000"); those are named by their kind, "NVMe SSD", never by the string,
 * with the maker in front when the drive's controller names it ("Seagate NVMe SSD").
 * A short maker code such as ST4000DM004 is a real model and stays.
 */
export function driveName(d: Pick<Disk, "model" | "media" | "pciVendor">): string {
  const m = d.model.trim();
  const digits = (m.match(/\d/g) ?? []).length;
  const raw = !m || /^0x/i.test(m) || (!/\s/.test(m) && m.length >= 20 && digits >= m.length / 3);
  if (!raw) return m;
  const maker = d.media === "nvme" && d.pciVendor ? nvmeMakers[d.pciVendor.toLowerCase()] : undefined;
  return maker ? `${maker} ${kindName[d.media]}` : kindName[d.media];
}
