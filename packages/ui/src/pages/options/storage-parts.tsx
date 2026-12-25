// What all three looks at Storage are built from: each drive with its numbers, the ways to make room, and the sheets those open.
import { useMemo, type ReactNode } from "react";
import { driveLetters, driveLife, driveOrder, factOf, figureOf, laneOf, limitOf, linkRate, parseLink, unitReadings, unitSensorRows, yearsLeft, yearsWords, type Part, type PcieLink, type ReadingId, type SensorTrace, type UnitFacts } from "@rig/core";
import { useDetail } from "../../components/DetailSheet";
import { PartSheet, useSensorWords } from "../../components/sheet";
import { lastOnly } from "../../heatWords";
import { useKept } from "../../nav";
import { readValue } from "../../reads";
import { useApp, useAppSelector } from "../../state";
import { useLanes } from "../board/BoardView";
import { BigFiles, useBigDrives } from "../drives/Biggest";
import { careTrouble, useDriveCare } from "../drives/DriveCare";
import { DriveDetail } from "../drives/DriveDetail";
import { FreeSpace, useClearLine } from "../drives/FreeSpace";
import { HealthSheet, useHealthRecord } from "../drives/HealthRecord";
import { MakeRoom, useMoveLine } from "../drives/MakeRoom";
import { OptaneDetail, optaneLine, optaneStateWord } from "../drives/Optane";
import { StaySheet } from "../drives/StaySheet";
import { briefName, driveDetail, freeOf, kindOf, lettersOf, totalOf, useDrivesNow, useWarm } from "../drives/StorageMap";
import { firstDrive, stateOf } from "../drives/driveState";
import { useUnits } from "../sheets";
import { useHere } from "../logs/Recorder";

export type StorageProps = { part: Part; facts?: ReactNode };
export interface Live { now?: number; high?: number; trace?: SensorTrace }
const num = (u: UnitFacts | undefined, id: ReadingId) => { const v = factOf(u, id); return typeof v === "number" ? v : undefined; };

/** "PCIe 3.0 x4". */
export const pcie = (l: PcieLink) => `${l.gen ? `PCIe ${l.gen}.0 ` : ""}x${l.lanes}`;
/** Bytes a second, from the maker's "5,000 MB/s". */
const rate = (u: UnitFacts | undefined, id: "ssd.ratedRead" | "ssd.ratedWrite") => { const m = /([\d.,]+) (MB|GB)\/s/.exec(figureOf(u, id)?.text ?? ""); return m ? Number(m[1].replace(/,/g, "")) * (m[2] === "GB" ? 1e9 : 1e6) : undefined; };

/** Every drive in the page's order, with what Rig knows and reads of it now. */
export function useDrives() {
  const { pc } = useApp(), { stats } = useSensorWords(), lanes = useLanes(), now = useDrivesNow(), warm = useWarm(), { units } = useUnits("ssd"), care = useDriveCare();
  const drives = pc.drives ?? [], still = lastOnly(pc);
  const list = driveOrder(drives).filter((i) => !drives[i].blank).map((i) => {
    const d = drives[i], n = now.get(i), unit = units.find((u) => u.id === String(d.disk)), rs = unit ? unitReadings(pc, unit) : [], rows = unit ? unitSensorRows(pc, unit) : [];
    const live = (id: string): Live => { const r = rows.find((x) => x.id === id); if (r?.reading?.value == null) return {}; const s = stats(r); return { now: still ? undefined : r.reading.value, high: s.hi ?? undefined, trace: s.t }; };
    const heat = rs.find((r) => r.type === "temperature" && /^(composite )?temperature$/i.test(r.name));
    const link = parseLink(factOf(unit, "ssd.linkNow")), most = parseLink(figureOf(unit, "ssd.linkMax")?.value), lane = unit && laneOf(lanes, unit.id)?.lane;
    const life = unit && driveLife(unit, pc.drivePace?.[unit.id]);
    const wrote = num(unit, "ssd.written") ?? (d.writtenTb != null ? d.writtenTb * 1e12 : undefined), rated = limitOf(unit, "ssd.tbw");
    const slotCan = lane?.slotCan ? parseLink(lane.slotCan.replace(" ", " PCIe ")) : undefined;
    return {
      d, i, unit, now: n, id: driveDetail(d, i), letters: lettersOf(d), name: briefName(d, n), kind: kindOf(d, n), state: stateOf(d, n, false, careTrouble(d, care && readValue(care))), warm: warm(n),
      free: d.volumes.length ? freeOf(d) : undefined, total: totalOf(d), life: d.lifeLeft, wrote, rated,
      lasts: life?.kind === "line" ? yearsWords(yearsLeft(life, life.gbADay)) : undefined, aDay: life?.kind === "line" ? life.gbADay : undefined,
      read: live("ssd.read"), write: live("ssd.write"), temp: { ...live("ssd.temp"), now: heat?.value ?? n?.temp ?? d.temp }, warnAt: limitOf(unit, "ssd.warnAt"),
      link, linkMost: most, linkSay: link ? pcie(link) : typeof factOf(unit, "ssd.linkNow") === "string" ? String(factOf(unit, "ssd.linkNow")) : undefined,
      /** What the link carries, MB/s. */ carries: linkRate(link) && linkRate(link)! * 1000, carriesMost: linkRate(most) && linkRate(most)! * 1000,
      slotCan, slot: lane?.slot,
      ratedRead: rate(unit, "ssd.ratedRead"), ratedWrite: rate(unit, "ssd.ratedWrite"),
      fact: (id: ReadingId) => num(unit, id),
    };
  });
  return { list, drives, care, units, lanes, warm, now };
}
export type Drive = ReturnType<typeof useDrives>["list"][number];
/** "918" and "GB", so the unit can stand small beside it. */
export const split = (s: string) => { const m = /^([\d.,]+)\s*(.*)$/.exec(s); return m ? { n: m[1], u: m[2] } : { n: s, u: "" }; };
export const mbs = (v: number | undefined) => { const n = (v ?? 0) / 1e6; return n >= 1000 ? Math.round(n).toLocaleString("en-US") : n.toFixed(1); };

/** The page around a look: the find bar, the picked drive, and the sheets its buttons open. */
export function StorageShell({ part, facts, all, children }: StorageProps & { all?: boolean; children: (s: ReturnType<typeof useDrives> & { at: Drive; pick: (id: string) => void; tools: ReactNode; open: (id: string) => void }) => ReactNode }) {
  const s = useDrives(), { drives, list, care, units, now, warm } = s, optane = useAppSelector((c) => c.pc.optane, Object.is);
  const [open, setOpen] = useDetail("storage"), close = () => setOpen(null);
  const [picked, setPicked] = useKept<string | null>("storage.drive", null), first = useMemo(() => (drives.length ? driveDetail(drives[firstDrive(drives)], firstDrive(drives)) : null), [drives.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const at = list.find((x) => x.id === picked) ?? list.find((x) => x.id === first) ?? list[0], big = open?.match(/^big(?::([A-Z]))?$/), health = open?.match(/^health(?::(\w+))?$/);
  const toUnit = (id: string) => { const x = list.find((l) => l.unit?.id === id); if (x) setPicked(x.id); return !!x; };
  if (!at) return <>{facts}</>;
  const body = <div className="om os">{children({ ...s, at, pick: setPicked, open: setOpen, tools: <Tools at={at} list={list} all={all} optane={optane ? optaneStateWord(optane) : undefined} onOpen={setOpen} /> })}</div>;
  return (
    <>
      {at.unit ? <PartSheet id="ssd" part={part} sheet="ssd" unit={at.unit} units={units} onUnit={toUnit}>{body}{health && <Health unit={at.unit} name={at.d.model} at={health[1]} onClose={close} />}</PartSheet> : body}
      {facts}
      {drives.map((x, i) => (x.blank ? null : <StaySheet key={driveDetail(x, i)} open={open === driveDetail(x, i)} title={x.model} line={[x.volumes.join(", "), kindOf(x, now.get(i)), x.health.text].filter(Boolean).join(" · ")} onClose={close}><DriveDetail d={x} now={now.get(i)} warm={warm(now.get(i))} care={care} /></StaySheet>))}
      {optane && <StaySheet open={open === "optane"} title={optane.module} line={optaneLine(optane)} onClose={close}><OptaneDetail o={optane} onLeave={close} /></StaySheet>}
      <StaySheet open={open === "clear"} title="Clear leftovers" line="Files Windows and apps no longer need" onClose={close}><FreeSpace onLeave={close} /></StaySheet>
      <StaySheet open={open === "move"} title="Move things to another drive" onClose={close}><MakeRoom /></StaySheet>
      <StaySheet open={!!big} title="Find big files" onClose={close}><BigFiles start={big?.[1]} /></StaySheet>
    </>
  );
}

function Health({ unit, name, at, onClose }: { unit: UnitFacts; name: string; at?: string; onClose: () => void }) {
  const record = useHealthRecord(unit);
  return record && <HealthSheet record={record} name={name} at={at} onClose={onClose} />;
}

/** What to do about the drives, one line of buttons. */
function Tools({ at, list, all, optane, onOpen }: { at: Drive; list: Drive[]; /** The page is about every drive, not a picked one. */ all?: boolean; optane?: string; onOpen: (id: string) => void }) {
  const clear = useClearLine(), move = useMoveLine(), letters = useBigDrives(), here = useHere(), letter = driveLetters(at.d)[0];
  const b = (name: string, id: string, say?: string | null) => <button key={id} type="button" aria-haspopup="dialog" onClick={() => onOpen(id)}><b>{name}</b>{say && <span>{say}</span>}</button>;
  return (
    <div className="os-tools">
      {(all ? list : [at]).filter((x) => x.letters).map((x) => b(`What's on ${x.letters}`, x.id))}
      {b("Clear leftovers", "clear", clear.failed ?? clear.figure)}
      {move && b("Move files", "move", move.figure)}
      {letters.length > 0 && b("Find big files", letter && letters.includes(letter) ? `big:${letter}` : "big")}
      {optane && b("Optane", "optane", optane)}
      {here && letter && <a href="#test"><b>Test speed</b></a>}
    </div>
  );
}
