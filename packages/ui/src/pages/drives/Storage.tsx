// The Storage page: each drive as a line beside the PC in 3D, then the ways to make room. Every line opens a sheet with the
// rest: a drive's own figures and upkeep, clearing leftovers, moving things to another drive, finding big files. The page
// itself holds what needs doing and what's worth knowing at a glance, and stays about a window tall.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { NEARLY_FULL, nearlyFull, spaceText, type DriveMap } from "@rig/core";
import { StageSlot, StageTools, getStage, useWheelScrollsPage } from "../../components/Stage";
import { useDetail } from "../../components/DetailSheet";
import { ReadFailed } from "../../reads";
import { useAppSelector } from "../../state";
import { BigFiles, useBigDrives } from "./Biggest";
import { useDriveCare } from "./DriveCare";
import { DriveDetail } from "./DriveDetail";
import { FreeSpace, useClearLine } from "./FreeSpace";
import { Chevron } from "./lines";
import { MakeRoom, useMoveLine } from "./MakeRoom";
import { OptaneDetail, optaneLine } from "./Optane";
import { StaySheet, type SheetWork } from "./StaySheet";
import { DriveList, driveDetail, freeOf, kindOf, lettersOf, useDrivesNow, useWarm } from "./StorageMap";

/** The page's name for its details: "clear", "move", "big" ("big:D" opens on D:), "optane", and "drive:1" for one drive. */
export const STORAGE = "storage";

export function Storage({ facts }: { /** What the board's manual says about drives, under the list. */ facts?: ReactNode }) {
  const drives = useAppSelector((c) => c.pc.drives, Object.is) ?? [];
  const optane = useAppSelector((c) => c.pc.optane, Object.is);
  const [open, setOpen] = useDetail(STORAGE);
  const [work, setWork] = useState<Record<string, SheetWork>>({});
  const note = useCallback((id: string, w: SheetWork) => setWork((was) => ((was[id] ?? null) === w ? was : { ...was, [id]: w })), []);
  const care = useDriveCare();
  const now = useDrivesNow(), warm = useWarm();
  const move = useMoveLine();
  // Said as it was when the sheet opened: once something moved, the plan on the page can be another.
  const moveTitle = useRef("Move things to another drive");
  if (move && open !== "move" && !work.move) moveTitle.current = move.title;
  const close = () => setOpen(null);
  const big = open?.match(/^big(?::([A-Z]))?$/);
  return (
    <>
      <div className="st-split">
        <Stage3D />
        <section className="card st-card" aria-label="Your drives">
          <DriveList care={care} work={work} onOpen={setOpen} />
        </section>
      </div>
      <Room drives={drives} move={move} work={work} onOpen={setOpen} />
      {care && <ReadFailed read={care} what="how Windows looks after the drives" />}
      {facts}

      {drives.map((d, i) => {
        const id = driveDetail(d, i);
        if (d.blank || (d.optane === "module" && optane)) return null;
        return (
          <StaySheet key={id} open={open === id} title={d.model} line={[d.volumes.join(", "), kindOf(d, now.get(i)), d.health.text].filter(Boolean).join(" · ")} onClose={close} onWork={(w) => note(id, w)}>
            <DriveDetail d={d} now={now.get(i)} warm={warm(now.get(i))} care={care} />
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

/** The PC in 3D with its drives showing, as tall as the list beside it. It scrolls with the page, as the list does. */
function Stage3D() {
  const ref = useRef<HTMLElement>(null);
  useWheelScrollsPage(ref);
  // The shared scene was last framed for wherever it stood before: frame it again for this view.
  useEffect(() => {
    const f = requestAnimationFrame(() => getStage().scene.resetView());
    return () => cancelAnimationFrame(f);
  }, []);
  return (
    <section ref={ref} className="stage-card part-stage st-stage" data-stage="part" aria-label="3D view">
      <StageSlot id="part-stage" />
      <StageTools el={ref} onReset={() => getStage().scene.resetView()} />
    </section>
  );
}

/** The ways to make room, a line each, under what makes them worth it when a drive is filling up. */
function Room({ drives, move, work, onOpen }: { drives: DriveMap[]; move: ReturnType<typeof useMoveLine>; work: Record<string, SheetWork>; onOpen: (id: string) => void }) {
  const clear = useClearLine(), letters = useBigDrives();
  const full = drives.filter((d) => nearlyFull(d) && lettersOf(d));
  const tight = full.filter((d) => freeOf(d) / d.sizeGb < NEARLY_FULL * (2 / 3));
  const some = tight.length ? tight : full;
  const names = some.map(lettersOf), last = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  const title = !some.length ? "Make room" : `${last} ${some.length > 1 ? "are" : "is"} ${tight.length ? "nearly full" : "getting full"}${some.length === 1 ? `: ${spaceText(freeOf(some[0]))} left` : ""}`;
  return (
    <section className="st-room" aria-labelledby="st-room-h">
      <h2 id="st-room-h" className="st-room-h">{title}</h2>
      <ul className="card st-card st-ways" aria-label="Ways to make room">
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
      <button type="button" className="st-line is-way" aria-haspopup="dialog" onClick={onOpen}>
        <span className="st-top"><span className="st-name">{title}</span>{said && <span className="st-fig num">{said}</span>}</span>
        <span className={`st-kind${failed ? " is-look" : ""}`}>{meta}</span>
        <Chevron />
      </button>
    </li>
  );
}
