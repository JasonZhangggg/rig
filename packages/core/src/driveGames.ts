// The games the folder scan found on each drive, and the one game a drive could move to a roomier neighbour.
// Free space is shown as space, never counted in games: a count of games that might fit is a guess.

import type { DriveMap } from "./model";

/** A game from the folder scan. `name` is null when its folder doesn't say which game it is. */
export interface GameSize { name: string | null; gb: number }

/** One game to move to a roomier drive. */
export interface MoveOne {
  game: { name: string; gb: number };
  /** The roomier drive, as its letter ("D:") or its model when it has none. */
  to: string;
  /** Load times there: a game moved from an SSD to a hard drive most likely loads slower, and the other way faster. */
  speed?: "slower" | "faster";
}

/** Smaller than this isn't worth listing, or moving. */
const MIN_GB = 1;

/** Folders the scan files under games that aren't one game: launchers' leftovers and their library roots. */
const notAGame = /(^|\s)extras$|^(riot games|steamlibrary|steamapps|common|xboxgames|epic games|gog games|gog galaxy|steam|origin games|ea games|ubisoft game launcher|battle\.net)$/i;
/** A folder name that is an install id rather than a title, like the Xbox app's "Microsoft.624F8B84B80_8wekyb3d8bbwe". */
const idLike = (s: string) => !/\s/.test(s) && /[._]/.test(s) && s.length > 12 && /\d/.test(s);

/**
 * What the scan calls a game, made fit to show: the drive letter Rig adds on drives with several volumes comes off.
 * `undefined` when it isn't a game at all (a launcher's extras), `null` when it's a game whose folder doesn't name it.
 */
export function gameTitle(raw: string): string | null | undefined {
  const name = raw.replace(/\s*\([A-Z]:\)$/i, "").trim();
  if (!name || notAGame.test(name)) return undefined;
  if (idLike(name)) return null;
  return name;
}

/** The games the scan named on a drive, biggest first. */
export function gamesOn(d: DriveMap): GameSize[] {
  const top = d.fills.find((f) => f.kind === "games")?.top ?? [];
  const out: GameSize[] = [];
  for (const t of top) {
    const name = gameTitle(t.name);
    if (name === undefined || !(t.gb >= MIN_GB)) continue;
    out.push({ name, gb: t.gb });
  }
  return out.sort((a, b) => b.gb - a.gb);
}

const letterOf = (d: DriveMap) => d.volumes[0]?.match(/^[A-Z]:/i)?.[0].toUpperCase() ?? d.model;
const fast = (d: DriveMap) => d.media === "nvme" || d.media === "ssd";

/**
 * The single biggest named game on this drive that fits on the roomiest other drive, when there's one with more free space.
 * Null on a drive with nowhere roomier, or nothing that fits there.
 */
export function moveOne(d: DriveMap, all: DriveMap[]): MoveOne | null {
  const free = d.freeGb;
  if (free == null) return null;
  const roomier = all.filter((o) => o !== d && o.freeGb != null && o.freeGb > free).sort((a, b) => b.freeGb! - a.freeGb!)[0];
  if (!roomier) return null;
  const game = gamesOn(d).find((g): g is { name: string; gb: number } => !!g.name && g.gb < roomier.freeGb!);
  if (!game) return null;
  const speed = fast(d) && roomier.media === "hdd" ? "slower" : d.media === "hdd" && fast(roomier) ? "faster" : undefined;
  return { game, to: letterOf(roomier), ...(speed ? { speed } : {}) };
}

