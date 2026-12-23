// The Sleep and wake tab of My PC: the verdict as its title; the things that wake it or keep it awake, each with the one
// button that stops it; then the last seven nights as small tracks with a dot for each time the PC woke, and a line for
// everything allowed to wake it, whose sheet has the rest (packages/core/src/sleepWake.ts). Read by the helper when the
// tab opens, only in the Rig app on the PC itself. Each fix is Rig's own step on its usual card, with the value now and an
// Undo: a device stopped from waking the PC, an app's requests to stay awake ignored, and wake timers turned off for the
// power plan (a catalog fix, in the review sheet). A laptop's battery page keeps its own list of what each sleep cost.

import { memo, useState, type ReactNode } from "react";
import {
  deviceWhy, fixSteps, NIGHT_OVER_H, onItsOwn, sleepHeadline, TIMER_SETTING_LABEL, timerWhen, topNightWaker, wakeDeviceName, WAKE_KIND_LABEL, wakeTimersOff, WAKE_WORDS,
  type AwakeReason, type SleepWakeView, type WakeDevice, type WakeEvent, type WakeKind, type WakeTimerItem,
} from "@rig/core";
import { DetailSheet, useDetail } from "../../components/DetailSheet";
import { InlineStep } from "../../components/InlineStep";
import { OpenButton, OpenCard, useHeld } from "../../components/InPlace";
import { OpenRow, OpenRows, RowCard } from "../../components/OpenRows";
import { ReviewButton } from "../../components/ReviewButton";
import { CheckAgain, ReadFailed, useAt, useRead } from "../../reads";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";

const H = 3_600_000;
/** Each night's track runs from 8 PM to 8 AM. */
const FROM_H = 20, SPAN_H = 12;
const NIGHTS = 7;

export const SleepWakeTab = memo(function SleepWakeTab() {
  const { client } = useActions();
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name, kind: c.pc.kind }));
  const word = useMachineWord();
  const here = useHere();
  const read = useRead<SleepWakeView>("sleepWake", here && client.sleepWake && ((id) => client.sleepWake!(id)));
  const at = useAt(read.state === "read" ? read.at : 0);

  if (read.state === "off") {
    return (
      <div className="mt sw">
        <section aria-labelledby="sw-h">
          <h2 id="sw-h" className="mt-h">Sleep and wake</h2>
          <p className="muted">Rig reads what keeps {pc.name} awake and what wakes it from the Rig app on {pc.name}.</p>
        </section>
      </div>
    );
  }
  if (read.state === "reading") return <Waiting />;
  if (read.state === "failed") {
    return (
      <div className="mt sw">
        <section aria-labelledby="sw-h">
          <h2 id="sw-h" className="mt-h">Rig couldn't read sleep and wake</h2>
          <ReadFailed read={read} what="sleep and wake" said />
        </section>
      </div>
    );
  }
  return <Read v={read.value} laptop={pc.kind === "laptop"} word={word} head={<span className="faint sw-age">From {at} <CheckAgain read={read} /></span>} failed={<ReadFailed read={read} what="these" />} onDone={read.again} />;
});

/** The page's own shape while Windows answers, so nothing moves when it does. */
function Waiting() {
  const lines = (n: number) => <div className="dv-found">{Array.from({ length: n }, (_, i) => <i key={i} className="dv-find"><i className="ph ph-line" /></i>)}</div>;
  return (
    <div className="mt sw" aria-busy="true">
      <section aria-labelledby="sw-h">
        <div className="sw-top"><h2 id="sw-h" className="mt-h">Reading sleep and wake…</h2></div>
        <p className="sw-line" role="status">Rig is asking Windows what woke it and what keeps it awake.</p>
        <div className="dv-card loading" aria-hidden="true">{lines(4)}</div>
      </section>
      <div className="sw-grid loading" aria-hidden="true"><div className="dv-card sw-wait" /><div className="dv-card">{lines(4)}</div></div>
    </div>
  );
}

/** One thing that wakes it or keeps it awake, on the list under the title. `act` is what its button does, where Rig can. */
interface Cause { key: string; title: string; line: string; act?: "device" | "app" | "timers" }

function Read({ v, laptop, word, head, failed, onDone }: { v: SleepWakeView; laptop: boolean; word: string; head: ReactNode; failed: ReactNode; onDone: () => void }) {
  const verdict = sleepHeadline(v, word), top = topNightWaker(v);
  const [detail, setDetail] = useDetail("sleep");
  const [open, setOpen] = useState<string | null>(null);
  const timersOn = !!v.timerSetting && (v.timerSetting.ac !== "off" || (laptop && v.timerSetting.dc !== "off"));
  const order: WakeDevice["kind"][] = ["network", "wifi", "mouse", "keyboard", "other"];
  const devices = [...v.devices].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  // The one that woke it most at night, by Windows' own name for it: wakeName drops (R) and the like, so compare loosely.
  const fold = (s: string) => s.toLowerCase().replace(/\((r|tm|c)\)/g, "").replace(/[^a-z0-9]/g, "");
  const isTop = (d: WakeDevice) => !!top && (d.label ? d.label === top.name : fold(d.name).startsWith(fold(top.name).slice(0, 12)));
  const waker = devices.find(isTop);
  const next = v.timers.find((t) => t.at);
  const causes = useHeld<Cause>([
    ...(waker && top ? [{ key: `device:${waker.name}`, title: `${wakeDeviceName(waker)} woke it ${top.times} ${top.times === 1 ? "time" : "times"}`, line: deviceWhy(waker, word), act: "device" as const }] : []),
    ...(timersOn && v.timers.length ? [{
      key: "timers", act: "timers" as const,
      title: v.timers.length > 1 ? `${v.timers.length} timers are set to wake it` : `${v.timers[0].name} wakes it${next ? ` ${timerWhen(next.at!)}` : ""}`,
      line: `${v.timers.length > 1 ? "" : `${TIMER_BY[v.timers[0].kind]} set a timer. `}Windows can stop every timer waking the ${word}.`,
    }] : []),
    ...v.awake.map((r): Cause => ({
      key: `app:${r.exe ?? r.name}`, ...(r.exe ? { act: "app" as const } : {}),
      title: `${r.name.replace(/\.exe$/i, "")} ${r.what === "screen" ? "keeps the screen on" : "keeps it awake"}`, line: `${r.why && !isSound(r) ? `${r.why.replace(/\.$/, "")}. ` : ""}${awakeNext(r, word)}`,
    })),
  ], (c) => c.key, open);
  const button = (c: Cause, first: boolean) => {
    const cls = first ? "btn primary sm" : "btn sm";
    if (c.act === "timers") return <TimersOff className={cls} />;
    if (!c.act) return undefined;
    return <OpenButton id="sw-cause" className={open === c.key ? "btn sm" : cls} open={open === c.key} label={`${c.act === "device" ? "Stop it waking" : "Stop it keeping"} the ${word}${c.act === "device" ? "" : " awake"}: ${c.title}`} onToggle={() => setOpen(open === c.key ? null : c.key)}>Stop it…</OpenButton>;
  };
  const main = causes.find((c) => c.act)?.key;
  // Its sheet stays with its card once Windows no longer lists it, so the card can say what it did.
  const named = detail?.startsWith("device:") ? detail.slice(7) : null;
  const sheet = useHeld(devices, (d) => d.name, named).find((d) => d.name === named);
  return (
    <div className="mt sw">
      <section aria-labelledby="sw-h">
        <div className="sw-top">
          <h2 id="sw-h" className="mt-h">{verdict.head}</h2>
          {head}
        </div>
        {failed}
        <p className="sw-line">{verdict.line}</p>
        {causes.length > 0 && (
          <div className="dv-card rows-card todo-card">
            <OpenRows label="What wakes it or keeps it awake">
              {causes.map((c) => (
                <OpenRow key={c.key} title={c.title} line={c.line} action={button(c, c.key === main)}
                  card={open === c.key && <OpenCard id="sw-cause">{c.act === "device" ? <DeviceStep name={c.key.slice(7)} word={word} onClose={() => setOpen(null)} onDone={onDone} /> : <AppStep exe={c.key.slice(4)} word={word} onClose={() => setOpen(null)} onDone={onDone} />}</OpenCard>} />
              ))}
            </OpenRows>
          </div>
        )}
      </section>
      <div className="sw-grid">
        <RowCard id="sw-nights-h" title="The last 7 nights"><Nights wakes={v.wakes} missing={v.missing.includes("wakes")} /></RowCard>
        <RowCard id="sw-can-h" title="Can wake it">
          <OpenRows label="Can wake it">
            {devices.map((d) => <OpenRow key={d.name} title={wakeDeviceName(d)} state={isTop(d) ? `${top!.times} at night` : undefined} onOpen={() => setDetail(`device:${d.name}`)} />)}
            <OpenRow title="Wake timers" onOpen={() => setDetail("timers")}
              state={v.missing.includes("timers") ? "Not read" : !v.timerSetting ? (v.timers.length ? `${v.timers.length} set` : "None set") : timersOn ? (v.timers.length ? `On, ${v.timers.length} set` : "On, none set") : "Off"} />
          </OpenRows>
          {v.missing.includes("devices") ? <p className="dv-none">Windows didn't list the devices allowed to wake it.</p> : devices.length === 0 && <p className="dv-none">No device can. Only the power button wakes the {word}.</p>}
          {v.missing.includes("requests") && <p className="dv-none">Windows didn't say what's keeping it awake. Rig needs its helper running with admin rights to read this.</p>}
          {v.ignored.length > 0 && <p className="dv-none">Windows ignores {v.ignored.join(", ")} when {v.ignored.length === 1 ? "it asks" : "they ask"} to keep the {word} awake. Undo that from Changes.</p>}
        </RowCard>
      </div>
      {sheet && <DeviceSheet d={sheet} woke={isTop(sheet) ? top!.times : 0} word={word} onClose={() => setDetail(null)} onDone={onDone} />}
      {detail === "timers" && <TimersSheet timers={v.timers} setting={v.timerSetting} laptop={laptop} on={timersOn} missing={v.missing.includes("timers")} word={word} onClose={() => setDetail(null)} />}
    </div>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
const clock = (t: number) => { const d = new Date(t); const h = d.getHours() % 12 || 12; return `${h}:${pad(d.getMinutes())} ${d.getHours() < 12 ? "AM" : "PM"}`; };

/** The start (8 PM) of each of the last seven nights, newest first: tonight once it's past 8 PM. */
function nightStarts(now: number): number[] {
  const d = new Date(now);
  if (d.getHours() < FROM_H) d.setDate(d.getDate() - 1);
  d.setHours(FROM_H, 0, 0, 0);
  return Array.from({ length: NIGHTS }, (_, i) => { const x = new Date(d); x.setDate(d.getDate() - i); return x.getTime(); });
}

/** The newest night is "Tonight" from 8 PM until 5 AM, then "Last night", as a wake timer's "tonight" is the one to come by then. */
const nightName = (start: number, i: number) => (i === 0 ? (Date.now() - start < (24 - FROM_H + NIGHT_OVER_H) * H ? "Tonight" : "Last night") : `${new Date(start).toLocaleDateString("en-US", { weekday: "short" })} night`);

/** The kinds that woke it this week, in a fixed order, for the legend. */
const KIND_ORDER: WakeKind[] = ["network", "wifi", "timer", "device", "you", "other", "unknown"];

/** The parts of a night it slept through, from when Windows says it went to sleep to each wake. */
const sleptIn = (wakes: WakeEvent[], from: number, to: number) => wakes.flatMap((w) => (w.slept != null && w.slept < to && w.t > from ? [{ from: Math.max(w.slept, from), to: Math.min(w.t, to) }] : [])).sort((a, b) => a.from - b.from);
const hoursOf = (ms: number) => (ms < H ? `${Math.max(1, Math.round(ms / 60_000))} min` : `${Math.round((ms / H) * 10) / 10} h`);

/** Seven small tracks, 8 PM to 8 AM: a bar while it slept and a dot at each wake, the pattern a person would spot on a chart. */
function Nights({ wakes, missing }: { wakes: WakeEvent[]; missing: boolean }) {
  const starts = nightStarts(Date.now());
  if (missing) return <p className="faint sw-note">Windows' wake log couldn't be read, so the nights aren't shown.</p>;
  // Only what shows as a dot: a wake after 8 AM is off the tracks, so its kind isn't in the legend either.
  const shown = wakes.filter((w) => starts.some((s) => w.t >= s && w.t < s + SPAN_H * H));
  const anySleep = starts.some((s) => sleptIn(wakes, s, s + SPAN_H * H).length > 0);
  if (!shown.length && !anySleep) return <p className="faint sw-note">Windows logged no sleep in the last 7 nights: it was on, or shut down.</p>;
  const kinds = KIND_ORDER.filter((k) => shown.some((w) => w.kind === k));
  return (
    <div className="sw-nights">
      <div className="sw-axis" aria-hidden="true">
        <span />
        <span className="sw-ticks">{["8 PM", "11 PM", "2 AM", "5 AM", "8 AM"].map((t) => <i key={t}>{t}</i>)}</span>
        <span />
      </div>
      <ol className="sw-night-list" aria-label="Wakes in the last 7 nights">
        {starts.map((s, i) => {
          const these = wakes.filter((w) => w.t >= s && w.t < s + SPAN_H * H).sort((a, b) => a.t - b.t);
          const own = these.filter((w) => w.night && onItsOwn(w)).length;
          const name = nightName(s, i);
          const slept = sleptIn(wakes, s, s + SPAN_H * H), asleep = slept.reduce((n, x) => n + x.to - x.from, 0);
          const place = (t: number) => `${Math.min(100, Math.max(0, ((t - s) / (SPAN_H * H)) * 100))}%`;
          const said = !asleep && !these.length ? `${name}: no sleep` : (asleep ? `${name}: asleep ${hoursOf(asleep)}. ` : `${name}: `) + (these.length ? `Woke: ${these.map((w) => `${w.name} at ${clock(w.t)}`).join(", ")}` : "Didn't wake");
          return (
            <li key={s} className="sw-night" aria-label={said}>
              <span className="sw-day">{name}</span>
              <span className="sw-track" aria-hidden="true">
                {slept.map((x) => <i key={`s${x.from}`} className="sw-slept" style={{ left: place(x.from), right: `calc(100% - ${place(x.to)})` }} title={`Asleep, ${clock(x.from)} to ${clock(x.to)}`} />)}
                {these.map((w) => (
                  <i key={w.t} className="sw-dot" data-kind={w.kind} style={{ left: place(w.t) }} title={`${w.name}, ${clock(w.t)}`} />
                ))}
              </span>
              <span className={own ? "sw-count is-look" : "sw-count"}>{own ? `${own}×` : asleep ? hoursOf(asleep) : "–"}</span>
            </li>
          );
        })}
      </ol>
      {(kinds.length > 0 || anySleep) && (
        <ul className="sw-legend" aria-label="What the marks mean">
          {anySleep && <li><i className="sw-slept" />Asleep</li>}
          {kinds.map((k) => <li key={k}><i className="sw-dot" data-kind={k} />{WAKE_KIND_LABEL[k]}</li>)}
        </ul>
      )}
    </div>
  );
}

const TIMER_BY: Record<WakeTimerItem["kind"], string> = { update: "Windows Update", task: "A scheduled task", app: "An app" };

/** Windows' words for sound playing ("An audio stream is currently in use") say what the advice does, so only that shows. */
const isSound = (r: AwakeReason) => r.by === "driver" && /audio/i.test(`${r.name} ${r.why ?? ""}`);

/** What to do about something keeping it awake: Rig can only override an app itself. */
function awakeNext(r: AwakeReason, word: string): string {
  if (r.by === "app") return r.what === "screen" ? "Usually a video or a game. Close it, or let Windows ignore it." : "Close it or let it finish, or let Windows ignore it.";
  if (isSound(r)) return `Something is playing sound. Close the app that plays it, and the ${word} can sleep.`;
  if (r.by === "service") return "Windows is busy with this. It usually ends by itself.";
  return "It usually ends by itself when the work is done.";
}

function DeviceStep({ name, word, onClose, onDone }: { name: string; word: string; onClose: () => void; onDone: () => void }) {
  return (
    <InlineStep key={name} step={{ kind: "native", op: { name: "wake", device: name, allow: false } }} title={WAKE_WORDS.deviceDone(name, false)}
      why={`You chose to stop ${name} waking the ${word}, from the Sleep and wake tab.`}
      own="To do it yourself: open Device Manager, double-click the device, open Power Management and untick Allow this device to wake the computer."
      onClose={onClose} onDone={onDone} />
  );
}

function AppStep({ exe, word, onClose, onDone }: { exe: string; word: string; onClose: () => void; onDone: () => void }) {
  return (
    <InlineStep key={exe} step={{ kind: "native", op: { name: "wake", app: exe, allow: false } }} title={WAKE_WORDS.appDone(exe, false)}
      why={`You chose to stop ${exe} keeping the ${word} awake, from the Sleep and wake tab.`}
      own="To do it yourself: open Start, type cmd, right-click Command Prompt and choose Run as administrator, then type powercfg /requestsoverride PROCESS followed by the app's file name and SYSTEM DISPLAY AWAYMODE."
      onClose={onClose} onDone={onDone} />
  );
}

/** Turning wake timers off for the power plan: a catalog fix, in the review sheet. */
const TimersOff = ({ className }: { className: string }) => (
  <ReviewButton steps={fixSteps([wakeTimersOff()])} why="You chose to turn off wake timers, from the Sleep and wake tab." className={className}>Turn off wake timers…</ReviewButton>
);

/** One device allowed to wake it. The sheet stays, with its card, once the device no longer is. */
function DeviceSheet({ d, woke, word, onClose, onDone }: { d: WakeDevice; woke: number; word: string; onClose: () => void; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const name = wakeDeviceName(d);
  return (
    <DetailSheet title={name} line={woke ? `Woke it ${woke} ${woke === 1 ? "time" : "times"} at night this week` : `Can wake the ${word}`} onClose={onClose}>
      <div className="dv-sheet">
        <p>{deviceWhy(d, word)}{name !== d.name && !d.name.startsWith(name) ? ` Windows calls it ${d.name}.` : ""}</p>
        <div><OpenButton id="sw-dev-card" className={open ? "btn sm" : "btn primary sm"} open={open} onToggle={() => setOpen(!open)}>Stop it waking the {word}…</OpenButton></div>
        {open && <OpenCard id="sw-dev-card"><DeviceStep name={d.name} word={word} onClose={() => setOpen(false)} onDone={onDone} /></OpenCard>}
      </div>
    </DetailSheet>
  );
}

/** Wake timers: what will wake it and when, the plan's setting, and turning them off. */
function TimersSheet({ timers, setting, laptop, on, missing, word, onClose }: { timers: WakeTimerItem[]; setting: SleepWakeView["timerSetting"]; laptop: boolean; on: boolean; missing: boolean; word: string; onClose: () => void }) {
  return (
    <DetailSheet title="Wake timers" onClose={onClose}
      line={setting && (laptop ? `Plugged in: ${TIMER_SETTING_LABEL[setting.ac].toLowerCase()}. On battery: ${TIMER_SETTING_LABEL[setting.dc].toLowerCase()}.` : TIMER_SETTING_LABEL[setting.ac])}>
      <div className="dv-sheet">
        <p>An app or a scheduled task can set a timer that wakes the {word} from sleep.</p>
        {missing ? <p className="muted">Windows didn't list its wake timers.</p>
          : timers.length === 0 ? <p>None is set now.</p>
            : (
              <ul className="sw-timers" aria-label="Wake timers">
                {timers.map((t, i) => <li key={`${t.name}:${i}`}><b>{t.name}</b><span>{TIMER_BY[t.kind]}{t.at ? `, ${timerWhen(t.at)}` : ""}</span></li>)}
              </ul>
            )}
        {on ? <><div><TimersOff className="btn primary sm" /></div><p className="muted">For this power plan. Windows Update can still restart it to finish an update, outside your active hours.</p></>
          : timers.length > 0 && setting && <p className="muted">Wake timers are off, so {timers.length === 1 ? "it won't" : "they won't"} wake the {word}.</p>}
      </div>
    </DetailSheet>
  );
}
