// What Rig found wrong, at the top of Problems: what needs a look first, then what's only worth knowing, each with what to
// do about it. The same findings Home counts. What the log and the crash dumps say about one is on its own row.
import type { CrashCausesView } from "@rig/core";
import { OpenRow, OpenRows } from "../../components/OpenRows";
import { useTempText } from "../../state";
import { useHomeIssues, useIssueMenu, useOpenIssue } from "../overview/widgets";
import { issueAction } from "../shared";
import { CrashRow, crashWords, useOpenDriver } from "./CrashCause";
import { StopsRow, useStopsSummary } from "./Stops";

export function Findings({ top }: { /** The driver several blue screens point at. */ top?: CrashCausesView["top"] }) {
  const { issues, open } = useHomeIssues(), stops = useStopsSummary(), inUnit = useTempText(), openIssue = useOpenIssue(), openDriver = useOpenDriver(), issueMenu = useIssueMenu();
  const found = issues.filter((i) => i.severity !== "ok"), shows = (id: RegExp) => found.some((i) => id.test(i.id));
  // The finding about blue screens takes the driver's line, and the one about shutdowns is its own row.
  const crash = !!top && !shows(/^crashes$/), stop = !!stops && !shows(/^shutdowns/), rest = found.length - open.length, look = open.length + Number(crash) + Number(stop && !stops.view.since.fixed);
  if (!found.length && !crash && !stop) return null;
  return (
    <section className="pr-found" aria-labelledby="pr-found-h">
      <h2 id="pr-found-h" className="mt-h">{look ? "Needs a look" : "Worth knowing"}{look > 0 && rest > 0 && <span className="faint">{rest} worth knowing</span>}</h2>
      <div className="dv-card rows-card todo-card">
        <OpenRows label="What Rig found">
          {stop && <StopsRow stops={stops} />}
          {crash && <CrashRow top={top} />}
          {found.map((i) => {
            const driver = i.id === "crashes" && top?.devices.length ? top : undefined, title = inUnit(i.title), line = i.id === "crashes" && top ? crashWords(top) : i.body && inUnit(i.body);
            return <OpenRow key={i.id} title={title} look={i.severity === "warn"} bad={i.severity === "bad"} line={line} says={issueAction(i)} onOpen={() => openIssue(i)} menu={[title, () => issueMenu(i, line || undefined, driver && { label: "See the driver", run: () => openDriver(driver) })]} />;
          })}
        </OpenRows>
      </div>
    </section>
  );
}
