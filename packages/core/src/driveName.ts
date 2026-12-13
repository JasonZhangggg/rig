// What a drive is called on screen.
import type { Disk } from "./telemetry";

const kindName: Record<Disk["media"], string> = { nvme: "NVMe SSD", ssd: "SATA SSD", hdd: "Hard drive", unknown: "Drive" };

/**
 * A drive's name as people read it. Some drives tell Windows a serial-like string in place of their model
 * (a long run of hex digits, such as "0X3311...25000"); those are named by their kind, "NVMe SSD", never by the string.
 * A short maker code such as ST4000DM004 is a real model and stays.
 */
export function driveName(d: Pick<Disk, "model" | "media">): string {
  const m = d.model.trim();
  const digits = (m.match(/\d/g) ?? []).length;
  const raw = !m || /^0x/i.test(m) || (!/\s/.test(m) && m.length >= 20 && digits >= m.length / 3);
  return raw ? kindName[d.media] : m;
}
