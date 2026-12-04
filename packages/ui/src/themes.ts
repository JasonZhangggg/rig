import type { SceneTheme } from "./scene";
import { chromeOf, mix, sceneColorsOf, themeOf, type Appearance } from "./appearance";

/** The 3D look: a light case drawn in ink on a see-through stage, lit in brass. UI colors live in styles/tokens.css. */
export const sceneTheme: SceneTheme = {
  bg: "#F3F3F2", floor: "#E6E6E4", caseColor: "#FAF9F7", trim: "#1B1B1F", glass: "#D9DCD2", glassOpacity: 0.16,
  board: "#1E1F1E", heatsink: "#4A4C4A", fins: "#C9CBC8", copper: "#C07A4A", fanFrame: "#2A2B2A", ram: "#2B2C2B",
  gpuShroud: "#2D2E2D", gpuBack: "#555755", gpuFanRing: "#5A5C5A", psu: "#262726", laptopShell: "#D9DAD7",
  chip: "#1B1C1B", battery: "#303130", ssd: "#26331A", keys: "#2B2D31", trackpad: "#C6C7C4",
  screenBg: "#0B0C0F", screenPanel: "#232C3D", screenLine: "#6A7793",
  heatCool: "#BFAA78", heatWarm: "#D9804F", heatHot: "#B8552A", highlight: "#E6D3A3", accent: "#E6D3A3",
  hemi: 0.75, key: 1.8, rim: 0.6, exposure: 1.0, transparent: true, shadow: 0.22, edge: "#8F8D88", edgeOpacity: 0.35,
  glow: 0.4, glowBlend: "normal", interior: 1.5, pedestal: "#FFFFFF", pedestalRim: 0.35,
};

/**
 * The same PC on the dark theme: a mid-grey case drawn in pale ink, so it reads as a solid object on the near-black
 * page instead of a black box or a lit white one. More rim light picks out its back edges.
 */
export const sceneThemeDark: SceneTheme = {
  ...sceneTheme,
  bg: "#151517", floor: "#1B1B1E", caseColor: "#5C5F66", trim: "#B9BCC3", glass: "#5A606A", glassOpacity: 0.14,
  fins: "#8A8D92", laptopShell: "#55585E", trackpad: "#46494F",
  hemi: 0.95, key: 1.9, rim: 1.1, rimColor: "#D8DAE0", exposure: 1.05, shadow: 0.5,
  glow: 0.35, glowBlend: "add", interior: 1.2, pedestal: "#202125", pedestalRim: 0.3,
};

/** The 3D look in the theme and colors picked in Settings, Appearance. On dark the ink is pale, not the dark chrome. */
export function sceneThemeFor(a: Appearance): SceneTheme {
  const c = sceneColorsOf(a);
  const dark = themeOf(a) === "dark";
  return {
    ...(dark ? sceneThemeDark : sceneTheme), trim: dark ? sceneThemeDark.trim : chromeOf(a).graphite,
    heatCool: c.heatCool, heatWarm: c.heatWarm, heatHot: c.heatHot, highlight: c.highlight,
    // Light strips and fan rings glow on a dark page, so there they take the color half sunk into the case.
    accent: dark ? mix(c.highlight, sceneThemeDark.caseColor, 0.6) : c.highlight,
  };
}

/** Colors a person can pick to mark their PC in the list of PCs. */
export const pcAccents = ["#EA5A72", "#E8692E", "#3C7BF0", "#2E9E6B", "#C2477A", "#8A63D2", "#C9A227", "#5B6573"];
