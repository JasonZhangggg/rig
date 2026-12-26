// A part's sheet on its page: the bar, a line when something keeps Rig from reading it, then the page's own cards. The
// one source of a part's facts (packages/core/src/sheet): nothing on these pages is drawn from Part.specs once the
// helper's answers are here.
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { sensorRows, unitReadings, type Part, type Reading, type SheetPart, type SheetRow, type UnitFacts } from "@rig/core";
import { useApp, useTempText } from "../../state";
import { askAbout } from "../../askAbout";
import { reducedMotion } from "../../appearance";
import { openDetail, useDetail } from "../DetailSheet";
import { dateText } from "../../dateText";
import { rigVersion } from "../../version";
import { useHere } from "../../pages/logs/Recorder";
import { useOpenIssue } from "../../pages/overview/widgets";
import { SheetCtx, unitSheet, useSheet, type SheetPage } from "./context";
import { SheetCard, Stack, Stacks } from "./SheetCard";
import { Doors, GroupSheet } from "./GroupSheet";
import { NotReported } from "./NotReported";
import { PictureButton, SheetBar } from "./Find";
import { pictureCards } from "./picture";
import { entriesOf, sensorEntries, sheetText, type Entry } from "./facts";

/** What a part's Specs page gets: the part as the rest of Rig has it, the unit the page is about, and all of its units. */
export interface SheetProps { id: string; part: Part; sheet: SheetPart; unit: UnitFacts; units: UnitFacts[]; /** It's about the part itself, not another of its units picked over the name. */ main?: boolean }

/** Fewer values than this are all in view, with nothing to find: a power supply that says only that it says nothing. */
const FEW = 6;

/** Brings a fact into view and marks its row for a moment. False when the page doesn't draw it. */
function showFact(at: ParentNode, id: string, place: (id: string) => void): boolean {
  const drawn = [...at.querySelectorAll<HTMLElement>("[data-fact]")].filter((el) => el.dataset.fact!.split(" ").includes(id));
  // A drawing's own words come first on the page; the row that says it in full is in its place.
  const el = drawn.find((x) => x.closest("[data-place]")) ?? drawn[0], spot = el?.closest<HTMLElement>("[data-place]")?.dataset.place;
  if (!el) return false;
  if (spot) place(spot);
  // After the place has opened: a closed one can't be scrolled to.
  requestAnimationFrame(() => {
    el.scrollIntoView?.({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
    el.classList.remove("is-found"); void el.offsetWidth; el.classList.add("is-found");
    el.querySelector<HTMLElement>(".ps-press")?.focus({ preventScroll: true });
  });
  return true;
}

export function PartSheet({ id, part, unit, units, children, readings, noLive, picture = [], said, onUnit }: SheetProps & {
  children: ReactNode;
  /** The unit's own sensors, where the part has several units. Every one of the part's otherwise. */
  readings?: readonly Reading[];
  noLive?: string;
  /** Deep groups that go on the saved picture with the front ones. */
  picture?: readonly string[];
  /** Facts with no value that the page says "no" for itself, so they aren't in its Not reported list too. */
  said?: readonly string[];
  /** Turns the page to another unit, for a value of it that Find landed on. False when the page can't. */
  onUnit?: (unitId: string) => boolean;
}) {
  const { pc, ask, set } = useApp();
  const inUnit = useTempText();
  const coming = !!pc.unitsReading;
  const at = useMemo(() => unitSheet(unit, coming), [unit, coming]);
  const all = useMemo(() => units.map((u) => (u === unit ? at : unitSheet(u, coming))), [units, unit, at, coming]);
  const [opened, setOpened] = useDetail(`sheet-${id}`), [wanted, setWanted] = useDetail(`fact-${id}`), [, setMissing] = useDetail(`missing-${id}`);
  const live = useMemo(() => readings ?? (pc.readings ?? []).filter((r) => r.part === id), [readings, pc.readings, id]);
  const placed = useRef<((id: string) => void) | null>(null), body = useRef<HTMLDivElement>(null);
  const openIn = useCallback((unitId: string, x: string) => setOpened(`${unitId}|${x}`), [setOpened]);
  const page = useMemo<SheetPage>(() => ({ ...at, readings: live, noLive, placed, openIn, open: (x) => openIn(at.unit.id, x) }), [at, live, noLive, openIn]);

  // With several units on the page, what's found says whose it is.
  const several = all.length > 1;
  const facts = useMemo(() => all.flatMap((s) => entriesOf(s.sheet, several ? s.sheet.name : undefined)), [all, several]);
  const entries = useMemo(() => [...facts, ...(several && unit.part === "ssd"
    ? units.flatMap((u) => sensorEntries(sensorRows("ssd", u.name, unitReadings({ readings: live as Reading[], units: [...units] }, u)), u.name))
    : sensorEntries(sensorRows(unit.part, unit.name, live)))], [facts, live, unit, units, several]);
  const values = entries.filter((e) => !e.none).length;

  /** Where a found value lives: its row on the page, its deep group's sheet, the Sensors tab, or the list of what's missing. */
  const goTo = useCallback((e: Pick<Entry, "id" | "unit" | "none">) => {
    const of = all.find((s) => s.unit.id === e.unit && s.rows.has(e.id)) ?? all.find((s) => s.rows.has(e.id));
    if (!of) { openDetail(`sensor-${id}`, e.id); set({ tab: "sensors" }); return; }
    if (of.unit !== unit && onUnit?.(of.unit.id)) { next.current = e; return; }
    if (e.none) { setMissing("all"); return; }
    const mine = of.unit === unit || unit.part !== "ssd";
    if (mine && body.current && showFact(body.current, e.id, (p) => placed.current?.(p))) return;
    const group = of.sheet.groups.find((g) => g.rows.some((r) => r.id === e.id))!;
    openIn(of.unit.id, group.deep ? group.id : e.id);
  }, [all, id, unit, onUnit, openIn, set, setMissing]);
  // The value to land on once the page has turned to its unit.
  const next = useRef<Pick<Entry, "id" | "unit" | "none"> | null>(null);
  useEffect(() => { const e = next.current; if (e && e.unit === unit.id) { next.current = null; goTo(e); } }, [unit, goTo]);
  // Asked for from Ctrl K, as "unit|fact".
  useEffect(() => { if (!wanted) return; setWanted(null); const cut = wanted.lastIndexOf("|"); goTo({ id: wanted.slice(cut + 1), unit: wanted.slice(0, cut) }); }, [wanted, setWanted, goTo]);

  // Opened from the page it names the unit; asked for from elsewhere (Ctrl K, an answer) it's the group or fact alone.
  const cut = opened?.lastIndexOf("|") ?? -1, key = opened?.slice(cut + 1) ?? "";
  const from = opened ? all.find((s) => (cut < 0 ? s.rows.has(key) || s.sheet.groups.some((g) => g.id === key) : s.unit.id === opened.slice(0, cut))) : undefined;
  const row = from?.rows.get(key), group = from?.sheet.groups.find((g) => g.id === key) ?? (row && { id: row.id, title: row.label, rows: [row] });

  // The page's own title: every drive on Storage, the picked chip on a page that has several, else the part.
  const whole = unit.part === "ssd" && several ? part.type : (unit.part === "ssd" || unit.part === "gpu" ? unit.name || part.name : part.name);
  const by = `${pc.name}, read by Rig ${rigVersion}, ${dateText(Date.now(), { month: "short", day: "numeric", year: "numeric" })}`;
  // Storage lists every drive and is about the picked one.
  const lacks = useMemo(() => (unit.part === "ssd" ? [at] : all), [unit.part, at, all]);
  return (
    <SheetCtx.Provider value={page}>
      {(coming || values >= FEW) && <SheetBar entries={entries} values={values} onPick={goTo} onAsk={(q) => ask(`Tell me about "${q}" on my ${unit.name || part.name}.`, { fresh: true, about: [askAbout.part(id, part)] })} copy={inUnit(sheetText(all.map((s) => ({ name: s.sheet.name, sheet: s.sheet })), by))}>
        <PictureButton file={`${whole} specs`} picture={() => ({
          kind: whole === part.type ? "" : part.type, name: whole, by: `Rig ${rigVersion}`, when: dateText(Date.now(), { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }),
          cards: all.flatMap((s) => pictureCards(s.sheet, inUnit, picture).map((c) => (several && s.unit.kind !== "all" ? { ...c, of: s.sheet.name } : c))),
        })} />
      </SheetBar>}
      <Strip rows={all.flatMap((s) => [...s.rows.values()])} />
      <div ref={body} className="ps-body">{children}</div>
      {!coming && <NotReported id={id} units={lacks} said={said} name={whole} />}
      {group && from && <SheetCtx.Provider value={{ ...page, ...from, open: (x) => openIn(from.unit.id, x) }}><GroupSheet group={group} onClose={() => setOpened(null)} /></SheetCtx.Provider>}
    </SheetCtx.Provider>
  );
}

/** Cards about another unit than the page's own: one memory stick, one drive. */
export function UnitScope({ unit, children }: { unit: UnitFacts; children: ReactNode }) {
  const page = useSheet();
  const s = useMemo(() => unitSheet(unit, page.coming), [unit, page.coming]);
  return <SheetCtx.Provider value={{ ...page, ...s, open: (x) => page.openIn(unit.id, x) }}>{children}</SheetCtx.Provider>;
}

/** What keeps Rig from reading more, once for the whole page, with the one thing to do about it. */
function Strip({ rows }: { rows: SheetRow[] }) {
  const { pc } = useApp();
  const here = useHere(), openIssue = useOpenIssue();
  if (pc.unitsReading) return null;
  const old = rows.filter((r) => r.why === "old").length, locked = rows.filter((r) => r.why === "admin" || r.why === "pawnio").length;
  const issue = pc.issues?.find((i) => i.id === "needs-driver" || i.id === "needs-admin");
  if (old) return <p className="ps-card ps-strip-note">{here ? "Not all read yet. Rig tries again by itself." : `Update Rig on ${pc.name} to see ${old} more here.`}</p>;
  if (locked && issue) {
    return (
      <div className="ps-card ps-strip-note">
        <p>{locked} more {locked === 1 ? "needs" : "need"} {issue.id === "needs-admin" ? "admin rights" : "the sensor driver"}.</p>
        <button type="button" className="btn sm" onClick={() => openIssue(issue)}>Set it up</button>
      </div>
    );
  }
  return null;
}

/** Every front group as a card, shared between three stacks by their length, and the deep ones under them. */
function PlainCards() {
  const { sheet } = useSheet();
  const front = sheet.groups.filter((g) => !g.deep);
  const stacks: (typeof front)[] = [[], [], []], tall = [0, 0, 0];
  for (const g of front) {
    const i = tall.indexOf(Math.min(...tall));
    stacks[i].push(g);
    tall[i] += 2 + g.rows.filter((r) => r.value !== undefined).length;
  }
  return (
    <>
      <Stacks>{stacks.map((gs, i) => <Stack key={i}>{gs.map((g) => <SheetCard key={g.id} title={g.title} of={[g.id]} />)}</Stack>)}</Stacks>
      <Doors title="More" />
    </>
  );
}

/** A part's page before it has a drawing of its own: every fact it has, in cards. */
export function PlainSheet(props: SheetProps) {
  return (
    <PartSheet {...props}>
      {props.units.map((u) => (
        <UnitScope key={u.id} unit={u}>
          {props.units.length > 1 && <h2 className="ps-unit-h">{u.name}</h2>}
          <PlainCards />
        </UnitScope>
      ))}
    </PartSheet>
  );
}
