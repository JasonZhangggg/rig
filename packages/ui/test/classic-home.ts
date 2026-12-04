// The Home with nine tiles that Rig shipped before a new Home became five: the 3D PC, its parts, Health, Things to look
// at, the week's three charts, Storage and Ask Rig. People who had Home before still have it, and the tests of the grid,
// the charts and Ask Rig start from it.
import { KIND_ORDER, LAYOUT_VERSION, defaultWidget, packOrder, serialize, type Dashboard } from "../src/pages/overview/layout";

export function classicDashboard(): Dashboard {
  const widgets = KIND_ORDER.map(defaultWidget);
  return { v: LAYOUT_VERSION, widgets, layouts: { lg: packOrder(widgets.filter((w) => !w.hidden).map((w) => ({ i: w.id })), 12) }, spacing: "normal" };
}

/** Saves the nine tile Home as this PC's, as it would be for someone who had Rig before. */
export const seedClassicHome = (key = "rig.dashboard.v1:demo") => localStorage.setItem(key, serialize(classicDashboard()));
