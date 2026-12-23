// "Safe and up to date": Windows updates, virus protection, the firewall and
// backup, as the helper read them (helper/RigHelper/Security.cs). Only reads.
// Rows for the screen and findings for the health score come from the same
// checks here, so the two always agree. What wasn't read stays unknown: a row
// never says something is fine that Rig didn't see.

import type { Finding } from "./diagnose";
import type { PC } from "./model";
import { machineWord } from "./machineWord";
import type { RecoveryFacts } from "./recovery";
import { dayWords as dateWords, pausedUntil, restartSoon, type UpdateList, waitingNow } from "./windowsUpdate";
import { backupView, type FileHistoryFacts, type SystemImage } from "./backups";
import { dayAgo, lastScanAt } from "./checkup";

/** One antivirus Windows Security Center knows about. `upToDate` is missing when Security Center didn't say. */
export interface AntivirusProduct { name: string; enabled: boolean; upToDate?: boolean }

/** Microsoft Defender's own status. Each field is missing when Defender didn't report it. */
export interface DefenderStatus {
  realTime?: boolean;
  /** Whole days since its virus definitions were updated: 0 for anything in the last 24 hours. */
  signatureAgeDays?: number;
  /** Whole days since its last quick scan. */
  quickScanAgeDays?: number;
  /** When its virus definitions were updated, in milliseconds. Missing from older helpers. */
  signatureUpdatedAt?: number;
  /** When its last quick scan finished, in milliseconds. Missing from older helpers. */
  quickScanAt?: number;
  /** When its last full scan finished, in milliseconds. Missing from older helpers, or when it never ran one. */
  fullScanAt?: number;
  /** "Normal" when it's the antivirus in charge; "Passive Mode" and the like when another one is. */
  mode?: string;
}

/** Windows Firewall per network profile, and any other firewall Security Center knows about. A profile it couldn't read is missing. */
export interface FirewallStatus {
  domain?: boolean;
  private?: boolean;
  public?: boolean;
  products?: { name: string; enabled: boolean }[];
}

export interface UpdateStatus {
  /** When Windows last installed an update, in milliseconds. */
  lastInstalledAt?: number;
  /** An installed update waits for a restart. */
  restartPending?: boolean;
  /** About when the restart started waiting, in milliseconds. */
  restartSince?: number;
  /** What Windows Update offers, has hidden and installed lately, and whether it's paused (windowsUpdate.ts). Missing from older helpers. */
  list?: UpdateList;
}

export interface BackupStatus {
  /** When File History last copied files, in milliseconds. Missing when it isn't set up or couldn't be read. */
  fileHistoryAt?: number;
  /** The folders OneDrive keeps a copy of ("Desktop", "Documents", "Pictures"). Empty: none. Missing: couldn't be read. */
  oneDrive?: string[];
  /** File History's own state and drive, read as the person (backups.ts). Missing: couldn't be read, or an older helper. */
  fileHistory?: FileHistoryFacts;
  /** System images Windows Backup and Restore made, newest per drive. Empty: none found. Missing: not read. */
  images?: SystemImage[];
}

/**
 * What the helper read about keeping the PC safe, at the same pace as the other settings. Every part is optional: an older
 * helper sends none of it, and a part Windows didn't answer for is left out (Windows Server has no Security Center).
 */
export interface SecurityFacts {
  /** When it was read, in milliseconds. */
  readAt: number;
  /** Missing: Security Center couldn't be read. Empty: it answered and knows no antivirus. */
  antivirus?: AntivirusProduct[];
  defender?: DefenderStatus;
  firewall?: FirewallStatus;
  updates?: UpdateStatus;
  backup?: BackupStatus;
  /** Restore points and drive encryption (recovery.ts). Missing from helpers before it was read. */
  recovery?: RecoveryFacts;
}

export type SafetyId = "updates" | "antivirus" | "firewall" | "backup";
/** ok: read and fine. look: something needs a look. part: set up, but it doesn't cover everything. none: read, and there's nothing set up. unknown: not read. */
export type SafetyState = "ok" | "look" | "part" | "none" | "unknown";

export interface SafetyRow {
  id: SafetyId;
  title: string;
  state: SafetyState;
  /** The grey line: what Rig read, in a few words. */
  line: string;
  /** A short chip, only when something needs a look. */
  chip?: string;
  /** Its state in two or three words, for its tile on the Safety tab. */
  short: string;
  /** What to do about it, when there's something to do: a title, and the button that opens it. Its line is `why` unless given (safetyTab.ts). */
  todo?: { title: string; line?: string; action: string; bad?: true };
  /** What Details says: why it matters, and what Rig read. */
  why: string;
  /** What to do in Windows, when there's something to do. */
  steps?: string;
  /** The row's one action and the question it starts the chat with. */
  action: string;
  ask: string;
}

const DAY = 864e5;
/** A restart that has waited this long needs a look. */
export const RESTART_LOOK_DAYS = 2;
/** No update installed for this long needs a look. Windows installs one at least every month. */
export const UPDATE_LOOK_DAYS = 45;
/** Defender's virus definitions this old need a look. It updates them every day. */
export const SIGNATURES_LOOK_DAYS = 7;

const daysSince = (t: number, now: number) => Math.max(0, Math.floor((now - t) / DAY));
const agoWords = (days: number) => (days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`);
const midnight = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
/** A time as "today", "yesterday" or "3 days ago", by the local calendar day, not by 24-hour stretches. */
const dayWords = (t: number, now: number) => agoWords(Math.max(0, Math.round((midnight(now) - midnight(t)) / DAY)));
/**
 * Defender's own time when the helper sent it, else its whole-day age, which can't tell today from yesterday: 0 is
 * anything in the last 24 hours.
 */
const defenderWhen = (at: number | undefined, age: number | undefined, now: number) =>
  at != null ? dayWords(at, now) : age == null ? undefined : age === 0 ? "in the last day" : age === 1 ? "a day ago" : `${age} days ago`;
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const isDefender = (name: string) => /defender/i.test(name);

// ----- The four checks -----

type Check = Omit<SafetyRow, "id" | "title"> & { finding?: Omit<Finding, "category" | "id"> & { id: string } };

function updates(u: UpdateStatus | undefined, now: number, w: string): Check {
  const action = "Ask about updates";
  if (!u || (u.lastInstalledAt == null && u.restartPending == null)) {
    return { state: "unknown", short: "Not read", line: "Rig couldn't read Windows Update", why: "Windows didn't say when it last installed an update.", action, ask: `How do I check that Windows Update is working on my ${w}?` };
  }
  const last = u.lastInstalledAt != null ? daysSince(u.lastInstalledAt, now) : null;
  const lastLine = last != null ? `Last update ${dayWords(u.lastInstalledAt!, now)}` : "Rig couldn't tell when the last update was";
  const waited = u.restartPending && u.restartSince != null ? daysSince(u.restartSince, now) : null;
  if (u.restartPending && waited != null && waited >= RESTART_LOOK_DAYS) {
    const since = `${waited} days`;
    return {
      state: "look", chip: "Restart waiting", short: "Restart waiting", line: `${lastLine}, waiting ${since} for a restart`,
      todo: { title: "Restart to finish an update", line: `It has waited ${since}, and isn't protecting this ${w} until then.`, action: "See updates" },
      why: `An update installed ${since} ago and waits for a restart to finish. Until then it isn't protecting this ${w}.`,
      steps: "Save your work, then open Start, Power and choose Update and restart.",
      action: "Ask about it", ask: `A Windows update has waited ${since} for a restart. Is it safe to restart now, and what does it fix?`,
      finding: {
        id: "update-restart", weight: 10, severity: "warn", part: "windows", confidence: "sure", evidence: [`Restart waiting for about ${since}`],
        title: "Restart to finish a Windows update", body: `An update has waited ${since} for a restart. Save your work, then open Start, Power and choose Update and restart.`,
        action: "Ask about it", go: "chat", ask: `A Windows update has waited ${since} for a restart. Is it safe to restart now, and what does it fix?`,
      },
    };
  }
  // What the Windows Update list lower on the tab says, in the same words.
  const paused = pausedUntil(u.list, now), waiting = u.list ? waitingNow(u.list) : [];
  const more = waiting.length ? `${waiting.length} update${waiting.length === 1 ? "" : "s"} waiting` : "";
  if (last != null && last >= UPDATE_LOOK_DAYS) {
    return {
      state: "look", chip: `${last} days`, short: `Last one ${last} days ago`, todo: { title: `No Windows update in ${last} days`, action: "See updates" }, line: [lastLine, paused ? `paused until ${dateWords(paused, now)}` : "", more].filter(Boolean).join(", "),
      why: `Windows usually installs an update at least once a month. The last one here was ${last} days ago${paused ? `, and updates are paused until ${dateWords(paused, now)}` : ", so updates may be paused or failing"}.`,
      steps: `Open Settings, Windows Update, and choose ${paused ? "Resume updates" : "Check for updates. If updates are paused, choose Resume updates"}.`,
      action: "Ask what to do", ask: `Windows hasn't installed an update on my ${w} in ${last} days. How do I get it updating again?`,
      finding: {
        id: "update-old", weight: 15, severity: "warn", part: "windows", confidence: "sure", evidence: [`Last update installed ${last} days ago`],
        title: `No Windows update in ${last} days`, body: "Windows usually installs one every month. Open Settings, Windows Update, and choose Check for updates.",
        action: "Ask what to do", go: "chat", ask: `Windows hasn't installed an update on my ${w} in ${last} days. How do I get it updating again?`,
      },
    };
  }
  if (paused) {
    return {
      state: "look", chip: "Paused", short: `Paused until ${dateWords(paused, now)}`, todo: { title: `Updates are paused until ${dateWords(paused, now)}`, action: "See updates" }, line: [`Paused until ${dateWords(paused, now)}`, more].filter(Boolean).join(", "),
      why: "Windows installs nothing until then, security fixes included.",
      steps: "To get them now, open Settings, Windows Update, and choose Resume updates.",
      action, ask: `Windows updates are paused on my ${w} until ${dateWords(paused, now)}. Should I resume them now?`,
    };
  }
  const security = waiting.filter((x) => x.kind === "security").length;
  const restart = u.restartPending ? "One restart finishes an update. Restart when it suits you." : "";
  const left = !more ? "" : security ? `${security === 1 ? "A security update is" : `${security} security updates are`} waiting. Windows installs ${security === 1 ? "it" : "them"} by itself, or you can start ${security === 1 ? "it" : "them"} now in Windows Update.`
    : waiting.length === 1 ? "The update waiting isn't a security one." : "None of the updates waiting is a security one.";
  // A restart Windows makes by itself soon isn't a problem, but it's the one thing left to do.
  const todo = u.restartPending ? {
    title: "Restart to finish an update", action: "See updates",
    line: [waiting.length ? `${waiting.length} more ${waiting.length === 1 ? "is" : "are"} waiting${security ? `, ${security === waiting.length ? "" : `${security} `}for security` : ""}.` : "", restartSoon(u.list)].filter(Boolean).join(" "),
  } : undefined;
  return {
    state: last != null ? "ok" : "unknown", ...(todo ? { todo } : {}),
    short: u.restartPending ? "Restart waiting" : more ? `${waiting.length} waiting` : last == null ? "Not read" : u.list ? "Up to date" : lastLine,
    line: [lastLine, u.restartPending ? "restart to finish it" : "", more].filter(Boolean).join(", "),
    why: restart && !left && u.list ? "Windows is up to date apart from one restart to finish an update. Restart when it suits you." : [restart, left].filter(Boolean).join(" ") || "Windows installs updates by itself. Rig checks that they keep coming.",
    action, ask: `Is my ${w} up to date with Windows updates?`,
  };
}

function antivirus(products: AntivirusProduct[] | undefined, d: DefenderStatus | undefined, w: string, now: number): Check {
  const action = "Ask about it";
  if (!products && !d) {
    return { state: "unknown", short: "Not read", line: "Rig couldn't read virus protection", why: "Windows Security didn't answer, so Rig can't say which antivirus is on.", action, ask: "How do I check that virus protection is on in Windows?" };
  }
  const on = (products ?? []).filter((p) => p.enabled);
  // Defender in charge: Security Center says so, or with no Security Center (Windows Server) Defender itself says it's on.
  const defenderMode = d?.mode == null || /normal/i.test(d.mode);
  const defenderOn = on.some((p) => isDefender(p.name)) || (defenderMode && d?.realTime === true && !on.some((p) => !isDefender(p.name)));
  if (!on.length && !defenderOn) {
    // Security Center answered with nothing on, or Defender alone answered and said real-time protection is off.
    if (products || d?.realTime === false) {
      const named = products?.[0]?.name ?? "Microsoft Defender";
      return {
        state: "look", chip: "Off", short: "Off", todo: { title: "No virus protection is on", action: "See how", bad: true }, line: products?.length ? `${named} is off` : products ? "No antivirus found" : "Microsoft Defender is off",
        why: "Nothing is checking the files you open, download or install for viruses.",
        steps: "Open Windows Security, Virus & threat protection, and turn on Real-time protection.",
        action: "Ask what to do", ask: "Windows says no virus protection is on. How do I turn it back on?",
        finding: {
          id: "antivirus-off", weight: 30, severity: "bad", part: "windows", confidence: "sure", evidence: [products?.length ? `${named} reports it is off` : products ? "Windows Security knows no antivirus" : "Defender reports real-time protection off"],
          title: "No virus protection is on", body: "Files you open or download aren't checked. Open Windows Security, Virus & threat protection, and turn on Real-time protection.",
          action: "Ask what to do", go: "chat", ask: "Windows says no virus protection is on. How do I turn it back on?",
        },
      };
    }
    return { state: "unknown", short: "Not read", line: "Rig couldn't tell if virus protection is on", why: "Microsoft Defender answered without saying whether it's on.", action, ask: "How do I check that virus protection is on in Windows?" };
  }
  if (defenderOn) {
    const age = d?.signatureUpdatedAt != null ? daysSince(d.signatureUpdatedAt, now) : d?.signatureAgeDays;
    const updated = defenderWhen(d?.signatureUpdatedAt, d?.signatureAgeDays, now);
    if (age != null && age > SIGNATURES_LOOK_DAYS) {
      return {
        state: "look", chip: `${age} days old`, short: "Out of date", line: `Microsoft Defender, on, updated ${updated}`,
        why: `Defender checks files against a list of known viruses that it updates every day. Its list is ${age} days old, so it can miss new ones.`,
        todo: { title: "Virus protection is out of date", line: `Its list of known viruses is ${age} days old, so it can miss new ones.`, action: "See how" },
        steps: "Open Windows Security, Virus & threat protection, and under Protection updates choose Check for updates.",
        action: "Ask what to do", ask: `Microsoft Defender's virus definitions are ${age} days old. How do I get them updating again?`,
        finding: {
          id: "defender-signatures", weight: 15, severity: "warn", part: "windows", confidence: "sure", evidence: [`Virus definitions last updated ${age} days ago`],
          title: `Virus definitions are ${age} days old`, body: "Defender updates them every day, so new viruses can slip by. Open Windows Security, Virus & threat protection, and choose Check for updates.",
          action: "Ask what to do", go: "chat", ask: `Microsoft Defender's virus definitions are ${age} days old. How do I get them updating again?`,
        },
      };
    }
    const scanned = d && lastScanAt(d);
    const scan = scanned != null ? dayAgo(scanned, now) : defenderWhen(undefined, d?.quickScanAgeDays, now);
    return {
      state: "ok", short: scan ? `On, scanned ${scan}` : "On", line: updated ? `Microsoft Defender, on, updated ${updated}` : "Microsoft Defender, on",
      why: `Defender checks files as you open them${scan ? `, and last scanned the ${w} ${scan}` : ""}.`,
      action, ask: `Is Microsoft Defender enough protection for my ${w}?`,
    };
  }
  const p = on[0];
  if (p.upToDate === false) {
    return {
      state: "look", chip: "Out of date", short: "Out of date", todo: { title: `${p.name} is out of date`, line: "Its virus list is behind, so it can miss new viruses.", action: "See how" }, line: `${p.name}, on, out of date`,
      why: `${p.name} tells Windows its virus list is out of date, so it can miss new viruses.`,
      steps: `Open ${p.name} and run its update.`,
      action: "Ask what to do", ask: `${p.name} says it's out of date. How do I update it?`,
      finding: {
        id: "antivirus-old", weight: 10, severity: "warn", part: "windows", confidence: "sure", evidence: [`${p.name} reports it is out of date`],
        title: `${p.name} is out of date`, body: `Its virus list is behind, so new viruses can slip by. Open ${p.name} and run its update.`,
        action: "Ask what to do", go: "chat", ask: `${p.name} says it's out of date. How do I update it?`,
      },
    };
  }
  return { state: "ok", short: `${p.name} is on`, line: `${p.name}, on`, why: `${p.name} checks files as you open them, and tells Windows it's up to date.`, action, ask: `Is ${p.name} enough protection for my ${w}?` };
}

const PROFILES = [["domain", "work domain"], ["private", "private"], ["public", "public"]] as const;

function firewall(f: FirewallStatus | undefined, w: string): Check {
  const action = "Ask about it";
  const read = PROFILES.filter(([k]) => f?.[k] != null);
  if (!f || !read.length) {
    return { state: "unknown", short: "Not read", line: "Rig couldn't read the firewall", why: "Windows Firewall didn't answer, so Rig can't say whether it's on.", action, ask: "How do I check that Windows Firewall is on?" };
  }
  const off = read.filter(([k]) => f[k] === false).map(([, w]) => w);
  const other = f.products?.find((p) => p.enabled && !/windows|defender/i.test(p.name));
  if (!off.length) {
    return {
      state: "ok", short: "On", line: read.length === 3 ? "On for every network" : `On for ${list(read.map(([, w]) => w))} networks`,
      why: `Windows Firewall keeps other devices on your networks from reaching this ${w} uninvited.`,
      action, ask: `Is Windows Firewall set up well on my ${w}?`,
    };
  }
  const where = `${list(off)} networks`;
  if (other) {
    return { state: "ok", short: `${other.name} is on`, line: `${other.name}, on`, why: `Windows Firewall is off on ${where}, and ${other.name} looks after those instead.`, action, ask: `Is ${other.name} protecting my ${w} instead of Windows Firewall?` };
  }
  return {
    state: "look", chip: "Off", short: `Off on ${where}`, todo: { title: `The firewall is off on ${where}`, line: `Other devices there can reach this ${w}.`, action: "See how", bad: true }, line: `Off on ${where}`,
    why: `Other devices on ${where} can reach this ${w} while the firewall is off there.`,
    steps: `Open Windows Security, Firewall & network protection, and turn it on for ${where}.`,
    action: "Ask what to do", ask: `Windows Firewall is off on ${where}. Should I turn it back on?`,
    finding: {
      id: "firewall-off", weight: 25, severity: "bad", part: "windows", confidence: "sure", evidence: [`Windows Firewall off on ${where}`],
      title: `Windows Firewall is off on ${where}`, body: `Other devices there can reach this ${w}. Open Windows Security, Firewall & network protection, and turn it on.`,
      action: "Ask what to do", go: "chat", ask: `Windows Firewall is off on ${where}. Should I turn it back on?`,
    },
  };
}

/** The backup row says what the backup card lower on the tab does: both come from backupView. */
function backup(s: SecurityFacts | undefined, now: number): Check {
  const v = backupView(s, now);
  const action = "Ask about backup";
  if (v.verdict === "unknown") {
    return { state: "unknown", short: "Not read", line: v.kept || "Rig couldn't tell", why: v.line, action, ask: "What's the easiest way to back up my files on Windows?" };
  }
  if (v.verdict === "not") {
    return { state: "none", short: v.kept ? "Stopped" : "Nothing set up", todo: { title: "Your files aren't backed up", line: v.kept ? `${v.kept}. If a drive failed, what you changed since would be gone.` : "If a drive failed, the files on it would be gone.", action: "Set up a backup" }, line: v.kept || "No File History or OneDrive folder backup", why: `${v.kept ? v.line.replace(`${v.kept}. `, "") : v.line} Another backup app may still be keeping a copy.`, action, ask: "What's the easiest way to back up my files on Windows?" };
  }
  const at = s?.backup?.fileHistoryAt;
  return {
    state: v.verdict === "backedUp" ? "ok" : "part", short: v.verdict === "backedUp" ? (at != null ? `Copied ${dayWords(at, now)}` : "Backed up") : v.stale ? "Out of date" : v.rows.slice(0, 4).some((r) => r.state === "yes") ? "Some of your files" : "No recent copy",
    ...(v.stale ? { todo: { title: "Your backup is out of date", line: `File History last copied ${dayWords(at!, now)}. Plug in its drive so it catches up.`, action: "See backup" } } : {}),
    line: v.kept, why: v.line, action, ask: "Is my backup enough if my drive fails?",
  };
}

const TITLES: Record<SafetyId, string> = { updates: "Windows updates", antivirus: "Virus protection", firewall: "Firewall", backup: "Backup" };

function checks(s: SecurityFacts | undefined, now: number, kind?: PC["kind"]): [SafetyId, Check][] {
  const w = machineWord(kind);
  return [["updates", updates(s?.updates, now, w)], ["antivirus", antivirus(s?.antivirus, s?.defender, w, now)], ["firewall", firewall(s?.firewall, w)], ["backup", backup(s, now)]];
}

/** The four rows, in order. With nothing read, all four say so. */
export function safetyRows(s: SecurityFacts | undefined, now = Date.now(), kind?: PC["kind"]): SafetyRow[] {
  return checks(s, now, kind).map(([id, { finding: _f, ...c }]) => ({ id, title: TITLES[id], ...c }));
}

/** The health findings for what needs a look, under "Drivers and updates". None when nothing was read. */
export function safetyFindings(s: SecurityFacts | undefined, now = Date.now(), kind?: PC["kind"]): Finding[] {
  if (!s) return [];
  return checks(s, now, kind).flatMap(([, c]) => (c.finding ? [{ ...c.finding, category: "Drivers and updates" }] : []));
}

/** A short line for the whole section: how many need a look. */
export function safetySummary(rows: readonly Pick<SafetyRow, "state">[]): string {
  const look = rows.filter((r) => r.state === "look").length;
  if (look) return look === 1 ? "One thing needs a look" : `${look} things need a look`;
  if (rows.every((r) => r.state === "unknown")) return "Not read yet";
  return rows.some((r) => r.state === "unknown") ? "Nothing needs a look in what Rig could read" : "Nothing needs a look";
}
