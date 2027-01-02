import type { CSSProperties } from "react";
import { batteryWord, graphicsWord, limitName, partByPart, type BatteryView, type HistoryPoint, type PartRow, type PartsView, pausedLabel } from "@rig/core";
import { useApp, useTemp } from "../../state";
import { lastOnly } from "../../heatWords";
import { useTip, type TipContent } from "../../components/Tip";
import { shortType } from "../shared";
import { isPlaceholderName, performanceOf } from "../partNames";
import { useEased, useFit } from "./parts";
import { Go, type TileBox } from "./widgets";

/** Each part in plain words. */
const PLAIN: Record<string, { label: string }> = {
  gpu: { label: "Graphics card" },
  cpu: { label: "Processor" },
  ram: { label: "Memory" },
  ssd: { label: "Main drive" },
  motherboard: { label: "Motherboard" },
  board: { label: "Motherboard" },
  fans: { label: "Fans" },
  battery: { label: "Battery" },
  psu: { label: "Power supply" },
  case: { label: "Case" },
  chassis: { label: "Laptop" },
};

/** What a battery is doing, in a word or two. */

/** A model without the chip maker's brand words, which the kind of part already says: "RTX 4070 SUPER", "Ryzen 7 7800X3D". */
const shortModel = (name: string) => name.replace(/\((R|TM)\)/gi, "").replace(/^(NVIDIA|AMD|Intel)\s+/i, "").replace(/^GeForce\s+/i, "").replace(/\s+/g, " ").trim();

const dayFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const count = (n: number) => ["No", "One", "Two", "Three", "Four", "Five"][n] ?? String(n);

/** Where a value sits on its part's own scale, as a share from 0 to 100. */
const at = (r: PartRow, v: number) => Math.max(0, Math.min(100, ((v - r.scale.min) / (r.scale.max - r.scale.min)) * 100));

function useFormat() {
  const temp = useTemp();
  /** A reading with its unit, as a sentence would say it. */
  const said = (r: PartRow, v: number) => (r.unit === "temp" ? temp(v, { mark: "degree" }) : r.unit === "percent" ? `${v}%` : `${v.toLocaleString("en-US")} rpm`);
  /** The figure and its unit apart, so the unit can sit small beside it. */
  const parts = (r: PartRow, v: number): [string, string] => (r.unit === "temp" ? [temp(v, { mark: "degree" }), ""] : r.unit === "percent" ? [String(v), "%"] : [v.toLocaleString("en-US"), "rpm"]);
  const range = (r: PartRow, lo: number, hi: number) => {
    if (lo === hi) return said(r, hi);
    return r.unit === "temp" ? `${temp(lo, { mark: "none" })}–${temp(hi, { mark: "degree" })}` : r.unit === "percent" ? `${lo}–${hi}%` : `${lo.toLocaleString("en-US")}–${hi.toLocaleString("en-US")} rpm`;
  };
  return { said, parts, range };
}

/** What a usual band covers, in words, from the view's usualWhen. A battery's is always the whole week's. */
export const usualName = (when: PartsView["usualWhen"], id?: string) => (when === "any" || id === "battery" ? "Its usual this week" : when === "busy" ? "Its usual when busy" : "Its usual while you play");

/** A limit's name and figure for a track's card: a hard drive wears past its own, and one Rig only guessed is "about". */
export const limitRow = (r: Pick<PartRow, "id" | "limitKind" | "limitGuess">, value: string) => ({ name: r.limitKind === "wears" ? "Wears faster past" : limitName(r.id, r.limitGuess), value: r.limitGuess ? `about ${value}` : value });

/** A laptop's graphics chip switched off to save power: no reading now, but nothing wrong. */
export const ASLEEP = "Asleep to save power";

/**
 * A reading against its limit and its usual, in a word or two, and rust only when it needs a look. With `last` it's the
 * last reading before they paused or the PC went off, so it says how it was, and nothing needs a look for it.
 */
export function readingWords(state: Exclude<PartRow["state"], "unread">, unit: PartRow["unit"], last: boolean): { text: string; look?: boolean } {
  const was = (text: string) => (last ? `Was ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text);
  switch (state) {
    case "slowing": return { text: was("Slowing itself down"), look: !last };
    case "hot": return { text: was("Running hot"), look: !last };
    case "design": return { text: was("At its limit, as built") };
    case "above": return { text: was(unit === "percent" ? "Fuller than usual" : unit === "rpm" ? "Faster than usual" : "Warmer than usual") };
    default: return { text: was("Calm") };
  }
}

/** How the part is doing now. */
function stateOf(r: PartRow, asleep: boolean, last: boolean, battery?: BatteryView): { text: string; look?: boolean } {
  if (asleep) return { text: ASLEEP };
  if (r.id === "battery" && r.state !== "unread") return { text: battery?.state ? batteryWord[battery.state] : "Charge left" };
  return r.state === "unread" ? { text: "Rig can't read it" } : readingWords(r.state, r.unit, last);
}

/** What the week says about the part: its highest, in rust only when that came close to where it slows down. */
function weekOf(r: PartRow, learning: boolean, said: (r: PartRow, v: number) => string, asleep: boolean): { text: string; look?: boolean } {
  if (asleep && !r.high) return { text: "It wakes when a game needs it" };
  if (r.state === "unread" && !asleep) return { text: r.id === "case" ? "Nothing in it to read" : "No sensor Windows can read" };
  if (r.id === "battery") {
    // A sleep that used a lot is Things to look at's to say, beside what to do about it, so the row keeps to the week.
    if (!r.low) return { text: "Rig is still learning its usual" };
    // The charge is already beside the row, so a low that's the charge now isn't said again.
    if (r.now == null || Math.round(r.low.value) !== Math.round(r.now)) return { text: `Lowest ${said(r, r.low.value)} this week` };
    return { text: steady(r) ? "Held there all week" : "Its lowest this week" };
  }
  if (learning || !r.high) return { text: "Rig is still learning its usual" };
  const { value, at: when, game } = r.high;
  if (r.ranHot) return { text: `Hit ${said(r, value)}${game ? ` in ${game}` : ""}, ${dayFmt.format(when)}`, look: true };
  return { text: `${said(r, value)} at most this week` };
}

/** A battery that sat at the same charge all week, like one held at 80% on the charger. */
const steady = (r: PartRow) => r.usual != null && r.now != null && r.usual.lo === r.usual.hi && Math.round(r.usual.hi) === Math.round(r.now);

/** The sentence over the list: how the PC is now, then what the week held. */
function headline(view: PartsView, name: string, online: boolean, laptop: boolean, paused: string | null) {
  const label = (r: PartRow) => PLAIN[r.id]?.label.toLowerCase() ?? r.id;
  const slowing = view.rows.filter((r) => r.state === "slowing"), hot = view.rows.filter((r) => r.state === "hot" || r.state === "slowing");
  const above = view.rows.filter((r) => r.state === "above");
  const design = view.rows.filter((r) => r.state === "design");
  const ranHot = view.rows.filter((r) => r.ranHot);
  const doing = view.busyNow == null ? null : view.busyNow ? "working hard" : "resting";
  let title: string;
  if (!online) title = `${name} is offline, so these are its last readings`;
  else if (paused) title = `${paused}, so these are ${name}'s last ones`;
  else if (hot.length) title = `Right now the ${and(hot.map(label))} ${hot.length > 1 ? "are" : "is"} ${slowing.length === hot.length ? "slowing down to stay safe" : "running hot"}`;
  // Only a processor runs at its limit by design, so there's one at most.
  else if (design.length && !above.length) title = `Right now ${name} is ${doing ?? "on"}, and the ${label(design[0])} is at its limit, as built`;
  else if (above.length) title = `Right now ${name} is ${doing ?? "on"}, and the ${and(above.map(label))} ${above.length > 1 || above[0].id === "fans" ? "are" : "is"} above usual`;
  else title = doing ? `Right now ${name} is ${doing}, and every part is calm` : `Right now every part of ${name} is calm`;
  const now = !online || paused ? "" : view.busyNow === false ? "Nothing heavy is running." : view.busyNow ? "A game or something heavy is running." : "";
  let week: { text: string; look?: boolean };
  if (!view.usualWhen) week = { text: `Rig learns each part's usual from a few days of using ${laptop ? "the laptop" : name}.` };
  else if (ranHot.length === 1) {
    const game = ranHot[0].high?.game;
    week = { text: `One part ran hot this week: the ${label(ranHot[0])}${game ? `, in ${game}` : ""}.`, look: true };
  } else if (ranHot.length) week = { text: `${count(ranHot.length)} parts ran hot this week: the ${and(ranHot.map(label))}.`, look: true };
  else week = { text: "Nothing ran hot this week." };
  return { title, now, week };
}

/**
 * Where a usual band sits on a track, from its ends as shares of the track. It's never thinner than 4px, so a band near
 * the end grows back from that end, not past it: a battery usually at 100% keeps its band inside the track.
 */
export function bandAt(lo: number, hi: number): CSSProperties {
  const width = `max(4px, ${hi - lo}%)`;
  return hi > 50 ? { right: `${100 - hi}%`, width } : { left: `${lo}%`, width };
}

const shortDay = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const dayWord = (t: number) => (new Date(t).toDateString() === new Date().toDateString() ? "Today" : shortDay.format(t));

/** What the track shows beyond the figures beside it: the week's highest (a battery's lowest), when it was, and where the part slows down. */
/** Whether an element took focus from the keyboard, not a press, as the browser judges it for its focus ring. */
const byKeys = (el: Element) => { try { return el.matches(":focus-visible"); } catch { return false; } };

function trackTip(r: PartRow, label: string, last: boolean, { said, range }: ReturnType<typeof useFormat>): TipContent | null {
  const mark = r.id === "battery" ? r.low && { name: "Lowest this week", value: r.low.value, at: r.low.at, game: null } : r.high && { name: "Highest this week", ...r.high };
  const rows = [
    // The reading now and its usual lead, as the row's dot and band do; the week's extreme and the limit follow.
    ...(r.now != null ? [{ name: last ? "Last" : "Current", value: said(r, r.now) }] : []),
    ...(r.usual ? [{ name: "Usual", value: range(r, r.usual.lo, r.usual.hi) }] : []),
    ...(mark ? [{ name: mark.name, value: said(r, mark.value), color: r.id === "battery" ? undefined : r.ranHot ? "var(--hot-text)" : "var(--s-mark-a)" }] : []),
    ...(r.limit != null && r.limit < r.scale.max ? [limitRow(r, said(r, r.limit))] : []),
  ];
  if (!rows.length) return null;
  return { title: label, rows, note: mark ? `${dayWord(mark.at)}${mark.game ? `, in ${mark.game}` : ""}` : undefined };
}

function Track({ r, asleep, on }: { r: PartRow; asleep: boolean; on?: ReturnType<ReturnType<typeof useTip>["on"]> }) {
  if ((r.state === "unread" && !asleep) || r.unit == null) return <span className="pbp-track none" aria-hidden="true" />;
  const pos = (v: number) => `${at(r, v)}%`;
  return (
    <span className="pbp-track" aria-hidden="true" {...on}>
      {r.usual && <i className="pbp-band" style={bandAt(at(r, r.usual.lo), at(r, r.usual.hi))} />}
      {/* Only a week that ran hot leaves a mark, in the color of the words beside it that say so. */}
      {r.high && r.ranHot && <i className="pbp-high look" style={{ left: pos(r.high.value) }} />}
      {r.now != null && <i className={`pbp-dot${r.state === "hot" || r.state === "slowing" ? " look" : ""}`} style={{ "--at": at(r, r.now).toFixed(2) } as CSSProperties} />}
    </span>
  );
}

/** The reading now. It eases to each new reading, so the list is alive without a figure ever jumping. */
function Now({ r, parts }: { r: PartRow; parts: (r: PartRow, v: number) => [string, string] }) {
  const v = useEased(r.now);
  const [num, unit] = v != null ? parts(r, v) : ["–", ""];
  return <b>{num}{unit && <small>{unit === "rpm" ? ` ${unit}` : unit}</small>}</b>;
}

/** Home's PC widget as a calm list: one row per part, with its reading now against its own usual and its limit. */
/** `points` is null while the week is read, and when it couldn't be (`unread`). */
export function PartByPart({ points, unread: noWeek, names, box }: { points: HistoryPoint[] | null; unread?: boolean; names: boolean; box: TileBox }) {
  const { pc, ask } = useApp();
  const fmt = useFormat();
  const t = useTip();
  const view = partByPart(pc, points ?? []);
  const loading = points == null;
  const laptop = pc.kind === "laptop";
  const paused = pausedLabel(pc), last = lastOnly(pc);
  const head = headline(view, pc.name, pc.online, laptop, paused);
  // Parts with nothing to read (and not just asleep) don't take a row each: they close the list in one quiet line.
  const blind = (r: PartRow) => r.state === "unread" && !pc.parts?.[r.id]?.asleep;
  const rows = view.rows.filter((r) => !blind(r));
  const nameOf = (id: string) => (id === "gpu" ? graphicsWord(pc.kind) : (PLAIN[id] ?? { label: shortType(pc.parts![id].type) }).label);
  const unread = view.rows.filter(blind).map((r) => nameOf(r.id).toLowerCase());
  const [list, fits] = useFit<HTMLUListElement>(rows.length, { on: box.cols > 1, reserve: 36, watch: `${names}${loading}` });
  const rest = rows.length - fits;
  // The rows are readings, so one opens that part on Performance.
  const open = (id: string) => { location.hash = performanceOf(id, (pc.drives?.find((d) => d.system) ?? pc.drives?.[0])?.disk); };
  return (
    <section className="f-pbp" aria-labelledby="f-pbp-title">
      <div className="pbp-head">
        <div className="pbp-top">
          <div className="f-kicker">{pc.name}, part by part{pc.online && !paused && !loading && <span className="pbp-live"><i aria-hidden="true" />Live</span>}</div>
          <button type="button" className="f-link" onClick={() => ask(`What's normal for each part of ${pc.name}, and how close does it get to its limits?`)}>What's normal?<Go /></button>
        </div>
        <div className="pbp-says">
          <h2 id="f-pbp-title">{head.title}</h2><span aria-hidden="true">. </span>
          <p>{head.now && <>{head.now} </>}{noWeek ? <span>Rig couldn't read its week just now.</span> : !loading && <span className={head.week.look ? "look" : undefined}>{head.week.text}</span>}</p>
        </div>
      </div>
      <ul className="pbp-list" ref={list} aria-label="Parts">
        {rows.slice(0, fits).map((r, i) => {
          const p = pc.parts![r.id];
          const plain = PLAIN[r.id] ?? { label: shortType(p.type) };
          const model = names && !isPlaceholderName(p.name) ? shortModel(p.model ?? p.name) : null;
          // Asleep, the part keeps its week: the usual band and highest from when it last worked.
          const asleep = r.now == null && !!p.asleep;
          const state = stateOf(r, asleep, last, pc.battery), week = loading && (r.state !== "unread" || asleep) ? null : weekOf(r, !view.usualWhen, fmt.said, asleep);
          const tip = loading ? null : trackTip(r, r.id === "gpu" ? graphicsWord(pc.kind) : plain.label, last, fmt);
          return (
            <li key={r.id}>
              {/* A row reached by the keyboard shows its track's card too, so the usual and the limit aren't for the pointer only. */}
              <button type="button" className="pbp-row" onClick={() => open(r.id)}
                onFocus={(e) => { const track = e.currentTarget.querySelector(".pbp-track:not(.none)"); if (tip && track && byKeys(e.currentTarget)) t.show(track, tip); }} onBlur={t.hide}>
                <span className="pbp-name">
                  <i aria-hidden="true" />
                  <b>{r.id === "gpu" ? graphicsWord(pc.kind) : plain.label}{model && <small> {model}</small>}</b>
                </span>
                <span className="pbp-now">
                  <Now r={r} parts={fmt.parts} />
                </span>
                <span className="pbp-week">
                  <Track r={r} asleep={asleep} on={tip ? t.on(tip) : undefined} />
                  {r.usual && !(r.id === "battery" && steady(r)) && <span>usual {fmt.range(r, r.usual.lo, r.usual.hi)}</span>}
                </span>
                {/* The first row names its dot and band, once, so the list needs no key at its foot. */}
                {i === 0 && r.now != null && (
                  <span className="pbp-label" aria-hidden="true"><span><i className="k-now" />{last ? "Last" : "Current"}</span>{r.usual && view.usualWhen && <span><i className="k-band" />{usualName(view.usualWhen, r.id)}</span>}</span>
                )}
                <span className="pbp-state">
                  <b className={state.look ? "look" : undefined}>{state.text}</b>
                  {week && <span className={week.look ? "look" : undefined}>{week.text}</span>}
                </span>
              </button>
            </li>
          );
        })}
        {rest > 0 && (
          <li data-more="" className="f-more">
            <a className="f-link" href="#pc">{rest === 1 ? "One more part" : `${rest} more parts`}<Go /></a>
          </li>
        )}
      </ul>
      {t.node}
      {unread.length > 0 && <p className="pbp-unread">Rig can't read the {new Intl.ListFormat("en", { type: "disjunction" }).format(unread)}: {unread.length === 1 ? "it has" : "they have"} no sensor.</p>}
    </section>
  );
}
