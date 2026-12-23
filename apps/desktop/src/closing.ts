// What closing Rig's window does. Where the person chose Keep watching, it hides behind an icon by the clock and Rig
// goes on (src-tauri/src/keep_watch.rs). Otherwise it quits Rig, and a recording the app keeps pauses. The screens ask
// first (packages/ui/src/components/CloseGuard.tsx); this is the window's side of that.

import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { AppHost, CloseWhy, KeepChoice } from "@rig/ui";
import type { LocalClient } from "@rig/core";
import { tauriAutostart, tauriStore } from "./tauri";
import { pauseUpdateChecks } from "./update";
import { log } from "./log";

/** The store's key, read by keep_watch.rs too when Windows starts Rig. */
const CHOICE = "closing";
/** How often the icon's hover line is checked against the readings. Hidden, the page's timers run about this often anyway. */
const CHECK_MS = 60_000;

/** `hidden` is told each time the window went behind the icon, which Windows doesn't always say. */
export function closeGuard(client: Pick<LocalClient, "canWatch" | "reading" | "pauseReadings">, hidden: () => void): NonNullable<AppHost["closing"]> {
  const win = getCurrentWindow();
  let ask: ((why: CloseWhy) => boolean) | null = null;
  let leaving = false;
  // Undefined until the store has answered: closing before that is a plain close, since nobody could be asked yet.
  let choice: KeepChoice | undefined;
  const fans = new Set<() => void>();
  const put = (c: KeepChoice) => { choice = c; fans.forEach((f) => f()); };
  void tauriStore.get<unknown>(CHOICE).catch(() => null).then((v) => { if (choice === undefined) put(v === "watch" || v === "quit" ? v : null); });

  const leave = async () => { leaving = true; await win.destroy(); };
  const tuck = async () => {
    try {
      await invoke<void>("watch_tuck");
      hidden();
    } catch (e) {
      // No icon, no way back to a hidden window: it closes, as it did before.
      log("error", `watch: the icon by the clock couldn't go up, so Rig closed: ${String(e)}`);
      await leave();
    }
  };
  const quit = async () => { if (!ask?.("quit")) await leave(); };

  void win.onCloseRequested((e) => {
    // Tauri closes the window itself once this returns without preventDefault.
    if (leaving) return;
    // Rig that couldn't start, or has no admin rights, isn't watching anything: closing it and opening it again is how both are put right.
    if (choice === "watch" && client.canWatch) { e.preventDefault(); if (!ask?.("hide")) void tuck(); return; }
    if (ask?.("close")) e.preventDefault();
  });
  void listen<boolean>("keep-watch-paused", ({ payload }) => { client.pauseReadings(payload); pauseUpdateChecks(payload); });
  void listen("keep-watch-quit", () => void quit());
  setInterval(() => void invoke<void>("watch_reading", { ok: client.reading }).catch(() => {}), CHECK_MS);

  return {
    onRequest(fn) {
      ask = fn;
      return () => { if (ask === fn) ask = null; };
    },
    close: leave,
    keep: {
      get: () => choice ?? null,
      able: () => choice !== undefined && client.canWatch,
      subscribe(fn) { fans.add(fn); return () => { fans.delete(fn); }; },
      async set(c) {
        const before = choice ?? null;
        put(c);
        try { await tauriStore.set(CHOICE, c); } catch (e) { put(before); throw e; }
        // A start with Windows turned on before this had no way to say so, so its entry is written again.
        if (c === "watch" && (await tauriAutostart.get().catch(() => false))) await tauriAutostart.set(true).catch(() => {});
      },
      tuck,
      hold: (on) => void invoke<void>("watch_hold", { on }).catch(() => {}),
      show: () => void invoke<void>("watch_show").catch(() => {}),
      quit,
    },
  };
}
