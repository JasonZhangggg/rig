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
import { recoveryRows, safetyRows, safetySummary, type CheckupView, type RecoveryRow, type SafetyRow, type SafetyState } from "@rig/core";
import { Row, Rows, type Mark } from "../../components/Rows";
import { readValue, useHoldBack, type Read } from "../../reads";
import { useActions, useAppSelector, useStillPC } from "../../state";
import { ago } from "../games/words";
import { Icon } from "../../components/common";
import { askPath } from "../chat/starters";
import { askAbout } from "../../askAbout";
import { Repairs } from "./Repairs";
import { WindowsUpdate } from "./WindowsUpdate";
import { RestorePoints } from "./RestorePoints";
import { Checkup, useCheckup } from "./Checkup";
import { Backups } from "./Backups";

/** Each row's state for a screen reader, said before its title: the chip and grey line say the same on screen. */
const markLabel: Record<SafetyState, string> = { ok: "Fine:", look: "Needs a look:", part: "Partly:", none: "Nothing set up:", unknown: "Not read:" };
const markOf: Record<SafetyState, Mark> = { ok: "dot", look: "look", part: "hollow", none: "hollow", unknown: "hollow" };

/** "Nothing needs a look, checked 5 minutes ago". On the website the age is how old the PC's last upload is. */
export function safetyHead(readAt: number | undefined, summary: string, now = Date.now()) {
  return readAt == null ? "Not read yet" : `${summary}, checked ${ago(readAt, now)}`;
}

/** What Check for problems found to look at that the rows above it don't say already: Defender is a row there too. */
const checkupLooks = (view: CheckupView | null, rows: readonly SafetyRow[]) =>
  (view?.tiles ?? []).filter((t) => (t.tone === "look" || t.tone === "bad") && !(t.id === "defender" && rows.some((r) => r.id === "antivirus" && r.state === "look"))).length;

/**
 * The tab's title and its dot, counting the rows and Check for problems under them. My PC's line above it says how the
 * whole PC is doing, so an all-clear here says it covers the tab, and only once everything on it has been read.
 */
function safetyTitle(rows: readonly (SafetyRow | RecoveryRow)[], checkup: Read<CheckupView>["state"], more: number): { text: string; tone: string } {
  const look = rows.filter((r) => r.state === "look").length + more;
  if (look) return { text: look === 1 ? "One thing needs a look" : `${look} things need a look`, tone: " is-look" };
  if (!allFine(rows)) return { text: safetySummary(rows), tone: "" };
  if (checkup === "reading") return { text: "Nothing needs a look so far", tone: "" };
  if (checkup === "failed") return { text: "Nothing needs a look in what Rig could read", tone: "" };
  // A backup is the person's choice, so none isn't counted, but the card below says their files have no copy: no all-clear over that.
  const backup = rows.find((r) => r.id === "backup")?.state;
  if (backup === "none") return { text: "Nothing needs a look, but Rig sees no backup of your files", tone: "" };
  if (backup === "part") return { text: "Nothing needs a look, but only some of your files are backed up", tone: "" };
  return { text: "Nothing on this tab needs a look", tone: " is-fine" };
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
  // What it finds to look at opens under its tiles, so the parts below wait for it the first time.
  const checkup = useCheckup(), hold = useHoldBack(checkup);
  const more = checkupLooks(readValue(checkup), rows);
  // One thing to look at: ask about it, as the tab's next step. Otherwise one quiet question about all of them.
  const one = look.length === 1 && !more ? look[0] : null;
  const title = sec?.readAt == null ? { text: "Not read yet", tone: "" } : safetyTitle(all, checkup.state === "read" && checkup.failed ? "failed" : checkup.state, more);
  return (
    <div className="mt safety">
      <section aria-labelledby="safety-h">
        <div className="safety-top">
          <h2 id="safety-h" className={`mt-h safety-verdict${title.tone}`}>{title.text}</h2>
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
      {!hold && <>
        <Backups />
        <WindowsUpdate />
        <RestorePoints />
        <Repairs />
      </>}
    </div>
  );
});
