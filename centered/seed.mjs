// Adds one chat with change cards to the demo's past chats, in a checkout that is only measured.
import fs from "node:fs";
const f = `${process.argv[2]}/packages/core/src/demo/chats.ts`, s = fs.readFileSync(f, "utf8").replaceAll("\r\n", "\n");
const chat = `{ id: "demo-measure", machineId, title: "Measure the cards", startedAt: at(0, -5), updatedAt: at(0, -4), messages: [
  { id: "mq", from: "you", text: "Stop Game Bar from recording." },
  { id: "ma", from: "rig", text: "This turns Game Bar's recording off.", proposal: { id: "mp", title: "Game Bar recording", steps: [{ kind: "recipe", id: "gameRecording", params: { state: "off" } }], tier: 2, rows: [], status: "waiting", tainted: true } },
  { id: "mq2", from: "you", text: "And the widgets?" },
  { id: "ma2", from: "rig", text: "This one turns the widgets off.", proposal: { id: "mp2", title: "Storage Sense", steps: [{ kind: "recipe", id: "storageSense", params: { state: "on" } }], tier: 2, rows: [], status: "waiting" } },
] },`;
const at = s.indexOf("return [\n"); if (at < 0) throw new Error("no list");
fs.writeFileSync(f, s.slice(0, at + 9) + chat + s.slice(at + 9));
