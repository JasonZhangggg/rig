// Ready for games, under the games on the Games page: one verdict ("Ready for games: 5 of 7"), then a row for each
// setting that could help, with what it does for games, its value now → what Rig suggests, and its own Change. What's
// already set, and what only suits some screens, is one row that opens the rest in the side sheet. A change goes through the machinery that owns it (packages/core/src/gameReady.ts): a catalog fix through the review
// sheet, a recipe or the DirectX op on Rig's card under its row. Once Rig has changed a row, the row offers Undo, from
// the same change in Changes. Only in the Rig app on the PC itself: the website can't read these.

import { useState } from "react";
import { readyRows, readyVerdict, type Change, type FirmwareState, type GameReadyRead, type HelperStep, type ReadyRow, type RecipeStep, type Step } from "@rig/core";
import { RecipeCard } from "../../components/change";
import { DetailSheet, useDetail } from "../../components/DetailSheet";
import { OpenRow, OpenRows, RowCard } from "../../components/OpenRows";
import { ReviewButton } from "../../components/ReviewButton";
import { ReadFailed, readValue, useHoldBack, useRead } from "../../reads";
import { followLink } from "../shared";
import { useActions, useData, useStillPC } from "../../state";
import { useHere } from "../logs/Recorder";
import { OpenButton, OpenCard } from "../../components/InPlace";

/** Two steps make the same kind of change: the same kind of fix, recipe or op. A recipe can be stored as the command it compiles to. */
function sameStep(a: Step, b: Step): boolean {
  if (a.kind === "fix" && b.kind === "fix") return a.call.kind === b.call.kind;
  if (a.kind === "native" && b.kind === "native") return JSON.stringify(a.op) === JSON.stringify(b.op);
  const recipeId = (s: Step) => (s.kind === "recipe" ? s.id : s.kind === "command" ? (/HwSchMode/.test(s.cmd.run) ? "hags" : /HistoricalCaptureEnabled/.test(s.cmd.run) ? "backgroundRecording" : null) : null);
  return recipeId(a) !== null && recipeId(a) === recipeId(b);
}

/** The newest change still made that made this row ready, for its Undo. */
function madeBy(row: ReadyRow, changes: Change[]): Change | undefined {
  return row.ready && row.want ? changes.find((c) => c.status === "applied" && c.applied.some((a) => sameStep(a.step as Step, row.want!))) : undefined;
}

/** How long a setting Rig changed keeps its row, with Undo, before it joins the ones that are set. */
const JUST = 864e5;

/** Nothing read yet: what the rows are named and why they matter is known all the same. */
const ASSUMED = { secureBoot: "on", tpm: "on" } as const;
const NOT_READ: GameReadyRead = { hags: null, dx: null, capture: null, history: null, policy: null, build: null };

export function GameReady() {
  const { client, toggleChange, set, go } = useActions();
  const pc = useStillPC();
  const here = useHere();
  const { changes } = useData("changes");
  // The row whose card is open, and which list it was opened in: "gr-card:hags", or "gr-rest:vrr" in the sheet.
  const [open, setOpen] = useState<string | null>(null);
  const [sheet, setSheet] = useDetail("games");
  const from = useRead<GameReadyRead>("gameReady", here && client.gameReady && ((id) => client.gameReady!(id)));
  // Secure Boot and the security chip come from the slower firmware read; the list waits for both, so no row lands above another.
  const fw = useRead<FirmwareState | null>("firmware", here && client.firmware && ((id) => client.firmware!(id)));
  const wait = useHoldBack(fw), firmware = readValue(fw);
  const rowsOf = (read: GameReadyRead) => readyRows({ read, firmware: wait ? ASSUMED : firmware, gameMode: pc.settings?.gameMode, plans: pc.settings?.powerPlans, displays: pc.displays ?? [], kind: pc.kind });
  if (from.state === "off") return null;
  if (from.state !== "read" || wait) {
    // Its own answer can be in while the firmware's isn't: that's still reading.
    const reading = from.state !== "failed";
    return (
      <RowCard id="gr-h" title={reading ? "Checking the settings games care about…" : "Rig couldn't read the settings games care about"}>
        <ReadFailed read={from} what="them" said />
        {/* The first time, the rows' names hold their room, so the page keeps its length when the values come. */}
        {reading && <OpenRows label="Settings for games">{rowsOf(NOT_READ).map((r) => <OpenRow key={r.id} title={r.name} line={r.why} />)}</OpenRows>}
      </RowCard>
    );
  }
  const rows = rowsOf(from.value);
  const v = readyVerdict(rows), now = Date.now();
  const has = (part?: string) => !part || !!pc.parts?.[part];
  const why = (r: ReadyRow) => `You chose ${r.name} from Ready for games on the Games page.`;
  // One Rig just changed keeps its row, with its Undo.
  const listed = (r: ReadyRow) => open === `gr-card:${r.id}` || (open !== `gr-rest:${r.id}` && (r.ready ? now - Date.parse(madeBy(r, changes)?.at ?? "1970") < JUST : !r.maybe));
  const rest = rows.filter((r) => !listed(r));
  const row = (r: ReadyRow, id: "gr-card" | "gr-rest") => {
    const made = madeBy(r, changes), key = `${id}:${r.id}`;
    // What to know before a change is on its card, once it's opened. A change made elsewhere says it here.
    const cards = !!r.step && r.step.kind !== "fix";
    return (
      <OpenRow key={r.id} title={r.name} line={[r.why, r.suggest && !cards && r.note].filter(Boolean).join(" ")}
        state={r.suggest ? <>{r.now} <span aria-hidden="true">→</span><span className="sr-only">, Rig suggests</span> <b>{r.suggest}</b></> : r.now}
        action={r.step ? (r.step.kind === "fix" ? <ReviewButton steps={[r.step]} why={why(r)} label={`Change: ${r.name}`}>Change…</ReviewButton>
          : <OpenButton id={id} open={open === key} label={`Change: ${r.name}`} onToggle={() => setOpen(open === key ? null : key)}>Change…</OpenButton>)
          : r.open && has(r.open.part) ? <button type="button" className="btn sm" onClick={() => followLink(r.open!, { set, go })}>{r.open.label}</button>
            : made && <button type="button" className="btn sm" aria-label={`Undo: ${r.name}`} onClick={() => void toggleChange(made.id)}>Undo</button>}
        card={open === key && cards && (
          <OpenCard id={id}>
            {(r.note || r.when) && <p className="gr-when">{[r.note, r.when && `Takes effect ${r.when}.`].filter(Boolean).join(" ")}</p>}
            <RecipeCard step={r.step as HelperStep | RecipeStep} title={`${r.name}: ${r.suggest}`} why={why(r)} onClose={() => setOpen(null)} onChanged={from.again} />
          </OpenCard>
        )} />
    );
  };
  return (
    <RowCard id="gr-h" title={v.headline}>
      <ReadFailed read={from} what="the settings games care about" />
      <OpenRows label="Settings for games">
        {rows.filter(listed).map((r) => row(r, "gr-card"))}
        {rest.length > 0 && <OpenRow title={rest.some((r) => !r.ready) ? "The rest is set, or depends on your screen" : "The rest is set"} line={rest.map((r) => r.name).join(", ")} onOpen={() => setSheet("rest")} />}
      </OpenRows>
      {sheet === "rest" && (
        <DetailSheet title="Ready for games" line={v.headline.replace(/^Ready for games: /, "").replace(/^./, (c) => c.toUpperCase())} onClose={() => { setSheet(null); setOpen(null); }}>
          <div className="rows-card gr-rest"><OpenRows label="Settings that are set">{rest.map((r) => row(r, "gr-rest"))}</OpenRows></div>
        </DetailSheet>
      )}
    </RowCard>
  );
}
