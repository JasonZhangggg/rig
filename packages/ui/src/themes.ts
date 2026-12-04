import type { SceneTheme } from "./scene";
import { mix, pageOf, sceneColorsOf, themeOf, type Appearance } from "./appearance";

/**
 * The 3D look: a line drawing on the page's own ground. The case and its parts are near the page's color and drawn in
 * ink, with no glow, no turntable and only a faint shadow to stand on. Color comes in with heat, and nowhere else.
 * UI colors live in styles/tokens.css.
 */
export const sceneTheme: SceneTheme = {
  bg: "#FCFCFD", floor: "#FCFCFD", caseColor: "#FCFCFD", trim: "#2A2C31", glass: "#DADCE0", glassOpacity: 0.1,
  board: "#DCDDE1", heatsink: "#CFD1D6", fins: "#ECEDEF", copper: "#C9CBD0", fanFrame: "#D6D8DC", ram: "#D0D2D7",
  gpuShroud: "#C9CBD0", gpuBack: "#DEDFE3", gpuFanRing: "#B9BCC2", psu: "#D3D5D9", laptopShell: "#F0F0F2",
  chip: "#BFC2C8", battery: "#D3D5D9", ssd: "#CFD1D6", keys: "#D0D2D7", trackpad: "#E4E5E8",
  screenBg: "#E9EAEC", screenPanel: "#D3D5D9", screenLine: "#9A9DA5",
  heatCool: "#8A8F98", heatWarm: "#DFA000", heatHot: "#E5484D", highlight: "#DFA000", accent: "#B9BCC2",
  hemi: 1.15, key: 1.1, rim: 0.3, exposure: 1.0, transparent: true, shadow: 0.06, edge: "#2A2C31", edgeOpacity: 0.5,
  glow: 0, glowBlend: "normal", interior: 0, shade: [236, 247],
};

/** The same drawing on the dark theme: the case sunk into the near-black page, its lines in pale grey. */
export const sceneThemeDark: SceneTheme = {
  ...sceneTheme,
  bg: "#101011", floor: "#101011", caseColor: "#141516", trim: "#A9ADB6", glass: "#3A3D42", glassOpacity: 0.1,
  board: "#232427", heatsink: "#2C2E32", fins: "#1C1D20", copper: "#34363B", fanFrame: "#26282B", ram: "#2E3034",
  gpuShroud: "#303236", gpuBack: "#222326", gpuFanRing: "#4A4D53", psu: "#27292C", laptopShell: "#1A1B1D",
  chip: "#3A3D42", battery: "#27292C", ssd: "#2C2E32", keys: "#2E3034", trackpad: "#1F2023",
  screenBg: "#17181A", screenPanel: "#27292C", screenLine: "#62666D",
  heatWarm: "#F0BF00", heatHot: "#EB5757", highlight: "#F0BF00", accent: "#4A4D53",
  hemi: 1.2, key: 1.0, rim: 0.3, exposure: 1.0, shadow: 0, edge: "#A9ADB6", edgeOpacity: 0.5, shade: [205, 232],
};

/** The 3D look in the theme and colors picked in Settings, Appearance. The ink follows the theme, and heat the status colors. */
export function sceneThemeFor(a: Appearance): SceneTheme {
  const c = sceneColorsOf(a);
  const dark = themeOf(a) === "dark";
  const page = dark ? pageOf(a).dark.surface : pageOf(a).surface;
  const base = dark ? sceneThemeDark : sceneTheme;
  // The case is the page's own color, so the drawing sits on the page instead of in a box of its own.
  return { ...base, bg: page, floor: page, caseColor: dark ? mix(page, "#FFFFFF", 0.07) : page, heatCool: c.heatCool, heatWarm: c.heatWarm, heatHot: c.heatHot, highlight: c.highlight };
}

/** Colors a person can pick to mark their PC in the list of PCs. */
export const pcAccents = ["#EA5A72", "#E8692E", "#3C7BF0", "#2E9E6B", "#C2477A", "#8A63D2", "#C9A227", "#5B6573"];
