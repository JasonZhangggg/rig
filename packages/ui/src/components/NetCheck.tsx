// "Is it my PC or my internet?": a dialog that runs the connection check on the on-screen PC and says, in one line,
// what's to blame, then the chain from the adapter to the internet with each link green, amber or red and its measured
// value, at most three findings with what to do next and a question for Ask Rig, and the fixes for the links that fail:
// Rig's own cards (a new address, clearing lookups, a public DNS with undo, restarting the adapter, the network reset)
// and steps for the router. The check only reads; a fix changes nothing until it's approved on its card.
// Opened from Ctrl K, Tune and the Ask page's starters, through `ui.netCheck`.
import { useEffect, useRef, useState } from "react";
import { helperStep, networkAnswer, networkChain, networkFixes, networkTools, type ChainNode, type HelperStep, type NetFixOffer, type NetworkAnswer, type NetworkCheckReply, type NetworkReading, type PreviewReply, type RecipeStep, type StepOutcome } from "@rig/core";
import { useActions, useAppSelector, useMachineWord, useUI } from "../state";
import { OpenButton, OpenCard } from "./InPlace";
import { useModal } from "./modal";
import { Row, Rows } from "./Rows";
import { StepCard } from "./change";
import { askAbout } from "../askAbout";
import { useHere } from "../pages/logs/Recorder";

/** The check's question, with the machine's own noun: "Is it my laptop or my internet?" on a laptop. */
export const netCheckQuestion = (word: string) => `Is it my ${word} or my internet?`;

export function NetCheck() {
  return useUI().netCheck ? <OpenNetCheck /> : null;
}

type Shown =
  | { kind: "checking" }
  | { kind: "answer"; answer: NetworkAnswer; reading: NetworkReading }
  | { kind: "unsupported"; reason: Extract<NetworkCheckReply, { kind: "unsupported" }>["reason"] }
  | { kind: "failed"; message: string };

function OpenNetCheck() {
  const { client, set, ask } = useActions();
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name, kind: c.pc.kind }));
  const word = useMachineWord();
  const [shown, setShown] = useState<Shown>({ kind: "checking" });
  const runs = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  useModal(box, true);
  const close = () => set({ netCheck: false });

  const run = () => {
    const n = ++runs.current;
    setShown({ kind: "checking" });
    const check = client.checkNetwork;
    const reply: Promise<NetworkCheckReply> = check ? check.call(client, pc.id) : Promise.resolve({ kind: "unsupported", reason: "elsewhere" });
    reply.then(
      (r) => { if (n === runs.current) setShown(r.kind === "done" ? { kind: "answer", answer: networkAnswer(r.reading, pc.kind), reading: r.reading } : { kind: "unsupported", reason: r.reason }); },
      (e) => { if (n === runs.current) setShown({ kind: "failed", message: e instanceof Error ? e.message : "Try again in a moment." }); },
    );
  };
  // Runs when it opens, and again for another PC.
  useEffect(() => { run(); return () => { runs.current++; }; }, [pc.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); close(); } };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  });

  const askAboutIt = (f: NetworkAnswer["findings"][number]) => { close(); ask(f.ask, { about: [askAbout.finding({ id: `net:${f.id}`, title: f.title })] }); };
  const head = shown.kind === "checking" ? { h: "Checking your connection…", p: `Rig is pinging your router and the internet from ${pc.name}. This takes a few seconds.` }
    : shown.kind === "answer" ? { h: shown.answer.headline, p: shown.answer.sub }
    : shown.kind === "unsupported" ? (shown.reason === "update"
      ? { h: `Update Rig on ${pc.name} to run this check`, p: "This version of Rig's helper can't check the connection yet. Settings, Updates has the newest version." }
      : { h: `Run this check from the Rig app on ${pc.name}`, p: `It pings your router and the internet from the ${word} itself, so it runs in the Rig app there.` })
    : { h: "Rig couldn't check the connection", p: shown.message };

  return (
    <div className="scrim" ref={box} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="sheet net-check" role="dialog" aria-modal="true" aria-labelledby="net-check-h" aria-describedby="net-check-p" aria-busy={shown.kind === "checking"}>
        <div className="sheet-head">
          <span className="label">{pc.name}: {netCheckQuestion(word)}</span>
          {/* Each new answer fades in where the last words were; the live heading itself stays, so it's read out. */}
          <h2 id="net-check-h" className="plain-h" aria-live="polite"><span key={shown.kind} className={`nc-swap${shown.kind === "checking" ? " shimmer" : ""}`}>{head.h}</span></h2>
          <p id="net-check-p" className="muted"><span key={shown.kind} className="nc-swap">{head.p}</span></p>
        </div>
        {shown.kind === "answer" && (
          <>
            <Chain nodes={networkChain(shown.reading)} />
            {shown.answer.findings.length > 0 && (
              <div className="net-check-rows">
                <Rows label="What Rig found">
                  {shown.answer.findings.map((f) => (
                    <Row key={f.id} name={f.title} title={f.title} meta={f.next} details={<p>{f.why}</p>}
                      action={<button type="button" className="btn ghost sm" aria-label={`Ask Rig: ${f.ask}`} onClick={() => askAboutIt(f)}>Ask</button>} />
                  ))}
                </Rows>
              </div>
            )}
            <Fixes reading={shown.reading} word={word} />
            <p className="note faint">Rig only measured. Nothing on {pc.name} or your router changed{shown.answer.verdict === "fine" ? "" : " unless you apply a fix"}.</p>
          </>
        )}
        <div className="sheet-foot">
          {(shown.kind === "answer" || shown.kind === "failed") && <button className="btn ghost" type="button" onClick={run}>Check again</button>}
          <button className="btn primary" type="button" autoFocus onClick={close}>Done</button>
        </div>
      </div>
    </div>
  );
}

const TONE_WORDS: Record<ChainNode["tone"], string> = { ok: "fine", warn: "worth a look", bad: "a problem", quiet: "doesn't say", skip: "not checked" };

/** The links from this PC to the internet, in the order traffic takes them, each with its dot, value and a few words. */
function Chain({ nodes }: { nodes: ChainNode[] }) {
  return (
    <ol className="nc-chain" aria-label="What Rig measured">
      {nodes.map((n) => (
        <li key={n.id} className="nc-node" data-tone={n.tone} aria-label={`${n.label}: ${n.value}, ${n.sub}, ${TONE_WORDS[n.tone]}`}>
          <span className="nc-dot" aria-hidden="true"><ToneMark tone={n.tone} /></span>
          <span className="nc-label">{n.label}</span>
          <b className="nc-value num">{n.value}</b>
          <span className="nc-sub">{n.sub}</span>
        </li>
      ))}
    </ol>
  );
}

function ToneMark({ tone }: { tone: ChainNode["tone"] }) {
  const d = tone === "ok" ? "M5.5 10.5 8.5 13.5 14.5 7" : tone === "bad" ? "M7 7l6 6M13 7l-6 6" : tone === "warn" ? "M10 6v5M10 14h.01" : "M6.5 10h7";
  return <svg viewBox="0 0 20 20" width="12" height="12"><path d={d} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

/** The fixes for the links that fail, then the rest of Rig's network fixes folded under More fixes. */
function Fixes({ reading, word }: { reading: NetworkReading; word: string }) {
  const { client } = useActions();
  const name = useAppSelector((c) => c.pc.name);
  const here = useHere();
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const chain = networkChain(reading);
  const fixes = networkFixes(reading, chain, word);
  const cards = here && !!client.previewStep && !!client.applyStep;
  // Away from the PC only the steps help: Rig's cards run in the Rig app on it.
  const usable = (f: NetFixOffer) => cards || f.kind === "steps";
  const shownFixes = fixes.filter(usable);
  const rest = networkTools(reading).filter((t) => usable(t) && !fixes.some((f) => f.id === t.id));
  const elsewhere = !cards && fixes.some((f) => f.kind !== "steps");
  if (shownFixes.length === 0 && rest.length === 0 && !elsewhere) return null;
  const label = (f: NetFixOffer) => chain.find((n) => n.id === f.node)?.label ?? "";
  const list = (items: NetFixOffer[], aria: string) => (
    <ul className="nc-fix-list" aria-label={aria}>
      {items.map((f) => {
        const tone = chain.find((n) => n.id === f.node)?.tone ?? "quiet";
        return (
          <li key={f.id} className="nc-fix" data-tone={items === shownFixes ? tone : "quiet"}>
            <div className="nc-fix-head">
              <span className="nc-fix-what">
                <b>{f.title}</b>
                <span className="faint">{f.why}</span>
              </span>
              {items === shownFixes && <span className="chip quiet nc-fix-for">{label(f)}</span>}
              <OpenButton id="nc-card" open={open === f.id} label={open === f.id ? f.title : `${f.kind === "steps" ? "Show steps" : "See what it does"}: ${f.title}`} onToggle={() => setOpen(open === f.id ? null : f.id)}>{f.kind === "steps" ? "Show steps" : "See what it does"}</OpenButton>
            </div>
            {open === f.id && <OpenCard id="nc-card">{f.kind === "steps"
              ? <ol className="cc-steps nc-steps" aria-label={`Steps: ${f.title}`}>{f.steps.map((s) => <li key={s}>{s}</li>)}</ol>
              : <div className="nc-card"><FixCard step={f.kind === "op" ? { kind: "native", op: f.op } : { kind: "recipe", id: f.recipe, params: {} }} title={f.title} onClose={() => setOpen(null)} /></div>}</OpenCard>}
          </li>
        );
      })}
    </ul>
  );
  return (
    <section className="nc-fixes" aria-labelledby="nc-fixes-h">
      {shownFixes.length > 0 ? (
        <>
          <h3 id="nc-fixes-h" className="nc-fixes-h">Fixes to try, most likely first</h3>
          {list(shownFixes, "Fixes to try")}
        </>
      ) : <h3 id="nc-fixes-h" className="sr-only">Network fixes</h3>}
      {elsewhere && <p className="faint nc-fixes-note">Rig's own fixes run from the Rig app on {name}.</p>}
      {rest.length > 0 && (
        <>
          <button type="button" className="f-link nc-more" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Fewer fixes" : shownFixes.length ? "More fixes" : "Network fixes"}</button>
          {more && list(rest, "More fixes")}
        </>
      )}
    </section>
  );
}

/** A fix's card, inline under its row: it reads as it opens, then waits for the person, like the storage map's drive care. */
function FixCard({ step, title, onClose }: { step: HelperStep | RecipeStep; title: string; onClose: () => void }) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const built = helperStep(step);
  const why = "You chose this fix from the connection check.";
  const act = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const read = () => act("read the connection", async () => {
    if (!client.previewStep || typeof built === "string") return;
    setOutcome(null);
    setPreview(await client.previewStep(pc.id, built, false));
  });
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void read(); } });
  return (
    <StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
      onRead={read}
      onApply={() => act("make this change", async () => {
        if (preview?.outcome !== "ready" || !client.applyStep) return;
        setOutcome({ apply: await client.applyStep(pc.id, preview.nonce, { title, by: "you", why }) });
        await refreshChanges();
      })}
      onUndo={(force) => act("undo it", async () => {
        if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
        setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
        await refreshChanges();
      })}
      onDecline={onClose} onSteps={onClose} />
  );
}
