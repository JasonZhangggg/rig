// Every drive side by side as it is: how much is free, how long it'll live, how warm it is, and the lanes it's on. What's
// wrong with one takes the place of its life, so it's seen without picking it. Pressing one tells all of it under the rack.
import { memo, useMemo, useState } from "react";
import { bytesGb, driveFill, driveShape, factOf, isTight, laneOf, linkRate, parseLink, rackOrder, sensorWords, spaceText, unitReadings, type DriveMap, type DriveNow, type LaneGroup, type OptaneView, type UnitFacts, figureOf } from "@rig/core";
import { LanePipe } from "../../components/LanePipe";
import { useTip, type TipContent } from "../../components/Tip";
import { lastOnly } from "../../heatWords";
import { useAppSelector, useTemp } from "../../state";
import { DriveBody } from "./DriveBody";
import { careTrouble, type DriveCareState } from "./DriveCare";
import { readValue } from "../../reads";
import { SetupDialog, useSetup } from "./DiskSetup";
import { stateOf } from "./driveState";
import type { State } from "./lines";
import { optaneStateWord } from "./Optane";
import { briefName, driveDetail, freeOf, kindOf, lettersOf, totalOf, usedOf, useDrivesNow, useWarm } from "./StorageMap";
import type { SheetWork } from "./StaySheet";

const NONE: readonly DriveMap[] = [];
/** SATA's 6 Gb/s is 600 MB/s of data, after its coding. */
const sataRate = (s: unknown) => { const g = typeof s === "string" ? /([\d.]+) Gb\/s/.exec(s) : null; return g ? Number(g[1]) / 10 : undefined; };

/** What goes to and from a drive now, in bytes a second. Undefined where nothing counts it. */
function useTraffic(unit: UnitFacts | undefined): { read?: number; write?: number } {
  return useAppSelector((c) => {
    // Readings that stopped are the last ones: nothing runs along the lanes.
    const rs = unit && !lastOnly(c.pc) ? unitReadings(c.pc, unit) : [], at = (n: string) => rs.find((r) => r.type === "throughput" && r.name === n)?.value ?? undefined;
    return { read: at("Read Rate"), write: at("Write Rate") };
  });
}

export function Rack({ care, work, picked, units, lanes, onPick, onOptane }: {
  care: DriveCareState | null; work: Record<string, SheetWork>;
  /** The picked drive's detail id. */
  picked: string | null; units: readonly UnitFacts[]; lanes: LaneGroup[] | null; onPick: (id: string) => void;
  /** Opens the Optane module's own sheet, for one Windows hides behind the drive it speeds up. */
  onOptane: () => void;
}) {
  const drives = useAppSelector((c) => c.pc.drives, Object.is) ?? NONE, optane = useAppSelector((c) => c.pc.optane, Object.is);
  const coming = useAppSelector((c) => !!c.pc.unitsReading, Object.is), now = useDrivesNow(), warm = useWarm(), read = care && readValue(care), tip = useTip();
  // A new drive being set up, as it was when its dialog opened.
  const [setup, setSetup] = useState<DriveMap | null>(null);
  const order = useMemo(() => rackOrder(drives), [drives]);
  const hidden = optane && !drives.some((d) => d.optane === "module");
  const shared = order.filter((i) => laneOf(lanes, String(drives[i].disk))?.side === "chipset");
  return (
    <section className={`rack${drives.length + (hidden ? 1 : 0) > 5 ? " is-many" : ""}`} aria-label="Your drives">
      <ul className="rack-row" aria-label="Drives">
        {order.map((i) => {
          const d = drives[i], id = driveDetail(d, i), n = now.get(i), unit = units.find((u) => u.id === String(d.disk));
          if (d.blank) return <li key={id}><NewDrive d={d} kind={kindOf(d, n)} onSetup={() => setSetup(d)} /></li>;
          const state = work[id] === "running" ? { text: "Working on it…" } : work[id] === "done" ? { text: "Done, see how it went" } : stateOf(d, n, warm(n), careTrouble(d, read));
          return <li key={id} className={shared.includes(i) ? "is-shared" : undefined}><Seat id={id} d={d} now={n} unit={unit} state={state} optane={d.optane === "module" ? optane : undefined} on={picked === id} onPick={onPick} tip={tip} /></li>;
        })}
        {hidden && (
          <li><button type="button" className="rack-drive" aria-haspopup="dialog" aria-label={optane.module} onClick={onOptane}>
            <span className="rack-body"><DriveBody shape="short" /></span>
            <b>{optane.sizeGb != null ? <Space gb={optane.sizeGb} /> : ""}</b><strong>Optane</strong><span className="rack-said">{optaneStateWord(optane)}</span>
          </button></li>
        )}
      </ul>
      {shared.length > 0 && <Rail one={shared.length > 1 ? null : lettersOf(drives[shared[0]]) || briefName(drives[shared[0]])} lanes={lanes} units={units.filter((u) => shared.some((i) => String(drives[i].disk) === u.id))} />}
      {coming && shared.length === 0 && <p className="rack-rail" aria-hidden="true">&nbsp;</p>}
      {tip.node}
      {setup && <SetupDialog d={setup} onClose={() => setSetup(null)} />}
    </section>
  );
}

/** "918" and its unit apart, so the figure leads. */
const Space = ({ gb, after }: { gb: number; after?: string }) => { const [n, unit] = spaceText(gb).split(" "); return <>{n} {unit}{after && <small> {after}</small>}</>; };

const Seat = memo(function Seat({ id, d, now, unit, state, optane, on, onPick, tip }: { id: string; d: DriveMap; now?: DriveNow; unit?: UnitFacts; state: State; optane?: OptaneView; on: boolean; onPick: (id: string) => void; tip: ReturnType<typeof useTip> }) {
  const temp = useTemp(), fill = driveFill(d), letters = lettersOf(d), at = now?.temp ?? d.temp, tight = isTight(d);
  const form = unit && figureOf(unit, "ssd.form")?.value, wrong = state.tone ? state.text : tight ? "Nearly full" : state.text !== d.health.text ? state.text : null;
  const life = optane ? null : d.lifeLeft;
  const facts = (ids: string) => (on ? { "data-fact": ids } : {});
  const content = (): TipContent => ({ title: d.model, rows: [
    ...(fill !== undefined ? [{ name: "Used", value: `${spaceText(usedOf(d))} of ${spaceText(totalOf(d))}` }] : [{ name: "Size", value: spaceText(d.sizeGb) }]),
    ...(now?.link ? [{ name: "Link", value: now.link.text }] : []), ...(now?.slot ? [{ name: "Slot", value: `${now.slot}${now.slotGuessed ? ", Rig's guess" : ""}` }] : []),
  ] });
  return (
    <button type="button" className="rack-drive" data-unit={d.disk ?? undefined} aria-pressed={on} aria-label={`${letters ? `${letters} ` : ""}${d.model}`} aria-describedby={`${id}-s`} onClick={() => onPick(id)}
      onPointerEnter={(e) => { if (e.pointerType !== "touch") tip.show(e.currentTarget.firstElementChild!, content()); }} onPointerLeave={tip.hide}>
      <span className="rack-body"><DriveBody shape={driveShape(d, typeof form === "string" ? form : undefined)} fill={fill} tight={tight} /></span>
      <span className="rack-words" id={`${id}-s`}>
        <b className={tight ? "is-look" : undefined}>{fill !== undefined ? <Space gb={freeOf(d)} after="free" /> : <Space gb={d.sizeGb} />}</b>
        <strong>{letters && `${letters} `}{briefName(d, now)}</strong>
        {wrong ? <span className={`rack-said${state.tone || tight ? ` is-${state.tone ?? "look"}` : ""}`}>{wrong}{at != null && <em>, {temp(at)}</em>}</span>
          : <span className="rack-said">{optane ? optaneStateWord(optane) : life != null ? <><em {...facts("ssd.life ssd.health")}>{life}%</em> life</> : d.health.text}{at != null && <>, {temp(at)}</>}</span>}
        {wrong && life != null && <span className="sr-only" {...facts("ssd.life ssd.health")}>{life}% life left</span>}
      </span>
      <Lanes unit={unit} />
    </button>
  );
});

/** The drive's own lanes, running at its traffic now. */
function Lanes({ unit }: { unit?: UnitFacts }) {
  const { read = 0, write = 0 } = useTraffic(unit);
  const link = parseLink(unit && factOf(unit, "ssd.linkNow")), sata = sataRate(unit && factOf(unit, "ssd.linkNow")), room = linkRate(link) ?? sata;
  return <span className="rack-lanes">{(link || sata) && <LanePipe lanes={link?.lanes ?? 1} share={room ? (read + write) / 1e9 / room : undefined} up={write > read} />}</span>;
}

/** The chipset's one link, under the drives that go through it. */
function Rail({ units, lanes, one }: { units: UnitFacts[]; lanes: LaneGroup[] | null; /** The one drive that does, when the others go straight to the processor. */ one: string | null }) {
  const room = /[\d.]+ GB\/s/.exec(lanes?.find((g) => g.side === "chipset")?.note ?? "")?.[0];
  const all = useAppSelector((c) => { const v = units.flatMap((u) => unitReadings(c.pc, u)).filter((r) => r.type === "throughput" && /^(Read|Write) Rate$/.test(r.name) && r.value != null); return v.length ? v.reduce((n, r) => n + r.value!, 0) : null; });
  return <p className="rack-rail"><span>{one ? `${one} runs through the chipset` : "Share the chipset's link"}{room && `, ${room}`}</span>{all != null && <b className="num">{sensorWords({ type: "throughput", value: all } as Parameters<typeof sensorWords>[0])}</b>}</p>;
}

/** A drive Windows sees but that isn't set up: its outline, and the way to set it up. */
function NewDrive({ d, kind, onSetup }: { d: DriveMap; kind: string; onSetup: () => void }) {
  const how = useSetup(d), tip = useTip();
  return (
    <div className="rack-drive is-new" role="group" aria-label={`${d.model}: new drive, not set up yet`} {...tip.on({ title: d.model, rows: [{ name: "Kind", value: kind }], note: "No letter yet, so File Explorer doesn't show it." })}>
      <span className="rack-body"><DriveBody shape={driveShape(d)} empty /></span>
      <span className="rack-words"><b><Space gb={bytesGb(d.blank!.bytes)} /></b><strong>{briefName(d)}</strong><span className="rack-said is-look">Not set up yet</span><span className="sr-only">{kind}</span></span>
      {how === "here" ? <button type="button" className="btn primary sm" aria-haspopup="dialog" aria-label="Set up this drive…" onClick={onSetup}>Set it up…</button> : <span className="rack-how">{how}</span>}
      {tip.node}
    </div>
  );
}
