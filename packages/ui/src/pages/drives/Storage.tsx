// The Storage page: every drive in a list, and all of the picked one beside it: its figures, facts, health record and
// link. Under the list are the ways to make room and the drive's upkeep, which open in sheets. A drive from an older
// helper, with no facts of its own, shows what Rig worked out about it before.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { NEARLY_FULL, nearlyFull, optimizedChip, spaceText, driveLetters, type DriveMap, type Part } from "@rig/core";
import { PartSheet } from "../../components/sheet";
import { useDetail } from "../../components/DetailSheet";
import { useKept } from "../../nav";
import { ReadFailed, readValue } from "../../reads";
import { useAppSelector } from "../../state";
import { useLanes } from "../board/BoardView";
import { useUnits } from "../sheets";
import { BigFiles, useBigDrives } from "./Biggest";
import { careTrouble, useDriveCare, type DriveCareState } from "./DriveCare";
import { DriveDetail } from "./DriveDetail";
import { DriveList, firstDrive } from "./DriveList";
import { DriveCards, DriveLayout, SlotLink } from "./DriveSheet";
import { FreeSpace, useClearLine } from "./FreeSpace";
import { Chevron, StateWord, type State } from "./lines";
import { MakeRoom, useMoveLine } from "./MakeRoom";
import { OptaneDetail, optaneLine, optaneStateWord } from "./Optane";
import { StaySheet, type SheetWork } from "./StaySheet";
import { driveDetail, freeOf, kindOf, lettersOf, useDrivesNow, useWarm } from "./StorageMap";

/** The page's name for its details: "clear", "move", "big" ("big:D" opens on D:), "optane", and "drive:1" for one drive. */
export const STORAGE = "storage";

export function Storage({ part, facts }: { part: Part; /** What the board's manual says about drives, under the page. */ facts?: ReactNode }) {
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
  const unit = d?.disk == null ? undefined : units.find((u) => u.id === String(d.disk));
  const list = <DriveList care={care} work={work} picked={id} onPick={setPicked} onOptane={() => setOpen("optane")} />;
  const room = <Room drives={drives} move={move} work={work} onOpen={setOpen} />;
  const upkeep = d && !d.blank && id && <Upkeep d={d} care={care} work={work[id]} optane={d.optane === "module" && optane ? { word: optaneStateWord(optane), onOpen: () => setOpen("optane") } : null} onOpen={() => setOpen(id)} />;

  return (
    <>
      {d && unit && def ? (
        <PartSheet id="ssd" part={part} sheet="ssd" what={def.what} unit={unit} units={units}>
          <div className="dv">
            {list}
            {room}
            <div className="dv-one ps-stack"><DriveCards d={d} now={now.get(index)} warm={warm(now.get(index))} care={careTrouble(d, care && readValue(care))} /></div>
            <div className="dv-rest ps-stack">{upkeep}<SlotLink map={lanes} /><DriveLayout /></div>
          </div>
        </PartSheet>
      ) : (
        <div className="dv">
          {list}
          {room}
          {d && !d.blank && (
            <section className="dv-one ps-card" aria-label={d.model}>
              <div className="ps-h"><h2>{d.model}</h2><span>{kindOf(d, now.get(index))}</span></div>
              <DriveDetail d={d} now={now.get(index)} warm={warm(now.get(index))} care={null} />
            </section>
          )}
          <div className="dv-rest ps-stack">{upkeep}</div>
        </div>
      )}
      {care && <ReadFailed read={care} what="how Windows looks after the drives" />}
      {facts}

      {drives.map((x, i) => {
        const key = driveDetail(x, i);
        if (x.blank) return null;
        return (
          <StaySheet key={key} open={open === key} title={x.model} line={[x.volumes.join(", "), kindOf(x, now.get(i)), x.health.text].filter(Boolean).join(" · ")} onClose={close} onWork={(w) => note(key, w)}>
            <DriveDetail d={x} now={now.get(i)} warm={warm(now.get(i))} care={care} figures={!units.some((u) => u.id === String(x.disk))} />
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

/** What fills the picked drive and how Windows looks after it: a line that says the most of it, and the rest in its sheet. */
function Upkeep({ d, care, work, optane, onOpen }: { d: DriveMap; care: DriveCareState | null; work?: SheetWork; optane: { word: string; onOpen: () => void } | null; onOpen: () => void }) {
  const read = care && readValue(care), trouble = careTrouble(d, read), letters = driveLetters(d);
  const top = d.fills.filter((f) => f.kind !== "free").sort((a, b) => b.gb - a.gb)[0];
  const last = letters.length && read ? optimizedChip(read.last[letters[0]]) : null;
  const tidy: State | null = work === "running" ? { text: "Working on it…" } : work === "done" ? { text: "Done. See how it went" } : trouble ? { text: trouble, tone: "look" } : last ? { text: last.text, ...(last.tone === "look" ? { tone: "look" as const } : {}) } : null;
  const name = lettersOf(d) || "this drive";
  if (!optane && !d.volumes.length) return null;
  return (
    <section className="ps-card" aria-labelledby="dv-up">
      <div className="ps-h"><h2 id="dv-up">{optane ? "Speeding up a drive" : `Looking after ${name}`}</h2></div>
      <div className="ps-doors is-one">
        {optane && <Door title="What you can do with it" says={optane.word} onOpen={optane.onOpen} />}
        {d.volumes.length > 0 && <Door title="What fills it" says={top ? `${top.label === "Used" ? "" : `${top.label}, `}${spaceText(top.gb)}` : null} onOpen={onOpen} />}
        {care && letters.length > 0 && <Door title="Check and tidy" says={tidy && <StateWord s={tidy} />} onOpen={onOpen} />}
      </div>
    </section>
  );
}

const Door = ({ title, says, onOpen }: { title: string; says: ReactNode; onOpen: () => void }) => (
  <button type="button" className="ps-door" aria-haspopup="dialog" onClick={onOpen}><b>{title}</b><span>{says}</span><Chevron /></button>
);

/** The ways to make room, a line each, under what makes them worth it when a drive is filling up. */
function Room({ drives, move, work, onOpen }: { drives: DriveMap[]; move: ReturnType<typeof useMoveLine>; work: Record<string, SheetWork>; onOpen: (id: string) => void }) {
  const clear = useClearLine(), letters = useBigDrives();
  const full = drives.filter((d) => nearlyFull(d) && lettersOf(d));
  const tight = full.filter((d) => freeOf(d) / d.sizeGb < NEARLY_FULL * (2 / 3));
  const some = tight.length ? tight : full;
  const names = some.map(lettersOf), last = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  const title = !some.length ? "Make room" : `${last} ${some.length > 1 ? "are" : "is"} ${tight.length ? "nearly full" : "getting full"}${some.length === 1 ? `: ${spaceText(freeOf(some[0]))} left` : ""}`;
  return (
    <section className={`ps-card dv-room${some.length ? " is-full" : ""}`} aria-labelledby="st-room-h">
      <div className="ps-h"><h2 id="st-room-h">{title}</h2></div>
      <ul className="dv-ways" aria-label="Ways to make room">
        <Way title="Clear leftovers" {...clear} work={work.clear} onOpen={() => onOpen("clear")} />
        {move && <Way {...move} work={work.move} onOpen={() => onOpen("move")} />}
        {letters.length > 0 && <Way title="Find big files" meta="What takes the most room, and files you have twice" figure={null} work={work.big} onOpen={() => onOpen("big")} />}
      </ul>
    </section>
  );
}

function Way({ title, meta, figure, failed, work, onOpen }: { title: string; meta: string; figure: string | null; failed?: boolean; work?: SheetWork; onOpen: () => void }) {
  const said = work === "running" ? "Working on it…" : work === "done" ? "Done. See how it went" : figure;
  return (
    <li>
      <button type="button" className="ps-door dv-way" aria-haspopup="dialog" onClick={onOpen}>
        <b>{title}</b>{said && <span className="num">{said}</span>}<Chevron />
        <small className={failed ? "is-look" : undefined}>{meta}</small>
      </button>
    </li>
  );
}
