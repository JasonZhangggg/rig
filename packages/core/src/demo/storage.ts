// What fills the demo PCs' drives, as the helper's folder scan would report it.
// Made up, but sized to fit each fixture's volumes.

import type { FillKind, Inventory, StorageScan } from "../telemetry";
import type { CleanupRead, SpotKind } from "../freeSpace";
import { weekFor } from "./schedule";
import { factOf, type UnitFacts } from "../sheet";
import type { DrivePace } from "../driveLife";
import { KNOWN_FOLDERS, type KnownFolder, type KnownFolderSize, type Launcher } from "../moveFolders";

type Fill = [FillKind, number, ([string, number] | [string, number, Launcher])[]?];

const byLetter: Record<string, Record<string, Fill[]>> = {
  // Atlas after years on one drive, as the web demo shows it: C: nearly full with big Videos and Downloads folders and
  // games, the hard drive beside it roomy. 58 GB free of 1.82 TB.
  towerFull: {
    "C:": [
      ["windows", 41],
      ["apps", 196, [["Adobe", 52], ["NVIDIA Corporation", 14], ["Microsoft Office", 9]]],
      ["games", 386, [["Baldur's Gate 3", 148, "steam"], ["Starfield", 125, "xbox"], ["Counter-Strike 2", 61, "steam"], ["Fortnite", 52, "epic"]]],
      ["files", 1085, [["Videos", 412], ["Downloads", 318], ["Projects", 140], ["Pictures", 96], ["Documents", 41]]],
      ["system", 36],
    ],
    "D:": [
      ["games", 1702, [["Call of Duty", 238], ["Microsoft Flight Simulator", 186], ["Cyberpunk 2077", 78], ["Red Dead Redemption 2", 121], ["Forza Horizon 5", 132]]],
      ["files", 64, [["Backups", 64]]],
    ],
  },
  tower: {
    "C:": [
      ["windows", 41],
      ["apps", 168, [["Adobe", 38], ["NVIDIA Corporation", 14], ["Microsoft Office", 9]]],
      ["games", 236, [["Baldur's Gate 3", 148], ["Counter-Strike 2", 61], ["Rocket League", 27]]],
      ["files", 512, [["Videos", 286], ["Downloads", 121], ["Pictures", 64], ["Documents", 23]]],
      ["system", 36],
    ],
    "D:": [
      ["games", 1702, [["Call of Duty", 238], ["Microsoft Flight Simulator", 186], ["Cyberpunk 2077", 78], ["Red Dead Redemption 2", 121], ["Forza Horizon 5", 132]]],
      ["files", 64, [["Backups", 64]]],
    ],
  },
  laptop: {
    "C:": [
      ["windows", 33],
      ["apps", 92, [["Microsoft Office", 9], ["Zoom", 1]]],
      ["games", 21, [["Minecraft", 12], ["Stardew Valley", 2]]],
      ["files", 208, [["Pictures", 96], ["Documents", 54], ["Downloads", 41]]],
      ["system", 22],
    ],
  },
  gaming: {
    "C:": [
      ["windows", 34],
      ["apps", 74, [["Microsoft Office", 9], ["ASUS", 3], ["NVIDIA Corporation", 2]]],
      ["games", 412, [["Baldur's Gate 3", 148], ["Cyberpunk 2077", 92], ["Counter-Strike 2", 61]]],
      ["files", 191, [["Videos", 84], ["Downloads", 52], ["Documents", 38]]],
      ["system", 26],
    ],
  },
};

/** Atlas's C: in the web demo, nearly full: its free space, in place of the fixture's. */
export const DEMO_FULL_FREE_GB = 58;

/** A known folder the person moved in the demo: which, how big, and from and to which drive letter ("C:", "D:"). */
export interface DemoMoved { name: string; gb: number; from: string; to: string }

/** The demo's folder scan, as if it finished at `at`, on Atlas's full C: when `full`, with the folders moved since. */
export function demoScan(inv: Inventory, at: number, running = false, full = false, moved: DemoMoved[] = []): StorageScan {
  const table = byLetter[full && weekFor(inv) === "tower" ? "towerFull" : weekFor(inv)];
  const volumes = inv.volumes.filter((v) => table[v.letter]).map((v) => ({
    letter: v.letter,
    fills: table[v.letter].map(([kind, gb, top]) => ({ kind, gb, ...(top ? { top: top.map(([name, g, launcher]) => ({ name, gb: g, ...(launcher ? { launcher } : {}) })) } : {}) })),
  }));
  for (const m of moved) {
    const from = volumes.find((v) => v.letter === m.from)?.fills.find((f) => f.kind === "files");
    if (from) { from.gb -= m.gb; from.top = from.top?.filter((t) => t.name !== m.name); }
    const at = volumes.find((v) => v.letter === m.to);
    if (!at) continue;
    let files = at.fills.find((f) => f.kind === "files");
    if (!files) at.fills.push(files = { kind: "files", gb: 0, top: [] });
    files.gb += m.gb;
    files.top = [...(files.top ?? []), { name: m.name, gb: m.gb }].sort((a, b) => b.gb - a.gb).slice(0, 5);
  }
  return { at, running, volumes };
}

/** The demo account's own folder, in each demo PC's Users folder. */
export const DEMO_PROFILE = "C:\\Users\\Alex";

/**
 * Where the demo account's known folders are and how big, as the helper's `step.folders` would answer: sized from the
 * scan's folders of the same names, the rest small. On Atlas's full C:, Documents is kept in OneDrive.
 */
export function demoKnownFolders(inv: Inventory, full: boolean, movedTo: Partial<Record<KnownFolder, string>>): KnownFolderSize[] {
  const table = byLetter[full && weekFor(inv) === "tower" ? "towerFull" : weekFor(inv)];
  const top = table["C:"]?.find(([k]) => k === "files")?.[2] ?? [];
  const small: Record<KnownFolder, number> = { downloads: 2.4, documents: 1.8, pictures: 3.1, videos: 1.2, music: 6.2, desktop: 0.9 };
  return (Object.keys(KNOWN_FOLDERS) as KnownFolder[]).map((id) => {
    const name = KNOWN_FOLDERS[id].name;
    const gb = top.find(([n]) => n === name)?.[1] ?? small[id];
    const oneDrive = full && id === "documents";
    const letter = movedTo[id];
    const path = letter ? `${letter}\\Users\\Alex\\${name}` : oneDrive ? `${DEMO_PROFILE}\\OneDrive\\${name}` : `${DEMO_PROFILE}\\${name}`;
    return { id, path, gb, files: Math.round(gb * 37 + 12), ...(oneDrive ? { oneDrive: true } : {}) };
  });
}

type Spot = [SpotKind, number, string, number?];

/** What the demo PCs' safe-to-clear places hold, as the helper's `cleanup.sizes` would answer. Atlas has about 38 GB to clear. */
const spotsBy: Record<"tower" | "laptop", Spot[]> = {
  tower: [
    ["windowsOld", 18, "C:"], ["userTemp", 4.4, "C:"], ["windowsTemp", 1.6, "C:"], ["updateCache", 4.1, "C:"],
    ["deliveryOptimization", 3.9, "C:"], ["recycleBin", 2.2, "C:"], ["recycleBin", 0.8, "D:"], ["crashDumps", 2.3, "C:"],
    ["thumbnails", 0.7, "C:"], ["oldDownloads", 14.2, "C:", 212],
  ],
  laptop: [
    ["userTemp", 1.9, "C:"], ["windowsTemp", 0.6, "C:"], ["updateCache", 2.8, "C:"], ["deliveryOptimization", 1.2, "C:"],
    ["recycleBin", 0.4, "C:"], ["thumbnails", 0.3, "C:"], ["oldDownloads", 6.5, "C:", 48],
  ],
};

/** Games on Atlas that the demo's history last saw months ago. */
const longAgo: Record<"tower" | "laptop", [string, number][]> = {
  tower: [["Microsoft Flight Simulator", 152], ["Red Dead Redemption 2", 214]],
  laptop: [],
};

/** The demo's answer to "what's safe to clear": the sizes, and when each game last played over the 90 days of history a PC keeps. */
export function demoCleanup(inv: Inventory, now: number, storageSense: boolean): CleanupRead {
  const kind = inv.machine.kind === "laptop" ? "laptop" : "tower";
  const day = 864e5;
  const recent = kind === "tower" ? ["Cyberpunk 2077", "Counter-Strike 2", "Baldur's Gate 3", "Rocket League", "Call of Duty", "Forza Horizon 5"]
    : weekFor(inv) === "gaming" ? ["Counter-Strike 2", "Baldur's Gate 3", "Cyberpunk 2077"] : ["Minecraft", "Stardew Valley"];
  return {
    sizes: { at: now, storageSense, spots: spotsBy[kind].map(([k, gb, drive, files]) => ({ kind: k, gb, drive, ...(files ? { files } : {}) })) },
    played: [...recent.map((name, i) => ({ name, lastPlayed: now - (i + 1) * 2 * day })), ...longAgo[kind].map(([name, days]) => ({ name, lastPlayed: now - days * day }))],
    historyFrom: now - 90 * day,
  };
}

/** The last month of each drive's counters, as if Rig had watched them: its whole life's pace, on eight hours a day. */
export function demoPace(units: readonly UnitFacts[]): Record<string, DrivePace> {
  return Object.fromEntries(units.flatMap((u) => {
    const bytes = factOf(u, "ssd.written"), hours = factOf(u, "ssd.hours");
    return u.part === "ssd" && typeof bytes === "number" && typeof hours === "number" && hours > 0 ? [[u.id, { days: 30, gbADay: (bytes / 1e9 / hours) * 8, hoursADay: 8 }]] : [];
  }));
}
