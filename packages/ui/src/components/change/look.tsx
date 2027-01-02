// What a change card says about one step, whichever card shows it: its heading, what it changes, the risk and undo words,
// and the scripts, from Rig's own check of the step.

import { useEffect, useState, type ReactNode } from "react";
import { askTitle, outsideNotice, recipeCaution, recipeDoes, recipeOf, recipeSetting, settingName, settingValue, takesEffectWords, writtenValues, type Command, type FoundCommand, type HelperStep, type OutsideKind, type PreviewReply, type RecipeStep, type ScreenLook, type Tier, type Touch, type Verdict } from "@rig/core";
import { nativeDoes, nativeOf, NativeWhat } from "./native";
import { stale } from "./order";
import { Claim, ClaudeSays, CommandList, Fact, NativeSays, Printed, RecipeSays, RigSays, Scripts, TouchGlance, Untied, type ValueRow } from "./parts";
import { clip, headline, redBack, redKind, redReasons, redWords, riskLine, runCommands, touchKind, touchName, touchShort, undoPlan, type RedKind } from "./words";
import { useHoldSheet } from "../sheetHold";

export type Ready = Extract<PreviewReply, { outcome: "ready" }>;

export function useBusy(): [boolean, (f: () => Promise<void> | void) => void] {
  const [busy, setBusy] = useState(false);
  useHoldSheet(busy);
  return [busy, (f) => { setBusy(true); void (async () => f())().catch(() => {}).finally(() => setBusy(false)); }];
}

/** True once the helper's preview has passed its expiry time. The card redraws when it does. */
export function useStale(expiresAt?: string): boolean {
  const [, redraw] = useState(0);
  const old = expiresAt ? stale(expiresAt) : false;
  useEffect(() => {
    if (!expiresAt || old) return;
    const t = setTimeout(() => redraw((n) => n + 1), Math.min(Math.max(Date.parse(expiresAt) - Date.now(), 0) + 50, 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [expiresAt, old]);
  return old;
}

export const OutsideText = ({ read }: { read?: OutsideKind[] }) => <p className="cc-note cc-outside">{outsideNotice(read)}</p>;

export const ElsewhereFoot = ({ pcName }: { pcName: string }) => (
  <div className="proposal-foot"><span className="faint">Changes are made in the Rig app on {pcName}. Open Rig there to apply this.</span></div>
);

/** What differs between a command's card and a native op's: the heading, what changes, the risk and undo words, and the scripts. The rest of the card is the same. */
export interface Look {
  title: string;
  /** The same on a card in the chat, as what you'd be asking for: "Turn off game recording". Always Rig's words, never the AI's. */
  ask: string;
  /** Claude's sentence, or a recipe's. */
  does: string;
  /** The sentence as the card shows it: labelled as Claude's, or as Rig's own recipe. */
  says: ReactNode;
  /** Whose words `does` is: Rig's own, or the AI's, which Rig hasn't checked. */
  own: boolean;
  /** The values it changes, on a card in the chat: as they are now, and as they will be where Rig knows it. */
  rows: (ready?: Ready) => ValueRow[];
  /** The button's own words, and while it runs, for a change nothing runs in: "Download", "Downloading…". */
  act?: [string, string];
  /** Windows asks for permission before it runs. */
  admin: boolean;
  /** What a command changes is worked out from its script, not only listed by the AI. */
  proven?: boolean;
  /** When the change is seen, for one of Rig's recipes. */
  when?: string;
  /** What the change costs, for a recipe that has a cost. */
  caution?: string;
  /** `what` is in plain words (a native op's), not paths and values, so a tidy card keeps it out of Technical details. */
  plainWhat?: boolean;
  whatLabel: string;
  /** What changes, with Rig's read of it once it has one. */
  what: (ready?: Ready) => ReactNode;
  /** What Rig read and found, under Claude's sentence. */
  facts: (ready?: Ready) => ReactNode;
  folds: (open?: boolean) => ReactNode;
  /** `saved`: Rig keeps a copy of everything it changes, so Undo puts all of it back. */
  amber: { risk: ReactNode; undo: ReactNode; noUndo: boolean; saved: boolean };
  red: { kind: RedKind; reasons: string[]; instead?: Readonly<Record<string, string | null>>; risk: string; undo: ReactNode; noUndo: boolean; words?: { head: string; chip: string; word: string } };
  /** What the person ticks before Apply, from Rig's read, or null. */
  confirm: (ready?: Ready) => string | null;
  /** What Rig checked before the card could be approved, shown with the risk and undo, not under Technical details. */
  checked?: (ready?: Ready) => ReactNode;
  /** What Review says runs. */
  exact: string;
  /** The change script's commands, as Rig found them. Native ops run none. */
  runs: FoundCommand[];
}

export const key = (t: Touch) => `${t.kind}|${touchName(t)}`.toLowerCase();

/** A name as it reads inside a sentence: "Game recording" drops its capital there, "Game Mode" and "HDR" keep theirs. */
const inside = (name: string) => (/^[A-Z][a-z]+( [a-z]+)*$/.test(name) ? name[0].toLowerCase() + name.slice(1) : name);
/** "Turn off game recording", for a setting that goes on or off. */
const askFor = (name: string, to?: string) => (to === "Off" || to === "On" ? `Turn ${to.toLowerCase()} ${inside(name)}` : null);

/** What a service's new start asks for. It doesn't start or stop it now. */
const STARTS: Record<string, (name: string) => string> = {
  Disabled: (n) => `Stop the ${n} service from starting`, Manual: (n) => `Start the ${n} service only when it's needed`, Automatic: (n) => `Start the ${n} service with Windows`,
};

/** What a command asks for, from what it writes where Rig can prove that, and from the commands Rig found where it can't. */
function commandAsk(cmd: Command, commands: FoundCommand[], word: string): string {
  const [one, ...more] = writtenValues(cmd) ?? [];
  if (one?.touch.kind === "service") return STARTS[one.to](one.touch.name);
  const name = one && settingName(one.touch);
  if (!one || more.length) return askTitle(headline(cmd, commands, word)).replace(/^Change a registry value$/, "Change one setting");
  return (name && askFor(name, settingValue(one.touch, one.to))) ?? (name ? `Change ${inside(name)}` : one.touch.kind === "registry" && one.touch.value ? `Change the ${clip(one.touch.value, 40)} setting` : "Change one setting");
}

/** How a card names a touch: the setting's plain name where Rig has one, and its own name as code where it doesn't. */
export const touchRow = (t: Touch): Pick<ValueRow, "name" | "code"> => {
  const name = settingName(t);
  return name ? { name } : t.kind === "registry" || t.kind === "other" ? { name: "", code: touchShort(t) } : { name: touchKind(t), code: touchShort(t) };
};

function commandLook(cmd: Command, verdict: Verdict | undefined, pcName: string, word: string, recipe?: RecipeStep, rigBuilt?: { title: string }): Look {
  const commands = verdict?.commands ?? [];
  const admin = verdict?.status === "allowed" && verdict.admin;
  const runs = runCommands(cmd, commands);
  const plan = undoPlan(cmd, runs);
  const kind = verdict?.status === "allowed" ? redKind(cmd, verdict) : "none";
  const words = redWords(kind, word);
  const own = recipe && recipeOf(recipe.id);
  const writes = writtenValues(cmd);
  // Rig keeps a copy only of what's listed. A value the script writes that isn't on the list is named, and not promised back.
  const unlisted = (writes ?? []).filter((w) => !cmd.touches.some((t) => key(t) === key(w.touch))).map((w) => ({ ...touchRow(w.touch), after: settingValue(w.touch, w.to) }));
  const noCopy = unlisted.length > 0 && <span className="cc-untied"> It also changes {unlisted.map((r, i) => <span key={i}>{i > 0 && ", "}{r.code ? <Claim text={r.code} max={32} /> : r.name}</span>)}, which Claude didn't list, so Rig has no copy of that.</span>;
  return {
    title: own ? own.title : rigBuilt ? rigBuilt.title : headline(cmd, commands, word), does: cmd.does, runs, own: !!own || !!rigBuilt, admin,
    ask: own ? askFor(own.title, { on: "On", off: "Off" }[String(Object.values(recipe!.params)[0])]) ?? own.title : rigBuilt ? rigBuilt.title : commandAsk(cmd, commands, word),
    rows: (ready) => {
      const read = new Map(ready?.touches.map((t) => [key(t.touch), t.value]));
      // One setting, whatever else goes with it, like hibernation and its file.
      const kept = cmd.touches.filter((t) => t.kind !== "other");
      const setting = recipe && kept.length === 1 ? recipeSetting(recipe, read.get(key(kept[0]))) : null;
      if (setting) return [{ name: setting.name, before: setting.now, after: setting.after }];
      const to = new Map(writes?.map((w) => [key(w.touch), w.to]));
      const listed = cmd.touches.map((t) => {
        const k = key(t), was = read.get(k);
        return { ...touchRow(t), before: was === undefined ? undefined : settingValue(t, was), after: to.has(k) ? settingValue(t, to.get(k)!) : undefined };
      });
      return [...listed, ...unlisted];
    },
    proven: !!writes && !unlisted.length,
    when: own ? takesEffectWords(own) : undefined, caution: recipe ? recipeCaution(recipe) : undefined,
    says: own ? <RecipeSays does={cmd.does} when={takesEffectWords(own)} caution={recipeCaution(recipe)} /> : rigBuilt ? <RigSays text={cmd.does} /> : <ClaudeSays text={cmd.does} />,
    whatLabel: own || rigBuilt ? "It changes" : "Claude says it changes",
    what: (ready) => {
      const read = new Map(ready?.touches.map((t) => [key(t.touch), t.value]));
      return <TouchGlance touches={cmd.touches.map((touch) => ({ touch, now: !ready ? undefined : read.has(key(touch)) ? read.get(key(touch))! : false }))} />;
    },
    facts: (ready) => (
      <>
        {ready && <Printed label={`The read script printed (on ${pcName})`} text={ready.read} />}
        {runs.length > 0 && <Fact label="What it runs" note="found by Rig"><CommandList commands={runs} /></Fact>}
      </>
    ),
    folds: (open) => <Scripts cmd={cmd} open={open} />,
    // The line that makes a registry key only when it's missing is part of setting the value, not a change of its own.
    amber: { risk: riskLine(writes ? runs.filter((c) => c.name.toLowerCase() !== "new-item") : runs, admin), undo: own?.script ? `Yes. Undo turns ${own.title.toLowerCase()} back ${recipe!.params.state === "on" ? "off" : "on"}, the way Windows does it.` : <>{plan.line}<Untied names={plan.untied} />{noCopy}</>, noUndo: plan.kind === "none", saved: plan.kind === "saved" && !plan.untied.length && !unlisted.length },
    red: {
      kind, reasons: verdict?.status === "allowed" ? redReasons(verdict) : [], risk: `High. Read it slowly.${admin ? " Needs admin, so Windows asks first." : ""}`,
      undo: <>{redBack(kind, plan, word)}{kind !== "none" && <Untied names={plan.untied} />}{noCopy}</>, noUndo: words.word === "permanent",
    },
    exact: `These scripts are exactly what runs on ${pcName}.`,
    confirm: () => null,
  };
}

const nativeRisk: Record<Tier, string> = { 0: "Low.", 1: "Low.", 2: "Medium.", 3: "High. Read it slowly." };
const nativeBack = "Yes. Rig keeps how it was, and Undo puts it back.";

function nativeLook(native: NonNullable<ReturnType<typeof nativeOf>>, verdict: Verdict | undefined, pcName: string, word: string): Look {
  const { op, part, look } = native;
  const reasons = verdict?.status === "allowed" ? [...new Set(verdict.reasons)] : [];
  const tier = verdict?.status === "allowed" ? verdict.tier : 2;
  const own = part.red?.(op, word);
  return {
    title: part.title(op, look), does: part.does?.(op) ?? nativeDoes(op), own: !!part.does?.(op), ...(op.name === "download" ? { act: ["Download", "Downloading…"] as [string, string] } : {}), admin: verdict?.status === "allowed" && verdict.admin,
ask: askTitle(part.title(op, look)),
    rows: (ready) => (part.still?.(op) || op.name === "download" || op.name === "runInstaller" ? [] : part.changes(op, ready?.read, undefined, look).map((c) => ({ name: c.place.split("›").pop()!.trim(), before: c.before, after: c.after }))),
    says: <NativeSays own={part.does?.(op) ?? null} said={nativeDoes(op)} />, whatLabel: "What changes", runs: [], plainWhat: true,
    what: (ready) => <NativeWhat op={op} part={part} read={ready?.read} look={look} />,
    facts: (ready) => part.more?.(op, ready?.read, pcName, look, word),
    folds: () => null,
    amber: { risk: <>{nativeRisk[tier]}{reasons.length > 0 && <ul className="cc-plain cc-reasons">{reasons.map((r) => <li key={r}>{r}</li>)}</ul>}</>, undo: part.undo?.(op) ?? (part.back && tier < 3 ? `Yes. ${part.back(op, look)}` : nativeBack), noUndo: false, saved: !part.undo },
    red: {
      kind: own?.kind ?? "lowers", reasons: verdict?.status === "allowed" ? redReasons(verdict) : [], risk: nativeRisk[3],
      undo: own?.undo ?? `${nativeBack} Until you undo it, the ${word} is less protected.`, noUndo: own?.noUndo ?? false, words: own?.words, instead: own?.instead,
    },
    exact: `This is exactly what changes on ${pcName}.`,
    confirm: (ready) => part.confirm?.(op, ready?.read) ?? null,
    ...(part.checked ? { checked: (ready?: Ready) => part.checked!(op, ready?.read) } : {}),
  };
}

/** How the card shows this step, or null for a native op this app doesn't know. */
export function lookOf(step: HelperStep, verdict: Verdict | undefined, pcName: string, word: string, looks?: ScreenLook[], recipe?: RecipeStep, rigBuilt?: { title: string }): Look | null {
  if (step.kind === "command") return commandLook(step.cmd, verdict, pcName, word, recipe, rigBuilt);
  const native = nativeOf(step.op, looks);
  return native && nativeLook(native, verdict, pcName, word);
}

/** A step's heading, as its card shows it and the changes log keeps it. */
export function stepHeadline(step: HelperStep | RecipeStep, commands: FoundCommand[] = [], looks?: ScreenLook[], word = "PC"): string {
  if (step.kind === "recipe") return recipeOf(step.id) ? recipeDoes(step).replace(/\.$/, "") : "A change";
  if (step.kind === "command") return headline(step.cmd, commands, word);
  const native = nativeOf(step.op, looks);
  return native ? native.part.title(native.op, native.look) : "A change";
}
