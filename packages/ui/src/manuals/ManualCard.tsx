import { useRef, useState, type ReactNode } from "react";
import { makerDomains, supportPage, type DiagramKind, type Manual, type PartTarget } from "@rig/core";
import { useActions } from "../state";
import { AiNeeded, useAiBlock } from "../ai/AiNeeded";
import { MoreMenu } from "../components/MoreMenu";
import { openManual } from "./viewerState";
import { ManualSections, OpenManualIcon, OpensOutside } from "./ManualOutline";
import type { ManualStore } from "./useManuals";
import { busy, jobText, modelName, pagesText, partName, type Row } from "./words";

/** A hidden file input for PDFs, and a way to open it from any button or menu item. */
function usePdfPicker(onPick: (f: File) => void): [() => void, ReactNode] {
  const input = useRef<HTMLInputElement>(null);
  const el = (
    <input ref={input} type="file" accept="application/pdf,.pdf" hidden aria-hidden="true" tabIndex={-1}
      onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onPick(f); }} />
  );
  return [() => input.current?.click(), el];
}

/** A button that picks a PDF from the person's files. */
export function PickPdf({ onPick, children, className = "btn ghost sm" }: { onPick: (f: File) => void; children: ReactNode; className?: string }) {
  const [pick, input] = usePdfPicker(onPick);
  return <><button type="button" className={className} onClick={pick}>{children}</button>{input}</>;
}

/** Maker and model to look up, prefilled with what Rig knows. */
export function ModelForm({ target, intro, cta = "Find manual", onFind, onCancel }: { target: PartTarget; intro: string; cta?: string; onFind: (t: PartTarget) => void; onCancel: () => void }) {
  const [maker, setMaker] = useState(target.maker);
  const [model, setModel] = useState(target.model);
  // Looking up needs Rig's AI: when it can't run yet, that's said before the typing, not after.
  const block = useAiBlock();
  const id = `mf-${target.part.replace(/[^a-z0-9]/gi, "")}`;
  return (
    <form className="mn-form" onSubmit={(e) => { e.preventDefault(); if (model.trim() && !block) onFind({ ...target, maker: maker.trim(), model: model.trim() }); }}>
      <p className="muted">{intro}</p>
      <div className="mn-fields">
        <div className="field"><label className="label" htmlFor={`${id}-maker`}>Maker</label><input className="input" id={`${id}-maker`} value={maker} onChange={(e) => setMaker(e.target.value)} placeholder="Like ASUS or Corsair" /></div>
        <div className="field"><label className="label" htmlFor={`${id}-model`}>Model</label><input className="input" id={`${id}-model`} value={model} onChange={(e) => setModel(e.target.value)} autoFocus /></div>
      </div>
      {block && <AiNeeded block={block} what="find this manual" />}
      <div className="mn-actions">
        {!block && <button className="btn primary sm" type="submit" disabled={!model.trim()}>{cta}</button>}
        <button className="btn ghost sm" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/**
 * One part and its manual: what's happening and the one thing to do next. With outline (a part's Manual tab),
 * the manual opens from its name or the icon beside it, and its sections fold open in groups.
 */
export function ManualCard({ row, store, compact, prefer, outline }: { row: Row; store: ManualStore; compact?: boolean; prefer?: DiagramKind[]; outline?: boolean }) {
  const { client, host } = useActions();
  const { target, manual: m, job } = row;
  const block = useAiBlock();
  const [form, setForm] = useState<null | "exact" | "again">(null);
  const [confirm, setConfirm] = useState(false);
  const onDevice = store.get().onDevice;
  const find = (t: PartTarget) => { setForm(null); void store.find(t); };
  const add = (f: File, replacing?: string) => { setForm(null); void store.addFile(target, f, replacing); };
  const fileElsewhere = m?.source === "added" && !onDevice.includes(m.id);
  const maker = target.maker || "the maker";
  const [pickReplacement, replaceInput] = usePdfPicker((f) => add(f, m?.id));
  // The maker's site in Rig's own window: the person finds the manual there, and the PDF they open comes back here.
  const [site, setSite] = useState<"closed" | "open" | string>("closed");
  const closeSite = useRef<(() => void) | null>(null);
  const openSite = async (href: string, domains: string[]) => {
    try {
      closeSite.current = await host!.makerSite!.open(href, domains, `${maker}: ${modelName(target)}`, (url) => {
        void store.addLink(target, url).then((why) => {
          if (why) return;
          closeSite.current?.();
          closeSite.current = null;
          setSite("closed");
        });
      });
      setSite("open");
    } catch (e) {
      setSite(e instanceof Error && e.message ? e.message : `Rig couldn't open ${maker}'s site.`);
    }
  };
  let menu: ReactNode = null;
  let openable: Manual | null = null;

  // Each state of the card, in four pieces: one line saying where things stand, an aside under it,
  // the buttons, and what goes below. The Manuals tab lays them out as a row of a list; a part's Manual tab stacks them.
  let line: string | null = null;
  // With a manual, its facts read on after the part's name in a row: "Motherboard, 12 pages, from the maker".
  let facts: string | null = null;
  let aside: ReactNode = null;
  let actions: ReactNode = null;
  let below: ReactNode = null;
  if (busy(job)) {
    const j = job!;
    line = jobText(j);
    if (j.step === "reading" && j.total > 0) below = <div className="bar mn-bar" aria-hidden="true"><i style={{ transform: `translateX(${(j.done / j.total) * 100 - 100}%)` }} /></div>;
  } else if (form) {
    below = <ModelForm target={target} onFind={find} onCancel={() => setForm(null)}
      intro={form === "exact"
        ? "Each card maker writes its own manual. The exact model is on the box or a sticker on the card, like ASUS DUAL RTX 4070 SUPER OC."
        : "Check the model on the box, the sticker on the part or the order, then search again."} />;
  } else if (confirm && m) {
    below = (
      <div className="mn-confirm" role="group" aria-label="Remove this manual?">
        <p>Remove the {m.title}? Its pages leave search and the chat{m.source === "added" ? ", and the copy of the file on this device is deleted" : ""}.</p>
        <div className="mn-actions">
          <button type="button" className="btn sm danger" onClick={() => { setConfirm(false); void store.remove(m.id); }}>Remove</button>
          <button type="button" className="btn ghost sm" autoFocus onClick={() => setConfirm(false)}>Keep it</button>
        </div>
      </div>
    );
  } else if (job?.step === "notfound" || job?.step === "error") {
    // Where the person can get it themselves: the model's page on the maker's own site. In the desktop app it opens
    // in Rig's own window, and the PDF they open there comes straight back; elsewhere, in their browser.
    const page = job.step === "notfound" || !job.ai ? supportPage(target) : null;
    const domains = makerDomains(target.maker);
    const inRig = page && domains && host?.makerSite ? { href: page.href, domains } : null;
    const support = job.step === "notfound" && !inRig ? page : null;
    if (job.step === "notfound") {
      line = `Rig couldn't find this manual on ${maker}'s site.`;
      // Some makers' sites turn automatic readers away, older models above all. The person's browser still gets in.
      aside = <p className="mn-note">{inRig
        ? `Some makers' sites block automatic lookups. Find it on ${maker}'s page for this model, and Rig keeps the PDF you open there.`
        : `Some makers' sites block automatic lookups. You can download it from ${maker}'s support page for this model and add it here.`}</p>;
    }
    else if (job.ai && block) aside = <AiNeeded block={block} what="find this manual" ask={`Use Rig to find the manual for my ${target.maker} ${target.model}.`} />;
    else aside = <p className="callout warn">{job.message}</p>;
    if (inRig && site === "open") aside = <>{job.step === "error" && aside}<p className="mn-note" role="status">{maker}'s site is open in a window beside Rig. Open the manual's PDF there, and Rig adds it here.</p></>;
    else if (inRig && site !== "closed") aside = <>{aside}<p className="callout warn">{site}</p></>;
    actions = (
      <>
        {inRig && <button type="button" className="btn ghost sm" onClick={() => void openSite(inRig.href, inRig.domains)}>Find it on {maker}'s site</button>}
        {support && <a className="btn ghost sm" href={support.href} target="_blank" rel="noreferrer">{support.label}<OpensOutside /></a>}
        {/* When Rig's AI needs setting up first, that's the one filled button; the PDF is the other way. */}
        <PickPdf className={compact && !(job.step === "error" && job.ai && block) ? "btn primary sm" : "btn ghost sm"} onPick={(f) => add(f, m?.id)}>Add a PDF you have…</PickPdf>
        {job.step === "error" && job.ai ? null : job.step === "notfound" || !m ? <button type="button" className="btn ghost sm" onClick={() => setForm("again")}>Search again with a different model name…</button>
          : <button type="button" className="btn ghost sm" onClick={() => { store.clearJob(target.part); void store.read(m); }}>Try again</button>}
      </>
    );
  } else if (m) {
    const canOpen = m.indexed || !fileElsewhere;
    if (canOpen) openable = m;
    menu = <MoreMenu label={`More for the ${m.title}`} items={[{ label: "Replace with another PDF…", run: pickReplacement }, { label: "Remove this manual…", run: () => setConfirm(true), danger: true }]} />;
    const from = m.source === "added" ? "added from a file" : m.host ? `from ${m.host}` : "from the maker";
    facts = m.pageCount ? `${pagesText(m)}, ${from}` : `${from}, not read yet`;
    line = facts[0].toUpperCase() + facts.slice(1);
    if (fileElsewhere) aside = <p className="mn-note">The file is on the device it was added on. {m.indexed ? "Search and the chat still use it." : "Open Rig there to read it."}</p>;
    if (outline) {
      if (!m.indexed && !fileElsewhere) actions = <button type="button" className="btn primary sm mn-read" onClick={() => void store.read(m)}>Read it so search and the chat can use it</button>;
      below = <ManualSections manual={m} prefer={prefer} />;
    } else {
      actions = (canOpen || !m.indexed) && (
        <>
          {canOpen && <button type="button" className="btn primary sm" onClick={() => openManual(m.id)}>Open manual</button>}
          {!m.indexed && !fileElsewhere && <button type="button" className="btn ghost sm" onClick={() => void store.read(m)}>Read it</button>}
        </>
      );
    }
  } else {
    const canFind = !!client.findManual;
    line = target.askModel ? `Rig needs the card's exact model to find its manual.` : `Rig hasn't looked for this one yet.`;
    actions = (
      <>
        {canFind && <button type="button" className={compact ? "btn primary sm" : "btn ghost sm"} onClick={() => (target.askModel ? setForm("exact") : find(target))}>Find manual</button>}
        <PickPdf className={canFind || !compact ? "btn ghost sm" : "btn primary sm"} onPick={(f) => add(f)}>Add a PDF you have…</PickPdf>
        {target.source === "added" && <button type="button" className="btn ghost sm" onClick={() => store.dropExtra(target.part)}>Remove</button>}
      </>
    );
  }

  if (!compact) {
    // The Manuals tab: a row like the Drivers and BIOS rows under it. The part's name in bold, one grey line with
    // what kind of part it is and where its manual stands, the buttons on the right, and the sections under it.
    const status = busy(job);
    return (
      <li className="mn-row">
        <article className="mn-card" aria-label={`${partName(target)}: ${modelName(target)}`} aria-busy={status || undefined}>
          <div className="mn-row-main">
            <div className="mn-row-body">
              <h3 className="mn-title">{modelName(target)}</h3>
              <p className="mn-meta" role={status ? "status" : undefined}>{facts ? `${partName(target)}, ${facts}` : line ? `${partName(target)}. ${line}` : partName(target)}</p>
            </div>
            {(actions || menu) && <div className="mn-row-acts">{actions}{menu}</div>}
          </div>
          {aside}
          {below}
          {replaceInput}
        </article>
      </li>
    );
  }

  const state = (
    <>
      {line != null && (busy(job) ? <div className="mn-progress" role="status"><span>{line}</span>{below}</div>
        : m && !job ? <p className="mn-meta">{line}</p> : <p className="muted">{line}</p>)}
      {aside}
      {actions && <div className="mn-actions">{actions}</div>}
      {!busy(job) && below}
    </>
  );

  return (
    <article className="mn-card compact" aria-label={`${partName(target)}: ${modelName(target)}`}>
      <div className="mn-title-row">
        <h3 className="mn-title">{outline && openable ? <button type="button" className="mn-title-link" onClick={() => openManual(openable!.id)}>{modelName(target)}</button> : modelName(target)}</h3>
        {(outline && openable) || menu ? <div className="mn-head-tools">{outline && openable && <OpenManualIcon manual={openable} />}{menu}</div> : null}
      </div>
      {state}
      {replaceInput}
    </article>
  );
}
