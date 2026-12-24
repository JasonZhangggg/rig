// "What's wrong?": a short check that starts from what the person feels, with no AI. At most two questions, then Rig's
// own reads rule causes in or out, then one thing to try at a time until something helps. Each problem is a table
// (guides.ts); this is the one engine that runs them all, and it only looks. What it leads to is what Rig already has: a
// page, a finding's steps, or one of Rig's own cards, each with its usual approval.
//
// Pure: the same readings and answers always give the same checks and the same causes, on the desktop, the website and
// in the demo. The screen (ui components/Guided.tsx) makes the reads and keeps where the person got to.

import type { ActionCall } from "./actions";
import type { HelperStep } from "./change";
import type { AlertKind, HelpLink, HistoryPoint, Issue, PC } from "./model";
import type { DevicesRead } from "./devices";
import type { DriversRead } from "./drivers";
import type { CleanupRead } from "./freeSpace";
import type { FirmwareState } from "./biosCard";
import type { GameReadyRead } from "./gameReady";
import type { NetworkReading } from "./network";
import type { CrashCausesView } from "./crashCauses";
import type { PCEvent, ProcessUse } from "./recordings";
import type { RunningApp } from "./running";
import type { RecipeStep } from "./shorthand";
import type { SleepWakeView } from "./sleepWake";
import type { WatchWhat } from "./watches";

/** What each read gives. The PC itself is always there. */
export interface GuideReads {
  /** The last 30 days, one point for every ten minutes. */
  history: readonly HistoryPoint[];
  /** The last day, for what was going on just now. */
  today: readonly HistoryPoint[];
  events: readonly PCEvent[];
  running: { processes: readonly ProcessUse[] | null; apps: readonly RunningApp[] | null };
  network: NetworkReading;
  sleep: SleepWakeView;
  devices: DevicesRead;
  drivers: DriversRead;
  crashes: CrashCausesView;
  games: GameReadyRead;
  firmware: FirmwareState;
  space: CleanupRead;
  /** When Windows last started, in ms. */
  started: number;
}
export type ReadId = keyof GuideReads;
/** What has come back so far. Missing: on its way. Null: it couldn't be read, or not from here. */
export type GuideFacts = { [K in ReadId]?: GuideReads[K] | null } & { pc: PC; now: number };

/** What the person picked, by question. */
export type GuideAnswers = Readonly<Record<string, string>>;

export interface GuideChoice {
  id: string;
  say: string;
  /** It's really another problem, which goes on from here with its first question answered. */
  to?: { guide: GuideId; answers?: GuideAnswers };
}
export interface GuideQuestion {
  id: string;
  ask: string;
  /** What there is to pick from. A list made from a read is "reading" until it's back. One choice or none isn't asked. */
  choices: readonly GuideChoice[] | ((f: GuideFacts, a: GuideAnswers) => readonly GuideChoice[] | "reading");
  /** The reads its list waits for. */
  needs?: readonly ReadId[];
  when?: (a: GuideAnswers) => boolean;
}

/** What a step's button does. */
export type GuideDo =
  /** Opens a page, a detail or a dialog. `app`: that app's row in Right now. */
  | { kind: "open"; link: HelpLink & { app?: string } }
  /** One of Rig's own changes, on its usual card. */
  | { kind: "card"; label: string; step: HelperStep | RecipeStep; /** The changes log's title. */ title: string; /** How to do it by hand. */ own: string; /** For a command Rig wrote itself: its card's heading. */ rigBuilt?: string }
  /** A change from Rig's catalog, on the review sheet. */
  | { kind: "review"; label: string; fix: ActionCall[] };

/** The one thing to try. */
export interface GuideStep {
  title: string;
  detail: string;
  /** Things to do by hand, in order. */
  lines?: string[];
  do?: GuideDo;
  /** What to ask once it's done, for one that looks for the cause rather than clears it: "Did it find an error?" "Did that help?" when it isn't said. */
  ask?: string;
  /** What a yes to that means, and what comes next. */
  then?: string;
}

/** One possible cause, and the one thing to try for it. */
export interface GuideCause {
  id: string;
  /** What it is: "Memory is 94% full". */
  title: string;
  why?: string;
  /** Something Rig read points to it. Otherwise it's worth trying, and nothing Rig can read settles it. */
  likely: boolean;
  /** Higher first, 50 when it isn't said. */
  rank?: number;
  /** What there is to try, where several causes lead to the same thing ("memory-test"), so it's only tried once. */
  about?: string;
  step: GuideStep;
}

/** What one check found. Null: it says nothing about this PC, so it isn't listed. */
export type GuideLook =
  | { tone: "ok" | "look" | "quiet"; says: string; causes?: GuideCause[] }
  | null;

export interface GuideCheck {
  id: string;
  /** What's checked: "Memory". */
  label: string;
  needs?: readonly ReadId[];
  when?: (a: GuideAnswers) => boolean;
  look: (f: GuideFacts, a: GuideAnswers) => GuideLook;
}

export type GuideId = "slow" | "hot" | "loud" | "crashes" | "turns-off" | "freezes" | "sleep" | "space" | "internet" | "sound" | "games" | "device";

/** How Rig would know that it came back: something it can count in Windows' log, or an alert it raises anyway. */
export type GuideBack = { watch: Exclude<WatchWhat, "log"> } | { alert: AlertKind };

export interface Guide {
  id: GuideId;
  /** How a person says it: "It's slow". */
  say: string;
  questions: readonly GuideQuestion[];
  checks: readonly GuideCheck[];
  /** What to try that no reading can settle, in order, after everything Rig ruled in. */
  also: (f: GuideFacts, a: GuideAnswers) => GuideCause[];
  back?: (a: GuideAnswers) => GuideBack | null;
}

/** The most questions a guide asks. */
export const GUIDE_QUESTIONS = 2;
/** The most things to try before Rig offers Ask: past this it's no longer a short check. */
export const GUIDE_TRIES = 6;

// ----- Questions -----

/** The next question to ask, or null when there's nothing left to ask. "reading": its list isn't back yet. */
export function nextQuestion(g: Guide, f: GuideFacts, a: GuideAnswers): { q: GuideQuestion; choices: readonly GuideChoice[] | "reading"; n: number; of: number } | null {
  // A question is counted while its list is on its way: only one that turns out to have nothing to pick from drops out.
  const asked = g.questions.filter((q) => !q.when || q.when(a)).map((q) => ({ q, choices: typeof q.choices === "function" ? q.choices(f, a) : q.choices })).filter((x) => x.q.id in a || x.choices === "reading" || x.choices.length > 1).slice(0, GUIDE_QUESTIONS);
  const n = asked.findIndex((x) => !(x.q.id in a));
  return n < 0 ? null : { ...asked[n], n: n + 1, of: asked.length };
}

/** Every read a guide could use for what's been answered so far, so they can start while the person reads the question. When it last started is always one: it says whether a restart is worth suggesting. */
export const guideNeeds = (g: Guide, a: GuideAnswers): ReadId[] =>
  [...new Set<ReadId>(["started", ...g.checks.filter((c) => !c.when || c.when(a)).flatMap((c) => c.needs ?? []), ...g.questions.filter((q) => !q.when || q.when(a)).flatMap((q) => q.needs ?? [])])];

// ----- Checks -----

export interface CheckRow {
  id: string;
  label: string;
  /** reading: on its way. look: it points to a cause. quiet: it says nothing either way. unread: it couldn't be read. */
  state: "reading" | "ok" | "look" | "quiet" | "unread";
  says: string;
}

function looks(g: Guide, f: GuideFacts, a: GuideAnswers): { row: CheckRow; causes: GuideCause[] }[] {
  return g.checks.filter((c) => !c.when || c.when(a)).flatMap((check): { row: CheckRow; causes: GuideCause[] }[] => {
    const { id, label } = check, needs = check.needs ?? [];
    if (needs.some((n) => f[n] === undefined)) return [{ row: { id, label, state: "reading", says: "" }, causes: [] }];
    if (needs.some((n) => f[n] === null)) return [{ row: { id, label, state: "unread", says: "Couldn't read it" }, causes: [] }];
    const l = check.look(f, a);
    return l ? [{ row: { id, label, state: l.tone, says: l.says }, causes: l.causes ?? [] }] : [];
  });
}

/** The checks in order, with what each found so far. */
export const guideRows = (g: Guide, f: GuideFacts, a: GuideAnswers): CheckRow[] => looks(g, f, a).map((l) => l.row);
export const checksDone = (rows: readonly CheckRow[]) => rows.every((r) => r.state !== "reading");

const same = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** A test finds the cause, it doesn't clear it, wherever it's met. */
const TESTS: Record<string, Pick<GuideStep, "ask" | "then">> = {
  "memory-test": { ask: "Did it find an error?", then: "Then the memory is the cause. Its page says what to do next." },
  "load-test": { ask: "Did it turn off, freeze or stop early?", then: "Then it gives way under load, which points at power or heat. The test's own result says what to do next." },
};
/** What to try, in order: what the readings point to, likeliest first, then what's worth trying anyway. The same thing is never there twice. */
export function guideCauses(g: Guide, f: GuideFacts, a: GuideAnswers): GuideCause[] {
  const found = looks(g, f, a).flatMap((l) => l.causes).map((c, n) => ({ c, n })).sort((x, y) => (y.c.rank ?? 50) - (x.c.rank ?? 50) || x.n - y.n).map((x) => x.c);
  const out: GuideCause[] = [];
  for (const c of [...found, ...g.also(f, a)]) if (!out.some((o) => o.id === c.id || (o.about ?? o.id) === (c.about ?? c.id) || same(o.step.title) === same(c.step.title))) out.push(c);
  return out.slice(0, GUIDE_TRIES).map((c) => (c.about && TESTS[c.about] ? { ...c, step: { ...TESTS[c.about], ...c.step } } : c));
}

// ----- Words -----

/** What was picked, in words: "Most of the time". */
export function answerWords(g: Guide, f: GuideFacts, a: GuideAnswers): string[] {
  return g.questions.filter((q) => q.id in a).flatMap((q) => {
    const list = typeof q.choices === "function" ? q.choices(f, a) : q.choices;
    const c = list === "reading" ? undefined : list.find((x) => x.id === a[q.id]);
    return c ? [`${q.ask} ${c.say}.`] : [];
  });
}

/** The question for Ask once everything was tried: what's wrong, what was answered and read, and what didn't help. */
export function guideQuestion(g: Guide, name: string, answered: readonly string[], rows: readonly CheckRow[], tried: readonly Pick<GuideCause, "step">[], skipped: readonly Pick<GuideCause, "step">[] = []): string {
  const list = (cs: readonly Pick<GuideCause, "step">[]) => cs.map((t) => t.step.title.charAt(0).toLowerCase() + t.step.title.slice(1)).join("; ");
  const read = rows.filter((r) => r.state === "ok" || r.state === "look").map((r) => `${r.label}: ${r.says}`);
  return [
    `${name}: ${g.say.charAt(0).toLowerCase()}${g.say.slice(1)}.`,
    ...answered,
    read.length ? `Rig checked ${read.join("; ")}.` : "",
    tried.length ? `I tried these and none helped: ${list(tried)}.` : "",
    skipped.length ? `I haven't tried these: ${list(skipped)}.` : "",
    "What else could it be?",
  ].filter(Boolean).join(" ");
}

// ----- Findings as causes -----

/** What a finding's step tries, in the words the tables use for the same thing (guides.ts). */
const ABOUT: Record<string, string> = { memory: "memory-test", load: "load-test", overclock: "stock", driver: "gpu-driver", drivers: "drivers", dust: "dust", repair: "repair", bios: "bios", paste: "paste", service: "service", air: "more-air" };
/** Steps that only look, or keep files safe: right in a finding's own list, but nothing that could have helped. */
const NOT_A_TRY = /^(cause|backup|drive|watch|heat|check)$/;
const RANK: Record<Issue["severity"], number> = { bad: 90, warn: 80, info: 45, ok: 0 };
/** A finding Rig already has, as causes: one for each of the first few things to do about it. `stepsOf` gives those (helpSteps.ts). */
export function issueCauses(i: Issue, steps: readonly { id: string; title: string; detail: string; open?: HelpLink }[], most = 3, rank = RANK[i.severity]): GuideCause[] {
  const base = { title: i.title, why: i.body, likely: true };
  if (i.fix?.length) return [{ ...base, id: i.id, rank, step: { title: i.action, detail: "Rig shows what changes first, and you can undo it.", do: { kind: "review", label: "Review", fix: i.fix } } }];
  return steps.filter((s) => !NOT_A_TRY.test(s.id)).slice(0, most).map((s, n) => ({ ...base, id: `${i.id}/${s.id}`, ...(ABOUT[s.id] ? { about: ABOUT[s.id] } : {}), rank: rank - n * 0.1, step: { title: s.title, detail: `${/^disk-/.test(i.id) && n === 0 ? "Back up what matters first. " : ""}${s.detail}`, ...(s.open ? { do: { kind: "open" as const, link: s.open } } : {}) } }));
}
