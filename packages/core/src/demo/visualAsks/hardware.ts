import { diagramLabels } from "../../diagrams";
import type { DiagramKind } from "../../manuals";
import type { BoardVisual, PortsVisual, VisualData } from "../../visuals";
import type { VisualAsk } from ".";

const NTH = /(second|third|fourth|2nd|3rd|4th)/;
/** A board Rig has no layout of is drawn as a typical one, and its names aren't printed on the person's. */
const typical = (v: BoardVisual) => v.board.source === "estimated" || v.board.source === "generic";
const several = (v: BoardVisual) => v.spots.length > 1;

/** What a person calls a page, and the kind of diagram that's on it. */
const PAGES: readonly [RegExp, DiagramKind, find?: string][] = [
  [/front panel|power button/, "front-panel", "F_PANEL"], [/m\.?2|ssd/, "m2-slots"], [/memory|ram/, "memory-slots"], [/fan/, "fan-headers", "CPU_FAN"], [/layout|board/, "board-layout"],
];
const pageAsked = (q: string) => PAGES.find(([re]) => re.test(q)) ?? PAGES[PAGES.length - 1];

function portSays(v: PortsVisual): string {
  const on = v.ports.filter((p) => p.pick), name = on[0]?.name.replace(/ \d$/, ""), plug = name === "DisplayPort" ? name : `${name} port`;
  if (!on.length) return "No screen is plugged into these.";
  return `Your ${on[0].holds} is in ${on[0].state === "maybe" ? `one of the ${plug}s` : `the ${plug}`} on the ${/graphics/.test(v.title) ? "graphics card, which is where you want it" : "motherboard, so it runs on the processor's graphics"}.`;
}

export const hardwareAsks: readonly VisualAsk[] = [
  {
    asks: /show me the page\b|page in (my|the) manual/,
    doing: "Finding the page in your manual",
    show: (q, d: VisualData) => {
      const [, kind, find] = pageAsked(q), m = d.manuals.find((x) => x.indexed && x.kind === (d.view.kind === "laptop" ? "laptop" : "motherboard"));
      return { what: "manual_page", manual_id: m?.id, page: m?.diagrams.find((x) => x.kind === kind)?.page, find };
    },
    says: (v, d) => {
      if (v.kind !== "page") return "";
      const label = d.manuals.find((m) => m.id === v.manualId)?.diagrams.find((x) => x.page === v.page)?.kind;
      return `It's page ${v.page} of your motherboard manual${label ? `, ${diagramLabels[label].toLowerCase()}` : ""}. Press it to open the manual there.`;
    },
  },
  {
    asks: /(plug in|connect|wire)\b.*(power|reset) (button|switch)|which pin (is|goes|does)/,
    doing: "Looking up the header's pins",
    show: (q) => ({ what: "pins", place: /(power|reset) (button|switch)/.exec(q)?.[0] ?? /usb 3|usb|audio|cpu fan/.exec(q)?.[0] ?? "front panel header" }),
    says: (v) => {
      if (v.kind !== "pins") return "";
      const lit = v.pins.filter((p) => p.lit);
      return lit.length ? `It goes on pins ${lit.map((p) => p.n).join(" and ")} of the ${v.title.toLowerCase()}. Either way round works for a button.` : `These are the pins of the ${v.title.toLowerCase()}, each with what it's for.`;
    },
  },
  {
    asks: /which port\b|plugged into the (graphics|motherboard|card)/,
    doing: "Checking where your screens are plugged in",
    show: (q) => (/\d+ ?hz|fastest|refresh/.test(q) ? { what: "ports", of: "fastest" } : { what: "ports" }),
    says: (v, d) => {
      if (v.kind !== "ports") return "";
      const fast = [...(d.view.displays ?? [])].sort((a, b) => (b.maxRefreshHz ?? 0) - (a.maxRefreshHz ?? 0))[0];
      if (/^The cable/.test(v.note ?? "") && fast) {
        const on = v.ports.find((p) => p.pick);
        return `Use ${on?.name.replace(/ \d$/, "") ?? "DisplayPort"}.${on?.holds?.includes(fast.name) ? ` Your ${fast.name} is already in one${fast.maxRefreshHz && fast.maxRefreshHz > fast.refreshHz ? `, but Windows runs it at ${fast.refreshHz} Hz when it can do ${fast.maxRefreshHz} Hz` : ""}.` : ""}`;
      }
      return portSays(v);
    },
  },
  {
    asks: /(which|what) slot .*(new|more|another).*(memory|ram|ssd|drive|graphics card)/,
    doing: "Looking at what's free on your board",
    show: (q) => ({ what: "board", add: /memory|ram/.test(q) ? "memory" : /graphics/.test(q) ? "graphics" : "storage" }),
    says: (v) => (v.kind === "board" ? `${several(v) ? "They go" : "It goes"} in ${typical(v) ? `${v.label.replace(/Slot/g, "slot")}, on most boards` : v.label}.` : ""),
  },
  {
    asks: /where('s| is| are) (my|the) (second|third|fourth|2nd|3rd|4th) (m\.?2|ram|memory)|where does the (cpu|processor|case) fans? (plug|go|connect)|where('s| is) (my|the) usb-c front header/,
    doing: "Finding it on your board",
    show: (q) => ({ what: "board", place: [NTH.exec(q)?.[0], /m\.?2|ram|memory|(cpu|processor|case) fan|usb-c front header/.exec(q)?.[0]].filter(Boolean).join(" ") }),
    says: (v) => (v.kind !== "board" ? "" : typical(v) ? "It's usually about here. Look for its name printed on the board beside it." : `${several(v) ? "Any of these works. Each has its name" : `It's ${v.label}. The name is`} printed on the board beside it.`),
  },
];
