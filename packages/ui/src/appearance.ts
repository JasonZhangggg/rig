// How Rig looks on this device: light or dark, the data colors, the chrome around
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

function toHsl(hex: string): RGB {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function fromHsl([h, s, l]: RGB) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return rgbToHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}

/** Moves a color's lightness, keeping its hue, until `ok` holds. Gives the last try when nothing passes. */
export function shiftUntil(hex: string, dir: "darker" | "lighter", ok: (c: string) => boolean) {
  if (ok(hex)) return hex;
  const [h, s, l] = toHsl(hex);
  let out = hex;
  for (let k = 1; k <= 100; k++) {
    const nl = dir === "darker" ? l * (1 - k / 100) : l + (1 - l) * (k / 100);
    out = fromHsl([h, s, nl]);
    if (ok(out)) return out;
  }
  return out;
}

const passes = (c: string, on: string[], min: number) => on.every((b) => contrast(c, b) >= min);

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

// ----- What can be picked -----

export interface DataColors {
  /** Settled, running well. */
  good: string;
  /** Needs a look. */
  look: string;
  /** What's normal, like a typical reading. */
  expected: string;
}

export interface Derived {
  goodMark: string; goodText: string; goodBg: string; goodOnDark: string;
  lookText: string; lookBg: string; lookOnDark: string;
}

/** Colors the 3D PC draws with. */
export interface SceneColors { heatCool: string; heatWarm: string; heatHot: string; highlight: string }

export interface PalettePreset {
  id: string;
  name: string;
  blurb: string;
  colors: DataColors;
  /** The same three on the dark theme, where a brighter shade reads better. Without it, dark uses `colors`. */
  dark?: DataColors;
  scene?: SceneColors;
}

/**
 * The status colors someone can pick. Rig is jade for settled and terracotta for needs a look, on warm grey. Clear keeps
 * the two apart with blue and orange, and Quiet is grey with amber only. A palette saved under a name that's gone (Brass, Sage,
 * Cobalt, Coral, Lilac, Butter) reads as Rig.
 */
export const palettes: PalettePreset[] = [
  {
    id: "rig", name: "Rig", blurb: "Jade is settled, terracotta needs a look.",
    colors: { good: "#3D9970", look: "#DB7A45", expected: "#9A958C" },
    dark: { good: "#45B08A", look: "#F08A52", expected: "#9A958C" },
  },
  {
    id: "clear", name: "Clear", blurb: "Blue and orange that stay apart with color blindness.",
    colors: { good: "#2F7FE6", look: "#DD7A2E", expected: "#8A8F98" },
    dark: { good: "#56B4E9", look: "#E69F00", expected: "#8A8F98" },
  },
  {
    id: "quiet", name: "Quiet", blurb: "Greys, with amber only where something needs a look.",
    colors: { good: "#8A8F98", look: "#DFA000", expected: "#B4B7BD" },
    dark: { good: "#A9ADB6", look: "#F0BF00", expected: "#6F737B" },
  },
];

export const defaultPalette = palettes[0];

export interface Chrome { id: string; name: string; graphite: string; raised: string }
export const chromes: Chrome[] = [
  { id: "graphite", name: "Graphite", graphite: "#1C1B19", raised: "#292724" },
  { id: "walnut", name: "Walnut", graphite: "#2A211C", raised: "#382C26" },
  { id: "ink", name: "Ink", graphite: "#172031", raised: "#212B3E" },
  { id: "forest", name: "Forest", graphite: "#16251F", raised: "#20312A" },
  { id: "plum", name: "Plum", graphite: "#261B29", raised: "#332536" },
];

/** A page tone on the dark theme: the window, a step up from it, the quiet fill inside a page, and the page itself. */
export interface DarkTone { ground: string; band: string; bg: string; surface: string }
/**
 * The window's ground (the sidebar sits on it), a step down from it, the quiet fill inside a page and the page itself,
 * which is a touch off white. On dark, each tone has its own near-black set. All are close to neutral grey.
 */
export interface PageTone { id: string; name: string; ground: string; band: string; bg: string; surface: string; dark: DarkTone }
export const pageTones: PageTone[] = [
  { id: "cool", name: "Neutral", ground: "#F4F3F0", band: "#E9E7E2", bg: "#F6F5F2", surface: "#FFFFFF", dark: { ground: "#0D0C0B", band: "#272523", bg: "#1C1A18", surface: "#151413" } },
  { id: "warm", name: "Warm", ground: "#F1EEE8", band: "#E6E2DA", bg: "#F6F3EE", surface: "#FDFBF8", dark: { ground: "#0E0C0A", band: "#2A2622", bg: "#1E1B17", surface: "#171411" } },
  { id: "mist", name: "Mist", ground: "#EEF0F3", band: "#E3E6EA", bg: "#F3F4F7", surface: "#FBFCFD", dark: { ground: "#08090B", band: "#202328", bg: "#16181C", surface: "#0F1012" } },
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
  { id: "soft", name: "Soft", r: 10, sm: 6 },
  { id: "rounded", name: "Rounded", r: 16, sm: 9 },
  { id: "square", name: "Square", r: 4, sm: 3 },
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
  /** A preset's id, or "custom". */
  palette: string;
  custom: DataColors;
  chrome: string;
  page: string;
  corners: (typeof cornerSets)[number]["id"];
  density: (typeof densities)[number]["id"];
  text: (typeof textSizes)[number]["id"];
  motion: (typeof motions)[number]["id"];
}

export const defaultAppearance: Appearance = {
  theme: "light", palette: "rig", custom: { ...defaultPalette.colors }, chrome: "graphite", page: "cool", corners: "soft", density: "comfortable", text: "default", motion: "system",
};

const oneOf = <T extends string>(v: unknown, ids: readonly { id: T }[], fallback: T): T => (ids.some((x) => x.id === v) ? (v as T) : fallback);

/** Reads a saved appearance, keeping what is valid and falling back to the default for the rest. */
export function parseAppearance(raw: string | null | undefined): Appearance {
  let v: Partial<Record<keyof Appearance, unknown>> = {};
  try { const p: unknown = JSON.parse(raw ?? "{}"); if (p && typeof p === "object") v = p as typeof v; } catch { /* a damaged value means the default look */ }
  const d = defaultAppearance;
  const c = (v.custom && typeof v.custom === "object" ? v.custom : {}) as Partial<DataColors>;
  return {
    theme: oneOf(v.theme, themes, d.theme),
    palette: v.palette === "custom" ? "custom" : oneOf(v.palette, palettes, d.palette),
    custom: { good: isHex(c.good) ? c.good : d.custom.good, look: isHex(c.look) ? c.look : d.custom.look, expected: isHex(c.expected) ? c.expected : d.custom.expected },
    chrome: oneOf(v.chrome, chromes, d.chrome),
    page: oneOf(v.page, pageTones, d.page),
    corners: oneOf(v.corners, cornerSets, d.corners),
    density: oneOf(v.density, densities, d.density),
    text: oneOf(v.text, textSizes, d.text),
    motion: oneOf(v.motion, motions, d.motion),
  };
}

/** True when nothing differs from how Rig ships, custom colors included. */
export const isDefaultAppearance = (a: Appearance) => (Object.keys(defaultAppearance) as (keyof Appearance)[]).every((k) =>
  // Custom colors only count while they show: a saved set from a palette that is gone is not a change.
  k === "custom" ? a.palette !== "custom" || (["good", "look", "expected"] as const).every((r) => a.custom[r] === defaultAppearance.custom[r]) : a[k] === defaultAppearance[k]);

export const chromeOf = (a: Appearance) => chromes.find((c) => c.id === a.chrome) ?? chromes[0];
export const pageOf = (a: Appearance) => pageTones.find((p) => p.id === a.page) ?? pageTones[0];
export const presetOf = (a: Appearance) => (a.palette === "custom" ? null : palettes.find((p) => p.id === a.palette) ?? defaultPalette);
/** The three status colors as shown: a preset's own for the theme, or the custom ones. */
export const colorsOf = (a: Appearance, theme: Theme = themeOf(a)): DataColors => { const p = presetOf(a); return p ? (theme === "dark" && p.dark) || p.colors : a.custom; };
/** Light or dark as shown right now: the pick, or the system's when following it. */
export const themeOf = (a: Appearance): Theme => (a.theme === "system" ? (systemDark() ? "dark" : "light") : a.theme);

/** The grounds text sits on. Light: cards, the page and its bands. Dark: the page, its fills and the window. */
const groundsOf = (page: PageTone, theme: Theme) =>
  (theme === "dark" ? [page.dark.surface, page.dark.bg, page.dark.band, page.dark.ground] : [page.surface, page.bg, page.band, page.ground]);
/** Where a chart mark sits: the page and its quiet fill. */
const markGrounds = (page: PageTone, theme: Theme) => (theme === "dark" ? [page.dark.surface, page.dark.bg] : [page.surface, page.bg]);

/** A pale wash of a color for chips and highlighted rows. */
const tint = (c: string) => { for (let k = 55; k < 100; k++) { const t = mix(c, "#FFFFFF", k / 100); if (luminance(t) >= 0.82) return t; } return mix(c, "#FFFFFF", 0.95); };
/** The same wash on a dark page: the color sunk most of the way into it. */
const shade = (c: string, page: PageTone) => mix(c, page.dark.surface, 0.84);

/**
 * Works out text, mark, wash and on-graphite shades for a set of data colors, so text keeps AA contrast on the theme's
 * grounds and on the chrome. On light, text darkens until it reads; on dark, it lightens.
 */
export function derive(colors: DataColors, chrome: Chrome = chromes[0], page: PageTone = pageTones[0], theme: Theme = "light"): Derived {
  const grounds = groundsOf(page, theme), dark = [chrome.graphite, chrome.raised];
  const way = theme === "dark" ? "lighter" : "darker";
  const wash = (c: string) => (theme === "dark" ? shade(c, page) : tint(c));
  const goodBg = wash(colors.good), lookBg = wash(colors.look);
  return {
    goodBg, lookBg,
    goodMark: shiftUntil(colors.good, way, (c) => passes(c, markGrounds(page, theme), 3)),
    goodText: shiftUntil(colors.good, way, (c) => passes(c, [...grounds, goodBg], 4.6)),
    lookText: shiftUntil(colors.look, way, (c) => passes(c, [...grounds, lookBg], 4.6)),
    goodOnDark: shiftUntil(colors.good, "lighter", (c) => passes(c, dark, 4.6)),
    lookOnDark: shiftUntil(colors.look, "lighter", (c) => passes(c, dark, 4.6)),
  };
}

/** Whether derived shades keep AA text contrast on the theme's grounds and on the chrome, and marks show on the page. */
export function meetsContrast(d: Derived, chrome: Chrome = chromes[0], page: PageTone = pageTones[0], theme: Theme = "light") {
  const grounds = groundsOf(page, theme), dark = [chrome.graphite, chrome.raised];
  return passes(d.goodText, [...grounds, d.goodBg], 4.5) && passes(d.lookText, [...grounds, d.lookBg], 4.5)
    && passes(d.goodOnDark, dark, 4.5) && passes(d.lookOnDark, dark, 4.5) && passes(d.goodMark, markGrounds(page, theme).slice(0, 1), 3);
}

/** The status colors with their derived shades, as the current appearance has them. */
export function paletteOf(a: Appearance) {
  const theme = themeOf(a), colors = colorsOf(a, theme);
  return { colors, ...derive(colors, chromeOf(a), pageOf(a), theme) };
}

export function sceneColorsOf(a: Appearance): SceneColors {
  const preset = presetOf(a);
  if (preset?.scene) return preset.scene;
  const p = paletteOf(a);
  // Heat runs from grey through the "needs a look" color to red, so a cool part stays quiet and only a hot one takes color.
  return { heatCool: p.colors.expected, heatWarm: p.colors.look, heatHot: "#D5484A", highlight: p.colors.look };
}

/** Every CSS custom property the appearance sets on the page. The rest of the dark theme is in styles/tokens.css. */
export function tokensOf(a: Appearance): Record<string, string> {
  const p = paletteOf(a), chrome = chromeOf(a), page = pageOf(a), d = page.dark;
  const grounds = themeOf(a) === "dark"
    ? { "--ground": d.ground, "--band": d.band, "--bg": d.bg, "--surface": d.surface, "--surface-2": d.bg }
    : { "--ground": page.ground, "--band": page.band, "--bg": page.bg, "--surface": page.surface, "--surface-2": page.bg };
  const corners = cornerSets.find((c) => c.id === a.corners) ?? cornerSets[0];
  const density = densities.find((d) => d.id === a.density) ?? densities[0];
  return {
    "--good": p.colors.good, "--good-mark": p.goodMark, "--good-text": p.goodText, "--good-bg": p.goodBg, "--good-on-dark": p.goodOnDark,
    "--look": p.colors.look, "--look-text": p.lookText, "--look-bg": p.lookBg, "--look-on-dark": p.lookOnDark,
    "--expected": p.colors.expected,
    "--graphite": chrome.graphite, "--graphite-2": chrome.raised,
    ...grounds,
    "--r": `${corners.r}px`, "--r-sm": `${corners.sm}px`,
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

/** Labels on a fill: dark ink on Settled, graphite on Needs a look. */
export const FILL_INK = "#111111";
export const fillProblems = (colors: DataColors, chrome: Chrome = chromes[0]) => ({
  goodTooDark: contrast(FILL_INK, colors.good) < 4.5,
  lookTooDark: contrast(chrome.graphite, colors.look) < 4.5,
  tooAlike: leastDifference(colors.good, colors.look) < DISTINCT,
});
export const lightenForInk = (c: string, ink: string) => shiftUntil(c, "lighter", (x) => contrast(ink, x) >= 4.6);
