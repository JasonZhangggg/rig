// Windows settings: every Windows setting Rig knows, grouped, with what each is set to now. The page only shows.
// Change opens the setting's values, and the one picked goes on the same card the chat shows: read first, made only
// once approved, and undone from the card or from Changes. Ask can make every one of them too.

import { useCallback, useEffect, useId, useState } from "react";
import { CLEAR_TEMP_STEP, CLEAR_TEMP_WORDS, clearTempShown, copiedSet, memoryGbOf, recipeDoes, recipeOf, settingGroups, setRow, setRows, setWhy, type RecipeSet, storeAppRows, storeAppStep, type SetRow, type Recipe, type RecipeStep, type SettingNow, type SettingRow, type SettingsRead, type StoreAppRow } from "@rig/core";
import { RecipeCard, SetCards } from "../components/change";
import { Row, RowFigure, Rows } from "../components/Rows";
import { useActions, useAppSelector, useMachineWord } from "../state";
import { useHere } from "./logs/Recorder";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A recipe value as a person reads it: its word, or a number with its unit. */
export function valueWords(r: Recipe, value: string | number): string {
  if (typeof value === "number") return Object.keys(r.params)[0] === "ms" ? `${value} ms` : String(value);
  return r.labels?.[value] ?? cap(value);
}

function nowWords(r: Recipe, now: Exclude<SettingNow, { kind: "unread" }>, word: string): string {
  switch (now.kind) {
    case "value": return valueWords(r, now.value);
    case "windows": return r.windows ? `${valueWords(r, r.windows)}, as Windows comes` : "As Windows comes";
    case "other": return "Set another way";
    case "absent": return `Not on this ${word}`;
  }
}

/**
 * The figure for a value not read yet: a faint bar while the read goes on, a quiet "Not read" once it's over. Neither has
 * the "now" under it, since there's no value to be now.
 */
function Unread({ reading }: { reading: boolean }) {
  return reading
    ? <span className="row-fig row-wait"><span className="sr-only">Reading</span></span>
    : <span className="row-fig row-quiet">Not read</span>;
}

/** The values a person can pick, each with Rig's sentence for it. A number setting offers a few. */
function choices(r: Recipe): { value: string | number; does: string }[] {
  const [name, p] = Object.entries(r.params)[0];
  const values: (string | number)[] = "values" in p ? p.values : [p.min, 200, 400].filter((v) => v >= p.min && v <= p.max);
  return values.map((value) => ({ value, does: recipeDoes({ kind: "recipe", id: r.id, params: { [name]: value } }) }));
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
    try { setRead(await client.readSettings!(pc.id, setRead)); } catch (e) { setFailed(e instanceof Error ? e.message : String(e)); } finally { setReading(false); }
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
                <SetLine key={row.set.id} row={row} read={!!read} canSet={canSet} word={word} open={open === `set:${row.set.id}`} undoable={madeBy(row).length}
                  onOpen={() => setOpen(open === `set:${row.set.id}` ? null : `set:${row.set.id}`)} onUndo={() => void undoSet(row)} />
              ))}
            </Rows>
            {sets.some((r) => `set:${r.set.id}` === open && r.todo.length > 0) && (() => {
              const row = sets.find((r) => `set:${r.set.id}` === open)!;
              return <SetCards key={open} steps={row.todo} label={row.set.title} why={setWhy(row.set)} titleOf={(s) => recipeDoes(s).replace(/\.$/, "")} onClose={() => setOpen(null)} onChanged={() => void readAll()} />;
            })()}
          </section>
        )}
        {groups.length === 0 && apps.length === 0 && !clean && <p className="muted tn-empty">No setting matches “{search}”. Try another word, or ask Rig.</p>}
        {groups.map((g) => (
          <section key={g.group} className="card tn-card" aria-labelledby={`ws-${g.group}`}>
            <div className="card-head"><h2 id={`ws-${g.group}`}>{g.title} <span className="faint num">{g.rows.length}</span></h2></div>
            <Rows>
              {g.rows.map((row) => (
                <SettingLine key={row.recipe.id} row={row} reading={reading} word={word} canSet={canSet} open={open === row.recipe.id}
                  onOpen={() => setOpen(open === row.recipe.id ? null : row.recipe.id)} />
              ))}
            </Rows>
            {g.rows.some((r) => r.recipe.id === open) && (
              <ChangeSetting key={open} row={g.rows.find((r) => r.recipe.id === open)!} onClose={() => setOpen(null)} onChanged={() => void readAll()} />
            )}
          </section>
        ))}
        {apps.length > 0 && (
          <section className="card tn-card" aria-labelledby="ws-store-apps">
            <div className="card-head"><h2 id="ws-store-apps">Store apps that come with Windows <span className="faint num">{apps.length}</span></h2></div>
            <p className="muted ws-note">Removing one takes Rig's strongest check. Undo installs a fresh copy from the Store, without the app's own data and settings.</p>
            <Rows>
              {apps.map((row) => (
                <StoreAppLine key={row.app.package} row={row} reading={reading} canSet={canSet} open={open === `app:${row.app.package}`}
                  onOpen={() => setOpen(open === `app:${row.app.package}` ? null : `app:${row.app.package}`)} />
              ))}
            </Rows>
            {apps.some((r) => `app:${r.app.package}` === open) && (() => {
              const app = apps.find((r) => `app:${r.app.package}` === open)!.app;
              return (
                <div key={open} className="tn-set ws-change" role="group" aria-label={`Remove ${app.title}`}>
                  <RecipeCard step={storeAppStep(app)} title={`Remove ${app.title}`} why="You chose this on the Windows settings page." onClose={() => setOpen(null)} onChanged={() => void readAll()} />
                </div>
              );
            })()}
          </section>
        )}
        {clean && (
          <section className="card tn-card" aria-labelledby="ws-clean">
            <div className="card-head"><h2 id="ws-clean">Clean up</h2></div>
            <Rows>
              <Row name={CLEAR_TEMP_WORDS.place} title={CLEAR_TEMP_WORDS.place} meta={CLEAR_TEMP_WORDS.does} tag={<span className="chip warn">No undo</span>}
                details={<p className="muted">The card shows how much would go before you say yes. Deleted files can't come back, so it takes Rig's strongest check.</p>}
                action={canSet && <button className="btn sm" type="button" aria-expanded={open === "clearTemp"} aria-label={`Review: ${CLEAR_TEMP_WORDS.place}`} onClick={() => setOpen(open === "clearTemp" ? null : "clearTemp")}>{open === "clearTemp" ? "Close" : "Review"}</button>} />
            </Rows>
            {open === "clearTemp" && (
              <div className="tn-set ws-change" role="group" aria-label="Clear your temp files">
                <RecipeCard step={CLEAR_TEMP_STEP} title="Clear your temp files" why="You chose this on the Windows settings page." onClose={() => setOpen(null)} onChanged={() => undefined} />
              </div>
            )}
          </section>
        )}
        <p className="tn-foot muted">You see every change first and say yes. Each card says whether it can be undone.</p>
      </div>
    </div>
  );
}

function SettingLine({ row, reading, word, canSet, open, onOpen }: { row: SettingRow; reading: boolean; word: string; canSet: boolean; open: boolean; onOpen: () => void }) {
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
      figure={row.now.kind === "unread" ? <Unread reading={reading} /> : <RowFigure value={nowWords(r, row.now, word)} word="now" look={row.now.kind === "other"} />}
      details={details}
      action={canSet && <button className="btn sm" type="button" aria-expanded={open} aria-label={`Change: ${r.title}`} onClick={onOpen}>{open ? "Close" : "Change"}</button>} />
  );
}

function SetLine({ row, read, canSet, word, open, undoable, onOpen, onUndo }: { row: SetRow; read: boolean; canSet: boolean; word: string; open: boolean; undoable: number; onOpen: () => void; onUndo: () => void }) {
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
          {read && row.todo.length > 0 && <button className="btn sm" type="button" aria-expanded={open} aria-label={`Review: ${row.set.title}`} onClick={onOpen}>{open ? "Close" : `Review ${row.todo.length}`}</button>}
        </span>
      )} />
  );
}

function StoreAppLine({ row, reading, canSet, open, onOpen }: { row: StoreAppRow; reading: boolean; canSet: boolean; open: boolean; onOpen: () => void }) {
  const a = row.app;
  return (
    <Row name={a.title} title={a.title} meta={cap(a.does)}
      figure={row.installed === undefined ? <Unread reading={reading} /> : <RowFigure value={row.installed === null ? "Not installed" : "Installed"} word="now" />}
      action={canSet && !!row.installed && <button className="btn sm" type="button" aria-expanded={open} aria-label={`Remove: ${a.title}`} onClick={onOpen}>{open ? "Close" : "Remove"}</button>} />
  );
}

/** The values to pick from, then the picked one on its card. A value that doesn't suit this PC can't be picked, with why. */
function ChangeSetting({ row, onClose, onChanged }: { row: SettingRow; onClose: () => void; onChanged: () => void }) {
  const r = row.recipe;
  const [picked, setPicked] = useState<RecipeStep | null>(null);
  const name = Object.keys(r.params)[0];
  const now = row.now.kind === "value" ? row.now.value : row.now.kind === "windows" ? r.windows : undefined;
  const offered = choices(r);
  const blocked = (v: string | number) => row.misfit !== null && v !== r.windows;
  return (
    <div className="tn-set ws-change" role="group" aria-label={`Change ${r.title}`}>
      <fieldset className="ws-values">
        <legend>{r.title}: pick what it should be</legend>
        {offered.map((c) => (
          <label key={String(c.value)} className={`ws-value${blocked(c.value) ? " off" : ""}`}>
            <input type="radio" name={`ws-${r.id}`} value={String(c.value)} disabled={blocked(c.value) || c.value === now}
              checked={picked?.params[name] === c.value} onChange={() => setPicked({ kind: "recipe", id: r.id, params: { [name]: c.value } })} />
            <span>
              <b>{valueWords(r, c.value)}</b>{c.value === now && <span className="faint"> · now</span>}{c.value === r.windows && c.value !== now && <span className="faint"> · as Windows comes</span>}
              <span className="muted"> {blocked(c.value) ? `${row.misfit}.` : c.does}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {offered.length === 1 && <p className="muted">Windows comes without this. To go back, undo the change from its card or from Changes.</p>}
      {picked && <RecipeCard key={JSON.stringify(picked)} step={picked} title={recipeDoes(picked).replace(/\.$/, "")} why="You chose this on the Windows settings page." onClose={onClose} onChanged={onChanged} />}
      {!picked && <button className="btn sm ghost ws-cancel" type="button" onClick={onClose}>Not now</button>}
    </div>
  );
}
