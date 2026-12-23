// What My PC's Safety tab says at a glance, from everything Rig reads about keeping the PC safe (safety.ts, recovery.ts,
// checkup.ts): a short list of what to do, then one tile for each thing it checks. The tab's title and Home's widget
// both count `todos` and nothing else, so they always agree. Only reads.

import { dayAgo, lastScanAt, type CheckupView } from "./checkup";
import type { DriveMap, PC } from "./model";
import { machineWord } from "./machineWord";
import { recoveryRows, type RecoveryRow } from "./recovery";
import { safetyRows, type SafetyRow, type SecurityFacts } from "./safety";

/** Everything the tab checks, each with a sheet of its own that a link can open. */
export type SafetyTopic = "updates" | "antivirus" | "firewall" | "backup" | "restore" | "encryption" | "autoruns" | "extensions" | "threats" | "privacy" | "hosts" | "repair";

export interface SafetyTodo {
  topic: SafetyTopic;
  title: string;
  /** Why it matters, in a sentence. */
  line: string;
  /** The button, which opens the topic's sheet. */
  action: string;
  /** A problem now, not just something to put right. */
  bad: boolean;
}

export interface SafetyTile { topic: SafetyTopic; label: string; /** Its state in a few words. */ value: string; /** It's on the list of what to do. */ look: boolean }

export interface SafetyView {
  /** One for each topic at most, problems first. */
  todos: SafetyTodo[];
  tiles: SafetyTile[];
  title: string;
}

/** The check-up as far as it got. off: nothing here can read it, as on the website. */
export type CheckupState = CheckupView | "reading" | "failed" | "off";

type Topic = { value: string; todo?: Omit<SafetyTodo, "topic"> };
const CHECKUP_TOPICS = ["autoruns", "extensions", "threats", "privacy", "hosts"] as const;
type CheckupTopic = (typeof CHECKUP_TOPICS)[number];

export const SAFETY_LABEL: Record<SafetyTopic, string> = {
  updates: "Windows updates", antivirus: "Virus protection", firewall: "Firewall", backup: "Backup", restore: "Restore points", encryption: "Drive encryption",
  autoruns: "Starts by itself", extensions: "Browser extensions", threats: "Threats found", privacy: "Camera and microphone", hosts: "Website redirects", repair: "Repair Windows",
};
const ORDER: SafetyTopic[] = ["updates", "antivirus", "firewall", "backup", "restore", "encryption", "autoruns", "extensions", "threats", "privacy", "hosts"];

const DAY = 864e5;
/** Defender in charge and no scan for this long needs one. */
export const SCAN_LOOK_DAYS = 14;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "Updater, Old tool and 3 more". */
const names = (xs: string[]) => {
  const first = xs.slice(0, xs.length > 4 ? 3 : 4), rest = xs.length - first.length;
  return rest ? `${first.join(", ")} and ${rest} more` : first.length < 2 ? first.join("") : `${first.slice(0, -1).join(", ")} and ${first[first.length - 1]}`;
};

function autoruns({ autoruns: all }: CheckupView): Topic {
  if (!all) return { value: "Not read" };
  const others = all.filter((a) => !a.microsoft), odd = others.filter((a) => a.flag), unsure = odd.filter((a) => !a.gone);
  const value = `${plural(others.length, "program")}${odd.length ? `, ${odd.length} to look at` : ""}`;
  if (!odd.length) return { value };
  const one = odd.length === 1 ? odd[0] : null;
  if (!unsure.length) {
    return { value, todo: { bad: false, action: one ? "Look at it" : "Look at them", title: one ? "A leftover still starts by itself" : `${odd.length} leftovers still start by themselves`, line: one ? `${one.name}'s program is gone, so it does nothing. You can turn it off.` : `${names(odd.map((a) => a.name))}. Their programs are gone, so they do nothing.` } };
  }
  if (one) return { value, todo: { bad: false, action: "Look at it", title: `${one.name} starts by itself`, line: `${one.flag === "No valid signature" ? "Rig can't tell who made it" : one.signer ? "It runs from a temporary or downloads folder" : "It isn't signed, and runs from a temporary or downloads folder"}.` } };
  return { value, todo: { bad: false, action: "Look at them", title: `${odd.length} programs that start by themselves need a look`, line: `${names([...unsure, ...odd.filter((a) => a.gone)].map((a) => a.name))}.` } };
}

function extensions({ extensions: all }: CheckupView): Topic {
  if (!all) return { value: "Not read" };
  const odd = all.filter((x) => x.flag);
  const value = !all.length ? "None" : `${all.length}${odd.length ? `, ${odd.length} to look at` : ""}`;
  if (!odd.length) return { value };
  const [x] = odd;
  return { value, todo: { bad: false, ...(odd.length === 1
    ? { action: "Look at it", title: `${x.name} can ${/every site/.test(x.flag!) ? "read every site you open" : "route your traffic"}`, line: `This ${x.browser} extension didn't come from the store.` }
    : { action: "Look at them", title: `${odd.length} browser extensions need a look`, line: `${names(odd.map((e) => e.name))} didn't come from the store.` }) } };
}

function threats({ threats: all }: CheckupView): Topic {
  if (!all) return { value: "Not read" };
  const open = all.filter((t) => t.tone === "bad"), left = all.filter((t) => t.tone === "look" && t.did !== "Allowed by you"), allowed = all.filter((t) => t.did === "Allowed by you");
  if (open.length) return { value: `${open.length} not dealt with`, todo: { bad: true, action: "See what", title: `Defender found ${open.length === 1 ? "a threat" : `${open.length} threats`} it hasn't dealt with`, line: `${names(open.map((t) => t.name))}. Run a scan so Defender tries again.` } };
  if (left.length) return { value: `${left.length} left alone`, todo: { bad: false, action: "See what", title: `Defender left ${left.length === 1 ? "a threat" : `${left.length} threats`} alone`, line: `${names(left.map((t) => t.name))}.` } };
  return { value: !all.length ? "None" : allowed.length ? `${allowed.length} allowed by you` : `${all.length}, all dealt with` };
}

function privacy({ privacy: p }: CheckupView, now: number): Topic {
  if (!p) return { value: "Not read" };
  const all = [...p.camera, ...p.microphone], live = all.find((u) => u.inUse);
  if (live) return { value: `${live.app}, right now` };
  const last = all.filter((u) => u.lastUsedAt).sort((a, b) => b.lastUsedAt! - a.lastUsedAt!)[0];
  return { value: last ? `${last.app}, ${dayAgo(last.lastUsedAt!, now)}` : "Not used" };
}

function hosts({ hosts: h }: CheckupView): Topic {
  if (h.state === "unread") return { value: "Not read" };
  const of = (f: (l: (typeof h.lines)[number]) => boolean) => h.lines.filter(f).flatMap((l) => l.names);
  const blocked = of((l) => l.kind === "blocks"), sent = of((l) => l.kind !== "blocks");
  const value = [blocked.length ? `${plural(blocked.length, "site")} blocked` : "", sent.length ? `${blocked.length ? sent.length : plural(sent.length, "site")} sent elsewhere` : ""].filter(Boolean).join(", ") || "None";
  const bad = of((l) => l.tone === "bad"), look = of((l) => l.tone === "look" && l.kind === "sends"), needed = of((l) => l.tone === "look" && l.kind === "blocks");
  if (bad.length) return { value, todo: { bad: true, action: "See how to fix it", title: `${bad[0]} is sent somewhere else`, line: "That's how a hijack looks. Take it out unless you set it up yourself." } };
  if (look.length) return { value, todo: { bad: false, action: "Look at it", title: `${plural(look.length, "site")} ${look.length === 1 ? "is" : "are"} sent to another address`, line: `${names(look)}. Fine if you or a work app set it up.` } };
  if (needed.length) return { value, todo: { bad: false, action: "Look at it", title: `${plural(needed.length, "site")} Windows or your apps may need ${needed.length === 1 ? "is" : "are"} blocked`, line: `${names(needed)}. Some privacy tools do this on purpose.` } };
  return { value };
}

const CHECKUP: Record<CheckupTopic, (v: CheckupView, now: number) => Topic> = { autoruns, extensions, threats, privacy, hosts };

/** Virus protection, with what the check-up adds: that Defender is in charge and hasn't scanned lately. */
function antivirus(row: SafetyRow, v: CheckupView | null, now: number, word: string): Topic {
  const d = v?.defender, at = d && lastScanAt(d);
  if (d?.state === "off" && row.state === "ok") return { value: "Off", todo: { bad: true, action: "See how", title: "Defender's real-time protection is off", line: "Files you open or download aren't checked." } };
  if (d?.state === "on" && row.state === "ok") {
    if (at == null || now - at > SCAN_LOOK_DAYS * DAY) {
      return { value: at == null ? "On, never scanned" : `On, scanned ${dayAgo(at, now)}`, todo: { bad: false, action: "Run a scan", title: at == null ? `Defender hasn't scanned this ${word} yet` : `Defender last scanned ${dayAgo(at, now)}`, line: "A quick scan takes a few minutes, and you can keep working." } };
    }
    return { value: `On, scanned ${dayAgo(at, now)}` };
  }
  return fromRow(row);
}

const fromRow = (r: Pick<SafetyRow | RecoveryRow, "short" | "todo" | "why">): Topic => ({
  value: r.short, ...(r.todo ? { todo: { title: r.todo.title, line: r.todo.line ?? r.why, action: r.todo.action, bad: !!r.todo.bad } } : {}),
});

/**
 * The tab's title, its list and its tiles. `backedUpElsewhere`: the person said another app or drive keeps a copy, which
 * Rig can't see, so no backup of Windows' own isn't something to do.
 */
export function safetyView(s: SecurityFacts | undefined, drives: DriveMap[] | undefined, checkup: CheckupState, { now = Date.now(), kind, backedUpElsewhere = false, lateCheckFailed = false }: { now?: number; kind?: PC["kind"]; backedUpElsewhere?: boolean; /** The check-up is an older one: the last try at a new one failed. */ lateCheckFailed?: boolean } = {}): SafetyView {
  const rows = [...safetyRows(s, now, kind), ...recoveryRows(s, drives, now, kind)];
  const row = (id: string) => rows.find((r) => r.id === id)!;
  const v = typeof checkup === "string" ? null : checkup;
  const topicOf = (t: SafetyTopic): Topic => {
    if ((CHECKUP_TOPICS as readonly string[]).includes(t)) return v ? CHECKUP[t as CheckupTopic](v, now) : { value: checkup === "reading" ? "Checking…" : "Not read" };
    if (t === "antivirus") return antivirus(row(t) as SafetyRow, v, now, machineWord(kind));
    if (t === "backup" && backedUpElsewhere && row(t).state !== "ok") return { value: "Kept another way" };
    return fromRow(row(t));
  };
  const topics = ORDER.filter((t) => checkup !== "off" || !(CHECKUP_TOPICS as readonly string[]).includes(t)).map((topic) => ({ topic, ...topicOf(topic) }));
  const all = topics.flatMap(({ topic, todo }) => (todo ? [{ topic, ...todo }] : []));
  const todos = [...all.filter((t) => t.bad), ...all.filter((t) => !t.bad)];
  return {
    todos,
    tiles: topics.map(({ topic, value, todo }) => ({ topic, label: SAFETY_LABEL[topic], value, look: !!todo })),
    title: titleOf(todos.length, lateCheckFailed ? "failed" : checkup, topics.map((t) => t.value), row("backup").state === "part" && !backedUpElsewhere),
  };
}

function titleOf(n: number, checkup: CheckupState, values: string[], partBackup: boolean): string {
  const far = checkup === "reading" ? " so far" : "";
  if (n) return `${n === 1 ? "One thing" : `${n} things`} to do${far}`;
  if (values.every((v) => v === "Not read" || v === "Checking…")) return "Not read yet";
  if (far) return `Nothing needs doing${far}`;
  if (checkup === "failed" || values.includes("Not read")) return "Nothing needs doing in what Rig could read";
  return partBackup ? "Nothing needs doing, but only some of your files are backed up" : "Nothing needs doing";
}
