// The Manuals tab of My PC: the manuals, one per part, with the search beside their title, then the drivers and BIOS
// Rig read, with the maker's download page.

import { memo, useState } from "react";
import { chipDriverPages, datedOn, deviceDriverRows, driverRows, laptopDriverNote, type DriverRow, type ManualKind } from "@rig/core";
import { useActions, useStillPC } from "../state";
import { AddManual } from "./AddManual";
import { ManualCard } from "./ManualCard";
import { HitList, useManualSearch } from "./Search";
import { useManuals } from "./useManuals";
import { openManual } from "./viewerState";
import { manualRows } from "./words";
import { DetailSheet, useDetail } from "../components/DetailSheet";
import { PageRow, PageRows, PageSection } from "../components/PageList";
import { DriverHowTo } from "../pages/devices/DriverHowTo";
import { useDrivers } from "../pages/devices/Drivers";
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

/** What a driver's row says under its name: which driver, its version and its date, and anything wrong with it. */
function about(r: DriverRow): { line: string; released: string | null | undefined; chip: boolean; maker?: string } {
  const chip = /driver$/i.test(r.what), maker = Object.keys(chipDriverPages).find((k) => chipDriverPages[k] === r.link?.href);
  const released = datedOn(r.note), why = !released && r.note ? r.note.replace(/\.$/, "") : null;
  const line = r.basic ? `${r.what}: ${r.installed}${why ? `. ${why}` : ""}`
    : [[r.what, r.installed].filter(Boolean).join(" "), released && `Released ${released}`, why].filter(Boolean).join(". ");
  return { line, released, chip, maker };
}

/** Each driver and BIOS Rig read, in the words the part's own page has for it. A row opens how to get a newer one. A laptop leads with its maker's support site. */
function Drivers() {
  const pc = useStillPC();
  const [open, setOpen] = useDetail("manuals");
  // Sound, network, Wi-Fi and chipset come from the drivers read, which takes a moment: they go after the rows already there.
  const { load, from } = useDrivers();
  const own = driverRows(pc);
  const rows = [...own, ...(load.state === "read" ? deviceDriverRows(load.read, pc, Date.now()) : [])];
  if (!rows.length) return null;
  const shown = rows.find((r) => r.id === open);
  return (
    <PageSection id="mt-drv-h" title="Drivers and BIOS" line={laptopDriverNote(pc) ?? "Rig doesn't look for newer ones by itself. Open one to check."}>
      <PageRows label="Drivers and BIOS">
        {rows.map((r) => {
          const newer = !!r.latest && r.latest !== r.installed;
          return <PageRow key={r.id} title={r.name} line={about(r).line} wrap={r.basic} look={newer || r.basic} end={r.basic ? "Install it" : newer ? `${r.latest} is out` : undefined} onOpen={() => setOpen(r.id)} />;
        })}
        {load.state === "reading" && <li className="pl-say"><Loading>Reading the sound, network and chipset drivers…</Loading></li>}
        {load.state === "failed" && <li className="pl-say"><ReadFailed read={from} what="the sound, network and chipset drivers" /></li>}
      </PageRows>
      {shown && <DriverSheet r={shown} onClose={() => setOpen(null)} />}
    </PageSection>
  );
}

function DriverSheet({ r, onClose }: { r: DriverRow; onClose: () => void }) {
  const { ask } = useActions();
  const pc = useStillPC();
  const model = pc.kind === "laptop" ? pc.parts?.chassis?.model : pc.parts?.motherboard?.name;
  const { line, released, chip, maker } = about(r);
  const part = pc.parts?.[r.id];
  const what = r.what === "BIOS" ? "a newer BIOS" : /^Drivers/.test(r.what) ? "its drivers, BIOS and manual" : "a newer driver";
  return (
    <DetailSheet title={r.name} line={line} onClose={onClose}
      actions={r.ask && <button type="button" className="btn" onClick={() => { onClose(); ask(r.ask!.question, { fresh: true, ...(part ? { about: [askAbout.part(r.id, part)] } : {}) }); }}>{r.ask.label}</button>}>
      {r.latest && r.latest !== r.installed && <p className="mt-say"><b>{r.latest} is out.</b> You have {r.installed}.</p>}
      {chip && maker
        ? <DriverHowTo maker={maker} card={part?.detected?.name ?? r.name} version={r.installed?.replace(`${maker} `, "")} released={released} basic={r.basic} back="Rig shows the new version here within about ten minutes." />
        : r.link
          ? <>
            <p className="mt-say">Get {what} from the maker's own site.{model ? <> Search there for <b>{model}</b>.</> : null}</p>
            <a className="btn sm" href={r.link.href} target="_blank" rel="noreferrer">{r.link.label}<OpensOutside /></a>
          </>
          : <p className="mt-say">{r.installed ? "Windows Update usually brings newer ones. Rig can look for one if you ask." : "Windows Update keeps it up to date."}</p>}
    </DetailSheet>
  );
}
