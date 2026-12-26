import { useEffect, useMemo, useState, type ReactNode } from "react";
import { gameLibrary, insightContext, playWeek, type Game, type HistoryPoint, type Range, type StillPC } from "@rig/core";
import { useActions, useStillPC, useUI } from "../state";
import { ReadFailed, readValue, useHistoryRead, useRead } from "../reads";
import { goBack, replaceHash, useKept } from "../nav";
import { Detail } from "./games/Detail";
import { Library, type GameSort } from "./games/Library";
import { RecentSessions } from "./games/Summary";
import { partName } from "./games/words";
import { CAN_RUN_ASK } from "../components/CanItRun";
import { Loading, useArrive } from "../components/Loading";
import { GameReady } from "./games/GameReady";

/** A game's name as its address has it: "Cyberpunk 2077" is "cyberpunk-2077". */
export const gameSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "game";

export type GameRange = "7d" | "30d";
const rangeWords: Record<GameRange, string> = { "7d": "this week", "30d": "this month" };

/** The games in the history, in the viewer's local time. Null while history loads. */
export function useLibrary(pc: StillPC, points: HistoryPoint[] | null, range: Range | null) {
  // The PC object is replaced on every live reading, so the memo keys on the fields the library reads.
  const { kind } = pc;
  const cpu = pc.parts?.cpu?.limit, gpu = pc.parts?.gpu?.limit, cpuName = pc.parts?.cpu?.name, gpuGuess = pc.parts?.gpu?.limitGuess;
  return useMemo(() => {
    if (!points) return null;
    const ctx = insightContext({ kind, parts: { cpu: { limit: cpu, name: cpuName }, gpu: { limit: gpu, limitGuess: gpuGuess } } });
    // The week is the one Home and Logs count: seven days, each from 6 AM.
    return gameLibrary(range === "7d" ? playWeek(points, ctx) : points, ctx);
  }, [points, range, kind, cpu, gpu, cpuName, gpuGuess]);
}

/** Frame rates and settings Rig has measured, looked up by game name. */
function useTuning() {
  const { client } = useActions();
  const list = readValue(useRead<Game[]>("games", (id) => client.games(id), { onChange: false }));
  const games = useMemo(() => new Map((list ?? []).filter((g) => g.now || g.settings.length).map((g) => [g.name.toLowerCase(), g])), [list]);
  return (name: string) => games.get(name.toLowerCase());
}

/** The games list, and the game that's open in its place. `frame`: the page around the list, for an address that names a game, which has the page to itself once it's found. */
export function Games({ range: [range, setRange], frame = (list) => list }: { range: [GameRange, (r: GameRange) => void]; frame?: (list: JSX.Element) => ReactNode }) {
  const { ask, set } = useActions();
  const pc = useStillPC();
  const ui = useUI();
  // The open game is in the address ("#games/cyberpunk-2077"), so Back goes to the list where it was.
  const open = ui.route === "games" ? ui.sub : null;
  const [sort, setSort] = useKept<GameSort>("games.sort", "played");
  const read = useHistoryRead(range);
  const points = read.points, failed = read.read.state === "failed";
  const library = useLibrary(pc, points, read.range);
  const tuning = useTuning();
  // Until a new range arrives the last one stays on screen, under its own name, so the heading never names numbers
  // that aren't the ones shown.
  const showing: GameRange = read.range === "30d" ? "30d" : read.range === "7d" ? "7d" : range;
  const fresh = read.range === range;
  const when = rangeWords[showing];
  const show = (name: string | null) => {
    if (name) location.hash = `games/${gameSlug(name)}`;
    else goBack("games");
  };

  const seg = (
    <div className="seg" role="group" aria-label="Range">
      {(["7d", "30d"] as const).map((r) => <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)}>{r === "7d" ? "Week" : "Month"}</button>)}
    </div>
  );

  const game = open ? library?.games.find((g) => gameSlug(g.name) === open) : undefined;
  // A game's address that isn't in the week, as a bookmark or a link from the month: the month is tried once, then the
  // list says Rig hasn't seen it and the address goes back to the list.
  const [widened, setWidened] = useState<string | null>(null);
  const settled = library != null && fresh && !failed;
  const arrive = useArrive(library == null && !failed);
  useEffect(() => {
    if (!open || !settled) return;
    if (game) { setWidened(open); return; }
    if (range === "7d" && widened !== open) { setWidened(open); setRange("30d"); return; }
    replaceHash("games");
  }, [open, settled, game, range]); // eslint-disable-line react-hooks/exhaustive-deps
  const unseen = !!open && settled && !game && widened === open;
  if (game && library) return <Detail key={`${game.name}-${showing}`} game={game} library={library} tuning={tuning(game.name)} when={when} range={seg} onBack={() => show(null)} />;

  const part = library?.games.length ? partName(library.subject) : pc.kind === "tower" && pc.parts?.gpu ? "graphics card" : "processor";
  const recorded = !!points?.length;
  const week = showing === "7d";
  return frame(
    <div className="pf-part">
      <div className="gm-tools">
        <button type="button" className="btn ghost sm" onClick={() => set({ canRun: "" })}>{CAN_RUN_ASK}</button>
        {/* With games listed, the range sits in the list's own head, beside what it changes. */}
        {library != null && !library.games.length && seg}
      </div>
      {unseen && <p className="callout" role="status">{range === "30d" ? "Rig hasn't seen that game in the last 30 days." : "Rig didn't see that game this week. Month shows the last 30 days."}</p>}
      {!failed && <ReadFailed read={read.read} what="your games" />}
      {failed ? <ReadFailed read={read.read} what="your games" chart /> : library == null ? <Loading rows={4} shape="game">Loading your games…</Loading> : library.games.length ? (
        <>
          <Library className={arrive} library={library} when={when} range={seg} sort={sort} onSort={setSort} tuned={(name) => !!tuning(name)} onOpen={show}>
            <RecentSessions library={library} onOpen={show} />
          </Library>
        </>
      ) : (
        <section className={`card gm-empty${arrive ? ` ${arrive}` : ""}`}>
          <div className="empty">
            <h2 className="plain-h">{!recorded ? "No games recorded yet" : week ? "No games this week" : "No games this month"}</h2>
            <p className="muted" style={{ maxWidth: "56ch" }}>
              {recorded && `Rig didn't see a game running on ${pc.name} in the last ${week ? 7 : 30} days. `}
              Leave Rig open while you play and each game shows up here with how long you played and how warm {pc.name} ran.
            </p>
            <div className="gm-actions">
              {recorded && week && range === "7d" && <button className="btn ghost" type="button" onClick={() => setRange("30d")}>Show the month</button>}
              <button className="btn primary" type="button" onClick={() => ask("What settings should I use for my games?")}>Ask about game settings</button>
            </div>
          </div>
          <div className="gm-empty-list">
            <span className="label">What shows up here</span>
            <ul>
              <li><b>Time played</b><span className="muted">Each game, most played first, with every session.</span></li>
              <li><b>How warm it ran</b><span className="muted">The {part}'s usual and hottest temperature while you played.</span></li>
              <li><b>Close calls</b><span className="muted">Sessions that came near the safe limit, and what to do about it.</span></li>
            </ul>
          </div>
        </section>
      )}
      {library != null && <p className="faint pg-note">Rig reads temperatures only. It never touches the game, so anti-cheat has nothing to flag.</p>}
      <GameReady />
    </div>,
  );
}
