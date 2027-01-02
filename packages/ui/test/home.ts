// A Home someone has added a widget to, for tests of widgets a new Home doesn't start with.
import { defaultDashboard, serialize, syncLayouts, update, type Kind } from "../src/pages/overview/layout";

/** Saves a new Home with these widgets added, as Add widget would, for the demo account. */
export function homeWith(...kinds: Kind[]) {
  const d = defaultDashboard();
  const widgets = kinds.reduce((ws, k) => update(ws, k, { hidden: false }), d.widgets);
  localStorage.setItem("rig.dashboard.v1:demo", serialize(syncLayouts({ ...d, widgets })));
}

/** The same with these taken off it, as Hide would. */
export function homeWithout(...kinds: Kind[]) {
  const d = defaultDashboard();
  const widgets = kinds.reduce((ws, k) => update(ws, k, { hidden: true }), d.widgets);
  localStorage.setItem("rig.dashboard.v1:demo", serialize(syncLayouts({ ...d, widgets })));
}
