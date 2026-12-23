import { useEffect, useMemo, useRef, useState } from "react";
import { drivesNow, spaceText, type DriveMap, type DriveNow } from "@rig/core";
import { getStage } from "../../components/Stage";
import { heatWords, lastOnly } from "../../heatWords";
import { useAppSelector, useTemp } from "../../state";
import { useBoardShape } from "../board/boardStage";
import { careTrouble, type DriveCareState } from "./DriveCare";
import { readValue } from "../../reads";
import { Chevron, StateWord, type State } from "./lines";
import { NewDrive, SetupDialog } from "./DiskSetup";
import { optaneState, optaneStateWord } from "./Optane";
import type { SheetWork } from "./StaySheet";

/** How each kind of drive connects, which says where to look for it in the PC. */
const kindName: Record<DriveMap["media"], string> = { nvme: "M.2 NVMe SSD", ssd: "SATA SSD", hdd: "SATA hard drive", unknown: "Drive" };
/** Past this share used, the used part of a drive's bar needs a look. */
const FULL = 0.9;

export const freeOf = (d: DriveMap) => d.freeGb ?? d.fills.find((f) => f.kind === "free")?.gb ?? 0;
export const totalOf = (d: DriveMap) => d.fills.reduce((n, f) => n + f.gb, 0) || d.sizeGb;
export const usedOf = (d: DriveMap) => d.usedGb ?? totalOf(d) - freeOf(d);
export const isFull = (d: DriveMap) => totalOf(d) > 0 && usedOf(d) / totalOf(d) > FULL;

/** A drive's detail, by Windows' disk number where Rig knows it, so a finding about one opens it too. */
export const driveDetail = (d: DriveMap, i: number) => `drive:${d.disk ?? `at-${i}`}`;

/** "C:", or "D:, E:" for a drive with two. Empty for one Windows gave no letter. */
export const lettersOf = (d: DriveMap) => d.volumes.map((v) => v.match(/^[A-Z]:/i)?.[0].toUpperCase()).filter(Boolean).join(", ");
/** What the person or Windows named them: "Windows", "Data". */
const labelsOf = (d: DriveMap) => d.volumes.map((v) => v.replace(/^[A-Z]:\s*/i, "")).filter(Boolean).join(", ");

/** How it connects, and with `now` where it sits: "M.2 NVMe SSD, slot M2_1". */
export function kindOf(d: DriveMap, now?: DriveNow): string {
  if (d.external) return `USB ${d.media === "hdd" ? "hard drive" : d.media === "unknown" ? "drive" : "SSD"}`;
  if (now?.slot === "Drive bay") return `${kindName[d.media]}, in the drive bay`;
  if (!now?.slot || /slot/i.test(now.slot)) return kindName[d.media];
  return `${kindName[d.media]}, ${now.offBoard ? "" : "slot "}${now.slot}`;
}

/** The Storage page's verdict: free space across the drives, and whether they're healthy. "2.6 TB free of 5.6 TB, both drives healthy". */
export function drivesLine(all: DriveMap[]) {
  // An Optane cache module holds no files, so it's left out of the space. It's still a drive in the list, so its health counts.
  const drives = all.filter((d) => d.optane !== "module");
  // A new drive that isn't set up has no space to count yet; it's named at the end instead.
  const fresh = drives.filter((d) => d.blank).length;
  const set = drives.filter((d) => !d.blank);
  const free = set.reduce((n, d) => n + freeOf(d), 0), total = set.reduce((n, d) => n + totalOf(d), 0);
  const sick = all.filter((d) => d.health.sev === "warn" || d.health.sev === "bad");
  // A drive that gives no health reading (many USB ones) isn't sick, and isn't called healthy either.
  const unread = all.filter((d) => d.health.sev === "info").length, well = all.length - unread;
  const health = !sick.length && unread ? (well ? `${well === 1 ? "1 drive" : `${well} drives`} healthy, ${unread} with no health reading` : "no health reading")
    : sick.length ? `${sick.length === 1 ? sick[0].model : `${sick.length} drives`} ${sick.length === 1 ? "needs" : "need"} a look`
    : all.length === 1 ? "healthy" : all.length === 2 ? "both drives healthy" : `all ${all.length} drives healthy`;
  return `${spaceText(free)} free of ${spaceText(total)}, ${health}${fresh ? `, ${fresh === 1 ? "a new drive" : `${fresh} new drives`} to set up` : ""}`;
}

/** Each drive as it is now: its slot, heat and link. By its place in the list. */
export function useDrivesNow(): Map<number, DriveNow> {
  const drives = useAppSelector((c) => c.pc.drives, Object.is);
  const board = useBoardShape();
  return useMemo(() => new Map(drivesNow(drives ?? [], board).map((d) => [d.index, d])), [drives, board]);
}

/** Whether a drive is warm enough to say so. Not from an old reading. */
export function useWarm(): (now?: DriveNow) => boolean {
  const last = useAppSelector((c) => lastOnly(c.pc), Object.is);
  return (now) => now?.temp != null && !last && heatWords({ temp: now.temp, limit: now.limit }).look;
}

/**
 * The drives, a line each: its letter and name, how it's doing in a word or two, one bar, and its free space. A line opens
 * the drive's sheet, with all Rig knows about it. Pointing at a line lights that drive up in the 3D view beside the list.
 * An Optane module holds no files, so it's one quiet line.
 */
export function DriveList({ care, work, onOpen }: { care: DriveCareState | null; work: Record<string, SheetWork>; onOpen: (id: string) => void }) {
  const drives = useAppSelector((c) => c.pc.drives, Object.is) ?? [];
  const optane = useAppSelector((c) => c.pc.optane, Object.is);
  const now = useDrivesNow();
  const warm = useWarm();
  const read = care && readValue(care);
  // A new drive being set up, as it was when its dialog opened.
  const [setup, setSetup] = useState<DriveMap | null>(null);
  const light = useLitDrive();
  // With acceleration on, Windows hides the module behind the drive it speeds up, so its line follows the drives.
  const hidden = optane && !drives.some((d) => d.optane === "module");
  return (
    <>
      <ul className="st-drives" aria-label="Drives" {...light}>
        {drives.map((d, i) => {
          const id = driveDetail(d, i);
          if (d.blank) return <li key={id} data-drive={i} className="st-drive is-new"><NewDrive d={d} kind={kindOf(d, now.get(i))} onSetup={() => setSetup(d)} /></li>;
          if (d.optane === "module" && optane) return <li key={id} data-drive={i} className="st-drive is-quiet"><OptaneLine onOpen={() => onOpen("optane")} /></li>;
          return (
            <li key={id} data-drive={i} className="st-drive">
              <DriveLine id={id} d={d} now={now.get(i)} state={work[id] === "running" ? { text: "Working on it…" } : work[id] === "done" ? { text: "Done. See how it went" } : stateOf(d, now.get(i), warm(now.get(i)), careTrouble(d, read))} onOpen={() => onOpen(id)} />
            </li>
          );
        })}
        {hidden && <li className="st-drive is-quiet"><OptaneLine onOpen={() => onOpen("optane")} /></li>}
      </ul>
      {setup && <SetupDialog d={setup} onClose={() => setSetup(null)} />}
    </>
  );
}

/**
 * Lights the drive whose line the pointer or the keyboard is on in the 3D view. Only when the pointer itself moves: a page
 * that scrolls under a still pointer would light one drive after another.
 */
function useLitDrive() {
  const [lit, setLit] = useState<number | null>(null);
  const at = useRef({ x: -1, y: -1 });
  useEffect(() => { getStage().scene.markDrive(lit); }, [lit]);
  useEffect(() => () => getStage().scene.markDrive(null), []);
  const rowOf = (el: EventTarget | null) => { const i = el instanceof Element ? el.closest<HTMLElement>(".st-drive[data-drive]")?.dataset.drive : undefined; return i === undefined ? null : Number(i); };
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

/** How a drive is doing, in the one place its line says so: the worst thing first, and how many when there's more than one. */
function stateOf(d: DriveMap, now: DriveNow | undefined, warm: boolean, care: string | null): State {
  const sick = d.health.sev === "bad" || d.health.sev === "warn";
  if (sick) return { text: d.health.text, tone: d.health.sev === "bad" ? "bad" : "look" };
  const look = [...(warm ? ["Running warm"] : []), ...(care ? [care] : []), ...(now?.link?.slow ? ["Slower than it could be"] : [])];
  if (look.length) return { text: look.length > 1 ? `${look.length} things to look at` : look[0], tone: "look" };
  return { text: d.health.text };
}

function DriveLine({ id, d, now, state, onOpen }: { id: string; d: DriveMap; now?: DriveNow; state: State; onOpen: () => void }) {
  const total = totalOf(d), free = freeOf(d), full = isFull(d);
  const sick = d.health.sev === "bad" || d.health.sev === "warn";
  const letters = lettersOf(d), lettered = d.volumes.length > 0;
  const said = [labelsOf(d), kindOf(d)].filter(Boolean).join(" · ");
  return (
    <button type="button" className="st-line" aria-haspopup="dialog" aria-labelledby={`${id}-n`} aria-describedby={`${id}-s ${sick ? `${id}-w ` : ""}${id}-f`} onClick={onOpen}>
      <span className="st-top">
        <span className="st-name" id={`${id}-n`}>{letters && <b>{letters}</b>} {d.model}</span>
        <StateWord id={`${id}-s`} s={state} />
      </span>
      <span className="st-kind">{said}</span>
      {lettered && total > 0 && <span className={`st-bar${full ? " is-full" : ""}`} aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(1, (usedOf(d) / total) * 100))}%` }} /></span>}
      {sick && <span className="st-why" id={`${id}-w`}>{d.badSpots || d.errors || d.health.sev === "bad" ? "Copy anything you need off it now." : "Keep a backup of what's on it, and plan to replace it."}</span>}
      <span className="st-foot" id={`${id}-f`}>
        <span>{lettered ? <><b className={full ? "is-look" : undefined}>{spaceText(free)}</b> free of {spaceText(total)}</> : `${spaceText(d.sizeGb)}, no drive letter`}</span>
        <Quiet d={d} now={now} />
      </span>
      <Chevron />
    </button>
  );
}

/** What sits quietly at the end of a drive's line: an SSD's wear once it's well used, said as the normal thing it is, and its heat. */
function Quiet({ d, now }: { d: DriveMap; now?: DriveNow }) {
  const temp = useTemp();
  const parts = [d.lifeLeft != null && d.lifeLeft < 80 ? `${d.lifeLeft}% life left` : null, now?.temp != null ? temp(now.temp) : null].filter(Boolean);
  return parts.length ? <span className="st-quiet">{parts.join(" · ")}</span> : null;
}

function OptaneLine({ onOpen }: { onOpen: () => void }) {
  const o = useAppSelector((c) => c.pc.optane, Object.is)!;
  return (
    <button type="button" className="st-line" aria-haspopup="dialog" onClick={onOpen}>
      <span className="st-top"><span className="st-name">{o.module}</span><StateWord s={{ text: optaneStateWord(o) }} /></span>
      <span className="st-kind">{optaneState(o)}</span>
      <Chevron />
    </button>
  );
}
