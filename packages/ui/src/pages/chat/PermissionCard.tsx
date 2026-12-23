import { useEffect, type CSSProperties } from "react";
import type { PermissionAsk, Prompt, PromptAnswer } from "@rig/core";
import { useComputer, useStopKeys } from "../../computer";
import { useActions, useData } from "../../state";
import { toComposer } from "./ProposalCard";

const CROP_W = 280;
const CROP_H = 140;

/** The last picture of the window, around the spot the step would land on. */
function Crop({ crop, app }: { crop: NonNullable<PermissionAsk["crop"]>; app: string }) {
  const style: CSSProperties = {
    width: CROP_W, height: CROP_H,
    backgroundImage: `url(data:image/png;base64,${crop.png})`,
    backgroundSize: `${crop.width}px ${crop.height}px`,
    backgroundPosition: `${CROP_W / 2 - crop.at[0]}px ${CROP_H / 2 - crop.at[1]}px`,
  };
  return <div className="perm-crop" role="img" aria-label={`Where Rig would act, in the last picture of ${app}`} style={style}><span className="perm-spot" /></div>;
}

/** Who asks, over a card that isn't from Rig's own chat. An AI app's name is shown only when it is a short plain name. */
const askedBy = (p: Prompt) => (p.by === "claude-code" ? "Claude Code asks" : p.by === "mcp" ? `${p.from ?? "An AI app"} asks` : null);

/** The label over the AI's own words on a card: what it would type, set or press. */
const textLabel = (ask: PermissionAsk) => (ask.classified.class === "key" ? "Rig would press" : ask.classified.class === "set" ? "Rig would set it to" : "Rig would type");

/** A card's heading, in Rig's words. */
export const promptTitle = (p: Prompt) =>
  p.kind === "look" ? (p.opens ? `Let Rig open ${p.app} and look at it?` : `Let Rig look at ${p.app}?`)
  : p.kind === "resume" ? "You moved the mouse. Go on?" : p.ask.doing;

/**
 * A card in the answer: may Rig look at an app, or may it take one step. The heading and the reason are Rig's words;
 * the control's name and any text to type are shown labelled, as the app's and the AI's words.
 */
export function PermissionCard({ prompt, onAnswer }: { prompt: Prompt; onAnswer: (a: PromptAnswer) => void }) {
  const by = askedBy(prompt);
  const who = by && <p className="perm-who">{by}</p>;
  if (prompt.kind === "look") {
    const title = promptTitle(prompt);
    return (
      <section className="proposal perm-card" aria-label={title}>
        {who}
        <div className="proposal-head"><h3>{title}</h3></div>
        <p className="muted">The AI gets pictures of {prompt.app} and the words in it, to work out what to do. Your other windows stay on your PC. Rig asks again in a new chat.</p>
        <div className="proposal-foot">
          <button type="button" className="btn sm ghost" onClick={() => onAnswer("deny")}>Don't allow</button>
          <button type="button" className="btn sm primary" onClick={() => onAnswer("allow")}>Allow</button>
        </div>
      </section>
    );
  }
  if (prompt.kind === "resume") {
    const title = promptTitle(prompt);
    return (
      <section className="proposal perm-card" aria-label={title}>
        {who}
        <div className="proposal-head"><h3>{title}</h3></div>
        <p className="muted">The mouse moved while Rig was clicking in {prompt.app}, so Rig is waiting. Check what it pressed before it goes on.</p>
        <div className="proposal-foot">
          <button type="button" className="btn sm ghost" onClick={() => onAnswer("deny")}>Stop here</button>
          <button type="button" className="btn sm primary" onClick={() => onAnswer("allow")}>Go on</button>
        </div>
      </section>
    );
  }
  const { ask } = prompt;
  const name = ask.classified.target?.name;
  return (
    <section className="proposal perm-card" aria-label={ask.doing}>
      {who}
      <div className="proposal-head"><h3>{ask.doing}</h3></div>
      <dl className="perm-facts">
        <div><dt>App</dt><dd>{ask.app}</dd></div>
        {name && <div><dt>{ask.app} calls it</dt><dd className="perm-theirs">{name}</dd></div>}
        {ask.change && <div><dt>It goes from</dt><dd><b>{ask.change.from}</b> to <b>{ask.change.to}</b></dd></div>}
        {ask.text !== undefined && <div><dt>{textLabel(ask)}</dt><dd className="perm-theirs">{ask.text}</dd></div>}
      </dl>
      {!ask.classified.app.trusted && <p className="perm-maker">Rig can't confirm who made this app.</p>}
      {ask.crop && <Crop crop={ask.crop} app={ask.app} />}
      {ask.mouse && <p className="perm-maker">The mouse moved during the step before this, so check that one in {ask.app} first.</p>}
      <p className="muted perm-why">{ask.why}</p>
      <div className="proposal-foot">
        <button type="button" className="btn sm ghost" onClick={() => onAnswer("deny")}>Deny</button>
        {ask.canAlways && <button type="button" className="btn sm" onClick={() => onAnswer("always")}>Always allow in {ask.app}</button>}
        <button type="button" className="btn sm primary" onClick={() => onAnswer("once")}>Allow once</button>
      </div>
    </section>
  );
}

/**
 * The cards waiting for the person, under the conversation: with `chat`, that chat's own and those from AI apps over MCP;
 * without, every card. Escape answers the newest one with Deny, before it can stop the answer, unless a dialog in front
 * takes it.
 */
export function ComputerCards({ chat }: { chat?: string }) {
  const { c, s } = useComputer();
  const prompts = (s?.prompts ?? []).filter((p) => chat === undefined || p.by === "mcp" || p.chatId === chat);
  const newest = prompts[prompts.length - 1];
  useEffect(() => {
    if (!c || !newest) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      c.answer(newest.id, "deny");
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [c, newest]);
  if (!c) return null;
  return (
    <>
      {prompts.length > 0 && <div className="perm-cards">{prompts.map((p) => <PermissionCard key={p.id} prompt={p} onAnswer={(a) => { c.answer(p.id, a); toComposer(); }} />)}</div>}
      {chat && <SaidNo chat={chat} />}
    </>
  );
}

/** Under an answer where the person said no to an app: a way to change their mind, since Escape is a no too. */
function SaidNo({ chat }: { chat: string }) {
  const { c, s } = useComputer();
  const { ask } = useActions();
  const { answering } = useData("answering");
  const list = (s?.denied ?? []).filter((d) => d.chatId === chat);
  if (!c || !list.length) return null;
  return (
    <ul className="perm-no">
      {list.map((d) => (
        <li key={d.app}>
          {d.now
            ? <><span>Rig can look at {d.app} in this chat now.</span>{!answering && <button type="button" className="f-link" onClick={() => { c.askAgain(chat, d.app); ask(`You can look at ${d.app} now. Go on.`); }}>Go on</button>}</>
            : <><span>Changed your mind about {d.app}?</span><button type="button" className="f-link" onClick={() => c.askAgain(chat, d.app)}>Ask me again</button></>}
        </li>
      ))}
    </ul>
  );
}

/** While Rig drives an app, or asks to: which one, and Stop, which also ends the answer. `toAsk` adds the way to the conversation. */
export function DrivingBar({ toAsk = false }: { toAsk?: boolean }) {
  const { c, s } = useComputer();
  const { stopAnswer } = useActions();
  const { answering } = useData("answering");
  const keys = useStopKeys();
  const app = s?.driving ?? s?.wants;
  if (!c || !s || !app) return null;
  return (
    <div className="drive-bar">
      <p role="status">{s.driving ? `Rig is using ${app}.` : `Rig wants to use ${app}.`}{keys && <span className="drive-keys"> {keys} stops it.</span>}</p>
      {toAsk && <a className="btn sm ghost" href="#chat">Open Ask</a>}
      <button type="button" className="btn sm" aria-label={`Stop using ${app}`} onClick={() => { c.stop(); if (answering) stopAnswer(); }}>Stop</button>
    </div>
  );
}
