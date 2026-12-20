// Starting an installer Rig downloaded: the runInstaller native op. The op names only the place Rig kept the file and a
// few words for the card. Ask may offer it only for a place a {download} step in the same chat keeps a file at
// (`fromDownload`); the helper (Installer.cs) starts it only while it is the exact file its download record says,
// signed by the same listed maker, from a copy only admins can change, behind Windows' permission prompt.

import type { NativeRule } from "./change";
import type { DiffRow } from "./model";
import { DOWNLOADS, downloadPlace } from "./download";
import table from "./rules/downloads.json";

export const INSTALLERS: { kinds: string[]; minutes: number; inTaintedChat: boolean } = table.installers;

export interface RunInstallerOp {
  name: "runInstaller";
  /** The full path of the file, under Rig's downloads folder: a download's own file, or one Rig unpacked from its zip. */
  place: string;
  /** Claude's plain words for what it installs, shown labelled as Claude's. */
  what: string;
}

export const INSTALLER_WORDS = {
  place: `An installer step needs the full path of a file Rig downloaded: the download's own file, or one Rig unpacked from its zip, under ${DOWNLOADS.folder}.`,
  kind: `Rig only starts an installer: a file ending in ${INSTALLERS.kinds.join(" or ")}.`,
  what: "An installer step needs a few plain words on what it installs.",
  notDownloaded: "Rig only starts an installer a {download} step in this chat keeps. Propose the download first, and once it's done, propose {runInstaller} with the place Rig kept the file (or a file in the folder it unpacked).",
  tier: "Starts an installer Rig downloaded, only while it's the exact file Rig kept and the same maker signed it. Rig makes a restore point first. Rig can't undo what an installer does.",
  title: (file: string) => `Ran the installer ${file}`,
  before: "Downloaded, not run yet",
  after: "The installer ran",
  undo: "No. Rig can't undo what an installer does. Uninstall it from Windows' Apps list, or go back to the restore point Rig makes first.",
} as const;

const KINDS = new Set(INSTALLERS.kinds);
const HOSTS = new Set(DOWNLOADS.hosts);
const FOLDER = DOWNLOADS.folder.toLowerCase();
/** A folder or file name in a place: printable ASCII but for the characters Windows won't keep in a name. */
const PART = /^[\x20-\x7e]{1,100}$/;
const BAD = /[<>:"|?*/]/;
const DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;
const MAX_DEPTH = 10;

const end = (name: string) => (name.includes(".") ? name.slice(name.lastIndexOf(".")).toLowerCase() : "");

/**
 * The place as Rig keeps it, or what is wrong with it: a full path under Rig's downloads folder and a listed host, with no
 * part that climbs out, hides a stream or names a device. The folder and host are written Rig's way; the rest as given.
 */
export function installerPlace(raw: unknown): string | { error: string } {
  if (typeof raw !== "string" || raw.length > 400 || !raw.toLowerCase().startsWith(`${FOLDER}\\`)) return { error: INSTALLER_WORDS.place };
  const [host, ...rest] = raw.slice(FOLDER.length + 1).split("\\");
  const parts = [host, ...rest];
  if (!HOSTS.has(host.toLowerCase()) || rest.length === 0 || rest.length > MAX_DEPTH) return { error: INSTALLER_WORDS.place };
  if (parts.some((p) => !PART.test(p) || BAD.test(p) || p === "." || p === ".." || p.endsWith(".") || p.endsWith(" ") || p.startsWith(" ") || DEVICE.test(p.split(".")[0]))) return { error: INSTALLER_WORDS.place };
  if (!KINDS.has(end(rest[rest.length - 1]))) return { error: INSTALLER_WORDS.kind };
  return [DOWNLOADS.folder, host.toLowerCase(), ...rest].join("\\");
}

/**
 * Whether a download with one of these addresses keeps a file at this place: its own file, when that is an installer, or a
 * file inside the folder it unpacks a .zip into.
 */
export function fromDownload(place: string, urls: Iterable<string>): boolean {
  const at = place.toLowerCase();
  for (const url of urls) {
    const kept = downloadPlace({ url });
    if (!kept) continue;
    if (at === kept.file.toLowerCase() && KINDS.has(end(kept.file))) return true;
    if (kept.folder && at.startsWith(`${kept.folder.toLowerCase()}\\`)) return true;
  }
  return false;
}

const WHAT = /^[\x20-\x7e]{1,120}$/;

export function canonicalInstaller(raw: Record<string, unknown>): RunInstallerOp | string {
  const place = installerPlace(raw.place);
  if (typeof place !== "string") return place.error;
  if (typeof raw.what !== "string" || !WHAT.test(raw.what) || !raw.what.trim()) return INSTALLER_WORDS.what;
  return { name: "runInstaller", place, what: raw.what };
}

export const installerFile = (op: Pick<RunInstallerOp, "place">) => op.place.slice(op.place.lastIndexOf("\\") + 1);

export const installerRule: NativeRule<RunInstallerOp> = {
  canonical: canonicalInstaller,
  tier: () => 3,
  admin: true,
  inTaintedChat: INSTALLERS.inTaintedChat === true ? true : undefined,
  reasons: () => [INSTALLER_WORDS.tier],
  title: (op) => INSTALLER_WORDS.title(installerFile(op)),
  // The helper's read is of the file, which the installer doesn't change: how it ended is the result's output.
  rows: (op): DiffRow[] => [[installerFile(op), INSTALLER_WORDS.before, INSTALLER_WORDS.after]],
};
