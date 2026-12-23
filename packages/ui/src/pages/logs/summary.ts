import { appOf, appWord, explainedAs, eventTitle, type EventKind, type PCEvent } from "@rig/core";

/** Events worth a person's attention: anything but routine Windows noise, power and sleep and updates and installs (normal use, not problems) and the warnings Windows handled on its own. Driver resets are warnings but still show on screen. A shutdown the person explained is settled. */
export const serious = (e: PCEvent) => !explainedAs(e) && e.kind !== "other" && e.kind !== "power" && e.kind !== "change" && (e.level !== "warning" || e.kind === "driver");

export interface Highlight {
  key: string;
  kind: EventKind;
  title: string;
  /** The group as a count's label, like "Driver resets" under a 2. */
  short: string;
  events: PCEvent[];
  last: number;
}

const many = (n: number, one: string, more = `${one}s`) => (n === 1 ? one : more);
const app = (e: PCEvent) => { const file = appOf(e); return file && appWord(file).replace(/\.exe$/i, ""); };
export const blueScreen = (e: PCEvent) => /bugcheck|systemerrorreporting/i.test(e.source);
const froze = (e: PCEvent) => /hang/i.test(e.source);

/** One plain-words line per kind of thing that went wrong, so repeats read as one. */
function describe(e: PCEvent, pcName: string, n: number): Omit<Highlight, "events" | "last"> {
  switch (e.kind) {
    case "driver": return { key: "driver", kind: e.kind, title: "Graphics driver reset", short: many(n, "Driver reset") };
    case "shutdown": return { key: "shutdown", kind: e.kind, title: `${pcName} turned off without shutting down`, short: many(n, "Unexpected shutdown") };
    case "hardware": return { key: "hardware", kind: e.kind, title: "A part reported a hardware error", short: many(n, "Hardware error") };
    case "disk": return { key: "disk", kind: e.kind, title: "A drive reported a problem", short: many(n, "Drive problem") };
    default: {
      if (blueScreen(e)) return { key: "bsod", kind: e.kind, title: "Windows crashed (blue screen)", short: many(n, "Blue screen") };
      const name = app(e);
      const verb = froze(e) ? "stopped responding" : "crashed";
      const what = froze(e) ? many(n, "freeze", "freezes") : many(n, "crash", "crashes");
      return name
        ? { key: `app:${name.toLowerCase()}:${verb}`, kind: e.kind, title: `${name} ${verb}`, short: `${name} ${what}` }
        : { key: `app:?:${verb}`, kind: e.kind, title: eventTitle(e), short: `App ${what}` };
    }
  }
}

/** Whether a count's key is one app crashing or freezing: a grey count, not a red one, as the PC itself is fine. */
export const isApp = (key: string) => key.startsWith("app:");

/** Whether an event's dot is red: a problem with the PC itself. An app crashing is grey, as its count is. */
export const needsLook = (e: PCEvent) => serious(e) && !isApp(describe(e, "", 1).key);

/** System problems first, then by how often, then the newest. */
const weight = (h: Highlight) => (isApp(h.key) ? 1 : 0);

/** The events that matter, one group per thing that went wrong. */
export function highlights(events: readonly PCEvent[], pcName: string): Highlight[] {
  const groups = new Map<string, PCEvent[]>();
  for (const e of events.filter(serious)) {
    const key = describe(e, pcName, 1).key;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups.values()]
    .map((list) => ({ ...describe(list[0], pcName, list.length), events: list, last: Math.max(...list.map((e) => e.t)) }))
    .sort((a, b) => weight(a) - weight(b) || b.events.length - a.events.length || b.last - a.last);
}
