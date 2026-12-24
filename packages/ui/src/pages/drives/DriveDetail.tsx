// One drive's sheet on Storage: what to do first when it's in trouble, what fills it, how Windows looks after it, and the
// figures the drive keeps about itself.

import { type ReactNode } from "react";
import { newSpots, spaceText, spotLines, wearWords, type DriveMap, type DriveNow } from "@rig/core";
import { Facts, type Fact } from "../../components/Lede";
import { useMarks } from "../../components/Tip";
import { useActions, useApp, useAppSelector, useMachineWord, useTemp } from "../../state";
import { useHere } from "../logs/Recorder";
import { ago } from "../games/words";
import { DriveCare, type DriveCareState } from "./DriveCare";
import { freeOf, isFull, totalOf, usedOf } from "./StorageMap";

/** Each share of a drive a step of graphite, darkest first; past the fifth they share the last. */
const STEP = ["s0", "s1", "s2", "s3", "s4"];
const plural = (n: number, one: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : `${one}s`}`;

/** What needs a look about how a drive runs, each in a sentence: its heat, and a link slower than it could be. */
export function useChecks(d: DriveMap, now: DriveNow | undefined, warm: boolean): string[] {
  const temp = useTemp();
  return [
    ...(warm ? [`It's at ${temp(now!.temp)}. ${d.media === "hdd" ? `Hard drives wear faster past ${temp(now!.limit)}` : `It slows itself down at ${temp(now!.limit)}`}, so more air over it helps.`] : []),
    ...(now?.link?.slow ? [now.link.slow.why] : []),
  ];
}

export function DriveDetail({ d, now, warm, care, figures = true }: { d: DriveMap; now?: DriveNow; warm: boolean; care: DriveCareState | null; /** Its counters too, where the page has no sheet of the drive to show them. */ figures?: boolean }) {
  const { client } = useActions();
  // The speed test is on My PC's Test tab, for a drive with a letter on the PC the Rig app runs on.
  const testable = useHere() && !!client.startTest && d.volumes.some((v) => /^[A-Z]:/i.test(v));
  const checks = useChecks(d, now, warm);
  return (
    <div className="st-body">
      <Trouble d={d} />
      {checks.length > 0 && <ul className="bu-checks">{checks.map((c) => <li key={c}>{c}</li>)}</ul>}
      <Space d={d} />
      {care && <DriveCare d={d} care={care} />}
      {figures && <Figures d={d} now={now} />}
      {testable && <p className="st-end"><a className="btn sm" href="#test" aria-label={`Test the speed of ${d.model}`}>Test its speed</a></p>}
    </div>
  );
}

/** What to do about a drive that may be failing or is wearing out, first things first. */
export function Trouble({ d, brief = false }: { d: DriveMap; /** The steps alone, where the counts are said beside them. */ brief?: boolean }) {
  const { set } = useApp();
  if (d.health.sev !== "bad" && d.health.sev !== "warn") return null;
  const now = d.health.sev === "bad" || !!d.badSpots || !!d.errors;
  return (
    <section className="st-trouble" aria-label="What to do">
      {!brief && d.badSpots && <p>{sentence(spotLines(d.badSpots))}</p>}
      {!brief && !!d.errors && <p>{`${plural(d.errors, "error")} it couldn't fix.`}</p>}
      <ol className="fs-steps" aria-label="What to do">
        <li>{now ? "Copy anything you need off it now." : "Keep a backup of what's on it."} <a className="f-link" href="#safety">See your backups</a></li>
        {now && <li>Don't save anything new to it.</li>}
        <li>{d.health.sev === "bad" ? "Replace it." : "Plan to replace it."} <a className="f-link" href="#upgrades" onClick={() => set({ shopCat: "storage" })}>See drives that fit</a></li>
      </ol>
    </section>
  );
}

const sentence = (parts: string[]) => `${parts.join(", ").replace(/^./, (c) => c.toUpperCase())}.`;

/** Used and free as one bar, each kind of thing a shade of it, named under it with the biggest in each. */
function Space({ d }: { d: DriveMap }) {
  const total = totalOf(d), free = freeOf(d), full = isFull(d);
  const shares = d.fills.filter((f) => f.kind !== "free");
  const unscanned = shares.length === 1 && shares[0].label === "Used";
  const share = (gb: number) => { const p = (gb / total) * 100; return p > 0 && p < 1 ? "Under 1%" : `${Math.round(p)}%`; };
  // The bar's shares and its free space, one Tab stop.
  const parts = [...shares.map((f) => ({ label: f.label, gb: f.gb })), ...(free > 0 ? [{ label: "Free", gb: free }] : [])];
  const m = useMarks({ n: parts.length, side: "below", tip: (k) => ({ title: parts[k].label, rows: [{ name: "Size", value: spaceText(parts[k].gb) }, { name: "Share", value: share(parts[k].gb) }] }) });
  if (!d.volumes.length || !(total > 0)) return null;
  return (
    <section className="st-space" aria-label={`Space on ${d.model}`}>
      <p className="st-big"><b className={full ? "is-look" : undefined}>{spaceText(free)}</b> free of {spaceText(total)}</p>
      <div className={`sm-bar${d.scanning && unscanned ? " is-scanning" : ""}`} role="img" aria-label={`${d.model}: ${d.fills.map((f) => `${f.label} ${spaceText(f.gb)}`).join(", ")}`} {...m.groupProps}>
        {shares.map((f, i) => <i key={f.kind + f.label} className={`sm-step ${STEP[Math.min(i, 4)]}`} style={{ flexGrow: f.gb }} {...m.mark(i)} />)}
        {free > 0 && <i className="sm-free" style={{ flexGrow: free }} {...m.mark(shares.length)} />}
      </div>
      {m.node}
      {!unscanned && shares.length > 0 && (
        <ul className="sm-fills" aria-label={`What fills ${d.model}`}>
          {shares.map((f, i) => (
            <li key={f.kind}>
              <i className={`sm-step ${STEP[Math.min(i, 4)]}`} aria-hidden="true" />
              <span className="sm-fill-name">{f.label}</span>
              <span className="num sm-fill-gb">{spaceText(f.gb)}</span>
              {f.top?.length ? <span className="sm-fill-top">{f.top.slice(0, 3).map((x) => x.name).join(", ") + (f.top.length > 3 ? ` and ${f.top.length - 3} more` : "")}</span> : null}
            </li>
          ))}
        </ul>
      )}
      <Measured used={usedOf(d)} unscanned={unscanned} />
    </section>
  );
}

/** When the folders were measured, and a way to measure again in the Rig app. */
function Measured({ used, unscanned }: { used: number; unscanned: boolean }) {
  const drives = useAppSelector((c) => c.pc.drives, Object.is);
  const { client, pc, toast } = useApp();
  const word = useMachineWord();
  const scanning = !!drives?.some((d) => d.scanning);
  const at = drives?.map((d) => d.scannedAt).filter(Boolean).sort()[0];
  const measure = client.caps.local && client.measureDrives
    ? () => client.measureDrives!(pc.id).catch((e) => toast(e instanceof Error ? e.message : "Couldn't measure the drives. Try again."))
    : null;
  return (
    <p className="sm-when">
      <span className="faint" aria-live="polite">{unscanned && `${spaceText(used)} used. `}{scanning ? `Measuring folders now. It runs slowly in the background so the ${word} stays quick.` : at ? `Folders measured ${ago(Date.parse(at))}.` : `Rig measures folders on the ${word} itself.`}</span>
      {measure && <button className="f-link" type="button" disabled={scanning} onClick={() => void measure()}>{scanning ? "Measuring…" : "Measure again"}</button>}
    </p>
  );
}

/** What the drive counts about itself, and what Windows doesn't say. */
export function Figures({ d, now }: { d: DriveMap; now?: DriveNow }) {
  const temp = useTemp();
  const noAdmin = useAppSelector((c) => !!c.pc.issues?.some((i) => i.id === "needs-admin"));
  const wear = wearWords(d.lifeLeft), slow = now?.link?.slow, at = now?.temp ?? d.temp;
  const tb = (n: number) => `${n.toFixed(1)} TB`;
  const add = (label: string, value: ReactNode | null | undefined, more: Partial<Fact> = {}): Fact[] => (value == null ? [] : [{ key: label, label, value, ...more }]);
  const facts: Fact[] = [
    ...add("Life left", d.lifeLeft != null ? `${d.lifeLeft}%` : null, { tone: d.lifeLeft != null && d.lifeLeft < 20 && "look", note: wear?.short }),
    ...add("Temperature", at != null ? temp(at) : null),
    ...add("Connection", now?.link?.text, { tone: slow && "look", note: slow ? `It can use ${slow.best}` : now?.link?.top ? "This board's fastest" : undefined }),
    ...(d.badSpots && d.health.sev === "ok" ? add("Bad spots", d.badSpots.moved || d.badSpots.failedReads ? d.badSpots.moved.toLocaleString("en-US") : "None", { note: d.badSpots.moved ? `${newSpots(d.badSpots) ?? "Moved to spare room"}. Rig says so if more come` : undefined }) : []),
    ...(d.badSpots?.failedReads && d.health.sev === "ok" ? add("Reads it gave up on", d.badSpots.failedReads.toLocaleString("en-US"), { note: "Over its life. Rig says so if more come" }) : []),
    ...add("Written so far", d.writtenTb != null ? tb(d.writtenTb) : null),
    ...add("Read so far", d.readTb != null ? tb(d.readTb) : null),
    ...add("Powered on", d.powerOnHours != null ? plural(d.powerOnHours, "hour") : null),
    ...add("Turned on", d.powerCycles != null ? plural(d.powerCycles, "time") : null),
    ...add("Lost power", d.unsafeShutdowns != null ? (d.unsafeShutdowns ? plural(d.unsafeShutdowns, "time") : "Never") : null, { note: d.unsafeShutdowns ? "Without shutting down" : undefined }),
  ];
  if (!facts.length && !d.unknown.length) return null;
  return (
    <section className="st-figs" aria-label={`Health of ${d.model}`}>
      <h3 className="st-h">Health</h3>
      <Facts className="st-facts" label={`Health of ${d.model}`} facts={facts} />
      {wear && <p className="sm-detail">{wear.long}</p>}
      {now?.slotGuessed && <p className="sm-detail faint">Windows doesn't say which M.2 slot a drive is in, so the slot is Rig's guess: Windows' own drive in the first one, then the order boards fill them.</p>}
      {d.unknown.length > 0 && (
        <ul className="sm-unknown faint" aria-label={`What Windows doesn't tell Rig about ${d.model}`}>
          {d.unknown.map((u) => <li key={u}>{noAdmin && u.startsWith("Hours powered on") ? "Hours powered on: Rig needs admin rights to read them" : u}</li>)}
        </ul>
      )}
    </section>
  );
}
