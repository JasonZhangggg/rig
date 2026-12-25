// Every drive on a line: free space, health, what's been written of its rating, temperature, link and traffic now. What's wrong
// with one is said under its name, and the figure it's about is amber. Pressing one shows all of it under the table.
import { useMemo, useState } from "react";
import { bytesGb, driveFill, driveOrder, factOf, factWords, figureOf, isTight, limitOf, linkText, parseLink, spaceText, unitReadings, type DriveMap, type UnitFacts } from "@rig/core";
import { figure, MiniTable, RowPick, type MiniCell, type MiniRow } from "../../components/sheet";
import { lastOnly } from "../../heatWords";
import { readValue } from "../../reads";
import { useAppSelector, useTemp } from "../../state";
import { careTrouble, type DriveCareState } from "./DriveCare";
import { SetupDialog, useSetup } from "./DiskSetup";
import { stateOf } from "./driveState";
import { StateWord, type State } from "./lines";
import { optaneStateWord } from "./Optane";
import { briefName, driveDetail, freeOf, kindOf, lettersOf, totalOf, useDrivesNow, useWarm } from "./StorageMap";
import type { SheetWork } from "./StaySheet";

const NONE: readonly DriveMap[] = [];
const COLS = [{ name: "Drive", width: "25%" }, { name: "Free", width: "19%" }, { name: "Health" }, { name: "Written", width: "15%" }, { name: "Temp", width: "8%" }, { name: "Link", width: "14%" }, { name: "Read, MB/s" }, { name: "Write, MB/s" }];

/** What the Simple page leaves out: the space its bars show, and the traffic. */
const BRIEF = new Set([0, 2, 3, 4, 5]);

export function DriveTable({ care, work, picked, units, onPick, onOptane, brief }: {
  care: DriveCareState | null; work: Record<string, SheetWork>;
  /** The picked drive's detail id. */
  picked: string | null; units: readonly UnitFacts[]; onPick: (id: string) => void;
  /** Opens the Optane module's own sheet, for one Windows hides behind the drive it speeds up. */
  onOptane: () => void;
  /** Under the Simple page's bars: a row opens that drive's sheet, and has only what they don't say. */
  brief?: boolean;
}) {
  const drives = useAppSelector((c) => c.pc.drives, Object.is) ?? NONE, optane = useAppSelector((c) => c.pc.optane, Object.is);
  const now = useDrivesNow(), warm = useWarm(), temp = useTemp(), read = care && readValue(care);
  // Readings that stopped are the last ones: nothing is read or written now.
  const rates = useAppSelector((c): Record<string, number | null> => (lastOnly(c.pc) ? {} : Object.fromEntries(units.flatMap((u) => { const rs = unitReadings(c.pc, u); return ["Read Rate", "Write Rate"].map((n) => [`${u.id} ${n}`, rs.find((r) => r.type === "throughput" && r.name === n)?.value ?? null]); }))));
  // A new drive being set up, as it was when its dialog opened.
  const [setup, setSetup] = useState<DriveMap | null>(null);
  const order = useMemo(() => driveOrder(drives), [drives]);

  const row = (i: number): MiniRow => {
    const d = drives[i], id = driveDetail(d, i), n = now.get(i), unit = units.find((u) => u.id === String(d.disk)), letters = lettersOf(d), name = `${letters && `${letters} `}${briefName(d, n)}`;
    if (d.blank) return { key: id, cells: [{ text: <><b>{briefName(d)}</b><NewDrive d={d} kind={kindOf(d, n)} onSetup={() => setSetup(d)} /></> }, spaceText(bytesGb(d.blank.bytes)), null, null, null, null, null, null] };
    const on = picked === id, tight = isTight(d), hot = warm(n), module = d.optane === "module", at = n?.temp ?? d.temp, sick = d.health.sev === "bad" || d.health.sev === "warn";
    const state: State = work[id] === "running" ? { text: "Working on it…" } : work[id] === "done" ? { text: "Done, see how it went" } : stateOf(d, n, hot, careTrouble(d, read));
    const wrong: State | null = state.tone || work[id] ? state : tight ? { text: "Nearly full", tone: "look" } : module && optane ? { text: optaneStateWord(optane) } : null;
    const fill = driveFill(d), wrote = factOf(unit, "ssd.written"), rated = limitOf(unit, "ssd.tbw"), nowLink = factOf(unit, "ssd.linkNow"), link = parseLink(nowLink), most = parseLink(figureOf(unit, "ssd.linkMax")?.value);
    const tb = typeof wrote === "number" ? factWords(wrote, "bytes") : d.writtenTb != null ? `${d.writtenTb.toFixed(1)} TB` : undefined;
    const facts = (ids: string) => (on ? { fact: ids } : {});
    const rate = (n: string): MiniCell | null => { const v = unit && rates[`${unit.id} ${n}`]; return v == null ? null : { text: figure(v, "throughput"), quiet: v === 0 }; };
    return { key: id, on: on && !brief, cells: [
      { text: <>{<RowPick on={on} {...(brief ? { "aria-haspopup": "dialog" as const } : {})} data-unit={d.disk ?? undefined} aria-label={`${letters ? `${letters} ` : ""}${d.model}`} onClick={() => onPick(id)}>{name}</RowPick>}{wrong && <StateWord s={wrong} />}</> },
      { look: tight, text: fill === undefined ? spaceText(d.sizeGb) : <>{spaceText(freeOf(d))} <small>of {spaceText(totalOf(d))}</small><span className="ps-meter" aria-hidden="true"><i className={tight ? "look" : undefined} style={{ transform: `translateX(${fill * 100 - 100}%)` }} /></span></> },
      { look: sick, text: d.lifeLeft != null ? `${d.lifeLeft}%` : sick ? "Look" : d.health.text, ...facts("ssd.life ssd.health") },
      tb === undefined ? null : { text: <>{tb}{rated !== undefined && <> <small>of {factWords(rated, "bytes")}</small></>}</> },
      at == null ? null : { text: temp(at), look: hot },
      typeof nowLink !== "string" ? null : link ? { look: !!n?.link?.slow, text: <>{linkText(link)}{most && linkText(most) !== linkText(link) && <> <small>of {linkText(most)}</small></>}</> } : nowLink,
      rate("Read Rate"), rate("Write Rate"),
    ] };
  };
  const rows = order.map(row);
  if (optane && !drives.some((d) => d.optane === "module")) rows.push({ key: "optane", cells: [{ text: <><RowPick on={false} aria-label={optane.module} aria-haspopup="dialog" onClick={onOptane}>Optane</RowPick><StateWord s={{ text: optaneStateWord(optane) }} /></> }, optane.sizeGb == null ? null : spaceText(optane.sizeGb), null, null, null, null, null, null] });
  // A figure no drive here gives has no column.
  const has = COLS.map((_, k) => (!brief || BRIEF.has(k)) && (k === 0 || rows.some((r) => r.cells[k] !== null)));
  return (
    <section className="drv-list" aria-label={brief ? "How they're doing" : "Your drives"}>
      <MiniTable label="Drives" stack cols={COLS.filter((_, k) => has[k])} rows={rows.map((r) => ({ ...r, cells: r.cells.filter((_, k) => has[k]) }))} />
      {setup && <SetupDialog d={setup} onClose={() => setSetup(null)} />}
    </section>
  );
}

/** A drive Windows sees but that isn't set up, and the way to set it up. */
function NewDrive({ d, kind, onSetup }: { d: DriveMap; kind: string; onSetup: () => void }) {
  const how = useSetup(d);
  return <span role="group" aria-label={`${d.model}: new drive, not set up yet`}><StateWord s={{ text: `Not set up yet, ${kind}`, tone: "look" }} />{how === "here" ? <button type="button" className="btn primary sm" aria-haspopup="dialog" aria-label="Set up this drive…" onClick={onSetup}>Set it up…</button> : <span className="st-state">{how}</span>}</span>;
}
