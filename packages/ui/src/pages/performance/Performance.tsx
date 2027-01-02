// Performance: everything that moves. The list down the side picks the apps, the whole PC, a part, games or recordings, and the
// time over it picks now or a stretch of the past, which stays as it is from one to the next. Each is a step in the address, so
// Back works: #running, #logs, #performance/<part>, #performance/drive-<disk>, #games and #recorded.
import { useLayoutEffect, useMemo, type ReactNode } from "react";
import type { Route } from "@rig/core";
import { CAN_RUN_ASK } from "../../components/CanItRun";
import { replaceHash, useCarried } from "../../nav";
import { useApp, useTempUnit } from "../../state";
import { Games, type GameRange } from "../Games";
import { useOpenLog } from "../Logs";
import { RecordMenu } from "../logs/Recorder";
import { RecordingsView } from "../logs/Recordings";
import { Apps } from "./apps/AppsPage";
import { useCanRun } from "./apps/useRunning";
import { PartNow } from "./PartNow";
import { PartPast } from "./PartPast";
import { placeFor, placesOf, silentName } from "./places";
import { Rail } from "./Rail";
import { isNow, TimeSwitch, type Time } from "./time";
import { SpanCtx } from "../simple/pick";
import { WholePC } from "./WholePC";

/** Recordings started here say so in the list. */
const REASON = "Started from Performance.";
const FIXED: Partial<Record<Route, string>> = { running: "apps", logs: "whole", history: "whole", games: "games", recorded: "recorded" };
/** Come to from another page, the older addresses for readings over time open on the week, "#history" on its sensors. */
const startOf = (route: Route): Time => (route === "logs" ? { span: "week" } : route === "history" ? { span: "week", sensors: true } : { span: "1m" });

export function Performance() {
  const { ui, pc, set, client } = useApp(), degrees = useTempUnit(), can = useCanRun(), opened = useOpenLog();
  const [time, setTime] = useCarried<Time>("perf.time", () => startOf(ui.route)), change = (t: Partial<Time>) => setTime({ ...time, ...t });
  const games = useCarried<GameRange>("games.range", () => "7d");
  const places = useMemo(() => placesOf(pc, degrees), [pc, degrees]);

  // "See it over the day", a mark on a Home chart or a source in Ask names a part and a stretch of time: it lands on that
  // part over that stretch, in the one step the link made. Taken once.
  const want = ui.route === "logs" || ui.route === "history" ? ui.logsAt : null;
  useLayoutEffect(() => {
    if (!want) return;
    const at = placeFor(places, want.part);
    setTime(want.span === "stretch" ? { span: "stretch", cited: want, sensors: !at } : { span: want.span, day: want.day, sensors: !at });
    if (at) replaceHash(`performance/${at.id}`);
    set({ logsAt: null, ...(at ? { route: "performance", sub: at.id } : {}) });
  }, [want]); // eslint-disable-line react-hooks/exhaustive-deps

  // An opened recording or game has the page to itself.
  if (opened) return opened;
  const named = ui.route === "performance" ? placeFor(places, ui.sub) : undefined;
  // A part or drive with no readings says so under its own name, never another's readings.
  const silent = ui.route === "performance" && ui.sub && !named ? silentName(pc, ui.sub) : undefined;
  const place = ui.route !== "performance" || silent ? undefined : named ?? (can && !ui.sub ? undefined : places[0]);
  const at = silent ? ui.sub! : place?.id ?? FIXED[ui.route] ?? "apps", when = at !== "games" && at !== "recorded" && !silent;
  const frame = (page: ReactNode) => (
    <div className="page pf">
      <div className="page-head pf-head">
        <h1>Performance</h1>
        <div className="pf-acts">
          {when && <TimeSwitch at={time.span} list={at === "apps"} nowOnly={at === "apps" ? !client.appsUsed && "Windows' record of apps can't be read here" : place?.nowOnly && "Rig keeps no record of the network"} onPick={(span) => setTime({ span, sensors: time.sensors })} />}
          {at === "games" && <button type="button" className="btn ghost sm" onClick={() => set({ canRun: "" })}>{CAN_RUN_ASK}</button>}
          <RecordMenu reason={REASON} />
        </div>
      </div>
      <div className="pf-two">
        <Rail at={at} places={places} />
        <div className="pf-main" key={at}>{page}</div>
      </div>
    </div>
  );
  if (at === "games") return ui.sub ? <Games range={games} frame={frame} /> : frame(<Games range={games} />);
  if (silent) return frame(<><div className="pf-title"><div><h2>{silent}</h2></div></div><p className="muted pf-none">No readings come from it.</p></>);
  return frame(place ? isNow(time.span) || place.nowOnly ? <SpanCtx.Provider value={time.span === "5m" ? 5 * 60_000 : 60_000}><PartNow place={place} /></SpanCtx.Provider> : <PartPast place={place} time={time} onTime={change} />
    : at === "whole" ? <WholePC time={time} onTime={change} /> : at === "recorded" ? <RecordingsView /> : <Apps time={time} onTime={change} />);
}
