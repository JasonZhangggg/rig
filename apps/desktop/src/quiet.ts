// While Rig's window can't be seen (minimised, or hidden behind its icon by the clock), the app reads the PC less often and stops
// redrawing its screens; alerts still reach the notifications. Showing the window again catches up at once.

import { getCurrentWindow } from "@tauri-apps/api/window";
import type { LocalClient } from "@rig/core";

/** Returns a way to look again now, for a change Windows doesn't tell of. */
export function quietWhenHidden(client: LocalClient): () => void {
  const win = getCurrentWindow();
  let asked = 0;
  const check = async () => {
    const n = ++asked;
    const [minimised, visible] = await Promise.all([win.isMinimized().catch(() => false), win.isVisible().catch(() => true)]);
    // A newer check started while this one waited: it has the latest answer.
    if (n === asked) client.setQuiet(document.hidden || minimised || !visible);
  };
  document.addEventListener("visibilitychange", () => void check());
  // Windows reports minimising and restoring as a resize.
  void win.onResized(() => void check());
  void win.onFocusChanged(({ payload: focused }) => {
    void check();
    // Something may have changed outside Rig: a driver installed, a drive unplugged, files deleted.
    if (focused) void client.cameToFront();
  });
  void check();
  return () => void check();
}
