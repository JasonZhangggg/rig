import { useMemo, type ReactNode } from "react";
import { drivesNow, type DriveNow } from "@rig/core";
import { useAppSelector, useTemp } from "../../state";
import { heatLevel } from "../../heat";
import { useBoardShape } from "../board/boardStage";

/**
 * Each drive inside the PC as it is now, one line each above the storage map: where it sits, its temperature, its life
 * left and the link an NVMe drive runs on. A drive's name opens it in the map below. Anything worth a look (a warm
 * drive, a link slower than the drive can use) is said once under the lines; otherwise there's nothing more.
 */
export function DrivesNow({ onOpen }: { onOpen: (index: number) => void }) {
  const drives = useAppSelector((c) => c.pc.drives, Object.is);
  const board = useBoardShape();
  const temp = useTemp();
  const now = useMemo(() => drivesNow(drives ?? [], board), [drives, board]);
  if (!now.length) return null;
  const warm = (d: DriveNow) => d.temp != null && heatLevel(d.temp, d.limit) >= 0.5;
  const placed = now.some((d) => d.slot);
  const checks = now.flatMap((d) => [
    ...(warm(d) ? [`${d.short} is at ${temp(d.temp)}. ${d.media === "hdd" ? `Hard drives wear faster past ${temp(d.limit)}` : `It slows itself down near ${temp(d.limit)}`}, so more air over it helps.`] : []),
    ...(d.link?.slow ? [d.link.slow.why] : []),
  ]);
  const guessed = now.some((d) => d.slotGuessed);
  return (
    <section className="sm-now" aria-label="Drives now">
      <ul className={`bu-items sm-now-list${placed ? "" : " is-plain"}`}>
        {now.map((d) => (
          <li key={d.index} className={warm(d) || d.link?.slow ? "is-slow" : undefined}>
            {placed && <b>{d.slot === "Drive bay" ? "Bay" : d.slot ?? ""}</b>}
            <span>
              <button type="button" className="f-link sm-now-name" aria-label={`Show ${d.short} in the list below`} onClick={() => onOpen(d.index)}>{d.short}</button>
              {words(d, warm(d), temp)}
            </span>
          </li>
        ))}
      </ul>
      {checks.length > 0 && <ul className="bu-checks">{checks.map((c, i) => <li key={i}>{c}</li>)}</ul>}
      {guessed && <p className="bu-note">Windows doesn't say which M.2 slot a drive is in, so Rig shows the order boards fill them in.</p>}
    </section>
  );
}

function words(d: DriveNow, warm: boolean, temp: ReturnType<typeof useTemp>) {
  const parts: ReactNode[] = [];
  if (d.temp != null) parts.push(warm ? <b key="t" className="num">{temp(d.temp)}</b> : temp(d.temp));
  if (d.lifeLeft != null) parts.push(d.lifeLeft < 20 ? <span key="l"><b className="num">{d.lifeLeft}%</b> life left</span> : `${d.lifeLeft}% life left`);
  if (d.link) {
    const s = d.link.slow;
    if (!s) parts.push(d.link.text);
    else {
      const [before, after] = d.link.text.split(s.now);
      parts.push(<span key="k">{before}<b>{s.now}</b> of {s.best}{after}</span>);
    }
  }
  return parts.map((p, i) => <span key={i}>, {p}</span>);
}
