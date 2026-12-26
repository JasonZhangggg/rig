import { useCallback, useEffect, useState } from "react";
import { probeWhen, type ProbeStatus, type RecorderStatus } from "@rig/core";
import { useActions, useKeepChoice, useMachineWord } from "../../state";
import { useSends } from "../../components/CloseGuard";
import { SettingRow, SettingsGroup } from "./parts";
import { dateText } from "../../dateText";
import { recorderStore } from "../logs/Recorder";

const mb = (bytes: number) => (bytes >= 1 << 30 ? `${(bytes / (1 << 30)).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / (1 << 20)))} MB`);
const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} minute${m === 1 ? "" : "s"} ago` : dateText(new Date(t), { weekday: "short", hour: "numeric", minute: "2-digit" });
};

/** One line on what the background recorder is doing. */
function recorderLine(s: RecorderStatus | null): string {
  if (!s) return "Checking…";
  if (!s.service) return "Off. Without it, Rig keeps readings only while it's open. Turning this on asks Windows for permission.";
  if (s.service !== "running") return "Installed but not running. Turn it off and on again to restart it.";
  const size = s.bytes ? ` Its log takes ${mb(s.bytes)}${s.days ? ` for ${s.days} day${s.days === 1 ? "" : "s"}` : ""}, and days past 30 are deleted.` : "";
  return `On${s.lastT ? `, last wrote ${ago(s.lastT)}` : ""}.${size}`;
}

const when = (t: number) => dateText(new Date(t), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** What a custom log is, who asked for it and how it's doing, in one line. */
function probeLine(p: ProbeStatus): string {
  const who = `${p.by === "chat" ? "Asked for by Rig's chat" : "Set up by you"} on ${when(p.createdAt)}.`;
  const script = p.kind === "script" ? ` A ${p.shell === "cmd" ? "cmd" : "PowerShell"} script run ${p.admin ? "as admin" : "as you"}, approved${p.approvedAt ? ` ${when(p.approvedAt)}` : ""}${p.hash ? ` (fingerprint ${p.hash.slice(0, 8)})` : ""}.` : "";
  const state = p.state === "paused" ? " Paused." : p.state === "error" ? ` Not working: ${p.error ?? "it couldn't read"}.` : p.state === "waiting" ? " Waiting for its condition." : "";
  return `${who}${script} Reads ${probeWhen(p)} until ${when(p.expiresAt)}.${state}`;
}

/** The custom logs the recorder keeps for this account, each with a switch, and a way to turn one off for good. */
function CustomLogs({ status, refresh }: { status: RecorderStatus; refresh: () => void }) {
  const { host, client, toast } = useActions();
  const rec = host.recorder;
  const [busy, setBusy] = useState<string | null>(null);
  const list = status.probes?.list ?? [];
  if (!rec?.probes || !status.service || (!list.length && !status.probes?.problems?.length)) return null;
  const edit = async (id: string, op: "pause" | "resume" | "remove") => {
    if (busy) return;
    setBusy(id);
    try {
      await rec.probes!({ op, id });
      toast(op === "remove" ? "Turned off. What it wrote stays in Performance until the log's usual clean-up." : op === "pause" ? "Paused." : "Back on.");
      void client.refreshBackground?.();
    } catch (e) {
      toast(`Couldn't change that. ${e instanceof Error ? e.message : String(e)} Try again, and choose Yes if Windows asks for permission.`.replace(/\s+/g, " ").trim());
    } finally {
      setBusy(null);
      refresh();
    }
  };
  return (
    <SettingsGroup label="Custom logs">
      {list.map((p) => {
        const id = `custom-log-${p.id}`;
        return (
          <SettingRow key={p.id} id={id} title={p.label} body={probeLine(p)}>
            <button type="button" className="switch set-toggle" role="switch" aria-checked={p.state !== "paused"} aria-labelledby={id} aria-disabled={busy === p.id} onClick={() => void edit(p.id, p.state === "paused" ? "resume" : "pause")}><i /></button>
            <button type="button" className="btn ghost sm" disabled={busy === p.id} onClick={() => void edit(p.id, "remove")}>Remove</button>
          </SettingRow>
        );
      })}
      {status.probes?.problems?.map((x) => <p key={x} className="faint set-note">{x}</p>)}
    </SettingsGroup>
  );
}

/** What closing Rig's window does. Unanswered shows as off: closing quits after its question. */
function KeepWatching({ auto }: { auto: boolean | null }) {
  const { host, toast } = useActions();
  const keep = host.closing?.keep;
  const on = useKeepChoice(host) === "watch";
  const sends = useSends();
  if (!keep) return null;
  const able = keep.able();
  const flip = () => void keep.set(on ? "quit" : "watch").catch((e: unknown) => toast(`Couldn't change that. ${e instanceof Error ? e.message : ""} Try again.`.replace(/\s+/g, " ").trim()));
  const body = !able ? "Rig needs its admin rights to watch, so for now closing it quits. Restart Rig and choose Yes when Windows asks."
    : !on ? `Rig stays as a small icon by the clock and tells you about heat, crashes and failing drives.${sends} Off, closing Rig quits it.`
    : `Closing Rig leaves a small icon by the clock. Right-click it to pause or quit.${auto === false ? " To watch after a restart too, turn on Start Rig with Windows." : ""}${sends}`;
  return (
    <SettingRow id="app-keep" title="Keep watching when Rig is closed" body={body}>
      {on && <button type="button" className="btn ghost sm" onClick={() => void keep.quit()}>Quit Rig</button>}
      <button type="button" className="switch set-toggle" role="switch" aria-checked={on} aria-labelledby="app-keep" onClick={flip}><i /></button>
    </SettingRow>
  );
}

export function AppSection() {
  const word = useMachineWord();
  const { host, toast } = useActions();
  const auto = host.autostart!;
  const watches = useKeepChoice(host) === "watch";
  const rec = host.recorder;
  const [on, setOn] = useState<boolean | null>(null);
  const [status, setStatus] = useState<RecorderStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    let live = true;
    auto.get().then((v) => live && setOn(v)).catch(() => live && setOn(false));
    return () => { live = false; };
  }, [auto]);

  const refresh = useCallback(() => rec?.status().then(setStatus, () => setStatus({ supported: false })), [rec]);
  useEffect(() => { void refresh(); }, [refresh]);

  const [starting, setStarting] = useState(false);
  const flip = async () => {
    if (on == null || starting) return;
    const next = !on;
    setOn(next);
    setStarting(true);
    try { await auto.set(next); } catch (e) {
      setOn(!next);
      toast(`Couldn't change that. ${e instanceof Error ? e.message : ""} Try again, and choose Yes if Windows asks for permission.`.replace(/\s+/g, " ").trim());
    } finally {
      setStarting(false);
    }
  };

  const recording = !!status?.service;
  const flipRecorder = async () => {
    if (!rec || busy) return;
    setAsking(false);
    setBusy(true);
    try {
      await rec.set(!recording);
      toast(recording ? "The background log is off, and what it wrote is deleted." : "The background log is on.");
    } catch (e) {
      toast(`Couldn't change that. ${e instanceof Error ? e.message : String(e)} Try again, and choose Yes if Windows asks for permission.`.replace(/\s+/g, " ").trim());
    } finally {
      setBusy(false);
      void refresh();
      // The cards on Logs and the sidebar read it too.
      recorderStore(rec).read();
    }
  };

  return (
    <>
      <SettingsGroup>
        <SettingRow id="app-autostart" title="Start Rig with Windows" body={`${watches ? "When you sign in to Windows, Rig starts as its icon by the clock, with no window." : "Rig opens when you sign in to Windows."}${starting ? " Waiting for Windows…" : ""}`}>
          {/* Until Windows answers, the switch claims neither state: it shows as loading, not as Off. */}
          <button type="button" className="switch set-toggle" role="switch" aria-checked={on ?? undefined} aria-busy={on == null || undefined} aria-labelledby="app-autostart" aria-disabled={on == null || starting} onClick={flip}><i /></button>
        </SettingRow>
        <KeepWatching auto={on} />
        {rec && status?.supported && (
          <SettingRow id="app-recorder" title="Background log" body={`Writes down temperatures, crashes and restarts every 30 seconds while Rig is closed, so Performance and Problems can show what happened. It stays on this ${word} and changes nothing.${recording ? " Turning it off deletes what it wrote." : ""} ${busy ? "Waiting for Windows…" : recorderLine(status)}`}>
            <button type="button" className="switch set-toggle" role="switch" aria-checked={recording} aria-labelledby="app-recorder" aria-disabled={busy} onClick={() => { if (busy) return; if (recording) setAsking(true); else void flipRecorder(); }}><i /></button>
          </SettingRow>
        )}
        {asking && (
          <div className="set-danger" role="group" aria-labelledby="rec-off-h">
            <b id="rec-off-h">Turn off the background log?</b>
            <p>This deletes everything it wrote on this {word} while Rig was closed. You can't undo this.</p>
            <div className="set-actions">
              <button type="button" className="btn ghost sm" onClick={() => setAsking(false)} autoFocus>Keep it on</button>
              <button type="button" className="btn sm danger" onClick={() => void flipRecorder()}>Turn off and delete</button>
            </div>
          </div>
        )}
      </SettingsGroup>
      {rec && status?.supported && <CustomLogs status={status} refresh={() => void refresh()} />}
    </>
  );
}
