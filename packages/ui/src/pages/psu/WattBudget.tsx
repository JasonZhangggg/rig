// Is the supply big enough? The draw now and at full load against the watts on its label, which only the person can read,
// and under them what each part takes of it.
import { useState } from "react";
import { REST_WATTS } from "@rig/core";
import { Figures, MiniTable, type MiniRow } from "../../components/sheet";
import type { Supply } from "./useSupply";

const SIZES = [450, 550, 650, 750, 850, 1000, 1200, 1600];
const LEAST = 200, MOST = 2500;
const w = (n: number) => Math.round(n).toLocaleString("en-US");

export function WattBudget({ s, model, gives }: { s: Supply; /** Its name, on its label. */ model?: string; /** What it says it gives now, for one that reports. */ gives?: number }) {
  const read = (s.now.cpu ?? 0) + (s.now.card ?? 0), now = gives ?? read, load = s.need?.need?.load, asked = s.need?.asked, room = s.watts && load ? s.watts - load : null;
  return (
    <section className="watts" aria-label="Its watts">
      <Figures label="Watts" figures={[
        now > 0 && { name: "Draw now", value: w(now), unit: "W", of: gives === undefined ? "processor and card alone" : "by its own count" },
        !!load && { name: "At full load", value: w(load), unit: "W", of: "Rig's estimate" },
        s.watts ? { name: "On its label", value: w(s.watts), unit: "W" } : asked && { name: `${asked.by} asks for`, value: w(asked.watts), unit: "W", of: "for the whole PC" },
        room !== null && { name: room < 0 ? "Short by" : "Room left", value: w(Math.abs(room)), unit: "W", of: "at full load", look: s.fit === "tight" || s.fit === "small" },
      ]} />
      <Label s={s} model={model} />
      <Parts s={s} />
    </section>
  );
}

function Label({ s, model }: { s: Supply; model?: string }) {
  // What's being typed, until it's a wattage a supply can have.
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? (s.watts ? String(s.watts) : ""), wrong = typed !== null && typed !== "" && !(Number(typed) >= LEAST && Number(typed) <= MOST);
  const type = (v: string) => { const only = v.replace(/\D/g, ""), n = Number(only); setTyped(only); if (!only) s.set(undefined); else if (n >= LEAST && n <= MOST) s.set(n); };
  const near = s.need?.asked?.watts ?? s.need?.need?.peak ?? 650, at = Math.max(0, Math.min(SIZES.length - 5, SIZES.findIndex((x) => x >= near) - 2));
  return (
    <form className="watt-label" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}>
      <label htmlFor="watt-in">{model ? `${model}, watts on its label` : "Watts on its label"}</label>
      <input id="watt-in" className="input" inputMode="numeric" autoComplete="off" maxLength={4} aria-label="Watts on its label" aria-invalid={wrong || undefined} aria-describedby={wrong ? "watt-hint" : undefined}
        value={text} onChange={(e) => type(e.target.value)} onBlur={() => setTyped(null)} />
      <div className="seg" role="group" aria-label="Common sizes">
        {SIZES.slice(at, at + 5).map((n) => <button key={n} type="button" aria-pressed={s.watts === n} onClick={() => { setTyped(null); s.set(n); }}>{n}</button>)}
      </div>
      {wrong && <small id="watt-hint">200 to 2,500 W</small>}
    </form>
  );
}

/** What each part takes now and at most, what they come to, and what a supply is asked to stand. */
function Parts({ s: { need: n, now } }: { s: Supply }) {
  if (!n) return null;
  const { cpu, card, need, asked } = n, row = (key: string, name: string, at: number | undefined, most: number, from: string): MiniRow => ({ key, cells: [name, at === undefined ? null : `${w(at)} W`, `${w(most)} W`, { text: from, quiet: true }] });
  return (
    <MiniTable label="Watts by part" cols={[{ name: "Part", width: "26%" }, { name: "Now", now: true, width: "16%" }, { name: "Most", width: "16%" }, { name: "Where that's from", left: true }]} rows={[
      row("cpu", "Processor", now.cpu, cpu, "The most it may draw for a while"),
      ...(card ? [row("card", "Graphics card", now.card, card, "Its power limit as set")] : []),
      row("rest", "Rest", undefined, REST_WATTS, "An allowance, not a reading"),
      ...(need ? [row("load", "All at full load", undefined, need.load, "Added up"), row("peak", "Short peaks", undefined, need.peak, "The size of supply that stands them")] : []),
      ...(asked ? [row("asked", `${asked.by} asks for`, undefined, asked.watts, "For the whole PC with this card")] : []),
    ]} />
  );
}
