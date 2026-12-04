import type { SceneTheme } from "./scene";
import { pageOf, sceneColorsOf, themeOf, type Appearance } from "./appearance";

/**
 * The 3D look: a rendered PC. A pale case with dark parts inside it, shaded in ink and outlined, standing on a turntable
 * with a warm light inside the case. UI colors live in styles/tokens.css.
 */
export const sceneTheme: SceneTheme = {
  bg: "#FFFFFF", floor: "#EFEDE9", caseColor: "#FAF9F7", trim: "#1C1B19", glass: "#D9DCD2", glassOpacity: 0.16,
  board: "#1E1F1E", heatsink: "#4A4C4A", fins: "#C9CBC8", copper: "#C07A4A", fanFrame: "#2A2B2A", ram: "#2B2C2B",
  gpuShroud: "#2D2E2D", gpuBack: "#555755", gpuFanRing: "#5A5C5A", psu: "#262726", laptopShell: "#D9DAD7",
  chip: "#1B1C1B", battery: "#303130", ssd: "#26331A", keys: "#2B2D31", trackpad: "#C6C7C4",
  screenBg: "#0B0C0F", screenPanel: "#232C3D", screenLine: "#6A7793",
  heatCool: "#BFAA78", heatWarm: "#D9804F", heatHot: "#B8552A", highlight: "#E3C98A", accent: "#E3C98A",
  hemi: 0.75, key: 1.8, rim: 0.6, exposure: 1.0, transparent: true, shadow: 0.22, edge: "#8F8D88", edgeOpacity: 0.35,
  glow: 0.4, glowBlend: "normal", interior: 1.5, pedestal: "#FFFFFF", pedestalRim: 0.35,
};

/** The same PC at night: a graphite case on a dark turntable, its parts picked out by the warm light inside. */
export const sceneThemeDark: SceneTheme = {
  ...sceneTheme,
  bg: "#131211", floor: "#0C0B0A", caseColor: "#3A3835", trim: "#0C0B0A", glass: "#6A6964", glassOpacity: 0.12,
  board: "#151514", heatsink: "#5A5C5A", fins: "#8E908C", fanFrame: "#1E1F1E", ram: "#3A3B3A",
  gpuShroud: "#242524", gpuBack: "#4A4C4A", gpuFanRing: "#6A6C6A", psu: "#1C1D1C", laptopShell: "#3A3835",
  chip: "#2A2B2A", trackpad: "#4A4845",
  hemi: 0.9, key: 1.7, rim: 0.8, shadow: 0.3, edge: "#B8B5AE", edgeOpacity: 0.3,
  glow: 0.3, glowBlend: "normal", interior: 2.2, pedestal: "#1E1C1A", pedestalRim: 0.5,
};

/** The 3D look in the theme and colors picked in Settings, Appearance. Heat follows the status colors. */
export function sceneThemeFor(a: Appearance): SceneTheme {
  const c = sceneColorsOf(a);
  const dark = themeOf(a) === "dark";
  const page = dark ? pageOf(a).dark.surface : pageOf(a).surface;
  const base = dark ? sceneThemeDark : sceneTheme;
  // The light inside the case and the turntable's rim stay brass, whatever the status colors are.
  return { ...base, bg: page, heatCool: c.heatCool, heatWarm: c.heatWarm, heatHot: c.heatHot };
}

/** Colors a person can pick to mark their PC in the list of PCs. */
export const pcAccents = ["#EA5A72", "#E8692E", "#3C7BF0", "#2E9E6B", "#C2477A", "#8A63D2", "#C9A227", "#5B6573"];
