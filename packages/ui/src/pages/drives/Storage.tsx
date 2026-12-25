// The Storage page: every drive on a line of one table, and under it all of the picked one: what's on it, how long it'll last,
// its life so far and its facts. The ways to make room and its upkeep open in sheets. A drive from an older helper, with
// no facts of its own, shows what Rig worked out about it before.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { driveLetters, type Part, type UnitFacts } from "@rig/core";
import { PartSheet } from "../../components/sheet";
import { useDetail } from "../../components/DetailSheet";
import { useKept } from "../../nav";
import { ReadFailed, readValue } from "../../reads";
import { useAppSelector } from "../../state";
import { useLanes } from "../board/BoardView";
import { useUnits } from "../sheets";
import { BigFiles, useBigDrives } from "./Biggest";
import { careTrouble, useDriveCare } from "./DriveCare";
import { DriveDetail, Figures } from "./DriveDetail";
import { DriveFacts, DriveHead, HowLong, OnIt, SoFar } from "./DriveSheet";
import { DriveTable } from "./DriveTable";
import { firstDrive } from "./driveState";
import { FreeSpace, useClearLine } from "./FreeSpace";
import { HealthSheet, useHealthRecord } from "./HealthRecord";
import { StateWord } from "./lines";
import { SimpleDrives } from "./SimpleDrives";
import { MakeRoom, useMoveLine } from "./MakeRoom";
import { OptaneDetail, optaneLine } from "./Optane";
import { StaySheet, type SheetWork } from "./StaySheet";
import { driveDetail, kindOf, useDrivesNow, useWarm } from "./StorageMap";

/** The page's name for its details: "clear", "move", "big" ("big:D" opens on D:), "optane", "health" ("health:05" on a counter), and "drive:1" for one drive. */
export const STORAGE = "storage";

export function Storage({ part, facts, simple }: { part: Part; /** Every drive to one scale and how it's doing, in place of the picked drive's page. */ simple?: boolean; /** What the board's manual says about drives, under the page. */ facts?: ReactNode }) {
  const drives = useAppSelector((c) => c.pc.drives, Object.is) ?? [];
  const optane = useAppSelector((c) => c.pc.optane, Object.is);
  const [open, setOpen] = useDetail(STORAGE);
  const [work, setWork] = useState<Record<string, SheetWork>>({});
  const note = useCallback((id: string, w: SheetWork) => setWork((was) => ((was[id] ?? null) === w ? was : { ...was, [id]: w })), []);
  const care = useDriveCare();
  const now = useDrivesNow(), warm = useWarm(), lanes = useLanes();
  const move = useMoveLine();
  // Said as it was when the sheet opened: once something moved, the plan on the page can be another.
  const moveTitle = useRef("Move things to another drive");
  if (move && open !== "move" && !work.move) moveTitle.current = move.title;
  const close = () => setOpen(null);
  const big = open?.match(/^big(?::([A-Z]))?$/);

  // Which drive the page shows. A link to one drive picks it; otherwise it stays on the one it opened with, so a finding
  // that comes up later doesn't take the page from under the person.
  const [picked, setPicked] = useKept<string | null>("storage.drive", null);
  const first = useRef<string | null>(null);
  if (!first.current && drives.length) first.current = driveDetail(drives[firstDrive(drives)], firstDrive(drives));
  const module = drives.findIndex((d) => d.optane === "module");
  const asked = open?.startsWith("drive:") ? open : open === "optane" && module >= 0 ? driveDetail(drives[module], module) : null;
  useEffect(() => { if (asked) setPicked(asked); }, [asked, setPicked]);
  const at = drives.findIndex((d, i) => !d.blank && driveDetail(d, i) === (asked ?? picked));
  const index = at >= 0 ? at : drives.findIndex((d, i) => driveDetail(d, i) === first.current);
  const d = index >= 0 ? drives[index] : undefined, id = d ? driveDetail(d, index) : null;

  const { def, units } = useUnits("ssd");
  const unitOf = (i: number) => units.find((u) => u.id === String(drives[i]?.disk));
  const unit = d && unitOf(index);
  const toUnit = useCallback((unitId: string) => { const i = drives.findIndex((x) => !x.blank && String(x.disk) === unitId); if (i >= 0) setPicked(driveDetail(drives[i], i)); return i >= 0; }, [drives, setPicked]);
  const letter = d && driveLetters(d)[0];
  const ways = <Ways move={move} work={work} letter={letter} system={!!d?.system || !drives.some((x) => x.system)} onOpen={setOpen} />;
  const onIt = d && !d.blank && id && <OnIt d={d} ways={ways} care={care} work={work[id]} optane={d.optane === "module" ? optane : undefined} onOpen={() => setOpen(id)} onOptane={() => setOpen("optane")} />;
  const health = open?.match(/^health(?::(\w+))?$/);

  return (
    <>
      {simple ? <SimpleDrives onClear={() => setOpen("clear")}><DriveTable brief care={care} work={work} picked={null} units={units} onPick={setOpen} onOptane={() => setOpen("optane")} /></SimpleDrives> : <>
      <DriveTable care={care} work={work} picked={id} units={units} onPick={setPicked} onOptane={() => setOpen("optane")} />
      {d && id && !d.blank && unit && def ? (
        <PartSheet id="ssd" part={part} sheet="ssd" unit={unit} units={units} onUnit={toUnit}>
          <div key={id} className="drv">
            <DriveHead d={d} now={now.get(index)} warm={warm(now.get(index))} care={careTrouble(d, care && readValue(care))} unit={unit} lanes={lanes} />
            {onIt}
            <HowLong unit={unit} />
            <SoFar unit={unit} onOpen={(c) => setOpen(c ? `health:${c}` : "health")} />
            <DriveFacts unit={unit} lanes={lanes} />
          </div>
          {health && <Health unit={unit} name={d.model} at={health[1]} onClose={close} />}
        </PartSheet>
      ) : d && !d.blank && (
        <div key={id} className="drv">
          <DriveHead d={d} now={now.get(index)} warm={warm(now.get(index))} care={careTrouble(d, care && readValue(care))} lanes={lanes} />
          {onIt}
          <Figures d={d} now={now.get(index)} />
        </div>
      )}
      {care && <ReadFailed read={care} what="how Windows looks after the drives" />}
      {facts}
      </>}

      {drives.map((x, i) => {
        const key = driveDetail(x, i);
        if (x.blank) return null;
        return (
          <StaySheet key={key} open={open === key} title={x.model} line={[x.volumes.join(", "), kindOf(x, now.get(i)), x.health.text].filter(Boolean).join(" · ")} onClose={close} onWork={(w) => note(key, w)}>
            <DriveDetail d={x} now={now.get(i)} warm={warm(now.get(i))} care={care} />
          </StaySheet>
        );
      })}
      {optane && <StaySheet open={open === "optane"} title={optane.module} line={optaneLine(optane)} onClose={close}><OptaneDetail o={optane} onLeave={close} /></StaySheet>}
      <StaySheet open={open === "clear"} title="Clear leftovers" line="Files Windows and apps no longer need" onClose={close} onWork={(w) => note("clear", w)}><FreeSpace onLeave={close} /></StaySheet>
      <StaySheet open={open === "move"} title={moveTitle.current} line="Rig moves your own folders. Games move in their launcher." onClose={close} onWork={(w) => note("move", w)}><MakeRoom /></StaySheet>
      <StaySheet open={!!big} title="Find big files" line="Open a folder to see what's in it" onClose={close} onWork={(w) => note("big", w)}><BigFiles start={big?.[1]} /></StaySheet>
    </>
  );
}

function Health({ unit, name, at, onClose }: { unit: UnitFacts; name: string; at?: string; onClose: () => void }) {
  const record = useHealthRecord(unit);
  return record && <HealthSheet record={record} name={name} at={at} onClose={onClose} />;
}

/** The ways to make room on the picked drive, a button each with what it would free. One at work stays until it's been looked at. */
function Ways({ move, work, letter, system, onOpen }: { move: ReturnType<typeof useMoveLine>; work: Record<string, SheetWork>; /** The picked drive's, which Find big files opens on. */ letter?: string; /** It's Windows' drive, where the leftovers are. */ system: boolean; onOpen: (id: string) => void }) {
  const { size: _, ...clear } = useClearLine(), letters = useBigDrives();
  return (
    <ul className="drv-ways" aria-label="Ways to make room">
      {(system || work.clear) && <Way title="Clear leftovers" {...clear} work={work.clear} onOpen={() => onOpen("clear")} />}
      {move && (work.move || (letter && move.from.includes(letter))) && <Way {...move} work={work.move} onOpen={() => onOpen("move")} />}
      {letters.length > 0 && <Way title="Find big files" figure={null} work={work.big} onOpen={() => onOpen(letter && letters.includes(letter) ? `big:${letter}` : "big")} />}
    </ul>
  );
}

function Way({ title, figure, failed, work, onOpen }: { title: string; figure: string | null; failed?: string; work?: SheetWork; onOpen: () => void }) {
  const said = work === "running" ? "Working on it…" : work === "done" ? "Done, see how it went" : failed ?? figure;
  return <li><button type="button" className="drv-act" aria-haspopup="dialog" onClick={onOpen}><b>{title}</b>{said && <StateWord s={{ text: said, ...(failed && !work ? { tone: "look" } : {}) }} />}</button></li>;
}
