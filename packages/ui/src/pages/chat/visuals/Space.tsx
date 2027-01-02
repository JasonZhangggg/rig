// A drive's space: how much is free, the Storage page's bar, and its parts by name. The open part, the largest until
// another is pressed, names its biggest things.
import { useMemo, useState } from "react";
import { spaceText, type DriveMap, type SpaceVisual } from "@rig/core";
import { SpaceBar } from "../../drives/SpaceBar";
import { isFull } from "../../drives/StorageMap";

/** The visual as the drive the bar draws. What the bar doesn't read is left at "not known". */
const driveOf = (v: SpaceVisual): DriveMap => ({
  model: v.title, media: "unknown", sizeGb: v.total, volumes: [v.title], system: false, freeGb: v.free, usedGb: v.total - v.free,
  fills: [...v.parts.map((p) => ({ kind: "other" as const, label: p.name, gb: p.gb, ...(p.top ? { top: p.top } : {}) })), { kind: "free", label: "Free", gb: v.free }],
  health: { sev: "info", text: "" }, unknown: [],
});

export function Space({ v }: { v: SpaceVisual }) {
  const [label, setLabel] = useState<string | null>(null);
  const d = useMemo(() => driveOf(v), [v]);
  const open = v.parts.find((p) => p.name === label && p.top?.length) ?? v.parts.find((p) => p.top?.length);
  return (
    <>
      <p className="viz-free"><b className={isFull(d) ? "num is-look" : "num"}>{spaceText(v.free)}</b> free of {spaceText(v.total)}</p>
      <SpaceBar d={d} pick={{ label, on: setLabel }} />
      <ul className="viz-parts">
        {v.parts.map((p) => (
          <li key={p.name} className={p === open ? "is-lead" : undefined}>
            <span>{p.name}</span><b className="num">{spaceText(p.gb)}</b>
            {p === open && <small>{p.top!.map((t) => `${t.name} ${spaceText(t.gb).replace(" ", "\u00a0")}`).join(", ")}</small>}
          </li>
        ))}
      </ul>
    </>
  );
}
