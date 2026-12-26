import type { ReactNode } from "react";
import { Icon } from "../../components/common";
import { ChartNote } from "../../chart";
import { ReadFailed } from "../../reads";
import { isLive, type Stretch } from "./stretch";

/** A stretch's name, with a day's arrows before it so neither moves as the name changes length, and where the readings came from. */
export function StretchHead({ of: s }: { of: Stretch }) {
  const step = (label: string, d: string, go?: () => void) => <button type="button" className="btn ghost sm icon" aria-label={label} disabled={!go} onClick={go}><Icon d={d} /></button>;
  return (
    <div className="rd-head">
      {s.day && <span className="rd-days">{step("Day before", "M12 4 6 10l6 6", s.day.before)}{step("Day after", "M8 4l6 6-6 6", s.day.after)}</span>}
      <h2 className="rd-name">{s.title}</h2>
      <span className="rd-source">
        {isLive(s.span) && !s.live && <span className="lv-badge">Offline</span>}
        {s.source && <span className="faint" aria-live="off">{s.source}</span>}
      </span>
    </div>
  );
}

/** The stretch's charts, or what there is to say in their place: still loading, nothing logged, or a read that failed. */
export function StretchBody({ of: s, empty, children }: { of: Stretch; /** Said where the stretch has readings, but none of this part. */ empty?: string; children: ReactNode }) {
  return (
    <>
      {/* An older answer is still on screen when a later read fails, and says how old it is. */}
      {s.older?.state === "read" && <ReadFailed read={s.older} what="what was recorded" />}
      {s.failed ? <ReadFailed read={s.failed} what="what was recorded" chart /> : !s.r ? <ChartNote busy={s.loading}>{s.empty ?? "Nothing to show."}</ChartNote> : empty ? <ChartNote>{empty}</ChartNote> : children}
      {s.r && s.note && <p className="faint lv-since">{s.note}</p>}
    </>
  );
}
