// What this board still has room for: each kind of part, the places it fits, and what it runs at there. Only from the
// slots' own record, the board's manual and what Windows shows: where none of them says, neither does Rig, and it never
// says that nothing else switches off.
import type { BoardShape } from "./build";
import type { UsageGroup } from "./boardUsage";
import type { ManualFacts } from "./manualFacts";
import { planUpgrade } from "./boardPlan";
import { sharesOf } from "./slotSpec";
import { memorySeats, movesText, usbUse } from "./sheet/boardLanes";
import { linkRate, linkText, type Lane, type LaneGroup } from "./sheet/lanes";
import type { UnitFacts } from "./sheet/model";
import { factOf, unitsOf } from "./sheet/sheet";

export type AddKind = "m2" | "sata" | "memory" | "graphics" | "card" | "usb";
export interface AddPlace {
  kind: AddKind;
  label: string;
  /** Beside its name: "2 free", "Full", "Not known". */
  short: string;
  /** The board's items it goes in, to light on the drawing. */
  items: string[];
  title: string;
  lines: string[];
  /** The manual says it: its page. */
  page?: number;
  /** Nothing Rig has says, so the manual is where to look. */
  ask?: true;
}

const isM2 = (l: Lane) => /^M\.?2/i.test(l.slot);
const speed = (l: Lane) => { const rate = linkRate(l.slotLink); return [l.slotLink && linkText(l.slotLink), rate && movesText(rate)].filter(Boolean).join(", "); };
const free = (n: number) => (n ? `${n} free` : "Full");

export interface AddInput { board: BoardShape; usage: readonly UsageGroup[]; lanes: LaneGroup[] | null; units: readonly UnitFacts[] | undefined; manual?: ManualFacts | null; laptop?: boolean }

export function whatFits({ board, usage, lanes, units, manual, laptop }: AddInput): AddPlace[] {
  const known = !laptop && board.source !== "generic" && board.source !== "estimated";
  const all = (lanes ?? []).flatMap((g) => g.lanes), out: AddPlace[] = [];
  const item = (name: string) => (known ? board.items.find((i) => i.name === name) : undefined), ids = (ls: readonly Lane[]) => ls.flatMap((l) => item(l.slot)?.id ?? []);
  const mb = unitsOf(units, "motherboard")[0], most = factOf(mb, "motherboard.memMax");

  // M.2: the slots the board lists, or the ones its record has.
  const m2 = all.filter((l) => isM2(l) && (l.slot !== "M.2" || !l.used)), open = m2.filter((l) => !l.used).sort((a, b) => (linkRate(b.slotLink) ?? 0) - (linkRate(a.slotLink) ?? 0));
  if (open.length) {
    const [best, ...rest] = open, at = item(best.slot), told = manual?.m2Slots?.value.find((s) => s.name === best.slot.toUpperCase())?.shares;
    const shares = at ? sharesOf(at, board).map((s) => s.says) : [];
    out.push({ kind: "m2", label: "M.2 SSD", short: free(open.length), items: ids([best]), title: best.slot, lines: [speed(best), ...(shares.length ? shares : told?.length ? [`Shares lanes with ${told.join(" and ")}`] : []), ...(m2.some((l) => l.guessed) ? ["Rig guesses which slots are taken"] : []), ...(rest.length ? [`Also free: ${rest.map((l) => l.slot).join(", ")}`] : [])].filter(Boolean),
      ...(!shares.length && told?.length ? { page: manual!.m2Slots!.page } : {}) });
  } else if (m2.length) out.push({ kind: "m2", label: "M.2 SSD", short: "Full", items: ids(m2), title: "Every M.2 slot is taken", lines: ["Swap a drive for a bigger one"] });
  else if (!laptop) out.push({ kind: "m2", label: "M.2 SSD", short: "Not known", items: [], title: "Rig can't see its M.2 slots", lines: [], ask: true });

  const sata = usage.find((g) => g.key === "sata"), ports = known && sata?.total ? sata.total - (sata.used ?? 0) : undefined;
  if (!laptop) out.push(ports === undefined ? { kind: "sata", label: "SATA drive", short: "Not known", items: [], title: "Rig can't count its SATA ports", lines: [], ask: true }
    : { kind: "sata", label: "SATA drive", short: free(ports), items: sata!.slots.map((s) => s.id), title: ports ? "Any free SATA port" : "Every SATA port is taken", lines: ports ? ["Needs a power plug too"] : [] });

  const seats = memorySeats(units);
  if (seats && seats !== "built in") {
    const left = seats.total - seats.used, plan = known ? planUpgrade(board, [...usage], "memory") : null, names = plan?.items.map((id) => board.items.find((i) => i.id === id)!.name) ?? [];
    out.push({ kind: "memory", label: "Memory", short: free(left), items: left ? plan?.items ?? [] : [], title: !left ? "Every memory slot is full" : names.length ? names.join(" and ") : `${left} ${left === 1 ? "slot" : "slots"} free`,
      lines: [...(typeof most === "number" ? [`Takes up to ${most} GB in all`] : []), ...(!left ? ["Swap the sticks for bigger ones"] : seats.used === 1 ? ["A second stick doubles the channels"] : seats.used + names.length >= 4 ? ["Four sticks may run slower"] : [])] });
  }

  if (!laptop) {
    const pcie = all.filter((l) => !isM2(l) && l.slot !== "SATA" && l.slotLink && !l.kind?.match(/Ethernet|Network/)), card = pcie.find((l) => l.unit === "gpu"), long = card ?? pcie.filter((l) => !l.used && l.slotLink!.lanes === 16)[0];
    if (long) out.push({ kind: "graphics", label: "Graphics card", short: card ? "Swap" : "1 free", items: ids([long]), title: long.slot, lines: [speed(long), ...(card?.what ? [`Takes the ${card.what}'s place`] : [])] });
    const small = pcie.filter((l) => !l.used && l !== long);
    if (small.length) out.push({ kind: "card", label: "Wi-Fi or sound card", short: free(small.length), items: ids(small), title: small.length === 1 ? small[0].slot : "Any of these", lines: [...new Set([...small.map((l) => (small.length > 1 ? `${l.slot}: ${speed(l)}` : speed(l))), ...small.flatMap((l) => { const at = item(l.slot); return at ? sharesOf(at, board).map((s) => s.says) : []; })])] });
  }

  const usb = laptop ? undefined : usbUse(mb);
  if (usb) out.push({ kind: "usb", label: "USB device", short: free(usb.free), items: known ? board.items.filter((i) => i.kind === "io").map((i) => i.id) : [], title: usb.free ? `${usb.free} free ${usb.free === 1 ? "port" : "ports"}` : "Every port is taken", lines: usb.kinds.map((k) => `${k.count} ${k.name}`) });
  return out;
}
