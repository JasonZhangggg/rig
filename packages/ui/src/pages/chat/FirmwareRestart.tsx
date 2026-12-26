import { useEffect, useState } from "react";
import { dateText } from "../../dateText";
import { RECOVERY_WORDS, RESTART_WORDS, restartChecked, type ChatMessage, type RestartState } from "@rig/core";
import { ChangeList, nativeParts } from "../../components/change";
import { openDetail } from "../../components/DetailSheet";
import { BIOS_TAB, RECOVERY_TAB, useActions, useAppSelector, useStillPC } from "../../state";

/** What differs between the restart into firmware setup and the one into Windows' recovery options. */
const KINDS = {
  firmware: { part: nativeParts.restartToFirmware, op: { name: "restartToFirmware" } as const, into: "BIOS setup", next: "BIOS setup opens next.", tier: RESTART_WORDS.tier },
  // Both parts take no field of the op but its name, so the recovery part is read through the firmware part's type.
  recovery: { part: nativeParts.restartToRecovery as unknown as typeof nativeParts.restartToFirmware, op: { name: "restartToRecovery" } as unknown as { readonly name: "restartToFirmware" }, into: "recovery options", next: "Windows' recovery options open next.", tier: RECOVERY_WORDS.tier },
} as const;
type RestartKind = keyof typeof KINDS;
const SECONDS = 60;
/** Long after the minute ran out, the card says when the restart was set, not that it's happening, as in a chat opened again days later. */
const OVER_MS = 10 * 60e3;

function useSecondsLeft(at: string | undefined, on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on, at]);
  return at ? Math.min(SECONDS, Math.max(0, SECONDS - Math.floor((now - Date.parse(at)) / 1000))) : SECONDS;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** "Do steps 1 and 2 first.": what comes before the step done in firmware setup. */
const first = (step: number) => (step === 2 ? "Do step 1 first." : step === 3 ? "Do steps 1 and 2 first." : `Do steps 1 to ${step - 1} first.`);

/**
 * The app's own button under firmware setup steps, or at the one step done there (`step`) when steps before it come
 * first. It takes nothing from the chat: Rig reads first, Windows asks, and the restart waits a minute with Cancel.
 */
export function FirmwareRestart({ m, step }: { m: ChatMessage; step?: number }) {
  return <RestartCard r={m.restart ?? {}} id={m.id} step={step} offer={(name) => step && step > 1 ? `${first(step)} Then Rig can restart ${name} into BIOS setup.` : `Rig can restart ${name} into BIOS setup for you.`} button="Restart into BIOS…" />;
}

/**
 * The same restart on the board's BIOS tab, where the person already looks at the BIOS: no chat needed. `main`: it's
 * the tab's one main action, because no setting is off, so its button is the filled one.
 */
export function BiosRestart({ main = false, say }: { main?: boolean; /** Its line beside the button, where the page has said already what setup is for. */ say?: (name: string) => string }) {
  const r = useAppSelector((c) => c.data.biosRestart, Object.is);
  const changes = useAppSelector((c) => c.data.changes, Object.is);
  // What Rig read after the last restart into setup, until a new one is set here.
  const last = r.outcome ? null : restartChecked(changes);
  return (
    <section className="bios-restart" aria-label="Restart into BIOS">
      {last && <AfterRestart at={last.at} says={last.says} />}
      <RestartCard r={r} id={BIOS_TAB} offer={say ?? ((name) => `BIOS settings are changed in its setup screen. Rig can restart ${name} into it for you.`)} button="Restart into BIOS…" main={main} />
    </section>
  );
}

/** Why the restart was refused: drive encryption on or not known. The card then points to where the recovery key is checked. */
const aboutEncryption = (why: string) => /drive encryption/i.test(why);

/** What the helper read after the restart, against the reads it kept before: what changed and what didn't. */
function AfterRestart({ at, says }: { at: string; says: string }) {
  const t = Date.parse(at);
  return (
    <div className="cc-facts restart-after" role="status">
      <p className="cc-note"><b>After the restart into setup on {dateText(t, { month: "short", day: "numeric" })}</b></p>
      <p className="cc-note">{says}</p>
    </div>
  );
}

/**
 * The Safety tab's restart into Windows' recovery options: the same card, the restartToRecovery op. Kept in the app
 * (`recoveryRestart`), so leaving the tab keeps its countdown and Cancel.
 */
export function RecoveryRestart() {
  const r = useAppSelector((c) => c.data.recoveryRestart, Object.is);
  return <RestartCard kind="recovery" r={r} id={RECOVERY_TAB} offer={(name) => `Rig can restart ${name} into Windows' recovery options for you. ${RECOVERY_WORDS.when}`} button={`${RECOVERY_WORDS.button}…`} />;
}

/** A restart into recovery options that's set, or was cancelled, a moment ago: the Safety tab keeps its countdown in sight. */
export function useRestartSet(): "set" | "cancelled" | null {
  const r = useAppSelector((c) => c.data.recoveryRestart, Object.is);
  if (r.outcome?.apply.outcome !== "applied" || !r.at || Date.now() - Date.parse(r.at) > OVER_MS) return null;
  return r.outcome.undo?.outcome === "undone" ? "cancelled" : "set";
}

/** `step`: the card sits at the one step done in firmware setup, inside the list of steps. */
function RestartCard({ r, id, offer, button, main = false, step, kind = "firmware" }: { r: RestartState; id: string; offer: (name: string) => string; button: string; main?: boolean; step?: number; kind?: RestartKind }) {
  const { part, op, into, next, tier } = KINDS[kind];
  const { client, firmwareRestart, go } = useActions();
  const pc = useStillPC();
  const changes = useAppSelector((c) => c.data.changes, Object.is);
  const [busy, setBusy] = useState(false);
  const [ticked, setTicked] = useState(false);
  const a = r.outcome?.apply;
  const set = a?.outcome === "applied" && r.outcome?.undo?.outcome !== "undone";
  // Once Rig has checked after the restart, or long after the minute, the card says what happened, not that it's happening.
  const checked = set && a?.outcome === "applied" && kind === "firmware" ? restartChecked(changes, a.undo.id) : null;
  const over = set && !!r.at && (!!checked || Date.now() - Date.parse(r.at) > OVER_MS);
  const left = useSecondsLeft(r.at, set && !over);
  if (!client.caps.applyChanges) return null;
  const act = (what: Parameters<typeof firmwareRestart>[1]) => { setBusy(true); void firmwareRestart(id, what).finally(() => setBusy(false)); };

  if (!r.preview) {
    return (
      <div className={`proposal-foot restart-offer${step ? " in-step" : ""}`}>
        <span className="faint">{offer(pc.name)}</span>
        <button className={main ? "btn primary sm" : "btn sm"} type="button" disabled={busy} onClick={() => act("read")}>{busy ? "Checking…" : button}</button>
      </div>
    );
  }
  if (r.preview.outcome === "refused") {
    const why = r.preview.verdict.refused;
    return (
      <div className="proposal restart-card">
        <div className="proposal-head"><h3>{part.title(op)}</h3><span className="state-word">Nothing changed</span></div>
        <div className="cc-facts"><p className="cc-refused">{why}</p></div>
        {aboutEncryption(why) && (
          <div className="proposal-foot">
            <span className="faint">Rig never reads the key itself.</span>
            <button className="btn sm" type="button" onClick={() => { openDetail("safety", "encryption"); go("safety"); }}>Check your recovery key</button>
            <button className="f-link" type="button" disabled={busy} onClick={() => act("read")}>Check again</button>
          </div>
        )}
      </div>
    );
  }
  const ready = r.preview;
  const red = part.red!(op);
  const tick = part.confirm!(op, ready.read);

  if (over) {
    const t = Date.parse(r.at!);
    return (
      <div className="proposal restart-card">
        <div className="proposal-head"><h3>{part.title(op)}</h3><span className="state-word ok">{checked ? "Checked after the restart" : "Restart set"}</span></div>
        <div className="cc-facts">
          <p className="cc-note" role="status">Rig set {pc.name} to restart into {into} on {dateText(t, { month: "short", day: "numeric" })} at {dateText(t, { hour: "numeric", minute: "2-digit" })}.</p>
          {checked && <p className="cc-note">{checked.says}</p>}
        </div>
      </div>
    );
  }
  if (a?.outcome === "applied") {
    const undo = r.outcome?.undo;
    return (
      <div className="proposal restart-card">
        <div className="proposal-head"><h3>{part.title(op)}</h3>{undo?.outcome === "undone" ? <span className="state-word">Cancelled</span> : <span className="state-word bad">Restarting</span>}</div>
        <div className="cc-facts">
          {undo?.outcome === "undone" ? (
            <p className="cc-note" role="status">Restart cancelled. {pc.name} starts Windows as usual next time.</p>
          ) : (
            <p className="cc-refused" role="timer" aria-live="off">{left > 0 ? `Restarting in ${clock(left)}. Save your work now.` : "Restarting now."} {next}</p>
          )}
          {undo && undo.outcome !== "undone" && <p className="cc-note cc-no" role="alert">Windows didn't stop the restart{undo.outcome === "failed" ? `: ${undo.error}` : "."}</p>}
        </div>
        {undo?.outcome !== "undone" && left > 0 && (
          <div className="proposal-foot">
            <span className="faint">{red.undo}</span>
            <button className="btn primary sm" type="button" disabled={busy} onClick={() => act("cancel")}>{busy ? "Cancelling…" : "Cancel restart"}</button>
          </div>
        )}
      </div>
    );
  }

  const note = !a ? null
    : a.outcome === "declined" ? "Windows' permission prompt was closed, so nothing was set."
    : a.outcome === "refused" ? `Nothing was set. ${a.verdict.refused}`
    : a.outcome === "limit" ? `Nothing was set. Rig makes only a few bigger changes a day on ${pc.name}, and it has had today's.`
    : a.outcome === "rolledBack" ? `Nothing was set.${a.error ? ` ${a.error}` : ""}`
    : "Nothing was set. Check again.";
  return (
    <div className="proposal restart-card">
      <div className="proposal-head"><h3>{part.title(op)}</h3><span className="state-word bad">{red.words?.chip}</span></div>
      <div className="cc-first" role="note"><b>{red.words?.head}</b></div>
      <ChangeList changes={part.changes(op, ready.read)} />
      <div className="cc-facts">
        <p className="cc-note">{tier} Windows asks for permission first.</p>
        {part.more?.(op, ready.read, pc.name)}
        {note && <p className="cc-note" role="status">{note}</p>}
      </div>
      {tick && <label className="cc-confirm"><input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} disabled={busy} /> {tick}</label>}
      <div className="proposal-foot">
        <span className="faint">Nothing happens until you press Restart.</span>
        <button className="f-link" type="button" disabled={busy} onClick={() => act("reset")}>Not now</button>
        {a && a.outcome !== "declined"
          ? <button className="btn sm" type="button" disabled={busy} onClick={() => act("read")}>Check again</button>
          : <button className="btn danger sm" type="button" disabled={busy || (!!tick && !ticked)} onClick={() => act("apply")}>{busy ? "Waiting for Windows…" : "Restart in 1 minute"}</button>}
      </div>
    </div>
  );
}
