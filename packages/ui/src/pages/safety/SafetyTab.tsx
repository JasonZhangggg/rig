// The Safety tab of My PC: the verdict as its title, then Windows updates, virus protection, the firewall and backup,
// one row each, as the helper last read them (packages/core/src/safety.ts), and under them restore points, drive
// encryption and what a dead drive would cost (recovery.ts). A row needing a look gets a chip; Details says why and what
// to do in Windows. Under the section, Check for problems (Checkup.tsx): Defender and Scan now, what it found before,
// what starts by itself, the hosts file, browser extensions, camera and microphone. A row with nothing to do says its one sentence of why under its line, with no Details to open. Rig
// only reads these, so the section's one action, at its foot, asks the chat. Under it, whether anything backs the PC up,
// with File History, Windows Backup and the restart into recovery options (Backups.tsx), then Windows Update's own list, with
// installing, pausing, hiding and uninstalling (WindowsUpdate.tsx), then the restore points themselves
// (RestorePoints.tsx), then Windows' own repair tools for when something is broken (Repairs.tsx).

import { memo } from "react";
import { recoveryRows, safetyRows, safetySummary, type RecoveryRow, type SafetyRow, type SafetyState } from "@rig/core";
import { Row, Rows, type Mark } from "../../components/Rows";
import { useActions, useAppSelector, useStillPC } from "../../state";
import { ago } from "../games/words";
import { Icon } from "../../components/common";
import { askPath } from "../chat/starters";
import { askAbout } from "../../askAbout";
import { Repairs } from "./Repairs";
import { WindowsUpdate } from "./WindowsUpdate";
import { RestorePoints } from "./RestorePoints";
import { Checkup } from "./Checkup";
import { Backups } from "./Backups";

/** Each row's state for a screen reader, said before its title: the chip and grey line say the same on screen. */
const markLabel: Record<SafetyState, string> = { ok: "Fine:", look: "Needs a look:", part: "Partly:", none: "Nothing set up:", unknown: "Not read:" };
const markOf: Record<SafetyState, Mark> = { ok: "dot", look: "look", part: "hollow", none: "hollow", unknown: "hollow" };

/** "Nothing needs a look, checked 5 minutes ago". On the website the age is how old the PC's last upload is. */
export function safetyHead(readAt: number | undefined, summary: string, now = Date.now()) {
  return readAt == null ? "Not read yet" : `${summary}, checked ${ago(readAt, now)}`;
}

/**
 * The tab's title. My PC's line above it says how the whole PC is doing, so an all-clear here says it covers the tab;
 * otherwise it's the same count as Home's Safety tile.
 */
function safetyTitle(rows: readonly (SafetyRow | RecoveryRow)[]) {
  return allFine(rows) ? "Nothing on this tab needs a look" : safetySummary(rows);
}

/** Rows drawn again only when what they say changes: the drives under them change with every reading. */
const sameRows = (a: RecoveryRow[], b: RecoveryRow[]) => JSON.stringify(a) === JSON.stringify(b);

const allFine = (rows: readonly (SafetyRow | RecoveryRow)[]) => rows.length > 0 && rows.every((r) => r.state !== "look" && r.state !== "unknown");

function SafetyRowItem({ r }: { r: SafetyRow | RecoveryRow }) {
  return (
    <Row name={r.title} title={r.title} mark={markOf[r.state]} markLabel={markLabel[r.state]}
      meta={r.steps ? r.line : <span className="safety-meta"><span>{r.line}</span><span className="safety-why">{r.why}</span></span>}
      tag={r.chip ? <span className="chip warn">{r.chip}</span> : null}
      details={r.steps ? <><p>{r.why}</p><p>{r.steps}</p></> : undefined} />
  );
}

export const SafetyTab = memo(function SafetyTab() {
  const pc = useStillPC();
  const { ask } = useActions();
  const sec = pc.security;
  const now = Date.now();
  const rows = safetyRows(sec, now, pc.kind);
  const recovery = useAppSelector((c) => recoveryRows(c.pc.security, c.pc.drives, Date.now(), c.pc.kind), sameRows);
  const all = [...rows, ...recovery];
  const look = all.filter((r) => r.state === "look");
  // One thing to look at: ask about it, as the tab's next step. Otherwise one quiet question about all of them.
  const one = look.length === 1 ? look[0] : null;
  // The title's dot: green when every row is fine, red when one needs a look, none while something isn't read.
  const tone = sec?.readAt == null ? "" : allFine(all) ? " is-fine" : look.length ? " is-look" : "";
  return (
    <div className="mt safety">
      <section aria-labelledby="safety-h">
        <div className="safety-top">
          <h2 id="safety-h" className={`mt-h safety-verdict${tone}`}>{sec?.readAt == null ? "Not read yet" : safetyTitle(all)}</h2>
          {sec?.readAt != null && <span className="faint safety-age">Checked {ago(sec.readAt, now)}</span>}
        </div>
        <Rows label="Safe and up to date">
          {rows.map((r) => <SafetyRowItem key={r.id} r={r} />)}
        </Rows>
        <h3 className="safety-sub">If something goes wrong</h3>
        <Rows label="Backups and recovery">
          {recovery.map((r) => <SafetyRowItem key={r.id} r={r} />)}
        </Rows>
        <div className="safety-foot">
          {one
            ? <button type="button" className="btn primary sm" onClick={() => ask(one.ask, { fresh: true, about: [askAbout.finding({ id: `safety:${one.id}`, title: one.title })] })}>Ask about {one.title.toLowerCase()}</button>
            : <button type="button" className="btn sm safety-ask" onClick={() => ask(`Is ${pc.name} safe and up to date? Look at its Windows updates, virus protection, firewall, backup, restore points and drive encryption.`, { fresh: true })}><Icon d={askPath} />Ask Rig about these</button>}
          <p className="faint">{sec ? "Rig only reads these. It never changes them by itself." : `Rig reads these with the rest of ${pc.name}'s settings, from the Rig app on it.`}</p>
        </div>
      </section>
      <Checkup />
      <Backups />
      <WindowsUpdate />
      <RestorePoints />
      <Repairs />
    </div>
  );
});
