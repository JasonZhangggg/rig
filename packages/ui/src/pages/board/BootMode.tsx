// The board's BIOS tab: how Windows starts (UEFI or legacy), as a three-step track to Secure Boot and Windows 11. When
// Windows starts the older way from an MBR disk, Rig converts the disk to GPT on its red card, and gives the BIOS
// steps for the rest with the board manual's page.
import { useCallback, useEffect, useState } from "react";
import { bootDiskLine, bootState, UEFI_MANUAL_WORDS, UEFI_STEPS, type BootDiskRead, type BootState, type HelperStep } from "@rig/core";
import { RecipeCard } from "../../components/change";
import { PageLink } from "../../manuals/manualFacts";
import { useActions, useApp, useMachineWord } from "../../state";
import { ChangeDialog } from "../WindowsSettings";

/** The board manual's page for the boot mode setting, by the setting's own words, likeliest first. */
function useUefiPage(): { manualId: string; page: number } | null {
  const { client } = useActions();
  const { pc } = useApp();
  const [found, setFound] = useState<{ manualId: string; page: number } | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const words of UEFI_MANUAL_WORDS) {
        const hits = await client.searchManuals(pc.id, words, { limit: 3 }).catch(() => []);
        const hit = hits.find((h) => h.part === "motherboard");
        if (hit) { if (live) setFound({ manualId: hit.manualId, page: hit.page }); return; }
      }
    })();
    return () => { live = false; };
  }, [client, pc.id]);
  return found;
}

type Mark = "is-done" | "is-now" | "is-bad" | "is-next";
/** Each state's three steps: the disk, the BIOS, Secure Boot. Written out, as the stylesheet check reads them. */
const TRACK: Record<Exclude<BootState, "unknown">, [Mark, Mark, Mark]> = {
  ready: ["is-done", "is-done", "is-next"],
  convert: ["is-now", "is-next", "is-next"],
  blocked: ["is-bad", "is-next", "is-next"],
  switch: ["is-done", "is-now", "is-next"],
};

export function BootMode() {
  const { client, ask } = useActions();
  const { pc } = useApp();
  const word = useMachineWord();
  const [read, setRead] = useState<BootDiskRead | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const page = useUefiPage();
  const load = useCallback(() => {
    let live = true;
    if (!client.bootDisk) { setRead(null); return; }
    client.bootDisk(pc.id).then((r) => live && setRead(r), () => live && setRead(null));
    return () => { live = false; };
  }, [client, pc.id]);
  useEffect(load, [load]);
  const state = bootState(read);
  if (read === undefined || state === "unknown") return null;
  const disk = read!.disk!;
  const legacy = read!.bootMode === "legacy";
  const step: HelperStep = { kind: "native", op: { name: "convertToGpt", disk: disk.number, serial: disk.serial } };
  const sealed = read!.encryption === "on" || read!.encryption === "not known";
  const canApply = client.caps.applyChanges && !!client.previewStep;
  const [m1, m2, track3] = TRACK[state];
  const m3: Mark = state === "ready" && read!.secureBoot === "on" ? "is-done" : track3;
  return (
    <section className="gm-boot" aria-labelledby="gm-boot-h">
      <div className="gm-head">
        <h3 id="gm-boot-h" className="bu-h">Boot mode</h3>
        {legacy ? <span className="chip warn">Legacy BIOS (CSM)</span> : <span className="chip ok">UEFI</span>}
        <span className="chip info no-dot">{disk.style.toUpperCase()} disk</span>
      </div>
      <p className="bu-note">{bootDiskLine(state, word)}</p>
      <ol className="gm-track" aria-label="Steps to Secure Boot and Windows 11">
        <li className={m1}><b>Disk to GPT</b><span>{state === "convert" || state === "blocked" ? `Disk ${disk.number}${disk.name ? `, ${disk.name}` : ""}: MBR` : "GPT"}</span><span className="faint">Rig, with Windows' converter</span></li>
        <li className={m2}><b>BIOS to UEFI</b><span>{legacy ? "Legacy now" : "UEFI"}</span><span className="faint">You, in the BIOS</span></li>
        <li className={m3}><b>Secure Boot on</b><span>{legacy ? "After UEFI" : read!.secureBoot === "on" ? "On" : "Off now"}</span><span className="faint">You, in the BIOS</span></li>
      </ol>
      {state === "convert" && (
        <>
          {read!.gptCheck
            ? <p className="gm-check is-ok"><b>{read!.gptCheck.says}</b> Nothing is erased: files, apps and Windows stay.</p>
            : <p className="gm-check"><b>Rig checks the disk with Windows' own converter before it changes anything.</b> Nothing is erased.</p>}
          {sealed && <p className="gm-alert" role="note"><b>Drive encryption (BitLocker) is on or not known.</b> Suspend it first, and have your recovery key ready: Rig won't convert while it's on.</p>}
          <div className="detail-actions">
            {canApply
              ? <button type="button" className="btn sm" aria-haspopup="dialog" onClick={() => setOpen(true)}>Convert to GPT…</button>
              : <span className="faint">Converting works from the Rig app on {pc.name}.</span>}
            <button type="button" className="f-link" onClick={() => ask(`Windows on my ${word} starts in legacy BIOS mode from an MBR disk. Should I convert it to GPT and switch to UEFI for Secure Boot and Windows 11? What's the risk?`, { fresh: true })}>Ask about it</button>
          </div>
        </>
      )}
      {state === "blocked" && (
        <>
          <p className="gm-check is-bad"><b>{read!.gptCheck!.says}</b></p>
          <div className="detail-actions">
            <button type="button" className="btn sm" onClick={() => ask(`Windows' check says my system disk can't be converted to GPT: "${read!.gptCheck!.says}" How do I get my ${word} to UEFI for Secure Boot and Windows 11?`, { fresh: true })}>Ask what to do</button>
          </div>
        </>
      )}
      {(state === "convert" || state === "switch") && (
        <div className="gm-after">
          <h4 className="gm-sub">{state === "switch" ? "Next: switch the BIOS to UEFI" : "Right after converting: switch the BIOS to UEFI"}</h4>
          <ol className="gm-steps">{UEFI_STEPS.map((s) => <li key={s}>{s}</li>)}</ol>
          <p className="bu-note">
            {page ? <>Your board's manual shows it: <PageLink manualId={page.manualId} page={page.page} />. </> : null}
            {legacy && "Windows started the older way, so it can't open the BIOS for you: press the key as the PC starts."}
          </p>
          {state === "switch" && (
            <div className="detail-actions">
              <button type="button" className="btn primary sm" onClick={() => ask(`I converted my system disk to GPT. Give me the exact steps on my board to switch the BIOS to UEFI (CSM off) and then turn on Secure Boot.`, { fresh: true })}>Show me how on my board</button>
            </div>
          )}
        </div>
      )}
      {open && (
        <ChangeDialog label="Boot mode" title="Convert the system disk to GPT" sub="Windows' own converter changes how the disk is laid out, and keeps every file. After it, switch the BIOS to UEFI." onClose={() => setOpen(false)}>
          <RecipeCard step={step} title="Converted the system disk to GPT" why="You chose Convert to GPT on the motherboard's BIOS tab." place={`On ${pc.name}, disk ${disk.number}`} tidy onClose={() => setOpen(false)} onChanged={load} />
        </ChangeDialog>
      )}
    </section>
  );
}
