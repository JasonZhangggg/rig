// The motherboard's big piece: the board from above, looked at in five ways. What's in it, the lanes and their traffic,
// where it's warm, its volts, and where a new part goes. Every view stands in the same room, so changing it moves nothing.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { whatFits, type AddPlace, type BoardItem, type SensorRow, type SlotUse } from "@rig/core";
import { dateText } from "../../dateText";
import { heatWords, lastOnly } from "../../heatWords";
import { useDetail } from "../../components/DetailSheet";
import { Figures, SensorDetail, usePlace, useSensorWords, useSheet, type TableRow } from "../../components/sheet";
import { LookMark } from "../../components/sheet/parts";
import { useTip, type TipContent } from "../../components/Tip";
import { useManualFacts } from "../../manuals/manualFacts";
import { openManual } from "../../manuals/viewerState";
import { useActions, useApp, useTemp } from "../../state";
import { boardStage } from "./boardStage";
import { BoardPlan, type Look, type PlanLead } from "./BoardPlan";
import { useBoardHeat } from "./BoardView";
import { LanePipes } from "./LanePipes";
import { LaneSheet } from "./LaneSheet";
import { batteryAt, centre, FORM, frameOf, GUTTER, nearest, soundCaps, spread, type Named } from "./planLayout";
import type { BoardNow } from "./useBoardNow";

type ViewId = "in" | "lanes" | "heat" | "volts" | "add";
const VIEWS: [ViewId, string][] = [["in", "What's in it"], ["lanes", "Lanes"], ["heat", "Heat"], ["volts", "Volts"], ["add", "Add a part"]];

/** What's said beside a place on the board. */
interface Callout extends Named {
  /** The board's item it's about, lit with it. */
  item?: string;
  title: string; line?: string; look?: boolean; big?: boolean;
  tip?: TipContent; press: () => void;
}
interface View { callouts: Callout[]; looks: ReadonlyMap<string, Look> }

const kinds = (now: BoardNow, ...k: BoardItem["kind"][]) => now.board.items.filter((i) => k.includes(i.kind));
/** The board's sensors for one of these, by the ids of the parts' table. */
const rowsOf = (rows: readonly TableRow[], id: string) => rows.filter((r) => (r.id === id || r.id.startsWith(`${id}:`)) && r.reading?.value != null);

/** What's plugged in, each name at its place. On a board Rig has no layout of, only what Windows itself reports. */
function useIn(now: BoardNow): View {
  const { set } = useActions();
  const { board, known, slots, map, lanes, facts, seats, usb, checks, usage, short } = now;
  const show = useCallback((id: string) => { boardStage.focusOnOpen(id); set({ tab: "slots" }); }, [set]);
  return useMemo(() => {
    const out: Callout[] = [], looks = new Map<string, Look>(), cpu = kinds(now, "socket")[0], chip = kinds(now, "chipset")[0], io = kinds(now, "io")[0];
    const rows = lanes?.rows ?? [], wrong = (id: string) => checks.find((c) => c.items.includes(id) && slots.get(id)?.state === "used");
    /** The row in the lanes of what's in a slot: by the name printed beside it, or on a typical board by what's in it. */
    const rowOf = (s: SlotUse) => {
      if (s.state !== "used") return undefined;
      const what = s.what?.split(", ")[0] ?? "";
      return (known ? rows.find((r) => r.kind !== "free" && r.slots.includes(s.name)) : undefined) ?? rows.find((r) => (r.kind === "drive" ? !!what && (r.name.startsWith(what) || what.startsWith(r.name)) : r.kind === "card" && s.id === "pcie1"));
    };
    const speedOf = (s: SlotUse) => map?.flatMap((g) => g.lanes).find((l) => l.slot === s.name)?.text;

    if (io && usb) {
      if (usb.used) looks.set(io.id, "used");
      const [slow] = usb.slow, n = usb.slow.length;
      out.push({ id: "usb", item: io.id, at: centre(io), title: `${usb.used} of ${usb.used + usb.free} USB in use`, line: slow ? `${n} ${n === 1 ? "runs" : "run"} slow` : usb.free ? `${usb.kinds.map((k) => `${k.count} ${k.name}`).join(", ")} free` : undefined, look: !!slow, ...(slow ? { tip: { title: slow.name, rows: [{ name: "Runs at", value: slow.runs }, { name: "Could run at", value: slow.can }] } } : {}), press: () => show(io.id) });
    }
    if (cpu) { looks.set(cpu.id, "used"); out.push({ id: "cpu", item: cpu.id, at: centre(cpu), title: now.cpu ?? "Processor", line: facts.socket && `${facts.socket} socket`, press: () => show(cpu.id) }); }
    for (const i of kinds(now, "m2", "pcie")) {
      const s = slots.get(i.id);
      if (!s || s.state === "unknown" || (s.state === "free" && !known)) continue;
      looks.set(i.id, s.state);
      const r = rowOf(s), check = wrong(i.id), used = s.state === "used";
      const where = r ? [r.slots[0], r.kind === "drive" ? r.small : r.rows.find((x) => x.name === "Slot at most")?.value] : used ? [known ? s.name : i.kind === "m2" ? "M.2" : i.label] : [s.name, speedOf(s)];
      out.push({ id: i.id, item: i.id, at: centre(i), title: used ? (r ? short(r) : s.what?.split(", ")[0]) ?? "In use" : "Free", line: r?.look ?? check?.title ?? where.filter(Boolean).join(", "), look: !!(r?.look ?? check),
        tip: r && { title: r.name, rows: r.rows.filter((x) => x.name !== "Address") }, press: () => show(i.id) });
    }
    if (soundCaps(board).length && facts.audio) { looks.set("sound", "used"); out.push({ id: "sound", item: "sound", at: soundCaps(board)[1], title: facts.audio, line: "Sound chip", press: () => set({ tab: "slots" }) }); }

    const dimms = kinds(now, "dimm"), sticks = dimms.filter((d) => slots.get(d.id)?.state === "used"), agree = known || (typeof seats === "object" && seats.total === dimms.length);
    for (const d of dimms) { const s = slots.get(d.id)?.state; if (s === "used" || (s === "free" && agree)) looks.set(d.id, s); }
    if (typeof seats === "object" && sticks.length) {
      const check = checks.find((c) => c.group === "memory"), last = sticks[sticks.length - 1];
      out.push({ id: "memory", item: last.id, at: [centre(last)[0], centre(last)[1] * 0.8], side: "right", title: `${seats.used} of ${seats.total} sticks`, line: check?.title ?? (facts.memMax && `Takes ${facts.memMax} GB`), look: !!check, tip: check && { title: check.title, note: check.says }, press: () => show(last.id) });
    }
    const drives = rows.filter((r) => r.slots[0] === "SATA" && r.kind === "drive"), sata = kinds(now, "sata")[0], ports = usage.find((g) => g.key === "sata"), left = known && ports?.total ? ports.total - (ports.used ?? 0) : undefined;
    if (drives.length || left !== undefined) out.push({ id: "sata", item: sata?.id, at: sata && centre(sata), side: "right", title: drives.length === 1 ? short(drives[0]) : drives.length ? `${drives.length} SATA drives` : "SATA", line: [drives.length && "SATA", drives.map((d) => d.small).filter(Boolean).join(" "), left !== undefined && `${left} ${left === 1 ? "port" : "ports"} free`].filter(Boolean).join(", "), press: () => (sata ? show(sata.id) : set({ tab: "slots" })) });
    if (chip && facts.chipset) { looks.set(chip.id, "used"); out.push({ id: "chipset", item: chip.id, at: centre(chip), side: "right", title: facts.chipset.replace(/ \(rev.*$/, ""), line: "Chipset", press: () => show(chip.id) }); }
    if (facts.biosVersion) out.push({ id: "bios", side: "right", title: `BIOS ${facts.biosVersion}`, line: [facts.biosDate && dateText(Date.parse(facts.biosDate), { month: "short", year: "numeric" }), facts.secureBoot && `Secure Boot ${facts.secureBoot.toLowerCase()}`].filter(Boolean).join(", "), press: () => set({ tab: "bios" }) });
    return { callouts: out, looks };
  }, [now, board, known, slots, map, lanes, facts, seats, usb, checks, usage, short, show, set]);
}

/** The most of a kind on the drawing: some boards name twenty voltages, and the Sensors tab has them all. */
const MANY = 8;
type Spot = [id: string, items: string[], name?: string];

/** Where each kind of sensor sits on this board. One with no items stands at the foot with no line. */
function useSpots(now: BoardNow): { heat: Spot[]; volts: Spot[] } {
  return useMemo(() => {
    const id = (...k: BoardItem["kind"][]) => kinds(now, ...k).map((i) => i.id), socket = id("socket"), dimm = kinds(now, "dimm").filter((d) => now.slots.get(d.id)?.state === "used").map((i) => i.id).slice(-1), plug = kinds(now, "power").filter((i) => /24-pin/.test(i.label)).map((i) => i.id);
    const vrm = kinds(now, "heatsink").filter((i) => /vrm|power/i.test(`${i.id} ${i.label}`)).sort((a, b) => b.h - a.h).map((i) => i.id), coin = batteryAt(now.board);
    return {
      heat: [["motherboard.temp.cpu", socket, "Processor socket"], ["motherboard.temp.vrm", vrm, "Power stages"], ["motherboard.temp.chipset", id("chipset"), "Chipset"], ["motherboard.temp.board", [], "The board"], ["motherboard.temp.slots", []], ["motherboard.temp.others", []]],
      volts: [["motherboard.volt.vcore", socket, "Vcore"], ["motherboard.volt.dram", dimm, "Memory"], ["motherboard.volt.12", plug, "+12 V"], ["motherboard.volt.5", plug, "+5 V"], ["motherboard.volt.33", plug, "+3.3 V"], ["motherboard.volt.battery", coin ? ["id" in coin ? String(coin.id) : "battery"] : [], "CMOS battery"], ["motherboard.volt.sa", socket], ["motherboard.volt.others", []]],
    };
  }, [now]);
}

/** ATX holds the power supply's rails to 5%, and a coin cell under 2.8 V is due (readings/motherboard.json). A reading further off than a PC would run with is a misread, not a warning. */
const RAILS: Record<string, [number, number]> = { "motherboard.volt.12": [11.4, 12.6], "motherboard.volt.5": [4.75, 5.25], "motherboard.volt.33": [3.14, 3.47] };
export function railWords(id: string, v: number): string | null {
  if (id === "motherboard.volt.battery") return v < 2.8 && v > 1.5 ? "Low, needs a new CR2032" : null;
  const r = RAILS[id];
  if (!r || (v >= r[0] && v <= r[1]) || v < r[0] * 0.9 || v > r[1] * 1.1) return null;
  return v < r[0] ? `Under ${r[0]} V` : `Over ${r[1]} V`;
}

function useReadings(now: BoardNow, sensors: readonly TableRow[], onOpen: (r: SensorRow) => void): { heat: View; volts: View; more: number } {
  const temp = useTemp(), spots = useSpots(now), warm = useBoardHeat(now.board), { say, unit, stats } = useSensorWords();
  const left: number[] = [];
  const build = (list: Spot[], text: (r: SensorRow) => string, words: (id: string, r: SensorRow) => string | null, look: (r: SensorRow) => Look): View => {
    const all = list.flatMap(([id, items, name]) => rowsOf(sensors, id).map((r, _, of) => ({ id, items, r, name: name && of.length === 1 ? name : r.label })));
    const callouts: Callout[] = [], looks = new Map<string, Look>();
    // Only the first of a kind is at its place, and at most so many in all.
    for (const { id, items, r, name } of all.slice(0, MANY)) {
      const { lo, hi } = stats(r), u = ` ${unit(r)}`, item = now.board.items.find((i) => i.id === items[0]), at = item ? centre(item) : items[0] === "battery" ? centre(batteryAt(now.board)!) : undefined, wrong = words(id, r);
      for (const i of items) looks.set(i, look(r));
      callouts.push({ id: r.id, item: items[0], ...(at ? { at } : {}), ...(item?.kind === "power" || item?.kind === "dimm" ? { side: "right" as const } : {}), title: text(r), line: wrong ?? name, look: !!wrong, big: true, press: () => onOpen(r),
        tip: { title: r.reading!.name, rows: [{ name: "Lowest", value: say(r, lo) + u }, { name: "Highest", value: say(r, hi) + u }], ...(r.what ? { note: r.what } : {}) } });
    }
    left.push(all.length - callouts.length);
    return { callouts, looks };
  };
  const hot = (r: SensorRow) => warm.find((h) => ({ socket: "motherboard.temp.cpu", power: "motherboard.temp.vrm", chipset: "motherboard.temp.chipset" })[h.key] === r.id.split(":")[0]);
  const heat = build(spots.heat, (r) => temp(r.reading!.value!), (_, r) => { const h = hot(r), w = h && heatWords(h); return w?.look ? w.text : null; }, (r) => Math.max(0, Math.min(1, (r.reading!.value! - 35) / 55)));
  const volts = build(spots.volts, (r) => `${r.reading!.value!.toFixed(2)} V`, (id, r) => railWords(id, r.reading!.value!), () => "used");
  return { heat, volts, more: left[0] + left[1] };
}

export function BoardViews({ now, sensors }: { now: BoardNow; sensors: readonly TableRow[] }) {
  const { set } = useActions();
  const { pc } = useApp();
  const { coming } = useSheet();
  const [sensor, setSensor] = useState<string | null>(null), [lane, setLane] = useDetail("lane");
  const inside = useIn(now), read = useReadings(now, sensors, useCallback((r: SensorRow) => setSensor(r.id), []));
  const manual = useManualFacts(), { board, known, usage, map, laptop } = now;
  const adds = useMemo(() => whatFits({ board, usage, lanes: map, units: pc.units, manual, laptop }), [board, usage, map, pc.units, manual, laptop]);
  const [part, setPart] = useState<string | null>(null), picked = adds.find((a) => a.kind === part);
  const has: Record<ViewId, boolean> = { in: !laptop, lanes: !!map || coming, heat: read.heat.callouts.length > 1, volts: read.volts.callouts.length > 1 && !laptop, add: adds.some((a) => !laptop || /free/.test(a.short)) };
  // With only the board's size known its lanes come first: they need no positions.
  const row = VIEWS.filter(([id]) => has[id]), ids = row.map(([id]) => id), place = usePlace("motherboard", known || laptop ? ids : [...ids].sort((a, b) => Number(b === "lanes") - Number(a === "lanes")));
  const at = place.at as ViewId;
  const plans: Partial<Record<ViewId, View>> = { in: inside, heat: read.heat, volts: read.volts, add: useAdd(now, inside, picked, set) };
  const pick = (id: ViewId) => { if (id !== "add") setPart(null); place.pick(id); };
  const say: Partial<Record<ViewId, ReactNode>> = {
    in: known ? "Light is in use, dashed is free" : null, lanes: "Marks move with the traffic",
    ...(read.more ? Object.fromEntries((["heat", "volts"] as const).map((v) => [v, <button key={v} type="button" className="f-link" onClick={() => set({ tab: "sensors" })}>{read.more} more in Sensors</button>])) : { volts: "Within 5% is normal" }),
  };
  if (!row.length) return null;
  const open = sensors.find((r) => r.id === sensor), view = plans[at];
  return (
    <section className={`bp is-${at}${lastOnly(pc) ? " is-still" : ""}`} aria-label="The board">
      <div className="bp-top">
        <div className="lv-places" role="group" aria-label="Look at">{row.map(([id, name]) => <button key={id} type="button" aria-pressed={at === id} onClick={() => pick(id)}>{name}</button>)}</div>
        {say[at] && <p className="bp-say">{say[at]}</p>}
      </div>
      <div className="bp-in">
        {!laptop && <Plan now={now} view={at === "lanes" ? inside : view ?? inside} views={plans} at={at} closed={at === "lanes"} />}
        {has.lanes && <div className="bp-layer" data-view="lanes" {...(at === "lanes" ? {} : { inert: "", "aria-hidden": true })}><LanePipes now={now} open={at === "lanes"} onOpen={setLane} /></div>}
        {laptop && at === "heat" && <div className="bp-layer"><Figures label="Heat" figures={read.heat.callouts.map((c) => ({ name: c.line!, value: c.title, look: c.look }))} /></div>}
        {has.add && <Adds adds={adds} picked={picked} open={at === "add"} onPick={setPart} />}
      </div>
      {open?.reading && <SensorDetail row={open} onClose={() => setSensor(null)} />}
      {lane && <LaneSheet id={lane} now={now} onClose={() => setLane(null)} />}
    </section>
  );
}

/** Where a part would go: every free place dashed, the picked kind's lit. */
function useAdd(now: BoardNow, inside: View, picked: AddPlace | undefined, set: ReturnType<typeof useActions>["set"]): View {
  return useMemo(() => {
    const looks = new Map<string, Look>([...inside.looks].filter(([id]) => id !== "sound" && now.slots.has(id)));
    for (const id of picked?.items ?? []) looks.set(id, "pick");
    return { looks, callouts: [] };
  }, [now, inside, picked, set]);
}

/** The board and the names either side of it, for the view that's open. The other views' names keep their room on a phone, where they stand under it. */
function Plan({ now, view, views, at, closed }: { now: BoardNow; view: View; views: Partial<Record<ViewId, View>>; at: ViewId; closed: boolean }) {
  const { board, known, usage } = now, f = frameOf(board);
  const [over, setOver] = useState<string | null>(null), tip = useTip(), box = useRef<HTMLDivElement>(null);
  const placed = useMemo(() => new Map(spread(view.callouts, board).map((p) => [p.id, p])), [view.callouts.map((c) => `${c.id}${c.at}`).join(), board]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = view.callouts.map((c) => c.id).join();
  const leads = useMemo(() => view.callouts.flatMap((c): PlanLead[] => { const p = placed.get(c.id), i = board.items.find((x) => x.id === c.item); return p && c.at ? [{ ...p, item: c.item ?? c.id, at: i ? nearest(i, p, f) : c.at }] : []; }), [placed, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const looks = useSame(view.looks);
  useEffect(() => { setOver(null); tip.hide(); }, [at, tip.hide]);
  const hit = (e: { target: EventTarget }) => (e.target instanceof Element ? e.target.closest<HTMLElement>("[data-item]") : null);
  const of = (item: string | null | undefined) => (item ? view.callouts.find((c) => (c.item ?? c.id) === item) : undefined);
  const point = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    const el = hit(e), item = el?.dataset.item ?? null, c = of(item);
    if (item === over) return;
    setOver(item);
    if (el && c?.tip) tip.show(el, c.tip); else tip.hide();
  };
  return (
    <div ref={box} className="bp-layer bp-board" style={{ "--w": f.w, "--vh": f.h, "--gut": GUTTER } as CSSProperties} {...(closed ? { inert: "", "aria-hidden": true } : {})}
      onPointerOver={point} onPointerLeave={() => { setOver(null); tip.hide(); }} onClick={(e) => { if (!(e.target instanceof Element) || e.target.closest("button")) return; of(hit(e)?.dataset.item)?.press(); }}>
      <BoardPlan board={board} looks={looks} leads={leads} over={over} sata={usage.find((g) => g.key === "sata")?.used ?? 0} quiet={at !== "in"} />
      {!known && <p className="bp-from">Typical {FORM[board.form]} board</p>}
      <div className="bp-names">
        {(Object.entries(views) as [ViewId, View][]).filter(([, v]) => v.callouts.length).map(([id, v]) => (
          <div key={id} className="bp-cs" {...(id === at ? {} : { hidden: undefined, "data-off": "", inert: "", "aria-hidden": true })}>
            {v.callouts.map((c) => {
              const p = id === at ? placed.get(c.id) : undefined;
              return (
                <button key={c.id} type="button" className={`bp-c${p ? ` is-${p.side}` : ""}${c.big ? " is-big" : ""}${c.look ? " is-look" : ""}${over && over === (c.item ?? c.id) ? " is-on" : ""}`} data-item={c.item ?? c.id} style={p ? { top: `${p.y.toFixed(2)}%` } : undefined} onClick={c.press}
                  onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) { setOver(c.item ?? c.id); if (c.tip) tip.show(e.currentTarget, c.tip); } }} onBlur={() => { setOver(null); tip.hide(); }}>
                  <b>{c.title}</b>{c.line && <span>{c.look && <LookMark />}{c.line}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {tip.node}
    </div>
  );
}

/** The same looks as last time while nothing in them changed, to a twentieth of the heat's scale, so a reading that flickers draws nothing. */
function useSame(looks: ReadonlyMap<string, Look>): ReadonlyMap<string, Look> {
  const key = [...looks].map(([id, l]) => `${id}:${typeof l === "number" ? Math.round(l * 20) / 20 : l}`).join();
  return useMemo(() => looks, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The kinds of part and how much room there is for each. Picking one says where it goes and what it runs at there. */
function Adds({ adds, picked, open, onPick }: { adds: readonly AddPlace[]; picked: AddPlace | undefined; open: boolean; onPick: (kind: string | null) => void }) {
  const { set } = useActions();
  const manual = useManualFacts();
  return (
    <div className="bp-layer bp-add" data-view="add" {...(open ? {} : { inert: "", "aria-hidden": true })}>
      <div className="bp-adds" role="group" aria-label="Part to add">
        {adds.map((a) => <button key={a.kind} type="button" aria-pressed={a === picked} onClick={() => onPick(a === picked ? null : a.kind)}><b>{a.label}</b><span className={/free/.test(a.short) ? "is-free" : undefined}>{a.short}</span></button>)}
      </div>
      <div className="bp-ans" aria-live="polite">
        {picked && <><h3>{picked.title}</h3>{picked.lines.map((l) => <p key={l}>{l}</p>)}
          {picked.page && manual ? <button type="button" className="f-link" onClick={() => openManual(manual.manualId, picked.page!)}>Manual, page {picked.page}</button> : picked.ask && <button type="button" className="f-link" onClick={() => set({ tab: "manual" })}>Look in the manual</button>}</>}
      </div>
    </div>
  );
}
