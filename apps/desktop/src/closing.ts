// Closing Rig's window quits Rig, and a recording someone started runs inside Rig, so it pauses. The screens ask first
// (packages/ui/src/components/CloseGuard.tsx); this is the window's side of that.

import { getCurrentWindow } from "@tauri-apps/api/window";
import type { AppHost } from "@rig/ui";

export function closeGuard(): NonNullable<AppHost["closing"]> {
  const win = getCurrentWindow();
  let ask: (() => boolean) | null = null;
  let leaving = false;
  // Tauri closes the window itself once this returns without preventDefault.
  void win.onCloseRequested((e) => { if (!leaving && ask?.()) e.preventDefault(); });
  return {
    onRequest(fn) {
      ask = fn;
      return () => { if (ask === fn) ask = null; };
    },
    async close() {
      leaving = true;
      await win.destroy();
    },
  };
}
