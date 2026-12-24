// One link on the board in full, in the side sheet: what runs now, what the slot and the part can do, and the way to the
// part's own page or its slot on the 3D board.
import { linkRate } from "@rig/core";
import { DetailSheet } from "../../components/DetailSheet";
import { useSheet } from "../../components/sheet";
import { LookMark } from "../../components/sheet/parts";
import { useActions, useApp } from "../../state";
import { boardStage } from "./boardStage";
import { useChip } from "./LanePipes";
import type { BoardNow } from "./useBoardNow";

type Line = { name: string; value: string };

export function LaneSheet({ id, now, onClose }: { id: string; now: BoardNow; onClose: () => void }) {
  const { pc } = useApp();
  const { set } = useActions();
  const { open } = useSheet();
  const cpu = useChip("cpu", now, pc), chipset = useChip("chipset", now, pc), { lanes, board, known, facts, seats, usb, short } = now;
  const row = lanes?.rows.find((r) => r.key === id), chip = id === "cpu" ? cpu : id === "chipset" ? chipset : undefined;
  if (!row && !chip) return null;
  const to = (label: string, act: () => void) => <button key={label} type="button" className="btn" onClick={() => { onClose(); act(); }}>{label}</button>;
  const part = (label: string, selected: string) => (pc.parts?.[selected] ? to(label, () => set({ selected, tab: "" })) : null);
  const at = row && known ? board.items.find((i) => i.name && row.slots.includes(i.name)) : undefined;
  const lines: Line[] = chip ? [
    ...(id === "cpu" ? [{ name: "Socket", value: facts.socket }] : [{ name: "Link to the processor", value: lanes?.link?.text }, { name: "Moves at most", value: lanes?.link?.room && `${lanes.link.room.toFixed(1)} GB/s` }]),
    { name: "Shares it", value: id === "chipset" ? lanes?.rows.filter((r) => r.side === "chipset" && r.kind !== "free").map(short).join(", ") : undefined }, { name: "Now", value: chip.temp },
  ].filter((l): l is Line => !!l.value)
    : row!.kind === "memory" ? [...(typeof seats === "object" ? [{ name: "Slots", value: `${seats.used} of ${seats.total} in use` }] : []), ...(facts.memMax && seats !== "built in" ? [{ name: "Takes", value: `${facts.memMax} GB` }] : []), ...(row!.small ? [{ name: "To the processor", value: row!.small }] : [])]
    : row!.kind === "usb" && usb ? [...usb.slow.flatMap((s) => [{ name: s.name, value: s.runs }, { name: "Could run at", value: s.can }]), { name: "In use", value: `${usb.used} of ${usb.used + usb.free}` }, ...(usb.kinds.length ? [{ name: "Free", value: usb.kinds.map((k) => `${k.count} ${k.name}`).join(", ") }] : [])]
    : row!.rows.length ? row!.rows : [{ name: "Chip", value: row!.small ?? "Built in" }];
  // A drive held back by its slot: a free one that would do better.
  const better = row?.kind === "drive" && row.look ? now.map?.flatMap((g) => g.lanes).find((l) => !l.used && /^M\.?2/i.test(l.slot) && (linkRate(l.slotLink) ?? 0) > (row.room ?? 0)) : undefined;
  const actions = [
    chip ? (id === "cpu" ? part("Open processor", "cpu") : null)
      : row!.kind === "card" ? part("Open graphics card", "gpu") : row!.kind === "drive" ? part("Open storage", "ssd") : row!.kind === "memory" ? part("Open memory", "ram")
      : row!.kind === "usb" ? to("All USB ports", () => open("usb")) : row!.kind === "network" ? to("Open network", () => { location.hash = "devices/network"; }) : row!.kind === "sound" ? to("Open sound", () => { location.hash = "devices/sound"; }) : null,
    at && to("Show on the board", () => { boardStage.focusOnOpen(at.id); set({ tab: "slots" }); }),
  ].filter(Boolean);
  return (
    <DetailSheet title={chip?.name ?? (row!.kind === "free" ? `${row!.name} ${row!.small ?? "free"}` : short(row!))} line={chip ? chip.lines[0] : row!.kind === "free" ? undefined : row!.side === "cpu" ? "Straight to the processor" : row!.side === "chipset" ? "Through the chipset" : undefined} onClose={onClose} actions={actions.length ? <>{actions}</> : undefined}>
      {row?.look && <p className="bl-look"><LookMark />{row.look}</p>}
      {row?.kind === "usb" && row.look && <p className="ps-sub">Try another cable, then another port.</p>}
      {better && <p className="ps-sub">{better.slot} is free, and runs at {better.text}.</p>}
      <dl className="ps-rows">{lines.map((l) => <div key={l.name} className="ps-row"><dt>{l.name}</dt><dd>{l.value}</dd></div>)}</dl>
    </DetailSheet>
  );
}
