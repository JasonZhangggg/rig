// Check for problems, on the Safety tab: "Do I have a virus?", "pop-ups keep appearing", "my browser opens weird sites".
// One verdict with a dot, then six tiles (virus protection, what Defender found before, what starts by itself, the
// hosts file, browser extensions, camera and microphone), each with its state in a few words. A tile opens its list
// under the tiles (packages/core/src/checkup.ts).
//
// One thing to do, on Rig's usual card: Scan now, a quick scan Rig waits for or a full scan Defender runs in the
// background (the native op `defenderScan`); it only looks, so there's nothing to undo. Rig never writes the hosts
// file, so putting it back is steps for the person. Read only in the Rig app on the PC itself, when the tab opens and
// again after a scan.

import { useEffect, useRef, useState } from "react";
import {
  AUTORUN_KIND_WORDS, dayAgo, goneTaskStep, HOSTS_STEPS, SCAN_WORDS,
  type Autorun, type CheckupTile, type CheckupView, type DeviceUse, type Extension, type HelperStep, type PreviewReply, type ScanKind, type StepOutcome, type Threat, type Tone,
} from "@rig/core";
import { RecipeCard, StepCard } from "../../components/change";
import { ReadFailed, readValue, useRead } from "../../reads";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";
import { useKept } from "../../nav";
import { OpenButton, OpenCard, useHeld } from "../../components/InPlace";
import { Loading } from "../../components/Loading";

type TileId = CheckupTile["id"];

const CHECKS = ["Virus protection", "Found before", "Starts by itself", "Hosts file", "Browser extensions", "Camera and microphone"];

/** Each tone's class, written out in full so the stylesheet check sees each one. */
const toneClass: Record<Tone, string> = { ok: "ck-tone is-ok", look: "ck-tone is-look", bad: "ck-tone is-bad", quiet: "ck-tone is-quiet" };
const toneWord: Record<Tone, string> = { ok: "Fine:", look: "Worth a look:", bad: "A problem:", quiet: "Not read:" };

/** The check-up, for its section and for the tab's title. Off where it can't be read. */
export function useCheckup() {
  const { client } = useActions();
  const here = useHere();
  return useRead<CheckupView>("securityCheckup", here && client.securityCheckup && ((id) => client.securityCheckup!(id)));
}

export function Checkup() {
  const read = useCheckup();
  const v = readValue(read);
  // The first tile that needs a look opens by itself, once; from the first draw, so the page is its full height at once.
  const first = useRef<TileId | null>();
  if (v && first.current === undefined) first.current = (v.tiles.find((t) => t.tone === "bad") ?? v.tiles.find((t) => t.tone === "look"))?.id ?? null;
  const [picked, setOpen] = useKept<TileId | null | undefined>("checkup.open", undefined);
  const open = picked === undefined ? first.current ?? null : picked;
  if (read.state === "off") return null;
  const head = <h2 id="ck-h" className="mt-h">Check for problems</h2>;
  if (!v) {
    return (
      <section className="ck" aria-labelledby="ck-h" aria-busy={read.checking}>
        {head}
        {read.state === "reading" && <Loading className="ck-line">Checking Defender, what starts by itself, the hosts file and your browsers…</Loading>}
        {/* What it checks is known before the answers are, so the tiles hold their place. */}
        {read.state === "reading" && (
          <ul className="ck-tiles" aria-hidden="true">
            {CHECKS.map((label) => <li key={label}><span className="ck-tile"><span className="ck-tone is-quiet" /><span className="ck-tile-label">{label}</span><span className="ck-tile-value">…</span></span></li>)}
          </ul>
        )}
        <ReadFailed read={read} what="these" />
      </section>
    );
  }
  return (
    <section className="ck" aria-labelledby="ck-h">
      {head}
      <ReadFailed read={read} what="these" />
      <p className={`ck-verdict is-${v.verdict.tone}`}>{v.verdict.head}</p>
      {v.verdict.line && <p className="ck-line">{v.verdict.line}</p>}
      <ul className="ck-tiles" aria-label="What Rig checked">
        {v.tiles.map((t) => (
          <li key={t.id}>
            <button type="button" className="ck-tile" data-tone={t.tone} aria-pressed={open === t.id} aria-controls="ck-panel" onClick={() => setOpen(open === t.id ? null : t.id)}>
              <span className={toneClass[t.tone]} aria-label={toneWord[t.tone]} role="img" />
              <span className="ck-tile-label">{t.label}</span>
              <span className="ck-tile-value">{t.value}</span>
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <div id="ck-panel" className="ck-panel" role="region" aria-label={v.tiles.find((t) => t.id === open)?.label}>
          {open === "defender" && <DefenderPanel v={v} onScanned={read.again} />}
          {open === "threats" && <ThreatsPanel threats={v.threats} />}
          {open === "autoruns" && <AutorunsPanel list={v.autoruns} onChanged={read.again} />}
          {open === "hosts" && <HostsPanel v={v} />}
          {open === "extensions" && <ExtensionsPanel list={v.extensions} />}
          {open === "privacy" && <PrivacyPanel v={v} />}
        </div>
      )}
      <p className="faint ck-note">Rig only reads these. A scan only looks; Defender deals with what it finds.</p>
    </section>
  );
}

function DefenderPanel({ v, onScanned }: { v: CheckupView; onScanned: () => void }) {
  const [scan, setScan] = useState<ScanKind | null>(null);
  const now = Date.now();
  const d = v.defender;
  const facts: [string, string][] = [
    ["Real-time protection", d.state === "on" ? "On" : d.state === "off" ? "Off" : d.state === "passive" ? "Another antivirus is in charge" : "Not read"],
    ["Last quick scan", d.quickScanAt ? cap(dayAgo(d.quickScanAt, now)) : "Never"],
    ["Last full scan", d.fullScanAt ? cap(dayAgo(d.fullScanAt, now)) : "Never"],
  ];
  return (
    <>
      <dl className="ck-facts">
        {facts.map(([k, val]) => <div key={k}><dt>{k}</dt><dd>{val}</dd></div>)}
      </dl>
      {d.state === "off" && <p className="ck-line">Turn it back on in Windows Security, Virus &amp; threat protection, Manage settings.</p>}
      <div className="ck-acts">
        {(["quick", "full"] as const).map((k) => <OpenButton key={k} id="ck-scan" className={k === "quick" && !scan ? "btn primary sm" : "btn sm"} open={scan === k} onToggle={() => setScan(scan === k ? null : k)}>{SCAN_WORDS[k].button}…</OpenButton>)}
        <span className="faint">Quick takes a few minutes. Full checks every file and takes an hour or more.</span>
      </div>
      {scan && <OpenCard id="ck-scan"><ScanCard key={scan} scan={scan} onClose={() => setScan(null)} onDone={onScanned} /></OpenCard>}
    </>
  );
}

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

function ThreatsPanel({ threats }: { threats: Threat[] | null }) {
  const now = Date.now();
  if (!threats) return <p className="faint ck-line">Rig couldn't read what Defender found before.</p>;
  if (!threats.length) return <p className="ck-none"><span className="ck-tone is-ok" aria-hidden="true" />Defender hasn't found anything on this PC.</p>;
  return (
    <ul className="ck-list" aria-label="What Defender found, newest first">
      {threats.map((t) => (
        <li key={`${t.name}${t.at}`} className="ck-item">
          <span className={toneClass[t.tone]} aria-label={toneWord[t.tone]} role="img" />
          <span className="ck-main">
            <b>{t.name}</b>
            <span className="ck-sub">{t.did}{t.at ? ` · ${dayAgo(t.at, now)}` : ""} · {t.severity} risk</span>
            {t.where && <span className="ck-path faint">{t.where}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function AutorunsPanel({ list, onChanged }: { list: Autorun[] | null; onChanged: () => void }) {
  const { client } = useActions();
  const can = !!client.previewStep && !!client.applyStep && client.caps.applyChanges;
  const [all, setAll] = useState(false);
  const [off, setOff] = useState<string | null>(null);
  const keyOf = (a: Autorun) => `${a.kind}${a.name}${a.path}`;
  // A task turned off isn't in the list any more: its row stays while its card is open, for Undo.
  const shown = useHeld((list ?? []).filter((a) => all || !a.microsoft || a.flag), keyOf, off);
  if (!list) return <p className="faint ck-line">Rig couldn't read what starts by itself.</p>;
  const microsoft = list.filter((a) => a.microsoft && !a.flag).length;
  return (
    <>
      <ul className="ck-list" aria-label="Starts by itself, what to look at first">
        {shown.map((a) => {
          const key = keyOf(a), step = can ? goneTaskStep(a) : null;
          return (
          <li key={key} className="ck-item">
            <span className={toneClass[a.flag ? "look" : "ok"]} aria-label={a.flag ? toneWord.look : toneWord.ok} role="img" />
            <span className="ck-main">
              <b>{a.name}</b>
              <span className="ck-sub">{AUTORUN_KIND_WORDS[a.kind]}{a.scope === "you" ? ", for you" : ""} · {a.own ?? (a.gone ? "Its program isn't on this PC any more, so it does nothing" : a.signer ? `Signed by ${a.signer}` : "No valid signature")}</span>
              {a.path && <span className="ck-path faint">{a.path}</span>}
            </span>
            {step ? <OpenButton id="ck-task" open={off === key} label={`Turn off ${a.name}`} onToggle={() => setOff(off === key ? null : key)}>Turn it off…</OpenButton>
              : a.flag && <span className="chip warn">{a.flag}</span>}
            {step && off === key && (
              <OpenCard id="ck-task" className="ck-card"><RecipeCard step={step} title={`Turned off ${a.name}`} why="Its program isn't on the PC any more. You chose it from Check for problems on the Safety tab." onClose={() => setOff(null)} onChanged={onChanged} /></OpenCard>
            )}
          </li>
          );
        })}
      </ul>
      {microsoft > 0 && <button type="button" className="f-link ck-more" onClick={() => setAll(!all)}>{all ? "Hide Microsoft's" : `Show Microsoft's (${microsoft})`}</button>}
      <p className="faint ck-line">To stop one starting, open Task Manager's Startup apps, or ask Rig.</p>
    </>
  );
}

function HostsPanel({ v }: { v: CheckupView }) {
  if (v.hosts.state === "unread") return <p className="faint ck-line">Rig couldn't read the hosts file.</p>;
  if (v.hosts.state === "default") return <p className="ck-none"><span className="ck-tone is-ok" aria-hidden="true" />Windows' own: it sends no site anywhere else.</p>;
  return (
    <>
      <ul className="ck-list" aria-label="Lines in the hosts file">
        {v.hosts.lines.map((h, i) => (
          <li key={i} className="ck-item">
            <span className={toneClass[h.tone]} aria-label={toneWord[h.tone]} role="img" />
            <span className="ck-main">
              <b className="ck-host">{h.names.join(", ")} <span aria-hidden="true">→</span><span className="sr-only">goes to</span> {h.to}</b>
              <span className="ck-sub">{h.says}</span>
            </span>
          </li>
        ))}
      </ul>
      <details className="ck-steps">
        <summary>Put it back to Windows' own</summary>
        <p className="faint ck-line">Rig never changes the hosts file. To put it back yourself:</p>
        <ol className="cc-steps">{HOSTS_STEPS.map((s) => <li key={s}>{s}</li>)}</ol>
      </details>
    </>
  );
}

function ExtensionsPanel({ list }: { list: Extension[] | null }) {
  if (!list) return <p className="faint ck-line">Rig couldn't read your browsers' extensions.</p>;
  if (!list.length) return <p className="ck-none"><span className="ck-tone is-ok" aria-hidden="true" />No browser extensions.</p>;
  const browsers = [...new Set(list.map((x) => x.browser))];
  return (
    <>
      {browsers.map((b) => (
        <div key={b} className="ck-browser">
          <h3 className="ck-h3">{b}</h3>
          <ul className="ck-list" aria-label={`${b} extensions`}>
            {list.filter((x) => x.browser === b).map((x) => (
              <li key={x.id} className="ck-item">
                <span className={toneClass[x.flag ? "look" : "ok"]} aria-label={x.flag ? toneWord.look : toneWord.ok} role="img" />
                <span className="ck-main">
                  <b>{x.name}</b>
                  <span className="ck-sub">{x.store ? "From the store" : "Not from the store"}{x.version ? ` · ${x.version}` : ""}</span>
                  {x.can.length > 0 && <span className="ck-cans">{x.can.map((c) => <span key={c} className="ck-can">{c}</span>)}</span>}
                </span>
                {x.flag && <span className="chip warn">{x.flag}</span>}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="faint ck-line">To remove one, open the browser's Extensions page. Rig reads each extension's own file, never your browser's settings.</p>
    </>
  );
}

function PrivacyPanel({ v }: { v: CheckupView }) {
  if (!v.privacy) return <p className="faint ck-line">Rig couldn't read which apps used the camera and microphone.</p>;
  const now = Date.now();
  const col = (title: string, list: DeviceUse[]) => (
    <div className="ck-col">
      <h3 className="ck-h3">{title}</h3>
      {list.length ? (
        <ul className="ck-list" aria-label={`Apps that used the ${title.toLowerCase()}`}>
          {list.map((u) => (
            <li key={u.app} className="ck-item">
              <span className={toneClass[u.inUse ? "look" : "quiet"]} aria-label={u.inUse ? "In use now:" : "Used:"} role="img" />
              <span className="ck-main"><b>{u.app}</b><span className="ck-sub">{u.inUse ? "In use now" : u.lastUsedAt ? cap(dayAgo(u.lastUsedAt, now)) : "Used before"}</span></span>
            </li>
          ))}
        </ul>
      ) : <p className="faint ck-line">No app has used it.</p>}
    </div>
  );
  return (
    <>
      <div className="ck-cols">{col("Camera", v.privacy.camera)}{col("Microphone", v.privacy.microphone)}</div>
      <p className="faint ck-line">To block an app, open Settings, Privacy &amp; security, Camera or Microphone.</p>
    </>
  );
}

/** Rig's card for a scan: it reads Defender's last scan as it opens, then waits for the person. */
function ScanCard({ scan, onClose, onDone }: { scan: ScanKind; onClose: () => void; onDone: () => void }) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const step: HelperStep = { kind: "native", op: { name: "defenderScan", scan } };
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const look = () => run("read Defender", async () => { setOutcome(null); setPreview(await client.previewStep!(pc.id, step, false)); });
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void look(); } });
  return (
    <div className="ck-card">
      <StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
        onRead={look}
        onApply={() => run("scan", async () => {
          if (preview?.outcome !== "ready" || !client.applyStep) return;
          setOutcome({ apply: await client.applyStep(pc.id, preview.nonce, { title: SCAN_WORDS[scan].done, by: "you", why: "You chose to scan from the Safety tab's check-up." }) });
          await refreshChanges();
          onDone();
        })}
        onUndo={() => {}}
        onDecline={onClose}
        onSteps={onClose} />
    </div>
  );
}
