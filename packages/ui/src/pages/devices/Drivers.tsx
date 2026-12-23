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
  bytesWords, changedBeforeCrashes, classWords, compareVersions, crashLinkWords, dateWords, displayDriverOf, DRIVER_WORDS, driverTimeline, installedAt, oldVersions, packageWords, rollbackTarget, sinceWords, unswitchableWhy, versionWords, whenWords,
  type CrashLink, type DeviceDriver, type DriverPackage, type DriversRead, type DriversReply, type HelperStep, type PCEvent, type PreviewReply, type StepOutcome,
} from "@rig/core";
import { StepCard } from "../../components/change";
import { Row, Rows } from "../../components/Rows";
import { ReadFailed, readValue, useRead, type Read } from "../../reads";
import { useActions, useAppSelector, useMachineWord, useUI } from "../../state";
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
        {old.length > 0 && <span className="chip quiet">{old.length === 1 ? "1 older version" : `${old.length} older versions`} in the store, {bytesWords(oldBytes)}</span>}
      </div>
      <ReadFailed read={from} what="the drivers" />
      {flagged.map((d) => (
        <div key={d.device} className={links.get(d.device) || dumps.has(d.device) ? "drv-look" : "drv-look is-done"} data-device={d.device.toUpperCase()} tabIndex={-1}>
          <DriverPicture d={d} link={links.get(d.device)} dumps={dumps.get(d.device)} can={can} onDone={again} />
        </div>
      ))}
      {read.devices.length === 0 ? <p className="faint drv-line">Every device uses a driver that comes with Windows, so there are no other versions to go back to.</p> : rest.length > 0 && (
        <Rows label="Drivers">
          {rest.map((d) => {
            const older = d.others.filter((p) => compareVersions(p.version, d.current.version) < 0).length;
            const since = installedAt(d);
            return (
              <Row key={d.device} name={d.name} title={d.name} mark="dot" markLabel="Driver:"
                meta={<>{classWords(d.class)} · {packageWords(d.current)}{since != null && <span className="faint"> · in since {whenWords(since, now)}</span>}</>}
                tag={older > 0 ? <span className="chip quiet">{older === 1 ? "1 older" : `${older} older`}</span> : null}
                details={<DriverPicture d={d} can={can} onDone={again} bare />} />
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
export function DriverPicture({ d, link, dumps, can, onDone, bare }: { d: DeviceDriver; link?: CrashLink | null; /** Blue screen dumps that point at this driver. */ dumps?: DumpLink; can: boolean; onDone: () => void; bare?: boolean }) {
  const { openLink } = useActions();
  const [open, setOpen] = useState<DriverPackage | null>(null);
  const cardId = useId();
  const now = Date.now();
  const target = rollbackTarget(d);
  const since = installedAt(d);
  const why = unswitchableWhy(d);
  const marks = driverTimeline(d);
  const words = link ? crashLinkWords(d, link, now) : null;
  const pick = (p: DriverPackage) => setOpen(open?.inf === p.inf ? null : p);
  return (
    <section className="drv" aria-label={`${d.name} driver`}>
      <div className="drv-now">
        {!bare && <p className="drv-name"><span className="drv-kind">{classWords(d.class)}</span><b>{d.name}</b></p>}
        <p className="drv-ver"><span className="drv-num">{versionWords(d.current)}</span><span className="faint">{[dateWords(d.current.date), d.current.provider].filter(Boolean).join(" · ")}</span></p>
        <p className="drv-since faint">{since != null ? `In use since ${sinceWords(since, now)}` : "Windows' logs don't say when it went in."}</p>
      </div>
      {(words || dumps) && (
        <div className="drv-alert" role="note">
          {dumps && <p className="drv-alert-head">{dumpsWords(dumps)}</p>}
          {words && (dumps ? <p className="drv-dumps"><b>{words.title}</b></p> : <p className="drv-alert-head">{words.title}</p>)}
          {words && <p className="drv-line">{words.line}</p>}
          {words && <button type="button" className="f-link" onClick={() => openLink({ kind: "event", ...link!.event })}>See the first one</button>}
        </div>
      )}
      {marks.length > 1 && (
        <ol className="drv-track" aria-label="Versions in Windows' driver store, oldest first">
          {marks.map((m) => (
            <li key={m.pkg.inf} className={m.current ? "drv-mark is-now" : m.older ? "drv-mark is-older" : "drv-mark is-newer"}>
              <span className="drv-dot" aria-hidden="true" />
              <span className="drv-mark-ver">{versionWords(m.pkg)}</span>
              <span className="drv-mark-date faint">{dateWords(m.pkg.date) || "No date"}</span>
              <span className="drv-mark-state">{m.current ? "In use" : m.older ? "Older, in store" : "Newer, in store"}</span>
              {m.installedAt != null && <span className="drv-mark-date faint">Put in {whenWords(m.installedAt, now)}</span>}
              {can && !why && !m.current && m.pkg.inf !== target?.inf && (
                <OpenButton id={cardId} className="f-link drv-use" open={open?.inf === m.pkg.inf} label={`Switch to ${versionWords(m.pkg)}`} onToggle={() => pick(m.pkg)}>Use this one…</OpenButton>
              )}
            </li>
          ))}
        </ol>
      )}
      <div className="drv-acts">
        {target && can && !why && (
          <OpenButton id={cardId} className={link || dumps ? "btn primary sm" : "btn sm"} open={open?.inf === target.inf} onToggle={() => pick(target)}>{`Roll back to ${versionWords(target)}…`}</OpenButton>
        )}
        {why && marks.length > 1 && <p className="faint drv-line">{why}</p>}
        {!target && <p className="faint drv-line">{d.unread ? "Rig couldn't read this driver's files, so it can't show older versions. Device Manager can." : "No older version in Windows' driver store, so there's nothing to roll back to."}</p>}
        {target && !can && <p className="faint drv-line">Rolling back works from the Rig app on the PC itself.</p>}
      </div>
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
 * The graphics card's driver on its page, in place of the one-line version: the picture once the read has it, the line
 * (`fallback`) until then, anywhere the read can't be made, and when it doesn't list the card. `name` is what Windows
 * calls the card, whatever the person renamed it to, so another chip's driver never stands in for it. `after` is what goes under the picture: asking for a newer one.
 */
export function GpuDriver({ name, fallback, after }: { name: string; fallback: ReactNode; after?: ReactNode }) {
  const { load, again, from } = useDrivers();
  const can = useCanChange();
  if (load.state !== "read") return <>{fallback}<ReadFailed read={from} what="when this driver went in and its older versions" /></>;
  const d = displayDriverOf(load.read, name);
  if (!d) return <>{fallback}</>;
  return (
    <div className="drv-part">
      <DriverPicture d={d} link={changedBeforeCrashes(d, load.events, Date.now())} can={can} onDone={again} bare />
      {after}
    </div>
  );
}
