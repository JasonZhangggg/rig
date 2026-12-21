// The Sleep and wake tab of My PC: the verdict as its title, the last seven nights as small tracks with a dot for each
// time the PC woke (coloured by what woke it), then what stops it sleeping right now, its wake timers and the devices
// allowed to wake it (packages/core/src/sleepWake.ts). Read by the helper when the tab opens, only in the Rig app on the
// PC itself. Each fix is Rig's own step on its usual card, with the value now and an Undo: a device stopped from waking
// the PC, an app's requests to stay awake ignored, and wake timers turned off for the power plan (a catalog fix, in the
// review sheet). A laptop's battery page keeps its own list of what each sleep cost.

import { memo, useCallback, useEffect, useState } from "react";
import {
  AWAKE_LABEL, deviceWhy, fixSteps, onItsOwn, sleepHeadline, TIMER_SETTING_LABEL, topNightWaker, WAKE_KIND_LABEL, wakeTimersOff, WAKE_WORDS,
  type AwakeReason, type SleepWakeView, type WakeDevice, type WakeEvent, type WakeKind, type WakeTimerItem,
} from "@rig/core";
import { Row, Rows } from "../../components/Rows";
import { InlineStep } from "../../components/InlineStep";
import { useActions, useAppSelector, useData, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";
import { ago } from "../games/words";

type Shown = { kind: "reading" } | { kind: "done"; view: SleepWakeView; at: number } | { kind: "failed"; message: string };

/** The title's look by its tone, written out in full so the stylesheet check sees each class. */
const VERDICT_CLASS = { ok: "mt-h sw-verdict is-ok", look: "mt-h sw-verdict is-look", unknown: "mt-h sw-verdict is-unknown" } as const;

const H = 3_600_000;
/** Each night's track runs from 8 PM to 8 AM. */
const FROM_H = 20, SPAN_H = 12;
const NIGHTS = 7;

export const SleepWakeTab = memo(function SleepWakeTab() {
  const { client } = useActions();
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name, kind: c.pc.kind }));
  const word = useMachineWord();
  const here = useHere();
  // A change made here, or anywhere, can change what wakes it.
  const { changes } = useData("changes");
  const [shown, setShown] = useState<Shown>({ kind: "reading" });
  const can = here && !!client.sleepWake;
  const read = useCallback(() => {
    if (!client.sleepWake) return;
    client.sleepWake(pc.id)
      .then((view) => setShown({ kind: "done", view, at: Date.now() }))
      .catch((e: unknown) => setShown({ kind: "failed", message: e instanceof Error ? e.message : "Windows didn't answer." }));
  }, [client, pc.id]);
  useEffect(() => { if (can) read(); }, [can, read, changes.length]);

  if (!can) {
    return (
      <div className="mt sw">
        <section aria-labelledby="sw-h">
          <h2 id="sw-h" className="mt-h">Sleep and wake</h2>
          <p className="muted">Rig reads what keeps {pc.name} awake and what wakes it from the Rig app on {pc.name}.</p>
        </section>
      </div>
    );
  }
  if (shown.kind === "reading") return <div className="mt sw"><section aria-labelledby="sw-h"><h2 id="sw-h" className="mt-h">Sleep and wake</h2><p className="muted" role="status">Reading what keeps it awake and what woke it…</p></section></div>;
  if (shown.kind === "failed") {
    return (
      <div className="mt sw">
        <section aria-labelledby="sw-h">
          <h2 id="sw-h" className="mt-h">Rig couldn't read sleep and wake</h2>
          <p className="muted">{shown.message}</p>
          <button type="button" className="btn sm" onClick={() => { setShown({ kind: "reading" }); read(); }}>Try again</button>
        </section>
      </div>
    );
  }
  const v = shown.view;
  const head = sleepHeadline(v, word);
  const top = topNightWaker(v);
  return (
    <div className="mt sw">
      <section aria-labelledby="sw-h">
        <div className="safety-top">
          <h2 id="sw-h" className={VERDICT_CLASS[head.tone]}>{head.head}</h2>
          <span className="faint sw-age">Read {ago(shown.at, Date.now())} <button type="button" className="f-link" onClick={read}>Read again</button></span>
        </div>
        <p className="sw-line">{head.line}</p>
        <Nights wakes={v.wakes} missing={v.missing.includes("wakes")} />
      </section>
      <Awake reasons={v.awake} ignored={v.ignored} missing={v.missing.includes("requests")} word={word} onDone={read} />
      <Timers timers={v.timers} setting={v.timerSetting} laptop={pc.kind === "laptop"} missing={v.missing.includes("timers")} word={word} />
      <Devices devices={v.devices} top={top?.name} missing={v.missing.includes("devices")} word={word} onDone={read} />
    </div>
  );
});

const pad = (n: number) => String(n).padStart(2, "0");
const clock = (t: number) => { const d = new Date(t); const h = d.getHours() % 12 || 12; return `${h}:${pad(d.getMinutes())} ${d.getHours() < 12 ? "AM" : "PM"}`; };

/** The start (8 PM) of each of the last seven nights, newest first: tonight once it's past 8 PM. */
function nightStarts(now: number): number[] {
  const d = new Date(now);
  if (d.getHours() < FROM_H) d.setDate(d.getDate() - 1);
  d.setHours(FROM_H, 0, 0, 0);
  return Array.from({ length: NIGHTS }, (_, i) => { const x = new Date(d); x.setDate(d.getDate() - i); return x.getTime(); });
}

/** The newest night is "Tonight" while it's still going on (8 PM to 8 AM), then "Last night". */
const nightName = (start: number, i: number) => (i === 0 ? (Date.now() - start < SPAN_H * H ? "Tonight" : "Last night") : `${new Date(start).toLocaleDateString("en-US", { weekday: "short" })} night`);

/** The kinds that woke it this week, in a fixed order, for the legend. */
const KIND_ORDER: WakeKind[] = ["network", "wifi", "timer", "device", "you", "other"];

/** Seven small tracks, 8 PM to 8 AM, with a dot at each wake: the pattern a person would spot on a chart. */
function Nights({ wakes, missing }: { wakes: WakeEvent[]; missing: boolean }) {
  const starts = nightStarts(Date.now());
  if (missing) return <p className="faint sw-note">Windows' wake log couldn't be read, so the nights aren't shown.</p>;
  // Only what shows as a dot: a wake after 8 AM is off the tracks, so its kind isn't in the legend either.
  const shown = wakes.filter((w) => starts.some((s) => w.t >= s && w.t < s + SPAN_H * H));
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
          const said = these.length ? `${name}: ${these.map((w) => `${w.name} at ${clock(w.t)}`).join(", ")}` : `${name}: didn't wake`;
          return (
            <li key={s} className="sw-night" aria-label={said}>
              <span className="sw-day">{name}</span>
              <span className="sw-track" aria-hidden="true">
                {these.map((w) => (
                  <i key={w.t} className="sw-dot" data-kind={w.kind} style={{ left: `${Math.min(100, Math.max(0, ((w.t - s) / (SPAN_H * H)) * 100))}%` }} title={`${w.name}, ${clock(w.t)}`} />
                ))}
              </span>
              <span className={own ? "sw-count is-look" : "sw-count"}>{own ? `${own}×` : "–"}</span>
            </li>
          );
        })}
      </ol>
      {kinds.length > 0 && (
        <ul className="sw-legend" aria-label="What woke it">
          {kinds.map((k) => <li key={k}><i className="sw-dot" data-kind={k} />{WAKE_KIND_LABEL[k]}</li>)}
        </ul>
      )}
    </div>
  );
}

const BY_LABEL: Record<AwakeReason["by"], string> = { app: "App", driver: "Driver", service: "Windows service", other: "Windows" };

/** What stops it sleeping now. An app's own requests can be ignored, on Rig's card; a driver or service says what to do. */
function Awake({ reasons, ignored, missing, word, onDone }: { reasons: AwakeReason[]; ignored: string[]; missing: boolean; word: string; onDone: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section aria-labelledby="sw-awake-h">
      <h2 id="sw-awake-h" className="mt-h sw-h">Stopping sleep now</h2>
      {missing ? <p className="faint sw-note">Windows didn't say what's keeping it awake. Rig needs its helper running with admin rights to read this.</p>
        : reasons.length === 0 ? <p className="sw-none"><i className="sw-ok" aria-hidden="true" />Nothing. The {word} can go to sleep on time.</p>
          : (
            <Rows label="Stopping sleep now">
              {reasons.map((r, i) => {
                const what = AWAKE_LABEL[r.what];
                return (
                  <Row key={`${r.by}:${r.name}:${i}`} name={r.name} title={r.name} mark={r.what === "screen" && r.by !== "app" ? "dot" : "look"} markLabel={`${what}:`}
                    tag={<span className="chip info no-dot">{BY_LABEL[r.by]}</span>}
                    meta={<span className="safety-meta"><span>{what}{r.why ? `: ${r.why}` : ""}</span><span className="safety-why">{awakeNext(r, word)}</span></span>}
                    action={r.exe && open !== r.exe ? <button type="button" className="btn sm" onClick={() => setOpen(r.exe!)}>Stop it keeping the {word} awake…</button> : null} />
                );
              })}
            </Rows>
          )}
      {/* Under the list, so the card stays once the app leaves it. */}
      {open && (
        <div className="sw-card">
          <InlineStep key={open} step={{ kind: "native", op: { name: "wake", app: open, allow: false } }} title={WAKE_WORDS.appDone(open, false)}
            why={`You chose to stop ${open} keeping the ${word} awake, from the Sleep and wake tab.`}
            own="To do it yourself: open Start, type cmd, right-click Command Prompt and choose Run as administrator, then type powercfg /requestsoverride PROCESS followed by the app's file name and SYSTEM DISPLAY AWAYMODE."
            onClose={() => setOpen(null)} onDone={onDone} />
        </div>
      )}
      {ignored.length > 0 && <p className="faint sw-note">Windows ignores {ignored.join(", ")} when {ignored.length === 1 ? "it asks" : "they ask"} to keep the {word} awake. Undo that from Changes.</p>}
    </section>
  );
}

/** What to do about a request Rig can't override itself. */
function awakeNext(r: AwakeReason, word: string): string {
  if (r.by === "app") return r.what === "screen" ? "Usually a video or a game. Close it, or let Windows ignore it." : "Close it or let it finish, or let Windows ignore it.";
  if (r.by === "driver" && /audio/i.test(`${r.name} ${r.why ?? ""}`)) return `Something is playing sound. Close the app that plays it, and the ${word} can sleep.`;
  if (r.by === "service") return "Windows is busy with this. It usually ends by itself.";
  return "It usually ends by itself when the work is done.";
}

/** Wake timers: what will wake it and when, the plan's setting, and turning them off (a catalog fix, in the review sheet). */
function Timers({ timers, setting, laptop, missing, word }: { timers: WakeTimerItem[]; setting?: { ac: keyof typeof TIMER_SETTING_LABEL; dc: keyof typeof TIMER_SETTING_LABEL }; laptop: boolean; missing: boolean; word: string }) {
  const { review } = useActions();
  const [reading, setReading] = useState(false);
  const on = setting && (setting.ac !== "off" || (laptop && setting.dc !== "off"));
  const off = () => { setReading(true); void review(fixSteps([wakeTimersOff()]), { by: "you", why: `You chose to turn off wake timers, from the Sleep and wake tab.` }).finally(() => setReading(false)); };
  return (
    <section aria-labelledby="sw-timers-h">
      <div className="sw-head">
        <h2 id="sw-timers-h" className="mt-h sw-h">Wake timers</h2>
        {setting && <span className={on ? (timers.length ? "chip warn" : "chip info") : "chip ok"}>{laptop ? `Plugged in: ${TIMER_SETTING_LABEL[setting.ac]} · On battery: ${TIMER_SETTING_LABEL[setting.dc]}` : `Wake timers ${TIMER_SETTING_LABEL[setting.ac].toLowerCase()}`}</span>}
      </div>
      {missing ? <p className="faint sw-note">Windows didn't list its wake timers.</p>
        : timers.length === 0 ? <p className="sw-none"><i className="sw-ok" aria-hidden="true" />No app or task has set a timer to wake the {word}.</p>
          : (
            <Rows label="Wake timers">
              {timers.map((t, i) => (
                <Row key={`${t.name}:${i}`} name={t.name} title={t.name} mark={on ? "look" : "hollow"} markLabel={on ? "Will wake it:" : "Won't wake it:"}
                  tag={<span className="chip info no-dot">{t.kind === "update" ? "Windows Update" : t.kind === "task" ? "Scheduled task" : "App"}</span>}
                  meta={<span className="safety-meta"><span>{t.at ? `Next: ${t.at.replace(/:00 (AM|PM)/, " $1")}` : "Set"}</span>{!on && <span className="safety-why">Wake timers are off, so it won't wake the {word}.</span>}</span>} />
              ))}
            </Rows>
          )}
      {on && (
        <div className="sw-acts">
          <button type="button" className={timers.length ? "btn primary sm" : "btn sm"} disabled={reading} onClick={off}>{reading ? "Reading the setting…" : "Turn off wake timers…"}</button>
          <span className="faint">For this power plan. Windows Update can still restart it to finish an update, inside your active hours' limits.</span>
        </div>
      )}
    </section>
  );
}

const DEVICE_ICON: Record<WakeDevice["kind"], string> = {
  network: "M4 15V9h12v6M7 9V6h6v3M7 12h.01M10 12h.01M13 12h.01",
  wifi: "M3.5 8.5a9.5 9.5 0 0 1 13 0M6 11a6 6 0 0 1 8 0M8.5 13.5a2.5 2.5 0 0 1 3 0M10 16h.01",
  keyboard: "M3 6h14v8H3zM6 9h.01M9 9h.01M12 9h.01M15 9h.01M7 12h6",
  mouse: "M10 3a4 4 0 0 1 4 4v6a4 4 0 0 1-8 0V7a4 4 0 0 1 4-4ZM10 3v4",
  other: "M6.5 6.5h7v7h-7zM8.5 4v2.5M11.5 4v2.5M8.5 13.5V16M11.5 13.5V16",
};

/** Devices allowed to wake the PC, network cards first: each can be stopped on Rig's card, and let again from Undo. */
function Devices({ devices, top, missing, word, onDone }: { devices: WakeDevice[]; top?: string; missing: boolean; word: string; onDone: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const order: WakeDevice["kind"][] = ["network", "wifi", "mouse", "keyboard", "other"];
  const list = [...devices].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  // The one that woke it most at night, by Windows' own name for it: wakeName drops (R) and the like, so compare loosely.
  const fold = (s: string) => s.toLowerCase().replace(/\((r|tm|c)\)/g, "").replace(/[^a-z0-9]/g, "");
  const isTop = (d: WakeDevice) => !!top && fold(d.name).startsWith(fold(top).slice(0, 12));
  return (
    <section aria-labelledby="sw-dev-h">
      <h2 id="sw-dev-h" className="mt-h sw-h">Devices that can wake it</h2>
      {missing ? <p className="faint sw-note">Windows didn't list the devices allowed to wake it.</p>
        : list.length === 0 ? <p className="sw-none"><i className="sw-ok" aria-hidden="true" />None. Only the power button wakes the {word}.</p>
          : (
            <ul className="sw-devices" aria-label="Devices that can wake it">
              {list.map((d) => (
                <li key={d.name} className={isTop(d) ? "sw-device is-top" : "sw-device"}>
                  <svg className="sw-icon" viewBox="0 0 20 20" aria-hidden="true"><path d={DEVICE_ICON[d.kind]} /></svg>
                  <span className="sw-dev-main">
                    <b>{d.name}</b>
                    {isTop(d) && <span className="chip warn">Woke it most at night</span>}
                    <span className="faint">{deviceWhy(d, word)}</span>
                  </span>
                  {open !== d.name && <button type="button" className={isTop(d) ? "btn primary sm" : "btn sm"} onClick={() => setOpen(d.name)}>Stop it waking the {word}…</button>}
                </li>
              ))}
            </ul>
          )}
      {/* Under the list, so the card stays once the device leaves it. */}
      {open && (
        <div className="sw-card">
          <InlineStep key={open} step={{ kind: "native", op: { name: "wake", device: open, allow: false } }} title={WAKE_WORDS.deviceDone(open, false)}
            why={`You chose to stop ${open} waking the ${word}, from the Sleep and wake tab.`}
            own="To do it yourself: open Device Manager, double-click the device, open Power Management and untick Allow this device to wake the computer."
            onClose={() => setOpen(null)} onDone={onDone} />
        </div>
      )}
    </section>
  );
}
