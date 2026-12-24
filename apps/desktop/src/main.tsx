import { createRoot } from "react-dom/client";
import { openUrl } from "@tauri-apps/plugin-opener";
import { createRigAi } from "@rig/ai";
import { CloudClient, LocalClient, MemoryStore, type AiData, type HelperLink } from "@rig/core";
import { SimulatedLink, createDemoAi, fixtures } from "@rig/core/demo";
import { applyStoredAppearance, RigApp, Splash } from "@rig/ui";
import { invoke } from "@tauri-apps/api/core";
import { approveStep, inTauri, openDownload, openLogs, tauriAi, tauriAutostart, tauriLink, tauriMakerSite, tauriRecorder, tauriStopKey, tauriStore, tauriToken } from "./tauri";
import { notifyAlerts, notifyRecording, notifyWatch, tell } from "./notify";
import { quietWhenHidden } from "./quiet";
import { tauriUpdates, watchForUpdates } from "./update";
import { log, logUncaught } from "./log";
import { installContextMenu } from "./contextmenu";
import { closeGuard } from "./closing";
import { helperDetail } from "./helperDetail";

// The Rig server. An installer build fails without VITE_RIG_API (see vite.config.ts); an empty one counts as missing.
const api = (import.meta.env.VITE_RIG_API as string | undefined) || "http://localhost:8787/api";

async function pickLink(): Promise<HelperLink> {
  if (!inTauri) return new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts);
  const t = performance.now();
  try {
    const hello = await tauriLink.hello();
    log("info", `helper: hello in ${Math.round(performance.now() - t)} ms, version ${hello.version}, admin ${hello.elevated ? "yes" : "no"}`);
    return tauriLink;
  } catch (e) {
    log("error", `helper: hello failed after ${Math.round(performance.now() - t)} ms: ${String(e)}`);
    // Only Windows has the helper. On a Mac or Linux dev machine, use a pretend PC.
    if (String(e).includes("unsupported")) return new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts);
    throw e;
  }
}

if (inTauri) { logUncaught(); watchForUpdates(); installContextMenu(); }
// Light or dark before the first frame, so the starting splash is already in the picked theme.
applyStoredAppearance();

/** Windows can start Rig behind its icon by the clock. When that start fails or has no admin rights, its window shows, since heat isn't being watched. */
const showWindow = () => { if (inTauri) void invoke<void>("watch_show").catch(() => {}); };

const root = createRoot(document.getElementById("root")!);

function start() {
  // The helper starts behind the Windows admin prompt, so the window says what's coming instead of staying blank.
  root.render(<Splash text="Starting Rig…" detail={inTauri ? "If Windows asks whether Rig can make changes, choose Yes so it can read every sensor." : undefined} />);
  pickLink().then((link) => {
    // The AI reads Rig's data from the client, which is made after it, so it reads the client only when it runs.
    const ai = inTauri ? { host: tauriAi, ai: createRigAi(tauriAi, { data: (): AiData => client.aiData, now: () => new Date() }) } : createDemoAi();
    const cloud = inTauri ? new CloudClient({ base: api, token: tauriToken, openUrl: (u) => void openUrl(u), log, ai: ai.ai }) : null;
    // The background recorder only exists with the Windows helper, not with the pretend PC.
    const recorder = inTauri && link === tauriLink ? tauriRecorder : null;
    const client = new LocalClient(link, inTauri ? tauriStore : new MemoryStore(), cloud, inTauri ? { notify: notifyRecording, notifyWatch, recorder, log, ai: ai.ai, ...(link === tauriLink ? { approveStep } : {}) } : { log, ai: ai.ai });
    const look = inTauri ? quietWhenHidden(client) : () => {};
    root.render(<RigApp client={client} host={inTauri ? { autostart: tauriAutostart, server: api, openLogs, openDownload, updates: tauriUpdates, thisPC: () => client.id, closing: closeGuard(client, look), ai, makerSite: tauriMakerSite, tell, stopKey: tauriStopKey, ...(recorder ? { recorder } : {}) } : { ai }} />);
    // Alerts notify from the first start that works: one that failed is tried again from the screen.
    if (inTauri) { void client.whenReady().then(() => notifyAlerts(client)); client.start().then(() => { if (!client.canWatch) showWindow(); }, showWindow); }
  }).catch((e: unknown) => {
    showWindow();
    // Trying again starts the helper afresh, with the Windows prompt again, so there's no need to quit Rig first.
    root.render(
      <Splash
        text="Rig couldn't start its helper, which reads your PC's sensors."
        detail={helperDetail(e)}
        retry={start}
        logs={inTauri ? openLogs : undefined}
      />,
    );
  });
}

start();
