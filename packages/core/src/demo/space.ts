// What's on the demo PCs' drives, folder by folder, as the helper's worker would read it for the drill-down
// (`step.space`) and for duplicates (`step.dupes`). Made up, sized to roughly fit each PC's storage map. The tree is a
// live copy per demo PC: sending something to the Recycle Bin takes it out, and Undo puts it back.

import { cleanDupes, cleanSpace, type DupeRead, type SpaceFolder } from "../clearSpace";
import { DEMO_PROFILE } from "./storage";

export interface DemoNode {
  name: string;
  /** A file's size in gigabytes; a folder adds up its children. */
  gb?: number;
  /** Last changed, days ago. */
  days?: number;
  kids?: DemoNode[];
  /** Files beyond the ones named, for a folder's count. */
  more?: number;
}

const f = (name: string, gb: number, days = 30): DemoNode => ({ name, gb, days });
const d = (name: string, kids: DemoNode[], more = 0): DemoNode => ({ name, kids, more });
/** A folder Rig never opens further in the demo: its size alone. */
const lump = (name: string, gb: number, files = 400, days = 20): DemoNode => ({ name, kids: [{ name: "…", gb, days }], more: files });

const user = DEMO_PROFILE.split("\\").pop()!;

function tower(): Record<string, DemoNode> {
  return {
    "C:": d("C:", [
      lump("Windows", 41, 182_000, 3),
      d("Program Files", [lump("Adobe", 38, 9200), lump("NVIDIA Corporation", 14, 2100), lump("Microsoft Office", 9, 5400), lump("Common Files", 4, 3100), lump("WindowsApps", 22, 41_000)]),
      d("Program Files (x86)", [d("Steam", [d("steamapps", [d("common", [lump("Baldur's Gate 3", 148, 3100, 9), lump("Counter-Strike 2", 61, 1800, 2), lump("Rocket League", 27, 900, 40)])]), lump("logs", 0.2, 60, 1)])]),
      lump("ProgramData", 18, 21_000, 2),
      d("Users", [
        d(user, [
          d("Videos", [
            d("Captures", [f("Cyberpunk 2077 2025-11-02 21-14-08.mp4", 18.4, 49), f("Baldur's Gate 3 2025-12-01 22-40-12.mp4", 12.2, 20), f("Counter-Strike 2 clutch.mp4", 2.6, 6)], 41),
            d("OBS", [f("2024-08-14 19-02-55.mkv", 46.8, 494), f("2024-09-30 20-11-03.mkv", 38.1, 447), f("2025-03-12 18-45-10.mkv", 29.5, 284), f("2025-07-04 21-30-00.mkv", 22.9, 170)], 12),
            d("Wedding", [f("wedding-raw-camera-a.mov", 52.3, 610), f("wedding-raw-camera-b.mov", 41.0, 610), f("wedding-highlights.mp4", 4.2, 600)], 18),
            f("Screen Recording 2025-10-21.mp4", 1.4, 61),
          ], 6),
          d("Downloads", [
            f("Win11_24H2_English_x64.iso", 5.8, 210), f("Win11_24H2_English_x64 (1).iso", 5.8, 208), f("wedding-highlights.mp4", 4.2, 590),
            f("DaVinci_Resolve_19.1_Windows.zip", 3.4, 120), f("ubuntu-24.04.1-desktop-amd64.iso", 5.9, 160), f("Steam-backup-BG3.zip", 31.2, 330),
            f("Photos-2023-export.zip", 2.4, 400), f("NVIDIA-driver-566.36.exe", 0.7, 25), d("Old installers", [f("Adobe_Premiere_2023.zip", 8.9, 520), f("Office_2019.img", 4.1, 900)], 44),
          ], 380),
          d("Pictures", [d("2023", [f("Photos-2023-export.zip", 2.4, 401), lump("Phone", 21, 3200, 380)], 0), d("2024", [lump("Phone", 24, 3900, 30)], 0), lump("Screenshots", 2.1, 1400, 2)]),
          d("Documents", [lump("Projects", 12, 2400, 5), f("taxes-2024.pdf", 0.01, 260), lump("Zoom", 6.8, 30, 90), lump("My Games", 1.2, 140, 4)], 210),
          d("Music", [lump("iTunes", 6.2, 1900, 700)]),
          d("Desktop", [f("Untitled.blend", 0.9, 12)], 30),
          d("AppData", [d("Local", [lump("Temp", 4.4, 9100, 1), lump("NVIDIA", 2.3, 300, 2), lump("Google", 5.1, 2200, 1), lump("Discord", 1.1, 600, 1)]), lump("Roaming", 7.4, 5100, 1)]),
        ]),
        lump("Public", 0.4, 60, 300),
      ]),
      f("pagefile.sys", 32, 1),
      f("hiberfil.sys", 3.2, 1),
    ]),
    "D:": d("D:", [
      d("SteamLibrary", [d("steamapps", [d("common", [lump("Call of Duty", 238, 4100, 3), lump("Microsoft Flight Simulator", 186, 9000, 152), lump("Cyberpunk 2077", 78, 2200, 150), lump("Red Dead Redemption 2", 121, 1400, 214), lump("Forza Horizon 5", 132, 3900, 6)])])]),
      d("Backups", [d("Videos", [f("wedding-highlights.mp4", 4.2, 590)]), f("Pictures 2023.zip", 2.4, 399), lump("Phone backup 2022", 49, 6200, 700), f("Steam-backup-BG3.zip", 31.2, 329)]),
      lump("$Recycle.Bin", 0.8, 12, 4),
    ]),
  };
}

function laptop(): Record<string, DemoNode> {
  return {
    "C:": d("C:", [
      lump("Windows", 33, 160_000, 3),
      d("Program Files", [lump("Microsoft Office", 9, 5400), lump("Zoom", 1, 300), lump("WindowsApps", 18, 32_000)]),
      lump("Program Files (x86)", 12, 6100),
      lump("ProgramData", 9, 12_000, 2),
      d("Users", [
        d(user, [
          d("Pictures", [lump("Camera Roll", 61, 9800, 30), d("Holiday 2024", [f("IMG_4410.MOV", 3.1, 140), f("IMG_4410 (1).MOV", 3.1, 142), f("IMG_4502.MOV", 2.2, 138)], 420), lump("Screenshots", 1.4, 900, 1)]),
          d("Documents", [lump("School", 21, 3100, 12), f("thesis-final.docx", 0.04, 200), f("thesis-final (2).docx", 0.04, 199), lump("Zoom", 9.6, 40, 100)], 300),
          d("Downloads", [f("Zoom_recording_2024-03-02.mp4", 2.8, 290), f("Win11_24H2_English_x64.iso", 5.8, 210), f("Minecraft-world-backup.zip", 1.9, 400), f("IMG_4410.MOV", 3.1, 141)], 140),
          d("AppData", [d("Local", [lump("Temp", 1.9, 3100, 1), lump("Google", 4.2, 1800, 1)]), lump("Roaming", 3.1, 2100, 1)]),
          lump("Desktop", 0.6, 40, 8),
        ]),
      ]),
      f("pagefile.sys", 16, 1),
      f("hiberfil.sys", 6.4, 1),
    ]),
  };
}

/** A fresh copy of a demo PC's drives, by its kind. */
export const demoDrives = (kind: "tower" | "laptop"): Record<string, DemoNode> => (kind === "tower" ? tower() : laptop());

const GB = 1024 ** 3;
const bytesOf = (n: DemoNode): number => (n.kids ? n.kids.reduce((s, k) => s + bytesOf(k), 0) : Math.round((n.gb ?? 0) * GB));
const filesOf = (n: DemoNode): number => (n.kids ? n.kids.reduce((s, k) => s + filesOf(k), 0) + (n.more ?? 0) : 1);
const newest = (n: DemoNode): number => (n.kids ? Math.min(...n.kids.map(newest), 9999) : n.days ?? 30);

/** The node at a path, or null. */
export function demoNode(drives: Record<string, DemoNode>, path: string): DemoNode | null {
  const [drive, ...rest] = path.replace(/\\+$/, "").split("\\");
  let at: DemoNode | undefined = drives[drive.toUpperCase()];
  for (const part of rest) at = at?.kids?.find((k) => k.name.toLowerCase() === part.toLowerCase());
  return at ?? null;
}

/** What the worker would answer for one folder: its children biggest first, and the rest past the first 40. */
export function demoSpace(drives: Record<string, DemoNode>, path: string, now: number): SpaceFolder {
  const node = demoNode(drives, path);
  if (!node?.kids) throw new Error("Rig couldn't open that folder.");
  const top = `${path.replace(/\\+$/, "")}${/^[A-Za-z]:$/.test(path.replace(/\\+$/, "")) ? "\\" : ""}`;
  const kids = node.kids.filter((k) => k.name !== "…").map((k) => ({
    name: k.name, kind: k.kids ? "folder" : "file", bytes: bytesOf(k), ...(k.kids ? { files: filesOf(k) } : {}), modified: now - newest(k) * 864e5,
  })).sort((a, b) => b.bytes - a.bytes);
  const rest = kids.slice(40);
  return cleanSpace({ path: top, entries: kids.slice(0, 40), bytes: bytesOf(node), ...(rest.length ? { rest: { count: rest.length, bytes: rest.reduce((n, k) => n + k.bytes, 0) } } : {}) });
}

/** Every file in the drives, with its path. */
function* walk(n: DemoNode, path: string): Generator<{ path: string; node: DemoNode }> {
  for (const k of n.kids ?? []) {
    if (k.name === "…") continue;
    const p = `${path}\\${k.name}`;
    if (k.kids) yield* walk(k, p);
    else yield { path: p, node: k };
  }
}

/**
 * Duplicates as the worker would find them: files of 20 MB and up with the same name stem and size in the person's own
 * folders and on other drives (the demo's stand-in for the same contents). Windows', apps' and games' folders aren't
 * looked in.
 */
export function demoDupes(drives: Record<string, DemoNode>, now: number): DupeRead {
  const roots: [string, DemoNode | null][] = [[DEMO_PROFILE, demoNode(drives, DEMO_PROFILE)], ...Object.keys(drives).filter((l) => l !== "C:").map((l) => [`${l}\\Backups`, demoNode(drives, `${l}\\Backups`)] as [string, DemoNode | null])];
  const by = new Map<string, { path: string; modified: number }[]>();
  for (const [root, node] of roots) {
    if (!node) continue;
    for (const { path, node: file } of walk(node, root)) {
      if (path.includes("\\AppData\\") || (file.gb ?? 0) < 0.02) continue;
      const key = `${file.name.replace(/ \(\d+\)(?=\.[^.]+$)/, "").replace(/^Pictures 2023\.zip$/, "Photos-2023-export.zip").toLowerCase()}|${file.gb}`;
      by.set(key, [...(by.get(key) ?? []), { path, modified: now - (file.days ?? 30) * 864e5 }]);
    }
  }
  const groups = [...by].filter(([, list]) => list.length > 1).map(([key, files]) => ({ bytes: Math.round(Number(key.split("|")[1]) * GB), files }));
  return cleanDupes({ groups, looked: ["your folders", ...Object.keys(drives).filter((l) => l !== "C:")] });
}

/** Takes the node at a path out of the tree, for the Recycle Bin, and says where it was. */
export function demoTake(drives: Record<string, DemoNode>, path: string): { node: DemoNode; parent: string; at: number } | null {
  const t = path.replace(/\\+$/, "");
  const parent = t.slice(0, t.lastIndexOf("\\"));
  const p = demoNode(drives, parent.length === 2 ? `${parent}\\` : parent);
  const at = p?.kids?.findIndex((k) => k.name.toLowerCase() === t.slice(t.lastIndexOf("\\") + 1).toLowerCase()) ?? -1;
  if (!p?.kids || at < 0) return null;
  const [node] = p.kids.splice(at, 1);
  return { node, parent, at };
}

/** Puts a node back where it was. */
export function demoPutBack(drives: Record<string, DemoNode>, taken: { node: DemoNode; parent: string; at: number }): boolean {
  const p = demoNode(drives, taken.parent.length === 2 ? `${taken.parent}\\` : taken.parent);
  if (!p?.kids || p.kids.some((k) => k.name.toLowerCase() === taken.node.name.toLowerCase())) return false;
  p.kids.splice(Math.min(taken.at, p.kids.length), 0, taken.node);
  return true;
}

export const demoBytes = bytesOf;
