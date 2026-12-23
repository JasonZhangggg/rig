// Drivers, on the Devices tab and on the graphics card's page: for each device with a maker's driver, the version it
// uses with its date and maker, when Windows put it in, and every other version still in Windows' driver store, drawn
// as a short line of versions, oldest on the left (packages/core/src/drivers.ts).
//
// Two things to do, each on Rig's usual card (it reads first, runs only once approved, makes a restore point and says
// what Undo does): Roll back to the newest older version, or switch to any other one on the line, and Remove old
// versions no device uses, with a copy kept for undo unless the person unticks it. A driver that went in just before
// new crashes says so first, with Roll back beside it. Rig never downloads a driver: every version shown is already on
// the PC. The buttons show only in the Rig app on the PC itself.

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  bytesWords, changedBeforeCrashes, classWords, compareVersions, crashLinkWords, dateWords, datedOn, displayDriverOf, DRIVER_WORDS, driverTimeline, installedAt, oldVersions, packageWords, problemWords, rollbackTarget, sinceWords, unswitchableWhy, versionWords, whenWords,
  type CrashLink, type DeviceDriver, type Driver, type DriverPackage, type DriversRead, type DriversReply, type HelperStep, type PCEvent, type PreviewReply, type StepOutcome,
} from "@rig/core";
import { StepCard } from "../../components/change";
import { Row, Rows } from "../../components/Rows";
import { CheckAgain, ReadFailed, readValue, useRead, type Read } from "../../reads";
import { useActions, useAppSelector, useMachineWord, useUI } from "../../state";
import { DriverHowTo, driverMaker, DriverNow, graphicsMaker, releasedOn } from "./DriverHowTo";
import { useHere } from "../logs/Recorder";
import { useCrashCauses } from "../logs/CrashCause";
import { OpenButton, OpenCard } from "../../components/InPlace";
import { Loading } from "../../components/Loading";

export type DriversLoad =
  | { state: "reading" }
  | { state: "read"; read: DriversRead; events: PCEvent[] }
  | { state: "unsupported"; reason: Extract<DriversReply, { kind: "unsupported" }>["reason"] }
  | { state: "failed"; message: string };
type DriversAnswer = { reply: DriversReply; events: PCEvent[] };

/** The drivers read and the events it's checked against. `from` is the read itself, for saying it failed. */
export function useDrivers(): { load: DriversLoad; again: () => void; from: Read<DriversAnswer> } {
  const { client } = useActions();
  // A graphics driver put in while the page is open changes what the PC says of its chips, and the list is out of date.
  const graphics = useAppSelector((c) => (c.pc.graphics ?? []).map((g) => g.driver ?? "").join(), Object.is);
  const from = useRead<DriversAnswer>("drivers", client.drivers && (async (id) => {
    const [reply, events] = await Promise.all([client.drivers!(id), client.events(id).catch(() => [] as PCEvent[])]);
    return { reply, events };
  }), { also: graphics });
  const got = readValue(from);
  const load: DriversLoad = got?.reply.kind === "done" ? { state: "read", read: got.reply.read, events: got.events }
    : got ? { state: "unsupported", reason: got.reply.reason }
      : from.state === "failed" ? { state: "failed", message: from.message }
        : from.state === "off" ? { state: "unsupported", reason: "elsewhere" } : { state: "reading" };
  return { load, again: from.again, from };
}

/** Whether driver changes can be made from here: the Rig app on the PC itself. */
function useCanChange() {
  const { client } = useActions();
  return useHere() && !!client.previewStep && !!client.applyStep && client.caps.applyChanges;
}

const sw = (d: DeviceDriver, p: DriverPackage): HelperStep => ({ kind: "native", op: { name: "driverVersion", device: d.device, inf: p.inf } });

/** Devices by what needs a look first: a driver changed before crashes, then graphics, then those with other versions to go to. */
const ORDER = ["display", "net", "media", "bluetooth"];
const rank = (d: DeviceDriver) => (ORDER.includes(d.class.toLowerCase()) ? ORDER.indexOf(d.class.toLowerCase()) : ORDER.length) - (d.others.length ? 10 : 0);

/** How many blue screen dumps point at a device's driver (crashCauses.ts), with the driver's file. */
interface DumpLink { count: number; of: number; file: string }

/** The Drivers section of the Devices tab. */
export function DriversSection({ drivers: { load, again, from } }: { drivers: ReturnType<typeof useDrivers> }) {
  const causes = useCrashCauses();
  const ui = useUI();
  const { set } = useActions();
  // The device a blue screen's likely cause opened, taken once: it shows first, and comes into view.
  const [asked] = useState(() => ui.driverAt);
  useEffect(() => { if (asked) set({ driverAt: null }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const sectionRef = useRef<HTMLElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (!asked || scrolled.current || load.state !== "read") return;
    const el = [...(sectionRef.current?.querySelectorAll<HTMLElement>("[data-device]") ?? [])].find((x) => x.dataset.device === asked.toUpperCase());
    if (el) { scrolled.current = true; el.scrollIntoView({ block: "center" }); el.focus({ preventScroll: true }); }
  });
  const name = useAppSelector((c) => c.pc.name, Object.is);
  const can = useCanChange();
  const [cleaning, setCleaning] = useState(false);
  // A device that led the section stays at the top after a roll back, so its card and Undo stay where the person is.
  const pinned = useRef(new Set<string>());
  if (load.state === "unsupported" && load.reason === "elsewhere") return null;
  const head = <h2 id="drv-h" className="mt-h">Drivers</h2>;
  if (load.state !== "read") {
    return (
      <section className="drv-sec" aria-labelledby="drv-h">
        {head}
        {load.state === "reading" ? <Loading className="drv-line">Reading which driver each device uses…</Loading> : load.state !== "failed" && <p className="faint drv-line">Update Rig on {name} to see its drivers. Settings, Updates has the newest version.</p>}
        <ReadFailed read={from} what="the drivers" />
      </section>
    );
  }
  const { read, events } = load;
  const now = Date.now();
  const links = new Map(read.devices.map((d) => [d.device, changedBeforeCrashes(d, events, now)]));
  const dumps = new Map<string, DumpLink>();
  for (const d of read.devices) {
    // Only dumps made with the version in use now: after a roll back they no longer speak of this driver.
    const hits = causes?.dumps.filter((x) => x.cause && !x.cause.windows && x.cause.devices.some((id) => id.toUpperCase() === d.device.toUpperCase()) && (!x.cause.version || x.cause.version === d.current.version)) ?? [];
    if (hits.length) dumps.set(d.device, { count: hits.length, of: causes!.dumps.length, file: hits[0].cause!.file });
  }
  for (const d of read.devices) if (links.get(d.device) || dumps.has(d.device) || d.device.toUpperCase() === asked?.toUpperCase()) pinned.current.add(d.device);
  const flagged = read.devices.filter((d) => pinned.current.has(d.device));
  const rest = read.devices.filter((d) => !pinned.current.has(d.device)).sort((a, b) => rank(a) - rank(b));
  const old = oldVersions(read);
  const oldBytes = old.reduce((n, o) => n + (o.pkg.bytes ?? 0), 0);
  return (
    <section className="drv-sec" aria-labelledby="drv-h" ref={sectionRef}>
      <div className="drv-top">
        {head}
        {old.length > 0 && <span className="chip quiet">{old.length === 1 ? "1 older version" : `${old.length} older versions`} kept by Windows, {bytesWords(oldBytes)}</span>}
      </div>
      <ReadFailed read={from} what="the drivers" />
      {flagged.map((d) => (
        <div key={d.device} className={links.get(d.device) || dumps.has(d.device) ? "drv-look" : "drv-look is-done"} data-device={d.device.toUpperCase()} tabIndex={-1}>
          <DriverPicture d={d} link={links.get(d.device)} dumps={dumps.get(d.device)} can={can} onDone={again} from={from} />
        </div>
      ))}
      {read.devices.length === 0 ? <p className="faint drv-line">Every device uses a driver that comes with Windows, so there are no other versions to go back to.</p> : rest.length > 0 && (
        <Rows label="Drivers">
          {rest.map((d) => {
            const older = d.others.filter((p) => compareVersions(p.version, d.current.version) < 0).length;
            const since = installedAt(d);
            return (
              <Row key={d.device} name={d.name} title={d.name} mark="dot" markLabel="Driver:"
                meta={<>{classWords(d.class)} driver {versionWords(d.current)}{releasedOn(d.current.date) && `, released ${releasedOn(d.current.date)}`}{since != null && <span className="faint">, installed {whenWords(since, now)}</span>}</>}
                tag={older > 0 ? <span className="chip quiet">{older === 1 ? "1 older" : `${older} older`}</span> : null}
                details={<DriverPicture d={d} can={can} onDone={again} from={from} bare />} />
            );
          })}
        </Rows>
      )}
      {old.length > 0 && (can
        ? <OpenButton id="drv-clean" className="btn sm drv-clean-open" open={cleaning} onToggle={() => setCleaning(!cleaning)}>Remove old versions…</OpenButton>
        : <p className="faint drv-line">Removing old versions works from the Rig app on {name}.</p>)}
      {cleaning && can && <OpenCard id="drv-clean"><Cleanup read={read} onClose={() => setCleaning(false)} onDone={again} /></OpenCard>}
      <p className="faint drv-line">Rig only uses drivers Windows already has. It never downloads one.</p>
    </section>
  );
}

/** One device's driver: the version now, a line of every version in the store, and Roll back. `bare` leaves out the name, for a row that already shows it. */
export function DriverPicture({ d, link, dumps, can, onDone, from, ask, bare }: { d: DeviceDriver; link?: CrashLink | null; /** Blue screen dumps that point at this driver. */ dumps?: DumpLink; can: boolean; onDone: () => void; /** The read it's from, for Check again. */ from?: Read<unknown>; ask?: ReactNode; bare?: boolean }) {
  const { openLink } = useActions();
  const [open, setOpen] = useState<DriverPackage | null>(null);
  const cardId = useId();
  const now = Date.now();
  const target = rollbackTarget(d);
  const since = installedAt(d);
  const why = unswitchableWhy(d);
  const marks = driverTimeline(d);
  // Older helpers don't say whether the device works, so nothing is said then.
  const problem = (d as { problem?: number }).problem;
  const chip = d.class.toLowerCase() === "display" ? graphicsMaker(d.current.provider) : undefined;
  const words = link ? crashLinkWords(d, link, now) : null;
  const back = target && can && !why && (
    <OpenButton id={cardId} className={link || dumps ? "btn primary sm" : "btn sm"} open={open?.inf === target.inf} onToggle={() => pick(target)}>{`Roll back to ${versionWords(target)}…`}</OpenButton>
  );
  const pick = (p: DriverPackage) => setOpen(open?.inf === p.inf ? null : p);
  return (
    <section className="drv" aria-label={`${d.name} driver`}>
      {!bare && <p className="drv-name"><span className="drv-kind">{classWords(d.class)}</span><b>{d.name}</b></p>}
      <DriverNow maker={driverMaker(d.current.provider)} version={versionWords(d.current)} released={releasedOn(d.current.date)} installed={since != null ? sinceWords(since, now) : null}
        trouble={problem ? `It ${problemWords(problem).short}.` : null} />
      {(words || dumps) && (
        <div className="drv-alert" role="note">
          {dumps && <p className="drv-alert-head">{dumpsWords(dumps)}</p>}
          {words && (dumps ? <p className="drv-dumps"><b>{words.title}</b></p> : <p className="drv-alert-head">{words.title}</p>)}
          {words && <p className="drv-line">{words.line}</p>}
          {words && <button type="button" className="f-link" onClick={() => openLink({ kind: "event", ...link!.event })}>See the first one</button>}
        </div>
      )}
      {marks.length > 1 && (
        <ol className="drv-track" aria-label="Versions on this PC, oldest first">
          {marks.map((m) => (
            <li key={m.pkg.inf} className={m.current ? "drv-mark is-now" : m.older ? "drv-mark is-older" : "drv-mark is-newer"}>
              <span className="drv-dot" aria-hidden="true" />
              <span className="drv-mark-ver">{versionWords(m.pkg)}</span>
              <span className="drv-mark-date faint">{dateWords(m.pkg.date) ? `Released ${dateWords(m.pkg.date)}` : "No release date"}</span>
              <span className="drv-mark-state">{m.current ? "In use" : m.older ? "Older, kept by Windows" : "Newer, kept by Windows"}</span>
              {m.installedAt != null && <span className="drv-mark-date faint">Installed {whenWords(m.installedAt, now)}</span>}
              {can && !why && !m.current && m.pkg.inf !== target?.inf && (
                <OpenButton id={cardId} className="f-link drv-use" open={open?.inf === m.pkg.inf} label={`Switch to ${versionWords(m.pkg)}`} onToggle={() => pick(m.pkg)}>Use this one…</OpenButton>
              )}
            </li>
          ))}
        </ol>
      )}
      {chip
        ? <GetNewer maker={chip} card={d.name} version={versionWords(d.current)} released={releasedOn(d.current.date)} from={from} ask={ask}>{back}</GetNewer>
        : (back || ask) && <div className="drv-acts">{back}{ask}</div>}
      {why && marks.length > 1 && <p className="faint drv-line">{why}</p>}
      {target && !can && <p className="faint drv-line">Rolling back works from the Rig app on the PC itself.</p>}
      {/* Only where going back is what someone would want is it worth saying that they can't. */}
      {!target && (link || dumps) && <p className="faint drv-line">{d.unread ? "Rig couldn't read this driver's files, so it can't show older versions. Device Manager can." : "There's no older version on this PC to go back to."}</p>}
      {open && can && (
        <OpenCard id={cardId} className="drv-card">
          <DriverCard step={sw(d, open)} title={`${compareVersions(open.version, d.current.version) < 0 ? "Rolled back" : "Switched"} ${d.name} to ${versionWords(open)}`}
            why={link ? `${crashLinkWords(d, link, now).title}. You chose to go back to the version before.` : dumps ? `${dumpsWords(dumps)}. You chose to go back to the version before.` : "You chose another version of this driver on the Devices tab."}
            undoLine={`Rig makes a restore point first, and Undo switches back to ${packageWords(d.current)}.`}
            onClose={() => setOpen(null)} onDone={onDone} />
        </OpenCard>
      )}
    </section>
  );
}

/** "Both blue screen dumps point at nvlddmkm.sys": the dumps that name this driver, in a few words. */
export function dumpsWords(x: DumpLink): string {
  const which = x.count === x.of ? (x.of === 1 ? "The last blue screen's crash dump points" : x.of === 2 ? "Both blue screen crash dumps point" : `All ${x.of} blue screen crash dumps point`) : `${x.count} of ${x.of} blue screen crash dumps point`;
  return `${which} at ${x.file}, this driver`;
}

/** Old versions no device uses, picked one by one, with a copy kept for undo unless unticked. */
function Cleanup({ read, onClose, onDone }: { read: DriversRead; onClose: () => void; onDone: () => void }) {
  const old = oldVersions(read);
  // The one a roll back would go to stays, unless the person ticks it too.
  const [picked, setPicked] = useState(() => new Set(old.filter((o) => !o.newest).map((o) => o.pkg.inf)));
  const [keep, setKeep] = useState(true);
  // What the card removes, fixed when the person asks for it: once it runs, the read no longer lists those packages,
  // and the card has to keep showing what it did, with its Undo.
  const [review, setReview] = useState<{ infs: string[]; keep: boolean } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  const total = old.reduce((n, o) => n + (o.pkg.bytes ?? 0), 0);
  const chosen = old.filter((o) => picked.has(o.pkg.inf));
  const bytes = chosen.reduce((n, o) => n + (o.pkg.bytes ?? 0), 0);
  const flip = (inf: string) => { const next = new Set(picked); if (next.has(inf)) next.delete(inf); else next.add(inf); setPicked(next); setReview(null); };
  const infs = chosen.map((o) => o.pkg.inf);
  return (
    <div className="drv-clean" role="region" aria-label="Remove old versions" tabIndex={-1} ref={ref}>
      <div className="drv-bar" role="meter" aria-label="Old versions picked to remove" aria-valuemin={0} aria-valuemax={total || 1} aria-valuenow={bytes} aria-valuetext={`${bytesWords(bytes)} of ${bytesWords(total)}`}>
        <i style={{ width: `${total ? Math.max(bytes ? 2 : 0, Math.round((bytes / total) * 100)) : 0}%` }} />
      </div>
      <p className="drv-line"><b>Frees {bytesWords(bytes)}</b> <span className="faint">of {bytesWords(total)} in old versions no device uses</span></p>
      <ul className="drv-pick" aria-label="Old versions">
        {old.map((o) => (
          <li key={o.pkg.inf}>
            <label>
              <input type="checkbox" checked={picked.has(o.pkg.inf)} onChange={() => flip(o.pkg.inf)} />
              <span className="drv-pick-main"><b>{versionWords(o.pkg)}</b> <span className="faint">{[dateWords(o.pkg.date), o.of].filter(Boolean).join(" · ")}</span></span>
              <span className="drv-pick-size">{bytesWords(o.pkg.bytes ?? 0)}</span>
            </label>
            {o.newest && <span className="drv-pick-note faint">{picked.has(o.pkg.inf) ? "Roll back won't be possible without it" : "Kept, so Roll back still works"}</span>}
          </li>
        ))}
      </ul>
      <label className="drv-keep">
        <input type="checkbox" checked={keep} onChange={(e) => { setKeep(e.target.checked); setReview(null); }} />
        <span>Keep a copy so this can be undone<span className="faint"> · in {DRIVER_WORDS.copies}, taking the same space until you delete it</span></span>
      </label>
      <div className="drv-acts">
        {!review && <button type="button" className="btn ghost sm" onClick={onClose}>Not now</button>}
        <OpenButton id="drv-review" className="btn primary sm" disabled={!infs.length} open={!!review} onToggle={() => setReview(review ? null : { infs, keep })}>{infs.length === 1 ? "Remove 1 old version…" : `Remove ${infs.length} old versions…`}</OpenButton>
      </div>
      {review && (
        <OpenCard id="drv-review"><DriverCard key={`${review.infs.join(",")}:${review.keep}`} step={{ kind: "native", op: { name: "driverCleanup", infs: review.infs, keep: review.keep } }}
          title={`Removed ${review.infs.length === 1 ? "an old driver version" : `${review.infs.length} old driver versions`}`}
          why="You chose old driver versions no device uses on the Devices tab." onClose={() => setReview(null)} onDone={onDone} /></OpenCard>
      )}
    </div>
  );
}

/** Rig's card for a driver step: it reads as it opens, then waits for the person, like the drive and restore point cards. */
function DriverCard({ step, title, why, undoLine, onClose, onDone }: { step: HelperStep; title: string; why: string; undoLine?: ReactNode; onClose: () => void; onDone: () => void }) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const [steps, setSteps] = useState(false);
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const read = () => run("read the driver", async () => {
    if (!client.previewStep) return;
    setOutcome(null);
    setPreview(await client.previewStep(pc.id, step, false));
  });
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void read(); } });
  if (steps) {
    return (
      <div className="drv-own">
        <p className="muted">To do it yourself: open Device Manager, right-click the device, choose Properties, then the Driver tab. Roll Back Driver goes to the version before; Update driver, Browse my computer, Let me pick picks any version Windows has.</p>
        <button className="f-link" type="button" onClick={onClose}>Close</button>
      </div>
    );
  }
  return (
    <>
      {undoLine && !outcome && <p className="faint drv-line">{undoLine}</p>}
      <StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
        onRead={read}
        onApply={() => run("make this change", async () => {
          if (preview?.outcome !== "ready" || !client.applyStep) return;
          setOutcome({ apply: await client.applyStep(pc.id, preview.nonce, { title, by: "you", why }) });
          await refreshChanges();
          onDone();
        })}
        onUndo={(force) => run("undo it", async () => {
          if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
          setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
          await refreshChanges();
          onDone();
        })}
        onDecline={onClose}
        onSteps={() => setSteps(true)} />
    </>
  );
}

/**
 * The graphics card's driver on its page: what's installed as the PC's own details have it, then, once the drivers read
 * has it, when it was installed, its older versions and Roll back. `name` is what Windows calls the card, whatever the
 * person renamed it to, so another chip's driver never stands in for it. `ask` is the button that asks about it.
 */
export function GpuDriver({ name, driver, maker, ask }: { name: string; driver?: Driver; maker?: string; ask?: ReactNode }) {
  const { load, again, from } = useDrivers();
  const can = useCanChange();
  const d = load.state === "read" ? displayDriverOf(load.read, name) : null;
  if (d && load.state === "read") {
    return (
      <div className="drv-part">
        <DriverPicture d={d} link={changedBeforeCrashes(d, load.events, Date.now())} can={can} onDone={again} from={from} ask={ask} bare />
      </div>
    );
  }
  if (!driver) return <ReadFailed read={from} what="the driver" />;
  const released = datedOn(driver.note), version = maker ? driver.installed.replace(new RegExp(`^${maker} `), "") : driver.installed.replace(/^Driver /, "");
  return (
    <div className="drv-part">
      <section className="drv" aria-label="Driver">
        <DriverNow maker={maker} version={version} released={released} basic={driver.basic} trouble={driver.basic || released ? null : driver.note} />
        <GetNewer maker={maker} card={name} version={version} released={released} basic={driver.basic} from={from} ask={ask} />
        <ReadFailed read={from} what="when it was installed and its older versions" />
      </section>
    </div>
  );
}

/** What to do about a graphics driver: how to get a newer one, opened in place, and asking. With only Windows' basic one, installing the maker's is the thing to do, so its steps are open. */
function GetNewer({ from, ask, children, ...how }: Omit<Parameters<typeof DriverHowTo>[0], "back"> & { from?: Read<unknown>; ask?: ReactNode; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId(), word = useMachineWord();
  const steps = (
    <DriverHowTo {...how} back={from && from.state !== "off"
      ? <>Then come back here and press <CheckAgain read={from} />. Rig shows the new version.</>
      : `Rig shows the new version here within about ten minutes of the ${word} being back on.`} />
  );
  if (how.basic) return <>{steps}{ask && <div className="drv-acts">{ask}</div>}</>;
  return (
    <>
      <div className="drv-acts">
        {children}
        <OpenButton id={id} className="btn sm" open={open} onToggle={() => setOpen(!open)}>How to update it</OpenButton>
        {ask}
      </div>
      {open && <OpenCard id={id}>{steps}</OpenCard>}
    </>
  );
}
