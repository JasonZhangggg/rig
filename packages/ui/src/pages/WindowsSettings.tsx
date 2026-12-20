// Windows settings: every Windows setting Rig knows, grouped, with what each is set to now. The page only shows.
// Change opens the setting in a dialog of its own: what it does, the risk and the undo first, in plain words, then the
// same card the chat shows, read first, made only once approved, and undone from the card or from Changes. The paths and
// scripts wait under Technical details. Ask can make every one of them too.

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CLEAR_TEMP_STEP, CLEAR_TEMP_WORDS, clearTempShown, copiedSet, GROUP_TITLES, memoryGbOf, readShown, recipeDoes, recipeOf, recipeValueWords, settingGroups, settingStateWords, setRow, setRows, setWhy, type RecipeSet, storeAppRows, storeAppStep, type SetRow, type Recipe, type RecipeStep, type SettingNow, type SettingRow, type SettingsRead, type StoreAppRow } from "@rig/core";
import { RecipeCard, SetCards } from "../components/change";
import { Close } from "../components/common";
import { useModal } from "../components/modal";
import { Row, Rows } from "../components/Rows";
import { useActions, useAppSelector, useMachineWord } from "../state";
import { useHere } from "./logs/Recorder";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const WHY = "You chose this on the Windows settings page.";

/** A recipe value as a person reads it: its word, or a number with its unit. */
const valueWords = recipeValueWords;

/**
 * A row's state, in the one column every row lines up on: a faint bar while the read goes on, a quiet "Not read" once
 * it's over without the value, or the state itself, like On, Off or Windows default.
 */
function State({ text, reading, tone }: { text?: string; reading?: boolean; tone?: "quiet" | "look" }) {
  if (text === undefined) {
    return reading
      ? <span className="row-fig ws-state"><span className="row-wait" /><span className="sr-only">Reading</span></span>
      : <span className="row-fig ws-state quiet">Not read</span>;
  }
  return <span className={`row-fig ws-state${tone ? ` ${tone}` : ""}`}>{text}</span>;
}

const toneOf = (now: SettingNow) => (now.kind === "other" ? "look" : now.kind === "windows" || now.kind === "absent" ? "quiet" : undefined);

/** The values a person can pick, each with Rig's sentence for it. A number setting offers a few. */
function choices(r: Recipe): { value: string | number; does: string }[] {
  const [name, p] = Object.entries(r.params)[0];
  const values: (string | number)[] = "values" in p ? p.values : [p.min, 200, 400].filter((v) => v >= p.min && v <= p.max);
  return values.map((value) => ({ value, does: recipeDoes({ kind: "recipe", id: r.id, params: { [name]: value } }) }));
}

/**
 * A change in a dialog of its own, over the page: its title, one line about it, then the change. Tab stays inside,
 * Escape or Close puts it away, and focus goes back to the button that opened it.
 */
export function ChangeDialog({ label, title, sub, onClose, children }: { label: string; title: string; sub?: ReactNode; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const id = useId();
  useModal(box, true);
  // Focus starts on the dialog itself, so a screen reader reads its heading first and no button looks picked.
  useEffect(() => { sheet.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); onClose(); } };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="scrim" ref={box} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={sheet} tabIndex={-1} className="sheet ws-sheet" role="dialog" aria-modal="true" aria-labelledby={`${id}h`} aria-describedby={sub ? `${id}p` : undefined}>
        <div className="sheet-head ws-sheet-head">
          <span className="label">{label}</span>
          <h2 id={`${id}h`} className="plain-h">{title}</h2>
          {sub && <p id={`${id}p`} className="muted">{sub}</p>}
          <button type="button" className="btn ghost sm ws-x" aria-label="Close" onClick={onClose}><Close size={16} /></button>
        </div>
        <div className="ws-sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function WindowsSettings() {
  const { client, toggleChange } = useActions();
  const changes = useAppSelector((c) => c.data.changes, Object.is);
  const here = useHere();
  const word = useMachineWord();
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name, kind: c.pc.kind, memoryGb: memoryGbOf(c.pc) }), (a, b) => JSON.stringify(a) === JSON.stringify(b));
  const canSet = here && client.caps.applyChanges && !!client.readSettings && !!client.previewStep && !!client.applyStep && !!client.undoStep;
  const [read, setRead] = useState<SettingsRead | null>(null);
  const [reading, setReading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const searchId = useId();
  const others = useAppSelector((c) => c.data.pcs.filter((p) => p.id !== c.pc.id).map((p) => ({ id: p.id, name: p.name })), (a, b) => JSON.stringify(a) === JSON.stringify(b));
  const [copies, setCopies] = useState<RecipeSet[]>([]);
  // Rig's settings on the person's other computers, to make here too. Only Rig's own settings, read from Changes.
  useEffect(() => {
    if (!canSet) return;
    let live = true;
    void Promise.all(others.map(async (o) => copiedSet(o, await client.changes(o.id).catch(() => [])))).then((sets) => { if (live) setCopies(sets.filter((x): x is RecipeSet => x !== null)); });
    return () => { live = false; };
  }, [canSet, client, others]);

  const readAll = useCallback(async () => {
    if (!canSet) return;
    setReading(true);
    setFailed(null);
    // A failure says what went wrong in a short line, without PowerShell's lines about where it happened.
    try { setRead(await client.readSettings!(pc.id, setRead)); } catch (e) { setFailed(readShown(e instanceof Error ? e.message : String(e)).text); } finally { setReading(false); }
  }, [canSet, client, pc.id]);
  useEffect(() => { void readAll(); }, [readAll]);

  const groups = settingGroups(read, pc, search);
  const apps = storeAppRows(read, search);
  const clean = clearTempShown(search);
  const sets = search.trim() ? [] : [...setRows(read, pc), ...copies.map((c) => setRow(c, read, pc)).filter((r) => r.todo.length > 0 || r.made > 0)];
  const madeBy = (row: SetRow) => changes.filter((c) => c.status === "applied" && c.why === setWhy(row.set));
  const undoSet = async (row: SetRow) => {
    for (const c of madeBy(row)) await toggleChange(c.id);
    await readAll();
  };
  const close = useCallback(() => setOpen(null), []);
  const changed = useCallback(() => void readAll(), [readAll]);
  const openSet = sets.find((r) => `set:${r.set.id}` === open && r.todo.length > 0);
  const openRow = groups.flatMap((g) => g.rows).find((r) => r.recipe.id === open);
  const openApp = apps.find((r) => `app:${r.app.package}` === open)?.app;
  return (
    <div className="page pg-focus tn-page ws-page">
      <div className="page-head">
        <div>
          <h1>Windows settings</h1>
          <p className="sub">What Windows is set to on {pc.name}. Change one to see exactly what changes first; you can undo it.</p>
        </div>
        {canSet && <button className="btn sm ghost" type="button" disabled={reading} onClick={() => void readAll()}>{reading ? "Reading…" : "Read again"}</button>}
      </div>
      <div className="tn-main">
        <div className="ws-search">
          <label className="sr-only" htmlFor={searchId}>Search settings</label>
          <input id={searchId} className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search, like dark mode or Copilot" maxLength={60} />
        </div>
        {!here && <p className="callout">Open Rig on {pc.name} to see what each one is set to and change it. You can also ask Rig to change any of them.</p>}
        {failed && <p className="callout warn" role="status">Rig couldn't read the settings, so it doesn't show what they are now. {failed}</p>}
        {!failed && !reading && read && (groups.some((g) => g.rows.some((r) => r.now.kind === "unread")) || apps.some((a) => a.installed === undefined)) && (
          <p className="callout" role="status">Rig couldn't read some of these just now, so they say Not read. Read again to try once more.</p>
        )}
        {sets.length > 0 && (
          <section className="card tn-card" aria-labelledby="ws-sets">
            <div className="card-head"><h2 id="ws-sets">A few at once</h2></div>
            <Rows>
              {sets.map((row) => (
                <SetLine key={row.set.id} row={row} read={!!read} canSet={canSet} word={word} undoable={madeBy(row).length}
                  onOpen={() => setOpen(`set:${row.set.id}`)} onUndo={() => void undoSet(row)} />
              ))}
            </Rows>
          </section>
        )}
        {groups.length === 0 && apps.length === 0 && !clean && <p className="muted tn-empty">No setting matches “{search}”. Try another word, or ask Rig.</p>}
        {groups.map((g) => (
          <section key={g.group} className="card tn-card ws-cols" aria-labelledby={`ws-${g.group}`}>
            <div className="card-head"><h2 id={`ws-${g.group}`}>{g.title} <span className="faint num">{g.rows.length}</span></h2></div>
            <Rows>
              {g.rows.map((row) => (
                <SettingLine key={row.recipe.id} row={row} reading={reading} word={word} canSet={canSet} onOpen={() => setOpen(row.recipe.id)} />
              ))}
            </Rows>
          </section>
        ))}
        {apps.length > 0 && (
          <section className="card tn-card ws-cols" aria-labelledby="ws-store-apps">
            <div className="card-head"><h2 id="ws-store-apps">Store apps that come with Windows <span className="faint num">{apps.length}</span></h2></div>
            <p className="muted ws-note">Removing one takes Rig's strongest check. Undo installs a fresh copy from the Store, without the app's own data and settings.</p>
            <Rows>
              {apps.map((row) => (
                <StoreAppLine key={row.app.package} row={row} reading={reading} canSet={canSet} onOpen={() => setOpen(`app:${row.app.package}`)} />
              ))}
            </Rows>
          </section>
        )}
        {clean && (
          <section className="card tn-card" aria-labelledby="ws-clean">
            <div className="card-head"><h2 id="ws-clean">Clean up</h2></div>
            <Rows>
              <Row name={CLEAR_TEMP_WORDS.place} title={CLEAR_TEMP_WORDS.place} meta={CLEAR_TEMP_WORDS.does} tag={<span className="chip warn">No undo</span>}
                details={<p className="muted">The card shows how much would go before you say yes. Deleted files can't come back, so it takes Rig's strongest check.</p>}
                action={canSet && <button className="btn sm" type="button" aria-haspopup="dialog" aria-label={`Review: ${CLEAR_TEMP_WORDS.place}`} onClick={() => setOpen("clearTemp")}>Review</button>} />
            </Rows>
          </section>
        )}
        <p className="tn-foot muted">You see every change first and say yes. Each one says whether it can be undone.</p>
      </div>
      {openRow && <ChangeSetting key={open} row={openRow} word={word} onClose={close} onChanged={changed} />}
      {openSet && (
        <ChangeDialog key={open} label="A few at once" title={openSet.set.title} sub={`${openSet.todo.length} ${openSet.todo.length === 1 ? "setting" : "settings"} to change, each on its own. Not now skips just that one.`} onClose={close}>
          <SetCards steps={openSet.todo} label={openSet.set.title} why={setWhy(openSet.set)} titleOf={(st) => recipeDoes(st).replace(/\.$/, "")} tidy onClose={close} onChanged={changed} />
        </ChangeDialog>
      )}
      {openApp && (
        <ChangeDialog key={open} label="Store apps that come with Windows" title={`Remove ${openApp.title}`} sub={cap(openApp.does)} onClose={close}>
          <RecipeCard step={storeAppStep(openApp)} title={`Remove ${openApp.title}`} why={WHY} tidy onClose={close} onChanged={changed} />
        </ChangeDialog>
      )}
      {open === "clearTemp" && clean && (
        <ChangeDialog key={open} label="Clean up" title="Clear your temp files" sub={CLEAR_TEMP_WORDS.does} onClose={close}>
          <RecipeCard step={CLEAR_TEMP_STEP} title="Clear your temp files" why={WHY} tidy onClose={close} onChanged={() => undefined} />
        </ChangeDialog>
      )}
    </div>
  );
}

function SettingLine({ row, reading, word, canSet, onOpen }: { row: SettingRow; reading: boolean; word: string; canSet: boolean; onOpen: () => void }) {
  const r = row.recipe;
  const tag = row.misfit ? <span className="chip">{row.misfit}</span> : row.caution ? <span className="chip warn">Read first</span> : null;
  const details = (row.caution || r.fits?.note || row.misfit) ? (
    <>
      {row.caution && <p className="muted">{row.caution}</p>}
      {r.fits?.note && <p className="muted">{cap(r.fits.note)}.</p>}
      {row.misfit && <p className="muted">{row.misfit}, so Rig doesn't offer the change on this {word}. Putting Windows' own setting back is always open.</p>}
    </>
  ) : undefined;
  return (
    <Row name={r.title} title={r.title} tag={tag} meta={cap(r.when)}
      figure={row.now.kind === "unread" ? <State reading={reading} /> : <State text={settingStateWords(r, row.now, word)} tone={toneOf(row.now)} />}
      details={details}
      action={canSet && <button className="btn sm" type="button" aria-haspopup="dialog" aria-label={`Change: ${r.title}`} onClick={onOpen}>Change</button>} />
  );
}

function SetLine({ row, read, canSet, word, undoable, onOpen, onUndo }: { row: SetRow; read: boolean; canSet: boolean; word: string; undoable: number; onOpen: () => void; onUndo: () => void }) {
  const names = row.todo.map((s) => recipeOf(s.id)!.title).join(", ");
  const meta = !read ? `${row.todo.length} settings: ${names}.`
    : row.todo.length ? `${row.todo.length} still to change: ${names}.${row.made ? ` ${row.made} already set.` : ""}`
      : "All set on this " + word + ".";
  const left = row.unfit ? ` ${row.unfit} ${row.unfit === 1 ? "isn't" : "aren't"} meant for this ${word}, so ${row.unfit === 1 ? "it's" : "they're"} left out.` : "";
  return (
    <Row name={row.set.title} title={row.set.title} meta={meta + left}
      action={canSet && (
        <span className="ws-set-acts">
          {undoable > 0 && <button className="btn sm ghost" type="button" aria-label={`Undo ${row.set.title}`} onClick={onUndo}>Undo {undoable === 1 ? "it" : `all ${undoable}`}</button>}
          {read && row.todo.length > 0 && <button className="btn sm" type="button" aria-haspopup="dialog" aria-label={`Review: ${row.set.title}`} onClick={onOpen}>{`Review ${row.todo.length}`}</button>}
        </span>
      )} />
  );
}

function StoreAppLine({ row, reading, canSet, onOpen }: { row: StoreAppRow; reading: boolean; canSet: boolean; onOpen: () => void }) {
  const a = row.app;
  return (
    <Row name={a.title} title={a.title} meta={cap(a.does)}
      figure={row.installed === undefined ? <State reading={reading} /> : <State text={row.installed === null ? "Not installed" : "Installed"} tone={row.installed === null ? "quiet" : undefined} />}
      action={canSet && !!row.installed && <button className="btn sm" type="button" aria-haspopup="dialog" aria-label={`Remove: ${a.title}`} onClick={onOpen}>Remove</button>} />
  );
}

/** What a setting is now, for its dialog: the row's word, with the value Windows comes with when that's what applies. */
function nowLine(r: Recipe, now: SettingNow, word: string): string {
  if (now.kind === "unread") return "Rig hasn't read what it's set to yet.";
  const said = settingStateWords(r, now, word);
  return `Now: ${now.kind === "windows" && r.windows ? `${said} (${valueWords(r, r.windows)})` : said}.`;
}

/**
 * One setting in its dialog. The value to change to is picked already where there's an obvious one (the one it isn't
 * now), so what it does, the risk and the undo show at once; the other values are a click away. A value that doesn't
 * suit this PC can't be picked, with why.
 */
function ChangeSetting({ row, word, onClose, onChanged }: { row: SettingRow; word: string; onClose: () => void; onChanged: () => void }) {
  const r = row.recipe;
  const name = Object.keys(r.params)[0];
  const now = row.now.kind === "value" ? row.now.value : row.now.kind === "windows" ? r.windows : undefined;
  const offered = choices(r);
  const blocked = (v: string | number) => row.misfit !== null && v !== r.windows;
  const open = offered.filter((c) => !blocked(c.value) && c.value !== now);
  const first = open.find((c) => c.value !== r.windows) ?? open[0];
  const [picked, setPicked] = useState<RecipeStep | null>(first ? { kind: "recipe", id: r.id, params: { [name]: first.value } } : null);
  return (
    <ChangeDialog label={GROUP_TITLES[r.group as keyof typeof GROUP_TITLES] ?? "Windows settings"} title={r.title} sub={nowLine(r, row.now, word)} onClose={onClose}>
      {offered.length > 1 && (
        <fieldset className="ws-values">
          <legend>Change it to</legend>
          {offered.map((c) => (
            <label key={String(c.value)} className={`ws-value${blocked(c.value) ? " off" : ""}`}>
              <input type="radio" name={`ws-${r.id}`} value={String(c.value)} disabled={blocked(c.value) || c.value === now}
                checked={picked?.params[name] === c.value} onChange={() => setPicked({ kind: "recipe", id: r.id, params: { [name]: c.value } })} />
              <span>
                <b>{valueWords(r, c.value)}</b>{c.value === now && <span className="faint"> · now</span>}{c.value === r.windows && c.value !== now && <span className="faint"> · Windows default</span>}
                {blocked(c.value) && <span className="muted"> {row.misfit}.</span>}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {offered.length === 1 && <p className="muted ws-only">Windows comes without this. To go back, undo the change here or from Changes.</p>}
      {picked
        ? <RecipeCard key={JSON.stringify(picked)} step={picked} title={recipeDoes(picked).replace(/\.$/, "")} why={WHY} tidy onClose={onClose} onChanged={onChanged} />
        : <div className="ws-none"><p className="muted">{row.misfit ? `${row.misfit}, so Rig doesn't offer the change on this ${word}.` : "There's nothing else to change it to."}</p></div>}
    </ChangeDialog>
  );
}
