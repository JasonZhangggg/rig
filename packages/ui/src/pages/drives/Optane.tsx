import { useId } from "react";
import { optaneBestOption, optaneOptionHint, optaneOptionLabel, optaneQuestion, spaceText, type OptaneView } from "@rig/core";
import { useApp } from "../../state";
import { Facts, type Fact } from "../../components/Lede";
import { Chevron } from "./lines";

/** Whether it's in use, in a word or two. */
export function optaneStateWord(o: OptaneView) {
  if (o.state === "on") return `Speeding up ${o.accelerating?.volumes.join(", ") || "a drive"}`;
  return o.state === "off" ? "Not in use" : "Rig can't tell if it's in use";
}

/** What it is and what to do about it, for its one line on the page. */
export function optaneState(o: OptaneView) {
  if (o.state === "off") return "A speed-up module. It holds no files, and you can leave it.";
  return o.state === "on" ? "A speed-up module for a slower drive." : "A speed-up module. It holds no files.";
}

/** What acceleration needs, each against what Rig read: with what's still needed under it. */
function needs(o: OptaneView): Fact[] {
  if (!o.intel) return [{ key: "board", label: "Board", value: "Not Intel", note: "Needs Intel's" }];
  if (o.unread) return [{ key: "read", label: "SATA mode", value: "Not read", note: "Update Rig to read it" }];
  return [
    o.mode === "raid" ? { key: "mode", label: "SATA mode", value: "RAID" }
      : { key: "mode", label: "SATA mode", value: o.mode === "ahci" ? "AHCI" : "Not known", note: "Needs RAID" },
    o.driver?.intel ? { key: "driver", label: "Driver", value: `Intel RST${o.driver.version ? ` ${o.driver.version.split(".").slice(0, 3).join(".")}` : ""}` }
      : { key: "driver", label: "Driver", value: o.driver ? "Windows' own" : "Not known", note: "Needs Intel RST" },
    o.apps.length ? { key: "app", label: "Intel's app", value: "Installed", note: o.apps[0] }
      : { key: "app", label: "Intel's app", value: "Not found", note: "Comes with Intel RST" },
  ];
}

/**
 * The Optane module's sheet: what it is, what it means for this PC, each option as a button that asks Ask for the steps,
 * and what speeding a drive up needs against what Rig read. Rig never changes the SATA mode or runs Intel's tools itself.
 */
export function OptaneDetail({ o, onLeave }: { o: OptaneView; /** Before going to Ask, which the sheet would cover. */ onLeave: () => void }) {
  const { pc, ask } = useApp();
  const id = useId();
  const best = optaneBestOption(o);
  return (
    <div className="st-body">
      <p className="sm-detail">A small, very fast cache that speeds up a slower drive. {o.verdict.text}</p>
      {o.options.length > 0 && (
        <section className="st-figs" aria-labelledby={`${id}-opts`}>
          <h3 id={`${id}-opts`} className="st-h">{o.options.length > 1 ? "What you can do" : "One thing you can do"}</h3>
          <ul className="st-opts">
            {o.options.map((k) => (
              <li key={k}>
                <button type="button" className="st-line" aria-labelledby={`${id}-${k}`} aria-describedby={`${id}-${k}-hint`} onClick={() => { onLeave(); ask(optaneQuestion(o, k, pc.name), { fresh: true }); }}>
                  <span className="st-top"><span className="st-name" id={`${id}-${k}`}>{optaneOptionLabel[k]}</span>{best === k && <span className="st-state">Best here</span>}</span>
                  <span id={`${id}-${k}-hint`} className="st-kind">{optaneOptionHint(o, k)}</span>
                  <Chevron />
                </button>
              </li>
            ))}
          </ul>
          <p className="sm-detail faint">Each opens the steps in Ask. Rig doesn't change BIOS settings or run Intel's tools.</p>
        </section>
      )}
      <section className="st-figs" aria-label="What speeding a drive up needs">
        <h3 className="st-h">What speeding a drive up needs</h3>
        <Facts className="st-facts" label="What speeding a drive up needs" facts={needs(o)} />
      </section>
    </div>
  );
}

/** Its size and Windows' disk number, for the line under the sheet's title. */
export const optaneLine = (o: OptaneView) => [optaneStateWord(o), o.sizeGb != null ? spaceText(o.sizeGb) : null, o.disk != null && o.state !== "on" ? `Disk ${o.disk}` : null].filter(Boolean).join(" · ");
