import { useEffect, type CSSProperties } from "react";
import type { PermissionAsk, Prompt, PromptAnswer } from "@rig/core";
import { useComputer } from "../../computer";
import { useActions, useData } from "../../state";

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

/**
 * A card in the answer: may Rig look at an app, or may it take one step. The heading and the reason are Rig's words;
 * the control's name and any text to type are shown labelled, as the app's and the AI's words.
 */
export function PermissionCard({ prompt, onAnswer }: { prompt: Prompt; onAnswer: (a: PromptAnswer) => void }) {
  const by = askedBy(prompt);
  const who = by && <p className="perm-who">{by}</p>;
  if (prompt.kind === "look") {
    const title = prompt.opens ? `Let Rig open ${prompt.app} and look at it?` : `Let Rig look at ${prompt.app}?`;
    return (
      <section className="proposal perm-card" aria-label={title}>
        {who}
        <div className="proposal-head"><h3>{title}</h3></div>
        <p className="muted">Rig sends pictures and the words in {prompt.app}'s window to the AI to work out what to do. Other windows stay on your PC. It asks again in a new chat.</p>
        <div className="proposal-foot">
          <button type="button" className="btn sm ghost" onClick={() => onAnswer("deny")}>Don't allow</button>
          <button type="button" className="btn sm primary" onClick={() => onAnswer("allow")}>Allow</button>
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
        {ask.text !== undefined && <div><dt>{textLabel(ask)}</dt><dd className="perm-theirs">{ask.text}</dd></div>}
      </dl>
      {!ask.classified.app.trusted && <p className="perm-maker">Rig can't confirm who made this app.</p>}
      {ask.crop && <Crop crop={ask.crop} app={ask.app} />}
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
  if (!c || !prompts.length) return null;
  return <div className="perm-cards">{prompts.map((p) => <PermissionCard key={p.id} prompt={p} onAnswer={(a) => c.answer(p.id, a)} />)}</div>;
}

/** While Rig drives an app: which one, and Stop, which also ends the answer. */
export function DrivingBar() {
  const { c, s } = useComputer();
  const { stopAnswer } = useActions();
  const { answering } = useData("answering");
  if (!c || !s?.driving) return null;
  return (
    <div className="drive-bar">
      <p role="status">Rig is using {s.driving}.</p>
      <button type="button" className="btn sm" aria-label={`Stop using ${s.driving}`} onClick={() => { c.stop(); if (answering) stopAnswer(); }}>Stop</button>
    </div>
  );
}
