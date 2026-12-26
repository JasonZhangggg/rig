// What the Devices tab's cards and side sheets are made of: a line for each device that opens it, and in its sheet the
// things that can be done to it, each with Rig's usual card right under it.

import { useState, type ReactNode } from "react";
import type { HelperStep } from "@rig/core";
import { InlineStep } from "../../components/InlineStep";
import { OpenButton, OpenCard, useHeld } from "../../components/InPlace";
import { copy, menuOn, type MenuEntry } from "../../components/Menu";
import { searchOnline } from "../../components/searchOnline";
import { Row, Rows } from "../../components/Rows";
import { useActions } from "../../state";
import { useHere } from "../logs/Recorder";

export const Chevron = () => <svg className="dv-more" viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg>;

/** One line of a card: a device, its state in a word or two, and a dot only when it needs a look. */
export interface Line { key: string; name: string; state?: ReactNode; look?: boolean; /** Windows' id for it, to copy. */ id?: string; /** Opens its side sheet. */ onOpen?: () => void; /** Or its own page, by address. */ to?: string }

/** The Copy items of a device's menu, wherever it's listed. */
export const copies = (name: string, id?: string): MenuEntry[] => [{ label: "Copy its name", run: () => copy(name) }, !!id && { label: "Copy its hardware ID", run: () => copy(id) }];

/** The most lines a card shows before "Show all". */
const FULL = 4;

/** The lines a card has room for. One that needs a look is never among the ones left out. */
function fits(lines: Line[], full: number): Line[] {
  if (lines.length <= full) return lines;
  const first = [...lines].sort((a, b) => Number(b.look ?? false) - Number(a.look ?? false)).slice(0, full - 1);
  return lines.filter((l) => first.includes(l));
}

export function Lines({ label, lines, full = Infinity, onAll }: { label: string; lines: Line[]; full?: number; onAll?: () => void }) {
  const shown = fits(lines, full);
  const inside = (l: Line) => (
    <>
      {l.look && <i className="dv-dot" role="img" aria-label="Needs a look:" />}
      <span className="dv-name" title={l.name}>{l.name}</span>
      {l.state && <span className="dv-state">{l.state}</span>}
      <Chevron />
    </>
  );
  return (
    <ul className="dv-lines" aria-label={label}>
      {shown.map((l) => (
        <li key={l.key} {...menuOn(l.name, () => [{ label: "Its page", run: () => { if (l.to) location.hash = l.to; else l.onOpen?.(); } }, { label: "Look for a driver", run: () => searchOnline(`${l.name} driver`) }, "line", ...copies(l.name, l.id)])}>
          {l.to ? <a className="dv-line" href={`#${l.to}`}>{inside(l)}</a> : <button type="button" className="dv-line" aria-haspopup="dialog" onClick={l.onOpen}>{inside(l)}</button>}
        </li>
      ))}
      {shown.length < lines.length && <li><button type="button" className="dv-line dv-all" aria-haspopup="dialog" onClick={onAll}><span className="dv-name">Show all {lines.length}</span><Chevron /></button></li>}
    </ul>
  );
}

/** A kind of device: its name, its lines, and what stands in for them when there are none or they couldn't be read. */
export function KindCard({ id, title, lines, none, full = FULL, wide, onAll, children }: { id: string; title: string; lines: Line[]; none?: ReactNode; full?: number; wide?: boolean; onAll: () => void; children?: ReactNode }) {
  return (
    <section className={wide ? "dv-card is-wide" : "dv-card"} aria-labelledby={`dv-${id}`}>
      <h3 id={`dv-${id}`}>{title}</h3>
      {lines.length > 0 ? <Lines label={title} lines={lines} full={full} onAll={onAll} /> : none && <p className="dv-none">{none}</p>}
      {children}
    </section>
  );
}

/** Whether changes can be made from here: the Rig app on the PC itself. */
export function useCan() {
  const { client } = useActions();
  return useHere() && !!client.previewStep && !!client.applyStep;
}

/** One thing to do to what the sheet is about. */
export interface Act {
  key: string;
  name: string;
  /** What it does, in a line. */
  says: string;
  /** The button's words: "Restart…". */
  button: string;
  /** The one the sheet leads with. */
  main?: boolean;
  step: HelperStep;
  /** The changes log's title, and why. */
  title: string;
  why: string;
  own: string;
  rigBuilt?: string;
}

/** The things to do, each with its card under it. `start` opens one at once, for a button on the page that named it. */
export function Acts({ label, acts, start }: { label: string; acts: Act[]; start?: string | null }) {
  const [open, setOpen] = useState(start ?? null);
  // The one whose card is open stays, even once it did what it says (the speaker is the default now), to offer Undo.
  const shown = useHeld(acts, (a) => a.key, open);
  if (!shown.length) return null;
  return (
    <Rows label={label}>
      {shown.map((a) => (
        <Row key={a.key} name={a.name} title={a.name} meta={a.says}
          action={<OpenButton id="dv-act" className={a.main ? "btn primary sm" : "btn sm"} open={open === a.key} onToggle={() => setOpen(open === a.key ? null : a.key)}>{a.button}</OpenButton>}
          card={open === a.key && <OpenCard id="dv-act" className="dv-act"><InlineStep step={a.step} title={a.title} why={a.why} own={a.own} rigBuilt={a.rigBuilt} onClose={() => setOpen(null)} /></OpenCard>} />
      ))}
    </Rows>
  );
}

/** What to try, in order. */
export function Steps({ label, steps }: { label: string; steps: ReactNode[] }) {
  return <ol className="dv-steps" aria-label={label}>{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>;
}
