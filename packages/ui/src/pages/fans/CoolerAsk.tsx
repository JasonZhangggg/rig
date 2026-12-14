import { typicalParts } from "@rig/core";
import { useApp } from "../../state";

/**
 * On a desktop whose processor cooler Rig can't tell (nothing it reads says liquid, and the person hasn't said), a quiet
 * ask: which kind it is. The answer is the same choice as the Cooler row under Customize on My PC, and the 3D view draws it.
 */
export function CoolerAsk() {
  const { pc, client, toast } = useApp();
  if (pc.kind === "laptop" || pc.picks?.cooler || !typicalParts(pc).includes("cooler")) return null;
  const pick = (cooler: "air" | "liquid") => client.rename(pc.id, { picks: { ...pc.picks, cooler } }).catch(() => toast("Couldn't save that. Try again."));
  return (
    <section className="part-side-sec" aria-labelledby="cooler-ask-h">
      <h2 id="cooler-ask-h" className="part-side-h">Processor cooler</h2>
      <p className="muted">Not sure what cools your processor? Rig can't tell from here. If you know, pick it and the 3D view draws it. You can change it under Customize on My PC.</p>
      <div className="seg" role="group" aria-label="Processor cooler">
        <button type="button" onClick={() => pick("air")}>Air cooler</button>
        <button type="button" onClick={() => pick("liquid")}>Liquid cooler</button>
      </div>
    </section>
  );
}
