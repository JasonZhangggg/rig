// The Safety tab of My PC: "am I safe, and what do I do?". Its title counts the short list under it, each with the one
// button that opens what to do, and under that is a tile for everything Rig checks (packages/core/src/safetyTab.ts).
// A tile or a list row opens that topic's sheet, where its detail and Rig's cards are: Windows updates
// (WindowsUpdate.tsx), Backup (Backups.tsx), restore points (RestorePoints.tsx), the check-up's parts (Checkup.tsx) and
// Windows' own repair tools (Repairs.tsx). A link from anywhere opens one with openDetail("safety", topic).

import { memo, useRef, useState, type ReactNode } from "react";
import { backupView, pausedUntil, recoveryRows, safetyRows, SAFETY_LABEL, updatesHead, type RecoveryRow, type SafetyRow, type SafetyTopic, type SafetyView } from "@rig/core";
import { askAbout } from "../../askAbout";
import { Icon } from "../../components/common";
import { DetailSheet, useDetail } from "../../components/DetailSheet";
import { Loading } from "../../components/Loading";
import { ReadFailed, readValue, useHoldBack } from "../../reads";
import { useActions, useAppSelector, useStillPC } from "../../state";
import { RecoveryRestart, useRestartSet } from "../chat/FirmwareRestart";
import { askPath } from "../chat/starters";
import { ago } from "../games/words";
import { useHere } from "../logs/Recorder";
import { Backups } from "./Backups";
import { AutorunsPanel, DefenderPanel, ExtensionsPanel, HostsPanel, PrivacyPanel, ThreatsPanel } from "./Checkup";
import { Repairs } from "./Repairs";
import { RestorePoints } from "./RestorePoints";
import { AwayJob, useAwayJobs } from "./run";
import { useSafety } from "./useSafety";
import { WindowsUpdate } from "./WindowsUpdate";

export const SafetyTab = memo(function SafetyTab() {
  const pc = useStillPC();
  const { ask, client } = useActions();
  const here = useHere();
  const { view, checkup } = useSafety();
  const [open, setOpen] = useDetail("safety");
  const jobs = useAwayJobs();
  // Its countdown stays in sight with its sheet closed, and says it was cancelled where it was cancelled from.
  const restart = useRestartSet(), counting = useRef(false);
  if (open !== "repair") counting.current = restart === "set" || (restart === "cancelled" && counting.current);
  // The check-up's finds go on the list over the tiles, so the tiles wait for it the first time, with their room kept.
  const hold = useHoldBack(checkup);
  const reading = checkup.state === "reading" && pc.security?.readAt != null, failed = checkup.state === "failed" || (checkup.state === "read" && !!checkup.failed);
  // A check-up slower than that finds the tiles already there. What it found takes the one row that said it was checking,
  // folded into it unless it's a single thing, so nothing under it moves until the person asks to see them.
  const slow = useRef<{ pc: string; topics: Set<string> } | null>(null);
  if (reading && !hold) slow.current = { pc: pc.id, topics: new Set(view.todos.map((t) => t.topic)) };
  const [unfolded, setUnfolded] = useState(false);
  const known = slow.current?.pc === pc.id ? slow.current.topics : null, found = known && !reading ? view.todos.filter((t) => !known.has(t.topic)) : [];
  const folded = !!known && !unfolded && found.length !== 1;
  const listed = !known || unfolded ? view.todos : [...view.todos.filter((t) => known.has(t.topic)), ...(folded ? [] : found)];
  const tiles = here && client.previewStep && client.applyStep ? [...view.tiles, { topic: "repair" as const, label: SAFETY_LABEL.repair, value: "For when something breaks", look: false }] : view.tiles;
  return (
    <div className="mt safety">
      <section aria-labelledby="safety-h">
        <div className="safety-top">
          <h2 id="safety-h" className="mt-h">{view.title}</h2>
          {pc.security?.readAt != null && <span className="faint safety-age">Checked {ago(pc.security.readAt, Date.now())}</span>}
        </div>
        {counting.current && open !== "repair" && <RecoveryRestart />}
        {jobs.map((j) => <AwayJob key={j.id} job={j} onSee={() => setOpen(j.topic)} />)}
        {(view.todos.length > 0 || reading || failed || known) && (
          <ul className="safety-do" aria-label="What to do">
            {listed.map((t, i) => (
              <li key={t.topic} data-bad={t.bad || undefined}>
                <span className="safety-do-what"><b>{t.title}</b><span>{t.line}</span></span>
                <button type="button" className={i === 0 ? "btn primary sm" : "btn sm"} aria-label={`${t.action}: ${t.title}`} onClick={() => setOpen(t.topic)}>{t.action}</button>
              </li>
            ))}
            {reading ? <li><Loading className="safety-checking">Checking what starts by itself, your browsers and Defender's history…</Loading></li>
              : failed ? <li><ReadFailed read={checkup} what="what starts by itself, your browsers and Defender's history" /></li>
                : folded && (found.length === 0 ? <li className="safety-checking">Nothing else found.</li> : (
                  <li data-bad={found.some((t) => t.bad) || undefined}>
                    <span className="safety-do-what"><b>{found.length} more things to do</b><span>{found.map((t) => SAFETY_LABEL[t.topic]).join(", ")}.</span></span>
                    <button type="button" className={listed.length ? "btn sm" : "btn primary sm"} onClick={() => setUnfolded(true)}>Show them</button>
                  </li>
                ))}
          </ul>
        )}
      </section>
      <section aria-labelledby={hold ? undefined : "safety-all-h"} className="safety-all" data-wait={hold || undefined}>
        {!hold && <>
        <h2 id="safety-all-h" className="mt-h">Everything Rig checks</h2>
        <ul className="safety-tiles" aria-labelledby="safety-all-h">
          {tiles.map((t) => (
            <li key={t.topic}>
              <button type="button" data-look={t.look || undefined} onClick={() => setOpen(t.topic)}>
                <b>{t.label}</b>
                <span>{t.look && <i className={view.todos.some((x) => x.topic === t.topic && x.bad) ? "sf-dot is-bad" : "sf-dot"} aria-hidden="true" />}{t.value}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="safety-foot">
          <button type="button" className="btn sm safety-ask" onClick={() => ask(`Is ${pc.name} safe and up to date? Look at its Windows updates, virus protection, firewall, backup, restore points and drive encryption.`, { fresh: true })}><Icon d={askPath} />Ask Rig about these</button>
          <p className="faint">{!pc.security ? `Rig reads these with the rest of ${pc.name}'s settings, from the Rig app on it.` : checkup.state === "off" ? `What starts by itself, browser extensions and more show in the Rig app on ${pc.name}.` : "Rig only reads these. Any change asks you first."}</p>
        </div>
        </>}
      </section>
      {open && Object.hasOwn(SAFETY_LABEL, open) && <Sheet topic={open as SafetyTopic} view={view} checkup={checkup} onClose={() => setOpen(null)} />}
    </div>
  );
});

/** What a question about one of the check-up's parts asks. */
const QUESTION: Partial<Record<SafetyTopic, (name: string) => string>> = {
  autoruns: (n) => `What starts by itself on ${n}, and is any of it unsafe or not needed?`,
  extensions: (n) => `Are the browser extensions on ${n} safe?`,
  threats: (n) => `What did Defender find on ${n}, and is anything left to do?`,
  privacy: (n) => `Which apps used the camera and microphone on ${n}, and how do I block one?`,
  hosts: (n) => `Is the hosts file on ${n} normal?`,
  repair: (n) => `Something in Windows is broken on ${n}. Which repair fits?`,
};

const sameRows = (a: (SafetyRow | RecoveryRow)[], b: (SafetyRow | RecoveryRow)[]) => JSON.stringify(a) === JSON.stringify(b);

/** One topic's sheet: its state under the title, its detail and cards, and a question about it at the foot. */
function Sheet({ topic, view, checkup, onClose }: { topic: SafetyTopic; view: SafetyView; checkup: ReturnType<typeof useSafety>["checkup"]; onClose: () => void }) {
  const { ask } = useActions();
  const pc = useStillPC();
  const rows = useAppSelector((c) => [...safetyRows(c.pc.security, Date.now(), c.pc.kind), ...recoveryRows(c.pc.security, c.pc.drives, Date.now(), c.pc.kind)], sameRows);
  const row = rows.find((r) => r.id === topic), stake = rows.find((r) => r.id === "drive");
  const v = readValue(checkup);
  const tile = view.tiles.find((t) => t.topic === topic);
  const line = topic === "repair" ? "Windows' own tools, for when something breaks"
    : topic === "updates" && pc.security?.updates?.list ? updatesHead(pc.security.updates.list).text
      : topic === "backup" ? backupView(pc.security).head : topic === "antivirus" && v?.defender.state === "off" ? tile?.value : row ? row.line : tile?.value;
  const label = SAFETY_LABEL[topic];
  // The answer comes in the panel beside the page, so the sheet makes way for it.
  const question = (q: string) => { onClose(); ask(q, { fresh: true, ...(row?.state === "look" ? { about: [askAbout.finding({ id: `safety:${topic}`, title: label })] } : {}) }); };
  /** One of the check-up's parts, which says so while it's read and when it couldn't be. */
  const part = <T,>(value: T | null | undefined, draw: (x: T) => ReactNode) =>
    value != null ? draw(value)
      : checkup.state === "reading" ? <Loading>Checking…</Loading>
        : checkup.state === "failed" ? <ReadFailed read={checkup} what="this" />
          : <p className="sf-say">Rig couldn't read this.</p>;
  /** A topic that's only said: why it matters, and what to do in Windows. */
  const said = row && <><p className="sf-say">{row.why}</p>{row.steps && <><h3 className="safety-sub">What to do</h3><p className="sf-say">{row.steps}</p></>}</>;
  const body = (): ReactNode => {
    switch (topic) {
      case "updates": return <>{row?.state === "look" && !(pc.security?.updates?.restartPending || pausedUntil(pc.security?.updates?.list)) && said}<WindowsUpdate /></>;
      case "antivirus": return <>{said}<DefenderPanel v={v} sec={pc.security} onScanned={checkup.again} /></>;
      case "firewall": case "encryption": return said;
      case "backup": return <Backups atStake={stake?.state === "unknown" ? "" : stake?.line ?? ""} />;
      case "restore": return pc.security?.recovery?.restorePoints?.points || pc.security?.recovery?.restorePoints?.drives ? <RestorePoints /> : said;
      case "autoruns": return part(v?.autoruns, (x) => <AutorunsPanel list={x} onChanged={checkup.again} onAsk={question} />);
      case "extensions": return part(v?.extensions, (x) => <ExtensionsPanel list={x} />);
      case "threats": return part(v?.threats, (x) => <ThreatsPanel threats={x} />);
      case "privacy": return part(v?.privacy, (x) => <PrivacyPanel privacy={x} />);
      case "hosts": return part(v && v.hosts.state !== "unread" ? v.hosts : null, (x) => <HostsPanel hosts={x} about="Windows' hosts file can block a site, or send its name somewhere else." />);
      case "repair": return <Repairs />;
    }
  };
  return (
    <DetailSheet title={label} line={line} onClose={onClose}
      actions={<button type="button" className="btn sm safety-ask" onClick={() => question(row?.ask ?? QUESTION[topic]!(pc.name))}><Icon d={askPath} />Ask Rig about this</button>}>
      {body()}
    </DetailSheet>
  );
}
