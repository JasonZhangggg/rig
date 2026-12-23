import { fixSteps, stepsFor, type Alert, type AlertKind, type HelpLink, type Issue, type PC, type Severity } from "@rig/core";
import type { Ctx } from "../state";
import { dateText } from "../dateText";
import { askAbout } from "../askAbout";
import { openDetail } from "../components/DetailSheet";

export const partIcon: Record<string, JSX.Element> = {
  cpu: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><rect x="6" y="6" width="12" height="12" rx="2" /><rect x="9.5" y="9.5" width="5" height="5" rx="1" /><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" /></svg>,
  gpu: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><rect x="2" y="6" width="20" height="11" rx="2" /><circle cx="9" cy="11.5" r="3" /><circle cx="16.5" cy="11.5" r="2" /><path d="M5 17v3" /></svg>,
  ram: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><rect x="2" y="7" width="20" height="9" rx="1.5" /><path d="M6 10.5v2M10 10.5v2M14 10.5v2M18 10.5v2M5 16v3M19 16v3" /></svg>,
  ssd: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M3 14h18" /><circle cx="17" cy="17" r="1" fill="currentColor" /></svg>,
  fans: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="1.6" /><path d="M12 10.4c0-3 1-5.4 3.5-5.4M13.6 12c3 0 5.4 1 5.4 3.5M12 13.6c0 3-1 5.4-3.5 5.4M10.4 12c-3 0-5.4-1-5.4-3.5" /></svg>,
  psu: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M13 3 5 13h6l-1 8 8-10h-6z" /></svg>,
  battery: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><rect x="2" y="7" width="18" height="10" rx="2.5" /><path d="M22 10.5v3" /><rect x="4.5" y="9.5" width="11" height="5" rx="1" fill="currentColor" stroke="none" /></svg>,
  board: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3" y="3" width="18" height="18" rx="2" /><rect x="7" y="7" width="6" height="6" rx="1" /><path d="M16 7h2M16 10h2M7 16h11" strokeLinecap="round" /></svg>,
  // Windows itself: updates, virus protection and the firewall (core/src/safety.ts).
  windows: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 5 6v5.5c0 4.3 2.9 7.8 7 9.5 4.1-1.7 7-5.2 7-9.5V6z" /></svg>,
};
partIcon.motherboard = partIcon.board;
/** The connection, for the "Is it my PC or my internet?" check. */
partIcon.network = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M3.5 9.5a12 12 0 0 1 17 0M6.5 12.5a7.5 7.5 0 0 1 11 0M9.5 15.5a3 3 0 0 1 5 0" /><circle cx="12" cy="18.6" r="1" fill="currentColor" stroke="none" /></svg>;

export const shortType = (t: string) => t.replace(" and cooler", "");

/** Makers' names and words a short list doesn't need, at the start of a part's model or anywhere in it. */
const MAKERS = /^(?:AMD|Intel|NVIDIA|GeForce|MSI|ASUS|ASRock|Gigabyte|GIGABYTE|EVGA|Zotac|ZOTAC|Sapphire|PowerColor)\s+/;
/** A board's product line before its chipset: "MAG" in "MAG B650 Tomahawk", "ROG Strix" in "ROG Strix X670E-E". */
const LINE = /^(?:MAG|MPG|MEG|PRO|Pro|ROG(?: STRIX| Strix)?|TUF(?: GAMING| Gaming)?|PRIME|Prime|AORUS|Aorus|Steel Legend)\s+(?=[A-Z]?\d{3})/;
const NOISE = /\s*(?:\((?:R|TM)\)|®|™|\bProcessor\b|\b\d+-Core\b|\bWIFI\b|\bWiFi\b|\bWi-Fi\b)/g;

/**
 * A part's model as a short list shows it, so it fits on one line: without the maker, trademarks or "WIFI", and with
 * words in capitals set in title case. A board drops its product line too. "NVIDIA GeForce RTX 4070 SUPER" reads
 * "RTX 4070 Super"; "MSI MAG B650 TOMAHAWK WIFI" reads "B650 Tomahawk". A name that would be left empty stays as it was.
 */
export function shortModel(name: string) {
  let n = name.replace(NOISE, "").replace(/\s+/g, " ").trim();
  for (let k = 0; k < 3 && MAKERS.test(n); k++) n = n.replace(MAKERS, "");
  n = n.replace(LINE, "");
  n = n.split(" ").map((w) => (/^[A-Z]{4,}$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w)).join(" ");
  return n || name;
}

/** The kind of part on the Upgrades tab for each part on My PC. */
export const shopCatOf: Record<string, string> = { ram: "memory", ssd: "storage", gpu: "gpu", cpu: "cooler", fans: "fans", psu: "psu" };
/** The part on My PC for each kind of part on the Upgrades tab; a processor is its own. */
export const partOfShopCat = (cat: string) => Object.entries(shopCatOf).find(([, c]) => c === cat)?.[0] ?? cat;

/** The page name of the sheet that says what to do about a finding (components/FindingDetail.tsx). It opens over whichever page is on screen. */
export const FINDING = "finding";

/**
 * Whether an issue opens that sheet: one that has steps, or that had only a question for Ask to offer. One with a change
 * of Rig's own opens the change, and one a page deals with (a full drive, a battery's replacement) opens the page.
 */
export const opensSheet = (i: Issue) => i.severity !== "ok" && !i.fix && !i.open && i.go !== "pc" && (i.go === "chat" || /^shutdowns/.test(i.id) || stepsFor(i, { kind: "tower" }).length > 0);

/** What opening an issue does, in a few words: the label on its row and on Home's main button. */
export const issueAction = (i: Issue) => (opensSheet(i) ? "See what to do" : i.action || "Open");

/** Goes where a step's button leads: a part's tab, a page, a detail on it, or a dialog. */
export function followLink(l: HelpLink, ctx: Pick<Ctx, "set" | "go">) {
  if (l.dialog) { ctx.set({ startup: { startupApps: true }, slowLoud: { slowLoud: true }, netCheck: { netCheck: true } }[l.dialog]); return; }
  // Storage and the graphics card keep their details under names of their own.
  if (l.detail) openDetail(l.part === "ssd" ? "storage" : l.part ?? l.go!, l.detail);
  if (l.part) ctx.set({ selected: l.part, tab: l.tab ?? "live" });
  if (l.go) ctx.go(l.go);
}

/** The storage map's Free up space list, which a full drive's finding opens at. */
export const FREE_SPACE_ID = "free-up-space";

/** Opens the drives tab of My PC at its Free up space list. */
export function openFreeSpace(ctx: Pick<Ctx, "set" | "go">) {
  ctx.set({ selected: "ssd", tab: "drives" });
  ctx.go("pc");
  revealWhenShown(FREE_SPACE_ID);
}

// What clicking an issue does everywhere
export function issueGo(i: Issue, pc: PC, ctx: Pick<Ctx, "set" | "go" | "ask" | "review">) {
  if (i.fix) { ctx.review(fixSteps(i.fix), { by: "you", why: i.title }); return; }
  if (i.open === "startup") { ctx.set({ startupApps: true }); return; }
  // A full drive opens the storage map's Free up space list where the PC has a map, and asks Rig where it doesn't.
  if (i.tab === "drives" && pc.drives?.length) { openFreeSpace(ctx); return; }
  if (opensSheet(i)) { openDetail(FINDING, i.id); return; }
  if (i.ask) { ctx.ask(i.ask, { fresh: true, about: [askAbout.finding(i)] }); return; }
  if (i.part && i.go === "upgrades") ctx.set({ shopCat: shopCatOf[i.part] ?? null });
  else if (i.part && i.go === "pc") ctx.set({ selected: i.part, tab: i.tab ?? (pc.parts?.[i.part]?.driver ? "drivers" : "live") });
  ctx.go(i.go);
}

/** Scrolls to an element once the page that holds it has drawn it, giving up after about a second. */
function revealWhenShown(id: string, tries = 60) {
  const el = document.getElementById(id);
  if (el) { el.scrollIntoView?.({ block: "start", behavior: "smooth" }); return; }
  if (tries > 0) requestAnimationFrame(() => revealWhenShown(id, tries - 1));
}

/** How often Rig suggests cleaning the dust out, in days. */
export const CLEAN_EVERY = 90;

/** Days since a moment by the local calendar, as sinceText counts them, so last night is a day ago. */
export const daysSince = (iso?: string, now = Date.now()) =>
  (iso ? Math.max(0, Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 864e5)) : null);

/** A reminder in Things to look at once the last dust clean is overdue. */
export function dustIssue(pc: PC): Issue | null {
  const days = daysSince(pc.cleanedAt);
  if (days == null || days < CLEAN_EVERY || !pc.parts?.fans) return null;
  return {
    id: "dust", severity: "info", part: "fans", go: "pc", action: "See the fans",
    title: "Time to clean the dust out",
    body: `Last cleaned ${days} days ago. Dust makes fans work harder and parts run warmer.`,
  };
}

/** Morning from 5 AM, afternoon from noon, evening from 6 PM until the small hours. */
export function greeting(hour = new Date().getHours()) {
  return hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 18 ? "Good afternoon" : "Good evening";
}

/** The first name to greet someone by. Null when the account's name isn't a name, such as an email address. */
export function firstName(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0];
  if (!first || first.includes("@")) return null;
  return first === first.toLowerCase() ? first[0].toUpperCase() + first.slice(1) : first;
}


/** When an alert's problem started, in the viewer's words: a time today, yesterday, a weekday this week, or a date. */
export function sinceText(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  if (days <= 0) return dateText(d, { hour: "numeric", minute: "2-digit" });
  if (days === 1) return "yesterday";
  if (days < 7) return dateText(d, { weekday: "long" });
  return dateText(d, { month: "short", day: "numeric" });
}

/** An alert as a row in Things to look at. Opening it says what to do, except a full drive, which opens what's safe to clear (issueGo). */
export function alertIssue(a: Alert, now = new Date()): Issue {
  const since = sinceText(a.since, now);
  // A crash or a shutdown is over: it was then, not since then.
  const when = a.kind === "stopped" ? `${since[0].toUpperCase()}${since.slice(1)}` : `Since ${since}`;
  const row = { id: `alert-${a.id}`, severity: a.severity, part: a.part, title: a.title, body: `${when}. ${a.detail}`, figure: a.figure };
  if (a.kind === "drive-full") return { ...row, go: "pc", tab: "drives", ask: a.ask, action: "See what to clear" };
  return { ...row, go: "chat", ask: a.ask, action: "Ask about it" };
}

/** Alerts whose finding has more to say: what happened each time, and what to do in order. */
const TOLD_BY_FINDING: readonly AlertKind[] = ["stopped", "drive-failing", "protection"];

/** The rows for the alerts on show: each one's own, or the finding it covers where that says more. One row per thing. */
export function alertRows(alerts: readonly Alert[], issues: readonly Issue[] = [], now?: Date): Issue[] {
  const rows = alerts.map((a) => (TOLD_BY_FINDING.includes(a.kind) ? issues.find((i) => a.covers?.includes(i.id)) : undefined) ?? alertIssue(a, now));
  return rows.filter((r, n) => rows.findIndex((x) => x.id === r.id) === n);
}

const severityOrder: Record<Severity, number> = { bad: 0, warn: 1, info: 2, ok: 3 };

/** Most severe first. Items of the same severity keep their order. */
export const bySeverity = (items: Issue[]) => [...items].sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

