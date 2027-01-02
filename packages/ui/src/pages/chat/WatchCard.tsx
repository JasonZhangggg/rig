import { useCallback, useEffect, useState } from "react";
import { checkWatch, cleanAskContext, verdictWords, countWords, watchLine, type ChatMessage, type Proposal, type Watch } from "@rig/core";
import { useActions, useAppSelector, useData } from "../../state";
import { dateText } from "../../dateText";

const DAY = 864e5;
const day = (t: number) => dateText(new Date(t), { weekday: "short", month: "short", day: "numeric" });
const when = (t: number) => dateText(new Date(t), { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
/** Tells every watch card on screen to read the watches again, after one was added or stopped. */
const CHANGED = "rig:watches";
export const watchesChanged = () => window.dispatchEvent(new Event(CHANGED));

/** This PC's watches, read again every half minute and whenever one changes. */
export function useWatches(): Watch[] | null {
  const { client } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const [list, setList] = useState<Watch[] | null>(null);
  const read = useCallback(() => { void client.watches?.(pcId).then(setList, () => {}); }, [client, pcId]);
  useEffect(() => {
    if (!client.watches) return;
    read();
    const t = setInterval(read, 30_000);
    window.addEventListener(CHANGED, read);
    return () => { clearInterval(t); window.removeEventListener(CHANGED, read); };
  }, [client, read]);
  return list;
}

/** How far a watch has come, from when it began to its end, as a share. */
const share = (w: Watch, now: number) => Math.min(1, Math.max(0, (now - w.createdAt) / Math.max(1, w.endsAt - w.createdAt)));

/**
 * A watch Rig set up in this chat: what it counts, a bar that runs to its day, and what it found. A check back shows
 * its result as before → after with Rig's verdict, and Undo the fix when the change didn't help.
 */
export function WatchCard({ m }: { m: ChatMessage }) {
  const ref = m.watch!;
  const { client, toggleChange } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const { changes } = useData("changes");
  const all = useWatches();
  const w = all?.find((x) => x.id === ref.id);
  const now = Date.now();
  if (ref.error) return <p className="probe-note warn">Rig couldn't set up that watch: {ref.error}</p>;
  if (!client.watches) return null;
  if (!w) return all ? <p className="probe-note">Rig isn't watching for {ref.label} any more.</p> : null;
  const change = w.change && changes.find((c) => c.id === w.change!.id);
  const left = Math.max(0, Math.ceil((w.endsAt - now) / DAY));
  const title = w.mode === "check" ? (w.result ? "Rig checked back" : `Check back ${day(w.endsAt)}`) : `Watching for ${w.label}`;
  const stop = async () => { await client.stopWatch?.(pcId, w.id); watchesChanged(); };
  return (
    <section className={`proposal watch-card is-${w.state}${w.result ? ` is-${w.result.verdict}` : ""}`} aria-label={title}>
      <div className="proposal-head">
        <h3>{title}</h3>
        <span className="cc-chips">{w.state === "watching"
          ? <span className="chip ok">{left <= 1 ? (w.mode === "check" ? "Tomorrow" : "Last day") : `${left} days left`}</span>
          : w.state === "stopped" ? <span className="state-word">Stopped</span> : <span className="state-word ok">Done</span>}</span>
      </div>
      {w.result ? <Result w={w} /> : (
        <div className="watch-body">
          <p className="watch-line">{w.mode === "check"
            ? <>Rig counts {w.label} since {w.change ? <b>{w.change.title}</b> : "it began"}, against as many days before, and tells you on {day(w.endsAt)}.</>
            : <>Each time it happens until {day(w.endsAt)}, a notification brings you back here.</>}</p>
          {w.state === "watching" && (
            <div className="watch-run">
              <div className="watch-bar" role="progressbar" aria-label="Time watched" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share(w, now) * 100)}><span style={{ width: `${share(w, now) * 100}%` }} /></div>
              <div className="watch-ends faint"><span>Began {day(w.createdAt)}</span><span>{w.mode === "check" ? "Result" : "Ends"} {day(w.endsAt)}</span></div>
            </div>
          )}
          {w.mode === "tell" && (w.hits.length
            ? <ul className="watch-hits" aria-label="When it happened">{w.hits.slice(0, 5).map((t) => <li key={t}><span className="dot warn" aria-hidden="true" />{when(t)}</li>)}</ul>
            : <p className="faint watch-none">Not seen yet.</p>)}
        </div>
      )}
      {(w.state === "watching" || (w.result && change?.status === "applied" && (w.result.verdict === "same" || w.result.verdict === "worse"))) && (
        <div className="proposal-foot">
          {w.state === "watching" && <><span className="faint">It only counts; nothing changes.</span><button className="btn ghost sm" type="button" onClick={() => void stop()}>Stop watching</button></>}
          {w.result && change?.status === "applied" && (w.result.verdict === "same" || w.result.verdict === "worse") && (
            <><span className="faint">The change is still on.</span><button className="btn primary sm" type="button" onClick={() => void toggleChange(change.id)}>Undo the fix</button></>
          )}
        </div>
      )}
    </section>
  );
}

/** A check's result: the count before and since side by side, the line and Rig's verdict, and when each happened. */
function Result({ w }: { w: Watch }) {
  const r = w.result!;
  const tone = r.verdict === "better" || r.verdict === "none" ? "ok" : "warn";
  return (
    <div className="watch-body">
      <div className="watch-compare" aria-label={watchLine(w, r)}>
        <div><span className="label">{r.days} days before</span><b className="watch-n">{r.before}</b></div>
        <span className="watch-arrow" aria-hidden="true">→</span>
        <div><span className="label">{r.days} days since</span><b className={`watch-n ${tone}`}>{r.after}</b></div>
      </div>
      <p className="watch-line">{watchLine(w, r)} <span className={`watch-verdict ${tone}`}>{verdictWords(w, r)}</span></p>
      {r.times.length > 0 && <ul className="watch-hits" aria-label="When it happened">{r.times.slice(0, 5).map((t) => <li key={t}><span className="dot warn" aria-hidden="true" />{when(t)}</li>)}</ul>}
      <p className="faint watch-none">Counted {when(r.at)}.</p>
    </div>
  );
}

/** Something that crashes, freezes, restarts or turns off, in the person's words. A battery that dies is only empty. */
const TROUBLE = /(?<!batter(y|ies) (just |always |suddenly )?)\b(dies|died|dying)\b|(goes?|going|went|is|drops?) dead|power(s|ed|ing)? (itself )?down|(cuts?|cutting) (itself )?(out|off)|los(es?|ing|t) power|lock(s|ed|ing)? up|not responding|unresponsive|crash|blue ?screen|bsod|black screen|(goes?|going|went) black|freez|froze|hang|hung|stutter|restart|reboot|shut(s|ting)? ?(down|off)|(turn|switch|power)(s|ed|ing)? (itself )?off|stop code|0x[0-9a-f]{2,}/i;

/**
 * Under a change applied from the chat, when the chat is about crashes or shutdowns: Check back in 7 days, which counts crashes and shutdowns since it against the
 * week before. Gone once a watch checks that change.
 */
export function CheckBack({ p, chatId }: { p: Proposal; chatId: string | null }) {
  const { client } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const { changes, chat } = useData("changes", "chat");
  const all = useWatches();
  const [busy, setBusy] = useState(false);
  // Counting crashes says nothing about a port opened for a game or a clock that shows seconds.
  const about = chat.some((m) => m.from === "you" && !m.report && [m.text, ...cleanAskContext(m.context).map((c) => c.label ?? "")].some((t) => TROUBLE.test(t)));
  const change = changes.find((c) => c.from?.proposalId === p.id && c.status === "applied");
  // A download alone changes nothing that could crash less.
  const only = p.steps.length > 0 && p.steps.every((s) => s.kind === "native" && s.op.name === "download");
  if (!client.addWatch || only || !about || !change || !all || all.some((w) => w.change?.id === change.id)) return null;
  const add = async () => {
    setBusy(true);
    const w = checkWatch({ what: "problems", mode: "check", days: 7, change_id: change.id }, { id: `w-${Math.random().toString(36).slice(2, 10)}`, machineId: pcId, ...(chatId ? { chatId } : {}), now: Date.now(), changes });
    try { if (typeof w !== "string") await client.addWatch!(pcId, w); } finally { setBusy(false); watchesChanged(); }
  };
  return (
    <div className="check-back">
      <span>Did it help? Rig can count crashes and shutdowns for a week and tell you.</span>
      <button className="btn sm" type="button" disabled={busy} onClick={() => void add()}>Check back in 7 days</button>
    </div>
  );
}

/** The watch cards a check back added under a change, which have no message of their own. */
export function CheckBackCards({ p, skip }: { p: Proposal; skip: ReadonlySet<string> }) {
  const { changes } = useData("changes");
  const all = useWatches();
  const change = changes.find((c) => c.from?.proposalId === p.id);
  const mine = change && all?.filter((w) => w.change?.id === change.id && !skip.has(w.id));
  if (!mine?.length) return null;
  return <>{mine.map((w) => <WatchCard key={w.id} m={{ id: w.id, from: "rig", text: "", watch: { id: w.id, label: w.label, mode: w.mode } }} />)}</>;
}

/** What a watch found, in a line, for a toast or a list. */
export const foundLine = (w: Watch) => (w.result ? watchLine(w, w.result) : `${countWords(w.hits.length, w)} since Rig started watching.`);

/**
 * When something Rig watches for fired and its chat hasn't been opened since, the chat opens the next time Rig's window
 * comes to the front (as it does when the person presses the notification), and once when Rig starts. Only from the
 * Rig app on the PC, which keeps the watches.
 */
export function WatchOpener() {
  const { client, openChat } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  useEffect(() => {
    if (!client.watches || !client.seenWatch || client.kind !== "desktop") return;
    let busy = false;
    const look = async () => {
      if (busy || document.visibilityState === "hidden") return;
      busy = true;
      try {
        const fired = (await client.watches!(pcId)).filter((w) => w.unseen && w.chatId).sort((a, b) => (b.result?.at ?? b.hits[0] ?? 0) - (a.result?.at ?? a.hits[0] ?? 0));
        if (!fired.length) return;
        for (const w of fired) await client.seenWatch!(pcId, w.id);
        await openChat(fired[0].chatId!);
        watchesChanged();
      } catch { /* the next look tries again */ } finally { busy = false; }
    };
    void look();
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => { window.removeEventListener("focus", look); document.removeEventListener("visibilitychange", look); };
  }, [client, pcId, openChat]);
  return null;
}
