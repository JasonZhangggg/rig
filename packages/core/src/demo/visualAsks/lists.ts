import { incidents, type IncidentKind } from "../../incidents";
import { spaceText } from "../../space";
import type { Visual, VisualData } from "../../visuals";
import type { VisualAsk } from ".";

const DAY = 864e5;
const iso = (t: number) => new Date(t).toISOString();
/** A title inside a sentence. Names keep their capital: "Windows crashed", "Discord.exe crashed". */
const lower = (s: string) => (/^(The|A|An|Turned|Installed|Changed|Made|Ran|Hardware|Healthy|Your)\b/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** The newest incident of the kind a question names, by the ref Claude would read in the PC block. */
function refFor(q: string, d: VisualData): string {
  const kind: IncidentKind = /black|reset|driver/.test(q) ? "driverReset" : /shut|turned off|switched off/.test(q) ? "shutdown" : "blueScreen";
  return `i${Math.max(0, incidents(d.events).findIndex((i) => i.kind === kind)) + 1}`;
}

function nightOf(now: number): { from: string; to: string } {
  const from = new Date(now - DAY), to = new Date(now);
  return { from: iso(from.setHours(18, 0, 0, 0)), to: iso(Math.min(now, to.setHours(8, 0, 0, 0))) };
}

function beforeSays(v: Visual): string {
  if (v.kind !== "events") return "";
  const at = v.rows.findIndex((r) => r.lead), last = v.rows[at - 1];
  return last ? `The last thing logged before it: ${lower(last.title)}. That doesn't prove it's the cause, but it's the first thing to check.` : "Nothing stands out right before it, so the log alone doesn't say why.";
}

function logSays(v: Visual): string {
  if (v.kind !== "events") return "";
  const lead = v.rows.find((r) => r.lead)!;
  return v.rows.length === 1 ? `Just one thing that matters: ${lower(lead.title)}.` : `${v.rows.length} things stand out. The one to look at first: ${lower(lead.title)}.`;
}

function tableSays(v: Visual, lead: (r: string[]) => string, rest: string): string {
  if (v.kind !== "table") return "";
  return v.lead == null ? rest : lead(v.rows[v.lead]);
}

const MINE = "(my|the|this (pc|computer|laptop)'s)", SHOW = "(list|show( me)?|what are)( all)?( of)?";

export const listAsks: readonly VisualAsk[] = [
  {
    asks: /what (happened|was going on|came|went on) .*(before|around|when) .*(crash|blue ?screen|shut|turned off|switched off|reset|went black)/,
    doing: "Reading what was logged before it",
    show: (q, d) => ({ what: "events", incident: refFor(q, d) }),
    says: beforeSays,
  },
  {
    asks: /what (did|has) (my|the|this) (pc|computer|laptop) (log|logged)\b|what happened (on my (pc|computer|laptop) )?(last night|this week)/,
    doing: "Reading the log",
    show: (q, d) => ({ what: "events", ...(/week/.test(q) ? { from: iso(d.now - 7 * DAY) } : /last night/.test(q) ? nightOf(d.now) : {}) }),
    says: logSays,
  },
  {
    asks: /what('s| has| was|) ?(changed|been installed|installed)\b.*(this|past|last) (week|month)/,
    doing: "Reading what changed",
    show: (q, d) => ({ what: "events", of: "changes", from: iso(d.now - (/month/.test(q) ? 30 : 7) * DAY) }),
    says: (v) => (v.kind === "events" ? `${v.rows.length === 1 ? "One thing:" : `${v.rows.length} things. The latest:`} ${lower(v.rows.at(-1)!.title)}.` : ""),
  },
  {
    asks: /what('s| is) (filling|using|taking|eating)( up)? .*(drive|ssd|disk|space|\b[a-z]:)|how full (is|are) .*(drives?|ssd|disk|\b[a-z]:)/,
    doing: "Reading what's on the drive",
    show: (q) => ({ what: "drive", drive: (/\b([a-z]):/.exec(q) ?? /\b([b-z]) drive\b/.exec(q))?.[1] }),
    says: (v) => {
      if (v.kind !== "space") return "";
      const [top] = v.parts, big = top?.top?.[0], room = v.free / v.total;
      return `Your ${v.title} ${room < 0.1 ? "is nearly full" : room < 0.25 ? "is filling up" : "has plenty of room"}, with ${spaceText(v.free)} free.${big ? ` ${top.name} take the most, ${spaceText(top.gb)}, and the biggest thing there is ${big.name} at ${spaceText(big.gb)}.` : ""}`;
    },
  },
  {
    asks: new RegExp(`${SHOW} ${MINE} drives\\b|what drives (do i|does)`),
    doing: "Reading your drives",
    show: () => ({ what: "table", of: "drives" }),
    says: (v) => tableSays(v, (r) => `Your ${r[0]} is the one to look at: ${[r[3] && r[3] !== "Healthy" && lower(r[3]), r[2] && `it has ${r[2]} free`].filter(Boolean).join(", ")}.`, "They're all in good shape, with room to spare."),
  },
  {
    asks: new RegExp(`(memory|ram) sticks\\b|${SHOW} ${MINE} (memory|ram)\\b|what (memory|ram) (do i|does)`),
    doing: "Reading your memory",
    show: () => ({ what: "table", of: "memory" }),
    says: (v) => (v.kind === "table" ? (v.rows.length === 1 ? `You have ${v.rows[0][v.figures![0]]} of memory.` : `You have ${v.rows.length} sticks${v.sub ? `, ${v.sub}` : ""}.`) : ""),
  },
  {
    asks: new RegExp(`(what|which|${SHOW})( ${MINE})? (screens|monitors|displays)\\b`),
    doing: "Reading your screens",
    show: () => ({ what: "table", of: "screens" }),
    says: (v) => tableSays(v, (r) => `Your ${r[0]} runs at ${r[2]} but can do ${r[3]}, so it could look smoother.`, "Each one runs as fast as it can."),
  },
  {
    asks: new RegExp(`(which|what|are|any) .*drivers\\b.*\\b(old|outdated|out of date)|(old|outdated) drivers|${SHOW} ${MINE} drivers\\b`),
    doing: "Reading your drivers",
    show: () => ({ what: "table", of: "drivers" }),
    says: (v) => tableSays(v, (r) => `${r[0]} is the one to update: ${r[3] ? `its driver is ${r[3]} old` : `it's on ${r[1]}`}.`, "Your graphics driver is recent, so there's nothing to chase there. An older BIOS is normal and fine to leave alone."),
  },
  {
    asks: new RegExp(`${SHOW} ${MINE} (temps|temperatures)\\b`),
    doing: "Reading your temperatures",
    show: () => ({ what: "table", of: "temps" }),
    says: (v) => tableSays(v, (r) => `Your ${r[0].toLowerCase()} is nearest its limit, and it's at ${r[1]} with a limit of ${r[3]}.`, "None of these has a limit Rig knows, so there's nothing to hold them against."),
  },
  {
    asks: new RegExp(`${SHOW} ${MINE} fans\\b|how fast are my fans`),
    doing: "Reading your fans",
    show: () => ({ what: "table", of: "fans" }),
    says: (v) => (v.kind === "table" ? `${v.rows.length === 1 ? "One fan reports" : `${v.rows.length} fans report`} a speed.` : ""),
  },
];
