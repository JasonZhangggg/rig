// The Manuals tab of My PC: the manuals, one per part, with the search beside their title, then the drivers and BIOS
// Rig read, with the maker's download page.

import { memo, useState } from "react";
import { driverRows, laptopDriverNote, type ManualKind } from "@rig/core";
import { useActions, useStillPC } from "../state";
import { AddManual } from "./AddManual";
import { ManualCard } from "./ManualCard";
import { HitList, useManualSearch } from "./Search";
import { useManuals } from "./useManuals";
import { openManual } from "./viewerState";
import { manualRows } from "./words";
import { Row, Rows } from "../components/Rows";
import { OpensOutside } from "./ManualOutline";
import { askAbout } from "../askAbout";
import { Loading, useArrive } from "../components/Loading";
import { ReadFailed } from "../reads";

const addable: ManualKind[] = ["monitor", "cooler", "case", "psu", "memory", "storage", "other"];
/** A laptop has no case, cooler or power supply to add; a dock, mouse or charger goes under Other. */
const laptopAddable: ManualKind[] = ["monitor", "other", "storage"];

/** Drawn again only when the manuals or the PC's parts change, not on every reading of the page around it. */
export const ManualsTab = memo(function ManualsTab() {
  const pc = useStillPC();
  const state = useManuals();
  const arrive = useArrive(state.manuals == null);
  const [q, setQ] = useState("");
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
                  : <button type="button" className="btn ghost sm mt-add-btn" onClick={() => setAdding(true)}>Add a manual<span className="sr-only">, {addHint.toLowerCase()}</span></button>}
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

/** Each driver and BIOS Rig read, whether there's newer, and where to get it. A laptop leads with its maker's support site. */
function Drivers() {
  const { ask } = useActions();
  const pc = useStillPC();
  const rows = driverRows(pc);
  if (!rows.length) return null;
  const note = laptopDriverNote(pc);
  return (
    <section aria-labelledby="mt-drv-h">
      <h2 id="mt-drv-h" className="mt-h">Drivers and BIOS</h2>
      <Rows>
        {rows.map((r) => {
          const newer = !!r.latest && r.latest !== r.installed;
          // When it went in, as the part's page says it, and whether Rig knows of anything newer.
          const note = pc.parts?.[r.id]?.driver?.note;
          const when = note ? note.replace(/\.$/, "").replace(/^Installed /, "installed ").replace(/^From /, "dated ") : null;
          const state = r.latest ? (newer ? "" : ", the newest Rig knows of") : r.installed ? ". Rig hasn't checked for a newer one" : "";
          return (
            <Row key={r.id} name={r.name} title={r.name}
              meta={`${[r.what, r.installed].filter(Boolean).join(" ")}${when ? `, ${when}` : ""}${state}`}
              tag={newer ? <span className="chip warn">{r.latest} is out</span> : null}
              action={<>
                {/* Unless Rig already knows a newer one is out, the first question is whether there is one, so that's always offered. */}
                {r.ask && !newer && <button type="button" className="btn ghost sm" onClick={() => { const part = pc.parts?.[r.id]; ask(r.ask!.question, { fresh: true, ...(part ? { about: [askAbout.part(r.id, part)] } : {}) }); }}>{r.ask.label}</button>}
                {r.link && <a className="btn ghost sm" href={r.link.href} target="_blank" rel="noreferrer">{r.link.label}<OpensOutside /></a>}
              </>} />
          );
        })}
      </Rows>
      {note && <p className="faint mt-note">{note}</p>}
      <p className="faint mt-note">Rig never installs drivers or BIOS updates by itself.</p>
    </section>
  );
}
