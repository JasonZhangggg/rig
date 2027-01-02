// The ports on a graphics card or the back of a PC, each by the shape of its plug, with what's in it. Filled is in use,
// an outline is free, and dashes are one Windows won't say about.
import type { PortsVisual } from "@rig/core";

/** Each opening to scale, in mm, in a 26 by 14 box: as the card's own 3D view draws them (gpuScene.ts). */
const SHAPES: Record<string, string> = {
  hdmi: "M6 4.7h14v2.5l-2.2 2.1H8.2L6 7.2z",
  dp: "M5 4.6h16v4.8H7L5 7.4z",
  "usb-c": "M10.1 5.7h5.8a1.3 1.3 0 0 1 0 2.6h-5.8a1.3 1.3 0 0 1 0-2.6z",
  usb: "M6.5 4.2h13v5.6h-13z",
  dvi: "M2 3.4h22v7.2H2z",
  vga: "M4.5 3.5h17l-1.8 7H6.3z",
  network: "M7 2.5h12v9H7z",
  audio: "M13 4a3 3 0 1 1 0 6a3 3 0 1 1 0-6z",
};
const SAID: Record<PortsVisual["ports"][number]["state"], string> = { used: "In use", free: "Free", maybe: "Maybe in use", unknown: "" };

export function Ports({ v }: { v: PortsVisual }) {
  // One screen that could be in any of several ports is named once, in the note, rather than in each of them.
  const maybe = v.ports.filter((p) => p.state === "maybe" && p.holds), same = maybe.length > 1 && maybe.every((p) => p.holds === maybe[0].holds);
  return (
    <ul className="viz-ports">
      {v.ports.map((p, i) => {
        const says = p.holds ? (p.state === "maybe" ? (same ? "Maybe here" : `Maybe ${p.holds}`) : p.holds) : SAID[p.state];
        return (
          <li key={i} data-state={p.state} data-pick={p.pick}>
            <svg viewBox="0 0 26 14" aria-hidden="true"><path d={SHAPES[p.kind] ?? SHAPES.usb} /></svg>
            <b>{p.name}{p.count ? ` ×${p.count}` : ""}</b>
            {says && <span>{says}</span>}
          </li>
        );
      })}
    </ul>
  );
}
