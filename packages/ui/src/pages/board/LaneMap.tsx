// The map of the board's lanes: what's plugged in and on which link, by whose lanes it runs on. The bars are how much of
// its slot's speed each one runs at, and grey: a 4.0 card in a 5.0 slot is fine. Amber is for the one case worth a look,
// where both ends could go faster and it doesn't.
import type { Lane, LaneGroup } from "@rig/core";
import { useTip, type TipContent } from "../../components/Tip";

function tipOf(l: Lane): TipContent | null {
  if (!l.used || !(l.now || l.can || l.guessed)) return null;
  const sata = l.slot === "SATA";
  return {
    title: l.what ?? l.slot,
    rows: [
      ...(l.now ? [{ name: "Now", value: l.now }] : []),
      ...(l.can ? [{ name: sata ? "Drive can do" : "It can do", value: l.can }] : []),
      ...(l.slotCan ? [{ name: "Slot can do", value: l.slotCan }] : []),
      ...(l.rate ? [{ name: "At most now", value: `${l.rate.toFixed(1)} GB/s` }] : []),
    ],
    ...(l.slow ? { note: `It runs at ${l.slow}.` } : /at rest$/.test(l.small ?? "") ? { note: "A graphics card slows its link at rest to save power." }
      : l.guessed ? { note: "Windows doesn't say which slot a drive is in, so the slot is Rig's guess." } : {}),
  };
}

const said = (l: Lane) => [l.slot, l.used ? l.what ?? "in use" : l.what ?? "free", l.letters, l.text, l.small].filter(Boolean).join(", ");

export function LaneMap({ groups, facts }: { groups: readonly LaneGroup[]; /** The facts it draws, by id. */ facts?: string }) {
  const t = useTip();
  return (
    <div className="lm" data-fact={facts}>
      {groups.map((g) => (
        <section key={g.side} aria-labelledby={`lm-${g.side}`}>
          <h3 id={`lm-${g.side}`} className="lm-h">{g.title}{g.note && <span>{g.note}</span>}</h3>
          <ul className="lm-lanes">
            {g.lanes.map((l) => {
              const tip = tipOf(l);
              return (
                <li key={l.key} className={`lm-lane${l.slow ? " is-look" : ""}${l.used ? "" : " is-free"}`} {...(tip ? { tabIndex: 0, "aria-label": `${said(l)}${l.slow ? `. It runs at ${l.slow}` : ""}`, ...t.on(tip) } : {})}>
                  <span className="lm-slot">{l.slot}</span>
                  <b className="lm-what">{l.used ? l.what ?? "In use" : l.what ?? "Free"}{l.letters && <small> {l.letters}</small>}</b>
                  <span className="lm-bar" aria-hidden="true">{l.used && l.share !== undefined && <i style={{ transform: `translateX(${l.share * 100 - 100}%)` }} />}</span>
                  <span className="lm-link">{l.text}{l.small && <small>{l.small}</small>}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {t.node}
    </div>
  );
}
