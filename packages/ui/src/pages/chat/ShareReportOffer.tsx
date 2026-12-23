// Under Ask's steps for posting about a problem: the app's own Share a report button, which opens the same dialog as the
// PC menu. The model fills no part of the report: Rig builds it from what it read, with personal details left out.
import { useActions, useStillPC } from "../../state";

export function ShareReportOffer() {
  const { set } = useActions();
  const pc = useStillPC();
  return (
    <div className="proposal-foot restart-offer">
      <span className="faint">Rig puts {pc.name}'s specs, health, crashes and drivers in one piece of text, with personal details left out.</span>
      <button className="btn sm" type="button" onClick={() => set({ shareReport: true })}>Share a report…</button>
    </div>
  );
}
