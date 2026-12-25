// The drives, all at once: each one's letter and name, its life left, how full it is and how warm. Pressing one shows all
// of it beside the list. What's wrong with a drive takes the place of its life left, so it's seen without picking it.
import { useEffect, useRef, useState } from "react";
import { spaceText, type DriveMap, type DriveNow, type OptaneView } from "@rig/core";
import { getStage } from "../../components/Stage";
import { useAppSelector, useTemp } from "../../state";
import { careTrouble, type DriveCareState } from "./DriveCare";
import { readValue } from "../../reads";
import { StateWord, type State } from "./lines";
import { NewDrive, SetupDialog } from "./DiskSetup";
import { optaneState, optaneStateWord } from "./Optane";
import { driveDetail, freeOf, isFull, kindOf, labelsOf, lettersOf, totalOf, usedOf, useDrivesNow, useWarm } from "./StorageMap";
import type { SheetWork } from "./StaySheet";

const isSick = (d: DriveMap) => d.health.sev === "bad" || d.health.sev === "warn";

/** How a drive is doing, in the one place its line says so: the worst thing first, and how many when there's more than one. */
export function stateOf(d: DriveMap, now: DriveNow | undefined, warm: boolean, care: string | null): State {
  if (isSick(d)) return { text: d.health.text, tone: d.health.sev === "bad" ? "bad" : "look" };
  const look = [...(warm ? ["Running warm"] : []), ...(care ? [care] : []), ...(now?.link?.slow ? ["Slower than it could be"] : [])];
  if (look.length) return { text: look.length > 1 ? `${look.length} things to look at` : look[0], tone: "look" };
  return { text: d.health.text };
}

/** The drive the page opens on: the one that needs a look, else the one Windows starts from. */
export function firstDrive(drives: readonly DriveMap[]): number {
  const at = [drives.findIndex((d) => !d.blank && isSick(d)), drives.findIndex((d) => d.system), drives.findIndex((d) => !d.blank)].find((i) => i >= 0);
  return at ?? 0;
}

export function DriveList({ care, work, picked, onPick, onOptane }: {
  care: DriveCareState | null; work: Record<string, SheetWork>;
  /** The picked drive's detail id. */
  picked: string | null; onPick: (id: string) => void;
  /** Opens the Optane module's own sheet, for one Windows hides behind the drive it speeds up. */
  onOptane: () => void;
}) {
  const drives = useAppSelector((c) => c.pc.drives, Object.is) ?? [];
  const optane = useAppSelector((c) => c.pc.optane, Object.is);
  const now = useDrivesNow(), warm = useWarm();
  const read = care && readValue(care);
  // A new drive being set up, as it was when its dialog opened.
  const [setup, setSetup] = useState<DriveMap | null>(null);
  const light = useLitDrive();
  const hidden = optane && !drives.some((d) => d.optane === "module");
  return (
    <section className="ps-card dvl" aria-label="Your drives">
      <ul className="dvl-drives" aria-label="Drives" {...light}>
        {drives.map((d, i) => {
          const id = driveDetail(d, i), n = now.get(i);
          if (d.blank) return <li key={id} data-drive={i} className="dvl-new"><NewDrive d={d} kind={kindOf(d, n)} onSetup={() => setSetup(d)} /></li>;
          const state = work[id] === "running" ? { text: "Working on it…" } : work[id] === "done" ? { text: "Done. See how it went" } : stateOf(d, n, warm(n), careTrouble(d, read));
          return <li key={id} data-drive={i}><DriveButton id={id} d={d} now={n} state={state} optane={d.optane === "module" ? optane : undefined} on={picked === id} onPick={() => onPick(id)} /></li>;
        })}
        {hidden && (
          <li><button type="button" className="dvl-drive" aria-haspopup="dialog" onClick={onOptane}>
            <span className="dvl-name">{optane.module}</span><StateWord s={{ text: optaneStateWord(optane) }} />
            <span className="dvl-foot"><span>{optaneState(optane)}</span></span>
          </button></li>
        )}
      </ul>
      {setup && <SetupDialog d={setup} onClose={() => setSetup(null)} />}
    </section>
  );
}

function DriveButton({ id, d, now, state, optane, on, onPick }: { id: string; d: DriveMap; now?: DriveNow; state: State; optane?: OptaneView; on: boolean; onPick: () => void }) {
  const temp = useTemp();
  const total = totalOf(d), letters = lettersOf(d), lettered = d.volumes.length > 0 && total > 0, full = isFull(d);
  const at = now?.temp ?? d.temp;
  // The figure people look for is how much of its life is left. What needs a look, or is at work, has a line to itself.
  const said = state.tone || state.text !== d.health.text, name = labelsOf(d);
  // A cache module holds no files, so whether it's in use says more than its wear.
  const life = optane ? null : d.lifeLeft, word = optane && !said ? { text: optaneStateWord(optane) } : state;
  return (
    <button type="button" className="dvl-drive" data-unit={d.disk ?? undefined} aria-pressed={on} aria-labelledby={`${id}-n`} aria-describedby={`${id}-s ${id}-f`} onClick={onPick}>
      <span className="dvl-name" id={`${id}-n`}>{letters && <><b>{letters}</b> </>}{d.model}</span>
      {life != null ? <span className="dvl-life num">{life}% life</span> : !said && <StateWord id={`${id}-s`} s={word} />}
      {lettered && <span className={`dvl-bar${full ? " is-full" : ""}`} aria-hidden="true"><i style={{ transform: `translateX(${Math.min(100, Math.max(1, (usedOf(d) / total) * 100)) - 100}%)` }} /></span>}
      <span className="dvl-foot" id={`${id}-f`}>
        <span>{lettered ? <>{name && `${name}, `}<span className={full ? "is-look" : undefined}>{spaceText(freeOf(d))}</span> free of {spaceText(total)}</> : optane ? optaneState(optane) : `${spaceText(d.sizeGb)}, no drive letter`}</span>
        {at != null && <span className="num">{temp(at)}</span>}
      </span>
      {said ? <span className="dvl-said"><StateWord id={`${id}-s`} s={state} /></span> : life != null && <span id={`${id}-s`} className="sr-only">{life}% life left, {state.text}</span>}
    </button>
  );
}

/**
 * Lights the drive whose line the pointer or the keyboard is on in the 3D picture. Only when the pointer itself moves: a
 * page that scrolls under a still pointer would light one drive after another.
 */
function useLitDrive() {
  const [lit, setLit] = useState<number | null>(null);
  const at = useRef({ x: -1, y: -1 });
  useEffect(() => { getStage().scene.markDrive(lit); }, [lit]);
  useEffect(() => () => getStage().scene.markDrive(null), []);
  const rowOf = (el: EventTarget | null) => { const i = el instanceof Element ? el.closest<HTMLElement>("li[data-drive]")?.dataset.drive : undefined; return i === undefined ? null : Number(i); };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (e.screenX === at.current.x && e.screenY === at.current.y) return;
      at.current = { x: e.screenX, y: e.screenY };
      setLit(rowOf(e.target));
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, []);
  return { onFocus: (e: { target: EventTarget }) => setLit(rowOf(e.target)), onBlur: () => setLit(null) };
}
