import type { CSSProperties } from "react";
import { seenLabel, type PC } from "@rig/core";
import { useApp } from "../state";
import { Icon } from "../components/common";

function PCArt({ pc }: { pc: PC }) {
  return pc.kind === "laptop" ? (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" aria-hidden="true"><rect x="5" y="5" width="14" height="10" rx="1.5" /><path d="M3 18h18l-1.5 1.5h-15z" /><path d="M8 8h8" stroke={pc.accent} strokeWidth={2} strokeLinecap="round" /></svg>
  ) : (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="1.5" /><path d="M14.5 6v12" stroke={pc.accent} strokeWidth={2} strokeLinecap="round" /><circle cx="10.5" cy="9" r="1.5" /><circle cx="10.5" cy="14" r="1.5" /></svg>
  );
}

/**
 * A PC's health as Home's ring in miniature, the score inside it: Rig's blue while it's doing fine, amber under 75 as on
 * Home, and grey while the PC is off, since the score is from when it was last seen. It fills once, as the list opens.
 */
function HealthRing({ pc }: { pc: PC }) {
  const known = pc.health > 0;
  const level = !pc.online ? "off" : known && pc.health < 75 ? "look" : undefined;
  return (
    <span className="pcl-health" role="img" aria-label={known ? `Health ${pc.health} of 100` : "Health not scored yet"} data-level={level}>
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r="14" className="tr" />
        {known && <circle cx="16" cy="16" r="14" className="vl" pathLength={100} strokeDasharray={`${pc.health} 100`} transform="rotate(-90 16 16)" />}
      </svg>
      <b className="num" aria-hidden="true">{known ? pc.health : "–"}</b>
    </span>
  );
}

/** Every PC on the account, one row each: whether it's on, what it is, how it's doing, then Open. */
export function Web() {
  const { data, pickPC, go, toast, client } = useApp();
  return (
    <div className="page pcl-page">
      <div className="page-head">
        <div><h1>Your PCs</h1>{client.kind !== "desktop" && <p className="sub">Each PC sends its readings here from the Rig app.</p>}</div>
        <button className="btn sm pcl-add" type="button" onClick={() => toast("Install Rig on the other PC and sign in with the same account. It shows up here on its own.")}><Icon d="M10 4.5v11M4.5 10h11" />Add a PC</button>
      </div>
      <ul className="pcl" aria-label="Your PCs">
        {data.pcs.map((x, i) => {
          const open = () => {
            if (!x.parts) { toast(`${x.name} hasn't sent its details yet. Open Rig on it once.`); return; }
            pickPC(x.id); go("overview");
          };
          return (
            // The whole row opens the PC. Open is its one button, for the keyboard and screen readers; its press reaches the row.
            <li key={x.id} className="pcl-row" onClick={open} style={{ "--i": i } as CSSProperties}>
              <span className="pcl-art"><PCArt pc={x} /></span>
              <span className="pcl-name"><b>{x.name}</b><span>{x.nickname}, <span className="pcl-os">{x.os}</span></span></span>
              <span className="pcl-sum">{x.summary}</span>
              <span className={`chip${x.online ? " ok" : ""}`}>{seenLabel(x)}</span>
              <HealthRing pc={x} />
              <button className="btn ghost sm" type="button" aria-label={`Open ${x.name}`}>Open</button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
