// "Which port is my monitor in?": the ports on the graphics card, or on the back of the board, with the screen in each.
// Windows names the kind of plug a screen is on, never which of several, so one of those is only ever "maybe".

import { appLink } from "../appLink";
import { cardUse, type OutputState } from "../gpuPorts";
import type { DisplayLink, PC } from "../model";
import { pcBuild } from "../pcBuild";
import { rearPanel, type RearPortUse } from "../rearPanel";
import { pageHint } from "./board";
import { boardName, listed } from "./boardPlace";
import { none, textOf, type Built, type VisualData, type VisualInput, type VisualKind } from "./data";
import type { PortsVisual } from "./types";
import { visualText } from "./words";

type Port = PortsVisual["ports"][number];
const PLUGS: Partial<Record<NonNullable<DisplayLink["connection"]>, [kind: string, name: string]>> = { hdmi: ["hdmi", "HDMI"], displayport: ["dp", "DisplayPort"], "usb-c": ["usb-c", "USB-C"], dvi: ["dvi", "DVI"], vga: ["vga", "VGA"] };
const STATE: Record<OutputState, Port["state"]> = { used: "used", free: "free", some: "maybe", unknown: "unknown" };
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const fastest = (s: DisplayLink) => s.maxRefreshHz ?? s.refreshHz;

/** Each screen with its rates, for the words around the drawing. */
const rates = (screens: readonly DisplayLink[]) => screens.map((s) => `${s.name}: ${s.refreshHz} Hz now${s.maxRefreshHz && s.maxRefreshHz > s.refreshHz ? `, up to ${s.maxRefreshHz} Hz` : ""}`);

/** The ports a screen is known to be in, and only those: for a laptop, or a card or board whose ports Rig has no list of. */
const portsOf = (screens: readonly DisplayLink[]): Port[] => screens.flatMap((s) => { const p = s.connection && PLUGS[s.connection]; return p ? [{ kind: p[0], name: p[1], holds: s.name, state: "used" as const }] : []; });

/** Marks the port the question is about: the one with this screen in it, or this kind of port. */
function marked(ports: Port[], on: { screen?: DisplayLink; port?: string }): Port[] {
  const q = squash(on.port ?? ""), name = on.screen?.name;
  const byName = q ? ports.filter((p) => squash(p.name) === q) : [], hits = byName.length ? byName : q ? ports.filter((p) => squash(p.name).includes(q)) : ports.filter((p) => name && p.holds?.split(" or ").includes(name));
  return ports.map((p) => (hits.includes(p) ? { ...p, pick: true } : p));
}

interface Ask { d: VisualData; screens: DisplayLink[]; card?: string; target?: DisplayLink; port?: string; fast: boolean }

function shown(a: Ask, v: Omit<PortsVisual, "kind">, more: readonly (string | undefined)[]): Built {
  const visual: PortsVisual = { kind: "ports", ...v, ports: marked(v.ports, { screen: a.target, port: a.port }) };
  return { visual, says: [visualText(visual, a.d), ...rates(a.screens), ...more.filter(Boolean)].join("\n") };
}

const CABLE = "The cable has to carry it too: DisplayPort, or HDMI 2.0 or newer.";

function onCard(a: Ask): Built {
  const { d, screens } = a, gpu = pcBuild(d.view).gpu, use = cardUse(gpu?.ports, d.view.displays), open = appLink({ kind: "part", part: "gpu", tab: "ports" });
  const away = use.elsewhere.map((e) => `${e.name}: ${e.note}`), base = { title: "Ports on the graphics card", open };
  if (!use.groups.length) {
    const here = screens.filter((s) => s.onCard !== false), ports = portsOf(here);
    const unsure = "Rig doesn't know exactly which graphics card this is, so ";
    if (!ports.length) return none(here.length ? "Windows doesn't say which kind of port your screen is in." : `${unsure}it can't show its ports, and no screen is plugged into it.`, "They can pick the card's model on its Ports tab in My PC, and then Rig has its ports.");
    if (a.fast && !ports.some((p) => p.kind === "dp")) return none(`${unsure}it can't say which ports it has besides the one in use. If it has a DisplayPort, that's the usual one for a high refresh rate.`);
    return shown({ ...a, ...(a.fast ? { port: "DisplayPort", target: undefined } : {}) }, { ...base, sub: a.card, ports, note: a.fast ? CABLE : `${unsure}only the ports with a screen in them are here.` }, away);
  }
  const ports = use.groups.flatMap((g) => g.outputs.map((o): Port => {
    const holds = o.screen ?? (o.state === "some" ? g.screens.map((s) => s.name).join(" or ") : undefined);
    return { kind: o.kind, name: o.label, state: STATE[o.state], ...(holds ? { holds } : {}) };
  }));
  const unsure = use.groups.find((g) => g.outputs[0].state === "some" || (g.outputs[0].state === "used" && !g.outputs[0].screen));
  const notes = [
    a.fast ? CABLE : use.unknown ? "Windows doesn't say which kind of port each screen is in." : unsure && `Windows doesn't say which ${unsure.title.replace(/ \(.*/, "")} ${unsure.screens.length > 1 ? "each screen" : unsure.screens[0].name} is in.`,
    !a.fast && use.elsewhere[0] && d.view.displays?.some((s) => s.onCard === false && s.name === use.elsewhere[0].name) ? `${use.elsewhere[0].name} isn't here: it's plugged into the motherboard.` : undefined,
    gpu?.likely ? "These are the ports of the card Rig thinks this is." : undefined,
  ].filter(Boolean);
  const v = { ...base, sub: gpu!.model, ports, ...(notes.length ? { note: notes.join(" ") } : {}) };
  const more = [`Versions: ${[...new Set(gpu!.ports!.outputs.filter((o) => o.version).map((o) => `${o.label.replace(/ \d$/, "")} ${o.version}`))].join(", ")}`, ...away];
  return a.fast ? shown({ ...a, target: undefined, port: bestFor(ports, screens) }, v, more) : shown(a, v, more);
}

/** The port for the fastest screen: the DisplayPort it's already in, else a free one. HDMI only on a card with no DisplayPort. */
function bestFor(ports: readonly Port[], screens: readonly DisplayLink[]): string | undefined {
  const kind = ["dp", "hdmi", "usb-c", "dvi"].find((k) => ports.some((p) => p.kind === k)), of = ports.filter((p) => p.kind === kind);
  const fast = [...screens].sort((x, y) => fastest(y) - fastest(x))[0], its = of.find((p) => p.holds?.split(" or ").includes(fast?.name ?? ""));
  // Which of them it's in isn't known, so the whole kind is marked.
  if (its?.state === "maybe") return its.name.replace(/ \d$/, "");
  return (its ?? of.find((p) => p.state === "free") ?? of[0])?.name;
}

const REAR: Record<RearPortUse["kind"], (p: RearPortUse) => string> = { video: (p) => (p.plug === "hdmi" ? "hdmi" : "dp"), usb: (p) => (/usb-c/i.test(p.name) ? "usb-c" : "usb"), network: () => "network", audio: () => "audio" };

async function onBack(a: Ask): Promise<Built> {
  const { d, card, screens } = a, board = await d.board();
  if (!board) return none("Rig hasn't read which motherboard this PC has yet, so it has no ports to show.");
  // With no graphics card, every screen is on the board, whatever an older read left unsaid.
  const all = card ? screens : screens.map((s) => ({ ...s, onCard: false })), here = all.filter((s) => s.onCard === false), panel = rearPanel(board, all, card);
  const base = { title: "Ports on the back of the board", sub: boardName(d.view), open: appLink({ kind: "part", part: "motherboard", tab: "slots" }) };
  const asks = { ...a, target: a.target ?? here[0], ...(a.fast ? { port: "DisplayPort", target: undefined } : {}) };
  if (!panel?.ports.length) {
    const ports = portsOf(here), why = "Rig doesn't have a list of this board's ports";
    return ports.length ? shown(asks, { ...base, ports, note: `${why}, so only the ones with a screen in them are here.` }, [panel?.check?.says]) : none(`${why} yet.`, pageHint(d, undefined, "rear-io"));
  }
  const placed = panel.ports.flatMap((p) => p.screens), lost = panel.screens.filter((s) => !placed.includes(s)), unsaid = !d.view.displays || all.some((s) => s.onCard === undefined);
  const ports = panel.ports.map((p): Port => {
    const video = p.kind === "video", holds = p.screens.length ? p.screens.join(" and ") : video && lost.length ? lost.join(" or ") : undefined;
    return { kind: REAR[p.kind](p), name: p.name, ...(p.count ? { count: p.count } : {}), ...(holds ? { holds } : {}), state: p.screens.length ? "used" : !video || unsaid ? "unknown" : lost.length ? "maybe" : "free" };
  });
  return shown(asks, { ...base, ports, note: "Windows only says what's in the screen ports. The ports may sit in another order on the back." }, [panel.check?.says, ...panel.ports.flatMap((p) => (p.note ? [`${p.name}: ${p.note}`] : []))]);
}

/** The graphics card, by the name Windows gives it, or undefined with only the processor's own graphics. */
const cardIn = (v: PC) => (v.board ? v.board.gpu : v.parts?.gpu?.name);

async function build(input: VisualInput, d: VisualData): Promise<Built> {
  const of = textOf(input.of), asked = textOf(input.place), q = squash(asked);
  const screens = (d.view.displays ?? []).filter((s) => s.connection !== "internal" && s.connection !== "wireless");
  const target = q ? screens.find((s) => squash(s.name).includes(q) || q.includes(squash(s.name))) : undefined;
  const port = q && !target ? Object.values(PLUGS).find((p) => q.includes(squash(p[1])))?.[1] ?? (/usb|lan|ethernet|network|audio|headphone/.exec(q)?.[0].replace(/ethernet|network/, "lan").replace("headphone", "audio")) : undefined;
  if (q && !target && !port && !/monitor|screen|display|port/.test(q)) return none(`Rig doesn't see ${asked} plugged into this PC.`, screens.length ? `The screens Windows names, as data: ${listed(screens.map((s) => s.name))}.` : undefined);
  const main = target ?? screens.find((s) => s.name === d.inventory?.displays.find((x) => x.primary)?.name) ?? screens[0];
  if (d.view.kind === "laptop") {
    const ports = portsOf(screens);
    if (!ports.length) return none(screens.length ? "Windows doesn't say which kind of port your screen is in." : "No other screen is plugged into this laptop, and Windows doesn't list a laptop's ports, so there's nothing to show.", pageHint(d, undefined, "rear-io"));
    return shown({ d, screens, target: main, fast: false }, { title: "Ports with a screen in them", ports, note: "Windows doesn't list a laptop's other ports." }, []);
  }
  const card = cardIn(d.view), ask: Ask = { d, screens, card, target: port ? undefined : main, port, fast: of === "fastest" };
  if (!card) return of === "graphics" ? none("This PC has no graphics card, so its screens plug into the motherboard.", "Ask for of: back.") : onBack(ask);
  // A screen on the board with a card in is the one thing worth seeing first.
  const stray = target ?? screens.find((s) => s.onCard === false), rear = of === "back" || (!of && (stray?.onCard === false || /usb|lan|audio/i.test(port ?? "") && port !== "USB-C"));
  return rear ? onBack({ ...ask, target: port ? undefined : target ?? stray }) : onCard({ ...ask, target: port ? undefined : target ?? [main, ...screens].find((s) => s && s.onCard !== false) });
}

export const portRow: VisualKind = {
  what: "ports",
  answers: "Which port is my monitor in? Is my screen plugged into the graphics card or the motherboard? Which port should I use for 144 Hz? What ports are on the back?",
  fields: ["of", "place"],
  takes: "of: graphics for the graphics card's ports, back for the motherboard's, fastest for the one to use for a high refresh rate. Leave it out to show the ports the screen is in. place: a screen's name, or a kind of port like HDMI, to mark.",
  build,
};
