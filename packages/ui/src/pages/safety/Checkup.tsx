// What the check-up found (packages/core/src/checkup.ts), each part in its own sheet on the Safety tab: virus protection
// with Defender's scans, what it found before, what starts by itself, browser extensions, the hosts file, and which
// apps used the camera and microphone. "Do I have a virus?", "pop-ups keep appearing", "my browser opens weird sites".
//
// Rig changes two things here, each on its own card: a scan, which only looks, and turning off something flagged that
// starts by itself, which undo turns back on. Rig never writes the hosts file, so putting it back is steps for the person.

import { useState } from "react";
import {
  AUTORUN_KIND_WORDS, dayAgo, fixSteps, flaggedTaskStep, HOSTS_STEPS, SCAN_WORDS,
  type Autorun, type CheckupView, type DeviceUse, type Extension, type SecurityFacts, type Threat,
} from "@rig/core";
import { OpenButton, OpenCard, useHeld } from "../../components/InPlace";
import { useActions, useAppSelector } from "../../state";
import { SafetyStep, useOpenJob } from "./run";

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** `v` is missing where the check-up can't be read: then the PC's own facts say what they know. */
export function DefenderPanel({ v, sec, onScanned }: { v: CheckupView | null; sec: SecurityFacts | undefined; onScanned: () => void }) {
  const { client } = useActions();
  const [open, setOpen] = useOpenJob("antivirus");
  const now = Date.now();
  const d = v?.defender ?? { state: sec?.defender?.realTime == null ? "unknown" : sec.defender.realTime ? "on" : "off", quickScanAt: sec?.defender?.quickScanAt, fullScanAt: sec?.defender?.fullScanAt };
  const when = (t: number | undefined) => (t ? cap(dayAgo(t, now)) : "Never");
  const facts: [string, string][] = [
    ["Checks files as you open them", d.state === "on" ? "On" : d.state === "off" ? "Off" : d.state === "passive" ? "Another antivirus does it" : "Not read"],
    ...(sec?.defender?.signatureUpdatedAt ? [["List of known viruses updated", when(sec.defender.signatureUpdatedAt)] as [string, string]] : []),
    ["Last quick scan", when(d.quickScanAt)],
    ["Last full scan", when(d.fullScanAt)],
  ];
  const can = !!v && !!client.previewStep && !!client.applyStep;
  return (
    <>
      <dl className="sf-facts">{facts.map(([k, val]) => <div key={k}><dt>{k}</dt><dd>{val}</dd></div>)}</dl>
      {can && (
        <>
          <div className="sf-acts">
            {(["quick", "full"] as const).map((k) => <OpenButton key={k} id="ck-scan" className={k === "quick" && !open ? "btn primary sm" : "btn sm"} open={open === k} onToggle={() => setOpen(open === k ? null : k)}>{SCAN_WORDS[k].button}…</OpenButton>)}
          </div>
          {(open === "quick" || open === "full") && (
            <OpenCard id="ck-scan" className="sf-card">
              <SafetyStep key={open} id={open} topic="antivirus" step={{ kind: "native", op: { name: "defenderScan", scan: open } }} title={SCAN_WORDS[open].done} doing={SCAN_WORDS[open].button}
                takes={open === "quick" ? "It takes a few minutes." : undefined} why="You chose to scan from the Safety tab." onClose={() => setOpen(null)} onDone={onScanned} />
            </OpenCard>
          )}
          <p className="faint sf-note">Quick takes a few minutes. Full checks every file and takes an hour or more. A scan only looks; Defender deals with what it finds.</p>
        </>
      )}
    </>
  );
}

/** The dot on a row that needs a look. A row that's fine has none. */
const Mark = ({ bad }: { bad?: boolean }) => <><i className={bad ? "sf-dot is-bad" : "sf-dot"} aria-hidden="true" /><span className="sr-only">{bad ? "A problem: " : "Worth a look: "}</span></>;

export function ThreatsPanel({ threats }: { threats: Threat[] }) {
  const now = Date.now();
  if (!threats.length) return <p className="sf-say">Defender hasn't found anything on this PC.</p>;
  return (
    <ul className="sf-list" aria-label="What Defender found, newest first">
      {threats.map((t) => (
        <li key={`${t.name}${t.at}`} className="sf-row">
          <span className="sf-what">
            <b>{(t.tone === "bad" || t.tone === "look") && <Mark bad={t.tone === "bad"} />}{t.name}</b>
            <span>{t.did}{t.at ? `, ${dayAgo(t.at, now)}` : ""}. {t.severity} risk.</span>
            {t.where && <span className="sf-path faint">{t.where}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

const keyOf = (a: Autorun) => `${a.kind}${a.name}${a.path}`;
/** What starts it, and who made it: "Runs at sign-in, Valve Corp.". */
const startWords = (a: Autorun) => `${AUTORUN_KIND_WORDS[a.kind]}${a.own ? `. ${a.own}` : a.signer ? `, ${a.signer}` : ""}`;

export function AutorunsPanel({ list, onChanged, onAsk }: { list: Autorun[]; onChanged: () => void; onAsk: (question: string) => void }) {
  const { client, set, review } = useActions();
  const startup = useAppSelector((c) => (c.pc.settings?.startup ?? []).filter((a) => a.enabled).map((a) => a.name));
  const can = !!client.previewStep && !!client.applyStep && client.caps.applyChanges;
  const [open, setOpen] = useOpenJob("autoruns");
  const [paths, setPaths] = useState(false);
  // One turned off isn't in the list any more: its row stays while its card is open, for Undo.
  const flagged = useHeld(list.filter((a) => a.flag), keyOf, open);
  const others = list.filter((a) => !a.flag && !a.microsoft), microsoft = list.filter((a) => !a.flag && a.microsoft);
  const turnOff = (a: Autorun) => {
    if (!can) return null;
    const step = flaggedTaskStep(a), key = keyOf(a);
    if (step) return <OpenButton id="ck-task" open={open === key} label={`Turn off ${a.name}`} onToggle={() => setOpen(open === key ? null : key)}>Turn it off…</OpenButton>;
    // One Windows' own list of startup apps has: the same switch as there, on Rig's review.
    if ((a.kind === "run" || a.kind === "startup") && startup.includes(a.name)) {
      return <button type="button" className="btn sm" aria-label={`Turn off ${a.name}`} onClick={() => void review(fixSteps([{ kind: "startup.app", name: a.name, enabled: false }]), { by: "you", why: `${a.flag}. You chose it on the Safety tab.` })}>Turn it off…</button>;
    }
    return null;
  };
  const plain = (xs: Autorun[], label: string) => (
    <ul className="sf-list" aria-label={label}>
      {xs.map((a) => <li key={keyOf(a)} className="sf-row"><span className="sf-what"><b>{a.name}</b><span className="faint">{startWords(a)}</span>{paths && a.path && <span className="sf-path faint">{a.path}</span>}</span></li>)}
    </ul>
  );
  return (
    <>
      {flagged.length > 0 && (
        <ul className="sf-list" aria-label="Worth a look">
          {flagged.map((a) => {
            const step = flaggedTaskStep(a);
            return (
              <li key={keyOf(a)} className="sf-row is-tall">
                <span className="sf-what">
                  <b><Mark />{a.name}</b>
                  <span>{a.gone ? "Its program isn't on this PC any more, so it does nothing." : `${a.flag}.`}</span>
                  <span className="faint">{startWords(a)}</span>
                  {a.path && <span className="sf-path faint">{a.path}</span>}
                </span>
                <span className="sf-acts">
                  {turnOff(a)}
                  <button type="button" className="btn ghost sm" aria-label={`Ask what ${a.name} is`} onClick={() => onAsk(`What is ${a.name}, and is it safe to turn off? It starts by itself (${AUTORUN_KIND_WORDS[a.kind].toLowerCase()})${a.path ? ` and runs ${a.path}` : ""}. ${a.flag}.`)}>Ask what it is</button>
                </span>
                {step && open === keyOf(a) && (
                  <OpenCard id="ck-task" className="sf-card">
                    <SafetyStep id={keyOf(a)} topic="autoruns" step={step} title={`Turned off ${a.name}`} rigBuilt={`Turn off ${a.name}`} doing={`Turning off ${a.name}`} why={`${a.flag}. You chose it on the Safety tab.`} onClose={() => setOpen(null)} onDone={onChanged} />
                  </OpenCard>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {others.length > 0 && <>{flagged.length > 0 && <h3 className="safety-sub">Fine</h3>}{plain(others, "Starts by itself")}</>}
      {microsoft.length > 0 && <><h3 className="safety-sub">Microsoft's own</h3>{plain(microsoft, "Microsoft's own")}</>}
      <div className="sf-links">
        <button type="button" className="f-link" onClick={() => setPaths(!paths)}>{paths ? "Hide where each one is" : "Show where each one is"}</button>
        {startup.length > 0 && <button type="button" className="f-link" onClick={() => set({ startupApps: true })}>Choose what starts with Windows…</button>}
      </div>
    </>
  );
}

export function HostsPanel({ hosts, about }: { hosts: CheckupView["hosts"]; about: string }) {
  const none = !hosts.lines.length, odd = hosts.lines.some((h) => h.tone === "look" || h.tone === "bad");
  return (
    <>
      <p className="sf-say">{about} {none ? "Yours is Windows' own and does neither." : odd ? "" : "That's normal if you or an ad blocker added them."}</p>
      {!none && (
        <>
          <ul className="sf-list" aria-label="Lines in the hosts file">
            {hosts.lines.map((h, i) => (
              <li key={i} className="sf-row">
                <span className="sf-what">
                  <b>{(h.tone === "look" || h.tone === "bad") && <Mark bad={h.tone === "bad"} />}{h.names.join(", ")}</b>
                  <span className="faint">{h.says}{h.kind === "blocks" ? "" : `: ${h.to}`}</span>
                </span>
              </li>
            ))}
          </ul>
          <h3 className="safety-sub">Put it back to Windows' own</h3>
          <p className="faint sf-note">Rig never changes this file. To do it yourself:</p>
          <ol className="cc-steps">{HOSTS_STEPS.map((s) => <li key={s}>{s}</li>)}</ol>
        </>
      )}
    </>
  );
}

/** Where each browser keeps its list, since only the browser itself can remove an extension. */
const EXTENSIONS_AT: Record<string, string> = { Chrome: "the ⋮ menu, Extensions, Manage extensions", Edge: "the ⋯ menu, Extensions, Manage extensions", Firefox: "the ☰ menu, Extensions and themes" };

export function ExtensionsPanel({ list }: { list: Extension[] }) {
  if (!list.length) return <p className="sf-say">Your browsers have no extensions.</p>;
  const odd = list.filter((x) => x.flag), browsers = [...new Set(list.filter((x) => !x.flag).map((x) => x.browser))];
  const at = (b: string) => EXTENSIONS_AT[b] ?? "its menu, Extensions";
  return (
    <>
      {odd.length > 0 && (
        <ul className="sf-list" aria-label="Worth a look">
          {odd.map((x) => (
            <li key={`${x.browser}${x.id}`} className="sf-row">
              <span className="sf-what">
                <b><Mark />{x.name}</b>
                <span>{x.flag}. {x.browser}.</span>
                {x.can.length > 0 && <span className="faint">{x.can.join(". ")}.</span>}
                <span>To remove it: in {x.browser}, open {at(x.browser)}, find it there and choose Remove.</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {browsers.map((b) => (
        <div key={b}>
          <h3 className="safety-sub">{b}</h3>
          <ul className="sf-list" aria-label={`${b} extensions`}>
            {list.filter((x) => x.browser === b && !x.flag).map((x) => (
              <li key={x.id} className="sf-row"><span className="sf-what"><b>{x.name}</b><span className="faint">{[x.store ? "From the store" : "Not from the store", ...x.can].join(". ")}.</span></span></li>
            ))}
          </ul>
        </div>
      ))}
      <p className="faint sf-note">Rig reads each extension's own file, never your browser's settings.</p>
    </>
  );
}

export function PrivacyPanel({ privacy }: { privacy: NonNullable<CheckupView["privacy"]> }) {
  const now = Date.now();
  const part = (title: string, list: DeviceUse[]) => (
    <>
      <h3 className="safety-sub">{title}</h3>
      {list.length ? (
        <ul className="sf-pairs" aria-label={`Apps that used the ${title.toLowerCase()}`}>
          {list.map((u) => <li key={u.app}><b>{u.app}</b><span>{u.inUse ? "In use now" : u.lastUsedAt ? cap(dayAgo(u.lastUsedAt, now)) : "Used before"}</span></li>)}
        </ul>
      ) : <p className="faint sf-note">No app has used it.</p>}
    </>
  );
  return (
    <>
      {part("Camera", privacy.camera)}
      {part("Microphone", privacy.microphone)}
      <p className="faint sf-note">To block an app, open Windows Settings, Privacy &amp; security, then Camera or Microphone.</p>
    </>
  );
}
