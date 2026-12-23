// The Manuals tab of My PC: the manuals, one per part, with the search beside their title, then the drivers and BIOS
// Rig read, with the maker's download page.

import { memo, useState } from "react";
import { chipDriverPages, datedOn, deviceDriverRows, driverRows, laptopDriverNote, type ManualKind } from "@rig/core";
import { useActions, useStillPC } from "../state";
import { AddManual } from "./AddManual";
import { ManualCard } from "./ManualCard";
import { HitList, useManualSearch } from "./Search";
import { useManuals } from "./useManuals";
import { openManual } from "./viewerState";
import { manualRows } from "./words";
import { OpenButton, OpenCard } from "../components/InPlace";
import { DriverHowTo } from "../pages/devices/DriverHowTo";
import { useDrivers } from "../pages/devices/Drivers";
import { Row, Rows } from "../components/Rows";
import { OpensOutside } from "./ManualOutline";
import { askAbout } from "../askAbout";
import { Loading, useArrive } from "../components/Loading";
import { ReadFailed } from "../reads";
import { useKept } from "../nav";

const addable: ManualKind[] = ["monitor", "cooler", "case", "psu", "memory", "storage", "other"];
/** A laptop has no case, cooler or power supply to add; a dock, mouse or charger goes under Other. */
const laptopAddable: ManualKind[] = ["monitor", "other", "storage"];

/** Drawn again only when the manuals or the PC's parts change, not on every reading of the page around it. */
export const ManualsTab = memo(function ManualsTab() {
  const pc = useStillPC();
  const state = useManuals();
  const arrive = useArrive(state.manuals == null);
  const [q, setQ] = useKept("manuals.search", "");
  const [adding, setAdding] = useState(false);
  const { hits, error } = useManualSearch(q);
  const none = `No page mentions "${q.trim()}". Try other words, or ask Rig.`;
  const rows = state.manuals ? manualRows(pc, state) : [];
  const ready = state.manuals?.filter((m) => m.indexed).length ?? 0;
  const laptop = pc.kind === "laptop";
  const addHint = laptop ? "For your dock, monitor, mouse or charger" : "For your monitor, case, cooler or anything else";
  return (
    <div className="mt">
      <section aria-labelledby="mt-h">
        {/* The search sits on the Manuals title's line, so the tab's first row is the thing people come to do. */}
        <div className="mt-head">
          <h2 id="mt-h" className="mt-h">Manuals</h2>
          <input className="input mt-q" type="search" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder={ready ? (laptop ? 'Search manuals, like "battery"' : 'Search manuals, like "front panel"') : "Search the manuals"} aria-label="Search the manuals" />
        </div>
        {q.trim().length >= 2 && (
          // A screen reader hears how many pages match, in one line that stays put, not every snippet each time the list changes.
          <div className="mt-results" role="region" aria-label="Pages that match">
            <p className="sr-only" role="status">{error ?? (hits == null ? "Searching…" : !hits.length ? none : hits.length === 1 ? "1 page matches" : `${hits.length} pages match`)}</p>
            {error ? <p className="callout warn">{error}</p>
              : hits == null ? <p className="muted">Searching…</p>
              : hits.length ? <HitList hits={hits} onOpen={(h) => openManual(h.manualId, h.page)} />
              : <p className="muted">{none}</p>}
          </div>
        )}
        <ReadFailed read={state.read} what="the manuals" />
        {state.manuals == null ? !state.loadError && <Loading rows={3} shape="manual">Loading manuals…</Loading> : (
          <>
            <ul className={`mt-list${arrive ? ` ${arrive}` : ""}`}>
              {rows.map((r) => <ManualCard key={r.target.part} row={r} store={state.store} />)}
              <li className="mn-row mt-add">
                {adding
                  ? <AddManual kinds={laptop ? laptopAddable : addable} onDone={() => setAdding(false)}
                      intro={laptop ? "A dock, a monitor, a mouse or anything else you use with it. Tell Rig the model and it finds the maker's manual." : "A monitor, a cooler or anything else Windows can't see. Tell Rig the model and it finds the maker's manual."} />
                  : <button type="button" className="btn ghost sm mt-add-btn" onClick={() => setAdding(true)}>Add a manual…<span className="sr-only">, {addHint.toLowerCase()}</span></button>}
                {!adding && <span className="mt-add-hint" aria-hidden="true">{addHint}</span>}
              </li>
            </ul>
          </>
        )}
      </section>

      <Drivers />
    </div>
  );
});

/** Each driver and BIOS Rig read, in the words the part's own page has for it, and how to get a newer one. A laptop leads with its maker's support site. */
function Drivers() {
  const { ask } = useActions();
  const pc = useStillPC();
  const [open, setOpen] = useState<string | null>(null);
  // Sound, network, Wi-Fi and chipset come from the drivers read, which takes a moment: they go after the rows already there.
  const { load, from } = useDrivers();
  const own = driverRows(pc);
  const rows = [...own, ...(load.state === "read" ? deviceDriverRows(load.read, pc, Date.now()) : [])];
  if (!rows.length) return null;
  const note = laptopDriverNote(pc);
  return (
    <section aria-labelledby="mt-drv-h">
      <h2 id="mt-drv-h" className="mt-h">Drivers and BIOS</h2>
      <Rows>
        {rows.map((r) => {
          const newer = !!r.latest && r.latest !== r.installed;
          const chip = /driver$/i.test(r.what), maker = Object.keys(chipDriverPages).find((k) => chipDriverPages[k] === r.link?.href);
          const released = datedOn(r.note), why = !released && r.note ? r.note.replace(/\.$/, "") : null;
          const meta = r.basic ? `${r.what}: ${r.installed}${why ? `. ${why}` : ""}`
            : [`${[r.what, r.installed].filter(Boolean).join(" ")}${chip && r.installed && !why ? ", installed and in use" : ""}`, released && `Released ${released}`, why].filter(Boolean).join(". ");
          const id = `mt-how-${r.id}`;
          return (
            <Row key={r.id} name={r.name} title={r.name} meta={meta}
              tag={newer ? <span className="chip warn">{r.latest} is out</span> : null}
              action={<>
                {/* Unless Rig already knows a newer one is out, the first question is whether there is one, so that's always offered. */}
                {r.ask && !newer && <button type="button" className="btn ghost sm" onClick={() => { const part = pc.parts?.[r.id]; ask(r.ask!.question, { fresh: true, ...(part ? { about: [askAbout.part(r.id, part)] } : {}) }); }}>{r.ask.label}</button>}
                {chip && maker ? <OpenButton id={id} className={r.basic ? "btn primary sm" : "btn ghost sm"} label={`${r.basic ? "How to install it" : "How to update it"}: ${r.name}`} open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)}>{r.basic ? "How to install it" : "How to update it"}</OpenButton>
                  : r.link && <a className="btn ghost sm" href={r.link.href} target="_blank" rel="noreferrer">{r.link.label}<OpensOutside /></a>}
              </>}
              card={open === r.id && <OpenCard id={id}><DriverHowTo maker={maker} card={pc.parts?.[r.id]?.detected?.name ?? r.name} version={r.installed?.replace(`${maker} `, "")} released={released} basic={r.basic}
                back="Rig shows the new version here within about ten minutes." /></OpenCard>} />
          );
        })}
      </Rows>
      {load.state === "reading" && <Loading className="faint mt-note">Reading the sound, network and chipset drivers…</Loading>}
      <ReadFailed read={from} what="the sound, network and chipset drivers" />
      {note && <p className="faint mt-note">{note}</p>}
      <p className="faint mt-note">Rig doesn't look for newer versions or install drivers and BIOS updates by itself.</p>
    </section>
  );
}
