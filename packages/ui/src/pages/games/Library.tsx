import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { formatTemp, type GameLibrary, type GameStats, type TempUnit } from "@rig/core";
import { useTempUnit } from "../../state";
import { Icon } from "../../components/common";
import { useTip } from "../../components/Tip";
import { reducedMotion } from "../../appearance";
import { initials } from "../overview/WeekCard";
import { ago, hours, temp } from "./words";

export const sessionCount = (n: number) => (n === 1 ? "1 session" : `${n} sessions`);

/** Peak against the safe limit, in a few words; `guess`: against where cards like it usually slow down. */
export const headroomWords = (h: number, unit: TempUnit = "c", guess?: boolean) => {
  const d = formatTemp(Math.abs(h), unit, { delta: true, mark: "degree" });
  const limit = guess ? "the usual limit for cards like it" : "the limit";
  return h > 0 ? `${d} under ${limit}` : h === 0 ? `at ${limit}` : `${d} over ${limit}`;
};

export function LimitChip({ game }: { game: GameStats }) {
  if (game.headroom == null || !game.notes.some((n) => n.kind === "near-limit")) return null;
  return <span className="chip warn">{game.headroom < 0 ? "Over the limit" : "Near the limit"}</span>;
}

export type GameSort = "played" | "hot" | "recent";
const sorts: [GameSort, string][] = [["played", "Most played"], ["hot", "Hottest"], ["recent", "Recent"]];

/** The games in the chosen order: most played (as the library has them), hottest peak first, or latest played first. */
export function sortGames(games: GameStats[], sort: GameSort) {
  if (sort === "played") return games;
  return [...games].sort(sort === "recent" ? (a, b) => b.lastPlayed - a.lastPlayed : (a, b) => (b.peak ?? -Infinity) - (a.peak ?? -Infinity) || b.hours - a.hours);
}

/** Every game in the range, in the order picked in its header. Each row opens the game; anything more goes in the footer. */
export function Library({ library, when, range, sort, onSort, tuned, onOpen, className, children }: { library: GameLibrary; when: string; /** Week or Month, beside the title it changes. */ range?: ReactNode; sort: GameSort; onSort: (s: GameSort) => void; tuned: (name: string) => boolean; onOpen: (name: string) => void; className?: string; children?: ReactNode }) {
  const unit = useTempUnit();
  const top = Math.max(...library.games.map((g) => g.hours)) || 1;
  const t = useTip();
  // A new order picked with the pointer slides each game from where it was to where it goes (FLIP), so the eye can
  // follow it; picked with the keys, or with less motion, the rows are just in their new places.
  const list = useRef<HTMLUListElement>(null);
  const tops = useRef(new Map<string, number>());
  const slide = useRef(false);
  useLayoutEffect(() => {
    const rows = [...(list.current?.children ?? [])] as HTMLElement[];
    const was = tops.current;
    tops.current = new Map(rows.map((r) => [r.dataset.game!, r.offsetTop]));
    if (!slide.current) return;
    slide.current = false;
    for (const r of rows) {
      const dy = (was.get(r.dataset.game!) ?? 0) - tops.current.get(r.dataset.game!)!;
      if (dy) r.animate?.([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(0.77, 0, 0.175, 1)" });
    }
  }, [sort, library]);
  return (
    <section className={`card${className ? ` ${className}` : ""}`} aria-labelledby="gm-list-h">
      <div className="card-head gm-list-head">
        <div className="gm-list-title"><h2 id="gm-list-h">Games {when}</h2><span className="faint">{hours(library.hours)} in all</span>{range}</div>
        <div className="seg gm-sort" role="group" aria-label="Sort games">
          {sorts.map(([k, label]) => <button key={k} type="button" aria-pressed={sort === k} onClick={(e) => { slide.current = e.detail > 0 && !reducedMotion(); onSort(k); }}>{label}</button>)}
        </div>
      </div>
      <ul ref={list} className="gm-list" aria-label="Games">
        {sortGames(library.games, sort).map((g) => {
          const hoursTip = {
            title: g.name,
            rows: [
              { name: "Of all play", value: `${Math.round((g.hours / (library.hours || 1)) * 100)}%` },
              { name: "Longest session", value: hours(Math.max(...g.sessions.map((x) => x.hours))) },
            ],
          };
          // Tab reaches the row, which shows the bar's card; the bar itself is no second stop.
          const { onFocus: _f, onBlur: _b, ...hover } = t.on(hoursTip);
          return (
          <li key={g.name} data-game={g.name}>
            <button type="button" className="gm-row" onClick={() => onOpen(g.name)}
              onFocus={(e) => { const bar = e.currentTarget.querySelector(".gm-hours"); if (bar) t.show(bar, hoursTip); }} onBlur={t.hide}>
              <span className="gm-badge" aria-hidden="true">{initials(g.name) || g.name[0]}</span>
              <span className="gm-name">
                <span className="gm-title"><b>{g.name}</b><LimitChip game={g} /></span>
                <span className="faint">{sessionCount(g.sessions.length)}, last played {ago(g.lastPlayed)}{tuned(g.name) && <>, <span className="gm-tuned">settings to try</span></>}</span>
              </span>
              <span className="gm-hours" {...hover}>
                <span className={`bar${g === library.games[0] ? " top" : ""}`}><i style={{ "--w": `${(g.hours / top) * 100}%` } as CSSProperties} /></span>
                <span className="num">{hours(g.hours)}</span>
              </span>
              <span className="gm-temp">
                <span><b className="num">{temp(g.typical, unit)}</b> typical</span>
                <span className="faint">Peak {temp(g.peak, unit)}{g.headroom != null && `, ${headroomWords(g.headroom, unit, library.limitGuess)}`}</span>
              </span>
              <span className="gm-go"><Icon d="m8 4 6 6-6 6" /></span>
            </button>
          </li>
          );
        })}
      </ul>
      {t.node}
      {children}
    </section>
  );
}
