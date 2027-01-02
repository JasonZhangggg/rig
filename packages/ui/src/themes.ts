import type { SceneTheme } from "./scene";
import type { TableTones } from "./table3d";
import { defaultAppearance, pageOf, sceneColorsOf, themeOf, type Appearance } from "./appearance";

/**
 * The 3D look: a rendered PC. A pale case with dark parts inside it, in metal, plastic and glass that catch the light
 * like the real parts, standing on a flat tabletop with a soft shadow under it: no turntable, no glow, no outlines. UI colors live in styles/tokens.css.
 */
export const sceneTheme: SceneTheme = {
  bg: "#FFFFFF", floor: "#EFEFF1", caseColor: "#FAFAFA", trim: "#1D1D1F", glass: "#D8DADF", glassOpacity: 0.04,
  board: "#1E1F1E", heatsink: "#4A4C4A", fins: "#C9CBC8", copper: "#C07A4A", fanFrame: "#2B2C2E", ram: "#2B2C2B",
  gpuShroud: "#2D2E2D", gpuBack: "#555755", gpuFanRing: "#5A5C5A", psu: "#262726", laptopShell: "#C6C8CA",
  chip: "#1B1C1B", battery: "#303130", ssd: "#26331A", keys: "#2B2D31", trackpad: "#C6C7C4",
  screenBg: "#0B0C0F", screenPanel: "#232C3D", screenLine: "#6A7793",
  ...sceneColorsOf(defaultAppearance), highlight: "#8FBCFF", accent: "#D1D1D6",
  hemi: 0.16, key: 3.0, rim: 0.7, fill: 0.22, edgeLight: 0, blackLevel: 0.013, darkCaseBlack: 0.012, exposure: 1.1, transparent: true, shadow: 0.58, edge: "#8E8E93", edgeOpacity: 0.35,
  glow: 0, glowBlend: "normal", interior: 1.5, darkCaseFill: 1.5, finish: "real", inkLight: { hemi: 0.75, key: 1.8, rim: 0.6 },
  pageLight: { hemi: 0.72, key: 2.2, fill: 0.55, exposure: 1.0 },
  inside: { sky: { top: 0.55, side: 0.36, floor: 0.22, key: { dir: [-0.62, 0.72, 0.31], cos: 0.88, glow: 15 } }, strip: 70, gain: 0.62 }, finishing: { shade: 1.1, bloom: 0, toe: 0.3 }, gleam: 0.055, fall: 0.06, faces: [0.95, 0.76, 0.86, 1.6], lines: [0.4, 0.35, 0.5, 0.5],
  lamps: { color: "#a9c6ff", glow: 1.9, blades: 0.22 },
};

/** The same PC at night: the same white case in a dark room, lit by its own lights. */
export const sceneThemeDark: SceneTheme = {
  ...sceneTheme,
  bg: "#1C1C1E", floor: "#0A0A0A", caseColor: "#ECEDEF", trim: "#0A0A0A", glass: "#6C6C70", glassOpacity: 0.1,
  board: "#151514", heatsink: "#5A5C5A", fins: "#8E908C", fanFrame: "#1E1F20", ram: "#3A3B3A",
  gpuShroud: "#242524", gpuBack: "#4A4C4A", gpuFanRing: "#6A6C6A", psu: "#1C1D1C", laptopShell: "#3A3A3C",
  chip: "#2A2B2A", trackpad: "#48484A",
  // The room is dark: an edge light draws the case's outline, and most of the light is the PC's own, from inside.
  hemi: 0.05, key: 0.3, rim: 3, fill: 0.05, edgeLight: 0, blackLevel: 0.014, darkCaseBlack: undefined, exposure: 1, shadow: 0.85, edge: "#6A6A6E", edgeOpacity: 0.3,
  glow: 0, glowBlend: "normal", interior: 2.2, darkCaseFill: 1.4, inkLight: { hemi: 1.05, key: 1.7, rim: 0.8 }, pageLight: undefined,
  inside: { sky: { top: 0.05, side: 0.03, floor: 0.02, key: { dir: [-0.8, 0.5, 0.33], cos: 0.8, glow: 0.5 } }, strip: 84, tint: "#f3f6ff", gain: 1.1 }, finishing: { shade: 0.9, bloom: 0.32, toe: 0.1 }, gleam: 0.04, pool: 0.5, fall: 0.36, outside: "#e2e7f1", faces: [1.9, 1.35, 0.9, 1.5], lines: [1, 0, 0.4, 0.55],
  lamps: { color: "#cfddff", glow: 2.4, blades: 0.9 },
};

/** The 3D look in the theme and colors picked in Settings, Appearance. Heat follows the status colors. */
export function sceneThemeFor(a: Appearance): SceneTheme {
  const c = sceneColorsOf(a);
  const dark = themeOf(a) === "dark";
  const page = dark ? pageOf(a).dark.surface : pageOf(a).surface;
  const base = dark ? sceneThemeDark : sceneTheme;
  return { ...base, bg: page, heatCool: c.heatCool, heatWarm: c.heatWarm, heatHot: c.heatHot, table: tableOf(a) };
}

/** The tabletop every 3D view stands on: the page's card tone for its top, a step darker for its front edge. */
export function tableOf(a: Appearance): TableTones {
  const p = pageOf(a);
  // On a white page the card tone would vanish, so the top steps down to the page's quiet fill.
  return themeOf(a) === "dark" ? { top: p.dark.surface, edge: p.dark.band } : { top: p.surface === p.ground ? p.bg : p.surface, edge: p.band };
}

/** Colors a person can pick to mark their PC in the list of PCs. */
export const pcAccents = ["#EA5A72", "#E8692E", "#3C7BF0", "#2E9E6B", "#C2477A", "#8A63D2", "#C9A227", "#5B6573"];
