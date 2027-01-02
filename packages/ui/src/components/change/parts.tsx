import { useId, type ReactNode } from "react";
import { useAppNames } from "../../reads";
import { readShown, type FoundCommand, type Touch } from "@rig/core";
import { Arrow } from "../Arrow";
import { clip, commandSays, lines, saidText, touchKind, touchName, touchShort, touchWhere, value } from "./words";

/** A labelled block on a change card. The label says whose words or reading it is. */
export function Fact({ label, note, id, children }: { label: string; note?: string; id?: string; children: ReactNode }) {
  return (
    <div className="cc-fact">
      <div className="cc-label" id={id}>{label}{note && <span className="faint"> ({note})</span>}</div>
      {children}
    </div>
  );
}

/** Claude's one sentence, set apart so it never reads as something Rig checked. */
export function ClaudeSays({ text }: { text: string }) {
  const said = saidText(text);
  return (
    <Fact label="Claude says">
      {said ? <p className="cc-quote" title={said !== text.trim() ? text : undefined}>{said}</p> : <p className="cc-quote faint">Claude didn't say what this does.</p>}
    </Fact>
  );
}

/** What a change does in Rig's own words, made from Rig's own list, never Claude's. */
export function RigSays({ text }: { text: string }) {
  return (
    <Fact label="What it does" note="Rig's own words">
      <p className="cc-quote">{text}</p>
    </Fact>
  );
}

/** Claude's sentence on a native op, or Rig's own when the op's kind makes one. */
export function NativeSays({ own, said }: { own: string | null; said: string }) {
  return own ? <RigSays text={own} /> : <ClaudeSays text={said} />;
}

/** A recipe's sentence: Rig's own words, what the change costs when it has a cost, and when the change is seen. */
export function RecipeSays({ does, when, caution }: { does: string; when: string; caution?: string }) {
  return (
    <Fact label="Rig's own recipe">
      <p className="cc-quote">{does}</p>
      {caution && <p className="callout warn"><strong>Read first:</strong> {caution}</p>}
      <p className="faint">{when}</p>
    </Fact>
  );
}

/** Text from the PC or a script, in a box that scrolls. It takes focus so a keyboard can scroll it, and is named by its visible label. */
export function Pre({ text, labelledBy, className = "" }: { text: string; labelledBy: string; className?: string }) {
  return <pre className={`cc-pre ${className}`.trim()} tabIndex={0} role="region" aria-labelledby={labelledBy}>{text}</pre>;
}

/** What a script printed, under a label that says which script and where. */
export function Printed({ label, text }: { label: string; text: string }) {
  const id = useId();
  // A value, key or service that isn't there says so quietly, never with PowerShell's error.
  const shown = readShown(text);
  if (shown.absent) return <Fact label={label} id={id}><p className="cc-quiet">Not there</p></Fact>;
  return <Fact label={label} id={id}><Pre text={shown.text.trim() || "Nothing was printed."} labelledBy={id} /></Fact>;
}

/** What the read script printed before and after, side by side. */
export function ReadCompare({ before, after, pcName }: { before: string; after: string; pcName?: string }) {
  return (
    <div className="cc-compare">
      <Printed label={`Before, the read script printed${pcName ? ` (on ${pcName})` : ""}`} text={before} />
      <Printed label="After, it printed" text={after} />
    </div>
  );
}

/** A path or key split after each separator, so a narrow column wraps it between folders, not inside a name. */
function breakable(text: string): ReactNode[] {
  return text.split(/(?<=[\\/›])/).flatMap((part, i) => (i ? [<wbr key={i} />, part] : [part]));
}

/** Text that came from Claude, shown as code and cut short, with the whole of it on hover. */
export function Claim({ text, max = 48, className = "" }: { text: string; max?: number; className?: string }) {
  const short = clip(text, max);
  return <code className={`cc-claim ${className}`.trim()} title={short !== text ? text : undefined}>{breakable(short)}</code>;
}

/** Commands Rig's checker found, in its words. */
export function CommandList({ commands }: { commands: FoundCommand[] }) {
  return (
    <ul className="cc-list" aria-label="Commands Rig found">
      {commands.map((c) => (
        <li key={`${c.name}|${c.says}`} className={`cc-cmd t${c.tier}`}>
          <Claim text={c.name} max={40} />
          <span>{commandSays(c)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Commands that may change things off the list, so what Rig saves doesn't cover them. */
export function Untied({ names, after }: { names: string[]; after?: boolean }) {
  if (!names.length) return null;
  const many = names.length > 1;
  return (
    <span className="cc-untied">
      {" "}It also runs {names.map((n, i) => <span key={n}>{i > 0 && (i === names.length - 1 ? " and " : ", ")}<Claim text={n} max={32} /></span>)}, which {many ? "aren't" : "isn't"} tied to the list. {after ? "Undo can't put back what that changed." : "Rig has no copy of what that changes."}
    </span>
  );
}

export interface GlanceProps {
  /** What Claude says the command touches, with the value Rig read just now when it has. `false` means Rig didn't read that one. */
  touches: { touch: Touch; now?: string | null | false }[];
  risk: ReactNode;
  undo: ReactNode;
  /** Nothing can put it back. */
  noUndo?: boolean;
}

function Value({ now }: { now: string | null | false }) {
  if (now === false) return <span className="faint">Rig didn't read this</span>;
  const v = value(now), short = clip(v, 40);
  return <span className="cc-now"><span className="faint">Right now:</span> <b title={short !== v ? v : undefined}>{short}</b></span>;
}

/** What Claude says a command touches, each with Rig's read of it. */
export function TouchGlance({ touches }: Pick<GlanceProps, "touches">) {
  if (!touches.length) return <>Nothing listed.</>;
  // Rig reads what a setting is now; what it becomes is only known from the script, so the card says where to look.
  const read = touches.some(({ now }) => now !== undefined && now !== false);
  return (
    <>
    <ul className="cc-plain" aria-label="What it changes">
      {touches.map(({ touch, now }) => {
        const where = touchWhere(touch);
        return (
          <li key={`${touch.kind}|${touchName(touch)}`}>
            {touch.kind !== "other" && <><span className="cc-tag">{touchKind(touch)}</span> </>}<Claim text={touchShort(touch)} />
            {now !== undefined && <> <Value now={now} /></>}
            {where && <Claim className="cc-where" text={where} max={64} />}
          </li>
        );
      })}
    </ul>
    {read && <p className="cc-where">The new value is in the change script below.</p>}
    </>
  );
}

/** One value a change touches, on a card in the chat. `code` is a name of Windows' own, or the AI's, so it never reads as Rig's words. */
export interface ValueRow { name: string; code?: string; before?: string; after?: string }

/** The values a change touches, one line each: "Game recording: On → Off". Past a few, how many more wait below. */
export function ValueRows({ rows, label, max = 4 }: { rows: ValueRow[]; label: string; max?: number }) {
  const names = useAppNames();
  if (!rows.length) return null;
  const shown = rows.slice(0, max), more = rows.length - shown.length;
  return (
    <ul className="vr-list" aria-label={label}>
      {shown.map((r, i) => {
        const name = names?.get(r.name.toLowerCase()) ?? r.name;
        const some = r.before !== undefined || r.after !== undefined;
        return (
          <li key={i}>
            {name && <span className="vr-name" title={r.name}>{clip(name, 60)}</span>}{name && r.code && " "}{r.code && <Claim text={r.code} max={48} />}{some && (r.code ? " " : ": ")}
            {r.before !== undefined && r.after !== undefined
              ? <><span className="vr-was" title={r.before}>{clip(r.before, 60)}</span><span className="vr-arrow" aria-hidden="true"> → </span><span className="sr-only"> changes to </span><b title={r.after}>{clip(r.after, 60)}</b></>
              : r.after !== undefined ? <>changes to <b title={r.after}>{clip(r.after, 60)}</b></>
              : r.before !== undefined && <>now <span title={r.before}>{clip(r.before, 60)}</span></>}
          </li>
        );
      })}
      {more > 0 && <li className="faint">and {more} more, listed below</li>}
    </ul>
  );
}

/** The three things to know first: what changes, how risky Rig found it, and whether it can be undone. */
export function GlanceFrame({ label, what, risk, undo, noUndo }: Omit<GlanceProps, "touches"> & { label: string; what: ReactNode }) {
  return (
    <dl className="cc-glance">
      <div><dt>{label}</dt><dd>{what}</dd></div>
      <div><dt>How risky</dt><dd>{risk}</dd></div>
      <div><dt>Can it be undone</dt><dd className={noUndo ? "cc-no" : undefined}>{undo}</dd></div>
    </dl>
  );
}

/** A command's glance: what Claude says it changes with Rig's read of each, how risky Rig found it, and whether it can be undone. */
export function Glance({ touches, ...rest }: GlanceProps) {
  return <GlanceFrame label="Claude says it changes" what={<TouchGlance touches={touches} />} {...rest} />;
}

export interface TouchRow { touch: Touch; now?: string | null; before?: string | null; after?: string | null }

/** Everything a command touches. With `now` it shows a value, under `nowWord`; with `before` and `after`, both. */
export function TouchList({ rows, label = "What it changes", nowWord = "Now" }: { rows: TouchRow[]; label?: string; nowWord?: string }) {
  return (
    <ul className="cc-list" aria-label={label}>
      {rows.map((r) => (
        <li key={`${r.touch.kind}|${touchName(r.touch)}`} className="cc-touch">
          <span className="cc-tag">{r.touch.kind === "other" ? "" : touchKind(r.touch)}</span>
          <Claim text={touchName(r.touch)} max={96} />
          {"after" in r
            ? <span className="cc-values"><span className="cc-before">{value(r.before ?? null)}</span><span className="cc-arrow" aria-hidden="true">→</span><span className="sr-only"> changed to </span><b>{value(r.after ?? null)}</b></span>
            : <span className="cc-values"><span className="faint">{nowWord}</span> <b>{value(r.now ?? null)}</b></span>}
        </li>
      ))}
    </ul>
  );
}

/** A script's full text, folded until the person opens it. */
export function ScriptFold({ label, text, open }: { label: string; text: string; open?: boolean }) {
  const id = useId();
  return (
    <details className="cc-fold" open={open}>
      <summary><Arrow /><span id={id}>{label}</span> <span className="faint">({lines(text)})</span></summary>
      <Pre className="cc-script" text={text} labelledBy={id} />
    </details>
  );
}

/** Every script of one command: what reads, what changes and what puts it back. Without `read`, only the ones that change something. */
export function Scripts({ cmd, open, read = true }: { cmd: { read: string; run: string; undo?: string | null }; open?: boolean; read?: boolean }) {
  return (
    <div className="cc-folds">
      <ScriptFold label="Change script" text={cmd.run} open={open} />
      {cmd.undo ? <ScriptFold label="Undo script" text={cmd.undo} open={open} /> : null}
      {read && <ScriptFold label="Read script" text={cmd.read} />}
    </div>
  );
}
