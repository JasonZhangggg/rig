// The whole PC over a stretch: every part's row over its main charts, with a search over every sensor. The week opens told as
// a story, what stood out and when, with a switch to every sensor.
import { useActions } from "../../state";
import { askAbout } from "../../askAbout";
import { AllSensors } from "../logs/Lanes";
import { WeekStory } from "../logs/Story";
import { clock, dayName, isPhone } from "../logs/words";
import { StretchBody, StretchHead } from "./StretchHead";
import { isLive, useStretch, type Stretch } from "./stretch";
import type { Time } from "./time";

export function WholePC({ time, onTime }: { time: Time; onTime: (t: Partial<Time>) => void }) {
  const s = useStretch(time, onTime), ask = useAskFans(s), week = time.span === "week", story = week && !time.sensors;
  return (
    <section className="rd-readings" aria-label="Readings">
      {/* One row whichever way the week is shown, so what's under it stays where it is. */}
      <div className="pf-bar">
        {!story && <StretchHead of={s} />}
        {week && <button type="button" className="switch pf-all" role="switch" aria-checked={!!time.sensors} onClick={() => onTime({ sensors: !time.sensors })}><span><b>All sensors</b></span><i /></button>}
      </div>
      {story ? <WeekStory openDay={s.openDay} /> : (
        <StretchBody of={s}>
          {s.r && <AllSensors tall onAskFans={ask} r={s.r} whole={s.whole} from={s.from} to={s.to} limits={s.limits} bands={s.bands} marks={s.marks} compact={isPhone()} live={s.live} liveSpan={s.liveSpan} week={s.week} stretch={s.key} device={s.device} />}
        </StretchBody>
      )}
    </section>
  );
}

/** Asks Rig why the fans ran as they did over a stretch of the past. */
export function useAskFans(s: Stretch, part?: string): (() => void) | undefined {
  const { ask } = useActions();
  if (isLive(s.span)) return undefined;
  const day = dayName(s.from);
  const when = s.span === "stretch" ? `from ${clock(s.from)} to ${clock(s.to)} ${day === "Today" || day === "Yesterday" ? day.toLowerCase() : `on ${day}`}` : s.title.replace(/^(Last|Since)/, (w) => w.toLowerCase()).replace(/^(?!last|since)/, "on ");
  return () => ask(`Why were my fans loud ${when}?`, { fresh: true, about: [askAbout.range(s.from, s.to, s.title, part)] });
}
