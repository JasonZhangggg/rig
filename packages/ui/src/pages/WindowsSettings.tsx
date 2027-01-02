// Windows: its settings, its safety, sleep and wake, and the apps on it, a tab each. Settings has every Windows setting Rig
// knows that can do something on this PC. It opens on a search, the changes people make together, and a tile for each
// group ("#windows/privacy"); a group shows its settings and what each is set to now. The page only shows. A row opens the setting's sheet: what it is, the values to pick, and the same
// card the chat shows, read first, made only once approved, and undone from the card or from Changes. Another page
// opens one with openDetail("windows", recipe id). Ask can make every one of them too.

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  CLEAR_TEMP_STEP, CLEAR_TEMP_WORDS, clearTempShown, copiedSet, GROUP_TITLES, memoryGbOf, readShown, recipeDoes, recipeOf, recipeValueWords, settingApplies, settingChanged, settingGroups, settingNowWords, settingStateWords, settingUnsure, setRow, setRows, setWhy, storeAppRows, storeAppStep,
  type Change, type Recipe, type RecipeSet, type RecipeStep, type Route, type SetRow, type SettingNow, type SettingRow, type SettingsPC, type SettingsRead, type StoreAppRow,
} from "@rig/core";
import { RecipeCard, SetCards } from "../components/change";
import { DetailSheet, useDetail } from "../components/DetailSheet";
import { PageRow, PageRows, PageSection, PageTiles, type PageTile } from "../components/PageList";
import { CheckAgain, ReadFailed, useRead, type Read } from "../reads";
import { useActions, useAppSelector, useMachineWord, useUI } from "../state";
import { useHere } from "./logs/Recorder";
import { KeyboardMouse, keyboardMouseShown } from "./windows/KeyboardMouse";
import { ABOUT, ABOUT_TITLE, useWindowsLine, useWindowsName } from "./windows/WindowsSheet";
import { ToolRow } from "../components/sheet";
import { TabsHead } from "../components/TabsHead";
import { AppsTab } from "./apps/AppsTab";
import { SafetyTab } from "./safety/SafetyTab";
import { SleepWakeTab } from "./sleep/SleepWakeTab";
import { StateLine } from "./PartPage";
import { useUnits } from "./sheets";
import { goBack, useKept } from "../nav";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const WHY = "You chose this on the Windows settings page.";
const APPS = "apps";
const APPS_TITLE = "Apps that come with Windows";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Everything the page's two views share: what was read, the PC, and what can be changed from here. */
interface Settings {
  from: Read<SettingsRead>;
  read: SettingsRead | null;
  pc: SettingsPC & { name: string };
  canSet: boolean;
  here: boolean;
  /** The keyboard and mouse switches that apply at once, in the Rig app on the PC itself. */
  live: boolean;
  copies: RecipeSet[];
}

/** What a setting is now, at the end of its row: a faint bar while the read goes on, quiet when it's as Windows comes. */
function state(row: SettingRow, reading: boolean, word: string): { end: ReactNode; quiet: boolean } {
  if (row.now.kind === "unread") return reading ? { end: <Waiting />, quiet: true } : { end: "Not read", quiet: true };
  return { end: settingStateWords(row.recipe, row.now, word), quiet: !settingChanged(row.recipe, row.now) };
}
const Waiting = () => <><span className="row-wait" /><span className="sr-only">Reading</span></>;

/** The values a person can pick. A number setting offers a few. */
function choices(r: Recipe): (string | number)[] {
  const p = Object.values(r.params)[0];
  return "values" in p ? p.values : [p.min, 200, 400].filter((v) => v >= p.min && v <= p.max);
}

const TABS: readonly [Route, string][] = [["windows", "Settings"], ["safety", "Safety"], ["sleep", "Sleep and wake"], ["apps", "Apps and setup"]];

export function WindowsSettings() {
  const { route } = useUI();
  if (route === "windows") return <SettingsTab />;
  return (
    <div className="page pg-focus">
      <TabsHead title="Windows" tabs={TABS} at={route} />
      {route === "safety" ? <SafetyTab /> : route === "sleep" ? <SleepWakeTab /> : <AppsTab />}
    </div>
  );
}

function SettingsTab() {
  const { client } = useActions();
  const here = useHere();
  const { sub } = useUI();
  const pc = useAppSelector((c) => ({ name: c.pc.name, kind: c.pc.kind, memoryGb: memoryGbOf(c.pc), os: c.pc.os, cpu: c.pc.parts?.cpu?.name, managed: c.pc.settings?.managed }), same);
  const canSet = here && client.caps.applyChanges && !!client.readSettings && !!client.previewStep && !!client.applyStep && !!client.undoStep;
  // A failure says what went wrong in a short line, without PowerShell's lines about where it happened.
  const from = useRead<SettingsRead>("windowsSettings", canSet && ((id, part) => client.readSettings!(id, part).catch((e: unknown) => { throw new Error(readShown(e instanceof Error ? e.message : String(e)).text); })));
  const read = from.state === "read" ? from.value : from.state === "reading" ? from.part ?? null : null;
  const others = useAppSelector((c) => c.data.pcs.filter((p) => p.id !== c.pc.id).map((p) => ({ id: p.id, name: p.name })), same);
  const [copies, setCopies] = useState<RecipeSet[]>([]);
  // Rig's settings on the person's other computers, to make here too. Only Rig's own settings, read from Changes.
  useEffect(() => {
    if (!canSet) return;
    let live = true;
    void Promise.all(others.map(async (o) => copiedSet(o, await client.changes(o.id).catch(() => [])))).then((sets) => { if (live) setCopies(sets.filter((x): x is RecipeSet => x !== null)); });
    return () => { live = false; };
  }, [canSet, client, others]);
  const all: Settings = { from, read, pc, canSet, here, copies, live: canSet && !!client.inputSettings };
  const group = sub && (sub === APPS || sub === ABOUT || Object.hasOwn(GROUP_TITLES, sub)) ? sub : null;
  return (
    <div className="page pg-focus tn-page ws-page">
      {group === ABOUT ? <About name={pc.name} /> : group ? <Group key={group} id={group} s={all} /> : <Every s={all} />}
    </div>
  );
}

/** With the keyboard and mouse switches live, precision applies at once there, so the recipe that waits for a sign out stays off the list. */
const rowsIn = (s: Settings, search = "") => settingGroups(s.read, s.pc, search).map((g) => ({ ...g, rows: g.rows.filter((r) => !(s.live && r.recipe.id === "mouseAcceleration")) }));

/** What's said over either view: where to go when it can't be read from here, and a read that failed or came back short. */
function Notes({ s }: { s: Settings }) {
  const short = s.from.state === "read" && !s.from.checking && !!s.read && (rowsIn(s).some((g) => g.rows.some((r) => r.now.kind === "unread")) || storeAppRows(s.read).some((a) => a.installed === undefined));
  return (
    <>
      {!s.here && <p className="callout">Open Rig on {s.pc.name} to see what each one is set to and change it. You can also ask Rig to change any of them.</p>}
      <ReadFailed read={s.from} what="the settings" className="callout warn" />
      {short && <p className="callout" role="status">Rig couldn't read some of these just now, so they say Not read. Check again to try once more.</p>}
    </>
  );
}

// ----- The first view: search, a few at once, every group -----

function Every({ s }: { s: Settings }) {
  const [search, setSearch] = useKept("windows.search", "");
  const [open, setOpen] = useDetail("windows");
  const searchId = useId();
  const word = useMachineWord();
  const changes = useAppSelector((c) => c.data.changes, Object.is);
  const go = (id: string) => { location.hash = `windows/${id}`; };
  const typed = search.trim() !== "";
  const sets = [...setRows(s.read, s.pc), ...s.copies.map((c) => setRow(c, s.read, s.pc)).filter((r) => r.todo.length > 0 || r.made > 0)];
  const reading = s.from.state === "reading";
  const windows = useWindowsName();
  const tiles: PageTile[] = [
    ...rowsIn(s).map((g): PageTile => {
      const rows = g.rows.filter(settingApplies), changed = rows.filter((r) => settingChanged(r.recipe, r.now)).length;
      const n = rows.length + (g.group === "system" ? 1 : 0);
      return { id: g.group, label: g.title, value: g.group === "input" && s.live ? "Pointer, keys and text size" : `${n} setting${n === 1 ? "" : "s"}${changed ? `, ${changed} changed` : ""}`, onOpen: () => go(g.group), goes: true };
    }),
    { id: APPS, label: APPS_TITLE, value: appsLine(storeAppRows(s.read)), onOpen: () => go(APPS), goes: true },
    ...(windows ? [{ id: ABOUT, label: ABOUT_TITLE, value: windows, onOpen: () => go(ABOUT), goes: true }] : []),
  ];
  return (
    <>
      <TabsHead title="Windows" tabs={TABS} at="windows" end={s.from.state === "read" && <CheckAgain read={s.from} className="btn sm ghost" />} />
      <div className="tn-main">
        <div className="ws-search">
          <label className="sr-only" htmlFor={searchId}>Search settings</label>
          <input id={searchId} className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search settings, like dark mode or Copilot" maxLength={60} />
        </div>
        <Notes s={s} />
        {typed ? <Found search={search} s={s} onOpen={setOpen} go={go} /> : (
          <>
            <PageSection id="ws-all" title="Every setting"><PageTiles label="Every setting" tiles={tiles} /></PageSection>
            <PageSection id="ws-sets" title="A few at once">
              <PageRows label="A few at once">
                {sets.map((row) => (
                  <PageRow key={row.set.id} title={row.set.title} line={row.todo.length ? row.todo.map((x) => recipeOf(x.id)!.title).join(", ") : "Everything in it is set."}
                    end={reading ? <Waiting /> : !s.read ? undefined : row.todo.length ? `${row.todo.length} to change` : "All set"} quiet={!row.todo.length} onOpen={() => setOpen(`set:${row.set.id}`)} />
                ))}
              </PageRows>
            </PageSection>
          </>
        )}
      </div>
      <Sheet open={open} s={s} sets={sets} changes={changes} word={word} onClose={() => setOpen(null)} />
    </>
  );
}

const appsLine = (rows: StoreAppRow[]) => {
  const n = rows.filter((r) => r.installed).length;
  return rows.some((r) => r.installed === undefined) ? "Remove the ones you don't use" : n ? `${n} installed` : "None installed";
};

/** What a search finds, in every group at once. One that can't change on this PC is still found, and says why. */
function Found({ search, s, onOpen, go }: { search: string; s: Settings; onOpen: (id: string) => void; go: (id: string) => void }) {
  const groups = rowsIn(s, search).filter((g) => g.rows.length > 0);
  const apps = storeAppRows(s.read, search), temp = clearTempShown(search), keys = s.live && keyboardMouseShown(search);
  const n = groups.reduce((t, g) => t + g.rows.length, 0) + apps.length + Number(temp) + Number(keys);
  if (!n) return <p className="muted tn-empty" role="status">No setting matches “{search}”. Try another word, or ask Rig.</p>;
  return (
    <PageSection id="ws-found" title={`${n} match${n === 1 ? "es" : ""}`}>
      <PageRows label="Settings found">
        {keys && <PageRow title="Pointer, keys and text size" line="Keyboards, pointer speed, key repeat, text and pointer size" goes onOpen={() => go("input")} />}
        {groups.flatMap((g) => g.rows.map((row) => <SettingLine key={row.recipe.id} row={row} s={s} onOpen={onOpen} />))}
        {apps.map((row) => <StoreAppLine key={row.app.package} row={row} s={s} onOpen={onOpen} />)}
        {temp && <TempLine onOpen={onOpen} />}
      </PageRows>
    </PageSection>
  );
}

// ----- One group -----

function Group({ id, s }: { id: string; s: Settings }) {
  const [open, setOpen] = useDetail("windows");
  const word = useMachineWord();
  const h = useRef<HTMLHeadingElement>(null);
  // Picking a tile takes it off the page, so the keyboard goes to the group's name.
  useEffect(() => { if (!document.activeElement || document.activeElement === document.body) h.current?.focus({ preventScroll: true }); }, []);
  const isApps = id === APPS;
  const rows = isApps ? [] : rowsIn(s).find((g) => g.group === id)!.rows.filter(settingApplies);
  const changed = rows.filter((r) => settingChanged(r.recipe, r.now)).length;
  // Rig says a setting is as Windows sets it only where it knows what that is.
  const unsure = rows.some((r) => settingUnsure(r.recipe, r.now));
  const title = isApps ? APPS_TITLE : GROUP_TITLES[id as keyof typeof GROUP_TITLES];
  const keys = id === "input" && s.live;
  const list = (
    <PageRows label={keys ? "More" : title}>
      {rows.map((row) => <SettingLine key={row.recipe.id} row={row} s={s} onOpen={setOpen} />)}
      {id === "system" && <TempLine onOpen={setOpen} />}
      {isApps && storeAppRows(s.read).map((row) => <StoreAppLine key={row.app.package} row={row} s={s} onOpen={setOpen} />)}
    </PageRows>
  );
  return (
    <>
      <div className="page-head">
        <div>
          <BackToAll />
          <h1 ref={h} tabIndex={-1}>{title}</h1>
          <p className="sub">{isApps ? "Undo installs a fresh copy, without its data and settings."
            : keys ? "The pointer, keys and sizes change at once, with no signing out."
              : changed ? `${changed} changed from how Windows comes.${unsure ? "" : " The rest are as Windows sets them."}` : s.read && !unsure ? "All as Windows sets them." : `What Windows is set to on ${s.pc.name}.`}</p>
        </div>
        {s.from.state === "read" && <CheckAgain read={s.from} className="btn sm ghost" />}
      </div>
      <div className="tn-main">
        <Notes s={s} />
        {keys && <KeyboardMouse />}
        {keys ? <PageSection id="ws-more" title="More">{list}</PageSection> : list}
      </div>
      <Sheet open={open} s={s} sets={[]} changes={[]} word={word} onClose={() => setOpen(null)} />
    </>
  );
}

const BackToAll = () => (
  <button type="button" className="lr-back" onClick={() => goBack("windows")}>
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 4l-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
    Windows settings
  </button>
);

/** What Windows this is, whole: nothing here changes anything. Its head is a part's. */
function About({ name }: { name: string }) {
  const { def, units, unit } = useUnits("windows");
  const line = useWindowsLine(unit);
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (!document.activeElement || document.activeElement === document.body) h.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className="part-page ws-about">
      <div className="page-head part-head"><div className="part-head-text">
        <BackToAll />
        <div className="ps-kind"><p className="part-kind">{ABOUT_TITLE}</p></div>
        <h1 ref={h} tabIndex={-1}>{unit?.name || "Windows"}</h1>
        <StateLine {...line} />
      </div></div>
      <ToolRow>
        <div className="part-body">
          {/* Windows isn't one of the PC's parts, so it has no readings or specs beside these. */}
          {def && unit ? <def.Page id="windows" part={{ type: "Windows", name: unit.name, specs: [], modelSource: "generic", manual: [] }} sheet="windows" unit={unit} units={units} />
            : <p className="ps-card ps-strip-note">Rig shows this once the Rig app on {name} has read it.</p>}
        </div>
      </ToolRow>
    </div>
  );
}

function SettingLine({ row, s, onOpen }: { row: SettingRow; s: Settings; onOpen: (id: string) => void }) {
  const word = useMachineWord();
  const now = state(row, s.from.state === "reading", word);
  // In a search, one this PC can't use says so in place of its value.
  const no = row.misfit && !settingApplies(row);
  return <PageRow title={row.recipe.title} line={cap(row.recipe.when)} end={no ? row.misfit : now.end} quiet={!!no || now.quiet} onOpen={() => onOpen(row.recipe.id)} />;
}

function StoreAppLine({ row, s, onOpen }: { row: StoreAppRow; s: Settings; onOpen: (id: string) => void }) {
  const end = row.installed === undefined ? (s.from.state === "reading" ? <Waiting /> : "Not read") : row.installed === null ? "Not installed" : "Installed";
  return <PageRow title={row.app.title} line={cap(row.app.does)} end={end} quiet={!row.installed} onOpen={s.canSet && row.installed ? () => onOpen(`app:${row.app.package}`) : undefined} />;
}

const TempLine = ({ onOpen }: { onOpen: (id: string) => void }) => <PageRow title={CLEAR_TEMP_WORDS.place} line={CLEAR_TEMP_WORDS.does} end="Clear" quiet onOpen={() => onOpen("temp")} />;

// ----- The sheets -----

function Sheet({ open, s, sets, changes, word, onClose }: { open: string | null; s: Settings; sets: SetRow[]; changes: Change[]; word: string; onClose: () => void }) {
  // As it was opened, so the steps left to make don't go from under the card as each is made.
  const held = useRef<{ id: string; row: SetRow } | null>(null);
  if (!open) { held.current = null; return null; }
  if (open === "temp") {
    return (
      <DetailSheet title="Clear your temp files" line={CLEAR_TEMP_WORDS.does} onClose={onClose}>
        {s.canSet ? <RecipeCard step={CLEAR_TEMP_STEP} title="Clear your temp files" why={WHY} tidy onClose={onClose} onChanged={() => undefined} /> : <Elsewhere s={s} />}
      </DetailSheet>
    );
  }
  if (open.startsWith("set:")) {
    const row = sets.find((r) => `set:${r.set.id}` === open);
    if (!row) return null;
    if (held.current?.id !== open && s.read) held.current = { id: open, row };
    return <SetSheet key={open} row={row} first={held.current?.row ?? row} made={changes.filter((c) => c.status === "applied" && c.why === setWhy(row.set))} s={s} word={word} onClose={onClose} />;
  }
  if (open.startsWith("app:")) {
    const app = storeAppRows(s.read).find((r) => `app:${r.app.package}` === open)?.app;
    return app && s.canSet ? (
      <DetailSheet title={`Remove ${app.title}`} line={cap(app.does)} onClose={onClose}>
        <RecipeCard step={storeAppStep(app)} title={`Remove ${app.title}`} why={WHY} tidy onClose={onClose} onChanged={s.from.again} />
      </DetailSheet>
    ) : null;
  }
  const row = settingGroups(s.read, s.pc).flatMap((g) => g.rows).find((r) => r.recipe.id === open);
  return row ? <SettingSheet key={open} row={row} s={s} word={word} onClose={onClose} /> : null;
}

const Elsewhere = ({ s }: { s: Settings }) => <p className="muted">Open Rig on {s.pc.name} to change it, or ask Rig.</p>;

/** Rig's set: what's left to make, each on its own card, and Undo for what it made. */
function SetSheet({ row, first, made, s, word, onClose }: { row: SetRow; first: SetRow; made: Change[]; s: Settings; word: string; onClose: () => void }) {
  const { toggleChange } = useActions();
  const [busy, setBusy] = useState(false);
  const undo = async () => { setBusy(true); try { for (const c of made) await toggleChange(c.id); } finally { setBusy(false); } };
  const left = first.unfit ? ` ${first.unfit} ${first.unfit === 1 ? "does" : "do"} nothing on this ${word}, so ${first.unfit === 1 ? "it's" : "they're"} left out.` : "";
  return (
    <DetailSheet title={row.set.title} onClose={onClose}
      line={!s.read ? undefined : `${first.todo.length ? `${first.todo.length} to change` : `Everything in it is set on this ${word}.`}${left}`}
      actions={made.length > 0 && s.canSet ? <button type="button" className="btn" aria-label={busy ? undefined : `Undo ${row.set.title}`} disabled={busy} onClick={() => void undo()}>{busy ? "Undoing…" : made.length === 1 ? "Undo it" : `Undo all ${made.length}`}</button> : undefined}>
      {!s.canSet ? <><ul className="ws-names">{first.todo.map((x) => <li key={x.id}>{recipeDoes(x)}</li>)}</ul><Elsewhere s={s} /></>
        : !s.read ? <p className="muted">Rig reads what they're set to now first.{s.from.state === "failed" ? " That didn't work this time, so close this and try again." : ""}</p>
        : first.todo.length > 0 && <SetCards steps={first.todo} label={row.set.title} why={setWhy(row.set)} titleOf={(st) => recipeDoes(st).replace(/\.$/, "")} onClose={onClose} onChanged={s.from.again} />}
    </DetailSheet>
  );
}

/** What a setting is now, for its sheet: the value itself, saying when it's the one Windows comes with. */
const nowLine = (r: Recipe, now: SettingNow, word: string) => (now.kind === "unread" ? "Rig hasn't read what it's set to yet." : `Now: ${settingNowWords(r, now, word)}.`);

/**
 * One setting. The value to change to is picked already where there's an obvious one (the one it isn't now), so what it
 * does, the risk and the undo show at once; the other values are a click away. A value that does nothing on this PC
 * can't be picked, with why.
 */
function SettingSheet({ row, s, word, onClose }: { row: SettingRow; s: Settings; word: string; onClose: () => void }) {
  const r = row.recipe;
  const name = Object.keys(r.params)[0];
  const now = row.now.kind === "value" || row.now.kind === "own" ? row.now.value : row.now.kind === "windows" ? r.windows : undefined;
  const offered = choices(r);
  // A policy for the whole PC wins over the person's own setting, so nothing set here would change it.
  const held = row.now.kind === "own" && !!r.own?.forEveryone;
  const blocked = (v: string | number) => row.locked || held || (row.misfit !== null && v !== r.windows);
  const free = offered.filter((v) => !blocked(v) && v !== now);
  // Where Rig can't say what it is now, turning it off is what people come for.
  const first = (now === undefined ? free.find((v) => v === "off") : undefined) ?? free.find((v) => v !== r.windows) ?? free[0];
  const [picked, setPicked] = useState<RecipeStep | null>(first !== undefined ? { kind: "recipe", id: r.id, params: { [name]: first } } : null);
  return (
    <DetailSheet title={r.title} line={nowLine(r, row.now, word)} onClose={onClose}>
      <div className="ws-setting">
        <p>{cap(r.when)}.</p>
        {r.fits?.note && <p>{cap(r.fits.note)}.</p>}
        {row.locked ? <p>A work or school manages this {word}, and this setting is theirs to change. Ask whoever manages it.</p> : row.misfit && <p>{row.misfit}, so Rig doesn't offer the change on this {word}. Putting Windows' own setting back is always open.</p>}
        {held && !row.locked && <p>It's turned off for everyone who uses this {word}. If Rig did that, undo it from Changes.</p>}
        {(!s.canSet || !picked) && row.caution && <p>{row.caution}</p>}
        {!s.canSet ? <Elsewhere s={s} /> : (
          <>
            {offered.length > 1 && (
              <fieldset className="ws-values">
                <legend>Change it to</legend>
                {offered.map((v) => (
                  <label key={String(v)} className={`ws-value${blocked(v) ? " off" : ""}`}>
                    <input type="radio" name={`ws-${r.id}`} value={String(v)} disabled={blocked(v) || v === now}
                      checked={picked?.params[name] === v} onChange={() => setPicked({ kind: "recipe", id: r.id, params: { [name]: v } })} />
                    <span>
                      <b>{recipeValueWords(r, v)}</b>{v === now && <span className="faint"> · now</span>}{v === r.windows && v !== now && <span className="faint"> · Windows default</span>}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            {picked
              ? <RecipeCard key={JSON.stringify(picked)} step={picked} title={`${r.title}: ${recipeValueWords(r, picked.params[name])}`} why={WHY} tidy onClose={onClose} onChanged={s.from.again} />
              : !row.misfit && !held && <p>There's nothing else to change it to.{offered.length === 1 ? " To go back, undo the change from Changes." : ""}</p>}
          </>
        )}
      </div>
    </DetailSheet>
  );
}
