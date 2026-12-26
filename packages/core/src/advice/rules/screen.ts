// Screens: their fastest rate, G-SYNC, color depth and format where the cable has room, and HDR's one-time setup.
import { ORDER, type Advice, type NonEmpty } from "../model";
import { sources, type Rule, type RuleBook } from "../rule";
import type { Facts } from "../facts";
import { refreshFix } from "../../actions";
import type { UnitFacts } from "../../sheet/model";

const from = sources({
  hz: { url: "https://www.nvidia.com/en-us/geforce/guides/gfecnt/202010/system-latency-optimization-guide/", what: "A higher refresh rate cuts lag", read: "2026-12-24" },
  gsync: { url: "https://www.nvidia.com/content/Control-Panel-Help/vLatest/en-us/mergedProjects/nvdsp/To_use_variable_refresh_rates.htm", what: "Set up G-SYNC, step by step", read: "2026-12-24" },
  color: { url: "https://www.nvidia.com/content/Control-Panel-Help/vLatest/en-us/mergedProjects/Display/CS_Change_Resolution_Advanced.htm", what: "Output color depth and format", read: "2026-12-24" },
  hdr: { url: "https://support.microsoft.com/en-us/windows/hardware/display-graphics/calibrate-your-hdr-display-using-the-windows-hdr-calibration-app", what: "Windows HDR Calibration", read: "2026-12-24" },
});

const gbs = (s: string | undefined) => { const n = parseFloat(s ?? ""); return Number.isFinite(n) ? n : undefined; };
const onNvidia = (l: Facts, u: UnitFacts) => /nvidia|geforce/i.test(l.text("display.gpu", u) ?? "");
/** What the picture takes, at the fastest rate too: that's worth setting as well, and both have to fit the cable. */
const needsOf = (l: Facts, u: UnitFacts) => { const now = gbs(l.text("display.needs", u)); return now && Math.max(now, gbs(l.text("display.needsMax", u)) ?? 0); };
const undo: NonEmpty<string> = ["Pick the old value in the same place."];

/** A rule asked of every screen, each on its own. */
const each = (id: string, one: (l: Facts, u: UnitFacts) => Advice | null): Rule => ({ id, advise: (l) => l.units("display").flatMap((u) => one(l, u) ?? []) });

const refresh = each("screen.refresh", (l, u) => {
  const now = l.number("display.refresh", u), max = l.number("display.refreshMax", u);
  if (!now || !max) return null;
  const base = { id: "screen.refresh", part: "display" as const, unit: u.id, title: "Refresh rate" };
  // As Windows names the screen, which is what the change goes by.
  const change = refreshFix({ name: (l.input.pc.displays ?? []).find((d) => u.name.includes(d.name) || d.name.includes(u.name))?.name ?? u.name, refreshHz: now, maxRefreshHz: max });
  if (!change) return { ...base, order: ORDER.last, state: "right", is: `${now} Hz, its fastest`, basis: [{ kind: "read", say: "From Windows' list for this screen." }] };
  return {
    ...base, order: ORDER.safety, state: "try", set: [{ what: "Refresh rate", now: `${now} Hz`, to: `${max} Hz` }], gain: "Smoother, less lag", risk: "none",
    steps: ["Press the button. Rig shows the change first."], test: ["Move a window fast. It should look smoother."], undo: ["Undo it in Changes."],
    opens: { label: `Set ${max} Hz`, change: { kind: "fix", call: change } }, basis: [{ kind: "read", say: `This screen lists ${max} Hz.` }, { kind: "maker", say: "NVIDIA: more Hz is the best cut in display lag.", url: from.hz.url }],
  };
});

const gsync = each("screen.vrr", (l, u) => {
  const range = /(\d+) to (\d+) Hz/.exec(l.text("display.adaptive", u) ?? "");
  if (!range || !l.text("display.vrr", u)?.startsWith("Off")) return null;
  return {
    id: "screen.vrr", part: "display", unit: u.id, title: "Turn on G-SYNC", order: ORDER.big, state: "try",
    set: [{ what: "G-SYNC", now: "Off", to: "On", where: "NVIDIA Control Panel, Set up G-SYNC" }], gain: "No tearing", risk: "low", why: `This screen follows games from ${range[1]} to ${range[2]} Hz.`,
    steps: ["Tick Enable G-SYNC, G-SYNC Compatible.", "Pick this screen, tick Enable settings for it.", "Press Apply."],
    test: ["Play a game. Watch for flicker in dark scenes."], undo: ["Untick it in the same place."],
    basis: [{ kind: "read", say: "What the screen and NVIDIA's driver say." }, { kind: "maker", say: "NVIDIA's own steps.", url: from.gsync.url }],
  };
});

const depth = each("screen.bits", (l, u) => {
  const carries = gbs(l.text("display.carries", u)), needs = needsOf(l, u), bits = parseInt(l.text("display.bits", u) ?? "", 10);
  if (bits !== 8 || !/^1[02]/.test(l.text("display.panelBits", u) ?? "") || l.text("display.hdr", u) !== "On" || /4:2:/.test(l.text("display.format", u) ?? "") || !onNvidia(l, u) || !carries || !needs || needs * 1.25 > carries) return null;
  return {
    id: "screen.bits", part: "display", unit: u.id, title: "10-bit color", order: ORDER.small, state: "try",
    set: [{ what: "Output color depth", now: "8 bpc", to: "10 bpc", where: "NVIDIA Control Panel, Change resolution" }], gain: "Smoother skies in HDR", risk: "none",
    steps: ["Pick Use NVIDIA color settings.", "Set Output color depth to 10 bpc."], test: ["The picture should come back in a second."], undo,
    basis: [{ kind: "math", say: `10-bit takes ${(needs * 1.25).toFixed(1)} of the cable's ${carries.toFixed(1)} Gb/s.` }, { kind: "maker", say: "NVIDIA's color settings.", url: from.color.url }],
  };
});

const format = each("screen.format", (l, u) => {
  const now = l.text("display.format", u) ?? "", carries = gbs(l.text("display.carries", u)), needs = needsOf(l, u), share = now.includes("4:2:2") ? 2 : now.includes("4:2:0") ? 1.5 : 0;
  if (!share || !onNvidia(l, u) || !carries || !needs || (needs * 3) / share > carries) return null;
  return {
    id: "screen.format", part: "display", unit: u.id, title: "Full color", order: ORDER.big, state: "try",
    set: [{ what: "Output color format", now, to: "RGB", where: "NVIDIA Control Panel, Change resolution" }], gain: "Sharper small text", risk: "none",
    steps: ["Pick Use NVIDIA color settings.", "Set Output color format to RGB."], test: ["Read small red text on black."], undo,
    basis: [{ kind: "math", say: `RGB takes ${((needs * 3) / share).toFixed(1)} of the cable's ${carries.toFixed(1)} Gb/s.` }, { kind: "maker", say: "NVIDIA's color settings.", url: from.color.url }],
  };
});

/** The cable runs below what both ends can do, and the picture is short of room for it. DisplayPort only: HDMI doesn't say. */
const cable = each("screen.cable", (l, u) => {
  const speed = (s: string | undefined) => gbs(/\(([\d.]+) Gb\/s\)/.exec(s ?? "")?.[1]);
  const now = speed(l.text("display.link", u)), max = speed(l.text("display.linkMax", u)), carries = gbs(l.text("display.carries", u)), most = gbs(l.text("display.needsMax", u));
  if (!now || !max || now >= max || !carries || !most || most <= carries) return null;
  return {
    id: "screen.cable", part: "display", unit: u.id, title: "Try another cable", order: ORDER.big, state: "try",
    set: [{ what: "Cable speed", now: `${now} Gb/s`, to: `${max} Gb/s` }], gain: "Room for its fastest", risk: "none", why: `Its fastest picture needs ${most.toFixed(1)}, this link carries ${carries.toFixed(1)} Gb/s.`,
    steps: ["Swap in another DisplayPort cable, short if you can."], test: ["Look here again. The speed should be up."], undo: ["Put the old cable back."],
    basis: [{ kind: "read", say: "What the card and the screen agreed on." }],
  };
});

const hdr = each("screen.hdr", (l, u) => (l.text("display.hdr", u) !== "On" ? null : {
  id: "screen.hdr", part: "display", unit: u.id, title: "Calibrate HDR", order: ORDER.small, state: "try",
  set: [{ what: "HDR color profile", to: "Made for this screen", where: "Windows HDR Calibration app" }], gain: "Right brights and darks", risk: "none",
  steps: ["Get Windows HDR Calibration from the Microsoft Store.", "Run it full screen on this screen.", "Set its three patterns, then save."],
  test: ["Bright skies should keep their detail."], undo: ["Color Management, All Profiles, pick it, Remove."],
  basis: [{ kind: "read", say: "HDR is on." }, { kind: "maker", say: "Microsoft's guide to the app.", url: from.hdr.url }],
}));

export const screenRules: RuleBook = { sources: from, rules: [refresh, gsync, depth, format, cable, hdr] };
