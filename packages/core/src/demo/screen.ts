// The demo's pretend windows for computer use: Settings, with Night light on its Display page. Nothing on the PC moves.
import type { ActResult, ScreenAction, ScreenHelper, ScreenTree, ScreenWindow } from "../computer";
import type { ActingApp, Classified } from "../permissions";
import { refusedClassified, refusedResult } from "../screenReplies";

export const DEMO_SETTINGS_WINDOW = "1001";
export const DEMO_NIGHT_LIGHT = "night";

const SETTINGS: ActingApp = { image: "c:\\windows\\immersivecontrolpanel\\systemsettings.exe", signer: "Microsoft Windows", listed: true, trusted: true };
const WINDOWS: ScreenWindow[] = [{ window: DEMO_SETTINGS_WINDOW, title: "Settings", image: SETTINGS.image, signer: SETTINGS.signer, known: "Settings" }];

// A 1x1 grey picture: the demo only ever shows Rig's own words for a step, never a real window.
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

export class DemoScreen implements ScreenHelper {
  private on = false;
  private n = 0;

  async windows() { return WINDOWS; }
  async open(app: string) { return WINDOWS.find((w) => w.known === app) ?? refusedResult("Rig doesn't know how to open that app."); }
  async shot(window: string) { return { window, png: PIXEL, width: 1, height: 1, scale: 1, clean: false }; }

  async tree(window: string): Promise<ScreenTree> {
    return {
      window, treeId: "demo-tree", expiresAt: new Date(Date.now() + 60_000).toISOString(), more: 0,
      root: { id: "1", kind: "window", name: "Settings", enabled: true, verbs: [], children: [
        { id: "2", kind: "list item", name: "Display", enabled: true, selected: true, verbs: ["select"] },
        { id: DEMO_NIGHT_LIGHT, kind: "switch", name: "Night light", enabled: true, state: this.on ? "on" : "off", verbs: ["toggle"] },
      ] },
    };
  }

  async classify(_window: string, action: ScreenAction): Promise<Classified> {
    if (action.via !== "element" || action.node !== DEMO_NIGHT_LIGHT || action.verb !== "toggle") return refusedClassified("The demo only switches Night light.", action);
    return {
      nonce: `demo${++this.n}`, expiresAt: new Date(Date.now() + 60_000).toISOString(), app: SETTINGS,
      target: { type: "Button", kind: "switch", name: "Night light", automationId: "NightLightToggle", password: false, inDocument: false, resolved: true, state: this.on ? "on" : "off" },
      via: "element", class: "set", clean: true, asks: [],
    };
  }

  async act(): Promise<ActResult> {
    this.on = !this.on;
    return { done: true, words: "Done.", front: "same" };
  }
}
