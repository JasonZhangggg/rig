// Throwaway: lets /app/?demo&inv=<json> swap Atlas's board, graphics or processor for the screenshots. Run in a worktree.
import { readFileSync, writeFileSync } from "node:fs";
const f = "apps/web/src/app.tsx";
let s = readFileSync(f, "utf8");
const old = "root.render(<RigApp client={new DemoClient()} />);";
if (!s.includes(old)) throw new Error("app.tsx changed");
s = s.replace(old, `const lab = new DemoClient();
  const labInv = new URLSearchParams(location.search).get("inv");
  if (labInv) {
    const o = JSON.parse(labInv); const a = (lab as any).pcs["demo-atlas"];
    if (o.board) Object.assign(a.inv.board, o.board);
    if (o.cpu) Object.assign(a.inv.cpu, o.cpu);
    if (o.gpus) { const g0 = a.inv.gpus[0]; a.inv.gpus = o.gpus.map((g: object) => ({ ...g0, subsysId: undefined, ...g })); a.inv.displays.forEach((d: { gpu?: string }) => { d.gpu = o.displaysOn ?? o.gpus[0].name; }); }
    if (o.noPicks) delete a.id.picks;
  }
  root.render(<RigApp client={lab} />);`);
writeFileSync(f, s);
