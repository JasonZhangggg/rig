// A change started from one of the Safety tab's sheets, on Rig's usual card: it reads as it opens, then waits for the
// person. A scan, an install or a repair can take half an hour, so what runs is kept outside its sheet: close the sheet
// and the tab says what's running and for how long, and the result waits there until it's been looked at.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { helperStep, type HelperStep, type PreviewReply, type RecipeStep, type RigClient, type SafetyTopic, type StepOutcome } from "@rig/core";
import { StepCard } from "../../components/change";
import { useActions, useAppSelector, useMachineWord } from "../../state";

export interface Job {
  /** The card it's on, so its sheet opens with that card again. */
  id: string;
  topic: SafetyTopic;
  step: HelperStep | RecipeStep;
  /** What it is, in a few words that hold while it runs and after: "Quick scan", "Installing 2 updates". */
  doing: string;
  preview: PreviewReply | null;
  outcome: StepOutcome | null;
  /** When it started, while it runs. */
  since: number | null;
  /** Its sheet was closed while it ran. */
  away: boolean;
}

/** The jobs of one PC. */
class Jobs {
  list: Job[] = [];
  private heard = new Set<() => void>();
  subscribe = (f: () => void) => { this.heard.add(f); return () => { this.heard.delete(f); }; };
  get = () => this.list;
  private put(list: Job[]) { this.list = list; this.heard.forEach((f) => f()); }
  find = (id: string) => this.list.find((j) => j.id === id);
  set(id: string, topic: SafetyTopic, step: Job["step"], doing: string, patch: Partial<Job>) {
    const was = this.find(id) ?? { id, topic, step, doing, preview: null, outcome: null, since: null, away: false };
    this.put([...this.list.filter((j) => j.id !== id), { ...was, ...patch }]);
  }
  /** Its card shows again. */
  back(id: string) { const j = this.find(id); if (j?.away) this.put(this.list.map((x) => (x === j ? { ...j, away: false } : x))); }
  /** Its card is gone: one still running goes on, any other is over. */
  leave(id: string) { const j = this.find(id); if (j) this.put(j.since != null ? this.list.map((x) => (x === j ? { ...j, away: true } : x)) : this.list.filter((x) => x !== j)); }
}
const all = new WeakMap<RigClient, Map<string, Jobs>>();
function useStore(): Jobs {
  const { client } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  let mine = all.get(client);
  if (!mine) all.set(client, (mine = new Map()));
  let jobs = mine.get(pcId);
  if (!jobs) mine.set(pcId, (jobs = new Jobs()));
  return jobs;
}

/** What's running, or finished, with its sheet closed. */
export function useAwayJobs(): Job[] {
  const store = useStore();
  return useSyncExternalStore(store.subscribe, store.get, store.get).filter((j) => j.away);
}

/** Which card is open in a sheet. It opens with the card of a job that ran on after the sheet was closed. */
export function useOpenJob(topic: SafetyTopic): [string | null, (id: string | null) => void, Job | undefined] {
  const store = useStore();
  const [first] = useState(() => store.list.find((j) => j.topic === topic && j.away));
  const [open, setOpen] = useState<string | null>(first?.id ?? null);
  return [open, setOpen, first];
}

export function SafetyStep({ id, topic, step, doing, title, why, own, rigBuilt, waits, takes, list, read, onClose, onDone }: {
  id: string;
  topic: SafetyTopic;
  step: HelperStep | RecipeStep;
  /** What it is, while it runs and after: "Quick scan", "Installing 2 updates". */
  doing: string;
  /** The changes log's title and why. */
  title: string;
  why: string;
  /** How to do it yourself, for the card's "Show me how instead". */
  own?: string;
  /** A command Rig wrote itself, by its card's heading. */
  rigBuilt?: string;
  /** Reads only once the person asks, as Windows' repairs do. */
  waits?: boolean;
  /** For one that takes minutes: how long, said beside a moving bar. */
  takes?: string;
  /** What it's working through, under the bar. */
  list?: ReactNode;
  read?: () => Promise<PreviewReply>;
  onClose: () => void;
  /** After it ran or was undone. */
  onDone?: () => void;
}) {
  const { client, toast, refreshChanges } = useActions();
  const store = useStore();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const job = useSyncExternalStore(store.subscribe, () => store.find(id), () => store.find(id));
  const [steps, setSteps] = useState(false);
  // One that was running as this sheet opened: its card can't be pressed again, so only its progress shows.
  const [joined] = useState(() => job?.since != null);
  const set = useCallback((patch: Partial<Job>) => store.set(id, topic, step, doing, patch), [store, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't do that, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const look = () => run(async () => {
    const built = helperStep(step);
    if (typeof built === "string") return;
    set({ outcome: null });
    const preview = read ? await read() : await client.previewStep!(pc.id, built, false);
    if (store.find(id)) set({ preview });
  });
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!waits && !job) void look();
  });
  useEffect(() => { store.back(id); return () => store.leave(id); }, [store, id]);
  const working = async (f: () => Promise<StepOutcome>) => {
    set({ since: Date.now() });
    try { set({ outcome: await f() }); } finally { set({ since: null }); }
    await refreshChanges();
    onDone?.();
  };
  if (steps) {
    return (
      <div className="inline-own">
        <p className="muted">{own}</p>
        <button className="f-link" type="button" onClick={onClose}>Close</button>
      </div>
    );
  }
  const running = job?.since != null;
  return (
    <>
      {/* One that takes minutes has nothing left to press, so its progress stands in for its card. */}
      {running && (takes || joined) ? <Working doing={doing} since={job.since!} takes={takes} list={list} /> : (
        <StepCard step={step} byPerson tidy {...(rigBuilt ? { rigBuilt: { title: rigBuilt } } : {})} preview={job?.preview ?? null} outcome={job?.outcome ?? null} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
          onRead={look}
          onApply={() => run(async () => {
            const preview = store.find(id)?.preview;
            if (preview?.outcome !== "ready" || !client.applyStep) return;
            await working(async () => ({ apply: await client.applyStep!(pc.id, preview.nonce, { title, by: "you", why }) }));
          })}
          onUndo={(force) => run(async () => {
            const outcome = store.find(id)?.outcome;
            if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
            const { undo } = outcome.apply;
            await working(async () => ({ ...outcome, undo: await client.undoStep!(pc.id, undo.id, force) }));
          })}
          onDecline={onClose}
          onSteps={() => (own ? setSteps(true) : onClose())} />
      )}
    </>
  );
}

/** "3 min so far", kept true while it's on screen. */
export function useMinutes(since: number): string {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  const min = Math.floor((now - since) / 60_000);
  return min < 1 ? "Just started" : `${min} min so far`;
}

/** Windows gives no share done, so a moving bar and the minutes so far. */
function Working({ doing, since, takes, list }: { doing: string; since: number; takes?: string; list?: ReactNode }) {
  const so = useMinutes(since);
  return (
    <div className="wu-working" role="status" aria-live="polite">
      <div className="wu-working-bar" aria-hidden="true"><i /></div>
      <p className="wu-line"><b>{doing}…</b> <span className="faint">{so}. {takes ?? ""} You can close this and keep working, but keep Rig open.</span></p>
      {list}
    </div>
  );
}

/** On the tab, for a job whose sheet was closed: what's running, or that it's done, and its sheet. */
export function AwayJob({ job, onSee }: { job: Job; onSee: () => void }) {
  const running = job.since != null;
  const so = useMinutes(job.since ?? Date.now());
  const failed = !running && job.outcome?.apply.outcome !== "applied";
  return (
    <div className="safety-running" role="status">
      <span><b>{job.doing}</b><span className="faint">{running ? `Running. ${so}.` : failed ? "Didn't finish" : "Finished"}</span></span>
      <button type="button" className="btn sm" aria-label={`See: ${job.doing}`} onClick={onSee}>{running ? "See" : "See what happened"}</button>
    </div>
  );
}
