// How Rig looks on this device: light or dark, its one family of colors, the chrome around
// them, corners, spacing, text size and motion. The stylesheet reads the tokens set here, so a
// change shows on every screen at once.

export type RGB = [number, number, number];

export const hexToRgb = (hex: string): RGB => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as RGB;
};
export const rgbToHex = (c: RGB) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
export const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

const toLinear = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const fromLinear = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** WCAG relative luminance, 0 for black to 1 for white. */
export const luminance = (hex: string) => { const [r, g, b] = hexToRgb(hex).map(toLinear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

/** WCAG contrast ratio between two colors, 1 to 21. */
export const contrast = (a: string, b: string) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** Mixes a toward b by t (0 is a, 1 is b). */
export const mix = (a: string, b: string, t: number) => { const x = hexToRgb(a), y = hexToRgb(b); return rgbToHex(x.map((v, i) => v + (y[i] - v) * t) as RGB); };

// ----- Telling two colors apart, also with color blindness -----

// Machado, Oliveira and Fernandes (2009), full strength, in linear RGB.
const visions: Record<string, number[]> = {
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};

export function seenWith(hex: string, vision: keyof typeof visions) {
  const m = visions[vision], [r, g, b] = hexToRgb(hex).map(toLinear);
  const out = [0, 1, 2].map((i) => Math.min(1, Math.max(0, m[i * 3] * r + m[i * 3 + 1] * g + m[i * 3 + 2] * b)));
  return rgbToHex(out.map(fromLinear) as RGB);
}

function lab(hex: string): RGB {
  const [r, g, b] = hexToRgb(hex).map(toLinear);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const deltaE = (a: string, b: string) => { const x = lab(a), y = lab(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };

/** How far apart two colors look for the person who sees them least apart: typical vision and the three full color blindnesses. */
export const leastDifference = (a: string, b: string) =>
  Math.min(deltaE(a, b), ...Object.keys(visions).map((v) => deltaE(seenWith(a, v), seenWith(b, v))));

/** Settled and Needs a look must stay this far apart for everyone. */
export const DISTINCT = 20;

// ----- Rig's colors -----

/**
 * One family of colors for every screen: three for status and one for each part. Each has a solid (a dot, a chart mark,
 * a ring), a text shade that reads on the page and on its own wash, and the wash is mixed from the solid in the
 * stylesheet. `slate` is the quiet one, for what's normal and for parts with nothing to color.
 */
export const hueNames = ["green", "amber", "red", "blue", "indigo", "teal", "pink", "yellow", "gray"] as const;
export type Hue = (typeof hueNames)[number];
export type HueSet = Record<Hue, { solid: string; text: string }>;

// Readings are in graphite ink (styles/tokens.css, --data), and only status is in color: green for fine, amber for worth
// a look (and for running hot) and red for a problem, nothing else. The parts take one cool family that sits with Rig's blue and has no orange in
// it: a blue processor, a violet graphics card, a teal memory, a steel storage and a navy for fans. Each is a step apart
// in lightness as well as hue, so they stay apart from each other and from red with color blindness too
// (test/appearance.test.tsx). The hue names are only keys: "pink" is the steel and "yellow" the navy.
const light: HueSet = {
  green: { solid: "#1B9670", text: "#0F6E52" },
  amber: { solid: "#B8730F", text: "#8A5300" },
  red: { solid: "#B3190F", text: "#9C1A12" },
  blue: { solid: "#2457D6", text: "#2A52C4" },
  indigo: { solid: "#A26BDB", text: "#7140B0" },
  teal: { solid: "#0F8A6E", text: "#0B6B56" },
  pink: { solid: "#6C88A8", text: "#3F5C78" },
  yellow: { solid: "#2A3F7A", text: "#2A3F7A" },
  gray: { solid: "#5A5A5F", text: "#48484C" },
};
const dark: HueSet = {
  green: { solid: "#38B58B", text: "#6FDDB6" },
  amber: { solid: "#D68A2C", text: "#F0B060" },
  red: { solid: "#CD4739", text: "#F5A096" },
  blue: { solid: "#7397FF", text: "#9DB6FF" },
  indigo: { solid: "#DCA6F7", text: "#E3C2F8" },
  teal: { solid: "#4CC7A6", text: "#74D6BC" },
  pink: { solid: "#9DB2CC", text: "#BACAD9" },
  yellow: { solid: "#6670C8", text: "#AEBAF0" },
  gray: { solid: "#C7C7CC", text: "#D1D1D6" },
};

/** What each status is drawn in. */
export interface StatusHues { good: Hue; look: Hue; problem: Hue }

/**
 * The two ways Rig colors status. Standard is green, amber and red. Easier to tell apart is for color blindness:
 * blue for settled, yellow for needs a look and a dark red for a problem, with no orange, so the three differ in lightness as
 * well as hue. Every status also has its own words and icon, so color is never the only sign.
 */
export const colorSets = [
  { id: "standard", name: "Standard", status: { good: "green", look: "amber", problem: "red" } as StatusHues, light, dark },
  {
    id: "apart", name: "Easier to tell apart", status: { good: "blue", look: "amber", problem: "red" } as StatusHues,
    light: { ...light, amber: { solid: "#9C8200", text: "#6B5900" }, red: { solid: "#A3261E", text: "#8E1C15" } },
    dark: { ...dark, amber: { solid: "#E8CC3A", text: "#F0D86A" }, red: { solid: "#E2564C", text: "#F5A096" } },
  },
] as const;
export type ColorSetId = (typeof colorSets)[number]["id"];

/** The hue each part keeps in every chart, on every screen. The motherboard and the case take the quiet gray. */
export const partHues = { cpu: "blue", gpu: "indigo", ram: "teal", ssd: "pink", fans: "yellow", psu: "gray" } as const satisfies Record<string, Hue>;

export interface Chrome { id: string; name: string; graphite: string; raised: string }
export const chromes: Chrome[] = [
  { id: "graphite", name: "Graphite", graphite: "#0D0D0D", raised: "#2C2C2E" },
  { id: "walnut", name: "Walnut", graphite: "#2A211C", raised: "#382C26" },
  { id: "ink", name: "Ink", graphite: "#172031", raised: "#212B3E" },
  { id: "forest", name: "Forest", graphite: "#16251F", raised: "#20312A" },
  { id: "plum", name: "Plum", graphite: "#261B29", raised: "#332536" },
];

/** A page tone on the dark theme: the window, a step up from it, the quiet fill inside a page, and the page itself. */
export interface DarkTone { ground: string; band: string; bg: string; surface: string }
/**
 * The window's ground (the sidebar sits on it), a step down from it, the quiet fill inside a page and the cards on it.
 * Grey is Apple's: #F5F5F7 under white cards, or black under #1C1C1E. On dark, each tone has its own near-black set. All are close to neutral grey.
 */
export interface PageTone { id: string; name: string; ground: string; band: string; bg: string; surface: string; dark: DarkTone }
export const pageTones: PageTone[] = [
  { id: "cool", name: "Grey", ground: "#F5F5F7", band: "#E8E8ED", bg: "#F2F2F7", surface: "#FFFFFF", dark: { ground: "#000000", band: "#2C2C2E", bg: "#2C2C2E", surface: "#1C1C1E" } },
  { id: "warm", name: "Sand", ground: "#EEE6DA", band: "#E4DACB", bg: "#F4EEE5", surface: "#FCF9F4", dark: { ground: "#15120E", band: "#37312A", bg: "#2A251F", surface: "#201C17" } },
  { id: "mist", name: "Mist", ground: "#E8EAEC", band: "#DCDFE3", bg: "#F0F1F3", surface: "#FAFAFB", dark: { ground: "#101214", band: "#2E3236", bg: "#24272B", surface: "#1A1C1F" } },
];

/** Light is how Rig ships. Follow system takes Windows' (or the browser's) light or dark setting, and changes with it. */
export const themes = [
  { id: "light", name: "Light" },
  { id: "dark", name: "Dark" },
  { id: "system", name: "Follow system" },
] as const;
export type ThemePick = (typeof themes)[number]["id"];
export type Theme = Exclude<ThemePick, "system">;

let schemeQuery: MediaQueryList | null = null;
const darkQuery = () => {
  if (!schemeQuery && typeof window !== "undefined") schemeQuery = window.matchMedia?.("(prefers-color-scheme: dark)") ?? null;
  return schemeQuery;
};
/** True when the system asks for dark. */
export const systemDark = () => darkQuery()?.matches ?? false;
/** Calls back when the system switches between light and dark. */
export function onSystemTheme(f: () => void) {
  const q = darkQuery();
  if (!q?.addEventListener) return () => {};
  q.addEventListener("change", f);
  return () => q.removeEventListener("change", f);
}

export const cornerSets = [
  { id: "soft", name: "Soft", r: 10, sm: 6, btn: 8 },
  { id: "rounded", name: "Rounded", r: 16, sm: 9, btn: 12 },
  { id: "square", name: "Square", r: 4, sm: 3, btn: 3 },
] as const;

export const densities = [
  { id: "comfortable", name: "Comfortable", gap: 12, fs: 13 },
  { id: "compact", name: "Compact", gap: 8, fs: 12 },
] as const;

export const textSizes = [
  { id: "default", name: "Default", zoom: 1 },
  { id: "large", name: "Larger", zoom: 1.1 },
  { id: "larger", name: "Largest", zoom: 1.2 },
] as const;

export const motions = [
  { id: "system", name: "Follow system" },
  { id: "reduce", name: "Reduce" },
] as const;

export interface Appearance {
  theme: ThemePick;
  /** Standard, or the set that stays apart with color blindness. */
  colors: ColorSetId;
  chrome: string;
  page: string;
  corners: (typeof cornerSets)[number]["id"];
  density: (typeof densities)[number]["id"];
  text: (typeof textSizes)[number]["id"];
  motion: (typeof motions)[number]["id"];
}

export const defaultAppearance: Appearance = {
  theme: "light", colors: "standard", chrome: "graphite", page: "cool", corners: "soft", density: "comfortable", text: "default", motion: "system",
};

const oneOf = <T extends string>(v: unknown, ids: readonly { id: T }[], fallback: T): T => (ids.some((x) => x.id === v) ? (v as T) : fallback);

/**
 * Reads a saved appearance, keeping what is valid and falling back to the default for the rest. A look saved when Rig
 * had palettes to pick from still names one (`palette`, `custom`); those are ignored and the rest applies.
 */
export function parseAppearance(raw: string | null | undefined): Appearance {
  let v: Partial<Record<keyof Appearance, unknown>> = {};
  try { const p: unknown = JSON.parse(raw ?? "{}"); if (p && typeof p === "object") v = p as typeof v; } catch { /* a damaged value means the default look */ }
  const d = defaultAppearance;
  return {
    theme: oneOf(v.theme, themes, d.theme),
    colors: oneOf(v.colors, colorSets, d.colors),
    chrome: oneOf(v.chrome, chromes, d.chrome),
    page: oneOf(v.page, pageTones, d.page),
    corners: oneOf(v.corners, cornerSets, d.corners),
    density: oneOf(v.density, densities, d.density),
    text: oneOf(v.text, textSizes, d.text),
    motion: oneOf(v.motion, motions, d.motion),
  };
}

/** True when nothing differs from how Rig ships. */
export const isDefaultAppearance = (a: Appearance) => (Object.keys(defaultAppearance) as (keyof Appearance)[]).every((k) => a[k] === defaultAppearance[k]);

export const chromeOf = (a: Appearance) => chromes.find((c) => c.id === a.chrome) ?? chromes[0];
export const pageOf = (a: Appearance) => pageTones.find((p) => p.id === a.page) ?? pageTones[0];
/** Light or dark as shown right now: the pick, or the system's when following it. */
export const themeOf = (a: Appearance): Theme => (a.theme === "system" ? (systemDark() ? "dark" : "light") : a.theme);

/** The hues as shown: the picked set's, for the theme. */
export function huesOf(a: Appearance, theme: Theme = themeOf(a)): HueSet {
  const set = colorSets.find((c) => c.id === a.colors) ?? colorSets[0];
  return set[theme];
}

/** The three status colors as shown, solid and text. */
export function statusOf(a: Appearance, theme: Theme = themeOf(a)) {
  const set = colorSets.find((c) => c.id === a.colors) ?? colorSets[0], h = set[theme];
  return { good: h[set.status.good], look: h[set.status.look], problem: h[set.status.problem] };
}

/**
 * Colors the 3D PC draws heat with: settled while cool, running evenly to the worth-a-look amber near the part's limit,
 * the same run as the Heat key's gradient. Red stays off the heat scale: it only means Rig found a problem.
 */
export function sceneColorsOf(a: Appearance) {
  const s = statusOf(a);
  return { heatCool: s.good.solid, heatWarm: mix(s.good.solid, s.look.solid, 0.5), heatHot: s.look.solid };
}

/** Every CSS custom property the appearance sets on the page. The rest of the dark theme is in styles/tokens.css. */
export function tokensOf(a: Appearance): Record<string, string> {
  const chrome = chromeOf(a), page = pageOf(a), d = page.dark;
  const grounds = themeOf(a) === "dark"
    ? { "--ground": d.ground, "--band": d.band, "--bg": d.bg, "--surface": d.surface, "--surface-2": d.bg }
    : { "--ground": page.ground, "--band": page.band, "--bg": page.bg, "--surface": page.surface, "--surface-2": page.bg };
  const corners = cornerSets.find((c) => c.id === a.corners) ?? cornerSets[0];
  const density = densities.find((d) => d.id === a.density) ?? densities[0];
  const hues = huesOf(a), s = statusOf(a), on = statusOf(a, "dark");
  return {
    ...Object.fromEntries(hueNames.flatMap((h) => [[`--h-${h}`, hues[h].solid], [`--h-${h}-text`, hues[h].text]])),
    "--good": s.good.solid, "--good-text": s.good.text,
    "--look": s.look.solid, "--look-text": s.look.text,
    "--red": s.problem.solid, "--red-text": s.problem.text,
    "--good-on-dark": on.good.solid, "--look-on-dark": on.look.solid,
    "--graphite": chrome.graphite, "--graphite-2": chrome.raised,
    ...grounds,
    "--r": `${corners.r}px`, "--r-sm": `${corners.sm}px`, "--r-btn": `${corners.btn}px`,
    "--gap": `${density.gap}px`, "--fs": `${density.fs}px`,
  };
}

/** The color behind everything, for the window's title bar and a phone's status bar. */
export const groundOf = (a: Appearance) => (themeOf(a) === "dark" ? pageOf(a).dark.ground : pageOf(a).ground);

/** Puts an appearance on the page and tells the canvases (3D PC, sign-in art) to repaint. */
export function applyAppearance(a: Appearance, root: HTMLElement = document.documentElement) {
  for (const [k, v] of Object.entries(tokensOf(a))) root.style.setProperty(k, v);
  root.dataset.theme = themeOf(a);
  if (a.motion === "reduce") root.dataset.motion = "reduce"; else delete root.dataset.motion;
  if (a.text === "default") delete root.dataset.text; else root.dataset.text = a.text;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", groundOf(a));
  window.dispatchEvent(new Event(APPEARANCE_EVENT));
}

export const APPEARANCE_EVENT = "rig:appearance";

let motionQuery: MediaQueryList | null | undefined;
/** True when motion should stay still: picked in Settings, or asked for by the system. */
export function reducedMotion() {
  if (document.documentElement.dataset.motion === "reduce") return true;
  if (motionQuery === undefined) motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
  return motionQuery?.matches ?? false;
}
