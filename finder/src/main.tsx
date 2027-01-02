// The demo with another board: ?board=z370 (MSI Z370-A PRO's 35 printed names, placed by hand) or ?board=b650 (MSI PRO
// B650-A WIFI, read from page 27 of its manual). window.manual(page) opens its manual.
import "@rig/ui/styles.css";
import { createRoot } from "react-dom/client";
import { DemoClient } from "@rig/core/demo";
import { boardKey } from "@rig/core";
import { RigApp } from "@rig/ui";
import { openManual } from "../../../packages/ui/src/manuals/viewerState";
import b650 from "../../../packages/core/test/fixtures/layout-msi-pro-b650-a.json";
import z370 from "./z370.json";

const q = new URLSearchParams(location.search), which = q.get("board") ?? "z370";
const [model, page, reading] = which === "b650" ? ["PRO B650-A WIFI", 27, b650] as const : ["Z370-A PRO", 20, z370] as const;
localStorage.setItem("rig.pc", "demo-atlas");
localStorage.setItem("rig.ai.later", "1");
if (which !== "atlas") localStorage.setItem(`rig-board-layout:${boardKey("MSI", model)}`, JSON.stringify({ maker: "MSI", model, page, reading }));
const client = new DemoClient();
if (which !== "atlas") {
  Object.assign((client as any).pcs["demo-atlas"].inv.board, { manufacturer: "Micro-Star International Co., Ltd.", product: model });
  const real = client.manualPage.bind(client);
  client.manualPage = async (id, mid, n) => { const p = await real(id, mid, n); return p && n === 4 ? { ...p, text: (reading.items as unknown[][]).map((i) => i[0]).join("\n") } : p; };
}
(window as any).manual = async (n: number) => { const m = (await client.manuals("demo-atlas")).find((x) => x.kind === "motherboard")!; openManual(m.id, n); };
createRoot(document.getElementById("root")!).render(<RigApp client={client} />);
