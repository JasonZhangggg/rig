// The picked drive under the rack, in the order people ask: what's on it, how long it'll last, what has happened to it, then
// every other fact in short rows.
import { useMemo, type ReactNode } from "react";
import { driveLife, driveStory, factOf, factWords, hoursADay, isTight, laneOf, linkRate, linkText, optimizedChip, parseLink, driveLetters, spaceText, type DriveMap, type DriveNow, type HistoryPoint, type LaneGroup, type NoDriveLife, type OptaneView, type UnitFacts } from "@rig/core";
import { Doors, SheetCard, Stack, rowsOf, useSheet } from "../../components/sheet";
import { useTip } from "../../components/Tip";
import { readValue, useRead } from "../../reads";
import { useActions, useAppSelector, useTemp } from "../../state";
import { useHere } from "../logs/Recorder";
import { ago } from "../games/words";
import { careTrouble, type DriveCareState } from "./DriveCare";
import { Trouble } from "./DriveDetail";
import { DriveStory } from "./DriveStory";
import { LifeLine, type LifeOf } from "./LifeLine";
import { useHealthRecord } from "./HealthRecord";
import { optaneState } from "./Optane";
import { SpaceBar } from "./SpaceBar";
import { StateWord, type State } from "./lines";
import { stateOf } from "./driveState";
import { briefName, lettersOf, totalOf, usedOf } from "./StorageMap";
import type { SheetWork } from "./StaySheet";

const Part = ({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) => (
  <section className="drv-part" aria-label={title}><div className="drv-h"><h3>{title}</h3>{right}</div>{children}</section>
);

/** Its name, how fast it runs and how it's doing, then anything wrong with it. */
export function DriveHead({ d, now, warm, care, unit, lanes }: { d: DriveMap; now?: DriveNow; warm: boolean; care: string | null; unit?: UnitFacts; lanes: LaneGroup[] | null }) {
  const temp = useTemp(), tip = useTip(), state = stateOf(d, now, warm, care), tight = isTight(d), because = unit && factOf(unit, "ssd.because");
  const lane = unit && laneOf(lanes, unit.id)?.lane, link = parseLink(unit?.facts["ssd.linkNow"]);
  const wrong = [
    ...(warm && now?.temp != null ? [`${temp(now.temp)}, ${d.media === "hdd" ? "wears faster" : "slows down"} past ${temp(now.limit)}`] : []),
    ...(lane?.slow ? [`Runs at ${lane.slow.replace(/, though it and its slot can do /, " of ")}`] : now?.link?.slow ? [`Runs at ${now.link.slow.now} of ${now.link.slow.best}`] : []),
    ...(tight ? ["Nearly full, so it slows down"] : []), ...(care ? [care] : []),
  ];
  return (
    <header className="drv-head">
      <h2>{d.model}</h2>
      <p>{link && <span className="num">{linkText(link)}</span>}{!wrong.length && d.optane !== "module" && <span {...(typeof because === "string" ? tip.on({ title: state.text, note: `${because}.` }) : {})}><StateWord s={state} /></span>}
        {d.optane === "module" && <span data-fact="ssd.health ssd.life"><StateWord s={d.lifeLeft != null ? { ...state, text: `${state.text}, ${d.lifeLeft}% life` } : state} /></span>}</p>
      {typeof because === "string" && <span className="sr-only" data-fact="ssd.because">{because}</span>}
      {tip.node}
      <Trouble d={d} brief />
      {wrong.length > 0 && <ul className="drv-look" aria-label="Worth a look">{wrong.map((w) => <li key={w}>{w}</li>)}</ul>}
    </header>
  );
}

/** What's on it, and the ways to make room and look after it. */
export function OnIt({ d, ways, care, work, optane, onOpen, onOptane }: { d: DriveMap; ways: ReactNode; care: DriveCareState | null; work?: SheetWork; optane?: OptaneView; onOpen: () => void; onOptane: () => void }) {
  const read = care && readValue(care), trouble = careTrouble(d, read), letters = driveLetters(d), here = useHere(), { client } = useActions();
  const last = letters.length && read ? optimizedChip(read.last[letters[0]]) : null;
  const tidy: State | null = work === "running" ? { text: "Working on it…" } : work === "done" ? { text: "Done, see how it went" } : trouble ? { text: trouble, tone: "look" } : last ? { text: last.text, ...(last.tone === "look" ? { tone: "look" as const } : {}) } : null;
  const files = d.volumes.length > 0 && totalOf(d) > 0;
  return (
    <Part title={optane ? "What it does" : "What's on it"} right={files && <span className="num">{spaceText(usedOf(d))} of {spaceText(totalOf(d))}</span>}>
      {optane ? <p className="drv-line">{optaneState(optane)}</p> : files ? <SpaceBar d={d} /> : <p className="drv-line">No drive letter, so no files to show.</p>}
      <div className="drv-acts">
        {ways}
        {optane && <button type="button" className="drv-act" aria-haspopup="dialog" onClick={onOptane}><b>What you can do with it</b></button>}
        {files && <button type="button" className="drv-act" aria-haspopup="dialog" onClick={onOpen}><b>{care && letters.length ? "Check and tidy" : "What fills it"}</b>{tidy && <StateWord s={tidy} />}</button>}
        {here && !!client.startTest && letters.length > 0 && <a className="drv-act" href="#test" aria-label={`Test the speed of ${d.model}`}><b>Test its speed</b></a>}
        {files && <Measured d={d} />}
      </div>
    </Part>
  );
}

/** When the folders were measured, and a way to measure again in the Rig app. */
function Measured({ d }: { d: DriveMap }) {
  const { client, toast } = useActions(), id = useAppSelector((c) => c.pc.id, Object.is);
  const measure = client.caps.local && client.measureDrives && (() => client.measureDrives!(id).catch((e) => toast(e instanceof Error ? e.message : "Couldn't measure the drives. Try again.")));
  const said = d.scanning ? "Measuring folders…" : d.scannedAt ? `Measured ${ago(Date.parse(d.scannedAt))}` : "Folders not measured yet";
  return measure && !d.scanning ? <button type="button" className="drv-act" onClick={() => void measure()}><b>Measure again</b><span className="st-state">{said}</span></button> : <span className="drv-act" aria-live="polite"><span className="st-state">{said}</span></span>;
}

const NO_LINE: Record<Exclude<NoDriveLife["kind"], "none" | "disk">, (l: NoDriveLife) => string> = {
  new: () => "Too new to say",
  fresh: (l) => `Under ${Math.max(2, Math.ceil(l.used ?? 0))}% used`,
  pace: (l) => (l.used === undefined ? "Not known yet" : `${Math.round(l.used)}% used`),
};
const UNDER: Record<Exclude<NoDriveLife["kind"], "none" | "disk">, (l: NoDriveLife) => string | null> = {
  new: () => "Rig follows its writes from 30 days of use.",
  fresh: (l) => (l.wroteTb !== undefined && l.ratedTb ? `${factWords(l.wroteTb * 1e12, "bytes")} of ${factWords(l.ratedTb * 1e12, "bytes")} rated writes` : null),
  pace: () => "Rig needs two weeks of readings for a pace.",
};

/** Hours a day this PC is on, only read where some drive has no pace of its own yet. */
function useOnADay(need: boolean): number | undefined {
  const { client } = useActions();
  const points = readValue(useRead<HistoryPoint[]>("history:30d", need && ((id) => client.history(id, "30d")), { onChange: false }));
  return useMemo(() => (points ? hoursADay(points, Date.now()) : undefined), [points]);
}

/** Every drive's life, worked out once, and the picked one's. */
export function HowLong({ drives, picked, onPick }: { drives: readonly { id: string; name: string; unit: UnitFacts }[]; picked: string; onPick: (id: string) => void }) {
  const pace = useAppSelector((c) => c.pc.drivePace, Object.is), on = useOnADay(drives.some((d) => !pace?.[d.unit.id]));
  const lives = useMemo(() => drives.map((d) => ({ ...d, life: driveLife(d.unit, pace?.[d.unit.id], on) })), [drives, pace, on]);
  const lines = useMemo(() => lives.filter((d): d is typeof d & LifeOf => d.life.kind === "line"), [lives]);
  const life = lives.find((d) => d.id === picked)?.life;
  if (!life || life.kind === "none") return null;
  return (
    <Part title="How long it'll last">
      {life.kind === "line" ? <LifeLine drives={lines} picked={picked} onPick={onPick} /> : life.kind === "disk" ? <p className="drv-line">Writing doesn't wear a hard disk. Watch its bad sectors.</p> : <p className="drv-short"><b>{NO_LINE[life.kind](life)}</b>{UNDER[life.kind](life) && <span>{UNDER[life.kind](life)}</span>}</p>}
    </Part>
  );
}

export function SoFar({ unit, onOpen }: { unit: UnitFacts; onOpen: (counter?: string) => void }) {
  const record = useHealthRecord(unit);
  const lines = useMemo(() => driveStory(unit).length, [unit]);
  if (!lines) return null;
  return (
    <Part title="Its life so far" right={record && <button type="button" className="drv-all" aria-haspopup="dialog" onClick={() => onOpen()}>All {record.rows.length} counters</button>}>
      <DriveStory unit={unit} record={record} onOpen={onOpen} />
    </Part>
  );
}

const INTERFACE = ["ssd.interface", "ssd.linkNow", "ssd.linkMax", "ssd.standard", "ssd.controller", "ssd.genuine", "ssd.nandType", "ssd.ratedRead", "ssd.ratedWrite", "ssd.rotation", "ssd.buffer", "ssd.queue", "ssd.address"];

/** The facts nothing above says, in columns on the bare page. */
export function DriveFacts({ unit, lanes }: { unit: UnitFacts; lanes: LaneGroup[] | null }) {
  const page = useSheet();
  const drawn = useMemo(() => ["ssd.life", "ssd.because", ...(page.rows.get("ssd.life")?.value === undefined ? [] : ["ssd.health"]), ...driveStory(unit).flatMap((l) => l.bits.map((b) => b.fact))], [unit, page.rows]);
  const table = page.rows.get("ssd.table")?.value !== undefined ? ["ssd.table"] : [];
  const left = (ids: string[]) => rowsOf(page, ids).map((r) => r.id).filter((id) => !drawn.includes(id));
  return (
    <>
      <div className="drv-facts">
        <Stack>
          <SheetCard title="Drive" of={["drive"]} words={{ "ssd.number": { name: "In Windows" }, "ssd.wwn": { name: "Worldwide name" } }} />
          <SheetCard title="Features" of={["features", "ata"]} />
        </Stack>
        <Stack><SheetCard title="Interface" of={INTERFACE} words={{ "ssd.controller": { name: "Controller by" } }} after={<SlotRow unit={unit} lanes={lanes} />} /></Stack>
        <Stack>
          <SheetCard title="Health" of={left(["health", "nvmeErrors", "sataErrors", "heat"])} />
          <SheetCard title="Layout" of={["layout"]} words={{ "ssd.logical": { name: "Sectors in Windows" }, "ssd.physical": { name: "Sectors inside" } }} />
        </Stack>
      </div>
      <Doors groups={page.sheet.groups.filter((g) => g.deep && !(g.id === "smart" && table.length)).map((g) => g.id)} />
    </>
  );
}

/** The slot it's in and what that can do, which the drive itself doesn't know. */
function SlotRow({ unit, lanes }: { unit: UnitFacts; lanes: LaneGroup[] | null }) {
  const at = laneOf(lanes, unit.id);
  if (!at) return null;
  const { lane, side } = at, can = lane.slotCan ? parseLink(lane.slotCan.replace(" ", " PCIe ")) : undefined, rate = linkRate(can);
  const rows = [["Slot", `${lane.slot}${lane.guessed ? ", Rig's guess" : ""}`], ...(can ? [["Slot at most", `${linkText(can)}${rate ? `, ${rate.toFixed(1)} GB/s` : ""}`]] : []), ...(side === "unknown" ? [] : [["Lanes from", side === "cpu" ? "Processor" : "Chipset"]])];
  return <dl className="ps-rows drv-slot">{rows.map(([k, v]) => <div key={k} className="ps-row"><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

export const nameOfDrive = (d: DriveMap, now?: DriveNow) => `${lettersOf(d) ? `${lettersOf(d)} ` : ""}${briefName(d, now)}`;
