// The memory page's memory test: the last result Windows logged as a chip, what to do after errors, and a button that
// sets Windows' own memory test for the next restart (or restarts now) on Rig's red card.
import { useCallback, useEffect, useState } from "react";
import { lastMemoryTest, MEMORY_FAILED_STEPS, MEMORY_TEST_WORDS, memoryCrashes, memoryTestChip, type HelperStep, type MemoryTestWhen, type PCEvent } from "@rig/core";
import { RecipeCard } from "../../components/change";
import { useActions, useApp } from "../../state";
import { ChangeDialog } from "../../components/ChangeDialog";

const step = (when: MemoryTestWhen): HelperStep => ({ kind: "native", op: { name: "memoryTest", when } });
const WHEN: { when: MemoryTestWhen; label: string }[] = [{ when: "nextRestart", label: "At the next restart" }, { when: "restartNow", label: "Restart now" }];

export function MemoryTest() {
  const { client } = useActions();
  const { pc } = useApp();
  const [events, setEvents] = useState<PCEvent[] | null>(null);
  const [set, setSet] = useState(false);
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState<MemoryTestWhen>("nextRestart");
  // Once the card has made the change, the choice of when is settled: the card stays as it is.
  const [made, setMade] = useState(false);
  const read = useCallback(() => {
    let live = true;
    client.events(pc.id).then((e) => live && setEvents(e), () => live && setEvents([]));
    client.bootDisk?.(pc.id).then((b) => live && setSet(b?.memoryTest === "set"), () => {});
    return () => { live = false; };
  }, [client, pc.id]);
  useEffect(read, [read]);
  // Its place is held while Windows' log is read, so what's under it doesn't move.
  const last = lastMemoryTest(events ?? []);
  const crashes = memoryCrashes(events ?? [], Date.now());
  const chip = last && memoryTestChip(last);
  const failed = last?.verdict === "failed";
  // The test leads only when something points at memory: recent memory crashes, or a test that found errors.
  const lead = crashes.length > 0 || failed;
  const canTest = client.caps.applyChanges && !!client.previewStep;
  const codes = [...new Set(crashes.map((c) => c.code))].slice(0, 2).join(", ");
  return (
    <section className="gm-memtest" aria-labelledby="gm-memtest-h">
      <div className="gm-head">
        <h3 id="gm-memtest-h" className="bu-h">Memory test</h3>
        {set ? <span className="chip info">Set for the next restart</span>
          : chip ? <span className={chip.tone === "ok" ? "chip ok" : "chip bad"}>{chip.text}</span>
          : <span className="chip info">{events ? "Not tested yet" : "Checking…"}</span>}
      </div>
      <p className="bu-note">
        {set ? "Windows' memory test runs the next time you restart, before Windows starts. It takes 15 to 30 minutes."
          : chip ? chip.line : "Windows has its own memory test. It runs once at a restart, before Windows starts, and changes nothing."}
      </p>
      {crashes.length > 0 && (
        <p className="gm-alert" role="note"><b>{crashes.length === 1 ? "A blue screen" : `${crashes.length} blue screens`} in the last month {crashes.length === 1 ? "points" : "point"} at memory</b> ({codes}). A memory test is the first check.</p>
      )}
      {failed && !set && (
        <ol className="gm-steps" aria-label="What to do next">
          {MEMORY_FAILED_STEPS.map((s) => <li key={s}>{s}</li>)}
        </ol>
      )}
      <div className="detail-actions">
        {canTest
          ? <button type="button" className={lead ? "btn primary sm" : "btn sm"} aria-haspopup="dialog" onClick={() => { setMade(false); setOpen(true); }}>{failed ? "Test again…" : "Test memory…"}</button>
          : <span className="faint">Testing memory works from the Rig app on {pc.name}.</span>}
      </div>
      {open && (
        <ChangeDialog label="Memory" title="Test memory" sub="Pick when. Windows tests memory once, before it starts, then starts as usual." onClose={() => setOpen(false)}>
          {!made && (
            <div className="seg gm-when" role="group" aria-label="When">
              {WHEN.map((w) => <button key={w.when} type="button" aria-pressed={when === w.when} onClick={() => setWhen(w.when)}>{w.label}</button>)}
            </div>
          )}
          <RecipeCard key={when} step={step(when)} title={when === "restartNow" ? MEMORY_TEST_WORDS.title.restartNow : MEMORY_TEST_WORDS.title.nextRestart}
            why={`You chose Test memory on the memory page${when === "restartNow" ? ", restarting now" : ""}.`} place={`On ${pc.name}`}
            onClose={() => setOpen(false)} onChanged={() => { setMade(true); read(); }} />
        </ChangeDialog>
      )}
    </section>
  );
}
