// The picked drive, whole: the four figures people look for, what's wrong with it if anything is, its facts, its health
// record, and the rest in cards by what they're about.
import { factWords, laneOf, linkRate, linkText, parseLink, type DriveMap, type DriveNow, type LaneGroup, type SheetRow } from "@rig/core";
import { Doors, FactRows, LinkBars, SheetCard, Stack, rowsOf, useFact, useSheet, type LinkBar } from "../../components/sheet";
import { StateWord } from "./lines";
import { Trouble, useChecks } from "./DriveDetail";
import { stateOf } from "./DriveList";
import { HealthCard } from "./HealthRecord";

const FIGURES = ["ssd.health", "ssd.life", "ssd.written", "ssd.tbw", "ssd.hours", "ssd.cycles", "ssd.unsafe"];
/** A hard drive's figures: its health and what was written stay rows, as no figure says them. */
const SPOTS = ["ssd.moved", "ssd.waiting", "ssd.hours", "ssd.cycles"];
const LEFT = ["ssd.model", "ssd.kind", "ssd.size", "ssd.firmware", "ssd.serial", "ssd.letters", "ssd.number", "ssd.form", "ssd.wwn"];
const RIGHT = ["ssd.interface", "ssd.standard", "ssd.controller", "ssd.genuine", "ssd.nandType", "ssd.ratedRead", "ssd.ratedWrite", "ssd.rotation", "ssd.buffer", "ssd.queue", "ssd.address"];
/** The health group without what the record under the figures has. */
const WEAR = ["ssd.health", "ssd.life", "ssd.selfCheck", "ssd.written", "ssd.perDay", "ssd.tbw", "ssd.tbwUsed", "ssd.nand", "ssd.waf", "ssd.hours", "ssd.cycles", "ssd.unsafe", "ssd.because"];
const LINK = ["ssd.linkNow", "ssd.linkMax"];

interface Figure { name: string; value: string; under?: string; look?: boolean }

/** Four figures for the drive. An SSD wears, so its life leads; a hard drive's bad spots say more. */
function useFigures(hdd: boolean): Figure[] {
  const { rows } = useSheet();
  const n = (id: string) => { const v = rows.get(`ssd.${id}`)?.value; return typeof v === "number" ? v : undefined; };
  const life = n("life"), spare = n("spare"), written = n("written"), tbw = n("tbw"), hours = n("hours"), cycles = n("cycles"), unsafe = n("unsafe");
  const errors = n("mediaErrors") ?? n("failedReads"), moved = n("moved"), waiting = n("waiting");
  const count = (x: number) => factWords(x, "count"), times = (x: number, one: string, more: string) => `${count(x)} ${x === 1 ? one : more}`;
  const on: Figure[] = hours === undefined ? [] : [{ name: "Powered on", value: `${count(hours)} h`, ...(hdd ? { under: `${count(Math.round(hours / 24))} days` } : cycles !== undefined ? { under: times(cycles, "start", "starts") } : {}) }];
  if (hdd) return [
    ...(moved === undefined ? [] : [{ name: "Bad spots", value: count(moved), under: moved ? "moved to spare room" : "none so far" }]),
    ...(waiting === undefined ? [] : [{ name: "Waiting for a check", value: count(waiting), under: waiting ? "it couldn't read these" : "none", look: waiting > 0 }]),
    ...on,
    ...(cycles === undefined ? [] : [{ name: "Starts", value: count(cycles) }]),
  ];
  return [
    ...(life === undefined ? [] : [{ name: "Life left", value: `${life}%`, look: life < 20, ...(spare !== undefined ? { under: `${spare}% of spares left` } : life < 80 && life >= 20 ? { under: "normal wear" } : {}) }]),
    ...(written === undefined ? [] : [{ name: "Written", value: factWords(written, "bytes"), ...(tbw !== undefined ? { under: `of ${factWords(tbw, "bytes")} covered` } : {}) }]),
    ...on,
    ...(errors === undefined ? [] : [{ name: "Errors", value: count(errors), look: errors > 0, ...(unsafe !== undefined ? { under: times(unsafe, "sudden power-off", "sudden power-offs") } : {}) }]),
  ];
}

/** What a sheet of one drive holds, for the page's right side. */
export function DriveCards({ d, now, warm, care }: { d: DriveMap; now?: DriveNow; warm: boolean; care: string | null }) {
  const page = useSheet();
  const hdd = useFact("ssd.kind").value === "Hard drive";
  const figures = useFigures(hdd), checks = useChecks(d, now, warm);
  const drawn = [...(hdd ? SPOTS : FIGURES), ...(page.rows.has("ssd.mediaErrors") ? ["ssd.mediaErrors", "ssd.spare"] : ["ssd.failedReads"])];
  const inMain = [...LEFT, ...RIGHT], state = stateOf(d, now, warm, care);
  const has = (ids: string[]): SheetRow[] => rowsOf(page, ids);
  return (
    <>
      <SheetCard title={d.model} of={inMain} drawn={inMain} always chip={<StateWord s={state} />}>
        <Trouble d={d} />
        {checks.length > 0 && <ul className="bu-checks">{checks.map((c) => <li key={c}>{c}</li>)}</ul>}
        {figures.length > 0 && (
          <ul className="ds-figs" aria-label={`Health of ${d.model}`} data-fact={drawn.join(" ")}>
            {figures.map((f) => <li key={f.name} className={f.look ? "is-look" : undefined}><span>{f.name}</span><b>{f.value}</b>{f.under && <small>{f.under}</small>}</li>)}
          </ul>
        )}
        <div className="ps-cols2">
          <FactRows rows={has(LEFT)} label="Drive" words={{ "ssd.number": { name: "In Windows" }, "ssd.wwn": { name: "Worldwide name" } }} />
          <FactRows rows={has(RIGHT)} label="Interface" words={{ "ssd.controller": { name: "Controller by" } }} />
        </div>
      </SheetCard>
      <HealthCard shown={drawn} />
      <div className="dv-pairs">
        <Stack><SheetCard title="Wear" of={WEAR} drawn={drawn} words={{ "ssd.because": { name: "Its health comes from" } }} /></Stack>
        <Stack><Doors title="Everything the drive says" groups={page.sheet.groups.filter((g) => g.deep && g.id !== "smart").map((g) => g.id)} /></Stack>
      </div>
    </>
  );
}

/** How the drive is split up and what it can do, under what else is beside the list. */
export const DriveLayout = () => <><SheetCard title="Layout" of={["layout"]} words={{ "ssd.logical": { name: "Sectors as Windows sees them" }, "ssd.physical": { name: "Sectors inside the drive" } }} /><SheetCard title="Features" of={["features", "ata"]} /></>;

/** The drive's link against its slot's, by how much each moves, and what holds it back where something does. */
export function SlotLink({ map }: { map: LaneGroup[] | null }) {
  const { unit, rows } = useSheet();
  const at = laneOf(map, unit.id), lane = at?.lane;
  const can = parseLink(rows.get("ssd.linkMax")?.value), now = parseLink(rows.get("ssd.linkNow")?.value), slot = lane?.slotCan ? parseLink(`${lane.slotCan.replace(" ", " PCIe ")}`) : undefined;
  const gb = (s: unknown) => { const m = typeof s === "string" ? /([\d.]+) Gb\/s/.exec(s) : null; return m ? Number(m[1]) : undefined; };
  const bar = (name: string, l: typeof can, fact?: string, more: Partial<LinkBar> = {}): LinkBar[] => { const r = linkRate(l); return l && r ? [{ name, text: linkText(l), rate: r, says: `${r.toFixed(1)} GB/s`, ...(fact ? { fact } : {}), ...more }] : []; };
  // SATA's 6 Gb/s is 600 MB/s of data, after its 8b/10b coding.
  const sata = (name: string, id: string, more: Partial<LinkBar> = {}): LinkBar[] => { const g = gb(rows.get(id)?.value); return g ? [{ name, text: `${g} Gb/s`, rate: g, says: `${Math.round(g * 100)} MB/s`, fact: id, ...more }] : []; };
  const bars = can || now ? [...bar("Drive", can, "ssd.linkMax"), ...bar("Slot", slot), ...bar("Now", now, "ssd.linkNow", { now: true, look: !!lane?.slow })] : [...sata("Drive", "ssd.linkMax"), ...sata("Now", "ssd.linkNow", { now: true })];
  const full = now && can && now.lanes === can.lanes && now.gen === can.gen;
  const where = lane && at ? `${lane.slot === "SATA" ? "A SATA port" : lane.slot === "M.2" ? "An M.2 slot" : lane.slot}${at.side === "cpu" ? ", straight to the processor" : at.side === "chipset" ? ", through the chipset" : ""}.` : null;
  return (
    <SheetCard title="Slot link" of={LINK} drawn={LINK}>
      {bars.length > 0 && <LinkBars bars={bars} label="The drive's link" />}
      <p className="ps-note">{[where, lane?.slow ? `It runs at ${lane.slow}.` : full ? "As fast as this drive goes." : now && slot && now.lanes === Math.min(slot.lanes, can?.lanes ?? 32) && now.gen === slot.gen ? "As fast as its slot goes." : null, lane?.guessed ? "Windows doesn't say which slot, so that's Rig's guess." : null].filter(Boolean).join(" ")}</p>
    </SheetCard>
  );
}
