// A part's sheet on its page: the bar, a line when something keeps Rig from reading it, then the page's own cards. The
// one source of a part's facts (packages/core/src/sheet): nothing on these pages is drawn from Part.specs once the
// helper's answers are here.
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { sensorRows, unitReadings, type Part, type Reading, type SheetPart, type SheetRow, type UnitFacts } from "@rig/core";
import { useApp, useTempText } from "../../state";
import { askAbout } from "../../askAbout";
import { useKept } from "../../nav";
import { useDetail } from "../DetailSheet";
import { dateText } from "../../dateText";
import { rigVersion } from "../../version";
import { useHere } from "../../pages/logs/Recorder";
import { useOpenIssue } from "../../pages/overview/widgets";
import { SheetCtx, unitSheet, useSheet, type SheetPage } from "./context";
import { SheetCard, Stack, Stacks } from "./SheetCard";
import { Doors, GroupSheet } from "./GroupSheet";
import { FindResults, PictureButton, SheetBar } from "./Find";
import { pictureCards } from "./picture";
import { entriesOf, sensorEntries, sheetText } from "./facts";

/** What a part's Specs page gets: the part as the rest of Rig has it, the unit the page is about, and all of its units. */
export interface SheetProps { id: string; part: Part; sheet: SheetPart; what: string; unit: UnitFacts; units: UnitFacts[] }

/** Fewer values than this are all in view, with nothing to find: a power supply that says only that it says nothing. */
const FEW = 6;

export function PartSheet({ id, part, what, unit, units, children, readings, noLive, picture = [] }: SheetProps & {
  children: ReactNode;
  /** The unit's own sensors, where the part has several units. Every one of the part's otherwise. */
  readings?: readonly Reading[];
  noLive?: string;
  /** Deep groups that go on the saved picture with the front ones. */
  picture?: readonly string[];
}) {
  const { pc, ask } = useApp();
  const inUnit = useTempText();
  const coming = !!pc.unitsReading;
  const at = useMemo(() => unitSheet(unit, coming), [unit, coming]);
  const all = useMemo(() => units.map((u) => (u === unit ? at : unitSheet(u, coming))), [units, unit, at, coming]);
  const [q, setQ] = useKept(`find:${id}`, "");
  const [opened, setOpened] = useDetail(`sheet-${id}`);
  const live = useMemo(() => readings ?? (pc.readings ?? []).filter((r) => r.part === id), [readings, pc.readings, id]);

  // Cards with nothing to show hand their reasons over here.
  const [folded, setFolded] = useState<readonly SheetRow[][]>([]);
  const fold = useCallback((rows: SheetRow[]) => { setFolded((f) => [...f, rows]); return () => setFolded((f) => f.filter((x) => x !== rows)); }, []);
  const openIn = useCallback((unitId: string, x: string) => setOpened(`${unitId}|${x}`), [setOpened]);
  const page = useMemo<SheetPage>(() => ({ ...at, what, readings: live, noLive, fold, openIn, open: (x) => openIn(at.unit.id, x) }), [at, what, live, noLive, fold, openIn]);

  // With several units on the page, what's found says whose it is.
  const several = all.length > 1;
  const facts = useMemo(() => all.flatMap((s) => entriesOf(s.sheet, several ? s.sheet.name : undefined)), [all, several]);
  const entries = useMemo(() => [...facts, ...(several && unit.part === "ssd"
    ? units.flatMap((u) => sensorEntries(sensorRows("ssd", u.name, unitReadings({ readings: live as Reading[], units: [...units] }, u)), u.name))
    : sensorEntries(sensorRows(unit.part, unit.name, live)))], [facts, live, unit, units, several]);

  const values = entries.filter((e) => !e.none).length;

  // Opened from the page it names the unit; asked for from elsewhere (Ctrl K, an answer) it's the group or fact alone.
  const cut = opened?.lastIndexOf("|") ?? -1, key = opened?.slice(cut + 1) ?? "";
  const from = opened ? all.find((s) => (cut < 0 ? s.rows.has(key) || s.sheet.groups.some((g) => g.id === key) : s.unit.id === opened.slice(0, cut))) : undefined;
  const row = from?.rows.get(key), group = from?.sheet.groups.find((g) => g.id === key) ?? (row && { id: row.id, title: row.label, rows: [row] });

  // The page's own title: every drive on Storage, the picked chip on a page that has several, else the part.
  const whole = unit.part === "ssd" && several ? part.type : (unit.part === "ssd" || unit.part === "gpu" ? unit.name || part.name : part.name);
  const by = `${pc.name}, read by Rig ${rigVersion}, ${dateText(Date.now(), { month: "short", day: "numeric", year: "numeric" })}`;
  return (
    <SheetCtx.Provider value={page}>
      {(coming || values >= FEW) && <SheetBar q={q} onFind={setQ} values={values} copy={inUnit(sheetText(all.map((s) => ({ name: s.sheet.name, sheet: s.sheet })), by))}>
        <PictureButton file={`${whole} specs`} picture={() => ({
          kind: whole === part.type ? "" : part.type, name: whole, by: `Rig ${rigVersion}`, when: dateText(Date.now(), { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }),
          cards: all.flatMap((s) => pictureCards(s.sheet, inUnit, picture).map((c) => (several && s.unit.kind !== "all" ? { ...c, of: s.sheet.name } : c))),
        })} />
      </SheetBar>}
      <Strip rows={all.flatMap((s) => [...s.rows.values()])} />
      {q.trim() ? <FindResults entries={entries} q={q} onAsk={() => ask(`Tell me about "${q.trim()}" on my ${unit.name || part.name}.`, { fresh: true, about: [askAbout.part(id, part)] })} /> : (
        <>
          {children}
          {!coming && folded.length > 0 && <NotHere rows={folded.flat()} what={what} />}
        </>
      )}
      {group && from && <SheetCtx.Provider value={{ ...page, ...from, open: (x) => openIn(from.unit.id, x) }}><GroupSheet group={group} onClose={() => setOpened(null)} /></SheetCtx.Provider>}
    </SheetCtx.Provider>
  );
}

/** Cards about another unit than the page's own: one memory stick, one drive. */
export function UnitScope({ unit, what, children }: { unit: UnitFacts; what?: string; children: ReactNode }) {
  const page = useSheet();
  const s = useMemo(() => unitSheet(unit, page.coming), [unit, page.coming]);
  return <SheetCtx.Provider value={{ ...page, ...s, ...(what ? { what } : {}), open: (x) => page.openIn(unit.id, x) }}>{children}</SheetCtx.Provider>;
}

/** What keeps Rig from reading more, once for the whole page, with the one thing to do about it. */
function Strip({ rows }: { rows: SheetRow[] }) {
  const { pc } = useApp();
  const here = useHere(), openIssue = useOpenIssue();
  if (pc.unitsReading) return null;
  const old = rows.filter((r) => r.why === "old").length, locked = rows.filter((r) => r.why === "admin" || r.why === "pawnio").length;
  const issue = pc.issues?.find((i) => i.id === "needs-driver" || i.id === "needs-admin");
  if (old) return <p className="ps-card ps-strip-note">{here ? "Rig couldn't read all of this just now. It tries again by itself." : `Update Rig on ${pc.name} to see ${old} more here.`}</p>;
  if (locked && issue) {
    return (
      <div className="ps-card ps-strip-note">
        <p>{locked} more {locked === 1 ? "needs" : "need"} {issue.id === "needs-admin" ? "admin rights" : "the sensor driver that comes with Rig"}.</p>
        <button type="button" className="btn sm" onClick={() => openIssue(issue)}>Set it up</button>
      </div>
    );
  }
  return null;
}

/** The reasons of the cards that had nothing to show, in one place at the end: each reason once, with all it's true of. */
function NotHere({ rows, what }: { rows: SheetRow[]; what: string }) {
  const by = new Map<string, SheetRow[]>();
  for (const r of rows) by.set(r.say ?? "", [...(by.get(r.say ?? "") ?? []), r]);
  const title = `No value for ${what}`;
  return (
    <section className="ps-card ps-not" aria-label={title}>
      <div className="ps-h"><h2>{title}</h2></div>
      <dl className="ps-rows">{[...by].map(([say, rs]) => <div key={say} className="ps-row is-none" data-fact={rs.map((r) => r.id).join(" ")}><dt>{rs.map((r) => r.label).join(", ")}</dt><dd>{say}</dd></div>)}</dl>
    </section>
  );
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
