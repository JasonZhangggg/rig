import { createRoot } from "react-dom/client";
import { applyStoredAppearance, RigApp } from "@rig/ui";
import { CloudClient, paths, type AiData, type ServerConfig } from "@rig/core";
import { webAi } from "./ai";

// /app/?demo runs on two made-up PCs with no account, and a pretend AI for every state of the AI picker: ?demo&ai=reset
// forgets the demo's pick so the picker shows again, and ?demo&ai=web shows it as the website, with only the API key.
// ?demo&newdrive fits Atlas with a second NVMe SSD that isn't set up yet, so the storage map offers to set it up.
// ?demo&optane adds Forge, an Intel desktop with an Intel Optane Memory module that isn't in use.
// ?demo&net=dns makes Atlas's website lookups fail, so the connection check's chain shows DNS red with its fixes.
// ?demo&stutter turns Atlas's Game Mode off, so asking why games stutter gets a plan with a restart and a check.
// ?demo&stops has Atlas turn off by itself five times in the last week, with its graphics card's power limit raised.
// Otherwise the app talks to the Rig server and shows the PCs signed in with this account. The demo's PCs and replies
// are fetched only for the demo.
const params = new URLSearchParams(location.search);
const demo = params.has("demo");
const root = createRoot(document.getElementById("root")!);
// Light or dark before the first frame, so the loading screen is already in the picked theme.
applyStoredAppearance();

if (demo) {
  void import("@rig/core/demo").then(({ createDemoAi, DemoClient, resetDemoAi }) => {
    if (params.get("ai") === "reset") {
      resetDemoAi();
      params.delete("ai");
      history.replaceState(null, "", `${location.pathname}?${params.toString().replace(/=(&|$)/g, "$1")}${location.hash}`);
    }
    // The demo answers Ask with its own replies, so a question goes out even before a way is picked.
    const ai = { ...createDemoAi({ where: params.get("ai") === "web" ? "web" : "demo" }), answersItself: true };
    // Atlas's C: is nearly full in the website's demo, so the storage map shows how Rig makes room on it.
    root.render(<RigApp client={new DemoClient({ atlasFull: true, newDrive: params.has("newdrive"), optane: params.has("optane"), ...(params.get("net") === "dns" ? { netTrouble: "dns" as const } : {}), stops: params.has("stops"), stutter: params.has("stutter") })} host={{ ai }} />);
  });
} else {
  void fetch(`/api${paths.config}`).then((r) => (r.ok ? r.json() as Promise<ServerConfig> : null)).catch(() => null).then((config) => {
    const ai = webAi((): AiData => client.aiData);
    const client = new CloudClient({ base: "/api", google: config?.google, ai: ai.ai });
    root.render(<RigApp client={client} host={{ ai }} requireAccount />);
  });
}
