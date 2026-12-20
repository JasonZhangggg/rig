import { useId } from "react";
import { optaneBestOption, optaneOptionHint, optaneOptionLabel, optaneQuestion, spaceText, type OptaneView } from "@rig/core";
import { useApp } from "../../state";
import { Facts, type Fact } from "../../components/Lede";

/** The state in a word or two, with its dot: green while it speeds a drive up, grey when idle, amber when Rig can't tell. */
const STATE_CLASS: Record<OptaneView["state"], string> = { on: "op-state is-on", off: "op-state is-off", unknown: "op-state is-unknown" };
const WIRE_CLASS: Record<OptaneView["state"], string> = { on: "op-wire is-on", off: "op-wire is-off", unknown: "op-wire is-unknown" };
const VERDICT_CLASS: Record<OptaneView["verdict"]["tone"], string> = { ok: "op-verdict is-ok", info: "op-verdict", warn: "op-verdict is-warn" };

function stateWord(o: OptaneView) {
  if (o.state === "on") return `Accelerating ${o.accelerating?.volumes.join(", ") || "a drive"}`;
  return o.state === "off" ? "Not in use" : "Can't tell";
}

/** What acceleration needs, each against what Rig read: green where it's ready, amber where it isn't. */
function needs(o: OptaneView): Fact[] {
  if (!o.intel) return [{ key: "board", label: "Board", value: "Not Intel", tone: "look", note: "Acceleration needs Intel's" }];
  if (o.unread) return [{ key: "read", label: "SATA mode", value: "Not read", note: "Update Rig to read it" }];
  return [
    o.mode === "raid" ? { key: "mode", label: "SATA mode", value: "RAID", tone: "good" }
      : { key: "mode", label: "SATA mode", value: o.mode === "ahci" ? "AHCI" : "Not known", tone: o.mode === "ahci" && "look", note: "Needs RAID" },
    o.driver?.intel ? { key: "driver", label: "Driver", value: `Intel RST${o.driver.version ? ` ${o.driver.version.split(".").slice(0, 3).join(".")}` : ""}`, tone: "good" }
      : { key: "driver", label: "Driver", value: o.driver ? "Windows' own" : "Not known", tone: o.driver && "look", note: "Needs Intel RST" },
    o.apps.length ? { key: "app", label: "Intel's app", value: "Installed", tone: "good", note: o.apps[0] }
      : { key: "app", label: "Intel's app", value: "Not found", tone: "look", note: "Comes with Intel RST" },
  ];
}

/**
 * The PC's Intel Optane Memory module on the storage map: what it is, whether it's speeding a drive up (a line from the
 * module to the drive, solid while it does), what acceleration needs against what Rig read, what that means here, and
 * each option as a button that asks Ask for the steps. Rig never changes the SATA mode or runs Intel's tools itself.
 */
export function OptaneCard({ o, id, lit, onPoint, onPick }: { o: OptaneView; id: string; lit?: boolean; onPoint?: (on: boolean) => void; onPick?: () => void }) {
  const { pc, ask } = useApp();
  const name = useId();
  const target = o.state === "on" ? o.accelerating?.name ?? "A drive" : o.state === "off" ? "No drive" : "Not known";
  const wire = o.state === "on" ? "speeds up" : o.state === "off" ? "not paired" : "?";
  const cap = ["M.2 cache module", o.disk != null && o.state !== "on" ? `Disk ${o.disk}` : null, o.sizeGb != null ? spaceText(o.sizeGb) : null].filter((x): x is string => !!x);
  const best = optaneBestOption(o);
  return (
    <li id={id} className={`sm-drive sm-optane${lit ? " is-lit" : ""}`} aria-labelledby={name}
      onPointerEnter={() => onPoint?.(true)} onPointerLeave={() => onPoint?.(false)} onClick={onPick}>
      <div className="sm-main">
        <div className="sm-title">
          <div>
            <h3 id={name}>{o.module}</h3>
            {/* Each part stays whole when the column is narrow. */}
            <p className="sm-cap">{cap.map((c, i) => <span key={c} className="op-cap">{i ? ` · ${c}` : c}</span>)}</p>
          </div>
          <span className={STATE_CLASS[o.state]}>{stateWord(o)}</span>
        </div>
        <p className="op-what">A small, very fast cache that speeds up a slower drive.</p>
        <div className="op-pair" role="img" aria-label={o.state === "on" ? `Optane speeds up ${target}` : o.state === "off" ? "Optane isn't paired with any drive" : "Rig can't tell whether Optane is paired with a drive"}>
          <span className="op-node is-cache"><b>Optane</b><span>{o.sizeGb != null ? `${spaceText(o.sizeGb)} cache` : "cache"}</span></span>
          <span className={WIRE_CLASS[o.state]} aria-hidden="true"><span>{wire}</span></span>
          <span className={o.state === "on" ? "op-node" : "op-node is-empty"}><b>{target}</b>{o.state === "on" && o.accelerating?.volumes.length ? <span>{o.accelerating.volumes.join(", ")}</span> : null}</span>
        </div>
        <p className={VERDICT_CLASS[o.verdict.tone]}><b>For this PC</b> {o.verdict.text}</p>
        {o.options.length > 0 && (
          <div className="op-options" role="group" aria-labelledby={`${name}-opts`}>
            <p id={`${name}-opts`} className="op-label">{o.options.length > 1 ? "Your options" : "Your option"}</p>
            {o.options.map((k) => (
              <button key={k} type="button" className="op-option" aria-labelledby={`${name}-${k}`} aria-describedby={`${name}-${k}-hint`}
                onClick={() => ask(optaneQuestion(o, k, pc.name), { fresh: true })}>
                <span className="op-option-head"><b id={`${name}-${k}`}>{optaneOptionLabel[k]}</b>{best === k && <span className="chip">Best here</span>}</span>
                <span id={`${name}-${k}-hint`} className="op-option-hint">{optaneOptionHint(o, k)}</span>
              </button>
            ))}
            <p className="op-note faint">Each opens the steps in Ask. Rig doesn't change BIOS settings or run Intel's tools.</p>
          </div>
        )}
      </div>
      <div className="op-side">
        <p className="op-label">What acceleration needs</p>
        <Facts className="op-needs" label="What acceleration needs" facts={needs(o)} />
      </div>
    </li>
  );
}
