// What the processor may use: its watts now against its limits, and how long a burst over the long one can still last.
import { useRef, type CSSProperties } from "react";
import { burstLimits, burstNow } from "@rig/core";
import { useFigure } from "../../components/sheet";
import { useTraces } from "../../components/sheet/SensorTable";
import { useTip } from "../../components/Tip";

const whole = (n: number) => Math.round(n).toLocaleString("en-US");
const secs = (s: number) => (s > 120 ? "over 2 min" : `${s} s`);

export function Budget({ watts, sensor, held, last }: {
  watts?: number;
  /** The package power's own sensor, for its last minutes. */ sensor?: string;
  /** A power limit holds it back now. */ held: boolean;
  last?: boolean;
}) {
  const pl1 = useFigure("cpu.pl1").num, pl2 = useFigure("cpu.pl2").num, tau = useFigure("cpu.tau").text, ppt = useFigure("cpu.ppt").num, tdp = useFigure("cpu.tdp").num, turbo = useFigure("cpu.maxTurboPower").num;
  const none = useFigure("cpu.pl1").text?.startsWith("No limit");
  const traces = useTraces(), tip = useTip();
  const long = pl1 ?? (none ? undefined : tdp), top = pl2 ?? ppt ?? turbo ?? long ?? tdp;
  const limits = { pl1, pl2, tau }, able = !last && !!sensor && !!burstLimits(limits), burst = able ? burstNow(limits, traces?.get(sensor)?.points ?? [], held) : null;
  // Its place is kept once it has been there: readings that disagree with the sum for a moment move nothing.
  const kept = useRef(false);
  if (watts === undefined || !top) return null;
  kept.current ||= !!burst;
  const end = pl2 && pl2 === pl1 ? `${whole(pl2)} W limit` : pl2 ? `${whole(pl2)} W short limit` : ppt ? `${whole(ppt)} W limit` : turbo ? `${whole(turbo)} W turbo limit` : `${whole(top)} W base power`;
  const mid = long && long < top ? long : undefined;
  return (
    <div className={`bud${last ? " is-last" : ""}`}>
      <div>
        <p>Uses <b>{watts.toFixed(1)} W</b>{none && <span>No limit set</span>}</p>
        <div className="bud-bar is-quiet" aria-hidden="true"><i style={{ transform: `scaleX(${Math.min(1, watts / top).toFixed(3)})` }} />{mid && <u style={{ left: `${(mid / top) * 100}%` }} />}</div>
        <p className="bud-ends">{mid && <span className={mid / top > 0.6 ? "is-late" : undefined} style={{ "--at": `${(mid / top) * 100}%` } as CSSProperties}>{whole(mid)} W {pl1 ? "long limit" : "base"}</span>}<span>{end}</span></p>
      </div>
      {able && kept.current && (
        <div style={burst ? undefined : { visibility: "hidden" }} {...tip.on({ title: "Burst left", note: "Worked out from the last minutes' watts, the way Intel describes it." })}>
          <p>{burst && (burst.left > 0 ? <>Burst left <b>{secs(burst.left)}</b> at {whole(burst.at)} W</> : <b>Burst used up</b>)}&nbsp;</p>
          <div className="bud-bar" aria-hidden="true"><i style={{ transform: `scaleX(${(burst?.share ?? 0).toFixed(3)})` }} /></div>
          {tip.node}
        </div>
      )}
    </div>
  );
}
